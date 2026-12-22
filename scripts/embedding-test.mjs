/**
 * 向量检索（P2 混合召回，默认关）单元与集成测试。
 * 用本机 127.0.0.1 假 /v1/embeddings 服务端（真实 HTTP）覆盖：
 *   设置存取与脱敏（0600、掩码、非法地址 400）/ 端点拼接 / 批量与返回顺序 /
 *   向量缓存 derived/embeddings/<attachmentKey>.json（命中复用、换模型失效、全文变化后重算）/
 *   端点不可用回落纯 BM25（不抛错、消息脱敏）/ 向量召回 + RRF 融合 + 候选预算与同篇 ≤2 条仍生效 / 默认关零行为变化。
 */
import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'

const tmp = '/tmp/wd-embedding-test'
fs.rmSync(tmp, { recursive: true, force: true })
fs.mkdirSync(tmp, { recursive: true })
const zoteroDir = path.join(tmp, 'zotero')
process.env.WRITING_DESK_ZOTERO_DATA_DIR = zoteroDir
delete process.env.WRITING_DESK_EMBED_API_KEY

const { createStore } = await import('../src/store.js')
const Ft = await import('../src/fulltext/index.js')
const FtStore = await import('../src/fulltext/store.js')
const Embeddings = await import('../src/embeddings.js')
const Retrieval = await import('../src/assistant-retrieval.js')
const ProjectIndex = await import('../src/retrieval-index.js')

let passed = 0
function check(name, cond, extra) {
  if (!cond) throw new Error('FAIL: ' + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''))
  passed++
  console.log('ok:', name)
}

/* ── 假 /v1/embeddings 服务端（OpenAI 兼容） ── */
const SECRET_KEY = 'sk-embed-secret-1234567890abcd'
const srvState = { calls: [], fail: false, failBody: '', reverse: true, delayMs: 0 }
function vecFor(text) {
  const s = String(text || '')
  if (/翻译|translation|translate/i.test(s)) return [1, 0, 0]
  if (/语义|similar|semantic/i.test(s)) return [0.95, 0.05, 0]
  if (/语料|corpus/i.test(s)) return [0, 1, 0]
  return [0, 0, 1]
}
const server = http.createServer((req, res) => {
  let raw = ''
  req.on('data', c => { raw += c })
  req.on('end', async () => {
    if (srvState.delayMs) await new Promise(r => setTimeout(r, srvState.delayMs))
    if (req.method !== 'POST' || !/^\/v1\/embeddings$/.test(req.url || '')) {
      res.writeHead(404, { 'content-type': 'application/json' }); res.end('{"error":"not found"}'); return
    }
    let body = null
    try { body = JSON.parse(raw || '{}') } catch { /* ignore */ }
    srvState.calls.push({ url: req.url, auth: String(req.headers.authorization || ''), model: body && body.model, input: body && body.input })
    if (srvState.fail) {
      res.writeHead(500, { 'content-type': 'text/plain' }); res.end(srvState.failBody || 'embedding server exploded'); return
    }
    const input = Array.isArray(body && body.input) ? body.input : [body && body.input]
    const data = input.map((t, i) => ({ index: i, embedding: vecFor(t) }))
    const out = srvState.reverse ? data.slice().reverse() : data
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ object: 'list', model: body && body.model, data: out }))
  })
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const port = server.address().port
const baseUrl = `http://127.0.0.1:${port}`

/* ── 夹具：项目 + 两篇带派生全文的文献 ── */
function putStorage(key, filename, content) {
  const dir = path.join(zoteroDir, 'storage', key)
  fs.mkdirSync(dir, { recursive: true })
  const full = path.join(dir, filename)
  fs.writeFileSync(full, content)
  const st = fs.statSync(full)
  return { filename, size: st.size, mtimeMs: Math.round(st.mtimeMs) }
}
const dataDir = path.join(tmp, 'data')
const store = createStore(dataDir)
const pid = 'p_emb'
store.createProject({ id: pid, name: '向量检索测试', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() })

const src1 = putStorage('ATT1', 'one.pdf', 'PDF-ONE')
const src2 = putStorage('ATT2', 'two.pdf', 'PDF-TWO')
const refs = [
  { key: 'REF1', title: '生成式 AI 与翻译研究', attachments: [{ key: 'ATT1', filename: 'one.pdf', contentType: 'application/pdf', size: src1.size }], pdfKey: 'ATT1' },
  { key: 'REF2', title: '语料库方法论', attachments: [{ key: 'ATT2', filename: 'two.pdf', contentType: 'application/pdf', size: src2.size }], pdfKey: 'ATT2' },
]
store.saveRefs(pid, refs)
store.saveNotes(pid, [])

function writeDoc(attKey, src, pages) {
  const meta = {
    source: { filename: src.filename, size: src.size, mtimeMs: src.mtimeMs },
    extractor: 'pdftotext', extractorVersion: Ft.EXTRACTOR_VERSION, unit: 'page',
    quality: { mode: 'pdftotext', emptyPages: [], warnings: [] },
    elapsedMs: 1, createdAt: new Date().toISOString(),
  }
  return FtStore.writeFulltext(dataDir, attKey, { meta, pages: pages.map(p => ({ page: p.page, heading: null, text: p.text })) })
}
// ATT1 第 1 页很长（3 个「翻译」块，切成 ≥3 个分块）；第 2 页是普通正文
const longP1 = [1, 2, 3].map(n => `翻译研究段落${n}。` + '甲'.repeat(620)).join('')
writeDoc('ATT1', src1, [
  { page: 1, text: longP1 },
  { page: 2, text: '第二页讨论教学评价框架与 methodology-beta 的设计。' },
])
writeDoc('ATT2', src2, [
  { page: 1, text: '本文讨论语料库建设与双语平行文本的收集方法，包含 corpus-gamma 关键词。' },
])

const index = ProjectIndex.buildProjectRetrievalIndex(store, pid)
const ftChunks = index.chunks.filter(c => c.sourceType === 'refFulltext')
const att1Chunks = ftChunks.filter(c => c.sourceId === 'ATT1')

/* ── 1. 设置存取与脱敏（默认关） ── */
{
  const pub = Embeddings.publicEmbeddingSettings(dataDir)
  check('默认关闭：enabled=false / 默认端点 Ollama / 模型 bge-m3 / 无 Key',
    pub.enabled === false && pub.baseUrl === 'http://127.0.0.1:11434' && pub.model === 'bge-m3' && pub.hasKey === false && pub.keyMasked === '', pub)
  let err = null
  try { Embeddings.saveEmbeddingSettings(dataDir, { baseUrl: 'ftp://bad' }) } catch (e) { err = e }
  check('非法端点地址 → 400', !!err && err.status === 400, err && err.message)
  const saved = Embeddings.saveEmbeddingSettings(dataDir, { enabled: true, baseUrl: baseUrl + '/', model: 'bge-m3', apiKey: SECRET_KEY })
  check('保存后：enabled=true、端点去掉尾斜杠、安全视图只给掩码不含明文',
    saved.enabled === true && saved.baseUrl === baseUrl && saved.model === 'bge-m3' && saved.hasKey === true && saved.keyMasked === 'sk-…abcd' && !JSON.stringify(saved).includes(SECRET_KEY), saved)
  const rawFile = Embeddings.embeddingSettingsFile(dataDir)
  check('设置落盘 <dataDir>.embedding-settings.json，权限 0600', fs.readFileSync(rawFile, 'utf8').includes(SECRET_KEY) && (fs.statSync(rawFile).mode & 0o777) === 0o600)
  check('embeddingEndpoint：裸地址补 /v1/embeddings，带 /v1 的只补 /embeddings',
    Embeddings.embeddingEndpoint('http://127.0.0.1:11434') === 'http://127.0.0.1:11434/v1/embeddings'
      && Embeddings.embeddingEndpoint('http://127.0.0.1:11434/v1/') === 'http://127.0.0.1:11434/v1/embeddings'
      && Embeddings.embeddingEndpoint('https://api.example.com/v1') === 'https://api.example.com/v1/embeddings')
  const cleared = Embeddings.saveEmbeddingSettings(dataDir, { clearKey: true })
  check('clearKey 清除 Key', cleared.hasKey === false && cleared.keyMasked === '')
}

/* ── 2. embedTexts：批量 / 顺序 / 原生格式兜底 / 错误脱敏 ── */
{
  const s = Embeddings.readEmbeddingSettings(dataDir)
  srvState.calls = []
  const vecs20 = await Embeddings.embedTexts(s, Array.from({ length: 20 }, (_, i) => (i === 17 ? '语料 corpus' : `文本${i}`)), { timeoutMs: 5000 })
  check('批量：20 条按每批 ≤16 拆 2 次请求（16 + 4），全部返回 3 维', srvState.calls.length === 2 && srvState.calls[0].input.length === 16 && srvState.calls[1].input.length === 4 && vecs20.length === 20 && vecs20.every(v => v.length === 3), srvState.calls.map(c => c.input.length))
  check('返回顺序按 index 还原（服务端倒序返回也不乱）', vecs20[17][0] === 0 && vecs20[17][1] === 1 && vecs20[0][2] === 1, vecs20[17])
  check('请求体带 model：bge-m3', srvState.calls[0].model === 'bge-m3')
  // 原生 Ollama 形状 {embeddings:[[...]]} 兜底（注入 fetchImpl）
  const fakeFetch = async (url, init) => {
    const body = JSON.parse(init.body)
    return { ok: true, status: 200, text: async () => JSON.stringify({ embeddings: body.input.map(t => vecFor(t)) }) }
  }
  const native = await Embeddings.embedTexts(s, ['翻译', '语料'], { fetchImpl: fakeFetch })
  check('兼容原生 Ollama {embeddings:[[...]]} 返回', native.length === 2 && native[0][0] === 1 && native[1][1] === 1, native)
  // 非 2xx：错误消息脱敏
  Embeddings.saveEmbeddingSettings(dataDir, { apiKey: SECRET_KEY })
  srvState.fail = true
  srvState.failBody = `upstream error for key ${SECRET_KEY} tail abcd`
  let errMsg = ''
  try { await Embeddings.embedTexts(Embeddings.readEmbeddingSettings(dataDir), ['翻译'], { timeoutMs: 5000 }) } catch (e) { errMsg = e.message }
  srvState.fail = false; srvState.failBody = ''
  check('端点 500：抛错且消息里不含明文 Key（含尾号）', /向量端点返回 500/.test(errMsg) && !errMsg.includes(SECRET_KEY) && !errMsg.includes('abcd'), errMsg)
  // 形状不对
  const badFetch = async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ data: [] }) })
  let errShape = ''
  try { await Embeddings.embedTexts(s, ['翻译'], { fetchImpl: badFetch }) } catch (e) { errShape = e.message }
  check('端点返回数量/格式不对 → 明确报错', /数量或格式不对/.test(errShape), errShape)
  Embeddings.saveEmbeddingSettings(dataDir, { clearKey: true })
}

/* ── 3. cosineSimilarity / 连接测试 ── */
{
  check('cosineSimilarity：同向=1、正交=0、零向量=0', Math.abs(Embeddings.cosineSimilarity([1, 0], [2, 0]) - 1) < 1e-9 && Embeddings.cosineSimilarity([1, 0], [0, 1]) === 0 && Embeddings.cosineSimilarity([0, 0], [1, 0]) === 0)
  Embeddings.saveEmbeddingSettings(dataDir, { enabled: true, baseUrl, model: 'bge-m3' })
  const t = await Embeddings.testEmbeddingConnection(store)
  check('测试连接：返回 ok / 3 维 / 模型名与耗时', t.ok === true && t.dim === 3 && t.model === 'bge-m3' && t.latencyMs >= 0 && /连接正常/.test(t.message), t)
}

/* ── 4. buildVectorContext：缓存命中 / 复算 / 文本变化 / 端点失败回落 ── */
{
  // 默认关 → null（不发请求）
  Embeddings.saveEmbeddingSettings(dataDir, { enabled: false })
  srvState.calls = []
  const off = await Embeddings.buildVectorContext(store, pid, index, '翻译')
  check('关闭时 buildVectorContext 返回 null 且不发任何请求', off === null && srvState.calls.length === 0)

  Embeddings.saveEmbeddingSettings(dataDir, { enabled: true, baseUrl, model: 'bge-m3' })
  srvState.calls = []
  const ctx1 = await Embeddings.buildVectorContext(store, pid, index, '语义相近的说法')
  const cache1 = Embeddings.embeddingCacheFile(dataDir, 'ATT1')
  const cache2 = Embeddings.embeddingCacheFile(dataDir, 'ATT2')
  const cached1 = Embeddings.readEmbeddingCache(dataDir, 'ATT1')
  check('首次：为两篇全文的所有分块补算向量并写入 derived/embeddings/<attachmentKey>.json（model/dim/chunks）',
    ctx1 && ctx1.ok === true && ctx1.dim === 3 && ctx1.computed === ftChunks.length && ctx1.chunkVectors.size === ftChunks.length
      && fs.existsSync(cache1) && fs.existsSync(cache2) && cached1 && cached1.model === 'bge-m3' && cached1.dim === 3
      && cached1.chunks.length === att1Chunks.length && cached1.chunks.every(c => c.chunkId && Array.isArray(c.vector) && c.textHash),
    { ok: ctx1 && ctx1.ok, computed: ctx1 && ctx1.computed, chunks: ftChunks.length, cached: cached1 && cached1.chunks && cached1.chunks.length })
  check('查询句向量与「语义」相近（[0.95,0.05,0] 方向）', ctx1.queryVector[0] > 0.9)

  srvState.calls = []
  const ctx2 = await Embeddings.buildVectorContext(store, pid, index, '语义相近的说法')
  check('二次：复用缓存（computed=0），只对查询句发 1 次请求', ctx2.ok === true && ctx2.computed === 0 && srvState.calls.length === 1 && Array.isArray(srvState.calls[0].input) && srvState.calls[0].input.length === 1, srvState.calls.length)

  // 换模型 → 缓存失效重算
  Embeddings.saveEmbeddingSettings(dataDir, { model: 'bge-m3-v2' })
  srvState.calls = []
  const ctx3 = await Embeddings.buildVectorContext(store, pid, index, '语义相近的说法')
  const cachedAfterModel = Embeddings.readEmbeddingCache(dataDir, 'ATT1')
  check('换模型：缓存 model 不匹配 → 全部重算并更新缓存 model', ctx3.ok === true && ctx3.computed === ftChunks.length && cachedAfterModel.model === 'bge-m3-v2', { computed: ctx3.computed, model: cachedAfterModel && cachedAfterModel.model })

  // 全文内容变化（第 2 页改写）→ 索引重建 → 变化的那篇重算，另一篇仍命中缓存
  Embeddings.saveEmbeddingSettings(dataDir, { model: 'bge-m3' })
  await Embeddings.buildVectorContext(store, pid, index, '翻译') // 切回原模型，预热缓存
  writeDoc('ATT2', src2, [{ page: 1, text: '语料库更新版：新增访谈数据与 corpus-delta 关键词。' }])
  const index2 = ProjectIndex.buildProjectRetrievalIndex(store, pid)
  const ftChunks2 = index2.chunks.filter(c => c.sourceType === 'refFulltext')
  srvState.calls = []
  const ctx4 = await Embeddings.buildVectorContext(store, pid, index2, '语料')
  const cached2b = Embeddings.readEmbeddingCache(dataDir, 'ATT2')
  const ids2 = new Set(ftChunks2.filter(c => c.sourceId === 'ATT2').map(c => c.chunkId))
  check('全文变化后：只重算 ATT2 的新分块（ATT1 命中缓存），缓存只保留当前 chunkId',
    ctx4.ok === true && ctx4.computed === ids2.size && cached2b.chunks.length === ids2.size && cached2b.chunks.every(c => ids2.has(c.chunkId)), { computed: ctx4.computed, ids: ids2.size, cached: cached2b && cached2b.chunks && cached2b.chunks.length })

  // 端点失败：不抛错 → ok:false + message（脱敏）
  Embeddings.saveEmbeddingSettings(dataDir, { apiKey: SECRET_KEY })
  srvState.fail = true
  srvState.failBody = `500 secret=${SECRET_KEY}`
  const ctxBad = await Embeddings.buildVectorContext(store, pid, index2, '翻译')
  srvState.fail = false; srvState.failBody = ''
  check('端点失败：buildVectorContext 返回 ok:false + 脱敏 message（不抛错）',
    ctxBad && ctxBad.ok === false && /向量端点返回 500/.test(ctxBad.message) && !ctxBad.message.includes(SECRET_KEY), ctxBad)
  Embeddings.saveEmbeddingSettings(dataDir, { clearKey: true })
}

/* ── 5. 向量召回 + RRF 融合 + 回执（候选预算 / 同篇 ≤2 条） ── */
{
  const vecMap = new Map()
  for (const c of ftChunks) vecMap.set(c.chunkId, /翻译/.test(c.text) ? [0.95, 0.05, 0] : /语料/.test(c.text) ? [0, 1, 0] : [0.1, 0.1, 0.9])
  const vHits = Retrieval.rankRetrievalChunksByVector(index, [0.95, 0.05, 0], vecMap, { limit: 16, minScore: 0.25 })
  check('rankRetrievalChunksByVector：按余弦降序、低于 minScore 的丢弃（只留「翻译」块）',
    vHits.length >= 3 && vHits.every(c => /翻译/.test(c.text) && c.vectorScore > 0.9) && vHits[0].vectorScore >= vHits[1].vectorScore, vHits.map(c => [c.chunkId, c.vectorScore]))
  const vNone = Retrieval.rankRetrievalChunksByVector(index, [0, 0, -1], vecMap, { limit: 16, minScore: 0.25 })
  check('rankRetrievalChunksByVector：无正相关/低于阈值 → 空（不凑数）', vNone.length === 0, vNone.length)

  const bm25 = Retrieval.rankRetrievalChunks(index, '翻译研究段落', { limit: 6 })
  const vecHitList = Retrieval.rankRetrievalChunksByVector(index, [0.95, 0.05, 0], vecMap, { limit: 6, minScore: 0.25 })
  const fused = Retrieval.fuseRetrievalHits(bm25, vecHitList)
  const both = fused.filter(c => c.match === 'both')
  const kk = Retrieval.RETRIEVAL_RRF_K
  check('fuseRetrievalHits：两路都命中的 match=both 排最前，RRF 分 = Σ1/(k+rank)',
    fused.length >= 2 && both.length >= 1 && fused[0].match === 'both' && fused[0].rrf > fused[1].rrf
      && Math.abs(fused[0].rrf - Math.round((1 / (kk + fused[0].bm25Rank) + 1 / (kk + fused[0].vectorRank)) * 1e6) / 1e6) < 1e-9,
    fused.slice(0, 4).map(c => ({ m: c.match, rrf: c.rrf, b: c.bm25Rank, v: c.vectorRank })))
  const order = fused.map(c => c.rrf)
  check('fuseRetrievalHits：按 RRF 分降序且去重（chunkId 唯一）', order.every((v, i) => i === 0 || order[i - 1] >= v) && new Set(fused.map(c => c.chunkId)).size === fused.length)

  // 回执：纯关键词（无 vector 参数）不带 vector 字段
  const rKw = Retrieval.buildRetrievalReceipt(index, { query: '翻译' })
  check('未传 vector：mode=keyword 且回执不含 vector 字段（零行为变化）', rKw.mode === 'keyword' && !('vector' in rKw))

  // 回执：混合召回。查询句「语义相近的说法」与全文没有相同关键词 → BM25 无命中，向量命中「翻译」块
  const qVec = [0.95, 0.05, 0]
  const rHy = Retrieval.buildRetrievalReceipt(index, { query: '语义相近的说法', vector: { ok: true, model: 'bge-m3', dim: 3, queryVector: qVec, chunkVectors: vecMap, minScore: 0.25 } })
  const hyFt = rHy.candidates.filter(c => c.sourceType === 'refFulltext' && c.sourceId === 'ATT1')
  check('混合召回：BM25 无命中也能靠向量召回（mode=hybrid / notFound=false / 候选带 match=vector）',
    rHy.mode === 'hybrid' && rHy.notFound === false && rHy.included.length > 0 && hyFt.length > 0 && hyFt.every(c => c.match === 'vector') && rHy.vector.ok === true && rHy.vector.vectorHits > 0,
    { mode: rHy.mode, n: rHy.included.length, vec: rHy.vector, ft: hyFt.slice(0, 2).map(c => c.locator) })
  check('混合召回：同篇文献全文仍最多 2 条候选 + locator 带页码（ATT1 有 3 个「翻译」块被截到 2 条）',
    hyFt.length === 2 && hyFt.every(c => c.locator.startsWith('PDF 第 1 页')), hyFt.map(c => c.locator))
  check('混合召回：回执 vector 元信息（bm25Hits / vectorHits / fused / computed / dim）齐全',
    typeof rHy.vector.bm25Hits === 'number' && typeof rHy.vector.vectorHits === 'number' && rHy.vector.fused === true && rHy.vector.dim === 3 && rHy.vector.model === 'bge-m3', rHy.vector)

  // 同时有 BM25 命中的查询
  const rHy2 = Retrieval.buildRetrievalReceipt(index, { query: '教学评价框架 methodology-beta 翻译', vector: { ok: true, model: 'bge-m3', dim: 3, queryVector: qVec, chunkVectors: vecMap, minScore: 0.25 } })
  const f2 = rHy2.candidates.filter(c => c.sourceType === 'refFulltext' && c.sourceId === 'ATT1' && c.match === 'both')
  const firstNonBoth = rHy2.candidates.findIndex(c => c.match !== 'both')
  check('混合召回：关键词与向量同时命中的块标 match=both 且全部排在单路命中之前',
    rHy2.mode === 'hybrid' && f2.length >= 1 && firstNonBoth > 0 && rHy2.candidates.slice(0, firstNonBoth).every(c => c.match === 'both'),
    rHy2.candidates.slice(0, 4).map(c => [c.match, c.score]))

  // 向量可用但无命中 → 回落 keyword 结果，但在回执 vector 里如实标注
  const rHyNone = Retrieval.buildRetrievalReceipt(index, { query: '教学评价框架 methodology-beta', vector: { ok: true, model: 'bge-m3', dim: 3, queryVector: [0, 0, -1], chunkVectors: vecMap, minScore: 0.25 } })
  check('向量无命中：mode 仍为 keyword、结果与纯 BM25 一致，vector.vectorHits=0',
    rHyNone.mode === 'keyword' && rHyNone.vector.vectorHits === 0 && rHyNone.vector.fused === false
      && rHyNone.included.map(c => c.chunkId).join('|') === Retrieval.buildRetrievalReceipt(index, { query: '教学评价框架 methodology-beta' }).included.map(c => c.chunkId).join('|'),
    { mode: rHyNone.mode, v: rHyNone.vector })

  // 向量不可用 → 回落 keyword，回执带 message
  const rBad = Retrieval.buildRetrievalReceipt(index, { query: '翻译', vector: { ok: false, model: 'bge-m3', message: '无法连接向量端点' } })
  check('向量不可用：回落 keyword，候选与纯 BM25 一致，vector.ok=false 带 message',
    rBad.mode === 'keyword' && rBad.vector.ok === false && /无法连接向量端点/.test(rBad.vector.message)
      && rBad.included.map(c => c.chunkId).join('|') === rKw.included.map(c => c.chunkId).join('|'), rBad.vector)

  // 候选预算：maxCandidates 仍受控
  const rBudget = Retrieval.buildRetrievalReceipt(index, {
    query: '语义相近的说法 教学评价框架 翻译 语料', maxCandidates: 3, maxIncluded: 2,
    vector: { ok: true, model: 'bge-m3', dim: 3, queryVector: qVec, chunkVectors: vecMap, minScore: 0.25 },
  })
  check('混合召回不改预算：candidates ≤ maxCandidates 且 included ≤ maxIncluded', rBudget.candidates.length <= 3 && rBudget.included.length <= 2, { c: rBudget.candidates.length, i: rBudget.included.length })
}

/* ── 6. 清理派生缓存（含 embeddings 目录）── */
{
  const cleaned = Ft.cleanDerived(store)
  check('cleanDerived 连带清掉 derived/embeddings（向量缓存可重建）', cleaned.removed === true && !fs.existsSync(path.join(dataDir, 'derived', 'embeddings')))
}

server.close()
console.log(`\nembedding ok（${passed} 项）`)
process.exit(0)
