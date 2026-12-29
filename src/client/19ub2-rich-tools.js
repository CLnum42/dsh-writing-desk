/**
 * 查找条的停靠容器：③ 章节 / ④ 全稿 / ② 大纲规划 / ③ 右栏规划都按“工具栏下方的滚动视口”停靠，
 * 让查找条 sticky 贴在工具栏正下方，而不是插在正文流里跟着章节标题 / 小节标题走。
 */
function findFindBarDockHost(wrapEl) {
  let el = wrapEl && (wrapEl.parentElement || wrapEl.parentNode)
  while (el) {
    const cl = el.classList
    if (cl && (cl.contains('wd-paper-scroll') || cl.contains('wd-body-scroll') || cl.contains('wd-plan-scroll') || cl.contains('wd-mat-body'))) return el
    el = el.parentElement || el.parentNode || null
  }
  return null
}

/** 给一个富文本编辑器装查找 / 替换条：⌘F 打开，Enter / ↓ 下一个，Shift+Enter / ↑ 上一个，Esc 关闭；工具条按钮可再次点击切换关闭。 */
function installEditorFindBar(wrapEl, mountEl, getHandle, onOpenChange) {
  const searchIn = h('input', { type: 'text', class: 'wd-find-input', placeholder: tr('rich.find'), 'aria-label': tr('rich.find2'), autocomplete: 'off' })
  const replaceIn = h('input', { type: 'text', class: 'wd-find-input', placeholder: tr('rich.replace'), 'aria-label': tr('rich.replace2'), autocomplete: 'off' })
  const countEl = h('span', { class: 'wd-find-count' }, '')
  const btnPrev = h('button', { type: 'button', class: 'wd-find-btn wd-find-icon', title: tr('rich.previousShiftEnter'), 'aria-label': tr('rich.previous') }, ic('up', 13))
  const btnNext = h('button', { type: 'button', class: 'wd-find-btn wd-find-icon', title: tr('rich.nextEnter'), 'aria-label': tr('rich.next') }, ic('down', 13))
  const btnReplace = h('button', { type: 'button', class: 'wd-find-btn' }, tr('rich.replace3'))
  const btnAll = h('button', { type: 'button', class: 'wd-find-btn' }, tr('rich.replaceAll'))
  const btnClose = h('button', { type: 'button', class: 'wd-find-btn wd-find-icon', title: tr('lib.detail.closeEsc'), 'aria-label': tr('rich.closeFind') }, ic('close', 13))
  const bar = h('div', { class: 'wd-findbar', role: 'search', 'aria-label': tr('rich.findReplace2') },
    searchIn, countEl, btnPrev, btnNext,
    h('span', { class: 'wd-find-sep' }),
    replaceIn, btnReplace, btnAll,
    h('span', { class: 'grow' }),
    btnClose,
  )
  bar.style.display = 'none'
  wrapEl.insertBefore(bar, mountEl)
  bar._wdOwnerWrap = wrapEl
  let layer = null
  const st = { open: false, query: '', matches: [], idx: -1 }

  // 打开时把查找条搬进滚动视口顶部的 sticky 浮层；关闭时搬回 wrapEl 收好，不把正文流撑开，也不跟着纸面滚动。
  const mountInDock = () => {
    const host = findFindBarDockHost(wrapEl)
    if (!host) {
      if (bar.parentElement !== wrapEl) { try { wrapEl.insertBefore(bar, mountEl) } catch { /* ignore */ } }
      return false
    }
    try {
      for (const c of Array.from(host.children || [])) {
        if (c && c !== layer && c.classList && c.classList.contains('wd-findbar-layer')) {
          try { if (c.parentElement) c.parentElement.removeChild(c) } catch { /* ignore */ }
        }
      }
    } catch { /* ignore */ }
    if (!layer) layer = h('div', { class: 'wd-findbar-layer' })
    if (layer.parentElement !== host) {
      const first = host.firstElementChild !== undefined ? host.firstElementChild : ((host.children && host.children[0]) || null)
      try { host.insertBefore(layer, first) } catch {
        if (bar.parentElement !== wrapEl) { try { wrapEl.insertBefore(bar, mountEl) } catch { /* ignore */ } }
        return false
      }
    }
    if (bar.parentElement !== layer) { try { layer.appendChild(bar) } catch { /* ignore */ } }
    return true
  }
  const detachFromDock = () => {
    if (layer && layer.parentElement) { try { layer.parentElement.removeChild(layer) } catch { /* ignore */ } }
    layer = null
    try { if (bar.parentElement !== wrapEl) wrapEl.insertBefore(bar, mountEl) } catch { /* ignore */ }
  }

  const syncButtons = () => {
    const has = !!(st.query && st.matches.length)
    btnPrev.disabled = !has
    btnNext.disabled = !has
    btnReplace.disabled = !has || !st.idx && st.idx !== 0
    btnAll.disabled = !(st.query && st.matches.length)
    countEl.textContent = st.query ? (st.matches.length ? `${st.idx + 1}/${st.matches.length}` : tr('rich.noMatches')) : ''
  }
  const applyActive = () => {
    const handle = getHandle()
    if (!handle || !handle.view) return
    highlightRichEditorSearch(handle, st.query, st.idx < 0 ? 0 : st.idx, st.matches)
    const m = st.matches[st.idx]
    if (m) selectRichEditorRange(handle, m.from, m.to, !!m.isAtom)
  }
  const update = (resetIndex) => {
    const handle = getHandle()
    if (!handle || !handle.view) return
    st.query = String(searchIn.value || '')
    st.matches = st.query ? findRichEditorMatches(handle, st.query) : []
    if (!st.matches.length) st.idx = -1
    else if (resetIndex || st.idx < 0) st.idx = 0
    else st.idx = Math.min(st.idx, st.matches.length - 1)
    applyActive()
    syncButtons()
  }
  const jump = dir => {
    if (!st.matches.length) return
    st.idx = (st.idx + dir + st.matches.length) % st.matches.length
    applyActive()
    syncButtons()
  }
  const doReplace = () => {
    const handle = getHandle()
    if (!handle || !handle.view || !st.matches.length || st.idx < 0) return
    const m = st.matches[st.idx]
    if (m.isAtom) { toast(tr('rich.citationOtherObjectsCannotBe'), 'warn'); return }
    const keep = st.idx
    if (!replaceRichEditorRange(handle, m.from, m.to, String(replaceIn.value || ''))) return
    st.idx = keep
    update(false)
    scheduleSave()
  }
  const doReplaceAll = () => {
    const handle = getHandle()
    if (!handle || !handle.view || !st.query) return
    const n = replaceAllRichEditorText(handle, st.query, String(replaceIn.value || ''))
    if (!n) { toast(tr('rich.noReplaceableMatches'), 'warn'); return }
    toast(tr('editor.replacedNPlaces', { n }))
    st.idx = -1
    update(true)
    scheduleSave()
  }
  const close = () => {
    const wasOpen = st.open
    st.open = false
    st.query = ''
    st.matches = []
    st.idx = -1
    detachFromDock()
    bar.style.display = 'none'
    const handle = getHandle()
    if (handle && handle.view) highlightRichEditorSearch(handle, '', -1)
    if (wasOpen && typeof onOpenChange === 'function') { try { onOpenChange(false) } catch { /* ignore */ } }
  }
  bar._close = close
  const open = () => {
    const wasOpen = st.open
    try { document.querySelectorAll('.wd-findbar').forEach(el => { if (el !== bar && typeof el._close === 'function') el._close() }) } catch { /* ignore */ }
    st.open = true
    mountInDock()
    bar.style.display = ''
    const handle = getHandle()
    let initial = ''
    try {
      if (handle && handle.view) {
        const { from, to } = handle.view.state.selection
        if (from !== to) initial = handle.view.state.doc.textBetween(from, to, ' ')
      }
    } catch { /* ignore */ }
    if (initial && initial.length <= 80 && !initial.includes('\n')) {
      searchIn.value = initial
    }
    searchIn.focus()
    try { searchIn.select() } catch { /* ignore */ }
    update(true)
    if (!wasOpen && typeof onOpenChange === 'function') { try { onOpenChange(true) } catch { /* ignore */ } }
  }
  const toggle = () => {
    if (st.open) {
      close()
      const handle = getHandle()
      if (handle && typeof handle.focus === 'function') { try { handle.focus() } catch { /* ignore */ } }
      return false
    }
    open()
    return true
  }
  bar.addEventListener('keydown', e => {
    if ((e.metaKey || e.ctrlKey) && !e.altKey && String(e.key || '').toLowerCase() === 'f') {
      e.preventDefault()
      e.stopPropagation()
      searchIn.focus()
      try { searchIn.select() } catch { /* ignore */ }
    }
  }, true)
  searchIn.addEventListener('input', () => update(true))
  searchIn.addEventListener('keydown', e => {
    if (e.isComposing) return
    if (e.key === 'Enter') { e.preventDefault(); if (e.shiftKey) jump(-1); else jump(1) }
    else if (e.key === 'ArrowDown') { e.preventDefault(); jump(1) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); jump(-1) }
    else if (e.key === 'Escape') { e.preventDefault(); close(); const h = getHandle(); if (h) h.focus() }
  })
  replaceIn.addEventListener('keydown', e => {
    if (e.isComposing) return
    if (e.key === 'Enter') { e.preventDefault(); doReplace() }
    else if (e.key === 'Escape') { e.preventDefault(); close(); const h = getHandle(); if (h) h.focus() }
  })
  // 按钮按下时不让输入框失焦（否则点击后还要手动把焦点抢回来）
  for (const b of [btnPrev, btnNext]) b.addEventListener('mousedown', e => { try { e.preventDefault() } catch { /* ignore */ } })
  btnPrev.addEventListener('click', () => { jump(-1); searchIn.focus() })
  btnNext.addEventListener('click', () => { jump(1); searchIn.focus() })
  btnReplace.addEventListener('click', doReplace)
  btnAll.addEventListener('click', doReplaceAll)
  btnClose.addEventListener('click', () => { close(); const h = getHandle(); if (h) h.focus() })
  wrapEl.addEventListener('keydown', e => {
    if ((e.metaKey || e.ctrlKey) && !e.altKey && String(e.key || '').toLowerCase() === 'f') {
      e.preventDefault()
      e.stopPropagation()
      open()
    }
  }, true)
  wrapEl._wdFind = { open, close, toggle, isOpen: () => !!st.open }
  return { open, close, toggle, isOpen: () => !!st.open }
}

function richFindBarHostForHandle(handle) {
  try {
    let el = handle && handle.view && handle.view.dom
    while (el) {
      if (el._wdFind) return el
      el = el.parentElement || el.parentNode || null
    }
  } catch { /* ignore */ }
  return null
}

function richEditorFindBarOpen(handle) {
  const host = richFindBarHostForHandle(handle)
  return !!(host && host._wdFind && typeof host._wdFind.isOpen === 'function' && host._wdFind.isOpen())
}

function openCurrentEditorFindBar(handle = null, toggle = false) {
  // 优先使用当前工具条目标编辑器自己的查找条；没有则回退到可见 / 任意已挂载的查找条。
  let host = richFindBarHostForHandle(handle)
  if (!host) {
    const all = Array.from(document.querySelectorAll('*'))
    host = all.find(w => w._wdFind && w.offsetParent !== null) || all.find(w => w._wdFind)
  }
  if (!host || !host._wdFind) return false
  if (toggle && typeof host._wdFind.toggle === 'function') { host._wdFind.toggle(); return true }
  host._wdFind.open()
  return true
}

/** 区域局部重绘后，关闭那些“原来握着打开查找条、但编辑器宿主已被换掉”的孤儿查找条（避免浮层残留却搜不到新正文）。 */
function closeStaleEditorFindBars() {
  try {
    document.querySelectorAll('.wd-findbar').forEach(bar => {
      if (!bar || typeof bar._close !== 'function') return
      if (!bar.style || bar.style.display === 'none') return
      const owner = bar._wdOwnerWrap
      if (!owner) return
      const ownerGone = owner.isConnected === false
      const barGone = bar.isConnected === false || !bar.parentElement
      if (ownerGone || barGone) { try { bar._close() } catch { /* ignore */ } }
    })
  } catch { /* ignore */ }
}
