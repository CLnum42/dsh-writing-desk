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

    function captureScroll() {
      const map = {}
      if (!rootEl) return map
      for (const el of rootEl.querySelectorAll('[data-scroll-key]')) {
        map[el.dataset.scrollKey] = { top: el.scrollTop, left: el.scrollLeft }
      }
      return map
    }

    function restoreScroll(map) {
      if (!rootEl || !map) return
      for (const el of rootEl.querySelectorAll('[data-scroll-key]')) {
        const v = map[el.dataset.scrollKey]
        if (!v) continue
        if (v.top) el.scrollTop = v.top
        if (v.left) el.scrollLeft = v.left
      }
    }

    const REGION_BUILDERS = {
      lib: () => buildLibraryInner(),
      outline: () => buildOutlineTreeRegion(),
      materials: () => buildMaterialsBody(),
    }

    /** 就地重绘某个带 data-region 的分区，保留该分区内的滚动位置与焦点；找不到宿主时回退整树 render()。 */
    function refreshRegion(name) {
      if (!rootEl || disposed) return
      const host = rootEl.querySelector(`[data-region="${name}"]`)
      const build = REGION_BUILDERS[name]
      if (!host || !build) { render(); return }
      closeMenus()
      const focus = captureFocus()
      const scroll = {}
      for (const el of host.querySelectorAll('[data-scroll-key]')) {
        scroll[el.dataset.scrollKey] = { top: el.scrollTop, left: el.scrollLeft }
      }
      try {
        host.innerHTML = ''
        appendChildren(host, [build()])
      } catch (e) {
        host.innerHTML = ''
        host.appendChild(h('div', { class: 'wd-loading' }, '界面渲染出错：' + (e && e.message ? e.message : String(e))))
      }
      for (const el of host.querySelectorAll('[data-scroll-key]')) {
        const v = scroll[el.dataset.scrollKey]
        if (!v) continue
        if (v.top) el.scrollTop = v.top
        if (v.left) el.scrollLeft = v.left
      }
      restoreFocus(focus)
    }

    function render() {
      if (!rootEl || disposed) return
      closeMenus()
      closeCitePicker()
      const focus = captureFocus()
      const scroll = captureScroll()
      els.previewText = null
      els.previewCount = null
      try {
        rootEl.innerHTML = ''
        const app = h('div', { class: 'wd-app' },
          renderTopbar(),
          !S.transient.ready
            ? h('div', { class: 'wd-loading' }, '正在加载写作台…')
            : S.transient.initError
              ? h('div', { class: 'wd-loading' }, `初始化失败：${S.transient.initError}`)
              : S.ui.view === 'project' && S.data.project
                ? renderWorkspace()
                : renderHome(),
        )
        rootEl.appendChild(app)
      } catch (e) {
        rootEl.innerHTML = ''
        rootEl.appendChild(h('div', { class: 'wd-loading' }, '界面渲染出错：' + (e && e.message ? e.message : String(e))))
      }
      restoreScroll(scroll)
      if (S.transient.preview && S.transient.preview.streaming && els.previewText) {
        const pb = els.previewText.parentElement
        if (pb) pb.scrollTop = pb.scrollHeight
      }
      restoreFocus(focus)
      if (S.ui.selectedChapterId && S.transient.sel) updateReviseBtn()
      // 窄窗口自动收起/恢复面板：开关有变化时再重绘一次（第二次调用 level 不变，不会递归）
      if (applyNarrowLayout()) queueMicrotask(render)
    }
