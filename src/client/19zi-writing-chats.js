/* ───────────────────────── B1：写作时「对话」页签与「找相关」（③ 章节右栏 / ④ 全稿右栏共用） ───────────────────────── */

/*
 * ③④ 右栏的「对话」页签：回看全项目对话、把某段对话引成正文里的 chat_ref 链接、继续到全屏助手；
 * 顶部「找相关」：按关键词在全项目素材 / 正文里检索（服务端 retrieve，无范围限制），并顺带搜历史对话消息。
 * 状态只住 S.transient.writingChatPick / S.transient.writingFind（见 04-state.js）。
 */

function writingChatsWorkspace() {
  const st = assistantV2State
  if (!st || !S.data.project) return null
  if (st.projectId !== S.data.project.id) return null
  return st.workspace || null
}

function writingChatsSessions() {
  const ws = writingChatsWorkspace()
  const list = ws && Array.isArray(ws.sessions) ? ws.sessions.slice() : []
  list.sort((a, b) => String((b && b.updatedAt) || '').localeCompare(String((a && a.updatedAt) || '')))
  return list
}

function writingChatsCount() {
  return writingChatsWorkspace() ? writingChatsSessions().length : 0
}

/** 当前对话工作区没加载时踢一次（只在没在加载中时发起，避免每次重绘都请求）。 */
function writingChatsKickLoad() {
  const st = assistantV2State
  const pid = S.data.project && S.data.project.id
  if (!pid || !assistantV2Enabled()) return
  if (st.loading) return
  if (st.projectId === pid && st.workspace) return
  st.loading = true
  assistantV2HydrateProject(pid).then(() => { try { refreshWritingChatsPanes() } catch { /* ignore */ } }).catch(() => { try { refreshWritingChatsPanes() } catch { /* ignore */ } })
}

/** 刷新 ③ 材料右栏 / ④ 全稿右栏里含「对话」页签的那一块；不在对应视图时退回整树重绘。 */
function refreshWritingChatsPanes() {
  if (S.ui.assistantFull) return
  try {
    if (S.ui.mode === 'body') {
      if (rootEl && rootEl.querySelector('[data-region="body-checks"]')) refreshRegion('body-checks')
      else render()
      return
    }
    if (rootEl && rootEl.querySelector('[data-region="materials"]')) refreshRegion('materials')
    else render()
  } catch { try { render() } catch { /* ignore */ } }
}

/** 点正文里的对话链接（chat_ref）：切到右栏「对话」页签并展开该对话。 */
function writingOpenChatRef(chatId) {
  const id = String(chatId || '')
  if (!id || !S.data.project) return
  S.transient.writingChatPick = id
  if (S.ui.mode === 'body') {
    S.ui.bodyRightTab = 'chats'
    S.ui.bodyPane = true
  } else {
    S.ui.matTab = 'chats'
  }
  S.ui.rightOpen = true
  if (S.ui.focusMode) S.ui.focusMode = false
  try { saveUiPrefs() } catch { /* ignore */ }
  writingChatsKickLoad()
  // 右栏折叠时先重绘把栏位放出来，再刷页签内容
  setTimeout(() => { try { refreshWritingChatsPanes() } catch { /* ignore */ } }, 30)
}

function writingChatsPreview(session) {
  const msgs = session && Array.isArray(session.messages) ? session.messages : []
  for (let i = msgs.length - 1; i >= 0; i--) {
    const t = String((msgs[i] && msgs[i].content) || '').replace(/\s+/g, ' ').trim()
    if (t) return t.slice(0, 72)
  }
  return ''
}

/** 目标章节：③ 当前章；④ 当前激活的章（没有激活时取第一份有正文的章）。 */
function writingFindTargetChapter() {
  try {
    if (S.ui.mode === 'body') {
      const id = S.transient.activeRichBodyId || (typeof bodyActiveId === 'function' ? bodyActiveId() : '')
      const hit = id ? findChapter(S.data.outline || [], id) : null
      return hit ? hit.node : null
    }
    const hit = typeof currentDraftRoot === 'function' ? currentDraftRoot() : null
    return hit ? hit.node : null
  } catch { return null }
}

function writingFindObject() {
  try {
    if (S.ui.mode === 'body') return typeof assistantV2FullObject === 'function' ? assistantV2FullObject() : undefined
    const hit = typeof currentDraftRoot === 'function' ? currentDraftRoot() : null
    return hit && typeof assistantV2ChapterObject === 'function' ? assistantV2ChapterObject(hit.node.id) : undefined
  } catch { return undefined }
}

/** 历史对话命中：在工作区所有会话的标题与消息正文里按词匹配（全部词都出现才算命中，最多 6 条）。 */
function writingFindChatHits(query) {
  const toks = String(query || '').toLowerCase().split(/\s+/).filter(Boolean)
  const out = []
  if (!toks.length) return out
  for (const s of writingChatsSessions()) {
    if (!s) continue
    const title = String(s.title || '')
    const msgs = Array.isArray(s.messages) ? s.messages : []
    const hay = (title + '\n' + msgs.map(m => String((m && m.content) || '')).join('\n')).toLowerCase()
    if (!toks.every(t => hay.includes(t))) continue
    const hitMsg = msgs.slice().reverse().find(m => { const c = String((m && m.content) || '').toLowerCase(); return toks.some(t => c.includes(t)) })
    const text = String((hitMsg && hitMsg.content) || title).replace(/\s+/g, ' ').trim()
    out.push({ id: s.id, title: title || '未命名对话', role: hitMsg && hitMsg.role === 'user' ? '我问' : '助手答', snippet: text.slice(0, 110), at: s.updatedAt || '' })
    if (out.length >= 6) break
  }
  return out
}

async function writingFindRun() {
  const f = S.transient.writingFind
  const q = String(f.query || '').trim()
  if (!q) { toast('先输入要找的关键词或问题', 'warn'); return }
  const pid = S.data.project && S.data.project.id
  if (!pid || f.busy) return
  f.busy = true; f.error = ''
  try { render() } catch { /* ignore */ }
  try {
    const r = await retrieveAssistantRequest(pid, { query: q, object: writingFindObject() })
    if (!S.data.project || S.data.project.id !== pid) return
    const receipt = r && r.receipt ? r.receipt : null
    const mats = receipt && Array.isArray(receipt.included) ? receipt.included.filter(x => x && x.excerpt) : []
    f.results = { query: q, materials: mats.slice(0, 12), chats: writingFindChatHits(q), at: Date.now() }
  } catch (e) { f.error = '查找失败：' + ((e && e.message) || e) }
  f.busy = false
  try { refreshWritingChatsPanes() } catch { /* ignore */ }
}

/** 当前章正在编辑的富文本句柄（③ 直接挂载 / ④ 全稿连续视图）；不借用 19u 的取句柄函数，避免模块间成环。 */
function writingRichHandle(chapter) {
  if (!chapter) return null
  const eds = S.transient.richChapterEditors
  if (!eds || typeof eds.get !== 'function') return null
  const alive = e => {
    if (!e || !e.handle || !e.handle.view) return false
    const dom = e.handle.view.dom
    return !dom || dom.isConnected !== false
  }
  const direct = eds.get(chapter.id)
  if (alive(direct)) return direct.handle
  for (const e of eds.values()) {
    if (!alive(e) || !e.chapter) continue
    if (e.mode === 'body' && e.chapter.id === chapter.id) return e.handle
    if (e.mode === 'body' && (chapter.children || []).length) {
      try { if (findChapter([chapter], e.chapter.id)) return e.handle } catch { /* ignore */ }
    }
  }
  if ((chapter.children || []).length) {
    for (const e of eds.values()) {
      if (alive(e) && e.mode === 'subtree' && e.chapter) {
        try { if (findChapter([chapter], e.chapter.id)) return e.handle } catch { /* ignore */ }
      }
    }
  }
  return null
}

/** 把一段材料摘录插进当前章正文（优先富文本，回退纯文本）；不重绘，避免打断编辑器焦点。 */
function writingInsertQuote(m) {
  if (!m) return
  if (projectIsArchived()) { toast('项目已归档，当前为只读', 'warn'); return }
  const ch = writingFindTargetChapter()
  if (!ch) { toast('先打开一个章节再插入', 'warn'); return }
  const excerpt = String(m.excerpt || '').trim()
  if (!excerpt) return
  const cite = m.title ? `（${m.title}${m.locator ? ' · ' + m.locator : ''}）` : ''
  const text = `“${excerpt}”${cite}`
  const handle = writingRichHandle(ch)
  let ok = false
  if (handle) { try { ok = insertRichEditorPlainText(handle, text) } catch { ok = false } }
  if (!ok) { try { insertDraftText(ch, text); ok = true } catch { ok = false } }
  if (!ok) { toast('插入失败：当前章节没有可编辑的正文', 'err'); return }
  try { scheduleSave() } catch { /* ignore */ }
  toast('已插入当前章正文 · ⌘Z 可撤销')
}

/** 把一段对话引成正文里的对话链接（chat_ref 节点）；回退插入一行文字指向该对话。 */
function writingInsertChatRef(sessionId) {
  if (projectIsArchived()) { toast('项目已归档，当前为只读', 'warn'); return }
  const ch = writingFindTargetChapter()
  if (!ch) { toast('先打开一个章节再插入', 'warn'); return }
  const s = writingChatsSessions().find(x => x && x.id === sessionId)
  const label = String((s && s.title) || '对话').trim().slice(0, 20) || '对话'
  const handle = writingRichHandle(ch)
  let ok = false
  if (handle) { try { ok = insertRichEditorMarker(handle, 'chat_ref', { chatId: sessionId, label }) } catch { ok = false } }
  if (!ok) { try { insertDraftText(ch, `（见对话「${label}」）`); ok = true } catch { ok = false } }
  if (!ok) { toast('插入失败：当前章节没有可编辑的正文', 'err'); return }
  try { scheduleSave() } catch { /* ignore */ }
  toast(`已插入对话链接「${label}」· 点击可回看 · ⌘Z 可撤销`)
}

function writingChatBubble(m) {
  const role = m && m.role === 'user' ? 'user' : 'assistant'
  const text = String((m && m.content) || '').replace(/\s+/g, ' ').trim().slice(0, 220)
  return h('div', { class: 'wd-wchat-msg is-' + role },
    h('span', { class: 'wd-wchat-msg-role' }, role === 'user' ? '我' : '助手'),
    h('span', { class: 'wd-wchat-msg-text' }, text))
}

function writingChatRow(s) {
  const on = S.transient.writingChatPick === s.id
  const dateLabel = typeof assistantStudioDateLabel === 'function' ? assistantStudioDateLabel(s.updatedAt) : ''
  const count = Array.isArray(s.messages) ? s.messages.length : 0
  const preview = writingChatsPreview(s)
  return h('div', { class: 'wd-wchat-row' + (on ? ' is-on' : '') },
    h('button', {
      class: 'wd-wchat-rowmain', type: 'button', 'aria-expanded': on ? 'true' : 'false',
      title: on ? '再点收起；展开后可继续这段对话或插入引用' : '点开看最近几条；再点「继续这段对话」进全屏助手',
      onClick: () => { S.transient.writingChatPick = on ? '' : s.id; try { refreshWritingChatsPanes() } catch { /* ignore */ } },
    },
      h('span', { class: 'wd-wchat-title' }, String(s.title || '未命名对话')),
      h('span', { class: 'wd-wchat-meta' },
        dateLabel ? h('span', null, dateLabel) : null,
        dateLabel ? h('span', { class: 'wd-wchat-meta-dot' }, '·') : null,
        h('span', null, count + ' 条')),
      preview ? h('span', { class: 'wd-wchat-pre' }, preview) : null,
    ),
    on ? writingChatPicked(s) : null,
  )
}

function writingChatPicked(s) {
  const all = Array.isArray(s.messages) ? s.messages : []
  const msgs = all.slice(-4)
  return h('div', { class: 'wd-wchat-picked' },
    all.length > msgs.length ? h('div', { class: 'wd-wchat-picked-cap' }, `显示最近 ${msgs.length} 条 · 共 ${all.length} 条`) : null,
    msgs.length ? h('div', { class: 'wd-wchat-msgs' }, msgs.map(writingChatBubble)) : h('div', { class: 'wd-aw-muted' }, '这段对话还没有消息'),
    h('div', { class: 'wd-wchat-acts' },
      h('button', { class: 'wd-aw-mini-btn', type: 'button', title: '打开全屏助手继续这段对话', onClick: () => { assistantStudioOpen(s.id) } }, '继续这段对话'),
      h('button', { class: 'wd-aw-mini-btn', type: 'button', title: '在当前章正文光标处插入指向这段对话的链接（chat_ref）', onClick: () => writingInsertChatRef(s.id) }, '插入引用'),
    ),
  )
}

function writingFindMatRow(m) {
  const title = String(m.title || m.sourceId || '素材')
  const loc = String(m.locator || '')
  const excerpt = String(m.excerpt || '').replace(/\s+/g, ' ').trim()
  return h('div', { class: 'wd-wchat-hit' },
    h('div', { class: 'wd-wchat-hit-top' },
      h('span', { class: 'wd-wchat-hit-t', title }, title),
      loc ? h('span', { class: 'wd-wchat-hit-loc' }, loc) : null,
    ),
    h('div', { class: 'wd-wchat-hit-ex' }, excerpt.slice(0, 110) + (excerpt.length > 110 ? '…' : '')),
    h('div', { class: 'wd-wchat-hit-acts' },
      h('button', { class: 'wd-linkbtn', type: 'button', title: '在当前章正文光标处插入这段摘录（带出处）', onClick: () => writingInsertQuote(m) }, '插入正文'),
      h('button', { class: 'wd-linkbtn', type: 'button', title: '跳到原文位置', onClick: () => { try { assistantV2LocateReference({ sourceType: m.sourceType, sourceId: m.sourceId }) } catch { /* ignore */ } } }, '看原文'),
    ),
  )
}

function writingFindChatRow(c) {
  return h('div', { class: 'wd-wchat-hit' },
    h('div', { class: 'wd-wchat-hit-top' },
      h('span', { class: 'wd-wchat-hit-t', title: c.title }, c.title),
      h('span', { class: 'wd-wchat-hit-loc' }, c.role),
    ),
    h('div', { class: 'wd-wchat-hit-ex' }, c.snippet),
    h('div', { class: 'wd-wchat-hit-acts' },
      h('button', { class: 'wd-linkbtn', type: 'button', onClick: () => { assistantStudioOpen(c.id) } }, '打开对话'),
      h('button', { class: 'wd-linkbtn', type: 'button', title: '在当前章正文光标处插入对话链接', onClick: () => writingInsertChatRef(c.id) }, '插入引用'),
    ),
  )
}

function writingFindResults(res) {
  const mats = res.materials || []
  const chats = res.chats || []
  if (!mats.length && !chats.length) return h('div', { class: 'wd-wchat-findnone' }, '项目里没找到相关内容。换个关键词试试；要跨范围深挖可以到全屏助手里问。')
  const rows = []
  if (mats.length) {
    rows.push(h('div', { class: 'wd-wchat-fg' }, `素材与正文 · ${mats.length}`))
    for (const m of mats) rows.push(writingFindMatRow(m))
  }
  if (chats.length) {
    rows.push(h('div', { class: 'wd-wchat-fg' }, `对话 · ${chats.length}`))
    for (const c of chats) rows.push(writingFindChatRow(c))
  }
  return h('div', { class: 'wd-wchat-findlist' }, rows)
}

function writingFindBlock() {
  const f = S.transient.writingFind
  const input = h('input', {
    class: 'wd-input wd-wchat-findinput', type: 'search', value: f.query || '',
    placeholder: '找相关：其他章节、素材、笔记、对话…', 'aria-label': '找相关', 'data-focus-key': 'writing-find',
  })
  input.addEventListener('input', () => { S.transient.writingFind.query = input.value })
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); S.transient.writingFind.query = input.value; writingFindRun() }
    else if (e.key === 'Escape' && !e.isComposing) { e.stopPropagation(); if (input.value) { S.transient.writingFind.query = ''; S.transient.writingFind.results = null; try { refreshWritingChatsPanes() } catch { /* ignore */ } } else input.blur() }
  })
  let out = null
  if (f.error) out = h('div', { class: 'wd-wchat-finderr' }, f.error)
  else if (f.results) out = h('div', { class: 'wd-wchat-findres' }, h('div', { class: 'wd-wchat-findq' }, `「${f.results.query}」的结果`), writingFindResults(f.results))
  return h('div', { class: 'wd-wchat-find' },
    h('div', { class: 'wd-wchat-findrow' }, input,
      h('button', { class: 'wd-aw-mini-btn wd-wchat-findbtn', type: 'button', disabled: !!f.busy, onClick: () => { S.transient.writingFind.query = input.value; writingFindRun() } }, f.busy ? '查找中…' : '找相关'),
    ),
    h('div', { class: 'wd-wchat-findhint' }, '搜全项目的正文、素材与历史对话，结果可直接插入当前章。'),
    out,
  )
}

function buildWritingChatsBody() {
  if (!assistantV2Enabled()) {
    return emptyState({ compact: true, title: '写作助手未启用', hint: '在 设置 → AI 里打开「写作助手（全屏工作区）」后，这里会列出全项目对话。' })
  }
  const ws = writingChatsWorkspace()
  if (!ws) {
    const err = assistantV2State.error ? '对话加载失败：' + assistantV2State.error : ''
    return [
      writingFindBlock(),
      err ? h('div', { class: 'wd-wchat-finderr' }, err) : h('div', { class: 'wd-aw-muted wd-wchat-loading' }, '正在加载对话…'),
    ]
  }
  const sessions = writingChatsSessions()
  return [
    writingFindBlock(),
    h('div', { class: 'wd-wchat-sec' },
      h('div', { class: 'wd-wchat-h' },
        h('span', null, '全项目对话'), h('span', { class: 'wd-wchat-n' }, String(sessions.length)),
        h('span', { class: 'grow' }),
        h('button', { class: 'wd-linkbtn', type: 'button', title: '打开全屏写作助手', onClick: () => { assistantStudioOpen() } }, '打开助手'),
      ),
      sessions.length
        ? h('div', { class: 'wd-wchat-list' }, sessions.slice(0, 40).map(writingChatRow))
        : emptyState({ compact: true, title: '还没有对话', hint: '在写作助手里提问后会自动保存，这里能回看并引用进正文。' }),
    ),
  ]
}