    /* ───────────────────────── save queue ───────────────────────── */

    function setSaveState(state) {
      S.saveState = state
      if (state === 'saved') S.lastSavedAt = new Date().toISOString()
      updateSaveIndicator()
    }

    function updateSaveIndicator() {
      const el = document.querySelector('.wd-savedot')
      if (!el) return
      el.classList.toggle('saving', S.saveState === 'saving')
      el.classList.toggle('err', S.saveState === 'error')
      const lbl = el.querySelector('span')
      if (lbl) lbl.textContent = S.saveState === 'saving' ? '保存中…' : S.saveState === 'error' ? '保存失败' : `已保存 ${fmtTime(S.lastSavedAt)}`
    }

    function scheduleSave() {
      if (!S.project) return
      saveDirty = true
      setSaveState('saving')
      clearTimeout(saveTimer)
      saveTimer = setTimeout(() => { saveTimer = null; flushSave() }, 700)
    }

    async function saveOutlineNow() {
      if (!S.project) return false
      if (saveInFlight) {
        saveDirty = true
        while (saveInFlight) await new Promise(r => setTimeout(r, 20))
        if (!saveDirty) return true
        return saveOutlineNow()
      }
      saveInFlight = true
      saveDirty = false
      try {
        const r = await api(`/projects/${S.project.id}/outline`, {
          method: 'PUT',
          body: { chapters: S.outline, baseRevision: S.outlineRevision },
        })
        if (r && typeof r.revision === 'number') S.outlineRevision = r.revision
        setSaveState('saved')
        return true
      } catch (e) {
        saveDirty = false
        if (e && (e.code === 'OUTLINE_CONFLICT' || e.status === 409)) {
          try {
            const latest = await api(`/projects/${S.project.id}/outline`)
            S.outline = latest.chapters || []
            S.outlineRevision = typeof latest.revision === 'number' ? latest.revision : S.outlineRevision
            setSaveState('saved')
            render()
            toast('大纲已在其他地方更新，已刷新为最新版本；刚才冲突的修改未保存', 'err')
          } catch (err) {
            setSaveState('error')
            toast('保存失败：' + (err.message || e.message), 'err')
          }
        } else {
          setSaveState('error')
          toast('保存失败：' + (e.message || String(e)), 'err')
        }
        return false
      } finally {
        saveInFlight = false
        if (saveDirty) flushSave()
      }
    }

    async function flushSave() {
      if (saveTimer) { clearTimeout(saveTimer); saveTimer = null }
      if (!S.project) return true
      while (saveInFlight) await new Promise(r => setTimeout(r, 20))
      if (!saveDirty) return true
      return saveOutlineNow()
    }

    function mutateChapter(chapterId, fn) {
      const hit = findChapter(S.outline, chapterId)
      if (!hit) return null
      fn(hit.node, hit)
      scheduleSave()
      return hit
    }
