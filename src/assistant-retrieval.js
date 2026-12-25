/**
 * R4：本地证据检索（关键词 / BM25）· v3（批次 6：素材做减法后）。
 *
 * 只从本项目的笔记、批注、文献题录 / 摘要与章节文字（正文 / 规划 / 大纲）建立确定性片段；
 * 无命中返回空，不退回最近条目。文献全文与资料片段已随全文层下线，不再进入索引。
 * 索引不落盘于项目数据；每次按当前内容哈希版本（indexVersion）比对——
 * 可用 src/retrieval-index.js 的持久缓存（<dataDir>/derived/index/，可再生产物，不进备份与 Git）避免重复分词。
 */
import { createHash } from 'node:crypto'
import { flattenOutline, numberingOf } from './outline.js'
import { notePreviewText } from './util.js'
import { creatorNames, refYear } from './citations.js'
import { planningPlainText } from './shared/rich-text.js'
import { ASSISTANT_MEMORY_LABELS } from './assistant-memory.js'
import { normalizeReceiptScope, scopeReceipt, scopeReadChunks } from './assistant-scope.js'

export const RETRIEVAL_VERSION = 'r7-scope-cite'
export const RETRIEVAL_MAX_CANDIDATES = 12
export const RETRIEVAL_MAX_INCLUDED = 6
export const RETRIEVAL_MAX_INCLUDED_READ = 12
export const RETRIEVAL_CHUNK_CHARS = 600
export const RETRIEVAL_TOTAL_CHARS = 8000
export const RETRIEVAL_OVERLAP_CHARS = 80
/** B2：每来源（同 sourceType + sourceId）最多 2 条候选，避免任一长来源把其它来源挤掉。 */
export const RETRIEVAL_MAX_PER_SOURCE = 2
/** 同一对象 / 钉住来源的候选分数加权（不排除范围外候选）。 */
export const RETRIEVAL_SCOPE_BOOST = 1.2

export const RETRIEVAL_SOURCE_ORDER = Object.freeze(['chapter', 'plan', 'outline', 'note', 'annotation', 'ref'])
export const RETRIEVAL_SOURCE_LABELS = Object.freeze({
  chapter: '章节正文', plan: '章节规划', outline: '大纲', note: '作者笔记',
  annotation: '批注', ref: '文献',
})

const STOP_WORDS = new Set(['the', 'and', 'for', 'with', 'from', 'that', 'this', 'into', 'are', 'was', 'were', 'not', 'but'])
const sha256 = text => createHash('sha256').update(String(text == null ? '' : text)).digest('hex')
export const cleanText = value => String(value == null ? '' : value).replace(/\r\n?/g, '\n').replace(/\u0000/g, '')
export const cleanLabel = (value, max = 400) => cleanText(value).replace(/\s+/g, ' ').trim().slice(0, max)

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

export function planPlainOf(node) {
  return planningPlainText(node, cleanText)
}

/**
 * 文献题录摘要文本（上下文「参考文献」与检索索引共用）。
 * collapse=true 时压缩空白（上下文引文的 display 口径）；titleMax / whereMax > 0 时按上限截断。
 */
export function refProfileOf(ref, { titleMax = 0, whereMax = 0, collapse = false } = {}) {
  const authors = creatorNames(ref).join(', ')
  const label = (value, max) => {
    const text = cleanText(value)
    const cleaned = collapse ? text.replace(/\s+/g, ' ').trim() : text.trim()
    return max > 0 ? cleaned.slice(0, max) : cleaned
  }
  const title = label(ref.title, titleMax) || '未命名文献'
  const year = refYear(ref)
  const where = label(ref.publicationTitle || ref.publisher || ref.university || '', whereMax)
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
 * 建立确定性索引：章节正文 / 规划 / 大纲、作者笔记、Zotero 批注、文献题录与摘要。
 * 旧的 files / fulltexts 形参即使被调用方传入也会被忽略。
 */
export function buildRetrievalIndex({ chapters = [], notes = [], refs = [] } = {}) {
  const chunks = []
  const seen = new Set()
  const stats = { chapter: 0, plan: 0, outline: 0, note: 0, annotation: 0, ref: 0, sources: 0 }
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
    const built = refProfileOf(ref)
    push('ref', id, built.title, built.text, ref.abstractNote ? '摘要 / 字符' : '题录 / 字符')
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

function candidateFromChunk(chunk, baseMode, rank, score, origin) {
  const fullText = String(chunk.text || '')
  const excerpt = fullText.slice(0, RETRIEVAL_CHUNK_CHARS)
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
  }
}

/**
 * 生成一次可核对的回执：钉住（固定，优先） + 对象固定片段 + 多查询 BM25 合并命中 → 预算裁剪。
 * 预算：qa（候选 12 / 采用 6 / 每条 600 / 总 8000）；read（候选 12 / 采用 12 / 每条 600 / 总 8000）。
 * 每条候选带 origin：pin / object / retrieval（延伸阅读回的参考由 API 标 read）。
 * 未采用的保留为 omitted / budget；未命中的低分文档不补位。
 */
export function buildRetrievalReceipt(index, {
  query = '', queries = null, object = null, pins = null, budgetMode = 'qa', scope = null,
  maxCandidates = RETRIEVAL_MAX_CANDIDATES, maxIncluded = null, maxChars = RETRIEVAL_CHUNK_CHARS,
  maxTotalChars = RETRIEVAL_TOTAL_CHARS,
} = {}) {
  const sc = normalizeReceiptScope(scope)
  const mode = budgetMode === 'read' ? 'read' : 'qa'
  const q = cleanText(query).trim().slice(0, 2000)
  const qList = []
  for (const raw of (Array.isArray(queries) && queries.length ? queries : [q])) {
    const t = cleanText(raw).trim().slice(0, 2000)
    if (t && !qList.includes(t)) qList.push(t)
    if (qList.length >= 3) break
  }
  const capCand = Math.max(1, Math.min(50, Math.round(Number(maxCandidates) || RETRIEVAL_MAX_CANDIDATES)))
  const defaultInc = mode === 'read' ? RETRIEVAL_MAX_INCLUDED_READ : RETRIEVAL_MAX_INCLUDED
  const capInc = Math.max(1, Math.min(capCand, Math.round(Number(maxIncluded == null ? defaultInc : maxIncluded) || defaultInc)))
  const capChar = Math.max(100, Math.min(RETRIEVAL_CHUNK_CHARS, Math.round(Number(maxChars) || RETRIEVAL_CHUNK_CHARS)))
  const capTotal = Math.max(600, Math.min(RETRIEVAL_TOTAL_CHARS, Math.round(Number(maxTotalChars) || RETRIEVAL_TOTAL_CHARS)))
  const queryTokens = [...retrievalTokens(q).keys()]
  if (!q) {
    return {
      version: RETRIEVAL_VERSION, indexVersion: index.indexVersion, query: '', queries: [], queryTokens: [], mode: 'keyword', budgetMode: mode,
      candidates: [], included: [], omitted: [], groups: [],
      budget: { maxCandidates: capCand, maxIncluded: capInc, maxChars: capChar, maxTotalChars: capTotal, usedChars: 0, includedCount: 0, omittedCount: 0, budgetMode: mode },
      notFound: true, truncatedCount: 0, pinnedCount: 0, scope: scopeReceipt(sc, 0),
    }
  }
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
    pinChunks.push({
      chunkId, sourceType: p.sourceType, sourceId: String(p.sourceId), title: cleanLabel(p.title || p.sourceId, 400),
      locator: cleanLabel(p.locator || '开头', 300), text, hash: sha256(text), start: null, end: null,
      ...(p.truncated || full.length > text.length ? { truncated: true, sourceChars: Number(p.sourceChars) || full.length } : {}),
    })
  }
  const fixed = fixedChunksForObject(index, object)
    .filter(c => !pinSeen.has(c.chunkId) && (!sc.applied || sc.keys.has(`${c.sourceType}|${String(c.sourceId)}`)))
  // 范围里标为「精读」的来源：不依赖查询词，固定取前 N 段，排在钉住之后、检索命中之前
  const scopeRead = scopeReadChunks(index, sc, new Set([...pinSeen, ...fixed.map(c => c.chunkId)]))
  const skipIds = new Set([...pinSeen, ...fixed.map(c => c.chunkId), ...scopeRead.map(c => c.chunkId)])
  // 多查询：各自 BM25 取候选，按 chunkId 去重保留最高分；范围生效时范围外命中直接丢弃并计数（不再给范围外机会）
  const bestByChunk = new Map()
  const excludedChunkIds = new Set()
  const rankLimit = sc.applied ? Math.max(capCand * 6, 120) : capCand * 3
  for (const qq of qList) {
    for (const c of rankRetrievalChunks(index, qq, { limit: rankLimit })) {
      if (skipIds.has(c.chunkId)) continue
      if (sc.applied && !sc.keys.has(`${c.sourceType}|${String(c.sourceId)}`)) { excludedChunkIds.add(c.chunkId); continue }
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
  const ranked = []
  for (const c of rankedRaw) {
    const k = `${c.sourceType}|${c.sourceId}`
    const n = perSource.get(k) || 0
    if (n >= RETRIEVAL_MAX_PER_SOURCE) continue
    perSource.set(k, n + 1)
    ranked.push(c)
  }
  const mergedRaw = [
    ...pinChunks.map(c => ({ chunk: c, baseMode: 'fixed', origin: 'pin', score: null })),
    ...scopeRead.map(c => ({ chunk: c, baseMode: 'fixed', origin: 'scope', score: null })),
    ...fixed.map(c => ({ chunk: c, baseMode: 'fixed', origin: 'object', score: null })),
    ...ranked.map(c => ({ chunk: c, baseMode: 'retrieved', origin: 'retrieval', score: c.score })),
  ].slice(0, capCand)
  let usedChars = 0
  let includedCount = 0
  let rank = 0
  const candidates = []
  for (const item of mergedRaw) {
    const c = candidateFromChunk(item.chunk, item.baseMode, ++rank, item.score, item.origin)
    if (c.chars > capChar) {
      c.excerpt = c.excerpt.slice(0, capChar)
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
    notFound: included.length === 0,
    truncatedCount: candidates.filter(c => c.truncated).length,
    pinnedCount: candidates.filter(c => c.origin === 'pin').length,
    scope: scopeReceipt(sc, excludedChunkIds.size),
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
export function buildWorkspaceAssistantPrompt({ project, object, references, question, history = [], memories = [], projectMap = '', allowRead = false }) {
  const inc = (Array.isArray(references) ? references : []).filter(r => r && r.included === true && String(r.excerpt || '').trim()).slice(0, RETRIEVAL_MAX_INCLUDED_READ)
  const refs = inc.map((r, i) => {
    const kind = RETRIEVAL_SOURCE_LABELS[r.sourceType] || r.sourceType || '来源'
    return `[R${i + 1}] ${kind} · ${String(r.title || r.sourceId || '未命名来源').replace(/\s+/g, ' ')}${r.origin === 'pin' ? '（钉住）' : r.origin === 'scope' ? '（范围内精读）' : r.origin === 'read' ? '（延伸阅读）' : ''}${r.truncated ? `（共 ${Number(r.sourceChars) || '?'} 字，仅送前 ${r.chars || String(r.excerpt || '').length} 字）` : ''}\n位置：${String(r.locator || '未记录').replace(/\s+/g, ' ')}（${r.chars || String(r.excerpt || '').length} 字，按预算仅为片段）\n${String(r.excerpt || '')}`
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

请严格按「依据素材 / 我的建议 / 素材没提到」三段作答；依据素材里的每个重要判断都要有来源编号。`
  return { system, prompt, references: inc }
}
