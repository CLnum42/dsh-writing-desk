    /* ───────────────────────── 专注模式 3.0（P0-6：段落聚焦 + 句式聚焦 + 会话字数） ─────────────────────────
     * 在 2.x 基础上升级：Esc 分层退出（浮层弹窗 → 覆盖侧栏 → 全屏 → 专注），浮条显式「退出专注（Esc）」按钮。
     * 保留「居中滚动（打字机）」「全屏」，并把原「弱化其他段」改为「段落聚焦」——与「句式聚焦」同一套
     * ProseMirror Decoration 逻辑（当前段 / 当前句浅色高亮，其余略弱；只改显示，不改稿、不进撤销栈）。
     * 专注浮条：底部居中小控制条，可逐项开关；偏好保存在 localStorage（设备级）。
     */

    const FOCUS_PLUS_KEY = 'writing-desk:focus2'

    function focusPlusGet() {
      if (S.cache.focusPlusPrefs) return S.cache.focusPlusPrefs
      const def = {
        typewriter: appPref('focusTypewriter', false) === true,
        paragraph: appPref('focusParagraph', true) !== false,
        sentence: false,
        fullscreen: false,
      }
      try {
        const raw = JSON.parse(localStorage.getItem(FOCUS_PLUS_KEY) || 'null')
        if (raw && typeof raw === 'object') {
          if (typeof raw.typewriter === 'boolean') def.typewriter = raw.typewriter
          if (typeof raw.paragraph === 'boolean') def.paragraph = raw.paragraph
          else if (typeof raw.dim === 'boolean') def.paragraph = raw.dim
          if (typeof raw.sentence === 'boolean') def.sentence = raw.sentence
          def.fullscreen = raw.fullscreen === true
        }
      } catch { /* ignore */ }
      S.cache.focusPlusPrefs = def
      return S.cache.focusPlusPrefs
    }
    function saveFocusPlusPrefs() {
      const p = focusPlusGet()
      try { localStorage.setItem(FOCUS_PLUS_KEY, JSON.stringify(p)) } catch { /* ignore */ }
      // 同步到应用设置（通用页签的专注默认行为），两边保持一致
      { try { saveAppPrefs({ focusTypewriter: !!p.typewriter, focusParagraph: !!p.paragraph }) } catch { /* ignore */ } }
      // 应用设置里改了默认值后，下次进入/刷新时重新读取（这里不缓存失效，改由 focusSyncPrefsFromApp 调用）
    }
    /** #8 通用设置改了专注默认值后，丢弃内存缓存，让浮条读取新默认值。 */
    function focusInvalidatePrefsCache() { S.cache.focusPlusPrefs = null }
    /* ── 全屏（真正全屏；失败退回沉浸样式） ── */
    function focusAppEl() {
      try {
        if (typeof rootEl !== 'undefined' && rootEl) return rootEl.closest ? (rootEl.closest('.wd-app') || rootEl.querySelector('.wd-app')) : null
      } catch { /* ignore */ }
      return null
    }
    function focusEnterFullscreen() {
      const p = focusPlusGet()
      p.fullscreen = true
      saveFocusPlusPrefs()
      const el = focusAppEl() || document.documentElement
      S.transient.focusFullscreenFallback = false
      if (el && typeof el.requestFullscreen === 'function') {
        try {
          const pr = el.requestFullscreen()
          if (pr && typeof pr.catch === 'function') pr.catch(() => { S.transient.focusFullscreenFallback = true; focusApplyDom(); syncFocusDock() })
        } catch { S.transient.focusFullscreenFallback = true }
      } else {
        S.transient.focusFullscreenFallback = true
      }
      focusApplyDom()
      syncFocusDock()
    }
    function focusExitFullscreen() {
      const p = focusPlusGet()
      p.fullscreen = false
      saveFocusPlusPrefs()
      S.transient.focusFullscreenFallback = false
      try {
        if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
          const pr = document.exitFullscreen()
          if (pr && typeof pr.catch === 'function') pr.catch(() => {})
        }
      } catch { /* ignore */ }
      focusApplyDom()
      syncFocusDock()
    }
    document.addEventListener('fullscreenchange', () => {
      if (!document.fullscreenElement) {
        S.transient.focusFullscreenFallback = false
        if (S.cache.focusPlusPrefs && S.cache.focusPlusPrefs.fullscreen) { S.cache.focusPlusPrefs.fullscreen = false; saveFocusPlusPrefs() }
        focusApplyDom()
        syncFocusDock()
      }
    })
    /** #17 Esc 分层退出：弹窗 / 菜单 / 查找条先由各自处理器关闭；然后依次关专注覆盖侧栏、退出全屏、最后退出专注模式。 */
    function focusEscHandler(e) {
      if (e.key !== 'Escape' || e.isComposing || e.defaultPrevented) return
      if (assistantV2IsOpen()) {
        e.preventDefault()
        closeAssistantV2()
        return
      }
      if (typeof S.transient.aiDrawer !== 'undefined' && S.transient.aiDrawer.open) {
        e.preventDefault()
        closeAiDrawer()
        return
      }
      if (document.querySelector && document.querySelector('.wd-overlay, .wd-menu')) return
      if (typeof rootEl !== 'undefined' && rootEl) {
        const fb = rootEl.querySelector('.wd-findbar')
        if (fb && fb.getClientRects && fb.getClientRects().length) return
      }
      const inFocus = !!(S.ui && S.ui.focusMode)
      if (!inFocus && !document.fullscreenElement && !(S.cache.focusPlusPrefs && S.cache.focusPlusPrefs.fullscreen)) return
      if (inFocus && S.ui.focusPane) {
        e.preventDefault()
        togglePane(S.ui.focusPane)
        return
      }
      if (document.fullscreenElement || (S.cache.focusPlusPrefs && S.cache.focusPlusPrefs.fullscreen) || S.transient.focusFullscreenFallback) {
        e.preventDefault()
        focusExitFullscreen()
        return
      }
      if (inFocus) {
        e.preventDefault()
        togglePane('focus')
      }
    }
    document.addEventListener('keydown', focusEscHandler)

    /* ── 打字机滚动 + 段落聚焦 ── */
    function focusScrollParent(el) {
      let cur = el && el.parentElement
      while (cur && cur !== document.body && cur !== document.documentElement) {
        try {
          const cs = window.getComputedStyle(cur)
          const oy = cs.overflowY
          if ((oy === 'auto' || oy === 'scroll' || oy === 'overlay') && cur.scrollHeight > cur.clientHeight + 8) return cur
        } catch { /* ignore */ }
        cur = cur.parentElement
      }
      return document.scrollingElement || document.documentElement
    }
    /** 段落 / 句式聚焦：只在专注模式 + 对应开关开启时生效；当前编辑面开启，其余编辑面关闭。 */
    function focusApplyScope(activeHandle) {
      try {
        const map = S.transient.richChapterEditors
        const p = focusPlusGet()
        const on = !!(S.ui && S.ui.focusMode)
        const want = { sentence: on && !!p.sentence, paragraph: on && !!p.paragraph }
        if (map && typeof map.values === 'function') {
          for (const entry of map.values()) {
            const h = entry && entry.handle
            if (!h || typeof h.setFocusScope !== 'function') continue
            const cfg = !!activeHandle && h === activeHandle ? want : { sentence: false, paragraph: false }
            try {
              if (typeof h.getFocusScope === 'function') {
                const cur = h.getFocusScope() || {}
                if (!!cur.sentence === cfg.sentence && !!cur.paragraph === cfg.paragraph) continue
              }
              h.setFocusScope(cfg)
            } catch { /* ignore */ }
          }
        }
      } catch { /* ignore */ }
    }
    /** 打字机滚动：把光标所在行挪到滚动视口约 40% 处（只在专注模式 + 开启打字机时生效）。 */
    function focusTypewriterScroll(handle) {
      const p = focusPlusGet()
      if (!S.ui.focusMode || !p.typewriter) return
      const view = handle && handle.view
      if (!view || !view.state || !view.coordsAtPos) return
      try {
        const sel = view.state.selection
        const coords = view.coordsAtPos(sel.head)
        if (!coords) return
        const scroller = focusScrollParent(view.dom)
        if (!scroller) return
        if (scroller === document.scrollingElement || scroller === document.documentElement) {
          const targetY = (window.innerHeight || 800) * 0.4
          const delta = coords.top - targetY
          if (Math.abs(delta) > 12) window.scrollBy(0, delta)
          return
        }
        const rect = scroller.getBoundingClientRect()
        const targetY = rect.top + Math.max(100, rect.height * 0.4)
        const delta = coords.top - targetY
        if (Math.abs(delta) > 10) scroller.scrollTop += delta
      } catch { /* ignore */ }
    }
    /** 切换章节 / 关闭专注模式后，把当前可见的富文本编辑面按专注设置处理一遍。 */
    function focusSyncCurrentEditor() {
      if (!S.ui.focusMode) {
        focusApplyScope(null)
        return
      }
      try {
        const hit = currentDraftRoot()
        const map = S.transient.richChapterEditors
        if (!hit || !map) { focusApplyScope(null); return }
        const entry = map.get(hit.node.id)
        const handle = entry && entry.handle
        if (handle) {
          focusApplyScope(handle)
          if (handle.view) focusTypewriterScroll(handle)
        } else {
          focusApplyScope(null)
        }
      } catch { /* ignore */ }
    }

    /** 把专注设置反映到 .wd-app 的类名上（不重建 DOM）。 */
    function focusApplyDom() {
      const p = focusPlusGet()
      const app = focusAppEl()
      if (!app || !app.classList) return
      const on = !!S.ui.focusMode
      app.classList.toggle('is-focus-plus', on)
      app.classList.toggle('is-focus-typewriter', on && p.typewriter)
      app.classList.toggle('is-focus-paragraph', on && p.paragraph)
      app.classList.toggle('is-focus-sentence', on && p.sentence)
      app.classList.toggle('is-focus-full', on && (p.fullscreen || S.transient.focusFullscreenFallback))
      if (!on) focusApplyScope(null)
    }

    function toggleFocusPlus(key) {
      const p = focusPlusGet()
      if (key === 'exit') {
        // 先退全屏（若在），再退出专注；一次点击直接回到普通写作视图
        if (p.fullscreen || S.transient.focusFullscreenFallback || document.fullscreenElement) focusExitFullscreen()
        if (S.ui.focusMode) togglePane('focus')
        return
      }
      if (key === 'typewriter' || key === 'paragraph' || key === 'sentence') {
        p[key] = !p[key]
        saveFocusPlusPrefs()
      } else if (key === 'fullscreen') {
        if (p.fullscreen || S.transient.focusFullscreenFallback || document.fullscreenElement) focusExitFullscreen()
        else focusEnterFullscreen()
      }
      focusApplyDom()
      syncFocusDock()
      if (S.ui.focusMode && (key === 'typewriter' || key === 'paragraph' || key === 'sentence')) focusSyncCurrentEditor()
    }

    /** 进入 / 退出专注模式时的总开关（由 togglePane('focus') 调用）。 */
    function focusPlusOnModeChange(on) {
      const p = focusPlusGet()
      if (on) {
        if (p.fullscreen && !document.fullscreenElement) focusEnterFullscreen()
        focusApplyDom()
        setTimeout(() => { focusApplyDom(); syncFocusDock(); focusSyncCurrentEditor() }, 80)
        try {
          if (!appPref('focusHintSeen', false)) {
            saveAppPrefs({ focusHintSeen: true })
            setTimeout(() => { try { toast('专注模式：Esc 退出 · 底部浮条切换滚动 / 段落 / 句式 / 全屏') } catch { /* ignore */ } }, 120)
          }
        } catch { /* ignore */ }
      } else {
        focusApplyScope(null)
        focusExitFullscreen()
      }
    }

    function renderFocusDock() {
      const p = focusPlusGet()
      const chip = (key, on, label, title, iconName) => h('button', {
        class: 'wd-focus-chip' + (on ? ' on' : ''), type: 'button', dataset: { focusPlus: key },
        'aria-pressed': String(!!on), title,
        onClick: () => toggleFocusPlus(key),
      }, ic(iconName, 12), h('span', { class: 'wd-focus-chip-label' }, label))
      return h('div', { class: 'wd-focus-dock', role: 'toolbar', 'aria-label': '专注模式设置（Esc 退出专注）' },
        h('span', { class: 'wd-focus-dock-tip', title: '两侧栏已收起；移到窗口边缘或按 ⌥⌘[ / ⌥⌘] 临时呼出。' }, '专注'),
        chip('typewriter', p.typewriter, '居中滚动', '居中滚动：正在写的行保持在视口约 40% 处', 'pen'),
        chip('paragraph', p.paragraph, '段落聚焦', '段落聚焦：只轻高亮当前段，其余段落略弱（只改显示，不改正文）', 'focus'),
        chip('sentence', p.sentence, '句式聚焦', '句式聚焦：只轻高亮当前句，其余文字略弱（只改显示，不改正文）', 'rows'),
        chip('fullscreen', !!p.fullscreen || S.transient.focusFullscreenFallback, '全屏', '真正全屏（隐藏宿主与写作台顶栏；Esc 逐层退出：先退出全屏，再退专注）', 'eye'),
        h('span', { class: 'wd-focus-dock-sep', 'aria-hidden': 'true' }),
        h('button', {
          class: 'wd-focus-chip wd-focus-exit', type: 'button', dataset: { focusExitBtn: '1' },
          title: '退出专注模式（Esc）', onClick: () => { try { toggleFocusPlus('exit') } catch { /* ignore */ } },
        }, ic('close', 12), h('span', { class: 'wd-focus-chip-label' }, '退出专注（Esc）')),
      )
    }

    /** 就地同步专注浮条按钮状态（不重建 DOM、不打断输入）。 */
    function syncFocusDock() {
      if (typeof rootEl === 'undefined' || !rootEl) return
      const dock = rootEl.querySelector('.wd-focus-dock')
      if (!dock) return
      const p = focusPlusGet()
      const state = {
        typewriter: !!p.typewriter,
        paragraph: !!p.paragraph,
        sentence: !!p.sentence,
        fullscreen: !!p.fullscreen || S.transient.focusFullscreenFallback,
      }
      for (const btn of dock.querySelectorAll('[data-focus-plus]')) {
        const on = !!state[btn.dataset.focusPlus]
        btn.classList.toggle('on', on)
        btn.setAttribute('aria-pressed', String(on))
      }
    }
