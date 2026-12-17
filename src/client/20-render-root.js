    /* ───────────────────────── render root ───────────────────────── */

    function captureFocus() {
      const ae = document.activeElement
      if (!ae || !rootEl || !rootEl.contains(ae)) return null
      const key = ae.dataset && ae.dataset.focusKey
      if (!key) return null
      const state = { key, start: null, end: null }
      try { state.start = ae.selectionStart; state.end = ae.selectionEnd } catch { /* ignore */ }
      return state
    }

    function restoreFocus(state) {
      if (!state) return
      const el = rootEl.querySelector(`[data-focus-key="${state.key}"]`)
      if (!el) return
      try {
        el.focus({ preventScroll: true })
        if (state.start !== null && typeof el.setSelectionRange === 'function') {
          el.setSelectionRange(state.start, state.end)
        }
      } catch { /* ignore */ }
    }

    function render() {
      if (!rootEl || disposed) return
      const focus = captureFocus()
      els.previewText = null
      els.previewCount = null
      try {
        rootEl.innerHTML = ''
        const app = h('div', { class: 'wd-app' },
          renderTopbar(),
          !S.ready
            ? h('div', { class: 'wd-loading' }, '正在加载写作台…')
            : S.initError
              ? h('div', { class: 'wd-loading' }, `初始化失败：${S.initError}`)
              : S.view === 'project' && S.project
                ? renderWorkspace()
                : renderHome(),
        )
        rootEl.appendChild(app)
      } catch (e) {
        rootEl.innerHTML = ''
        rootEl.appendChild(h('div', { class: 'wd-loading' }, '界面渲染出错：' + (e && e.message ? e.message : String(e))))
      }
      if (S.preview && S.preview.streaming && els.previewText) {
        const pb = els.previewText.parentElement
        if (pb) pb.scrollTop = pb.scrollHeight
      }
      restoreFocus(focus)
      if (S.selectedChapterId && S.sel) updateReviseBtn()
    }
