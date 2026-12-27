    /* ───────────────────────── AI 助手消息列表：滚动所有者 ─────────────────────────
     * 从 19z 拆出来的单一职责块：助手对话流的 scrollTop 只由这里写，
     * 跟不跟随、要不要显示「跳到最新」也全在这里判定，别处只许调这些函数。
     */

    /** 贴底阈值：离底小于它就继续跟随；超过就当用户已经上滚去看历史，不再抢滚动。 */
    const ASSISTANT_V2_STICK_PX = 96

    /** 列表是否贴底（用户上滚看历史时不抢滚动）。 */
    function assistantV2ListStuck(list) {
      if (!list) return true
      const h = Number(list.scrollHeight), t = Number(list.scrollTop), c = Number(list.clientHeight)
      if (!(h > 0) || !isFinite(h) || !isFinite(c)) return true
      return h - t - c <= ASSISTANT_V2_STICK_PX
    }

    /* ── 滚动所有者：助手消息列表的 scrollTop 只由下面三个函数写 ──
     * 之前一帧里有三方各写一次（流式绘制每帧写到底、整树重绘后 setTimeout 写回旧值、render 的
     * capture/restore 再写一次），视线就被来回拽。现在统一成：
     *   ① assistantV2SetScrollTop —— 唯一写入点，顺手记下「我写进去的值」；
     *   ② assistantV2OnListScroll —— 只有「不是我写的那次」才算用户手势，据此决定跟不跟；
     *   ③ assistantV2StickNow / assistantV2PositionList —— 内容长高后跟随、重绘后归位。
     */
    function assistantV2ListEl() {
      return rootEl ? rootEl.querySelector('.wd-aw-list') : null
    }

    function assistantV2SetScrollTop(list, top) {
      if (!list) return
      const st = assistantV2State
      const want = Math.max(0, Number(top) || 0)
      const max = Number(list.scrollHeight) - Number(list.clientHeight)
      const v = isFinite(max) && max > 0 ? Math.min(want, max) : want
      st.scrollWrote = v
      st.scrollTop = v
      try { list.scrollTop = v } catch { /* ignore */ }
    }

    /** 内容长高之后跟随到底（只在「还贴着底」时动，用户上滚过就不动）。 */
    function assistantV2StickNow(list) {
      const el = list || assistantV2ListEl()
      if (!el) return
      if (assistantV2State.liveStick === false) return
      assistantV2SetScrollTop(el, Number(el.scrollHeight) || 0)
    }

    /** 整树重绘后的定位：流式中且还贴着底就到底；否则回到用户/上一帧停的位置。 */
    function assistantV2PositionList(list) {
      const st = assistantV2State
      if (!list) return
      const follow = st.busy === 'send' && st.liveStick !== false
      assistantV2SetScrollTop(list, follow ? (Number(list.scrollHeight) || 0) : (st.scrollTop || 0))
      assistantV2SyncJumpPill(list)
    }

    /** 用户主动滚动的痕迹（滚轮 / 触摸 / 按住滚动条 / 键盘翻页）。
     *  没有这层标记时，浏览器因为内容变短（收起右栏宽窄变化、隐藏「跳到最新」本身少一行）把 scrollTop
     *  夹紧产生的 scroll 事件会被当成用户上滚 —— 刚点完「跳到最新」或刚收右栏，胶囊又立刻亮起来。 */
    function assistantV2NoteScrollGesture() {
      assistantV2State.scrollGestureAt = Date.now()
    }

    function assistantV2UserScrollGesture() {
      const at = Number(assistantV2State.scrollGestureAt) || 0
      return at > 0 && (Date.now() - at) < 900
    }

    /** 列表上的滚动手势接线：只挂一次（每个列表节点一次）。 */
    function assistantV2WireListGesture(list) {
      if (!list || typeof list.addEventListener !== 'function') return
      if (list.dataset && list.dataset.awScrollGestureWired) return
      if (list.dataset) list.dataset.awScrollGestureWired = '1'
      list.addEventListener('wheel', assistantV2NoteScrollGesture, { passive: true })
      list.addEventListener('touchstart', assistantV2NoteScrollGesture, { passive: true })
      list.addEventListener('touchmove', assistantV2NoteScrollGesture, { passive: true })
      list.addEventListener('pointerdown', assistantV2NoteScrollGesture, { passive: true })
      list.addEventListener('pointermove', assistantV2NoteScrollGesture, { passive: true })
      list.addEventListener('keydown', assistantV2NoteScrollGesture)
    }

    /** 用户手势：往上滚立刻停跟；滚回底部（阈值内）自动续跟；「跳到最新」按钮跟着出现 / 消失。
     *  不是用户手势的 scroll（内容 / 栏宽变化把 scrollTop 夹紧）：仍在跟随时贴回底部，已经停跟就按是否贴底重判。 */
    function assistantV2OnListScroll(list) {
      if (!list) return
      const st = assistantV2State
      const t = Math.max(0, Number(list.scrollTop) || 0)
      const external = st.scrollWrote < 0 || Math.abs(t - st.scrollWrote) > 2
      st.scrollTop = t
      if (external) {
        if (assistantV2UserScrollGesture()) {
          const up = t < st.scrollWrote - 2
          st.liveStick = up ? false : assistantV2ListStuck(list)
        } else if (st.liveStick !== false) {
          assistantV2SetScrollTop(list, Number(list.scrollHeight) || 0)
        } else {
          st.liveStick = assistantV2ListStuck(list)
        }
      }
      assistantV2SyncJumpPill(list)
    }

    /** 「跳到最新」：只要离开了底部（liveStick=false）就亮——生成中、生成完了都算（用户上滚看历史时不能被拽走）。
     *  按钮常驻 DOM、只切 class 显隐，避免滚动中再触发整树重绘。 */
    function assistantV2SyncJumpPill(list) {
      const pill = list && list.querySelector ? list.querySelector('.wd-aw-st-jump') : null
      if (!pill) return
      const on = assistantV2State.liveStick === false
      if (pill.classList) pill.classList.toggle('is-on', on)
    }

    /** 点「跳到最新」：重新贴底并续跟。 */
    function assistantV2JumpToLatest() {
      const st = assistantV2State
      st.liveStick = true
      // 清掉上一把手势痕迹：胶囊一隐藏，列表内容短了 8px，浏览器夹紧 scrollTop 的那次 scroll 不能被当成用户上滚
      st.scrollGestureAt = 0
      const list = assistantV2ListEl()
      if (list) assistantV2SetScrollTop(list, Number(list.scrollHeight) || 0)
      assistantV2SyncJumpPill(list)
    }
