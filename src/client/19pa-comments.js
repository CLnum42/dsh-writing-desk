/* ───────────────────────── 注释：学术脚注 / 尾注的正文锚点与右栏卡片 ─────────────────────────
     *
     * 数据模型（章节节点上，随大纲保存；正文只多一个紧凑标记 [^n]）：
     *   comments: [{ id, marker, body, quote, createdAt, updatedAt }]
     * - marker 是章节内编号（1..），与正文 [^n] 一一对应；按正文出现顺序自动重排。
     * - body 是注释内容；quote 是创建时摘录的上下文，标记丢失时仍能看出它原本注哪一句。
     * - 注释就是文章 / 书籍本身的注，一律参与导出（批次 2 去掉了「可导出」开关与备忘态；旧数据里的 exportable 字段忽略）。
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
    function clearRemovedCommentCache() { S.cache.removedCommentUndoCache.clear() }
    function rememberRemovedComment(chapter, comment) {
      if (!chapter || !comment || !comment.id) return
      const key = chapter.id + ':' + comment.id
      let copy
      try { copy = JSON.parse(JSON.stringify(comment)) } catch { copy = { ...comment } }
      copy.marker = Number(copy.marker) || 0
      if (S.cache.removedCommentUndoCache.size >= 200) {
        const first = S.cache.removedCommentUndoCache.keys().next().value
        if (first !== undefined) S.cache.removedCommentUndoCache.delete(first)
      }
      S.cache.removedCommentUndoCache.set(key, { chapterId: chapter.id, marker: copy.marker, comment: copy, at: Date.now() })
    }

    /** 编辑器撤销把某个已删注释的正文标记恢复回来时，按 cid（或旧节点的同号标记）接回原注释。 */
    function restoreUndoneCommentsFromDoc(chapter) {
      if (!chapter || !chapter.doc || !S.cache.removedCommentUndoCache.size) return []
      const refs = collectCommentRefs(chapter.doc, { raw: true })
      const restored = []
      const usedRef = new Set()
      const now = Date.now()
      for (const [key, rec] of Array.from(S.cache.removedCommentUndoCache.entries())) {
        if (rec.chapterId !== chapter.id) continue
        if (now - rec.at > 60000) { S.cache.removedCommentUndoCache.delete(key); continue }
        const list = commentsOf(chapter)
        if (list.some(c => c.id === rec.comment.id)) { S.cache.removedCommentUndoCache.delete(key); continue }
        const idx = refs.findIndex((r, i) => !usedRef.has(i) && ((r.cid && r.cid === rec.comment.id) || (!r.cid && r.marker === rec.marker)))
        if (idx < 0) continue
        usedRef.add(idx)
        const c = JSON.parse(JSON.stringify(rec.comment))
        c.marker = refs[idx].marker
        list.push(c)
        chapter.comments = list
        S.cache.removedCommentUndoCache.delete(key)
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
      for (const x of (flatten(S.data.outline || []))) {
        if (!x || !x.node) continue
        const r = renumberChapterComments(x.node, { remember: false })
        dropped += r.removed
        if (r.changed) changed = true
      }
      return { dropped, changed }
    }

    /** 去掉摘录里的行内 Markdown 标记（加粗 **x** / 斜体 *x* / 行内代码 / 链接），与正文渲染保持一致。 */
    function commentSnippetPlainText(raw) {
      return String(raw || '')
        // 富文本正文里的字面星号在 Markdown 草稿中会写成 \*\*；先还原转义，再去掉行内标记
        .replace(/\\([\\`*_{}\[\]()#+\-.!])/g, '$1')
        .replace(/\*\*([^*\n]+)\*\*/g, '$1')
        .replace(/__([^_\n]+)__/g, '$1')
        .replace(/\*([^*\n]+)\*/g, '$1')
        .replace(/`([^`\n]+)`/g, '$1')
        .replace(/\[([^\]\n]+)\]\([^)\n]+\)/g, '$1')
        // 结构标记（引用 / 笔记链接 / 批注链接 / 图表题注等）不是正文文字，摘录时整段剔除，避免露出 [[cite:KEY]] 这类内部语法
        .replace(/\[\[(?:cite|note|chat|anno|xref|figure|tablecap|tablenote):[^\]]*\]\]/g, '')
    }

    /** 取注释对应的上下文摘录：优先取标记前后的当前正文，其次用创建时保存的 quote。 */
    function commentContextQuote(chapter, comment, item) {
      const text = String((chapter && chapter.draft) || '')
      if (item) {
        // 先清洗完整前后文再截取首尾，避免从结构标记中间切断后残留半截 token
        const before = commentSnippetPlainText(text.slice(0, item.start)).replace(/\[\^\d{1,4}\]/g, '').replace(/\s+/g, ' ').trim().slice(-28)
        const after = commentSnippetPlainText(text.slice(item.end)).replace(/\[\^\d{1,4}\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 24)
        const ctx = [before, after].filter(Boolean).join(' ').trim()
        if (ctx) return (before ? '…' : '') + ctx + (after ? '' : '…')
      }
      return commentSnippetPlainText(comment.quote) || tr('review.bodyMarkerRemoved')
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
        const rawSel = commentSnippetPlainText(text.slice(Math.max(0, Math.min(text.length, selection.start)), end)).replace(/\s+/g, ' ').trim()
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
        const before = commentSnippetPlainText(text.slice(0, pos)).replace(/\[\^\d{1,4}\]/g, '').replace(/\s+/g, ' ').trim()
        if (before) quote = before.slice(-36)
      }
      const list = commentsOf(chapter)
      const maxMarker = list.reduce((m, c) => Math.max(m, Number(c.marker) || 0), 0)
      const marker = maxMarker + 1
      const now = new Date().toISOString()
      const id = newCommentId()
      const comment = { id, marker, body: '', quote, createdAt: now, updatedAt: now }
      chapter.comments = [...list, comment]
      chapter.draft = text.slice(0, pos) + `[^${marker}]` + text.slice(pos)
      renumberChapterComments(chapter)
      scheduleSave()
      return { chapter, comment: list.find(c => c.id === id) || comment }
    }

    /* —— 交互：从选区 / 光标新建注释 —— */

    function selectionForChapter(chapterId) {
      const s = S.transient.sel
      return (s && s.chapterId === chapterId && typeof s.start === 'number' && typeof s.end === 'number' && s.end >= s.start) ? { start: s.start, end: s.end } : null
    }
    /** 找当前应插入注释的富文本编辑器：④ 优先光标/最近激活所在节，③ 优先本章挂载编辑器。 */
    function richEntryForNewComment(chapterId, node) {
      const eds = S.transient.richChapterEditors; if (!eds || !eds.get) return null
      const alive = e => !!(e && e.chapter && e.handle && e.handle.view && (!e.handle.view.dom || e.handle.view.dom.isConnected !== false))
      if (S.ui.mode !== 'body' && alive(eds.get(chapterId))) return eds.get(chapterId)
      const active = activeRichBodyEntry(); if (alive(active) && (S.ui.mode === 'body' || (node && (active.chapter.id === node.id || findChapter([node], active.chapter.id))))) return active
      return alive(eds.get(chapterId)) ? eds.get(chapterId) : null
    }
    /** 当前光标 / 选区处新建注释：富文本走编辑器选区插 comment_ref 节点，纯文本退回 draft 插入；随后打开注释编辑卡。 */
    function createCommentAtCurrentPosition(chapterId) {
      if (projectIsArchived()) { toast(tr('editor.projectIsArchivedReadOnly'), 'warn'); return null }
      const hit = findChapter(S.data.outline || [], chapterId)
      if (!hit) return null
      const node = hit.node, re = richEntryForNewComment(chapterId, node)
      if (re) {
        const ch = re.chapter, handle = re.handle, st = handle.view.state, sel = st.selection
        let quote = ''; try { quote = (sel.from !== sel.to ? st.doc.textBetween(sel.from, sel.to, ' ') : st.doc.textBetween(Math.max(0, sel.from - 60), sel.from, ' ', ' ')).replace(/\s+/g, ' ').trim() } catch { /* ignore */ }
        quote = sel.from !== sel.to ? quote.slice(0, 120) : quote.slice(-36)
        const list = commentsOf(ch), marker = list.reduce((m, c) => Math.max(m, Number(c.marker) || 0), 0) + 1, now = new Date().toISOString()
        const comment = { id: newCommentId(), marker, body: '', quote, createdAt: now, updatedAt: now }
        ch.comments = [...list, comment]
        if (insertRichEditorMarker(handle, 'comment_ref', { marker, cid: comment.id })) {
          S.transient.sel = null; S.transient.pendingNewCommentId = comment.id; S.transient.activeCommentId = comment.id
          if (S.ui.mode === 'body') { S.ui.selectedChapterId = ch.id; S.transient.bodyFocusId = ch.id; S.ui.bodyRightTab = 'comments'; S.ui.bodyPane = true } else S.ui.matTab = 'comments'
          S.ui.rightOpen = true; S.ui.focusMode = false; if (S.transient.panePrefs) S.transient.panePrefs.right = true
          try { closeSelToolbar(); saveUiPrefs(); refreshMaterialPane() } catch { /* ignore */ }
          setActiveCommentCard(comment.id)
          setTimeout(() => {
            S.transient.pendingNewCommentId = null
            try {
              const mk = handle.view && handle.view.dom ? handle.view.dom.querySelector(`[data-comment-marker="${comment.marker}"]`) : null
              openRichCommentPopover(mk || (rootEl && rootEl.querySelector(`.wd-comment-card[data-comment-id="${comment.id}"]`)) || (handle.view && handle.view.dom), handle, ch, comment, { isNew: true })
            } catch { /* ignore */ }
          }, 30)
          return comment
        }
        ch.comments = list
      }
      const r = addCommentToChapter(node, selectionForChapter(node.id))
      if (!r) return null
      S.transient.pendingNewCommentId = r.comment.id
      S.transient.activeCommentId = r.comment.id
      revealCommentAfterAdd(node, r.comment.id)
      return r.comment
    }

    function createCommentFromSelection(sel) {
      if (projectIsArchived()) { toast(tr('editor.projectIsArchivedReadOnly'), 'warn'); return null }
      if (!sel || !sel.chapterId) return null
      const hit = findChapter(S.data.outline || [], sel.chapterId)
      if (!hit) return null
      const r = addCommentToChapter(hit.node, { start: sel.start, end: sel.end })
      if (!r) return null
      S.transient.pendingNewCommentId = r.comment.id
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
        if (S.transient.panePrefs) S.transient.panePrefs.right = true
        S.ui.focusMode = false
        saveUiPrefs()
        const scroller = rootEl && rootEl.querySelector('.wd-body-scroll')
        if (!rootEl || !scroller || !rootEl.querySelector('[data-region="body-checks"]')) {
          render()
        } else {
          if (rootEl.querySelector(`.wd-body-sec[data-chapter-id="${chapter.id}"]`)) refreshRegion('body:' + chapter.id)
          else bodyJumpTo(chapter.id)
          refreshRegion('body-checks')
          // 右栏重绘后，左栏大纲与右栏「各节状态」的高亮一起跟到新注释所在的那一节
          bodyMarkActive()
        }
      } else {
        S.ui.matTab = 'comments'
        S.ui.rightOpen = true
        if (S.transient.panePrefs) S.transient.panePrefs.right = true
        S.ui.focusMode = false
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
      const isNew = S.transient.pendingNewCommentId === commentId
      if (isNew) S.transient.pendingNewCommentId = null
      if (hit && comment) openRichCommentPopover(anchor, null, hit.node, comment, { ...(isNew ? { isNew: true } : {}), renumberChapter: renumberRichChapter })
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
      if (!S.transient.richChapterEditors || !S.transient.richChapterEditors.get) return false
      const entry = S.transient.richChapterEditors.get(chapterId)
      if (!entry || !entry.handle || !entry.handle.view) return false
      const viewDom = entry.handle.view.dom
      if (viewDom && viewDom.isConnected === false) return false
      if (entry.host && entry.host.isConnected === false) return false
      const marker = Number(comment.marker)
      const ok = focusRichEditorMarker(entry.handle, 'comment_ref', { marker })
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
      if (S.ui.mode !== 'body' || !rootEl) return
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
        if (!S.transient.bodyMounted.has(chapter.id)) { S.transient.bodyMounted.add(chapter.id); bodyRemountSection(chapter.id) }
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
        if (S.transient.panePrefs) S.transient.panePrefs.right = true
        S.ui.focusMode = false
        saveUiPrefs()
        if (!paneOpen || !tabOk || !rootEl || !rootEl.querySelector('[data-region="body-checks"]')) {
          render()
          bodyJumpTo(chapterId)
          revealCommentInEditor(chapterId, commentId)
        } else {
          if (!S.transient.bodyMounted.has(chapterId)) { S.transient.bodyMounted.add(chapterId); bodyRemountSection(chapterId) }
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
        S.ui.rightOpen = true
        if (S.transient.panePrefs) S.transient.panePrefs.right = true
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
        try { refreshChapterCommitButton(chapter); refreshFlowNavBadges() } catch { /* ignore */ }
        if (rootEl && rootEl.querySelector('[data-region="materials"]')) refreshRegion('materials')
        if (active !== undefined) setTimeout(() => setActiveCommentCard(active), 20)
      }
    }

    async function deleteComment(chapterId, commentId) {
      if (projectIsArchived()) { toast(tr('review.projectIsArchivedReadOnly'), 'warn'); return false }
      const pid = S.data.project && S.data.project.id
      const hit = findChapter(S.data.outline || [], chapterId)
      if (!hit) return
      const chapter = hit.node
      const list = commentsOf(chapter)
      const comment = list.find(c => c.id === commentId)
      if (!comment) return
      const hasMarker = Number(comment.marker) > 0
      const ok = await confirmDialog({
        title: tr('review.deleteNote'),
        message: (hasMarker ? tr('review.deleteMarkerMessage', { marker: comment.marker }) : (tr('review.deleteThisNoteWhoseBody'))),
        confirmText: tr('review.deleteNote'),
        cancelText: tr('common.cancel'),
        danger: true,
      })
      if (!ok) return
      if (!S.data.project || S.data.project.id !== pid) return false
      if (projectIsArchived()) { toast(tr('review.projectIsArchivedReadOnly'), 'warn'); return false }
      const markerNum = Number(comment.marker) || 0
      chapter.comments = list.filter(c => c.id !== commentId)
      if (!chapter.comments.length) delete chapter.comments
      const richHandle = S.transient.richChapterEditors && S.transient.richChapterEditors.get
        ? S.transient.richChapterEditors.get(chapter.id)
        : null
      let markerRemovedInRich = false
      if (hasMarker && richHandle) {
        try {
          markerRemovedInRich = removeRichEditorMarkerByAttrs(richHandle, 'comment_ref', { marker: markerNum })
            || removeRichEditorMarkerByAttrs(richHandle, 'comment_ref', { cid: commentId })
        } catch { markerRemovedInRich = false }
      }
      if (markerRemovedInRich) renumberRichChapter(chapter, richHandle)
      else renumberChapterComments(chapter)
      if (S.transient.activeCommentId === commentId) S.transient.activeCommentId = null
      scheduleSave()
      commentDraftChangedRefresh(chapter, { draftChanged: hasMarker, activeId: S.transient.activeCommentId })
    }

    /** 孤立注释（标记丢了）重新插回正文：优先插在当前光标处，否则插到该章末尾。 */
    function reinsertCommentMarker(chapter, commentId) {
      if (projectIsArchived()) { toast(tr('review.projectIsArchivedReadOnly2'), 'warn'); return }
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

    /** 注释正文变化后，就地刷新提交按钮与状态点（不重建右栏，不打断输入）。 */
    function refreshCommentCommitUI(chapter) {
      try {
        if (S.ui.mode === 'body') refreshBodyMeta(chapter.id, { skipPane: true })
        else {
          refreshChapterCommitButton(chapter)
          refreshFlowNavBadges()
        }
      } catch { /* ignore */ }
    }

    /* —— 正文标记点击：自动高亮并切到右栏对应注释 —— */
