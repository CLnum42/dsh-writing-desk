    /* ───────────────────────── React components ───────────────────────── */

    function WritingDeskPage() {
      const hostRef = React.useRef(null)
      React.useEffect(() => {
        const el = hostRef.current
        if (!el) return undefined
        const app = mountApp(el)
        return () => { if (app) app.dispose() }
      }, [])
      return React.createElement('div', { className: 'wd-root', ref: hostRef })
    }

    function WritingDeskIcon(props) {
      const size = (props && props.size) || 18
      // 与首页、顶栏同一枚品牌标（圆角方底 + 钢笔）：这里在宿主侧栏 DOM 中，用 currentColor 自适配深浅主题
      return React.createElement('span', {
        className: 'wd-side-logo',
        style: { width: size, height: size },
        'aria-hidden': true,
        dangerouslySetInnerHTML: { __html: ICONS.logo },
      })
    }
