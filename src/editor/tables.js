import { Plugin, Selection, NodeSelection, TextSelection } from 'prosemirror-state'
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

/* ── 整表删除：表题（table_caption）与表注（table_note）是表格的兄弟块，删表时必须一并带走 ── */

/** 表格本身连同紧邻的表题（正上方，不管光标选从哪里开始）与表注（正下方）在文档里的范围 [start, end]。 */
function tableBlockRangeAround(doc, tablePos, tableNode) {
  let start = tablePos
  let end = tablePos + tableNode.nodeSize
  try {
    const before = doc.resolve(tablePos).nodeBefore
    if (before && before.type === richSchema.nodes.table_caption) start = tablePos - before.nodeSize
  } catch { /* ignore */ }
  try {
    const after = doc.nodeAt(end)
    if (after && after.type === richSchema.nodes.table_note) end += after.nodeSize
  } catch { /* ignore */ }
  return [start, end]
}

/** 同上的范围，但带 id 校验：表题 / 表注的 id 与表格题注 id 一致时才算这张表的（导出 / 回导以 id 配对）。 */
function tableBlockRangeById(doc, tablePos, tableNode, captionId) {
  const [start0, end0] = tableBlockRangeAround(doc, tablePos, tableNode)
  let start = start0
  let end = end0
  const cap = start < tablePos ? doc.nodeAt(start) : null
  if (cap && captionId && String(cap.attrs && cap.attrs.id || '') !== String(captionId)) start = tablePos
  const note = end > tablePos + tableNode.nodeSize ? doc.nodeAt(tablePos + tableNode.nodeSize) : null
  if (note && captionId && String(note.attrs && note.attrs.id || '') !== String(captionId)) end = tablePos + tableNode.nodeSize
  return [start, end]
}

/** 选区 [from, to) 是否把某张表整张删掉：是则返回连同相邻表题 / 表注的扩展删除范围，否则返回 null。 */
export function expandTableDeleteRange(doc, from, to) {
  if (!doc || typeof from !== 'number' || typeof to !== 'number' || !(to > from)) return null
  let start = from
  let end = to
  let hit = false
  doc.descendants((node, pos) => {
    if (!node || node.type !== richSchema.nodes.table) return true
    const tStart = pos
    const tEnd = pos + node.nodeSize
    // 表格整体落在删除范围内（恰好从表格边界开始 / 结束也算）
    if (from <= tStart && to >= tEnd) {
      hit = true
      let capId = ''
      try {
        const before = doc.resolve(tStart).nodeBefore
        if (before && before.type === richSchema.nodes.table_caption) capId = String(before.attrs && before.attrs.id || '')
      } catch { /* ignore */ }
      const r = tableBlockRangeById(doc, tStart, node, capId)
      if (r[0] < start) start = r[0]
      if (r[1] > end) end = r[1]
    }
    return true
  })
  return hit ? [start, end] : null
}

/** 当前表格在文档里的位置（光标 / 选区在表内，或整张表被 NodeSelection 选中）；找不到返回 -1。 */
function currentTableHit(state) {
  const sel = state.selection
  if (!sel) return null
  if (sel instanceof NodeSelection && sel.node && sel.node.type === richSchema.nodes.table) {
    return { pos: sel.from, node: sel.node }
  }
  const $pos = sel.$from || (state.doc && typeof sel.from === 'number' ? state.doc.resolve(sel.from) : null)
  if (!$pos) return null
  for (let d = $pos.depth; d >= 1; d--) {
    const n = $pos.node(d)
    if (n && n.type === richSchema.nodes.table) return { pos: $pos.before(d), node: n }
  }
  return null
}

/** table_del 命令：删除当前表格，并把它的表题（正上方）与表注（正下方）一起删掉（同一事务，可一步撤销）。 */
export function deleteRichTable(state, dispatch) {
  if (!state) return false
  const hit = currentTableHit(state)
  if (!hit) return false
  if (dispatch) {
    let capId = ''
    try {
      const before = state.doc.resolve(hit.pos).nodeBefore
      if (before && before.type === richSchema.nodes.table_caption) capId = String(before.attrs && before.attrs.id || '')
    } catch { /* ignore */ }
    const [start, end] = tableBlockRangeById(state.doc, hit.pos, hit.node, capId)
    const tr = state.tr.delete(start, end)
    try { tr.setSelection(Selection.near(tr.doc.resolve(Math.min(tr.doc.content.size, start)), 1)) } catch { /* ignore */ }
    dispatch(tr.scrollIntoView())
  }
  return true
}

/**
 * 键盘整表删除：选中整张表（NodeSelection / 拖选覆盖整表）后按 Backspace 或 Delete，
 * 与「删除整个表格」命令一致，把相邻的表题与表注一并删除；只选中表内部分内容时交回默认行为。
 */
export function tableBlockDeletePlugin() {
  return new Plugin({
    props: {
      handleKeyDown(view, event) {
        if (!view || !view.state || !event) return false
        const key = event.key
        if (key !== 'Backspace' && key !== 'Delete') return false
        if (event.altKey || event.ctrlKey || event.metaKey) return false
        const state = view.state
        const sel = state.selection
        let range = null
        if (sel instanceof NodeSelection && sel.node && sel.node.type === richSchema.nodes.table) {
          let capId = ''
          try {
            const before = state.doc.resolve(sel.from).nodeBefore
            if (before && before.type === richSchema.nodes.table_caption) capId = String(before.attrs && before.attrs.id || '')
          } catch { /* ignore */ }
          range = tableBlockRangeById(state.doc, sel.from, sel.node, capId)
        } else if (sel && sel instanceof TextSelection && !sel.empty) {
          range = expandTableDeleteRange(state.doc, sel.from, sel.to)
        }
        if (!range) return false
        const tr = state.tr.delete(range[0], range[1])
        try { tr.setSelection(Selection.near(tr.doc.resolve(Math.min(tr.doc.content.size, range[0])), 1)) } catch { /* ignore */ }
        view.dispatch(tr.scrollIntoView())
        return true
      },
    },
  })
}
