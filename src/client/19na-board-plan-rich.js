/* ───────────────────────── ② 大纲规划稿：统一富文本编辑器 + 行内笔记链接 ─────────────────────────
 *
 * 规划稿复用章节 / 全文的 ProseMirror 编辑器与顶行 / 工具条 / 底栏，额外支持行内 `note_ref` 节点：
 *   - 从右栏拖入笔记 → 在落点插入一条笔记链接；
 *   - 点击笔记链接 → 在右栏打开笔记；Backspace / 选中删除只解除链接，不删除笔记；
 *   - 旧数据（plan 纯文本 + noteIds + noteGaps）首次打开时自动迁移为 planDoc；
 *   - plan 仍由 planDoc 派生（不含笔记链接文字），供 AI 提示词与旧逻辑使用。
 * 纯 Node 测试 / 无运行时环境退回静态渲染（仍展示笔记链接，可检查数据迁移）。
 */

let boardPlanEditors = new Map()      // key: context:nodeId -> { handle, nodeId, context, host, entry }
let boardActivePlanKey = null
let boardPlanChrome = null
let boardPlanSetPop = null
let boardPlanSetPopOff = null

function boardPlanResetEditors() {
  boardPlanCloseSettingsPopover()
  boardPlanEditors.clear()
  boardActivePlanKey = null
  boardPlanChrome = null
}

/** 释放某个编辑器实例时同步清理映射（releaseRichEditorHandle 调用）。 */
function boardPlanForgetHandle(handle) {
  if (!handle) return
  for (const [k, e] of Array.from(boardPlanEditors.entries())) {
    if (e && e.handle === handle) {
      boardPlanEditors.delete(k)
      if (boardActivePlanKey === k) boardActivePlanKey = null
    }
  }
}

function boardPlanKey(context, nodeId) {
  return String(context || 'board') + ':' + String(nodeId || '')
}

/* ── 规划稿 doc ↔ 旧字段 ── */

function boardPlanFindNote(noteId) {
  return (S.data.notes || []).find(n => n && n.id === noteId) || null
}

function boardPlanNoteAttrs(noteId, prevAttrs) {
  const n = boardPlanFindNote(noteId)
  if (!n) {
    return {
      noteId,
      label: String((prevAttrs && prevAttrs.label) || '笔记已删除').slice(0, 240),
      source: String((prevAttrs && prevAttrs.source) || '').slice(0, 160),
    }
  }
  return {
    noteId,
    label: (typeof noteCardLead === 'function' ? noteCardLead(n, 160) : (n.title || '未命名笔记')) || '未命名笔记',
    source: (typeof boardSourceLabel === 'function' ? boardSourceLabel(n) : '') || '',
  }
}

/** 纯文本（保留单换行硬断行、空行分段）→ 规划稿块数组。 */
function boardPlanTextToBlocks(text) {
  const src = String(text == null ? '' : text).replace(/\r\n?/g, '\n')
  if (!src.trim()) return []
  const blocks = []
  for (const chunk of src.split(/\n{2,}/)) {
    const lines = chunk.split('\n')
    const content = []
    lines.forEach((line, i) => {
      if (i && lines.length > 1) content.push({ type: 'hard_break' })
      if (line) content.push({ type: 'text', text: line })
    })
    if (content.some(x => x.type === 'text' && String(x.text || '').trim())) blocks.push({ type: 'paragraph', content })
  }
  return blocks
}

function boardPlanRefIds(node) {
  const doc = node && node.planDoc && typeof node.planDoc === 'object' ? node.planDoc : null
  return doc ? boardPlanRefIdsFromDoc(doc) : []
}

function boardPlanRefIdsFromDoc(doc) {
  const out = []
  const seen = new Set()
  const walk = nodes => {
    for (const n of Array.isArray(nodes) ? nodes : []) {
      if (!n || typeof n !== 'object') continue
      if (n.type === 'note_ref') {
        const id = String(n.attrs && n.attrs.noteId || '')
        if (id && !seen.has(id)) { seen.add(id); out.push(id) }
      }
      if (Array.isArray(n.content)) walk(n.content)
      if (n.type === 'table' || n.type === 'table_row') { /* content covered above */ }
    }
  }
  walk(doc && doc.content)
  return out
}

function boardPlanMapRefs(doc, fn) {
  const walk = nodes => (Array.isArray(nodes) ? nodes : []).map(n => {
    if (!n || typeof n !== 'object') return n
    const copy = Array.isArray(n.content) ? { ...n, content: walk(n.content) } : { ...n }
    if (n.type === 'note_ref') {
      const nextAttrs = fn({ ...(n.attrs || {}) })
      if (nextAttrs) copy.attrs = nextAttrs
    }
    return copy
  })
  return { ...(doc || { type: 'doc', content: [] }), content: walk(doc && doc.content) }
}

function boardPlanRemoveRefsFromDoc(doc, ids) {
  const drop = new Set((Array.isArray(ids) ? ids : []).map(String))
  if (!drop.size) return doc
  const cleanInline = nodes => {
    const out = []
    for (const n of Array.isArray(nodes) ? nodes : []) {
      if (!n || typeof n !== 'object') continue
      if (n.type === 'note_ref' && drop.has(String(n.attrs && n.attrs.noteId || ''))) continue
      if (n.type === 'hard_break') {
        if (!out.length || out[out.length - 1].type === 'hard_break') continue
      }
      out.push(Array.isArray(n.content) ? { ...n, content: cleanInline(n.content) } : n)
    }
    while (out.length && out[out.length - 1].type === 'hard_break') out.pop()
    return out
  }
  const walk = nodes => (Array.isArray(nodes) ? nodes : []).map(n => {
    if (!n || typeof n !== 'object') return n
    return Array.isArray(n.content) ? { ...n, content: n.type === 'paragraph' || n.type === 'heading' ? cleanInline(n.content) : walk(n.content) } : n
  })
  return { ...(doc || { type: 'doc', content: [] }), content: walk(doc && doc.content) }
}

/** 把旧版 plan 文本 + noteIds + noteGaps 迁移成规划稿 doc（保留分组文字、顺序与相邻合并）。 */
function boardPlanMigrateDoc(node) {
  const baseText = String(node.plan || '').trim() ? node.plan : (node.gist || '')
  const blocks = boardPlanTextToBlocks(baseText)
  const notes = typeof boardColumnAll === 'function' ? boardColumnAll(node.id) : []
  const gaps = (node.noteGaps && typeof node.noteGaps === 'object' && !Array.isArray(node.noteGaps)) ? node.noteGaps : {}
  let run = []
  const flushRun = () => {
    if (!run.length) return
    blocks.push({ type: 'paragraph', content: run })
    run = []
  }
  const pushGap = text => {
    if (typeof text !== 'string' || !text.trim()) return
    flushRun()
    blocks.push(...boardPlanTextToBlocks(text))
  }
  for (const n of notes) {
    if (!n || !n.id) continue
    if (gaps[n.id]) pushGap(gaps[n.id])
    if (run.length) run.push({ type: 'hard_break' })
    run.push({ type: 'note_ref', attrs: boardPlanNoteAttrs(n.id) })
  }
  flushRun()
  if (gaps['$']) pushGap(gaps['$'])
  return normalizeRichDoc({ type: 'doc', content: blocks })
}

/** 迁移 / 校正一个节点的规划稿：刷新笔记链接标题与来源，补齐 noteIds 中尚未出现在文档里的笔记。 */
function boardPlanDocForNode(node, opts) {
  if (!node) return normalizeRichDoc({ type: 'doc', content: [] })
  const o = opts || {}
  let doc
  if (node.planDoc && typeof node.planDoc === 'object' && node.planDoc.type === 'doc') {
    doc = normalizeRichDoc(node.planDoc)
  } else {
    doc = boardPlanMigrateDoc(node)
  }
  // 刷新链接快照标题 / 来源（笔记后来改了标题或 AI 摘要也能跟上）
  doc = boardPlanMapRefs(doc, attrs => boardPlanNoteAttrs(attrs.noteId, attrs))
  // 旧逻辑（＋挂到本章 / 关联弹窗）只写 noteIds：补齐到文档末尾，避免笔记不可见
  const refIds = boardPlanRefIdsFromDoc(doc)
  const missing = (Array.isArray(node.noteIds) ? node.noteIds : [])
    .filter(id => id && !refIds.includes(id) && boardPlanFindNote(id))
  if (missing.length) {
    const content = []
    missing.forEach((id, i) => {
      if (i) content.push({ type: 'hard_break' })
      content.push({ type: 'note_ref', attrs: boardPlanNoteAttrs(id) })
    })
    const last = doc.content[doc.content.length - 1]
    const canAppendInline = last && (last.type === 'paragraph' || last.type === 'heading')
    if (canAppendInline) {
      const prev = Array.isArray(last.content) ? last.content.slice() : []
      if (prev.length) prev.push({ type: 'hard_break' })
      doc = { ...doc, content: [...doc.content.slice(0, -1), { ...last, content: [...prev, ...content] }] }
    } else {
      doc = { ...doc, content: [...doc.content, { type: 'paragraph', content }] }
    }
  }
  doc = normalizeRichDoc(doc)
  if (o.persist !== false) {
    const had = !!(node.planDoc && typeof node.planDoc === 'object')
    if (had || !richDocIsEmpty(doc)) {
      node.planDoc = doc
      node.plan = richDocToPlainText(doc).slice(0, 50000)
      node.noteIds = boardPlanRefIdsFromDoc(doc)
    }
  }
  return doc
}

/** 打开 / 重绘时确保数据迁移；返回可直接挂载的 doc。 */
function boardPlanEnsureDoc(node) {
  return boardPlanDocForNode(node, { persist: true })
}

/** 编辑器内容变动：写回 planDoc、派生 plan（不含笔记链接文字）、同步 noteIds。 */
function boardPlanCommitDoc(nodeId, rawDoc) {
  const hit = findChapter(S.data.outline || [], nodeId)
  if (!hit) return null
  const doc = normalizeRichDoc(rawDoc)
  hit.node.planDoc = doc
  hit.node.plan = richDocToPlainText(doc).slice(0, 50000)
  if (hit.node.gist) hit.node.gist = ''
  hit.node.noteIds = boardPlanRefIdsFromDoc(doc)
  scheduleSave()
  return doc
}

/* ── 编辑器实例映射 / 激活态 ── */

function boardPlanEntryAlive(entry) {
  if (!entry || !entry.handle || !entry.handle.view) return false
  const dom = entry.handle.view.dom
  if (dom && typeof dom.isConnected === 'boolean' && !dom.isConnected) return false
  if (entry.host && typeof entry.host.isConnected === 'boolean' && !entry.host.isConnected) return false
  return true
}

function boardPlanAllEntries(context) {
  const out = []
  for (const [k, e] of Array.from(boardPlanEditors.entries())) {
    if (!boardPlanEntryAlive(e)) { boardPlanEditors.delete(k); continue }
    if (!context || e.context === context) out.push(e)
  }
  return out
}

function boardPlanEntryForNode(context, nodeId) {
  const key = boardPlanKey(context, nodeId)
  const e = boardPlanEditors.get(key)
  return boardPlanEntryAlive(e) ? e : null
}

/** 当前激活的规划编辑器；context 默认 board（② 大纲）。 */
function boardPlanActiveEntry(context) {
  const ctx = context || 'board'
  const cur = boardActivePlanKey ? boardPlanEditors.get(boardActivePlanKey) : null
  if (boardPlanEntryAlive(cur) && cur.context === ctx) return cur
  const list = boardPlanAllEntries(ctx)
  if (!list.length) return null
  const rootId = typeof orgChapterId === 'function' && ctx === 'board' ? orgChapterId() : null
  return list.find(e => e.nodeId === rootId) || list[0]
}

function boardPlanSetActive(entry) {
  if (!entry) return
  boardActivePlanKey = boardPlanKey(entry.context, entry.nodeId)
  if (entry.context === 'board') {
    try {
      if (rootEl && typeof rootEl.querySelectorAll === 'function') {
        for (const sec of rootEl.querySelectorAll('.wd-org-board .wd-plan-sec.is-active')) sec.classList.remove('is-active')
      }
      const sec = entry.host && entry.host.closest ? entry.host.closest('.wd-plan-sec') : null
      if (sec) sec.classList.add('is-active')
    } catch { /* ignore */ }
    boardPlanPaintChrome()
  }
}

/* ── 顶栏 / 工具条 / 底栏 ── */

function boardPlanGoChapterBody(node) {
  const live = node && node.id ? findChapter(S.data.outline || [], node.id) : null
  const target = live ? live.node : node
  if (!target) return
  try { if (typeof saveOutlineNow === 'function') saveOutlineNow() } catch { /* ignore */ }
  if (typeof boardOpenChapter === 'function') boardOpenChapter(target)
  try {
    setTimeout(() => { try { if (typeof focusDraftInput === 'function') focusDraftInput() } catch { /* ignore */ } }, 80)
  } catch { /* ignore */ }
}

function boardPlanCloseSettingsPopover() {
  if (boardPlanSetPopOff) { try { boardPlanSetPopOff() } catch { /* ignore */ } boardPlanSetPopOff = null }
  if (boardPlanSetPop) { try { boardPlanSetPop.remove() } catch { /* ignore */ } boardPlanSetPop = null }
}

function toggleBoardPlanSettingsPopover(anchor) {
  if (boardPlanSetPop) { boardPlanCloseSettingsPopover(); return }
  try { if (typeof closeAiPopover === 'function') closeAiPopover() } catch { /* ignore */ }
  try { if (typeof closeMenus === 'function') closeMenus() } catch { /* ignore */ }
  const active = boardPlanActiveEntry('board')
  const key = active ? active.nodeId : (typeof orgChapterId === 'function' ? orgChapterId() : null)
  const hit = findChapter(S.data.outline || [], key)
  if (!hit) return
  const node = hit.node
  const lvl = levelName(hit.depth)
  const title = nodeTitle(node, hit.depth)
  const reqArea = h('textarea', {
    class: 'wd-textarea wd-plan-req', rows: 3,
    placeholder: `本${lvl}要回应什么问题、侧重什么、哪些不展开（可选，供 AI 起草参考）`,
    'aria-label': '写作要求',
  })
  reqArea.value = node.requirement || ''
  const targetInput = h('input', {
    class: 'wd-input', type: 'number', min: '0', step: '100',
    placeholder: '如 3000', 'aria-label': '目标字数',
    value: node.targetWords ? String(node.targetWords) : '',
  })
  const saveNode = () => {
    const h2 = findChapter(S.data.outline || [], node.id)
    if (!h2) return
    h2.node.requirement = String(reqArea.value || '').slice(0, 5000)
    h2.node.targetWords = Math.max(0, Math.round(Number(targetInput.value) || 0))
    scheduleSave()
    boardPlanPaintChrome()
  }
  reqArea.addEventListener('input', saveNode)
  targetInput.addEventListener('input', saveNode)
  const pop = h('div', { class: 'wd-aipop wd-plan-setpop', role: 'dialog', 'aria-label': '写作设定' },
    h('div', { class: 'wd-plan-setpop-head' },
      h('span', { class: 'wd-aipop-label' }, '写作设定'),
      h('span', { class: 'wd-plan-setpop-target', title: title }, `「${title || `未命名${lvl}`}」`),
    ),
    h('label', { class: 'wd-plan-field wide' }, h('span', null, '写作要求'), reqArea),
    h('label', { class: 'wd-plan-field narrow' }, h('span', null, '目标字数'), targetInput),
    h('div', { class: 'wd-aipop-hint' }, '自动保存。只作写作要求与目标字数，不进入正文；也供 AI 起草参考。'),
  )
  document.body.appendChild(pop)
  boardPlanSetPop = pop
  try {
    const r = anchor.getBoundingClientRect()
    const pw = pop.offsetWidth || 360
    const ph = pop.offsetHeight || 210
    let top = r.bottom + 6
    if (top + ph > window.innerHeight - 8) top = Math.max(8, r.top - ph - 6)
    const left = Math.max(8, Math.min(Math.round(r.right - pw), window.innerWidth - pw - 8))
    pop.style.top = `${Math.round(top)}px`
    pop.style.left = `${Math.round(left)}px`
  } catch { /* ignore */ }
  try { anchor.setAttribute('aria-expanded', 'true') } catch { /* ignore */ }
  const onEsc = e => {
    if (e.key !== 'Escape') return
    e.preventDefault()
    boardPlanCloseSettingsPopover()
    try { anchor.focus() } catch { /* ignore */ }
  }
  const onDown = e => {
    if (!boardPlanSetPop) return
    if (boardPlanSetPop.contains(e.target) || anchor.contains(e.target)) return
    boardPlanCloseSettingsPopover()
  }
  try { document.addEventListener('keydown', onEsc) } catch { /* ignore */ }
  try { setTimeout(() => { try { document.addEventListener('mousedown', onDown) } catch { /* ignore */ } }, 0) } catch { /* ignore */ }
  boardPlanSetPopOff = () => {
    try { document.removeEventListener('keydown', onEsc) } catch { /* ignore */ }
    try { document.removeEventListener('mousedown', onDown) } catch { /* ignore */ }
    try { anchor.setAttribute('aria-expanded', 'false') } catch { /* ignore */ }
  }
  try { reqArea.focus() } catch { /* ignore */ }
}

function boardPlanBuildChrome(hit, sections) {
  const historyBar = typeof buildRichHistoryBar === 'function'
    ? buildRichHistoryBar(() => boardPlanActiveEntry('board'))
    : null
  const toolbarPaint = { paint: () => {} }
  const toolbar = typeof buildRichPlanToolbar === 'function'
    ? buildRichPlanToolbar(() => boardPlanActiveEntry('board'), toolbarPaint)
    : null
  const metaBtn = h('button', {
    class: 'wd-iconbtn wd-plan-setting-btn', type: 'button',
    title: '写作设定：当前小节的写作要求与目标字数（自动保存）',
    'aria-label': '写作设定',
    'aria-haspopup': 'dialog', 'aria-expanded': 'false',
    onClick: e => toggleBoardPlanSettingsPopover(e.currentTarget),
  }, ic('settings', 14), h('span', { class: 'wd-plan-setdot', 'aria-hidden': 'true' }))
  const primaryBtn = h('button', {
    class: 'wd-btn wd-btn-sm wd-btn-primary wd-plan-goto-btn', type: 'button',
    title: '跳到 ③ 章节，进入这一节的正文编辑',
    onClick: () => boardPlanGoChapterBody(hit.node),
  }, ic('pen', 13), h('span', null, '章节正文'))
  const aiPlanBtn = h('button', {
    class: 'wd-btn wd-btn-sm wd-plan-ai-btn', type: 'button',
    dataset: { aiAction: 'plan' },
    title: 'AI 结合本节写作要求与关联材料生成规划建议（先预览，确认后写入；应用前自动建快照）',
    onClick: e => {
      try { e.stopPropagation() } catch { /* ignore */ }
      const active = typeof boardPlanActiveEntry === 'function' ? boardPlanActiveEntry('board') : null
      const targetId = (active && active.nodeId) || hit.node.id
      if (typeof runAiPlanForChapter === 'function') runAiPlanForChapter(targetId)
    },
  }, ic('spark', 13), h('span', null, 'AI 规划'))
  const outlineAuditBtn = h('button', {
    class: 'wd-btn wd-btn-sm wd-plan-audit-btn', type: 'button',
    dataset: { aiAction: 'outline-audit' },
    title: '检查大纲与材料：哪些章节缺材料、哪些笔记可能挂错、相邻章节是否重复（只读）',
    onClick: e => {
      try { e.stopPropagation() } catch { /* ignore */ }
      if (typeof runOutlineAudit === 'function') runOutlineAudit()
    },
  }, h('span', null, '检查大纲'))
  // 顶行并为一行：保存/撤销/重做 ｜ 格式工具条 ｜ AI 规划 / 检查大纲 ｜ 写作设定 ｜ 章节正文
  const topbar = h('div', { class: 'wd-doc-toolbar wd-chapter-actions wd-plan-toolbar' },
    h('div', { class: 'wd-doc-toolbar-left wd-chapter-actions-left' }, historyBar),
    h('div', { class: 'wd-doc-toolbar-tools', dataset: { docTools: '1' } }, toolbar ? toolbar.el : null),
    h('span', { class: 'grow' }),
    aiPlanBtn,
    outlineAuditBtn,
    metaBtn,
    typeof buildFocusToolbarBtn === 'function' ? buildFocusToolbarBtn() : null,
    primaryBtn,
  )
  const wordEl = h('span', { class: 'wd-draft-words' }, '0 字')
  const noteEl = h('span', { class: 'wd-plan-foot-note' }, '0 条笔记')
  const foot = h('div', { class: 'wd-editor-foot wd-plan-foot' },
    wordEl,
    noteEl,
    h('span', { class: 'grow' }),
  )
  const chrome = {
    el: null, rootId: hit.node.id, sections: sections || [],
    metaBtn, wordEl, noteEl, historyBar, toolbarPaint,
  }
  const top = h('div', { class: 'wd-plan-chrome' }, topbar)
  chrome.el = top
  boardPlanChrome = chrome
  return { top, foot, chrome }
}

function boardPlanPaintChrome() {
  const chrome = boardPlanChrome
  if (!chrome || !chrome.el) return
  try {
    const active = boardPlanActiveEntry('board')
    const key = active ? active.nodeId : chrome.rootId
    const hit = findChapter(S.data.outline || [], key)
    if (hit && chrome.metaBtn) {
      const has = !!(String(hit.node.requirement || '').trim() || Number(hit.node.targetWords))
      chrome.metaBtn.classList.toggle('has-value', has)
      const dot = chrome.metaBtn.querySelector ? chrome.metaBtn.querySelector('.wd-plan-setdot') : null
      if (dot) dot.style.display = has ? '' : 'none'
      const label = has ? '写作设定：已填写（点击修改）' : '写作设定：当前小节的写作要求与目标字数（自动保存）'
      chrome.metaBtn.title = label
    }
    if (chrome.toolbarPaint && typeof chrome.toolbarPaint.paint === 'function') chrome.toolbarPaint.paint()
    if (chrome.historyBar && typeof chrome.historyBar._paint === 'function') chrome.historyBar._paint()
    let words = 0
    let notes = 0
    const seenNotes = new Set()
    for (const sec of chrome.sections || []) {
      const node = findChapter(S.data.outline || [], sec.node.id)
      const docObj = node ? boardPlanDocForNode(node.node, { persist: false }) : null
      if (!docObj) continue
      words += (typeof richDocWordCount === 'function' ? richDocWordCount(docObj) : 0)
      for (const id of boardPlanRefIdsFromDoc(docObj)) { if (!seenNotes.has(id)) { seenNotes.add(id); notes++ } }
    }
    if (chrome.wordEl) chrome.wordEl.textContent = `${words} 字`
    if (chrome.noteEl) chrome.noteEl.textContent = `${notes} 条笔记`
  } catch { /* ignore */ }
}

/** ② 大纲专用富文本工具条：与章节工具条同款样式 / 顺序；学术插入区改为大纲专属的「笔记」链接按钮。 */
function buildRichPlanToolbar(target, paintRef) {
  let noteBtn = null
  let searchBtn = null
  const paint = () => {
    try {
      const cur = target()
      const active = cur && cur.handle ? richEditorActiveState(cur.handle) : {}
      const disabled = !cur
      for (const btn of bar.querySelectorAll('.wd-rich-tool')) {
        btn.disabled = disabled
        const k = btn.getAttribute('data-rich-cmd')
        if (k) {
          const map = { bold: 'strong', italic: 'em', h2: 'h2', h3: 'h3', quote: 'quote', bullet: 'bullet', ordered: 'ordered' }
          const on = !disabled && !!(active && map[k] && active[map[k]])
          btn.classList.toggle('on', on)
          btn.setAttribute('aria-pressed', on ? 'true' : 'false')
        }
      }
      if (searchBtn) {
        const findOpen = !!(cur && cur.handle && typeof richEditorFindBarOpen === 'function' && richEditorFindBarOpen(cur.handle))
        searchBtn.classList.toggle('on', findOpen)
        searchBtn.setAttribute('aria-pressed', findOpen ? 'true' : 'false')
        const tip = findOpen ? '关闭查找 / 替换（Esc）' : '查找 / 替换当前规划（⌘F）'
        searchBtn.title = tip
        searchBtn.setAttribute('aria-label', tip)
      }
      paintRichHistoryBars()
    } catch { /* ignore */ }
  }
  if (paintRef) paintRef.paint = paint
  const withTarget = (fn, opts = {}) => () => {
    const cur = target()
    if (!cur || !cur.handle) return
    fn(cur)
    if (opts.focus !== false) { try { cur.handle.focus() } catch { /* ignore */ } }
    paint()
  }
  const cmd = name => withTarget(cur => execRichEditorCommand(cur.handle, name))
  const restoreFocus = () => { const cur = target(); if (cur && cur.handle) { try { cur.handle.focus() } catch { /* ignore */ } } }

  const styleGroup = h('div', { class: 'wd-rich-group wd-rich-group-format', role: 'group', 'aria-label': '文字格式' },
    richToolbarButton('B', '加粗（⌘B）', cmd('bold'), 'bold'),
    richToolbarButton('I', '斜体（⌘I）', cmd('italic'), 'italic'),
    richToolbarButton('H2', '二级标题', cmd('h2'), 'h2'),
    richToolbarButton('H3', '三级标题', cmd('h3'), 'h3'),
    richToolbarButton('❝', '引用块（blockquote）', cmd('quote'), 'quote'),
    richToolbarButton('•', '无序列表', cmd('bullet'), 'bullet'),
    richToolbarButton('1.', '有序列表', cmd('ordered'), 'ordered'),
  )
  noteBtn = richToolbarButton(h('span', { class: 'wd-rich-note-label' }, ic('note', 12), '笔记'), '插入笔记链接（从项目笔记中勾选，插到当前光标处）', () => {
    const cur = target()
    if (!cur || !cur.handle) return
    openLinksModal('note', cur.nodeId, {
      planMode: true,
      onApplied: res => boardPlanApplyPickerResult(cur.nodeId, res),
    })
  }, null, 'wd-rich-primary wd-rich-note-btn')
  noteBtn.setAttribute('data-rich-action', 'note-link')
  searchBtn = richToolbarButton(ic('search', 13), '查找 / 替换当前规划（⌘F）', () => {
    const cur = target()
    if (!cur || !cur.handle) return
    openCurrentEditorFindBar(cur.handle, true)
    paint()
  }, null, 'wd-rich-icon')
  searchBtn.setAttribute('data-rich-action', 'find')
  searchBtn.setAttribute('aria-pressed', 'false')
  const clearBtn = richToolbarButton(ic('clearFormat', 13), '清除格式（清除所选文字的格式）', cmd('clear'), null, 'wd-rich-icon')
  clearBtn.setAttribute('data-rich-action', 'clear')
  const moreBtn = richToolbarButton(ic('more', 14), '更多编辑操作', () => {
    openRichToolbarMenu(moreBtn, [
      { label: '链接…', desc: '给选中文字添加或修改超链接', action: () => {
        const cur = target()
        if (cur && cur.handle) insertRichLinkAtTarget(cur.handle)
      } },
    ], { label: '更多编辑操作', restoreFocus })
  }, null, 'wd-rich-icon')
  moreBtn.setAttribute('aria-haspopup', 'menu')
  moreBtn.setAttribute('aria-expanded', 'false')

  const insertGroup = h('div', { class: 'wd-rich-group wd-rich-group-insert', role: 'group', 'aria-label': '大纲插入' }, noteBtn)
  const toolsGroup = h('div', { class: 'wd-rich-group wd-rich-group-tools', role: 'group', 'aria-label': '编辑工具' },
    searchBtn, clearBtn, moreBtn)
  const bar = h('div', { class: 'wd-rich-toolbar wd-rich-cmd-toolbar wd-plan-rich-toolbar', role: 'toolbar', 'aria-label': '规划格式工具' },
    styleGroup,
    h('span', { class: 'wd-rich-sep' }),
    insertGroup,
    h('span', { class: 'wd-rich-sep' }),
    toolsGroup,
  )
  paint()
  return { el: bar, paint }
}

/* ── 笔记链接插入 / 点击 / 拖放 ── */

function boardPlanInsertNoteIntoEntry(entry, noteId, pos) {
  if (!entry || !entry.handle || !noteId) return false
  try {
    if (boardPlanRefIdsFromDoc(entry.handle.view.state.doc).includes(String(noteId))) {
      toast('这条笔记已经链接在本节了')
      return false
    }
  } catch { /* ignore */ }
  const attrs = boardPlanNoteAttrs(noteId)
  const ok = insertRichEditorMarker(entry.handle, 'note_ref', attrs, pos)
  if (ok) {
    try { entry.handle.focus() } catch { /* ignore */ }
    boardPlanPaintChrome()
  }
  return ok
}

function boardPlanAppendNoteRef(nodeId, noteId, context) {
  const hit = findChapter(S.data.outline || [], nodeId)
  if (!hit) return false
  const entry = boardPlanEntryForNode(context || 'board', nodeId)
  if (entry && entry.handle && entry.handle.view) {
    let pos
    try { pos = Math.max(0, entry.handle.view.state.doc.content.size - 1) } catch { pos = undefined }
    return boardPlanInsertNoteIntoEntry(entry, noteId, pos)
  }
  // 没有挂载编辑器（例如无运行时测试环境）：直接改 planDoc
  let doc = boardPlanEnsureDoc(hit.node)
  const attrs = boardPlanNoteAttrs(noteId)
  const last = doc.content[doc.content.length - 1]
  if (last && last.type === 'paragraph') {
    const content = Array.isArray(last.content) ? last.content.slice() : []
    if (content.length) content.push({ type: 'hard_break' })
    content.push({ type: 'note_ref', attrs })
    doc = { ...doc, content: [...doc.content.slice(0, -1), { ...last, content }] }
  } else {
    doc = { ...doc, content: [...doc.content, { type: 'paragraph', content: [{ type: 'note_ref', attrs }] }] }
  }
  boardPlanCommitDoc(nodeId, doc)
  return true
}

function boardPlanApplyPickerResult(nodeId, res) {
  const hit = findChapter(S.data.outline || [], nodeId)
  if (!hit) return
  const added = (res && res.added) || []
  const removed = (res && res.removed) || []
  const entry = boardPlanEntryForNode('board', nodeId) || boardPlanEntryForNode('material', nodeId)
  let handled = false
  if (entry && entry.handle && entry.handle.view) {
    if (removed.length) handled = removeRichEditorNoteRefs(entry.handle, removed) || handled
    for (const id of added) handled = boardPlanInsertNoteIntoEntry(entry, id) || handled
    if (!added.length && !removed.length) handled = true
    try { entry.handle.focus() } catch { /* ignore */ }
  }
  if (!handled) {
    let doc = boardPlanEnsureDoc(hit.node)
    doc = boardPlanRemoveRefsFromDoc(doc, removed)
    for (const id of added) {
      const refIds = boardPlanRefIdsFromDoc(doc)
      if (refIds.includes(id)) continue
      const last = doc.content[doc.content.length - 1]
      const nodeRef = { type: 'note_ref', attrs: boardPlanNoteAttrs(id) }
      if (last && last.type === 'paragraph') {
        const content = Array.isArray(last.content) ? last.content.slice() : []
        if (content.length) content.push({ type: 'hard_break' })
        content.push(nodeRef)
        doc = { ...doc, content: [...doc.content.slice(0, -1), { ...last, content }] }
      } else doc = { ...doc, content: [...doc.content, { type: 'paragraph', content: [nodeRef] }] }
    }
    boardPlanCommitDoc(nodeId, doc)
  }
  // 添加 / 移除后确保当前节点 noteIds 与文档一致
  try {
    if (entry && entry.handle && typeof entry.handle.getDoc === 'function') boardPlanCommitDoc(nodeId, entry.handle.getDoc())
  } catch { /* ignore */ }
  boardPlanPaintChrome()
  if (added.length) toast(`已插入 ${added.length} 条笔记链接`)
  else if (removed.length) toast(`已移除 ${removed.length} 条笔记链接（笔记本身保留）`)
}

function boardPlanOpenNoteLink(attrs, context) {
  const id = String(attrs && attrs.noteId || '')
  if (!id) return
  const n = boardPlanFindNote(id)
  if (!n) { toast('这条笔记已不存在', 'warn'); return }
  if (context === 'material' && typeof openPlanNoteInDock === 'function') openPlanNoteInDock(id)
  else if (typeof openLibDetail === 'function') openLibDetail('note', id)
}

/* ── 挂载 / 静态回退 ── */

/** 笔记链接可拖出（章节右栏规划拖到正文插入整条笔记文字）；事件委托在宿主上，兼容静态回退与 PM 节点。 */
function boardPlanInstallNoteRefDrag(host, context) {
  if (!host || host.dataset.planNoteDrag === '1' || !host.addEventListener) return
  host.dataset.planNoteDrag = '1'
  host.addEventListener('dragstart', e => {
    const el = e.target && e.target.closest ? e.target.closest('.wd-rd-note') : null
    if (!el || !host.contains(el)) return
    const id = el.getAttribute('data-note-id') || ''
    const n = boardPlanFindNote(id)
    if (!n) return
    try { e.stopPropagation() } catch { /* ignore */ }
    if (context === 'material' && typeof startMaterialDrag === 'function') {
      // 右栏规划：同时允许拖进正文（copy）与规划内调序（move），text/plain 保留整条笔记正文供落点使用
      startMaterialDrag(e, 'note', n, { effectAllowed: 'copyMove' })
    } else {
      try {
        e.dataTransfer.effectAllowed = 'copy'
        e.dataTransfer.setData('text/plain', id)
        e.dataTransfer.setData('application/x-wd-material', JSON.stringify({ kind: 'note', id }))
      } catch { /* ignore */ }
    }
    el.classList.add('is-dragging')
  })
  host.addEventListener('dragend', e => {
    const el = e.target && e.target.closest ? e.target.closest('.wd-rd-note') : null
    if (el) el.classList.remove('is-dragging')
  })
}

function boardPlanStaticBlock(doc, context, nodeId) {
  const wrap = h('div', { class: 'wd-plan-static wd-rich-pm', role: 'textbox', 'aria-label': '规划正文', 'aria-multiline': 'true' })
  const renderInline = (nodes, into) => {
    for (const n of Array.isArray(nodes) ? nodes : []) {
      if (!n) continue
      if (n.type === 'text') into.appendChild(h('span', null, String(n.text || '')))
      else if (n.type === 'hard_break') into.appendChild(h('br'))
      else if (n.type === 'note_ref') {
        const attrs = n.attrs || {}
        const el = h('span', {
          class: 'wd-rd-note', 'data-note-ref': '1', 'data-note-id': attrs.noteId || '', 'data-note-label': attrs.label || '',
          'data-note-source': attrs.source || '',
          title: `笔记链接：${attrs.label || '笔记'}${attrs.source ? ` · ${attrs.source}` : ''}（${context === 'material' ? '拖到正文可插入整条笔记文字，点击在右栏打开' : '点击打开笔记'}）`,
          role: 'link', tabindex: '0', draggable: 'true',
        }, attrs.label || '笔记')
        el.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); boardPlanOpenNoteLink(attrs, context) })
        into.appendChild(el)
      } else if (Array.isArray(n.content)) renderInline(n.content, into)
    }
  }
  const walk = nodes => {
    for (const n of Array.isArray(nodes) ? nodes : []) {
      if (!n) continue
      if (n.type === 'paragraph') {
        const p = h('p', { class: 'wd-plan-static-p' })
        if (!n.content || !n.content.length) p.appendChild(h('br'))
        else renderInline(n.content, p)
        wrap.appendChild(p)
      } else if (n.type === 'heading') {
        const hEl = h('h' + Math.max(1, Math.min(4, Number(n.attrs && n.attrs.level) || 2)))
        renderInline(n.content, hEl)
        wrap.appendChild(hEl)
      } else if (Array.isArray(n.content)) walk(n.content)
    }
  }
  walk(doc && doc.content)
  return wrap
}

function boardPlanInstallHostEvents(entry) {
  const host = entry.host
  const handle = entry.handle
  if (!host || !handle) return
  host.addEventListener('dragover', e => {
    if (!boardDrag) return
    e.preventDefault()
    e.stopPropagation()
    try { if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy' } catch { /* ignore */ }
    host.classList.add('is-note-over')
  })
  host.addEventListener('dragleave', e => {
    const to = e.relatedTarget
    if (to && host.contains(to)) return
    host.classList.remove('is-note-over')
  })
  host.addEventListener('drop', e => {
    if (!boardDrag) return
    e.preventDefault()
    e.stopPropagation()
    host.classList.remove('is-note-over')
    const dragged = boardDrag.noteId
    boardDrag = null
    if (typeof boardClearMark === 'function') boardClearMark()
    if (typeof boardSetDragging === 'function') boardSetDragging(false)
    if (!dragged) return
    let pos
    try {
      const coords = handle.view && typeof handle.view.posAtCoords === 'function'
        ? handle.view.posAtCoords({ left: e.clientX, top: e.clientY })
        : null
      if (coords && typeof coords.pos === 'number') pos = coords.pos
    } catch { /* ignore */ }
    if (boardPlanInsertNoteIntoEntry(entry, dragged, pos)) {
      toast(`已把笔记链接插入「${boardColTitle(entry.nodeId)}」`)
    }
  })
  host.addEventListener('keydown', e => {
    if (e.key === 'Escape') { try { handle.view.dom.blur() } catch { /* ignore */ } }
  })
}

function boardPlanMountHost(host, context) {
  if (!host || host.dataset.planMounted === '1') return null
  const nodeId = host.dataset.planNode
  if (!nodeId) return null
  const hit = findChapter(S.data.outline || [], nodeId)
  if (!hit) return null
  const node = hit.node
  const doc = boardPlanEnsureDoc(node)
  host.dataset.planMounted = '1'
  const ctx = context || host.dataset.planContext || 'board'
  if (!richEditorAvailable()) {
    boardPlanInstallNoteRefDrag(host, ctx)
    host.appendChild(boardPlanStaticBlock(doc, ctx, nodeId))
    return null
  }
  const placeholderText = `写本${levelName(hit.depth)}主旨与思路：先写什么、分几步、每步用哪些材料…`
  const mountEl = h('div', { class: 'wd-plan-rich-mount' })
  host.appendChild(mountEl)
  let entry = null
  const handle = mountRichEditor(mountEl, {
    doc,
    placeholder: placeholderText,
    ariaLabel: `${nodeTitle(node, hit.depth)}内容规划`,
    focusKey: `org-plan-${ctx}-${nodeId}`,
    onChange(nextDoc) {
      boardPlanCommitDoc(nodeId, nextDoc)
      boardPlanPaintChrome()
    },
    onFocus() { boardPlanSetActive(entry) },
    onSelectionChange() {
      if (boardActivePlanKey === boardPlanKey(ctx, nodeId)) boardPlanPaintChrome()
    },
    onNoteRefClick(attrs) { boardPlanOpenNoteLink(attrs, ctx) },
  })
  if (!handle) {
    host.dataset.planMounted = ''
    host.appendChild(boardPlanStaticBlock(doc, ctx, nodeId))
    return null
  }
  const chapter = findChapter(S.data.outline || [], nodeId)
  entry = {
    handle, nodeId, context: ctx, host, mountEl,
    chapter: chapter ? chapter.node : node,
    mode: 'plan',
    focus() { try { handle.focus() } catch { /* ignore */ } },
  }
  boardPlanEditors.set(boardPlanKey(ctx, nodeId), entry)
  // 点击宿主任意处也当作激活这一节（PM focus 可能被 preventDefault 拦截）
  host.addEventListener('mousedown', () => boardPlanSetActive(entry))
  boardPlanInstallHostEvents(entry)
  boardPlanInstallNoteRefDrag(host, ctx)
  return entry
}

/** DOM 挂载后再初始化编辑器；rootEl 在 render 完成后才包含 host。 */
function boardPlanQueueMount(container) {
  const run = () => {
    const scope = container && typeof container.querySelectorAll === 'function' ? container : rootEl
    if (!scope) return
    for (const host of scope.querySelectorAll('.wd-plan-rich-host[data-plan-node]')) {
      if (host.dataset.planMounted === '1') continue
      if (host.isConnected === false) continue
      try { boardPlanMountHost(host, host.dataset.planContext || 'board') } catch (e) { console.error('[writing-desk] plan editor mount failed', e) }
    }
    boardPlanPaintChrome()
  }
  try { setTimeout(run, 0) } catch { /* ignore */ }
}

/** ② 大纲 / ③ 右栏规划共用的一个小节：标题 +（右栏保留写作设定）+ 富文本规划稿。 */
function boardPlanRichSection(sec, opts) {
  const inMat = !!(opts && opts.inMaterial)
  const context = inMat ? 'material' : 'board'
  const nodeKey = sec.node.id
  const lvl = levelName(sec.depth)
  const doc = boardPlanEnsureDoc(sec.node)
  const noteCount = boardPlanRefIdsFromDoc(doc).length
  const metaDetails = inMat && typeof boardPlanMetaDetails === 'function' ? boardPlanMetaDetails(sec.node, nodeKey) : null
  const host = h('div', {
    class: 'wd-plan-rich-host',
    dataset: { planNode: nodeKey, planContext: context },
  })
  const hideHead = !inMat && sec.isRoot
  const header = hideHead ? null : h('header', { class: 'wd-plan-sec-head' },
    sec.number ? h('span', { class: 'wd-plan-sec-no' }, sec.number) : null,
    h('h3', { class: 'wd-plan-sec-title' }, sec.title),
    h('span', { class: 'wd-plan-sec-head-acts' },
      h('span', { class: 'wd-plan-sec-note-n' }, noteCount ? `${noteCount} 条笔记` : ''),
      h('button', {
        class: 'wd-iconbtn wd-plan-addbtn', type: 'button', title: '给这一节插入笔记链接', 'aria-label': '给这一节插入笔记链接',
        onClick: e => { e.stopPropagation(); openLinksModal('note', nodeKey, { planMode: true, onApplied: res => boardPlanApplyPickerResult(nodeKey, res) }) },
      }, ic('plus', 12)),
    ),
  )
  const secEl = h('section', {
    class: 'wd-plan-sec' + (sec.isRoot ? ' is-root' : '') + (sec.depth > 0 ? ' depth-' + Math.min(sec.depth, 3) : ''),
    dataset: { chapterId: nodeKey, depth: String(sec.depth) },
  }, header, metaDetails, host)
  // 拖到小节标题 / 空白处：把笔记链接追加到本节规划稿末尾
  secEl.addEventListener('dragover', e => {
    if (!boardDrag) return
    if (e.target && e.target.closest && e.target.closest('.wd-plan-rich-host')) return
    e.preventDefault()
    try { if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy' } catch { /* ignore */ }
    if (typeof boardSetMark === 'function') boardSetMark(secEl, 'drop-into')
  })
  secEl.addEventListener('dragleave', e => {
    if (!boardDrag) return
    const to = e.relatedTarget
    if (to && secEl.contains(to)) return
    if (typeof boardClearMark === 'function') boardClearMark()
  })
  secEl.addEventListener('drop', e => {
    if (!boardDrag) return
    if (e.target && e.target.closest && e.target.closest('.wd-plan-rich-host')) return
    e.preventDefault()
    boardPlanDropAppend(e, nodeKey, context)
  })
  return secEl
}

function boardPlanDropAppend(e, nodeKey, context) {
  const dragged = boardDrag ? boardDrag.noteId : null
  boardDrag = null
  if (typeof boardClearMark === 'function') boardClearMark()
  if (typeof boardSetDragging === 'function') boardSetDragging(false)
  if (!dragged) return
  if (boardPlanAppendNoteRef(nodeKey, dragged, context)) toast(`已把笔记链接插入「${boardColTitle(nodeKey)}」`)
}
/** 在文档末尾追加缺失的笔记链接（保持已有段落；已有链接去重）。 */
function boardPlanAppendRefsToDoc(doc, ids) {
  let out = normalizeRichDoc(doc)
  const existing = boardPlanRefIdsFromDoc(out)
  for (const id of Array.isArray(ids) ? ids : []) {
    if (!id || existing.includes(id) || !boardPlanFindNote(id)) continue
    existing.push(id)
    const ref = { type: 'note_ref', attrs: boardPlanNoteAttrs(id) }
    const last = out.content[out.content.length - 1]
    if (last && (last.type === 'paragraph' || last.type === 'heading')) {
      const content = Array.isArray(last.content) ? last.content.slice() : []
      if (content.length) content.push({ type: 'hard_break' })
      content.push(ref)
      out = { ...out, content: [...out.content.slice(0, -1), { ...last, content }] }
    } else {
      out = { ...out, content: [...out.content, { type: 'paragraph', content: [ref] }] }
    }
  }
  return normalizeRichDoc(out)
}

/** 右栏 ＋ / 笔记详情页脚 / 资料页等旧入口改动 noteIds 后，同步维护已有 planDoc 里的笔记链接。 */
function boardPlanSyncAssociation(node, addedIds, removedIds) {
  if (!node || !node.planDoc || typeof node.planDoc !== 'object') return
  let doc = normalizeRichDoc(node.planDoc)
  if (Array.isArray(removedIds) && removedIds.length) doc = boardPlanRemoveRefsFromDoc(doc, removedIds)
  if (Array.isArray(addedIds) && addedIds.length) doc = boardPlanAppendRefsToDoc(doc, addedIds)
  node.planDoc = doc
  node.plan = richDocToPlainText(doc).slice(0, 50000)
}
