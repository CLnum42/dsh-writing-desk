    /* ───────────────────────── 选中文字浮动工具条 ───────────────────────── */

    /**
     * 在正文里选中 ≥2 个字，工具条就出现在选区上方：在选区末尾插入文献引用。
     * 正文是整章一个 textarea，选区偏移就是 draft 的全局偏移；工具条挂在 document.body 上，
     * 位置用镜像测量（caretCoords）跟随选区；滚动 / 缩放时重新定位。
     */
    /** 用户按 Esc 明确收起过的那一段选区：选区不变就不再弹出来，换一段选区才会重新出现。 */

    function selKeyOf(sel) {
      const owner = sel.chapterId || `${sel.sourceKind || ''}:${sel.targetId || ''}`
      return `${owner}:${sel.start}:${sel.end}:${sel.text.length}`
    }

    /** 富文本选区额外带上 ProseMirror 的 from / to：同一段里重复出现的词（如多个“研究”）是可区分的位置，不能当成同一处选区。 */
    function richSelKeyOf(sel) {
      const from = sel && typeof sel.from === 'number' ? sel.from : ''
      const to = sel && typeof sel.to === 'number' ? sel.to : ''
      return `${selKeyOf(sel)}:${from}:${to}`
    }

    function rectFromCoordsPair(a, b) {
      if (!a || !b) return null
      return {
        top: Math.min(a.top, b.top), bottom: Math.max(a.bottom, b.bottom),
        left: Math.min(a.left, b.left), right: Math.max(a.right, b.right),
      }
    }

    /**
     * ProseMirror 选区 → Markdown 原文区间：优先用共享 mapper 精确处理重复词、加粗 / 引用 / 笔记链接等行内标记；
     * 源文本与编辑器暂不同步时退回按出现次序定位纯文本，但不再把多段选区悄悄缩成其中一行。
     */
    function richMatchInDraft(draft, view, from, text) {
      const doc = view && view.state && view.state.doc
      let beforePlain = ''
      let fullPlain
      if (doc && typeof doc.textBetween === 'function') {
        try { beforePlain = String(doc.textBetween(0, from, '\n')) } catch { beforePlain = '' }
        try {
          const size = doc.content && typeof doc.content.size === 'number' ? doc.content.size : null
          if (size != null) fullPlain = String(doc.textBetween(0, size, '\n'))
        } catch { fullPlain = undefined }
      }
      try {
        const mapped = locateRichSelectionInMarkdown(draft, beforePlain, text, fullPlain)
        if (mapped) return { start: mapped.start, end: mapped.end, matched: mapped.quote }
      } catch { /* 退回纯文本定位 */ }
      let start = richMatchStartInDraft(draft, view, from, text)
      if (start >= 0) return { start, end: start + text.length, matched: text }
      const lines = String(text || '').split('\n').map(x => x.trim()).filter(x => x.length >= 2)
      // 只有单行选区才允许按整行回退；跨段选区匹配失败时宁可不显示工具条，也不静默缩小选区。
      if (lines.length === 1) {
        start = richMatchStartInDraft(draft, view, from, lines[0])
        if (start >= 0) return { start, end: start + lines[0].length, matched: lines[0] }
      }
      return null
    }

    /** 重复文本按「选区前文里第几次出现」映射回 draft 偏移，避免 indexOf 永远落到第一次出现。 */
    function richMatchStartInDraft(draft, view, from, matched) {
      const starts = []
      let k = 0
      while ((k = draft.indexOf(matched, k)) >= 0) { starts.push(k); k += matched.length }
      if (!starts.length) return -1
      if (starts.length === 1) return starts[0]
      let ordinal = 0
      try {
        const before = view && view.state && view.state.doc && typeof view.state.doc.textBetween === 'function'
          ? String(view.state.doc.textBetween(0, from, '\n'))
          : ''
        let p = 0
        while ((p = before.indexOf(matched, p)) >= 0) { ordinal++; p += matched.length }
      } catch { ordinal = 0 }
      return starts[Math.min(ordinal, starts.length - 1)]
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
      { try { rememberWritingCaret(chapterId, { offset: e, pos: null, via: 'text' }) } catch { /* ignore */ } }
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
        role: 'toolbar', 'aria-label': tr('rich.actionsSelectedText'),
        dataset: { sel: selKeyOf(sel), mode: 'idle' },
      })
      bar.appendChild(h('button', {
        class: 'wd-btn wd-btn-sm', type: 'button', title: tr('rich.insertNoteMarkerEndSelection'),
        onMousedown: keepSel,
        onClick: () => {
          closeSelToolbar()
          const snap = { chapterId: sel.chapterId, start: sel.start, end: sel.end, text: sel.text }
          createCommentFromSelection(snap)
        },
      }, ic('comment', 13), tr('editor.notes')))
      bar.appendChild(h('button', {
        class: 'wd-btn wd-btn-sm', type: 'button', title: tr('rich.insertCitationEndSelectionSelected'),
        onMousedown: keepSel,
        onClick: () => {
          closeSelToolbar()
          try { ta.focus(); ta.setSelectionRange(sel.end, sel.end) } catch { /* ignore */ }
          openCitePickerAtCaret()
        },
      }, ic('link', 13), tr('lib.material.citations')))
      bar.appendChild(h('button', {
        class: 'wd-btn wd-btn-sm wd-aw-selask', type: 'button', title: tr('rich.sendSelectedTextAssistantAs'),
        onMousedown: keepSel, dataset: { awSelAsk: '1' },
        onClick: () => { closeSelToolbar(); try { askAssistantAboutSelection(sel) } catch (err) { toast(tr('rich.failedAddAssistant') + (err && err.message ? err.message : tr('settings.unknownError')), 'err') } },
      }, ic('spark', 13), tr('lib.detail.askAssistant')))
      bar.appendChild(h('span', { class: 'wd-selbar-count' }, (tr('rich.words', { v: (sel.text.length) }))))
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
      const from = sel.from, to = sel.to
      const found = richMatchInDraft(draft, view, from, text)
      if (!found) return null
      let rect = null
      try {
        rect = rectFromCoordsPair(view.coordsAtPos(sel.from), view.coordsAtPos(sel.to))
      } catch { rect = null }
      return { chapterId: chapter.id, sourceKind: 'chapter', targetId: chapter.id, start: found.start, end: found.end, text: found.matched, draft, view, handle: entry.handle, from, to, rect }
    }

    /** 把任意 ProseMirror 编辑器的当前选区换算成「原文里的选段」；定位不唯一时返回 null。 */
    function richSelFromView(view, sourceText, extra) {
      if (!view || !view.state) return null
      let pmSel = null
      try { pmSel = view.state.selection } catch { pmSel = null }
      if (!pmSel || pmSel.empty) return null
      let text = ''
      try { text = view.state.doc.textBetween(pmSel.from, pmSel.to, '\n') } catch { text = '' }
      if (!text || !text.trim()) return null
      const draft = String(sourceText || '')
      const found = richMatchInDraft(draft, view, pmSel.from, text)
      if (!found) return null
      let rect = null
      try { rect = rectFromCoordsPair(view.coordsAtPos(pmSel.from), view.coordsAtPos(pmSel.to)) } catch { rect = null }
      return { ...extra, start: found.start, end: found.end, text: found.matched, draft, view, from: pmSel.from, to: pmSel.to, rect }
    }

    /** 当前笔记详情富文本编辑器里的选区 → 选区对象（sourceKind:'note'）。 */
    function currentNoteRichSelection() {
      const st = S.transient.libDetailState
      if (!st || st.kind !== 'note' || !st.id || !st._richEditor || !st._richEditor.view) return null
      return richSelFromView(st._richEditor.view, st.content, { sourceKind: 'note', targetId: st.id })
    }

    /** 当前规划编辑器里的选区 → 选区对象（sourceKind:'plan'）；优先当前激活的那一个。 */
    function currentPlanRichSelection() {
      const map = S.transient.boardPlanEditors
      if (!map || typeof map.entries !== 'function') return null
      const list = []
      for (const e of map.values()) {
        if (e && e.handle && e.handle.view && e.handle.view.dom && e.handle.view.dom.isConnected) list.push(e)
      }
      list.sort((a, b) => {
        const ak = S.transient.boardActivePlanKey === boardPlanKey(a.context, a.nodeId) ? 0 : 1
        const bk = S.transient.boardActivePlanKey === boardPlanKey(b.context, b.nodeId) ? 0 : 1
        return ak - bk
      })
      for (const e of list) {
        const hit = findChapter(S.data.outline || [], e.nodeId)
        const sourceText = hit && hit.node ? String(hit.node.plan || '') : ''
        const sel = richSelFromView(e.handle.view, sourceText, { sourceKind: 'plan', targetId: e.nodeId, chapterId: e.nodeId })
        if (sel) return sel
      }
      return null
    }

    /** 任意编辑区的当前选区（笔记详情 / 章节正文 / 规划）。 */
    function currentAnyRichSelection() {
      return currentRichSelection() || currentNoteRichSelection() || currentPlanRichSelection()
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
      const sel = currentAnyRichSelection()
      if (!sel) { hideRichSelectionBar(); return }
      if (S.transient.richSelBarEl && S.transient.richSelBarSel && !S.transient.richSelBarPrompt && richSelKeyOf(S.transient.richSelBarSel) === richSelKeyOf(sel)) { positionRichSelBar(); return }
      buildRichSelBar(sel)
    }

    /** 浮条锚点始终取最新坐标：优先读编辑器当前真实选区，其次按保存的 PM 位置重新量，最后才回退到建条时的旧 rect。 */
    function richSelBarAnchorRect(sel) {
      if (!sel) return null
      try {
        const view = sel.view
        const liveSel = view && view.state && view.state.selection
        if (view && typeof view.coordsAtPos === 'function') {
          if (liveSel && !liveSel.empty && (typeof sel.from !== 'number' || (liveSel.from === sel.from && liveSel.to === sel.to))) {
            const r = rectFromCoordsPair(view.coordsAtPos(liveSel.from), view.coordsAtPos(liveSel.to))
            if (r) return r
          }
          if (typeof sel.from === 'number' && typeof sel.to === 'number') {
            const r = rectFromCoordsPair(view.coordsAtPos(sel.from), view.coordsAtPos(sel.to))
            if (r) return r
          }
        }
      } catch { /* ignore */ }
      try {
        const sel2 = currentRichSelection()
        if (sel2 && sel2.rect) return sel2.rect
      } catch { /* ignore */ }
      return sel.rect || null
    }

    function openRevisePrompt(sel) {
      if (!sel) return
      hideRichSelectionBar()
      const key = richSelKeyOf(sel)
      const input = h('input', {
        class: 'wd-input wd-selbar-input', type: 'text',
        placeholder: tr('rich.revisionBriefEGMore'), 'aria-label': tr('rich.aiRevisionBrief'),
      })
      const bar = h('div', { class: 'wd-selbar prompt wd-rich-selbar', role: 'dialog', 'aria-label': tr('rich.aiRevision'), dataset: { sel: key } },
        ic('spark', 13),
        input,
        h('button', { class: 'wd-btn wd-btn-sm', type: 'button', onClick: () => { hideRichSelectionBar(); try { sel.view && sel.view.focus() } catch { /* ignore */ } } }, tr('common.cancel')),
        h('button', { class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', onClick: submit }, tr('rich.startRevision')),
      )
      function submit() {
        const v = String(input.value || '').trim()
        if (!v) { try { toast(tr('rich.enterRevisionInstructions'), 'warn') } catch { /* ignore */ } try { input.focus() } catch { /* ignore */ } return }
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
      const key = richSelKeyOf(sel)
      const isChapter = sel.sourceKind !== 'note' && sel.sourceKind !== 'plan' && !!sel.chapterId
      const bar = h('div', { class: 'wd-selbar wd-rich-selbar', role: 'toolbar', 'aria-label': tr('rich.selectionActionsNoteCiteAI'), dataset: { sel: key } })
      // 点浮条不丢正文选区
      bar.addEventListener('mousedown', e => { if (e.target && e.target.tagName !== 'INPUT') e.preventDefault() })
      const selRect = () => { try { const r = bar.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height } } catch { return null } }
      const openAiw = (actionId, autoRun, rectOverride) => {
        const target = aiwTargetFromSelection(sel)
        if (!target) { toast(tr('rich.selectionLocationCannotBeDetermined'), 'warn'); return }
        const rect = rectOverride || richSelBarAnchorRect(sel) || selRect()
        const returnFocus = sel.view && sel.view.dom && typeof sel.view.dom.focus === 'function' ? sel.view.dom : null
        openAiWritingPanel(target, null, { ...(actionId ? { actionId } : {}), ...(rect ? { rect } : {}), returnFocus, autoRun: !!autoRun })
      }
      const selNodeHit = isChapter ? findChapter(S.data.outline || [], sel.chapterId) : null
      const selNode = selNodeHit ? selNodeHit.node : (isChapter && currentDraftRoot() ? currentDraftRoot().node : null)
      const nodes = [
        h('span', { class: 'wd-selbar-count', title: tr('editor.selectedPreviewTitle', { text: sel.text.replace(/\s+/g, ' ').trim().slice(0, 24) }) }, writingCountText('selectedCount', { n: countWords(sel.text) })),
      ]
      if (isChapter) {
        nodes.push(
          h('button', { class: 'wd-btn wd-btn-sm', type: 'button', title: tr('rich.insertNoteMarkerEndSelection2'), onClick: () => { try { createRichChapterComment(sel.handle, selNode, bar) } catch (e) { toast(tr('rich.failedInsertNote') + (e && e.message ? e.message : tr('settings.unknownError')), 'err') } } }, ic('comment', 13), tr('editor.notes')),
          h('button', { class: 'wd-btn wd-btn-sm', type: 'button', title: tr('rich.insertEditCitationSelectedText'), onClick: () => { try { openRichReferencePicker(bar, sel.handle, selNode) } catch (e) { toast(tr('rich.failedInsertCitation') + (e && e.message ? e.message : tr('settings.unknownError')), 'err') } } }, ic('book', 13), tr('lib.material.citations')),
          h('button', { class: 'wd-btn wd-btn-sm wd-aw-selask', type: 'button', title: tr('rich.sendSelectedTextAssistantAs2'), dataset: { awSelAsk: '1' }, onClick: () => { try { askAssistantAboutSelection(sel) } catch (e) { toast(tr('rich.failedAddAssistant') + (e && e.message ? e.message : tr('settings.unknownError')), 'err') } } }, ic('spark', 13), tr('lib.detail.askAssistant'))
        )
      }
      nodes.push(
        h('span', { class: 'wd-selbar-sep', 'aria-hidden': 'true' }),
        h('button', { class: 'wd-btn wd-btn-sm wd-selbar-polish', type: 'button', title: tr('rich.aiPolishSelectionImproveWording'), onClick: () => openAiw('selection.polish', true) }, ic('spark', 13), tr('rich.polish')),
        h('button', {
          class: 'wd-btn wd-btn-sm wd-btn-primary wd-selbar-aiw', type: 'button', title: tr('rich.aiWritingReviseThisText'),
          'aria-haspopup': 'menu', 'aria-label': tr('lib.detail.aiWriting'),
          onClick: e => {
            const menu = []
            // 菜单项点击时 openMenu 会先把焦点还给浮条按钮并触发编辑器失焦，浮条可能已被移除；
            // 因此必须在打开菜单前捕获稳定锚点，否则面板会退到视口左上角。
            const selAnchor = richSelBarAnchorRect(sel) || selRect()
            const preset = [
              ['selection.academic', tr('rich.moreAcademic')], ['selection.concise', tr('rich.compress')], ['selection.expand', tr('rich.extend')],
              ['selection.argue', tr('rich.strengthenArgument')], ['selection.flow', tr('rich.improveTransitions')],
            ]
            for (const [id, label] of preset) menu.push({ label, hint: tr('rich.previewAfterGenerationThenApply'), onClick: () => openAiw(id, false, selAnchor) })
            menu.push({ divider: true })
            menu.push({ label: tr('rich.organizeIntoParagraphs'), hint: tr('rich.organizeDictationFragmentsIntoParagraphs'), onClick: () => openAiw('selection.organize_paragraphs', false, selAnchor) })
            menu.push({ label: tr('rich.organizeIntoOutline'), hint: tr('rich.organizeIntoHierarchicalOutline'), onClick: () => openAiw('selection.organize_outline', false, selAnchor) })
            menu.push({ label: tr('rich.revisePerInstructions'), hint: tr('rich.writeYourOwnInstructionPanel'), onClick: () => openAiw('selection.custom', false, selAnchor) })
            menu.push({ divider: true })
            menu.push({ label: tr('rich.moreActions'), hint: tr('rich.openFullAIWritingPanel'), onClick: () => openAiw('', false, selAnchor) })
            openMenu(e.currentTarget, menu)
          },
        }, ic('spark', 13), tr('lib.detail.aiWriting'), ic('down', 11)),
      )
      appendChildren(bar, nodes)
      document.body.appendChild(bar)
      S.transient.richSelBarEl = bar
      S.transient.richSelBarSel = sel
      S.transient.richSelBarPrompt = false
      positionRichSelBar()
      // 滚动 / 缩放时重新按当前选区定位（滚动出编辑器视口才隐藏），查找跳转滚动到下一处命中时浮条也会跟过去
      const offScroll = () => { try { positionRichSelBar() } catch { /* ignore */ } }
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
      try { S.transient.richSelBarSel.rect = rect } catch { /* ignore */ }
      const bw = bar.offsetWidth || 320
      const bh = bar.offsetHeight || 36
      let top = rect.top - bh - 8
      if (top < 8) top = rect.bottom + 8
      let left = (rect.left + rect.right) / 2 - bw / 2
      left = Math.max(8, Math.min(left, (window.innerWidth || 1440) - bw - 8))
      bar.style.left = `${Math.round(left)}px`
      bar.style.top = `${Math.round(top)}px`
      try {
        const view = S.transient.richSelBarSel && S.transient.richSelBarSel.view
        const dom = view && view.dom
        let bounds = null
        let sc = dom && dom.parentElement
        while (sc && sc !== document.body && sc !== document.documentElement) {
          let oy = ''
          try {
            const cs = typeof getComputedStyle === 'function' ? getComputedStyle(sc) : null
            oy = String(cs && cs.overflowY || '')
          } catch { oy = '' }
          if (/auto|scroll|overlay/.test(oy)) { bounds = typeof sc.getBoundingClientRect === 'function' ? sc.getBoundingClientRect() : null; break }
          sc = sc.parentElement
        }
        if (!bounds) bounds = { top: 0, bottom: window.innerHeight || 900 }
        const visible = rect.bottom >= bounds.top - 4 && rect.top <= bounds.bottom + 4
        bar.style.visibility = visible ? 'visible' : 'hidden'
      } catch { /* ignore */ }
    }

