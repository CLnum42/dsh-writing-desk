/**
 * R4：本地证据检索 v3（assistant-retrieval.js）验收与查询评测。
 * 批次 6 起检索来源只剩笔记 / 批注 / 文献题录与摘要 / 章节（正文、规划、大纲）；
 * 16 个有答案查询覆盖这些来源；5 个无答案查询验证不会退回最近条目。
 */
import {
  RETRIEVAL_VERSION, RETRIEVAL_MAX_CANDIDATES, RETRIEVAL_MAX_INCLUDED,
  RETRIEVAL_CHUNK_CHARS, RETRIEVAL_TOTAL_CHARS, RETRIEVAL_SOURCE_ORDER,
  retrievalTokens, chunkRetrievalText, buildRetrievalIndex, rankRetrievalChunks,
  buildRetrievalReceipt, buildWorkspaceAssistantPrompt, previewRetrievalScope,
} from '../src/assistant-retrieval.js'
import { findInvalidCitations } from '../src/assistant-scope.js'
import { buildMaterialTitleMap, detectOcrNoise, materialTitleOf } from '../src/shared/assistant-material-meta.js'

let passed = 0
function check(name, cond, extra) {
  if (!cond) throw new Error('FAIL: ' + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''))
  passed++
  console.log('ok:', name)
}

const notes = [
  { id: 'n_report', title: '人物对白的报道动词', content: '《红楼梦》人物对白中笑道与说道两类报道动词的选择，显示译者风格的差异。' },
  { id: 'n_hedge', title: '学术写作中的模糊限制语', content: '模糊限制语可以缓和语气，体现学术谦逊与论证分寸。' },
  { id: 'n_strategy', title: '文化专名与翻译策略', content: '归化异化两种处理方式在文化专名翻译中有不同取舍。' },
  { id: 'n_style', title: '译者指纹的计量研究', content: '用句长分布和词汇密度描写译者指纹，属于文体计量路径。' },
  { id: 'n_review', title: '研究综述的问题意识', content: '文献综述需要指出既有研究的缺口，形成明确的问题意识。' },
  { id: 'n_paratext', title: '副文本与译者形象', content: '副文本中的脚注和学术性说明，共同塑造了译者的学者形象。' },
]
const annotations = [
  { id: 'a_garden', title: '批注：大观园', content: '大观园诗社与园林叙事的段落值得留意。', kind: 'zotero-annotation' },
  { id: 'a_power', title: '批注：王熙凤', content: '王熙凤言语中的权势与语气变化。', kind: 'zotero-annotation' },
  { id: 'a_chapter', title: '批注：回目', content: '章回标题讲究对称，回目修辞与叙事节奏相关。', kind: 'zotero-annotation' },
  { id: 'a_buddhist', title: '批注：佛道词汇', content: '佛道词汇里的色空观念如何在翻译中转化。', kind: 'zotero-annotation' },
  { id: 'a_food', title: '批注：茄鲞', content: '饮食名物茄鲞涉及文化缺省及补充策略。', kind: 'zotero-annotation' },
]
const refs = [
  { key: 'R_TAN', title: 'Quantifying the style of joint translations', abstractNote: 'A stylometric analysis of the Hawkes and Minford joint translation with multi-perspective comparison.', creators: [{ lastName: 'Tan' }], date: '2024' },
  { key: 'R_COLLAB', title: 'Collaborative Translation: From the Renaissance to the Digital Age', abstractNote: 'A history of collaborative translation from the Renaissance to the digital age.', creators: [{ lastName: 'Cordingley' }], date: '2016' },
  { key: 'R_DTS', title: 'Descriptive Translation Studies and Beyond', abstractNote: 'Norms, translation studies, and descriptive methodology.', creators: [{ lastName: 'Toury' }], date: '1995' },
  { key: 'R_STYLE', title: 'Style in Translation: A Corpus Perspective', abstractNote: 'Corpus stylistics and translator style.', creators: [{ lastName: 'Baker' }], date: '2000' },
  { key: 'R_VERSION', title: '红楼梦版本研究', abstractNote: '程甲本与庚辰本的版本差异与文字校勘。', creators: [{ lastName: '冯' }], date: '2008' },
]
const chapters = [
  { id: 'c1', title: '第一章', draft: '这是第一章的正文，讨论研究背景。', requirement: '说明研究背景', children: [] },
  { id: 'c2', title: '第二章', draft: '这是第二章的正文，比较两种翻译策略。', requirement: '比较翻译策略', children: [] },
]

const allNotes = [...notes, ...annotations]
// 旧调用即使误传 files / fulltexts 也必须被忽略（批次 6 起全文与资料不再进索引）
const index = buildRetrievalIndex({
  chapters, notes: allNotes, refs,
  files: [{ id: 'f_old', name: '旧资料.txt', text: '旧资料片段不应进入检索索引' }],
  fulltexts: [{ attachmentKey: 'ATT_OLD', refKey: 'R_TAN', title: '旧全文', segments: [{ page: 1, heading: 'Old', text: '旧全文片段不应进入检索索引' }] }],
})

{
  check('索引覆盖 note / annotation / ref / chapter / plan / outline，不再有 refFulltext / fileChunk',
    index.version === RETRIEVAL_VERSION
      && index.stats.note === 6 && index.stats.annotation === 5 && index.stats.ref === 5
      && index.stats.chapter >= 2
      && !('refFulltext' in index.stats) && !('fileChunk' in index.stats)
      && index.chunks.every(c => c.sourceType !== 'refFulltext' && c.sourceType !== 'fileChunk')
      && !RETRIEVAL_SOURCE_ORDER.includes('refFulltext') && !RETRIEVAL_SOURCE_ORDER.includes('fileChunk')
      && !index.chunks.some(c => /旧资料片段|旧全文片段/.test(c.text)), index.stats)
  const newAnnIdx = buildRetrievalIndex({ chapters: [], notes: [{ id: 'book_ann_idx', kind: 'zotero-annotations', title: '文献甲 · 批注', content: '# 文献甲 · 批注\n\n## p. 2\n\n> 引文\n\n批注：评论', source: { kind: 'zotero-annotations', itemKey: 'R_TAN' } }], refs: [] })
  check('新批注笔记（zotero-annotations）按 note 进入检索索引，不再产生 annotation 来源',
    newAnnIdx.stats.note === 1 && newAnnIdx.stats.annotation === 0 && newAnnIdx.chunks.length > 0 && newAnnIdx.chunks.every(c => c.sourceType === 'note'), newAnnIdx.stats)
  check('chunk 长度 ≤ 600、id 稳定、hash / start / end 存在；再次构建 indexVersion 相同',
    index.chunks.every(c => c.text.length > 0 && c.text.length <= RETRIEVAL_CHUNK_CHARS && c.chunkId && c.hash && c.end >= c.start)
      && buildRetrievalIndex({ chapters, notes: allNotes, refs }).indexVersion === index.indexVersion)
  const edited = buildRetrievalIndex({ chapters, notes: [...allNotes.slice(0, 5), { ...allNotes[5], content: allNotes[5].content + '新补充内容' }], refs })
  check('任一内容变化 → indexVersion 变化', edited.indexVersion !== index.indexVersion)
  const parts = chunkRetrievalText('甲'.repeat(1300), { maxChars: 600, overlap: 80 })
  check('长文本分段：不超过 600 字，后段超出原文、可重叠定位', parts.length >= 2 && parts.every(p => p.text.length <= 600)
    && parts[0].end < 1300 && parts.at(-1).end === 1300)
}

// 16 个有答案检索：每个都要求目标成为第一命中；覆盖作者笔记 / Zotero 批注 / 文献。
const evalQueries = [
  ['报道动词 笑道 说道', 'n_report'],
  ['模糊限制语 学术谦逊', 'n_hedge'],
  ['归化异化 文化专名', 'n_strategy'],
  ['译者指纹 句长分布', 'n_style'],
  ['文献综述 研究缺口', 'n_review'],
  ['副文本 脚注 译者形象', 'n_paratext'],
  ['大观园 诗社 园林叙事', 'a_garden'],
  ['王熙凤 权势 语气', 'a_power'],
  ['章回标题 回目 对称', 'a_chapter'],
  ['佛道词汇 色空', 'a_buddhist'],
  ['茄鲞 饮食 文化缺省', 'a_food'],
  ['Quantifying style joint translations', 'R_TAN'],
  ['Collaborative Translation Renaissance Digital', 'R_COLLAB'],
  ['Descriptive Translation Studies norms', 'R_DTS'],
  ['Style Translation Corpus stylistics', 'R_STYLE'],
  ['程甲本 庚辰本 版本差异', 'R_VERSION'],
]
let top1Hits = 0
let locatable = 0
{
  for (const [query, expected] of evalQueries) {
    const r = buildRetrievalReceipt(index, { query, object: null })
    const top = r.included[0]
    if (top && top.sourceId === expected) top1Hits++
    if (top) {
      const chunk = index.chunks.find(c => c.chunkId === top.chunkId)
      if (chunk && chunk.sourceId === top.sourceId && top.excerptHash === chunk.hash && top.locator === chunk.locator) locatable++
    }
    if (!top || top.sourceId !== expected) console.log('MISS', query, 'expected', expected, 'got', r.candidates.slice(0, 3).map(x => [x.sourceId, x.score]))
  }
  check('评测集 16 个有答案查询：目标来源 Top-1 命中率 ≥ 95%', top1Hits >= 16, { top1Hits, total: evalQueries.length })
  check('评测集 16 个有答案查询：每个 Top-1 included 都能用 chunkId 回到原段', locatable === top1Hits, { locatable, top1Hits })
}

{
  const noAnswers = [
    '量子纠错码 低温超导 退相干',
    '火星极冠 液态盐水 钻井',
    '线粒体自噬 蛋白降解 酸中毒',
    '星盘 回归年 刻漏 古天文',
    '三维打印 多孔合金 烧结收缩',
  ]
  let wronglyFound = 0
  for (const query of noAnswers) {
    const r = buildRetrievalReceipt(index, { query, object: null })
    if (r.candidates.length || r.included.length || !r.notFound) wronglyFound++
  }
  check('评测集 5 个无答案查询：candidates / included 均为空，notFound=true（不退回最近条目）', wronglyFound === 0, wronglyFound)
}

{
  const r = buildRetrievalReceipt(index, { query: '翻译 风格 译者', object: null })
  check('预算：候选 ≤12、采用 ≤6、每条 ≤600、总字符 ≤8000；未采用项标 omitted / budget',
    r.candidates.length <= RETRIEVAL_MAX_CANDIDATES && r.included.length <= RETRIEVAL_MAX_INCLUDED
      && r.included.every(x => x.chars <= RETRIEVAL_CHUNK_CHARS && x.chars === x.excerpt.length)
      && r.budget.usedChars <= RETRIEVAL_TOTAL_CHARS && r.omitted.length === r.candidates.length - r.included.length
      && r.omitted.every(x => x.included === false && x.mode === 'omitted' && x.omitReason === 'budget')
      && r.groups.reduce((n, g) => n + g.includedCount, 0) === r.included.length, r.budget)
  check('回执模式固定为 keyword，不再有向量 / 混合召回字段',
    r.mode === 'keyword' && !('vector' in r) && !('vectorReady' in r))
  check('同一查询同一 indexVersion 的回执可复现',
    JSON.stringify(buildRetrievalReceipt(index, { query: '翻译 风格 译者', object: null })) === JSON.stringify(r))
  const noOmitted = buildRetrievalReceipt(index, { query: '茄鲞', object: null })
  check('窄查询不凑满六条：只采用真实命中，可为 1 条', noOmitted.included.length >= 1 && noOmitted.included.length < RETRIEVAL_MAX_INCLUDED)
}

{
  const obj = { kind: 'chapter', targetId: 'c1', title: '第一章', targetIds: [], pathAtTime: '第一章', baseFingerprint: '' }
  const r = buildRetrievalReceipt(index, { query: '完全不存在的外部词zzzz', object: obj })
  check('固定对象：本次章节的前两段作为 fixed 参考，仍可包含；不是检索命中也不假装命中',
    r.included.length >= 1 && r.included.every(x => x.mode === 'fixed' && x.sourceId === 'c1')
      && r.included[0].locator.includes('字符') && r.candidates[0].score == null, r.included.map(x => x.mode))
  const selection = buildRetrievalReceipt(index, {
    query: 'zzzzqqqq', object: { kind: 'selection', targetId: 'c1', title: '选区', selection: { start: 2, end: 9, excerpt: '第一章正文片段' } },
  })
  check('选区对象：固定引用是选区原文，定位是选区字符范围', selection.included.length === 1
    && selection.included[0].mode === 'fixed' && selection.included[0].locator.includes('选区') && selection.included[0].excerpt.includes('正文片段'),
    selection.included.map(x => ({ mode: x.mode, locator: x.locator, excerpt: x.excerpt, sourceId: x.sourceId })))
}

{
  const r = buildRetrievalReceipt(index, { query: '番茄 马铃薯 胡萝卜', object: null })
  const real = buildRetrievalReceipt(index, { query: '王熙凤 权势', object: null })
  const prompt = buildWorkspaceAssistantPrompt({
    project: { title: '测试项目' }, object: { kind: 'chapter', title: '第一章', targetId: 'c1' },
    references: real.candidates, question: '王熙凤的权势如何通过语气体现？', history: [],
  })
  check('实际 prompt 只含 included：采用片段在 prompt、未采用 omitted 不在 prompt；有 [R1] 与来源编号要求',
    real.included.length >= 1 && prompt.prompt.includes(real.included[0].excerpt)
      && real.omitted.every(o => !prompt.prompt.includes(o.excerpt))
      && prompt.prompt.includes('[R1]') && prompt.system.includes('[R1]') && prompt.system.includes('不能编造'))
  check('无命中 prompt 明说没有参考，不允许拿未提供材料补齐',
    buildWorkspaceAssistantPrompt({ project: { name: 'p' }, object: null, references: r.candidates, question: '无解的查询', history: [] })
      .prompt.includes('没有检索到可用的项目参考'))
  check('原 8k 正文 / 8 条笔记不是 R4 chat 的隐性上下文入口：prompt 明确写“实际送入的全部”并只有 included',
    prompt.prompt.includes('实际送入的全部') && prompt.references.every(x => x.included === true))
  check('B1-3：included 候选按顺序带 citeIndex 1..n（与 prompt 的 [R1]…[Rn] 编号一致），omitted 不编号',
    real.included.length >= 1 && real.included.every((c, i) => c.citeIndex === i + 1)
      && real.omitted.every(c => c.citeIndex === undefined)
      && real.candidates.filter(c => c.included).map(c => c.citeIndex).join(',') === real.included.map((_, i) => i + 1).join(','),
    real.candidates.map(c => ({ included: c.included, citeIndex: c.citeIndex, sourceType: c.sourceType })))
}

{
  const sys = buildWorkspaceAssistantPrompt({ project: {}, object: null, references: [], question: 'q', allowRead: true }).system
  check('提示词：wd-need 只列 chapter/plan/note/annotation/ref，不再提文献全文 / 页范围 locator',
    sys.includes('"kind":"chapter"') && sys.includes('"kind":"ref"')
      && !sys.includes('refFulltext') && !sys.includes('fileChunk') && !sys.includes('PDF 第 12–14 页')
      && !sys.includes('文献全文'))
  check('提示词：文献参考不再拼「作者确认的摘要卡」（paper-card 功能下线）',
    !buildWorkspaceAssistantPrompt({
      project: { name: 'p' }, object: null, question: 'q',
      references: [{ ...index.chunks[0], sourceType: 'ref', included: true, citeIndex: 1, excerpt: '摘要文字', paperCardSummary: '不应出现' }],
    }).prompt.includes('作者确认的摘要卡'))
}


// ── P1：会话范围 scope 过滤 + 引用编号核验 + 三段式提示词 ──
{
  check('P2：RETRIEVAL_VERSION = r9-material-meta', RETRIEVAL_VERSION === 'r9-material-meta')
  const scope = { v: 1, bounded: true, items: [{ kind: 'chapter', id: 'c1', role: 'read' }, { kind: 'note', id: 'n_hedge', role: 'search' }] }
  // 查询只命中范围外的笔记（人物对白 → n_report），范围里只有 c1 精读 + n_hedge 可检索
  const r = buildRetrievalReceipt(index, { query: '人物对白 报道动词 笑道', object: null, scope })
  check('P1 scope：生效时范围外命中被挡住（不 included），回执 scope 记录 applied / 条目构成 / excluded',
    r.scope && r.scope.applied === true && r.scope.itemCount === 2 && r.scope.readCount === 1 && r.scope.searchCount === 1
      && r.scope.byType.chapter === 1 && r.scope.byType.note === 1
      && !r.included.some(x => x.sourceType === 'note' && x.sourceId === 'n_report')
      && r.candidates.every(c => (c.sourceType === 'chapter' && c.sourceId === 'c1') || (c.sourceType === 'note' && c.sourceId === 'n_hedge'))
      && r.scope.excluded >= 1, { scope: r.scope, inc: r.included.map(x => [x.sourceType, x.sourceId]) })
  const readChunk = r.included.find(x => x.origin === 'scope')
  check('P1 scope：精读条目（read）不依赖查询词固定送入，origin=scope、排在 pin 之后检索命中之前',
    !!readChunk && readChunk.sourceType === 'chapter' && readChunk.sourceId === 'c1' && readChunk.included === true
      && r.included.findIndex(x => x.origin === 'scope') <= r.included.findIndex(x => x.origin !== 'scope' || true),
    r.included.map(x => [x.sourceType, x.sourceId, x.origin]))
  // 精读每项最多前 2 段
  const longCh = [{ id: 'c_long', title: '长章', draft: ('长段落内容用于切块测试。' + '字'.repeat(2000)), requirement: '', children: [] }]
  const longIdx = buildRetrievalIndex({ chapters: longCh, notes: [], refs: [] })
  const rLong = buildRetrievalReceipt(longIdx, { query: '切块测试', object: null, scope: { v: 1, bounded: true, items: [{ kind: 'chapter', id: 'c_long', role: 'read' }] } })
  const longRead = rLong.included.filter(x => x.origin === 'scope' && x.sourceId === 'c_long')
  // 必送（read）：不再固定前 2 段×600 字，而是按整篇分段（单段 ≤2000 字）送入、单条最多 6000 字
  const longReadChars = longRead.reduce((n, x) => n + (Number(x.chars) || 0), 0)
  check('scope 必送：长章按 ≤2000 字段送入（超过旧的 2×600，单条不超过 6000 字）',
    longRead.length >= 1 && longReadChars > 1200 && longReadChars <= 6000 && longRead.every(x => x.chars <= 2000),
    longRead.map(x => [x.chunkId, x.chars]))

  const rUnbounded = buildRetrievalReceipt(index, { query: '人物对白 报道动词 笑道', object: null, scope: { ...scope, bounded: false } })
  check('P1 scope：bounded=false 时不过滤（范围外命中照常 included），回执 applied=false 且 excluded=0',
    rUnbounded.scope && rUnbounded.scope.applied === false && rUnbounded.scope.excluded === 0
      && rUnbounded.included.some(x => x.sourceType === 'note' && x.sourceId === 'n_report')
      && rUnbounded.scope.itemCount === 2,
    rUnbounded.scope && { applied: rUnbounded.scope.applied, excluded: rUnbounded.scope.excluded })
  const rNoScope = buildRetrievalReceipt(index, { query: '人物对白 报道动词 笑道', object: null })
  check('P1 scope：未设范围（scope=null）→ applied=false，全部可检索', rNoScope.scope && rNoScope.scope.applied === false && rNoScope.scope.itemCount === 0)
  const rEmpty = buildRetrievalReceipt(index, { query: '', object: null, scope })
  check('P1 scope：空查询早退回执也带 scope 回执', !!rEmpty.scope && rEmpty.scope.applied === true && rEmpty.scope.itemCount === 2 && rEmpty.notFound === true)

  // 引用编号核验纯函数
  check('P1 引用核验：findInvalidCitations 只认 1..N，越界 / R0 都算非法并去重',
    findInvalidCitations('依据 [R1] 与 [R2]。', 2).length === 0
      && JSON.stringify(findInvalidCitations('见 [R3] 和 [R9] 还有 [R3]。', 2)) === JSON.stringify(['R3', 'R9'])
      && JSON.stringify(findInvalidCitations('[R0] 无编号', 1)) === JSON.stringify(['R0'])
      && JSON.stringify(findInvalidCitations('[R1]', 0)) === JSON.stringify(['R1'])
      && findInvalidCitations('没有编号', 3).length === 0)

  // 提示词：三段式 + 精读标注 + 引用编号范围
  const pr = buildWorkspaceAssistantPrompt({ project: { name: 'p' }, object: null, references: r.included, question: 'c1 怎么写', history: [] })
  check('P1 提示词：system 要求三段式（**依据素材** / **我的建议** / **素材没提到**）与 [R#] 只能用本轮编号',
    pr.system.includes('**依据素材**') && pr.system.includes('**我的建议**') && pr.system.includes('**素材没提到**')
      && pr.system.includes('[R1]') && pr.system.includes('素材没提到'))
  check('P1 提示词：refs 里 origin=scope 的条目标注「（每轮都读）」，并声明编号范围 R1–R' + r.included.length,
    pr.prompt.includes('（每轮都读）') && pr.prompt.includes('R1') && pr.prompt.includes(String(r.included.length)),
    pr.prompt.slice(0, 240))
}
// ── P2：历史对话来源 / 全文笔记 / 预算档位 ──
{
  const sessions = [
    { id: 's1', title: '大观园访谈', updatedAt: '2026-12-25T10:00:00Z', messages: [
      { role: 'user', content: '大观园诗社怎么翻更自然？' },
      { role: 'assistant', content: '大观园诗社在园林叙事里兼具节令与人物性格的提示作用，直译后补简短说明更稳。' },
    ] },
    { id: 's2', title: '空会话', updatedAt: '2026-12-24T10:00:00Z', messages: [] },
  ]
  const chatIndex = buildRetrievalIndex({ chapters, notes: allNotes, refs, sessions })
  const chatChunks = chatIndex.chunks.filter(c => c.sourceType === 'chat')
  check('P2 对话来源：sessions 入索引，标题「对话 · 会话名 · 日期」、locator 带消息序号',
    chatChunks.length >= 2 && chatChunks[0].sourceId === 's1' && chatChunks[0].title.includes('对话 · 大观园访谈') && chatChunks[0].title.includes('2026-12-25') && /对话 第\d+条/.test(chatChunks[0].locator),
    chatChunks.slice(0, 2).map(c => [c.title, c.locator]))
  check('P2 对话来源：RETRIEVAL_SOURCE_ORDER 末尾是 chat，标签为「历史对话」', RETRIEVAL_SOURCE_ORDER[RETRIEVAL_SOURCE_ORDER.length - 1] === 'chat' && chatIndex.stats.chat === chatChunks.length)
  const rcChat = buildRetrievalReceipt(chatIndex, { query: '大观园诗社 园林叙事', object: null })
  const chatHit = [...(rcChat.included || []), ...(rcChat.candidates || [])].find(c => c.sourceType === 'chat')
  check('P2 对话来源：关键词可命中历史对话（sourceType=chat）', !!chatHit && chatHit.title.includes('大观园访谈'), (rcChat.included || []).map(c => c.sourceType))
  const noChat = buildRetrievalIndex({ chapters, notes: allNotes, refs, sessions: [] })
  check('P2 对话来源：不传 sessions（aiRetainChats=false 等）就不索引对话', noChat.chunks.every(c => c.sourceType !== 'chat') && noChat.stats.chat === 0)

  const padFt = '译者指纹的描写依赖句长分布、词汇密度与报道动词等可计量特征。'
  const ftPara = (label, term, n = 12) => label + '：' + (term + padFt).repeat(n)
  const ftBody = [
    '[p.1] 引言', ftPara('引言', '研究背景与文体计量'),
    ftPara('研究设计', '句长分布与词汇密度'), ftPara('研究设计补充', '副文本与文化专名'),
    '## 研究发现', '[p.2] ' + ftPara('研究发现一', '句长分布与译者指纹').replace('研究发现一：', ''),
    ftPara('研究发现二', '词汇密度与译者指纹'), ftPara('研究发现三', '报道动词与译者指纹'),
    ftPara('研究发现四', '副文本与译者指纹'), ftPara('研究发现五', '文化专名与译者指纹'),
  ].join('\n\n')
  const ftIndex = buildRetrievalIndex({
    chapters: [],
    notes: [
      { id: 'n_ft', title: '风格计量 · 笔记', tags: ['全文'], content: ftBody },
      { id: 'n_plain', title: '普通笔记', content: ftBody.replace(/\[p\.\d+\]|## 研究发现/g, '') },
      { id: 'n_ai', title: '整理笔记', tags: ['AI 整理', '素材整理'], content: '研究发现 译者指纹 独一无二整理词 整理结论。' },
    ],
    refs: [],
  })
  const ftChunks = ftIndex.chunks.filter(c => c.sourceId === 'n_ft')
  const ftChunk = ftChunks.find(c => c.pageLabel && c.pageLabel.includes('§ 研究发现'))
  check('P2 全文笔记：标签「全文」的笔记片段带 fulltext 与页 / 小节 locator',
    ftChunks.length >= 4 && ftChunks.every(c => c.fulltext === true && typeof c.pageLabel === 'string' && c.pageLabel.includes('p.')) && !!ftChunk && ftChunk.page === 2 && ftChunk.pageLabel.includes('§ 研究发现'),
    ftChunks.map(c => ({ locator: c.locator, pageLabel: c.pageLabel, page: c.page })))
  const rFt = buildRetrievalReceipt(ftIndex, { query: '研究发现 译者指纹 句长分布 词汇密度 副文本', object: null })
  const ftIncluded = (rFt.included || []).filter(c => c.sourceType === 'note' && c.sourceId === 'n_ft')
  const plainIncluded = (rFt.included || []).filter(c => c.sourceType === 'note' && c.sourceId === 'n_plain')
  check('P2 全文笔记：每来源上限放宽到 4 条（普通笔记仍 ≤2）', ftIncluded.length >= 3 && ftIncluded.length <= 4 && plainIncluded.length <= 2, { ft: ftIncluded.length, plain: plainIncluded.length })
  check('P2 全文笔记：送入的片段保留 fulltext 与 locator（含 p. / §）', ftIncluded.every(c => c.fulltext === true && typeof c.locator === 'string' && c.locator.includes('p.')))
  check('P2 AI 整理笔记：标签「AI 整理」的笔记不入索引（不作为原始证据）', ftIndex.chunks.every(c => c.sourceId !== 'n_ai'), ftIndex.chunks.filter(c => c.sourceId === 'n_ai').length)

  const rDraft = buildRetrievalReceipt(index, { query: '人物对白 报道动词 译者风格 翻译策略', object: null, budgetMode: 'draft' })
  const rDigest = buildRetrievalReceipt(index, { query: '人物对白 报道动词 译者风格 翻译策略', object: null, budgetMode: 'digest' })
  const rQa = buildRetrievalReceipt(index, { query: '人物对白 报道动词 译者风格 翻译策略', object: null })
  check('P2 预算档位：qa 仍 6 条 / 8000 字；draft 12 条 / 16000 字；digest 12 条 / 12000 字',
    rQa.budget.maxIncluded === 6 && rQa.budget.maxTotalChars === 8000 && rQa.budget.budgetMode === 'qa'
      && rDraft.budget.maxIncluded === 12 && rDraft.budget.maxTotalChars === 16000 && rDraft.budget.budgetMode === 'draft'
      && rDigest.budget.maxIncluded === 12 && rDigest.budget.maxTotalChars === 12000 && rDigest.budget.budgetMode === 'digest')
  const rUnknown = buildRetrievalReceipt(index, { query: '人物对白', object: null, budgetMode: 'anything' })
  check('P2 预算档位：未知档位回退 qa（不接受客户端自定义超限）', rUnknown.budget.budgetMode === 'qa' && rUnknown.budget.maxTotalChars === 8000)
}

// ── A：素材显示名与质量标记（§4.1） ──
{
  const rawNotes = [
    { id: 'ann1', kind: 'zotero-annotation', title: '访谈 · p.6 · 批注', content: '：、我只是想和全世＾？人民－起分享美好 【ＥＢ／〇Ｌ］．□□的东西', source: { itemKey: 'KANN', page: 6, color: '#ffd400' } },
    { id: 'ann2', kind: 'zotero-annotation', title: '访谈 · p.6 · 批注', content: '这里讨论翻译策略与读者接受。', source: { itemKey: 'KANN', page: 6, color: '#ff6666' } },
    { id: 'zn1', kind: 'zotero-note', title: '访谈 · 笔记', content: '# 闵福德：翻译四难\n正文内容。', source: { kind: 'zotero-note', itemKey: 'KANN' } },
    { id: 'fb1', kind: 'file-block', title: '讲义 · 段 4', content: '在英语句法中，信息结构通常遵循清晰的重心梯度。', source: { kind: 'file-block', fileName: '副词从句压缩讲义.docx', heading: '第二章›路径 A', blockIndex: 4 } },
  ]
  const rawRefs = [
    { key: 'KANN', title: '访谈闵福德：翻译的艺术与选择', creators: [{ lastName: '朱' }], date: '2017', abstractNote: '本文访谈了闵福德。' },
    { key: 'KDUP1', title: '同名文献研究', creators: [{ lastName: '甲' }], date: '2026', abstractNote: '第一篇摘要讨论统计方法。' },
    { key: 'KDUP2', title: '同名文献研究', creators: [{ lastName: '乙' }], date: '2026', abstractNote: '第二篇摘要聚焦文本细读。' },
  ]
  const map = buildMaterialTitleMap({ notes: rawNotes, refs: rawRefs })
  const t1 = materialTitleOf(map, 'annotation', 'ann1')
  const t2 = materialTitleOf(map, 'annotation', 'ann2')
  check('A 显示名：批注为「文献短名 · p.N · 首句」，同名不再两行完全一样',
    t1.includes('访谈闵福德') && t1.includes('p.6') && t1 !== t2 && t2.includes('这里讨论翻译策略'), { t1, t2 })
  check('A 显示名：Zotero 笔记取首个小标题；文档段落取文件名 + 小节',
    materialTitleOf(map, 'note', 'zn1').includes('闵福德：翻译四难') && materialTitleOf(map, 'note', 'fb1') === '副词从句压缩讲义 · 路径 A',
    { zn1: materialTitleOf(map, 'note', 'zn1'), fb1: materialTitleOf(map, 'note', 'fb1') })
  check('A 显示名：文献为「短标题 · 年份 · 作者」，重复标题强制带摘要首句区分',
    materialTitleOf(map, 'ref', 'KANN').includes('2017') && materialTitleOf(map, 'ref', 'KANN').includes('朱')
      && materialTitleOf(map, 'ref', 'KDUP1').includes('第一篇摘要') && materialTitleOf(map, 'ref', 'KDUP2').includes('第二篇摘要')
      && map.get('ref|KDUP1').duplicateRef === true,
    [materialTitleOf(map, 'ref', 'KANN'), materialTitleOf(map, 'ref', 'KDUP1'), materialTitleOf(map, 'ref', 'KDUP2')])
  check('A 质量标记：OCR 噪声检测命中全角字母 / 缺字框 / 标点连排，正常批注不误标',
    detectOcrNoise(rawNotes[0].content).noisy === true && detectOcrNoise('正常的中文批注，讨论译本风格。').noisy === false
      && detectOcrNoise('This is a normal English annotation.').noisy === false)
  const aIndex = buildRetrievalIndex({ chapters: [], notes: rawNotes, refs: rawRefs })
  const noisyChunks = aIndex.chunks.filter(c => c.sourceId === 'ann1')
  const cleanChunks = aIndex.chunks.filter(c => c.sourceId === 'ann2')
  check('A 索引：批注带统一显示名与 ocrNoise 标记；正常批注不标；文献带 duplicateRef',
    noisyChunks.length > 0 && noisyChunks.every(c => c.ocrNoise === true && c.title === t1)
      && cleanChunks.length > 0 && cleanChunks.every(c => !c.ocrNoise && c.title === t2)
      && aIndex.chunks.filter(c => c.sourceType === 'ref' && c.sourceId === 'KDUP1').every(c => c.duplicateRef === true),
    { noisy: noisyChunks[0], clean: cleanChunks[0] })
  const aReceipt = buildRetrievalReceipt(aIndex, { query: '全世 人民 分享美好 翻译', object: null })
  const noisyRef = aReceipt.included.find(r => r.sourceType === 'annotation' && r.sourceId === 'ann1')
  check('A 回执：OCR 标记透传到候选 / included；未标 OCR 的不带该字段',
    !!noisyRef && noisyRef.ocrNoise === true && aReceipt.included.filter(r => r.sourceId !== 'ann1').every(r => !r.ocrNoise),
    { included: aReceipt.included.map(r => [r.sourceId, r.ocrNoise]) })
  const prompt = buildWorkspaceAssistantPrompt({ project: { name: 'p' }, object: null, question: '访谈里说了什么', references: [{ ...noisyRef, citeIndex: 1, included: true }] })
  check('A 提示词：OCR 片段标注「来源为 OCR 文本，可能有识别错误」，并在系统规则里要求不要复述乱码',
    prompt.prompt.includes('来源为 OCR 文本，可能有识别错误') && prompt.system.includes('不要当成作者原话或观点复述'))
  const pv = previewRetrievalScope(aIndex, { scope: { v: 1, bounded: true, items: [{ kind: 'annotation', id: 'ann1', role: 'read' }] } })
  check('A 预检：条目带统一显示名、ocrNoise 与颜色 / 页码',
    pv.items[0].title === t1 && pv.items[0].ocrNoise === true && pv.items[0].sourceColor === '#ffd400' && pv.items[0].page === 6,
    pv.items[0])
}

// ── D：检索诚实化（未命中原因 / 预检分组占用） ──
{
  const dScope = {
    v: 1, bounded: true,
    items: [
      { kind: 'note', id: 'n_strategy', role: 'search' },
      { kind: 'note', id: 'n_style', role: 'search' },
      { kind: 'note', id: 'n_review', role: 'read' },
    ],
  }
  const r = buildRetrievalReceipt(index, { query: '归化异化 文化专名', object: null, scope: dScope })
  const hit = (r.included || []).some(c => c.sourceType === 'note' && c.sourceId === 'n_strategy')
  const readIn = (r.included || []).some(c => c.sourceType === 'note' && c.sourceId === 'n_review' && c.origin === 'scope')
  const misses = Array.isArray(r.scopeMisses) ? r.scopeMisses : []
  const missStyle = misses.find(m => m.kind === 'note' && m.id === 'n_style')
  check('D 回执：未命中的范围搜索条目带一句原因（关键词未命中），已送入 / 每轮都读的不算未命中',
    hit && readIn && !!missStyle && missStyle.reason === '关键词未命中' && missStyle.role === 'search'
      && !misses.some(m => m.id === 'n_strategy' || m.id === 'n_review'),
    { included: (r.included || []).map(c => [c.sourceId, c.origin]), misses })
  const staleScope = { v: 1, bounded: true, items: [{ kind: 'note', id: 'n_style', role: 'search', loc: { label: '选段', ranges: [{ start: 0, end: 4, head: '不存在的头' }], msgs: [] } }] }
  const rStale = buildRetrievalReceipt(index, { query: '归化异化 文化专名', object: null, scope: staleScope })
  const missStale = (rStale.scopeMisses || []).find(m => m.id === 'n_style')
  check('D 回执：选段定位失效的范围条目给出「选段定位失效」原因（不假装命中）',
    !!missStale && missStale.reason === '选段定位失效', rStale.scopeMisses)
  const pv = previewRetrievalScope(index, {
    scope: { v: 1, bounded: true, items: [{ kind: 'note', id: 'n_strategy', role: 'read' }] },
    attachments: [{ sourceType: 'note', sourceId: 'n_style', title: '摘录', locator: '素材详情', excerpt: '译者指纹的计量研究摘录。' }],
  })
  check('D 预检：分组显示「仅这一轮 / 每轮都读 / 按问题查找」各自占用（段数与字数）',
    pv.totals.attachSegments === 1 && pv.totals.attachChars > 0
      && pv.totals.readSegments >= 1 && pv.totals.readChars > 0
      && pv.totals.attachSegments + pv.totals.readSegments === pv.totals.includedSegments,
    pv.totals)
}

console.log(`\nassistant retrieval ok（${passed} 项；有答案 Top-1 ${top1Hits}/${evalQueries.length}）`)
