import { etr } from './i18n-bridge.js'
import { EditorState, TextSelection } from 'prosemirror-state'
import { EditorView } from 'prosemirror-view'
import { Fragment, Slice } from 'prosemirror-model'
import { keymap } from 'prosemirror-keymap'
import { baseKeymap } from 'prosemirror-commands'
import { history, undo, redo } from 'prosemirror-history'
import { commentSchema } from './schema.js'
import { normalizeCommentDoc } from '../shared/citations-format.js'
import { normalizePasteText } from '../shared/paste-format.js'

/* ───────────────────────── 注释迷你编辑器（结构化引用对象） ───────────────────────── */

function commentDocFromJSON(input) {
  const normalized = normalizeCommentDoc(input, '')
  try { return commentSchema.nodeFromJSON(normalized) } catch { return commentSchema.node('doc', null, [commentSchema.node('paragraph')]) }
}

export function createCommentEditor({ mount, doc, readOnly = false, ariaLabel = '', focusKey = 'comment-body', onChange, onCitationClick, onEscape }) {
  let view
  const initial = commentDocFromJSON(doc)
  const keys = { 'Mod-z': undo, 'Mod-y': redo, 'Mod-Shift-z': redo }
  if (onEscape) keys['Escape'] = () => { onEscape(); return true }
  const state = EditorState.create({
    doc: initial,
    schema: commentSchema,
    plugins: [history(), keymap(keys), keymap(baseKeymap)],
  })
  view = new EditorView(mount, {
    state,
    editable: () => !readOnly,
    attributes: {
      class: 'wd-comment-pm',
      role: 'textbox',
      'aria-multiline': 'true',
      'aria-label': ariaLabel || etr('rich.ed.ariaCommentBody', null, '注释内容'),
      spellcheck: 'false',
      'data-focus-key': focusKey,
    },
    dispatchTransaction(tr) {
      const next = view.state.apply(tr)
      view.updateState(next)
      if (tr.docChanged && onChange) {
        try { onChange(view.state.doc.toJSON()) } catch { /* ignore */ }
      }
    },
    handleClickOn(view2, pos, node, nodePos, event) {
      if (!node || node.type.name !== 'note_citation') return false
      if (event) { try { event.preventDefault() } catch { /* ignore */ } }
      if (onCitationClick) onCitationClick(node, nodePos)
      return true
    },
    handlePaste(view2, event) {
      const cd = event && event.clipboardData
      if (!cd) return false
      const text = normalizePasteText((() => { try { return cd.getData('text/plain') || '' } catch { return '' } })())
      event.preventDefault()
      if (!text) return true
      const paras = text.split(/\n{2,}/).filter(p => p !== '')
      const nodes = []
      for (const para of paras) {
        const content = []
        para.split('\n').forEach((ln, i) => {
          if (i > 0) content.push(commentSchema.nodes.hard_break.create())
          if (ln) content.push(commentSchema.text(ln))
        })
        nodes.push(commentSchema.nodes.paragraph.create(null, content))
      }
      if (!nodes.length) return true
      const tr = view2.state.tr
      if (nodes.length === 1) tr.replaceSelection(new Slice(nodes[0].content, 0, 0))
      else tr.replaceSelection(new Slice(Fragment.fromArray(nodes), 0, 0))
      view2.dispatch(tr.scrollIntoView())
      return true
    },
  })
  return {
    view,
    getDoc() { return view.state.doc.toJSON() },
    setDoc(next) {
      try {
        const n = commentDocFromJSON(next)
        view.updateState(EditorState.create({ doc: n, schema: commentSchema, plugins: [history(), keymap(keys), keymap(baseKeymap)] }))
      } catch { /* ignore */ }
    },
    focus() { try { view.focus() } catch { /* ignore */ } },
    destroy() { try { view.destroy() } catch { /* ignore */ } },
    insertCitation(attrs = {}) {
      try {
        const node = commentSchema.nodes.note_citation.create({
          refKey: String(attrs.refKey || ''),
          locator: String(attrs.locator || ''),
          override: String(attrs.override || ''),
        })
        let tr = view.state.tr
        const sel = tr.selection
        if (sel && sel.to !== sel.from) tr = tr.setSelection(TextSelection.create(tr.doc, sel.to))
        tr = tr.replaceSelectionWith(node).scrollIntoView()
        view.dispatch(tr)
        view.focus()
        return true
      } catch { return false }
    },
    updateCitation(pos, attrs = {}) {
      try {
        const node = view.state.doc.nodeAt(pos)
        if (!node || node.type.name !== 'note_citation') return false
        view.dispatch(view.state.tr.setNodeMarkup(pos, null, {
          ...node.attrs,
          ...(attrs.refKey !== undefined ? { refKey: String(attrs.refKey || '') } : {}),
          ...(attrs.locator !== undefined ? { locator: String(attrs.locator || '') } : {}),
          ...(attrs.override !== undefined ? { override: String(attrs.override || '') } : {}),
        }))
        return true
      } catch { return false }
    },
    removeCitation(pos) {
      try {
        const node = view.state.doc.nodeAt(pos)
        if (!node || node.type.name !== 'note_citation') return false
        view.dispatch(view.state.tr.delete(pos, pos + node.nodeSize))
        return true
      } catch { return false }
    },
  }
}
