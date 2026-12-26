/* ───────────────────────── ② 大纲规划稿：统一富文本编辑器 + 行内笔记链接 ─────────────────────────
 *
 * 规划稿复用章节 / 全文的 ProseMirror 编辑器与顶行 / 工具条 / 底栏，额外支持行内 `note_ref` 节点：
 *   - 从右栏拖入笔记 / 批注 / 对话 → 鼠标落点显示插入光标，松开即插入（笔记 = 全文；批注 = 摘录 + 自动引用；对话 = 对话文字）；
 *   - 点击笔记链接 → 在右栏打开笔记；Backspace / 选中删除只解除链接，不删除笔记；
 *   - 工具栏「笔记」按钮 / 小节 ＋ 按钮 → 在光标处插入行内笔记链接；
 *   - 旧数据（plan 纯文本 + noteIds + noteGaps）首次打开时自动迁移为 planDoc；
 *   - plan 仍由 planDoc 派生（不含笔记链接文字），供 AI 提示词与旧逻辑使用。
 * 纯 Node 测试 / 无运行时环境退回静态渲染（仍展示笔记链接，可检查数据迁移；拖放会追加到 planDoc）。
 */

function boardPlanResetEditors() {
  boardPlanCloseSettingsPopover()
  S.transient.boardPlanEditors.clear()
  S.transient.boardActivePlanKey = null
  S.transient.boardPlanChrome = null
}

/** 释放某个编辑器实例时同步清理映射（releaseRichEditorHandle 调用）。 */
function boardPlanForgetHandle(handle) {
  if (!handle) return
  for (const [k, e] of Array.from(S.transient.boardPlanEditors.entries())) {
    if (e && e.handle === handle) {
      S.transient.boardPlanEditors.delete(k)
      if (S.transient.boardActivePlanKey === k) S.transient.boardActivePlanKey = null
    }
  }
}

function boardPlanKey(context, nodeId) {
  return String(context || 'board') + ':' + String(nodeId || '')
}

/* ── 规划稿 doc ↔ 旧字段 ── */

/** 按 id 取笔记 / 批注卡：普通笔记或批注笔记返回笔记；批注条目的 annotationId 返回批注卡（兼容旧逐条批注笔记 id）。 */
function boardPlanFindNote(noteId) {
  try { return noteOrAnnoById(noteId) || null } catch { return (S.data.notes || []).find(n => n && n.id === noteId) || null }
}

function boardPlanNoteAttrs(noteId, prevAttrs) {
  const n = boardPlanFindNote(noteId)
  if (!n) {
    return {
      noteId,
      label: clipNoteText((prevAttrs && prevAttrs.label) || '笔记已删除', NOTE_LINK_LABEL_MAX),
      source: String((prevAttrs && prevAttrs.source) || '').slice(0, 160),
    }
  }
  return {
    noteId,
    label: noteLinkLabel(n) || '未命名笔记',
    source: (boardSourceLabel(n)) || '',
  }
}

/** 对话链接节点属性（拖入大纲 / 工具栏插入共用）：对话标题最多 36 字，超长加「…」。 */
function boardPlanChatAttrs(chatId, prevAttrs) {
  const s = boardPlanFindChat(chatId)
  const rawTitle = s ? String(s.title || '').trim() : ''
  const label = clipNoteText(rawTitle || (prevAttrs && prevAttrs.label) || '新对话', NOTE_LINK_LABEL_MAX)
  return { chatId: String(chatId || ''), label }
}

/** 批次 12：批注引用节点属性——显示文献引文/出处（不是摘录正文），点击打开右栏批注卡片。 */
/** 批注引用链接的显示文案：`“批注内容”（文献引用）`（批次 12 修正：正文摘录在前，文献出处放括号里）。 */
function boardPlanAnnoLabel(n, cite, fallback) {
  let quote = ''
  try { quote = annotationQuoteText(n)} catch { quote = '' }
  quote = String(quote || '').replace(/\s+/g, ' ').trim()
  if (quote.length > 80) quote = quote.slice(0, 80) + '…'
  const rawCite = String((cite && cite.preview) || fallback || '').trim()
  // 引用预览 APA 自带括号（(作者, 年, p. N)）；去掉外层括号后统一套一层中文括号，避免双层括号
  const bareCite = rawCite.replace(/^[（(]\s*([\s\S]*?)\s*[）)]$/, '$1').trim()
  let label = quote ? `“${quote}”` : ''
  if (bareCite) label += `（${bareCite}）`
  return (label || '批注').slice(0, 300)
}

function boardPlanAnnoAttrs(annoId, prevAttrs) {
  const p = prevAttrs || {}
  // 批注笔记化：anno_ref 的 noteId 指向所属批注笔记（book.id），annotationId 指向其中一条批注；
  // 旧节点只有 noteId（旧逐条批注笔记 id），通过 legacyNoteId 仍能反查到条目。
  const legacyOnly = !annoId && (p.noteId || p.annotationId)
  const lookupId = String(annoId || p.annotationId || p.noteId || '')
  const n = lookupId ? boardPlanFindNote(lookupId) : null
  const isCard = !!(n && n.annoEntry)
  if (!n || (n.kind !== 'zotero-annotation')) {
    const noteId = String(p.noteId || (n && n.id) || lookupId)
    const annotationId = String(p.annotationId || (isCard ? n.id : '') || '')
    const out = { noteId, label: String(p.label || '批注已删除').slice(0, 300), key: String(p.key || ''), locator: String(p.locator || '') }
    if (annotationId) out.annotationId = annotationId
    return out
  }
  const cite = annotationCitationFor(n)
  const fallback = annoSourceHeading(n)
  const label = boardPlanAnnoLabel(n, cite, fallback)
  const noteId = isCard ? String(n.bookId || p.noteId || '') : String(n.id)
  const annotationId = isCard ? String(n.id) : (legacyOnly ? '' : '')
  const out = { noteId, label, key: String((cite && cite.key) || ''), locator: String((cite && cite.locator) || '') }
  if (annotationId) out.annotationId = annotationId
  return out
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

/** 规划稿是否含行内链接 / 引用节点（无正文字符也不能被归一成空段）。 */
function boardPlanHasInlineRef(doc) {
  const refs = ['note_ref', 'anno_ref', 'chat_ref', 'citation', 'xref']
  const walk = nodes => (Array.isArray(nodes) ? nodes : []).some(n => !!n && (refs.includes(n.type) || (Array.isArray(n.content) && walk(n.content))))
  return walk(doc && doc.content)
}

function boardPlanMapRefs(doc, fn, onlyType) {
  const walk = nodes => (Array.isArray(nodes) ? nodes : []).map(n => {
    if (!n || typeof n !== 'object') return n
    const copy = Array.isArray(n.content) ? { ...n, content: walk(n.content) } : { ...n }
    if (!onlyType ? n.type === 'note_ref' : n.type === onlyType) {
      const nextAttrs = fn({ ...(n.attrs || {}) }, n.type)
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
  const notes = boardColumnAll(node.id)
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

/** 迁移 / 校正一个节点的规划稿：刷新笔记 / 批注 / 对话链接文案，补齐 noteIds 中尚未出现在文档里的笔记。 */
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
  // 批次 12 修正：旧版 anno_ref 只存了引用出处；按当前批注内容刷新为「“内容”（引用）」
  doc = boardPlanMapRefs(doc, (attrs, type) => (type === 'anno_ref' ? boardPlanAnnoAttrs(attrs.annotationId || attrs.noteId, attrs) : null), 'anno_ref')
  // 对话标题 / 旧版超长链接文案随打开刷新到统一的 36 字规则
  doc = boardPlanMapRefs(doc, (attrs, type) => (type === 'chat_ref' ? boardPlanChatAttrs(attrs.chatId, attrs) : null), 'chat_ref')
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
  if (projectIsArchived()) return null
  const hit = findChapter(S.data.outline || [], nodeId)
  if (!hit) return null
  let doc = normalizeRichDoc(rawDoc)
  // 纯空白规划（只剩回车 / 空格）归一成单个空段落，避免空态残留多行空段、占位与光标错位
  if (!richDocToPlainText(doc).trim() && !boardPlanHasInlineRef(doc)) doc = normalizeRichDoc({ type: 'doc', content: [{ type: 'paragraph' }] })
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
  for (const [k, e] of Array.from(S.transient.boardPlanEditors.entries())) {
    if (!boardPlanEntryAlive(e)) { S.transient.boardPlanEditors.delete(k); continue }
    if (!context || e.context === context) out.push(e)
  }
  return out
}

function boardPlanEntryForNode(context, nodeId) {
  const key = boardPlanKey(context, nodeId)
  const e = S.transient.boardPlanEditors.get(key)
  return boardPlanEntryAlive(e) ? e : null
}

/** 当前激活的规划编辑器；context 默认 board（② 大纲）。 */
function boardPlanActiveEntry(context) {
  const ctx = context || 'board'
  const cur = S.transient.boardActivePlanKey ? S.transient.boardPlanEditors.get(S.transient.boardActivePlanKey) : null
  if (boardPlanEntryAlive(cur) && cur.context === ctx) return cur
  const list = boardPlanAllEntries(ctx)
  if (!list.length) return null
  const rootId = ctx === 'board' ? orgChapterId() : null
  return list.find(e => e.nodeId === rootId) || list[0]
}


function boardPlanSetActive(entry) {
  if (!entry) return
  S.transient.boardActivePlanKey = boardPlanKey(entry.context, entry.nodeId)
  if (entry.context === 'material') { try { boardPaintMaterialPlanTools() } catch { /* ignore */ } }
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
  try { saveOutlineNow() } catch { /* ignore */ }
  boardOpenChapter(target)
  try {
    setTimeout(() => { try { focusDraftInput() } catch { /* ignore */ } }, 80)
  } catch { /* ignore */ }
}

function boardPlanCloseSettingsPopover() {
  if (S.transient.boardPlanSetPopOff) { try { S.transient.boardPlanSetPopOff() } catch { /* ignore */ } S.transient.boardPlanSetPopOff = null }
  if (S.transient.boardPlanSetPop) { try { S.transient.boardPlanSetPop.remove() } catch { /* ignore */ } S.transient.boardPlanSetPop = null }
}

function toggleBoardPlanSettingsPopover(anchor) {
  if (projectIsArchived()) { toast('项目已归档，当前为只读；取消归档后才能修改写作设定', 'warn'); return }
  if (S.transient.boardPlanSetPop) { boardPlanCloseSettingsPopover(); return }
  try { closeAiPopover() } catch { /* ignore */ }
  try { closeMenus() } catch { /* ignore */ }
  const active = boardPlanActiveEntry('board')
  const key = active ? active.nodeId : (orgChapterId())
  const hit = findChapter(S.data.outline || [], key)
  if (!hit) return
  const node = hit.node
  const lvl = levelName(hit.depth)
  const title = nodeTitle(node, hit.depth)
  const archived = projectIsArchived()
  const reqArea = h('textarea', {
    class: 'wd-textarea wd-plan-req', rows: 3, readOnly: archived,
    placeholder: `本${lvl}要回应什么问题、侧重什么、哪些不展开（可选，供 AI 起草参考）`,
    'aria-label': '写作要求',
  })
  reqArea.value = node.requirement || ''
  const targetHint = h('div', { class: 'wd-field-err wd-plan-target-hint', dataset: { targetHint: '1' }, role: 'alert' })
  const targetInput = h('input', {
    class: 'wd-input', type: 'text', inputmode: 'numeric', pattern: '[0-9]*', autocomplete: 'off',
    placeholder: '如 3000', 'aria-label': '目标字数', disabled: archived,
    value: node.targetWords ? String(node.targetWords) : '',
  })
  const saveReq = () => {
    if (archived) return
    const h2 = findChapter(S.data.outline || [], node.id)
    if (!h2) return
    h2.node.requirement = String(reqArea.value || '').slice(0, 5000)
    scheduleSave()
    boardPlanPaintChrome()
  }
  reqArea.addEventListener('input', saveReq)
  // 4.3：目标字数走统一的数字校验（非法输入失焦清空并说明，不静默写 0）
  bindTargetWordsInput(targetInput, targetHint, () => { const h2 = findChapter(S.data.outline || [], node.id); return h2 ? h2.node.targetWords : 0 }, v => {
    if (archived) return
    const h2 = findChapter(S.data.outline || [], node.id)
    if (!h2) return
    h2.node.targetWords = v
    scheduleSave()
    boardPlanPaintChrome()
  })
  const pop = h('div', { class: 'wd-aipop wd-plan-setpop', role: 'dialog', 'aria-label': '写作设定' },
    h('div', { class: 'wd-plan-setpop-head' },
      h('span', { class: 'wd-aipop-label' }, '写作设定'),
      h('span', { class: 'wd-plan-setpop-target', title: title }, `「${title || `未命名${lvl}`}」`),
    ),
    h('label', { class: 'wd-plan-field wide' }, h('span', null, '写作要求'), reqArea),
    h('label', { class: 'wd-plan-field narrow' }, h('span', null, '目标字数'), targetInput),
    targetHint,
    h('div', { class: 'wd-aipop-hint' }, '自动保存。只作写作要求与目标字数，不进入正文；也供 AI 起草参考。'),
  )
  document.body.appendChild(pop)
  S.transient.boardPlanSetPop = pop
  try {
    const r = anchor.getBoundingClientRect()
    const pw = pop.offsetWidth || 360
    const ph = pop.offsetHeight || 210
    let top = r.bottom + 6
    // 4.6：浮层不压住当前小节的标题行——下移到小节标题栏（.wd-plan-sec-head）以下，再按右缘对齐按钮
    try {
      const active = boardPlanActiveEntry('board')
      const secEl = active && active.host && active.host.closest ? active.host.closest('.wd-plan-sec') : null
      const headEl = secEl && secEl.querySelector ? secEl.querySelector('.wd-plan-sec-head') : null
      const hr = headEl && headEl.getBoundingClientRect ? headEl.getBoundingClientRect() : null
      if (hr && hr.bottom > top) top = hr.bottom + 6
      // ② 大纲根小节不渲染 .wd-plan-sec-head，标题在纸卡头的 .wd-board-head 里；同样不能让浮层压住
      const boardEl = anchor.closest ? anchor.closest('.wd-org-board') : null
      const boardHead = boardEl && boardEl.querySelector ? boardEl.querySelector('.wd-board-head') : null
      const br = boardHead && boardHead.getBoundingClientRect ? boardHead.getBoundingClientRect() : null
      if (br && br.bottom > top && br.top >= r.top) top = br.bottom + 6
    } catch { /* ignore */ }
    if (top + ph > window.innerHeight - 8) top = Math.max(8, r.top - ph - 6)
    const left = Math.max(8, Math.min(Math.round(r.right - pw), window.innerWidth - pw - 8))
    pop.style.top = `${Math.round(top)}px`
    pop.style.left = `${Math.round(left)}px`
  } catch { /* ignore */ }
  try { anchor.setAttribute('aria-expanded', 'true') } catch { /* ignore */ }
  const onEsc = e => {
    if (e.key !== 'Escape' || e.isComposing) return
    e.preventDefault()
    boardPlanCloseSettingsPopover()
    try { anchor.focus() } catch { /* ignore */ }
  }
  const onDown = e => {
    if (!S.transient.boardPlanSetPop) return
    if (S.transient.boardPlanSetPop.contains(e.target) || anchor.contains(e.target)) return
    boardPlanCloseSettingsPopover()
  }
  try { document.addEventListener('keydown', onEsc) } catch { /* ignore */ }
  try { setTimeout(() => { try { if (S.transient.boardPlanSetPop !== pop) return; document.addEventListener('mousedown', onDown) } catch { /* ignore */ } }, 0) } catch { /* ignore */ }
  S.transient.boardPlanSetPopOff = () => {
    try { document.removeEventListener('keydown', onEsc) } catch { /* ignore */ }
    try { document.removeEventListener('mousedown', onDown) } catch { /* ignore */ }
    try { anchor.setAttribute('aria-expanded', 'false') } catch { /* ignore */ }
  }
  try { reqArea.focus() } catch { /* ignore */ }
}

function boardPlanBuildChrome(hit, sections) {
  const historyBar = buildRichHistoryBar(() => boardPlanToolbarEntry('board'))
  const toolbarPaint = { paint: () => {} }
  const toolbar = buildRichPlanToolbar(() => boardPlanToolbarEntry('board'), toolbarPaint)
  const metaBtn = buildDocActionBtn({
    tone: 'secondary', icon: 'settings', label: '写作设定', labelClass: 'wd-plan-setting-label',
    className: 'wd-plan-setting-btn', title: '写作设定：当前小节的写作要求与目标字数（自动保存）',
    ariaLabel: '写作设定', haspopup: 'dialog', expanded: false,
    onClick: e => toggleBoardPlanSettingsPopover(e.currentTarget),
  })
  const primaryBtn = buildDocActionBtn({
    tone: 'primary', icon: 'pen', label: '章节正文', className: 'wd-plan-goto-btn',
    title: tr('跳到 ③ 章节，进入这一节的正文编辑'),
    onClick: () => boardPlanGoChapterBody(hit.node),
  })
  const aiwBtn = buildPlanAiWritingButton(hit.node.id)
  // 顶行并为一行：保存/撤销/重做 + 专注（纯图标在左）｜ 格式工具条 ｜ 主按钮（章节正文）+ 描边次按钮（写作设定）
  // 与 ③ 章节 / ④ 全稿同一槽位语法：右侧固定「主按钮（蓝底）在左、描边次按钮在右」
  const topbar = h('div', { class: 'wd-doc-toolbar wd-chapter-actions wd-plan-toolbar' },
    h('div', { class: 'wd-doc-toolbar-left wd-chapter-actions-left' },
      historyBar,
      h('span', { class: 'wd-doc-sep', 'aria-hidden': 'true' }),
      buildFocusToolbarBtn(),
      aiwBtn,
    ),
    h('div', { class: 'wd-doc-toolbar-tools', dataset: { docTools: '1' } }, toolbar ? toolbar.el : null),
    h('span', { class: 'grow' }),
    primaryBtn,
    metaBtn,
  )
  const wordEl = h('span', { class: 'wd-draft-words' }, '0 字')
  const noteEl = h('span', { class: 'wd-plan-foot-note' }, '0 条笔记')
  const foot = h('div', { class: 'wd-editor-foot wd-plan-foot' },
    wordEl,
    h('span', { class: 'wd-plan-foot-sep', 'aria-hidden': 'true' }, '·'),
    noteEl,
    h('span', { class: 'grow' }),
  )
  const chrome = {
    el: null, rootId: hit.node.id, sections: sections || [],
    metaBtn, wordEl, noteEl, historyBar, toolbarPaint,
  }
  const top = h('div', { class: 'wd-plan-chrome' }, topbar)
  chrome.el = top
  S.transient.boardPlanChrome = chrome
  return { top, foot, chrome }
}

/** 就地刷新 ③ 右栏规划工具条状态（不依赖 ② 中栏 chrome 是否存在）。 */
function boardPaintMaterialPlanTools() {
  try {
    if (typeof document === 'undefined' || !document.querySelectorAll) return
    for (const el of Array.from(document.querySelectorAll('.wd-mat-plan-tools'))) {
      if (el && el.isConnected !== false && typeof el._paint === 'function') el._paint()
    }
  } catch { /* ignore */ }
}

function boardPlanPaintChrome() {
  boardPaintMaterialPlanTools()
  const chrome = S.transient.boardPlanChrome
  if (!chrome || !chrome.el) return
  try {
    const active = boardPlanActiveEntry('board')
    const key = active ? active.nodeId : chrome.rootId
    const hit = findChapter(S.data.outline || [], key)
    if (hit && chrome.metaBtn) {
      const has = !!(String(hit.node.requirement || '').trim() || Number(hit.node.targetWords))
      chrome.metaBtn.classList.toggle('has-value', has)
      const label = has ? '写作设定：已填写（点击修改）' : '写作设定：当前小节的写作要求与目标字数（自动保存）'
      chrome.metaBtn.title = tr(label)
    }
    if (chrome.toolbarPaint && typeof chrome.toolbarPaint.paint === 'function') chrome.toolbarPaint.paint()
    if (chrome.historyBar && typeof chrome.historyBar._paint === 'function') chrome.historyBar._paint(); try { refreshOutlineProgress() } catch { /* ignore */ }
    let words = 0
    let notes = 0
    const seenNotes = new Set()
    for (const sec of chrome.sections || []) {
      const node = findChapter(S.data.outline || [], sec.node.id)
      const docObj = node ? boardPlanDocForNode(node.node, { persist: false }) : null
      if (!docObj) continue
      words += (richDocWordCount(docObj))
      for (const id of boardPlanRefIdsFromDoc(docObj)) { if (!seenNotes.has(id)) { seenNotes.add(id); notes++ } }
    }
    if (chrome.wordEl) chrome.wordEl.textContent = `${words} 字`
    if (chrome.noteEl) chrome.noteEl.textContent = `${notes} 条笔记`
  } catch { /* ignore */ }
}

/** ② 大纲专用富文本工具条：复用与章节 / 全稿同一套 buildRichCommandToolbar，只把插入区换成「笔记」链接按钮。 */
function buildRichPlanToolbar(target, paintRef) {
  const tb = buildRichCommandToolbar(target, paintRef, 'wd-plan-rich-toolbar', '规划格式工具', {
    planMode: true,
    findDesc: '在当前规划里查找、替换（⌘F）',
    applyPlanPickerResult: (nodeId, res) => boardPlanApplyPickerResult(nodeId, res),
  })
  try { tb.el.title = translateText('规划格式工具：点击正文开始编辑后可用') } catch { /* ignore */ }
  return tb
}

/* ── 笔记链接插入 / 点击 / 拖放 ── */

/** 无规划编辑器 / 测试环境兜底：直接给节点的 planDoc 追加 note_ref 并提交（已存在则不重复加）。 */
function appendNoteRefToPlan(node, noteId) {
  if (!node) return
  let doc = boardPlanEnsureDoc(node)
  const refIds = boardPlanRefIdsFromDoc(doc)
  if (!refIds.includes(noteId)) {
    const last = doc.content[doc.content.length - 1]
    const refNode = { type: 'note_ref', attrs: boardPlanNoteAttrs(noteId) }
    if (last && last.type === 'paragraph') {
      const content = Array.isArray(last.content) ? last.content.slice() : []
      if (content.length) content.push({ type: 'hard_break' })
      content.push(refNode)
      doc = normalizeRichDoc({ ...doc, content: [...doc.content.slice(0, -1), { ...last, content }] })
    } else doc = normalizeRichDoc({ ...doc, content: [...(doc.content || []), { type: 'paragraph', content: [refNode] }] })
    boardPlanCommitDoc(node.id, doc)
  }
}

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
