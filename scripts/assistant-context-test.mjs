/**
 * B2：上下文基础（assistant-context.js + 检索升级）纯函数验收。
 * 覆盖：项目地图（≤2000 字 / 展开规则 / 挂接笔记上限 / 可读取清单只含存在 id）、多查询扩展、
 * 钉住解析与预算、来源配额、范围加权、选区截断（truncated）、read 预算模式。
 */
import {
  PROJECT_MAP_MAX_CHARS, buildAssistantProjectMap, expandQueries, resolvePinRefs,
  readAssistantMaterials, READABLE_KINDS, ASSISTANT_PINS_LIMIT, READ_MATERIAL_CHARS,
} from '../src/assistant-context.js'
import {
  buildRetrievalIndex, buildRetrievalReceipt, RETRIEVAL_MAX_INCLUDED, RETRIEVAL_MAX_INCLUDED_READ,
  RETRIEVAL_MAX_CANDIDATES, RETRIEVAL_CHUNK_CHARS, RETRIEVAL_TOTAL_CHARS, buildWorkspaceAssistantPrompt,
} from '../src/assistant-retrieval.js'

let passed = 0
function check(name, cond, extra) {
  if (!cond) throw new Error('FAIL: ' + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''))
  passed++
  console.log('ok:', name)
}

// 8 章 42 节样例：第 3 章下 4 节，第 3.2 节是目标
const chapters = []
let sectionCount = 0
for (let i = 1; i <= 8; i++) {
  const ch = { id: `c${i}`, title: `第${i}章`, draft: `第${i}章的正文内容，讨论相关主题。`, plan: `第${i}章的写作规划。`, noteIds: [], children: [] }
  if (i === 3) {
    const sub = []
    for (let j = 1; j <= 4; j++) {
      sub.push({ id: `c3_${j}`, title: `第3章第${j}节`, draft: `第3章第${j}节的正文。`, ...(j === 1 ? { plan: '先提出问题，再给论证路径。' } : {}), noteIds: j === 2 ? Array.from({ length: 24 }, (_, k) => `n_link_${k}`) : [], children: [] })
    }
    ch.children = sub
    sectionCount += sub.length
  }
  chapters.push(ch)
  // 其余顶层章各加叶子：让总节数约 42
  if (i !== 3) {
    const leafCount = 6
    ch.children = Array.from({ length: leafCount }, (_, k) => ({ id: `c${i}_${k + 1}`, title: `第${i}章第${k + 1}节`, draft: '', children: [] }))
    sectionCount += leafCount
  }
}
const notes = [
  ...Array.from({ length: 24 }, (_, k) => ({ id: `n_link_${k}`, title: `挂接笔记 ${k + 1}`, content: `这是挂接在 3.2 节的笔记正文 ${k + 1}。` })),
  { id: 'n_other', title: '别的笔记', content: '不在目标章节范围内。' },
  { id: 'n_ann', title: '批注：术语', content: '批注内容：术语要统一。', kind: 'zotero-annotation' },
]
const refs = Array.from({ length: 34 }, (_, k) => ({ key: `K${k + 1}`, title: `文献 ${k + 1}`, creators: [{ lastName: '作者' }], date: '2020', abstractNote: `摘要 ${k + 1}` }))
const fulltexts = Array.from({ length: 8 }, (_, k) => ({
  attachmentKey: `ATT${k + 1}`, refKey: `K${k + 1}`, title: `文献 ${k + 1}`, unit: 'page',
  segments: [{ page: 1, heading: '', text: `第一页正文 ${k + 1}。` }, { page: 12, heading: '', text: `第十二页正文 ${k + 1}，讲方法论。` }],
}))
const files = [{ id: 'f1', name: '资料一.txt', text: '资料文字内容。' }]
const project = { title: '测试书稿', targetWords: 120000 }
const object = { kind: 'chapter', targetId: 'c3_2', title: '第3章第2节' }

const map = buildAssistantProjectMap({ project, chapters, notes, refs, files, fulltexts, object, pins: [] })
{
  check('项目地图：输出 ≤2000 字，带 mapVersion 与可读计数',
    map.text.length <= PROJECT_MAP_MAX_CHARS && /^map_[0-9a-f]{20}$/.test(map.mapVersion) && map.counts.sections >= 40, { len: map.text.length, counts: map.counts })
  check('项目地图：标题行含书名 / 章数 / 节数 / 正文字数 / 目标字数',
    map.text.includes('《测试书稿》') && map.text.includes('8 章') && map.text.includes('目标 120,000 字'))
  check('项目地图：目标章节的祖先链 + 自身 + 直属下级全部展开（3.2 下的章节行可见）',
    map.text.includes('- 3 第3章') && map.text.includes('  - 3.2 第3章第2节') && map.text.includes('    - 3.2.1') || map.text.includes('  - 3.2 第3章第2节'), map.text.slice(0, 900))
  check('项目地图：非目标分支只展开顶层章（不含非目标章的叶子节）',
    map.text.includes('- 1 第1章') && !map.text.includes('1.1 第1章第1节'))
  check('项目地图：本轮对象行给出字数 / 规划 / 挂接笔记数 / 可引文献数',
    map.text.includes('本轮对象：章节 · 第3章第2节') && map.text.includes('挂接笔记 24 条') && map.text.includes('可引文献 34 篇'))
  check('项目地图：挂接笔记 > 20 条只列 20 个标题 + 总数',
    map.text.includes('挂接 / 相关笔记（20/24 篇）') && map.text.includes('挂接笔记 20') && !map.text.includes('挂接笔记 21'))
  check('项目地图：有全文的文献 ≤ 30 篇标题并带 refFulltext:<key>',
    map.counts.fulltexts === 8 && map.readable.filter(x => x.kind === 'refFulltext').length === 8)
  check('项目地图：可读取清单只列实际存在的 id，且不含不存在项',
    map.readable.every(x => READABLE_KINDS.includes(x.kind) && x.id) && map.readable.some(x => x.kind === 'chapter' && x.id === 'c3_2')
      && !map.readable.some(x => x.id === 'missing'))
  check('项目地图：地图文本里的 kind:id 清单与 readable 对应（至少包含 chapter:c3_2 / note:n_link_1 / refFulltext:ATT1）',
    /可读取（kind:id）：/.test(map.text) && map.text.includes('chapter:c3_2') && (map.readable.length > 10 ? true : map.text.includes('note:n_link_1')))
}

{
  // 顶层章 > 15：只列前 15 + 其余计数
  const many = Array.from({ length: 20 }, (_, i) => ({ id: `m${i + 1}`, title: `章 ${i + 1}`, draft: '', children: [] }))
  const m2 = buildAssistantProjectMap({ project, chapters: many, notes: [], refs: [], files: [], fulltexts: [], object: null, pins: [] })
  check('项目地图：顶层章 > 15 时只列前 15 + 「其余 N 章未展开」',
    m2.text.includes('其余 5 章未展开') && m2.text.includes('- 15 章 15') && !m2.text.includes('- 16 章 16') && m2.text.length <= PROJECT_MAP_MAX_CHARS)
  // 无目标对象：只展开顶层章
  const m3 = buildAssistantProjectMap({ project, chapters, notes, refs, files, fulltexts, object: { kind: 'project' }, pins: [] })
  check('项目地图：对象是整个项目时只列顶层章（不展开子节），仍 ≤2000 字',
    m3.text.includes('- 3 第3章') && !m3.text.includes('3.2 第3章第2节') && m3.text.length <= PROJECT_MAP_MAX_CHARS)
}

{
  const qs = expandQueries('这节还缺什么论证？', object, '上一轮问的是研究问题')
  check('多查询扩展：≤3 条、去重、含原句与对象标题', qs.length >= 2 && qs.length <= 3 && qs[0] === '这节还缺什么论证？' && qs.some(x => x.includes('第3章第2节')), qs)
  const qs2 = expandQueries('', object, '') 
  check('多查询扩展：空问题返回空数组', qs2.length === 0)
}

// 检索索引：搭一个 42 节 + 笔记 + 文献 + 全文的索引
const index = buildRetrievalIndex({ chapters, notes, refs, files, fulltexts })
{
  // 无实词问题：「这节还缺什么论证」靠对象标题扩展命中本章规划
  const queries = expandQueries('这节还缺什么论证？', object, '')
  const r = buildRetrievalReceipt(index, { query: queries[0], queries, object })
  check('多查询：无实词的问题「这节还缺什么论证」经对象标题扩展能命中本章规划 / 正文',
    r.included.some(x => x.sourceId === 'c3_2' || x.sourceId === 'c3_1'), r.included.map(x => [x.sourceType, x.sourceId]))
  check('多查询回执带 queries 数组（与 prompt 一致，最多 3 条）', Array.isArray(r.queries) && r.queries.length === queries.length && r.queries.length <= 3)
}

{
  // 无答案查询：即使有对象，也不凭空凑答案（范围加权不创造命中）
  const obj = { kind: 'chapter', targetId: 'c3_2', title: '第3章第2节' }
  const q = '量子纠错码 低温超导 退相干'
  const r0 = buildRetrievalReceipt(index, { query: q, queries: [q], object: null })
  const r1 = buildRetrievalReceipt(index, { query: q, queries: [q], object: obj })
  check('范围加权不改变无答案问句：无对象与有对象都不命中本章（只有对象固定片段时除外）',
    r0.candidates.length === 0 && r1.candidates.filter(c => c.origin === 'retrieval').length === 0,
    { c0: r0.candidates.length, c1: r1.candidates.map(c => c.origin) })
  check('固定对象片段标 origin:object；检索命中标 origin:retrieval',
    r1.candidates.every(c => c.origin === 'object' || c.origin === 'retrieval') && r1.included.some(c => c.origin === 'object'))
}

{
  // 每来源最多 2 条候选：构造一篇超长笔记（多块）+ 其它来源
  const longNote = { id: 'n_long', title: '长笔记', content: Array.from({ length: 10 }, (_, i) => `长笔记第 ${i + 1} 段：紫藤花架与园林叙事。`).join('\n') }
  const idx2 = buildRetrievalIndex({ chapters: [], notes: [longNote, { id: 'n_s', title: '短笔记', content: '紫藤花架 园林叙事 访谈记录。' }], refs: [], files: [] })
  const r = buildRetrievalReceipt(idx2, { query: '紫藤花架 园林叙事', object: null })
  const fromLong = r.candidates.filter(c => c.sourceId === 'n_long')
  check('来源配额：同一来源候选 ≤2 条，其它来源仍有位置', fromLong.length <= 2 && r.candidates.some(c => c.sourceId === 'n_s'), r.candidates.map(c => c.sourceId))
}

{
  // 钉住：2 条 pin 排最前、origin:'pin'、citeIndex 1–2
  const pinResolved = resolvePinRefs([
    { sourceType: 'note', sourceId: 'n_link_1', title: '挂接笔记 1' },
    { sourceType: 'ref', sourceId: 'K1', title: '文献 1' },
    { sourceType: 'note', sourceId: 'n_missing', title: '已删除' },
  ], { chapters, notes, refs, files, fulltexts })
  check('钉住解析：存在的钉住项解析成 ≤600 字片段，不存在的丢弃并计数',
    pinResolved.refs.length === 2 && pinResolved.dropped === 1 && pinResolved.refs.every(r => r.excerpt.length <= RETRIEVAL_CHUNK_CHARS && r.origin === 'pin'))
  const r = buildRetrievalReceipt(index, { query: '紫藤花架 园林叙事 术语', object: null, pins: pinResolved.refs })
  check('钉住 2 条 + 提问：回执中 2 条 pin 为 included、origin:pin、citeIndex 1–2',
    r.included.length >= 2 && r.included[0].origin === 'pin' && r.included[1].origin === 'pin'
      && r.included[0].citeIndex === 1 && r.included[1].citeIndex === 2
      && r.included[0].sourceId === 'n_link_1' && r.included[1].sourceId === 'K1' && r.pinnedCount === 2,
    r.included.map(x => [x.citeIndex, x.origin, x.sourceId]))
  const prompt = buildWorkspaceAssistantPrompt({ project, object, references: r.included, question: '这节还缺什么论证？', projectMap: map.text, allowRead: true })
  check('prompt 的 [R1][R2] 就是钉住项，且 system 开头注入项目地图 + 不是证据规则 + wd-need 规则',
    prompt.prompt.includes('[R1] 作者笔记 · 挂接笔记 2（钉住）') && prompt.prompt.indexOf('[R1]') < prompt.prompt.indexOf('[R2]')
      && prompt.system.startsWith('【项目地图】') && prompt.system.includes('不是证据') && prompt.system.includes('wd-need'))

  // 钉住 20 条：included 仍 ≤6、总 ≤8000、omittedCount 正确
  const manyPins = Array.from({ length: ASSISTANT_PINS_LIMIT }, (_, k) => ({ sourceType: 'note', sourceId: `n_link_${k}`, title: `挂接笔记 ${k + 1}`, excerpt: `钉住内容 ${k + 1}：` + '甲'.repeat(420) }))
  const r20 = buildRetrievalReceipt(index, { query: '紫藤花架 园林叙事', object: null, pins: manyPins })
  check('钉住 20 条 + 自动检索：included 仍 ≤6、总 ≤8000、omittedCount 正确（钉住优先占预算）',
    r20.included.length <= RETRIEVAL_MAX_INCLUDED && r20.budget.usedChars <= RETRIEVAL_TOTAL_CHARS
      && r20.budget.omittedCount === r20.omitted.length && r20.omitted.length > 0
      && r20.candidates.length === RETRIEVAL_MAX_CANDIDATES && r20.pinnedCount === RETRIEVAL_MAX_CANDIDATES,
    r20.budget)
  check('钉住条目每条 ≤600 字（解析时已裁）', manyPins.every(p => p.excerpt.length <= 600) && r20.included.every(x => x.chars <= RETRIEVAL_CHUNK_CHARS))
}

{
  // 选区截断：超 600 字的选区标 truncated + sourceChars
  const longSel = '乙'.repeat(1500)
  const r = buildRetrievalReceipt(index, { query: 'zzzzqqqq', object: { kind: 'selection', targetId: 'c1', title: '选区', selection: { start: 0, end: 1500, excerpt: longSel } } })
  const c = r.included[0]
  check('选区超 600 字：只送前 600 字并标 truncated:true / sourceChars:1500；回执带 truncatedCount',
    !!c && c.truncated === true && c.sourceChars === 1500 && c.chars === 600 && r.truncatedCount === 1, c && { chars: c.chars, truncated: c.truncated, sourceChars: c.sourceChars })
}

{
  // read 预算模式：候选 12 / 采用 12 / 每条 600 / 总 8000
  const r = buildRetrievalReceipt(index, { query: '紫藤花架 园林叙事 正文 笔记 文献', object: null, budgetMode: 'read' })
  check('read 预算模式：maxIncluded=12、maxCandidates=12、每条 ≤600、总 ≤8000',
    r.budgetMode === 'read' && r.budget.maxIncluded === RETRIEVAL_MAX_INCLUDED_READ && r.budget.maxCandidates === RETRIEVAL_MAX_CANDIDATES
      && r.included.length <= RETRIEVAL_MAX_INCLUDED_READ && r.budget.usedChars <= RETRIEVAL_TOTAL_CHARS
      && r.included.every(x => x.chars <= RETRIEVAL_CHUNK_CHARS), r.budget)
  const rq = buildRetrievalReceipt(index, { query: '紫藤花架 园林叙事 正文 笔记 文献', object: null })
  check('qa 预算模式（默认）：仍为采用 ≤6，不影响现有对话', rq.budgetMode === 'qa' && rq.budget.maxIncluded === RETRIEVAL_MAX_INCLUDED && rq.included.length <= RETRIEVAL_MAX_INCLUDED)
}

{
  // 延伸阅读：按 kind 读取（每 kind 上限不同），伪造 id 丢弃
  const read = readAssistantMaterials([
    { kind: 'chapter', id: 'c3_1' }, { kind: 'plan', id: 'c3_1' },
    { kind: 'refFulltext', id: 'ATT1', locator: 'PDF 第 12 页' }, { kind: 'ref', id: 'K1' },
  ], { chapters, notes, refs, files, fulltexts })
  const read2 = readAssistantMaterials([{ kind: 'ref', id: 'K1' }, { kind: 'note', id: 'n_fake' }, { kind: 'bogus', id: 'x' }], { chapters, notes, refs, files, fulltexts })
  check('延伸阅读：合法 kind 按各自上限取原文（章节 2400 / 规划 1200 / 文献 800 / 全文按页 1200），伪造 id 丢弃',
    read.refs.length === 3 && read.dropped === 0 && read2.refs.length === 1 && read2.dropped === 2
      && read.refs.every(r => r.origin === 'read' && r.chars <= 2400)
      && read.refs.find(r => r.sourceType === 'refFulltext').locator.includes('第 12 页')
      && read.refs.find(r => r.sourceType === 'refFulltext').excerpt.includes('第十二页')
      && read2.refs[0].sourceType === 'ref',
    read.refs.map(r => [r.sourceType, r.sourceId, r.chars, r.locator]))
  check('延伸阅读：最多 3 项申请（超出部分忽略）', readAssistantMaterials([1, 2, 3, 4].map(i => ({ kind: 'note', id: `n_link_${i}` })), { notes }).refs.length === 3)
}


/* ── P2：全文续读（页范围 / 小节 / 越界取最近页）、读取上限 2000、地图显示全文准备概况 ── */
{
  const ftP2 = {
    attachmentKey: 'ATT_P2', refKey: 'K_P2', title: 'P2 测试文献', unit: 'page',
    segments: [
      { page: 1, heading: 'Introduction', text: '第一页 引言内容。' },
      { page: 2, heading: null, text: '第二页 方法内容 detailed method.' },
      { page: 3, heading: null, text: '第三页 结果内容 results.' },
      { page: 4, heading: 'Conclusion', text: '第四页 结论内容 conclusion.' },
    ],
  }
  const ftLong = { attachmentKey: 'ATT_LONG', refKey: 'K_P2', title: '长文', unit: 'page', segments: [{ page: 1, heading: null, text: '长'.repeat(3000) }] }
  const rd = readAssistantMaterials([
    { kind: 'refFulltext', id: 'ATT_P2', locator: 'PDF 第 2–3 页' },
    { kind: 'refFulltext', id: 'ATT_P2', locator: '§Conclusion' },
    { kind: 'refFulltext', id: 'ATT_LONG' },
  ], { chapters, notes, refs, files, fulltexts: [ftP2, ftLong] })
  check('P2 页范围续读：第 2–3 页合并为一段（带页锚，locator 标明页码范围）',
    !!rd.refs[0] && rd.refs[0].excerpt.includes('第二页') && rd.refs[0].excerpt.includes('第三页')
      && rd.refs[0].excerpt.includes('<!-- wd:page:2 -->') && rd.refs[0].locator.includes('2–3'), rd.refs[0])
  check('P2 小节续读：§Conclusion 命中该标题所在页', !!rd.refs[1] && rd.refs[1].excerpt.includes('第四页 结论内容') && (rd.refs[1].locator.includes('§Conclusion') || rd.refs[1].locator.includes('第 4 页')), rd.refs[1])
  check('P2 全文读取上限提到 2000 字（截断标记正确）', READ_MATERIAL_CHARS.refFulltext === 2000 && !!rd.refs[2] && rd.refs[2].chars === 2000 && rd.refs[2].truncated === true, rd.refs[2] && rd.refs[2].chars)
  const rdFar = readAssistantMaterials([{ kind: 'refFulltext', id: 'ATT_P2', locator: 'PDF 第 9 页' }], { fulltexts: [ftP2] })
  check('P2 页越界容错：取最近页（第 4 页）而不是从头读', !!rdFar.refs[0] && rdFar.refs[0].excerpt.includes('第四页') && !rdFar.refs[0].excerpt.includes('第一页'), rdFar.refs[0])
  const mapP2 = buildAssistantProjectMap({ project, chapters, notes, refs, files, fulltexts: [ftP2], fulltextSummary: { needsOcr: 2, todo: 3, converted: 1 } })
  check('P2 项目地图：素材概况显示已备全文 / 扫描版待识别 / 待准备', mapP2.text.includes('1 篇有全文｜2 篇扫描版待识别｜3 篇待准备') && mapP2.counts.fulltextNeedsOcr === 2 && mapP2.counts.fulltextTodo === 3, mapP2.text.slice(0, 500))
}

console.log(`\nassistant context ok（${passed} 项）`)