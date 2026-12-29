/* ───────────────────────── 笔记详情：自动保存 / 冲突重载 / 离开前落盘（19g-render-lib-detail 拆分） ───────────────────────── */

    async function saveLibDetailNote({ silent = false } = {}) {
      const st = S.transient.libDetailState
      if (!st || st.kind !== 'note' || !S.data.project) return true
      if (st.saving) {
        // 已有保存在途：等它落地；期间用户继续输入了，就不能当作已保存，必须接着再存一轮
        try { await st._savePromise } catch { /* 等首次保存把错误写进 st.error */ }
        if (S.transient.libDetailState !== st) return true
        if (!st.dirty && !st.isNew) return true
        if (libDetailNoteIsBlank(st)) return true
        return saveLibDetailNote({ silent })
      }
      if (!st.dirty && !st.isNew) return true
      if (libDetailNoteIsBlank(st)) return true
      const pid = S.data.project.id
      const sameProject = () => !!(S.data.project && S.data.project.id === pid)
      const created = st.isNew
      if (created && !st.clientRequestId) st.clientRequestId = `n-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
      const payload = {
        title: st.title.trim() || tr('lib.note.untitledNote'),
        content: st.content,
        ...(st.doc ? { doc: st.doc } : {}),
        tags: st.tags.split(/[,，]/).map(s => s.trim()).filter(Boolean),
        ...(created ? { clientRequestId: st.clientRequestId } : (st.baseUpdatedAt ? { baseUpdatedAt: st.baseUpdatedAt } : {})),
      }
      // 请求发出时的本地快照：响应回来时若用户又改了内容，不能用服务端回显覆盖本地草稿
      const sent = { title: st.title, content: st.content, tags: st.tags, doc: st.doc }
      st.saving = true
      st.error = ''
      st.conflict = false
      let didCreate = false
      const run = (async () => {
        try {
          let note
          if (created) {
            const r = await createNoteRequest(pid, payload)
            if (!sameProject()) return false
            note = r.note
            if (Array.isArray(S.data.notes) && S.data.notes.some(n => n && n.id === note.id)) replaceNoteSummary(note.id, note)
            else prependNoteSummary(note)
            st.id = note.id
            st.isNew = false
            S.ui.libDetail = { kind: 'note', id: note.id }
            didCreate = true
          } else {
            const r = await saveNoteFromDetailRequest(pid, st.id, payload)
            if (!sameProject()) return false
            note = r.note
            replaceNoteSummary(st.id, r.note)
            if (S.cache.noteFull && S.cache.noteFull[st.id]) S.cache.noteFull[st.id] = r.note
          }
          if (st._disposed) {
            // 保存请求发出后详情已被卸载：只要服务端已收下这版，就不必再往已丢弃的编辑态回写，也不再弹提示
            st.dirty = false
            if (typeof clearLibDetailEmergency === 'function') clearLibDetailEmergency(pid, st.id)
            return true
          }
          st.baseUpdatedAt = note && note.updatedAt ? note.updatedAt : st.baseUpdatedAt
          S.cache.noteFull = S.cache.noteFull || {}
          S.cache.noteFull[st.id] = note
          const localChanged = st.title !== sent.title || st.content !== sent.content
            || st.tags !== sent.tags
          if (localChanged) {
            // 保存期间又有输入：保留本地新草稿并保持 dirty，交给调用方（自动保存定时器 / flush）再存一次
            st.dirty = true
            return true
          }
          st.title = note.title || ''
          st.tags = (note.tags || []).join(', ')
          st.content = note.content !== undefined ? note.content : st.content
          st.doc = note.doc ? normalizeRichDoc(note.doc) : (st.doc || legacyContentToRichDoc(st.content))
          st.dirty = false
          st.conflict = false
          st._conflictNotified = false
          st.templateUntouched = false
          // 已落盘到服务端：清掉卸载 / 关窗时留下的应急草稿，下次打开不再弹恢复提示
          if (typeof clearLibDetailEmergency === 'function') clearLibDetailEmergency(pid, st.id)
          if (!silent && !st._disposed) toast(created ? tr('lib.detail.noteCreated') : tr('lib.detail.noteSaved'))
          return true
        } catch (e) {
          if (!sameProject()) return false
          st.error = e && e.name === 'AbortError' ? tr('lib.detail.saveTimedOutTryAgain') : e && e.message ? e.message : String(e)
          if (e && e.code === 'NOTE_CONFLICT') {
            st.conflict = true
            // 同一次冲突只提示一次：自动保存 / 失焦 / 离开详情可能连续触发多次保存，不再叠多条同文案 toast
            if (!st._conflictNotified) {
              st._conflictNotified = true
              toast(st.error, 'err')
            }
          }
          return false
        }
      })()
      st._savePromise = run
      try {
        return await run
      } finally {
        if (st._savePromise === run) st._savePromise = null
        st.saving = false
        if (didCreate && S.transient.libDetailState === st) {
          if (Array.isArray(st._postCreateBtns)) for (const b of st._postCreateBtns) b.style.display = ''
          refreshDetailAfterCreate()
        }
      }
    }

    /** 冲突后「放弃我的修改、载入最新版本」：重新拉取这条笔记并重置编辑态。 */
    async function reloadLibDetailNoteFromServer() {
      const st = S.transient.libDetailState
      if (!st || st.kind !== 'note' || !st.id || !S.data.project) return false
      const pid = S.data.project.id
      const sameProject = () => !!(S.data.project && S.data.project.id === pid)
      try {
        const r = await fetchNoteDetailRequest(pid, st.id)
        if (!sameProject() || S.transient.libDetailState !== st) return false
        if (!r || !r.note) return false
        const note = r.note
        const i = S.data.notes.findIndex(n => n.id === note.id)
        updateNoteSummary(st.id, note)
        S.cache.noteFull = S.cache.noteFull || {}
        S.cache.noteFull[note.id] = note
        if (S.transient.libDetailState !== st) return true
        st.title = note.title || ''
        st.tags = (note.tags || []).join(', ')
        st.content = note.content !== undefined ? note.content : ''
        st.doc = note.doc ? normalizeRichDoc(note.doc) : legacyContentToRichDoc(st.content)
        st.baseUpdatedAt = note.updatedAt || ''
        st.conflict = false
        st._conflictNotified = false
        st.error = ''
        st.dirty = false
        if (st._richEditor) { try { st._richEditor.setDoc(st.doc) } catch { /* ignore */ } }
        refreshMaterialViews()
        return true
      } catch (e) { if (sameProject()) toast(tr('lib.detail.failedLoadLatestNote') + (e.message || e), 'err'); return false }
    }

    /** 切换 / 关闭 / 切页签之前：把未保存的笔记草稿存掉；空白新笔记直接丢弃。 */
    async function flushLibDetailNote() {
      const st = S.transient.libDetailState
      if (!st || st.kind !== 'note') return true
      if (!st.dirty && !st.isNew) return true
      if (libDetailNoteIsBlank(st)) return true
      const pid = S.data.project && S.data.project.id
      const ok = await saveLibDetailNote({ silent: true })
      if (!ok) {
        // 保存期间切项目 / 详情被重置：这次保存已经作废，不再拿新状态的错误字段拼提示
        if (S.transient.libDetailState !== st || !S.data.project || S.data.project.id !== pid) return false
        // 冲突已在保存时提示过一次，这里不再叠第二条同文案 toast
        if (!st.conflict) toast(tr('lib.detail.failedSaveCurrentNoteStill') + (st.error || ''), 'err')
      }
      return ok
    }
