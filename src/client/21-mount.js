    /* ───────────────────────── mount / dispose ───────────────────────── */

    function mountApp(el) {
      rootEl = el
      rootEl.innerHTML = ''
      rootEl.appendChild(h('div', { class: 'wd-app' }, h('div', { class: 'wd-loading' }, '正在加载写作台…')))
      bootstrap()
      return {
        dispose() {
          disposed = true
          clearTimeout(saveTimer)
          clearTimeout(toastTimer)
          if (S.abort) { try { S.abort.abort() } catch { /* ignore */ } }
          closeModal(true)
          const host = document.getElementById('wd-toasts')
          if (host) host.remove()
          rootEl = null
        },
      }
    }
