    /* ───────────────────────── 统一 Tooltip 层（B2） ───────────────────────── */

    /**
     * 轻量 tooltip 单例：把界面里已有的原生 title 提示升级为可样式化、可立刻显示的统一浮层。
     * - 鼠标悬停延迟 350ms 显示；键盘聚焦立即显示（键盘用户不必靠 hover 才读得到提示）。
     * - 显示期间暂时摘掉节点的 title 属性避免原生提示叠出；隐藏时原样还原。
     * - 过长的说明（> 72 字）与正文富文本区（.wd-rich-pm / contenteditable）保留原生 title。
     * - 只接管写作台自己的 DOM（.wd-root / .wd-app / 任意 .wd-* 作用域内），不碰宿主界面。
     * - 同一时刻只有一个 tooltip；挂 document.body，层级走 --wd-z-peek；触屏点按按事件来源（firesTouchEvents）跳过。
     * 状态不放进 S：tooltip 是纯瞬时视图句柄，卸载即清空，不属于业务状态。
     */
    const TOOLTIP_DELAY_MS = 350
    const TOOLTIP_MAX_LEN = 72
    const TOOLTIP_EDGE_PAD = 8
    const TOOLTIP_GAP = 8
    let tooltipEl = null
    let tooltipAnchor = null
    let tooltipTitle = ''
    let tooltipTimer = 0
    let tooltipBound = false
    let tooltipPrevAria = ''
    let tooltipHadAria = false
    let tooltipLastInput = 'pointer'

    function tooltipInScope(el) {
      if (!el || el.nodeType !== 1 || !el.closest) return false
      try {
        if (el.closest('.wd-tooltip')) return false
        if (el.closest('[contenteditable="true"], .wd-rich-pm, [data-no-tooltip]')) return false
        if (el.disabled) return false
        return !!el.closest('.wd-root, .wd-app, [class*="wd-"]')
      } catch { return false }
    }

    function tooltipTitleOf(el) {
      if (!el || !el.getAttribute) return ''
      const raw = el.getAttribute('title')
      if (typeof raw !== 'string') return ''
      const t = raw.trim()
      if (!t || t.length > TOOLTIP_MAX_LEN) return ''
      return t
    }

    function tooltipEligible(el) {
      return tooltipInScope(el) && !!tooltipTitleOf(el)
    }

    function tooltipHideNow() {
      if (tooltipEl) { try { if (typeof tooltipEl.remove === 'function') tooltipEl.remove(); else if (tooltipEl.parentNode) tooltipEl.parentNode.removeChild(tooltipEl) } catch { /* ignore */ } }
      tooltipEl = null
      if (tooltipAnchor) {
        try {
          if (tooltipTitle && tooltipAnchor.getAttribute && !tooltipAnchor.getAttribute('title')) tooltipAnchor.setAttribute('title', tooltipTitle)
          if (!tooltipHadAria) { try { tooltipAnchor.removeAttribute('aria-describedby') } catch { /* ignore */ } }
          else if (tooltipAnchor.setAttribute) tooltipAnchor.setAttribute('aria-describedby', tooltipPrevAria)
        } catch { /* ignore */ }
      }
      tooltipAnchor = null
      tooltipTitle = ''
      tooltipPrevAria = ''
      tooltipHadAria = false
    }

    function hideTooltip() {
      if (tooltipTimer) { clearTimeout(tooltipTimer); tooltipTimer = 0 }
      tooltipHideNow()
    }

    function tooltipPlace(el) {
      const tip = tooltipEl
      if (!tip || !el || !el.getBoundingClientRect) return
      try {
        const r = el.getBoundingClientRect()
        const tr = tip.getBoundingClientRect ? tip.getBoundingClientRect() : { width: 0, height: 0 }
        const vw = window.innerWidth || 0
        const vh = window.innerHeight || 0
        let placement = 'top'
        let top = r.top - tr.height - TOOLTIP_GAP
        if (top < 4) { top = r.bottom + TOOLTIP_GAP; placement = 'bottom' }
        if (vh && top + tr.height > vh - 4) top = Math.max(4, r.top - tr.height - TOOLTIP_GAP)
        let left = r.left + (r.width - tr.width) / 2
        if (vw) left = Math.max(TOOLTIP_EDGE_PAD, Math.min(left, vw - tr.width - TOOLTIP_EDGE_PAD))
        tip.style.left = Math.round(left) + 'px'
        tip.style.top = Math.round(top) + 'px'
        tip.setAttribute('data-placement', placement)
      } catch { /* ignore */ }
    }

    function showTooltipFor(el) {
      if (!el || !el.getAttribute) return
      const title = tooltipTitleOf(el)
      if (!title) return
      if (tooltipAnchor && tooltipAnchor !== el) tooltipHideNow()
      if (!document.body || !document.body.appendChild) return
      if (tooltipTimer) { clearTimeout(tooltipTimer); tooltipTimer = 0 }
      if (tooltipAnchor === el && tooltipEl) return
      tooltipAnchor = el
      tooltipTitle = title
      // 摘掉 title，避免原生提示在自定义浮层上叠出；隐藏时还原
      try { el.removeAttribute('title') } catch { /* ignore */ }
      try {
        tooltipHadAria = el.hasAttribute && el.hasAttribute('aria-describedby')
        tooltipPrevAria = tooltipHadAria ? (el.getAttribute('aria-describedby') || '') : ''
      } catch { tooltipHadAria = false; tooltipPrevAria = '' }
      const tip = document.createElement('div')
      tip.className = 'wd-tooltip'
      tip.id = 'wd-tooltip'
      tip.setAttribute('role', 'tooltip')
      tip.textContent = title
      document.body.appendChild(tip)
      tooltipEl = tip
      const next = (tooltipPrevAria ? tooltipPrevAria + ' ' : '') + 'wd-tooltip'
      try { if (el.setAttribute) el.setAttribute('aria-describedby', next) } catch { /* ignore */ }
      tooltipPlace(el)
    }

    function onTooltipPointerOver(e) {
      const t = e && e.target
      if (!t || t.nodeType !== 1) return
      // 触屏点按也会补发 mouseover：按事件来源（不是 matchMedia，内嵌 WebView 的 hover 媒体查询并不可靠）跳过
      if (e.sourceCapabilities && e.sourceCapabilities.firesTouchEvents) return
      if (tooltipAnchor && (t === tooltipAnchor || (tooltipAnchor.contains && tooltipAnchor.contains(t)))) return
      const el = t.closest ? t.closest('[title]') : null
      if (!el || !tooltipEligible(el)) { hideTooltip(); return }
      if (tooltipTimer) { clearTimeout(tooltipTimer); tooltipTimer = 0 }
      // 已显示在同一个锚点时不重新计时
      if (tooltipAnchor === el && tooltipEl) return
      if (tooltipAnchor) tooltipHideNow()
      if (tooltipLastInput !== 'keyboard') {
        // 鼠标刚离开键盘路径时重置，避免键盘提示残留
      }
      tooltipTimer = setTimeout(() => { tooltipTimer = 0; if (tooltipEligible(el)) showTooltipFor(el) }, TOOLTIP_DELAY_MS)
    }

    function onTooltipPointerOut(e) {
      const t = e && e.target
      if (!t || t.nodeType !== 1) return
      const to = e.relatedTarget
      if (tooltipAnchor && to && (to === tooltipAnchor || (tooltipAnchor.contains && tooltipAnchor.contains(to)))) return
      if (tooltipAnchor && (t === tooltipAnchor || (tooltipAnchor.contains && tooltipAnchor.contains(t)))) { hideTooltip(); return }
      if (tooltipTimer) { clearTimeout(tooltipTimer); tooltipTimer = 0 }
    }

    function onTooltipFocusIn(e) {
      const t = e && e.target
      if (!t || t.nodeType !== 1) return
      if (tooltipLastInput !== 'keyboard') return
      const el = tooltipEligible(t) ? t : (t.closest ? t.closest('[title]') : null)
      if (!el || !tooltipEligible(el)) return
      showTooltipFor(el)
    }

    function onTooltipFocusOut() {
      hideTooltip()
    }

    function onTooltipKeyDown(e) {
      tooltipLastInput = 'keyboard'
      if (e && e.key === 'Escape') hideTooltip()
    }

    function onTooltipPointerDown() {
      tooltipLastInput = 'pointer'
      hideTooltip()
    }

    function onTooltipScroll() {
      hideTooltip()
    }

    function bindTooltip() {
      if (tooltipBound) return
      tooltipBound = true
      try {
        document.addEventListener('mouseover', onTooltipPointerOver, true)
        document.addEventListener('mouseout', onTooltipPointerOut, true)
        document.addEventListener('focusin', onTooltipFocusIn, true)
        document.addEventListener('focusout', onTooltipFocusOut, true)
        document.addEventListener('keydown', onTooltipKeyDown, true)
        document.addEventListener('mousedown', onTooltipPointerDown, true)
        document.addEventListener('scroll', onTooltipScroll, true)
      } catch { tooltipBound = true }
    }

    function unbindTooltip() {
      hideTooltip()
      if (!tooltipBound) return
      tooltipBound = false
      try {
        document.removeEventListener('mouseover', onTooltipPointerOver, true)
        document.removeEventListener('mouseout', onTooltipPointerOut, true)
        document.removeEventListener('focusin', onTooltipFocusIn, true)
        document.removeEventListener('focusout', onTooltipFocusOut, true)
        document.removeEventListener('keydown', onTooltipKeyDown, true)
        document.removeEventListener('mousedown', onTooltipPointerDown, true)
        document.removeEventListener('scroll', onTooltipScroll, true)
      } catch { /* ignore */ }
    }
