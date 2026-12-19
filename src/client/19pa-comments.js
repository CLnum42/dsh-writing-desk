/* ───────────────────────── 注释：学术脚注 / 尾注的正文锚点与右栏卡片 ─────────────────────────
     *
     * 数据模型（章节节点上，随大纲保存；正文只多一个紧凑标记 [^n]）：
     *   comments: [{ id, marker, body, quote, exportable, createdAt, updatedAt }]
     * - marker 是章节内编号（1..），与正文 [^n] 一一对应；按正文出现顺序自动重排。
     * - body 是注释内容；quote 是创建时摘录的上下文，标记丢失时仍能看出它原本注哪一句。
     * - exportable 默认 true：以后导出脚注 / 尾注时只输出这些；取消勾选 = 只给作者自己看的备忘。
     * - 正文标记被删除时，对应注释从 comments 中一并清理，右栏不再保留失去锚点的孤注。
     * - comments 不放进 structureKey（避免整树 PUT 500k 大纲），由保存队列按章单独 PUT /comments。
     */

    function newCommentId() {
      return 'cm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
    }

    function commentsOf(chapter) {
      if (!chapter) return []
      if (!Array.isArray(chapter.comments)) chapter.comments = []
      return chapter.comments
    }

    /** 仅本次会话的短时撤销缓存：正文里刚删除的注释，若编辑器的撤销立即恢复标记，可接回原注释。 */
    const removedCommentUndoCache = new Map()
    function clearRemovedCommentCache() { removedCommentUndoCache.clear() }
    function rememberRemovedComment(chapter, comment) {
      if (!chapter || !comment || !comment.id) return
      const key = chapter.id + ':' + comment.id
      let copy
      try { copy = JSON.parse(JSON.stringify(comment)) } catch { copy = { ...comment } }
      copy.marker = Number(copy.marker) || 0
      if (removedCommentUndoCache.size >= 200) {
        const first = removedCommentUndoCache.keys().next().value
        if (first !== undefined) removedCommentUndoCache.delete(first)
      }
      removedCommentUndoCache.set(key, { chapterId: chapter.id, marker: copy.marker, comment: copy, at: Date.now() })
    }

    /** 编辑器撤销把某个已删注释的正文标记恢复回来时，按 cid（或旧节点的同号标记）接回原注释。 */
    function restoreUndoneCommentsFromDoc(chapter) {
      if (!chapter || !chapter.doc || !removedCommentUndoCache.size) return []
      const refs = []
      const walk = nodes => {
        if (!Array.isArray(nodes)) return
        for (const n of nodes) {
          if (!n || typeof n !== 'object') continue
          if (n.type === 'comment_ref') {
            refs.push({ marker: Math.max(1, Math.round(Number(n.attrs && n.attrs.marker) || 1)), cid: String((n.attrs && n.attrs.cid) || '') })
          } else if (Array.isArray(n.content)) walk(n.content)
        }
      }
      walk(chapter.doc.content)
      const restored = []
      const usedRef = new Set()
      const now = Date.now()
      for (const [key, rec] of Array.from(removedCommentUndoCache.entries())) {
        if (rec.chapterId !== chapter.id) continue
        if (now - rec.at > 60000) { removedCommentUndoCache.delete(key); continue }
        const list = commentsOf(chapter)
        if (list.some(c => c.id === rec.comment.id)) { removedCommentUndoCache.delete(key); continue }
        const idx = refs.findIndex((r, i) => !usedRef.has(i) && ((r.cid && r.cid === rec.comment.id) || (!r.cid && r.marker === rec.marker)))
        if (idx < 0) continue
        usedRef.add(idx)
        const c = JSON.parse(JSON.stringify(rec.comment))
        c.marker = refs[idx].marker
        list.push(c)
        chapter.comments = list
        removedCommentUndoCache.delete(key)
        restored.push(c.id)
      }
      return restored
    }

    /** 扫描正文标记，把注释分成「已锚定（按正文出现顺序）」与「孤立（标记丢失 / 编号失效）」。 */
    function chapterCommentInfo(chapter) {
      const list = commentsOf(chapter)
      const positions = commentMarkerPositions(String((chapter && chapter.draft) || ''))
      const byMarker = new Map()
      for (const c of list) {
        const m = Number(c.marker) || 0
        if (m > 0 && !byMarker.has(m)) byMarker.set(m, c)
      }
      const items = []
      const used = new Set()
      const seenToken = new Set()
      for (const p of positions) {
        if (seenToken.has(p.marker)) continue
        seenToken.add(p.marker)
        const c = byMarker.get(p.marker)
        if (!c || used.has(c.id)) continue
        used.add(c.id)
        items.push({ comment: c, start: p.start, end: p.end, raw: p.raw })
      }
      const orphans = list.filter(c => !used.has(c.id))
      return { list, positions, items, anchored: items.map(x => x.comment), orphans, comments: list }
    }

    /** 按正文出现顺序重排编号；重复或没有对应注释的标记会被清理，失去正文标记的注释一并删除。 */
    function renumberChapterComments(chapter, opts = {}) {
      const result = { changed: false, draftChanged: false, commentsChanged: false, removed: 0 }
      if (!chapter) return result
      const list = commentsOf(chapter)
      if (!list.length) return result
      const text = String(chapter.draft || '')
      const positions = commentMarkerPositions(text)
      const byMarker = new Map()
      for (const c of list) {
        const m = Number(c.marker) || 0
        if (m > 0 && !byMarker.has(m)) byMarker.set(m, c)
      }
      const used = new Set()
      const kept = []
      const parts = []
      let last = 0
      let n = 0
      for (const p of positions) {
        const c = byMarker.get(p.marker)
        if (!c || used.has(c.id)) {
          parts.push(text.slice(last, p.start))
          last = p.end
          result.draftChanged = true
          continue
        }
        used.add(c.id)
        n++
        if (Number(c.marker) !== n) {
          c.marker = n
          result.commentsChanged = true
        }
        if (p.raw !== `[^${n}]`) result.draftChanged = true
        parts.push(text.slice(last, p.start), `[^${n}]`)
        last = p.end
        kept.push(c)
      }
      if (result.draftChanged) chapter.draft = parts.join('') + text.slice(last)
      const removed = list.filter(c => !used.has(c.id))
      if (removed.length) {
        for (const c of removed) {
          if (opts.remember !== false) rememberRemovedComment(chapter, c)
          c.marker = 0
        }
        result.removed = removed.length
        result.commentsChanged = true
      }
      if (result.commentsChanged) {
        if (kept.length) chapter.comments = kept
        else delete chapter.comments
      }
      result.changed = result.draftChanged || result.commentsChanged
      return result
    }

    /** 打开项目时清理历史遗留的孤注：正文里已无对应 [^n] 的注释直接移除。 */
    function pruneOrphanCommentsInOutline() {
      let dropped = 0
      let changed = false
      for (const x of (typeof flatten === 'function' ? flatten(S.data.outline || []) : [])) {
        if (!x || !x.node) continue
        const r = renumberChapterComments(x.node, { remember: false })
        dropped += r.removed
        if (r.changed) changed = true
      }
      return { dropped, changed }
    }

    /** 取注释对应的上下文摘录：优先取标记前后的当前正文，其次用创建时保存的 quote。 */
    function commentContextQuote(chapter, comment, item) {
      const text = String((chapter && chapter.draft) || '')
      if (item) {
        const before = text.slice(Math.max(0, item.start - 40), item.start).replace(/\[\^\d{1,4}\]/g, '').replace(/\s+/g, ' ').trim()
        const after = text.slice(item.end, item.end + 24).replace(/\[\^\d{1,4}\]/g, '').replace(/\s+/g, ' ').trim()
        const ctx = [before.slice(-28), after].filter(Boolean).join(' ').trim()
        if (ctx) return (before ? '…' : '') + ctx + (after ? '' : '…')
      }
      return comment.quote || '正文标记已移除'
    }

    /** 在选区 / 光标处插入 [^n] 并新建一条注释。返回 { chapter, comment }。 */
    function addCommentToChapter(chapter, selection) {
      if (!chapter) return null
      const text = String(chapter.draft || '')
      let pos
      let quote = ''
      if (selection && typeof selection.start === 'number') {
        pos = Math.max(0, Math.min(text.length, selection.start))
        const end = typeof selection.end === 'number' ? Math.max(pos, Math.min(text.length, selection.end)) : pos
        pos = end  // 标记放在选区末尾，正文原文不动
        const rawSel = text.slice(Math.max(0, Math.min(text.length, selection.start)), end).replace(/\s+/g, ' ').trim()
        if (rawSel) quote = rawSel.slice(0, 120)
      } else {
        const c = caretOffset(chapter)
        pos = c == null ? text.length : Math.max(0, Math.min(text.length, c))
      }
      // 光标正好落在旧标记内部时，插到该标记之后，避免拆坏 token
      for (const p of commentMarkerPositions(text)) {
        if (pos > p.start && pos < p.end) { pos = p.end; break }
      }
      if (!quote) {
        const before = text.slice(Math.max(0, pos - 36), pos).replace(/\[\^\d{1,4}\]/g, '').replace(/\s+/g, ' ').trim()
        if (before) quote = before.slice(-36)
      }
      const list = commentsOf(chapter)
      const maxMarker = list.reduce((m, c) => Math.max(m, Number(c.marker) || 0), 0)
      const marker = maxMarker + 1
      const now = new Date().toISOString()
      const id = newCommentId()
      const comment = { id, marker, body: '', quote, exportable: true, createdAt: now, updatedAt: now }
      chapter.comments = [...list, comment]
      chapter.draft = text.slice(0, pos) + `[^${marker}]` + text.slice(pos)
      renumberChapterComments(chapter)
      scheduleSave()
      return { chapter, comment: list.find(c => c.id === id) || comment }
    }

    /* —— 交互：从选区 / 光标新建注释 —— */

    function selectionForChapter(chapterId) {
      const s = S.transient.sel
      if (s && s.chapterId === chapterId && typeof s.start === 'number' && s.end > s.start) {
        return { start: s.start, end: s.end }
      }
      return null
    }

    /** 当前光标 / 选区处新建注释，随后打开右栏注释页并聚焦内容输入框。 */
    function createCommentAtCurrentPosition(chapterId) {
      const hit = findChapter(S.data.outline || [], chapterId)
      if (!hit) return null
      const node = hit.node
      const r = addCommentToChapter(node, selectionForChapter(node.id))
      if (!r) return null
      pendingNewCommentId = r.comment.id
      S.transient.activeCommentId = r.comment.id
      revealCommentAfterAdd(node, r.comment.id)
      return r.comment
    }

    function createCommentFromSelection(sel) {
      if (!sel || !sel.chapterId) return null
      const hit = findChapter(S.data.outline || [], sel.chapterId)
      if (!hit) return null
      const r = addCommentToChapter(hit.node, { start: sel.start, end: sel.end })
      if (!r) return null
      pendingNewCommentId = r.comment.id
      S.transient.sel = null
      S.transient.activeCommentId = r.comment.id
      revealCommentAfterAdd(hit.node, r.comment.id)
      return r.comment
    }

    /** 新建后：切到注释页签、打开右栏，右栏聚焦新卡片；不打扰正文的其余部分。 */
    function revealCommentAfterAdd(chapter, commentId) {
      S.transient.sel = null
      try { closeSelToolbar() } catch { /* ignore */ }
      const body = S.ui.mode === 'body'
      if (body) {
        S.ui.selectedChapterId = chapter.id
        S.transient.bodyFocusId = chapter.id
        S.ui.bodyRightTab = 'comments'
        S.ui.bodyPane = true
        S.ui.rightOpen = true
        S.ui.focusMode = false
        S.ui.dockNote = null
        saveUiPrefs()
        const scroller = rootEl && rootEl.querySelector('.wd-body-scroll')
        if (!rootEl || !scroller || !rootEl.querySelector('[data-region="body-checks"]')) {
          render()
        } else {
          if (rootEl.querySelector(`.wd-body-sec[data-chapter-id="${chapter.id}"]`)) refreshRegion('body:' + chapter.id)
          else bodyJumpTo(chapter.id)
          refreshRegion('body-checks')
        }
      } else {
        S.ui.matTab = 'comments'
        S.ui.rightOpen = true
        S.ui.focusMode = false
        S.ui.dockNote = null
        saveUiPrefs()
        render()
      }
      setTimeout(() => focusCommentEditor(commentId), 40)
    }

    function focusCommentEditor(commentId) {
      if (!rootEl) return
      const card = rootEl.querySelector(`.wd-comment-card[data-comment-id="${commentId}"]`)
      if (!card) return
      if (typeof card.scrollIntoView === 'function') {
        try { card.scrollIntoView({ block: 'nearest' }) } catch { /* ignore */ }
      }
      const chapterId = card.getAttribute('data-chapter-id')
      const hit = findChapter(S.data.outline || [], chapterId)
      const comment = hit && Array.isArray(hit.node.comments) ? hit.node.comments.find(c => c.id === commentId) : null
      const anchor = card.querySelector('.wd-comment-rendered') || card
      const isNew = pendingNewCommentId === commentId
      if (isNew) pendingNewCommentId = null
      if (hit && comment && typeof openRichCommentPopover === 'function') openRichCommentPopover(anchor, null, hit.node, comment, isNew ? { isNew: true } : {})
    }

    function fitCommentArea(ta) {
      if (!ta || !ta.isConnected || ta.tagName !== 'TEXTAREA') return
      try {
        ta.style.height = 'auto'
        ta.style.height = Math.min(220, Math.max(46, (ta.scrollHeight || 0) + 2)) + 'px'
      } catch { /* ignore */ }
    }

    function scheduleFitCommentAreas() {
      setTimeout(() => {
        if (!rootEl) return
        rootEl.querySelectorAll('.wd-comment-text').forEach(fitCommentArea)
      }, 0)
    }

    function setActiveCommentCard(commentId) {
      S.transient.activeCommentId = commentId || null
      if (!rootEl) return
      const cards = rootEl.querySelectorAll('.wd-comment-card')
      for (const card of cards) card.classList.toggle('on', !!commentId && card.getAttribute('data-comment-id') === commentId)
      if (commentId) {
        const on = rootEl.querySelector(`.wd-comment-card.on[data-comment-id="${commentId}"]`)
        if (on && typeof on.scrollIntoView === 'function') {
          try { on.scrollIntoView({ block: 'nearest' }) } catch { /* ignore */ }
        }
      }
    }

    /* —— 定位 / 删除 / 插回 / 导出开关 —— */

    /** 在富文本编辑器里找到注释标记：把光标放到标记后并滚动到视口中间。 */
    function focusCommentMarkerInRichEditor(chapterId, comment) {
      if (!comment || !(Number(comment.marker) > 0)) return false
      if (typeof richChapterEditors === 'undefined' || !richChapterEditors || typeof richChapterEditors.get !== 'function') return false
      const entry = richChapterEditors.get(chapterId)
      if (!entry || !entry.handle || !entry.handle.view) return false
      const viewDom = entry.handle.view.dom
      if (viewDom && viewDom.isConnected === false) return false
      if (entry.host && entry.host.isConnected === false) return false
      const marker = Number(comment.marker)
      const ok = typeof focusRichEditorMarker === 'function' && focusRichEditorMarker(entry.handle, 'comment_ref', { marker })
      if (!ok) return false
      try {
        const root = entry.handle.view.dom
        const dom = root && typeof root.querySelector === 'function' ? root.querySelector(`[data-comment-marker="${marker}"]`) : null
        if (dom) {
          if (typeof dom.scrollIntoView === 'function') { try { dom.scrollIntoView({ block: 'center', inline: 'nearest' }) } catch { /* ignore */ } }
          if (dom.classList) dom.classList.add('is-located')
          if (dom._wdLocTimer) clearTimeout(dom._wdLocTimer)
          dom._wdLocTimer = setTimeout(() => { try { if (dom.classList) dom.classList.remove('is-located') } catch { /* ignore */ } }, 1800)
        }
      } catch { /* ignore */ }
      return true
    }

    /** 全文视图的纯文本 textarea 不滚动自身，按光标行高把外层 .wd-body-scroll 滚到对应位置。 */
    function scrollBodyTextareaCaret(ta, pos) {
      if (S.ui.mode !== 'body' || !rootEl || typeof caretCoords !== 'function') return
      const scroller = rootEl.querySelector('.wd-body-scroll')
      if (!scroller) return
      try {
        const c = caretCoords(ta, pos)
        const scRect = scroller.getBoundingClientRect()
        const taRect = ta.getBoundingClientRect()
        const y = (taRect.top - scRect.top) + scroller.scrollTop + c.top
        const viewTop = scroller.scrollTop
        const viewH = scroller.clientHeight || 600
        if (y < viewTop + 40 || y > viewTop + viewH - 80) scroller.scrollTop = Math.max(0, y - Math.round(viewH / 3))
      } catch { /* ignore */ }
    }

    /**
     * 把左侧编辑区滚动到某条注释的正文标记处。
     * 富文本编辑器刚重绘 / 全文视图懒挂载时编辑器可能还没就绪，短暂轮询等待挂载。
     */
    function revealCommentInEditor(chapterId, commentId) {
      let tries = 0
      let done = false
      const attempt = () => {
        if (done) return true
        const hit = findChapter(S.data.outline || [], chapterId)
        if (!hit) { done = true; return true }
        const comment = commentsOf(hit.node).find(c => c.id === commentId)
        if (!comment) { done = true; return true }
        if (focusCommentMarkerInRichEditor(chapterId, comment)) { done = true; return true }
        const ta = draftTextareaOf(chapterId)
        if (ta) {
          const info = chapterCommentInfo(hit.node)
          const it = info.items.find(x => x.comment.id === commentId)
          if (it) {
            focusPaperAt(hit.node, it.start)
            scrollBodyTextareaCaret(ta, it.start)
            done = true
            return true
          }
          if (!(Number(comment.marker) > 0)) { done = true; return true }
        }
        return false
      }
      if (attempt()) return
      const timer = setInterval(() => {
        tries++
        if (attempt() || tries >= 60) {
          done = true
          clearInterval(timer)
        }
      }, 40)
    }

    /** 点击右侧注释卡片时轻量滚动左侧编辑区（不重绘右栏，不打断点击打开注释编辑）。 */
    function scrollCommentToEditor(chapter, comment) {
      if (!chapter || !comment || !(Number(comment.marker) > 0)) return
      if (S.ui.mode === 'body') {
        if (!bodyMounted.has(chapter.id)) { bodyMounted.add(chapter.id); bodyRemountSection(chapter.id) }
        bodyActivate(chapter.id)
        const sec = rootEl && rootEl.querySelector(`.wd-body-sec[data-chapter-id="${chapter.id}"]`)
        if (sec && typeof sec.scrollIntoView === 'function') { try { sec.scrollIntoView({ block: 'center' }) } catch { /* ignore */ } }
        revealCommentInEditor(chapter.id, comment.id)
      } else if (S.ui.selectedChapterId === chapter.id) {
        revealCommentInEditor(chapter.id, comment.id)
      }
    }

    function locateComment(chapterId, commentId) {
      const hit = findChapter(S.data.outline || [], chapterId)
      if (!hit) return
      const chapter = hit.node
      const info = chapterCommentInfo(chapter)
      if (!info.list.some(c => c.id === commentId)) return
      S.transient.activeCommentId = commentId
      if (S.ui.mode === 'body') {
        const paneOpen = S.ui.bodyPane !== false && S.ui.rightOpen && !S.ui.focusMode
        const tabOk = S.ui.bodyRightTab === 'comments'
        S.ui.selectedChapterId = chapterId
        S.transient.bodyFocusId = chapterId
        S.ui.bodyRightTab = 'comments'
        S.ui.bodyPane = true
        S.ui.rightOpen = true
        S.ui.focusMode = false
        S.ui.dockNote = null
        saveUiPrefs()
        if (!paneOpen || !tabOk || !rootEl || !rootEl.querySelector('[data-region="body-checks"]')) {
          render()
          bodyJumpTo(chapterId)
          revealCommentInEditor(chapterId, commentId)
        } else {
          if (!bodyMounted.has(chapterId)) { bodyMounted.add(chapterId); bodyRemountSection(chapterId) }
          bodyActivate(chapterId)
          const sec = rootEl.querySelector(`.wd-body-sec[data-chapter-id="${chapterId}"]`)
          if (sec && typeof sec.scrollIntoView === 'function') { try { sec.scrollIntoView({ block: 'start' }) } catch { /* ignore */ } }
          refreshRegion('body-checks')
          revealCommentInEditor(chapterId, commentId)
        }
      } else {
        const sameChapter = S.ui.selectedChapterId === chapterId
        S.ui.selectedChapterId = chapterId
        S.ui.matTab = 'comments'
        S.ui.dockNote = null
        S.ui.rightOpen = true
        S.ui.focusMode = false
        saveUiPrefs()
        if (sameChapter && rootEl && rootEl.querySelector('[data-region="materials"]')) refreshRegion('materials')
        else render()
        revealCommentInEditor(chapterId, commentId)
        setTimeout(() => setActiveCommentCard(commentId), 30)
      }
    }

    function commentDraftChangedRefresh(chapter, opts = {}) {
      const active = opts.activeId === undefined ? S.transient.activeCommentId : opts.activeId
      if (S.ui.mode === 'body') {
        if (opts.draftChanged && rootEl && rootEl.querySelector(`.wd-body-sec[data-chapter-id="${chapter.id}"]`)) {
          refreshRegion('body:' + chapter.id)
        }
        if (rootEl && rootEl.querySelector('[data-region="body-checks"]')) refreshRegion('body-checks')
        refreshBodyMeta(chapter.id)
        if (active !== undefined) setTimeout(() => setActiveCommentCard(active), 20)
      } else if (chapter.id === S.ui.selectedChapterId) {
        if (opts.draftChanged) {
          syncDraftTextarea(chapter.id)
          refreshDraftMeta()
        }
        try { refreshChapterCommitChip(chapter); refreshFlowNavBadges() } catch { /* ignore */ }
        if (rootEl && rootEl.querySelector('[data-region="materials"]')) refreshRegion('materials')
        if (active !== undefined) setTimeout(() => setActiveCommentCard(active), 20)
      }
    }

    async function deleteComment(chapterId, commentId) {
      const hit = findChapter(S.data.outline || [], chapterId)
      if (!hit) return
      const chapter = hit.node
      const list = commentsOf(chapter)
      const comment = list.find(c => c.id === commentId)
      if (!comment) return
      const hasMarker = Number(comment.marker) > 0
      const ok = await confirmDialog({
        title: '删除注释',
        message: hasMarker ? `删除注释 [^${comment.marker}]？正文中的标记也会一并移除。` : '删除这条已失去正文标记的注释？',
        confirmText: '删除注释',
        cancelText: '取消',
        danger: true,
      })
      if (!ok) return
      const markerNum = Number(comment.marker) || 0
      chapter.comments = list.filter(c => c.id !== commentId)
      if (!chapter.comments.length) delete chapter.comments
      const richHandle = typeof richChapterEditors !== 'undefined' && richChapterEditors && typeof richChapterEditors.get === 'function'
        ? richChapterEditors.get(chapter.id)
        : null
      let markerRemovedInRich = false
      if (hasMarker && richHandle && typeof removeRichEditorMarkerByAttrs === 'function') {
        try {
          markerRemovedInRich = removeRichEditorMarkerByAttrs(richHandle, 'comment_ref', { marker: markerNum })
            || removeRichEditorMarkerByAttrs(richHandle, 'comment_ref', { cid: commentId })
        } catch { markerRemovedInRich = false }
      }
      if (markerRemovedInRich && typeof renumberRichChapter === 'function') renumberRichChapter(chapter, richHandle)
      else renumberChapterComments(chapter)
      if (S.transient.activeCommentId === commentId) S.transient.activeCommentId = null
      scheduleSave()
      commentDraftChangedRefresh(chapter, { draftChanged: hasMarker, activeId: S.transient.activeCommentId })
    }

    /** 孤立注释（标记丢了）重新插回正文：优先插在当前光标处，否则插到该章末尾。 */
    function reinsertCommentMarker(chapter, commentId) {
      if (!chapter) return
      const list = commentsOf(chapter)
      const comment = list.find(c => c.id === commentId)
      if (!comment) return
      const text = String(chapter.draft || '')
      let pos = text.length
      const ta = draftTextareaOf(chapter.id)
      if (ta && document.activeElement === ta) pos = ta.selectionStart
      else if (S.transient.caret && S.transient.caret.chapterId === chapter.id) pos = Math.min(text.length, S.transient.caret.start)
      const maxMarker = list.reduce((m, c) => Math.max(m, Number(c.marker) || 0), 0)
      comment.marker = maxMarker + 1
      chapter.draft = text.slice(0, pos) + `[^${comment.marker}]` + text.slice(pos)
      renumberChapterComments(chapter)
      S.transient.activeCommentId = comment.id
      scheduleSave()
      commentDraftChangedRefresh(chapter, { draftChanged: true, activeId: comment.id })
      setTimeout(() => {
        const card = rootEl && rootEl.querySelector(`.wd-comment-card[data-comment-id="${comment.id}"]`)
        if (card && typeof card.scrollIntoView === 'function') { try { card.scrollIntoView({ block: 'nearest' }) } catch { /* ignore */ } }
      }, 30)
    }

    function toggleCommentExportable(comment, checked) {
      if (!comment) return
      comment.exportable = checked !== false
      comment.updatedAt = new Date().toISOString()
      scheduleSave()
    }

    /** 注释正文 / 可导出变化后，就地刷新提交按钮与状态点（不重建右栏，不打断输入）。 */
    function refreshCommentCommitUI(chapter) {
      try {
        if (S.ui.mode === 'body') refreshBodyMeta(chapter.id, { skipPane: true })
        else {
          refreshChapterCommitChip(chapter)
          refreshFlowNavBadges()
        }
      } catch { /* ignore */ }
    }

    /* —— 正文标记点击：自动高亮并切到右栏对应注释 —— */

    function activateCommentAtCaret(chapter, pos) {
      if (!chapter || !rootEl) return
      const info = chapterCommentInfo(chapter)
      if (!info.items.length) return
      const p = info.items.find(it => pos >= it.start && pos <= it.end)
      if (!p) {
        if (S.transient.activeCommentId) setActiveCommentCard(null)
        return
      }
      const id = p.comment.id
      S.transient.activeCommentId = id
      if (S.ui.mode === 'body') {
        if (S.ui.bodyRightTab !== 'comments' || S.ui.bodyPane === false || !S.ui.rightOpen || S.ui.focusMode) {
          S.ui.bodyRightTab = 'comments'
          S.ui.bodyPane = true
          S.ui.rightOpen = true
          S.ui.focusMode = false
          saveUiPrefs()
          render()
        } else {
          setActiveCommentCard(id)
        }
      } else if (S.ui.matTab !== 'comments' || S.ui.dockNote || !S.ui.rightOpen || S.ui.focusMode) {
        S.ui.matTab = 'comments'
        S.ui.dockNote = null
        S.ui.rightOpen = true
        S.ui.focusMode = false
        saveUiPrefs()
        render()
      } else {
        setActiveCommentCard(id)
      }
      setTimeout(() => setActiveCommentCard(id), 20)
    }

    function attachCommentMarkerClick(ta, chapter) {
      if (!ta || !chapter) return
      ta.addEventListener('click', () => {
        if (ta.selectionStart !== ta.selectionEnd) return
        activateCommentAtCaret(chapter, ta.selectionStart)
      })
    }

    let pendingNewCommentId = null

    function commentResolveStyleKey() {
      return S.data.project && S.data.project.citationStyle === 'apa' ? 'apa' : 'gb7714'
    }

    function commentResolvedEntry(chapter, comment) {
      if (!chapter || !comment) return null
      try {
        if (typeof resolveAllCommentCitations !== 'function') return null
        const map = resolveAllCommentCitations({ chapters: S.data.outline || [], refs: S.data.refs || [], styleKey: commentResolveStyleKey() })
        return map.get(`${chapter.id}:${comment.id}`) || null
      } catch { return null }
    }

    function commentDisplayText(chapter, comment) {
      const entry = commentResolvedEntry(chapter, comment)
      if (entry) return entry.text
      return String((comment && comment.body) || '')
    }

    /* —— 卡片渲染（章节右栏 / 全文右栏共用） —— */

    function renderCommentCard(chapter, comment, opts = {}) {
      const item = opts.item || null
      const active = S.transient.activeCommentId === comment.id
      const orphan = !item
      const quote = commentContextQuote(chapter, comment, item)
      const badge = orphan ? '?' : String(comment.marker || '?')
      const bodyText = commentDisplayText(chapter, comment) || '（空注释，点击编辑）'
      const openEditor = anchorEl => {
        setActiveCommentCard(comment.id)
        if (typeof openRichCommentPopover === 'function') openRichCommentPopover(anchorEl, null, chapter, comment)
      }
      const bodyBox = h('div', {
        class: 'wd-comment-text wd-comment-rendered' + (commentDisplayText(chapter, comment) ? '' : ' is-empty'),
        'data-comment-render': comment.id,
        'data-comment-edit': comment.id,
        'data-focus-key': 'comment:' + comment.id,
        tabindex: '0',
        role: 'button',
        title: orphan ? '双击编辑注释（可插入结构化文献引用）' : '点击定位到正文标记；双击编辑注释',
        'aria-label': orphan ? `注释 ${badge} 的内容，双击编辑` : `注释 ${badge} 的内容，点击定位到正文标记`,
      }, bodyText)
      bodyBox.addEventListener('click', e => {
        e.stopPropagation()
        setActiveCommentCard(comment.id)
        if (!orphan) scrollCommentToEditor(chapter, comment)
      })
      bodyBox.addEventListener('dblclick', e => {
        e.preventDefault()
        e.stopPropagation()
        openEditor(bodyBox)
      })
      bodyBox.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          setActiveCommentCard(comment.id)
          if (orphan) openEditor(bodyBox)
          else scrollCommentToEditor(chapter, comment)
        }
      })

      const check = h('input', { type: 'checkbox', checked: comment.exportable !== false })
      check.addEventListener('change', () => {
        toggleCommentExportable(comment, check.checked)
        if (card && card.classList) card.classList.toggle('memo', !check.checked)
        refreshCommentCommitUI(chapter)
      })
      const card = h('div', {
        class: 'wd-comment-card' + (active ? ' on' : '') + (orphan ? ' orphan' : '') + (comment.exportable === false ? ' memo' : ''),
        dataset: { commentId: comment.id, chapterId: chapter.id },
        onMousedown: () => setActiveCommentCard(comment.id),
        onClick: e => {
          if (orphan) return
          const t = e && e.target
          if (t && typeof t.closest === 'function' && t.closest('button, input, label')) return
          scrollCommentToEditor(chapter, comment)
        },
      },
        h('div', { class: 'wd-comment-top' },
          h('button', {
            class: 'wd-comment-badge' + (orphan ? ' orphan' : ''), type: 'button',
            title: orphan ? '正文里已找不到对应标记；可点下方「插回正文」' : `定位到正文标记 [^${comment.marker}]`,
            onClick: e => { e.stopPropagation(); if (!orphan) locateComment(chapter.id, comment.id) },
          }, badge),
          h('div', { class: 'wd-comment-quote', title: quote }, quote),
        ),
        bodyBox,
        h('div', { class: 'wd-comment-foot' },
          h('label', { class: 'wd-comment-export', title: '勾选：未来导出脚注 / 尾注时输出这条注释；取消勾选：只作个人备忘，不参与导出' },
            check, '可导出'),
          h('span', { class: 'grow' }),
          orphan
            ? h('button', { class: 'wd-linkbtn', type: 'button', title: '在当前光标处（或本章末尾）重新插入注释标记', onClick: e => { e.stopPropagation(); reinsertCommentMarker(chapter, comment.id) } }, '插回正文')
            : h('button', { class: 'wd-linkbtn', type: 'button', title: `定位到正文标记 [^${comment.marker}]`, onClick: e => { e.stopPropagation(); locateComment(chapter.id, comment.id) } }, '定位'),
          h('button', {
            class: 'wd-linkbtn wd-comment-editbtn', type: 'button', title: '编辑注释内容（可插入结构化文献引用）', 'aria-label': `编辑注释 [${badge}]`,
            onClick: e => { e.stopPropagation(); openEditor(e.currentTarget) },
          }, '编辑'),
          h('button', {
            class: 'wd-iconbtn wd-danger', type: 'button', title: '删除注释（同时移除正文标记）', 'aria-label': '删除注释',
            onClick: e => { e.stopPropagation(); deleteComment(chapter.id, comment.id) },
          }, ic('trash', 12)),
        ),
      )
      return card
    }

    function commentListItems(chapter, info) {
      return [
        ...info.items.map(it => renderCommentCard(chapter, it.comment, { item: it })),
        ...info.orphans.map(c => renderCommentCard(chapter, c, { item: null })),
      ]
    }

    function emptyCommentsBlock(chapterId) {
      return h('div', { class: 'wd-comments-empty' },
        h('div', { class: 'wd-comments-empty-t' }, '还没有注释'),
        h('div', { class: 'wd-comments-empty-d' }, '在正文里选中文字后点浮条「注释」，或直接在光标处添加。注释按正文顺序自动编号，导出时可作为脚注或尾注。'),
        chapterId ? h('button', {
          class: 'wd-btn wd-btn-sm wd-comments-empty-act', type: 'button',
          onClick: () => createCommentAtCurrentPosition(chapterId),
        }, ic('plus', 12), '在光标处添加注释') : null,
      )
    }

    /** 章节右栏「注释」页签内容。 */
    function buildChapterCommentsBody(chapter) {
      const info = chapterCommentInfo(chapter)
      scheduleFitCommentAreas()
      if (!info.list.length) return emptyCommentsBlock(chapter.id)
      return [
        h('div', { class: 'wd-comments-summary wd-comments-actionrow' },
          h('span', null, `共 ${info.list.length} 条`, info.orphans.length ? h('span', { class: 'wd-comments-orphan-n' }, ` · ${info.orphans.length} 条标记已丢失`) : null),
          h('span', { class: 'grow' }),
          h('button', { class: 'wd-linkbtn wd-mat-action', type: 'button', title: '在正文当前光标处插入注释标记', onClick: () => createCommentAtCurrentPosition(chapter.id) }, '+ 添加注释'),
        ),
        h('div', { class: 'wd-comments-list' }, commentListItems(chapter, info)),
      ]
    }

    function bookCommentsCount() {
      let n = 0
      for (const x of flatten(S.data.outline || [])) n += commentsOf(x.node).length
      return n
    }

    /** 全文右栏「全书注释」页签内容：按大纲顺序分组，支持跨章定位。 */
    function buildBookCommentsInner() {
      const groups = []
      const nums = numberingOf(S.data.outline || [])
      let orphanTotal = 0
      let totalCount = 0
      for (const x of bodyFlat()) {
        const info = chapterCommentInfo(x.node)
        if (!info.list.length) continue
        groups.push({ x, info })
        orphanTotal += info.orphans.length
        totalCount += info.list.length
      }
      scheduleFitCommentAreas()
      if (!groups.length) return emptyCommentsBlock(bodyActiveId())
      const nodes = []
      for (const g of groups) {
        const node = g.x.node
        const num = nums.get(node.id)
        nodes.push(h('div', { class: 'wd-comment-group' },
          h('button', {
            class: 'wd-comment-grouphead', type: 'button', title: '跳到这一节',
            onClick: () => bodyJumpTo(node.id),
          },
            h('span', { class: 'wd-node-num' }, num ? num.number : ''),
            h('span', { class: 'wd-comment-group-t' }, nodeTitle(node, g.x.depth)),
            h('span', { class: 'wd-comment-group-n' }, String(g.info.list.length)),
          ),
          g.info.items.map(it => renderCommentCard(node, it.comment, { item: it })),
          g.info.orphans.map(c => renderCommentCard(node, c, { item: null })),
        ))
      }
      const listEl = h('div', { class: 'wd-comments-list wd-comments-book' }, nodes)
      if (!orphanTotal) return listEl
      return [
        h('div', { class: 'wd-comments-summary' },
          `共 ${totalCount} 条`,
          h('span', { class: 'wd-comments-orphan-n' }, ` · ${orphanTotal} 条标记已丢失`),
        ),
        listEl,
      ]
    }