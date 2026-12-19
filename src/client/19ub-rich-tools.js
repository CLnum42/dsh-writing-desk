/* ───────────────────────── 章节富文本：图题 / 公式 / 图片 / 表格插入 + 工具条 + 查找替换 ───────────────────────── */

// 从 19u-rich-chapter.js 拆出的插入与工具条逻辑；与 19u / 19ua 共处同一个闭包。

function insertRichFigureAtTarget(handle) {
  if (!handle || !handle.view) return
  const id = 'fig_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
  if (!insertRichEditorBlock(handle, 'figure', { id, label: '', caption: '' })) return
  scheduleSave()
  const opened = openRichEditorCaption(handle, 'figure', id)
  if (!opened) { try { handle.focus() } catch { /* ignore */ } }
}


function insertRichMathAtTarget(handle, display) {
  if (!handle || !handle.view) return
  const sel = handle.view.state.selection
  const selected = sel && !sel.empty ? handle.view.state.doc.textBetween(sel.from, sel.to, ' ') : ''
  promptDialog({
    title: display ? '插入公式块' : '插入行内公式',
    label: 'LaTeX 公式（支持 x^2、\\frac{a}{b}、\\int_0^1 等标准写法）',
    placeholder: display ? '\\sum_{i=1}^{n} a_i' : 'x^2 + y^2',
    defaultValue: selected.trim(),
    multiline: true,
    confirmText: display ? '插入公式块' : '插入公式',
  }).then(tex => {
    if (tex === null || tex === undefined) return
    const source = String(tex).trim()
    if (!source) { toast('公式内容不能为空', 'warn'); return }
    const ok = display
      ? insertRichEditorBlock(handle, 'math_block', { tex: source })
      : insertRichEditorMarker(handle, 'math_inline', { tex: source })
    if (!ok) return
    if (typeof ensureKatexCssIfMath === 'function') ensureKatexCssIfMath(handle.view && handle.view.dom)
    scheduleSave()
    try { handle.focus() } catch { /* ignore */ }
  }).catch(() => {})
}

function insertRichImageFigure(handle) {
  if (!handle || !handle.view || !S.data.project) return
  const pid = S.data.project.id
  const input = h('input', { type: 'file', accept: 'image/*', style: { display: 'none' } })
  document.body.appendChild(input)
  input.addEventListener('change', async () => {
    const file = input.files && input.files[0]
    input.remove()
    if (!file || !file.type.startsWith('image/')) { if (file) toast('请选择图片文件', 'warn'); return }
    if (file.size > 25 * 1024 * 1024) { toast('图片不能超过 25MB', 'warn'); return }
    try {
      if (typeof toast === 'function') toast('正在插入图片…')
      const r = await uploadFileRaw(file, file.name)
      const rec = r && r.file
      if (!rec) throw new Error('上传失败')
      if (!S.data.files) S.data.files = []
      if (!S.data.files.some(f => f.id === rec.id)) S.data.files.push(rec)
      const id = 'fig_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
      if (!insertRichEditorBlock(handle, 'figure', { id, label: '', caption: '', fileId: rec.id })) return
      // 新插入的 figure DOM 还没跑到挂载后的首次 hydrate，这里立即补 src
      hydrateRichMedia(handle.view.dom)
      scheduleSave()
      const opened = openRichEditorCaption(handle, 'figure', id)
      if (!opened) { try { handle.focus() } catch { /* ignore */ } }
    } catch (e) {
      toast('插入图片失败：' + (e && e.message ? e.message : '未知错误'), 'err')
    }
  })
  input.click()
}


function insertRichTableCaptionAtTarget(handle) {
  if (!handle || !handle.view) return
  const id = 'tbl_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
  if (!insertRichEditorTableCaption(handle, { id, caption: '' })) return
  scheduleSave()
  // 已有表题时 insertRichCaption 会直接打开原位编辑；只有新建时按 id 打开
  openRichEditorCaption(handle, 'table_caption', id)
  paintUnifiedBodyRichToolbar()
}

function closeTableMenu() {
  try { document.querySelectorAll('.wd-table-menu').forEach(el => el.remove()) } catch { /* ignore */ }
}

/** 表格按钮：光标不在表格内时插入 3×3 表格；在表格内时弹出增删行列/删除表格菜单。 */
function handleRichTableButton(anchorEl, target) {
  const cur = target()
  if (!cur || !cur.handle || !cur.handle.view) return
  closeRichCitePicker()
  if (!richEditorInTable(cur.handle)) {
    if (!insertRichEditorTable(cur.handle, 3, 3)) return
    scheduleSave()
    try { cur.handle.focus() } catch { /* ignore */ }
    paintUnifiedBodyRichToolbar()
    return
  }
  closeTableMenu()
  const menu = h('div', { class: 'wd-table-menu', role: 'menu', 'aria-label': '表格操作' })
  const items = [
    ['在上方插入表题', '__table_caption__'],
    ['下方插入行', 'table_add_row'],
    ['上方插入行', 'table_add_row_before'],
    ['右侧插入列', 'table_add_col'],
    ['左侧插入列', 'table_add_col_before'],
    ['删除当前行', 'table_del_row'],
    ['删除当前列', 'table_del_col'],
  ]
  let close = () => {}
  const outside = e => { if (!menu.contains(e.target) && e.target !== anchorEl) close() }
  const onKey = e => { if (e.key === 'Escape') { e.preventDefault(); close() } }
  close = () => { menu.remove(); document.removeEventListener('mousedown', outside, true); document.removeEventListener('keydown', onKey, true) }
  for (const [label, cmd] of items) {
    menu.appendChild(h('button', {
      type: 'button', role: 'menuitem', class: 'wd-table-menu-item', onMousedown: e => e.preventDefault(),
      onClick: () => {
        const live = target()
        if (cmd === '__table_caption__') {
          close()
          if (live) insertRichTableCaptionAtTarget(live.handle)
          return
        }
        if (live && execRichEditorCommand(live.handle, cmd)) {
          scheduleSave()
          try { live.handle.focus() } catch { /* ignore */ }
          paintUnifiedBodyRichToolbar()
        }
        close()
      },
    }, label))
  }
  menu.appendChild(h('div', { class: 'wd-table-menu-sep' }))
  menu.appendChild(h('button', {
    type: 'button', role: 'menuitem', class: 'wd-table-menu-item is-danger', onMousedown: e => e.preventDefault(),
    onClick: () => {
      const live = target()
      if (live && execRichEditorCommand(live.handle, 'table_del')) {
        scheduleSave()
        try { live.handle.focus() } catch { /* ignore */ }
        paintUnifiedBodyRichToolbar()
      }
      close()
    },
  }, '删除整个表格'))
  document.body.appendChild(menu)
  const r = anchorEl.getBoundingClientRect()
  const w = menu.offsetWidth || 168
  menu.style.left = `${Math.round(Math.max(8, Math.min(r.left, window.innerWidth - w - 8)))}px`
  const top = r.bottom + 6
  menu.style.top = `${Math.round(top + (menu.offsetHeight || 240) > window.innerHeight - 8 ? Math.max(8, r.top - (menu.offsetHeight || 240) - 6) : top)}px`
  setTimeout(() => { document.addEventListener('mousedown', outside, true); document.addEventListener('keydown', onKey, true) }, 0)
}

function richToolbarButton(label, title, onClick, cmd) {
  const b = h('button', {
    type: 'button', class: 'wd-rich-tool', title, 'aria-label': title,
    ...(cmd ? { 'data-rich-cmd': cmd } : {}),
    onMousedown: e => e.preventDefault(),
    onClick,
  }, label)
  // 明确阻止 mousedown 抢焦点：点工具条时编辑器保持选区与光标，输入法继续可用
  b.addEventListener('mousedown', e => e.preventDefault())
  return b
}

/** 统一的格式/注释/文献工具条；target 是动态解析函数，返回当前激活编辑器 { handle, chapter } 或 null。 */
function buildRichCommandToolbar(target, paintRef, extraClass, ariaLabel) {
  const paint = () => {
    try {
      const cur = target()
      const active = cur && cur.handle ? richEditorActiveState(cur.handle) : {}
      const canUndo = cur && cur.handle && typeof richEditorCanUndo === 'function' ? richEditorCanUndo(cur.handle) : false
      const canRedo = cur && cur.handle && typeof richEditorCanRedo === 'function' ? richEditorCanRedo(cur.handle) : false
      const map = { bold: 'strong', italic: 'em', h2: 'h2', h3: 'h3', quote: 'quote', bullet: 'bullet', ordered: 'ordered' }
      const disabled = !cur
      for (const btn of bar.querySelectorAll('.wd-rich-tool')) {
        const action = btn.getAttribute('data-rich-action')
        if (action === 'undo') { btn.disabled = disabled || !canUndo; continue }
        if (action === 'redo') { btn.disabled = disabled || !canRedo; continue }
        if (action === 'save') { btn.disabled = disabled || !S.data.project; continue }
        btn.disabled = disabled
        const k = btn.getAttribute('data-rich-cmd')
        if (k) {
          const on = !disabled && !!(active && map[k] && active[map[k]])
          btn.classList.toggle('on', on)
          btn.setAttribute('aria-pressed', on ? 'true' : 'false')
        }
      }
    } catch { /* ignore */ }
  }
  paintRef.paint = paint
  const withTarget = fn => () => {
    const cur = target()
    if (!cur || !cur.handle) return
    fn(cur)
    try { cur.handle.focus() } catch { /* ignore */ }
    paint()
  }
  const cmd = name => withTarget(cur => execRichEditorCommand(cur.handle, name))
  let refBtn = null
  let commentBtn = null
  const saveBtn = richToolbarButton('保存', '立即保存全部修改（⌘S）', withTarget(() => {
    if (typeof manualSaveNow === 'function') manualSaveNow()
  }))
  saveBtn.setAttribute('data-rich-action', 'save')
  const undoBtn = richToolbarButton('撤销', '撤销键入（⌘Z）', cmd('undo'))
  undoBtn.setAttribute('data-rich-action', 'undo')
  const redoBtn = richToolbarButton('重做', '重做键入（⇧⌘Z）', cmd('redo'))
  redoBtn.setAttribute('data-rich-action', 'redo')
  // 工具栏按任务分组：① 文字样式 → ② 插入（注释 / 引用 / 公式 / 图表）→ ③ 工具（清除格式 · 撤销 / 重做 · 立即保存）。
  // 自动保存是兜底，所以「保存」不再占第一格，挪到最右；⌘B 只属于「加粗」。
  const bar = h('div', { class: 'wd-rich-toolbar wd-rich-chapter-bar' + (extraClass ? ' ' + extraClass : ''), role: 'toolbar', 'aria-label': ariaLabel || '章节格式工具' },
    richToolbarButton('B', '加粗（⌘B）', cmd('bold'), 'bold'),
    richToolbarButton('I', '斜体（⌘I）', cmd('italic'), 'italic'),
    richToolbarButton('H2', '二级标题', cmd('h2'), 'h2'),
    richToolbarButton('H3', '三级标题', cmd('h3'), 'h3'),
    richToolbarButton('引用块', '引用块（blockquote）', cmd('quote'), 'quote'),
    richToolbarButton('• 列表', '无序列表', cmd('bullet'), 'bullet'),
    richToolbarButton('1. 列表', '有序列表', cmd('ordered'), 'ordered'),
    h('span', { class: 'wd-rich-sep' }),
    commentBtn = richToolbarButton('注释', '在选区末尾插入注释标记，并打开注释卡片编辑内容（可引用文献）', withTarget(cur => { createRichChapterComment(cur.handle, cur.chapter, commentBtn); try { commentBtn.blur() } catch { /* ignore */ } })),
    refBtn = richToolbarButton('引用', '在光标处插入引用：外部文献按当前引用样式显示，文内引用显示为（见 第 N 节）', withTarget(cur => {
      openRichReferencePicker(refBtn, cur.handle, cur.chapter)
      refBtn.blur()
    })),
    richToolbarButton('行内公式', '在光标处插入行内公式（双击公式可修改）', withTarget(cur => insertRichMathAtTarget(cur.handle, false))),
    richToolbarButton('独立公式', '在当前段落后插入独立公式（双击公式可修改）', withTarget(cur => insertRichMathAtTarget(cur.handle, true))),
    richToolbarButton('图题', '在当前段落后插入图题（图号按章节自动编排）', () => {
      const cur = target()
      if (!cur) return
      insertRichFigureAtTarget(cur.handle)
    }),
    richToolbarButton('图片', '上传图片并作为带图题的插图插入', withTarget(cur => insertRichImageFigure(cur.handle))),
    tableBtn = richToolbarButton('表格', '插入 3×3 表格；光标在表格内时可增删行列或删除表格', () => {
      handleRichTableButton(tableBtn, target)
    }),
    richToolbarButton('表题', '插入表题（表号按章节自动编排；光标在表格内时置于表格上方）', withTarget(cur => insertRichTableCaptionAtTarget(cur.handle))),
    h('span', { class: 'wd-rich-sep' }),
    richToolbarButton('查找', '查找 / 替换当前章节（⌘F）', () => { openCurrentEditorFindBar() }),
    richToolbarButton('清除格式', '清除所选文字的格式', cmd('clear')),
    undoBtn,
    redoBtn,
    saveBtn,
  )
  return { el: bar, paint }
}

function buildRichChapterToolbar(handle, chapter, paintRef, extraClass) {
  return buildRichCommandToolbar(() => (handle && handle.view ? { handle, chapter } : null), paintRef, extraClass, '章节格式工具')
}

function activeRichBodyEntry() {
  if (!activeRichBodyId) return null
  const entry = richChapterEditors.get(activeRichBodyId)
  if (!entry || entry.mode !== 'body' || !entry.handle || !entry.handle.view) return null
  const dom = entry.handle.view.dom
  if (dom && typeof dom.isConnected === 'boolean' && !dom.isConnected) return null
  return entry
}

function paintUnifiedBodyRichToolbar() {
  if (!unifiedBodyBar || !unifiedBodyBar.isConnected) return
  try { if (unifiedBodyBar._paint) unifiedBodyBar._paint() } catch { /* ignore */ }
}

/** 全文视图顶部唯一一条编辑器工具条：禁用态表示还没有激活任何一节，点击正文后自动作用于那一节。 */
function buildUnifiedBodyRichToolbar() {
  const paintRef = { paint: () => {} }
  const idleHint = h('span', { class: 'wd-body-bar-idle' }, '点击正文后启用')
  const bar = buildRichCommandToolbar(() => activeRichBodyEntry(), paintRef, 'wd-body-rich-toolbar', '全文格式工具').el
  bar.title = '全文格式工具：点击任意一节正文后可用'
  bar.appendChild(idleHint)
  const basePaint = paintRef.paint
  bar._paint = () => {
    try { basePaint() } catch { /* ignore */ }
    const idle = !activeRichBodyEntry()
    bar.classList.toggle('is-idle', idle)
    idleHint.style.display = idle ? '' : 'none'
  }
  unifiedBodyBar = bar
  bar._paint()
  return bar
}

/** 给一个富文本编辑器装查找 / 替换条：⌘F 打开，Enter 下一个，Shift+Enter 上一个，Esc 关闭。 */
function installEditorFindBar(wrapEl, mountEl, getHandle) {
  const searchIn = h('input', { type: 'text', class: 'wd-find-input', placeholder: '查找…', 'aria-label': '查找', autocomplete: 'off' })
  const replaceIn = h('input', { type: 'text', class: 'wd-find-input', placeholder: '替换为…', 'aria-label': '替换为', autocomplete: 'off' })
  const countEl = h('span', { class: 'wd-find-count' }, '')
  const btnPrev = h('button', { type: 'button', class: 'wd-find-btn wd-find-icon', title: '上一个（Shift+Enter）', 'aria-label': '上一个' }, ic('up', 13))
  const btnNext = h('button', { type: 'button', class: 'wd-find-btn wd-find-icon', title: '下一个（Enter）', 'aria-label': '下一个' }, ic('down', 13))
  const btnReplace = h('button', { type: 'button', class: 'wd-find-btn' }, '替换')
  const btnAll = h('button', { type: 'button', class: 'wd-find-btn' }, '全部替换')
  const btnClose = h('button', { type: 'button', class: 'wd-find-btn wd-find-icon', title: '关闭（Esc）', 'aria-label': '关闭查找' }, ic('close', 13))
  const bar = h('div', { class: 'wd-findbar', role: 'search', 'aria-label': '查找和替换' },
    searchIn, countEl, btnPrev, btnNext,
    h('span', { class: 'wd-find-sep' }),
    replaceIn, btnReplace, btnAll,
    h('span', { class: 'grow' }),
    btnClose,
  )
  bar.style.display = 'none'
  wrapEl.insertBefore(bar, mountEl)
  const st = { open: false, query: '', matches: [], idx: -1 }

  const syncButtons = () => {
    const has = !!(st.query && st.matches.length)
    btnPrev.disabled = !has
    btnNext.disabled = !has
    btnReplace.disabled = !has || !st.idx && st.idx !== 0
    btnAll.disabled = !(st.query && st.matches.length)
    countEl.textContent = st.query ? (st.matches.length ? `${st.idx + 1}/${st.matches.length}` : '无匹配') : ''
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
    if (m.isAtom) { toast('引用等对象不可直接替换文字', 'warn'); return }
    const keep = st.idx
    if (!replaceRichEditorRange(handle, m.from, m.to, String(replaceIn.value || ''))) return
    st.idx = keep
    update(false)
    if (typeof scheduleSave === 'function') scheduleSave()
  }
  const doReplaceAll = () => {
    const handle = getHandle()
    if (!handle || !handle.view || !st.query) return
    const n = replaceAllRichEditorText(handle, st.query, String(replaceIn.value || ''))
    if (!n) { toast('没有可替换的匹配', 'warn'); return }
    toast(`已替换 ${n} 处`)
    st.idx = -1
    update(true)
    if (typeof scheduleSave === 'function') scheduleSave()
  }
  const close = () => {
    st.open = false
    st.query = ''
    st.matches = []
    st.idx = -1
    bar.style.display = 'none'
    const handle = getHandle()
    if (handle && handle.view) highlightRichEditorSearch(handle, '', -1)
  }
  bar._close = close
  const open = () => {
    try { document.querySelectorAll('.wd-findbar').forEach(el => { if (el !== bar && typeof el._close === 'function') el._close() }) } catch { /* ignore */ }
    st.open = true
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
  }
  searchIn.addEventListener('input', () => update(true))
  searchIn.addEventListener('keydown', e => {
    if (e.isComposing) return
    if (e.key === 'Enter') { e.preventDefault(); if (e.shiftKey) jump(-1); else jump(1) }
    else if (e.key === 'Escape') { e.preventDefault(); close(); const h = getHandle(); if (h) h.focus() }
  })
  replaceIn.addEventListener('keydown', e => {
    if (e.isComposing) return
    if (e.key === 'Enter') { e.preventDefault(); doReplace() }
    else if (e.key === 'Escape') { e.preventDefault(); close(); const h = getHandle(); if (h) h.focus() }
  })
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
  wrapEl._wdFind = { open, close }
  return { open, close }
}

function openCurrentEditorFindBar() {
  // 优先打开当前可见编辑器里的查找条；没有则回退到任意一个已挂载的。
  const all = Array.from(document.querySelectorAll('*'))
  const host = all.find(w => w._wdFind && w.offsetParent !== null) || all.find(w => w._wdFind)
  if (host && host._wdFind) { host._wdFind.open(); return true }
  return false
}

