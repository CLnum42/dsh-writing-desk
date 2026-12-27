/* ───────────────────────── 滚动回弹（rubber band） ─────────────────────────
     * 桌面版 Chromium 只给「根滚动器」做橡皮筋，内部 overflow 容器滚到边界会硬停。
     * 这里用全局滚轮监听给写作台所有内部滚动区补上统一、克制的边界回弹：
     *   - 滚动容器本身与滚动条不动：只给容器加 .is-overscroll，并直接给它的直接子元素写内联独立 translate
     *     （不进 --wd-t 的 transform 过渡、不覆盖子元素自身 transform；不走会向下继承的 CSS 变量——变量每帧会让
     *     整棵子树重算样式，85 条批注这类重列表会被拖到约 30Hz，跟其他视图手感不一致）；
     *   - 拉伸与 Ego Lite / Chromium 原生橡皮筋一致（ElasticOverscrollControllerExponential + kRubberbandStiffness=20）：
     *     累计过界量 stretch_force 按固定硬度线性折算，显示位移 = 过界量 / 20 取整像素（拉到 100px 只位移 5px）；
     *     没有触控板/鼠标分档，单格过界 ≥10px 才开始拉伸（不足 10px 先存 pending，攒够再起步）；正常拉动按 ÷20 线性折算，接近按容器高度收紧的视觉上限（约 10%、封顶 30px、极矮至少 8px）时 tanh 平滑收敛，回弹初速度余势也按剩余空间限幅；
     *   - 干净归位：停手 60ms 即弹（慢节奏滚轮流/掉帧按实际间隔自适应放宽，最高 85ms，避免连发中每一格间隔都起弹再被下一格拉回）；触控板一抬手（滚轮幅度指数平滑值比本段峰值回落 ≥10%，或单格降到峰值 42% 以下）立刻起弹，不等整条惯性尾巴跑完、不把拉伸停在最大处干等
     *     y(t)=(y0+v0·t·0.31)·e^(-12.5·t)，v0 是松手前原始过界速度（px/s，与 Chromium 同口径，不是位移速度），瞬间起速、指数收敛、每帧取整、<1px 收尾，
     *     不越过 0 露反向空白；回弹快慢用 Chromium / Ego Lite 默认 period 1.6；
     *   - 一次手势只弹一次：正在回弹或归位后 120ms 内，同一容器上同方向的后续滚轮一律吞掉，不因幅度抖动/回升重新拉开（真实触控板的惯性格幅度有噪声，靠「每格必须衰减」判断会在中途误判成新手势 → 弹两次）；
     *     三种例外放行：间隔 ≥90ms（真正停手后的新手势）；孤立的一格后 ≥55ms 再来幅度相当的一格（鼠标滚轮逐格等幅连滚）；尾波隔离期内连续两格幅度都明显高于尾波平滑基线（≥1.35 倍且 ≥10px）的快速再次起手（先缓冲、确认后连同前两格过界量一起兑现，单格噪声尖峰仍吞掉，避免第二次/第三次快速起手整段不回弹）；反向滚按 1:1 像素收回拉伸，
     *     收完那一格的剩余像素（dy - 原位移）直接补进 scrollTop，既不跳变也不丢滚动量；
     *   - 弹谁：弹指针下「就近的那个写作台滚动容器」本身（内容超高的 overflow 容器，或带 .wd-scroll / data-scroll-key 的短列表），
     *     内层列表到底只弹内层、不拉外层整页；自适应高度的 pre 代码块不截滚轮，继续交给外层正文；body/html 与宿主外层容器不接；
     *   - 不接管 textarea / input / select 内滚轮、ctrl/meta 捏合缩放与系统「减少动态效果」模式。
     */
    const OVS_MIN_DELTA = 10    // 单格过界 ≥10px 才开始拉伸；不足的存 pending 攒够再起步（Chromium kRubberbandMinimumRequiredDeltaBeforeStretch）
    const OVS_HOLD = 60         // 停手判定（ms）：首格或快节奏连发（≤20ms）时的等待，覆盖 30–50ms 的偶发掉帧，避免两格之间先起弹
    const OVS_HOLD_MAX = 85     // 慢节奏/已确认连续流的停手判定上限：须大于同段事件间隔，否则每两格之间都先起弹再被下一格拉回
    // 归位曲线对齐 Chrome / Ego Lite（Chromium ElasticOverscrollControllerExponential，源自 Apple 橡皮筋）：
    //   y(t) = (y0 + v0·t·amp)·e^(-(stiffness/period)·t)，默认衰减系数 20/1.6 = 12.5/s
    const OVS_STIFFNESS = 20    // 橡皮筋刚度：拉伸 = 累计过界量 / 20（Chromium kRubberbandStiffness，同时用于动画衰减 k=20/period）
    const OVS_PERIOD = 1.6      // 橡皮筋周期（s，Chromium / Ego Lite 默认 kRubberbandPeriod）
    // 高度协调：橡皮筋最大视觉位移按可滚动区域高度收紧（约 10%，封顶 30px、极矮至少 8px），
    // 避免 129px 的批注清单和 600px 的正文拉到同样绝对高度显得突兀；正常拉动仍保持线性 ÷20，只在接近上沿时平滑收敛。
    const OVS_MAX_RATIO = 0.10
    const OVS_MAX_PX = 30
    const OVS_MIN_CAP = 8
    const OVS_KNEE = 0.7         // 线性段占上限比例；到 70% 后平滑收向 100%（tanh 渐近，不硬截断）
    const OVS_AMP = 0.31        // 松手初速度叠加系数（向外甩得越快，余势多探一点再回收）
    const OVS_VEL_ZERO = 100    // 距上次滚轮 ≥100ms 时初速度视为 0（Chromium kScrollVelocityZeroingTimeout）
    const OVS_END_PX = 1        // 位移 <1px 直接归零收尾（Chromium 同款阈值）
    const OVS_MAX_T = 1.2       // 动画安全上限（s）
    const OVS_BURST_GAP = 90    // 滚轮连发最大间隔（ms）：小于它视为同一段惯性流，大于它视为新手势（覆盖 30Hz 触控板连发与偶发掉帧的 30–50ms 间隔）
    const OVS_NOTCH_GAP = 55    // 鼠标滚轮逐格连滚的最小间隔（ms）：≥它且间隔稳定、幅度与上一格相当才算新的一格；短于它一律视为同一段手势/惯性尾巴
    const OVS_TAIL_GRACE = 120  // 归位完成后额外保留的尾波隔离时间（ms，尾波持续到达时按该长度顺延）

    let ovsEl = null            // 当前被拉伸的容器
    let ovsY = 0                // 当前显示位移（px，正=下移/顶部拉伸）
    let ovsRaw = 0              // 累计过界力 stretch_scroll_force（px，显示位移 = ovsRaw / 20 取整）
    let ovsPending = 0          // 尚未达到 10px 起步门槛的零头过界量（px）
    let ovsTop = 0              // 开始拉伸时的 scrollTop，用来识别「外部滚动」
    let ovsStamp = 0            // 上一次吸收/吞掉滚轮的时间戳
    let ovsIdleTimer = 0        // 停手定时器（非 0 表示仍在手指/主动拉动阶段）
    let ovsFrame = 0            // 归位 rAF 句柄
    let ovsTailHost = null      // 归位结束后仍处于尾波隔离期的容器（仅它自己受隔离，不殃及其他容器）
    let ovsTailUntil = 0        // 尾波隔离截止时刻
    let ovsPeakAbs = 0          // 本段拉动峰值（识别触控板惯性快速衰减）
    let ovsPeakAt = 0           // 峰值出现时刻
    let ovsVel = 0              // 最近一格原始过界速度（px/s，正=继续向外拉伸；Chromium 同口径，20 倍于显示位移速度）
    let ovsEvSmooth = 0         // 滚轮幅度指数平滑（只看幅度、不看事件间隔抖动，避免正常连拖被误判成抬手）
    let ovsEvSmoothPeak = 0     // 平滑幅度的本段峰值
    let ovsStreamLen = 0        // 本段手势已处理的滚轮格数（1 = 孤立的一格，用于识别鼠标逐格连滚；≥2 = 连续流，回弹中按尾波吞）
    let ovsTailRise = 0         // 回弹/尾波隔离期内连续「明显高于尾波基线」的滚轮格数（≥2 确认为快速新手势，避免单格噪声误判）
    let ovsTailPend = 0         // 疑似快速新手势已缓冲的过界力（确认后一次性兑现，前几格不丢）
    let ovsTailPeak = 0         // 疑似快速新手势的峰值幅度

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

    function ovsWheelDelta(e) {
      const dy = Number(e && e.deltaY) || 0
      if (!dy) return 0
      const unit = e.deltaMode === 1 ? 16 : (e.deltaMode === 2 ? 320 : 1)
      return dy * unit
    }

    /* 取整到整数像素（半数远离 0，等价 Chromium gfx::ToRoundedInt）：原生橡皮筋每次折算与每帧动画都取整，杜绝 0.5px 残留。 */
    function ovsRound(v) {
      const r = Math.round(Math.abs(v))
      return v < 0 ? -r : r
    }
    function ovsCapOf(host) {
      const h = host && host.clientHeight > 0 ? host.clientHeight : 0
      if (!h) return OVS_MAX_PX
      return Math.max(OVS_MIN_CAP, Math.min(OVS_MAX_PX, Math.round(h * OVS_MAX_RATIO)))
    }
    /* 累计过界量 → 拉伸像素：刚度 20 线性折算（Chromium StretchAmountForAccumulatedOverscroll），
     * 到本容器上限 70% 前完全线性；之后 tanh 平滑收向高度比例上限，越拉越沉但不硬停。 */
    function ovsStretch(raw, host) {
      if (!raw) return 0
      const x = Math.abs(raw) / OVS_STIFFNESS
      const cap = ovsCapOf(host)
      const knee = cap * OVS_KNEE
      const y = x <= knee ? x : knee + (cap - knee) * Math.tanh((x - knee) / (cap - knee))
      return ovsRound(raw < 0 ? -y : y)
    }
    /* 视觉映射的局部斜率：被高度上限压缩后，松手初速度也要按同斜率折算，避免初速度把回弹甩过上限。 */
    function ovsStretchSlope(raw, host) {
      const x = Math.abs(raw) / OVS_STIFFNESS
      const cap = ovsCapOf(host)
      const knee = cap * OVS_KNEE
      if (x <= knee) return 1
      const th = Math.tanh(Math.min(6, (x - knee) / (cap - knee)))
      return 1 - th * th
    }

    /* 只写直接子元素自己的 translate（非继承属性，不触发整棵子树样式重算）；清理时把 translate 属性整个摘掉。 */
    function ovsShift(el, y) {
      const kids = el && el.children
      if (!kids) return
      for (let i = 0; i < kids.length; i++) {
        const c = kids[i]
        if (!c || !c.style) continue
        if (y) {
          if (c.style.setProperty) c.style.setProperty('translate', '0 ' + y + 'px')
          else if ('translate' in c.style) c.style.translate = '0 ' + y + 'px'
        } else if (c.style.removeProperty) {
          c.style.removeProperty('translate')
        } else if ('translate' in c.style) {
          c.style.translate = ''
        }
      }
    }

    function ovsPaint() {
      const el = ovsEl
      if (!el || !el.isConnected) return
      if (!ovsY) {
        el.classList.remove('is-overscroll')
        ovsShift(el, 0)
        return
      }
      el.classList.add('is-overscroll')
      ovsShift(el, ovsY)
    }

    /* 立刻归位：只清理我们自己加的类与直接子元素内联 translate，从不改容器的 style.transform（滚动条与容器框不动）。
     * keepTail=true 仅用于回弹动画自然播完：保留刚设置的尾波隔离窗口。 */
    function stopOverscroll(keepTail = false) {
      clearTimeout(ovsIdleTimer)
      ovsIdleTimer = 0
      if (ovsFrame) { try { cancelAnimationFrame(ovsFrame) } catch { /* ignore */ } ovsFrame = 0 }
      const el = ovsEl
      ovsY = 0
      ovsRaw = 0
      ovsPending = 0
      ovsVel = 0
      if (el) {
        try {
          el.classList.remove('is-overscroll')
          ovsShift(el, 0)
        } catch { /* ignore */ }
      }
      ovsEl = null
      if (!keepTail) {
        ovsPeakAbs = 0
        ovsPeakAt = 0
        ovsTailHost = null
        ovsTailUntil = 0
        ovsStamp = 0
        ovsEvSmooth = 0
        ovsEvSmoothPeak = 0
        ovsStreamLen = 0
        ovsTailRise = 0
        ovsTailPend = 0
        ovsTailPeak = 0
      }
    }

    /* Chrome / Ego Lite 同款指数回弹（Chromium ElasticOverscrollControllerExponential，源自 Apple 橡皮筋）：
     *   y(t) = (y0 + v0·t·0.31)·e^(-12.5·t)，初速度 v0 沿用松手前最后一格「原始过界速度」（≥100ms 无滚动则归 0）。
     * 一松手就是最大速度、随后指数收敛，没有临界阻尼 v0=0 那种「先顿一下再起身」的 S 形起步；
     * 向外甩得快时按 Chrome 口径允许先多探一点再回收；全程不越过 0；|y|<1px 直接收尾归零。
     * 起弹后到来的同向滚轮由 onOverscrollWheel 按「一次手势只弹一次」吞掉，这里只管把拉伸收回 0。 */
    function springOverscroll() {
      clearTimeout(ovsIdleTimer)
      ovsIdleTimer = 0
      if (ovsFrame) { try { cancelAnimationFrame(ovsFrame) } catch { /* ignore */ } ovsFrame = 0 }
      const el = ovsEl
      if (!el || !el.isConnected || Math.abs(ovsY) < OVS_END_PX) { stopOverscroll(); return }
      const y0 = ovsY
      const k = OVS_STIFFNESS / OVS_PERIOD
      const cap = ovsCapOf(el)
      let v0 = (ovsNow() - ovsStamp <= OVS_VEL_ZERO) ? ovsVel : 0
      // 初速度余势也不能把总高度顶破本容器上限：f(t) 的余势最大增量约 v0·amp/(k·e)，
      // 按剩余空间反推允许的最大初速度（同向才限；向内收回不限）。
      if (v0 * y0 > 0) {
        const room = Math.max(0, cap - Math.abs(y0))
        const maxV = room * k * Math.E / OVS_AMP
        if (Math.abs(v0) > maxV) v0 = (v0 > 0 ? 1 : -1) * maxV
      }
      const startAt = ovsNow()
      const finish = () => {
        ovsTailHost = el
        ovsTailUntil = ovsNow() + OVS_TAIL_GRACE
        stopOverscroll(true)
      }
      const frame = () => {
        ovsFrame = 0
        if (ovsEl !== el || !el.isConnected) { stopOverscroll(); return }
        const t = Math.min(OVS_MAX_T, Math.max(0, (ovsNow() - startAt) / 1000))
        // 与 Chromium StretchAmountForTimeDelta 一致：算完先取整到整数像素，再判 <1px 收尾
        const y = ovsRound((y0 + v0 * t * OVS_AMP) * Math.exp(-k * t))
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

    /* 吸收一次滚轮（仅在外层确认边界或已有拉伸时调用）；返回 true 表示应 preventDefault。
     * 拉伸模型完全照 Chromium ElasticOverscrollController：过界量累计到 ovsRaw，显示位移 = 取整(ovsRaw / 20)；
     * 首次拉伸前单格不足 10px 先存 pending 攒够再起步；反向滚 1:1 像素收回拉伸，余量补进 scrollTop。 */
    function absorbOverscroll(host, dy, now, carry = 0) {
      if (ovsEl !== host) {
        stopOverscroll()
        ovsEl = host
        ovsTop = host.scrollTop
      }
      const wasSpring = !!ovsFrame
      if (ovsFrame) { try { cancelAnimationFrame(ovsFrame) } catch { /* ignore */ } ovsFrame = 0 }
      clearTimeout(ovsIdleTimer)
      ovsIdleTimer = 0
      const prevStamp = ovsStamp
      const dt = prevStamp ? now - prevStamp : 0
      // 真正的停手后再滚（≥90ms）算新手势：零头 pending 与旧初速度不带过来
      if (!prevStamp || dt >= OVS_BURST_GAP) ovsPending = 0

      // 反向收回：1:1 像素抵消当前显示位移，收完那一格的剩余像素直接补进 scrollTop
      if ((ovsY > 0 && dy > 0) || (ovsY < 0 && dy < 0)) {
        const next = ovsY - dy
        if (next === 0 || (next > 0) !== (ovsY > 0)) {
          const remainDy = dy - ovsY
          stopOverscroll()
          if (Math.abs(remainDy) > 0.01) {
            const maxScroll = Math.max(0, host.scrollHeight - host.clientHeight)
            host.scrollTop = Math.max(0, Math.min(maxScroll, host.scrollTop + remainDy))
          }
          return true
        }
        ovsY = next
        ovsRaw = next * OVS_STIFFNESS
        ovsPending = 0
        ovsVel = (dt > 0 && dt < OVS_VEL_ZERO) ? (-dy) / (dt / 1000) : 0
      } else {
        // 同向拉伸（或从归位动画中被接手）：按原始过界量线性累计，接近本容器高度比例上限时再平滑收敛
        const baseRaw = wasSpring ? ovsY * OVS_STIFFNESS : ovsRaw
        const eff = -dy + ovsPending + (carry || 0)
        ovsPending = 0
        if (!baseRaw && Math.abs(eff) < OVS_MIN_DELTA) {
          // 起步门槛：不足 10px 先存着，不产生位移也不起停手定时器
          ovsPending = eff
          ovsRaw = 0
          ovsY = 0
          ovsVel = (dt > 0 && dt < OVS_VEL_ZERO) ? (-dy) / (dt / 1000) : 0
          ovsStamp = now
          ovsPaint()
          return true
        }
        let nextRaw = baseRaw + eff
        const nextY = ovsStretch(nextRaw, host)
        const canUp = host.scrollTop > 0.5
        const canDown = host.scrollTop + host.clientHeight < host.scrollHeight - 1
        // 只在「滚过头」的方向留位移：还能滚的方向一律压回 0
        if ((canUp && nextY > 0) || (canDown && nextY < 0)) nextRaw = 0
        ovsRaw = nextRaw
        ovsY = nextRaw ? ovsStretch(nextRaw, host) : 0
        ovsVel = (dt > 0 && dt < OVS_VEL_ZERO) ? ((-dy) / (dt / 1000)) * ovsStretchSlope(nextRaw, host) : 0
      }
      ovsStamp = now
      ovsPaint()
      if (!ovsY) return true
      // 停手判定按本段实际连发间隔自适应：首格/快节奏（≤20ms）等 60ms；慢节奏（30–50ms）放宽到间隔的 1.8 倍再加 20ms（上限 85ms），
      // 先保证事件流不被打断（中途误起弹会把后面整段拖动都当尾巴吞掉）；抬手衰减判定仍会在确认惯性衰减的那一格立即起弹。
      const holdGap = prevStamp ? dt : 0
      const holdMs = holdGap > 20 && holdGap < OVS_BURST_GAP ? Math.min(OVS_HOLD_MAX, Math.max(OVS_HOLD, Math.round(holdGap * 1.8) + 20)) : OVS_HOLD
      ovsIdleTimer = setTimeout(() => { ovsIdleTimer = 0; springOverscroll() }, holdMs)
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

      // 一次手势只弹一次：正在回弹（springRunning）或归位后 120ms 内（inGrace），同向滚轮默认都是同一段手势/惯性尾巴，直接吞掉。
      // 不再要求「每格幅度/速度必须衰减」——真实触控板惯性格有噪声、掉帧还会让单格幅度变大，那种判定会把尾巴误判成新手势 → 弹第二次。
      // 只放行两类真正的新输入：① 间隔 ≥90ms（停手后重新滚）；② 孤立的一格之后 ≥55ms 再来一格幅度相当（鼠标滚轮逐格连滚，不是连续流）。
      let freshStream = false
      let carryForce = 0
      let candPeak = 0
      let confirmedNew = false
      if ((springRunning || inGrace) && (samePullAsStretch || samePullAtEdge)) {
        const newGesture = gap >= OVS_BURST_GAP
        const isolatedNotch = !newGesture && gap >= OVS_NOTCH_GAP && ovsStreamLen <= 1 && a >= ovsPeakAbs * 0.97
        if (!newGesture && !isolatedNotch) {
          // 尾波隔离期内不能把「整段新起手」都当尾巴吞掉：尾波幅度在衰减，真正快速再甩一格会连续两格
          // 明显高过尾波基线（≥1.35 倍且 ≥10px）。先缓冲第一格，第二格仍明显升高就承认是新手势，
          // 把缓冲的过界力一起兑现（不丢前几格）：第二次/第三次快速起手照常拉伸回弹；
          // 单格噪声尖峰（如尾波里突然一格 48px 后马上回落）只有一格，仍被吞掉，不会把回弹拉第二次。
          const tailBase = ovsEvSmooth > 0 ? ovsEvSmooth : Math.max(ovsPeakAbs, 1)
          const strong = a >= OVS_MIN_DELTA && a >= tailBase * 1.35
          if (strong) {
            if (ovsTailRise === 0) { ovsTailPend = 0; ovsTailPeak = 0 }
            ovsTailPend += -dy
            ovsTailPeak = Math.max(ovsTailPeak, a)
            ovsTailRise++
            if (ovsTailRise >= 2) {
              carryForce = ovsTailPend + dy // 当前格由下面的 absorb 吃，carry 只带前面缓冲的格
              candPeak = ovsTailPeak
              confirmedNew = true
              freshStream = true
              ovsTailHost = null
              ovsTailUntil = 0
              ovsTailRise = 0
              ovsTailPend = 0
              ovsTailPeak = 0
            } else {
              if (e.cancelable) e.preventDefault()
              ovsStamp = now
              ovsStreamLen++
              if (ovsTailHost === src && ovsTailUntil > now) ovsTailUntil = now + OVS_TAIL_GRACE
              return
            }
          } else {
            // 继续是尾波：清掉未成立的候选；平滑基线只轻微跟一格（不让单格尖峰把基线抬高）
            ovsTailRise = 0
            ovsTailPend = 0
            ovsTailPeak = 0
            ovsEvSmooth = ovsEvSmooth > 0 ? ovsEvSmooth * 0.5 + Math.min(a, ovsEvSmooth * 1.2) * 0.5 : a
            if (e.cancelable) e.preventDefault()
            ovsStamp = now
            ovsStreamLen++
            if (a > ovsPeakAbs) ovsPeakAbs = a
            // 尾巴还在持续到达：顺延归位后的隔离窗口（停满 120ms 自然结束，不再设硬上限，避免长惯性尾巴后段被当成新拉伸再弹一次）
            if (ovsTailHost === src && ovsTailUntil > now) ovsTailUntil = now + OVS_TAIL_GRACE
            return
          }
        }
        freshStream = true
        ovsTailHost = null
        ovsTailUntil = 0
        ovsTailRise = 0
        ovsTailPend = 0
        ovsTailPeak = 0
      }

      if (!atEdge && !hasStretch) return

      // 同向拉伸（或未拉伸但在边界同向）：累计拉动，并识别触控板惯性快速衰减
      // 注意：新宿主的 absorbOverscroll 内部会 stopOverscroll 清模块态，峰值先在局部变量算好再写回
      if (samePullAsStretch || (!hasStretch && atEdge)) {
        const cont = !!ovsEl && gap < OVS_BURST_GAP
        const sessPeak = cont ? Math.max(ovsPeakAbs, a) : a
        const sessPeakAt = cont ? ovsPeakAt : now
        // 抬手判定只看“平滑幅度”：幅度均值已比峰值回落 ≥10%（平滑掉 ±6% 单格噪声，且不看事件间隔算出的速度——
        // 事件间隔 15/17ms 的正常抖动会让速度忽高忽低，稳定连拖会被误判成惯性衰减，在半路提前起弹并吞掉后续拖动。
        const smooth = cont && ovsEvSmooth > 0 ? ovsEvSmooth * 0.4 + a * 0.6 : a
        const smoothPeak = cont ? Math.max(ovsEvSmoothPeak, smooth) : smooth
        const decayedFling = cont && (now - sessPeakAt) >= 40 && sessPeak >= 14 && a <= sessPeak * 0.42
        const amplitudeDecay = cont && smoothPeak >= 14 && smooth <= smoothPeak * 0.90
        absorbOverscroll(src, dy, now, carryForce)
        if (ovsEl === src) {
          if (confirmedNew) {
            ovsPeakAbs = Math.max(candPeak, a); ovsPeakAt = now
            ovsEvSmooth = Math.max(candPeak, a); ovsEvSmoothPeak = Math.max(candPeak, a)
          } else {
            ovsPeakAbs = sessPeak; ovsPeakAt = sessPeakAt
            ovsEvSmooth = smooth; ovsEvSmoothPeak = smoothPeak
          }
          ovsStreamLen = freshStream ? 1 : (cont ? ovsStreamLen + 1 : 1)
        }
        if ((decayedFling || amplitudeDecay) && ovsEl) springOverscroll()
        if (e.cancelable) e.preventDefault()
        return
      }

      // 反向滚：先 1:1 像素收回拉伸，收完格余量已在 absorbOverscroll 内补滚并 preventDefault
      if (hasStretch) {
        if (absorbOverscroll(src, dy, now) && e.cancelable) e.preventDefault()
        if (ovsEl === src) ovsStreamLen = 1
        return
      }
      if (!atEdge) return
      if (absorbOverscroll(src, dy, now) && e.cancelable) e.preventDefault()
      if (ovsEl === src) ovsStreamLen = 1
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
