/* ───────────────────────── AI 预览应用后的整书撤销（从 15-actions-ai 拆出，避免单文件超行数上限） ───────────────────────── */

    async function undoAiApply(snapshotId, sourceChapterId, expectedRevision) {
      if (!snapshotId || !S.data.project) return
      try {
        // 撤销会整份替换大纲：先把待保存的本地修改落盘，保存失败就中止，避免覆盖未保存内容
        if (!(await flushSave())) { toast(tr('version.currentChangesNotSavedYet'), 'err'); return }
        const body = typeof expectedRevision === 'number' ? { expectedRevision } : {}
        const r = await api(`/projects/${S.data.project.id}/versions/${snapshotId}/restore`, { method: 'POST', body })
        // 版本恢复会换掉整棵大纲；先释放正在编辑的 ProseMirror 实例，重绘后才会按恢复后的章节重新挂载，
        // 否则界面仍停在撤销前的文字、后续输入写进旧节点丢失。
        releaseLiveRichChapterEditors()
        setOutlineData(r.chapters || S.data.outline)
        clearWordCountCache()
        markOutlineSynced()
        if (typeof r.revision === 'number') S.data.outlineRevision = r.revision
        S.data.versions = r.versions || S.data.versions
        S.transient.preview = null
        S.transient.sel = null
        setSaveState('saved')
        const flat = flatten(S.data.outline)
        if (sourceChapterId && findChapter(S.data.outline, sourceChapterId)) S.ui.selectedChapterId = sourceChapterId
        else if (!S.ui.selectedChapterId || !findChapter(S.data.outline, S.ui.selectedChapterId)) S.ui.selectedChapterId = flat.length ? flat[0].node.id : null
        refreshChapterView()
        if (S.ui.mode === 'library' && S.ui.noteView === 'board') { try { boardRefresh() } catch { /* ignore */ } }
        { try { boardPlanPaintChrome() } catch { /* ignore */ } }
        refreshRichCitationsInDom()
        toast(tr('ai.undidThisAIEditRestored'))
      } catch (e) {
        const conflict = e && e.code === 'VERSION_RESTORE_CONFLICT'
        toast((conflict ? tr('version.undoCancelled') : tr('version.undoFailed')) + (e && e.message ? e.message : String(e)), conflict ? 'warn' : 'err')
      }
    }
