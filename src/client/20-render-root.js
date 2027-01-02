    /* ───────────────────────── render root ───────────────────────── */

    function captureFocus() {
      const ae = document.activeElement
      if (!ae || !rootEl || !rootEl.contains(ae)) return null
      const key = ae.dataset && ae.dataset.focusKey
      if (!key) return null
      const state = { key, start: null, end: null }
      try { state.start = ae.selectionStart; state.end = ae.selectionEnd } catch { /* ignore */ }
      return state
    }

    function restoreFocus(state) {
      if (!state) return
      const el = rootEl.querySelector(`[data-focus-key="${state.key}"]`)
      if (!el) return
      try {
        el.focus({ preventScroll: true })
        if (state.start !== null && typeof el.setSelectionRange === 'function') {
          el.setSelectionRange(state.start, state.end)
        }
      } catch { /* ignore */ }
    }

    /** ② 提纲中栏规划稿的滚动位置按「项目 id + 章节 id」跨重绘记忆：切新章回顶部，切回旧章恢复原位置。 */
    function planScrollMemKey(key) {
      return String(S.data.project && S.data.project.id || '') + '::' + String(key || '')
    }
    function rememberPlanScroll(key, top, left) {
      if (!/^org-plan:/.test(String(key || ''))) return
      const mem = S.transient.planScrollMem
      const k = planScrollMemKey(key)
      if (!top && !left) { delete mem[k]; return }
      mem[k] = { top: Number(top) || 0, left: Number(left) || 0 }
      const keys = Object.keys(mem)
      if (keys.length > 120) for (const old of keys.slice(0, keys.length - 120)) delete mem[old]
    }
    function savedPlanScroll(key) {
      if (!/^org-plan:/.test(String(key || ''))) return null
      return S.transient.planScrollMem[planScrollMemKey(key)] || null
    }

    function captureScroll() {
      const map = {}
      if (!rootEl) return map
      for (const el of rootEl.querySelectorAll('[data-scroll-key]')) {
        const key = (el.dataset && el.dataset.scrollKey) || (el.getAttribute && el.getAttribute('data-scroll-key')) || ''
        map[key] = { top: el.scrollTop, left: el.scrollLeft }
        rememberPlanScroll(key, el.scrollTop, el.scrollLeft)
      }
      return map
    }

    function restoreScroll(map) {
      if (!rootEl || !map) return
      for (const el of rootEl.querySelectorAll('[data-scroll-key]')) {
        const key = (el.dataset && el.dataset.scrollKey) || (el.getAttribute && el.getAttribute('data-scroll-key')) || ''
        const v = map[key] || savedPlanScroll(key)
        if (!v) continue
        if (v.top) el.scrollTop = v.top
        if (v.left) el.scrollLeft = v.left
      }
    }

    const REGION_BUILDERS = {
      lib: () => buildLibraryInner(),
      outline: () => (S.ui.mode === 'body' ? buildBodyOutlineRegion() : buildOutlineRegion()),
      materials: () => { const body = buildMaterialsBody(); syncMaterialsChrome(); return body },
      'materials-pane': () => materialsPaneChildren(),
      'board-pool': () => boardPoolCol(),
      center: () => (S.ui.mode === 'body' ? renderBodyCenter() : renderEditorPane()),
      history: () => renderVersionsTab(),
      // 助手停靠右栏（宽屏占右栏槽位）：切换会话历史 / 来源页、重试加载只重画这一栏，不再整页重绘
      'assistant-dock': () => { const node = assistantV2SheetOrCardNode(); try { assistantV2WireListScroll() } catch { /* ignore */ } return node },
    }

    /** 正文视图里的动态分区：body:<节点 id>（单节）、body-checks（右栏）与 overview-checks（项目总览弹层里的规范检查）。 */
    function regionBuilder(name) {
      if (REGION_BUILDERS[name]) return REGION_BUILDERS[name]
      if (name === 'overview-checks') return () => renderBodyRegion(name)
      if (typeof name === 'string' && name.startsWith('body')) return () => renderBodyRegion(name)
      return null
    }

    /** 分区重绘前清掉指向旧节点的缓存（如 AI 预览的流式输出节点、引用选择器）。 */
    const REGION_RESET = {
      center: () => { els.previewText = null; els.previewCount = null; closeCitePicker(); closeSelToolbar(); closeAiPopover() },
    }

    /**
     * 就地重绘某个带 data-region 的分区，保留该分区内的滚动位置与焦点；找不到宿主时回退整树 render()。
     * focusState 省略时自己捕获并还原焦点；refreshRegions() 会先捕获一次、统一在最后还原。
     */
    function refreshRegion(name, focusState) {
      if (!rootEl || disposed) return
      let host = rootEl.querySelector(`[data-region="${name}"]`)
      // 弹层里的分区（如项目总览的「规范检查」）挂在 document.body 上，不在 rootEl 内：按文档顺序找最后一个可见宿主
      if (!host && typeof document !== 'undefined') {
        try {
          const list = document.querySelectorAll(`[data-region="${name}"]`)
          if (list.length) host = list[list.length - 1]
        } catch { /* ignore */ }
      }
      const build = regionBuilder(name)
      if (!host || !build) { render(); return }
      closeMenus()
      const ownFocus = focusState === undefined
      const focus = ownFocus ? captureFocus() : focusState
      const scroll = {}
      for (const el of host.querySelectorAll('[data-scroll-key]')) {
        const key = (el.dataset && el.dataset.scrollKey) || (el.getAttribute && el.getAttribute('data-scroll-key')) || ''
        scroll[key] = { top: el.scrollTop, left: el.scrollLeft }
        rememberPlanScroll(key, el.scrollTop, el.scrollLeft)
      }
      const reset = REGION_RESET[name]
      if (reset) reset()
      // 中栏重绘（挂接材料、改引用范围等）不应拆掉正在写的 ProseMirror 编辑器：
      // 章节单节与上级节点聚合纸面里的全部富文本编辑器，重绘后把同一个编辑器 DOM 原样搬进新宿主，撤销栈 / 选区都不丢。
      let preservedRich = []
      if (name === 'center' && S.ui.mode !== 'body' && typeof S.transient.richChapterEditors === 'object' && S.transient.richChapterEditors) {
        try {
          S.transient.richChapterEditors.forEach((entry, cid) => {
            const wrap = entry && entry.handle && entry.handle.view && entry.handle.view.dom ? entry.handle.view.dom.closest('.wd-rich-chapter-editor') : null
            if (entry && entry.mode !== 'body' && wrap && host.contains(wrap)) {
              preservedRich.push({ cid, mode: entry.mode, entry, wrap, hadFocus: wrap.contains(document.activeElement) })
            }
          })
        } catch { preservedRich = [] }
      }
      if (!preservedRich.length) destroyRichEditors(host)
      // 中心区域重绘前先收起查找条：防止 sticky 浮层被随宿主清除后留下孤儿状态（按住 ⌘F 可随时再开）
      try { host.querySelectorAll('.wd-findbar').forEach(fb => { if (fb && typeof fb._close === 'function') fb._close() }) } catch { /* ignore */ }
      let built = null
      try {
        host.innerHTML = ''
        built = build()
        appendChildren(host, [built])
      } catch (e) {
        host.innerHTML = ''
        host.appendChild(h('div', { class: 'wd-loading' }, tr('shell.renderError', { msg: e && e.message ? e.message : String(e) })))
      }
      for (const pr of preservedRich) {
        const newHost = host.querySelector(`.wd-rich-chapter-host[data-chapter-id="${pr.cid}"]`) || host.querySelector(`.wd-rich-body-host[data-chapter-id="${pr.cid}"]`)
        const stillLive = pr.entry && pr.entry.handle && S.transient.richChapterEditors.get(pr.cid) === pr.entry
        if (newHost && stillLive && built) {
          try {
            newHost.appendChild(pr.wrap)
            pr.entry.host = newHost
            // 保留的编辑器里还带着章节标题输入框（③ 单节挂在编辑器顶部）：大纲改名后局部重绘不会重建它，
            // 按当前大纲同步标题值，避免纸面标题停在大纲改名前的旧名。
            try {
              const curHit = findChapter(S.data.outline || [], pr.cid)
              const titleInp = curHit && pr.wrap && pr.wrap.querySelector ? pr.wrap.querySelector('.wd-chapter-title-editor') : null
              if (titleInp && titleInp.value !== String(curHit.node.title || '')) titleInp.value = String(curHit.node.title || '')
            } catch { /* ignore */ }
            // 局部重绘换掉了顶栏：把保留实例的工具条重新挂进新槽位并立即重绘（③ 单节 / 子树），
            // 再接入尺寸监听，让放不下的按钮照常收进「⋯」
            const tb = pr.entry.toolbar
            if (tb && tb.el && pr.entry.mode !== 'body') {
              if (typeof mountDocToolbarInSlot !== 'function' || !mountDocToolbarInSlot(tb.el)) pr.wrap.appendChild(tb.el)
              if (typeof tb.relayout === 'function') tb.relayout()
            }
            if (pr.entry.mode !== 'body' && pr.entry.mode !== 'subtree' && typeof pr.entry.paint === 'function') pr.entry.paint()
            if (pr.hadFocus && pr.entry.handle.focus) pr.entry.handle.focus()
          } catch { /* 移植失败则退回正常重建 */ }
        } else {
          try { if (pr.entry && pr.entry.handle) releaseRichEditorHandle(pr.entry.handle) } catch { /* ignore */ }
          if (newHost && !newHost.firstChild) {
            const cur = findChapter(S.data.outline || [], pr.cid)
            if (cur) {
              if (pr.mode === 'subtree') scheduleRichSubtreeMount(cur.node, newHost)
              else scheduleRichChapterMount(cur.node, newHost)
            }
          }
        }
      }
      // 工具条重绘和中栏局部重绘放在同一个刷新入口：子树 / 全稿的保留编辑器换了宿主后，
      // 新顶栏里的统一工具条要按「现在是否已连接」重新判定 idle，而不是沿用 build 时的旧判定
      if (preservedRich.length) {
        try { if (typeof paintUnifiedBodyRichToolbar === 'function') paintUnifiedBodyRichToolbar() } catch { /* ignore */ }
      }
      // 全稿章节局部重绘时，查找条浮层挂在滚动视口里、宿主在章节内部：旧正文一旦被换掉就关闭孤儿查找条
      try { closeStaleEditorFindBars() } catch { /* ignore */ }
      for (const el of host.querySelectorAll('[data-scroll-key]')) {
        const key = (el.dataset && el.dataset.scrollKey) || (el.getAttribute && el.getAttribute('data-scroll-key')) || ''
        const v = scroll[key] || savedPlanScroll(key)
        if (!v) continue
        if (v.top) el.scrollTop = v.top
        if (v.left) el.scrollLeft = v.left
      }
      if (ownFocus) restoreFocus(focus)
      // 局部刷新（如笔记标为已整理、添加正文注释）后同步顶部步骤条的待办提示与计数，避免要切视图才更新
      try { refreshFlowNavBadges() } catch { /* ignore */ }
      // 窗口 / 侧栏宽度变化后重算纸面预算：放不下时自动让位（重绘后几何签名不变，不会递归）
      if (applyWidthBudget()) { render(); return }
    }

    /** 依次就地重绘若干分区：只重绘当前存在的分区（宿主不在就跳过），一个都没有才整树 render()。 */
    function refreshRegions(names) {
      if (!rootEl || disposed) return
      const present = names.filter(n => regionBuilder(n) && rootEl.querySelector(`[data-region="${n}"]`))
      if (!present.length) { render(); return }
      const focus = captureFocus()
      for (const n of present) refreshRegion(n, focus)
      restoreFocus(focus)
    }

    /** 章节相关的变化（选中、增删、移动、定稿、导入、恢复、挂接材料）会波及的分区。 */
    function refreshChapterView() {
      // 目录结构变化先重写交叉引用标签，再重绘受影响的区域
      try { refreshOutlineXrefLabels() } catch { /* ignore */ }
      // body-checks 是 ④ 全稿右栏（注释 / 引用）：目录顺序变也会改变引用编号，必须一起重绘
      refreshRegions(['outline', 'center', 'materials', 'lib', 'body-checks'])
      // ③ 章节富文本编辑面刷新时沿用已挂载的 DOM，不会重新挂载引用节点：补刷一次引用编号，确保章节移动后编号立刻跟新顺序一致
      try { refreshRichCitationsInDom() } catch { /* ignore */ }
      // 章节增删 / 移动 / 空章变化也会改变顶部步骤条的待写、未归类与未提交计数；这里只更新既有节点，不整页重绘
      try { refreshFlowNavBadges() } catch { /* ignore */ }
    }

    /**
     * 素材数据（笔记 / 文献 / 文献批注 / AI 对话的列表、详情、计数、导入、同步）变化后的统一刷新入口：
     *   · ② 提纲：只重绘右栏「素材」池（board-pool），不重建中栏规划编辑器，也不丢右栏滚动 / 焦点；
     *   · ① 素材：重绘 lib（清单、右栏详情、左栏计数）；
     *   · ③ 章节 / ④ 全稿：重绘可见的材料与检查右栏（materials / body-checks / outline）。
     * opts.citations=true 时额外刷新章节富文本里的引用编号 / 标签（文献同步 / 题录修正后）。
     * 不要用整页 render() 或结构性的 refreshChapterView() 来同步素材数据。
     */
    function refreshMaterialViews(opts) {
      if (!rootEl || disposed) return
      if (S.ui.mode === 'library' && S.ui.noteView === 'board') {
        if (rootEl.querySelector('[data-region="board-pool"]')) refreshRegion('board-pool')
        else render()
      } else if (S.ui.mode === 'library') {
        refreshRegion('lib')
      } else {
        refreshRegions(['materials', 'body-checks', 'outline'])
      }
      // 顶部步骤条的收件箱 / 待写 / 检查计数在所有视图都跟着素材变化刷新
      try { refreshFlowNavBadges() } catch { /* ignore */ }
      if (opts && opts.citations) { try { refreshRichCitationsInDom() } catch { /* ignore */ } }
    }

    /**
     * ② 提纲：左栏选中章节 / 大纲结构变化（折叠展开、改名取消等）后的整板重绘。
     * 不能走 refreshMaterialViews()：它只重绘右栏素材池，左栏选中高亮与中栏规划稿不会跟着换；
     * 而 refreshRegion('lib') 会按当前选中重新构建三栏，并释放旧章节的规划编辑器。
     */
    function refreshBoardView() {
      if (!rootEl || disposed) return
      if (S.ui.mode === 'library' && S.ui.noteView === 'board') refreshRegion('lib')
      else render()
    }

    /** 3.1 skip link「跳到正文」：把焦点交给当前章节正文（富文本优先，旧 textarea 兜底）。 */
    function focusBodyForSkipLink() {
      if (!S.data.project || S.ui.view !== 'project') return
      const focusHere = () => {
        try {
          const cid = S.ui.selectedChapterId
          const map = S.transient.richChapterEditors
          const entry = (cid && map && map.get(cid)) || activeRichBodyEntry()
            || (map && map.size ? Array.from(map.values()).find(e => e && e.handle && e.handle.view && e.handle.view.focus) : null)
          if (entry && entry.handle && entry.handle.view && entry.handle.view.focus) { entry.handle.view.focus(); return true }
          const ta = (cid ? draftTextareaOf(cid) : null) || (rootEl && rootEl.querySelector('.wd-draft'))
          if (ta && ta.focus) { ta.focus(); return true }
        } catch { /* ignore */ }
        return false
      }
      if (S.ui.mode !== 'write' && S.ui.mode !== 'body') {
        setSeg('draft')
        setTimeout(() => { if (!focusHere()) toast(tr('shell.noChapterForBody'), 'warn') }, 0)
        return
      }
      if (!focusHere()) toast(tr('shell.noChapterForBody'), 'warn')
    }

    function render() {
      if (!rootEl || disposed) return
      // #8 界面密度：每次渲染同步根节点 data-density（紧凑 / 舒适）
      try { applyDensityDom() } catch { /* ignore */ }
      // 项目写作语言同步到根节点：图表题注等 CSS 文案随写作语言切换（与界面语言独立）
      try { if (rootEl.setAttribute) rootEl.setAttribute('data-writing-lang', writingLanguageIsEnglish() ? 'en' : 'zh') } catch { /* ignore */ }
      // #9 切换视图（①/②/③/④）时自动切换该视图自己的布局偏好
      try {
        if (syncPaneLayoutForView()) {
          invalidateNarrowLayout()
        }
      } catch { /* ignore */ }
      closeMenus()
      closeCitePicker()
      closeSelToolbar()
      closeAiPopover()
      if (typeof assistantCitePopClose === 'function') assistantCitePopClose()
      // AI 写作面板绑定打开时的视图：切到其他视图立即关闭，不跨章节 / 全稿 / 提纲 / 素材迁移
      try { if (typeof aiwReconcileViewBinding === 'function') aiwReconcileViewBinding() } catch { /* ignore */ }
      const focus = captureFocus()
      const scroll = captureScroll()
      els.previewText = null
      els.previewCount = null
      const locGate = typeof dataLocationGateMode === 'function' ? dataLocationGateMode() : ''
      if (locGate) {
        try {
          destroyRichEditors(rootEl)
          rootEl.innerHTML = ''
          const gateApp = h('div', { class: 'wd-app wd-app-gate', tabindex: '-1' }, renderLocationGate(locGate))
          applyAppearance(gateApp)
          rootEl.appendChild(gateApp)
          applyShellOverlayDom()
        } catch (e) {
          destroyRichEditors(rootEl)
          rootEl.innerHTML = ''
          rootEl.appendChild(h('div', { class: 'wd-loading' }, tr('shell.renderError', { msg: e && e.message ? e.message : String(e) })))
        }
        return
      }
      // P1：AI 助手工作区——沿用写作台共享顶栏，只把顶栏下的工作区换成三栏；不再另造一套顶条
      const studioOn = typeof assistantStudioActive === 'function' && assistantStudioActive()
      // 全屏 ↔ 侧栏切换会整树重绘；期间把章节富文本编辑器实例连同 DOM 先保留（逻辑同 refreshRegion）：
      // 进全屏时节点暂离 DOM 但不销毁，退回侧栏时挂回新宿主，避免每次切换都销毁并重新创建 ProseMirror（切视图卡顿的主因）。
      const preserveRich = []
      const keepRich = new Set()
      const wasStudioDom = !!rootEl.querySelector('.wd-aw-st')
      const togglingStudio = (studioOn && !wasStudioDom) || (!studioOn && wasStudioDom)
      // 侧栏 ↔ 全屏切换时把对话列表 DOM 连同事件一起暂存，签名一致则原样搬进新视图：
      // 不再把整段 Markdown 重新解析成节点，切过去的滚动和阅读位置都连续。其他重绘不保留，避免陈旧 DOM。
      try {
        const stAw = S.transient.assistantV2State
        if (stAw) {
          const prevList = togglingStudio ? rootEl.querySelector('.wd-aw-list') : null
          if (prevList && typeof assistantV2ChatListSig === 'function') {
            const prevSession = typeof assistantV2ActiveSession === 'function' ? assistantV2ActiveSession() : null
            stAw.chatListStash = { node: prevList, sig: assistantV2ChatListSig(prevSession, stAw.workspace) }
          } else stAw.chatListStash = null
        }
      } catch { /* ignore */ }
      // 普通整树重绘（③ 章节编辑中开关右栏 / 激活注释 / 提交版本等）同样保留正在写的 ProseMirror：
      // 只要重绘后的新树里还有同一章的宿主，就把同一个编辑器 DOM 原样搬过去（撤销栈 / 选区 / 焦点不丢）；
      // 切章、删章、进素材或全稿视图时找不到宿主，再按原路径释放。
      const inWriteView = S.ui.mode !== 'body' && S.ui.mode !== 'library'
      if ((togglingStudio || studioOn || inWriteView) && S.transient.richChapterEditors && typeof S.transient.richChapterEditors.forEach === 'function') {
        try {
          S.transient.richChapterEditors.forEach((entry, cid) => {
            const wrap = entry && entry.handle && entry.handle.view && entry.handle.view.dom ? entry.handle.view.dom.closest('.wd-rich-chapter-editor') : null
            if (!entry || entry.mode === 'body' || !wrap) return
            if (studioOn) {
              if (!togglingStudio && !entry._wdStudioParked) return // 全屏内重绘只续命已暂存的编辑器；退回侧栏才挂回
            } else if (!rootEl.contains(wrap)) return // 普通重绘只保留当前就在本视图 DOM 里的编辑器（已暂存 / 已脱离的不动）
            if (togglingStudio && studioOn) entry._wdStudioParked = true
            let hadFocus = false
            try { hadFocus = !!(document.activeElement && wrap.contains(document.activeElement)) } catch { /* ignore */ }
            preserveRich.push({ cid, entry, wrap, hadFocus })
            keepRich.add(entry.handle)
          })
        } catch { preserveRich.length = 0; keepRich.clear() }
      }
      try {
        destroyRichEditors(rootEl, keepRich)
        rootEl.innerHTML = ''
        const app = h('div', { class: 'wd-app' + (S.ui.focusMode && !studioOn && S.ui.mode !== 'library' && S.ui.view === 'project' ? ' is-focus' : '') + (studioOn ? ' is-aw-studio' : ''), tabindex: '-1' },
          // 3.1 写作台内第 1 站：首次 Tab 出现「跳到正文」，回车把焦点交给当前章节正文
          studioOn ? null : h('a', {
            class: 'wd-skip-link', href: '#', dataset: { skipLink: '1' },
            onClick: e => { if (e && e.preventDefault) e.preventDefault(); focusBodyForSkipLink() },
          }, tr('shell.skipToBody')),
          renderTopbar(),
          (S.ui.view === 'project' && S.data.project) ? renderArchiveBanner() : null,
          !S.transient.ready
            ? renderSkeleton('shell')
            : S.transient.initError
              ? h('div', { class: 'wd-loading' }, tr('shell.initFailed', { msg: S.transient.initError }))
              : studioOn
                ? renderAssistantStudio()
                : (S.ui.view === 'project' && S.data.project
                  ? renderWorkspace()
                  : renderHome()),
          (S.transient.ready && !S.transient.initError && !(assistantV2Enabled())) ? renderAiDrawerLayer() : null,
          (S.transient.ready && !S.transient.initError) ? renderAssistantWorkspaceLayer() : null,
        )
        applyAppearance(app)
        rootEl.appendChild(app)
        applyShellOverlayDom()
        if (!studioOn && preserveRich.length) {
          for (const pr of preserveRich) {
            const entry = pr.entry
            const map = S.transient.richChapterEditors
            const stillLive = !!(entry && entry.handle && map && map.get(pr.cid) === entry)
            let host = null
            if (stillLive) {
              try { host = rootEl.querySelector(`.wd-rich-chapter-host[data-chapter-id="${pr.cid}"]`) || rootEl.querySelector(`.wd-rich-body-host[data-chapter-id="${pr.cid}"]`) } catch { host = null }
            }
            if (host) {
              try {
                const placeholder = host.querySelector('.wd-rich-chapter-editor')
                if (placeholder && placeholder !== pr.wrap && placeholder.parentNode) placeholder.parentNode.removeChild(placeholder)
                host.appendChild(pr.wrap)
                entry.host = host
                delete entry._wdStudioParked
                // 重绘换掉了顶栏：把保留实例的工具条重新挂进新槽位并重排，否则工具条会随旧 DOM 一起消失
                if (!studioOn) {
                  const tb = entry.toolbar
                  if (tb && tb.el && entry.mode !== 'body') {
                    if (typeof mountDocToolbarInSlot !== 'function' || !mountDocToolbarInSlot(tb.el)) pr.wrap.appendChild(tb.el)
                    if (typeof tb.relayout === 'function') tb.relayout()
                  }
                  if (entry.mode !== 'subtree' && typeof entry.paint === 'function') { try { entry.paint() } catch { /* ignore */ } }
                  if (pr.hadFocus && entry.handle && typeof entry.handle.focus === 'function') { try { entry.handle.focus() } catch { /* ignore */ } }
                }
              } catch { try { releaseRichEditorHandle(entry.handle) } catch { /* ignore */ } }
            } else if (stillLive) {
              try { releaseRichEditorHandle(entry.handle) } catch { /* ignore */ }
              try { if (map.get(pr.cid) === entry) map.delete(pr.cid) } catch { /* ignore */ }
              delete entry._wdStudioParked
            }
          }
        }
        try {
          if (S.transient.activeDetailDrawerSpec && !document.querySelector('.wd-ddrawer-wrap')) {
            const spec = S.transient.activeDetailDrawerSpec
            openDetailDrawer(spec.kind, spec.id, spec.opts || {})
          }
        } catch { /* ignore */ }
        try {
          if ((typeof aiwIsOpenForCurrentView === 'function' ? aiwIsOpenForCurrentView() : (S.ui.aiw && S.ui.aiw.open)) && !document.querySelector('.wd-aiw-panel')) renderAiWritingPanel()
        } catch { /* ignore */ }
        { try { focusApplyDom() } catch { /* ignore */ } }
      } catch (e) {
        destroyRichEditors(rootEl, keepRich)
        for (const pr of preserveRich) { try { if (pr.entry && pr.entry.handle) releaseRichEditorHandle(pr.entry.handle); if (pr.entry) delete pr.entry._wdStudioParked } catch { /* ignore */ } }
        rootEl.innerHTML = ''
        rootEl.appendChild(h('div', { class: 'wd-loading' }, tr('shell.renderError', { msg: e && e.message ? e.message : String(e) })))
      }
      restoreScroll(scroll)
      if (S.transient.preview && S.transient.preview.streaming && els.previewText) {
        const pb = els.previewText.parentElement
        if (pb) pb.scrollTop = pb.scrollHeight
      }
      restoreFocus(focus)
      // 整树重绘后旧正文节点已不存在：浮动工具条与 AI 浮层都已收起，等下一次真实选区再出现
      // 助手全屏工作台有自己的三栏布局，不参与写作区面板的窄窗 / 纸面预算让位（避免改动写作时的面板开关状态）
      if (!studioOn) {
        // 窄窗口自动收起/恢复面板：开关有变化时再重绘一次（第二次调用 level 不变，不会递归）
        if (applyNarrowLayout()) queueMicrotask(render)
        // 纸面预算：面板组合把正文挤到最小宽度以下时自动让位（重绘后几何签名不变，不会递归）
        if (applyWidthBudget()) queueMicrotask(render)
      }
    }
