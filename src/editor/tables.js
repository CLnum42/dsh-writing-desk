import { Selection, TextSelection } from 'prosemirror-state'
import { isInTable, selectedRect } from 'prosemirror-tables'
import { richSchema } from './schema.js'
import { openCaptionEditor } from './caption-edit.js'

/**
 * 在块级原子对象（图片 figure / 公式块 / 表题等）之后放置可输入的文本光标。
 * 如果后面没有可编辑文本块（结尾或紧跟另一个块级原子），补一个空段落，避免选区落到 NodeSelection 导致看不见光标。
 */
export function caretAfterBlock(tr, pos) {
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
    // 表格 / 列表 / 引用等容器：进入其中第一个文本块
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

/** 在当前顶层块后插入一个表格。默认首行为表头，其余为数据行。 */
export function insertRichTable(view, rows = 3, cols = 3) {
  if (!view) return false
  const r = Math.max(1, Math.min(30, Math.round(Number(rows) || 3)))
  const c = Math.max(1, Math.min(12, Math.round(Number(cols) || 3)))
  const cell = (header) => ({
    type: header ? 'table_header' : 'table_cell',
    attrs: { colspan: 1, rowspan: 1, colwidth: null },
    content: [{ type: 'paragraph' }],
  })
  const json = {
    type: 'table',
    content: Array.from({ length: r }, (_, ri) => ({
      type: 'table_row',
      content: Array.from({ length: c }, () => cell(ri === 0)),
    })),
  }
  try {
    const node = richSchema.nodeFromJSON(json)
    const { state } = view
    const { $from } = state.selection
    let pos = 0
    if ($from.depth >= 1) pos = Math.min(state.doc.content.size, $from.after(1))
    const capId = 'tbl_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
    const capNode = richSchema.nodes.table_caption.create({ id: capId, caption: '' })
    const tr = state.tr.insert(pos, capNode)
    tr.insert(pos + capNode.nodeSize, node)
    // 表格插入后保证其下方始终有一个可放文本光标的块（通常是空段落），避免文档以表格结尾时点不出光标
    const tableEnd = pos + capNode.nodeSize + node.nodeSize
    let nextAfter = null
    try { nextAfter = tr.doc.nodeAt(tableEnd) } catch { nextAfter = null }
    if (!nextAfter || !nextAfter.isTextblock) tr.insert(tableEnd, richSchema.nodes.paragraph.create())
    try { tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(tr.doc.content.size, pos + capNode.nodeSize + 3)), 1)) } catch { /* ignore */ }
    view.dispatch(tr.scrollIntoView())
    return true
  } catch { return false }
}

/** 当前表格上下文：光标是否在表格内、是否选了多格可合并、当前单元格是否跨行/列可拆分。 */
export function richTableInfo(view) {
  try {
    if (!view || !view.state || !isInTable(view.state)) return { inTable: false, canMerge: false, canSplit: false, cells: 0 }
    const state = view.state
    let cells = 1
    try {
      const rect = selectedRect(state)
      cells = Math.max(1, (rect.right - rect.left) * (rect.bottom - rect.top))
    } catch { cells = 1 }
    let cellNode = null
    const sel = state.selection
    if (sel && sel.$anchorCell && sel.$anchorCell.nodeAfter) cellNode = sel.$anchorCell.nodeAfter
    if (!cellNode) {
      const $from = state.selection.$from
      for (let d = $from.depth; d > 0; d--) {
        const n = $from.node(d)
        if (n && (n.type.name === 'table_cell' || n.type.name === 'table_header')) { cellNode = n; break }
      }
    }
    const canSplit = !!(cellNode && cellNode.attrs && ((Number(cellNode.attrs.colspan) || 1) > 1 || (Number(cellNode.attrs.rowspan) || 1) > 1))
    return { inTable: true, canMerge: cells > 1, canSplit, cells }
  } catch { return { inTable: false, canMerge: false, canSplit: false, cells: 0 } }
}

/** 当前选区是否在表格内。 */
export function richInTable(view) {
  if (!view) return false
  try { return !!isInTable(view.state) } catch { return false }
}

/** 插入表题：光标在表格内时插到该表格正上方，否则插到当前顶层块之后；已有表题则直接进入编辑。 */
export function insertRichTableCaption(view, attrs) {
  if (!view) return false
  const nodeType = richSchema.nodes.table_caption
  if (!nodeType) return false
  try {
    const { state } = view
    const { $from } = state.selection
    let tablePos = -1
    for (let d = $from.depth; d >= 1; d--) {
      if ($from.node(d).type === richSchema.nodes.table) { tablePos = $from.before(d); break }
    }
    if (tablePos >= 0) {
      try {
        const $t = state.doc.resolve(tablePos)
        const before = $t.nodeBefore
        if (before && before.type === nodeType) {
          const existingPos = tablePos - before.nodeSize
          if (openCaptionEditor(view, existingPos)) return true
        }
      } catch { /* ignore */ }
    }
    const node = nodeType.create(attrs || {})
    const pos = tablePos >= 0 ? tablePos : ($from.depth >= 1 ? Math.min(state.doc.content.size, $from.after(1)) : state.doc.content.size)
    const tr = state.tr.insert(pos, node)
    try {
      const nextPos = Math.min(tr.doc.content.size, pos + node.nodeSize)
      const sel = caretAfterBlock(tr, nextPos)
      if (sel) tr.setSelection(sel)
      else tr.setSelection(Selection.near(tr.doc.resolve(nextPos), 1))
    } catch { /* ignore */ }
    view.dispatch(tr.scrollIntoView())
    return true
  } catch { return false }
}

/** 当前表格正下方插入（或打开编辑）表注；表注 id 与表题 id 保持一致，便于导出 / 回导配对。 */
export function insertRichTableNote(view, attrs) {
  if (!view || !view.state) return false
  const nodeType = richSchema.nodes.table_note
  if (!nodeType) return false
  try {
    const { state } = view
    const { $from } = state.selection
    let tableDepth = -1
    for (let d = $from.depth; d >= 1; d--) {
      if ($from.node(d).type === richSchema.nodes.table) { tableDepth = d; break }
    }
    if (tableDepth < 0) return false
    const tablePos = $from.before(tableDepth)
    const tableNode = state.doc.nodeAt(tablePos)
    const afterPos = tablePos + (tableNode ? tableNode.nodeSize : 0)
    const next = state.doc.nodeAt(afterPos)
    if (next && next.type === nodeType) return openCaptionEditor(view, afterPos)
    let id = String(attrs && attrs.id || '')
    if (!id) {
      try {
        const before = state.doc.resolve(tablePos).nodeBefore
        if (before && before.type === richSchema.nodes.table_caption) id = String(before.attrs && before.attrs.id || '')
      } catch { /* ignore */ }
    }
    if (!id) id = 'tblnote_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
    const node = nodeType.create({ id, note: String(attrs && attrs.note || '') })
    const tr = state.tr.insert(afterPos, node)
    try {
      const sel = caretAfterBlock(tr, afterPos + node.nodeSize)
      if (sel) tr.setSelection(sel)
    } catch { /* ignore */ }
    view.dispatch(tr.scrollIntoView())
    openCaptionEditor(view, afterPos)
    return true
  } catch { return false }
}

/** 按 id 找到图题 / 表题并打开原位编辑（供插入图片、插入图题等外部入口调用）。 */
export function openRichCaptionEditor(view, kind, id) {
  if (!view || !view.state) return false
  let pos = -1
  try {
    view.state.doc.descendants((node, p) => {
      if (pos >= 0) return false
      if (node.type.name === kind && (!id || String(node.attrs && node.attrs.id || '') === String(id))) {
        pos = p
        return false
      }
      return true
    })
  } catch { /* ignore */ }
  if (pos < 0) return false
  return openCaptionEditor(view, pos)
}
