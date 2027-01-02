    /* ───────────────────────── 提纲版本（独立版本线）：保存 / 时间线 / 对比 / 恢复 ───────────────────────── */

    function planVerReasonKey(v) {
      const r = String((v && v.reason) || '')
      if (r === 'legacy') return 'planver.reasonLegacy'
      if (r === 'before-ai-apply') return 'planver.reasonBeforeAi'
      if (r === 'ai-apply') return 'planver.reasonAi'
      if (r === 'before-restore') return 'planver.reasonBeforeRestore'
      if (r === 'before-import') return 'planver.reasonBeforeImport'
      if (r === 'manual') return 'planver.reasonManual'
      return 'planver.reasonAuto'
    }

    function planVerReasonBadgeClass(v) {
      const r = String((v && v.reason) || '')
      if (r === 'ai-apply') return 'wd-badge wd-badge-accent'
      if (r === 'manual' || r === 'legacy') return 'wd-badge'
      return 'wd-badge wd-badge-warn'
    }

    function planVerDefaultManualName(list) {
      const n = (Array.isArray(list) ? list : []).filter(v => !v.legacy && v.reason === 'manual').length + 1
      return tr('planver.saveDefaultLabel', { n })
    }

    async function planVerFetchList() {
      if (!S.data.project) return []
      const pid = S.data.project.id
      const r = await api(`/projects/${pid}/plan-versions`)
      if (!S.data.project || S.data.project.id !== pid) return []
      S.data.planVersions = r.versions || []
      if (typeof r.planRevision === 'number') S.data.planRevision = r.planRevision
      return S.data.planVersions
    }

    /** ② 的 ⋯ 菜单 / 版本历史入口：把各节当前提纲另存为一个独立版本（先保存未落盘修改）。 */
    function openPlanVersionSaveDialog(onSaved) {
      if (!S.data.project) return
      const pid = S.data.project.id
      const list = S.data.planVersions || []
      const nameIn = h('input', { class: 'wd-input', type: 'text', maxlength: '80', value: planVerDefaultManualName(list), 'aria-label': tr('planver.saveNameLabel') })
      const noteIn = h('textarea', { class: 'wd-textarea', rows: '3', maxlength: '500', placeholder: tr('planver.saveNotePlaceholder'), 'aria-label': tr('planver.saveNoteLabel') })
      const saveBtn = h('button', { class: 'wd-btn wd-btn-primary', type: 'button', disabled: projectIsArchived() }, tr('planver.saveConfirm'))
      const cancelBtn = h('button', { class: 'wd-btn', type: 'button' }, tr('common.cancel'))
      const submit = async () => {
        if (saveBtn.disabled) return
        const label = String(nameIn.value || '').trim()
        if (!label) { toast(tr('planver.nameRequired'), 'err'); try { nameIn.focus() } catch { /* ignore */ } return }
        saveBtn.disabled = true
        saveBtn.textContent = tr('planver.saving')
        try {
          if (!(await flushSave())) {
            saveBtn.disabled = false
            saveBtn.textContent = tr('planver.saveConfirm')
            toast(tr('planver.restoreCanceledSave'), 'err')
            return
          }
          if (!S.data.project || S.data.project.id !== pid) return
          const r = await api(`/projects/${pid}/plan-versions`, { method: 'POST', body: { label, note: String(noteIn.value || '').trim() } })
          S.data.planVersions = r.versions || S.data.planVersions
          if (typeof r.planRevision === 'number') S.data.planRevision = r.planRevision
          closeModal()
          toast(tr('planver.savedToast', { label: (r.version && r.version.label) || label }))
          if (typeof onSaved === 'function') { try { await onSaved() } catch { /* ignore */ } }
        } catch (e) {
          saveBtn.disabled = false
          saveBtn.textContent = tr('planver.saveConfirm')
          toast(tr('planver.saveFailed', { error: (e && e.message) || String(e) }), 'err')
        }
      }
      saveBtn.addEventListener('click', submit)
      cancelBtn.addEventListener('click', () => closeModal())
      nameIn.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); submit() } })
      showModal({
        title: tr('planver.saveTitle'),
        width: 480,
        content: h('div', { class: 'wd-pver-form' },
          h('div', { class: 'wd-form-hint' }, tr('planver.subtitle')),
          h('div', { class: 'wd-form-row', style: { marginTop: '10px' } }, h('label', null, tr('planver.saveNameLabel')), nameIn),
          h('div', { class: 'wd-form-row', style: { marginTop: '10px' } }, h('label', null, tr('planver.saveNoteLabel')), noteIn),
        ),
        footer: [cancelBtn, saveBtn],
      })
      setTimeout(() => { try { nameIn.focus(); nameIn.select() } catch { /* ignore */ } }, 30)
    }

    function openPlanVersionRenameDialog(v, onSaved) {
      if (!v || v.legacy || !S.data.project) return
      const pid = S.data.project.id
      const labelIn = h('input', { class: 'wd-input', type: 'text', maxlength: '80', value: v.label || '', 'aria-label': tr('planver.saveNameLabel') })
      const noteIn = h('textarea', { class: 'wd-textarea', rows: '3', maxlength: '500', placeholder: tr('planver.saveNotePlaceholder'), 'aria-label': tr('planver.saveNoteLabel') })
      noteIn.value = v.note || ''
      const saveBtn = h('button', { class: 'wd-btn wd-btn-primary', type: 'button', disabled: projectIsArchived() }, tr('board.save'))
      const submit = async () => {
        const label = String(labelIn.value || '').trim()
        if (!label) { toast(tr('planver.nameRequired'), 'err'); try { labelIn.focus() } catch { /* ignore */ } return }
        saveBtn.disabled = true
        try {
          const r = await api(`/projects/${pid}/plan-versions/${encodeURIComponent(v.id)}`, { method: 'PATCH', body: { label, note: String(noteIn.value || '').trim() } })
          S.data.planVersions = r.versions || S.data.planVersions
          closeModal()
          toast(tr('planver.renameSaved'))
          if (typeof onSaved === 'function') { try { await onSaved() } catch { /* ignore */ } }
        } catch (e) {
          saveBtn.disabled = false
          toast(tr('planver.saveFailed', { error: (e && e.message) || String(e) }), 'err')
        }
      }
      saveBtn.addEventListener('click', submit)
      labelIn.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); submit() } })
      showModal({
        title: tr('planver.renameTitle'),
        width: 480,
        content: h('div', { class: 'wd-pver-form' },
          h('div', { class: 'wd-form-row' }, h('label', null, tr('planver.saveNameLabel')), labelIn),
          h('div', { class: 'wd-form-row', style: { marginTop: '10px' } }, h('label', null, tr('planver.saveNoteLabel')), noteIn),
        ),
        footer: [h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, tr('common.cancel')), saveBtn],
      })
      setTimeout(() => { try { labelIn.focus() } catch { /* ignore */ } }, 30)
    }

    function planVerChapterTitle(chapterId) {
      try {
        const hit = findChapter(S.data.outline, chapterId)
        return (hit && hit.node && hit.node.title) || ''
      } catch { return '' }
    }

    function planVerTag(text, kind) {
      return h('span', { class: 'wd-vcmp-tag ' + (kind || '') }, text)
    }

    /** 提纲版本对比弹窗：文字按段落/词级差异显示，素材块作为原子单独列出（保留 / 节内移动 / 新增 / 缺失）。 */
    function openPlanVersionCompareModal(spec) {
      const baseLabel = spec.baseLabel || ''
      const otherLabel = spec.otherLabel || ''
      const diffs = Array.isArray(spec.diffs) ? spec.diffs : []
      const content = h('div', { class: 'wd-pver-compare' },
        h('div', { class: 'wd-form-hint', style: { marginBottom: '8px' } }, tr('planver.compareHeading', { base: baseLabel, other: otherLabel })),
      )
      if (!diffs.length) {
        content.appendChild(emptyState({ icon: 'check', title: tr('planver.compareNoDiff') }))
      }
      for (const d of diffs) {
        const title = planVerChapterTitle(d.chapterId) || tr('planver.unknownSection')
        const tags = []
        if (d.status === 'added') tags.push(planVerTag(tr('planver.addedTag'), 'add'))
        else if (d.status === 'removed') tags.push(planVerTag(tr('planver.removedTag'), 'del'))
        else tags.push(planVerTag(tr('planver.changedTag'), ''))
        const card = h('div', { class: 'wd-vcmp-ch' },
          h('div', { class: 'wd-vcmp-chhead' }, h('div', { class: 'wd-vcmp-chtitle' }, h('h4', null, title), ...tags)),
        )
        if (d.metaChanged) card.appendChild(h('div', { class: 'wd-vcmp-meta' }, tr('planver.metaChanged')))
        const at = d.atoms || {}
        const hasAtomInfo = (at.kept || at.moved || at.added || at.removed)
        if (hasAtomInfo) {
          card.appendChild(h('div', { class: 'wd-vcmp-meta' }, tr('planver.atomsLine', { kept: at.kept || 0, moved: at.moved || 0, added: at.added || 0, removed: at.removed || 0 })))
          if (at.addedLabels && at.addedLabels.length) card.appendChild(h('div', { class: 'wd-vcmp-meta' }, tr('planver.atomsAdded', { items: at.addedLabels.join(tr('planver.atomsSep')) })))
          if (at.removedLabels && at.removedLabels.length) card.appendChild(h('div', { class: 'wd-vcmp-meta' }, tr('planver.atomsRemoved', { items: at.removedLabels.join(tr('planver.atomsSep')) })))
        }
        const rows = d.rows || []
        if (rows.length) {
          const rowsEl = h('div', { class: 'wd-vcmp-rows' })
          for (const row of rows) {
            if (row.kind === 'same') {
              if (!String(row.aText || '').trim()) continue
              rowsEl.appendChild(h('div', { class: 'wd-vcmp-row same' }, h('div', { class: 'wd-vcmp-cell old' }, h('div', { class: 'wd-vcmp-text' }, row.aText || ''))))
              continue
            }
            const oldCell = h('div', { class: 'wd-vcmp-cell old' })
            const newCell = h('div', { class: 'wd-vcmp-cell new' })
            if (row.a !== null && row.a !== undefined) {
              const segs = row.segs || [{ t: 'del', s: row.aText || '' }]
              oldCell.appendChild(h('div', { class: 'wd-vcmp-text' }, typeof vcmpSegNodes === 'function' ? vcmpSegNodes(segs, 'old') : (row.aText || '')))
            }
            if (row.b !== null && row.b !== undefined) {
              const segs = row.segs || [{ t: 'add', s: row.bText || '' }]
              newCell.appendChild(h('div', { class: 'wd-vcmp-text' }, typeof vcmpSegNodes === 'function' ? vcmpSegNodes(segs, 'new') : (row.bText || '')))
            }
            rowsEl.appendChild(h('div', { class: 'wd-vcmp-row ' + row.kind }, oldCell, newCell))
          }
          card.appendChild(rowsEl)
        } else if (!hasAtomInfo && !d.metaChanged) {
          card.appendChild(h('div', { class: 'wd-vcmp-sameline' }, d.status === 'added' ? tr('planver.addedTag') : (d.status === 'removed' ? tr('planver.removedTag') : tr('planver.changedTag'))))
        }
        content.appendChild(card)
      }
      showModal({
        title: tr('planver.compareTitle'),
        width: 860,
        content,
        footer: [h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, tr('modal.gotIt'))],
      })
    }

    /** 提纲版本历史：独立时间线（含旧整书版本只读兼容项），支持保存 / 改名 / 与当前或两版互比 / 整份恢复。 */
    function openPlanVersionsModal() {
      if (!S.data.project) return
      const pid = S.data.project.id
      let picks = []
      let loading = true
      let loadError = ''
      const body = h('div', { class: 'wd-pver-body' })
      const saveBtn = h('button', { class: 'wd-btn wd-btn-primary', type: 'button', disabled: projectIsArchived(), onClick: () => openPlanVersionSaveDialog(reload) }, tr('planver.saveBtn'))

      const reload = async () => {
        loading = true
        loadError = ''
        paint()
        try {
          const list = await planVerFetchList()
          picks = picks.filter(id => list.some(v => v.id === id && v.hasPlanData))
          loading = false
          paint()
        } catch (e) {
          loading = false
          loadError = (e && e.message) || String(e)
          paint()
        }
      }

      const compareWithCurrent = async v => {
        try {
          const okSave = await flushSave()
          if (!okSave) { toast(tr('planver.restoreCanceledSave'), 'err'); return }
          const r = await api(`/projects/${pid}/plan-versions/${encodeURIComponent(v.id)}`)
          const snap = r.version || {}
          const curEntries = planEntriesFromChapters(S.data.outline)
          const orderIds = flatten(S.data.outline).map(x => x.node && x.node.id).filter(Boolean)
          const diffs = planVersionDiff(snap.entries || {}, curEntries, orderIds)
          openPlanVersionCompareModal({ baseLabel: v.label || tr('planver.title'), otherLabel: tr('planver.currentLabel'), diffs })
        } catch (e) {
          toast(tr('planver.compareFailed', { error: (e && e.message) || String(e) }), 'err')
        }
      }

      const comparePicked = async () => {
        const metas = picks.map(id => (S.data.planVersions || []).find(v => v.id === id)).filter(Boolean)
        if (metas.length !== 2) return
        try {
          const [ra, rb] = await Promise.all(metas.map(v => api(`/projects/${pid}/plan-versions/${encodeURIComponent(v.id)}`)))
          let base = { meta: metas[0], snap: ra.version || {} }
          let other = { meta: metas[1], snap: rb.version || {} }
          if (new Date(base.meta.createdAt || 0) > new Date(other.meta.createdAt || 0)) { const t = base; base = other; other = t }
          const orderIds = flatten(S.data.outline).map(x => x.node && x.node.id).filter(Boolean)
          const diffs = planVersionDiff(base.snap.entries || {}, other.snap.entries || {}, orderIds)
          openPlanVersionCompareModal({ baseLabel: base.meta.label || tr('planver.title'), otherLabel: other.meta.label || tr('planver.title'), diffs })
        } catch (e) {
          toast(tr('planver.compareFailed', { error: (e && e.message) || String(e) }), 'err')
        }
      }

      const restore = async v => {
        if (!v.hasPlanData) { toast(tr('planver.restoreDisabled'), 'warn'); return }
        const ok = await confirmDialog({
          title: tr('planver.restoreTitle'),
          message: tr('planver.restoreConfirm', { label: v.label || tr('planver.title'), n: v.sectionCount || 0 }),
          confirmText: tr('planver.restoreThis'),
          cancelText: tr('common.cancel'),
        })
        if (!ok) return
        if (!(await flushSave())) { toast(tr('planver.restoreCanceledSave'), 'err'); return }
        const expected = typeof S.data.planRevision === 'number' ? S.data.planRevision : 0
        try {
          const r = await api(`/projects/${pid}/plan-versions/${encodeURIComponent(v.id)}/restore`, { method: 'POST', body: { expectedPlanRevision: expected } })
          try { releaseLiveRichChapterEditors() } catch { /* ignore */ }
          try { boardPlanResetEditors() } catch { /* ignore */ }
          setOutlineData(r.chapters || S.data.outline)
          clearWordCountCache()
          markOutlineSynced()
          if (typeof r.revision === 'number') S.data.outlineRevision = r.revision
          if (typeof r.planRevision === 'number') S.data.planRevision = r.planRevision
          if (Array.isArray(r.planVersions)) S.data.planVersions = r.planVersions
          S.transient.preview = null
          setSaveState('saved')
          const flat = flatten(S.data.outline)
          if (!S.ui.selectedChapterId || !findChapter(S.data.outline, S.ui.selectedChapterId)) {
            S.ui.selectedChapterId = flat.length ? flat[0].node.id : null
          }
          closeAllModals()
          render()
          if (r.unchanged) toast(tr('planver.restoreUnchanged'))
          else if (Array.isArray(r.skippedIds) && r.skippedIds.length) toast(tr('planver.restoreDoneSkipped', { n: r.restoredCount || 0, k: r.skippedIds.length }))
          else toast(tr('planver.restoreDone', { n: r.restoredCount || 0 }))
        } catch (e) {
          if (e && e.code === 'PLAN_RESTORE_CONFLICT') {
            toast(tr('planver.restoreConflict'), 'warn')
            try {
              const latest = await api(`/projects/${pid}/outline`)
              try { releaseLiveRichChapterEditors() } catch { /* ignore */ }
              try { boardPlanResetEditors() } catch { /* ignore */ }
              setOutlineData(latest.chapters || [])
              if (typeof latest.revision === 'number') S.data.outlineRevision = latest.revision
              if (typeof latest.planRevision === 'number') S.data.planRevision = latest.planRevision
              markOutlineSynced()
              clearWordCountCache()
              refreshBoardView()
            } catch { /* ignore */ }
            await reload()
          } else if (e && e.code === 'PLAN_VERSION_NO_PLAN') {
            toast(tr('planver.restoreDisabled'), 'warn')
          } else {
            toast(tr('planver.restoreFailed', { error: (e && e.message) || String(e) }), 'err')
          }
        }
      }

      const buildItem = v => {
        const label = v.label || tr('planver.title')
        const archived = projectIsArchived()
        const canUse = !!v.hasPlanData
        const pickBox = h('input', {
          type: 'checkbox', checked: picks.includes(v.id), disabled: !canUse, title: tr('planver.pickHint'), 'aria-label': tr('planver.pickHint'),
          onChange: e => {
            const on = !!(e && e.target && e.target.checked)
            picks = picks.filter(x => x !== v.id)
            if (on) { if (picks.length >= 2) toast(tr('version.selectMostTwoVersionsCompare'), 'warn'); else picks.push(v.id) }
            paint()
          },
        })
        const acts = []
        if (!v.legacy) acts.push(h('button', {
          type: 'button', class: 'wd-iconbtn', title: tr('planver.rename'), 'aria-label': tr('planver.rename'),
          disabled: archived, onClick: () => openPlanVersionRenameDialog(v, reload),
        }, ic('pen', 12)))
        acts.push(h('button', {
          type: 'button', class: 'wd-btn wd-btn-sm', disabled: !canUse, title: !canUse ? tr('planver.restoreDisabled') : '',
          onClick: () => compareWithCurrent(v),
        }, tr('planver.compareCurrent')))
        acts.push(h('button', {
          type: 'button', class: 'wd-btn wd-btn-sm wd-btn-primary', disabled: archived || !canUse,
          title: !canUse ? tr('planver.restoreDisabled') : '', onClick: () => restore(v),
        }, tr('planver.restore')))
        return h('div', { class: 'wd-pver-item' },
          h('div', { class: 'wd-pver-head' },
            pickBox,
            h('span', { class: 'wd-pver-name', title: label }, label),
            h('span', { class: planVerReasonBadgeClass(v) }, tr(planVerReasonKey(v))),
          ),
          h('div', { class: 'wd-pver-meta' },
            h('span', null, fmtTime(v.createdAt)),
            canUse ? h('span', null, tr('planver.sectionsBadge', { n: v.sectionCount || 0 })) : null,
            canUse ? h('span', null, tr('planver.materialsBadge', { n: v.materialCount || 0 })) : h('span', null, tr('planver.legacyNoPlan')),
          ),
          v.legacy ? h('div', { class: 'wd-form-hint' }, tr('planver.legacyRef')) : null,
          v.note ? h('div', { class: 'wd-vhist-note', title: v.note }, v.note) : null,
          h('div', { class: 'wd-pver-acts' }, ...acts),
        )
      }

      const paint = () => {
        const list = S.data.planVersions || []
        if (loading) {
          body.replaceChildren(h('div', { class: 'wd-empty' }, tr('planver.loading')))
          return
        }
        if (loadError) {
          body.replaceChildren(emptyState({
            icon: 'alert', title: tr('planver.loadFailed', { error: loadError }),
            action: h('button', { class: 'wd-btn wd-btn-sm', type: 'button', onClick: () => { void reload() } }, tr('planver.retry')),
          }))
          return
        }
        const children = [
          h('div', { class: 'wd-form-hint' }, tr('planver.subtitle')),
          picks.length
            ? h('div', { class: 'wd-import-bar wd-pver-pickbar' },
                h('span', { style: { flex: 1 } }, picks.length === 2 ? String(tr('version.versionsSelected', { n: 2 })) : String(tr('planver.pickHint'))),
                picks.length === 2 ? h('button', { class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', onClick: () => { void comparePicked() } }, tr('planver.comparePicked')) : null,
                h('button', { class: 'wd-btn wd-btn-sm', type: 'button', onClick: () => { picks = []; paint() } }, tr('planver.clearPicks')),
              )
            : null,
          h('div', { class: 'wd-pver-list' },
            list.length
              ? list.map(buildItem)
              : emptyState({ icon: 'history', title: tr('planver.empty'), hint: tr('planver.emptyHint') }),
          ),
        ]
        body.replaceChildren(...children.filter(Boolean))
      }

      showModal({
        title: tr('planver.title'),
        width: 620,
        content: body,
        footer: [saveBtn, h('span', { class: 'grow' }), h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, tr('modal.gotIt'))],
      })
      void reload()
    }
