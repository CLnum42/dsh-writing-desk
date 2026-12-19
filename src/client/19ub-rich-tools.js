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

function insertRichLinkAtTarget(handle) {
  if (!handle) return
  promptDialog({
    title: '插入链接',
    label: '链接地址（以 https://、http:// 或 mailto: 开头）',
    placeholder: 'https://',
    defaultValue: 'https://',
    multiline: false,
    confirmText: '应用链接',
  }).then(href => {
    if (href === null || href === undefined) return
    const trimmed = String(href).trim()
    if (!/^(https?:\/\/|mailto:)/i.test(trimmed)) { toast('只支持 https://、http:// 或 mailto: 链接', 'err'); return }
    if (execRichEditorCommand(handle, 'link', trimmed)) scheduleSave()
    try { handle.focus() } catch { /* ignore */ }
  }).catch(() => {})
}

let richToolbarMenuCleanup = null
function closeRichToolbarMenus() {
  if (typeof richToolbarMenuCleanup === 'function') {
    try { richToolbarMenuCleanup() } catch { /* ignore */ }
    richToolbarMenuCleanup = null
  }
  try { document.querySelectorAll('.wd-rich-tool-menu, .wd-table-menu').forEach(el => el.remove()) } catch { /* ignore */ }
  try { document.querySelectorAll('.wd-rich-tool[aria-expanded="true"]').forEach(el => el.setAttribute('aria-expanded', 'false')) } catch { /* ignore */ }
}
function closeTableMenu() { closeRichToolbarMenus() }

/** 锚定式下拉菜单：带键盘导航、Esc 关闭和点击外部收起，选择后恢复编辑器焦点。 */
function openRichToolbarMenu(anchorEl, items, opts = {}) {
  closeRichToolbarMenus()
  const menu = h('div', { class: 'wd-rich-tool-menu', role: 'menu', 'aria-label': opts.label || '编辑工具菜单' })
  let closed = false
  let onOutside = null
  let onKey = null
  const close = (focusBack = false) => {
    if (closed) return
    closed = true
    try { menu.remove() } catch { /* ignore */ }
    if (onOutside) document.removeEventListener('mousedown', onOutside, true)
    if (onKey) document.removeEventListener('keydown', onKey, true)
    if (anchorEl && anchorEl.setAttribute) anchorEl.setAttribute('aria-expanded', 'false')
    if (richToolbarMenuCleanup === close) richToolbarMenuCleanup = null
    if (focusBack && typeof opts.restoreFocus === 'function') { try { opts.restoreFocus() } catch { /* ignore */ } }
  }
  richToolbarMenuCleanup = close
  const focusable = []
  for (const item of items || []) {
    if (!item) continue
    if (item.separator) { menu.appendChild(h('div', { class: 'wd-rich-tool-menu-sep' })); continue }
    if (item.heading) { menu.appendChild(h('div', { class: 'wd-rich-tool-menu-heading' }, item.heading)); continue }
    const btn = h('button', {
      type: 'button', role: 'menuitem', class: 'wd-rich-tool-menu-item' + (item.danger ? ' is-danger' : ''),
      ...(item.disabled ? { disabled: true } : {}),
      onMousedown: e => e.preventDefault(),
      onClick: () => {
        if (btn.disabled) return
        close(false)
        try { if (typeof item.action === 'function') item.action() } catch { /* ignore */ }
      },
    },
      h('span', { class: 'wd-rich-tool-menu-label' }, item.label),
      item.desc ? h('span', { class: 'wd-rich-tool-menu-desc' }, item.desc) : null)
    btn.addEventListener('mousedown', e => e.preventDefault())
    menu.appendChild(btn)
    if (!item.disabled) focusable.push(btn)
  }
  document.body.appendChild(menu)
  const r = anchorEl && anchorEl.getBoundingClientRect ? anchorEl.getBoundingClientRect() : { top: 0, left: 0, bottom: 40, right: 220 }
  const w = menu.offsetWidth || opts.width || 190
  const hEst = menu.offsetHeight || Math.max(44, (items ? items.length : 1) * 36 + 16)
  const left = Math.round(Math.max(8, Math.min(r.left, (typeof window !== 'undefined' ? window.innerWidth : 1200) - w - 8)))
  let top = r.bottom + 6
  if (top + hEst > (typeof window !== 'undefined' ? window.innerHeight : 900) - 8) top = Math.max(8, r.top - hEst - 6)
  menu.style.left = left + 'px'
  menu.style.top = Math.round(top) + 'px'
  if (anchorEl && anchorEl.setAttribute) anchorEl.setAttribute('aria-expanded', 'true')
  onOutside = e => {
    const t = e && e.target
    if (menu.contains(t)) return
    if (anchorEl && anchorEl.contains && anchorEl.contains(t)) return
    close(false)
  }
  onKey = e => {
    if (!e) return
    if (e.key === 'Escape') { e.preventDefault(); close(true); return }
    if (e.key === 'Tab') { close(false); return }
    if (!focusable.length) return
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return
    e.preventDefault()
    let i = focusable.indexOf(document.activeElement)
    if (e.key === 'Home') i = 0
    else if (e.key === 'End') i = focusable.length - 1
    else if (e.key === 'ArrowDown') i = (i + 1) % focusable.length
    else i = (i - 1 + focusable.length) % focusable.length
    try { focusable[i].focus() } catch { /* ignore */ }
  }
  setTimeout(() => {
    if (closed) return
    document.addEventListener('mousedown', onOutside, true)
    document.addEventListener('keydown', onKey, true)
    if (opts.focusFirst !== false && focusable[0]) { try { focusable[0].focus() } catch { /* ignore */ } }
  }, 0)
}

function richTableOpItems(target, opts = {}) {
  const runCmd = cmd => () => {
    const live = target()
    if (!live || !live.handle) return
    if (execRichEditorCommand(live.handle, cmd)) {
      scheduleSave()
      try { live.handle.focus() } catch { /* ignore */ }
      paintUnifiedBodyRichToolbar()
    }
  }
  const items = []
  if (opts.includeCaption !== false) {
    items.push({ label: '在上方插入表题', desc: '自动编排表号，置于当前表格上方', action: () => {
      const live = target()
      if (live && live.handle) insertRichTableCaptionAtTarget(live.handle)
    } })
  }
  items.push(
    { label: '下方插入行', action: runCmd('table_add_row') },
    { label: '上方插入行', action: runCmd('table_add_row_before') },
    { label: '右侧插入列', action: runCmd('table_add_col') },
    { label: '左侧插入列', action: runCmd('table_add_col_before') },
    { label: '删除当前行', action: runCmd('table_del_row') },
    { label: '删除当前列', action: runCmd('table_del_col') },
    { separator: true },
    { label: '删除整个表格', danger: true, action: runCmd('table_del') },
  )
  return items
}

function insertRichTableBlockAtTarget(handle) {
  if (!handle || !handle.view) return
  if (!insertRichEditorTable(handle, 3, 3)) return
  scheduleSave()
  try { handle.focus() } catch { /* ignore */ }
  paintUnifiedBodyRichToolbar()
}

/** 表格主按钮：光标不在表格内时插入 3×3 表格；在表格内时弹出增删行列/删除表格菜单。 */
function handleRichTableButton(anchorEl, target) {
  const cur = target()
  if (!cur || !cur.handle || !cur.handle.view) return
  closeRichToolbarMenus()
  if (!richEditorInTable(cur.handle)) {
    insertRichTableBlockAtTarget(cur.handle)
    return
  }
  openRichToolbarMenu(anchorEl, richTableOpItems(target, { includeCaption: true }), {
    label: '表格操作',
    restoreFocus: () => { const live = target(); if (live && live.handle) live.handle.focus() },
  })
}

function richToolbarButton(label, title, onClick, cmd, extraClass) {
  const b = h('button', {
    type: 'button', class: 'wd-rich-tool' + (extraClass ? ' ' + extraClass : ''), title, 'aria-label': title,
    ...(cmd ? { 'data-rich-cmd': cmd } : {}),
    onMousedown: e => e.preventDefault(),
    onClick,
  }, label)
  // 明确阻止 mousedown 抢焦点：点工具条时编辑器保持选区与光标，输入法继续可用
  b.addEventListener('mousedown', e => e.preventDefault())
  return b
}

function buildRichSplitButton(opts) {
  const mainBtn = richToolbarButton(opts.label, opts.title, opts.onMain, opts.cmd, opts.mainClass)
  const caretBtn = h('button', {
    type: 'button', class: 'wd-rich-tool wd-rich-split-caret',
    title: opts.menuTitle || (opts.title + '（更多选项）'),
    'aria-label': opts.menuTitle || (opts.title + '（更多选项）'),
    'aria-haspopup': 'menu', 'aria-expanded': 'false',
    onMousedown: e => e.preventDefault(),
    onClick: () => opts.onMenu(caretBtn),
  }, '▾')
  caretBtn.addEventListener('mousedown', e => e.preventDefault())
  const wrap = h('div', { class: 'wd-rich-split' }, mainBtn, caretBtn)
  wrap._mainBtn = mainBtn
  wrap._caretBtn = caretBtn
  return wrap
}

/** 统一的格式/注释/文献工具条；target 是动态解析函数，返回当前激活编辑器 { handle, chapter } 或 null。 */
function buildRichCommandToolbar(target, paintRef, extraClass, ariaLabel) {
  const paint = () => {
    try {
      const cur = target()
      const active = cur && cur.handle ? richEditorActiveState(cur.handle) : {}
      const canUndo = cur && cur.handle && typeof richEditorCanUndo === 'function' ? richEditorCanUndo(cur.handle) : false
      const canRedo = cur && cur.handle && typeof richEditorCanRedo === 'function' ? richEditorCanRedo(cur.handle) : false
      const inTable = !!(cur && cur.handle && typeof richEditorInTable === 'function' && richEditorInTable(cur.handle))
      const map = { bold: 'strong', italic: 'em', h2: 'h2', h3: 'h3', quote: 'quote', bullet: 'bullet', ordered: 'ordered' }
      const disabled = !cur
      for (const btn of bar.querySelectorAll('.wd-rich-tool')) {
        const action = btn.getAttribute('data-rich-action')
        if (action === 'undo') { btn.disabled = disabled || !canUndo; continue }
        if (action === 'redo') { btn.disabled = disabled || !canRedo; continue }
        btn.disabled = disabled
        const k = btn.getAttribute('data-rich-cmd')
        if (k) {
          const on = !disabled && !!(active && map[k] && active[map[k]])
          btn.classList.toggle('on', on)
          btn.setAttribute('aria-pressed', on ? 'true' : 'false')
        }
      }
      if (tableSplit) {
        tableSplit.classList.toggle('on', inTable)
        if (tableSplit._mainBtn) {
          const tip = inTable ? '表格操作：当前光标在表格内，点击打开增删行列菜单' : '插入表格：在当前光标处插入 3×3 表格'
          tableSplit._mainBtn.title = tip
          tableSplit._mainBtn.setAttribute('aria-label', tip)
        }
      }
    } catch { /* ignore */ }
  }
  paintRef.paint = paint
  const withTarget = (fn, opts = {}) => () => {
    const cur = target()
    if (!cur || !cur.handle) return
    fn(cur)
    if (opts.focus !== false) { try { cur.handle.focus() } catch { /* ignore */ } }
    paint()
  }
  const cmd = name => withTarget(cur => execRichEditorCommand(cur.handle, name))
  const restoreFocus = () => { const cur = target(); if (cur && cur.handle) { try { cur.handle.focus() } catch { /* ignore */ } } }
  let refBtn = null
  let commentBtn = null

  // ① 文字格式
  const searchBtn = richToolbarButton(ic('search', 13), '查找 / 替换当前章节（⌘F）', () => { openCurrentEditorFindBar() }, null, 'wd-rich-icon')
  const clearBtn = richToolbarButton(ic('clearFormat', 13), '清除格式（清除所选文字的格式）', cmd('clear'), null, 'wd-rich-icon')
  clearBtn.setAttribute('data-rich-action', 'clear')
  const undoBtn = richToolbarButton('↶', '撤销（⌘Z）', cmd('undo'), null, 'wd-rich-icon')
  undoBtn.setAttribute('data-rich-action', 'undo')
  const redoBtn = richToolbarButton('↷', '重做（⇧⌘Z）', cmd('redo'), null, 'wd-rich-icon')
  redoBtn.setAttribute('data-rich-action', 'redo')

  // ② 学术插入
  commentBtn = richToolbarButton('注释', '在选区末尾插入注释标记，并打开注释卡片编辑内容（可引用文献）', withTarget(cur => {
    createRichChapterComment(cur.handle, cur.chapter, commentBtn)
    try { commentBtn.blur() } catch { /* ignore */ }
  }), null, 'wd-rich-primary')
  refBtn = richToolbarButton('引用', '插入文献引用或文内交叉引用（见 第 N 节）', withTarget(cur => {
    openRichReferencePicker(refBtn, cur.handle, cur.chapter)
    refBtn.blur()
  }), null, 'wd-rich-primary')

  const mathSplit = buildRichSplitButton({
    label: '∑',
    title: '插入行内公式：在光标处插入行内公式（双击公式可修改；右侧箭头可选独立公式）',
    menuTitle: '公式：行内公式 / 独立公式',
    onMain: withTarget(cur => insertRichMathAtTarget(cur.handle, false)),
    onMenu: anchor => openRichToolbarMenu(anchor, [
      { label: '行内公式', desc: '插在光标所在句子里', action: withTarget(cur => insertRichMathAtTarget(cur.handle, false)) },
      { label: '独立公式', desc: '在当前段落后单独成块', action: withTarget(cur => insertRichMathAtTarget(cur.handle, true)) },
    ], { label: '公式插入', restoreFocus }),
  })
  const figureSplit = buildRichSplitButton({
    label: '图',
    title: '插入图片：上传本地图片并自动带图题槽位',
    menuTitle: '图片与图题',
    onMain: withTarget(cur => insertRichImageFigure(cur.handle)),
    onMenu: anchor => openRichToolbarMenu(anchor, [
      { label: '插入图片', desc: '本地图片，自动带图题槽位', action: withTarget(cur => insertRichImageFigure(cur.handle)) },
      { label: '仅插入图题占位', desc: '先放题注槽位，稍后再补图', action: () => {
        const cur = target()
        if (cur && cur.handle) insertRichFigureAtTarget(cur.handle)
      } },
    ], { label: '图片与图题', restoreFocus }),
  })
  const tableSplit = buildRichSplitButton({
    label: '表',
    title: '插入表格：在当前光标处插入 3×3 表格',
    menuTitle: '表格：插入表格 / 表题 / 表格操作',
    onMain: () => {
      const cur = target()
      if (!cur) return
      handleRichTableButton(tableSplit._mainBtn, target)
    },
    onMenu: anchor => {
      const cur = target()
      const inTable = !!(cur && cur.handle && richEditorInTable(cur.handle))
      const items = [
        { label: '插入表格', desc: '3×3 空表格，自动带表题槽位', action: () => {
          const live = target()
          if (live && live.handle) insertRichTableBlockAtTarget(live.handle)
        } },
        { label: '插入表题', desc: '自动编排表号', action: () => {
          const live = target()
          if (live && live.handle) insertRichTableCaptionAtTarget(live.handle)
        } },
      ]
      if (inTable) {
        items.push({ separator: true }, { heading: '当前表格' }, ...richTableOpItems(target, { includeCaption: false }))
      }
      openRichToolbarMenu(anchor, items, { label: '表格', restoreFocus })
    },
  })
  tableSplit.setAttribute('data-rich-context', 'table')

  const moreBtn = richToolbarButton(ic('more', 14), '更多编辑操作', () => {
    openRichToolbarMenu(moreBtn, [
      { label: '链接…', desc: '给选中文字添加或修改超链接', action: () => {
        const cur = target()
        if (cur && cur.handle) insertRichLinkAtTarget(cur.handle)
      } },
    ], { label: '更多编辑操作', restoreFocus })
  }, null, 'wd-rich-icon')

  const styleGroup = h('div', { class: 'wd-rich-group wd-rich-group-format', role: 'group', 'aria-label': '文字格式' },
    richToolbarButton('B', '加粗（⌘B）', cmd('bold'), 'bold'),
    richToolbarButton('I', '斜体（⌘I）', cmd('italic'), 'italic'),
    richToolbarButton('H2', '二级标题', cmd('h2'), 'h2'),
    richToolbarButton('H3', '三级标题', cmd('h3'), 'h3'),
    richToolbarButton('❝', '引用块（blockquote）', cmd('quote'), 'quote'),
    richToolbarButton('•', '无序列表', cmd('bullet'), 'bullet'),
    richToolbarButton('1.', '有序列表', cmd('ordered'), 'ordered'),
  )
  const insertGroup = h('div', { class: 'wd-rich-group wd-rich-group-insert', role: 'group', 'aria-label': '学术插入' },
    commentBtn, refBtn, mathSplit, figureSplit, tableSplit)
  const toolsGroup = h('div', { class: 'wd-rich-group wd-rich-group-tools', role: 'group', 'aria-label': '编辑工具' },
    searchBtn, clearBtn, undoBtn, redoBtn, moreBtn)
  const bar = h('div', { class: 'wd-rich-toolbar wd-rich-cmd-toolbar' + (extraClass ? ' ' + extraClass : ''), role: 'toolbar', 'aria-label': ariaLabel || '章节格式工具' },
    styleGroup,
    h('span', { class: 'wd-rich-sep' }),
    insertGroup,
    h('span', { class: 'wd-rich-sep' }),
    toolsGroup,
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
  const idleHint = h('span', { class: 'wd-body-bar-idle' }, '点正文启用')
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

