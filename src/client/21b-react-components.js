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
      const size = (props && props.size) || 20
      return React.createElement('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': true,
      },
        React.createElement('path', { d: 'M4.5 5.2A2.2 2.2 0 0 1 6.7 3H19v15.5H6.7a2.2 2.2 0 0 0-2.2 2.2z' }),
        React.createElement('path', { d: 'M4.5 20.7A2.2 2.2 0 0 1 6.7 18.5H19' }),
        React.createElement('path', { d: 'M9 7.4l4.6 4.6-1.7 1.7-4.6-4.6z' }),
        React.createElement('path', { d: 'M8.2 8.2l1.7 1.7' }),
      )
    }
