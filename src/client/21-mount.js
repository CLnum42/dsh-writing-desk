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

    function mountApp(el) {
      rootEl = el
      rootEl.innerHTML = ''
      rootEl.appendChild(h('div', { class: 'wd-app' }, h('div', { class: 'wd-loading' }, '正在加载写作台…')))
      syncAccentContrast()
      watchAccentContrast()
      bindShortcuts()
      bootstrap()
      return {
        dispose() {
          disposed = true
          if (accentObserver) { try { accentObserver.disconnect() } catch { /* ignore */ } accentObserver = null }
          unbindShortcuts()
          clearTimeout(saveTimer)
          clearTimeout(toastTimer)
          if (S.abort) { try { S.abort.abort() } catch { /* ignore */ } }
          closeAllModals()
          const host = document.getElementById('wd-toasts')
          if (host) host.remove()
          rootEl = null
        },
      }
    }
