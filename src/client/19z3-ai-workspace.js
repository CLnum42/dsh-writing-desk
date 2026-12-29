    function assistantV2ChapterPlanDetail(art, payload) {
      const text = String(payload.text || '')
      return h('div', { class: 'wd-aw-art-empty' },
        h('div', { class: 'wd-aw-plan-text' }, (text.length > 4000 ? text.slice(0, 4000) + tr('awsp.moreInArtifactRecordSuffix') : text)),
        h('div', { class: 'wd-aw-art-actions' },
          h('button', {
            class: 'wd-aw-mini-btn', type: 'button', dataset: { awMakePlanProposal: '1' }, disabled: !!assistantV2State.busy,
            onClick: () => assistantV2MakePlanProposal(art),
          }, tr('awsp.proposePlan')),
          h('span', { class: 'wd-aw-muted' }, tr('awsp.generateReviewableWriteProposalFirst')),
        ),
      )
    }

    function assistantV2ResponsePlanDetail(art, payload) {
      const tasks = Array.isArray(payload.tasks) ? payload.tasks : []
      const letter = String(payload.letter || '')
      const doneCount = tasks.filter(t => t && t.status === 'done').length
      return h('div', { class: 'wd-aw-response-plan', dataset: { awResponsePlan: '1' } },
        h('div', { class: 'wd-aw-muted' }, tr('awsp.responsePlanStatsLine', { chars: String(payload.comments || '').length, total: tasks.length, done: doneCount })),
        h('div', { class: 'wd-aw-response-tasks' }, ...tasks.map((task, i) => {
          const done = !!(task && task.status === 'done')
          return h('div', { class: 'wd-aw-art-issue' + (done ? ' is-done' : ''), dataset: { awResponseTask: String(i) } },
            h('div', { class: 'wd-aw-art-issue-head' },
              h('span', { class: 'wd-aw-art-tag' }, tr('awsp.taskNumberLabel', { n: i + 1 })),
              h('span', { class: 'wd-aw-item-state ' + (done ? 'is-done' : 'is-pending') }, done ? tr('awsp.done') : tr('awsp.itemStatusPending')),
              h('button', {
                class: 'wd-aw-mini-btn', type: 'button', dataset: { awResponseTaskToggle: String(i) },
                disabled: !!assistantV2State.busy,
                onClick: () => assistantV2SetResponseTaskStatus(art, i, done ? 'pending' : 'done'),
              }, done ? tr('awsp.markAsDo') : tr('awsp.markAsDone')),
            ),
            h('div', null, String(task.text || '').slice(0, 3000)),
          )
        })),
        h('div', { class: 'wd-aw-art-actions' },
          h('button', {
            class: 'wd-aw-mini-btn', type: 'button', dataset: { awResponseLetter: '1' },
            disabled: !!assistantV2State.busy, onClick: () => assistantV2GenerateResponseLetter(art),
          }, letter ? tr('awsp.redraftResponse') : tr('awsp.draftResponse')),
          h('span', { class: 'wd-aw-muted' }, letter ? tr('awsp.replaceOnlyResponseDraftThis') : tr('awsp.generateEditableResponseDraftFirst')),
        ),
        letter ? h('div', { class: 'wd-aw-response-letter wd-aw-plan-text' }, letter) : null,
      )
    }

    function assistantV2ResearchArtifactDetail(payload) {
      const points = Array.isArray(payload.points) ? payload.points : []
      const label = payload.kind === 'research_gap' ? tr('awsp.artTypeGap') : tr('awsp.theoryComparison')
      return h('div', { class: 'wd-aw-research-artifact', dataset: { awResearchArtifact: payload.kind || '1' } },
        h('div', { class: 'wd-aw-muted' }, tr('awsp.questionLineLabel', { question: String(payload.question || '').slice(0, 500) })),
        points.length ? h('ol', { class: 'wd-aw-research-points' }, ...points.map(p => h('li', null, String(p).slice(0, 1200)))) : null,
        h('div', { class: 'wd-aw-plan-text' }, (String(payload.answer || '').length > 8000 ? String(payload.answer || '').slice(0, 8000) + tr('awsp.moreInArtifactRecordSuffix') : String(payload.answer || ''))),
        h('div', { class: 'wd-aw-muted' }, tr('awsp.modelReceiptDisclaimer', { label })),
      )
    }

    function assistantV2ArtifactDetail(art) {
      const payload = art.payload || {}
      if (payload.kind === 'evidence_table') return assistantV2EvidenceTableDetail(payload)
      if (art.type === 'response_plan') return assistantV2ResponsePlanDetail(art, payload)
      if (art.type === 'review_report' && typeof payload.kind === 'string' && payload.kind.endsWith('_audit')) return assistantV2ReviewReportDetail(art, payload)
      if (art.type === 'revision_proposal') return assistantV2RevisionProposalDetail(art, payload)
      if (art.type === 'material_digest') return assistantP2DigestDetail(art, payload)
      if (art.type === 'relation_map') return assistantP2RelationDetail(art, payload)
      if (art.type === 'structure_proposal' && payload.kind === 'chapter_structure') return assistantP2StructureDetail(art, payload)
      if (art.type === 'work_draft') return assistantP2WorkDraftDetail(art, payload)
      if (payload.kind === 'chapter_plan') return assistantV2ChapterPlanDetail(art, payload)
      if (payload.kind === 'research_gap' || payload.kind === 'framework_compare') return assistantV2ResearchArtifactDetail(payload)
      if (payload.kind === 'web_search') return assistantV2WebSearchDetail(payload)
      const issues = Array.isArray(payload.issues) ? payload.issues : []
      if (!issues.length) {
        const summary = payload.summary || payload.text || ''
        return h('div', { class: 'wd-aw-art-empty' },
          summary && payload.text
            ? h('div', { class: 'wd-aw-plan-text' }, (String(summary).length > 4000 ? String(summary).slice(0, 4000) + tr('awsp.moreInArtifactRecordSuffix') : String(summary)))
            : (summary || tr('awsp.thisArtifactIsCurrentlyEmpty')),
        )
      }
      const rows = issues.slice(0, 6).map((issue, i) => h('div', { class: 'wd-aw-art-issue' },
        h('div', { class: 'wd-aw-art-issue-head' },
          h('span', { class: 'wd-aw-art-tag' }, issue.label || issue.categoryLabel || issue.kind || issue.category || tr('review.issue')),
          h('span', null, issue.chapterTitle || issue.title || ''),
        ),
        issue.quote ? h('div', { class: 'wd-aw-art-quote' }, String(issue.quote).slice(0, 240)) : null,
        issue.problem ? h('div', null, issue.problem) : null,
        issue.suggestion ? h('div', { class: 'wd-aw-art-sug' }, (tr('ai.suggestion') + (issue.suggestion))) : null,
      ))
      return h('div', { class: 'wd-aw-art-issues' }, ...rows)
    }

    function assistantV2ArtifactCard(art) {
      const open = assistantV2State.expandedArtifactId === art.id
      const issues = art.payload && Array.isArray(art.payload.issues) ? art.payload.issues : []
      const evidenceRows = art.payload && Array.isArray(art.payload.rows) ? art.payload.rows : null
      const displayStatus = assistantV2ArtifactStatus(art)
      const itemCount = Array.isArray(art.items) ? art.items.length : 0
      const openLabel = open ? tr('home.wcCollapse') : tr('lib.library.expand')
      return h('div', { class: 'wd-aw-artifact' + (open ? ' is-open' : ''), dataset: { awArtifact: art.id } },
        h('button', {
          class: 'wd-aw-art-head', type: 'button', 'aria-expanded': String(open), dataset: { awArtifactToggle: art.id },
          onClick: () => { assistantV2State.expandedArtifactId = open ? '' : art.id; assistantV2State.scrollTop = assistantV2State.scrollTop || 0; render() },
        },
          h('span', { class: 'wd-aw-art-ic' }, ic('spark', 13)),
          h('span', { class: 'wd-aw-art-title' }, art.title || assistantV2ArtifactTypeLabel(art.type)),
          h('span', { class: 'wd-aw-art-state is-' + displayStatus }, assistantV2ArtifactStatusLabel(displayStatus)),
          h('span', { class: 'wd-aw-art-count' }, issues.length ? tr('awsp.items', { v: issues.length })
            : evidenceRows ? tr('awsp.evidenceCountLabel', { n: evidenceRows.length })
              : (art.type === 'revision_proposal' && itemCount) ? tr('awsp.proposalCountLabel', { n: itemCount })
                : ((art.type === 'research_gap' || art.type === 'framework_compare') && art.payload && Array.isArray(art.payload.points)) ? tr('awsp.pointCountLabel', { n: art.payload.points.length })
                  : (art.type === 'web_search' && art.payload && Array.isArray(art.payload.results)) ? tr('awsp.resultCountLabel', { n: art.payload.results.length })
                    : assistantV2ArtifactTypeLabel(art.type)),
          h('span', { class: 'wd-aw-art-open' }, openLabel),
        ),
        open ? h('div', { class: 'wd-aw-art-body' },
          h('div', { class: 'wd-aw-muted' }, (art.payload && art.payload.kind === 'evidence_table') ? tr('awsp.sourceEvidenceTableReceipt', { version: art.payload.indexVersion || tr('awsp.indexVersionUnrecorded') })
            : art.type === 'response_plan' ? tr('awsp.sourceReviewerCommentsTasksResponse')
              : (art.type === 'research_gap' || art.type === 'framework_compare') ? tr('awsp.sourceTopicTaskThisTurn')
                : art.type === 'web_search' ? tr('awsp.sourceExternalWebSearchKeywords')
                  : art.type === 'material_digest' ? tr('awsp.sourceScopeMaterialsOrganizedBatches')
                    : art.type === 'relation_map' ? tr('awsp.sourceLinkingAnalysisExcerptsVerified')
                      : (art.type === 'structure_proposal' && art.payload && art.payload.kind === 'chapter_structure') ? tr('awsp.sourcesPlanLinkedMaterialsRetrieved')
                        : art.type === 'work_draft' ? tr('awsp.sourceConfirmedStructureWholeSection')
                          : art.type === 'revision_proposal' ? tr('awsp.sourceRevisionProposalReceipt', { kind: art.payload && art.payload.kind === 'plan_append' ? tr('awsp.proposalKindPlanAppend') : tr('awsp.proposalKindReplaceSelection') })
                            : art.type === 'review_report' ? tr('awsp.sourceReviewReportReceipt', { label: (art.base && art.base.label) || tr('awsp.reviewBaselineFallback') })
                              : tr('awsp.sourceLegacyReadonlyReceipt', { label: (art.base && art.base.label) || tr('awsp.r3ArtifactFallback') })),
          assistantV2ArtifactDetail(art),
        ) : null,
      )
    }

    function assistantV2CopyMessage(msg) {
      const text = String(msg && msg.content || '')
      if (!text.trim()) return
      try {
        if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(() => toast(tr('awsp.answerCopied')), () => toast(tr('awsp.copyFailed'), 'warn'))
          return
        }
      } catch { /* ignore */ }
      toast(tr('awsp.copyIsNotSupportedThis'), 'warn')
    }

    /** 「存为笔记」：把这一条回答（和它前面的问题）存成一条「AI 对话」笔记，收件箱里可再整理。 */
    async function assistantV2SaveMessageAsNote(msg, sessionArg) {
      if (!S.data.project || !msg || !String(msg.content || '').trim()) return
      const pid = S.data.project.id
      const sameProject = () => !!(S.data.project && S.data.project.id === pid && assistantV2State.projectId === pid)
      const session = sessionArg || assistantV2ActiveSession()
      const msgs = session && Array.isArray(session.messages) ? session.messages : []
      const at = msgs.indexOf(msg)
      let q = ''
      for (let i = at - 1; i >= 0; i--) if (msgs[i] && msgs[i].role === 'user') { q = msgs[i].content || ''; break }
      let obj = sessionArg ? null : assistantV2CurrentObject()
      if (!obj) { for (let i = msgs.length - 1; i >= 0; i--) if (msgs[i] && msgs[i].role === 'user' && msgs[i].turn && msgs[i].turn.object) { obj = msgs[i].turn.object; break } }
      obj = obj || { kind: 'project' }
      const now = new Date()
      const pad = n => String(n).padStart(2, '0')
      const stamp = `${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`
      const title = buildAssistantAnswerNoteTitle(obj, stamp)
      const content = formatAssistantAnswerNoteContent(q, msg.content)
      try {
        const r = await createNoteRequest(pid, {
          title, content, kind: 'ai-chat', tags: [AI_CHAT_NOTE_TAG],
          source: { kind: 'ai-chat', scope: { mode: 'workspace', range: obj.kind }, contextRefs: [], model: (msg.model && msg.model.model) || (S.ui.model && S.ui.model.model) || '', savedAt: now.toISOString() },
        })
        if (!sameProject()) return
        if (r && r.note) {
          addNoteSummary(r.note)
          toast(tr('awsp.savedAsNoteInbox'))
        }
      } catch (e) { if (sameProject()) toast(tr('awsp.saveAsNoteFailed') + ((e && e.message) || String(e)), 'err') }
    }

    /** 长回答（≥1200 字）在顶部也给一份「复制」：读到一半想复用，不用滚到底。 */
    const ASSISTANT_V2_LONG_ANSWER = 1200

    function assistantV2RenderMessage(msg, turnRefs, opts = {}) {
      const isUser = msg.role === 'user'
      const editable = !!(opts && opts.editable)
      const onEdit = opts && typeof opts.onEdit === 'function' ? opts.onEdit : null
      const onDelete = opts && typeof opts.onDelete === 'function' ? opts.onDelete : null
      const object = msg.turn && msg.turn.object
      const body = []
      // B1-4：不再渲染每条消息的「谁」行；用户气泡的本次对象进 title，助手的模型 / 时间进操作按钮 title
      if (msg.error) body.push(h('div', { class: 'wd-aw-msg-error' }, msg.error))
      // 回答上方：可折叠的「思考与读取过程」（系统记录的真实读取 / 搜索操作，不是原始思维链）
      if (!isUser && Array.isArray(msg.trace) && msg.trace.length) {
        const tn = assistantV2TraceNode(msg.trace, { refs: Array.isArray(msg.refs) && msg.refs.length ? msg.refs : turnRefs })
        if (tn) body.push(tn)
      }
      // 旧版延伸阅读（历史消息兼容）：续读回答带「续读」小标签 + 可展开的已读说明
      if (!isUser && msg.origin === 'read') body.push(h('div', { class: 'wd-aw-readtag', dataset: { awReadTag: '1' }, title: tr('awsp.legacyDemandFollowUpAnswer') }, tr('awsp.followUpLegacyDemandReading')))
      if (!isUser && msg.origin === 'read') { const rs = assistantV2ReadStatus(msg); if (rs) body.push(rs) }
      // B3：消息操作行——助手回答：复制 / 存笔记；对话详情（editable）里用户与助手消息都可 编辑 / 删除
      const metaBits = []
      if (msg.editedAt) metaBits.push(String(tr('awsp.edited')) + ' ' + (fmtTime(msg.editedAt)))
      if (msg.model && msg.model.model) metaBits.push(String(msg.model.model))
      if (msg.at) metaBits.push(fmtTime(msg.at))
      const meta = metaBits.filter(Boolean).join(' · ')
      const longAnswer = !isUser && !msg.error && String(msg.content || '').length >= ASSISTANT_V2_LONG_ANSWER
      const makeActionBtn = (cls, dataset, title, icon, text, onClick) => h('button', {
        class: cls, type: 'button', dataset, title, onClick,
      },
        ic(icon, 12),
        h('span', null, text))
      if (longAnswer) body.push(h('div', { class: 'wd-aw-msg-help' },
        makeActionBtn('wd-aw-msg-act', { awCopyTop: '1' }, String(tr('awsp.copyThisAnswer')) + (meta ? ' · ' + meta : ''), 'copy', String(tr('awsp.copy')), () => assistantV2CopyMessage(msg))))
      // 助手消息带本轮实际读到的 refs；旧消息取同一轮 user 的 refs
      if (msg.content) body.push(assistantV2MessageTextNode(msg, isUser, Array.isArray(msg.refs) ? msg.refs : turnRefs))
      const showActions = editable || (!isUser && msg.content && !msg.error)
      if (showActions && String(msg.content || '').trim()) {
        const actions = [makeActionBtn('wd-aw-msg-act', { awCopy: '1' }, String(tr('awsp.copyThisMessage')) + (meta ? ' · ' + meta : ''), 'copy', String(tr('awsp.copy')), () => assistantV2CopyMessage(msg))]
        if (!isUser && !msg.error) actions.push(makeActionBtn('wd-aw-msg-act', { awSaveNote: '1' }, String(tr('awsp.saveThisAnswerAsChat')) + (meta ? ' · ' + meta : ''), 'note', String(tr('awsp.saveNote')), () => assistantV2SaveMessageAsNote(msg, opts && opts.session)))
        if (editable && onEdit) actions.push(makeActionBtn('wd-aw-msg-act', { awMsgEdit: msg.id || '' }, String(tr('awsp.editThisMessageBody')) + (meta ? ' · ' + meta : ''), 'pen', String(tr('review.edit')), () => onEdit(msg)))
        if (editable && onDelete) actions.push(makeActionBtn('wd-aw-msg-act is-danger', { awMsgDelete: msg.id || '' }, String(tr('awsp.deleteThisMessage')) + (meta ? ' · ' + meta : ''), 'trash', String(tr('lib.material.delete')), () => onDelete(msg)))
        body.push(h('div', { class: 'wd-aw-msg-actions' }, ...actions))
      }
      const title = isUser && object ? String(tr('awsp.thisTurnSObject', { label: assistantV2ObjectLabel(object) })) : (meta || undefined)
      return h('div', { class: 'wd-aw-msg ' + (isUser ? 'is-user' : 'is-assistant') + (msg.error ? ' is-error' : '') + (msg.editedAt ? ' is-edited' : ''), dataset: { awMsg: msg.id || '' }, title }, ...body)
    }

    /* ── B2-2 / 批次 3 #1：延伸阅读（默认自动读取项目内材料并续读；关掉开关或自动读取失败时退回「阅读申请」确认卡） ── */

    /** 续读回答下的轻状态：一行「已按需读取：… · 只读 · 共 N 字（上限 8000）」，可展开逐条看来源 / 位置 / 字数。 */
    function assistantV2ReadStatus(msg) {
      const refs = Array.isArray(msg && msg.refs) ? msg.refs.filter(r => r && r.origin === 'read') : []
      if (!refs.length) return null
      const kindOf = r => assistantV2ReadKindLabel(r.sourceType)
      const titleOf = r => String(r.title || r.sourceId || tr('export.untitled')).replace(/\s+/g, ' ').trim()
      const brief = refs.slice(0, 3).map(r => {
        const t = titleOf(r); const short = t.length > 22 ? t.slice(0, 22) + '…' : t
        return tr('awsp.readBriefItem', { kind: kindOf(r), title: short, locator: r.locator ? ' ' + String(r.locator).replace(/\s+/g, ' ').slice(0, 24) : '' })
      }).join(tr('lib.ref.listSep')) + (refs.length > 3 ? tr('awsp.readMoreSourcesSuffix', { n: refs.length }) : '')
      const charsOf = r => Number(r.chars) || String(r.excerpt || '').length
      const total = refs.reduce((a, r) => a + charsOf(r), 0)
      const rows = refs.map((r, i) => h('div', { class: 'wd-aw-reads-row', dataset: { awReadsRow: String(i) } },
        h('span', { class: 'wd-aw-ref-kind' }, kindOf(r)),
        h('span', { class: 'wd-aw-reads-title' }, titleOf(r)),
        h('span', { class: 'wd-aw-reads-meta' }, tr('awsp.readRowMeta', { locator: r.locator ? String(r.locator).replace(/\s+/g, ' ').slice(0, 30) + ' · ' : '', chars: charsOf(r), truncated: r.truncated ? tr('awsp.truncatedHeadOnlySuffix') : '' })),
      ))
      return h('details', { class: 'wd-aw-readstatus', dataset: { awReadStatus: '1' } },
        h('summary', { class: 'wd-aw-readstatus-sum', title: tr('awsp.expandSeeWhatMaterialsWere') },
          tr('awsp.readStatusSummaryLine', { brief, total })),
        h('div', { class: 'wd-aw-readstatus-list' }, ...rows),
      )
    }

    function assistantV2BusyText() {
      if (assistantV2State.busy === 'prepare') return tr('awsp.preparingContext')
      if (assistantV2State.busy === 'send') return tr('awsp.assistantIsAnswering')
      if (assistantV2State.busy === 'read') return tr('awsp.readingRequestedMaterialsContinuing')
      if (assistantV2State.busy === 'section') return tr('awsp.checkingThisSection')
      if (assistantV2State.busy === 'outline') return tr('awsp.checkingOutline')
      if (assistantV2State.busy === 'manuscript') return tr('awsp.scanningReviewingSectionSection')
      if (assistantV2State.busy === 'plan') return tr('awsp.generatingSectionPlan')
      if (assistantV2State.busy === 'evidence') return tr('awsp.savingEvidenceTable')
      if (assistantV2State.busy === 'review') return tr('awsp.recordingReviewDecisions')
      if (assistantV2State.busy === 'revise') return tr('awsp.generatingRewriteProposal')
      if (assistantV2State.busy === 'proposal') return tr('awsp.preparingWriteProposal')
      if (assistantV2State.busy === 'writeback') return tr('awsp.writingCreatingVersionSnapshot')
      if (assistantV2State.busy === 'undo') return tr('awsp.undoingRestoringVersion')
      if (assistantV2State.busy === 'response') return tr('awsp.draftingReviewerResponse')
      if (assistantV2State.busy === 'session') return tr('awsp.syncingChat')
      return ''
    }

    const ASSISTANT_V2_STEP_TASKS = {
      inbox: ['gap', 'framework', 'reviewer-response', 'web-search'],
      organize: ['outline', 'plan', 'gap', 'framework'],
      draft: ['section', 'plan', 'reviewer-response'],
      body: ['manuscript', 'reviewer-response', 'web-search'],
    }
    const ASSISTANT_V2_STEP_SUGGESTION_KEYS = {
      inbox: ['awsp.sugInbox1', 'awsp.sugInbox2'],
      organize: ['awsp.sugOrganize1', 'awsp.sugOrganize2'],
      draft: ['awsp.sugDraft1', 'awsp.sugDraft2'],
      body: ['awsp.sugBody1', 'awsp.sugBody2'],
    }

    function assistantV2ReadKindLabel(t) {
      const map = {
        chapter: tr('awsp.readKindChapter'), plan: tr('awsp.readKindPlan'), note: tr('awsp.refKindNote'),
        annotation: tr('awsp.refKindAnnotation'), ref: tr('awsp.refKindRef'),
        refFulltext: tr('awsp.readKindRefFulltext'), fileChunk: tr('awsp.readKindFileChunk'),
      }
      return map[t] || t || tr('awsp.readKindMaterial')
    }

    /** 全部任务清单（按当前步骤排序，主任务 = 步骤顺序里可用的前两项）。 */
    function assistantV2TaskList(object) {
      const busy = !!assistantV2State.busy
      const cid = assistantV2ObjectChapterId(object)
      const all = []
      if (cid) all.push({ id: 'section', label: tr('awsp.checkThisSection'), onClick: () => assistantV2RunReport('section'), disabled: busy })
      if (flattenOutline(S.data.outline || []).length) all.push({ id: 'outline', label: tr('awsp.checkOutline'), onClick: () => assistantV2RunReport('outline'), disabled: busy })
      if (flattenOutline(S.data.outline || []).some(x => String(x.node.draft || '').trim())) all.push({ id: 'manuscript', label: tr('ai.aiReview'), onClick: () => assistantV2RunReport('manuscript'), disabled: busy })
      if (cid) all.push({ id: 'plan', label: tr('awsp.aiPlan'), onClick: () => assistantV2RunPlan(), disabled: busy })
      all.push({ id: 'reviewer-response', label: tr('awsp.artTypeResponse'), onClick: () => assistantV2OpenReviewerResponseDialog(), disabled: busy })
      all.push({ id: 'gap', label: tr('awsp.artTypeGap'), onClick: () => assistantV2ResearchPrompt('gap'), disabled: busy })
      all.push({ id: 'framework', label: tr('awsp.theoryComparison'), onClick: () => assistantV2ResearchPrompt('framework'), disabled: busy })
      all.push({ id: 'web-search', label: tr('awsp.externalWebSearch'), onClick: () => assistantV2OpenWebSearchDialog(), disabled: busy })
      const step = currentSeg()
      const order = ASSISTANT_V2_STEP_TASKS[step] || []
      const stepOrdered = all.filter(t => order.includes(t.id)).sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))
      const primaryIds = new Set(stepOrdered.slice(0, 2).map(t => t.id))
      const ordered = [...stepOrdered, ...all.filter(t => !order.includes(t.id))]
      return ordered.map(t => ({ ...t, primary: primaryIds.has(t.id) }))
    }

    /** 任务收进输入框左下的「✦ 任务 ▾」按钮：点开是浮层菜单，主任务在前（不再常驻占一整行）。 */
    function assistantV2TaskMenuButton(session, object) {
      if (!session) return null
      const tasks = assistantV2TaskList(object)
      if (!tasks.length) return null
      const open = !!assistantV2State.taskMenuOpen
      const wrap = h('div', { class: 'wd-aw-taskmenu-wrap' },
        h('button', {
          class: 'wd-aw-tasktoggle' + (open ? ' is-open' : ''), type: 'button', dataset: { awTaskToggle: '1' },
          'aria-haspopup': 'menu', 'aria-expanded': open ? 'true' : 'false', title: tr('awsp.assistantTasksThisStep'),
          onClick: () => { assistantV2State.taskMenuOpen = !assistantV2State.taskMenuOpen; render() },
        }, ic('spark', 12), h('span', null, tr('awsp.task')), h('span', { class: 'wd-aw-caret', 'aria-hidden': 'true' }, '▾')),
      )
      if (open) {
        wrap.appendChild(h('div', { class: 'wd-aw-taskmenu', role: 'menu', 'aria-label': tr('awsp.assistantTasksThisStep'), dataset: { awTasks: '1' } },
          ...tasks.map(t => h('button', {
            class: 'wd-aw-task' + (t.primary ? ' is-primary' : ''), type: 'button', role: 'menuitem',
            dataset: { awTask: t.id }, disabled: t.disabled,
            onClick: () => { assistantV2State.taskMenuOpen = false; t.onClick() },
          }, t.label)),
        ))
      }
      return wrap
    }

    /** 空会话时的步骤化提问示例：点一下填入输入框，可再编辑。 */
    function assistantV2SuggestionButtons() {
      const step = currentSeg()
      const list = (ASSISTANT_V2_STEP_SUGGESTION_KEYS[step] || []).map(k => tr(k))
      return list.map((text, i) => h('button', {
        class: 'wd-aw-suggest', type: 'button', dataset: { awSuggest: String(i) },
        onClick: () => {
          assistantV2State.draft = text
          render()
          setTimeout(() => { try { const inp = rootEl && rootEl.querySelector('[data-aw-input]'); if (inp) inp.focus() } catch { /* ignore */ } }, 20)
        },
      }, h('span', { class: 'wd-aw-suggest-t' }, text), h('span', { class: 'wd-aw-suggest-arrow', 'aria-hidden': 'true' }, ic('right', 12))))
    }

    /**
     * 助手面板的列表挂载（停靠 / 覆盖层 / 全屏工作台三种形态共用）：
     * 滚动监听只接一次；定位排进微任务 —— 在浏览器绘制前完成，整树重绘后不会先闪到顶部再跳回底部。
     */
    function assistantV2WireListScroll() {
      const run = () => {
        try {
          const list = assistantV2ListEl()
          if (!list) return
          if (!list.dataset.awScrollWired) {
            list.dataset.awScrollWired = '1'
            list.addEventListener('scroll', () => assistantV2OnListScroll(list), { passive: true })
            assistantV2WireListGesture(list)
          }
          assistantV2PositionList(list)
        } catch { /* ignore */ }
      }
      if (typeof queueMicrotask === 'function') queueMicrotask(run)
      else setTimeout(run, 0)
    }

    /** 助手工作区的面板主体：头部 / 上下文 / 消息 / 参考 / 任务 / 输入。 */
