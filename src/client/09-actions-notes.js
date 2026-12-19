    /* ───────────────────────── actions: notes ───────────────────────── */

    /** Mirrors the server-side check so legacy notes imported before the flag existed still get a warning. */
    function noteLooksTruncated(content) {
      const s = String(content || '').trim()
      if (!s || s.length > 400) return false
      if (!/^<[a-zA-Z!]/.test(s)) return false
      return !/<\/[a-zA-Z][^>]*>\s*$/.test(s)
    }

    function isNoteTruncated(note) {
      return !!(note && (note.truncated || noteLooksTruncated(note.content)))
    }

    /** 列表 / 卡片上的一句话预览：图片笔记没有正文时显示「［图片］」。 */
    function noteListPreview(n, maxLen = 90) {
      const plain = notePlainText(noteText(n)).replace(/\s+/g, ' ').trim()
      if (plain) return plain.slice(0, maxLen)
      const src = (n && n.source) || {}
      if (src.kind === 'image-file') return '［图片］' + (src.fileName ? ' ' + src.fileName : '')
      if (n && n.kind === 'image-note') return '［图片］'
      return ''
    }

    /** Full body when it is loaded, otherwise the 120-char preview carried by the list. */
    function noteText(n) {
      if (!n) return ''
      return String(n.content !== undefined ? n.content : (n.preview || ''))
    }

    let noteSearchTimer = null
    let noteSearchSeq = 0

    /**
     * 笔记清单搜索：本地先按标题 / 预览 / 标签即时筛选；防抖后向服务端按「全文」检索并回填命中 id。
     * 列表摘要只带 120 字预览，长笔记里靠后的词本地搜不到，服务端结果命中后以它为准（其它类型 / 颜色筛选仍本地叠加）。
     */
    function scheduleNoteSearch(raw) {
      const q = String(raw || '').trim().toLowerCase()
      if (noteSearchTimer) { clearTimeout(noteSearchTimer); noteSearchTimer = null }
      if (!q || !S.data.project) { S.transient.noteSearchHits = null; return }
      if (S.transient.noteSearchHits && S.transient.noteSearchHits.q !== q) S.transient.noteSearchHits = null
      noteSearchTimer = setTimeout(async () => {
        noteSearchTimer = null
        const pid = S.data.project && S.data.project.id
        if (!pid) return
        const seq = ++noteSearchSeq
        try {
          const r = await api(`/projects/${pid}/notes?summary=1&q=${encodeURIComponent(q)}`)
          if (seq !== noteSearchSeq || disposed) return
          if (!S.data.project || S.data.project.id !== pid) return
          if (S.ui.noteFilter.trim().toLowerCase() !== q) return
          S.transient.noteSearchHits = { q, ids: (r && Array.isArray(r.notes) ? r.notes : []).map(n => n.id) }
          if (typeof libListRefresh === 'function' && libListRefresh) libListRefresh()
          if (typeof boardPaintPool === 'function') boardPaintPool()
        } catch { /* 网络失败时退回本地预览筛选 */ }
      }, 220)
    }

    /** 离开项目 / 卸载时取消在途全文搜索。 */
    function resetNoteSearch() {
      if (noteSearchTimer) { clearTimeout(noteSearchTimer); noteSearchTimer = null }
      noteSearchSeq++
      if (S && S.transient) S.transient.noteSearchHits = null
    }

    /** Lazily fetch one note's full body (the project list only carries previews). */
    async function ensureNoteFull(noteId) {
      if (!S.data.project || !noteId) return null
      const idx = S.data.notes.findIndex(n => n.id === noteId)
      const cur = idx >= 0 ? S.data.notes[idx] : null
      if (cur && cur.content !== undefined) return cur
      if (S.cache.noteFull[noteId]) {
        if (idx >= 0) S.data.notes[idx] = { ...S.data.notes[idx], ...S.cache.noteFull[noteId] }
        return idx >= 0 ? S.data.notes[idx] : S.cache.noteFull[noteId]
      }
      try {
        const r = await api(`/projects/${S.data.project.id}/notes/${noteId}`)
        if (r && r.note) {
          S.cache.noteFull[noteId] = r.note
          const i = S.data.notes.findIndex(n => n.id === noteId)
          if (i >= 0) S.data.notes[i] = { ...S.data.notes[i], ...r.note }
          return r.note
        }
      } catch (e) { toast('读取笔记全文失败：' + e.message, 'err') }
      return null
    }

    /**
     * 打开一条笔记（含新建）：统一在资料库右栏阅读 / 编辑，不再弹模态窗。
     * 写作模式的「本节资料板」里点「打开编辑」会切到资料库并直接显示这条笔记。
     */
    async function openNoteModal(noteId) {
      if (!S.data.project) return
      const id = noteId || null
      if (id && !(await ensureNoteFull(id))) return
      if (!S.data.project) return
      if (!(await flushLibDetailNote())) return
      if (S.ui.mode === 'library') { openLibDetail('note', id); return }
      resetLibDetail()
      S.ui.mode = 'library'
      S.ui.libTab = 'notes'
      S.ui.libDetail = { kind: 'note', id }
      syncLibDetailState()
      saveUiPrefs()
      render()
      if (libDetailState && libDetailState.mode === 'edit') focusLibDetailNote(!id)
    }

    async function importZoteroNotes() {
      if (!S.data.project) return
      if (S.transient._importingNotes) return
      S.transient._importingNotes = true
      const ac = new AbortController()
      const note = progressToast({ title: '正在从 Zotero 导入阅读笔记与批注…', onCancel: () => ac.abort() })
      const refreshNotes = async () => {
        try { S.data.notes = (await api(`/projects/${S.data.project.id}/notes?summary=1`)).notes || S.data.notes } catch { /* ignore */ }
        S.cache.noteFull = {}
        S.ui.libTab = 'notes'
        refreshChapterView()
      }
      let result = null
      try {
        await postSse(`/projects/${S.data.project.id}/notes/import-zotero`, { stream: true }, ac.signal, evt => {
          if (evt.type === 'progress') {
            note.update(evt.done, evt.total, `正在从 Zotero 导入批注 ${Math.min(evt.done + 1, evt.total)}/${evt.total}${evt.title ? '\n' + evt.title : ''}`)
          } else if (evt.type === 'done') {
            result = evt
          }
        })
        if (!result) throw new Error('导入中断：没有收到完成事件')
        await refreshNotes()
        const r = result
        const summary = r.added || r.updated || r.skipped
          ? `新增 ${r.added} 条，更新 ${r.updated} 条${r.skipped ? `，跳过 ${r.skipped} 条（你手动修改过，已保留）` : ''}`
          : ''
        note.finish(summary ? `已导入 Zotero 批注：${summary}` : '没有找到可导入的 Zotero 批注（仅导入有文字或评论的批注）')
      } catch (e) {
        if (ac.signal.aborted || (e && e.name === 'AbortError')) {
          // 断开后服务端会停止抓取，并把已抓到的批注入库；稍后刷新两次列表以反映最终结果
          note.finish('已取消导入：已抓到的批注会随后入库', 'warn')
          setTimeout(refreshNotes, 3000)
          setTimeout(refreshNotes, 10000)
        } else {
          note.finish('导入失败：' + e.message, 'err')
        }
      } finally { S.transient._importingNotes = false }
    }
