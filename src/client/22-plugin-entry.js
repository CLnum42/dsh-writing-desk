    /* ───────────────────────── plugin entry ───────────────────────── */

    function apply(ctx) {
      const slots = ctx.slots
      try {
        const layoutSvc = (ctx && ctx.layout) || (ctx && typeof ctx.get === 'function' ? ctx.get('layout') : null)
        setHostLayout(layoutSvc)
      } catch { setHostLayout(null) }
      ctx.effect(() => {
        const style = document.createElement('style')
        style.id = 'wd-styles'
        style.textContent = STYLE_SHEET
        document.head.appendChild(style)
        return () => { style.remove() }
      }, 'writing-desk: styles')

      slots.inject('sidebar.panellist', () =>
        slots.register({ name: 'sidebar.panellist', id: 'writing-desk', order: 70, label: '写作台' }, WritingDeskIcon))

      slots.inject('main', () =>
        slots.register({ name: 'main', key: 'writing-desk' }, WritingDeskPage))
    }

    exports.name = 'writing-desk'
    exports.inject = inject
    exports.apply = apply
