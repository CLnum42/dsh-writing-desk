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

let richToolbarMenuCleanup = null
let richToolbarMenuAnchor = null
function closeRichToolbarMenus() {
  if (typeof richToolbarMenuCleanup === 'function') {
    try { richToolbarMenuCleanup() } catch { /* ignore */ }
    richToolbarMenuCleanup = null
  }
  richToolbarMenuAnchor = null
  try { document.querySelectorAll('.wd-rich-tool-menu, .wd-table-menu').forEach(el => el.remove()) } catch { /* ignore */ }
  try { document.querySelectorAll('.wd-rich-tool[aria-expanded="true"]').forEach(el => el.setAttribute('aria-expanded', 'false')) } catch { /* ignore */ }
}
function closeTableMenu() { closeRichToolbarMenus() }

/** 锚定式下拉菜单：带键盘导航、Esc 关闭和点击外部收起，再次点击同一锚点按钮切换关闭，选择后恢复编辑器焦点。 */
function openRichToolbarMenu(anchorEl, items, opts = {}) {
  // 同一个按钮再次点击：收起当前菜单，而不是先关闭再重新打开（插入 / 更多等菜单统一行为）
  if (richToolbarMenuCleanup && richToolbarMenuAnchor === anchorEl) {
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
    if (richToolbarMenuCleanup === close) richToolbarMenuCleanup = null
    if (richToolbarMenuAnchor === anchorEl) richToolbarMenuAnchor = null
    if (focusBack && typeof opts.restoreFocus === 'function') { try { opts.restoreFocus() } catch { /* ignore */ } }
  }
  richToolbarMenuCleanup = close
  richToolbarMenuAnchor = anchorEl || null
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
  try { if (typeof flushSave === 'function') await flushSave() } catch { /* ignore */ }
  let entries = []
  try {
    const r = await api(`/projects/${pid}/history/chapters/${chapterId}`)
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
      if (typeof flushSave === 'function') await flushSave()
      const r = await api(`/projects/${pid}/history/chapters/${chapterId}/restore`, { method: 'POST', body: { entryId: entry.entryId } })
      if (r && S.data.project && S.data.project.id === pid) {
        const hit = typeof findChapter === 'function' ? findChapter(S.data.outline || [], chapterId) : null
        if (hit && hit.node) {
          hit.node.draft = r.draft != null ? r.draft : ''
          hit.node.comments = Array.isArray(r.comments) ? r.comments : []
          delete hit.node.doc
        }
        if (typeof markOutlineSynced === 'function') markOutlineSynced()
        if (typeof refreshChapterView === 'function') refreshChapterView()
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
      const r = await api(`/projects/${pid}/history/chapters/${chapterId}/${entry.entryId}`)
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
      const canUndo = !!(handle && typeof richEditorCanUndo === 'function' && richEditorCanUndo(handle))
      const canRedo = !!(handle && typeof richEditorCanRedo === 'function' && richEditorCanRedo(handle))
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
    if ((cur.mode === 'body' || cur.mode === 'subtree') && typeof paintUnifiedBodyRichToolbar === 'function') {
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
      if (typeof manualSaveNow === 'function') result = manualSaveNow()
      else if (typeof saveOutlineNow === 'function') result = saveOutlineNow()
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
function buildRichCommandToolbar(target, paintRef, extraClass, ariaLabel, opts) {
  const o = opts || {}
  const planMode = !!o.planMode
  let insertBtn = null
  let refBtn = null
  let commentBtn = null
  let noteBtn = null
  let ctxBar = null
  const paint = () => {
    try {
      const cur = target()
      const active = cur && cur.handle ? richEditorActiveState(cur.handle) : {}
      const inTable = !!(cur && cur.handle && typeof richEditorInTable === 'function' && richEditorInTable(cur.handle))
      const map = { bold: 'strong', italic: 'em', h2: 'h2', h3: 'h3', quote: 'quote', bullet: 'bullet', ordered: 'ordered' }
      const disabled = !cur
      for (const btn of bar.querySelectorAll('.wd-rich-tool')) {
        btn.disabled = disabled
        const k = btn.getAttribute('data-rich-cmd')
        if (k) {
          const on = !disabled && !!(active && map[k] && active[map[k]])
          btn.classList.toggle('on', on)
          btn.setAttribute('aria-pressed', on ? 'true' : 'false')
        }
      }
      if (insertBtn) {
        insertBtn.classList.toggle('on', inTable)
        insertBtn.setAttribute('data-rich-context', inTable ? 'table' : 'insert')
        const tip = inTable
          ? '插入：表格、图片、公式（当前光标在表格内，下方出现表格工具条）'
          : '插入：表格、图片、公式'
        insertBtn.title = tip
        insertBtn.setAttribute('aria-label', tip)
      }
      if (ctxBar) {
        const info = cur && cur.handle && typeof richEditorTableInfo === 'function'
          ? richEditorTableInfo(cur.handle)
          : { inTable, canMerge: false, canSplit: false, cells: 0 }
        ctxBar.style.display = info.inTable ? '' : 'none'
        ctxBar.classList.toggle('is-open', !!info.inTable)
        const mBtn = ctxBar.querySelector('[data-table-ctx="merge"]')
        const sBtn = ctxBar.querySelector('[data-table-ctx="split"]')
        if (mBtn) mBtn.disabled = !info.canMerge
        if (sBtn) sBtn.disabled = !info.canSplit
      }
      // 顶行历史按钮与工具栏共享同一份编辑器状态
      paintRichHistoryBars()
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

  // 编辑工具：低频的查找 / 清除格式 / 链接 / 修订历史统一收进「⋯」，工具条不再排一串小图标
  const runFind = () => {
    const cur = target()
    if (!cur || !cur.handle) return
    openCurrentEditorFindBar(cur.handle, true)
    paint()
  }
  const runHistory = () => {
    const cur = target()
    const ch = cur && cur.chapter
    if (ch && ch.id) openChapterHistoryModal(ch.id)
    else toast('当前没有打开的章节', 'warn')
  }
  // 批次 12：工具条只占一行；放不下的按钮收进「⋯」菜单（排在最前，与原来的查找 / 链接 / 修订历史合并）
  let overflowed = []
  let overflowReady = false
  const moreTitleBase = '更多编辑操作（查找 / 清除格式 / 链接 / 修订历史）'
  const buildMoreItems = () => {
    const items = []
    if (overflowed.length) {
      items.push({ heading: '工具条放不下的按钮' })
      for (const b of overflowed) {
        const label = b.getAttribute('data-rich-overflow-label') || String(b.textContent || '').trim() || '按钮'
        const desc = b.getAttribute('data-rich-overflow-desc') || b.getAttribute('title') || ''
        items.push({ label, desc, disabled: !!b.disabled, action: () => { try { b.click() } catch { /* ignore */ } } })
      }
      items.push({ separator: true })
    }
    items.push(
      { label: '查找 / 替换…', desc: o.findDesc || '在当前章节里查找、替换（⌘F）', action: runFind },
      { label: '清除格式', desc: '清除所选文字的格式', action: cmd('clear') },
      { label: '链接…', desc: '给选中文字添加或修改超链接', action: () => {
        const cur = target()
        if (cur && cur.handle) insertRichLinkAtTarget(cur.handle)
      } },
      { separator: true },
      { label: '本章修订历史…', desc: '找回误改 / 误删前的内容', action: runHistory },
    )
    return items
  }
  const moreBtn = richToolbarButton(ic('more', 14), moreTitleBase, () => {
    openRichToolbarMenu(moreBtn, buildMoreItems(), { label: '更多编辑操作', restoreFocus })
  }, null, 'wd-rich-icon')
  moreBtn.setAttribute('data-rich-action', 'more')
  moreBtn.setAttribute('aria-haspopup', 'menu')
  moreBtn.setAttribute('aria-expanded', 'false')

  // 学术插入：注释 / 引用为主操作，表格、图片、公式统一收进「插入」图标菜单；大纲规划稿模式改为「笔记」链接按钮
  if (!planMode) {
    commentBtn = richToolbarButton('注释', '在选区末尾插入注释标记，并打开注释卡片编辑内容（可引用文献）', withTarget(cur => {
      createRichChapterComment(cur.handle, cur.chapter, commentBtn)
      try { commentBtn.blur() } catch { /* ignore */ }
    }), null, 'wd-rich-primary')
    refBtn = richToolbarButton('引用', '插入文献引用或文内交叉引用（见 第 N 节）', withTarget(cur => {
      openRichReferencePicker(refBtn, cur.handle, cur.chapter)
      refBtn.blur()
    }), null, 'wd-rich-primary')
    refBtn.setAttribute('aria-haspopup', 'listbox')
    refBtn.setAttribute('aria-expanded', 'false')
    insertBtn = richToolbarButton(ic('insert', 14), '插入：表格、图片、公式', () => {
      const cur = target()
      if (!cur || !cur.handle) return
      const inTable = typeof richEditorInTable === 'function' && richEditorInTable(cur.handle)
      const items = [
        { label: '表', desc: '插入 3×3 空表格，自动绑定表题', action: () => {
          const live = target()
          if (live && live.handle) insertRichTableBlockAtTarget(live.handle)
        } },
        { label: '图', desc: '上传本地图片，自动绑定图题', action: () => {
          const live = target()
          if (live && live.handle) insertRichImageFigure(live.handle)
        } },
        { heading: '公式' },
        { label: '行内公式', desc: '插在光标所在句子里', action: () => {
          const live = target()
          if (live && live.handle) insertRichMathAtTarget(live.handle, false)
        } },
        { label: '独立公式', desc: '在当前段落后单独成块', action: () => {
          const live = target()
          if (live && live.handle) insertRichMathAtTarget(live.handle, true)
        } },
        { label: 'Zotero', desc: '从本章笔记的 Zotero 截图里选一张插入（点选时才固化到项目文件库）', action: () => {
          const live = target()
          if (live && live.handle) openZoteroShotPicker(target)
        } },
      ]
      if (inTable) {
        items.push({ separator: true }, { heading: '当前表格' }, ...richTableOpItems(target))
      }
      openRichToolbarMenu(insertBtn, items, { label: '插入', restoreFocus })
    }, null, 'wd-rich-icon wd-rich-insert')
    insertBtn.setAttribute('aria-haspopup', 'menu')
    insertBtn.setAttribute('aria-expanded', 'false')
    insertBtn.setAttribute('data-rich-context', 'insert')
  } else {
    noteBtn = richToolbarButton(h('span', { class: 'wd-rich-note-label' }, ic('note', 12), '笔记'), '插入笔记链接（从项目笔记中勾选，插到当前光标处）', () => {
      const cur = target()
      if (!cur || !cur.handle) return
      openLinksModal('note', cur.nodeId, {
        planMode: true,
        onApplied: res => boardPlanApplyPickerResult(cur.nodeId, res),
      })
    }, null, 'wd-rich-primary wd-rich-note-btn')
    noteBtn.setAttribute('data-rich-action', 'note-link')
  }

  // 文字格式
  const styleGroup = h('div', { class: 'wd-rich-group wd-rich-group-format', role: 'group', 'aria-label': '文字格式' },
    richToolbarButton('B', '加粗（⌘B）', cmd('bold'), 'bold'),
    richToolbarButton('I', '斜体（⌘I）', cmd('italic'), 'italic'),
    richToolbarButton('H2', '二级标题', cmd('h2'), 'h2'),
    richToolbarButton('H3', '三级标题', cmd('h3'), 'h3'),
    richToolbarButton('❝', '引用块（blockquote）', cmd('quote'), 'quote'),
    richToolbarButton('•', '无序列表', cmd('bullet'), 'bullet'),
    richToolbarButton('1.', '有序列表', cmd('ordered'), 'ordered'),
  )
  const insertGroup = planMode
    ? h('div', { class: 'wd-rich-group wd-rich-group-insert', role: 'group', 'aria-label': '大纲插入' }, noteBtn)
    : h('div', { class: 'wd-rich-group wd-rich-group-insert', role: 'group', 'aria-label': '学术插入' }, commentBtn, refBtn, insertBtn)
  const toolsGroup = h('div', { class: 'wd-rich-group wd-rich-group-tools', role: 'group', 'aria-label': '编辑工具' },
    moreBtn)

  // #9 表格上下文工具条：光标进入表格才出现，把最常用的列 / 行 / 合并 / 拆分 / 表头 / 更多摆在手边
  const runTableCmd = cmdName => () => {
    const live = target()
    if (!live || !live.handle) return
    if (execRichEditorCommand(live.handle, cmdName)) scheduleSave()
    try { live.handle.focus() } catch { /* ignore */ }
    paint()
    paintUnifiedBodyRichToolbar()
  }
  const ctxBtn = (tex, title, onClick, hook, cls) => {
    // 文案必须作为子节点传进去：此前 h('button', {...}) 漏传 tex，导致工具条按钮全是空白方块
    const b = h('button', { class: 'wd-table-ctx-btn' + (cls ? ' ' + cls : ''), type: 'button', title, 'aria-label': title, dataset: hook ? { tableCtx: hook } : undefined, onMousedown: e => e.preventDefault(), onClick }, tex)
    b.addEventListener('mousedown', e => e.preventDefault())
    return b
  }
  let ctxMoreBtn = null
  ctxBar = h('div', { class: 'wd-table-ctxbar', dataset: { tableCtxbar: '1' }, role: 'group', 'aria-label': '表格操作', style: { display: 'none' } },
    h('span', { class: 'wd-table-ctx-label', title: '光标在表格内时出现的快捷操作' }, '表格'),
    ctxBtn('＋行', '在下方插入一行', runTableCmd('table_add_row'), 'add-row'),
    ctxBtn('＋列', '在右侧插入一列', runTableCmd('table_add_col'), 'add-col'),
    ctxBtn('删行', '删除当前行（表格只剩一行时删除整个表格）', runTableCmd('table_del_row'), 'del-row', 'is-danger'),
    ctxBtn('删列', '删除当前列（表格只剩一列时删除整个表格）', runTableCmd('table_del_col'), 'del-col', 'is-danger'),
    ctxBtn('合并', '合并选中的多个单元格（先拖选多格）', runTableCmd('table_merge'), 'merge'),
    ctxBtn('拆分', '拆分当前跨行 / 跨列的单元格', runTableCmd('table_split'), 'split'),
    ctxBtn('表头', '切换当前行是否为表头行', runTableCmd('table_header_row'), 'header-row'),
    ctxBtn('表注', '在表格下方添加 / 编辑表注（数据来源等）', () => {
      const live = target()
      if (!live || !live.handle) return
      if (insertRichEditorTableNote(live.handle)) scheduleSave()
      paintUnifiedBodyRichToolbar()
    }, 'note'),
    (() => {
      ctxMoreBtn = ctxBtn('更多…', '更多表格操作：上方插入、移动、对齐、底色、表头列、删除表格', () => {
        openRichToolbarMenu(ctxMoreBtn, richTableOpItems(target), { label: '更多表格操作', restoreFocus })
      }, 'more')
      ctxMoreBtn.setAttribute('aria-haspopup', 'menu')
      ctxMoreBtn.setAttribute('aria-expanded', 'false')
      return ctxMoreBtn
    })(),
  )
  const bar = h('div', { class: 'wd-rich-toolbar wd-rich-cmd-toolbar' + (extraClass ? ' ' + extraClass : ''), role: 'toolbar', 'aria-label': ariaLabel || '章节格式工具' },
    styleGroup,
    h('span', { class: 'wd-rich-sep' }),
    insertGroup,
    h('span', { class: 'wd-rich-sep' }),
    toolsGroup,
    ctxBar,
  )

  /* ── 批次 12：工具条始终单行，放不下的按钮收进「⋯」菜单 ──
   * 分组顺序（从左到右保持稳定）：文字格式（B / I / H2 / H3 / 引用块 / 列表）｜学术插入（注释 / 引用 / 插入，笔记本模式为「笔记」）｜⋯
   * 空间不足时的保留优先级：B I H2 H3 → 注释 / 引用 / 插入（或笔记）→ 引用块 / 无序 / 有序（最容易被收进 ⋯）。 */
  const OV_LABELS = { bold: '加粗', italic: '斜体', h2: '二级标题', h3: '三级标题', quote: '引用块', bullet: '无序列表', ordered: '有序列表' }
  const styleBtns = Array.from(styleGroup.querySelectorAll ? styleGroup.querySelectorAll('.wd-rich-tool') : [])
  for (const b of styleBtns) {
    const c = b.getAttribute('data-rich-cmd') || ''
    b.setAttribute('data-rich-overflow-label', OV_LABELS[c] || String(b.textContent || '').trim() || '按钮')
    b.setAttribute('data-rich-overflow-desc', b.getAttribute('title') || '')
  }
  const tagOv = (b, label, desc) => {
    if (!b) return
    b.setAttribute('data-rich-overflow-label', label)
    if (desc) b.setAttribute('data-rich-overflow-desc', desc)
  }
  tagOv(commentBtn, '注释', '在选区末尾插入注释标记并编辑内容')
  tagOv(refBtn, '引用', '插入文献引用或文内交叉引用')
  tagOv(insertBtn, '插入', '表格 / 图片 / 公式 / Zotero 截图')
  tagOv(noteBtn, '笔记链接', '从项目笔记中勾选并插入笔记链接')
  const overflowButtons = Array.from(bar.querySelectorAll ? bar.querySelectorAll('.wd-rich-tool') : []).filter(b => b !== moreBtn)
  const byCmd = c => overflowButtons.find(b => b.getAttribute('data-rich-cmd') === c) || null
  const keepOrder = planMode
    ? [byCmd('bold'), byCmd('italic'), byCmd('h2'), byCmd('h3'), noteBtn, byCmd('quote'), byCmd('bullet'), byCmd('ordered')]
    : [byCmd('bold'), byCmd('italic'), byCmd('h2'), byCmd('h3'), commentBtn, refBtn, insertBtn, byCmd('quote'), byCmd('bullet'), byCmd('ordered')]
  const hideCandidates = keepOrder.filter(Boolean).slice().reverse()
  const isOverflowedEl = el => !!(el && el.classList && el.classList.contains('is-overflowed'))
  const sepsOf = () => (bar.children ? Array.from(bar.children) : []).filter(el => el && el.classList && el.classList.contains('wd-rich-sep'))
  const syncSeps = () => {
    const kids = bar.children ? Array.from(bar.children) : []
    kids.forEach((el, i) => {
      if (!el || !el.classList || !el.classList.contains('wd-rich-sep')) return
      const vis = g => {
        if (!g || !g.querySelectorAll) return false
        return Array.from(g.querySelectorAll('.wd-rich-tool')).some(b => !isOverflowedEl(b))
      }
      el.classList.toggle('is-overflowed', !(vis(kids[i - 1]) && vis(kids[i + 1])))
    })
  }
  let ro = null
  const relayout = () => {
    if (ro && !bar.isConnected) { try { ro.disconnect() } catch { /* ignore */ } ro = null; return }
    const cw = bar.clientWidth || 0
    if (!cw) return
    for (const b of overflowButtons) { b.classList.remove('is-overflowed'); b.removeAttribute('aria-hidden') }
    for (const sp of sepsOf()) sp.classList.remove('is-overflowed')
    const hidden = new Set()
    if (bar.scrollWidth > cw + 1) {
      for (const b of hideCandidates) {
        b.classList.add('is-overflowed')
        b.setAttribute('aria-hidden', 'true')
        hidden.add(b)
        syncSeps()
        if (bar.scrollWidth <= cw + 1) break
      }
    }
    syncSeps()
    overflowed = overflowButtons.filter(b => hidden.has(b))
    overflowReady = true
    const tip = overflowed.length
      ? `更多（含工具条放不下的 ${overflowed.length} 项，以及查找 / 清除格式 / 链接 / 修订历史）`
      : moreTitleBase
    moreBtn.setAttribute('title', tip)
    moreBtn.setAttribute('aria-label', tip)
  }
  const scheduleRelayout = () => {
    try {
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(relayout)
      else setTimeout(relayout, 0)
    } catch { try { setTimeout(relayout, 0) } catch { /* ignore */ } }
  }
  scheduleRelayout()
  try {
    if (typeof ResizeObserver === 'function') {
      ro = new ResizeObserver(() => { try { relayout() } catch { /* ignore */ } })
      ro.observe(bar)
    } else if (typeof window !== 'undefined' && window.addEventListener) {
      const onResize = () => {
        if (!bar.isConnected) { try { window.removeEventListener('resize', onResize) } catch { /* ignore */ } return }
        relayout()
      }
      window.addEventListener('resize', onResize)
    }
  } catch { /* ignore */ }
  // 在第一次测量完成前，菜单仍可打开（overflowed 为空，只列固定项）
  void overflowReady
  return { el: bar, paint, relayout }
}

function buildRichChapterToolbar(handle, chapter, paintRef, extraClass) {
  return buildRichCommandToolbar(() => (handle && handle.view ? { handle, chapter } : null), paintRef, extraClass, '章节格式工具')
}

function activeRichBodyEntry() {
  if (!activeRichBodyId) return null
  const entry = richChapterEditors.get(activeRichBodyId)
  if (!entry || (entry.mode !== 'body' && entry.mode !== 'subtree') || !entry.handle || !entry.handle.view) return null
  const dom = entry.handle.view.dom
  if (dom && typeof dom.isConnected === 'boolean' && !dom.isConnected) return null
  return entry
}

function paintUnifiedBodyRichToolbar() {
  if (unifiedBodyBar && unifiedBodyBar.isConnected && typeof unifiedBodyBar._paint === 'function') {
    try { unifiedBodyBar._paint() } catch { /* ignore */ }
  }
  // 无论全文工具条是否已挂载，全文顶行的历史按钮都要跟随当前激活章节刷新
  paintRichHistoryBars()
}

/** 全文视图顶部唯一一条编辑器工具条：未聚焦时收起整排格式工具（渐进披露），只留一行「点任意一节正文开始编辑」提示。 */
function buildUnifiedBodyRichToolbar(ariaLabel, titleText) {
  const paintRef = { paint: () => {} }
  const bar = buildRichCommandToolbar(() => activeRichBodyEntry(), paintRef, 'wd-body-rich-toolbar', ariaLabel || '全稿格式工具').el
  bar.title = titleText || '全稿格式工具：点击任意一节正文后可用'
  // A7：未聚焦时的提示（点任意一节正文开始编辑），随 is-idle 显示 / 隐藏，不占额外一行
  const hint = h('span', { class: 'wd-body-idle-hint' }, '点任意一节正文开始编辑')
  bar.appendChild(hint)
  const basePaint = paintRef.paint
  bar._paint = () => {
    try { basePaint() } catch { /* ignore */ }
    bar.classList.toggle('is-idle', !activeRichBodyEntry())
  }
  unifiedBodyBar = bar
  bar._paint()
  return bar
}

/** 给一个富文本编辑器装查找 / 替换条：⌘F 打开，Enter / ↓ 下一个，Shift+Enter / ↑ 上一个，Esc 关闭；工具条按钮可再次点击切换关闭。 */
function installEditorFindBar(wrapEl, mountEl, getHandle, onOpenChange) {
  const searchIn = h('input', { type: 'text', class: 'wd-find-input', placeholder: '查找…', 'aria-label': '查找', autocomplete: 'off' })
  const replaceIn = h('input', { type: 'text', class: 'wd-find-input', placeholder: '替换为…', 'aria-label': '替换为', autocomplete: 'off' })
  const countEl = h('span', { class: 'wd-find-count' }, '')
  const btnPrev = h('button', { type: 'button', class: 'wd-find-btn wd-find-icon', title: '上一个（Shift+Enter / ↑）', 'aria-label': '上一个' }, ic('up', 13))
  const btnNext = h('button', { type: 'button', class: 'wd-find-btn wd-find-icon', title: '下一个（Enter / ↓）', 'aria-label': '下一个' }, ic('down', 13))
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
    const wasOpen = st.open
    st.open = false
    st.query = ''
    st.matches = []
    st.idx = -1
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

