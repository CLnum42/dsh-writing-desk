    /* ───────────────────────── save queue ───────────────────────── */

    /**
     * 串行执行器：后一个任务排在前一个之后；前一个失败（reject）也不影响后一个。
     * run() 返回任务自己的结果（失败会 reject）；idle() 永远 resolve，用来等队列排空。
     */
    function createSerialQueue() {
      let tail = Promise.resolve()
      return {
        run(fn) {
          const run = tail.then(fn)
          tail = run.then(() => {}, () => {})
          return run
        },
        idle() { return tail },
      }
    }

    const saveQueue = createSerialQueue()
    /** 上次与服务端同步成功时的快照：结构指纹 + 每章草稿指纹；null 表示还没同步过（第一次保存走整棵 PUT）。 */

    function setSaveState(state) {
      S.transient.saveState = state
      if (state === 'saved') S.transient.lastSavedAt = new Date().toISOString()
      updateSaveIndicator()
    }

    /** 保存状态文案（顶栏保存状态共用）。 */
    function saveStateLabel() {
      return S.transient.saveState === 'saving' ? tr('shell.saveSaving') : S.transient.saveState === 'error' ? tr('shell.saveError') : tr('shell.savedLabel', { time: fmtTime(S.transient.lastSavedAt) })
    }
    function saveStateTip() {
      return S.transient.saveState === 'saving' ? tr('shell.saveTipSaving') : S.transient.saveState === 'error' ? tr('shell.saveErrorRetry') : tr('shell.saveTipSaved', { time: fmtTime(S.transient.lastSavedAt) })
    }
    /** 保存失败时点击状态点（或失败提示条「重试」）立即重存一次；非失败态不做事。 */
    function retrySaveIfFailed() {
      if (S.transient.saveState !== 'error') return
      try { void flushSave() } catch { /* ignore */ }
    }
    /** 保存状态点：四段流程统一放在顶栏，不再随视图挪到底栏。compact = 只留圆点（时间在悬停提示里）。 */
    function renderSaveDot(opts = {}) {
      const st = S.transient.saveState
      return h('button', {
        type: 'button',
        class: 'wd-savedot' + (opts.compact ? ' compact' : '') + (st === 'saving' ? ' saving' : st === 'error' ? ' err' : ''),
        title: saveStateTip(), 'aria-label': saveStateTip(),
        onClick: () => { retrySaveIfFailed() },
      },
        h('i'),
        h('span', { class: 'wd-savedot-txt' }, saveStateLabel()))
    }

    function updateSaveIndicator() {
      // 指示器出错不能影响保存本身（纯 Node 测试里的 document 只有 querySelector）
      try {
        let els = typeof document.querySelectorAll === 'function' ? document.querySelectorAll('.wd-savedot') : null
        if (!els) {
          const one = typeof document.querySelector === 'function' ? document.querySelector('.wd-savedot') : null
          els = one ? [one] : []
        }
        for (const el of els) {
          el.classList.toggle('saving', S.transient.saveState === 'saving')
          el.classList.toggle('err', S.transient.saveState === 'error')
          const lbl = el.querySelector('.wd-savedot-txt')
          if (lbl) lbl.textContent = saveStateLabel()
          el.title = saveStateTip()
        }
        // 顶行保存图标的高亮（有未保存修改才高亮）跟随保存状态刷新
        if (typeof paintRichHistoryBars === 'function') paintRichHistoryBars()
      } catch { /* ignore */ }
    }

    /* —— 退出 / 卸载前的应急备份（防 700ms 防抖窗口内强退或面板销毁丢稿） ——
     * 大章节（500k 字）的请求体约 1.5MB，超过浏览器 keepalive / sendBeacon 的 64KB 限制，
     * 没法在页面关闭时可靠地同步发请求；所以退而求其次：把尚未落盘的草稿同步写进
     * localStorage 应急槽，下次打开同一项目时比对磁盘内容后恢复。保存成功后立即清理。 */
    const EMERGENCY_PREFIX = 'wd_unsaved::'

    function emergencyKey(projectId, chapterId) { return `${EMERGENCY_PREFIX}${projectId}::${chapterId}` }

    function emergencyBackupPending() {
      try {
        if (!S.data.project || typeof localStorage === 'undefined') return
        const pid = S.data.project.id
        if (!pid) return
        for (const x of flatten(S.data.outline || [])) {
          const node = x.node
          const text = String(node.draft || '')
          const baseHash = S.transient.synced && S.transient.synced.drafts ? (S.transient.synced.drafts.get(node.id) || '') : ''
          const baseComments = S.transient.synced && S.transient.synced.comments ? (S.transient.synced.comments.get(node.id) || '') : ''
          const commentsNow = commentsFingerprint(node.comments)
          const draftChanged = !S.transient.synced || draftFingerprint(text) !== baseHash
          const commentsChanged = !!S.transient.synced && commentsNow !== baseComments
          if (!draftChanged && !commentsChanged) continue
          try {
            localStorage.setItem(emergencyKey(pid, node.id), JSON.stringify({
              draft: text,
              baseHash,
              comments: commentsChanged ? (node.comments || []) : undefined,
              baseComments: commentsChanged ? baseComments : undefined,
              at: Date.now(),
            }))
          } catch { /* 配额不足时退回正常保存队列，不阻塞关闭 */ }
        }
        emergencyBackupLibDetail()
      } catch { /* 应急备份失败不影响主流程 */ }
    }

    function clearEmergencyBackup(projectId, chapterId) {
      try {
        if (typeof localStorage === 'undefined') return
        localStorage.removeItem(emergencyKey(projectId, chapterId))
      } catch { /* ignore */ }
    }

    /* —— 笔记详情（右栏就地编辑）的应急槽：卸载 / 关窗时 550ms 防抖窗口里没来得及保存的输入同样不能丢 —— */
    const LIB_DETAIL_EMERGENCY_PREFIX = 'wd_unsaved_note::'

    function libDetailEmergencyKey(projectId, noteId) { return `${LIB_DETAIL_EMERGENCY_PREFIX}${projectId}::${noteId || 'new'}` }

    function emergencyBackupLibDetail() {
      try {
        const st = S.transient.libDetailState
        const pid = S.data.project && S.data.project.id
        if (!st || st.kind !== 'note' || !st.id || !pid || typeof localStorage === 'undefined') return
        if (!st.dirty) return
        if (typeof libDetailNoteIsBlank === 'function' && libDetailNoteIsBlank(st)) return
        localStorage.setItem(libDetailEmergencyKey(pid, st.id), JSON.stringify({
          title: st.title || '', content: st.content || '', tags: st.tags || '', doc: st.doc || null, at: Date.now(),
        }))
      } catch { /* 配额不足时退回正常保存 */ }
    }

    function clearLibDetailEmergency(projectId, noteId) {
      try { if (typeof localStorage !== 'undefined') localStorage.removeItem(libDetailEmergencyKey(projectId, noteId)) } catch { /* ignore */ }
    }

    /** 打开一条笔记详情时取走它的应急稿（取走即删；是否采用由调用方按当前服务端内容决定）。 */
    function takeLibDetailEmergency(projectId, noteId) {
      try {
        if (!projectId || typeof localStorage === 'undefined') return null
        const key = libDetailEmergencyKey(projectId, noteId)
        const raw = localStorage.getItem(key)
        if (!raw) return null
        localStorage.removeItem(key)
        const p = JSON.parse(raw)
        return p && typeof p === 'object' ? p : null
      } catch { return null }
    }

    /** 打开项目后检查应急备份；能确认磁盘没有更新过就静默恢复，否则询问，绝不静默覆盖新内容。 */
    async function recoverEmergencyBackups(projectId) {
      try {
        if (!projectId || typeof localStorage === 'undefined') return 0
        const prefix = `${EMERGENCY_PREFIX}${projectId}::`
        const keys = []
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i)
          if (k && k.startsWith(prefix)) keys.push(k)
        }
        let restored = 0
        for (const key of keys) {
          const cid = key.slice(prefix.length)
          let payload = null
          try { payload = JSON.parse(localStorage.getItem(key) || 'null') } catch { payload = null }
          const hasDraft = payload && typeof payload.draft === 'string'
          const hasComments = payload && Array.isArray(payload.comments)
          if (!hasDraft && !hasComments) { clearEmergencyBackup(projectId, cid); continue }
          const hit = findChapter(S.data.outline || [], cid)
          if (!hit) { clearEmergencyBackup(projectId, cid); continue }
          const draftDiffers = hasDraft && String(hit.node.draft || '') !== payload.draft
          const commentsDiffers = hasComments && commentsFingerprint(hit.node.comments) !== commentsFingerprint(payload.comments)
          if (!draftDiffers && !commentsDiffers) { clearEmergencyBackup(projectId, cid); continue }
          const diskHash = draftFingerprint(hit.node.draft)
          const diskComments = commentsFingerprint(hit.node.comments)
          const baseDraftOk = !hasDraft || !draftDiffers || (!!payload.baseHash && diskHash === payload.baseHash)
          const baseCommentsOk = !hasComments || !commentsDiffers || (typeof payload.baseComments === 'string' && diskComments === payload.baseComments)
          let take = false
          if (baseDraftOk && baseCommentsOk) {
            take = true
          } else {
            try {
              const what = [draftDiffers ? tr('common.characterDraft', { n: (payload.draft.length) }) : '', commentsDiffers ? tr('editor.notes') : ''].filter(Boolean).join(tr('ai.metaAndSep'))
              take = await confirmDialog({
                title: tr('common.unsavedChangesFromLastTime'),
                message: tr('common.hasUnsavedContentFromLast', { v1: (hit.node.title || tr('outline.untitledChapter')), what: (what) }),
                confirmText: tr('common.restoreUnsavedContent'),
                cancelText: tr('common.discardBackup'),
              })
            } catch { take = false }
          }
          clearEmergencyBackup(projectId, cid)
          if (take) {
            if (hasDraft) { hit.node.draft = payload.draft; if (hit.node.doc) delete hit.node.doc }
            if (hasComments) {
              if (payload.comments.length) hit.node.comments = payload.comments
              else delete hit.node.comments
            }
            restored++
          }
        }
        if (restored) {
          scheduleSave()
          toast(tr('common.restoredUnsavedContentSections', { restored: (restored) }))
          refreshChapterView()
        }
        return restored
      } catch { return 0 }
    }

    function scheduleSave() {
      if (!S.data.project) return
      saveDirty = true
      setSaveState('saving')
      clearTimeout(saveTimer)
      const delay = appPrefAutoSaveMs()
      saveTimer = setTimeout(() => { saveTimer = null; flushSave() }, delay)
    }

    /* —— 同步快照：结构变了走整棵 PUT，只有草稿变了就逐章 PUT —— */

    function structureKey(nodes) {
      return JSON.stringify((Array.isArray(nodes) ? nodes : []).map(n => [
        n.id, n.title, n.requirement, n.gist || '', n.plan || '', n.planDoc || null, n.targetWords, n.noteIds || [], n.noteGaps || null, n.fileIds || [], n.refKeys || [], JSON.stringify(n.storyboard || []), !!n.done, structureKey(n.children),
      ]))
    }

    /** PUT /outline 只提交结构字段（与 structureKey 的字段集一一对应）：正文 / 注释 / 富文本 doc 一律走按章接口。 */
    function outlineStructureNodes(nodes) {
      return (Array.isArray(nodes) ? nodes : []).map(n => ({
        id: n.id,
        title: n.title,
        requirement: n.requirement,
        gist: n.gist || '',
        plan: n.plan || '',
        ...(n.planDoc && typeof n.planDoc === 'object' ? { planDoc: n.planDoc } : {}),
        targetWords: n.targetWords,
        noteIds: n.noteIds || [],
        ...(n.noteGaps && typeof n.noteGaps === 'object' && Object.keys(n.noteGaps).length ? { noteGaps: n.noteGaps } : {}),
        fileIds: n.fileIds || [],
        refKeys: n.refKeys || [],
        storyboard: n.storyboard || [],
        ...(n.done === true ? { done: true } : {}),
        children: outlineStructureNodes(n.children),
      }))
    }

    /** 与服务端 / 提交基线共用同一份注释指纹（src/shared/outline-core.js）。 */
    function commentsFingerprint(comments) {
      return commentFingerprint(comments)
    }

    function fingerprintAll(nodes) {
      const drafts = new Map()
      for (const x of flatten(nodes)) drafts.set(x.node.id, draftFingerprint(x.node.draft))
      return drafts
    }

    function fingerprintCommentsAll(nodes) {
      const comments = new Map()
      for (const x of flatten(nodes)) comments.set(x.node.id, commentsFingerprint(x.node.comments))
      return comments
    }

    function fingerprintDocsAll(nodes) {
      const docs = new Map()
      for (const x of flatten(nodes)) if (x.node.doc && typeof x.node.doc === 'object') docs.set(x.node.id, richDocFingerprint(x.node.doc))
      return docs
    }

    /** 把当前大纲记为「已与服务端一致」：打开项目、采用对方版本、恢复版本、导入大纲之后调用。 */
    function markOutlineSynced() {
      if (!S.data.project) { S.transient.synced = null; return }
      S.transient.synced = { structure: structureKey(S.data.outline), drafts: fingerprintAll(S.data.outline), comments: fingerprintCommentsAll(S.data.outline), docs: fingerprintDocsAll(S.data.outline) }
    }

    /** 富文本 doc 刚从服务端按需载入：它对应磁盘上的当前正文，记为已同步，不算待保存修改。 */
    function markChapterDocLoaded(chapter, serverDraftHash) {
      if (!S.transient.synced || !chapter || !chapter.doc) return
      if (!(S.transient.synced.docs instanceof Map)) S.transient.synced.docs = new Map()
      S.transient.synced.docs.set(chapter.id, richDocFingerprint(chapter.doc))
      if (S.transient.synced.drafts instanceof Map) S.transient.synced.drafts.set(chapter.id, serverDraftHash != null ? serverDraftHash : draftFingerprint(chapter.draft))
    }

    function outlineSyncPlan() {
      if (!S.transient.synced) {
        const all = flatten(S.data.outline || []).map(x => x.node)
        return {
          structure: true,
          chapters: all.filter(n => !(n.doc && typeof n.doc === 'object') && String(n.draft || '')),
          comments: all.filter(n => Array.isArray(n.comments) && n.comments.length),
          docs: all.filter(n => n.doc && typeof n.doc === 'object'),
        }
      }
      const chapters = []
      const comments = []
      const docs = []
      for (const x of flatten(S.data.outline)) {
        const node = x.node
        if (node.doc && typeof node.doc === 'object') {
          // 旧文本入口（右栏加注释、恢复未保存文本等）直接改了 draft 时，以 draft 重新生成 doc，避免保存时丢失这些修改
          let derived = ''
          try { derived = richDocToMarkdown(node.doc) } catch { derived = '' }
          if (derived !== String(node.draft || '')) {
            try { node.doc = normalizeRichDoc(markdownToRichDoc(String(node.draft || ''))) } catch { /* keep */ }
          }
        }
        const hasDoc = !!(node.doc && typeof node.doc === 'object')
        if (hasDoc && S.transient.synced.docs.get(node.id) !== richDocFingerprint(node.doc)) docs.push(node)
        if (!hasDoc && S.transient.synced.drafts.get(node.id) !== draftFingerprint(node.draft)) chapters.push(node)
        const baseComments = S.transient.synced.comments && S.transient.synced.comments.get(node.id)
        if (baseComments !== commentsFingerprint(node.comments)) comments.push(node)
      }
      return { structure: structureKey(S.data.outline) !== S.transient.synced.structure, chapters, comments, docs }
    }

    /** 当前大纲相对上次同步基线是否还有未落盘的本地修改（结构 / 正文 / 富文本 / 注释）。 */
    function outlineHasPendingChanges() {
      if (!S.data.project || !Array.isArray(S.data.outline)) return false
      const plan = outlineSyncPlan()
      return !!(plan.structure || plan.chapters.length || plan.comments.length || (plan.docs && plan.docs.length))
    }

    /**
     * 按计划落盘：
     *  - 结构变了走 PUT /outline（只带结构字段，带 baseRevision；正文由服务端按章节文件保留）；
     *  - 正文 / doc / 注释变了走各自按章接口（带 baseHash）。
     * 结构保存成功后不提前返回：同一次计划里的章节改动继续逐章提交，避免「改标题 + 打字」时丢正文。
     * latest 不为空表示冲突后「保留我的修改」：整棵 PUT 用对方的 revision 作基准，逐章 PUT 用对方当前指纹作基准。
     * 指纹在发请求前记下，所以保存期间继续输入的内容会留到下一次保存。
     */
    async function pushOutline(projectId, plan, latest = null) {
      // 还没有同步基线（极端情况：未经过 markOutlineSynced 就保存）：请求发出前先记一份指纹，
      // 全部提交成功后才把它当成基线（请求期间继续输入的内容仍会在下次保存被识别为改动）
      const wasUnsynced = !S.transient.synced
      const baseline = wasUnsynced
        ? { structure: structureKey(S.data.outline), drafts: fingerprintAll(S.data.outline), comments: fingerprintCommentsAll(S.data.outline), docs: fingerprintDocsAll(S.data.outline) }
        : null
      if (plan.structure) {
        const structure = baseline ? baseline.structure : structureKey(S.data.outline)
        const r = await api(`/projects/${projectId}/outline`, {
          method: 'PUT',
          body: { chapters: outlineStructureNodes(S.data.outline), baseRevision: latest ? latest.revision : S.data.outlineRevision },
        })
        if (r && typeof r.revision === 'number') S.data.outlineRevision = r.revision
        if (r && typeof r.planRevision === 'number') S.data.planRevision = r.planRevision
        if (S.transient.synced) S.transient.synced.structure = structure
      }
      const touched = new Set()
      for (const node of plan.docs || []) {
        touched.add(node.id)
        const doc = node.doc
        let baseHash = S.transient.synced ? S.transient.synced.drafts.get(node.id) : undefined
        if (latest) {
          const hit = findChapter(latest.chapters || [], node.id)
          baseHash = draftFingerprint(hit ? hit.node.draft : '')
        }
        const r = await api(`/projects/${projectId}/chapters/${node.id}/doc`, { method: 'PUT', body: { doc, baseHash } })
        if (r && typeof r.revision === 'number') S.data.outlineRevision = r.revision
        if (S.transient.synced) {
          if (!(S.transient.synced.docs instanceof Map)) S.transient.synced.docs = new Map()
          S.transient.synced.docs.set(node.id, r && typeof r.docHash === 'string' ? r.docHash : richDocFingerprint(doc))
          if (S.transient.synced.drafts instanceof Map) S.transient.synced.drafts.set(node.id, r && typeof r.hash === 'string' ? r.hash : draftFingerprint(node.draft))
        }
      }
      for (const node of plan.chapters) {
        touched.add(node.id)
        const text = String(node.draft || '')
        let baseHash = S.transient.synced ? S.transient.synced.drafts.get(node.id) : undefined
        if (latest) {
          const hit = findChapter(latest.chapters || [], node.id)
          baseHash = draftFingerprint(hit ? hit.node.draft : '')
        }
        const r = await api(`/projects/${projectId}/chapters/${node.id}/draft`, { method: 'PUT', body: { draft: text, baseHash } })
        if (r && typeof r.revision === 'number') S.data.outlineRevision = r.revision
        if (S.transient.synced) S.transient.synced.drafts.set(node.id, r && typeof r.hash === 'string' ? r.hash : draftFingerprint(text))
      }
      for (const node of plan.comments) {
        touched.add(node.id)
        const comments = Array.isArray(node.comments) ? node.comments : []
        let baseHash = S.transient.synced && S.transient.synced.comments ? S.transient.synced.comments.get(node.id) : undefined
        if (latest) {
          const hit = findChapter(latest.chapters || [], node.id)
          baseHash = commentsFingerprint(hit ? hit.node.comments : [])
        }
        const r = await api(`/projects/${projectId}/chapters/${node.id}/comments`, { method: 'PUT', body: { comments, baseHash } })
        if (r && typeof r.revision === 'number') S.data.outlineRevision = r.revision
        if (S.transient.synced && S.transient.synced.comments) S.transient.synced.comments.set(node.id, commentsFingerprint(Array.isArray(r && r.comments) ? r.comments : comments))
      }
      for (const id of touched) {
        const hit = findChapter(S.data.outline, id)
        if (!hit || !S.transient.synced) continue
        if (S.transient.synced.drafts.get(id) !== draftFingerprint(hit.node.draft)) continue
        if (S.transient.synced.comments.get(id) !== commentsFingerprint(hit.node.comments)) continue
        const hasDocNow = !!(hit.node.doc && typeof hit.node.doc === 'object')
        if (hasDocNow && S.transient.synced.docs.get(id) !== richDocFingerprint(hit.node.doc)) continue
        clearEmergencyBackup(projectId, id)
      }
      if (wasUnsynced && baseline) S.transient.synced = baseline
    }

    /**
     * 立即保存一次（只发真正变化的部分）。排队执行，计划在轮到时才取，所以总是存最新的 S.data.outline；
     * 轮到时如果项目已经切走就跳过——排队期间新增的修改由它们自己排队的保存带上。
     */
    function saveOutlineNow() {
      const projectId = S.data.project && S.data.project.id
      if (!projectId) return Promise.resolve(false)
      return saveQueue.run(() => {
        if (!S.data.project || S.data.project.id !== projectId) return true
        return saveOutlineOnce(projectId)
      })
    }

    async function saveOutlineOnce(projectId) {
      saveDirty = false
      setSaveState('saving')
      const plan = outlineSyncPlan()
      if (!plan.structure && !plan.chapters.length && !plan.comments.length && !(plan.docs && plan.docs.length)) {
        // 没有真正变化（例如输入后又改回原样）：不发请求
        S.transient.lastSaveOk = true
        setSaveState('saved')
        return true
      }
      try {
        await pushOutline(projectId, plan)
        S.transient.lastSaveOk = true
        setSaveState('saved')
        return true
      } catch (e) {
        if (e && e.code === 'PROJECT_ARCHIVED') {
          saveDirty = true
          S.transient.lastSaveOk = false
          setSaveState('error')
          toast(e.message || tr('home.archivedToast'), 'warn')
          return false
        }
        if (e && (e.code === 'OUTLINE_CONFLICT' || e.code === 'CHAPTER_CONFLICT' || e.status === 409)) {
          return resolveOutlineConflict(projectId, plan, e)
        }
        saveDirty = true
        S.transient.lastSaveOk = false
        setSaveState('error')
        toast(tr('common.saveFailed', { v1: ((e.message || String(e))) }), 'err', { action: { label: tr('common.retry'), onClick: () => { void flushSave() } } })
        return false
      }
    }

    /** 409 冲突：先取对方版本，再让用户选「保留我的修改」或「采用最新内容」。 */
    async function resolveOutlineConflict(projectId, plan, e) {
      let latest = null
      try {
        latest = await api(`/projects/${projectId}/outline`)
      } catch (err) {
        saveDirty = true
        S.transient.lastSaveOk = false
        setSaveState('error')
        toast(tr('common.saveFailed', { v1: ((err.message || e.message)) }), 'err', { action: { label: tr('common.retry'), onClick: () => { void flushSave() } } })
        return false
      }
      const keep = await confirmDialog({
        title: tr('common.outlineConflict'),
        message: tr('common.outlineWasModifiedElsewhereAnother'),
        confirmText: tr('common.keepMyEdits'),
        cancelText: tr('common.useLatestContent'),
      })
      if (keep) {
        try {
          await api(`/projects/${projectId}/versions`, { method: 'POST', body: { label: OUTLINE_CONFLICT_VERSION_LABEL, reason: 'before-conflict-overwrite' } })
          await pushOutline(projectId, plan, latest)
          try { S.data.versions = (await api(`/projects/${projectId}/versions`)).versions || S.data.versions } catch { /* ignore */ }
          S.transient.lastSaveOk = true
          setSaveState('saved')
          refreshChapterView()
          toast(tr('common.editsWereKeptOtherVersion'))
          return true
        } catch (err) {
          saveDirty = true
          S.transient.lastSaveOk = false
          setSaveState('error')
          toast(tr('common.saveFailed', { v1: ((err.message || String(err))) }), 'err', { action: { label: tr('common.retry'), onClick: () => { void flushSave() } } })
          return false
        }
      }
      setOutlineData(latest.chapters || [])
      S.data.outlineRevision = typeof latest.revision === 'number' ? latest.revision : S.data.outlineRevision
      if (typeof latest.planRevision === 'number') S.data.planRevision = latest.planRevision
      markOutlineSynced()
      if (!findChapter(S.data.outline, S.ui.selectedChapterId)) {
        const flat = flatten(S.data.outline)
        S.ui.selectedChapterId = flat.length ? flat[0].node.id : null
      }
      saveDirty = false
      S.transient.lastSaveOk = true
      setSaveState('saved')
      refreshChapterView()
      toast(tr('common.refreshedLatestVersionRecentEdits'), 'warn')
      return false
    }

    /**
     * 确保当前大纲已落盘：有未保存的修改（或上次保存失败）就排一次保存，否则只等队列里已有的保存完成。
     * 返回 false 表示大纲没有保存成功，调用方应中止后续操作。
     */
    async function flushSave() {
      if (saveTimer) { clearTimeout(saveTimer); saveTimer = null }
      if (!S.data.project) return true
      if (saveDirty || !S.transient.lastSaveOk) return saveOutlineNow()
      await saveQueue.idle()
      return S.transient.lastSaveOk
    }

    /**
     * 手动保存（保存按钮 / ⌘S）：立即清掉防抖计时器并把所有待保存修改落盘，随后给出「已保存」反馈。
     * 自动保存仍保留为兜底；手动保存只立即落盘，不额外创建历史版本（⇧⌘S 才创建版本）。
     */
    async function manualSaveNow() {
      if (!S.data.project) { try { toast(tr('project.noOpenProject'), 'warn') } catch { /* ignore */ } return false }
      const ok = await flushSave()
      try { toast(ok ? tr('settings.saved') : tr('shell.saveError'), ok ? '' : 'err') } catch { /* ignore */ }
      return ok
    }

    function mutateChapter(chapterId, fn) {
      const hit = findChapter(S.data.outline, chapterId)
      if (!hit) return null
      fn(hit.node, hit)
      scheduleSave()
      return hit
    }
