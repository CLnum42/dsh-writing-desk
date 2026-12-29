    // 版本对比的展示辅助：章节映射、差异统计、词级片段渲染与版本名称/备注编辑。
    // 版本对比 2.0：词级 / 行级切换、并排视图、左侧差异章列表、按章 / 按段局部恢复、任意两个版本互比。
    // 纯文本差异算法在 src/shared/version-diff.js（服务端局部恢复共用同一口径）。

    function vcmpChaptersMap(chapters) {
      const map = new Map()
      for (const item of flatten(chapters || [])) {
        if (item && item.node && item.node.id) map.set(item.node.id, item.node)
      }
      return map
    }

    function vcmpTextsEqual(a, b) {
      return String(a == null ? '' : a) === String(b == null ? '' : b)
    }

    function vcmpCommentsKey(node) {
      try { return commentFingerprint(node && node.comments) } catch { return '' }
    }

    function vcmpNodeChanged(a, b) {
      if (!a || !b) return true
      if (!vcmpTextsEqual(a.draft, b.draft)) return true
      if (!vcmpTextsEqual(a.title, b.title)) return true
      if (!vcmpTextsEqual(a.requirement, b.requirement)) return true
      if (!vcmpTextsEqual(a.gist, b.gist)) return true
      if (!vcmpTextsEqual(a.plan, b.plan)) return true
      if (!vcmpTextsEqual(a.targetWords || '', b.targetWords || '')) return true
      if (vcmpCommentsKey(a) !== vcmpCommentsKey(b)) return true
      return false
    }

    function vcmpNodeMetaLabels(a, b) {
      if (!a) return [tr('version.addedSections')]
      if (!b) return [tr('version.deletedSections')]
      const out = []
      if (!vcmpTextsEqual(a.title, b.title)) out.push(tr('lib.zotero.changeTitle'))
      if (!vcmpTextsEqual(a.requirement, b.requirement)) out.push(tr('version.writingBrief'))
      if (!vcmpTextsEqual(a.gist, b.gist)) out.push(tr('settings.label42'))
      if (!vcmpTextsEqual(a.plan, b.plan)) out.push(tr('lib.material.outlinePlan'))
      if (!vcmpTextsEqual(a.targetWords || '', b.targetWords || '')) out.push(tr('version.targetWords'))
      if (vcmpCommentsKey(a) !== vcmpCommentsKey(b)) out.push(tr('editor.notes'))
      return out
    }

    function vcmpCountRows(rows) {
      let added = 0, removed = 0
      for (const row of rows || []) {
        if (row.kind === 'same') continue
        if (row.kind === 'del') { removed += String(row.aText || '').length; continue }
        if (row.kind === 'add') { added += String(row.bText || '').length; continue }
        for (const op of row.segs || []) {
          if (op.t === 'add') added += String(op.s || '').length
          else if (op.t === 'del') removed += String(op.s || '').length
        }
      }
      return { added, removed }
    }

    function vcmpChangedSourceIndexes(currentDraft, sourceDraft) {
      const set = new Set()
      const rows = vdiffAlignRows(currentDraft || '', sourceDraft || '', { unit: 'paragraph', inline: false })
      for (const row of rows) {
        if (row.kind !== 'same' && row.b !== null && row.b !== undefined) set.add(row.b)
      }
      return set
    }

    function vcmpSegNodes(segs, side) {
      const out = []
      for (const op of segs || []) {
        if (!op || !op.s) continue
        if (side === 'old') {
          if (op.t === 'add') continue
          if (op.t === 'del') out.push(h('del', { class: 'wd-vcmp-del' }, op.s))
          else out.push(op.s)
        } else {
          if (op.t === 'del') continue
          if (op.t === 'add') out.push(h('ins', { class: 'wd-vcmp-add' }, op.s))
          else out.push(op.s)
        }
      }
      return out
    }

    function vcmpReasonLabel(v) {
      if (!v) return ''
      const r = String(v.reason || '')
      if (r === 'commit') return tr('settings.commit')
      if (r === 'manual') return tr('version.manual')
      if (r === 'before-restore') return tr('version.autoBeforeRestore')
      if (r === 'before-replace') return tr('version.autoBeforeReplacing')
      if (r === 'before-conflict-overwrite') return tr('version.autoSavedBeforeConflictOverwrite')
      if (r.indexOf('before') === 0 || r.indexOf('ai') === 0 || r === 'zotero-import' || r === 'export-before') return tr('modal.auto')
      return ''
    }

    function vcmpVersionOption(v) {
      const label = String(translateText((v && v.label) || tr('version.untitledVersion')))
      const time = v && v.createdAt ? fmtTime(v.createdAt) : ''
      return time ? `${label} · ${time}` : label
    }

    /** 版本命名 / 备注编辑弹窗（从历史抽屉的铅笔按钮进入）。 */
    function openVersionMetaDialog(v) {
      if (!v || !v.id || !S.data.project) return
      const labelIn = h('input', { class: 'wd-input', type: 'text', maxlength: '80', value: v.label || '', 'aria-label': tr('version.versionName') })
      const noteIn = h('textarea', { class: 'wd-textarea', rows: '3', maxlength: '500', placeholder: tr('version.optionalWhatChangedThisVersion2'), 'aria-label': tr('version.versionNotes') })
      noteIn.value = v.note || ''
      const saveBtn = h('button', { class: 'wd-btn wd-btn-primary' }, tr('board.save'))
      const cancelBtn = h('button', { class: 'wd-btn' }, tr('common.cancel'))
      const submit = async () => {
        const label = String(labelIn.value || '').trim()
        if (!label) { toast(tr('version.versionNameCannotBeEmpty'), 'err'); try { labelIn.focus() } catch { /* ignore */ } return }
        saveBtn.disabled = true
        try {
          const r = await api(`/projects/${S.data.project.id}/versions/${encodeURIComponent(v.id)}`, {
            method: 'PATCH',
            body: { label, note: String(noteIn.value || '').trim() },
          })
          S.data.versions = r.versions || S.data.versions
          closeModal()
          refreshRegions(['history'])
          toast(tr('version.versionNameNotesUpdated'))
        } catch (e) {
          saveBtn.disabled = false
          toast(tr('review.saveFailed') + (e.message || e), 'err')
        }
      }
      saveBtn.addEventListener('click', submit)
      cancelBtn.addEventListener('click', () => closeModal())
      labelIn.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); submit() } })
      showModal({
        title: tr('version.versionNameNotes'),
        width: 480,
        content: h('div', { class: 'wd-vcmp-metaform' },
          h('div', { class: 'wd-form-row' }, h('label', null, tr('version.versionName')), labelIn),
          h('div', { class: 'wd-form-row', style: { marginTop: '10px' } }, h('label', null, tr('review.notesOptional')), noteIn),
          h('div', { class: 'wd-form-hint' }, tr('version.autoReasonLine', { reason: vcmpReasonLabel(v) || tr('version.manualReason') })),
        ),
        footer: [cancelBtn, saveBtn],
      })
      setTimeout(() => { try { labelIn.focus() } catch { /* ignore */ } }, 30)
    }
