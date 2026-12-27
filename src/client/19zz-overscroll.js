    /* ───────────────────────── 滚动回弹（rubber band） ─────────────────────────
     * 桌面版 Chromium 只给「根滚动器」做橡皮筋：应用内部任何 overflow 容器滚到边界都是硬停。
     * 这里用一个全局滚轮监听补上「跟手回弹」，改写不了原生滚轮，但视觉上等价：
     *   - 在边界的同方向上继续滚（含触控板惯性）→ 不滚动内容，改为按阻尼位移整块容器（越拉越硬）；
     *   - 停手约 110ms、或反向滚把拉伸收回 0 → 用弹簧动画弹回原位（略带回弹，不是线性归位）；
     *   - 位移只会出现在「滚过头」的方向：容器还能滚的方向一律交还原生滚动，不会卡住正常滚动。
     * 覆盖窗口内所有可滚容器（从事件目标向上就近找可滚祖先），不需要逐个容器绑定，新面板自动生效。
     * 根滚动器（body / html）不接，沿用系统自带的橡皮筋。
     */
    const OVS_MAX = 92          // 最大拉伸（px）
    const OVS_GAIN = 0.55       // 滚轮量 → 位移的初始比例
    const OVS_TIRED = 0.74      // 拉到极限时灵敏度衰减（剩余比例）
    const OVS_IDLE = 110        // 停手判定（ms）
    const OVS_STIFFNESS = 200   // 弹簧刚度
    const OVS_DAMPING = 25      // 弹簧阻尼（zeta ≈ 0.88，欠阻尼 → 归位时有一点过冲）
    const OVS_V_MAX = 900      // 初速度上限（px/s），防止触控板猛甩把内容甩飞
    const OVS_KNEE = 12         // 单次滚轮量超过这个像素数后，超出部分只按 1/3 折算（触控板事件碎、鼠标一格很大）

    let ovsEl = null            // 当前被拉伸的容器
    let ovsY = 0                // 当前位移（px，正=下移）
    let ovsV = 0                // 当前速度（px/s）
    let ovsTop = 0              // 开始拉伸时的 scrollTop，用来识别「外部滚动」
    let ovsBackup = ''          // 容器原有内联 transform
    let ovsStamp = 0            // 上一次吸收滚轮的时间
    let ovsIdleTimer = 0
    let ovsFrame = 0

    /* 从事件目标向上找「当前真正能滚」的容器；body / html 交给系统。 */
    function ovsScrollHost(node) {
      let el = node && node.nodeType === 1 ? node : (node && node.parentElement) || null
      while (el && el.nodeType === 1 && el !== document.body && el !== document.documentElement) {
        if (el.clientHeight > 0 && el.scrollHeight - el.clientHeight > 1) {
          const oy = getComputedStyle(el).overflowY
          if (oy === 'auto' || oy === 'scroll' || oy === 'overlay') return el
        }
        el = el.parentElement
      }
      return null
    }

    /* 这个容器已经滚到边界时，外层是否还有一个「在这个方向上还能滚」的容器？
     * 有就交还原生滚动链（外层继续滚），只有滚到最外层也动不了才回弹——和系统手感一致，不抢嵌套滚动。 */
    function ovsChainHost(el, down) {
      let p = el && el.parentElement
      while (p && p.nodeType === 1 && p !== document.body && p !== document.documentElement) {
        if (p.clientHeight > 0 && p.scrollHeight - p.clientHeight > 1) {
          const oy = getComputedStyle(p).overflowY
          if (oy === 'auto' || oy === 'scroll' || oy === 'overlay') {
            const canMove = down
              ? p.scrollTop + p.clientHeight < p.scrollHeight - 1
              : p.scrollTop > 0.5
            if (canMove) return p
          }
        }
        p = p.parentElement
      }
      return null
    }

    /* 单次滚轮量 → 拉伸量的折算：触控板每次只有几像素（照原样线性跟手），
     * 鼠标一格 100~120px（超出拐点的部分压缩到 1/3），避免一格就拉满、看起来像跳动而不是回弹。 */
    function ovsPullCurve(dy) {
      const a = Math.abs(dy)
      const pull = Math.min(a, OVS_KNEE) + Math.max(0, a - OVS_KNEE) / 3
      return dy < 0 ? -pull : pull
    }

    /* 滚轮量归一化：行 / 页模式换算成像素，否则不同设备手感差一个量级。 */
    function ovsWheelDelta(e) {
      const dy = Number(e && e.deltaY) || 0
      if (!dy) return 0
      const unit = e.deltaMode === 1 ? 16 : (e.deltaMode === 2 ? 320 : 1)
      return dy * unit
    }

    function ovsNow() {
      return typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now()
    }

    function ovsPaint() {
      const el = ovsEl
      if (!el || !el.isConnected) return
      if (!ovsY) {
        el.style.transform = ovsBackup
        el.classList.remove('is-overscroll')
        return
      }
      // 取整像素：文字在非整数偏移下会发虚，回弹的位移本身很小，取整不影响手感
      el.classList.add('is-overscroll')
      el.style.transform = 'translate3d(0,' + Math.round(ovsY) + 'px,0)'
    }

    /* 立刻归位（换容器 / 卸载 / 外部滚动 / 窗口尺寸变化）：不留残余位移和监听。 */
    function stopOverscroll() {
      clearTimeout(ovsIdleTimer)
      ovsIdleTimer = 0
      if (ovsFrame) { try { cancelAnimationFrame(ovsFrame) } catch { /* ignore */ } ovsFrame = 0 }
      const el = ovsEl
      ovsY = 0
      ovsV = 0
      if (el && el.isConnected) {
        try {
          el.style.transform = ovsBackup
          el.classList.remove('is-overscroll')
        } catch { /* ignore */ }
      }
      ovsEl = null
      ovsBackup = ''
    }

    /* 弹簧回收：解析解（阻尼振子）比逐帧欧拉稳，掉帧时也不会变形或过冲过头。 */
    function springOverscroll() {
      clearTimeout(ovsIdleTimer)
      ovsIdleTimer = 0
      const el = ovsEl
      if (!el || !el.isConnected) { stopOverscroll(); return }
      const y0 = ovsY
      const v0 = ovsV
      if (!y0) { stopOverscroll(); return }   // 已经被反向滚收回 0：没有可弹的位移，直接清干净
      const w0 = Math.sqrt(OVS_STIFFNESS)
      const zeta = OVS_DAMPING / (2 * w0)
      const wd = w0 * Math.sqrt(Math.max(0.0001, 1 - zeta * zeta))
      const t0 = ovsNow()
      const a = y0
      const b = (v0 + zeta * w0 * y0) / wd
      const frame = () => {
        ovsFrame = 0
        if (ovsEl !== el || !el.isConnected) { stopOverscroll(); return }
        const t = (ovsNow() - t0) / 1000
        const decay = Math.exp(-zeta * w0 * t)
        // 惯性会把拉伸再带出去一点（甩出去的手感），但绝不允许越过最大拉伸
        ovsY = Math.max(-OVS_MAX, Math.min(OVS_MAX, decay * (a * Math.cos(wd * t) + b * Math.sin(wd * t))))
        ovsV = -zeta * w0 * ovsY + decay * wd * (-a * Math.sin(wd * t) + b * Math.cos(wd * t))
        // 收尾：位移与速度都足够小、或超过 0.9s 兜底，直接抹平，避免无限动画
        if ((Math.abs(ovsY) < 0.4 && Math.abs(ovsV) < 12) || t > 0.9) { stopOverscroll(); return }
        ovsPaint()
        ovsFrame = requestAnimationFrame(frame)
      }
      ovsFrame = requestAnimationFrame(frame)
    }

    /* 吸收一次滚轮：把滚轮量按阻尼折算成位移，越接近上限越拉不动。 */
    function absorbOverscroll(host, dy) {
      if (ovsEl !== host) {
        stopOverscroll()
        ovsEl = host
        ovsBackup = (host.style && host.style.transform) || ''
        ovsTop = host.scrollTop
      }
      if (ovsFrame) { try { cancelAnimationFrame(ovsFrame) } catch { /* ignore */ } ovsFrame = 0 }
      const now = ovsNow()
      const ratio = Math.min(1, Math.abs(ovsY) / OVS_MAX)
      const gain = OVS_GAIN * (1 - ratio * OVS_TIRED)
      const canUp = host.scrollTop > 0.5
      const canDown = host.scrollTop + host.clientHeight < host.scrollHeight - 1
      let next = ovsY - ovsPullCurve(dy) * gain
      // 只在「滚过头」的方向留位移：还能滚的方向一律压回 0，避免内容被拉出一条本不该有的缝
      if (canUp && next > 0) next = 0
      if (canDown && next < 0) next = 0
      if (next > OVS_MAX) next = OVS_MAX
      if (next < -OVS_MAX) next = -OVS_MAX
      const dt = Math.max(8, now - ovsStamp) / 1000
      ovsV = Math.max(-OVS_V_MAX, Math.min(OVS_V_MAX, (next - ovsY) / dt))
      ovsStamp = now
      ovsY = next
      ovsPaint()
      clearTimeout(ovsIdleTimer)
      ovsIdleTimer = setTimeout(springOverscroll, OVS_IDLE)
    }

    /* 滚轮入口：必须挂在 document 捕获阶段且 passive:false，才拦得住原生滚动。 */
    function onOverscrollWheel(e) {
      if (!e || e.ctrlKey || e.metaKey || e.defaultPrevented) return   // 触控板捏合缩放（ctrl+wheel）不接管
      const dy = ovsWheelDelta(e)
      if (!dy) return
      const host = ovsScrollHost(e.target)
      if (!host) { if (ovsEl) stopOverscroll(); return }
      const atTop = host.scrollTop <= 0.5
      const atBottom = host.scrollTop + host.clientHeight >= host.scrollHeight - 1
      const live = ovsEl === host && Math.abs(ovsY) > 0.01
      // 不在边界（也没有正在进行的拉伸）→ 完全交给原生滚动
      if (!live && !((dy < 0 && atTop) || (dy > 0 && atBottom))) {
        if (ovsEl && ovsEl !== host) stopOverscroll()
        return
      }
      // 外层还有能滚的容器 → 让它接着滚（原生滚动链），不在这里回弹
      if (!live && ovsChainHost(host, dy > 0)) {
        if (ovsEl && ovsEl !== host) stopOverscroll()
        return
      }
      if (e.cancelable) e.preventDefault()
      absorbOverscroll(host, dy)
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
