/**
 * 本地向量库（embedding）：OpenAI 兼容 /v1/embeddings 客户端、设置归一化、分块、
 * 项目级向量库文件读写与对话期语义召回。
 *
 * 只连接本机服务（默认 LM Studio http://127.0.0.1:1234），不把笔记内容发到外部。
 * 向量库按项目单文件存放在 <dataDir>/derived/embeddings/<pid>.json（可再生数据，不进备份与 Git），
 * 由用户在「设置 → 当前项目 → 语义向量库」手动建立 / 更新 / 删除（见 embedding-build.js）。
 * 对话期只在向量库存在、模型匹配时对查询词做一次向量化，并在已选来源里做语义补充召回；
 * 命中片段仍只是目录，引用必须经 read_source 打开原文。
 */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { writeJsonAtomic, readJsonQuarantined } from './json-file.js'
import { derivedRoot, derivedLockPath, markDerivedGeneration } from './derived-cache.js'
import { withFileLock } from './file-lock.js'

export const EMBEDDING_DEFAULT_ENDPOINT = 'http://127.0.0.1:1234'
export const EMBEDDING_DEFAULT_MODEL = 'text-embedding-qwen3-embedding-0.6b'
/** 单条笔记进入向量库的防御性安全上限（全文索引，正常文献全文笔记远低于此值）。 */
export const EMBEDDING_MAX_NOTE_CHARS = 300000
export const EMBEDDING_MIN_SCORE = 0.5
export const EMBEDDING_SEMANTIC_WEIGHT = 0.8
const EMBEDDING_INDEX_SCHEMA = 2
const EMBEDDING_REQUEST_TIMEOUT_MS = 8000
const EMBEDDING_CHUNK_CHARS = 500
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

/* ───────────── 分块 / 相似度 / 哈希 ───────────── */

/** 与建库 / 召回共用的内容哈希（SHA-1）。 */
export function hashEmbeddingText(text) {
  return crypto.createHash('sha1').update(String(text || '')).digest('hex')
}

/**
 * 按句读 / 换行切成约 500 字的块；默认覆盖全文，最多到单条防御上限（30 万字）。
 * opts.maxChars 仅用于测试或特殊需求压缩范围。
 */
export function chunkSourceText(content, opts = {}) {
  const text = String(content || '')
  if (!text.trim()) return []
  const maxChars = Number(opts.maxChars) > 0 ? Number(opts.maxChars) : EMBEDDING_MAX_NOTE_CHARS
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

/* ───────────── 项目级向量库文件 ───────────── */

function embeddingCacheDir(dataDir) {
  return path.join(derivedRoot(dataDir), 'embeddings')
}

function cacheFile(dataDir, pid) {
  const id = String(pid || '').replace(/[^\w-]/g, '')
  if (!id) return ''
  return path.join(embeddingCacheDir(dataDir), `${id}.json`)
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

/* 对话期原始索引缓存：按文件 stat 签名失效、最多 4 个 / 32 MB；只缓存解析结果，不预解码向量。 */
const EMBEDDING_RAW_CACHE_MAX_ENTRIES = 4
const EMBEDDING_RAW_CACHE_MAX_BYTES = 32 * 1024 * 1024
const rawIndexCache = { entries: new Map(), bytes: 0 }

function rawIndexSignature(file) {
  try {
    const st = fs.statSync(file)
    return { key: `${st.mtimeMs}:${st.size}:${st.ino}`, bytes: st.size }
  } catch { return null }
}

function forgetRawIndex(file) {
  const hit = rawIndexCache.entries.get(file)
  if (!hit) return
  rawIndexCache.entries.delete(file)
  rawIndexCache.bytes = Math.max(0, rawIndexCache.bytes - hit.bytes)
}

function rememberRawIndex(file, sig, raw) {
  forgetRawIndex(file)
  if (sig.bytes > EMBEDDING_RAW_CACHE_MAX_BYTES) return
  while (rawIndexCache.entries.size >= EMBEDDING_RAW_CACHE_MAX_ENTRIES || rawIndexCache.bytes + sig.bytes > EMBEDDING_RAW_CACHE_MAX_BYTES) {
    const oldest = rawIndexCache.entries.keys().next().value
    if (!oldest) break
    forgetRawIndex(oldest)
  }
  rawIndexCache.entries.set(file, { sig: sig.key, bytes: sig.bytes, raw })
  rawIndexCache.bytes += sig.bytes
}

function readProjectIndexRaw(dataDir, pid) {
  const file = dataDir && pid ? cacheFile(dataDir, pid) : ''
  if (!file) return null
  const sig = rawIndexSignature(file)
  if (!sig) { forgetRawIndex(file); return null }
  const hit = rawIndexCache.entries.get(file)
  if (hit && hit.sig === sig.key) {
    rawIndexCache.entries.delete(file)
    rawIndexCache.entries.set(file, hit)
    return hit.raw
  }
  const read = readJsonQuarantined(file, null)
  if (read.corrupt) { forgetRawIndex(file); return null }
  const raw = read.value
  if (!raw || typeof raw !== 'object' || raw.schema !== EMBEDDING_INDEX_SCHEMA) { forgetRawIndex(file); return null }
  rememberRawIndex(file, sig, raw)
  return raw
}

/** 读取项目向量库并规整；文件不存在 / schema 不符 / 损坏时返回 null（损坏文件会被隔离为 *.corrupt-*）。 */
export function loadProjectIndex(dataDir, pid) {
  const raw = readProjectIndexRaw(dataDir, pid)
  if (!raw) return null
  const dim = Math.max(0, Math.floor(Number(raw.dim) || 0))
  const sources = {}
  if (raw.sources && typeof raw.sources === 'object') {
    for (const [id, entry] of Object.entries(raw.sources)) {
      if (!id || id === '__proto__' || id === 'constructor' || id === 'prototype') continue
      if (!entry || typeof entry !== 'object' || typeof entry.hash !== 'string' || !Array.isArray(entry.chunks)) continue
      const chunks = []
      for (const ch of entry.chunks) {
        if (!Array.isArray(ch) || ch.length < 3) continue
        const start = Math.max(0, Math.floor(Number(ch[0]) || 0))
        const end = Math.max(start, Math.floor(Number(ch[1]) || start))
        const vec = decodeVector(ch[2])
        if (!vec || !vec.length || (dim && vec.length !== dim)) continue
        chunks.push({ start, end, vec })
      }
      if (chunks.length) sources[id] = { hash: entry.hash, chunks }
    }
  }
  return {
    schema: EMBEDDING_INDEX_SCHEMA,
    model: String(raw.model || ''),
    dim,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : '',
    sources,
  }
}

/** 原子写入项目向量库（先写临时文件再 rename）；返回写入后的文件字节数。 */
export function saveProjectIndex(dataDir, pid, index) {
  const file = dataDir && pid ? cacheFile(dataDir, pid) : ''
  if (!file) throw new Error('无效的数据目录或项目 ID')
  const out = { schema: EMBEDDING_INDEX_SCHEMA, model: index.model, dim: index.dim, updatedAt: index.updatedAt || new Date().toISOString(), sources: {} }
  for (const [id, entry] of Object.entries(index.sources || {})) {
    out.sources[id] = { hash: entry.hash, chunks: entry.chunks.map(ch => [ch.start, ch.end, encodeVector(ch.vec)]) }
  }
  writeJsonAtomic(file, out)
  forgetRawIndex(file)
  try { return fs.statSync(file).size } catch { return 0 }
}

/** 项目向量库文件字节数；未建立返回 0。 */
export function embeddingIndexBytes(dataDir, pid) {
  const file = dataDir && pid ? cacheFile(dataDir, pid) : ''
  if (!file) return 0
  try { return fs.statSync(file).size } catch { return 0 }
}

/** 删除项目向量库文件；返回 { removed, bytes }。与构建落盘互斥并推进删除代次，避免在途构建复活已删索引。 */
export async function deleteProjectEmbedding(dataDir, pid) {
  const file = dataDir && pid ? cacheFile(dataDir, pid) : ''
  if (!file) return { removed: false, bytes: 0 }
  return withFileLock(derivedLockPath(dataDir), () => {
    markDerivedGeneration(dataDir, pid)
    let bytes = 0
    try { bytes = fs.statSync(file).size } catch { return { removed: false, bytes: 0 } }
    fs.rmSync(file, { force: true })
    forgetRawIndex(file)
    return { removed: true, bytes }
  })
}

/**
 * 对话期可用向量库：只读取元信息与各来源的编码块（不预解码向量），
 * 等 searchSourcesSemantically 只对已选来源按需解码；模型不匹配 / 空库返回 null。
 */
export function loadEmbeddingIndexForChat(dataDir, pid, model) {
  const raw = readProjectIndexRaw(dataDir, pid)
  if (!raw) return null
  const dim = Math.max(0, Math.floor(Number(raw.dim) || 0))
  const modelName = String(raw.model || '')
  if (!dim || modelName !== String(model || '')) return null
  const sources = {}
  if (raw.sources && typeof raw.sources === 'object') {
    for (const [id, entry] of Object.entries(raw.sources)) {
      if (!id || id === '__proto__' || id === 'constructor' || id === 'prototype') continue
      if (!entry || typeof entry !== 'object' || typeof entry.hash !== 'string' || !Array.isArray(entry.chunks) || !entry.chunks.length) continue
      sources[id] = { hash: entry.hash, encodedChunks: entry.chunks }
    }
  }
  if (!Object.keys(sources).length) return null
  return {
    schema: EMBEDDING_INDEX_SCHEMA,
    model: modelName,
    dim,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : '',
    sources,
    lazy: true,
  }
}

/** 在一条来源的编码块中找与查询向量最相似的块；只逐个解码参与的块，不整库展开。 */
function bestChunkMatch(entry, qv) {
  const chunks = Array.isArray(entry && entry.encodedChunks) ? entry.encodedChunks : (Array.isArray(entry && entry.chunks) ? entry.chunks : [])
  let best = null
  for (const ch of chunks) {
    let start = 0
    let end = 0
    let vec = null
    if (Array.isArray(ch)) {
      if (ch.length < 3) continue
      start = Math.max(0, Math.floor(Number(ch[0]) || 0))
      end = Math.max(start, Math.floor(Number(ch[1]) || start))
      vec = decodeVector(ch[2])
    } else if (ch && typeof ch === 'object') {
      start = Math.max(0, Math.floor(Number(ch.start) || 0))
      end = Math.max(start, Math.floor(Number(ch.end) || start))
      vec = ch.vec || null
    } else continue
    if (!vec || vec.length !== qv.length) continue
    const score = cosineSimilarity(qv, vec)
    if (!best || score > best.score) best = { score, start, end }
  }
  return best
}

/* ───────────── 对话期语义召回 ───────────── */

/**
 * 语义召回：对 query 做一次本地向量化，与本轮已选来源在项目向量库中的分块做余弦相似度。
 * 只使用“来源当前正文哈希 === 向量库条目哈希”的条目；已改未重建的来源跳过并计入 stale。
 * 返回 { ok, hits:[{ s, score, start, end }], checked, stale, error? }；不抛异常，失败由调用方静默回退关键词。
 */
export async function searchSourcesSemantically({ sources, query, embedding, fetchImpl } = {}) {
  const emb = embedding
  if (!emb || !String(query || '').trim() || !Array.isArray(sources) || !sources.length) return { ok: true, hits: [], checked: 0, stale: 0 }
  const state = emb.index || loadEmbeddingIndexForChat(emb.dataDir, emb.projectId, emb.model)
  if (!state) return { ok: true, hits: [], checked: 0, stale: 0 }
  const candidates = []
  let stale = 0
  for (const s of sources) {
    const text = String(s && s.content || '')
    if (!text.trim()) { stale += 1; continue }
    const id = String(s.id)
    const entry = Object.prototype.hasOwnProperty.call(state.sources, id) ? state.sources[id] : null
    const entryChunks = entry && (Array.isArray(entry.encodedChunks) ? entry.encodedChunks : entry.chunks)
    if (!entry || entry.hash !== hashEmbeddingText(text) || !Array.isArray(entryChunks) || !entryChunks.length) { stale += 1; continue }
    candidates.push({ s, entry })
  }
  if (!candidates.length) return { ok: true, hits: [], checked: 0, stale }
  try {
    const qKey = String(query).trim()
    const cache = emb.queryCache && typeof emb.queryCache.get === 'function' ? emb.queryCache : null
    let qv = cache ? cache.get(qKey) : null
    if (!qv) {
      const qr = await embedTexts({ endpoint: emb.endpoint, model: emb.model, input: [qKey], fetchImpl })
      qv = qr.vectors[0]
      if (cache && qv && cache.size < 16) cache.set(qKey, qv)
    }
    if (!state.dim || !qv || qv.length !== state.dim) return { ok: false, error: '向量维度与向量库不一致，请重新建立向量库', checked: candidates.length, stale }
    const hits = []
    for (const { s, entry } of candidates) {
      const best = bestChunkMatch(entry, qv)
      if (best && best.score >= (Number(emb.minScore) || EMBEDDING_MIN_SCORE)) {
        hits.push({ s, score: best.score, start: best.start, end: best.end })
      }
    }
    hits.sort((a, b) => b.score - a.score || a.s.idx - b.s.idx)
    return { ok: true, hits, checked: candidates.length, stale }
  } catch (e) {
    return { ok: false, error: errorText(e), checked: candidates.length, stale }
  }
}
