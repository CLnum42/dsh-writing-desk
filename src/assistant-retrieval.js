/**
 * R4：本地证据检索（关键词 / BM25）· v3（批次 6：素材做减法后）。
 *
 * 只从本项目的笔记、批注、文献题录 / 摘要与章节文字（正文 / 规划 / 大纲）建立确定性片段；
 * 无命中返回空，不退回最近条目。文献全文与资料片段已随全文层下线，不再进入索引。
 * 索引不落盘于项目数据；每次按当前内容哈希版本（indexVersion）比对——
 * 可用 src/retrieval-index.js 的持久缓存（<dataDir>/derived/index/，可再生产物，不进备份与 Git）避免重复分词。
 */
import { createHash } from 'node:crypto'
import { ASSISTANT_MEMORY_LABELS } from './assistant-memory.js'
import {
  normalizeReceiptScope, scopeReceipt, scopeReadChunks, resolveScopeState, scopeAllowsChunk, scopeMissesFor,
  normalizeAttachments, attachmentChunks, RETRIEVAL_SCOPE_SEGMENT_CHARS, RETRIEVAL_SCOPE_READ_CHARS, ASSISTANT_ATTACHMENT_CHARS,
} from './assistant-scope.js'
import {
  RETRIEVAL_VERSION, RETRIEVAL_CHUNK_CHARS, RETRIEVAL_OVERLAP_CHARS, RETRIEVAL_SOURCE_ORDER, RETRIEVAL_SOURCE_LABELS,
  RETRIEVAL_MAX_PER_SOURCE, RETRIEVAL_MAX_PER_SOURCE_FULLTEXT,
  cleanText, cleanLabel, retrievalTokens, chunkRetrievalText, planPlainOf, refProfileOf,
} from './assistant-retrieval-index.js'
import { detectOcrNoise } from './shared/assistant-material-meta.js'
import { writingLanguageContextLine } from './shared/writing-language.js'

export {
  RETRIEVAL_VERSION, RETRIEVAL_CHUNK_CHARS, RETRIEVAL_OVERLAP_CHARS, RETRIEVAL_SOURCE_ORDER, RETRIEVAL_SOURCE_LABELS,
  cleanText, cleanLabel, retrievalTokens, chunkRetrievalText, planPlainOf, refProfileOf, buildRetrievalIndex,
} from './assistant-retrieval-index.js'

export const RETRIEVAL_MAX_CANDIDATES = 12
export const RETRIEVAL_MAX_INCLUDED = 6
export const RETRIEVAL_MAX_INCLUDED_READ = 12
export const RETRIEVAL_TOTAL_CHARS = 8000
const RETRIEVAL_MAX_TOTAL_CHARS = 16000
/** P2：任务预算档位（服务端钳制上限；客户端只展示回执数字）。qa / read 与 P1 一致，新增 draft / digest。 */
const RETRIEVAL_BUDGET_MODES = Object.freeze({
  qa: { maxCandidates: 12, maxIncluded: 6, maxTotalChars: 8000 },
  read: { maxCandidates: 12, maxIncluded: 12, maxTotalChars: 8000 },
  draft: { maxCandidates: 12, maxIncluded: 12, maxTotalChars: 16000 },
  digest: { maxCandidates: 12, maxIncluded: 12, maxTotalChars: 12000 },
})
/** 同一对象 / 钉住来源的候选分数加权（不排除范围外候选）。 */
export const RETRIEVAL_SCOPE_BOOST = 1.2

const sha256 = text => createHash('sha256').update(String(text == null ? '' : text)).digest('hex')

/** 每块的分词表只算一次：持久索引缓存会预先挂上不可枚举的 _tfMap / _titleTfMap。 */
function cachedTokens(chunk, prop, text) {
  if (!chunk[prop]) {
    try { Object.defineProperty(chunk, prop, { value: retrievalTokens(text), enumerable: false, configurable: true, writable: true }) } catch { chunk[prop] = retrievalTokens(text) }
  }
  return chunk[prop]
}
function tokenMapOf(chunk) { return cachedTokens(chunk, '_tfMap', chunk.text) }
function titleTokenMapOf(chunk) { return cachedTokens(chunk, '_titleTfMap', chunk.title) }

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

function selectionChunk(object) {
  const selection = object && object.selection
  if (!object || object.kind !== 'selection' || !selection || !String(selection.excerpt || '').trim()) return null
  const full = String(selection.excerpt)
  const text = full.slice(0, RETRIEVAL_CHUNK_CHARS)
  const start = Number(selection.start) || 0
  const end = Number(selection.end) || start + full.length
  return {
    chunkId: `selection_${sha256(`${object.targetId || ''}|${start}|${end}|${sha256(text)}`).slice(0, 20)}`,
    sourceType: 'chapter', sourceId: String(object.targetId || ''), title: cleanLabel(object.title || '选区', 300),
    locator: `选区 字符 ${start}–${start + full.length}`, text, hash: sha256(text), start, end,
    ...(full.length > text.length ? { truncated: true, sourceChars: full.length } : {}),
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

/** 本次对象带进来的固定片段：只放有限量，避免一个长章把检索结果全部挤掉。 */

function candidateFromChunk(chunk, baseMode, rank, score, origin, maxChars = RETRIEVAL_CHUNK_CHARS) {
  const fullText = String(chunk.text || '')
  const perCap = Math.max(1, Math.min(4000, Math.round(Number(maxChars) || RETRIEVAL_CHUNK_CHARS)))
  const excerpt = fullText.slice(0, perCap)
  return {
    id: `rctx_${sha256(`${chunk.chunkId}|${chunk.hash}|${chunk.text}`).slice(0, 20)}`,
    sourceType: chunk.sourceType, sourceId: chunk.sourceId, chunkId: chunk.chunkId,
    title: chunk.title, locator: chunk.locator, excerpt,
    excerptHash: sha256(excerpt), chars: excerpt.length,
    included: false, mode: 'omitted', omitReason: 'budget',
    baseMode, origin: origin || (baseMode === 'fixed' ? 'object' : 'retrieval'), rank, score: score == null ? null : score,
    start: chunk.start == null ? null : chunk.start, end: chunk.end == null ? null : chunk.end,
    ...(chunk.truncated || fullText.length > excerpt.length
      ? { truncated: true, sourceChars: Number(chunk.sourceChars) || fullText.length }
      : { truncated: false }),
    ...(chunk.fulltext ? { fulltext: true } : {}),
    ...(chunk.page != null ? { page: chunk.page } : {}),
    ...(chunk.section ? { section: chunk.section } : {}),
    ...(chunk.ocrNoise ? { ocrNoise: true } : {}),
    ...(chunk.duplicateRef ? { duplicateRef: true } : {}),
    ...(chunk.sourceColor ? { sourceColor: chunk.sourceColor } : {}),
    ...(chunk.pageLabel && chunk.fulltext ? { locator: `p.${chunk.page != null ? chunk.page : '?'}${chunk.section ? ` · § ${chunk.section}` : ''} · ${chunk.locator}` } : {}),
  }
}

/**
 * 生成一次可核对的回执：钉住（固定，优先） + 对象固定片段 + 多查询 BM25 合并命中 → 预算裁剪。
 * 预算：qa（候选 12 / 采用 6 / 每条 600 / 总 8000）；read（候选 12 / 采用 12 / 每条 600 / 总 8000）。
 * 每条候选带 origin：pin / object / retrieval（延伸阅读回的参考由 API 标 read）。
 * 未采用的保留为 omitted / budget；未命中的低分文档不补位。
 */
export function buildRetrievalReceipt(index, {
  query = '', queries = null, object = null, pins = null, budgetMode = 'qa', scope = null, attachments = null,
  maxCandidates = RETRIEVAL_MAX_CANDIDATES, maxIncluded = null, maxChars = RETRIEVAL_CHUNK_CHARS,
  maxTotalChars = null, includeAnnotationBooks = false,
} = {}) {
  const sc = normalizeReceiptScope(scope)
  // AI 助手默认不读文献批注快照（「找相关」显式传 includeAnnotationBooks: true 才会检索）
  const view = includeAnnotationBooks ? index : { ...index, chunks: (Array.isArray(index && index.chunks) ? index.chunks : []).filter(c => c && !c.annotationBook) }
  const scopeState = resolveScopeState(view, sc)
  const attachList = normalizeAttachments(attachments)
  const attChunks = attachmentChunks(attachments)
  const mode = Object.prototype.hasOwnProperty.call(RETRIEVAL_BUDGET_MODES, budgetMode) ? budgetMode : 'qa'
  const modeCfg = RETRIEVAL_BUDGET_MODES[mode]
  const q = cleanText(query).trim().slice(0, 2000)
  const qList = []
  for (const raw of (Array.isArray(queries) && queries.length ? queries : [q])) {
    const t = cleanText(raw).trim().slice(0, 2000)
    if (t && !qList.includes(t)) qList.push(t)
    if (qList.length >= 3) break
  }
  const capCand = Math.max(1, Math.min(50, Math.round(Number(maxCandidates) || RETRIEVAL_MAX_CANDIDATES)))
  const defaultInc = modeCfg.maxIncluded
  const capInc = Math.max(1, Math.min(capCand, Math.round(Number(maxIncluded == null ? defaultInc : maxIncluded) || defaultInc)))
  const capChar = Math.max(100, Math.min(RETRIEVAL_CHUNK_CHARS, Math.round(Number(maxChars) || RETRIEVAL_CHUNK_CHARS)))
  const capTotal = Math.max(600, Math.min(RETRIEVAL_MAX_TOTAL_CHARS, Math.round(Number(maxTotalChars == null ? modeCfg.maxTotalChars : maxTotalChars) || modeCfg.maxTotalChars)))
  const queryTokens = [...retrievalTokens(q).keys()]
  if (!q) {
    return {
      version: RETRIEVAL_VERSION, indexVersion: index.indexVersion, query: '', queries: [], queryTokens: [], mode: 'keyword', budgetMode: mode,
      candidates: [], included: [], omitted: [], groups: [],
      budget: { maxCandidates: capCand, maxIncluded: capInc, maxChars: capChar, maxTotalChars: capTotal, usedChars: 0, includedCount: 0, omittedCount: 0, budgetMode: mode },
      notFound: true, truncatedCount: 0, pinnedCount: 0, scope: scopeReceipt(sc, 0, scopeState),
      ...(attachList.length ? { attachments: attachList.length } : {}),
    }
  }
  // 本轮附加：作者显式选的选区 / 回答 / 卡片片段，排最前（不按范围过滤——是作者这一轮亲手递进来的）
  const attachSeen = new Set()
  for (const c of attChunks) attachSeen.add(c.chunkId)
  // 钉住参考：作者显式固定，排最前、优先占「采用」预算（条目已由 assistant-context 解析并裁到 ≤600 字）
  const pinChunks = []
  const pinSeen = new Set()
  for (const p of (Array.isArray(pins) ? pins : []).slice(0, 60)) {
    if (!p || !p.sourceType || !p.sourceId) continue
    // 范围生效时，范围外的钉住参考也不送入（只在本范围里找、只按本范围说）
    if (sc.applied && !sc.keys.has(`${p.sourceType}|${String(p.sourceId)}`)) continue
    const full = cleanText(p.excerpt).trim()
    if (!full) continue
    const text = full.slice(0, capChar)
    const chunkId = `pin_${sha256(`${p.sourceType}|${p.sourceId}|${p.locator || ''}|${text}`).slice(0, 20)}`
    if (pinSeen.has(chunkId)) continue
    pinSeen.add(chunkId)
    const pinNoise = !!(p.ocrNoise || (p.sourceType === 'annotation' && detectOcrNoise(full).noisy))
    pinChunks.push({
      chunkId, sourceType: p.sourceType, sourceId: String(p.sourceId), title: cleanLabel(p.title || p.sourceId, 400),
      locator: cleanLabel(p.locator || '开头', 300), text, hash: sha256(text), start: null, end: null,
      ...(pinNoise ? { ocrNoise: true } : {}),
      ...(p.truncated || full.length > text.length ? { truncated: true, sourceChars: Number(p.sourceChars) || full.length } : {}),
    })
  }
  const fixed = fixedChunksForObject(view, object)
    .filter(c => !pinSeen.has(c.chunkId) && !attachSeen.has(c.chunkId) && (!sc.applied || scopeAllowsChunk(scopeState, c)))
  // 范围里标为「必送」的来源：不依赖查询词，按选段 / 整篇分段固定送入（单条 ≤6000 字），排在钉住之后、检索命中之前
  const scopeRead = scopeReadChunks(view, sc, new Set([...attachSeen, ...pinSeen, ...fixed.map(c => c.chunkId)]), { state: scopeState })
  const skipIds = new Set([...attachSeen, ...pinSeen, ...fixed.map(c => c.chunkId), ...scopeRead.map(c => c.chunkId)])
  // 多查询：各自 BM25 取候选，按 chunkId 去重保留最高分；范围生效时范围外命中直接丢弃并计数（不再给范围外机会）
  const bestByChunk = new Map()
  const excludedChunkIds = new Set()
  const rankLimit = sc.applied ? Math.max(capCand * 6, 120) : capCand * 3
  for (const qq of qList) {
    for (const c of rankRetrievalChunks(view, qq, { limit: rankLimit })) {
      if (skipIds.has(c.chunkId)) continue
      if (sc.applied && !scopeAllowsChunk(scopeState, c)) { excludedChunkIds.add(c.chunkId); continue }
      const prev = bestByChunk.get(c.chunkId)
      if (!prev || c.score > prev.score) bestByChunk.set(c.chunkId, c)
    }
  }
  const sortRanked = (a, b) =>
    b.score - a.score
    || RETRIEVAL_SOURCE_ORDER.indexOf(a.sourceType) - RETRIEVAL_SOURCE_ORDER.indexOf(b.sourceType)
    || String(a.sourceId).localeCompare(String(b.sourceId))
    || (a.start - b.start)
    || a.chunkId.localeCompare(b.chunkId)
  const bm25List = [...bestByChunk.values()].sort(sortRanked)
  // 范围加权（不排除）：本轮对象本身与已钉住来源 ×1.2，范围外仍保留机会
  const scopeIds = new Set()
  if (object && object.targetId) scopeIds.add(String(object.targetId))
  if (object && Array.isArray(object.targetIds)) for (const x of object.targetIds) scopeIds.add(String(x))
  if (sc.applied) for (const item of sc.items) scopeIds.add(item.id)
  const pinKeys = new Set(pinChunks.map(c => `${c.sourceType}|${c.sourceId}`))
  const rankedRaw = bm25List.map(c => {
    const inScope = scopeIds.has(String(c.sourceId)) || pinKeys.has(`${c.sourceType}|${c.sourceId}`)
    return inScope ? { ...c, score: Math.round(c.score * RETRIEVAL_SCOPE_BOOST * 10000) / 10000 } : c
  })
  rankedRaw.sort(sortRanked)
  // 每来源（同类型同来源）最多 2 条候选：任一长笔记 / 章节都不挤掉其它来源
  const perSource = new Map()
  const perSourceCapHit = new Map()
  const ranked = []
  for (const c of rankedRaw) {
    const k = `${c.sourceType}|${c.sourceId}`
    const n = perSource.get(k) || 0
    // P2：全文笔记每来源最多 4 条（其余仍 2 条），总预算不变
    const maxPer = c.fulltext ? RETRIEVAL_MAX_PER_SOURCE_FULLTEXT : RETRIEVAL_MAX_PER_SOURCE
    if (n >= maxPer) { perSourceCapHit.set(k, maxPer); continue }
    perSource.set(k, n + 1)
    ranked.push(c)
  }
  const matchedKeys = new Set(bm25List.map(c => `${c.sourceType}|${String(c.sourceId)}`))
  const mergedRaw = [
    ...attChunks.map(c => ({ chunk: c, baseMode: 'fixed', origin: 'attach', score: null, perCap: ASSISTANT_ATTACHMENT_CHARS })),
    ...pinChunks.map(c => ({ chunk: c, baseMode: 'fixed', origin: 'pin', score: null })),
    ...scopeRead.map(c => ({ chunk: c, baseMode: 'fixed', origin: 'scope', score: null, perCap: RETRIEVAL_SCOPE_SEGMENT_CHARS })),
    ...fixed.map(c => ({ chunk: c, baseMode: 'fixed', origin: 'object', score: null })),
    ...ranked.map(c => ({ chunk: c, baseMode: 'retrieved', origin: 'retrieval', score: c.score })),
  ].slice(0, capCand)
  let usedChars = 0
  let includedCount = 0
  let rank = 0
  const candidates = []
  for (const item of mergedRaw) {
    const perCap = Math.max(capChar, Number(item.perCap) || 0)
    const c = candidateFromChunk(item.chunk, item.baseMode, ++rank, item.score, item.origin, perCap)
    if (c.chars > perCap) {
      c.excerpt = c.excerpt.slice(0, perCap)
      c.chars = c.excerpt.length
      c.excerptHash = sha256(c.excerpt)
      c.truncated = true
      c.sourceChars = Number(c.sourceChars) || String(item.chunk.text || '').length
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
  const scopeMisses = scopeMissesFor(sc, scopeState, candidates, { matchedKeys, perSourceCapHit, maxIncluded: capInc })
  const seenTypes = []
  for (const c of candidates) if (!seenTypes.includes(c.sourceType)) seenTypes.push(c.sourceType)
  const groups = RETRIEVAL_SOURCE_ORDER.filter(t => seenTypes.includes(t)).map(sourceType => ({
    sourceType, label: RETRIEVAL_SOURCE_LABELS[sourceType] || sourceType,
    candidateCount: candidates.filter(c => c.sourceType === sourceType).length,
    includedCount: included.filter(c => c.sourceType === sourceType).length,
    omittedCount: omitted.filter(c => c.sourceType === sourceType).length,
  }))
  const receipt = {
    version: RETRIEVAL_VERSION, indexVersion: index.indexVersion, query: q, queries: qList, queryTokens: queryTokens.slice(0, 40), mode: 'keyword', budgetMode: mode,
    candidates, included, omitted, groups,
    budget: { maxCandidates: capCand, maxIncluded: capInc, maxChars: capChar, maxTotalChars: capTotal, usedChars, includedCount, omittedCount: omitted.length, budgetMode: mode },
    ...(scopeMisses.length ? { scopeMisses } : {}),
    notFound: included.length === 0,
    truncatedCount: candidates.filter(c => c.truncated).length,
    pinnedCount: candidates.filter(c => c.origin === 'pin').length,
    ...(attachList.length ? { attachments: attachList.length } : {}),
    scope: scopeReceipt(sc, excludedChunkIds.size, scopeState),
  }
  return receipt
}

/**
 * 发送前预检（不调模型、不检索）：按真实预算档位模拟「本轮附加 + 必送」会送几段 / 多少字、会不会被省略，
 * 以及备查池有多大。与 buildRetrievalReceipt 共用同一套 scope / 预算函数，数字口径一致。
 */
export function previewRetrievalScope(index, { scope = null, attachments = null, budgetMode = 'qa', includeAnnotationBooks = false } = {}) {
  const sc = normalizeReceiptScope(scope)
  const view = includeAnnotationBooks ? index : { ...index, chunks: (Array.isArray(index && index.chunks) ? index.chunks : []).filter(c => c && !c.annotationBook) }
  const mode = Object.prototype.hasOwnProperty.call(RETRIEVAL_BUDGET_MODES, budgetMode) ? budgetMode : 'qa'
  const cfg = RETRIEVAL_BUDGET_MODES[mode]
  const capInc = cfg.maxIncluded
  const capTotal = cfg.maxTotalChars
  const scopeState = resolveScopeState(view, sc)
  const atts = normalizeAttachments(attachments)
  const taken = new Set(attachmentChunks(attachments).map(c => c.chunkId))
  const readChunks = scopeReadChunks(view, sc, taken, { state: scopeState })
  const byKey = new Map()
  for (const c of readChunks) {
    const k = String(c.scopeKey || '')
    if (!byKey.has(k)) byKey.set(k, [])
    byKey.get(k).push(c)
  }
  const items = []
  let poolChunks = 0
  let poolChars = 0
  let selectedChars = 0
  for (const item of sc.items) {
    const k = `${item.kind}|${item.id}`
    const entry = scopeState.byKey.get(k) || { chunks: [], loc: null, stale: false, staleReason: '', title: '' }
    const allowed = entry.chunks.filter(c => !entry.stale && (!entry.loc || scopeAllowsChunk(scopeState, c)))
    const isLoc = !!entry.loc
    let srcChars = 0
    for (const c of entry.chunks) srcChars += String(c.text || '').length
    let sel = srcChars
    if (entry.loc && Array.isArray(entry.loc.ranges) && entry.loc.ranges.length) sel = entry.loc.ranges.reduce((n, r) => n + (r.end - r.start), 0)
    else if (entry.loc && Array.isArray(entry.loc.msgs) && entry.loc.msgs.length) sel = allowed.reduce((n, c) => n + String(c.text || '').length, 0)
    const readList = byKey.get(k) || []
    const plannedChars = readList.reduce((n, c) => n + String(c.text || '').length, 0)
    const poolCount = allowed.length
    const poolLen = allowed.reduce((n, c) => n + String(c.text || '').length, 0)
    if (item.role === 'search') { poolChunks += poolCount; poolChars += poolLen }
    if (item.role === 'read') {
      selectedChars += Math.min(sel, plannedChars || sel)
      if (allowed.length) { poolChunks += 0; }
    }
    const firstChunk = entry.chunks[0] || null
    const ocrNoise = !!(firstChunk && firstChunk.ocrNoise)
    const duplicateRef = !!(firstChunk && firstChunk.duplicateRef)
    const color = (firstChunk && firstChunk.sourceColor) || ''
    items.push({
      kind: item.kind, id: item.id, role: item.role, title: entry.title || item.id,
      ...(ocrNoise ? { ocrNoise: true } : {}),
      ...(duplicateRef ? { duplicateRef: true } : {}),
      ...(color ? { sourceColor: color } : {}),
      ...(firstChunk && firstChunk.page != null ? { page: firstChunk.page } : {}),
      loc: isLoc, locLabel: (entry.loc && entry.loc.label) || '', stale: !!entry.stale, staleReason: entry.staleReason || '',
      sourceChars: srcChars, selectedChars: sel,
      plannedSegments: readList.length, plannedChars,
      truncated: item.role === 'read' && !entry.stale && plannedChars > 0 && plannedChars < sel,
      empty: !entry.stale && !entry.chunks.length,
      poolChunks: poolCount, poolChars: poolLen,
    })
  }
  // 预算模拟：固定顺序「仅这一轮 → 每轮都读 → 按问题查找」；按问题查找要等提问后才筛，不占当前预检字数
  let includedSegments = 0
  let includedChars = 0
  let omittedSegments = 0
  const simSegs = [
    ...atts.map(a => ({ kind: 'attach', chars: Math.min(a.chars, ASSISTANT_ATTACHMENT_CHARS) })),
    ...readChunks.map(c => ({ kind: 'read', chars: Math.min(String(c.text || '').length, RETRIEVAL_SCOPE_SEGMENT_CHARS) })),
  ]
  const occupancy = { attachSegments: 0, attachChars: 0, readSegments: 0, readChars: 0 }
  for (const seg of simSegs) {
    if (includedSegments < capInc && includedChars + seg.chars <= capTotal) {
      includedSegments += 1
      includedChars += seg.chars
      if (seg.kind === 'attach') { occupancy.attachSegments += 1; occupancy.attachChars += seg.chars }
      else { occupancy.readSegments += 1; occupancy.readChars += seg.chars }
    } else omittedSegments += 1
  }
  const warnings = []
  for (const it of items) {
    if (it.stale) warnings.push(`《${it.title}》选段定位已失效（${it.staleReason}），本轮会被跳过；请在范围里重选`)
    else if (it.empty) warnings.push(`《${it.title}》没有可读内容（可能已被删除或尚未写正文），本轮不计入`)
    else if (it.truncated) warnings.push(`《${it.title}》${it.loc ? '所选范围' : '全文'}约 ${it.selectedChars} 字，单条「每轮都读」最多 ${RETRIEVAL_SCOPE_READ_CHARS} 字，只送前 ${it.plannedChars} 字`)
  }
  if (omittedSegments > 0) warnings.push(`当前预算最多送 ${capInc} 段 / ${capTotal} 字，超出 ${omittedSegments} 段会被省略；可把部分条目改为「按问题查找」`)
  if (atts.length && atts.some(a => String(a.excerpt || '').length >= ASSISTANT_ATTACHMENT_CHARS)) warnings.push(`单条「仅这一轮」最多 ${ASSISTANT_ATTACHMENT_CHARS} 字，超出部分不会送入`)
  const attItems = atts.map(a => ({ sourceType: a.sourceType, sourceId: a.sourceId, title: a.title, locator: a.locator, chars: Math.min(a.chars, ASSISTANT_ATTACHMENT_CHARS), truncated: a.chars > ASSISTANT_ATTACHMENT_CHARS }))
  return {
    applied: sc.applied, bounded: sc.bounded, budgetMode: mode,
    budget: { maxCandidates: cfg.maxCandidates, maxIncluded: capInc, maxChars: RETRIEVAL_CHUNK_CHARS, maxSegmentChars: RETRIEVAL_SCOPE_SEGMENT_CHARS, maxTotalChars: capTotal, maxReadPerItem: RETRIEVAL_SCOPE_READ_CHARS },
    items, attachments: attItems,
    searchPool: { items: sc.items.filter(i => i.role === 'search').length, chunks: poolChunks, chars: poolChars },
    totals: {
      readItems: sc.readItems.length, attachments: atts.length,
      plannedSegments: simSegs.length, plannedChars: simSegs.reduce((n, x) => n + x.chars, 0),
      includedSegments, includedChars, omittedSegments,
      ...occupancy,
      overBudget: omittedSegments > 0,
    },
    warnings,
  }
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
export function buildWorkspaceAssistantPrompt({ project, object, references, question, history = [], memories = [], projectMap = '', allowRead = false }) {
  const inc = (Array.isArray(references) ? references : []).filter(r => r && r.included === true && String(r.excerpt || '').trim()).slice(0, RETRIEVAL_MAX_INCLUDED_READ)
  const refs = inc.map((r, i) => {
    const kind = RETRIEVAL_SOURCE_LABELS[r.sourceType] || r.sourceType || '来源'
    return `[R${i + 1}] ${kind} · ${String(r.title || r.sourceId || '未命名来源').replace(/\s+/g, ' ')}${r.origin === 'pin' ? '（钉住）' : r.origin === 'scope' ? '（每轮都读）' : r.origin === 'attach' ? '（仅这一轮）' : r.origin === 'read' ? '（延伸阅读）' : ''}${r.ocrNoise ? '（来源为 OCR 文本，可能有识别错误）' : ''}${r.truncated ? `（共 ${Number(r.sourceChars) || '?'} 字，仅送前 ${r.chars || String(r.excerpt || '').length} 字）` : ''}\n位置：${String(r.locator || '未记录').replace(/\s+/g, ' ')}（${r.chars || String(r.excerpt || '').length} 字，按预算仅为片段）\n${String(r.excerpt || '')}`
  }).join('\n\n') || '（本次没有检索到可用的项目参考。不要使用未提供的材料补齐事实。）'
  const hist = (Array.isArray(history) ? history : []).filter(m => m && (m.role === 'user' || m.role === 'assistant') && String(m.content || '').trim()).slice(-8)
    .map(m => `${m.role === 'user' ? '作者' : '助手'}：${String(m.content).replace(/\s+/g, ' ').slice(0, 500)}`).join('\n') || '（无）'
  const mems = (Array.isArray(memories) ? memories : []).filter(m => m && String(m.text || '').trim()).slice(0, 30)
    .map((m, i) => `[M${i + 1}] ${ASSISTANT_MEMORY_LABELS[m.kind] || '项目约定'}：${String(m.text).replace(/\s+/g, ' ').slice(0, 1000)}（来源：${String(m.source && m.source.label || '作者确认').slice(0, 120)}）`).join('\n') || '（无）'
  const projectName = project && (project.title || project.name) ? (project.title || project.name) : '未命名项目'
  const mapBlock = String(projectMap || '').trim()
  const mapRule = `- 「项目地图」只是目录（章节结构 / 素材概况 / 可读取清单），不是证据：不能凭目录或常识编造 [R#]；要引用必须来自「本次实际参考」。`
  const readRule = allowRead
    ? mapRule + `
- 当项目地图或本轮参考显示材料不足、而你需要读某份材料才能回答时，不要猜测，也不要用未读到的内容作答；在回答末尾输出一个 wd-need 代码块申请读取（最多 3 项，只能从项目地图「可读取（kind:id）」清单里选 kind 与 id，可用 kind 为 chapter / plan / note / annotation / ref；locator 可写章节或段落位置）：
\`\`\`wd-need
{"read":[{"kind":"chapter","id":"c12"},{"kind":"ref","id":"K12","locator":"摘要"}],"question":"为什么需要读"}
\`\`\`
系统会把申请交给作者阅读；在拿到读取结果之前，不要假装已经读过。`
    : mapRule
  const system = `${mapBlock ? mapBlock + '\n\n' : ''}你是写作台里的项目级学术写作助手。只能依据下面「本次实际参考」里的项目材料回答，不能用记忆、猜测或未提供的材料冒充项目证据。${readRule}
- 关键判断在该句末尾附上对应的 [R1]、[R2] 标记；标记必须来自上面列出的编号（R1 到 R${inc.length}），不能编造，也不能写超出这个范围的编号。
- 每条参考是检索采用的片段，不是全文；材料不足或没有覆盖时就直说，不要假装读完了全部。
- 标有「来源为 OCR 文本」的片段可能有识别错误：只引用语义连贯的部分，遇到明显乱码不要当成作者原话或观点复述，并在用到该片段时提醒作者核对原文。
- 回答按三段组织，小标题原样使用「**依据素材**」「**我的建议**」「**素材没提到**」：
  - 依据素材：只写「本次实际参考」里明确写到的内容，关键句带 [R#]；
  - 我的建议：基于素材的推断、写法或判断，不伪装成来源，不编 [R#]；
  - 素材没提到：作者的问题里哪些点参考没有覆盖（没有就写「无」），不要用常识补齐。
- 回答直接、可执行：先给判断，再给理由或改法。不要写空泛鼓励，不要假装已改文件。
- 不要输出 wd-revise 代码块或 JSON 工具指令；这里只回答作者的问题。
- 讨论外部事实时明确区分「本次参考里有」与「没有查到」。
- 「作者已确认的项目约定」是作者要求、不是证据；要遵守并在相关判断中考虑它，但不要为它编 [R#] 引用。若约定与本轮明确要求冲突，以本轮要求为准并说明。`
  const prompt = `【项目】${projectName}
【本轮对象】${retrievalObjectLabel(object)}
【作者已确认的项目约定】（遵守；不是证据来源）
${mems}
【本次实际参考】（最多 ${RETRIEVAL_MAX_INCLUDED} 条；这是实际送入的全部项目摘录；引用编号只能是 R1–R${inc.length}）
${refs}
【此前对话】
${hist}
【作者的问题】
${String(question || '').trim()}
${writingLanguageContextLine(project, { conversational: true })}

请严格按「依据素材 / 我的建议 / 素材没提到」三段作答；依据素材里的每个重要判断都要有来源编号。`
  return { system, prompt, references: inc }
}
