    /* ───────────────────────── P0-6：首页「继续上次」与项目级写作位置记忆 ─────────────────────────
     * 章节 / 光标位置只存在 localStorage 的项目 UI 偏好（writing-desk:ui:<pid>），不写入项目数据；
     * 「继续上次」回到上次所在章节与光标，富文本用 ProseMirror 文档位置，纯文本回退用字符偏移。 */

    function emptyWritingCaret(pid) {
      return { projectId: pid || '', chapterId: '', offset: 0, pos: null, via: '' }
    }

    /** 从项目偏好里恢复上次章节 / 光标（loadUiPrefs 调用）；lastChapterId 指向的节点已不存在时忽略。 */
    function applyWritingPrefsFromSaved(p) {
      const pid = S.data.project && S.data.project.id
      S.transient.writingCaret = emptyWritingCaret(pid)
      S.transient.resumeWriting = null
      if (!pid || !p || typeof p !== 'object') return
      const hasChapter = id => !!(id && typeof id === 'string' && findChapter(S.data.outline || [], id))
      if (hasChapter(p.lastChapterId)) S.ui.selectedChapterId = p.lastChapterId
      const c = p.lastCaret
      if (c && typeof c === 'object' && hasChapter(c.chapterId)) {
        S.transient.writingCaret = {
          projectId: pid,
          chapterId: c.chapterId,
          offset: Math.max(0, Math.round(Number(c.offset) || 0)),
          pos: (c.pos !== null && c.pos !== undefined && isFinite(Number(c.pos))) ? Math.max(0, Math.round(Number(c.pos))) : null,
          via: c.via === 'rich' ? 'rich' : c.via === 'text' ? 'text' : '',
        }
        if (!hasChapter(p.lastChapterId)) S.ui.selectedChapterId = c.chapterId
      }
    }

    /** 记下上次写作位置并防抖写入项目 UI 偏好；info 缺省表示只更新章节（同章保留原光标）。 */
    function rememberWritingCaret(chapterId, info) {
      if (!S.data.project || !chapterId) return
      const pid = S.data.project.id
      const prev = S.transient.writingCaret && S.transient.writingCaret.projectId === pid ? S.transient.writingCaret : null
      const next = emptyWritingCaret(pid)
      next.chapterId = chapterId
      if (info && typeof info === 'object') {
        if (info.offset !== undefined && info.offset !== null && isFinite(Number(info.offset))) next.offset = Math.max(0, Math.round(Number(info.offset)))
        if (info.pos !== undefined && info.pos !== null && isFinite(Number(info.pos))) next.pos = Math.max(0, Math.round(Number(info.pos)))
        next.via = info.via === 'rich' ? 'rich' : info.via === 'text' ? 'text' : ''
      } else if (prev && prev.chapterId === chapterId) {
        next.offset = prev.offset
        next.pos = prev.pos
        next.via = prev.via
      }
      S.transient.writingCaret = next
      if (S.transient.writingCaretTimer) { try { clearTimeout(S.transient.writingCaretTimer) } catch { /* ignore */ } }
      S.transient.writingCaretTimer = setTimeout(() => {
        S.transient.writingCaretTimer = null
        if (!S.data.project || S.data.project.id !== pid) return
        try { saveUiPrefs() } catch { /* ignore */ }
      }, 250)
    }

    /** 把「继续上次」待恢复的位置应用到富文本句柄：优先文档位置，其次纯文本偏移，最后普通聚焦。 */
    function applyResumeToRichHandle(chapterId, handle) {
      const r = S.transient.resumeWriting
      if (!r || !handle || r.chapterId !== chapterId) return false
      if (!S.data.project || r.projectId !== S.data.project.id) { S.transient.resumeWriting = null; return false }
      const c = r.caret || {}
      try {
        if (c.via === 'rich' && Number.isFinite(c.pos) && typeof handle.focusAtDocPos === 'function' && handle.focusAtDocPos(c.pos)) {
          S.transient.resumeWriting = null
          return true
        }
        if (Number.isFinite(c.offset) && c.offset > 0 && typeof handle.focusAtPlainOffset === 'function' && handle.focusAtPlainOffset(c.offset)) {
          S.transient.resumeWriting = null
          return true
        }
        if (typeof handle.focusAtDocPos === 'function' && Number.isFinite(c.pos) && handle.focusAtDocPos(c.pos)) {
          S.transient.resumeWriting = null
          return true
        }
        if (typeof handle.focusAtPlainOffset === 'function' && handle.focusAtPlainOffset(c.offset || 0)) {
          S.transient.resumeWriting = null
          return true
        }
        handle.focus()
      } catch { /* ignore */ }
      S.transient.resumeWriting = null
      return true
    }

    /** 富文本编辑器挂载 / 注册完成时调用；没有待恢复位置则无操作。 */
    function maybeApplyResumeWriting(chapterId, handle) {
      if (!S.transient.resumeWriting || S.transient.resumeWriting.chapterId !== chapterId) return false
      return applyResumeToRichHandle(chapterId, handle)
    }

    /** 纯文本回退面：按字符偏移落光标。 */
    function tryResumeWritingTextarea() {
      const r = S.transient.resumeWriting
      if (!r || !S.data.project || r.projectId !== S.data.project.id) return false
      let ta = null
      try { ta = typeof draftTextareaOf === 'function' ? draftTextareaOf(r.chapterId) : null } catch { ta = null }
      if (!ta && rootEl) {
        try { ta = rootEl.querySelector(`.wd-draft[data-chapter-id="${r.chapterId}"]`) || null } catch { ta = null }
      }
      if (!ta) return false
      const hit = findChapter(S.data.outline || [], r.chapterId)
      const len = String(hit && hit.node ? hit.node.draft || '' : '').length
      const p = Math.max(0, Math.min(len, Math.round(Number(r.caret && r.caret.offset) || 0)))
      try {
        ta.focus({ preventScroll: true })
        if (typeof ta.setSelectionRange === 'function') ta.setSelectionRange(p, p)
      } catch { /* ignore */ }
      S.transient.caret = { chapterId: r.chapterId, start: p, end: p }
      S.transient.resumeWriting = null
      try { rememberWritingCaret(r.chapterId, { offset: p, pos: null, via: 'text' }) } catch { /* ignore */ }
      return true
    }

    /** 进入项目后（点「继续上次」）安排一次光标恢复：富文本在挂载回调里落位，纯文本回退稍后直接落位。 */
    function beginResumeWriting() {
      if (!S.data.project) return
      const flat = flatten(S.data.outline || [])
      const cid = (S.ui.selectedChapterId && findChapter(S.data.outline || [], S.ui.selectedChapterId))
        ? S.ui.selectedChapterId
        : (flat.length ? flat[0].node.id : null)
      if (!cid) return
      S.ui.selectedChapterId = cid
      const pid = S.data.project.id
      const wc = S.transient.writingCaret
      const caret = (wc && wc.projectId === pid && wc.chapterId === cid)
        ? { offset: wc.offset || 0, pos: wc.pos, via: wc.via || '' }
        : { offset: 0, pos: null, via: '' }
      S.transient.resumeWriting = { projectId: pid, chapterId: cid, caret }
      if (S.ui.mode === 'body') {
        setTimeout(() => {
          if (!S.data.project || S.data.project.id !== pid || disposed) return
          try { if (typeof bodyJumpTo === 'function') bodyJumpTo(cid) } catch { /* ignore */ }
          setTimeout(() => { try { tryResumeWritingTextarea() } catch { /* ignore */ } }, 80)
        }, 50)
      } else {
        setTimeout(() => {
          if (!S.data.project || S.data.project.id !== pid || disposed) return
          const entry = S.transient.richChapterEditors && S.transient.richChapterEditors.get ? S.transient.richChapterEditors.get(cid) : null
          if (entry && entry.handle && applyResumeToRichHandle(cid, entry.handle)) return
          try { tryResumeWritingTextarea() } catch { /* ignore */ }
        }, 90)
      }
    }

    /** 项目卡是否显示「继续上次」（已归档只读项目不显示）。 */
    function homeContinueLabel() { return tr('home.continueLast') }
