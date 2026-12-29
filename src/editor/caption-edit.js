/* 题注（图题 / 表题）原位编辑：点击题注文字，在原位置覆盖一个无边框编辑层，
 * Enter / 失焦提交，Esc 取消；编号自动生成且不可编辑，只编辑说明文字。 */
import { etr } from './i18n-bridge.js'
import { normalizePasteText } from '../shared/paste-format.js'

let activeCaption = null

function captionKindOf(node) {
  if (!node) return ''
  if (node.type.name === 'figure') return 'figure'
  if (node.type.name === 'table_caption') return 'table_caption'
  if (node.type.name === 'table_note') return 'table_note'
  return ''
}

function captionIdAttr(kind) {
  if (kind === 'figure') return 'data-figure-id'
  if (kind === 'table_note') return 'data-tablenote-id'
  return 'data-tablecap-id'
}

function captionAttrName(kind) {
  return kind === 'table_note' ? 'note' : 'caption'
}

function locateCaptionPosByDom(view, el, kind, fallbackNode, fallbackPos) {
  if (fallbackNode && captionKindOf(fallbackNode) === kind) return fallbackPos
  if (!view || !el) return -1
  const targetId = (el.getAttribute && el.getAttribute(captionIdAttr(kind))) || ''
  const match = (node, p) => node && node.type.name === kind && (!targetId || String(node.attrs && node.attrs.id || '') === targetId)
  let base = -1
  try { base = view.posAtDOM(el, 0) } catch { /* ignore */ }
  for (const p of [base, base - 1, base + 1, base - 2]) {
    if (p < 0 || p > view.state.doc.content.size) continue
    try {
      const n = view.state.doc.nodeAt(p)
      if (match(n, p)) return p
    } catch { /* ignore */ }
  }
  if (targetId) {
    let found = -1
    view.state.doc.descendants((node, p) => {
      if (found >= 0) return false
      if (match(node, p)) found = p
      return found < 0
    })
    if (found >= 0) return found
  }
  return -1
}

function locateByEventCoords(view, event, kind) {
  try {
    if (!event || !view || typeof view.posAtCoords !== 'function') return -1
    const cx = Number(event.clientX), cy = Number(event.clientY)
    if (!Number.isFinite(cx) || !Number.isFinite(cy)) return -1
    const hit = view.posAtCoords({ left: cx, top: cy })
    if (!hit) return -1
    for (const p of [hit.inside, hit.pos, hit.pos - 1, hit.pos + 1, hit.pos - 2]) {
      if (!Number.isFinite(p) || p < 0 || p > view.state.doc.content.size) continue
      try {
        const n = view.state.doc.nodeAt(p)
        if (n && n.type.name === kind) return p
      } catch { /* ignore */ }
    }
  } catch { /* ignore */ }
  return -1
}

/** 判断点击是否命中图题 / 表题文字；命中则返回 { kind, pos, lineEl }。 */
export function captionTargetFromEvent(view, event, node, nodePos) {
  const raw = event && event.target
  const el = raw && raw.nodeType === 1 ? raw : raw && raw.parentElement
  if (!el || typeof el.closest !== 'function' || !view || !view.dom) return null
  if (!view.dom.contains(el)) return null
  const tblNote = el.closest('.wd-rd-tablenote')
  if (tblNote) {
    let pos = locateCaptionPosByDom(view, tblNote, 'table_note', node, nodePos)
    if (pos < 0) pos = locateByEventCoords(view, event, 'table_note')
    if (pos >= 0) return { kind: 'table_note', pos, lineEl: tblNote }
  }
  const tbl = el.closest('.wd-rd-tablecap')
  if (tbl) {
    let pos = locateCaptionPosByDom(view, tbl, 'table_caption', node, nodePos)
    if (pos < 0) pos = locateByEventCoords(view, event, 'table_caption')
    if (pos >= 0) return { kind: 'table_caption', pos, lineEl: tbl }
  }
  const fig = el.closest('figure.wd-rd-figure')
  if (fig) {
    const capEl = el.closest('figcaption')
    if (capEl && fig.contains(capEl)) {
      let pos = locateCaptionPosByDom(view, fig, 'figure', node, nodePos)
      if (pos < 0) pos = locateByEventCoords(view, event, 'figure')
      if (pos >= 0) return { kind: 'figure', pos, lineEl: capEl }
    }
  }
  return null
}

function effectiveBackground(el) {
  try {
    let cur = el
    const win = el.ownerDocument.defaultView || window
    while (cur && cur.nodeType === 1) {
      const c = win.getComputedStyle(cur).backgroundColor
      if (c && c !== 'transparent' && c !== 'rgba(0, 0, 0, 0)') return c
      cur = cur.parentElement
    }
  } catch { /* ignore */ }
  return 'var(--wd-bg, #ffffff)'
}

function captionSeq(view, pos, kind) {
  let seq = 0
  let found = 0
  view.state.doc.descendants((node, p) => {
    if (node.type.name === kind) {
      seq++
      if (p === pos) found = seq
      return false
    }
    return true
  })
  return found || seq || 1
}

/** 章节编辑器挂在全文连续纸面里时，表号要延续前面章节已用的表格数（与导出编号一致）。 */
function captionTableOffset(view) {
  try {
    const el = view && view.dom && typeof view.dom.closest === 'function' ? view.dom.closest('[data-tbl-offset]') : null
    const n = el ? Number(el.getAttribute('data-tbl-offset')) : 0
    return Number.isFinite(n) && n > 0 ? Math.round(n) : 0
  } catch { return 0 }
}

function cleanCaption(text) {
  return normalizePasteText(text).replace(/\s+/g, ' ').trim().slice(0, 500)
}

function placeCaretAtEnd(el) {
  try {
    const doc = el.ownerDocument
    const win = doc.defaultView || window
    const sel = win.getSelection()
    if (!sel) return
    const range = doc.createRange()
    range.selectNodeContents(el)
    range.collapse(false)
    sel.removeAllRanges()
    sel.addRange(range)
  } catch { /* ignore */ }
}

/** 关闭当前打开的题注编辑层；commit=true 提交，false 取消。 */
export function closeCaptionEditor(commit = false, onlyView = null) {
  if (!activeCaption) return false
  if (onlyView && activeCaption.view !== onlyView) return false
  try { activeCaption.finish(!!commit, false) } catch { /* ignore */ }
  return true
}

/** 打开指定位置的题注编辑层（pos 为 figure / table_caption 节点起始位置）。 */
export function openCaptionEditor(view, pos, opts = {}) {
  if (!view || !view.state || typeof document === 'undefined') return false
  let node = null
  try { node = view.state.doc.nodeAt(pos) } catch { return false }
  const kind = captionKindOf(node)
  if (!kind) return false
  if (activeCaption) {
    try { activeCaption.finish(true, false) } catch { /* ignore */ }
  }

  const doc = view.dom.ownerDocument || document
  const win = doc.defaultView || window
  let host = null
  try { host = view.nodeDOM(pos) } catch { host = null }
  if (host && host.nodeType !== 1) host = host.parentElement || null
  let lineEl = null
  if (kind === 'table_note') {
    if (host && host.matches && host.matches('.wd-rd-tablenote')) lineEl = host
    else if (host && host.querySelector) lineEl = host.querySelector('.wd-rd-tablenote')
    if (!lineEl) {
      const all = view.dom.querySelectorAll('.wd-rd-tablenote')
      for (const el of Array.from(all)) {
        const id = String(node.attrs && node.attrs.id || '')
        if (!id || el.getAttribute('data-tablenote-id') === id) { lineEl = el; break }
      }
    }
  } else if (kind === 'table_caption') {
    if (host && host.matches && host.matches('.wd-rd-tablecap')) lineEl = host
    else if (host && host.querySelector) lineEl = host.querySelector('.wd-rd-tablecap')
    if (!lineEl) {
      const id = String(node.attrs && node.attrs.id || '')
      if (id) {
        const all = view.dom.querySelectorAll('.wd-rd-tablecap')
        for (const el of Array.from(all)) if (el.getAttribute('data-tablecap-id') === id) { lineEl = el; break }
      }
    }
  } else {
    if (host && host.matches && host.matches('figcaption')) lineEl = host
    else if (host && host.querySelector) lineEl = host.querySelector('figcaption')
    if (!lineEl) {
      const id = String(node.attrs && node.attrs.id || '')
      const all = view.dom.querySelectorAll('figure.wd-rd-figure')
      for (const el of Array.from(all)) {
        if (!id || el.getAttribute('data-figure-id') === id) { lineEl = el.querySelector('figcaption'); if (lineEl) break }
      }
    }
  }
  if (!lineEl) return false

  const attrName = captionAttrName(kind)
  const oldCaption = String(node.attrs && node.attrs[attrName] || '')
  const tableOffset = kind === 'table_caption' ? captionTableOffset(view) : 0
  const seq = captionSeq(view, pos, kind) + tableOffset
  const writingEn = !!(view && view.dom && view.dom.getAttribute && view.dom.getAttribute('data-writing-lang') === 'en')
  const prefixText = kind === 'table_note'
    ? (writingEn ? 'Note: ' : '注：')
    : (kind === 'figure'
      ? (writingEn ? `Figure ${seq}  ` : `图 ${seq}\u3000`)
      : (writingEn ? `Table ${seq}  ` : `表 ${seq}\u3000`))
  const placeholder = kind === 'figure' ? etr('rich.ed.addFigureCaption', null, '点击添加图题') : (kind === 'table_note' ? etr('rich.ed.addTableNote', null, '点击添加表注') : etr('rich.ed.addTableCaption', null, '点击添加表题'))
  const kindClass = kind === 'figure' ? 'is-figure' : (kind === 'table_note' ? 'is-tablenote' : 'is-table')

  const overlay = doc.createElement('div')
  overlay.className = `wd-caption-editor ${kindClass}`
  overlay.setAttribute('data-caption-editor', kind)
  const prefixEl = doc.createElement('span')
  prefixEl.className = 'wd-caption-edit-prefix'
  prefixEl.textContent = prefixText
  prefixEl.setAttribute('aria-hidden', 'true')
  const editEl = doc.createElement('span')
  editEl.className = 'wd-caption-edit-text' + (oldCaption ? '' : ' is-empty')
  editEl.setAttribute('contenteditable', 'true')
  editEl.setAttribute('role', 'textbox')
  editEl.setAttribute('aria-label', kind === 'figure' ? etr('rich.ed.ariaFigCaption', null, '图题') : (kind === 'table_note' ? etr('rich.ed.ariaTableNote', null, '表注') : etr('rich.ed.ariaTableCaption', null, '表题')))
  editEl.setAttribute('data-placeholder', placeholder)
  editEl.setAttribute('spellcheck', 'false')
  editEl.textContent = oldCaption
  overlay.appendChild(prefixEl)
  overlay.appendChild(editEl)
  ;(doc.body || view.dom.parentElement || view.dom).appendChild(overlay)

  const rect = (() => { try { return lineEl.getBoundingClientRect() } catch { return null } })()
  if (!rect || (rect.width === 0 && rect.height === 0)) {
    overlay.remove()
    return false
  }
  let cs = null
  try { cs = win.getComputedStyle(lineEl) } catch { /* ignore */ }
  const isClippedOut = r => {
    try {
      if (r.bottom <= 0 || r.top >= (win.innerHeight || 0) || r.right <= 0 || r.left >= (win.innerWidth || 0)) return true
      let cur = lineEl.parentElement
      while (cur && cur !== doc.body && cur !== doc.documentElement) {
        const st = win.getComputedStyle(cur)
        if (/(auto|scroll|hidden|clip)/.test(`${st.overflowY} ${st.overflowX}`)) {
          const cr = cur.getBoundingClientRect()
          if (r.bottom <= cr.top || r.top >= cr.bottom || r.right <= cr.left || r.left >= cr.right) return true
        }
        cur = cur.parentElement
      }
    } catch { /* ignore */ }
    return false
  }
  const positionOverlay = () => {
    try {
      if (!lineEl.isConnected || !overlay.isConnected) return
      const r = lineEl.getBoundingClientRect()
      overlay.style.left = `${Math.round(r.left)}px`
      overlay.style.top = `${Math.round(r.top)}px`
      overlay.style.width = `${Math.max(40, Math.round(r.width))}px`
      overlay.style.minHeight = `${Math.max(18, Math.round(r.height))}px`
      overlay.style.visibility = isClippedOut(r) ? 'hidden' : 'visible'
    } catch { /* ignore */ }
  }
  positionOverlay()
  overlay.style.background = effectiveBackground(lineEl)
  if (cs) {
    overlay.style.fontSize = cs.fontSize
    overlay.style.lineHeight = cs.lineHeight
    overlay.style.fontFamily = cs.fontFamily
    overlay.style.letterSpacing = cs.letterSpacing
    overlay.style.color = kind === 'table_caption' ? cs.color : (cs.color || 'var(--wd-text2)')
    overlay.style.fontWeight = kind === 'table_caption' ? cs.fontWeight : '400'
  }
  lineEl.classList.add('wd-caption-host-editing')

  let closed = false
  let focusTimer = 0
  let stateObj = null

  const focusEdit = () => {
    if (closed) return
    try { editEl.focus({ preventScroll: true }) } catch { try { editEl.focus() } catch { /* ignore */ } }
    let placed = false
    const cx = Number(opts && opts.clickX)
    const cy = Number(opts && opts.clickY)
    if (Number.isFinite(cx) && Number.isFinite(cy)) {
      try {
        let range = null
        if (doc.caretRangeFromPoint) range = doc.caretRangeFromPoint(cx, cy)
        else if (doc.caretPositionFromPoint) {
          const cp = doc.caretPositionFromPoint(cx, cy)
          if (cp) {
            range = doc.createRange()
            range.setStart(cp.offsetNode, cp.offset)
            range.collapse(true)
          }
        }
        if (range && editEl.contains(range.startContainer)) {
          const sel = win.getSelection()
          if (sel) {
            sel.removeAllRanges()
            sel.addRange(range)
            placed = true
          }
        }
      } catch { /* ignore */ }
    }
    if (!placed) placeCaretAtEnd(editEl)
  }

  const onKeyDown = e => {
    if (e.isComposing || e.keyCode === 229) return
    if ((e.metaKey || e.ctrlKey) && !e.altKey && String(e.key || '').toLowerCase() === 's') {
      e.preventDefault()
      e.stopPropagation()
      finish(true, true)
      try { doc.dispatchEvent(new CustomEvent('wd-save-request', { bubbles: true })) } catch { /* ignore */ }
    } else if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault()
      e.stopPropagation()
      finish(true, true)
    } else if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      finish(false, true)
    }
  }
  const onInput = () => {
    let text = editEl.textContent || ''
    if (/[\r\n]/.test(text)) {
      text = text.replace(/[\r\n]+/g, ' ')
      editEl.textContent = text
      placeCaretAtEnd(editEl)
    }
    editEl.classList.toggle('is-empty', text === '')
  }
  const onPaste = e => {
    e.preventDefault()
    e.stopPropagation()
    let text = ''
    try { text = normalizePasteText(e.clipboardData && e.clipboardData.getData('text/plain') || '').replace(/\s*\n+\s*/g, ' ') } catch { /* ignore */ }
    if (!text) return
    try {
      if ((editEl.textContent || '') === '') {
        editEl.textContent = text
        placeCaretAtEnd(editEl)
        editEl.classList.toggle('is-empty', false)
        return
      }
      const sel = win.getSelection()
      if (sel && sel.rangeCount && editEl.contains(sel.anchorNode)) {
        const range = sel.getRangeAt(0)
        range.deleteContents()
        const tn = doc.createTextNode(text)
        range.insertNode(tn)
        range.setStartAfter(tn)
        range.collapse(true)
        sel.removeAllRanges()
        sel.addRange(range)
      } else {
        editEl.appendChild(doc.createTextNode(text))
        placeCaretAtEnd(editEl)
      }
    } catch {
      editEl.textContent = (editEl.textContent || '') + text
      placeCaretAtEnd(editEl)
    }
    editEl.classList.toggle('is-empty', (editEl.textContent || '') === '')
  }
  const onDocMouseDown = e => {
    if (!overlay.contains(e.target)) finish(true, false)
  }
  const onScroll = () => {
    if (!lineEl.isConnected) { finish(false, false); return }
    positionOverlay()
  }
  const onOverlayMouseDown = e => {
    if (e.target === overlay || e.target === prefixEl) {
      e.preventDefault()
      focusEdit()
    }
  }

  function finish(commit, refocus) {
    if (closed) return
    closed = true
    try { clearTimeout(focusTimer) } catch { /* ignore */ }
    try { editEl.removeEventListener('keydown', onKeyDown) } catch { /* ignore */ }
    try { editEl.removeEventListener('input', onInput) } catch { /* ignore */ }
    try { editEl.removeEventListener('paste', onPaste) } catch { /* ignore */ }
    try { overlay.removeEventListener('mousedown', onOverlayMouseDown) } catch { /* ignore */ }
    try { doc.removeEventListener('mousedown', onDocMouseDown, true) } catch { /* ignore */ }
    try { win.removeEventListener('scroll', onScroll, true) } catch { /* ignore */ }
    try { win.removeEventListener('resize', onScroll, true) } catch { /* ignore */ }
    try { lineEl.classList.remove('wd-caption-host-editing') } catch { /* ignore */ }
    try { overlay.remove() } catch { /* ignore */ }
    if (activeCaption === stateObj) activeCaption = null
    if (commit) {
      const next = cleanCaption(editEl.textContent || '')
      if (next !== oldCaption) {
        try {
          const cur = view.state.doc.nodeAt(pos)
          if (cur && cur.type.name === kind) {
            view.dispatch(view.state.tr.setNodeMarkup(pos, null, { ...cur.attrs, [attrName]: next }))
          }
        } catch { /* ignore */ }
      }
    }
    if (refocus) { try { view.focus() } catch { /* ignore */ } }
  }

  editEl.addEventListener('keydown', onKeyDown)
  editEl.addEventListener('input', onInput)
  editEl.addEventListener('paste', onPaste)
  overlay.addEventListener('mousedown', onOverlayMouseDown)
  doc.addEventListener('mousedown', onDocMouseDown, true)
  win.addEventListener('scroll', onScroll, true)
  win.addEventListener('resize', onScroll, true)

  stateObj = { finish, view }
  activeCaption = stateObj
  focusEdit()
  focusTimer = setTimeout(() => {
    if (!closed && doc.activeElement !== editEl) focusEdit()
  }, 0)
  return true
}