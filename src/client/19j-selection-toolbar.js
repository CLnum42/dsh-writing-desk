    /* ───────────────────────── 选中文字浮动工具条 ───────────────────────── */

    /**
     * 在正文里选中 ≥2 个字，工具条就出现在选区上方：润色 / 修订… / 引用。
     * 「修订」不再要求先去别处填「AI 指示」——点它就地在工具条里输入修改要求（Enter 提交、Esc 返回）。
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
      const ta = rootEl.querySelector('.wd-draft')
      return ta && currentPaper.chapterId === sel.chapterId ? ta : null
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
      buildSelToolbar(sel, 'idle')
    }

    /** 没有填写修改要求时由 reviseSelection 调用：直接就地弹出输入框，而不是提示去填一个看不见的框。 */
    function openRevisePrompt(sel) {
      if (!sel || !selToolbarOk()) return
      selBarDismissed = ''
      buildSelToolbar(sel, 'prompt')
    }

    function buildSelToolbar(sel, mode) {
      closeSelToolbar()
      const ta = selTextarea(sel)
      if (!ta) return
      const keepSel = e => e.preventDefault()   // 按钮不抢走正文的焦点与选区
      const bar = h('div', {
        class: 'wd-selbar' + (mode === 'prompt' ? ' prompt' : ''),
        role: 'toolbar', 'aria-label': '对选中文字的操作',
        dataset: { sel: selKeyOf(sel), mode },
      })
      if (mode === 'prompt') {
        const input = h('input', {
          class: 'wd-input wd-selbar-input', type: 'text',
          placeholder: '怎么改？例如：更简洁、改为学术语气、补充例证',
          'aria-label': '修改要求',
        })
        const submit = () => {
          const instruction = input.value.trim()
          if (!instruction) { input.focus(); return }
          closeSelToolbar()
          reviseSelection('revise', { sel, instruction })
        }
        input.addEventListener('keydown', e => {
          if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); submit() }
          else if (e.key === 'Escape') {
            e.preventDefault(); e.stopPropagation()
            buildSelToolbar(sel, 'idle')
            // 退回按钮态后把焦点交给第一个按钮，键盘用户可以继续操作
            try { const b = selBarEl && selBarEl.querySelector('button'); if (b) b.focus() } catch { /* ignore */ }
          }
        })
        bar.appendChild(ic('pen', 13))
        bar.appendChild(input)
        bar.appendChild(h('button', { class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', onClick: submit }, '改写'))
        bar.appendChild(h('button', { class: 'wd-btn wd-btn-sm', type: 'button', onClick: () => buildSelToolbar(sel, 'idle') }, '取消'))
        setTimeout(() => { try { input.focus() } catch { /* ignore */ } }, 0)
      } else {
        bar.appendChild(h('button', {
          class: 'wd-btn wd-btn-sm', type: 'button', title: '只做润色，不改变原意（不需要填写要求）',
          onMousedown: keepSel,
          onClick: () => { closeSelToolbar(); reviseSelection('polish', { sel }) },
        }, ic('spark', 13), '润色'))
        bar.appendChild(h('button', {
          class: 'wd-btn wd-btn-sm', type: 'button', title: '告诉 AI 怎么改这一段',
          onMousedown: keepSel,
          onClick: () => buildSelToolbar(sel, 'prompt'),
        }, ic('pen', 13), '修订…'))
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
      }
      document.body.appendChild(bar)
      selBarEl = bar
      const reposition = () => positionSelToolbar()
      const outside = e => { if (!bar.contains(e.target) && e.target !== ta) closeSelToolbar() }
      // Esc 收起工具条，并把焦点与选区还给正文。挂在冒泡阶段：输入框里的 Esc 先由输入框处理（退回按钮态），
      // 不会把整条工具条关掉；焦点在别处（正文、按钮）时按 Esc 才会整体收起。
      const onEsc = e => {
        if (e.key !== 'Escape') return
        e.preventDefault()
        // 记下这段选区：还原选区会再触发一次 selectionchange，不能让工具条借机重新弹出来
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
