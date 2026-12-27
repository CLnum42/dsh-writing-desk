/* —— 文献批注（每篇 Zotero 文献的原生批注快照）：打开已读标记、同步与清理辅助 —— */

    /** 打开一篇文献：统一切到「文献批注」并选中它（① 右栏列批注；② 大纲右栏切到文献批注并钻取）。 */
    function openRefInLibrary(refKey) {
      const key = String(refKey || '')
      const ref = (S.data.refs || []).find(r => r && String(r.key) === key)
      if (!ref) { toast('文献池里找不到这篇文献', 'warn'); return false }
      const inBoard = S.ui.mode === 'library' && S.ui.noteView === 'board'
      const book = (annotationBooks() || []).find(b => b && b.source && String(b.source.itemKey) === key) || null
      S.transient.matRefKey = key
      S.transient.annoAnchor = ''
      resetLitAnnoFilters()
      S.ui.libDetail = null
      if (book) openAnnotationBookPrep(book)
      else {
        S.transient.annoSelectMode = false
        if (S.transient.annoSel && S.transient.annoSel.clear) S.transient.annoSel.clear()
      }
      if (inBoard) {
        S.ui.boardPoolKind = 'annos'
        saveUiPrefs()
        refreshRegion('board-pool')
        return true
      }
      S.ui.libTab = 'refs'
      S.ui.noteView = 'list'
      if (S.ui.rightOpen === false) { S.ui.rightOpen = true; if (typeof S.transient.panePrefs === 'object' && S.transient.panePrefs) S.transient.panePrefs.right = true }
      closeNoteNavDrawer()
      saveUiPrefs()
      refreshRegion('lib')
      return true
    }

    /** 在 ① 素材打开一篇文献的批注清单：切到「文献批注」类别，选中所属文献并锚定某条批注（锚点为空则只选文献）。 */
    function openAnnotationBookInLibrary(note, opts = {}) {
      const itemKey = String((note && note.source && note.source.itemKey) || '')
      if (!itemKey) { toast('这条文献批注没有关联文献，无法定位', 'warn'); return false }
      if (!(S.data.refs || []).some(r => r && String(r.key) === itemKey)) { toast('这篇文献批注所属的文献已不在项目文献池里', 'warn'); return false }
      const inBoard = S.ui.mode === 'library' && S.ui.noteView === 'board'
      S.transient.matRefKey = itemKey
      S.transient.annoAnchor = String(opts.anchor || '')
      resetLitAnnoFilters()
      openAnnotationBookPrep(note)
      S.ui.libDetail = null
      if (inBoard) {
        S.ui.boardPoolKind = 'annos'
        saveUiPrefs()
        refreshRegion('board-pool')
        return true
      }
      S.ui.libTab = 'refs'
      S.ui.noteView = 'list'
      if (S.ui.rightOpen === false) { S.ui.rightOpen = true; if (typeof S.transient.panePrefs === 'object' && S.transient.panePrefs) S.transient.panePrefs.right = true }
      closeNoteNavDrawer()
      saveUiPrefs()
      refreshRegion('lib')
      return true
    }

    /** 打开一篇文献的批注前：清掉上一篇的条目筛选 / 多选；顺手清掉「新增」标记（服务端 seen + 本地乐观更新）。 */
    function openAnnotationBookPrep(note) {
      S.transient.annoSelectMode = false
      if (S.transient.annoSel && S.transient.annoSel.clear) S.transient.annoSel.clear()
      if (!note || !S.data.project) return
      const fresh = Array.isArray(note.annotations) && note.annotations.some(e => e && e.isNew)
      if (!fresh) return
      for (const e of note.annotations) if (e && e.isNew) delete e.isNew
      const cached = S.cache.noteFull && S.cache.noteFull[note.id]
      if (cached && Array.isArray(cached.annotations)) for (const e of cached.annotations) if (e && e.isNew) delete e.isNew
      if (S.transient.libListRefresh) { try { S.transient.libListRefresh() } catch { /* ignore */ } }
      try { annoBookSeenRequest(S.data.project.id, note.id).catch(() => {}) } catch { /* ignore */ }
    }

    /** 重新取回这篇文献批注并刷新当前区域（同步 / 清理后用）。 */
    async function reloadAnnotationBook(noteId) {
      if (!S.data.project || !noteId) return
      try {
        const r = await noteFullRequest(S.data.project.id, noteId)
        const full = r && r.note
        if (full) {
          S.cache.noteFull = { [noteId]: full }
          updateNoteSummary(noteId, full)
        }
      } catch { /* ignore */ }
      if (S.transient.libListRefresh) { try { S.transient.libListRefresh() } catch { /* ignore */ } }
      refreshRegion('lib')
    }

    /** 重新同步这篇文献的批注：先对账（只读）→ 作者确认 → 写入（写前自动备份）。 */
    async function syncAnnotationBookNow(note) {
      if (!S.data.project || !note) return
      if (projectIsArchived()) { toast('项目已归档，当前为只读；取消归档后才能同步批注', 'warn'); return }
      const pid = S.data.project.id
      const itemKey = (note.source && note.source.itemKey) || ''
      if (!itemKey) { toast('这篇文献批注没有关联文献，无法与 Zotero 同步', 'warn'); return }
      try {
        const chk = await annoSyncCheckRequest(pid, { itemKeys: [itemKey] })
        const hit = chk && Array.isArray(chk.items) ? chk.items[0] : null
        if (!hit) {
          await reloadAnnotationBook(note.id)
          toast('已是最新：Zotero 里的批注没有变化')
          return
        }
        const added = (hit.added || []).length
        const changed = (hit.changed || []).length
        const removed = (hit.removed || []).length
        const restored = (hit.restored || []).length
        const parts = []
        if (added) parts.push(`新增 ${added} 条`)
        if (changed) parts.push(`有更新 ${changed} 条`)
        if (removed) parts.push(`Zotero 已删除 ${removed} 条`)
        if (restored) parts.push(`恢复 ${restored} 条`)
        const ok = await confirmDialog({
          title: '同步这篇文献的批注',
          message: `Zotero 与这份文献批注有差异：${parts.join('、') || '内容有变化'}。\n\n确认后把差异写入文献批注（写前自动备份；Zotero 已删除的会先标为「Zotero 已删除」，不立即抹掉）。`,
          confirmText: '同步',
        })
        if (!ok) return
        const res = await annoSyncApplyRequest(pid, { decisions: [{ itemKey, add: true, update: true }] })
        await reloadAnnotationBook(note.id)
        const firstErr = res && Array.isArray(res.errors) && res.errors[0]
        if (firstErr) toast(`同步未全部完成：${firstErr.message || firstErr}`, 'err')
        else toast(`已同步：${parts.join('、') || '已更新'}`)
      } catch (e) {
        toast('同步批注失败：' + ((e && e.message) || String(e)), 'err')
      }
    }

    /** 清理「Zotero 已删除」的条目（这篇文献的批注保留，写前备份）。 */
    async function cleanupAnnotationBook(note) {
      if (!S.data.project || !note) return
      if (projectIsArchived()) { toast('项目已归档，当前为只读；取消归档后才能清理', 'warn'); return }
      const st = annoBookStats(note)
      if (!st.deleted) { toast('没有可清理的已删除批注'); return }
      const ok = await confirmDialog({
        title: '清理已删除的批注',
        message: `这篇文献里有 ${st.deleted} 条批注在 Zotero 里已删除。清理只从文献批注里移除这些条目（写前备份），其余批注保留。`,
        confirmText: `清理 ${st.deleted} 条`, danger: true,
      })
      if (!ok) return
      try {
        const r = await annoBookCleanupRequest(S.data.project.id, note.id)
        await reloadAnnotationBook(note.id)
        toast(`已清理 ${r && typeof r.removed === 'number' ? r.removed : st.deleted} 条已删除批注`)
      } catch (e) {
        toast('清理失败：' + ((e && e.message) || String(e)), 'err')
      }
    }

