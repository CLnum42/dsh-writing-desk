    /* ───────────────────────── mount / dispose ───────────────────────── */

    let accentObserver = null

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

    function watchAccentContrast() {
      if (accentObserver) return
      try {
        accentObserver = new MutationObserver(() => syncAccentContrast())
        const opts = { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] }
        accentObserver.observe(document.documentElement, opts)
        if (document.body) accentObserver.observe(document.body, opts)
      } catch { accentObserver = null }
      const mq = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)')
      if (mq && mq.addEventListener) mq.addEventListener('change', () => syncAccentContrast())
    }

    /* ───────────────────────── narrow layout ───────────────────────── */
    let resizeTimer = null
    let resizeObserver = null

    /** 重新读了偏好 / 切换项目后调用：下一次渲染按当前宽度重新写 data-narrow（applyNarrowLayout 每次都会比对当前值）。 */
    function invalidateNarrowLayout() { /* applyNarrowLayout 已按当前宽度比对，无需额外失效 */ }

    /**
     * 窄窗口：按插件面板的实际宽度写 data-narrow（1 ≤940，2 ≤760），只做 CSS 层的收紧
     * （内边距、字号、资料库主从栏合并等）。面板的开关与宽度交给纸面预算（19i-pane-resize.js）统一决定，
     * 这里不再自动收栏——两套阈值同时管一件事，会在常见宽度（1100 上下）来回跳。
     * 返回是否改动了状态（只影响 data-narrow / data-flush，不需要重绘）。
     */
    function applyNarrowLayout() {
      const w = (rootEl && rootEl.clientWidth) || window.innerWidth || 0
      const level = w < 760 ? 2 : w < 940 ? 1 : 0
      if (rootEl) {
        const cur = rootEl.getAttribute('data-narrow')
        const next = level ? String(level) : null
        if (cur !== next) { if (next) rootEl.setAttribute('data-narrow', next); else rootEl.removeAttribute('data-narrow') }
        // 宿主收起侧栏时，写作台面板贴到窗口左缘：左上角是宿主的红绿灯 + 侧栏开关 / 新建会话按钮，
        // 顶栏要往下让位，否则「写作台」和项目下拉会和它们叠在一起。
        let flush = false
        try { flush = rootEl.getBoundingClientRect().left < 16 } catch { flush = false }
        if (flush) rootEl.setAttribute('data-flush', '1'); else rootEl.removeAttribute('data-flush')
      }
      return false
    }

    function onWindowResize() {
      clearTimeout(resizeTimer)
      resizeTimer = setTimeout(() => {
        applyNarrowLayout()
        if (applyWidthBudget()) render()
        // 宽度变化会改变正文折行：镜像层（引用胶囊 / 段落槽标记）需要重新对齐
        else if (S.ui.mode === 'body' && typeof refreshBodyMirrors === 'function') refreshBodyMirrors()
        else if (typeof scheduleMirrorRefresh === 'function') scheduleMirrorRefresh()
      }, 150)
    }

    function onVisibilityHide() {
      if (document.visibilityState === 'hidden') { try { emergencyBackupPending() } catch { /* ignore */ } }
    }

    function mountApp(el) {
      // 宿主可能在上次卸载后重新挂载本组件：必须先复位生命周期标记，否则 render() / bootstrap()
      // 会一直因 disposed === true 直接返回，界面永远停在「正在加载写作台…」。
      disposed = false
      rootEl = el
      rootEl.innerHTML = ''
      rootEl.appendChild(h('div', { class: 'wd-app' }, h('div', { class: 'wd-loading' }, '正在加载写作台…')))
      syncAccentContrast()
      watchAccentContrast()
      bindShortcuts()
      window.addEventListener('resize', onWindowResize)
      // 退出 / 切走 / 关闭面前把未落盘草稿写进应急槽；正常自动保存成功后会自动清理
      window.addEventListener('beforeunload', emergencyBackupPending)
      window.addEventListener('pagehide', emergencyBackupPending)
      document.addEventListener('visibilitychange', onVisibilityHide)
      // 面板从隐藏变为显示、或宿主改动了面板宽度时不会触发 window resize，这里一并监听。
      try {
        if (typeof ResizeObserver !== 'undefined') { resizeObserver = new ResizeObserver(onWindowResize); resizeObserver.observe(rootEl) }
      } catch { resizeObserver = null }
      bootstrap()
      return {
        dispose() {
          disposed = true
          // 先关掉可能挂载在 body 上的弹层（注释卡片内可能有未提交的编辑，关闭时按正常路径落盘）
          try { if (typeof closeRichCommentPopover === 'function') closeRichCommentPopover() } catch { /* ignore */ }
          try { if (typeof closeCommentCitationPicker === 'function') closeCommentCitationPicker() } catch { /* ignore */ }
          try { if (typeof closeRichCitePicker === 'function') closeRichCitePicker() } catch { /* ignore */ }
          try { if (typeof closeTableMenu === 'function') closeTableMenu() } catch { /* ignore */ }
          try { if (typeof closeSelToolbar === 'function') closeSelToolbar() } catch { /* ignore */ }
          try { if (typeof closeAiPopover === 'function') closeAiPopover() } catch { /* ignore */ }
          try { if (typeof closeCitePicker === 'function') closeCitePicker() } catch { /* ignore */ }
          try { if (typeof closeMenus === 'function') closeMenus() } catch { /* ignore */ }
          try { emergencyBackupPending() } catch { /* ignore */ }
          try { if (saveDirty) flushSave() } catch { /* ignore */ }
          // 销毁 ProseMirror 实例并清掉跨挂载的模块级缓存，避免重新挂载后编辑器句柄 / 占位高度残留
          try { if (typeof destroyRichEditors === 'function') destroyRichEditors(rootEl || undefined) } catch { /* ignore */ }
          try { if (typeof resetRichChapterRuntime === 'function') resetRichChapterRuntime() } catch { /* ignore */ }
          try { if (typeof resetBodyRuntime === 'function') resetBodyRuntime() } catch { /* ignore */ }
          try { if (typeof resetLibDetail === 'function') resetLibDetail() } catch { /* ignore */ }
          try { if (typeof resetNoteSearch === 'function') resetNoteSearch() } catch { /* ignore */ }
          try { if (typeof resetRichMediaBlobCache === 'function') resetRichMediaBlobCache('') } catch { /* ignore */ }
          clearWordCountCache()
          if (accentObserver) { try { accentObserver.disconnect() } catch { /* ignore */ } accentObserver = null }
          unbindShortcuts()
          window.removeEventListener('resize', onWindowResize)
          window.removeEventListener('beforeunload', emergencyBackupPending)
          window.removeEventListener('pagehide', emergencyBackupPending)
          document.removeEventListener('visibilitychange', onVisibilityHide)
          if (resizeObserver) { try { resizeObserver.disconnect() } catch { /* ignore */ } resizeObserver = null }
          clearTimeout(resizeTimer)
          if (historyEsc) { document.removeEventListener('keydown', historyEsc, true); historyEsc = null }
          clearTimeout(saveTimer)
          saveTimer = null
          clearTimeout(toastTimer)
          if (S.transient.abort) { try { S.transient.abort.abort() } catch { /* ignore */ } S.transient.abort = null }
          closeAllModals()
          const host = document.getElementById('wd-toasts')
          if (host) host.remove()
          rootEl = null
        },
      }
    }
