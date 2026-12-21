/*
 * 富文本编辑器粘贴插件：统一处理外部粘贴（纯文字 / Word·网页富文本 / 图片 /
 * Markdown 表格 / Word 表格 / Excel 表格）。写作台内部复制（带 data-pm-slice）
 * 不拦截，继续交给 ProseMirror 默认路径和 clipboardPlugin 处理引用/注释。
 */
import { DOMParser as PMDOMParser, Fragment, Slice } from 'prosemirror-model'
import { Plugin, Selection, TextSelection } from 'prosemirror-state'
import { isInTable, TableMap, selectedRect } from 'prosemirror-tables'
import { richSchema } from './schema.js'
import { normalizeRichDoc, markdownToRichDoc, richSafeHref } from '../shared/rich-text.js'
import { parsePastedPlainText, normalizePasteText } from '../shared/paste-format.js'

const REMOVE_TAGS = new Set([
  'style', 'script', 'meta', 'link', 'title', 'noscript', 'template', 'iframe', 'object',
  'embed', 'svg', 'canvas', 'head', 'audio', 'video', 'map', 'area', 'base', 'param',
  'input', 'button', 'select', 'option', 'textarea', 'form',
])
const INLINE_TAGS = new Set([
  'span', 'font', 'u', 'ins', 's', 'strike', 'del', 'sub', 'sup', 'small', 'big', 'mark',
  'label', 'abbr', 'cite', 'dfn', 'kbd', 'samp', 'var', 'time', 'q', 'bdi', 'bdo', 'wbr',
])
const BLOCK_TAGS = new Set([
  'p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'blockquote', 'pre',
  'table', 'hr', 'section', 'article', 'header', 'footer', 'main', 'figure', 'figcaption',
  'center', 'address', 'dl', 'dt', 'dd', 'fieldset', 'details', 'summary',
])
const SAFE_ALIGNS = new Set(['left', 'center', 'right'])

function clampSpan(v, min, max) {
  const n = Math.round(Number(v) || 0)
  if (!Number.isFinite(n)) return 1
  return Math.max(min, Math.min(max, n))
}

function cleanAlign(v) {
  const s = String(v || '').trim().toLowerCase()
  if (s === 'center') return 'center'
  if (s === 'right' || s === 'end') return 'right'
  if (s === 'left' || s === 'start') return 'left'
  return ''
}

function isHiddenElement(el) {
  if (!el || el.nodeType !== 1) return false
  if (el.hasAttribute && el.hasAttribute('hidden')) return true
  if (el.getAttribute && String(el.getAttribute('aria-hidden') || '') === 'true' && !el.querySelector?.('math')) return true
  const style = el.getAttribute ? String(el.getAttribute('style') || '') : ''
  return /display\s*:\s*none|visibility\s*:\s*hidden|mso-hide\s*:\s*all/i.test(style)
}

function normalizeDomText(raw) {
  return String(raw == null ? '' : raw)
    .replace(/\u00a0/g, ' ')
    .replace(/[\u200b\u2060\ufeff]/g, '')
}

function appendTextNode(dest, doc, raw, inlineContext) {
  let t = normalizeDomText(raw)
  if (!t) return
  const onlyWs = /^[ \t\r\n]+$/.test(t)
  if (onlyWs) {
    if (!inlineContext) return
    t = ' '
  } else {
    t = t.replace(/[ \t\r\n]+/g, ' ')
  }
  const last = dest.lastChild
  if (last && last.nodeType === 3) {
    last.nodeValue += t
    return
  }
  dest.appendChild(doc.createTextNode(t))
}

function appendSanitizedChildren(src, dest, doc, inlineContext) {
  for (const ch of Array.from(src.childNodes || [])) sanitizeNodeInto(ch, dest, doc, inlineContext)
}

function sanitizeBlockContainer(src, dest, doc) {
  let run = []
  const flushRun = () => {
    if (!run.length) return
    const p = doc.createElement('p')
    for (const n of run) sanitizeNodeInto(n, p, doc, true)
    if (p.textContent.trim() !== '' || p.querySelector('br,hr,img')) dest.appendChild(p)
    run = []
  }
  for (const ch of Array.from(src.childNodes || [])) {
    if (ch.nodeType === 1 && BLOCK_TAGS.has(String(ch.tagName || '').toLowerCase())) {
      flushRun()
      sanitizeNodeInto(ch, dest, doc, false)
    } else {
      run.push(ch)
    }
  }
  flushRun()
}

function appendListChild(listEl, child, doc) {
  if (child.nodeType === 8) return
  if (child.nodeType === 3) return
  if (child.nodeType !== 1) return
  const tag = String(child.tagName || '').toLowerCase()
  if (tag === 'li') {
    const li = doc.createElement('li')
    sanitizeBlockContainer(child, li, doc)
    if (li.textContent.trim() !== '' || li.querySelector('br,ul,ol')) listEl.appendChild(li)
    return
  }
  if (tag === 'ul' || tag === 'ol') {
    const li = doc.createElement('li')
    sanitizeNodeInto(child, li, doc, false)
    if (li.childNodes.length) listEl.appendChild(li)
    return
  }
  // Word 偶尔把 <p> 直接塞进列表容器：兜底包成 li
  const p = doc.createElement('p')
  const fake = doc.createElement('div')
  sanitizeNodeInto(child, fake, doc, false)
  for (const n of Array.from(fake.childNodes)) p.appendChild(n)
  if (p.textContent.trim() !== '') {
    const li = doc.createElement('li')
    li.appendChild(p)
    listEl.appendChild(li)
  }
}

function flattenTableText(tableEl, dest, doc) {
  const rows = collectTableRows(tableEl)
  for (const tr of rows) {
    const cells = Array.from(tr.children || []).filter(c => {
      const t = String(c.tagName || '').toLowerCase()
      return t === 'td' || t === 'th'
    })
    const text = cells.map(c => normalizeDomText(c.textContent).replace(/\s+/g, ' ').trim()).filter(Boolean).join('  ')
    if (text) {
      const p = doc.createElement('p')
      p.appendChild(doc.createTextNode(text))
      dest.appendChild(p)
    }
  }
}

function sanitizeNodeInto(src, dest, doc, inlineContext) {
  if (!src) return
  if (src.nodeType === 3) {
    appendTextNode(dest, doc, src.nodeValue, !!inlineContext)
    return
  }
  if (src.nodeType !== 1) return
  const tag = String(src.tagName || '').toLowerCase()
  if (REMOVE_TAGS.has(tag) || tag.startsWith('o:') || tag.startsWith('w:') || tag.startsWith('m:')) return
  if (isHiddenElement(src)) return

  if (tag === 'img') {
    const alt = normalizeDomText(src.getAttribute('alt') || '').trim()
    if (alt) dest.appendChild(doc.createTextNode(alt))
    return
  }
  if (tag === 'pre') {
    const pre = doc.createElement('pre')
    pre.textContent = normalizePasteText(src.textContent || '').replace(/\u00a0/g, ' ')
    dest.appendChild(pre)
    return
  }
  if (tag === 'br' || tag === 'hr') {
    dest.appendChild(doc.createElement(tag))
    return
  }
  if (tag === 'a') {
    const href = richSafeHref(src.getAttribute('href') || '')
    if (href) {
      const a = doc.createElement('a')
      a.setAttribute('href', href)
      appendSanitizedChildren(src, a, doc, true)
      if (a.textContent.trim() !== '' || a.querySelector('br')) dest.appendChild(a)
    } else {
      appendSanitizedChildren(src, dest, doc, inlineContext)
    }
    return
  }
  if (tag === 'strong' || tag === 'b') {
    const el = doc.createElement('strong')
    appendSanitizedChildren(src, el, doc, true)
    if (el.textContent.trim() !== '' || el.querySelector('br')) dest.appendChild(el)
    return
  }
  if (tag === 'em' || tag === 'i') {
    const el = doc.createElement('em')
    appendSanitizedChildren(src, el, doc, true)
    if (el.textContent.trim() !== '' || el.querySelector('br')) dest.appendChild(el)
    return
  }
  if (tag === 'code') {
    const el = doc.createElement('code')
    appendSanitizedChildren(src, el, doc, true)
    if (el.textContent.trim() !== '') dest.appendChild(el)
    return
  }
  if (/^h[1-6]$/.test(tag)) {
    const level = Math.min(4, Number(tag.slice(1)) || 1)
    const h = doc.createElement(`h${level}`)
    appendSanitizedChildren(src, h, doc, true)
    if (h.textContent.trim() !== '') dest.appendChild(h)
    return
  }
  if (tag === 'p') {
    const p = doc.createElement('p')
    appendSanitizedChildren(src, p, doc, true)
    if (p.textContent.trim() !== '' || p.querySelector('br,hr,img')) dest.appendChild(p)
    return
  }
  if (tag === 'ul' || tag === 'ol') {
    const list = doc.createElement(tag)
    if (tag === 'ol') {
      const start = Math.round(Number(src.getAttribute('start')) || 0)
      if (start > 1) list.setAttribute('start', String(Math.min(start, 100000)))
    }
    for (const ch of Array.from(src.childNodes || [])) appendListChild(list, ch, doc)
    if (list.querySelector('li')) dest.appendChild(list)
    return
  }
  if (tag === 'li' || tag === 'blockquote') {
    const el = doc.createElement(tag)
    sanitizeBlockContainer(src, el, doc)
    if (el.textContent.trim() !== '' || el.querySelector('br,ul,ol')) dest.appendChild(el)
    return
  }
  if (tag === 'table') {
    flattenTableText(src, dest, doc)
    return
  }
  if (tag === 'figure' || tag === 'figcaption' || tag === 'dl' || tag === 'dt' || tag === 'dd' || tag === 'details' || tag === 'summary' || tag === 'section' || tag === 'article' || tag === 'header' || tag === 'footer' || tag === 'main' || tag === 'div' || tag === 'center' || tag === 'address' || tag === 'fieldset') {
    sanitizeBlockContainer(src, dest, doc)
    return
  }
  if (tag === 'td' || tag === 'th' || tag === 'tr' || tag === 'tbody' || tag === 'thead' || tag === 'tfoot') {
    sanitizeBlockContainer(src, dest, doc)
    return
  }
  if (INLINE_TAGS.has(tag)) {
    appendSanitizedChildren(src, dest, doc, inlineContext)
    return
  }
  // 其余未知标签：按容器语义处理，保证不丢文字
  sanitizeBlockContainer(src, dest, doc)
}

function collectTableRows(tableEl) {
  const rows = []
  const walk = el => {
    for (const ch of Array.from(el.children || [])) {
      const tag = String(ch.tagName || '').toLowerCase()
      if (tag === 'tr') rows.push(ch)
      else if (tag === 'thead' || tag === 'tbody' || tag === 'tfoot') walk(ch)
    }
  }
  walk(tableEl)
  return rows
}

function cellAlignFromDom(cell) {
  const raw = cell.getAttribute('align') || ''
  let a = cleanAlign(raw)
  if (a) return a
  const st = String(cell.getAttribute('style') || '')
  const m = /text-align\s*:\s*([a-z-]+)/i.exec(st)
  if (m) a = cleanAlign(m[1])
  return a
}

function isJsonEmptyParagraph(json) {
  if (!json || json.type !== 'paragraph') return false
  const content = Array.isArray(json.content) ? json.content : []
  if (!content.length) return true
  return content.every(n => n && n.type === 'text' && !String(n.text || '').trim())
}

function pmBlocksFromDomNode(node, doc) {
  const box = doc.createElement('div')
  if (node.nodeType === 1 && ['td', 'th', 'li'].includes(String(node.tagName || '').toLowerCase())) {
    sanitizeBlockContainer(node, box, doc)
  } else {
    sanitizeNodeInto(node, box, doc, false)
  }
  const out = []
  try {
    const parsed = PMDOMParser.fromSchema(richSchema).parse(box)
    parsed.forEach(child => {
      const json = child.toJSON()
      if (!isJsonEmptyParagraph(json)) out.push(json)
    })
  } catch { /* ignore */ }
  if (!out.length) {
    const text = normalizeDomText(node.textContent || '').replace(/\s+/g, ' ').trim()
    if (text) out.push({ type: 'paragraph', content: [{ type: 'text', text }] })
  }
  return out.length ? out : [{ type: 'paragraph' }]
}

function tableJsonFromDom(tableEl, doc) {
  const trs = collectTableRows(tableEl)
  const rows = []
  for (const tr of trs) {
    const cells = Array.from(tr.children || []).filter(c => {
      const t = String(c.tagName || '').toLowerCase()
      return t === 'td' || t === 'th'
    })
    if (!cells.length) continue
    const rowParent = tr.parentElement && String(tr.parentElement.tagName || '').toLowerCase()
    const rowCells = []
    for (const cell of cells) {
      const tag = String(cell.tagName || '').toLowerCase()
      const header = tag === 'th' || rowParent === 'thead'
      const colspan = clampSpan(cell.getAttribute('colspan'), 1, 50)
      const rowspan = clampSpan(cell.getAttribute('rowspan'), 1, 100)
      const align = cellAlignFromDom(cell)
      const content = pmBlocksFromDomNode(cell, doc)
      rowCells.push({
        type: header ? 'table_header' : 'table_cell',
        attrs: { colspan, rowspan, colwidth: null, ...(align ? { align } : {}) },
        content,
      })
    }
    rows.push({ type: 'table_row', content: rowCells })
  }
  if (!rows.length) return null
  return { type: 'table', content: rows }
}

function blocksFromClipboardHtml(html) {
  if (!html || typeof DOMParser === 'undefined') return []
  let root = null
  try { root = new DOMParser().parseFromString(html, 'text/html') } catch { return [] }
  const body = root && root.body
  if (!body) return []
  const doc = document
  const blocks = []
  let run = []
  const flushRun = () => {
    if (!run.length) return
    const box = doc.createElement('div')
    for (const n of run) sanitizeNodeInto(n, box, doc, false)
    try {
      const parsed = PMDOMParser.fromSchema(richSchema).parse(box)
      parsed.forEach(child => {
        const json = child.toJSON()
        if (!isJsonEmptyParagraph(json)) blocks.push(json)
      })
    } catch { /* ignore */ }
    run = []
  }
  const visit = node => {
    if (!node) return
    if (node.nodeType === 1) {
      const tag = String(node.tagName || '').toLowerCase()
      if (tag === 'table') {
        flushRun()
        const tj = tableJsonFromDom(node, doc)
        if (tj) blocks.push(tj)
        return
      }
      if (!REMOVE_TAGS.has(tag) && node.querySelector && node.querySelector('table')) {
        for (const ch of Array.from(node.childNodes || [])) visit(ch)
        return
      }
    }
    run.push(node)
  }
  for (const ch of Array.from(body.childNodes || [])) visit(ch)
  flushRun()
  return blocks
}

/* ── 纯文字 / Markdown 表格 / TSV → JSON blocks ── */

function plainInlineNodes(text) {
  const s = normalizePasteText(text)
  if (!s) return []
  const lines = s.split('\n')
  const nodes = []
  lines.forEach((ln, i) => {
    if (i > 0) nodes.push({ type: 'hard_break' })
    if (ln) nodes.push({ type: 'text', text: ln })
  })
  return nodes
}

function markdownInlineNodes(text) {
  const s = normalizePasteText(text)
  if (!s) return []
  try {
    const doc = normalizeRichDoc(markdownToRichDoc(s))
    const nodes = []
    let first = true
    for (const block of doc.content || []) {
      if (block.type !== 'paragraph' && block.type !== 'heading') continue
      if (!first) nodes.push({ type: 'hard_break' })
      for (const n of block.content || []) nodes.push(n)
      first = false
    }
    if (nodes.length) return nodes
  } catch { /* fall through */ }
  return plainInlineNodes(s)
}

function tableJsonFromParsed(parsed) {
  const rows = Array.isArray(parsed.rows) ? parsed.rows : []
  if (!rows.length) return null
  const width = Math.max(...rows.map(r => r.length), 1)
  const headerRows = Math.max(0, Number(parsed.headerRows) || 0)
  return {
    type: 'table',
    content: rows.map((row, ri) => ({
      type: 'table_row',
      content: Array.from({ length: width }, (_, ci) => {
        const header = ri < headerRows
        const text = row[ci] == null ? '' : String(row[ci])
        const inline = parsed.format === 'markdown' ? markdownInlineNodes(text) : plainInlineNodes(text)
        const align = cleanAlign(parsed.aligns && parsed.aligns[ci])
        return {
          type: header ? 'table_header' : 'table_cell',
          attrs: { colspan: 1, rowspan: 1, colwidth: null, ...(align ? { align } : {}) },
          content: [{ type: 'paragraph', ...(inline.length ? { content: inline } : {}) }],
        }
      }),
    })),
  }
}

function blocksFromParsedText(parsed) {
  const out = []
  for (const b of parsed.blocks || []) {
    if (!b) continue
    if (b.type === 'table') {
      const t = tableJsonFromParsed(b)
      if (t) out.push(t)
      continue
    }
    if (b.type === 'text') {
      const text = normalizePasteText(b.text)
      const paras = text.split(/\n{2,}/)
      for (const para of paras) {
        if (para === '') continue
        const lines = para.split('\n')
        const content = []
        lines.forEach((ln, i) => {
          if (i > 0) content.push({ type: 'hard_break' })
          if (ln !== '') content.push({ type: 'text', text: ln })
        })
        out.push({ type: 'paragraph', ...(content.length ? { content } : {}) })
      }
    }
  }
  return out
}

/* ── 剪贴板图片 ── */

function clipboardImageFiles(cd) {
  const files = []
  const push = f => {
    if (!f) return
    if (!f.type || !/^image\//i.test(f.type)) return
    if (files.some(x => x.name === f.name && x.size === f.size)) return
    files.push(f)
  }
  try {
    if (cd.files && cd.files.length) for (const f of Array.from(cd.files)) push(f)
  } catch { /* ignore */ }
  if (!files.length) {
    try {
      if (cd.items && cd.items.length) {
        for (const it of Array.from(cd.items)) {
          if (it && it.kind === 'file' && /^image\//i.test(it.type || '')) push(it.getAsFile())
        }
      }
    } catch { /* ignore */ }
  }
  return files
}

function dataUriToFile(dataUri, idx) {
  try {
    const m = /^data:(image\/[a-zA-Z0-9.+-]+);base64,([\s\S]+)$/.exec(dataUri)
    if (!m) return null
    const mime = m[1].toLowerCase()
    if (!/^image\/(png|jpeg|jpg|webp)$/.test(mime)) return null
    const bin = atob(m[2].replace(/\s+/g, ''))
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    const ext = mime.includes('png') ? 'png' : mime.includes('webp') ? 'webp' : 'jpg'
    const name = `粘贴图片${idx ? '-' + idx : ''}.${ext}`
    return new File([bytes], name, { type: mime })
  } catch { return null }
}

function extractHtmlDataImages(html) {
  const files = []
  const re = /<img\b[^>]*\bsrc\s*=\s*["'](data:image\/[a-zA-Z0-9.+-]+;base64,[^"']+)["'][^>]*>/gi
  let m
  let idx = 0
  while ((m = re.exec(html))) {
    const f = dataUriToFile(m[1], idx)
    if (f) { files.push(f); idx++ }
  }
  return files
}

function htmlHasOnlyImages(html) {
  if (!html) return false
  if (/<table[\s>]/i.test(html)) return false
  const withoutImgs = html
    .replace(/<img\b[^>]*>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
  const text = withoutImgs.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/gi, ' ').trim()
  if (text) return false
  return /<img\b/i.test(html)
}

function htmlHasMeaningfulStructure(html) {
  if (!html) return false
  return /<(table|ul|ol|li|h[1-6]|blockquote|pre|strong|b|em|i|a|p|div)\b/i.test(html)
}

function caretAfterBlock(tr, pos) {
  try {
    const doc = tr.doc
    const max = doc.content.size
    const p = Math.max(0, Math.min(pos, max))
    const next = p < max ? doc.nodeAt(p) : null
    if (!next) {
      tr.insert(p, richSchema.nodes.paragraph.create())
      return TextSelection.create(tr.doc, p + 1)
    }
    if (next.isTextblock) return TextSelection.create(tr.doc, p + 1)
    if (next.isAtom || next.isLeaf) {
      tr.insert(p, richSchema.nodes.paragraph.create())
      return TextSelection.create(tr.doc, p + 1)
    }
    let inner = -1
    next.descendants((child, rel) => {
      if (inner >= 0) return false
      if (child.isTextblock) { inner = p + 1 + rel + 1; return false }
      return true
    })
    if (inner >= 0 && inner <= tr.doc.content.size) {
      try { return TextSelection.create(tr.doc, inner) } catch { /* ignore */ }
    }
    tr.insert(p, richSchema.nodes.paragraph.create())
    return TextSelection.create(tr.doc, p + 1)
  } catch { return null }
}

function newTableCaptionNode() {
  const id = 'tbl_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
  return richSchema.nodes.table_caption.create({ id, caption: '' })
}

function withTableCaptions(nodes) {
  const out = []
  for (const n of nodes) {
    if (n.type.name === 'table') {
      const prev = out[out.length - 1]
      if (!prev || prev.type.name !== 'table_caption') out.push(newTableCaptionNode())
    }
    out.push(n)
  }
  return out
}

export function insertPastedBlocks(view, blocks) {
  if (!view || !view.state || !blocks || !blocks.length) return false
  const rawNodes = []
  for (const json of blocks) {
    try {
      const node = richSchema.nodeFromJSON(json)
      if (node) rawNodes.push(node)
    } catch { /* skip invalid */ }
  }
  if (!rawNodes.length) return false
  // 每张粘贴进来的表格都自动配一个空表题槽位（位于表格正上方）
  const nodes = withTableCaptions(rawNodes)
  const state = view.state
  const tr = state.tr
  const inTbl = isInTable(state)
  const tables = []
  const others = []
  if (inTbl) {
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i]
      if (n.type.name === 'table_caption' && nodes[i + 1] && nodes[i + 1].type.name === 'table') {
        tables.push(n, nodes[i + 1])
        i++
        continue
      }
      if (n.type.name === 'table') { tables.push(n); continue }
      others.push(n)
    }
  } else {
    others.push(...nodes)
  }
  const insertNodeList = list => {
    if (!list.length) return
    if (list.length === 1 && list[0].type.name === 'paragraph') {
      tr.replaceSelection(new Slice(list[0].content, 0, 0))
      return
    }
    tr.replaceSelection(new Slice(Fragment.fromArray(list), 0, 0))
  }
  if (inTbl && tables.length) {
    if (others.length) insertNodeList(others)
    let depth = -1
    const $from = state.selection.$from
    for (let d = $from.depth; d > 0; d--) {
      if ($from.node(d).type.name === 'table') { depth = d; break }
    }
    if (depth > 0) {
      let pos = tr.mapping.map($from.after(depth))
      for (const t of tables) {
        tr.insert(pos, t)
        pos += t.nodeSize
      }
      try { tr.setSelection(Selection.near(tr.doc.resolve(Math.min(pos, tr.doc.content.size)))) } catch { /* ignore */ }
    } else {
      insertNodeList(tables)
    }
  } else {
    insertNodeList(nodes)
  }
  // 粘贴内容以表格/图片块/公式块结尾时，保证选区落在可输入文本里而不是 NodeSelection
  try {
    const sel = tr.selection
    if (!sel.$from.parent.inlineContent) {
      const fixed = caretAfterBlock(tr, sel.to)
      if (fixed) tr.setSelection(fixed)
    }
  } catch { /* ignore */ }
  view.dispatch(tr.scrollIntoView())
  return true
}

function imagePosAfterSelection(view, anchorPos) {
  try {
    const doc = view.state.doc
    const $pos = doc.resolve(Math.max(0, Math.min(anchorPos, doc.content.size)))
    if ($pos.depth >= 1) return $pos.after(1)
    return $pos.pos
  } catch { return view.state.doc.content.size }
}

function pasteImageFiles(view, files, opts) {
  if (!files || !files.length) return false
  const handler = opts && opts.onPasteImage
  if (typeof handler !== 'function') return false
  const sel0 = view.state.selection
  const selFrom = sel0.from
  const selTo = sel0.to
  const hadSel = !sel0.empty
  const origSize = view.state.doc.content.size
  let selHandled = false
  let insertAt = null
  try {
    if (typeof opts.onPasteStart === 'function') opts.onPasteStart(files.length)
  } catch { /* ignore */ }
  ;(async () => {
    let inserted = 0
    for (const file of files) {
      try {
        const rec = await handler(file)
        if (!view || !view.state) return
        if (!rec || !rec.fileId) continue
        // 只有真正拿到上传结果后才替换原选区，失败时保留用户原文
        if (!selHandled) {
          if (hadSel) {
            const cur = view.state
            if (cur.selection.from === selFrom && cur.selection.to === selTo && cur.doc.content.size === origSize) {
              view.dispatch(cur.tr.deleteSelection())
            }
          }
          selHandled = true
          insertAt = imagePosAfterSelection(view, selFrom)
        }
        const id = 'fig_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
        const fig = richSchema.nodes.figure.create({ id, label: '', caption: '', fileId: rec.fileId })
        const pos = Math.max(0, Math.min(insertAt == null ? view.state.doc.content.size : insertAt, view.state.doc.content.size))
        const tr = view.state.tr.insert(pos, fig)
        try { tr.setSelection(Selection.near(tr.doc.resolve(Math.min(pos + fig.nodeSize, tr.doc.content.size)))) } catch { /* ignore */ }
        view.dispatch(tr.scrollIntoView())
        insertAt = pos + fig.nodeSize
        inserted++
      } catch (e) {
        try { if (typeof opts.onPasteError === 'function') opts.onPasteError(e, file) } catch { /* ignore */ }
      }
    }
    if (inserted && insertAt != null) {
      try {
        const cur = view.state
        const tr2 = cur.tr
        const fixed = caretAfterBlock(tr2, insertAt)
        if (fixed) tr2.setSelection(fixed)
        if (tr2.docChanged || tr2.selectionSet) view.dispatch(tr2.scrollIntoView())
      } catch { /* ignore */ }
    }
    try { if (typeof opts.onPasted === 'function') opts.onPasted(inserted) } catch { /* ignore */ }
  })()
  return true
}

/**
 * #4 把粘贴进来的 TSV / Excel / Markdown 表格填进当前表格（从光标所在格开始向右向下覆盖）。
 * 目标表格行不够时按末行结构补行；列不够时只填已有列，超出的列忽略。
 */
export function fillTableFromPastedTable(view, tableJson) {
  try {
    if (!view || !view.state || !tableJson || tableJson.type !== 'table') return false
    let state = view.state
    if (!isInTable(state)) return false
    let rect = selectedRect(state)
    let tablePos = rect.tableStart - 1
    let tableNode = state.doc.nodeAt(tablePos)
    if (!tableNode || tableNode.type.name !== 'table') return false
    const cellInline = c => {
      const paras = []
      for (const p of (Array.isArray(c.content) ? c.content : [])) {
        if (!p || (p.type !== 'paragraph' && p.type !== 'heading')) continue
        paras.push(Array.isArray(p.content) ? p.content : [])
      }
      return paras.length ? paras : [[]]
    }
    const rowsData = []
    for (const r of (Array.isArray(tableJson.content) ? tableJson.content : [])) {
      if (!r || r.type !== 'table_row') continue
      const cells = []
      for (const c of (Array.isArray(r.content) ? r.content : [])) {
        if (!c || (c.type !== 'table_cell' && c.type !== 'table_header')) continue
        cells.push(cellInline(c))
      }
      if (cells.length) rowsData.push(cells)
    }
    if (!rowsData.length) return false
    const rowCount = rowsData.length
    const colCount = Math.max(...rowsData.map(r => r.length))
    // 行不够：按末行结构在表格末尾补行（保持表头 / 对齐 / 底色等属性）
    const needRows = Math.max(0, rect.top + rowCount - rect.map.height)
    if (needRows > 0) {
      const tr = state.tr
      const template = tableNode.lastChild
      if (!template) return false
      const newRows = []
      for (let i = 0; i < needRows; i++) {
        const cells = []
        template.forEach(cell => {
          const attrs = { ...cell.attrs, rowspan: 1, colspan: 1, colwidth: cell.attrs.colwidth ? cell.attrs.colwidth.map(() => null) : null }
          cells.push(cell.type.create(attrs, [richSchema.nodes.paragraph.create()]))
        })
        newRows.push(richSchema.nodes.table_row.create(null, cells))
      }
      tr.insert(tablePos + tableNode.nodeSize - 1, newRows)
      view.dispatch(tr)
      state = view.state
      rect = selectedRect(state)
      tableNode = state.doc.nodeAt(tablePos)
      if (!tableNode) return false
    }
    const map = TableMap.get(tableNode)
    const tr = state.tr
    let changed = false
    for (let i = 0; i < rowCount; i++) {
      for (let j = 0; j < rowsData[i].length; j++) {
        if (j >= colCount) break
        const r = rect.top + i
        const c = rect.left + j
        if (r >= map.height || c >= map.width) continue
        const idx = r * map.width + c
        const offset = map.map[idx]
        if (offset == null || offset < 0) continue
        // 合并单元格在 map 中会重复出现：只处理该格首次出现的位置
        if (idx > 0 && map.map[idx - 1] === offset) continue
        // 前面单元格改字后长度会变，后续格子的绝对位置要用 mapping 映射
        const cellPos = tr.mapping.map(rect.tableStart + offset)
        const cell = tr.doc.nodeAt(cellPos)
        if (!cell || (cell.type.name !== 'table_cell' && cell.type.name !== 'table_header')) continue
        const paras = rowsData[i][j]
        const nodes = paras.map(inline => {
          const content = []
          for (const n of inline) {
            if (!n || typeof n !== 'object') continue
            if (n.type === 'text' && n.text) content.push(richSchema.text(String(n.text)))
            else if (n.type === 'hard_break') content.push(richSchema.nodes.hard_break.create())
          }
          return richSchema.nodes.paragraph.create(null, content)
        })
        const frag = Fragment.fromArray(nodes.length ? nodes : [richSchema.nodes.paragraph.create()])
        tr.replaceWith(cellPos + 1, cellPos + cell.nodeSize - 1, frag)
        changed = true
      }
    }
    if (!changed) return false
    view.dispatch(tr.scrollIntoView())
    return true
  } catch { return false }
}

export function createPastePlugin(opts = {}) {
  return new Plugin({
    props: {
      handlePaste(view, event) {
        const cd = event && event.clipboardData
        if (!cd) return false
        const sel = view.state.selection
        const $from = sel.$from
        const inCode = (() => {
          for (let d = $from.depth; d > 0; d--) if ($from.node(d).type.name === 'code_block') return true
          return false
        })()

        const rawText = (() => { try { return cd.getData('text/plain') || '' } catch { return '' } })()
        const rawHtml = (() => { try { return cd.getData('text/html') || '' } catch { return '' } })()

        // 代码块内：始终按纯文字原样插入，不转换格式/表格
        if (inCode) {
          const text = normalizePasteText(rawText)
          if (!text) return false
          event.preventDefault()
          view.dispatch(view.state.tr.insertText(text).scrollIntoView())
          return true
        }

        // 写作台内部复制（ProseMirror 会带 data-pm-slice）：走默认粘贴与 clipboardPlugin
        if (/data-pm-slice/i.test(rawHtml)) return false

        // #4 表格内粘贴 TSV / Excel / Markdown 表格：从当前格开始填入已有表格，不另插新表
        if (isInTable(view.state)) {
          let pastedTable = null
          if (rawText && rawText.trim()) {
            try {
              const parsed = parsePastedPlainText(rawText)
              pastedTable = blocksFromParsedText(parsed).find(b => b && b.type === 'table') || null
            } catch { pastedTable = null }
          }
          if (pastedTable && fillTableFromPastedTable(view, pastedTable)) {
            event.preventDefault()
            return true
          }
        }

        const imgFiles = clipboardImageFiles(cd)
        const htmlText = (() => {
          if (!rawHtml) return ''
          return rawHtml.replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/gi, ' ').trim()
        })()
        const hasTableHtml = /<table[\s>]/i.test(rawHtml)

        if (imgFiles.length) {
          const htmlMeaningful = !!rawHtml && (hasTableHtml || (htmlText !== '' && htmlHasMeaningfulStructure(rawHtml)))
          const onlyImages = !htmlMeaningful
          if (onlyImages) {
            event.preventDefault()
            const ok = pasteImageFiles(view, imgFiles, opts)
            if (ok) return true
          }
        }

        const dataImages = rawHtml ? extractHtmlDataImages(rawHtml) : []
        if (dataImages.length && htmlHasOnlyImages(rawHtml)) {
          event.preventDefault()
          if (pasteImageFiles(view, dataImages, opts)) return true
        }

        if (rawHtml && rawHtml.trim()) {
          let blocks = []
          try { blocks = blocksFromClipboardHtml(rawHtml) } catch { blocks = [] }
          if (blocks.length) {
            event.preventDefault()
            const ok = insertPastedBlocks(view, blocks)
            if (ok) {
              if (dataImages.length) pasteImageFiles(view, dataImages, opts)
              return true
            }
          }
        }

        if (rawText && rawText.trim()) {
          const parsed = parsePastedPlainText(rawText)
          const blocks = blocksFromParsedText(parsed)
          if (blocks.length) {
            event.preventDefault()
            return insertPastedBlocks(view, blocks)
          }
        }
        return false
      },
    },
  })
}