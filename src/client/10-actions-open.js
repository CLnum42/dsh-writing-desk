    /* ───────────────────────── actions: open externally ───────────────────────── */

    async function openExternal(kind, id) {
      if (!S.data.project) return
      try {
        const r = await api(`/projects/${S.data.project.id}/open`, { method: 'POST', body: { kind, id } })
        if (r && r.note) {
          const idx = S.data.notes.findIndex(n => n.id === r.note.id)
          if (idx >= 0) S.data.notes[idx] = r.note
          closeModal(true)
          render()
          toast('已读取默认应用中的修改并同步到笔记，随后用默认应用打开')
        } else if (r && r.mode === 'zotero') toast('已在 Zotero 中打开')
        else if (r && r.mode === 'default-app') toast('已用默认应用打开')
      } catch (e) { toast('打开失败：' + e.message, 'err') }
    }
