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

    /* ── P1d：同页高亮合并 ── */

    /**
     * 同页合并键：同一篇文献（itemKey）+ 同一附件 + 同一页的 Zotero 高亮批注；其余笔记返回 ''（不参与合并）。
     * 与服务端 note-merge.js 的 mergeKeyOf 保持一致。
     */
    function noteMergeKeyOf(n) {
      if (!n || n.kind !== 'zotero-annotation') return ''
      const src = n.source || {}
      if (src.kind !== 'zotero-annotation' || !src.itemKey) return ''
      const page = src.page
      if (page === null || page === undefined || page === '') return ''
      return `${src.itemKey}::${src.attachmentKey || ''}::${page}`
    }

    /** 从一组笔记里挑出可合并的同页分组（每组 ≥2 条，按首次出现顺序）。 */
    function mergeGroupsForNotes(notes) {
      const groups = new Map()
      for (const n of notes || []) {
        const key = noteMergeKeyOf(n)
        if (!key) continue
        if (!groups.has(key)) groups.set(key, [])
        groups.get(key).push(n)
      }
      return [...groups.values()].filter(g => g.length >= 2)
    }

    /** 当前选中的笔记里可合并的同页分组（批操作条用）。 */
    function mergeGroupsForSelection() {
      if (!S.data.notes || !S.transient.noteSel || !S.transient.noteSel.size) return []
      const sel = S.transient.noteSel
      return mergeGroupsForNotes(S.data.notes.filter(n => sel.has(n.id)))
    }

    /**
     * 批量「合并同页」：把选中笔记里每一组「同一页 ≥2 条 Zotero 高亮批注」各合并成一条（保留最早的那条）。
     * 其余笔记不动；确认框里逐组列出。合并后章节材料 / 计划条目引用由服务端改指保留的笔记。
     */
    async function batchMergeSamePage() {
      if (!S.data.project) return
      const ids = [...S.transient.noteSel]
      if (!ids.length) return
      const groups = mergeGroupsForNotes(ids.map(id => S.data.notes.find(n => n.id === id)).filter(Boolean))
      if (!groups.length) { toast('选中的笔记里没有同一页的 2 条以上 Zotero 高亮批注', 'warn'); return }
      const lines = groups.map(g => {
        const src = g[0].source || {}
        const page = src.page !== null && src.page !== undefined && src.page !== '' ? ` p.${src.page}` : ''
        return `· ${materialGroupLabel('note', g[0])}${page}：${g.length} 条 → 1 条`
      })
      const ok = await confirmDialog({
        title: '合并同页批注',
        message: `把同一页的批注合并成一条笔记？\n\n${lines.join('\n')}\n\n合并后：正文按顺序拼接，标签取并集；保留最早的那条笔记（章节材料、计划条目里的关联会自动跟过去），被合并的原笔记进回收站备份。合并后的笔记在「同步 Zotero 改动」里只对照、不会被自动覆盖。`,
        confirmText: `合并 ${groups.length} 组`,
      })
      if (!ok) return
      if (!(await flushSave())) { toast('当前大纲尚未保存成功，请先处理保存问题', 'err'); return }
      try {
        const r = await api(`/projects/${S.data.project.id}/notes/merge`, { method: 'POST', body: { noteIds: ids } })
        const merged = (r && Array.isArray(r.merged)) ? r.merged : []
        const removed = new Set()
        const keepIds = new Set()
        for (const m of merged) {
          keepIds.add(m.keepId)
          for (const id of m.removedIds || []) removed.add(id)
        }
        if (r && r.project) S.data.project = r.project
        if (r && Array.isArray(r.chapters)) { setOutlineData(r.chapters); markOutlineSynced() }
        if (r && typeof r.revision === 'number') S.data.outlineRevision = r.revision
        // 刷新笔记清单（合并后的笔记字段与顺序以服务端为准）
        try {
          const sum = await api(`/projects/${S.data.project.id}/notes?summary=1`)
          if (sum && Array.isArray(sum.notes)) setNotesData(sum.notes)
        } catch { /* 拉清单失败时保留旧清单，下次刷新会补齐 */ }
        for (const id of [...removed, ...keepIds]) delete S.cache.noteFull[id]
        S.transient.noteSel.clear()
        if (S.transient.matPreview && (removed.has(S.transient.matPreview.id) || keepIds.has(S.transient.matPreview.id))) S.transient.matPreview = null
        const d = S.ui.libDetail
        if (d && d.kind === 'note' && (removed.has(d.id) || keepIds.has(d.id))) {
          const m = merged.find(x => x.keepId === d.id || (x.removedIds || []).includes(d.id))
          S.ui.libDetail = m ? { kind: 'note', id: m.keepId } : null
          resetLibDetail()
        }
        refreshChapterView()
        const fromCount = merged.reduce((s, m) => s + (m.count || 0), 0)
        toast(`已合并 ${merged.length} 组同页批注（${fromCount} 条 → ${merged.length} 条），原笔记已备份到回收站`)
      } catch (e) {
        toast('合并失败：' + (e && e.message ? e.message : String(e)), 'err')
      }
    }
