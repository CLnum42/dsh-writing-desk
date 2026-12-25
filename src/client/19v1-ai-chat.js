    function renderAiConversation(info, surface, opts) {
      const surfaceMode = surface === 'drawer' ? 'drawer' : 'dock'
      const thread = aiThreadFor(info)
      const wrap = h('div', { class: 'wd-ai-chat' + (surfaceMode === 'drawer' ? ' wd-ai-drawer-chat' : ''), dataset: { aiChat: '1', aiSurface: surfaceMode } })

      // ① 模式切换：仅右栏停靠形态；抽屉的作用域由当前流程视图决定
      if (surfaceMode === 'dock') {
        const mode = aiChatModeNow()
        const modeBtn = (key, label, icon) => h('button', {
          class: 'wd-ai-mode' + (mode === key ? ' on' : ''), type: 'button', role: 'tab',
          'aria-selected': String(mode === key), dataset: { aiMode: key },
          onClick: () => {
            if (S.ui.aiChatMode === key) return
            S.ui.aiChatMode = key
            aiRepaintSurface('dock')
            aiFocusInput('dock', 30)
          },
        }, ic(icon, 12), h('span', null, label))
        wrap.appendChild(h('div', { class: 'wd-ai-modes', role: 'tablist', 'aria-label': 'AI 对话模式' },
          modeBtn('chapter', '问这一节', 'pen'),
          modeBtn('notes', '问我的笔记', 'note'),
        ))
      }

      // ② 抽屉顶部：作用域摘要 chips（章节的相邻小节也在这里明示）
      if (surfaceMode === 'drawer' && Array.isArray(info.chips) && info.chips.length) {
        wrap.appendChild(h('div', { class: 'wd-ai-ctx-chips', title: '发送前会带上这些上下文' },
          ...info.chips.map(c => h('span', { class: 'wd-ai-ctx-chip' }, h('b', null, c.label), h('span', null, String(c.value || '').slice(0, 42)))),
        ))
      }

      // ③ 本次参考：可点选增删（章节 / 全文 / 笔记模式）
      if (info.mode === 'chapter') {
        const ctx = info.ctx || {}
        const defs = [
          { key: 'draft', label: '正文', cnt: ctx.draftChars ? `${ctx.draftChars} 字` : '还没写', tip: '把这一节的正文送给 AI 作为上下文' },
          { key: 'plan', label: '规划', cnt: ctx.hasPlan ? '已写规划' : '无规划', tip: '把这一节（含下级）的规划与写作要求送给 AI' },
          { key: 'selection', label: '选中文字', cnt: ctx.selChars ? `${ctx.selChars} 字` : '未选中', tip: ctx.selChars ? '当前正文里选中的文字会一起送给 AI' : '先在正文里选中一段文字，再勾选这一项' },
          { key: 'notes', label: '笔记', cnt: `${ctx.noteCount || 0} 条`, tip: '把这一节（含下级）挂接的笔记送给 AI' },
          { key: 'refs', label: '文献', cnt: `${ctx.refCount || 0} 篇`, tip: '把这一节可引的文献（题录与摘要）送给 AI' },
          { key: 'adjacent', label: '相邻小节', cnt: ctx.adjacent ? `${ctx.adjacent} 节` : '无', tip: '把上一节 / 下一节的正文一起送给 AI，便于检查衔接与过渡' },
        ]
        const row = h('div', { class: 'wd-ai-context', role: 'group', 'aria-label': '本次发送的上下文' },
          h('span', { class: 'wd-ai-context-label' }, '本次参考'),
          ...defs.map(d => {
            const on = thread.include[d.key] !== false
            const disabled = (d.key === 'selection' && !ctx.selChars) || (d.key === 'adjacent' && !ctx.adjacent)
            const btn = h('button', {
              class: 'wd-ai-chip wd-ai-inc-chip' + (on ? ' on is-on' : '') + (disabled ? ' is-disabled' : ''), type: 'button', 'aria-pressed': String(on), disabled,
              dataset: { aiInclude: d.key, aiDrawerInc: d.key }, title: on ? `点一下移除「${d.label}」` : `点一下加入「${d.label}」`,
              onClick: () => {
                const now = thread.include[d.key] !== false
                thread.include[d.key] = !now
                btn.classList.toggle('on', !now)
                btn.classList.toggle('is-on', !now)
                btn.setAttribute('aria-pressed', String(!now))
                btn.title = !now ? `点一下移除「${d.label}」` : `点一下加入「${d.label}」`
                if (thread.messages.length) aiPersistThread(aiProjectId(), info.key, thread)
              },
            }, h('span', null, d.label), h('span', { class: 'wd-ai-chip-n' }, d.cnt))
            return btn
          }),
        )
        wrap.appendChild(row)
      } else if (info.mode === 'body') {
        const on = thread.include.body !== false
        const btn = h('button', {
          class: 'wd-ai-chip wd-ai-inc-chip' + (on ? ' on is-on' : ''), type: 'button', 'aria-pressed': String(on),
          dataset: { aiInclude: 'body', aiDrawerInc: 'body' }, title: on ? '点一下移除「全稿正文」' : '点一下加入「全稿正文」',
          onClick: () => {
            const now = thread.include.body !== false
            thread.include.body = !now
            btn.classList.toggle('on', !now)
            btn.classList.toggle('is-on', !now)
            btn.setAttribute('aria-pressed', String(!now))
            btn.title = !now ? '点一下移除「全稿正文」' : '点一下加入「全稿正文」'
            if (thread.messages.length) aiPersistThread(aiProjectId(), info.key, thread)
          },
        }, h('span', null, '全稿正文'), h('span', { class: 'wd-ai-chip-n' }, '全稿'))
        wrap.appendChild(h('div', { class: 'wd-ai-context', role: 'group', 'aria-label': '本次发送的上下文' },
          h('span', { class: 'wd-ai-context-label' }, '本次参考'), btn))
      } else if (info.mode === 'notes') {
        wrap.appendChild(h('div', { class: 'wd-ai-context is-notes' },
          h('span', { class: 'wd-ai-context-label' }, ic('search', 11)),
          h('span', null, `自动检索本项目 ${aiNoteScopeCountText()}（按你的问题挑最相关的几条，回答用 [1][2] 标出处）`),
        ))
      }

      // ④ 快捷任务（预填不发送；带 action 的虚线按钮打开既有结构化流程）
      const tasks = aiDrawerQuickTasks(info)
      const taskNodes = tasks.map(q => h('button', {
        class: 'wd-ai-quick wd-ai-quick-task' + (q.action ? ' is-action' : ''), type: 'button', dataset: { aiTask: q.label },
        title: q.action ? '打开结构化流程（结果仍需确认）' : '预填到输入框',
        onClick: () => {
          if (typeof q.action === 'function') { q.action(); return }
          thread.draftText = q.prompt
          const inp = rootEl && rootEl.querySelector(aiInputSelector(surfaceMode))
          if (inp) { inp.value = q.prompt; inp.focus({ preventScroll: true }); try { inp.setSelectionRange(inp.value.length, inp.value.length) } catch { /* ignore */ } }
        },
      }, ic('spark', 11), q.label))
      if (surfaceMode === 'drawer') {
        wrap.appendChild(h('div', { class: 'wd-ai-drawer-tools' },
          h('div', { class: 'wd-ai-quick-tasks' }, ...taskNodes),
          ...(opts && Array.isArray(opts.extraTools) ? opts.extraTools : []),
        ))
      } else if (!thread.messages.length && taskNodes.length) {
        wrap.appendChild(h('div', { class: 'wd-ai-quick-tasks' }, ...taskNodes))
      }

      // ⑤ 消息区
      const list = h('div', { class: 'wd-ai-list' + (surfaceMode === 'drawer' ? ' wd-ai-drawer-list' : ''), dataset: { aiList: '1' } })
      if (!thread.messages.length) {
        const emptyText = info.mode === 'library'
          ? '基于当前素材与笔记回答；[1][2] 可点开原笔记。'
          : info.mode === 'outline'
            ? '结合大纲、章节规划与挂接笔记，给结构与论证建议。'
            : info.mode === 'notes'
              ? '只在笔记与批注里检索；回答标 [1][2] 来源。'
              : info.mode === 'chapter'
                ? '带上章节正文、规划与参考；「建议改法」先预览再应用。'
                : '通读全稿，检查结构、衔接、重复与术语；只读建议，不改正文。'
        const emptyTitle = info.mode === 'chapter' ? (surfaceMode === 'dock' ? '就这一节提问' : info.label) : info.mode === 'notes' ? '问我的笔记' : info.label
        list.appendChild(h('div', { class: 'wd-ai-empty' },
          h('div', { class: 'wd-ai-empty-t' }, ic('spark', 14), emptyTitle),
          h('div', { class: 'wd-ai-empty-s' }, emptyText),
        ))
      } else {
        thread.messages.forEach((msg, idx) => {
          list.appendChild(aiChatMessageNode(msg, thread, info.chapterId, {
            onSaveThis: msg.role === 'assistant' && !msg.streaming && msg.content && !msg.error ? () => aiDrawerSaveNote(info, thread, idx) : null,
          }))
        })
      }
      wrap.appendChild(list)
      if (thread.error && !thread.messages.some(m => m.error)) wrap.appendChild(h('div', { class: 'wd-ai-err wd-ai-err-bar' }, ic('warn', 12), thread.error))

      // ⑥ 输入区
      const placeholderByMode = {
        chapter: '问这一节…（Enter 发送，Shift+Enter 换行）',
        notes: '问你的笔记…（Enter 发送，Shift+Enter 换行）',
        outline: '问大纲与规划…（Enter 发送）',
        library: '问素材与笔记…（Enter 发送）',
        body: '问全稿…（Enter 发送）',
      }
      const input = h('textarea', {
        class: 'wd-ai-input', rows: surfaceMode === 'drawer' ? '3' : '2', value: thread.draftText || '',
        placeholder: placeholderByMode[info.mode] || '问 AI…（Enter 发送）',
        'aria-label': info.mode === 'notes' ? '问我的笔记' : '问这一节',
        'data-focus-key': surfaceMode === 'drawer' ? 'ai-drawer-input' : 'ai-chat-input',
      })
      let composing = false
      input.addEventListener('compositionstart', () => { composing = true })
      input.addEventListener('compositionend', () => { composing = false })
      input.addEventListener('input', () => { thread.draftText = input.value })
      input.addEventListener('keydown', e => {
        if (e.key === 'Enter' && !e.shiftKey && !composing && !e.isComposing) { e.preventDefault(); aiAssistantSend(info) }
      })
      const sendBtn = h('button', {
        class: 'wd-btn wd-btn-sm wd-btn-primary wd-ai-send', type: 'button', dataset: { aiDrawerSend: '1', aiSend: '1' },
        title: thread.streaming ? '停止生成' : '发送（Enter）',
        onClick: () => { if (thread.streaming) aiStopThread(thread); else aiAssistantSend(info) },
      }, thread.streaming ? ic('stop', 11) : null, thread.streaming ? '停止' : '发送')
      const clearBtn = thread.messages.length
        ? h('button', {
            class: 'wd-iconbtn wd-ai-clear', type: 'button', title: surfaceMode === 'drawer' ? '清空当前对话' : '清空对话，重新开始', 'aria-label': '清空对话',
            onClick: async () => {
              const ok = await confirmDialog({
                title: '清空当前对话？',
                message: '当前线程的问答、来源与已保存的对话历史都会被删除，无法恢复。',
                confirmText: '清空并删除', cancelText: '取消', danger: true,
              })
              if (!ok) return
              if (thread.streaming) aiStopThread(thread)
              thread.messages = []; thread.sources = []; thread.error = ''; thread.draftText = ''
              aiPersistThread(aiProjectId(), info.key, thread)
              aiRepaintSurface(surfaceMode)
            },
          }, ic('trash', 13))
        : null
      const hintText = thread.streaming ? '生成中…'
        : info.mode === 'notes' ? '只在你的笔记里检索'
          : info.mode === 'chapter' ? (surfaceMode === 'drawer' ? '回答仅供参考；不会自动写入正文' : '回答仅供参考；改动先进修订预览')
            : '回答仅供参考；不会自动写入正文'
      const hintWithHistory = hintText + (thread.streaming || appPref('aiRetainChats', true) === false ? '' : ' · 对话历史随项目保存')
      wrap.appendChild(h('div', { class: 'wd-ai-composer' },
        input,
        h('div', { class: 'wd-ai-composer-foot' },
          h('span', { class: 'wd-ai-hint' }, hintWithHistory),
          h('span', { class: 'grow' }),
          clearBtn,
          sendBtn,
        ),
      ))
      setTimeout(() => { const l = rootEl && rootEl.querySelector(surfaceMode === 'drawer' ? '.wd-ai-drawer .wd-ai-list' : '.wd-materials .wd-ai-chat .wd-ai-list'); if (l) l.scrollTop = l.scrollHeight }, 0)
      return wrap
    }

    /** 右栏「AI」页签主体（停靠形态）：与抽屉共用 renderAiConversation 与线程池。 */
    function buildAiChatBody(chapter) {
      const info = aiChatModeNow() === 'notes' ? aiNotesScope() : aiChapterScope(chapter && chapter.id, 'dock')
      return renderAiConversation(info, 'dock')
    }

    /* ───────────────────────── 全局统一 AI 助手抽屉的壳（头部 / 层 / 落盘） ───────────────────────── */


    function aiDrawerSaveNote(info, thread, onlyIndex) {
      if (!S.data.project) return
      const messages = Array.isArray(thread.messages) ? thread.messages : []
      let picks = []
      if (typeof onlyIndex === 'number' && onlyIndex >= 0) {
        const msg = messages[onlyIndex]
        if (msg && msg.role === 'assistant' && msg.content) {
          let u = null
          for (let i = onlyIndex - 1; i >= 0; i--) { if (messages[i].role === 'user') { u = messages[i]; break } }
          picks = [{ q: u ? u.content : '', a: msg.content }]
        }
      } else {
        let lastQ = ''
        for (const m of messages) {
          if (m.role === 'user') lastQ = m.content || ''
          else if (m.role === 'assistant' && m.content && !m.error) picks.push({ q: lastQ, a: m.content })
        }
      }
      picks = picks.filter(p => String(p.a || '').trim())
      if (!picks.length) { toast('还没有可保存的回答', 'warn'); return }
      const now = new Date()
      const pad = n => String(n).padStart(2, '0')
      const stamp = `${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`
      const title = `AI 对话 · ${info.shortLabel}${info.chapterNode ? ' · ' + (info.chapterNode.title || '未命名章节') : info.note ? ' · ' + (info.note.title || '未命名笔记') : ''} · ${stamp}`
      const content = picks.map(p => `【问】\n${String(p.q || '').trim()}\n\n【答】\n${String(p.a || '').trim()}`).join('\n\n---\n\n')
      const contextRefs = []
      if (info.chapterId && (info.mode === 'chapter' || info.mode === 'outline')) contextRefs.push({ kind: 'chapter', id: info.chapterId, label: info.chapterNode ? (info.chapterNode.title || '') : '' })
      if (info.note) contextRefs.push({ kind: 'note', id: info.note.id, label: info.note.title || '' })
      if (info.mode === 'body') contextRefs.push({ kind: 'project', id: S.data.project.id, label: '全稿' })
      const pid = S.data.project.id
      // 另存为笔记不要求当前配置了模型（重启后默认模型可能失效 / 为空），取模型名要先判空，不能直接读 S.ui.model.provider
      const savedModelName = S.ui.model && S.ui.model.model ? `${S.ui.model.provider || ''}/${S.ui.model.model}` : ''
      const payload = {
        title, content, kind: 'ai-chat', tags: ['AI 对话'],
        source: {
          kind: 'ai-chat', threadId: info.key,
          scope: { mode: info.mode, chapterId: info.chapterId || '', noteId: info.note ? info.note.id : '', range: info.mode },
          contextRefs,
          model: savedModelName,
          savedAt: now.toISOString(),
        },
      }
      const sameProject = () => !!(S.data.project && S.data.project.id === pid)
      return createNoteRequest(pid, payload).then(async r => {
        if (!sameProject()) return null
        const note = r && r.note ? r.note : null
        if (note) {
          addNoteSummary(note)
        }
        let linkedTitle = ''
        // #16「同时关联到本章」：只改章节 noteIds（不改正文 / 规划），随后立即落盘
        const wantLink = note && S.transient.aiDrawer.attachChapter && info.chapterId && (info.mode === 'chapter' || info.mode === 'outline')
        if (wantLink) {
          try {
            const hit = findChapter(S.data.outline || [], info.chapterId)
            if (hit) {
              const ids = Array.isArray(hit.node.noteIds) ? hit.node.noteIds : []
              if (!ids.includes(note.id)) {
                hit.node.noteIds = [...ids, note.id]
                linkedTitle = String(hit.node.title || '').trim() || '未命名章节'
                scheduleSave()
                await flushSave()
                if (!sameProject()) return note
              } else linkedTitle = String(hit.node.title || '').trim() || '未命名章节'
            }
          } catch { /* 关联失败不影响笔记已保存 */ }
        }
        toast(linkedTitle ? `已保存为「AI 对话」笔记，并关联到「${linkedTitle}」` : '已保存为「AI 对话」笔记（收件箱 · 未归类）')
        try { { refreshRegion('lib'); refreshRegion('materials'); refreshRegion('outline') } } catch { /* ignore */ }
        try { refreshChapterView() } catch { /* ignore */ }
        return note
      }).catch(err => {
        if (sameProject()) toast('保存失败：' + (err && err.message ? err.message : '未知错误'), 'err')
      })
    }

    function renderAiDrawerLayer() {
      if (!S.transient.aiDrawer.open || !S.data.project || S.transient.ready === false) return null
      if (S.transient.initError) return null
      const info = aiDrawerScopeInfo()
      const thread = aiThreadFor(info)
      const wrap = h('div', { class: 'wd-ai-drawer-layer', dataset: { aiDrawer: '1' } })
      const saveAllBtn = thread.messages.some(m => m.role === 'assistant' && m.content && !m.streaming && !m.error)
        ? h('button', {
            class: 'wd-btn wd-btn-sm wd-ai-drawer-save', type: 'button', dataset: { aiSaveThread: '1' },
            title: '把当前整段问答另存为一条「AI 对话」笔记（收件箱，可再归类）',
            onClick: () => aiDrawerSaveNote(info, thread, -1),
          }, ic('note', 12), '另存为笔记')
        : null
      const head = h('div', { class: 'wd-ai-drawer-head' },
        h('div', { class: 'wd-ai-drawer-title' }, h('span', { class: 'wd-ai-drawer-mark' }, ic('spark', 15)), h('span', null, 'AI 助手')),
        h('span', { class: 'wd-ai-drawer-scope', title: '当前上下文范围' }, info.label),
        h('span', { class: 'grow' }),
        h('button', {
          class: 'wd-iconbtn', type: 'button', title: 'AI 设置（默认模型 / 语气 / 术语偏好）', 'aria-label': 'AI 设置',
          onClick: () => { closeAiDrawer(); openSettingsPanel('assistant') },
        }, ic('settings', 14)),
        h('button', { class: 'wd-iconbtn', type: 'button', title: '关闭（Esc）', 'aria-label': '关闭 AI 助手', dataset: { aiDrawerClose: '1' }, onClick: () => closeAiDrawer() }, ic('close', 14)),
      )
      const canAttach = (info.mode === 'chapter' || info.mode === 'outline') && info.chapterId
      const attachCb = canAttach
        ? h('label', { class: 'wd-ai-attach', title: '保存为笔记并挂到当前章节（不改正文）' },
            h('input', { type: 'checkbox', checked: !!S.transient.aiDrawer.attachChapter, dataset: { aiAttachChapter: '1' }, onChange: e => { S.transient.aiDrawer.attachChapter = !!e.target.checked } }),
            ` 同时关联到「${info.chapterNode ? (info.chapterNode.title || '未命名章节') : '本章'}」`)
        : null
      const body = h('div', { class: 'wd-ai-drawer-body' },
        head,
        renderAiConversation(info, 'drawer', { extraTools: [saveAllBtn, attachCb].filter(Boolean) }),
      )
      wrap.appendChild(h('div', { class: 'wd-ai-drawer-backdrop', onClick: () => closeAiDrawer() }))
      wrap.appendChild(h('aside', { class: 'wd-ai-drawer', role: 'dialog', 'aria-label': 'AI 助手' }, body))
      return wrap
    }

    function repaintAiDrawer() {
      if (!rootEl || disposed) return
      const old = rootEl.querySelector('.wd-ai-drawer-layer')
      if (S.transient.aiDrawer.open && S.data.project) {
        const fresh = renderAiDrawerLayer()
        if (!fresh) { if (old) old.remove(); return }
        if (old) old.replaceWith(fresh)
        else {
          const app = rootEl.querySelector('.wd-app')
          if (app) app.appendChild(fresh)
        }
        setTimeout(() => { try { const l = rootEl && rootEl.querySelector('.wd-ai-drawer .wd-ai-list'); if (l) l.scrollTop = l.scrollHeight } catch { /* ignore */ } }, 0)
      } else if (old) old.remove()
    }

    function aiDrawerSend() { return aiAssistantSend(aiDrawerScopeInfo()) }
