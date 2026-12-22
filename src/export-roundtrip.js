/**
 * 导出 → 外部修改 → 回导 的纯函数层（无磁盘 / 无 store 依赖）。
 *
 * 设计原则：
 * 1. 导出文件自带「导出清单」（项目 / 版本 / 章节 / 图题表题 / 草稿指纹），
 *    回导时据此判断来源、章节归属，以及「导出后本地是否又被修改过」（stale）。
 * 2. 回导不是简单用导入文本覆盖草稿，而是逐块对比：
 *    未修改的段落原样保留当前的富文本结构化节点（文献引用 citation、交叉引用 xref、
 *    笔记引用 note_ref、注释锚点 comment_ref、图题 figure 等），
 *    只有被修改 / 新增的段落才用导入的 Markdown 重新解析。
 * 3. 不删除任何本地章节；文件中找不到的章节、多余的章节只告警，不自动处理。
 */
import { createHash, randomBytes } from 'node:crypto'
import { flattenOutline, draftFingerprint } from './outline.js'
import { markdownToRichDoc, richDocToMarkdown, normalizeRichDoc, richDocWordCount, richSafeHref } from './shared/rich-text.js'
import { createAcademicContext, transformAcademicMarkdown } from './academic.js'
import { readZip } from './files.js'
import { ommlXmlToLatex, canonicalMathTex } from './assets/math-omml.bundle.mjs'
import { collectMathSnapshot, normalizeMathSnapshot, restoreOriginalMath } from './math-markdown.js'

export const EXPORT_META_SCHEMA = 'writing-desk-export@1'

const META_COMMENT_RE = /<!--\s*wd-export:v1:([A-Za-z0-9+/=]+)\s*-->/
const ANCHOR_RE = /^\s*<!--\s*wd-chapter:([\w-]+)\s*-->\s*$/
const FIGURE_MARK_RE = /^\s*\[\[figure:([^|\]\n]+)\|([^|\]\n]*)\|(.*?)(?:\|([^|\]\n]+))?\]\]\s*$/
const TABLECAP_MARK_RE = /^\s*\[\[tablecap:([^|\]\n]+)\|(.*?)\]\]\s*$/
const HEADING_RE = /^(#{1,6})\s+(.*?)\s*#*\s*$/

function newExportId() {
  return `exp_${Date.now().toString(36)}_${randomBytes(4).toString('hex')}`
}

function sha256(text) {
  return createHash('sha256').update(String(text || '')).digest('hex')
}

function normSpace(s) {
  return String(s || '').replace(/\s+/g, ' ').trim()
}

/* ───────────────────────── 图题 / 表题清单与规范化标记 ───────────────────────── */

export function parseFigureMarkers(md) {
  const out = []
  for (const line of String(md || '').split('\n')) {
    const m = FIGURE_MARK_RE.exec(line)
    if (!m) continue
    out.push({ id: m[1], label: m[2] || '', caption: m[3].replace(/\|$/, ''), fileId: m[4] || '' })
  }
  return out.map((f, i) => ({ ...f, seq: i + 1 }))
}

export function parseTableCaptionMarkers(md) {
  const out = []
  for (const line of String(md || '').split('\n')) {
    const m = TABLECAP_MARK_RE.exec(line)
    if (!m) continue
    out.push({ id: m[1], caption: m[2] || '' })
  }
  return out.map((t, i) => ({ ...t, seq: i + 1 }))
}

/** 某一章的图题 / 表题清单（按章内出现顺序）。 */
export function chapterAssetSnapshot(node) {
  const draft = typeof node?.draft === 'string' ? node.draft : ''
  return {
    figures: parseFigureMarkers(draft),
    tables: parseTableCaptionMarkers(draft),
    math: collectMathSnapshot(draft),
  }
}

function figureCanonical(chapterId, snapshot, seq, caption, fileId) {
  const list = snapshot?.figures || []
  const f = list.find(x => Number(x.seq) === Number(seq))
  if (f) {
    const cap = caption != null && String(caption).trim() !== '' ? String(caption).trim() : (f.caption || '')
    const fid = fileId != null && String(fileId).trim() !== '' ? String(fileId).trim() : (f.fileId || '')
    const label = String(f.label || '').replace(/[|\]\n]/g, '')
    return { marker: `[[figure:${f.id}|${label}|${cap.replace(/[\]\n]/g, ' ').replace(/\|/g, '')}${fid ? '|' + fid.replace(/[|\]\n]/g, '') : ''}]]`, matched: true, seq: Number(seq) }
  }
  const s = Number(seq) || list.length + 1
  const id = `imp_fig_${String(chapterId).replace(/[^\w-]/g, '_')}_${s}`
  const cap = String(caption || '').replace(/[\]\n]/g, ' ').replace(/\|/g, '').trim()
  return { marker: `[[figure:${id}|图 ${s}|${cap}]]`, matched: false, seq: s }
}

function tableCanonical(chapterId, snapshot, seq, caption) {
  const list = snapshot?.tables || []
  const t = list.find(x => Number(x.seq) === Number(seq))
  if (t) {
    const cap = caption != null && String(caption).trim() !== '' ? String(caption).trim() : (t.caption || '')
    return { marker: `[[tablecap:${t.id}|${cap.replace(/\n/g, ' ')}]]`, matched: true, seq: Number(seq) }
  }
  const s = Number(seq) || list.length + 1
  const id = `imp_tbl_${String(chapterId).replace(/[^\w-]/g, '_')}_${s}`
  const cap = String(caption || '').replace(/\n/g, ' ').trim()
  return { marker: `[[tablecap:${id}|${cap}]]`, matched: false, seq: s }
}

/* ───────────────────────── 导出清单元数据 ───────────────────────── */

/**
 * 生成嵌入导出文件的清单。
 * @param {object} p
 * @param {string} p.projectId
 * @param {string} p.projectName
 * @param {string} p.docTitle
 * @param {string} [p.titleEn]
 * @param {string} p.versionId
 * @param {'md'|'docx'} p.format
 * @param {'all'|'selected'} p.scope
 * @param {Array} p.chapters 实际导出的章节树（整书或选中的章节）
 * @param {string} p.styleKey
 * @param {'footnote'|'endnote'} p.noteStyle
 */
export function buildExportMeta({ projectId, projectName, docTitle, titleEn, versionId, format, scope, chapters, styleKey, noteStyle }) {
  const flat = flattenOutline(chapters || [])
  const base = docTitle ? 2 : 1
  const chapterList = flat.map(({ node, depth }) => {
    const snap = chapterAssetSnapshot(node)
    const draft = typeof node.draft === 'string' ? node.draft : ''
    return {
      id: node.id,
      title: String(node.title || ''),
      depth,
      headingLevel: Math.min(6, depth + base),
      docxHeadingLevel: Math.min(6, depth + 1),
      draftHash: draftFingerprint(draft),
      figures: snap.figures,
      tables: snap.tables,
      math: snap.math || [],
    }
  })
  return {
    schema: EXPORT_META_SCHEMA,
    exportId: newExportId(),
    exportedAt: new Date().toISOString(),
    projectId: String(projectId || ''),
    projectName: String(projectName || ''),
    docTitle: String(docTitle || ''),
    titleEn: String(titleEn || ''),
    versionId: String(versionId || ''),
    format: format === 'docx' ? 'docx' : 'md',
    scope: scope === 'selected' ? 'selected' : 'all',
    styleKey: String(styleKey || ''),
    noteStyle: noteStyle === 'endnote' ? 'endnote' : 'footnote',
    chapterIds: chapterList.map(c => c.id),
    chapters: chapterList,
  }
}

function isValidMeta(m) {
  return !!m && typeof m === 'object' && m.schema === EXPORT_META_SCHEMA &&
    typeof m.projectId === 'string' && Array.isArray(m.chapters) &&
    (m.format === 'md' || m.format === 'docx')
}

function normalizeMeta(m) {
  if (!isValidMeta(m)) return null
  const chapters = m.chapters.filter(c => c && typeof c.id === 'string').map(c => ({
    id: c.id,
    title: String(c.title || ''),
    depth: Number(c.depth) || 0,
    headingLevel: Math.min(6, Math.max(1, Number(c.headingLevel) || 1)),
    docxHeadingLevel: Math.min(6, Math.max(1, Number(c.docxHeadingLevel) || ((Number(c.depth) || 0) + 1))),
    draftHash: String(c.draftHash || ''),
    figures: Array.isArray(c.figures) ? c.figures : [],
    tables: Array.isArray(c.tables) ? c.tables : [],
    math: normalizeMathSnapshot(c.math),
  }))
  return {
    schema: m.schema,
    exportId: String(m.exportId || ''),
    exportedAt: String(m.exportedAt || ''),
    projectId: String(m.projectId || ''),
    projectName: String(m.projectName || ''),
    docTitle: String(m.docTitle || ''),
    titleEn: String(m.titleEn || ''),
    versionId: String(m.versionId || ''),
    format: m.format,
    scope: m.scope === 'selected' ? 'selected' : 'all',
    styleKey: String(m.styleKey || ''),
    noteStyle: m.noteStyle === 'endnote' ? 'endnote' : 'footnote',
    chapterIds: chapters.map(c => c.id),
    chapters,
  }
}

/** 从 Markdown 文本提取导出清单（并返回去掉注释后的正文）。 */
export function extractMarkdownExport(text) {
  let src = String(text == null ? '' : text).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  let meta = null
  const m = META_COMMENT_RE.exec(src)
  if (m) {
    try {
      meta = normalizeMeta(JSON.parse(Buffer.from(m[1], 'base64').toString('utf8')))
    } catch { meta = null }
    src = src.replace(m[0], '')
  }
  return { src, meta }
}

function decodeXml(text) {
  return String(text == null ? '' : text)
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
}

/* ───────────────────────── Markdown 导入解析 ───────────────────────── */

/** 去掉文末的脚注定义 / 尾注 / 参考文献区域，返回正文行与注释正文表。 */
export function stripMarkdownTail(lines) {
  const defs = new Map()
  let tailStart = -1
  for (let i = 0; i < lines.length; i++) {
    if (/^#\s*(?:尾注|参考文献)\s*$/.test(lines[i].trim())) { tailStart = i; break }
  }
  const main = tailStart >= 0 ? lines.slice(0, tailStart) : lines
  const clean = []
  for (const line of main) {
    const m = /^\[\^(\d+)\]:\s?(.*)$/.exec(line.trim())
    if (m) { defs.set(Number(m[1]), m[2] || ''); continue }
    clean.push(line)
  }
  if (tailStart >= 0) {
    const tail = lines.slice(tailStart)
    let mode = ''
    for (const raw of tail) {
      if (/^#\s*尾注\s*$/.test(raw.trim())) { mode = 'endnotes'; continue }
      if (/^#\s*参考文献\s*$/.test(raw.trim())) { mode = 'refs'; continue }
      if (mode === 'endnotes') {
        const m = /^(\d+)\.\s+(.*)$/.exec(raw.trim())
        if (m) defs.set(Number(m[1]), m[2] || '')
      }
    }
  }
  while (clean.length && !clean[clean.length - 1].trim()) clean.pop()
  while (clean.length && !clean[0].trim()) clean.shift()
  return { lines: clean, defs }
}

function splitHeadingLine(line) {
  const m = HEADING_RE.exec(String(line || '').trim())
  if (!m) return null
  return { level: m[1].length, text: m[2].trim() }
}

export function splitMarkdownSections(srcLines, { meta, targets }) {
  const sections = new Map()
  const warnings = []
  const targetById = new Map(targets.map(t => [t.id, t]))
  const anchorIdx = []
  srcLines.forEach((line, idx) => {
    const m = ANCHOR_RE.exec(line)
    if (m) anchorIdx.push({ idx, id: m[1] })
  })
  if (anchorIdx.length) {
    // 锚点注释紧跟在章节标题之后；标题在锚点前一行（中间可能隔着空行）
    const headingBefore = (anchorLineIdx) => {
      for (let k = anchorLineIdx - 1; k >= 0; k--) {
        if (!srcLines[k].trim()) continue
        return { lineIdx: k, ...(splitHeadingLine(srcLines[k]) || {}) }
      }
      return null
    }
    const anchorsWithHeading = anchorIdx.map(a => ({ ...a, hb: headingBefore(a.idx) }))
    for (let i = 0; i < anchorsWithHeading.length; i++) {
      const cur = anchorsWithHeading[i]
      const nextStart = i + 1 < anchorsWithHeading.length
        ? (anchorsWithHeading[i + 1].hb && anchorsWithHeading[i + 1].hb.level ? anchorsWithHeading[i + 1].hb.lineIdx : anchorsWithHeading[i + 1].idx)
        : srcLines.length
      if (!targetById.has(cur.id)) {
        warnings.push(`导入文件中的章节锚点「${cur.id}」不在当前项目 / 本次导出范围内，已忽略`)
        continue
      }
      const bodyLines = srcLines.slice(cur.idx + 1, Math.max(cur.idx + 1, nextStart))
      const title = cur.hb && cur.hb.text ? cur.hb.text : (targetById.get(cur.id).title || '')
      sections.set(cur.id, { id: cur.id, title, body: bodyLines.join('\n').trim(), foundBy: 'anchor' })
    }
    return { sections, warnings }
  }
  // 没有锚点：按标题匹配
  const headingAt = []
  srcLines.forEach((line, idx) => {
    const h = splitHeadingLine(line)
    if (h) headingAt.push({ idx, ...h })
  })
  if (meta) {
    warnings.push('未找到章节锚点，已按标题层级顺序匹配章节，请核对预览后再导入')
    let cursor = 0
    for (const t of targets) {
      const level = t.headingLevel || 1
      const hi = headingAt.findIndex(h => h.idx >= cursor && h.level === level)
      if (hi < 0) continue
      const start = headingAt[hi]
      const nextBoundary = headingAt.find(h => h.idx > start.idx && h.level <= level)
      const endIdx = nextBoundary ? nextBoundary.idx : srcLines.length
      const bodyLines = srcLines.slice(start.idx + 1, endIdx)
      sections.set(t.id, { id: t.id, title: start.text, body: bodyLines.join('\n').trim(), foundBy: 'heading-level' })
      cursor = endIdx
    }
    return { sections, warnings }
  }
  // 无任何元数据：按当前项目的章节标题精确匹配
  const positions = []
  let cursor = 0
  for (const t of targets) {
    const want = normSpace(t.title)
    const h = headingAt.find(x => x.idx >= cursor && normSpace(x.text) === want)
    if (!h) continue
    positions.push({ target: t, heading: h })
    cursor = h.idx + 1
  }
  if (positions.length) {
    warnings.push('未找到导出标记，已按章节标题匹配当前项目章节，请核对预览后再导入')
    for (let i = 0; i < positions.length; i++) {
      const cur = positions[i]
      const endIdx = i + 1 < positions.length ? positions[i + 1].heading.idx : srcLines.length
      sections.set(cur.target.id, {
        id: cur.target.id,
        title: cur.heading.text,
        body: srcLines.slice(cur.heading.idx + 1, endIdx).join('\n').trim(),
        foundBy: 'title',
      })
    }
  } else if (targets.length === 1) {
    warnings.push('未找到导出标记，已将整段内容作为当前唯一章节的正文导入')
    sections.set(targets[0].id, { id: targets[0].id, title: targets[0].title || '', body: srcLines.join('\n').trim(), foundBy: 'whole' })
  } else {
    throw new Error('未找到导出标记，也无法按章节标题匹配当前项目章节；请使用写作台导出的原始文件（不要删除文末的导出标记）')
  }
  return { sections, warnings }
}

/* ───────────────────────── DOCX 导入解析 ───────────────────────── */

function escapeMdText(text) {
  return String(text == null ? '' : text).replace(/([\\`*_\[\]])/g, '\\$1')
}

function wrapMarks(text, open, close = open) {
  if (!text) return ''
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(text)
  if (!m || !m[2]) return text
  return `${m[1]}${open}${m[2]}${close}${m[3]}`
}

function protectBlockStart(line) {
  let s = String(line || '')
  s = s.replace(/^([ \t]*)([#>])/, '$1\\$2')
  s = s.replace(/^([ \t]*)([-+])(\s)/, '$1\\$2$3')
  return s
}

function runFormatting(rPr) {
  const xml = String(rPr || '')
  const val = (tag) => {
    const m = new RegExp(`<w:${tag}\\b[^>]*w:val="([^"]*)"`).exec(xml)
    if (m) return !/^(?:0|false|off|none)$/i.test(m[1])
    return new RegExp(`<w:${tag}(?:\\s|/>)`).test(xml)
  }
  return {
    bold: val('b'),
    italic: val('i'),
    strike: val('strike'),
    code: /w:fill="F2F2F2"/.test(xml),
  }
}

function runToMarkdown(runInner, rels) {
  const rPr = (runInner.match(/<w:rPr\b[^>]*>([\s\S]*?)<\/w:rPr>/) || [])[1] || ''
  const fmt = runFormatting(rPr)
  let pieces = ''
  const re = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>|<w:footnoteReference\b[^>]*w:id="(-?\d+)"[^>]*\/>|<w:endnoteReference\b[^>]*w:id="(-?\d+)"[^>]*\/>|<w:br\b[^>]*\/>|<w:tab\b[^>]*\/>/g
  let m
  while ((m = re.exec(runInner))) {
    if (m[1] !== undefined) pieces += escapeMdText(decodeXml(m[1]))
    else if (m[2] !== undefined) pieces += `[^${Number(m[2])}]`
    else if (m[3] !== undefined) pieces += `[^${Number(m[3])}]`
    else if (/^<w:br/.test(m[0])) pieces += '\n'
    else pieces += ' '
  }
  if (!pieces) return ''
  if (/^\[\^\d+\]$/.test(pieces)) return pieces
  if (fmt.code) return '`' + pieces + '`'
  if (fmt.strike) pieces = wrapMarks(pieces, '~~')
  if (fmt.italic) pieces = wrapMarks(pieces, '*')
  if (fmt.bold) pieces = wrapMarks(pieces, '**')
  return pieces
}

/** 把一段段落 XML 转为行内 Markdown（支持粗斜体、删除线、行内代码、链接、脚注 / 尾注引用）。 */
function inlineMarkdown(pXml, rels) {
  let out = ''
  const re = /<w:hyperlink\b([^>]*)>([\s\S]*?)<\/w:hyperlink>|<w:r\b[^>]*>([\s\S]*?)<\/w:r>|<w:footnoteReference\b[^>]*w:id="(-?\d+)"[^>]*\/>|<w:endnoteReference\b[^>]*w:id="(-?\d+)"[^>]*\/>|<m:oMathPara\b[^>]*>[\s\S]*?<\/m:oMathPara>|<m:oMath\b[^>]*>[\s\S]*?<\/m:oMath>/g
  let m
  while ((m = re.exec(pXml))) {
    if (m[0].startsWith('<w:hyperlink')) {
      const rid = (/r:id="([^"]+)"/.exec(m[1]) || [])[1] || ''
      const href = rels.get(rid) || ''
      const inner = inlineMarkdown(m[2], rels)
      if (!inner) continue
      const safe = richSafeHref(href)
      out += safe ? `[${inner}](${safe})` : inner
    } else if (m[0].startsWith('<w:r')) {
      out += runToMarkdown(m[3], rels)
    } else if (m[4] !== undefined) {
      out += `[^${Number(m[4])}]`
    } else if (m[5] !== undefined) {
      out += `[^${Number(m[5])}]`
    } else if (m[0].startsWith('<m:oMathPara')) {
      const tex = ommlXmlToLatex(m[0]).trim()
      if (tex) out += `$$${tex}$$`
    } else if (m[0].startsWith('<m:oMath')) {
      const tex = ommlXmlToLatex(m[0]).trim()
      if (tex) out += `$${tex}$`
    }
  }
  return out
}

/** 段落 / 单元格纯文本（不做 Markdown 转义）。 */
function xmlPlainText(xml) {
  let out = ''
  const re = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>|<w:br\b[^>]*\/>|<w:tab\b[^>]*\/>/g
  let m
  while ((m = re.exec(String(xml || '')))) {
    if (m[1] !== undefined) out += decodeXml(m[1])
    else if (/^<w:br/.test(m[0])) out += '\n'
    else out += ' '
  }
  return out
}

function patchParagraphStarts(mdText) {
  return String(mdText || '').split('\n').map((line, i) => (i === 0 ? protectBlockStart(line) : line)).join('\n')
}

function parseDocxParagraph(pXml, rels) {
  const bookmarks = []
  const bmRe = /<w:bookmarkStart\b[^>]*w:name="([^"]+)"/g
  let bm
  while ((bm = bmRe.exec(pXml))) bookmarks.push(decodeXml(bm[1]))
  const style = (/<w:pStyle\b[^>]*w:val="([^"]*)"/.exec(pXml) || [])[1] || ''
  let level = 0
  const hm = /^(?:Heading|heading|标题)\s*([1-6])$/.exec(style)
  if (hm) level = Number(hm[1])
  else if (/^[1-6]$/.test(style)) level = Number(style)
  const isTitle = /^Title$/i.test(style)
  const isQuote = /^(?:Quote|IntenseQuote|BlockText)$/i.test(style)
  const hasImage = /<w:drawing\b|<w:pict\b/.test(pXml)
  const hasNumPr = /<w:numPr\b/.test(pXml)
  const isList = hasNumPr || /^List/i.test(style)
  const plain = xmlPlainText(pXml).trim()
  let inline = inlineMarkdown(pXml, rels).trim()
  let listKind = ''
  if (isList) {
    let t = inline.replace(/^\\?[•·]\s*/, '')
    if (t !== inline) { listKind = 'bullet'; inline = t }
    else {
      const ol = /^(\d+)\.\s+(.*)$/.exec(t)
      if (ol) { listKind = 'ordered'; inline = ol[2] }
      else listKind = 'bullet'
    }
  }
  return { bookmarks, style, level, isTitle, isQuote, isList, listKind, hasImage, plain, inline }
}

function docxTableToMarkdown(tblXml, rels) {
  const rows = []
  const trRe = /<w:tr\b[^>]*>([\s\S]*?)<\/w:tr>/g
  let tr
  let rowIndex = 0
  while ((tr = trRe.exec(tblXml))) {
    const cells = []
    const tcRe = /<w:tc\b[^>]*>([\s\S]*?)<\/w:tc>/g
    let tc
    while ((tc = tcRe.exec(tr[1]))) {
      const ps = tc[1].match(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/g) || [tc[1]]
      // 表头行导出时加粗只是为了 Word 排版，回导时按纯文本还原，避免把 **粗体** 写进单元格
      const text = rowIndex === 0
        ? ps.map(p => xmlPlainText(p)).join(' ').replace(/\n/g, ' ')
        : ps.map(p => inlineMarkdown(p, rels)).join(' ').replace(/\n/g, ' ')
      cells.push(text.replace(/\|/g, '\\|').trim())
    }
    if (cells.length) { rows.push(cells); rowIndex++ }
  }
  if (!rows.length) return ''
  const width = Math.max(...rows.map(r => r.length))
  const pad = r => { while (r.length < width) r.push(''); return r }
  const lines = []
  lines.push(`| ${pad(rows[0]).join(' | ')} |`)
  lines.push(`| ${Array(width).fill('---').join(' | ')} |`)
  for (let i = 1; i < rows.length; i++) lines.push(`| ${pad(rows[i]).join(' | ')} |`)
  return lines.join('\n')
}

function parseDocxNotes(xml, tag) {
  const map = new Map()
  if (!xml) return map
  const re = new RegExp(`<w:${tag}\\b([^>]*)>([\\s\\S]*?)<\\/w:${tag}>`, 'g')
  let m
  while ((m = re.exec(xml))) {
    const id = Number((/w:id="(-?\d+)"/.exec(m[1]) || [])[1])
    if (!Number.isFinite(id) || id <= 0) continue
    const paras = m[2].match(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/g) || []
    const text = paras.map(p => xmlPlainText(p)).join(' ').replace(/\s+/g, ' ').trim()
    map.set(id, text)
  }
  return map
}

function bookmarkNameOf(chapterId) {
  return `_wd_ch_${String(chapterId).replace(/[^\w-]/g, '_').slice(0, 32)}`
}

/** 读取 DOCX 包：导出元数据、正文块、脚注 / 尾注、超链接关系。 */
export function readDocxForImport(buffer) {
  const zip = readZip(buffer)
  const docBuf = zip.read('word/document.xml')
  if (!docBuf) throw new Error('DOCX 缺少 word/document.xml')
  const xml = docBuf.toString('utf8')
  let meta = null
  if (zip.has('docProps/custom.xml')) {
    const cx = zip.read('docProps/custom.xml').toString('utf8')
    const pm = /<property\b[^>]*name="wd_export_meta"[^>]*>([\s\S]*?)<\/property>/.exec(cx)
    if (pm) {
      const inner = /<(?:vt:)?lpwstr\b[^>]*>([\s\S]*?)<\/(?:vt:)?lpwstr>/.exec(pm[1])
      if (inner) {
        try { meta = normalizeMeta(JSON.parse(decodeXml(inner[1]))) } catch { meta = null }
      }
    }
  }
  const rels = new Map()
  if (zip.has('word/_rels/document.xml.rels')) {
    const relXml = zip.read('word/_rels/document.xml.rels').toString('utf8')
    const re = /<Relationship\b[^>]*>/g
    let m
    while ((m = re.exec(relXml))) {
      const tag = m[0]
      const id = (/Id="([^"]+)"/.exec(tag) || [])[1]
      const target = (/Target="([^"]*)"/.exec(tag) || [])[1]
      if (id && target && /TargetMode="External"/.test(tag)) rels.set(id, decodeXml(target))
    }
  }
  const footnotesXml = zip.has('word/footnotes.xml') ? zip.read('word/footnotes.xml').toString('utf8') : ''
  const endnotesXml = zip.has('word/endnotes.xml') ? zip.read('word/endnotes.xml').toString('utf8') : ''
  const footnotes = parseDocxNotes(footnotesXml, 'footnote')
  const endnotes = parseDocxNotes(endnotesXml, 'endnote')

  const bodyMatch = /<w:body\b[^>]*>([\s\S]*)<\/w:body>/.exec(xml)
  let body = bodyMatch ? bodyMatch[1] : xml
  body = body.replace(/<w:del\b[^>]*>[\s\S]*?<\/w:del>/g, '').replace(/<w:ins\b[^>]*>|<\/w:ins>/g, '')
  const blocks = []
  const tokenRe = /<w:tbl\b[^>]*>[\s\S]*?<\/w:tbl>|<w:p\b[^>]*>[\s\S]*?<\/w:p>/g
  let m
  while ((m = tokenRe.exec(body))) {
    const token = m[0]
    if (token.startsWith('<w:tbl')) {
      const md = docxTableToMarkdown(token, rels)
      if (md) blocks.push({ type: 'table', md, plain: md })
      continue
    }
    const p = parseDocxParagraph(token, rels)
    if (p.isTitle) {
      blocks.push({ type: 'title', bookmarks: p.bookmarks, plain: p.plain, level: 0 })
    } else if (p.hasImage && !p.inline) {
      blocks.push({ type: 'image', bookmarks: p.bookmarks, plain: '', bookmarksOnly: true })
    } else if (p.level > 0) {
      blocks.push({ type: 'heading', level: p.level, bookmarks: p.bookmarks, plain: p.plain, md: p.inline || escapeMdText(p.plain) })
    } else if (p.isQuote) {
      blocks.push({ type: 'quote', bookmarks: p.bookmarks, plain: p.plain, md: p.inline })
    } else if (p.isList && p.inline) {
      blocks.push({ type: 'li', listKind: p.listKind, bookmarks: p.bookmarks, plain: p.plain, md: p.inline })
    } else if (p.inline) {
      blocks.push({ type: 'paragraph', bookmarks: p.bookmarks, plain: p.plain, md: patchParagraphStarts(p.inline) })
    } else if (p.bookmarks.length) {
      blocks.push({ type: 'empty', bookmarks: p.bookmarks, plain: '' })
    }
    if (p.hasImage && p.inline) blocks.push({ type: 'image', bookmarks: [], plain: '' })
  }
  return { meta, blocks, footnotes, endnotes }
}

export function docxBlocksToBodyMarkdown(blocks) {
  const chunks = []
  let listBuf = []
  const flushList = () => {
    if (listBuf.length) { chunks.push(listBuf.join('\n')); listBuf = [] }
  }
  for (const b of blocks) {
    if (b.type === 'li') {
      const prefix = b.listKind === 'ordered' ? `${listBuf.filter(x => /^\d+\.\s/.test(x)).length + 1}. ` : '- '
      listBuf.push(prefix + (b.md || ''))
      continue
    }
    flushList()
    if (b.type === 'image') { chunks.push('@@WD_IMAGE@@'); continue }
    if (b.type === 'table') { chunks.push(b.md); continue }
    if (b.type === 'heading') { chunks.push(`${'#'.repeat(b.level)} ${b.md || b.plain}`); continue }
    if (b.type === 'quote') { chunks.push(String(b.md || '').split('\n').map(l => `> ${l}`).join('\n')); continue }
    if (b.type === 'paragraph') { chunks.push(b.md || ''); continue }
  }
  flushList()
  return chunks.join('\n\n').trim()
}

export function splitDocxSections(blocks, { meta, targets }) {
  const sections = new Map()
  const warnings = []
  const targetById = new Map(targets.map(t => [t.id, t]))
  const bookmarkMap = new Map(targets.map(t => [bookmarkNameOf(t.id), t.id]))
  const titleToTarget = new Map(targets.map(t => [normSpace(t.title), t]))
  const hasAnchors = blocks.some(b => (b.bookmarks || []).some(name => bookmarkMap.has(name)))
  if (hasAnchors) {
    let cur = null
    for (const b of blocks) {
      let startId = ''
      for (const name of b.bookmarks || []) {
        const id = bookmarkMap.get(name)
        if (id) { startId = id; break }
        if (name.startsWith('_wd_ch_')) warnings.push(`导入文件中的章节书签「${name}」不在当前项目 / 本次导出范围内，已忽略`)
      }
      if (startId) {
        cur = { id: startId, title: targetById.get(startId).title || '', blocks: [] }
        sections.set(startId, cur)
        if (b.type === 'heading') { cur.title = b.plain || cur.title; continue }
        if (b.type === 'empty' || b.type === 'title') continue
      }
      if (!cur) continue
      if (b.type === 'title') continue
      if (b.type === 'heading' && /^(?:参考文献|尾注)$/.test(normSpace(b.plain))) break
      // 兜底：某章书签丢失但标题仍在，按标题切到下一章，避免把后一章正文并进前一章
      if (b.type === 'heading') {
        const t = titleToTarget.get(normSpace(b.plain))
        if (t && t.id !== cur.id) {
          cur = { id: t.id, title: b.plain || t.title, blocks: [] }
          sections.set(t.id, cur)
          continue
        }
      }
      cur.blocks.push(b)
    }
  } else {
    warnings.push('未找到章节书签，已按章节标题顺序匹配，请核对预览后再导入')
    let cursor = 0
    let cur = null
    for (const b of blocks) {
      if (b.type === 'title') continue
      if (b.type === 'heading' && /^(?:参考文献|尾注)$/.test(normSpace(b.plain))) break
      if (b.type === 'heading') {
        const t = targets[cursor]
        if (t && normSpace(b.plain) === normSpace(t.title)) {
          cur = { id: t.id, title: b.plain, blocks: [] }
          sections.set(t.id, cur)
          cursor++
          continue
        }
      }
      if (cur) cur.blocks.push(b)
    }
    if (!sections.size && targets.length === 1) {
      warnings.push('未找到匹配的章节标题，已将整段内容作为当前唯一章节的正文导入')
      const t = targets[0]
      sections.set(t.id, { id: t.id, title: t.title || '', blocks: blocks.filter(b => b.type !== 'title') })
    }
  }
  const out = new Map()
  for (const [id, s] of sections) {
    out.set(id, { id, title: s.title || (targetById.get(id)?.title || ''), body: docxBlocksToBodyMarkdown(s.blocks), foundBy: hasAnchors ? 'bookmark' : 'heading' })
  }
  return { sections: out, warnings }
}

/* ───────────────────────── 导入正文规范化 ───────────────────────── */

function matchFigureCaption(line) {
  const t = String(line || '').trim()
  let m = /^\*\*图\s*(\d+)\*\*(?:　\s*(.*)|\s*)$/.exec(t)
  if (m) return { seq: Number(m[1]), caption: stripOuterEmphasis(m[2] || '') }
  m = /^图\s*(\d+)(?:　\s*(.*)|\s*)$/.exec(t)
  if (m) return { seq: Number(m[1]), caption: stripOuterEmphasis(m[2] || '') }
  return null
}

function matchTableCaption(line) {
  const t = String(line || '').trim()
  let m = /^\*\*表\s*(\d+)\*\*(?:　\s*(.*)|\s*)$/.exec(t)
  if (m) return { seq: Number(m[1]), caption: stripOuterEmphasis(m[2] || '') }
  m = /^表\s*(\d+)(?:　\s*(.*)|\s*)$/.exec(t)
  if (m) return { seq: Number(m[1]), caption: stripOuterEmphasis(m[2] || '') }
  return null
}

function stripOuterEmphasis(s) {
  return String(s || '').replace(/^\*\*(.*)\*\*$/, '$1').trim()
}

/**
 * 把导入正文还原成写作台内部的 Markdown：
 * - 图片 / 图题 → 规范 [[figure:...]]（按导出清单匹配原图 id；清单里没有的生成新图题并告警）
 * - 表题 → 规范 [[tablecap:...]]
 * - <sup>N</sup> / [^N] → 当前章节的注释锚点 [^marker]（导出时是全局编号）
 * - 去掉残留的 wd 注释
 * @returns {{ text: string, localNoteBodies: Map<number,string> }}
 */
export function canonicalizeImportedBody(raw, { chapterId, snapshot, chapterTitle, translateNote, warnings, noteDefs, tableSeqOffset = 0 }) {
  const h = (text) => sha256(text).slice(0, 8)
  const lines = String(raw || '').replace(/\r\n?/g, '\n').split('\n')
  const out = []
  let imageSeq = 0
  let lastTableId = ''
  let prevWasTable = false
  const localNoteBodies = new Map()
  const warn = (msg) => { if (warnings) warnings.push(msg) }
  const chapterLabel = chapterTitle ? `章节「${chapterTitle}」` : '导入文件'
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i]
    const trimmed = line.trim()
    if (!trimmed) { out.push(''); continue }
    if (/^<!--\s*wd-.*-->\s*$/.test(trimmed)) continue
    if (/^@@WD_IMAGE@@$/.test(trimmed)) {
      let j = i + 1
      while (j < lines.length && !lines[j].trim()) j++
      const cap = j < lines.length ? matchFigureCaption(lines[j]) : null
      if (cap) {
        const c = figureCanonical(chapterId, snapshot, cap.seq, cap.caption, '')
        if (!c.matched) {
          imageSeq = Math.max(imageSeq, cap.seq)
          warn(`${chapterLabel}中的图 ${cap.seq} 在导出清单中不存在，已按新图题导入（不会关联原图文件）`)
        }
        out.push(c.marker)
        i = j
        continue
      }
      warn(`${chapterLabel}中有一张图片缺少规范图题，已忽略该图片`)
      continue
    }
    const imgM = /^!\[([^\]]*)\]\(([^)]*)\)\s*$/.exec(trimmed)
    if (imgM) {
      const alt = imgM[1] || ''
      const am = /^图\s*(\d+)(?:　(.*)|\s+(.*))?$/.exec(alt.trim())
      const seq = am ? Number(am[1]) : null
      const capText = am ? (am[2] || am[3] || '') : alt
      const c = figureCanonical(chapterId, snapshot, seq || (imageSeq = imageSeq + 1), capText, '')
      if (!c.matched) warn(`${chapterLabel}中的图 ${c.seq} 在导出清单中不存在，已按新图题导入（不会关联原图文件）`)
      out.push(c.marker)
      continue
    }
    const fcap = matchFigureCaption(trimmed)
    if (fcap) {
      const c = figureCanonical(chapterId, snapshot, fcap.seq, fcap.caption, '')
      if (!c.matched) warn(`${chapterLabel}中的图 ${fcap.seq} 在导出清单中不存在，已按新图题导入（不会关联原图文件）`)
      out.push(c.marker)
      continue
    }
    const tcap = matchTableCaption(trimmed)
    if (tcap) {
      const localSeq = tcap.seq - Math.max(0, Number(tableSeqOffset) || 0)
      const c = tableCanonical(chapterId, snapshot, localSeq, tcap.caption)
      if (!c.matched) warn(`${chapterLabel}中的表 ${tcap.seq} 在导出清单中不存在，已按新表题导入`)
      const idM = /^\[\[tablecap:([^|\]]+)\|/.exec(c.marker)
      lastTableId = idM ? idM[1] : ''
      prevWasTable = false
      out.push(c.marker)
      continue
    }
    // 紧跟在表格后的「注：…」段落还原为结构化表注，回导比对与后续编辑才能识别
    const tnM = /^注[：:]\s*(.+)$/.exec(trimmed)
    if (tnM && prevWasTable && lastTableId) {
      const note = String(tnM[1] || '').replace(/\s+/g, ' ').replace(/[|\]\n]/g, ' ').trim()
      if (note) out.push(`[[tablenote:${lastTableId}|${note}]]`)
      prevWasTable = false
      continue
    }
    if (/^\s*\|.*\|\s*$/.test(trimmed)) prevWasTable = true
    else prevWasTable = false
    line = line.replace(/<sup>\s*(\d+)\s*<\/sup>/g, (_, d) => `[^${Number(d)}]`)
    const translated = String(line).replace(/\[\^(\d+)\]/g, (all, d) => {
      const gid = Number(d)
      const t = translateNote ? translateNote(gid) : null
      if (!t) return all
      if (t.isNew) localNoteBodies.set(t.marker, (noteDefs && noteDefs.get(gid)) || '')
      else if (t.sameChapter && noteDefs && noteDefs.has(gid)) localNoteBodies.set(t.marker, noteDefs.get(gid))
      return `[^${t.marker}]`
    })
    out.push(translated)
  }
  // 压缩连续空行
  const cleaned = []
  for (const l of out) {
    if (!l.trim() && cleaned.length && !cleaned[cleaned.length - 1].trim()) continue
    cleaned.push(l)
  }
  return { text: cleaned.join('\n').trim(), localNoteBodies }
}

/* ───────────────────────── 基线规范化与合并 ───────────────────────── */

function noteMarkerFor(noteByGlobal) {
  return (_style, id) => {
    const n = noteByGlobal.get(Number(id))
    return `[^${n ? n.marker : Number(id)}]`
  }
}

/**
 * 以「当前项目章节 + 引用格式化结果」生成与回导正文同一规范的 Markdown。
 * 用来与导入正文逐块对比。所有章节共用一个 comment 编号上下文，保证 noteByGlobal 一致。
 */
export function buildCanonicalBaseline({ chapters, formatted, noteStyle, snapshots }) {
  const fmtMap = formatted && typeof formatted.get === 'function' ? formatted : (formatted && formatted.formatted) || new Map()
  const ctx = createAcademicContext(chapters, { formatted: fmtMap })
  const ns = noteStyle === 'endnote' ? 'endnote' : 'footnote'
  // 第一遍先产生注释映射（顺序与导出时一致：全书章节顺序）
  for (const { node } of flattenOutline(chapters || [])) {
    const raw = String(fmtMap.get(node.id) ?? node.draft ?? '')
    transformAcademicMarkdown(raw, node, ctx, { noteStyle: ns })
  }
  const noteByGlobal = new Map()
  for (const n of ctx.notes) noteByGlobal.set(Number(n.id), { id: Number(n.id), marker: Number(n.marker), chapterId: n.chapterId, kind: n.kind })
  const baseline = new Map()
  for (const { node } of flattenOutline(chapters || [])) {
    const raw = String(fmtMap.get(node.id) ?? node.draft ?? '')
    const snap = snapshots.get(node.id) || { figures: [], tables: [] }
    const ctx2 = createAcademicContext(chapters, { formatted: fmtMap })
    const figMap = new Map((snap.figures || []).map(f => [Number(f.seq), f]))
    const tblMap = new Map((snap.tables || []).map(t => [Number(t.seq), t]))
    const tblById = new Map((snap.tables || []).map(t => [String(t.id), t]))
    const { text } = transformAcademicMarkdown(raw, node, ctx2, {
      noteStyle: ns,
      markerFor: noteMarkerFor(noteByGlobal),
      figureMarker: (seq, caption) => {
        const f = figMap.get(Number(seq))
        if (f) return figureCanonical(node.id, snap, seq, f.caption, f.fileId).marker
        return figureCanonical(node.id, snap, seq, caption, '').marker
      },
      tablecapMarker: (seq, caption, id) => {
        const t = tblById.get(String(id)) || tblMap.get(Number(seq))
        if (t) return tableCanonical(node.id, snap, Number(t.seq), t.caption).marker
        return tableCanonical(node.id, snap, seq, caption).marker
      },
      // 表注在基线里保持规范标记，与回导后的规范文本同构（正常导出仍是「注：…」段落）
      tablenoteMarker: (id, note) => `[[tablenote:${id}|${note}]]`,
    })
    baseline.set(node.id, text.trim())
  }
  return { baseline, noteByGlobal, notes: ctx.notes }
}

export function toRichDoc(markdown) {
  return normalizeRichDoc(markdownToRichDoc(String(markdown || '')))
}

function blockMarkdown(block) {
  return richDocToMarkdown({ type: 'doc', content: [block] }).replace(/\s+/g, ' ').trim()
}

function contentBlocks(doc) {
  const norm = normalizeRichDoc(doc)
  return (norm.content || []).filter(b => {
    if (!b) return false
    if (b.type === 'horizontal_rule') return true
    return blockMarkdown(b) !== ''
  })
}

function lcsPairs(a, b) {
  const n = a.length, m = b.length
  if (!n || !m) return []
  if (n * m > 2500000) return []
  const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1))
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
    }
  }
  const pairs = []
  let i = 0, j = 0
  while (i < n && j < m) {
    if (a[i] === b[j]) { pairs.push([i, j]); i++; j++ }
    else if (dp[i + 1][j] >= dp[i][j + 1]) i++
    else j++
  }
  return pairs
}

function hasStructuredInline(doc) {
  let found = false
  const visit = (node) => {
    if (found || !node || typeof node !== 'object') return
    if (node.type === 'citation' || node.type === 'xref' || node.type === 'note_ref' || node.type === 'comment_ref') { found = true; return }
    if (Array.isArray(node.content)) node.content.forEach(visit)
    if (node.content && !Array.isArray(node.content) && typeof node.content === 'object') visit(node.content)
  }
  visit(normalizeRichDoc(doc))
  return found
}

export function richDocHasStructuredRefs(doc) {
  return hasStructuredInline(doc)
}

/* —— 修改块内的结构化引用还原 ——
 * 导出的正文里文献引用 / 交叉引用已变成显示文字（如 [1]、（见 第 3 节））。
 * 回导时未修改块直接保留原结构化节点；修改块则用「原块 vs 导出版基线」推断每个结构化节点
 * 在导出时对应的显示文字，再在导入文本里按顺序找回这些显示文字，替换回原结构化节点。
 * 找不到的（被改写 / 删除 / 相邻引用无法拆分）保留为普通文字并计入风险。 */

const RESTORE_INLINE_TYPES = new Set(['text', 'hard_break', 'comment_ref', 'note_ref', 'citation', 'xref', 'math_inline'])
const RESTORABLE_STRUCT_TYPES = new Set(['citation', 'xref'])
const INLINE_SEP = '\u0000'

function collectInlineNodes(node, out = []) {
  if (!node || typeof node !== 'object') return out
  if (RESTORE_INLINE_TYPES.has(node.type)) { out.push(node); return out }
  if (node.type === 'code_block' || node.type === 'figure' || node.type === 'table_caption' || node.type === 'table_note' || node.type === 'math_block' || node.type === 'horizontal_rule') return out
  if (Array.isArray(node.content)) for (const child of node.content) collectInlineNodes(child, out)
  return out
}

function countRestorableStructs(block) {
  let n = 0
  for (const t of collectInlineNodes(block)) if (RESTORABLE_STRUCT_TYPES.has(t.type)) n++
  return n
}

function noteRefMarkdown(node) {
  const id = String(node.attrs && node.attrs.noteId || '')
  const lb = String(node.attrs && node.attrs.label || '笔记')
  const sc = String(node.attrs && node.attrs.source || '')
  return `[[note:${id}|${lb}${sc ? `|${sc}` : ''}]]`
}

/** 导出版基线块 → 纯文本（结构化节点按其字面标记计入，文献 / 交叉引用此时已是显示文字）。 */
function baselineFlatText(tokens) {
  let s = ''
  for (const n of tokens) {
    if (n.type === 'text') s += String(n.text || '')
    else if (n.type === 'hard_break') s += '\n'
    else if (n.type === 'comment_ref') s += `[^${Math.max(1, Math.round(Number(n.attrs && n.attrs.marker) || 1))}]`
    else if (n.type === 'note_ref') s += noteRefMarkdown(n)
    else if (n.type === 'math_inline') s += `$${String(n.attrs && n.attrs.tex || '')}$`
  }
  return s
}

/**
 * 推断原块中每个 citation / xref 在导出版基线里对应的显示文字。
 * 文本片段按顺序在基线纯文本里定位，两个片段之间的基线文字就是夹在中间的结构化节点显示文字。
 * 相邻的结构化节点无法拆分显示文字，一律记为不可还原（display 为空）。
 * @returns {Array<{node: object, display: string}> | null} null 表示基线对不齐（放弃还原）
 */
function inferStructuredDisplay(originalBlock, baseBlock) {
  const oToks = collectInlineNodes(originalBlock)
  const bFlat = baselineFlatText(collectInlineNodes(baseBlock))
  const structs = []
  let cursor = 0
  let pending = null
  let ambiguous = false
  let failed = false
  const flushAt = (end) => {
    if (pending) {
      if (ambiguous || end <= cursor) structs.push({ node: pending, display: '' })
      else structs.push({ node: pending, display: bFlat.slice(cursor, end) })
      pending = null
      ambiguous = false
    }
    cursor = end
  }
  const expectLiteral = (lit) => {
    const idx = bFlat.indexOf(lit, cursor)
    if (idx < 0) { failed = true; return }
    flushAt(idx)
    cursor = idx + lit.length
  }
  for (const t of oToks) {
    if (failed) break
    if (t.type === 'text') {
      const txt = String(t.text || '')
      if (txt) expectLiteral(txt)
    } else if (t.type === 'hard_break') expectLiteral('\n')
    else if (t.type === 'math_inline') expectLiteral(`$${String(t.attrs && t.attrs.tex || '')}$`)
    else if (t.type === 'comment_ref') expectLiteral(`[^${Math.max(1, Math.round(Number(t.attrs && t.attrs.marker) || 1))}]`)
    else if (t.type === 'note_ref') expectLiteral(noteRefMarkdown(t))
    else if (RESTORABLE_STRUCT_TYPES.has(t.type)) {
      if (pending) { structs.push({ node: pending, display: '' }); ambiguous = true }
      pending = t
    }
  }
  if (failed) return null
  if (pending) flushAt(bFlat.length)
  return structs
}

function isInlineNode(n) { return !!n && typeof n === 'object' && RESTORE_INLINE_TYPES.has(n.type) }

/** 收集块内所有「直接装行内节点的数组」（段落 / 标题 / 表格单元格 / 列表项里的段落）。 */
function collectInlineArrays(block, out = []) {
  if (!block || typeof block !== 'object' || !Array.isArray(block.content)) return out
  if (block.content.length && block.content.every(isInlineNode)) { out.push(block.content); return out }
  for (const child of block.content) {
    if (child && typeof child === 'object' && Array.isArray(child.content)) collectInlineArrays(child, out)
  }
  return out
}

function makeTextNode(src, text) {
  const node = { type: 'text', text }
  if (Array.isArray(src.marks) && src.marks.length) node.marks = src.marks
  return node
}

function cloneStructuredNode(node) {
  return { type: node.type, attrs: node.attrs ? JSON.parse(JSON.stringify(node.attrs)) : {} }
}

/** 在一个行内数组里按顺序找回各结构化节点的显示文字并换回结构化节点；命中的队列项置 null。 */
function restoreStructuredInInlineArray(arr, queue) {
  let flat = ''
  for (const n of arr) flat += (n.type === 'text' ? String(n.text || '') : '') + INLINE_SEP
  const matches = []
  let cursor = 0
  for (let qi = 0; qi < queue.length; qi++) {
    const item = queue[qi]
    if (!item || !item.display) continue
    const idx = flat.indexOf(item.display, cursor)
    if (idx < 0) continue
    matches.push({ start: idx, end: idx + item.display.length, node: item.node, qi })
    cursor = idx + item.display.length
  }
  if (!matches.length) return 0
  const out = []
  let offset = 0
  let mi = 0
  for (const n of arr) {
    if (n.type !== 'text') { out.push(n); offset += 1; continue }
    const txt = String(n.text || '')
    const nodeStart = offset
    const nodeEnd = nodeStart + txt.length
    let pos = 0
    while (mi < matches.length && matches[mi].end <= nodeStart) mi++
    while (mi < matches.length && matches[mi].start < nodeEnd) {
      const m = matches[mi]
      const ls = Math.max(0, m.start - nodeStart)
      const le = Math.min(txt.length, m.end - nodeStart)
      if (ls > pos) out.push(makeTextNode(n, txt.slice(pos, ls)))
      out.push(cloneStructuredNode(m.node))
      queue[m.qi] = null
      pos = le
      mi++
    }
    if (pos < txt.length) out.push(makeTextNode(n, txt.slice(pos)))
    offset = nodeEnd + 1
  }
  arr.splice(0, arr.length, ...out)
  return matches.length
}

function restoreStructuredIntoBlock(block, queue) {
  let restored = 0
  for (const arr of collectInlineArrays(block)) restored += restoreStructuredInInlineArray(arr, queue)
  return restored
}

function bigramDice(a, b) {
  const x = String(a || '').replace(/\s+/g, ' ').trim()
  const y = String(b || '').replace(/\s+/g, ' ').trim()
  if (!x || !y) return 0
  if (x === y) return 1
  const grams = (s) => {
    const m = new Map()
    for (let i = 0; i < s.length - 1; i++) { const g = s.slice(i, i + 2); m.set(g, (m.get(g) || 0) + 1) }
    return m
  }
  const mx = grams(x)
  const my = grams(y)
  let inter = 0
  let total = 0
  for (const [g, n] of mx) { inter += Math.min(n, my.get(g) || 0); total += n }
  for (const n of my.values()) total += n
  return total ? (2 * inter) / total : 0
}

/** 非对齐区段内的块配对：数量相同按顺序一一对应；否则用保序的相似度对齐（低于阈值的不配对）。 */
function pairGapBlocks(baseKeys, baseGap, impKeys, impGap) {
  if (!baseGap.length || !impGap.length) return []
  if (baseGap.length === impGap.length) return baseGap.map((i, k) => [i, impGap[k]])
  const n = baseGap.length
  const m = impGap.length
  const TH = 0.3
  const sim = Array.from({ length: n }, (_, i) => Array.from({ length: m }, (_, j) => bigramDice(baseKeys[baseGap[i]], impKeys[impGap[j]])))
  const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0))
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      let best = Math.max(dp[i + 1][j], dp[i][j + 1])
      if (sim[i][j] >= TH) best = Math.max(best, dp[i + 1][j + 1] + sim[i][j])
      dp[i][j] = best
    }
  }
  const out = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (sim[i][j] >= TH && dp[i][j] === dp[i + 1][j + 1] + sim[i][j]) { out.push([baseGap[i], impGap[j]]); i++; j++ }
    else if (dp[i + 1][j] >= dp[i][j + 1]) i++
    else j++
  }
  return out
}

/**
 * 把导入的富文本 doc 合并到当前章节 doc：
 * - 与「导出版基线」一致的块保留当前章节原始结构化节点；
 * - 被修改的块替换为导入内容，并在其中按导出时的显示文字把文献引用 / 交叉引用还原为结构化节点；
 * - 实在还原不了的（显示文字被改写 / 删除）保留为普通文字，计入 structuredRefsAtRisk。
 * @returns {{ doc: object, changedBlocks: number, preservedStructured: number, restoredStructured: number, unrestoredStructured: number, structuredRefsAtRisk: boolean }}
 */
export function mergeImportedRichDoc({ originalDoc, baselineText, importedMarkdown }) {
  const originalBlocks = contentBlocks(originalDoc)
  const baseBlocks = contentBlocks(toRichDoc(baselineText))
  const importedDoc = toRichDoc(importedMarkdown)
  const importedBlocks = contentBlocks(importedDoc)
  const baseKeys = baseBlocks.map(blockMarkdown)
  const impKeys = importedBlocks.map(blockMarkdown)
  let mergedBlocks = importedBlocks
  let matchedBaseline = 0
  let preservedStructured = 0
  let restoredStructured = 0
  let unrestoredStructured = 0
  let changedBlocks = 0
  let structuredRefsAtRisk = false
  if (originalBlocks.length === baseBlocks.length) {
    const pairs = lcsPairs(baseKeys, impKeys)
    mergedBlocks = new Array(importedBlocks.length)
    for (const [i, j] of pairs) {
      mergedBlocks[j] = originalBlocks[i]
      if (baseKeys[i] !== blockMarkdown(originalBlocks[i])) preservedStructured++
    }
    matchedBaseline = pairs.length
    // LCS 锚点之间的非对齐区段：原块被修改 / 删除 / 新增，或段落拆分合并
    const anchors = [[-1, -1], ...pairs, [baseBlocks.length, importedBlocks.length]]
    for (let a = 0; a < anchors.length - 1; a++) {
      const [, bj0] = anchors[a]
      const [bi1, bj1] = anchors[a + 1]
      const baseGap = []
      for (let i = anchors[a][0] + 1; i < bi1; i++) baseGap.push(i)
      const impGap = []
      for (let j = bj0 + 1; j < bj1; j++) impGap.push(j)
      for (const j of impGap) mergedBlocks[j] = importedBlocks[j]
      if (!impGap.length || !baseGap.length) continue // 整段删除 / 纯新增：没有可还原的来源，不计入风险
      const gapPairs = pairGapBlocks(baseKeys, baseGap, impKeys, impGap)
      // 每个导入块只还原与它配对的原始块（同数量时按顺序一一对应；拆分 / 合并时按相似度配对），避免跨段误配
      const queues = new Map()
      const pairedBase = new Set()
      for (const [i, j] of gapPairs) { queues.set(j, [i]); pairedBase.add(i) }
      const orphanLost = []
      for (const i of baseGap) {
        if (pairedBase.has(i)) continue
        const cnt = countRestorableStructs(originalBlocks[i])
        if (!cnt) continue
        let nearest = null
        for (const [pi, pj] of gapPairs) {
          if (!nearest || Math.abs(pi - i) < Math.abs(nearest[0] - i)) nearest = [pi, pj]
        }
        if (nearest) queues.get(nearest[1]).push(i)
        else orphanLost.push(...Array.from({ length: cnt }, () => ({ node: null, display: '' })))
      }
      const buildQueue = (baseIdxs) => {
        const q = []
        for (const i of baseIdxs.slice().sort((x, y) => x - y)) {
          const inferred = inferStructuredDisplay(originalBlocks[i], baseBlocks[i])
          if (inferred) for (const s of inferred) q.push({ ...s })
          else for (let k = 0; k < countRestorableStructs(originalBlocks[i]); k++) q.push({ node: null, display: '' })
        }
        return q
      }
      const leftovers = []
      for (const j of impGap) {
        if (!queues.has(j)) continue
        const q = buildQueue(queues.get(j))
        restoredStructured += restoreStructuredIntoBlock(importedBlocks[j], q)
        for (const item of q) if (item) leftovers.push(item)
      }
      // 多出来的导入块（如一段拆成两段）：只在本区段确有配对来源时，接住尚未还原的引用
      if (gapPairs.length) {
        for (const j of impGap) {
          if (queues.has(j)) continue
          restoredStructured += restoreStructuredIntoBlock(importedBlocks[j], leftovers)
        }
      }
      for (const item of leftovers) if (item) unrestoredStructured++
      unrestoredStructured += orphanLost.length
    }
    const changedImported = importedBlocks.length - matchedBaseline
    const changedBaseline = baseBlocks.length - matchedBaseline
    changedBlocks = changedImported + changedBaseline
    structuredRefsAtRisk = unrestoredStructured > 0
  } else {
    changedBlocks = Math.max(originalBlocks.length, importedBlocks.length)
    for (const block of originalBlocks) unrestoredStructured += countRestorableStructs(block)
    structuredRefsAtRisk = unrestoredStructured > 0
  }
  return {
    doc: normalizeRichDoc({ type: 'doc', content: mergedBlocks }),
    changedBlocks,
    preservedStructured,
    restoredStructured,
    unrestoredStructured,
    structuredRefsAtRisk,
  }
}

export { richDocWordCount }
