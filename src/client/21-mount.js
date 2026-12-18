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
    let narrowLevel = -1
    let resizeTimer = null
    let resizeObserver = null

    /** 重新读了偏好 / 切换项目后调用：下一次 applyNarrowLayout 按当前宽度重新判定（即使宽度档位没变）。 */
    function invalidateNarrowLayout() { narrowLevel = -1 }

    /**
     * 窄窗口：按插件面板的实际宽度写 data-narrow（1 ≤1120，2 ≤900）；跨过阈值时自动收起右栏 / 再收起左栏，
     * 回到宽屏时恢复用户显式的开关（panePrefs）。自动收起不改 panePrefs、也不写 localStorage，
     * 所以不会覆盖宽屏下的偏好；窄窗口下用户仍可手动点开某一栏（档位没变时不再强行收起）。
     * 返回是否改动了面板开关（调用方据此重绘）。
     */
    function applyNarrowLayout() {
      const w = (rootEl && rootEl.clientWidth) || window.innerWidth || 0
      const level = w < 900 ? 2 : w < 1120 ? 1 : 0
      if (rootEl) {
        if (level) rootEl.setAttribute('data-narrow', String(level)); else rootEl.removeAttribute('data-narrow')
        // 宿主收起侧栏时，写作台面板贴到窗口左缘：左上角是宿主的红绿灯 + 侧栏开关 / 新建会话按钮，
        // 顶栏要往下让位，否则「写作台」和项目下拉会和它们叠在一起。
        let flush = false
        try { flush = rootEl.getBoundingClientRect().left < 16 } catch { flush = false }
        if (flush) rootEl.setAttribute('data-flush', '1'); else rootEl.removeAttribute('data-flush')
      }
      if (!S.data.project) { narrowLevel = -1; return false }
      if (level === narrowLevel) return false
      narrowLevel = level
      let changed = false
      if (level === 0) {
        if (S.ui.leftOpen !== panePrefs.left) { S.ui.leftOpen = panePrefs.left; changed = true }
        if (S.ui.rightOpen !== panePrefs.right) { S.ui.rightOpen = panePrefs.right; changed = true }
      } else {
        if (S.ui.rightOpen) { S.ui.rightOpen = false; changed = true }
        if (level === 2 && S.ui.leftOpen) { S.ui.leftOpen = false; changed = true }
      }
      return changed
    }

    function onWindowResize() {
      clearTimeout(resizeTimer)
      resizeTimer = setTimeout(() => {
        if (applyNarrowLayout() || applyWidthBudget()) render()
        // 宽度变化会改变正文折行：镜像层（引用胶囊 / 段落槽标记）需要重新对齐
        else if (typeof scheduleMirrorRefresh === 'function') scheduleMirrorRefresh()
      }, 150)
    }

    function mountApp(el) {
      rootEl = el
      rootEl.innerHTML = ''
      rootEl.appendChild(h('div', { class: 'wd-app' }, h('div', { class: 'wd-loading' }, '正在加载写作台…')))
      syncAccentContrast()
      watchAccentContrast()
      bindShortcuts()
      window.addEventListener('resize', onWindowResize)
      // 面板从隐藏变为显示、或宿主改动了面板宽度时不会触发 window resize，这里一并监听。
      try {
        if (typeof ResizeObserver !== 'undefined') { resizeObserver = new ResizeObserver(onWindowResize); resizeObserver.observe(rootEl) }
      } catch { resizeObserver = null }
      bootstrap()
      return {
        dispose() {
          disposed = true
          if (accentObserver) { try { accentObserver.disconnect() } catch { /* ignore */ } accentObserver = null }
          unbindShortcuts()
          window.removeEventListener('resize', onWindowResize)
          if (resizeObserver) { try { resizeObserver.disconnect() } catch { /* ignore */ } resizeObserver = null }
          clearTimeout(resizeTimer)
          if (historyEsc) { document.removeEventListener('keydown', historyEsc, true); historyEsc = null }
          clearTimeout(saveTimer)
          clearTimeout(toastTimer)
          if (S.transient.abort) { try { S.transient.abort.abort() } catch { /* ignore */ } }
          closeAllModals()
          const host = document.getElementById('wd-toasts')
          if (host) host.remove()
          rootEl = null
        },
      }
    }
