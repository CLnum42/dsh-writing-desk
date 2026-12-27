/* ───────────────────────── 滚动回弹（rubber band） ─────────────────────────
     * 桌面版 Chromium 只给「根滚动器」做橡皮筋，内部 overflow 容器滚到边界会硬停。
     * 这里用全局滚轮监听给写作台所有内部滚动区补上统一、克制的边界回弹：
     *   - 滚动容器本身与滚动条不动：只给容器加 .is-overscroll 并写 CSS 变量 --wd-overscroll-y，
     *     由样式对直接子元素施加独立 translate（不进 --wd-t 的 transform 过渡，也不覆盖子元素自身 transform）；
     *   - 跟手拉伸：显示位移 = max · tanh(raw / max)，起步接近 1:1、越拉越硬；软上限随容器高度 12%（32–72px）。
     *     触控板小格原样跟手，鼠标大格（>8px 部分按 18% 折算）一格只拉约 20px，不一格拉满；
     *   - 干净归位：停手 26ms 即弹（慢节奏滚轮流按实际间隔自适应放宽，最高 64ms，避免连发中每一格间隔都起弹再被下一格拉回）；触控板一抬手（连续 ≥3 格滚轮幅度不回升且已低于本段峰值 94%，或单格降到峰值 42% 以下）立刻起弹，不等整条惯性尾巴跑完、不把拉伸停在最大处干等
     *     y(t)=(y0+v0·t·0.31)·e^(-15.38·t)，初速度沿用松手前速度、瞬间起速、指数收敛、<1px 收尾，
     *     不越过 0 露反向空白；位移保留两位小数，不做整数取整避免小位移阶梯感；
     *   - 惯性余波隔离：回弹期间与归位后 120ms 内，同一容器上同方向、间隔 ≤90ms 的尾波（幅度在衰减，或单格 <20px，含仍 ≥20px 的衰减大格）一律吞掉、不打断回弹；等幅重复的鼠标滚轮格不算尾波，照常逐格拉伸；反向滚按 1:1 像素收回拉伸，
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
    const OVS_HOLD = 26         // 停手判定（ms）：约 1.5 帧，合并 60Hz 触控板连发又不添等待感
    const OVS_HOLD_MAX = 64     // 慢节奏滚轮流（约 30Hz 触控板，间隔 30–40ms）的停手判定上限：须大于连发间隔，否则每两格之间都先起弹再被下一格拉回
    // 归位曲线对齐 Chrome / Ego Lite（Chromium ElasticOverscrollControllerExponential，源自 Apple 橡皮筋）：
    //   y(t) = (y0 + v0·t·amp)·e^(-(stiffness/period)·t)，衰减系数 20/1.3 = 15.38/s（比 Chrome 原始 12.5/s 略快约 20%）
    const OVS_STIFFNESS = 20    // 橡皮筋刚度
    const OVS_PERIOD = 1.3      // 橡皮筋周期（s）
    const OVS_AMP = 0.31        // 松手初速度叠加系数（向外甩得越快，余势多探一点再回收）
    const OVS_VEL_ZERO = 100    // 距上次滚轮 ≥100ms 时初速度视为 0（Chromium kScrollVelocityZeroingTimeout）
    const OVS_END_PX = 1        // 位移 <1px 直接归零收尾（Chromium 同款阈值）
    const OVS_MAX_T = 1.2       // 动画安全上限（s）
    const OVS_BURST_GAP = 90    // 滚轮连发最大间隔（ms）：小于它视为同一段惯性流，大于它视为新手势（覆盖 30Hz 触控板连发与偶发掉帧的 30–50ms 间隔）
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
    let ovsVel = 0              // 最近一格显示位移速度（px/s，正=继续向外拉伸）
    let ovsLastAbs = 0          // 同容器上一格滚轮量绝对值（px）：判定尾波是否在衰减，衰减中的大格也不打断回弹
    let ovsEvVel = 0            // 上一格滚轮速度（px/s，滚轮像素量 / 间隔）：识别“抬手后惯性开始衰减”
    let ovsEvPeakVel = 0        // 本段手势滚轮峰值速度（px/s）
    let ovsEvStreak = 0         // 连续几格滚轮速度不回升
    let ovsTailCap = 0          // 尾波隔离硬上限时刻（防止持续小格流无限顺延）
    let ovsAuto = false         // 当前回弹是否由停手定时器起弹（用来区分“停手误起弹后又来同节奏拖动”与真正的惯性尾巴）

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
      ovsVel = 0
      ovsAuto = false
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
        ovsTailCap = 0
        ovsStamp = 0
        ovsLastAbs = 0
        ovsEvVel = 0
        ovsEvPeakVel = 0
        ovsEvStreak = 0
      }
    }

    /* Chrome / Ego Lite 同款指数回弹（Chromium ElasticOverscrollControllerExponential，源自 Apple 橡皮筋）：
     *   y(t) = (y0 + v0·t·0.31)·e^(-15.38·t)，初速度 v0 沿用松手前最后一格显示速度（≥100ms 无滚动则归 0）。
     * 一松手就是最大速度、随后指数收敛，没有临界阻尼 v0=0 那种「先顿一下再起身」的 S 形起步；
     * 向外甩得快时按 Chrome 口径允许先多探一点再回收；全程不越过 0；|y|<1px 直接收尾归零。
     * auto=true 表示由停手定时器起弹（非抬手衰减判定），供后续滤掉「同节奏还在拖」的误起弹。 */
    function springOverscroll(auto = false) {
      clearTimeout(ovsIdleTimer)
      ovsIdleTimer = 0
      if (ovsFrame) { try { cancelAnimationFrame(ovsFrame) } catch { /* ignore */ } ovsFrame = 0 }
      ovsAuto = !!auto
      const el = ovsEl
      if (!el || !el.isConnected || Math.abs(ovsY) < OVS_END_PX) { stopOverscroll(); return }
      const y0 = ovsY
      const v0 = (ovsNow() - ovsStamp <= OVS_VEL_ZERO) ? ovsVel : 0
      const k = OVS_STIFFNESS / OVS_PERIOD
      const startAt = ovsNow()
      const finish = () => {
        ovsTailHost = el
        ovsTailUntil = ovsNow() + OVS_TAIL_GRACE
        ovsTailCap = ovsNow() + 1500
        stopOverscroll(true)
      }
      const frame = () => {
        ovsFrame = 0
        if (ovsEl !== el || !el.isConnected) { stopOverscroll(); return }
        const t = Math.min(OVS_MAX_T, Math.max(0, (ovsNow() - startAt) / 1000))
        const y = (y0 + v0 * t * OVS_AMP) * Math.exp(-k * t)
        if (t >= OVS_MAX_T || Math.abs(y) < OVS_END_PX || y * y0 <= 0) {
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
      const prevY = ovsY
      const prevStamp = ovsStamp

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
      const dt = prevStamp ? now - prevStamp : 0
      ovsVel = (dt > 0 && dt < OVS_VEL_ZERO) ? (ovsY - prevY) / (dt / 1000) : 0
      ovsStamp = now
      if (Math.abs(ovsY) < 0.05) {
        stopOverscroll()
        return true
      }
      ovsPaint()
      // 停手判定按本段实际连发间隔自适应：快节奏（≤20ms）仍是 26ms 即弹；慢节奏（30–40ms 的触控板/掉帧）放宽到间隔的 1.6 倍（上限 64ms），
      // 避免事件还没停、定时器就在两格中间起弹，下一格到了又把刚弹回的位移拉出去（表现为“回弹两次”）。
      const holdGap = prevStamp ? now - prevStamp : 0
      const holdMs = holdGap > 20 && holdGap < OVS_BURST_GAP ? Math.min(OVS_HOLD_MAX, Math.round(holdGap * 1.6)) : OVS_HOLD
      ovsIdleTimer = setTimeout(() => { ovsIdleTimer = 0; springOverscroll(true) }, holdMs)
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
      const evVel = gap > 0 && gap < OVS_VEL_ZERO ? a / (gap / 1000) : 0 // 本格滚轮速度（px/s）
      const springRunning = !ovsIdleTimer && !!ovsFrame && ovsEl === src
      const inGrace = ovsTailHost === src && ovsTailUntil > now

      // 惯性尾波隔离：仅作用于「正在回弹的同一容器」或其归位后 120ms，不殃及别的容器。
      // 判定「尾波」= 间隔 ≤90ms 且（幅度在衰减：比上一格小 ≥0.5%，或速度降到 94% 以下；或单格 <20px）。
      // 触控板惯性初期仍有 20–40px 的大格，但它们在单调衰减，必须继续吞掉；否则会打断回弹、把刚弹回的位移又拉出去，等于把回弹时间叠长。
      // 等幅重复的鼠标滚轮格不算衰减尾波 → 照常逐格接手拉伸，不会被误吞。
      if ((springRunning || inGrace) && (samePullAsStretch || samePullAtEdge)) {
        // 抬手衰减判定起弹时（非定时器起弹）惯性已经确认开始衰减：此时幅度持平或略升一丁点也算尾巴
        const decaySpring = springRunning && !ovsAuto && ovsEvStreak >= 3
        const decaying = (ovsLastAbs > 0 && a <= ovsLastAbs * (decaySpring ? 1.03 : 0.995) + 0.01) || (evVel > 0 && ovsEvVel > 0 && evVel <= ovsEvVel * 0.94)
        // 停手定时器刚起弹、下一格紧接着到达且幅度没有衰减：是慢节奏拖动中的正常连发（不是惯性尾巴），恢复跟手、不吞
        const stillDragging = springRunning && ovsAuto && samePullAsStretch && !decaying
        if (gap < OVS_BURST_GAP && (decaying || (a < OVS_REGRAB_MIN && !stillDragging))) {
          if (e.cancelable) e.preventDefault()
          ovsStamp = now
          ovsLastAbs = a
          ovsEvVel = evVel
          // 归位后的惯性尾巴还在持续送格时顺延隔离窗口（有 1.5s 硬上限），避免尾巴中段被当成新拉伸再弹一次
          if (ovsTailHost === src && ovsTailUntil > now) ovsTailUntil = Math.min(ovsTailCap || Infinity, now + OVS_TAIL_GRACE)
          return
        }
        ovsTailUntil = 0
      }

      if (!atEdge && !hasStretch) return

      // 同向拉伸（或未拉伸但在边界同向）：累计拉动，并识别触控板惯性快速衰减
      // 注意：新宿主的 absorbOverscroll 内部会 stopOverscroll 清模块态，峰值先在局部变量算好再写回
      if (samePullAsStretch || (!hasStretch && atEdge)) {
        const cont = !!ovsEl && gap < OVS_BURST_GAP && ovsEvVel > 0 && evVel > 0
        const sessPeak = cont ? Math.max(ovsPeakAbs, a) : a
        const sessPeakAt = cont ? ovsPeakAt : now
        const velPeak = cont ? Math.max(ovsEvPeakVel, evVel) : evVel
        // 连发节奏里幅度和速度同时明显回升才算“还在加速”；否则记一格不回升（以幅度为主，避免事件间隔抖动把衰减判定一直打断）
        const rising = cont && a > ovsLastAbs * 1.02 + 0.01 && evVel > ovsEvVel * 1.05
        const streak = cont ? (rising ? 0 : ovsEvStreak + 1) : 0
        const decayedFling = cont && (now - sessPeakAt) >= 40 && sessPeak >= 14 && a <= sessPeak * 0.42
        // 抬手判定：连续 ≥3 格不回升且幅度或速度已比峰值低 6% 以上，说明惯性已开始衰减 → 立即起弹（不等尾巴跑完）
        const velocityDecay = cont && sessPeak >= 14 && streak >= 3 && (a <= sessPeak * 0.94 || evVel <= velPeak * 0.94)
        absorbOverscroll(src, dy, now)
        if (ovsEl === src) {
          ovsPeakAbs = sessPeak; ovsPeakAt = sessPeakAt; ovsLastAbs = a
          ovsEvPeakVel = velPeak; ovsEvStreak = streak; ovsEvVel = evVel
        }
        if ((decayedFling || velocityDecay) && ovsEl) springOverscroll()
        if (e.cancelable) e.preventDefault()
        return
      }

      // 反向滚：先 1:1 像素收回拉伸，收完格余量已在 absorbOverscroll 内补滚并 preventDefault
      if (hasStretch) {
        if (absorbOverscroll(src, dy, now) && e.cancelable) e.preventDefault()
        if (ovsEl === src) ovsLastAbs = a
        return
      }
      if (!atEdge) return
      if (absorbOverscroll(src, dy, now) && e.cancelable) e.preventDefault()
      if (ovsEl === src) ovsLastAbs = a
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
