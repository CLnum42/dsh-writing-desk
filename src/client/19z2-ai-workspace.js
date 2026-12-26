    function assistantV2WebSearchDetail(payload) {
      const results = Array.isArray(payload.results) ? payload.results : []
      return h('div', { class: 'wd-aw-web-search', dataset: { awWebSearchDetail: '1' } },
        h('div', { class: 'wd-aw-muted' }, `检索词：${String(payload.query || '').slice(0, 200)} · 仅线索，需作者核对，不是证据`),
        results.length ? h('ol', { class: 'wd-aw-research-points' }, ...results.map(it => h('li', null,
          h('b', null, String(it.title || '').slice(0, 240)),
          h('div', { class: 'wd-aw-muted' }, String(it.url || '').slice(0, 500)),
          it.snippet ? h('div', null, String(it.snippet).slice(0, 400)) : null,
        ))) : h('div', { class: 'wd-aw-muted' }, '没有网页线索。'),
      )
    }

    function assistantV2ResearchPoints(text) {
      return String(text || '').split(/\r?\n/).map(s => s.replace(/^\s*(?:[-*·•]|\d+[.)、])\s*/, '').trim()).filter(s => s.length >= 4).slice(0, 40)
    }

    function assistantV2ResearchPrompt(kind) {
      const prompts = {
        gap: '请基于本次实际参考，比较这些材料里的研究缺口：已有研究解决了什么、还没有解决什么、我的增量在哪里。用 [R#] 标出依据；没有检索到的部分直接说没查到，不要编造。',
        framework: '请基于本次实际参考，比较其中涉及的理论框架：核心概念、分析层次、适用边界与彼此分歧。用 [R#] 标出依据；没有覆盖的部分直接说没查到，不要用未提供的材料补齐。',
      }
      const text = prompts[kind]
      if (!text) return
      assistantV2State.researchKind = kind
      assistantV2State.draft = text
      assistantV2State.notice = kind === 'gap'
        ? '已把「研究缺口」的提问写进输入框；可补充范围后发送，不会自动调用模型。'
        : '已把「理论框架比较」的提问写进输入框；可补充范围后发送，不会自动调用模型。'
      render()
      setTimeout(() => { try { const el = rootEl && rootEl.querySelector('[data-aw-input]'); if (el) el.focus({ preventScroll: true }) } catch { /* ignore */ } }, 30)
    }

    function assistantV2RecheckReview(art) {
      if (assistantV2State.busy || !art || !art.payload) return
      const kind = art.payload.kind
      if (kind === 'section_audit') return assistantV2RunReport('section', { chapterId: art.payload.chapterId || '', recheckOf: art.id })
      if (kind === 'outline_audit') return assistantV2RunReport('outline', { recheckOf: art.id })
      if (kind === 'manuscript_audit') return assistantV2RunReport('manuscript', { recheckOf: art.id })
      toast('这份成果不是审阅报告，不能重查', 'warn')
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
        st.notice = status === 'accepted' ? '已把这条审阅标记为「接受」；不会自动改正文。'
          : status === 'rejected' ? '已把这条审阅标记为「忽略」。' : '已把这条审阅恢复为「待处理」。'
      } catch (e) {
        if (!sameProject()) return false
        st.error = (e && e.message) || String(e)
        toast('审阅条目更新失败：' + st.error, 'err')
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
      if (!art.payload || art.payload.kind !== 'section_audit') { toast('只有本节检查的条目能生成改写提案', 'warn'); return }
      const issue = (art.payload.issues || [])[issueIndex]
      if (!issue || !issue.quote || !Number.isInteger(issue.start) || !Number.isInteger(issue.end)) { toast('这条审阅没有可定位的原句', 'warn'); return }
      const chapterId = art.payload.chapterId || ''
      const hit = assistantV2ChapterHit(chapterId)
      if (!hit) { toast('原文对应的章节已不存在，请重查', 'warn'); return }
      const draft = String(hit.node.draft || '')
      if (draft.slice(issue.start, issue.end) !== issue.quote) {
        toast('原文已变化，请先点「重查」，再为新的审阅生成改写提案', 'warn'); return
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
        if (!session) throw new Error('没有可用的助手会话')
        const r = await reviseRequest(pid, {
            selection: issue.quote, instruction: issue.suggestion || issue.problem || '请在不改变原意的前提下改写这一句',
            chapterTitle: hit.node.title || '', contextBefore: draft.slice(Math.max(0, issue.start - 60), issue.start),
            contextAfter: draft.slice(issue.end, issue.end + 60), provider: model.provider, model: model.model, stream: false,
        })
        if (!sameProject()) return false
        const after = String(r && r.text || '').trim()
        if (!after) throw new Error('模型没有返回改写文本')
        const anchor = assistantV2TextAnchor(draft, issue.start, issue.end)
        if (!anchor) throw new Error('原句锚点已失效，请重查')
        const created = await createAssistantArtifactRequest(pid, {
            sessionId: session.id, type: 'revision_proposal', title: `改写提案 · ${issue.quote.slice(0, 16)}`,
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
        st.notice = '已生成改写提案；尚未写入正文。核对原句与改后文字后再自己点「应用」。'
      } catch (e) {
        if (!sameProject()) return false
        st.error = (e && e.message) || String(e)
        toast('生成改写提案失败：' + st.error, 'err')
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
      if (!hit) { toast('目标章节已不存在', 'warn'); return }
      if (!after) { toast('这个规划成果没有文本', 'warn'); return }
      const before = assistantV2PlanText(hit.node)
      const baseHash = draftFingerprint(before)
      st.busy = 'proposal'; st.error = ''; st.notice = ''
      render()
      try {
        let session = assistantV2ActiveSession()
        if (!session) session = await assistantV2EnsureServerSession()
        if (!sameProject()) return false
        if (!session) throw new Error('没有可用的助手会话')
        const created = await createAssistantArtifactRequest(pid, {
            sessionId: session.id, type: 'revision_proposal', title: `规划写入提案 · ${hit.node.title || '章节'}`,
            base: { kind: 'plan_append', fingerprint: baseHash, chapterId },
            payload: { kind: 'plan_append', chapterId, chapterTitle: hit.node.title || '', sourceArtifactId: art.id },
            items: [{
              id: 'pw_1', status: 'pending', before: before.slice(0, 12000), after: after.slice(0, 12000),
              reason: '将 AI 生成的规划追加到当前规划末尾；保留已有规划节点与笔记链接。',
              target: { documentType: 'chapterPlan', documentId: chapterId, anchor: { mode: 'append', baseHash } },
            }],
            baseRevision,
        })
        if (!sameProject()) return false
        st.workspace = created.workspace
        st.expandedArtifactId = created.artifact && created.artifact.id || ''
        st.notice = '已生成规划写入提案：只追加到规划末尾，保留已有规划；确认前不会改动规划。'
      } catch (e) {
        if (!sameProject()) return false
        st.error = (e && e.message) || String(e)
        toast('生成规划写入提案失败：' + st.error, 'err')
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
    st.error = '当前修改尚未保存成功，已取消操作'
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
      if (!requested.length) { toast('没有待应用的条目', 'warn'); return }
      const chapterId = art.payload && art.payload.chapterId
      const title = ((assistantV2ChapterHit(chapterId) || {}).node || {}).title || '目标章节'
      const isPlan = art.payload && art.payload.kind === 'plan_append'
      const requestId = `wb-apply:${art.id}:${art.version || 1}:${requested.slice().sort().join(',')}`
      return runArtifactMutation({
        busy: 'writeback',
        confirm: {
          title: '应用修改提案？',
          message: `将把 ${requested.length} 条${isPlan ? '规划追加' : '正文修改'}应用到「${title}」。\n\n写入前会创建自动版本快照；应用后可用「撤销应用」恢复，也可在版本历史里找回。若之后又改过文稿，撤销会提示冲突，不会静默覆盖。`,
          confirmText: isPlan ? '写入规划' : '写入正文',
        },
        requestId,
        artifactId: art.id,
        call: id => applyAssistantArtifactRequest(S.data.project.id, art.id, { requestId: id, itemIds: requested, baseRevision: assistantV2State.workspace.revision }),
        notice: `已应用 ${requested.length} 条修改到${isPlan ? '章节规划' : '正文'}，并创建了应用前版本快照。可在本成果卡「撤销应用」或版本历史里恢复。`,
        failPrefix: '应用修改提案失败：',
      })
    }

    async function assistantV2UndoArtifact(art) {
      const st = assistantV2State
      if (st.busy || !st.workspace || !art || !S.data.project) return
      const undo = art.payload && art.payload.undo
      if (!undo || !undo.versionId || undo.undoneAt) return
      const chapterId = art.payload && art.payload.chapterId
      const title = ((assistantV2ChapterHit(chapterId) || {}).node || {}).title || '目标章节'
      const requestId = `wb-undo:${art.id}:${art.version || 1}`
      return runArtifactMutation({
        busy: 'undo',
        confirm: {
          title: '撤销 AI 写回？',
          message: `将恢复到应用前快照（${undo.versionId}）的「${title}」内容，并把受影响条目还原为「待处理」。\n\n如果应用后又在别处改过文稿，服务器会拒绝撤销，不会静默覆盖。`,
          confirmText: '撤销应用',
        },
        requestId,
        artifactId: art.id,
        call: id => undoAssistantArtifactRequest(S.data.project.id, art.id, { requestId: id, baseRevision: assistantV2State.workspace.revision }),
        notice: '已撤销写回并恢复到应用前快照；受影响条目回到「待处理」，仍可再次审阅。',
        failPrefix: '撤销失败：',
      })
    }

    async function assistantV2RunPlan() {
      const st = assistantV2State
      if (!st.workspace || st.busy || !S.data.project) return
      if (!requireModel()) return
      const object = assistantV2CurrentObject()
      const chapterId = assistantV2ObjectChapterId(object)
      if (!chapterId) { toast('先选择一节，再生成章节规划', 'warn'); return }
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
        if (!session) throw new Error('没有可用的助手会话')
        const r = await planChapterRequest(pid, chapterId, { provider: model.provider, model: model.model })
        if (!sameProject()) return false
        const text = String(r && r.text || '')
        if (!text.trim()) throw new Error('模型没有返回可用的规划文本')
        const title = `章节规划 · ${hit ? (hit.node.title || '未命名章节') : '章节'}`
        const created = await createAssistantArtifactRequest(pid, {
            sessionId: session.id, type: 'structure_proposal', title,
            payload: { kind: 'chapter_plan', chapterId, chapterTitle: hit ? (hit.node.title || '') : '', text: text.slice(0, 100000), wordCount: r.wordCount || 0, context: r.context || {}, model: r.model || '', generatedAt: r.generatedAt || '' },
            baseRevision,
        })
        if (!sameProject()) return false
        st.workspace = created.workspace
        st.expandedArtifactId = created.artifact && created.artifact.id || ''
        st.notice = `已生成「${title}」规划成果。仅供作者审阅，未写入章节规划；应用 / 逐项采纳留待写回批次。`
      } catch (e) {
        if (!sameProject()) return false
        st.error = (e && e.message) || String(e)
        toast('AI 规划生成失败：' + st.error, 'err')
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
      const titleText = (ref && (ref.title || ref.sourceId)) || '未命名来源'
      const titleNode = previewable
        ? h('button', {
            class: 'wd-aw-ref-title is-link', type: 'button', dataset: { awRefOpen: '1' }, title: '在右栏打开这条引用（不离开当前对话）',
            onClick: e => { if (e && e.stopPropagation) e.stopPropagation(); assistantV2OpenRefPreview(ref, e && e.currentTarget) },
          }, titleText)
        : h('span', { class: 'wd-aw-ref-title' }, titleText)
      const session = assistantV2ActiveSession()
      const pinCandidate = !omitted ? assistantV2PinFromRef(ref) : null
      const pinnedNow = pinnedOrigin || (pinCandidate && assistantV2PinList(session).some(p => assistantV2PinKey(p) === assistantV2PinKey(pinCandidate)))
      const locText = assistantRefLocLabel(ref.locator)
      const metaText = `${locText ? `${locText} · ` : ''}${omitted ? `未发送 · ${ASSISTANT_V2_OMIT_LABELS[ref.omitReason] || '省略'}` : `${ref.chars || 0} 字 · 已送入`}${ref.truncated && !omitted ? `（共 ${Number(ref.sourceChars) || '?'} 字，仅送前 ${ref.chars || 0} 字）` : ''}`
      return h('div', { class: 'wd-aw-ref' + (omitted ? ' is-omitted' : ''), dataset: { awRef: '1' } },
        h('div', { class: 'wd-aw-ref-line' },
          citeNo ? h('span', { class: 'wd-aw-cite wd-aw-ref-cite', dataset: { awRefCite: '1' } }, 'R' + citeNo) : null,
          h('span', { class: 'wd-aw-ref-kind' }, ASSISTANT_V2_REF_LABELS[ref.sourceType] || ref.sourceType || '来源'),
          titleNode,
          ...assistantContextBadgeNodes({ ocrNoise: !!ref.ocrNoise, duplicateRef: !!ref.duplicateRef }),
        ),
        h('div', { class: 'wd-aw-ref-foot' },
          h('span', { class: 'wd-aw-ref-meta' }, metaText),
          pinnedOrigin ? h('span', { class: 'wd-aw-ref-pinmark', dataset: { awRefPinned: '1' }, title: '作者钉住：每一轮都优先送入（预算内）' }, '钉住') : null,
          !omitted && !pinnedNow ? h('button', {
            class: 'wd-aw-ref-pin', type: 'button', dataset: { awRefPin: '1' }, title: '钉住：之后每一轮都优先送入这条参考（每会话最多 20 条）',
            onClick: e => { if (e && e.stopPropagation) e.stopPropagation(); assistantV2AddPins(session, [ref]) },
          }, '钉住') : null,
          canLocate ? h('button', {
            class: 'wd-aw-ref-locate', type: 'button', dataset: { awRefLocate: '1' }, title: '定位到对应的原文',
            onClick: e => { if (e && e.stopPropagation) e.stopPropagation(); assistantV2LocateReference(ref) },
          }, '定位原文') : null,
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
          if (!hitRef) { toast('这条旧全文引用对应的文献已不在文献池里', 'warn'); return }
          if (S.ui.mode !== 'library') setSeg('inbox')
          await openLibDetail('ref', hitRef.key)
          if (gone()) return
          return
        }
        if (ref.sourceType === 'fileChunk') {
          toast('「资料」功能已下线，这条历史引用不能再定位原文', 'warn')
          return
        }
        const hit = flattenOutline(S.data.outline || []).find(x => x && x.node && x.node.id === ref.sourceId)
        if (!hit) { toast('这条参考对应的原文已不存在', 'warn'); return }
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
            if (!ok && hasEditor) { try { toast('已跳到这一节，但没在正文里找到引用片段（正文可能已修改）', 'warn') } catch { /* ignore */ } }
          }, 180)
          return
        }
        jumpToXrefTarget(ref.sourceId, ref.title || '')
      } catch (e) {
        toast('定位原文失败：' + ((e && e.message) || String(e)), 'err')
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
        h('div', { class: 'wd-aw-muted' }, `保存自一次关键词检索回执 · ${payload.indexVersion || '索引版本未记录'}`
          + (payload.omittedCount ? ` · 另有 ${payload.omittedCount} 条超出预算未写成证据` : '')
          + ' · 关系列待作者判断，不自动写回任何材料'),
        rows.length ? rows.map((row, i) => h('div', { class: 'wd-aw-evidence-row' },
          h('div', { class: 'wd-aw-evidence-n' }, `E${i + 1}`),
          h('div', { class: 'wd-aw-evidence-main' },
            h('div', { class: 'wd-aw-evidence-claim' }, row.claim || payload.query || '（未写观点）'),
            h('div', { class: 'wd-aw-evidence-material' }, String(row.material || '')),
            h('div', { class: 'wd-aw-muted' }, `${row.source || ''} · ${row.locator || '位置未记录'} · 关系：${row.relation || '待作者判断'}`),
          ),
        )) : h('div', { class: 'wd-aw-art-empty' }, '证据表没有行。'),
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
        h('button', { class: 'wd-aw-mini-btn', type: 'button', dataset: { awRecheck: '1' }, disabled: !!assistantV2State.busy, onClick: () => assistantV2RecheckReview(art) }, '重查'),
        h('span', { class: 'wd-aw-muted' }, stale ? '正文 / 规划在你检查后已变化，报告已过期；请重查，旧条目不再处理。' : '逐项接受 / 忽略只记录态度，不改正文；需要改字时先对具体条目生成改写提案。'),
      )
      const isUncitedNotice = (issue) => !!issue && (issue.kind === 'uncitedRef' || (!issue.chapterId && !!issue.refKey && /尚未引用/.test(String(issue.problem || ''))))
      const rowOf = (issue, i) => {
        const item = assistantV2ReviewItemAt(art, i)
        const status = item ? (item.status || 'pending') : ''
        const canProposal = payload.kind === 'section_audit' && !!item && item.target && item.target.documentType === 'chapterDraft'
        return h('div', { class: 'wd-aw-art-issue' + (status ? ' is-' + status : ''), dataset: { awReviewIssue: i } },
          h('div', { class: 'wd-aw-art-issue-head' },
            h('span', { class: 'wd-aw-art-tag' }, issue.label || issue.categoryLabel || issue.kind || issue.category || '问题'),
            h('span', null, issue.chapterTitle || issue.title || ''),
          ),
          issue.quote ? h('div', { class: 'wd-aw-art-quote' }, String(issue.quote).slice(0, 240)) : null,
          issue.problem ? h('div', null, issue.problem) : null,
          issue.suggestion ? h('div', { class: 'wd-aw-art-sug' }, '建议：' + issue.suggestion) : null,
          item ? h('div', { class: 'wd-aw-item-actions' },
            h('span', { class: 'wd-aw-item-state is-' + status, dataset: { awReviewStatus: item.id } }, ASSISTANT_V2_ITEM_STATUS_LABELS[status] || status),
            status !== 'accepted' ? h('button', {
              class: 'wd-aw-mini-btn', type: 'button', disabled: !!assistantV2State.busy || stale, dataset: { awReviewAccept: item.id },
              onClick: () => assistantV2SetReviewItem(art, item, 'accepted'),
            }, '接受') : null,
            status !== 'rejected' ? h('button', {
              class: 'wd-aw-mini-btn', type: 'button', disabled: !!assistantV2State.busy || stale, dataset: { awReviewReject: item.id },
              onClick: () => assistantV2SetReviewItem(art, item, 'rejected'),
            }, '忽略') : null,
            status !== 'pending' ? h('button', {
              class: 'wd-aw-mini-btn', type: 'button', disabled: !!assistantV2State.busy || stale,
              onClick: () => assistantV2SetReviewItem(art, item, 'pending'),
            }, '恢复待处理') : null,
            canProposal ? h('button', {
              class: 'wd-aw-mini-btn wd-aw-generate-revision', type: 'button', disabled: !!assistantV2State.busy || stale,
              dataset: { awMakeRevision: String(i) }, onClick: () => assistantV2MakeRevisionProposal(art, i),
            }, '生成改写提案') : null,
          ) : null,
        )
      }
      const grouped = { rows: [], uncited: [] }
      issues.forEach((issue, i) => { (isUncitedNotice(issue) ? grouped.uncited : grouped.rows).push(rowOf(issue, i)) })
      const rows = grouped.rows
      if (grouped.uncited.length) rows.push(h('details', { class: 'wd-aw-art-uncited', dataset: { awUncitedGroup: String(grouped.uncited.length) } }, h('summary', null, `另有 ${grouped.uncited.length} 条提示：列在文献池中但全文尚未引用的文献（不影响定稿，可展开逐项忽略）`), ...grouped.uncited))
      if (!rows.length) rows.push(h('div', { class: 'wd-aw-art-empty' }, '这份审阅没有列出问题。'))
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
          h('span', { class: 'wd-aw-art-tag' }, textRev ? `改写 ${i + 1}` : '规划追加'),
          h('span', { class: 'wd-aw-item-state is-' + (item.status || 'pending') }, ASSISTANT_V2_ITEM_STATUS_LABELS[item.status] || item.status || '待处理'),
        ),
        textRev ? h('div', { class: 'wd-aw-art-quote' }, String(item.before || '').slice(0, 300)) : null,
        h('div', { class: 'wd-aw-art-sug' },
          textRev ? '改后：' : '将追加的规划：',
          h('div', { class: 'wd-aw-plan-text' }, String(item.after || '').slice(0, 3000) + (String(item.after || '').length > 3000 ? '\n…' : '')),
        ),
        item.reason ? h('div', { class: 'wd-aw-muted' }, '理由：' + item.reason) : null,
        (item.status === 'pending' || item.status === 'accepted') ? h('div', { class: 'wd-aw-item-actions' },
          h('button', {
            class: 'wd-aw-mini-btn wd-aw-apply-one', type: 'button', dataset: { awApplyItem: item.id },
            disabled: !!assistantV2State.busy || stale, onClick: () => assistantV2ApplyArtifact(art, [item.id]),
          }, '应用这条'),
        ) : null,
      ))
      return h('div', { class: 'wd-aw-proposal', dataset: { awProposal: art.id } },
        h('div', { class: 'wd-aw-muted' }, (textRev
          ? '正文写回提案：写入时按精确字符范围替换，先建版本快照。'
          : '规划写回提案：只追加到本章规划末尾，保留旧规划节点与笔记链接。')
          + (stale ? ' 正文 / 规划已变化，这份提案已过期，请重做审阅后重新生成。' : '')),
        ...rows,
        h('div', { class: 'wd-aw-art-actions' },
          pendingCount ? h('button', {
            class: 'wd-aw-mini-btn', type: 'button', dataset: { awApplyAll: '1' }, disabled: !!assistantV2State.busy || stale,
            onClick: () => assistantV2ApplyArtifact(art),
          }, `应用全部（${pendingCount}）`) : null,
          canUndo ? h('button', {
            class: 'wd-aw-mini-btn', type: 'button', dataset: { awUndo: '1' }, disabled: !!assistantV2State.busy,
            onClick: () => assistantV2UndoArtifact(art),
          }, '撤销应用') : null,
          undo && undo.versionId ? h('span', { class: 'wd-aw-muted' }, undo.undoneAt
            ? `已撤销，应用前快照 ${undo.versionId} 仍保留在版本历史。`
            : `应用前快照：${undo.versionId}`) : null,
        ),
      )
    }
