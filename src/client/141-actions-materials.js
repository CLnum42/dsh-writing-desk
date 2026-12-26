    async function removeNotesByIds(ids) {
      if (!S.data.project) return { done: 0, failed: 0, lastError: '' }
      if (!(await flushSave())) return { done: 0, failed: ids.length, lastError: '当前大纲尚未保存成功，请先处理保存问题' }
      let done = 0
      let failed = 0
      let lastError = ''
      for (const id of ids) {
        try {
          const r = await api(`/projects/${S.data.project.id}/notes/${id}`, { method: 'DELETE' })
          removeNoteSummary(id)
          delete S.cache.noteFull[id]
          if (r && Array.isArray(r.chapters)) { setOutlineData(r.chapters); markOutlineSynced() }
          if (r && typeof r.revision === 'number') S.data.outlineRevision = r.revision
          done++
        } catch (e) { failed++; lastError = e && e.message ? e.message : String(e) }
      }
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
      const label = isNote ? '笔记' : '资料'
      const ok = await confirmDialog({ title: `删除${label}`, message: `确定删除选中的 ${ids.length} 条${label}吗？关联它们的章节会自动解除关联。`, confirmText: '删除', danger: true })
      if (!ok) return
      if (isNote) {
        const r = await removeNotesByIds(ids)
        if (r.failed) toast(`已删除 ${r.done} 条，${r.failed} 条失败（${r.lastError}）`, 'warn')
        else toast(`已删除 ${r.done} 条笔记（原数据已备份到项目 .trash 目录）`)
        return
      }
      if (!(await flushSave())) { toast('当前大纲尚未保存成功，请先处理保存问题', 'err'); return }
      let done = 0
      let failed = 0
      let lastError = ''
      for (const id of ids) {
        try {
          const r = await api(`/projects/${S.data.project.id}/files/${id}`, { method: 'DELETE' })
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
      if (failed) toast(`已删除 ${done} 条，${failed} 条失败（${lastError}）`, 'warn')
      else toast(`已删除 ${done} 条资料（原数据已备份到项目 .trash 目录）`)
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
      if (!pool.length) { toast('选中的都是本地手写笔记，没有可退回的来源', 'warn'); return }
      const ok = await confirmDialog({
        title: '退回未导入',
        message: `把选中的 ${pool.length} 条笔记退回未导入？\n\n它们会从项目笔记里移出（章节里的关联一并解除）；Zotero 批注 / 笔记或文件段落以后可在「导入」面板重新导入。${skip ? `\n另有 ${skip} 条本地手写笔记没有可退回的来源，会跳过不动。` : ''}`,
        confirmText: `退回 ${pool.length} 条`,
      })
      if (!ok) return
      const r = await removeNotesByIds(pool.map(n => n.id))
      if (r.failed && !r.done) { toast(`退回失败：${r.lastError}`, 'err'); return }
      if (r.failed) toast(`已退回 ${r.done} 条，${r.failed} 条失败（${r.lastError}）`, 'warn')
      else toast(`已把 ${r.done} 条笔记退回未导入${skip ? `（跳过 ${skip} 条本地笔记）` : ''}，以后可在「导入」面板重新导入`)
    }


