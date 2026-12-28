     /* ───────────────────────── 第三批 #3 / #16：统一 AI 助手（抽屉 + 右栏停靠页签） ─────────────────────────
     * #16 收尾：抽屉（全局 ✦ AI / ⌥⌘A）与 ③ 右栏「AI」页签现在是同一个组件 renderAiConversation 的两种形态：
     *   - drawer：覆盖层抽屉，作用域由当前流程段派生（素材 → library / 大纲 → outline / 章节 → chapter / 全文 → body），
     *             顶部显示当前项目 / 作用域 / 相邻小节等上下文 chips；
     *   - dock：③ 右栏停靠形态，固定问这一节 / 问我的笔记两种模式，与抽屉共用同一份线程池（同 scope 同一条会话）。
     * 章节模式下可点「本次参考」chips 增删 正文 / 规划 / 选中文字 / 笔记 / 文献 / 相邻小节；
     * 发送前用上下文 chips 明示范围；快捷任务只预填问题、不自动发送；回答可另存为 ai-chat 笔记。
     * 对话历史按项目存 ai-threads.json（每个 scope 一条线程）；同时仍保留内存线程池，
     * 右栏与抽屉共享。关闭「AI 对话历史随项目保存」后只在当前会话内存保留。 */

    /** 统一线程池：抽屉与右栏停靠页签共用同一份会话（同 scope key 即同一条线程）。 */
    const aiChatThreads = S.cache.aiThreads
    const aiDrawerThreads = S.cache.aiThreads

    function aiChatModeNow() { return S.ui.aiChatMode === 'notes' ? 'notes' : 'chapter' }

    function aiProjectId() { return S.data.project ? S.data.project.id : '' }

    function aiThreadKey(mode, scopeId) {
      const pid = aiProjectId()
      if (mode === 'notes') return `${pid}::notes`
      if (mode === 'body') return `${pid}::body`
      return `${pid}::${mode}::${scopeId || ''}`
    }

    /** 对话历史保存给服务端前只带可还原的消息字段（不保存 AbortController / loading 等运行时状态）。 */
    function aiThreadPersistSnapshot(thread) {
      const messages = Array.isArray(thread && thread.messages) ? thread.messages : []
      return {
        messages: messages
          .filter(m => m && !m.streaming && (String(m.content || '').trim() || String(m.error || '').trim()))
          .map(m => {
            const out = { role: m.role, content: String(m.content || '') }
            if (m.mode) out.mode = m.mode
            if (m.at) out.at = m.at
            if (m.error) out.error = String(m.error)
            if (Array.isArray(m.sources) && m.sources.length) out.sources = m.sources
            if (Array.isArray(m.suggestions) && m.suggestions.length) out.suggestions = m.suggestions
            return out
          }),
        include: { ...((thread && thread.include) || {}) },
      }
    }


    /** 串行保存当前线程（空消息数组即删除）；失败只提示一次，不打断已完成的回答。 */
    function aiPersistThread(pid, key, thread) {
      if (!pid || !key) return Promise.resolve()
      if (appPref('aiRetainChats', true) === false) return Promise.resolve()
      const snapshot = aiThreadPersistSnapshot(thread)
      const prior = S.cache.aiThreadSaveChains.get(key) || Promise.resolve()
      const next = prior.catch(() => {}).then(() => {
        // 上次成功保存到第几条：只把其后的本地新增交给服务端，避免多窗口整线程互相覆盖。
        const saved = Number.isInteger(thread.persistedCount) && thread.persistedCount >= 0 ? thread.persistedCount : 0
        snapshot.baseCount = Math.min(saved, snapshot.messages.length)
        return saveAssistantThreadRequest(pid, key, snapshot).then(() => {
          thread.persistedCount = snapshot.messages.length
          S.transient.aiHistorySaveWarned = false
        })
      }).catch(err => {
        if (!S.transient.aiHistorySaveWarned) {
          S.transient.aiHistorySaveWarned = true
          try { toast('AI 对话历史保存失败：' + ((err && err.message) || '未知错误'), 'warn') } catch { /* ignore */ }
        }
      })
      S.cache.aiThreadSaveChains.set(key, next)
      next.finally(() => { if (S.cache.aiThreadSaveChains.get(key) === next) S.cache.aiThreadSaveChains.delete(key) })
      return next
    }

    /** 打开项目时恢复线程：服务端存相对作用域键，客户端拼回 `${pid}::scope`。关闭历史保存时不读取。 */
    function aiHydrateThreads(pid, doc) {
      if (!pid) return
      for (const key of [...S.cache.aiThreads.keys()]) if (key.startsWith(pid + '::')) S.cache.aiThreads.delete(key)
      if (appPref('aiRetainChats', true) === false) return
      const list = doc && Array.isArray(doc.threads) ? doc.threads : []
      for (const item of list) {
        if (!item || typeof item.key !== 'string' || !Array.isArray(item.messages)) continue
        const messages = item.messages
          .filter(m => m && (m.role === 'user' || m.role === 'assistant') && (String(m.content || '').trim() || String(m.error || '').trim()))
          .map(m => ({ ...m, streaming: false }))
        if (!messages.length) continue
        S.cache.aiThreads.set(pid + '::' + item.key, {
          messages,
          sources: [],
          error: '',
          streaming: false,
          controller: null,
          draftText: '',
          persistedCount: messages.length,
          include: { ...aiDrawerDefaultInclude(), ...((item.include && typeof item.include === 'object') ? item.include : {}) },
        })
      }
    }

    /** 相邻小节（上一节 / 下一节，按全书展开顺序取紧邻单元），供衔接检查与上下文 chips。 */
    function aiAdjacentSections(chapterId) {
      const flat = flattenOutline(S.data.outline || [])
      const i = flat.findIndex(x => x.node && x.node.id === chapterId)
      if (i < 0) return { prev: null, next: null, count: 0 }
      const pick = x => x && x.node ? { id: x.node.id, title: String(x.node.title || '未命名章节'), chars: String(x.node.draft || '').trim().length } : null
      const prev = i > 0 ? pick(flat[i - 1]) : null
      const next = i < flat.length - 1 ? pick(flat[i + 1]) : null
      return { prev, next, count: (prev ? 1 : 0) + (next ? 1 : 0) }
    }

    /** #16 抽屉 / 停靠页签默认上下文开关：来自应用级隐私 / 默认上下文设置（设置 → AI 辅助）。 */
    function aiDrawerDefaultInclude() {
      const sendNotes = appPref('aiSendNotes', true) !== false
      const sendFull = appPref('aiSendFullText', true) !== false
      return { draft: true, plan: true, selection: true, notes: sendNotes, refs: true, adjacent: true, body: sendFull }
    }

    function aiThreadFor(scope) {
      const k = scope && scope.key ? scope.key : ''
      let t = S.cache.aiThreads.get(k)
      if (!t) {
        t = { messages: [], sources: [], error: '', streaming: false, controller: null, draftText: '', persistedCount: 0, include: aiDrawerDefaultInclude() }
        S.cache.aiThreads.set(k, t)
      } else {
        if (!t.include || typeof t.include !== 'object') t.include = aiDrawerDefaultInclude()
        // 兼容此前已存在的线程：补齐新增的默认上下文键（相邻小节默认开启）
        const defs = aiDrawerDefaultInclude()
        for (const key of Object.keys(defs)) if (t.include[key] === undefined) t.include[key] = defs[key]
      }
      return t
    }

    /** 章节作用域：抽屉（③）与右栏停靠页签共用；chips / 计数 / 相邻小节一次算清。 */
    function aiChapterScope(chapterId, surface = 'dock') {
      let cid = chapterId || S.ui.selectedChapterId || ''
      if (!cid && S.data.outline && S.data.outline.length) cid = S.data.outline[0].id
      let hit = cid ? findChapter(S.data.outline || [], cid) : null
      if (!hit && S.data.outline && S.data.outline.length) {
        cid = S.data.outline[0].id
        hit = findChapter(S.data.outline || [], cid)
      }
      const node = hit ? hit.node : null
      const title = node ? String(node.title || '未命名章节') : ''
      const draftChars = node ? String(node.draft || '').trim().length : 0
      const hasPlan = !!(node && (String(node.plan || '').trim() || (node.planDoc && typeof node.planDoc === 'object') || String(node.gist || '').trim()))
      const sel = S.transient.sel && S.transient.sel.chapterId === cid && S.transient.sel.text ? S.transient.sel.text : ''
      const knownNotes = new Set((S.data.notes || []).map(n => n.id))
      let noteCount = 0
      try {
        const ids = scopeNoteIds(S.data.outline || [], cid, 'down')
        noteCount = ids.filter(id => knownNotes.has(id)).length
      } catch { noteCount = ((node && node.noteIds) || []).length }
      const refs = (S.data.refs || []).filter(r => r && r.status !== 'missing')
      const assignedKeys = expandCitationKeys(node && node.refKeys)
      const restricted = assignedKeys.length > 0
      const refCount = restricted ? refs.filter(r => assignedKeys.includes(r.key)).length : refs.length
      const adjacent = aiAdjacentSections(cid)
      const adjChip = adjacent.count
        ? `上一节 ${adjacent.prev ? adjacent.prev.title : '—'} · 下一节 ${adjacent.next ? adjacent.next.title : '—'}`
        : '无（单独一节）'
      const projectTitle = S.data.project ? (S.data.project.title || S.data.project.name || '未命名项目') : ''
      const chips = [
        { label: '当前项目', value: projectTitle },
        { label: '当前章节', value: title ? `${draftChars} 字` : '未选择' },
        { label: '正文 / 规划 / 笔记 / 文献', value: '按勾选发送' },
        { label: '相邻小节', value: adjChip },
      ]
      return {
        key: aiThreadKey('chapter', cid), surface,
        mode: 'chapter', chapterId: cid, chapterNode: node, note: null,
        label: title ? `章节 · ${title}` : '章节', shortLabel: '章节', chips, adjacent,
        ctx: { draftChars, hasPlan, selChars: sel.length, noteCount, refCount, adjacent: adjacent.count, prevTitle: adjacent.prev ? adjacent.prev.title : '', nextTitle: adjacent.next ? adjacent.next.title : '' },
      }
    }

    /** AI 只读「我的笔记」：文献批注不再计入助手可读范围。 */
    function aiNoteScopeCountText() {
      return `${authorNotes().length} 条笔记`
    }

    /** 右栏停靠页签的「问我的笔记」作用域（只在我的笔记中检索，不带章节上下文、不读文献批注）。 */
    function aiNotesScope() {
      const projectTitle = S.data.project ? (S.data.project.title || S.data.project.name || '未命名项目') : ''
      return {
        key: aiThreadKey('notes'), surface: 'dock',
        mode: 'notes', chapterId: '', chapterNode: null, note: null,
        label: '笔记 · 全部笔记', shortLabel: '笔记',
        chips: [{ label: '当前项目', value: projectTitle }, { label: '我的笔记', value: `${aiNoteScopeCountText()}，按问题检索` }],
        ctx: { notesCount: (S.data.notes || []).length },
      }
    }

    function aiDrawerMode() {
      const seg = currentSeg()
      if (seg === 'inbox') return 'library'
      if (seg === 'organize') return 'outline'
      if (seg === 'draft') return 'chapter'
      return 'body'
    }

    function aiDrawerSelectedNote() {
      const d = S.ui.libDetail
      if (!d || d.kind !== 'note' || !d.id) return null
      return (S.data.notes || []).find(n => n.id === d.id) || null
    }

    /** 当前抽屉的作用域与可发送上下文（章节直接复用 aiChapterScope）。 */
    function aiDrawerScopeInfo() {
      const mode = aiDrawerMode()
      if (mode === 'chapter') return aiChapterScope(S.ui.selectedChapterId || '', 'drawer')
      if (mode === 'library') {
        const note = aiDrawerSelectedNote()
        const noteSummary = aiNoteScopeCountText()
        const projectTitle = S.data.project ? (S.data.project.title || S.data.project.name || '未命名项目') : ''
        return {
          key: aiThreadKey('library', note ? note.id : 'all'), surface: 'drawer',
          mode: 'library', chapterId: '', chapterNode: null, note,
          label: note ? `素材 · ${note.title || '未命名笔记'}` : '素材 · 全部笔记', shortLabel: '素材',
          chips: [
            { label: '当前项目', value: projectTitle },
            { label: note ? '选中笔记' : '笔记与批注', value: note ? '随问题发送笔记全文' : `${noteSummary}，按问题检索` },
          ],
        }
      }
      let chapterId = S.ui.selectedChapterId || ''
      if (!chapterId && S.data.outline && S.data.outline.length) chapterId = S.data.outline[0].id
      let chapterNode = null
      if (chapterId) {
        const hit = findChapter(S.data.outline || [], chapterId)
        chapterNode = hit ? hit.node : null
      }
      const title = chapterNode ? String(chapterNode.title || '未命名章节') : ''
      const projectTitle = S.data.project ? (S.data.project.title || S.data.project.name || '未命名项目') : ''
      if (mode === 'outline') {
        return {
          key: aiThreadKey('outline', chapterId || ''), surface: 'drawer',
          mode: 'outline', chapterId, chapterNode, note: null,
          label: title ? `大纲 · ${title}` : '大纲', shortLabel: '大纲',
          chips: [
            { label: '当前项目', value: projectTitle },
            { label: '全书大纲', value: `${flattenOutline(S.data.outline || []).length} 个节点` },
            { label: '当前章节', value: chapterNode ? '规划与要求' : '未选择' },
          ],
        }
      }
      return {
        key: aiThreadKey('body'), surface: 'drawer',
        mode: 'body', chapterId: '', chapterNode: null, note: null,
        label: '全稿', shortLabel: '全稿',
        chips: [
          { label: '当前项目', value: projectTitle },
          { label: '全稿正文', value: `${(S.data.outline || []).reduce((sum, n) => sum + countWords(n.draft || ''), 0)} 字` },
          { label: '结构与衔接', value: '只读建议，不自动改写' },
        ],
      }
    }

    /** 快捷任务：只预填输入框、不自动发送；带 action 的是虚线结构化流程入口（打开既有确认流程）。 */
    function aiDrawerQuickTasks(info) {
      const closeThen = fn => () => { try { closeAiDrawer() } catch { /* ignore */ } try { if (typeof fn === 'function') fn() } catch (e) { toast((e && e.message) || '操作失败', 'err') } }
      if (info.mode === 'library') {
        return info.note
          ? [
              { label: '总结这条笔记', prompt: '请总结这条笔记的核心观点，并列出可用于论文写作的要点。' },
              { label: '可归到哪一节', prompt: '请根据项目大纲，判断这条笔记最适合挂到哪一节，并说明理由。' },
              { label: '建议挂到（结构化确认）…', action: closeThen(() => { runNoteLinkSuggest(info.note.id) }) },
            ]
          : [
              { label: '梳理主要观点', prompt: '请梳理我笔记里反复出现的核心观点，并标出对应笔记编号。' },
              { label: '找出未归类线索', prompt: '我的笔记里有哪些材料还没被大纲用上？请给我具体的挂接建议。' },
              { label: '批量建议归类（结构化确认）…', action: closeThen(() => { runNoteClassifySuggest() }) },
            ]
      }
      if (info.mode === 'outline') {
        return [
          { label: '检查规划缺口', prompt: '请检查当前章节规划还有哪些论证缺口或需要补充的子节。' },
          { label: '生成本章规划', prompt: '请基于大纲与已挂接的笔记，为当前章节给出分点规划建议。' },
          { label: '检查大纲与材料', prompt: '请检查当前大纲与材料：哪些章节缺材料、哪些笔记可能挂错、相邻章节是否重复？' },
        ]
      }
      if (info.mode === 'notes') {
        return [
          { label: '总结本章笔记', prompt: '总结我关于这一章的笔记与批注' },
          { label: '反复出现的观点', prompt: '我的笔记里有哪些反复出现的观点？' },
          { label: '页码与引文批注', prompt: '有哪些批注提到了具体页码或引文？' },
        ]
      }
      if (info.mode === 'chapter') {
        return [
          { label: '这一节最薄弱处', prompt: '这一节论证最薄弱的地方在哪？请给出具体改法。' },
          { label: '衔接上一节', prompt: '请检查这一节与上一节、下一节的衔接是否顺畅，并给出修改建议。' },
          { label: '检查本节（只读报告）…', action: closeThen(() => { if (info.chapterId) runSectionAudit(info.chapterId) }) },
        ]
      }
      return [
        { label: 'AI 审读建议', prompt: '请通读全稿，从结构、论证衔接、重复表述、术语一致性四方面给出修改清单。' },
        { label: '章节比例是否失衡', prompt: '请检查各章节篇幅与大纲目标是否失衡，指出需要扩写或收缩的部分。' },
        { label: '打开 AI 审读（结构化清单）…', action: closeThen(() => { runManuscriptAudit() }) },
      ]
    }

    function aiDrawerPayload(info, messages, thread) {
      const base = { messages, provider: S.ui.model.provider, model: S.ui.model.model }
      const inc = (thread && thread.include && typeof thread.include === 'object') ? thread.include : aiDrawerDefaultInclude()
      if (info.mode === 'notes') return { ...base, mode: 'notes' }
      if (info.mode === 'library') return { ...base, mode: 'library', selectedNoteIds: info.note ? [info.note.id] : [] }
      if (info.mode === 'outline') return { ...base, mode: 'outline', chapterId: info.chapterId || '' }
      if (info.mode === 'body') return { ...base, mode: 'body', include: { fullText: inc.body !== false } }
      let selectedText = ''
      const sel = S.transient.sel
      if (inc.selection !== false && sel && sel.chapterId === info.chapterId && sel.text) selectedText = sel.text
      return {
        ...base, mode: 'chapter', chapterId: info.chapterId, selectedText,
        include: {
          draft: inc.draft !== false, plan: inc.plan !== false, selection: inc.selection !== false,
          notes: inc.notes !== false, refs: inc.refs !== false, adjacent: inc.adjacent !== false,
        },
      }
    }

    function openAiDrawer(opts) {
      if (!S.data.project) { toast('请先打开一个写作项目', 'warn'); return }
      S.transient.aiDrawer.open = true
      if (opts && typeof opts.prompt === 'string') {
        const info = aiDrawerScopeInfo()
        aiThreadFor(info).draftText = opts.prompt
      }
      repaintAiDrawer()
      setTimeout(() => { try { const inp = rootEl && rootEl.querySelector('.wd-ai-drawer .wd-ai-input'); if (inp) inp.focus({ preventScroll: true }) } catch { /* ignore */ } }, 30)
    }

    function closeAiDrawer() {
      if (!S.transient.aiDrawer.open) return
      S.transient.aiDrawer.open = false
      repaintAiDrawer()
    }

    function toggleAiDrawer() { if (S.transient.aiDrawer.open) closeAiDrawer(); else openAiDrawer() }

    function aiInputSelector(surface) {
      return surface === 'drawer' ? '.wd-ai-drawer .wd-ai-input' : '.wd-materials .wd-ai-chat .wd-ai-input'
    }

    function aiFocusInput(surface, delay) {
      const run = () => { try { const inp = rootEl && rootEl.querySelector(aiInputSelector(surface)); if (inp) inp.focus({ preventScroll: true }) } catch { /* ignore */ } }
      if (delay) setTimeout(run, delay)
      else run()
    }

    function aiRepaintSurface(surface) {
      if (surface === 'drawer') { repaintAiDrawer(); return }
      try { refreshRegion('materials') } catch { /* ignore */ }
    }

    function aiStreamPaint(live, surface) {
      if (!rootEl) return
      const scopeSel = surface === 'drawer' ? '.wd-ai-drawer' : '.wd-materials .wd-ai-chat'
      const msgEl = rootEl.querySelector(`${scopeSel} .wd-ai-msg.is-streaming`)
      if (!msgEl) return
      const textEl = msgEl.querySelector('.wd-ai-text')
      if (textEl) textEl.textContent = String(live.content || '')
      // 只在「还贴着底」时跟随：用户上滚看历史时不能再被每个 delta 拽回底部
      const list = rootEl.querySelector(`${scopeSel} .wd-ai-list`)
      if (list && assistantV2ListStuck(list)) list.scrollTop = list.scrollHeight
    }

    function aiStopThread(thread) {
      if (thread && thread.controller) { try { thread.controller.abort() } catch { /* ignore */ } }
    }

    /** 统一发送：抽屉与右栏停靠页签共用（payload 由 aiDrawerPayload 按 scope 生成）。 */
    async function aiAssistantSend(info) {
      if (!S.data.project) return
      const surface = info.surface === 'drawer' ? 'drawer' : 'dock'
      const thread = aiThreadFor(info)
      if (thread.streaming) { aiStopThread(thread); return }
      const input = rootEl && rootEl.querySelector(aiInputSelector(surface))
      const text = String((input && input.value) || thread.draftText || '').trim()
      if (!text) { toast('先写下你想问的问题', 'warn'); return }
      if (!requireModel()) return
      const mode = info.mode === 'notes' ? 'notes' : info.mode
      const history = thread.messages.filter(m => !m.streaming && m.content && !m.error).slice(-15).map(m => ({ role: m.role, content: m.content }))
      thread.error = ''
      const at = new Date().toISOString()
      thread.messages.push({ role: 'user', content: text, mode, at })
      const live = { role: 'assistant', content: '', streaming: true, suggestions: [], sources: [], mode, at }
      thread.messages.push(live)
      thread.draftText = ''
      thread.streaming = true
      const pid = S.data.project.id
      aiRepaintSurface(surface)
      aiFocusInput(surface, 30)
      const controller = new AbortController()
      thread.controller = controller
      let finished = false
      const alive = () => !!S.data.project && S.data.project.id === pid && (surface === 'drawer' ? S.transient.aiDrawer.open : S.ui.matTab === 'ai')
      const finish = () => {
        if (finished) return
        finished = true
        thread.streaming = false
        thread.controller = null
        if (alive()) {
          aiRepaintSurface(surface)
          aiFocusInput(surface, 30)
        }
        aiPersistThread(pid, info.key, thread)
      }
      const payload = aiDrawerPayload(info, [...history, { role: 'user', content: text }], thread)
      try {
        await streamAssistantChatRequest(pid, payload, controller.signal, evt => {
          if (!evt || !evt.type) return
          if (evt.type === 'start') {
            if (Array.isArray(evt.sources)) { live.sources = evt.sources; thread.sources = evt.sources }
          } else if (evt.type === 'delta') {
            live.content += String(evt.text || '')
            aiStreamPaint(live, surface)
          } else if (evt.type === 'done') {
            live.streaming = false
            live.content = evt.displayText != null ? String(evt.displayText) : String(evt.text || live.content)
            if (Array.isArray(evt.suggestions)) live.suggestions = evt.suggestions
            if (Array.isArray(evt.sources)) { live.sources = evt.sources; thread.sources = evt.sources }
            finish()
          } else if (evt.type === 'error') {
            live.streaming = false
            live.error = String(evt.message || '请求失败')
            thread.error = live.error
            finish()
          } else if (evt.type === 'aborted') {
            live.streaming = false
            if (!live.content) live.content = '（已停止）'
            finish()
          }
        })
        if (!finished) {
          live.streaming = false
          if (!live.content) { live.error = '连接意外中断，没有收到完整回答'; thread.error = live.error }
          finish()
        }
      } catch (err) {
        if (err && (err.name === 'AbortError' || controller.signal.aborted)) {
          live.streaming = false
          if (!live.content) live.content = '（已停止）'
        } else {
          live.streaming = false
          live.error = err && err.message ? err.message : '请求失败'
          thread.error = live.error
        }
        finish()
      }
    }

    function aiChatOpenSource(noteId) {
      if (!noteId) return
      try {
        return openNoteModal(noteId)
        toast('笔记详情不可用', 'err')
      } catch (e) { toast('打开笔记失败：' + (e && e.message ? e.message : '未知错误'), 'err') }
    }

    /** 把回答里的 [1] 变成可点的来源标记（仅检索类回答有 sources）。 */
    function aiChatRichText(text, sources) {
      const raw = String(text || '')
      if (!sources || !sources.length) return document.createTextNode(raw)
      const wrap = document.createDocumentFragment()
      const byIndex = new Map(sources.map(s => [Number(s.index) || 0, s]))
      const re = /\[(\d+)\]/g
      let last = 0
      let m
      while ((m = re.exec(raw))) {
        const src = byIndex.get(Number(m[1]))
        if (!src) continue
        if (m.index > last) wrap.appendChild(document.createTextNode(raw.slice(last, m.index)))
        wrap.appendChild(h('button', {
          class: 'wd-ai-cite', type: 'button', title: `${src.title || '笔记'}（点击打开原笔记）`,
          onClick: e => { e.preventDefault(); e.stopPropagation(); aiChatOpenSource(src.id) },
        }, m[0]))
        last = m.index + m[0].length
      }
      if (last < raw.length) wrap.appendChild(document.createTextNode(raw.slice(last)))
      return wrap
    }

    function aiChatSourceChips(sources) {
      if (!sources || !sources.length) return null
      return h('div', { class: 'wd-ai-sources' },
        h('div', { class: 'wd-ai-sources-head' }, ic('book', 11), '来源（点击打开原笔记）'),
        ...sources.map(s => h('button', {
          class: 'wd-ai-source', type: 'button', title: s.snippet || s.title || '',
          onClick: () => aiChatOpenSource(s.id),
        }, h('span', { class: 'wd-ai-source-n' }, `[${s.index}]`), h('span', { class: 'wd-ai-source-t' }, `${s.title || '未命名笔记'} · ${s.kindLabel || '笔记'}`))),
      )
    }

    function aiChatSuggestionCard(s, chapterId) {
      return h('div', { class: 'wd-ai-suggest' },
        h('div', { class: 'wd-ai-sug-head' }, ic('spark', 12), '建议改法', s.reason ? h('span', { class: 'wd-ai-sug-reason' }, s.reason) : null),
        h('div', { class: 'wd-ai-sug-orig', title: '原文（将在正文中定位这一段）' }, s.original),
        h('div', { class: 'wd-ai-sug-arrow' }, '↓'),
        h('div', { class: 'wd-ai-sug-rev' }, s.revised),
        h('div', { class: 'wd-ai-sug-foot' },
          h('button', {
            class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', dataset: { aiToPreview: '1' },
            title: '在正文中定位原句，走「修订预览」（先预览、留快照、可撤销）',
            onClick: () => aiChatApplySuggestion(s, chapterId),
          }, '送进修订预览'),
        ),
      )
    }

    /** 把 AI 对话里的建议改法送进既有修订预览流程（不会直接改正文）。 */
    function aiChatApplySuggestion(s, chapterId) {
      if (!S.data.project || !s) return
      if (!requireModel()) return
      if (S.transient.preview && S.transient.preview.streaming) { toast('请等待当前生成完成', 'warn'); return }
      const hit = findChapter(S.data.outline || [], chapterId)
      if (!hit) { toast('章节已不存在', 'err'); return }
      const node = hit.node
      const draft = String(node.draft || '')
      let original = String(s.original || '')
      let start = original ? draft.indexOf(original) : -1
      if (start < 0 && original.trim()) { original = original.trim(); start = draft.indexOf(original) }
      if (start < 0) { toast('这段原句在当前正文里找不到了（可能已经改过）；请直接对照建议手动修改', 'warn'); return }
      const sel = { chapterId, start, end: start + original.length, text: original, draft }
      S.transient.sel = sel
      const instruction = `按以下改法重写这个选段（来自 AI 对话里的建议）：\n改法：${s.revised}\n理由：${s.reason || '保持原意与引用标记不变，让表达更准确、顺畅'}\n除改法涉及之处，尽量保持原意、事实与原引用标记不变。`
      reviseSelection('revise', { sel, instruction })
    }

    function aiChatMessageNode(msg, thread, chapterId, opts) {
      const isUser = msg.role === 'user'
      const cls = 'wd-ai-msg ' + (isUser ? 'is-user' : 'is-assistant') + (msg.streaming ? ' is-streaming' : '') + (msg.error ? ' is-error' : '')
      const body = []
      if (isUser) {
        body.push(h('div', { class: 'wd-ai-text' }, msg.content))
      } else {
        if (msg.error) body.push(h('div', { class: 'wd-ai-err' }, ic('warn', 12), msg.error))
        if (msg.content || msg.streaming) {
          const textCls = 'wd-ai-text' + (msg.streaming && !msg.content ? ' is-waiting' : '')
          const textEl = h('div', { class: textCls })
          if (msg.streaming) textEl.textContent = msg.content || ''
          else if (msg.sources && msg.sources.length) textEl.appendChild(aiChatRichText(msg.content, msg.sources))
          else textEl.textContent = msg.content || ''
          body.push(textEl)
        }
        if (!msg.streaming && msg.sources && msg.sources.length) body.push(aiChatSourceChips(msg.sources))
        if (!msg.streaming && Array.isArray(msg.suggestions) && msg.suggestions.length) {
          body.push(h('div', { class: 'wd-ai-sug-list' }, ...msg.suggestions.map(s => aiChatSuggestionCard(s, chapterId))))
        }
        if (opts && typeof opts.onSaveThis === 'function' && !msg.streaming && msg.content && !msg.error) {
          body.push(h('div', { class: 'wd-ai-msg-actions' },
            h('button', { class: 'wd-ai-mini', type: 'button', dataset: { aiSaveThis: '1' }, title: '把这一条问答另存为「AI 对话」笔记', onClick: opts.onSaveThis }, ic('note', 11), '保存此条'),
          ))
        }
      }
      return h('div', { class: cls }, body)
    }

    /** #16 收尾：抽屉与右栏停靠页签共用的同一个对话渲染函数（代码上只此一份）。 */
