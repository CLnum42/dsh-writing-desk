import { decodeXml, splitHeadingLine, normSpace, normalizeMeta } from './export-meta.js'
import { richSafeHref } from './shared/rich-text.js'
import { readZip } from './files.js'
import { ommlXmlToLatex, canonicalMathTex } from './assets/math-omml.bundle.mjs'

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

