/* 修订清单（P0-3）：项目级持久化的检查条目状态与稳定指纹。
 * 纯函数，服务端 / 客户端 / 测试共用：
 *   - 指纹 = 规则 id + 章节 id + 规范化引文，正文变化后不会误命中旧条目；
 *   - 只存 ignored / resolved 两种非默认状态，未处理不落盘；
 *   - 运行期把记录与当前检查结果合并，消失的记录会作为「原文已变，待复核」露出。 */

export const REVISION_SOURCE_LABELS = { academic: '规范检查', 'text-lint': '文字体检', citation: '引用检查' }
export const REVISION_SEVERITY_LABELS = { block: '阻塞', warn: '提醒', info: '提示' }
const REVISION_MAX_ITEMS = 5000

const REVISION_STATUSES = ['pending', 'ignored', 'resolved']
const REVISION_SOURCES = ['academic', 'text-lint', 'citation']
const REVISION_SEVERITIES = ['block', 'warn', 'info']
const FINGERPRINT_RE = /^rv[a-f0-9]{16}$/

function normalizeRevisionText(value) {
  return String(value == null ? '' : value).replace(/\s+/g, ' ').trim().toLowerCase()
}

/** 稳定指纹：FNV-1a 双 32 位（客户端 / 服务端均可计算，无 Node 依赖）。 */
export function revisionFingerprint(a, b, c) {
  const o = a && typeof a === 'object' ? a : { ruleId: a, chapterId: b, quote: c }
  const raw = `${String(o.ruleId || '')}|${String(o.chapterId || '')}|${normalizeRevisionText(o.quote)}`
  let h1 = 0x811c9dc5
  let h2 = 0x01000193
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i)
    h1 ^= code; h1 = Math.imul(h1, 0x01000193)
    h2 ^= code; h2 = Math.imul(h2, 0x9e3779b1)
  }
  return 'rv' + (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0')
}

export function isValidRevisionFingerprint(fp) {
  return typeof fp === 'string' && FINGERPRINT_RE.test(fp)
}

function clip(value, max) {
  const s = String(value == null ? '' : value).replace(/\s+/g, ' ').trim()
  return s.length > max ? s.slice(0, max) : s
}

function normalizeReviewRecord(record, fp, nowIso) {
  if (!record || typeof record !== 'object') return null
  const source = REVISION_SOURCES.includes(record.source) ? record.source : 'academic'
  const ruleId = clip(record.ruleId, 200)
  const chapterId = clip(record.chapterId, 120)
  const quote = clip(record.quote, 240)
  const fingerprint = isValidRevisionFingerprint(fp) ? fp : revisionFingerprint({ ruleId, chapterId, quote })
  if (!ruleId || !isValidRevisionFingerprint(fingerprint)) return null
  const status = record.status === 'resolved' ? 'resolved' : record.status === 'ignored' ? 'ignored' : ''
  if (!status) return null
  const severity = REVISION_SEVERITIES.includes(record.severity) ? record.severity : 'info'
  return {
    fingerprint,
    source,
    ruleId,
    chapterId,
    quote,
    title: clip(record.title, 300),
    detail: clip(record.detail, 500),
    chapterTitle: clip(record.chapterTitle, 200),
    category: clip(record.category, 60),
    categoryLabel: clip(record.categoryLabel, 60),
    severity,
    status,
    updatedAt: clip(record.updatedAt || nowIso || '', 40),
  }
}

export function normalizeReviewList(raw) {
  const src = raw && typeof raw === 'object' ? raw : {}
  const input = src.items && typeof src.items === 'object' && !Array.isArray(src.items) ? src.items : {}
  const items = {}
  const entries = Object.entries(input)
  // 超过上限时保留最近更新的记录
  if (entries.length > REVISION_MAX_ITEMS) {
    entries.sort((a, b) => String((b[1] && b[1].updatedAt) || '').localeCompare(String((a[1] && a[1].updatedAt) || '')))
  }
  for (const [fp, rec] of entries) {
    if (Object.keys(items).length >= REVISION_MAX_ITEMS) break
    if (!isValidRevisionFingerprint(fp)) continue
    const norm = normalizeReviewRecord(rec, fp)
    if (norm) items[fp] = norm
  }
  return { schema: 1, items }
}

export function reviewStatusOf(list, fingerprint) {
  if (!isValidRevisionFingerprint(fingerprint)) return 'pending'
  const items = list && list.items && typeof list.items === 'object' ? list.items : {}
  const rec = items[fingerprint]
  return rec && (rec.status === 'ignored' || rec.status === 'resolved') ? rec.status : 'pending'
}

/** 单条状态写入（pending = 移出持久化清单）；返回新对象，不改入参。 */
export function applyReviewRecord(list, fp, patch, nowIso) {
  const base = normalizeReviewList(list)
  if (!isValidRevisionFingerprint(fp)) return base
  const p = patch && typeof patch === 'object' ? patch : {}
  if (!REVISION_STATUSES.includes(p.status)) return base
  if (p.status === 'pending') {
    delete base.items[fp]
    return base
  }
  const prev = base.items[fp] || {}
  const next = normalizeReviewRecord({ ...prev, ...p, status: p.status, updatedAt: nowIso || p.updatedAt || prev.updatedAt || '' }, fp, nowIso)
  if (!next) return base
  base.items[fp] = next
  return normalizeReviewList(base)
}