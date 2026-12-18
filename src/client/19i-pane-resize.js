    /* ───────────────────────── 面板宽度：拖拽分隔条 + 纸面预算 ───────────────────────── */

    /**
     * 写作模式的面板宽度与「纸面」预算。
     *
     *  - 大纲栏、材料栏宽度可拖拽（范围见 PANE_LIMITS），双击分隔条恢复默认，宽度写进 panePrefs。
     *  - 纸面（正文）是唯一弹性列，有硬性最小宽度 PAPER_MIN。任何面板组合把纸面挤到 PAPER_MIN 以下时，
     *    按顺序自动让位：先材料栏，再大纲栏。
     *  - 自动让位只改运行时状态（S.ui.leftOpen / rightOpen），不写 panePrefs、不写 localStorage，
     *    所以不会覆盖宽屏下的偏好。只有「几何条件」变化（窗口宽度、面板宽度、段落板开合、专注模式）才重新判定；
     *    手动开关某一栏本身不触发重新判定，因此同一宽度下用户仍然可以手动开合。
     */
    const PANE_LIMITS = {
      left: { min: 220, max: 340, def: 260 },
      right: { min: 260, max: 480, def: 320 },
    }
    /** 纸面最小宽度（px）：15px 正文下约 32 字/行。 */
    const PAPER_MIN = 480
    /** 编辑区左右内边距（.wd-editor 的 padding-left + padding-right）。 */
    const CENTER_PAD = 28
    /** 段落板占用的横向空间由 sbPaneTotal() 给出：卡片列 268px（256 + 间距 12）、段落轨 144px（132 + 间距 12）。 */
    /** 窗口窄于这个宽度时，段落板由 CSS 降级为段落条（data-narrow），不计入预算。 */
    const SB_NARROW_AT = 1120

    let budgetKey = ''
    let budgetAuto = { left: false, right: false }

    function clampPaneWidth(side, w) {
      const lim = PANE_LIMITS[side]
      const n = Math.round(Number(w) || lim.def)
      return Math.max(lim.min, Math.min(lim.max, n))
    }

    function paneWidth(side) {
      return side === 'left' ? S.ui.outlineWidth : S.ui.rightWidth
    }

    function setPaneWidth(side, w) {
      if (side === 'left') S.ui.outlineWidth = w
      else S.ui.rightWidth = w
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
    }

    /**
     * 纸面预算判定。返回是否改动了面板开关（调用方据此重绘）。
     */
    function applyWidthBudget() {
      if (!rootEl || disposed || !S.data.project || S.ui.mode !== 'write') { budgetKey = ''; return false }
      const W = rootEl.clientWidth || 0
      if (!W) return false
      const key = [W, S.ui.outlineWidth, S.ui.rightWidth, sbPaneTotal(), S.ui.focusMode ? 1 : 0].join('|')
      if (key === budgetKey) return false
      budgetKey = key
      if (S.ui.focusMode) return false
      const need = PAPER_MIN + CENTER_PAD + (W < SB_NARROW_AT ? 0 : sbPaneTotal())
      const center = (l, r) => W - (l ? S.ui.outlineWidth : 0) - (r ? S.ui.rightWidth : 0)
      let left = S.ui.leftOpen
      let right = S.ui.rightOpen
      // 先恢复：之前因预算自动收起的栏，现在放得下了就按用户偏好恢复
      if (budgetAuto.left || budgetAuto.right) {
        const wantLeft = budgetAuto.left ? panePrefs.left : left
        const wantRight = budgetAuto.right ? panePrefs.right : right
        if (center(wantLeft, wantRight) >= need) {
          left = wantLeft
          right = wantRight
          budgetAuto = { left: false, right: false }
        }
      }
      // 再让位：纸面不够宽时先收材料栏，再收大纲栏
      if (center(left, right) < need && right) { right = false; budgetAuto.right = true }
      if (center(left, right) < need && left) { left = false; budgetAuto.left = true }
      if (left === S.ui.leftOpen && right === S.ui.rightOpen) return false
      S.ui.leftOpen = left
      S.ui.rightOpen = right
      return true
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
      const other = side === 'left' ? (S.ui.rightOpen ? S.ui.rightWidth : 0) : (S.ui.leftOpen ? S.ui.outlineWidth : 0)
      const sb = (rootEl.clientWidth || 0) < SB_NARROW_AT ? 0 : sbPaneTotal()
      // 拖动中不让纸面被挤到最小宽度以下：上限同时受「面板上限」与「纸面预算」约束
      const maxByBudget = Math.round(rect.width - other - sb - PAPER_MIN - CENTER_PAD)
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
        if (applyWidthBudget()) render()
      }
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
      window.addEventListener('pointercancel', onUp)
    }
