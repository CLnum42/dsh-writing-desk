/* ───────────────────────── 章节写作区：结构化富文本（P2） ───────────────────────── */
/* 本文件只保留：章节富文本状态与生命周期、注释/引用结构同步、编辑器挂载与卸载。
   注释卡片与引用选择器等弹层在 19ua-rich-pops.js；图题 / 公式 / 表格插入、工具条、查找替换在 19ub-rich-tools.js。 */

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
      if ((entry.mode === 'body' || entry.mode === 'subtree') && activeRichBodyId === cid) activeRichBodyId = null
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
  if (typeof refreshChapterCommitButton === 'function') { try { refreshChapterCommitButton(chapter) } catch { /* ignore */ } }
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

/** 插件卸载时清空富文本章节运行时（编辑器句柄由 destroyRichEditors 负责销毁）。 */
function resetRichChapterRuntime() {
  closeRichCommentPopover()
  closeCommentCitationPicker()
  closeRichCitePicker()
  if (typeof closeRichInlineCitePop === 'function') { try { closeRichInlineCitePop() } catch { /* ignore */ } }
  closeTableMenu()
  richChapterEditors.clear()
  richDocStructureSyncing = false
  activeRichBodyId = null
  unifiedBodyBar = null
  activeRichCommentCloser = null
  activeCommentCitePopCloser = null
  activeRichCiteCloser = null
  if (wdDropCaretEl && wdDropCaretEl.parentNode) { try { wdDropCaretEl.parentNode.removeChild(wdDropCaretEl) } catch { /* ignore */ } }
  wdDropCaretEl = null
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

/** 文档变更后的结构对账：注释标记去重/重编号，删除正文标记后同步清理对应注释，并刷新引用范围与右栏。 */
function syncRichChapterDerived(chapter, handle, entry) {
  if (!chapter || !handle || !handle.view || !entry || richDocStructureSyncing) return
  richDocStructureSyncing = true
  try {
    let commentsChanged = false
    const draftNow = () => String(chapter.draft || '')
    const markerSig = richDraftCommentMarkerSig(draftNow())
    if (markerSig !== entry.lastCommentSig) {
      if (typeof restoreUndoneCommentsFromDoc === 'function') {
        try {
          const restored = restoreUndoneCommentsFromDoc(chapter)
          if (restored && restored.length) commentsChanged = true
        } catch { /* ignore */ }
      }
      const plan = typeof planRichCommentSync === 'function' ? planRichCommentSync(commentsOf(chapter), chapter.doc) : null
      if (plan && plan.hasChanges) {
        const list = commentsOf(chapter)
        const now = new Date().toISOString()
        const dropIds = new Set()
        for (const id of [...(plan.unlinkIds || []), ...(plan.orphanIds || [])]) {
          const c = list.find(x => x.id === id)
          if (!c) continue
          dropIds.add(id)
          if (typeof rememberRemovedComment === 'function') rememberRemovedComment(chapter, c)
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
      try { if (typeof refreshChapterCommitButton === 'function') refreshChapterCommitButton(chapter) } catch { /* ignore */ }
      const sel = S.ui && S.ui.mode === 'body' ? '[data-region="body-checks"]' : '[data-region="materials"]'
      if (rootEl && rootEl.querySelector(sel) && typeof refreshMaterialPane === 'function') {
        try { refreshMaterialPane() } catch { /* ignore */ }
      }
    }
  } catch { /* ignore */ } finally { richDocStructureSyncing = false }
}

async function mountRichChapterEditor(chapter, host, opts = {}) {
  if (!chapter || !host || !richEditorAvailable()) return false
  const isBody = opts.mode === 'body'
  const isSubtree = opts.mode === 'subtree'
  const isFlow = isBody || isSubtree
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
    const wrapEl = h('div', { class: 'wd-rich-chapter-editor' + (isFlow ? ' wd-rich-body-editor' : '') })
    // 表号全书连续：当前章节编辑器里的表题计数器从前面章节已用的表格数继续（与导出编号一致）
    let tableOffsetBefore = 0
    try {
      const flatNow = flatten(S.data.outline || [])
      for (const x of flatNow) {
        if (x.node.id === cid) break
        const md = String(x.node.draft || '')
        const re = /^\s*\[\[tablecap:[^|\]\n]+\|.*?\]\]\s*$/gm
        let tm
        while ((tm = re.exec(md))) tableOffsetBefore++
      }
    } catch { tableOffsetBefore = 0 }
    wrapEl.setAttribute('data-tbl-offset', String(tableOffsetBefore))
    if (tableOffsetBefore > 0) wrapEl.style.counterReset = `wd-tbl ${tableOffsetBefore}`
    const mountEl = h('div', { class: 'wd-rich-chapter-mount' })
    const paintRef = { paint: () => {} }
    let handle = null
    let entry = null
    const toolbar = isFlow ? null : buildRichChapterToolbar({ get view() { return handle && handle.view }, getDoc() { return handle && handle.getDoc() }, setDoc(d) { if (handle) handle.setDoc(d) }, focus() { if (handle) handle.focus() } }, current, paintRef, '')
    if (isFlow) paintRef.paint = () => { if (activeRichBodyId === cid) paintUnifiedBodyRichToolbar() }
    // 工具条并入章节顶栏一行；找不到顶栏槽位（如嵌入其它容器）时仍放在纸面顶部
    if (toolbar && !(typeof mountDocToolbarInSlot === 'function' && mountDocToolbarInSlot(toolbar.el))) wrapEl.appendChild(toolbar.el)
    wrapEl.appendChild(mountEl)
    host.appendChild(wrapEl)
    handle = mountRichEditor(mountEl, {
      doc: current.doc,
      placeholder: isBody ? '在这里写这一节的正文…' : '在这里写这一章的正文…',
      ariaLabel: opts.ariaLabel || '本章正文',
      focusKey: opts.focusKey || 'draft',
      commentClipboard: {
        getPayload(attrs) {
          try {
            const marker = Number(attrs && attrs.marker) || 0
            const c = commentsOf(current).find(x => Number(x.marker) === marker)
            if (!c) return null
            const doc = c.doc && c.doc.type === 'doc' ? c.doc : (typeof commentDocOf === 'function' ? commentDocOf(c) : null)
            return { v: 1, sourceChapterId: cid, id: c.id, marker, doc: doc || null, body: c.body || '', quote: c.quote || '' }
          } catch { return null }
        },
        onPaste(payload, oldMarker) { try { return materializePastedComment(current, cid, payload, oldMarker) } catch { return 0 } },
      },
      onXrefClick: (attrs) => {
        if (!attrs || !attrs.targetId) return
        try { if (typeof jumpToXrefTarget === 'function') jumpToXrefTarget(attrs.targetId, attrs.label || '') } catch { /* ignore */ }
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
          if (typeof refreshChapterCommitButton === 'function') { try { refreshChapterCommitButton(current) } catch { /* ignore */ } }
        }
        paintRef.paint()
        if (entry && typeof syncRichChapterDerived === 'function') { try { syncRichChapterDerived(current, handle, entry) } catch { /* ignore */ } }
        // 行内触发：正文里打 `[[` 或 `@` 弹出文献候选（筛选、↑↓、Enter 插入）
        if (typeof syncRichInlineCite === 'function') { try { syncRichInlineCite(handle, current) } catch { /* ignore */ } }
        if (typeof focusApplyParagraphDim === 'function' && handle && handle.view) { try { focusApplyParagraphDim(handle.view) } catch { /* ignore */ } }
      },
      onSelectionChange() {
        paintRef.paint()
        // 专注模式 2.0：打字机滚动 + 当前段之外降噪
        if (typeof focusTypewriterScroll === 'function') { try { focusTypewriterScroll(handle) } catch { /* ignore */ } }
        // 章节正文与全文视图里选中文字都弹出选区浮条（注释 / 引用 / 润色 / AI 改写）
        if (typeof syncRichSelectionBar === 'function') { try { syncRichSelectionBar() } catch { /* ignore */ } }
        if (typeof syncRichInlineCite === 'function') { try { syncRichInlineCite(handle, current) } catch { /* ignore */ } }
      },
      onFocus() {
        if (isFlow) { activeRichBodyId = cid; paintUnifiedBodyRichToolbar() }
        if (typeof syncRichSelectionBar === 'function') { setTimeout(() => { try { syncRichSelectionBar() } catch { /* ignore */ } }, 0) }
        if (opts.onFocus) { try { opts.onFocus() } catch { /* ignore */ } }
      },
      onBlur() {
        if (typeof closeRichInlineCitePop === 'function') { try { closeRichInlineCitePop(handle) } catch { /* ignore */ } }
        if (typeof onRichEditorBlur === 'function') { try { onRichEditorBlur() } catch { /* ignore */ } }
        if (opts.onBlur) { try { opts.onBlur() } catch { /* ignore */ } }
      },
      onSave() { try { if (typeof manualSaveNow === 'function') manualSaveNow(); else saveOutlineNow() } catch { /* ignore */ } },
    })
    if (!handle) throw new Error('rich editor unavailable')
    // 章节标题放进编辑框内部（与正文同一个滚动区，随正文一起滚动）；工具栏在其上方，是编辑框最顶部的操作区
    if (!isFlow && typeof makeChapterTitleInput === 'function') {
      const titleInput = makeChapterTitleInput(current, { variant: 'chapter', focusKey: 'chapter-title' })
      if (titleInput) {
        mountEl.insertBefore(titleInput, mountEl.firstChild)
        // 标题插到正文前以后，空态占位需要按新的正文起点重新定位
        try { handle.syncEmpty() } catch { /* ignore */ }
      }
    }
    let liveHandle = handle
    const findBar = installEditorFindBar(wrapEl, mountEl, () => liveHandle, () => {
      try {
        if (isFlow) paintUnifiedBodyRichToolbar()
        else paintRef.paint()
      } catch { /* ignore */ }
    })
    hydrateRichMedia(handle.view && handle.view.dom)
    // 拖放落点提示：文献 / 笔记拖进编辑器时在真实插入位置显示光标；拖到夹注上时高亮该夹注（文献并入夹注）
    const pmDom = handle.view && handle.view.dom
    const materialDropPayload = e => {
      const dt = e && e.dataTransfer
      const dm = S.transient.dragMaterial
      let payload = null
      try { payload = JSON.parse((dt && dt.getData('application/x-wd-material')) || 'null') } catch { payload = null }
      if (payload && typeof payload === 'object' && payload.kind) {
        if (!payload.id && dm && dm.id) payload = { ...payload, id: dm.id }
        return payload
      }
      if (dm && (dm.kind === 'ref' || dm.kind === 'note' || dm.kind === 'file')) return dm
      try {
        if (dt && Array.from(dt.types || []).includes('application/x-wd-material')) return { kind: 'ref', id: '' }
      } catch { /* ignore */ }
      return null
    }
    const noteDropText = note => {
      if (!note) return ''
      let plain = ''
      try {
        if (typeof materialInsertText === 'function') plain = materialInsertText('note', note)
        else {
          const raw = typeof noteText === 'function' ? noteText(note) : String(note.content || '')
          plain = typeof noteReadableText === 'function' ? noteReadableText(raw) : String(raw || '')
        }
      } catch { plain = '' }
      return String(plain || '').replace(/^>\s?/gm, '').replace(/\n{3,}/g, '\n\n').trim()
    }
    const noteDropHint = dm => {
      if (!dm || dm.kind !== 'note') return ''
      const note = (S.data.notes || []).find(n => n.id === String(dm.id || ''))
      if (!note) return '插入笔记全文'
      const len = note.content !== undefined
        ? noteDropText(note).length
        : Number(note.contentLength || (note.preview || '').length || 0)
      return len ? `插入笔记全文 · ${len} 字` : '插入笔记全文'
    }
    const clearMaterialDropUI = () => {
      hideMaterialDropCaret()
      if (pmDom) pmDom.classList.remove('is-material-drop')
      try { host.querySelectorAll('.wd-rd-cite.is-cite-drop').forEach(el => el.classList.remove('is-cite-drop')) } catch { /* ignore */ }
      // 拖进正文时清掉规划稿里残留的调序插入线
      if (typeof boardClearMark === 'function') { try { boardClearMark() } catch { /* ignore */ } }
    }
    host.addEventListener('dragover', e => {
      const dm = materialDropPayload(e)
      if (!dm) return
      e.preventDefault()
      try { e.dataTransfer.dropEffect = 'copy' } catch { /* ignore */ }
      if (typeof boardClearMark === 'function') { try { boardClearMark() } catch { /* ignore */ } }
      if (pmDom) pmDom.classList.add('is-material-drop')
      let coords = null
      try { coords = handle.view.posAtCoords({ left: e.clientX, top: e.clientY }) } catch { coords = null }
      if (coords && typeof coords.pos === 'number') {
        try {
          const c = handle.view.coordsAtPos(coords.pos)
          showMaterialDropCaretAt(c.left, c.top + 1, c.bottom - c.top, noteDropHint(dm))
        } catch { /* ignore */ }
      }
      const citeEl = dm.kind === 'ref' && e.target && e.target.closest ? e.target.closest('.wd-rd-cite[data-cite-key]') : null
      host.querySelectorAll('.wd-rd-cite.is-cite-drop').forEach(el => { if (el !== citeEl) el.classList.remove('is-cite-drop') })
      if (citeEl && host.contains(citeEl)) citeEl.classList.add('is-cite-drop')
    }, true)
    host.addEventListener('dragleave', e => {
      if (!host.contains(e.relatedTarget)) clearMaterialDropUI()
    }, true)
    host.addEventListener('drop', e => {
      const dm = materialDropPayload(e)
      clearMaterialDropUI()
      if (!dm) return
      e.preventDefault()
      e.stopPropagation()
      const dt = e.dataTransfer
      let pos = null
      try {
        const coords = handle.view.posAtCoords({ left: e.clientX, top: e.clientY })
        if (coords && typeof coords.pos === 'number') pos = coords.pos
      } catch { /* ignore */ }
      const kind = dm.kind
      const id = String(dm.id || '')
      if (kind === 'ref') {
        let key = id
        if (!key) {
          try {
            const plain = (dt && dt.getData('text/plain')) || ''
            const m = /\[\[cite:([^|\[\]\n]+)/.exec(plain)
            if (m) key = m[1].trim()
          } catch { /* ignore */ }
        }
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
              try { S.transient.dragMaterial = null } catch { /* ignore */ }
              return
            }
          }
        }
        if (!insertRichEditorMarker(handle, 'citation', { key }, pos)) { toast('插入引用失败', 'err'); return }
        if (Array.isArray(current.refKeys) && current.refKeys.length && !current.refKeys.includes(key)) {
          current.refKeys = [...current.refKeys, key]
        }
        scheduleSave()
        if (typeof refreshRichCitationsInDom === 'function') refreshRichCitationsInDom()
        try { handle.focus() } catch { /* ignore */ }
      } else if (kind === 'note') {
        const pidAtDrop = S.data.project && S.data.project.id
        const note = (S.data.notes || []).find(n => n.id === id)
        if (!note) { try { S.transient.dragMaterial = null } catch { /* ignore */ } return }
        const finishNoteInsert = fullNote => {
          if (!S.data.project || S.data.project.id !== pidAtDrop) return
          const plain = noteDropText(fullNote)
          if (!plain) { toast('这条笔记没有可插入的文字', 'warn'); return }
          // 批次 11：含 Zotero 截图占位的笔记由异步助手按需固化截图并替换为真实图片块；返回 false 时继续走下面的纯文字插入
          if (typeof noteDropWithZoteroShots === 'function' && noteDropWithZoteroShots(handle, fullNote, plain, pos, pmDom)) return
          // 笔记拖入正文只插入纯净文字（不带 > 引用符号 / 摘录标签），整条笔记多行按普通段落插入
          if (!insertRichEditorPlainText(handle, plain, pos)) { toast('插入笔记全文失败', 'err'); return }
          scheduleSave()
          try { handle.focus() } catch { /* ignore */ }
          if (pmDom) {
            pmDom.classList.add('is-material-just-dropped')
            setTimeout(() => { try { pmDom.classList.remove('is-material-just-dropped') } catch { /* ignore */ } }, 720)
          }
          toast(`已插入笔记全文（${plain.length} 字）· ⌘Z 可撤销`)
        }
        if (note.content !== undefined) {
          finishNoteInsert(note)
        } else {
          // 项目笔记列表只带 120 字预览：拖入正文时先按需取回整条笔记全文，再插到刚才的落点
          const pending = typeof ensureNoteFull === 'function' ? ensureNoteFull(id) : Promise.resolve(null)
          Promise.resolve(pending).then(got => {
            const full = got || (S.data.notes || []).find(n => n.id === id)
            if (!full || full.content === undefined) { toast('读取笔记全文失败', 'err'); return }
            finishNoteInsert(full)
          }).catch(() => { toast('读取笔记全文失败', 'err') })
        }
      } else if (kind === 'file') {
        const file = (S.data.files || []).find(f => f.id === id)
        const name = file ? String(file.name || '') : ''
        if (name && insertRichEditorPlainText(handle, name, pos)) { scheduleSave(); try { handle.focus() } catch { /* ignore */ } }
      }
      try { S.transient.dragMaterial = null } catch { /* ignore */ }
    }, true)
    entry = {
      handle, chapter: current, host, paint: paintRef.paint, toolbar, mode: opts.mode || 'chapter',
      lastCommentSig: richDraftCommentMarkerSig(current.draft),
      lastCommentListSig: commentsOf(current).map(c => `${c.id}:${Number(c.marker) || 0}`).join('|'),
      lastCiteSig: richDraftCiteSig(current.draft),
    }
    richChapterEditors.set(cid, entry)
    // 点击正文末尾下方 / 宿主空白区：聚焦到当前文档末尾（不新建段落）
    if (host && typeof host.addEventListener === 'function' && !host._wdBlankClickBound) {
      host._wdBlankClickBound = true
      host.addEventListener('mousedown', e => {
        if (!e || e.button !== 0 || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return
        if (e.target !== host) return
        const cur = richChapterEditors.get(cid)
        if (!cur || !cur.handle || typeof cur.handle.focusEnd !== 'function') return
        try { e.preventDefault() } catch { /* ignore */ }
        cur.handle.focusEnd()
      })
    }
    handle.view.dom.addEventListener('click', e => {
      const cite = e.target && e.target.closest ? e.target.closest('.wd-rd-cite[data-cite-key]') : null
      if (cite && typeof activateCitationReference === 'function') {
        const rawKey = cite.getAttribute('data-cite-key') || ''
        const prefix = cite.getAttribute('data-cite-prefix') || ''
        const suffix = cite.getAttribute('data-cite-suffix') || ''
        const locator = cite.getAttribute('data-cite-locator') || ''
        const pos = locateRichEditorMarker(handle, cite, 'citation')
        if (pos >= 0) {
          if (host.isConnected) openRichReferencePicker(cite, handle, current, { pos, key: rawKey, prefix, suffix, locator })
          else setTimeout(() => {
            const entry = richChapterEditors.get(cid)
            if (!entry || !entry.handle || !entry.host) return
            const again = Array.from(entry.host.querySelectorAll('.wd-rd-cite[data-cite-key]')).find(el => el.getAttribute('data-cite-key') === rawKey)
            if (!again) return
            const p2 = locateRichEditorMarker(entry.handle, again, 'citation')
            if (p2 >= 0) openRichReferencePicker(again, entry.handle, current, {
              pos: p2, key: rawKey,
              prefix: again.getAttribute('data-cite-prefix') || '',
              suffix: again.getAttribute('data-cite-suffix') || '',
              locator: again.getAttribute('data-cite-locator') || '',
            })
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
  setTimeout(() => {
    if (disposed || !host.isConnected) return
    // 中栏局部重绘可能已经把这一章正在用的编辑器 DOM 搬进了新宿主（refreshRegion 的保留逻辑）：不要再挂第二遍
    if (host.querySelector('.wd-rich-chapter-editor')) return
    mountRichChapterEditor(chapter, host)
  }, 0)
}

/** 章节页选中上级节点：为子树里的每个节点挂独立 ProseMirror 编辑器（与全文页同构，合用顶部工具条）。 */
function scheduleRichSubtreeMount(chapter, host) {
  if (!chapter || !host) return
  setTimeout(() => {
    if (disposed || !host.isConnected) return
    if (host.querySelector('.wd-rich-chapter-editor')) return
    mountRichChapterEditor(chapter, host, {
      mode: 'subtree',
      ariaLabel: `${nodeTitle(chapter, 0)} 正文`,
      focusKey: 'draft:' + chapter.id,
      onChange() {
        if (typeof refreshDraftMeta === 'function') { try { refreshDraftMeta() } catch { /* ignore */ } }
        if (typeof refreshChapterCommitButton === 'function') { try { refreshChapterCommitButton(chapter) } catch { /* ignore */ } }
      },
    })
  }, 0)
}

/** 章节聚合视图里当前激活的子树编辑器（顶行历史按钮、选区浮条用）。 */
function activeChapterSubtreeEntry(rootNode) {
  if (!activeRichBodyId) return null
  const entry = richChapterEditors.get(activeRichBodyId)
  if (!entry || entry.mode !== 'subtree' || !entry.handle || !entry.handle.view) return null
  if (rootNode && rootNode.id !== activeRichBodyId) {
    const hit = findChapter([rootNode], activeRichBodyId)
    if (!hit) return null
  }
  const dom = entry.handle.view.dom
  if (dom && typeof dom.isConnected === 'boolean' && !dom.isConnected) return null
  return entry
}

/** 右栏材料（文献 / 笔记）插入时，找到当前正在编辑的富文本句柄；找不到则退回旧 draft 文本面。 */
function richHandleForMaterial(chapter) {
  if (!chapter) return null
  const direct = richChapterEditors.get(chapter.id)
  if (direct && direct.mode !== 'subtree' && direct.mode !== 'body' && direct.handle && direct.handle.view) {
    const dom = direct.handle.view.dom
    if (!dom || dom.isConnected !== false) return direct.handle
  }
  const active = typeof activeRichBodyEntry === 'function' ? activeRichBodyEntry() : null
  if (active && active.handle && active.handle.view) {
    if (chapter.children && chapter.children.length) {
      if (findChapter([chapter], (active.chapter && active.chapter.id) || '')) return active.handle
    } else if (active.mode === 'body' && active.chapter && active.chapter.id === chapter.id) {
      return active.handle
    }
  }
  if (direct && direct.mode === 'body' && direct.handle && direct.handle.view) {
    const dom = direct.handle.view.dom
    if (!dom || dom.isConnected !== false) return direct.handle
  }
  if (chapter.children && chapter.children.length) {
    const sub = typeof activeChapterSubtreeEntry === 'function' ? activeChapterSubtreeEntry(chapter) : null
    if (sub && sub.handle && sub.handle.view) return sub.handle
    for (const x of flatten([chapter])) {
      const e = richChapterEditors.get(x.node.id)
      if (e && e.mode === 'subtree' && e.handle && e.handle.view) return e.handle
    }
  }
  return null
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
