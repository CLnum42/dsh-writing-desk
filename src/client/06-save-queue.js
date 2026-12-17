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

    /**
     * 立即保存一次（强制，不看有没有改动）。排队执行，body 在轮到时才取，所以总是存最新的 S.data.outline；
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
      try {
        const r = await api(`/projects/${projectId}/outline`, {
          method: 'PUT',
          body: { chapters: S.data.outline, baseRevision: S.data.outlineRevision },
        })
        if (r && typeof r.revision === 'number') S.data.outlineRevision = r.revision
        lastSaveOk = true
        setSaveState('saved')
        return true
      } catch (e) {
        if (e && (e.code === 'OUTLINE_CONFLICT' || e.status === 409)) {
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
              const r = await api(`/projects/${projectId}/outline`, { method: 'PUT', body: { chapters: S.data.outline, baseRevision: latest.revision } })
              if (r && typeof r.revision === 'number') S.data.outlineRevision = r.revision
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
        saveDirty = true
        lastSaveOk = false
        setSaveState('error')
        toast('保存失败：' + (e.message || String(e)), 'err')
        return false
      }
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
