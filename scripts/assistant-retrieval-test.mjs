/**
 * R4：本地证据检索 v1（assistant-retrieval.js）验收与查询评测。
 * 21 个有答案查询覆盖笔记 / 批注 / 文献 / 文件；5 个无答案查询验证不会退回最近条目。
 */
import {
  RETRIEVAL_VERSION, RETRIEVAL_MAX_CANDIDATES, RETRIEVAL_MAX_INCLUDED,
  RETRIEVAL_CHUNK_CHARS, RETRIEVAL_TOTAL_CHARS,
  retrievalTokens, chunkRetrievalText, buildRetrievalIndex, rankRetrievalChunks,
  buildRetrievalReceipt, buildWorkspaceAssistantPrompt,
} from '../src/assistant-retrieval.js'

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
const files = [
  { id: 'f_interview', name: '田野访谈.txt', text: '受访者提到译稿中的夹注与反复修订。' },
  { id: 'f_design', name: '语料库设计.md', text: '检索式与对齐软件用于标注样本。' },
  { id: 'f_ethics', name: '课题组备忘.txt', text: '伦理审查与访谈提纲，以及匿名编号规则。' },
  { id: 'f_lecture', name: '课程讲义.txt', text: '叙事学中的聚焦、视角与声音。' },
  { id: 'f_review', name: '审稿意见.txt', text: '匿名评审建议补引关键文献并完善图表。' },
]
const chapters = [
  { id: 'c1', title: '第一章', draft: '这是第一章的正文，讨论研究背景。', requirement: '说明研究背景', children: [] },
  { id: 'c2', title: '第二章', draft: '这是第二章的正文，比较两种翻译策略。', requirement: '比较翻译策略', children: [] },
]

const allNotes = [...notes, ...annotations]
const index = buildRetrievalIndex({ chapters, notes: allNotes, refs, files })

{
  check('索引覆盖四类来源：note / annotation / ref / fileChunk，同时含章节与规划',
    index.version === RETRIEVAL_VERSION
      && index.stats.note === 6 && index.stats.annotation === 5 && index.stats.ref === 5 && index.stats.fileChunk === 5
      && index.stats.chapter >= 2 && index.stats.sources > 0, index.stats)
  check('chunk 长度 ≤ 600、id 稳定、hash / start / end 存在；再次构建 indexVersion 相同',
    index.chunks.every(c => c.text.length > 0 && c.text.length <= RETRIEVAL_CHUNK_CHARS && c.chunkId && c.hash && c.end >= c.start)
      && buildRetrievalIndex({ chapters, notes: allNotes, refs, files }).indexVersion === index.indexVersion)
  const edited = buildRetrievalIndex({ chapters, notes: [...allNotes.slice(0, 5), { ...allNotes[5], content: allNotes[5].content + '新补充内容' }], refs, files })
  check('任一内容变化 → indexVersion 变化', edited.indexVersion !== index.indexVersion)
  const parts = chunkRetrievalText('甲'.repeat(1300), { maxChars: 600, overlap: 80 })
  check('长文本分段：不超过 600 字，后段超出原文、可重叠定位', parts.length >= 2 && parts.every(p => p.text.length <= 600)
    && parts[0].end < 1300 && parts.at(-1).end === 1300)
}

// 21 个有答案检索：每个都要求目标成为第一命中；覆盖作者笔记 / Zotero 批注 / 文献 / 文件文字。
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
  ['田野访谈 夹注 反复修订', 'f_interview'],
  ['检索式 对齐软件 标注样本', 'f_design'],
  ['伦理审查 访谈提纲 匿名编号', 'f_ethics'],
  ['叙事学 聚焦 视角 声音', 'f_lecture'],
  ['匿名评审 补引 图表', 'f_review'],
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
  check('评测集 21 个有答案查询：目标来源 Top-1 命中率 ≥ 95%', top1Hits >= 20, { top1Hits, total: evalQueries.length })
  check('评测集 21 个有答案查询：每个 Top-1 included 都能用 chunkId 回到原段', locatable === top1Hits, { locatable, top1Hits })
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


/* ── P2：结构化全文按小节切块 + headingPath + 摘要卡前置进 prompt ── */
{
  const structuredFt = {
    attachmentKey: 'ATT_SEC', refKey: 'K_SEC', title: '结构化论文', unit: 'page',
    segments: [
      { page: 1, heading: 'Introduction', text: '# Introduction\n\nThis intro discusses garden narrative frames.\n\n## Background\n\nBackground covers previous translation studies.' },
      { page: 2, heading: 'Method', text: '# Method\n\nMethod builds a corpus of commentary texts.\n\n## Data\n\nData contains 120 aligned parallel segments.' },
    ],
  }
  const idx = buildRetrievalIndex({ fulltexts: [structuredFt] })
  const secChunks = idx.chunks.filter(c => c.sourceType === 'refFulltext')
  check('P2 按小节切块：4 个小节块（Introduction / Background / Method / Data），块内不跨标题',
    secChunks.length === 4 && secChunks.every(c => !/^#/m.test(c.text))
      && secChunks[0].headingPath.join('>') === 'Introduction' && !secChunks[0].text.includes('previous translation')
      && secChunks[1].headingPath.join('>') === 'Introduction>Background'
      && secChunks[2].headingPath.join('>') === 'Method'
      && secChunks[3].headingPath.join('>') === 'Method>Data', secChunks.map(c => [c.locator, c.headingPath]))
  check('P2 小节 locator：页码 + §标题路径（含层级）',
    secChunks[1].locator.startsWith('PDF 第 1 页 · §Introduction › Background') && secChunks[3].locator.startsWith('PDF 第 2 页 · §Method › Data'), secChunks[1].locator)
  const rSec = buildRetrievalReceipt(idx, { query: 'aligned parallel segments corpus data', object: null })
  check('P2 检索命中按小节返回并带 headingPath',
    rSec.included.some(c => c.sourceType === 'refFulltext' && Array.isArray(c.headingPath) && c.headingPath.join('>') === 'Method>Data'),
    rSec.included.map(c => [c.locator, c.headingPath]))
  const withCard = rSec.included.map(c => ({ ...c, paperCardSummary: '本文比较 120 组平行文本，讨论翻译策略分布。' }))
  const promptSec = buildWorkspaceAssistantPrompt({ project: { name: 'p' }, object: null, references: withCard, question: '方法是什么' }).prompt
  check('P2 摘要卡前置：prompt 每条参考前附「作者确认的摘要卡」≤200 字',
    promptSec.includes('作者确认的摘要卡：本文比较 120 组平行文本') && promptSec.includes('[R1] 文献全文')
      && (promptSec.match(/作者确认的摘要卡：/g) || []).length === withCard.length, promptSec.slice(promptSec.indexOf('【本次实际参考】'), promptSec.indexOf('【本次实际参考】') + 400))
  check('P2 提示词：wd-need 示例说明页范围 / 小节 locator',
    buildWorkspaceAssistantPrompt({ project: {}, object: null, references: [], question: 'q', allowRead: true }).system.includes('PDF 第 12–14 页'))
}

console.log(`\nassistant retrieval ok（${passed} 项；有答案 Top-1 ${top1Hits}/${evalQueries.length}）`)
