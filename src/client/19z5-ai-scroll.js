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

    /** 列表里可作跨视图阅读锚点的条目（消息 / 成果卡 / 流式占位；跳过「跳到最新」按钮与回执细行）。
     *  key 用消息 / 成果卡 id，无 id 的旧消息退化为同类顺序号，保证全屏与侧栏两个列表能对上同一条。 */
    function assistantV2AnchorCandidates(list) {
      const kids = list && list.children ? Array.from(list.children) : []
      const out = []
      let msgOrd = 0
      for (const el of kids) {
        if (!el || el.nodeType !== 1) continue
        const cls = el.classList
        if (cls && cls.contains('wd-aw-st-jump')) continue
        const d = el.dataset || {}
        if (d.awLiveMsg) { out.push({ el, key: 'live' }); msgOrd++; continue }
        if (cls && cls.contains('wd-aw-msg')) {
          const key = d.awMsg ? 'msg:' + d.awMsg : 'msg#' + msgOrd
          out.push({ el, key })
          msgOrd++
          continue
        }
        if (d.awArtifact) { out.push({ el, key: 'art:' + d.awArtifact }); continue }
      }
      return out
    }

    /** 消息 / 成果卡内部的段落级块（p / li / 标题 / 代码块 / 引用 / 表格单元 / 折叠行；纯文本消息退到正文框）。
     *  长回答在不同栏宽下每个块的高度差别很大，必须锚在段 / 列表项上，只锚整条消息会落到同一大段回答的另一处。 */
    function assistantV2AnchorBlocks(scope) {
      const tags = { P: 1, LI: 1, H1: 1, H2: 1, H3: 1, H4: 1, H5: 1, H6: 1, PRE: 1, BLOCKQUOTE: 1, TD: 1, TH: 1, SUMMARY: 1 }
      const out = []
      const walk = el => {
        if (!el || !el.children) return
        for (const c of Array.from(el.children)) {
          if (!c || c.nodeType !== 1) continue
          const tag = String(c.tagName || '').toUpperCase()
          if (tags[tag]) out.push(c)
          walk(c)
        }
      }
      walk(scope)
      if (!out.length) {
        const textBox = scope && scope.querySelector ? scope.querySelector('.wd-aw-text') : null
        if (textBox) out.push(textBox)
      }
      return out
    }

    function assistantV2BlockSig(el) {
      const tag = String(el && el.tagName || '').toLowerCase()
      const text = String(el && el.textContent || '').replace(/\s+/g, ' ').trim()
      return tag + '|' + text.length + '|' + text.slice(0, 120)
    }

    /** 在条目内部找视口顶边所在的段 / 列表项（取包含顶边且最矮的那个，避免选中包住整条回答的父节点）；不在任何块内就取下一块。 */
    function assistantV2PickAnchorBlock(scope, baseTop) {
      const blocks = assistantV2AnchorBlocks(scope)
      if (!blocks.length) return null
      let cover = null
      let coverH = Infinity
      let next = null
      for (let i = 0; i < blocks.length; i++) {
        const el = blocks[i]
        if (typeof el.getBoundingClientRect !== 'function') continue
        const r = el.getBoundingClientRect()
        const t = Number(r.top) || 0
        const b = Number(r.bottom) || 0
        const h = b - t
        if (!(h > 0.5)) continue
        if (t <= baseTop + 1 && b > baseTop + 1) {
          if (h < coverH) { cover = { el, idx: i, top: t, height: h }; coverH = h }
        } else if (!next && b > baseTop + 1) {
          next = { el, idx: i, top: t }
        }
      }
      return cover || next
    }

    /** 视图切换前抓阅读现场：贴着底就记「贴底」，否则记当前视口顶边所在的段落 / 列表项（连同所属消息 key）与相对列表顶部的偏移。
     *  同时带上滚动比例作为目标条目找不到时的兜底。只读不写，返回纯数据。 */
    function assistantV2CaptureScrollAnchor(list) {
      const st = assistantV2State
      if (!list) return null
      const sh = Number(list.scrollHeight) || 0
      const ch = Number(list.clientHeight) || 0
      const top = Number(list.scrollTop) || 0
      const max = Math.max(0, sh - ch)
      const ratio = max > 0 ? Math.max(0, Math.min(1, top / max)) : 1
      if (st.liveStick !== false) return { kind: 'bottom', ratio }
      const candidates = assistantV2AnchorCandidates(list)
      const listRect = typeof list.getBoundingClientRect === 'function' ? list.getBoundingClientRect() : null
      const baseTop = listRect ? (Number(listRect.top) || 0) : 0
      if (candidates.length && ch > 0) {
        let hit = null
        for (const c of candidates) {
          if (typeof c.el.getBoundingClientRect !== 'function') continue
          const r = c.el.getBoundingClientRect()
          if ((Number(r.bottom) || 0) > baseTop + 1) { hit = { c, r }; break }
        }
        if (!hit) {
          const last = candidates[candidates.length - 1]
          if (last && typeof last.el.getBoundingClientRect === 'function') hit = { c: last, r: last.el.getBoundingClientRect() }
        }
        if (hit) {
          const anchor = { kind: 'item', key: hit.c.key, offset: (Number(hit.r.top) || 0) - baseTop, ratio }
          const block = assistantV2PickAnchorBlock(hit.c.el, baseTop)
          if (block) {
            anchor.blockIdx = block.idx
            anchor.blockSig = assistantV2BlockSig(block.el)
            anchor.offset = block.top - baseTop
            // 视口顶边落在块内时记「块内进度」：宽窄栏段落高度不同，按比例还原同一段文字比按固定像素更准
            anchor.blockFrac = block.height > 0 ? Math.max(0, Math.min(1, (baseTop - block.top) / block.height)) : 0
          }
          return anchor
        }
      }
      return { kind: 'ratio', ratio }
    }

    /** 视图切换前把当前列表的阅读现场暂存到状态里（没有列表 / 无状态时不写）。 */
    function assistantV2StashScrollAnchor(list) {
      const anchor = assistantV2CaptureScrollAnchor(list || assistantV2ListEl())
      if (anchor) assistantV2State.pendingScrollAnchor = anchor
      return !!anchor
    }

    /** 新视图挂载后按锚点还原：贴底仍贴底；否则把同一条消息 / 成果卡放回视口里的同一相对位置，
     *  窄侧栏 ↔ 宽中栏换行高度变了也不会跳到别的段落。目标不在（换了会话 / 条目被删）时退回滚动比例。 */
    function assistantV2ApplyScrollAnchor(list, anchor) {
      const st = assistantV2State
      if (!anchor || !list) return
      if (anchor.kind === 'bottom') {
        st.liveStick = true
        assistantV2SetScrollTop(list, Number(list.scrollHeight) || 0)
        return
      }
      st.liveStick = false
      if (anchor.kind === 'item') {
        const hit = assistantV2AnchorCandidates(list).find(x => x.key === anchor.key)
        if (hit && typeof hit.el.getBoundingClientRect === 'function' && typeof list.getBoundingClientRect === 'function') {
          let target = hit.el
          if (anchor.blockIdx != null || anchor.blockSig) {
            const blocks = assistantV2AnchorBlocks(hit.el)
            let bEl = null
            if (Number.isInteger(anchor.blockIdx) && blocks[anchor.blockIdx] && assistantV2BlockSig(blocks[anchor.blockIdx]) === anchor.blockSig) bEl = blocks[anchor.blockIdx]
            if (!bEl && anchor.blockSig) bEl = blocks.find(b => assistantV2BlockSig(b) === anchor.blockSig) || null
            if (!bEl && Number.isInteger(anchor.blockIdx) && blocks[anchor.blockIdx]) bEl = blocks[anchor.blockIdx]
            if (bEl) target = bEl
          }
          const lr = list.getBoundingClientRect()
          const r = target.getBoundingClientRect()
          const pos = (Number(r.top) || 0) - (Number(lr.top) || 0) + (Number(list.scrollTop) || 0)
          const bh = (Number(r.bottom) || 0) - (Number(r.top) || 0)
          const offset = anchor.blockFrac > 0 && bh > 0 ? -(anchor.blockFrac * bh) : (Number(anchor.offset) || 0)
          assistantV2SetScrollTop(list, pos - offset)
          return
        }
      }
      const max = Math.max(0, (Number(list.scrollHeight) || 0) - (Number(list.clientHeight) || 0))
      assistantV2SetScrollTop(list, max * (Number(anchor.ratio) || 0))
    }

    /** 整树重绘后的定位：有切换视图暂存的阅读锚点先按锚点还原；否则流式中且还贴着底就到底，再否则回到上一帧停的位置。 */
    function assistantV2PositionList(list) {
      const st = assistantV2State
      if (!list) return
      const anchor = st.pendingScrollAnchor
      if (anchor) {
        st.pendingScrollAnchor = null
        assistantV2ApplyScrollAnchor(list, anchor)
        assistantV2SyncJumpPill(list)
        return
      }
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
      // 滚动事件里每帧都会调：按钮是列表最后一个子节点，优先 O(1) 取并缓存，避免在长对话里反复 querySelector 扫整棵 DOM。
      let pill = list && list._wdJumpPill
      if (!pill || pill.parentElement !== list) {
        const last = list && list.lastElementChild
        pill = last && last.classList && last.classList.contains('wd-aw-st-jump')
          ? last
          : (list && list.querySelector ? list.querySelector('.wd-aw-st-jump') : null)
        if (list) list._wdJumpPill = pill || null
      }
      if (!pill) return
      const on = assistantV2State.liveStick === false
      if (!pill.classList) return
      // 状态没变就不写 class，避免滚动中每个事件都触发一次样式重算。
      if (!!pill.classList.contains('is-on') !== on) pill.classList.toggle('is-on', on)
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
