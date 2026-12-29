/* ───────────────────────── 19zj：P2 素材整理 / 关联分析 / 起草本节（行动与成果卡） ─────────────────────────
 * 约束：19* 渲染模块不直接调 api / postSse；请求都走 18d 的动作封装（streamAssistantDigestRequest / runAssistantDraftRequest）。
 * 流程：先确认、再调用模型；素材整理结果先存成果（material_digest），是否存成笔记由作者点；起草两步（结构提案 → 初稿）都不改正文，
 *       初稿应用走既有「应用 / 撤销」写回骨架（服务端建 before-generate 快照）。 */

    const ASSISTANT_P2_DIGEST_TYPES = [['keypoints', ASSISTANT_P2_DIGEST_LABELS.keypoints], ['group', ASSISTANT_P2_DIGEST_LABELS.group], ['argument', ASSISTANT_P2_DIGEST_LABELS.argument], ['duplicate', ASSISTANT_P2_DIGEST_LABELS.duplicate], ['outline', ASSISTANT_P2_DIGEST_LABELS.outline]]
    const ASSISTANT_P2_DIGEST_OPTION_KEYS = { keypoints: 'ai.p2DigestKeypoints', group: 'ai.p2DigestGroup', argument: 'ai.p2DigestArgument', duplicate: 'ai.p2DigestDuplicate', outline: 'ai.p2DigestOutline' }
    const ASSISTANT_P2_DIGEST_KINDS = ['chapter', 'plan', 'note', 'annotation', 'ref', 'chat']
    const ASSISTANT_P2_CARD_KIND_LABEL_KEYS = { chapter: 'aiRef.kindChapter', plan: 'aiRef.kindPlan', outline: 'aiRef.kindOutline', note: 'aiRef.kindNote', annotation: 'aiRef.kindAnnotation', ref: 'aiRef.kindRef', chat: 'aiRef.kindChat' }

    function assistantP2DigestTypeLabel(type) {
      const hit = ASSISTANT_P2_DIGEST_TYPES.find(x => x[0] === type)
      return hit ? hit[1] : ASSISTANT_P2_DIGEST_LABELS.keypoints
    }

    function assistantP2ScopeDigestItems(session) {
      const sc = assistantScopeOfSession(session)
      const out = []
      const seen = new Set()
      for (const it of sc.items) {
        if (!it || !ASSISTANT_P2_DIGEST_KINDS.includes(it.kind) || !it.id) continue
        const k = it.kind + '|' + it.id
        if (seen.has(k)) continue
        seen.add(k)
        out.push({ kind: it.kind, id: it.id })
      }
      return out
    }

    /** 关联分析：用输入框里的话做问题 → 服务端检索 + 模型出关系表 + 逐字核对 → 存成 relation_map 成果（不改正文）。 */
    async function assistantP2RunRelation(session) {
      const st = assistantV2State
      if (!session || !st.workspace || st.busy || !S.data.project) return
      if (!requireModel()) return
      const question = String(st.draft || '').trim()
      if (!question) { toast(tr('ai.typeTwoSidesQuestionCompare'), 'warn'); return }
      const scopePayload = assistantScopePayload(session)
      const inScope = scopePayload && scopePayload.bounded !== false
      const ok = await confirmDialog({
        title: tr('ai.runRelationAnalysis'),
        message: tr('ai.questionWillOnlySearchExcerpts', { v1: (question.slice(0, 120)), v2: (inScope ? tr('aiScope.sourcesRight') : tr('aiScope.currentProjectMaterials')) }),
        confirmText: tr('ai.startAnalysis'),
      })
      if (!ok || !S.data.project) return
      const pid = S.data.project.id
      const model = S.ui.model || {}
      st.busy = 'relation'; st.error = ''; st.notice = ''; st.streamingText = tr('ai.searchingSourcesBuildingRelationTable')
      render()
      try {
        const r = await runAssistantRelationRequest(pid, { question, ...(scopePayload ? { scope: scopePayload } : {}), provider: model.provider, model: model.model })
        if (!assistantV2SameProject(pid)) return
        const refs = Array.isArray(r && r.refs) ? r.refs : []
        if (!refs.length) { st.notice = (r && r.note) || tr('ai.noMaterialRelatedQuestionWas'); return }
        if (r.needsReview) throw new Error((r && r.note) || tr('ai.modelDidNotReturnExpected'))
        const rows = Array.isArray(r.rows) ? r.rows : []
        const dropped = Number(r.dropped) || 0
        if (!rows.length) { st.error = tr('ai.relationAnalysisProducedNoVerifiable', { v1: ((dropped ? tr('aiScope.quoteLinesFailedVerbatimCheck', { dropped: (dropped) }) : '')) }); return }
        const payload = { kind: 'relation', question, rows, dropped, droppedReasons: Array.isArray(r.droppedReasons) ? r.droppedReasons : [], model: r.model || model.model || '', generatedAt: new Date().toISOString() }
        const created = await createAssistantArtifactRequest(pid, {
          sessionId: session.id, type: 'relation_map', title: buildAssistantP2RelationTitle(question).slice(0, 100), payload, refs,
          base: { label: buildAssistantP2RelationBaseLabel(question), revision: st.workspace.revision }, baseRevision: st.workspace.revision,
        })
        if (!assistantV2SameProject(pid)) return
        st.workspace = created.workspace
        st.expandedArtifactId = created.artifact && created.artifact.id || ''
        st.draft = ''
        st.notice = tr('ai.relationAnalysisBodyTextUnchanged', { n: (rows.length), v2: (dropped ? tr('aiScope.quoteLinesDiscarded', { dropped: (dropped) }) : '') })
      } catch (e) {
        if (!assistantV2SameProject(pid)) return
        st.error = tr('ai.relationAnalysisFailed', { v1: (((e && e.message) || String(e))) })
        toast(st.error, 'err')
      } finally {
        if (assistantV2SameProject(pid) && st.busy === 'relation') { st.busy = ''; st.streamingText = ''; render() }
      }
    }

    /** 素材整理：选方式并确认 → SSE 分批 → 收到 done / aborted 后存成 material_digest 成果（不自动写笔记）。 */
    async function assistantP2RunDigest(session) {
      const st = assistantV2State
      if (!session || !st.workspace || st.busy || !S.data.project) return
      if (!requireModel()) return
      const items = assistantP2ScopeDigestItems(session)
      if (!items.length) { toast(tr('ai.addMaterialOrganizeRightHand'), 'warn'); return }
      const curType = ASSISTANT_P2_DIGEST_TYPES.some(x => x[0] === S.ui.awStudio.digestType) ? S.ui.awStudio.digestType : 'keypoints'
      const typeSel = h('select', {
        class: 'wd-select wd-aw-digest-pick', 'aria-label': tr('ai.organizeBy'), dataset: { awDigestType: '1' },
      }, ...ASSISTANT_P2_DIGEST_TYPES.map(([v]) => h('option', { value: v }, tr(ASSISTANT_P2_DIGEST_OPTION_KEYS[v]))))
      typeSel.value = curType
      const ok = await new Promise(resolve => {
        let settled = false
        const finish = v => { if (settled) return; settled = true; closeModal(true); resolve(v) }
        showModal({
          title: tr('ai.organizeTheseMaterials'), width: 480,
          onClose: () => { if (!settled) { settled = true; resolve(false) } },
          content: h('div', { class: 'wd-aw-memory-dialog' },
            h('label', { class: 'wd-aw-digest-field' },
              h('span', { class: 'wd-aw-digest-label' }, tr('ai.organizeBy')), typeSel),
            h('div', { class: 'wd-data-sub' }, tr('ai.scopeWillBeSentModel', { n: (items.length) })),
          ),
          footer: [
            h('button', { class: 'wd-btn', type: 'button', onClick: () => finish(false) }, tr('common.cancel')),
            h('button', { class: 'wd-btn wd-btn-primary', type: 'button', onClick: () => finish(true) }, tr('ai.startOrganizing')),
          ],
        })
      })
      if (!ok || !S.data.project) return
      const type = typeSel && ASSISTANT_P2_DIGEST_TYPES.some(x => x[0] === typeSel.value) ? typeSel.value : curType
      S.ui.awStudio.digestType = type
      const label = assistantP2DigestTypeLabel(type)
      const pid = S.data.project.id
      const model = S.ui.model || {}
      st.busy = 'digest'; st.error = ''; st.notice = ''; st.streamingText = tr('ai.preparingMaterials')
      st.controller = new AbortController()
      render()
      let got = null
      let fatal = ''
      let cards = 0
      let doneBatches = 0
      try {
        await streamAssistantDigestRequest(pid, { type, items, provider: model.provider, model: model.model }, st.controller.signal, evt => {
          if (!assistantV2SameProject(pid) || !evt || typeof evt !== 'object') return
          if (evt.type === 'start') {
            st.streamingText = tr('ai.organizingBatches', { n: (Number(evt.totalItems) || items.length), v2: (Number(evt.totalBatches) || 1) })
          } else if (evt.type === 'batch-start') {
            st.streamingText = tr('ai.closeReadingBatchItemsChars', { index: (evt.index), total: (evt.total), itemCount: (evt.itemCount), n: (evt.chars) })
          } else if (evt.type === 'batch') {
            cards += Array.isArray(evt.cards) ? evt.cards.length : 0
            doneBatches += 1
            st.streamingText = tr('ai.completedBatchesItemCards', { doneBatches: (doneBatches), total: (evt.total), cards: (cards) })
          } else if (evt.type === 'summary-start') {
            st.streamingText = tr('ai.summarizingGroups')
          } else if (evt.type === 'delta') {
            const t = String(evt.text || '')
            if (t) st.streamingText = t.slice(0, 1200)
          } else if (evt.type === 'done' || evt.type === 'aborted') {
            got = evt.payload || null
          } else if (evt.type === 'error') {
            fatal = String(evt.message || tr('ai.organizingFailed'))
          }
          render()
        })
        if (!assistantV2SameProject(pid)) return
        if (fatal) throw new Error(fatal)
        if (!got || typeof got !== 'object') throw new Error(tr('ai.noOrganizationResultReceived'))
        const payload = { ...got, kind: 'material_digest' }
        const cardCount = Array.isArray(payload.cards) ? payload.cards.length : 0
        const title = buildAssistantP2DigestArtifactTitle(label, cardCount).slice(0, 120)
        const created = await createAssistantArtifactRequest(pid, {
          sessionId: session.id, type: 'material_digest', title, payload,
          base: { label: buildAssistantP2DigestBaseLabel(items.length), revision: st.workspace.revision },
          baseRevision: st.workspace.revision,
        })
        if (!assistantV2SameProject(pid)) return
        st.workspace = created.workspace
        st.expandedArtifactId = created.artifact && created.artifact.id || ''
        st.notice = payload.aborted
          ? tr('ai.stoppedKeptFromCompletedBatches', { cardCount: (cardCount) })
          : tr('ai.organizingCompleteItemCardsGroups', { cardCount: (cardCount), v2: (Array.isArray(payload.groups) ? payload.groups.length : 0) })
      } catch (e) {
        if (!assistantV2SameProject(pid)) return
        const msg = (e && e.name === 'AbortError') ? tr('ai.organizationStopped') : ((e && e.message) || String(e))
        st.error = tr('ai.failedOrganizeMaterial', { msg: (msg) })
        toast(st.error, 'err')
      } finally {
        if (assistantV2SameProject(pid)) {
          if (st.busy === 'digest') st.busy = ''
          st.controller = null
          st.streamingText = ''
          render()
        }
      }
    }

    function assistantP2DigestMarkdown(art) { return buildAssistantP2DigestMarkdown(art) }

    /** 把整理成果存成一条笔记（标签「AI 整理」；不入检索索引，避免模型拿整理结果当原始证据）。 */
    async function assistantP2SaveDigestNote(art) {
      if (!S.data.project || !art || !art.payload) return
      const pid = S.data.project.id
      const cardCount = Array.isArray(art.payload.cards) ? art.payload.cards.length : 0
      const ok = await confirmDialog({
        title: tr('ai.saveAsOrganizedNote'),
        message: tr('ai.createsNewOrganizedNoteItem', { cardCount: (cardCount), n: (assistantP2DigestMarkdown(art).length) }),
        confirmText: tr('ai.saveAsNote'),
      })
      if (!ok || !S.data.project) return
      try {
        const title = buildAssistantP2NoteTitle(art.payload.digestLabel, art.createdAt)
        const r = await createNoteRequest(pid, { title, content: assistantP2DigestMarkdown(art), kind: 'markdown', tags: [...ASSISTANT_P2_NOTE_TAGS] })
        if (!assistantV2SameProject(pid)) return
        if (r && r.note) { addNoteSummary(r.note); toast(tr('ai.savedAsOrganizedNoteInbox')); assistantV2State.notice = tr('ai.savedOrganizedResultAsNote') }
      } catch (e) { if (assistantV2SameProject(pid)) toast(tr('ai.failedSaveNote', { v1: (((e && e.message) || String(e))) }), 'err') }
    }

    function assistantP2DigestDetail(art, payload) {
      const cards = Array.isArray(payload.cards) ? payload.cards : []
      const groups = Array.isArray(payload.groups) ? payload.groups : []
      const byId = new Map(cards.map(c => [c.id, c]))
      const rows = cards.map(c => h('div', { class: 'wd-aw-p2-card', dataset: { awDigestCard: c.id || '' } },
        h('div', { class: 'wd-aw-art-issue-head' },
          h('span', { class: 'wd-aw-art-tag' }, ASSISTANT_P2_CARD_KIND_LABEL_KEYS[c.kind] ? tr(ASSISTANT_P2_CARD_KIND_LABEL_KEYS[c.kind]) : (c.kind || tr('aiScope.kindMaterial'))),
          h('span', null, c.title || c.sourceId || ''),
          c.truncated ? h('span', { class: 'wd-aw-art-tag is-muted', title: tr('ai.charsTotalOnlyFirstRead', { v1: (c.sourceChars || '?'), v2: (c.chars || '?') }) }, tr('ai.firstPartOnly')) : null,
        ),
        Array.isArray(c.points) && c.points.length ? h('ul', { class: 'wd-aw-p2-points' }, ...c.points.map(pt => h('li', null, String(pt)))) : null,
        Array.isArray(c.quotes) && c.quotes.length ? h('div', { class: 'wd-aw-p2-quotes' }, ...c.quotes.map(q => h('div', { class: 'wd-aw-art-quote' }, '「' + String(q).slice(0, 300) + '」'))) : null,
        c.note ? h('div', { class: 'wd-aw-muted' }, tr('ai.note', { v1: (String(c.note)) })) : null,
      ))
      return h('div', { class: 'wd-aw-p2-digest', dataset: { awMaterialDigest: '1' } },
        h('div', { class: 'wd-aw-muted' }, tr('ai.aiOrganizedItemCardsGroups', { v1: (payload.digestLabel || tr('ai.p2DigestKeypoints')), n: (cards.length), n2: (groups.length), v4: ((payload.aborted ? tr('aiScope.stoppedEarlyCompletedBatchesOnly') : '')), v5: ((payload.skipped && payload.skipped.length ? tr('aiScope.skippedDeletedEmpty', { n: (payload.skipped.length) }) : '')) })),
        payload.overview ? h('div', { class: 'wd-aw-plan-text wd-aw-p2-overview' }, String(payload.overview)) : null,
        groups.length ? h('div', { class: 'wd-aw-p2-groups' }, ...groups.map(g => h('div', { class: 'wd-aw-art-issue' },
          h('div', { class: 'wd-aw-art-issue-head' }, h('span', { class: 'wd-aw-art-tag' }, tr('ai.group')), h('span', null, g.title || tr('ai.unnamedGroup'))),
          h('div', null, String(g.summary || '').slice(0, 1200)),
          Array.isArray(g.cards) && g.cards.length ? h('div', { class: 'wd-aw-muted' }, tr('ai.involves', { v1: (g.cards.map(id => (byId.get(id) || {}).title || id).join('、')) })) : null,
        ))) : null,
        rows.length ? h('div', { class: 'wd-aw-p2-cards' }, ...rows) : h('div', { class: 'wd-aw-art-empty' }, tr('ai.noUsableItemCards')),
        h('div', { class: 'wd-aw-art-actions' },
          h('button', {
            class: 'wd-aw-mini-btn', type: 'button', dataset: { awDigestSaveNote: '1' }, disabled: !!assistantV2State.busy || !cards.length,
            onClick: () => assistantP2SaveDigestNote(art),
          }, tr('ai.saveAsOrganizedNote2')),
          h('span', { class: 'wd-aw-muted' }, tr('ai.createsOneNewNoteTag')),
        ),
      )
    }

    /** 关系表（relation_map）：服务端已校验每行摘录是所引来源片段的原文子串。 */
    function assistantP2RelationDetail(art, payload) {
      const rows = Array.isArray(payload.rows) ? payload.rows : []
      const refs = Array.isArray(art.refs) ? art.refs : []
      const citeTitle = n => { const r = refs.find(x => Number(x.citeIndex) === Number(n)); return r ? (r.title || r.sourceId || `R${n}`) : '' }
      return h('div', { class: 'wd-aw-p2-relations', dataset: { awRelationMap: '1' } },
        h('div', { class: 'wd-aw-muted' }, tr('ai.relationAnalysisRowsQuotesVerified', { n: (rows.length) })),
        ...rows.slice(0, 40).map((r, i) => h('div', { class: 'wd-aw-p2-relrow' + (r.unsupported ? ' is-unsupported' : ''), dataset: { awRelationRow: String(i) } },
          h('div', { class: 'wd-aw-art-issue-head' },
            h('span', { class: 'wd-aw-art-tag' }, r.relation || tr('ai.related')),
            h('span', null, `${r.a || ''} ⇄ ${r.b || ''}`),
            r.refCite ? h('span', { class: 'wd-aw-muted' }, `R${r.refCite}${citeTitle(r.refCite) ? ' · ' + citeTitle(r.refCite) : ''}`) : null,
          ),
          r.quote ? h('div', { class: 'wd-aw-art-quote' }, '「' + String(r.quote).slice(0, 300) + '」') : null,
          r.note ? h('div', { class: 'wd-aw-muted' }, String(r.note).slice(0, 400)) : null,
        )),
        rows.length ? null : h('div', { class: 'wd-aw-art-empty' }, tr('ai.relationTableHasNoRows')),
      )
    }

    function assistantP2StructureDetail(art, payload) {
      const sections = Array.isArray(payload.sections) ? payload.sections : []
      const st = assistantV2State
      const busy = !!st.busy
      const hit = assistantV2ChapterHit(payload.chapterId)
      const hasDraft = !!(hit && hit.node && String(hit.node.draft || '').trim())
      if (!sections.length) {
        return h('div', { class: 'wd-aw-art-empty' },
          h('div', { class: 'wd-aw-muted' }, payload.needsReview
            ? tr('ai.modelDidNotReturnStructured')
            : tr('ai.structureProposalHasNoParagraphs')),
          payload.notes ? h('div', { class: 'wd-aw-plan-text' }, String(payload.notes).slice(0, 2000)) : null,
        )
      }
      const rows = sections.slice(0, 30).map((s, i) => h('div', { class: 'wd-aw-p2-sec' + (s.missing ? ' is-missing' : ''), dataset: { awStructureSec: String(i) } },
        h('div', { class: 'wd-aw-art-issue-head' },
          h('span', { class: 'wd-aw-art-tag' }, tr('ai.paragraph', { v1: (i + 1) })),
          h('span', null, s.heading || ''),
          s.missing ? h('span', { class: 'wd-aw-art-tag is-warn', dataset: { awStructureMissing: '1' } }, tr('ai.missingMaterial')) : null,
        ),
        Array.isArray(s.points) && s.points.length ? h('ul', { class: 'wd-aw-p2-points' }, ...s.points.map(pt => h('li', null, String(pt)))) : null,
        (Array.isArray(s.materials) && s.materials.length) || (Array.isArray(s.citations) && s.citations.length)
          ? h('div', { class: 'wd-aw-muted' }, tr('ai.plannedMaterials', { v1: ([...(s.materials || []), ...(s.citations || [])].join('、')) })) : null,
        s.missing && s.missingNote ? h('div', { class: 'wd-aw-art-sug' }, tr('ai.missing', { missingNote: (s.missingNote) })) : null,
      ))
      const missingCount = payload.missingCount || sections.filter(s => s.missing).length
      return h('div', { class: 'wd-aw-p2-structure', dataset: { awStructureProposal: '1' } },
        h('div', { class: 'wd-aw-muted' }, tr('ai.structureProposalParagraphsBodyUnchanged', { n: (sections.length), v2: (missingCount ? tr('aiScope.paragraphsMissingMaterial', { missingCount: (missingCount) }) : ''), v3: ((payload.linkedCount ? tr('aiScope.linkedPlanMaterialsReadFull', { linkedCount: (payload.linkedCount) }) : '')), v4: ((Array.isArray(payload.refs) && payload.refs.length ? tr('aiScope.retrievedExcerpts', { n: (payload.refs.length) }) : '')) })),
        payload.notes ? h('div', { class: 'wd-aw-plan-text wd-aw-p2-overview' }, String(payload.notes).slice(0, 1200)) : null,
        ...rows,
        h('div', { class: 'wd-aw-art-actions' },
          h('button', {
            class: 'wd-aw-mini-btn wd-aw-p2-make-append', type: 'button', dataset: { awDraftAppend: art.id }, disabled: busy,
            onClick: () => assistantP2RunWorkDraft(art, 'append'),
          }, hasDraft ? tr('ai.generateDraftContinue') : tr('ai.generateDraft')),
          hasDraft ? h('button', {
            class: 'wd-aw-mini-btn wd-aw-p2-make-replace', type: 'button', dataset: { awDraftReplace: art.id }, disabled: busy,
            onClick: () => assistantP2RunWorkDraft(art, 'replace'),
          }, tr('ai.draftFullSectionRewrite')) : null,
          h('span', { class: 'wd-aw-muted' }, tr('ai.draftBecomesArtifactCardFirst')),
        ),
      )
    }

    /** 第二步：按作者确认的结构生成初稿（续写 / 整节重写，写前先确认）。 */
    async function assistantP2RunWorkDraft(art, mode) {
      const st = assistantV2State
      const p = (art && art.payload) || {}
      const session = assistantV2ActiveSession()
      if (!session || !st.workspace || st.busy || !S.data.project) return
      if (!requireModel()) return
      const sections = Array.isArray(p.sections) ? p.sections : []
      if (!sections.length) { toast(tr('ai.structureProposalHasNoUsable'), 'warn'); return }
      const chapterId = p.chapterId || ''
      const title = p.chapterTitle || tr('ai.thisSection')
      const replace = mode === 'replace'
      const ok = await confirmDialog({
        title: replace ? tr('ai.rewriteWholeSectionBody') : tr('ai.generateDraft2'),
        message: replace
          ? tr('ai.willRewriteEntireDraftBody', { title: (title) })
          : tr('ai.willAppendDraftAfterExisting', { title: (title) }),
        confirmText: replace ? tr('ai.generateFullRewriteDraft') : tr('ai.generateDraft'),
      })
      if (!ok || !S.data.project) return
      const pid = S.data.project.id
      const model = S.ui.model || {}
      st.busy = 'draft'; st.error = ''; st.notice = ''; st.streamingText = tr('ai.draftingFromConfirmedStructure')
      render()
      try {
        const r = await runAssistantDraftRequest(pid, { stage: 'draft', chapterId, mode: replace ? 'replace' : 'append', structure: { sections }, provider: model.provider, model: model.model })
        if (!assistantV2SameProject(pid)) return
        const text = String(r && r.text || '').trim()
        if (!text) throw new Error(tr('ai.modelReturnedNoUsableDraft'))
        const refs = Array.isArray(r.refs) ? r.refs : (Array.isArray(p.refs) ? p.refs : [])
        const payload = {
          kind: 'work_draft', chapterId, chapterTitle: title, mode: replace ? 'replace' : 'append',
          text: text.slice(0, 60000), paragraphs: Array.isArray(r.paragraphs) ? r.paragraphs : [], missing: Array.isArray(r.missing) ? r.missing : [],
          notes: r.notes || '', needsReview: !!r.needsReview, sourceArtifactId: art.id, model: r.model || model.model || '',
          refs, generatedAt: new Date().toISOString(),
        }
        const created = await createAssistantArtifactRequest(pid, {
          sessionId: session.id, type: 'work_draft', title: buildAssistantP2DraftTitle(title).slice(0, 120), payload, refs,
          base: { label: buildAssistantP2DraftTitle(title), fingerprint: r.baseFingerprint || '', chapterId },
          items: [{
            id: 'wd_1', status: 'pending', before: '', after: text.slice(0, 60000),
            reason: replace ? ASSISTANT_P2_REASON_REWRITE : ASSISTANT_P2_REASON_CONTINUE,
            target: { documentType: 'chapterDraft', documentId: chapterId, mode: 'work_draft' },
          }],
          baseRevision: st.workspace.revision,
        })
        if (!assistantV2SameProject(pid)) return
        st.workspace = created.workspace
        st.expandedArtifactId = created.artifact && created.artifact.id || ''
        st.notice = tr('ai.draftArtifactGeneratedNotWritten')
      } catch (e) {
        if (!assistantV2SameProject(pid)) return
        st.error = tr('ai.draftGenerationFailed', { v1: (((e && e.message) || String(e))) })
        toast(st.error, 'err')
      } finally {
        if (assistantV2SameProject(pid) && st.busy === 'draft') { st.busy = ''; st.streamingText = ''; render() }
      }
    }

    /** 第一步：读规划与链接材料 → 结构提案成果（不改正文）。 */
    async function assistantP2RunStructure(session) {
      const st = assistantV2State
      if (!session || !st.workspace || st.busy || !S.data.project) return
      if (!requireModel()) return
      const object = assistantV2CurrentObject()
      const chapterId = (typeof assistantV2ObjectChapterId === 'function' && assistantV2ObjectChapterId(object))
        || S.ui.selectedChapterId || (S.ui.mode === 'body' ? S.transient.activeRichBodyId : '') || ''
      if (!chapterId) { toast(tr('ai.selectSectionSectionsCenterWriting'), 'warn'); return }
      const hit = assistantV2ChapterHit(chapterId)
      const title = (hit && hit.node && hit.node.title) || tr('outline.untitledChapter')
      const hasDraft = !!(hit && hit.node && String(hit.node.draft || '').trim())
      const ok = await confirmDialog({
        title: tr('ai.draftSection'),
        message: tr('ai.step1GeneratesOnlyStructure', { title: (title), v2: (hasDraft ? tr('aiScope.sectionAlreadyHasBodyText') : '') }),
        confirmText: tr('ai.generateStructureProposal'),
      })
      if (!ok || !S.data.project) return
      const pid = S.data.project.id
      const model = S.ui.model || {}
      st.busy = 'draft'; st.error = ''; st.notice = ''; st.streamingText = tr('ai.readingPlanLinkedMaterialsGenerating')
      render()
      try {
        const r = await runAssistantDraftRequest(pid, { stage: 'structure', chapterId, provider: model.provider, model: model.model })
        if (!assistantV2SameProject(pid)) return
        const payload = {
          kind: 'chapter_structure', chapterId, chapterTitle: r.chapterTitle || title,
          sections: Array.isArray(r.sections) ? r.sections : [], notes: r.notes || '', missingCount: r.missingCount || 0,
          needsReview: !!r.needsReview, refs: Array.isArray(r.refs) ? r.refs : [],
          linkedCount: r.linkedCount || 0, missingLinked: r.missingLinked || [],
          baseFingerprint: r.baseFingerprint || '', model: r.model || model.model || '', generatedAt: new Date().toISOString(),
        }
        const created = await createAssistantArtifactRequest(pid, {
          sessionId: session.id, type: 'structure_proposal', title: buildAssistantP2StructureTitle(payload.chapterTitle).slice(0, 120), payload,
          refs: payload.refs, base: { label: buildAssistantP2StructureTitle(payload.chapterTitle), fingerprint: payload.baseFingerprint, chapterId },
          baseRevision: st.workspace.revision,
        })
        if (!assistantV2SameProject(pid)) return
        st.workspace = created.workspace
        st.expandedArtifactId = created.artifact && created.artifact.id || ''
        st.notice = payload.needsReview
          ? tr('ai.modelDidNotOutputStructured')
          : tr('ai.structureProposalGeneratedParagraphsBody', { n: (payload.sections.length), v2: (payload.missingCount ? tr('aiScope.missingMaterial', { missingCount: (payload.missingCount) }) : '') })
      } catch (e) {
        if (!assistantV2SameProject(pid)) return
        st.error = tr('ai.failedGenerateStructureProposal', { v1: (((e && e.message) || String(e))) })
        toast(st.error, 'err')
      } finally {
        if (assistantV2SameProject(pid) && st.busy === 'draft') { st.busy = ''; st.streamingText = ''; render() }
      }
    }

    function assistantP2WorkDraftDetail(art, payload) {
      const items = Array.isArray(art.items) ? art.items : []
      const pending = items.filter(i => i.status === 'pending' || i.status === 'accepted')
      const undo = payload.undo
      const canUndo = !!(undo && undo.versionId && !undo.undoneAt)
      const paragraphs = Array.isArray(payload.paragraphs) && payload.paragraphs.length ? payload.paragraphs : [{ text: String(payload.text || ''), evidence: [] }]
      const missing = Array.isArray(payload.missing) ? payload.missing : []
      return h('div', { class: 'wd-aw-p2-workdraft', dataset: { awWorkDraft: '1' } },
        h('div', { class: 'wd-aw-muted' }, tr('ai.aboutCharsNotYetWritten', { v1: (payload.mode === 'replace' ? tr('aiScope.rewriteSection') : tr('ai.continue')), n: (String(payload.text || '').length), v3: ((payload.needsReview ? tr('aiScope.modelOutputWasNotStructured') : '')) })),
        ...paragraphs.slice(0, 30).map((p, i) => h('div', { class: 'wd-aw-p2-para', dataset: { awWorkPara: String(i) } },
          h('div', { class: 'wd-aw-plan-text' }, String(p.text || '').slice(0, 3000) + (String(p.text || '').length > 3000 ? '\n…' : '')),
          Array.isArray(p.evidence) && p.evidence.length ? h('div', { class: 'wd-aw-muted' }, tr('ai.basis', { v1: (p.evidence.join('、')) })) : null,
        )),
        missing.length ? h('div', { class: 'wd-aw-p2-missing' }, ...missing.map(m => h('div', { class: 'wd-aw-art-sug' }, tr('ai.paragraphLacksMaterial', { paragraph: (m.paragraph), note: (m.note) })))) : null,
        payload.notes ? h('div', { class: 'wd-aw-muted' }, String(payload.notes).slice(0, 400)) : null,
        h('div', { class: 'wd-aw-art-actions' },
          pending.length ? h('button', {
            class: 'wd-aw-mini-btn wd-aw-p2-apply-draft', type: 'button', dataset: { awApplyWorkDraft: '1' }, disabled: !!assistantV2State.busy,
            onClick: () => assistantV2ApplyArtifact(art, pending.map(i => i.id)),
          }, payload.mode === 'replace' ? tr('ai.replaceSectionBody') : tr('ai.appendSection')) : null,
          canUndo ? h('button', {
            class: 'wd-aw-mini-btn', type: 'button', dataset: { awUndo: '1' }, disabled: !!assistantV2State.busy,
            onClick: () => assistantV2UndoArtifact(art),
          }, tr('awsp.undoApply')) : null,
          h('span', { class: 'wd-aw-muted' }, canUndo || (undo && undo.versionId)
            ? (undo && undo.undoneAt ? tr('ai.undonePreApplySnapshotIs', { versionId: (undo.versionId) }) : tr('ai.preApplySnapshot', { versionId: (undo.versionId) }))
            : tr('ai.beforeGenerateSnapshotIsCreated')),
        ),
      )
    }