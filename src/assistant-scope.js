/**
 * 助手「范围」（scope）、引用核验与「本轮附加」的纯函数。
 *
 * 范围决定一轮检索与回答能看哪些材料：bounded 为真且有条目时，范围外的候选 / 钉住参考都不送入模型。
 * role = 'read'（必送）不依赖查询词固定送入（按选段 locator 或整篇分段，单条 ≤6000 字）；
 * role = 'search'（备查）只在条目（及其选段）范围内参与关键词检索。
 * 选段 locator：{ label, ranges:[{start,end,head}], msgs:[[from,to]] }——ranges 是源文本字符区间，head 用于检测原文改动后的定位失效。
 * 引用核验：回答里的 [R#] 必须落在本轮 included 编号 1..N 内，否则交给调用方重写一次或标「未在来源中核实」。
 */
const RETRIEVAL_SCOPE_LIMIT = 60
/** 必送：单条最多送入 6000 字（约 10 个 600 字块；再按全局预算裁剪）。 */
export const RETRIEVAL_SCOPE_READ_CHARS = 6000
/** 必送 / 本轮附加的单段合并上限：选中一段话不再被 600 字一刀切。 */
export const RETRIEVAL_SCOPE_SEGMENT_CHARS = 2000
const RETRIEVAL_SCOPE_LOCATOR_RANGES_LIMIT = 24
export const ASSISTANT_ATTACHMENT_LIMIT = 6
export const ASSISTANT_ATTACHMENT_CHARS = 2000
const RETRIEVAL_SOURCE_ORDER = Object.freeze(['chapter', 'plan', 'outline', 'note', 'annotation', 'ref', 'chat'])

const trimStr = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n)
const normWs = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim()

/**
 * 选段定位器归一化：ranges 为字符区间（可多段），msgs 为历史对话消息序号区间（1 起始，[from,to]）。
 * 空 / 无效返回 null（视为整篇）。
 */
export function normalizeScopeLoc(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const label = trimStr(raw.label, 120)
  const ranges = []
  const seen = new Set()
  for (const r of (Array.isArray(raw.ranges) ? raw.ranges : []).slice(0, RETRIEVAL_SCOPE_LOCATOR_RANGES_LIMIT * 2)) {
    if (!r || typeof r !== 'object') continue
    const start = Math.floor(Number(r.start))
    const end = Math.floor(Number(r.end))
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start || end - start > 500000) continue
    const key = `${start}|${end}`
    if (seen.has(key)) continue
    seen.add(key)
    ranges.push({ start, end, head: trimStr(r.head, 80) })
    if (ranges.length >= RETRIEVAL_SCOPE_LOCATOR_RANGES_LIMIT) break
  }
  ranges.sort((a, b) => a.start - b.start || a.end - b.end)
  const msgs = []
  const seenM = new Set()
  for (const m of (Array.isArray(raw.msgs) ? raw.msgs : []).slice(0, RETRIEVAL_SCOPE_LOCATOR_RANGES_LIMIT * 2)) {
    if (!Array.isArray(m) || m.length < 2) continue
    let from = Math.floor(Number(m[0])); let to = Math.floor(Number(m[1]))
    if (!Number.isFinite(from) || !Number.isFinite(to)) continue
    if (from > to) { const t = from; from = to; to = t }
    if (from < 1 || to > 20000) continue
    const key = `${from}|${to}`
    if (seenM.has(key)) continue
    seenM.add(key)
    msgs.push([from, to])
    if (msgs.length >= RETRIEVAL_SCOPE_LOCATOR_RANGES_LIMIT) break
  }
  msgs.sort((a, b) => a[0] - b[0] || a[1] - b[1])
  if (!ranges.length && !msgs.length) return null
  return { label, ranges, msgs }
}

/** 范围（scope）归一化：sourceType 与检索来源白名单一致；bounded 为 true 且有条目时生效；保留选段 locator。 */
export function normalizeReceiptScope(raw) {
  const items = []
  const seen = new Set()
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    for (const r of (Array.isArray(raw.items) ? raw.items : []).slice(0, RETRIEVAL_SCOPE_LIMIT)) {
      if (!r || typeof r !== 'object') continue
      const kind = String(r.kind || r.sourceType || '')
      const id = String(r.id || r.sourceId || '').trim()
      if (!RETRIEVAL_SOURCE_ORDER.includes(kind) || !id) continue
      const key = `${kind}|${id}`
      if (seen.has(key)) continue
      seen.add(key)
      const loc = normalizeScopeLoc(r.loc || r.locators || null)
      items.push({ kind, id, role: r.role === 'read' ? 'read' : 'search', ...(loc ? { loc } : {}) })
    }
  }
  const applied = !!(raw && typeof raw === 'object' && raw.bounded !== false && items.length > 0)
  return {
    applied, items, keys: new Set(items.map(x => `${x.kind}|${x.id}`)),
    readItems: items.filter(x => x.role === 'read'),
  }
}

/** 本轮附加归一化：作者显式选的选区 / 回答 / 卡片片段，只影响这一轮；按 sourceType|sourceId|excerpt 去重。 */
export function normalizeAttachments(raw) {
  const out = []
  const seen = new Set()
  for (const r of (Array.isArray(raw) ? raw : []).slice(0, ASSISTANT_ATTACHMENT_LIMIT * 2)) {
    if (!r || typeof r !== 'object') continue
    const sourceType = String(r.sourceType || r.kind || '')
    if (!['chapter', 'plan', 'note', 'annotation', 'ref', 'chat', 'outline'].includes(sourceType)) continue
    const sourceId = trimStr(r.sourceId || r.id, 200)
    const excerpt = String(r.excerpt || '').replace(/[ \t]+\n/g, '\n').trim().slice(0, ASSISTANT_ATTACHMENT_CHARS)
    if (!excerpt) continue
    const key = `${sourceType}|${sourceId}|${excerpt.slice(0, 60)}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({
      sourceType, sourceId,
      title: trimStr(r.title, 300) || (sourceType === 'chat' ? '对话片段' : '选中片段'),
      locator: trimStr(r.locator, 160) || '仅这一轮',
      excerpt,
      chars: excerpt.length,
    })
    if (out.length >= ASSISTANT_ATTACHMENT_LIMIT) break
  }
  return out
}

/** 范围回执：本轮是否按范围检索、条目构成、被范围挡掉的候选块数、定位失效条目。 */
export function scopeReceipt(sc, excluded, state = null) {
  const byType = {}
  let readCount = 0
  for (const item of sc.items) {
    byType[item.kind] = (byType[item.kind] || 0) + 1
    if (item.role === 'read') readCount += 1
  }
  const stale = state && Array.isArray(state.stale) ? state.stale.slice(0, 20) : []
  return {
    applied: sc.applied, itemCount: sc.items.length, readCount,
    searchCount: sc.items.length - readCount, excluded: Math.max(0, Math.round(Number(excluded) || 0)), byType,
    staleCount: stale.length, ...(stale.length ? { stale } : {}),
  }
}

function chunksOfSource(index, kind, id) {
  return index.chunks
    .filter(c => c.sourceType === kind && String(c.sourceId) === id)
    .sort((a, b) => (a.start == null ? 0 : a.start) - (b.start == null ? 0 : b.start) || String(a.chunkId).localeCompare(String(b.chunkId)))
}

/** 选段是否与某块重叠（普通来源按字符区间；对话按 locator 里的「第 N 条」）。 */
function locatorHitsChunk(loc, chunk) {
  if (!loc || !chunk) return true
  if (Array.isArray(loc.msgs) && loc.msgs.length) {
    const m = String(chunk.locator || '').match(/第\s*(\d+)\s*条/)
    if (!m) return false
    const idx = Number(m[1])
    return loc.msgs.some(([from, to]) => idx >= from && idx <= to)
  }
  if (!Array.isArray(loc.ranges) || !loc.ranges.length) return true
  if (chunk.start == null || chunk.end == null) return false
  return loc.ranges.some(r => r.start < chunk.end && r.end > chunk.start)
}

/** 选段定位校验：原文改动 / 条目被删后，ranges 头部对不上或区间落空 → stale（不静默扩成整篇）。 */
function locatorStale(chunks, loc, kind) {
  if (!loc) return ''
  if (Array.isArray(loc.msgs) && loc.msgs.length) {
    const idxs = new Set()
    for (const c of chunks) {
      const m = String(c.locator || '').match(/第\s*(\d+)\s*条/)
      if (m) idxs.add(Number(m[1]))
    }
    if (!chunks.length || !loc.msgs.some(([from, to]) => [...idxs].some(n => n >= from && n <= to))) return '对话消息已不存在'
    return ''
  }
  const ranges = Array.isArray(loc.ranges) ? loc.ranges : []
  if (!ranges.length) return ''
  for (const r of ranges) {
    const host = chunks.find(c => c.start != null && c.end != null && c.start <= r.start && r.start < c.end)
    if (!host) return '原文改动后定位落空'
    if (r.head) {
      const at = r.start - host.start
      const got = normWs(String(host.text || '').slice(at, at + r.head.length + 16))
      const want = normWs(r.head)
      if (want && !got.startsWith(want.slice(0, Math.min(want.length, 24)))) return '原文已改动'
    }
  }
  return ''
}

/** 解析范围内的条目：每个条目缓存来源块、locator、是否失效。返回 { byKey, stale }。 */
export function resolveScopeState(index, sc) {
  const byKey = new Map()
  const stale = []
  if (!sc || !Array.isArray(sc.items)) return { byKey, stale }
  for (const item of sc.items) {
    const key = `${item.kind}|${item.id}`
    const chunks = chunksOfSource(index || { chunks: [] }, item.kind, item.id)
    const loc = item.loc || null
    const reason = loc ? locatorStale(chunks, loc, item.kind) : ''
    const title = (chunks[0] && chunks[0].title) || ''
    const entry = { item, loc, chunks, stale: !!reason, staleReason: reason, title, key }
    byKey.set(key, entry)
    if (reason) stale.push({ kind: item.kind, id: item.id, title: title || item.id, label: (loc && loc.label) || '', reason })
  }
  return { byKey, stale }
}

/** 范围生效时某块是否允许进入检索 / 必送：范围外不允许；选段条目只允许与选段重叠的块；失效条目一律不允许。 */
export function scopeAllowsChunk(state, chunk) {
  if (!state || !chunk) return false
  const entry = state.byKey.get(`${chunk.sourceType}|${String(chunk.sourceId)}`)
  if (!entry || entry.stale) return false
  if (!entry.loc) return true
  return locatorHitsChunk(entry.loc, chunk)
}

function virtualChunk(base, text, start, end, locator, idSuffix) {
  return {
    ...base,
    chunkId: `${base.chunkId}#${idSuffix}`,
    text,
    hash: '',
    start: start == null ? null : start,
    end: end == null ? null : end,
    ...(locator ? { locator } : {}),
  }
}

/** 把一段块文本按 locator 裁成所选内容（去重叠、合并成 ≤2000 字的段）。 */
function sliceSourceByLoc(chunks, loc, label) {
  const out = []
  const maxSeg = RETRIEVAL_SCOPE_SEGMENT_CHARS
  const ranges = Array.isArray(loc.ranges) ? loc.ranges : []
  for (const r of ranges) {
    let buf = ''
    let segStart = null
    let segEnd = null
    const flush = () => {
      if (!buf.trim()) { buf = ''; segStart = null; segEnd = null; return }
      out.push({ base: chunks[0], text: buf, start: segStart, end: segEnd, locator: label || '选段' })
      buf = ''; segStart = null; segEnd = null
    }
    for (const c of chunks) {
      if (c.start == null || c.end == null || c.end <= r.start || c.start >= r.end) continue
      const from = Math.max(c.start, r.start)
      const to = Math.min(c.end, r.end)
      if (!buf && from < r.start) { /* keep exact start */ }
      const text = String(c.text || '').slice(from - c.start, to - c.start)
      if (!text) continue
      if (buf && buf.length + text.length > maxSeg) flush()
      if (segStart == null) segStart = from
      segEnd = to
      buf += text
      if (buf.length >= maxSeg) flush()
    }
    flush()
  }
  return out
}

/** 把无选段的来源块按顺序合并成 ≤2000 字的段（去重叠），单条最多 6000 字。 */
function mergeSourceChunks(chunks, label) {
  const out = []
  const maxSeg = RETRIEVAL_SCOPE_SEGMENT_CHARS
  let buf = ''
  let segStart = null
  let segEnd = null
  let base = null
  const flush = () => {
    if (!buf.trim() || !base) { buf = ''; segStart = null; segEnd = null; base = null; return }
    out.push({ base, text: buf, start: segStart, end: segEnd, locator: label || base.locator })
    buf = ''; segStart = null; segEnd = null; base = null
  }
  for (const c of chunks) {
    if (!base) base = c
    let text = String(c.text || '')
    let start = c.start
    if (buf && segEnd != null && c.start != null && c.start < segEnd) {
      const drop = Math.min(text.length, segEnd - c.start)
      text = text.slice(drop)
      start = c.start + drop
    }
    if (!text) continue
    if (buf && buf.length + text.length > maxSeg) flush()
    if (!base) base = c
    if (segStart == null) segStart = start
    segEnd = c.end != null ? c.end : (start != null ? start + text.length : segEnd)
    buf += text
    if (buf.length >= maxSeg) flush()
  }
  flush()
  return out
}

/**
 * 必送范围：对每个 read 条目按 locator（或整篇）分段送入，单条 ≤ RETRIEVAL_SCOPE_READ_CHARS 字。
 * 跳过失效条目；跳过已取过的块（taken）。返回虚拟块（chunkId 带 #scope 后缀，不污染索引）。
 */
export function scopeReadChunks(index, sc, taken, { state = null } = {}) {
  const out = []
  if (!sc.applied || !sc.readItems.length) return out
  const resolved = state || resolveScopeState(index, sc)
  for (const item of sc.readItems) {
    const entry = resolved.byKey.get(`${item.kind}|${item.id}`)
    if (!entry || entry.stale) continue
    let segs = []
    if (entry.loc) {
      if (Array.isArray(entry.loc.msgs) && entry.loc.msgs.length) {
        const picked = entry.chunks.filter(c => locatorHitsChunk(entry.loc, c))
        segs = picked.map((c, i) => ({ base: c, text: String(c.text || ''), start: c.start, end: c.end, locator: entry.loc.label || c.locator, idx: i }))
      } else {
        segs = sliceSourceByLoc(entry.chunks, entry.loc, entry.loc.label).map((s, i) => ({ ...s, idx: i }))
      }
    } else {
      segs = mergeSourceChunks(entry.chunks, '').map((s, i) => ({ ...s, idx: i }))
    }
    let used = 0
    for (const seg of segs) {
      if (used >= RETRIEVAL_SCOPE_READ_CHARS) break
      let text = String(seg.text || '')
      if (!text.trim()) continue
      const remain = RETRIEVAL_SCOPE_READ_CHARS - used
      if (text.length > remain) text = text.slice(0, remain)
      const vc = virtualChunk(seg.base, text, seg.start, seg.end, seg.locator, `scope${seg.idx == null ? out.length : seg.idx}`)
      vc.scopeKey = `${item.kind}|${item.id}`
      // 同一来源多条必送条目时 chunkId 可能撞：补序号
      if (taken.has(vc.chunkId)) vc.chunkId = `${vc.chunkId}_${out.length}`
      if (taken.has(vc.chunkId)) continue
      taken.add(vc.chunkId)
      out.push(vc)
      used += text.length
    }
  }
  return out
}

/** 本轮附加 → 虚拟块（固定送入，不计入范围；超出 2000 字截断由调用方标注）。 */
export function attachmentChunks(attachments) {
  const list = normalizeAttachments(attachments)
  return list.map((a, i) => ({
    chunkId: `attach_${i}_${a.sourceType}_${String(a.sourceId).slice(0, 24)}`,
    sourceType: a.sourceType, sourceId: a.sourceId, title: a.title,
    locator: a.locator, text: a.excerpt, hash: '', start: null, end: null,
  }))
}

/** 回答里的 [R#] 编号是否都在本轮来源编号（1..validCount）内；返回越界编号（去重）。 */
export function findInvalidCitations(raw, validCount) {
  const cap = Math.max(0, Math.floor(Number(validCount) || 0))
  const bad = []
  for (const m of String(raw == null ? '' : raw).matchAll(/\[R(\d+)\]/g)) {
    const n = Number(m[1])
    if (!Number.isInteger(n) || n < 1 || n > cap) bad.push(`R${m[1]}`)
  }
  return [...new Set(bad)].slice(0, 20)
}
/** 范围条目未送入原因：给回执用的一句话诊断，并标明是否值得提示「改为每轮都读」。 */
export function scopeMissesFor(sc, state, candidates, { matchedKeys = null, perSourceCapHit = null, maxIncluded = 6 } = {}) {
  const out = []
  if (!sc || !Array.isArray(sc.items) || !Array.isArray(candidates)) return out
  for (const item of sc.items) {
    const skey = `${item.kind}|${String(item.id)}`
    if (candidates.some(c => c.included && c.sourceType === item.kind && String(c.sourceId) === String(item.id))) continue
    const entry = state && state.byKey ? state.byKey.get(skey) : null
    let reason = ''
    if (!entry || entry.stale) reason = '选段定位失效'
    else if (!entry.chunks || !entry.chunks.length) reason = '没有可读内容'
    else {
      const srcCands = candidates.filter(c => c.sourceType === item.kind && String(c.sourceId) === String(item.id))
      if (srcCands.length || item.role === 'read') reason = `命中但超出 ${maxIncluded} 段上限`
      else if (perSourceCapHit && perSourceCapHit.has(skey)) reason = `每来源已取满 ${perSourceCapHit.get(skey)} 段`
      else if (matchedKeys && matchedKeys.has(skey)) reason = `命中但超出 ${maxIncluded} 段上限`
      else reason = '关键词未命中'
    }
    out.push({
      kind: item.kind, id: String(item.id), title: (entry && entry.title) || item.id, role: item.role, reason,
      ...(item.loc ? { locKey: item.loc.label || '选段' } : {}),
    })
  }
  return out
}
