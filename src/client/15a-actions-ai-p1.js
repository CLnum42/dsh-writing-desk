    /* ───────────────────────── P1 AI 辅助：④ 全文审读 / ① 笔记挂接建议（② 的 AI 规划 / 检查大纲已收进助手任务，入口不再放工具栏） ─────────────────────────
     * 原则与 P0 一致：服务端只产出候选 / 只读审查；任何写入必须由作者在预览里确认，写入前统一建版本快照，成功后 toast 可撤销。
     */

    /* ═══════════ ④ 全文 AI 审读（只读）：跨章审查 + 确定性结构 / 引用检查，不改任何正文 ═══════════ */


    function buildManuscriptTriggerButton(extraClass) {
      return buildDocActionBtn({
        tone: 'primary', icon: 'spark', label: tr('ai.aiReview'), labelClass: 'wd-ai-trigger-label',
        className: 'wd-ai-trigger wd-body-ai-trigger' + (extraClass ? ' ' + extraClass : ''),
        title: tr('ai.aiReviewReadOnlyPass'),
        dataset: { aiBtn: '1', aiAction: 'manuscript-audit' }, haspopup: 'dialog',
        onClick: e => toggleManuscriptAuditPopover(e.currentTarget),
      })
    }

    /** ④ AI 审读前确认卡：先展示本次范围、6 类检查与只读说明，用户确认「开始审读」后才进右侧助手 / 旧弹窗运行。 */
    function toggleManuscriptAuditPopover(anchor) {
      const owner = S.transient.aiPopEl ? S.transient.aiPopEl.dataset.aiPop : ''
      if (owner === 'manuscript-audit') { closeAiPopover(); return }
      if (!S.data.project) return
      // 右侧抽屉共用同一槽位：打开 AI 审读先收起文献详情 / 提交历史 / AI 写作
      try { if (typeof closeDetailDrawer === 'function') closeDetailDrawer() } catch { /* ignore */ }
      try { if (S.ui.aiw && S.ui.aiw.open && typeof aiwClose === 'function') aiwClose({ silent: true }) } catch { /* ignore */ }
      try { if (typeof renderAiWritingPanel === 'function') renderAiWritingPanel() } catch { /* ignore */ }
      try { if (S.ui.historyOpen && typeof toggleHistory === 'function') toggleHistory(false) } catch { /* ignore */ }
      const flat = flattenOutline(S.data.outline || [])
      if (!flat.length) { toast(tr('ai.noSectionsYetCreateSections'), 'warn'); return }
      const drafted = flat.filter(x => String(x.node.draft || '').trim())
      if (!drafted.length) { toast(tr('ai.noBodyReviewYetWrite'), 'warn'); return }
      const totalWords = flat.reduce((sum, x) => sum + chapterWords(x.node), 0)
      const refCount = (Array.isArray(S.data.refs) ? S.data.refs : []).filter(r => r && r.status !== 'missing').length
      const emptyN = flat.length - drafted.length
      const busy = !!assistantV2State.busy
      let startBtn = null
      const syncBtn = () => { if (startBtn) startBtn.disabled = busy || !S.ui.model }
      const modelSel = buildAiModelSelect('wd-ac-model', { acModel: '1' }, syncBtn)
      const chip = (key, text, cls, title) => h('span', { class: 'wd-dc-chip' + (cls ? ' ' + cls : ''), dataset: { acChip: key }, title }, text)
      const scopeChips = [
        chip('chapters', tr('ai.manuscriptSections', { v: (flat.length) }), '', tr('ai.reviewAllSectionsCurrentOutline')),
        chip('draft', tr('ai.draft', { v: (drafted.length) }), '', tr('ai.sectionsWithoutBodySkipModel')),
        chip('words', tr('ai.wordsChipText', { n: totalWords }), '', tr('ai.totalWordsManuscriptBody')),
        chip('refs', tr('ai.references', { refCount: (refCount) }), '', tr('ai.referencesAvailableProjectReferencePool')),
      ]
      if (emptyN > 0) scopeChips.push(chip('empty', tr('ai.blankChipText', { n: emptyN }), 'is-warn', tr('ai.emptySectionsAreListedAs')))
      const cats = [
        [tr('ai.structureLength'), tr('ai.emptySectionsLengthTargetDeviation')],
        [tr('ai.sectionTransitions'), tr('ai.crossSectionLogicTransitionsCallbacks')],
        [tr('ai.repetitionContradictions'), tr('ai.repetitionContradictionAcrossSections')],
        [tr('ai.terminologyNames'), tr('ai.terminologyNamesTranslatedNamesConsistency')],
        [tr('ai.planCompleteness'), tr('ai.whetherBodyFollowsThisSection')],
        [tr('ai.citationsReferences'), tr('ai.unknownOutScopeCitationsUnused')],
      ]
      const checks = h('div', { class: 'wd-ac-checks' }, cats.map(([label, desc]) => h('div', { class: 'wd-ac-check' },
        h('span', { class: 'wd-ac-dot', 'aria-hidden': 'true' }),
        h('div', { class: 'wd-ac-check-body' },
          h('div', { class: 'wd-ac-check-label' }, label),
          h('div', { class: 'wd-ac-check-desc' }, desc),
        ),
      )))
      startBtn = h('button', {
        class: 'wd-btn wd-btn-sm wd-btn-primary wd-ac-start', type: 'button', dataset: { acStart: '1' },
        disabled: busy || !S.ui.model,
        title: busy ? tr('ai.assistantIsHandlingAnotherTask') : tr('ai.startReadOnlyReviewBody'),
        onClick: () => { if (busy || !S.ui.model) return; closeAiPopover(); runManuscriptAudit() },
      }, ic('spark', 13), busy ? tr('ai.assistantIsBusy') : tr('ai.startReview'))
      const footText = busy ? tr('ai.assistantIsHandlingAnotherTask2')
        : !S.ui.model ? tr('ai.selectModelFirstThenStart')
          : tr('ai.readOnlyCheckBodyUnchanged4')
      const auditW = typeof rightSlotWidthPx === 'function' ? rightSlotWidthPx() : 0
      const pop = h('div', { class: 'wd-aipop wd-auditcard', role: 'dialog', 'aria-label': tr('ai.aiReview'), dataset: { aiPop: 'manuscript-audit' }, style: auditW ? { width: auditW + 'px' } : null },
        h('div', { class: 'wd-drawer-head wd-audit-drawer-head' },
          h('span', { class: 'wd-mat-title' }, tr('ai.aiReview')),
          h('span', { class: 'grow' }),
          h('button', { class: 'wd-iconbtn', type: 'button', title: tr('modal.close'), 'aria-label': tr('modal.close'), dataset: { aiPopClose: '1' }, onClick: () => closeAiPopover() }, ic('close', 13)),
        ),
        h('div', { class: 'wd-audit-drawer-body' },
          h('div', { class: 'wd-dc-head' },
            h('div', { class: 'wd-dc-titles' },
              h('div', { class: 'wd-aipop-title' }, tr('ai.reviewWholeManuscript')),
              h('div', { class: 'wd-dc-sub' }, tr('ai.readOnlyPassOverManuscript')),
            ),
            modelSel,
          ),
          h('div', { class: 'wd-ac-scope' },
            h('span', { class: 'wd-dc-chips' }, scopeChips),
            h('div', { class: 'wd-ac-scope-note' }, tr('ai.deterministicRulesCheckStructureCitations')),
          ),
          h('div', { class: 'wd-dc-field' },
            h('div', { class: 'wd-dc-labelrow' },
              h('span', { class: 'wd-dc-label' }, tr('ai.whatGetsChecked')),
              h('span', { class: 'wd-dc-opt' }, tr('ai.categoriesReadOnly')),
            ),
            checks,
          ),
          h('div', { class: 'wd-aipop-actions wd-dc-actions' }, startBtn),
          h('div', { class: 'wd-aipop-hint wd-dc-foot' }, footText),
        ),
      )
      const wrap = h('div', { class: 'wd-aipop-drawer', dataset: { aiPop: 'manuscript-audit' } }, pop)
      mountAiRightDrawer(wrap, anchor)
    }

    function runManuscriptAudit() {
      if (assistantV2TakeoverLegacyTask('manuscript')) return
      if (!S.data.project || !requireModel()) return
      const flat = flattenOutline(S.data.outline || [])
      if (!flat.length) { toast(tr('ai.noSectionsYetCreateSections'), 'warn'); return }
      if (!flat.some(x => String(x.node.draft || '').trim())) { toast(tr('ai.noBodyReviewYetWrite'), 'warn'); return }
      S.transient.manuscriptAuditModal = { loading: true, error: '', result: null, filter: 'all' }
      const body = h('div', { class: 'wd-audit wd-manuscript-audit' })
      const overlay = showModal({
        title: tr('ai.aiReviewWholeManuscriptRead'),
        width: 900,
        content: body,
        footer: [
          h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, tr('modal.gotIt')),
          h('button', {
            class: 'wd-btn wd-btn-primary', type: 'button', dataset: { msAction: 'recheck' },
            onClick: () => { if (S.transient.manuscriptAuditModal && S.transient.manuscriptAuditModal.loading) return; executeManuscriptAudit() },
          }, ic('refresh', 13), tr('review.checkAgain')),
        ],
        onClose: () => { S.transient.manuscriptAuditModal = null; S.transient.manuscriptAuditBodyEl = null },
      })
      S.transient.manuscriptAuditBodyEl = overlay.querySelector('.wd-modal-body')
      paintManuscriptAudit()
      executeManuscriptAudit()
    }

    function filterManuscriptIssues(r) {
      const out = []
      const chapterIds = new Set(flattenOutline(S.data.outline || []).map(x => x.node.id))
      for (const issue of (Array.isArray(r && r.issues) ? r.issues : [])) {
        if (!issue || typeof issue !== 'object') continue
        if (issue.chapterId && !chapterIds.has(issue.chapterId)) continue
        if (!issue.chapterId && issue.category !== 'citation') continue
        if (issue.relatedChapterId && !chapterIds.has(issue.relatedChapterId)) continue
        const next = { ...issue }
        if (next.chapterId && next.quote) {
          const hit = findChapter(S.data.outline || [], next.chapterId)
          const draft = String((hit && hit.node.draft) || '')
          const idx = draft.indexOf(String(next.quote))
          if (idx < 0) {
            if (!['planning', 'structure'].includes(next.category)) continue
            next.quote = ''; next.start = null; next.end = null
          } else {
            next.start = idx
            next.end = idx + String(next.quote).length
          }
        }
        if (next.relatedChapterId && next.relatedQuote) {
          const rel = findChapter(S.data.outline || [], next.relatedChapterId)
          const relDraft = String((rel && rel.node.draft) || '')
          if (relDraft.indexOf(String(next.relatedQuote)) < 0) next.relatedQuote = ''
        }
        out.push(next)
      }
      return out
    }

    async function executeManuscriptAudit() {
      if (!S.data.project || !requireModel()) return
      const modal = S.transient.manuscriptAuditModal || (S.transient.manuscriptAuditModal = { loading: true, error: '', result: null, filter: 'all' })
      modal.loading = true
      modal.error = ''
      paintManuscriptAudit()
      const run = modal
      try {
        const r = await api(`/projects/${S.data.project.id}/audit`, {
          method: 'POST', body: { provider: S.ui.model.provider, model: S.ui.model.model },
        })
        if (S.transient.manuscriptAuditModal !== run) return
        const issues = filterManuscriptIssues(r)
        run.result = { ...(r || {}), issues, modelLabel: aiModelLabel() }
        run.loading = false
        run.error = ''
      } catch (e) {
        if (S.transient.manuscriptAuditModal !== run) return
        run.loading = false
        run.error = (e && e.message) || String(e)
      }
      paintManuscriptAudit()
    }

    function manuscriptCategoryOrder() {
      return ['cohesion', 'duplication', 'terminology', 'planning', 'citation', 'structure']
    }

    function manuscriptCategoryLabel(cat) {
      const map = {
        cohesion: tr('ai.sectionTransitions'), duplication: tr('ai.repetitionContradictions'), terminology: tr('ai.terminologyNameConsistency'),
        planning: tr('ai.planCompleteness'), citation: tr('ai.citationsReferences'), structure: tr('ai.structureLength'),
      }
      return map[cat] || cat || tr('review.issue')
    }

    function paintManuscriptAudit() {
      const st = S.transient.manuscriptAuditModal
      if (!st || !S.transient.manuscriptAuditBodyEl) return
      if (st.loading && !st.result) {
        S.transient.manuscriptAuditBodyEl.replaceChildren(
          h('div', { class: 'wd-audit-loading' }, ic('spark', 14), tr('ai.aiIsScanningManuscriptSection')),
          h('div', { class: 'wd-form-hint' }, tr('ai.readOnlyCheckBodyUnchanged2')),
        )
        return
      }
      if (st.error) {
        S.transient.manuscriptAuditBodyEl.replaceChildren(
          h('div', { class: 'wd-audit-err' }, (tr('ai.reviewFailed') + (st.error))),
          h('div', { class: 'wd-form-hint' }, tr('ai.bodyWasNotChangedClick')),
        )
        return
      }
      const r = st.result || {}
      const issues = Array.isArray(r.issues) ? r.issues : []
      const counts = {}
      for (const k of manuscriptCategoryOrder()) counts[k] = 0
      for (const it of issues) counts[it.category] = (counts[it.category] || 0) + 1
      const cov = r.coverage || {}
      const warnings = Array.isArray(r.warnings) ? r.warnings : []
      const cacheInfo = (cov.cachedChapters || cov.freshChapters) ? tr('ai.cacheInfoParen', { fresh: cov.freshChapters || 0, cached: cov.cachedChapters || 0, deferred: cov.deferredChapters ? tr('ai.cacheDeferredParen', { n: cov.deferredChapters }) : '' }) : ''
      const meta = h('div', { class: 'wd-audit-meta' },
        tr('ai.msAuditMetaLine', { scannedChapters: cov.scannedChapters || 0, totalChapters: cov.totalChapters || 0, cacheInfo, totalWords: cov.totalWords || 0, scannedWords: cov.scannedWords || 0, model: r.modelLabel || r.model || aiModelLabel() }) + (st.loading ? tr('ai.scanning') : ''),
      )
      const hint = h('div', { class: 'wd-form-hint' },
        tr('ai.readOnlyCheckBodyUnchanged3'),
      )
      const deferredN = Number(cov.deferredChapters != null ? cov.deferredChapters : cov.skippedChapters) || 0
      const skipNote = deferredN ? h('div', { class: 'wd-form-hint wd-ms-warn wd-ms-deferred', dataset: { msDeferred: String(deferredN) } },
        tr('ai.deferredBudgetNote', { n: deferredN }),
        h('button', {
          class: 'wd-btn wd-btn-sm wd-ms-continue', type: 'button', dataset: { msAction: 'continue' },
          disabled: !!st.loading,
          onClick: () => { if (!S.transient.manuscriptAuditModal || S.transient.manuscriptAuditModal.loading) return; executeManuscriptAudit() },
        }, ic('spark', 12), tr('ai.continueRemainingSections', { n: deferredN })),
      ) : null
      const warnBlock = warnings.length ? h('div', { class: 'wd-ms-warn' }, warnings.map(w => h('div', null, '· ' + w))) : null
      const filter = st.filter || 'all'
      const chip = (key, label, n) => h('button', {
        class: 'wd-ms-filter' + (filter === key ? ' on' : ''), type: 'button',
        dataset: { msFilter: key },
        onClick: () => { if (!S.transient.manuscriptAuditModal) return; S.transient.manuscriptAuditModal.filter = key; paintManuscriptAudit() },
      }, label, h('span', { class: 'wd-ms-filter-n' }, String(n)))
      const chips = h('div', { class: 'wd-ms-filters', role: 'group', 'aria-label': tr('ai.filterReviewIssuesCategory') },
        chip('all', tr('review.filterAll'), issues.length),
        ...manuscriptCategoryOrder().map(k => chip(k, manuscriptCategoryLabel(k), counts[k] || 0)),
      )
      const shown = filter === 'all' ? issues : issues.filter(i => i.category === filter)
      const head = [meta, hint, skipNote, warnBlock, issues.length ? chips : null].filter(Boolean)
      if (!issues.length) {
        S.transient.manuscriptAuditBodyEl.replaceChildren(...head, h('div', { class: 'wd-empty' }, tr('ai.noReviewIssuesHandleAI')))
        return
      }
      if (!shown.length) {
        S.transient.manuscriptAuditBodyEl.replaceChildren(...head, h('div', { class: 'wd-empty' }, tr('ai.categoryEmptyFilterHint', { cat: manuscriptCategoryLabel(filter) })))
        return
      }
      const rows = shown.map((issue, i) => {
        const hit = issue.chapterId ? findChapter(S.data.outline || [], issue.chapterId) : null
        const title = hit ? (hit.node.title || tr('lib.material.untitledSection')) : (issue.chapterTitle || '')
        const rel = issue.relatedChapterId ? findChapter(S.data.outline || [], issue.relatedChapterId) : null
        const relTitle = rel ? (rel.node.title || tr('lib.material.untitledSection')) : (issue.relatedChapterTitle || '')
        let where = tr('ai.manuscriptReferencePool')
        if (title && relTitle) where = `${title} ↔ ${relTitle}`
        else if (title) where = title
        const canRevise = !!(issue.chapterId && issue.quote)
        return h('div', { class: 'wd-audit-item', dataset: { msCategory: issue.category || '', msChapter: issue.chapterId || '' } },
          h('div', { class: 'wd-audit-item-head' },
            h('span', { class: 'wd-badge wd-badge-accent' }, manuscriptCategoryLabel(issue.category)),
            h('span', { class: 'wd-audit-idx' }, String(i + 1)),
            h('span', { class: 'wd-outline-audit-where' }, tr('ai.locationLine', { where })),
          ),
          issue.quote ? h('div', { class: 'wd-audit-quote' }, tr('ai.quoteText', { quote: issue.quote })) : null,
          issue.relatedQuote ? h('div', { class: 'wd-audit-quote wd-ms-relquote' }, tr('ai.relatedQuoteLine', { quote: issue.relatedQuote })) : null,
          issue.refKey ? h('div', { class: 'wd-outline-audit-note' }, tr('ai.refKeyLine', { key: issue.refKey })) : null,
          issue.problem ? h('div', { class: 'wd-audit-problem' }, issue.problem) : null,
          issue.suggestion ? h('div', { class: 'wd-audit-suggestion' }, (tr('ai.suggestion') + (issue.suggestion))) : null,
          (issue.chapterId || canRevise) ? h('div', { class: 'wd-audit-actions' },
            issue.chapterId ? h('button', {
              class: 'wd-btn wd-btn-sm', type: 'button', dataset: { msLocate: issue.chapterId },
              onClick: () => locateManuscriptIssue(issue),
            }, tr('review.locate')) : null,
            canRevise ? h('button', {
              class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', dataset: { msRevise: issue.chapterId },
              onClick: () => applyManuscriptIssueAsRevision(issue),
            }, ic('spark', 12), tr('ai.generateSuggestedEdits')) : null,
          ) : null,
        )
      })
      S.transient.manuscriptAuditBodyEl.replaceChildren(...head, h('div', { class: 'wd-audit-list' }, rows))
    }

    function locateManuscriptIssue(issue) {
      closeAllModals(true)
      const hit = findChapter(S.data.outline || [], issue.chapterId)
      if (!hit) { toast(tr('ai.sectionNoLongerExists'), 'err'); return }
      if (S.ui.mode !== 'body') setMode('body')
      const run = () => {
        try {
          bodyJumpTo(issue.chapterId)
        } catch { /* ignore */ }
        if (!issue.quote) return
        setTimeout(() => { selectQuoteInChapterEditor(issue.chapterId, issue.quote, issue.start, issue.end) }, 220)
      }
      setTimeout(run, 80)
    }

    /** 把一条审读问题转成修订请求：只把该原句选段送入预览，作者确认后才会写入。 */
    function applyManuscriptIssueAsRevision(issue) {
      const hit = findChapter(S.data.outline || [], issue.chapterId)
      if (!hit) { toast(tr('ai.sectionNoLongerExists'), 'err'); return }
      const quote = String(issue.quote || '')
      if (!quote) { toast(tr('ai.thisIssueHasNoLocatable'), 'warn'); return }
      const draft = String(hit.node.draft || '')
      const start = draft.indexOf(quote)
      if (start < 0) { toast(tr('ai.originalSentenceChangedBodyCannot2'), 'warn'); return }
      closeAllModals(true)
      if (S.ui.mode !== 'body') setMode('body')
      const instruction = buildManuscriptAuditRevisionInstruction(issue)
      setTimeout(() => {
        try {
          bodyJumpTo(issue.chapterId)
        } catch { /* ignore */ }
        setTimeout(() => {
          const sel = { chapterId: issue.chapterId, start, end: start + quote.length, text: quote, draft }
          S.transient.sel = sel
          reviseSelection('revise', { sel, instruction })
        }, 180)
      }, 60)
    }

    /* ═══════════ ① 笔记详情「✦ 建议挂到…」：AI 只给候选章节，确认后只改关联，不改正文 ═══════════ */


    function noteTitleOf(noteId) {
      const n = (S.data.notes || []).find(x => x.id === noteId)
      return (n && n.title) || tr('outline.untitledNote')
    }

    function runNoteLinkSuggest(noteId) {
      if (!S.data.project || !requireModel()) return
      const note = (S.data.notes || []).find(n => n.id === noteId)
      if (!note) { toast(tr('ai.thisNoteDoesNotExist'), 'err'); return }
      if (!String(note.content || '').trim()) { toast(tr('ai.thisNoteHasNoContent'), 'warn'); return }
      if (!flattenOutline(S.data.outline || []).length) { toast(tr('ai.projectHasNoOutlineYet'), 'warn'); return }
      closeAiPopover()
      const st = { noteId, loading: true, error: '', result: null, selected: new Set(), busy: false }
      S.transient.noteLinkModal = st
      const body = h('div', { class: 'wd-audit wd-link-sug' })
      const confirmBtn = h('button', {
        class: 'wd-btn wd-btn-primary', type: 'button', dataset: { linkConfirm: '1' }, disabled: true,
        onClick: () => applyNoteLinkSuggestions(),
      }, tr('ai.confirmLink'))
      S.transient.noteLinkConfirmBtn = confirmBtn
      const overlay = showModal({
        title: tr('ai.suggestLinkingNoteTitle', { title: note.title || tr('outline.untitledNote') }),
        width: 720,
        content: body,
        footer: [
          h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, tr('modal.gotIt')),
          h('button', {
            class: 'wd-btn', type: 'button',
            onClick: () => { if (S.transient.noteLinkModal && S.transient.noteLinkModal.loading) return; executeNoteLinkSuggest(st.noteId) },
          }, ic('refresh', 13), tr('ai.suggestAgain')),
          confirmBtn,
        ],
        onClose: () => { S.transient.noteLinkModal = null; S.transient.noteLinkBodyEl = null; S.transient.noteLinkConfirmBtn = null; st.selected = new Set() },
      })
      S.transient.noteLinkBodyEl = overlay.querySelector('.wd-modal-body')
      paintNoteLinkModal()
      executeNoteLinkSuggest(noteId)
    }

    async function executeNoteLinkSuggest(noteId) {
      if (!S.data.project || !requireModel()) return
      const st = S.transient.noteLinkModal && S.transient.noteLinkModal.noteId === noteId ? S.transient.noteLinkModal : (S.transient.noteLinkModal = { noteId, loading: true, error: '', result: null, selected: new Set(), busy: false })
      st.loading = true
      st.error = ''
      st.result = null
      st.selected = new Set()
      paintNoteLinkModal()
      try {
        const r = await api(`/projects/${S.data.project.id}/notes/${noteId}/link-suggestions`, {
          method: 'POST', body: { provider: S.ui.model.provider, model: S.ui.model.model },
        })
        if (S.transient.noteLinkModal !== st) return
        // 客户端再次校验：章节仍在、未被删除、且尚未挂过
        const suggestions = (Array.isArray(r.suggestions) ? r.suggestions : []).filter(s => {
          if (!s || !s.chapterId) return false
          const hit = findChapter(S.data.outline || [], s.chapterId)
          if (!hit) return false
          const linked = Array.isArray(hit.node.noteIds) ? hit.node.noteIds : []
          return !linked.includes(noteId)
        })
        st.result = { ...(r || {}), suggestions, modelLabel: aiModelLabel() }
        st.selected = new Set(suggestions.map(s => s.chapterId))
        st.loading = false
        st.error = ''
      } catch (e) {
        if (S.transient.noteLinkModal !== st) return
        st.loading = false
        st.error = (e && e.message) || String(e)
      }
      paintNoteLinkModal()
    }

    function updateNoteLinkConfirmState() {
      if (!S.transient.noteLinkConfirmBtn || !S.transient.noteLinkModal) return
      const n = S.transient.noteLinkModal.selected ? S.transient.noteLinkModal.selected.size : 0
      const busy = !!(S.transient.noteLinkModal.busy || S.transient.noteLinkModal.loading || S.transient.noteLinkModal.error)
      S.transient.noteLinkConfirmBtn.disabled = busy || n === 0
      S.transient.noteLinkConfirmBtn.textContent = (S.transient.noteLinkModal.busy ? (tr('ai.linking')) : ((n ? tr('ai.confirmLinkToN', { n }) : tr('ai.confirmLink'))))
    }

    function paintNoteLinkModal() {
      const st = S.transient.noteLinkModal
      if (!st || !S.transient.noteLinkBodyEl) return
      if (st.loading) {
        S.transient.noteLinkBodyEl.replaceChildren(
          h('div', { class: 'wd-audit-loading' }, ic('spark', 14), tr('ai.noteLinkReadingLoading', { title: noteTitleOf(st.noteId) })),
          h('div', { class: 'wd-form-hint' }, tr('ai.readOnlySuggestionsNoSection')),
        )
        updateNoteLinkConfirmState()
        return
      }
      if (st.error) {
        S.transient.noteLinkBodyEl.replaceChildren(
          h('div', { class: 'wd-audit-err' }, (tr('ai.failedGenerateSuggestions') + (st.error))),
          h('div', { class: 'wd-form-hint' }, tr('ai.notesSectionLinksAreUnchanged')),
        )
        updateNoteLinkConfirmState()
        return
      }
      const r = st.result || {}
      const suggestions = Array.isArray(r.suggestions) ? r.suggestions : []
      const linked = (Array.isArray(r.currentChapterIds) ? r.currentChapterIds : []).map(id => {
        const hit = findChapter(S.data.outline || [], id)
        return hit ? (hit.node.title || tr('lib.material.untitledSection')) : id
      })
      const meta = h('div', { class: 'wd-audit-meta' },
        tr('ai.noteLinkMetaLine', { title: r.noteTitle || noteTitleOf(st.noteId), chapters: (r.context && r.context.chapters) || flattenOutline(S.data.outline || []).length, model: r.modelLabel || r.model || aiModelLabel() }),
      )
      const current = h('div', { class: 'wd-form-hint' }, (linked.length ? tr('ai.currentlyLinkedToLine', { titles: linked.join(tr('lib.ref.listSep')) }) : tr('ai.notLinkedAnySectionYet')))
      const hint = h('div', { class: 'wd-form-hint' }, tr('ai.aiOnlySuggestsCandidateSections'))
      if (!suggestions.length) {
        S.transient.noteLinkBodyEl.replaceChildren(meta, current, hint,
          h('div', { class: 'wd-empty' }, linked.length ? tr('ai.noOtherClearlySuitableNew') : tr('ai.noClearlySuitableSectionsAdd')))
        updateNoteLinkConfirmState()
        return
      }
      const rows = suggestions.map(s => {
        const hit = findChapter(S.data.outline || [], s.chapterId)
        const title = hit ? (hit.node.title || tr('lib.material.untitledSection')) : (s.chapterTitle || tr('lib.material.untitledSection'))
        const cb = h('input', {
          type: 'checkbox', checked: st.selected.has(s.chapterId), 'data-link-chapter': s.chapterId,
          'aria-label': tr('ai.linkToChapterAria', { title }),
          onChange: e => {
            if (!S.transient.noteLinkModal) return
            if (e.target.checked) S.transient.noteLinkModal.selected.add(s.chapterId)
            else S.transient.noteLinkModal.selected.delete(s.chapterId)
            updateNoteLinkConfirmState()
          },
        })
        return h('label', { class: 'wd-link-sug-item', dataset: { linkChapter: s.chapterId } },
          cb,
          h('div', { class: 'wd-link-sug-body' },
            h('div', { class: 'wd-link-sug-title' }, title, hit ? h('span', { class: 'wd-link-sug-path' }, ` · ${s.label || s.path || ''}`) : null),
            h('div', { class: 'wd-link-sug-reason' }, s.reason || tr('ai.aiConsidersThisNoteRelevant')),
          ),
        )
      })
      S.transient.noteLinkBodyEl.replaceChildren(meta, current, hint, h('div', { class: 'wd-link-sug-list' }, rows))
      updateNoteLinkConfirmState()
    }

    /** 把这条笔记追加挂到所选章节（只改关联：通过规划稿 note_ref 同步，不改正文），写前建 before-links 快照。 */
    async function applyNoteLinkSuggestions() {
      const st = S.transient.noteLinkModal
      if (!st || st.busy || st.loading || st.error) return
      const r = st.result || {}
      const all = Array.isArray(r.suggestions) ? r.suggestions : []
      const chosen = all.filter(s => s && st.selected.has(s.chapterId))
      if (!chosen.length) { toast(tr('ai.selectSectionsLinkFirst'), 'warn'); return }
      if (!S.data.project) return
      st.busy = true
      st.error = ''
      paintNoteLinkModal()
      try {
        const snapshotId = await createBeforeLinksSnapshot()
        const added = []
        for (const s of chosen) {
          const hit = findChapter(S.data.outline || [], s.chapterId)
          if (!hit) continue
          const cur = Array.isArray(hit.node.noteIds) ? hit.node.noteIds : []
          if (cur.includes(st.noteId)) continue
          let ok = false
          try {
            ok = !!boardPlanAppendNoteRef(s.chapterId, st.noteId, 'board')
          } catch { ok = false }
          if (!ok) appendNoteRefToPlan(hit.node, st.noteId)
          added.push(s.chapterId)
        }
        if (!added.length) {
          toast(tr('ai.thisNoteIsAlreadyLinked'))
          if (S.transient.noteLinkModal === st) closeModal(true)
          return
        }
        await saveOutlineNow()
        boardPlanPaintChrome()
        if (S.ui.mode === 'library' && S.ui.noteView === 'board') {
          boardRefresh()
        } else {
          refreshChapterView()
        }
        if (S.transient.noteLinkModal === st) closeModal(true)
        const opts = snapshotId
          ? { duration: 9000, action: { label: tr('common.undo'), onClick: () => { undoAiApply(snapshotId, null) } } }
          : {}
        toast(tr('ai.linkedNotesToast', { title: noteTitleOf(st.noteId), n: added.length }), 'ok', opts)
      } catch (e) {
        if (S.transient.noteLinkModal === st) {
          st.busy = false
          st.error = (e && e.message) || String(e)
          paintNoteLinkModal()
        }
        toast(tr('ai.linkFailed') + ((e && e.message) || String(e)), 'err')
      }
    }
