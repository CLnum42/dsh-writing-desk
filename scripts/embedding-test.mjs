/** 本地向量化（embedding）：设置归一化、/v1/embeddings 客户端、分块、缓存与 search_sources 混合检索。 */
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  normalizeEmbeddingEndpoint, normalizeEmbeddingModel, embedTexts, testEmbeddingConnection,
  cosineSimilarity, chunkSourceText, embeddingCacheStats, clearEmbeddingCache, EMBEDDING_DEFAULT_MODEL,
} from '../src/embedding.js'
import { buildAssistantGrounding } from '../src/assistant-grounding.js'
import { executeGroundingTool } from '../src/assistant-grounding.js'
import { derivedStats } from '../src/derived-cache.js'

let passed = 0
function check(name, cond, extra) {
  if (!cond) throw new Error('FAIL: ' + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''))
  passed++
  console.log('ok:', name)
}

/* 1) 设置归一化 */
check('本机地址允许 localhost / 127.0.0.1 / ::1，并去掉末尾斜杠', normalizeEmbeddingEndpoint('http://127.0.0.1:1234/') === 'http://127.0.0.1:1234' && normalizeEmbeddingEndpoint('http://localhost:1234/v1') === 'http://localhost:1234/v1' && normalizeEmbeddingEndpoint('http://[::1]:1234') === 'http://[::1]:1234')
check('非本机地址、凭据、查询串和非法协议被拒绝', ['http://example.com:1234', 'https://api.openai.com/v1', 'http://u:p@127.0.0.1:1234', 'http://127.0.0.1:1234?x=1', 'file:///tmp/x', '', 'not a url'].every(v => normalizeEmbeddingEndpoint(v) === ''))
check('模型名去空白、空值回落默认模型', normalizeEmbeddingModel('  qwen3   embed  ') === 'qwen3 embed' && normalizeEmbeddingModel('') === EMBEDDING_DEFAULT_MODEL && normalizeEmbeddingModel(null) === EMBEDDING_DEFAULT_MODEL)

/* 2) 分块与余弦 */
{
  const text = '第一句。'.repeat(80) + '第二段开头，' + '内容'.repeat(400)
  const chunks = chunkSourceText(text)
  check('分块非空、按句读切分、起点终点连续可还原', chunks.length > 1 && chunks[0].start === 0 && chunks[0].end <= 500 && text.slice(chunks[0].start, chunks[0].end).endsWith('。') && chunks.every((c, i) => c.end > c.start && (i === 0 || chunks[i - 1].end === c.start)))
  check('单条来源最多覆盖前 6000 字', chunks[chunks.length - 1].end <= 6000 && chunks.reduce((n, c) => n + c.end - c.start, 0) <= 6000)
  check('余弦相似度：同向 1、正交 0、反向 -1', Math.abs(cosineSimilarity([1, 2, 3], [2, 4, 6]) - 1) < 1e-6 && Math.abs(cosineSimilarity([1, 0], [0, 1])) < 1e-6 && Math.abs(cosineSimilarity([1, 0], [-1, 0]) + 1) < 1e-6)
}

/* 3) embedTexts / testEmbeddingConnection：本地假 /v1/embeddings 服务 */
const topics = [
  [/译|翻译|主体|能动|取舍|策略|决定|判断/, 0],
  [/番茄|晚餐|炒蛋|鸡蛋|菜/, 1],
  [/量子|退相干|物理/, 2],
]
function fakeVector(text) {
  const v = [0.01, 0.01, 0.01, 0.01]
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

/* 4) 混合检索（真实本地 mock 服务）、缓存与降级 */
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wd-embedding-test-'))
const translationText = '译者在翻译过程中做出取舍与决定。'.repeat(140)
const foodText = '晚餐做番茄炒蛋还是青椒鸡蛋。'.repeat(140)
const notes = [
  { id: 'n1', title: '翻译笔记', content: translationText },
  { id: 'n2', title: '生活笔记', content: foodText },
]
const store = { dataDir: tmp, getNotes: () => notes, getOutline: () => [], getEffectiveRefs: () => [] }
{
  requests.length = 0
  const g = buildAssistantGrounding({
    store, pid: 'p1', object: { kind: 'note', targetId: 'n1' },
    rawContext: { sources: ['n1', 'n2'], writing: false, webSearch: false },
    embedding: { enabled: true, endpoint: base, model: 'fake-model' },
  })
  check('启用 embedding 时挂钩运行期配置并启动后台预热', g.embedding && g.embedding.enabled === true && g.embedding.projectId === 'p1' && !!g.embedding.warm)
  await g.embedding.warm
  const sr = await executeGroundingTool(g, { name: 'search_sources', arguments: { query: '主观能动性' } })
  const tr = g.trace.filter(e => e.kind === 'search').pop()
  check('关键词 0 命中时由语义召回找到相关来源并标明语义数量', /\[S1\]/.test(sr.text) && !/\[S2\]/.test(sr.text) && /关键词 0 · 语义 1/.test(tr.text) && g.refs.length === 0, { text: sr.text, trace: tr.text })
  check('搜索片段不分配引用编号，仍需 read_source', g.refs.length === 0)
  check('向量缓存写到 derived/embeddings 并计入 derived 统计', fs.existsSync(path.join(tmp, 'derived', 'embeddings', 'p1.json')) && derivedStats(tmp).embeddingFiles === 1 && derivedStats(tmp).embeddingBytes > 0 && embeddingCacheStats(tmp).files === 1)

  const sr2 = await executeGroundingTool(g, { name: 'search_sources', arguments: { query: '番茄' } })
  check('有词面命中时关键词来源仍排在最前', /\[S2\]/.test(sr2.text) && sr2.text.indexOf('[S2]') < (sr2.text.indexOf('[S1]') === -1 ? 9999 : sr2.text.indexOf('[S1]')))

  // 新会话复用磁盘缓存：不应再次为来源分块发 embedding 请求（只剩查询 1 条）
  requests.length = 0
  const g2 = buildAssistantGrounding({
    store, pid: 'p1', object: { kind: 'note', targetId: 'n1' },
    rawContext: { sources: ['n1', 'n2'], writing: false, webSearch: false },
    embedding: { enabled: true, endpoint: base, model: 'fake-model' },
  })
  await g2.embedding.warm
  const sr3 = await executeGroundingTool(g2, { name: 'search_sources', arguments: { query: '翻译策略' } })
  const sentTexts = requests.flatMap(r => r.inputs)
  check('第二次加载同一项目时复用磁盘向量缓存，只向量化查询词', sentTexts.length === 1 && /\[S1\]/.test(sr3.text), { sentTexts: sentTexts.length, text: sr3.text })
  fs.rmSync(path.join(tmp, 'derived', 'embeddings'), { recursive: true, force: true })
  check('clearEmbeddingCache 只清向量缓存', clearEmbeddingCache(tmp).removed === true && embeddingCacheStats(tmp).files === 0 && derivedStats(tmp).embeddingBytes === 0)
}

{
  // 关键词权重高于语义（关键词第 1 名排在纯语义第 1 名之前）
  const g = buildAssistantGrounding({
    store: { ...store, dataDir: tmp }, pid: 'p2', object: { kind: 'note', targetId: 'n1' },
    rawContext: { sources: ['n1', 'n2'], writing: false, webSearch: false },
    embedding: { enabled: true, endpoint: base, model: 'fake-model' },
  })
  await g.embedding.warm
  const sr = await executeGroundingTool(g, { name: 'search_sources', arguments: { query: '番茄' } }, {
    searchSourcesSemantically: async ({ sources }) => ({ ok: true, hits: [{ s: sources[0], score: 0.99, start: 0, end: 10 }] }),
  })
  check('融合排序：关键词第 1 名在纯语义第 1 名之前', sr.text.indexOf('[S2]') >= 0 && sr.text.indexOf('[S2]') < sr.text.indexOf('[S1]'), sr.text)
}

{
  // 服务不可用：静默回退关键词，不抛错
  await new Promise(resolve => server.close(resolve))
  const g = buildAssistantGrounding({
    store: { ...store, dataDir: tmp }, pid: 'p3', object: { kind: 'note', targetId: 'n1' },
    rawContext: { sources: ['n1', 'n2'], writing: false, webSearch: false },
    embedding: { enabled: true, endpoint: base, model: 'fake-model' },
  })
  const sr = await executeGroundingTool(g, { name: 'search_sources', arguments: { query: '番茄' } })
  const tr = g.trace.filter(e => e.kind === 'search').pop()
  check('本地服务不可用时回退关键词并在轨迹说明', /\[S2\]/.test(sr.text) && /语义检索不可用，已回退关键词/.test(tr.text) && g.embedding.lastError)
  const srNone = await executeGroundingTool(g, { name: 'search_sources', arguments: { query: '不存在的词xyz' } })
  check('回退后无命中提示说明语义暂不可用', /没有检索到/.test(srNone.text) && /本地语义检索暂不可用/.test(srNone.text))
}

{
  // 未启用：完全走原有行为，不访问网络
  const g = buildAssistantGrounding({
    store, pid: 'p1', object: { kind: 'note', targetId: 'n1' },
    rawContext: { sources: ['n1', 'n2'], writing: false, webSearch: false },
  })
  const sr = await executeGroundingTool(g, { name: 'search_sources', arguments: { query: '番茄' } })
  const tr = g.trace.filter(e => e.kind === 'search').pop()
  check('未启用 embedding：g.embedding 为空、轨迹只写命中数', !g.embedding && /\[S2\]/.test(sr.text) && tr.text === '搜索来源：“番茄” → 命中 1 条')
}

fs.rmSync(tmp, { recursive: true, force: true })
console.log(`\nembedding ok（${passed} 项）`)