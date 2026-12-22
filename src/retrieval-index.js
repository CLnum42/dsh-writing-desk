/**
 * 检索索引装配 + 持久索引缓存（全文层 P0）。
 *
 * 把项目里所有检索来源（章节 / 笔记 / 批注 / 文献题录 / 文献全文 / 资料文字）拼成索引；
 * 索引指纹（indexVersion）变化才重建。分词表（BM25 的热点）按块持久化到
 * <dataDir>/derived/index/<pid>.json（可再生产物：不进备份包、不进 Git，清理 derived/ 即删）。
 */
import fs from 'node:fs'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import * as AssistantRetrieval from './assistant-retrieval.js'
import * as FtStore from './fulltext/store.js'
import * as Fulltext from './fulltext/index.js'

const CACHE_SCHEMA = 1

function hydrateIndex(index) {
  for (const chunk of Array.isArray(index.chunks) ? index.chunks : []) {
    if (!chunk || !Array.isArray(chunk.tf)) continue
    try {
      Object.defineProperty(chunk, '_tfMap', { value: new Map(chunk.tf), enumerable: false, configurable: true, writable: true })
      Object.defineProperty(chunk, '_titleTfMap', { value: AssistantRetrieval.retrievalTokens(chunk.title), enumerable: false, configurable: true, writable: true })
    } catch { /* ignore */ }
    delete chunk.tf
  }
  return index
}

function readPersistedIndex(cacheFile, raw) {
  try {
    const j = JSON.parse(fs.readFileSync(cacheFile, 'utf8'))
    if (!j || j.cacheSchema !== CACHE_SCHEMA) return null
    if (j.version !== raw.version || j.indexVersion !== raw.indexVersion) return null
    if (!Array.isArray(j.chunks) || j.chunks.length !== raw.chunks.length) return null
    if (!j.chunks.every(c => c && Array.isArray(c.tf))) return null
    return hydrateIndex({ version: j.version, indexVersion: j.indexVersion, chunks: j.chunks, avgLen: j.avgLen, stats: j.stats })
  } catch {
    return null
  }
}

function writePersistedIndex(cacheFile, index) {
  try {
    const chunks = index.chunks.map(c => {
      const copy = { ...c }
      // _tfMap（Map）不直接 JSON 化；存成 [[token, count], …]
      if (c._tfMap instanceof Map) copy.tf = [...c._tfMap.entries()]
      else copy.tf = [...AssistantRetrieval.retrievalTokens(c.text).entries()]
      return copy
    })
    fs.mkdirSync(path.dirname(cacheFile), { recursive: true })
    const tmp = `${cacheFile}.tmp-${process.pid}-${randomBytes(3).toString('hex')}`
    fs.writeFileSync(tmp, JSON.stringify({ cacheSchema: CACHE_SCHEMA, version: index.version, indexVersion: index.indexVersion, avgLen: index.avgLen, stats: index.stats, chunks }))
    fs.renameSync(tmp, cacheFile)
  } catch { /* 索引缓存失败不影响本次检索 */ }
}

/** 装配一个项目的检索索引；尽量命中 <dataDir>/derived/index/<pid>.json。 */
export function buildProjectRetrievalIndex(store, pid, { useCache = true } = {}) {
  const refs = store.getEffectiveRefs(pid)
  const files = store.getFiles(pid).map(f => ({
    id: f.id, name: f.name || f.fileName || f.storedName || '资料',
    // P3：资料有新鲜派生全文（结构化 Markdown）时优先用它，与文献全文走同一层
    text: Fulltext.bestTextForProjectFile(store, pid, f),
  })).filter(f => f.text && f.text.trim())
  const fulltexts = Fulltext.collectFulltextsForRetrieval(store, refs, { projectId: pid })
  const raw = AssistantRetrieval.buildRetrievalIndex({
    chapters: store.getOutline(pid), notes: store.getNotes(pid), refs, files, fulltexts,
  })
  const cacheFile = path.join(FtStore.indexCacheDir(store.dataDir), `${pid}.json`)
  if (useCache) {
    const cached = readPersistedIndex(cacheFile, raw)
    if (cached) return cached
  }
  // 冷建：分词表只算一次
  for (const chunk of raw.chunks) {
    try {
      Object.defineProperty(chunk, '_tfMap', { value: AssistantRetrieval.retrievalTokens(chunk.text), enumerable: false, configurable: true, writable: true })
      Object.defineProperty(chunk, '_titleTfMap', { value: AssistantRetrieval.retrievalTokens(chunk.title), enumerable: false, configurable: true, writable: true })
    } catch { /* ignore */ }
  }
  if (useCache) writePersistedIndex(cacheFile, raw)
  return raw
}