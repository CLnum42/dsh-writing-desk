/* ───────────────────────── 滚动回弹（rubber band） ─────────────────────────
     * 桌面版 Chromium 只给「根滚动器」做橡皮筋，内部 overflow 容器滚到边界会硬停。
     * 这里用全局滚轮监听给写作台所有内部滚动区补上统一、克制的边界回弹：
     *   - 滚动容器本身与滚动条不动：只给容器加 .is-overscroll 并写 CSS 变量 --wd-overscroll-y，
     *     由样式对直接子元素施加独立 translate（不进 --wd-t 的 transform 过渡，也不覆盖子元素自身 transform）；
     *   - 跟手拉伸：显示位移 = max · tanh(raw / max)，起步接近 1:1、越拉越硬；软上限随容器高度 12%（32–72px）。
     *     触控板小格原样跟手，鼠标大格（>8px 部分按 18% 折算）一格只拉约 20px，不一格拉满；
     *   - 干净归位：停手 40ms（或检测到触控板惯性余波明显衰减）后用纯临界阻尼解析解归位（w=38，约 0.2s 回零），
     *     不继承甩尾速度、严格单调收敛，绝不冲过 0 露反向空白；位移保留两位小数，不做整数取整避免小位移阶梯感；
     *   - 惯性余波隔离：回弹期间与归位后 120ms 内，同一容器上同方向短间隔的小尾波拦下不叠加；反向滚按 1:1 像素收回拉伸，
     *     收完那一格的剩余像素（dy - 原位移）直接补进 scrollTop，既不跳变也不丢滚动量；
     *   - 弹谁：弹指针下「就近的那个写作台滚动容器」本身（内容超高的 overflow 容器，或带 .wd-scroll / data-scroll-key 的短列表），
     *     内层列表到底只弹内层、不拉外层整页；自适应高度的 pre 代码块不截滚轮，继续交给外层正文；body/html 与宿主外层容器不接；
     *   - 不接管 textarea / input / select 内滚轮、ctrl/meta 捏合缩放与系统「减少动态效果」模式。
     */
    const OVS_KNEE = 8          // 触控板小格（≤8px/次）1:1 跟手的拐点（px）
    const OVS_TAIL_RATIO = 0.18 // 超过拐点的滚轮量折算比例（鼠标一格 100px → raw 约 24.6px）
    const OVS_MIN_MAX = 32      // 软上限下限（px）
    const OVS_MAX_PX = 72       // 软上限上限（px）
    const OVS_MAX_RATIO = 0.12  // 软上限占容器高度的比例
    const OVS_HOLD = 40         // 停手判定（ms）：约两帧，既合并惯性强连发又几乎无感等待
    const OVS_W = 38            // 临界阻尼角频率（rad/s），约 0.2s 收敛、利落不拖沓
    const OVS_SETTLE_T = 0.24   // 临界阻尼解析解最长播放时间（s），到点精确归零
    const OVS_BURST_GAP = 32    // 滚轮连发最大间隔（ms）：小于它视为同一段惯性流，大于它视为新手势
    const OVS_REGRAB_MIN = 20   // 冷却期里幅度达到该值的滚轮视为用户主动再拉，立即退出冷却
    const OVS_TAIL_GRACE = 120  // 归位完成后额外保留的尾波隔离时间（ms，固定不续期）

    let ovsEl = null            // 当前被拉伸的容器
    let ovsY = 0                // 当前显示位移（px，正=下移/顶部拉伸）
    let ovsRaw = 0              // 累计 raw 过界量（tanh 前）
    let ovsTop = 0              // 开始拉伸时的 scrollTop，用来识别「外部滚动」
    let ovsStamp = 0            // 上一次吸收/吞掉滚轮的时间戳
    let ovsIdleTimer = 0        // 停手定时器（非 0 表示仍在手指/主动拉动阶段）
    let ovsFrame = 0            // 归位 rAF 句柄
    let ovsTailHost = null      // 归位结束后仍处于尾波隔离期的容器（仅它自己受隔离，不殃及其他容器）
    let ovsTailUntil = 0        // 尾波隔离截止时刻
    let ovsPeakAbs = 0          // 本段拉动峰值（识别触控板惯性快速衰减）
    let ovsPeakAt = 0           // 峰值出现时刻

    function ovsNow() {
      return typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now()
    }

    function ovsReducedMotion() {
      try {
        return !!(typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)
      } catch { return false }
    }

    function ovsIsDeskNode(el) {
      if (!el || typeof el.getAttribute !== 'function') return true
      const cls = el.getAttribute('class') || ''
      if (/(^|\s)wd-/.test(cls)) return true
      return !!(typeof el.closest === 'function' && el.closest('.wd-app'))
    }

    function ovsExplicitScroller(el) {
      if (el.hasAttribute && el.hasAttribute('data-scroll-key')) return true
      return !!(el.classList && typeof el.classList.contains === 'function' && el.classList.contains('wd-scroll'))
    }

    /* 从事件目标向上找就近的写作台纵向滚动容器：内容超高的 overflow 容器，或显式滚动列表（短内容也可回弹）。
     * 自适应高度、并未溢出的 pre / div（overflow:auto 但不滚动）跳过，把滚轮留给外层正文。 */
    function ovsScrollHost(node) {
      let el = node && node.nodeType === 1 ? node : (node && node.parentElement) || null
      while (el && el.nodeType === 1 && el !== document.body && el !== document.documentElement) {
        if (el.clientHeight > 0) {
          const oy = getComputedStyle(el).overflowY
          if (oy === 'auto' || oy === 'scroll' || oy === 'overlay') {
            const overflows = el.scrollHeight - el.clientHeight > 1
            if (overflows || ovsExplicitScroller(el)) return ovsIsDeskNode(el) ? el : null
          }
        }
        el = el.parentElement
      }
      return null
    }

    /* 单次滚轮量折算：小格照原样（1:1 跟手），大格只取超出拐点部分的 18%。 */
    function ovsPullCurve(dy) {
      const a = Math.abs(dy)
      const pull = Math.min(a, OVS_KNEE) + Math.max(0, a - OVS_KNEE) * OVS_TAIL_RATIO
      return dy < 0 ? -pull : pull
    }

    function ovsWheelDelta(e) {
      const dy = Number(e && e.deltaY) || 0
      if (!dy) return 0
      const unit = e.deltaMode === 1 ? 16 : (e.deltaMode === 2 ? 320 : 1)
      return dy * unit
    }

    function ovsMaxStretch(el) {
      const h = Number(el && el.clientHeight) || 0
      return Math.max(OVS_MIN_MAX, Math.min(OVS_MAX_PX, Math.round(h * OVS_MAX_RATIO)))
    }

    function ovsDisplay(raw, max) {
      return max * Math.tanh(raw / max)
    }
    function ovsRawOf(y, max) {
      const r = Math.max(-0.98, Math.min(0.98, y / max))
      return max * Math.atanh(r)
    }

    function ovsPaint() {
      const el = ovsEl
      if (!el || !el.isConnected) return
      if (Math.abs(ovsY) < 0.05) {
        el.classList.remove('is-overscroll')
        if (el.style.removeProperty) el.style.removeProperty('--wd-overscroll-y')
        return
      }
      el.classList.add('is-overscroll')
      if (el.style.setProperty) el.style.setProperty('--wd-overscroll-y', (Math.round(ovsY * 100) / 100) + 'px')
    }

    /* 立刻归位：只清理我们自己写的类与 CSS 变量，从不改容器的 style.transform（滚动条与容器框不动）。
     * keepTail=true 仅用于回弹动画自然播完：保留刚设置的尾波隔离窗口。 */
    function stopOverscroll(keepTail = false) {
      clearTimeout(ovsIdleTimer)
      ovsIdleTimer = 0
      if (ovsFrame) { try { cancelAnimationFrame(ovsFrame) } catch { /* ignore */ } ovsFrame = 0 }
      const el = ovsEl
      ovsY = 0
      ovsRaw = 0
      if (el) {
        try {
          el.classList.remove('is-overscroll')
          if (el.style.removeProperty) el.style.removeProperty('--wd-overscroll-y')
        } catch { /* ignore */ }
      }
      ovsEl = null
      ovsPeakAbs = 0
      ovsPeakAt = 0
      if (!keepTail) {
        ovsTailHost = null
        ovsTailUntil = 0
        ovsStamp = 0
      }
    }

    /* 纯临界阻尼解析解 y(t) = y0·(1 + w·t)·e^(-w·t)：初速度取 0，严格单调回零，永不越过 0。 */
    function springOverscroll() {
      clearTimeout(ovsIdleTimer)
      ovsIdleTimer = 0
      if (ovsFrame) { try { cancelAnimationFrame(ovsFrame) } catch { /* ignore */ } ovsFrame = 0 }
      const el = ovsEl
      if (!el || !el.isConnected || Math.abs(ovsY) < 0.1) { stopOverscroll(); return }
      const y0 = ovsY
      const w = OVS_W
      const startAt = ovsNow()
      const finish = () => {
        ovsTailHost = el
        ovsTailUntil = ovsNow() + OVS_TAIL_GRACE
        stopOverscroll(true)
      }
      const frame = () => {
        ovsFrame = 0
        if (ovsEl !== el || !el.isConnected) { stopOverscroll(); return }
        const t = Math.min(0.5, Math.max(0, (ovsNow() - startAt) / 1000))
        const y = y0 * (1 + w * t) * Math.exp(-w * t)
        if (t >= OVS_SETTLE_T || Math.abs(y) < 0.12) {
          finish()
          return
        }
        ovsY = y
        ovsPaint()
        ovsFrame = requestAnimationFrame(frame)
      }
      ovsFrame = requestAnimationFrame(frame)
    }

    /* 吸收一次滚轮（仅在外层确认边界或已有拉伸时调用）；返回 true 表示应 preventDefault。 */
    function absorbOverscroll(host, dy, now) {
      if (ovsEl !== host) {
        stopOverscroll()
        ovsEl = host
        ovsTop = host.scrollTop
      }
      const wasSpring = !!ovsFrame
      if (ovsFrame) { try { cancelAnimationFrame(ovsFrame) } catch { /* ignore */ } ovsFrame = 0 }
      clearTimeout(ovsIdleTimer)
      ovsIdleTimer = 0
      const max = ovsMaxStretch(host)

      // 反向收回：1:1 像素抵消当前显示位移，收完那一格的剩余像素直接补进 scrollTop
      if ((ovsY > 0 && dy > 0) || (ovsY < 0 && dy < 0)) {
        const next = ovsY - dy
        if (next === 0 || (next > 0) !== (ovsY > 0) || Math.abs(next) < 0.25) {
          const remainDy = dy - ovsY
          stopOverscroll()
          if (Math.abs(remainDy) > 0.01) {
            const maxScroll = Math.max(0, host.scrollHeight - host.clientHeight)
            host.scrollTop = Math.max(0, Math.min(maxScroll, host.scrollTop + remainDy))
          }
          return true
        }
        ovsY = next
        ovsRaw = ovsRawOf(next, max)
      } else {
        // 同向拉伸（或从归位动画中被接手）：raw 累计后过 tanh 软饱和，起步不跳变
        const baseRaw = wasSpring ? ovsRawOf(ovsY, max) : ovsRaw
        const nextRaw = baseRaw - ovsPullCurve(dy)
        let next = ovsDisplay(nextRaw, max)
        const canUp = host.scrollTop > 0.5
        const canDown = host.scrollTop + host.clientHeight < host.scrollHeight - 1
        // 只在「滚过头」的方向留位移：还能滚的方向一律压回 0
        if (canUp && next > 0) next = 0
        if (canDown && next < 0) next = 0
        ovsY = next
        ovsRaw = next === 0 ? 0 : nextRaw
      }
      ovsStamp = now
      if (Math.abs(ovsY) < 0.05) {
        stopOverscroll()
        return true
      }
      ovsPaint()
      ovsIdleTimer = setTimeout(springOverscroll, OVS_HOLD)
      return true
    }

    /* 滚轮入口：document 捕获阶段 + passive:false。 */
    function onOverscrollWheel(e) {
      if (!e || e.ctrlKey || e.metaKey || e.defaultPrevented) return
      if (ovsReducedMotion()) { if (ovsEl) stopOverscroll(); return }
      const dy = ovsWheelDelta(e)
      if (!dy) return
      const tgt = e.target
      if (tgt && typeof tgt.closest === 'function' && tgt.closest('textarea, input, select')) {
        if (ovsEl) stopOverscroll()
        return
      }
      const src = ovsScrollHost(tgt)
      if (!src) { if (ovsEl) stopOverscroll(); return }
      if (ovsEl && ovsEl !== src) stopOverscroll()

      const now = ovsNow()
      const canUp = src.scrollTop > 0.5
      const canDown = src.scrollTop + src.clientHeight < src.scrollHeight - 1
      const atEdge = (dy < 0 && !canUp) || (dy > 0 && !canDown)
      const hasStretch = !!ovsEl && Math.abs(ovsY) > 0.01
      const samePullAsStretch = hasStretch && ((ovsY > 0 && dy < 0) || (ovsY < 0 && dy > 0))
      const samePullAtEdge = !hasStretch && atEdge
      const gap = ovsStamp ? Math.max(0, now - ovsStamp) : 999
      const a = Math.abs(dy)
      const springRunning = !ovsIdleTimer && !!ovsFrame && ovsEl === src
      const inGrace = ovsTailHost === src && ovsTailUntil > now

      // 惯性尾波隔离：仅作用于「正在回弹的同一容器」或其归位后 120ms，不殃及别的容器
      if ((springRunning || inGrace) && (samePullAsStretch || samePullAtEdge)) {
        if (gap < OVS_BURST_GAP && a < OVS_REGRAB_MIN) {
          if (e.cancelable) e.preventDefault()
          ovsStamp = now
          return
        }
        ovsTailUntil = 0
      }

      if (!atEdge && !hasStretch) return

      // 同向拉伸（或未拉伸但在边界同向）：累计拉动，并识别触控板惯性快速衰减
      // 注意：新宿主的 absorbOverscroll 内部会 stopOverscroll 清模块态，峰值先在局部变量算好再写回
      if (samePullAsStretch || (!hasStretch && atEdge)) {
        const sameSession = !!ovsEl && now - ovsPeakAt <= 120
        const sessPeak = sameSession ? Math.max(ovsPeakAbs, a) : a
        const sessPeakAt = sameSession ? ovsPeakAt : now
        const decayedFling = sameSession && (now - sessPeakAt) >= 55 && sessPeak >= 14 && a <= sessPeak * 0.42
        absorbOverscroll(src, dy, now)
        if (ovsEl) { ovsPeakAbs = sessPeak; ovsPeakAt = sessPeakAt }
        if (decayedFling && ovsEl) springOverscroll()
        if (e.cancelable) e.preventDefault()
        return
      }

      // 反向滚：先 1:1 像素收回拉伸，收完格余量已在 absorbOverscroll 内补滚并 preventDefault
      if (hasStretch) {
        if (absorbOverscroll(src, dy, now) && e.cancelable) e.preventDefault()
        return
      }
      if (!atEdge) return
      if (absorbOverscroll(src, dy, now) && e.cancelable) e.preventDefault()
    }

    /* 位移期间容器的 scrollTop 被外部改了（拖滚动条 / 键盘 / 程序滚动）→ 立即归位，避免错位。 */
    function onOverscrollScroll(e) {
      const t = e && e.target
      if (!ovsEl || !t || t !== ovsEl) return
      if (Math.abs(t.scrollTop - ovsTop) > 1) stopOverscroll()
    }

    function mountOverscroll() {
      document.addEventListener('wheel', onOverscrollWheel, { passive: false, capture: true })
      document.addEventListener('scroll', onOverscrollScroll, true)
    }

    function unmountOverscroll() {
      document.removeEventListener('wheel', onOverscrollWheel, { capture: true })
      document.removeEventListener('scroll', onOverscrollScroll, true)
      stopOverscroll()
    }
