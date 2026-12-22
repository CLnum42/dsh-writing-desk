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
        // 批次 12：素材页左栏四个页签统一用 S.ui.leftOpen 作为偏好
        panePrefs.left = S.ui.leftOpen !== false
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
          paperTheme: WD_PAPER_THEME_VALUES.includes(S.ui.paperTheme) ? S.ui.paperTheme : 'auto',
          firstLineIndent: S.ui.firstLineIndent !== false,
          paperGrain: S.ui.paperGrain !== false,
          noteView: S.ui.noteView === 'board' ? 'board' : 'list',
          noteNavOpen: S.ui.noteNavOpen !== false,
          refNavOpen: S.ui.refNavOpen !== false,
          boardHideUsed: S.ui.boardHideUsed === true,
          boardRightTab: S.ui.boardRightTab === 'annos' ? 'annos' : S.ui.boardRightTab === 'chats' ? 'chats' : 'notes',
          orgPicked: S.ui.orgPicked === true,
          orgTab: S.ui.orgTab === 'notes' ? 'notes' : 'plan',
          matTab: ['refs', 'comments', 'ai'].includes(S.ui.matTab) ? S.ui.matTab : 'plan',
          bodyRightTab: S.ui.bodyRightTab === 'comments' ? 'comments' : S.ui.bodyRightTab === 'refs' ? 'refs' : S.ui.bodyRightTab === 'checks' ? 'checks' : 'comments',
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
      S.ui.orgTab = 'plan'
      if (S.data.project) {
        try {
          const p = JSON.parse(localStorage.getItem(uiPrefsKey(S.data.project.id)) || 'null')
          if (p && typeof p === 'object') {
            if (p.mode === 'library' || p.mode === 'body') S.ui.mode = p.mode
            if (p.bodyPane === false) S.ui.bodyPane = false
            if (['notes', 'annos', 'refs', 'chats'].includes(p.libTab)) S.ui.libTab = p.libTab   // 四页签：笔记 / 批注 / 文献 / 对话
            if (p.leftOpen === false) panePrefs.left = false
            if (p.rightOpen === false) panePrefs.right = false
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
            if (p.noteNavOpen === false || p.refNavOpen === false) { S.ui.noteNavOpen = false; S.ui.refNavOpen = false; S.ui.leftOpen = false; if (panePrefs) panePrefs.left = false }
            if (p.boardHideUsed === true) S.ui.boardHideUsed = true
            if (p.boardRightTab === 'notes' || p.boardRightTab === 'annos' || p.boardRightTab === 'chats') S.ui.boardRightTab = p.boardRightTab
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
      } else if (S.ui.mode === 'library' && which === 'left') {
        // 批次 12：素材页左栏统一由 S.ui.leftOpen 驱动（四个页签 + ② 大纲整理页完全一致），旧字段同步仅为兼容旧偏好
        const next = !(S.ui.leftOpen !== false)
        S.ui.leftOpen = next
        S.ui.noteNavOpen = next
        S.ui.refNavOpen = next
        panePrefs.left = next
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
      if (typeof closeLibFilterPop === 'function') closeLibFilterPop()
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
      if (typeof applyI18nDom === 'function') applyI18nDom(menu)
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
      const modelSel = h('select', { class: 'wd-select wd-model-select', title: tr('AI 模型（用于生成与修订）') },
        h('option', { value: '' }, S.data.models.length ? tr('选择模型…') : tr('无可用模型')),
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

      const aiWorkspaceOn = typeof assistantV2Enabled === 'function' && assistantV2Enabled()
      const aiBtn = S.data.project
        ? h('button', {
            class: 'wd-ai-global-btn' + (aiWorkspaceOn ? ' is-v2' : ''), type: 'button',
            title: aiWorkspaceOn ? tr('助手（⌥⌘A）· 项目级工作区') : tr('AI 助手（⌥⌘A）· 当前视图上下文'),
            'aria-label': aiWorkspaceOn ? tr('助手') : tr('AI 助手'), dataset: { aiGlobalBtn: '1' },
            onClick: e => {
              e.preventDefault()
              if (aiWorkspaceOn && typeof toggleAssistantV2 === 'function') toggleAssistantV2()
              else if (typeof toggleAiDrawer === 'function') toggleAiDrawer()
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
      const eff = typeof effectivePaperTheme === 'function' ? effectivePaperTheme(S.ui.paperTheme) : S.ui.paperTheme
      const paperKey = (typeof WD_PAPER_THEMES !== 'undefined' && WD_PAPER_THEMES.includes(eff)) ? eff : 'xuan'
      el.dataset.paper = paperKey
      el.dataset.indent = S.ui.firstLineIndent !== false ? '1' : '0'
      el.dataset.grain = S.ui.paperGrain !== false ? '1' : '0'
      try {
        const sp = typeof styleProfileActive === 'function' ? styleProfileActive() : null
        el.dataset.tableStyle = (sp && sp.tables && sp.tables.style) || 'grid'
      } catch { el.dataset.tableStyle = 'grid' }
      if (S.ui.paperTheme === 'auto-time' && el.dataset) el.dataset.paperAutoTime = paperKey
      try { applyLocaleDom(el) } catch { /* ignore */ }
    }

    /** 把当前界面语言写到 <html lang> 与根节点 data-wd-lang（样式与测试用）。 */
    function applyLocaleDom(el) {
      const loc = typeof getLocale === 'function' ? getLocale() : 'zh-CN'
      try { if (typeof document !== 'undefined' && document.documentElement) document.documentElement.lang = loc === 'en' ? 'en' : 'zh-CN' } catch { /* ignore */ }
      const app = el || (rootEl && rootEl.querySelector && rootEl.querySelector('.wd-app'))
      if (app && app.dataset) app.dataset.wdLang = loc
      if (rootEl && rootEl.setAttribute && rootEl.getAttribute('data-wd-lang') !== loc) rootEl.setAttribute('data-wd-lang', loc)
    }

    /** 切换界面语言并立即重绘 / 重开设置面板（保存到 appPrefs.uiLanguage）。 */
    function setUiLanguage(lang) {
      const v = typeof normalizeLocale === 'function' ? normalizeLocale(lang) : (lang === 'en' ? 'en' : 'zh-CN')
      saveAppPrefs({ uiLanguage: v })
      if (typeof setLocale === 'function') setLocale(v)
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
      if (typeof applyHostTheme === 'function') applyHostTheme()
      applyAppearance()
      const names = { xuan: '宣纸', warm: '暖纸', ivory: '象牙白', bamboo: '竹青', lotus: '藕荷', gujuan: '古卷', ink: '灯下墨', nightblue: '夜读蓝' }
      let msg = names[v] ? '纸面主题：' + names[v] : '纸面主题：跟随宿主'
      if (v === 'auto-time') {
        const night = typeof isNightHour === 'function' ? isNightHour() : false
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

    /** 批次 12：统一竖轨（收起后的展开条）——顶部箭头 + 竖排名称，点击展开；素材页可在后面追加类别图标。 */
    function renderRail(side, label, opts = {}) {
      const txt = label || (side === 'left' ? tr('大纲') : tr('材料'))
      const name = opts.name || (side === 'left'
        ? (txt === '分类' ? '分类目录' : txt === '素材' ? '素材导航' : '章节大纲')
        : (txt === '检查' ? '全稿检查' : txt === '大纲' ? '章节大纲' : txt === '笔记' ? '笔记详情' : txt === '文献' ? '文献详情' : txt === '批注' ? '批注详情' : txt === '对话' ? '对话详情' : '本节资料板'))
      return h('div', {
        class: 'wd-rail wd-rail-u' + (opts.className ? ' ' + opts.className : ''), dataset: { paneRail: side },
        role: 'navigation', 'aria-label': name,
      },
        h('button', {
          class: 'wd-rail-expand', type: 'button',
          title: '展开' + name + '（⌥⌘' + (side === 'left' ? '[' : ']') + '）',
          'aria-label': '展开' + name,
          onClick: () => togglePane(side),
        }, ic(side === 'left' ? 'right' : 'left', 13), h('span', { class: 'wd-rail-t' }, txt)),
        opts.icons || null,
      )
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
      // 宽屏：助手接管右栏的同一个位置（不再在右栏右边再开一栏）
      const awDock = typeof assistantV2DockedRail === 'function' && assistantV2DockedRail()
      return h('div', { class: 'wd-ws' + (S.ui.focusMode ? ' focus' : '') },
        showLeft ? [renderOutlinePane(), renderPaneSplitter('left')] : renderRail('left'),
        h('div', { class: 'wd-center', 'data-region': 'center' }, renderEditorPane(), renderNotePeekDrawer()),
        awDock ? [renderPaneSplitter('ai'), renderAssistantV2DockPane()] : (showRight ? [renderPaneSplitter('right'), (S.ui.dockNote || S.ui.dockChat) ? renderDockPane() : renderMaterialsPane()] : renderRail('right')),
        S.ui.focusMode ? renderFocusEdges() : null,
        S.ui.focusMode ? renderFocusOverlay('left', renderOutlinePane()) : null,
        S.ui.focusMode ? renderFocusOverlay('right', (S.ui.dockNote || S.ui.dockChat) ? renderDockPane() : renderMaterialsPane()) : null,
        S.ui.focusMode && typeof renderFocusDock === 'function' ? renderFocusDock() : null,
        renderHistoryDrawer(),
      )
    }

    /** 首页项目行：整行可点；标题 / 关键事实 / 素材计数三层，项目菜单在右上。 */
    function homeProjectCard(p) {
      const fmtN = v => String(Math.max(0, Number(v) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
      const updated = fmtTime(p.updatedAt)
      const archived = !!p.archivedAt
      const important = p.important === true
      const counts = []
      if (Number(p.refCount) > 0) counts.push(`文献 ${fmtN(p.refCount)}`)
      if (Number(p.noteCount) > 0) counts.push(`笔记 ${fmtN(p.noteCount)}`)
      if (Number(p.annotationCount) > 0) counts.push(`批注 ${fmtN(p.annotationCount)}`)
      // 批次 4 #4：项目卡节奏行改为按钮——直接打开该项目的「写作节奏与统计」弹窗，不必先进入项目
      const rhythm = h('button', {
        class: 'wd-proj-rhythm', type: 'button',
        dataset: { projectRhythm: p.id, region: 'project-rhythm' },
        title: '查看本项目的写作节奏与统计：近 30 天柱状图、章节字数分布、写作时段偏好',
        onClick: e => {
          e.stopPropagation()
          if (typeof openWritingStatsModal === 'function') openWritingStatsModal(p.id, p.name)
        },
      },
        ic('spark', 11),
        h('span', null, (Number(p.todayWords) > 0 ? `今日 +${fmtN(Math.round(Number(p.todayWords)))} 字` : '今日还没写')
          + (Number(p.streakDays) > 0 ? ` · 连续 ${Number(p.streakDays)} 天` : '')),
        h('span', { class: 'wd-proj-rhythm-go' }, '统计 ›'))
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
        h('div', {
          class: 'wd-card wd-proj-card',
          role: 'button', tabindex: '0',
          'aria-label': (archived ? '打开已归档项目（只读）：' : '打开项目：') + p.name,
          onClick: () => selectProject(p.id),
          onKeydown: e => {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectProject(p.id) }
          },
        },
          h('div', { class: 'wd-proj-titleline' },
            h('span', { class: 'wd-card-title' }, p.name),
            important ? h('span', { class: 'wd-proj-badge important', title: '重要项目：首页置顶，删除需输入项目名' }, ic('pin', 10), '重要') : null,
            archived ? h('span', { class: 'wd-proj-badge archived', title: '已归档项目：默认只读' }, '已归档') : null,
            h('span', { class: 'wd-proj-style', title: '引用样式' }, p.citationStyle === 'apa' ? 'APA 7' : 'GB/T 7714'),
          ),
          h('div', { class: 'wd-proj-meta1' },
            `${Math.max(0, Number(p.chapterCount) || 0)} 章 · ${fmtN(p.wordCount)} 字 · ` + (updated ? '更新于 ' + updated : '尚未保存修改')),
          h('div', { class: 'wd-proj-meta2' },
            rhythm,
            counts.length ? h('span', { class: 'wd-proj-counts' }, counts.join(' · ')) : null),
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
      const statusLabel = zPending ? tr('正在检查 Zotero…') : zOk ? tr('Zotero 已连接') : tr('Zotero 未连接')
      const statusTip = zPending
        ? '正在检查本地 Zotero MCP 连接…'
        : zOk
          ? '本地 Zotero MCP 已连接，可以创建项目并同步文献。'
          : '未连接到本地 Zotero MCP 服务（http://127.0.0.1:23120/mcp）。请确认 Zotero 与 Zotero MCP 插件正在运行。'
      const newBtn = (cls) => h('button', { class: cls, type: 'button', title: tr('从 Zotero 或空白项目开始写作'), onClick: openNewProjectModal }, ic('plus', 15), tr('新建写作项目'))
      const hasProjects = projects.length > 0
      const subParts = [tr('{n} 个进行中', { n: active.length })]
      if (archived.length) subParts.push(tr('{n} 个已归档', { n: archived.length }))
      return h('div', { class: 'wd-home wd-scroll', 'data-scroll-key': 'home' },
        h('div', { class: 'wd-home-inner' },
          h('div', { class: 'wd-home-headrow' },
            h('div', { class: 'wd-home-heading' },
              h('h1', null, tr('写作项目')),
              h('div', { class: 'wd-home-sub' }, subParts.join(' · ')),
            ),
            h('div', { class: 'wd-home-actions' },
              h('div', { class: 'wd-home-status' + statusCls, role: 'status', title: statusTip, 'aria-label': statusTip }, h('span', { class: 'dot', 'aria-hidden': 'true' }), h('span', null, statusLabel)),
              hasProjects ? newBtn('wd-btn wd-btn-primary') : null,
            ),
          ),
          !zOk && !zPending ? h('div', { class: 'wd-home-notice', role: 'status' },
            ic('warn', 15),
            h('div', { class: 'wd-home-notice-main' },
              h('div', { class: 'wd-home-notice-t' }, tr('未连接到本地 Zotero MCP 服务')),
              h('div', { class: 'wd-home-notice-s' }, '请确认 Zotero 与 Zotero MCP 插件正在运行（http://127.0.0.1:23120/mcp）。' + (zErr ? '（' + zErr + '）' : '')),
            ),
          ) : null,
          showBackupHealth ? h('div', { class: 'wd-home-health', role: 'status', dataset: { backupHealth: '1' } },
            ic('warn', 15),
            h('div', { class: 'wd-home-health-main' },
              h('div', { class: 'wd-home-health-t' }, tr('备份健康提醒')),
              h('div', { class: 'wd-home-health-s' }, bh.messages.slice(0, 2).join('；')),
            ),
            h('button', { class: 'wd-btn wd-btn-sm', type: 'button', onClick: () => openDataPanel() }, tr('查看备份')),
            h('button', { class: 'wd-iconbtn wd-home-health-x', type: 'button', title: '本次忽略提醒（可在设置 → 数据 → 备份与同步 重新开启）', 'aria-label': tr('忽略本次提醒'), onClick: (e) => { if (e && e.stopPropagation) e.stopPropagation(); S.transient.backupHealthDismissed = true; render() } }, ic('close', 12)),
          ) : null,
          h('div', { class: 'wd-wc-home-slot', dataset: { writingCalendarHome: '1' } }, renderHomeWritingCalendar()),
          !S.cache.writingActivity && !homeWcPending ? (() => { void loadHomeWritingActivity(false); return null })() : null,
          active.length
            ? h('div', { class: 'wd-proj-list', dataset: { homeGroup: 'active' } }, active.map(homeProjectCard))
            : (archived.length
                ? h('div', { class: 'wd-home-group-empty' }, tr('没有进行中的项目；已归档的项目在下方，可随时取消归档。'))
                : h('div', { class: 'wd-home-empty' }, emptyState({
                    icon: 'folder',
                    title: '还没有写作项目',
                    hint: '点击「新建写作项目」开始：项目会自动在 Zotero 的「写作项目」文件夹下建立对应集合，文献、笔记、大纲和草稿都在项目里管理。',
                    block: true,
                    action: newBtn('wd-btn wd-btn-primary wd-btn-sm'),
                  }))),
          archived.length ? h('details', { class: 'wd-home-archived', dataset: { homeGroup: 'archived' } },
            h('summary', { class: 'wd-home-archived-sum' }, tr('已归档 · {n}', { n: archived.length })),
            h('div', { class: 'wd-proj-list is-archived' }, archived.map(homeProjectCard)),
          ) : null,
          h('div', { class: 'wd-home-foot' },
            h('span', { class: 'wd-home-path', title: dataDir ? '本机数据目录：' + dataDir : '' }, ic('folder', 12), h('span', null, dataDir || tr('项目数据保存在本机'))),
            h('span', { class: 'wd-home-footlinks' },
              h('button', { class: 'wd-linkbtn', type: 'button', dataset: { homeBackupLink: '1' }, onClick: () => openDataPanel() }, tr('备份与恢复')),
              h('span', { class: 'wd-home-footsep', 'aria-hidden': 'true' }, '·'),
              h('button', { class: 'wd-linkbtn', type: 'button', dataset: { homeSettingsLink: '1' }, onClick: () => openSettingsPanel() }, tr('设置')),
            ),
          ),
        ))
    }
