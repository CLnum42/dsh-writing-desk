/* 19z-ai-workspace 拆分：新对话草稿（freshDraft）状态与继承上一会话的来源 / 对象 */

    /** 服务端记录的当前会话（不受「新对话草稿」影响）：用于草稿发送 / 显式新建时继承上一会话的来源与开关。 */
    function assistantV2RawActiveSession() {
      const ws = assistantV2State.workspace
      if (!ws || !Array.isArray(ws.sessions)) return null
      return ws.sessions.find(s => s.id === ws.activeSessionId) || null
    }

    function assistantV2InheritPrevSession() {
      const ws = assistantV2State.workspace
      if (!ws || !Array.isArray(ws.sessions)) return null
      return ws.sessions.find(s => s && s.id === ws.activeSessionId) || ws.sessions[ws.sessions.length - 1] || null
    }

    /**
     * 「问助手」从全新对话出发（不预建空会话）：
     * - 当前若只是还没提问的空对话会直接复用它（保留已输入草稿与本轮附件）；
     * - 已经在新对话草稿里再次问助手：保留草稿 / 附件，只把写作对象对齐当前写作位置；
     * - 旧会话已有内容：进入新对话草稿，发送时才懒建会话并继承上一会话可用来源 / 开关 / 当前写作对象。
     */
    function assistantV2StartFreshDraft() {
      const st = assistantV2State
      const resetTransient = () => {
        st.draft = ''
        st.error = ''
        st.notice = ''
        st.expandedArtifactId = ''
        st.lastReceipt = null
        st.scopePreview = null
        st.refsOpen = false
        st.scrollTop = 1e9
        st.liveStick = true
        S.ui.awStudio.cardStack = []
        S.ui.awStudio.cardRestore = null
        S.ui.awStudio.receiptMsgId = ''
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
        }
        return
      }
      if (st.freshDraft) {
        st.object = null
        assistantV2EnsureObject()
        return
      }
      const rawActive = assistantV2RawActiveSession()
      const msgs = rawActive && Array.isArray(rawActive.messages) ? rawActive.messages : []
      const activeIsEmpty = !!rawActive && !msgs.some(m => m && String(m.content || '').trim())
      if (activeIsEmpty) {
        // 已经是空对话：不复用旧状态，但保留它的草稿与本轮附件
        st.object = null
        assistantV2EnsureObject()
        return
      }
      resetTransient()
      st.attachments = []
      st.attachmentNotice = ''
      st.object = null
      st.freshDraft = true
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


