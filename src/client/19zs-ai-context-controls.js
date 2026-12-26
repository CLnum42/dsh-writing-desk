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
  st.busy = 'context'
  st.error = ''
  try {
    const r = await updateAssistantSessionRequest(pid, session.id, { context: next, baseRevision: st.workspace.revision })
    if (!assistantV2SameProject(pid)) return
    st.workspace = r.workspace
  } catch (e) {
    st.error = '保存上下文开关失败：' + ((e && e.message) || String(e))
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
    'aria-checked': on ? 'true' : 'false', 'aria-label': label + (on ? '（已开启）' : '（已关闭）'),
    dataset: { awCtxToggle: key }, title: help,
    disabled: !!assistantV2State.busy,
    onClick: () => assistantContextToggle(session, key),
  }, h('span', { class: 'wd-aw-ctx-dot', 'aria-hidden': 'true' }), h('span', null, label + (on ? '' : ' 关')))
}

function assistantV2TraceSummary(trace) {
  const list = Array.isArray(trace) ? trace : []
  const reads = list.filter(e => e && e.kind === 'read').length
  const searches = list.filter(e => e && e.kind === 'search').length
  const writing = list.filter(e => e && e.kind === 'writing').length
  const webSearch = list.filter(e => e && e.kind === 'webSearch').length
  const web = list.filter(e => e && e.kind === 'web').length
  const parts = []
  if (reads) parts.push(`已读 ${reads} 条来源`)
  if (searches) parts.push(`搜索来源 ${searches} 次`)
  if (writing) parts.push(`读写作正文 ${writing} 次`)
  if (webSearch || web) parts.push(`网页搜索 ${webSearch} 次` + (web ? ` · 打开网页 ${web} 条` : ''))
  return '思考与读取 · ' + (parts.length ? parts.join(' · ') : '未调用读取工具')
}

function assistantV2TraceNode(trace, opts = {}) {
  const list = Array.isArray(trace) ? trace.filter(e => e && e.text) : []
  if (!list.length) return null
  const refs = Array.isArray(opts.refs) ? opts.refs : []
  const summary = assistantV2TraceSummary(list)
  const rows = list.map(ev => {
    const kind = String(ev.kind || '')
    let ref = null
    if (kind === 'read' && ev.cite) {
      const n = String(ev.cite).replace(/^R/i, '')
      ref = refs.find(r => r && String(r.citeIndex) === n) || null
    }
    const clickable = kind === 'read' && ref
    const cls = 'wd-aw-trace-row is-' + kind + (clickable ? ' is-clickable' : '')
    if (clickable) {
      return h('button', {
        class: cls, type: 'button', title: '查看这次实际读到的片段（可再打开原笔记）',
        onClick: e => { e.preventDefault(); e.stopPropagation(); assistantV2OpenRefPreview(ref, e.currentTarget) },
      }, h('span', { class: 'wd-aw-trace-dot', 'aria-hidden': 'true' }), h('span', null, ev.text))
    }
    if (kind === 'web' && /^https?:\/\//.test(String(ev.url || ''))) {
      return h('a', {
        class: cls, href: ev.url, target: '_blank', rel: 'noopener noreferrer',
        title: '在新窗口打开这个网页',
        onClick: e => e.stopPropagation(),
      }, h('span', { class: 'wd-aw-trace-dot', 'aria-hidden': 'true' }), h('span', null, ev.text))
    }
    return h('div', { class: cls }, h('span', { class: 'wd-aw-trace-dot', 'aria-hidden': 'true' }), h('span', null, ev.text))
  })
  return h('details', {
    class: 'wd-aw-trace' + (opts.live ? ' is-live' : ''), dataset: { awTrace: opts.live ? 'live' : 'msg' },
    ...(opts.live ? { open: '' } : {}),
  },
    h('summary', { class: 'wd-aw-trace-sum', title: '助手实际执行的读取与搜索操作（不是原始思维链）' },
      h('span', { class: 'wd-aw-trace-caret', 'aria-hidden': 'true' }, '▸'),
      h('span', null, summary + (opts.live ? ' · 进行中…' : '')),
    ),
    h('div', { class: 'wd-aw-trace-body' }, ...rows),
  )
}
