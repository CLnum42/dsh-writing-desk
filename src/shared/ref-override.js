/* 本地文献元数据修正（P2）：服务端校验 / 归一化与客户端表单展示共用，避免两边规则漂移。 */

export const REF_OVERRIDE_FIELD_LABELS = {
  title: '题名',
  creators: '作者',
  itemType: '类型',
  date: '年份',
  publication: '来源',
  publicationTitle: '期刊',
  publisher: '出版社',
  place: '出版地',
  volume: '卷',
  issue: '期',
  pages: '页码',
  DOI: 'DOI',
  url: '链接',
  shortTitle: '短题名',
  language: '语言',
  tags: '标签',
  abstractNote: '摘要',
  citationKey: '引用键',
}

export const REF_OVERRIDE_FIELD_ORDER = Object.keys(REF_OVERRIDE_FIELD_LABELS)

/** Common Zotero creatorType values for per-author editing in the override modal. */
export const REF_CREATOR_TYPE_OPTIONS = [
  { value: 'author', label: '作者' },
  { value: 'editor', label: '编者' },
  { value: 'translator', label: '译者' },
  { value: 'contributor', label: '贡献者' },
  { value: 'seriesEditor', label: '丛书编者' },
  { value: 'bookAuthor', label: '书作者' },
  { value: 'reviewedAuthor', label: '被评作者' },
  { value: 'compiler', label: '编纂者' },
  { value: 'director', label: '导演' },
  { value: 'interviewer', label: '访谈者' },
  { value: 'recipient', label: '收件人' },
  { value: 'performer', label: '表演者' },
]

export function refCreatorTypeLabel(type) {
  const hit = REF_CREATOR_TYPE_OPTIONS.find(x => x.value === String(type || ''))
  return hit ? hit.label : String(type || 'author')
}

/** Display form for reference details: default authors stay bare; other roles get a short label. */
export function refCreatorDisplayLine(c) {
  if (!c || typeof c !== 'object') return ''
  const name = (c.lastName && c.firstName ? `${c.lastName} ${c.firstName}` : c.lastName || c.name || c.firstName || '').trim()
  if (!name) return ''
  const type = String(c.creatorType || 'author')
  return type === 'author' ? name : `${name}（${refCreatorTypeLabel(type)}）`
}

/** 单条 Zotero 作者对象 → 弹窗里的一行文本（外文「姓, 名」，中文单字段直接写姓名）。 */
export function overrideCreatorLine(c) {
  if (!c || typeof c !== 'object') return ''
  const last = String(c.lastName || '').trim()
  const first = String(c.firstName || '').trim()
  if (last && first) return `${last}, ${first}`
  return last || String(c.name || '').trim() || first
}

/** 某字段在表单里的展示文本（creators 每行一位；tags 用分号分隔；其余原样）。 */
export function overrideDisplayValue(field, value) {
  if (field === 'creators') {
    return (Array.isArray(value) ? value : []).map(overrideCreatorLine).filter(Boolean).join('\n')
  }
  if (field === 'tags') {
    return (Array.isArray(value) ? value : []).filter(t => typeof t === 'string' && t.trim()).map(t => t.trim()).join('；')
  }
  return value === null || value === undefined ? '' : String(value)
}

/** 归一化单条作者：只保留引用格式化需要的姓 / 名 / 类型，便于与 Zotero 原值比较。 */
function overrideCanonicalCreator(c) {
  if (!c || typeof c !== 'object') return null
  const name = String(c.name || '').trim()
  const lastRaw = String(c.lastName || '').trim()
  const first = String(c.firstName || '').trim()
  const last = lastRaw || (!first ? name : '')
  if (!last && !first) return null
  return { lastName: last, firstName: first, creatorType: String(c.creatorType || 'author').trim() || 'author' }
}

function overrideCanonicalCreators(list) {
  return (Array.isArray(list) ? list : []).map(overrideCanonicalCreator).filter(Boolean)
}

/** 文本（每行一位）或数组 → 规范化的 creators；保留原位作者的 creatorType（默认 author）。 */
export function parseOverrideCreators(raw, originalCreators) {
  if (Array.isArray(raw)) return overrideCanonicalCreators(raw).slice(0, 100)
  const lines = String(raw == null ? '' : raw).split(/\r?\n/).map(s => s.trim()).filter(Boolean)
  const orig = Array.isArray(originalCreators) ? originalCreators : []
  const out = []
  for (let i = 0; i < lines.length && out.length < 100; i++) {
    const line = lines[i]
    const m = line.match(/^([^,，]+?)\s*[,，]\s*(.+)$/)
    const lastName = m ? m[1].trim() : line
    const firstName = m ? m[2].trim() : ''
    if (!lastName && !firstName) continue
    const type = orig[i] && orig[i].creatorType ? String(orig[i].creatorType) : 'author'
    out.push({ lastName, firstName, creatorType: type || 'author' })
  }
  return out
}

/** 文本（分号 / 换行分隔）或数组 → 去空去重的标签数组；逗号保留在标签内部。 */
export function parseOverrideTags(raw) {
  const list = Array.isArray(raw) ? raw : String(raw == null ? '' : raw).split(/[;；\n]+/)
  const out = []
  const seen = new Set()
  for (const item of list) {
    const tag = String(item == null ? '' : item).trim()
    if (!tag || seen.has(tag)) continue
    seen.add(tag)
    out.push(tag)
    if (out.length >= 100) break
  }
  return out
}

/** 把接口传入值归一化为落盘值；不合法返回 undefined（由调用方报 400）。 */
export function normalizeRefOverrideValue(field, raw, originalRef) {
  if (field === 'creators') {
    if (Array.isArray(raw)) return overrideCanonicalCreators(raw).slice(0, 100)
    if (typeof raw === 'string') return parseOverrideCreators(raw, originalRef && originalRef.creators)
    return undefined
  }
  if (field === 'tags') {
    if (Array.isArray(raw) || typeof raw === 'string') return parseOverrideTags(raw)
    return undefined
  }
  if (field === 'itemType') {
    if (typeof raw !== 'string' && typeof raw !== 'number') return undefined
    const s = String(raw).trim()
    return /^[A-Za-z][A-Za-z0-9]{0,39}$/.test(s) ? s : undefined
  }
  if (raw && typeof raw === 'object') return undefined
  return String(raw == null ? '' : raw).trim()
}

/** 覆盖值是否与 Zotero 原值等价（等价就不必存覆盖，避免制造无意义的本地修正）。 */
export function sameRefOverrideValue(field, a, b) {
  if (field === 'creators') return JSON.stringify(overrideCanonicalCreators(a)) === JSON.stringify(overrideCanonicalCreators(b))
  if (field === 'tags') return JSON.stringify(parseOverrideTags(a)) === JSON.stringify(parseOverrideTags(b))
  return String(a == null ? '' : a).trim() === String(b == null ? '' : b).trim()
}
