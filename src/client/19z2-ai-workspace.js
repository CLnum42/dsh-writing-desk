    function assistantV2WebSearchDetail(payload) {
      const results = Array.isArray(payload.results) ? payload.results : []
      return h('div', { class: 'wd-aw-web-search', dataset: { awWebSearchDetail: '1' } },
        h('div', { class: 'wd-aw-muted' }, tr('awsp.webSearchQueryNote', { query: String(payload.query || '').slice(0, 200) })),
        results.length ? h('ol', { class: 'wd-aw-research-points' }, ...results.map(it => h('li', null,
          h('b', null, String(it.title || '').slice(0, 240)),
          h('div', { class: 'wd-aw-muted' }, String(it.url || '').slice(0, 500)),
          it.snippet ? h('div', null, String(it.snippet).slice(0, 400)) : null,
        ))) : h('div', { class: 'wd-aw-muted' }, tr('awsp.noWebLeads')),
      )
    }

    function assistantV2ResearchPoints(text) {
      return String(text || '').split(/\r?\n/).map(s => s.replace(/^\s*(?:[-*·•]|\d+[.)、])\s*/, '').trim()).filter(s => s.length >= 4).slice(0, 40)
    }

    function assistantV2ResearchPrompt(kind) {
      const prompts = {
        gap: tr('awsp.basedActualReferencesUsedThis'),
        framework: tr('awsp.basedActualReferencesUsedThis2'),
      }
      const text = prompts[kind]
      if (!text) return
      assistantV2State.researchKind = kind
      assistantV2State.draft = text
      assistantV2State.notice = kind === 'gap'
        ? tr('awsp.addedResearchGapQuestionInput')
        : tr('awsp.addedTheoreticalFrameworkComparisonQuestion')
      render()
      setTimeout(() => { try { const el = rootEl && rootEl.querySelector('[data-aw-input]'); if (el) el.focus({ preventScroll: true }) } catch { /* ignore */ } }, 30)
    }

    function assistantV2RecheckReview(art) {
      if (assistantV2State.busy || !art || !art.payload) return
      const kind = art.payload.kind
      if (kind === 'section_audit') return assistantV2RunReport('section', { chapterId: art.payload.chapterId || '', recheckOf: art.id })
      if (kind === 'outline_audit') return assistantV2RunReport('outline', { recheckOf: art.id })
      if (kind === 'manuscript_audit') return assistantV2RunReport('manuscript', { recheckOf: art.id })
      toast(tr('awsp.thisArtifactIsNotReview'), 'warn')
    }

    async function assistantV2SetReviewItem(art, item, status) {
      const st = assistantV2State
      if (st.busy || !st.workspace || !art || !item || !S.data.project) return
      const pid = S.data.project.id
      const baseRevision = st.workspace.revision
      const sameProject = () => !!(S.data.project && S.data.project.id === pid && assistantV2State.projectId === pid)
      st.busy = 'review'; st.error = ''; st.notice = ''
      render()
      try {
        const r = await assistantReviewItemRequest(pid, art.id, { itemId: item.id, status, baseRevision })
        if (!sameProject()) return false
        st.workspace = r.workspace
        st.notice = status === 'accepted' ? tr('awsp.reviewItemMarkedAcceptedBody')
          : status === 'rejected' ? tr('awsp.reviewItemMarkedIgnored') : tr('awsp.reviewItemRestoredPending')
      } catch (e) {
        if (!sameProject()) return false
        st.error = (e && e.message) || String(e)
        toast(tr('awsp.failedUpdateReviewItem') + st.error, 'err')
      } finally {
        if (sameProject() && st.busy === 'review') {
          st.busy = ''
          render()
        }
      }
    }

    function assistantV2TextAnchor(draft, start, end) {
      return buildTextAnchorValue(draft, start, end)
    }

    async function assistantV2MakeRevisionProposal(art, issueIndex) {
      const st = assistantV2State
      if (st.busy || !st.workspace || !art || !S.data.project) return
      if (!art.payload || art.payload.kind !== 'section_audit') { toast(tr('awsp.onlyThisSectionCheckItems'), 'warn'); return }
      const issue = (art.payload.issues || [])[issueIndex]
      if (!issue || !issue.quote || !Number.isInteger(issue.start) || !Number.isInteger(issue.end)) { toast(tr('awsp.thisReviewItemHasNo'), 'warn'); return }
      const chapterId = art.payload.chapterId || ''
      const hit = assistantV2ChapterHit(chapterId)
      if (!hit) { toast(tr('awsp.sectionThisTextNoLonger'), 'warn'); return }
      const draft = String(hit.node.draft || '')
      if (draft.slice(issue.start, issue.end) !== issue.quote) {
        toast(tr('awsp.textHasChangedRecheckBefore'), 'warn'); return
      }
      if (!requireModel()) return
      const pid = S.data.project.id
      const baseRevision = st.workspace.revision
      const sameProject = () => !!(S.data.project && S.data.project.id === pid && assistantV2State.projectId === pid)
      const model = S.ui.model || {}
      st.busy = 'revise'; st.error = ''; st.notice = ''
      render()
      try {
        let session = assistantV2ActiveSession()
        if (!session) session = await assistantV2EnsureServerSession()
        if (!sameProject()) return false
        if (!session) throw new Error(tr('awsp.noAssistantSessionAvailable'))
        const r = await reviseRequest(pid, {
            selection: issue.quote, instruction: issue.suggestion || issue.problem || AI_ISSUE_REWRITE_FALLBACK_INSTRUCTION,
            chapterTitle: hit.node.title || '', contextBefore: draft.slice(Math.max(0, issue.start - 60), issue.start),
            contextAfter: draft.slice(issue.end, issue.end + 60), provider: model.provider, model: model.model, stream: false,
        })
        if (!sameProject()) return false
        const after = String(r && r.text || '').trim()
        if (!after) throw new Error(tr('awsp.modelReturnedNoRewriteText'))
        const anchor = assistantV2TextAnchor(draft, issue.start, issue.end)
        if (!anchor) throw new Error(tr('awsp.sentenceAnchorIsStaleRecheck'))
        const created = await createAssistantArtifactRequest(pid, {
            sessionId: session.id, type: 'revision_proposal', title: buildAssistantRevisionArtifactTitle(issue.quote),
            base: { kind: 'text_revision', fingerprint: chapterHash(hit.node), chapterId },
            payload: { kind: 'text_revision', chapterId, chapterTitle: hit.node.title || '', sourceArtifactId: art.id, sourceIssueIndex: issueIndex },
            items: [{
              id: 'rw_1', status: 'pending', before: issue.quote, after: after.slice(0, 12000),
              reason: issue.suggestion || issue.problem || '', target: { documentType: 'chapterDraft', documentId: chapterId, anchor },
            }],
            baseRevision,
        })
        if (!sameProject()) return false
        st.workspace = created.workspace
        st.expandedArtifactId = created.artifact && created.artifact.id || ''
        st.notice = tr('awsp.rewriteProposalGeneratedBodyNot')
      } catch (e) {
        if (!sameProject()) return false
        st.error = (e && e.message) || String(e)
        toast(tr('awsp.failedGenerateRewriteProposal') + st.error, 'err')
      } finally {
        if (sameProject() && st.busy === 'revise') {
          st.busy = ''
          render()
        }
      }
    }

    async function assistantV2MakePlanProposal(art) {
      const st = assistantV2State
      if (st.busy || !st.workspace || !art || !S.data.project) return
      if (!art.payload || art.payload.kind !== 'chapter_plan') return
      const pid = S.data.project.id
      const baseRevision = st.workspace.revision
      const sameProject = () => !!(S.data.project && S.data.project.id === pid && assistantV2State.projectId === pid)
      const chapterId = art.payload.chapterId || ''
      const hit = assistantV2ChapterHit(chapterId)
      const after = String(art.payload.text || '').trim()
      if (!hit) { toast(tr('board.targetSectionNoLongerExists'), 'warn'); return }
      if (!after) { toast(tr('awsp.thisPlanResultHasNo'), 'warn'); return }
      const before = assistantV2PlanText(hit.node)
      const baseHash = draftFingerprint(before)
      st.busy = 'proposal'; st.error = ''; st.notice = ''
      render()
      try {
        let session = assistantV2ActiveSession()
        if (!session) session = await assistantV2EnsureServerSession()
        if (!sameProject()) return false
        if (!session) throw new Error(tr('awsp.noAssistantSessionAvailable'))
        const created = await createAssistantArtifactRequest(pid, {
            sessionId: session.id, type: 'revision_proposal', title: buildAssistantPlanWriteArtifactTitle(hit.node.title),
            base: { kind: 'plan_append', fingerprint: baseHash, chapterId },
            payload: { kind: 'plan_append', chapterId, chapterTitle: hit.node.title || '', sourceArtifactId: art.id },
            items: [{
              id: 'pw_1', status: 'pending', before: before.slice(0, 12000), after: after.slice(0, 12000),
              reason: tr('awsp.appendAIPlanEndCurrent'),
              target: { documentType: 'chapterPlan', documentId: chapterId, anchor: { mode: 'append', baseHash } },
            }],
            baseRevision,
        })
        if (!sameProject()) return false
        st.workspace = created.workspace
        st.expandedArtifactId = created.artifact && created.artifact.id || ''
        st.notice = tr('awsp.planWriteProposalGeneratedAppend')
      } catch (e) {
        if (!sameProject()) return false
        st.error = (e && e.message) || String(e)
        toast(tr('awsp.failedGeneratePlanWriteProposal') + st.error, 'err')
      } finally {
        if (sameProject() && st.busy === 'proposal') {
          st.busy = ''
          render()
        }
      }
    }

/** 成果卡「应用 / 撤销写回」共用骨架：二次确认 → 置忙 → 请求 → 回写大纲与章节 → 结果提示。 */
async function runArtifactMutation({ busy, confirm, requestId, artifactId, call, notice, failPrefix }) {
  const st = assistantV2State
  if (!S.data.project) return
  const pid = S.data.project.id
  const sameProject = () => !!(S.data.project && S.data.project.id === pid && assistantV2State.projectId === pid)
  const ok = await confirmDialog(confirm)
  if (!ok || !sameProject()) return
  // 应用 / 撤销会整份替换大纲：先把待保存的本地修改落盘，保存失败就中止，避免覆盖未保存内容
  let saved = true
  try { saved = await flushSave() } catch { saved = false }
  if (!sameProject()) return
  if (!saved) {
    st.error = tr('awsp.currentChangesNotSavedYet')
    toast(st.error, 'err')
    render()
    return
  }
  st.busy = busy; st.error = ''; st.notice = ''
  render()
  try {
    const r = await call(requestId)
    if (!sameProject()) return false
    st.workspace = r.workspace
    if (Array.isArray(r.chapters)) {
      // 服务端返回的大纲会替换本地节点对象：先释放正在编辑的富文本实例，重绘后按新节点重新挂载，
      // 否则界面仍显示旧正文，之后输入会写进旧节点对象而被当成「无改动」丢弃
      releaseLiveRichChapterEditors()
      setOutlineData(r.chapters)
    }
    if (typeof r.outlineRevision === 'number') S.data.outlineRevision = r.outlineRevision
    markOutlineSynced()
    refreshChapterView()
    st.expandedArtifactId = artifactId
    st.notice = notice
  } catch (e) {
    if (!sameProject()) return false
    st.error = (e && e.message) || String(e)
    toast(failPrefix + st.error, 'err')
  } finally {
    if (sameProject() && st.busy === busy) {
      st.busy = ''
      render()
    }
  }
}

    async function assistantV2ApplyArtifact(art, itemIds) {
      const st = assistantV2State
      if (st.busy || !st.workspace || !art || !S.data.project) return
      const all = Array.isArray(art.items) ? art.items : []
      const requested = Array.isArray(itemIds) ? itemIds : all.filter(i => i.status === 'pending' || i.status === 'accepted').map(i => i.id)
      if (!requested.length) { toast(tr('awsp.noItemsApply'), 'warn'); return }
      const chapterId = art.payload && art.payload.chapterId
      const title = ((assistantV2ChapterHit(chapterId) || {}).node || {}).title || tr('awsp.targetSection')
      const isPlan = art.payload && art.payload.kind === 'plan_append'
      const requestId = `wb-apply:${art.id}:${art.version || 1}:${requested.slice().sort().join(',')}`
      return runArtifactMutation({
        busy: 'writeback',
        confirm: {
          title: tr('awsp.applyRevisionProposal'),
          message: tr('awsp.applyRevisionConfirmMessage', { n: requested.length, kind: isPlan ? tr('awsp.planAppendNoun') : tr('awsp.bodyEditNoun'), title }),
          confirmText: isPlan ? tr('awsp.writePlan') : tr('awsp.writeBody'),
        },
        requestId,
        artifactId: art.id,
        call: id => applyAssistantArtifactRequest(S.data.project.id, art.id, { requestId: id, itemIds: requested, baseRevision: assistantV2State.workspace.revision }),
        notice: tr('awsp.appliedEditsNotice', { n: requested.length, target: isPlan ? tr('awsp.chapterPlanTarget') : tr('awsp.bodyTextTarget') }),
        failPrefix: tr('awsp.failedApplyRevisionProposal'),
      })
    }

    async function assistantV2UndoArtifact(art) {
      const st = assistantV2State
      if (st.busy || !st.workspace || !art || !S.data.project) return
      const undo = art.payload && art.payload.undo
      if (!undo || !undo.versionId || undo.undoneAt) return
      const chapterId = art.payload && art.payload.chapterId
      const title = ((assistantV2ChapterHit(chapterId) || {}).node || {}).title || tr('awsp.targetSection')
      const requestId = `wb-undo:${art.id}:${art.version || 1}`
      return runArtifactMutation({
        busy: 'undo',
        confirm: {
          title: tr('awsp.undoAIWriteBack'),
          message: tr('awsp.undoRevisionConfirmMessage', { version: undo.versionId, title }),
          confirmText: tr('awsp.undoApply'),
        },
        requestId,
        artifactId: art.id,
        call: id => undoAssistantArtifactRequest(S.data.project.id, art.id, { requestId: id, baseRevision: assistantV2State.workspace.revision }),
        notice: tr('awsp.writeBackUndoneRestoredPre'),
        failPrefix: tr('version.undoFailed'),
      })
    }

    async function assistantV2RunPlan() {
      const st = assistantV2State
      if (!st.workspace || st.busy || !S.data.project) return
      if (!requireModel()) return
      const object = assistantV2CurrentObject()
      const chapterId = assistantV2ObjectChapterId(object)
      if (!chapterId) { toast(tr('awsp.selectSectionBeforeGeneratingSection'), 'warn'); return }
      const hit = assistantV2ChapterHit(chapterId)
      const pid = S.data.project.id
      const baseRevision = st.workspace.revision
      const sameProject = () => !!(S.data.project && S.data.project.id === pid && assistantV2State.projectId === pid)
      const model = S.ui.model || {}
      st.busy = 'plan'; st.error = ''; st.notice = ''
      render()
      try {
        let session = assistantV2ActiveSession()
        if (!session) session = await assistantV2EnsureServerSession()
        if (!sameProject()) return false
        if (!session) throw new Error(tr('awsp.noAssistantSessionAvailable'))
        const r = await planChapterRequest(pid, chapterId, { provider: model.provider, model: model.model })
        if (!sameProject()) return false
        const text = String(r && r.text || '')
        if (!text.trim()) throw new Error(tr('awsp.modelReturnedNoUsablePlan'))
        const title = buildAssistantSectionPlanArtifactTitle(hit ? hit.node.title : '', Boolean(hit))
        const created = await createAssistantArtifactRequest(pid, {
            sessionId: session.id, type: 'structure_proposal', title,
            payload: { kind: 'chapter_plan', chapterId, chapterTitle: hit ? (hit.node.title || '') : '', text: text.slice(0, 100000), wordCount: r.wordCount || 0, context: r.context || {}, model: r.model || '', generatedAt: r.generatedAt || '' },
            baseRevision,
        })
        if (!sameProject()) return false
        st.workspace = created.workspace
        st.expandedArtifactId = created.artifact && created.artifact.id || ''
        st.notice = tr('awsp.structurePlanGeneratedNotice', { title })
      } catch (e) {
        if (!sameProject()) return false
        st.error = (e && e.message) || String(e)
        toast(tr('awsp.aiPlanGenerationFailed') + st.error, 'err')
      } finally {
        if (sameProject() && st.busy === 'plan') {
          st.busy = ''
          render()
        }
      }
    }

    /** 每次回执的可见编号：included 才编号，与回答正文里的 [R#] 一致（citeIndex 优先，旧数据按顺序回退）。 */
    function assistantV2RefCiteNumbers(refs) {
      let n = 0
      return (Array.isArray(refs) ? refs : []).map(r => {
        if (!r || r.included !== true) return 0
        const explicit = Math.floor(Number(r.citeIndex))
        n = explicit >= 1 ? explicit : n + 1
        return n
      })
    }
    function assistantV2RefNode(ref, citeNo) {
      const omitted = ref && ref.included === false
      const pinnedOrigin = !!ref && ref.origin === 'pin'
      const canLocate = ref && ['chapter', 'plan', 'outline', 'note', 'annotation', 'ref', 'refFulltext'].includes(ref.sourceType)
      // 右槽可开卡片时：笔记 / 批注 / 文献 / 正文 / 对话都可点开卡片；无右槽时仍只给模态可预览的类型加链接
      const previewable = ref && (assistantRefCardSupports(ref) && assistantCardSurface() ? true : materialPeekPreviewable(ref))
      const titleText = (ref && (ref.title || ref.sourceId)) || tr('awsp.untitledSource')
      const titleNode = previewable
        ? h('button', {
            class: 'wd-aw-ref-title is-link', type: 'button', dataset: { awRefOpen: '1' }, title: tr('awsp.openThisCitationRightPane'),
            onClick: e => { if (e && e.stopPropagation) e.stopPropagation(); assistantV2OpenRefPreview(ref, e && e.currentTarget) },
          }, titleText)
        : h('span', { class: 'wd-aw-ref-title' }, titleText)
      const session = assistantV2ActiveSession()
      const pinCandidate = !omitted ? assistantV2PinFromRef(ref) : null
      const pinnedNow = pinnedOrigin || (pinCandidate && assistantV2PinList(session).some(p => assistantV2PinKey(p) === assistantV2PinKey(pinCandidate)))
      const locText = assistantRefLocLabel(ref.locator)
      const metaText = `${locText ? `${locText} · ` : ''}${omitted ? `未发送 · ${assistantV2OmitLabel(ref.omitReason)}` : `${ref.chars || 0} 字 · 已送入`}${ref.truncated && !omitted ? `（共 ${Number(ref.sourceChars) || '?'} 字，仅送前 ${ref.chars || 0} 字）` : ''}`
      return h('div', { class: 'wd-aw-ref' + (omitted ? ' is-omitted' : ''), dataset: { awRef: '1' } },
        h('div', { class: 'wd-aw-ref-line' },
          citeNo ? h('span', { class: 'wd-aw-cite wd-aw-ref-cite', dataset: { awRefCite: '1' } }, 'R' + citeNo) : null,
          h('span', { class: 'wd-aw-ref-kind' }, assistantV2RefKindLabel(ref.sourceType)),
          titleNode,
          ...assistantContextBadgeNodes({ ocrNoise: !!ref.ocrNoise, duplicateRef: !!ref.duplicateRef }),
        ),
        h('div', { class: 'wd-aw-ref-foot' },
          h('span', { class: 'wd-aw-ref-meta' }, metaText),
          pinnedOrigin ? h('span', { class: 'wd-aw-ref-pinmark', dataset: { awRefPinned: '1' }, title: tr('awsp.pinnedAuthorSentFirstEvery') }, tr('awsp.pin')) : null,
          !omitted && !pinnedNow ? h('button', {
            class: 'wd-aw-ref-pin', type: 'button', dataset: { awRefPin: '1' }, title: tr('awsp.pinPrioritizeThisReferenceEvery'),
            onClick: e => { if (e && e.stopPropagation) e.stopPropagation(); assistantV2AddPins(session, [ref]) },
          }, tr('awsp.pin')) : null,
          canLocate ? h('button', {
            class: 'wd-aw-ref-locate', type: 'button', dataset: { awRefLocate: '1' }, title: tr('awsp.locateCorrespondingSource'),
            onClick: e => { if (e && e.stopPropagation) e.stopPropagation(); assistantV2LocateReference(ref) },
          }, tr('awsp.locateOriginal')) : null,
        ),
        h('div', { class: 'wd-aw-ref-ex' }, (() => { const t = assistantRefExcerptDisplay(ref); return t.slice(0, 180) + (t.length > 180 ? '…' : '') })()),
      )
    }

    function assistantV2RefOffsets(ref) {
      const m = String(ref && ref.locator || '').match(/(\d+)\s*[–-]\s*(\d+)/)
      if (!m) return null
      const start = Number(m[1])
      const end = Number(m[2])
      return Number.isFinite(start) && Number.isFinite(end) && end > start ? { start, end } : null
    }

    /** R4「定位」：关掉侧层，回到笔记 / 文献 / 文件 / 章节原文；章节能用 locator 恢复选区。 */
    async function assistantV2LocateReference(ref) {
      if (!ref || !S.data.project) return
      const pid = S.data.project.id
      const gone = () => !S.data.project || S.data.project.id !== pid
      // 宽屏停靠（挤占式右栏）时不关闭助手：跳过去仍能继续看对话；只有覆盖层（窄屏 / 专注）才收起
      if (!assistantV2DockedRail()) {
        assistantV2State.open = false
        render()
      }
      try {
        if (ref.sourceType === 'note' || ref.sourceType === 'annotation') {
          const card = ref.sourceType === 'annotation' ? annoCardById(String(ref.sourceId || '')) : null   // 旧批注引用按 legacyNoteId 反查所属批注笔记并锚定
          if (card && card.bookId) { if (S.ui.mode !== 'library') setSeg('inbox'); await openLibDetail('note', card.bookId, { anchor: card.id }) } else await openNoteModal(ref.sourceId)
          if (gone()) return; return
        }
        if (ref.sourceType === 'ref') {
          if (S.ui.mode !== 'library') setSeg('inbox')
          await openLibDetail('ref', ref.sourceId)
          if (gone()) return
          return
        }
        if (ref.sourceType === 'refFulltext') {
          // 批次 5 #10：旧版文献全文参考（sourceId 是附件 key）降级为对应文献的题录详情
          const attKey = String(ref.sourceId || '')
          const hitRef = (S.data.refs || []).find(r => r && (
            String(r.pdfKey || '') === attKey
            || (Array.isArray(r.attachmentKeys) && r.attachmentKeys.some(x => String(x) === attKey))
            || (Array.isArray(r.attachments) && r.attachments.some(a => a && String(a.key || '') === attKey))
          ))
          if (!hitRef) { toast(tr('awsp.referenceThisLegacyFullText'), 'warn'); return }
          if (S.ui.mode !== 'library') setSeg('inbox')
          await openLibDetail('ref', hitRef.key)
          if (gone()) return
          return
        }
        if (ref.sourceType === 'fileChunk') {
          toast(tr('awsp.filesFeatureHasBeenRemoved'), 'warn')
          return
        }
        const hit = flattenOutline(S.data.outline || []).find(x => x && x.node && x.node.id === ref.sourceId)
        if (!hit) { toast(tr('awsp.originalTextThisReferenceNo'), 'warn'); return }
        if (ref.sourceType === 'chapter') {
          // 正文引用：跳到这一节，并在富文本里真正选中引用片段（旧实现只设 transient.sel，③ 富文本没有 textarea 看不见，用户只看到画面跳一下）
          try { expandAncestors(ref.sourceId) } catch { /* ignore */ }
          if (S.ui.mode === 'body') {
            bodyJumpTo(ref.sourceId)
          } else {
            S.ui.selectedChapterId = ref.sourceId
            S.transient.sel = null
            S.transient.preview = S.transient.preview && S.transient.preview.streaming ? S.transient.preview : null
            if (currentSeg() !== 'draft') setSeg('draft')
            else refreshChapterView()
          }
          const offs = assistantV2RefOffsets(ref)
          const draft = String(hit.node.draft || '')
          if (offs && offs.end <= draft.length) {
            S.transient.sel = { chapterId: ref.sourceId, start: offs.start, end: offs.end, text: draft.slice(offs.start, offs.end), draft }
            render()
          }
          const needles = assistantV2ChapterNeedles(ref)
          if (offs && offs.start >= 0 && offs.end <= draft.length) {
            const fromDraft = draft.slice(offs.start, Math.min(offs.end, offs.start + 26)).replace(/[*_`#>\[\]]/g, '').replace(/\s+/g, ' ').trim()
            if (fromDraft.length >= 6 && !needles.includes(fromDraft)) needles.unshift(fromDraft)
          }
          setTimeout(() => {
            let ok = false
            let hasEditor = false
            try { hasEditor = !!(S.transient.richChapterEditors && S.transient.richChapterEditors.get && S.transient.richChapterEditors.get(ref.sourceId)) } catch { /* ignore */ }
            try {
              for (const nd of needles) {
                if (quickJumpRevealInEditor(ref.sourceId, nd)) { ok = true; break }
              }
            } catch { /* ignore */ }
            if (!ok && hasEditor) { try { toast(tr('awsp.jumpedSectionButQuotedPassage'), 'warn') } catch { /* ignore */ } }
          }, 180)
          return
        }
        jumpToXrefTarget(ref.sourceId, ref.title || '')
      } catch (e) {
        toast(tr('awsp.failedLocateOriginal') + ((e && e.message) || String(e)), 'err')
      }
    }

    /** 从引用摘录里挑几段「应该能在正文里搜到」的候选文字（去 Markdown 记号、按行截取、折叠空白）。 */
    function assistantV2ChapterNeedles(ref) {
      const raw = String(ref && ref.excerpt || '')
      const out = []
      const push = s => {
        const t = String(s || '').replace(/[*_`#>\[\]]/g, '').replace(/\s+/g, ' ').trim().slice(0, 26)
        if (t.length < 6) return
        if (out.some(x => x === t || x.indexOf(t) === 0 || t.indexOf(x) === 0)) return
        if (out.length < 4) out.push(t)
      }
      raw.split(/\n+/).forEach(line => push(line))
      if (out.length < 2) {
        const runs = raw.match(/[\u4e00-\u9fa5][^。！？\n]{10,}/g) || []
        runs.slice(0, 2).forEach(x => push(x))
      }
      return out
    }

    function assistantV2EvidenceTableDetail(payload) {
      const rows = Array.isArray(payload.rows) ? payload.rows : []
      return h('div', { class: 'wd-aw-evidence', dataset: { awEvidenceTable: '1' } },
        h('div', { class: 'wd-aw-muted' }, tr('awsp.evidenceTableSourceLine', { version: payload.indexVersion || tr('awsp.indexVersionUnrecorded') })
          + (payload.omittedCount ? tr('awsp.evidenceOmittedSuffix', { n: payload.omittedCount }) : '')
          + tr('awsp.relationshipsAwaitAuthorSJudgment')),
        rows.length ? rows.map((row, i) => h('div', { class: 'wd-aw-evidence-row' },
          h('div', { class: 'wd-aw-evidence-n' }, `E${i + 1}`),
          h('div', { class: 'wd-aw-evidence-main' },
            h('div', { class: 'wd-aw-evidence-claim' }, row.claim || payload.query || tr('awsp.noViewpointWritten')),
            h('div', { class: 'wd-aw-evidence-material' }, String(row.material || '')),
            h('div', { class: 'wd-aw-muted' }, tr('awsp.evidenceRowMeta', { source: row.source || '', locator: row.locator || tr('awsp.locatorUnrecorded'), relation: row.relation || tr('awsp.relationPendingAuthor') })),
          ),
        )) : h('div', { class: 'wd-aw-art-empty' }, tr('awsp.evidenceTableHasNoRows')),
      )
    }

    function assistantV2ReviewItemAt(art, index) {
      const items = Array.isArray(art.items) ? art.items : []
      return items.find(item => item && item.target && Number(item.target.issueIndex) === index) || items[index] || null
    }

    function assistantV2ReviewReportDetail(art, payload) {
      const issues = Array.isArray(payload.issues) ? payload.issues : []
      const stale = assistantV2ReviewStale(art) || art.status === 'stale'
      const actions = h('div', { class: 'wd-aw-art-actions' },
        h('button', { class: 'wd-aw-mini-btn', type: 'button', dataset: { awRecheck: '1' }, disabled: !!assistantV2State.busy, onClick: () => assistantV2RecheckReview(art) }, tr('awsp.recheck')),
        h('span', { class: 'wd-aw-muted' }, stale ? tr('awsp.bodyPlanChangedAfterYour') : tr('awsp.acceptingIgnoringItemsOnlyRecords')),
      )
      const isUncitedNotice = (issue) => !!issue && (issue.kind === 'uncitedRef' || (!issue.chapterId && !!issue.refKey && /尚未引用/.test(String(issue.problem || ''))))
      const rowOf = (issue, i) => {
        const item = assistantV2ReviewItemAt(art, i)
        const status = item ? (item.status || 'pending') : ''
        const canProposal = payload.kind === 'section_audit' && !!item && item.target && item.target.documentType === 'chapterDraft'
        return h('div', { class: 'wd-aw-art-issue' + (status ? ' is-' + status : ''), dataset: { awReviewIssue: i } },
          h('div', { class: 'wd-aw-art-issue-head' },
            h('span', { class: 'wd-aw-art-tag' }, issue.label || issue.categoryLabel || issue.kind || issue.category || tr('review.issue')),
            h('span', null, issue.chapterTitle || issue.title || ''),
          ),
          issue.quote ? h('div', { class: 'wd-aw-art-quote' }, String(issue.quote).slice(0, 240)) : null,
          issue.problem ? h('div', null, issue.problem) : null,
          issue.suggestion ? h('div', { class: 'wd-aw-art-sug' }, (tr('ai.suggestion') + (issue.suggestion))) : null,
          item ? h('div', { class: 'wd-aw-item-actions' },
            h('span', { class: 'wd-aw-item-state is-' + status, dataset: { awReviewStatus: item.id } }, assistantV2ItemStatusLabel(status)),
            status !== 'accepted' ? h('button', {
              class: 'wd-aw-mini-btn', type: 'button', disabled: !!assistantV2State.busy || stale, dataset: { awReviewAccept: item.id },
              onClick: () => assistantV2SetReviewItem(art, item, 'accepted'),
            }, tr('awsp.accept')) : null,
            status !== 'rejected' ? h('button', {
              class: 'wd-aw-mini-btn', type: 'button', disabled: !!assistantV2State.busy || stale, dataset: { awReviewReject: item.id },
              onClick: () => assistantV2SetReviewItem(art, item, 'rejected'),
            }, tr('review.ignore')) : null,
            status !== 'pending' ? h('button', {
              class: 'wd-aw-mini-btn', type: 'button', disabled: !!assistantV2State.busy || stale,
              onClick: () => assistantV2SetReviewItem(art, item, 'pending'),
            }, tr('awsp.restorePending')) : null,
            canProposal ? h('button', {
              class: 'wd-aw-mini-btn wd-aw-generate-revision', type: 'button', disabled: !!assistantV2State.busy || stale,
              dataset: { awMakeRevision: String(i) }, onClick: () => assistantV2MakeRevisionProposal(art, i),
            }, tr('awsp.proposeRewrite')) : null,
          ) : null,
        )
      }
      const grouped = { rows: [], uncited: [] }
      issues.forEach((issue, i) => { (isUncitedNotice(issue) ? grouped.uncited : grouped.rows).push(rowOf(issue, i)) })
      const rows = grouped.rows
      if (grouped.uncited.length) rows.push(h('details', { class: 'wd-aw-art-uncited', dataset: { awUncitedGroup: String(grouped.uncited.length) } }, h('summary', null, tr('awsp.uncitedReferencesNoticeSummary', { n: grouped.uncited.length })), ...grouped.uncited))
      if (!rows.length) rows.push(h('div', { class: 'wd-aw-art-empty' }, tr('awsp.thisReviewListsNoIssues')))
      return h('div', { class: 'wd-aw-art-issues' }, actions, ...rows)
    }

    function assistantV2RevisionProposalDetail(art, payload) {
      const items = Array.isArray(art.items) ? art.items : []
      const pendingCount = items.filter(i => i.status === 'pending' || i.status === 'accepted').length
      const undo = payload.undo
      const canUndo = !!(undo && undo.versionId && !undo.undoneAt)
      const stale = assistantV2ProposalStale(art) || art.status === 'stale'
      const textRev = payload.kind === 'text_revision'
      const rows = items.slice(0, 20).map((item, i) => h('div', { class: 'wd-aw-proposal-item', dataset: { awProposalItem: item.id } },
        h('div', { class: 'wd-aw-art-issue-head' },
          h('span', { class: 'wd-aw-art-tag' }, (textRev ? tr('awsp.rewriteItemNumber', { n: i + 1 }) : tr('awsp.appendPlan'))),
          h('span', { class: 'wd-aw-item-state is-' + (item.status || 'pending') }, assistantV2ItemStatusLabel(item.status)),
        ),
        textRev ? h('div', { class: 'wd-aw-art-quote' }, String(item.before || '').slice(0, 300)) : null,
        h('div', { class: 'wd-aw-art-sug' },
          textRev ? tr('awsp.revised') : tr('awsp.planAppend'),
          h('div', { class: 'wd-aw-plan-text' }, String(item.after || '').slice(0, 3000) + (String(item.after || '').length > 3000 ? '\n…' : '')),
        ),
        item.reason ? h('div', { class: 'wd-aw-muted' }, (tr('awsp.reason') + (item.reason))) : null,
        (item.status === 'pending' || item.status === 'accepted') ? h('div', { class: 'wd-aw-item-actions' },
          h('button', {
            class: 'wd-aw-mini-btn wd-aw-apply-one', type: 'button', dataset: { awApplyItem: item.id },
            disabled: !!assistantV2State.busy || stale, onClick: () => assistantV2ApplyArtifact(art, [item.id]),
          }, tr('awsp.applyThisItem')),
        ) : null,
      ))
      return h('div', { class: 'wd-aw-proposal', dataset: { awProposal: art.id } },
        h('div', { class: 'wd-aw-muted' }, tr('settings.message', { part: ((textRev
          ? tr('awsp.bodyWriteBackProposalReplaces')
          : tr('awsp.planWriteBackProposalAppends')) + (stale ? tr('awsp.bodyPlanHasChangedThis') : '')) })),
        ...rows,
        h('div', { class: 'wd-aw-art-actions' },
          pendingCount ? h('button', {
            class: 'wd-aw-mini-btn', type: 'button', dataset: { awApplyAll: '1' }, disabled: !!assistantV2State.busy || stale,
            onClick: () => assistantV2ApplyArtifact(art),
          }, tr('awsp.applyAllCount', { n: pendingCount })) : null,
          canUndo ? h('button', {
            class: 'wd-aw-mini-btn', type: 'button', dataset: { awUndo: '1' }, disabled: !!assistantV2State.busy,
            onClick: () => assistantV2UndoArtifact(art),
          }, tr('awsp.undoApply')) : null,
          undo && undo.versionId ? h('span', { class: 'wd-aw-muted' }, (undo.undoneAt ? tr('awsp.undoneSnapshotKept', { version: undo.versionId }) : tr('awsp.beforeSnapshotLabel', { version: undo.versionId }))) : null,
        ),
      )
    }
