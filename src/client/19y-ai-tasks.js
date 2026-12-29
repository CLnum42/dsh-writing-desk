    /* ───────────────────────── render: AI 任务记录（项目级 ai-tasks.json，第七轮） ───────────────────────── */


    function aiTaskStatusText(status) {
      return status === 'error' ? tr('aichat.failed') : status === 'aborted' ? tr('aichat.stopped2') : tr('aichat.succeeded')
    }

    const AI_TASK_ROUTE_LABEL_KEYS = {
      generateChapter: 'aichat.taskRouteGenerateChapter', revise: 'aichat.taskRouteRevise',
      assistantChat: 'aichat.taskRouteAssistantChat', chapterAudit: 'aichat.taskRouteChapterAudit',
      chapterPlan: 'aichat.taskRouteChapterPlan', outlineAudit: 'aichat.taskRouteOutlineAudit',
      auditManuscript: 'aichat.taskRouteAuditManuscript', summarizeNoteAi: 'aichat.taskRouteSummarizeNote',
      suggestNoteLinks: 'aichat.taskRouteSuggestNoteLinks', noteKeypoints: 'aichat.taskRouteNoteKeypoints',
      suggestNotesClassify: 'aichat.taskRouteSuggestClassify', readingSummary: 'aichat.taskRouteReadingSummary',
      chapterInsights: 'aichat.taskRouteChapterInsights', extractStyleProfile: 'aichat.taskRouteStyleProfile',
      reviewerResponseLetter: 'aichat.taskRouteReviewerLetter', generateProjectMeta: 'aichat.taskRouteProjectMeta',
      assistantDigest: 'aichat.taskRouteAssistantDigest', assistantDraft: 'aichat.taskRouteAssistantDraft',
      writingAiPreview: 'aichat.taskRouteWritingAiPreview',
    }
    function aiTaskRouteLabel(route, fallbackLabel) {
      return (route && AI_TASK_ROUTE_LABEL_KEYS[route]) ? tr(AI_TASK_ROUTE_LABEL_KEYS[route]) : String(fallbackLabel || route || '')
    }

    function aiTaskDurationText(ms) {
      const n = Number(ms) || 0
      if (n < 1000) return `${n} ms`
      if (n < 60000) return `${(n / 1000).toFixed(n < 10000 ? 1 : 0)} s`
      return tr('aichat.durationMinSec', { m: Math.floor(n / 60000), s: Math.round((n % 60000) / 1000) })
    }

    function aiTaskScopeText(t) {
      const s = t.scope || {}
      const bits = []
      if (s.chapterTitle) bits.push(tr('aichat.scopeChapterTitle', { v: s.chapterTitle }))
      else if (s.chapterId) bits.push(tr('aichat.scopeChapterId', { v: s.chapterId }))
      if (s.noteTitle) bits.push(tr('aichat.scopeNoteTitle', { v: s.noteTitle }))
      else if (s.noteId) bits.push(tr('aichat.scopeNoteId', { v: s.noteId }))
      if (s.mode) bits.push(tr('aichat.scopeModeLabel', { v: s.mode }))
      return bits.join(' · ')
    }

    function aiTasksFiltered(st) {
      const tasks = Array.isArray(st.tasks) ? st.tasks : []
      return tasks.filter(t => {
        if (st.status && st.status !== 'all' && t.status !== st.status) return false
        if (st.route && st.route !== 'all' && t.route !== st.route) return false
        return true
      })
    }

    function aiTasksModalAlive(st) {
      return !!(st && S.transient.aiTasksModalState === st && S.data.project && S.data.project.id === st.pid)
    }

    function aiTasksNormalizeFilter(st) {
      if (st && st.route && st.route !== 'all' && !(st.tasks || []).some(t => t.route === st.route)) st.route = 'all'
    }

    async function loadAiTasks() {
      const st = S.transient.aiTasksModalState
      if (!st || !aiTasksModalAlive(st)) return
      st.loading = true
      st.error = ''
      paintAiTasksModal()
      try {
        const r = await fetchAiTasksRequest(st.pid)
        if (!aiTasksModalAlive(st)) return
        st.tasks = Array.isArray(r.tasks) ? r.tasks : []
        st.labels = r.labels && typeof r.labels === 'object' ? r.labels : {}
        aiTasksNormalizeFilter(st)
        st.loading = false
        st.loaded = true
        paintAiTasksModal()
      } catch (e) {
        if (!aiTasksModalAlive(st)) return
        st.loading = false
        st.error = (e && e.message) || String(e)
        paintAiTasksModal()
      }
    }

    async function openAiTasksModal() {
      if (!S.data.project) return
      const st = { pid: S.data.project.id, loading: true, loaded: false, error: '', tasks: [], labels: {}, status: 'all', route: 'all', expanded: '' }
      S.transient.aiTasksModalState = st
      const body = h('div', { class: 'wd-aitasks' })
      const overlay = showModal({
        title: tr('settings.label31'),
        width: 880,
        content: body,
        footer: [
          h('button', { class: 'wd-btn wd-btn-sm wd-btn-danger', type: 'button', dataset: { aiTasksClear: '1' }, onClick: async () => {
            if (!st.tasks.length) return
            const ok = await confirmDialog({
              title: tr('aichat.clearAITaskLog'),
              message: tr('aichat.clearTasksConfirmMessage', { n: st.tasks.length }),
              confirmText: tr('aichat.clearLog'),
              danger: true,
            })
            if (!ok || !aiTasksModalAlive(st)) return
            try {
              await clearAiTasksRequest(st.pid)
              if (!aiTasksModalAlive(st)) return
              st.tasks = []
              st.expanded = ''
              st.route = 'all'
              paintAiTasksModal()
              toast(tr('aichat.aiTaskLogCleared'))
            } catch (e) { if (aiTasksModalAlive(st)) toast((e && e.message) || tr('aichat.emptyFailed'), 'err') }
          } }, tr('aichat.clearLog')),
          h('span', { class: 'grow' }),
          h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, tr('modal.gotIt')),
        ],
        onClose: () => { if (S.transient.aiTasksModalState === st) S.transient.aiTasksModalState = null; S.transient.aiTasksBodyEl = null },
      })
      S.transient.aiTasksBodyEl = overlay.querySelector('.wd-modal-body')
      paintAiTasksModal()
      await loadAiTasks()
    }

    function paintAiTasksModal() {
      const st = S.transient.aiTasksModalState
      if (!st || !S.transient.aiTasksBodyEl) return
      if (st.loading && !st.loaded) {
        S.transient.aiTasksBodyEl.replaceChildren(h('div', { class: 'wd-aitasks-empty' }, tr('aichat.readingAITaskLog')))
        return
      }
      if (st.error && !st.loaded) {
        S.transient.aiTasksBodyEl.replaceChildren(
          h('div', { class: 'wd-aitasks-error' }, st.error),
          h('button', { class: 'wd-btn wd-btn-sm', type: 'button', onClick: () => loadAiTasks() }, tr('ai.retry')),
        )
        return
      }
      const all = Array.isArray(st.tasks) ? st.tasks : []
      const list = aiTasksFiltered(st)
      const okCount = all.filter(t => t.status === 'ok').length
      const badCount = all.filter(t => t.status !== 'ok').length
      const routeKeys = [...new Set(all.map(t => t.route).filter(Boolean))]
      const chip = (key, label, n) => h('button', {
        class: 'wd-seg-btn' + (st.status === key ? ' on' : ''),
        type: 'button',
        'aria-pressed': String(st.status === key),
        onClick: () => { st.status = key; paintAiTasksModal() },
      }, `${tr(label)} ${n}`)
      const routeSel = h('select', { class: 'wd-input wd-input-sm wd-aitasks-kind', 'aria-label': tr('aichat.filterTaskType'), onChange: e => { st.route = e.currentTarget.value; paintAiTasksModal() } },
        h('option', { value: 'all' }, tr('aichat.allTypes', { n: all.length })),
        ...routeKeys.map(k => h('option', { value: k, selected: st.route === k ? 'selected' : null }, tr('aichat.routeTypeOption', { label: aiTaskRouteLabel(k, st.labels && st.labels[k]), n: all.filter(t => t.route === k).length }))),
      )
      const cards = list.map(t => {
        const open = st.expanded === t.id
        const redacted = t.contentRedacted === true
        return h('div', { class: 'wd-aitask' + (open ? ' is-open' : '') + (t.status === 'ok' ? '' : ' is-bad'), dataset: { aiTaskId: t.id } },
          h('div', { class: 'wd-aitask-head' },
            h('div', { class: 'wd-aitask-main' },
              h('div', { class: 'wd-aitask-title' },
                h('span', { class: 'wd-aitask-label' }, aiTaskRouteLabel(t.route, t.label)),
                h('span', { class: 'wd-aitask-status' + (t.status === 'ok' ? ' is-ok' : ' is-bad') }, aiTaskStatusText(t.status)),
              ),
              h('div', { class: 'wd-aitask-meta' },
                ([fmtTime(t.at), t.model ? `${t.provider ? t.provider + ' / ' : ''}${t.model}` : '', aiTaskDurationText(t.durationMs),
                  redacted ? tr('aichat.promptReplyNotSaved') : tr('aichat.promptCharsLabel', { n: t.promptChars || 0 }), redacted ? '' : tr('aichat.responseCharsLabel', { n: t.responseChars || 0 })].filter(Boolean).join(' · '))),
              aiTaskScopeText(t) ? h('div', { class: 'wd-aitask-scope' }, aiTaskScopeText(t)) : null,
            ),
            h('div', { class: 'wd-aitask-acts' },
              h('button', { class: 'wd-btn wd-btn-sm', type: 'button', 'aria-expanded': String(open), onClick: () => { st.expanded = open ? '' : t.id; paintAiTasksModal() } }, open ? tr('home.wcCollapse') : (redacted ? tr('aichat.viewMetadata') : tr('aichat.viewPromptReply'))),
              h('button', { class: 'wd-iconbtn wd-aitask-del', type: 'button', title: tr('aichat.deleteThisTaskRecord'), 'aria-label': tr('aichat.deleteThisTaskRecord'), onClick: async () => {
                try {
                  await deleteAiTaskRequest(st.pid, t.id)
                  if (!aiTasksModalAlive(st)) return
                  st.tasks = st.tasks.filter(x => x.id !== t.id)
                  if (st.expanded === t.id) st.expanded = ''
                  aiTasksNormalizeFilter(st)
                  paintAiTasksModal()
                  toast(tr('aichat.deletedThisAITaskRecord'))
                } catch (e) { if (aiTasksModalAlive(st)) toast((e && e.message) || tr('aichat.deleteFailed'), 'err') }
              } }, ic('trash', 13)),
            ),
          ),
          open
            ? h('div', { class: 'wd-aitask-detail' },
                redacted
                  ? h('div', { class: 'wd-form-hint' }, tr('aichat.chatHistoryIsOffOnly'))
                  : [h('div', { class: 'wd-aitask-sec-t' }, tr('aichat.prompt')),
                h('pre', { class: 'wd-aitask-pre' }, tr('settings.message', { part: ((t.prompt || tr('aichat.none')) + (t.promptChars > (t.prompt || '').length ? '' : '')) })),
                t.system ? [h('div', { class: 'wd-aitask-sec-t' }, tr('aichat.systemPrompt')), h('pre', { class: 'wd-aitask-pre' }, t.system)] : null,
                h('div', { class: 'wd-aitask-sec-t' }, t.error ? tr('aichat.error') : tr('aichat.reply')),
                h('pre', { class: 'wd-aitask-pre' }, t.error || t.response || tr('aichat.none'))],
              )
            : null,
        )
      })
      S.transient.aiTasksBodyEl.replaceChildren(
        h('div', { class: 'wd-aitasks-hero' },
          h('div', { class: 'wd-aitasks-hero-t' }, ic('spark', 15), tr('aichat.aiTaskLog')),
          h('div', { class: 'wd-aitasks-hero-s' }, tr('aichat.typeModelDurationResultLast')),
        ),
        h('div', { class: 'wd-aitasks-tools' },
          h('div', { class: 'wd-seg', role: 'group', 'aria-label': tr('aichat.filterStatus') },
            chip('all', tr('review.filterAll'), all.length), chip('ok', tr('aichat.succeeded'), okCount), chip('error', tr('aichat.failed'), all.filter(t => t.status === 'error').length), chip('aborted', tr('aichat.stopped2'), all.filter(t => t.status === 'aborted').length)),
          h('span', { class: 'grow' }),
          routeSel,
        ),
        !all.length
          ? h('div', { class: 'wd-aitasks-empty' }, tr('aichat.noAITaskLogYet'))
          : (!list.length
              ? h('div', { class: 'wd-aitasks-empty' }, tr('aichat.noTaskRecordsMatchFilter'))
              : h('div', { class: 'wd-aitasks-list' }, cards)),
      )
    }
