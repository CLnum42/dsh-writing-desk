/* ───────────── 选区 AI 写作：正文淡高亮 decoration 与写回后定位滚动 ───────────── */
import { Plugin, PluginKey, Selection } from 'prosemirror-state'
import { Decoration, DecorationSet } from 'prosemirror-view'

const WD_AIW_HIGHLIGHT_KEY = new PluginKey('wd-aiw-hl')

/** 选区 AI 写作打开面板时给正文选区保留的一层只读淡高亮（不改用户选区、不写文档）。 */
export function aiwHighlightPlugin() {
  return new Plugin({
    key: WD_AIW_HIGHLIGHT_KEY,
    state: {
      init() { return DecorationSet.empty },
      apply(tr, set) {
        const meta = tr.getMeta(WD_AIW_HIGHLIGHT_KEY)
        if (meta) {
          if (meta.clear || !(meta.from < meta.to)) return DecorationSet.empty
          try {
            const size = tr.doc.content.size
            const from = Math.max(0, Math.min(size, meta.from))
            const to = Math.max(from, Math.min(size, meta.to))
            if (!(from < to)) return DecorationSet.empty
            return DecorationSet.create(tr.doc, [Decoration.inline(from, to, { class: 'wd-aiw-body-hl' })])
          } catch { return DecorationSet.empty }
        }
        return set.map(tr.mapping, tr.doc)
      },
    },
    props: { decorations(state) { return WD_AIW_HIGHLIGHT_KEY.getState(state) || DecorationSet.empty } },
  })
}


/** 给选区 AI 写作目标保留一层淡高亮（只读 decoration；关闭面板时清除）。 */
export function setRichAiwHighlight(view, from, to) {
  try {
    if (!view || !view.state) return false
    view.dispatch(view.state.tr.setMeta(WD_AIW_HIGHLIGHT_KEY, { from: Number(from), to: Number(to) }))
    return true
  } catch { return false }
}

/** 清除选区 AI 写作淡高亮。 */
export function clearRichAiwHighlight(view) {
  try {
    if (!view || !view.state) return false
    view.dispatch(view.state.tr.setMeta(WD_AIW_HIGHLIGHT_KEY, { clear: true }))
    return true
  } catch { return false }
}
/** 按正文可见非空白字符序号找到 ProseMirror 位置并滚动到视口中间（AI 写回后定位改动处用）。 */
export function scrollRichVisibleOffsetIntoView(view, visibleOffset) {
  try {
    if (!view || !view.state) return false
    const target = Math.max(0, Number(visibleOffset) || 0)
    let seen = 0
    let found = -1
    view.state.doc.descendants((node, pos) => {
      if (found >= 0) return false
      if (!node || !node.isText || !node.text) return true
      for (let i = 0; i < node.text.length; i++) {
        if (/\s/.test(node.text[i])) continue
        if (seen === target) { found = pos + i; return false }
        seen++
      }
      return true
    })
    if (found < 0) return false
    try { view.dispatch(view.state.tr.setSelection(Selection.near(view.state.doc.resolve(found))).scrollIntoView()) } catch { /* ignore */ }
    try {
      const at = typeof view.domAtPos === 'function' ? view.domAtPos(found) : null
      const n = at && at.node
      const el = n && (n.nodeType === 1 ? n : n.parentElement)
      if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'center', inline: 'nearest' })
    } catch { /* ignore */ }
    return true
  } catch { return false }
}
