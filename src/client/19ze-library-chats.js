    /* ───────────────────────── B3：素材 →「对话」页签（ai-workspace.json 的 sessions 作为唯一事实源） ─────────────────────────
     * 左：分类（全部 / 星标 / 按对象类型） + 搜索｜中：会话清单（星标置顶、标题、对象标签、条数、时间、行操作）｜
     * 右：对话详情（复用 assistantV2RenderMessage：Markdown / 引用可点弹窗 / 阅读申请卡片 / 成果卡；editable 逐条编辑删除）。
     * 宽屏助手停靠（awDock）时右栏被助手占用：点会话 = 切到助手并打开该会话；要编辑消息关闭助手后在右栏详情编辑。
     */

    const LIB_CHATS_OBJECT_GROUPS = [
      ['chapter', 'libChats.objChapter'], ['full', 'libChats.objFull'], ['material', 'libChats.objMaterial'], ['project', 'libChats.objProject'],
    ]
    const LIB_CHATS_SCOPE_LABELS = { all: 'libChats.scopeAll', starred: 'libChats.scopeStarred' }


    function libChatsEnabled() {
      return appPref('assistantWorkspaceV2', true) !== false && appPref('aiRetainChats', true) !== false
    }

    function libChatsReset() {
      S.transient.libChatsState = { pid: '', workspace: null, loading: false, error: '', loadedAt: '', editingId: '', editDraft: '', editError: '', saving: '' }
    }

    function libChatsCurrentPid() {
      return S.data.project ? S.data.project.id : ''
    }

    /** 取最新工作区：助手面板打开 / 停靠时以 assistantV2State.workspace 为准（同一份文档，谁新用谁）。 */
    function libChatsWorkspace() {
      const pid = libChatsCurrentPid()
      if (!pid) return null
      const aw = assistantV2State.projectId === pid && assistantV2State.workspace ? assistantV2State.workspace : null
      const lc = S.transient.libChatsState.pid === pid ? S.transient.libChatsState.workspace : null
      if (aw && (!lc || (aw.revision || 0) >= (lc.revision || 0))) {
        S.transient.libChatsState.workspace = aw
        S.transient.libChatsState.pid = pid
        return aw
      }
      return lc
    }

    function libChatsSetWorkspace(ws) {
      const pid = libChatsCurrentPid()
      if (!ws || !pid) return
      S.transient.libChatsState.pid = pid
      S.transient.libChatsState.workspace = ws
      if (assistantV2State.projectId === pid || !assistantV2State.projectId) {
        if (!assistantV2State.projectId) assistantV2State.projectId = pid
        assistantV2State.workspace = ws
        if (assistantV2State.open) assistantV2EnsureObject()
      }
    }

    async function libChatsLoad(pid) {
      if (!pid) return false
      // 同一项目的请求已在途才去重；旧项目的请求还没回来时切到新项目，必须允许新项目立即发起（旧回包按 pid 丢弃）
      if (S.transient.libChatsState.loading && S.transient.libChatsState.pid === pid) return false
      if (S.transient.libChatsState.pid === pid && S.transient.libChatsState.workspace) return true
      S.transient.libChatsState.pid = pid
      S.transient.libChatsState.loading = true
      S.transient.libChatsState.error = ''
      try {
        const r = await fetchAssistantWorkspaceRequest(pid)
        if (!S.data.project || S.data.project.id !== pid || S.transient.libChatsState.pid !== pid) return false
        libChatsSetWorkspace(r && r.workspace ? r.workspace : null)
        return true
      } catch (e) {
        if (S.transient.libChatsState.pid === pid) S.transient.libChatsState.error = (e && e.message) || String(e)
        return false
      } finally {
        if (S.transient.libChatsState.pid === pid) S.transient.libChatsState.loading = false
      }
    }

    /** ① 素材左栏「AI 对话」类别的会话计数（只数已开始的会话，与列表 / 侧栏同一口径；异步载入 / 会话增删后原地刷新）。 */
    function libChatsRefreshCategoryCount() {
      if (!rootEl || typeof rootEl.querySelectorAll !== 'function') return
      const n = (libChatsEnabled() && libChatsWorkspace()) ? assistantVisibleSessions(libChatsWorkspace()).length : 0
      for (const el of rootEl.querySelectorAll('.wd-lib-cat-chats .wd-note-nav-n')) el.textContent = String(n)
    }

    function libChatsEnsureLoaded() {
      const pid = libChatsCurrentPid()
      if (!pid || !libChatsEnabled()) return
      if (S.transient.libChatsState.pid === pid && (S.transient.libChatsState.workspace || S.transient.libChatsState.loading)) return
      libChatsLoad(pid).then(ok => {
        if (!ok || !S.data.project || S.data.project.id !== pid) return
        if (S.ui.mode === 'library' && S.ui.noteView === 'board') {
          // ② 大纲右栏只重绘右栏素材池（同步类型切换上的对话 / 笔记计数），不重建中栏规划稿编辑器
          refreshMaterialViews()
        } else if (S.ui.libTab === 'chats' && S.ui.mode === 'library') {
          refreshRegion('lib')
        } else {
          libChatsRefreshCategoryCount()
        }
      })
    }

    function libChatsObjectOf(session) {
      const msgs = session && Array.isArray(session.messages) ? session.messages : []
      for (const m of msgs) {
        if (m && m.role === 'user' && m.turn && m.turn.object) return m.turn.object
      }
      return null
    }

    function libChatsObjectGroup(object) {
      const kind = object && object.kind
      if (kind === 'chapter' || kind === 'subtree' || kind === 'chapters' || kind === 'selection') return 'chapter'
      if (kind === 'full') return 'full'
      if (kind === 'note' || kind === 'note-group') return 'material'
      return kind ? 'project' : ''
    }

    function libChatsObjectLabel(session) {
      const obj = libChatsObjectOf(session)
      if (!obj) return tr('libChats.noTargetObject')
      const group = libChatsObjectGroup(obj)
      const pair = LIB_CHATS_OBJECT_GROUPS.find(x => x[0] === group)
      const gl = tr(pair ? pair[1] : 'libChats.objGeneric')
      const detailTitle = String((obj && (obj.title || (obj.targetTitle || ''))) || '').trim()
      if (!detailTitle) return gl
      // 对象标题与组标签同名（如「全稿 · 全稿」「项目 · 整个项目」）时不重复拼接
      if (detailTitle === LIB_CHATS_GROUP_FIXED_TITLES[group] || (group === 'project' && detailTitle === '整个项目')) return gl
      return `${gl} · ${detailTitle}`
    }

    function libChatsSessions(ws) {
      const list = assistantVisibleSessions(ws).slice()
      // 星标置顶；同组按更新时间倒序
      return list.sort((a, b) => (Number(!!b.pinned) - Number(!!a.pinned)) || String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')) || String(a.id).localeCompare(String(b.id)))
    }

    function libChatsVisibleSessions(ws) {
      const scope = S.ui.chatScope || 'all'
      const q = String(S.ui.chatFilter || '').trim().toLowerCase()
      return libChatsSessions(ws).filter(s => {
        if (scope === 'starred') { if (s.pinned !== true) return false }
        else if (LIB_CHATS_OBJECT_GROUPS.some(g => g[0] === scope)) {
          if (libChatsObjectGroup(libChatsObjectOf(s)) !== scope) return false
        }
        if (q) {
          const inTitle = String(s.title || '').toLowerCase().includes(q)
          const inMsgs = (s.messages || []).some(m => String(m && m.content || '').toLowerCase().includes(q))
          if (!inTitle && !inMsgs) return false
        }
        return true
      })
    }

    function libChatsScopeLabel() {
      const scope = S.ui.chatScope || 'all'
      if (scope === 'starred') return tr('libChats.scopeStarredLong')
      if (LIB_CHATS_SCOPE_LABELS[scope]) return tr(LIB_CHATS_SCOPE_LABELS[scope])
      const pair = LIB_CHATS_OBJECT_GROUPS.find(g => g[0] === scope)
      return pair ? tr('libChats.scopeGroupLabel', { name: tr(pair[1]) }) : tr('libChats.scopeAll')
    }

    function libChatsTimeLabel(iso) {
      const s = String(iso || '')
      if (!s) return ''
      const d = new Date(s)
      if (isNaN(d.getTime())) return s
      const now = new Date()
      const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate()
      const pad = n => String(n).padStart(2, '0')
      return sameDay ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
    }

    /** 统一的会话写操作：带 baseRevision；409 时提示并重新载入。 */
    async function libChatsCall(method, path, body, expectedPid) {
      const pid = libChatsCurrentPid()
      if (!pid) return null
      if (expectedPid && expectedPid !== pid) return null
      const ws = libChatsWorkspace()
      const payload = Object.assign({}, body || {}, ws && ws.revision != null && (body && body.baseRevision === undefined) ? { baseRevision: ws.revision } : {})
      try {
        const r = await assistantWorkspaceCallRequest(pid, path, method, payload)
        if (!S.data.project || S.data.project.id !== pid) return null
        if (r && r.workspace) libChatsSetWorkspace(r.workspace)
        return r
      } catch (e) {
        const code = e && e.code
        if (code === 'ASSISTANT_WORKSPACE_CONFLICT' || (e && e.status === 409)) {
          toast(tr('libChats.chatWasUpdatedHasBeen'))
          S.transient.libChatsState.workspace = null
          await libChatsLoad(pid)
          refreshMaterialViews()
          return null
        }
        if (S.data.project && S.data.project.id === pid) toast(tr('libChats.chatOperationFailed', { v1: (((e && e.message) || String(e))) }), 'err')
        return null
      }
    }

    function libChatsAfterChange(extra) {
      if (extra && extra.editingKeep !== true) { S.transient.libChatsState.editingId = ''; S.transient.libChatsState.editDraft = ''; S.transient.libChatsState.editError = '' }
      refreshMaterialViews()
    }

    /** 点会话：宽屏停靠时右栏被助手占用 → 切到助手打开该会话；否则右栏开详情。 */
    async function libChatsOpen(sid) {
      if (!sid || !S.data.project) return
      const pid = libChatsCurrentPid()
      if (assistantV2DockedRail()) {
        await libChatsContinue(sid)
        return
      }
      const cur = S.ui.libDetail
      if (cur && cur.kind === 'chat' && cur.id === sid) return
      if (!(await flushLibDetailNote())) return
      if (!S.data.project || S.data.project.id !== pid) return
      S.transient.libChatsState.editingId = ''
      S.transient.libChatsState.editDraft = ''
      S.transient.libChatsState.editError = ''
      S.ui.libDetail = { kind: 'chat', id: sid }
      if (S.ui.rightOpen === false) { S.ui.rightOpen = true; if (typeof S.transient.panePrefs === 'object' && S.transient.panePrefs) S.transient.panePrefs.right = true }
      closeNoteNavDrawer()
      refreshMaterialViews()
      void pid
    }

    async function libChatsRename(sid, title) {
      const t = String(title || '').trim()
      if (!sid || !t) return false
      const pid = libChatsCurrentPid()
      const r = await libChatsCall('PATCH', `/assistant/sessions/${sid}`, { title: t }, pid)
      if (!r) return false
      libChatsAfterChange()
      return true
    }

    async function libChatsToggleStar(sid) {
      const ws = libChatsWorkspace()
      const s = ws && (ws.sessions || []).find(x => x.id === sid)
      if (!s) return false
      const pid = libChatsCurrentPid()
      const r = await libChatsCall('PATCH', `/assistant/sessions/${sid}`, { pinned: !(s.pinned === true) }, pid)
      if (!r) return false
      libChatsAfterChange()
      return true
    }

    async function libChatsDeleteSession(sid) {
      const ws = libChatsWorkspace()
      const s = ws && (ws.sessions || []).find(x => x.id === sid)
      if (!s) return false
      const pid = libChatsCurrentPid()
      const ok = await confirmDialog({ title: tr('libChats.deleteChat'), message: tr('libChats.deleteConversationItsMessagesLinked', { v1: (String(s.title || tr('lib.material.newChat')).slice(0, 40)), n: ((s.messages || []).length) }), confirmText: tr('lib.material.delete'), danger: true })
      if (!ok || libChatsCurrentPid() !== pid) return false
      const r = await libChatsCall('DELETE', `/assistant/sessions/${sid}`, {}, pid)
      if (!r) return false
      if (S.ui.libDetail && S.ui.libDetail.kind === 'chat' && S.ui.libDetail.id === sid) S.ui.libDetail = null
      libChatsAfterChange()
      return true
    }

    function libChatsEditStart(msg) {
      if (!msg || !msg.id) return
      S.transient.libChatsState.editingId = msg.id
      S.transient.libChatsState.editDraft = String(msg.content || '')
      S.transient.libChatsState.editError = ''
      libChatsAfterChange({ editingKeep: true })
    }

    function libChatsEditCancel() {
      S.transient.libChatsState.editingId = ''
      S.transient.libChatsState.editDraft = ''
      S.transient.libChatsState.editError = ''
      libChatsAfterChange({ editingKeep: true })
    }

    async function libChatsEditSave(sid) {
      const mid = S.transient.libChatsState.editingId
      if (!sid || !mid) return false
      const content = String(S.transient.libChatsState.editDraft == null ? '' : S.transient.libChatsState.editDraft)
      if (!content.trim()) { S.transient.libChatsState.editError = tr('libChats.messageCannotBeEmpty'); libChatsAfterChange({ editingKeep: true }); return false }
      const pid = libChatsCurrentPid()
      const r = await libChatsCall('PATCH', `/assistant/sessions/${sid}/messages/${mid}`, { content }, pid)
      if (!r) return false
      toast(tr('libChats.messageChangesSaved'))
      S.transient.libChatsState.editingId = ''
      S.transient.libChatsState.editDraft = ''
      S.transient.libChatsState.editError = ''
      libChatsAfterChange({ editingKeep: true })
      return true
    }

    async function libChatsDeleteMessage(sid, mid) {
      if (!sid || !mid) return false
      const ws = libChatsWorkspace()
      const s = ws && (ws.sessions || []).find(x => x.id === sid)
      const m = s && (s.messages || []).find(x => x.id === mid)
      if (!m) return false
      const hasRefs = Array.isArray(m.refs) && m.refs.length > 0
      const ok = await confirmDialog({
        title: tr('awsp.deleteThisMessage'),
        message: tr('libChats.otherMessagesSessionAreKept', { v1: ((m.role === 'user' ? tr('libChats.deleteQuestion') : tr('libChats.deleteAnswer'))), v2: ((hasRefs ? tr('libChats.removesReferenceReceiptTurnCitation') : '')) }),
        confirmText: tr('lib.material.delete'), danger: true,
      })
      if (!ok) return false
      const pid = libChatsCurrentPid()
      const r = await libChatsCall('DELETE', `/assistant/sessions/${sid}/messages/${mid}`, {}, pid)
      if (!r) return false
      if (S.transient.libChatsState.editingId === mid) { S.transient.libChatsState.editingId = ''; S.transient.libChatsState.editDraft = ''; S.transient.libChatsState.editError = '' }
      libChatsAfterChange({ editingKeep: true })
      return true
    }

    /** 整段对话存为一条「对话摘录」（ai-chat）笔记，进收件箱。 */
    async function libChatsSaveNote(sid) {
      const ws = libChatsWorkspace()
      const s = ws && (ws.sessions || []).find(x => x.id === sid)
      if (!s || !S.data.project) return false
      const pid = S.data.project.id
      const sameProject = () => !!(S.data.project && S.data.project.id === pid && assistantV2State.projectId === pid)
      const msgs = Array.isArray(s.messages) ? s.messages : []
      if (!msgs.length) { toast(tr('libChats.noMessagesChatYet'), 'warn'); return false }
      const now = new Date()
      const pad = n => String(n).padStart(2, '0')
      const stamp = `${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`
      try {
        const r = await createNoteRequest(pid, {
          title: buildLibChatsSavedNoteTitle(s.title, stamp),
          content: buildLibChatsSavedNoteContent(msgs), kind: 'ai-chat', tags: LIB_CHATS_NOTE_TAGS,
          source: { kind: 'ai-chat', scope: { mode: 'workspace', range: 'conversation' }, contextRefs: [], model: ((msgs.find(m => m.model && m.model.model) || {}).model || {}).model || '', savedAt: now.toISOString() },
        })
        if (!sameProject()) return false
        if (r && r.note) {
          addNoteSummary(r.note)
          // 新笔记进入 ① 笔记计数 / ② 右栏笔记池：走素材统一刷新，② 不重建中栏规划编辑器
          refreshMaterialViews()
          toast(tr('libChats.savedWholeChatAsNote'))
          return true
        }
        return false
      } catch (e) { if (sameProject()) toast(tr('libChats.failedSaveAsNote', { v1: (((e && e.message) || String(e))) }), 'err'); return false }
    }

    /** 继续这段对话：切到该会话 → 恢复它的 object → 打开助手（宽屏停靠 / 窄屏覆盖层）。 */
    async function libChatsContinue(sid) {
      if (!sid || !S.data.project) return false
      const pid = libChatsCurrentPid()
      if (assistantV2State.projectId !== pid || !assistantV2State.workspace) await assistantV2HydrateProject(pid)
      else if (libChatsWorkspace()) assistantV2State.workspace = libChatsWorkspace()
      if (!assistantV2State.workspace) return false
      const session = (assistantV2State.workspace.sessions || []).find(s => s.id === sid)
      if (!session) { toast(tr('board.thisChatNoLongerExists'), 'warn'); return false }
      const obj = libChatsObjectOf(session)
      if (obj) assistantV2State.object = obj
      else assistantV2EnsureObject(true)
      if (!assistantV2State.draft && S.ui.libDetail && S.ui.libDetail.kind === 'chat') S.ui.libDetail = null
      // P1：继续对话统一进全屏写作助手（原为打开右侧停靠层）
      await assistantStudioOpen(sid)
      return true
    }

    function renderChatDetailEmpty() {
      return h('section', { class: 'wd-lib-detail wd-lib-detail-empty wd-chats-detail-empty', 'aria-label': tr('libChats.chatDetails') },
        emptyState({ icon: 'spark', title: tr('libChats.selectChatMiddlePane'), block: true }),
      )
    }

    function libChatsDetailMessageNode(m, turnRefs, session) {
      if (S.transient.libChatsState.editingId && m && m.id === S.transient.libChatsState.editingId) {
        const ta = h('textarea', {
          class: 'wd-input wd-chats-edit-input', rows: 6, dataset: { chatEditInput: '1' }, value: S.transient.libChatsState.editDraft,
          onInput: e => { S.transient.libChatsState.editDraft = e && e.target ? e.target.value : ta.value },
        })
        return h('div', { class: 'wd-chats-edit', dataset: { chatEdit: m.id } },
          h('div', { class: 'wd-chats-edit-head' }, m.role === 'user' ? tr('libChats.editQuestion') : tr('libChats.editAnswer'), m.editedAt ? h('span', { class: 'wd-faint' }, tr('libChats.edited')) : null),
          ta,
          S.transient.libChatsState.editError ? h('div', { class: 'wd-aw-msg-error' }, S.transient.libChatsState.editError) : null,
          h('div', { class: 'wd-chats-edit-actions' },
            h('button', { class: 'wd-btn wd-btn-primary wd-btn-sm', type: 'button', dataset: { chatEditSave: '1' }, title: tr('libChats.saveChangesOnlyMessageArtifacts'), onClick: () => libChatsEditSave(session.id) }, tr('board.save')),
            h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { chatEditCancel: '1' }, onClick: () => libChatsEditCancel() }, tr('common.cancel')),
          ),
        )
      }
      return assistantV2RenderMessage(m, turnRefs, {
        editable: true, session,
        onEdit: msg => libChatsEditStart(msg),
        onDelete: msg => libChatsDeleteMessage(session.id, msg.id),
      })
    }

    function renderChatDetail(sid) {
      const ws = libChatsWorkspace()
      const session = ws && (ws.sessions || []).find(s => s.id === sid)
      if (!session) return renderChatDetailEmpty()
      const msgs = Array.isArray(session.messages) ? session.messages : []
      const arts = (ws.artifacts || []).filter(a => a && a.sessionId === sid)
      const origTitle = String(session.title || tr('lib.material.newChat'))
      let titleBusy = false
      const titleInput = h('input', {
        class: 'wd-input wd-chats-title-input', dataset: { chatTitleInput: '1' }, value: origTitle,
        title: tr('libChats.clickRenameEnterBlurSaves'), 'aria-label': tr('libChats.chatTitle'), maxlength: 120, placeholder: tr('libChats.chatTitle'),
      })
      const commitTitle = async () => {
        if (titleBusy) return
        const cur = (libChatsWorkspace()?.sessions || []).find(x => x.id === sid)
        const old = String((cur && cur.title) || origTitle)
        const next = String(titleInput.value || '').trim()
        if (!next) { titleInput.value = old; toast(tr('awsp.titleCannotBeEmpty'), 'warn'); return }
        if (next === old) return
        titleBusy = true
        const ok = await libChatsRename(sid, next)
        titleBusy = false
        if (!ok) titleInput.value = old
      }
      titleInput.addEventListener('blur', () => { void commitTitle() })
      titleInput.addEventListener('keydown', e => {
        if (!e) return
        if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); if (e.currentTarget && typeof e.currentTarget.blur === 'function') e.currentTarget.blur(); else void commitTitle() }
        else if (e.key === 'Escape' && !e.isComposing) { titleInput.value = origTitle; if (titleInput.blur) titleInput.blur() }
      })
      const msgWrap = h('div', { class: 'wd-chats-msgs wd-scroll', dataset: { chatMsgs: sid } })
      let turnRefs = []
      for (const m of msgs) {
        if (m && m.role === 'user') turnRefs = Array.isArray(m.refs) ? m.refs : []
        const ownRefs = m && m.role === 'assistant' && Array.isArray(m.refs) && m.refs.length ? m.refs : turnRefs
        msgWrap.appendChild(libChatsDetailMessageNode(m, ownRefs, session))
      }
      if (!msgs.length) msgWrap.appendChild(emptyState({ compact: true, title: tr('libChats.noMessagesChatYet') }))
      // 关联成果默认收起：只在头部留一行入口，展开后限高内滚，永不挤压 / 遮挡消息流
      const artsWrap = arts.length ? h('div', { class: 'wd-chats-arts', dataset: { chatArts: sid }, style: { display: 'none' } },
        h('div', { class: 'wd-chats-arts-title' }, tr('libChats.linkedArtifacts', { n: (arts.length) })),
        ...arts.map(a => assistantV2ArtifactCard(a)),
      ) : null
      let artsOpen = false
      const artsToggle = arts.length ? h('button', {
        class: 'wd-linkbtn wd-chats-arts-toggle', type: 'button', dataset: { chatArtsToggle: '1' },
        'aria-expanded': 'false', 'aria-controls': 'wd-chats-arts-' + sid,
        title: tr('libChats.expandCollapseLinkedArtifactsChat'),
        onClick: () => {
          artsOpen = !artsOpen
          if (artsWrap) artsWrap.style.display = artsOpen ? '' : 'none'
          artsToggle.setAttribute('aria-expanded', String(artsOpen))
          artsToggle.textContent = artsOpen ? tr('libChats.hideLinkedArtifacts') : tr('libChats.linkedArtifacts2', { n: (arts.length) })
        },
      }, tr('libChats.linkedArtifacts2', { n: (arts.length) })) : null
      if (artsWrap) artsWrap.id = 'wd-chats-arts-' + sid
      const updatedLabel = fmtTime(session.updatedAt)
      return h('section', { class: 'wd-lib-detail wd-chats-detail', dataset: { chatDetail: sid }, 'aria-label': tr('libChats.chatDetails') },
        h('div', { class: 'wd-chats-detail-head' },
          h('div', { class: 'wd-chats-detail-title-row' },
            titleInput,
            h('button', {
              class: 'wd-iconbtn wd-chats-star' + (session.pinned ? ' is-on' : ''), type: 'button', dataset: { chatStarToggle: '1' },
              title: session.pinned ? tr('libChats.unstar') : tr('libChats.starredPinnedExemptFromFuture'), 'aria-label': session.pinned ? tr('libChats.unstar') : tr('libChats.star'), 'aria-pressed': String(!!session.pinned),
              onClick: () => libChatsToggleStar(sid),
            }, ic(session.pinned ? 'state' : 'pin', 14) || (session.pinned ? '★' : '☆')),
          ),
          h('div', { class: 'wd-chats-detail-meta', title: updatedLabel ? tr('libChats.updated', { updatedLabel: (updatedLabel) }) : undefined },
            h('span', { class: 'wd-badge' }, libChatsObjectLabel(session)),
            h('span', null, tr('peek.messages', { n: (msgs.length) })),
            artsToggle ? h('span', { class: 'grow' }) : null,
            artsToggle,
          ),
        ),
        msgWrap,
        artsWrap,
        h('div', { class: 'wd-chats-detail-actions' },
          h('button', { class: 'wd-btn wd-btn-primary wd-btn-sm', type: 'button', dataset: { chatContinue: '1' }, title: tr('libChats.switchChatOpenAssistantPanel'), onClick: () => libChatsContinue(sid) }, tr('libChats.continueChat')),
          h('span', { class: 'grow' }),
          h('details', { class: 'wd-chats-more', dataset: { chatMore: '1' } },
            h('summary', { class: 'wd-iconbtn wd-chats-more-btn', title: tr('libChats.moreSaveAsNoteRename'), 'aria-label': tr('lib.detail.moreActions'), role: 'button' }, ic('more', 15)),
            h('div', { class: 'wd-chats-more-menu', role: 'menu' },
              h('button', { class: 'wd-chats-more-item', type: 'button', role: 'menuitem', dataset: { chatSaveNote: '1' }, title: tr('libChats.saveWholeChatAsChat'), onClick: () => libChatsSaveNote(sid) }, tr('ai.saveAsNote')),
              h('button', { class: 'wd-chats-more-item', type: 'button', role: 'menuitem', dataset: { chatRenameDetail: '1' }, title: tr('libChats.renameChat'), onClick: () => libChatsOpenRenameDialog(session) }, tr('lib.library.rename')),
              h('button', { class: 'wd-chats-more-item is-danger', type: 'button', role: 'menuitem', dataset: { chatDelete: '1' }, title: tr('libChats.deleteChatItsArtifacts'), onClick: () => libChatsDeleteSession(sid) }, tr('libChats.deleteChat')),
            ),
          ),
        ),
      )
    }

    function libChatsBuildRow(s, ws) {
      const active = S.ui.libDetail && S.ui.libDetail.kind === 'chat' && S.ui.libDetail.id === s.id
      const isCurrent = ws && ws.activeSessionId === s.id
      const msgs = Array.isArray(s.messages) ? s.messages : []
      const last = msgs.length ? msgs[msgs.length - 1] : null
      // 摘要是纯文本预览：剥掉 Markdown 强调 / 标题 / 列表记号与单独成行的分隔线，避免清单里露出 `**` / `---`
      const preview = notePlainText(String((last && last.content) || ''))
        .replace(/(?:^|\s)(?:-{3,}|\*{3,}|_{3,})(?=\s|$)/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 60)
      return h('div', pressableProps({
        class: 'wd-listitem wd-chat-row' + (active ? ' active' : '') + (s.pinned ? ' is-pinned' : ''),
        dataset: { chatRow: s.id, chatPinned: s.pinned ? '1' : '0', chatActive: isCurrent ? '1' : '0' },
        onClick: () => libChatsOpen(s.id),
      }),
        h('div', { class: 't wd-chat-row-title' }, (s.pinned ? '★ ' : '') + String(s.title || tr('lib.material.newChat'))),
        preview ? h('div', { class: 'wd-chat-row-preview' }, preview) : null,
        h('div', { class: 's wd-chat-row-sub' },
          h('span', { class: 'wd-badge' }, libChatsObjectLabel(s)),
          h('span', null, tr('libChats.messages', { n: (msgs.length) })),
          h('span', null, libChatsTimeLabel(s.updatedAt)),
        ),
        h('div', { class: 'wd-chat-row-acts' },
          h('button', {
            class: 'wd-iconbtn wd-chat-act', type: 'button', dataset: { chatStar: s.id }, title: s.pinned ? tr('libChats.unstar') : tr('libChats.starPin'), 'aria-label': s.pinned ? tr('libChats.unstar') : tr('libChats.star'), 'aria-pressed': String(!!s.pinned),
            onClick: e => { if (e && e.stopPropagation) e.stopPropagation(); libChatsToggleStar(s.id) },
          }, s.pinned ? '★' : '☆'),
          h('details', { class: 'wd-chat-row-more' },
            h('summary', { class: 'wd-iconbtn wd-chat-act', title: tr('libChats.moreRenameDelete'), 'aria-label': tr('lib.detail.moreActions'), role: 'button', onClick: e => { if (e && e.stopPropagation) e.stopPropagation() } }, ic('more', 13)),
            h('div', { class: 'wd-chats-more-menu', role: 'menu' },
              h('button', {
                class: 'wd-chats-more-item', type: 'button', role: 'menuitem', dataset: { chatRename: s.id }, title: tr('libChats.renameChat'),
                onClick: e => { if (e && e.stopPropagation) e.stopPropagation(); libChatsOpenRenameDialog(s) },
              }, tr('lib.library.rename')),
              h('button', {
                class: 'wd-chats-more-item is-danger', type: 'button', role: 'menuitem', dataset: { chatRowDelete: s.id }, title: tr('libChats.deleteChat2'),
                onClick: e => { if (e && e.stopPropagation) e.stopPropagation(); libChatsDeleteSession(s.id) },
              }, tr('lib.material.delete')),
            ),
          ),
        ),
      )
    }

    function libChatsOpenRenameDialog(session) {
      if (!session) return
      const input = h('input', { class: 'wd-input', dataset: { chatRenameInput: '1' }, value: String(session.title || tr('lib.material.newChat')), maxlength: 120, placeholder: tr('libChats.chatTitle') })
      const save = () => {
        const t = String(input.value || '').trim()
        if (!t) { toast(tr('awsp.titleCannotBeEmpty'), 'warn'); return }
        closeModal(true)
        libChatsRename(session.id, t)
      }
      showModal({
        title: tr('awsp.renameChat'),
        width: 440,
        content: h('div', { class: 'wd-form-col' }, h('label', { class: 'wd-form-label' }, tr('libChats.chatTitle')), input),
        footer: [
          h('button', { class: 'wd-btn', onClick: () => closeModal(true) }, tr('common.cancel')),
          h('button', { class: 'wd-btn wd-btn-primary', type: 'button', dataset: { chatRenameSave: '1' }, onClick: save }, tr('board.save')),
        ],
      })
    }

    function buildChatItems(list, ws) {
      const all = assistantVisibleSessions(ws)
      if (!list.length) {
        if (all.length && ((S.ui.chatScope && S.ui.chatScope !== 'all') || String(S.ui.chatFilter || '').trim())) {
          return emptyState({
            icon: 'search', title: tr('libChats.noChatsUnderCurrentFilters'), hint: tr('libChats.clearFiltersLeftClickClear'),
          })
        }
        return emptyState({
          icon: 'spark', title: tr('board.noChatsYet'), hint: tr('libChats.afterAskingAssistantPanelChats'),
          action: h('button', { class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', dataset: { chatNewEmpty: '1' }, onClick: () => { libChatsStartNew() } }, ic('plus', 13), tr('awsp.newChat3')),
        })
      }
      return list.map(s => libChatsBuildRow(s, ws))
    }

    /** 新建一段对话并打开助手：栏头主按钮与空态按钮共用；只开本地草稿，不提前 POST 空会话。 */
    async function libChatsStartNew() {
      const pid = libChatsCurrentPid()
      if (!pid || !S.data.project) return null
      if (assistantV2State.projectId !== pid || !assistantV2State.workspace) await assistantV2HydrateProject(pid)
      else if (libChatsWorkspace()) assistantV2State.workspace = libChatsWorkspace()
      if (!S.data.project || S.data.project.id !== pid || !assistantV2State.workspace) return null
      S.ui.libDetail = null
      if (typeof assistantV2StartFreshDraft === 'function') assistantV2StartFreshDraft({ forceNew: true })
      await assistantStudioOpen()
      return { fresh: true }
    }

    /** 素材 → 对话页签：与资料 / 文献页签同构的三栏 [nav | backdrop | listCol]。 */
