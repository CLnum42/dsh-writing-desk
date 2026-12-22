/**
 * 向量检索（P2 增强，默认关）：见 docs/文献全文与资料池方案.md §5.2。
 *
 * 不替换 BM25：召回 = BM25 Top-K ∪ 向量 Top-K，按 RRF（reciprocal rank fusion）合并去重后沿用现有预算。
 * 端点：任何 OpenAI 兼容的 POST {baseUrl}/v1/embeddings（本地 Ollama 默认 http://127.0.0.1:11434 即支持，
 * 另有 OpenAI / vLLM / LM Studio 等）；不配置、不开开关时检索保持纯 BM25（零行为变化）。
 *
 * 向量缓存：<dataDir>/derived/embeddings/<attachmentKey>.json（可再生产物，不进备份与 Git）。
 *   { schema:1, model, dim, updatedAt, chunks:[{ chunkId, page, textHash, vector:number[] }] }
 * 切换模型即失效（model 不匹配时重算）。
 */
import fs from 'node:fs'
import path from 'node:path'
import { randomBytes, createHash } from 'node:crypto'
import { HttpError } from './http.js'
import * as FtStore from './fulltext/store.js'

export const EMBEDDING_SCHEMA = 1
export const EMBEDDING_DEFAULTS = Object.freeze({
  enabled: false,
  baseUrl: 'http://127.0.0.1:11434',
  model: 'bge-m3',
})
export const EMBEDDING_MIN_SCORE = 0.25
export const EMBEDDING_BATCH_SIZE = 16
const EMBED_MAX_CHARS = 1600
const sha256 = text => createHash('sha256').update(String(text == null ? '' : text)).digest('hex')

export function embeddingSettingsFile(dataDir) {
  return `${dataDir}.embedding-settings.json`
}

function normalizeBaseUrl(v) {
  const s = String(v == null ? '' : v).trim().replace(/\/+$/, '')
  if (!s) return EMBEDDING_DEFAULTS.baseUrl
  if (!/^https?:\/\/[^\s]+$/i.test(s)) throw new HttpError(400, '向量端点地址需以 http:// 或 https:// 开头')
  return s.slice(0, 300)
}

function normalizeModel(v) {
  const s = String(v == null ? '' : v).trim()
  if (!s) return EMBEDDING_DEFAULTS.model
  if (s.length > 120) throw new HttpError(400, '向量模型名最多 120 个字符')
  return s
}

function readRaw(dataDir) {
  try {
    const parsed = JSON.parse(fs.readFileSync(embeddingSettingsFile(dataDir), 'utf8'))
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch { return {} }
}

function maskKey(key) {
  const k = String(key || '')
  if (!k) return ''
  const tail = k.slice(-4)
  if (k.length <= 8) return '••••' + tail
  return (k.startsWith('sk-') ? 'sk-' : '') + '…' + tail
}

function redactKey(text, apiKey) {
  let out = String(text == null ? '' : text)
  const k = String(apiKey || '').trim()
  if (k) {
    out = out.split(k).join('***')
    if (k.length >= 8) out = out.split(k.slice(-4)).join('***')
  }
  return out.replace(/sk-[A-Za-z0-9_-]{8,}/g, 'sk-***')
}

/** 内部用（含明文 Key）。 */
export function readEmbeddingSettings(dataDir) {
  const raw = readRaw(dataDir)
  let baseUrl = EMBEDDING_DEFAULTS.baseUrl
  try { baseUrl = normalizeBaseUrl(raw.baseUrl) } catch { baseUrl = EMBEDDING_DEFAULTS.baseUrl }
  let model = EMBEDDING_DEFAULTS.model
  try { model = normalizeModel(raw.model) } catch { model = EMBEDDING_DEFAULTS.model }
  const storedKey = typeof raw.apiKey === 'string' ? raw.apiKey.trim() : ''
  const envKey = String(process.env.WRITING_DESK_EMBED_API_KEY || '').trim()
  return { enabled: raw.enabled === true, baseUrl, model, apiKey: storedKey || envKey }
}

/** 对外安全视图：绝不包含明文 Key。 */
export function publicEmbeddingSettings(dataDir) {
  const s = readEmbeddingSettings(dataDir)
  return {
    enabled: s.enabled,
    baseUrl: s.baseUrl,
    model: s.model,
    hasKey: Boolean(s.apiKey),
    keyMasked: maskKey(s.apiKey),
    minScore: EMBEDDING_MIN_SCORE,
  }
}

export function saveEmbeddingSettings(dataDir, patch) {
  const p = patch && typeof patch === 'object' ? patch : {}
  const raw = readRaw(dataDir)
  const next = {
    enabled: raw.enabled === true,
    baseUrl: (() => { try { return normalizeBaseUrl(raw.baseUrl) } catch { return EMBEDDING_DEFAULTS.baseUrl } })(),
    model: (() => { try { return normalizeModel(raw.model) } catch { return EMBEDDING_DEFAULTS.model } })(),
    apiKey: typeof raw.apiKey === 'string' ? raw.apiKey : '',
  }
  if (p.enabled !== undefined) next.enabled = p.enabled === true
  if (p.baseUrl !== undefined) next.baseUrl = normalizeBaseUrl(p.baseUrl)
  if (p.model !== undefined) next.model = normalizeModel(p.model)
  if (p.clearKey === true) next.apiKey = ''
  else if (typeof p.apiKey === 'string' && p.apiKey.trim()) next.apiKey = p.apiKey.trim().slice(0, 300)
  const file = embeddingSettingsFile(dataDir)
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}-${randomBytes(2).toString('hex')}`
  try {
    fs.writeFileSync(tmp, JSON.stringify(next, null, 1), { mode: 0o600 })
    fs.renameSync(tmp, file)
    try { fs.chmodSync(file, 0o600) } catch { /* ignore */ }
  } catch (error) {
    try { fs.rmSync(tmp, { force: true }) } catch { /* ignore */ }
    throw new HttpError(500, '保存向量检索设置失败：' + (error && error.message ? error.message : error))
  }
  return publicEmbeddingSettings(dataDir)
}

/** baseUrl → embeddings 端点（兼容用户写 http://host:11434 或 http://host:11434/v1）。 */
export function embeddingEndpoint(baseUrl) {
  const b = String(baseUrl || '').trim().replace(/\/+$/, '')
  return /\/v1$/i.test(b) ? `${b}/embeddings` : `${b}/v1/embeddings`
}

/**
 * 批量求向量（每批 ≤16 条）。返回 number[][]（与 texts 顺序一致）。
 * fetchImpl 可注入（测试用）。失败抛错（消息已脱敏）。
 */
export async function embedTexts(settings, texts, { fetchImpl = fetch, timeoutMs = 30000, batchSize = EMBEDDING_BATCH_SIZE } = {}) {
  const list = (Array.isArray(texts) ? texts : []).map(t => String(t == null ? '' : t).slice(0, EMBED_MAX_CHARS))
  if (!list.length) return []
  const url = embeddingEndpoint(settings.baseUrl)
  const out = []
  const size = Math.max(1, Math.min(64, Number(batchSize) || EMBEDDING_BATCH_SIZE))
  for (let i = 0; i < list.length; i += size) {
    const batch = list.slice(i, i + size)
    const headers = { 'content-type': 'application/json' }
    if (settings.apiKey) headers.authorization = `Bearer ${settings.apiKey}`
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), Math.max(1000, timeoutMs))
    let resp
    try {
      resp = await fetchImpl(url, { method: 'POST', headers, body: JSON.stringify({ model: settings.model, input: batch }), signal: controller.signal })
    } catch (e) {
      clearTimeout(timer)
      const aborted = e && (e.name === 'AbortError' || /aborted/i.test(String(e.message || '')))
      throw new Error(aborted ? `向量端点超时（${Math.round(timeoutMs / 1000)} 秒未响应）` : `无法连接向量端点 ${settings.baseUrl}：${redactKey((e && e.message) || e, settings.apiKey)}`)
    }
    clearTimeout(timer)
    const text = await resp.text().catch(() => '')
    if (!resp.ok) {
      const snippet = redactKey(String(text || '').replace(/\s+/g, ' ').trim().slice(0, 160), settings.apiKey)
      throw new Error(`向量端点返回 ${resp.status}${snippet ? '：' + snippet : ''}`)
    }
    let json = null
    try { json = JSON.parse(text) } catch { throw new Error('向量端点返回的不是 JSON') }
    let vecs = []
    if (json && Array.isArray(json.data)) {
      vecs = json.data.slice().sort((a, b) => (Number(a && a.index) || 0) - (Number(b && b.index) || 0)).map(d => d && d.embedding)
    } else if (json && Array.isArray(json.embeddings)) {
      vecs = json.embeddings
    } else if (json && Array.isArray(json.embedding)) {
      vecs = [json.embedding]
    }
    if (vecs.length !== batch.length || vecs.some(v => !Array.isArray(v) || !v.length || v.some(x => typeof x !== 'number' || !Number.isFinite(x)))) {
      throw new Error('向量端点返回的向量数量或格式不对')
    }
    for (const v of vecs) out.push(v)
  }
  return out
}

export function cosineSimilarity(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b)) return 0
  const n = Math.min(a.length, b.length)
  if (!n || a.length !== b.length) return 0
  let dot = 0, na = 0, nb = 0
  for (let i = 0; i < n; i++) { const x = a[i], y = b[i]; dot += x * y; na += x * x; nb += y * y }
  if (!na || !nb) return 0
  return dot / Math.sqrt(na * nb)
}

/* ── 向量缓存（derived/embeddings/<attachmentKey>.json） ── */

export function embeddingCacheDir(dataDir) {
  return path.join(FtStore.derivedRoot(dataDir), 'embeddings')
}

export function embeddingCacheFile(dataDir, attachmentKey) {
  const key = String(attachmentKey || '')
  if (!FtStore.SAFE_ATTACHMENT_KEY.test(key)) return ''
  return path.join(embeddingCacheDir(dataDir), `${key}.json`)
}

export function readEmbeddingCache(dataDir, attachmentKey) {
  const file = embeddingCacheFile(dataDir, attachmentKey)
  if (!file) return null
  try {
    const j = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (!j || j.schema !== EMBEDDING_SCHEMA || !Array.isArray(j.chunks)) return null
    return j
  } catch { return null }
}

export function writeEmbeddingCache(dataDir, attachmentKey, { model, dim, chunks }) {
  const file = embeddingCacheFile(dataDir, attachmentKey)
  if (!file) return false
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const tmp = `${file}.tmp-${process.pid}-${randomBytes(2).toString('hex')}`
    fs.writeFileSync(tmp, JSON.stringify({
      schema: EMBEDDING_SCHEMA, model, dim, updatedAt: new Date().toISOString(),
      chunks: (Array.isArray(chunks) ? chunks : []).map(c => ({ chunkId: c.chunkId, page: c.page == null ? null : c.page, textHash: c.textHash || '', vector: c.vector })),
    }))
    fs.renameSync(tmp, file)
    return true
  } catch { return false }
}

/**
 * 为一次检索准备向量上下文（仅在设置 enabled=true 时工作）：
 *   - 取索引里的 refFulltext 分块，按附件 key 读 / 补算向量缓存（缺的才调端点，补完落盘）；
 *   - 对查询句求向量。
 * 返回 null（未开启 / 没有可检索全文）或 { ok, model, dim?, queryVector?, chunkVectors?, computed?, message? }；
 * 端点不可用时 ok:false + message（调用方回落到纯 BM25，不抛错打断检索）。
 */
export async function buildVectorContext(store, pid, index, query, { fetchImpl = fetch } = {}) {
  const settings = readEmbeddingSettings(store.dataDir)
  if (!settings.enabled) return null
  const chunks = (index && Array.isArray(index.chunks) ? index.chunks : []).filter(c => c && c.sourceType === 'refFulltext')
  if (!chunks.length) return null
  try {
    const bySource = new Map()
    for (const c of chunks) {
      if (!bySource.has(c.sourceId)) bySource.set(c.sourceId, [])
      bySource.get(c.sourceId).push(c)
    }
    const vectors = new Map()
    let computed = 0
    let dim = 0
    for (const [sourceId, group] of bySource) {
      const cached = readEmbeddingCache(store.dataDir, sourceId)
      const valid = cached && cached.model === settings.model && Array.isArray(cached.chunks) ? cached.chunks : []
      const map = new Map(valid.filter(x => x && x.chunkId && Array.isArray(x.vector)).map(x => [x.chunkId, x]))
      const missing = group.filter(c => {
        const hit = map.get(c.chunkId)
        return !hit || (hit.textHash && c.hash && hit.textHash !== c.hash)
      })
      if (missing.length) {
        const vecs = await embedTexts(settings, missing.map(c => c.text), { fetchImpl })
        missing.forEach((c, i) => {
          const rec = { chunkId: c.chunkId, page: c.page == null ? null : c.page, textHash: c.hash || sha256(c.text), vector: vecs[i] }
          map.set(c.chunkId, rec)
          computed += 1
        })
        const keep = group.map(c => map.get(c.chunkId)).filter(Boolean)
        const d = keep.length ? keep[0].vector.length : 0
        if (d) dim = d
        writeEmbeddingCache(store.dataDir, sourceId, { model: settings.model, dim: d, chunks: keep })
      }
      for (const c of group) {
        const rec = map.get(c.chunkId)
        if (rec && Array.isArray(rec.vector)) {
          vectors.set(c.chunkId, rec.vector)
          if (!dim) dim = rec.vector.length
        }
      }
    }
    const [qvec] = await embedTexts(settings, [query], { fetchImpl })
    if (!Array.isArray(qvec)) throw new Error('向量端点没有返回查询向量')
    return { ok: true, model: settings.model, dim: qvec.length || dim, queryVector: qvec, chunkVectors: vectors, computed }
  } catch (e) {
    return { ok: false, model: settings.model, message: redactKey((e && e.message) || String(e), settings.apiKey), computed: 0 }
  }
}

/** 设置面板「测试连接」：对测试文本求一次向量，返回维数 / 耗时。 */
export async function testEmbeddingConnection(store, { fetchImpl = fetch } = {}) {
  const settings = readEmbeddingSettings(store.dataDir)
  const t0 = Date.now()
  try {
    const [v] = await embedTexts(settings, ['向量检索连接测试'], { fetchImpl, timeoutMs: 20000 })
    return { ok: true, latencyMs: Date.now() - t0, model: settings.model, dim: Array.isArray(v) ? v.length : 0, message: `连接正常 · ${settings.model} · ${Array.isArray(v) ? v.length : 0} 维` }
  } catch (e) {
    return { ok: false, latencyMs: Date.now() - t0, model: settings.model, dim: 0, message: redactKey((e && e.message) || String(e), settings.apiKey) }
  }
}