import { splitPipeTableRow } from './table-row.js'
import { citationMarkerParts } from './citations-format.js'
/* ── 富文本文档模型（服务端与客户端共用，不依赖 ProseMirror 运行时） ──
 * 持久化格式是 ProseMirror 兼容的 JSON：{ type:'doc', content:[block...] }。
 * 这里提供规范化、Markdown / HTML 互转、纯文本派生与指纹；ProseMirror Schema 只负责交互编辑。
 */

export const RICH_DOC_VERSION = 1
export const RICH_MAX_DEPTH = 30
export const RICH_MAX_NODES = 50000
export const RICH_MAX_TEXT = 1000000

const RICH_BLOCK_TYPES = new Set(['paragraph', 'heading', 'blockquote', 'bullet_list', 'ordered_list', 'list_item', 'code_block', 'horizontal_rule', 'table', 'table_row', 'table_cell', 'table_header', 'figure', 'table_caption', 'table_note', 'math_block'])
const RICH_MARK_TYPES = new Set(['strong', 'em', 'code', 'link'])
const RICH_HEADING_MAX = 4

function richIsObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v) }

/** 只保留 http/https/mailto 链接；其余返回空串（由调用方丢弃 mark）。 */
export function richSafeHref(href) {
  const s = String(href == null ? '' : href).trim()
  return /^(https?:\/\/|mailto:)/i.test(s) ? s : ''
}

function richNormalizeMarks(marks) {
  if (!Array.isArray(marks)) return []
  const out = []
  const seen = new Set()
  for (const m of marks) {
    if (!richIsObj(m) || !RICH_MARK_TYPES.has(m.type) || seen.has(m.type)) continue
    if (m.type === 'link') {
      const href = richSafeHref(m.attrs && m.attrs.href)
      if (!href) continue
      out.push({ type: 'link', attrs: { href } })
    } else {
      out.push({ type: m.type })
    }
    seen.add(m.type)
  }
  return out
}

function richMarksKey(marks) {
  return JSON.stringify(richNormalizeMarks(marks))
}

function richPushInline(out, node) {
  if (!node) return
  if (node.type === 'text') {
    const text = String(node.text == null ? '' : node.text)
    if (!text) return
    const marks = richNormalizeMarks(node.marks)
    const key = richMarksKey(marks)
    const last = out[out.length - 1]
    if (last && last.type === 'text' && richMarksKey(last.marks) === key) last.text += text
    else out.push({ type: 'text', text, ...(marks.length ? { marks } : {}) })
    return
  }
  if (node.type === 'hard_break') out.push({ type: 'hard_break' })
  if (node.type === 'comment_ref') {
    const marker = Math.max(1, Math.min(9999, Math.round(Number(node.attrs && node.attrs.marker) || 1)))
    const cid = String(node.attrs && node.attrs.cid != null ? node.attrs.cid : '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64)
    out.push({ type: 'comment_ref', attrs: cid ? { marker, cid } : { marker } })
    return
  }
  if (node.type === 'citation') {
    const key = String(node.attrs && node.attrs.key != null ? node.attrs.key : '').replace(/[\[\]|\n]/g, '').trim().slice(0, 500)
    if (key) {
      const attrs = { key }
      const prefix = String(node.attrs && node.attrs.prefix != null ? node.attrs.prefix : '').replace(/[\[\]\n]/g, '').slice(0, 300)
      const suffix = String(node.attrs && node.attrs.suffix != null ? node.attrs.suffix : '').replace(/[\[\]\n]/g, '').slice(0, 300)
      const locator = String(node.attrs && node.attrs.locator != null ? node.attrs.locator : '').replace(/[\[\]\n]/g, '').slice(0, 300)
      if (prefix) attrs.prefix = prefix
      if (suffix) attrs.suffix = suffix
      if (locator) attrs.locator = locator
      out.push({ type: 'citation', attrs })
    }
    return
  }
  if (node.type === 'note_ref') {
    const noteId = String(node.attrs && node.attrs.noteId != null ? node.attrs.noteId : '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 120)
    if (!noteId) return
    const label = String(node.attrs && node.attrs.label != null ? node.attrs.label : '').replace(/[|[\]\n]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 240) || '笔记'
    const source = String(node.attrs && node.attrs.source != null ? node.attrs.source : '').replace(/[|[\]\n]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160)
    const attrs = { noteId, label }
    if (source) attrs.source = source
    out.push({ type: 'note_ref', attrs })
    return
  }
  if (node.type === 'chat_ref') {
    const chatId = String(node.attrs && node.attrs.chatId != null ? node.attrs.chatId : '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 120)
    if (!chatId) return
    const label = String(node.attrs && node.attrs.label != null ? node.attrs.label : '').replace(/[|[\]\n]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 240) || '对话'
    out.push({ type: 'chat_ref', attrs: { chatId, label } })
    return
  }
  if (node.type === 'anno_ref') {
    const noteId = String(node.attrs && node.attrs.noteId != null ? node.attrs.noteId : '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 120)
    if (!noteId) return
    const label = String(node.attrs && node.attrs.label != null ? node.attrs.label : '').replace(/[|[\]\n]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300) || '批注'
    const key = String(node.attrs && node.attrs.key != null ? node.attrs.key : '').replace(/[|[\]\n]/g, '').trim().slice(0, 200)
    const locator = String(node.attrs && node.attrs.locator != null ? node.attrs.locator : '').replace(/[|[\]\n]/g, '').trim().slice(0, 60)
    const annotationId = String(node.attrs && node.attrs.annotationId != null ? node.attrs.annotationId : '').replace(/[|[\]\n]/g, '').trim().slice(0, 120)
    // 来源短名（文献短名 · 页码）：与 note_ref 同一字段，引用块里与摘录首句分列显示
    const source = String(node.attrs && node.attrs.source != null ? node.attrs.source : '').replace(/[|[\]\n]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160)
    const attrs = { noteId, label }
    if (key) attrs.key = key
    if (locator) attrs.locator = locator
    if (annotationId) attrs.annotationId = annotationId
    if (source) attrs.source = source
    out.push({ type: 'anno_ref', attrs })
    return
  }
  if (node.type === 'math_inline') {
    const tex = String(node.attrs && node.attrs.tex != null ? node.attrs.tex : '').replace(/\n/g, ' ').trim().slice(0, 4000)
    if (tex) out.push({ type: 'math_inline', attrs: { tex } })
    return
  }
  if (node.type === 'xref') {
    const targetId = String(node.attrs && node.attrs.targetId != null ? node.attrs.targetId : '').replace(/[|[\]\n]/g, '').trim().slice(0, 200)
    if (!targetId) return
    const label = String(node.attrs && node.attrs.label != null ? node.attrs.label : '').replace(/[|[\]\n]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160) || targetId
    out.push({ type: 'xref', attrs: { targetId, label } })
  }
}

/** 把旧文档里以纯文本形式遗留的 [[cite:...]] / [[xref:...]] / [^n] 标记拆回结构化节点。 */
function richExpandLegacyMarkers(text, marks) {
  const src = String(text == null ? '' : text)
  if (!/\[\[cite:|\[\[xref:|\[\[note:|\[\[chat:|\[\[anno:|\[\^\d/.test(src)) return [{ type: 'text', text: src, marks }]
  const out = []
  const re = /\[\[cite:([^\[\]\n]+)\]\]|\[\[xref:([^|[\]\n]+)\|([^\[\]\n]*)\]\]|\[\^(\d{1,4})\]|\[\[note:([^|[\]\n]+)\|([^\[\]\n]*)(?:\|([^\[\]\n]*))?\]\]|\[\[chat:([^|[\]\n]+)\|([^\[\]\n]*)\]\]|\[\[anno:([^|[\]\n]+)\|([^\[\]\n]*)(?:\|([^\[\]\n]*)(?:\|([^\[\]\n]*)(?:\|([^\[\]\n]*))?)?)?\]\]/g
  let last = 0
  let m
  while ((m = re.exec(src))) {
    if (m.index > last) out.push({ type: 'text', text: src.slice(last, m.index), marks })
    if (m[1] !== undefined) {
      const segs = m[1].split('|')
      const key = String(segs[0] || '').trim()
      if (!key) {
        out.push({ type: 'text', text: m[0], marks })
      } else {
        let prefix = '', suffix = '', locator = ''
        try { prefix = decodeURIComponent(segs[1] || '') } catch { prefix = segs[1] || '' }
        try { suffix = decodeURIComponent(segs[2] || '') } catch { suffix = segs[2] || '' }
        try { locator = decodeURIComponent(segs[3] || '') } catch { locator = segs[3] || '' }
        const attrs = { key }
        if (prefix) attrs.prefix = prefix
        if (suffix) attrs.suffix = suffix
        if (locator) attrs.locator = locator
        out.push({ type: 'citation', attrs })
      }
    } else if (m[2] !== undefined) {
      out.push({ type: 'xref', attrs: { targetId: m[2], label: m[3] || m[2] } })
    } else if (m[4] !== undefined) {
      out.push({ type: 'comment_ref', attrs: { marker: Number(m[4]) } })
    } else if (m[5] !== undefined) {
      const attrs = { noteId: m[5], label: m[6] || '笔记' }
      if (m[7]) attrs.source = m[7]
      out.push({ type: 'note_ref', attrs })
    } else if (m[8] !== undefined) {
      out.push({ type: 'chat_ref', attrs: { chatId: m[8], label: m[9] || '对话' } })
    } else if (m[10] !== undefined) {
      const attrs = { noteId: m[10], label: m[11] || '批注' }
      if (m[12]) attrs.key = m[12]
      if (m[13]) attrs.locator = m[13]
      if (m[14]) attrs.annotationId = m[14]
      out.push({ type: 'anno_ref', attrs })
    }
    last = re.lastIndex
  }
  if (last < src.length) out.push({ type: 'text', text: src.slice(last), marks })
  return out.length ? out : [{ type: 'text', text: src, marks }]
}

function richNormalizeInline(nodes, budget) {
  const out = []
  if (!Array.isArray(nodes)) return out
  for (const raw of nodes) {
    if (budget.nodes++ > RICH_MAX_NODES) break
    if (!richIsObj(raw)) continue
    if (raw.type === 'text') {
      let text = String(raw.text == null ? '' : raw.text)
      if (!text) continue
      if (budget.chars + text.length > RICH_MAX_TEXT) text = text.slice(0, Math.max(0, RICH_MAX_TEXT - budget.chars))
      if (!text) break
      budget.chars += text.length
      for (const piece of richExpandLegacyMarkers(text, raw.marks)) richPushInline(out, piece)
    } else if (raw.type === 'hard_break') {
      richPushInline(out, { type: 'hard_break' })
    } else if (raw.type === 'comment_ref' || raw.type === 'note_ref' || raw.type === 'chat_ref' || raw.type === 'anno_ref' || raw.type === 'citation' || raw.type === 'xref' || raw.type === 'math_inline') {
      richPushInline(out, raw)
    } else if (raw.type === 'paragraph' || raw.type === 'heading') {
      // 容错：块节点误放进行内时拍平为文本
      for (const n of richNormalizeInline(raw.content, budget)) richPushInline(out, n)
    }
  }
  return out
}

function richTextFromInline(nodes) {
  let s = ''
  for (const n of Array.isArray(nodes) ? nodes : []) {
    if (!n) continue
    if (n.type === 'text') s += String(n.text || '')
    else if (n.type === 'hard_break') s += '\n'
    else if (n.type === 'xref') s += String(n.attrs && n.attrs.label || '')
    else if (n.type === 'math_inline') s += String(n.attrs && n.attrs.tex || '')
    // 注释标记、笔记链接与引用胶囊是结构锚点，不计入纯文本 / 字数
  }
  return s
}

function richNormalizeBlock(raw, depth, budget) {
  if (!richIsObj(raw) || depth > RICH_MAX_DEPTH || budget.nodes++ > RICH_MAX_NODES) return null
  const type = raw.type
  if (type === 'paragraph') {
    let content = richNormalizeInline(raw.content, budget)
    // 旧版从右栏拖入笔记时把 Markdown 引用前缀「> 」与「【摘录 · …】」标题写成了普通文字；规范化时还原为纯文字
    // 只剥「> 」这种 Markdown 引用前缀（> 后必须有空白）；「>= 5」「>0」之类比较式是正文，不能被吃掉
    if (content.length === 1 && content[0].type === 'text' && /^>\s+【摘录 · [\s\S]*】\s*$/.test(content[0].text.trim())) return null
    if (content.length && content[0].type === 'text' && /^>\s/.test(content[0].text)) {
      const rest = content[0].text.replace(/^>\s/, '')
      content = rest ? [{ ...content[0], text: rest }, ...content.slice(1)] : content.slice(1)
    }
    return { type: 'paragraph', ...(content.length ? { content } : {}) }
  }
  if (type === 'heading') {
    const rawLevel = Number(raw.attrs && raw.attrs.level) || 1
    const level = Math.max(1, Math.min(RICH_HEADING_MAX, Math.round(rawLevel)))
    const content = richNormalizeInline(raw.content, budget)
    return { type: 'heading', attrs: { level }, ...(content.length ? { content } : {}) }
  }
  if (type === 'code_block') {
    const text = richTextFromInline(richNormalizeInline(raw.content, budget))
    return { type: 'code_block', ...(text ? { content: [{ type: 'text', text }] } : {}) }
  }
  if (type === 'horizontal_rule') return { type: 'horizontal_rule' }
  if (type === 'figure') {
    const id = String(raw.attrs && raw.attrs.id != null ? raw.attrs.id : '').replace(/[|\]\n]/g, '').trim().slice(0, 120) || `fig_${Math.max(1, Math.round(Number(raw.attrs && raw.attrs.seq) || 1))}`
    const label = String(raw.attrs && raw.attrs.label != null ? raw.attrs.label : '').replace(/[|\]\n]/g, '').trim().slice(0, 120)
    const caption = String(raw.attrs && raw.attrs.caption != null ? raw.attrs.caption : '').replace(/\s+/g, ' ').trim().slice(0, 500)
    const fileId = String(raw.attrs && raw.attrs.fileId != null ? raw.attrs.fileId : '').replace(/[|\]\n]/g, '').trim().slice(0, 120)
    return { type: 'figure', attrs: { id, label, caption, ...(fileId ? { fileId } : {}) } }
  }
  if (type === 'table_caption') {
    const id = String(raw.attrs && raw.attrs.id != null ? raw.attrs.id : '').replace(/[|\]\n]/g, '').trim().slice(0, 120) || `tbl_${Math.max(1, Math.round(Number(raw.attrs && raw.attrs.seq) || 1))}`
    const caption = String(raw.attrs && raw.attrs.caption != null ? raw.attrs.caption : '').replace(/\s+/g, ' ').trim().slice(0, 500)
    return { type: 'table_caption', attrs: { id, caption } }
  }
  if (type === 'table_note') {
    const id = String(raw.attrs && raw.attrs.id != null ? raw.attrs.id : '').replace(/[|\]\n]/g, '').trim().slice(0, 120) || `tblnote_${Math.max(1, Math.round(Number(raw.attrs && raw.attrs.seq) || 1))}`
    const note = String(raw.attrs && raw.attrs.note != null ? raw.attrs.note : (raw.attrs && raw.attrs.text != null ? raw.attrs.text : '')).replace(/[|\]\n]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 1000)
    return { type: 'table_note', attrs: { id, note } }
  }
  if (type === 'math_block') {
    const tex = String(raw.attrs && raw.attrs.tex != null ? raw.attrs.tex : '').replace(/\r/g, '').trim().slice(0, 8000)
    return tex ? { type: 'math_block', attrs: { tex } } : null
  }
  if (type === 'blockquote') {
    const content = richNormalizeBlocks(raw.content, depth + 1, budget)
    return { type: 'blockquote', content: content.length ? content : [{ type: 'paragraph' }] }
  }
  if (type === 'bullet_list' || type === 'ordered_list') {
    const items = richNormalizeBlocks(raw.content, depth + 1, budget).map(n => n.type === 'list_item' ? n : { type: 'list_item', content: [n.type === 'paragraph' || n.type === 'heading' || n.type === 'blockquote' || n.type === 'code_block' || n.type === 'bullet_list' || n.type === 'ordered_list' || n.type === 'table' || n.type === 'table_caption' || n.type === 'table_note' || n.type === 'figure' || n.type === 'math_block' ? n : { type: 'paragraph' }] })
    const attrs = type === 'ordered_list' ? { start: Math.max(1, Math.round(Number(raw.attrs && raw.attrs.start) || 1)) } : undefined
    return { type, ...(attrs ? { attrs } : {}), content: items.length ? items : [{ type: 'list_item', content: [{ type: 'paragraph' }] }] }
  }
  if (type === 'list_item') {
    const content = richNormalizeBlocks(raw.content, depth + 1, budget)
    const safe = content.filter(n => n.type === 'paragraph' || n.type === 'heading' || n.type === 'blockquote' || n.type === 'code_block' || n.type === 'bullet_list' || n.type === 'ordered_list' || n.type === 'table' || n.type === 'table_caption' || n.type === 'table_note' || n.type === 'figure' || n.type === 'math_block')
    return { type: 'list_item', content: safe.length ? safe : [{ type: 'paragraph' }] }
  }
  const normTableCell = c => {
    const inner = richNormalizeBlocks(c.content, depth + 1, budget).filter(n => n.type === 'paragraph' || n.type === 'heading' || n.type === 'blockquote' || n.type === 'code_block' || n.type === 'bullet_list' || n.type === 'ordered_list')
    const attrs = {}
    const ca = c.attrs && typeof c.attrs === 'object' ? c.attrs : null
    if (ca) {
      const align = String(ca.align || '').toLowerCase()
      if (align === 'left' || align === 'center' || align === 'right') attrs.align = align
      const colspan = Math.max(1, Math.min(50, Math.round(Number(ca.colspan) || 1)))
      const rowspan = Math.max(1, Math.min(100, Math.round(Number(ca.rowspan) || 1)))
      if (colspan !== 1) attrs.colspan = colspan
      if (rowspan !== 1) attrs.rowspan = rowspan
      if (Array.isArray(ca.colwidth) && ca.colwidth.length === colspan && ca.colwidth.every(v => Number.isFinite(Number(v)) && Number(v) > 0)) {
        attrs.colwidth = ca.colwidth.map(v => Math.round(Number(v)))
      }
      const bg = String(ca.background || '').trim().toLowerCase()
      if (/^#[0-9a-f]{3,8}$/.test(bg)) attrs.background = bg
    }
    return { type: c.type, ...(Object.keys(attrs).length ? { attrs } : {}), content: inner.length ? inner : [{ type: 'paragraph' }] }
  }
  if (type === 'table') {
    const rows = richNormalizeBlocks(raw.content, depth + 1, budget).filter(n => n.type === 'table_row')
    return { type: 'table', content: rows.length ? rows.map(r => {
      const cells = (Array.isArray(r.content) ? r.content : []).filter(c => c && (c.type === 'table_cell' || c.type === 'table_header')).map(normTableCell)
      return { type: 'table_row', content: cells.length ? cells : [{ type: 'table_cell', content: [{ type: 'paragraph' }] }] }
    }) : [{ type: 'table_row', content: [{ type: 'table_cell', content: [{ type: 'paragraph' }] }] }] }
  }
  if (type === 'table_row') {
    const cells = richNormalizeBlocks(raw.content, depth + 1, budget).filter(c => c && (c.type === 'table_cell' || c.type === 'table_header')).map(normTableCell)
    return { type: 'table_row', content: cells.length ? cells : [{ type: 'table_cell', content: [{ type: 'paragraph' }] }] }
  }
  if (type === 'table_cell' || type === 'table_header') {
    return normTableCell(raw)
  }
  if (type === 'table_cell_row') return null
  // 未知节点：有子块则递归成块，否则把文字作为段落保留，避免丢内容
  if (Array.isArray(raw.content) && raw.content.some(c => richIsObj(c) && RICH_BLOCK_TYPES.has(c.type))) {
    const inner = richNormalizeBlocks(raw.content, depth + 1, budget)
    return inner.length ? inner : null
  }
  const text = richTextFromInline(richNormalizeInline(Array.isArray(raw.content) ? raw.content : [raw], budget))
  return text ? { type: 'paragraph', content: [{ type: 'text', text }] } : null
}

function richNormalizeBlocks(nodes, depth, budget) {
  const out = []
  if (!Array.isArray(nodes)) return out
  for (const raw of nodes) {
    if (budget.nodes++ > RICH_MAX_NODES) break
    const n = richNormalizeBlock(raw, depth, budget)
    if (Array.isArray(n)) out.push(...n)
    else if (n) out.push(n)
  }
  return out
}

/** 规范化任何输入为合法富文本文档；字符串按 Markdown 解析，结构异常时保留文字不丢内容。 */
export function normalizeRichDoc(input) {
  if (typeof input === 'string') return markdownToRichDoc(input)
  if (!richIsObj(input)) return emptyRichDoc()
  const budget = { nodes: 0, chars: 0 }
  let blocks = richNormalizeBlocks(input.type === 'doc' ? input.content : [input], 0, budget)
  // doc 顶层不能直接是 list_item / table_row / cell；出现时包一层段落
  blocks = blocks.map(b => {
    if (b.type === 'list_item' || b.type === 'table_row' || b.type === 'table_cell' || b.type === 'table_header') {
      return { type: 'paragraph', content: [{ type: 'text', text: richTextFromInline(b.content && b.content[0] && b.content[0].content) || '' }] }
    }
    return b
  }).filter(Boolean)
  // 所有表格都必须紧邻表题槽位：兼容旧文档 / Markdown / HTML 迁移等没有显式题注的输入。
  // 自动补齐使用确定性 id，保证重复规范化与指纹计算稳定；已有题注不重复添加。
  let autoCapSeq = 0
  const ensureTableCaptions = nodes => {
    const out = []
    for (const n of nodes) {
      if (!n) continue
      if (n.type === 'blockquote' && Array.isArray(n.content)) {
        n.content = ensureTableCaptions(n.content)
      } else if ((n.type === 'bullet_list' || n.type === 'ordered_list') && Array.isArray(n.content)) {
        n.content = n.content.map(it => it && it.type === 'list_item' && Array.isArray(it.content)
          ? { ...it, content: ensureTableCaptions(it.content) }
          : it)
      } else if (n.type === 'list_item' && Array.isArray(n.content)) {
        n.content = ensureTableCaptions(n.content)
      }
      if (n.type === 'table') {
        const prev = out[out.length - 1]
        if (!prev || prev.type !== 'table_caption') {
          out.push({ type: 'table_caption', attrs: { id: `tbl_auto_${++autoCapSeq}`, caption: '' } })
        }
      }
      out.push(n)
    }
    return out
  }
  blocks = ensureTableCaptions(blocks)
  if (!blocks.length) blocks = [{ type: 'paragraph' }]
  return { type: 'doc', content: blocks }
}

export function emptyRichDoc() {
  return { type: 'doc', content: [{ type: 'paragraph' }] }
}

/** 文档是否为空（只有空白段落 / 空标题等）。 */
/** 正文里所有外部文献引用键（按出现顺序去重；支持一个 citation 节点里的多篇文献）。 */
export function richCitationKeysOfDoc(doc) {
  const out = []
  const seen = new Set()
  const addCell = raw => {
    for (const k of citationMarkerParts(raw).keys) {
      if (!seen.has(k)) { seen.add(k); out.push(k) }
    }
  }
  const walk = nodes => {
    if (!Array.isArray(nodes)) return
    for (const n of nodes) {
      if (!n || typeof n !== 'object') continue
      if (n.type === 'citation') addCell(n.attrs && n.attrs.key)
      else if (Array.isArray(n.content)) walk(n.content)
    }
  }
  walk(doc && doc.content)
  return out
}

/**
 * 收集富文本文档里的 comment_ref 节点（按正文出现顺序）。
 * 默认把 cid 规整为 [A-Za-z0-9_-] 且最长 64；options.raw=true 保留原始 cid 字符串（撤销注释的旧数据匹配用）。
 */
export function collectCommentRefs(doc, options = {}) {
  const raw = !!(options && options.raw)
  const refs = []
  const walk = nodes => {
    if (!Array.isArray(nodes)) return
    for (const n of nodes) {
      if (!n || typeof n !== 'object') continue
      if (n.type === 'comment_ref') {
        const cid = String((n.attrs && n.attrs.cid) || '')
        refs.push({
          marker: Math.max(1, Math.round(Number(n.attrs && n.attrs.marker) || 1)),
          cid: raw ? cid : cid.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64),
        })
      } else if (Array.isArray(n.content)) walk(n.content)
    }
  }
  walk(doc && doc.content)
  return refs
}

/**
 * 注释标记与注释列表的对账计划（纯函数）：
 * 正文 comment_ref 依次绑定同号注释；重复/找不到注释的标记删除；正文里消失的注释 marker 归 0（孤立）；
 * 其余按正文出现顺序重新编号 1..n。updates 里带 nodeIndex（在正文 comment_ref 出现顺序中的下标）。
 */
export function planRichCommentSync(comments, doc) {
  const list = Array.isArray(comments) ? comments : []
  const refs = collectCommentRefs(doc)
  const byMarker = new Map()
  const byId = new Map()
  for (const c of list) {
    if (!c || !c.id) continue
    byId.set(c.id, c)
    const m = Number(c.marker) || 0
    if (m > 0 && !byMarker.has(m)) byMarker.set(m, c)
  }
  const used = new Set()
  const kept = []
  const removeNodeIndexes = []
  const nodeUpdates = []
  refs.forEach((ref, idx) => {
    const m = ref.marker
    let c = ref.cid ? byId.get(ref.cid) : null
    if (!c || used.has(c.id)) c = null
    if (!c) {
      // 没有 cid 的标记（旧文档 / 撤销恢复的旧节点）：优先接回因丢失标记而孤立的同号注释（_lastMarker 仅本次会话内有效）
      c = list.find(x => x && !(Number(x.marker) > 0) && Number(x._lastMarker) === m && !used.has(x.id))
    }
    if (!c) c = byMarker.get(m)
    if (!c || used.has(c.id)) { removeNodeIndexes.push(idx); return }
    used.add(c.id)
    const to = kept.length + 1
    kept.push({ c, nodeIndex: idx, from: Number(c.marker) || 0, to })
    if (ref.marker !== to || ref.cid !== c.id) nodeUpdates.push({ nodeIndex: idx, marker: to, cid: c.id })
  })
  const unlinked = list.filter(c => c && !used.has(c.id))
  const unlinkIds = unlinked.filter(c => (Number(c.marker) || 0) !== 0).map(c => c.id)
  const orphanIds = unlinked.filter(c => (Number(c.marker) || 0) === 0).map(c => c.id)
  const keptIds = kept.map(x => x.c.id)
  const updates = kept.filter(x => x.from !== x.to).map(x => ({ commentId: x.c.id, nodeIndex: x.nodeIndex, from: x.from, to: x.to }))
  return {
    count: refs.length, removeNodeIndexes, unlinkIds, orphanIds, keptIds, updates, nodeUpdates,
    hasChanges: removeNodeIndexes.length > 0 || unlinkIds.length > 0 || orphanIds.length > 0 || updates.length > 0 || nodeUpdates.length > 0,
  }
}

export function richDocIsEmpty(doc) {
  const d = normalizeRichDoc(doc)
  const walk = nodes => (nodes || []).every(n => {
    if (!n) return true
    if (n.type === 'text') return !String(n.text || '').trim()
    if (n.type === 'hard_break' || n.type === 'horizontal_rule' || n.type === 'comment_ref' || n.type === 'note_ref' || n.type === 'chat_ref' || n.type === 'anno_ref' || n.type === 'citation' || n.type === 'xref' || n.type === 'figure' || n.type === 'table_caption' || n.type === 'table_note' || n.type === 'math_inline' || n.type === 'math_block') return false
    return walk(n.content)
  })
  return walk(d.content)
}

function richEscapeMd(s) {
  return String(s == null ? '' : s)
}

function richInlineToMarkdown(nodes) {
  let out = ''
  for (const n of Array.isArray(nodes) ? nodes : []) {
    if (!n) continue
    if (n.type === 'hard_break') { out += '\n'; continue }
    if (n.type === 'comment_ref') { out += `[^${Math.max(1, Math.round(Number(n.attrs && n.attrs.marker) || 1))}]`; continue }
    if (n.type === 'note_ref') {
      const id = String(n.attrs && n.attrs.noteId || '')
      const lb = String(n.attrs && n.attrs.label || '笔记')
      const sc = String(n.attrs && n.attrs.source || '')
      out += `[[note:${id}|${lb}${sc ? `|${sc}` : ''}]]`
      continue
    }
    if (n.type === 'chat_ref') {
      const id = String(n.attrs && n.attrs.chatId || '')
      const lb = String(n.attrs && n.attrs.label || '对话')
      out += `[[chat:${id}|${lb}]]`
      continue
    }
    if (n.type === 'anno_ref') {
      const id = String(n.attrs && n.attrs.noteId || '')
      const lb = String(n.attrs && n.attrs.label || '批注')
      const key = String(n.attrs && n.attrs.key || '')
      const loc = String(n.attrs && n.attrs.locator || '')
      const aid = String(n.attrs && n.attrs.annotationId || '')
      out += `[[anno:${id}|${lb}${key || loc || aid ? `|${key}` : ''}${loc || aid ? `|${loc}` : ''}${aid ? `|${aid}` : ''}]]`
      continue
    }
    if (n.type === 'citation') {
      const key = String(n.attrs && n.attrs.key || '')
      const p = String(n.attrs && n.attrs.prefix || '')
      const sf = String(n.attrs && n.attrs.suffix || '')
      const lc = String(n.attrs && n.attrs.locator || '')
      const extra = (p || sf || lc)
        ? '|' + encodeURIComponent(p) + '|' + encodeURIComponent(sf) + (lc ? '|' + encodeURIComponent(lc) : '')
        : ''
      out += `[[cite:${key}${extra}]]`
      continue
    }
    if (n.type === 'xref') { out += `[[xref:${String(n.attrs && n.attrs.targetId || '')}|${String(n.attrs && n.attrs.label || '')}]]`; continue }
    if (n.type === 'math_inline') { out += `$${String(n.attrs && n.attrs.tex || '')}$`; continue }
    if (n.type !== 'text') continue
    let text = richEscapeMd(n.text)
    const marks = richNormalizeMarks(n.marks)
    let code = false
    let link = null
    let strong = false
    let em = false
    for (const m of marks) {
      if (m.type === 'code') code = true
      else if (m.type === 'link') link = m.attrs && m.attrs.href
      else if (m.type === 'strong') strong = true
      else if (m.type === 'em') em = true
    }
    if (code) {
      const ticks = text.includes('`') ? '``' : '`'
      text = ticks + text + ticks
    } else {
      // 轻度转义，避免普通文字里的 Markdown 记号在往返时被误解析
      text = text.replace(/(\*\*|__|`)/g, m => '\\' + m)
      if (em) text = '*' + text + '*'
      if (strong) text = '**' + text + '**'
    }
    if (link) text = `[${text}](${link})`
    out += text
  }
  return out
}

/** 表格单元格 → 行内 Markdown：保留引用 / 脚注 / 交叉引用 / 公式 / 强调等结构化行内节点。 */
function richTableCellToMarkdown(cell) {
  const blocks = Array.isArray(cell && cell.content) ? cell.content : []
  const parts = []
  for (const b of blocks) {
    if (!b) continue
    if (b.type === 'paragraph' || b.type === 'heading') parts.push(richInlineToMarkdown(b.content))
    else if (b.type === 'code_block') parts.push('`' + richTextFromInline(b.content).replace(/`/g, "'") + '`')
    else parts.push(richBlockPlainList(b.content || []))
  }
  return parts.join(' ').replace(/\n+/g, ' ').replace(/\s+/g, ' ').trim()
}

function richBlockToMarkdown(block, indent = '') {
  if (!block) return ''
  const lines = []
  const push = s => { if (s !== '') lines.push(indent + s) }
  switch (block.type) {
    case 'paragraph': {
      const s = richInlineToMarkdown(block.content)
      push(s)
      break
    }
    case 'heading': {
      const level = Math.max(1, Math.min(4, Number(block.attrs && block.attrs.level) || 1))
      push('#'.repeat(level) + ' ' + richInlineToMarkdown(block.content))
      break
    }
    case 'blockquote': {
      const inner = richBlocksToMarkdown(block.content).split('\n')
      for (const line of inner) push('> ' + line)
      break
    }
    case 'bullet_list': {
      for (const item of block.content || []) {
        const text = richBlocksToMarkdown(item.content).replace(/\n+$/, '')
        const sub = text.split('\n')
        push('- ' + (sub[0] || ''))
        for (let i = 1; i < sub.length; i++) push('  ' + sub[i])
      }
      break
    }
    case 'ordered_list': {
      let num = Math.max(1, Number(block.attrs && block.attrs.start) || 1)
      for (const item of block.content || []) {
        const text = richBlocksToMarkdown(item.content).replace(/\n+$/, '')
        const sub = text.split('\n')
        push(`${num++}. ` + (sub[0] || ''))
        for (let i = 1; i < sub.length; i++) push('  ' + sub[i])
      }
      break
    }
    case 'code_block': {
      const text = richTextFromInline(block.content)
      push('```')
      for (const line of text.split('\n')) push(line)
      push('```')
      break
    }
    case 'horizontal_rule': push('---'); break
    case 'figure': {
      const id = String(block.attrs && block.attrs.id || '').replace(/[|\]\n]/g, '')
      const label = String(block.attrs && block.attrs.label || '').replace(/[|\]\n]/g, '')
      const caption = String(block.attrs && block.attrs.caption || '').replace(/[\]\n]/g, ' ').trim()
      const fileId = String(block.attrs && block.attrs.fileId || '').replace(/[|\]\n]/g, '').trim()
      push(`[[figure:${id}|${label}|${caption}${fileId ? '|' + fileId : ''}]]`)
      break
    }
    case 'table_caption': {
      const id = String(block.attrs && block.attrs.id || '').replace(/[|\]\n]/g, '')
      const caption = String(block.attrs && block.attrs.caption || '').replace(/[\]\n]/g, ' ').trim()
      push(`[[tablecap:${id}|${caption}]]`)
      break
    }
    case 'table_note': {
      const id = String(block.attrs && block.attrs.id || '').replace(/[|\]\n]/g, '')
      const note = String(block.attrs && block.attrs.note || '').replace(/[|\]\n]/g, ' ').replace(/\s+/g, ' ').trim()
      push(`[[tablenote:${id}|${note}]]`)
      break
    }
    case 'math_block': {
      const tex = String(block.attrs && block.attrs.tex || '').replace(/\n/g, ' ').trim()
      if (tex) push(`$$${tex}$$`)
      break
    }
    case 'table': {
      const rowNodes = block.content || []
      const rows = rowNodes.map(r => (r.content || []).map(c => richTableCellToMarkdown(c)))
      if (!rows.length) break
      const width = Math.max(...rows.map(r => r.length))
      const fmt = cells => '| ' + Array.from({ length: width }, (_, i) => String(cells[i] ?? '').replace(/\n/g, ' ').replace(/\|/g, '\\|')) .join(' | ') + ' |'
      const aligns = Array.from({ length: width }, (_, ci) => {
        for (const rn of rowNodes) {
          const cn = (rn.content || [])[ci]
          const a = cn && cn.attrs && cn.attrs.align
          if (a === 'center') return ':---:'
          if (a === 'right') return '---:'
          if (a === 'left') return ':---'
        }
        return '---'
      })
      push(fmt(rows[0]))
      push('| ' + aligns.join(' | ') + ' |')
      for (let i = 1; i < rows.length; i++) push(fmt(rows[i]))
      break
    }
    default:
      return richBlocksToMarkdown(block.content || []) 
  }
  return lines.join('\n')
}

function richBlockPlainInline(nodes) {
  return richTextFromInline(nodes).replace(/\s+/g, ' ').trim()
}

function richBlocksToMarkdown(blocks) {
  const out = []
  for (const b of Array.isArray(blocks) ? blocks : []) {
    const s = richBlockToMarkdown(b)
    if (s !== '') out.push(s)
  }
  return out.join('\n\n')
}

/** 把单元格 / 文本底色规整成 6 位大写十六进制（Word w:fill 用）；无效返回空串。 */
export function richNormalizeHexFill(raw) {
  const s = String(raw || '').trim().toLowerCase()
  const m = /^(?:#|0x)?([0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3})$/.exec(s)
  if (!m) return ''
  let h = m[1]
  if (h.length === 8) h = h.slice(0, 6)
  if (h.length === 3) h = h.split('').map(c => c + c).join('')
  return h.toUpperCase()
}

/**
 * 从富文本 doc 提取每张表格的单元格底色矩阵（按表格出现顺序）。
 * Markdown 表格本身不携带单元格样式，导出 Word 时由服务端读取章节 doc 还原 w:shd。
 * 合并单元格的底色铺满它覆盖的网格；返回值形如 fills[tableIdx][row][col] = 'F2F2F2' | ''。
 */
export function richDocTableFills(doc) {
  const out = []
  const blocks = Array.isArray(doc && doc.content) ? doc.content : []
  for (const block of blocks) {
    if (!block || block.type !== 'table') continue
    const rows = Array.isArray(block.content) ? block.content : []
    const grid = []
    rows.forEach((row, ri) => {
      if (!grid[ri]) grid[ri] = []
      let c = 0
      const cells = Array.isArray(row && row.content) ? row.content : []
      for (const cell of cells) {
        if (!cell) continue
        while (grid[ri][c] !== undefined) c++
        const attrs = cell.attrs && typeof cell.attrs === 'object' ? cell.attrs : {}
        const cs = Math.max(1, Math.min(64, Math.round(Number(attrs.colspan) || 1)))
        const rs = Math.max(1, Math.min(64, Math.round(Number(attrs.rowspan) || 1)))
        const bg = richNormalizeHexFill(attrs.background)
        for (let r = ri; r < ri + rs; r++) {
          if (!grid[r]) grid[r] = []
          for (let k = c; k < c + cs; k++) grid[r][k] = bg
        }
        c += cs
      }
    })
    const cols = grid.reduce((m, r) => Math.max(m, r.length), 0)
    const table = []
    for (let r = 0; r < grid.length; r++) {
      const line = []
      for (let k = 0; k < cols; k++) line.push(grid[r] && grid[r][k] !== undefined ? grid[r][k] : '')
      table.push(line)
    }
    out.push(table)
  }
  return out
}

/** 富文本 doc → 规范化 Markdown（供派生 content、导出、兼容旧逻辑）。 */
export function richDocToMarkdown(doc) {
  return richBlocksToMarkdown(normalizeRichDoc(doc).content)
}

function richBlockToPlain(block) {
  if (!block) return ''
  switch (block.type) {
    case 'paragraph':
    case 'heading': return richTextFromInline(block.content)
    case 'code_block': return richTextFromInline(block.content)
    case 'horizontal_rule': return ''
    case 'figure': return String(block.attrs && block.attrs.caption || '')
    case 'table_caption': return String(block.attrs && block.attrs.caption || '')
    case 'table_note': return String(block.attrs && block.attrs.note || '')
    case 'math_block': return String(block.attrs && block.attrs.tex || '')
    case 'blockquote': return richBlockPlainList(block.content)
    case 'bullet_list':
    case 'ordered_list':
      return (block.content || []).map((it, i) => {
        const body = richBlockPlainList(it.content).replace(/\n/g, ' ').trim()
        return (block.type === 'ordered_list' ? `${i + 1}. ` : '· ') + body
      }).join('\n')
    case 'table':
      return (block.content || []).map(row => (row.content || []).map(c => richBlockPlainList(c.content).replace(/\s+/g, ' ').trim()).join('\t')).join('\n')
    default: return richBlockPlainList(block.content || [])
  }
}

function richBlockPlainList(blocks) {
  const out = []
  for (const b of Array.isArray(blocks) ? blocks : []) {
    const s = richBlockToPlain(b)
    if (s.trim() !== '') out.push(s)
  }
  return out.join('\n\n')
}

/** 富文本 doc → 纯文本（搜索、字数、摘要）。 */
export function richDocToPlainText(doc) {
  return richBlockPlainList(normalizeRichDoc(doc).content)
}

/**
 * 章节节点的规划纯文本：优先 plan，plan 为空才读 planDoc（富文本转纯文本）。
 * normalize 可选（如服务端上下文/检索传入 cleanText 清洗 \r / \0）；planDoc 损坏时返回 ''。
 */
export function planningPlainText(node, normalize) {
  if (!node) return ''
  const norm = typeof normalize === 'function' ? normalize : value => String(value || '')
  const plan = norm(node.plan).trim()
  if (plan) return plan
  try {
    if (node.planDoc) return norm(richDocToPlainText(node.planDoc)).trim()
  } catch { /* ignore broken legacy planning doc */ }
  return ''
}

/** 富文本 doc 的字数（与大纲 countWords 同口径：CJK 逐字 + 拉丁词）。 */
export function richDocWordCount(doc) {
  const s = richDocToPlainText(doc)
  const n = s.length
  let cjk = 0
  let latin = 0
  let inLatin = false
  for (let i = 0; i < n; i++) {
    const c = s.charCodeAt(i)
    if ((c >= 0x4e00 && c <= 0x9fff) || (c >= 0x3400 && c <= 0x4dbf)) { cjk++; inLatin = false }
    else if ((c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 48 && c <= 57)) { if (!inLatin) { latin++; inLatin = true } }
    else inLatin = false
  }
  return cjk + latin
}

/** 生成一份与顺序/空白无关的稳定指纹（用于保存队列与版本判断）。 */
export function richDocFingerprint(doc) {
  const json = JSON.stringify(normalizeRichDoc(doc))
  let h = 2166136261
  for (let i = 0; i < json.length; i++) {
    h ^= json.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return `${json.length}:${(h >>> 0).toString(36)}`
}

/* ── 行内 Markdown → doc ── */

function richInlineNodesToHtml(nodes) {
  let out = ''
  for (const n of Array.isArray(nodes) ? nodes : []) {
    if (!n) continue
    if (n.type === 'hard_break') { out += '<br>'; continue }
    if (n.type === 'comment_ref') {
      const marker = Math.max(1, Math.round(Number(n.attrs && n.attrs.marker) || 1))
      out += `<sup class="wd-rd-comment" data-comment-marker="${marker}">[${marker}]</sup>`
      continue
    }
    if (n.type === 'note_ref') {
      const esc = v => String(v || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
      const id = esc(n.attrs && n.attrs.noteId)
      const lb = esc(n.attrs && n.attrs.label || '笔记')
      const sc = esc(n.attrs && n.attrs.source || '')
      out += `<span class="wd-rd-note" data-note-ref="1" data-note-id="${id}" data-note-label="${lb}" data-note-source="${sc}">${lb}</span>`
      continue
    }
    if (n.type === 'chat_ref') {
      const esc = v => String(v || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
      const id = esc(n.attrs && n.attrs.chatId)
      const lb = esc(n.attrs && n.attrs.label || '对话')
      out += `<span class="wd-rd-chat" data-chat-ref="1" data-chat-id="${id}" data-chat-label="${lb}">${lb}</span>`
      continue
    }
    if (n.type === 'anno_ref') {
      const esc = v => String(v || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
      const id = esc(n.attrs && n.attrs.noteId)
      const lb = esc(n.attrs && n.attrs.label || '批注')
      const key = String(n.attrs && n.attrs.key || '')
      const loc = String(n.attrs && n.attrs.locator || '')
      const aid = String(n.attrs && n.attrs.annotationId || '')
      out += `<span class="wd-rd-anno" data-anno-ref="1" data-anno-id="${id}" data-anno-label="${lb}"${key ? ` data-anno-key="${esc(key)}"` : ''}${loc ? ` data-anno-locator="${esc(loc)}"` : ''}${aid ? ` data-anno-annotation-id="${esc(aid)}"` : ''}>${lb}</span>`
      continue
    }
    if (n.type === 'citation') {
      const esc = v => String(v || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
      const key = esc(n.attrs && n.attrs.key)
      const p = String(n.attrs && n.attrs.prefix || '')
      const sf = String(n.attrs && n.attrs.suffix || '')
      const lc = String(n.attrs && n.attrs.locator || '')
      const extra = (p ? ` data-cite-prefix="${esc(p)}"` : '') + (sf ? ` data-cite-suffix="${esc(sf)}"` : '') + (lc ? ` data-cite-locator="${esc(lc)}"` : '')
      out += `<span class="wd-rd-cite" data-cite-key="${key}"${extra}>[${key}]</span>`
      continue
    }
    if (n.type === 'math_inline') {
      const tex = String(n.attrs && n.attrs.tex || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
      out += `<span class="wd-rd-math" data-math-display="0" data-math-tex="${tex}">${tex}</span>`
      continue
    }
    if (n.type === 'xref') {
      const tid = String(n.attrs && n.attrs.targetId || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
      const lb = String(n.attrs && n.attrs.label || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      out += `<span class="wd-rd-xref" data-xref-target="${tid}">（见 ${lb}）</span>`
      continue
    }
    if (n.type !== 'text') continue
    let piece = String(n.text == null ? '' : n.text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
    const marks = richNormalizeMarks(n.marks)
    let code = false, link = null, strong = false, em = false
    for (const m of marks) {
      if (m.type === 'code') code = true
      else if (m.type === 'link') link = m.attrs && m.attrs.href
      else if (m.type === 'strong') strong = true
      else if (m.type === 'em') em = true
    }
    if (code) piece = `<code>${piece}</code>`
    else {
      if (em) piece = `<em>${piece}</em>`
      if (strong) piece = `<strong>${piece}</strong>`
    }
    if (link) piece = `<a href="${String(link).replace(/"/g, '&quot;')}" target="_blank" rel="noopener noreferrer">${piece}</a>`
    out += piece
  }
  return out
}

function richBlockToHtml(block) {
  if (!block) return ''
  switch (block.type) {
    case 'paragraph': return `<p>${richInlineNodesToHtml(block.content)}</p>`
    case 'heading': {
      const level = Math.max(1, Math.min(4, Number(block.attrs && block.attrs.level) || 1))
      return `<h${level}>${richInlineNodesToHtml(block.content)}</h${level}>`
    }
    case 'blockquote': return `<blockquote>${(block.content || []).map(richBlockToHtml).join('')}</blockquote>`
    case 'bullet_list': return `<ul>${(block.content || []).map(richBlockToHtml).join('')}</ul>`
    case 'ordered_list': return `<ol${block.attrs && block.attrs.start > 1 ? ` start="${Number(block.attrs.start)}"` : ''}>${(block.content || []).map(richBlockToHtml).join('')}</ol>`
    case 'list_item': return `<li>${(block.content || []).map(richBlockToHtml).join('')}</li>`
    case 'code_block': return `<pre><code>${String(richTextFromInline(block.content)).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</code></pre>`
    case 'horizontal_rule': return '<hr>'
    case 'figure': {
      const id = String(block.attrs && block.attrs.id || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
      const caption = String(block.attrs && block.attrs.caption || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
      const fileId = String(block.attrs && block.attrs.fileId || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
      const img = fileId ? `<img class="wd-rd-figure-img" data-file-id="${fileId}" alt="${caption}">` : ''
      const capHtml = caption ? `　${caption}` : ''
      return `<figure class="wd-rd-figure" data-figure-id="${id}">${img}<figcaption><span class="wd-fig-num"></span>${capHtml}</figcaption></figure>`
    }
    case 'table_caption': {
      const id = String(block.attrs && block.attrs.id || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
      const caption = String(block.attrs && block.attrs.caption || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      const capHtml = caption ? `　${caption}` : ''
      return `<div class="wd-rd-tablecap" data-tablecap-id="${id}"><span class="wd-tbl-num"></span>${capHtml}</div>`
    }
    case 'table_note': {
      const id = String(block.attrs && block.attrs.id || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
      const note = String(block.attrs && block.attrs.note || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      const body = note ? `${note}` : ''
      return `<div class="wd-rd-tablenote" data-tablenote-id="${id}"><span class="wd-tbl-note-label">注：</span>${body}</div>`
    }
    case 'math_block': {
      const tex = String(block.attrs && block.attrs.tex || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
      return `<div class="wd-rd-mathblock" data-math-display="1" data-math-tex="${tex}">${tex}</div>`
    }
    case 'table': return `<table><tbody>${(block.content || []).map(richBlockToHtml).join('')}</tbody></table>`
    case 'table_row': return `<tr>${(block.content || []).map(richBlockToHtml).join('')}</tr>`
    case 'table_cell':
    case 'table_header': {
      const tag = block.type === 'table_header' ? 'th' : 'td'
      const a = block.attrs || {}
      const al = a.align === 'center' || a.align === 'right' || a.align === 'left' ? a.align : ''
      const cs = Math.max(1, Math.round(Number(a.colspan) || 1))
      const rs = Math.max(1, Math.round(Number(a.rowspan) || 1))
      const bg = /^#[0-9a-f]{3,8}$/i.test(String(a.background || '')) ? String(a.background) : ''
      const styles = []
      if (al) styles.push(`text-align:${al}`)
      if (bg) styles.push(`background-color:${bg}`)
      const style = styles.join(';')
      const attrs = `${cs > 1 ? ` colspan="${cs}"` : ''}${rs > 1 ? ` rowspan="${rs}"` : ''}${style ? ` style="${style}"` : ''}`
      return `<${tag}${attrs}>${(block.content || []).map(richBlockToHtml).join('')}</${tag}>`
    }
    default: return (block.content || []).map(richBlockToHtml).join('')
  }
}

/** 富文本 doc → 安全的展示 HTML（不含用户原始 HTML，标签与链接全部白名单生成）。 */
export function richDocToDisplayHtml(doc) {
  return normalizeRichDoc(doc).content.map(richBlockToHtml).join('')
}

/* ── Markdown → doc（轻量解析，覆盖笔记与迁移常见语法） ── */

function richParseInlineMd(text, activeMarks = []) {
  const out = []
  const s = String(text == null ? '' : text)
  let buf = ''
  const flush = () => { if (buf) { richPushInline(out, { type: 'text', text: buf, marks: activeMarks }); buf = '' } }
  const pushText = t => { if (t) buf += t }
  const hasMark = type => activeMarks.some(m => m.type === type)
  let i = 0
  while (i < s.length) {
    const ch = s[i]
    if (ch === '\\' && i + 1 < s.length && /[*_`\[\]\\]/.test(s[i + 1])) { pushText(s[i + 1]); i += 2; continue }
    // 章节注释锚点 [^n] 与文献引用胶囊 [[cite:key]]：结构化节点，往返 Markdown 保持原样
    if (ch === '[' && s.startsWith('[[xref:', i)) {
      const m = /^\[\[xref:([^|[\]\n]+)\|([^\[\]\n]*)\]\]/.exec(s.slice(i))
      if (m) {
        flush()
        richPushInline(out, { type: 'xref', attrs: { targetId: m[1], label: m[2] } })
        i += m[0].length
        continue
      }
    }
    if (ch === '[' && s.startsWith('[[note:', i)) {
      const m = /^\[\[note:([^|[\]\n]+)\|([^\[\]\n|]*)(?:\|([^\[\]\n|]*))?\]\]/.exec(s.slice(i))
      if (m) {
        flush()
        const attrs = { noteId: m[1], label: m[2] || '笔记' }
        if (m[3]) attrs.source = m[3]
        richPushInline(out, { type: 'note_ref', attrs })
        i += m[0].length
        continue
      }
    }
    if (ch === '[' && s.startsWith('[[chat:', i)) {
      const m = /^\[\[chat:([^|[\]\n]+)\|([^\[\]\n]*)\]\]/.exec(s.slice(i))
      if (m) {
        flush()
        richPushInline(out, { type: 'chat_ref', attrs: { chatId: m[1], label: m[2] || '对话' } })
        i += m[0].length
        continue
      }
    }
    if (ch === '[' && s.startsWith('[[anno:', i)) {
      const m = /^\[\[anno:([^|[\]\n]+)\|([^\[\]\n]*)(?:\|([^\[\]\n]*)(?:\|([^\[\]\n]*)(?:\|([^\[\]\n]*))?)?)?\]\]/.exec(s.slice(i))
      if (m) {
        flush()
        const attrs = { noteId: m[1], label: m[2] || '批注' }
        if (m[3]) attrs.key = m[3]
        if (m[4]) attrs.locator = m[4]
        if (m[5]) attrs.annotationId = m[5]
        richPushInline(out, { type: 'anno_ref', attrs })
        i += m[0].length
        continue
      }
    }
    if (ch === '[' && s.startsWith('[[cite:', i)) {
      const m = /^\[\[cite:([^\[\]\n]*)\]\]/.exec(s.slice(i))
      if (m) {
        flush()
        const segs = m[1].split('|')
        let prefix = '', suffix = '', locator = ''
        try { prefix = decodeURIComponent(segs[1] || '') } catch { prefix = segs[1] || '' }
        try { suffix = decodeURIComponent(segs[2] || '') } catch { suffix = segs[2] || '' }
        try { locator = decodeURIComponent(segs[3] || '') } catch { locator = segs[3] || '' }
        const attrs = { key: segs[0] }
        if (prefix) attrs.prefix = prefix
        if (suffix) attrs.suffix = suffix
        if (locator) attrs.locator = locator
        richPushInline(out, { type: 'citation', attrs })
        i += m[0].length
        continue
      }
    }
    if (ch === '[' && s[i + 1] === '^') {
      const m = /^\[\^(\d{1,4})\]/.exec(s.slice(i))
      if (m) {
        flush()
        richPushInline(out, { type: 'comment_ref', attrs: { marker: Number(m[1]) } })
        i += m[0].length
        continue
      }
    }
    if (ch === '$' && s[i + 1] !== '$') {
      const m = /^\$([^$\n]+)\$/.exec(s.slice(i))
      if (m && !/^\s/.test(m[1]) && !/\s$/.test(m[1])) {
        flush()
        richPushInline(out, { type: 'math_inline', attrs: { tex: m[1] } })
        i += m[0].length
        continue
      }
    }
    if (ch === '`') {
      let j = s.indexOf('`', i + 1)
      if (j > i + 1) {
        flush()
        const inner = s.slice(i + 1, j)
        richPushInline(out, { type: 'text', text: inner, marks: [...activeMarks, { type: 'code' }] })
        i = j + 1
        continue
      }
    }
    if (ch === '[' && !hasMark('link')) {
      const m = /^\[([^\]\n]+)\]\(((?:https?:\/\/|mailto:)[^)\s]+)\)/.exec(s.slice(i))
      if (m) {
        flush()
        const href = richSafeHref(m[2])
        if (href) {
          const inner = richParseInlineMd(m[1], [...activeMarks, { type: 'link', attrs: { href } }])
          for (const n of inner) richPushInline(out, n)
        } else {
          pushText(m[1])
        }
        i += m[0].length
        continue
      }
    }
    if (ch === '*' || ch === '_') {
      const double = s.startsWith(ch + ch, i)
      const token = double ? ch + ch : ch
      const type = double ? 'strong' : 'em'
      if (!hasMark(type)) {
        const end = s.indexOf(token, i + token.length)
        if (end > i + token.length && !/\s/.test(s[end - 1]) && !/\s/.test(s[i + token.length])) {
          // 单 * 不匹配 ** 内部；_ 仅在词边界生效，避免 snake_case 被误解析
          const okBoundary = ch !== '_' || ((i === 0 || !/[A-Za-z0-9]/.test(s[i - 1])) && (end + token.length >= s.length || !/[A-Za-z0-9]/.test(s[end + token.length])))
          if (okBoundary) {
            flush()
            const inner = richParseInlineMd(s.slice(i + token.length, end), [...activeMarks, { type }])
            for (const n of inner) richPushInline(out, n)
            i = end + token.length
            continue
          }
        }
      }
    }
    if (ch === '\n') {
      flush()
      richPushInline(out, { type: 'hard_break' })
      i++
      continue
    }
    pushText(ch)
    i++
  }
  flush()
  return out
}

export function richSplitTableRow(line) {
  return splitPipeTableRow(line)
}

/** Markdown（含旧笔记轻 Markdown）→ 富文本 doc。 */
export function markdownToRichDoc(input) {
  const text = String(input == null ? '' : input).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  if (!text.trim()) return emptyRichDoc()
  const lines = text.split('\n')
  const blocks = []
  let i = 0
  let para = []
  const flushPara = () => {
    if (!para.length) return
    const content = richNormalizeInline(richParseInlineMd(para.join('\n')), { nodes: 0, chars: 0 })
    blocks.push({ type: 'paragraph', ...(content.length ? { content } : {}) })
    para = []
  }
  while (i < lines.length) {
    const line = lines[i].replace(/\s+$/, '')
    // fenced code
    if (/^\s*```/.test(line)) {
      flushPara()
      const codeLines = []
      i++
      while (i < lines.length && !/^\s*```/.test(lines[i])) { codeLines.push(lines[i]); i++ }
      if (i < lines.length) i++
      const t = codeLines.join('\n')
      blocks.push({ type: 'code_block', ...(t ? { content: [{ type: 'text', text: t }] } : {}) })
      continue
    }
    if (!line.trim()) { flushPara(); i++; continue }
    let m
    if ((m = /^(#{1,6})\s+(.*)$/.exec(line))) {
      flushPara()
      const level = Math.max(1, Math.min(4, m[1].length))
      const content = richNormalizeInline(richParseInlineMd(m[2].trim()), { nodes: 0, chars: 0 })
      blocks.push({ type: 'heading', attrs: { level }, ...(content.length ? { content } : {}) })
      i++
      continue
    }
    if ((m = /^\s*\[\[tablecap:([^|\]\n]+)\|(.*?)\]\]\s*$/.exec(line))) {
      flushPara()
      blocks.push({ type: 'table_caption', attrs: { id: m[1], caption: m[2] } })
      i++
      continue
    }
    if ((m = /^\s*\[\[tablenote:([^|\]\n]+)\|(.*?)\]\]\s*$/.exec(line))) {
      flushPara()
      blocks.push({ type: 'table_note', attrs: { id: m[1], note: m[2] } })
      i++
      continue
    }
    if ((m = /^\s*\$\$([^$\n]+?)\$\$\s*$/.exec(line))) {
      flushPara()
      blocks.push({ type: 'math_block', attrs: { tex: m[1].trim() } })
      i++
      continue
    }
    if ((m = /^\s*\[\[figure:([^|\]\n]+)\|([^|\]\n]*)\|(.*?)(?:\|([^|\]\n]+))?\]\]\s*$/.exec(line))) {
      flushPara()
      blocks.push({ type: 'figure', attrs: { id: m[1], label: m[2], caption: m[3].replace(/\|$/, ''), ...(m[4] ? { fileId: m[4] } : {}) } })
      i++
      continue
    }
    if (/^\s*(?:---+|\*\*\*+|___+)\s*$/.test(line)) { flushPara(); blocks.push({ type: 'horizontal_rule' }); i++; continue }
    if (/^\s*>\s?/.test(line)) {
      flushPara()
      const qLines = []
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) { qLines.push(lines[i].replace(/^\s*>\s?/, '')); i++ }
      // 旧版从右栏拖入笔记生成的「> 【摘录 · 标题】」块：按纯文字段落迁移，不再保留引用块格式
      if (qLines.length && /^【摘录 · [\s\S]*】\s*$/.test(qLines[0].trim())) {
        for (const ln of qLines.slice(1)) {
          if (!ln.trim()) continue
          const content = richNormalizeInline(richParseInlineMd(ln), { nodes: 0, chars: 0 })
          blocks.push({ type: 'paragraph', ...(content.length ? { content } : {}) })
        }
        // 旧版导出常把摘录标题与摘录正文拆成两个相邻引用块（中间可能隔空行）：一并还原为纯文字段落
        let j = i
        while (j < lines.length && !lines[j].trim()) j++
        if (j < lines.length && /^\s*>\s?/.test(lines[j])) {
          i = j
          while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
            const ln = lines[i].replace(/^\s*>\s?/, '')
            if (ln.trim()) {
              const content = richNormalizeInline(richParseInlineMd(ln), { nodes: 0, chars: 0 })
              blocks.push({ type: 'paragraph', ...(content.length ? { content } : {}) })
            }
            i++
          }
        }
        continue
      }
      const inner = markdownToRichDoc(qLines.join('\n')).content
      blocks.push({ type: 'blockquote', content: inner.length ? inner : [{ type: 'paragraph' }] })
      continue
    }
    if (/^\s*[-*+]\s+/.test(line)) {
      flushPara()
      const items = []
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        const itemText = lines[i].replace(/^\s*[-*+]\s+/, '')
        i++
        // 续行：缩进两格以上不算新列表项；归属到当前项（与有序列表同口径，不能提前塞进 items）
        let extra = ''
        while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !/^\s*[-*+]\s+/.test(lines[i]) && !/^\s*\d+[.)]\s+/.test(lines[i])) {
          extra += (extra ? '\n' : '') + lines[i].trim()
          i++
        }
        items.push(extra ? itemText + '\n' + extra : itemText)
      }
      blocks.push({ type: 'bullet_list', content: items.map(t => ({ type: 'list_item', content: [{ type: 'paragraph', ...(richParseInlineMd(t).length ? { content: richParseInlineMd(t) } : {}) }] })) })
      continue
    }
    if (/^\s*\d+[.)]\s+/.test(line)) {
      flushPara()
      const items = []
      let start = 1
      const firstM = /^\s*(\d+)[.)]\s+/.exec(line)
      if (firstM) start = Math.max(1, Number(firstM[1]) || 1)
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
        const itemText = lines[i].replace(/^\s*\d+[.)]\s+/, '')
        i++
        let extra = ''
        while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !/^\s*[-*+]\s+/.test(lines[i]) && !/^\s*\d+[.)]\s+/.test(lines[i])) { extra += (extra ? '\n' : '') + lines[i].trim(); i++ }
        items.push(extra ? itemText + '\n' + extra : itemText)
      }
      blocks.push({ type: 'ordered_list', attrs: { start }, content: items.map(t => ({ type: 'list_item', content: [{ type: 'paragraph', ...(richParseInlineMd(t).length ? { content: richParseInlineMd(t) } : {}) }] })) })
      continue
    }
    // pipe table：首行 + 分隔行
    if (line.includes('|') && i + 1 < lines.length && /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(lines[i + 1])) {
      flushPara()
      const header = richSplitTableRow(line)
      const alignRow = richSplitTableRow(lines[i + 1]).map(c => {
        const t = String(c || '').trim()
        const l = t.startsWith(':')
        const r = t.endsWith(':')
        return l && r ? 'center' : r ? 'right' : l ? 'left' : ''
      })
      const rows = [header]
      i += 2
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) { rows.push(richSplitTableRow(lines[i])); i++ }
      const width = Math.max(...rows.map(r => r.length))
      blocks.push({
        type: 'table',
        content: rows.map((cells, ri) => ({
          type: 'table_row',
          content: Array.from({ length: width }, (_, ci) => {
            const al = alignRow[ci] || ''
            return {
              type: ri === 0 ? 'table_header' : 'table_cell',
              ...(al ? { attrs: { align: al } } : {}),
              content: [{ type: 'paragraph', ...(richParseInlineMd(cells[ci] || '').length ? { content: richParseInlineMd(cells[ci] || '') } : {}) }],
            }
          }),
        })),
      })
      continue
    }
    para.push(line)
    i++
  }
  flushPara()
  if (!blocks.length) blocks.push({ type: 'paragraph' })
  return normalizeRichDoc({ type: 'doc', content: blocks })
}

/* ── 旧 Zotero HTML → doc ── */

function richDecodeEntities(s) {
  const map = { nbsp: ' ', ensp: ' ', emsp: ' ', thinsp: ' ', lt: '<', gt: '>', amp: '&', quot: '"', apos: "'", mdash: '—', ndash: '–', hellip: '…', middot: '·', bull: '•', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»', copy: '©', reg: '®', deg: '°', times: '×' }
  return String(s == null ? '' : s).replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, g) => {
    if (g[0] === '#') {
      const hex = g[1] === 'x' || g[1] === 'X'
      const n = hex ? parseInt(g.slice(2), 16) : Number(g.slice(1))
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m
    }
    const v = map[g.toLowerCase()]
    return v === undefined ? m : v
  })
}

function richInlineHtmlNodes(html, marks = []) {
  const out = []
  const s = String(html == null ? '' : html)
  const tokenRe = /<(?:!--[\s\S]*?--|\/?\s*([a-zA-Z0-9]+)(?:\s[^>]*)?)>/g
  let last = 0
  let m
  const pushText = t => {
    const text = richDecodeEntities(t).replace(/\s+/g, ' ')
    if (!text) return
    // 不在文本开头强行塞空格；保留原始单空格即可
    if (text === ' ' && (out.length === 0 || out[out.length - 1].type === 'hard_break')) return
    richPushInline(out, { type: 'text', text, marks })
  }
  while ((m = tokenRe.exec(s))) {
    pushText(s.slice(last, m.index))
    last = tokenRe.lastIndex
    const raw = m[0]
    const tag = (m[1] || '').toLowerCase()
    if (!tag || raw.startsWith('<!--')) continue
    const closing = /^<\s*\//.test(raw)
    if (tag === 'br') { richPushInline(out, { type: 'hard_break' }); continue }
    if (!closing) {
      if (tag === 'strong' || tag === 'b') marks = [...marks, { type: 'strong' }]
      else if (tag === 'em' || tag === 'i') marks = [...marks, { type: 'em' }]
      else if (tag === 'code') marks = [...marks, { type: 'code' }]
      else if (tag === 'a') {
        const hm = /\bhref\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(raw)
        const href = hm ? richSafeHref(hm[2] || hm[3] || hm[4] || '') : ''
        if (href) marks = [...marks, { type: 'link', attrs: { href } }]
      }
    } else {
      if (tag === 'strong' || tag === 'b') marks = marks.filter(x => x.type !== 'strong')
      else if (tag === 'em' || tag === 'i') marks = marks.filter(x => x.type !== 'em')
      else if (tag === 'code') marks = marks.filter(x => x.type !== 'code')
      else if (tag === 'a') marks = marks.filter(x => x.type !== 'link')
    }
  }
  pushText(s.slice(last))
  return richNormalizeInline(out, { nodes: 0, chars: 0 })
}

function richParaFromInline(content) {
  return { type: 'paragraph', ...(content.length ? { content } : {}) }
}

function richBlocksFromHtml(html) {
  const src = String(html == null ? '' : html).replace(/<!--[\s\S]*?-->/g, '')
  const blocks = []
  const blockRe = /<(h[1-6]|p|blockquote|ul|ol|pre|table|div|section|article|hr)\b[^>]*>/gi
  let pos = 0
  let m
  const pushLoose = txt => {
    const t = txt.trim()
    if (!t) return
    const parts = t.split(/\n{2,}/)
    for (const part of parts) {
      if (!part.trim()) continue
      blocks.push(richParaFromInline(richInlineHtmlNodes(part)))
    }
  }
  while ((m = blockRe.exec(src))) {
    pushLoose(richDecodeEntities(src.slice(pos, m.index)))
    const tag = m[1].toLowerCase()
    if (tag === 'hr') { blocks.push({ type: 'horizontal_rule' }); pos = blockRe.lastIndex; continue }
    const startEnd = blockRe.lastIndex
    // 找到配对的结束标签：必须从当前开始标签之后开始扫描，并兼容同类嵌套。
    // 注意不能从 src 开头找 </tag>，否则连续空段落（如 </p><p> </p>）会匹配到前一个闭合标签，
    // 导致 blockRe.lastIndex 倒退并陷入死循环，整页卡死。
    const tagRe = new RegExp(`<${tag}\\b[^>]*>|<\\/${tag}\\s*>`, 'gi')
    tagRe.lastIndex = startEnd
    let depth = 1
    let close = null
    let em
    while ((em = tagRe.exec(src))) {
      if (/^<\//.test(em[0])) {
        depth -= 1
        if (depth === 0) { close = em.index; blockRe.lastIndex = tagRe.lastIndex; break }
      } else if (!/\/\s*>$/.test(em[0])) {
        depth += 1
      }
    }
    if (close === null) { close = src.length; blockRe.lastIndex = src.length }
    // 兜底：任何情况下游标都必须向前推进，避免异常 HTML 拖死主线程。
    if (blockRe.lastIndex <= m.index) blockRe.lastIndex = m.index + m[0].length
    const inner = src.slice(startEnd, close)
    if (tag === 'h1' || tag === 'h2' || tag === 'h3' || tag === 'h4' || tag === 'h5' || tag === 'h6') {
      const level = Math.min(4, Math.max(1, Number(tag.slice(1)) || 1))
      const content = richInlineHtmlNodes(inner)
      blocks.push({ type: 'heading', attrs: { level }, ...(content.length ? { content } : {}) })
    } else if (tag === 'p') {
      blocks.push(richParaFromInline(richInlineHtmlNodes(inner)))
    } else if (tag === 'blockquote') {
      const innerBlocks = richBlocksFromHtml(inner)
      blocks.push({ type: 'blockquote', content: innerBlocks.length ? innerBlocks : [{ type: 'paragraph' }] })
    } else if (tag === 'ul' || tag === 'ol') {
      const items = []
      const liRe = /<li\b[^>]*>([\s\S]*?)<\/li\s*>/gi
      let lm
      while ((lm = liRe.exec(inner))) items.push(lm[1])
      const parsed = items.map(li => {
        // 嵌套列表极简处理：拍平为段落文本，避免被当成为空
        if (/<(?:ul|ol)\b/i.test(li)) {
          const first = li.split(/<(?:ul|ol)\b/i)[0]
          return { type: 'list_item', content: [richParaFromInline(richInlineHtmlNodes(first))] }
        }
        return { type: 'list_item', content: [richParaFromInline(richInlineHtmlNodes(li))] }
      })
      blocks.push({ type: tag === 'ul' ? 'bullet_list' : 'ordered_list', content: parsed.length ? parsed : [{ type: 'list_item', content: [{ type: 'paragraph' }] }] })
    } else if (tag === 'pre') {
      const t = richDecodeEntities(inner.replace(/<[^>]+>/g, '')).replace(/^\n+|\n+$/g, '')
      blocks.push({ type: 'code_block', ...(t ? { content: [{ type: 'text', text: t }] } : {}) })
    } else if (tag === 'table') {
      const rows = []
      const trRe = /<tr\b[^>]*>([\s\S]*?)<\/tr\s*>/gi
      let rm
      while ((rm = trRe.exec(inner))) {
        const cells = []
        const cellRe = /<(td|th)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi
        let cm
        while ((cm = cellRe.exec(rm[1]))) {
          cells.push({ type: cm[1].toLowerCase() === 'th' ? 'table_header' : 'table_cell', content: [richParaFromInline(richInlineHtmlNodes(cm[2]))] })
        }
        rows.push({ type: 'table_row', content: cells.length ? cells : [{ type: 'table_cell', content: [{ type: 'paragraph' }] }] })
      }
      blocks.push({ type: 'table', content: rows.length ? rows : [{ type: 'table_row', content: [{ type: 'table_cell', content: [{ type: 'paragraph' }] }] }] })
    } else {
      const innerBlocks = richBlocksFromHtml(inner)
      blocks.push(...innerBlocks)
    }
    pos = blockRe.lastIndex
  }
  pushLoose(richDecodeEntities(src.slice(pos)))
  return blocks
}

/** 旧版 Zotero HTML / 普通 HTML 片段 → doc；未知标签拆壳保留文字。 */
export function htmlToRichDoc(html) {
  const raw = String(html == null ? '' : html)
  if (!/^\s*<(?:[a-zA-Z][a-zA-Z0-9]*[\s/>]|!--|!doctype)/i.test(raw)) return markdownToRichDoc(raw)
  const body = raw.replace(/^\s*<!doctype[^>]*>/i, '')
  const blocks = richBlocksFromHtml(body).filter(Boolean)
  if (!blocks.length) blocks.push({ type: 'paragraph' })
  return normalizeRichDoc({ type: 'doc', content: blocks })
}

/** 判断文本是否应按 HTML 解析（与笔记层现有规则一致）。 */
export function richLooksHtml(s) {
  return /^\s*<(?:[a-zA-Z][a-zA-Z0-9]*[\s/>]|!--|!doctype)/i.test(String(s == null ? '' : s))
}

/** 备注：旧笔记 content → doc（自动区分 HTML / Markdown）。 */
export function legacyContentToRichDoc(content) {
  return richLooksHtml(content) ? htmlToRichDoc(content) : markdownToRichDoc(content)
}
