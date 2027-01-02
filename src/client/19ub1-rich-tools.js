function buildRichCommandToolbar(target, paintRef, extraClass, ariaLabel, opts) {
  const o = opts || {}
  const planMode = !!o.planMode
  // 待命态（未聚焦编辑器）时工具条不再整排禁用：点任一按钮先聚焦「当前编辑器」再执行命令，
  // 各宿主（② 提纲当前节 / ③ 当前节 / ④ 全稿当前节）通过 idleTarget 提供这个兜底目标。
  const idleTarget = typeof o.idleTarget === 'function' ? o.idleTarget : null
  let insertBtn = null
  let refBtn = null
  let commentBtn = null
  let noteBtn = null
  let ctxBar = null
  let barEl = null
  const paint = () => {
    try {
      const cur = target()
      const active = cur && cur.handle ? richEditorActiveState(cur.handle) : {}
      const inTable = !!(cur && cur.handle && richEditorInTable(cur.handle))
      const map = { bold: 'strong', italic: 'em', h2: 'h2', h3: 'h3', quote: 'quote', bullet: 'bullet', ordered: 'ordered' }
      const archivedNow = projectIsArchived()
      const idle = !cur
      // ②③④ 同一口径：未激活编辑器时只退到待命态（.55 透明 + 悬停提示），按钮可点；归档只读时始终禁用。
      if (barEl) barEl.classList.toggle('is-idle', idle)
      // 每次重绘先把上一轮待命态改过的 title 还原成按钮自己的说明，再统一套用
      for (const btn of bar.querySelectorAll('.wd-rich-tool')) {
        const base = btn.getAttribute('data-idle-base')
        if (base !== null && base !== undefined) {
          btn.title = base
          btn.setAttribute('aria-label', base)
          btn.removeAttribute('data-idle-base')
        }
        btn.disabled = archivedNow
        const k = btn.getAttribute('data-rich-cmd')
        if (k) {
          const on = !idle && !archivedNow && !!(active && map[k] && active[map[k]])
          btn.classList.toggle('on', on)
          btn.setAttribute('aria-pressed', on ? 'true' : 'false')
        }
      }
      if (insertBtn) {
        insertBtn.classList.toggle('on', inTable)
        insertBtn.setAttribute('data-rich-context', inTable ? 'table' : 'insert')
        const tip = inTable
          ? tr('rich.insertTableImageFormulaCursor')
          : tr('rich.insertTableImageFormula')
        insertBtn.title = tip
        insertBtn.setAttribute('aria-label', tip)
      }
      // 待命态悬停提示：保留按钮自己的说明，并在后面补「点击正文后生效」
      if (idle && !archivedNow) {
        const hint = tr('rich.clickBodyToActivate')
        for (const btn of bar.querySelectorAll('.wd-rich-tool')) {
          const base = btn.title || btn.getAttribute('title') || ''
          btn.setAttribute('data-idle-base', base)
          const tip = base ? base + ' · ' + hint : hint
          btn.title = tip
          btn.setAttribute('aria-label', tip)
        }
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
      // 顶行历史按钮与工具栏共享同一份编辑器状态
      paintRichHistoryBars()
    } catch { /* ignore */ }
  }
  paintRef.paint = paint
  const resolveCur = () => {
    const cur = target()
    if (cur && cur.handle) return cur
    if (!idleTarget || projectIsArchived()) return null
    try {
      const it = idleTarget()
      return it && it.handle && it.handle.view ? it : null
    } catch { return null }
  }
  const withTarget = (fn, opts = {}) => () => {
    const cur = resolveCur()
    if (!cur || !cur.handle || projectIsArchived()) return
    // 从待命态点进来：先聚焦当前编辑器（恢复选区 / 光标），再执行格式命令
    try { cur.handle.focus() } catch { /* ignore */ }
    fn(cur)
    if (opts.focus !== false) { try { cur.handle.focus() } catch { /* ignore */ } }
    paint()
  }
  const cmd = name => withTarget(cur => execRichEditorCommand(cur.handle, name))
  const restoreFocus = () => { const cur = resolveCur(); if (cur && cur.handle) { try { cur.handle.focus() } catch { /* ignore */ } } }

  // 编辑工具：低频的查找 / 清除格式 / 链接 / 修订历史统一收进「⋯」，工具条不再排一串小图标
  const runFind = () => {
    const cur = resolveCur()
    if (!cur || !cur.handle) return
    try { cur.handle.focus() } catch { /* ignore */ }
    openCurrentEditorFindBar(cur.handle, true)
    paint()
  }
  const runHistory = () => {
    const cur = resolveCur()
    const ch = cur && cur.chapter
    if (ch && ch.id) openChapterHistoryModal(ch.id)
    else toast(tr('rich.noSectionOpen'), 'warn')
  }
  // 批次 12：工具条只占一行；放不下的按钮收进「⋯」菜单（排在最前，与原来的查找 / 链接 / 修订历史合并）
  let overflowed = []
  let overflowReady = false
  const moreTitleBase = tr('rich.moreEditingActionsFindClear')
  const buildMoreItems = () => {
    const items = []
    if (overflowed.length) {
      items.push({ heading: tr('rich.buttonsThatDidnTFit') })
      for (const b of overflowed) {
        const label = b.getAttribute('data-rich-overflow-label') || String(b.textContent || '').trim() || tr('rich.button')
        const desc = b.getAttribute('data-rich-overflow-desc') || b.getAttribute('title') || ''
        items.push({ label, desc, disabled: !!b.disabled, action: () => { try { b.click() } catch { /* ignore */ } } })
      }
      items.push({ separator: true })
    }
    items.push(
      { label: tr('rich.findReplace'), desc: o.findDesc || tr('rich.findReplaceThisSectionF'), action: runFind },
      { label: tr('editor.clearFormatting'), desc: tr('rich.clearFormattingSelection'), action: cmd('clear') },
      { label: tr('rich.link'), desc: tr('rich.addEditLinkSelection'), action: () => {
        const cur = resolveCur()
        if (cur && cur.handle) insertRichLinkAtTarget(cur.handle)
      } },
      { separator: true },
      { label: tr('rich.sectionRevisionHistory2'), desc: tr('rich.recoverContentBeforeAccidentalEdits'), action: runHistory },
    )
    if (planMode) {
      items.push(
        { separator: true },
        { label: tr('planver.menuSave'), desc: tr('planver.menuSaveDesc'), disabled: projectIsArchived(), action: () => openPlanVersionSaveDialog() },
        { label: tr('planver.menuHistory'), desc: tr('planver.menuHistoryDesc'), action: () => openPlanVersionsModal() },
      )
    }
    return items
  }
  const moreBtn = richToolbarButton(ic('more', 14), moreTitleBase, () => {
    openRichToolbarMenu(moreBtn, buildMoreItems(), { label: tr('rich.moreEditingActions'), restoreFocus })
  }, null, 'wd-rich-icon')
  moreBtn.setAttribute('data-rich-action', 'more')
  moreBtn.setAttribute('aria-haspopup', 'menu')
  moreBtn.setAttribute('aria-expanded', 'false')

  // 学术插入：注释 / 引用为主操作，表格、图片、公式统一收进「插入」图标菜单；大纲规划稿模式保留「笔记」链接 +「引用」文献夹注
  if (!planMode) {
    commentBtn = richToolbarButton(tr('editor.notes'), tr('rich.insertNoteMarkerEndSelection3'), withTarget(cur => {
      if (typeof o.createComment === 'function') o.createComment(cur.handle, cur.chapter, commentBtn)
      try { commentBtn.blur() } catch { /* ignore */ }
    }), null, 'wd-rich-primary')
    refBtn = richToolbarButton(tr('lib.material.citations'), tr('rich.insertCitationCrossReferenceExcerpt'), withTarget(cur => {
      openRichReferencePicker(refBtn, cur.handle, cur.chapter)
      refBtn.blur()
    }), null, 'wd-rich-primary')
    refBtn.setAttribute('aria-haspopup', 'listbox')
    refBtn.setAttribute('aria-expanded', 'false')
    insertBtn = richToolbarButton(ic('insert', 14), tr('rich.insertTableImageFormula'), () => {
      const cur = resolveCur()
      if (!cur || !cur.handle || projectIsArchived()) return
      try { cur.handle.focus() } catch { /* ignore */ }
      const inTable = richEditorInTable(cur.handle)
      const items = [
        { label: tr('rich.table'), desc: tr('rich.insertEmptyTableCaptionBinding'), action: () => {
          const live = target()
          if (live && live.handle && !projectIsArchived()) insertRichTableBlockAtTarget(live.handle)
        } },
        { label: tr('rich.figure'), desc: tr('rich.uploadLocalImageCaptionBinding'), action: () => {
          const live = target()
          if (live && live.handle && !projectIsArchived()) insertRichImageFigure(live.handle)
        } },
        { heading: tr('rich.formula') },
        { label: tr('rich.inlineFormula'), desc: tr('rich.insertSentenceCursor'), action: () => {
          const live = target()
          if (live && live.handle && !projectIsArchived()) insertRichMathAtTarget(live.handle, false)
        } },
        { label: tr('rich.blockFormula'), desc: tr('rich.insertAsBlockAfterCurrent'), action: () => {
          const live = target()
          if (live && live.handle && !projectIsArchived()) insertRichMathAtTarget(live.handle, true)
        } },
        { label: 'Zotero', desc: tr('rich.pickZoteroScreenshotThisSection'), action: () => {
          const live = target()
          if (live && live.handle && !projectIsArchived()) openZoteroShotPicker(target)
        } },
      ]
      if (inTable) {
        items.push({ separator: true }, { heading: tr('rich.currentTable') }, ...richTableOpItems(target))
      }
      openRichToolbarMenu(insertBtn, items, { label: tr('board.insert'), restoreFocus })
    }, null, 'wd-rich-icon wd-rich-insert')
    insertBtn.setAttribute('aria-haspopup', 'menu')
    insertBtn.setAttribute('aria-expanded', 'false')
    insertBtn.setAttribute('data-rich-context', 'insert')
  } else {
    noteBtn = richToolbarButton(h('span', { class: 'wd-rich-note-label' }, ic('note', 12), tr('rich.insertMaterialShort')), tr('rich.insertMaterialLinkTip'), () => {
      const cur = resolveCur()
      if (!cur || !cur.handle) return
      try { cur.handle.focus() } catch { /* ignore */ }
      openLinksModal('note', cur.nodeId, {
        planMode: true,
        onApplied: res => { if (typeof o.applyPlanPickerResult === 'function') o.applyPlanPickerResult(cur.nodeId, res) },
      })
    }, null, 'wd-rich-primary wd-rich-note-btn')
    noteBtn.setAttribute('data-rich-action', 'note-link')
    refBtn = richToolbarButton(tr('lib.material.citations'), tr('rich.insertCitationCrossReferenceExcerpt'), () => {
      const cur = resolveCur()
      if (!cur || !cur.handle || projectIsArchived()) return
      try { cur.handle.focus() } catch { /* ignore */ }
      openRichReferencePicker(refBtn, cur.handle, cur.chapter)
      refBtn.blur()
    }, null, 'wd-rich-primary wd-rich-ref-btn')
    refBtn.setAttribute('data-rich-action', 'cite')
    refBtn.setAttribute('aria-haspopup', 'listbox')
    refBtn.setAttribute('aria-expanded', 'false')
  }

  // 文字格式
  const styleGroup = h('div', { class: 'wd-rich-group wd-rich-group-format', role: 'group', 'aria-label': tr('rich.textFormat') },
    richToolbarButton('B', tr('rich.boldBBIsTaken'), cmd('bold'), 'bold'),
    richToolbarButton('I', tr('editor.italicI'), cmd('italic'), 'italic'),
    richToolbarButton('H2', tr('editor.heading'), cmd('h2'), 'h2'),
    richToolbarButton('H3', tr('editor.heading2'), cmd('h3'), 'h3'),
    richToolbarButton('❝', tr('rich.blockquote'), cmd('quote'), 'quote'),
    richToolbarButton('•', tr('editor.bulletList'), cmd('bullet'), 'bullet'),
    richToolbarButton('1.', tr('editor.numberedList'), cmd('ordered'), 'ordered'),
  )
  const insertGroup = planMode
    ? h('div', { class: 'wd-rich-group wd-rich-group-insert', role: 'group', 'aria-label': tr('rich.outlineInsert') }, noteBtn, refBtn)
    : h('div', { class: 'wd-rich-group wd-rich-group-insert', role: 'group', 'aria-label': tr('rich.academicInsert') }, commentBtn, refBtn, insertBtn)
  const toolsGroup = h('div', { class: 'wd-rich-group wd-rich-group-tools', role: 'group', 'aria-label': tr('rich.editTools') },
    moreBtn)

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
  ctxBar = h('div', { class: 'wd-table-ctxbar', dataset: { tableCtxbar: '1' }, role: 'group', 'aria-label': tr('rich.tableActions'), style: { display: 'none' } },
    h('span', { class: 'wd-table-ctx-label', title: tr('rich.quickActionsShownWhenCursor') }, tr('rich.table2')),
    ctxBtn(tr('rich.row'), tr('rich.insertRowBelow'), runTableCmd('table_add_row'), 'add-row'),
    ctxBtn(tr('rich.col'), tr('rich.insertColumnRight'), runTableCmd('table_add_col'), 'add-col'),
    ctxBtn(tr('rich.deleteRow'), tr('rich.deleteCurrentRowDeletesWhole'), runTableCmd('table_del_row'), 'del-row', 'is-danger'),
    ctxBtn(tr('rich.deleteColumn'), tr('rich.deleteCurrentColumnDeletesWhole'), runTableCmd('table_del_col'), 'del-col', 'is-danger'),
    ctxBtn(tr('rich.merge'), tr('rich.mergeSelectedCellsDragSelect'), runTableCmd('table_merge'), 'merge'),
    ctxBtn(tr('rich.split'), tr('rich.splitCurrentSpanningCell'), runTableCmd('table_split'), 'split'),
    ctxBtn(tr('rich.header'), tr('rich.toggleCurrentRowAsHeader'), runTableCmd('table_header_row'), 'header-row'),
    ctxBtn(tr('rich.ed.ariaTableNote'), tr('rich.addEditTableNoteBelow'), () => {
      const live = target()
      if (!live || !live.handle || projectIsArchived()) return
      if (insertRichEditorTableNote(live.handle)) scheduleSave()
      paintUnifiedBodyRichToolbar()
    }, 'note'),
    (() => {
      ctxMoreBtn = ctxBtn(tr('rich.more'), tr('rich.moreTableActionsInsertAbove'), () => {
        if (projectIsArchived()) return
        openRichToolbarMenu(ctxMoreBtn, richTableOpItems(target), { label: tr('rich.moreTableActions'), restoreFocus })
      }, 'more')
      ctxMoreBtn.setAttribute('aria-haspopup', 'menu')
      ctxMoreBtn.setAttribute('aria-expanded', 'false')
      return ctxMoreBtn
    })(),
  )
  const bar = h('div', { class: 'wd-rich-toolbar wd-rich-cmd-toolbar' + (extraClass ? ' ' + extraClass : ''), role: 'toolbar', 'aria-label': ariaLabel || tr('editor.sectionFormattingToolbar') },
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
  const OV_LABELS = { bold: tr('rich.bold'), italic: tr('rich.italic'), h2: tr('editor.heading'), h3: tr('editor.heading2'), quote: tr('editor.quoteBlock'), bullet: tr('editor.bulletList'), ordered: tr('editor.numberedList') }
  const styleBtns = Array.from(styleGroup.querySelectorAll ? styleGroup.querySelectorAll('.wd-rich-tool') : [])
  for (const b of styleBtns) {
    const c = b.getAttribute('data-rich-cmd') || ''
    b.setAttribute('data-rich-overflow-label', OV_LABELS[c] || String(b.textContent || '').trim() || tr('rich.button'))
    b.setAttribute('data-rich-overflow-desc', b.getAttribute('title') || '')
  }
  const tagOv = (b, label, desc) => {
    if (!b) return
    b.setAttribute('data-rich-overflow-label', label)
    if (desc) b.setAttribute('data-rich-overflow-desc', desc)
  }
  tagOv(commentBtn, tr('editor.notes'), tr('rich.insertNoteMarkerEndSelection4'))
  tagOv(refBtn, tr('lib.material.citations'), tr('rich.insertCitationCrossReferenceExcerpt'))
  tagOv(insertBtn, tr('board.insert'), tr('rich.tableImageFormulaZoteroScreenshot'))
  tagOv(noteBtn, tr('rich.noteLink'), tr('rich.pickInsertNoteLinkProject'))
  const overflowButtons = Array.from(bar.querySelectorAll ? bar.querySelectorAll('.wd-rich-tool') : []).filter(b => b !== moreBtn)
  const byCmd = c => overflowButtons.find(b => b.getAttribute('data-rich-cmd') === c) || null
  const keepOrder = planMode
    ? [byCmd('bold'), byCmd('italic'), byCmd('h2'), byCmd('h3'), noteBtn, refBtn, byCmd('quote'), byCmd('bullet'), byCmd('ordered')]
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
      ? tr('rich.moreItemsDonTFit', { v: (overflowed.length) })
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
  // 工具条可能在语言切换之后创建（或被保留编辑器挂回而未再经过根节点翻译），这里自译一次
  return { el: bar, paint, relayout }
}

function buildRichChapterToolbar(handle, chapter, paintRef, extraClass, opts) {
  // 与 ④ 全稿同口径：这个编辑器聚焦 / 选区在内时是激活态；未聚焦时按钮不 disabled，只退到待命态，
  // 点任一按钮先聚焦本节编辑器再执行（idleTarget）。
  const target = () => {
    if (!handle || !handle.view) return null
    const active = activeRichBodyEntry()
    if (!active || !active.handle || !active.handle.view || active.handle.view !== handle.view) return null
    return { handle, chapter }
  }
  const idleTarget = () => (handle && handle.view ? { handle, chapter } : null)
  return buildRichCommandToolbar(target, paintRef, extraClass, tr('editor.sectionFormattingToolbar'), { ...(opts || {}), idleTarget })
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
  // ④ 全稿待命态点击的兜底目标：优先最近激活的正文编辑器，其次当前选中章节，最后取第一个仍挂载的正文编辑器
  const idleTarget = () => {
    const active = activeRichBodyEntry()
    if (active) return active
    try {
      const eds = S.transient.richChapterEditors
      if (!eds || !eds.get) return null
      const live = e => !!(e && (e.mode === 'body' || e.mode === 'subtree' || e.mode === 'chapter') && e.handle && e.handle.view
        && !(e.handle.view.dom && typeof e.handle.view.dom.isConnected === 'boolean' && !e.handle.view.dom.isConnected))
      const selected = S.ui && S.ui.selectedChapterId ? eds.get(S.ui.selectedChapterId) : null
      if (live(selected)) return selected
      for (const [, e] of eds.entries()) if (live(e)) return e
    } catch { /* ignore */ }
    return null
  }
  const bar = buildRichCommandToolbar(() => activeRichBodyEntry(), paintRef, 'wd-body-rich-toolbar', ariaLabel || tr('editor.manuscriptFormattingToolbar'), { ...(opts || {}), idleTarget }).el
  bar.title = titleText || tr('rich.manuscriptFormattingToolbarClickAny')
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
