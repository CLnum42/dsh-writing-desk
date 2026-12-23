/* ───────────────────────── 面板宽度：拖拽分隔条 + 纸面预算 ───────────────────────── */

    /**
     * 写作模式的面板宽度与「纸面」预算。
     *
     *  - 大纲栏、材料栏宽度可拖拽（范围见 PANE_LIMITS），双击分隔条恢复默认，宽度写进 S.transient.panePrefs。
     *  - 纸面（正文）是唯一弹性列，正文行宽下限恒为 480（约 30 字/行），不随纸面状态变化。
     *  - 空间不够时按「损失最小」的顺序自动让位：
     *      ① 临时压窄两侧栏（先材料栏再大纲栏，只压到自动下限 fit，不写偏好）
     *      ② 收材料栏
     *      ③ 收大纲栏
     *  - 自动让位只改运行时状态（S.ui.leftOpen / rightOpen、S.transient.paneFit），不写 S.transient.panePrefs、不写 localStorage，
     *    所以不会覆盖宽屏下的偏好。只有「几何条件」变化（窗口宽度、面板宽度、纸面下限 / 折叠档位、专注模式、选中章节）
     *    才重新判定；手动开关某一栏本身不触发重新判定，因此同一宽度下用户仍然可以手动开合。
     */
    const PANE_LIMITS = {
      left: { min: 220, max: 340, def: 260, fit: 200 },
      right: { min: 280, max: 480, def: 320, fit: 230 },
    }
    /** 助手接管右栏时的独立宽度（不共用 rightWidth）：可拖 320–720，默认 420，双击复原。
     *  覆盖层（窄屏 / 专注）可拖到 340–920（不超过窗口 96%），两种形态共用同一个设备级偏好 aiWidth。 */
    const ASSISTANT_PANE_LIMITS = { min: 320, max: 720, def: 420, fit: 300 }
    const ASSISTANT_OVERLAY_LIMITS = { min: 340, max: 920 }
    const AI_WIDTH_KEY = 'writing-desk:ai-width'
    /** 自动压窄后的助手栏实际宽度（0 = 用偏好）。只活在这一屏，不写偏好。 */

    function clampAiWidth(w) {
      const n = Math.round(Number(w) || ASSISTANT_PANE_LIMITS.def)
      return Math.max(ASSISTANT_PANE_LIMITS.min, Math.min(ASSISTANT_OVERLAY_LIMITS.max, n))
    }
    /** 用户的助手宽度偏好（设备级，localStorage）。 */
    function aiWidthPref() {
      if (S.cache.aiWidthCache !== null) return S.cache.aiWidthCache
      let w = ASSISTANT_PANE_LIMITS.def
      try { const raw = localStorage.getItem(AI_WIDTH_KEY); const n = raw ? Number(raw) : NaN; if (isFinite(n) && n > 0) w = n } catch { /* ignore */ }
      S.cache.aiWidthCache = clampAiWidth(w)
      return S.cache.aiWidthCache
    }
    function setAiWidth(w) { S.cache.aiWidthCache = clampAiWidth(w); S.transient.aiFit = 0 }
    function commitAiWidth() {
      try { localStorage.setItem(AI_WIDTH_KEY, String(S.cache.aiWidthCache || ASSISTANT_PANE_LIMITS.def)) } catch { /* ignore */ }
    }
    /** 停靠形态实际生效宽度：min(偏好, 720, 自动压窄值 S.transient.aiFit)。渲染处一律用这个。 */
    function aiPaneWidthPx() {
      const pref = Math.min(ASSISTANT_PANE_LIMITS.max, aiWidthPref())
      return S.transient.aiFit > 0 ? Math.min(pref, S.transient.aiFit) : pref
    }
    /** 覆盖层形态宽度：偏好夹在 340–920，且不超过窗口 96%（< 640px 由 CSS 接管为 100vw）。 */
    function aiOverlayWidthPx() {
      const w = Math.max(ASSISTANT_OVERLAY_LIMITS.min, aiWidthPref())
      const vw = (typeof window !== 'undefined' && window.innerWidth) || 1200
      return Math.min(w, Math.round(vw * 0.96))
    }
    function aiOverlayEditable() {
      const vw = (typeof window !== 'undefined' && window.innerWidth) || 1200
      return vw >= 640
    }
    function applyAiDomWidth(w) {
      const pane = rootEl && rootEl.querySelector('.wd-aw-layer.is-pane')
      if (pane) pane.style.width = w + 'px'
    }
    /** 键盘 / 双击 / 输入改宽度后：重算预算；布局没变就只改 DOM，变了就整体重绘。 */
    function applyAiWidthChange() {
      S.transient.budgetKey = ''
      if (applyWidthBudget()) render()
      else applyAiDomWidth(aiPaneWidthPx())
    }
    function nudgeAiWidth(w) {
      const lim = ASSISTANT_PANE_LIMITS
      setAiWidth(Math.max(lim.min, Math.min(lim.max, w)))
      applyAiWidthChange()
      commitAiWidth()
    }
    /** 正文行宽下限（px）：16px 正文约 30 字/行。预算按「正文能拿到多宽的行」求解，而不是只算纸面列宽。 */
    const PAPER_MIN = 480
    /** 侧栏收起后的竖轨宽度（.wd-rail）。收起来的栏仍占一条竖轨，预算也要算进去。 */
    const RAIL_W = 30
    /** 滚动容器 .wd-paper-scroll 的左右内边距兜底值（--wd-s-u14 × 2）；能量到 DOM 时以实测为准。 */
    const SCROLL_PAD_FALLBACK = 28
    /** 纸面左右内边距（--wd-paper-px）的兜底档位，与 CSS 一致：常规 56、data-narrow=1（≤940）28、data-narrow=2（≤760）18。 */
    function paperPadPx(W) {
      try {
        if (typeof rootEl !== 'undefined' && rootEl && typeof window !== 'undefined' && window.getComputedStyle) {
          const cs = window.getComputedStyle(rootEl)
          const v = cs && cs.getPropertyValue ? parseFloat(cs.getPropertyValue('--wd-paper-px')) : NaN
          if (isFinite(v) && v >= 0) return v
        }
      } catch { /* ignore */ }
      const w = Number(W) || 0
      return w < 760 ? 18 : w < 940 ? 28 : 56
    }
    /** .wd-paper-scroll 的左右内边距（能量到 DOM 时实测，否则用兜底常量）。 */
    function scrollPadPx() {
      try {
        if (typeof rootEl !== 'undefined' && rootEl && typeof window !== 'undefined' && window.getComputedStyle) {
          const sc = rootEl.querySelector && rootEl.querySelector('.wd-paper-scroll')
          if (sc) {
            const cs = window.getComputedStyle(sc)
            const l = parseFloat(cs && cs.paddingLeft), r = parseFloat(cs && cs.paddingRight)
            if (isFinite(l) && isFinite(r) && l + r > 0) return l + r
          }
        }
      } catch { /* ignore */ }
      return SCROLL_PAD_FALLBACK
    }

    /** 自动压窄后的实际宽度（0 = 用偏好宽度）。只活在这一屏，不写偏好。 */


    function clampPaneWidth(side, w) {
      const lim = PANE_LIMITS[side]
      const n = Math.round(Number(w) || lim.def)
      return Math.max(lim.min, Math.min(lim.max, n))
    }

    /** 用户偏好里的面板宽度（clamp 后）。 */
    function paneWidth(side) {
      return clampPaneWidth(side, side === 'left' ? S.ui.outlineWidth : S.ui.rightWidth)
    }

    /** 这一屏实际生效的面板宽度：偏好宽度与自动压窄值取较小者。渲染处一律用这个。 */
    function paneWidthPx(side) {
      const pref = paneWidth(side)
      return S.transient.paneFit[side] > 0 ? Math.min(pref, S.transient.paneFit[side]) : pref
    }

    function setPaneWidth(side, w) {
      if (side === 'left') S.ui.outlineWidth = w
      else S.ui.rightWidth = w
      // 手动拖过这一栏：这次拖动的结果优先，不再被自动压窄值压回去
      S.transient.paneFit[side] = 0
    }

    function paneSelector(side) {
      if (side === 'left') {
        if (S.ui.mode === 'library') return S.ui.noteView === 'board' ? '.wd-org-outline' : '.wd-note-nav'
        return '.wd-outline'
      }
      if (S.ui.mode === 'body') return '.wd-body-checks'
      if (S.ui.mode === 'library') return S.ui.noteView === 'board' ? '.wd-org-pool' : '.wd-lib-right'
      return S.ui.dockNote ? '.wd-peek-dock' : '.wd-materials'
    }

    function commitPaneWidth(side) {
      if (side === 'left') S.transient.panePrefs.outlineWidth = S.ui.outlineWidth
      else S.transient.panePrefs.rightWidth = S.ui.rightWidth
      saveUiPrefs()
    }

    /** 用户手动开关了某一栏：之后的「自动恢复」不再覆盖这个手动决定。 */
    function notePaneToggled(side) {
      S.transient.budgetAuto[side] = false
    }

    /** 换了项目 / 重新读了偏好：下一次按当前几何重新判定。 */
    function resetPaneBudget() {
      S.transient.budgetKey = ''
      S.transient.budgetAuto = { left: false, right: false }
      S.transient.paneFit = { left: 0, right: 0 }
      S.transient.aiFit = 0
    }

    /** 计划条目清单在纸面的「规划」态里，不再占横向空间；保留函数名给旧调用方与测试。 */
    function sbBudgetWidth() {
      return 0
    }

    /** 四视图卡片外壳（.wd-ws.write / .wd-ws.body）的横向占用：画布左右留白 + 栏间距。
     *  与 01d 样式同源：常规留白 12 / 栏距 10，窄窗（data-narrow）留白 8 / 栏距 8；
     *  每开一栏多一个分隔条，因此会多一个栏间距（开栏 2 项、收栏 1 项）。 */
    const SHELL_PAD_X = 12
    const SHELL_PAD_NARROW_X = 8
    const SHELL_GAP_X = 10
    const SHELL_GAP_NARROW_X = 8
    function shellChromeX(W, leftOpen, rightOpen) {
      const w = Number(W) || 0
      const narrow = w > 0 && w < 940
      const pad = narrow ? SHELL_PAD_NARROW_X : SHELL_PAD_X
      const gap = narrow ? SHELL_GAP_NARROW_X : SHELL_GAP_X
      const leftItems = leftOpen ? 2 : 1
      const rightItems = rightOpen ? 2 : 1
      return 2 * pad + (leftItems + rightItems) * gap
    }

    /** 纸面列宽下限：正文行宽下限 + 纸面左右内边距 + 滚动区左右内边距。
     *  只随窗口宽度档位（data-narrow 决定的纸面内边距）变化，不随纸面状态（写作 / 规划）变化。 */
    function paperFloor(W) {
      const w = Number(W) || (typeof rootEl !== 'undefined' && rootEl ? rootEl.clientWidth : 0) || (typeof window !== 'undefined' && window.innerWidth) || 0
      return PAPER_MIN + 2 * paperPadPx(w) + scrollPadPx()
    }

    /**
     * 求这一屏的布局：从「损失最小」的形态开始试，第一个放得下正文行宽下限的就是答案。
     * 形态顺序：原样（必要时压窄两侧栏）→ 收右栏（留竖轨）→ 收左栏。
     * 返回 { left, right, fitL, fitR }；fitL / fitR 为 0 表示用偏好宽度。
     */
    function solveWidthBudget(W, wantLeft, wantRight, rightDesc) {
      const floor = paperFloor(W)
      const prefL = paneWidth('left')
      const rd = rightDesc || { pref: paneWidth('right'), fit: PANE_LIMITS.right.fit, removable: true }
      const prefR = rd.pref
      const railR = rd.removable === false ? 0 : RAIL_W
      const railL = RAIL_W

      const shapes = [{ left: wantLeft, right: wantRight }]
      if (wantRight && rd.removable !== false) shapes.push({ left: wantLeft, right: false })
      if (wantLeft) shapes.push({ left: false, right: rd.removable === false ? wantRight : false })

      for (const sh of shapes) {
        let lw = sh.left ? prefL : railL
        let rw = sh.right ? prefR : railR
        // 超出的宽度：先从右栏（或助手栏）减（下限 fit），再减大纲栏；收起栏的竖轨宽度与外壳留白不能减
        let over = lw + rw + shellChromeX(W, sh.left, sh.right) + floor - W
        if (over <= 0) return { left: sh.left, right: sh.right, fitL: 0, fitR: 0 }
        if (sh.right) { const cut = Math.min(over, rw - rd.fit); rw -= cut; over -= cut }
        if (over > 0 && sh.left) { const cut = Math.min(over, lw - PANE_LIMITS.left.fit); lw -= cut; over -= cut }
        if (over <= 0) {
          return {
            left: sh.left, right: sh.right,
            fitL: sh.left && lw < prefL ? lw : 0,
            fitR: sh.right && rw < prefR ? rw : 0,
          }
        }
      }
      // 实在放不下（极窄窗口）：两侧栏都收；助手停靠时不能收，保底线 = 助手栏自动下限
      if (rd.removable === false) return { left: false, right: true, fitL: 0, fitR: rd.fit }
      return { left: false, right: false, fitL: 0, fitR: 0 }
    }

    /**
     * 纸面预算判定。返回是否改动了布局（调用方据此重绘）。
     */
    function applyWidthBudget() {
      if (!rootEl || disposed || !S.data.project || (S.ui.mode !== 'write' && S.ui.mode !== 'body')) { S.transient.budgetKey = ''; S.transient.aiFit = 0; return false }
      const W = rootEl.clientWidth || 0
      if (!W) return false
      const aiOn = assistantV2DockedRail()
      const key = [W, S.ui.outlineWidth, S.ui.rightWidth, aiOn ? 'ai' + Math.min(ASSISTANT_PANE_LIMITS.max, aiWidthPref()) : '', paperFloor(W), S.ui.focusMode ? 1 : 0, S.ui.selectedChapterId || ''].join('|')
      if (key === S.transient.budgetKey) return false
      S.transient.budgetKey = key
      if (S.ui.focusMode) return false

      // 之前因预算自动收起的栏：这次按「用户偏好」去求解（放得下就自动恢复）
      const wantLeft = S.transient.budgetAuto.left ? S.transient.panePrefs.left : S.ui.leftOpen
      const wantRight = aiOn ? true : (S.transient.budgetAuto.right ? S.transient.panePrefs.right : S.ui.rightOpen)
      const aiRightDesc = aiOn ? { pref: Math.min(ASSISTANT_PANE_LIMITS.max, aiWidthPref()), fit: ASSISTANT_PANE_LIMITS.fit, removable: false } : null
      const solved = solveWidthBudget(W, wantLeft, wantRight, aiRightDesc)

      let changed = false
      if (solved.left !== S.ui.leftOpen) { S.ui.leftOpen = solved.left; changed = true }
      if (aiOn) {
        if (S.transient.aiFit !== solved.fitR) { S.transient.aiFit = solved.fitR; changed = true }
      } else {
        if (solved.right !== S.ui.rightOpen) { S.ui.rightOpen = solved.right; changed = true }
        if (S.transient.aiFit !== 0) { S.transient.aiFit = 0; changed = true }
      }
      const fitR = aiOn ? 0 : solved.fitR
      if (S.transient.paneFit.left !== solved.fitL || S.transient.paneFit.right !== fitR) { S.transient.paneFit = { left: solved.fitL, right: fitR }; changed = true }
      S.transient.budgetAuto.left = wantLeft && !solved.left
      S.transient.budgetAuto.right = aiOn ? false : (wantRight && !solved.right)
      return changed
    }

    /** 可拖拽分隔条：拖动调整某一栏宽度，双击恢复默认。side 可为 'left' | 'right' | 'ai'（助手接管右栏）。 */
    function renderPaneSplitter(side) {
      const lim = side === 'ai' ? ASSISTANT_PANE_LIMITS : PANE_LIMITS[side]
      const name = side === 'left' ? '大纲栏' : side === 'ai' ? '助手栏' : '右栏'
      const aiProps = side === 'ai' ? {
        tabindex: '0',
        onKeydown: e => {
          const cur = aiPaneWidthPx()
          // 助手栏贴右：分隔条 ← 变宽、→ 变窄（Shift 步长 ×4）
          if (e.key === 'ArrowLeft') { e.preventDefault(); nudgeAiWidth(cur + (e.shiftKey ? 64 : 16)) }
          else if (e.key === 'ArrowRight') { e.preventDefault(); nudgeAiWidth(cur - (e.shiftKey ? 64 : 16)) }
          else if (e.key === 'Home') { e.preventDefault(); nudgeAiWidth(ASSISTANT_PANE_LIMITS.def) }
        },
      } : null
      return h('div', {
        class: 'wd-split wd-split-' + side, role: 'separator', 'aria-orientation': 'vertical', 'aria-label': `拖动调整${name}宽度`,
        title: `拖动调整${name}宽度（${lim.min}–${lim.max}px）；双击恢复默认 ${lim.def}px`,
        ...(aiProps || {}),
        onPointerdown: e => startPaneResize(e, side),
        onDblclick: () => {
          if (side === 'ai') {
            setAiWidth(ASSISTANT_PANE_LIMITS.def)
            applyAiWidthChange()
            commitAiWidth()
            return
          }
          const key = currentPaneLayoutKey()
          const viewDef = (typeof VIEW_PANE_DEFAULTS === 'object' && VIEW_PANE_DEFAULTS[key]) ? VIEW_PANE_DEFAULTS[key] : null
          const defW = viewDef ? (side === 'left' ? viewDef.outlineWidth : viewDef.rightWidth) : lim.def
          setPaneWidth(side, defW)
          const pane = rootEl && rootEl.querySelector(paneSelector(side))
          if (pane) { pane.style.width = defW + 'px'; pane.style.flexBasis = defW + 'px' }
          commitPaneWidth(side)
          if (applyWidthBudget()) render()
        },
      })
    }

    function startPaneResize(e, side) {
      if (!e || (e.button !== undefined && e.button !== 0)) return
      e.preventDefault()
      const ws = rootEl && (S.ui.mode === 'library'
        ? (rootEl.querySelector('.wd-org') || rootEl.querySelector('.wd-lib-body'))
        : rootEl.querySelector('.wd-ws'))
      const pane = rootEl && rootEl.querySelector(side === 'ai' ? '.wd-aw-layer.is-pane' : paneSelector(side))
      if (!ws || !pane) return
      const lim = side === 'ai' ? ASSISTANT_PANE_LIMITS : PANE_LIMITS[side]
      const rect = ws.getBoundingClientRect()
      const other = side === 'left' ? (S.ui.rightOpen ? paneWidthPx('right') : RAIL_W) : (S.ui.leftOpen ? paneWidthPx('left') : RAIL_W)
      // 拖动中不让纸面被挤到正文行宽下限以下：上限同时受「面板上限」与「纸面预算」约束（收起的另一栏仍占一条竖轨）
      const chrome = shellChromeX(rect.width, side === 'left' ? true : S.ui.leftOpen, side === 'right' || side === 'ai' ? true : S.ui.rightOpen)
      const maxByBudget = Math.round(rect.width - other - chrome - paperFloor(rect.width))
      const max = Math.max(lim.min, Math.min(lim.max, maxByBudget))
      try { if (e.currentTarget && e.currentTarget.setPointerCapture && e.pointerId !== undefined) e.currentTarget.setPointerCapture(e.pointerId) } catch { /* ignore */ }
      document.body.classList.add('wd-col-resizing')
      const onMove = ev => {
        const raw = side === 'left' ? ev.clientX - rect.left : rect.right - ev.clientX
        const w = Math.round(Math.max(lim.min, Math.min(max, raw)))
        if (side === 'ai') setAiWidth(w)
        else setPaneWidth(side, w)
        pane.style.width = w + 'px'
        if (side !== 'ai') pane.style.flexBasis = w + 'px'
      }
      const onUp = () => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        window.removeEventListener('pointercancel', onUp)
        document.body.classList.remove('wd-col-resizing')
        if (side === 'ai') commitAiWidth()
        else commitPaneWidth(side)
        S.transient.budgetKey = ''
        const changed = applyWidthBudget()
        if (changed) render()
        else if (side === 'ai') applyAiDomWidth(aiPaneWidthPx())
      }
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
      window.addEventListener('pointercancel', onUp)
    }

    /* ── 覆盖层（窄屏 / 专注）助手面板：左缘手柄拖宽；写同一个 aiWidth 偏好；< 640px 由 CSS 接管为 100vw ── */
    function applyAiOverlayWidth(handle, w) {
      const sheet = handle && handle.closest ? handle.closest('.wd-aw-sheet') : null
      if (!sheet) return
      setAiWidth(w)
      sheet.style.width = aiOverlayWidthPx() + 'px'
      commitAiWidth()
    }
    function startAiOverlayResize(e) {
      if (!e || (e.button !== undefined && e.button !== 0)) return
      e.preventDefault()
      const handle = e.currentTarget
      const sheet = handle && handle.closest ? handle.closest('.wd-aw-sheet') : null
      if (!sheet) return
      const vw = (typeof window !== 'undefined' && window.innerWidth) || 1200
      const min = ASSISTANT_OVERLAY_LIMITS.min
      const max = Math.max(min, Math.min(ASSISTANT_OVERLAY_LIMITS.max, Math.round(vw * 0.96)))
      try { if (handle.setPointerCapture && e.pointerId !== undefined) handle.setPointerCapture(e.pointerId) } catch { /* ignore */ }
      document.body.classList.add('wd-col-resizing')
      const onMove = ev => {
        const w = Math.round(Math.max(min, Math.min(max, vw - ev.clientX)))
        setAiWidth(w)
        sheet.style.width = w + 'px'
      }
      const onUp = () => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        window.removeEventListener('pointercancel', onUp)
        document.body.classList.remove('wd-col-resizing')
        commitAiWidth()
      }
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
      window.addEventListener('pointercancel', onUp)
    }
    function onAiOverlayHandleKey(e, handle) {
      const cur = aiWidthPref()
      const step = e.shiftKey ? 64 : 16
      if (e.key === 'ArrowLeft') { e.preventDefault(); applyAiOverlayWidth(handle, cur + step) }
      else if (e.key === 'ArrowRight') { e.preventDefault(); applyAiOverlayWidth(handle, cur - step) }
      else if (e.key === 'Home') { e.preventDefault(); applyAiOverlayWidth(handle, ASSISTANT_PANE_LIMITS.def) }
    }