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
  assistantDockRefresh()
  await assistantV2FetchWorkspace(pid)
  if (!S.data.project || S.data.project.id !== pid) return
  if (assistantV2State.workspace) assistantV2EnsureObject()
  assistantDockRefresh()
  assistantDockFocusInput()
}

/** 侧栏消息区：空态 / 消息 / 成果卡 / 流式占位（点引用卡片仍在侧栏就地打开卡片栈）。 */
function assistantDockMessageArea(session, ws) {
  return assistantV2ConversationListNode(session, ws, { side: true })
}

/** 侧栏主体（停靠 / 覆盖层共用）：头（标题 / 会话下拉 / 新对话 / 全屏展开 / 关闭）+ 消息 + 输入。 */
function assistantDockSideSheetNode() {
  const st = assistantV2State
  const ws = st.workspace
  const session = assistantV2ActiveSession()
  const object = assistantV2CurrentObject()
  const canSwitch = !!ws && !st.busy && !st.loading
  const sessionTitle = session ? (String(session.title || '').trim() || tr('awsp.newChatDefaultLabel')) : tr('awsp.newChatDefaultLabel')
  // 会话标题本身就是下拉开关：点开在标题下方列出最近对话（就地切换）+ 底部「全部对话」入口；
  // 不再另设与顶栏「提交历史」撞车的时钟图标钮；标题自适应省略，▾ 固定在标题按钮右缘（不紧随短标题停在中间）
  const titleNode = h('button', {
    class: 'wd-aw-side-title-btn' + (session ? '' : ' is-draft'), type: 'button',
    title: tr('awsp.switchChat'), 'aria-haspopup': 'menu', 'aria-expanded': 'false',
    dataset: { awSideTitle: '1' },
    disabled: !ws,
    onClick: e => {
      if (e && e.stopPropagation) e.stopPropagation()
      assistantDockSessionPopToggle(e && e.currentTarget ? e.currentTarget : titleNode)
    },
  },
    h('span', { class: 'wd-aw-side-title-t' }, sessionTitle),
    ic('down', 12),
  )
  const head = h('div', { class: 'wd-aw-head wd-aw-side-head', dataset: { awDockHead: '1' } },
    h('div', { class: 'wd-aw-title' }, ic('spark', 15), h('span', null, tr('shell.assistantLabel'))),
    titleNode,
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
      const composer = assistantStudioComposer(uiSession, object, { compact: true })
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

/** 助手停靠右栏局部重绘：宽屏停靠态只重画 [data-region="assistant-dock"] 这一栏；窄屏覆盖层没有该分区，回退整树 render()。 */
function assistantDockRefresh() {
  try {
    if (typeof rootEl !== 'undefined' && rootEl && typeof rootEl.querySelector === 'function' && rootEl.querySelector('[data-region="assistant-dock"]')) {
      refreshRegion('assistant-dock')
      return
    }
  } catch { /* ignore */ }
  if (typeof render === 'function') render()
}

/** 切换侧栏右栏内部页面：只在右栏容器内替换内容，不新建浮层 / 弹窗；关闭页面即回到对话。 */
function assistantDockSidePageOpen(page) {
  const ui = S.ui && S.ui.awStudio
  if (!ui) return
  const next = page === 'history' || page === 'sources' ? page : ''
  const changed = ui.sidePage !== next
  ui.sidePage = next
  const st = assistantV2State
  if (changed && st && st.open && !S.ui.assistantFull) assistantDockRefresh()
  if (next) {
    try {
      setTimeout(() => {
        // 历史页把焦点落在页面容器（tabindex=-1）而不是搜索框：打开历史多为浏览挑选，不弹输入焦点与蓝色搜索描边
        const sel = next === 'history' ? '.wd-aw-side-history' : '.wd-aw-side-sources [data-aw-source-search]'
        const el = rootEl && rootEl.querySelector ? rootEl.querySelector(sel) : null
        if (el && typeof el.focus === 'function') { try { el.focus({ preventScroll: true }) } catch { el.focus() } }
        // 长历史里当前会话可能排在下方：打开时把它滚进可视范围，方便确认自己正在哪一段对话
        if (next === 'history' && el && typeof el.querySelector === 'function') {
          const onRow = el.querySelector('.wd-aw-st-sess.is-on')
          if (onRow && typeof onRow.scrollIntoView === 'function') { try { onRow.scrollIntoView({ block: 'nearest' }) } catch { /* ignore */ } }
        }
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
  assistantDockRefresh()
}

const AW_SIDE_SESS_MAX = 8

/** 关闭侧栏「会话下拉」浮层（若开着）；返回是否确实关掉了一个浮层。refocus 为真时把焦点还给标题按钮。 */
function assistantDockSessionPopClose(opts) {
  const rec = S.transient && S.transient.awSessionPop
  if (!rec) return false
  S.transient.awSessionPop = null
  try { if (rec.off) rec.off() } catch { /* ignore */ }
  try { if (rec.el && rec.el.parentElement) rec.el.remove() } catch { /* ignore */ }
  try { if (rec.anchor && rec.anchor.setAttribute) rec.anchor.setAttribute('aria-expanded', 'false') } catch { /* ignore */ }
  if (opts && opts.refocus && rec.anchor && typeof rec.anchor.focus === 'function' && rec.anchor.isConnected !== false) {
    try { rec.anchor.focus({ preventScroll: true }) } catch { /* ignore */ }
  }
  return true
}

/** 点标题按钮：已开着就收起（同一按钮再点一次还焦点），否则按当前会话列表重开。 */
function assistantDockSessionPopToggle(anchor) {
  const rec = S.transient && S.transient.awSessionPop
  if (rec) {
    const same = rec.anchor === anchor
    assistantDockSessionPopClose({ refocus: same })
    if (same) return
  }
  assistantDockSessionPopOpen(anchor)
}

/** 侧栏会话下拉浮层：挂 body、锚在标题按钮下方；列出最近 8 条（当前高亮打勾）+ 底部「全部对话」入口。 */
function assistantDockSessionPopOpen(anchor) {
  const st = assistantV2State
  const ws = st.workspace
  if (!ws || !anchor || !document || !document.body) return
  if (typeof closeMenus === 'function') closeMenus()
  if (document.body.querySelector && document.body.querySelector('.wd-aw-sesspop')) return
  const sorted = [...assistantVisibleSessions(ws)]
    .sort((a, b) => String(b && b.updatedAt || '').localeCompare(String(a && a.updatedAt || '')) || String(b && b.id || '').localeCompare(String(a && a.id || '')))
  const activeId = st.freshDraft ? '' : (ws.activeSessionId || '')
  const rows = sorted.slice(0, AW_SIDE_SESS_MAX)
  const items = []
  if (!rows.length) {
    items.push(h('div', { class: 'wd-aw-sesspop-empty' }, tr('awsp.noChatsYetClickNew')))
  } else {
    for (const s of rows) {
      const on = !!s.id && s.id === activeId
      const titleText = String(s.title || tr('awsp.newChatDefaultLabel'))
      const timeText = typeof assistantStudioDateLabel === 'function' ? String(assistantStudioDateLabel(s.updatedAt) || '') : ''
      items.push(h('button', {
        class: 'wd-aw-sesspop-item' + (on ? ' is-on' : ''), type: 'button', role: 'menuitemradio',
        'aria-checked': on ? 'true' : 'false',
        title: titleText + (timeText ? ' · ' + timeText : ''),
        dataset: { awSessPopItem: s.id, awSessPopOn: on ? '1' : '0' },
        onClick: e => {
          if (e && e.stopPropagation) e.stopPropagation()
          assistantDockSessionPopClose({ refocus: false })
          assistantDockSidePickSession(s.id)
        },
      },
        h('span', { class: 'wd-aw-sesspop-t' }, titleText),
        timeText ? h('span', { class: 'wd-aw-sesspop-time' }, timeText) : null,
        h('span', { class: 'wd-aw-sesspop-ck', 'aria-hidden': 'true' }, on ? ic('check', 13) : null),
      ))
    }
  }
  const allBtn = h('button', {
    class: 'wd-aw-sesspop-all', type: 'button', role: 'menuitem',
    dataset: { awSessPopAll: '1' },
    onClick: e => {
      if (e && e.stopPropagation) e.stopPropagation()
      assistantDockSessionPopClose({ refocus: false })
      assistantDockSidePageOpen('history')
    },
  },
    h('span', { class: 'wd-aw-sesspop-all-t' }, tr('awsp.allChats')),
    h('span', { class: 'wd-aw-sesspop-count' }, String(sorted.length)),
    ic('right', 12),
  )
  const pop = h('div', {
    class: 'wd-aw-sesspop', role: 'menu', 'aria-label': tr('awsp.switchChat'),
    dataset: { awSessPop: '1' },
  },
    h('div', { class: 'wd-aw-sesspop-list', role: 'group' }, items),
    h('div', { class: 'wd-aw-sesspop-sep', role: 'separator' }),
    allBtn,
  )
  // 宽度贴合右栏（浮层仍可略宽于窄栏，但不超出视口）；先挂上再量高度，避免首帧跳位
  const rail = anchor.closest ? anchor.closest('.wd-aw-side') : null
  const rr = rail && rail.getBoundingClientRect ? rail.getBoundingClientRect() : null
  const vw = window.innerWidth || 1440
  const vh = window.innerHeight || 900
  const pw = Math.round(Math.max(248, Math.min(320, rr && rr.width ? rr.width - 20 : 288)))
  pop.style.width = pw + 'px'
  document.body.appendChild(pop)
  const r = anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : { left: 0, top: 0, bottom: 0, right: 0, width: 0, height: 0 }
  const mh = pop.offsetHeight || 0
  const gap = 6
  const left = Math.max(8, Math.min(Math.round(r.left), vw - pw - 8))
  const below = Math.round(r.bottom + gap)
  pop.style.left = left + 'px'
  if (vh && mh && below + mh > vh - 8 && r.top - gap - mh >= 8) pop.style.top = Math.round(r.top - gap - mh) + 'px'
  else pop.style.top = below + 'px'
  anchor.setAttribute('aria-expanded', 'true')
  const off = e => {
    const t = e && e.target
    if (!pop.contains(t) && !(anchor.contains && anchor.contains(t)) && t !== anchor) assistantDockSessionPopClose({ refocus: false })
  }
  // 键盘：Esc 先收起浮层并还焦点（焦点在浮层内时全局快捷键不接管，由这里兜底）；↑/↓/Home/End 移动；Tab 收起后从标题按钮继续
  const key = e => {
    if (!S.transient || !S.transient.awSessionPop || S.transient.awSessionPop.el !== pop) return
    if (e.key === 'Escape') { e.preventDefault(); if (e.stopPropagation) e.stopPropagation(); assistantDockSessionPopClose({ refocus: true }); return }
    if (e.key === 'Tab') { assistantDockSessionPopClose({ refocus: true }); return }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return
    const all = [...pop.querySelectorAll('button:not(:disabled)')]
    if (!all.length) return
    e.preventDefault()
    const i = all.indexOf(document.activeElement)
    const next = e.key === 'Home' ? 0
      : e.key === 'End' ? all.length - 1
      : e.key === 'ArrowDown' ? (i + 1) % all.length
      : (i - 1 + all.length) % all.length
    try { all[next].focus() } catch { /* ignore */ }
  }
  const closer = () => {
    try { document.removeEventListener('mousedown', off) } catch { /* ignore */ }
    try { document.removeEventListener('keydown', key, true) } catch { /* ignore */ }
  }
  const timer = setTimeout(() => {
    if (!S.transient || !S.transient.awSessionPop || S.transient.awSessionPop.el !== pop) return
    document.addEventListener('mousedown', off)
    document.addEventListener('keydown', key, true)
    // 打开后焦点落到当前会话（没有当前会话则第一条，再没有则「全部对话」），键盘可立即 ↑↓ 切换
    const first = pop.querySelector('.wd-aw-sesspop-item.is-on') || pop.querySelector('.wd-aw-sesspop-item') || pop.querySelector('.wd-aw-sesspop-all')
    if (first && typeof first.focus === 'function') { try { first.focus({ preventScroll: true }) } catch { first.focus() } }
  }, 0)
  S.transient.awSessionPop = { el: pop, anchor, off: () => { clearTimeout(timer); closer() } }
}

/** 侧栏右栏「对话历史」页：与全屏左栏同一套会话行 / 菜单 / 搜索，外部只多一个返回对话按钮。 */
function assistantDockHistoryPage(ws) {
  const st = assistantV2State
  const ui = S.ui.awStudio
  if (typeof ui.sideHistoryQuery !== 'string') ui.sideHistoryQuery = ''
  const sorted = [...assistantVisibleSessions(ws)].sort((a, b) => String(b && b.updatedAt || '').localeCompare(String(a && a.updatedAt || '')) || String(b && b.id || '').localeCompare(String(a && a.id || '')))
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
  return h('section', { class: 'wd-aw-side-page wd-aw-side-history', tabindex: '-1', dataset: { awSidePage: 'history' }, 'aria-label': tr('awsp.allChats') },
    h('div', { class: 'wd-aw-st-left wd-aw-side-historycol' },
      h('div', { class: 'wd-aw-side-pagehead' },
        h('div', { class: 'wd-aw-side-pagetop' },
          h('button', {
            class: 'wd-iconbtn wd-aw-side-back', type: 'button', title: tr('awsp.sidePageBack'), 'aria-label': tr('awsp.sidePageBack'),
            dataset: { awSidePageBack: '1' }, onClick: () => assistantDockSidePageOpen(''),
          }, ic('left', 14)),
          h('span', { class: 'wd-aw-st-lefttitle' }, tr('awsp.allChats'), countEl),
          h('button', {
            class: 'wd-btn wd-btn-sm wd-aw-side-page-new', type: 'button', dataset: { awHistoryNew: '1' }, disabled: !ws || !!st.busy || st.loading,
            title: tr('awsp.newChatInheritsCurrentSources'),
            onClick: () => {
              if (!ws || st.busy || st.loading) return
              S.ui.awStudio.sidePage = ''
              if (typeof assistantV2NewSession === 'function') void assistantV2NewSession()
            },
          }, ic('plus', 12), h('span', null, tr('lib.material.newChat')))),
        h('div', { class: 'wd-aw-st-searchwrap' }, h('span', { class: 'wd-aw-st-search-ic', 'aria-hidden': 'true' }, ic('search', 12)), qIn)),
      listBox,
    ))
}
