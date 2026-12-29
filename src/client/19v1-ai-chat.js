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
        wrap.appendChild(h('div', { class: 'wd-ai-modes', role: 'tablist', 'aria-label': tr('aichat.aiChatMode') },
          modeBtn('chapter', tr('aichat.askThisSection'), 'pen'),
          modeBtn('notes', tr('aichat.askMyNotes'), 'note'),
        ))
      }

      // ② 抽屉顶部：作用域摘要 chips（章节的相邻小节也在这里明示）
      if (surfaceMode === 'drawer' && Array.isArray(info.chips) && info.chips.length) {
        wrap.appendChild(h('div', { class: 'wd-ai-ctx-chips', title: tr('aichat.theseWillBeSentAs') },
          ...info.chips.map(c => h('span', { class: 'wd-ai-ctx-chip' }, h('b', null, c.label), h('span', null, String(c.value || '').slice(0, 42)))),
        ))
      }

      // ③ 本次参考：可点选增删（章节 / 全文 / 笔记模式）
      if (info.mode === 'chapter') {
        const ctx = info.ctx || {}
        const defs = [
          { key: 'draft', label: tr('editor.body2'), cnt: ctx.draftChars ? tr('aichat.charsCountValue', { n: ctx.draftChars }) : tr('aichat.notWrittenYet'), tip: tr('aichat.sendThisSectionBodyAs') },
          { key: 'plan', label: tr('awsp.refKindPlan'), cnt: ctx.hasPlan ? tr('aichat.planWritten') : tr('aichat.noPlan'), tip: tr('aichat.sendThisSectionPlanBrief') },
          { key: 'selection', label: tr('aichat.selectedText'), cnt: ctx.selChars ? tr('aichat.charsCountValue', { n: ctx.selChars }) : tr('aichat.noneSelected'), tip: ctx.selChars ? tr('aichat.selectedBodyTextIsSent') : tr('aichat.selectSomeBodyTextBefore') },
          { key: 'notes', label: tr('lib.import.notes'), cnt: tr('aichat.items', { noteCount: (ctx.noteCount || 0) }), tip: tr('aichat.sendNotesLinkedThisSection') },
          { key: 'refs', label: tr('lib.material.references'), cnt: tr('aichat.refs', { refCount: (ctx.refCount || 0) }), tip: tr('aichat.sendCitableReferencesMetadataAbstracts') },
          { key: 'adjacent', label: tr('aichat.adjacentSections'), cnt: ctx.adjacent ? tr('aichat.sectionsCountValue', { n: ctx.adjacent }) : tr('lib.zotero.noneValue'), tip: tr('aichat.sendPreviousNextSectionBody') },
        ]
        const row = h('div', { class: 'wd-ai-context', role: 'group', 'aria-label': tr('aichat.contextThisRequest') },
          h('span', { class: 'wd-ai-context-label' }, tr('aichat.referencesThisRequest')),
          ...defs.map(d => {
            const on = thread.include[d.key] !== false
            const disabled = (d.key === 'selection' && !ctx.selChars) || (d.key === 'adjacent' && !ctx.adjacent)
            const btn = h('button', {
              class: 'wd-ai-chip wd-ai-inc-chip' + (on ? ' on is-on' : '') + (disabled ? ' is-disabled' : ''), type: 'button', 'aria-pressed': String(on), disabled,
              dataset: { aiInclude: d.key, aiDrawerInc: d.key }, title: (on ? tr('aichat.clickToRemoveLabel', { label: d.label }) : tr('aichat.clickToAddLabel', { label: d.label })),
              onClick: () => {
                const now = thread.include[d.key] !== false
                thread.include[d.key] = !now
                btn.classList.toggle('on', !now)
                btn.classList.toggle('is-on', !now)
                btn.setAttribute('aria-pressed', String(!now))
                btn.title = !now ? tr('aichat.clickToRemoveLabel', { label: d.label }) : tr('aichat.clickToAddLabel', { label: d.label })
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
          dataset: { aiInclude: 'body', aiDrawerInc: 'body' }, title: on ? tr('aichat.clickRemoveManuscriptBody') : tr('aichat.clickAddManuscriptBody'),
          onClick: () => {
            const now = thread.include.body !== false
            thread.include.body = !now
            btn.classList.toggle('on', !now)
            btn.classList.toggle('is-on', !now)
            btn.setAttribute('aria-pressed', String(!now))
            btn.title = !now ? tr('aichat.clickRemoveManuscriptBody') : tr('aichat.clickAddManuscriptBody')
            if (thread.messages.length) aiPersistThread(aiProjectId(), info.key, thread)
          },
        }, h('span', null, tr('aichat.manuscriptBody')), h('span', { class: 'wd-ai-chip-n' }, tr('awsp.objKindFull')))
        wrap.appendChild(h('div', { class: 'wd-ai-context', role: 'group', 'aria-label': tr('aichat.contextThisRequest') },
          h('span', { class: 'wd-ai-context-label' }, tr('aichat.referencesThisRequest')), btn))
      } else if (info.mode === 'notes') {
        wrap.appendChild(h('div', { class: 'wd-ai-context is-notes' },
          h('span', { class: 'wd-ai-context-label' }, ic('search', 11)),
          h('span', null, tr('aichat.autoRetrieveScopeNotice', { scope: aiNoteScopeCountText() })),
        ))
      }

      // ④ 快捷任务（预填不发送；带 action 的虚线按钮打开既有结构化流程）
      const tasks = aiDrawerQuickTasks(info)
      const taskNodes = tasks.map(q => h('button', {
        class: 'wd-ai-quick wd-ai-quick-task' + (q.action ? ' is-action' : ''), type: 'button', dataset: { aiTask: q.label },
        title: q.action ? tr('aichat.openStructuredFlowResultsNeed') : tr('aichat.prefillInputBox'),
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
          ? tr('aichat.answerBasedCurrentMaterialsNotes')
          : info.mode === 'outline'
            ? tr('aichat.useOutlineSectionPlansLinked')
            : info.mode === 'notes'
              ? tr('aichat.searchNotesAnnotationsOnlyAnswers')
              : info.mode === 'chapter'
                ? tr('aichat.includesSectionBodyPlanReferences')
                : tr('aichat.readThroughManuscriptCheckStructure')
        const emptyTitle = info.mode === 'chapter' ? (surfaceMode === 'dock' ? tr('aichat.askAboutThisSection') : info.label) : info.mode === 'notes' ? tr('aichat.askMyNotes') : info.label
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
        chapter: tr('aichat.askThisSectionEnterSend'),
        notes: tr('aichat.askYourNotesEnterSend'),
        outline: tr('aichat.askAboutOutlinePlansEnter'),
        library: tr('aichat.askAboutMaterialsNotesEnter'),
        body: tr('aichat.askAboutManuscriptEnterSend'),
      }
      const input = h('textarea', {
        class: 'wd-ai-input', rows: surfaceMode === 'drawer' ? '3' : '2', value: thread.draftText || '',
        placeholder: placeholderByMode[info.mode] || tr('aichat.askAIEnterSend'),
        'aria-label': info.mode === 'notes' ? tr('aichat.askMyNotes') : tr('aichat.askThisSection'),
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
        title: thread.streaming ? tr('aiw.stopGenerating') : tr('aichat.sendEnter'),
        onClick: () => { if (thread.streaming) aiStopThread(thread); else aiAssistantSend(info) },
      }, thread.streaming ? ic('stop', 11) : null, thread.streaming ? tr('editor.stop') : tr('awsp.send'))
      const clearBtn = thread.messages.length
        ? h('button', {
            class: 'wd-iconbtn wd-ai-clear', type: 'button', title: surfaceMode === 'drawer' ? tr('aichat.clearCurrentChat') : tr('aichat.clearChatStartOver'), 'aria-label': tr('aichat.clearChat'),
            onClick: async () => {
              const ok = await confirmDialog({
                title: tr('aichat.clearCurrentChat2'),
                message: tr('aichat.thisChatSQSources'),
                confirmText: tr('aichat.clearDelete'), cancelText: tr('common.cancel'), danger: true,
              })
              if (!ok) return
              if (thread.streaming) aiStopThread(thread)
              thread.messages = []; thread.sources = []; thread.error = ''; thread.draftText = ''
              aiPersistThread(aiProjectId(), info.key, thread)
              aiRepaintSurface(surfaceMode)
            },
          }, ic('trash', 13))
        : null
      const hintText = thread.streaming ? tr('lib.detail.generating')
        : info.mode === 'notes' ? tr('aichat.searchOnlyYourNotes')
          : info.mode === 'chapter' ? (surfaceMode === 'drawer' ? tr('aichat.referenceOnlyNeverWritesBody') : tr('aichat.referenceOnlyChangesGoRevision'))
            : tr('aichat.referenceOnlyNeverWritesBody')
      const hintWithHistory = hintText + (thread.streaming || appPref('aiRetainChats', true) === false ? '' : tr('aichat.chatHistoryIsSavedProject'))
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
      if (!picks.length) { toast(tr('aichat.noSavedAnswerYet'), 'warn'); return }
      const now = new Date()
      const pad = n => String(n).padStart(2, '0')
      const stamp = `${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`
      const title = buildAssistantDrawerNoteTitle(info, stamp)
      const content = formatAssistantDrawerNoteContent(picks)
      const contextRefs = buildAssistantDrawerNoteContextRefs(info, S.data.project.id)
      const pid = S.data.project.id
      // 另存为笔记不要求当前配置了模型（重启后默认模型可能失效 / 为空），取模型名要先判空，不能直接读 S.ui.model.provider
      const savedModelName = S.ui.model && S.ui.model.model ? `${S.ui.model.provider || ''}/${S.ui.model.model}` : ''
      const payload = {
        title, content, kind: 'ai-chat', tags: [AI_CHAT_NOTE_TAG],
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
                linkedTitle = String(hit.node.title || '').trim() || tr('lib.material.untitledSection')
                scheduleSave()
                await flushSave()
                if (!sameProject()) return note
              } else linkedTitle = String(hit.node.title || '').trim() || tr('lib.material.untitledSection')
            }
          } catch { /* 关联失败不影响笔记已保存 */ }
        }
        toast(linkedTitle ? tr('aichat.savedAsAiChatNoteLinked', { title: linkedTitle }) : tr('aichat.savedAsAIChatNote'))
        try { { refreshRegion('lib'); refreshRegion('materials'); refreshRegion('outline') } } catch { /* ignore */ }
        try { refreshChapterView() } catch { /* ignore */ }
        return note
      }).catch(err => {
        if (sameProject()) toast(tr('review.saveFailed') + (err && err.message ? err.message : tr('settings.unknownError')), 'err')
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
            title: tr('aichat.saveThisWholeQAs'),
            onClick: () => aiDrawerSaveNote(info, thread, -1),
          }, ic('note', 12), tr('aichat.saveAsNote'))
        : null
      const head = h('div', { class: 'wd-ai-drawer-head' },
        h('div', { class: 'wd-ai-drawer-title' }, h('span', { class: 'wd-ai-drawer-mark' }, ic('spark', 15)), h('span', null, tr('shell.assistantShort'))),
        h('span', { class: 'wd-ai-drawer-scope', title: tr('aichat.currentContextScope') }, info.label),
        h('span', { class: 'grow' }),
        h('button', {
          class: 'wd-iconbtn', type: 'button', title: tr('aichat.aiSettingsDefaultModelTone'), 'aria-label': tr('aichat.aiSettings'),
          onClick: () => { closeAiDrawer(); openSettingsPanel('assistant') },
        }, ic('settings', 14)),
        h('button', { class: 'wd-iconbtn', type: 'button', title: tr('lib.detail.closeEsc'), 'aria-label': tr('aichat.closeAIAssistant'), dataset: { aiDrawerClose: '1' }, onClick: () => closeAiDrawer() }, ic('close', 14)),
      )
      const canAttach = (info.mode === 'chapter' || info.mode === 'outline') && info.chapterId
      const attachCb = canAttach
        ? h('label', { class: 'wd-ai-attach', title: tr('aichat.saveAsNoteLinkCurrent') },
            h('input', { type: 'checkbox', checked: !!S.transient.aiDrawer.attachChapter, dataset: { aiAttachChapter: '1' }, onChange: e => { S.transient.aiDrawer.attachChapter = !!e.target.checked } }),
            tr('aichat.alsoLinkToChapterLabel', { title: info.chapterNode ? (info.chapterNode.title || tr('lib.material.untitledSection')) : tr('aichat.thisChapterFallback') }))
        : null
      const body = h('div', { class: 'wd-ai-drawer-body' },
        head,
        renderAiConversation(info, 'drawer', { extraTools: [saveAllBtn, attachCb].filter(Boolean) }),
      )
      wrap.appendChild(h('div', { class: 'wd-ai-drawer-backdrop', onClick: () => closeAiDrawer() }))
      wrap.appendChild(h('aside', { class: 'wd-ai-drawer', role: 'dialog', 'aria-label': tr('shell.assistantShort') }, body))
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
