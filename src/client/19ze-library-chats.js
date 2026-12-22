    /* ───────────────────────── B3：素材 →「对话」页签（ai-workspace.json 的 sessions 作为唯一事实源） ─────────────────────────
     * 左：分类（全部 / 星标 / 按对象类型） + 搜索｜中：会话清单（星标置顶、标题、对象标签、条数、时间、行操作）｜
     * 右：对话详情（复用 assistantV2RenderMessage：Markdown / 引用可点弹窗 / 阅读申请卡片 / 成果卡；editable 逐条编辑删除）。
     * 宽屏助手停靠（awDock）时右栏被助手占用：点会话 = 切到助手并打开该会话；要编辑消息关闭助手后在右栏详情编辑。
     */

    const LIB_CHATS_OBJECT_GROUPS = [
      ['chapter', '章节'], ['full', '全稿'], ['material', '素材'], ['project', '项目'],
    ]
    const LIB_CHATS_SCOPE_LABELS = { all: '全部对话', starred: '已星标' }

    let libChatsState = { pid: '', workspace: null, loading: false, error: '', loadedAt: '', editingId: '', editDraft: '', editError: '', saving: '' }

    function libChatsEnabled() {
      return typeof appPref === 'function' && appPref('assistantWorkspaceV2', true) !== false && appPref('aiRetainChats', true) !== false
    }

    function libChatsReset() {
      libChatsState = { pid: '', workspace: null, loading: false, error: '', loadedAt: '', editingId: '', editDraft: '', editError: '', saving: '' }
    }

    function libChatsCurrentPid() {
      return S.data.project ? S.data.project.id : ''
    }

    /** 取最新工作区：助手面板打开 / 停靠时以 assistantV2State.workspace 为准（同一份文档，谁新用谁）。 */
    function libChatsWorkspace() {
      const pid = libChatsCurrentPid()
      if (!pid) return null
      const aw = assistantV2State.projectId === pid && assistantV2State.workspace ? assistantV2State.workspace : null
      const lc = libChatsState.pid === pid ? libChatsState.workspace : null
      if (aw && (!lc || (aw.revision || 0) >= (lc.revision || 0))) {
        libChatsState.workspace = aw
        libChatsState.pid = pid
        return aw
      }
      return lc
    }

    function libChatsSetWorkspace(ws) {
      const pid = libChatsCurrentPid()
      if (!ws || !pid) return
      libChatsState.pid = pid
      libChatsState.workspace = ws
      if (assistantV2State.projectId === pid || !assistantV2State.projectId) {
        if (!assistantV2State.projectId) assistantV2State.projectId = pid
        assistantV2State.workspace = ws
        if (assistantV2State.open) assistantV2EnsureObject()
      }
    }

    async function libChatsLoad(pid) {
      if (!pid || libChatsState.loading) return false
      if (libChatsState.pid === pid && libChatsState.workspace) return true
      libChatsState.pid = pid
      libChatsState.loading = true
      libChatsState.error = ''
      try {
        const r = await api(`/projects/${pid}/assistant/workspace`)
        if (!S.data.project || S.data.project.id !== pid || libChatsState.pid !== pid) return false
        libChatsSetWorkspace(r && r.workspace ? r.workspace : null)
        return true
      } catch (e) {
        if (libChatsState.pid === pid) libChatsState.error = (e && e.message) || String(e)
        return false
      } finally {
        if (libChatsState.pid === pid) libChatsState.loading = false
      }
    }

    function libChatsEnsureLoaded() {
      const pid = libChatsCurrentPid()
      if (!pid || !libChatsEnabled()) return
      if (libChatsState.pid === pid && (libChatsState.workspace || libChatsState.loading)) return
      libChatsLoad(pid).then(ok => {
        if (!ok || !S.data.project || S.data.project.id !== pid) return
        if (S.ui.libTab === 'chats' && S.ui.mode === 'library') refreshRegion('lib')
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
      if (!obj) return '未指定对象'
      const group = libChatsObjectGroup(obj)
      const gl = (LIB_CHATS_OBJECT_GROUPS.find(x => x[0] === group) || [group, '对象'])[1]
      const detailTitle = String((obj && (obj.title || (obj.targetTitle || ''))) || '').trim()
      return detailTitle ? `${gl} · ${detailTitle}` : gl
    }

    function libChatsSessions(ws) {
      const list = ws && Array.isArray(ws.sessions) ? [...ws.sessions] : []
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
      const s = scope === 'starred' ? '已星标对话' : (LIB_CHATS_SCOPE_LABELS[scope] || ((LIB_CHATS_OBJECT_GROUPS.find(g => g[0] === scope) || [scope, '']) [1] ? '对象 · ' + (LIB_CHATS_OBJECT_GROUPS.find(g => g[0] === scope) || [])[1] : '全部对话'))
      return s
    }

    function libChatsTimeLabel(iso) {
      const s = String(iso || '')
      if (!s) return ''
      const d = new Date(s)
      if (isNaN(d.getTime())) return s
      const now = new Date()
      const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate()
      const pad = n => String(n).padStart(2, '0')
      return sameDay ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : `${d.getMonth() + 1}-${pad(d.getDate())}`
    }

    /** 统一的会话写操作：带 baseRevision；409 时提示并重新载入。 */
    async function libChatsCall(method, path, body) {
      const pid = libChatsCurrentPid()
      if (!pid) return null
      const ws = libChatsWorkspace()
      const payload = Object.assign({}, body || {}, ws && ws.revision != null && (body && body.baseRevision === undefined) ? { baseRevision: ws.revision } : {})
      try {
        const r = await api(`/projects/${pid}${path}`, { method, body: payload })
        if (!S.data.project || S.data.project.id !== pid) return null
        if (r && r.workspace) libChatsSetWorkspace(r.workspace)
        return r
      } catch (e) {
        const code = e && e.code
        if (code === 'ASSISTANT_WORKSPACE_CONFLICT' || (e && e.status === 409)) {
          toast('会话已被更新，已重新载入')
          libChatsState.workspace = null
          await libChatsLoad(pid)
          refreshRegion('lib')
          return null
        }
        toast('对话操作失败：' + ((e && e.message) || String(e)), 'err')
        return null
      }
    }

    function libChatsAfterChange(extra) {
      if (extra && extra.editingKeep !== true) { libChatsState.editingId = ''; libChatsState.editDraft = ''; libChatsState.editError = '' }
      if (typeof refreshRegion === 'function') refreshRegion('lib')
      else render()
    }

    /** 点会话：宽屏停靠时右栏被助手占用 → 切到助手打开该会话；否则右栏开详情。 */
    async function libChatsOpen(sid) {
      if (!sid || !S.data.project) return
      const pid = libChatsCurrentPid()
      if (typeof assistantV2DockedRail === 'function' && assistantV2DockedRail()) {
        await libChatsContinue(sid)
        return
      }
      const cur = S.ui.libDetail
      if (cur && cur.kind === 'chat' && cur.id === sid) return
      if (typeof flushLibDetailNote === 'function' && !(await flushLibDetailNote())) return
      libChatsState.editingId = ''
      libChatsState.editDraft = ''
      libChatsState.editError = ''
      S.ui.libDetail = { kind: 'chat', id: sid }
      if (S.ui.rightOpen === false) { S.ui.rightOpen = true; if (typeof panePrefs === 'object' && panePrefs) panePrefs.right = true }
      if (typeof closeNoteNavDrawer === 'function') closeNoteNavDrawer()
      if (typeof refreshRegion === 'function') refreshRegion('lib')
      else render()
      void pid
    }

    async function libChatsRename(sid, title) {
      const t = String(title || '').trim()
      if (!sid || !t) return false
      const r = await libChatsCall('PATCH', `/assistant/sessions/${sid}`, { title: t })
      libChatsAfterChange()
      return !!r
    }

    async function libChatsToggleStar(sid) {
      const ws = libChatsWorkspace()
      const s = ws && (ws.sessions || []).find(x => x.id === sid)
      if (!s) return false
      const r = await libChatsCall('PATCH', `/assistant/sessions/${sid}`, { pinned: !(s.pinned === true) })
      libChatsAfterChange()
      return !!r
    }

    async function libChatsDeleteSession(sid) {
      const ws = libChatsWorkspace()
      const s = ws && (ws.sessions || []).find(x => x.id === sid)
      if (!s) return false
      const ok = await confirmDialog({ title: '删除对话', message: `确定删除对话「${String(s.title || '新对话').slice(0, 40)}」？该会话的 ${(s.messages || []).length} 条消息与关联成果会一起删除，不影响已经存为摘录的笔记。`, confirmText: '删除', danger: true })
      if (!ok) return false
      const r = await libChatsCall('DELETE', `/assistant/sessions/${sid}`, {})
      if (r && S.ui.libDetail && S.ui.libDetail.kind === 'chat' && S.ui.libDetail.id === sid) S.ui.libDetail = null
      libChatsAfterChange()
      return !!r
    }

    function libChatsEditStart(msg) {
      if (!msg || !msg.id) return
      libChatsState.editingId = msg.id
      libChatsState.editDraft = String(msg.content || '')
      libChatsState.editError = ''
      libChatsAfterChange({ editingKeep: true })
    }

    function libChatsEditCancel() {
      libChatsState.editingId = ''
      libChatsState.editDraft = ''
      libChatsState.editError = ''
      libChatsAfterChange({ editingKeep: true })
    }

    async function libChatsEditSave(sid) {
      const mid = libChatsState.editingId
      if (!sid || !mid) return false
      const content = String(libChatsState.editDraft == null ? '' : libChatsState.editDraft)
      if (!content.trim()) { libChatsState.editError = '消息内容不能为空'; libChatsAfterChange({ editingKeep: true }); return false }
      const r = await libChatsCall('PATCH', `/assistant/sessions/${sid}/messages/${mid}`, { content })
      if (!r) return false
      toast('已保存这条消息的修改')
      libChatsState.editingId = ''
      libChatsState.editDraft = ''
      libChatsState.editError = ''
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
        title: '删除这条消息',
        message: (m.role === 'user' ? '删除这条提问？' : '删除这条回答？') + (hasRefs ? '它会带走这一轮「本次参考」的回执，之后引用编号不可再查；' : '') + '其他消息保留，会话保留。',
        confirmText: '删除', danger: true,
      })
      if (!ok) return false
      const r = await libChatsCall('DELETE', `/assistant/sessions/${sid}/messages/${mid}`, {})
      if (!r) return false
      if (libChatsState.editingId === mid) { libChatsState.editingId = ''; libChatsState.editDraft = ''; libChatsState.editError = '' }
      libChatsAfterChange({ editingKeep: true })
      return true
    }

    /** 整段对话存为一条「对话摘录」（ai-chat）笔记，进收件箱。 */
    async function libChatsSaveNote(sid) {
      const ws = libChatsWorkspace()
      const s = ws && (ws.sessions || []).find(x => x.id === sid)
      if (!s || !S.data.project) return false
      const msgs = Array.isArray(s.messages) ? s.messages : []
      if (!msgs.length) { toast('这段对话还没有消息', 'warn'); return false }
      const now = new Date()
      const pad = n => String(n).padStart(2, '0')
      const stamp = `${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`
      const lines = msgs.map(m => (m.role === 'user' ? '【问】' : '【答】') + '\n' + String(m.content || '')).join('\n\n')
      try {
        const r = await api(`/projects/${S.data.project.id}/notes`, { method: 'POST', body: {
          title: `对话摘录 · ${String(s.title || '新对话')} · ${stamp}`.slice(0, 80),
          content: lines, kind: 'ai-chat', tags: ['AI 对话'],
          source: { kind: 'ai-chat', scope: { mode: 'workspace', range: 'conversation' }, contextRefs: [], model: (msgs.find(m => m.model && m.model.model) || {}).model || '', savedAt: now.toISOString() },
        } })
        if (r && r.note) {
          if (!Array.isArray(S.data.notes)) S.data.notes = []
          if (!S.data.notes.some(n => n.id === r.note.id)) S.data.notes.push(r.note)
          toast('已把整段对话存为笔记（收件箱）')
          return true
        }
        return false
      } catch (e) { toast('存为笔记失败：' + ((e && e.message) || String(e)), 'err'); return false }
    }

    /** 继续这段对话：切到该会话 → 恢复它的 object → 打开助手（宽屏停靠 / 窄屏覆盖层）。 */
    async function libChatsContinue(sid) {
      if (!sid || !S.data.project) return false
      const pid = libChatsCurrentPid()
      if (assistantV2State.projectId !== pid || !assistantV2State.workspace) await assistantV2HydrateProject(pid)
      else if (libChatsWorkspace()) assistantV2State.workspace = libChatsWorkspace()
      if (!assistantV2State.workspace) return false
      const session = (assistantV2State.workspace.sessions || []).find(s => s.id === sid)
      if (!session) { toast('这段对话已不存在', 'warn'); return false }
      if (assistantV2State.workspace.activeSessionId !== sid) {
        await assistantV2SetActiveSession(sid)
      }
      if (!assistantV2State.open) assistantV2State.open = true
      const obj = libChatsObjectOf(session)
      if (obj) assistantV2State.object = obj
      else if (typeof assistantV2EnsureObject === 'function') assistantV2EnsureObject(true)
      if (!assistantV2State.draft && S.ui.libDetail && S.ui.libDetail.kind === 'chat') S.ui.libDetail = null
      render()
      return true
    }

    function renderChatDetailEmpty() {
      return h('section', { class: 'wd-lib-detail wd-lib-detail-empty wd-chats-detail-empty', 'aria-label': '对话详情' },
        emptyState({ icon: 'spark', title: '从中间选一段对话', hint: '在右栏查看完整消息、逐条编辑或删除；也可以「继续这段对话」回到助手接着问。', block: true }),
      )
    }

    function libChatsDetailMessageNode(m, turnRefs, session) {
      if (libChatsState.editingId && m && m.id === libChatsState.editingId) {
        const ta = h('textarea', {
          class: 'wd-input wd-chats-edit-input', rows: 6, dataset: { chatEditInput: '1' }, value: libChatsState.editDraft,
          onInput: e => { libChatsState.editDraft = e && e.target ? e.target.value : ta.value },
        })
        return h('div', { class: 'wd-chats-edit', dataset: { chatEdit: m.id } },
          h('div', { class: 'wd-chats-edit-head' }, m.role === 'user' ? '编辑提问' : '编辑回答', m.editedAt ? h('span', { class: 'wd-faint' }, ' · 已编辑') : null),
          ta,
          libChatsState.editError ? h('div', { class: 'wd-aw-msg-error' }, libChatsState.editError) : null,
          h('div', { class: 'wd-chats-edit-actions' },
            h('button', { class: 'wd-btn wd-btn-primary wd-btn-sm', type: 'button', dataset: { chatEditSave: '1' }, title: '保存修改（只改这条消息正文；不改成果与已存笔记）', onClick: () => libChatsEditSave(session.id) }, '保存'),
            h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { chatEditCancel: '1' }, onClick: () => libChatsEditCancel() }, '取消'),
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
      const origTitle = String(session.title || '新对话')
      let titleBusy = false
      const titleInput = h('input', {
        class: 'wd-input wd-chats-title-input', dataset: { chatTitleInput: '1' }, value: origTitle,
        title: '点击修改标题，回车或失焦自动保存（Esc 取消）', 'aria-label': '会话标题', maxlength: 120, placeholder: '会话标题',
      })
      const commitTitle = async () => {
        if (titleBusy) return
        const cur = (libChatsWorkspace()?.sessions || []).find(x => x.id === sid)
        const old = String((cur && cur.title) || origTitle)
        const next = String(titleInput.value || '').trim()
        if (!next) { titleInput.value = old; toast('标题不能为空', 'warn'); return }
        if (next === old) return
        titleBusy = true
        const ok = await libChatsRename(sid, next)
        titleBusy = false
        if (!ok) titleInput.value = old
      }
      titleInput.addEventListener('blur', () => { void commitTitle() })
      titleInput.addEventListener('keydown', e => {
        if (!e) return
        if (e.key === 'Enter') { e.preventDefault(); if (e.currentTarget && typeof e.currentTarget.blur === 'function') e.currentTarget.blur(); else void commitTitle() }
        else if (e.key === 'Escape') { titleInput.value = origTitle; if (titleInput.blur) titleInput.blur() }
      })
      const msgWrap = h('div', { class: 'wd-chats-msgs wd-scroll', dataset: { chatMsgs: sid } })
      let turnRefs = []
      for (const m of msgs) {
        if (m && m.role === 'user') turnRefs = Array.isArray(m.refs) ? m.refs : []
        const ownRefs = m && m.role === 'assistant' && Array.isArray(m.refs) && m.refs.length ? m.refs : turnRefs
        msgWrap.appendChild(libChatsDetailMessageNode(m, ownRefs, session))
      }
      if (!msgs.length) msgWrap.appendChild(emptyState({ compact: true, title: '这段对话还没有消息', hint: '点下方「继续这段对话」去助手面板提问。' }))
      // 关联成果默认收起：只在头部留一行入口，展开后限高内滚，永不挤压 / 遮挡消息流
      const artsWrap = arts.length ? h('div', { class: 'wd-chats-arts', dataset: { chatArts: sid }, style: { display: 'none' } },
        h('div', { class: 'wd-chats-arts-title' }, `关联成果（${arts.length}）`),
        ...arts.map(a => assistantV2ArtifactCard(a)),
      ) : null
      let artsOpen = false
      const artsToggle = arts.length ? h('button', {
        class: 'wd-linkbtn wd-chats-arts-toggle', type: 'button', dataset: { chatArtsToggle: '1' },
        'aria-expanded': 'false', 'aria-controls': 'wd-chats-arts-' + sid,
        title: '展开 / 收起这段对话关联的成果卡（不影响消息流）',
        onClick: () => {
          artsOpen = !artsOpen
          if (artsWrap) artsWrap.style.display = artsOpen ? '' : 'none'
          artsToggle.setAttribute('aria-expanded', String(artsOpen))
          artsToggle.textContent = artsOpen ? '收起关联成果 ▴' : `关联成果 ${arts.length} ▾`
        },
      }, `关联成果 ${arts.length} ▾`) : null
      if (artsWrap) artsWrap.id = 'wd-chats-arts-' + sid
      const updatedLabel = typeof fmtTime === 'function' ? fmtTime(session.updatedAt) : String(session.updatedAt || '')
      return h('section', { class: 'wd-lib-detail wd-chats-detail', dataset: { chatDetail: sid }, 'aria-label': '对话详情' },
        h('div', { class: 'wd-chats-detail-head' },
          h('div', { class: 'wd-chats-detail-title-row' },
            titleInput,
            h('button', {
              class: 'wd-iconbtn wd-chats-star' + (session.pinned ? ' is-on' : ''), type: 'button', dataset: { chatStarToggle: '1' },
              title: session.pinned ? '取消星标' : '星标（置顶并免于将来按时间淘汰）', 'aria-label': session.pinned ? '取消星标' : '星标', 'aria-pressed': String(!!session.pinned),
              onClick: () => libChatsToggleStar(sid),
            }, ic(session.pinned ? 'state' : 'pin', 14) || (session.pinned ? '★' : '☆')),
            h('span', { class: 'wd-chats-star-text' + (session.pinned ? ' is-on' : '') }, session.pinned ? '★ 已星标' : '☆ 星标'),
          ),
          h('div', { class: 'wd-chats-detail-meta', title: updatedLabel ? '更新 ' + updatedLabel : undefined },
            h('span', { class: 'wd-badge' }, libChatsObjectLabel(session)),
            h('span', null, `${msgs.length} 条消息`),
            artsToggle ? h('span', { class: 'grow' }) : null,
            artsToggle,
          ),
        ),
        msgWrap,
        artsWrap,
        h('div', { class: 'wd-chats-detail-actions' },
          h('button', { class: 'wd-btn wd-btn-primary wd-btn-sm', type: 'button', dataset: { chatContinue: '1' }, title: '切到这段对话并打开助手面板，恢复它的对象接着问', onClick: () => libChatsContinue(sid) }, '继续这段对话'),
          h('span', { class: 'grow' }),
          h('details', { class: 'wd-chats-more', dataset: { chatMore: '1' } },
            h('summary', { class: 'wd-iconbtn wd-chats-more-btn', title: '更多操作：存为笔记 / 重命名 / 删除对话', 'aria-label': '更多操作', role: 'button' }, ic('more', 15)),
            h('div', { class: 'wd-chats-more-menu', role: 'menu' },
              h('button', { class: 'wd-chats-more-item', type: 'button', role: 'menuitem', dataset: { chatSaveNote: '1' }, title: '把整段对话存为一条「对话摘录」笔记（收件箱）', onClick: () => libChatsSaveNote(sid) }, '存为笔记'),
              h('button', { class: 'wd-chats-more-item', type: 'button', role: 'menuitem', dataset: { chatRenameDetail: '1' }, title: '重命名这段对话', onClick: () => libChatsOpenRenameDialog(session) }, '重命名'),
              h('button', { class: 'wd-chats-more-item is-danger', type: 'button', role: 'menuitem', dataset: { chatDelete: '1' }, title: '删除这段对话及其成果', onClick: () => libChatsDeleteSession(sid) }, '删除对话'),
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
      const preview = String((last && last.content) || '').replace(/\s+/g, ' ').trim().slice(0, 60)
      return h('div', {
        class: 'wd-listitem wd-chat-row' + (active ? ' active' : '') + (s.pinned ? ' is-pinned' : ''),
        dataset: { chatRow: s.id, chatPinned: s.pinned ? '1' : '0', chatActive: isCurrent ? '1' : '0' },
        title: isCurrent ? '当前激活的会话' : undefined,
        onClick: () => libChatsOpen(s.id),
      },
        h('div', { class: 't wd-chat-row-title' }, (s.pinned ? '★ ' : '') + String(s.title || '新对话')),
        preview ? h('div', { class: 'wd-chat-row-preview' }, preview) : null,
        h('div', { class: 's wd-chat-row-sub' },
          h('span', { class: 'wd-badge' }, libChatsObjectLabel(s)),
          h('span', null, `${msgs.length} 条`),
          h('span', null, libChatsTimeLabel(s.updatedAt)),
        ),
        h('div', { class: 'wd-chat-row-acts' },
          h('button', {
            class: 'wd-iconbtn wd-chat-act', type: 'button', dataset: { chatStar: s.id }, title: s.pinned ? '取消星标' : '星标（置顶）', 'aria-label': s.pinned ? '取消星标' : '星标', 'aria-pressed': String(!!s.pinned),
            onClick: e => { if (e && e.stopPropagation) e.stopPropagation(); libChatsToggleStar(s.id) },
          }, s.pinned ? '★' : '☆'),
          h('details', { class: 'wd-chat-row-more' },
            h('summary', { class: 'wd-iconbtn wd-chat-act', title: '更多操作：重命名 / 删除', 'aria-label': '更多操作', role: 'button', onClick: e => { if (e && e.stopPropagation) e.stopPropagation() } }, ic('more', 13)),
            h('div', { class: 'wd-chats-more-menu', role: 'menu' },
              h('button', {
                class: 'wd-chats-more-item', type: 'button', role: 'menuitem', dataset: { chatRename: s.id }, title: '重命名这段对话',
                onClick: e => { if (e && e.stopPropagation) e.stopPropagation(); libChatsOpenRenameDialog(s) },
              }, '重命名'),
              h('button', {
                class: 'wd-chats-more-item is-danger', type: 'button', role: 'menuitem', dataset: { chatRowDelete: s.id }, title: '删除这段对话',
                onClick: e => { if (e && e.stopPropagation) e.stopPropagation(); libChatsDeleteSession(s.id) },
              }, '删除'),
            ),
          ),
        ),
      )
    }

    function libChatsOpenRenameDialog(session) {
      if (!session) return
      const input = h('input', { class: 'wd-input', dataset: { chatRenameInput: '1' }, value: String(session.title || '新对话'), maxlength: 120, placeholder: '会话标题' })
      const save = () => {
        const t = String(input.value || '').trim()
        if (!t) { toast('标题不能为空', 'warn'); return }
        closeModal(true)
        libChatsRename(session.id, t)
      }
      showModal({
        title: '重命名对话',
        width: 440,
        content: h('div', { class: 'wd-form-col' }, h('label', { class: 'wd-form-label' }, '会话标题'), input),
        footer: [
          h('button', { class: 'wd-btn', onClick: () => closeModal(true) }, '取消'),
          h('button', { class: 'wd-btn wd-btn-primary', type: 'button', dataset: { chatRenameSave: '1' }, onClick: save }, '保存'),
        ],
      })
    }

    function buildChatItems(list, ws) {
      const all = ws && Array.isArray(ws.sessions) ? ws.sessions : []
      if (!list.length) {
        if (all.length && ((S.ui.chatScope && S.ui.chatScope !== 'all') || String(S.ui.chatFilter || '').trim())) {
          return emptyState({ icon: 'search', title: '当前筛选下没有对话', hint: '可以在左栏取消筛选，或清空搜索词。' })
        }
        return emptyState({ icon: 'spark', title: '还没有对话', hint: '在助手面板里提问后，对话会自动保存在这里。' })
      }
      return list.map(s => libChatsBuildRow(s, ws))
    }

    /** 素材 → 对话页签：与资料 / 文献页签同构的三栏 [nav | backdrop | listCol]。 */
    function renderChatsTab() {
      const navEl = h('aside', { class: 'wd-note-nav wd-ref-nav wd-chats-nav wd-scroll', 'aria-label': '对话分类' })
      const search = h('input', { class: 'wd-input', placeholder: '搜索对话（标题 / 消息正文）…', style: { flex: 1, minWidth: '100px' }, value: S.ui.chatFilter || '', 'data-focus-key': 'filter-chats', dataset: { chatSearch: '1' } })
      const listEl = h('div', { class: 'wd-left-list wd-scroll', 'data-scroll-key': 'list-chats', dataset: { chatList: '1' } })
      const scopeTitle = h('span', { class: 'wd-note-scope-title' })
      const scopeCount = h('span', { class: 'wd-note-scope-count' })
      const clearBtn = h('button', { class: 'wd-linkbtn', title: '回到全部对话并清除搜索', dataset: { chatClear: '1' }, onClick: () => { S.ui.chatFilter = ''; S.ui.chatScope = 'all'; search.value = ''; if (objectSel) objectSel.value = 'all'; paintNav(); renderList() } }, '清除筛选')
      const objectSel = h('select', { class: 'wd-select wd-select-sm wd-chats-object-sel', title: '按对象类型筛选', 'aria-label': '按对象类型筛选', dataset: { chatObjectFilter: '1' } })
      const paintObjectSel = all => {
        objectSel.innerHTML = ''
        const counts = {}
        for (const s of all) { const g = libChatsObjectGroup(libChatsObjectOf(s)); if (g) counts[g] = (counts[g] || 0) + 1 }
        objectSel.appendChild(h('option', { value: 'all' }, `全部对象（${all.length}）`))
        for (const [g, label] of LIB_CHATS_OBJECT_GROUPS) objectSel.appendChild(h('option', { value: g }, `${label}（${counts[g] || 0}）`))
        const curScope = S.ui.chatScope || 'all'
        objectSel.value = LIB_CHATS_OBJECT_GROUPS.some(g => g[0] === curScope) ? curScope : 'all'
      }
      objectSel.addEventListener('change', () => {
        S.ui.chatScope = objectSel.value || 'all'
        paintNav(); renderList()
      })
      const navToggle = h('button', {
        class: 'wd-iconbtn wd-note-nav-toggle', type: 'button', title: '收起 / 展开对话分类', 'aria-label': '收起或展开对话分类',
        'aria-expanded': String(S.ui.noteNavOpen !== false),
        onClick: e => {
          const btn = e.currentTarget
          const bodyEl = btn.closest('.wd-lib-body')
          const root = btn.closest('.wd-root')
          const narrow = !!(root && root.getAttribute('data-narrow'))
          if (narrow) {
            const open = bodyEl && !bodyEl.classList.contains('nav-drawer-open')
            if (bodyEl) bodyEl.classList.toggle('nav-drawer-open', !!open)
            btn.setAttribute('aria-expanded', String(!!open))
            return
          }
          S.ui.noteNavOpen = S.ui.noteNavOpen === false
          S.ui.leftOpen = S.ui.noteNavOpen
          if (typeof panePrefs === 'object' && panePrefs) panePrefs.left = S.ui.leftOpen
          if (typeof saveUiPrefs === 'function') saveUiPrefs()
          if (bodyEl) { bodyEl.classList.toggle('nav-collapsed', !S.ui.noteNavOpen); bodyEl.classList.remove('nav-drawer-open') }
          btn.setAttribute('aria-expanded', String(S.ui.noteNavOpen))
        },
      }, ic('rows', 14))

      const banner = h('div', { class: 'wd-chats-banner', dataset: { chatBanner: '1' }, style: { display: 'none' } })

      const renderList = () => {
        const top = listEl.scrollTop
        listEl.innerHTML = ''
        const ws = libChatsWorkspace()
        if (!libChatsEnabled()) {
          appendChildren(listEl, [emptyState({ icon: 'spark', title: '对话历史保存已关闭', hint: '在「设置 → 助手」里打开「保留对话历史」后，对话会自动保存在这里。' })])
          scopeTitle.textContent = '对话'
          scopeCount.textContent = ''
          clearBtn.style.display = 'none'
          return
        }
        if (!ws && libChatsState.loading) {
          appendChildren(listEl, [emptyState({ compact: true, title: '正在读取对话…' })])
          return
        }
        if (!ws && libChatsState.error) {
          appendChildren(listEl, [emptyState({ icon: 'spark', title: '读取对话失败', hint: String(libChatsState.error), block: true })])
          return
        }
        const visible = libChatsVisibleSessions(ws)
        appendChildren(listEl, [buildChatItems(visible, ws)])
        listEl.scrollTop = top
        scopeTitle.textContent = libChatsScopeLabel()
        scopeCount.textContent = `共 ${visible.length} 段`
        clearBtn.style.display = ((S.ui.chatScope && S.ui.chatScope !== 'all') || String(S.ui.chatFilter || '').trim()) ? 'inline-flex' : 'none'
      }

      const paintBanner = ws => {
        // B3-2：接近上限的提示条（会话 > 150 或总量 > 600 万字符）
        let msgs = 0; let chars = 0
        const sessions = ws && Array.isArray(ws.sessions) ? ws.sessions : []
        for (const s of sessions) for (const m of (s.messages || [])) { msgs += 1; chars += String(m.content || '').length }
        const nearCount = sessions.length > 150 || chars > 6000000
        banner.style.display = nearCount ? '' : 'none'
        if (nearCount) banner.textContent = `对话接近上限（${sessions.length} 段 · 约 ${Math.round(chars / 10000)} 万字）：可删除旧对话或存为笔记；星标对话不会被自动淘汰。`
      }

      const onPick = scope => {
        S.ui.chatScope = scope || 'all'
        paintNav(); renderList()
        if (typeof closeNoteNavDrawer === 'function') closeNoteNavDrawer()
      }

      const paintNav = () => {
        const top = navEl.scrollTop
        navEl.innerHTML = ''
        const ws = libChatsWorkspace()
        const all = ws && Array.isArray(ws.sessions) ? ws.sessions : []
        const secs = [renderPaneHeader({
          title: '分类', className: 'wd-note-nav-head-u',
          onClose: () => (typeof closeOrCollapseLibNav === 'function' ? closeOrCollapseLibNav() : null), closeTitle: '收起分类目录', closeClass: 'wd-note-nav-close', closeKey: 'lib-left',
        })]
        const navItem = (scope, label, count, tip) => h('button', {
          class: 'wd-note-nav-item' + ((S.ui.chatScope || 'all') === scope ? ' active' : ''),
          type: 'button', dataset: { chatScope: scope }, title: tip,
          onClick: () => onPick(scope),
        }, h('span', { class: 'wd-note-nav-label' }, label), h('span', { class: 'wd-note-nav-n' }, String(count)))
        secs.push(h('div', { class: 'wd-note-nav-sec' },
          h('div', { class: 'wd-note-nav-title' }, '范围'),
          navItem('all', '全部对话', all.length, '项目里的全部 AI 对话（默认全部保留）'),
          navItem('starred', '已星标', all.filter(s => s.pinned === true).length, '星标对话置顶显示，并免于将来按时间自动淘汰'),
        ))
        secs.push(h('div', { class: 'wd-note-nav-sec' },
          h('div', { class: 'wd-note-nav-title' }, '说明'),
          h('div', { class: 'wd-set-row-d' }, '对话不会被检索为写作证据；要引用时在详情 ⋯ 里点「存为笔记」。'),
        ))
        paintObjectSel(all)
        appendChildren(navEl, secs)
        navEl.scrollTop = top
        paintBanner(ws)
      }

      libListRefresh = renderList
      libNavRefresh = paintNav
      libBarRefresh = null
      search.addEventListener('input', () => { S.ui.chatFilter = search.value; renderList() })

      if (libChatsEnabled()) libChatsEnsureLoaded()
      paintNav()
      renderList()
      const navBackdrop = h('div', { class: 'wd-note-nav-backdrop', 'aria-hidden': 'true', onClick: () => { if (typeof closeNoteNavDrawer === 'function') closeNoteNavDrawer() } })
      const retryBtn = h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { chatReload: '1' }, title: '重新读取对话', onClick: () => { libChatsState.workspace = null; libChatsState.pid = ''; libChatsEnsureLoaded(); refreshRegion('lib') } }, '重新读取')
      return [
        navEl,
        navBackdrop,
        h('div', { class: 'wd-left-col wd-note-list-col wd-ref-list-col wd-chats-list-col' },
          h('div', { class: 'wd-note-list-head' },
            navToggle,
            h('div', { class: 'wd-note-list-head-main' }, scopeTitle, scopeCount),
            clearBtn,
          ),
          h('div', { class: 'wd-left-tools wd-note-tools-row' }, search, objectSel),
          banner,
          h('div', { class: 'wd-left-tools wd-note-actions-row' },
            h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { chatNew: '1' }, title: '新建一段对话并打开助手', onClick: async () => { const r = await libChatsCall('POST', '/assistant/sessions', { title: '新对话' }); if (r) { libChatsAfterChange(); if (r.session) await libChatsContinue(r.session.id) } } }, ic('plus', 13), '新建对话'),
            h('span', { class: 'wd-faint', title: '默认全部保留在项目里；可在右栏查看、编辑、删除或存为笔记摘录' }, '查看与整理对话记录'),
            retryBtn,
          ),
          listEl,
        ),
      ]
    }
