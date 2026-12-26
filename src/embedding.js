/**
 * 本地向量化（embedding）：OpenAI 兼容 /v1/embeddings 客户端、设置归一化、分块与缓存。
 *
 * 只连接本机服务（默认 LM Studio http://127.0.0.1:1234），不把笔记内容发到外部；
 * 缓存是再生数据，放 <dataDir>/derived/embeddings/<pid>.json，不进备份与 Git。
 * 上层检索（assistant-grounding.js 的 search_sources）只用它做关键词之外的语义补充召回，
 * 失败 / 未启用时静默回退纯关键词；片段仍只是目录，引用必须经 read_source 打开原文。
 */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { writeJsonAtomic, readJsonQuarantined } from './json-file.js'
import { derivedRoot } from './derived-cache.js'

export const EMBEDDING_DEFAULT_ENDPOINT = 'http://127.0.0.1:1234'
export const EMBEDDING_DEFAULT_MODEL = 'text-embedding-qwen3-embedding-0.6b'
const EMBEDDING_CACHE_SCHEMA = 1
const EMBEDDING_REQUEST_TIMEOUT_MS = 8000
const EMBEDDING_BATCH_SIZE = 16
const EMBEDDING_CHUNK_CHARS = 500
const EMBEDDING_MAX_CHARS_PER_SOURCE = 6000
const EMBEDDING_MAX_TOTAL_CHARS = 36000
export const EMBEDDING_MIN_SCORE = 0.5
export const EMBEDDING_SEMANTIC_WEIGHT = 0.8

const ENDPOINT_MAX = 300
const MODEL_MAX = 160

/** 校验并规范化本机服务地址：只允许 http(s) 的 localhost / 127.0.0.1 / ::1；无效返回 ''。 */
export function normalizeEmbeddingEndpoint(value) {
  const raw = String(value == null ? '' : value).trim()
  if (!raw || raw.length > ENDPOINT_MAX) return ''
  let u
  try { u = new URL(raw) } catch { return '' }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return ''
  const host = u.hostname.toLowerCase()
  if (!['localhost', '127.0.0.1', '::1', '[::1]'].includes(host)) return ''
  if (u.username || u.password || u.search || u.hash) return ''
  const clean = u.toString().replace(/\/+$/, '')
  return clean.length <= ENDPOINT_MAX ? clean : ''
}

export function normalizeEmbeddingModel(value) {
  const s = String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, MODEL_MAX)
  return s || EMBEDDING_DEFAULT_MODEL
}

/** 调用失败时抛出的可读错误。 */
class EmbeddingError extends Error {
  constructor(message) {
    super(message)
    this.name = 'EmbeddingError'
  }
}

function embeddingsUrl(endpoint) {
  const base = String(endpoint || '').replace(/\/+$/, '')
  return /\/v1$/i.test(base) ? `${base}/embeddings` : `${base}/v1/embeddings`
}

function errorText(e) {
  if (!e) return '未知错误'
  const name = String(e.name || '')
  if (name === 'TimeoutError' || name === 'AbortError') return `本地向量服务超时（${EMBEDDING_REQUEST_TIMEOUT_MS} ms）`
  const msg = String(e.message || e)
  if (/fetch failed|ECONNREFUSED|ENOTFOUND|ECONNRESET/i.test(msg)) return '连接不上本地向量服务（请确认 LM Studio 等本地服务已启动并开启 server）'
  return msg
}

/** 请求一次 /v1/embeddings；input 为字符串数组，返回 { vectors, dim, model }。 */
export async function embedTexts({ endpoint, model, input, fetchImpl, timeoutMs } = {}) {
  const ep = normalizeEmbeddingEndpoint(endpoint)
  if (!ep) throw new EmbeddingError('本地向量服务地址无效（只支持本机地址，例如 http://127.0.0.1:1234 或 http://localhost:1234）')
  const mdl = normalizeEmbeddingModel(model)
  const texts = (Array.isArray(input) ? input : [input]).map(x => String(x == null ? '' : x))
  if (!texts.length) return { vectors: [], dim: 0, model: mdl }
  const doFetch = fetchImpl || globalThis.fetch
  if (typeof doFetch !== 'function') throw new EmbeddingError('当前环境不支持 fetch，无法调用本地向量服务')
  const ms = Number.isFinite(Number(timeoutMs)) && Number(timeoutMs) > 0 ? Number(timeoutMs) : EMBEDDING_REQUEST_TIMEOUT_MS
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), ms)
  let res
  let raw = ''
  try {
    res = await doFetch(embeddingsUrl(ep), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: mdl, input: texts }),
      signal: controller.signal,
    })
    raw = await res.text()
  } catch (e) {
    throw new EmbeddingError(errorText(e))
  } finally {
    clearTimeout(timer)
  }
  if (!res || !res.ok) {
    const body = String(raw || '').replace(/\s+/g, ' ').slice(0, 180)
    throw new EmbeddingError(`本地向量服务返回 ${res ? res.status : '错误'}${body ? `：${body}` : ''}`)
  }
  let data
  try { data = JSON.parse(raw) } catch { throw new EmbeddingError('本地向量服务返回的不是合法 JSON') }
  const items = Array.isArray(data && data.data) ? data.data.slice().sort((a, b) => (Number(a && a.index) || 0) - (Number(b && b.index) || 0)) : []
  if (items.length !== texts.length) throw new EmbeddingError('本地向量服务返回的向量数量与输入不一致')
  const vectors = []
  let dim = 0
  for (const item of items) {
    const emb = item && item.embedding
    if (!Array.isArray(emb) || !emb.length) throw new EmbeddingError('本地向量服务返回结构不符合 /v1/embeddings')
    if (!dim) dim = emb.length
    if (emb.length !== dim) throw new EmbeddingError('本地向量服务返回的向量维度不一致')
    const arr = new Float32Array(dim)
    for (let i = 0; i < dim; i++) {
      const n = Number(emb[i])
      if (!Number.isFinite(n)) throw new EmbeddingError('本地向量服务返回的向量含非法数值')
      arr[i] = n
    }
    vectors.push(arr)
  }
  return { vectors, dim, model: String((data && data.model) || mdl) }
}

/** 设置页「测试连接」：发一条探针文本，返回可展示的结果（不抛异常）。 */
export async function testEmbeddingConnection({ endpoint, model, fetchImpl } = {}) {
  const ep = normalizeEmbeddingEndpoint(endpoint)
  if (!ep) return { ok: false, error: '本地向量服务地址无效（只支持本机地址，例如 http://127.0.0.1:1234 或 http://localhost:1234）' }
  const mdl = normalizeEmbeddingModel(model)
  const started = Date.now()
  try {
    const r = await embedTexts({ endpoint: ep, model: mdl, input: ['写作台向量服务连接测试'], fetchImpl })
    return { ok: true, endpoint: ep, model: r.model || mdl, dim: r.dim, latencyMs: Date.now() - started }
  } catch (e) {
    return { ok: false, endpoint: ep, model: mdl, error: errorText(e) }
  }
}

/* ───────────── 缓存 ───────────── */

function embeddingCacheDir(dataDir) {
  return path.join(derivedRoot(dataDir), 'embeddings')
}

export function embeddingCacheStats(dataDir) {
  let files = 0
  let bytes = 0
  let entries = []
  try { entries = fs.readdirSync(embeddingCacheDir(dataDir), { withFileTypes: true }) } catch { return { files: 0, bytes: 0 } }
  for (const e of entries) {
    if (!e.isFile() || !e.name.endsWith('.json')) continue
    try {
      bytes += fs.statSync(path.join(embeddingCacheDir(dataDir), e.name)).size
      files += 1
    } catch { /* ignore */ }
  }
  return { files, bytes }
}

export function clearEmbeddingCache(dataDir) {
  const before = embeddingCacheStats(dataDir)
  fs.rmSync(embeddingCacheDir(dataDir), { recursive: true, force: true })
  return { removed: true, ...before }
}

function cacheFile(dataDir, pid) {
  const id = String(pid || '').replace(/[^\w-]/g, '')
  if (!id) return ''
  return path.join(embeddingCacheDir(dataDir), `${id}.json`)
}

function emptyCache(model) {
  return { schema: EMBEDDING_CACHE_SCHEMA, model: String(model || ''), dim: 0, updatedAt: '', sources: {} }
}

function loadCache(dataDir, pid, model) {
  const file = dataDir && pid ? cacheFile(dataDir, pid) : ''
  if (!file) return emptyCache(model)
  const read = readJsonQuarantined(file, null)
  const raw = read.value
  if (!raw || typeof raw !== 'object' || raw.schema !== EMBEDDING_CACHE_SCHEMA) return emptyCache(model)
  if (String(raw.model || '') !== String(model || '')) return emptyCache(model)
  const sources = {}
  if (raw.sources && typeof raw.sources === 'object') {
    for (const [id, entry] of Object.entries(raw.sources)) {
      if (!entry || typeof entry !== 'object' || typeof entry.hash !== 'string' || !Array.isArray(entry.chunks)) continue
      const chunks = []
      for (const ch of entry.chunks) {
        if (!Array.isArray(ch) || ch.length < 3) continue
        const start = Math.max(0, Math.floor(Number(ch[0]) || 0))
        const end = Math.max(start, Math.floor(Number(ch[1]) || start))
        const vec = decodeVector(ch[2])
        if (!vec || !vec.length) continue
        chunks.push({ start, end, vec })
      }
      if (chunks.length) sources[String(id)] = { hash: entry.hash, chunks }
    }
  }
  return { schema: EMBEDDING_CACHE_SCHEMA, model: String(model || ''), dim: Math.max(0, Math.floor(Number(raw.dim) || 0)), updatedAt: raw.updatedAt || '', sources }
}

function saveCache(dataDir, pid, cache) {
  const file = dataDir && pid ? cacheFile(dataDir, pid) : ''
  if (!file) return false
  const out = { schema: EMBEDDING_CACHE_SCHEMA, model: cache.model, dim: cache.dim, updatedAt: new Date().toISOString(), sources: {} }
  for (const [id, entry] of Object.entries(cache.sources || {})) {
    out.sources[id] = { hash: entry.hash, chunks: entry.chunks.map(ch => [ch.start, ch.end, encodeVector(ch.vec)]) }
  }
  try { writeJsonAtomic(file, out); return true } catch { return false }
}

function encodeVector(vec) {
  const arr = vec instanceof Float32Array ? vec : new Float32Array(vec)
  return Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength).toString('base64')
}

function decodeVector(text) {
  const s = String(text || '')
  if (!s) return null
  let buf
  try { buf = Buffer.from(s, 'base64') } catch { return null }
  if (!buf.length || buf.length % 4 !== 0) return null
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)
  return new Float32Array(ab)
}

export function cosineSimilarity(a, b) {
  if (!a || !b || a.length !== b.length || !a.length) return 0
  let dot = 0
  let na = 0
  let nb = 0
  for (let i = 0; i < a.length; i++) {
    const x = a[i]
    const y = b[i]
    dot += x * y
    na += x * x
    nb += y * y
  }
  if (!na || !nb) return 0
  return dot / Math.sqrt(na * nb)
}

/* ───────────── 分块 ───────────── */

function hashText(text) {
  return crypto.createHash('sha1').update(String(text || '')).digest('hex')
}

/** 按句读 / 换行切成约 500 字的块；单条来源最多取前 6000 字（关键词检索仍覆盖全文）。 */
export function chunkSourceText(content, opts = {}) {
  const text = String(content || '')
  if (!text.trim()) return []
  const maxChars = Number(opts.maxChars) > 0 ? Number(opts.maxChars) : EMBEDDING_MAX_CHARS_PER_SOURCE
  const chunkChars = Number(opts.chunkChars) > 0 ? Number(opts.chunkChars) : EMBEDDING_CHUNK_CHARS
  const covered = text.slice(0, maxChars)
  const chunks = []
  let start = 0
  while (start < covered.length) {
    let end = Math.min(covered.length, start + chunkChars)
    if (end < covered.length) {
      const floor = start + Math.floor(chunkChars * 0.55)
      let cut = -1
      for (let i = end - 1; i >= floor; i--) {
        if (/[。！？!?；;\n]/.test(covered[i])) { cut = i + 1; break }
      }
      if (cut > start) end = cut
      else {
        for (let i = end - 1; i >= floor; i--) {
          if (/\s/.test(covered[i])) { cut = i + 1; break }
        }
        if (cut > start) end = cut
      }
    }
    const piece = covered.slice(start, end)
    if (piece.trim()) chunks.push({ start, end, text: piece })
    if (end <= start) break
    start = end
  }
  return chunks
}

/* ───────────── 语义检索 ───────────── */

/**
 * 保证 sources（至多前 6000 字/条，命中 36000 字预算）的分块向量已在内存缓存里。
 * 返回 { ok, error?, state, changed }；不抛异常（调用方要静默回退关键词）。
 */
async function ensureChunkVectors(emb, sources, { dataDir, pid, fetchImpl } = {}) {
  if (!emb._state) emb._state = loadCache(dataDir, pid, emb.model)
  const state = emb._state
  const missing = []
  let usedChars = 0
  for (const s of sources) {
    const covered = String(s.content || '').slice(0, EMBEDDING_MAX_CHARS_PER_SOURCE)
    if (!covered.trim()) continue
    const hash = hashText(covered)
    const chunks = chunkSourceText(covered)
    if (!chunks.length) continue
    const cached = state.sources[String(s.id)]
    const have = cached && cached.hash === hash && (!state.dim || cached.chunks.every(ch => ch.vec.length === state.dim))
      ? cached.chunks
      : []
    const haveStarts = new Set(have.map(ch => ch.start))
    const need = chunks.filter(ch => !haveStarts.has(ch.start))
    if (!need.length) continue
    const budgetLeft = EMBEDDING_MAX_TOTAL_CHARS - usedChars
    if (budgetLeft <= 0) continue
    // 按字数额度截取本条要新算的块，避免一次把太多内容塞给本地模型
    const take = []
    let taken = 0
    for (const ch of need) {
      const len = ch.end - ch.start
      if (taken + len > budgetLeft) break
      take.push(ch)
      taken += len
    }
    if (!take.length) continue
    usedChars += taken
    missing.push({ id: String(s.id), hash, chunks: take, prev: have })
  }
  if (!missing.length) return { ok: true, state, changed: false }
  const inputs = []
  const slots = []
  for (const m of missing) {
    for (const ch of m.chunks) {
      slots.push({ id: m.id, ch })
      inputs.push(ch.text)
    }
  }
  let dim = state.dim
  const fresh = new Map()
  try {
    for (let i = 0; i < inputs.length; i += EMBEDDING_BATCH_SIZE) {
      const batch = inputs.slice(i, i + EMBEDDING_BATCH_SIZE)
      const r = await embedTexts({ endpoint: emb.endpoint, model: emb.model, input: batch, fetchImpl })
      if (dim && r.dim !== dim) {
        // 模型维度变了：旧缓存不可比，清空后重来一次
        emb._state = emptyCache(emb.model)
        emb._state.dim = r.dim
        return { ok: false, error: '向量维度已变化，缓存已清空，请重试', state: emb._state, changed: false, reset: true }
      }
      dim = r.dim
      for (let j = 0; j < batch.length; j++) {
        const slot = slots[i + j]
        if (!slot) continue
        if (!fresh.has(slot.id)) fresh.set(slot.id, [])
        fresh.get(slot.id).push({ start: slot.ch.start, end: slot.ch.end, vec: r.vectors[j] })
      }
    }
  } catch (e) {
    return { ok: false, error: errorText(e), state, changed: false }
  }
  state.dim = dim
  for (const m of missing) {
    const got = fresh.get(m.id) || []
    if (!got.length) continue
    const merged = [...m.prev, ...got].sort((a, b) => a.start - b.start)
    state.sources[m.id] = { hash: m.hash, chunks: merged }
  }
  saveCache(dataDir, pid, state)
  return { ok: true, state, changed: true }
}

/** 后台预热（请求开始即启动，与首轮模型思考重叠）；结果写回 emb._state，失败只记录错误。 */
export async function warmEmbeddingSources({ sources, embedding, fetchImpl } = {}) {
  const emb = embedding
  if (!emb || !emb.enabled || !Array.isArray(sources) || !sources.length) return { ok: true, changed: false }
  const r = await ensureChunkVectors(emb, sources, { dataDir: emb.dataDir, pid: emb.projectId, fetchImpl })
  emb.warmResult = r
  if (!r.ok) emb.lastError = r.error || '语义检索不可用'
  return r
}

/**
 * 语义召回：对 query 与本轮已选来源分块向量做余弦相似度，每条来源取最相似的一块。
 * 返回 { ok, hits:[{ s, score, start, end }], error? }；命中只用于定位，不能直接引用。
 */
export async function searchSourcesSemantically({ sources, query, embedding, fetchImpl } = {}) {
  const emb = embedding
  if (!emb || !emb.enabled || !String(query || '').trim() || !Array.isArray(sources) || !sources.length) return { ok: true, hits: [] }
  const q = String(query).trim()
  // 捕获本地服务错误前先检查缓存是否有可复用向量；若请求开始时已启动预热，先等它（避免重复算分块）
  try {
    if (emb.warm && typeof emb.warm.then === 'function') { try { await emb.warm } catch { /* 预热失败时下面会给出错误 */ } }
    if (emb.warmResult && emb.warmResult.ok === false && !emb.warmResult.reset) return { ok: false, error: emb.warmResult.error || '本地语义检索不可用' }
    let ensured = await ensureChunkVectors(emb, sources, { dataDir: emb.dataDir, pid: emb.projectId, fetchImpl })
    if (ensured && ensured.reset && !emb._resetDone) {
      emb._resetDone = true
      ensured = await ensureChunkVectors(emb, sources, { dataDir: emb.dataDir, pid: emb.projectId, fetchImpl })
    }
    if (ensured && ensured.reset) return { ok: false, error: '向量维度与缓存不一致，已清空缓存' }
    if (!ensured.ok) return { ok: false, error: ensured.error || '本地语义检索不可用' }
    const state = emb._state || emptyCache(emb.model)
    const qr = await embedTexts({ endpoint: emb.endpoint, model: emb.model, input: [q], fetchImpl })
    const qv = qr.vectors[0]
    if (state.dim && qv.length !== state.dim) {
      emb._state = emptyCache(emb.model)
      state.dim = qv.length
      // 维度变化：恢复为仅本条查询可用，回退关键词，下次重算
      return { ok: false, error: '向量维度与缓存不一致，已清空缓存' }
    }
    if (!state.dim) state.dim = qv.length
    const hits = []
    for (const s of sources) {
      const entry = state.sources[String(s.id)]
      if (!entry || !entry.chunks.length) continue
      let best = null
      for (const ch of entry.chunks) {
        const score = cosineSimilarity(qv, ch.vec)
        if (!best || score > best.score) best = { score, start: ch.start, end: ch.end }
      }
      if (best && best.score >= (Number(emb.minScore) || EMBEDDING_MIN_SCORE)) {
        hits.push({ s, score: best.score, start: best.start, end: best.end })
      }
    }
    hits.sort((a, b) => b.score - a.score || a.s.idx - b.s.idx)
    return { ok: true, hits }
  } catch (e) {
    return { ok: false, error: errorText(e) }
  }
}