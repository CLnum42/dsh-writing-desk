/* ───────────────────────── 章节富文本：图题 / 公式 / 图片 / 表格插入 + 工具条 + 查找替换 ───────────────────────── */

// 从 19u-rich-chapter.js 拆出的插入与工具条逻辑；与 19u / 19ua 共处同一个闭包。

function insertRichMathAtTarget(handle, display) {
  if (!handle || !handle.view) return
  const sel = handle.view.state.selection
  const selected = sel && !sel.empty ? handle.view.state.doc.textBetween(sel.from, sel.to, ' ') : ''
  promptDialog({
    title: display ? tr('rich.insertBlockFormula') : tr('rich.insertInlineFormula'),
    label: tr('editor.latexFormulaLabel'),
    placeholder: display ? '\\sum_{i=1}^{n} a_i' : 'x^2 + y^2',
    defaultValue: selected.trim(),
    multiline: true,
    confirmText: display ? tr('rich.insertBlockFormula') : tr('rich.insertFormula'),
  }).then(tex => {
    if (tex === null || tex === undefined) return
    const source = String(tex).trim()
    if (!source) { toast(tr('editor.formulaCannotBeEmpty'), 'warn'); return }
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
    if (!file || !file.type.startsWith('image/')) { if (file) toast(tr('rich.chooseImageFile'), 'warn'); return }
    if (file.size > 25 * 1024 * 1024) { toast(tr('editor.imagesMustBeMBSmaller'), 'warn'); return }
    try {
      toast(tr('rich.insertingImage'))
      const r = await uploadFileRaw(file, file.name, undefined, pid)
      const rec = r && r.file
      if (!rec) throw new Error(tr('editor.uploadFailed'))
      if (!S.data.project || S.data.project.id !== pid) return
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
      if (S.data.project && S.data.project.id === pid) toast(tr('rich.failedInsertImage') + (e && e.message ? e.message : tr('settings.unknownError')), 'err')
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
  if (!handle || !handle.view || !chapter) { toast(tr('rich.placeCursorSectionBodyBefore'), 'warn'); return }
  const ids = Array.isArray(chapter.noteIds) ? chapter.noteIds : []
  const notes = ids.map(id => (S.data.notes || []).find(n => n && n.id === id)).filter(n => n && isZoteroSourcedNote(n))
  const body = h('div', { class: 'wd-zshot-pick' })
  showModal({
    title: tr('rich.insertZoteroScreenshot'),
    width: 720,
    content: body,
    footer: [
      h('span', { class: 'wd-form-hint' }, tr('rich.savedProjectFileLibraryOnly')),
      h('span', { class: 'grow' }),
      h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, tr('modal.gotIt')),
    ],
  })
  if (!notes.length) {
    body.appendChild(h('div', { class: 'wd-empty' }, tr('rich.noZoteroNotesLinkedThis')))
    return
  }
  body.appendChild(h('div', { class: 'wd-form-hint' }, tr('rich.loadingZoteroScreenshotsThisSection')))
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
      body.appendChild(h('div', { class: 'wd-empty' }, tr('rich.noUsableScreenshotsThisSection')))
      return
    }
    body.appendChild(h('div', { class: 'wd-form-hint' }, tr('editor.zshotPickHint', { n: total })))
    const grid = h('div', { class: 'wd-zshot-grid' })
    for (const g of groups) {
      for (const im of g.images) {
        const noteTitle = g.note.title || tr('outline.untitledNote')
        const cap = `p.${im.page || '?'} · ${noteTitle}`
        const tile = h('button', {
          class: 'wd-zshot-tile', type: 'button', title: (tr('rich.insertCurrentCursor') + (cap)),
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
    title: tr('editor.insertLink'),
    label: tr('editor.linkURLStartsHttpsHttp'),
    placeholder: 'https://',
    defaultValue: 'https://',
    multiline: false,
    confirmText: tr('editor.applyLink'),
  }).then(href => {
    if (href === null || href === undefined) return
    const trimmed = String(href).trim()
    if (!/^(https?:\/\/|mailto:)/i.test(trimmed)) { toast(tr('editor.onlyHttpsHttpMailtoLinks'), 'err'); return }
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
  const menu = h('div', { class: 'wd-rich-tool-menu', role: 'menu', 'aria-label': opts.label || tr('rich.editToolsMenu') })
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
    { label: tr('rich.addEditTableNote'), action: runNote, desc: tr('rich.addNoteCaptionBelowTable') },
    { separator: true },
    // 下方插行 / 右侧插列 / 删除行列 已常驻工具条（＋行 ＋列 删行 删列），这里只留工具条放不下的方向
    { label: tr('rich.insertRowAbove'), action: runCmd('table_add_row_before') },
    { label: tr('rich.insertColumnLeft'), action: runCmd('table_add_col_before') },
    { separator: true },
    { label: tr('rich.moveRowUp'), action: runCmd('table_row_up') },
    { label: tr('rich.moveRowDown'), action: runCmd('table_row_down') },
    { label: tr('rich.moveColumnLeft'), action: runCmd('table_col_left') },
    { label: tr('rich.moveColumnRight'), action: runCmd('table_col_right') },
    { separator: true },
    { label: tr('rich.mergeCells'), action: runCmd('table_merge') },
    { label: tr('rich.splitCell'), action: runCmd('table_split') },
    { label: tr('rich.toggleHeaderRow'), action: runCmd('table_header_row'), title: tr('rich.firstRowAsHeaderBold') },
    { label: tr('rich.toggleHeaderColumn'), action: runCmd('table_header_col') },
    { separator: true },
    { label: tr('rich.alignCellLeft'), action: runCmd('table_align_left') },
    { label: tr('rich.centerCell'), action: runCmd('table_align_center') },
    { label: tr('rich.alignCellRight'), action: runCmd('table_align_right') },
    { label: tr('rich.clearAlignment'), action: runCmd('table_align_clear') },
    { separator: true },
    { label: tr('rich.cellFillLightGray'), action: runCmd('table_bg_gray') },
    { label: tr('rich.cellFillLightBlue'), action: runCmd('table_bg_blue') },
    { label: tr('rich.cellFillLightYellow'), action: runCmd('table_bg_yellow') },
    { label: tr('rich.cellFillLightGreen'), action: runCmd('table_bg_green') },
    { label: tr('rich.clearCellFill'), action: runCmd('table_bg_clear') },
    { separator: true },
    { label: tr('rich.deleteTable'), danger: true, action: runCmd('table_del') },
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
function openChapterHistoryModal(chapterId) {
  return openRevisionHistoryModal({
    id: chapterId,
    title: tr('rich.sectionRevisionHistory'),
    subtitle: tr('rich.previousVersionIsSavedAutomatically'),
    emptyHint: tr('lib.detail.noRevisionsYetCopyIs'),
    emptyText: tr('rich.emptySection'),
    loadFailText: tr('rich.failedLoadSectionRevisionHistory'),
    confirmTitle: tr('rich.restoreSectionThisVersion'),
    confirmMessage: entry => tr('editor.restoreHistoryConfirm', { time: fmtTime(entry.savedAt) }),
    beforeOpen: () => flushSave(),
    beforeRestore: () => flushSave(),
    fetchList: fetchChapterHistoryListRequest,
    fetchEntry: fetchChapterHistoryEntryRequest,
    restore: restoreChapterHistoryRequest,
    entryTitle: entry => entry.title || tr('lib.material.untitledSection'),
    detailTitle: (data, entry) => entry.title || tr('lib.material.untitledSection'),
    listMeta: entry => (entry.wordCount != null ? writingCountText('metaSuffix', { n: entry.wordCount }) : ''),
    detailMeta: (data, entry) => {
      const cc = Array.isArray(data.comments) ? data.comments.length : 0
      return (entry.wordCount != null ? writingCountText('metaSuffix', { n: entry.wordCount }) : '') + (cc ? tr('editor.metaCommentsSuffix', { n: cc }) : '')
    },
    detailBody: data => data.draft != null && data.draft !== '' ? data.draft : (() => { try { return data.doc ? richDocToMarkdown(data.doc) : '' } catch { return '' } })(),
    onRestored: (r, entry, pid) => {
      if (r && S.data.project && S.data.project.id === pid) {
        const hit = findChapter(S.data.outline || [], chapterId)
        if (hit && hit.node) {
          hit.node.draft = r.draft != null ? r.draft : ''
          hit.node.comments = Array.isArray(r.comments) ? r.comments : []
          delete hit.node.doc
        }
        markOutlineSynced()
        // 只局部重绘时中心区会复用仍在编辑的 ProseMirror 实例（refreshRegion 的保留逻辑），
        // 先释放本章 handle，重绘后才会按恢复后的内容重新挂载。
        try {
          const liveEntry = S.transient.richChapterEditors && S.transient.richChapterEditors.get
            ? S.transient.richChapterEditors.get(chapterId) : null
          if (liveEntry && liveEntry.handle) releaseRichEditorHandle(liveEntry.handle)
        } catch { /* ignore */ }
        refreshChapterView()
      }
    },
  })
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
  const saveTitle = tr('rich.saveAllChangesNowS')
  const archived = projectIsArchived()
  const saveBtn = makeBtn('save', archived ? tr('rich.projectIsArchivedReadOnly4') : saveTitle, 'save')
  if (archived) saveBtn.disabled = true
  const undoBtn = makeBtn('undo', tr('rich.undoTypingZ'), 'undo')
  const redoBtn = makeBtn('redo', tr('rich.redoTypingZ'), 'redo')
  // 「本章修订历史」低频，移入工具条的 ⋯ 菜单（见 buildRichCommandToolbar / buildRichPlanToolbar），顶行只留保存 / 撤销 / 重做
  const bar = h('div', { class: 'wd-history-bar', role: 'group', 'aria-label': tr('rich.saveUndoRedo') },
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
      saveBtn.disabled = !hasProject || saving || archived
      undoBtn.disabled = !handle || !canUndo
      redoBtn.disabled = !handle || !canRedo
      // 只读且干净时保存图标安静待命；有未保存修改（保存中 / 待保存）才高亮到强调色
      const pending = saving || !!(typeof saveDirty !== 'undefined' && saveDirty) || (S.transient && S.transient.saveState === 'saving')
      saveBtn.classList.toggle('is-dirty', !archived && !saveBtn.classList.contains('is-saved') && !!pending)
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
    if (saving || archived) return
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
      setSaveLabel(tr('settings.saved'))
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
