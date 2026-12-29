    async function removeNotesByIds(ids) {
      if (!S.data.project || !ids.length) return { done: 0, failed: 0, lastError: '' }
      const pid = S.data.project.id
      const sameProject = () => !!(S.data.project && S.data.project.id === pid)
      // 批量删除前先把当前打开笔记的未保存草稿落盘：否则随后的列表 / 大纲重绘会丢掉输入或旧定时器继续回写已删笔记
      if (typeof flushLibDetailNote === 'function') {
        const okDetail = await flushLibDetailNote()
        if (!sameProject()) return { done: 0, failed: ids.length, lastError: '' }
        if (!okDetail) return { done: 0, failed: ids.length, lastError: tr('lib.material.failedSaveCurrentNoteFix') }
      }
      if (!(await flushSave())) return { done: 0, failed: ids.length, lastError: tr('lib.material.outlineHasNotBeenSaved') }
      if (!sameProject()) return { done: 0, failed: ids.length, lastError: '' }
      let done = 0
      let failed = 0
      let lastError = ''
      for (const id of ids) {
        if (!sameProject()) break
        try {
          const r = await api(`/projects/${pid}/notes/${id}`, { method: 'DELETE' })
          if (!sameProject()) break
          removeNoteSummary(id)
          invalidateNoteFullCache([id])
          if (S.ui.libDetail && S.ui.libDetail.kind === 'note' && S.ui.libDetail.id === id) {
            resetLibDetail()
            S.ui.libDetail = null
          }
          if (r && Array.isArray(r.chapters)) { setOutlineData(r.chapters); markOutlineSynced() }
          if (r && typeof r.revision === 'number') S.data.outlineRevision = r.revision
          done++
        } catch (e) { failed++; lastError = e && e.message ? e.message : String(e) }
      }
      if (!sameProject()) return { done, failed, lastError }
      S.transient.noteSel.clear()
      if (S.transient.matPreview && ids.includes(S.transient.matPreview.id)) S.transient.matPreview = null
      refreshChapterView()
      return { done, failed, lastError }
    }

    /** 素材页批量删除：逐条走现有删除接口（服务端会把章节里的关联一并解除）。 */
    async function batchDeleteMaterials(kind) {
      if (!S.data.project) return
      const isNote = kind === 'note'
      const ids = [...(isNote ? S.transient.noteSel : S.transient.fileSel)]
      if (!ids.length) return
      const ok = await confirmDialog({ title: (isNote ? tr('lib.material.deleteNotesTitle') : tr('lib.material.deleteFilesTitle')), message: (isNote ? tr('lib.material.confirmDeleteNotesMsg', { n: ids.length }) : tr('lib.material.confirmDeleteFilesMsg', { n: ids.length })), confirmText: tr('lib.material.delete'), danger: true })
      if (!ok) return
      if (isNote) {
        const r = await removeNotesByIds(ids)
        if (r.failed) toast(tr('lib.material.deletedFailedSummary', { done: r.done, failed: r.failed, err: r.lastError }), 'warn')
        else toast(tr('lib.material.deletedNotesTrashBackup', { n: r.done }))
        return
      }
      const pid = S.data.project.id
      const sameProject = () => !!(S.data.project && S.data.project.id === pid)
      if (!(await flushSave())) { if (sameProject()) toast(tr('lib.material.outlineHasNotBeenSaved'), 'err'); return }
      if (!sameProject()) return
      let done = 0
      let failed = 0
      let lastError = ''
      for (const id of ids) {
        if (!sameProject()) return
        try {
          const r = await api(`/projects/${pid}/files/${id}`, { method: 'DELETE' })
          if (!sameProject()) return
          S.data.files = S.data.files.filter(f => f.id !== id)
          delete S.cache.fileText[id]
          if (r && Array.isArray(r.chapters)) { setOutlineData(r.chapters); markOutlineSynced() }
          if (r && typeof r.revision === 'number') S.data.outlineRevision = r.revision
          done++
        } catch (e) { failed++; lastError = e && e.message ? e.message : String(e) }
      }
      S.transient.fileSel.clear()
      if (S.transient.matPreview && ids.includes(S.transient.matPreview.id)) S.transient.matPreview = null
      refreshChapterView()
      if (failed) toast(tr('lib.material.deletedFailedSummaryDone', { done, failed, err: lastError }), 'warn')
      else toast(tr('lib.material.deletedFilesTrashBackup', { n: done }))
    }

    /** 这条笔记来自可重新导入的来源（Zotero 批注 / 笔记，或资料文件的某个段落）——移出项目后可在「导入」面板重新导入。 */
    function noteHasSourcePool(n) {
      const k = n && n.source && n.source.kind
      return k === 'zotero-annotation' || k === 'zotero-note' || k === 'file-block'
    }

    /**
     * 批量「退回未导入」：把来自 Zotero / 本机文件的笔记移出项目，以后可在「导入」面板重新挑选导入。
     * 本地手写笔记没有可退回的来源，跳过并说明。章节里的关联一并解除（与删除同一条接口，服务端仍留 .trash 备份）。
     */
    async function batchReturnToPool() {
      if (!S.data.project) return
      const ids = [...S.transient.noteSel]
      if (!ids.length) return
      const notes = ids.map(id => S.data.notes.find(n => n.id === id)).filter(Boolean)
      const pool = notes.filter(noteHasSourcePool)
      const skip = notes.length - pool.length
      if (!pool.length) { toast(tr('lib.material.allSelectedAreLocalHandwritten'), 'warn'); return }
      const ok = await confirmDialog({
        title: tr('lib.material.returnUnimported'),
        message: (skip ? tr('lib.material.returnNotesToPoolMsgSkip', { n: pool.length, skip }) : tr('lib.material.returnNotesToPoolMsgPlain', { n: pool.length })),
        confirmText: (tr('lib.material.returnNBtn', { n: pool.length })),
      })
      if (!ok) return
      const r = await removeNotesByIds(pool.map(n => n.id))
      if (r.failed && !r.done) { toast(tr('lib.material.returnFailedErr', { err: r.lastError }), 'err'); return }
      if (r.failed) toast(tr('lib.material.returnedFailedSummary', { done: r.done, failed: r.failed, err: r.lastError }), 'warn')
      else toast((skip ? tr('lib.material.returnedNotesSkipLocal', { done: r.done, skip }) : tr('lib.material.returnedNotesPlain', { done: r.done })))
    }


