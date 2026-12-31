    /* ───────────────────────── mount / dispose ───────────────────────── */

    let accentObserver = null

    /* 样式表按需注入：只有真正挂载写作台时才把 STYLE_SHEET 放进 document.head，
       不再在插件 apply() 时就注入整份 CSS（不开写作台时不解析 600KB+ 样式）。 */
    let injectedStyleEl = null
    function ensureStyles() {
      if (injectedStyleEl && injectedStyleEl.isConnected) return
      let el = document.getElementById('wd-styles')
      if (!el) {
        el = document.createElement('style')
        el.id = 'wd-styles'
        el.textContent = STYLE_SHEET
        document.head.appendChild(el)
      }
      injectedStyleEl = el
    }
    function releaseStyles() {
      const el = injectedStyleEl || document.getElementById('wd-styles')
      if (el && el.remove) el.remove()
      injectedStyleEl = null
    }

    /* ───────────────────────── 宿主明暗判定 ───────────────────────── */
    let themeObserver = null

    /**
     * 写作台自带表面色与强调色（不再继承宿主 --dsw-alias-*，否则宿主近黑的品牌色会让整站只剩黑白），
     * 但明暗仍要跟随宿主：读宿主 --dsw-alias-bg-base 的实际颜色判断深浅，写到 <html data-wd-theme>。
     * 宿主未提供该变量时返回 null，交给 CSS 的 prefers-color-scheme 兜底。
     */
    function detectHostTheme() {
      try {
        const scope = (rootEl && rootEl.isConnected ? rootEl : document.body) || document.documentElement
        if (!scope || !scope.appendChild || typeof getComputedStyle !== 'function') return null
        const probe = document.createElement('span')
        probe.style.cssText = 'position:absolute;left:-9999px;top:-9999px;visibility:hidden;color:var(--dsw-alias-bg-base)'
        scope.appendChild(probe)
        const cs = getComputedStyle(probe)
        const raw = String((cs && cs.getPropertyValue && cs.getPropertyValue('--dsw-alias-bg-base')) || '').trim()
        const color = String((cs && cs.color) || '')
        if (probe.remove) probe.remove()
        else if (probe.parentNode && probe.parentNode.removeChild) probe.parentNode.removeChild(probe)
        if (!raw) return null
        const m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/.exec(color)
        if (!m) return null
        const lum = (0.2126 * Number(m[1]) + 0.7152 * Number(m[2]) + 0.0722 * Number(m[3])) / 255
        return lum < 0.5 ? 'dark' : 'light'
      } catch { return null }
    }

    /* ───────────────────────── 时段自动主题（白天宣纸衬线 · 夜间灯下墨） ───────────────────────── */
    /** 夜间口径：18:00 – 次日 06:00。 */
    const WD_NIGHT_FROM = 18
    const WD_DAY_FROM = 6
    function isNightHour(now) {
      const h = (now instanceof Date ? now : new Date()).getHours()
      return h >= WD_NIGHT_FROM || h < WD_DAY_FROM
    }

    /** 把 paperTheme 偏好解析成实际生效的纸色 key（xuan / warm / ivory / bamboo / lotus / gujuan / ink / nightblue）。
     *  auto-time：18:00–06:00 灯下墨，其余宣纸；auto：跟随宿主明暗（宿主暗 → 灯下墨，亮 → 宣纸；宿主无可判定时看系统偏好）。 */
    function effectivePaperTheme(pref) {
      const v = pref === undefined ? (S && S.ui ? S.ui.paperTheme : 'xuan') : pref
      if (v === 'auto-time') return isNightHour() ? 'ink' : 'xuan'
      if (v === 'auto') {
        let host = null
        try { host = detectHostTheme() } catch { host = null }
        if (!host) {
          try { host = (typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light' } catch { host = 'light' }
        }
        return host === 'dark' ? 'ink' : 'xuan'
      }
      return (typeof WD_PAPER_THEMES !== 'undefined' && WD_PAPER_THEMES.includes(v)) ? v : 'xuan'
    }

    let timeThemeTimer = null
    let onTimeThemeVisibility = null
    /** 时段自动主题：每分钟对一次表（到了 6:00 / 18:00 自动切换），其它主题下不做事。 */
    function ensureTimeThemeWatch() {
      if (timeThemeTimer) return
      try {
        timeThemeTimer = setInterval(() => {
          if (!S || !S.ui || S.ui.paperTheme !== 'auto-time') return
          try { applyHostTheme() } catch { /* ignore */ }
          try { applyAppearance() } catch { /* ignore */ }
        }, 60 * 1000)
        if (timeThemeTimer && typeof timeThemeTimer.unref === 'function') timeThemeTimer.unref()
        if (typeof document !== 'undefined' && document.addEventListener) {
          onTimeThemeVisibility = () => {
            if (document.visibilityState !== 'visible') return
            if (!S || !S.ui || S.ui.paperTheme !== 'auto-time') return
            try { applyHostTheme() } catch { /* ignore */ }
            try { applyAppearance() } catch { /* ignore */ }
          }
          document.addEventListener('visibilitychange', onTimeThemeVisibility)
        }
      } catch { timeThemeTimer = null; onTimeThemeVisibility = null }
    }

    /** 清理时段自动主题的定时器与监听器（卸载时调用，详见 dispose）。 */
    function disposeTimeThemeWatch() {
      if (timeThemeTimer) { try { clearInterval(timeThemeTimer) } catch { /* ignore */ } timeThemeTimer = null }
      if (onTimeThemeVisibility && typeof document !== 'undefined') {
        try { document.removeEventListener('visibilitychange', onTimeThemeVisibility) } catch { /* ignore */ }
      }
      onTimeThemeVisibility = null
    }

    function applyHostTheme() {
      try {
        const de = document.documentElement
        if (!de || !de.setAttribute) return
        // 解析出生效纸色：深色纸色（ink / nightblue）切深色令牌，其余一律浅色；auto 已在 effectivePaperTheme 里按宿主明暗解析
        const pref = S && S.ui ? S.ui.paperTheme : 'auto'
        const eff = effectivePaperTheme(pref)
        const next = isDarkPaperTheme(eff) ? 'dark' : 'light'
        if (de.getAttribute('data-wd-theme') !== next) de.setAttribute('data-wd-theme', next)
      } catch { /* 保持 CSS 兜底 */ }
    }

    let hostThemeMediaQuery = null
    let onHostThemeMediaChange = null
    function watchHostTheme() {
      ensureTimeThemeWatch()
      if (themeObserver) return
      try {
        themeObserver = new MutationObserver(() => { try { applyHostTheme() } catch { /* ignore */ } try { applyAppearance() } catch { /* ignore */ } })
        themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] })
      } catch { themeObserver = null }
      const mq = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)')
      if (mq && mq.addEventListener) {
        hostThemeMediaQuery = mq
        onHostThemeMediaChange = () => applyHostTheme()
        mq.addEventListener('change', onHostThemeMediaChange)
      }
    }

    /* —— 宿主左侧栏协作：进入写作台时自动收起 DSH 侧栏（退出写作台时若侧栏是自己收起的，再还回去） —— */
    let hostLayout = null
    let autoCollapsedHostSidebar = false
    let hostSidebarObserver = null

    /** 由 plugin entry 注入宿主的 ctx.layout（只用到 toggleSidebar；拿不到就退化为不自动收起）。 */
    function setHostLayout(layout) {
      hostLayout = layout && typeof layout.toggleSidebar === 'function' ? layout : null
    }

    /** 宿主侧栏当前是否处于收起态：宿主在 frame 上写 data-sidebar-collapsed（宽屏=栏宽 0，窄屏=抽屉关闭）。 */
    function hostSidebarCollapsed() {
      try { return !!document.querySelector('[data-sidebar-collapsed]') } catch { return false }
    }

    /**
     * 从 DSH 左侧栏点击「写作台」进入本页时把宿主侧栏收起，让写作台占满整窗。
     * 只主动收一次；之后用户自己重新展开侧栏，尊重用户选择，不再强行收起。
     */
    function collapseHostSidebarForDesk() {
      if (disposed || !rootEl || !hostLayout || hostSidebarCollapsed() || S.ui.shellOverlay === false) return false
      try {
        hostLayout.toggleSidebar()
        autoCollapsedHostSidebar = true
        return true
      } catch { return false }
    }

    function watchHostSidebarState() {
      if (hostSidebarObserver || typeof MutationObserver === 'undefined' || !document) return
      try {
        hostSidebarObserver = new MutationObserver(() => {
          // 侧栏被用户重新展开：这次收起已不再归本页负责，离开时也不该替用户收起
          if (autoCollapsedHostSidebar && !hostSidebarCollapsed()) autoCollapsedHostSidebar = false
        })
        hostSidebarObserver.observe(document.documentElement || document.body, { attributes: true, attributeFilter: ['data-sidebar-collapsed'], subtree: true })
      } catch { hostSidebarObserver = null }
    }

    /** 卸载写作台时：只有侧栏仍保持我们收起的状态，才还原为展开；用户手动展开过则不动。 */
    function releaseHostSidebarIfNeeded() {
      const restore = autoCollapsedHostSidebar
      autoCollapsedHostSidebar = false
      if (hostSidebarObserver) { try { hostSidebarObserver.disconnect() } catch { /* ignore */ } hostSidebarObserver = null }
      if (!restore || !hostLayout) return
      setTimeout(() => {
        try { if (hostSidebarCollapsed() && hostLayout) hostLayout.toggleSidebar() } catch { /* ignore */ }
      }, 0)
    }

    /* —— 自动收起 DSH 侧栏 —— */

    /** 把「自动收起 DSH 侧栏」状态同步到根节点（只是状态类；不再有 fixed 覆盖层，安全区由 --dsh-frame-top-clearance 驱动）。 */
    function applyShellOverlayDom() {
      if (!rootEl || !rootEl.classList) return
      const on = S.ui.shellOverlay !== false
      rootEl.classList.toggle('wd-auto-sidebar', on)
    }

    /** #8 界面密度：把偏好写到根节点 data-density（CSS 层只收紧间距/控件高度，不改内容与排版 token）。 */
    function applyDensityDom() {
      if (!rootEl || !rootEl.getAttribute) return
      const mode = (appPref('uiDensity', 'comfortable') === 'compact') ? 'compact' : 'comfortable'
      if (rootEl.getAttribute('data-density') !== mode) rootEl.setAttribute('data-density', mode)
    }

    function setUiDensity(mode) {
      const next = mode === 'compact' ? 'compact' : 'comfortable'
      saveAppPrefs({ uiDensity: next })
      applyDensityDom()
      try { toast(next === 'compact' ? tr('common.uiDensityCompact') : tr('common.uiDensityComfortable')) } catch { /* ignore */ }
    }

    function setShellOverlay(on) {
      const next = !!on
      S.ui.shellOverlay = next
      saveAppPrefs({ shellOverlay: next })
      applyShellOverlayDom()
      if (next) {
        collapseHostSidebarForDesk()
      } else if (hostLayout && hostSidebarCollapsed()) {
        try { hostLayout.toggleSidebar(); autoCollapsedHostSidebar = false } catch { /* ignore */ }
      }
      render()
      if (!next && hostLayout && !hostSidebarCollapsed()) toast(tr('common.autoCollapseDisabledDSHSidebar'))
    }

    /**
     * 宿主主题里的 brand-primary 可能是浅色（深色模式下它等于 label-primary，即近白）。
     * 主按钮用主色做底，文字颜色必须跟着主色亮度走，否则会白底白字。
     */
    function syncAccentContrast() {
      try {
        const scope = (rootEl && (rootEl.querySelector('.wd-app') || rootEl)) || document.body
        if (!scope) return
        const probe = document.createElement('span')
        probe.style.cssText = 'position:absolute;left:-9999px;top:-9999px;visibility:hidden;color:var(--wd-accent)'
        scope.appendChild(probe)
        const color = getComputedStyle(probe).color
        probe.remove()
        const cv = document.createElement('canvas')
        cv.width = cv.height = 1
        const g = cv.getContext('2d', { willReadFrequently: true })
        if (!g) return
        g.fillStyle = color
        g.fillRect(0, 0, 1, 1)
        const d = g.getImageData(0, 0, 1, 1).data
        if (!d[3]) return
        const lin = v => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4) }
        const lum = 0.2126 * lin(d[0]) + 0.7152 * lin(d[1]) + 0.0722 * lin(d[2])
        const next = lum > 0.4 ? '#0f1115' : '#ffffff'
        const de = document.documentElement
        if (de.style.getPropertyValue('--wd-on-accent') !== next) de.style.setProperty('--wd-on-accent', next)
      } catch { /* 保持默认白字 */ }
    }

    let accentMediaQuery = null
    let onAccentMediaChange = null
    function watchAccentContrast() {
      if (accentObserver) return
      try {
        accentObserver = new MutationObserver(() => syncAccentContrast())
        const opts = { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] }
        accentObserver.observe(document.documentElement, opts)
        if (document.body) accentObserver.observe(document.body, opts)
      } catch { accentObserver = null }
      const mq = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)')
      if (mq && mq.addEventListener) {
        accentMediaQuery = mq
        onAccentMediaChange = () => syncAccentContrast()
        mq.addEventListener('change', onAccentMediaChange)
      }
    }

    /* ───────────────────────── narrow layout ───────────────────────── */
    let resizeTimer = null
    let resizeObserver = null

    /** 重新读了偏好 / 切换项目后调用：下一次渲染按当前宽度重新写 data-narrow（applyNarrowLayout 每次都会比对当前值）。 */
    function invalidateNarrowLayout() { /* applyNarrowLayout 已按当前宽度比对，无需额外失效 */ }

    /**
     * 窄窗口：按插件面板的实际宽度写 data-narrow（1 ≤940，2 ≤760），只做 CSS 层的收紧
     * （内边距、字号、素材页主从栏合并等）。面板的开关与宽度交给纸面预算（19i-pane-resize.js）统一决定，
     * 这里不再自动收栏——两套阈值同时管一件事，会在常见宽度（1100 上下）来回跳。
     * 返回是否改动了状态（只影响 data-narrow，不需要重绘）。
     */
    function applyNarrowLayout() {
      const w = (rootEl && rootEl.clientWidth) || window.innerWidth || 0
      const level = w < 760 ? 2 : w < 940 ? 1 : 0
      if (rootEl) {
        const cur = rootEl.getAttribute('data-narrow')
        const next = level ? String(level) : null
        if (cur !== next) { if (next) rootEl.setAttribute('data-narrow', next); else rootEl.removeAttribute('data-narrow') }
        // #6：覆盖壳下的红绿灯安全区由顶栏自己的 padding-top / 可拖拽区域处理，不再使用旧的顶栏补丁
      }
      return false
    }

    function onWindowResize() {
      clearTimeout(resizeTimer)
      resizeTimer = setTimeout(() => {
        // 尺寸变化会改变可滚高度：进行中的回弹位移立刻归位，避免留在错位状态
        stopOverscroll()
        // 助手全屏工作台：窄窗 / 宽窗切换需要重画三栏（不跑写作区面板的窄窗与纸面预算）
        if (typeof assistantStudioActive === 'function' && assistantStudioActive()) { clearAssistantStudioFit(); render(); return }
        applyNarrowLayout()
        const budgetChanged = applyWidthBudget()
        let aiwModeFlip = false
        try {
          if (S.ui.aiw && S.ui.aiw.open && rootEl) {
            const wantFlow = typeof aiwSlotInFlow === 'function' && aiwSlotInFlow()
            const hasSlot = !!rootEl.querySelector('.wd-aiw-slot')
            if (wantFlow !== hasSlot) aiwModeFlip = true
          }
        } catch { /* ignore */ }
        if (budgetChanged || aiwModeFlip) render()
        else if (typeof assistantV2State !== 'undefined' && assistantV2State.open) render()
        // 宽度变化会改变正文折行：镜像层（引用胶囊 / 段落槽标记）需要重新对齐
        else if (S.ui.mode === 'body') refreshBodyMirrors()
        else scheduleMirrorRefresh()
      }, 150)
    }

    function onVisibilityHide() {
      if (document.visibilityState === 'hidden') { try { emergencyBackupPending() } catch { /* ignore */ } }
    }

    /* ③/④ 正文滚动条默认隐形：滚动时给滚动容器加 .is-scroll-active 短暂显示（样式见 01d 末尾），停手约 0.9s 后移除。
     * scroll 事件不冒泡，只能在捕获阶段监听；同一监听函数重复 addEventListener 会被浏览器自动去重，重挂载时安全。 */
    const BODY_SCROLL_CLASSES = ['wd-paper-scroll', 'wd-body-scroll']
    let bodyScrollActiveEl = null
    let bodyScrollCleanupTimer = 0
    function onBodyScrollCapture(e) {
      const t = e && e.target
      if (!t || !t.classList || typeof t.classList.contains !== 'function') return
      if (!BODY_SCROLL_CLASSES.some(c => t.classList.contains(c))) return
      if (bodyScrollActiveEl && bodyScrollActiveEl !== t) bodyScrollActiveEl.classList.remove('is-scroll-active')
      t.classList.add('is-scroll-active')
      bodyScrollActiveEl = t
      clearTimeout(bodyScrollCleanupTimer)
      bodyScrollCleanupTimer = setTimeout(() => {
        if (bodyScrollActiveEl) bodyScrollActiveEl.classList.remove('is-scroll-active')
        bodyScrollActiveEl = null
      }, 900)
    }

    function mountApp(el) {
      // 宿主可能在上次卸载后重新挂载本组件：必须先复位生命周期标记，否则 render() / bootstrap()
      // 会一直因 disposed === true 直接返回，界面永远停在「正在加载写作台…」。
      disposed = false
      autoCollapsedHostSidebar = false
      rootEl = el
      ensureStyles()
      rootEl.innerHTML = ''
      try { setUiLanguage(appPref('uiLanguage', 'auto'), { persist: false }) } catch { /* ignore */ }
      rootEl.appendChild(h('div', { class: 'wd-app' }, renderSkeleton('shell')))
      applyHostTheme()
      watchHostTheme()
      syncAccentContrast()
      watchAccentContrast()
      bindShortcuts()
      window.addEventListener('resize', onWindowResize)
      // 退出 / 切走 / 关闭面前把未落盘草稿写进应急槽；正常自动保存成功后会自动清理
      window.addEventListener('beforeunload', emergencyBackupPending)
      window.addEventListener('pagehide', emergencyBackupPending)
      document.addEventListener('visibilitychange', onVisibilityHide)
      // ③/④ 正文滚动条：仅在滚动时短暂出现（捕获阶段监听不冒泡的 scroll 事件）
      document.addEventListener('scroll', onBodyScrollCapture, true)
      // 所有内部滚动容器的「跟手回弹」（模块 19zz-overscroll，全局滚轮监听，无需逐容器绑定）
      mountOverscroll()
      // 注释等非编辑器区域的文献引用点击（处理器在 19u-rich-chapter.js）
      document.addEventListener('click', onRichCiteClick)
      // 非按钮可点元素（列表行 / 卡片主体 / 文本入口）的 Enter / Space 键盘激活（委托，覆盖挂在 body 上的弹层）
      document.addEventListener('keydown', onPressableKeydown)
      // 统一 tooltip 层：把界面里已有的原生 title 升级为可样式化的浮层（委托，卸载摘掉）
      bindTooltip()
      // 面板从隐藏变为显示、或宿主改动了面板宽度时不会触发 window resize，这里一并监听。
      try {
        if (typeof ResizeObserver !== 'undefined') { resizeObserver = new ResizeObserver(onWindowResize); resizeObserver.observe(rootEl) }
      } catch { resizeObserver = null }
      // 宿主布局服务 / data-sidebar-collapsed 在首帧之后才稳定：稍等一拍再收起宿主侧栏
      setTimeout(() => {
        if (disposed || !rootEl) return
        collapseHostSidebarForDesk()
        watchHostSidebarState()
        applyNarrowLayout()
      }, 80)
      bootstrap()
      return {
        dispose() {
          disposed = true
          // 先关掉可能挂载在 body 上的弹层（注释卡片内可能有未提交的编辑，关闭时按正常路径落盘）
          try { closeRichCommentPopover() } catch { /* ignore */ }
          try { closeCommentCitationPicker() } catch { /* ignore */ }
          try { closeRichCitePicker() } catch { /* ignore */ }
          try { closeTableMenu() } catch { /* ignore */ }
          try { closeSelToolbar() } catch { /* ignore */ }
          try { closeAiPopover() } catch { /* ignore */ }
          try { closeCitePicker() } catch { /* ignore */ }
          try { closeMenus() } catch { /* ignore */ }
          // 笔记详情里 550ms 防抖窗口内的草稿：先把保存请求发出去（不 await，请求在首个 await 前已发出），
          // 再把当前草稿同步写进应急槽（保存失败或立刻被杀进程都还能恢复）
          try { if (S.transient.libDetailState && S.transient.libDetailState.dirty) flushLibDetailNote() } catch { /* ignore */ }
          try { emergencyBackupPending() } catch { /* ignore */ }
          try { if (saveDirty) flushSave() } catch { /* ignore */ }
          // 销毁 ProseMirror 实例并清掉跨挂载的模块级缓存，避免重新挂载后编辑器句柄 / 占位高度残留
          try { destroyRichEditors(rootEl || undefined) } catch { /* ignore */ }
          try { resetRichChapterRuntime() } catch { /* ignore */ }
          try { resetBodyRuntime() } catch { /* ignore */ }
          try { resetLibDetail() } catch { /* ignore */ }
          try { resetNoteSearch() } catch { /* ignore */ }
          try { resetRichMediaBlobCache('') } catch { /* ignore */ }
          clearWordCountCache()
          if (accentObserver) { try { accentObserver.disconnect() } catch { /* ignore */ } accentObserver = null }
          if (themeObserver) { try { themeObserver.disconnect() } catch { /* ignore */ } themeObserver = null }
          disposeTimeThemeWatch()
          if (hostThemeMediaQuery && onHostThemeMediaChange) {
            try { hostThemeMediaQuery.removeEventListener('change', onHostThemeMediaChange) } catch { /* ignore */ }
          }
          hostThemeMediaQuery = null
          onHostThemeMediaChange = null
          if (accentMediaQuery && onAccentMediaChange) {
            try { accentMediaQuery.removeEventListener('change', onAccentMediaChange) } catch { /* ignore */ }
          }
          accentMediaQuery = null
          onAccentMediaChange = null
          unbindShortcuts()
          window.removeEventListener('resize', onWindowResize)
          window.removeEventListener('beforeunload', emergencyBackupPending)
          window.removeEventListener('pagehide', emergencyBackupPending)
          document.removeEventListener('visibilitychange', onVisibilityHide)
          document.removeEventListener('scroll', onBodyScrollCapture, true)
          unmountOverscroll()
          document.removeEventListener('click', onRichCiteClick)
          unbindTooltip()
          document.removeEventListener('keydown', onPressableKeydown)
          if (resizeObserver) { try { resizeObserver.disconnect() } catch { /* ignore */ } resizeObserver = null }
          releaseHostSidebarIfNeeded()
          clearTimeout(bodyScrollCleanupTimer)
          bodyScrollCleanupTimer = 0
          if (bodyScrollActiveEl) { try { bodyScrollActiveEl.classList.remove('is-scroll-active') } catch { /* ignore */ } bodyScrollActiveEl = null }
          clearTimeout(resizeTimer)
          // 章节会话计时器 / 重算防抖：卸载后不能继续常驻轮询
          try {
            if (S.transient.writingSession && S.transient.writingSession.timer) clearInterval(S.transient.writingSession.timer)
            S.transient.writingSession = { projectId: '', chapterId: '', dayKey: '', startedAt: 0, timer: null }
          } catch { /* ignore */ }
          try { if (S.transient.heavyMetaTimer) clearTimeout(S.transient.heavyMetaTimer); S.transient.heavyMetaTimer = null } catch { /* ignore */ }
          // Zotero 媒体预取排队定时器：卸载后不能继续发请求
          try {
            if (S.transient.zoteroPrefetchTimer) clearTimeout(S.transient.zoteroPrefetchTimer)
            S.transient.zoteroPrefetchTimer = 0
            S.transient.zoteroPrefetchPending.length = 0
          } catch { /* ignore */ }
          if (S.transient.historyEsc) { document.removeEventListener('keydown', S.transient.historyEsc, true); S.transient.historyEsc = null }
          clearTimeout(saveTimer)
          saveTimer = null
          clearTimeout(toastTimer)
          // 中止所有在途流与后台任务：卸载后回调不能再改状态或弹提示
          try { assistantV2ClearState() } catch { /* ignore */ }
          try {
            const aw = S.transient.aiwTask
            if (aw && aw.abortController && aw.status === 'streaming') { try { aw.abortController.abort() } catch { /* ignore */ } }
            if (!aw || aw.status !== 'applying') S.transient.aiwTask = null   // applying 的写入已在服务端执行，留着结果与撤销入口
          } catch { /* ignore */ }
          try { if (S.cache.aiThreads && S.cache.aiThreads.forEach) S.cache.aiThreads.forEach(t => { if (t && t.controller) { try { t.controller.abort() } catch { /* ignore */ } } }) } catch { /* ignore */ }
          try { if (S.transient.importProgress && S.transient.importProgress.cancel) S.transient.importProgress.cancel() } catch { /* ignore */ }
          if (S.transient.abort) { try { S.transient.abort.abort() } catch { /* ignore */ } S.transient.abort = null }
          closeAllModals()
          const host = document.getElementById('wd-toasts')
          if (host) host.remove()
          releaseStyles()
          rootEl = null
        },
      }
    }
