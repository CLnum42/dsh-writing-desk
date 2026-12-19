/* ───────────────────────── 章节写作区：结构化富文本（P2） ───────────────────────── */

/*
 * 「章节」视图的正文编辑面：有 ProseMirror bundle 时用富文本编辑器，文档源是 chapter.doc，
 * 同时把派生 Markdown 写回 chapter.draft（兼容统计、注释、引用校验、导出、版本快照）。
 * 纯 Node 测试或超大章节退回 19q 的 textarea（无 bundle / > 20 万字符）。
 * 注释用 comment_ref 节点、文献引用用 citation 节点；`[^n]` / `[[cite:key]]` 文本输入会自动转成结构节点。
 */

const richChapterEditors = new Map()
let richDocStructureSyncing = false
const RICH_CHAPTER_FALLBACK_CHARS = 200000
let activeRichBodyId = null
let unifiedBodyBar = null

function unregisterRichChapterHandle(handle) {
  for (const [cid, entry] of Array.from(richChapterEditors.entries())) {
    if (entry && entry.handle === handle) {
      richChapterEditors.delete(cid)
      if (entry.mode === 'body' && activeRichBodyId === cid) activeRichBodyId = null
    }
  }
  paintUnifiedBodyRichToolbar()
}

function richChapterFallbackReason(chapter) {
  if (!chapter) return true
  if (!richEditorAvailable()) return true
  if (chapter._richFailed) return true
  return String(chapter.draft || '').length > RICH_CHAPTER_FALLBACK_CHARS
}

/** 外部文本入口改了 chapter.draft 时，重新生成 chapter.doc，保证两边一致。 */
function reconcileRichChapterDoc(chapter) {
  if (!chapter) return
  if (!chapter.doc || typeof chapter.doc !== 'object') {
    if (chapter.draft) { try { chapter.doc = normalizeRichDoc(markdownToRichDoc(String(chapter.draft || ''))) } catch { /* keep */ } }
    return
  }
  let derived = ''
  try { derived = richDocToMarkdown(chapter.doc) } catch { derived = '' }
  if (derived !== String(chapter.draft || '')) {
    try { chapter.doc = normalizeRichDoc(markdownToRichDoc(String(chapter.draft || ''))) } catch { /* keep */ }
  }
}

/** 给 19q 的 syncDraftTextarea 用：把外部改动同步进正在挂载的富文本编辑器。 */
function syncRichChapterText(chapter) {
  if (!chapter) return false
  const entry = richChapterEditors.get(chapter.id)
  if (!entry || !entry.handle) return false
  let derived = ''
  try { derived = richDocToMarkdown(chapter.doc) } catch { derived = '' }
  if (derived === String(chapter.draft || '')) return true
  try {
    chapter.doc = normalizeRichDoc(markdownToRichDoc(String(chapter.draft || '')))
    entry.handle.setDoc(chapter.doc)
    entry.paint()
    return true
  } catch { return false }
}

function richChapterSelection(view) {
  try {
    const { from, to } = view.state.selection
    return { from, to, text: from === to ? '' : view.state.doc.textBetween(from, to, ' ') }
  } catch { return { from: 0, to: 0, text: '' } }
}

/** 按 doc 中 comment_ref 的出现顺序重排 marker，并让 chapter.comments 与之对应；孤立注释 marker 归 0。 */
function renumberRichChapter(chapter, handle) {
  if (!chapter || !handle) return
  const list = commentsOf(chapter)
  const doc = handle.getDoc()
  const byMarker = new Map()
  for (const c of list) {
    const m = Number(c.marker) || 0
    if (m > 0 && !byMarker.has(m)) byMarker.set(m, c)
  }
  const used = new Set()
  let seq = 0
  const walk = nodes => {
    if (!Array.isArray(nodes)) return
    for (let i = nodes.length - 1; i >= 0; i--) {
      const node = nodes[i]
      if (!node || typeof node !== 'object') continue
      if (node.type === 'comment_ref') {
        const c = byMarker.get(Number(node.attrs && node.attrs.marker))
        if (!c || used.has(c.id)) { nodes.splice(i, 1); continue }
        used.add(c.id)
        seq++
        c.marker = seq
        node.attrs = { ...(node.attrs || {}), marker: seq }
      } else if (Array.isArray(node.content)) {
        walk(node.content)
      }
    }
  }
  walk(doc.content)
  // 修正顺序：上面从后往前遍历会让编号倒序；改为再按顺序扫描一次
  seq = 0; used.clear()
  const ordered = []
  const scan = nodes => {
    if (!Array.isArray(nodes)) return
    for (const node of nodes) {
      if (!node || typeof node !== 'object') continue
      if (node.type === 'comment_ref') {
        const old = Number(node.attrs && node.attrs.marker)
        const c = list.find(x => Number(x.marker) === old && !used.has(x.id))
        if (!c) continue
        used.add(c.id); seq++
        c.marker = seq
        node.attrs = { ...(node.attrs || {}), marker: seq }
        ordered.push(c)
      } else if (Array.isArray(node.content)) scan(node.content)
    }
  }
  scan(doc.content)
  for (const c of list) if (!used.has(c.id)) c.marker = 0
  try { handle.setDoc(doc) } catch { /* ignore */ }
  chapter.doc = normalizeRichDoc(doc)
  chapter.draft = richDocToMarkdown(chapter.doc)
  scheduleSave()
  refreshDraftMeta()
  if (typeof refreshChapterCommitChip === 'function') { try { refreshChapterCommitChip(chapter) } catch { /* ignore */ } }
}

function createRichChapterComment(handle, chapter, anchorEl) {
  if (!handle || !chapter) return
  closeRichCommentPopover()
  const sel = richChapterSelection(handle.view)
  const list = commentsOf(chapter)
  const maxMarker = list.reduce((m, c) => Math.max(m, Number(c.marker) || 0), 0)
  const marker = maxMarker + 1
  const now = new Date().toISOString()
  const comment = {
    id: newCommentId(), marker, body: '',
    quote: sel.text.replace(/\s+/g, ' ').trim().slice(0, 120),
    exportable: true, createdAt: now, updatedAt: now,
  }
  chapter.comments = [...list, comment]
  if (!insertRichEditorMarker(handle, 'comment_ref', { marker })) {
    chapter.comments = list
    return
  }
  renumberRichChapter(chapter, handle)
  const created = commentsOf(chapter).find(c => c.id === comment.id) || comment
  // 从工具条新建时，卡片贴到刚插入的正文注释标记旁，而不是停在顶部工具条按钮下面
  let anchor = anchorEl
  try {
    const markerEl = handle.view && handle.view.dom ? handle.view.dom.querySelector(`[data-comment-marker="${marker}"]`) : null
    if (markerEl) anchor = markerEl
  } catch { /* ignore */ }
  openRichCommentPopover(anchor || (handle.view && handle.view.dom), handle, chapter, created, { isNew: true })
}

let activeRichCommentCloser = null
function closeRichCommentPopover() {
  if (typeof activeRichCommentCloser === 'function') { try { activeRichCommentCloser() } catch { /* ignore */ } activeRichCommentCloser = null }
  try { document.querySelectorAll('.wd-comment-pop').forEach(el => el.remove()) } catch { /* ignore */ }
}

let activeCommentCitePopCloser = null
function closeCommentCitationPicker() {
  if (typeof activeCommentCitePopCloser === 'function') { try { activeCommentCitePopCloser() } catch { /* ignore */ } activeCommentCitePopCloser = null }
  try { document.querySelectorAll('.wd-comment-cite-pop').forEach(el => el.remove()) } catch { /* ignore */ }
}


/* ── 引用 / 注释的结构同步：剪切、复制、粘贴、删除后让正文、注释列表、右栏与引用范围保持一致 ── */

function richDraftCommentMarkerSig(draft) {
  const out = []
  for (const m of String(draft || '').matchAll(/\[\^(\d{1,4})\]/g)) out.push(m[1])
  return out.join(',')
}

function richDraftCiteSig(draft) {
  const out = []
  for (const m of String(draft || '').matchAll(/\[\[cite:([^\[\]\n]*)\]\]/g)) {
    out.push(String(m[1] || '').split('|')[0])
  }
  return out.join('\u0001')
}

/** 粘贴带注释的正文时：为注释创建副本 / 复用被剪切走的孤立注释；没有携带注释数据的裸标记会被丢弃（返回 0）。 */
function materializePastedComment(chapter, cid, payload, oldMarker) {
  if (!chapter || !payload || payload.v !== 1) return 0
  const list = commentsOf(chapter)
  const now = new Date().toISOString()
  let target = null
  if (payload.sourceChapterId === cid && payload.id) {
    const existing = list.find(c => c.id === payload.id)
    // 同一章里「剪切」后注释正文已经变成孤立（marker=0）：粘贴回来就复用原注释，避免多出孤立副本
    if (existing && !(Number(existing.marker) > 0)) target = existing
  }
  if (!target) {
    const fallbackBody = String(payload.body || '')
    const doc = payload.doc && typeof payload.doc === 'object' && payload.doc.type === 'doc'
      ? normalizeCommentDoc(payload.doc, fallbackBody)
      : commentDocFromLegacyBody(fallbackBody)
    const id = typeof newCommentId === 'function' ? newCommentId() : 'cm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
    target = {
      id,
      marker: 0,
      body: commentDocMarkerText(doc),
      doc: normalizeCommentDoc(doc, ''),
      quote: String(payload.quote || '').slice(0, 120),
      exportable: payload.exportable !== false,
      createdAt: now,
      updatedAt: now,
    }
    list.push(target)
    chapter.comments = list
  }
  let maxMarker = 0
  for (const c of list) {
    if (c !== target) maxMarker = Math.max(maxMarker, Number(c.marker) || 0)
  }
  target.marker = Math.max(1, maxMarker + 1)
  target.updatedAt = now
  // 跨章节剪切：来源章节里已变成孤立的那条注释一并清掉，完成「移动」而不是留下残影
  if (payload.sourceChapterId && payload.sourceChapterId !== cid && payload.id) {
    try {
      const src = typeof findChapter === 'function' ? findChapter(S.data.outline || [], payload.sourceChapterId) : null
      if (src && src.node) {
        const slist = commentsOf(src.node)
        const sc = slist.find(c => c.id === payload.id && !(Number(c.marker) > 0))
        if (sc) {
          src.node.comments = slist.filter(c => c.id !== payload.id)
          if (!src.node.comments.length) delete src.node.comments
          const se = richChapterEditors.get(payload.sourceChapterId)
          if (se) {
            se.lastCommentListSig = commentsOf(src.node).map(c => `${c.id}:${Number(c.marker) || 0}`).join('|')
            se.lastCommentSig = richDraftCommentMarkerSig(String(src.node.draft || ''))
          }
          scheduleSave()
        }
      }
    } catch { /* ignore */ }
  }
  scheduleSave()
  return target.marker
}

/** 文档变更后的结构对账：注释标记去重/重编号/孤立化，引用范围与右栏已引用分组刷新。 */
function syncRichChapterDerived(chapter, handle, entry) {
  if (!chapter || !handle || !handle.view || !entry || richDocStructureSyncing) return
  richDocStructureSyncing = true
  try {
    let commentsChanged = false
    const draftNow = () => String(chapter.draft || '')
    const markerSig = richDraftCommentMarkerSig(draftNow())
    if (markerSig !== entry.lastCommentSig) {
      const plan = typeof planRichCommentSync === 'function' ? planRichCommentSync(commentsOf(chapter), chapter.doc) : null
      if (plan && plan.hasChanges) {
        const list = commentsOf(chapter)
        const now = new Date().toISOString()
        const dropIds = new Set()
        for (const id of plan.unlinkIds || []) {
          const c = list.find(x => x.id === id)
          if (!c) continue
          if (c._pastedNew) { dropIds.add(id); commentsChanged = true; continue }
          c._lastMarker = Number(c.marker) || c._lastMarker || 0
          c.marker = 0
          c.updatedAt = now
          commentsChanged = true
        }
        for (const u of plan.updates || []) {
          const c = list.find(x => x.id === u.commentId)
          if (c) { c.marker = u.to; delete c._lastMarker; c.updatedAt = now; commentsChanged = true }
        }
        if (dropIds.size) chapter.comments = list.filter(c => !dropIds.has(c.id))
        const nodes = []
        handle.view.state.doc.descendants((node, pos) => {
          if (node.type && node.type.name === 'comment_ref') nodes.push({ node, pos })
        })
        let tr = handle.view.state.tr
        let docDirty = false
        const nodeUpdates = plan.nodeUpdates || []
        for (const u of nodeUpdates) {
          const item = nodes[u.nodeIndex]
          if (!item) continue
          const a = item.node.attrs || {}
          const oldM = Number(a.marker) || 0
          const oldCid = String(a.cid || '')
          if (oldM !== u.marker || oldCid !== u.cid || a.payload) {
            tr = tr.setNodeMarkup(item.pos, null, { ...a, marker: u.marker, cid: u.cid, payload: '' })
            docDirty = true
          }
        }
        const removes = (plan.removeNodeIndexes || []).slice().sort((a, b) => b - a)
        for (const idx of removes) {
          const item = nodes[idx]
          if (!item) continue
          tr = tr.delete(item.pos, item.pos + item.node.nodeSize)
          docDirty = true
        }
        if (docDirty) {
          try { tr.setMeta('addToHistory', false); handle.view.dispatch(tr) } catch { /* ignore */ }
        }
      }
      entry.lastCommentSig = richDraftCommentMarkerSig(draftNow())
    }
    const listSig = commentsOf(chapter).map(c => `${c.id}:${Number(c.marker) || 0}`).join('|')
    if (listSig !== entry.lastCommentListSig) { entry.lastCommentListSig = listSig; commentsChanged = true }
    let citesChanged = false
    const citeSig = richDraftCiteSig(draftNow())
    if (citeSig !== entry.lastCiteSig) {
      entry.lastCiteSig = citeSig
      const keys = typeof richCitationKeysOfDoc === 'function' ? richCitationKeysOfDoc(chapter.doc) : []
      if (Array.isArray(chapter.refKeys) && chapter.refKeys.length) {
        const missing = keys.filter(k => k && !chapter.refKeys.includes(k))
        if (missing.length) { chapter.refKeys = [...new Set([...chapter.refKeys, ...missing])]; try { scheduleSave() } catch { /* ignore */ } }
      }
      citesChanged = true
    }
    if (commentsChanged || citesChanged) {
      try { scheduleSave() } catch { /* ignore */ }
      try { refreshDraftMeta() } catch { /* ignore */ }
      try { if (typeof refreshChapterCommitChip === 'function') refreshChapterCommitChip(chapter) } catch { /* ignore */ }
      const sel = S.ui && S.ui.mode === 'body' ? '[data-region="body-checks"]' : '[data-region="materials"]'
      if (rootEl && rootEl.querySelector(sel) && typeof refreshMaterialPane === 'function') {
        try { refreshMaterialPane() } catch { /* ignore */ }
      }
    }
  } catch { /* ignore */ } finally { richDocStructureSyncing = false }
}

/** 注释卡片定位：编辑器内锚点优先贴在标记正下方/正上方（夹在正文区域内）；右栏卡片锚点则展开在卡片左侧。 */
function positionCommentPopover(pop, anchorEl) {
  try {
    const vw = window.innerWidth || 1200
    const vh = window.innerHeight || 800
    const margin = 10
    const gap = 8
    const w = pop.offsetWidth || 360
    const ph = pop.offsetHeight || 260
    const ar = anchorEl && anchorEl.getBoundingClientRect ? anchorEl.getBoundingClientRect() : { left: 80, top: 120, bottom: 144, right: 120, width: 40, height: 24 }
    const sideAnchor = !!(anchorEl && anchorEl.closest && anchorEl.closest('.wd-side-body, .wd-sidebar, .wd-pane-body.wd-side-body, [data-side-panel]'))
    const host = sideAnchor ? null : (anchorEl && anchorEl.closest ? anchorEl.closest('.wd-rich-editor, .wd-paper, .wd-pane-body') : null)
    const hr = host && host.getBoundingClientRect ? host.getBoundingClientRect() : null
    const minX = Math.max(margin, hr ? hr.left + 8 : margin)
    const maxX = Math.min(vw - margin, hr ? hr.right - 8 : vw - margin)
    const minY = Math.max(margin, hr ? hr.top + 8 : margin)
    const maxY = Math.min(vh - margin, hr ? hr.bottom - 8 : vh - margin)
    let left = margin
    let top = margin
    if (sideAnchor) {
      // 右栏卡片：优先在卡片左侧展开，避免盖住正在看的批注列表
      left = ar.left - w - gap
      if (left < margin) left = Math.min(ar.right + gap, vw - margin - w)
      left = Math.max(margin, Math.min(left, vw - margin - w))
      top = Math.min(Math.max(ar.top, minY), Math.max(minY, maxY - ph))
    } else {
      // 正文标记：水平居中对齐标记并夹在正文可见区域内；优先下方，空间不够就翻到上方
      const anchorCenter = ar.left + (ar.width || 0) / 2
      const lo = Math.min(minX, Math.max(margin, vw - margin - w))
      const hi = Math.max(lo, Math.min(maxX, vw - margin) - w)
      left = Math.max(lo, Math.min(anchorCenter - w / 2, hi))
      const below = ar.bottom + gap
      const above = ar.top - ph - gap
      if (below + ph <= maxY) top = below
      else if (above >= minY) top = above
      else if (maxY - ar.bottom >= ar.top - minY) top = Math.max(minY, maxY - ph)
      else top = Math.max(minY, Math.min(above, Math.max(minY, maxY - ph)))
      top = Math.max(minY, Math.min(top, Math.max(minY, maxY - ph)))
    }
    pop.style.left = `${Math.round(left)}px`
    pop.style.top = `${Math.round(top)}px`
    pop.setAttribute('data-placement', top < ar.top ? 'above' : 'below')
  } catch { /* ignore */ }
}

function openRichCommentPopover(anchorEl, handle = null, chapter, comment, opts = {}) {
  if (!chapter || !comment) return
  closeRichCommentPopover()
  closeRichCitePicker()
  closeCommentCitationPicker()
  const editing = !opts.isNew
  const pop = h('div', { class: 'wd-comment-pop', role: 'dialog', 'aria-label': editing ? '编辑注释' : '添加注释' })

  // 旧数据迁移：没有结构化 doc 的注释从 body 生成（旧 [[cite:KEY]] 变成引用对象）
  try {
    const doc = typeof commentDocOf === 'function' ? commentDocOf(comment) : null
    if (doc) {
      const hadDoc = !!(comment.doc && comment.doc.type === 'doc')
      comment.doc = doc
      if (typeof commentDocMarkerText === 'function') comment.body = commentDocMarkerText(doc)
      if (!hadDoc) { comment.updatedAt = new Date().toISOString(); if (typeof scheduleSave === 'function') scheduleSave() }
    }
  } catch { /* ignore */ }

  const editorMount = h('div', { class: 'wd-comment-pop-pm', 'aria-label': '注释正文编辑器' })
  const styleKey = S.data.project && S.data.project.citationStyle === 'apa' ? 'apa' : 'gb7714'
  let commentEditor = null

  const getResolvedEntry = () => {
    try {
      if (typeof resolveAllCommentCitations !== 'function') return null
      const map = resolveAllCommentCitations({ chapters: S.data.outline || [], refs: S.data.refs || [], styleKey })
      return map.get(`${chapter.id}:${comment.id}`) || null
    } catch { return null }
  }

  const refreshCitationChips = () => {
    const entry = getResolvedEntry()
    const items = entry && Array.isArray(entry.items) ? entry.items : []
    try {
      editorMount.querySelectorAll('.wd-note-cite').forEach((el, i) => {
        const it = items[i]
        if (!it) { el.textContent = '[?]'; return }
        el.textContent = it.text
        el.setAttribute('data-form', it.form || 'full')
        const ref = (S.data.refs || []).find(r => r.key === it.refKey)
        if (ref && typeof formatFullReference === 'function') {
          const full = formatFullReference(ref, { styleKey })
          el.title = it.form === 'full' ? full : `${full}${it.locator ? ' · ' + it.locator : ''}`
        } else {
          el.title = it.text
        }
      })
    } catch { /* ignore */ }
    try {
      document.querySelectorAll(`[data-comment-render="${comment.id}"]`).forEach(el => {
        const text = entry ? entry.text : String(comment.body || '')
        el.textContent = text || '（空注释，点击编辑）'
        el.classList.toggle('is-empty', !text.trim())
      })
    } catch { /* ignore */ }
    return entry
  }

  const onEditorChange = docJSON => {
    try { delete comment._pastedNew } catch { /* ignore */ }
    comment.doc = docJSON
    if (typeof commentDocMarkerText === 'function') comment.body = commentDocMarkerText(docJSON)
    comment.updatedAt = new Date().toISOString()
    refreshCitationChips()
    if (typeof scheduleSave === 'function') scheduleSave()
  }

  commentEditor = typeof mountCommentNoteEditor === 'function' ? mountCommentNoteEditor(editorMount, {
    doc: comment.doc,
    focusKey: 'comment-pop:' + comment.id,
    ariaLabel: `注释 ${Number(comment.marker) || 1} 的内容`,
    onChange: onEditorChange,
    onCitationClick: (node, nodePos) => {
      let anchor = null
      try { anchor = commentEditor && commentEditor.view ? commentEditor.view.nodeDOM(nodePos) : null } catch { anchor = null }
      if (!commentEditor) return
      openCommentCitationEditor(anchor || citeBtn, commentEditor, comment, chapter, { pos: nodePos, attrs: (node && node.attrs) || {} })
    },
  }) : null

  if (!commentEditor) {
    // 运行时不可用时的最小兜底
    const ta = h('textarea', { class: 'wd-comment-pop-text', rows: '4', placeholder: '写注释内容…', value: comment.body || '' })
    ta.addEventListener('input', () => { comment.doc = null; comment.body = ta.value; comment.updatedAt = new Date().toISOString(); if (typeof scheduleSave === 'function') scheduleSave() })
    editorMount.appendChild(ta)
  }

  const check = h('input', { type: 'checkbox', checked: comment.exportable !== false })
  check.addEventListener('change', () => {
    comment.exportable = !!check.checked
    comment.updatedAt = new Date().toISOString()
    if (typeof scheduleSave === 'function') scheduleSave()
    try { if (typeof refreshCommentCommitUI === 'function') refreshCommentCommitUI(chapter) } catch { /* ignore */ }
  })

  let closed = false
  const close = (fromOutside = false) => {
    if (closed) return
    closed = true
    closeCommentCitationPicker()
    try { if (commentEditor) commentEditor.destroy() } catch { /* ignore */ }
    try { if (ro) ro.disconnect() } catch { /* ignore */ }
    pop.remove()
    document.removeEventListener('mousedown', outside, true)
    document.removeEventListener('keydown', onKey, true)
    document.removeEventListener('scroll', onScroll, true)
    document.removeEventListener('wheel', onWheel, true)
    window.removeEventListener('resize', onResize)
    if (activeRichCommentCloser === close) activeRichCommentCloser = null
    const empty = typeof commentDocIsEmpty === 'function' ? commentDocIsEmpty(comment.doc) : !String(comment.body || '').trim()
    // 新建后未填写任何内容就关闭：清理标记与空注释
    if (opts.isNew && empty) {
      try {
        const marker = Number(comment.marker) || 0
        chapter.comments = commentsOf(chapter).filter(c => c.id !== comment.id)
        if (!chapter.comments.length) delete chapter.comments
        if (handle) {
          removeRichEditorMarkerByAttrs(handle, 'comment_ref', { marker })
          renumberRichChapter(chapter, handle)
        } else if (marker > 0) {
          const draft = String(chapter.draft || '')
          const at = draft.indexOf(`[^${marker}]`)
          if (at >= 0) chapter.draft = draft.slice(0, at) + draft.slice(at + `[^${marker}]`.length)
          if (typeof renumberChapterComments === 'function') renumberChapterComments(chapter)
          if (typeof refreshDraftMeta === 'function') refreshDraftMeta()
        }
        if (typeof scheduleSave === 'function') scheduleSave()
      } catch { /* ignore */ }
    } else if (typeof scheduleSave === 'function') {
      scheduleSave()
    }
    try { if (typeof refreshCommentCommitUI === 'function') refreshCommentCommitUI(chapter) } catch { /* ignore */ }
    if (fromOutside && handle && typeof handle.focus === 'function') { try { handle.focus() } catch { /* ignore */ } }
  }
  const hitAnchor = el => !!(el && anchorEl && (el === anchorEl || (anchorEl.contains && anchorEl.contains(el))))
  const isNested = el => !!(el && el.closest && el.closest('.wd-comment-cite-pop, .wd-rich-cite-pop:not(.wd-comment-pop)'))
  const swallowAnchorClick = e => {
    if (hitAnchor(e.target)) {
      e.preventDefault(); e.stopPropagation()
      try { e.stopImmediatePropagation() } catch { /* ignore */ }
    }
  }
  const outside = e => {
    if (isNested(e.target)) return
    if (hitAnchor(e.target)) {
      close(false)
      document.addEventListener('click', swallowAnchorClick, true)
      setTimeout(() => document.removeEventListener('click', swallowAnchorClick, true), 450)
      e.preventDefault()
      return
    }
    if (!pop.contains(e.target)) close(true)
  }
  const onScroll = e => {
    const t = e.target
    if (t && t !== document && t !== window && (pop.contains(t) || (t.closest && t.closest('.wd-comment-cite-pop, .wd-rich-cite-pop:not(.wd-comment-pop)')))) return
    close(false)
  }
  const onWheel = e => { if (!isNested(e.target) && !pop.contains(e.target)) close(false) }
  const onResize = () => close(false)
  const onKey = e => {
    if (e.key !== 'Escape' || e.isComposing) return
    // 注释里的文献选择器打开时，Esc 先只关闭那一层
    if (document.querySelector('.wd-comment-cite-pop')) return
    e.preventDefault()
    close(true)
  }

  pop.appendChild(h('div', { class: 'wd-comment-pop-head' },
    h('span', { class: 'wd-comment-pop-title' }, editing ? `编辑注释 · [${Number(comment.marker) || 1}]` : `添加注释 · [${Number(comment.marker) || 1}]`),
    h('span', { class: 'grow' }),
    h('button', { type: 'button', class: 'wd-comment-pop-x', title: '关闭（Esc）', 'aria-label': '关闭注释卡片', onClick: () => close(true) }, ic('close', 13)),
  ))
  if (comment.quote) pop.appendChild(h('div', { class: 'wd-comment-pop-quote', title: comment.quote }, comment.quote))
  pop.appendChild(editorMount)
  const citeBtn = h('button', { type: 'button', class: 'wd-linkbtn', title: '在注释中插入结构化文献引用（可填页码/章节）', disabled: !commentEditor ? 'disabled' : null }, '引用')
  citeBtn.addEventListener('click', e => {
    e.stopPropagation()
    if (!commentEditor) return
    openCommentCitationEditor(citeBtn, commentEditor, comment, chapter)
  })
  pop.appendChild(h('div', { class: 'wd-comment-pop-foot' },
    h('label', { class: 'wd-comment-export', title: '勾选：导出脚注 / 尾注时输出这条注释；取消勾选：只作个人备忘，不参与导出' }, check, '可导出'),
    citeBtn,
    h('span', { class: 'grow' }),
    h('button', { type: 'button', class: 'wd-btn wd-btn-sm wd-btn-primary', onClick: () => close(true) }, editing ? '完成' : '保存注释'),
  ))

  document.body.appendChild(pop)
  refreshCitationChips()
  const reposition = () => { if (!closed) positionCommentPopover(pop, anchorEl) }
  reposition()
  let ro = null
  try {
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(reposition)
      ro.observe(pop)
    }
  } catch { ro = null }
  activeRichCommentCloser = close
  setTimeout(() => {
    if (closed) return
    document.addEventListener('mousedown', outside, true)
    document.addEventListener('keydown', onKey, true)
    document.addEventListener('scroll', onScroll, true)
    document.addEventListener('wheel', onWheel, { capture: true, passive: true })
    window.addEventListener('resize', onResize)
    // 工具条 withTarget 会在点击回调结束后把焦点还给编辑器，这里延后一帧把焦点放到注释编辑器
    try {
      if (commentEditor) commentEditor.focus()
      else { const ta = editorMount.querySelector('textarea'); if (ta) ta.focus() }
    } catch { /* ignore */ }
  }, 0)
}

/** 注释内引用对象的选择器：单选文献 + 可选定位（页码/章节）；编辑时支持保存与删除。 */
function openCommentCitationEditor(anchorEl, commentEditor, comment, chapter, edit = null) {
  if (!commentEditor) return
  closeCommentCitationPicker()
  const refs = Array.isArray(S.data.refs) ? S.data.refs : []
  if (!refs.length) { toast('项目文献池为空，请先到「笔记」视图的「引用」里同步', 'warn'); return }
  const editing = !!(edit && edit.pos >= 0)
  const prevAttrs = editing ? (edit.attrs || {}) : {}
  const pop = h('div', { class: 'wd-comment-cite-pop', role: 'dialog', 'aria-label': editing ? '编辑注释引用' : '在注释中插入文献引用' })
  let closed = false
  const close = () => {
    if (closed) return
    closed = true
    pop.remove()
    document.removeEventListener('mousedown', outside, true)
    document.removeEventListener('keydown', onKey, true)
    document.removeEventListener('scroll', onScroll, true)
    document.removeEventListener('wheel', onWheel, true)
    window.removeEventListener('resize', onResize)
    if (activeCommentCitePopCloser === close) activeCommentCitePopCloser = null
  }
  const hitAnchor = el => !!(el && anchorEl && (el === anchorEl || (anchorEl.contains && anchorEl.contains(el))))
  const swallowAnchorClick = e => {
    if (hitAnchor(e.target)) {
      e.preventDefault(); e.stopPropagation()
      try { e.stopImmediatePropagation() } catch { /* ignore */ }
    }
  }
  const outside = e => {
    if (hitAnchor(e.target)) {
      close()
      document.addEventListener('click', swallowAnchorClick, true)
      setTimeout(() => document.removeEventListener('click', swallowAnchorClick, true), 450)
      e.preventDefault()
      return
    }
    if (!pop.contains(e.target)) close()
  }
  const onScroll = e => {
    const t = e.target
    if (t && t !== document && t !== window && pop.contains(t)) return
    close()
  }
  const onWheel = e => { if (!pop.contains(e.target)) close() }
  const onResize = () => close()
  const onKey = e => { if (e.key === 'Escape' && !e.isComposing) { e.preventDefault(); close() } }
  activeCommentCitePopCloser = close

  pop.appendChild(h('div', { class: 'wd-rich-cite-head' }, editing ? '编辑注释引用' : '在注释中插入文献引用'))
  const body = h('div', { class: 'wd-rich-cite-body' })
  pop.appendChild(body)
  const locatorIn = h('input', {
    type: 'text', class: 'wd-comment-locator-in', placeholder: '例如：第 12 页 / p. 12', maxlength: '80',
    value: editing ? String(prevAttrs.locator || '') : '', 'aria-label': '引用定位（页码或章节，可选）',
  })
  body.appendChild(h('label', { class: 'wd-comment-locator' }, h('span', null, '定位（页码/章节，可选）'), locatorIn))

  const footCount = h('span', { class: 'wd-rich-cite-count' }, '')
  const delBtn = editing ? h('button', { type: 'button', class: 'wd-linkbtn wd-danger' }, '删除引用') : null
  const confirmBtn = h('button', { type: 'button', class: 'wd-btn wd-btn-sm wd-btn-primary', disabled: 'disabled' }, editing ? '保存引用' : '插入引用')
  let sel = null
  const syncFoot = () => {
    const keys = sel ? sel.keys : []
    const key = keys[0] || ''
    if (key) {
      const ref = refs.find(r => r.key === key)
      footCount.textContent = ref ? `已选：${ref.title || key}` : '已选 1 篇'
      footCount.title = footCount.textContent
      confirmBtn.removeAttribute('disabled')
    } else {
      footCount.textContent = '请选择一篇文献'
      confirmBtn.setAttribute('disabled', 'disabled')
    }
  }
  const confirm = () => {
    const keys = sel ? sel.keys : []
    const key = keys[0] || ''
    if (!key) return
    const locator = String(locatorIn.value || '').trim()
    const attrs = { refKey: key, locator, override: prevAttrs.override || '' }
    if (editing) commentEditor.updateCitation(edit.pos, attrs)
    else commentEditor.insertCitation(attrs)
    close()
    commentEditor.focus()
  }
  sel = buildRefMultiPicker(body, refs, {
    single: true,
    initialKeys: editing && prevAttrs.refKey ? [String(prevAttrs.refKey)] : [],
    onChange: syncFoot, onEnter: confirm, onEscape: close,
  })
  locatorIn.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); confirm() }
    else if (e.key === 'Escape') { e.preventDefault(); close(); commentEditor.focus() }
  })
  confirmBtn.addEventListener('click', confirm)
  if (delBtn) delBtn.addEventListener('click', () => {
    commentEditor.removeCitation(edit.pos)
    close()
    commentEditor.focus()
  })
  const foot = h('div', { class: 'wd-rich-cite-foot' }, footCount, h('span', { class: 'grow' }), delBtn, confirmBtn)
  pop.appendChild(foot)
  syncFoot()
  document.body.appendChild(pop)
  try {
    const r = anchorEl && anchorEl.getBoundingClientRect ? anchorEl.getBoundingClientRect() : { left: 80, top: 120, bottom: 144 }
    const w = pop.offsetWidth || 360
    const ph = pop.offsetHeight || 420
    pop.style.left = `${Math.round(Math.max(8, Math.min(r.left, window.innerWidth - w - 8)))}px`
    const top = r.bottom + 6
    pop.style.top = `${Math.round(top + ph > window.innerHeight - 8 ? Math.max(8, r.top - ph - 6) : top)}px`
  } catch { /* ignore */ }
  setTimeout(() => {
    if (closed) return
    document.addEventListener('mousedown', outside, true)
    document.addEventListener('keydown', onKey, true)
    document.addEventListener('scroll', onScroll, true)
    document.addEventListener('wheel', onWheel, { capture: true, passive: true })
    window.addEventListener('resize', onResize)
    if (sel) sel.focusSearch()
  }, 0)
}

let activeRichCiteCloser = null
function closeRichCitePicker() {
  if (typeof activeRichCiteCloser === 'function') { try { activeRichCiteCloser() } catch { /* ignore */ } activeRichCiteCloser = null }
  const old = document.querySelector('.wd-rich-cite-pop')
  if (old) old.remove()
}

/** 外部文献多选列表：搜索 + 勾选（可多选，保持勾选顺序）+ 返回已选 key。 */
function buildRefMultiPicker(parent, refs, opts = {}) {
  const picked = []
  for (const k of opts.initialKeys || []) if (k && !picked.includes(k)) picked.push(k)
  const renderList = () => {
    list.innerHTML = ''
    const q = String(search.value || '').trim().toLowerCase()
    const matched = refs.filter(ref => {
      if (!q) return true
      const text = `${ref.title || ''} ${(ref.creators || []).map(c => `${c.lastName || ''} ${c.firstName || ''} ${c.name || ''}`).join(' ')} ${ref.date || ''} ${ref.publication || ''} ${ref.key || ''}`.toLowerCase()
      return text.includes(q)
    })
    const shown = matched.slice(0, 80)
    if (!shown.length) {
      list.appendChild(h('div', { class: 'wd-rich-cite-empty' }, '没有匹配的文献'))
      return
    }
    for (const ref of shown) {
      const key = String(ref.key || '')
      const on = picked.includes(key)
      list.appendChild(h('button', {
        type: 'button', class: 'wd-rich-cite-item wd-multi' + (on ? ' picked' : ''), role: 'option', 'aria-selected': String(on),
        onMousedown: e => e.preventDefault(),
        onClick: () => {
          const i = picked.indexOf(key)
          if (opts.single) {
            picked.length = 0
            if (i < 0 && key) picked.push(key)
            else if (i >= 0 && key && !opts.allowEmpty) picked.push(key)
          } else if (i >= 0) picked.splice(i, 1)
          else if (key) picked.push(key)
          renderList()
          if (opts.onChange) opts.onChange()
        },
      },
        h('span', { class: 'wd-rich-cite-check' + (on ? ' on' : '') }, on ? ic('check', 11) : null),
        h('span', { class: 'wd-rich-cite-txt' },
          h('span', { class: 't' }, ref.title || ref.key || '未命名文献'),
          h('span', { class: 's' }, `${(ref.creators || []).map(c => c.lastName || c.name || '').filter(Boolean).slice(0, 2).join(', ') || '佚名'} · ${ref.date || 'n.d.'}`),
        ),
      ))
    }
    if (matched.length > shown.length) list.appendChild(h('div', { class: 'wd-rich-cite-morefaint' }, `还有 ${matched.length - shown.length} 篇，输入关键词缩小范围`))
  }
  const search = h('input', {
    type: 'search', class: 'wd-rich-cite-search', placeholder: '搜索文献标题、作者、年份…',
    'aria-label': '搜索文献', autocomplete: 'off',
  })
  search.addEventListener('input', renderList)
  search.addEventListener('keydown', e => {
    if (e.key === 'Enter' && picked.length && opts.onEnter) { e.preventDefault(); opts.onEnter() }
    if (e.key === 'Escape' && opts.onEscape) { e.preventDefault(); opts.onEscape() }
  })
  const list = h('div', { class: 'wd-rich-cite-list', role: 'listbox', 'aria-multiselectable': opts.single ? 'false' : 'true', 'aria-label': opts.single ? '外部文献' : '外部文献（可多选）' })
  parent.appendChild(search)
  parent.appendChild(list)
  renderList()
  return {
    get keys() { return picked.slice() },
    renderList,
    focusSearch() { try { search.focus() } catch { /* ignore */ } },
  }
}

let wdDropCaretEl = null

/** 隐藏拖放定位光标与夹注落点高亮。 */
function hideMaterialDropCaret() {
  try { if (wdDropCaretEl && wdDropCaretEl.parentNode) wdDropCaretEl.parentNode.removeChild(wdDropCaretEl) } catch { /* ignore */ }
  wdDropCaretEl = null
  try {
    if (typeof document !== 'undefined') document.querySelectorAll('.wd-rd-cite.is-cite-drop').forEach(el => el.classList.remove('is-cite-drop'))
  } catch { /* ignore */ }
}

/** 在拖放落点画一根闪烁的竖直光标（和文字插入光标一致的定位提示）。 */
function showMaterialDropCaretAt(x, top, height) {
  if (typeof document === 'undefined') return
  try {
    if (!wdDropCaretEl) {
      wdDropCaretEl = document.createElement('div')
      wdDropCaretEl.className = 'wd-drop-caret'
      wdDropCaretEl.setAttribute('aria-hidden', 'true')
      document.body.appendChild(wdDropCaretEl)
    }
    const h = Math.max(14, Math.round(height || 18))
    wdDropCaretEl.style.left = Math.round(x) + 'px'
    wdDropCaretEl.style.top = Math.round(top) + 'px'
    wdDropCaretEl.style.height = h + 'px'
    wdDropCaretEl.style.display = 'block'
  } catch { /* ignore */ }
}

function openRichReferencePicker(anchorEl, handle, chapter, edit = null) {
  closeRichCommentPopover()
  closeRichCitePicker()
  const editing = !!(edit && edit.pos >= 0)
  const refs = Array.isArray(S.data.refs) ? S.data.refs : []
  const flat = flatten(S.data.outline || [])
  const nums = numberingOf(S.data.outline || [])
  const pop = h('div', { class: 'wd-rich-cite-pop wd-rich-ref-pop', role: 'listbox', 'aria-label': editing ? '编辑引用' : '插入引用' })
  let closed = false
  const close = () => {
    if (closed) return
    closed = true
    pop.remove()
    document.removeEventListener('mousedown', outside, true)
    document.removeEventListener('keydown', onKey, true)
    document.removeEventListener('scroll', onScroll, true)
    document.removeEventListener('wheel', onWheel, true)
    window.removeEventListener('resize', onResize)
    if (activeRichCiteCloser === close) activeRichCiteCloser = null
  }
  const hitAnchor = el => !!(el && anchorEl && (el === anchorEl || (anchorEl.contains && anchorEl.contains(el))))
  const swallowAnchorClick = e => {
    if (hitAnchor(e.target)) {
      e.preventDefault()
      e.stopPropagation()
      try { e.stopImmediatePropagation() } catch { /* ignore */ }
    }
  }
  const outside = e => {
    if (hitAnchor(e.target)) {
      // 再次点击同一引用（或再次点工具栏按钮）：关闭卡片，并吞掉随后的 click，避免又立刻重新打开。
      close()
      document.addEventListener('click', swallowAnchorClick, true)
      setTimeout(() => document.removeEventListener('click', swallowAnchorClick, true), 450)
      e.preventDefault()
      return
    }
    if (!pop.contains(e.target)) close()
  }
  const onScroll = e => {
    const t = e.target
    if (t && t !== document && t !== window && pop.contains(t)) return
    close()
  }
  const onWheel = e => { if (!pop.contains(e.target)) close() }
  const onResize = () => close()
  const onKey = e => { if (e.key === 'Escape') { e.preventDefault(); close() } }
  activeRichCiteCloser = close
  pop.appendChild(h('div', { class: 'wd-rich-cite-head' }, editing ? '编辑引用' : '插入引用'))

  const body = h('div', { class: 'wd-rich-cite-body' })
  const footCount = h('span', { class: 'wd-rich-cite-count' }, '')
  const insertBtn = h('button', { type: 'button', class: 'wd-btn wd-btn-sm wd-btn-primary', disabled: 'disabled' }, editing ? '保存引用' : '插入引用')

  let sel = null
  const syncFoot = () => {
    const n = sel ? sel.keys.length : 0
    footCount.textContent = n ? `已选 ${n} 篇` : '勾选文献（可多选）'
    if (n) insertBtn.removeAttribute('disabled'); else insertBtn.setAttribute('disabled', 'disabled')
  }

  // 引用前后文字（可选）：例如 前缀「参见 」、后缀「, p. 12」
  const prefixIn = h('input', { type: 'text', class: 'wd-rich-cite-textin', placeholder: '例如：参见 ', maxlength: '120', value: editing ? String(edit.prefix || '') : '' })
  const suffixIn = h('input', { type: 'text', class: 'wd-rich-cite-textin', placeholder: '例如：, p. 12', maxlength: '120', value: editing ? String(edit.suffix || '') : '' })
  const extras = h('div', { class: 'wd-rich-cite-extra' },
    h('label', null, h('span', null, '引用前文字'), prefixIn),
    h('label', null, h('span', null, '引用后文字'), suffixIn),
  )

  const confirm = () => {
    const keys = sel ? sel.keys : []
    if (!keys.length) { toast('至少选择一篇文献', 'warn'); return }
    const prefix = String(prefixIn.value || '').trim()
    const suffix = String(suffixIn.value || '').trim()
    const attrs = { key: keys.join('; '), prefix, suffix }
    if (editing) {
      if (!updateRichEditorMarker(handle, edit.pos, 'citation', attrs)) { toast('更新引用失败', 'err'); return }
    } else {
      if (!insertRichEditorMarker(handle, 'citation', attrs)) return
    }
    const pool = Array.isArray(chapter.refKeys) ? chapter.refKeys : []
    const missing = keys.filter(k => k && !pool.includes(k))
    if (missing.length) chapter.refKeys = [...new Set([...pool, ...missing])]
    close()
    scheduleSave()
    if (typeof hydrateRichMedia === 'function' && handle && handle.view) { try { hydrateRichMedia(handle.view.dom) } catch { /* ignore */ } }
    try { handle.focus() } catch { /* ignore */ }
  }
  insertBtn.addEventListener('click', confirm)

  // 外部文献（可多选）
  body.appendChild(h('div', { class: 'wd-rich-cite-section' }, '外部文献'))
  if (!refs.length) {
    body.appendChild(h('div', { class: 'wd-rich-cite-empty' }, '项目文献池为空，可先到「笔记」视图的「引用」里同步'))
  } else {
    sel = buildRefMultiPicker(body, refs, {
      initialKeys: editing ? splitCiteKeys(edit.key) : [],
      onChange: syncFoot, onEnter: confirm, onEscape: close,
    })
  }
  body.appendChild(extras)

  // 文内引用（编辑外部文献引用时不显示，避免误改类型）
  if (!editing) {
    body.appendChild(h('div', { class: 'wd-rich-cite-sep' }))
    body.appendChild(h('div', { class: 'wd-rich-cite-section' }, '文内引用'))
    if (!flat.length) {
      body.appendChild(h('div', { class: 'wd-rich-cite-empty' }, '大纲里还没有章节可以引用'))
    } else {
      for (const x of flat) {
        const node = x.node
        const num = nums.get(node.id)
        const label = num ? `第 ${num.number} 节` : (node.title || '未命名章节')
        const self = chapter && node.id === chapter.id
        body.appendChild(h('button', {
          type: 'button', class: 'wd-rich-cite-item', role: 'option',
          onMousedown: e => e.preventDefault(),
          onClick: () => {
            if (!insertRichEditorMarker(handle, 'xref', { targetId: node.id, label })) return
            close()
            scheduleSave()
            try { handle.focus() } catch { /* ignore */ }
          },
        }, h('span', { class: 't' }, `${num ? num.number + '　' : ''}${nodeTitle(node, x.depth)}${self ? '（本节）' : ''}`),
           h('span', { class: 's' }, `显示为：（见 ${label}）`)))
      }
    }
  }
  pop.appendChild(body)
  const foot = h('div', { class: 'wd-rich-cite-foot' }, footCount, h('span', { class: 'grow' }), insertBtn)
  pop.appendChild(foot)
  syncFoot()
  document.body.appendChild(pop)
  const r = anchorEl.getBoundingClientRect()
  const w = pop.offsetWidth || 360
  pop.style.left = `${Math.round(Math.max(8, Math.min(r.left, window.innerWidth - w - 8)))}px`
  const ph = pop.offsetHeight || 420
  const top = r.bottom + 6
  pop.style.top = `${Math.round(top + ph > window.innerHeight - 8 ? Math.max(8, r.top - ph - 6) : top)}px`
  setTimeout(() => {
    if (closed) return
    document.addEventListener('mousedown', outside, true)
    document.addEventListener('keydown', onKey, true)
    document.addEventListener('scroll', onScroll, true)
    document.addEventListener('wheel', onWheel, { capture: true, passive: true })
    window.addEventListener('resize', onResize)
    if (sel) sel.focusSearch()
  }, 0)
}

function activateRichCommentMarker(chapter, marker) {
  const c = commentsOf(chapter).find(x => Number(x.marker) === Number(marker))
  if (!c) return
  S.transient.activeCommentId = c.id
  if (S.ui.mode === 'body') {
    if (S.ui.bodyRightTab !== 'comments' || S.ui.bodyPane === false || !S.ui.rightOpen || S.ui.focusMode) {
      S.ui.bodyRightTab = 'comments'; S.ui.bodyPane = true; S.ui.rightOpen = true; S.ui.focusMode = false
      S.ui.dockNote = null; saveUiPrefs(); render()
    } else {
      setActiveCommentCard(c.id)
    }
    return
  }
  if (S.ui.matTab !== 'comments' || S.ui.dockNote || !S.ui.rightOpen || S.ui.focusMode) {
    S.ui.matTab = 'comments'; S.ui.dockNote = null; S.ui.rightOpen = true; S.ui.focusMode = false
    saveUiPrefs(); render()
  } else {
    setActiveCommentCard(c.id)
  }
}

function insertRichFigureAtTarget(handle) {
  if (!handle || !handle.view) return
  const id = 'fig_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
  if (!insertRichEditorBlock(handle, 'figure', { id, label: '', caption: '' })) return
  scheduleSave()
  const opened = openRichEditorCaption(handle, 'figure', id)
  if (!opened) { try { handle.focus() } catch { /* ignore */ } }
}


function insertRichMathAtTarget(handle, display) {
  if (!handle || !handle.view) return
  const sel = handle.view.state.selection
  const selected = sel && !sel.empty ? handle.view.state.doc.textBetween(sel.from, sel.to, ' ') : ''
  promptDialog({
    title: display ? '插入公式块' : '插入行内公式',
    label: 'LaTeX 公式（支持 x^2、\\frac{a}{b}、\\int_0^1 等标准写法）',
    placeholder: display ? '\\sum_{i=1}^{n} a_i' : 'x^2 + y^2',
    defaultValue: selected.trim(),
    multiline: true,
    confirmText: display ? '插入公式块' : '插入公式',
  }).then(tex => {
    if (tex === null || tex === undefined) return
    const source = String(tex).trim()
    if (!source) { toast('公式内容不能为空', 'warn'); return }
    const ok = display
      ? insertRichEditorBlock(handle, 'math_block', { tex: source })
      : insertRichEditorMarker(handle, 'math_inline', { tex: source })
    if (!ok) return
    scheduleSave()
    try { handle.focus() } catch { /* ignore */ }
  }).catch(() => {})
}

function insertRichImageFigure(handle) {
  if (!handle || !handle.view || !S.data.project) return
  const pid = S.data.project.id
  const input = h('input', { type: 'file', accept: 'image/*', style: { display: 'none' } })
  document.body.appendChild(input)
  input.addEventListener('change', async () => {
    const file = input.files && input.files[0]
    input.remove()
    if (!file || !file.type.startsWith('image/')) { if (file) toast('请选择图片文件', 'warn'); return }
    if (file.size > 25 * 1024 * 1024) { toast('图片不能超过 25MB', 'warn'); return }
    try {
      if (typeof toast === 'function') toast('正在插入图片…')
      const r = await uploadFileRaw(file, file.name)
      const rec = r && r.file
      if (!rec) throw new Error('上传失败')
      if (!S.data.files) S.data.files = []
      if (!S.data.files.some(f => f.id === rec.id)) S.data.files.push(rec)
      const id = 'fig_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
      if (!insertRichEditorBlock(handle, 'figure', { id, label: '', caption: '', fileId: rec.id })) return
      // 新插入的 figure DOM 还没跑到挂载后的首次 hydrate，这里立即补 src
      hydrateRichMedia(handle.view.dom)
      scheduleSave()
      const opened = openRichEditorCaption(handle, 'figure', id)
      if (!opened) { try { handle.focus() } catch { /* ignore */ } }
    } catch (e) {
      toast('插入图片失败：' + (e && e.message ? e.message : '未知错误'), 'err')
    }
  })
  input.click()
}


function insertRichTableCaptionAtTarget(handle) {
  if (!handle || !handle.view) return
  const id = 'tbl_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
  if (!insertRichEditorTableCaption(handle, { id, caption: '' })) return
  scheduleSave()
  // 已有表题时 insertRichCaption 会直接打开原位编辑；只有新建时按 id 打开
  openRichEditorCaption(handle, 'table_caption', id)
  paintUnifiedBodyRichToolbar()
}

function closeTableMenu() {
  try { document.querySelectorAll('.wd-table-menu').forEach(el => el.remove()) } catch { /* ignore */ }
}

/** 表格按钮：光标不在表格内时插入 3×3 表格；在表格内时弹出增删行列/删除表格菜单。 */
function handleRichTableButton(anchorEl, target) {
  const cur = target()
  if (!cur || !cur.handle || !cur.handle.view) return
  closeRichCitePicker()
  if (!richEditorInTable(cur.handle)) {
    if (!insertRichEditorTable(cur.handle, 3, 3)) return
    scheduleSave()
    try { cur.handle.focus() } catch { /* ignore */ }
    paintUnifiedBodyRichToolbar()
    return
  }
  closeTableMenu()
  const menu = h('div', { class: 'wd-table-menu', role: 'menu', 'aria-label': '表格操作' })
  const items = [
    ['在上方插入表题', '__table_caption__'],
    ['下方插入行', 'table_add_row'],
    ['上方插入行', 'table_add_row_before'],
    ['右侧插入列', 'table_add_col'],
    ['左侧插入列', 'table_add_col_before'],
    ['删除当前行', 'table_del_row'],
    ['删除当前列', 'table_del_col'],
  ]
  let close = () => {}
  const outside = e => { if (!menu.contains(e.target) && e.target !== anchorEl) close() }
  const onKey = e => { if (e.key === 'Escape') { e.preventDefault(); close() } }
  close = () => { menu.remove(); document.removeEventListener('mousedown', outside, true); document.removeEventListener('keydown', onKey, true) }
  for (const [label, cmd] of items) {
    menu.appendChild(h('button', {
      type: 'button', role: 'menuitem', class: 'wd-table-menu-item', onMousedown: e => e.preventDefault(),
      onClick: () => {
        const live = target()
        if (cmd === '__table_caption__') {
          close()
          if (live) insertRichTableCaptionAtTarget(live.handle)
          return
        }
        if (live && execRichEditorCommand(live.handle, cmd)) {
          scheduleSave()
          try { live.handle.focus() } catch { /* ignore */ }
          paintUnifiedBodyRichToolbar()
        }
        close()
      },
    }, label))
  }
  menu.appendChild(h('div', { class: 'wd-table-menu-sep' }))
  menu.appendChild(h('button', {
    type: 'button', role: 'menuitem', class: 'wd-table-menu-item is-danger', onMousedown: e => e.preventDefault(),
    onClick: () => {
      const live = target()
      if (live && execRichEditorCommand(live.handle, 'table_del')) {
        scheduleSave()
        try { live.handle.focus() } catch { /* ignore */ }
        paintUnifiedBodyRichToolbar()
      }
      close()
    },
  }, '删除整个表格'))
  document.body.appendChild(menu)
  const r = anchorEl.getBoundingClientRect()
  const w = menu.offsetWidth || 168
  menu.style.left = `${Math.round(Math.max(8, Math.min(r.left, window.innerWidth - w - 8)))}px`
  const top = r.bottom + 6
  menu.style.top = `${Math.round(top + (menu.offsetHeight || 240) > window.innerHeight - 8 ? Math.max(8, r.top - (menu.offsetHeight || 240) - 6) : top)}px`
  setTimeout(() => { document.addEventListener('mousedown', outside, true); document.addEventListener('keydown', onKey, true) }, 0)
}

function richToolbarButton(label, title, onClick, cmd) {
  const b = h('button', {
    type: 'button', class: 'wd-rich-tool', title, 'aria-label': title,
    ...(cmd ? { 'data-rich-cmd': cmd } : {}),
    onMousedown: e => e.preventDefault(),
    onClick,
  }, label)
  // 明确阻止 mousedown 抢焦点：点工具条时编辑器保持选区与光标，输入法继续可用
  b.addEventListener('mousedown', e => e.preventDefault())
  return b
}

/** 统一的格式/注释/文献工具条；target 是动态解析函数，返回当前激活编辑器 { handle, chapter } 或 null。 */
function buildRichCommandToolbar(target, paintRef, extraClass, ariaLabel) {
  const paint = () => {
    try {
      const cur = target()
      const active = cur && cur.handle ? richEditorActiveState(cur.handle) : {}
      const canUndo = cur && cur.handle && typeof richEditorCanUndo === 'function' ? richEditorCanUndo(cur.handle) : false
      const canRedo = cur && cur.handle && typeof richEditorCanRedo === 'function' ? richEditorCanRedo(cur.handle) : false
      const map = { bold: 'strong', italic: 'em', h2: 'h2', h3: 'h3', quote: 'quote', bullet: 'bullet', ordered: 'ordered' }
      const disabled = !cur
      for (const btn of bar.querySelectorAll('.wd-rich-tool')) {
        const action = btn.getAttribute('data-rich-action')
        if (action === 'undo') { btn.disabled = disabled || !canUndo; continue }
        if (action === 'redo') { btn.disabled = disabled || !canRedo; continue }
        if (action === 'save') { btn.disabled = disabled || !S.data.project; continue }
        btn.disabled = disabled
        const k = btn.getAttribute('data-rich-cmd')
        if (k) {
          const on = !disabled && !!(active && map[k] && active[map[k]])
          btn.classList.toggle('on', on)
          btn.setAttribute('aria-pressed', on ? 'true' : 'false')
        }
      }
    } catch { /* ignore */ }
  }
  paintRef.paint = paint
  const withTarget = fn => () => {
    const cur = target()
    if (!cur || !cur.handle) return
    fn(cur)
    try { cur.handle.focus() } catch { /* ignore */ }
    paint()
  }
  const cmd = name => withTarget(cur => execRichEditorCommand(cur.handle, name))
  let refBtn = null
  let commentBtn = null
  const saveBtn = richToolbarButton('保存', '立即保存全部修改（⌘S）', withTarget(() => {
    if (typeof manualSaveNow === 'function') manualSaveNow()
  }))
  saveBtn.setAttribute('data-rich-action', 'save')
  const undoBtn = richToolbarButton('撤销', '撤销键入（⌘Z）', cmd('undo'))
  undoBtn.setAttribute('data-rich-action', 'undo')
  const redoBtn = richToolbarButton('重做', '重做键入（⇧⌘Z）', cmd('redo'))
  redoBtn.setAttribute('data-rich-action', 'redo')
  const bar = h('div', { class: 'wd-rich-toolbar wd-rich-chapter-bar' + (extraClass ? ' ' + extraClass : ''), role: 'toolbar', 'aria-label': ariaLabel || '章节格式工具' },
    saveBtn,
    undoBtn,
    redoBtn,
    h('span', { class: 'wd-rich-sep' }),
    richToolbarButton('B', '加粗（⌘B）', cmd('bold'), 'bold'),
    richToolbarButton('I', '斜体（⌘I）', cmd('italic'), 'italic'),
    richToolbarButton('H2', '二级标题', cmd('h2'), 'h2'),
    richToolbarButton('H3', '三级标题', cmd('h3'), 'h3'),
    richToolbarButton('引文', '引用块', cmd('quote'), 'quote'),
    richToolbarButton('• 列表', '无序列表', cmd('bullet'), 'bullet'),
    richToolbarButton('1. 列表', '有序列表', cmd('ordered'), 'ordered'),
    h('span', { class: 'wd-rich-sep' }),
    commentBtn = richToolbarButton('注释', '在选区末尾插入注释标记，并打开注释卡片编辑内容（可引用文献）', withTarget(cur => { createRichChapterComment(cur.handle, cur.chapter, commentBtn); try { commentBtn.blur() } catch { /* ignore */ } })),
    refBtn = richToolbarButton('引用', '在光标处插入引用：外部文献按当前引用样式显示，文内引用显示为（见 第 N 节）', withTarget(cur => {
      openRichReferencePicker(refBtn, cur.handle, cur.chapter)
      refBtn.blur()
    })),
    richToolbarButton('公式', '在光标处插入行内公式（双击公式可修改）', withTarget(cur => insertRichMathAtTarget(cur.handle, false))),
    richToolbarButton('公式块', '在当前段落后插入独立公式（双击公式可修改）', withTarget(cur => insertRichMathAtTarget(cur.handle, true))),
    richToolbarButton('图题', '在当前段落后插入图题（图号按章节自动编排）', () => {
      const cur = target()
      if (!cur) return
      insertRichFigureAtTarget(cur.handle)
    }),
    richToolbarButton('图片', '上传图片并作为带图题的插图插入', withTarget(cur => insertRichImageFigure(cur.handle))),
    tableBtn = richToolbarButton('表格', '插入 3×3 表格；光标在表格内时可增删行列或删除表格', () => {
      handleRichTableButton(tableBtn, target)
    }),
    richToolbarButton('表题', '插入表题（表号按章节自动编排；光标在表格内时置于表格上方）', withTarget(cur => insertRichTableCaptionAtTarget(cur.handle))),
    richToolbarButton('清除', '清除格式', cmd('clear')),
  )
  return { el: bar, paint }
}

function buildRichChapterToolbar(handle, chapter, paintRef, extraClass) {
  return buildRichCommandToolbar(() => (handle && handle.view ? { handle, chapter } : null), paintRef, extraClass, '章节格式工具')
}

function activeRichBodyEntry() {
  if (!activeRichBodyId) return null
  const entry = richChapterEditors.get(activeRichBodyId)
  if (!entry || entry.mode !== 'body' || !entry.handle || !entry.handle.view) return null
  const dom = entry.handle.view.dom
  if (dom && typeof dom.isConnected === 'boolean' && !dom.isConnected) return null
  return entry
}

function paintUnifiedBodyRichToolbar() {
  if (!unifiedBodyBar || !unifiedBodyBar.isConnected) return
  try { if (unifiedBodyBar._paint) unifiedBodyBar._paint() } catch { /* ignore */ }
}

/** 全文视图顶部唯一一条编辑器工具条：禁用态表示还没有激活任何一节，点击正文后自动作用于那一节。 */
function buildUnifiedBodyRichToolbar() {
  const paintRef = { paint: () => {} }
  const bar = buildRichCommandToolbar(() => activeRichBodyEntry(), paintRef, 'wd-body-rich-toolbar', '全文格式工具').el
  bar._paint = paintRef.paint
  unifiedBodyBar = bar
  paintRef.paint()
  return bar
}

/** 给一个富文本编辑器装查找 / 替换条：⌘F 打开，Enter 下一个，Shift+Enter 上一个，Esc 关闭。 */
function installEditorFindBar(wrapEl, mountEl, getHandle) {
  const searchIn = h('input', { type: 'text', class: 'wd-find-input', placeholder: '查找…', 'aria-label': '查找', autocomplete: 'off' })
  const replaceIn = h('input', { type: 'text', class: 'wd-find-input', placeholder: '替换为…', 'aria-label': '替换为', autocomplete: 'off' })
  const countEl = h('span', { class: 'wd-find-count' }, '')
  const btnPrev = h('button', { type: 'button', class: 'wd-find-btn wd-find-icon', title: '上一个（Shift+Enter）', 'aria-label': '上一个' }, ic('up', 13))
  const btnNext = h('button', { type: 'button', class: 'wd-find-btn wd-find-icon', title: '下一个（Enter）', 'aria-label': '下一个' }, ic('down', 13))
  const btnReplace = h('button', { type: 'button', class: 'wd-find-btn' }, '替换')
  const btnAll = h('button', { type: 'button', class: 'wd-find-btn' }, '全部替换')
  const btnClose = h('button', { type: 'button', class: 'wd-find-btn wd-find-icon', title: '关闭（Esc）', 'aria-label': '关闭查找' }, ic('close', 13))
  const bar = h('div', { class: 'wd-findbar', role: 'search', 'aria-label': '查找和替换' },
    searchIn, countEl, btnPrev, btnNext,
    h('span', { class: 'wd-find-sep' }),
    replaceIn, btnReplace, btnAll,
    h('span', { class: 'grow' }),
    btnClose,
  )
  bar.style.display = 'none'
  wrapEl.insertBefore(bar, mountEl)
  const st = { open: false, query: '', matches: [], idx: -1 }

  const syncButtons = () => {
    const has = !!(st.query && st.matches.length)
    btnPrev.disabled = !has
    btnNext.disabled = !has
    btnReplace.disabled = !has || !st.idx && st.idx !== 0
    btnAll.disabled = !(st.query && st.matches.length)
    countEl.textContent = st.query ? (st.matches.length ? `${st.idx + 1}/${st.matches.length}` : '无匹配') : ''
  }
  const applyActive = () => {
    const handle = getHandle()
    if (!handle || !handle.view) return
    highlightRichEditorSearch(handle, st.query, st.idx < 0 ? 0 : st.idx, st.matches)
    const m = st.matches[st.idx]
    if (m) selectRichEditorRange(handle, m.from, m.to, !!m.isAtom)
  }
  const update = (resetIndex) => {
    const handle = getHandle()
    if (!handle || !handle.view) return
    st.query = String(searchIn.value || '')
    st.matches = st.query ? findRichEditorMatches(handle, st.query) : []
    if (!st.matches.length) st.idx = -1
    else if (resetIndex || st.idx < 0) st.idx = 0
    else st.idx = Math.min(st.idx, st.matches.length - 1)
    applyActive()
    syncButtons()
  }
  const jump = dir => {
    if (!st.matches.length) return
    st.idx = (st.idx + dir + st.matches.length) % st.matches.length
    applyActive()
    syncButtons()
  }
  const doReplace = () => {
    const handle = getHandle()
    if (!handle || !handle.view || !st.matches.length || st.idx < 0) return
    const m = st.matches[st.idx]
    if (m.isAtom) { toast('引用等对象不可直接替换文字', 'warn'); return }
    const keep = st.idx
    if (!replaceRichEditorRange(handle, m.from, m.to, String(replaceIn.value || ''))) return
    st.idx = keep
    update(false)
    if (typeof scheduleSave === 'function') scheduleSave()
  }
  const doReplaceAll = () => {
    const handle = getHandle()
    if (!handle || !handle.view || !st.query) return
    const n = replaceAllRichEditorText(handle, st.query, String(replaceIn.value || ''))
    if (!n) { toast('没有可替换的匹配', 'warn'); return }
    toast(`已替换 ${n} 处`)
    st.idx = -1
    update(true)
    if (typeof scheduleSave === 'function') scheduleSave()
  }
  const close = () => {
    st.open = false
    st.query = ''
    st.matches = []
    st.idx = -1
    bar.style.display = 'none'
    const handle = getHandle()
    if (handle && handle.view) highlightRichEditorSearch(handle, '', -1)
  }
  bar._close = close
  const open = () => {
    try { document.querySelectorAll('.wd-findbar').forEach(el => { if (el !== bar && typeof el._close === 'function') el._close() }) } catch { /* ignore */ }
    st.open = true
    bar.style.display = ''
    const handle = getHandle()
    let initial = ''
    try {
      if (handle && handle.view) {
        const { from, to } = handle.view.state.selection
        if (from !== to) initial = handle.view.state.doc.textBetween(from, to, ' ')
      }
    } catch { /* ignore */ }
    if (initial && initial.length <= 80 && !initial.includes('\n')) {
      searchIn.value = initial
    }
    searchIn.focus()
    try { searchIn.select() } catch { /* ignore */ }
    update(true)
  }
  searchIn.addEventListener('input', () => update(true))
  searchIn.addEventListener('keydown', e => {
    if (e.isComposing) return
    if (e.key === 'Enter') { e.preventDefault(); if (e.shiftKey) jump(-1); else jump(1) }
    else if (e.key === 'Escape') { e.preventDefault(); close(); const h = getHandle(); if (h) h.focus() }
  })
  replaceIn.addEventListener('keydown', e => {
    if (e.isComposing) return
    if (e.key === 'Enter') { e.preventDefault(); doReplace() }
    else if (e.key === 'Escape') { e.preventDefault(); close(); const h = getHandle(); if (h) h.focus() }
  })
  btnPrev.addEventListener('click', () => { jump(-1); searchIn.focus() })
  btnNext.addEventListener('click', () => { jump(1); searchIn.focus() })
  btnReplace.addEventListener('click', doReplace)
  btnAll.addEventListener('click', doReplaceAll)
  btnClose.addEventListener('click', () => { close(); const h = getHandle(); if (h) h.focus() })
  wrapEl.addEventListener('keydown', e => {
    if ((e.metaKey || e.ctrlKey) && !e.altKey && String(e.key || '').toLowerCase() === 'f') {
      e.preventDefault()
      e.stopPropagation()
      open()
    }
  }, true)
  return { open, close }
}

async function mountRichChapterEditor(chapter, host, opts = {}) {
  if (!chapter || !host || !richEditorAvailable()) return false
  const isBody = opts.mode === 'body'
  const pid = S.data.project && S.data.project.id
  if (!pid) return false
  const cid = chapter.id
  const failFallback = () => {
    chapter._richFailed = true
    if (!host.isConnected) return
    try {
      if (isBody) { if (typeof refreshRegion === 'function') refreshRegion('body:' + cid) }
      else refreshChapterView()
    } catch { /* ignore */ }
  }
  try {
    if (!chapter.doc || typeof chapter.doc !== 'object') {
      const res = await api(`/projects/${pid}/chapters/${cid}/doc`)
      if (!S.data.project || S.data.project.id !== pid) return false
      chapter.doc = normalizeRichDoc(res && res.doc)
      // 磁盘上的 draft 可能比 JSON 更新（例如刚保存的旧文本入口）：以更新的一方为准
      reconcileRichChapterDoc(chapter)
      if (typeof markChapterDocLoaded === 'function') markChapterDocLoaded(chapter, res && (res.baseHash || res.hash))
    } else {
      reconcileRichChapterDoc(chapter)
    }
  } catch (e) {
    failFallback()
    return false
  }
  if (!host.isConnected) return false
  const live = findChapter(S.data.outline || [], cid)
  if (!live) return false
  const current = live.node
  try {
    const old = richChapterEditors.get(cid)
    if (old && old.handle) releaseRichEditorHandle(old.handle)
    host.innerHTML = ''
    const wrapEl = h('div', { class: 'wd-rich-chapter-editor' + (isBody ? ' wd-rich-body-editor' : '') })
    const mountEl = h('div', { class: 'wd-rich-chapter-mount' })
    const paintRef = { paint: () => {} }
    let handle = null
    let entry = null
    const toolbar = isBody ? null : buildRichChapterToolbar({ get view() { return handle && handle.view }, getDoc() { return handle && handle.getDoc() }, setDoc(d) { if (handle) handle.setDoc(d) }, focus() { if (handle) handle.focus() } }, current, paintRef, '')
    if (isBody) paintRef.paint = () => { if (activeRichBodyId === cid) paintUnifiedBodyRichToolbar() }
    if (toolbar) wrapEl.appendChild(toolbar.el)
    wrapEl.appendChild(mountEl)
    host.appendChild(wrapEl)
    handle = mountRichEditor(mountEl, {
      doc: current.doc,
      ariaLabel: opts.ariaLabel || '本章正文',
      focusKey: opts.focusKey || 'draft',
      commentClipboard: {
        getPayload(attrs) {
          try {
            const marker = Number(attrs && attrs.marker) || 0
            const c = commentsOf(current).find(x => Number(x.marker) === marker)
            if (!c) return null
            const doc = c.doc && c.doc.type === 'doc' ? c.doc : (typeof commentDocOf === 'function' ? commentDocOf(c) : null)
            return { v: 1, sourceChapterId: cid, id: c.id, marker, doc: doc || null, body: c.body || '', quote: c.quote || '', exportable: c.exportable !== false }
          } catch { return null }
        },
        onPaste(payload, oldMarker) { try { return materializePastedComment(current, cid, payload, oldMarker) } catch { return 0 } },
      },
      onPasteImage: async (file) => {
        if (!file || !file.type || !/^image\/(png|jpe?g|webp)$/i.test(file.type)) {
          if (typeof toast === 'function') toast('仅支持 PNG / JPEG / WebP 图片', 'warn')
          throw new Error('仅支持 PNG / JPEG / WebP 图片')
        }
        if (file.size > 25 * 1024 * 1024) {
          if (typeof toast === 'function') toast('图片不能超过 25MB', 'warn')
          throw new Error('图片不能超过 25MB')
        }
        const r = await uploadFileRaw(file, file.name || '粘贴图片.png')
        const rec = r && r.file
        if (!rec) throw new Error('上传失败')
        if (!S.data.files) S.data.files = []
        if (!S.data.files.some(f => f.id === rec.id)) S.data.files.push(rec)
        return { fileId: rec.id, name: rec.name || file.name || '粘贴图片', caption: '' }
      },
      onPasteStart() { if (typeof toast === 'function') toast('正在上传图片…') },
      onPasteError(e) { if (typeof toast === 'function') toast('粘贴图片失败：' + (e && e.message ? e.message : '未知错误'), 'err') },
      onPasted(inserted) {
        try { if (handle && handle.view) hydrateRichMedia(handle.view.dom) } catch { /* ignore */ }
        try { scheduleSave() } catch { /* ignore */ }
        try { if (typeof refreshMaterialPane === 'function') refreshMaterialPane() } catch { /* ignore */ }
        if (inserted > 0) { try { handle.focus() } catch { /* ignore */ } }
      },
      onChange(nextDoc) {
        current.doc = nextDoc
        current.draft = richDocToMarkdown(nextDoc)
        scheduleSave()
        // 引用编号按全文顺序计算，当前文档变动后刷新所有可见引用显示
        if (typeof refreshRichCitationsInDom === 'function') refreshRichCitationsInDom()
        // 题注编辑 / 剪切粘贴等会重建 figure DOM，补一次媒体挂载，避免图片丢失
        try { if (handle && handle.view) hydrateRichMedia(handle.view.dom) } catch { /* ignore */ }
        if (opts.onChange) { try { opts.onChange() } catch { /* ignore */ } }
        else {
          refreshDraftMeta()
          const emptyHints = rootEl ? rootEl.querySelector('.wd-empty-hints') : null
          if (emptyHints) emptyHints.style.display = String(current.draft || '').trim() ? 'none' : ''
          if (typeof refreshChapterCommitChip === 'function') { try { refreshChapterCommitChip(current) } catch { /* ignore */ } }
        }
        paintRef.paint()
        if (entry && typeof syncRichChapterDerived === 'function') { try { syncRichChapterDerived(current, handle, entry) } catch { /* ignore */ } }
      },
      onSelectionChange() { paintRef.paint() },
      onFocus() {
        if (isBody) { activeRichBodyId = cid; paintUnifiedBodyRichToolbar() }
        if (opts.onFocus) { try { opts.onFocus() } catch { /* ignore */ } }
      },
      onSave() { try { if (typeof manualSaveNow === 'function') manualSaveNow(); else saveOutlineNow() } catch { /* ignore */ } },
    })
    if (!handle) throw new Error('rich editor unavailable')
    let liveHandle = handle
    const findBar = installEditorFindBar(wrapEl, mountEl, () => liveHandle)
    hydrateRichMedia(handle.view && handle.view.dom)
    // 拖放落点提示：文献/笔记拖进编辑器时，在真实插入位置显示闪烁光标；拖到已有夹注上时高亮该夹注（文献并入该夹注）
    const materialDragInfo = e => {
      const dm = S.transient.dragMaterial
      if (dm && (dm.kind === 'ref' || dm.kind === 'note' || dm.kind === 'file')) return dm
      try {
        if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('application/x-wd-material')) return { kind: 'ref', id: '' }
      } catch { /* ignore */ }
      return null
    }
    host.addEventListener('dragover', e => {
      const dm = materialDragInfo(e)
      if (!dm) return
      if (dm.kind === 'ref') { e.preventDefault(); try { e.dataTransfer.dropEffect = 'copy' } catch { /* ignore */ } }
      let coords = null
      try { coords = handle.view.posAtCoords({ left: e.clientX, top: e.clientY }) } catch { coords = null }
      if (coords && typeof coords.pos === 'number') {
        try {
          const c = handle.view.coordsAtPos(coords.pos)
          showMaterialDropCaretAt(c.left, c.top + 1, c.bottom - c.top)
        } catch { /* ignore */ }
      }
      const citeEl = dm.kind === 'ref' && e.target && e.target.closest ? e.target.closest('.wd-rd-cite[data-cite-key]') : null
      host.querySelectorAll('.wd-rd-cite.is-cite-drop').forEach(el => { if (el !== citeEl) el.classList.remove('is-cite-drop') })
      if (citeEl && host.contains(citeEl)) citeEl.classList.add('is-cite-drop')
    }, true)
    host.addEventListener('dragleave', e => {
      if (!host.contains(e.relatedTarget)) { hideMaterialDropCaret(); host.querySelectorAll('.wd-rd-cite.is-cite-drop').forEach(el => el.classList.remove('is-cite-drop')) }
    }, true)
    host.addEventListener('drop', e => {
      const dm = materialDragInfo(e)
      hideMaterialDropCaret()
      if (!dm) return
      if (dm.kind !== 'ref') return
      const dt = e.dataTransfer
      let payload = null
      try { payload = JSON.parse((dt && dt.getData('application/x-wd-material')) || 'null') } catch { payload = null }
      if (!payload || payload.kind !== 'ref') payload = { kind: 'ref', id: dm.id }
      e.preventDefault()
      e.stopPropagation()
      const key = String(payload.id || dm.id || '')
      if (!key) return
      // 拖到已有夹注上：把这篇文献并入那条夹注，而不是插入第二处引用
      const citeEl = e.target && e.target.closest ? e.target.closest('.wd-rd-cite[data-cite-key]') : null
      if (citeEl && host.contains(citeEl)) {
        const cpos = locateRichEditorMarker(handle, citeEl, 'citation')
        if (cpos >= 0) {
          const res = appendRichEditorCitationKey(handle, cpos, key)
          if (res === 'exists') { toast('这篇文献已经在这条引用中', 'warn'); return }
          if (res === 'added') {
            if (Array.isArray(current.refKeys) && current.refKeys.length && !current.refKeys.includes(key)) current.refKeys = [...current.refKeys, key]
            scheduleSave()
            if (typeof hydrateRichMedia === 'function' && handle && handle.view) { try { hydrateRichMedia(handle.view.dom) } catch { /* ignore */ } }
            try { handle.focus() } catch { /* ignore */ }
            return
          }
        }
      }
      let pos = null
      try {
        const coords = handle.view.posAtCoords({ left: e.clientX, top: e.clientY })
        if (coords && typeof coords.pos === 'number') pos = coords.pos
      } catch { /* ignore */ }
      if (!insertRichEditorMarker(handle, 'citation', { key }, pos)) { toast('插入引用失败', 'err'); return }
      if (Array.isArray(current.refKeys) && current.refKeys.length && !current.refKeys.includes(key)) {
        current.refKeys = [...current.refKeys, key]
      }
      scheduleSave()
      if (typeof refreshRichCitationsInDom === 'function') refreshRichCitationsInDom()
      try { handle.focus() } catch { /* ignore */ }
    }, true)
    entry = {
      handle, chapter: current, host, paint: paintRef.paint, toolbar, mode: opts.mode || 'chapter',
      lastCommentSig: richDraftCommentMarkerSig(current.draft),
      lastCommentListSig: commentsOf(current).map(c => `${c.id}:${Number(c.marker) || 0}`).join('|'),
      lastCiteSig: richDraftCiteSig(current.draft),
    }
    richChapterEditors.set(cid, entry)
    handle.view.dom.addEventListener('click', e => {
      const cite = e.target && e.target.closest ? e.target.closest('.wd-rd-cite[data-cite-key]') : null
      if (cite && typeof activateCitationReference === 'function') {
        const rawKey = cite.getAttribute('data-cite-key') || ''
        const prefix = cite.getAttribute('data-cite-prefix') || ''
        const suffix = cite.getAttribute('data-cite-suffix') || ''
        const pos = locateRichEditorMarker(handle, cite, 'citation')
        if (pos >= 0) {
          if (host.isConnected) openRichReferencePicker(cite, handle, current, { pos, key: rawKey, prefix, suffix })
          else setTimeout(() => {
            const entry = richChapterEditors.get(cid)
            if (!entry || !entry.handle || !entry.host) return
            const again = Array.from(entry.host.querySelectorAll('.wd-rd-cite[data-cite-key]')).find(el => el.getAttribute('data-cite-key') === rawKey)
            if (!again) return
            const p2 = locateRichEditorMarker(entry.handle, again, 'citation')
            if (p2 >= 0) openRichReferencePicker(again, entry.handle, current, { pos: p2, key: rawKey, prefix: again.getAttribute('data-cite-prefix') || '', suffix: again.getAttribute('data-cite-suffix') || '' })
          }, 120)
        }
        return
      }
      const el = e.target && e.target.closest ? e.target.closest('[data-comment-marker]') : null
      if (!el) return
      const markerNum = Number(el.getAttribute('data-comment-marker'))
      const cmt = commentsOf(current).find(x => Number(x.marker) === markerNum)
      if (cmt) openRichCommentPopover(el, handle, current, cmt)
      else activateRichCommentMarker(current, markerNum)
    })
    if (toolbar) toolbar.paint()
    else paintUnifiedBodyRichToolbar()
    return true
  } catch (e) {
    failFallback()
    return false
  }
}

function scheduleRichChapterMount(chapter, host) {
  if (!chapter || !host) return
  setTimeout(() => { mountRichChapterEditor(chapter, host) }, 0)
}

/** P3：全文连续视图里的一节也挂独立 ProseMirror 编辑器（由视口懒挂载 / 卸载）。 */
/** 全文左栏跳转到某一节后，把焦点交给那一节的富文本编辑器（尚未挂载完则稍等重试一次）。 */
function focusRichBodyEditor(chapterId) {
  if (!chapterId) return false
  const entry = richChapterEditors.get(chapterId)
  if (entry && entry.mode === 'body' && entry.handle && entry.handle.view) {
    activeRichBodyId = chapterId
    paintUnifiedBodyRichToolbar()
    try { entry.handle.focus() } catch { /* ignore */ }
    return true
  }
  return false
}

function scheduleRichBodyMount(chapter, host) {
  if (!chapter || !host) return
  setTimeout(() => {
    mountRichChapterEditor(chapter, host, {
      mode: 'body',
      ariaLabel: `${nodeTitle(chapter, 0)} 正文`,
      focusKey: 'draft:' + chapter.id,
      onChange() { if (typeof refreshBodyMeta === 'function') refreshBodyMeta(chapter.id) },
      onFocus() { if (typeof bodyActivate === 'function') bodyActivate(chapter.id) },
    })
  }, 0)
}

/* 注释等非编辑器区域的文献引用：点击同样跳到右栏文献并高亮条目（编辑器内由 ProseMirror 容器监听处理）。 */
if (typeof document !== 'undefined' && !window.__wdCiteClickBound) {
  window.__wdCiteClickBound = true
  document.addEventListener('click', e => {
    const t = e.target
    const cite = t && t.closest ? t.closest('.wd-rd-cite[data-cite-key]') : null
    if (!cite || cite.closest('.wd-rich-pm') || cite.closest('.wd-rich-ref-pop') || cite.closest('.wd-comment-cite-pop')) return
    if (typeof activateCitationReference === 'function') activateCitationReference(cite.getAttribute('data-cite-key'))
  })
}
