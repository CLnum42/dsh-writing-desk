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
      // 宿主侧栏是一排单色线图标：这里只取品牌标的钢笔笔形与倾角，去掉圆角方底
      return React.createElement('span', {
        className: 'wd-side-logo',
        style: { width: size, height: size },
        'aria-hidden': true,
        dangerouslySetInnerHTML: { __html: ICONS.logoPen },
      })
    }
