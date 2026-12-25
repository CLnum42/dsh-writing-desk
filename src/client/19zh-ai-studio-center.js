/* ───────────────────────── 19zh：全屏工作台中栏（对话流 + 输入框） ─────────────────────────
     * 中栏 = 纸面：回答直接排在纸面上，不再包气泡；引用 chip、成果卡、写回确认沿用 19z 的组件。
     * 流式绘制沿用 assistantV2PaintLive（全局查询 .wd-aw-live-text / .wd-aw-list）；全屏时 19a/19n1/19r1/19e
     * 都不渲染工作区，页面里只有这一处消息列表，避免与右栏停靠同时命中。 */

    /** 中栏顶部：会话标题 + 「在写」对象选择（与右栏停靠时的对象条同一套选项与口径）。 */
    function assistantStudioCenterHead(session, object) {
      const objectOptions = assistantV2ObjectOptions()
      const objectSel = h('select', {
        class: 'wd-aw-select wd-aw-object-select', 'aria-label': '本次对象', title: '本轮对象：决定助手回答时参照的写作范围',
        dataset: { awObjectSelect: '1' },
        onChange: e => {
          const picked = objectOptions.find(o => o.value === e.currentTarget.value)
          if (picked) { assistantV2State.object = picked.object; assistantV2State.notice = ''; render() }
        },
      })
      for (const o of objectOptions) objectSel.appendChild(h('option', { value: o.value }, o.label))
      objectSel.value = assistantV2ObjectValue(object)
      const defObj = assistantV2DefaultObject()
      const followBtn = defObj && assistantV2ObjectValue(defObj) !== assistantV2ObjectValue(object)
        ? h('button', {
            class: 'wd-iconbtn wd-aw-object-follow', type: 'button', dataset: { awObjectFollow: '1' },
            title: `用当前：把本轮对象设为当前步骤的默认（${assistantV2ObjectLabel(defObj)}）`, 'aria-label': '用当前（把本轮对象设为当前步骤的默认）',
            onClick: () => { assistantV2State.object = defObj; assistantV2State.notice = ''; render() },
          }, ic('check', 13))
        : null
      return h('div', { class: 'wd-aw-st-midhead' },
        h('div', { class: 'wd-aw-st-midtitle', title: String(session && session.title || '新对话') }, String(session && session.title || '新对话')),
        h('div', { class: 'wd-aw-st-midtools' },
          h('span', { class: 'wd-aw-kicker' }, '在写'),
          objectSel, followBtn,
        ),
      )
    }

    /** 中栏消息列表：空态 / 消息 / 成果卡 / 流式占位（不重复放回执细行，回执在右栏账本）。 */
    function assistantStudioMessageList(session, ws) {
      const st = assistantV2State
      const list = h('div', { class: 'wd-aw-list wd-aw-st-list', dataset: { awList: '1' }, 'data-scroll-key': 'aw-st-list' })
      const msgs = Array.isArray(session.messages) ? session.messages : []
      if (!msgs.length) {
        list.appendChild(h('div', { class: 'wd-aw-empty wd-aw-st-empty' },
          h('div', { class: 'wd-aw-empty-t' }, '从这一步的材料开始'),
          h('div', { class: 'wd-aw-suggests' }, ...assistantV2SuggestionButtons()),
          h('div', { class: 'wd-aw-empty-hint' }, '先按范围里的材料检索，只把采用的片段（最多 6 条）交给模型；没有命中就不调用模型。'),
        ))
      }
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
      if (st.busy === 'send' || st.busy === 'read' || st.busy === 'digest' || st.busy === 'draft' || st.busy === 'relation') {
        const liveTitle = st.busy === 'digest' ? '正在整理素材' : st.busy === 'draft' ? '正在起草' : st.busy === 'relation' ? '正在做关联分析' : '正在生成回答'
        list.appendChild(h('div', { class: 'wd-aw-msg is-assistant is-live', dataset: { awLiveMsg: '1' } },
          h('div', { class: 'wd-aw-text wd-aw-md wd-aw-live-text', title: liveTitle }, st.streamingText || '正在整理回答…'),
        ))
      }
      return list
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

    /** 全屏工作台的「✦ 任务 ▾」：把 P2 材料任务与本步骤任务收进同一个分组菜单。 */
    function assistantStudioTaskMenu(session, object) {
      const st = assistantV2State
      if (!session) return null
      const open = !!st.taskMenuOpen
      const busy = !!(st.busy || st.loading)
      const digestCount = assistantP2ScopeDigestItems(session).length
      const p2 = [
        {
          id: 'digest', label: digestCount ? `整理素材（${digestCount}）` : '整理素材',
          disabled: busy || !digestCount,
          title: digestCount ? '把范围里的素材分批整理成条目卡片与分组摘要（不改原文）' : '先在右侧「参考范围」里添加要整理的素材',
          onClick: () => assistantP2RunDigest(session),
        },
        {
          id: 'relation', label: '关联分析',
          disabled: busy,
          title: '把输入框里的问题做成关系表：只依据范围内素材，每行摘录逐字核对（不改正文）',
          onClick: () => assistantP2RunRelation(session),
        },
        {
          id: 'draft', label: '起草本节',
          disabled: busy,
          title: '读本节规划与链接材料，先出结构提案，再出初稿（不直接改正文）',
          onClick: () => assistantP2RunStructure(session),
        },
      ]
      const base = assistantV2TaskList(object)
      const taskBtn = t => h('button', {
        class: 'wd-aw-task' + (t.primary ? ' is-primary' : ''), type: 'button', role: 'menuitem',
        dataset: { awTask: t.id }, disabled: !!t.disabled || busy, title: t.title || '',
        onClick: () => { st.taskMenuOpen = false; if (typeof t.onClick === 'function') t.onClick() },
      }, t.label)
      const wrap = h('div', { class: 'wd-aw-taskmenu-wrap' },
        h('button', {
          class: 'wd-aw-tasktoggle' + (open ? ' is-open' : ''), type: 'button', dataset: { awTaskToggle: '1' },
          'aria-haspopup': 'menu', 'aria-expanded': open ? 'true' : 'false', title: '助手任务：用范围材料整理 / 分析 / 起草，或检查与审读',
          onClick: () => { st.taskMenuOpen = !st.taskMenuOpen; render() },
        }, ic('spark', 12), h('span', null, '任务'), h('span', { class: 'wd-aw-caret', 'aria-hidden': 'true' }, '▾')),
      )
      if (open) {
        wrap.appendChild(h('div', { class: 'wd-aw-taskmenu wd-aw-st-taskmenu', role: 'menu', 'aria-label': '助手任务', dataset: { awTasks: '1' } },
          h('div', { class: 'wd-aw-taskmenu-group' }, '用范围材料'),
          ...p2.map(taskBtn),
          base.length ? h('div', { class: 'wd-aw-taskmenu-sep' }) : null,
          base.length ? h('div', { class: 'wd-aw-taskmenu-group' }, '检查与规划') : null,
          ...base.map(taskBtn),
        ))
      }
      return wrap
    }

    /** 输入框下方一行：左侧范围 / 素材，右侧任务菜单 + 发送。 */
    function assistantStudioComposerFoot(session, object) {
      const st = assistantV2State
      const busySend = st.busy === 'send' && st.controller
      const addBtn = h('button', {
        class: 'wd-aw-st-addbtn', type: 'button', dataset: { awPickerOpen: '1' },
        title: '添加参考素材：当前相关 / 搜索 / 选段下钻（也可在输入框按 @）',
        onClick: e => { assistantPickerOpen(session, { anchor: e.currentTarget }) },
      }, ic('plus', 12), h('span', null, '添加素材'))
      const scopeBtn = h('button', {
        class: 'wd-aw-scope-chip', type: 'button', dataset: { awScopeChip: '1' },
        title: '查看 / 调整右侧「参考范围」：限定助手能看哪些材料',
        onClick: () => assistantStudioRevealScope(),
      }, ic('bookOpen', 12), h('span', null, assistantScopeSummary(session)))
      const action = busySend
        ? h('button', {
            class: 'wd-btn wd-aw-send wd-aw-stop', type: 'button', dataset: { awStop: '1' }, title: '停止生成（保留已经生成的部分）',
            onClick: () => assistantStudioStopGeneration(),
          }, '停止')
        : h('button', {
            class: 'wd-btn wd-btn-primary wd-aw-send', type: 'button', dataset: { awSend: '1' },
            disabled: !!(st.busy || st.loading), onClick: () => assistantV2Send(),
          }, st.busy ? (st.busy === 'retrieve' ? '查找中…' : st.busy === 'send' ? '生成中…' : '处理中…') : '发送')
      return h('div', { class: 'wd-aw-st-composer-foot' },
        h('div', { class: 'wd-aw-st-composer-left' }, addBtn, scopeBtn),
        h('div', { class: 'wd-aw-st-composer-right' }, assistantStudioTaskMenu(session, object), action),
      )
    }

    /** 停止生成：中断当前流；已生成的部分保留为回答并标注「已停止生成」。 */
    function assistantStudioStopGeneration() {
      const st = assistantV2State
      if (st.busy !== 'send' || !st.controller) return
      try { st.controller.abort() } catch { /* ignore */ }
    }

    function assistantStudioComposer(session, object) {
      const st = assistantV2State
      const input = h('textarea', {
        class: 'wd-aw-input', rows: '2', placeholder: '问助手…（Enter 发送 · Shift+Enter 换行 · 输入 @ 选素材）',
        title: 'Enter 发送 · Shift+Enter 换行 · @ 选素材',
        value: st.draft || '', dataset: { awInput: '1', focusKey: 'aw-input' }, 'aria-label': '给助手的消息',
        onInput: e => { st.draft = e.currentTarget.value; assistantV2AutoGrowInput(e.currentTarget) },
        onKeyDown: e => {
          if (assistantV2AtKeyOpensPicker(e, session)) return
          if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !e.defaultPrevented) { e.preventDefault(); assistantV2Send() }
        },
      })
      return h('div', { class: 'wd-aw-composer wd-aw-st-composer' }, assistantAttachmentChipsNode(), input, assistantStudioComposerFoot(session, object))
    }

    /** 中栏整体：标题 / 进行中状态 / 消息 / 提示 / 错误 / 输入框。 */
    function assistantStudioCenter(session, ws, object) {
      const st = assistantV2State
      const col = h('section', { class: 'wd-aw-st-mid', dataset: { awCol: 'center' }, 'aria-label': '当前对话' })
      if (!ws) {
        col.appendChild(st.loading
          ? h('div', { class: 'wd-aw-state' }, '正在读取助手工作区…')
          : (st.error
            ? h('div', { class: 'wd-aw-state is-error' },
                h('div', null, '读取助手工作区失败：' + st.error),
                h('button', { class: 'wd-btn wd-btn-sm', type: 'button', onClick: () => { assistantV2FetchWorkspace(S.data.project.id).then(() => render()) } }, '重试'))
            : h('div', { class: 'wd-aw-state' }, '助手工作区尚未加载。')))
        return col
      }
      if (!session) {
        if (st.busy) {
          col.appendChild(h('div', { class: 'wd-aw-state wd-aw-state-empty', dataset: { awBusyFirst: '1' } },
            h('div', { class: 'wd-aw-empty-t', role: 'status' }, assistantV2BusyText() || '助手正在处理…'),
            h('div', { class: 'wd-aw-empty-s' }, '任务完成后会在这里出现成果卡，不用再点一次。'),
          ))
          return col
        }
        col.appendChild(h('div', { class: 'wd-aw-state wd-aw-state-empty wd-aw-st-welcome' },
          h('div', { class: 'wd-aw-empty-t' }, ic('spark', 15), '写作助手'),
          h('div', { class: 'wd-aw-empty-s' }, '它是随写作全程在场的资料员：只依据你给的素材摘录与笔记回答并标出处，没查到就直说。先新建一个对话，或在左侧选一个已有对话继续。'),
          h('div', { class: 'wd-aw-state-actions' },
            h('button', { class: 'wd-btn wd-btn-primary', type: 'button', dataset: { awNewFirst: '1' }, disabled: !!st.busy, onClick: () => assistantStudioNewSession() }, ic('plus', 12), '新建对话'),
          ),
        ))
        return col
      }
      col.appendChild(assistantStudioCenterHead(session, object))
      if (st.busy && st.busy !== 'send' && st.busy !== 'session') {
        col.appendChild(h('div', { class: 'wd-aw-busy', role: 'status' }, ic('refresh', 12), assistantV2BusyText()))
      }
      col.appendChild(assistantStudioMessageList(session, ws))
      if (st.notice) col.appendChild(h('div', { class: 'wd-aw-notice' }, st.notice))
      if (st.error) col.appendChild(h('div', { class: 'wd-aw-error' }, st.error))
      col.appendChild(assistantStudioComposer(session, object))
      return col
    }

    /** 助手流式回答收集：delta 实时绘制、done 取最终文本 / 阅读申请 / 引用核验结果；作者点「停止」→ 保留已生成的片段（不是错误）。 */
    async function assistantV2CollectChatStream(pid, payload, st) {
      let gotDone = false
      let finalText = ''
      let needRequests = []
      let needQuestion = ''
      let invalidCitations = []
      let aborted = false
      let streamError = null
      const ctl = new AbortController()
      st.controller = ctl
      try {
        await streamAssistantChatRequest(pid, payload, ctl.signal, evt => {
          if (!evt || !evt.type) return
          if (evt.type === 'delta') { st.streamingText += String(evt.text || ''); assistantV2PaintLive() }
          else if (evt.type === 'done') {
            gotDone = true
            finalText = evt.displayText != null ? String(evt.displayText) : String(evt.text || st.streamingText)
            needRequests = Array.isArray(evt.requests) ? evt.requests : []
            needQuestion = String(evt.requestQuestion || '')
            invalidCitations = Array.isArray(evt.invalidCitations) ? evt.invalidCitations.map(String) : []
          } else if (evt.type === 'error') {
            streamError = String(evt.message || '模型调用失败')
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
        return { finalText: partial || '（已停止生成）', needRequests: [], needQuestion: '', invalidCitations: [], aborted: true }
      }
      if (streamError) throw new Error(streamError)
      st.error = ''
      if (!gotDone) { gotDone = true; finalText = st.streamingText || '（没有收到回答）' }
      return { finalText, needRequests, needQuestion, invalidCitations, aborted: false }
    }
