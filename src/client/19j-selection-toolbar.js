    /* ───────────────────────── 选中文字浮动工具条 ───────────────────────── */

    /**
     * 在正文里选中 ≥2 个字，工具条就出现在选区上方：在选区末尾插入文献引用。
     * 正文是整章一个 textarea，选区偏移就是 draft 的全局偏移；工具条挂在 document.body 上，
     * 位置用镜像测量（caretCoords）跟随选区；滚动 / 缩放时重新定位。
     */
    /** 用户按 Esc 明确收起过的那一段选区：选区不变就不再弹出来，换一段选区才会重新出现。 */

    function selKeyOf(sel) {
      return `${sel.chapterId}:${sel.start}:${sel.end}:${sel.text.length}`
    }

    function closeSelToolbar() {
      if (S.transient.selBarOff) { S.transient.selBarOff(); S.transient.selBarOff = null }
      if (S.transient.selBarEl) { S.transient.selBarEl.remove(); S.transient.selBarEl = null }
      hideRichSelectionBar()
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
    }

    /** 文本面（textarea 回退）选区变化：同步 caret / sel，并刷新选区工具条。正文视图与论文视图共用。 */
    function trackDraftSelection(chapterId, ta) {
      const s = ta.selectionStart
      const e = ta.selectionEnd
      S.transient.caret = { chapterId, start: s, end: e }
      if (e > s) S.transient.sel = { chapterId, start: s, end: e, text: ta.value.slice(s, e), draft: ta.value }
      else S.transient.sel = null
      updateReviseBtn()
    }

    /** 选区变化 / 分区重绘之后调用：满足条件就显示（或就地重定位）工具条，否则收起。 */
    function updateReviseBtn() {
      if (!rootEl || disposed || !selToolbarOk()) { closeSelToolbar(); return }
      const sel = S.transient.sel
      const key = selKeyOf(sel)
      if (S.transient.selBarDismissed === key) { closeSelToolbar(); return }
      if (S.transient.selBarEl && S.transient.selBarEl.dataset.sel === key) { positionSelToolbar(); return }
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
      S.transient.selBarEl = bar
      const reposition = () => positionSelToolbar()
      const outside = e => { if (!bar.contains(e.target) && e.target !== ta) closeSelToolbar() }
      // Esc 收起工具条，并把焦点与选区还给正文。
      const onEsc = e => {
        if (e.key !== 'Escape' || e.isComposing) return
        e.preventDefault()
        S.transient.selBarDismissed = selKeyOf(sel)
        closeSelToolbar()
        try { ta.focus(); ta.setSelectionRange(sel.start, sel.end) } catch { /* ignore */ }
      }
      window.addEventListener('scroll', reposition, true)
      window.addEventListener('resize', reposition)
      document.addEventListener('mousedown', outside, true)
      document.addEventListener('keydown', onEsc)
      S.transient.selBarOff = () => {
        window.removeEventListener('scroll', reposition, true)
        window.removeEventListener('resize', reposition)
        document.removeEventListener('mousedown', outside, true)
        document.removeEventListener('keydown', onEsc)
      }
      positionSelToolbar()
    }

    function positionSelToolbar() {
      const bar = S.transient.selBarEl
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

    /* ───────────── 富文本正文（ProseMirror）选区浮条：注释 / 引用 / 润色 / 修订 ───────────── */


    /** 当前视图里的富文本选区 → { chapterId, start, end, text, draft, view, handle, from, to }；没有选区返回 null。 */
    function currentRichSelection() {
      if (typeof S.transient.richChapterEditors === 'undefined') return null
      let hit = currentDraftRoot()
      const bodyMode = S.ui.mode === 'body'
      // 全文视图：以实际聚焦的正文节为准（滚动懒挂载时可能与 active 节点不同）
      if (bodyMode) {
        const activeId = bodyActiveId()
        const bodyHit = activeId ? findChapter(S.data.outline || [], activeId) : null
        if (bodyHit) hit = bodyHit
      }
      const selected = hit ? hit.node : null
      if (!selected || !selected.id) return null
      let chapter = selected
      let entry = null
      if (bodyMode) {
        entry = S.transient.richChapterEditors.get(selected.id)
        if (!entry && typeof S.transient.activeRichBodyId !== 'undefined' && S.transient.activeRichBodyId) entry = S.transient.richChapterEditors.get(S.transient.activeRichBodyId)
        if (entry && entry.chapter) chapter = entry.chapter
        if (!entry || entry.mode !== 'body' || !entry.handle || !entry.handle.view) return null
      } else {
        // 章节页选中上级节点时编辑区显示的是整棵子树：选区要落在当前聚焦的那个子节点编辑器上
        if (selected.children && selected.children.length) {
          entry = activeChapterSubtreeEntry(selected)
          if (entry && entry.chapter) chapter = entry.chapter
        }
        if (!entry) entry = S.transient.richChapterEditors.get(chapter.id)
        if (!entry || entry.mode === 'body' || !entry.handle || !entry.handle.view) return null
      }
      const view = entry.handle.view
      let sel = null
      try { sel = view.state.selection } catch { sel = null }
      if (!sel || sel.empty) return null
      let text = ''
      try { text = view.state.doc.textBetween(sel.from, sel.to, '\n') } catch { text = '' }
      if (!text || !text.trim()) return null
      const draft = String(chapter.draft || '')
      let from = sel.from, to = sel.to, matched = text, start = draft.indexOf(matched)
      if (start < 0) {
        // 选段跨块或夹了行内标记时，退一步用其中最长的单行来定位
        const line = text.split('\n').map(x => x.trim()).filter(x => x.length >= 2).sort((a, b) => b.length - a.length)[0]
        if (!line) return null
        start = draft.indexOf(line)
        if (start < 0) return null
        matched = line
      }
      let rect = null
      try {
        const a = view.coordsAtPos(sel.from)
        const b = view.coordsAtPos(sel.to)
        rect = { top: Math.min(a.top, b.top), bottom: Math.max(a.bottom, b.bottom), left: Math.min(a.left, b.left), right: Math.max(a.right, b.right) }
      } catch { rect = null }
      return { chapterId: chapter.id, start, end: start + matched.length, text: matched, draft, view, handle: entry.handle, from, to, rect }
    }

    /** 编辑器失焦：若当前是修订要求输入框（焦点移到浮条输入框），保留；否则收起选区浮条。 */
    function onRichEditorBlur() {
      if (S.transient.richSelBarPrompt && S.transient.richSelBarEl) return
      hideRichSelectionBar()
    }

    function hideRichSelectionBar() {
      if (S.transient.richSelBarOff) { try { S.transient.richSelBarOff() } catch { /* ignore */ } S.transient.richSelBarOff = null }
      if (S.transient.richSelBarEl) { try { S.transient.richSelBarEl.remove() } catch { /* ignore */ } S.transient.richSelBarEl = null }
      S.transient.richSelBarSel = null
      S.transient.richSelBarPrompt = false
    }

    /** 选区变化 / 编辑器获得焦点后调用：有非空选区就显示（或重建）浮条，否则收起。 */
    function syncRichSelectionBar() {
      // 正在输入修订要求时焦点已移入浮条里的输入框，编辑器选区事件不应把输入框关掉
      if (S.transient.richSelBarPrompt && S.transient.richSelBarEl) return
      if (S.transient.preview && S.transient.preview.streaming) { hideRichSelectionBar(); return }
      const sel = currentRichSelection()
      if (!sel) { hideRichSelectionBar(); return }
      if (S.transient.richSelBarEl && S.transient.richSelBarSel && !S.transient.richSelBarPrompt && selKeyOf(S.transient.richSelBarSel) === selKeyOf(sel)) { positionRichSelBar(); return }
      buildRichSelBar(sel)
    }

    function richSelBarAnchorRect(sel) {
      if (sel && sel.rect) return sel.rect
      try {
        const sel2 = currentRichSelection()
        if (sel2 && sel2.rect) return sel2.rect
      } catch { /* ignore */ }
      return null
    }

    function openRevisePrompt(sel) {
      if (!sel) return
      hideRichSelectionBar()
      const key = selKeyOf(sel)
      const input = h('input', {
        class: 'wd-input wd-selbar-input', type: 'text',
        placeholder: '修订要求：例如 更凝练，保留原意与术语', 'aria-label': 'AI 修订要求',
      })
      const bar = h('div', { class: 'wd-selbar prompt wd-rich-selbar', role: 'dialog', 'aria-label': 'AI 修订', dataset: { sel: key } },
        ic('spark', 13),
        input,
        h('button', { class: 'wd-btn wd-btn-sm', type: 'button', onClick: () => { hideRichSelectionBar(); try { sel.view && sel.view.focus() } catch { /* ignore */ } } }, '取消'),
        h('button', { class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', onClick: submit }, '开始修订'),
      )
      function submit() {
        const v = String(input.value || '').trim()
        if (!v) { try { toast('请填写修改要求', 'warn') } catch { /* ignore */ } try { input.focus() } catch { /* ignore */ } return }
        const snapshot = { chapterId: sel.chapterId, start: sel.start, end: sel.end, text: sel.text, draft: sel.draft }
        hideRichSelectionBar()
        S.transient.sel = snapshot
        reviseSelection('revise', { sel: snapshot, instruction: v })
      }
      input.addEventListener('keydown', e => {
        if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); e.stopPropagation(); submit() }
        else if (e.key === 'Escape' && !e.isComposing) { e.preventDefault(); e.stopPropagation(); hideRichSelectionBar() }
      })
      document.body.appendChild(bar)
      S.transient.richSelBarEl = bar
      S.transient.richSelBarSel = sel
      S.transient.richSelBarPrompt = true
      positionRichSelBar()
      const offResize = () => hideRichSelectionBar()
      window.addEventListener('resize', offResize)
      S.transient.richSelBarOff = () => window.removeEventListener('resize', offResize)
      setTimeout(() => { try { input.focus() } catch { /* ignore */ } }, 0)
    }

    function buildRichSelBar(sel) {
      hideRichSelectionBar()
      const key = selKeyOf(sel)
      const bar = h('div', { class: 'wd-selbar wd-rich-selbar', role: 'toolbar', 'aria-label': '选区操作：注释 / 引用 / 润色 / AI 改写', dataset: { sel: key } })
      // 点浮条不丢正文选区
      bar.addEventListener('mousedown', e => { if (e.target && e.target.tagName !== 'INPUT') e.preventDefault() })
      const snapshot = () => ({ chapterId: sel.chapterId, start: sel.start, end: sel.end, text: sel.text, draft: sel.draft, rect: sel.rect })
      const runRevise = mode => {
        S.transient.sel = snapshot()
        const p = reviseSelection(mode, { sel: snapshot() })
        if (S.transient.preview && S.transient.preview.streaming) hideRichSelectionBar()
        return p
      }
      const runPreset = preset => {
        const selSnap = snapshot()
        S.transient.sel = selSnap
        const p = reviseSelection('revise', { sel: selSnap, preset })
        if (S.transient.preview && S.transient.preview.streaming) hideRichSelectionBar()
        return p
      }
      const selNodeHit = findChapter(S.data.outline || [], sel.chapterId)
      const selNode = selNodeHit ? selNodeHit.node : (currentDraftRoot() ? currentDraftRoot().node : null)
      appendChildren(bar, [
        h('span', { class: 'wd-selbar-count', title: `已选「${sel.text.replace(/\s+/g, ' ').trim().slice(0, 24)}…」` }, `已选 ${countWords(sel.text)} 字`),
        h('button', { class: 'wd-btn wd-btn-sm', type: 'button', title: '在选区末尾插入注释标记，并打开注释卡片', onClick: () => { try { createRichChapterComment(sel.handle, selNode, bar) } catch (e) { toast('插入注释失败：' + (e && e.message ? e.message : '未知错误'), 'err') } } }, ic('comment', 13), '注释'),
        h('button', { class: 'wd-btn wd-btn-sm', type: 'button', title: '为选中的文字插入或编辑文献引用', onClick: () => { try { openRichReferencePicker(bar, sel.handle, selNode) } catch (e) { toast('插入引用失败：' + (e && e.message ? e.message : '未知错误'), 'err') } } }, ic('book', 13), '引用'),
        h('span', { class: 'wd-selbar-sep', 'aria-hidden': 'true' }),
        h('button', { class: 'wd-btn wd-btn-sm', type: 'button', title: 'AI 润色选段：只改表达、不改原意（生成后先预览再应用）', onClick: () => runRevise('polish') }, ic('spark', 13), '润色'),
        h('button', {
          class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', title: 'AI 改写选段（生成后先预览再应用）',
          'aria-haspopup': 'menu', 'aria-label': 'AI 改写',
          onClick: e => {
            const menu = [
              { label: '按要求修订…', hint: '输入具体要求，如 保留术语、语气更克制', onClick: () => { try { reviseSelection('revise', { sel: snapshot(), instruction: '' }) } catch (err) { toast('修订失败：' + (err && err.message ? err.message : '未知错误'), 'err') } } },
              { divider: true },
            ]
            for (const key of ['academic', 'concise', 'expand', 'argue', 'flow']) {
              const item = AI_REVISE_PRESETS[key]
              if (item) menu.push({ label: item.label, hint: '生成后先预览再应用', onClick: () => runPreset(key) })
            }
            openMenu(e.currentTarget, menu)
          },
        }, ic('spark', 13), 'AI 改写', ic('down', 11)),
      ])
      document.body.appendChild(bar)
      S.transient.richSelBarEl = bar
      S.transient.richSelBarSel = sel
      S.transient.richSelBarPrompt = false
      positionRichSelBar()
      const offScroll = () => hideRichSelectionBar()
      window.addEventListener('scroll', offScroll, true)
      window.addEventListener('resize', offScroll)
      S.transient.richSelBarOff = () => {
        window.removeEventListener('scroll', offScroll, true)
        window.removeEventListener('resize', offScroll)
      }
    }

    function positionRichSelBar() {
      const bar = S.transient.richSelBarEl
      if (!bar || !S.transient.richSelBarSel) return
      const rect = richSelBarAnchorRect(S.transient.richSelBarSel)
      if (!rect) { hideRichSelectionBar(); return }
      const bw = bar.offsetWidth || 320
      const bh = bar.offsetHeight || 36
      let top = rect.top - bh - 8
      if (top < 8) top = rect.bottom + 8
      let left = (rect.left + rect.right) / 2 - bw / 2
      left = Math.max(8, Math.min(left, (window.innerWidth || 1440) - bw - 8))
      bar.style.left = `${Math.round(left)}px`
      bar.style.top = `${Math.round(top)}px`
    }

