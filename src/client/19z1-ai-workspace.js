/** 项目约定的类型选项（新增 / 编辑弹窗共用；文案与 value 映射保持不变）。 */
const ASSISTANT_MEMORY_KIND_KEYS = {
  question: 'awsp.memKindQuestion', thesis: 'awsp.memKindThesis', concept: 'awsp.memKindConcept',
  term: 'awsp.memKindTerm', counterargument: 'awsp.memKindCounterargument', constraint: 'awsp.memKindConstraint',
}
    async function assistantV2Send() {
      const st = assistantV2State
      if (!st.workspace || !S.data.project) return
      while (st.busy === 'scope' || st.busy === 'context') await new Promise(r => setTimeout(r, 15))
      if (st.busy) return
      const text = String(st.draft || '').trim()
      if (!text) { toast(tr('awsp.typeYourQuestionFirst'), 'warn'); return }
      const object = assistantV2CurrentObject()
      if (!object) { toast(tr('awsp.noObjectSelectedYetChoose'), 'warn'); return }
      const pid = S.data.project.id
      const usedModel = S.ui.model ? { provider: S.ui.model.provider, model: S.ui.model.model } : null
      // 本轮流令牌：切走再切回同一项目时 projectId 会重新相等，旧流不能凭这个继续收尾 / 清掉新一轮的 busy
      const runToken = {}
      const sameProject = () => !!(S.data.project && S.data.project.id === pid && st.projectId === pid && st.workspace && st.runToken === runToken)
      st.busy = 'prepare'
      st.error = ''
      st.notice = ''
      st.streamingText = ''
      st.liveTrace = []
      st.liveRefs = []
      st.liveStick = true
      st.lastReceipt = null
      const atts = Array.isArray(st.attachments) ? st.attachments.slice() : []
      const sentAttachCount = atts.length
      let session = assistantV2ActiveSession()
      const historySession = session
      // 没有活动会话时首次发送会懒建会话并继承上一会话的来源 / 开关；先按将被继承的上下文做材料预检，避免无模型时白建会话。
      const hasAnySessions = st.workspace && Array.isArray(st.workspace.sessions) && st.workspace.sessions.length > 0
      const prevPreview = session || (hasAnySessions
        ? (st.workspace.sessions.find(s => s && s.id === st.workspace.activeSessionId) || st.workspace.sessions[st.workspace.sessions.length - 1] || null)
        : null)
      const previewCo = assistantSessionContextOptions(prevPreview)
      const previewSourceItems = typeof assistantScopeSourceItems === 'function' ? assistantScopeSourceItems(prevPreview) : []
      const previewWriting = previewCo.writing && typeof assistantWritingContextItems === 'function' ? assistantWritingContextItems(object) : []
      const previewHasMaterials = previewSourceItems.length > 0 || previewWriting.length > 0 || previewCo.webSearch || atts.length > 0
      if (previewHasMaterials && typeof requireModel === 'function' && !requireModel()) { st.busy = ''; render(); return }
      st.runToken = runToken
      render()
      let sentUser = null
      let turnId = ''
      let sendCompleted = false
      // 流式期间工作区可能被其他窗口 / 标签页更新：遇 409 只刷新 revision 后重试一次（服务端未应用冲突请求，不会重复写入）。
      const postMessageWithRefresh = async (sessionId, body) => {
        try {
          return await postAssistantMessageRequest(pid, sessionId, body)
        } catch (e) {
          if (!e || e.code !== 'ASSISTANT_WORKSPACE_CONFLICT') throw e
          const refreshed = await fetchAssistantWorkspaceRequest(pid)
          if (!sameProject()) return null
          const ws = refreshed && refreshed.workspace ? refreshed.workspace : null
          if (!ws) throw e
          st.workspace = ws
          return await postAssistantMessageRequest(pid, sessionId, { ...body, baseRevision: ws.revision })
        }
      }
      try {
        if (!session) session = await assistantV2EnsureServerSession()
        if (!sameProject()) return
        if (!session) throw new Error(tr('awsp.noAssistantSessionAvailable'))
        const sendSourceItems = typeof assistantScopeSourceItems === 'function' ? assistantScopeSourceItems(session) : []
        const sendCo = assistantSessionContextOptions(session)
        const sendContext = {
          sources: sendSourceItems.map(it => String(it.id)).filter(Boolean),
          writing: sendCo.writing, webSearch: sendCo.webSearch,
          ...(atts.length ? { attachments: atts } : {}),
        }
        const sent = await postMessageWithRefresh(session.id, { role: 'user', content: text, turn: { object }, refs: [], baseRevision: st.workspace.revision })
        if (!sent) return
        if (!sameProject()) return
        sentUser = sent.message || null
        st.workspace = sent.workspace
        st.draft = ''
        st.scrollTop = 1e9
        if (sentAttachCount) { st.attachments = []; st.scopePreview = null }
        turnId = sent.message && (sent.message.turnId || (sent.message.turn && sent.message.turn.id) || '')
        const payload = assistantV2ChatPayload(object, historySession || { id: session.id, messages: [] }, text, { context: sendContext })
        st.busy = 'send'
        render()
        const { finalText, invalidCitations, aborted, trace, refs } = await assistantV2CollectChatStream(pid, payload, st)
        if (!sameProject()) return
        const replyBody = {
          role: 'assistant', content: finalText, turnId, status: 'done',
          ...(usedModel ? { model: usedModel } : {}),
          ...(Array.isArray(trace) && trace.length ? { trace } : {}),
          ...(Array.isArray(refs) && refs.length ? { refs } : {}),
          baseRevision: st.workspace.revision,
        }
        const reply = await postMessageWithRefresh(session.id, replyBody)
        if (!reply) return
        if (!sameProject()) return
        st.workspace = reply.workspace
        st.streamingText = ''
        if (!aborted) sendCompleted = true
        // 用户若在生成中上滚看历史（liveStick=false），回答收尾不再把人拽回底部；仍贴底时才落下到最新
        if (st.liveStick !== false) st.scrollTop = 1e9
        if (aborted) { st.notice = tr('awsp.generationStoppedPartialOutputKept'); return }
        {
          const notices = []
          if (sentAttachCount) notices.push(tr('awsp.onceAttachSentNotice', { n: sentAttachCount }))
          if (Array.isArray(invalidCitations) && invalidCitations.length) notices.push(tr('awsp.invalidCitationNotice', { n: invalidCitations.length, ids: invalidCitations.slice(0, 3).join(tr('lib.ref.listSep')) }))
          st.notice = notices.join(' ')
        }
        const researchKind = (st.researchKind === 'gap' || st.researchKind === 'framework') ? st.researchKind : ''
        if (researchKind) st.researchKind = ''
        if (researchKind) {
          const artType = researchKind === 'gap' ? 'research_gap' : 'framework_compare'
          const artLabel = researchKind === 'gap' ? tr('awsp.artTypeGap') : tr('awsp.theoryComparison')
          try {
            const created = await createAssistantArtifactRequest(pid, {
              sessionId: session.id, type: artType, title: `${artLabel} · ${text.slice(0, 28)}`,
              payload: { kind: artType, question: text, answer: finalText, points: assistantV2ResearchPoints(finalText), model: usedModel ? usedModel.model : '', generatedAt: new Date().toISOString() },
              baseRevision: st.workspace.revision,
            })
            if (!sameProject()) return
            st.workspace = created.workspace
            st.expandedArtifactId = created.artifact ? created.artifact.id : ''
          } catch (e) { st.error = tr('awsp.failedSaveResearchConclusionAs') + ((e && e.message) || String(e)) }
        }
      } catch (e) {
        if (!sameProject()) return
        const errText = (e && e.message) || String(e)
        st.error = errText
        st.streamingText = ''
        // 用户问题已落盘但回答失败时，补一条助手错误消息落进对话：刷新后仍能看到本轮失败，不会只剩一条没有回答的提问。
        if (sentUser && session && st.workspace) {
          try {
            const savedErr = await postMessageWithRefresh(session.id, {
              role: 'assistant', content: '', status: 'error', error: errText.slice(0, 1000), turnId,
              baseRevision: st.workspace.revision,
            })
            if (savedErr && sameProject() && savedErr.workspace) {
              st.workspace = savedErr.workspace
              st.notice = tr('awsp.thisTurnSFailureWas')
            }
          } catch { /* 网络不可用时无法落盘错误消息，保留顶部错误提示即可 */ }
        }
        toast(tr('awsp.assistantRequestFailed') + st.error, 'err')
      } finally {
        if (st.runToken === runToken) {
          const wasBusy = st.busy
          const sideClosed = !st.open && !S.ui.assistantFull
          st.busy = ''; st.controller = null; st.runToken = null; st.liveTrace = []; st.liveRefs = []
          if (sideClosed && S.data.project && S.data.project.id === pid && st.projectId === pid) {
            // 侧栏收起时在后台收尾：不整窗重绘打断写作，只更新顶栏忙碌标记并轻提示
            if (typeof assistantV2SyncBusyChrome === 'function') assistantV2SyncBusyChrome()
            if (sendCompleted && wasBusy === 'send') toast(tr('awsp.answerCompletedInBackground'))
          } else {
            render()
          }
        }
      }
    }

    /** 与 src/assistant-writeback.js reviewBaseFingerprint 同一公式（共享 reviewFingerprint）；用于显示 / 保存过期基线。 */
    function assistantV2ReviewFingerprint(kind, chapterId) {
      if (kind === 'section_audit') {
        const hit = assistantV2ChapterHit(chapterId)
        return hit ? chapterHash(hit.node) : ''
      }
      return reviewFingerprint(kind, S.data.outline || [])
    }

    function assistantV2ReviewItems(kind, issues, chapterId) {
      const hit = kind === 'section_audit' ? assistantV2ChapterHit(chapterId) : null
      const node = hit && hit.node
      const draft = node ? String(node.draft || '') : ''
      return (Array.isArray(issues) ? issues : []).map((issue, i) => {
        let target = {
          documentType: 'review', documentId: S.data.project.id, payloadKind: kind,
          issueIndex: i, chapterId: issue.chapterId || chapterId || '',
        }
        if (kind === 'section_audit' && node && Number.isInteger(issue.start) && Number.isInteger(issue.end)
          && issue.quote && draft.slice(issue.start, issue.end) === issue.quote) {
          let occurrence = 0
          for (let pos = draft.indexOf(issue.quote); pos >= 0 && pos < issue.start; pos = draft.indexOf(issue.quote, pos + 1)) occurrence++
          target = {
            documentType: 'chapterDraft', documentId: node.id, nodeId: node.id, issueIndex: i,
            anchor: {
              start: issue.start, end: issue.end, quote: issue.quote,
              quoteHash: draftFingerprint(issue.quote), occurrence,
              contextBefore: draft.slice(Math.max(0, issue.start - 60), issue.start),
              contextAfter: draft.slice(issue.end, issue.end + 60), baseHash: chapterHash(node),
            },
          }
        }
        return {
          id: `rv_${i}`, status: 'pending', before: issue.quote || '', after: '',
          reason: issue.suggestion || issue.problem || '', target,
        }
      })
    }

    function assistantV2ReviewStale(art) {
      if (!art || art.type !== 'review_report' || art.status !== 'ready') return false
      const kind = art.payload && art.payload.kind
      const expected = art.base && art.base.fingerprint
      if (!kind || !expected) return false
      const now = assistantV2ReviewFingerprint(kind, art.payload.chapterId || '')
      return !!now && now !== expected
    }

    function assistantV2ProposalStale(art) {
      if (!art || art.type !== 'revision_proposal' || art.status !== 'ready') return false
      const kind = art.payload && art.payload.kind
      const expected = art.base && art.base.fingerprint
      const hit = assistantV2ChapterHit(art.payload && art.payload.chapterId)
      if (!kind || !expected || !hit) return false
      if (kind === 'text_revision') return chapterHash(hit.node) !== expected
      if (kind === 'plan_append') return draftFingerprint(assistantV2PlanText(hit.node)) !== expected
      return false
    }

    function assistantV2ArtifactStatus(art) {
      if (assistantV2ReviewStale(art) || assistantV2ProposalStale(art)) return 'stale'
      return art.status || 'ready'
    }

    /** R5 开始回收旧入口：开关打开且有工作区时，旧检查 / 规划按钮改由新工作区任务接管。开关关时完全走原函数。 */
    function assistantV2TakeoverLegacyTask(kind, chapterId) {
      if (!assistantV2Enabled() || !S.data.project || !assistantV2State.workspace) return false
      // 专注模式：助手不走停靠右轨，接管会以覆盖层突然盖住正文；专注中的 AI 动作一律留给原独立弹窗。
      if (S.ui && S.ui.focusMode) return false
      if (kind === 'section' || kind === 'plan') {
        const object = assistantV2ChapterObject(chapterId)
        if (!object) return false
        assistantV2State.object = object
      }
      assistantV2State.open = true
      { try { closeAiPopover() } catch { /* ignore */ } }
      if (kind === 'section') assistantV2RunReport('section', { chapterId })
      else if (kind === 'outline') assistantV2RunReport('outline')
      else if (kind === 'manuscript') assistantV2RunReport('manuscript')
      else if (kind === 'plan') assistantV2RunPlan()
      else return false
      return true
    }

    async function assistantV2RunReport(kind, options = {}) {
      const st = assistantV2State
      if (!st.workspace || st.busy || !S.data.project) return
      if (!requireModel()) return
      const object = assistantV2CurrentObject()
      let chapterId = ''
      if (kind === 'section') {
        chapterId = options.chapterId || assistantV2ObjectChapterId(object)
        if (!chapterId) { toast(tr('awsp.selectSectionBeforeCheckingIt'), 'warn'); return }
      }
      if ((kind === 'manuscript') && !flattenOutline(S.data.outline || []).some(x => String(x.node.draft || '').trim())) {
        toast(tr('awsp.noBodyTextReviewYet'), 'warn'); return
      }
      const pid = S.data.project.id
      const baseRevision = st.workspace.revision
      const sameProject = () => !!(S.data.project && S.data.project.id === pid && assistantV2State.projectId === pid)
      const model = S.ui.model || {}
      st.busy = kind
      st.error = ''
      st.notice = ''
      render()
      try {
        let session = assistantV2ActiveSession()
        if (!session) session = await assistantV2EnsureServerSession()
        if (!sameProject()) return false
        if (!session) throw new Error(tr('awsp.noAssistantSessionAvailable'))
        let r
        r = await assistantAuditRequest(kind, pid, chapterId, { provider: model.provider, model: model.model })
        if (!sameProject()) return false
        const hit = kind === 'section' ? assistantV2ChapterHit(chapterId) : null
        const issues = Array.isArray(r && r.issues) ? r.issues.slice(0, 120) : []
        const payload = kind === 'section'
          ? { kind: 'section_audit', chapterId, issues, context: r.context || {}, wordCount: r.wordCount || 0, model: r.model || '', checkedAt: r.checkedAt || '' }
          : kind === 'outline'
            ? { kind: 'outline_audit', issues, context: r.context || {}, model: r.model || '', checkedAt: r.checkedAt || '' }
            : { kind: 'manuscript_audit', issues, coverage: r.coverage || {}, countsByCategory: r.countsByCategory || {}, warnings: Array.isArray(r.warnings) ? r.warnings.slice(0, 30) : [], model: r.model || '', checkedAt: r.checkedAt || '' }
        const base = {
          fingerprint: assistantV2ReviewFingerprint(payload.kind, chapterId), kind: payload.kind,
          chapterId: chapterId || '', label: tr('awsp.reviewBaseline'),
        }
        const items = assistantV2ReviewItems(payload.kind, issues, chapterId)
        const title = buildAssistantReviewReportArtifactTitle(kind, Boolean(hit), hit ? hit.node.title : '', fmtTime(new Date().toISOString()))
        const created = await createAssistantArtifactRequest(pid, { sessionId: session.id, type: 'review_report', title, payload, base, items, baseRevision })
        if (!sameProject()) return false
        st.workspace = created.workspace
        st.expandedArtifactId = created.artifact && created.artifact.id || ''
        if (options.recheckOf) {
          const old = st.workspace.artifacts.find(a => a.id === options.recheckOf)
          if (old && old.status !== 'stale') {
            const patched = await patchAssistantArtifactRequest(pid, options.recheckOf, { status: 'stale', baseRevision: st.workspace.revision })
            if (!sameProject()) return false
            st.workspace = patched.workspace
          }
        }
        st.notice = tr('awsp.reviewArtifactGeneratedNotice', { title, n: issues.length })
      } catch (e) {
        if (!sameProject()) return false
        st.error = (e && e.message) || String(e)
        toast(tr('lib.library.checkFailed') + st.error, 'err')
      } finally {
        if (sameProject() && st.busy === kind) {
          st.busy = ''
          render()
        }
      }
    }

    function assistantV2MemoryTypeLabel(kind) {
      return ({ question: tr('awsp.memKindQuestion'), thesis: tr('awsp.memKindThesis'), concept: tr('awsp.conceptDefinitions'), term: tr('awsp.terminologyConventions'), counterargument: tr('awsp.counterexamplesResponses'), constraint: tr('version.writingBrief') })[kind] || tr('awsp.projectConventions')
    }

    async function assistantV2RemoveMemory(id) {
      if (!S.data.project) return
      const pid = S.data.project.id
      const sameProject = () => !!(S.data.project && S.data.project.id === pid && assistantV2State.projectId === pid)
      try {
        const r = await deleteAssistantMemoryRequest(pid, id)
        if (!sameProject()) return false
        assistantV2State.memories = r && r.memory && Array.isArray(r.memory.items) ? r.memory.items : []
        render()
        toast(tr('awsp.deletedThisProjectConventionPast'))
        return true
      } catch (e) {
        if (sameProject()) toast(tr('awsp.failedDeleteProjectConvention') + ((e && e.message) || String(e)), 'err')
        return false
      }
    }

    function assistantV2EditMemoryDialog(item) {
      if (!S.data.project || !item) return
      const pid = S.data.project.id
      const kindSel = h('select', { class: 'wd-input', 'aria-label': tr('awsp.conventionType'), dataset: { awMemoryEditKind: '1' } },
        ...Object.entries(ASSISTANT_MEMORY_KIND_KEYS).map(([value, key]) => h('option', { value }, tr(key))))
      kindSel.value = item.kind || 'thesis'
      const textIn = h('textarea', { class: 'wd-input wd-form-textarea', rows: '3', maxlength: '1000', dataset: { awMemoryEditText: '1' } })
      textIn.value = String(item.text || '')
      const saveBtn = h('button', { class: 'wd-btn wd-btn-primary', type: 'button', dataset: { awMemoryEditSave: '1' }, onClick: async () => {
        const text = String(textIn.value || '').trim()
        if (!text) { toast(tr('awsp.projectConventionCannotBeEmpty'), 'warn'); return }
        saveBtn.disabled = true
        try {
          const r = await patchAssistantMemoryRequest(pid, item.id, { kind: kindSel.value, text })
          if (!assistantV2SameProject(pid)) return
          assistantV2State.memories = r && r.memory && Array.isArray(r.memory.items) ? r.memory.items : assistantV2State.memories
          closeModal(true)
          closeModal(true)
          assistantV2OpenMemoryDialog()
          render()
          toast(tr('awsp.updatedThisProjectConventionSources'))
        } catch (e) { if (assistantV2SameProject(pid)) { toast(tr('awsp.failedUpdateProjectConvention') + ((e && e.message) || String(e)), 'err'); saveBtn.disabled = false } }
      } }, tr('awsp.saveChanges'))
      showModal({
        title: tr('awsp.editProjectConvention'), width: 560,
        content: h('div', { class: 'wd-aw-memory-dialog' },
          h('div', { class: 'wd-data-sub' }, tr('awsp.onlyTypeTextChangeSource')),
          kindSel, textIn,
          h('div', { class: 'wd-data-sub' }, (tr('lib.ref.source') + (((item.source && item.source.label) || tr('awsp.authorConfirmed'))) + tr('awsp.onlyConventionsExplicitlyConfirmedAuthor'))),
        ),
        footer: [
          h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, tr('common.cancel')),
          saveBtn,
        ],
      })
    }

    function assistantV2OpenMemoryDialog() {
      if (!S.data.project) return
      const pid = S.data.project.id
      const kindSel = h('select', { class: 'wd-input', 'aria-label': tr('awsp.conventionType') },
        ...Object.entries(ASSISTANT_MEMORY_KIND_KEYS).map(([value, key]) => h('option', { value }, tr(key))))
      kindSel.value = 'thesis'
      const textIn = h('textarea', { class: 'wd-input wd-form-textarea', rows: '3', maxlength: '1000', dataset: { awMemoryText: '1' }, placeholder: tr('awsp.writeAuthorConfirmedConventionFollow') })
      const sourceIn = h('input', { class: 'wd-input', type: 'text', maxlength: '200', dataset: { awMemorySource: '1' }, placeholder: tr('awsp.sourceNoteOptionalDefaultsAuthor') })
      const rows = (assistantV2State.memories || []).map(item => h('div', { class: 'wd-aw-memory-row', dataset: { awMemoryItem: item.id } },
        h('div', { class: 'wd-aw-memory-main' },
          h('span', { class: 'wd-aw-art-tag' }, assistantV2MemoryTypeLabel(item.kind)),
          h('span', { class: 'wd-aw-memory-text' }, String(item.text || '').slice(0, 500)),
          h('span', { class: 'wd-aw-muted' }, tr('awsp.memorySourceLabel', { label: (item.source && item.source.label) || ASSISTANT_MEMORY_DEFAULT_SOURCE_LABEL })),
        ),
        h('span', { class: 'wd-aw-memory-acts' },
          h('button', {
            class: 'wd-aw-mini-btn', type: 'button', dataset: { awMemoryEdit: item.id },
            onClick: () => assistantV2EditMemoryDialog(item),
          }, tr('review.edit')),
          h('button', {
            class: 'wd-aw-mini-btn', type: 'button', dataset: { awMemoryDelete: item.id },
            onClick: async () => { const ok = await assistantV2RemoveMemory(item.id); if (ok) { closeModal(); assistantV2OpenMemoryDialog() } },
          }, tr('lib.material.delete')),
        ),
      ))
      const saveBtn = h('button', {
        class: 'wd-btn wd-btn-primary', type: 'button', dataset: { awMemorySave: '1' },
        onClick: async () => {
          const text = String(textIn.value || '').trim()
          if (!text) { toast(tr('awsp.writeProjectConventionFirst'), 'warn'); return }
          saveBtn.disabled = true
          try {
            const r = await createAssistantMemoryRequest(pid, { kind: kindSel.value, text, source: { type: 'manual', label: String(sourceIn.value || '').trim() || ASSISTANT_MEMORY_DEFAULT_SOURCE_LABEL } })
            if (!assistantV2SameProject(pid)) return
            assistantV2State.memories = r && r.memory && Array.isArray(r.memory.items) ? r.memory.items : []
            render()
            closeModal()
            toast(tr('awsp.savedAsProjectConventionFuture'))
          } catch (e) { if (assistantV2SameProject(pid)) { toast(tr('awsp.failedSaveProjectConvention') + ((e && e.message) || String(e)), 'err'); saveBtn.disabled = false } }
        },
      }, tr('awsp.saveAsConvention'))
      const content = h('div', { class: 'wd-aw-memory-dialog' },
        h('div', { class: 'wd-data-sub' }, tr('awsp.holdsOnlyAuthorConfirmedConventions')),
        h('div', { class: 'wd-aw-memory-list' }, ...(rows.length ? rows : [h('div', { class: 'wd-aw-muted' }, tr('awsp.noProjectConventionsYet'))])),
        h('div', { class: 'wd-aw-memory-form' },
          kindSel, textIn, sourceIn, h('div', { class: 'wd-aw-item-actions' }, saveBtn),
        ),
      )
      showModal({
        title: tr('awsp.projectConventionsConfirmedTitle', { n: (assistantV2State.memories || []).length }), width: 640, content,
        footer: [h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, tr('modal.gotIt'))],
      })
    }

    /** 项目约定：折叠成对象条右侧的一枚芯片（有约定显示「约定 N」，没有显示「约定 +」）；点击开管理弹窗。 */
    function assistantV2MemoryChip() {
      const items = assistantV2State.memories || []
      return h('button', {
        class: 'wd-aw-memory-chip' + (items.length ? '' : ' is-empty'), type: 'button',
        dataset: { awMemoryStrip: '1', awMemoryOpen: '1' },
        title: (items.length ? tr('awsp.projectConventionsChipTitle', { n: items.length }) : tr('awsp.addProjectConvention')),
        'aria-label': (items.length ? tr('awsp.projectConventionsChipAria', { n: items.length }) : tr('awsp.addProjectConvention')),
        onClick: () => assistantV2OpenMemoryDialog(),
      }, (items.length ? tr('awsp.conventionCountChip', { n: items.length }) : tr('awsp.convention')))
    }

    function assistantV2OpenReviewerResponseDialog() {
      if (!S.data.project) return
      const pid = S.data.project.id
      const area = h('textarea', {
        class: 'wd-input wd-form-textarea', rows: '8', maxlength: '16000', dataset: { awReviewerComments: '1' },
        placeholder: tr('awsp.pasteReviewCommentsOnePer'),
      })
      const btn = h('button', {
        class: 'wd-btn wd-btn-primary', type: 'button', dataset: { awReviewerPlan: '1' },
        onClick: async () => {
          const comments = String(area.value || '').trim()
          if (!comments) { toast(tr('awsp.pasteReviewCommentsFirst'), 'warn'); return }
          btn.disabled = true
          try {
            const tasks = comments.split(/\n+/).map(s => s.trim()).filter(Boolean).slice(0, 80)
              .map((line, i) => ({ id: `rt_${i + 1}`, text: line.slice(0, 2000), status: 'pending' }))
            let session = assistantV2ActiveSession()
            if (!session) session = await assistantV2EnsureServerSession()
            if (!assistantV2SameProject(pid)) return
            if (!session) throw new Error(tr('awsp.noAssistantSessionAvailable'))
            const created = await createAssistantArtifactRequest(pid, {
                sessionId: session.id, type: 'response_plan', title: buildAssistantResponsePlanArtifactTitle(tasks[0].text),
                payload: { kind: 'reviewer_response', comments: comments.slice(0, 16000), tasks, letter: '', model: '', generatedAt: '' },
                baseRevision: assistantV2State.workspace ? assistantV2State.workspace.revision : 0,
            })
            if (!assistantV2SameProject(pid)) return
            assistantV2State.workspace = created.workspace
            assistantV2State.expandedArtifactId = created.artifact && created.artifact.id || ''
            assistantV2State.notice = tr('awsp.reviewerCommentsSplitNotice', { n: tasks.length })
            closeModal()
            render()
          } catch (e) { if (assistantV2SameProject(pid)) { toast(tr('awsp.failedCreateReviewTask') + ((e && e.message) || String(e)), 'err'); btn.disabled = false } }
        },
      }, tr('awsp.splitIntoTasks'))
      const content = h('div', { class: 'wd-aw-memory-dialog' },
        h('div', { class: 'wd-data-sub' }, tr('awsp.breakIntoTasksFirstThen')),
        area,
        h('div', { class: 'wd-aw-item-actions' }, btn),
      )
      showModal({ title: tr('awsp.reviewCommentsTasksResponseDraft'), width: 660, content, footer: [h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, tr('modal.gotIt'))] })
    }

    async function assistantV2GenerateResponseLetter(art) {
      const st = assistantV2State
      if (st.busy || !st.workspace || !art || !S.data.project) return
      if (!art.payload || art.payload.kind !== 'reviewer_response') return
      if (!requireModel()) return
      const pid = S.data.project.id
      const baseRevision = st.workspace.revision
      const model = S.ui.model || {}
      st.busy = 'response'; st.error = ''; st.notice = ''
      render()
      try {
        const r = await assistantReviewerResponseRequest(pid, { comments: art.payload.comments || '', tasks: art.payload.tasks || [], provider: model.provider, model: model.model })
        if (!assistantV2SameProject(pid)) return
        const letter = String(r && r.text || '').trim()
        if (!letter) throw new Error(tr('awsp.modelReturnedNoUsableResponse'))
        const patched = await patchAssistantArtifactRequest(pid, art.id, {
            payload: { ...art.payload, letter, model: r.model || '', generatedAt: r.generatedAt || new Date().toISOString() },
            baseRevision,
        })
        if (!assistantV2SameProject(pid)) return
        st.workspace = patched.workspace
        st.expandedArtifactId = art.id
        st.notice = tr('awsp.responseDraftSavedVerifyActual')
      } catch (e) {
        if (!assistantV2SameProject(pid)) return
        st.error = (e && e.message) || String(e)
        toast(tr('awsp.failedGenerateResponseDraft') + st.error, 'err')
      } finally {
        if (assistantV2SameProject(pid)) { st.busy = ''; render() }
      }
    }

    async function assistantV2SetResponseTaskStatus(art, index, status) {
      const st = assistantV2State
      if (st.busy || !st.workspace || !art || !S.data.project) return
      if (!art.payload || art.payload.kind !== 'reviewer_response') return
      const tasks = Array.isArray(art.payload.tasks) ? art.payload.tasks : []
      if (!tasks[index]) return
      const nextStatus = status === 'done' ? 'done' : 'pending'
      const nextTasks = tasks.map((t, i) => i === index ? { ...t, status: nextStatus } : t)
      const pid = S.data.project.id
      const baseRevision = st.workspace.revision
      st.busy = 'responseTask'; st.error = ''; st.notice = ''
      render()
      try {
        const r = await patchAssistantArtifactRequest(pid, art.id, { payload: { ...art.payload, tasks: nextTasks }, baseRevision })
        if (!assistantV2SameProject(pid)) return
        st.workspace = r.workspace
        st.notice = nextStatus === 'done' ? tr('awsp.markedAsDoneTaskStatus')
          : tr('awsp.reviewTaskRestoredPending')
      } catch (e) {
        if (!assistantV2SameProject(pid)) return
        st.error = (e && e.message) || String(e)
        toast(tr('awsp.failedUpdateReviewTaskStatus') + st.error, 'err')
      } finally {
        if (assistantV2SameProject(pid)) { st.busy = ''; render() }
      }
    }

    function assistantV2OpenWebSearchDialog() {
      if (!S.data.project) return
      const pid = S.data.project.id
      const qIn = h('input', { class: 'wd-input', type: 'search', placeholder: tr('awsp.enterSearchKeywordsMaxChars'), maxlength: '200', dataset: { awWebQuery: '1' }, 'aria-label': tr('awsp.externalSearchKeywords') })
      const resultBox = h('div', { class: 'wd-aw-web-results' })
      let results = []
      const searchBtn = h('button', { class: 'wd-btn wd-btn-primary', type: 'button', dataset: { awWebSearchBtn: '1' }, onClick: async () => {
        const q = String(qIn.value || '').trim()
        if (!q) { toast(tr('awsp.enterSearchKeywordsFirst'), 'warn'); return }
        searchBtn.disabled = true
        resultBox.replaceChildren(h('div', { class: 'wd-aw-muted' }, tr('awsp.searchingOnlyKeywordsAreSent')))
        try {
          const r = await assistantWebSearchRequest(pid, q)
          if (!assistantV2SameProject(pid)) return
          results = Array.isArray(r && r.results) ? r.results : []
          S.transient.lastWebQuery = String(r && r.query || q)
          const rows = results.map((it, i) => h('label', { class: 'wd-aw-web-result', dataset: { awWebResult: String(i) } },
            h('input', { type: 'checkbox', checked: true, dataset: { awWebResultCk: String(i) } }),
            h('span', null,
              h('b', null, String(it.title || '').slice(0, 240)),
              h('span', { class: 'wd-aw-muted' }, String(it.url || '').slice(0, 400)),
              it.snippet ? h('span', null, String(it.snippet).slice(0, 400)) : null),
          ))
          resultBox.replaceChildren(...(rows.length ? rows : [h('div', { class: 'wd-aw-muted' }, tr('awsp.noWebLeadsReturnedTry'))]))
          if (rows.length) resultBox.appendChild(h('div', { class: 'wd-aw-item-actions' },
            h('button', { class: 'wd-btn wd-btn-primary', type: 'button', dataset: { awWebSave: '1' }, onClick: async () => {
              const chosen = results.filter((_, i) => { const ck = resultBox.querySelector(`[data-aw-web-result-ck="${i}"]`); return ck && ck.checked })
              if (!chosen.length) { toast(tr('awsp.selectWebLeadsKeepFirst'), 'warn'); return }
              try {
                let session = assistantV2ActiveSession()
                if (!session) session = await assistantV2EnsureServerSession()
                if (!assistantV2SameProject(pid)) return
                if (!session) throw new Error(tr('awsp.noAssistantSessionAvailable'))
                const created = await createAssistantArtifactRequest(pid, { sessionId: session.id, type: 'web_search', title: buildAssistantWebSearchArtifactTitle(S.transient.lastWebQuery),
                    payload: { kind: 'web_search', query: S.transient.lastWebQuery, provider: 'bing-rss', results: chosen, generatedAt: new Date().toISOString() },
                    baseRevision: assistantV2State.workspace ? assistantV2State.workspace.revision : 0 })
                if (!assistantV2SameProject(pid)) return
                assistantV2State.workspace = created.workspace
                assistantV2State.expandedArtifactId = created.artifact ? created.artifact.id : ''
                assistantV2State.notice = tr('awsp.selectedWebLeadsSavedAs')
                closeModal()
                render()
                toast(tr('awsp.externalSearchArtifactSaved'))
              } catch (e) { if (assistantV2SameProject(pid)) toast(tr('awsp.failedSaveExternalSearchArtifact') + ((e && e.message) || String(e)), 'err') }
            } }, tr('awsp.saveLeads')),
          ))
        } catch (e) {
          if (!assistantV2SameProject(pid)) return
          resultBox.replaceChildren(h('div', { class: 'wd-aw-error' }, (e && e.message) || String(e)))
        }
        if (!assistantV2SameProject(pid)) return
        searchBtn.disabled = false
      } }, tr('awsp.search'))
      qIn.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); searchBtn.click() } })
      const modal = showModal({
        title: tr('awsp.externalWebSearch'), width: 660,
        content: h('div', { class: 'wd-aw-memory-dialog' },
          h('div', { class: 'wd-data-sub' }, tr('awsp.sendsOnlyKeywordsBingNever')),
          h('div', { class: 'wd-set-inline' }, qIn, searchBtn),
          resultBox,
        ),
        footer: [h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, tr('modal.gotIt'))],
      })
      try { if (modal && modal.querySelector) setTimeout(() => { try { qIn.focus() } catch { /* ignore */ } }, 30) } catch { /* ignore */ }
    }
