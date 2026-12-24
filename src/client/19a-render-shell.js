    /* ───────────────────────── render: shell (topbar / home / workspace) ───────────────────────── */

    /* —— per-project UI prefs (localStorage only, never written into project data) —— */
    function uiPrefsKey(id) { return `writing-desk:ui:${id}` }

    /* 用户显式的面板开关与面板宽度。窄窗口 / 纸面预算的自动收起只改 S.ui.leftOpen / S.ui.rightOpen，不改这里，
       所以切标签页、关引导条等任何 saveUiPrefs() 都不会把「自动收起」写进偏好。 */

    /* #9 设备级布局偏好：左右栏开关四个视图共享一套（一处收起，四视图同步）；栏宽仍按视图各自记忆（保留默认宽度差异）。
       存储格式 { leftOpen, rightOpen, views: { lib: { outlineWidth, rightWidth }, ... } }；
       兼容旧版 { lib: { leftOpen, rightOpen, outlineWidth, rightWidth }, outline: … }：迁移时开关取当前视图的旧值，宽度原样保留。 */
    const PANE_LAYOUT_KEY = 'writing-desk:layout'
    const VIEW_PANE_DEFAULTS = {
      lib:     { outlineWidth: 240, rightWidth: 420 },
      outline: { outlineWidth: 248, rightWidth: 340 },
      write:   { outlineWidth: 260, rightWidth: 320 },
      body:    { outlineWidth: 260, rightWidth: 320 },
    }

    function currentPaneLayoutKey() {
      if (S.ui.mode === 'library') return S.ui.noteView === 'board' ? 'outline' : 'lib'
      if (S.ui.mode === 'body') return 'body'
      return 'write'
    }

    /** 读取布局偏好（已归一化）：leftOpen / rightOpen 是设备级共享开关（未迁移过时可能是 undefined），views 按视图存栏宽。 */
    function readPaneLayouts() {
      let raw = null
      try { raw = JSON.parse(localStorage.getItem(PANE_LAYOUT_KEY) || 'null') } catch { raw = null }
      if (!raw || typeof raw !== 'object') return { leftOpen: undefined, rightOpen: undefined, views: {} }
      if (raw.views && typeof raw.views === 'object') {
        return {
          leftOpen: typeof raw.leftOpen === 'boolean' ? raw.leftOpen : undefined,
          rightOpen: typeof raw.rightOpen === 'boolean' ? raw.rightOpen : undefined,
          views: raw.views,
          legacy: false,
        }
      }
      // 旧格式：四个视图各存一套开关与宽度 → 宽度按视图保留，开关以当前视图（缺则 write / 第一个有数据的视图）作为共享起点
      const views = {}
      for (const k of Object.keys(VIEW_PANE_DEFAULTS)) {
        const v = raw[k]
        if (v && typeof v === 'object') views[k] = { outlineWidth: v.outlineWidth, rightWidth: v.rightWidth }
      }
      const activeKey = S.transient.activePaneLayoutKey
      const baseKey = (activeKey && raw[activeKey] && typeof raw[activeKey] === 'object') ? activeKey
        : (raw.write && typeof raw.write === 'object' ? 'write' : (Object.keys(views)[0] || ''))
      const base = baseKey ? raw[baseKey] : null
      return {
        leftOpen: base ? base.leftOpen !== false : undefined,
        rightOpen: base ? base.rightOpen !== false : undefined,
        views,
        legacy: true,
      }
    }

    /** 写入布局偏好：开关取 panePrefs（用户意图，不被临时自动收起污染），宽度记到当前视图名下。 */
    function writePaneLayouts(views) {
      try {
        localStorage.setItem(PANE_LAYOUT_KEY, JSON.stringify({
          leftOpen: S.transient.panePrefs.left !== false,
          rightOpen: S.transient.panePrefs.right !== false,
          views: views || {},
        }))
      } catch { /* ignore */ }
    }

    function savePaneLayoutSnapshot(key) {
      if (!key) return
      const store = readPaneLayouts()
      const views = Object.assign({}, store.views)
      views[key] = { outlineWidth: S.ui.outlineWidth, rightWidth: S.ui.rightWidth }
      writePaneLayouts(views)
    }

    function applyPaneLayout(key) {
      const def = VIEW_PANE_DEFAULTS[key] || VIEW_PANE_DEFAULTS.write
      const store = readPaneLayouts()
      const saved = store.views[key] || {}
      const lw = typeof saved.outlineWidth === 'number' && isFinite(saved.outlineWidth) ? clampPaneWidth('left', saved.outlineWidth) : def.outlineWidth
      const rw = typeof saved.rightWidth === 'number' && isFinite(saved.rightWidth) ? clampPaneWidth('right', saved.rightWidth) : def.rightWidth
      // 开关四视图共享：设备级已有共享值就直接用；首次从旧格式迁移用迁移出的旧当前视图值；都没有才沿用项目旧偏好
      const lo = typeof store.leftOpen === 'boolean' ? store.leftOpen : (S.transient.panePrefs ? S.transient.panePrefs.left !== false : true)
      const ro = typeof store.rightOpen === 'boolean' ? store.rightOpen : (S.transient.panePrefs ? S.transient.panePrefs.right !== false : true)
      S.transient.panePrefs = { left: lo, right: ro, outlineWidth: lw, rightWidth: rw }
      S.ui.outlineWidth = lw
      S.ui.rightWidth = rw
      S.ui.leftOpen = lo
      S.ui.rightOpen = ro
      // 旧格式迁移或缺失共享开关：把归一化后的共享开关写回存储，之后切视图不再重新从旧按键推导
      if (store.legacy || typeof store.leftOpen !== 'boolean' || typeof store.rightOpen !== 'boolean') writePaneLayouts(Object.assign({}, store.views))
      if (key === 'lib') {
        S.ui.noteNavOpen = lo
        S.ui.refNavOpen = lo
      } else if (key === 'body') {
        S.ui.bodyPane = ro
      }
      resetPaneBudget()
    }

    function saveCurrentPaneLayout(key) {
      if (!key) return
      savePaneLayoutSnapshot(key)
    }

    /** 切换视图时把上一视图的栏宽收好，再载入目标视图的栏宽；左右栏开关四视图共享，不随视图改写。 */
    function syncPaneLayoutForView(force) {
      const key = currentPaneLayoutKey()
      if (!force && S.transient.activePaneLayoutKey === key) return false
      if (S.transient.activePaneLayoutKey && S.transient.activePaneLayoutKey !== key) saveCurrentPaneLayout(S.transient.activePaneLayoutKey)
      S.transient.activePaneLayoutKey = key
      applyPaneLayout(key)
      return true
    }

    function saveUiPrefs() {
      if (!S.data.project) return
      if (S.transient.activePaneLayoutKey) saveCurrentPaneLayout(S.transient.activePaneLayoutKey)
      try {
        localStorage.setItem(uiPrefsKey(S.data.project.id), JSON.stringify({
          mode: S.ui.mode, libTab: S.ui.libTab, bodyPane: S.ui.bodyPane !== false, leftOpen: S.transient.panePrefs.left, rightOpen: S.transient.panePrefs.right, focusMode: S.ui.focusMode,
          nextStepDismissed: S.ui.nextStepDismissed === true,
          helperOpen: S.ui.helperOpen === true,
          dockNote: S.ui.dockNote || null,
          rightWidth: S.ui.rightWidth,
          outlineWidth: S.ui.outlineWidth,
          paperTheme: WD_PAPER_THEME_VALUES.includes(S.ui.paperTheme) ? S.ui.paperTheme : 'auto',
          firstLineIndent: S.ui.firstLineIndent !== false,
          paperGrain: S.ui.paperGrain !== false,
          noteView: S.ui.noteView === 'board' ? 'board' : 'list',
          noteNavOpen: S.ui.noteNavOpen !== false,
          refNavOpen: S.ui.refNavOpen !== false,
          boardHideUsed: S.ui.boardHideUsed === true,
          boardRightTab: S.ui.boardRightTab === 'annos' ? 'annos' : S.ui.boardRightTab === 'chats' ? 'chats' : 'notes',
          orgPicked: S.ui.orgPicked === true,
          matTab: ['refs', 'comments', 'ai'].includes(S.ui.matTab) ? S.ui.matTab : 'plan',
          bodyRightTab: S.ui.bodyRightTab === 'comments' ? 'comments' : S.ui.bodyRightTab === 'refs' ? 'refs' : S.ui.bodyRightTab === 'checks' ? 'checks' : 'comments',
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
      S.ui.dockNote = null
      S.ui.rightWidth = PANE_LIMITS.right.def
      S.ui.outlineWidth = PANE_LIMITS.left.def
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
      S.ui.boardHideUsed = false
      S.ui.boardRightTab = 'notes'
      S.ui.boardAnnoFilter = ''
      S.ui.boardAnnoSource = ''
      S.ui.boardAnnoColor = ''
      S.ui.boardChatFilter = ''
      S.ui.boardChatScope = 'all'
      S.ui.orgPicked = false
      S.ui.matTab = 'plan'
      S.ui.bodyRightTab = 'comments'
      S.transient.activeCommentId = null
      if (S.data.project) {
        try {
          const p = JSON.parse(localStorage.getItem(uiPrefsKey(S.data.project.id)) || 'null')
          if (p && typeof p === 'object') {
            if (p.mode === 'library' || p.mode === 'body') S.ui.mode = p.mode
            if (p.bodyPane === false) S.ui.bodyPane = false
            if (['notes', 'annos', 'refs', 'chats'].includes(p.libTab)) S.ui.libTab = p.libTab   // 四页签：笔记 / 批注 / 文献 / 对话
            if (p.leftOpen === false) S.transient.panePrefs.left = false
            if (p.rightOpen === false) S.transient.panePrefs.right = false
            if (p.focusMode === true) S.ui.focusMode = true
            if (p.nextStepDismissed === true) S.ui.nextStepDismissed = true
            if (p.helperOpen === true) S.ui.helperOpen = true
            if (typeof p.dockNote === 'string' && p.dockNote) S.ui.dockNote = p.dockNote
            if (typeof p.rightWidth === 'number' && isFinite(p.rightWidth)) S.ui.rightWidth = clampPaneWidth('right', p.rightWidth)
            if (typeof p.outlineWidth === 'number' && isFinite(p.outlineWidth)) S.ui.outlineWidth = clampPaneWidth('left', p.outlineWidth)
            if (!hasAppPref('paperTheme') && WD_PAPER_THEME_VALUES.includes(p.paperTheme)) { S.ui.paperTheme = p.paperTheme; saveAppPrefs({ paperTheme: p.paperTheme }) }
            if (!hasAppPref('firstLineIndent') && p.firstLineIndent === false) { S.ui.firstLineIndent = false; saveAppPrefs({ firstLineIndent: false }) }
            if (!hasAppPref('paperGrain') && p.paperGrain === false) { S.ui.paperGrain = false; saveAppPrefs({ paperGrain: false }) }
            if (p.noteView === 'board' || p.noteView === 'list') S.ui.noteView = p.noteView
            if (p.noteNavOpen === false || p.refNavOpen === false) { S.ui.noteNavOpen = false; S.ui.refNavOpen = false; S.ui.leftOpen = false; if (S.transient.panePrefs) S.transient.panePrefs.left = false }
            if (p.boardHideUsed === true) S.ui.boardHideUsed = true
            if (p.boardRightTab === 'notes' || p.boardRightTab === 'annos' || p.boardRightTab === 'chats') S.ui.boardRightTab = p.boardRightTab
            if (p.orgPicked === true) S.ui.orgPicked = true
            // 旧偏好里的 notes 页签已并入「规划」页
            if (p.matTab === 'refs' || p.matTab === 'comments' || p.matTab === 'ai') S.ui.matTab = p.matTab
            else if (p.matTab === 'plan' || p.matTab === 'notes') S.ui.matTab = 'plan'
            if (p.bodyRightTab === 'comments' || p.bodyRightTab === 'refs' || p.bodyRightTab === 'checks') S.ui.bodyRightTab = p.bodyRightTab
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
      // #9 设备级布局优先：左右栏开关四视图共享（设备级），栏宽按视图；旧格式迁移见 readPaneLayouts()
      S.transient.activePaneLayoutKey = currentPaneLayoutKey()
      const savedLayoutAll = readPaneLayouts()
      const hasLayout = typeof savedLayoutAll.leftOpen === 'boolean' || typeof savedLayoutAll.rightOpen === 'boolean' || Object.keys(savedLayoutAll.views || {}).length > 0
      if (hasLayout) applyPaneLayout(S.transient.activePaneLayoutKey)
      else savePaneLayoutSnapshot(S.transient.activePaneLayoutKey)
      // 换了项目 / 重新读了偏好：让窄窗口布局与纸面预算按当前宽度重新判定一次（即使宽度档位没变）
      invalidateNarrowLayout()
      resetPaneBudget()
    }

    function setMode(mode) {
      if (S.ui.mode === mode) return
      if (S.transient.activePaneLayoutKey) saveCurrentPaneLayout(S.transient.activePaneLayoutKey)
      const prevMode = S.ui.mode, hadPeek = S.transient.peek, hadDock = !!(S.ui.dockNote || S.ui.dockChat)
      S.transient.peek = null
      // 离开素材页前存掉右栏未保存草稿（失败草稿仍留在内存里）；离开 ③ 章节时清掉速读 / 停靠占用的详情槽位（有草稿先存完）
      if (prevMode === 'library') flushLibDetailNote(); if (prevMode === 'write' && (hadPeek || hadDock)) releaseWriteDetailOnLeave(hadPeek)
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
        S.ui.noteNavOpen = next
        S.ui.refNavOpen = next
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
      applyI18nDom(menu)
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
        title: tr('设置'), 'aria-label': tr('设置'),
        onClick: () => openSettingsPanel(),
      }, ic('settings', 15))
    }

    function renderTopbar() {
      // 文章标题 = 项目名称：完整显示、可就地修改（同步首页项目名）；切换项目收进标题右侧的小箭头菜单
      const projSel = renderProjectTitle()

      // 保存状态用一枚圆点表达（绿 = 已保存 · 橙 = 保存中 · 红 = 失败），时间与说明只在悬停提示里；失败时才带文字。
      // ① 素材 / ② 大纲 / ③ 章节 / ④ 全文 统一放在顶栏，位置保持一致
      const savedot = S.data.project ? renderSaveDot({ compact: true }) : null

      // 四段流程导航（设计稿 §3；现文案为 ① 素材 → ② 大纲 → ③ 章节 → ④ 全文），带派生待办计数
      const modeSwitch = renderSegNav()

      const aiWorkspaceOn = assistantV2Enabled()
      const aiBtn = S.data.project
        ? h('button', {
            class: 'wd-ai-global-btn' + (aiWorkspaceOn ? ' is-v2' : ''), type: 'button',
            title: aiWorkspaceOn ? tr('助手（⌥⌘A）· 项目级工作区') : tr('AI 助手（⌥⌘A）· 当前视图上下文'),
            'aria-label': aiWorkspaceOn ? tr('助手') : tr('AI 助手'), dataset: { aiGlobalBtn: '1' },
            onClick: e => {
              e.preventDefault()
              if (aiWorkspaceOn) toggleAssistantV2()
              else toggleAiDrawer()
            },
          }, ic('spark', 14), h('span', null, aiWorkspaceOn ? tr('助手') : 'AI'))
        : null

      const historyBtn = S.data.project
        ? h('button', { class: 'wd-iconbtn', type: 'button', title: tr('提交历史（对比 / 恢复）'), 'aria-label': tr('提交历史'), 'aria-haspopup': 'dialog', 'aria-expanded': String(!!S.ui.historyOpen), dataset: { historyBtn: '1' }, onClick: () => toggleHistory() }, ic('history', 15))
        : null

      // 导出按钮：单击直接打开导出弹窗（范围：整书 / 当前章节 / 所选章节 都在弹窗里切），不再弹多余的下拉菜单。
      // 若历史抽屉正开着，先关掉再开弹窗（避免弹窗叠在抽屉上）。
      const exportBtn = S.data.project
        ? h('button', { class: 'wd-iconbtn', type: 'button', title: tr('导出（范围 / 预览 / 格式）'), 'aria-label': tr('导出'), 'aria-haspopup': 'dialog', dataset: { exportBtn: '1' }, onClick: () => {
            if (S.ui.historyOpen) toggleHistory(false)
            openExportModal({})
          } }, ic('download', 15))
        : null

      // 专注模式按钮已移入 ③ 章节 / ④ 全文 / ② 大纲 的编辑器上工具栏（buildDocTopbar / 规划工具栏），
      // 与文档操作排在一起；顶栏右侧不再混入视图模式按钮。

      // 「更多」只放不常驻顶栏的低频命令；设置与备份统一从齿轮进入，项目设置从设置中心进入。
      const moreItems = []
      if (S.ui.view !== 'project') moreItems.push({ label: tr('刷新项目列表'), icon: 'refresh', onClick: () => loadProjects() })
      if (S.data.project) {
        moreItems.push({ label: tr('快速跳转 / 命令…（⌥⌘K）'), icon: 'search', onClick: () => openQuickJump('') })
        moreItems.push({ divider: true })
        moreItems.push({ label: tr('快捷键一览'), icon: 'note', onClick: openShortcutsModal })
        moreItems.push({ divider: true })
      } else {
        moreItems.push({ label: tr('快捷键一览'), icon: 'note', onClick: openShortcutsModal })
        moreItems.push({ divider: true })
      }
      moreItems.push({ label: tr('回收站'), icon: 'trash', onClick: openTrashModal })
      const moreBtn = h('button', { class: 'wd-iconbtn', type: 'button', title: tr('更多（快速跳转 / 快捷键 / 回收站）'), 'aria-label': tr('更多'), 'aria-haspopup': 'menu', dataset: { moreBtn: '1' }, onClick: e => {
        let anchor = e.currentTarget
        if (S.ui.historyOpen) { toggleHistory(false); anchor = rootEl && rootEl.querySelector('[data-more-btn]') }
        if (anchor) openMenu(anchor, moreItems)
      } }, ic('more', 15))

      const brandInner = [ic('logo', 22), h('span', null, tr('写作台'))]
      const brandEl = S.data.project
        ? h('button', { class: 'wd-brand wd-brand-home', type: 'button', title: tr('返回写作台首页（项目列表）'), 'aria-label': tr('返回写作台首页'), onClick: () => backHome() }, ...brandInner)
        : h('div', { class: 'wd-brand' }, ...brandInner)
      return h('header', { class: 'wd-topbar' },
        h('div', { class: 'wd-topbar-left' }, brandEl, S.data.project ? projSel : null, savedot),
        h('div', { class: 'wd-topbar-center' }, modeSwitch),
        h('div', { class: 'wd-topbar-right' }, aiBtn, historyBtn, exportBtn, renderCornerSettings(), moreBtn),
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

    /** 切换界面语言的唯一入口：写运行时 + HTML 标记 + 外观属性；persist=false 时用于启动恢复（不回落偏好）。 */
    function setUiLanguage(lang, { persist = true } = {}) {
      const v = normalizeLocale(lang)
      if (persist) saveAppPrefs({ uiLanguage: v })
      setLocale(v)
      applyLocaleDom()
      applyAppearance()
      return v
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
      const names = { xuan: '宣纸', warm: '暖纸', ivory: '象牙白', bamboo: '竹青', lotus: '藕荷', gujuan: '古卷', ink: '灯下墨', nightblue: '夜读蓝' }
      let msg = names[v] ? '纸面主题：' + names[v] : '纸面主题：跟随宿主'
      if (v === 'auto-time') {
        const night = isNightHour()
        msg = night ? '纸面主题：时段自动 · 现在夜间，用灯下墨（06:00 起回到宣纸）' : '纸面主题：时段自动 · 现在白天，用宣纸（18:00 起转入灯下墨）'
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

    /** 批次 12：所有左右栏共用的收起/展开按钮（方向箭头：左栏 ‹ 收起、右栏 › 收起；展开时箭头反向）。 */
    function renderPaneCollapseBtn(side, opts = {}) {
      const isLeft = side === 'left'
      const key = isLeft ? '[' : ']'
      const label = opts.label || (isLeft ? '收起左栏' : '收起右栏')
      const title = opts.expand ? `展开${label.replace(/^收起/, '').replace(/^展开/, '') || (isLeft ? '左栏' : '右栏')}（⌥⌘${key}）` : `${label}（⌥⌘${key}）`
      const icon = opts.expand ? (isLeft ? 'right' : 'left') : (isLeft ? 'left' : 'right')
      const ds = {}
      if (opts.closeKey) ds.paneClose = opts.closeKey
      if (opts.expand) ds.paneExpand = side
      return h('button', {
        class: 'wd-iconbtn wd-pane-close wd-pane-collapse' + (opts.expand ? ' wd-pane-expand' : '') + (opts.className ? ' ' + opts.className : ''),
        type: 'button', title, 'aria-label': opts.expand ? `展开${isLeft ? '左栏' : '右栏'}` : (label || (isLeft ? '收起左栏' : '收起右栏')),
        dataset: ds,
        onClick: e => { if (e && e.stopPropagation) e.stopPropagation(); if (typeof opts.onClick === 'function') opts.onClick(e); else togglePane(side) },
      }, ic(icon, 14))
    }

    /** 统一栏头（#9 / 批次 12）：标题 + 范围芯片 + 操作 + 方向箭头收起按钮（所有栏共用同一组件）。 */
    function renderPaneHeader(opts = {}) {
      const title = opts.title != null ? String(opts.title) : ''
      const scope = opts.scope ? String(opts.scope) : ''
      const side = opts.side || (opts.closeKey === 'lib-left' ? 'left' : (opts.closeKey === 'lib-right' ? 'right' : null))
      const hasClose = !!(opts.onClose || side)
      return h('div', { class: 'wd-mat-head wd-side-head wd-pane-head-u' + (opts.className ? ' ' + opts.className : '') },
        title ? h('span', { class: 'wd-pane-title' + (opts.titleClass ? ' ' + opts.titleClass : ''), title: opts.titleTitle || opts.title }, title) : null,
        scope ? h('span', { class: 'wd-scope-chip', title: opts.scopeTitle || ('范围：' + scope) }, scope) : null,
        opts.meta || null,
        h('span', { class: 'grow' }),
        opts.actions || null,
        hasClose
          ? (side ? renderPaneCollapseBtn(side, {
              label: opts.closeTitle || (side === 'left' ? '收起左栏' : '收起右栏'),
              closeKey: opts.closeKey, className: opts.closeClass, onClick: opts.onClose,
            }) : h('button', {
              class: 'wd-iconbtn wd-pane-close' + (opts.closeClass ? ' ' + opts.closeClass : ''), type: 'button',
              title: opts.closeTitle || '收起面板', 'aria-label': opts.closeTitle || '收起面板',
              dataset: { paneClose: opts.closeKey || '1' },
              onClick: opts.onClose,
            }, ic('close', 13)))
          : null,
      )
    }

    /** 批次 12：统一竖轨（收起后的展开条）——顶部箭头 + 竖排名称，点击展开；素材页可在后面追加类别图标。
     *  整条竖轨任意位置都可点击展开（类别图标自己处理点击，不触发展开）。 */
    function renderRail(side, label, opts = {}) {
      const txt = label || (side === 'left' ? tr('大纲') : tr('材料'))
      const name = opts.name || (side === 'left'
        ? (txt === '分类' ? '分类目录' : txt === '素材' ? '素材导航' : '章节大纲')
        : (txt === '检查' ? '全稿检查' : txt === '大纲' ? '章节大纲' : txt === '笔记' ? '笔记详情' : txt === '文献' ? '文献详情' : txt === '批注' ? '批注详情' : txt === '对话' ? '对话详情' : '本节资料板'))
      const expand = () => togglePane(side)
      return h('div', {
        class: 'wd-rail wd-rail-u' + (opts.className ? ' ' + opts.className : ''), dataset: { paneRail: side },
        role: 'navigation', 'aria-label': name,
        onClick: e => {
          const t = e && e.target
          if (t && t.closest && t.closest('.wd-rail-cat')) return
          expand()
        },
      },
        h('button', {
          class: 'wd-rail-expand', type: 'button',
          title: '展开' + name + '（⌥⌘' + (side === 'left' ? '[' : ']') + '）',
          'aria-label': '展开' + name,
          onClick: e => { if (e && e.stopPropagation) e.stopPropagation(); expand() },
        }, ic(side === 'left' ? 'right' : 'left', 13), h('span', { class: 'wd-rail-t' }, txt)),
        opts.icons || null,
      )
    }

    /** #17：专注模式下可被边缘把手 / 快捷键 / 浮条调出的覆盖侧栏。 */
