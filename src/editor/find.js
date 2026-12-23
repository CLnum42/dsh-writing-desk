import { PluginKey, Plugin, TextSelection, NodeSelection } from 'prosemirror-state'
import { Decoration, DecorationSet } from 'prosemirror-view'

const WD_SEARCH_KEY = new PluginKey('wdSearch')

function collectTextMatches(doc, query) {
  const q = String(query || '')
  if (!q) return []
  const lower = q.toLowerCase()
  const out = []
  doc.descendants((node, pos) => {
    if (!node.isText || !node.text) return
    const text = node.text
    const hay = text.toLowerCase()
    let at = 0
    while (at <= hay.length) {
      const i = hay.indexOf(lower, at)
      if (i < 0) break
      out.push({ from: pos + i, to: pos + i + q.length, isAtom: false })
      at = i + Math.max(1, q.length)
    }
  })
  return out
}

/** 文本节点 + 原子行内对象（引用、互指等）的可见文字一起参与查找。 */
function findMatchesInView(view, query) {
  const q = String(query || '')
  if (!view || !q) return []
  const lower = q.toLowerCase()
  const out = collectTextMatches(view.state.doc, q)
  view.state.doc.descendants((node, pos) => {
    if (node.isText || !node.isInline || !node.isAtom) return
    let visible = ''
    try {
      const dom = view.nodeDOM(pos)
      visible = dom && dom.textContent ? String(dom.textContent) : ''
    } catch { visible = '' }
    if (!visible) return
    if (visible.toLowerCase().includes(lower)) out.push({ from: pos, to: pos + node.nodeSize, isAtom: true })
  })
  out.sort((a, b) => a.from - b.from || a.to - b.to)
  return out
}

export function searchPlugin() {
  return new Plugin({
    key: WD_SEARCH_KEY,
    state: {
      init() { return { matches: [], active: -1 } },
      apply(tr, prev) {
        const meta = tr.getMeta(WD_SEARCH_KEY)
        if (meta) return { matches: Array.isArray(meta.matches) ? meta.matches : [], active: Number(meta.active) || 0 }
        if (tr.docChanged && prev.matches.length) {
          const matches = prev.matches.map(m => ({ ...m, from: tr.mapping.map(m.from), to: tr.mapping.map(m.to, 1) })).filter(m => m.to > m.from)
          return { matches, active: matches.length ? Math.min(Math.max(0, prev.active), matches.length - 1) : -1 }
        }
        return prev
      },
    },
    props: {
      decorations(state) {
        const st = WD_SEARCH_KEY.getState(state)
        if (!st || !st.matches.length) return null
        const decos = []
        st.matches.forEach((m, i) => {
          const cls = 'wd-find-hit' + (i === st.active ? ' is-active' : '')
          try {
            if (m.isAtom) decos.push(Decoration.node(m.from, m.to, { class: cls }))
            else decos.push(Decoration.inline(m.from, m.to, { class: cls }))
          } catch { /* skip invalid */ }
        })
        return decos.length ? DecorationSet.create(state.doc, decos) : null
      },
    },
  })
}

/** 把选中的查找范围滚到最近滚动容器视口内（约 38% 高度处），不依赖浏览器对失焦选区的自动滚动。 */
function scrollRichRangeIntoView(view, from, to) {
  try {
    const doc = view && view.state && view.state.doc
    if (!doc) return
    const max = doc.content.size
    const f = Math.max(0, Math.min(max, from))
    const t = Math.max(f, Math.min(max, to))
    const a = view.coordsAtPos(f)
    const b = view.coordsAtPos(t)
    if (!a || !b) return
    const top = Math.min(a.top, b.top)
    const bottom = Math.max(a.bottom, b.bottom)
    const win = typeof window !== 'undefined' ? window : null
    let scroller = view.dom && view.dom.parentElement
    const body = win && win.document && win.document.body
    while (scroller && scroller.nodeType === 1 && scroller !== body) {
      let oy = ''
      try { oy = typeof getComputedStyle === 'function' ? String(getComputedStyle(scroller).overflowY || '') : '' } catch { oy = '' }
      if (/(auto|scroll|overlay)/.test(oy) && scroller.scrollHeight > scroller.clientHeight + 2) break
      scroller = scroller.parentElement
    }
    if (scroller && scroller.nodeType === 1 && scroller !== body) {
      const rect = scroller.getBoundingClientRect()
      if (top >= rect.top + 12 && bottom <= rect.bottom - 12) return
      const desired = rect.top + Math.max(56, Math.min(scroller.clientHeight * 0.38, scroller.clientHeight - 56))
      scroller.scrollTop += top - desired
    } else if (win && typeof win.scrollBy === 'function') {
      const h = win.innerHeight || 800
      if (top < 72 || bottom > h - 72) win.scrollBy(0, top - h * 0.38)
    }
  } catch { /* ignore */ }
}

/* —— 查找 / 替换（ProseMirror 文档级，支持高亮与替换） —— */
export function findRichMatches(view, query) {
  try { return findMatchesInView(view, query) } catch { return [] }
}

export function highlightRichSearch(view, query, active, matches) {
  if (!view) return
  try {
    const list = Array.isArray(matches) ? matches : findMatchesInView(view, query)
    view.dispatch(view.state.tr.setMeta(WD_SEARCH_KEY, { matches: list, active: Number(active) || 0 }))
  } catch { /* ignore */ }
}

export function selectRichRange(view, from, to, isAtom) {
  if (!view) return false
  try {
    const doc = view.state.doc
    const f = Math.max(0, Math.min(doc.content.size, from))
    const t = Math.max(f, Math.min(doc.content.size, to))
    const sel = isAtom ? NodeSelection.create(doc, f) : TextSelection.create(doc, f, t)
    view.dispatch(view.state.tr.setSelection(sel).scrollIntoView())
    scrollRichRangeIntoView(view, f, t)
    // 查找框保持焦点时浏览器可能延后一轮布局，再补一次滚动避免高亮到了但视口没跟上
    if (typeof requestAnimationFrame === 'function') {
      try {
        if (view._wdFindScrollRaf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(view._wdFindScrollRaf)
        view._wdFindScrollRaf = requestAnimationFrame(() => {
          view._wdFindScrollRaf = 0
          scrollRichRangeIntoView(view, f, t)
        })
      } catch { /* ignore */ }
    }
    return true
  } catch { return false }
}

export function replaceRichRange(view, from, to, text) {
  if (!view) return false
  try {
    const node = view.state.doc.nodeAt(from)
    if (node && node.isAtom) return false
    view.dispatch(view.state.tr.insertText(String(text == null ? '' : text), from, to))
    return true
  } catch { return false }
}

export function replaceAllRichText(view, query, replacement) {
  if (!view) return 0
  try {
    const matches = collectTextMatches(view.state.doc, query)
    if (!matches.length) return 0
    const tr = view.state.tr
    const text = String(replacement == null ? '' : replacement)
    for (let i = matches.length - 1; i >= 0; i--) tr.insertText(text, matches[i].from, matches[i].to)
    tr.setMeta(WD_SEARCH_KEY, { matches: [], active: -1 })
    view.dispatch(tr)
    return matches.length
  } catch { return 0 }
}
