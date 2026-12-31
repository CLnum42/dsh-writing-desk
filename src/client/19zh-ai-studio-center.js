/* ───────────────────────── 19zh：全屏工作台中栏（对话流 + 输入框） ─────────────────────────
     * 中栏 = 纸面：回答直接排在纸面上，不再包气泡；引用 chip、成果卡、写回确认沿用 19z 的组件。
     * 流式绘制沿用 assistantV2PaintLive（全局查询 .wd-aw-live-text / .wd-aw-list）；全屏时 19a/19n1/19r1/19e
     * 都不渲染工作区，页面里只有这一处消息列表，避免与右栏停靠同时命中。 */

    /** 中栏顶部：会话标题 + 参照位置（自动带入，不算来源；只有笔记对象会顺带加入来源）+ 缩小到侧栏。 */
    function assistantStudioCenterHead(session, object) {
      const objectOptions = assistantV2ObjectOptions()
      const objectSel = h('select', {
        class: 'wd-aw-select wd-aw-object-select', 'aria-label': tr('awsp.writingContext'), title: tr('awsp.writingContextAssistantReadsIt'),
        dataset: { awObjectSelect: '1', awQuickScope: '1' },
        onChange: e => {
          const picked = objectOptions.find(o => o.value === e.currentTarget.value)
          if (picked) assistantStudioSetQuickObject(picked.object)
        },
      })
      for (const o of objectOptions) objectSel.appendChild(h('option', { value: o.value }, o.label))
      objectSel.value = assistantV2ObjectValue(object)
      const defObj = assistantV2DefaultObject()
      const followBtn = defObj && assistantV2ObjectValue(defObj) !== assistantV2ObjectValue(object)
        ? h('button', {
            class: 'wd-iconbtn wd-aw-object-follow', type: 'button', dataset: { awObjectFollow: '1' },
            title: tr('awsp.useCurrentWritingDefaultTitle', { label: assistantV2ObjectLabel(defObj) }), 'aria-label': tr('awsp.useCurrentSetWritingContext'),
            onClick: () => assistantStudioSetQuickObject(defObj),
          }, ic('check', 13))
        : null
      const co = assistantSessionContextOptions(session)
      objectSel.disabled = !co.writing
      if (!co.writing) objectSel.title = tr('awsp.writingBodyIsolatedAssistantCannot')
      // 下拉永远占同一个位置（关闭时只是禁用 + 后缀「已隔离」），开关本身只在输入框下方说一次，避免同一件事说两遍、也不让下拉左右跳
      return h('div', { class: 'wd-aw-st-midhead' },
        h('div', { class: 'wd-aw-st-midtitle', title: String(session && session.title || tr('lib.material.newChat')) }, String(session && session.title || tr('lib.material.newChat'))),
        h('div', { class: 'wd-aw-st-midtools' },
          objectSel,
          co.writing ? followBtn : h('span', { class: 'wd-aw-ctx-off', dataset: { awCtxOff: '1' }, title: tr('awsp.writingBodySwitchIsOff') }, tr('awsp.isolated')),
          buildAiModelSelect('wd-select-sm wd-aw-st-model-select', { awStudioModel: '1' }, () => {}),
          h('button', {
            class: 'wd-iconbtn wd-aw-st-collapse', type: 'button', title: tr('awsp.collapseToSidePanel'), 'aria-label': tr('awsp.collapseToSidePanel'),
            dataset: { awCollapseDock: '1' }, onClick: () => assistantStudioCollapseToDock(),
          }, ic('collapseSide', 14)),
        ),
      )
    }

    /** 对话消息列表的内容签名：侧栏 ↔ 全屏切换时用来判断 DOM 能否原样复用（消息、引用、轨迹、成果卡、流式状态或语言变了就重建）。 */
    function assistantV2ChatListSig(session, ws) {
      const st = assistantV2State
      let h = 2166136261
      const mix = v => {
        const s = String(v == null ? '' : v)
        for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) }
        h ^= 31; h = Math.imul(h, 16777619)
      }
      const jmix = v => { try { mix(JSON.stringify(v == null ? null : v)) } catch { mix(String(v)) } }
      try { mix(getLocale()) } catch { /* ignore */ }
      mix(S.data.project && S.data.project.id)
      mix(session && session.id)
      const msgs = session && Array.isArray(session.messages) ? session.messages : []
      mix(msgs.length)
      for (const m of msgs) {
        if (!m) { mix('null'); continue }
        mix(m.id); mix(m.role); mix(m.content); mix(m.error); mix(m.origin); mix(m.editedAt); mix(m.at)
        mix(m.model && m.model.model)
        jmix(m.refs || []); jmix(m.trace || []); jmix(m.turn && m.turn.object ? m.turn.object : null)
      }
      const arts = (session && ws && Array.isArray(ws.artifacts) ? ws.artifacts : []).filter(a => a && a.sessionId === (session && session.id))
      jmix(arts)
      mix(st.expandedArtifactId)
      mix(st.busy)
      mix(st.streamingText)
      jmix(st.liveTrace || [])
      jmix(st.liveRefs || [])
      jmix(st.memories || [])
      mix(st.freshDraft ? '1' : '0')
      return String(h >>> 0)
    }

    /** 取出 render() 在换视图前暂存的对话列表 DOM；签名一致才复用，不匹配立刻丢掉。 */
    function assistantV2TakeChatListStash(session, ws) {
      const st = assistantV2State
      const stash = st && st.chatListStash
      if (!stash) return null
      st.chatListStash = null
      if (!stash.node || stash.sig !== assistantV2ChatListSig(session, ws)) return null
      return stash.node
    }

    /** 侧栏与全屏共用的对话列表：空态 / 消息 / 成果卡 / 流式占位 / 跳到最新。
     *  side=true 时多一条本轮参考摘要（refsRow）并套侧栏间距；消息节点与事件处理器完全同一套。 */
    function assistantV2ConversationListNode(session, ws, opts = {}) {
      const side = !!(opts && opts.side)
      const st = assistantV2State
      const msgs = session && Array.isArray(session.messages) ? session.messages : []
      let list = msgs.length ? assistantV2TakeChatListStash(session, ws) : null
      if (!list && st.chatListStash) st.chatListStash = null
      const refsRow = side && session ? assistantV2RefsRow(session) : null
      if (list) {
        list.className = 'wd-aw-list ' + (side ? 'wd-aw-side-list' : 'wd-aw-st-list')
        let first = list.firstElementChild
        const hasRefs = !!(first && first.classList && first.classList.contains('wd-aw-refrow'))
        if (side) {
          if (refsRow && !hasRefs) list.insertBefore(refsRow, first || null)
        } else if (hasRefs) {
          list.removeChild(first)
        }
        return list
      }
      list = h('div', { class: 'wd-aw-list ' + (side ? 'wd-aw-side-list' : 'wd-aw-st-list'), dataset: { awList: '1' } })
      if (refsRow) list.appendChild(refsRow)
      if (!msgs.length) {
        if (side) {
          const hasAtt = Array.isArray(st.attachments) && st.attachments.length > 0
          list.appendChild(h('div', { class: 'wd-aw-empty wd-aw-side-empty', dataset: { awDockEmpty: '1' } },
            h('div', { class: 'wd-aw-empty-t' }, ic('spark', 14), ' ', tr('shell.assistantLabel')),
            h('div', { class: 'wd-aw-empty-s' }, hasAtt ? tr('awsp.dockEmptySelectionAttached') : tr('awsp.dockEmptyGuide')),
            h('div', { class: 'wd-aw-suggests' }, ...assistantV2SuggestionButtons()),
            h('div', { class: 'wd-aw-empty-hint' }, tr('awsp.dockEmptyContextHint')),
          ))
        } else {
          list.appendChild(h('div', { class: 'wd-aw-empty wd-aw-st-empty' },
            h('div', { class: 'wd-aw-empty-t' }, tr('awsp.startThisStepSMaterials')),
            h('div', { class: 'wd-aw-suggests' }, ...assistantV2SuggestionButtons()),
            h('div', { class: 'wd-aw-empty-hint' }, tr('awsp.assistantReadsOnlySourceNotes')),
          ))
        }
      } else {
        let turnRefs = []
        for (const m of msgs) {
          if (m && m.role === 'user') turnRefs = Array.isArray(m.refs) ? m.refs : []
          const ownRefs = m && m.role === 'assistant' && Array.isArray(m.refs) && m.refs.length ? m.refs : turnRefs
          list.appendChild(assistantV2RenderMessage(m, ownRefs))
        }
      }
      if (session) {
        const arts = (ws && Array.isArray(ws.artifacts) ? ws.artifacts : []).filter(a => a.sessionId === session.id).sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))
        if (arts.length) {
          list.appendChild(h('div', { class: 'wd-aw-section-title' }, tr('awsp.artifactFallback'), h('span', null, (tr('awsp.message', { v: (arts.length) })))))
          for (const a of arts) list.appendChild(assistantV2ArtifactCard(a))
        }
      }
      if (st.busy === 'send' || st.busy === 'read' || st.busy === 'digest' || st.busy === 'draft' || st.busy === 'relation') {
        const liveTitle = st.busy === 'digest' ? tr('awsp.organizingMaterials') : st.busy === 'draft' ? tr('awsp.drafting') : st.busy === 'relation' ? tr('awsp.runningLinkingAnalysis') : tr('awsp.generatingAnswer')
        const liveTraceNode = st.busy === 'send' && Array.isArray(st.liveTrace) && st.liveTrace.length
          ? assistantV2TraceNode(st.liveTrace, { live: true, refs: st.liveRefs })
          : null
        list.appendChild(h('div', { class: 'wd-aw-msg is-assistant is-live', dataset: { awLiveMsg: '1' } },
          liveTraceNode,
          h('div', { class: 'wd-aw-text wd-aw-md wd-aw-live-text', title: liveTitle }, st.streamingText || (liveTraceNode ? tr('awsp.readingMaterials') : tr('awsp.organizingAnswer'))),
        ))
      }
      // 用户上滚看历史时给一个「跳到最新」：不抢滚动，但一键能回到生成中的那一行
      list.appendChild(h('button', {
        class: 'wd-aw-st-jump' + (st.liveStick === false ? ' is-on' : ''), type: 'button', dataset: { awJumpLatest: '1' },
        title: st.busy === 'send' ? tr('awsp.backLatestContentBeingGenerated') : tr('awsp.backLatestAnswer'), 'aria-label': tr('awsp.jumpLatest'),
        onClick: () => assistantV2JumpToLatest(),
      }, tr('awsp.jumpLatest2')))
      return list
    }

    /** 全屏中栏消息列表。 */
    function assistantStudioMessageList(session, ws) {
      return assistantV2ConversationListNode(session, ws, { side: false })
    }

    /** 点范围摘要：打开右栏（窄窗切到右栏）并回到范围段顶部。 */
    function assistantStudioRevealScope() {
      const s = S.ui.awStudio
      const hadCard = Array.isArray(s.cardStack) && s.cardStack.length > 0
      const changed = hadCard || s.right === false || (narrowStudioCols() && s.narrow !== 'right')
      if (hadCard) assistantCardClose()
      if (s.right === false) s.right = true
      if (narrowStudioCols()) s.narrow = 'right'
      if (changed) render()
      const scroll = () => {
        try { const led = document.querySelector('.wd-aw-led'); if (led) led.scrollTop = 0 } catch { /* ignore */ }
      }
      if (changed) setTimeout(scroll, 30); else scroll()
    }

    /** 输入框下方一行：左侧来源与上下文开关，右侧发送 / 停止。
     *  opts.compact 供侧栏使用：按钮收成 2 字短标签、单行排布，完整信息留在 title / aria-label。 */
    function assistantStudioComposerFoot(session, object, opts = {}) {
      const st = assistantV2State
      const compact = !!(opts && opts.compact)
      const busySend = st.busy === 'send' && st.controller
      const sourceBtn = assistantSourcePillNode(session, { className: 'wd-aw-st-source-pill', compact })
      const action = busySend
        ? h('button', {
            class: 'wd-btn wd-aw-send wd-aw-stop', type: 'button', dataset: { awStop: '1' }, title: tr('awsp.stopGeneratingKeepWhatHas'),
            onClick: () => assistantStudioStopGeneration(),
          }, ic('stop', 11), h('span', null, tr('editor.stop')))
        : h('button', {
            class: 'wd-btn wd-btn-primary wd-aw-send', type: 'button', dataset: { awSend: '1' }, title: tr('awsp.sendEnterSendShiftEnter'),
            disabled: !!(st.busy || st.loading), onClick: () => assistantV2Send(),
          }, ic('send', 13), h('span', null, st.busy ? (st.busy === 'prepare' ? tr('awsp.preparing') : st.busy === 'send' ? tr('lib.detail.generating') : tr('awsp.working')) : tr('awsp.send')))
      // 写作正文开启时在开关上带当前参照对象的短提示（章节标题 / 全稿 / 多节），让用户不展开来源面板也知道助手会读哪段
      const writingShort = !compact && assistantSessionContextOptions(session).writing && typeof assistantWritingContextLabel === 'function' ? String(assistantWritingContextLabel(object) || '') : ''
      const writingBase = compact ? tr('awsp.compactWritingBody') : tr('awsp.writingBody')
      const writingLabel = writingShort ? `${writingBase} · ${writingShort}` : writingBase
      const writingToggle = assistantStudioContextToggleNode(session, 'writing', writingLabel, tr('awsp.writingBodySwitchWhenAssistant'))
      const webToggle = assistantStudioContextToggleNode(session, 'webSearch', compact ? tr('awsp.compactWebSearch') : tr('awsp.webSearch'), tr('awsp.webSearchSwitchWhenAssistant'))
      return h('div', { class: 'wd-aw-st-composer-foot' },
        h('div', { class: 'wd-aw-st-composer-left' }, sourceBtn, writingToggle, webToggle),
        h('div', { class: 'wd-aw-st-composer-right' }, action),
      )
    }

    /** 停止生成：中断当前流；已生成的部分保留为回答并标注「已停止生成」。 */
    function assistantStudioStopGeneration() {
      const st = assistantV2State
      if (st.busy !== 'send' || !st.controller) return
      try { st.controller.abort() } catch { /* ignore */ }
    }

    function assistantStudioComposer(session, object, opts = {}) {
      const st = assistantV2State
      const input = h('textarea', {
        class: 'wd-aw-input', rows: '2', placeholder: tr('awsp.askAssistantTypePickSources2'),
        title: tr('awsp.enterSendShiftEnterNew'),
        value: st.draft || '', dataset: { awInput: '1', focusKey: 'aw-input' }, 'aria-label': tr('awsp.messageAssistant'),
        onInput: e => { st.draft = e.currentTarget.value; assistantV2AutoGrowInput(e.currentTarget) },
        onKeyDown: e => {
          if (assistantV2AtKeyOpensPicker(e, session)) return
          if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !e.defaultPrevented) { e.preventDefault(); assistantV2Send() }
        },
      })
      return h('div', { class: 'wd-aw-composer wd-aw-st-composer' }, assistantAttachmentChipsNode(), input, assistantStudioComposerFoot(session, object, opts))
    }

    /** 中栏整体：标题 / 进行中状态 / 消息 / 提示 / 错误 / 输入框。 */
    function assistantStudioCenter(session, ws, object) {
      const st = assistantV2State
      const col = h('section', { class: 'wd-aw-st-mid', dataset: { awCol: 'center' }, 'aria-label': tr('awsp.currentChat') })
      if (!ws) {
        col.appendChild(st.loading
          ? h('div', { class: 'wd-aw-state' }, tr('awsp.loadingAssistantWorkspace'))
          : (st.error
            ? h('div', { class: 'wd-aw-state is-error' },
                h('div', null, (tr('awsp.failedReadAssistantWorkspace') + (st.error))),
                h('button', { class: 'wd-btn wd-btn-sm', type: 'button', onClick: () => { assistantV2FetchWorkspace(S.data.project.id).then(() => render()) } }, tr('ai.retry')))
            : h('div', { class: 'wd-aw-state' }, tr('awsp.assistantWorkspaceIsNotLoaded'))))
        return col
      }
      if (!session && !st.freshDraft) {
        if (st.busy) {
          col.appendChild(h('div', { class: 'wd-aw-state wd-aw-state-empty', dataset: { awBusyFirst: '1' } },
            h('div', { class: 'wd-aw-empty-t', role: 'status' }, assistantV2BusyText() || tr('awsp.assistantIsWorking')),
            h('div', { class: 'wd-aw-empty-s' }, tr('awsp.resultCardWillAppearHere')),
          ))
          return col
        }
        col.appendChild(h('div', { class: 'wd-aw-state wd-aw-state-empty wd-aw-st-welcome' },
          h('div', { class: 'wd-aw-empty-t' }, ic('spark', 15), tr('awsp.writingAssistant')),
          h('div', { class: 'wd-aw-empty-s' }, tr('awsp.itIsResearchAssistantPresent')),
          h('div', { class: 'wd-aw-state-actions' },
            h('button', { class: 'wd-btn wd-btn-primary', type: 'button', dataset: { awNewFirst: '1' }, disabled: !!st.busy, onClick: () => assistantStudioNewSession() }, ic('plus', 12), tr('awsp.newChat3')),
          ),
        ))
        return col
      }
      const uiSession = session || (typeof assistantV2DraftSession === 'function' ? assistantV2DraftSession() : null)
      col.appendChild(assistantStudioCenterHead(uiSession, object))
      if (st.busy && st.busy !== 'send' && st.busy !== 'session') {
        col.appendChild(h('div', { class: 'wd-aw-busy', role: 'status' }, ic('refresh', 12), assistantV2BusyText()))
      }
      col.appendChild(assistantStudioMessageList(session, ws))
      if (st.notice) col.appendChild(h('div', { class: 'wd-aw-notice' }, st.notice))
      if (st.error) col.appendChild(h('div', { class: 'wd-aw-error' }, st.error))
      col.appendChild(assistantStudioComposer(uiSession, object))
      return col
    }

    /** 助手流式回答收集：delta 实时绘制、done 取最终文本 / 阅读申请 / 引用核验结果；作者点「停止」→ 保留已生成的片段（不是错误）。 */
    async function assistantV2CollectChatStream(pid, payload, st) {
      let gotDone = false
      let finalText = ''
      let needRequests = []
      let needQuestion = ''
      let invalidCitations = []
      let finalTrace = []
      let finalRefs = []
      let aborted = false
      let streamError = null
      const ctl = new AbortController()
      st.controller = ctl
      try {
        await streamAssistantChatRequest(pid, payload, ctl.signal, evt => {
          if (!evt || !evt.type) return
          // 只认自己这一路流：被清空 / 换项目 / 被新一轮发送顶掉后，迟到帧不得写进共享的 assistantV2State
          if (st.controller !== ctl || !assistantV2SameProject(pid)) return
          if (evt.type === 'delta') { st.streamingText += String(evt.text || ''); assistantV2PaintLive() }
          else if (evt.type === 'trace') {
            if (evt.event && evt.event.text) {
              st.liveTrace.push(evt.event)
              // 只更新过程块这一小块：整窗 render() 会把流式正文节点和滚动位置一起冲掉
              assistantV2PaintTraceLive()
            }
          } else if (evt.type === 'refs') {
            if (Array.isArray(evt.refs)) st.liveRefs = evt.refs
          } else if (evt.type === 'done') {
            gotDone = true
            finalText = evt.displayText != null ? String(evt.displayText) : String(evt.text || st.streamingText)
            needRequests = Array.isArray(evt.requests) ? evt.requests : []
            needQuestion = String(evt.requestQuestion || '')
            invalidCitations = Array.isArray(evt.invalidCitations) ? evt.invalidCitations.map(String) : []
            finalTrace = Array.isArray(evt.trace) ? evt.trace : (Array.isArray(st.liveTrace) ? st.liveTrace.slice() : [])
            finalRefs = Array.isArray(evt.sources) ? evt.sources : (Array.isArray(st.liveRefs) ? st.liveRefs.slice() : [])
          } else if (evt.type === 'error') {
            streamError = String(evt.message || tr('awsp.modelCallFailed'))
          } else if (evt.type === 'aborted') {
            aborted = true
          }
        })
      } catch (e) {
        if (ctl.signal.aborted) aborted = true
        else streamError = (e && e.message) || String(e)
      }
      if (ctl.signal.aborted) aborted = true
      if (st.controller === ctl) st.controller = null
      if (aborted) {
        const partial = String(st.streamingText || '').trim()
        return {
          finalText: partial || tr('awsp.generationStopped'), needRequests: [], needQuestion: '', invalidCitations: [],
          trace: Array.isArray(st.liveTrace) ? st.liveTrace.slice() : [], refs: Array.isArray(st.liveRefs) ? st.liveRefs.slice() : [], aborted: true,
        }
      }
      if (streamError) throw new Error(streamError)
      st.error = ''
      // 连接被中间层 / 网络异常切断时可能没有 error 帧也没有 done：不能把半截文字当成完整回答保存。
      if (!gotDone) throw new Error(tr('awsp.responseStreamWasInterruptedUnexpectedly'))
      return { finalText, needRequests, needQuestion, invalidCitations, trace: finalTrace, refs: finalRefs, aborted: false }
    }
