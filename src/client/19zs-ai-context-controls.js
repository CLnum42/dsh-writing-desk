/* ───────────────────────── 19zs：AI 助手上下文开关（写作正文 / 网页搜索）与思考读取轨迹 ─────────────────────────
 * 权限边界只由三块决定：已选来源笔记（右栏来源）+「写作正文」开关 +「网页搜索」开关。
 * 开关保存在会话 contextOptions 里；轨迹只展示系统真实操作，不展示模型原始思维链。 */

/**
 * 新对话继承：把上一会话的「来源」勾选（只认仍存在且可选的笔记）与两项上下文开关
 * （写作正文 / 网页搜索）原样带到新会话；上一会话明确清空了来源时也继承为空，不回落当前对象。
 */
function assistantInheritedSessionContext(session) {
  if (!session || !session.id) return null
  const co = assistantSessionContextOptions(session)
  const items = typeof assistantScopeSourceItems === 'function'
    ? assistantScopeSourceItems(session).map(it => ({ kind: 'note', id: String(it.id), role: 'search' })).filter(it => it.id)
    : []
  return {
    scope: items.length ? { v: 1, bounded: true, items } : null,
    context: { writing: co.writing, webSearch: co.webSearch },
  }
}

function assistantSessionContextOptions(session) {
  const co = session && session.contextOptions && typeof session.contextOptions === 'object' ? session.contextOptions : null
  return { writing: !(co && co.writing === false), webSearch: !!(co && co.webSearch === true) }
}

async function assistantContextToggle(session, key) {
  const st = assistantV2State
  if (!session || !session.id || !S.data.project) return
  if (st.busy) return
  const pid = S.data.project.id
  const cur = assistantSessionContextOptions(session)
  const next = { writing: cur.writing, webSearch: cur.webSearch }
  next[key] = !cur[key]
  if (session.__draft) {
    // 新对话草稿：先改本地开关，首次发送建会话时随 body 写入
    if (!st.freshDraft) return
    st.freshContext = next
    render()
    return
  }
  st.busy = 'context'
  st.error = ''
  try {
    const r = await updateAssistantSessionRequest(pid, session.id, { context: next, baseRevision: st.workspace.revision })
    if (!assistantV2SameProject(pid)) return
    st.workspace = r.workspace
  } catch (e) {
    st.error = tr('aiSrc.failedSaveContextSwitches', { v1: (((e && e.message) || String(e))) })
    toast(st.error, 'err')
  } finally {
    if (assistantV2SameProject(pid)) { st.busy = ''; render() }
  }
}

function assistantStudioContextToggleNode(session, key, label, help) {
  const co = assistantSessionContextOptions(session)
  const on = key === 'writing' ? co.writing : co.webSearch
  return h('button', {
    class: 'wd-aw-ctx-toggle' + (on ? ' is-on' : ''), type: 'button', role: 'switch',
    'aria-checked': on ? 'true' : 'false', 'aria-label': String(tr(label)) + (isEnglish() ? ' ' : '') + String((on ? tr('aiSrc.on') : tr('aiSrc.off'))),
    dataset: { awCtxToggle: key }, title: help,
    disabled: !!assistantV2State.busy || !session,
    onClick: () => assistantContextToggle(session, key),
  },
  h('span', { class: 'wd-aw-ctx-label' }, label),
  h('span', { class: 'wd-aw-ctx-track', 'aria-hidden': 'true' }, h('span', { class: 'wd-aw-ctx-thumb' })))
}

function assistantV2TraceSummary(trace) {
  const list = Array.isArray(trace) ? trace : []
  const reads = list.filter(e => e && e.kind === 'read').length
  const searches = list.filter(e => e && e.kind === 'search').length
  const writing = list.filter(e => e && e.kind === 'writing').length
  const webSearch = list.filter(e => e && e.kind === 'webSearch').length
  const web = list.filter(e => e && e.kind === 'web').length
  const parts = []
  if (reads) parts.push(String(tr('aiSrc.readSources', { n: reads })))
  if (searches) parts.push(String(tr('aiSrc.searchedSourcesTimes', { n: searches })))
  if (writing) parts.push(String(tr('aiSrc.readBodyTextTimes', { n: writing })))
  if (webSearch) parts.push(String(tr('aiSrc.searchedWebTimes', { n: webSearch })))
  if (web) parts.push(String(tr('aiSrc.openedWebPages', { n: web })))
  return String(tr('aiSrc.thinkingReading', { parts: parts.length ? parts.join(' · ') : String(tr('aiScope.noReadToolsCalled')) }))
}

/** 轨迹里的一行：读取行可点开来源片段，网页行外链，其余只读。 */
function assistantV2TraceRow(ev, refs) {
  const list = Array.isArray(refs) ? refs : []
  const kind = String((ev && ev.kind) || '')
  const text = String((ev && ev.text) || '')
  if (!text) return null
  let ref = null
  if (kind === 'read' && ev.cite) {
    const n = String(ev.cite).replace(/^R/i, '')
    ref = list.find(r => r && String(r.citeIndex) === n) || null
  }
  const clickable = kind === 'read' && ref
  const cls = 'wd-aw-trace-row is-' + kind + (clickable ? ' is-clickable' : '')
  if (clickable) {
    return h('button', {
      class: cls, type: 'button', title: String(tr('aiSrc.viewExcerptsActuallyReadTime')),
      onClick: e => { e.preventDefault(); e.stopPropagation(); assistantV2OpenRefPreview(ref, e.currentTarget) },
    }, h('span', { class: 'wd-aw-trace-dot', 'aria-hidden': 'true' }), h('span', null, text))
  }
  const url = String((ev && ev.url) || '')
  const isWeb = url.startsWith('http://') || url.startsWith('https://')
  if (kind === 'web' && isWeb) {
    return h('a', {
      class: cls, href: ev.url, target: '_blank', rel: 'noopener noreferrer',
      title: String(tr('aiSrc.openWebPageNewWindow')),
      onClick: e => e.stopPropagation(),
    }, h('span', { class: 'wd-aw-trace-dot', 'aria-hidden': 'true' }), h('span', null, text))
  }
  return h('div', { class: cls }, h('span', { class: 'wd-aw-trace-dot', 'aria-hidden': 'true' }), h('span', null, text))
}

function assistantV2TraceNode(trace, opts = {}) {
  const list = Array.isArray(trace) ? trace.filter(e => e && e.text) : []
  if (!list.length) return null
  const summary = assistantV2TraceSummary(list)
  const rows = list.map(ev => assistantV2TraceRow(ev, opts.refs)).filter(Boolean)
  // 生成中不默认展开：过程块每多一行就把正文往下推一次，视线就跟着跳；折叠成一行、看细节再点开。
  return h('details', {
    class: 'wd-aw-trace' + (opts.live ? ' is-live' : ''), dataset: { awTrace: opts.live ? 'live' : 'msg', awTraceRows: String(list.length) },
  },
    h('summary', { class: 'wd-aw-trace-sum', title: String(tr('aiSrc.readSearchActionsActuallyPerformed')) },
      h('span', { class: 'wd-aw-trace-caret', 'aria-hidden': 'true' }, '▸'),
      h('span', { class: 'wd-aw-trace-label' }, summary + (opts.live ? ' · ' + String(tr('aiSrc.inProgress')) : '')),
    ),
    h('div', { class: 'wd-aw-trace-body' }, ...rows),
  )
}

/**
 * 流式期间的轨迹只更新这一小块：不再整窗 render()（整窗重绘会把正文节点和滚动位置一起冲掉）。
 * 第一次出现轨迹时还没有槽位，就地插到 live 正文前面（同样不整窗重绘）。
 */
function assistantV2PaintTraceLive() {
  if (typeof requestAnimationFrame === 'function') {
    const st = assistantV2State
    if (st.traceFrame) return
    st.traceFrame = requestAnimationFrame(() => { st.traceFrame = 0; assistantV2PaintTraceLiveNow() })
    return
  }
  assistantV2PaintTraceLiveNow()
}

function assistantV2PaintTraceLiveNow() {
  if (!rootEl) return
  const st = assistantV2State
  const list = Array.isArray(st.liveTrace) ? st.liveTrace : []
  let slot = rootEl.querySelector('[data-aw-trace="live"]')
  if (!slot) {
    const host = rootEl.querySelector('[data-aw-live-msg]')
    const node = assistantV2TraceNode(list, { live: true, refs: st.liveRefs })
    if (host && node) host.insertBefore(node, (host.children || [])[0] || null)
    return
  }
  const label = slot.querySelector('.wd-aw-trace-label')
  if (label) label.textContent = assistantV2TraceSummary(list) + ' · ' + String(tr('aiSrc.inProgress'))
  const body = slot.querySelector('.wd-aw-trace-body')
  const have = Number(slot.dataset.awTraceRows) || 0
  if (body) {
    for (let i = have; i < list.length; i++) {
      const row = assistantV2TraceRow(list[i], st.liveRefs)
      if (row) body.appendChild(row)
    }
  }
  slot.dataset.awTraceRows = String(list.length)
}
