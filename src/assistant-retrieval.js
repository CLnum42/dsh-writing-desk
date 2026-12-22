/**
 * R4：本地证据检索（关键词 / BM25）· v2（全文层 P0）。
 *
 * 只从本项目的笔记、批注、文献题录 / 摘要、文献全文（派生缓存，按页 / 按章节分段）、
 * 文件文字与章节文字建立确定性片段；无命中返回空，不退回最近条目。
 * 索引不落盘于项目数据；每次按当前内容哈希版本（indexVersion）比对——
 * 可用 src/retrieval-index.js 的持久缓存（<dataDir>/derived/index/，可再生产物，不进备份与 Git）避免重复分词。
 */
import { createHash } from 'node:crypto'
import { flattenOutline, numberingOf } from './outline.js'
import { notePreviewText } from './util.js'
import { creatorNames, refYear } from './citations.js'
import { richDocToPlainText } from './shared/rich-text.js'
import { ASSISTANT_MEMORY_LABELS } from './assistant-memory.js'
import { cosineSimilarity } from './embeddings.js'

export const RETRIEVAL_VERSION = 'r4-keyword-v2'
export const RETRIEVAL_MAX_CANDIDATES = 12
export const RETRIEVAL_MAX_INCLUDED = 6
export const RETRIEVAL_CHUNK_CHARS = 600
export const RETRIEVAL_TOTAL_CHARS = 8000
export const RETRIEVAL_OVERLAP_CHARS = 80
/** 同一个文献全文附件最多进入候选的片段数：避免一篇长文把笔记 / 章节 / 其它文献全挤掉（全文层 P0）。 */
export const RETRIEVAL_MAX_PER_FULLTEXT_SOURCE = 2
/** 混合召回（P2）：RRF 平滑常数（越大，排名差的影响越平）。 */
export const RETRIEVAL_RRF_K = 60

export const RETRIEVAL_SOURCE_ORDER = Object.freeze(['chapter', 'plan', 'outline', 'note', 'annotation', 'ref', 'refFulltext', 'fileChunk'])
export const RETRIEVAL_SOURCE_LABELS = Object.freeze({
  chapter: '章节正文', plan: '章节规划', outline: '大纲', note: '作者笔记',
  annotation: '批注', ref: '文献', refFulltext: '文献全文', fileChunk: '文件片段',
})

const STOP_WORDS = new Set(['the', 'and', 'for', 'with', 'from', 'that', 'this', 'into', 'are', 'was', 'were', 'not', 'but'])
const sha256 = text => createHash('sha256').update(String(text == null ? '' : text)).digest('hex')
const cleanText = value => String(value == null ? '' : value).replace(/\r\n?/g, '\n').replace(/\u0000/g, '')
const cleanLabel = (value, max = 400) => cleanText(value).replace(/\s+/g, ' ').trim().slice(0, max)

/** 英文单词 + 中文二元切片；只用于 v1 关键词评分，绝不把它称为语义检索。 */
export function retrievalTokens(text) {
  const freq = new Map()
  const s = cleanText(text).normalize('NFKC').toLowerCase()
  const add = token => {
    if (!token || token.length < 2 || STOP_WORDS.has(token)) return
    freq.set(token, (freq.get(token) || 0) + 1)
  }
  for (const m of s.matchAll(/[a-z0-9][a-z0-9_'-]*/g)) {
    const w = m[0]
    add(w)
    if (w.length > 5) add(w.slice(0, 5))
  }
  for (const run of s.match(/[\u3400-\u9fff]+/g) || []) {
    if (run.length === 1) add(run)
    for (let i = 0; i < run.length - 1; i++) add(run.slice(i, i + 2))
  }
  return freq
}

/** 按段落 / 句末边界切 600 字以内片段；start/end 是相对该来源纯文本的字符偏移。 */
export function chunkRetrievalText(text, { maxChars = RETRIEVAL_CHUNK_CHARS, overlap = RETRIEVAL_OVERLAP_CHARS } = {}) {
  const s = cleanText(text)
  if (!s.trim()) return []
  const max = Math.max(80, Math.min(600, Math.round(Number(maxChars) || RETRIEVAL_CHUNK_CHARS)))
  const ov = Math.max(0, Math.min(Math.round(Number(overlap) || 0), Math.floor(max * 0.35)))
  const out = []
  let pos = 0
  while (pos < s.length) {
    let end = Math.min(s.length, pos + max)
    if (end < s.length) {
      const floor = pos + Math.max(40, Math.floor(max * 0.55))
      for (let i = end; i > floor; i--) {
        if ('\n。！？；.!?;'.includes(s[i - 1])) { end = i; break }
      }
    }
    let a = pos
    let b = end
    while (a < b && /\s/.test(s[a])) a++
    while (b > a && /\s/.test(s[b - 1])) b--
    if (b > a) {
      const t = s.slice(a, b)
      out.push({ text: t, start: a, end: b, hash: sha256(t) })
    }
    if (end >= s.length) break
    pos = Math.max(pos + 1, end - ov)
  }
  return out
}

function planPlainOf(node) {
  const direct = cleanText(node && node.plan).trim()
  if (direct) return direct
  try {
    if (node && node.planDoc) return cleanText(richDocToPlainText(node.planDoc)).trim()
  } catch { /* 损坏的富文本规划不应影响检索建立 */ }
  return ''
}

function refSearchText(ref) {
  const authors = creatorNames(ref).join(', ')
  const title = cleanText(ref.title).trim() || '未命名文献'
  const year = refYear(ref)
  const where = cleanText(ref.publicationTitle || ref.publisher || ref.university || '').trim()
  const abstract = cleanText(ref.abstractNote).trim()
  return {
    title,
    text: [
      title,
      [authors, year, where].filter(Boolean).join(' · '),
      abstract ? `摘要：${abstract}` : '',
    ].filter(Boolean).join('\n'),
  }
}

/**
 * 建立确定性索引。files 需带已抽取的 text（store.getFileText）；
 * fulltexts 为已转换的文献全文分段 [{ attachmentKey, refKey, title, unit, segments:[{page, heading, text}] }]，
 * 按段（PDF 每页 / EPUB 每章节）切块、不跨段，locator 带页码或章节；不把图片或没有文字的附件当成已读材料。
 */
export function buildRetrievalIndex({ chapters = [], notes = [], refs = [], files = [], fulltexts = [] } = {}) {
  const chunks = []
  const seen = new Set()
  const stats = { chapter: 0, plan: 0, outline: 0, note: 0, annotation: 0, ref: 0, refFulltext: 0, fileChunk: 0, sources: 0 }
  const push = (sourceType, sourceId, title, text, locatorBase) => {
    if (!sourceId) return
    let order = 0
    for (const part of chunkRetrievalText(text)) {
      const chunkId = `${sourceType}_${sha256(sourceId).slice(0, 12)}_${order}_${part.hash.slice(0, 8)}`
      if (seen.has(chunkId)) continue
      seen.add(chunkId)
      chunks.push({
        chunkId, sourceType, sourceId: String(sourceId), title: cleanLabel(title || '未命名来源'),
        locator: `${locatorBase || '字符'} ${part.start}–${part.end}`,
        text: part.text, hash: part.hash, start: part.start, end: part.end,
      })
      stats[sourceType] = (stats[sourceType] || 0) + 1
      order += 1
    }
    stats.sources += 1
  }

  for (const note of Array.isArray(notes) ? notes : []) {
    if (!note || !note.id) continue
    const kind = note.kind === 'zotero-annotation' ? 'annotation' : 'note'
    const text = notePreviewText(note.content, Infinity)
    push(kind, note.id, note.title || '未命名笔记', text, '字符')
  }
  for (const ref of Array.isArray(refs) ? refs : []) {
    if (!ref || ref.status === 'missing') continue
    const id = String(ref.key || ref.id || '').trim()
    if (!id) continue
    const built = refSearchText(ref)
    push('ref', id, built.title, built.text, ref.abstractNote ? '摘要 / 字符' : '题录 / 字符')
  }
  for (const file of Array.isArray(files) ? files : []) {
    if (!file || !file.id) continue
    const text = cleanText(file.text)
    if (!text.trim()) continue
    push('fileChunk', file.id, file.name || file.fileName || '资料', text, '字符')
  }
  for (const ft of Array.isArray(fulltexts) ? fulltexts : []) {
    if (!ft || !ft.attachmentKey) continue
    const sourceId = String(ft.attachmentKey)
    const title = cleanLabel(ft.title || '未命名文献')
    let order = 0
    let added = false
    for (const seg of Array.isArray(ft.segments) ? ft.segments : []) {
      const raw = cleanText(seg && seg.text)
      if (!raw.trim()) continue
      const page = seg && seg.page != null && Number.isFinite(Number(seg.page)) ? Number(seg.page) : null
      const heading = cleanLabel((seg && seg.heading) || '', 120)
      const base = page != null ? `PDF 第 ${page} 页` : `§${heading || '正文'}`
      for (const part of chunkRetrievalText(raw)) {
        const chunkId = `refFulltext_${sha256(sourceId).slice(0, 12)}_${order}_${part.hash.slice(0, 8)}`
        if (seen.has(chunkId)) continue
        seen.add(chunkId)
        chunks.push({
          chunkId, sourceType: 'refFulltext', sourceId, title,
          locator: `${base} · 字符 ${part.start}–${part.end}`,
          text: part.text, hash: part.hash, start: part.start, end: part.end,
          ...(page != null ? { page } : {}),
        })
        stats.refFulltext += 1
        order += 1
        added = true
      }
    }
    if (added) stats.sources += 1
  }
  const flat = flattenOutline(chapters)
  const nums = numberingOf(chapters)
  for (const { node } of flat) {
    if (!node || !node.id) continue
    const num = nums.get(node.id)
    const name = `${num ? num.number + ' ' : ''}${node.title || '未命名章节'}`
    if (String(node.draft || '').trim()) push('chapter', node.id, name, node.draft, '字符')
    const planText = planPlainOf(node)
    if (planText) push('plan', node.id, `规划 · ${name}`, planText, '字符')
    const outlineText = [`章节：${name}`, node.requirement ? `写作要求：${node.requirement}` : '', node.targetWords ? `目标字数：${node.targetWords}` : ''].filter(Boolean).join('\n')
    if (outlineText) push('outline', node.id, `大纲 · ${name}`, outlineText, '整节')
  }

  const avgLen = chunks.length ? chunks.reduce((n, c) => n + c.text.length, 0) / chunks.length : 1
  const fingerprint = sha256(`version=${RETRIEVAL_VERSION}\n` + chunks.map(c => `${c.chunkId}|${c.hash}|${c.start}|${c.end}`).sort().join('\n'))
  return {
    version: RETRIEVAL_VERSION,
    indexVersion: `r4idx_${fingerprint.slice(0, 20)}`,
    chunks, avgLen, stats: { ...stats, chunks: chunks.length },
  }
}

/** 每块的分词表只算一次：持久索引缓存会预先挂上不可枚举的 _tfMap / _titleTfMap。 */
function tokenMapOf(chunk) {
  if (!chunk._tfMap) {
    try { Object.defineProperty(chunk, '_tfMap', { value: retrievalTokens(chunk.text), enumerable: false, configurable: true, writable: true }) } catch { chunk._tfMap = retrievalTokens(chunk.text) }
  }
  return chunk._tfMap
}
function titleTokenMapOf(chunk) {
  if (!chunk._titleTfMap) {
    try { Object.defineProperty(chunk, '_titleTfMap', { value: retrievalTokens(chunk.title), enumerable: false, configurable: true, writable: true }) } catch { chunk._titleTfMap = retrievalTokens(chunk.title) }
  }
  return chunk._titleTfMap
}

/** BM25（标题命中略加权）+ 原句短语加分；无命中返回空，不补最近条目。 */
export function rankRetrievalChunks(index, query, { limit = RETRIEVAL_MAX_CANDIDATES } = {}) {
  const q = cleanText(query).trim()
  if (!q || !index || !Array.isArray(index.chunks) || !index.chunks.length) return []
  const qTokens = [...retrievalTokens(q).keys()]
  if (!qTokens.length) return []
  const docs = index.chunks
  const avgLen = index.avgLen || docs.reduce((n, c) => n + c.text.length, 0) / docs.length || 1
  const tfMaps = docs.map(tokenMapOf)
  const df = new Map()
  for (const token of qTokens) df.set(token, docs.reduce((n, d, i) => n + (tfMaps[i].has(token) ? 1 : 0), 0))
  const N = docs.length
  const k1 = 1.2
  const b = 0.75
  const qNorm = q.normalize('NFKC').toLowerCase()
  const hits = []
  for (let i = 0; i < docs.length; i++) {
    const chunk = docs[i]
    const tf = tfMaps[i]
    const titleTokens = titleTokenMapOf(chunk)
    const dl = chunk.text.length || 1
    let score = 0
    for (const token of qTokens) {
      const freq = tf.get(token) || 0
      const docFreq = df.get(token) || 0
      if (!freq || !docFreq) continue
      const idf = Math.log(1 + (N - docFreq + 0.5) / (docFreq + 0.5))
      score += idf * (freq * (k1 + 1)) / (freq + k1 * (1 - b + b * dl / avgLen))
      if (titleTokens.has(token)) score += idf * 0.6
    }
    if (score <= 0) continue
    if (qNorm.length >= 2 && chunk.text.normalize('NFKC').toLowerCase().includes(qNorm)) score += 1.2
    if (qNorm.length >= 2 && chunk.title.normalize('NFKC').toLowerCase().includes(qNorm)) score += 0.8
    hits.push({ ...chunk, score: Math.round(score * 10000) / 10000 })
  }
  hits.sort((a, b) =>
    b.score - a.score
    || RETRIEVAL_SOURCE_ORDER.indexOf(a.sourceType) - RETRIEVAL_SOURCE_ORDER.indexOf(b.sourceType)
    || String(a.sourceId).localeCompare(String(b.sourceId))
    || a.start - b.start
    || a.chunkId.localeCompare(b.chunkId))
  return hits.slice(0, Math.max(0, Math.round(Number(limit) || RETRIEVAL_MAX_CANDIDATES)))
}

/**
 * 向量召回（P2 混合召回用）：对 chunkVectors（Map<chunkId, number[]>）里的块算余弦相似度，
 * 低于 minScore 的丢弃（避免语义无关的片段凑数）；无命中返回空。
 */
export function rankRetrievalChunksByVector(index, queryVector, chunkVectors, { limit = RETRIEVAL_MAX_CANDIDATES, minScore = 0 } = {}) {
  const docs = index && Array.isArray(index.chunks) ? index.chunks : []
  if (!Array.isArray(queryVector) || !queryVector.length || !chunkVectors || typeof chunkVectors.get !== 'function') return []
  const floor = Number.isFinite(Number(minScore)) ? Number(minScore) : 0
  const hits = []
  for (const chunk of docs) {
    const vec = chunkVectors.get(chunk.chunkId)
    if (!vec) continue
    const cos = cosineSimilarity(queryVector, vec)
    if (!(cos > 0) || cos < floor) continue
    hits.push({ ...chunk, score: Math.round(cos * 10000) / 10000, vectorScore: Math.round(cos * 10000) / 10000 })
  }
  hits.sort((a, b) => b.score - a.score || RETRIEVAL_SOURCE_ORDER.indexOf(a.sourceType) - RETRIEVAL_SOURCE_ORDER.indexOf(b.sourceType) || String(a.chunkId).localeCompare(String(b.chunkId)))
  return hits.slice(0, Math.max(0, Math.round(Number(limit) || RETRIEVAL_MAX_CANDIDATES)))
}

/**
 * RRF 融合：score(chunk) = Σ 1/(k + rank_i)。两路命中的块排最前，单路命中的按各自名次折算。
 * 保留原 chunk 字段，另附 score（RRF 分）/ rrf / bm25Rank / vectorRank / vectorScore / match。
 */
export function fuseRetrievalHits(bm25Hits, vectorHits, { k = RETRIEVAL_RRF_K } = {}) {
  const kk = Math.max(1, Number(k) || RETRIEVAL_RRF_K)
  const merged = new Map()
  const slot = chunk => {
    const id = chunk && chunk.chunkId
    if (!id) return null
    let rec = merged.get(id)
    if (!rec) { rec = { chunk, rrf: 0, bm25Rank: null, vectorRank: null, vectorScore: null }; merged.set(id, rec) }
    return rec
  }
  ;(Array.isArray(bm25Hits) ? bm25Hits : []).forEach((c, i) => {
    const rec = slot(c)
    if (!rec) return
    rec.bm25Rank = i + 1
    rec.rrf += 1 / (kk + i + 1)
  })
  ;(Array.isArray(vectorHits) ? vectorHits : []).forEach((c, i) => {
    const rec = slot(c)
    if (!rec) return
    rec.vectorRank = i + 1
    rec.vectorScore = c.vectorScore == null ? c.score : c.vectorScore
    rec.rrf += 1 / (kk + i + 1)
  })
  const out = [...merged.values()].map(rec => {
    const match = rec.bm25Rank && rec.vectorRank ? 'both' : rec.bm25Rank ? 'keyword' : 'vector'
    const score = Math.round(rec.rrf * 1000000) / 1000000
    return { ...rec.chunk, score, rrf: score, match, bm25Rank: rec.bm25Rank, vectorRank: rec.vectorRank, vectorScore: rec.vectorScore }
  })
  out.sort((a, b) =>
    b.rrf - a.rrf
    || (a.bm25Rank ?? 1e9) - (b.bm25Rank ?? 1e9)
    || (a.vectorRank ?? 1e9) - (b.vectorRank ?? 1e9)
    || String(a.chunkId).localeCompare(String(b.chunkId)))
  return out
}

function selectionChunk(object) {
  const selection = object && object.selection
  if (!object || object.kind !== 'selection' || !selection || !String(selection.excerpt || '').trim()) return null
  const text = String(selection.excerpt).slice(0, RETRIEVAL_CHUNK_CHARS)
  const start = Number(selection.start) || 0
  const end = Number(selection.end) || start + text.length
  return {
    chunkId: `selection_${sha256(`${object.targetId || ''}|${start}|${end}|${sha256(text)}`).slice(0, 20)}`,
    sourceType: 'chapter', sourceId: String(object.targetId || ''), title: cleanLabel(object.title || '选区', 300),
    locator: `选区 字符 ${start}–${end}`, text, hash: sha256(text), start, end,
  }
}

/** 本次对象带进来的固定片段：只放有限量，避免一个长章把检索结果全部挤掉。 */
function fixedChunksForObject(index, object) {
  if (!object || !object.kind) return []
  if (object.kind === 'selection') {
    const one = selectionChunk(object)
    return one ? [one] : []
  }
  if (object.kind === 'chapter' || object.kind === 'note') {
    const allowed = object.kind === 'chapter' ? ['chapter'] : ['note', 'annotation']
    return index.chunks
      .filter(c => allowed.includes(c.sourceType) && c.sourceId === String(object.targetId || ''))
      .sort((a, b) => a.start - b.start || a.chunkId.localeCompare(b.chunkId))
      .slice(0, 2)
  }
  return []
}

function candidateFromChunk(chunk, baseMode, rank, score) {
  const excerpt = String(chunk.text || '').slice(0, RETRIEVAL_CHUNK_CHARS)
  const out = {
    id: `rctx_${sha256(`${chunk.chunkId}|${chunk.hash}|${chunk.text}`).slice(0, 20)}`,
    sourceType: chunk.sourceType, sourceId: chunk.sourceId, chunkId: chunk.chunkId,
    title: chunk.title, locator: chunk.locator, excerpt,
    excerptHash: sha256(excerpt), chars: excerpt.length,
    included: false, mode: 'omitted', omitReason: 'budget',
    baseMode, rank, score: score == null ? null : score,
    start: chunk.start == null ? null : chunk.start, end: chunk.end == null ? null : chunk.end,
  }
  if (chunk.match) out.match = chunk.match
  return out
}

/**
 * 生成一次可核对的回执：固定对象片段 + 关键词命中 → 预算裁剪（每条≤600、最多 6 条、总≤8000）。
 * 候选最多 12 条，未采用的保留为 omitted / budget；未命中的低分文档不补位。
 */
export function buildRetrievalReceipt(index, {
  query = '', object = null, maxCandidates = RETRIEVAL_MAX_CANDIDATES,
  maxIncluded = RETRIEVAL_MAX_INCLUDED, maxChars = RETRIEVAL_CHUNK_CHARS,
  maxTotalChars = RETRIEVAL_TOTAL_CHARS, vector = null,
} = {}) {
  const q = cleanText(query).trim().slice(0, 2000)
  const capCand = Math.max(1, Math.min(50, Math.round(Number(maxCandidates) || RETRIEVAL_MAX_CANDIDATES)))
  const capInc = Math.max(1, Math.min(capCand, Math.round(Number(maxIncluded) || RETRIEVAL_MAX_INCLUDED)))
  const capChar = Math.max(100, Math.min(RETRIEVAL_CHUNK_CHARS, Math.round(Number(maxChars) || RETRIEVAL_CHUNK_CHARS)))
  const capTotal = Math.max(600, Math.min(RETRIEVAL_TOTAL_CHARS, Math.round(Number(maxTotalChars) || RETRIEVAL_TOTAL_CHARS)))
  const queryTokens = [...retrievalTokens(q).keys()]
  if (!q) {
    return {
      version: RETRIEVAL_VERSION, indexVersion: index.indexVersion, query: '', queryTokens: [], mode: 'keyword',
      candidates: [], included: [], omitted: [], groups: [],
      budget: { maxCandidates: capCand, maxIncluded: capInc, maxChars: capChar, maxTotalChars: capTotal, usedChars: 0, includedCount: 0, omittedCount: 0 },
      notFound: true,
    }
  }
  const fixed = fixedChunksForObject(index, object)
  const fixedIds = new Set(fixed.map(c => c.chunkId))
  const bm25Raw = rankRetrievalChunks(index, q, { limit: capCand * 2 }).filter(c => !fixedIds.has(c.chunkId))
  // 混合召回（P2，默认关）：BM25 ∪ 向量 Top-K，按 RRF 融合；向量不可用 / 无命中时保持纯 BM25 结果
  const vectorReady = !!(vector && vector.ok && Array.isArray(vector.queryVector) && vector.chunkVectors)
  let rankedRaw = bm25Raw
  let vecHits = []
  if (vectorReady) {
    vecHits = rankRetrievalChunksByVector(index, vector.queryVector, vector.chunkVectors, {
      limit: capCand * 2, minScore: vector.minScore == null ? 0 : vector.minScore,
    }).filter(c => !fixedIds.has(c.chunkId))
    if (vecHits.length) rankedRaw = fuseRetrievalHits(bm25Raw, vecHits)
  }
  // 同一篇文献全文最多 2 条候选：全文进来后不让长文挤掉笔记 / 章节 / 其它文献
  const ranked = []
  const fulltextCounts = new Map()
  for (const c of rankedRaw) {
    if (c.sourceType === 'refFulltext') {
      const n = fulltextCounts.get(c.sourceId) || 0
      if (n >= RETRIEVAL_MAX_PER_FULLTEXT_SOURCE) continue
      fulltextCounts.set(c.sourceId, n + 1)
    }
    ranked.push(c)
  }
  const hybridMode = vectorReady && vecHits.length > 0
  const mergedRaw = [
    ...fixed.map(c => ({ chunk: c, baseMode: 'fixed', score: null })),
    ...ranked.map(c => ({ chunk: c, baseMode: 'retrieved', score: c.score })),
  ].slice(0, capCand)
  let usedChars = 0
  let includedCount = 0
  let rank = 0
  const candidates = []
  for (const item of mergedRaw) {
    const c = candidateFromChunk(item.chunk, item.baseMode, ++rank, item.score)
    if (c.chars > capChar) {
      c.excerpt = c.excerpt.slice(0, capChar)
      c.chars = c.excerpt.length
      c.excerptHash = sha256(c.excerpt)
    }
    const canInclude = includedCount < capInc && usedChars + c.chars <= capTotal
    if (canInclude) {
      c.included = true
      c.mode = item.baseMode
      delete c.omitReason
      usedChars += c.chars
      includedCount += 1
    }
    candidates.push(c)
  }
  const included = candidates.filter(c => c.included)
  // 引用编号与 prompt 里的 [R1]…[Rn] 一一对应：第 1 条 included 即 [R1]；omitted 不编号。
  included.forEach((c, i) => { c.citeIndex = i + 1 })
  const omitted = candidates.filter(c => !c.included)
  const seenTypes = []
  for (const c of candidates) if (!seenTypes.includes(c.sourceType)) seenTypes.push(c.sourceType)
  const groups = RETRIEVAL_SOURCE_ORDER.filter(t => seenTypes.includes(t)).map(sourceType => ({
    sourceType, label: RETRIEVAL_SOURCE_LABELS[sourceType] || sourceType,
    candidateCount: candidates.filter(c => c.sourceType === sourceType).length,
    includedCount: included.filter(c => c.sourceType === sourceType).length,
    omittedCount: omitted.filter(c => c.sourceType === sourceType).length,
  }))
  const receipt = {
    version: RETRIEVAL_VERSION, indexVersion: index.indexVersion, query: q, queryTokens: queryTokens.slice(0, 40), mode: hybridMode ? 'hybrid' : 'keyword',
    candidates, included, omitted, groups,
    budget: { maxCandidates: capCand, maxIncluded: capInc, maxChars: capChar, maxTotalChars: capTotal, usedChars, includedCount, omittedCount: omitted.length },
    notFound: included.length === 0,
  }
  if (vector) {
    receipt.vector = {
      ok: !!vector.ok, model: vector.model || '', dim: Number(vector.dim) || 0,
      bm25Hits: bm25Raw.length, vectorHits: vecHits.length,
      fused: hybridMode, computed: Number(vector.computed) || 0,
      ...(vector.ok ? {} : { message: vector.message || '向量检索不可用，已回落到关键词检索' }),
    }
  }
  return receipt
}

export function retrievalObjectLabel(object) {
  if (!object || typeof object !== 'object') return '当前项目'
  const labels = { chapter: '章节', subtree: '子树', chapters: '多节', selection: '选区', note: '笔记', 'note-group': '笔记组', full: '全文', project: '整个项目' }
  const kind = labels[object.kind] || String(object.kind || '对象')
  if (object.kind === 'full' || object.kind === 'project') return kind
  const tail = String(object.title || (object.targetIds && object.targetIds.length ? `${object.targetIds.length} 项` : object.targetId || '')).replace(/\s+/g, ' ').slice(0, 80)
  return tail ? `${kind} · ${tail}` : kind
}

/** 真正发给模型的只包含 receipt.included；不再回灌旧版 8000 字正文 / 8 条笔记等隐式上下文。 */
export function buildWorkspaceAssistantPrompt({ project, object, references, question, history = [], memories = [] }) {
  const inc = (Array.isArray(references) ? references : []).filter(r => r && r.included === true && String(r.excerpt || '').trim()).slice(0, RETRIEVAL_MAX_INCLUDED)
  const refs = inc.map((r, i) => {
    const kind = RETRIEVAL_SOURCE_LABELS[r.sourceType] || r.sourceType || '来源'
    return `[R${i + 1}] ${kind} · ${String(r.title || r.sourceId || '未命名来源').replace(/\s+/g, ' ')}\n位置：${String(r.locator || '未记录').replace(/\s+/g, ' ')}（${r.chars || String(r.excerpt || '').length} 字，按预算仅为片段）\n${String(r.excerpt || '')}`
  }).join('\n\n') || '（本次没有检索到可用的项目参考。不要使用未提供的材料补齐事实。）'
  const hist = (Array.isArray(history) ? history : []).filter(m => m && (m.role === 'user' || m.role === 'assistant') && String(m.content || '').trim()).slice(-8)
    .map(m => `${m.role === 'user' ? '作者' : '助手'}：${String(m.content).replace(/\s+/g, ' ').slice(0, 500)}`).join('\n') || '（无）'
  const mems = (Array.isArray(memories) ? memories : []).filter(m => m && String(m.text || '').trim()).slice(0, 30)
    .map((m, i) => `[M${i + 1}] ${ASSISTANT_MEMORY_LABELS[m.kind] || '项目约定'}：${String(m.text).replace(/\s+/g, ' ').slice(0, 1000)}（来源：${String(m.source && m.source.label || '作者确认').slice(0, 120)}）`).join('\n') || '（无）'
  const projectName = project && (project.title || project.name) ? (project.title || project.name) : '未命名项目'
  const system = `你是写作台里的项目级学术写作助手。只能依据下面「本次实际参考」里的项目材料回答，不能用记忆、猜测或未提供的材料冒充项目证据。
- 关键判断在该句末尾附上对应的 [R1]、[R2] 标记；标记必须来自下面列出的编号，不能编造。
- 每条参考是检索采用的片段，不是全文；材料不足或没有覆盖时就直说，不要假装读完了全部。
- 回答直接、可执行：先给判断，再给理由或改法。不要写空泛鼓励，不要假装已改文件。
- 不要输出 wd-revise 代码块或 JSON 工具指令；这里只回答作者的问题。
- 讨论外部事实时明确区分「本次参考里有」与「没有查到」。
- 「作者已确认的项目约定」是作者要求、不是证据；要遵守并在相关判断中考虑它，但不要为它编 [R#] 引用。若约定与本轮明确要求冲突，以本轮要求为准并说明。`
  const prompt = `【项目】${projectName}
【本轮对象】${retrievalObjectLabel(object)}
【作者已确认的项目约定】（遵守；不是证据来源）
${mems}
【本次实际参考】（最多 ${RETRIEVAL_MAX_INCLUDED} 条；这是实际送入的全部项目摘录）
${refs}
【此前对话】
${hist}
【作者的问题】
${String(question || '').trim()}

请基于以上实际参考作答；每个重要判断给出来源编号。`
  return { system, prompt, references: inc }
}
