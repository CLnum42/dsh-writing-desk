/* ───────────────────────── 章节写作区：结构化富文本（P2） ───────────────────────── */
/* 本文件只保留：章节富文本状态与生命周期、注释/引用结构同步、编辑器挂载与卸载。
   注释卡片与引用选择器等弹层在 19ua-rich-pops.js；图题 / 公式 / 表格插入、工具条、查找替换在 19ub-rich-tools.js。 */

/*
 * 「章节」视图的正文编辑面：有 ProseMirror bundle 时用富文本编辑器，文档源是 chapter.doc，
 * 同时把派生 Markdown 写回 chapter.draft（兼容统计、注释、引用校验、导出、版本快照）。
 * 纯 Node 测试或超大章节退回 19q 的 textarea（无 bundle / > 20 万字符）。
 * 注释用 comment_ref 节点、文献引用用 citation 节点；`[^n]` / `[[cite:key]]` 文本输入会自动转成结构节点。
 */

const RICH_CHAPTER_FALLBACK_CHARS = 200000

function unregisterRichChapterHandle(handle) {
  for (const [cid, entry] of Array.from(S.transient.richChapterEditors.entries())) {
    if (entry && entry.handle === handle) {
      S.transient.richChapterEditors.delete(cid)
      if ((entry.mode === 'body' || entry.mode === 'subtree') && S.transient.activeRichBodyId === cid) S.transient.activeRichBodyId = null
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
  const entry = S.transient.richChapterEditors.get(chapter.id)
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
  { try { refreshChapterCommitButton(chapter) } catch { /* ignore */ } }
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
    createdAt: now, updatedAt: now,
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

function closeRichCommentPopover() {
  if (S.transient.activeRichCommentCloser) { try { S.transient.activeRichCommentCloser() } catch { /* ignore */ } S.transient.activeRichCommentCloser = null }
  try { document.querySelectorAll('.wd-comment-pop').forEach(el => el.remove()) } catch { /* ignore */ }
}

function closeCommentCitationPicker() {
  if (S.transient.activeCommentCitePopCloser) { try { S.transient.activeCommentCitePopCloser() } catch { /* ignore */ } S.transient.activeCommentCitePopCloser = null }
  try { document.querySelectorAll('.wd-comment-cite-pop').forEach(el => el.remove()) } catch { /* ignore */ }
}

/** 插件卸载时清空富文本章节运行时（编辑器句柄由 destroyRichEditors 负责销毁）。 */
function resetRichChapterRuntime() {
  closeRichCommentPopover()
  closeCommentCitationPicker()
  closeRichCitePicker()
  { try { closeRichInlineCitePop() } catch { /* ignore */ } }
  closeTableMenu()
  S.transient.richChapterEditors.clear()
  S.transient.richDocStructureSyncing = false
  S.transient.activeRichBodyId = null
  S.transient.unifiedBodyBar = null
  S.transient.activeRichCommentCloser = null
  S.transient.activeCommentCitePopCloser = null
  S.transient.activeRichCiteCloser = null
  if (S.transient.wdDropCaretEl && S.transient.wdDropCaretEl.parentNode) { try { S.transient.wdDropCaretEl.parentNode.removeChild(S.transient.wdDropCaretEl) } catch { /* ignore */ } }
  S.transient.wdDropCaretEl = null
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
    const id = newCommentId()
    target = {
      id,
      marker: 0,
      body: commentDocMarkerText(doc),
      doc: normalizeCommentDoc(doc, ''),
      quote: String(payload.quote || '').slice(0, 120),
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
      const src = findChapter(S.data.outline || [], payload.sourceChapterId)
      if (src && src.node) {
        const slist = commentsOf(src.node)
        const sc = slist.find(c => c.id === payload.id && !(Number(c.marker) > 0))
        if (sc) {
          src.node.comments = slist.filter(c => c.id !== payload.id)
          if (!src.node.comments.length) delete src.node.comments
          const se = S.transient.richChapterEditors.get(payload.sourceChapterId)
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

/** 文档变更后的结构对账：注释标记去重/重编号，删除正文标记后同步清理对应注释，并刷新引用范围与右栏。 */
function syncRichChapterDerived(chapter, handle, entry) {
  if (!chapter || !handle || !handle.view || !entry || S.transient.richDocStructureSyncing) return
  S.transient.richDocStructureSyncing = true
  try {
    let commentsChanged = false
    const draftNow = () => String(chapter.draft || '')
    const markerSig = richDraftCommentMarkerSig(draftNow())
    if (markerSig !== entry.lastCommentSig) {
      {
        try {
          const restored = restoreUndoneCommentsFromDoc(chapter)
          if (restored && restored.length) commentsChanged = true
        } catch { /* ignore */ }
      }
      const plan = planRichCommentSync(commentsOf(chapter), chapter.doc)
      if (plan && plan.hasChanges) {
        const list = commentsOf(chapter)
        const now = new Date().toISOString()
        const dropIds = new Set()
        for (const id of [...(plan.unlinkIds || []), ...(plan.orphanIds || [])]) {
          const c = list.find(x => x.id === id)
          if (!c) continue
          dropIds.add(id)
          rememberRemovedComment(chapter, c)
          c.updatedAt = now
          commentsChanged = true
        }
        for (const u of plan.updates || []) {
          const c = list.find(x => x.id === u.commentId)
          if (c && !dropIds.has(c.id)) { c.marker = u.to; delete c._lastMarker; c.updatedAt = now; commentsChanged = true }
        }
        if (dropIds.size) {
          const kept = list.filter(c => !dropIds.has(c.id))
          if (kept.length) chapter.comments = kept
          else delete chapter.comments
        }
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
      const keys = richCitationKeysOfDoc(chapter.doc)
      if (Array.isArray(chapter.refKeys) && chapter.refKeys.length) {
        const missing = keys.filter(k => k && !chapter.refKeys.includes(k))
        if (missing.length) { chapter.refKeys = [...new Set([...chapter.refKeys, ...missing])]; try { scheduleSave() } catch { /* ignore */ } }
      }
      citesChanged = true
    }
    if (commentsChanged || citesChanged) {
      try { scheduleSave() } catch { /* ignore */ }
      try { refreshDraftMeta() } catch { /* ignore */ }
      try { refreshChapterCommitButton(chapter) } catch { /* ignore */ }
      const sel = S.ui && S.ui.mode === 'body' ? '[data-region="body-checks"]' : '[data-region="materials"]'
      if (rootEl && rootEl.querySelector(sel)) {
        try { refreshMaterialPane() } catch { /* ignore */ }
      }
    }
  } catch { /* ignore */ } finally { S.transient.richDocStructureSyncing = false }
}
