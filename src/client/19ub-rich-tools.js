/* ───────────────────────── 章节富文本：图题 / 公式 / 图片 / 表格插入 + 工具条 + 查找替换 ───────────────────────── */

// 从 19u-rich-chapter.js 拆出的插入与工具条逻辑；与 19u / 19ua 共处同一个闭包。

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
    ensureKatexCssIfMath(handle.view && handle.view.dom)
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
      toast('正在插入图片…')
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

/**
 * 批次 11：编辑器「插入 → Zotero 截图…」——列出本章挂着的 Zotero 笔记里的截图，
 * 点选一张时才把它固化到项目文件库并插入当前光标处（平时笔记里的截图仍走实时路由，不占项目文件）。
 */
function openZoteroShotPicker(target) {
  const cur = typeof target === 'function' ? target() : null
  const handle = cur && cur.handle
  const chapter = cur && cur.chapter
  if (!handle || !handle.view || !chapter) { toast('请先把光标放在章节正文里再插入', 'warn'); return }
  const ids = Array.isArray(chapter.noteIds) ? chapter.noteIds : []
  const notes = ids.map(id => (S.data.notes || []).find(n => n && n.id === id)).filter(n => n && isZoteroSourcedNote(n))
  const body = h('div', { class: 'wd-zshot-pick' })
  showModal({
    title: '插入 Zotero 截图',
    width: 720,
    content: body,
    footer: [
      h('span', { class: 'wd-form-hint' }, '点选一张时才固化到项目文件库（并进「资料」里可复用）'),
      h('span', { class: 'grow' }),
      h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, '关闭'),
    ],
  })
  if (!notes.length) {
    body.appendChild(h('div', { class: 'wd-empty' }, '本章还没有挂 Zotero 笔记。先把带截图的笔记挂到本章，或在笔记详情的大图弹窗里点「插入到正文」。'))
    return
  }
  body.appendChild(h('div', { class: 'wd-form-hint' }, '正在读取本章笔记里的 Zotero 截图…'))
  const pid = S.data.project && S.data.project.id
  Promise.all(notes.map(n => fetchNoteZoteroMedia(n.id, n.updatedAt).then(d => ({
    note: n,
    images: (d && Array.isArray(d.images) ? d.images : []).filter(im => im && im.exists),
  })).catch(() => ({ note: n, images: [] })))).then(groups => {
    if (!S.data.project || S.data.project.id !== pid) return
    if (body.isConnected === false) return
    body.innerHTML = ''
    const total = groups.reduce((sum, g) => sum + g.images.length, 0)
    if (!total) {
      body.appendChild(h('div', { class: 'wd-empty' }, '本章的 Zotero 笔记里没找到可用的截图（可能本机 Zotero 数据目录里没有原图，或 Zotero 当前离线）。'))
      return
    }
    body.appendChild(h('div', { class: 'wd-form-hint' }, `本章笔记里有 ${total} 张 Zotero 截图，点一张插入当前光标处：`))
    const grid = h('div', { class: 'wd-zshot-grid' })
    for (const g of groups) {
      for (const im of g.images) {
        const noteTitle = g.note.title || '未命名笔记'
        const cap = `p.${im.page || '?'} · ${noteTitle}`
        const tile = h('button', {
          class: 'wd-zshot-tile', type: 'button', title: '插入当前光标处：' + cap,
          onClick: async () => {
            if (tile.disabled) return
            tile.disabled = true
            tile.classList.add('is-busy')
            if (!S.data.project || S.data.project.id !== pid) return
            const ok = await insertZoteroShotAtHandle(handle, im, g.note)
            if (ok) { try { closeModal() } catch { /* ignore */ } }
            else { tile.disabled = false; tile.classList.remove('is-busy') }
          },
        },
          h('span', { class: 'wd-zshot-thumb' }, h('img', { src: zoteroShotUrl(im), alt: cap, loading: 'lazy', draggable: 'false' })),
          h('span', { class: 'wd-zshot-meta' },
            im.page ? h('span', { class: 'wd-zshot-page' }, 'p.' + im.page) : null,
            h('span', { class: 'wd-zshot-note' }, noteTitle),
          ),
        )
        grid.appendChild(tile)
      }
    }
    body.appendChild(grid)
  })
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

function closeRichToolbarMenus() {
  if (S.transient.richToolbarMenuCleanup) {
    try { S.transient.richToolbarMenuCleanup() } catch { /* ignore */ }
    S.transient.richToolbarMenuCleanup = null
  }
  S.transient.richToolbarMenuAnchor = null
  try { document.querySelectorAll('.wd-rich-tool-menu, .wd-table-menu').forEach(el => el.remove()) } catch { /* ignore */ }
  try { document.querySelectorAll('.wd-rich-tool[aria-expanded="true"]').forEach(el => el.setAttribute('aria-expanded', 'false')) } catch { /* ignore */ }
}
function closeTableMenu() { closeRichToolbarMenus() }

/** 锚定式下拉菜单：带键盘导航、Esc 关闭和点击外部收起，再次点击同一锚点按钮切换关闭，选择后恢复编辑器焦点。 */
function openRichToolbarMenu(anchorEl, items, opts = {}) {
  // 同一个按钮再次点击：收起当前菜单，而不是先关闭再重新打开（插入 / 更多等菜单统一行为）
  if (S.transient.richToolbarMenuCleanup && S.transient.richToolbarMenuAnchor === anchorEl) {
    closeRichToolbarMenus()
    return
  }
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
    if (S.transient.richToolbarMenuCleanup === close) S.transient.richToolbarMenuCleanup = null
    if (S.transient.richToolbarMenuAnchor === anchorEl) S.transient.richToolbarMenuAnchor = null
    if (focusBack && typeof opts.restoreFocus === 'function') { try { opts.restoreFocus() } catch { /* ignore */ } }
  }
  S.transient.richToolbarMenuCleanup = close
  S.transient.richToolbarMenuAnchor = anchorEl || null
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

function richTableOpItems(target) {
  const runCmd = cmd => () => {
    const live = target()
    if (!live || !live.handle) return
    if (execRichEditorCommand(live.handle, cmd)) {
      scheduleSave()
      try { live.handle.focus() } catch { /* ignore */ }
      paintUnifiedBodyRichToolbar()
    }
  }
  const runNote = () => {
    const live = target()
    if (!live || !live.handle) return
    if (insertRichEditorTableNote(live.handle)) {
      scheduleSave()
      paintUnifiedBodyRichToolbar()
    }
  }
  return [
    { label: '添加 / 编辑表注', action: runNote, desc: '在表格下方添加「注：」说明（数据来源、显著性等）' },
    { separator: true },
    // 下方插行 / 右侧插列 / 删除行列 已常驻工具条（＋行 ＋列 删行 删列），这里只留工具条放不下的方向
    { label: '上方插入行', action: runCmd('table_add_row_before') },
    { label: '左侧插入列', action: runCmd('table_add_col_before') },
    { separator: true },
    { label: '上移本行', action: runCmd('table_row_up') },
    { label: '下移本行', action: runCmd('table_row_down') },
    { label: '左移本列', action: runCmd('table_col_left') },
    { label: '右移本列', action: runCmd('table_col_right') },
    { separator: true },
    { label: '合并单元格', action: runCmd('table_merge') },
    { label: '拆分单元格', action: runCmd('table_split') },
    { label: '切换表头行', action: runCmd('table_header_row'), title: '首行作为表头（加粗并参与跨页重复）；拖动选中多格后点合并可合并单元格' },
    { label: '切换表头列', action: runCmd('table_header_col') },
    { separator: true },
    { label: '单元格左对齐', action: runCmd('table_align_left') },
    { label: '单元格居中', action: runCmd('table_align_center') },
    { label: '单元格右对齐', action: runCmd('table_align_right') },
    { label: '清除对齐', action: runCmd('table_align_clear') },
    { separator: true },
    { label: '单元格底色：浅灰', action: runCmd('table_bg_gray') },
    { label: '单元格底色：浅蓝', action: runCmd('table_bg_blue') },
    { label: '单元格底色：浅黄', action: runCmd('table_bg_yellow') },
    { label: '单元格底色：浅绿', action: runCmd('table_bg_green') },
    { label: '清除单元格底色', action: runCmd('table_bg_clear') },
    { separator: true },
    { label: '删除整个表格', danger: true, action: runCmd('table_del') },
  ]
}

function insertRichTableBlockAtTarget(handle) {
  if (!handle || !handle.view) return
  if (!insertRichEditorTable(handle, 3, 3)) return
  scheduleSave()
  try { handle.focus() } catch { /* ignore */ }
  paintUnifiedBodyRichToolbar()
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

/* ── P2：章节本地自动修订历史（节流 + 去重，恢复前自动留档） ── */
function chapterHistoryReasonLabel(reason) {
  return ({ 'before-edit': '修改前', 'before-restore': '恢复前留档', auto: '自动保存' })[reason] || reason || '自动'
}

async function openChapterHistoryModal(chapterId) {
  const pid = S.data.project && S.data.project.id
  if (!pid || !chapterId) return
  try { await flushSave() } catch { /* ignore */ }
  let entries = []
  try {
    const r = await fetchChapterHistoryListRequest(pid, chapterId)
    entries = (r && r.entries) || []
  } catch (e) {
    toast(e.message || '读取章节修订历史失败', 'err')
    return
  }
  const listEl = h('div', { class: 'wd-hist-list' })
  const detailEl = h('div', { class: 'wd-hist-detail' }, h('div', { class: 'wd-form-hint' }, entries.length ? '在左侧选择一条修订查看内容。' : '还没有本地修订历史：章节在下一次修改前会自动留一份旧版本。'))
  let activeId = ''
  const restoreEntry = async entry => {
    const ok = await confirmDialog({
      title: '恢复章节到这个版本',
      message: `将把本章恢复到 ${fmtTime(entry.savedAt)} 的内容。\n恢复前会自动把当前章节再留一份修订；如果当前有未保存的输入，会先落盘。`,
      confirmText: '恢复到这个版本',
    })
    if (!ok) return
    try {
      await flushSave()
      const r = await restoreChapterHistoryRequest(pid, chapterId, entry.entryId)
      if (r && S.data.project && S.data.project.id === pid) {
        const hit = findChapter(S.data.outline || [], chapterId)
        if (hit && hit.node) {
          hit.node.draft = r.draft != null ? r.draft : ''
          hit.node.comments = Array.isArray(r.comments) ? r.comments : []
          delete hit.node.doc
        }
        markOutlineSynced()
        refreshChapterView()
      }
      toast(r && r.previousSaved ? '已恢复到该版本；恢复前的内容已自动留档' : '当前内容与该版本一致')
      try { closeModal(true) } catch { /* ignore */ }
    } catch (e) {
      toast(e.message || '恢复失败', 'err')
    }
  }
  const selectEntry = async entry => {
    activeId = entry.entryId
    for (const ch of Array.from(listEl.children || [])) ch.classList.toggle('is-active', ch.dataset && ch.dataset.entryId === activeId)
    detailEl.innerHTML = ''
    detailEl.appendChild(h('div', { class: 'wd-form-hint' }, '读取中…'))
    try {
      const r = await fetchChapterHistoryEntryRequest(pid, chapterId, entry.entryId)
      const data = (r && r.entry && r.entry.data) || {}
      if (activeId !== entry.entryId) return
      detailEl.innerHTML = ''
      const bodyText = data.draft != null && data.draft !== '' ? data.draft : (() => { try { return data.doc ? richDocToMarkdown(data.doc) : '' } catch { return '' } })()
      const cc = Array.isArray(data.comments) ? data.comments.length : 0
      detailEl.appendChild(h('div', { class: 'wd-hist-detail-head' },
        h('div', null,
          h('div', { class: 'wd-hist-detail-title' }, entry.title || '未命名章节'),
          h('div', { class: 'wd-hist-detail-meta' }, `${fmtTime(entry.savedAt)} · ${chapterHistoryReasonLabel(entry.reason)}` + (entry.wordCount != null ? ` · ${entry.wordCount} 字` : '') + (cc ? ` · ${cc} 条批注` : '')),
        ),
        h('button', { class: 'wd-btn wd-btn-primary wd-btn-sm wd-hist-restore-btn', type: 'button', onClick: () => restoreEntry(entry) }, '恢复到这个版本'),
      ))
      detailEl.appendChild(h('pre', { class: 'wd-hist-pre' }, bodyText || '（空章节）'))
    } catch (e) {
      detailEl.innerHTML = ''
      detailEl.appendChild(h('div', { class: 'wd-err-text' }, e.message || '读取失败'))
    }
  }
  if (entries.length) {
    for (const entry of entries) {
      listEl.appendChild(h('button', {
        class: 'wd-hist-item', type: 'button', dataset: { entryId: entry.entryId },
        title: entry.preview || '',
        onClick: () => selectEntry(entry),
      },
        h('div', { class: 'wd-hist-item-t' }, entry.title || '未命名章节'),
        h('div', { class: 'wd-hist-item-m' }, `${fmtTime(entry.savedAt)} · ${chapterHistoryReasonLabel(entry.reason)}` + (entry.wordCount != null ? ` · ${entry.wordCount} 字` : '')),
        h('div', { class: 'wd-hist-item-p' }, entry.preview || '（空）'),
      ))
    }
  }
  showModal({
    title: '章节修订历史',
    width: 760,
    content: h('div', { class: 'wd-hist-wrap' },
      h('div', { class: 'wd-data-sub' }, '每次修改前自动留一份旧版本（同一章节 5 分钟内只留一次首版，内容相同不重复存）；每章节最多 30 份、30 天，压缩存储。'),
      entries.length ? h('div', { class: 'wd-hist-cols' }, listEl, detailEl) : detailEl,
    ),
    footer: [h('button', { class: 'wd-btn', onClick: () => closeModal() }, '关闭')],
  })
  if (entries.length) selectEntry(entries[0])
}

/**
 * 文稿级操作：保存（纯图标）/ 撤销键入 / 重做键入。
 * 放在章节与全文顶部操作行，与 AI 辅助、版本提交同一行；
 * target 是动态解析函数，返回当前激活编辑器 { handle, mode, chapter } 或 null。
 */
function buildRichHistoryBar(target) {
  const makeBtn = (iconName, title, action) => {
    const btn = h('button', {
      type: 'button', class: 'wd-iconbtn wd-history-btn',
      title, 'aria-label': title,
    }, ic(iconName, 14))
    btn.setAttribute('data-rich-action', action)
    btn.addEventListener('mousedown', e => e.preventDefault())
    return btn
  }
  const saveTitle = '立即保存全部修改（⌘S）'
  const saveBtn = makeBtn('save', saveTitle, 'save')
  const undoBtn = makeBtn('undo', '撤销键入（⌘Z）', 'undo')
  const redoBtn = makeBtn('redo', '重做键入（⇧⌘Z）', 'redo')
  // 「本章修订历史」低频，移入工具条的 ⋯ 菜单（见 buildRichCommandToolbar / buildRichPlanToolbar），顶行只留保存 / 撤销 / 重做
  const bar = h('div', { class: 'wd-history-bar', role: 'group', 'aria-label': '保存与撤销重做' },
    saveBtn, undoBtn, redoBtn)

  const setBtnIcon = (btn, name) => {
    for (const ch of Array.from(btn.children || [])) { try { btn.removeChild(ch) } catch { /* ignore */ } }
    btn.appendChild(ic(name, 14))
  }
  const setSaveLabel = text => {
    saveBtn.title = text
    saveBtn.setAttribute('aria-label', text)
  }
  let saving = false
  let savedTimer = null
  const clearSavedFlash = () => {
    if (savedTimer) { clearTimeout(savedTimer); savedTimer = null }
    saveBtn.classList.remove('is-saved')
    setBtnIcon(saveBtn, 'save')
    setSaveLabel(saveTitle)
  }
  const paint = () => {
    try {
      const cur = target()
      const handle = cur && cur.handle ? cur.handle : null
      const hasProject = !!(typeof S !== 'undefined' && S && S.data && S.data.project)
      const canUndo = !!(handle && richEditorCanUndo(handle))
      const canRedo = !!(handle && richEditorCanRedo(handle))
      saveBtn.disabled = !hasProject || saving
      undoBtn.disabled = !handle || !canUndo
      redoBtn.disabled = !handle || !canRedo
    } catch { /* ignore */ }
  }
  const runCmd = name => () => {
    const cur = target()
    if (!cur || !cur.handle) return
    clearSavedFlash()
    try { execRichEditorCommand(cur.handle, name) } catch { /* ignore */ }
    try { cur.handle.focus() } catch { /* ignore */ }
    paint()
    if ((cur.mode === 'body' || cur.mode === 'subtree')) {
      try { paintUnifiedBodyRichToolbar() } catch { /* ignore */ }
    }
  }
  undoBtn.addEventListener('click', runCmd('undo'))
  redoBtn.addEventListener('click', runCmd('redo'))
  saveBtn.addEventListener('click', () => {
    if (saving) return
    const hasProject = !!(typeof S !== 'undefined' && S && S.data && S.data.project)
    if (!hasProject) return
    clearSavedFlash()
    saving = true
    saveBtn.setAttribute('aria-busy', 'true')
    paint()
    let result = true
    try {
      result = manualSaveNow()
    } catch { result = false }
    const finish = ok => {
      saving = false
      saveBtn.setAttribute('aria-busy', 'false')
      paint()
      if (ok === false) return
      saveBtn.classList.add('is-saved')
      setBtnIcon(saveBtn, 'check')
      setSaveLabel('已保存')
      savedTimer = setTimeout(() => { clearSavedFlash(); paint() }, 1100)
    }
    if (result && typeof result.then === 'function') {
      result.then(finish, () => finish(false))
    } else {
      finish(result !== false)
    }
  })

  bar._paint = paint
  paint()
  return bar
}

/** 刷新所有可见的顶行历史按钮（章节页 / 全文页各一条）。 */
function paintRichHistoryBars() {
  if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return
  try {
    for (const el of Array.from(document.querySelectorAll('.wd-history-bar'))) {
      if (el && el.isConnected !== false && typeof el._paint === 'function') {
        try { el._paint() } catch { /* ignore */ }
      }
    }
  } catch { /* ignore */ }
}

/** 统一的格式/注释/文献工具条；target 是动态解析函数，返回当前激活编辑器 { handle, chapter } 或 null。
 *  opts.planMode：大纲规划稿模式——学术插入区换成「笔记」链接按钮、查找说明改为「在当前规划里」，其余结构与章节 / 全稿完全一致。 */
