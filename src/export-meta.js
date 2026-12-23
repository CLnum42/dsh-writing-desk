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

export function sha256(text) {
  return createHash('sha256').update(String(text || '')).digest('hex')
}

export function normSpace(s) {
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

export function figureCanonical(chapterId, snapshot, seq, caption, fileId) {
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

export function tableCanonical(chapterId, snapshot, seq, caption) {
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

export function normalizeMeta(m) {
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

export function decodeXml(text) {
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

export function splitHeadingLine(line) {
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

