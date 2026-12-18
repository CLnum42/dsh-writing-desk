/* ───────────────────────── 面板宽度：拖拽分隔条 + 纸面预算 ───────────────────────── */

    /**
     * 写作模式的面板宽度与「纸面」预算。
     *
     *  - 大纲栏、材料栏宽度可拖拽（范围见 PANE_LIMITS），双击分隔条恢复默认，宽度写进 panePrefs。
     *  - 纸面（正文）是唯一弹性列：有正文的章节不低于 PAPER_MIN；还没写正文的规划态以段落板为主，
     *    纸面下限降到 PAPER_PLAN_MIN（这时段落板才是主工作区）。
     *  - 空间不够时按「损失最小」的顺序自动让位：
     *      ① 临时压窄两侧栏（先材料栏再大纲栏，只压到自动下限 fit，不写偏好）
     *      ② 段落板降级为正文上方的段落条（卡片仍可点开编辑，信息不丢）
     *      ③ 收材料栏
     *      ④ 收大纲栏
     *    同一档里能把两侧栏放回偏好宽度的，就先放回去（例如段落板降级成段落条之后）。
     *  - 自动让位只改运行时状态（S.ui.leftOpen / rightOpen、paneFit、sbBarFit），不写 panePrefs、不写 localStorage，
     *    所以不会覆盖宽屏下的偏好。只有「几何条件」变化（窗口宽度、面板宽度、段落板开合与形态、专注模式、选中章节）
     *    才重新判定；手动开关某一栏本身不触发重新判定，因此同一宽度下用户仍然可以手动开合。
     */
    const PANE_LIMITS = {
      left: { min: 220, max: 340, def: 260, fit: 200 },
      right: { min: 260, max: 480, def: 320, fit: 230 },
    }
    /** 纸面最小宽度（px）：15px 正文下约 32 字/行。 */
    const PAPER_MIN = 480
    /** 规划态（本章还没有正文、段落板是卡片形态）的纸面下限：占位提示 + 题目还能看全就行。 */
    const PAPER_PLAN_MIN = 320
    /** 编辑区左右内边距（.wd-editor 的 padding-left + padding-right）。 */
    const CENTER_PAD = 28

    /** 自动压窄后的实际宽度（0 = 用偏好宽度）。只活在这一屏，不写偏好。 */
    let paneFit = { left: 0, right: 0 }
    /** 段落板是否因宽度不足降级成了正文上方的段落条（只活在这一屏）。 */
    let sbBarFit = false

    let budgetKey = ''
    let budgetAuto = { left: false, right: false }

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
      return paneFit[side] > 0 ? Math.min(pref, paneFit[side]) : pref
    }

    function setPaneWidth(side, w) {
      if (side === 'left') S.ui.outlineWidth = w
      else S.ui.rightWidth = w
      // 手动拖过这一栏：这次拖动的结果优先，不再被自动压窄值压回去
      paneFit[side] = 0
    }

    function paneSelector(side) {
      if (side === 'left') return '.wd-outline'
      return S.ui.dockNote ? '.wd-peek-dock' : '.wd-materials'
    }

    function commitPaneWidth(side) {
      if (side === 'left') panePrefs.outlineWidth = S.ui.outlineWidth
      else panePrefs.rightWidth = S.ui.rightWidth
      saveUiPrefs()
    }

    /** 用户手动开关了某一栏：之后的「自动恢复」不再覆盖这个手动决定。 */
    function notePaneToggled(side) {
      budgetAuto[side] = false
    }

    /** 换了项目 / 重新读了偏好：下一次按当前几何重新判定。 */
    function resetPaneBudget() {
      budgetKey = ''
      budgetAuto = { left: false, right: false }
      paneFit = { left: 0, right: 0 }
      sbBarFit = false
    }

    /** 段落板这一屏占用的横向空间：0 = 不占宽（收起，或已降级为段落条）。 */
    function sbBudgetWidth() {
      if (!S.transient.sbPaneOpen || sbBarFit) return 0
      return sbPaneTotal()
    }

    /** 纸面下限：写正文时 480；还没写正文的规划态（卡片形态）降到 320，让段落板占主位。 */
    function paperFloor() {
      if (!S.transient.sbPaneOpen) return PAPER_MIN
      const hit = findChapter(S.data.outline, S.ui.selectedChapterId)
      const ch = hit && hit.node
      return ch && sbFormOf(ch) === 'cards' ? PAPER_PLAN_MIN : PAPER_MIN
    }

    /**
     * 求这一屏的布局：从「损失最小」的形态开始试，第一个放得下纸面的就是答案。
     * 形态顺序：原样（必要时压窄两侧栏）→ 段落板降级段落条 → 收材料栏 → 收大纲栏。
     * 返回 { left, right, fitL, fitR, sbBar }；fitL / fitR 为 0 表示用偏好宽度。
     */
    function solveWidthBudget(W, wantLeft, wantRight) {
      const floor = paperFloor()
      const sbRaw = S.transient.sbPaneOpen ? sbPaneTotal() : 0
      const prefL = paneWidth('left')
      const prefR = paneWidth('right')

      const shapes = [{ left: wantLeft, right: wantRight, sbBar: false, sbw: sbRaw }]
      if (sbRaw > 0) shapes.push({ left: wantLeft, right: wantRight, sbBar: true, sbw: 0 })
      if (wantRight) shapes.push({ left: wantLeft, right: false, sbBar: sbRaw > 0, sbw: sbRaw > 0 ? 0 : sbRaw })
      if (wantLeft) shapes.push({ left: false, right: false, sbBar: sbRaw > 0, sbw: sbRaw > 0 ? 0 : sbRaw })

      for (const sh of shapes) {
        let lw = sh.left ? prefL : 0
        let rw = sh.right ? prefR : 0
        // 超出的宽度：先从材料栏减（下限 fit），再减大纲栏
        let over = lw + rw + sh.sbw + CENTER_PAD + floor - W
        if (over <= 0) return { left: sh.left, right: sh.right, fitL: 0, fitR: 0, sbBar: sh.sbBar }
        if (sh.right) { const cut = Math.min(over, rw - PANE_LIMITS.right.fit); rw -= cut; over -= cut }
        if (over > 0 && sh.left) { const cut = Math.min(over, lw - PANE_LIMITS.left.fit); lw -= cut; over -= cut }
        if (over <= 0) {
          return {
            left: sh.left, right: sh.right, sbBar: sh.sbBar,
            fitL: sh.left && lw < prefL ? lw : 0,
            fitR: sh.right && rw < prefR ? rw : 0,
          }
        }
      }
      // 实在放不下（极窄窗口）：两侧栏都收，段落板能降级就降级
      return { left: false, right: false, fitL: 0, fitR: 0, sbBar: sbRaw > 0 }
    }

    /**
     * 纸面预算判定。返回是否改动了布局（调用方据此重绘）。
     */
    function applyWidthBudget() {
      if (!rootEl || disposed || !S.data.project || S.ui.mode !== 'write') { budgetKey = ''; return false }
      const W = rootEl.clientWidth || 0
      if (!W) return false
      const hit = findChapter(S.data.outline, S.ui.selectedChapterId)
      const sbForm = S.transient.sbPaneOpen && hit && hit.node ? sbFormOf(hit.node) : ''
      const key = [W, S.ui.outlineWidth, S.ui.rightWidth, S.transient.sbPaneOpen ? 1 : 0, sbForm, S.ui.focusMode ? 1 : 0, S.ui.selectedChapterId || ''].join('|')
      if (key === budgetKey) return false
      budgetKey = key
      if (S.ui.focusMode) return false

      // 之前因预算自动收起的栏：这次按「用户偏好」去求解（放得下就自动恢复）
      const wantLeft = budgetAuto.left ? panePrefs.left : S.ui.leftOpen
      const wantRight = budgetAuto.right ? panePrefs.right : S.ui.rightOpen
      const solved = solveWidthBudget(W, wantLeft, wantRight)

      let changed = false
      if (solved.left !== S.ui.leftOpen) { S.ui.leftOpen = solved.left; changed = true }
      if (solved.right !== S.ui.rightOpen) { S.ui.rightOpen = solved.right; changed = true }
      if (paneFit.left !== solved.fitL || paneFit.right !== solved.fitR) { paneFit = { left: solved.fitL, right: solved.fitR }; changed = true }
      if (sbBarFit !== solved.sbBar) { sbBarFit = solved.sbBar; changed = true }
      if (rootEl) {
        if (sbBarFit) rootEl.setAttribute('data-sb-bar', '1')
        else rootEl.removeAttribute('data-sb-bar')
      }
      budgetAuto.left = wantLeft && !solved.left
      budgetAuto.right = wantRight && !solved.right
      return changed
    }

    /** 可拖拽分隔条：拖动调整某一栏宽度，双击恢复默认。 */
    function renderPaneSplitter(side) {
      const lim = PANE_LIMITS[side]
      const name = side === 'left' ? '大纲栏' : '右栏'
      return h('div', {
        class: 'wd-split', role: 'separator', 'aria-orientation': 'vertical', 'aria-label': `拖动调整${name}宽度`,
        title: `拖动调整${name}宽度（${lim.min}–${lim.max}px）；双击恢复默认 ${lim.def}px`,
        onPointerdown: e => startPaneResize(e, side),
        onDblclick: () => {
          setPaneWidth(side, lim.def)
          const pane = rootEl && rootEl.querySelector(paneSelector(side))
          if (pane) pane.style.width = lim.def + 'px'
          commitPaneWidth(side)
          if (applyWidthBudget()) render()
        },
      })
    }

    function startPaneResize(e, side) {
      if (!e || (e.button !== undefined && e.button !== 0)) return
      e.preventDefault()
      const ws = rootEl && rootEl.querySelector('.wd-ws')
      const pane = rootEl && rootEl.querySelector(paneSelector(side))
      if (!ws || !pane) return
      const lim = PANE_LIMITS[side]
      const rect = ws.getBoundingClientRect()
      const other = side === 'left' ? (S.ui.rightOpen ? paneWidthPx('right') : 0) : (S.ui.leftOpen ? paneWidthPx('left') : 0)
      const sb = sbBudgetWidth()
      // 拖动中不让纸面被挤到最小宽度以下：上限同时受「面板上限」与「纸面预算」约束
      const maxByBudget = Math.round(rect.width - other - sb - paperFloor() - CENTER_PAD)
      const max = Math.max(lim.min, Math.min(lim.max, maxByBudget))
      try { if (e.currentTarget && e.currentTarget.setPointerCapture && e.pointerId !== undefined) e.currentTarget.setPointerCapture(e.pointerId) } catch { /* ignore */ }
      document.body.classList.add('wd-col-resizing')
      const onMove = ev => {
        const raw = side === 'left' ? ev.clientX - rect.left : rect.right - ev.clientX
        const w = Math.round(Math.max(lim.min, Math.min(max, raw)))
        setPaneWidth(side, w)
        pane.style.width = w + 'px'
      }
      const onUp = () => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        window.removeEventListener('pointercancel', onUp)
        document.body.classList.remove('wd-col-resizing')
        commitPaneWidth(side)
        budgetKey = ''
        if (applyWidthBudget()) render()
      }
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
      window.addEventListener('pointercancel', onUp)
    }