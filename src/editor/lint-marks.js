import { Plugin, PluginKey, TextSelection } from 'prosemirror-state'
import { Decoration, DecorationSet } from 'prosemirror-view'
import { mapLintIssuesToDoc } from '../shared/text-health.js'

/* P0-3 行内体检标记：ProseMirror Decoration，只画细下划线，不插节点、不改 Markdown、不引发布局跳动。 */
export const WD_LINT_MARKS_KEY = new PluginKey('wdLintMarks')

function buildDecorations(doc, ranges) {
  const decos = []
  for (const r of ranges) {
    try {
      if (r.to > r.from && r.from >= 0 && r.to <= doc.content.size) {
        decos.push(Decoration.inline(r.from, r.to, {
          class: 'wd-lint-mark',
          'data-wd-lint-idx': String(r.idx),
        }))
      }
    } catch { /* 跳过无效区间 */ }
  }
  return decos.length ? DecorationSet.create(doc, decos) : DecorationSet.empty
}

export function lintMarksPlugin() {
  return new Plugin({
    key: WD_LINT_MARKS_KEY,
    state: {
      init() { return { enabled: false, issues: [], ranges: [], decorations: DecorationSet.empty } },
      apply(tr, prev) {
        const meta = tr.getMeta(WD_LINT_MARKS_KEY)
        if (meta) {
          const enabled = !!meta.enabled
          const issues = enabled && Array.isArray(meta.issues) ? meta.issues : []
          const ranges = enabled && issues.length
            ? mapLintIssuesToDoc(tr.doc.toJSON(), String(meta.draft || ''), issues)
            : []
          return { enabled, issues: enabled ? issues : [], ranges, decorations: buildDecorations(tr.doc, ranges) }
        }
        if (!prev.enabled || !tr.docChanged) return prev
        const ranges = []
        for (const r of prev.ranges) {
          try {
            const from = tr.mapping.map(r.from, -1)
            const to = tr.mapping.map(r.to, 1)
            if (to > from && to <= tr.doc.content.size) ranges.push({ ...r, from, to })
          } catch { /* 跳过映射失败的区间 */ }
        }
        return { ...prev, ranges, decorations: buildDecorations(tr.doc, ranges) }
      },
    },
    props: {
      decorations(state) {
        const st = WD_LINT_MARKS_KEY.getState(state)
        return st && st.decorations ? st.decorations : null
      },
    },
  })
}

export function setLintMarks(view, config) {
  if (!view || !view.state) return
  const meta = config && typeof config === 'object' ? config : { enabled: false }
  view.dispatch(view.state.tr.setMeta(WD_LINT_MARKS_KEY, meta))
}

export function getLintIssueAt(view, idx) {
  const st = view && view.state ? WD_LINT_MARKS_KEY.getState(view.state) : null
  return st && st.issues && st.issues[idx] ? st.issues[idx] : null
}

export function focusLintIssue(view, idx) {
  const st = view && view.state ? WD_LINT_MARKS_KEY.getState(view.state) : null
  const range = st && Array.isArray(st.ranges) ? st.ranges.find(r => r.idx === idx) : null
  if (!range) return false
  try {
    const sel = TextSelection.create(view.state.doc, range.from, range.to)
    view.dispatch(view.state.tr.setSelection(sel).scrollIntoView())
    try { view.focus() } catch { /* ignore */ }
    return true
  } catch { return false }
}