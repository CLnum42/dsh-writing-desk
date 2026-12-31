/* 19z-ai-workspace 拆分：新对话草稿（freshDraft）状态与继承上一会话的来源 / 对象 */

    /** 服务端记录的当前会话（不受「新对话草稿」影响）：用于草稿发送 / 显式新建时继承上一会话的来源与开关。 */
    function assistantV2RawActiveSession() {
      const ws = assistantV2State.workspace
      if (!ws || !Array.isArray(ws.sessions)) return null
      return ws.sessions.find(s => s.id === ws.activeSessionId) || null
    }

    /** 是否已经真正开始过对话：空壳会话（未发送任何内容）不算历史记录，也不能作为继承基准。 */
    function assistantSessionStarted(session) {
      if (!session || typeof session !== 'object') return false
      const msgs = Array.isArray(session.messages) ? session.messages : []
      return msgs.some(m => m && (String(m.content || '').trim() || m.status === 'error'))
    }

    /** 历史列表 / 计数统一只取已开始的会话：兼容清理前遗留的「新对话 · 尚未开始对话」空壳。 */
    function assistantVisibleSessions(ws) {
      const list = ws && Array.isArray(ws.sessions) ? ws.sessions : []
      return list.filter(assistantSessionStarted)
    }

    function assistantV2InheritPrevSession() {
      const ws = assistantV2State.workspace
      if (!ws || !Array.isArray(ws.sessions)) return null
      const started = assistantVisibleSessions(ws)
      return started.find(s => s && s.id === ws.activeSessionId) || started[started.length - 1] || null
    }

    /** 清空新对话草稿里手动改过的来源 / 开关（回到「继承上一会话」的默认）。 */
    function assistantV2ResetFreshEdits() {
      const st = assistantV2State
      st.freshScope = null
      st.freshScopeSet = false
      st.freshContext = null
    }

    /**
     * 新对话草稿的虚拟会话（只用于渲染 / 来源与开关选择，不落盘）：
     * 默认继承上一会话可用笔记来源与两项开关；草稿里改过来源 / 开关则以草稿选择为准。
     */
    function assistantV2DraftSession() {
      const st = assistantV2State
      if (!st || !st.freshDraft) return null
      const prev = assistantV2InheritPrevSession()
      const inherited = prev && typeof assistantInheritedSessionContext === 'function' ? assistantInheritedSessionContext(prev) : null
      const scope = st.freshScopeSet ? st.freshScope : (inherited ? inherited.scope : null)
      const contextOptions = st.freshContext && typeof st.freshContext === 'object'
        ? { writing: st.freshContext.writing !== false, webSearch: st.freshContext.webSearch === true }
        : (inherited ? inherited.context : { writing: true, webSearch: false })
      return {
        id: '__draft__', __draft: true, title: '', messages: [],
        ...(scope && typeof scope === 'object' ? { scope } : {}),
        contextOptions,
        object: assistantV2CurrentObject(),
      }
    }

    /** 草稿里改来源：只改本地草稿状态，不 PATCH、不提前建会话；首次发送建会话时随 body 写入。 */
    function assistantV2DraftScopeCommit(scope) {
      const st = assistantV2State
      if (!st.freshDraft) return false
      st.freshScopeSet = true
      st.freshScope = scope && Array.isArray(scope.items) && scope.items.length
        ? { v: 1, bounded: scope.bounded !== false, items: scope.items.slice(0, typeof ASSISTANT_SCOPE_LIMIT !== 'undefined' ? ASSISTANT_SCOPE_LIMIT : 60) }
        : null
      st.scopePreview = null
      render()
      if (typeof assistantSourceRepaint === 'function') assistantSourceRepaint()
      return true
    }

    /**
     * 「问助手」从全新对话出发（不预建空会话）：
     * - 当前若只是还没提问的空对话会直接复用它（保留已输入草稿与本轮附件）；
     * - 已经在新对话草稿里再次问助手：保留草稿 / 附件，只把写作对象对齐当前写作位置；
     * - 旧会话已有内容：进入新对话草稿，发送时才懒建会话并继承上一会话可用来源 / 开关 / 当前写作对象。
     */
    function assistantV2StartFreshDraft(opts = {}) {
      const st = assistantV2State
      const forceNew = !!(opts && opts.forceNew)
      // 从选区 / 素材「问助手」都回到对话页，不把草稿留在历史 / 来源页面后面
      if (S.ui.awStudio) S.ui.awStudio.sidePage = ''
      const resetTransient = () => {
        st.draft = ''
        st.error = ''
        st.notice = ''
        st.expandedArtifactId = ''
        st.lastReceipt = null
        st.scopePreview = null
        st.refsOpen = false
        st.pendingScrollAnchor = null
        st.scrollTop = 1e9
        st.liveStick = true
        S.ui.awStudio.cardStack = []
        S.ui.awStudio.cardRestore = null
        S.ui.awStudio.receiptMsgId = ''
        S.ui.awStudio.sidePage = ''
      }
      if (!st.workspace) {
        if (!st.freshDraft) {
          const keepErr = st.error
          resetTransient()
          st.error = keepErr
          st.attachments = []
          st.attachmentNotice = ''
          st.object = null
          st.freshDraft = true
          assistantV2ResetFreshEdits()
        }
        return
      }
      if (st.freshDraft && !forceNew) {
        st.object = null
        assistantV2EnsureObject()
        return
      }
      const rawActive = assistantV2RawActiveSession()
      const msgs = rawActive && Array.isArray(rawActive.messages) ? rawActive.messages : []
      const activeIsEmpty = !!rawActive && !msgs.some(m => m && String(m.content || '').trim())
      if (activeIsEmpty && !forceNew) {
        // 已经是空对话：不复用旧状态，但保留它的草稿与本轮附件
        if (st.freshDraft) assistantV2ResetFreshEdits()
        st.object = null
        assistantV2EnsureObject()
        return
      }
      resetTransient()
      st.attachments = []
      st.attachmentNotice = ''
      st.object = null
      st.freshDraft = true
      assistantV2ResetFreshEdits()
      assistantV2EnsureObject()
    }


    function assistantV2ApiHistory(session) {
      return (session && Array.isArray(session.messages) ? session.messages : [])
        .filter(m => m && (m.role === 'user' || m.role === 'assistant') && String(m.content || '').trim())
        .slice(-8)
        .map(m => ({ role: m.role, content: String(m.content).slice(0, 6000) }))
    }

    /** 工作区请求：新流程只带 context（已选来源 id + 写作正文 / 网页搜索开关）；旧调用传 refs 数组时仍按 references 兼容。 */
    function assistantV2ChatPayload(object, session, text, opts) {
      const model = S.ui.model || {}
      const extra = Array.isArray(opts) ? { references: opts } : (opts && typeof opts === 'object' ? opts : {})
      return {
        mode: 'workspace', provider: model.provider, model: model.model, object,
        references: Array.isArray(extra.references) ? extra.references : [],
        ...(extra.context ? { context: extra.context } : {}),
        messages: [...assistantV2ApiHistory(session), { role: 'user', content: text }],
      }
    }


