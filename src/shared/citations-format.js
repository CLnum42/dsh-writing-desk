/* 引用的即时显示与文内引用格式化（客户端预览与纯函数测试共用，不依赖 Zotero 网络）。 */

function citationFlatChapters(list) {
  const out = []
  const walk = arr => {
    for (const n of Array.isArray(arr) ? arr : []) {
      if (!n) continue
      out.push(n)
      if (Array.isArray(n.children)) walk(n.children)
    }
  }
  walk(list)
  return out
}

/** 解析夹注原文：key 列表 + 可选的引用前/后文字与定位（| 分隔，encodeURIComponent 编码）。 */
export function citationMarkerParts(raw) {
  const text = String(raw == null ? '' : raw)
  const segs = text.split('|')
  const keys = String(segs[0] || '').split(/[,，;；\s]+/).map(s => s.trim()).filter(Boolean)
  let prefix = ''
  let suffix = ''
  let locator = ''
  if (segs.length >= 2) { try { prefix = decodeURIComponent(segs[1] || '') } catch { prefix = segs[1] || '' } }
  if (segs.length >= 3) { try { suffix = decodeURIComponent(segs[2] || '') } catch { suffix = segs[2] || '' } }
  if (segs.length >= 4) { try { locator = decodeURIComponent(segs[3] || '') } catch { locator = segs[3] || '' } }
  return { keys, prefix, suffix, locator }
}

export function buildCitationRaw(keys, prefix, suffix, locator) {
  const keyStr = (Array.isArray(keys) ? keys : citationKeysOf(keys)).join('; ')
  const p = String(prefix || '')
  const s = String(suffix || '')
  const l = String(locator || '')
  if (!p && !s && !l) return keyStr
  if (!l) return `${keyStr}|${encodeURIComponent(p)}|${encodeURIComponent(s)}`
  return `${keyStr}|${encodeURIComponent(p)}|${encodeURIComponent(s)}|${encodeURIComponent(l)}`
}

function citationKeysOf(raw) {
  return citationMarkerParts(raw).keys
}

/** 把章节 refKeys 里的旧混合键（"A,B" / "A;B" / "A|…"）展平成单个文献键，去重保序。 */
export function expandCitationKeys(list) {
  const out = []
  const seen = new Set()
  for (const raw of (Array.isArray(list) ? list : [])) {
    for (const key of citationKeysOf(raw)) {
      if (key && !seen.has(key)) { seen.add(key); out.push(key) }
    }
  }
  return out
}

/** 文内引用只显示姓：Zotero 正常条目取 lastName；若把全名错填进 lastName 且没有 firstName（如 "Marcia A. Winter"），取末尾词作姓。 */
function citationFamilyNames(ref) {
  const creators = Array.isArray(ref && ref.creators) ? ref.creators : []
  return creators.map(c => {
    if (!c) return ''
    const first = String(c.firstName || '').trim()
    let last = String(c.lastName || c.name || c.firstName || '').trim()
    if (last && !first && /\s/.test(last)) {
      const parts = last.split(/\s+/).filter(Boolean)
      if (parts.length >= 2) last = parts[parts.length - 1]
    }
    return last
  }).filter(Boolean)
}

/** APA / 作者—年份制文内短作者：1 人显示姓，2 人 A & B，3 人及以上 A et al.（中文项目写「等」）。 */
export function citationShortAuthor(ref, opts = {}) {
  const names = citationFamilyNames(ref)
  const en = opts.language === 'en'
  if (!names.length) return en ? 'Anon.' : '佚名'
  if (names.length === 1) return names[0]
  if (names.length === 2) return `${names[0]} & ${names[1]}`
  return `${names[0]} ${en || opts.styleKey === 'apa' ? 'et al.' : '等'}`
}

function citationYear(ref) {
  const m = String(ref && ref.date || '').match(/\d{4}/)
  return m ? m[0] : 'n.d.'
}

/** 按大纲顺序扫描正文中的 [[cite:...]]，生成 GB/T 顺序编码制编号表。 */
function buildCitationNumberMap(chapters) {
  const map = new Map()
  let n = 0
  for (const node of citationFlatChapters(chapters || [])) {
    const draft = String(node.draft || '')
    const re = /\[\[cite:([^\]]+)\]\]/g
    let m
    while ((m = re.exec(draft))) {
      for (const key of citationKeysOf(m[1])) {
        if (key && !map.has(key)) map.set(key, ++n)
      }
    }
  }
  return map
}

/** 页码范围 / 定位的显示写法：纯数字或数字区间按样式补 p./pp.（APA）或原样附在方括号后（GB/T）。 */
export function formatCitationLocator(locator, styleKey = 'apa') {
  const raw = String(locator == null ? '' : locator).trim()
  if (!raw) return ''
  const numeric = /^\d+(\s*[-–—~～至]\s*\d+)?(\s*[,，、]\s*\d+(\s*[-–—~～至]\s*\d+)?)*$/.test(raw)
  if (!numeric) return raw
  if (styleKey === 'apa') return /[-–—~～至,，、]/.test(raw) ? `pp. ${raw}` : `p. ${raw}`
  return raw
}

/** 把定位接到文内引用上：APA 放在括号内（, p. 12），GB/T 紧跟方括号（[1]12）。 */
function joinCitationLocator(core, locator, styleKey) {
  const loc = formatCitationLocator(locator, styleKey)
  if (!loc) return core
  if (styleKey === 'gb7714') return /^[\d]/.test(loc) ? `${core}${loc}` : `${core} ${loc}`
  return `${core}, ${loc}`
}

/** 把一组 key 按当前引用样式格式化为正文显示文本；缺失文献显式标出。 */
export function formatCitationPreview(rawKeys, opts = {}) {
  const styleKey = opts.styleKey === 'apa' ? 'apa' : 'gb7714'
  const parts = citationMarkerParts(rawKeys)
  const keys = parts.keys
  const prefix = opts.prefix !== undefined ? String(opts.prefix || '') : parts.prefix
  const suffix = opts.suffix !== undefined ? String(opts.suffix || '') : parts.suffix
  const locator = opts.locator !== undefined ? String(opts.locator || '') : parts.locator
  const refs = Array.isArray(opts.refs) ? opts.refs : []
  const byKey = new Map(refs.map(r => [r.key, r]))
  const numbers = opts.numbers instanceof Map ? opts.numbers : new Map()
  const valid = []
  const invalid = []
  for (const k of keys) {
    if (!byKey.has(k)) invalid.push(k)
    else if (!valid.includes(k)) valid.push(k)
  }
  let out = ''
  if (valid.length) {
    if (styleKey === 'gb7714') {
      const nums = valid.map(k => numbers.get(k) || 0).filter(n => n > 0).sort((a, b) => a - b)
      const core = nums.length ? `[${nums.join(',')}]` : '[?]'
      out = prefix + joinCitationLocator(core, locator, styleKey) + suffix
    } else {
      const core = valid.map(k => `${citationShortAuthor(byKey.get(k), { styleKey, language: opts.language })}, ${citationYear(byKey.get(k))}`).join('; ')
      // 作者—年份制：前缀 / 页码定位 / 后缀都写在圆括号内，和 Zotero Word 插件一致
      out = `(${prefix}${joinCitationLocator(core, locator, styleKey)}${suffix})`
    }
  }
  if (invalid.length) {
    const missing = opts.language === 'en' ? `[?missing reference:${invalid.join(',')}]` : `[?缺失文献:${invalid.join(',')}]`
    out += `${out && styleKey === 'apa' ? ' ' : ''}${missing}`
  }
  out = out || '[?]'
  return out
}

/** 注释中使用的完整文献条目（不是文内夹注），按当前引用样式输出作者、年份、题名、来源等。 */
export function formatFullReference(ref, opts = {}) {
  const en = opts.language === 'en'
  if (!ref) return en ? '(missing reference)' : '（缺失文献）'
  const styleKey = opts.styleKey === 'gb7714' ? 'gb7714' : 'apa'
  const creators = Array.isArray(ref.creators) ? ref.creators : []
  const names = creators.map(c => {
    const last = String(c && (c.lastName || c.name) || '').trim()
    const first = String(c && c.firstName || '').trim()
    if (last && first) return `${last}, ${first}`
    return last || first
  }).filter(Boolean)
  let authors = ''
  if (names.length === 1) authors = names[0]
  else if (names.length === 2) authors = `${names[0]}, & ${names[1]}`
  else if (names.length > 2) authors = `${names.slice(0, -1).join(', ')}, & ${names[names.length - 1]}`
  const year = citationYear(ref)
  const title = String(ref.title || (en ? '(untitled)' : '（无题名）')).trim()
  const source = String(ref.publication || ref.publicationTitle || ref.publisher || ref.university || ref.bookTitle || '').trim()
  const vol = String(ref.volume || '').trim()
  const issue = String(ref.issue || '').trim()
  const pages = String(ref.pages || '').trim()
  const doi = String(ref.DOI || ref.doi || '').trim()
  if (styleKey === 'gb7714') {
    let out = authors ? `${authors}. ` : ''
    out += title
    if (source) out += `. ${source}`
    out += `, ${year}`
    if (vol) out += `, ${vol}`
    if (issue) out += `(${issue})`
    if (pages) out += `: ${pages}`
    if (!out.endsWith('.')) out += '.'
    if (doi) out += ` DOI: ${doi}.`
    return out
  }
  let out = authors ? `${authors} ` : ''
  out += `(${year}). ${title}.`
  if (source) out += ` ${source}`
  if (vol) out += `, ${vol}`
  if (issue) out += `(${issue})`
  if (pages) out += `, ${pages}`
  if (!out.endsWith('.')) out += '.'
  if (doi) out += ` https://doi.org/${doi}`
  return out
}

/** 把注释里的 [[cite:...]] 替换为完整文献信息（可多篇，分号分隔）。 */
export function formatCommentCitationMarkers(text, opts = {}) {
  const refs = Array.isArray(opts.refs) ? opts.refs : []
  const byKey = new Map(refs.map(r => [r.key, r]))
  return String(text || '').replace(/\[\[cite:([^\]]+)\]\]/g, (all, raw) => {
    const parts = citationMarkerParts(raw)
    const keys = parts.keys
    const entries = []
    const missing = []
    for (const k of keys) {
      const ref = byKey.get(k)
      if (ref) entries.push(formatFullReference(ref, opts))
      else missing.push(k)
    }
    let out = entries.join('；')
    if (missing.length) out += (out ? '；' : '') + `[?缺失文献:${missing.join(',')}]`
    if (parts.locator) out += (styleKeyProbe(opts) === 'gb7714' ? ' ' : ', ') + formatCitationLocator(parts.locator, styleKeyProbe(opts))
    return (parts.prefix || '') + (out || '[?]') + (parts.suffix || '')
  })
}

function styleKeyProbe(opts) {
  return opts && opts.styleKey === 'gb7714' ? 'gb7714' : 'apa'
}

/** 把一段普通文本（如注释内容）里的 [[cite:...]] 替换为按引用样式渲染的文本。 */
export function formatCitationMarkersInText(text, opts = {}) {
  if (opts && opts.fullReference) return formatCommentCitationMarkers(text, opts)
  return String(text || '').replace(/\[\[cite:([^\]]+)\]\]/g, (all, raw) => formatCitationPreview(raw, opts))
}


/* ───────────────────────── 注释引用：结构化 doc、上下文解析（完整引 / 同上 / 短引） ───────────────────────── */

/** 注释里的引用对象格式化为一条文献引用；form 由文档上下文解析得到。 */
export function formatCommentCitationItem(ref, opts = {}) {
  const styleKey = opts.styleKey === 'gb7714' ? 'gb7714' : 'apa'
  const form = opts.form === 'ibid' || opts.form === 'short' ? opts.form : 'full'
  const loc = String(opts.locator || '').trim()
  const en = opts.language === 'en'
  if (!ref) return en ? '[?missing reference]' : '[?缺失文献]'
  if (form === 'ibid') {
    return styleKey === 'gb7714' ? `同上${loc ? '，' + loc : ''}` : `Ibid.${loc ? ', ' + loc : ''}`
  }
  if (form === 'short') {
    const author = citationShortAuthor(ref, { styleKey, language: opts.language })
    const rawTitle = String(ref.title || (en ? '(untitled)' : '（无题名）')).trim()
    const shortTitle = rawTitle.length > 36 ? rawTitle.slice(0, 36) + '…' : rawTitle
    if (styleKey === 'gb7714') return `${author}：《${shortTitle}》，前引${loc ? '，' + loc : ''}`
    return `${author}, ${shortTitle}${loc ? ', ' + loc : ''}`
  }
  const base = formatFullReference(ref, { styleKey, language: opts.language })
  return loc ? `${base} ${loc}` : base
}

/** 把旧版纯文本注释（可含 [[cite:KEY]]）转成结构化注释 doc。 */
export function commentDocFromLegacyBody(body) {
  const lines = String(body == null ? '' : body).split(/\r?\n/)
  const mkParagraph = line => {
    const content = []
    const re = /\[\[cite:([^\]]+)\]\]/g
    let last = 0
    let m
    while ((m = re.exec(line))) {
      if (m.index > last) content.push({ type: 'text', text: line.slice(last, m.index) })
      const parts = citationMarkerParts(m[1])
      if (parts.prefix) content.push({ type: 'text', text: parts.prefix })
      parts.keys.forEach((k, i) => {
        if (i) content.push({ type: 'text', text: '；' })
        content.push({ type: 'note_citation', attrs: { refKey: k, locator: parts.locator || '', override: '' } })
      })
      if (parts.suffix) content.push({ type: 'text', text: parts.suffix })
      last = m.index + m[0].length
    }
    if (last < line.length) content.push({ type: 'text', text: line.slice(last) })
    return content.length ? { type: 'paragraph', content } : { type: 'paragraph' }
  }
  const content = lines.map(mkParagraph)
  return { type: 'doc', content: content.length ? content : [{ type: 'paragraph' }] }
}

/** 规范化注释 doc（只保留 paragraph / text / hard_break / note_citation）。 */
export function normalizeCommentDoc(doc, fallbackBody) {
  if (!doc || doc.type !== 'doc' || !Array.isArray(doc.content)) return commentDocFromLegacyBody(fallbackBody || '')
  const paragraphs = []
  for (const block of doc.content) {
    if (!block || block.type !== 'paragraph') {
      if (block && block.type === 'text' && block.text) paragraphs.push({ type: 'paragraph', content: [{ type: 'text', text: String(block.text) }] })
      continue
    }
    const inline = []
    for (const node of Array.isArray(block.content) ? block.content : []) {
      if (!node || !node.type) continue
      if (node.type === 'text') {
        const t = String(node.text || '')
        if (t) inline.push({ type: 'text', text: t })
      } else if (node.type === 'hard_break') {
        inline.push({ type: 'hard_break' })
      } else if (node.type === 'note_citation') {
        const a = node.attrs || {}
        inline.push({ type: 'note_citation', attrs: { refKey: String(a.refKey || ''), locator: String(a.locator || ''), override: String(a.override || '') } })
      }
    }
    paragraphs.push(inline.length ? { type: 'paragraph', content: inline } : { type: 'paragraph' })
  }
  return { type: 'doc', content: paragraphs.length ? paragraphs : [{ type: 'paragraph' }] }
}

/** 取一条注释对应的结构化 doc（旧数据自动从 body 迁移）。 */
export function commentDocOf(comment) {
  return normalizeCommentDoc(comment && comment.doc, comment && comment.body)
}

/** 取注释 doc 中所有引用对象的 attrs（按出现顺序）。 */
export function collectCommentCitationAttrs(doc) {
  const out = []
  const walk = nodes => {
    for (const node of Array.isArray(nodes) ? nodes : []) {
      if (!node || typeof node !== 'object') continue
      if (node.type === 'note_citation') {
        const a = node.attrs || {}
        out.push({ refKey: String(a.refKey || ''), locator: String(a.locator || ''), override: String(a.override || '') })
      } else if (Array.isArray(node.content)) walk(node.content)
    }
  }
  walk(doc && doc.content)
  return out
}

/** 提取注释中引用的文献键（用于参考文献表扫描）。 */
export function commentCitationKeysOf(comment) {
  const keys = []
  const seen = new Set()
  const add = k => { const key = String(k || '').trim(); if (key && !seen.has(key)) { seen.add(key); keys.push(key) } }
  if (comment && comment.doc) collectCommentCitationAttrs(comment.doc).forEach(a => add(a.refKey))
  if (comment && comment.body) {
    const re = /\[\[cite:([^\]]+)\]\]/g
    let m
    while ((m = re.exec(String(comment.body)))) citationMarkerParts(m[1]).keys.forEach(add)
  }
  if (comment && Array.isArray(comment.refKeys)) comment.refKeys.forEach(add)
  return keys
}

/** 注释 doc 是否为空（没有文字，也没有引用对象）。 */
export function commentDocIsEmpty(input) {
  const doc = normalizeCommentDoc(input, '')
  let has = false
  const walk = nodes => {
    for (const node of Array.isArray(nodes) ? nodes : []) {
      if (has || !node) continue
      if (node.type === 'note_citation') { has = true; return }
      if (node.type === 'text' && String(node.text || '').trim()) { has = true; return }
      if (Array.isArray(node.content)) walk(node.content)
    }
  }
  walk(doc.content)
  return !has
}

/** 生成可存入 comment.body 的兼容纯文本缓存（引用对象仍以 [[cite:KEY]] 表示）。 */
export function commentDocMarkerText(input) {
  const doc = normalizeCommentDoc(input, '')
  return (doc.content || []).map(p => (Array.isArray(p.content) ? p.content : []).map(n => {
    if (n.type === 'text') return n.text || ''
    if (n.type === 'hard_break') return '\n'
    if (n.type === 'note_citation') return `[[cite:${(n.attrs && n.attrs.refKey) || ''}]]`
    return ''
  }).join('')).join('\n')
}

function renderCommentDocWithItems(doc, items) {
  let ci = 0
  return (doc.content || []).map(p => (Array.isArray(p.content) ? p.content : []).map(n => {
    if (n.type === 'text') return n.text || ''
    if (n.type === 'hard_break') return '\n'
    if (n.type === 'note_citation') {
      const it = items[ci++]
      return it ? it.text : '[?]'
    }
    return ''
  }).join('')).join('\n')
}

/**
 * 按全文注释顺序解析每条注释中的引用：
 *   full（首次） / ibid（紧邻上一注唯一文献且本注第一条引用） / short（此前出现过但非紧邻）。
 * 返回 Map<'chapterId:commentId', {doc, items:[{refKey,locator,form,text}], text}>
 */
export function resolveAllCommentCitations({ chapters, refs, styleKey, language } = {}) {
  const byKey = new Map((Array.isArray(refs) ? refs : []).map(r => [r && r.key, r]))
  const out = new Map()
  const seen = new Set()
  let prevNoteSingleKey = null
  for (const chapter of citationFlatChapters(chapters || [])) {
    if (!chapter) continue
    const list = Array.isArray(chapter.comments) ? chapter.comments : []
    const anchored = list.filter(c => c && Number(c.marker) > 0).sort((a, b) => (Number(a.marker) || 0) - (Number(b.marker) || 0))
    const orphans = list.filter(c => c && !(Number(c.marker) > 0))
    const ordered = anchored.map(c => ({ c, orphan: false })).concat(orphans.map(c => ({ c, orphan: true })))
    for (const { c: comment, orphan } of ordered) {
      const doc = commentDocOf(comment)
      const attrsList = collectCommentCitationAttrs(doc)
      const items = []
      const noteKeys = []
      attrsList.forEach((attrs, idx) => {
        const key = String(attrs.refKey || '').trim()
        const locator = String(attrs.locator || '').trim()
        const override = String(attrs.override || '')
        let form = 'full'
        const adjacentSame = !!(key && prevNoteSingleKey && prevNoteSingleKey === key && idx === 0)
        if (override === 'full') form = 'full'
        else if (override === 'short') form = 'short'
        else if (override === 'ibid') form = adjacentSame ? 'ibid' : (key && seen.has(key) ? 'short' : 'full')
        else if (adjacentSame) form = 'ibid'
        else if (key && seen.has(key)) form = 'short'
        const ref = key ? byKey.get(key) : null
        const text = !key ? (language === 'en' ? '[?empty citation]' : '[?空引用]') : (!ref ? (language === 'en' ? `[?missing reference:${key}]` : `[?缺失文献:${key}]`) : formatCommentCitationItem(ref, { form, locator, styleKey, language }))
        if (key) { seen.add(key); noteKeys.push(key) }
        items.push({ refKey: key, locator, override, form, text })
      })
      out.set(`${chapter.id}:${comment.id}`, { doc, items, text: renderCommentDocWithItems(doc, items) })
      if (!orphan) prevNoteSingleKey = noteKeys.length === 1 ? noteKeys[0] : null
    }
  }
  return out
}
