    /* ───────────────────────── P2 AI 辅助：批量建议归类 / 笔记要点 / 批注合并为阅读小结 ─────────────────────────
     * 原则与 P0 / P1 一致：AI 只产出候选或只读预览，任何写入都由作者确认；写入前保存版本快照，成功后 toast 可撤销。
     */


    /** 给一条笔记提炼 3–5 条 AI 要点：只写 aiKeypoints，不覆盖正文，不改 updatedAt。 */
    async function generateNoteKeypoints(noteId) {
      return generateNoteAiField(noteId, {
        pathSuffix: '/keypoints',
        busyKey: 'noteKeypointsBusy',
        beforeStart: () => requireModel(),
        okToast: tr('ai.aiKeyPointsGeneratedKey'),
        failPrefix: tr('ai.failedGenerateKeyPoints'),
      })
    }

    /* ═══════════ 未挂章节笔记批量「建议归类」 ═══════════ */


    function classifyPairKey(chapterId, noteId) {
      return String(chapterId || '') + '\n' + String(noteId || '')
    }

    function classifySelectedPairs(st) {
      const pairs = []
      const groups = Array.isArray(st && st.result && st.result.suggestions) ? st.result.suggestions : []
      for (const g of groups) {
        for (const item of (g && g.notes) || []) {
          const key = classifyPairKey(g.chapterId, item.noteId)
          if (st.selected.has(key)) pairs.push({ chapterId: g.chapterId, noteId: item.noteId })
        }
      }
      return pairs
    }

    function runNoteClassifySuggest(opts = {}) {
      if (!S.data.project || !requireModel()) return
      if (!flattenOutline(S.data.outline || []).length) { toast(tr('ai.noOutlineYetCreateSections'), 'warn'); return }
      S.transient.classifyModal = { loading: true, fetching: false, busy: false, error: '', result: null, selected: new Set() }
      const body = h('div', { class: 'wd-audit wd-classify' })
      S.transient.classifyConfirmBtn = h('button', {
        class: 'wd-btn wd-btn-primary', type: 'button', dataset: { classifyConfirm: '1' }, disabled: true,
        onClick: () => { applyClassifySuggestions() },
      }, ic('check', 13), h('span', { class: 'wd-classify-confirm-label' }, tr('ai.confirmLink')))
      const overlay = showModal({
        title: tr('ai.aiSuggestedGroupingNotesNot'),
        width: 800,
        content: body,
        footer: [
          h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal(true) }, tr('common.cancel')),
          S.transient.classifyConfirmBtn,
        ],
        onClose: () => { S.transient.classifyModal = null; S.transient.classifyBodyEl = null; S.transient.classifyConfirmBtn = null },
      })
      S.transient.classifyBodyEl = body
      paintClassifyModal()
      executeNoteClassifySuggest()
    }

    async function executeNoteClassifySuggest() {
      const st = S.transient.classifyModal
      if (!st || st.fetching || st.busy || !S.data.project || !requireModel()) return
      st.fetching = true
      st.loading = true
      st.error = ''
      paintClassifyModal()
      try {
        const r = await api(`/projects/${S.data.project.id}/notes/classify-suggestions`, {
          method: 'POST',
          body: { provider: S.ui.model.provider, model: S.ui.model.model },
        })
        if (S.transient.classifyModal !== st) return
        st.result = r || { suggestions: [] }
        st.selected = new Set()
        for (const g of (st.result.suggestions || [])) {
          for (const item of (g && g.notes) || []) st.selected.add(classifyPairKey(g.chapterId, item.noteId))
        }
        st.loading = false
        st.error = ''
      } catch (e) {
        if (S.transient.classifyModal !== st) return
        st.loading = false
        st.error = (e && e.message) || String(e)
      } finally {
        if (S.transient.classifyModal === st) {
          st.fetching = false
          paintClassifyModal()
        }
      }
    }

    function paintClassifyModal() {
      const st = S.transient.classifyModal
      if (!st || !S.transient.classifyBodyEl) return
      const nSel = st.selected ? st.selected.size : 0
      if (S.transient.classifyConfirmBtn) {
        S.transient.classifyConfirmBtn.disabled = !!(st.loading || st.fetching || st.busy || st.error || !st.result || !nSel)
        const lbl = S.transient.classifyConfirmBtn.querySelector ? S.transient.classifyConfirmBtn.querySelector('.wd-classify-confirm-label') : null
        if (lbl) lbl.textContent = (st.busy ? (tr('ai.linking')) : tr('ai.confirmLinkPairsCount', { n: nSel }))
      }
      if (st.loading && !st.result) {
        S.transient.classifyBodyEl.replaceChildren(
          h('div', { class: 'wd-audit-loading' }, ic('spark', 14), tr('ai.aiIsReadingOutlineNotes')),
          h('div', { class: 'wd-form-hint' }, tr('ai.readOnlyCandidatesNothingIs')),
        )
        return
      }
      if (st.error && !st.result) {
        S.transient.classifyBodyEl.replaceChildren(
          h('div', { class: 'wd-audit-err' }, (tr('ai.failedGenerateSuggestions') + (st.error))),
          h('div', { class: 'wd-form-hint' }, tr('ai.outlineNotesLinksAreUnchanged')),
          h('div', { class: 'wd-classify-retry-row' }, h('button', {
            class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', dataset: { classifyRetry: '1' },
            onClick: () => { executeNoteClassifySuggest() },
          }, ic('refresh', 12), tr('ai.retry'))),
        )
        return
      }
      const r = st.result || {}
      const groups = Array.isArray(r.suggestions) ? r.suggestions : []
      const selectedPairs = classifySelectedPairs(st)
      const meta = h('div', { class: 'wd-audit-meta' },
        tr('ai.classifyMetaLine', { unlinked: r.unlinkedTotal != null ? r.unlinkedTotal : (r.considered || 0), considered: r.considered || 0, matched: r.matched || 0, model: aiModelLabel() }),
      )
      const hint = h('div', { class: 'wd-form-hint' },
        tr('ai.followingAreAISuggestedGroupings'),
      )
      const trunc = r.truncated ? h('div', { class: 'wd-ms-warn' }, tr('ai.classifyTruncatedNote', { n: r.considered || 0 })) : null
      const err = st.error ? h('div', { class: 'wd-audit-err' }, (tr('ai.linkFailed') + (st.error))) : null
      if (!groups.length) {
        S.transient.classifyBodyEl.replaceChildren(meta, hint, trunc, err, h('div', { class: 'wd-empty' }, tr('ai.noUnlinkedNotesThatFit')))
        return
      }
      const rows = groups.map(g => {
        const keys = (g.notes || []).map(x => classifyPairKey(g.chapterId, x.noteId))
        const picked = keys.filter(k => st.selected.has(k)).length
        const groupCb = h('input', {
          type: 'checkbox', checked: keys.length > 0 && picked === keys.length,
          title: tr('ai.selectAllSuggestionsUnderThis'), 'aria-label': tr('ai.selectAllUnderChapterAria', { title: g.chapterTitle || tr('lib.material.untitledSection') }),
          onClick: e => { if (e && e.stopPropagation) e.stopPropagation() },
          onChange: e => {
            const on = !!(e.target && e.target.checked)
            for (const k of keys) { if (on) st.selected.add(k); else st.selected.delete(k) }
            paintClassifyModal()
          },
        })
        groupCb.indeterminate = picked > 0 && picked < keys.length
        const items = (g.notes || []).map(item => {
          const key = classifyPairKey(g.chapterId, item.noteId)
          const checked = st.selected.has(key)
          const cb = h('input', {
            type: 'checkbox', checked,
            'aria-label': tr('ai.linkNoteToChapterAria', { note: item.title || tr('outline.untitledNote'), chapter: g.chapterTitle || tr('lib.material.untitledSection') }),
            onClick: e => { if (e && e.stopPropagation) e.stopPropagation() },
            onChange: e => {
              const on = !!(e.target && e.target.checked)
              if (on) st.selected.add(key); else st.selected.delete(key)
              paintClassifyModal()
            },
          })
          return h('div', { class: 'wd-classify-row' + (checked ? ' is-checked' : ''), dataset: { classifyNote: item.noteId, classifyChapter: g.chapterId } },
            cb,
            h('div', { class: 'wd-classify-row-body' },
              h('div', { class: 'wd-classify-title' }, item.title || tr('outline.untitledNote')),
              item.preview ? h('div', { class: 'wd-classify-preview' }, item.preview) : null,
              h('div', { class: 'wd-classify-reason' }, ic('spark', 11), tr('ai.message', { item: ((item.reason || tr('ai.aiConsidersThisNoteRelevant2'))) })),
            ),
          )
        })
        return h('div', { class: 'wd-classify-group', dataset: { classifyGroup: g.chapterId } },
          h('div', { class: 'wd-classify-group-head' },
            groupCb,
            h('span', { class: 'wd-classify-chapter' }, g.chapterTitle || tr('lib.material.untitledSection')),
            g.path && g.path !== g.chapterTitle ? h('span', { class: 'wd-classify-path' }, g.path) : null,
            h('span', { class: 'wd-mat-count' }, `${picked}/${keys.length}`),
          ),
          h('div', { class: 'wd-classify-group-items' }, items),
        )
      })
      S.transient.classifyBodyEl.replaceChildren(meta, hint, trunc, err, h('div', { class: 'wd-classify-list' }, rows))
    }

    /** 应用所选归类建议：before-links 快照 → 只追加关联（note_ref / noteIds），不改正文。 */
    async function applyClassifySuggestions() {
      const st = S.transient.classifyModal
      if (!st || st.busy || st.loading || st.fetching || st.error || !st.result || !S.data.project) return false
      const pairs = classifySelectedPairs(st)
      if (!pairs.length) { toast(tr('ai.selectSuggestionsLinkFirst'), 'warn'); return false }
      st.busy = true
      st.error = ''
      paintClassifyModal()
      try {
        const targets = []
        let skipped = 0
        for (const pair of pairs) {
          const hit = findChapter(S.data.outline || [], pair.chapterId)
          if (!hit) { skipped++; continue }
          const cur = Array.isArray(hit.node.noteIds) ? hit.node.noteIds : []
          if (cur.includes(pair.noteId)) { skipped++; continue }
          targets.push(pair)
        }
        if (!targets.length) {
          st.busy = false
          st.error = tr('ai.selectedNotesAreAlreadyLinked')
          paintClassifyModal()
          toast(tr('ai.selectedNotesAreAlreadyLinked2'), 'warn')
          return false
        }
        const snapshotId = await createBeforeLinksSnapshot()
        let added = 0
        for (const pair of targets) {
          const hit = findChapter(S.data.outline || [], pair.chapterId)
          if (!hit) { skipped++; continue }
          let ok = false
          try {
            ok = !!boardPlanAppendNoteRef(pair.chapterId, pair.noteId, 'board')
          } catch { ok = false }
          if (!ok) appendNoteRefToPlan(hit.node, pair.noteId)
          added++
        }
        if (!added) {
          st.busy = false
          st.error = tr('ai.noNotesLinkSectionMay')
          paintClassifyModal()
          toast(tr('ai.noNotesLink'), 'warn')
          return false
        }
        await saveOutlineNow()
        boardPlanPaintChrome()
        if (S.ui.mode === 'library' && S.ui.noteView === 'board') {
          boardRefresh()
        } else {
          refreshChapterView()
        }
        if (S.transient.classifyModal === st) closeModal(true)
        const opts = snapshotId
          ? { duration: 9000, action: { label: tr('common.undo'), onClick: () => { undoAiApply(snapshotId, null) } } }
          : {}
        toast(tr('ai.linkedPairsToast', { n: added, suffix: skipped ? tr('ai.skippedExistingSuffix', { n: skipped }) : '' }), 'ok', opts)
        return { added, skipped, snapshotId }
      } catch (e) {
        if (S.transient.classifyModal === st) {
          st.busy = false
          st.error = (e && e.message) || String(e)
          paintClassifyModal()
        }
        toast(tr('ai.linkFailed') + ((e && e.message) || String(e)), 'err')
        return false
      }
    }

    /* ═══════════ 批注多选：合并为阅读小结（只读预览 → 确认后新建笔记，不改原批注） ═══════════ */


    function selectedAnnotationIds() {
      // 批注笔记化后选中集合里存的是批注条目的 annotationId（兼容旧逐条批注笔记 id）
      const ids = []
      for (const id of (S.transient.annoSel || [])) {
        if (annoCardById(id)) ids.push(id)
      }
      return ids
    }

    function runAnnoReadingSummary() {
      if (!S.data.project) return
      const ids = selectedAnnotationIds()
      if (ids.length < 2) { toast(tr('ai.selectLeastAnnotationsBeforeMerging'), 'warn'); return }
      if (ids.length > 20) { toast(tr('ai.youCanMergeMostAnnotations'), 'warn'); return }
      if (!requireModel()) return
      S.transient.readingSummaryModal = {
        annotationIds: ids, loading: true, fetching: false, busy: false,
        error: '', result: null, title: '', content: '',
      }
      const body = h('div', { class: 'wd-audit wd-reading' })
      S.transient.readingCancelBtn = h('button', { class: 'wd-btn', type: 'button', dataset: { readingCancel: '1' }, onClick: () => closeModal(true) }, tr('common.cancel'))
      S.transient.readingRegenBtn = h('button', {
        class: 'wd-btn', type: 'button', dataset: { readingRegen: '1' }, disabled: true,
        onClick: () => { executeReadingSummary() },
      }, ic('refresh', 13), h('span', { class: 'wd-reading-regen-label' }, tr('editor.regenerate')))
      S.transient.readingConfirmBtn = h('button', {
        class: 'wd-btn wd-btn-primary', type: 'button', dataset: { readingConfirm: '1' }, disabled: true,
        onClick: () => { confirmReadingSummary() },
      }, ic('check', 13), h('span', { class: 'wd-reading-confirm-label' }, tr('ai.confirmNoteCreation')))
      showModal({
        title: tr('ai.mergeIntoReadingSummaryPreview'),
        width: 780,
        content: body,
        footer: [S.transient.readingCancelBtn, S.transient.readingRegenBtn, S.transient.readingConfirmBtn],
        onClose: () => { S.transient.readingSummaryModal = null; S.transient.readingBodyEl = null; S.transient.readingCancelBtn = null; S.transient.readingRegenBtn = null; S.transient.readingConfirmBtn = null },
      })
      S.transient.readingBodyEl = body
      paintReadingSummaryModal()
      executeReadingSummary()
    }

    async function executeReadingSummary() {
      const st = S.transient.readingSummaryModal
      if (!st || st.fetching || st.busy || !S.data.project || !requireModel()) return
      st.fetching = true
      st.loading = true
      st.error = ''
      paintReadingSummaryModal()
      try {
        const r = await api(`/projects/${S.data.project.id}/notes/reading-summary`, {
          method: 'POST',
          body: { provider: S.ui.model.provider, model: S.ui.model.model, annotationIds: st.annotationIds.slice() },
        })
        if (S.transient.readingSummaryModal !== st) return
        st.result = r || {}
        st.title = String((r && r.title) || tr('ai.readingSummary'))
        st.content = String((r && r.content) || '')
        st.loading = false
        st.error = ''
      } catch (e) {
        if (S.transient.readingSummaryModal !== st) return
        st.loading = false
        st.error = (e && e.message) || String(e)
      } finally {
        if (S.transient.readingSummaryModal === st) {
          st.fetching = false
          paintReadingSummaryModal()
        }
      }
    }

    function updateReadingSummaryFooter() {
      const st = S.transient.readingSummaryModal
      if (!st) return
      const busy = !!(st.busy || st.loading || st.fetching)
      if (S.transient.readingCancelBtn) S.transient.readingCancelBtn.disabled = !!st.busy
      if (S.transient.readingRegenBtn) {
        S.transient.readingRegenBtn.disabled = busy
        const lbl = S.transient.readingRegenBtn.querySelector ? S.transient.readingRegenBtn.querySelector('.wd-reading-regen-label') : null
        if (lbl) lbl.textContent = st.fetching && st.result ? tr('lib.detail.generating') : tr('editor.regenerate')
      }
      if (S.transient.readingConfirmBtn) {
        const ok = !busy && !!st.result && !!String(st.title || '').trim() && !!String(st.content || '').trim()
        S.transient.readingConfirmBtn.disabled = !ok
        const lbl = S.transient.readingConfirmBtn.querySelector ? S.transient.readingConfirmBtn.querySelector('.wd-reading-confirm-label') : null
        if (lbl) lbl.textContent = st.busy ? tr('ai.creating') : tr('ai.confirmNoteCreation')
      }
    }

    function paintReadingSummaryModal() {
      const st = S.transient.readingSummaryModal
      if (!st || !S.transient.readingBodyEl) return
      updateReadingSummaryFooter()
      if (st.loading && !st.result) {
        S.transient.readingBodyEl.replaceChildren(
          h('div', { class: 'wd-audit-loading' }, ic('spark', 14), tr('ai.readingSummaryLoading', { n: st.annotationIds.length })),
          h('div', { class: 'wd-form-hint' }, tr('ai.previewOnlyNoAnnotationsAre')),
        )
        return
      }
      if (st.error && !st.result) {
        S.transient.readingBodyEl.replaceChildren(
          h('div', { class: 'wd-audit-err' }, (tr('ai.failedGenerateReadingSummary') + (st.error))),
          h('div', { class: 'wd-form-hint' }, tr('ai.originalAnnotationsNotesAreUnchanged')),
        )
        return
      }
      const r = st.result || {}
      const meta = h('div', { class: 'wd-audit-meta' },
        tr('ai.readingSummaryMeta', { n: r.count || st.annotationIds.length, model: aiModelLabel(), suffix: st.fetching ? tr('ai.regeneratingDotSuffix') : '' }),
      )
      const hint = h('div', { class: 'wd-form-hint wd-reading-hint' },
        tr('ai.previewOnlyAfterConfirmationStandalone'),
      )
      const err = st.error ? h('div', { class: 'wd-audit-err' }, (tr('ai.regenerateFailedPreviousResultKept') + (st.error))) : null
      const titleIn = h('input', {
        class: 'wd-input wd-reading-title', type: 'text', id: 'wd-reading-title-input', value: st.title || '',
        placeholder: tr('ai.readingSummaryTitle'), 'aria-label': tr('ai.readingSummaryTitle'), dataset: { readingTitle: '1' },
        onInput: e => { if (S.transient.readingSummaryModal) { S.transient.readingSummaryModal.title = String((e.target && e.target.value) || ''); updateReadingSummaryFooter() } },
      })
      const contentIn = h('textarea', {
        class: 'wd-input wd-form-textarea wd-reading-textarea', rows: 12, id: 'wd-reading-content-input',
        placeholder: tr('ai.readingSummaryBody'), 'aria-label': tr('ai.readingSummaryBody'), dataset: { readingContent: '1' },
        onInput: e => { if (S.transient.readingSummaryModal) { S.transient.readingSummaryModal.content = String((e.target && e.target.value) || ''); updateReadingSummaryFooter() } },
      })
      contentIn.value = st.content || ''
      S.transient.readingBodyEl.replaceChildren(
        meta, hint, err,
        h('label', { class: 'wd-form-label', for: 'wd-reading-title-input' }, tr('lib.detail.noteTitle')),
        titleIn,
        h('label', { class: 'wd-form-label', for: 'wd-reading-content-input' }, tr('ai.readingSummaryBodyEditable')),
        contentIn,
      )
      updateReadingSummaryFooter()
    }

    async function confirmReadingSummary() {
      const st = S.transient.readingSummaryModal
      if (!st || st.busy || st.loading || st.fetching || !st.result || !S.data.project) return null
      const titleEl = S.transient.readingBodyEl && S.transient.readingBodyEl.querySelector ? S.transient.readingBodyEl.querySelector('[data-reading-title]') : null
      const contentEl = S.transient.readingBodyEl && S.transient.readingBodyEl.querySelector ? S.transient.readingBodyEl.querySelector('[data-reading-content]') : null
      if (titleEl) st.title = String(titleEl.value || '')
      if (contentEl) st.content = String(contentEl.value || '')
      const title = String(st.title || '').trim()
      const content = String(st.content || '').trim()
      if (!title || !content) {
        toast(tr('ai.titleBodyCannotBeEmpty'), 'warn')
        updateReadingSummaryFooter()
        return null
      }
      st.busy = true
      st.error = ''
      paintReadingSummaryModal()
      try {
        const r = await api(`/projects/${S.data.project.id}/notes`, { method: 'POST', body: { title, content } })
        const note = r && r.note
        if (!note || !note.id) throw new Error(tr('ai.serverDidNotReturnNew'))
        prependNoteSummary(note)
        S.cache.noteFull = S.cache.noteFull || {}
        S.cache.noteFull[note.id] = note
        if (S.transient.annoSel && S.transient.annoSel.clear) S.transient.annoSel.clear()
        S.transient.annoSelectMode = false
        if (S.transient.readingSummaryModal === st) closeModal(true)
        S.ui.libTab = 'notes'
        S.ui.noteView = 'list'
        S.ui.noteFilter = ''
        resetNoteSearch()
        { try { await openLibDetail('note', note.id) } catch { /* ignore */ } }
        refreshMaterialViews()
        toast(tr('ai.createdReadingSummaryNoteOriginal'), 'ok')
        return note
      } catch (e) {
        if (S.transient.readingSummaryModal === st) {
          st.busy = false
          st.error = (e && e.message) || String(e)
          paintReadingSummaryModal()
        }
        toast(tr('ai.failedCreateReadingSummaryNote') + ((e && e.message) || String(e)), 'err')
        return null
      }
    }
