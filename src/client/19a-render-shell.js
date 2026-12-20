    /* ───────────────────────── render: shell (topbar / home / workspace) ───────────────────────── */

    /* —— per-project UI prefs (localStorage only, never written into project data) —— */
    function uiPrefsKey(id) { return `writing-desk:ui:${id}` }

    /* 用户显式的面板开关与面板宽度。窄窗口 / 纸面预算的自动收起只改 S.ui.leftOpen / S.ui.rightOpen，不改这里，
       所以切标签页、关引导条等任何 saveUiPrefs() 都不会把「自动收起」写进偏好。 */
    let panePrefs = { left: true, right: true, outlineWidth: 260, rightWidth: 320 }

    function saveUiPrefs() {
      if (!S.data.project) return
      try {
        localStorage.setItem(uiPrefsKey(S.data.project.id), JSON.stringify({
          mode: S.ui.mode, libTab: S.ui.libTab, bodyPane: S.ui.bodyPane !== false, leftOpen: panePrefs.left, rightOpen: panePrefs.right, focusMode: S.ui.focusMode,
          nextStepDismissed: S.ui.nextStepDismissed === true,
          helperOpen: S.ui.helperOpen === true,
          dockNote: S.ui.dockNote || null,
          rightWidth: S.ui.rightWidth,
          outlineWidth: S.ui.outlineWidth,
          bodyFont: S.ui.bodyFont === 'serif' ? 'serif' : 'sans',
          noteView: S.ui.noteView === 'board' ? 'board' : 'list',
          noteNavOpen: S.ui.noteNavOpen !== false,
          refNavOpen: S.ui.refNavOpen !== false,
          boardHideUsed: S.ui.boardHideUsed === true,
          orgPicked: S.ui.orgPicked === true,
          orgTab: S.ui.orgTab === 'notes' ? 'notes' : 'plan',
          matTab: S.ui.matTab === 'refs' ? 'refs' : S.ui.matTab === 'comments' ? 'comments' : 'plan',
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
      S.ui.bodyFont = 'sans'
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
            if (p.bodyFont === 'serif' || p.bodyFont === 'sans') S.ui.bodyFont = p.bodyFont
            if (p.noteView === 'board' || p.noteView === 'list') S.ui.noteView = p.noteView
            if (p.noteNavOpen === false) S.ui.noteNavOpen = false
            if (p.refNavOpen === false) S.ui.refNavOpen = false
            if (p.boardHideUsed === true) S.ui.boardHideUsed = true
            if (p.orgPicked === true) S.ui.orgPicked = true
            if (p.orgTab === 'notes' || p.orgTab === 'plan') S.ui.orgTab = p.orgTab
            // 旧偏好里的 notes 页签已并入「规划」页
            if (p.matTab === 'refs' || p.matTab === 'comments') S.ui.matTab = p.matTab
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
      // 换了项目 / 重新读了偏好：让窄窗口布局与纸面预算按当前宽度重新判定一次（即使宽度档位没变）
      invalidateNarrowLayout()
      resetPaneBudget()
    }

    function setMode(mode) {
      if (S.ui.mode === mode) return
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

    function togglePane(which) {
      if (which === 'focus') {
        S.ui.focusMode = !S.ui.focusMode
        if (!S.ui.focusMode) { S.ui.leftOpen = true; S.ui.rightOpen = true; panePrefs.left = true; panePrefs.right = true }
      } else if (S.ui.focusMode) {
        // Clicking a rail while focused leaves focus mode and opens just that pane.
        S.ui.focusMode = false
        S.ui.leftOpen = which === 'left'
        S.ui.rightOpen = which === 'right'
        panePrefs.left = S.ui.leftOpen
        panePrefs.right = S.ui.rightOpen
      } else if (which === 'left') {
        S.ui.leftOpen = !S.ui.leftOpen
        panePrefs.left = S.ui.leftOpen
      } else if (which === 'right') {
        S.ui.rightOpen = !S.ui.rightOpen
        panePrefs.right = S.ui.rightOpen
      }
      // 手动开关之后，纸面预算不再自动恢复 / 收起这一栏（同一宽度下尊重用户的选择）
      if (which === 'left' || which === 'right') notePaneToggled(which)
      saveUiPrefs()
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
      menu.style.top = `${Math.round(r.bottom + 6)}px`
      if (align === 'left') {
        const mw = menu.offsetWidth || 200
        menu.style.left = `${Math.max(8, Math.min(Math.round(r.left), window.innerWidth - mw - 8))}px`
      } else {
        menu.style.right = `${Math.max(8, Math.round(window.innerWidth - r.right))}px`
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

    function renderTopbar() {
      const projSel = h('select', { class: 'wd-select wd-proj-select', title: '切换项目' },
        h('option', { value: '' }, S.data.projects.length ? '切换项目…' : '暂无项目'),
        S.data.projects.map(p => h('option', { value: p.id }, p.name)),
      )
      projSel.value = S.data.project ? S.data.project.id : ''
      projSel.addEventListener('change', () => {
        const id = projSel.value
        if (!id) {
          if (S.ui.view === 'project') backHome()
          return
        }
        if (S.data.project && id === S.data.project.id) return
        selectProject(id)
      })

      // 保存状态用一枚圆点表达（绿 = 已保存 · 橙 = 保存中 · 红 = 失败），时间与说明只在悬停提示里；失败时才带文字。
      const saveSt = S.transient.saveState
      const savedTip = saveSt === 'saving' ? '正在自动保存…' : saveSt === 'error' ? '保存失败' : `已自动保存 ${fmtTime(S.transient.lastSavedAt)}`
      const savedot = h('span', { class: 'wd-savedot' + (saveSt === 'saving' ? ' saving' : saveSt === 'error' ? ' err' : ''), title: savedTip, 'aria-label': savedTip },
        h('i'),
        saveSt === 'error' ? h('span', { class: 'wd-savedot-txt' }, '保存失败') : null)
      if (!S.data.project) savedot.style.display = 'none'

      // 四段流程导航（设计稿 §3；现文案为 ① 素材 → ② 大纲 → ③ 章节 → ④ 全文），带派生待办计数
      const modeSwitch = renderSegNav()

      const historyBtn = S.data.project
        ? h('button', { class: 'wd-iconbtn', type: 'button', title: '提交历史（对比 / 恢复）', 'aria-label': '提交历史', 'aria-haspopup': 'dialog', 'aria-expanded': String(!!S.ui.historyOpen), dataset: { historyBtn: '1' }, onClick: () => toggleHistory() }, ic('history', 15))
        : null

      // 导出菜单只保留「进入导出弹窗」的两个入口；范围（整书 / 当前章节 / 所选章节）统一在弹窗里切换。
      // 若历史抽屉正开着，先关掉再开菜单（避免菜单浮在抽屉上叠两层）。
      const openExportMenu = anchor => openMenu(anchor, [
        { label: '导出…（范围 / 预览）', icon: 'download', onClick: () => openExportModal({ scope: 'all' }) },
        { label: '导出当前章节…', icon: 'download', disabled: !S.ui.selectedChapterId, hint: S.ui.selectedChapterId ? '' : '先选章节', onClick: () => openExportModal({ scope: 'current' }) },
      ])
      const exportBtn = S.data.project
        ? h('button', { class: 'wd-iconbtn', type: 'button', title: '导出（范围 / 预览 / 格式）', 'aria-label': '导出', 'aria-haspopup': 'menu', dataset: { exportBtn: '1' }, onClick: e => {
            let anchor = e.currentTarget
            if (S.ui.historyOpen) { toggleHistory(false); anchor = rootEl && rootEl.querySelector('[data-export-btn]') }
            if (anchor) openExportMenu(anchor)
          } }, ic('download', 15))
        : null

      const focusBtn = S.data.project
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

      // 「更多」按作用域分组：项目（项目设置：题目 / 副标题 / 默认引用样式 / Zotero）→ 外观（正文字体）→ 帮助（快捷键）→ 数据（回收站）。
      // 引用样式的项目默认值只在「项目设置」里改；导出时在导出弹窗里单独选（仅本次导出），不再在「更多」里放第二套入口。
      const moreItems = []
      if (S.data.project) {
        moreItems.push({ label: '项目设置…', icon: 'settings', onClick: openProjectSettings })
        moreItems.push({ divider: true })
        moreItems.push({ label: '正文字体：黑体', icon: 'pen', checked: S.ui.bodyFont !== 'serif', onClick: () => setBodyFont('sans') })
        moreItems.push({ label: '正文字体：宋体', icon: 'pen', checked: S.ui.bodyFont === 'serif', onClick: () => setBodyFont('serif') })
        moreItems.push({ divider: true })
        moreItems.push({ label: '快捷键一览', icon: 'note', onClick: openShortcutsModal })
        moreItems.push({ divider: true })
      } else {
        moreItems.push({ label: '快捷键一览', icon: 'note', onClick: openShortcutsModal })
        moreItems.push({ divider: true })
      }
      moreItems.push({ label: '回收站', icon: 'trash', onClick: openTrashModal })
      const moreBtn = h('button', { class: 'wd-iconbtn', type: 'button', title: '更多（项目设置 / 正文字体 / 快捷键 / 回收站）', 'aria-label': '更多', 'aria-haspopup': 'menu', dataset: { moreBtn: '1' }, onClick: e => {
        let anchor = e.currentTarget
        if (S.ui.historyOpen) { toggleHistory(false); anchor = rootEl && rootEl.querySelector('[data-more-btn]') }
        if (anchor) openMenu(anchor, moreItems)
      } }, ic('more', 15))

      const brandInner = [h('span', { class: 'wd-brand-ic', html: ICONS.pen }), h('span', null, '写作台')]
      const brandEl = S.data.project
        ? h('button', { class: 'wd-brand wd-brand-home', type: 'button', title: '返回写作台首页（项目列表）', 'aria-label': '返回写作台首页', onClick: () => backHome() }, ...brandInner)
        : h('div', { class: 'wd-brand' }, ...brandInner)
      return h('header', { class: 'wd-topbar' },
        brandEl,
        S.data.project ? projSel : null,
        savedot,
        h('div', { class: 'wd-topbar-spacer' }),
        modeSwitch,
        historyBtn,
        exportBtn,
        focusBtn,
        moreBtn,
      )
    }

    /** 正文字体偏好：黑体（默认）/ 宋体；只影响纸面与镜像层，按项目记住。 */
    function setBodyFont(font) {
      const next = font === 'serif' ? 'serif' : 'sans'
      if (S.ui.bodyFont === next) return
      S.ui.bodyFont = next
      saveUiPrefs()
      const app = rootEl && rootEl.querySelector('.wd-app')
      if (app) app.dataset.bodyFont = next
      toast(next === 'serif' ? '正文字体：宋体' : '正文字体：黑体')
    }

    function renderRail(side, label) {
      const txt = label || (side === 'left' ? '大纲' : '材料')
      return h('button', {
        class: 'wd-rail',
        title: '展开' + (side === 'left' ? '章节大纲' : (label ? '全书检查' : '本节资料板')),
        onClick: () => togglePane(side),
      }, txt)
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
      return h('div', { class: 'wd-ws' + (S.ui.focusMode ? ' focus' : '') },
        showLeft ? [renderOutlinePane(), renderPaneSplitter('left')] : renderRail('left'),
        h('div', { class: 'wd-center', 'data-region': 'center' }, renderEditorPane(), renderNotePeekDrawer()),
        showRight ? [renderPaneSplitter('right'), S.ui.dockNote ? renderDockPane() : renderMaterialsPane()] : renderRail('right'),
        renderHistoryDrawer(),
      )
    }

    /** 首页项目卡片：标题 + 统计 + 更新时间 / 引用样式，整卡可点并带键盘焦点态。 */
    function homeProjectCard(p) {
      const fmtN = v => String(Math.max(0, Number(v) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
      const stat = (label, value) => h('div', { class: 'wd-proj-stat' }, h('b', null, fmtN(value)), h('span', null, label))
      const stats = [stat('章节', p.chapterCount), stat('字数', p.wordCount), stat('文献', p.refCount), stat('笔记', p.noteCount)]
      if (p.fileCount) stats.push(stat('资料', p.fileCount))
      const updated = fmtTime(p.updatedAt)
      return h('button', { class: 'wd-card wd-proj-card', type: 'button', title: '打开项目：' + p.name, onClick: () => selectProject(p.id) },
        h('div', { class: 'wd-proj-head' },
          h('span', { class: 'wd-proj-ic', 'aria-hidden': 'true' }, ic('book', 16)),
          h('div', { class: 'wd-proj-main' }, h('div', { class: 'wd-card-title' }, p.name)),
          h('span', { class: 'wd-proj-go', 'aria-hidden': 'true' }, ic('right', 15)),
        ),
        h('div', { class: 'wd-proj-stats' }, ...stats),
        h('div', { class: 'wd-proj-foot' },
          h('span', { class: 'wd-proj-time', title: updated ? '最近更新：' + updated : '' }, ic('history', 11), h('span', null, updated ? '更新于 ' + updated : '尚未保存修改')),
          h('span', { class: 'wd-badge', title: '引用样式' }, p.citationStyle === 'apa' ? 'APA 7' : 'GB/T 7714'),
        ),
      )
    }

    function renderHome() {
      const health = S.data.health
      const zOk = !!(health && health.zotero)
      const zPending = !health && S.transient.healthPending
      const zErr = health && health.error
      const projects = Array.isArray(S.data.projects) ? S.data.projects : []
      const dataDir = S.data.dataDir || (health && health.dataDir) || ''
      const statusCls = zPending ? ' pending' : zOk ? '' : ' off'
      const statusLabel = zPending ? '正在检查 Zotero…' : zOk ? 'Zotero 已连接' : 'Zotero 未连接'
      const statusTip = zPending
        ? '正在检查本地 Zotero MCP 连接…'
        : zOk
          ? '本地 Zotero MCP 已连接，可以创建项目并同步文献。'
          : '未连接到本地 Zotero MCP 服务（http://127.0.0.1:23120/mcp）。请确认 Zotero 与 Zotero MCP 插件正在运行。'
      const newBtn = (cls) => h('button', { class: cls, type: 'button', title: '从 Zotero 或空白项目开始写作', onClick: openNewProjectModal }, ic('plus', 15), '新建写作项目')
      return h('div', { class: 'wd-home wd-scroll', 'data-scroll-key': 'home' },
        h('div', { class: 'wd-home-inner' },
          h('div', { class: 'wd-home-hero' },
            h('div', { class: 'wd-home-head' },
              h('span', { class: 'wd-home-logo', 'aria-hidden': 'true' }, ic('pen', 20)),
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
          h('div', { class: 'wd-home-bar' },
            h('div', { class: 'wd-home-bar-t' }, h('span', null, '全部项目'), h('span', { class: 'wd-home-count', title: `共 ${projects.length} 个写作项目` }, String(projects.length))),
            h('div', { class: 'wd-home-bar-a' },
              h('button', { class: 'wd-iconbtn wd-home-tool', type: 'button', title: '刷新项目列表（重新读取本机项目）', 'aria-label': '刷新项目列表', onClick: () => loadProjects() }, ic('refresh', 15)),
              h('button', { class: 'wd-iconbtn wd-home-tool', type: 'button', title: '回收站（恢复已删除的项目 / 笔记 / 资料）', 'aria-label': '回收站', onClick: openTrashModal }, ic('trash', 15)),
              newBtn('wd-btn wd-btn-primary'),
            ),
          ),
          projects.length
            ? h('div', { class: 'wd-cards wd-home-cards' }, projects.map(homeProjectCard))
            : h('div', { class: 'wd-home-empty' }, emptyState({
                icon: 'folder',
                title: '还没有写作项目',
                hint: '点击「新建写作项目」开始：项目会自动在 Zotero 的「写作项目」文件夹下建立对应集合，文献、笔记、大纲和草稿都在项目里管理。',
                block: true,
                action: newBtn('wd-btn wd-btn-primary wd-btn-sm'),
              })),
          h('div', { class: 'wd-home-foot' },
            h('span', { class: 'wd-home-path', title: dataDir ? '本机数据目录：' + dataDir : '' }, ic('folder', 12), h('span', null, dataDir || '项目数据保存在本机')),
          ),
        ))
    }

