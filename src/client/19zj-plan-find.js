/* ───────────────────────── ③ 章节右栏「大纲规划」范围搜索 ─────────────────────────
 * 只搜当前面板实际展示的大纲规划：当前章节及下级的规划正文 + 规划里 note_ref 链接到的笔记全文。
 * 不搜正文、其他素材、历史对话；结果只在右栏内定位 / 高亮，不插入正文。
 * 状态只住 S.transient.planFind（见 04-state.js）。
 */

function planFindSync(chapter) {
  let f = S.transient.planFind
  if (!f || typeof f !== 'object') {
    f = { chapterId: '', query: '', results: null, busy: false, open: false, error: '', token: 0, timer: 0 }
    S.transient.planFind = f
  }
  const cid = chapter && chapter.id ? String(chapter.id) : ''
  if (f.chapterId !== cid) {
    if (f.timer) { try { clearTimeout(f.timer) } catch { /* ignore */ } }
    f.chapterId = cid
    f.query = ''
    f.results = null
    f.busy = false
    f.open = false
    f.error = ''
    f.timer = 0
    f.token = (Number(f.token) || 0) + 1
  }
  return f
}

function planFindNormalize(s) {
  return String(s == null ? '' : s).replace(/\r\n?/g, '\n').replace(/\s+/g, ' ').trim()
}

/** 规划稿里「看得见 / 可搜」的文字：正文 + 行内链接标签（笔记 / 批注 / 对话 / 交叉引用）+ 公式 / 图表题注。 */
function planFindCollectText(node, out) {
  if (!node) return
  if (typeof node === 'string') { out.push(node); return }
  if (Array.isArray(node)) { for (const n of node) planFindCollectText(n, out); return }
  const t = node.type
  if (t === 'text') { out.push(String(node.text || '')); return }
  if (t === 'hard_break') { out.push(' '); return }
  if (t === 'note_ref' || t === 'anno_ref' || t === 'chat_ref' || t === 'xref') {
    const a = node.attrs || {}
    out.push(String(a.label || a.quote || a.text || ''))
    return
  }
  if (t === 'math_inline' || t === 'math_block') { out.push(String((node.attrs && node.attrs.tex) || '')); return }
  if (t === 'figure' || t === 'table_caption') { out.push(String((node.attrs && node.attrs.caption) || '')); return }
  if (t === 'table_note') { out.push(String((node.attrs && node.attrs.note) || '')); return }
  if (Array.isArray(node.content)) for (const c of node.content) planFindCollectText(c, out)
}

function planFindDocText(doc) {
  const out = []
  planFindCollectText(doc && doc.content, out)
  return out.join(' ')
}

function planFindDocNoteIds(doc) {
  const out = []
  const seen = new Set()
  const walk = nodes => {
    for (const n of Array.isArray(nodes) ? nodes : []) {
      if (!n) continue
      if (n.type === 'note_ref') {
        const id = String((n.attrs && n.attrs.noteId) || '')
        if (id && !seen.has(id)) { seen.add(id); out.push(id) }
      }
      if (Array.isArray(n.content)) walk(n.content)
    }
  }
  walk(doc && doc.content)
  return out
}

function planFindCount(lowerHay, lowerNeedle) {
  if (!lowerNeedle) return 0
  let n = 0
  let at = 0
  while (at <= lowerHay.length) {
    const idx = lowerHay.indexOf(lowerNeedle, at)
    if (idx < 0) break
    n++
    at = idx + Math.max(1, lowerNeedle.length)
  }
  return n
}

function planFindSnippet(text, query, radius) {
  const plain = planFindNormalize(text)
  const q = planFindNormalize(query)
  if (!plain || !q) return plain.slice(0, 120)
  const at = plain.toLowerCase().indexOf(q.toLowerCase())
  if (at < 0) return plain.slice(0, 120)
  const r = Number(radius) > 0 ? Number(radius) : 42
  let start = Math.max(0, at - r)
  let end = Math.min(plain.length, at + q.length + r)
  if (start > 0) {
    const sp = plain.indexOf(' ', start)
    if (sp >= 0 && sp < at) start = sp + 1
  }
  if (end < plain.length) {
    const sp = plain.lastIndexOf(' ', end)
    if (sp > at + q.length) end = sp
  }
  return (start > 0 ? '…' : '') + plain.slice(start, end).trim() + (end < plain.length ? '…' : '')
}

function planFindSnippetNodes(text, query) {
  const s = String(text == null ? '' : text)
  const q = String(query == null ? '' : query).trim()
  if (!q) return [s]
  const lower = s.toLowerCase()
  const ql = q.toLowerCase()
  const out = []
  let at = 0
  while (at <= s.length) {
    const idx = lower.indexOf(ql, at)
    if (idx < 0) break
    if (idx > at) out.push(s.slice(at, idx))
    out.push(h('mark', { class: 'wd-planfind-mark' }, s.slice(idx, idx + q.length)))
    at = idx + q.length
  }
  if (at < s.length) out.push(s.slice(at))
  return out.length ? out : [s]
}

function planFindClearHighlights() {
  try {
    if (typeof boardPlanAllEntries !== 'function') return
    for (const e of boardPlanAllEntries('material')) {
      if (e && e.handle && typeof highlightRichEditorSearch === 'function') {
        try { highlightRichEditorSearch(e.handle, '', -1) } catch { /* ignore */ }
      }
    }
  } catch { /* ignore */ }
}

function planFindPaintResults() {
  try {
    if (typeof document === 'undefined' || !document.querySelectorAll) return
    const hosts = document.querySelectorAll('[data-plan-find-results]')
    const f = S.transient.planFind
    const nodes = planFindResultsNodes(f).filter(Boolean)
    for (const host of hosts) {
      if (!host) continue
      if (typeof host.replaceChildren === 'function') { host.replaceChildren(...nodes); continue }
      try {
        if (Array.isArray(host.children)) {
          while (host.children.length) host.removeChild(host.children[0])
        } else host.innerHTML = ''
      } catch { try { host.innerHTML = '' } catch { /* ignore */ } }
      for (const n of nodes) { try { host.appendChild(n) } catch { /* ignore */ } }
    }
  } catch { /* ignore */ }
}

function planFindResultsNodes(f) {
  if (!f || !f.open) return []
  if (f.error) return [h('div', { class: 'wd-planfind-err' }, f.error)]
  const res = f.results
  if (!res) return f.busy ? [h('div', { class: 'wd-planfind-loading' }, '正在搜索大纲规划…')] : []
  const nodes = []
  const planTotal = (res.planHits || []).reduce((n, x) => n + (Number(x.count) || 0), 0)
  const noteHits = res.noteHits || []
  const noteTotal = noteHits.reduce((n, x) => n + (Number(x.count) || 0), 0)
  const loadingNotes = !!res.noteLoading
  if (!planTotal && !loadingNotes && !noteTotal) {
    return [h('div', { class: 'wd-planfind-none' }, `当前大纲规划中没有找到「${res.query}」。只搜索本节规划正文与规划中链接的笔记。`)]
  }
  if (planTotal) {
    nodes.push(h('div', { class: 'wd-planfind-group' }, `大纲规划 · ${planTotal} 处`))
    for (const hit of res.planHits) {
      const snip = h('span', { class: 'wd-planfind-snip' })
      try { appendChildren(snip, planFindSnippetNodes(hit.snippet, res.query)) } catch { snip.textContent = String(hit.snippet || '') }
      nodes.push(h('button', {
        class: 'wd-planfind-hit', type: 'button',
        title: '定位到大纲规划中的命中位置',
        dataset: { planFindKind: 'plan', planFindSection: hit.sectionId },
        onClick: () => { planFindJumpPlanHit(hit.sectionId, res.query) },
      },
        h('div', { class: 'wd-planfind-hit-top' },
          h('span', { class: 'wd-planfind-hit-title' }, `${hit.number ? hit.number + ' ' : ''}${hit.title}`),
          h('span', { class: 'wd-planfind-hit-n' }, `${hit.count} 处`),
        ),
        snip,
      ))
    }
  }
  if (loadingNotes) {
    nodes.push(h('div', { class: 'wd-planfind-loading' }, '正在读取链接笔记全文…'))
  } else if (noteTotal) {
    nodes.push(h('div', { class: 'wd-planfind-group' }, `链接笔记 · ${noteHits.length} 条 / ${noteTotal} 处`))
    for (const hit of noteHits) {
      const snip = h('span', { class: 'wd-planfind-snip' })
      try { appendChildren(snip, planFindSnippetNodes(hit.snippet, res.query)) } catch { snip.textContent = String(hit.snippet || '') }
      nodes.push(h('button', {
        class: 'wd-planfind-hit', type: 'button',
        title: '定位到大纲规划里的对应笔记链接',
        dataset: { planFindKind: 'note', planFindNote: hit.noteId, planFindSection: hit.sectionId || '' },
        onClick: () => { planFindJumpNoteHit(hit) },
      },
        h('div', { class: 'wd-planfind-hit-top' },
          h('span', { class: 'wd-planfind-hit-title' }, hit.title),
          h('span', { class: 'wd-planfind-hit-n' }, `${hit.count} 处`),
        ),
        hit.source ? h('div', { class: 'wd-planfind-hit-src' }, hit.source) : null,
        snip,
      ))
    }
  }
  return nodes
}

function planFindResetResults() {
  const f = S.transient.planFind
  if (!f || typeof f !== 'object') return
  f.token = (Number(f.token) || 0) + 1
  if (f.timer) { try { clearTimeout(f.timer) } catch { /* ignore */ } f.timer = 0 }
  f.results = null
  f.busy = false
  f.open = false
  f.error = ''
  planFindClearHighlights()
}

function planFindSchedule() {
  const f = S.transient.planFind
  if (!f || typeof f !== 'object') return
  if (f.timer) { try { clearTimeout(f.timer) } catch { /* ignore */ } f.timer = 0 }
  const q = String(f.query || '').trim()
  if (!q) {
    planFindResetResults()
    planFindPaintResults()
    return
  }
  f.timer = setTimeout(() => {
    const cur = S.transient.planFind
    if (cur !== f) return
    f.timer = 0
    try { void planFindRun() } catch { /* ignore */ }
  }, 220)
}

async function planFindRun() {
  const hit = typeof currentDraftRoot === 'function' ? currentDraftRoot() : null
  const chapter = hit ? hit.node : null
  if (!chapter) return null
  const f = planFindSync(chapter)
  if (f.timer) { try { clearTimeout(f.timer) } catch { /* ignore */ } f.timer = 0 }
  const q = planFindNormalize(f.query)
  if (!q) {
    planFindResetResults()
    planFindPaintResults()
    return null
  }
  const token = (Number(f.token) || 0) + 1
  f.token = token
  f.busy = true
  f.error = ''
  f.open = true
  const sections = boardPlanSections(chapter.id)
  const packs = []
  const noteIds = []
  for (const sec of sections) {
    const doc = boardPlanEnsureDoc(sec.node)
    const plain = planFindDocText(doc)
    packs.push({ sec, doc, plain })
    for (const id of planFindDocNoteIds(doc)) {
      if (!noteIds.includes(id)) noteIds.push(id)
    }
  }
  const qLower = q.toLowerCase()
  const planHits = []
  for (const p of packs) {
    const count = planFindCount(String(p.plain || '').toLowerCase(), qLower)
    if (!count) continue
    planHits.push({
      kind: 'plan',
      sectionId: p.sec.node.id,
      number: p.sec.number || '',
      title: p.sec.title || nodeTitle(p.sec.node, p.sec.depth),
      count,
      snippet: planFindSnippet(p.plain, q),
    })
  }
  f.results = { query: q, planHits, noteHits: [], noteLoading: noteIds.length > 0 }
  planFindPaintResults()
  if (!noteIds.length) {
    f.busy = false
    f.results.noteLoading = false
    planFindPaintResults()
    return f.results
  }
  const toLoad = []
  for (const id of noteIds) {
    const n = boardPlanFindNote(id)
    if (!n) continue
    const cached = S.cache && S.cache.noteFull && S.cache.noteFull[id]
    if (n.content === undefined && !cached) toLoad.push(id)
  }
  if (toLoad.length && typeof ensureNoteFull === 'function') {
    try { await Promise.all(toLoad.map(id => ensureNoteFull(id).catch(() => null))) } catch { /* ignore */ }
  }
  if (!S.transient.planFind || S.transient.planFind !== f || f.token !== token) return null
  const noteHits = []
  for (const id of noteIds) {
    const n = boardPlanFindNote(id)
    if (!n) continue
    const cached = S.cache && S.cache.noteFull && S.cache.noteFull[id]
    let raw = n.content !== undefined ? n.content : (cached && cached.content !== undefined ? cached.content : n.preview)
    let plain = ''
    try { plain = planFindNormalize(noteReadableText(raw)) } catch { plain = planFindNormalize(raw) }
    const count = planFindCount(plain.toLowerCase(), qLower)
    if (!count) continue
    const firstSec = packs.find(p => planFindDocNoteIds(p.doc).includes(id))
    const sec = firstSec ? firstSec.sec : null
    noteHits.push({
      kind: 'note',
      noteId: id,
      title: String(n.title || '').trim() || '未命名笔记',
      source: (() => { try { return String(noteSourceLabel(n) || '').trim() } catch { return '' } })(),
      count,
      snippet: planFindSnippet(plain, q),
      sectionId: sec ? sec.node.id : (sections[0] ? sections[0].node.id : ''),
      sectionTitle: sec ? `${sec.number ? sec.number + ' ' : ''}${sec.title || nodeTitle(sec.node, sec.depth)}` : '',
    })
  }
  f.results = { query: q, planHits, noteHits, noteLoading: false }
  f.busy = false
  planFindPaintResults()
  return f.results
}

function planFindPulseEl(el) {
  if (!el || !el.classList) return
  try { el.classList.add('wd-planfind-pulse') } catch { /* ignore */ }
  try { setTimeout(() => { try { el.classList.remove('wd-planfind-pulse') } catch { /* ignore */ } }, 1400) } catch { /* ignore */ }
}

/** ② 中栏某节的规划稿外框（脉冲 / 兜底滚动都用它；找不到就是没渲染出来）。 */
function planFindPlanSectionEl(sectionId) {
  try {
    const root = typeof rootEl !== 'undefined' ? rootEl : null
    return root && root.querySelector ? root.querySelector(`.wd-mat-planpaper .wd-plan-sec[data-chapter-id="${sectionId}"]`) : null
  } catch { return null }
}

function planFindJumpPlanHit(sectionId, query) {
  const f = S.transient.planFind
  const q = String(query || (f && f.results && f.results.query) || '').trim()
  if (!q) return false
  planFindClearHighlights()
  const entry = typeof boardPlanEntryForNode === 'function' ? boardPlanEntryForNode('material', sectionId) : null
  if (entry && entry.handle && typeof findRichEditorMatches === 'function') {
    const matches = findRichEditorMatches(entry.handle, q)
    if (matches && matches.length) {
      try { highlightRichEditorSearch(entry.handle, q, 0, matches) } catch { /* ignore */ }
      try { selectRichEditorRange(entry.handle, matches[0].from, matches[0].to, !!matches[0].isAtom) } catch { /* ignore */ }
      // 编辑器里的查找高亮真实类名是 .wd-find-hit（当前项再加 .is-active）；脉冲打在命中处，
      // 万一编辑器还没渲染出装饰，就把脉冲打到这一节的外框上，别整块编辑器乱闪。
      let pulsed = false
      try {
        const dom = entry.handle.view && entry.handle.view.dom
        const hitEl = dom && dom.querySelector ? dom.querySelector('.wd-find-hit.is-active') : null
        if (hitEl) { planFindPulseEl(hitEl); pulsed = true }
      } catch { /* ignore */ }
      if (!pulsed) planFindPulseEl(planFindPlanSectionEl(sectionId))
      return true
    }
  }
  try {
    const sec = planFindPlanSectionEl(sectionId)
    if (sec) {
      try { if (typeof sec.scrollIntoView === 'function') sec.scrollIntoView({ block: 'center' }) } catch { /* ignore */ }
      planFindPulseEl(sec)
      return true
    }
  } catch { /* ignore */ }
  return false
}

function planFindJumpNoteHit(hit) {
  if (!hit || !hit.noteId) return false
  const sectionId = hit.sectionId || ''
  planFindClearHighlights()
  const entry = typeof boardPlanEntryForNode === 'function' ? boardPlanEntryForNode('material', sectionId) : null
  if (entry && entry.handle && typeof focusRichEditorMarker === 'function') {
    let ok = false
    try { ok = focusRichEditorMarker(entry.handle, 'note_ref', { noteId: hit.noteId }) } catch { ok = false }
    if (ok) {
      try {
        const all = entry.host && entry.host.querySelectorAll ? entry.host.querySelectorAll('.wd-rd-note') : []
        for (const el of all) {
          if (el && el.getAttribute && el.getAttribute('data-note-id') === String(hit.noteId)) { planFindPulseEl(el); break }
        }
      } catch { /* ignore */ }
      return true
    }
  }
  try {
    const sec = planFindPlanSectionEl(sectionId)
    const link = sec && sec.querySelector ? sec.querySelector(`.wd-rd-note[data-note-id="${String(hit.noteId).replace(/"/g, '')}"]`) : null
    if (link) {
      try { if (typeof link.scrollIntoView === 'function') link.scrollIntoView({ block: 'center' }) } catch { /* ignore */ }
      planFindPulseEl(link)
      return true
    }
    if (sec) {
      try { if (typeof sec.scrollIntoView === 'function') sec.scrollIntoView({ block: 'center' }) } catch { /* ignore */ }
      planFindPulseEl(sec)
      return true
    }
  } catch { /* ignore */ }
  return false
}

/** 跳到 ② 大纲并选中当前章节（只读查看时唯一的编辑入口）。 */
function planFindGoOutline(chapter) {
  if (!chapter || !chapter.id) return false
  try {
    try { closeRefPeek() } catch { /* ignore */ }
    try { closeCitePicker() } catch { /* ignore */ }
    if (S.ui.focusMode) {
      S.ui.focusMode = false
      S.ui.focusPane = ''
      try { focusPlusOnModeChange(false) } catch { /* ignore */ }
    }
    S.transient.sel = null
    S.transient.preview = S.transient.preview && S.transient.preview.streaming ? S.transient.preview : null
    S.ui.mode = 'library'
    S.ui.libTab = 'notes'
    S.ui.noteView = 'board'
    S.ui.selectedChapterId = chapter.id
    S.ui.orgPicked = true
    try { expandAncestors(chapter.id) } catch { /* ignore */ }
    S.ui.leftOpen = true
    S.ui.noteNavOpen = true
    S.ui.refNavOpen = true
    if (typeof S.transient.panePrefs === 'object' && S.transient.panePrefs) S.transient.panePrefs.left = true
    saveUiPrefs()
    render()
    try {
      setTimeout(() => {
        try {
          const sec = rootEl && rootEl.querySelector ? rootEl.querySelector(`.wd-org-board .wd-plan-sec[data-chapter-id="${chapter.id}"]`) : null
          if (sec && typeof sec.scrollIntoView === 'function') sec.scrollIntoView({ block: 'start' })
        } catch { /* ignore */ }
      }, 40)
    } catch { /* ignore */ }
    return true
  } catch { return false }
}

function planFindBlock(chapter) {
  const f = planFindSync(chapter)
  const input = h('input', {
    class: 'wd-input wd-planfind-input', type: 'search', value: f.query || '',
    placeholder: '搜索当前大纲规划与其中链接的笔记…',
    'aria-label': '搜索当前大纲规划', 'data-focus-key': 'plan-find',
  })
  input.addEventListener('input', () => {
    const cur = planFindSync(chapter)
    cur.query = input.value
    planFindSchedule()
  })
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault()
      const cur = planFindSync(chapter)
      cur.query = input.value
      void planFindRun()
    } else if (e.key === 'Escape' && !e.isComposing) {
      if (input.value) {
        e.stopPropagation()
        input.value = ''
        const cur = planFindSync(chapter)
        cur.query = ''
        planFindResetResults()
        planFindPaintResults()
      } else { try { input.blur() } catch { /* ignore */ } }
    }
  })
  const btn = h('button', {
    class: 'wd-aw-mini-btn wd-planfind-btn', type: 'button',
    onClick: () => {
      const cur = planFindSync(chapter)
      cur.query = input.value
      void planFindRun()
    },
  }, f.busy ? '搜索中…' : '搜索')
  const results = h('div', { class: 'wd-planfind-results', dataset: { planFindResults: '1' } }, planFindResultsNodes(f))
  const editBtn = h('button', {
    class: 'wd-linkbtn wd-planfind-editbtn', type: 'button',
    title: '切到 ② 大纲编辑这一节',
    onClick: () => { planFindGoOutline(chapter) },
  }, '去 ② 大纲编辑本节')
  return h('div', { class: 'wd-planfind' },
    h('div', { class: 'wd-planfind-row' }, input, btn),
    h('div', { class: 'wd-planfind-editrow' }, editBtn),
    results,
  )
}
