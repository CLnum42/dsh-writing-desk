    /* ───────────────────────── 专注模式 3.0（P0-6：句式聚焦 + 25 分钟冲刺 + 会话字数） ─────────────────────────
     * 2.1 升级：Esc 分层退出（浮层弹窗 → 覆盖侧栏 → 全屏 → 专注），浮条显式「退出专注（Esc）」按钮，
     * 「居中滚动（打字机）」「弱化其他段」改名并补充说明 / 首次提示；默认值读取应用设置。
     * 在原有「隐藏两侧栏 + 顶栏淡出」之上增加：
     *   - 打字机滚动：写作时把光标所在行固定在滚动视口约 40% 处（仅富文本编辑面）；
     *   - 段落聚焦：当前段之外的正文轻微降噪（可关）；
     *   - 真正全屏：对 .wd-app 请求 Fullscreen API（失败时退回隐藏顶栏的沉浸样式）；
     *   - 环境声：雨声 / 炉火 / 溪流 / 海浪 / 风声 / 白噪音 / 棕色噪声，本地 Web Audio 合成，默认关；已调成轻量背景级（-12~-15 dB，低通去嘶声）；
     *   - 专注浮条：底部居中小控制条，可逐项开关；偏好保存在 localStorage（设备级）。
     *   2026-12-22：入口按钮移到编辑器工具栏（buildFocusToolbarBtn）；专注时顶栏 display:none 不占位、
     *   中栏底部预留浮条高度；声音按钮改为菜单选自然声（openFocusSoundMenu / setFocusSound）。
     */

    const FOCUS_PLUS_KEY = 'writing-desk:focus2'
    const FOCUS_SOUNDS = [
      { key: 'off', label: '关' },
      { key: 'rain', label: '雨声' },
      { key: 'fire', label: '炉火' },
      { key: 'stream', label: '溪流' },
      { key: 'waves', label: '海浪' },
      { key: 'wind', label: '风声' },
      { key: 'white', label: '白噪音' },
      { key: 'brown', label: '棕色噪声' },
    ]

    function focusPlusGet() {
      if (S.cache.focusPlusPrefs) return S.cache.focusPlusPrefs
      const def = {
        typewriter: appPref('focusTypewriter', false) === true,
        dim: appPref('focusDim', true) !== false,
        sentence: false,
        sound: 'off', fullscreen: false,
      }
      try {
        const raw = JSON.parse(localStorage.getItem(FOCUS_PLUS_KEY) || 'null')
        if (raw && typeof raw === 'object') {
          if (typeof raw.typewriter === 'boolean') def.typewriter = raw.typewriter
          if (typeof raw.dim === 'boolean') def.dim = raw.dim
          if (typeof raw.sentence === 'boolean') def.sentence = raw.sentence
          def.sound = FOCUS_SOUNDS.some(s => s.key === raw.sound) ? raw.sound : 'off'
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
      { try { saveAppPrefs({ focusTypewriter: !!p.typewriter, focusDim: !!p.dim }) } catch { /* ignore */ } }
      // 应用设置里改了默认值后，下次进入/刷新时重新读取（这里不缓存失效，改由 focusSyncPrefsFromApp 调用）
    }
    /** #8 通用设置改了专注默认值后，丢弃内存缓存，让浮条读取新默认值。 */
    function focusInvalidatePrefsCache() { S.cache.focusPlusPrefs = null }
    function focusSoundLabel(mode) {
      const hit = FOCUS_SOUNDS.find(s => s.key === mode)
      return hit ? hit.label : '关'
    }

    /* ── 环境声：Web Audio 本地合成，不加载任何音频文件 ──
     * 雨 / 溪流 / 风声是噪声 + 滤波，炉火另有稀疏的爆裂声颗粒，海浪是慢速潮汐起伏。
     * 全部用 Web Audio 合成，不依赖音频文件和外网。 */
    function focusStopSound() {
      try { for (const n of (S.transient.focusSound.nodes || [])) { try { if (n.stop) n.stop() } catch { /* ignore */ } try { if (n.disconnect) n.disconnect() } catch { /* ignore */ } } } catch { /* ignore */ }
      try { if (S.transient.focusSound.gain) S.transient.focusSound.gain.disconnect() } catch { /* ignore */ }
      try { if (S.transient.focusSound.ctx && S.transient.focusSound.ctx.close) S.transient.focusSound.ctx.close() } catch { /* ignore */ }
      S.transient.focusSound = { ctx: null, nodes: [], gain: null, mode: 'off' }
    }

    /** 循环噪声缓冲：white 均匀白噪声 / brown 积分棕噪声。 */
    function focusNoiseBuffer(ctx, seconds, kind) {
      const len = Math.max(1, Math.floor(ctx.sampleRate * seconds))
      const buf = ctx.createBuffer(1, len, ctx.sampleRate)
      const data = buf.getChannelData(0)
      if (kind === 'brown') {
        let last = 0
        for (let i = 0; i < len; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; data[i] = last * 3.2 }
      } else {
        for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1
      }
      return buf
    }

    /** 炉火噼啪：4 秒缓冲里撒一些很短的指数衰减颗粒，随机出现、大小不一。 */
    function focusCrackleBuffer(ctx) {
      const seconds = 4
      const len = Math.max(1, Math.floor(ctx.sampleRate * seconds))
      const buf = ctx.createBuffer(1, len, ctx.sampleRate)
      const data = buf.getChannelData(0)
      const pops = Math.round(seconds * 7)
      for (let p = 0; p < pops; p++) {
        const start = Math.floor(Math.random() * (len - 1))
        const span = Math.min(len - start, Math.floor(ctx.sampleRate * (0.004 + Math.random() * 0.03)))
        const amp = 0.25 + Math.random() * 0.75
        for (let j = 0; j < span; j++) data[start + j] += (Math.random() * 2 - 1) * amp * Math.pow(1 - j / span, 2.2)
      }
      return buf
    }

    /** 慢速正弦 LFO 的音频缓冲（0.05–0.2 Hz），连到 AudioParam 上做周期起伏。 */
    function focusLfoBuffer(ctx, hz) {
      const seconds = 8
      const len = Math.max(1, Math.floor(ctx.sampleRate * seconds))
      const buf = ctx.createBuffer(1, len, ctx.sampleRate)
      const data = buf.getChannelData(0)
      for (let i = 0; i < len; i++) data[i] = Math.sin((i / ctx.sampleRate) * hz * Math.PI * 2)
      return buf
    }

    function focusStartSound(mode) {
      focusStopSound()
      if (!mode || mode === 'off') return true
      try {
        const AC = window.AudioContext || window.webkitAudioContext
        if (!AC) { toast('当前环境不支持环境声', 'warn'); return false }
        const ctx = new AC()
        const nodes = []
        const master = ctx.createGain()
        master.gain.value = 0
        master.connect(ctx.destination)
        const source = (buffer) => {
          const s = ctx.createBufferSource()
          s.buffer = buffer
          s.loop = true
          s.start()
          nodes.push(s)
          return s
        }
        const filter = (type, freq, q = 0.7) => {
          const f = ctx.createBiquadFilter()
          f.type = type
          f.frequency.value = freq
          f.Q.value = q
          return f
        }
        const lfo = (param, hz, depth) => {
          const g = ctx.createGain()
          g.gain.value = depth
          source(focusLfoBuffer(ctx, hz)).connect(g)
          g.connect(param)
          nodes.push(g)
        }
        const noise = kind => focusNoiseBuffer(ctx, 3, kind)
        // 2026-12-22：整体调轻约 12–15 dB 并去掉刺耳高频（原先的增益接近室内风扇，写作用太吵）。
        // 统一做「背景垫底」级：主增益 0.008–0.03，所有声源都过低通 / 窄带，不再有白噪音那种硬嘶声。
        let target = 0.02
        if (mode === 'white') {
          source(noise('white')).connect(filter('lowpass', 900)).connect(master); target = 0.008
        } else if (mode === 'brown') {
          source(noise('brown')).connect(filter('lowpass', 420)).connect(master); target = 0.024
        } else if (mode === 'rain') {
          source(noise('white')).connect(filter('highpass', 300)).connect(filter('lowpass', 1800)).connect(master)
          target = 0.018
          lfo(master.gain, 0.11, 0.004)
        } else if (mode === 'stream') {
          source(noise('white')).connect(filter('bandpass', 760, 0.55)).connect(filter('lowpass', 2200)).connect(master)
          target = 0.02
          lfo(master.gain, 0.22, 0.005)
        } else if (mode === 'waves') {
          source(noise('brown')).connect(filter('lowpass', 480)).connect(master)
          target = 0.03
          lfo(master.gain, 0.085, 0.012)
        } else if (mode === 'wind') {
          const bp = filter('bandpass', 360, 0.9)
          const g = ctx.createGain()
          g.gain.value = 0.05
          source(noise('white')).connect(bp).connect(g).connect(master)
          target = 0.022
          const sweep = source(focusLfoBuffer(ctx, 0.07))
          const sg = ctx.createGain()
          sg.gain.value = 220
          sweep.connect(sg); sg.connect(bp.frequency)
          nodes.push(sg)
          lfo(master.gain, 0.16, 0.007)
        } else if (mode === 'fire') {
          source(noise('brown')).connect(filter('lowpass', 380)).connect(master)
          target = 0.02
          const crackle = ctx.createGain()
          crackle.gain.value = 0.06
          source(focusCrackleBuffer(ctx)).connect(filter('lowpass', 2400)).connect(crackle).connect(master)
          nodes.push(crackle)
        } else {
          try { if (ctx.close) ctx.close() } catch { /* ignore */ }
          return false
        }
        master.gain.value = target
        try { if (ctx.state === 'suspended' && ctx.resume) ctx.resume() } catch { /* ignore */ }
        S.transient.focusSound = { ctx, nodes, gain: master, mode }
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
    /** 句式聚焦：只在专注模式 + 开启「句式聚焦」时生效；当前编辑面开启，其余编辑面关闭。 */
    function focusApplySentenceFocus(activeHandle) {
      try {
        const map = S.transient.richChapterEditors
        const on = !!(S.ui && S.ui.focusMode) && !!focusPlusGet().sentence
        if (map && typeof map.values === 'function') {
          for (const entry of map.values()) {
            const h = entry && entry.handle
            if (!h || typeof h.setFocusSentence !== 'function') continue
            const want = on && !!activeHandle && h === activeHandle
            try {
              if (typeof h.getFocusSentenceEnabled === 'function' && h.getFocusSentenceEnabled() === want) continue
              h.setFocusSentence({ enabled: want })
            } catch { /* ignore */ }
          }
        }
      } catch { /* ignore */ }
    }
    function focusSprintIsSet() {
      const sp = S.transient.focusSprint
      return !!(sp && (sp.endAt || sp.done))
    }
    function focusSprintLabel() {
      const sp = S.transient.focusSprint || { endAt: 0, timer: null, done: false }
      if (sp.done) return '冲刺结束'
      if (!sp.endAt) return '25 分钟冲刺'
      const left = Math.max(0, sp.endAt - Date.now())
      const mm = Math.floor(left / 60000)
      const ss = Math.floor((left % 60000) / 1000)
      return `冲刺 ${mm}:${String(ss).padStart(2, '0')}`
    }
    function focusSprintStop() {
      const sp = S.transient.focusSprint
      if (sp && sp.timer) { try { clearInterval(sp.timer) } catch { /* ignore */ } }
      S.transient.focusSprint = { endAt: 0, timer: null, done: false }
      try { syncFocusDock() } catch { /* ignore */ }
    }
    function focusSprintStart() {
      focusSprintStop()
      const endAt = Date.now() + 25 * 60 * 1000
      const timer = setInterval(() => {
        const sp = S.transient.focusSprint
        if (!sp || !sp.endAt) return
        if (Date.now() >= sp.endAt) {
          try { clearInterval(sp.timer) } catch { /* ignore */ }
          S.transient.focusSprint = { endAt: 0, timer: null, done: true }
        }
        try { syncFocusDock() } catch { /* ignore */ }
      }, 1000)
      S.transient.focusSprint = { endAt, timer, done: false }
      try { syncFocusDock() } catch { /* ignore */ }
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
      if (!S.ui.focusMode) {
        focusClearDimming()
        focusApplySentenceFocus(null)
        return
      }
      try {
        const hit = currentDraftRoot()
        const map = S.transient.richChapterEditors
        if (!hit || !map) { focusApplySentenceFocus(null); return }
        const entry = map.get(hit.node.id)
        const handle = entry && entry.handle
        if (handle && handle.view) {
          focusApplyParagraphDim(handle.view)
          focusApplySentenceFocus(handle)
          focusTypewriterScroll(handle)
        } else {
          focusApplySentenceFocus(null)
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
      app.classList.toggle('is-focus-sentence', on && p.sentence)
      app.classList.toggle('is-focus-full', on && (p.fullscreen || S.transient.focusFullscreenFallback))
      if (!on) { focusClearDimming(); focusApplySentenceFocus(null) }
    }

    function setFocusSound(key) {
      const p = focusPlusGet()
      const next = FOCUS_SOUNDS.some(s => s.key === key) ? key : 'off'
      if (next === p.sound) return
      if (next === 'off') {
        p.sound = 'off'
        saveFocusPlusPrefs()
        focusStopSound()
      } else {
        const ok = focusStartSound(next)
        p.sound = ok ? next : 'off'
        saveFocusPlusPrefs()
        if (ok) toast(`环境声：${focusSoundLabel(next)}`)
      }
      focusApplyDom()
      syncFocusDock()
    }

    /** 浮条的声音按钮：展开一个自然声菜单（关 / 雨声 / 炉火 / 溪流 / 海浪 / 风声 / 白噪音 / 棕色噪声）。 */
    function openFocusSoundMenu(anchor) {
      if (!anchor) return
      const p = focusPlusGet()
      openMenu(anchor, FOCUS_SOUNDS.map(s => ({
        label: s.label, checked: p.sound === s.key, onClick: () => setFocusSound(s.key),
      })))
    }

    function toggleFocusPlus(key) {
      const p = focusPlusGet()
      if (key === 'exit') {
        // 先退全屏（若在），再退出专注；一次点击直接回到普通写作视图
        if (p.fullscreen || S.transient.focusFullscreenFallback || document.fullscreenElement) focusExitFullscreen()
        if (S.ui.focusMode) togglePane('focus')
        return
      }
      if (key === 'sentence') {
        p.sentence = !p.sentence
        saveFocusPlusPrefs()
        if (!p.sentence) focusApplySentenceFocus(null)
        else if (S.ui.focusMode) focusSyncCurrentEditor()
      } else if (key === 'sprint') {
        if (focusSprintIsSet()) focusSprintStop()
        else focusSprintStart()
        return
      } else if (key === 'typewriter' || key === 'dim') {
        p[key] = !p[key]
        saveFocusPlusPrefs()
        if (key === 'dim' && !p.dim) focusClearDimming()
        if (key === 'typewriter' && p.typewriter) focusSyncCurrentEditor()
      } else if (key === 'sound') {
        const idx = Math.max(0, FOCUS_SOUNDS.findIndex(s => s.key === p.sound))
        setFocusSound(FOCUS_SOUNDS[(idx + 1) % FOCUS_SOUNDS.length].key)
        return
      } else if (key === 'fullscreen') {
        if (p.fullscreen || S.transient.focusFullscreenFallback || document.fullscreenElement) focusExitFullscreen()
        else focusEnterFullscreen()
      }
      focusApplyDom()
      syncFocusDock()
      if (S.ui.focusMode && (key === 'typewriter' || key === 'dim' || key === 'sentence')) focusSyncCurrentEditor()
    }

    /** 进入 / 退出专注模式时的总开关（由 togglePane('focus') 调用）。 */
    function focusPlusOnModeChange(on) {
      const p = focusPlusGet()
      if (on) {
        focusSprintStop()
        if (p.fullscreen && !document.fullscreenElement) focusEnterFullscreen()
        focusApplyDom()
        if (p.sound !== 'off') {
          const ok = focusStartSound(p.sound)
          if (!ok) { p.sound = 'off'; saveFocusPlusPrefs() }
        }
        setTimeout(() => { focusApplyDom(); syncFocusDock(); focusSyncCurrentEditor() }, 80)
        try {
          if (!appPref('focusHintSeen', false)) {
            saveAppPrefs({ focusHintSeen: true })
            setTimeout(() => { try { toast('专注模式：Esc 退出 · 底部浮条切换滚动 / 聚焦 / 全屏') } catch { /* ignore */ } }, 120)
          }
        } catch { /* ignore */ }
      } else {
        focusSprintStop()
        focusStopSound()
        focusClearDimming()
        focusApplySentenceFocus(null)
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
        chip('dim', p.dim, '弱化其他段', '弱化其他段：调淡当前段之外的正文', 'focus'),
        chip('sentence', p.sentence, '句式聚焦', '句式聚焦：只轻高亮当前句，其余文字略弱（只改显示，不改正文）', 'rows'),
        h('button', {
          class: 'wd-focus-chip' + (p.sound !== 'off' ? ' on' : ''), type: 'button', dataset: { focusPlus: 'sound' },
          'aria-pressed': String(p.sound !== 'off'), title: '环境声（本地合成）',
          onClick: e => openFocusSoundMenu(e.currentTarget),
        }, ic('spark', 12), h('span', { class: 'wd-focus-chip-label' }, `声音：${focusSoundLabel(p.sound)}`)),
        h('button', {
          class: 'wd-focus-chip' + (focusSprintIsSet() ? ' on' : ''), type: 'button', dataset: { focusPlus: 'sprint' },
          'aria-pressed': String(!!(S.transient.focusSprint && S.transient.focusSprint.endAt)),
          title: '25 分钟冲刺计时：只安静显示，不通知、不弹窗、不计数；再点一下停止重来',
          onClick: () => { try { toggleFocusPlus('sprint') } catch { /* ignore */ } },
        }, ic('history', 12), h('span', { class: 'wd-focus-chip-label', dataset: { focusSprintLabel: '1' } }, focusSprintLabel())),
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
        dim: !!p.dim,
        sentence: !!p.sentence,
        sound: p.sound !== 'off',
        fullscreen: !!p.fullscreen || S.transient.focusFullscreenFallback,
        sprint: !!focusSprintIsSet(),
      }
      for (const btn of dock.querySelectorAll('[data-focus-plus]')) {
        const key = btn.dataset.focusPlus
        const on = !!state[key]
        btn.classList.toggle('on', on)
        btn.setAttribute('aria-pressed', key === 'sprint'
          ? String(!!(S.transient.focusSprint && S.transient.focusSprint.endAt))
          : String(on))
        if (key === 'sound') {
          const label = btn.querySelector('.wd-focus-chip-label')
          if (label) label.textContent = `声音：${focusSoundLabel(p.sound)}`
        }
        if (key === 'sprint') {
          const label = btn.querySelector('[data-focus-sprint-label]')
          if (label) label.textContent = focusSprintLabel()
        }
      }
    }
