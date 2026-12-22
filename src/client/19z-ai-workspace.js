    /* ───────────────────────── R3：项目级 AI 助手工作区（assistantWorkspaceV2） ─────────────────────────
     * 开关后的新外壳与旧 AI 抽屉 / 右栏 / 独立任务弹窗并存。工作区文件与接口来自 R2；
     * 这里只负责项目级会话、对象条、参考回执、成果卡与旧接口任务发射，不改旧聊天路径。
     */

    const assistantV2State = {
      open: false,
      projectId: '',
      workspace: null,
      loading: false,
      error: '',
      busy: '',
      draft: '',
      researchKind: '',
      object: null,
      scrollTop: 0,
      streamingText: '',
      liveStick: true,
      refsOpen: false,
      taskMenuOpen: false,
      expandedArtifactId: '',
      notice: '',
      lastReceipt: null,
      memories: [],
      memoryLoaded: false,
    }

    const ASSISTANT_V2_ARTIFACT_LABELS = {
      answer: '回答分析',
      evidence_table: '证据表',
      structure_proposal: '结构提案',
      work_draft: '工作稿',
      review_report: '审阅报告',
      revision_proposal: '修改提案',
      response_plan: '审稿回应',
      research_gap: '研究缺口',
      framework_compare: '理论框架比较',
      web_search: '外部检索',
    }
    const ASSISTANT_V2_OBJECT_LABELS = {
      chapter: '章节', subtree: '子树', chapters: '多节', selection: '选区',
      note: '笔记', 'note-group': '笔记组', full: '全稿', project: '整个项目',
    }
    const ASSISTANT_V2_REF_LABELS = {
      chapter: '正文', plan: '规划', outline: '大纲', note: '笔记',
      annotation: '批注', ref: '文献', refFulltext: '文献全文', fileChunk: '文件片段',
    }
    const ASSISTANT_V2_ARTIFACT_STATUS_LABELS = {
      ready: '待审阅', applied: '已应用', partially_applied: '部分应用', rejected: '已拒绝', stale: '已过期',
    }
    const ASSISTANT_V2_ITEM_STATUS_LABELS = {
      pending: '待处理', accepted: '已接受', rejected: '已忽略', applied: '已应用', stale: '已过期',
    }
    const ASSISTANT_V2_OMIT_LABELS = {
      off: '未勾选', budget: '超预算', duplicate: '去重', notRelevant: '不相关', other: '省略',
    }

    function assistantV2Enabled() {
      // 保留对话历史的开关是 R3 新工作区的前置门：关闭时完全不读取 / 写入 ai-workspace，旧入口仍可按原行为工作。
      return typeof appPref === 'function' && appPref('assistantWorkspaceV2', true) !== false && appPref('aiRetainChats', true) !== false
    }

    /** 宽屏（内容宽度 ≥1100）：助手工作区常驻右轨，挤占而不是盖住写作内容；窄屏仍是侧滑层。 */
    function assistantV2DockedRail() {
      if (!assistantV2Enabled() || !assistantV2State.open || !S.data.project) return false
      if (S.ui.focusMode) return false
      const w = (typeof rootEl !== 'undefined' && rootEl && rootEl.clientWidth) || (typeof window !== 'undefined' ? window.innerWidth : 0) || 0
      return w >= 1100
    }

    function assistantV2IsOpen() {
      return !!(assistantV2State.open && assistantV2Enabled() && S.data.project)
    }

    /**
     * 写作右栏（① 笔记 / 文献详情，③ 停靠阅读）要露出时调用：
     * 助手若正停靠占据右轨就先收起，把位置让给主面板（否则点击会被静默吞掉）；点顶栏「助手」可原样切回。
     */
    function assistantV2YieldDockForPane() {
      if (!assistantV2DockedRail()) return false
      assistantV2State.open = false
      if (typeof toast === 'function') toast('已暂时收起助手，点顶栏「助手」可切回')
      return true
    }

    function assistantV2ClearState() {
      assistantV2State.open = false
      assistantV2State.projectId = ''
      assistantV2State.workspace = null
      assistantV2State.loading = false
      assistantV2State.error = ''
      assistantV2State.busy = ''
      assistantV2State.draft = ''
      assistantV2State.object = null
      assistantV2State.scrollTop = 0
      assistantV2State.streamingText = ''
      assistantV2State.liveStick = true
      assistantV2State.refsOpen = false
      assistantV2State.taskMenuOpen = false
      assistantV2State.expandedArtifactId = ''
      assistantV2State.notice = ''
      assistantV2State.lastReceipt = null
      assistantV2State.memories = []
      assistantV2State.memoryLoaded = false
    }

    function assistantV2ProjectTitle() {
      return S.data.project ? (S.data.project.title || S.data.project.name || '未命名项目') : ''
    }

    function assistantV2ChapterHit(cid) {
      return cid ? findChapter(S.data.outline || [], cid) : null
    }

    function assistantV2ChapterObject(cid) {
      const hit = assistantV2ChapterHit(cid)
      if (!hit) return null
      const node = hit.node
      const title = String(node.title || '').trim() || '未命名章节'
      return {
        kind: 'chapter', targetId: node.id, targetIds: [],
        title, pathAtTime: title, baseFingerprint: chapterHash(node),
      }
    }

    function assistantV2FullObject() {
      const flat = flattenOutline(S.data.outline || [])
      const fp = flat.map(x => `${x.node.id}:${chapterHash(x.node)}`).join('|')
      return { kind: 'full', targetId: '', targetIds: [], title: '全稿', pathAtTime: '全稿', baseFingerprint: draftFingerprint(fp) }
    }

    function assistantV2ProjectObject() {
      return {
        kind: 'project', targetId: '', targetIds: [], title: '整个项目', pathAtTime: '项目',
        baseFingerprint: `outline:${S.data.outlineRevision || 0}:${flattenOutline(S.data.outline || []).length}`,
      }
    }

    function assistantV2NoteObject(noteId) {
      const note = (S.data.notes || []).find(n => n && n.id === noteId)
      if (!note) return null
      return {
        kind: 'note', targetId: note.id, targetIds: [], title: String(note.title || '').trim() || '未命名笔记',
        pathAtTime: '素材', baseFingerprint: draftFingerprint(String(note.content || '')),
      }
    }

    /** R3 的默认对象只在新会话 / 本轮尚未发过消息时取当前位置；已有消息不会被视图变化回填。 */
    function assistantV2DefaultObject() {
      const seg = typeof currentSeg === 'function' ? currentSeg() : 'inbox'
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
      if (!object) return '未选择'
      const kind = ASSISTANT_V2_OBJECT_LABELS[object.kind] || '对象'
      if (object.kind === 'full' || object.kind === 'project') return kind
      let tail = ''
      if (object.kind === 'selection') tail = String(object.selection && object.selection.excerpt || '').replace(/\s+/g, ' ').slice(0, 24)
      else if (object.kind === 'chapters' || object.kind === 'note-group') tail = `${(object.targetIds || []).length} 项`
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
      const title = String(hit.node.title || '').trim() || '未命名章节'
      return {
        kind: 'selection', targetId: sel.chapterId, targetIds: [], title: `选区 · ${title}`,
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
        const title = String(node.title || '').trim() || '未命名章节'
        add(`chapter:${node.id}`, `章节 · ${title}`, assistantV2ChapterObject(node.id))
      }
      if (S.transient.sel) {
        const selectionObject = assistantV2SelectionObject(S.transient.sel)
        if (selectionObject) add(assistantV2ObjectValue(selectionObject), `选区 · ${selectionObject.selection.excerpt.replace(/\s+/g, ' ').slice(0, 24)}`, selectionObject)
      }
      const detail = S.ui.libDetail
      if (detail && detail.kind === 'note' && detail.id) {
        const noteObject = assistantV2NoteObject(detail.id)
        if (noteObject) add(`note:${noteObject.targetId}`, `笔记 · ${noteObject.title}`, noteObject)
      }
      add('full', '全稿', assistantV2FullObject())
      add('project', '整个项目', assistantV2ProjectObject())
      return out
    }

    function assistantV2ObjectFromValue(value) {
      const v = String(value || '')
      if (v === 'full') return assistantV2FullObject()
      if (v === 'project') return assistantV2ProjectObject()
      if (v.startsWith('chapter:')) return assistantV2ChapterObject(v.slice('chapter:'.length))
      if (v.startsWith('note:')) return assistantV2NoteObject(v.slice('note:'.length))
      if (v.startsWith('selection:')) {
        const parts = v.split(':')
        if (S.transient.sel && S.transient.sel.chapterId === parts[1]) return assistantV2SelectionObject(S.transient.sel)
        const hit = assistantV2ChapterHit(parts[1])
        if (!hit) return null
        const start = Number(parts[2]) || 0
        const end = Number(parts[3]) || 0
        const draft = String(hit.node.draft || '')
        const sel = { chapterId: parts[1], start, end, text: draft.slice(start, end) }
        return assistantV2SelectionObject(sel)
      }
      return null
    }

    function assistantV2ActiveSession() {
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
        const r = await api(`/projects/${pid}/assistant/workspace`)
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

    async function assistantV2HydrateProject(pid) {
      if (!assistantV2Enabled()) { assistantV2ClearState(); return }
      assistantV2ClearState()
      assistantV2State.projectId = pid
      await assistantV2FetchWorkspace(pid)
      if (assistantV2Enabled() && assistantV2State.projectId === pid) await assistantV2FetchMemory(pid)
    }

    async function assistantV2FetchMemory(pid) {
      if (!pid) return false
      try {
        const r = await api(`/projects/${pid}/assistant/memory`)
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
        if (typeof closeAiDrawer === 'function') closeAiDrawer()
        assistantV2ScheduleRenderAfterSettings()
        return
      }
      if (!S.data.project) return
      const pid = S.data.project.id
      assistantV2HydrateProject(pid).then(() => { if (assistantV2Enabled()) assistantV2ScheduleRenderAfterSettings() })
    }

    function closeAssistantV2() {
      if (!assistantV2State.open) return
      assistantV2State.open = false
      render()
    }

    function toggleAssistantV2() {
      if (!assistantV2Enabled() || !S.data.project) return
      assistantV2State.open = !assistantV2State.open
      if (assistantV2State.open) {
        if (typeof aiDrawer !== 'undefined' && aiDrawer.open && typeof closeAiDrawer === 'function') closeAiDrawer()
        if (!assistantV2State.workspace && !assistantV2State.loading) {
          assistantV2FetchWorkspace(S.data.project.id).then(() => { if (assistantV2State.open) render() })
        }
        assistantV2EnsureObject()
      }
      render()
      if (assistantV2State.open) {
        setTimeout(() => {
          try { const inp = rootEl && rootEl.querySelector('[data-aw-input]'); if (inp) inp.focus({ preventScroll: true }) } catch { /* ignore */ }
        }, 30)
      }
    }

    function toggleAssistantV2OrDrawer() {
      if (assistantV2Enabled()) toggleAssistantV2()
      else if (typeof toggleAiDrawer === 'function') toggleAiDrawer()
    }

    function openAssistantV2OrDrawer() {
      if (assistantV2Enabled()) { if (!assistantV2State.open) toggleAssistantV2() }
      else if (typeof openAiDrawer === 'function') openAiDrawer()
    }

    function assistantV2Notice(text, kind) {
      assistantV2State.notice = text || ''
      if (kind === 'error') assistantV2State.error = text || ''
    }

    async function assistantV2NewSession() {
      if (assistantV2State.busy || !assistantV2State.workspace || !S.data.project) return
      const pid = S.data.project.id
      assistantV2State.busy = 'session'
      assistantV2State.error = ''
      render()
      try {
        const r = await api(`/projects/${pid}/assistant/sessions`, { method: 'POST', body: { title: '新对话', baseRevision: assistantV2State.workspace.revision } })
        if (!S.data.project || S.data.project.id !== pid) return
        assistantV2State.workspace = r.workspace
        assistantV2State.draft = ''
        assistantV2State.object = null
        assistantV2State.scrollTop = 0
        assistantV2State.expandedArtifactId = ''
        assistantV2State.lastReceipt = null
        assistantV2EnsureObject()
      } catch (e) {
        assistantV2Notice((e && e.message) || String(e), 'error')
        toast('新建助手会话失败：' + ((e && e.message) || '未知错误'), 'err')
      } finally {
        assistantV2State.busy = ''
        render()
      }
    }

    async function assistantV2SetActiveSession(sid) {
      if (assistantV2State.busy || !assistantV2State.workspace || !sid || !S.data.project) return
      if (assistantV2State.workspace.activeSessionId === sid) return
      const pid = S.data.project.id
      assistantV2State.busy = 'session'
      assistantV2State.error = ''
      render()
      try {
        const r = await api(`/projects/${pid}/assistant/sessions/${sid}`, { method: 'PATCH', body: { active: true, baseRevision: assistantV2State.workspace.revision } })
        if (!S.data.project || S.data.project.id !== pid) return
        assistantV2State.workspace = r.workspace
        assistantV2State.draft = ''
        assistantV2State.object = null
        assistantV2State.scrollTop = 0
        assistantV2State.expandedArtifactId = ''
        assistantV2State.lastReceipt = null
        assistantV2EnsureObject()
      } catch (e) {
        assistantV2Notice((e && e.message) || String(e), 'error')
        toast('切换助手会话失败：' + ((e && e.message) || '未知错误'), 'err')
      } finally {
        assistantV2State.busy = ''
        render()
      }
    }

    async function assistantV2EnsureServerSession() {
      const existing = assistantV2ActiveSession()
      if (existing) return existing
      if (!S.data.project || !assistantV2State.workspace) return null
      const r = await api(`/projects/${S.data.project.id}/assistant/sessions`, {
        method: 'POST', body: { title: '新对话', baseRevision: assistantV2State.workspace.revision },
      })
      assistantV2State.workspace = r.workspace
      return r.session || assistantV2ActiveSession()
    }

    function assistantV2ApiHistory(session) {
      return (session && Array.isArray(session.messages) ? session.messages : [])
        .filter(m => m && (m.role === 'user' || m.role === 'assistant') && String(m.content || '').trim())
        .slice(-15)
        .map(m => ({ role: m.role, content: String(m.content) }))
    }

    /** R4：只把 receipts 里的 included 交给 /assistant/chat mode=workspace；不再回灌旧版隐式上下文。 */
    function assistantV2ChatPayload(object, session, text, included) {
      const model = S.ui.model || {}
      return {
        mode: 'workspace', provider: model.provider, model: model.model, object,
        references: Array.isArray(included) ? included : [],
        messages: [...assistantV2ApiHistory(session), { role: 'user', content: text }],
      }
    }

    function assistantV2RefFromSource(source) {
      if (!source || !source.id) return null
      const excerpt = String(source.snippet || source.label || source.title || '').trim().slice(0, 4000)
      if (!excerpt) return null
      const sourceType = source.kind === 'zotero-annotation' ? 'annotation' : source.kind === 'file-block' ? 'fileChunk' : 'note'
      return { sourceType, sourceId: source.id, title: String(source.title || '来源').slice(0, 400), locator: '检索命中', excerpt, mode: 'retrieved', included: true }
    }

    let awLivePaintFrame = 0

    /** 列表是否贴底（用户上滚看历史时不抢滚动）。 */
    function assistantV2ListStuck(list) {
      if (!list) return true
      const h = Number(list.scrollHeight), t = Number(list.scrollTop), c = Number(list.clientHeight)
      if (!(h > 0) || !isFinite(h) || !isFinite(c)) return true
      return h - t - c <= 40
    }

    function assistantV2PaintLiveNow() {
      if (!rootEl) return
      const el = rootEl.querySelector('.wd-aw-live-text')
      if (el) assistantV2FillMarkdown(el, assistantV2State.streamingText || '正在整理回答…', { streaming: true, citeMap: assistantV2LiveCiteMap(), memMap: assistantV2MemCiteMap(), decorateCite: assistantV2DecorateCitation })
      const list = rootEl.querySelector('.wd-aw-list')
      if (list && assistantV2State.liveStick !== false) list.scrollTop = list.scrollHeight
    }

    /** 流式增量合并到下一帧再重绘（一帧最多一次），避免每个 delta 都重建 DOM。没有 rAF 的环境（测试）同步重绘。 */
    function assistantV2PaintLive() {
      if (typeof requestAnimationFrame !== 'function') { assistantV2PaintLiveNow(); return }
      if (awLivePaintFrame) return
      awLivePaintFrame = requestAnimationFrame(() => { awLivePaintFrame = 0; assistantV2PaintLiveNow() })
    }

    /** 流式期间的引用表：取最近一次回执的 included 候选。 */
    function assistantV2LiveCiteMap() {
      const r = assistantV2State.lastReceipt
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
      const kind = ASSISTANT_V2_REF_LABELS[ref && ref.sourceType] || '来源'
      return [kind, String((ref && ref.title) || ''), String((ref && ref.locator) || '')].filter(Boolean).join(' · ')
    }

    /**
     * 把回答里的引用占位换成 chip：[R#] → 可点按钮（点开素材预览弹窗），[M#] → 不可点的约定 chip（title 显示约定文本）。
     * 未知编号（模型幻觉出的 [R9] 等）返回 false，由 assistantV2FillMarkdown 清掉，不静默给假链接。
     */
    /** P2：引用 chip 带页码 / 小节（仅文献全文来源；「第 12 页」「§Method」），一眼看出依据在哪 */
    function assistantV2CiteLocShort(ref) {
      if (!ref || ref.sourceType !== 'refFulltext') return ''
      const loc = String(ref.locator || '')
      const m = loc.match(/第\s*(\d+)\s*页/)
      if (m) return '第' + m[1] + '页'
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
        const label = '查看引用 ' + key + '：' + assistantV2CiteLabel(ref)
        const locShort = assistantV2CiteLocShort(ref)
        const chip = h('button', {
          class: 'wd-aw-cite', type: 'button', dataset: { awCite: '1', cite: key }, title: label, 'aria-label': label,
          onClick: e => { if (e && e.stopPropagation) e.stopPropagation(); assistantV2OpenRefPreview(ref) },
        }, key, locShort ? h('span', { class: 'wd-aw-cite-loc', dataset: { awCiteLoc: '1' } }, locShort) : null)
        parent.insertBefore(chip, mk)
        parent.removeChild(mk)
        return true
      }
      if (key[0] === 'M') {
        const mem = opts && opts.memMap ? opts.memMap[key] : null
        if (!mem) return false
        const chip = h('span', { class: 'wd-aw-cite is-mem', dataset: { awCiteMem: key }, title: '项目约定 ' + key + '：' + String(mem.text || '') }, key)
        parent.insertBefore(chip, mk)
        parent.removeChild(mk)
        return true
      }
      return false
    }

    /** 点引用：素材类（笔记 / 批注 / 文献，旧版全文引用降级为文献题录）→ 预览弹窗；正文类 → 跳到章节并恢复选区（宽屏不关助手）。 */
    async function assistantV2OpenRefPreview(ref) {
      if (!ref || !S.data.project) return
      if (typeof materialPeekPreviewable === 'function' && materialPeekPreviewable(ref) && typeof openMaterialPeek === 'function') {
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

    async function assistantV2Send() {
      const st = assistantV2State
      if (!st.workspace || st.busy || !S.data.project) return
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
      let session = assistantV2ActiveSession()
      // 批次 3 #1：默认自动读取——本轮回答若附 wd-need 阅读申请，结束后自动走一次「读取 → 续读」（单轮仅 1 次，续读再申请留在卡片上）
      let autoReadMsg = null
      let autoReadSession = null
      render()
      try {
        const pinList = session && Array.isArray(session.pins) ? session.pins : []
        const prevUsers = session && Array.isArray(session.messages) ? session.messages.filter(m => m && m.role === 'user' && String(m.content || '').trim()) : []
        const lastUser = prevUsers.length ? String(prevUsers[prevUsers.length - 1].content || '').slice(-500) : ''
        const rr = await api(`/projects/${pid}/assistant/retrieve`, {
          method: 'POST',
          body: { query: text, object, ...(pinList.length ? { pins: pinList } : {}), ...(lastUser ? { lastUser } : {}) },
        })
        if (!sameProject()) return
        const receipt = rr && rr.receipt
        if (!receipt) throw new Error('没有收到检索回执')
        st.lastReceipt = receipt
        if (receipt.included && receipt.included.length && typeof requireModel === 'function' && !requireModel()) return
        const historySession = session
        if (!session) session = await assistantV2EnsureServerSession()
        if (!session) throw new Error('没有可用的助手会话')
        const sent = await api(`/projects/${pid}/assistant/sessions/${session.id}/messages`, {
          method: 'POST',
          body: { role: 'user', content: text, turn: { object }, refs: receipt.candidates, baseRevision: st.workspace.revision },
        })
        if (!sameProject()) return
        st.workspace = sent.workspace
        st.draft = ''
        st.scrollTop = 1e9
        const turnId = sent.message && (sent.message.turnId || (sent.message.turn && sent.message.turn.id) || '')
        if (!receipt.included || !receipt.included.length) {
          const noText = `在当前项目材料里没有检索到与「${text.slice(0, 80)}」相关的依据。可以换一个更具体的词，或显式指定要我看的章节 / 笔记。`
          const reply = await api(`/projects/${pid}/assistant/sessions/${session.id}/messages`, {
            method: 'POST', body: { role: 'assistant', content: noText, turnId, status: 'done', baseRevision: st.workspace.revision },
          })
          if (!sameProject()) return
          st.workspace = reply.workspace
          st.notice = ''
          return
        }
        const payload = assistantV2ChatPayload(object, historySession, text, receipt.included)
        st.busy = 'send'
        render()
        let gotDone = false
        let finalText = ''
        let needRequests = []
        let needQuestion = ''
        const ctl = new AbortController()
        st.controller = ctl
        await postSse(`/projects/${pid}/assistant/chat`, payload, ctl.signal, evt => {
          if (!evt || !evt.type) return
          if (evt.type === 'delta') { st.streamingText += String(evt.text || ''); assistantV2PaintLive() }
          else if (evt.type === 'done') {
            gotDone = true
            finalText = evt.displayText != null ? String(evt.displayText) : String(evt.text || st.streamingText)
            needRequests = Array.isArray(evt.requests) ? evt.requests : []
            needQuestion = String(evt.requestQuestion || '')
          } else if (evt.type === 'error') {
            st.error = String(evt.message || '模型调用失败')
          } else if (evt.type === 'aborted') {
            st.error = '生成已中止'
          }
        })
        if (st.error) throw new Error(st.error)
        if (!gotDone) { gotDone = true; finalText = st.streamingText || '（没有收到回答）' }
        const reply = await api(`/projects/${pid}/assistant/sessions/${session.id}/messages`, {
          method: 'POST',
          body: {
            role: 'assistant', content: finalText, turnId, status: 'done',
            ...(usedModel ? { model: usedModel } : {}),
            ...(needRequests.length ? { readRequests: needRequests, readState: 'pending', ...(needQuestion ? { readQuestion: needQuestion } : {}) } : {}),
            baseRevision: st.workspace.revision,
          },
        })
        if (!sameProject()) return
        st.workspace = reply.workspace
        st.streamingText = ''
        st.scrollTop = 1e9
        st.notice = Array.isArray(receipt.notices) ? receipt.notices.filter(Boolean).join(' ') : ''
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
            const created = await api(`/projects/${pid}/assistant/artifacts`, {
              method: 'POST',
              body: {
                sessionId: session.id, type: artType, title: `${artLabel} · ${text.slice(0, 28)}`,
                payload: { kind: artType, question: text, answer: finalText, points: assistantV2ResearchPoints(finalText), model: usedModel ? usedModel.model : '', generatedAt: new Date().toISOString() },
                baseRevision: st.workspace.revision,
              },
            })
            if (!sameProject()) return
            st.workspace = created.workspace
            st.expandedArtifactId = created.artifact ? created.artifact.id : ''
          } catch (e) { st.error = '研究结论保存为成果失败：' + ((e && e.message) || String(e)) }
        }
      } catch (e) {
        st.error = (e && e.message) || String(e)
        st.streamingText = ''
        toast('助手请求失败：' + st.error, 'err')
      } finally {
        st.busy = ''
        st.controller = null
        render()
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
      const plan = String(node && node.plan || '').trim()
      if (plan) return plan
      try { if (node && node.planDoc) return richDocToPlainText(node.planDoc).trim() } catch { /* ignore broken plan doc */ }
      return ''
    }

    /** 与 src/assistant-writeback.js reviewBaseFingerprint 同一公式；用于显示 / 保存过期基线。 */
    function assistantV2ReviewFingerprint(kind, chapterId) {
      const flat = flattenOutline(S.data.outline || [])
      if (kind === 'section_audit') {
        const hit = assistantV2ChapterHit(chapterId)
        return hit ? chapterHash(hit.node) : ''
      }
      if (kind === 'outline_audit') {
        return draftFingerprint(JSON.stringify(flat.map(({ node }) => [
          node.id, node.title || '', node.requirement || '', Number(node.targetWords) || 0,
          node.plan || '', Array.isArray(node.noteIds) ? node.noteIds : [], Array.isArray(node.fileIds) ? node.fileIds : [],
        ])))
      }
      if (kind === 'manuscript_audit') return draftFingerprint(JSON.stringify(flat.map(({ node }) => [node.id, node.draft || ''])))
      return ''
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
      if (typeof closeAiPopover === 'function') { try { closeAiPopover() } catch { /* ignore */ } }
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
      if (typeof requireModel === 'function' && !requireModel()) return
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
      const model = S.ui.model || {}
      st.busy = kind
      st.error = ''
      st.notice = ''
      render()
      try {
        let session = assistantV2ActiveSession()
        if (!session) session = await assistantV2EnsureServerSession()
        if (!session) throw new Error('没有可用的助手会话')
        let r
        if (kind === 'section') r = await api(`/projects/${pid}/chapters/${chapterId}/audit`, { method: 'POST', body: { provider: model.provider, model: model.model } })
        else if (kind === 'outline') r = await api(`/projects/${pid}/outline/audit`, { method: 'POST', body: { provider: model.provider, model: model.model } })
        else r = await api(`/projects/${pid}/audit`, { method: 'POST', body: { provider: model.provider, model: model.model } })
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
        const created = await api(`/projects/${pid}/assistant/artifacts`, {
          method: 'POST',
          body: { sessionId: session.id, type: 'review_report', title, payload, base, items, baseRevision: st.workspace.revision },
        })
        st.workspace = created.workspace
        st.expandedArtifactId = created.artifact && created.artifact.id || ''
        if (options.recheckOf) {
          const old = st.workspace.artifacts.find(a => a.id === options.recheckOf)
          if (old && old.status !== 'stale') {
            const patched = await api(`/projects/${pid}/assistant/artifacts/${options.recheckOf}`, {
              method: 'PATCH', body: { status: 'stale', baseRevision: st.workspace.revision },
            })
            st.workspace = patched.workspace
          }
        }
        st.notice = `已生成「${title}」成果卡（${issues.length} 项）。逐项接受 / 忽略或重查不会自动改正文；生成和写入的是成果与快照。`
      } catch (e) {
        st.error = (e && e.message) || String(e)
        toast('检查失败：' + st.error, 'err')
      } finally {
        st.busy = ''
        render()
      }
    }

    function assistantV2MemoryTypeLabel(kind) {
      return ({ question: '核心研究问题', thesis: '中心论点', concept: '概念定义', term: '术语约定', counterargument: '反例及拟回应', constraint: '写作要求' })[kind] || '项目约定'
    }

    async function assistantV2RemoveMemory(id) {
      if (!S.data.project) return
      try {
        const r = await api(`/projects/${S.data.project.id}/assistant/memory/${id}`, { method: 'DELETE' })
        assistantV2State.memories = r && r.memory && Array.isArray(r.memory.items) ? r.memory.items : []
        render()
        toast('已删除这条项目约定；不会影响过去已保存的回答。')
        return true
      } catch (e) { toast('删除项目约定失败：' + ((e && e.message) || String(e)), 'err'); return false }
    }

    function assistantV2EditMemoryDialog(item) {
      if (typeof showModal !== 'function' || !S.data.project || !item) return
      const pid = S.data.project.id
      const kindSel = h('select', { class: 'wd-input', 'aria-label': '约定类型', dataset: { awMemoryEditKind: '1' } },
        ...Object.entries({ question: '核心研究问题', thesis: '中心论点', concept: '概念定义', term: '术语约定', counterargument: '反例及拟回应', constraint: '写作要求' })
          .map(([value, label]) => h('option', { value }, label)))
      kindSel.value = item.kind || 'thesis'
      const textIn = h('textarea', { class: 'wd-input wd-form-textarea', rows: '3', maxlength: '1000', dataset: { awMemoryEditText: '1' } })
      textIn.value = String(item.text || '')
      const saveBtn = h('button', { class: 'wd-btn wd-btn-primary', type: 'button', dataset: { awMemoryEditSave: '1' }, onClick: async () => {
        const text = String(textIn.value || '').trim()
        if (!text) { toast('项目约定内容不能为空', 'warn'); return }
        saveBtn.disabled = true
        try {
          const r = await api(`/projects/${S.data.project.id}/assistant/memory/${item.id}`, { method: 'PATCH', body: { kind: kindSel.value, text } })
          assistantV2State.memories = r && r.memory && Array.isArray(r.memory.items) ? r.memory.items : assistantV2State.memories
          closeModal(true)
          closeModal(true)
          assistantV2OpenMemoryDialog()
          render()
          toast('已更新这条项目约定；来源保留不变，不影响过去已保存的回答。')
        } catch (e) { toast('更新项目约定失败：' + ((e && e.message) || String(e)), 'err'); saveBtn.disabled = false }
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
      if (typeof showModal !== 'function' || !S.data.project) return
      const pid = S.data.project.id
      const kindSel = h('select', { class: 'wd-input', 'aria-label': '约定类型' },
        ...Object.entries({ question: '核心研究问题', thesis: '中心论点', concept: '概念定义', term: '术语约定', counterargument: '反例及拟回应', constraint: '写作要求' })
          .map(([value, label]) => h('option', { value }, label)))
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
            const r = await api(`/projects/${pid}/assistant/memory`, {
              method: 'POST',
              body: { kind: kindSel.value, text, source: { type: 'manual', label: String(sourceIn.value || '').trim() || '作者手动确认' } },
            })
            assistantV2State.memories = r && r.memory && Array.isArray(r.memory.items) ? r.memory.items : []
            render()
            closeModal()
            toast('已保存为项目约定；之后的提问会带入并显示采用范围。')
          } catch (e) { toast('保存项目约定失败：' + ((e && e.message) || String(e)), 'err'); saveBtn.disabled = false }
        },
      }, '保存为约定')
      const content = h('div', { class: 'wd-aw-memory-dialog' },
        h('div', { class: 'wd-data-sub' }, '这里只放作者明确确认的约定：研究问题、中心论点、概念 / 术语、反例和写作要求。它们会随每次提问带入，但不是证据，不会被用来伪造 [R#] 引用。'),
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
        title: items.length ? `项目约定（${items.length} 条已确认）：遵守它们，但不是证据来源` : '还没有项目约定：点击添加作者确认的约定',
        'aria-label': items.length ? `项目约定 ${items.length} 条，点开管理` : '添加项目约定',
        onClick: () => assistantV2OpenMemoryDialog(),
      }, items.length ? `约定 ${items.length}` : '约定 +')
    }

    function assistantV2OpenReviewerResponseDialog() {
      if (typeof showModal !== 'function' || !S.data.project) return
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
            if (!session) throw new Error('没有可用的助手会话')
            const created = await api(`/projects/${S.data.project.id}/assistant/artifacts`, {
              method: 'POST',
              body: {
                sessionId: session.id, type: 'response_plan', title: `审稿回应 · ${tasks[0].text.slice(0, 22)}`,
                payload: { kind: 'reviewer_response', comments: comments.slice(0, 16000), tasks, letter: '', model: '', generatedAt: '' },
                baseRevision: assistantV2State.workspace.revision,
              },
            })
            assistantV2State.workspace = created.workspace
            assistantV2State.expandedArtifactId = created.artifact && created.artifact.id || ''
            assistantV2State.notice = `已把审稿意见拆成 ${tasks.length} 条任务。先核对任务，再点「生成回应稿」；不会自动写正文。`
            closeModal()
            render()
          } catch (e) { toast('建立审稿任务失败：' + ((e && e.message) || String(e)), 'err'); btn.disabled = false }
        },
      }, '拆成任务')
      const content = h('div', { class: 'wd-aw-memory-dialog' },
        h('div', { class: 'wd-data-sub' }, '先拆成可逐条处理的任务；再由模型起草一份待作者修改的回应稿。模型不得编造已完成的修改，也不会改正文。'),
        area,
        h('div', { class: 'wd-aw-item-actions' }, btn),
      )
      showModal({ title: '审稿意见 → 任务 → 回应稿', width: 660, content, footer: [h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, '关闭')] })
    }

    async function assistantV2GenerateResponseLetter(art) {
      const st = assistantV2State
      if (st.busy || !st.workspace || !art || !S.data.project) return
      if (!art.payload || art.payload.kind !== 'reviewer_response') return
      if (typeof requireModel === 'function' && !requireModel()) return
      const model = S.ui.model || {}
      st.busy = 'response'; st.error = ''; st.notice = ''
      render()
      try {
        const r = await api(`/projects/${S.data.project.id}/assistant/reviewer-response`, {
          method: 'POST',
          body: { comments: art.payload.comments || '', tasks: art.payload.tasks || [], provider: model.provider, model: model.model },
        })
        const letter = String(r && r.text || '').trim()
        if (!letter) throw new Error('模型没有返回可用的回应稿')
        const patched = await api(`/projects/${S.data.project.id}/assistant/artifacts/${art.id}`, {
          method: 'PATCH',
          body: {
            payload: { ...art.payload, letter, model: r.model || '', generatedAt: r.generatedAt || new Date().toISOString() },
            baseRevision: st.workspace.revision,
          },
        })
        st.workspace = patched.workspace
        st.expandedArtifactId = art.id
        st.notice = '回应稿草稿已保存到成果。请逐句核对真实修改与承诺，再决定是否拿出去。'
      } catch (e) {
        st.error = (e && e.message) || String(e)
        toast('生成回应稿失败：' + st.error, 'err')
      } finally {
        st.busy = ''
        render()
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
      st.busy = 'responseTask'; st.error = ''; st.notice = ''
      render()
      try {
        const r = await api(`/projects/${S.data.project.id}/assistant/artifacts/${art.id}`, {
          method: 'PATCH',
          body: { payload: { ...art.payload, tasks: nextTasks }, baseRevision: st.workspace.revision },
        })
        st.workspace = r.workspace
        st.notice = nextStatus === 'done' ? '已把这条审稿任务标为「已完成」；只是任务状态，不改正文，也不代表修改已实际完成。'
          : '已把这条审稿任务恢复为「待处理」。'
      } catch (e) {
        st.error = (e && e.message) || String(e)
        toast('审稿任务状态更新失败：' + st.error, 'err')
      } finally {
        st.busy = ''
        render()
      }
    }

    function assistantV2OpenWebSearchDialog() {
      if (typeof showModal !== 'function' || !S.data.project) return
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
          const r = await api(`/projects/${pid}/assistant/web-search`, { method: 'POST', body: { query: q } })
          results = Array.isArray(r && r.results) ? r.results : []
          lastWebQuery = String(r && r.query || q)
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
                if (!session) throw new Error('没有可用的助手会话')
                const created = await api(`/projects/${pid}/assistant/artifacts`, {
                  method: 'POST',
                  body: { sessionId: session.id, type: 'web_search', title: `外部检索 · ${lastWebQuery.slice(0, 28)}`,
                    payload: { kind: 'web_search', query: lastWebQuery, provider: 'bing-rss', results: chosen, generatedAt: new Date().toISOString() },
                    baseRevision: assistantV2State.workspace.revision },
                })
                assistantV2State.workspace = created.workspace
                assistantV2State.expandedArtifactId = created.artifact ? created.artifact.id : ''
                assistantV2State.notice = '已把所选网页线索保存为外部检索成果（只作线索，不是证据，未改动正文）。'
                closeModal()
                render()
                toast('已保存外部检索成果')
              } catch (e) { toast('保存外部检索成果失败：' + ((e && e.message) || String(e)), 'err') }
            } }, '保存所选线索为成果'),
          ))
        } catch (e) {
          resultBox.replaceChildren(h('div', { class: 'wd-aw-error' }, (e && e.message) || String(e)))
        }
        searchBtn.disabled = false
      } }, '检索')
      qIn.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); searchBtn.click() } })
      const modal = showModal({
        title: '外部网页检索', width: 660,
        content: h('div', { class: 'wd-aw-memory-dialog' },
          h('div', { class: 'wd-data-sub' }, '这是作者显式发起的单独动作：只把关键词发送给 Bing 搜索，不发送正文、笔记或项目数据。返回的网页线索需作者核对；不会自动当证据，也不会自动入库或改正文。'),
          h('div', { class: 'wd-set-inline' }, qIn, searchBtn),
          resultBox,
        ),
        footer: [h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, '关闭')],
      })
      try { if (modal && modal.querySelector) setTimeout(() => { try { qIn.focus() } catch { /* ignore */ } }, 30) } catch { /* ignore */ }
    }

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

    let lastWebQuery = ''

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
      st.busy = 'review'; st.error = ''; st.notice = ''
      render()
      try {
        const r = await api(`/projects/${S.data.project.id}/assistant/artifacts/${art.id}/review-item`, {
          method: 'POST', body: { itemId: item.id, status, baseRevision: st.workspace.revision },
        })
        st.workspace = r.workspace
        st.notice = status === 'accepted' ? '已把这条审阅标记为「接受」；不会自动改正文。'
          : status === 'rejected' ? '已把这条审阅标记为「忽略」。' : '已把这条审阅恢复为「待处理」。'
      } catch (e) {
        st.error = (e && e.message) || String(e)
        toast('审阅条目更新失败：' + st.error, 'err')
      } finally {
        st.busy = ''
        render()
      }
    }

    function assistantV2TextAnchor(draft, start, end) {
      const s = Number(start), e = Number(end)
      if (!Number.isInteger(s) || !Number.isInteger(e) || s < 0 || e <= s || e > draft.length) return null
      const quote = draft.slice(s, e)
      if (!quote.trim()) return null
      let occurrence = 0
      for (let pos = draft.indexOf(quote); pos >= 0 && pos < s; pos = draft.indexOf(quote, pos + 1)) occurrence++
      return {
        start: s, end: e, quote, quoteHash: draftFingerprint(quote), occurrence,
        contextBefore: draft.slice(Math.max(0, s - 60), s), contextAfter: draft.slice(e, e + 60),
        baseHash: draftFingerprint(draft),
      }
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
      if (typeof requireModel === 'function' && !requireModel()) return
      const pid = S.data.project.id
      const model = S.ui.model || {}
      st.busy = 'revise'; st.error = ''; st.notice = ''
      render()
      try {
        let session = assistantV2ActiveSession()
        if (!session) session = await assistantV2EnsureServerSession()
        if (!session) throw new Error('没有可用的助手会话')
        const r = await api(`/projects/${pid}/revise`, {
          method: 'POST',
          body: {
            selection: issue.quote, instruction: issue.suggestion || issue.problem || '请在不改变原意的前提下改写这一句',
            chapterTitle: hit.node.title || '', contextBefore: draft.slice(Math.max(0, issue.start - 60), issue.start),
            contextAfter: draft.slice(issue.end, issue.end + 60), provider: model.provider, model: model.model, stream: false,
          },
        })
        const after = String(r && r.text || '').trim()
        if (!after) throw new Error('模型没有返回改写文本')
        const anchor = assistantV2TextAnchor(draft, issue.start, issue.end)
        if (!anchor) throw new Error('原句锚点已失效，请重查')
        const created = await api(`/projects/${pid}/assistant/artifacts`, {
          method: 'POST',
          body: {
            sessionId: session.id, type: 'revision_proposal', title: `改写提案 · ${issue.quote.slice(0, 16)}`,
            base: { kind: 'text_revision', fingerprint: chapterHash(hit.node), chapterId },
            payload: { kind: 'text_revision', chapterId, chapterTitle: hit.node.title || '', sourceArtifactId: art.id, sourceIssueIndex: issueIndex },
            items: [{
              id: 'rw_1', status: 'pending', before: issue.quote, after: after.slice(0, 12000),
              reason: issue.suggestion || issue.problem || '', target: { documentType: 'chapterDraft', documentId: chapterId, anchor },
            }],
            baseRevision: st.workspace.revision,
          },
        })
        st.workspace = created.workspace
        st.expandedArtifactId = created.artifact && created.artifact.id || ''
        st.notice = '已生成改写提案；尚未写入正文。核对原句与改后文字后再自己点「应用」。'
      } catch (e) {
        st.error = (e && e.message) || String(e)
        toast('生成改写提案失败：' + st.error, 'err')
      } finally {
        st.busy = ''
        render()
      }
    }

    async function assistantV2MakePlanProposal(art) {
      const st = assistantV2State
      if (st.busy || !st.workspace || !art || !S.data.project) return
      if (!art.payload || art.payload.kind !== 'chapter_plan') return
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
        if (!session) throw new Error('没有可用的助手会话')
        const created = await api(`/projects/${S.data.project.id}/assistant/artifacts`, {
          method: 'POST',
          body: {
            sessionId: session.id, type: 'revision_proposal', title: `规划写入提案 · ${hit.node.title || '章节'}`,
            base: { kind: 'plan_append', fingerprint: baseHash, chapterId },
            payload: { kind: 'plan_append', chapterId, chapterTitle: hit.node.title || '', sourceArtifactId: art.id },
            items: [{
              id: 'pw_1', status: 'pending', before: before.slice(0, 12000), after: after.slice(0, 12000),
              reason: '将 AI 生成的规划追加到当前规划末尾；保留已有规划节点与笔记链接。',
              target: { documentType: 'chapterPlan', documentId: chapterId, anchor: { mode: 'append', baseHash } },
            }],
            baseRevision: st.workspace.revision,
          },
        })
        st.workspace = created.workspace
        st.expandedArtifactId = created.artifact && created.artifact.id || ''
        st.notice = '已生成规划写入提案：只追加到规划末尾，保留已有规划；确认前不会改动规划。'
      } catch (e) {
        st.error = (e && e.message) || String(e)
        toast('生成规划写入提案失败：' + st.error, 'err')
      } finally {
        st.busy = ''
        render()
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
      const ok = await confirmDialog({
        title: '应用修改提案？',
        message: `将把 ${requested.length} 条${isPlan ? '规划追加' : '正文修改'}应用到「${title}」。\n\n写入前会创建自动版本快照；应用后可用「撤销应用」恢复，也可在版本历史里找回。若之后又改过文稿，撤销会提示冲突，不会静默覆盖。`,
        confirmText: isPlan ? '写入规划' : '写入正文',
      })
      if (!ok) return
      const requestId = `wb-apply:${art.id}:${art.version || 1}:${requested.slice().sort().join(',')}`
      st.busy = 'writeback'; st.error = ''; st.notice = ''
      render()
      try {
        const r = await api(`/projects/${S.data.project.id}/assistant/artifacts/${art.id}/apply`, {
          method: 'POST', body: { requestId, itemIds: requested, baseRevision: st.workspace.revision },
        })
        st.workspace = r.workspace
        if (Array.isArray(r.chapters)) S.data.outline = r.chapters
        if (typeof r.outlineRevision === 'number') S.data.outlineRevision = r.outlineRevision
        if (typeof markOutlineSynced === 'function') markOutlineSynced()
        if (typeof refreshChapterView === 'function') refreshChapterView()
        st.expandedArtifactId = art.id
        st.notice = `已应用 ${requested.length} 条修改到${isPlan ? '章节规划' : '正文'}，并创建了应用前版本快照。可在本成果卡「撤销应用」或版本历史里恢复。`
      } catch (e) {
        st.error = (e && e.message) || String(e)
        toast('应用修改提案失败：' + st.error, 'err')
      } finally {
        st.busy = ''
        render()
      }
    }

    async function assistantV2UndoArtifact(art) {
      const st = assistantV2State
      if (st.busy || !st.workspace || !art || !S.data.project) return
      const undo = art.payload && art.payload.undo
      if (!undo || !undo.versionId || undo.undoneAt) return
      const chapterId = art.payload && art.payload.chapterId
      const title = ((assistantV2ChapterHit(chapterId) || {}).node || {}).title || '目标章节'
      const ok = await confirmDialog({
        title: '撤销 AI 写回？',
        message: `将恢复到应用前快照（${undo.versionId}）的「${title}」内容，并把受影响条目还原为「待处理」。\n\n如果应用后又在别处改过文稿，服务器会拒绝撤销，不会静默覆盖。`,
        confirmText: '撤销应用',
      })
      if (!ok) return
      const requestId = `wb-undo:${art.id}:${art.version || 1}`
      st.busy = 'undo'; st.error = ''; st.notice = ''
      render()
      try {
        const r = await api(`/projects/${S.data.project.id}/assistant/artifacts/${art.id}/undo`, {
          method: 'POST', body: { requestId, baseRevision: st.workspace.revision },
        })
        st.workspace = r.workspace
        if (Array.isArray(r.chapters)) S.data.outline = r.chapters
        if (typeof r.outlineRevision === 'number') S.data.outlineRevision = r.outlineRevision
        if (typeof markOutlineSynced === 'function') markOutlineSynced()
        if (typeof refreshChapterView === 'function') refreshChapterView()
        st.expandedArtifactId = art.id
        st.notice = '已撤销写回并恢复到应用前快照；受影响条目回到「待处理」，仍可再次审阅。'
      } catch (e) {
        st.error = (e && e.message) || String(e)
        toast('撤销失败：' + st.error, 'err')
      } finally {
        st.busy = ''
        render()
      }
    }

    async function assistantV2RunPlan() {
      const st = assistantV2State
      if (!st.workspace || st.busy || !S.data.project) return
      if (typeof requireModel === 'function' && !requireModel()) return
      const object = assistantV2CurrentObject()
      const chapterId = assistantV2ObjectChapterId(object)
      if (!chapterId) { toast('先选择一节，再生成章节规划', 'warn'); return }
      const hit = assistantV2ChapterHit(chapterId)
      const pid = S.data.project.id
      const model = S.ui.model || {}
      st.busy = 'plan'; st.error = ''; st.notice = ''
      render()
      try {
        let session = assistantV2ActiveSession()
        if (!session) session = await assistantV2EnsureServerSession()
        if (!session) throw new Error('没有可用的助手会话')
        const r = await api(`/projects/${pid}/chapters/${chapterId}/plan`, { method: 'POST', body: { provider: model.provider, model: model.model } })
        const text = String(r && r.text || '')
        if (!text.trim()) throw new Error('模型没有返回可用的规划文本')
        const title = `章节规划 · ${hit ? (hit.node.title || '未命名章节') : '章节'}`
        const created = await api(`/projects/${pid}/assistant/artifacts`, {
          method: 'POST',
          body: {
            sessionId: session.id, type: 'structure_proposal', title,
            payload: { kind: 'chapter_plan', chapterId, chapterTitle: hit ? (hit.node.title || '') : '', text: text.slice(0, 100000), wordCount: r.wordCount || 0, context: r.context || {}, model: r.model || '', generatedAt: r.generatedAt || '' },
            baseRevision: st.workspace.revision,
          },
        })
        st.workspace = created.workspace
        st.expandedArtifactId = created.artifact && created.artifact.id || ''
        st.notice = `已生成「${title}」规划成果。仅供作者审阅，未写入章节规划；应用 / 逐项采纳留待写回批次。`
      } catch (e) {
        st.error = (e && e.message) || String(e)
        toast('AI 规划生成失败：' + st.error, 'err')
      } finally {
        st.busy = ''
        render()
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
      const previewable = ref && typeof materialPeekPreviewable === 'function' && materialPeekPreviewable(ref)
      const titleText = (ref && (ref.title || ref.sourceId)) || '未命名来源'
      const titleNode = previewable
        ? h('button', {
            class: 'wd-aw-ref-title is-link', type: 'button', dataset: { awRefOpen: '1' }, title: '预览这条素材（不离开当前写作现场）',
            onClick: e => { if (e && e.stopPropagation) e.stopPropagation(); assistantV2OpenRefPreview(ref) },
          }, titleText)
        : h('span', { class: 'wd-aw-ref-title' }, titleText)
      const session = assistantV2ActiveSession()
      const pinCandidate = !omitted ? assistantV2PinFromRef(ref) : null
      const pinnedNow = pinnedOrigin || (pinCandidate && assistantV2PinList(session).some(p => assistantV2PinKey(p) === assistantV2PinKey(pinCandidate)))
      const metaText = `${ref.locator ? `${ref.locator} · ` : ''}${omitted ? `未发送 · ${ASSISTANT_V2_OMIT_LABELS[ref.omitReason] || '省略'}` : `${ref.chars || 0} 字 · 已送入`}${ref.truncated && !omitted ? `（共 ${Number(ref.sourceChars) || '?'} 字，仅送前 ${ref.chars || 0} 字）` : ''}`
      return h('div', { class: 'wd-aw-ref' + (omitted ? ' is-omitted' : ''), dataset: { awRef: '1' } },
        h('div', { class: 'wd-aw-ref-line' },
          citeNo ? h('span', { class: 'wd-aw-cite wd-aw-ref-cite', dataset: { awRefCite: '1' } }, 'R' + citeNo) : null,
          h('span', { class: 'wd-aw-ref-kind' }, ASSISTANT_V2_REF_LABELS[ref.sourceType] || ref.sourceType || '来源'),
          titleNode,
          pinnedOrigin ? h('span', { class: 'wd-aw-ref-pinmark', dataset: { awRefPinned: '1' }, title: '作者钉住：每一轮都优先送入（预算内）' }, '钉住') : null,
          h('span', { class: 'wd-aw-ref-meta' }, metaText),
          !omitted && !pinnedNow ? h('button', {
            class: 'wd-aw-ref-pin', type: 'button', dataset: { awRefPin: '1' }, title: '钉住：之后每一轮都优先送入这条参考（每会话最多 20 条）',
            onClick: e => { if (e && e.stopPropagation) e.stopPropagation(); assistantV2AddPins(session, [ref]) },
          }, '钉住') : null,
          canLocate ? h('button', {
            class: 'wd-aw-ref-locate', type: 'button', dataset: { awRefLocate: '1' }, title: '定位到对应的原文',
            onClick: e => { if (e && e.stopPropagation) e.stopPropagation(); assistantV2LocateReference(ref) },
          }, '定位原文') : null,
        ),
        h('div', { class: 'wd-aw-ref-ex' }, String(ref.excerpt || '').slice(0, 180) + (String(ref.excerpt || '').length > 180 ? '…' : '')),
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
      // 宽屏停靠（挤占式右栏）时不关闭助手：跳过去仍能继续看对话；只有覆盖层（窄屏 / 专注）才收起
      if (!assistantV2DockedRail()) {
        assistantV2State.open = false
        render()
      }
      try {
        if (ref.sourceType === 'note' || ref.sourceType === 'annotation') {
          if (typeof openNoteModal === 'function') await openNoteModal(ref.sourceId)
          return
        }
        if (ref.sourceType === 'ref') {
          if (S.ui.mode !== 'library' && typeof setSeg === 'function') setSeg('inbox')
          if (typeof openLibDetail === 'function') await openLibDetail('ref', ref.sourceId)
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
          if (S.ui.mode !== 'library' && typeof setSeg === 'function') setSeg('inbox')
          if (typeof openLibDetail === 'function') await openLibDetail('ref', hitRef.key)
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
          try { if (typeof expandAncestors === 'function') expandAncestors(ref.sourceId) } catch { /* ignore */ }
          if (S.ui.mode === 'body') {
            if (typeof bodyJumpTo === 'function') bodyJumpTo(ref.sourceId)
          } else {
            S.ui.selectedChapterId = ref.sourceId
            S.transient.peek = null
            S.transient.sel = null
            S.transient.preview = S.transient.preview && S.transient.preview.streaming ? S.transient.preview : null
            if (typeof currentSeg === 'function' && currentSeg() !== 'draft' && typeof setSeg === 'function') setSeg('draft')
            else if (typeof refreshChapterView === 'function') refreshChapterView()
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
            try { hasEditor = !!(typeof richChapterEditors !== 'undefined' && richChapterEditors && typeof richChapterEditors.get === 'function' && richChapterEditors.get(ref.sourceId)) } catch { /* ignore */ }
            try {
              for (const nd of needles) {
                if (typeof quickJumpRevealInEditor === 'function' && quickJumpRevealInEditor(ref.sourceId, nd)) { ok = true; break }
              }
            } catch { /* ignore */ }
            if (!ok && hasEditor) { try { toast('已跳到这一节，但没在正文里找到引用片段（正文可能已修改）', 'warn') } catch { /* ignore */ } }
          }, 180)
          return
        }
        if (typeof jumpToXrefTarget === 'function') jumpToXrefTarget(ref.sourceId, ref.title || '')
        else {
          S.ui.selectedChapterId = ref.sourceId
          if (S.ui.mode !== 'draft' && typeof setSeg === 'function') setSeg('draft')
        }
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
        h('button', {
          class: 'wd-aw-mini-btn', type: 'button', dataset: { awRecheck: '1' }, disabled: !!assistantV2State.busy,
          onClick: () => assistantV2RecheckReview(art),
        }, '重查'),
        h('span', { class: 'wd-aw-muted' }, stale
          ? '正文 / 规划在你检查后已变化，报告已过期；请重查，旧条目不再处理。'
          : '逐项接受 / 忽略只记录态度，不改正文；需要改字时先对具体条目生成改写提案。'),
      )
      const rows = issues.slice(0, 12).map((issue, i) => {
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
          i === 11 && issues.length > 12 ? h('div', { class: 'wd-aw-muted' }, `还有 ${issues.length - 12} 项，完整内容见成果 payload。`) : null,
        )
      })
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

    function assistantV2ChapterPlanDetail(art, payload) {
      const text = String(payload.text || '')
      return h('div', { class: 'wd-aw-art-empty' },
        h('div', { class: 'wd-aw-plan-text' }, text.slice(0, 4000) + (text.length > 4000 ? '\n…（后续见成果记录）' : '')),
        h('div', { class: 'wd-aw-art-actions' },
          h('button', {
            class: 'wd-aw-mini-btn', type: 'button', dataset: { awMakePlanProposal: '1' }, disabled: !!assistantV2State.busy,
            onClick: () => assistantV2MakePlanProposal(art),
          }, '生成规划写入提案'),
          h('span', { class: 'wd-aw-muted' }, '先生成可审阅的写入提案；确认前不改规划。'),
        ),
      )
    }

    function assistantV2ResponsePlanDetail(art, payload) {
      const tasks = Array.isArray(payload.tasks) ? payload.tasks : []
      const letter = String(payload.letter || '')
      const doneCount = tasks.filter(t => t && t.status === 'done').length
      return h('div', { class: 'wd-aw-response-plan', dataset: { awResponsePlan: '1' } },
        h('div', { class: 'wd-aw-muted' }, `审稿意见 ${String(payload.comments || '').length} 字 → ${tasks.length} 条任务 · 已完成 ${doneCount}/${tasks.length}。回应稿是待作者核对的草稿；它不会改正文，也不代表所列修改已完成。`),
        h('div', { class: 'wd-aw-response-tasks' }, ...tasks.map((task, i) => {
          const done = !!(task && task.status === 'done')
          return h('div', { class: 'wd-aw-art-issue' + (done ? ' is-done' : ''), dataset: { awResponseTask: String(i) } },
            h('div', { class: 'wd-aw-art-issue-head' },
              h('span', { class: 'wd-aw-art-tag' }, `任务 ${i + 1}`),
              h('span', { class: 'wd-aw-item-state ' + (done ? 'is-done' : 'is-pending') }, done ? '已完成' : '待处理'),
              h('button', {
                class: 'wd-aw-mini-btn', type: 'button', dataset: { awResponseTaskToggle: String(i) },
                disabled: !!assistantV2State.busy,
                onClick: () => assistantV2SetResponseTaskStatus(art, i, done ? 'pending' : 'done'),
              }, done ? '标为待办' : '标为完成'),
            ),
            h('div', null, String(task.text || '').slice(0, 3000)),
          )
        })),
        h('div', { class: 'wd-aw-art-actions' },
          h('button', {
            class: 'wd-aw-mini-btn', type: 'button', dataset: { awResponseLetter: '1' },
            disabled: !!assistantV2State.busy, onClick: () => assistantV2GenerateResponseLetter(art),
          }, letter ? '重新生成回应稿' : '生成回应稿'),
          h('span', { class: 'wd-aw-muted' }, letter ? '只替换本成果里的回应稿草稿，不改正文。' : '先生成一份可编辑的回应稿草稿。'),
        ),
        letter ? h('div', { class: 'wd-aw-response-letter wd-aw-plan-text' }, letter) : null,
      )
    }

    function assistantV2ResearchArtifactDetail(payload) {
      const points = Array.isArray(payload.points) ? payload.points : []
      const label = payload.kind === 'research_gap' ? '研究缺口' : '理论框架比较'
      return h('div', { class: 'wd-aw-research-artifact', dataset: { awResearchArtifact: payload.kind || '1' } },
        h('div', { class: 'wd-aw-muted' }, `问题：${String(payload.question || '').slice(0, 500)}`),
        points.length ? h('ol', { class: 'wd-aw-research-points' }, ...points.map(p => h('li', null, String(p).slice(0, 1200)))) : null,
        h('div', { class: 'wd-aw-plan-text' }, String(payload.answer || '').slice(0, 8000) + (String(payload.answer || '').length > 8000 ? '\n…（后续见成果记录）' : '')),
        h('div', { class: 'wd-aw-muted' }, `${label}由当前模型基于本轮检索回执生成，需作者核对；不是确定事实，不自动当证据或改正文。`),
      )
    }

    function assistantV2ArtifactDetail(art) {
      const payload = art.payload || {}
      if (payload.kind === 'evidence_table') return assistantV2EvidenceTableDetail(payload)
      if (art.type === 'response_plan') return assistantV2ResponsePlanDetail(art, payload)
      if (art.type === 'review_report' && typeof payload.kind === 'string' && payload.kind.endsWith('_audit')) return assistantV2ReviewReportDetail(art, payload)
      if (art.type === 'revision_proposal') return assistantV2RevisionProposalDetail(art, payload)
      if (payload.kind === 'chapter_plan') return assistantV2ChapterPlanDetail(art, payload)
      if (payload.kind === 'research_gap' || payload.kind === 'framework_compare') return assistantV2ResearchArtifactDetail(payload)
      if (payload.kind === 'web_search') return assistantV2WebSearchDetail(payload)
      const issues = Array.isArray(payload.issues) ? payload.issues : []
      if (!issues.length) {
        const summary = payload.summary || payload.text || ''
        return h('div', { class: 'wd-aw-art-empty' },
          summary && payload.text
            ? h('div', { class: 'wd-aw-plan-text' }, String(summary).slice(0, 4000) + (String(summary).length > 4000 ? '\n…（后续见成果记录）' : ''))
            : (summary || '这个成果目前是空壳。'),
        )
      }
      const rows = issues.slice(0, 6).map((issue, i) => h('div', { class: 'wd-aw-art-issue' },
        h('div', { class: 'wd-aw-art-issue-head' },
          h('span', { class: 'wd-aw-art-tag' }, issue.label || issue.categoryLabel || issue.kind || issue.category || '问题'),
          h('span', null, issue.chapterTitle || issue.title || ''),
        ),
        issue.quote ? h('div', { class: 'wd-aw-art-quote' }, String(issue.quote).slice(0, 240)) : null,
        issue.problem ? h('div', null, issue.problem) : null,
        issue.suggestion ? h('div', { class: 'wd-aw-art-sug' }, '建议：' + issue.suggestion) : null,
      ))
      return h('div', { class: 'wd-aw-art-issues' }, ...rows)
    }

    function assistantV2ArtifactCard(art) {
      const open = assistantV2State.expandedArtifactId === art.id
      const issues = art.payload && Array.isArray(art.payload.issues) ? art.payload.issues : []
      const evidenceRows = art.payload && Array.isArray(art.payload.rows) ? art.payload.rows : null
      const displayStatus = assistantV2ArtifactStatus(art)
      const itemCount = Array.isArray(art.items) ? art.items.length : 0
      const openLabel = open ? '收起' : '展开'
      return h('div', { class: 'wd-aw-artifact' + (open ? ' is-open' : ''), dataset: { awArtifact: art.id } },
        h('button', {
          class: 'wd-aw-art-head', type: 'button', 'aria-expanded': String(open), dataset: { awArtifactToggle: art.id },
          onClick: () => { assistantV2State.expandedArtifactId = open ? '' : art.id; assistantV2State.scrollTop = assistantV2State.scrollTop || 0; render() },
        },
          h('span', { class: 'wd-aw-art-ic' }, ic('spark', 13)),
          h('span', { class: 'wd-aw-art-title' }, art.title || ASSISTANT_V2_ARTIFACT_LABELS[art.type] || '成果'),
          h('span', { class: 'wd-aw-art-state is-' + displayStatus }, ASSISTANT_V2_ARTIFACT_STATUS_LABELS[displayStatus] || displayStatus || '待审阅'),
          h('span', { class: 'wd-aw-art-count' }, issues.length ? `${issues.length} 项` : evidenceRows ? `${evidenceRows.length} 条证据` : art.type === 'revision_proposal' && itemCount ? `${itemCount} 条提案` : ((art.type === 'research_gap' || art.type === 'framework_compare') && art.payload && Array.isArray(art.payload.points) ? `${art.payload.points.length} 条要点` : (art.type === 'web_search' && art.payload && Array.isArray(art.payload.results) ? `${art.payload.results.length} 条结果` : (ASSISTANT_V2_ARTIFACT_LABELS[art.type] || '成果')))),
          h('span', { class: 'wd-aw-art-open' }, openLabel),
        ),
        open ? h('div', { class: 'wd-aw-art-body' },
          h('div', { class: 'wd-aw-muted' }, art.payload && art.payload.kind === 'evidence_table'
            ? `来源：关键词检索 v1 的真实回执 · ${art.payload.indexVersion || '索引版本未记录'} · 不改正文 · R4 成果卡`
            : art.type === 'response_plan'
              ? '来源：审稿意见 → 任务 → 回应稿 · 模型草稿，需作者核对 · P3'
              : (art.type === 'research_gap' || art.type === 'framework_compare')
                ? '来源：题目任务 + 本轮检索回执 → 模型结构化分析，需作者核对 · P3'
                : art.type === 'web_search'
                  ? '来源：作者发起的外部网页检索（Bing RSS） · 只发送查询词 · 线索需作者核对'
                : art.type === 'revision_proposal'
                  ? `来源：可审阅的写回提案 · ${art.payload && art.payload.kind === 'plan_append' ? '追加章节规划' : '替换正文选段'} · 写前建快照 · R5`
                  : art.type === 'review_report'
                    ? `来源：审阅报告 · 逐项处理不会改正文 · ${art.base && art.base.label || '审阅基线'}`
                    : `来源：旧只读检查接口保存为成果 · 不改正文 · ${art.base && art.base.label || 'R3 成果卡'}`),
          assistantV2ArtifactDetail(art),
        ) : null,
      )
    }

    function assistantV2CopyMessage(msg) {
      const text = String(msg && msg.content || '')
      if (!text.trim()) return
      try {
        if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(() => toast('已复制回答'), () => toast('复制失败', 'warn'))
          return
        }
      } catch { /* ignore */ }
      toast('当前环境不支持复制', 'warn')
    }

    /** 「存为笔记」：把这一条回答（和它前面的问题）存成一条「AI 对话」笔记，收件箱里可再整理。 */
    async function assistantV2SaveMessageAsNote(msg, sessionArg) {
      if (!S.data.project || !msg || !String(msg.content || '').trim()) return
      const session = sessionArg || assistantV2ActiveSession()
      const msgs = session && Array.isArray(session.messages) ? session.messages : []
      const at = msgs.indexOf(msg)
      let q = ''
      for (let i = at - 1; i >= 0; i--) if (msgs[i] && msgs[i].role === 'user') { q = msgs[i].content || ''; break }
      let obj = sessionArg ? null : assistantV2CurrentObject()
      if (!obj) { for (let i = msgs.length - 1; i >= 0; i--) if (msgs[i] && msgs[i].role === 'user' && msgs[i].turn && msgs[i].turn.object) { obj = msgs[i].turn.object; break } }
      obj = obj || { kind: 'project' }
      const now = new Date()
      const pad = n => String(n).padStart(2, '0')
      const stamp = `${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`
      const title = `助手回答 · ${assistantV2ObjectLabel(obj)} · ${stamp}`.slice(0, 80)
      const content = (q ? `【问】\n${q}\n\n` : '') + `【答】\n${msg.content}`
      try {
        const r = await api(`/projects/${S.data.project.id}/notes`, { method: 'POST', body: {
          title, content, kind: 'ai-chat', tags: ['AI 对话'],
          source: { kind: 'ai-chat', scope: { mode: 'workspace', range: obj.kind }, contextRefs: [], model: (msg.model && msg.model.model) || (S.ui.model && S.ui.model.model) || '', savedAt: now.toISOString() },
        } })
        if (r && r.note) {
          if (!Array.isArray(S.data.notes)) S.data.notes = []
          if (!S.data.notes.some(n => n.id === r.note.id)) S.data.notes.push(r.note)
          toast('已存为笔记（收件箱）')
        }
      } catch (e) { toast('存为笔记失败：' + ((e && e.message) || String(e)), 'err') }
    }

    function assistantV2RenderMessage(msg, turnRefs, opts = {}) {
      const isUser = msg.role === 'user'
      const editable = !!(opts && opts.editable)
      const onEdit = opts && typeof opts.onEdit === 'function' ? opts.onEdit : null
      const onDelete = opts && typeof opts.onDelete === 'function' ? opts.onDelete : null
      const object = msg.turn && msg.turn.object
      const body = []
      // B1-4：不再渲染每条消息的「谁」行；用户气泡的本次对象进 title，助手的模型 / 时间进操作按钮 title
      if (msg.error) body.push(h('div', { class: 'wd-aw-msg-error' }, msg.error))
      // B2-2 / 批次 3 #1：延伸阅读续读出来的回答带「续读」小标签 + 可展开的已读说明；引用编号以它自己那轮的 refs 为准
      if (!isUser && msg.origin === 'read') body.push(h('div', { class: 'wd-aw-readtag', dataset: { awReadTag: '1' }, title: '这条回答是在按需读取项目内材料后续读的（只读、有单条与总字数上限）' }, '续读 · 基于按需读取的材料'))
      if (!isUser && msg.origin === 'read') { const rs = assistantV2ReadStatus(msg); if (rs) body.push(rs) }
      // 助手消息本身不带 refs：引用编号取同一轮（同一条 user 消息）的 refs
      if (msg.content) body.push(assistantV2MessageTextNode(msg, isUser, Array.isArray(msg.refs) ? msg.refs : turnRefs))
      if (!isUser && Array.isArray(msg.readRequests) && msg.readRequests.length) body.push(assistantV2ReadCard(msg))
      // B3：消息操作行——助手回答：复制 / 存笔记；对话详情（editable）里用户与助手消息都可 编辑 / 删除
      const metaBits = []
      if (msg.editedAt) metaBits.push('已编辑 ' + (typeof fmtTime === 'function' ? fmtTime(msg.editedAt) : ''))
      if (msg.model && msg.model.model) metaBits.push(String(msg.model.model))
      if (msg.at && typeof fmtTime === 'function') metaBits.push(fmtTime(msg.at))
      const meta = metaBits.filter(Boolean).join(' · ')
      const showActions = editable || (!isUser && msg.content && !msg.error)
      if (showActions && String(msg.content || '').trim()) {
        const actions = [h('button', { class: 'wd-aw-msg-act', type: 'button', dataset: { awCopy: '1' }, title: '复制这条消息' + (meta ? ' · ' + meta : ''), onClick: () => assistantV2CopyMessage(msg) }, '复制')]
        if (!isUser && !msg.error) actions.push(h('button', { class: 'wd-aw-msg-act', type: 'button', dataset: { awSaveNote: '1' }, title: '把这条回答存为一条「对话摘录」笔记（收件箱）' + (meta ? ' · ' + meta : ''), onClick: () => assistantV2SaveMessageAsNote(msg, opts && opts.session) }, '存笔记'))
        if (editable && onEdit) actions.push(h('button', { class: 'wd-aw-msg-act', type: 'button', dataset: { awMsgEdit: msg.id || '' }, title: '编辑这条消息正文' + (meta ? ' · ' + meta : ''), onClick: () => onEdit(msg) }, '编辑'))
        if (editable && onDelete) actions.push(h('button', { class: 'wd-aw-msg-act is-danger', type: 'button', dataset: { awMsgDelete: msg.id || '' }, title: '删除这条消息' + (meta ? ' · ' + meta : ''), onClick: () => onDelete(msg) }, '删除'))
        body.push(h('div', { class: 'wd-aw-msg-actions' }, ...actions))
      }
      const title = isUser && object ? '本次对象：' + assistantV2ObjectLabel(object) : (meta || undefined)
      return h('div', { class: 'wd-aw-msg ' + (isUser ? 'is-user' : 'is-assistant') + (msg.error ? ' is-error' : '') + (msg.editedAt ? ' is-edited' : ''), dataset: { awMsg: msg.id || '' }, title }, ...body)
    }

    /* ── B2-2 / 批次 3 #1：延伸阅读（默认自动读取项目内材料并续读；关掉开关或自动读取失败时退回「阅读申请」确认卡） ── */
    const ASSISTANT_V2_READ_KIND_LABELS = { chapter: '章节正文', plan: '章节规划', note: '笔记', annotation: '批注', ref: '文献', refFulltext: '文献全文', fileChunk: '资料' }

    function assistantV2ReadRequestLabel(req) {
      const kind = req && req.kind
      const id = String((req && req.id) || '')
      const kindLabel = ASSISTANT_V2_READ_KIND_LABELS[kind] || kind || '材料'
      let title = ''
      if (kind === 'chapter' || kind === 'plan') {
        const hit = (typeof flattenOutline === 'function' ? flattenOutline(S.data.outline || []) : []).find(x => x && x.node && x.node.id === id)
        title = hit && hit.node ? String(hit.node.title || '') : ''
      } else if (kind === 'note' || kind === 'annotation') {
        const n = (S.data.notes || []).find(x => x && x.id === id)
        title = n ? String(n.title || '') : ''
      } else if (kind === 'ref') {
        const r = (S.data.refs || []).find(x => x && x.key === id)
        title = r ? String(r.title || '') : ''
      }
      return `${kindLabel} · ${title || id}${req && req.locator ? ` · ${req.locator}` : ''}`
    }

    /** 续读回答下的轻状态：一行「已按需读取：… · 只读 · 共 N 字（上限 8000）」，可展开逐条看来源 / 位置 / 字数。 */
    function assistantV2ReadStatus(msg) {
      const refs = Array.isArray(msg && msg.refs) ? msg.refs.filter(r => r && r.origin === 'read') : []
      if (!refs.length) return null
      const kindOf = r => ASSISTANT_V2_READ_KIND_LABELS[r.sourceType] || r.sourceType || '材料'
      const titleOf = r => String(r.title || r.sourceId || '未命名').replace(/\s+/g, ' ').trim()
      const brief = refs.slice(0, 3).map(r => {
        const t = titleOf(r); const short = t.length > 22 ? t.slice(0, 22) + '…' : t
        return `${kindOf(r)}《${short}》${r.locator ? ' ' + String(r.locator).replace(/\s+/g, ' ').slice(0, 24) : ''}`
      }).join('、') + (refs.length > 3 ? ` 等 ${refs.length} 份` : '')
      const charsOf = r => Number(r.chars) || String(r.excerpt || '').length
      const total = refs.reduce((a, r) => a + charsOf(r), 0)
      const rows = refs.map((r, i) => h('div', { class: 'wd-aw-reads-row', dataset: { awReadsRow: String(i) } },
        h('span', { class: 'wd-aw-ref-kind' }, kindOf(r)),
        h('span', { class: 'wd-aw-reads-title' }, titleOf(r)),
        h('span', { class: 'wd-aw-reads-meta' }, `${r.locator ? String(r.locator).replace(/\s+/g, ' ').slice(0, 30) + ' · ' : ''}${charsOf(r)} 字${r.truncated ? ' · 仅送前段' : ''}`),
      ))
      return h('details', { class: 'wd-aw-readstatus', dataset: { awReadStatus: '1' } },
        h('summary', { class: 'wd-aw-readstatus-sum', title: '展开看这次按需读取了哪些材料（只读、有单条与总字数上限）' },
          `已按需读取：${brief} · 只读 · 共 ${total} 字（上限 8000）`),
        h('div', { class: 'wd-aw-readstatus-list' }, ...rows),
      )
    }

    function assistantV2ReadCard(msg) {
      const session = assistantV2ActiveSession()
      const state = msg.readState || 'pending'
      const requests = Array.isArray(msg.readRequests) ? msg.readRequests : []
      const rows = requests.map((req, i) => h('div', { class: 'wd-aw-need-row', dataset: { awNeedRow: String(i) } },
        h('span', { class: 'wd-aw-ref-kind' }, ASSISTANT_V2_READ_KIND_LABELS[req.kind] || req.kind || '材料'),
        h('span', { class: 'wd-aw-need-title' }, assistantV2ReadRequestLabel(req).replace(/^[^·]+·\s*/, '')),
      ))
      const actions = state === 'pending'
        ? h('div', { class: 'wd-aw-need-actions' },
            h('button', {
              class: 'wd-btn wd-btn-primary wd-btn-sm', type: 'button', dataset: { awNeedAccept: '1' }, disabled: !!assistantV2State.busy,
              title: '允许助手读取上面这些材料（只读、有字数上限），然后继续回答',
              onClick: () => assistantV2AcceptRead(msg, session),
            }, '允许并继续'),
            h('button', {
              class: 'wd-btn wd-btn-sm', type: 'button', dataset: { awNeedDismiss: '1' }, disabled: !!assistantV2State.busy,
              title: '跳过这次阅读申请：助手不会读取这些材料',
              onClick: () => assistantV2DismissRead(msg, session),
            }, '不用了'),
          )
        : null
      return h('div', { class: 'wd-aw-need is-' + state, dataset: { awNeed: msg.id || '', awNeedState: state } },
        h('div', { class: 'wd-aw-need-head' },
          h('span', { class: 'wd-aw-need-t' }, '阅读申请'),
          h('span', { class: 'wd-aw-need-state' }, state === 'pending' ? '等你确认：只读、有字数上限，读到的片段会作为新一轮参考' : state === 'done' ? '已读取并续读' : '已跳过：助手不会读取这些材料'),
        ),
        msg.readQuestion ? h('div', { class: 'wd-aw-need-q' }, '原因：' + String(msg.readQuestion)) : null,
        h('div', { class: 'wd-aw-need-list' }, ...rows),
        actions,
      )
    }

    function assistantV2ReadFollowQuestion(msg) {
      const q = String((msg && msg.readQuestion) || '').trim()
      return `已允许你读取申请的材料（见本次参考）。请基于这些新读到的材料，补全或修正上面的回答${q ? `（你申请读取的原因：${q.slice(0, 160)}）` : ''}；引用请用新的 [R#] 编号，没读到的内容不要编造。`
    }

    async function assistantV2DismissRead(msg, session) {
      const st = assistantV2State
      if (!msg || !msg.id || !session || st.busy || st.loading || !S.data.project) return false
      if (msg.readState && msg.readState !== 'pending') return false
      const pid = S.data.project.id
      try {
        const r = await api(`/projects/${pid}/assistant/sessions/${session.id}/messages/${msg.id}`, { method: 'PATCH', body: { readState: 'dismissed' } })
        if (!S.data.project || S.data.project.id !== pid || st.projectId !== pid) return false
        if (r && r.workspace) st.workspace = r.workspace
        render()
        toast('已跳过阅读申请：助手不会读取这些材料')
        return true
      } catch (e) {
        toast('跳过阅读申请失败：' + ((e && e.message) || String(e)), 'err')
        return false
      }
    }

    async function assistantV2AcceptRead(msg, session, opts) {
      const st = assistantV2State
      const auto = !!(opts && opts.auto)
      if (!msg || !session || st.busy || st.loading || !S.data.project) return false
      if (msg.readState && msg.readState !== 'pending') return false
      const requests = Array.isArray(msg.readRequests) ? msg.readRequests : []
      if (!requests.length) return false
      if (typeof requireModel === 'function' && !requireModel()) return false
      const pid = S.data.project.id
      const sameProject = () => S.data.project && S.data.project.id === pid && st.projectId === pid
      const markDone = async () => {
        if (!msg.id) return
        try {
          const patched = await api(`/projects/${pid}/assistant/sessions/${session.id}/messages/${msg.id}`, { method: 'PATCH', body: { readState: 'done' } })
          if (!sameProject()) return
          if (patched && patched.workspace) st.workspace = patched.workspace
        } catch { /* ignore：阅读接口本身只读无损 */ }
      }
      st.busy = 'read'
      st.error = ''
      st.notice = ''
      render()
      let marked = false
      try {
        // 1) 手动确认：先把该条消息标成已处理（防重复点击 / 重复扣预算）；失败也不阻塞只读的阅读
        //    自动读取：等 /assistant/read 成功后再标 done，读取失败时原「阅读申请」卡原样保留，可手动允许
        if (!auto) { await markDone(); marked = true; if (!sameProject()) return false }
        // 2) 读取申请的材料（服务端按 kind 限额、校验存在性；总 ≤8000 字，超出标 omitted）
        const rd = await api(`/projects/${pid}/assistant/read`, { method: 'POST', body: { requests } })
        if (!sameProject()) return false
        const refs = Array.isArray(rd && rd.references) ? rd.references : []
        const included = refs.filter(r => r && r.included === true)
        if (!included.length) throw new Error('申请读取的材料已不存在或不可读')
        if (auto) { await markDone(); marked = true; if (!sameProject()) return false }
        st.lastReadReceipt = rd && rd.receipt || null
        // 3) 只送新读到的片段续读（同一 turnId），引用编号以它自己那轮 refs 为准
        const sessionNow = (st.workspace.sessions || []).find(x => x.id === session.id) || session
        const payload = assistantV2ChatPayload(assistantV2CurrentObject(), sessionNow, assistantV2ReadFollowQuestion(msg), included)
        const usedModel = payload.provider && payload.model ? { provider: payload.provider, model: payload.model } : null
        let gotDone = false
        let finalText = ''
        let needRequests = []
        let needQuestion = ''
        const ctl = new AbortController()
        st.controller = ctl
        await postSse(`/projects/${pid}/assistant/chat`, payload, ctl.signal, evt => {
          if (!evt || !evt.type) return
          if (evt.type === 'delta') { st.streamingText += String(evt.text || ''); assistantV2PaintLive() }
          else if (evt.type === 'done') {
            gotDone = true
            finalText = evt.displayText != null ? String(evt.displayText) : String(evt.text || st.streamingText)
            needRequests = Array.isArray(evt.requests) ? evt.requests : []
            needQuestion = String(evt.requestQuestion || '')
          } else if (evt.type === 'error') st.error = String(evt.message || '模型调用失败')
          else if (evt.type === 'aborted') st.error = '生成已中止'
        })
        if (st.error) throw new Error(st.error)
        if (!gotDone) { gotDone = true; finalText = st.streamingText || '（没有收到回答）' }
        const turnId = msg.turnId || (msg.turn && msg.turn.id) || ''
        const reply = await api(`/projects/${pid}/assistant/sessions/${session.id}/messages`, {
          method: 'POST',
          body: {
            role: 'assistant', content: finalText, turnId, status: 'done', origin: 'read', refs,
            ...(usedModel ? { model: usedModel } : {}),
            ...(needRequests.length ? { readRequests: needRequests, readState: 'pending', ...(needQuestion ? { readQuestion: needQuestion } : {}) } : {}),
            baseRevision: st.workspace.revision,
          },
        })
        if (!sameProject()) return false
        st.workspace = reply.workspace
        st.streamingText = ''
        st.scrollTop = 1e9
        st.notice = ''
        if (auto) toast(needRequests.length ? '已自动读取材料并续读；助手又提出新的阅读申请，请在下方确认' : '已自动读取项目内材料并续读回答', 'ok')
        else toast(needRequests.length ? '已读申请材料并续读；助手又提出新的阅读申请' : '已读取申请的材料并续读回答')
        return true
      } catch (e) {
        if (auto && !marked) {
          // 自动读取失败：降级回原「阅读申请」确认卡（不标 done），让作者手动决定
          st.notice = '自动读取没有成功，已保留回答下方的「阅读申请」，可手动允许并继续。'
          toast('自动读取没有成功，已保留阅读申请，可手动允许并继续', 'warn')
          return false
        }
        st.error = '延伸阅读失败：' + ((e && e.message) || String(e))
        toast(st.error, 'err')
        return false
      } finally {
        if (sameProject()) {
          st.busy = ''
          st.controller = null
          render()
        }
      }
    }

    function assistantV2BusyText() {
      if (assistantV2State.busy === 'retrieve') return '正在检索项目材料并生成回执…'
      if (assistantV2State.busy === 'send') return '助手正在回答…'
      if (assistantV2State.busy === 'read') return '正在读取申请的材料并续读…'
      if (assistantV2State.busy === 'section') return '正在检查本节…'
      if (assistantV2State.busy === 'outline') return '正在检查大纲…'
      if (assistantV2State.busy === 'manuscript') return '正在分章扫描并审读…'
      if (assistantV2State.busy === 'plan') return '正在生成章节规划…'
      if (assistantV2State.busy === 'evidence') return '正在保存证据表…'
      if (assistantV2State.busy === 'review') return '正在记录审阅处理…'
      if (assistantV2State.busy === 'revise') return '正在生成改写提案…'
      if (assistantV2State.busy === 'proposal') return '正在准备写入提案…'
      if (assistantV2State.busy === 'writeback') return '正在写入并创建版本快照…'
      if (assistantV2State.busy === 'undo') return '正在撤销并恢复版本…'
      if (assistantV2State.busy === 'response') return '正在起草审稿回应稿…'
      if (assistantV2State.busy === 'session') return '正在同步会话…'
      return ''
    }

    const ASSISTANT_V2_STEP_TASKS = {
      inbox: ['gap', 'framework', 'reviewer-response', 'web-search'],
      organize: ['outline', 'plan', 'gap', 'framework'],
      draft: ['section', 'plan', 'reviewer-response'],
      body: ['manuscript', 'reviewer-response', 'web-search'],
    }
    const ASSISTANT_V2_STEP_SUGGESTIONS = {
      inbox: ['这组笔记的主要观点是什么？', '这一领域还有哪些研究缺口？'],
      organize: ['这一节规划还缺什么？', '相邻章节的规划有没有重复？'],
      draft: ['这一节最薄弱的地方在哪？', '这一段的论证还缺什么证据？'],
      body: ['全稿有哪些重复或矛盾？', '各章之间的衔接哪里最生硬？'],
    }

    /** 全部任务清单（按当前步骤排序，主任务 = 步骤顺序里可用的前两项）。 */
    function assistantV2TaskList(object) {
      const busy = !!assistantV2State.busy
      const cid = assistantV2ObjectChapterId(object)
      const all = []
      if (cid) all.push({ id: 'section', label: '检查本节', onClick: () => assistantV2RunReport('section'), disabled: busy })
      if (flattenOutline(S.data.outline || []).length) all.push({ id: 'outline', label: '检查大纲', onClick: () => assistantV2RunReport('outline'), disabled: busy })
      if (flattenOutline(S.data.outline || []).some(x => String(x.node.draft || '').trim())) all.push({ id: 'manuscript', label: 'AI 审读', onClick: () => assistantV2RunReport('manuscript'), disabled: busy })
      if (cid) all.push({ id: 'plan', label: 'AI 规划', onClick: () => assistantV2RunPlan(), disabled: busy })
      all.push({ id: 'reviewer-response', label: '审稿回应', onClick: () => assistantV2OpenReviewerResponseDialog(), disabled: busy })
      all.push({ id: 'gap', label: '研究缺口', onClick: () => assistantV2ResearchPrompt('gap'), disabled: busy })
      all.push({ id: 'framework', label: '理论框架比较', onClick: () => assistantV2ResearchPrompt('framework'), disabled: busy })
      all.push({ id: 'web-search', label: '外部网页检索', onClick: () => assistantV2OpenWebSearchDialog(), disabled: busy })
      const step = typeof currentSeg === 'function' ? currentSeg() : 'draft'
      const order = ASSISTANT_V2_STEP_TASKS[step] || []
      const stepOrdered = all.filter(t => order.includes(t.id)).sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))
      const primaryIds = new Set(stepOrdered.slice(0, 2).map(t => t.id))
      const ordered = [...stepOrdered, ...all.filter(t => !order.includes(t.id))]
      return ordered.map(t => ({ ...t, primary: primaryIds.has(t.id) }))
    }

    /** 任务收进输入框左下的「✦ 任务 ▾」按钮：点开是浮层菜单，主任务在前（不再常驻占一整行）。 */
    function assistantV2TaskMenuButton(session, object) {
      if (!session) return null
      const tasks = assistantV2TaskList(object)
      if (!tasks.length) return null
      const open = !!assistantV2State.taskMenuOpen
      const wrap = h('div', { class: 'wd-aw-taskmenu-wrap' },
        h('button', {
          class: 'wd-aw-tasktoggle' + (open ? ' is-open' : ''), type: 'button', dataset: { awTaskToggle: '1' },
          'aria-haspopup': 'menu', 'aria-expanded': open ? 'true' : 'false', title: '本步骤的助手任务（检查本节 / 大纲 / 审读 / 规划 / 审稿回应 / 研究缺口 / 外部检索）',
          onClick: () => { assistantV2State.taskMenuOpen = !assistantV2State.taskMenuOpen; render() },
        }, ic('spark', 12), h('span', null, '任务'), h('span', { class: 'wd-aw-caret', 'aria-hidden': 'true' }, '▾')),
      )
      if (open) {
        wrap.appendChild(h('div', { class: 'wd-aw-taskmenu', role: 'menu', 'aria-label': '本步骤的助手任务', dataset: { awTasks: '1' } },
          ...tasks.map(t => h('button', {
            class: 'wd-aw-task' + (t.primary ? ' is-primary' : ''), type: 'button', role: 'menuitem',
            dataset: { awTask: t.id }, disabled: t.disabled,
            onClick: () => { assistantV2State.taskMenuOpen = false; t.onClick() },
          }, t.label)),
        ))
      }
      return wrap
    }

    /** 空会话时的步骤化提问示例：点一下填入输入框，可再编辑。 */
    function assistantV2SuggestionButtons() {
      const step = typeof currentSeg === 'function' ? currentSeg() : 'draft'
      const list = ASSISTANT_V2_STEP_SUGGESTIONS[step] || []
      return list.map((text, i) => h('button', {
        class: 'wd-aw-suggest', type: 'button', dataset: { awSuggest: String(i) },
        onClick: () => {
          assistantV2State.draft = text
          render()
          setTimeout(() => { try { const inp = rootEl && rootEl.querySelector('[data-aw-input]'); if (inp) inp.focus() } catch { /* ignore */ } }, 20)
        },
      }, text))
    }

    /** 助手面板的滚动位置记忆（侧层和右栏接管两种形态共用）。 */
    function assistantV2WireListScroll() {
      setTimeout(() => {
        try {
          if (!rootEl) return
          const list = rootEl.querySelector('.wd-aw-list')
          if (list) {
            list.scrollTop = assistantV2State.scrollTop || 0
            list.addEventListener('scroll', () => { assistantV2State.scrollTop = list.scrollTop; assistantV2State.liveStick = assistantV2ListStuck(list) }, { passive: true })
          }
        } catch { /* ignore */ }
      }, 0)
    }

    /** 助手工作区的面板主体：头部 / 上下文 / 消息 / 参考 / 任务 / 输入。 */
    function assistantV2SheetNode() {
      const st = assistantV2State
      const ws = st.workspace
      const session = assistantV2ActiveSession()
      const object = assistantV2CurrentObject()
      let sessionSel = null
      if ((ws.sessions || []).length) {
        sessionSel = h('select', { class: 'wd-aw-select wd-aw-session-select', 'aria-label': '切换助手会话', dataset: { awSessionSelect: '1' }, onChange: e => assistantV2SetActiveSession(e.currentTarget.value) })
        for (const s of ws.sessions) sessionSel.appendChild(h('option', { value: s.id }, `${s.title || '新对话'} · ${(s.messages || []).length} 条`))
        sessionSel.value = ws.activeSessionId || ''
      }
      const head = h('div', { class: 'wd-aw-head' },
        h('div', { class: 'wd-aw-title' }, ic('spark', 15), h('span', null, '助手')),
        sessionSel,
        h('div', { class: 'wd-aw-head-actions' },
          h('button', { class: 'wd-iconbtn wd-aw-new', type: 'button', title: '新会话', 'aria-label': '新会话', dataset: { awNew: '1' }, disabled: !ws || !!st.busy || st.loading, onClick: () => assistantV2NewSession() }, ic('plus', 14)),
          h('button', { class: 'wd-iconbtn', type: 'button', title: '关闭助手（Esc）', 'aria-label': '关闭助手', dataset: { awClose: '1' }, onClick: () => closeAssistantV2() }, ic('close', 14)),
        ),
      )
      const body = [head]
      if (st.loading && !ws) body.push(h('div', { class: 'wd-aw-state' }, '正在读取助手工作区…'))
      else if (st.error && !ws) body.push(h('div', { class: 'wd-aw-state is-error' },
        h('div', null, '读取助手工作区失败：' + st.error),
        h('button', { class: 'wd-btn wd-btn-sm', type: 'button', onClick: () => { assistantV2FetchWorkspace(S.data.project.id).then(() => render()) } }, '重试'),
      ))
      else if (!ws) body.push(h('div', { class: 'wd-aw-state' }, '助手工作区尚未加载。'))
      else if (!session) {
        body.push(h('div', { class: 'wd-aw-state wd-aw-state-empty' },
          h('div', { class: 'wd-aw-empty-t' }, '从当前写作步骤开始'),
          h('div', { class: 'wd-aw-empty-s' }, '新建会话会把当前位置记作「本次对象」。切到素材、大纲、章节或全稿，会话不变。'),
          h('div', { class: 'wd-aw-state-actions' },
            h('button', { class: 'wd-btn wd-btn-primary', type: 'button', dataset: { awNewFirst: '1' }, disabled: !!st.busy, onClick: () => assistantV2NewSession() }, ic('plus', 12), '新建会话'),
            h('button', { class: 'wd-btn wd-btn-sm', type: 'button', onClick: () => { assistantV2State.open = false; render() } }, '先不用助手'),
          ),
        ))
      } else {
        const objectOptions = assistantV2ObjectOptions()
        const objectSel = h('select', { class: 'wd-aw-select wd-aw-object-select', 'aria-label': '本次对象', title: '本次对象：决定助手回答时参照的写作范围', dataset: { awObjectSelect: '1' }, onChange: e => {
          const picked = objectOptions.find(o => o.value === e.currentTarget.value)
          if (picked) { assistantV2State.object = picked.object; assistantV2State.notice = ''; render() }
        } })
        for (const o of objectOptions) objectSel.appendChild(h('option', { value: o.value }, o.label))
        objectSel.value = assistantV2ObjectValue(object)
        // 切了写作步骤之后对象可能还停在上一节 / 全文：给一个一键「用当前」，把本次对象设为当前步骤的默认。
        const defObj = typeof assistantV2DefaultObject === 'function' ? assistantV2DefaultObject() : null
        const followBtn = defObj && assistantV2ObjectValue(defObj) !== assistantV2ObjectValue(object)
          ? h('button', {
              class: 'wd-iconbtn wd-aw-object-follow', type: 'button', dataset: { awObjectFollow: '1' },
              title: `用当前：把本次对象设为当前步骤的默认（${assistantV2ObjectLabel(defObj)}）`, 'aria-label': '用当前（把本次对象设为当前步骤的默认）',
              onClick: () => { assistantV2State.object = defObj; assistantV2State.notice = ''; render() },
            }, ic('check', 13))
          : null
        body.push(h('div', { class: 'wd-aw-object-bar' },
          h('span', { class: 'wd-aw-kicker' }, '在写'),
          objectSel,
          followBtn,
          h('span', { class: 'grow' }),
          assistantV2MemoryChip(),
        ))
        if (st.busy && st.busy !== 'send' && st.busy !== 'session') {
          body.push(h('div', { class: 'wd-aw-busy', role: 'status' }, ic('refresh', 12), assistantV2BusyText()))
        }
        const list = h('div', { class: 'wd-aw-list', dataset: { awList: '1' } })
        // 本次参考：消息区顶部一条贴顶细行（有回执才出现），点开才是内联面板
        const refsRow = assistantV2RefsRow(session)
        if (refsRow) list.appendChild(refsRow)
        const msgs = Array.isArray(session.messages) ? session.messages : []
        if (!msgs.length) list.appendChild(h('div', { class: 'wd-aw-empty' },
          h('div', { class: 'wd-aw-empty-t' }, '从这个对象开始'),
          h('div', { class: 'wd-aw-suggests' }, ...assistantV2SuggestionButtons()),
          h('div', { class: 'wd-aw-empty-hint' }, '先检索项目里的笔记、文献与正文，只把采用的片段（最多 6 条）交给模型。'),
        ))
        let turnRefs = []
        for (const m of msgs) {
          if (m && m.role === 'user') turnRefs = Array.isArray(m.refs) ? m.refs : []
          const ownRefs = m && m.role === 'assistant' && Array.isArray(m.refs) && m.refs.length ? m.refs : turnRefs
          list.appendChild(assistantV2RenderMessage(m, ownRefs))
        }
        const arts = (ws.artifacts || []).filter(a => a.sessionId === session.id).sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))
        if (arts.length) {
          list.appendChild(h('div', { class: 'wd-aw-section-title' }, '成果', h('span', null, `${arts.length} 个`)))
          for (const a of arts) list.appendChild(assistantV2ArtifactCard(a))
        }
        if (st.busy === 'send' || st.busy === 'read') {
          list.appendChild(h('div', { class: 'wd-aw-msg is-assistant is-live', dataset: { awLiveMsg: '1' } },
            h('div', { class: 'wd-aw-text wd-aw-md wd-aw-live-text', title: '正在生成回答' }, st.streamingText || '正在整理回答…'),
          ))
        }
        body.push(list)
        if (assistantV2State.notice) body.push(h('div', { class: 'wd-aw-notice' }, assistantV2State.notice))
        if (assistantV2State.error) body.push(h('div', { class: 'wd-aw-error' }, assistantV2State.error))
        const input = h('textarea', {
          class: 'wd-aw-input', rows: '2', placeholder: '问助手…',
          title: 'Enter 发送 · Shift+Enter 换行（Ctrl/⌘+Enter 同发送）',
          value: assistantV2State.draft || '', dataset: { awInput: '1' }, 'aria-label': '给助手的消息',
          onInput: e => { assistantV2State.draft = e.currentTarget.value; assistantV2AutoGrowInput(e.currentTarget) },
          onKeyDown: e => {
            if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !e.defaultPrevented) { e.preventDefault(); assistantV2Send() }
          },
        })
        const send = h('button', {
          class: 'wd-btn wd-btn-primary wd-aw-send', type: 'button', dataset: { awSend: '1' },
          disabled: !!(st.busy || assistantV2State.loading), onClick: () => assistantV2Send(),
        }, st.busy ? (st.busy === 'retrieve' ? '查找中…' : st.busy === 'send' ? '生成中…' : '处理中…') : '发送')
        body.push(h('div', { class: 'wd-aw-composer' },
          input,
          h('div', { class: 'wd-aw-composer-foot' },
            assistantV2TaskMenuButton(session, object),
            h('span', { class: 'grow' }),
            send,
          ),
        ))
      }
      const overlayForm = !assistantV2DockedRail()
      const resizeHandle = overlayForm ? h('div', {
        class: 'wd-aw-resize', role: 'separator', 'aria-orientation': 'vertical', 'aria-label': '拖动调整助手面板宽度',
        title: '拖动调整助手面板宽度（340–920px）；双击恢复默认 420px', tabindex: '0', dataset: { awResize: '1' },
        onPointerdown: e => startAiOverlayResize(e),
        onDblclick: () => { if (typeof applyAiOverlayWidth === 'function') applyAiOverlayWidth(resizeHandle, ASSISTANT_PANE_LIMITS.def) },
        onKeydown: e => onAiOverlayHandleKey(e, resizeHandle),
      }) : null
      const sheetProps = { class: 'wd-aw-sheet', role: 'dialog', 'aria-label': '助手工作区', 'aria-modal': 'false' }
      // 覆盖层宽度走 aiWidth 偏好（与停靠形态共用）；< 640px 时不写 inline 宽度，交给 CSS 的 100vw
      if (overlayForm && (typeof aiOverlayEditable !== 'function' || aiOverlayEditable())) sheetProps.style = { width: aiOverlayWidthPx() + 'px' }
      return h('aside', sheetProps, resizeHandle, ...body)
    }

    function renderAssistantWorkspaceLayer() {
      if (!assistantV2Enabled() || !assistantV2State.open || !S.data.project) return null
      if (assistantV2State.projectId !== S.data.project.id) return null
      if (assistantV2DockedRail()) return null   // 宽屏时由工作区右栏就地渲染（见 renderAssistantV2DockPane）
      const wrap = h('div', { class: 'wd-aw-layer', dataset: { assistantV2: '1', awDocked: '0' } })
      wrap.appendChild(h('div', { class: 'wd-aw-backdrop', onClick: () => closeAssistantV2() }))
      wrap.appendChild(assistantV2SheetNode())
      assistantV2WireListScroll()
      return wrap
    }

    /** 宽屏：助手接管右栏（和原来的规划 / 文献 / 注释右栏同一个位置、同一个宽度），不再在右边再长出一栏。 */
    function renderAssistantV2DockPane() {
      if (!assistantV2DockedRail()) return null
      const wrap = h('div', { class: 'wd-aw-layer is-docked is-pane', dataset: { assistantV2: '1', awDocked: '1' }, style: { width: aiPaneWidthPx() + 'px' } }, assistantV2SheetNode())
      assistantV2WireListScroll()
      return wrap
    }

    function assistantV2RefMessage(session) {
      const msgs = session && Array.isArray(session.messages) ? session.messages : []
      // 「本次参考」只属于最近一条用户消息；更早一轮的 refs 不能冒充本轮回执。
      for (let i = msgs.length - 1; i >= 0; i--) {
        if (!msgs[i] || msgs[i].role !== 'user') continue
        return Array.isArray(msgs[i].refs) ? msgs[i] : null
      }
      return null
    }

    async function assistantV2SaveEvidenceTable() {
      const st = assistantV2State
      if (st.busy || !st.workspace || !S.data.project) return
      const session = assistantV2ActiveSession()
      const msg = assistantV2RefMessage(session)
      const refs = msg ? msg.refs : []
      const included = refs.filter(r => r && r.included === true)
      if (!included.length) { toast('本次回执没有已采用片段，不能保存证据表', 'warn'); return }
      const msgs = session.messages || []
      const at = msgs.indexOf(msg)
      const qMsg = msgs.slice(0, at + 1).reverse().find(m => m && m.role === 'user' && String(m.content || '').trim())
      const question = String(qMsg && qMsg.content || st.lastReceipt && st.lastReceipt.query || '未写问题的证据表').trim()
      const ok = await confirmDialog({
        title: '保存证据表？',
        message: `将把本次检索的 ${included.length} 条已采用片段保存为证据表。另有 ${refs.length - included.length} 条省略片段只记数量，不写成证据。\n\n「关系」先标为「待作者判断」；只新增成果卡，不会修改正文、大纲或材料。`,
        confirmText: '保存证据表',
      })
      if (!ok) return
      const pid = S.data.project.id
      const receipt = st.lastReceipt && st.lastReceipt.query === question ? st.lastReceipt : null
      const rows = included.map((r, i) => ({
        id: `ev_${i + 1}`, claim: question, material: r.excerpt || '',
        source: r.title || r.sourceId || '', locator: r.locator || '', relation: '待作者判断',
        sourceType: r.sourceType || '', sourceId: r.sourceId || '', chunkId: r.chunkId || '', excerptHash: r.excerptHash || '',
      }))
      st.busy = 'evidence'; st.error = ''; st.notice = ''
      render()
      try {
        const created = await api(`/projects/${pid}/assistant/artifacts`, {
          method: 'POST',
          body: {
            sessionId: session.id, type: 'evidence_table',
            title: `证据表 · ${question.replace(/\s+/g, ' ').slice(0, 24)}`,
            payload: {
              kind: 'evidence_table', query: question, mode: 'keyword-v1',
              indexVersion: receipt ? receipt.indexVersion : '',
              columns: [
                { key: 'claim', label: '观点 / 问题' }, { key: 'material', label: '材料摘录' },
                { key: 'source', label: '来源' }, { key: 'locator', label: '位置' }, { key: 'relation', label: '关系' },
              ],
              rows, candidateCount: refs.length, omittedCount: refs.length - included.length,
              budget: receipt ? receipt.budget : null,
            },
            baseRevision: st.workspace.revision,
          },
        })
        st.workspace = created.workspace
        st.expandedArtifactId = created.artifact && created.artifact.id || ''
        st.notice = `已保存证据表「${created.artifact && created.artifact.title || question.slice(0, 24)}」：${rows.length} 条采用；未写回正文或材料。`
      } catch (e) {
        st.error = (e && e.message) || String(e)
        toast('保存证据表失败：' + st.error, 'err')
      } finally {
        st.busy = ''
        render()
      }
    }

    /* ── B2：钉住参考（会话级 pins，跨轮保留；每轮优先占「采用」预算） ── */
    const ASSISTANT_V2_PINS_LIMIT = 20

    function assistantV2PinList(session) {
      return session && Array.isArray(session.pins) ? session.pins : []
    }

    function assistantV2PinKey(p) {
      return `${(p && p.sourceType) || ''}|${(p && p.sourceId) || ''}|${(p && p.locator) || ''}`
    }

    /** 钉住只存定位信息；全文类保留「PDF 第 N 页」定位，其余不存字符偏移（每轮按当前内容重取开头）。 */
    function assistantV2PinLocatorOf(ref) {
      const m = String((ref && ref.locator) || '').match(/PDF\s*第\s*\d+\s*页/)
      return m ? m[0].replace(/\s+/g, ' ') : ''
    }

    function assistantV2PinFromRef(ref) {
      if (!ref || !ref.sourceType || !ref.sourceId) return null
      if (ref.sourceType === 'refFulltext' || ref.sourceType === 'fileChunk') return null   // 批次 5：已下线的材料类别不再允许钉住
      return { sourceType: ref.sourceType, sourceId: String(ref.sourceId), title: String(ref.title || ''), locator: assistantV2PinLocatorOf(ref) }
    }

    async function assistantV2SavePins(session, pins) {
      const st = assistantV2State
      if (!session || st.busy || !S.data.project || !st.workspace) return false
      const pid = S.data.project.id
      try {
        const r = await api(`/projects/${pid}/assistant/sessions/${session.id}`, {
          method: 'PATCH',
          body: { pins, baseRevision: st.workspace.revision },
        })
        if (!S.data.project || S.data.project.id !== pid || st.projectId !== pid) return false
        if (r && r.workspace) st.workspace = r.workspace
        render()
        return true
      } catch (e) {
        toast('保存钉住参考失败：' + ((e && e.message) || String(e)), 'err')
        return false
      }
    }

    async function assistantV2AddPins(session, refs) {
      if (!session) { toast('先发一个问题或新建会话，再钉住参考', 'warn'); return false }
      const cur = assistantV2PinList(session).slice()
      const seen = new Set(cur.map(assistantV2PinKey))
      let added = 0
      let full = false
      for (const ref of (Array.isArray(refs) ? refs : [])) {
        const pin = assistantV2PinFromRef(ref)
        if (!pin) continue
        const key = assistantV2PinKey(pin)
        if (seen.has(key)) continue
        if (cur.length >= ASSISTANT_V2_PINS_LIMIT) { full = true; break }
        seen.add(key)
        cur.push(pin)
        added += 1
      }
      if (!added) {
        toast(full ? `每个会话最多钉住 ${ASSISTANT_V2_PINS_LIMIT} 条参考` : '所选参考已在钉住列表里', 'warn')
        return false
      }
      const ok = await assistantV2SavePins(session, cur)
      if (ok) toast(full ? `已钉住 ${added} 条（已达上限 ${ASSISTANT_V2_PINS_LIMIT} 条，其余未加入）` : `已钉住 ${added} 条参考：之后每轮优先送入`)
      return ok
    }

    async function assistantV2RemovePin(session, pin) {
      if (!session) return false
      const next = assistantV2PinList(session).filter(p => assistantV2PinKey(p) !== assistantV2PinKey(pin))
      const ok = await assistantV2SavePins(session, next)
      if (ok) toast('已移除钉住参考：下一轮不再优先送入')
      return ok
    }

    /** 参考面板顶部「钉住」区：每条 类型 · 标题 · 移除；＋ 添加参考 打开选择器。 */
    function assistantV2PinBox(session) {
      const pins = assistantV2PinList(session)
      const addBtn = h('button', {
        class: 'wd-aw-mini-btn', type: 'button', dataset: { awPinAdd: '1' }, title: '从章节 / 笔记 / 文献里挑要一直看的参考（每会话最多 20 条）',
        onClick: () => assistantV2OpenPinPicker(),
      }, '＋ 添加参考')
      const box = h('div', { class: 'wd-aw-pinbox', dataset: { awPins: '1' } },
        h('div', { class: 'wd-aw-pinbox-head' },
          h('span', { class: 'wd-aw-sec-h' }, `钉住（${pins.length}/${ASSISTANT_V2_PINS_LIMIT}）`),
          addBtn,
        ),
      )
      if (!pins.length) {
        box.appendChild(h('div', { class: 'wd-aw-ref-hint' }, '还没有钉住参考。钉住的是之后每一轮都会优先送入模型（预算内）的少量「必读」材料；也可以在下面已读列表里点「钉住」。'))
        return box
      }
      box.appendChild(h('div', { class: 'wd-aw-pinlist' }, ...pins.map(p => h('div', { class: 'wd-aw-pinrow', dataset: { awPin: `${p.sourceType}|${p.sourceId}|${p.locator || ''}` } },
        h('span', { class: 'wd-aw-ref-kind' }, ASSISTANT_V2_REF_LABELS[p.sourceType] || p.sourceType || '来源'),
        h('span', { class: 'wd-aw-pin-title' }, String(p.title || p.sourceId || '未命名') + (p.locator ? ` · ${p.locator}` : '')),
        h('button', {
          class: 'wd-aw-ref-locate', type: 'button', dataset: { awPinRemove: `${p.sourceType}|${p.sourceId}|${p.locator || ''}` }, title: '移除后下一轮回执不再含它',
          onClick: e => { if (e && e.stopPropagation) e.stopPropagation(); assistantV2RemovePin(session, p) },
        }, '移除'),
      ))))
      return box
    }

    /** 可钉住的候选（来自客户端已加载的项目数据：章节正文 / 章节规划 / 笔记 / 批注 / 文献）。 */
    function assistantV2PinCandidates() {
      const out = []
      const seen = new Set()
      const push = (type, id, title, hint) => {
        const key = `${type}|${id}`
        if (!id || seen.has(key)) return
        seen.add(key)
        out.push({ sourceType: type, sourceId: String(id), title: String(title || '未命名'), locator: '', hint: hint || '' })
      }
      const nodes = S.data.outline || []
      const flat = typeof flattenOutline === 'function' ? flattenOutline(nodes) : []
      const nums = typeof numberingOf === 'function' ? numberingOf(nodes) : new Map()
      for (const item of flat) {
        const node = item && item.node
        if (!node || !node.id) continue
        const num = nums && nums.get ? nums.get(node.id) : null
        const name = `${num ? num.number + ' ' : ''}${node.title || '未命名章节'}`
        if (String(node.draft || '').trim()) push('chapter', node.id, name, '章节正文')
        if (String(node.plan || '').trim() || (node.planDoc && node.planDoc.type === 'doc')) push('plan', node.id, '规划 · ' + name, '章节规划')
      }
      for (const n of (S.data.notes || [])) {
        if (!n || !n.id) continue
        const isAnn = n.kind === 'zotero-annotation'
        push(isAnn ? 'annotation' : 'note', n.id, n.title || '未命名笔记', isAnn ? '批注' : '笔记')
      }
      for (const r of (S.data.refs || [])) {
        if (!r || !r.key || r.status === 'missing') continue
        push('ref', r.key, r.title || '未命名文献', '文献')
      }
      return out
    }

    function assistantV2OpenPinPicker() {
      if (typeof showModal !== 'function' || !S.data.project) return
      const session = assistantV2ActiveSession()
      if (!session) { toast('先发一个问题或新建会话，再钉住参考', 'warn'); return }
      const existing = new Set(assistantV2PinList(session).map(assistantV2PinKey))
      const room = Math.max(0, ASSISTANT_V2_PINS_LIMIT - existing.size)
      const all = assistantV2PinCandidates()
      const qIn = h('input', { class: 'wd-input', type: 'search', placeholder: '搜索章节 / 笔记 / 文献标题…', dataset: { awPinSearch: '1' }, 'aria-label': '搜索要钉住的参考' })
      const listBox = h('div', { class: 'wd-aw-pinpicker-list', dataset: { awPinList: '1' } })
      const picked = new Map()
      const paint = () => {
        const q = String(qIn.value || '').trim().toLowerCase()
        const rows = all.filter(x => {
          if (existing.has(`${x.sourceType}|${x.sourceId}|`)) return false
          if (!q) return true
          return `${x.title} ${x.hint} ${x.sourceId}`.toLowerCase().includes(q)
        }).slice(0, 80)
        listBox.replaceChildren(...(rows.length ? rows.map(x => {
          const key = `${x.sourceType}|${x.sourceId}`
          const ck = h('input', { type: 'checkbox', checked: picked.has(key), dataset: { awPinPick: key } })
          ck.addEventListener('change', () => { if (ck.checked) picked.set(key, x); else picked.delete(key) })
          return h('label', { class: 'wd-aw-pinpick-row' }, ck,
            h('span', { class: 'wd-aw-ref-kind' }, x.hint),
            h('span', { class: 'wd-aw-pinpick-title' }, x.title))
        }) : [h('div', { class: 'wd-aw-muted' }, q ? '没有匹配的可钉住材料' : '项目里还没有可钉住的材料')]))
      }
      qIn.addEventListener('input', paint)
      paint()
      const saveBtn = h('button', { class: 'wd-btn wd-btn-primary', type: 'button', dataset: { awPinSave: '1' }, onClick: async () => {
        const refs = [...picked.values()]
        if (!refs.length) { toast('先勾选要钉住的参考', 'warn'); return }
        saveBtn.disabled = true
        const ok = await assistantV2AddPins(session, refs)
        saveBtn.disabled = false
        if (ok) closeModal()
      } }, '钉住所选')
      showModal({
        title: '添加钉住参考', width: 640,
        content: h('div', { class: 'wd-aw-memory-dialog' },
          h('div', { class: 'wd-data-sub' }, `钉住的参考会在之后每一轮优先送入模型（占「采用」名额）；当前已钉住 ${existing.size} 条，还可添加 ${room} 条（每会话最多 ${ASSISTANT_V2_PINS_LIMIT} 条）。`),
          qIn, listBox),
        footer: [h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, '取消'), saveBtn],
      })
    }

    /**
     * B1-4：本次参考收进消息区顶部一条贴顶细行（无回执时不显示）：
     *   「已读 2 段 · 1,200 字 · 省略 1 ▾」→ 点开展开内联面板（逐条编号与正文 [R#] 一致 / 存为证据表）。
     */
    function assistantV2RefsRow(session) {
      const latest = assistantV2RefMessage(session)
      if (!latest) return null
      const refs = Array.isArray(latest.refs) ? latest.refs : []
      const included = refs.filter(r => r && r.included === true)
      const omitted = refs.length - included.length
      const chars = included.reduce((n, r) => n + (Number(r.chars) || 0), 0)
      const expanded = !!assistantV2State.refsOpen
      const pinCount = included.filter(r => r && r.origin === 'pin').length
      const main = refs.length
        ? `已读 ${included.length} 段 · ${chars} 字${pinCount ? ` · 钉住 ${pinCount}` : ''}${omitted ? ` · 省略 ${omitted}` : ''}`
        : '本次未命中 · 0 条'
      const row = h('div', { class: 'wd-aw-refrow' + (expanded ? ' is-open' : ''), dataset: { awRefs: '1' } },
        h('button', {
          class: 'wd-aw-refrow-toggle', type: 'button', dataset: { awRefsToggle: '1' }, 'aria-expanded': expanded ? 'true' : 'false',
          title: '本次送入模型的参考片段：点开查看逐条来源（编号与回答里的 [R#] 一致）',
          onClick: () => { assistantV2State.refsOpen = !assistantV2State.refsOpen; render() },
        },
          h('span', { class: 'wd-aw-refrow-main' }, main),
          h('span', { class: 'wd-aw-refrow-caret', 'aria-hidden': 'true' }, expanded ? '▴' : '▾'),
        ),
      )
      if (!expanded) return row
      const panel = h('div', { class: 'wd-aw-refrow-panel', dataset: { awRefsPanel: '1' } })
      panel.appendChild(assistantV2PinBox(session))
      if (refs.length) {
        const citeNos = assistantV2RefCiteNumbers(refs)
        panel.appendChild(h('div', { class: 'wd-aw-ref-list' }, ...refs.map((r, i) => assistantV2RefNode(r, citeNos[i]))))
        panel.appendChild(h('div', { class: 'wd-aw-ref-actions' },
          h('span', { class: 'wd-aw-ref-hint' }, '标「未发送」的候选没有进入模型。'),
          included.length ? h('button', {
            class: 'wd-aw-evidence-btn', type: 'button', dataset: { awEvidence: '1' }, disabled: !!assistantV2State.busy,
            onClick: e => { try { e.preventDefault(); e.stopPropagation() } catch { /* ignore */ } assistantV2SaveEvidenceTable() },
          }, '存为证据表') : null,
        ))
      } else {
        panel.appendChild(h('div', { class: 'wd-aw-ref-hint' }, '本地检索没有命中任何材料；没有调用模型，也不会拿最近条目凑答案。'))
      }
      row.appendChild(panel)
      return row
    }

    /** 输入框随内容自动增高（最多约 6 行 / 160px）；非浏览器环境忽略。 */
    function assistantV2AutoGrowInput(el) {
      if (!el || !el.style) return
      try {
        el.style.height = 'auto'
        const hgt = Math.min(160, Math.max(40, Number(el.scrollHeight) || 40))
        el.style.height = hgt + 'px'
      } catch { /* ignore */ }
    }

    function renderAssistantWorkspaceLayer() {
      if (!assistantV2Enabled() || !assistantV2State.open || !S.data.project) return null
      if (assistantV2State.projectId !== S.data.project.id) return null
      if (assistantV2DockedRail()) return null   // 宽屏时由工作区右栏就地渲染（见 renderAssistantV2DockPane）
      const wrap = h('div', { class: 'wd-aw-layer', dataset: { assistantV2: '1', awDocked: '0' } })
      wrap.appendChild(h('div', { class: 'wd-aw-backdrop', onClick: () => closeAssistantV2() }))
      wrap.appendChild(assistantV2SheetNode())
      assistantV2WireListScroll()
      return wrap
    }

    /** 宽屏：助手接管右栏（和原来的规划 / 文献 / 注释右栏同一个位置、同一个宽度），不再在右边再长出一栏。 */
    function renderAssistantV2DockPane() {
      if (!assistantV2DockedRail()) return null
      const wrap = h('div', { class: 'wd-aw-layer is-docked is-pane', dataset: { assistantV2: '1', awDocked: '1' }, style: { width: aiPaneWidthPx() + 'px' } }, assistantV2SheetNode())
      assistantV2WireListScroll()
      return wrap
    }

    function assistantV2RefMessage(session) {
      const msgs = session && Array.isArray(session.messages) ? session.messages : []
      // 「本次参考」只属于最近一条用户消息；更早一轮的 refs 不能冒充本轮回执。
      for (let i = msgs.length - 1; i >= 0; i--) {
        if (!msgs[i] || msgs[i].role !== 'user') continue
        return Array.isArray(msgs[i].refs) ? msgs[i] : null
      }
      return null
    }

    async function assistantV2SaveEvidenceTable() {
      const st = assistantV2State
      if (st.busy || !st.workspace || !S.data.project) return
      const session = assistantV2ActiveSession()
      const msg = assistantV2RefMessage(session)
      const refs = msg ? msg.refs : []
      const included = refs.filter(r => r && r.included === true)
      if (!included.length) { toast('本次回执没有已采用片段，不能保存证据表', 'warn'); return }
      const msgs = session.messages || []
      const at = msgs.indexOf(msg)
      const qMsg = msgs.slice(0, at + 1).reverse().find(m => m && m.role === 'user' && String(m.content || '').trim())
      const question = String(qMsg && qMsg.content || st.lastReceipt && st.lastReceipt.query || '未写问题的证据表').trim()
      const ok = await confirmDialog({
        title: '保存证据表？',
        message: `将把本次检索的 ${included.length} 条已采用片段保存为证据表。另有 ${refs.length - included.length} 条省略片段只记数量，不写成证据。\n\n「关系」先标为「待作者判断」；只新增成果卡，不会修改正文、大纲或材料。`,
        confirmText: '保存证据表',
      })
      if (!ok) return
      const pid = S.data.project.id
      const receipt = st.lastReceipt && st.lastReceipt.query === question ? st.lastReceipt : null
      const rows = included.map((r, i) => ({
        id: `ev_${i + 1}`, claim: question, material: r.excerpt || '',
        source: r.title || r.sourceId || '', locator: r.locator || '', relation: '待作者判断',
        sourceType: r.sourceType || '', sourceId: r.sourceId || '', chunkId: r.chunkId || '', excerptHash: r.excerptHash || '',
      }))
      st.busy = 'evidence'; st.error = ''; st.notice = ''
      render()
      try {
        const created = await api(`/projects/${pid}/assistant/artifacts`, {
          method: 'POST',
          body: {
            sessionId: session.id, type: 'evidence_table',
            title: `证据表 · ${question.replace(/\s+/g, ' ').slice(0, 24)}`,
            payload: {
              kind: 'evidence_table', query: question, mode: 'keyword-v1',
              indexVersion: receipt ? receipt.indexVersion : '',
              columns: [
                { key: 'claim', label: '观点 / 问题' }, { key: 'material', label: '材料摘录' },
                { key: 'source', label: '来源' }, { key: 'locator', label: '位置' }, { key: 'relation', label: '关系' },
              ],
              rows, candidateCount: refs.length, omittedCount: refs.length - included.length,
              budget: receipt ? receipt.budget : null,
            },
            baseRevision: st.workspace.revision,
          },
        })
        st.workspace = created.workspace
        st.expandedArtifactId = created.artifact && created.artifact.id || ''
        st.notice = `已保存证据表「${created.artifact && created.artifact.title || question.slice(0, 24)}」：${rows.length} 条采用；未写回正文或材料。`
      } catch (e) {
        st.error = (e && e.message) || String(e)
        toast('保存证据表失败：' + st.error, 'err')
      } finally {
        st.busy = ''
        render()
      }
    }

    function assistantV2RefsTray(session, object) {
      const latest = assistantV2RefMessage(session)
      const refs = latest ? latest.refs : []
      const included = refs.filter(r => r && r.included === true)
      const omitted = refs.length - included.length
      const stateText = refs.length ? `采用 ${included.length} · 省略 ${omitted}` : latest ? '本次未命中 · 0 条' : '尚无逐条回执'
      const box = h('details', { class: 'wd-aw-refs', 'aria-label': '本次参考', dataset: { awRefs: '1' } },
        h('summary', { class: 'wd-aw-refs-sum' },
          h('span', { class: 'wd-aw-refs-title' }, '本次参考'),
          h('span', { class: 'wd-aw-muted' }, stateText),
        ),
      )
      if (refs.length) {
        const citeNos = assistantV2RefCiteNumbers(refs)
        box.appendChild(h('div', { class: 'wd-aw-ref-list' }, ...refs.map((r, i) => assistantV2RefNode(r, citeNos[i]))))
        box.appendChild(h('div', { class: 'wd-aw-ref-actions' },
          h('span', { class: 'wd-aw-ref-hint' }, '标「未发送」的候选没有进入模型。'),
          included.length ? h('button', {
            class: 'wd-aw-evidence-btn', type: 'button', dataset: { awEvidence: '1' }, disabled: !!assistantV2State.busy,
            onClick: e => { try { e.preventDefault(); e.stopPropagation() } catch { /* ignore */ } assistantV2SaveEvidenceTable() },
          }, '存为证据表') : null,
        ))
      } else {
        box.appendChild(h('div', { class: 'wd-aw-ref-hint' }, latest
          ? '本地检索没有命中任何材料；没有调用模型，也不会拿最近条目凑答案。'
          : '每次提问先在本项目里做关键词检索；这里会列出采用的片段与被省略的候选。'))
      }
      return box
    }
