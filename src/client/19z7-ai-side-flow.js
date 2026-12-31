/* ───────────── 阶段 C：助手侧栏打开 / 关闭 / 懒建会话（19z7） ───────────── */

    /** 打开侧栏（停靠右栏 / 窄窗覆盖层）：与其他右栏任务互斥；未加载工作区先补拉，再聚焦输入框。 */
    async function assistantV2OpenSide(opts = {}) {
      const st = assistantV2State
      if (!assistantV2Enabled() || !S.data.project) return false
      const pid = S.data.project.id
      if (!st.open) {
        const blocked = typeof rightSlotBlockReason === 'function' ? rightSlotBlockReason('assistant') : ''
        if (blocked) { toast(rightSlotBlockMessage(blocked), 'warn'); return false }
        try { if (S.ui.aiw && S.ui.aiw.open && typeof aiwClose === 'function') aiwClose({ silent: true }) } catch { /* ignore */ }
        try { if (S.ui.historyOpen && typeof toggleHistory === 'function') toggleHistory(false) } catch { /* ignore */ }
        try { if (typeof closeDetailDrawer === 'function') closeDetailDrawer() } catch { /* ignore */ }
        try { if (typeof closeAiDrawer === 'function' && S.transient.aiDrawer && S.transient.aiDrawer.open) closeAiDrawer() } catch { /* ignore */ }
        st.open = true
        if (S.ui.awStudio) S.ui.awStudio.sidePage = ''
        // 与全屏一致：每次打开侧栏都从最新消息看起，不因旧滚动位置停在开头 / 隐藏最新回答
        st.pendingScrollAnchor = null
        st.scrollTop = 1e9
        st.liveStick = true
        st.cardStack = []
        st.cardOrigin = ''
        st.cardTriggerEl = null
        if (opts.captureTrigger !== false) {
          try {
            const ae = document.activeElement
            st.openTriggerEl = ae && ae !== document.body ? ae : null
          } catch { st.openTriggerEl = null }
        }
      }
      if (!st.workspace && !st.loading) {
        const keepAtts = Array.isArray(st.attachments) ? st.attachments.slice() : []
        const keepTrigger = st.openTriggerEl
        const pending = assistantV2HydrateProject(pid, { keepOpen: true, keepAttachments: keepAtts, keepTriggerEl: keepTrigger })
        render()
        await pending
        if (!S.data.project || S.data.project.id !== pid || !st.open) return false
      }
      if (!st.workspace) { render(); return true }
      assistantV2EnsureObject()
      render()
      if (typeof assistantDockFocusInput === 'function') assistantDockFocusInput()
      return true
    }

    /** 助手右栏侧边对话开关：用户入口（顶栏 / ⌥⌘A / 选区问助手）默认打开侧栏，不再直接进全屏。 */
    function toggleAssistantV2() {
      if (!assistantV2Enabled() || !S.data.project) return
      if (assistantV2State.open) {
        if (typeof assistantDockCloseUser === 'function') assistantDockCloseUser()
        else closeAssistantV2()
        return
      }
      return assistantV2OpenSide()
    }

    function toggleAssistantV2OrDrawer() {
      if (assistantV2Enabled()) {
        if (S.ui.assistantFull) return assistantStudioClose()
        return toggleAssistantV2()
      }
      toggleAiDrawer()
    }

    function openAssistantV2OrDrawer() {
      if (assistantV2Enabled()) {
        if (S.ui.assistantFull) return
        return assistantV2OpenSide()
      }
      openAiDrawer()
    }

    async function assistantV2EnsureServerSession() {
      const existing = assistantV2ActiveSession()
      if (existing) return existing
      if (!S.data.project || !assistantV2State.workspace) return null
      const pid = S.data.project.id
      const ws = assistantV2State.workspace
      const prev = assistantV2InheritPrevSession()
      const inherited = prev && typeof assistantInheritedSessionContext === 'function' ? assistantInheritedSessionContext(prev) : null
      const draft = typeof assistantV2DraftSession === 'function' ? assistantV2DraftSession() : null
      const object = !S.ui.assistantFull ? assistantV2DefaultObject() : assistantV2CurrentObject()
      // 新对话草稿里已手动改过来源 / 开关则以草稿为准；没改过就用上一会话的继承值。
      const context = draft ? assistantSessionContextOptions(draft) : (inherited ? inherited.context : { writing: true, webSearch: false })
      // 草稿已显式清空来源时不再回落到继承来源；只有非草稿态才按上一会话继承
      const scope = draft
        ? (Object.prototype.hasOwnProperty.call(draft, 'scope') ? draft.scope : null)
        : (inherited ? inherited.scope : null)
      const body = {
        title: ASSISTANT_DEFAULT_SESSION_TITLE,
        baseRevision: ws.revision,
        context,
        ...(scope ? { scope } : {}),
        ...(object ? { object } : {}),
      }
      const r = await createAssistantSessionRequest(pid, body)
      if (!assistantV2SameProject(pid)) return null
      assistantV2State.workspace = r.workspace
      assistantV2State.freshDraft = false
      if (typeof assistantV2ResetFreshEdits === 'function') assistantV2ResetFreshEdits()
      return r.session || assistantV2ActiveSession()
    }


    function assistantV2ObjectChapterId(object) {
      if (!object) return ''
      if (object.kind === 'chapter' || object.kind === 'subtree' || object.kind === 'selection') return object.targetId || ''
      return ''
    }

    function assistantV2PlanText(node) {
      return planningPlainText(node)
    }

