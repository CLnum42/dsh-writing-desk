function buildRichCommandToolbar(target, paintRef, extraClass, ariaLabel, opts) {
  const o = opts || {}
  const planMode = !!o.planMode
  let insertBtn = null
  let refBtn = null
  let commentBtn = null
  let noteBtn = null
  let lintBtn = null
  let ctxBar = null
  let barEl = null
  const paint = () => {
    try {
      const cur = target()
      const active = cur && cur.handle ? richEditorActiveState(cur.handle) : {}
      const inTable = !!(cur && cur.handle && richEditorInTable(cur.handle))
      const map = { bold: 'strong', italic: 'em', h2: 'h2', h3: 'h3', quote: 'quote', bullet: 'bullet', ordered: 'ordered' }
      const disabled = !cur || projectIsArchived()
      // ②③④ 同一口径：未激活编辑器时整条工具条退到空闲态（按钮禁用、颜色退到 text3），聚焦或点进正文后恢复；归档只读时始终禁用
      if (barEl) barEl.classList.toggle('is-idle', disabled)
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
        const info = cur && cur.handle && !projectIsArchived()
          ? richEditorTableInfo(cur.handle)
          : { inTable: false, canMerge: false, canSplit: false, cells: 0 }
        ctxBar.style.display = info.inTable ? '' : 'none'
        ctxBar.classList.toggle('is-open', !!info.inTable)
        const mBtn = ctxBar.querySelector('[data-table-ctx="merge"]')
        const sBtn = ctxBar.querySelector('[data-table-ctx="split"]')
        if (mBtn) mBtn.disabled = projectIsArchived() || !info.canMerge
        if (sBtn) sBtn.disabled = projectIsArchived() || !info.canSplit
      }
      if (lintBtn) {
        const on = S.ui.inlineLint === true
        lintBtn.classList.toggle('on', on)
        lintBtn.setAttribute('aria-pressed', on ? 'true' : 'false')
      }
      // 顶行历史按钮与工具栏共享同一份编辑器状态
      paintRichHistoryBars()
    } catch { /* ignore */ }
  }
  paintRef.paint = paint
  const withTarget = (fn, opts = {}) => () => {
    const cur = target()
    if (!cur || !cur.handle || projectIsArchived()) return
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

  // P0-3 行内体检标记开关：默认关；开启后用细下划线标出术语 / 标点 / 用字问题，只提示不改稿。
  if (!planMode) {
    lintBtn = richToolbarButton('体检标记', '体检标记：开启后用细下划线标出术语、标点与用字问题（默认关；只提示，不改稿）', withTarget(() => toggleInlineLintMarks(), { focus: false }), null, 'wd-rich-lint-toggle')
    lintBtn.setAttribute('aria-pressed', S.ui.inlineLint === true ? 'true' : 'false'); lintBtn.setAttribute('data-rich-action', 'inline-lint')
  }

  // 学术插入：注释 / 引用为主操作，表格、图片、公式统一收进「插入」图标菜单；大纲规划稿模式改为「笔记」链接按钮
  if (!planMode) {
    commentBtn = richToolbarButton('注释', '在选区末尾插入注释标记，并打开注释卡片编辑内容（可引用文献）', withTarget(cur => {
      if (typeof o.createComment === 'function') o.createComment(cur.handle, cur.chapter, commentBtn)
      try { commentBtn.blur() } catch { /* ignore */ }
    }), null, 'wd-rich-primary')
    refBtn = richToolbarButton('引用', '插入文献引用、文内交叉引用，或从批注生成引文块', withTarget(cur => {
      openRichReferencePicker(refBtn, cur.handle, cur.chapter)
      refBtn.blur()
    }), null, 'wd-rich-primary')
    refBtn.setAttribute('aria-haspopup', 'listbox')
    refBtn.setAttribute('aria-expanded', 'false')
    insertBtn = richToolbarButton(ic('insert', 14), '插入：表格、图片、公式', () => {
      const cur = target()
      if (!cur || !cur.handle || projectIsArchived()) return
      const inTable = richEditorInTable(cur.handle)
      const items = [
        { label: '表', desc: '插入 3×3 空表格，自动绑定表题', action: () => {
          const live = target()
          if (live && live.handle && !projectIsArchived()) insertRichTableBlockAtTarget(live.handle)
        } },
        { label: '图', desc: '上传本地图片，自动绑定图题', action: () => {
          const live = target()
          if (live && live.handle && !projectIsArchived()) insertRichImageFigure(live.handle)
        } },
        { heading: '公式' },
        { label: '行内公式', desc: '插在光标所在句子里', action: () => {
          const live = target()
          if (live && live.handle && !projectIsArchived()) insertRichMathAtTarget(live.handle, false)
        } },
        { label: '独立公式', desc: '在当前段落后单独成块', action: () => {
          const live = target()
          if (live && live.handle && !projectIsArchived()) insertRichMathAtTarget(live.handle, true)
        } },
        { label: 'Zotero', desc: '从本章笔记的 Zotero 截图里选一张插入（点选时才固化到项目文件库）', action: () => {
          const live = target()
          if (live && live.handle && !projectIsArchived()) openZoteroShotPicker(target)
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
        onApplied: res => { if (typeof o.applyPlanPickerResult === 'function') o.applyPlanPickerResult(cur.nodeId, res) },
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
    lintBtn, moreBtn)

  // #9 表格上下文工具条：光标进入表格才出现，把最常用的列 / 行 / 合并 / 拆分 / 表头 / 更多摆在手边
  const runTableCmd = cmdName => () => {
    const live = target()
    if (!live || !live.handle || projectIsArchived()) return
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
      if (!live || !live.handle || projectIsArchived()) return
      if (insertRichEditorTableNote(live.handle)) scheduleSave()
      paintUnifiedBodyRichToolbar()
    }, 'note'),
    (() => {
      ctxMoreBtn = ctxBtn('更多…', '更多表格操作：上方插入、移动、对齐、底色、表头列、删除表格', () => {
        if (projectIsArchived()) return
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
  barEl = bar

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
  tagOv(refBtn, '引用', '插入文献引用、文内交叉引用，或从批注生成引文块')
  tagOv(insertBtn, '插入', '表格 / 图片 / 公式 / Zotero 截图')
  tagOv(noteBtn, '笔记链接', '从项目笔记中勾选并插入笔记链接')
  tagOv(lintBtn, '体检标记', '开启 / 关闭行内体检细下划线（只提示，不改稿）')
  const overflowButtons = Array.from(bar.querySelectorAll ? bar.querySelectorAll('.wd-rich-tool') : []).filter(b => b !== moreBtn)
  const byCmd = c => overflowButtons.find(b => b.getAttribute('data-rich-cmd') === c) || null
  const keepOrder = planMode
    ? [byCmd('bold'), byCmd('italic'), byCmd('h2'), byCmd('h3'), noteBtn, byCmd('quote'), byCmd('bullet'), byCmd('ordered')]
    : [byCmd('bold'), byCmd('italic'), byCmd('h2'), byCmd('h3'), commentBtn, refBtn, insertBtn, byCmd('quote'), byCmd('bullet'), byCmd('ordered'), lintBtn]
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
  // 重新接入尺寸监听：工具条随中栏重绘被摘下再挂回时，旧 observer 已断开，需要在 relayout 里重新武装
  const armRO = () => {
    try {
      if (typeof ResizeObserver === 'function') {
        if (!ro) {
          ro = new ResizeObserver(() => { try { relayout() } catch { /* ignore */ } })
          ro.observe(bar)
        }
      } else if (typeof window !== 'undefined' && window.addEventListener) {
        if (!ro) {
          const onResize = () => {
            if (!bar.isConnected) { try { window.removeEventListener('resize', onResize) } catch { /* ignore */ } ro = null; return }
            relayout()
          }
          ro = { disconnect: () => { try { window.removeEventListener('resize', onResize) } catch { /* ignore */ } } }
          window.addEventListener('resize', onResize)
        }
      }
    } catch { /* ignore */ }
  }
  const relayout = () => {
    if (ro && !bar.isConnected) { try { ro.disconnect() } catch { /* ignore */ } ro = null; return }
    if (!ro && bar.isConnected) armRO()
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
  armRO()
  // 在第一次测量完成前，菜单仍可打开（overflowed 为空，只列固定项）
  void overflowReady
  return { el: bar, paint, relayout }
}

function buildRichChapterToolbar(handle, chapter, paintRef, extraClass, opts) {
  // 与 ④ 全稿同口径：只有这个编辑器处于激活状态（聚焦 / 选区在内 / 最近登记）工具条才可用；未聚焦时按钮禁用、退到 text3
  const target = () => {
    if (!handle || !handle.view) return null
    const active = activeRichBodyEntry()
    if (!active || !active.handle || !active.handle.view || active.handle.view !== handle.view) return null
    return { handle, chapter }
  }
  return buildRichCommandToolbar(target, paintRef, extraClass, '章节格式工具', opts)
}

function activeRichBodyEntry() {
  const eds = S.transient.richChapterEditors
  if (!eds || !eds.get) return null
  // ③ 单章编辑器（mode 'chapter'）与 ④ / ③ 子树的正文编辑器共用这一套激活判定
  const liveFlow = e => !!(e && (e.mode === 'body' || e.mode === 'subtree' || e.mode === 'chapter') && e.handle && e.handle.view
    && !(e.handle.view.dom && typeof e.handle.view.dom.isConnected === 'boolean' && !e.handle.view.dom.isConnected))
  // 按状态实时判定：焦点或选区落在哪个正文编辑器，它就决定工具条是否可用（不依赖最近一次动作）
  try {
    const ae = typeof document !== 'undefined' ? document.activeElement : null
    const sel = typeof window !== 'undefined' && window.getSelection ? window.getSelection() : null
    const anchor = sel && sel.rangeCount ? sel.anchorNode : null
    for (const [, e] of eds.entries()) {
      if (!liveFlow(e)) continue
      const dom = e.handle.view.dom
      if (!dom) continue
      if (ae && (dom === ae || (dom.contains && dom.contains(ae)))) return e
      if (anchor && dom.contains && dom.contains(anchor)) return e
    }
  } catch { /* ignore */ }
  // 焦点在工具条 / 弹窗上时，沿用最近登记的激活章节（点按钮不让工具条闪退）
  const entry = S.transient.activeRichBodyId ? eds.get(S.transient.activeRichBodyId) : null
  return liveFlow(entry) ? entry : null
}

/** AI 写入 / 中栏重绘后，把指定章节重新登记为激活正文编辑器并立刻重绘对应工具条（③ 单节 / 子树 / ④ 全稿同一入口）。 */
function syncRichToolbarForChapter(chapterId) {
  try {
    const eds = S.transient.richChapterEditors
    const entry = eds && eds.get && chapterId ? eds.get(chapterId) : null
    if (entry && entry.mode !== 'body' && entry.mode !== 'subtree') {
      S.transient.activeRichBodyId = chapterId
      if (entry.toolbar && typeof entry.toolbar.paint === 'function') entry.toolbar.paint()
      else if (typeof entry.paint === 'function') entry.paint()
      return
    }
    if (entry) S.transient.activeRichBodyId = chapterId
    paintUnifiedBodyRichToolbar()
  } catch { /* ignore */ }
}

function paintUnifiedBodyRichToolbar() {
  if (S.transient.unifiedBodyBar && S.transient.unifiedBodyBar.isConnected && S.transient.unifiedBodyBar._paint) {
    try { S.transient.unifiedBodyBar._paint() } catch { /* ignore */ }
  }
  // 无论全文工具条是否已挂载，全文顶行的历史按钮都要跟随当前激活章节刷新
  paintRichHistoryBars()
}

/** 全文视图顶部唯一一条编辑器工具条：未聚焦时仍保留与 ②③ 同一套完整工具栏（按钮禁用退到 text3），不隐藏、不换行。 */
function buildUnifiedBodyRichToolbar(ariaLabel, titleText, opts) {
  const paintRef = { paint: () => {} }
  const bar = buildRichCommandToolbar(() => activeRichBodyEntry(), paintRef, 'wd-body-rich-toolbar', ariaLabel || '全稿格式工具', opts).el
  bar.title = titleText || '全稿格式工具：点击任意一节正文后可用'
  // 未聚焦只切状态类（按钮由工具条自身的 disabled 逻辑统一禁用），骨架与位置保持不变，点进正文不跳变
  const basePaint = paintRef.paint
  bar._paint = () => {
    try { basePaint() } catch { /* ignore */ }
    bar.classList.toggle('is-idle', !activeRichBodyEntry())
  }
  S.transient.unifiedBodyBar = bar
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
    scheduleSave()
  }
  const doReplaceAll = () => {
    const handle = getHandle()
    if (!handle || !handle.view || !st.query) return
    const n = replaceAllRichEditorText(handle, st.query, String(replaceIn.value || ''))
    if (!n) { toast('没有可替换的匹配', 'warn'); return }
    toast(`已替换 ${n} 处`)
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
