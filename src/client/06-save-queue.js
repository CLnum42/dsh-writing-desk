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
    let lastSaveOk = true       // 最近一次保存是否成功
    /** 上次与服务端同步成功时的快照：结构指纹 + 每章草稿指纹；null 表示还没同步过（第一次保存走整棵 PUT）。 */
    let synced = null

    function setSaveState(state) {
      S.transient.saveState = state
      if (state === 'saved') S.transient.lastSavedAt = new Date().toISOString()
      updateSaveIndicator()
    }

    function updateSaveIndicator() {
      const el = document.querySelector('.wd-savedot')
      if (!el) return
      el.classList.toggle('saving', S.transient.saveState === 'saving')
      el.classList.toggle('err', S.transient.saveState === 'error')
      const lbl = el.querySelector('span')
      if (lbl) lbl.textContent = S.transient.saveState === 'saving' ? '保存中…' : S.transient.saveState === 'error' ? '保存失败' : `已保存 ${fmtTime(S.transient.lastSavedAt)}`
    }

    function scheduleSave() {
      if (!S.data.project) return
      saveDirty = true
      setSaveState('saving')
      clearTimeout(saveTimer)
      saveTimer = setTimeout(() => { saveTimer = null; flushSave() }, 700)
    }

    /* —— 同步快照：结构变了走整棵 PUT，只有草稿变了就逐章 PUT —— */

    function structureKey(nodes) {
      return JSON.stringify((Array.isArray(nodes) ? nodes : []).map(n => [
        n.id, n.title, n.requirement, n.targetWords, n.noteIds || [], n.fileIds || [], n.refKeys || [], JSON.stringify(n.storyboard || []), !!n.done, structureKey(n.children),
      ]))
    }

    function fingerprintAll(nodes) {
      const drafts = new Map()
      for (const x of flatten(nodes)) drafts.set(x.node.id, draftFingerprint(x.node.draft))
      return drafts
    }

    /** 把当前大纲记为「已与服务端一致」：打开项目、采用对方版本、恢复版本、导入大纲之后调用。 */
    function markOutlineSynced() {
      if (!S.data.project) { synced = null; return }
      synced = { structure: structureKey(S.data.outline), drafts: fingerprintAll(S.data.outline) }
    }

    function outlineSyncPlan() {
      if (!synced) return { structure: true, chapters: [] }
      const chapters = []
      for (const x of flatten(S.data.outline)) {
        if (synced.drafts.get(x.node.id) !== draftFingerprint(x.node.draft)) chapters.push(x.node)
      }
      return { structure: structureKey(S.data.outline) !== synced.structure, chapters }
    }

    /**
     * 按计划落盘：结构变了走整棵 PUT（带 baseRevision），只有草稿变了就逐章 PUT（带 baseHash）。
     * latest 不为空表示冲突后「保留我的修改」：整棵 PUT 用对方的 revision 作基准，逐章 PUT 用对方当前草稿的指纹作基准。
     * 指纹在发请求前记下，所以保存期间继续输入的内容会留到下一次保存。
     */
    async function pushOutline(projectId, plan, latest = null) {
      if (plan.structure) {
        const structure = structureKey(S.data.outline)
        const drafts = fingerprintAll(S.data.outline)
        const r = await api(`/projects/${projectId}/outline`, {
          method: 'PUT',
          body: { chapters: S.data.outline, baseRevision: latest ? latest.revision : S.data.outlineRevision },
        })
        if (r && typeof r.revision === 'number') S.data.outlineRevision = r.revision
        synced = { structure, drafts }
        return
      }
      for (const node of plan.chapters) {
        const text = String(node.draft || '')
        let baseHash = synced ? synced.drafts.get(node.id) : undefined
        if (latest) {
          const hit = findChapter(latest.chapters || [], node.id)
          baseHash = draftFingerprint(hit ? hit.node.draft : '')
        }
        const r = await api(`/projects/${projectId}/chapters/${node.id}/draft`, { method: 'PUT', body: { draft: text, baseHash } })
        if (r && typeof r.revision === 'number') S.data.outlineRevision = r.revision
        if (synced) synced.drafts.set(node.id, r && typeof r.hash === 'string' ? r.hash : draftFingerprint(text))
      }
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
      if (!plan.structure && !plan.chapters.length) {
        // 没有真正变化（例如输入后又改回原样）：不发请求
        lastSaveOk = true
        setSaveState('saved')
        return true
      }
      try {
        await pushOutline(projectId, plan)
        lastSaveOk = true
        setSaveState('saved')
        return true
      } catch (e) {
        if (e && (e.code === 'OUTLINE_CONFLICT' || e.code === 'CHAPTER_CONFLICT' || e.status === 409)) {
          return resolveOutlineConflict(projectId, plan, e)
        }
        saveDirty = true
        lastSaveOk = false
        setSaveState('error')
        toast('保存失败：' + (e.message || String(e)), 'err')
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
        lastSaveOk = false
        setSaveState('error')
        toast('保存失败：' + (err.message || e.message), 'err')
        return false
      }
      const keep = await confirmDialog({
        title: '大纲冲突',
        message: '这份大纲已在别处被修改（另一个窗口、恢复版本或导入操作）。\n\n「保留我的修改」：先把对方版本存为历史版本，再用你的修改覆盖。\n「采用最新内容」：放弃你刚才的修改，刷新为对方版本。',
        confirmText: '保留我的修改',
        cancelText: '采用最新内容',
      })
      if (keep) {
        try {
          await api(`/projects/${projectId}/versions`, { method: 'POST', body: { label: '冲突前（其他窗口的版本）', reason: 'before-conflict-overwrite' } })
          await pushOutline(projectId, plan, latest)
          try { S.data.versions = (await api(`/projects/${projectId}/versions`)).versions || S.data.versions } catch { /* ignore */ }
          lastSaveOk = true
          setSaveState('saved')
          refreshChapterView()
          toast('已保留你的修改（对方版本已存为历史版本）')
          return true
        } catch (err) {
          saveDirty = true
          lastSaveOk = false
          setSaveState('error')
          toast('保存失败：' + (err.message || String(err)), 'err')
          return false
        }
      }
      S.data.outline = latest.chapters || []
      S.data.outlineRevision = typeof latest.revision === 'number' ? latest.revision : S.data.outlineRevision
      markOutlineSynced()
      if (!findChapter(S.data.outline, S.ui.selectedChapterId)) {
        const flat = flatten(S.data.outline)
        S.ui.selectedChapterId = flat.length ? flat[0].node.id : null
      }
      saveDirty = false
      lastSaveOk = true
      setSaveState('saved')
      refreshChapterView()
      toast('已刷新为最新版本，你刚才的修改未保存', 'warn')
      return false
    }

    /**
     * 确保当前大纲已落盘：有未保存的修改（或上次保存失败）就排一次保存，否则只等队列里已有的保存完成。
     * 返回 false 表示大纲没有保存成功，调用方应中止后续操作。
     */
    async function flushSave() {
      if (saveTimer) { clearTimeout(saveTimer); saveTimer = null }
      if (!S.data.project) return true
      if (saveDirty || !lastSaveOk) return saveOutlineNow()
      await saveQueue.idle()
      return lastSaveOk
    }

    function mutateChapter(chapterId, fn) {
      const hit = findChapter(S.data.outline, chapterId)
      if (!hit) return null
      fn(hit.node, hit)
      scheduleSave()
      return hit
    }
