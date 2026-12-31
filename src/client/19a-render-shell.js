    /* ───────────────────────── render: shell (topbar / home / workspace) ───────────────────────── */


    function saveUiPrefs() {
      if (!S.data.project) return
      if (S.transient.activePaneLayoutKey) saveCurrentPaneLayout(S.transient.activePaneLayoutKey)
      // 项目级开关也按组存（与设备级同口径）：只记本组，不把另一组的开关写进来
      const openNow = readPaneLayouts().open
      const grp = g => {
        const v = openNow[g] || {}
        return { left: v.leftOpen !== false, right: v.rightOpen !== false }
      }
      try {
        localStorage.setItem(uiPrefsKey(S.data.project.id), JSON.stringify({
          mode: S.ui.mode, libTab: S.ui.libTab, bodyPane: S.ui.bodyPane !== false, paneOpen: { lib: grp('lib'), write: grp('write') }, focusMode: S.ui.focusMode,
          nextStepDismissed: S.ui.nextStepDismissed === true,
          helperOpen: S.ui.helperOpen === true,
          rightWidth: S.ui.rightWidth,
          outlineWidth: S.ui.outlineWidth,
          lastChapterId: S.ui.selectedChapterId || '',
          lastCaret: (S.transient.writingCaret && S.transient.writingCaret.projectId === S.data.project.id && S.transient.writingCaret.chapterId)
            ? { chapterId: S.transient.writingCaret.chapterId, offset: Math.max(0, Number(S.transient.writingCaret.offset) || 0), pos: (S.transient.writingCaret.pos !== null && S.transient.writingCaret.pos !== undefined && isFinite(Number(S.transient.writingCaret.pos))) ? Number(S.transient.writingCaret.pos) : null, via: S.transient.writingCaret.via || '' }
            : null,
          paperTheme: WD_PAPER_THEME_VALUES.includes(S.ui.paperTheme) ? S.ui.paperTheme : 'auto',
          firstLineIndent: S.ui.firstLineIndent !== false,
          paperGrain: S.ui.paperGrain !== false,
          noteView: S.ui.noteView === 'board' ? 'board' : 'list',
          noteNavOpen: S.ui.noteNavOpen !== false,
          refNavOpen: S.ui.refNavOpen !== false,
          boardPoolKind: ['notes', 'annos', 'chats'].includes(S.ui.boardPoolKind) ? S.ui.boardPoolKind : 'notes',
          orgPicked: S.ui.orgPicked === true,
          matTab: ['plan', 'lit', 'comments', 'ai'].includes(S.ui.matTab) ? S.ui.matTab : 'plan',
          bodyRightTab: ['comments', 'cites'].includes(S.ui.bodyRightTab) ? S.ui.bodyRightTab : 'comments',
        }))
      } catch { /* ignore */ }
    }

    function loadUiPrefs() {
      S.ui.mode = 'write'
      S.ui.libTab = 'notes'
      S.transient.panePrefs = { left: true, right: true, outlineWidth: PANE_LIMITS.left.def, rightWidth: PANE_LIMITS.right.def }
      S.ui.focusMode = false
      S.ui.nextStepDismissed = false
      S.ui.helperOpen = false
      S.ui.rightWidth = PANE_LIMITS.right.def
      S.ui.outlineWidth = PANE_LIMITS.left.def
      try {
        const aw = JSON.parse(localStorage.getItem('writing-desk:aw-studio-widths') || 'null')
        if (aw && typeof aw === 'object') {
          if (isFinite(Number(aw.leftW)) && Number(aw.leftW) > 0) S.ui.awStudio.leftW = Number(aw.leftW)
          if (isFinite(Number(aw.rightW)) && Number(aw.rightW) > 0) S.ui.awStudio.rightW = Number(aw.rightW)
        }
      } catch { /* ignore */ }
      S.ui.refsShowAll = false
      const apLoad = readAppPrefs()
      S.ui.paperTheme = apLoad.paperTheme
      S.ui.firstLineIndent = apLoad.firstLineIndent
      S.ui.paperGrain = apLoad.paperGrain
      S.ui.shellOverlay = apLoad.shellOverlay
      S.ui.focusPane = ''
      S.ui.noteNavTagOpen = undefined
      S.ui.noteView = 'list'
      S.ui.noteNavOpen = true
      S.ui.refNavOpen = true
      S.ui.boardNoteScope = 'all'
      S.ui.boardPoolKind = 'notes'
      S.ui.boardChatFilter = ''
      S.ui.boardChatScope = 'all'
      S.ui.orgPicked = false
      S.ui.matTab = 'plan'
      S.transient.matRefKey = ''
      S.transient.matRefQuery = ''
      resetLitAnnoFilters()
      S.ui.bodyRightTab = 'comments'
      S.transient.activeCommentId = null
      S.transient.bodyCiteOpen = ''
      S.transient.writingCaret = { projectId: S.data.project ? S.data.project.id : '', chapterId: '', offset: 0, pos: null, via: '' }
      S.transient.resumeWriting = null
      if (S.transient.writingCaretTimer) { try { clearTimeout(S.transient.writingCaretTimer) } catch { /* ignore */ } S.transient.writingCaretTimer = null }
      if (S.data.project) {
        try {
          const p = JSON.parse(localStorage.getItem(uiPrefsKey(S.data.project.id)) || 'null')
          if (p && typeof p === 'object') {
            if (p.mode === 'library' || p.mode === 'body') S.ui.mode = p.mode
            if (p.bodyPane === false) S.ui.bodyPane = false
            if (['notes', 'refs', 'chats'].includes(p.libTab)) S.ui.libTab = p.libTab   // 三页签：笔记（含批注笔记）/ 文献 / 对话
            if (p.focusMode === true) S.ui.focusMode = true
            if (p.nextStepDismissed === true) S.ui.nextStepDismissed = true
            if (p.helperOpen === true) S.ui.helperOpen = true
            if (typeof p.rightWidth === 'number' && isFinite(p.rightWidth)) S.ui.rightWidth = clampPaneWidth('right', p.rightWidth)
            if (typeof p.outlineWidth === 'number' && isFinite(p.outlineWidth)) S.ui.outlineWidth = clampPaneWidth('left', p.outlineWidth)
            if (!hasAppPref('paperTheme') && WD_PAPER_THEME_VALUES.includes(p.paperTheme)) { S.ui.paperTheme = p.paperTheme; saveAppPrefs({ paperTheme: p.paperTheme }) }
            if (!hasAppPref('firstLineIndent') && p.firstLineIndent === false) { S.ui.firstLineIndent = false; saveAppPrefs({ firstLineIndent: false }) }
            if (!hasAppPref('paperGrain') && p.paperGrain === false) { S.ui.paperGrain = false; saveAppPrefs({ paperGrain: false }) }
            if (p.noteView === 'board' || p.noteView === 'list') S.ui.noteView = p.noteView
            if (p.noteNavOpen === false || p.refNavOpen === false) { S.ui.noteNavOpen = false; S.ui.refNavOpen = false }   // 开关本身由 readProjectPaneOpen('lib') 兜底，不再跨组改 panePrefs
            // ② 右栏旧偏好 boardRightTab（notes / chats）迁移为材料池类型 boardPoolKind
            const bpk = p.boardPoolKind || p.boardRightTab
            if (bpk === 'notes' || bpk === 'chats') S.ui.boardPoolKind = bpk
            else if (bpk === 'annos') S.ui.boardPoolKind = 'annos'
            if (p.orgPicked === true) S.ui.orgPicked = true
            // ③ 右栏页签：旧「本节参考」（mats）与更早的「文献」（refs）落到「文献批注」；旧「对话」/「笔记」落到「本节规划」
            if (p.matTab === 'lit' || p.matTab === 'comments' || p.matTab === 'ai') S.ui.matTab = p.matTab
            else if (p.matTab === 'mats' || p.matTab === 'refs') S.ui.matTab = 'lit'
            else if (p.matTab === 'plan' || p.matTab === 'notes' || p.matTab === 'chats') S.ui.matTab = 'plan'
            // ④ 右栏旧 refs / checks 页签合并为「引用」；旧「对话」归到「注释」
            if (p.bodyRightTab === 'comments' || p.bodyRightTab === 'cites') S.ui.bodyRightTab = p.bodyRightTab
            else if (p.bodyRightTab === 'refs' || p.bodyRightTab === 'checks') S.ui.bodyRightTab = 'cites'
            else if (p.bodyRightTab === 'chats') S.ui.bodyRightTab = 'comments'
            // P0-6：恢复上次所在章节与光标（只存 localStorage 项目 UI 偏好，不写入项目数据）
            { try { applyWritingPrefsFromSaved(p) } catch { /* ignore */ } }
            // 旧偏好里的整理页选中项（boardChapterId）并入共享选中项：节点还在就沿用，并视为已显式点选过
            if (typeof p.boardChapterId === 'string' && p.boardChapterId && findChapter(S.data.outline || [], p.boardChapterId)) {
              S.ui.selectedChapterId = p.boardChapterId
              S.ui.orgPicked = true
            }
          }
        } catch { /* ignore */ }
      }
      S.transient.panePrefs.outlineWidth = S.ui.outlineWidth
      S.transient.panePrefs.rightWidth = S.ui.rightWidth
      S.ui.leftOpen = S.transient.panePrefs.left
      S.ui.rightOpen = S.transient.panePrefs.right
      // #9 设备级布局优先：开关按组（① 素材 / ②③④）、栏宽按视图；旧格式迁移见 readPaneLayouts()
      S.transient.activePaneLayoutKey = currentPaneLayoutKey()
      const savedLayoutAll = readPaneLayouts()
      const hasLayout = PANE_GROUPS.some(g => {
        const v = savedLayoutAll.open[g]
        return !!v && (typeof v.leftOpen === 'boolean' || typeof v.rightOpen === 'boolean')
      }) || Object.keys(savedLayoutAll.views || {}).length > 0
      if (hasLayout) applyPaneLayout(S.transient.activePaneLayoutKey)
      else {
        // 设备级还没有这一屏的记录：项目级偏好按组兜底，再落一份设备级
        const grp = paneGroupOfKey(S.transient.activePaneLayoutKey)
        const proj = readProjectPaneOpen(grp)
        if (proj) { S.transient.panePrefs.left = proj.left; S.transient.panePrefs.right = proj.right }
        savePaneLayoutSnapshot(S.transient.activePaneLayoutKey)
      }
      // 换了项目 / 重新读了偏好：让窄窗口布局与纸面预算按当前宽度重新判定一次（即使宽度档位没变）
      invalidateNarrowLayout()
      resetPaneBudget()
    }

    function setMode(mode) {
      if (S.ui.mode === mode) return
      if (S.transient.activePaneLayoutKey) saveCurrentPaneLayout(S.transient.activePaneLayoutKey)
      const prevMode = S.ui.mode
      // 离开素材页前存掉右栏未保存草稿（失败草稿仍留在内存里）
      if (prevMode === 'library') flushLibDetailNote()
      // 进出正文视图：换一套三栏，浮层与预览都按新视图重算
      if (mode === 'body' || S.ui.mode === 'body') {
        S.transient.sel = null
        S.transient.preview = null
        closeCitePicker()
        closeSelToolbar()
      }
      S.ui.mode = mode
      saveUiPrefs()
      render()
    }


    function togglePane(which) {
      // AI 写作临时占用右栏时：右栏开关 / 边界把手只收起 AI 面板，不改用户原来的右栏开合偏好
      if (which === 'right' && typeof aiwSlotActive === 'function' && aiwSlotActive()) {
        try { if (typeof aiwClose === 'function') aiwClose() } catch { /* ignore */ }
        return
      }
      // 全屏助手：左右栏开合复用同一对边界把手与 ⌥⌘[ / ⌥⌘]（窄窗由顶条分段切换，不响应栏快捷键）
      if ((which === 'left' || which === 'right') && typeof assistantStudioActive === 'function' && assistantStudioActive()) {
        if (!narrowStudioCols() && typeof assistantStudioToggleCol === 'function') assistantStudioToggleCol(which)
        return
      }
      const wasFocus = !!S.ui.focusMode
      if (which === 'focus') {
        S.ui.focusMode = !S.ui.focusMode
        if (S.ui.focusMode) {
          // #17：进入专注时记住专注前的栏位，退出时原样恢复（不再一律强制展开）
          S.transient.focusPaneSnapshot = { left: S.transient.panePrefs.left, right: S.transient.panePrefs.right, outlineWidth: S.ui.outlineWidth, rightWidth: S.ui.rightWidth }
          S.ui.focusPane = ''
        } else {
          S.ui.focusPane = ''
          if (S.transient.focusPaneSnapshot) {
            S.transient.panePrefs.left = S.transient.focusPaneSnapshot.left
            S.transient.panePrefs.right = S.transient.focusPaneSnapshot.right
            S.ui.outlineWidth = S.transient.focusPaneSnapshot.outlineWidth
            S.ui.rightWidth = S.transient.focusPaneSnapshot.rightWidth
            S.transient.focusPaneSnapshot = null
          }
          S.ui.leftOpen = S.transient.panePrefs.left
          S.ui.rightOpen = S.transient.panePrefs.right
          if (S.ui.mode === 'body') S.ui.bodyPane = S.transient.panePrefs.right
          if (S.ui.mode === 'library') {
            if (S.ui.libTab === 'refs') S.ui.refNavOpen = S.transient.panePrefs.left
            else if (S.ui.libTab === 'notes') S.ui.noteNavOpen = S.transient.panePrefs.left
          }
        }
      } else if (S.ui.focusMode) {
        // #17：专注模式下点轨道 / 边缘把手不再直接退出，而是开合覆盖侧栏；再点一次或 Esc 收起
        S.ui.focusPane = S.ui.focusPane === which ? '' : which
        render()
        return
      } else if (S.ui.mode === 'library' && which === 'left') {
        // 批次 12：素材页左栏统一由 S.ui.leftOpen 驱动（四个页签 + ② 大纲整理页完全一致），旧字段同步仅为兼容旧偏好
        const next = !(S.ui.leftOpen !== false)
        S.ui.leftOpen = next
        // noteNavOpen / refNavOpen 是 ① 素材左栏的旧字段：只在素材组里跟着走，不跨组污染 ② 大纲
        if (currentPaneLayoutKey() === 'lib') {
          S.ui.noteNavOpen = next
          S.ui.refNavOpen = next
        }
        S.transient.panePrefs.left = next
      } else if (which === 'left') {
        S.ui.leftOpen = !S.ui.leftOpen
        S.transient.panePrefs.left = S.ui.leftOpen
      } else if (which === 'right') {
        S.ui.rightOpen = !S.ui.rightOpen
        S.transient.panePrefs.right = S.ui.rightOpen
        if (S.ui.mode === 'body') S.ui.bodyPane = S.ui.rightOpen
      }
      // 手动开关之后，纸面预算不再自动恢复 / 收起这一栏（同一宽度下尊重用户的选择）
      if (which === 'left' || which === 'right') notePaneToggled(which)
      saveUiPrefs()
      if (wasFocus !== !!S.ui.focusMode) { try { focusPlusOnModeChange(!!S.ui.focusMode) } catch { /* ignore */ } }
      render()
    }

    /* —— dropdown menu (closes on outside click / Esc / re-render) —— */

    function closeMenus() {
      if (S.transient.menuCloser) { const c = S.transient.menuCloser; S.transient.menuCloser = null; c() }
      if (typeof assistantDockSessionPopClose === 'function') assistantDockSessionPopClose()
      closeLibFilterPop()
    }

    function openMenu(anchor, items, align) {
      closeMenus()
      const menu = h('div', { class: 'wd-menu', role: 'menu' }, items.map(it => it.divider
        ? h('div', { class: 'wd-menu-sep', role: 'separator' })
        : h('button', {
            class: 'wd-menu-item' + (it.checked ? ' checked' : ''),
            role: 'menuitem',
            disabled: !!it.disabled,
            // 先把焦点还给触发按钮：菜单项马上会被移除，若它打开了弹窗，弹窗关闭时才能把焦点还回触发按钮
            onClick: () => { closeMenus(); try { anchor.focus({ preventScroll: true }) } catch { /* ignore */ } if (it.onClick) it.onClick() },
          },
            it.icon ? ic(it.icon, 14) : null,
            h('span', { class: 'wd-menu-label' }, it.label),
            it.hint ? h('span', { class: 'wd-menu-hint' }, it.hint) : null,
            it.checked ? ic('check', 13) : null,
          )))
      document.body.appendChild(menu)
      const r = anchor.getBoundingClientRect()
      const vh = window.innerHeight || 0
      const vw = window.innerWidth || 0
      const mw = menu.offsetWidth || 200
      const mh = menu.offsetHeight || 0
      const gap = 6
      const below = Math.round(r.bottom + gap)
      // 贴底的触发按钮（页脚 ⋯、列表末项 ⋯）：下方放不下就翻到上方；上下都放不下就夹在视口内并允许滚动
      if (vh && mh && below + mh > vh - 8) {
        if (r.top - gap - mh >= 8) {
          menu.style.bottom = `${Math.round(vh - r.top + gap)}px`
        } else {
          menu.style.top = `${Math.max(8, vh - mh - 8)}px`
          menu.style.maxHeight = `${Math.max(120, vh - 16)}px`
          menu.style.overflowY = 'auto'
        }
      } else {
        menu.style.top = `${below}px`
      }
      if (align === 'left') {
        menu.style.left = `${Math.max(8, Math.min(Math.round(r.left), (vw || window.innerWidth) - mw - 8))}px`
      } else {
        const right = Math.max(8, Math.round(vw - r.right))
        if (vw && right + mw > vw - 8) {
          menu.style.left = `${Math.max(8, Math.min(Math.round(r.right - mw), vw - mw - 8))}px`
        } else {
          menu.style.right = `${right}px`
        }
      }
      anchor.setAttribute('aria-haspopup', 'menu')
      anchor.setAttribute('aria-expanded', 'true')
      const off = e => { if (!menu.contains(e.target) && !anchor.contains(e.target)) closeMenus() }
      // 键盘：Esc 关闭并把焦点还给触发按钮；↑/↓/Home/End 在菜单项间移动；Tab 收起菜单后从触发按钮继续
      const key = e => {
        if (e.key === 'Escape') { closeMenus(); anchor.focus(); return }
        if (e.key === 'Tab') { closeMenus(); anchor.focus(); return }
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return
        const all = [...menu.querySelectorAll('.wd-menu-item:not(:disabled)')]
        if (!all.length) return
        e.preventDefault()
        const i = all.indexOf(document.activeElement)
        const next = e.key === 'Home' ? 0
          : e.key === 'End' ? all.length - 1
          : e.key === 'ArrowDown' ? (i + 1) % all.length
          : (i - 1 + all.length) % all.length
        all[next].focus()
      }
      setTimeout(() => { // 菜单可能已被关掉 / 重开：closeMenus 已移除过监听，这里不能再把监听挂回去
        if (menu.isConnected === false || S.transient.menuCloser !== closer) return
        document.addEventListener('mousedown', off)
        document.addEventListener('keydown', key, true)
      }, 0)
      const closer = () => {
        document.removeEventListener('mousedown', off); document.removeEventListener('keydown', key, true)
        menu.remove(); anchor.setAttribute('aria-expanded', 'false')
      }
      S.transient.menuCloser = closer
      const first = menu.querySelector('.wd-menu-item:not(:disabled)')
      if (first) first.focus()
    }

    /** 顶栏设置按钮：直接打开设置中心，不再用下拉菜单承载全局入口（避免与「更多」重复）。 */
    function renderCornerSettings() {
      return h('button', {
        class: 'wd-iconbtn wd-settings-btn', type: 'button', dataset: { settingsBtn: '1' },
        title: tr('common.settings'), 'aria-label': tr('common.settings'),
        onClick: () => openSettingsPanel(),
      }, ic('settings', 15))
    }

    function renderTopbar() {
      // 文章标题 = 项目名称：完整显示、可就地修改（同步首页项目名）；返回首页由左侧「写作台」按钮承担
      const projSel = renderProjectTitle()

      // 自动保存状态：已保存时不在顶栏常驻圆点（避免被误当成 Zotero 连接状态）；仅在保存中 / 失败时出现。
      const savedot = S.data.project ? renderSaveDot({ compact: true }) : null

      // 四段流程导航（设计稿 §3；现文案为 ① 素材 → ② 大纲 → ③ 章节 → ④ 全文），带派生待办计数
      const modeSwitch = renderSegNav()

      const aiWorkspaceOn = assistantV2Enabled()
      const aiStudioOn = aiWorkspaceOn && typeof assistantStudioActive === 'function' && assistantStudioActive()
      const aiSideOn = aiWorkspaceOn && typeof assistantV2IsOpen === 'function' && assistantV2IsOpen()
      const aiActive = aiStudioOn || aiSideOn
      const aiBusy = aiWorkspaceOn && !aiStudioOn && !!assistantV2State.busy
      const aiBtnTitle = !aiWorkspaceOn ? tr('shell.assistantTitleDrawer')
        : aiStudioOn ? tr('shell.assistantTitleStudioActive')
          : aiSideOn ? tr('shell.assistantTitleSideOpen')
            : tr('shell.assistantTitleSide')
      const aiBtn = S.data.project
        ? h('button', {
            class: 'wd-ai-global-btn' + (aiWorkspaceOn ? ' is-v2' : '') + (aiActive ? ' is-on' : '') + (aiBusy ? ' is-busy' : ''), type: 'button',
            title: aiBtnTitle + (aiBusy ? ' · ' + tr('shell.assistantTitleBusySuffix') : ''),
            'aria-label': aiWorkspaceOn ? tr('shell.assistantLabel') : tr('shell.assistantShort'),
            'aria-pressed': aiWorkspaceOn ? (aiActive ? 'true' : 'false') : null,
            'aria-busy': aiBusy ? 'true' : null,
            dataset: { aiGlobalBtn: '1', aiActive: aiActive ? '1' : '0', aiBusy: aiBusy ? '1' : '0' },
            onClick: e => {
              e.preventDefault()
              if (aiWorkspaceOn) toggleAssistantV2OrDrawer()
              else toggleAiDrawer()
            },
          }, ic('spark', 14), h('span', null, aiWorkspaceOn ? tr('shell.assistantLabel') : 'AI'))
        : null

      // 项目总览：独立于四段步骤条的只读全局入口，放在 AI 助手左侧；窄窗只留图标。
      const overviewBtn = S.data.project
        ? h('button', {
            class: 'wd-ov-trigger', type: 'button', title: tr('shell.overviewTitle'), 'aria-label': tr('shell.overviewTitle'),
            'aria-haspopup': 'dialog', dataset: { overviewBtn: '1' },
            onClick: e => { e.preventDefault(); openProjectOverview() },
          }, ic('bookOpen', 14), h('span', { class: 'wd-ov-trigger-t' }, tr('shell.overview')))
        : null

      const historyBtn = S.data.project
        ? h('button', { class: 'wd-iconbtn', type: 'button', title: tr('shell.historyTitle'), 'aria-label': tr('shell.historyAria'), 'aria-haspopup': 'dialog', 'aria-expanded': String(!!S.ui.historyOpen), dataset: { historyBtn: '1' }, onClick: () => toggleHistory() }, ic('history', 15))
        : null

      // 导出按钮：单击直接打开导出弹窗（范围：整书 / 当前章节 / 所选章节 都在弹窗里切），不再弹多余的下拉菜单。
      // 若历史抽屉正开着，先关掉再开弹窗（避免弹窗叠在抽屉上）。
      const exportBtn = S.data.project
        ? h('button', { class: 'wd-iconbtn', type: 'button', title: tr('shell.exportTitle'), 'aria-label': tr('shell.exportAria'), 'aria-haspopup': 'dialog', dataset: { exportBtn: '1' }, onClick: () => {
            if (S.ui.historyOpen) toggleHistory(false)
            openExportModal({})
          } }, ic('download', 15))
        : null

      // 专注模式按钮已移入 ③ 章节 / ④ 全文 / ② 大纲 的编辑器上工具栏（buildDocTopbar / 规划工具栏），
      // 与文档操作排在一起；顶栏右侧不再混入视图模式按钮。

      // 「更多」只放不常驻顶栏的低频命令；设置与备份统一从齿轮进入，项目设置从设置中心进入。
      const moreItems = []
      if (S.ui.view !== 'project') moreItems.push({ label: tr('shell.refreshProjects'), icon: 'refresh', onClick: () => loadProjects() })
      if (S.data.project) {
        moreItems.push({ label: tr('shell.quickJump'), icon: 'search', onClick: () => openQuickJump('') })
        moreItems.push({ label: tr('shell.bookSearch'), icon: 'search', onClick: () => openBookSearch({ replace: true }) })
        moreItems.push({ divider: true })
        moreItems.push({ label: tr('shell.shortcuts'), icon: 'note', onClick: openShortcutsModal })
        moreItems.push({ divider: true })
      } else {
        moreItems.push({ label: tr('shell.shortcuts'), icon: 'note', onClick: openShortcutsModal })
        moreItems.push({ divider: true })
      }
      moreItems.push({ label: tr('shell.trash'), icon: 'trash', onClick: openTrashModal })
      const moreBtn = h('button', { class: 'wd-iconbtn', type: 'button', title: tr('shell.moreTitle'), 'aria-label': tr('shell.moreAria'), 'aria-haspopup': 'menu', dataset: { moreBtn: '1' }, onClick: e => {
        let anchor = e.currentTarget
        if (S.ui.historyOpen) { toggleHistory(false); anchor = rootEl && rootEl.querySelector('[data-more-btn]') }
        if (anchor) openMenu(anchor, moreItems)
      } }, ic('more', 15))

      // 项目内最左入口是「返回写作台首页」按钮：用左箭头 + 轻胶囊底，区别于首页静态品牌标
      const brandEl = S.data.project
        ? h('button', { class: 'wd-brand wd-brand-home', type: 'button', title: tr('shell.backHomeTitle'), 'aria-label': tr('shell.backHomeAria'), dataset: { brandHome: '1' }, onClick: () => backHome() }, ic('left', 15), h('span', null, tr('shell.brand')))
        : h('div', { class: 'wd-brand' }, ic('logo', 22), h('span', null, tr('shell.brand')))
      return h('header', {
        class: 'wd-topbar',
        onKeyDown: aiActive && typeof assistantStudioTopbarEscape === 'function' ? assistantStudioTopbarEscape : undefined,
      },
        h('div', { class: 'wd-topbar-left' }, brandEl, S.data.project ? projSel : null, savedot),
        h('div', { class: 'wd-topbar-center' }, modeSwitch),
        h('div', { class: 'wd-topbar-right' }, overviewBtn, overviewBtn ? h('span', { class: 'wd-ov-topbar-sep', 'aria-hidden': 'true' }) : null, aiBtn, historyBtn, exportBtn, renderCornerSettings(), moreBtn),
      )
    }

    /** P4 外观：把偏好写到 .wd-app 的 data-* 上（每次整树重绘后由 20-render-root 再调一次）。 */
    function applyAppearance(app) {
      const el = app || (rootEl && rootEl.querySelector('.wd-app'))
      if (!el || !el.dataset) return
      // 纸色（批次 8）：data-paper 直接写生效的纸色 key（xuan/warm/ivory/bamboo/lotus/gujuan/ink/nightblue）；
      // 时段自动：白天宣纸 / 夜间灯下墨；跟随宿主：宿主暗 → 灯下墨、亮 → 宣纸（都在 effectivePaperTheme 里解析）
      const eff = effectivePaperTheme(S.ui.paperTheme)
      const paperKey = (typeof WD_PAPER_THEMES !== 'undefined' && WD_PAPER_THEMES.includes(eff)) ? eff : 'xuan'
      el.dataset.paper = paperKey
      el.dataset.indent = S.ui.firstLineIndent !== false ? '1' : '0'
      el.dataset.grain = S.ui.paperGrain !== false ? '1' : '0'
      try {
        const sp = styleProfileActive()
        el.dataset.tableStyle = (sp && sp.tables && sp.tables.style) || 'grid'
      } catch { el.dataset.tableStyle = 'grid' }
      if (S.ui.paperTheme === 'auto-time' && el.dataset) el.dataset.paperAutoTime = paperKey
      try { applyLocaleDom(el) } catch { /* ignore */ }
    }

    /** 把当前界面语言写到 <html lang> 与根节点 data-wd-lang（样式与测试用）。 */
    function applyLocaleDom(el) {
      const loc = getLocale()
      try { if (typeof document !== 'undefined' && document.documentElement) document.documentElement.lang = loc === 'en' ? 'en' : 'zh-CN' } catch { /* ignore */ }
      const app = el || (rootEl && rootEl.querySelector && rootEl.querySelector('.wd-app'))
      if (app && app.dataset) app.dataset.wdLang = loc
      if (rootEl && rootEl.setAttribute && rootEl.getAttribute('data-wd-lang') !== loc) rootEl.setAttribute('data-wd-lang', loc)
    }

    /** 切换界面语言唯一入口：pref 支持 'auto'（跟随宿主）/ 'zh-CN' / 'en'；返回生效语言并同步 <html lang> / data-wd-lang / 宿主词典版本。 */
    function setUiLanguage(lang, { persist = true, skipHostSync = false } = {}) {
      const pref = lang === 'en' || lang === 'zh-CN' || lang === 'auto' ? lang : 'auto'
      const eff = resolveEffectiveLocale(pref, browserFallbackLocale())
      if (persist) saveAppPrefs({ uiLanguage: pref })
      setLocale(eff)
      applyLocaleDom()
      applyAppearance()
      if (!skipHostSync) { try { syncHostLocaleDictionaries() } catch { /* ignore */ } }
      return eff
    }

    /** 纸面主题（批次 8）：八种纸色（宣纸 / 暖纸 / 象牙白 / 竹青 / 藕荷 / 古卷 / 灯下墨 / 夜读蓝）+ 两种自动模式（跟随宿主 / 时段自动）。 */
    function setPaperTheme(next) {
      const v = WD_PAPER_THEME_VALUES.includes(next) ? next : 'auto'
      if (S.ui.paperTheme === v) return
      S.ui.paperTheme = v
      saveAppPrefs({ paperTheme: v })
      saveUiPrefs()
      applyHostTheme()
      applyAppearance()
      const nameKeys = { xuan: 'paper.xuan', warm: 'paper.warm', ivory: 'paper.ivory', bamboo: 'paper.bamboo', lotus: 'paper.lotus', gujuan: 'paper.gujuan', ink: 'paper.ink', nightblue: 'paper.nightblue' }
      let msg = tr('shell.paperThemeToast', { name: nameKeys[v] ? tr(nameKeys[v]) : tr('paper.followHost') })
      if (v === 'auto-time') {
        msg = isNightHour() ? tr('shell.paperThemeAutoTimeNight') : tr('shell.paperThemeAutoTimeDay')
      }
      toast(msg)
    }

    /** 外观开关（正文首行缩进 / 纸纹）：立即生效，按项目记住。 */
    function setAppearancePref(key, val) {
      if (key !== 'firstLineIndent' && key !== 'paperGrain') return
      S.ui[key] = !!val
      saveAppPrefs({ [key]: !!val })
      saveUiPrefs()
      applyAppearance()
    }

    /** 统一栏头（#9）：标题 + 范围芯片 + 操作；收起/展开左右栏统一由中栏两端的开关负责，栏头不再放折叠箭头。 */
    function renderPaneHeader(opts = {}) {
      const title = opts.title != null ? String(opts.title) : ''
      const scope = opts.scope ? String(opts.scope) : ''
      const titleNode = !title
        ? null
        : (typeof opts.onTitleClick === 'function'
            ? renderPaneTitleBack(title, opts.onTitleClick, { title: opts.titleTitle, className: opts.titleClass })
            : h('span', { class: 'wd-pane-title' + (opts.titleClass ? ' ' + opts.titleClass : ''), title: opts.titleTitle || opts.title }, title))
      return h('div', { class: 'wd-mat-head wd-side-head wd-pane-head-u' + (opts.className ? ' ' + opts.className : '') },
        titleNode,
        scope ? h('span', { class: 'wd-scope-chip', title: opts.scopeTitle || tr('shell.scopeLabel', { scope }) }, scope) : null,
        h('span', { class: 'grow' }),
        opts.meta || null,
        opts.actions || null,
      )
    }

    /** #17：专注模式下可被边缘把手 / 快捷键 / 浮条调出的覆盖侧栏。 */
