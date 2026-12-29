/* ── 19g-render-lib-detail 第 6 段：笔记详情头「AI 写作」入口 ── */

    /** 笔记详情头的「✦ AI 写作」：有选区→选区目标，无选区→整篇笔记；先存盘再开面板。 */
    function buildNoteAiWriteButton(st, archived, flush) {
      if (!st || (!st.id && !st.isNew)) return null
      const rec = st.id ? (S.data.notes || []).find(n => n.id === st.id) : null
      if (rec && rec.kind === 'zotero-annotations') return null
      const run = async e => {
        if (archived) { toast(tr('lib.detail.projectIsArchivedReadOnly5'), 'warn'); return }
        const btn = e.currentTarget
        const selSnap = currentNoteRichSelection()
        const draftAtClick = String(st.content || '')
        if (!(await flush())) return
        const nid = st.id
        if (!nid) return
        if (selSnap && String(selSnap.text || '').trim()) {
          openAiWritingPanel(aiwSelectionTarget({ ...selSnap, draft: draftAtClick }, 'note', nid), btn)
        } else {
          openAiWritingPanel({ kind: 'note', targetId: nid }, btn)
        }
      }
      return h('button', {
        class: 'wd-btn wd-btn-sm wd-note-aiw-btn', type: 'button', disabled: archived,
        title: archived ? tr('home.archivedToast') : tr('lib.detail.aiWritingStructureDictationDraft'),
        dataset: { aiwEntry: 'note' }, onClick: e => { void run(e) },
      }, ic('spark', 12), tr('lib.detail.aiWriting'))
    }
