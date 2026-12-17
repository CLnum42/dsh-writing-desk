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

    /** Full body when it is loaded, otherwise the 120-char preview carried by the list. */
    function noteText(n) {
      if (!n) return ''
      return String(n.content !== undefined ? n.content : (n.preview || ''))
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

    async function openNoteModal(noteId) {
      if (!S.data.project) return
      if (noteId && !(await ensureNoteFull(noteId))) return
      const note = noteId ? S.data.notes.find(n => n.id === noteId) : null
      const titleInput = h('input', { class: 'wd-input', value: note ? note.title : '', placeholder: '笔记标题', style: { width: '100%' } })
      const tagsInput = h('input', { class: 'wd-input', value: note ? (note.tags || []).join(', ') : '', placeholder: '标签（用逗号分隔，可留空）', style: { width: '100%' } })
      const contentArea = h('textarea', { class: 'wd-textarea', rows: 16, placeholder: 'Markdown 笔记内容…', style: { width: '100%', minHeight: '38vh' } })
      contentArea.value = note ? note.content : ''
      const status = h('span', { class: 'wd-form-hint' })
      const warn = h('div', { class: 'wd-err-text', style: { marginTop: '6px' } })
      if (note && note.source) {
        const desc = note.source.kind === 'zotero-annotation'
          ? `来自 Zotero 批注（条目 ${note.source.itemKey}${note.source.page ? '，第 ' + note.source.page + ' 页' : ''}）`
          : note.source.kind === 'zotero-note' ? `来自 Zotero 笔记（条目 ${note.source.itemKey}）` : ''
        status.textContent = desc + (note.edited
          ? '；你已手动修改过这条笔记，重新导入 Zotero 时会保留你的修改。'
          : '；手动修改后，重新导入 Zotero 时会保留你的修改。')
      }
      if (isNoteTruncated(note)) {
        warn.textContent = '这条笔记在导入时只拿到一小段内容（可能被截断），内容不完整。可点击「在 Zotero 中打开」查看原文，或重新导入。'
      }
      const saveBtn = h('button', { class: 'wd-btn wd-btn-primary' }, note ? '保存' : '创建笔记')
      saveBtn.addEventListener('click', async () => {
        const payload = {
          title: titleInput.value.trim() || '未命名笔记',
          content: contentArea.value,
          tags: tagsInput.value.split(/[,，]/).map(s => s.trim()).filter(Boolean),
        }
        saveBtn.disabled = true
        try {
          if (note) {
            const r = await api(`/projects/${S.data.project.id}/notes/${note.id}`, { method: 'PUT', body: payload })
            const idx = S.data.notes.findIndex(n => n.id === note.id)
            if (idx >= 0) S.data.notes[idx] = r.note
          } else {
            const r = await api(`/projects/${S.data.project.id}/notes`, { method: 'POST', body: payload })
            S.data.notes.push(r.note)
          }
          closeModal(true)
          refreshChapterView()
          toast(note ? '笔记已保存' : '笔记已创建')
        } catch (e) { status.textContent = e.message; status.className = 'wd-err-text'; saveBtn.disabled = false }
      })
      const footer = []
      if (note) {
        footer.push(h('button', { class: 'wd-btn wd-btn-danger', style: { marginRight: 'auto' }, onClick: async () => {
          const ok = await confirmDialog({ title: '删除笔记', message: `确定删除笔记「${note.title}」吗？关联它的章节将自动解除关联。`, confirmText: '删除', danger: true })
          if (!ok) return
          try {
            const r = await api(`/projects/${S.data.project.id}/notes/${note.id}`, { method: 'DELETE' })
            S.data.notes = S.data.notes.filter(n => n.id !== note.id)
            if (r && Array.isArray(r.chapters)) { S.data.outline = r.chapters; markOutlineSynced() }
            if (r && typeof r.revision === 'number') S.data.outlineRevision = r.revision
            closeAllModals()
            refreshChapterView()
            toast('笔记已删除（原数据已备份到项目 .trash 目录）')
          } catch (e) { status.textContent = e.message; status.className = 'wd-err-text' }
        } }, '删除'))
      }
      if (note) {
        const zoteroSourced = note.source && (note.source.kind === 'zotero-annotation' || note.source.kind === 'zotero-note')
        footer.push(h('button', { class: 'wd-btn', onClick: () => openExternal('note', note.id) }, ic('external', 13), zoteroSourced ? '在 Zotero 中打开' : '用默认应用打开'))
      }
      footer.push(h('button', { class: 'wd-btn', onClick: () => closeModal() }, '取消'), saveBtn)
      showModal({
        title: note ? '编辑笔记' : '新建笔记',
        width: 680,
        guard: true,
        content: h('div', null,
          h('div', { class: 'wd-form-row' }, h('label', null, '标题'), titleInput),
          h('div', { class: 'wd-form-row' }, h('label', null, '标签'), tagsInput),
          h('div', { class: 'wd-form-row' }, h('label', null, '内容（Markdown）'), contentArea),
          warn,
          status,
        ),
        footer,
      })
      setTimeout(() => titleInput.focus(), 30)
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
