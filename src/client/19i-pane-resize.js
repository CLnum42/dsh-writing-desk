/* ───────────────────────── 面板宽度：拖拽分隔条 + 纸面预算 ───────────────────────── */
    /* 写作模式栏宽：可拖拽 / 双击恢复默认；正文弹性列行宽下限 480（纸面预算）；
       空间不够按损失最小依次：压窄两侧栏（只压到 fit，不写偏好）→ 收材料栏 → 收大纲栏；
       自动让位只改 S.ui 开关与 S.transient.paneFit，不写偏好，几何条件变化才重判。 */
    const PANE_LIMITS = {
      left: { min: 220, max: 340, def: 260, fit: 200 },
      right: { min: 280, max: 480, def: 320, fit: 230 },
    }
    /** 助手接管右栏时的独立宽度（不共用 rightWidth）：可拖 320–720，默认 420，双击复原。
     *  覆盖层（窄屏 / 专注）可拖到 340–920（不超过窗口 96%），两种形态共用同一个设备级偏好 aiWidth。 */
    const ASSISTANT_PANE_LIMITS = { min: 320, max: 720, def: 420, fit: 300 }
    const ASSISTANT_OVERLAY_LIMITS = { min: 340, max: 920 }
    const AI_WIDTH_KEY = 'writing-desk:ai-width'
    /** 当前写作台窗口宽度（布局预算以工作区实测宽度为准）。 */
    function paneViewWidth() {
      try { if (rootEl && rootEl.clientWidth) return rootEl.clientWidth } catch { /* ignore */ }
      return (typeof window !== 'undefined' && window.innerWidth) || 1280
    }
    /** 当前窗口下栏宽上限：至少保留原来的静态上限，同时允许宽到窗口一半（单侧展开时与中栏等宽对照）。 */
    function paneLimit(side) {
      const lim = PANE_LIMITS[side]
      return { ...lim, max: Math.max(lim.max, Math.floor(paneViewWidth() / 2)) }
    }
    function assistantDockLimit() {
      const lim = ASSISTANT_PANE_LIMITS
      return { ...lim, max: Math.max(lim.max, Math.floor(paneViewWidth() / 2)) }
    }
    function clampAiWidth(w) {
      const n = Math.round(Number(w) || ASSISTANT_PANE_LIMITS.def)
      const cap = Math.max(ASSISTANT_OVERLAY_LIMITS.max, Math.floor(paneViewWidth() / 2))
      return Math.max(ASSISTANT_PANE_LIMITS.min, Math.min(cap, n))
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
    /** 停靠形态实际生效宽度：min(偏好, 当前窗口一半上限, 自动压窄值 S.transient.aiFit)。渲染处一律用这个。 */
    function aiPaneWidthPx() {
      const pref = Math.min(assistantDockLimit().max, aiWidthPref())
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
      if (typeof syncAiWSlotWidthDom === 'function') syncAiWSlotWidthDom(w)
    }
    /** 键盘 / 双击 / 输入改宽度后：重算预算；布局没变就只改 DOM，变了就整体重绘。 */
    function applyAiWidthChange() {
      clearPaneManual()
      S.transient.paneFit = { left: 0, right: 0 }
      S.transient.budgetKey = ''
      if (applyWidthBudget()) { render(); return }
      applyAiDomWidth(aiPaneWidthPx())
      const other = paneShiftOther('ai')
      if (other.open) syncPaneWidthDom(other.side)
    }
    function nudgeAiWidth(w) {
      const lim = assistantDockLimit(), W = rootEl ? rootEl.clientWidth : 0
      setAiWidth(Math.max(lim.min, Math.min(lim.max, w)))
      if (W && finishPaneDragLayout('ai', W)) render()
      else { syncPaneWidthDom('ai'); const other = paneShiftOther('ai'); if (other.open) syncPaneWidthDom(other.side) }
      commitAiWidth()
    }
    /** 正文行宽下限（px）：16px 正文约 30 字/行。预算按「正文能拿到多宽的行」求解，而不是只算纸面列宽。 */
    const PAPER_MIN = 480
    /** 侧栏收起后不占宽度（不再留竖轨）；保留常量名给预算公式读作 0。 */
    const RAIL_W = 0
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
    function clampPaneWidth(side, w) {
      const lim = paneLimit(side)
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
      if (aiwRightSlotOn() && (side === 'ai' || side === 'right')) return '.wd-aiw-slot'
      if (side === 'ai') return '.wd-aw-layer.is-pane'
      if (side === 'left') {
        if (S.ui.mode === 'library') return S.ui.noteView === 'board' ? '.wd-org-outline' : '.wd-note-nav'
        return '.wd-outline'
      }
      if (S.ui.mode === 'body') return '.wd-body-checks'
      if (S.ui.mode === 'library') return S.ui.noteView === 'board' ? '.wd-org-pool' : '.wd-lib-right'
      return '.wd-materials'
    }
    /** 当前视图下分割条双击恢复的默认宽度（①素材 240/420、②大纲 248/380，其余 260/320）。 */
    function paneDefaultWidth(side) {
      if (side === 'ai') return ASSISTANT_PANE_LIMITS.def
      const def = (typeof VIEW_PANE_DEFAULTS === 'object' && VIEW_PANE_DEFAULTS[currentPaneLayoutKey()]) || null
      return def ? (side === 'left' ? def.outlineWidth : def.rightWidth) : PANE_LIMITS[side].def
    }
    function commitPaneWidth(side) {
      if (side === 'left') S.transient.panePrefs.outlineWidth = S.ui.outlineWidth
      else S.transient.panePrefs.rightWidth = S.ui.rightWidth
      saveUiPrefs()
    }
    /** 拖动某侧时另一侧是谁、是否开着（助手停靠时右栏由助手接管）。 */
    function paneShiftOther(side) {
      const aiOn = assistantV2DockedRail()
      const aiwOn = aiwRightSlotOn()
      return side === 'left' ? { side: aiOn ? 'ai' : 'right', open: aiOn || aiwOn || !!S.ui.rightOpen } : { side: 'left', open: !!S.ui.leftOpen }
    }
    function panePrefWidthFor(side) { return side === 'ai' ? Math.min(assistantDockLimit().max, aiWidthPref()) : paneWidth(side) }
    function paneFitFloorFor(side) { return side === 'ai' ? ASSISTANT_PANE_LIMITS.fit : PANE_LIMITS[side].fit }
    function setPaneFitValue(side, w) { const v = w > 0 ? Math.round(w) : 0; if (side === 'ai') S.transient.aiFit = v; else S.transient.paneFit[side] = v }
    function clearPaneManual() { S.transient.paneManual = { side: '', other: '', W: 0 } }
    function paneDragChrome(side, W) { return shellChromeX(W, side === 'left' || !!S.ui.leftOpen, side === 'right' || side === 'ai' || aiwRightSlotOn() || !!assistantV2DockedRail() || !!S.ui.rightOpen) }
    /** 手动拖动上限：统一到扣掉外壳后的半窗；先把另一侧压到最小，中栏最多临时降到可写底线。 */
    function paneDragMax(side, W) {
      const lim = side === 'ai' ? assistantDockLimit() : paneLimit(side), other = paneShiftOther(side), chrome = paneDragChrome(side, W)
      const hard = W - chrome - paperDragFloor(W) - (other.open ? paneFitFloorFor(other.side) : 0)
      return Math.max(lim.min, Math.min(lim.max, Math.floor((W - chrome) / 2), hard))
    }
    /** 拖动某侧宽度 w 时，另一侧应临时让位到多少：先守中栏舒适线，压到最小仍不够才启用放宽底线。 */
    function paneDragOtherFit(side, w, W) {
      const other = paneShiftOther(side)
      if (!other.open) return { side: '', width: 0, fit: 0 }
      const pref = panePrefWidthFor(other.side), min = paneFitFloorFor(other.side)
      const width = Math.max(min, Math.min(pref, Math.floor(W - paneDragChrome(side, W) - w - paperFloor(W))))
      return { side: other.side, width, fit: width < pref ? width : 0 }
    }
    function syncPaneWidthDom(side) {
      if (side === 'ai') return applyAiDomWidth(aiPaneWidthPx())
      const el = rootEl && rootEl.querySelector(paneSelector(side)), w = paneWidthPx(side)
      if (el) { el.style.width = w + 'px'; el.style.flexBasis = w + 'px' }
    }
    function paneBudgetKey(W) { const aiOn = assistantV2DockedRail(), aiwOn = aiwRightSlotOn(); return [W, S.ui.outlineWidth, S.ui.rightWidth, aiOn ? 'ai' + Math.min(assistantDockLimit().max, aiWidthPref()) : '', aiwOn ? 'aiw' : '', paperFloor(W), S.ui.focusMode ? 1 : 0, S.ui.selectedChapterId || ''].join('|') }
    /** 手动拖动后按「被拖栏偏好 + 另一侧让位 + 中栏放宽底线」重排当前宽度；不写偏好，仅在手动放宽生效期间使用。 */
    function applyManualPaneLayout(side, W) {
      const pm = S.transient.paneManual, lim = side === 'ai' ? assistantDockLimit() : paneLimit(side)
      const pref = panePrefWidthFor(side), w = Math.max(lim.min, Math.min(pref, paneDragMax(side, W)))
      setPaneFitValue(side, w < pref ? w : 0)
      const sq = paneDragOtherFit(side, w, W)
      if (sq.side) setPaneFitValue(sq.side, sq.fit)
      if (pm.other && pm.other !== sq.side) setPaneFitValue(pm.other, 0)
      pm.W = W; pm.other = sq.side || ''
    }
    /** 松手结算：舒适布局放得下就走原自动预算；需要放宽中栏时保留手动结果，不弹回。 */
    function finishPaneDragLayout(side, W) {
      const st = paneShiftOther(side), w = panePrefWidthFor(side), chrome = paneDragChrome(side, W)
      const comfortable = !st.open || w + paneFitFloorFor(st.side) + chrome + paperFloor(W) <= W + 1
      if (!comfortable) {
        S.transient.paneManual = { side, other: st.side || '', W }
        applyManualPaneLayout(side, W)
        S.transient.budgetKey = paneBudgetKey(W)
        return false
      }
      clearPaneManual()
      if (st.side) setPaneFitValue(st.side, 0)
      S.transient.budgetKey = ''
      return applyWidthBudget()
    }
    /** 用户手动开关了某一栏：之后的「自动恢复」不再覆盖这个手动决定。 */
    function notePaneToggled(side) {
      const pm = S.transient.paneManual
      if (pm && pm.side) {
        clearPaneManual()
        setPaneFitValue(pm.side, 0)
        if (pm.other) setPaneFitValue(pm.other, 0)
        S.transient.budgetKey = ''
      }
      S.transient.budgetAuto[side] = false
    }
    /** 换了项目 / 重新读了偏好：下一次按当前几何重新判定。 */
    function resetPaneBudget() {
      S.transient.budgetKey = ''
      S.transient.budgetAuto = { left: false, right: false }
      S.transient.paneFit = { left: 0, right: 0 }
      S.transient.aiFit = 0
      S.transient.paneManual = { side: '', other: '', W: 0 }
    }
    /** 计划条目清单在纸面的「规划」态里，不再占横向空间；保留函数名给旧调用方与测试。 */
    function sbBudgetWidth() {
      return 0
    }
    /** 四视图卡片外壳（.wd-ws.write / .wd-ws.body）的横向占用：画布左右留白 + 栏间距。
     *  与 01d 样式同源：常规留白 12 / 栏距 10，窄窗（data-narrow）留白 8 / 栏距 8；
     *  每开一栏多出「栏 + 分隔条」两项（多 2 个栏间距）；收起后不留竖轨、不占间距。 */
    const SHELL_PAD_X = 12
    const SHELL_PAD_NARROW_X = 8
    const SHELL_GAP_X = 10
    const SHELL_GAP_NARROW_X = 8
    function shellChromeX(W, leftOpen, rightOpen) {
      const w = Number(W) || 0
      const narrow = w > 0 && w < 940
      const pad = narrow ? SHELL_PAD_NARROW_X : SHELL_PAD_X
      const gap = narrow ? SHELL_GAP_NARROW_X : SHELL_GAP_X
      const leftItems = leftOpen ? 2 : 0
      const rightItems = rightOpen ? 2 : 0
      return 2 * pad + (leftItems + rightItems) * gap
    }
    /** 纸面列宽下限：正文行宽下限 + 纸面左右内边距 + 滚动区左右内边距。
     *  只随窗口宽度档位（data-narrow 决定的纸面内边距）变化，不随纸面状态（写作 / 规划）变化。 */
    function paperFloor(W) {
      const w = Number(W) || (typeof rootEl !== 'undefined' && rootEl ? rootEl.clientWidth : 0) || (typeof window !== 'undefined' && window.innerWidth) || 0
      return PAPER_MIN + 2 * paperPadPx(w) + scrollPadPx()
    }
    /** 手动拖动时的正文行宽底线（约 19 字/行）：只放宽中栏，不改变自动布局的 480 舒适线。 */
    const PAPER_DRAG_MIN = 300
    function paperDragFloor(W) {
      const w = Number(W) || paneViewWidth()
      return PAPER_DRAG_MIN + 2 * paperPadPx(w) + scrollPadPx()
    }
    /**
     * 求这一屏的布局：从「损失最小」的形态开始试，第一个放得下正文行宽下限的就是答案。
     * 形态顺序：原样（必要时压窄两侧栏）→ 收右栏 → 收左栏（收起后都不留竖轨、不占宽度）。
     * 返回 { left, right, fitL, fitR }；fitL / fitR 为 0 表示用偏好宽度。
     */
    function solveWidthBudget(W, wantLeft, wantRight, rightDesc) {
      const floor = paperFloor(W)
      const prefL = paneWidth('left')
      const rd = rightDesc || { pref: paneWidth('right'), fit: PANE_LIMITS.right.fit, def: PANE_LIMITS.right.def, removable: true }
      const prefR = rd.pref
      const railR = rd.removable === false ? 0 : RAIL_W
      const railL = RAIL_W
      const shapes = [{ left: wantLeft, right: wantRight }]
      if (wantRight && rd.removable !== false) shapes.push({ left: wantLeft, right: false })
      if (wantLeft) shapes.push({ left: false, right: rd.removable === false ? wantRight : false })
      for (const sh of shapes) {
        const chrome = shellChromeX(W, sh.left, sh.right)
        // 只开一侧栏：允许拖到「扣掉外壳留白后的一半」并与中栏等宽对照。
        // 只有用户明确把宽度调过默认值才走这条，默认宽度在窄窗口仍按正文行宽下限自动压窄（保持既有行为）。
        if (sh.left !== sh.right) {
          const side = sh.left ? 'left' : 'right'
          const lim = side === 'left' ? PANE_LIMITS.left : (rd.lim || PANE_LIMITS.right)
          const defW = side === 'left' ? PANE_LIMITS.left.def : (rd.def || lim.def)
          const prefW = side === 'left' ? prefL : prefR
          const compareMax = Math.max(lim.min, Math.floor((W - chrome) / 2))
          if (prefW > defW) {
            const fitW = Math.min(prefW, compareMax)
            return {
              left: sh.left, right: sh.right,
              fitL: sh.left && fitW < prefL ? fitW : 0,
              fitR: sh.right && fitW < prefR ? fitW : 0,
            }
          }
        }
        let lw = sh.left ? prefL : railL
        let rw = sh.right ? prefR : railR
        // 超出的宽度：先从右栏（或助手栏）减（下限 fit），再减大纲栏；外壳留白不能减
        let over = lw + rw + chrome + floor - W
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
    /** 素材页三栏：W≥940 时保证左右栏 + 外壳 + 中栏最小宽 360 不超过窗口；超了先压让位侧到 fit。 */
    function fitLibraryPanes(W) {
      const aiOn = assistantV2DockedRail(), rightId = aiOn ? 'ai' : 'right'
      const leftOpen = S.ui.leftOpen !== false, rightOpen = aiOn || S.ui.rightOpen !== false
      const sig = () => [S.transient.paneFit.left, S.transient.paneFit.right, S.transient.aiFit].join('|')
      const before = sig()
      if (W < 940) { S.transient.paneFit = { left: 0, right: 0 }; S.transient.aiFit = 0; return before !== sig() }
      let L = leftOpen ? panePrefWidthFor('left') : 0, R = rightOpen ? panePrefWidthFor(rightId) : 0
      let over = L + R + shellChromeX(W, leftOpen, rightOpen) + 360 - W
      if (over > 0) {
        const lS = leftOpen ? L - paneDefaultWidth('left') : -1
        const rS = rightOpen ? R - (rightId === 'ai' ? ASSISTANT_PANE_LIMITS.def : paneDefaultWidth('right')) : -1
        const first = lS > rS ? rightId : 'left'
        for (const id of [first, first === 'left' ? rightId : 'left']) {
          if (over <= 0) break
          if (!(id === 'left' ? leftOpen : rightOpen)) continue
          const cur = id === 'left' ? L : R, cut = Math.min(over, Math.max(0, cur - paneFitFloorFor(id)))
          if (id === 'left') L -= cut; else R -= cut
          over -= cut
        }
      }
      setPaneFitValue('left', leftOpen && L < panePrefWidthFor('left') ? L : 0)
      setPaneFitValue(rightId, rightOpen && R < panePrefWidthFor(rightId) ? R : 0)
      if (rightId === 'right') S.transient.aiFit = 0; else S.transient.paneFit.right = 0
      return before !== sig()
    }
    /** 纸面预算判定（素材页走 fitLibraryPanes）。返回是否改动了布局（调用方据此重绘）。 */
    function applyWidthBudget() {
      if (!rootEl || disposed || !S.data.project) { S.transient.budgetKey = ''; S.transient.aiFit = 0; return false }
      const W = rootEl.clientWidth || 0
      if (!W) return false
      if (S.ui.focusMode) return false
      const pm = S.transient.paneManual
      if (pm && pm.side) {
        if (pm.W === W) return false
        const before = [S.transient.paneFit.left, S.transient.paneFit.right, S.transient.aiFit].join('|')
        applyManualPaneLayout(pm.side, W)
        S.transient.budgetKey = paneBudgetKey(W)
        return before !== [S.transient.paneFit.left, S.transient.paneFit.right, S.transient.aiFit].join('|')
      }
      const aiOn = assistantV2DockedRail(), aiwOn = aiwRightSlotOn()
      if (S.ui.mode !== 'write' && S.ui.mode !== 'body' && !aiwOn) { S.transient.budgetKey = ''; return fitLibraryPanes(W) }
      const key = paneBudgetKey(W)
      if (key === S.transient.budgetKey) return false
      S.transient.budgetKey = key
      const wantLeft = S.transient.budgetAuto.left ? S.transient.panePrefs.left : S.ui.leftOpen
      const wantRight = aiOn || aiwOn ? true : (S.transient.budgetAuto.right ? S.transient.panePrefs.right : S.ui.rightOpen)
      const aiwUsesRight = aiwOn && !aiOn
      const aiRightDesc = aiOn ? { pref: Math.min(assistantDockLimit().max, aiWidthPref()), fit: ASSISTANT_PANE_LIMITS.fit, def: ASSISTANT_PANE_LIMITS.def, lim: assistantDockLimit(), removable: false }
        : aiwUsesRight ? { pref: paneWidth('right'), fit: PANE_LIMITS.right.fit, def: paneDefaultWidth('right'), lim: paneLimit('right'), removable: false } : null
      const solved = solveWidthBudget(W, wantLeft, wantRight, aiRightDesc)
      let changed = false
      if (solved.left !== S.ui.leftOpen) { S.ui.leftOpen = solved.left; changed = true }
      if (aiOn) { if (S.transient.aiFit !== solved.fitR) { S.transient.aiFit = solved.fitR; changed = true } }
      else { if (!aiwUsesRight && solved.right !== S.ui.rightOpen) { S.ui.rightOpen = solved.right; changed = true }; if (S.transient.aiFit !== 0) { S.transient.aiFit = 0; changed = true } }
      const fitRightSlot = aiOn ? 0 : solved.fitR
      if (S.transient.paneFit.left !== solved.fitL || S.transient.paneFit.right !== fitRightSlot) { S.transient.paneFit = { left: solved.fitL, right: fitRightSlot }; changed = true }
      S.transient.budgetAuto.left = wantLeft && !solved.left; S.transient.budgetAuto.right = (aiOn || aiwOn) ? false : (wantRight && !solved.right)
      return changed
    }
    /** 可拖拽分隔条：拖动调整某一栏宽度，双击恢复默认。side 可为 'left' | 'right' | 'ai'（助手接管右栏）。
     *  opts.edge：把边界把手骑在这根分隔条上（栏开着时把手的位置来源）。 */
    function renderPaneSplitter(side, opts = {}) {
      const defW = paneDefaultWidth(side)
      // ① 素材的左栏是素材导航，②③④ 才是目录栏：提示按当前视图取名，不再一律叫「目录栏」
      const leftIsMaterials = S.ui.mode === 'library' && S.ui.noteView !== 'board'
      const name = side === 'left' ? (leftIsMaterials ? tr('common.materialsPane') : tr('common.contentsPane')) : side === 'ai' ? tr('common.assistantPane') : tr('common.rightPane')
      const edge = opts.edge === false ? null : renderPaneEdge(side === 'ai' ? 'right' : side, { onSplit: true, dragSide: side })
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
        class: 'wd-split wd-split-' + side + (edge ? ' has-edge' : ''), role: 'separator', 'aria-orientation': 'vertical', 'aria-label': tr('common.dragResize', { pane: isEnglish() ? String(name).toLowerCase() : name }),
        title: tr('common.dragResizeUpAboutHalf', { pane: isEnglish() ? String(name).toLowerCase() : name, def: defW }),
        ...(aiProps || {}),
        onPointerdown: e => startPaneResize(e, side),
        onDblclick: () => {
          if (side === 'ai') {
            setAiWidth(ASSISTANT_PANE_LIMITS.def)
            applyAiWidthChange()
            commitAiWidth()
            return
          }
          setPaneWidth(side, defW)
          const pane = rootEl && rootEl.querySelector(paneSelector(side))
          if (pane) { pane.style.width = defW + 'px'; pane.style.flexBasis = defW + 'px' }
          commitPaneWidth(side)
          clearPaneManual()
          S.transient.paneFit = { left: 0, right: 0 }
          S.transient.aiFit = 0
          S.transient.budgetKey = ''
          if (applyWidthBudget()) { render(); return }
          syncPaneWidthDom('left')
          if (S.ui.rightOpen || assistantV2DockedRail()) syncPaneWidthDom(assistantV2DockedRail() ? 'ai' : 'right')
        },
      }, edge)
    }
    function startPaneResize(e, side) {
      if (!e || (e.button !== undefined && e.button !== 0)) return
      e.preventDefault()
      const ws = rootEl && (S.ui.mode === 'library'
        ? (rootEl.querySelector('.wd-lib-body') || rootEl.querySelector('.wd-org') || rootEl.querySelector('.wd-ws'))
        : rootEl.querySelector('.wd-ws'))
      const pane = rootEl && rootEl.querySelector(side === 'ai' ? '.wd-aw-layer.is-pane' : paneSelector(side))
      if (!ws || !pane) return
      const lim = side === 'ai' ? assistantDockLimit() : paneLimit(side)
      const rect = ws.getBoundingClientRect()
      const W = rect.width
      const max = paneDragMax(side, W)
      const startW = side === 'ai' ? aiPaneWidthPx() : paneWidthPx(side)
      const startX = Number.isFinite(e.clientX) ? e.clientX : null
      try { if (e.currentTarget && e.currentTarget.setPointerCapture && e.pointerId !== undefined) e.currentTarget.setPointerCapture(e.pointerId) } catch { /* ignore */ }
      const seam = (e.currentTarget && e.currentTarget.closest && e.currentTarget.closest('.wd-split'))
        || (rootEl && rootEl.querySelector && rootEl.querySelector('.wd-split-' + side))
      if (seam) seam.classList.add('is-resizing')
      document.body.classList.add('wd-col-resizing')
      clearPaneManual()
      const onMove = ev => {
        const raw = startX != null && Number.isFinite(ev.clientX)
          ? (side === 'left' ? startW + ev.clientX - startX : startW - (ev.clientX - startX))
          : (side === 'left' ? ev.clientX - rect.left : rect.right - ev.clientX)
        const w = Math.round(Math.max(lim.min, Math.min(max, raw)))
        if (side === 'ai') setAiWidth(w)
        else setPaneWidth(side, w)
        pane.style.width = w + 'px'
        if (side !== 'ai') pane.style.flexBasis = w + 'px'
        const sq = paneDragOtherFit(side, w, W)
        if (sq.side) { setPaneFitValue(sq.side, sq.fit); syncPaneWidthDom(sq.side) }
      }
      const onUp = () => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        window.removeEventListener('pointercancel', onUp)
        if (seam) seam.classList.remove('is-resizing')
        document.body.classList.remove('wd-col-resizing')
        if (side === 'ai') commitAiWidth()
        else commitPaneWidth(side)
        const changed = finishPaneDragLayout(side, W)
        if (changed) render()
        else {
          syncPaneWidthDom(side)
          const other = paneShiftOther(side)
          if (other.open) syncPaneWidthDom(other.side)
        }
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
      if (handle && handle.classList) handle.classList.add('is-resizing')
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
        if (handle && handle.classList) handle.classList.remove('is-resizing')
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
    /* ───────────────────────── 边界把手：左右栏开合的唯一控件 ─────────────────────────
     *
     * 位置恒定：栏开着时骑在分隔条上（`.wd-split` 的子元素），栏收起后贴在工作区边缘；专注模式复用同一枚。
     * 不做按下态高亮——栏在不在一眼可见，把手只表达「点了之后栏往哪边走」（chevron 随状态反向）。
     * 命中区 28×48（比可见胶囊大一圈，`::before` 扩边）。
     * 骑在分隔条上时：按住拖动 ≥3px 交给分隔条改宽度，位移 <3px 视为点击开合（两者靠位移阈值区分）。
     */
    /** 某一侧此刻是否展开：专注模式看覆盖侧栏有没有被调出，其余看栏的开合。 */
    function paneEdgeOpen(side) {
      if (S.ui.focusMode) return S.ui.focusPane === side
      if (side === 'left') return S.ui.leftOpen !== false; if (aiwRightSlotOn()) return true
      return S.ui.rightOpen !== false && (S.ui.mode !== 'body' || S.ui.bodyPane !== false)
    }
    /** 点击与拖拽的分界：位移超过它就算拖宽度，否则算点击开合。 */
    const PANE_EDGE_DRAG_SLOP = 3

    /**
     * 边界把手。opts:
     *  - onSplit  骑在分隔条上（可拖拽改宽度）；否则是收起后贴边的独立把手
     *  - dragSide 交给分隔条拖拽的那一侧（助手停靠时是 'ai'）
     *  - open / name / onClick 覆盖默认判定与动作（素材页窄窗抽屉用 onClick 走自己的开合）
     */
    function renderPaneEdge(side, opts = {}) {
      const isLeft = side === 'left'
      const key = isLeft ? '[' : ']'
      const aiwSlot = !isLeft && aiwRightSlotOn()
      const awDock = !isLeft && !aiwSlot && opts.assist !== false && assistantV2DockedRail()
      const name = opts.name || (awDock ? tr('shell.assistantLabel') : (isLeft ? tr('common.leftPane') : tr('shell.paneRight')))
      const open = aiwSlot || awDock ? true : (opts.open != null ? !!opts.open : paneEdgeOpen(side))
      const tip = `${open ? '收起' : '展开'}${name}（⌥⌘${key}）`
      // chevron 指向「点了之后栏往哪边走」：左把手开着朝左、收起朝右；右把手镜像
      const icon = isLeft === open ? 'left' : 'right'
      const btn = h('button', {
        class: 'wd-pane-edge is-' + side + (open ? ' is-open' : ' is-closed') + (opts.onSplit ? ' on-split' : ' on-edge') + (opts.className ? ' ' + opts.className : ''),
        type: 'button',
        title: tip,
        'aria-label': `${open ? '收起' : '展开'}${name}`,
        'aria-expanded': String(open),
        dataset: { paneEdge: side },
        onPointerdown: opts.onSplit ? e => startPaneEdgeGesture(e, opts.dragSide || side, opts.onDragStart) : null,
        onClick: e => {
          if (e && e.stopPropagation) e.stopPropagation()
          // 刚才是拖宽度（不是点击）：吃掉这次 click
          if (btn && btn.dataset && btn.dataset.edgeDragged === '1') { btn.dataset.edgeDragged = ''; return }
          if (typeof opts.onClick === 'function') opts.onClick(e)
          else if (aiwSlot) { if (typeof aiwClose === 'function') aiwClose() }
          else if (awDock) closeAssistantV2()
          else togglePane(side)
        },
        // 双击复位宽度留在分隔条本体上（把手只占分隔条中段，上下仍可拖 / 双击）
        onDblclick: e => { if (e && e.stopPropagation) e.stopPropagation() },
      }, ic(icon, 13))
      return btn
    }

    /** 骑在分隔条上的把手：按下先不动作，位移 ≥ 阈值才转交分隔条拖宽度；没超过阈值就当点击开合。 */
    function startPaneEdgeGesture(e, dragSide, onDragStart) {
      if (!e || (e.button !== undefined && e.button !== 0)) return
      // 不让分隔条自己的 pointerdown 立刻开始拖拽
      e.stopPropagation()
      const btn = e.currentTarget
      const x0 = e.clientX, y0 = e.clientY
      let moved = false
      const off = () => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        window.removeEventListener('pointercancel', onUp)
      }
      const onMove = ev => {
        if (moved) return
        if (Math.abs(ev.clientX - x0) + Math.abs(ev.clientY - y0) < PANE_EDGE_DRAG_SLOP) return
        moved = true
        off()
        if (btn && btn.dataset) btn.dataset.edgeDragged = '1'
        try {
          if (typeof onDragStart === 'function') onDragStart(e)
          else startPaneResize(e, dragSide)
        } catch { /* ignore */ }
      }
      const onUp = () => off()
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
      window.addEventListener('pointercancel', onUp)
    }
