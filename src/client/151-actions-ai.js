    function runSectionAudit(chapterId) {
      if (assistantV2TakeoverLegacyTask('section', chapterId)) return
      if (!S.data.project || !requireModel()) return
      const hit = findChapter(S.data.outline || [], chapterId)
      if (!hit) return
      if (!String(hit.node.draft || '').trim()) { toast(tr('ai.thisSectionHasNoBody2'), 'warn'); return }
      closeAiPopover()
      S.transient.aiAudit = { chapterId, loading: true, error: null, result: null }
      openSectionAuditModal(chapterId)
      executeSectionAudit(chapterId)
    }

    function openSectionAuditModal(chapterId) {
      const hit = findChapter(S.data.outline || [], chapterId)
      const title = (hit && hit.node.title) || tr('lib.material.untitledSection')
      const overlay = showModal({
        title: tr('ai.sectionAICheck', { name: title }),
        width: 720,
        content: h('div', { class: 'wd-audit' }),
        footer: [
          h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, tr('modal.gotIt')),
          h('button', {
            class: 'wd-btn wd-btn-primary', type: 'button',
            onClick: () => { const st = S.transient.aiAudit; if (st && st.loading) return; executeSectionAudit(chapterId) },
          }, ic('refresh', 13), tr('review.checkAgain')),
        ],
        onClose: () => { S.transient.auditBodyEl = null; S.transient.aiAudit = null },
      })
      S.transient.auditBodyEl = overlay.querySelector('.wd-modal-body')
      paintSectionAudit()
    }

    async function executeSectionAudit(chapterId) {
      if (!S.data.project || !requireModel()) return
      S.transient.aiAudit = { chapterId, loading: true, error: null, result: null }
      paintSectionAudit()
      try {
        const r = await api(`/projects/${S.data.project.id}/chapters/${chapterId}/audit`, {
          method: 'POST', body: { provider: S.ui.model.provider, model: S.ui.model.model },
        })
        if (!S.transient.aiAudit || S.transient.aiAudit.chapterId !== chapterId) return
        S.transient.aiAudit = { chapterId, loading: false, error: null, result: { ...(r || {}), modelLabel: aiModelLabel() } }
      } catch (e) {
        if (!S.transient.aiAudit || S.transient.aiAudit.chapterId !== chapterId) return
        S.transient.aiAudit = { chapterId, loading: false, error: (e && e.message) || String(e), result: null }
      }
      paintSectionAudit()
    }

    function paintSectionAudit() {
      if (!S.transient.auditBodyEl) return
      const st = S.transient.aiAudit
      if (!st) { S.transient.auditBodyEl.replaceChildren(h('div', { class: 'wd-empty' }, tr('ai.noCheckResultsYet'))); return }
      const hit = findChapter(S.data.outline || [], st.chapterId)
      const title = (hit && hit.node.title) || tr('lib.material.untitledSection')
      if (st.loading) {
        S.transient.auditBodyEl.replaceChildren(h('div', { class: 'wd-audit-loading' }, ic('spark', 14), tr('ai.sectionAuditReadingLoading', { title })))
        return
      }
      if (st.error) {
        S.transient.auditBodyEl.replaceChildren(
          h('div', { class: 'wd-audit-err' }, (tr('lib.library.checkFailed') + (st.error))),
          h('div', { class: 'wd-form-hint' }, tr('ai.noBodyTextWillBe')),
        )
        return
      }
      const r = st.result || {}
      const issues = Array.isArray(r.issues) ? r.issues : []
      const meta = h('div', { class: 'wd-audit-meta' },
        tr('ai.sectionAuditScopeMeta', { words: r.wordCount || 0, target: r.targetWords ? tr('ai.targetWordsParen', { n: r.targetWords }) : '', notes: (r.context && r.context.notesCount) || 0, model: r.modelLabel || r.model || aiModelLabel() }),
      )
      const hint = h('div', { class: 'wd-form-hint' }, tr('ai.readOnlyCheckBodyUnchanged'))
      if (!issues.length) {
        S.transient.auditBodyEl.replaceChildren(meta, hint, h('div', { class: 'wd-empty' }, tr('ai.noIssuesHandleAIChecks')))
        return
      }
      const rows = issues.map((issue, i) => h('div', { class: 'wd-audit-item' },
        h('div', { class: 'wd-audit-item-head' },
          h('span', { class: 'wd-badge wd-badge-accent' }, auditCategoryLabel(issue.category)),
          h('span', { class: 'wd-audit-idx' }, String(i + 1)),
        ),
        h('div', { class: 'wd-audit-quote' }, tr('ai.quoteText', { quote: issue.quote || '' })),
        issue.problem ? h('div', { class: 'wd-audit-problem' }, issue.problem) : null,
        issue.suggestion ? h('div', { class: 'wd-audit-suggestion' }, (tr('ai.suggestion') + (issue.suggestion))) : null,
        h('div', { class: 'wd-audit-actions' },
          h('button', { class: 'wd-btn wd-btn-sm', type: 'button', onClick: () => locateAuditIssue(st.chapterId, issue) }, tr('review.locate')),
          h('button', { class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', onClick: () => applyAuditIssueAsRevision(st.chapterId, issue) }, ic('spark', 12), tr('ai.generateSuggestedEdits')),
        ),
      ))
      S.transient.auditBodyEl.replaceChildren(meta, hint, h('div', { class: 'wd-audit-list' }, rows))
    }

    function auditCategoryLabel(cat) {
      const map = {
        evidence: tr('ai.catEvidence'), structure: tr('ai.catStructure'), language: tr('ai.catLanguage'),
        citation: tr('ai.catCitation'), length: tr('ai.catLength'),
      }
      return map[cat] || tr('review.issue')
    }

    /** 在章节正文里选中并滚动到 issue.quote 所在位置（富文本与旧 textarea 都支持）。 */
    function locateAuditIssue(chapterId, issue) {
      const hit = findChapter(S.data.outline || [], chapterId)
      if (!hit) { toast(tr('ai.sectionNoLongerExists'), 'err'); return }
      closeAllModals()
      if (S.ui.mode !== 'write') setMode('write')
      if (S.ui.selectedChapterId !== chapterId) {
        S.ui.selectedChapterId = chapterId
        S.transient.sel = null
        refreshChapterView()
      }
      const quote = String(issue.quote || '')
      const start = Number(issue.start) || 0
      const end = Number(issue.end) || (start + quote.length)
      setTimeout(() => {
        selectQuoteInChapterEditor(chapterId, quote, start, end)
      }, 100)
    }

    /** 把一条审稿问题转成修订请求：只把该 quote 选段送入预览，确认后才写入。 */
    function applyAuditIssueAsRevision(chapterId, issue) {
      const hit = findChapter(S.data.outline || [], chapterId)
      if (!hit) { toast(tr('ai.sectionNoLongerExists'), 'err'); return }
      const draft = String(hit.node.draft || '')
      const quote = String(issue.quote || '')
      const start = draft.indexOf(quote)
      if (start < 0) { toast(tr('ai.originalSentenceChangedBodyCannot'), 'warn'); return }
      closeAllModals()
      if (S.ui.mode !== 'write') setMode('write')
      if (S.ui.selectedChapterId !== chapterId) {
        S.ui.selectedChapterId = chapterId
        refreshChapterView()
      }
      const sel = { chapterId, start, end: start + quote.length, text: quote, draft }
      S.transient.sel = sel
      const instruction = buildSectionAuditRevisionInstruction(issue)
      setTimeout(() => { reviseSelection('revise', { sel, instruction }) }, 100)
    }
