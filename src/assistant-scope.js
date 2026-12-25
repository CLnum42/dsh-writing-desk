/**
 * P1：助手「范围」（scope）与引用核验的纯函数。
 *
 * 范围决定一轮检索与回答能看哪些材料：bounded 为真且有条目时，范围外的候选 / 钉住参考都不送入模型。
 * role = 'read'（精读）不依赖查询词固定送入前几段；role = 'search'（可检索）只参与关键词检索。
 * 引用核验：回答里的 [R#] 必须落在本轮 included 编号 1..N 内，否则交给调用方重写一次或标「未在来源中核实」。
 */
const RETRIEVAL_SCOPE_LIMIT = 60
const RETRIEVAL_SCOPE_READ_CHUNKS = 2
const RETRIEVAL_SOURCE_ORDER = Object.freeze(['chapter', 'plan', 'outline', 'note', 'annotation', 'ref', 'chat'])

/** 范围（scope）归一化：sourceType 与检索来源白名单一致；bounded 为 true 且有条目时生效。 */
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
      items.push({ kind, id, role: r.role === 'read' ? 'read' : 'search' })
    }
  }
  const applied = !!(raw && typeof raw === 'object' && raw.bounded !== false && items.length > 0)
  return { applied, items, keys: new Set(items.map(x => `${x.kind}|${x.id}`)), readItems: items.filter(x => x.role === 'read') }
}

/** 范围回执：本轮是否按范围检索、条目构成、被范围挡掉的候选块数。 */
export function scopeReceipt(sc, excluded) {
  const byType = {}
  let readCount = 0
  for (const item of sc.items) {
    byType[item.kind] = (byType[item.kind] || 0) + 1
    if (item.role === 'read') readCount += 1
  }
  return {
    applied: sc.applied, itemCount: sc.items.length, readCount,
    searchCount: sc.items.length - readCount, excluded: Math.max(0, Math.round(Number(excluded) || 0)), byType,
  }
}

/** 精读范围：每个 read 条目从索引里固定取前 N 段（按位置），跳过已取过的块。 */
export function scopeReadChunks(index, sc, taken) {
  const out = []
  if (!sc.applied || !sc.readItems.length) return out
  for (const item of sc.readItems) {
    const list = index.chunks
      .filter(c => c.sourceType === item.kind && String(c.sourceId) === item.id)
      .sort((a, b) => a.start - b.start || a.chunkId.localeCompare(b.chunkId))
      .slice(0, RETRIEVAL_SCOPE_READ_CHUNKS)
    for (const c of list) {
      if (taken.has(c.chunkId)) continue
      taken.add(c.chunkId)
      out.push(c)
    }
  }
  return out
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