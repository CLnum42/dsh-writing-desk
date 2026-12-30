/* ───────────── 阶段 C：助手侧边对话（停靠右栏 / 窄窗覆盖层共用 19z6） ───────────── */

/** 侧栏是否以覆盖层形态呈现（窄窗 / 专注）。停靠形态进入主布局右槽，覆盖层带遮罩。 */
function assistantDockSideOverlay() {
  return !assistantV2DockedRail()
}

/** 打开侧栏后把焦点放到输入框（不滚动正文）。 */
function assistantDockFocusInput() {
  setTimeout(() => {
    try {
      const st = assistantV2State
      if (!st.open || S.ui.assistantFull) return
      const inp = rootEl && rootEl.querySelector('.wd-aw-side [data-aw-input]')
      if (inp) { try { inp.focus({ preventScroll: true }) } catch { inp.focus() } }
    } catch { /* ignore */ }
  }, 30)
}

/** 用户主动关闭侧栏（关闭按钮 / Esc / 顶栏再次点击）：侧栏内未发送的附件清掉，焦点交回打开前的位置。 */
function assistantDockCloseUser() {
  const trig = assistantV2State.openTriggerEl
  closeAssistantV2()
  setTimeout(() => {
    try {
      if (trig && typeof trig.focus === 'function' && trig.isConnected !== false) { trig.focus({ preventScroll: true }); return }
      if (typeof assistantStudioReturnFocus === 'function') assistantStudioReturnFocus()
    } catch { /* ignore */ }
  }, 20)
}

/** 侧栏头部「全屏」按钮：进入全屏工作台，并把「关闭 / Esc 回侧栏」记在 returnToDock 上。 */
function assistantDockToStudio() {
  if (!assistantV2Enabled() || !S.data.project) return
  return assistantStudioOpen(null, { fromDock: true })
}

/** 侧栏「重试」：只重新拉工作区与约定，不清掉已挂的选区附件。 */
async function assistantDockRetryWorkspace() {
  const pid = S.data.project && S.data.project.id
  if (!pid) return
  assistantV2State.error = ''
  assistantV2State.loading = true
  render()
  await assistantV2FetchWorkspace(pid)
  if (S.data.project && S.data.project.id === pid && assistantV2Enabled()) await assistantV2FetchMemory(pid)
  if (!S.data.project || S.data.project.id !== pid) return
  if (assistantV2State.workspace) assistantV2EnsureObject()
  render()
  assistantDockFocusInput()
}

/** 侧栏上下文行：写作上下文下拉 + 一键「用当前」+ 记忆 chip（无活动会话时只改本地选择，不提前建空会话）。 */
function assistantDockContextBar(session, object) {
  const objectOptions = assistantV2ObjectOptions()
  const objectSel = h('select', {
    class: 'wd-aw-select wd-aw-object-select', 'aria-label': tr('awsp.thisTurnSObject2'), title: tr('awsp.thisTurnSObjectWriting'),
    dataset: { awObjectSelect: '1' },
    disabled: !!assistantV2State.busy,
    onChange: e => {
      const picked = objectOptions.find(o => o.value === e.currentTarget.value)
      if (!picked) return
      assistantV2State.object = picked.object
      assistantV2State.notice = ''
      render()
      if (session && typeof assistantV2PatchSessionObject === 'function') assistantV2PatchSessionObject(picked.object)
    },
  })
  for (const o of objectOptions) objectSel.appendChild(h('option', { value: o.value }, o.label))
  objectSel.value = assistantV2ObjectValue(object)
  const defObj = assistantV2DefaultObject()
  const followBtn = defObj && assistantV2ObjectValue(defObj) !== assistantV2ObjectValue(object)
    ? h('button', {
        class: 'wd-iconbtn wd-aw-object-follow', type: 'button', dataset: { awObjectFollow: '1' },
        title: tr('awsp.useCurrentObjectDefaultTitle', { label: assistantV2ObjectLabel(defObj) }),
        'aria-label': tr('awsp.useCurrentSetThisTurn'),
        onClick: () => {
          assistantV2State.object = defObj
          assistantV2State.notice = ''
          render()
          if (session && typeof assistantV2PatchSessionObject === 'function') assistantV2PatchSessionObject(defObj)
        },
      }, ic('check', 13))
    : null
  return h('div', { class: 'wd-aw-object-bar wd-aw-side-ctx', dataset: { awDockCtx: '1' } },
    h('span', { class: 'wd-aw-kicker' }, tr('awsp.writing')),
    objectSel,
    followBtn,
    h('span', { class: 'grow' }),
    assistantV2MemoryChip(),
  )
}

/** 侧栏消息区：空态 / 消息 / 成果卡 / 流式占位（点引用卡片仍在侧栏就地打开卡片栈）。 */
function assistantDockMessageArea(session, ws) {
  const st = assistantV2State
  const list = h('div', { class: 'wd-aw-list wd-aw-side-list', dataset: { awList: '1' } })
  const refsRow = session ? assistantV2RefsRow(session) : null
  if (refsRow) list.appendChild(refsRow)
  const msgs = session && Array.isArray(session.messages) ? session.messages : []
  if (!session || !msgs.length) {
    const hasAtt = Array.isArray(st.attachments) && st.attachments.length > 0
    list.appendChild(h('div', { class: 'wd-aw-empty wd-aw-side-empty', dataset: { awDockEmpty: '1' } },
      h('div', { class: 'wd-aw-empty-t' }, ic('spark', 14), ' ', tr('shell.assistantLabel')),
      h('div', { class: 'wd-aw-empty-s' }, hasAtt ? tr('awsp.dockEmptySelectionAttached') : tr('awsp.dockEmptyGuide')),
      h('div', { class: 'wd-aw-suggests' }, ...assistantV2SuggestionButtons()),
      h('div', { class: 'wd-aw-empty-hint' }, tr('awsp.dockEmptyContextHint')),
    ))
  } else {
    let turnRefs = []
    for (const m of msgs) {
      if (m && m.role === 'user') turnRefs = Array.isArray(m.refs) ? m.refs : []
      const ownRefs = m && m.role === 'assistant' && Array.isArray(m.refs) && m.refs.length ? m.refs : turnRefs
      list.appendChild(assistantV2RenderMessage(m, ownRefs))
    }
  }
  if (session) {
    const arts = (ws.artifacts || []).filter(a => a.sessionId === session.id).sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))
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
  list.appendChild(h('button', {
    class: 'wd-aw-st-jump' + (st.liveStick === false ? ' is-on' : ''), type: 'button', dataset: { awJumpLatest: '1' },
    title: st.busy === 'send' ? tr('awsp.backLatestContentBeingGenerated') : tr('awsp.backLatestAnswer'), 'aria-label': tr('awsp.jumpLatest'),
    onClick: () => assistantV2JumpToLatest(),
  }, tr('awsp.jumpLatest2')))
  return list
}

/** 侧栏主体（停靠 / 覆盖层共用）：头（标题 / 会话下拉 / 新对话 / 全屏 / 关闭）+ 上下文 + 消息 + 输入。 */
function assistantDockSideSheetNode() {
  const st = assistantV2State
  const ws = st.workspace
  const session = assistantV2ActiveSession()
  const object = assistantV2CurrentObject()
  const canSwitch = !!ws && !st.busy && !st.loading
  let sessionSel = null
  if (ws && Array.isArray(ws.sessions) && ws.sessions.length) {
    sessionSel = h('select', {
      class: 'wd-aw-select wd-aw-session-select', 'aria-label': tr('awsp.switchAssistantChat'), dataset: { awSessionSelect: '1' },
      disabled: !canSwitch,
      onChange: e => { if (assistantV2State.busy || assistantV2State.loading) return; assistantV2SetActiveSession(e.currentTarget.value) },
    })
    for (const s of ws.sessions) sessionSel.appendChild(h('option', { value: s.id }, tr('awsp.sessionOptionLabel', { title: s.title || tr('awsp.newChatDefaultLabel'), n: (s.messages || []).length })))
    sessionSel.value = ws.activeSessionId || ''
  }
  const head = h('div', { class: 'wd-aw-head wd-aw-side-head', dataset: { awDockHead: '1' } },
    h('div', { class: 'wd-aw-title' }, ic('spark', 15), h('span', null, tr('shell.assistantLabel'))),
    sessionSel,
    h('div', { class: 'wd-aw-head-actions' },
      h('button', {
        class: 'wd-iconbtn wd-aw-side-new', type: 'button', title: tr('awsp.newChat'), 'aria-label': tr('awsp.newChat'),
        dataset: { awNew: '1' }, disabled: !canSwitch, onClick: () => assistantV2NewSession(),
      }, ic('plus', 14)),
      h('button', {
        class: 'wd-iconbtn wd-aw-side-full', type: 'button', title: tr('awsp.openFullScreenAssistantWorkspace'),
        'aria-label': tr('awsp.openFullScreenAssistantWorkspace'), dataset: { awFull: '1' }, onClick: () => assistantDockToStudio(),
      }, ic('external', 14)),
      h('button', {
        class: 'wd-iconbtn wd-aw-close', type: 'button', title: tr('awsp.closeAssistantEsc'), 'aria-label': tr('awsp.closeAssistant'),
        dataset: { awClose: '1' }, onClick: () => assistantDockCloseUser(),
      }, ic('close', 14)),
    ),
  )
  const body = [head]
  if (st.loading && !ws) body.push(h('div', { class: 'wd-aw-state' }, tr('awsp.loadingAssistantWorkspace')))
  else if (st.error && !ws) body.push(h('div', { class: 'wd-aw-state is-error' },
    h('div', null, tr('awsp.failedReadAssistantWorkspace') + (st.error)),
    h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { awDockRetry: '1' }, onClick: () => { void assistantDockRetryWorkspace() } }, tr('ai.retry')),
  ))
  else if (!ws) body.push(h('div', { class: 'wd-aw-state' }, tr('awsp.assistantWorkspaceIsNotLoaded')))
  else if (!session && st.busy) {
    body.push(h('div', { class: 'wd-aw-state wd-aw-state-empty', dataset: { awBusyFirst: '1' } },
      h('div', { class: 'wd-aw-empty-t', role: 'status' }, assistantV2BusyText() || tr('awsp.assistantIsWorking')),
      h('div', { class: 'wd-aw-empty-s' }, tr('awsp.resultCardWillAppearHere')),
    ))
  } else {
    body.push(assistantDockContextBar(session, object))
    if (st.busy && st.busy !== 'send' && st.busy !== 'session') {
      body.push(h('div', { class: 'wd-aw-busy', role: 'status' }, ic('refresh', 12), assistantV2BusyText()))
    }
    body.push(assistantDockMessageArea(session, ws))
    if (st.notice) body.push(h('div', { class: 'wd-aw-notice' }, st.notice))
    if (st.error) body.push(h('div', { class: 'wd-aw-error' }, st.error))
    const composer = assistantStudioComposer(session, object)
    composer.classList.add('wd-aw-side-composer')
    const sideTaskBtn = assistantV2TaskMenuButton(session, object)
    const sideFootLeft = composer.querySelector('.wd-aw-st-composer-left')
    if (sideTaskBtn && sideFootLeft) sideFootLeft.insertBefore(sideTaskBtn, sideFootLeft.firstChild)
    body.push(composer)
  }
  const overlayForm = assistantDockSideOverlay()
  const resizeHandle = overlayForm ? h('div', {
    class: 'wd-aw-resize', role: 'separator', 'aria-orientation': 'vertical', 'aria-label': tr('awsp.dragResizeAssistantPanel'),
    title: tr('awsp.dragResizeDoubleClickReset'), tabindex: '0', dataset: { awResize: '1' },
    onPointerdown: e => startAiOverlayResize(e),
    onDblclick: () => { applyAiOverlayWidth(resizeHandle, ASSISTANT_PANE_LIMITS.def) },
    onKeydown: e => onAiOverlayHandleKey(e, resizeHandle),
  }) : null
  const sheetProps = {
    class: 'wd-aw-sheet wd-aw-side', role: 'dialog', 'aria-label': tr('awsp.assistantWorkspace'),
    'aria-modal': overlayForm ? 'true' : 'false', dataset: { awDockSide: '1' },
  }
  if (overlayForm) {
    sheetProps.tabindex = '-1'
    sheetProps.style = { width: aiOverlayWidthPx() + 'px' }
  }
  return h('div', sheetProps, resizeHandle, ...body)
}

/** 后台回答收尾时只更新顶栏助手按钮的忙碌标记，不整窗重绘。 */
function assistantV2SyncBusyChrome() {
  try {
    let btn = document.querySelector ? document.querySelector('[data-ai-global-btn]') : null
    if (!btn && typeof rootEl !== 'undefined' && rootEl && rootEl.querySelector) btn = rootEl.querySelector('[data-ai-global-btn]')
    if (!btn) return
    const busy = !!assistantV2State.busy && !S.ui.assistantFull
    if (btn.classList) btn.classList.toggle('is-busy', busy)
    if (btn.dataset) btn.dataset.aiBusy = busy ? '1' : '0'
  } catch { /* ignore */ }
}
