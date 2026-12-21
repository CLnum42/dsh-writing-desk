    /* ───────────────────────── render: shell (topbar / home / workspace) ───────────────────────── */

    /* —— per-project UI prefs (localStorage only, never written into project data) —— */
    function uiPrefsKey(id) { return `writing-desk:ui:${id}` }

    /* 用户显式的面板开关与面板宽度。窄窗口 / 纸面预算的自动收起只改 S.ui.leftOpen / S.ui.rightOpen，不改这里，
       所以切标签页、关引导条等任何 saveUiPrefs() 都不会把「自动收起」写进偏好。 */
    let panePrefs = { left: true, right: true, outlineWidth: 260, rightWidth: 320 }

    /* #9 设备级布局偏好：四个视图各记一套开关 / 宽度；保留各自默认宽度差异。 */
    const PANE_LAYOUT_KEY = 'writing-desk:layout'
    const VIEW_PANE_DEFAULTS = {
      lib:     { leftOpen: true, rightOpen: true, outlineWidth: 240, rightWidth: 420 },
      outline: { leftOpen: true, rightOpen: true, outlineWidth: 248, rightWidth: 340 },
      write:   { leftOpen: true, rightOpen: true, outlineWidth: 260, rightWidth: 320 },
      body:    { leftOpen: true, rightOpen: true, outlineWidth: 260, rightWidth: 320 },
    }
    let activePaneLayoutKey = ''

    function currentPaneLayoutKey() {
      if (S.ui.mode === 'library') return S.ui.noteView === 'board' ? 'outline' : 'lib'
      if (S.ui.mode === 'body') return 'body'
      return 'write'
    }

    function readPaneLayouts() {
      try {
        const raw = JSON.parse(localStorage.getItem(PANE_LAYOUT_KEY) || 'null')
        return raw && typeof raw === 'object' ? raw : {}
      } catch { return {} }
    }

    function savePaneLayoutSnapshot(key) {
      if (!key) return
      const all = readPaneLayouts()
      all[key] = {
        leftOpen: panePrefs.left !== false,
        rightOpen: panePrefs.right !== false,
        outlineWidth: S.ui.outlineWidth,
        rightWidth: S.ui.rightWidth,
      }
      try { localStorage.setItem(PANE_LAYOUT_KEY, JSON.stringify(all)) } catch { /* ignore */ }
    }

    function applyPaneLayout(key) {
      const def = VIEW_PANE_DEFAULTS[key] || VIEW_PANE_DEFAULTS.write
      const saved = readPaneLayouts()[key] || {}
      const lw = typeof saved.outlineWidth === 'number' && isFinite(saved.outlineWidth) ? clampPaneWidth('left', saved.outlineWidth) : def.outlineWidth
      const rw = typeof saved.rightWidth === 'number' && isFinite(saved.rightWidth) ? clampPaneWidth('right', saved.rightWidth) : def.rightWidth
      const lo = saved.leftOpen !== false
      const ro = saved.rightOpen !== false
      panePrefs = { left: lo, right: ro, outlineWidth: lw, rightWidth: rw }
      S.ui.outlineWidth = lw
      S.ui.rightWidth = rw
      S.ui.leftOpen = lo
      S.ui.rightOpen = ro
      if (key === 'lib') {
        S.ui.noteNavOpen = lo
        S.ui.refNavOpen = lo
      } else if (key === 'outline') {
        S.ui.leftOpen = lo
        S.ui.rightOpen = ro
      } else if (key === 'body') {
        S.ui.bodyPane = ro
      }
      if (typeof resetPaneBudget === 'function') resetPaneBudget()
    }

    function saveCurrentPaneLayout(key) {
      if (!key) return
      if (key === 'lib') {
        // ① 素材：当前页签的左栏开关作为本视图的左栏偏好
        if (S.ui.libTab === 'refs') panePrefs.left = S.ui.refNavOpen !== false
        else if (S.ui.libTab === 'annos') panePrefs.left = S.ui.leftOpen !== false
        else panePrefs.left = S.ui.noteNavOpen !== false
      }
      savePaneLayoutSnapshot(key)
    }

    /** 切换视图时把上一视图的开关/宽度收好，再载入目标视图的布局偏好。 */
    function syncPaneLayoutForView(force) {
      const key = currentPaneLayoutKey()
      if (!force && activePaneLayoutKey === key) return false
      if (activePaneLayoutKey && activePaneLayoutKey !== key) saveCurrentPaneLayout(activePaneLayoutKey)
      activePaneLayoutKey = key
      applyPaneLayout(key)
      return true
    }

    function saveUiPrefs() {
      if (!S.data.project) return
      if (activePaneLayoutKey) saveCurrentPaneLayout(activePaneLayoutKey)
      try {
        localStorage.setItem(uiPrefsKey(S.data.project.id), JSON.stringify({
          mode: S.ui.mode, libTab: S.ui.libTab, bodyPane: S.ui.bodyPane !== false, leftOpen: panePrefs.left, rightOpen: panePrefs.right, focusMode: S.ui.focusMode,
          nextStepDismissed: S.ui.nextStepDismissed === true,
          helperOpen: S.ui.helperOpen === true,
          dockNote: S.ui.dockNote || null,
          rightWidth: S.ui.rightWidth,
          outlineWidth: S.ui.outlineWidth,
          paperTheme: ['warm', 'xuan', 'ink', 'auto-time'].includes(S.ui.paperTheme) ? S.ui.paperTheme : 'auto',
          firstLineIndent: S.ui.firstLineIndent !== false,
          paperGrain: S.ui.paperGrain !== false,
          noteView: S.ui.noteView === 'board' ? 'board' : 'list',
          noteNavOpen: S.ui.noteNavOpen !== false,
          refNavOpen: S.ui.refNavOpen !== false,
          boardHideUsed: S.ui.boardHideUsed === true,
          orgPicked: S.ui.orgPicked === true,
          orgTab: S.ui.orgTab === 'notes' ? 'notes' : 'plan',
          matTab: ['refs', 'comments', 'ai'].includes(S.ui.matTab) ? S.ui.matTab : 'plan',
          bodyRightTab: S.ui.bodyRightTab === 'comments' ? 'comments' : S.ui.bodyRightTab === 'refs' ? 'refs' : 'checks',
        }))
      } catch { /* ignore */ }
    }

    function loadUiPrefs() {
      S.ui.mode = 'write'
      S.ui.libTab = 'notes'
      panePrefs = { left: true, right: true, outlineWidth: PANE_LIMITS.left.def, rightWidth: PANE_LIMITS.right.def }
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
      S.ui.orgPicked = false
      S.ui.matTab = 'plan'
      S.ui.bodyRightTab = 'checks'
      S.transient.activeCommentId = null
      S.ui.orgTab = 'plan'
      if (S.data.project) {
        try {
          const p = JSON.parse(localStorage.getItem(uiPrefsKey(S.data.project.id)) || 'null')
          if (p && typeof p === 'object') {
            if (p.mode === 'library' || p.mode === 'body') S.ui.mode = p.mode
            if (p.bodyPane === false) S.ui.bodyPane = false
            if (['notes', 'annos', 'refs'].includes(p.libTab)) S.ui.libTab = p.libTab   // 旧偏好里的 'files' 落回「笔记」
            if (p.leftOpen === false) panePrefs.left = false
            if (p.rightOpen === false) panePrefs.right = false
            if (p.focusMode === true) S.ui.focusMode = true
            if (p.nextStepDismissed === true) S.ui.nextStepDismissed = true
            if (p.helperOpen === true) S.ui.helperOpen = true
            if (typeof p.dockNote === 'string' && p.dockNote) S.ui.dockNote = p.dockNote
            if (typeof p.rightWidth === 'number' && isFinite(p.rightWidth)) S.ui.rightWidth = clampPaneWidth('right', p.rightWidth)
            if (typeof p.outlineWidth === 'number' && isFinite(p.outlineWidth)) S.ui.outlineWidth = clampPaneWidth('left', p.outlineWidth)
            if (!hasAppPref('paperTheme') && ['auto', 'warm', 'xuan', 'ink', 'auto-time'].includes(p.paperTheme)) { S.ui.paperTheme = p.paperTheme; saveAppPrefs({ paperTheme: p.paperTheme }) }
            if (!hasAppPref('firstLineIndent') && p.firstLineIndent === false) { S.ui.firstLineIndent = false; saveAppPrefs({ firstLineIndent: false }) }
            if (!hasAppPref('paperGrain') && p.paperGrain === false) { S.ui.paperGrain = false; saveAppPrefs({ paperGrain: false }) }
            if (p.noteView === 'board' || p.noteView === 'list') S.ui.noteView = p.noteView
            if (p.noteNavOpen === false) S.ui.noteNavOpen = false
            if (p.refNavOpen === false) S.ui.refNavOpen = false
            if (p.boardHideUsed === true) S.ui.boardHideUsed = true
            if (p.orgPicked === true) S.ui.orgPicked = true
            if (p.orgTab === 'notes' || p.orgTab === 'plan') S.ui.orgTab = p.orgTab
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
      panePrefs.outlineWidth = S.ui.outlineWidth
      panePrefs.rightWidth = S.ui.rightWidth
      S.ui.leftOpen = panePrefs.left
      S.ui.rightOpen = panePrefs.right
      // #9 设备级布局优先：若该视图已有保存，覆盖旧项目偏好；否则沿用旧偏好作为迁移基线
      activePaneLayoutKey = currentPaneLayoutKey()
      const savedLayoutAll = readPaneLayouts()
      if (savedLayoutAll[activePaneLayoutKey]) applyPaneLayout(activePaneLayoutKey)
      else savePaneLayoutSnapshot(activePaneLayoutKey)
      // 换了项目 / 重新读了偏好：让窄窗口布局与纸面预算按当前宽度重新判定一次（即使宽度档位没变）
      invalidateNarrowLayout()
      resetPaneBudget()
    }

    function setMode(mode) {
      if (S.ui.mode === mode) return
      if (activePaneLayoutKey) saveCurrentPaneLayout(activePaneLayoutKey)
      S.transient.peek = null
      // 离开素材页前把右栏未保存的笔记草稿存掉（失败会 toast，草稿仍留在内存里，切回来还在）
      if (S.ui.mode === 'library') flushLibDetailNote()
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

    let focusPaneSnapshot = null

    function togglePane(which) {
      const wasFocus = !!S.ui.focusMode
      if (which === 'focus') {
        S.ui.focusMode = !S.ui.focusMode
        if (S.ui.focusMode) {
          // #17：进入专注时记住专注前的栏位，退出时原样恢复（不再一律强制展开）
          focusPaneSnapshot = { left: panePrefs.left, right: panePrefs.right, outlineWidth: S.ui.outlineWidth, rightWidth: S.ui.rightWidth }
          S.ui.focusPane = ''
        } else {
          S.ui.focusPane = ''
          if (focusPaneSnapshot) {
            panePrefs.left = focusPaneSnapshot.left
            panePrefs.right = focusPaneSnapshot.right
            S.ui.outlineWidth = focusPaneSnapshot.outlineWidth
            S.ui.rightWidth = focusPaneSnapshot.rightWidth
            focusPaneSnapshot = null
          }
          S.ui.leftOpen = panePrefs.left
          S.ui.rightOpen = panePrefs.right
          if (S.ui.mode === 'body') S.ui.bodyPane = panePrefs.right
          if (S.ui.mode === 'library') {
            if (S.ui.libTab === 'refs') S.ui.refNavOpen = panePrefs.left
            else if (S.ui.libTab === 'notes') S.ui.noteNavOpen = panePrefs.left
          }
        }
      } else if (S.ui.focusMode) {
        // #17：专注模式下点轨道 / 边缘把手不再直接退出，而是开合覆盖侧栏；再点一次或 Esc 收起
        S.ui.focusPane = S.ui.focusPane === which ? '' : which
        render()
        return
      } else if (S.ui.mode === 'library' && S.ui.noteView !== 'board' && which === 'left') {
        const next = !(S.ui.leftOpen !== false)
        S.ui.leftOpen = next
        panePrefs.left = next
        if (S.ui.libTab === 'refs') S.ui.refNavOpen = next
        else if (S.ui.libTab === 'notes') S.ui.noteNavOpen = next
      } else if (which === 'left') {
        S.ui.leftOpen = !S.ui.leftOpen
        panePrefs.left = S.ui.leftOpen
      } else if (which === 'right') {
        S.ui.rightOpen = !S.ui.rightOpen
        panePrefs.right = S.ui.rightOpen
        if (S.ui.mode === 'body') S.ui.bodyPane = S.ui.rightOpen
      }
      // 手动开关之后，纸面预算不再自动恢复 / 收起这一栏（同一宽度下尊重用户的选择）
      if (which === 'left' || which === 'right') notePaneToggled(which)
      saveUiPrefs()
      if (wasFocus !== !!S.ui.focusMode && typeof focusPlusOnModeChange === 'function') { try { focusPlusOnModeChange(!!S.ui.focusMode) } catch { /* ignore */ } }
      render()
    }

    /* —— dropdown menu (closes on outside click / Esc / re-render) —— */
    let menuCloser = null

    function closeMenus() {
      if (menuCloser) { const c = menuCloser; menuCloser = null; c() }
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
      setTimeout(() => {
        document.addEventListener('mousedown', off)
        document.addEventListener('keydown', key, true)
      }, 0)
      menuCloser = () => {
        document.removeEventListener('mousedown', off)
        document.removeEventListener('keydown', key, true)
        menu.remove()
        anchor.setAttribute('aria-expanded', 'false')
      }
      const first = menu.querySelector('.wd-menu-item:not(:disabled)')
      if (first) first.focus()
    }

    function buildModelSelect() {
      const modelSel = h('select', { class: 'wd-select wd-model-select', title: 'AI 模型（用于生成与修订）' },
        h('option', { value: '' }, S.data.models.length ? '选择模型…' : '无可用模型'),
        S.data.models.map(m => h('option', { value: modelValue(m) }, m.name === m.model ? m.model : `${m.name} · ${m.model}`)),
      )
      modelSel.value = modelValue(S.ui.model)
      modelSel.addEventListener('change', () => {
        const hit = S.data.models.find(m => modelValue(m) === modelSel.value)
        S.ui.model = hit ? { provider: hit.provider, model: hit.model } : null
        try { localStorage.setItem(MODEL_KEY, JSON.stringify(S.ui.model)) } catch { /* ignore */ }
        if (S.data.project && S.ui.model) {
          api(`/projects/${S.data.project.id}`, { method: 'PATCH', body: { model: S.ui.model } }).catch(() => {})
        }
      })
      return modelSel
    }

    /** 写作台菜单（左下角「设置」按钮与左上角品牌箭头共用）：设置 / 数据 / 占满窗口 / 回到 Agent 模式。 */
    function openWorkspaceMenu(anchor) {
      const items = []
      if (S.data.project) items.push({ label: '项目设置…（当前项目：作者 / 体裁 / AI）', icon: 'book', onClick: () => openSettingsPanel('project') })
      items.push({ label: '应用设置…（通用 / 外观 / 自动保存 / 专注）', icon: 'settings', onClick: () => openSettingsPanel('general') })
      items.push({ label: '数据与备份…', icon: 'save', onClick: openDataPanel })
      items.push({ label: '快捷键一览', icon: 'note', onClick: openShortcutsModal })
      items.push({ divider: true })
      items.push({
        label: '占满窗口写作（独立写作台）', icon: 'focus', checked: S.ui.shellOverlay !== false,
        onClick: () => { if (typeof setShellOverlay === 'function') setShellOverlay(S.ui.shellOverlay === false) },
      })
      items.push({
        label: '回到 Agent 模式', icon: 'left', hint: '展开 DSH 侧栏',
        onClick: () => { if (typeof returnToAgentMode === 'function') returnToAgentMode() },
      })
      openMenu(anchor, items, 'left')
    }

    function renderCornerSettings() {
      return h('button', {
        class: 'wd-corner-settings', type: 'button', dataset: { cornerSettings: '1' },
        title: '写作台设置（项目 / 应用 / 数据备份 / 回到 Agent 模式）',
        'aria-label': '写作台设置与菜单', 'aria-haspopup': 'menu',
        onClick: e => openWorkspaceMenu(e.currentTarget),
      }, ic('settings', 14), h('span', null, '设置'), ic('up', 11))
    }

    function renderTopbar() {
      // 文章标题 = 项目名称：完整显示、可就地修改（同步首页项目名）；切换项目收进标题右侧的小箭头菜单
      const projSel = renderProjectTitle()

      // 保存状态用一枚圆点表达（绿 = 已保存 · 橙 = 保存中 · 红 = 失败），时间与说明只在悬停提示里；失败时才带文字。
      // ① 素材 / ② 大纲 / ③ 章节 / ④ 全文 统一放在顶栏，位置保持一致
      const savedot = S.data.project ? renderSaveDot({ compact: true }) : null

      // 四段流程导航（设计稿 §3；现文案为 ① 素材 → ② 大纲 → ③ 章节 → ④ 全文），带派生待办计数
      const modeSwitch = renderSegNav()

      const aiWorkspaceOn = typeof assistantV2Enabled === 'function' && assistantV2Enabled()
      const aiBtn = S.data.project
        ? h('button', {
            class: 'wd-ai-global-btn' + (aiWorkspaceOn ? ' is-v2' : ''), type: 'button',
            title: aiWorkspaceOn ? '助手（⌥⌘A）· 项目级工作区' : 'AI 助手（⌥⌘A）· 当前视图上下文',
            'aria-label': aiWorkspaceOn ? '助手' : 'AI 助手', dataset: { aiGlobalBtn: '1' },
            onClick: e => {
              e.preventDefault()
              if (aiWorkspaceOn && typeof toggleAssistantV2 === 'function') toggleAssistantV2()
              else if (typeof toggleAiDrawer === 'function') toggleAiDrawer()
            },
          }, ic('spark', 14), h('span', null, aiWorkspaceOn ? '助手' : 'AI'))
        : null

      const historyBtn = S.data.project
        ? h('button', { class: 'wd-iconbtn', type: 'button', title: '提交历史（对比 / 恢复）', 'aria-label': '提交历史', 'aria-haspopup': 'dialog', 'aria-expanded': String(!!S.ui.historyOpen), dataset: { historyBtn: '1' }, onClick: () => toggleHistory() }, ic('history', 15))
        : null

      // 导出菜单只保留「进入导出弹窗」的两个入口；范围（整书 / 当前章节 / 所选章节）统一在弹窗里切换。
      // 若历史抽屉正开着，先关掉再开菜单（避免菜单浮在抽屉上叠两层）。
      const openExportMenu = anchor => openMenu(anchor, [
        { label: '导出…（范围 / 预览）', icon: 'download', onClick: () => openExportModal({}) },
        { label: '导出当前章节…', icon: 'download', disabled: !S.ui.selectedChapterId, hint: S.ui.selectedChapterId ? '' : '先选章节', onClick: () => openExportModal({ scope: 'current' }) },
      ])
      const exportBtn = S.data.project
        ? h('button', { class: 'wd-iconbtn', type: 'button', title: '导出（范围 / 预览 / 格式）', 'aria-label': '导出', 'aria-haspopup': 'menu', dataset: { exportBtn: '1' }, onClick: e => {
            let anchor = e.currentTarget
            if (S.ui.historyOpen) { toggleHistory(false); anchor = rootEl && rootEl.querySelector('[data-export-btn]') }
            if (anchor) openExportMenu(anchor)
          } }, ic('download', 15))
        : null

      const focusBtn = S.data.project && S.ui.mode !== 'library'
        ? h('button', {
            class: 'wd-iconbtn' + (S.ui.focusMode ? ' on' : ''), type: 'button',
            title: S.ui.focusMode ? '退出专注模式（⌘\\）' : '专注模式：收起两侧面板（⌘\\）',
            'aria-label': '专注模式', 'aria-pressed': String(!!S.ui.focusMode),
            dataset: { focusBtn: '1' },
            onClick: e => {
              if (S.ui.historyOpen) { toggleHistory(false); const fresh = rootEl && rootEl.querySelector('[data-focus-btn]'); if (fresh) fresh.focus(); }
              togglePane('focus')
            },
          }, ic('focus', 15))
        : null

      // 「更多」按作用域分组：项目（项目设置：题目 / 副标题 / 默认引用样式 / Zotero）→ 外观（纸面主题 / 首行缩进 / 纸纹）→ 帮助（快捷键）→ 数据（回收站）。
      // 引用样式的项目默认值只在「项目设置」里改；导出时在导出弹窗里单独选（仅本次导出），不再在「更多」里放第二套入口。
      // 正文字体只随纸面主题（宣纸衬线 = 宋体，其余跟随界面字体），不再单独放「黑体 / 宋体」开关。
      const moreItems = []
      if (S.data.project) {
        moreItems.push({ label: '快速跳转 / 命令…（⌥⌘K）', icon: 'search', onClick: () => openQuickJump('') })
        moreItems.push({ divider: true })
        moreItems.push({ label: '项目设置…', icon: 'settings', onClick: openProjectSettings })
        moreItems.push({ divider: true })
        moreItems.push({ label: '应用设置（通用 / 外观 / 编辑器 / 专注）…', icon: 'pen', onClick: () => openSettingsPanel('general') })
        moreItems.push({ divider: true })
        moreItems.push({ label: '快捷键一览', icon: 'note', onClick: openShortcutsModal })
        moreItems.push({ divider: true })
      } else {
        moreItems.push({ label: '快捷键一览', icon: 'note', onClick: openShortcutsModal })
        moreItems.push({ divider: true })
      }
      moreItems.push({ label: '设置（应用 / 项目 / 备份与同步）…', icon: 'settings', onClick: () => openSettingsPanel('general') })
      moreItems.push({ label: '数据与备份…', icon: 'save', onClick: openDataPanel })
      moreItems.push({ label: '回收站', icon: 'trash', onClick: openTrashModal })
      const moreBtn = h('button', { class: 'wd-iconbtn', type: 'button', title: '更多（项目设置 / 外观 / 快捷键 / 设置 / 数据与备份 / 回收站）', 'aria-label': '更多', 'aria-haspopup': 'menu', dataset: { moreBtn: '1' }, onClick: e => {
        let anchor = e.currentTarget
        if (S.ui.historyOpen) { toggleHistory(false); anchor = rootEl && rootEl.querySelector('[data-more-btn]') }
        if (anchor) openMenu(anchor, moreItems)
      } }, ic('more', 15))

      const brandInner = [ic('logo', 22), h('span', null, '写作台')]
      const brandEl = S.data.project
        ? h('button', { class: 'wd-brand wd-brand-home', type: 'button', title: '返回写作台首页（项目列表）', 'aria-label': '返回写作台首页', onClick: () => backHome() }, ...brandInner)
        : h('div', { class: 'wd-brand' }, ...brandInner)
      const brandMenuBtn = h('button', {
        class: 'wd-iconbtn wd-brand-menu-btn', type: 'button', title: '写作台菜单（设置 / 占满窗口 / 回到 Agent 模式）',
        'aria-label': '写作台菜单', 'aria-haspopup': 'menu', dataset: { brandMenu: '1' },
        onClick: e => openWorkspaceMenu(e.currentTarget),
      }, ic('down', 11))
      return h('header', { class: 'wd-topbar' },
        h('div', { class: 'wd-topbar-left' }, brandEl, brandMenuBtn, S.data.project ? projSel : null, savedot),
        h('div', { class: 'wd-topbar-center' }, modeSwitch),
        h('div', { class: 'wd-topbar-right' }, aiBtn, historyBtn, exportBtn, focusBtn, moreBtn),
      )
    }

    /** P4 外观：把偏好写到 .wd-app 的 data-* 上（每次整树重绘后由 20-render-root 再调一次）。 */
    function applyAppearance(app) {
      const el = app || (rootEl && rootEl.querySelector('.wd-app'))
      if (!el || !el.dataset) return
      // 时段自动：白天宣纸衬线（宋体）/ 夜间灯下墨；其余偏好按字面（ink 走深色令牌，纸面底仍记 warm）
      const eff = typeof effectivePaperTheme === 'function' ? effectivePaperTheme(S.ui.paperTheme) : S.ui.paperTheme
      el.dataset.paper = eff === 'xuan' ? 'xuan' : 'warm'
      el.dataset.indent = S.ui.firstLineIndent !== false ? '1' : '0'
      el.dataset.grain = S.ui.paperGrain !== false ? '1' : '0'
      if (S.ui.paperTheme === 'auto-time' && el.dataset) el.dataset.paperAutoTime = eff
    }

    /** 纸面主题：auto 跟随宿主明暗；warm / xuan 强制浅色；ink 强制深色（灯下墨）；auto-time 白天宣纸衬线、夜间灯下墨。 */
    function setPaperTheme(next) {
      const v = ['warm', 'xuan', 'ink', 'auto-time'].includes(next) ? next : 'auto'
      if (S.ui.paperTheme === v) return
      S.ui.paperTheme = v
      saveAppPrefs({ paperTheme: v })
      saveUiPrefs()
      if (typeof applyHostTheme === 'function') applyHostTheme()
      applyAppearance()
      let msg = '纸面主题：跟随宿主'
      if (v === 'ink') msg = '纸面主题：灯下墨'
      else if (v === 'xuan') msg = '纸面主题：宣纸衬线'
      else if (v === 'warm') msg = '纸面主题：暖纸'
      else if (v === 'auto-time') {
        const night = typeof isNightHour === 'function' ? isNightHour() : false
        msg = night ? '纸面主题：时段自动 · 现在夜间，用灯下墨（06:00 起回到宣纸衬线）' : '纸面主题：时段自动 · 现在白天，用宣纸衬线（18:00 起转入灯下墨）'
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

    /** 统一栏头（#9）：标题 + 范围芯片 + 操作 + 收起按钮。 */
    function renderPaneHeader(opts = {}) {
      const title = opts.title != null ? String(opts.title) : ''
      const scope = opts.scope ? String(opts.scope) : ''
      return h('div', { class: 'wd-mat-head wd-side-head wd-pane-head-u' + (opts.className ? ' ' + opts.className : '') },
        title ? h('span', { class: 'wd-pane-title' + (opts.titleClass ? ' ' + opts.titleClass : ''), title: opts.titleTitle || opts.title }, title) : null,
        scope ? h('span', { class: 'wd-scope-chip', title: opts.scopeTitle || ('范围：' + scope) }, scope) : null,
        opts.meta || null,
        h('span', { class: 'grow' }),
        opts.actions || null,
        opts.onClose ? h('button', {
          class: 'wd-iconbtn wd-pane-close' + (opts.closeClass ? ' ' + opts.closeClass : ''), type: 'button',
          title: opts.closeTitle || '收起面板', 'aria-label': opts.closeTitle || '收起面板',
          dataset: { paneClose: opts.closeKey || '1' },
          onClick: opts.onClose,
        }, ic('close', 13)) : null,
      )
    }

    function renderRail(side, label) {
      const txt = label || (side === 'left' ? '大纲' : '材料')
      const name = side === 'left' ? (label === '分类' ? '分类目录' : '章节大纲') : (label === '检查' ? '全稿检查' : label === '大纲' ? '章节大纲' : label === '笔记' ? '笔记详情' : label === '资料' ? '资料详情' : label === '批注' ? '批注详情' : '本节资料板')
      return h('button', {
        class: 'wd-rail wd-rail-u', type: 'button', dataset: { paneRail: side },
        title: '展开' + name + '（⌥⌘' + (side === 'left' ? '[' : ']') + '）',
        'aria-label': '展开' + name,
        onClick: () => togglePane(side),
      }, txt)
    }

    /** #17：专注模式下可被边缘把手 / 快捷键 / 浮条调出的覆盖侧栏。 */
    function renderFocusOverlay(side, content) {
      if (!S.ui.focusMode || S.ui.focusPane !== side) return null
      const label = side === 'left' ? '大纲' : '右栏'
      return h('div', { class: 'wd-focus-overlay is-' + side, dataset: { focusOverlay: side } },
        h('button', { class: 'wd-focus-overlay-backdrop', type: 'button', title: '收起' + label, 'aria-label': '收起' + label, onClick: () => { S.ui.focusPane = ''; render() } }),
        h('div', { class: 'wd-focus-pane wd-pane-' + side, role: 'complementary', 'aria-label': label + '（专注覆盖面板）' }, content),
      )
    }

    function renderFocusEdges() {
      if (!S.ui.focusMode) return null
      return [
        h('button', { class: 'wd-focus-edge is-left' + (S.ui.focusPane === 'left' ? ' on' : ''), type: 'button', title: '调出大纲（⌥⌘[）', 'aria-label': '调出大纲', onClick: () => togglePane('left') }, '大纲'),
        h('button', { class: 'wd-focus-edge is-right' + (S.ui.focusPane === 'right' ? ' on' : ''), type: 'button', title: '调出右栏（⌥⌘]）', 'aria-label': '调出右栏', onClick: () => togglePane('right') }, '右栏'),
      ]
    }

    function renderWorkspace() {
      if (S.transient.loadingProject) {
        return h('div', { class: 'wd-loading' }, '正在载入项目…')
      }
      if (S.ui.mode === 'library') {
        return h('div', { class: 'wd-ws lib' }, renderLibrary(), renderHistoryDrawer())
      }
      if (S.ui.mode === 'body') return renderBodyWorkspace()
      const showLeft = S.ui.leftOpen && !S.ui.focusMode
      const showRight = S.ui.rightOpen && !S.ui.focusMode
      const focusLeft = S.ui.focusMode && S.ui.focusPane === 'left'
      const focusRight = S.ui.focusMode && S.ui.focusPane === 'right'
      return h('div', { class: 'wd-ws' + (S.ui.focusMode ? ' focus' : '') },
        showLeft ? [renderOutlinePane(), renderPaneSplitter('left')] : renderRail('left'),
        h('div', { class: 'wd-center', 'data-region': 'center' }, renderEditorPane(), renderNotePeekDrawer()),
        showRight ? [renderPaneSplitter('right'), S.ui.dockNote ? renderDockPane() : renderMaterialsPane()] : renderRail('right'),
        S.ui.focusMode ? renderFocusEdges() : null,
        S.ui.focusMode ? renderFocusOverlay('left', renderOutlinePane()) : null,
        S.ui.focusMode ? renderFocusOverlay('right', S.ui.dockNote ? renderDockPane() : renderMaterialsPane()) : null,
        S.ui.focusMode && typeof renderFocusDock === 'function' ? renderFocusDock() : null,
        renderHistoryDrawer(),
      )
    }

    /** 首页项目卡片：活跃 / 已归档、重要标记与项目操作菜单。 */
    function homeProjectCard(p) {
      const fmtN = v => String(Math.max(0, Number(v) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
      const stat = (label, value) => h('div', { class: 'wd-proj-stat' }, h('b', null, fmtN(value)), h('span', null, label))
      const stats = [stat('章节', p.chapterCount), stat('字数', p.wordCount), stat('文献', p.refCount), stat('笔记', p.noteCount)]
      if (p.annotationCount) stats.push(stat('批注', p.annotationCount))
      if (p.fileCount) stats.push(stat('资料', p.fileCount))
      const updated = fmtTime(p.updatedAt)
      const archived = !!p.archivedAt
      const important = p.important === true
      const moreBtn = h('button', {
        class: 'wd-iconbtn wd-proj-more', type: 'button',
        title: '项目操作（标记重要 / 归档 / 移到回收站）', 'aria-label': '项目操作',
        dataset: { projectMenu: p.id },
        onClick: e => {
          e.stopPropagation()
          openMenu(e.currentTarget, [
            {
              label: important ? '取消重要标记' : '标记为重要',
              icon: 'pin',
              checked: important,
              onClick: () => patchProjectFlag(p.id, { important: !important }, important ? '已取消重要标记' : '已标记为重要项目'),
            },
            {
              label: archived ? '取消归档' : '归档项目',
              icon: 'archive',
              onClick: () => patchProjectFlag(p.id, { archivedAt: archived ? null : new Date().toISOString() }, archived ? '已取消归档，可以继续编辑' : '项目已归档，当前为只读'),
            },
            { divider: true },
            { label: '移到回收站…', icon: 'trash', onClick: () => deleteProjectFlow(p) },
          ])
        },
      }, ic('more', 15))
      return h('div', { class: 'wd-proj-wrap' + (archived ? ' archived' : '') + (important ? ' important' : ''), dataset: { projectId: p.id, projectCard: '1' } },
        h('button', {
          class: 'wd-card wd-proj-card',
          type: 'button',
          title: (archived ? '打开已归档项目（只读）：' : '打开项目：') + p.name,
          onClick: () => selectProject(p.id),
        },
          h('div', { class: 'wd-proj-head' },
            h('span', { class: 'wd-proj-ic', 'aria-hidden': 'true' }, ic(archived ? 'archive' : 'book', 16)),
            h('div', { class: 'wd-proj-main' },
              h('div', { class: 'wd-card-title' }, p.name),
              (important || archived) ? h('div', { class: 'wd-proj-tags' },
                important ? h('span', { class: 'wd-proj-badge important', title: '重要项目：首页置顶，删除需输入项目名' }, ic('pin', 10), '重要') : null,
                archived ? h('span', { class: 'wd-proj-badge archived', title: '已归档项目：默认只读' }, '已归档') : null,
              ) : null,
            ),
            h('span', { class: 'wd-proj-go', 'aria-hidden': 'true' }, ic('right', 15)),
          ),
          h('div', { class: 'wd-proj-stats' }, ...stats),
          (Number(p.todayWords) > 0 || Number(p.streakDays) > 0)
            ? h('div', { class: 'wd-proj-rhythm', title: '写作节奏：今日新增字数与连续写作天数' },
                ic('spark', 11),
                h('span', null, (Number(p.todayWords) > 0 ? `今日 +${String(Math.round(Number(p.todayWords))).replace(/\B(?=(\d{3})+(?!\d))/g, ',')} 字` : '今日还没写')
                  + (Number(p.streakDays) > 0 ? ` · 连续 ${Number(p.streakDays)} 天` : '')),
              )
            : null,
          h('div', { class: 'wd-proj-foot' },
            h('span', { class: 'wd-proj-time', title: updated ? '最近更新：' + updated : '' }, ic('history', 11), h('span', null, updated ? '更新于 ' + updated : '尚未保存修改')),
            h('span', { class: 'wd-badge', title: '引用样式' }, p.citationStyle === 'apa' ? 'APA 7' : 'GB/T 7714'),
          ),
        ),
        moreBtn,
      )
    }

    /** 已归档项目顶部只读横幅：后端所有写接口返回 409 PROJECT_ARCHIVED，这里给出一键取消归档。 */
    function renderArchiveBanner() {
      if (!S.data.project || !S.data.project.archivedAt) return null
      const btn = h('button', { class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', onClick: async () => {
        btn.disabled = true
        try {
          const r = await api(`/projects/${S.data.project.id}`, { method: 'PATCH', body: { archivedAt: null } })
          S.data.project = r.project
          toast('已取消归档，可以继续编辑')
          render()
        } catch (e) {
          btn.disabled = false
          toast(e.message || '取消归档失败', 'err')
        }
      } }, '取消归档')
      return h('div', { class: 'wd-archive-banner', role: 'status' },
        ic('archive', 15),
        h('div', { class: 'wd-archive-banner-main' },
          h('b', null, '此项目已归档，当前为只读'),
          h('span', null, `归档于 ${fmtTime(S.data.project.archivedAt) || '—'}；可阅读、导出，取消归档后才能修改内容。`),
        ),
        btn,
      )
    }

    function renderHome() {
      const health = S.data.health
      const zOk = !!(health && health.zotero)
      const zPending = !health && S.transient.healthPending
      const zErr = health && health.error
      const projects = Array.isArray(S.data.projects) ? S.data.projects : []
      const active = projects.filter(p => !p.archivedAt).sort((a, b) => Number(b.important === true) - Number(a.important === true) || String(b.updatedAt).localeCompare(String(a.updatedAt)))
      const archived = projects.filter(p => !!p.archivedAt).sort((a, b) => String(b.archivedAt).localeCompare(String(a.archivedAt)))
      const dataDir = S.data.dataDir || (health && health.dataDir) || ''
      const statusCls = zPending ? ' pending' : zOk ? '' : ' off'
      const bh = S.data.backupHealth
      const showBackupHealth = !!(bh && bh.enabled !== false && bh.ok === false && Array.isArray(bh.messages) && bh.messages.length && !S.transient.backupHealthDismissed)
      const statusLabel = zPending ? '正在检查 Zotero…' : zOk ? 'Zotero 已连接' : 'Zotero 未连接'
      const statusTip = zPending
        ? '正在检查本地 Zotero MCP 连接…'
        : zOk
          ? '本地 Zotero MCP 已连接，可以创建项目并同步文献。'
          : '未连接到本地 Zotero MCP 服务（http://127.0.0.1:23120/mcp）。请确认 Zotero 与 Zotero MCP 插件正在运行。'
      const newBtn = (cls) => h('button', { class: cls, type: 'button', title: '从 Zotero 或空白项目开始写作', onClick: openNewProjectModal }, ic('plus', 15), '新建写作项目')
      const groupHead = (key, title, list) => h('div', { class: 'wd-home-group-head', dataset: { homeGroup: key } },
        h('div', { class: 'wd-home-bar-t' }, h('span', null, title), h('span', { class: 'wd-home-count', title: `共 ${list.length} 个写作项目` }, String(list.length))),
      )
      return h('div', { class: 'wd-home wd-scroll', 'data-scroll-key': 'home' },
        h('div', { class: 'wd-home-inner' },
          h('div', { class: 'wd-home-hero' },
            h('div', { class: 'wd-home-head' },
              h('span', { class: 'wd-home-logo', 'aria-hidden': 'true' }, ic('logo', 40)),
              h('div', { class: 'wd-home-titles' },
                h('h1', null, '写作项目'),
                h('div', { class: 'wd-sub' }, '把 Zotero 文献、笔记、章节大纲和草稿放在同一张桌面上。'),
              ),
            ),
            h('div', { class: 'wd-home-status' + statusCls, role: 'status', title: statusTip, 'aria-label': statusTip }, h('span', { class: 'dot', 'aria-hidden': 'true' }), h('span', null, statusLabel)),
          ),
          !zOk && !zPending ? h('div', { class: 'wd-home-notice', role: 'status' },
            ic('warn', 15),
            h('div', { class: 'wd-home-notice-main' },
              h('div', { class: 'wd-home-notice-t' }, '未连接到本地 Zotero MCP 服务'),
              h('div', { class: 'wd-home-notice-s' }, '请确认 Zotero 与 Zotero MCP 插件正在运行（http://127.0.0.1:23120/mcp）。' + (zErr ? '（' + zErr + '）' : '')),
            ),
          ) : null,
          showBackupHealth ? h('div', { class: 'wd-home-health', role: 'status', dataset: { backupHealth: '1' } },
            ic('warn', 15),
            h('div', { class: 'wd-home-health-main' },
              h('div', { class: 'wd-home-health-t' }, '备份健康提醒'),
              h('div', { class: 'wd-home-health-s' }, bh.messages.slice(0, 2).join('；')),
            ),
            h('button', { class: 'wd-btn wd-btn-sm', type: 'button', onClick: () => openDataPanel() }, '查看备份'),
            h('button', { class: 'wd-iconbtn wd-home-health-x', type: 'button', title: '本次忽略提醒（可在设置 → 本机备份与提醒重新开启）', 'aria-label': '忽略本次提醒', onClick: (e) => { if (e && e.stopPropagation) e.stopPropagation(); S.transient.backupHealthDismissed = true; render() } }, ic('close', 12)),
          ) : null,
          h('div', { class: 'wd-home-bar' },
            h('div', { class: 'wd-home-bar-t' }, h('span', null, '进行中的项目'), h('span', { class: 'wd-home-count', title: `共 ${active.length} 个进行中的写作项目` }, String(active.length))),
            h('div', { class: 'wd-home-bar-a' },
              h('button', { class: 'wd-iconbtn wd-home-tool', type: 'button', title: '刷新项目列表（重新读取本机项目）', 'aria-label': '刷新项目列表', dataset: { homeRefresh: '1' }, onClick: () => loadProjects() }, ic('refresh', 15)),
              h('button', { class: 'wd-iconbtn wd-home-tool', type: 'button', title: '数据与备份（数据目录 / 回收站 / 备份包）', 'aria-label': '数据与备份', dataset: { dataPanelBtn: '1' }, onClick: openDataPanel }, ic('save', 15)),
              h('button', { class: 'wd-iconbtn wd-home-tool', type: 'button', title: '设置（应用 / 项目 / 备份与同步）', 'aria-label': '设置', dataset: { settingsBtn: '1' }, onClick: () => openSettingsPanel('git') }, ic('settings', 15)),
              h('button', { class: 'wd-iconbtn wd-home-tool', type: 'button', title: '回收站（恢复已删除的项目 / 笔记 / 资料 / 章节）', 'aria-label': '回收站', onClick: openTrashModal }, ic('trash', 15)),
              newBtn('wd-btn wd-btn-primary'),
            ),
          ),
          active.length
            ? h('div', { class: 'wd-cards wd-home-cards', dataset: { homeGroup: 'active' } }, active.map(homeProjectCard))
            : (archived.length
                ? h('div', { class: 'wd-home-group-empty' }, '没有进行中的项目；已归档的项目在下方，可随时取消归档。')
                : h('div', { class: 'wd-home-empty' }, emptyState({
                    icon: 'folder',
                    title: '还没有写作项目',
                    hint: '点击「新建写作项目」开始：项目会自动在 Zotero 的「写作项目」文件夹下建立对应集合，文献、笔记、大纲和草稿都在项目里管理。',
                    block: true,
                    action: newBtn('wd-btn wd-btn-primary wd-btn-sm'),
                  }))),
          archived.length ? h('div', { class: 'wd-home-archived', dataset: { homeGroup: 'archived' } },
            groupHead('archived', '已归档', archived),
            h('div', { class: 'wd-cards wd-home-cards' }, archived.map(homeProjectCard)),
          ) : null,
          h('div', { class: 'wd-home-foot' },
            h('span', { class: 'wd-home-path', title: dataDir ? '本机数据目录：' + dataDir : '' }, ic('folder', 12), h('span', null, dataDir || '项目数据保存在本机')),
          ),
        ))
    }
