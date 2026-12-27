/* ───────────────────────── 滚动回弹（rubber band） ─────────────────────────
     * 桌面版 Chromium 只给「根滚动器」做橡皮筋：应用内部任何 overflow 容器滚到边界都是硬停。
     * 这里用一个全局滚轮监听补上「跟手回弹」：
     *   - 边界同向再滚（含触控板惯性）：不滚动内容，按阻尼位移整块容器。内部累计 raw 过界量，
     *     显示位移 = max · tanh(raw / max)：起步 1:1 跟手，越拉越硬，渐近软上限（没有硬墙）；
     *     max 随容器高度走（16%，夹在 28–92px），小面板不会一拉就弹一大截；
     *   - 停手 70ms 立刻弹回：阻尼振子数值积分（w=18、zeta≈0.58）→ 约 0.13s 过零、约 10% 过冲、0.3s 归位；
     *   - 位移只出现在「滚过头」的方向：还能滚的方向一律压回 0；反向滚先把拉伸收回，收完那一格不拦（交还原生）；
     *   - 嵌套滚动：外层还能滚就交还原生滚动链；外内都滚不动时弹「最外层那个可滚容器」（不是里面的小代码块）；
     *   - 文本输入框（textarea / input / select）里的滚轮不接管；捏合缩放（ctrl / meta + wheel）不接管；
     *   - 根滚动器（body / html）不接，沿用系统自带橡皮筋。
     */
    const OVS_GAIN = 0.6        // 滚轮量 → raw 过界量的起步比例（起步接近 1:1 跟手）
    const OVS_KNEE = 12         // 单次滚轮量超过这个像素数后，超出部分只按 1/3 折算（触控板事件碎、鼠标一格很大）
    const OVS_MIN_MAX = 28      // 软上限下限（px）：小容器也有一点弹性
    const OVS_MAX_PX = 92       // 软上限上限（px）
    const OVS_MAX_RATIO = 0.16  // 软上限占容器高度的比例
    const OVS_HOLD = 70         // 停手判定（ms）：上一格滚轮到这时还没下一格就开始弹回
    const OVS_W = 18            // 弹簧角频率（rad/s）
    const OVS_ZETA = 0.58       // 阻尼比：欠阻尼 → 过零后约 10% 过冲，有「弹一下」但不晃
    const OVS_V_MAX = 600       // 初速度上限（px/s），防止甩飞

    let ovsEl = null            // 当前被拉伸的容器
    let ovsY = 0                // 当前显示位移（px，正=下移）
    let ovsRaw = 0              // 累计 raw 过界量（tanh 前的量；显示位移由它算出）
    let ovsV = 0                // 当前速度（px/s）
    let ovsTop = 0              // 开始拉伸时的 scrollTop，用来识别「外部滚动」
    let ovsBackup = ''          // 容器原有内联 transform
    let ovsStamp = 0            // 上一次吸收滚轮的时间
    let ovsIdleTimer = 0
    let ovsFrame = 0
    let ovsFrameAt = 0          // 上一帧时间（弹簧积分用）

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

    /* 该方向上外层还有能滚的容器 → 返回 null（交还原生滚动链）；
     * 外层也都滚不动 → 返回「最外层那个可滚容器」，回弹由它来弹（弹整块列表，不弹里面的小代码块）。 */
    function ovsBounceHost(el, down) {
      let outer = el
      let p = el && el.parentElement
      while (p && p.nodeType === 1 && p !== document.body && p !== document.documentElement) {
        if (p.clientHeight > 0 && p.scrollHeight - p.clientHeight > 1) {
          const oy = getComputedStyle(p).overflowY
          if (oy === 'auto' || oy === 'scroll' || oy === 'overlay') {
            const canMove = down
              ? p.scrollTop + p.clientHeight < p.scrollHeight - 1
              : p.scrollTop > 0.5
            if (canMove) return null
            outer = p
          }
        }
        p = p.parentElement
      }
      return outer
    }

    /* 单次滚轮量 → 过界量的折算：触控板每次只有几像素（照原样线性跟手），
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

    /* 软上限：随容器高度缩放（16%，夹在 28–92px）。 */
    function ovsMaxStretch(el) {
      const h = Number(el && el.clientHeight) || 0
      return Math.max(OVS_MIN_MAX, Math.min(OVS_MAX_PX, Math.round(h * OVS_MAX_RATIO)))
    }

    /* raw 过界量 ↔ 显示位移（tanh 软饱和：起步斜率 1，越接近上限越拉不动）。 */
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
      if (!ovsY) {
        el.style.transform = ovsBackup
        el.classList.remove('is-overscroll')
        return
      }
      // 取整像素：文字在非整数偏移下会发虚，回弹位移本身不大，取整不影响手感
      el.classList.add('is-overscroll')
      el.style.transform = 'translate3d(0,' + Math.round(ovsY) + 'px,0)'
    }

    /* 立刻归位（换容器 / 卸载 / 外部滚动 / 反向收完）：不留残余位移和监听。 */
    function stopOverscroll() {
      clearTimeout(ovsIdleTimer)
      ovsIdleTimer = 0
      if (ovsFrame) { try { cancelAnimationFrame(ovsFrame) } catch { /* ignore */ } ovsFrame = 0 }
      const el = ovsEl
      ovsY = 0
      ovsRaw = 0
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

    /* 弹回：停手后从当前位移 + 速度起算的阻尼振子（半隐式欧拉，逐帧积分）。
     * 比旧版「等 110ms 再走解析解」更快接手：过零约 0.13s、过冲约 10%、0.3s 左右归位。 */
    function springOverscroll() {
      clearTimeout(ovsIdleTimer)
      ovsIdleTimer = 0
      const el = ovsEl
      if (!el || !el.isConnected) { stopOverscroll(); return }
      if (!ovsY && Math.abs(ovsV) < 40) { stopOverscroll(); return }
      ovsFrameAt = ovsNow()
      const frame = () => {
        ovsFrame = 0
        if (ovsEl !== el || !el.isConnected) { stopOverscroll(); return }
        const now = ovsNow()
        const dt = Math.min(0.032, Math.max(0.001, (now - ovsFrameAt) / 1000))
        ovsFrameAt = now
        const max = ovsMaxStretch(el)
        // 半隐式欧拉：先更新速度，再用新速度推进位置
        const a = -OVS_W * OVS_W * ovsY - 2 * OVS_ZETA * OVS_W * ovsV
        ovsV += a * dt
        ovsY += ovsV * dt
        if (ovsY > max) { ovsY = max; if (ovsV > 0) ovsV = 0 }
        if (ovsY < -max) { ovsY = -max; if (ovsV < 0) ovsV = 0 }
        // 收尾：贴近 0 且速度很小 → 直接抹平，避免无限动画
        if (Math.abs(ovsY) < 0.35 && Math.abs(ovsV) < 30) { stopOverscroll(); return }
        ovsPaint()
        ovsFrame = requestAnimationFrame(frame)
      }
      ovsFrame = requestAnimationFrame(frame)
    }

    /* 吸收一次滚轮：raw 过界量累加，显示位移按 tanh 软饱和。
     * 返回 false = 这一格把拉伸反向收完了：已归位、不拦，余量交还原生滚动。 */
    function absorbOverscroll(host, dy) {
      const now = ovsNow()
      if (ovsEl !== host) {
        stopOverscroll()
        ovsEl = host
        ovsBackup = (host.style && host.style.transform) || ''
        ovsTop = host.scrollTop
      }
      if (ovsFrame) { try { cancelAnimationFrame(ovsFrame) } catch { /* ignore */ } ovsFrame = 0 }
      const max = ovsMaxStretch(host)
      // 弹簧已经接管（停手定时器已清）时又被滚轮接住：把当前显示位移换算回 raw，接着拉
      if (!ovsIdleTimer) ovsRaw = ovsRawOf(ovsY, max)
      const was = ovsY
      const raw = ovsRaw - ovsPullCurve(dy) * OVS_GAIN
      // 反向把拉伸收完 → 归零，这一格不拦
      if (ovsRaw !== 0 && raw * ovsRaw <= 0) { stopOverscroll(); return false }
      let next = ovsDisplay(raw, max)
      const canUp = host.scrollTop > 0.5
      const canDown = host.scrollTop + host.clientHeight < host.scrollHeight - 1
      // 只在「滚过头」的方向留位移：还能滚的方向一律压回 0
      if (canUp && next > 0) next = 0
      if (canDown && next < 0) next = 0
      const dt = Math.max(8, now - ovsStamp) / 1000
      const vNow = (next - was) / dt
      ovsV = Math.max(-OVS_V_MAX, Math.min(OVS_V_MAX, ovsV * 0.4 + vNow * 0.6))
      ovsRaw = next === 0 ? 0 : raw
      ovsStamp = now
      ovsY = next
      ovsPaint()
      clearTimeout(ovsIdleTimer)
      ovsIdleTimer = setTimeout(springOverscroll, OVS_HOLD)
      return true
    }

    /* 滚轮入口：必须挂在 document 捕获阶段且 passive:false，才拦得住原生滚动。 */
    function onOverscrollWheel(e) {
      if (!e || e.ctrlKey || e.metaKey || e.defaultPrevented) return   // 触控板捏合缩放（ctrl+wheel）不接管
      const dy = ovsWheelDelta(e)
      if (!dy) return
      const tgt = e.target
      // 文本输入框自己滚：不接管（不弹输入框）
      if (tgt && typeof tgt.closest === 'function' && tgt.closest('textarea, input, select')) {
        if (ovsEl) stopOverscroll()
        return
      }
      const src = ovsScrollHost(tgt)
      if (!src) { if (ovsEl) stopOverscroll(); return }
      const atTop = src.scrollTop <= 0.5
      const atBottom = src.scrollTop + src.clientHeight >= src.scrollHeight - 1
      const live = !!ovsEl && Math.abs(ovsY) > 0.01 && (ovsEl === src || (typeof ovsEl.contains === 'function' && ovsEl.contains(src)))
      // 弹的是外层、而滚轮落在里面一个还能原生滚的容器上 → 先归位，交还原生滚动
      if (live && ovsEl !== src && !((dy < 0 && atTop) || (dy > 0 && atBottom))) {
        stopOverscroll()
        return
      }
      // 不在边界（也没有正在进行的拉伸）→ 完全交给原生滚动
      if (!live && !((dy < 0 && atTop) || (dy > 0 && atBottom))) {
        if (ovsEl && ovsEl !== src) stopOverscroll()
        return
      }
      let host = live ? ovsEl : src
      if (!live) {
        // 外层还有能滚的 → 原生滚动链；全滚不动 → 回弹最外层那个滚动容器
        const bounce = ovsBounceHost(src, dy > 0)
        if (!bounce) { if (ovsEl && ovsEl !== src) stopOverscroll(); return }
        host = bounce
      }
      if (!absorbOverscroll(host, dy)) return
      if (e.cancelable) e.preventDefault()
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