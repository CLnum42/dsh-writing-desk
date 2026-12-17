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
          let latest = null
          try {
            latest = await api(`/projects/${S.project.id}/outline`)
          } catch (err) {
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
              await api(`/projects/${S.project.id}/versions`, { method: 'POST', body: { label: '冲突前（其他窗口的版本）', reason: 'before-conflict-overwrite' } })
              const r = await api(`/projects/${S.project.id}/outline`, { method: 'PUT', body: { chapters: S.outline, baseRevision: latest.revision } })
              if (r && typeof r.revision === 'number') S.outlineRevision = r.revision
              try { S.versions = (await api(`/projects/${S.project.id}/versions`)).versions || S.versions } catch { /* ignore */ }
              setSaveState('saved')
              render()
              toast('已保留你的修改（对方版本已存为历史版本）')
              return true
            } catch (err) {
              setSaveState('error')
              toast('保存失败：' + (err.message || String(err)), 'err')
              return false
            }
          }
          S.outline = latest.chapters || []
          S.outlineRevision = typeof latest.revision === 'number' ? latest.revision : S.outlineRevision
          if (!findChapter(S.outline, S.selectedChapterId)) {
            const flat = flatten(S.outline)
            S.selectedChapterId = flat.length ? flat[0].node.id : null
          }
          setSaveState('saved')
          render()
          toast('已刷新为最新版本，你刚才的修改未保存', 'warn')
          return false
        }
        setSaveState('error')
        toast('保存失败：' + (e.message || String(e)), 'err')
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
