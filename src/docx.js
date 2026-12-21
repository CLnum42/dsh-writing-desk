import { flattenOutline } from './outline.js'
import { createAcademicContext, transformAcademicMarkdown, markdownNotesSection } from './academic.js'

/* ───────────────────────── Markdown 构建 ───────────────────────── */

export function buildMarkdown({ title, docTitle, chapters, formatted, references, noteStyle, images, formattedComments, report, exportMeta }) {
  const blocks = []
  const ctx = createAcademicContext(chapters)
  const ns = noteStyle === 'endnote' ? 'endnote' : 'footnote'
  // 整书导出把题名放在最前面，章节标题整体降一级（## 起）；节选 / 单章导出没有题名，章节从 # 起。
  if (docTitle) blocks.push(`# ${docTitle}`)
  const base = docTitle ? 2 : 1
  for (const { node, depth } of flattenOutline(chapters || [])) {
    const level = Math.min(6, depth + base)
    blocks.push(`${'#'.repeat(level)} ${node.title}`)
    // 回导锚点：HTML 注释在渲染后不可见；放在标题之后，保持「文档题名 / 章节标题」仍位于文本开头
    // 即使被外部编辑器删除，回导仍会按章节标题回退匹配
    if (exportMeta) blocks.push(`<!-- wd-chapter:${node.id} -->`)
    const raw = String(formatted.get(node.id) || node.draft || '')
    const body = transformAcademicMarkdown(raw, node, ctx, { noteStyle: ns, images, formattedComments }).text.trim()
    if (body) blocks.push(body)
  }
  const notesMd = markdownNotesSection(ctx, ns)
  if (notesMd) blocks.push(notesMd)
  if (references && references.length) {
    blocks.push('# 参考文献')
    blocks.push(references.join('\n\n'))
  }
  if (exportMeta) blocks.push(`<!-- wd-export:v1:${Buffer.from(JSON.stringify(exportMeta), 'utf8').toString('base64')} -->`)
  if (report) Object.assign(report, {
    unresolvedXrefs: ctx.stats.unresolvedXrefs.slice(),
    missingImages: ctx.stats.missingFigures.slice(),
    figureCount: ctx.figures.length,
    tableCaptionCount: ctx.tableCaptions.length,
    noteCount: ctx.notes.length,
  })
  return blocks.join('\n\n') + '\n'
}

/* ───────────────────────── 行内解析 ───────────────────────── */

/**
 * Parse inline markdown into styled runs.
 * @returns {{text:string, bold?:boolean, italic?:boolean, code?:boolean, strike?:boolean}[]}
 */
export function parseInline(text) {
  const runs = []
  const src = String(text || '')
  const re = /\*\*([^*]+)\*\*|__([^_]+)__|\*([^*\n]+)\*|_([^_\n]+)_|`([^`]+)`|~~([^~]+)~~|\[([^\]]+)\]\(([^)]+)\)/g
  let last = 0
  let m
  while ((m = re.exec(src))) {
    if (m.index > last) runs.push({ text: src.slice(last, m.index) })
    if (m[1] !== undefined || m[2] !== undefined) runs.push({ text: m[1] ?? m[2], bold: true })
    else if (m[3] !== undefined || m[4] !== undefined) runs.push({ text: m[3] ?? m[4], italic: true })
    else if (m[5] !== undefined) runs.push({ text: m[5], code: true })
    else if (m[6] !== undefined) runs.push({ text: m[6], strike: true })
    else if (m[7] !== undefined) runs.push({ text: m[7], href: m[8] || '' })
    last = m.index + m[0].length
  }
  if (last < src.length) runs.push({ text: src.slice(last) })
  return runs.length ? runs : [{ text: src }]
}

/** Parse block markdown into a simple block list for DOCX rendering. */
export function parseBlocks(markdown) {
  const lines = String(markdown || '').replace(/\r\n?/g, '\n').split('\n')
  const blocks = []
  let i = 0
  let para = []
  const flush = () => {
    if (para.length) {
      blocks.push({ type: 'p', text: para.join('\n') })
      para = []
    }
  }
  while (i < lines.length) {
    const line = lines[i]
    const heading = line.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/)
    if (heading) {
      flush()
      blocks.push({ type: 'h', level: heading[1].length, text: heading[2] })
      i++
      continue
    }
    if (/^\s*(```|~~~)/.test(line)) {
      flush()
      const fence = line.trim().slice(0, 3)
      const code = []
      i++
      while (i < lines.length && !lines[i].trim().startsWith(fence)) {
        code.push(lines[i])
        i++
      }
      i++ // closing fence
      blocks.push({ type: 'code', text: code.join('\n') })
      continue
    }
    if (/^\s*$/.test(line)) {
      flush()
      i++
      continue
    }
    if (/^\s*([-*_])\1{2,}\s*$/.test(line)) {
      flush()
      i++
      continue
    }
    const quote = line.match(/^\s*>\s?(.*)$/)
    if (quote) {
      flush()
      const buf = [quote[1]]
      i++
      while (i < lines.length) {
        const q2 = lines[i].match(/^\s*>\s?(.*)$/)
        if (!q2) break
        buf.push(q2[1])
        i++
      }
      blocks.push({ type: 'quote', text: buf.join('\n') })
      continue
    }
    // pipe 表格：当前行以 | 开头且下一行是 | --- | 分隔行时收集表格
    if (/^\s*\|.*\|\s*$/.test(line) && i + 1 < lines.length && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1]) && lines[i + 1].includes('-')) {
      flush()
      const splitRow = ln => ln.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(c => c.trim().replace(/\\\|/g, '|'))
      const rows = [splitRow(line)]
      i += 2
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) { rows.push(splitRow(lines[i])); i++ }
      const width = Math.max(...rows.map(r => r.length))
      blocks.push({ type: 'table', rows: rows.map(r => Array.from({ length: width }, (_, k) => r[k] || '')) })
      continue
    }
    const bullet = line.match(/^\s*[-*+]\s+(.*)$/)
    if (bullet) {
      flush()
      blocks.push({ type: 'li', ordered: false, text: bullet[1] })
      i++
      continue
    }
    const ordered = line.match(/^\s*(\d+)[.)]\s+(.*)$/)
    if (ordered) {
      flush()
      blocks.push({ type: 'li', ordered: true, index: Number(ordered[1]), text: ordered[2] })
      i++
      continue
    }
    para.push(line.trim())
    i++
  }
  flush()
  return blocks
}

/* ───────────────────────── DOCX 生成 ───────────────────────── */

/** DOCX 排版模板：只影响 Word 文件的版式（页边距 / 行距 / 字体 / 首行缩进 / 对齐），不改 Markdown 导出。 */
export const DOCX_TEMPLATES = {
  standard: {
    id: 'standard', label: '标准文稿', desc: 'A4 · 页边距 2.54cm · 1.5 倍行距 · 正文宋体 12pt',
    latinFont: 'Calibri', headingFont: '黑体', headingBold: true, titleSize: 40, titleFont: '',
    sizes: { 1: 32, 2: 28, 3: 26, 4: 24, 5: 22, 6: 22 },
    spacing: { after: 120, line: 360 }, firstLine: false, bodyAlign: 'both',
    margins: { top: 1440, right: 1440, bottom: 1440, left: 1440 },
  },
  thesis: {
    id: 'thesis', label: '学位论文', desc: 'A4 · 上下 2.54cm、左 3cm、右 2.5cm · 1.5 倍行距 · 正文小四宋体 + 首行缩进 2 字符 · 黑体标题',
    latinFont: 'Times New Roman', headingFont: '黑体', headingBold: false, titleSize: 44, titleFont: '黑体',
    sizes: { 1: 32, 2: 30, 3: 28, 4: 24, 5: 24, 6: 24 },
    spacing: { after: 0, line: 360 }, firstLine: true, bodyAlign: 'both',
    margins: { top: 1440, right: 1418, bottom: 1440, left: 1701 },
  },
  manuscript: {
    id: 'manuscript', label: '投稿稿件', desc: 'A4 · 页边距 2.54cm · 2 倍行距 · 左对齐 · 正文宋体 / Times New Roman 12pt · 便于审稿批注',
    latinFont: 'Times New Roman', headingFont: '黑体', headingBold: true, titleSize: 36, titleFont: '黑体',
    sizes: { 1: 32, 2: 28, 3: 26, 4: 24, 5: 24, 6: 24 },
    spacing: { after: 240, line: 480 }, firstLine: false, bodyAlign: 'left',
    margins: { top: 1440, right: 1440, bottom: 1440, left: 1440 },
  },
}

/** 规范化导出排版选项；缺省 = 旧行为（标准文稿、无目录、无页码），保证历史调用与测试不变。 */
export function normalizeDocxLayout(layout) {
  const l = layout && typeof layout === 'object' ? layout : {}
  const template = DOCX_TEMPLATES[l.template] ? l.template : 'standard'
  return { template, toc: l.toc === true, pageNumbers: l.pageNumbers === true }
}

function escXml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function runsXml(text, base = {}, linkCtx = null) {
  const out = []
  for (const r of parseInline(text)) {
    const runOut = []
    const pieces = String(r.text == null ? '' : r.text).split(/(\[\[(?:fn|en):\d+\]\])/g)
    for (const piece of pieces) {
      if (!piece) continue
      const ref = /^\[\[(fn|en):(\d+)\]\]$/.exec(piece)
      if (ref) {
        const isNote = ref[1] === 'fn'
        const style = isNote ? 'FootnoteReference' : 'EndnoteReference'
        const tag = isNote ? 'footnoteReference' : 'endnoteReference'
        runOut.push(`<w:r><w:rPr><w:rStyle w:val="${style}"/></w:rPr><w:${tag} w:id="${Number(ref[2])}"/></w:r>`)
        continue
      }
      const bold = r.bold || base.bold
      const italic = r.italic || base.italic
      const code = r.code
      const strike = r.strike
      const linkStyle = r.href && linkCtx ? '<w:rStyle w:val="Hyperlink"/>' : ''
      runOut.push(
        '<w:r><w:rPr>' +
        linkStyle +
        `<w:rFonts w:ascii="${code ? 'Consolas' : (base.font || (linkCtx && linkCtx.latinFont) || 'Calibri')}" w:hAnsi="${code ? 'Consolas' : (base.font || (linkCtx && linkCtx.latinFont) || 'Calibri')}" w:eastAsia="宋体"/>` +
        (bold ? '<w:b/>' : '') +
        (italic ? '<w:i/>' : '') +
        (strike ? '<w:strike/>' : '') +
        (code ? '<w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/>' : '') +
        (base.size ? `<w:sz w:val="${base.size}"/><w:szCs w:val="${base.size}"/>` : '') +
        (base.color ? `<w:color w:val="${base.color}"/>` : '') +
        '</w:rPr>' +
        `<w:t xml:space="preserve">${escXml(piece)}</w:t></w:r>`
      )
    }
    const href = String(r.href || '').trim()
    if (href && linkCtx && /^(?:https?:\/\/|mailto:)/i.test(href) && runOut.length) {
      const rid = linkCtx.addLink(href)
      out.push(`<w:hyperlink r:id="${rid}">${runOut.join('')}</w:hyperlink>`)
    } else {
      out.push(runOut.join(''))
    }
  }
  return out.join('')
}

function pXml(inner, opts = {}) {
  const pPr = []
  if (opts.style) pPr.push(`<w:pStyle w:val="${opts.style}"/>`)
  if (opts.indentLeft) pPr.push(`<w:ind w:left="${opts.indentLeft}"/>`)
  if (opts.firstLine) pPr.push('<w:ind w:firstLineChars="200" w:firstLine="480"/>')
  if (opts.align) pPr.push(`<w:jc w:val="${opts.align}"/>`)
  if (opts.spacing) pPr.push(opts.spacing)
  return `<w:p>${pPr.length ? `<w:pPr>${pPr.join('')}</w:pPr>` : ''}${inner}</w:p>`
}

function lineBreakRuns(text, linkCtx = null) {
  const parts = String(text).split('\n')
  const out = []
  parts.forEach((part, idx) => {
    if (idx > 0) out.push('<w:r><w:br/></w:r>')
    out.push(runsXml(part, {}, linkCtx))
  })
  return out.join('')
}

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'

function stylesXml(layout) {
  const L = normalizeDocxLayout(layout)
  const T = DOCX_TEMPLATES[L.template]
  const heading = n => {
    const size = T.sizes[n] || 24
    const fonts = T.headingFont ? `<w:rFonts w:ascii="${T.latinFont}" w:hAnsi="${T.latinFont}" w:eastAsia="${T.headingFont}"/>` : ''
    const bold = T.headingBold ? '<w:b/>' : ''
    return `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="120"/><w:outlineLvl w:val="${n - 1}"/></w:pPr><w:rPr>${fonts}${bold}<w:sz w:val="${size}"/><w:szCs w:val="${size}"/></w:rPr></w:style>`
  }
  const defaultRFonts = `<w:rFonts w:ascii="${T.latinFont}" w:hAnsi="${T.latinFont}" w:eastAsia="宋体" w:cs="Times New Roman"/>`
  const defaultSpacing = `<w:spacing w:after="${T.spacing.after}" w:line="${T.spacing.line}" w:lineRule="auto"/>`
  const titleFonts = T.titleFont ? `<w:rFonts w:ascii="${T.latinFont}" w:hAnsi="${T.latinFont}" w:eastAsia="${T.titleFont}"/>` : ''
  const titleBold = T.headingBold || T.titleFont ? '<w:b/>' : '<w:b/>'
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="${W_NS}">
<w:docDefaults><w:rPrDefault><w:rPr>${defaultRFonts}<w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr>${defaultSpacing}</w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:jc w:val="center"/><w:spacing w:before="240" w:after="360"/></w:pPr><w:rPr>${titleFonts}${titleBold}<w:sz w:val="${T.titleSize}"/><w:szCs w:val="${T.titleSize}"/></w:rPr></w:style>
${[1, 2, 3, 4, 5, 6].map(heading).join('\n')}
<w:style w:type="paragraph" w:styleId="TOCHeading"><w:name w:val="TOC Heading"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:jc w:val="center"/><w:spacing w:before="240" w:after="240"/></w:pPr><w:rPr>${titleFonts}<w:b/><w:sz w:val="32"/><w:szCs w:val="32"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="TOC1"><w:name w:val="toc 1"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="60"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="Footer"><w:name w:val="footer"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="0"/></w:pPr><w:rPr><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:ind w:left="720"/><w:jc w:val="both"/></w:pPr><w:rPr><w:i/><w:color w:val="595959"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:ind w:left="720"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="FootnoteText"><w:name w:val="footnote text"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="0"/></w:pPr><w:rPr><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr></w:style>
<w:style w:type="character" w:styleId="FootnoteReference"><w:name w:val="footnote reference"/><w:rPr><w:vertAlign w:val="superscript"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="EndnoteText"><w:name w:val="endnote text"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="0"/></w:pPr><w:rPr><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr></w:style>
<w:style w:type="character" w:styleId="EndnoteReference"><w:name w:val="endnote reference"/><w:rPr><w:vertAlign w:val="superscript"/></w:rPr></w:style>
<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr></w:style>
</w:styles>`
}

function imageSize(buf) {
  try {
    if (buf.length > 24 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
      return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) }
    }
    if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8) {
      let i = 2
      while (i + 9 < buf.length) {
        if (buf[i] !== 0xff) { i++; continue }
        const marker = buf[i + 1]
        if (marker >= 0xc0 && marker <= 0xc3) return { w: buf.readUInt16BE(i + 7), h: buf.readUInt16BE(i + 5) }
        const len = buf.readUInt16BE(i + 2)
        if (len < 2) break
        i += 2 + len
      }
    }
  } catch { /* ignore */ }
  return { w: 4, h: 3 }
}

function drawingXml({ rid, docId, cx, cy, name }) {
  const safe = escXml(name || '图片')
  return `<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${docId}" name="Picture ${docId}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${docId}" name="${safe}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`
}

function tableXml(rows, linkCtx = null) {
  const list = Array.isArray(rows) ? rows.filter(r => Array.isArray(r) && r.length) : []
  if (!list.length) return ''
  const cols = Math.max(...list.map(r => r.length))
  const total = 9026
  const colW = Math.floor(total / cols)
  const border = '<w:tblBorders><w:top w:val="single" w:sz="4" w:space="0" w:color="808080"/><w:left w:val="single" w:sz="4" w:space="0" w:color="808080"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="808080"/><w:right w:val="single" w:sz="4" w:space="0" w:color="808080"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="808080"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="808080"/></w:tblBorders>'
  const grid = Array.from({ length: cols }, () => `<w:gridCol w:w="${colW}"/>`).join('')
  const body = list.map((r, ri) => `<w:tr>${Array.from({ length: cols }, (_, ci) => {
    const header = ri === 0
    const shade = header ? '<w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/>' : ''
    return `<w:tc><w:tcPr><w:tcW w:w="${colW}" w:type="dxa"/>${shade}</w:tcPr>${pXml(runsXml(String(r[ci] || ''), { bold: header }, linkCtx), { style: 'Normal', align: 'left', spacing: '<w:spacing w:after="0"/>' })}</w:tc>`
  }).join('')}</w:tr>`).join('')
  return `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/>${border}</w:tblPr><w:tblGrid>${grid}</w:tblGrid>${body}</w:tbl>`
}

function documentXml({ title, docTitle, chapters, formatted, references, noteStyle, images, formattedComments, report, exportMeta, layout }) {
  const body = []
  const embedded = []
  const ctx = createAcademicContext(chapters)
  const ns = noteStyle === 'endnote' ? 'endnote' : 'footnote'
  const L = normalizeDocxLayout(layout)
  const T = DOCX_TEMPLATES[L.template]
  const markerFor = (style, id) => `[[${style === 'footnote' ? 'fn' : 'en'}:${id}]]`
  const linkCtx = {
    latinFont: T.latinFont,
    links: [],
    addLink(target) {
      const id = `rIdL${this.links.length + 1}`
      this.links.push({ id, target })
      return id
    },
  }
  // docTitle 显式传空字符串表示节选 / 单章导出不带文稿题名；旧调用未传 docTitle 时沿用 title
  const titleText = docTitle === undefined ? title : docTitle
  if (titleText) {
    body.push(pXml(runsXml(titleText, { bold: true, size: T.titleSize, font: T.titleFont ? T.latinFont : undefined }, linkCtx), { style: 'Title' }))
  }
  if (L.toc) {
    // 自动目录：插入 Word 的 TOC 域（打开后右键 → 更新域即可生成带页码的目录）；占位文字提示用户如何更新
    body.push(pXml(runsXml('目录', {}, linkCtx), { style: 'TOCHeading' }))
    body.push('<w:p><w:pPr><w:pStyle w:val="TOC1"/></w:pPr><w:r><w:fldChar w:fldCharType="begin" w:dirty="true"/></w:r><w:r><w:instrText xml:space="preserve"> TOC \\o "1-3" \\h \\z \\u </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>（在 Word 中右键此处 →「更新域」生成目录）</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>')
    body.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>')
  }
  let chapterIndex = 0
  for (const { node, depth } of flattenOutline(chapters || [])) {
    const level = Math.min(6, depth + 1)
    const headingRuns = runsXml(node.title, {}, linkCtx)
    if (exportMeta) {
      // 回导书签：Word 修改正文后通常仍保留；书签名固定前缀 _wd_ch_，后接章节 id
      const bookmark = `_wd_ch_${String(node.id).replace(/[^\w-]/g, '_').slice(0, 32)}`
      const bid = 100 + chapterIndex
      body.push(`<w:p><w:pPr><w:pStyle w:val="Heading${level}"/></w:pPr><w:bookmarkStart w:id="${bid}" w:name="${escXml(bookmark)}"/>${headingRuns}<w:bookmarkEnd w:id="${bid}"/></w:p>`)
    } else {
      body.push(pXml(headingRuns, { style: `Heading${level}` }))
    }
    chapterIndex++
    const raw = String(formatted.get(node.id) ?? node.draft ?? '')
    const figureMarker = (seq, caption, fileId) => {
      const img = fileId && images && images.get(fileId)
      if (!img && fileId) ctx.stats.missingFigures.push({ fileId, caption })
      if (img && img.data) {
        const relId = `rIdImg${embedded.length + 1}`
        embedded.push({ rid: relId, data: img.data, ext: img.ext || 'png', mime: img.mime || '', name: img.name || caption || `figure${seq}` })
        return `@@WD_FIGURE:${embedded.length - 1}:${seq}:${Buffer.from(caption).toString('base64')}@@`
      }
      return `**图 ${seq}**　${caption}`
    }
    const md = transformAcademicMarkdown(raw, node, ctx, { noteStyle: ns, markerFor, figureMarker, formattedComments }).text.trim()
    if (!md) continue
    for (const block of parseBlocks(md)) {
      const figM = /^@@WD_FIGURE:(\d+):(\d+):([A-Za-z0-9+/=]+)@@$/.exec(String(block.text || '').trim())
      if (figM) {
        const item = embedded[Number(figM[1])]
        const caption = Buffer.from(figM[3] || '', 'base64').toString('utf8')
        if (item) {
          const dim = imageSize(item.data)
          const maxW = 5029200
          const ratio = dim.h > 0 && dim.w > 0 ? dim.h / dim.w : 0.75
          const cx = maxW
          const cy = Math.min(Math.round(maxW * ratio), Math.round(maxW * 1.25))
          body.push(drawingXml({ rid: item.rid, docId: embedded.indexOf(item) + 1, cx, cy, name: item.name }))
        }
        body.push(pXml(runsXml(`图 ${figM[2]}　${caption}`, {}, linkCtx), { style: 'Normal', align: 'center' }))
        continue
      }
      if (block.type === 'table') {
        body.push(tableXml(block.rows, linkCtx))
      } else if (block.type === 'h') {
        const lv = Math.min(6, block.level)
        body.push(pXml(runsXml(block.text, {}, linkCtx), { style: `Heading${lv}` }))
      } else if (block.type === 'quote') {
        body.push(pXml(lineBreakRuns(block.text, linkCtx), { style: 'Quote' }))
      } else if (block.type === 'li') {
        const prefix = block.ordered ? `${block.index}. ` : '• '
        body.push(pXml(runsXml(prefix + block.text, {}, linkCtx), { style: 'ListParagraph' }))
      } else if (block.type === 'code') {
        for (const line of block.text.split('\n')) {
          body.push(pXml(runsXml('`' + (line || ' ') + '`', {}, linkCtx), { style: 'Normal' }))
        }
      } else if (/^\**表\s*\d+\**/.test(String(block.text || '').trim())) {
        body.push(pXml(runsXml(String(block.text || '').trim(), {}, linkCtx), { style: 'Normal', align: 'center' }))
      } else {
        body.push(pXml(lineBreakRuns(block.text, linkCtx), { style: 'Normal', align: T.bodyAlign, firstLine: T.firstLine }))
      }
    }
  }
  if (references && references.length) {
    body.push(pXml(runsXml('参考文献', {}, linkCtx), { style: 'Heading1' }))
    for (const ref of references) {
      body.push(pXml(runsXml(ref, {}, linkCtx), { style: 'Normal' }))
    }
  }
  const M = T.margins
  const footerRef = L.pageNumbers ? '<w:footerReference w:type="default" r:id="rIdFooter1"/>' : ''
  const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="${W_NS}" xmlns:r="${R_NS}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><w:body>${body.join('')}<w:sectPr>${footerRef}<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="${M.top}" w:right="${M.right}" w:bottom="${M.bottom}" w:left="${M.left}" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`
  if (report) Object.assign(report, {
    unresolvedXrefs: ctx.stats.unresolvedXrefs.slice(),
    missingImages: ctx.stats.missingFigures.slice(),
    figureCount: ctx.figures.length,
    tableCaptionCount: ctx.tableCaptions.length,
    noteCount: ctx.notes.length,
  })
  return { xml, notes: ctx.notes, noteStyle: ns, embedded, links: linkCtx.links }
}

function notesPartXml(notes, kind) {
  const isEnd = kind === 'endnote'
  const root = isEnd ? 'endnotes' : 'footnotes'
  const item = isEnd ? 'endnote' : 'footnote'
  const refTag = isEnd ? 'endnoteRef' : 'footnoteRef'
  const textStyle = isEnd ? 'EndnoteText' : 'FootnoteText'
  const items = (notes || []).filter(n => (n.kind === 'endnote') === isEnd)
  const parts = [
    `<w:${item} w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:${item}>`,
    `<w:${item} w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:${item}>`,
  ]
  for (const n of items) {
    parts.push(`<w:${item} w:id="${Number(n.id)}"><w:p><w:pPr><w:pStyle w:val="${textStyle}"/></w:pPr><w:r><w:rPr><w:rStyle w:val="${isEnd ? 'EndnoteReference' : 'FootnoteReference'}"/></w:rPr><w:${refTag}/></w:r><w:r><w:t xml:space="preserve"> ${escXml(String(n.body || '').replace(/\n+/g, ' '))}</w:t></w:r></w:p></w:${item}>`)
  }
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:${root} xmlns:w="${W_NS}">${parts.join('')}</w:${root}>`
}

/* zip (store method) */
const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function zipStore(files) {
  const chunks = []
  const central = []
  let offset = 0
  for (const f of files) {
    const nameBuf = Buffer.from(f.name, 'utf8')
    const data = Buffer.isBuffer(f.data) ? f.data : Buffer.from(f.data, 'utf8')
    const crc = crc32(data)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x0800, 6)
    local.writeUInt16LE(0, 8)
    local.writeUInt16LE(0, 10)
    local.writeUInt16LE(0, 12)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(data.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(nameBuf.length, 26)
    local.writeUInt16LE(0, 28)
    chunks.push(local, nameBuf, data)

    const cd = Buffer.alloc(46)
    cd.writeUInt32LE(0x02014b50, 0)
    cd.writeUInt16LE(20, 4)
    cd.writeUInt16LE(20, 6)
    cd.writeUInt16LE(0x0800, 8)
    cd.writeUInt16LE(0, 10)
    cd.writeUInt16LE(0, 12)
    cd.writeUInt16LE(0, 14)
    cd.writeUInt32LE(crc, 16)
    cd.writeUInt32LE(data.length, 20)
    cd.writeUInt32LE(data.length, 24)
    cd.writeUInt16LE(nameBuf.length, 28)
    cd.writeUInt16LE(0, 30)
    cd.writeUInt16LE(0, 32)
    cd.writeUInt16LE(0, 34)
    cd.writeUInt16LE(0, 36)
    cd.writeUInt32LE(0, 38)
    cd.writeUInt32LE(offset, 42)
    central.push(cd, nameBuf)
    offset += local.length + nameBuf.length + data.length
  }
  const centralBuf = Buffer.concat(central)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(0, 4)
  eocd.writeUInt16LE(0, 6)
  eocd.writeUInt16LE(files.length, 8)
  eocd.writeUInt16LE(files.length, 10)
  eocd.writeUInt32LE(centralBuf.length, 12)
  eocd.writeUInt32LE(offset, 16)
  eocd.writeUInt16LE(0, 20)
  return Buffer.concat([...chunks, centralBuf, eocd])
}

function customPropsXml(meta) {
  const payload = escXml(JSON.stringify(meta))
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><property fmtid="{D5CDD505-2E9C-101B-9397-08002B2CF9AE}" pid="2" name="wd_export_meta"><vt:lpwstr>${payload}</vt:lpwstr></property></Properties>`
}

function footerXml() {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:ftr xmlns:w="${W_NS}"><w:p><w:pPr><w:pStyle w:val="Footer"/><w:jc w:val="center"/></w:pPr><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p></w:ftr>`
}

export function buildDocx({ title, docTitle, chapters, formatted, references, noteStyle, images, formattedComments, report, exportMeta, layout }) {
  const L = normalizeDocxLayout(layout)
  const doc = documentXml({ title, docTitle, chapters, formatted, references, noteStyle, images, formattedComments, report, exportMeta, layout: L })
  const embedded = doc.embedded || []
  const links = doc.links || []
  const imgExts = [...new Set(embedded.map(x => x.ext))]
  const imgContentTypes = []
  for (const ext of imgExts) {
    const ct = ext === 'jpg' ? 'jpeg' : ext
    imgContentTypes.push(`<Default Extension="${ext}" ContentType="image/${ct}"/>`)
  }
  const customType = exportMeta ? '\n<Override PartName="/docProps/custom.xml" ContentType="application/vnd.openxmlformats-officedocument.custom-properties+xml"/>' : ''
  const footerType = L.pageNumbers ? '\n<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>' : ''
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
<Override PartName="/word/footnotes.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml"/>
<Override PartName="/word/endnotes.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.endnotes+xml"/>${customType}${footerType}
${imgContentTypes.join('\n')}
</Types>`
  const customRel = exportMeta ? '\n<Relationship Id="rIdCustom" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/custom-properties" Target="docProps/custom.xml"/>' : ''
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>${customRel}
</Relationships>`
  const docRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footnotes" Target="footnotes.xml"/>
<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/endnotes" Target="endnotes.xml"/>${L.pageNumbers ? '\n<Relationship Id="rIdFooter1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>' : ''}
${embedded.map(x => `<Relationship Id="${x.rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image${embedded.indexOf(x) + 1}.${x.ext}"/>`).join('\n')}
${links.map(x => `<Relationship Id="${x.id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${escXml(x.target)}" TargetMode="External"/>`).join('\n')}
</Relationships>`
  const files = [
    { name: '[Content_Types].xml', data: contentTypes },
    { name: '_rels/.rels', data: rels },
    { name: 'word/document.xml', data: doc.xml },
    { name: 'word/styles.xml', data: stylesXml(L) },
    { name: 'word/footnotes.xml', data: notesPartXml(doc.notes, 'footnote') },
    { name: 'word/endnotes.xml', data: notesPartXml(doc.notes, 'endnote') },
    { name: 'word/_rels/document.xml.rels', data: docRels },
    ...embedded.map((x, idx) => ({ name: `word/media/image${idx + 1}.${x.ext}`, data: x.data })),
  ]
  if (L.pageNumbers) files.push({ name: 'word/footer1.xml', data: footerXml() })
  if (exportMeta) files.push({ name: 'docProps/custom.xml', data: customPropsXml(exportMeta) })
  return zipStore(files)
}
