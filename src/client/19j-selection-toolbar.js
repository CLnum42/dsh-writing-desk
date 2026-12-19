    /* ───────────────────────── 选中文字浮动工具条 ───────────────────────── */

    /**
     * 在正文里选中 ≥2 个字，工具条就出现在选区上方：在选区末尾插入文献引用。
     * 正文是整章一个 textarea，选区偏移就是 draft 的全局偏移；工具条挂在 document.body 上，
     * 位置用镜像测量（caretCoords）跟随选区；滚动 / 缩放时重新定位。
     */
    let selBarEl = null
    let selBarOff = null
    /** 用户按 Esc 明确收起过的那一段选区：选区不变就不再弹出来，换一段选区才会重新出现。 */
    let selBarDismissed = ''

    function selKeyOf(sel) {
      return `${sel.chapterId}:${sel.start}:${sel.end}:${sel.text.length}`
    }

    function closeSelToolbar() {
      if (selBarOff) { selBarOff(); selBarOff = null }
      if (selBarEl) { selBarEl.remove(); selBarEl = null }
    }

    /** 选区所在的正文编辑面（写作态才有；规划态或换了章节返回 null）。 */
    function selTextarea(sel) {
      if (!sel || !rootEl) return null
      return draftTextareaOf(sel.chapterId)
    }

    function selToolbarOk() {
      const sel = S.transient.sel
      return !!(sel && sel.chapterId === S.ui.selectedChapterId && sel.text && sel.text.trim().length >= 2)
        && !!selTextarea(sel)
        && !(S.transient.preview && S.transient.preview.streaming)
        && !(S.transient.run && S.transient.run.running)
    }

    /** 选区变化 / 分区重绘之后调用：满足条件就显示（或就地重定位）工具条，否则收起。 */
    function updateReviseBtn() {
      if (!rootEl || disposed || !selToolbarOk()) { closeSelToolbar(); return }
      const sel = S.transient.sel
      const key = selKeyOf(sel)
      if (selBarDismissed === key) { closeSelToolbar(); return }
      if (selBarEl && selBarEl.dataset.sel === key) { positionSelToolbar(); return }
      buildSelToolbar(sel)
    }

    function buildSelToolbar(sel) {
      closeSelToolbar()
      const ta = selTextarea(sel)
      if (!ta) return
      const keepSel = e => e.preventDefault()   // 按钮不抢走正文的焦点与选区
      const bar = h('div', {
        class: 'wd-selbar',
        role: 'toolbar', 'aria-label': '对选中文字的操作',
        dataset: { sel: selKeyOf(sel), mode: 'idle' },
      })
      bar.appendChild(h('button', {
        class: 'wd-btn wd-btn-sm', type: 'button', title: '在选区末尾插入注释标记，并在右栏撰写脚注 / 尾注内容（不改动选中的文字）',
        onMousedown: keepSel,
        onClick: () => {
          closeSelToolbar()
          const snap = { chapterId: sel.chapterId, start: sel.start, end: sel.end, text: sel.text }
          createCommentFromSelection(snap)
        },
      }, ic('comment', 13), '注释'))
      bar.appendChild(h('button', {
        class: 'wd-btn wd-btn-sm', type: 'button', title: '在选区末尾插入文献引用（不改动选中的文字）',
        onMousedown: keepSel,
        onClick: () => {
          closeSelToolbar()
          try { ta.focus(); ta.setSelectionRange(sel.end, sel.end) } catch { /* ignore */ }
          openCitePickerAtCaret()
        },
      }, ic('link', 13), '引用'))
      bar.appendChild(h('span', { class: 'wd-selbar-count' }, `${sel.text.length} 字`))
      document.body.appendChild(bar)
      selBarEl = bar
      const reposition = () => positionSelToolbar()
      const outside = e => { if (!bar.contains(e.target) && e.target !== ta) closeSelToolbar() }
      // Esc 收起工具条，并把焦点与选区还给正文。
      const onEsc = e => {
        if (e.key !== 'Escape') return
        e.preventDefault()
        selBarDismissed = selKeyOf(sel)
        closeSelToolbar()
        try { ta.focus(); ta.setSelectionRange(sel.start, sel.end) } catch { /* ignore */ }
      }
      window.addEventListener('scroll', reposition, true)
      window.addEventListener('resize', reposition)
      document.addEventListener('mousedown', outside, true)
      document.addEventListener('keydown', onEsc)
      selBarOff = () => {
        window.removeEventListener('scroll', reposition, true)
        window.removeEventListener('resize', reposition)
        document.removeEventListener('mousedown', outside, true)
        document.removeEventListener('keydown', onEsc)
      }
      positionSelToolbar()
    }

    function positionSelToolbar() {
      const bar = selBarEl
      const sel = S.transient.sel
      const ta = sel ? selTextarea(sel) : null
      if (!bar || !sel || !ta) { closeSelToolbar(); return }
      const rect = ta.getBoundingClientRect()
      const c = caretCoords(ta, Math.max(0, sel.start))
      const bw = bar.offsetWidth || 200
      const bh = bar.offsetHeight || 32
      const lineTop = rect.top + c.top - ta.scrollTop
      let top = lineTop - bh - 8
      if (top < 8) top = lineTop + c.height + 8
      const left = Math.max(8, Math.min(rect.left + c.left, window.innerWidth - bw - 8))
      bar.style.left = `${Math.round(left)}px`
      bar.style.top = `${Math.round(top)}px`
      // 选区已滚出正文可视区时隐藏，避免工具条悬在半空
      bar.style.visibility = lineTop > rect.top - 4 && lineTop < rect.bottom + 4 ? 'visible' : 'hidden'
    }
