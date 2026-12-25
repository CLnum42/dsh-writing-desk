/**
 * 助手工作区「范围（scope）」与「上下文预设素材集（contextPresets）」的归一化。
 * 独立叶子模块：只依赖 assistant-scope（选段 locator 归一化）与 util；schema 再 re-export。
 */
import { normalizeScopeLoc } from './assistant-scope.js'
import { cleanId, trimText, cleanIso, idFor } from './assistant-workspace-util.js'

export const WORKSPACE_CONTEXT_PRESETS_LIMIT = 20
export const WORKSPACE_SCOPE_LIMIT = 60
export const WORKSPACE_SCOPE_READ_LIMIT = 12
const WORKSPACE_READABLE_KINDS = Object.freeze(['chapter', 'plan', 'note', 'annotation', 'ref', 'chat'])

/**
 * 会话级「范围」条目：存定位（kind / id）、读法（read=必送、search=备查）与可选选段 locator。
 * 同一来源只保留一条：带不同选段的重复项合并 locator（ranges / msgs 取并集）。
 */
function normalizeScopeItem(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const kind = String(raw.kind || raw.sourceType || '')
  if (!WORKSPACE_READABLE_KINDS.includes(kind)) return null
  const id = cleanId(raw.id ?? raw.sourceId, 200)
  if (!id) return null
  const role = raw.role === 'read' ? 'read' : 'search'
  const at = cleanIso(raw.at)
  const loc = normalizeScopeLoc(raw.loc || raw.locators || null)
  const out = { kind, id, role }
  if (loc) out.loc = loc
  if (at) out.at = at
  return out
}

function mergeLoc(a, b) {
  if (!a) return b
  if (!b) return a
  const rk = r => `${r.start}|${r.end}`
  const mk = m => `${m[0]}|${m[1]}`
  const rmap = new Map()
  for (const r of [...(a.ranges || []), ...(b.ranges || [])]) if (!rmap.has(rk(r))) rmap.set(rk(r), r)
  const mmap = new Map()
  for (const m of [...(a.msgs || []), ...(b.msgs || [])]) if (!mmap.has(mk(m))) mmap.set(mk(m), m)
  const labels = [...new Set(`${a.label || ''},${b.label || ''}`.split(/[,，、]/).map(x => x.trim()).filter(Boolean))]
  return normalizeScopeLoc({
    label: labels.join('、').slice(0, 120),
    ranges: [...rmap.values()].sort((x, y) => x.start - y.start || x.end - y.end),
    msgs: [...mmap.values()].sort((x, y) => x[0] - y[0] || x[1] - y[1]),
  })
}

/** 范围列表：按 kind|id 去重（必送优先；同源多选段合并 locator）；超过 60 项截断；必送最多 12 项，多出的降级为备查。 */
function normalizeScopeList(raw, { limit = WORKSPACE_SCOPE_LIMIT, readLimit = WORKSPACE_SCOPE_READ_LIMIT } = {}) {
  const byKey = new Map()
  for (const r of Array.isArray(raw) ? raw : []) {
    const item = normalizeScopeItem(r)
    if (!item) continue
    const key = `${item.kind}|${item.id}`
    const prev = byKey.get(key)
    if (prev) {
      if (item.role === 'read') prev.role = 'read'
      if (item.loc) prev.loc = mergeLoc(prev.loc || null, item.loc)
      continue
    }
    byKey.set(key, item)
    if (byKey.size >= limit) break
  }
  let readCount = 0
  const out = []
  for (const item of byKey.values()) {
    if (item.role === 'read') {
      if (readCount >= readLimit) item.role = 'search'
      else readCount++
    }
    out.push(item)
  }
  return out
}

/** 会话范围：{ v: 1, bounded, items }；空范围返回 null（表示不设范围、全项目可检索）。 */
export function normalizeScope(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const items = normalizeScopeList(raw.items)
  if (!items.length) return null
  return { v: 1, bounded: raw.bounded !== false, items }
}

/** 项目级「上下文预设」（素材集）：命名保存一组范围条目（含选段 locator），可一键应用到会话范围。 */
export function normalizeContextPresets(raw) {
  const out = []
  const seen = new Set()
  for (const r of Array.isArray(raw) ? raw : []) {
    if (!r || typeof r !== 'object' || Array.isArray(r)) continue
    const scope = normalizeScope(r.scope || r)
    if (!scope) continue
    const id = cleanId(r.id, 160) || idFor('cp')
    if (seen.has(id)) continue
    seen.add(id)
    const name = trimText(r.name, 60) || '未命名预设'
    const at = cleanIso(r.updatedAt || r.at)
    out.push({ id, name, ...(at ? { updatedAt: at } : {}), scope: { v: 1, bounded: scope.bounded, items: scope.items } })
    if (out.length >= WORKSPACE_CONTEXT_PRESETS_LIMIT) break
  }
  return out
}
