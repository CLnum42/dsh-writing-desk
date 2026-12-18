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
          planBarOpen: S.ui.planBarOpen !== false,
          dockNote: S.ui.dockNote || null,
          rightWidth: S.ui.rightWidth,
          outlineWidth: S.ui.outlineWidth,
          bodyFont: S.ui.bodyFont === 'serif' ? 'serif' : 'sans',
          noteView: S.ui.noteView === 'board' ? 'board' : 'list',
          boardHideUsed: S.ui.boardHideUsed === true,
          orgPicked: S.ui.orgPicked === true,
          planReviewDismissed: S.ui.planReviewDismissed && typeof S.ui.planReviewDismissed === 'object' ? S.ui.planReviewDismissed : {},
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
      S.ui.planBarOpen = true
      S.ui.dockNote = null
      S.ui.rightWidth = PANE_LIMITS.right.def
      S.ui.outlineWidth = PANE_LIMITS.left.def
      S.ui.refsShowAll = false
      S.ui.bodyFont = 'sans'
      S.ui.noteView = 'list'
      S.ui.boardHideUsed = false
      S.ui.orgPicked = false
      S.ui.planReviewDismissed = {}
      if (S.data.project) {
        try {
          const p = JSON.parse(localStorage.getItem(uiPrefsKey(S.data.project.id)) || 'null')
          if (p && typeof p === 'object') {
            if (p.mode === 'library' || p.mode === 'body') S.ui.mode = p.mode
            if (p.bodyPane === false) S.ui.bodyPane = false
            if (['notes', 'refs'].includes(p.libTab)) S.ui.libTab = p.libTab   // 旧偏好里的 'files' 落回「笔记」
            if (p.leftOpen === false) panePrefs.left = false
            if (p.rightOpen === false) panePrefs.right = false
            if (p.focusMode === true) S.ui.focusMode = true
            if (p.nextStepDismissed === true) S.ui.nextStepDismissed = true
            if (p.helperOpen === true) S.ui.helperOpen = true
            S.ui.planBarOpen = p.planBarOpen !== false
            if (typeof p.dockNote === 'string' && p.dockNote) S.ui.dockNote = p.dockNote
            if (typeof p.rightWidth === 'number' && isFinite(p.rightWidth)) S.ui.rightWidth = clampPaneWidth('right', p.rightWidth)
            if (typeof p.outlineWidth === 'number' && isFinite(p.outlineWidth)) S.ui.outlineWidth = clampPaneWidth('left', p.outlineWidth)
            if (p.bodyFont === 'serif' || p.bodyFont === 'sans') S.ui.bodyFont = p.bodyFont
            if (p.noteView === 'board' || p.noteView === 'list') S.ui.noteView = p.noteView
            if (p.boardHideUsed === true) S.ui.boardHideUsed = true
            if (p.orgPicked === true) S.ui.orgPicked = true
            // 旧偏好里的整理页选中项（boardChapterId）并入共享选中项：节点还在就沿用，并视为已显式点选过
            if (typeof p.boardChapterId === 'string' && p.boardChapterId && findChapter(S.data.outline || [], p.boardChapterId)) {
              S.ui.selectedChapterId = p.boardChapterId
              S.ui.orgPicked = true
            }
            if (p.planReviewDismissed && typeof p.planReviewDismissed === 'object' && !Array.isArray(p.planReviewDismissed)) {
              const d = {}
              for (const k of Object.keys(p.planReviewDismissed)) if (typeof k === 'string' && p.planReviewDismissed[k] === true) d[k] = true
              S.ui.planReviewDismissed = d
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
      // 离开资料库前把右栏未保存的笔记草稿存掉（失败会 toast，草稿仍留在内存里，切回来还在）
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

    async function setCitationStyle(styleKey) {
      if (!S.data.project || S.data.project.citationStyle === styleKey) return
      try {
        const r = await api(`/projects/${S.data.project.id}`, { method: 'PATCH', body: { citationStyle: styleKey } })
        S.data.project = r.project
        toast('引用样式已切换为 ' + (styleKey === 'apa' ? 'APA 7' : 'GB/T 7714-2015'))
        render()
      } catch (e) { toast(e.message, 'err') }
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

      const savedLbl = h('span', null, S.transient.saveState === 'saving' ? '保存中…' : S.transient.saveState === 'error' ? '保存失败' : `已保存 ${fmtTime(S.transient.lastSavedAt)}`)
      const savedot = h('span', { class: 'wd-savedot' + (S.transient.saveState === 'saving' ? ' saving' : S.transient.saveState === 'error' ? ' err' : '') }, h('i'), savedLbl)
      if (!S.data.project) savedot.style.display = 'none'

      const modeSwitch = S.data.project
        ? h('div', { class: 'wd-seg', role: 'tablist', title: '写作 / 资料库' },
            h('button', { class: 'wd-seg-btn' + (S.ui.mode === 'write' ? ' on' : ''), role: 'tab', 'aria-selected': String(S.ui.mode === 'write'), onClick: () => setMode('write') }, ic('pen', 13), '写作'),
            h('button', { class: 'wd-seg-btn' + (S.ui.mode === 'library' ? ' on' : ''), role: 'tab', 'aria-selected': String(S.ui.mode === 'library'), onClick: () => setMode('library') }, ic('book', 13), '资料库'),
            h('button', { class: 'wd-seg-btn' + (S.ui.mode === 'body' ? ' on' : ''), role: 'tab', 'aria-selected': String(S.ui.mode === 'body'), title: '正文：各节草稿按大纲顺序连成一张连续纸面', onClick: () => setMode('body') }, ic('rows', 13), '正文'),
          )
        : null

      const historyBtn = S.data.project
        ? h('button', { class: 'wd-btn wd-btn-sm', title: '历史版本（对比 / 恢复）', 'aria-haspopup': 'dialog', 'aria-expanded': String(!!S.ui.historyOpen), dataset: { historyBtn: '1' }, onClick: () => toggleHistory() }, ic('history', 14), '历史')
        : null

      const exportBtn = S.data.project
        ? h('button', { class: 'wd-btn wd-btn-sm', title: '导出（范围 / 预览 / 格式）', 'aria-haspopup': 'menu', onClick: e => openMenu(e.currentTarget, [
            { label: '导出…（范围 / 预览）', icon: 'download', onClick: () => openExportModal({ scope: 'all' }) },
            { label: '导出当前章节…', icon: 'download', disabled: !S.ui.selectedChapterId, hint: S.ui.selectedChapterId ? '' : '先选章节', onClick: () => openExportModal({ scope: 'current' }) },
            { label: '导出所选章节…', icon: 'download', onClick: () => openExportModal({ scope: 'selected' }) },
          ]) }, ic('download', 14), '导出', ic('down', 11))
        : null

      const focusBtn = S.data.project
        ? h('button', {
            class: 'wd-iconbtn' + (S.ui.focusMode ? ' on' : ''), type: 'button',
            title: S.ui.focusMode ? '退出专注模式（⌘\\）' : '专注模式：收起两侧面板（⌘\\）',
            'aria-label': '专注模式', 'aria-pressed': String(!!S.ui.focusMode),
            onClick: () => togglePane('focus'),
          }, ic('focus', 15))
        : null

      const moreItems = []
      if (S.data.project) {
        moreItems.push({ label: '项目设置…', icon: 'settings', onClick: openProjectSettings })
        moreItems.push({ label: '快捷键一览', icon: 'note', onClick: openShortcutsModal })
        moreItems.push({ divider: true })
        moreItems.push({ label: '引用样式：GB/T 7714', checked: (S.data.project.citationStyle || 'gb7714') === 'gb7714', onClick: () => setCitationStyle('gb7714') })
        moreItems.push({ label: '引用样式：APA 7', checked: S.data.project.citationStyle === 'apa', onClick: () => setCitationStyle('apa') })
        moreItems.push({ divider: true })
        moreItems.push({ label: '正文字体：黑体', icon: 'pen', checked: S.ui.bodyFont !== 'serif', onClick: () => setBodyFont('sans') })
        moreItems.push({ label: '正文字体：宋体', icon: 'pen', checked: S.ui.bodyFont === 'serif', onClick: () => setBodyFont('serif') })
        moreItems.push({ divider: true })
      }
      moreItems.push({ label: '回收站', icon: 'trash', onClick: openTrashModal })
      const moreBtn = h('button', { class: 'wd-iconbtn', type: 'button', title: '更多（项目设置 / 快捷键 / 引用样式 / 正文字体 / 回收站）', 'aria-label': '更多', 'aria-haspopup': 'menu', onClick: e => openMenu(e.currentTarget, moreItems) }, ic('more', 15))

      return h('header', { class: 'wd-topbar' },
        h('div', { class: 'wd-brand' }, h('span', { class: 'wd-brand-ic', html: ICONS.pen }), h('span', null, '写作台')),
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

    /** The single most useful next action for the current project state. */
    function nextStep() {
      if (!S.data.project) return null
      const flat = flatten(S.data.outline)
      const hit = findChapter(S.data.outline, S.ui.selectedChapterId)
      if (!S.data.refs.length) return { label: '同步 Zotero 文献', hint: '项目文献池还是空的', btn: '同步', run: syncRefsFromZotero }
      if (!S.data.notes.length) return { label: '导入 Zotero 批注', hint: '还没有笔记，写正文时没有可引的摘录', btn: '导入', run: importZoteroNotes }
      if (!flat.length) return { label: '建立章节大纲', hint: '还没有章节', btn: '新建章节', run: () => addChapter(null), alt: 'AI 建议大纲', altRun: aiSuggestOutline }
      if (hit && !(hit.node.noteIds || []).length && !(hit.node.fileIds || []).length) return { label: '为本章挂材料', hint: `「${hit.node.title}」还没有关联材料`, btn: '添加笔记', run: () => openLinksModal('note') }
      if (hit && !String(hit.node.draft || '').trim()) return { label: `写「${hit.node.title}」的正文`, hint: '这一节还没有正文', btn: '开始写', run: focusDraftInput }
      const emptyCh = flat.find(x => !String(x.node.draft || '').trim())
      if (emptyCh) return { label: '继续写下一节', hint: `「${emptyCh.node.title}」还没有正文`, btn: '写下一节', run: () => { expandAncestors(emptyCh.node.id); S.ui.selectedChapterId = emptyCh.node.id; S.transient.sel = null; refreshChapterView(); setTimeout(focusDraftInput, 40) } }
      return { label: '导出', hint: '所有章节都有内容了', btn: '导出 Markdown', run: () => exportProject('md') }
    }

    /** 「下一步」引导：渲染成大纲面板底部的一行按钮（整行可点），不再占用正文上方的高度。 */
    function renderNextStepBar() {
      if (S.ui.nextStepDismissed) return null
      const step = nextStep()
      if (!step) return null
      return h('button', {
        class: 'wd-nextstep',
        title: (step.hint ? step.hint + '。' : '') + `点击：${step.btn}`,
        onClick: () => step.run(),
      },
        h('span', { class: 'lbl' }, '下一步'),
        h('span', { class: 't' }, step.label),
        h('span', { class: 'go' }, ic('right', 12)),
      )
    }

    /** 重命名章节等「就地更新」之后只重绘引导条，不触发整页重绘（避免打断正在输入的标题框）。 */
    function refreshNextStepBar() {
      if (!rootEl) return
      const old = rootEl.querySelector('.wd-nextstep')
      if (!old) return
      const next = renderNextStepBar()
      if (next) old.replaceWith(next)
      else old.remove()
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
        h('div', { class: 'wd-center', 'data-region': 'center' }, renderRunBar(), renderEditorPane(), renderNotePeekDrawer()),
        showRight ? [renderPaneSplitter('right'), S.ui.dockNote ? renderDockPane() : renderMaterialsPane()] : renderRail('right'),
        renderHistoryDrawer(),
      )
    }

    function renderHome() {
      const zOk = S.data.health && S.data.health.zotero
      const zPending = !S.data.health && S.transient.healthPending
      return h('div', { class: 'wd-home wd-scroll', 'data-scroll-key': 'home' },
        h('div', { class: 'wd-home-inner' },
          h('h1', null, '写作台'),
          h('div', { class: 'wd-sub' }, '把 Zotero 文献、笔记资料、章节大纲和 AI 初稿放在同一张桌面上。'),
          h('div', { class: 'wd-home-status' + (zOk ? '' : ' off') },
            h('span', { class: 'dot' }),
            zPending
              ? h('span', null, '正在检查本地 Zotero MCP 连接…')
              : zOk
                ? h('span', null, '本地 Zotero MCP 已连接，可以创建项目并同步文献。')
                : h('span', null, '未连接到本地 Zotero MCP 服务（http://127.0.0.1:23120/mcp）。请确认 Zotero 与 Zotero MCP 插件正在运行。', S.data.health?.error ? `（${S.data.health.error}）` : ''),
          ),
          h('div', { style: { display: 'flex', alignItems: 'center', gap: '10px' } },
            h('button', { class: 'wd-btn wd-btn-primary', onClick: openNewProjectModal }, ic('plus', 15), '新建写作项目'),
            h('button', { class: 'wd-btn', onClick: loadProjects }, ic('refresh', 14), '刷新'),
            h('button', { class: 'wd-btn', onClick: openTrashModal }, ic('trash', 14), '回收站'),
            h('span', { class: 'wd-faint', style: { fontSize: '12px' } }, `数据保存在本机 ${S.data.dataDir || S.data.health?.dataDir || ''}`),
          ),
          S.data.projects.length
            ? h('div', { class: 'wd-cards' }, S.data.projects.map(p =>
                h('div', { class: 'wd-card', onClick: () => selectProject(p.id) },
                  h('div', { class: 'wd-card-title' }, p.name),
                  h('div', { class: 'wd-card-meta' },
                    h('span', { class: 'wd-badge' }, `${p.chapterCount || 0} 节`),
                    h('span', { class: 'wd-badge' }, `${p.wordCount || 0} 字`),
                    h('span', { class: 'wd-badge' }, `${p.refCount || 0} 文献`),
                    h('span', { class: 'wd-badge' }, `${p.noteCount || 0} 笔记`),
                    p.fileCount ? h('span', { class: 'wd-badge' }, `${p.fileCount} 资料`) : null,
                  ),
                  h('div', { class: 'wd-card-foot' },
                    h('span', null, `更新于 ${fmtTime(p.updatedAt)}`),
                    h('span', null, p.citationStyle === 'apa' ? 'APA 7' : 'GB/T 7714'),
                  ),
                )))
            : h('div', { class: 'wd-empty' }, '还没有写作项目。点击「新建写作项目」开始：项目会自动在 Zotero 的「写作项目」文件夹下建立对应集合。'),
        ))
    }
