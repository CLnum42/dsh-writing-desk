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

/** 侧栏「重试」：只重新拉工作区，不清掉已挂的选区附件。 */
async function assistantDockRetryWorkspace() {
  const pid = S.data.project && S.data.project.id
  if (!pid) return
  assistantV2State.error = ''
  assistantV2State.loading = true
  render()
  await assistantV2FetchWorkspace(pid)
  if (!S.data.project || S.data.project.id !== pid) return
  if (assistantV2State.workspace) assistantV2EnsureObject()
  render()
  assistantDockFocusInput()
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

/** 侧栏主体（停靠 / 覆盖层共用）：头（标题 / 对话历史入口 / 新对话 / 全屏展开 / 关闭）+ 消息 + 输入。 */
function assistantDockSideSheetNode() {
  const st = assistantV2State
  const ws = st.workspace
  const session = assistantV2ActiveSession()
  const object = assistantV2CurrentObject()
  const canSwitch = !!ws && !st.busy && !st.loading
  const sessions = ws && Array.isArray(ws.sessions) ? ws.sessions : []
  const sessionTitle = session ? (String(session.title || '').trim() || tr('awsp.newChatDefaultLabel')) : tr('awsp.newChatDefaultLabel')
  const historyBtn = h('button', {
    class: 'wd-aw-history-btn' + (session ? '' : ' is-draft'), type: 'button',
    title: tr('awsp.switchAssistantChat'), 'aria-label': tr('awsp.switchAssistantChat'),
    dataset: { awHistoryToggle: '1' },
    disabled: !ws,
    onClick: () => assistantDockSidePageOpen('history'),
  },
    h('span', { class: 'wd-aw-history-btn-t' }, sessionTitle),
    ic('down', 12),
  )
  const head = h('div', { class: 'wd-aw-head wd-aw-side-head', dataset: { awDockHead: '1' } },
    h('div', { class: 'wd-aw-title' }, ic('spark', 15), h('span', null, tr('shell.assistantLabel'))),
    historyBtn,
    h('div', { class: 'wd-aw-head-actions' },
      h('button', {
        class: 'wd-iconbtn wd-aw-side-new', type: 'button', title: tr('awsp.newChat'), 'aria-label': tr('awsp.newChat'),
        dataset: { awNew: '1' }, disabled: !canSwitch, onClick: () => assistantV2NewSession(),
      }, ic('plus', 14)),
      h('button', {
        class: 'wd-iconbtn wd-aw-side-full', type: 'button', title: tr('awsp.openFullScreenAssistantWorkspace'),
        'aria-label': tr('awsp.openFullScreenAssistantWorkspace'), dataset: { awFull: '1' }, onClick: () => assistantDockToStudio(),
      }, ic('expand', 14)),
      h('button', {
        class: 'wd-iconbtn wd-aw-close', type: 'button', title: tr('awsp.closeAssistantEsc'), 'aria-label': tr('awsp.closeAssistant'),
        dataset: { awClose: '1' }, onClick: () => assistantDockCloseUser(),
      }, ic('close', 14)),
    ),
  )
  // 侧栏的对话历史 / 来源选择是右栏内部按需切换的页面（与全屏左栏 / 右栏同源），不是浮层或弹窗；
  // 对话页常驻，打开任一页面即替换当前右栏内容，返回后回到对话。
  const uiSession = session || (typeof assistantV2DraftSession === 'function' ? assistantV2DraftSession() : null)
  const page = ws ? assistantDockSidePage() : ''
  const body = []
  if (page === 'history') {
    body.push(assistantDockHistoryPage(ws))
  } else if (page === 'sources' && uiSession) {
    body.push(assistantStudioLedger(uiSession, { side: true, onBack: () => assistantDockSidePageOpen('') }))
  } else {
    body.push(head)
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
      if (st.busy && st.busy !== 'send' && st.busy !== 'session') {
        body.push(h('div', { class: 'wd-aw-busy', role: 'status' }, ic('refresh', 12), assistantV2BusyText()))
      }
      body.push(assistantDockMessageArea(session, ws))
      if (st.notice) body.push(h('div', { class: 'wd-aw-notice' }, st.notice))
      if (st.error) body.push(h('div', { class: 'wd-aw-error' }, st.error))
      // 新对话草稿用虚拟会话渲染输入区：一开始就能点来源与两个开关，改动先留在草稿里，首次发送才随建会话写入
      const composer = assistantStudioComposer(uiSession, object)
      composer.classList.add('wd-aw-side-composer')
      body.push(composer)
    }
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

/** 侧栏右栏当前内部页面：'' = 对话（常驻），'history' = 对话历史，'sources' = 来源选择。 */
function assistantDockSidePage() {
  const page = S.ui && S.ui.awStudio ? S.ui.awStudio.sidePage : ''
  return page === 'history' || page === 'sources' ? page : ''
}

/** 切换侧栏右栏内部页面：只在右栏容器内替换内容，不新建浮层 / 弹窗；关闭页面即回到对话。 */
function assistantDockSidePageOpen(page) {
  const ui = S.ui && S.ui.awStudio
  if (!ui) return
  const next = page === 'history' || page === 'sources' ? page : ''
  const changed = ui.sidePage !== next
  ui.sidePage = next
  const st = assistantV2State
  if (changed && st && st.open && !S.ui.assistantFull && typeof render === 'function') render()
  if (next) {
    try {
      setTimeout(() => {
        const sel = next === 'history' ? '.wd-aw-side-history [data-aw-history-search]' : '.wd-aw-side-sources [data-aw-source-search]'
        const el = rootEl && rootEl.querySelector ? rootEl.querySelector(sel) : null
        if (el && typeof el.focus === 'function') el.focus()
      }, 30)
    } catch { /* ignore */ }
  } else if (st && st.open && !S.ui.assistantFull && typeof assistantDockFocusInput === 'function') {
    assistantDockFocusInput()
  }
}

/** 历史页点某条会话：先关掉历史页，再按既有切换流程回到对话（生成中保持历史页并提示）。 */
function assistantDockSidePickSession(sid) {
  const st = assistantV2State
  if (!sid || !st.workspace) return
  if (st.busy || st.loading) { toast(tr('awsp.assistantIsBusyWaitIt'), 'warn'); return }
  S.ui.awStudio.sidePage = ''
  assistantStudioPickSession(sid)
  if (typeof render === 'function') render()
}

/** 侧栏右栏「对话历史」页：与全屏左栏同一套会话行 / 菜单 / 搜索，外部只多一个返回对话按钮。 */
function assistantDockHistoryPage(ws) {
  const st = assistantV2State
  const ui = S.ui.awStudio
  if (typeof ui.sideHistoryQuery !== 'string') ui.sideHistoryQuery = ''
  const sorted = [...((ws && ws.sessions) || [])].sort((a, b) => String(b && b.updatedAt || '').localeCompare(String(a && a.updatedAt || '')) || String(b && b.id || '').localeCompare(String(a && a.id || '')))
  const activeId = st.freshDraft ? '' : (ws && ws.activeSessionId)
  const qIn = h('input', {
    class: 'wd-input wd-aw-st-search', type: 'search', value: ui.sideHistoryQuery,
    placeholder: tr('awsp.searchChatTitle'), 'aria-label': tr('awsp.searchChatTitle2'),
    dataset: { awHistorySearch: '1', focusKey: 'aw-side-history-search' }, autocomplete: 'off',
  })
  const listBox = h('div', { class: 'wd-aw-st-sesslist', dataset: { awHistoryList: '1' }, 'data-scroll-key': 'aw-side-history' })
  const countEl = h('span', { class: 'wd-aw-st-count', dataset: { awHistoryCount: '1' } }, String(sorted.length))
  const paint = () => {
    const q = String(qIn.value || '').trim().toLowerCase()
    const rows = sorted.filter(s => {
      if (!q) return true
      const title = String(s && s.title || tr('lib.material.newChat')).toLowerCase()
      const preview = String(assistantSessionPreview(s) || '').toLowerCase()
      return title.includes(q) || preview.includes(q)
    })
    listBox.replaceChildren()
    if (!rows.length) {
      listBox.appendChild(h('div', { class: 'wd-aw-led-hint' }, q ? tr('awsp.noMatchingChats') : tr('awsp.noChatsYetClickNew')))
      return
    }
    let lastGroup = ''
    for (const s of rows) {
      if (!q) {
        const gl = assistantSessionGroupLabel(s.updatedAt)
        if (gl !== lastGroup) { listBox.appendChild(h('div', { class: 'wd-aw-st-grouphead' }, gl)); lastGroup = gl }
      }
      listBox.appendChild(assistantStudioSessionRow(s, s.id === activeId, { onPick: assistantDockSidePickSession }))
    }
  }
  qIn.addEventListener('input', paint)
  paint()
  return h('section', { class: 'wd-aw-side-page wd-aw-side-history', dataset: { awSidePage: 'history' }, 'aria-label': tr('awsp.historyTitle') },
    h('div', { class: 'wd-aw-st-left wd-aw-side-historycol' },
      h('div', { class: 'wd-aw-st-lefthead' },
        h('button', {
          class: 'wd-iconbtn wd-aw-side-back', type: 'button', title: tr('awsp.sidePageBack'), 'aria-label': tr('awsp.sidePageBack'),
          dataset: { awSidePageBack: '1' }, onClick: () => assistantDockSidePageOpen(''),
        }, ic('left', 14)),
        h('span', { class: 'wd-aw-st-lefttitle' }, tr('awsp.historyTitle'), countEl)),
      h('button', {
        class: 'wd-btn wd-btn-primary wd-aw-st-new', type: 'button', dataset: { awHistoryNew: '1' }, disabled: !ws || !!st.busy || st.loading,
        title: tr('awsp.newChatInheritsCurrentSources'),
        onClick: () => {
          if (!ws || st.busy || st.loading) return
          S.ui.awStudio.sidePage = ''
          if (typeof assistantV2NewSession === 'function') void assistantV2NewSession()
        },
      }, ic('plus', 14), h('span', null, tr('lib.material.newChat'))),
      h('div', { class: 'wd-aw-st-searchwrap' }, h('span', { class: 'wd-aw-st-search-ic', 'aria-hidden': 'true' }, ic('search', 12)), qIn),
      listBox,
    ))
}
