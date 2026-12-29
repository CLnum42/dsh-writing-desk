/* —— 文献批注（每篇 Zotero 文献的原生批注快照）：打开已读标记、同步与清理辅助 —— */

    /** 打开一篇文献：统一切到「文献批注」并选中它（① 右栏列批注；② 大纲右栏切到文献批注并钻取）。 */
    function openRefInLibrary(refKey) {
      const key = String(refKey || '')
      const ref = (S.data.refs || []).find(r => r && String(r.key) === key)
      if (!ref) { toast(tr('lib.detail.referenceNotFoundReferencePool'), 'warn'); return false }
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
      if (!itemKey) { toast(tr('lib.detail.thisReferenceAnnotationHasNo'), 'warn'); return false }
      if (!(S.data.refs || []).some(r => r && String(r.key) === itemKey)) { toast(tr('lib.detail.referenceThisReferenceAnnotationIs'), 'warn'); return false }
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
      // 调用方会在设置好当前文献 / 选中层后统一刷新；这里不再提前重绘一次（否则 ② 右栏会先按旧状态刷一遍）
      try { annoBookSeenRequest(S.data.project.id, note.id).catch(() => {}) } catch { /* ignore */ }
    }

    /** 重新取回这篇文献批注并刷新当前区域（同步 / 清理后用）；切项目后丢弃旧项目的回包。 */
    async function reloadAnnotationBook(noteId) {
      if (!S.data.project || !noteId) return
      const pid = S.data.project.id
      const sameProject = () => !!(S.data.project && S.data.project.id === pid)
      try {
        const r = await noteFullRequest(pid, noteId)
        if (!sameProject()) return
        const full = r && r.note
        if (full) {
          S.cache.noteFull = S.cache.noteFull || {}
          S.cache.noteFull[noteId] = full
          updateNoteSummary(noteId, full)
        }
      } catch { if (!sameProject()) return }
      if (sameProject()) refreshMaterialViews()
    }

    /** 重新同步这篇文献的批注：先对账（只读）→ 作者确认 → 写入（写前自动备份）。 */
    async function syncAnnotationBookNow(note) {
      if (!S.data.project || !note) return
      if (projectIsArchived()) { toast(tr('lib.import.projectIsArchivedReadOnly2'), 'warn'); return }
      const pid = S.data.project.id
      const sameProject = () => !!(S.data.project && S.data.project.id === pid)
      const itemKey = (note.source && note.source.itemKey) || ''
      if (!itemKey) { toast(tr('lib.detail.thisReferenceAnnotationHasNo2'), 'warn'); return }
      try {
        const chk = await annoSyncCheckRequest(pid, { itemKeys: [itemKey] })
        if (!sameProject()) return
        const hit = chk && Array.isArray(chk.items) ? chk.items[0] : null
        if (!hit) {
          await reloadAnnotationBook(note.id)
          if (sameProject()) toast(tr('lib.detail.upDateAnnotationsZoteroHave'))
          return
        }
        const added = (hit.added || []).length
        const changed = (hit.changed || []).length
        const removed = (hit.removed || []).length
        const restored = (hit.restored || []).length
        const parts = []
        if (added) parts.push(tr('lib.detail.diffAddedPart', { n: added }))
        if (changed) parts.push(tr('lib.detail.diffUpdatedPart', { n: changed }))
        if (removed) parts.push(tr('lib.detail.diffRemovedPart', { n: removed }))
        if (restored) parts.push(tr('lib.detail.diffRestoredPart', { n: restored }))
        const ok = await confirmDialog({
          title: tr('lib.detail.syncThisReferenceSAnnotations'),
          message: (tr('lib.detail.zoteroDiffConfirmMsg', { parts: parts.join(tr('lib.ref.listSep')) || tr('lib.detail.contentChangedFallback') })),
          confirmText: tr('lib.import.sync'),
        })
        if (!ok || !sameProject()) return
        const res = await annoSyncApplyRequest(pid, { decisions: [{ itemKey, add: true, update: true }] })
        if (!sameProject()) return
        await reloadAnnotationBook(note.id)
        if (!sameProject()) return
        const firstErr = res && Array.isArray(res.errors) && res.errors[0]
        if (firstErr) toast(tr('lib.detail.syncIncompleteToast', { err: firstErr.message || firstErr }), 'err')
        else toast(tr('lib.detail.syncedWithPartsToast', { parts: parts.join(tr('lib.ref.listSep')) || tr('lib.detail.updatedFallback') }))
      } catch (e) {
        if (sameProject()) toast(tr('lib.detail.failedSyncAnnotations') + ((e && e.message) || String(e)), 'err')
      }
    }

    /** 清理「Zotero 已删除」的条目（这篇文献的批注保留，写前备份）。 */
    async function cleanupAnnotationBook(note) {
      if (!S.data.project || !note) return
      if (projectIsArchived()) { toast(tr('lib.detail.projectIsArchivedReadOnly6'), 'warn'); return }
      const st = annoBookStats(note)
      if (!st.deleted) { toast(tr('lib.detail.noDeletedAnnotationsCleanUp')); return }
      const pid = S.data.project.id
      const sameProject = () => !!(S.data.project && S.data.project.id === pid)
      const ok = await confirmDialog({
        title: tr('lib.detail.cleanUpDeletedAnnotations'),
        message: (tr('lib.detail.deletedAnnoCleanupMsg', { n: st.deleted })),
        confirmText: (tr('lib.detail.cleanCountBtn', { n: st.deleted })), danger: true,
      })
      if (!ok || !sameProject()) return
      try {
        const r = await annoBookCleanupRequest(pid, note.id)
        if (!sameProject()) return
        await reloadAnnotationBook(note.id)
        if (!sameProject()) return
        toast(tr('lib.detail.cleanedDeletedToast', { n: r && typeof r.removed === 'number' ? r.removed : st.deleted }))
      } catch (e) {
        if (sameProject()) toast(tr('lib.detail.cleanupFailed') + ((e && e.message) || String(e)), 'err')
      }
    }

