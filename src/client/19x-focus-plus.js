    /* ───────────────────────── 专注模式 2.0（第三批 #7） ─────────────────────────
     * 在原有「隐藏两侧栏 + 顶栏淡出」之上增加：
     *   - 打字机滚动：写作时把光标所在行固定在滚动视口约 40% 处（仅富文本编辑面）；
     *   - 段落聚焦：当前段之外的正文轻微降噪（可关）；
     *   - 真正全屏：对 .wd-app 请求 Fullscreen API（失败时退回隐藏顶栏的沉浸样式）；
     *   - 环境声：白噪音 / 雨声 / 棕色噪声，本地 Web Audio 合成，默认关；
     *   - 专注浮条：底部居中小控制条，可逐项开关；偏好保存在 localStorage（设备级）。
     */

    const FOCUS_PLUS_KEY = 'writing-desk:focus2'
    const FOCUS_SOUNDS = [
      { key: 'off', label: '关' },
      { key: 'white', label: '白噪音' },
      { key: 'rain', label: '雨声' },
      { key: 'brown', label: '棕色噪声' },
    ]
    let focusPlusPrefs = null
    let focusSound = { ctx: null, source: null, gain: null, mode: 'off' }
    let focusFullscreenFallback = false

    function focusPlusGet() {
      if (focusPlusPrefs) return focusPlusPrefs
      const def = { typewriter: true, dim: true, sound: 'off', fullscreen: false }
      try {
        const raw = JSON.parse(localStorage.getItem(FOCUS_PLUS_KEY) || 'null')
        if (raw && typeof raw === 'object') {
          def.typewriter = raw.typewriter !== false
          def.dim = raw.dim !== false
          def.sound = FOCUS_SOUNDS.some(s => s.key === raw.sound) ? raw.sound : 'off'
          def.fullscreen = raw.fullscreen === true
        }
      } catch { /* ignore */ }
      focusPlusPrefs = def
      return focusPlusPrefs
    }
    function saveFocusPlusPrefs() {
      try { localStorage.setItem(FOCUS_PLUS_KEY, JSON.stringify(focusPlusGet())) } catch { /* ignore */ }
    }
    function focusSoundLabel(mode) {
      const hit = FOCUS_SOUNDS.find(s => s.key === mode)
      return hit ? hit.label : '关'
    }

    /* ── 环境声：Web Audio 本地合成，不加载任何音频文件 ── */
    function focusStopSound() {
      try { if (focusSound.source) focusSound.source.stop() } catch { /* ignore */ }
      try { if (focusSound.source) focusSound.source.disconnect() } catch { /* ignore */ }
      try { if (focusSound.gain) focusSound.gain.disconnect() } catch { /* ignore */ }
      try { if (focusSound.ctx && focusSound.ctx.close) focusSound.ctx.close() } catch { /* ignore */ }
      focusSound = { ctx: null, source: null, gain: null, mode: 'off' }
    }
    function focusStartSound(mode) {
      focusStopSound()
      if (!mode || mode === 'off') return true
      try {
        const AC = window.AudioContext || window.webkitAudioContext
        if (!AC) { toast('当前环境不支持环境声', 'warn'); return false }
        const ctx = new AC()
        const seconds = 2
        const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate)
        const data = buffer.getChannelData(0)
        if (mode === 'brown') {
          let last = 0
          for (let i = 0; i < data.length; i++) {
            const white = Math.random() * 2 - 1
            last = (last + 0.02 * white) / 1.02
            data[i] = last * 3.2
          }
        } else {
          for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
        }
        const source = ctx.createBufferSource()
        source.buffer = buffer
        source.loop = true
        const gain = ctx.createGain()
        gain.gain.value = mode === 'rain' ? 0.055 : mode === 'brown' ? 0.075 : 0.022
        let tail = source
        if (mode === 'rain' || mode === 'brown') {
          const filter = ctx.createBiquadFilter()
          filter.type = 'lowpass'
          filter.frequency.value = mode === 'rain' ? 1300 : 620
          filter.Q.value = 0.6
          tail.connect(filter)
          tail = filter
        }
        tail.connect(gain)
        gain.connect(ctx.destination)
        source.start()
        try { if (ctx.state === 'suspended' && ctx.resume) ctx.resume() } catch { /* ignore */ }
        focusSound = { ctx, source, gain, mode }
        return true
      } catch (e) {
        try { toast('环境声启动失败：' + (e && e.message ? e.message : '未知错误'), 'warn') } catch { /* ignore */ }
        return false
      }
    }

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
      focusFullscreenFallback = false
      if (el && typeof el.requestFullscreen === 'function') {
        try {
          const pr = el.requestFullscreen()
          if (pr && typeof pr.catch === 'function') pr.catch(() => { focusFullscreenFallback = true; focusApplyDom(); syncFocusDock() })
        } catch { focusFullscreenFallback = true }
      } else {
        focusFullscreenFallback = true
      }
      focusApplyDom()
      syncFocusDock()
    }
    function focusExitFullscreen() {
      const p = focusPlusGet()
      p.fullscreen = false
      saveFocusPlusPrefs()
      focusFullscreenFallback = false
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
        focusFullscreenFallback = false
        if (focusPlusPrefs && focusPlusPrefs.fullscreen) { focusPlusPrefs.fullscreen = false; saveFocusPlusPrefs() }
        focusApplyDom()
        syncFocusDock()
      }
    })
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return
      if (!focusPlusPrefs || !focusPlusPrefs.fullscreen) return
      if (document.querySelector && document.querySelector('.wd-overlay')) return
      focusExitFullscreen()
    })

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
    function focusClearDimming() {
      try {
        if (typeof rootEl === 'undefined' || !rootEl) return
        for (const el of rootEl.querySelectorAll('.wd-focus-dim')) el.classList.remove('wd-focus-dim')
      } catch { /* ignore */ }
    }
    function focusApplyParagraphDim(view) {
      if (!view || !view.dom) return
      const p = focusPlusGet()
      const dom = view.dom
      const blocks = Array.from(dom.children || [])
      for (const el of blocks) el.classList.remove('wd-focus-dim')
      if (!S.ui.focusMode || !p.dim) return
      let cur = null
      try {
        const at = view.domAtPos(view.state.selection.head)
        cur = at && at.node ? (at.node.nodeType === 1 ? at.node : at.node.parentElement) : null
        while (cur && cur.parentElement && cur.parentElement !== dom) cur = cur.parentElement
      } catch { cur = null }
      if (!cur || cur.parentElement !== dom) return
      for (const el of blocks) if (el !== cur) el.classList.add('wd-focus-dim')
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
      focusApplyParagraphDim(view)
    }
    /** 切换章节 / 关闭专注模式后，把当前可见的富文本编辑面按专注设置处理一遍。 */
    function focusSyncCurrentEditor() {
      if (!S.ui.focusMode) return
      try {
        const hit = typeof currentDraftRoot === 'function' ? currentDraftRoot() : null
        if (!hit || typeof richChapterEditors === 'undefined' || !richChapterEditors) return
        const entry = richChapterEditors.get(hit.node.id)
        const handle = entry && entry.handle
        if (handle && handle.view) {
          focusApplyParagraphDim(handle.view)
          focusTypewriterScroll(handle)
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
      app.classList.toggle('is-focus-dim', on && p.dim)
      app.classList.toggle('is-focus-full', on && (p.fullscreen || focusFullscreenFallback))
      if (!on) focusClearDimming()
    }

    function toggleFocusPlus(key) {
      const p = focusPlusGet()
      if (key === 'typewriter' || key === 'dim') {
        p[key] = !p[key]
        saveFocusPlusPrefs()
        if (key === 'dim' && !p.dim) focusClearDimming()
        if (key === 'typewriter' && p.typewriter) focusSyncCurrentEditor()
      } else if (key === 'sound') {
        const idx = Math.max(0, FOCUS_SOUNDS.findIndex(s => s.key === p.sound))
        const next = FOCUS_SOUNDS[(idx + 1) % FOCUS_SOUNDS.length].key
        if (next === 'off') {
          p.sound = 'off'; saveFocusPlusPrefs(); focusStopSound()
        } else {
          const ok = focusStartSound(next)
          p.sound = ok ? next : 'off'
          saveFocusPlusPrefs()
          if (ok) toast(`环境声：${focusSoundLabel(next)}（专注模式下播放，退出专注自动停止）`)
        }
      } else if (key === 'fullscreen') {
        if (p.fullscreen || focusFullscreenFallback || document.fullscreenElement) focusExitFullscreen()
        else focusEnterFullscreen()
      }
      focusApplyDom()
      syncFocusDock()
      if (S.ui.focusMode && (key === 'typewriter' || key === 'dim')) focusSyncCurrentEditor()
    }

    /** 进入 / 退出专注模式时的总开关（由 togglePane('focus') 调用）。 */
    function focusPlusOnModeChange(on) {
      const p = focusPlusGet()
      if (on) {
        if (p.fullscreen && !document.fullscreenElement) focusEnterFullscreen()
        focusApplyDom()
        if (p.sound !== 'off') {
          const ok = focusStartSound(p.sound)
          if (!ok) { p.sound = 'off'; saveFocusPlusPrefs() }
        }
        setTimeout(() => { focusApplyDom(); syncFocusDock(); focusSyncCurrentEditor() }, 80)
      } else {
        focusStopSound()
        focusClearDimming()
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
      return h('div', { class: 'wd-focus-dock', role: 'toolbar', 'aria-label': '专注模式设置（⌘\\ 退出）' },
        chip('typewriter', p.typewriter, '打字机', '打字机滚动：把正在写的这一行固定在视口约 40% 处', 'pen'),
        chip('dim', p.dim, '段落聚焦', '段落聚焦：当前段之外的正文轻微降噪', 'focus'),
        chip('sound', p.sound !== 'off', `声音：${focusSoundLabel(p.sound)}`, '环境声：白噪音 / 雨声 / 棕色噪声（本地合成，默认关）', 'spark'),
        chip('fullscreen', !!p.fullscreen || focusFullscreenFallback, '全屏', '真正全屏（隐藏宿主与写作台顶栏；Esc 或再点退出）', 'eye'),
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
        dim: !!p.dim,
        sound: p.sound !== 'off',
        fullscreen: !!p.fullscreen || focusFullscreenFallback,
      }
      for (const btn of dock.querySelectorAll('[data-focus-plus]')) {
        const key = btn.dataset.focusPlus
        const on = !!state[key]
        btn.classList.toggle('on', on)
        btn.setAttribute('aria-pressed', String(on))
        if (key === 'sound') {
          const label = btn.querySelector('.wd-focus-chip-label')
          if (label) label.textContent = `声音：${focusSoundLabel(p.sound)}`
        }
      }
    }
