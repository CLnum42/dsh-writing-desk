/** 项目约定的类型选项（新增 / 编辑弹窗共用；文案与 value 映射保持不变）。 */
const ASSISTANT_MEMORY_KIND_OPTIONS = [
  ['question', '核心研究问题'],
  ['thesis', '中心论点'],
  ['concept', '概念定义'],
  ['term', '术语约定'],
  ['counterargument', '反例及拟回应'],
  ['constraint', '写作要求'],
]
    async function assistantV2Send() {
      const st = assistantV2State
      if (!st.workspace || !S.data.project) return
      while (st.busy === 'scope') await new Promise(r => setTimeout(r, 15))
      if (st.busy) return
      const text = String(st.draft || '').trim()
      if (!text) { toast('先写下想问助手的问题', 'warn'); return }
      const object = assistantV2CurrentObject()
      if (!object) { toast('还没有可用的本次对象，请先选择章节或笔记', 'warn'); return }
      const pid = S.data.project.id
      const usedModel = S.ui.model ? { provider: S.ui.model.provider, model: S.ui.model.model } : null
      const sameProject = () => !!(S.data.project && S.data.project.id === pid && st.projectId === pid && st.workspace)
      st.busy = 'retrieve'
      st.error = ''
      st.notice = ''
      st.streamingText = ''
      st.liveStick = true
      st.lastReceipt = null
      const atts = Array.isArray(st.attachments) ? st.attachments.slice() : []
      const sentAttachCount = atts.length
      let session = assistantV2ActiveSession()
      // 批次 3 #1：默认自动读取——本轮回答若附 wd-need 阅读申请，结束后自动走一次「读取 → 续读」（单轮仅 1 次，续读再申请留在卡片上）
      let autoReadMsg = null
      let autoReadSession = null
      render()
      try {
        const scopePayload = assistantScopePayload(session)
        // 旧版钉住参考只在没有显式勾选来源时随请求送出；写作上下文自动带入不算显式来源
        const pinList = session && !(typeof assistantScopeSourceItems === 'function' && assistantScopeSourceItems(session).length) && Array.isArray(session.pins) ? session.pins : []
        const prevUsers = session && Array.isArray(session.messages) ? session.messages.filter(m => m && m.role === 'user' && String(m.content || '').trim()) : []
        const lastUser = prevUsers.length ? String(prevUsers[prevUsers.length - 1].content || '').slice(-500) : ''
        const rr = await retrieveAssistantRequest(pid, {
          query: text, object,
          ...(scopePayload ? { scope: scopePayload } : {}),
          ...(pinList.length ? { pins: pinList } : {}),
          ...(atts.length ? { attachments: atts } : {}),
          ...(lastUser ? { lastUser } : {}),
        })
        if (!sameProject()) return
        const receipt = rr && rr.receipt
        if (!receipt) throw new Error('没有收到检索回执')
        st.lastReceipt = receipt
        if (receipt.included && receipt.included.length && !requireModel()) return
        const historySession = session
        if (!session) session = await assistantV2EnsureServerSession()
        if (!sameProject()) return
        if (!session) throw new Error('没有可用的助手会话')
        const sent = await postAssistantMessageRequest(pid, session.id, { role: 'user', content: text, turn: { object }, refs: receipt.candidates,
          ...(Array.isArray(receipt.scopeMisses) && receipt.scopeMisses.length ? { scopeMisses: receipt.scopeMisses } : {}), baseRevision: st.workspace.revision })
        if (!sameProject()) return
        st.workspace = sent.workspace
        st.draft = ''
        st.scrollTop = 1e9
        // 本轮附加只送这一轮：用户消息已保存进会话，立即清空（检索失败时没走到这里，附加保留可重试）
        if (sentAttachCount) { st.attachments = []; st.scopePreview = null }
        const turnId = sent.message && (sent.message.turnId || (sent.message.turn && sent.message.turn.id) || '')
        if (!receipt.included || !receipt.included.length) {
          const scopeNote = scopePayload && scopePayload.bounded !== false ? '当前范围内的材料里' : '当前项目材料里'
          const noText = `在${scopeNote}没有检索到与「${text.slice(0, 80)}」相关的依据。可以换一个更具体的词，或在右栏「范围」里放宽 / 增补材料，或显式指定要我看的章节 / 笔记。`
          const reply = await postAssistantMessageRequest(pid, session.id, { role: 'assistant', content: noText, turnId, status: 'done', baseRevision: st.workspace.revision })
          if (!sameProject()) return
          st.workspace = reply.workspace
          st.notice = sentAttachCount ? `「仅这一轮」${sentAttachCount} 条已随本轮送入（发送后自动清空）` : ''
          return
        }
        const payload = assistantV2ChatPayload(object, historySession, text, receipt.included)
        st.busy = 'send'
        render()
        const { finalText, needRequests, needQuestion, invalidCitations, aborted } = await assistantV2CollectChatStream(pid, payload, st)
        if (!sameProject()) return
        if (aborted) {
          // 作者主动停止：把已生成的部分留成回答，明确标注「已停止生成」，不当作错误
          const reply = await postAssistantMessageRequest(pid, session.id, {
            role: 'assistant', content: finalText, turnId, status: 'done',
            ...(usedModel ? { model: usedModel } : {}),
            baseRevision: st.workspace.revision,
          })
          if (!sameProject()) return
          st.workspace = reply.workspace
          st.streamingText = ''
          st.scrollTop = 1e9
          st.notice = '已停止生成（保留已生成的部分）'
          return
        }
        const reply = await postAssistantMessageRequest(pid, session.id, {
            role: 'assistant', content: finalText, turnId, status: 'done',
            ...(usedModel ? { model: usedModel } : {}),
            ...(needRequests.length ? { readRequests: needRequests, readState: 'pending', ...(needQuestion ? { readQuestion: needQuestion } : {}) } : {}),
            baseRevision: st.workspace.revision,
        })
        if (!sameProject()) return
        st.workspace = reply.workspace
        st.streamingText = ''
        st.scrollTop = 1e9
        {
          const notices = Array.isArray(receipt.notices) ? receipt.notices.filter(Boolean) : []
          if (sentAttachCount) notices.push(`「仅这一轮」${sentAttachCount} 条已随本轮送入（发送后自动清空）`)
          if (receipt.scope && receipt.scope.applied && receipt.scope.excluded) notices.push(`已按范围过滤：范围外 ${receipt.scope.excluded} 段未送入`)
          if (Array.isArray(invalidCitations) && invalidCitations.length) notices.push(`有 ${invalidCitations.length} 处引用编号不在本轮来源中（${invalidCitations.slice(0, 3).join('、')}），已在正文标注「未在来源中核实」`)
          st.notice = notices.join(' ')
        }
        if (needRequests.length && reply.message && appPref('assistantAutoRead', true) !== false) {
          autoReadMsg = reply.message
          autoReadSession = session
        }
        const researchKind = (st.researchKind === 'gap' || st.researchKind === 'framework') ? st.researchKind : ''
        if (researchKind) st.researchKind = ''
        if (researchKind) {
          const artType = researchKind === 'gap' ? 'research_gap' : 'framework_compare'
          const artLabel = researchKind === 'gap' ? '研究缺口' : '理论框架比较'
          try {
            const created = await createAssistantArtifactRequest(pid, {
                sessionId: session.id, type: artType, title: `${artLabel} · ${text.slice(0, 28)}`,
                payload: { kind: artType, question: text, answer: finalText, points: assistantV2ResearchPoints(finalText), model: usedModel ? usedModel.model : '', generatedAt: new Date().toISOString() },
                baseRevision: st.workspace.revision,
            })
            if (!sameProject()) return
            st.workspace = created.workspace
            st.expandedArtifactId = created.artifact ? created.artifact.id : ''
          } catch (e) { st.error = '研究结论保存为成果失败：' + ((e && e.message) || String(e)) }
        }
      } catch (e) {
        if (!sameProject()) return
        st.error = (e && e.message) || String(e)
        st.streamingText = ''
        toast('助手请求失败：' + st.error, 'err')
      } finally {
        if (sameProject()) { st.busy = ''; st.controller = null; render() }
      }
      // 本轮回答完成且 busy 已复位后，自动读取申请的材料并续读一轮（读取失败会自动降级回原「阅读申请」卡）
      if (autoReadMsg) {
        try { await assistantV2AcceptRead(autoReadMsg, autoReadSession, { auto: true }) } catch { /* 不打断本次回答 */ }
      }
    }

    function assistantV2ObjectChapterId(object) {
      if (!object) return ''
      if (object.kind === 'chapter' || object.kind === 'subtree' || object.kind === 'selection') return object.targetId || ''
      return ''
    }

    function assistantV2PlanText(node) {
      return planningPlainText(node)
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
        if (!chapterId) { toast('先选择一节，再检查本节', 'warn'); return }
      }
      if ((kind === 'manuscript') && !flattenOutline(S.data.outline || []).some(x => String(x.node.draft || '').trim())) {
        toast('还没有正文可以审读', 'warn'); return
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
        if (!session) throw new Error('没有可用的助手会话')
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
          chapterId: chapterId || '', label: '审阅基线',
        }
        const items = assistantV2ReviewItems(payload.kind, issues, chapterId)
        const title = kind === 'section'
          ? `本节检查 · ${hit ? (hit.node.title || '未命名章节') : '章节'}`
          : kind === 'outline'
            ? `大纲检查 · ${fmtTime(new Date().toISOString())}`
            : `全稿审读 · ${fmtTime(new Date().toISOString())}`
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
        st.notice = `已生成「${title}」成果卡（${issues.length} 项）。逐项接受 / 忽略或重查不会自动改正文；生成和写入的是成果与快照。`
      } catch (e) {
        if (!sameProject()) return false
        st.error = (e && e.message) || String(e)
        toast('检查失败：' + st.error, 'err')
      } finally {
        if (sameProject() && st.busy === kind) {
          st.busy = ''
          render()
        }
      }
    }

    function assistantV2MemoryTypeLabel(kind) {
      return ({ question: '核心研究问题', thesis: '中心论点', concept: '概念定义', term: '术语约定', counterargument: '反例及拟回应', constraint: '写作要求' })[kind] || '项目约定'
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
        toast('已删除这条项目约定；不会影响过去已保存的回答。')
        return true
      } catch (e) {
        if (sameProject()) toast('删除项目约定失败：' + ((e && e.message) || String(e)), 'err')
        return false
      }
    }

    function assistantV2EditMemoryDialog(item) {
      if (!S.data.project || !item) return
      const pid = S.data.project.id
      const kindSel = h('select', { class: 'wd-input', 'aria-label': '约定类型', dataset: { awMemoryEditKind: '1' } },
        ...ASSISTANT_MEMORY_KIND_OPTIONS.map(([value, label]) => h('option', { value }, label)))
      kindSel.value = item.kind || 'thesis'
      const textIn = h('textarea', { class: 'wd-input wd-form-textarea', rows: '3', maxlength: '1000', dataset: { awMemoryEditText: '1' } })
      textIn.value = String(item.text || '')
      const saveBtn = h('button', { class: 'wd-btn wd-btn-primary', type: 'button', dataset: { awMemoryEditSave: '1' }, onClick: async () => {
        const text = String(textIn.value || '').trim()
        if (!text) { toast('项目约定内容不能为空', 'warn'); return }
        saveBtn.disabled = true
        try {
          const r = await patchAssistantMemoryRequest(pid, item.id, { kind: kindSel.value, text })
          if (!assistantV2SameProject(pid)) return
          assistantV2State.memories = r && r.memory && Array.isArray(r.memory.items) ? r.memory.items : assistantV2State.memories
          closeModal(true)
          closeModal(true)
          assistantV2OpenMemoryDialog()
          render()
          toast('已更新这条项目约定；来源保留不变，不影响过去已保存的回答。')
        } catch (e) { if (assistantV2SameProject(pid)) { toast('更新项目约定失败：' + ((e && e.message) || String(e)), 'err'); saveBtn.disabled = false } }
      } }, '保存修改')
      showModal({
        title: '编辑项目约定', width: 560,
        content: h('div', { class: 'wd-aw-memory-dialog' },
          h('div', { class: 'wd-data-sub' }, '只修改这条约定的类型 / 文字；来源保留不变。'),
          kindSel, textIn,
          h('div', { class: 'wd-data-sub' }, '来源：' + ((item.source && item.source.label) || '作者手动确认') + '。作者明确确认的约定才会被带入，不是证据。'),
        ),
        footer: [
          h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, '取消'),
          saveBtn,
        ],
      })
    }

    function assistantV2OpenMemoryDialog() {
      if (!S.data.project) return
      const pid = S.data.project.id
      const kindSel = h('select', { class: 'wd-input', 'aria-label': '约定类型' },
        ...ASSISTANT_MEMORY_KIND_OPTIONS.map(([value, label]) => h('option', { value }, label)))
      kindSel.value = 'thesis'
      const textIn = h('textarea', { class: 'wd-input wd-form-textarea', rows: '3', maxlength: '1000', dataset: { awMemoryText: '1' }, placeholder: '写一条作者确认过、之后所有提问都要遵守的约定…' })
      const sourceIn = h('input', { class: 'wd-input', type: 'text', maxlength: '200', dataset: { awMemorySource: '1' }, placeholder: '来源说明（可选；默认「作者手动确认」）' })
      const rows = (assistantV2State.memories || []).map(item => h('div', { class: 'wd-aw-memory-row', dataset: { awMemoryItem: item.id } },
        h('div', { class: 'wd-aw-memory-main' },
          h('span', { class: 'wd-aw-art-tag' }, assistantV2MemoryTypeLabel(item.kind)),
          h('span', { class: 'wd-aw-memory-text' }, String(item.text || '').slice(0, 500)),
          h('span', { class: 'wd-aw-muted' }, `来源：${(item.source && item.source.label) || '作者手动确认'}`),
        ),
        h('span', { class: 'wd-aw-memory-acts' },
          h('button', {
            class: 'wd-aw-mini-btn', type: 'button', dataset: { awMemoryEdit: item.id },
            onClick: () => assistantV2EditMemoryDialog(item),
          }, '编辑'),
          h('button', {
            class: 'wd-aw-mini-btn', type: 'button', dataset: { awMemoryDelete: item.id },
            onClick: async () => { const ok = await assistantV2RemoveMemory(item.id); if (ok) { closeModal(); assistantV2OpenMemoryDialog() } },
          }, '删除'),
        ),
      ))
      const saveBtn = h('button', {
        class: 'wd-btn wd-btn-primary', type: 'button', dataset: { awMemorySave: '1' },
        onClick: async () => {
          const text = String(textIn.value || '').trim()
          if (!text) { toast('先写一条项目约定', 'warn'); return }
          saveBtn.disabled = true
          try {
            const r = await createAssistantMemoryRequest(pid, { kind: kindSel.value, text, source: { type: 'manual', label: String(sourceIn.value || '').trim() || '作者手动确认' } })
            if (!assistantV2SameProject(pid)) return
            assistantV2State.memories = r && r.memory && Array.isArray(r.memory.items) ? r.memory.items : []
            render()
            closeModal()
            toast('已保存为项目约定；之后的提问会带入并显示采用范围。')
          } catch (e) { if (assistantV2SameProject(pid)) { toast('保存项目约定失败：' + ((e && e.message) || String(e)), 'err'); saveBtn.disabled = false } }
        },
      }, '保存为约定')
      const content = h('div', { class: 'wd-aw-memory-dialog' },
        h('div', { class: 'wd-data-sub' }, '只放作者确认的约定（研究问题、论点、术语、反例、写作要求）；随提问带入，但不作证据。'),
        h('div', { class: 'wd-aw-memory-list' }, ...(rows.length ? rows : [h('div', { class: 'wd-aw-muted' }, '还没有项目约定。')])),
        h('div', { class: 'wd-aw-memory-form' },
          kindSel, textIn, sourceIn, h('div', { class: 'wd-aw-item-actions' }, saveBtn),
        ),
      )
      showModal({
        title: `项目约定（${(assistantV2State.memories || []).length} 条已确认）`, width: 640, content,
        footer: [h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, '关闭')],
      })
    }

    /** 项目约定：折叠成对象条右侧的一枚芯片（有约定显示「约定 N」，没有显示「约定 +」）；点击开管理弹窗。 */
    function assistantV2MemoryChip() {
      const items = assistantV2State.memories || []
      return h('button', {
        class: 'wd-aw-memory-chip' + (items.length ? '' : ' is-empty'), type: 'button',
        dataset: { awMemoryStrip: '1', awMemoryOpen: '1' },
        title: items.length ? `项目约定（${items.length} 条）：随提问带入，但不作证据` : '添加项目约定',
        'aria-label': items.length ? `项目约定 ${items.length} 条，点开管理` : '添加项目约定',
        onClick: () => assistantV2OpenMemoryDialog(),
      }, items.length ? `约定 ${items.length}` : '约定 +')
    }

    function assistantV2OpenReviewerResponseDialog() {
      if (!S.data.project) return
      const pid = S.data.project.id
      const area = h('textarea', {
        class: 'wd-input wd-form-textarea', rows: '8', maxlength: '16000', dataset: { awReviewerComments: '1' },
        placeholder: '粘贴审稿意见。一行一条；每行会成为一条回应任务。',
      })
      const btn = h('button', {
        class: 'wd-btn wd-btn-primary', type: 'button', dataset: { awReviewerPlan: '1' },
        onClick: async () => {
          const comments = String(area.value || '').trim()
          if (!comments) { toast('先粘贴审稿意见', 'warn'); return }
          btn.disabled = true
          try {
            const tasks = comments.split(/\n+/).map(s => s.trim()).filter(Boolean).slice(0, 80)
              .map((line, i) => ({ id: `rt_${i + 1}`, text: line.slice(0, 2000), status: 'pending' }))
            let session = assistantV2ActiveSession()
            if (!session) session = await assistantV2EnsureServerSession()
            if (!assistantV2SameProject(pid)) return
            if (!session) throw new Error('没有可用的助手会话')
            const created = await createAssistantArtifactRequest(pid, {
                sessionId: session.id, type: 'response_plan', title: `审稿回应 · ${tasks[0].text.slice(0, 22)}`,
                payload: { kind: 'reviewer_response', comments: comments.slice(0, 16000), tasks, letter: '', model: '', generatedAt: '' },
                baseRevision: assistantV2State.workspace ? assistantV2State.workspace.revision : 0,
            })
            if (!assistantV2SameProject(pid)) return
            assistantV2State.workspace = created.workspace
            assistantV2State.expandedArtifactId = created.artifact && created.artifact.id || ''
            assistantV2State.notice = `已把审稿意见拆成 ${tasks.length} 条任务。先核对任务，再点「生成回应稿」；不会自动写正文。`
            closeModal()
            render()
          } catch (e) { if (assistantV2SameProject(pid)) { toast('建立审稿任务失败：' + ((e && e.message) || String(e)), 'err'); btn.disabled = false } }
        },
      }, '拆成任务')
      const content = h('div', { class: 'wd-aw-memory-dialog' },
        h('div', { class: 'wd-data-sub' }, '先拆成任务，再起草回应稿；模型不得编造修改，也不会改正文。'),
        area,
        h('div', { class: 'wd-aw-item-actions' }, btn),
      )
      showModal({ title: '审稿意见 → 任务 → 回应稿', width: 660, content, footer: [h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, '关闭')] })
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
        if (!letter) throw new Error('模型没有返回可用的回应稿')
        const patched = await patchAssistantArtifactRequest(pid, art.id, {
            payload: { ...art.payload, letter, model: r.model || '', generatedAt: r.generatedAt || new Date().toISOString() },
            baseRevision,
        })
        if (!assistantV2SameProject(pid)) return
        st.workspace = patched.workspace
        st.expandedArtifactId = art.id
        st.notice = '回应稿已保存；请核对真实修改与承诺。'
      } catch (e) {
        if (!assistantV2SameProject(pid)) return
        st.error = (e && e.message) || String(e)
        toast('生成回应稿失败：' + st.error, 'err')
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
        st.notice = nextStatus === 'done' ? '已标为已完成（仅任务状态，不代表已改正文）。'
          : '已把这条审稿任务恢复为「待处理」。'
      } catch (e) {
        if (!assistantV2SameProject(pid)) return
        st.error = (e && e.message) || String(e)
        toast('审稿任务状态更新失败：' + st.error, 'err')
      } finally {
        if (assistantV2SameProject(pid)) { st.busy = ''; render() }
      }
    }

    function assistantV2OpenWebSearchDialog() {
      if (!S.data.project) return
      const pid = S.data.project.id
      const qIn = h('input', { class: 'wd-input', type: 'search', placeholder: '输入要检索的关键词（最多 200 字）', maxlength: '200', dataset: { awWebQuery: '1' }, 'aria-label': '外部检索关键词' })
      const resultBox = h('div', { class: 'wd-aw-web-results' })
      let results = []
      const searchBtn = h('button', { class: 'wd-btn wd-btn-primary', type: 'button', dataset: { awWebSearchBtn: '1' }, onClick: async () => {
        const q = String(qIn.value || '').trim()
        if (!q) { toast('先输入检索关键词', 'warn'); return }
        searchBtn.disabled = true
        resultBox.replaceChildren(h('div', { class: 'wd-aw-muted' }, '正在检索…（只发送关键词，不发送正文或笔记）'))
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
          resultBox.replaceChildren(...(rows.length ? rows : [h('div', { class: 'wd-aw-muted' }, '没有返回网页线索；可换一个关键词再试。')]))
          if (rows.length) resultBox.appendChild(h('div', { class: 'wd-aw-item-actions' },
            h('button', { class: 'wd-btn wd-btn-primary', type: 'button', dataset: { awWebSave: '1' }, onClick: async () => {
              const chosen = results.filter((_, i) => { const ck = resultBox.querySelector(`[data-aw-web-result-ck="${i}"]`); return ck && ck.checked })
              if (!chosen.length) { toast('先勾选要保留的网页线索', 'warn'); return }
              try {
                let session = assistantV2ActiveSession()
                if (!session) session = await assistantV2EnsureServerSession()
                if (!assistantV2SameProject(pid)) return
                if (!session) throw new Error('没有可用的助手会话')
                const created = await createAssistantArtifactRequest(pid, { sessionId: session.id, type: 'web_search', title: `外部检索 · ${S.transient.lastWebQuery.slice(0, 28)}`,
                    payload: { kind: 'web_search', query: S.transient.lastWebQuery, provider: 'bing-rss', results: chosen, generatedAt: new Date().toISOString() },
                    baseRevision: assistantV2State.workspace ? assistantV2State.workspace.revision : 0 })
                if (!assistantV2SameProject(pid)) return
                assistantV2State.workspace = created.workspace
                assistantV2State.expandedArtifactId = created.artifact ? created.artifact.id : ''
                assistantV2State.notice = '已把所选网页线索保存为外部检索成果（只作线索，不是证据，未改动正文）。'
                closeModal()
                render()
                toast('已保存外部检索成果')
              } catch (e) { if (assistantV2SameProject(pid)) toast('保存外部检索成果失败：' + ((e && e.message) || String(e)), 'err') }
            } }, '保存所选线索为成果'),
          ))
        } catch (e) {
          if (!assistantV2SameProject(pid)) return
          resultBox.replaceChildren(h('div', { class: 'wd-aw-error' }, (e && e.message) || String(e)))
        }
        if (!assistantV2SameProject(pid)) return
        searchBtn.disabled = false
      } }, '检索')
      qIn.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); searchBtn.click() } })
      const modal = showModal({
        title: '外部网页检索', width: 660,
        content: h('div', { class: 'wd-aw-memory-dialog' },
          h('div', { class: 'wd-data-sub' }, '只发送关键词给 Bing，不发送正文、笔记或项目数据；返回线索不会自动作证据或入库。'),
          h('div', { class: 'wd-set-inline' }, qIn, searchBtn),
          resultBox,
        ),
        footer: [h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, '关闭')],
      })
      try { if (modal && modal.querySelector) setTimeout(() => { try { qIn.focus() } catch { /* ignore */ } }, 30) } catch { /* ignore */ }
    }
