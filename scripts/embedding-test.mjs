/** 本地向量库：设置归一化、/v1/embeddings 客户端、全文分块、项目级手动建库 / 增量更新 / 取消、对话期有库才语义召回与降级。 */
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  normalizeEmbeddingEndpoint, normalizeEmbeddingModel, embedTexts, testEmbeddingConnection,
  cosineSimilarity, chunkSourceText, hashEmbeddingText, loadProjectIndex, deleteProjectEmbedding,
  loadEmbeddingIndexForChat, EMBEDDING_DEFAULT_MODEL, EMBEDDING_MAX_NOTE_CHARS,
} from '../src/embedding.js'
import { embeddingStatusForProject, buildProjectEmbedding } from '../src/embedding-build.js'
import { noteSourceText } from '../src/source-notes.js'
import { buildAssistantGrounding, executeGroundingTool } from '../src/assistant-grounding.js'
import { derivedStats } from '../src/derived-cache.js'

let passed = 0
function check(name, cond, extra) {
  if (!cond) throw new Error('FAIL: ' + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''))
  passed++
  console.log('ok:', name)
}

/* 1) 设置归一化 / 分块 / 余弦 */
check('本机地址允许 localhost / 127.0.0.1 / ::1，并去掉末尾斜杠',
  normalizeEmbeddingEndpoint('http://127.0.0.1:1234/') === 'http://127.0.0.1:1234'
  && normalizeEmbeddingEndpoint('http://localhost:1234/v1') === 'http://localhost:1234/v1'
  && normalizeEmbeddingEndpoint('http://[::1]:1234') === 'http://[::1]:1234')
check('非本机地址、凭据、查询串和非法协议被拒绝',
  ['http://example.com:1234', 'https://api.openai.com/v1', 'http://u:p@127.0.0.1:1234', 'http://127.0.0.1:1234?x=1', 'file:///tmp/x', '', 'not a url'].every(v => normalizeEmbeddingEndpoint(v) === ''))
check('模型名去空白、空值回落默认模型',
  normalizeEmbeddingModel('  qwen3   embed  ') === 'qwen3 embed' && normalizeEmbeddingModel('') === EMBEDDING_DEFAULT_MODEL && normalizeEmbeddingModel(null) === EMBEDDING_DEFAULT_MODEL)
{
  const plain = '第一句。'.repeat(80) + '第二段开头，' + '内容'.repeat(400)
  const chunks = chunkSourceText(plain)
  check('分块非空、按句读切分、起点终点连续可还原',
    chunks.length > 1 && chunks[0].start === 0 && chunks[0].end <= 500
    && plain.slice(chunks[0].start, chunks[0].end).endsWith('。')
    && chunks.every((c, i) => c.end > c.start && (i === 0 || chunks[i - 1].end === c.start)))
  const long = '译者在翻译过程中做出取舍与决定。'.repeat(500) // > 6000 字
  const all = chunkSourceText(long)
  check('默认全文索引：不再截断在 6000 字，超长笔记最后一块覆盖到全文末尾',
    long.length > 6000 && all[all.length - 1].end === long.length && all.reduce((n, c) => n + (c.end - c.start), 0) === long.length && EMBEDDING_MAX_NOTE_CHARS === 300000)
  const capped = chunkSourceText(long, { maxChars: 1200 })
  check('仍保留可选的 maxChars 上限（测试 / 特殊压缩用）', capped.length > 0 && capped[capped.length - 1].end === 1200)
  check('余弦相似度：同向 1、正交 0、反向 -1',
    Math.abs(cosineSimilarity([1, 2, 3], [2, 4, 6]) - 1) < 1e-6 && Math.abs(cosineSimilarity([1, 0], [0, 1])) < 1e-6 && Math.abs(cosineSimilarity([1, 0], [-1, 0]) + 1) < 1e-6)
}

/* 2) embedTexts / testEmbeddingConnection：本地假 /v1/embeddings 服务 */
const topics = [
  [/译|翻译|主体|能动|取舍|策略|决定|判断/, 0],
  [/番茄|晚餐|炒蛋|鸡蛋|菜/, 1],
  [/量子|退相干|物理/, 2],
  [/赋格|音乐|旋律|乐章/, 3],
]
function fakeVector(text) {
  const v = [0, 0, 0, 0]
  for (const [re, idx] of topics) if (re.test(String(text))) v[idx] += 1
  return v
}
const requests = []
const server = http.createServer((req, res) => {
  let body = ''
  req.on('data', c => { body += c })
  req.on('end', () => {
    if (req.url !== '/v1/embeddings') { res.writeHead(404); res.end('not found'); return }
    let payload = {}
    try { payload = JSON.parse(body) } catch { /* ignore */ }
    const inputs = Array.isArray(payload.input) ? payload.input : [payload.input]
    requests.push({ model: payload.model, inputs })
    if (payload.model === 'test-http-500') { res.writeHead(500, { 'content-type': 'application/json' }); res.end('{"error":"boom"}'); return }
    if (payload.model === 'test-bad') { res.writeHead(200, { 'content-type': 'application/json' }); res.end('not json'); return }
    if (payload.model === 'test-short') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ data: [] })); return }
    const data = inputs.map((t, index) => ({ object: 'embedding', index, embedding: fakeVector(t) })).reverse()
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ object: 'list', model: payload.model || 'fake', data }))
  })
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const base = `http://127.0.0.1:${server.address().port}`
{
  const r = await embedTexts({ endpoint: base, model: 'fake-model', input: ['译者', '番茄'] })
  check('embedTexts 调用 /v1/embeddings 并按 index 还原顺序', r.dim === 4 && r.vectors.length === 2 && r.vectors[0][0] > 0.9 && r.vectors[1][1] > 0.9 && r.model === 'fake-model')
  check('请求体为 {model, input} 数组', requests[0].model === 'fake-model' && Array.isArray(requests[0].inputs) && requests[0].inputs.length === 2)
  const ok = await testEmbeddingConnection({ endpoint: base, model: 'fake-model' })
  check('testEmbeddingConnection 成功返回维度与耗时', ok.ok === true && ok.dim === 4 && ok.latencyMs >= 0 && ok.model === 'fake-model')
  const badEndpoint = await testEmbeddingConnection({ endpoint: 'http://example.com:1234', model: 'x' })
  check('测试连接拒绝非本机地址', badEndpoint.ok === false && /本机地址/.test(badEndpoint.error))
  const badJson = await testEmbeddingConnection({ endpoint: base, model: 'test-bad' })
  const shortR = await testEmbeddingConnection({ endpoint: base, model: 'test-short' })
  const http500 = await testEmbeddingConnection({ endpoint: base, model: 'test-http-500' })
  check('测试连接把非 JSON / 数量不一致 / HTTP 错误转成可读失败原因', badJson.ok === false && shortR.ok === false && http500.ok === false && /JSON/.test(badJson.error) && /数量/.test(shortR.error) && /500/.test(http500.error))
}

/* 3) 项目级向量库：手动建库 / 增量更新 / 原子覆盖 / 取消 / 对话期自动检测 */
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wd-embedding-test-'))
const translationText = '译者在翻译过程中做出取舍与决定。'.repeat(140)
const foodText = '晚餐做番茄炒蛋还是青椒鸡蛋。'.repeat(140)
const longFullText = '# 文献全文\n\n' + '普通研究内容。'.repeat(900) + '音乐赋格旋律分析。'.repeat(60)
let corpusNotes = [
  { id: 'n1', title: '翻译笔记', content: translationText },
  { id: 'n2', title: '生活笔记', content: foodText },
  { id: 'n3', title: '长篇全文笔记', kind: 'markdown', content: longFullText },
  { id: 'n4', title: '批注', kind: 'zotero-annotation', content: '批注内容不进入向量库' },
  { id: 'n5', title: '空笔记', content: '   ' },
]
const storeFor = (notes, pid = 'p1') => ({ dataDir: tmp, getNotes: () => notes, getOutline: () => [], getEffectiveRefs: () => [] })
const pid = 'p1'
const indexFile = path.join(tmp, 'derived', 'embeddings', `${pid}.json`)
{
  const st0 = embeddingStatusForProject({ dataDir: tmp, pid, notes: corpusNotes, model: 'fake-model' })
  check('未建库状态：empty / 不计入批注与空笔记 / 不可用', st0.state === 'empty' && st0.hasIndex === false && st0.usable === false && st0.totalNotes === 3 && st0.pendingNotes === 3, st0)
  check('未建库时对话配置自动忽略 embedding，只用关键词', !buildAssistantGrounding({
    store: storeFor(corpusNotes), pid, object: { kind: 'note', targetId: 'n1' },
    rawContext: { sources: ['n1', 'n2'], writing: false, webSearch: false },
    embedding: { endpoint: base, model: 'fake-model' },
  }).embedding)
}

{
  requests.length = 0
  const events = []
  const result = await buildProjectEmbedding({
    dataDir: tmp, pid, notes: corpusNotes, endpoint: base, model: 'fake-model',
    onProgress: ev => events.push(ev),
  })
  check('手动建库成功：覆盖全部 3 条研究笔记并返回统计', result.ok === true && result.unchanged === false && result.notes === 3 && result.dim === 4 && result.chunks > 3, result)
  check('建库只请求笔记分块，不含批注 / 空笔记 / 查询词', requests.every(r => r.inputs.every(t => !/批注内容/.test(t))) && requests.flatMap(r => r.inputs).length === result.chunks && events[0].type === 'start' && events.at(-1).type === 'progress' && events.at(-1).doneNotes === 3 && events.at(-1).doneChunks === result.chunks, { events, reqCount: requests.length })
  const idx = loadProjectIndex(tmp, pid)
  check('向量库单文件写到 derived/embeddings/<pid>.json 并计入 derived 统计',
    fs.existsSync(indexFile) && derivedStats(tmp).embeddingFiles === 1 && derivedStats(tmp).embeddingBytes > 0 && idx && Object.keys(idx.sources).sort().join(',') === 'n1,n2,n3')
  const longChunks = idx.sources.n3.chunks
  const cleanedLong = noteSourceText(corpusNotes[2])
  check('文献全文笔记超过 6000 字仍全文建库（最后一块覆盖到全文末尾）',
    cleanedLong.length > 6000 && longChunks.length > 12 && longChunks.at(-1).end === cleanedLong.length && longChunks[0].start === 0, { cleaned: cleanedLong.length, chunks: longChunks.length, lastEnd: longChunks.at(-1).end })
  const st1 = embeddingStatusForProject({ dataDir: tmp, pid, notes: corpusNotes, model: 'fake-model' })
  check('建库后状态：ready / 可用 / 无待更新 / 统计与文件一致', st1.state === 'ready' && st1.usable === true && st1.hasIndex === true && st1.changedNotes === 0 && st1.removedNotes === 0 && st1.pendingNotes === 0 && st1.indexedNotes === 3 && st1.indexedChunks === result.chunks && st1.bytes > 0 && st1.model === 'fake-model', st1)
  check('对话期索引按模型匹配加载：模型不同返回 null', !!loadEmbeddingIndexForChat(tmp, pid, 'fake-model') && loadEmbeddingIndexForChat(tmp, pid, 'other-model') === null && loadEmbeddingIndexForChat(tmp, 'p_none', 'fake-model') === null)
  const lazyIdx = loadEmbeddingIndexForChat(tmp, pid, 'fake-model')
  check('对话期索引只保留编码块、不预解码整库向量（已选来源才按需解码）',
    lazyIdx && lazyIdx.lazy === true && Array.isArray(lazyIdx.sources.n1.encodedChunks) && lazyIdx.sources.n1.chunks === undefined
      && Array.isArray(lazyIdx.sources.n3.encodedChunks) && loadProjectIndex(tmp, pid).sources.n1.chunks[0].vec instanceof Float32Array)
}

{
  // 对话期：建库后不再预热 / 不再自动向量化来源；仅在搜索时向量化查询词，并命中全文后半段
  requests.length = 0
  const before = fs.readFileSync(indexFile, 'utf8')
  const g = buildAssistantGrounding({
    store: storeFor(corpusNotes), pid, object: { kind: 'note', targetId: 'n1' },
    rawContext: { sources: ['n1', 'n2', 'n3'], writing: false, webSearch: false },
    embedding: { endpoint: base, model: 'fake-model' },
  })
  check('对话开始时只加载现有向量库，不预热、不发向量请求', !!g.embedding && g.embedding.warm === undefined && requests.length === 0, { req: requests.length })
  const sr = await executeGroundingTool(g, { name: 'search_sources', arguments: { query: '主观能动性' } })
  const tr = g.trace.filter(e => e.kind === 'search').pop()
  check('关键词 0 命中时由语义召回找到相关来源并标明语义数量，不分配引用编号',
    /\[S1\]/.test(sr.text) && !/\[S2\]/.test(sr.text) && /关键词 0 · 语义 1/.test(tr.text) && g.refs.length === 0, { text: sr.text, trace: tr.text })
  check('一次搜索只向量化查询词 1 条，向量库文件未被改写', requests.length === 1 && requests[0].inputs.length === 1 && requests[0].inputs[0] === '主观能动性' && fs.readFileSync(indexFile, 'utf8') === before, { requests })
  const reqBeforeRepeat = requests.length
  const srRepeat = await executeGroundingTool(g, { name: 'search_sources', arguments: { query: '主观能动性' } })
  check('同一轮内重复查询复用已算好的查询词向量，不重复请求本地服务', requests.length === reqBeforeRepeat && /\[S1\]/.test(srRepeat.text), { req: requests.length })
  const srLong = await executeGroundingTool(g, { name: 'search_sources', arguments: { query: '乐章' } })
  const trLong = g.trace.filter(e => e.kind === 'search').pop()
  check('全文笔记的后半段（>6000 字处）也能被语义召回', /\[S3\]/.test(srLong.text) && /关键词 0 · 语义 1/.test(trLong.text), { text: srLong.text, trace: trLong.text })
  const sr2 = await executeGroundingTool(g, { name: 'search_sources', arguments: { query: '番茄' } })
  check('有词面命中时关键词来源仍排在最前（关键词权重高于纯语义）', /\[S2\]/.test(sr2.text) && sr2.text.indexOf('[S2]') < (sr2.text.indexOf('[S1]') === -1 ? 9999 : sr2.text.indexOf('[S1]')), sr2.text)
}

{
  // 已改未重建的来源：跳过旧向量并提示；all stale 时连查询词都不向量化
  requests.length = 0
  const staleOne = corpusNotes.map(n => n.id === 'n1' ? { ...n, content: n.content + '补充一句。' } : n)
  const g = buildAssistantGrounding({
    store: storeFor(staleOne), pid, object: { kind: 'note', targetId: 'n1' },
    rawContext: { sources: ['n1', 'n2'], writing: false, webSearch: false },
    embedding: { endpoint: base, model: 'fake-model' },
  })
  const sr = await executeGroundingTool(g, { name: 'search_sources', arguments: { query: '主观能动性' } })
  const tr = g.trace.filter(e => e.kind === 'search').pop()
  check('部分来源索引过期：跳过旧向量、计入过期条数并提示更新', /1 条来源索引已过期/.test(tr.text) && g.refs.length === 0 && requests.length === 1, { trace: tr.text, req: requests.length })
  const srStaleHit = await executeGroundingTool(g, { name: 'search_sources', arguments: { query: '番茄' } })
  check('有命中时搜索结果也提醒模型：部分来源索引过期、未参与语义检索',
    /\[S2\]/.test(srStaleHit.text) && /1 条索引已过期，未参与语义检索/.test(srStaleHit.text), srStaleHit.text)
  requests.length = 0
  const staleAll = corpusNotes.map(n => (n.id === 'n1' || n.id === 'n2') ? { ...n, content: n.content + '再补一句。' } : n)
  const gAll = buildAssistantGrounding({
    store: storeFor(staleAll), pid, object: { kind: 'note', targetId: 'n1' },
    rawContext: { sources: ['n1', 'n2'], writing: false, webSearch: false },
    embedding: { endpoint: base, model: 'fake-model' },
  })
  const srAll = await executeGroundingTool(gAll, { name: 'search_sources', arguments: { query: '番茄' } })
  const trAll = gAll.trace.filter(e => e.kind === 'search').pop()
  check('所选来源全部过期：不调用向量服务，直接回退关键词并提示', /\[S2\]/.test(srAll.text) && /2 条来源索引已过期/.test(trAll.text) && requests.length === 0, { trace: trAll.text, req: requests.length })
}

{
  // 增量更新：只重算改动笔记 n2
  corpusNotes = corpusNotes.map(n => n.id === 'n2' ? { ...n, content: foodText + '今天加了一道菜。' } : n)
  const stale = embeddingStatusForProject({ dataDir: tmp, pid, notes: corpusNotes, model: 'fake-model' })
  check('改了一条笔记后状态为 stale：1 条待更新、仍可用未变动来源', stale.state === 'stale' && stale.usable === true && stale.changedNotes === 1 && stale.removedNotes === 0 && stale.pendingNotes === 1, stale)
  requests.length = 0
  const events = []
  const result = await buildProjectEmbedding({
    dataDir: tmp, pid, notes: corpusNotes, endpoint: base, model: 'fake-model',
    onProgress: ev => events.push(ev),
  })
  const sent = requests.flatMap(r => r.inputs)
  check('更新只重算改动条目：复用 2 条、只请求 n2 的分块', result.ok && result.unchanged === false && result.embeddedNotes === 1 && result.reusedNotes === 2 && events[0].reusedNotes === 2 && events[0].toEmbedNotes === 1 && sent.length === result.chunks - (loadProjectIndex(tmp, pid).sources.n1.chunks.length + loadProjectIndex(tmp, pid).sources.n3.chunks.length), { result, events: events[0], sent: sent.length })
  check('更新成功后原子覆盖：状态回到 ready 且新内容哈希入库', embeddingStatusForProject({ dataDir: tmp, pid, notes: corpusNotes, model: 'fake-model' }).state === 'ready' && loadProjectIndex(tmp, pid).sources.n2.hash === hashEmbeddingText(noteSourceText(corpusNotes[1])))
  const beforeText = fs.readFileSync(indexFile, 'utf8')
  requests.length = 0
  const noop = await buildProjectEmbedding({ dataDir: tmp, pid, notes: corpusNotes, endpoint: base, model: 'fake-model' })
  check('没有改动时更新不发请求、不改写文件', noop.ok === true && noop.unchanged === true && requests.length === 0 && fs.readFileSync(indexFile, 'utf8') === beforeText)
  corpusNotes = corpusNotes.filter(n => n.id !== 'n3')
  const staleRemoved = embeddingStatusForProject({ dataDir: tmp, pid, notes: corpusNotes, model: 'fake-model' })
  check('删除笔记后状态统计 removedNotes', staleRemoved.state === 'stale' && staleRemoved.removedNotes === 1 && staleRemoved.changedNotes === 0, staleRemoved)
  requests.length = 0
  const removed = await buildProjectEmbedding({ dataDir: tmp, pid, notes: corpusNotes, endpoint: base, model: 'fake-model' })
  check('只删了笔记时更新不发向量请求，直接重写索引并移除条目', removed.ok && removed.embeddedNotes === 0 && removed.removedNotes === 1 && requests.length === 0 && !loadProjectIndex(tmp, pid).sources.n3 && Object.keys(loadProjectIndex(tmp, pid).sources).sort().join(',') === 'n1,n2', removed)
}

{
  // 取消 / 失败不破坏旧向量库
  const cpid = 'pcancel'
  const c1 = [{ id: 'x1', title: '长笔记', content: longFullText }]
  const cfile = path.join(tmp, 'derived', 'embeddings', `${cpid}.json`)
  const first = await buildProjectEmbedding({ dataDir: tmp, pid: cpid, notes: c1, endpoint: base, model: 'fake-model' })
  check('取消测试前置：先完整建立一份向量库', first.ok && fs.existsSync(cfile))
  const before = fs.readFileSync(cfile, 'utf8')
  const modified = [{ id: 'x1', title: '长笔记', content: longFullText + '新增后续内容。'.repeat(20) }]
  let abortNow = false
  const aborted = await buildProjectEmbedding({
    dataDir: tmp, pid: cpid, notes: modified, endpoint: base, model: 'fake-model',
    isAborted: () => abortNow,
    onProgress: ev => { if (ev.type === 'progress' && ev.doneChunks > 0 && !abortNow) abortNow = true },
  })
  check('建库中途取消：返回 cancelled 且旧向量库文件保持原样', aborted.ok === false && aborted.cancelled === true && fs.readFileSync(cfile, 'utf8') === before, aborted)
  const failed = await buildProjectEmbedding({ dataDir: tmp, pid: cpid, notes: modified, endpoint: 'http://128.0.0.1:9', model: 'fake-model' })
  check('建库失败（地址非法）返回可读错误且不破坏旧向量库', failed.ok === false && /地址无效/.test(failed.error) && fs.readFileSync(cfile, 'utf8') === before, failed)
  check('取消测试项目的索引可被删除', (await deleteProjectEmbedding(tmp, cpid)).removed === true && !fs.existsSync(cfile))
}

{
  // 模型不一致：status 标出来；对话自动退关键词；重建会全部重算
  const mm = embeddingStatusForProject({ dataDir: tmp, pid, notes: corpusNotes, model: 'other-model' })
  check('模型与向量库不一致：state=model_mismatch、不可用、给出旧 / 当前模型', mm.state === 'model_mismatch' && mm.usable === false && mm.model === 'fake-model' && mm.currentModel === 'other-model', mm)
  requests.length = 0
  const g = buildAssistantGrounding({
    store: storeFor(corpusNotes), pid, object: { kind: 'note', targetId: 'n1' },
    rawContext: { sources: ['n1', 'n2'], writing: false, webSearch: false },
    embedding: { endpoint: base, model: 'other-model' },
  })
  const sr = await executeGroundingTool(g, { name: 'search_sources', arguments: { query: '番茄' } })
  const tr = g.trace.filter(e => e.kind === 'search').pop()
  check('模型已变时对话不加载旧向量库，只用关键词且不访问向量服务', !g.embedding && /\[S2\]/.test(sr.text) && tr.text === '搜索来源：“番茄” → 命中 1 条' && requests.length === 0, { trace: tr.text, req: requests.length })
  requests.length = 0
  const rebuilt = await buildProjectEmbedding({ dataDir: tmp, pid, notes: corpusNotes, endpoint: base, model: 'other-model' })
  check('模型变化后重建：全部重算（reusedNotes=0），新模型写入向量库', rebuilt.ok && rebuilt.reusedNotes === 0 && rebuilt.embeddedNotes === 2 && embeddingStatusForProject({ dataDir: tmp, pid, notes: corpusNotes, model: 'other-model' }).state === 'ready', rebuilt)
}

{
  // 同一轮语义检索失败一次后短路：后续搜索不再尝试本地服务
  const gBreak = buildAssistantGrounding({
    store: storeFor(corpusNotes), pid, object: { kind: 'note', targetId: 'n1' },
    rawContext: { sources: ['n1', 'n2'], writing: false, webSearch: false },
    embedding: { endpoint: base, model: 'other-model' },
  })
  let semanticCalls = 0
  const failDeps = { searchSourcesSemantically: async () => { semanticCalls++; return { ok: false, error: '模拟不可用' } } }
  const b1 = await executeGroundingTool(gBreak, { name: 'search_sources', arguments: { query: '番茄' } }, failDeps)
  const b2 = await executeGroundingTool(gBreak, { name: 'search_sources', arguments: { query: '翻译' } }, failDeps)
  check('同一轮语义检索失败一次后直接走关键词，不再重复调用语义服务',
    semanticCalls === 1 && /\[S2\]/.test(b1.text) && /\[S1\]/.test(b2.text)
      && /语义检索不可用，已回退关键词/.test(gBreak.trace.at(-1).text) && gBreak.embedding.lastError,
    { semanticCalls, b1: b1.text, b2: b2.text, trace: gBreak.trace.map(e => e.text) })
}

{
  // 服务不可用：静默回退关键词，不抛错
  await new Promise(resolve => server.close(resolve))
  const g = buildAssistantGrounding({
    store: storeFor(corpusNotes), pid, object: { kind: 'note', targetId: 'n1' },
    rawContext: { sources: ['n1', 'n2'], writing: false, webSearch: false },
    embedding: { endpoint: base, model: 'other-model' },
  })
  check('服务不可用但向量库可用时仍会尝试语义检索', !!g.embedding)
  const sr = await executeGroundingTool(g, { name: 'search_sources', arguments: { query: '番茄' } })
  const tr = g.trace.filter(e => e.kind === 'search').pop()
  check('本地服务不可用时回退关键词并在轨迹说明', /\[S2\]/.test(sr.text) && /语义检索不可用，已回退关键词/.test(tr.text) && g.embedding.lastError, { trace: tr.text })
  const srNone = await executeGroundingTool(g, { name: 'search_sources', arguments: { query: '不存在的词xyz' } })
  check('回退后无命中提示说明语义暂不可用', /没有检索到/.test(srNone.text) && /本地语义检索暂不可用/.test(srNone.text))
}

{
  // 删除向量库
  const del = await deleteProjectEmbedding(tmp, pid)
  const st = embeddingStatusForProject({ dataDir: tmp, pid, notes: corpusNotes, model: 'other-model' })
  check('删除项目向量库：删除文件、状态回到 empty、derived 统计归零', del.removed === true && del.bytes > 0 && !fs.existsSync(indexFile) && st.state === 'empty' && st.hasIndex === false && derivedStats(tmp).embeddingBytes === 0 && (await deleteProjectEmbedding(tmp, pid)).removed === false, { del, st })
}

fs.rmSync(tmp, { recursive: true, force: true })
console.log(`\nembedding ok（${passed} 项）`)
