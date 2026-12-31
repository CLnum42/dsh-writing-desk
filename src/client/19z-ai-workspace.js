    /* ───────────────────────── R3：项目级 AI 助手工作区（assistantWorkspaceV2） ─────────────────────────
     * 开关后的新外壳与旧 AI 抽屉 / 右栏 / 独立任务弹窗并存。工作区文件与接口来自 R2；
     * 这里只负责项目级会话、对象条、参考回执、成果卡与旧接口任务发射，不改旧聊天路径。
     */


    const ASSISTANT_V2_ARTIFACT_LABEL_KEYS = {
      answer: 'awsp.artTypeAnswer', evidence_table: 'awsp.artTypeEvidence', material_digest: 'awsp.artTypeDigest',
      relation_map: 'awsp.artTypeRelation', structure_proposal: 'awsp.artTypeStructure', work_draft: 'awsp.artTypeDraft',
      review_report: 'awsp.artTypeReview', revision_proposal: 'awsp.artTypeRevision', response_plan: 'awsp.artTypeResponse',
      research_gap: 'awsp.artTypeGap', framework_compare: 'awsp.artTypeFramework', web_search: 'awsp.artTypeWeb',
    }
    const ASSISTANT_V2_OBJECT_LABEL_KEYS = {
      chapter: 'awsp.objKindChapter', subtree: 'awsp.objKindSubtree', chapters: 'awsp.objKindChapters', selection: 'awsp.objKindSelection',
      note: 'awsp.objKindNote', 'note-group': 'awsp.objKindNoteGroup', full: 'awsp.objKindFull', project: 'awsp.objKindProject',
    }
    const ASSISTANT_V2_REF_LABEL_KEYS = {
      chapter: 'awsp.refKindChapter', plan: 'awsp.refKindPlan', outline: 'awsp.refKindOutline', note: 'awsp.refKindNote',
      annotation: 'awsp.refKindAnnotation', ref: 'awsp.refKindRef', refFulltext: 'awsp.refKindRefFulltext', fileChunk: 'awsp.refKindFileChunk',
    }
    const ASSISTANT_V2_ARTIFACT_STATUS_LABEL_KEYS = {
      ready: 'awsp.artStatusReady', applied: 'awsp.artStatusApplied', partially_applied: 'awsp.artStatusPartiallyApplied',
      rejected: 'awsp.artStatusRejected', stale: 'awsp.artStatusStale',
    }
    const ASSISTANT_V2_ITEM_STATUS_LABEL_KEYS = {
      pending: 'awsp.itemStatusPending', accepted: 'awsp.itemStatusAccepted', rejected: 'awsp.itemStatusRejected',
      applied: 'awsp.itemStatusApplied', stale: 'awsp.itemStatusStale',
    }
    const ASSISTANT_V2_OMIT_LABEL_KEYS = {
      off: 'awsp.omitOff', budget: 'awsp.omitBudget', duplicate: 'awsp.omitDuplicate', notRelevant: 'awsp.omitNotRelevant', other: 'awsp.omitOther',
    }

    function assistantV2ArtifactTypeLabel(t) {
      return (t && ASSISTANT_V2_ARTIFACT_LABEL_KEYS[t]) ? tr(ASSISTANT_V2_ARTIFACT_LABEL_KEYS[t]) : tr('awsp.artifactFallback')
    }
    function assistantV2ObjectKindLabel(kind) {
      return (kind && ASSISTANT_V2_OBJECT_LABEL_KEYS[kind]) ? tr(ASSISTANT_V2_OBJECT_LABEL_KEYS[kind]) : tr('awsp.objKindGeneric')
    }
    function assistantV2RefKindLabel(sourceType, fallbackText) {
      if (sourceType && ASSISTANT_V2_REF_LABEL_KEYS[sourceType]) return tr(ASSISTANT_V2_REF_LABEL_KEYS[sourceType])
      return fallbackText || sourceType || tr('awsp.sourceFallback')
    }
    function assistantV2ArtifactStatusLabel(st) {
      return (st && ASSISTANT_V2_ARTIFACT_STATUS_LABEL_KEYS[st]) ? tr(ASSISTANT_V2_ARTIFACT_STATUS_LABEL_KEYS[st]) : (st || tr('awsp.artStatusReady'))
    }
    function assistantV2ItemStatusLabel(st) {
      return (st && ASSISTANT_V2_ITEM_STATUS_LABEL_KEYS[st]) ? tr(ASSISTANT_V2_ITEM_STATUS_LABEL_KEYS[st]) : (st || tr('awsp.itemStatusPending'))
    }
    function assistantV2OmitLabel(reason) {
      return (reason && ASSISTANT_V2_OMIT_LABEL_KEYS[reason]) ? tr(ASSISTANT_V2_OMIT_LABEL_KEYS[reason]) : tr('awsp.omitOther')
    }

    function assistantV2Enabled() {
      // 保留对话历史的开关是 R3 新工作区的前置门：关闭时完全不读取 / 写入 ai-workspace，旧入口仍可按原行为工作。
      return appPref('assistantWorkspaceV2', true) !== false && appPref('aiRetainChats', true) !== false
    }

    /** 宽屏（内容宽度 ≥940，与 AI 写作 / 默认右栏同一阈值）：助手工作区常驻右轨；窄屏仍是侧滑层。 */
    function assistantV2DockedRail() {
      if (!assistantV2Enabled() || !assistantV2State.open || !S.data.project) return false
      if (S.ui.assistantFull) return false
      if (S.ui.focusMode) return false
      return typeof rightSlotWidthOk === 'function' ? rightSlotWidthOk() : (((rootEl && rootEl.clientWidth) || (typeof window !== 'undefined' ? window.innerWidth : 0) || 0) >= RIGHT_SLOT_MIN_WIDTH)
    }

    function assistantV2IsOpen() {
      return !!(assistantV2State.open && assistantV2Enabled() && S.data.project && !S.ui.assistantFull)
    }

    /**
     * 写作右栏（① 笔记 / 文献详情，③ 停靠阅读）要露出时调用：
     * 助手若正停靠占据右轨就先收起，把位置让给主面板（否则点击会被静默吞掉）；点顶栏「助手」可原样切回。
     */
    function assistantV2YieldDockForPane() {
      if (!assistantV2DockedRail()) return false
      assistantV2State.open = false
      toast(tr('awsp.assistantTemporarilyHiddenClickAssistant'))
      return true
    }

    function assistantV2ClearState() {
      // 换项目 / 退回首页 / 关闭工作区：先中止在途流，并让旧流持有的 runToken 失效（迟到帧不得写进新项目的单例状态）
      if (assistantV2State.controller) { try { assistantV2State.controller.abort() } catch { /* ignore */ } }
      assistantV2State.controller = null
      assistantV2State.runToken = null
      assistantV2State.open = false
      assistantV2State.freshDraft = false; if (typeof assistantV2ResetFreshEdits === 'function') assistantV2ResetFreshEdits()
      S.ui.assistantFull = false; if (S.ui.awStudio) S.ui.awStudio.sidePage = ''
      assistantV2State.projectId = ''
      assistantV2State.workspace = null
      assistantV2State.loading = false
      assistantV2State.error = ''
      assistantV2State.busy = ''
      assistantV2State.draft = ''
      assistantV2State.object = null
      assistantV2State.scrollTop = 0
      assistantV2State.scrollWrote = -1; assistantV2State.pendingScrollAnchor = null; assistantV2State.chatListStash = null
      assistantV2State.streamingText = ''
      assistantV2State.liveStick = true
      assistantV2State.paintFrame = 0
      assistantV2State.traceFrame = 0
      assistantV2State.refsOpen = false
      assistantV2State.expandedArtifactId = ''
      assistantV2State.notice = ''
      assistantV2State.lastReceipt = null
      assistantV2State.memories = []
      assistantV2State.memoryLoaded = false
      assistantV2State.cardStack = []
      assistantV2State.cardOrigin = ''
      assistantV2State.cardTriggerEl = null
      assistantV2State.attachments = []
      assistantV2State.attachmentNotice = ''
      assistantV2State.scopePreview = null
      assistantV2State.pickerSessionId = ''
      assistantV2State.openTriggerEl = null
    }

    function assistantV2ChapterHit(cid) {
      return cid ? findChapter(S.data.outline || [], cid) : null
    }

    function assistantV2ChapterObject(cid) {
      const hit = assistantV2ChapterHit(cid)
      if (!hit) return null
      const node = hit.node
      const title = String(node.title || '').trim() || assistantFixedObjectText('chapter').title
      return {
        kind: 'chapter', targetId: node.id, targetIds: [],
        title, pathAtTime: title, baseFingerprint: chapterHash(node),
      }
    }

    function assistantV2FullObject() {
      const flat = flattenOutline(S.data.outline || [])
      const fp = flat.map(x => `${x.node.id}:${chapterHash(x.node)}`).join('|')
      const fixed = assistantFixedObjectText('full')
      return { kind: 'full', targetId: '', targetIds: [], title: fixed.title, pathAtTime: fixed.pathAtTime, baseFingerprint: draftFingerprint(fp) }
    }

    function assistantV2ProjectObject() {
      return {
        kind: 'project', targetId: '', targetIds: [], title: assistantFixedObjectText('project').title, pathAtTime: assistantFixedObjectText('project').pathAtTime,
        baseFingerprint: `outline:${S.data.outlineRevision || 0}:${flattenOutline(S.data.outline || []).length}`,
      }
    }

    function assistantV2NoteObject(noteId) {
      const note = (S.data.notes || []).find(n => n && n.id === noteId)
      if (!note) return null
      return {
        kind: 'note', targetId: note.id, targetIds: [], title: String(note.title || '').trim() || assistantFixedObjectText('note').title,
        pathAtTime: assistantFixedObjectText('note').pathAtTime, baseFingerprint: draftFingerprint(String(note.content || '')),
      }
    }

    /** R3 的默认对象只在新会话 / 本轮尚未发过消息时取当前位置；已有消息不会被视图变化回填。 */
    function assistantV2DefaultObject() {
      const seg = currentSeg()
      if (seg === 'body') return assistantV2FullObject()
      if (seg === 'draft' || seg === 'organize') {
        const hit = assistantV2ChapterHit(S.ui.selectedChapterId || '')
        if (hit) return assistantV2ChapterObject(hit.node.id)
        return seg === 'organize' ? assistantV2ProjectObject() : assistantV2FullObject()
      }
      if (seg === 'inbox') {
        const d = S.ui.libDetail
        if (d && d.kind === 'note' && d.id) {
          const noteObject = assistantV2NoteObject(d.id)
          if (noteObject) return noteObject
        }
        return assistantV2ProjectObject()
      }
      return assistantV2ProjectObject()
    }

    function assistantV2ObjectLabel(object) {
      if (!object) return String(tr('awsp.noObjectSelected'))
      const kind = assistantV2ObjectKindLabel(object.kind)
      if (object.kind === 'full' || object.kind === 'project') return kind
      let tail = ''
      if (object.kind === 'selection') tail = String(object.selection && object.selection.excerpt || '').replace(/\s+/g, ' ').slice(0, 24)
      else if (object.kind === 'chapters' || object.kind === 'note-group') tail = String(tr('awsp.objectItemsCount', { n: (object.targetIds || []).length }))
      else if (isAssistantUntitledObjectTitle(object.title) && (object.title || object.kind === 'note')) tail = String(object.kind === 'note' ? tr('outline.untitledNote') : tr('lib.material.untitledSection'))
      else tail = String(object.title || object.targetId || '').replace(/\s+/g, ' ').slice(0, 34)
      return tail ? `${kind} · ${tail}` : kind
    }

    function assistantV2ObjectValue(object) {
      if (!object) return ''
      if (object.kind === 'chapter' || object.kind === 'subtree') return `${object.kind}:${object.targetId || ''}`
      if (object.kind === 'note') return `note:${object.targetId || ''}`
      if (object.kind === 'selection') {
        const s = object.selection || {}
        return `selection:${object.targetId || ''}:${s.start || 0}:${s.end || 0}`
      }
      if (object.kind === 'full') return 'full'
      if (object.kind === 'project') return 'project'
      if (object.kind === 'chapters') return `chapters:${(object.targetIds || []).join(',')}`
      if (object.kind === 'note-group') return `note-group:${(object.targetIds || []).join(',')}`
      return object.kind || ''
    }

    function assistantV2SelectionObject(sel) {
      if (!sel || !sel.chapterId) return null
      const hit = assistantV2ChapterHit(sel.chapterId)
      if (!hit) return null
      const start = Math.max(0, Number(sel.start) || 0)
      const end = Math.max(start, Number(sel.end) || 0)
      if (end <= start) return null
      const title = String(hit.node.title || '').trim() || tr('lib.material.untitledSection')
      return {
        kind: 'selection', targetId: sel.chapterId, targetIds: [], title: buildAssistantSelectionObjectTitle(title),
        pathAtTime: title, baseFingerprint: chapterHash(hit.node),
        selection: { start, end, excerpt: String(sel.text || '').slice(0, 4000), occurrence: 0 },
      }
    }

    function assistantV2ObjectOptions() {
      const out = []
      const seen = new Set()
      const add = (value, label, object) => {
        if (!value || !object || seen.has(value)) return
        seen.add(value)
        out.push({ value, label, object })
      }
      const cur = assistantV2CurrentObject()
      if (cur) add(assistantV2ObjectValue(cur), assistantV2ObjectLabel(cur), cur)
      for (const item of flattenOutline(S.data.outline || [])) {
        const node = item.node
        const title = String(node.title || '').trim() || tr('lib.material.untitledSection')
        add(`chapter:${node.id}`, `${assistantV2ObjectKindLabel('chapter')} · ${title}`, assistantV2ChapterObject(node.id))
      }
      if (S.transient.sel) {
        const selectionObject = assistantV2SelectionObject(S.transient.sel)
        if (selectionObject) add(assistantV2ObjectValue(selectionObject), `${assistantV2ObjectKindLabel('selection')} · ${selectionObject.selection.excerpt.replace(/\s+/g, ' ').slice(0, 24)}`, selectionObject)
      }
      const detail = S.ui.libDetail
      if (detail && detail.kind === 'note' && detail.id) {
        const noteObject = assistantV2NoteObject(detail.id)
        if (noteObject) add(`note:${noteObject.targetId}`, `${assistantV2ObjectKindLabel('note')} · ${noteObject.title}`, noteObject)
      }
      add('full', tr('awsp.objKindFull'), assistantV2FullObject())
      add('project', tr('awsp.objKindProject'), assistantV2ProjectObject())
      return out
    }

    function assistantV2ActiveSession() {
      if (assistantV2State.freshDraft) return null
      const ws = assistantV2State.workspace
      if (!ws || !Array.isArray(ws.sessions)) return null
      return ws.sessions.find(s => s.id === ws.activeSessionId) || null
    }

    function assistantV2CurrentObject() {
      return assistantV2State.object || assistantV2DefaultObject()
    }

    function assistantV2EnsureObject(force) {
      if (!assistantV2State.workspace) return
      if (!force && assistantV2State.object) return
      const session = assistantV2ActiveSession()
      // Q-18：会话创建时记录过写作上下文（如「本节材料包 · 2.1」）就沿用会话自己的，不再跟着当前视图漂回「全稿」
      if (session && session.object && typeof session.object === 'object') { assistantV2State.object = session.object; return }
      const msgs = session && Array.isArray(session.messages) ? session.messages : []
      let last = null
      for (let i = msgs.length - 1; i >= 0; i--) {
        if (msgs[i] && msgs[i].role === 'user' && msgs[i].turn && msgs[i].turn.object) { last = msgs[i].turn.object; break }
      }
      assistantV2State.object = last || assistantV2DefaultObject()
    }

    async function assistantV2FetchWorkspace(pid) {
      if (!pid) return false
      assistantV2State.loading = true
      assistantV2State.error = ''
      try {
        const r = await fetchAssistantWorkspaceRequest(pid)
        if (!S.data.project || S.data.project.id !== pid || assistantV2State.projectId !== pid) return false
        assistantV2State.workspace = r && r.workspace ? r.workspace : null
        if (assistantV2State.workspace) assistantV2EnsureObject(true)
        return true
      } catch (e) {
        if (assistantV2State.projectId === pid) assistantV2State.error = (e && e.message) || String(e)
        return false
      } finally {
        if (assistantV2State.projectId === pid) assistantV2State.loading = false
      }
    }

    async function assistantV2HydrateProject(pid, opts = {}) {
      if (!assistantV2Enabled()) { assistantV2ClearState(); return }
      const keepOpen = !!(opts && opts.keepOpen)
      const keepAtts = opts && Array.isArray(opts.keepAttachments) ? opts.keepAttachments.slice() : null
      const keepTrigger = opts && opts.keepTriggerEl ? opts.keepTriggerEl : null
      const keepFull = !!(opts && opts.keepFull)
      const keepDockReturn = !!(opts && opts.keepDockReturn)
      assistantV2ClearState()
      if (keepFull) S.ui.assistantFull = true
      if (keepDockReturn) S.ui.awStudio.returnToDock = true
      assistantV2State.projectId = pid
      if (keepOpen) assistantV2State.open = true
      if (keepAtts) assistantV2State.attachments = keepAtts
      if (keepTrigger) assistantV2State.openTriggerEl = keepTrigger
      await assistantV2FetchWorkspace(pid)
      if (assistantV2Enabled() && assistantV2State.projectId === pid) await assistantV2FetchMemory(pid)
    }

    async function assistantV2FetchMemory(pid) {
      if (!pid) return false
      try {
        const r = await fetchAssistantMemoryRequest(pid)
        if (!S.data.project || S.data.project.id !== pid || assistantV2State.projectId !== pid) return false
        assistantV2State.memories = r && r.memory && Array.isArray(r.memory.items) ? r.memory.items : []
        assistantV2State.memoryLoaded = true
        return true
      } catch { return false }
    }

    function assistantV2CloseAndReset() {
      assistantV2ClearState()
    }

    function assistantV2ScheduleRenderAfterSettings() {
      if (typeof document === 'undefined' || !document.querySelector) return
      let ticks = 0
      const tick = () => {
        if (!S.data.project) return
        if (document.querySelector('.wd-settings-panel') && ticks++ < 100) { setTimeout(tick, 200); return }
        render()
      }
      setTimeout(tick, 200)
    }

    function assistantV2PrefChanged(enabled) {
      if (!enabled) {
        assistantV2ClearState()
        closeAiDrawer()
        assistantV2ScheduleRenderAfterSettings()
        return
      }
      if (!S.data.project) return
      const pid = S.data.project.id
      assistantV2HydrateProject(pid).then(() => { if (assistantV2Enabled()) assistantV2ScheduleRenderAfterSettings() })
    }

    function closeAssistantV2() {
      if (!assistantV2State.open) return
      if (typeof assistantPickerClose === 'function') assistantPickerClose()
      assistantV2State.open = false; if (S.ui.awStudio) S.ui.awStudio.sidePage = ''
      if (assistantV2State.freshDraft) {
        // 关闭侧栏即放弃未发送的新对话草稿，回到原来的活动会话（不留下「新对话」空壳）
        assistantV2State.freshDraft = false
        if (typeof assistantV2ResetFreshEdits === 'function') assistantV2ResetFreshEdits()
        assistantV2State.draft = ''
        assistantV2State.object = null
        assistantV2State.error = ''
        assistantV2State.notice = ''
        assistantV2State.expandedArtifactId = ''
        assistantV2State.lastReceipt = null
        assistantV2State.scopePreview = null
        assistantV2State.refsOpen = false
        S.ui.awStudio.cardStack = []
        S.ui.awStudio.cardRestore = null
        S.ui.awStudio.receiptMsgId = ''
      }
      assistantV2State.cardStack = []
      assistantV2State.cardOrigin = ''
      assistantV2State.cardTriggerEl = null
      assistantV2State.openTriggerEl = null
      assistantV2State.attachments = []
      assistantV2State.attachmentNotice = ''
      render()
    }

    function assistantV2Notice(text, kind) {
      assistantV2State.notice = text || ''
      if (kind === 'error') assistantV2State.error = text || ''
    }

    /** 新建 / 切换助手会话共用的转场：置忙 → 请求 → 同项目才回写工作区并清空草稿 / 对象 / 展开态 → 出错提示。 */
    async function assistantV2SessionTransition(requestFn, failPrefix) {
      if (assistantV2State.busy || !assistantV2State.workspace || !S.data.project) return
      const pid = S.data.project.id
      assistantV2State.busy = 'session'; assistantV2State.error = ''
      if (S.ui.awStudio) S.ui.awStudio.sidePage = ''
      render()
      try {
        const r = await requestFn(pid)
        if (!S.data.project || S.data.project.id !== pid) return
        assistantV2State.workspace = r.workspace
        assistantV2State.freshDraft = false
        if (typeof assistantV2ResetFreshEdits === 'function') assistantV2ResetFreshEdits()
        assistantV2State.draft = ''
        assistantV2State.object = null
        // 切 / 新建会话后落到最新一条（1e9 = 「到底」，由 assistantV2SetScrollTop 夹到真实高度）
        assistantV2State.pendingScrollAnchor = null; assistantV2State.scrollTop = 1e9; assistantV2State.liveStick = true
        assistantV2State.expandedArtifactId = ''
        assistantV2State.lastReceipt = null
        assistantV2EnsureObject()
      } catch (e) {
        assistantV2Notice((e && e.message) || String(e), 'error')
        toast(tr('awsp.requestFailedWithReason', { prefix: failPrefix, msg: (e && e.message) || tr('settings.unknownError') }), 'err')
      } finally {
        assistantV2State.busy = ''
        render()
      }
    }

    async function assistantV2NewSession() {
      const prev = assistantV2InheritPrevSession()
      const inherited = typeof assistantInheritedSessionContext === 'function' ? assistantInheritedSessionContext(prev) : null
      return assistantV2SessionTransition(
        pid => createAssistantSessionRequest(pid, {
          title: ASSISTANT_DEFAULT_SESSION_TITLE, baseRevision: assistantV2State.workspace.revision,
          ...(inherited ? { scope: inherited.scope, context: inherited.context } : {}),
        }),
        tr('awsp.failedCreateAssistantChat'),
      )
    }

    async function assistantV2SetActiveSession(sid) {
      if (!sid) return
      const ws = assistantV2State.workspace
      if (ws && ws.activeSessionId === sid) {
        if (!assistantV2State.freshDraft) return
        // 从新对话草稿回到服务端当前会话：active 未变，不需要 PATCH，只恢复本地视图状态
        assistantV2State.freshDraft = false
        if (typeof assistantV2ResetFreshEdits === 'function') assistantV2ResetFreshEdits()
        assistantV2State.draft = ''
        assistantV2State.object = null
        assistantV2State.error = ''
        assistantV2State.notice = ''
        assistantV2State.expandedArtifactId = ''
        assistantV2State.lastReceipt = null
        assistantV2State.scopePreview = null
        assistantV2State.refsOpen = false
        assistantV2State.pendingScrollAnchor = null; assistantV2State.scrollTop = 1e9; assistantV2State.liveStick = true
        S.ui.awStudio.cardStack = []
        S.ui.awStudio.cardRestore = null
        S.ui.awStudio.receiptMsgId = ''
        assistantV2EnsureObject()
        render()
        return
      }
      return assistantV2SessionTransition(
        pid => updateAssistantSessionRequest(pid, sid, { active: true, baseRevision: assistantV2State.workspace.revision }),
        tr('awsp.failedSwitchAssistantChat'),
      )
    }

    /** 把当前会话的「写作上下文」对象存回会话记录（Q-18）：切到别的视图再回来不会变回「全稿」。 */
    async function assistantV2PatchSessionObject(object) {
      if (!object || !S.data.project || !assistantV2State.workspace) return
      const pid = S.data.project.id
      let session = assistantV2ActiveSession()
      if (!session) { session = await assistantV2EnsureServerSession(); if (!session) return }
      try {
        const r = await updateAssistantSessionRequest(pid, session.id, { object, baseRevision: assistantV2State.workspace.revision })
        if (assistantV2SameProject(pid) && r && r.workspace) assistantV2State.workspace = r.workspace
      } catch { /* 持久化失败不影响当前对话使用 */ }
    }

    function assistantV2SameProject(pid) {
      return !!(pid && S.data.project && S.data.project.id === pid && assistantV2State.projectId === pid)
    }

    function assistantV2PaintLiveNow() {
      if (!rootEl) return
      const el = rootEl.querySelector('.wd-aw-live-text')
      if (el) assistantV2FillMarkdown(el, assistantV2State.streamingText || tr('awsp.organizingAnswer'), { streaming: true, citeMap: assistantV2LiveCiteMap(), memMap: assistantV2MemCiteMap(), decorateCite: assistantV2DecorateCitation })
      assistantV2StickNow()
    }

    /** 流式增量合并到下一帧再重绘（一帧最多一次），避免每个 delta 都重建 DOM。没有 rAF 的环境（测试）同步重绘。 */
    function assistantV2PaintLive() {
      if (typeof requestAnimationFrame !== 'function') { assistantV2PaintLiveNow(); return }
      const st = assistantV2State
      if (st.paintFrame) return
      st.paintFrame = requestAnimationFrame(() => { st.paintFrame = 0; assistantV2PaintLiveNow() })
    }

    /** 流式期间的引用表：优先用本轮服务端 refs 事件推送的已读片段；旧流程回退到最近回执。 */
    function assistantV2LiveCiteMap() {
      const st = assistantV2State
      if (Array.isArray(st.liveRefs) && st.liveRefs.length) return assistantV2CiteMapFromRefs(st.liveRefs)
      const r = st.lastReceipt
      const list = r && Array.isArray(r.candidates) ? r.candidates.filter(x => x && x.included === true) : []
      const map = {}
      list.forEach((x, i) => { map['R' + (Number(x.citeIndex) || (i + 1))] = x })
      return map
    }

    /** R# → ref 映射：优先用回执里的 citeIndex；旧消息没有 citeIndex 时按 included 顺序回退编号。 */
    function assistantV2CiteMapFromRefs(refs) {
      const list = Array.isArray(refs) ? refs.filter(r => r && r.included === true) : []
      const map = {}
      let n = 0
      list.forEach(r => {
        const explicit = Math.floor(Number(r.citeIndex))
        n = explicit >= 1 ? explicit : n + 1
        map['R' + n] = r
      })
      return map
    }

    /** M# → 项目约定 映射（与 prompt 里的编号一致：memories 按序取前 30 条）。 */
    function assistantV2MemCiteMap() {
      const list = Array.isArray(assistantV2State.memories) ? assistantV2State.memories.filter(m => m && String(m.text || '').trim()).slice(0, 30) : []
      const map = {}
      list.forEach((m, i) => { map['M' + (i + 1)] = m })
      return map
    }

    function assistantV2CiteLabel(ref) {
      const kind = assistantV2RefKindLabel(ref && ref.sourceType)
      const locator = String((ref && ref.locator) || '')
      return [kind, String((ref && ref.title) || ''), locator].filter(Boolean).join(' · ')
    }

    /**
     * 把回答里的引用占位换成 chip：[R#] → 可点按钮（点开素材预览弹窗），[M#] → 不可点的约定 chip（title 显示约定文本）。
     * 未知编号（模型幻觉出的 [R9] 等）返回 false，由 assistantV2FillMarkdown 清掉，不静默给假链接。
     */
    /** P2：引用 chip 带页码 / 小节（仅文献全文来源；「第 12 页」「§Method」），一眼看出依据在哪 */
    function assistantV2CiteLocShort(ref) {
      if (!ref) return ''
      const loc = String(ref.locator || '')
      if (!loc) return ''
      const m = loc.match(/第\s*(\d+)\s*页/)
      if (m) return String(tr('awsp.p', { n: m[1] }))
      const pr = loc.match(/p\.?\s*(\d+)(?:\s*[-–—~]\s*(\d+))?/i)
      if (pr) return 'p.' + pr[1] + (pr[2] ? '–' + pr[2] : '')
      const sec = loc.match(/§([^·]+)/)
      if (sec && sec[1].trim()) return '§' + sec[1].trim().slice(0, 14)
      return ''
    }

    function assistantV2DecorateCitation(mk, opts) {
      const key = String((mk && mk.getAttribute && mk.getAttribute('data-cite')) || '')
      const parent = mk && mk.parentElement
      if (!parent || !key) return false
      if (key[0] === 'R') {
        const ref = opts && opts.citeMap ? opts.citeMap[key] : null
        if (!ref) return false
        const label = String(tr('awsp.viewCitation', { key, label: assistantV2CiteLabel(ref) }))
        const locShort = assistantV2CiteLocShort(ref)
        const chip = h('button', {
          class: 'wd-aw-cite', type: 'button', dataset: { awCite: '1', cite: key }, title: label, 'aria-label': label,
          onClick: e => {
            if (e && e.stopPropagation) e.stopPropagation()
            if (typeof assistantCitePopClose === 'function') assistantCitePopClose()
            assistantV2OpenRefPreview(ref, e && e.currentTarget)
          },
        }, key, locShort ? h('span', { class: 'wd-aw-cite-loc', dataset: { awCiteLoc: '1' } }, locShort) : null)
        if (typeof assistantCiteHoverBind === 'function') assistantCiteHoverBind(chip, ref)
        parent.insertBefore(chip, mk)
        parent.removeChild(mk)
        return true
      }
      if (key[0] === 'M') {
        const mem = opts && opts.memMap ? opts.memMap[key] : null
        if (!mem) return false
        const chip = h('span', { class: 'wd-aw-cite is-mem', dataset: { awCiteMem: key }, title: String(tr('awsp.projectConvention', { key, text: String(mem.text || '') })) }, key)
        parent.insertBefore(chip, mk)
        parent.removeChild(mk)
        return true
      }
      return false
    }

    /**
     * 点引用：优先在右槽打开只读「引用卡片」（全屏工作台右栏 / 停靠助手面板）；
     * 没有可用右槽（①素材页、②规划稿等）才退回老的模态预览 / 定位。
     */
    async function assistantV2OpenRefPreview(ref, trigger) {
      if (!ref || !S.data.project) return
      if (typeof assistantRefCardSupports === 'function' && assistantRefCardSupports(ref) && assistantCardSurface() && assistantCardOpen(ref, { trigger })) return
      if (materialPeekPreviewable(ref)) {
        openMaterialPeek(ref)
        return
      }
      await assistantV2LocateReference(ref)
    }

    /** 消息正文节点：用户消息纯文本；助手回答按 Markdown 渲染，[R#] 按本轮来源表替换为可点 chip。 */
    function assistantV2MessageTextNode(msg, isUser, refs) {
      const box = h('div', { class: 'wd-aw-text' + (isUser ? '' : ' wd-aw-md'), dataset: { awText: '1' } })
      if (isUser) { box.textContent = String(msg.content || ''); return box }
      assistantV2FillMarkdown(box, msg.content, {
        streaming: false,
        citeMap: assistantV2CiteMapFromRefs(refs || msg.refs),
        memMap: assistantV2MemCiteMap(),
        decorateCite: assistantV2DecorateCitation,
      })
      return box
    }
