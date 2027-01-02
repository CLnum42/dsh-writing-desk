    /**
     * 笔记清单搜索：本地先按标题 / 预览 / 标签即时筛选；防抖后向服务端按「全文」检索并回填命中 id。
     * 列表摘要只带 120 字预览，长笔记里靠后的词本地搜不到，服务端结果命中后以它为准（其它类型 / 颜色筛选仍本地叠加）。
     */
    function scheduleNoteSearch(raw) {
      const q = String(raw || '').trim().toLowerCase()
      if (S.transient.noteSearchTimer) { clearTimeout(S.transient.noteSearchTimer); S.transient.noteSearchTimer = null }
      if (!q || !S.data.project) { S.transient.noteSearchHits = null; return }
      if (S.transient.noteSearchHits && S.transient.noteSearchHits.q !== q) S.transient.noteSearchHits = null
      S.transient.noteSearchTimer = setTimeout(async () => {
        S.transient.noteSearchTimer = null
        const pid = S.data.project && S.data.project.id
        if (!pid) return
        const seq = ++S.transient.noteSearchSeq
        try {
          const r = await api(`/projects/${pid}/notes?summary=1&q=${encodeURIComponent(q)}`)
          if (seq !== S.transient.noteSearchSeq || disposed) return
          if (!S.data.project || S.data.project.id !== pid) return
          if (S.ui.noteFilter.trim().toLowerCase() !== q) return
          S.transient.noteSearchHits = { q, ids: (r && Array.isArray(r.notes) ? r.notes : []).map(n => n.id) }
          // 只重画结果列表：② 不重建搜索框 / 详情，① 只重画中栏清单
          if (S.ui.mode === 'library' && S.ui.noteView === 'board') boardPaintPool()
          else if (S.transient.libListRefresh) S.transient.libListRefresh()
        } catch { /* 网络失败时退回本地预览筛选 */ }
      }, 220)
    }

    /** 离开项目 / 卸载时取消在途全文搜索。 */
    function resetNoteSearch() {
      if (S.transient.noteSearchTimer) { clearTimeout(S.transient.noteSearchTimer); S.transient.noteSearchTimer = null }
      S.transient.noteSearchSeq++
      if (S && S.transient) S.transient.noteSearchHits = null
    }

    /**
     * 作废笔记全文缓存并让在途全文响应失效：
     *   · 传 ids 数组时只作废这些条目（如批量改标签后整条替换）；否则清空全部（Zotero 同步 / 批注同步 / 导入 / 清缓存）。
     *   · noteFullEpoch 递增后，作废前发出的请求即使晚回来也不会写回缓存或覆盖新摘要。
     */
    function invalidateNoteFullCache(ids) {
      if (!S.cache.noteFull || typeof S.cache.noteFull !== 'object') S.cache.noteFull = {}
      if (!S.cache.noteFullPending || typeof S.cache.noteFullPending.delete !== 'function') S.cache.noteFullPending = new Map()
      if (!S.cache.noteFullFailed || typeof S.cache.noteFullFailed.delete !== 'function') S.cache.noteFullFailed = new Set()
      if (Array.isArray(ids)) {
        for (const id of ids) {
          if (!id) continue
          delete S.cache.noteFull[id]
          try { S.cache.noteFullPending.delete(id) } catch { /* ignore */ }
          try { S.cache.noteFullFailed.delete(id) } catch { /* ignore */ }
        }
      } else {
        S.cache.noteFull = {}
        try { S.cache.noteFullPending.clear() } catch { S.cache.noteFullPending = new Map() }
        try { S.cache.noteFullFailed.clear() } catch { S.cache.noteFullFailed = new Set() }
      }
      S.cache.noteFullEpoch = (S.cache.noteFullEpoch || 0) + 1
    }

    /** Lazily fetch one note's full body (the project list only carries previews). */
    async function ensureNoteFull(noteId) {
      if (!S.data.project || !noteId) return null
      const pid = S.data.project.id
      const epoch = S.cache.noteFullEpoch || 0
      const sameSnapshot = () => !disposed && !!(S.data.project && S.data.project.id === pid) && (S.cache.noteFullEpoch || 0) === epoch
      const idx = S.data.notes.findIndex(n => n.id === noteId)
      const cur = idx >= 0 ? S.data.notes[idx] : null
      if (cur && cur.content !== undefined) return cur
      if (S.cache.noteFull[noteId]) {
        updateNoteSummary(noteId, S.cache.noteFull[noteId])
        return idx >= 0 ? S.data.notes[idx] : S.cache.noteFull[noteId]
      }
      if (!S.cache.noteFullPending || typeof S.cache.noteFullPending.get !== 'function') S.cache.noteFullPending = new Map()
      const pending = S.cache.noteFullPending.get(noteId)
      if (pending) return pending
      const req = api(`/projects/${pid}/notes/${noteId}`).then(r => {
        if (!sameSnapshot()) return null
        if (r && r.note) {
          S.cache.noteFull[noteId] = r.note
          updateNoteSummary(noteId, r.note)
          return r.note
        }
        return null
      }).catch(e => {
        if (sameSnapshot()) toast(tr('lib.note.failedReadNoteFullText') + e.message, 'err')
        return null
      }).finally(() => {
        try { if (S.cache.noteFullPending.get(noteId) === req) S.cache.noteFullPending.delete(noteId) } catch { /* ignore */ }
      })
      S.cache.noteFullPending.set(noteId, req)
      return req
    }
