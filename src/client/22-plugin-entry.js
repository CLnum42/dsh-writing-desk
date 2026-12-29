    /* ───────────────────────── plugin entry ───────────────────────── */

    function apply(ctx) {
      const slots = ctx.slots
      try { setHostWorkspaceContext(ctx) } catch { setHostWorkspaceContext(null) }
      try {
        const layoutSvc = (ctx && ctx.layout) || (ctx && typeof ctx.get === 'function' ? ctx.get('layout') : null)
        setHostLayout(layoutSvc)
      } catch { setHostLayout(null) }
      // 接入 DSH 宿主多语言服务（ctx.locale）：语义词典注册进 writingDesk 命名空间（zh / en），
      // 默认（uiLanguage='auto'）跟随宿主 getSnapshot().active，宿主切语言时经 subscribe 同步重绘；
      // 用户选显式 zh-CN / en 覆盖时只改写作台，不写宿主 locale.preference。
      try {
        attachHostLocale(ctx && ctx.locale ? ctx.locale : null)
        if (ctx && ctx.locale && typeof ctx.effect === 'function') {
          ctx.effect(() => {
            try { syncHostLocaleDictionaries() } catch { /* ignore */ }
            let unsubscribe = null
            if (typeof ctx.locale.subscribe === 'function') {
              unsubscribe = ctx.locale.subscribe(() => {
                try {
                  const pref = appPref('uiLanguage', 'auto')
                  const eff = resolveEffectiveLocale(pref, browserFallbackLocale())
                  if (eff === getLocale()) return
                  setUiLanguage(pref, { persist: false, skipHostSync: true })
                  render()
                } catch { /* ignore */ }
              })
            }
            return () => {
              if (unsubscribe) { try { unsubscribe() } catch { /* ignore */ } }
              try { attachHostLocale(null) } catch { /* ignore */ }
            }
          }, 'writing-desk: host locale')
        }
      } catch { try { attachHostLocale(null) } catch { /* ignore */ } }
      ctx.effect(() => {
        const style = document.createElement('style')
        style.id = 'wd-styles'
        style.textContent = STYLE_SHEET
        document.head.appendChild(style)
        return () => { style.remove() }
      }, 'writing-desk: styles')

      slots.inject('sidebar.panellist', () =>
        slots.register({ name: 'sidebar.panellist', id: 'writing-desk', order: 70, label: () => tr('shell.brand') }, WritingDeskIcon))

      slots.inject('main', () =>
        slots.register({ name: 'main', key: 'writing-desk' }, WritingDeskPage))
    }

    exports.name = 'writing-desk'
    exports.inject = inject
    exports.apply = apply
