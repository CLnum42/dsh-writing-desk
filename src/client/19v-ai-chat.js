    /* ───────────────────────── 第三批 #3：右栏 AI 对话抽屉 ─────────────────────────
     * 「问这一节」：把当前章节正文 / 规划 / 要求 / 选中文字 / 挂接笔记 / 可引文献按勾选送给模型，流式回答；
     *                回答里的 wd-revise 建议改法解析成卡片，一键送进修订预览（走既有预览 / 快照 / 撤销流程）。
     * 「问我的笔记」：服务端本地检索笔记与批注（带编号），回答里 [n] 可点开对应笔记；来源 chip 也可点。
     * 对话历史只存客户端内存（每个项目 / 章节 / 模式一条线程），不落盘。 */

    let aiChatMode = 'chapter'   // 'chapter' | 'notes'
    const aiChatThreads = new Map()

    function aiChatKey(chapterId) {
      const pid = S.data.project ? S.data.project.id : ''
      return aiChatMode === 'notes' ? `${pid}::notes` : `${pid}::chapter::${chapterId || ''}`
    }
    function aiChatThread(chapterId) {
      const k = aiChatKey(chapterId)
      let t = aiChatThreads.get(k)
      if (!t) {
        t = {
          messages: [], sources: [], error: '', streaming: false, controller: null, draftText: '',
          include: { draft: true, plan: true, selection: true, notes: true, refs: true },
        }
        aiChatThreads.set(k, t)
      }
      return t
    }
    function aiChatModeNow() { return aiChatMode === 'notes' ? 'notes' : 'chapter' }

    /** 当前章节的上下文估算（与「本次参考」同一口径）：正文 / 规划 / 选中文字 / 笔记 / 文献。 */
    function aiChatContextInfo(chapterId) {
      const hit = findChapter(S.data.outline || [], chapterId)
      if (!hit) return null
      const node = hit.node
      const chapters = S.data.outline || []
      const knownNotes = new Set((S.data.notes || []).map(n => n.id))
      let noteCount = 0
      try {
        const ids = typeof scopeNoteIds === 'function' ? scopeNoteIds(chapters, chapterId, 'down') : (node.noteIds || [])
        noteCount = ids.filter(id => knownNotes.has(id)).length
      } catch { noteCount = (node.noteIds || []).length }
      const refs = (S.data.refs || []).filter(r => r && r.status !== 'missing')
      const restricted = Array.isArray(node.refKeys) && node.refKeys.length > 0
      const refCount = restricted ? refs.filter(r => node.refKeys.includes(r.key)).length : refs.length
      const draft = String(node.draft || '')
      const hasPlan = !!(String(node.plan || '').trim() || (node.planDoc && typeof node.planDoc === 'object') || String(node.gist || '').trim())
      const sel = S.transient.sel && S.transient.sel.chapterId === chapterId && S.transient.sel.text ? S.transient.sel.text : ''
      return { draftChars: draft.trim().length, hasPlan, selText: sel, selChars: sel.length, noteCount, refCount, title: node.title || '未命名章节' }
    }

    async function aiChatOpenSource(noteId) {
      if (!noteId) return
      try {
        if (typeof openNoteModal === 'function') await openNoteModal(noteId)
        else toast('笔记详情不可用', 'err')
      } catch (e) { toast('打开笔记失败：' + (e && e.message ? e.message : '未知错误'), 'err') }
    }

    /** 把回答里的 [1] 变成可点的来源标记（仅「问我的笔记」模式有 sources）。 */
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
      if (typeof requireModel === 'function' && !requireModel()) return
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
      if (typeof reviseSelection === 'function') reviseSelection('revise', { sel, instruction })
      else toast('修订预览不可用，请手动修改', 'err')
    }

    function aiChatStop(chapterId) {
      const t = aiChatThread(chapterId)
      if (t.controller) { try { t.controller.abort() } catch { /* ignore */ } }
    }

    /** 流式增量只改当前气泡的文本节点，不重建右栏（避免输入框失焦、滚动跳动）。 */
    function aiChatStreamPaint(live) {
      if (!rootEl) return
      const msgEl = rootEl.querySelector('.wd-ai-msg.is-streaming')
      if (!msgEl) return
      const textEl = msgEl.querySelector('.wd-ai-text')
      if (textEl) textEl.textContent = String(live.content || '')
      const list = rootEl.querySelector('.wd-ai-list')
      if (list) list.scrollTop = list.scrollHeight
    }

    async function aiChatSend(chapterId) {
      const mode = aiChatModeNow()
      const thread = aiChatThread(chapterId)
      if (thread.streaming) { aiChatStop(chapterId); return }
      if (!S.data.project) return
      const input = rootEl && rootEl.querySelector('.wd-ai-input')
      const text = String((input && input.value) || thread.draftText || '').trim()
      if (!text) { toast('先写下你想问的问题', 'warn'); return }
      if (typeof requireModel === 'function' && !requireModel()) return
      const history = thread.messages.filter(m => !m.streaming && m.content).map(m => ({ role: m.role, content: m.content }))
      thread.error = ''
      thread.messages.push({ role: 'user', content: text, mode })
      const live = { role: 'assistant', content: '', streaming: true, suggestions: [], sources: [], mode }
      thread.messages.push(live)
      thread.draftText = ''
      thread.streaming = true
      const pid = S.data.project.id
      let selectedText = ''
      if (mode === 'chapter') {
        const sel = S.transient.sel
        if (sel && sel.chapterId === chapterId && sel.text) selectedText = sel.text
      }
      refreshRegion('materials')
      setTimeout(() => { try { const inp = rootEl && rootEl.querySelector('.wd-ai-input'); if (inp) inp.focus({ preventScroll: true }) } catch { /* ignore */ } }, 30)
      const controller = new AbortController()
      thread.controller = controller
      let finished = false
      const finish = () => {
        if (finished) return
        finished = true
        thread.streaming = false
        thread.controller = null
        if (S.data.project && S.data.project.id === pid && S.ui.matTab === 'ai') {
          refreshRegion('materials')
          setTimeout(() => { try { const inp = rootEl && rootEl.querySelector('.wd-ai-input'); if (inp) inp.focus({ preventScroll: true }) } catch { /* ignore */ } }, 30)
        }
      }
      const payload = mode === 'chapter'
        ? { mode: 'chapter', chapterId, messages: [...history, { role: 'user', content: text }], include: { ...thread.include }, selectedText, provider: S.ui.model.provider, model: S.ui.model.model }
        : { mode: 'notes', messages: [...history, { role: 'user', content: text }], provider: S.ui.model.provider, model: S.ui.model.model }
      try {
        await postSse(`/projects/${pid}/assistant/chat`, payload, controller.signal, evt => {
          if (!evt || !evt.type) return
          if (evt.type === 'start') {
            if (Array.isArray(evt.sources)) { live.sources = evt.sources; thread.sources = evt.sources }
          } else if (evt.type === 'delta') {
            live.content += String(evt.text || '')
            aiChatStreamPaint(live)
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
        // 流结束但没收到 done/error（例如服务端异常断开）：标成完成，避免一直转圈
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

    function aiChatMessageNode(msg, thread, chapterId) {
      const isUser = msg.role === 'user'
      const cls = 'wd-ai-msg ' + (isUser ? 'is-user' : 'is-assistant') + (msg.streaming ? ' is-streaming' : '') + (msg.error ? ' is-error' : '')
      const body = []
      if (isUser) {
        body.push(h('div', { class: 'wd-ai-text' }, msg.content))
      } else {
        if (msg.error) {
          body.push(h('div', { class: 'wd-ai-err' }, ic('warn', 12), msg.error))
        }
        if (msg.content || msg.streaming) {
          const textCls = 'wd-ai-text' + (msg.streaming && !msg.content ? ' is-waiting' : '')
          const textEl = h('div', { class: textCls })
          if (msg.streaming) textEl.textContent = msg.content || ''
          else if (msg.mode === 'notes' && msg.sources && msg.sources.length) textEl.appendChild(aiChatRichText(msg.content, msg.sources))
          else textEl.textContent = msg.content || ''
          body.push(textEl)
        }
        if (!msg.streaming && msg.sources && msg.sources.length) body.push(aiChatSourceChips(msg.sources))
        if (!msg.streaming && Array.isArray(msg.suggestions) && msg.suggestions.length) {
          body.push(h('div', { class: 'wd-ai-sug-list' }, ...msg.suggestions.map(s => aiChatSuggestionCard(s, chapterId))))
        }
      }
      return h('div', { class: cls }, body)
    }

    /** 右栏「AI」页签主体：模式切换 + 参考勾选 + 消息流 + 输入框。 */
    function buildAiChatBody(chapter) {
      const chapterId = chapter.id
      const mode = aiChatModeNow()
      const thread = aiChatThread(chapterId)
      const info = aiChatContextInfo(chapterId) || { draftChars: 0, hasPlan: false, selText: '', selChars: 0, noteCount: 0, refCount: 0 }
      const wrap = h('div', { class: 'wd-ai-chat', dataset: { aiChat: '1' } })

      // ① 模式切换
      const modeBtn = (key, label, icon) => h('button', {
        class: 'wd-ai-mode' + (mode === key ? ' on' : ''), type: 'button', role: 'tab',
        'aria-selected': String(mode === key), dataset: { aiMode: key },
        onClick: () => { if (aiChatMode === key) return; aiChatMode = key; refreshRegion('materials'); setTimeout(() => { const inp = rootEl && rootEl.querySelector('.wd-ai-input'); if (inp) inp.focus({ preventScroll: true }) }, 30) },
      }, ic(icon, 12), h('span', null, label))
      wrap.appendChild(h('div', { class: 'wd-ai-modes', role: 'tablist', 'aria-label': 'AI 对话模式' },
        modeBtn('chapter', '问这一节', 'pen'),
        modeBtn('notes', '问我的笔记', 'note'),
      ))

      // ② 参考范围勾选（沿用「本次参考」体系）；笔记模式只显示检索范围说明
      if (mode === 'chapter') {
        const chipDefs = [
          { key: 'draft', label: '正文', cnt: info.draftChars ? `${info.draftChars} 字` : '还没写', tip: '把这一节的正文送给 AI 作为上下文' },
          { key: 'plan', label: '规划', cnt: info.hasPlan ? '已写规划' : '无规划', tip: '把这一节（含下级）的规划与写作要求送给 AI' },
          { key: 'selection', label: '选中文字', cnt: info.selChars ? `${info.selChars} 字` : '未选中', tip: info.selChars ? '当前正文里选中的文字会一起送给 AI' : '先在正文里选中一段文字，再勾选这一项' },
          { key: 'notes', label: '笔记', cnt: `${info.noteCount} 条`, tip: '把这一节（含下级）挂接的笔记送给 AI' },
          { key: 'refs', label: '文献', cnt: `${info.refCount} 篇`, tip: '把这一节可引的文献（题录与摘要）送给 AI' },
        ]
        const row = h('div', { class: 'wd-ai-context' },
          h('span', { class: 'wd-ai-context-label' }, '本次参考'),
          ...chipDefs.map(d => {
            const on = thread.include[d.key] !== false
            const disabled = d.key === 'selection' && !info.selChars
            const btn = h('button', {
              class: 'wd-ai-chip' + (on ? ' on' : ''), type: 'button', 'aria-pressed': String(on), disabled,
              dataset: { aiInclude: d.key }, title: d.tip,
              onClick: () => {
                const now = thread.include[d.key] !== false
                thread.include[d.key] = !now
                btn.classList.toggle('on', !now)
                btn.setAttribute('aria-pressed', String(!now))
              },
            }, h('span', null, d.label), h('span', { class: 'wd-ai-chip-n' }, d.cnt))
            return btn
          }),
        )
        wrap.appendChild(row)
      } else {
        wrap.appendChild(h('div', { class: 'wd-ai-context is-notes' },
          h('span', { class: 'wd-ai-context-label' }, ic('search', 11)),
          h('span', null, `自动检索本项目 ${(S.data.notes || []).length} 条笔记与批注（按你的问题挑最相关的几条，回答用 [1][2] 标出处）`),
        ))
      }

      // ③ 消息区
      const list = h('div', { class: 'wd-ai-list', dataset: { aiList: '1' } })
      if (!thread.messages.length) {
        const quicks = mode === 'chapter'
          ? ['这一段论证最薄弱的地方在哪？', '帮我把这一节的开头写得更凝练', '检查这一节有没有前后矛盾或表述不清的地方']
          : ['总结我关于这一章的笔记与批注', '我的笔记里有哪些反复出现的观点？', '有哪些批注提到了具体页码或引文？']
        list.appendChild(h('div', { class: 'wd-ai-empty' },
          h('div', { class: 'wd-ai-empty-t' }, ic('spark', 14), mode === 'chapter' ? '就这一节提问' : '问我的笔记'),
          h('div', { class: 'wd-ai-empty-s' }, mode === 'chapter'
            ? 'AI 会带上当前章节的正文 / 规划 / 你勾选的参考。回答里的「建议改法」可以一键送进修订预览——先预览、留快照、可撤销，不会直接改正文。'
            : '只在你的笔记与批注里检索，回答会标出 [1][2] 来源，点编号或来源可以打开原笔记。'),
          h('div', { class: 'wd-ai-quicks' }, ...quicks.map(q => h('button', {
            class: 'wd-ai-quick', type: 'button',
            onClick: () => { const inp = rootEl && rootEl.querySelector('.wd-ai-input'); if (inp) { inp.value = q; thread.draftText = q; try { inp.focus() } catch { /* ignore */ } } aiChatSend(chapterId) },
          }, q))),
        ))
      } else {
        for (const msg of thread.messages) list.appendChild(aiChatMessageNode(msg, thread, chapterId))
      }
      wrap.appendChild(list)
      if (thread.error && !thread.messages.some(m => m.error)) wrap.appendChild(h('div', { class: 'wd-ai-err wd-ai-err-bar' }, ic('warn', 12), thread.error))

      // ④ 输入区
      const input = h('textarea', {
        class: 'wd-ai-input', rows: '2', value: thread.draftText || '',
        placeholder: mode === 'chapter' ? '问这一节…（Enter 发送，Shift+Enter 换行）' : '问你的笔记…（Enter 发送，Shift+Enter 换行）',
        'aria-label': mode === 'chapter' ? '问这一节' : '问我的笔记', 'data-focus-key': 'ai-chat-input',
      })
      let composing = false
      input.addEventListener('compositionstart', () => { composing = true })
      input.addEventListener('compositionend', () => { composing = false })
      input.addEventListener('input', () => { thread.draftText = input.value })
      input.addEventListener('keydown', e => {
        if (e.key === 'Enter' && !e.shiftKey && !composing && !e.isComposing) {
          e.preventDefault()
          aiChatSend(chapterId)
        }
      })
      const sendBtn = h('button', {
        class: 'wd-btn wd-btn-sm wd-btn-primary wd-ai-send', type: 'button',
        title: thread.streaming ? '停止生成' : '发送（Enter）',
        onClick: () => { if (thread.streaming) aiChatStop(chapterId); else aiChatSend(chapterId) },
      }, thread.streaming ? ic('stop', 11) : null, thread.streaming ? '停止' : '发送')
      const clearBtn = thread.messages.length
        ? h('button', {
            class: 'wd-iconbtn wd-ai-clear', type: 'button', title: '清空对话，重新开始', 'aria-label': '清空对话',
            onClick: () => {
              if (thread.streaming) aiChatStop(chapterId)
              thread.messages = []; thread.sources = []; thread.error = ''; thread.draftText = ''
              refreshRegion('materials')
            },
          }, ic('trash', 13))
        : null
      wrap.appendChild(h('div', { class: 'wd-ai-composer' },
        input,
        h('div', { class: 'wd-ai-composer-foot' },
          h('span', { class: 'wd-ai-hint' }, mode === 'chapter' ? '回答仅供参考；改动先进修订预览' : '只在你的笔记里检索'),
          h('span', { class: 'grow' }),
          clearBtn,
          sendBtn,
        ),
      ))
      setTimeout(() => { const l = rootEl && rootEl.querySelector('.wd-ai-list'); if (l) l.scrollTop = l.scrollHeight }, 0)
      return wrap
    }
