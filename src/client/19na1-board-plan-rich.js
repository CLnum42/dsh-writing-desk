/** 工具条 / 撤销重做用的激活判定：与 ④ 全稿、③ 章节统一——未聚焦任何规划编辑器时返回 null（整条按钮禁用 + is-idle）。 */
function boardPlanToolbarEntry(context) {
  const ctx = context || 'board'
  const eds = S.transient.boardPlanEditors
  if (!eds || typeof eds.get !== 'function') return null
  try {
    const ae = typeof document !== 'undefined' ? document.activeElement : null
    const sel = typeof window !== 'undefined' && window.getSelection ? window.getSelection() : null
    const anchor = sel && sel.rangeCount ? sel.anchorNode : null
    for (const [, e] of eds.entries()) {
      if (!boardPlanEntryAlive(e) || e.context !== ctx || !e.handle || !e.handle.view) continue
      const dom = e.handle.view.dom
      if (!dom) continue
      if (ae && (dom === ae || (dom.contains && dom.contains(ae)))) return e
      if (anchor && dom.contains && dom.contains(anchor)) return e
    }
  } catch { /* ignore */ }
  // 焦移到工具条 / 弹窗时沿用最近登记的规划编辑器，点按钮不让工具条闪退
  const cur = S.transient.boardActivePlanKey ? eds.get(S.transient.boardActivePlanKey) : null
  return boardPlanEntryAlive(cur) && cur.context === ctx ? cur : null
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
  if (added.length) toast(tr('board.insertedNoteLinksToast', { n: added.length }))
  else if (removed.length) toast(tr('board.removedNoteLinksToast', { n: removed.length }))
}

/** 被点的行内链接 DOM 节点：浮层贴着它弹出；键盘 / 测试环境没有 target 时回退到节点本身。 */
function boardPlanRefAnchor(ev, fallbackEl) {
  const t = ev && ev.target
  if (t && typeof t.closest === 'function') {
    const hit = t.closest('.wd-rd-note, .wd-rd-anno, .wd-rd-chat, .wd-rd-cite')
    if (hit) return hit
  }
  if (fallbackEl) return fallbackEl
  return t && t.nodeType === 1 ? t : null
}

function boardPlanOpenNoteLink(attrs, context, event, fallbackEl) {
  const id = String(attrs && attrs.noteId || '')
  if (!id) return
  const n = boardPlanFindNote(id)
  if (!n) { toast(tr('lib.detail.thisNoteNoLongerExists'), 'warn'); return }
  if (context === 'material') {
    const anno = (() => { try { return isAnnotationNote(n) } catch { return false } })()
    // ③ 章节右栏：只读参考浮层就地预览，不切到 ②、不卸载编辑器；「打开详情」进详情抽屉（仍在写作现场）
    openReferencePeek({
      kind: anno ? 'annotation' : 'note', attrs, note: n,
      anchorEl: boardPlanRefAnchor(event, fallbackEl),
      onOpenDetail: () => openDetailDrawer(anno ? 'annotation' : 'note', id, { note: n }),
    })
    return
  }
  openLibDetail('note', id)
}

/** 点击批注引用链接：在右栏打开它所属文献的批注笔记详情并定位到那一条（③ 章节右栏为只读参考浮层）。 */
function boardPlanOpenAnnoLink(attrs, context, event, fallbackEl, edit) {
  const a = attrs || {}
  const lookupId = String(a.annotationId || a.noteId || '')
  if (!lookupId) return
  const card = boardPlanFindNote(lookupId)
  if (!card || card.kind !== 'zotero-annotation') { toast(tr('lib.detail.thisAnnotationNoLongerExists'), 'warn'); return }
  // 批注笔记化：新节点的 noteId 是所属批注笔记 id（旧节点 noteId 是旧逐条批注笔记 id）
  const bookId = String(card.bookId || a.noteId || '')
  const annotationId = String(card.id || a.annotationId || '')
  if (context === 'material') {
    const pickPos = edit && typeof edit.pos === 'number' ? edit.pos : -1
    const pickHandle = edit && typeof edit.getHandle === 'function' ? edit.getHandle() : null
    openReferencePeek({
      kind: 'annotation', attrs, note: card,
      anchorEl: boardPlanRefAnchor(event, fallbackEl),
      onOpenDetail: () => openDetailDrawer('annotation', annotationId, { note: card }),
      onSwap: pickPos >= 0 && pickHandle
        ? () => { openAnnoRefPicker(boardPlanRefAnchor(event, fallbackEl), pickHandle, { pos: pickPos, attrs: a, buildAttrs: id => boardPlanAnnoAttrs(id, a) }) }
        : null,
      swapTitle: tr('board.switchAnotherAnnotationThisReference'),
    })
    return
  }
  S.ui.boardPoolKind = 'annos'
  if (S.ui.mode === 'library' && S.ui.noteView === 'board') { openLibDetail('note', bookId, { keepBoard: true, anchor: annotationId }); return }
  openLibDetail('note', bookId, { anchor: annotationId })
}

/** 点击对话链接：在右栏打开对应会话详情（③ 章节右栏为只读参考浮层，不跳走当前写作上下文）。 */
function boardPlanOpenChatLink(attrs, context, event, fallbackEl) {
  const id = String(attrs && attrs.chatId || '')
  if (!id) return
  const s = boardPlanFindChat(id)
  if (!s) { toast(tr('board.thisChatNoLongerExists'), 'warn'); return }
  if (context === 'material') {
    openReferencePeek({
      kind: 'chat', attrs, session: s,
      anchorEl: boardPlanRefAnchor(event, fallbackEl),
      onOpenDetail: () => openDetailDrawer('chat', id, { session: s }),
    })
    return
  }
  const inBoard = S.ui.mode === 'library' && S.ui.noteView === 'board'
  if (inBoard) {
    // ② 大纲里点击对话链接：与笔记 / 批注链接一致，先落盘当前正在编辑的笔记再切详情，
    // 不能直接覆盖 S.ui.libDetail，否则笔记自动保存缓冲期内未落盘的修改会丢失。
    S.ui.boardPoolKind = 'chats'
    void openLibDetail('chat', id, { keepBoard: true })
    return
  }
  S.ui.libDetail = { kind: 'chat', id }
  if (S.ui.rightOpen === false) { S.ui.rightOpen = true; if (typeof S.transient.panePrefs === 'object' && S.transient.panePrefs) S.transient.panePrefs.right = true }
  saveUiPrefs()
  refreshRegion('lib')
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
    if (context === 'material') {
      // 右栏规划：同时允许拖进正文（copy）与规划内调序（move），text/plain 保留整条笔记正文供落点使用
      startMaterialDrag(e, 'note', n, { effectAllowed: 'copyMove' })
    } else {
      try {
        e.dataTransfer.effectAllowed = 'copy'
        e.dataTransfer.setData('text/plain', id)
        e.dataTransfer.setData('application/x-wd-material', JSON.stringify({ kind: 'note', id }))
      } catch { /* ignore */ }
      try { setWDDragGhost(e, { kind: 'note', label: noteLinkLabel(n, 18), icon: 'note', typeLabel: tr('lib.import.notes') }) } catch { /* ignore */ }
    }
    el.classList.add('is-dragging')
  })
  host.addEventListener('dragend', e => {
    const el = e.target && e.target.closest ? e.target.closest('.wd-rd-note') : null
    if (el) el.classList.remove('is-dragging')
    clearWDDragGhost()
  })
}

function boardPlanStaticBlock(doc, context, nodeId, opts) {
  const readOnly = !!(opts && opts.readOnly)
  const wrap = h('div', { class: 'wd-plan-static wd-rich-pm', role: readOnly ? 'article' : 'textbox', 'aria-label': tr('board.planText'), 'aria-multiline': readOnly ? 'false' : 'true', 'aria-readonly': readOnly ? 'true' : null })
  const renderInline = (nodes, into) => {
    for (const n of Array.isArray(nodes) ? nodes : []) {
      if (!n) continue
      if (n.type === 'text') into.appendChild(h('span', null, String(n.text || '')))
      else if (n.type === 'hard_break') into.appendChild(h('br'))
      else if (n.type === 'note_ref') {
        const attrs = n.attrs || {}
        const noteLabel = attrs.label || (isEnglish() ? 'Note' : tr('lib.import.notes'))
        const noteSource = attrs.source ? ` · ${attrs.source}` : ''
        const noteTip = (context === 'material' ? tr('board.clickPreviewNoteReadOnly') : tr('board.clickOpenNote')) + ((context === 'material' && readOnly) ? '' : tr('board.dragIntoBodyInsertWhole'))
        const el = h('span', {
          class: 'wd-rd-note', 'data-note-ref': '1', 'data-note-id': attrs.noteId || '', 'data-note-label': attrs.label || '',
          'data-note-source': attrs.source || '',
          title: tr('board.noteLink', { label: noteLabel, source: noteSource, tip: noteTip }),
          role: 'link', tabindex: '0', draggable: readOnly ? 'false' : 'true',
        }, noteLabel)
        el.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); boardPlanOpenNoteLink(attrs, context, e, el) })
        into.appendChild(el)
      } else if (n.type === 'chat_ref') {
        const attrs = n.attrs || {}
        const el = h('span', {
          class: 'wd-rd-chat', 'data-chat-ref': '1', 'data-chat-id': attrs.chatId || '', 'data-chat-label': attrs.label || '',
          title: tr('board.chatLink', { label: attrs.label || (isEnglish() ? 'Chat' : tr('lib.detail.chats')), tip: context === 'material' ? tr('board.clickPreviewChatReadOnly') : tr('board.clickOpenRightPane') }),
          role: 'link', tabindex: '0', draggable: readOnly ? 'false' : 'true',
        }, attrs.label || (isEnglish() ? 'Chat' : tr('lib.detail.chats')))
        el.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); boardPlanOpenChatLink(attrs, context, e, el) })
        into.appendChild(el)
      } else if (n.type === 'anno_ref') {
        const attrs = n.attrs || {}
        const el = h('span', {
          class: 'wd-rd-anno', 'data-anno-ref': '1', 'data-anno-id': attrs.noteId || '', 'data-anno-label': attrs.label || '',
          'data-anno-key': attrs.key || '', 'data-anno-locator': attrs.locator || '', 'data-anno-annotation-id': attrs.annotationId || '',
          title: tr('board.annotationReference', { label: attrs.label || (isEnglish() ? 'Annotation' : tr('lib.material.annotations')), tip: context === 'material' ? tr('board.clickPreviewAnnotationCitationRead') : tr('board.clickOpenAnnotationCardRight') }),
          role: 'link', tabindex: '0', draggable: readOnly ? 'false' : 'true',
        }, attrs.label || (isEnglish() ? 'Annotation' : tr('lib.material.annotations')))
        el.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); boardPlanOpenAnnoLink(attrs, context, e, el) })
        into.appendChild(el)
      } else if (n.type === 'citation') {
        const attrs = n.attrs || {}
        const el = h('span', {
          class: 'wd-rd-cite', 'data-cite-key': attrs.key || '',
          'data-cite-locator': attrs.locator || '',
          title: tr('board.citation', { key: attrs.key || '', tip: context === 'material' ? tr('board.clickViewCitationInfo') : tr('board.clickOpenReferenceAnnotationsRight') }),
          role: 'link', tabindex: '0',
        }, `[${attrs.key || ''}]`)
        el.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); boardPlanOpenCitationLink(attrs, context, e, el) })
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

/* ── 材料拖入规划稿：鼠标落点显示插入光标，松开即把内容插到该位置 ── */

/** 读取拖拽中的材料：优先 dataTransfer 里的 application/x-wd-material，退回到全局 dragMaterial（假 DOM / 同页拖拽）。 */
function boardPlanMaterialPayload(e) {
  const dt = e && e.dataTransfer
  const dm = S.transient.dragMaterial
  let payload = null
  try {
    if (dt && typeof dt.getData === 'function') payload = JSON.parse(dt.getData('application/x-wd-material') || 'null')
  } catch { payload = null }
  if (payload && typeof payload === 'object' && payload.kind) {
    if (!payload.id && dm && dm.id) payload = { ...payload, id: dm.id }
    return payload
  }
  if (dm && ['ref', 'note', 'annotation', 'chat', 'file'].includes(dm.kind)) return dm
  return null
}

function boardPlanFindChat(id) {
  try {
    const ws = libChatsWorkspace()
    return ws && Array.isArray(ws.sessions) ? (ws.sessions.find(s => s && s.id === String(id || '')) || null) : null
  } catch { return null }
}

/** 落点光标旁的气泡文案。 */
function boardPlanDropHint(dm) {
  const id = dm && dm.id
  if (!dm) return ''
  if (dm.kind === 'note') {
    const n = boardPlanFindNote(id)
    const label = n ? noteLinkLabel(n, 18) : ''
    return tr('board.insertNoteLink') + (label ? ` · ${label}` : '')
  }
  if (dm.kind === 'annotation') {
    const attrs = boardPlanAnnoAttrs(id)
    return tr('board.insertAnnotationCitation') + (attrs.label ? ` · ${attrs.label}` : '')
  }
  if (dm.kind === 'chat') {
    const s = boardPlanFindChat(id)
    const label = s ? clipNoteText(boardPlanChatAttrs(id).label, 18) : ''
    return tr('board.insertChatLink') + (label ? ` · ${label}` : '')
  }
  if (dm.kind === 'ref') return tr('board.insertCitation')
  return ''
}

/** 把拖拽材料解析成行内链接：note → 笔记链接 / annotation → 带出处的批注引用链接 / chat → 对话链接 / ref → 引用。 */
function boardPlanResolveMaterial(dm) {
  const kind = dm && dm.kind
  const id = String(dm && dm.id || '')
  if (kind === 'note') {
    const n = boardPlanFindNote(id)
    if (!n) return null
    return { kind, id, node: n, noteAttrs: boardPlanNoteAttrs(id) }
  }
  if (kind === 'annotation') {
    const n = boardPlanFindNote(id)
    if (!n) return null
    const annoAttrs = boardPlanAnnoAttrs(id)
    return { kind, id, node: n, annoAttrs, cite: annoAttrs.key ? { key: annoAttrs.key, locator: annoAttrs.locator || '' } : null }
  }
  if (kind === 'chat') {
    const s = boardPlanFindChat(id)
    if (!s) return null
    return { kind, id, node: s, chatAttrs: boardPlanChatAttrs(id) }
  }
  if (kind === 'ref') {
    const key = id || String(dm && dm.key || '')
    return key ? { kind, id: key, key } : null
  }
  return null
}

function boardPlanMaterialToast(plan) {
  if (!plan) return ''
  if (plan.kind === 'note') return tr('board.noteLinkInsertedClickOpen')
  if (plan.kind === 'annotation') return tr('board.insertedAnnoCiteToast', { label: (plan.annoAttrs && plan.annoAttrs.label) || tr('board.annotationFallback') })
  if (plan.kind === 'chat') return tr('board.chatLinkInsertedClickOpen')
  if (plan.kind === 'ref') return tr('lib.ref.citationInserted')
  return ''
}

/** 把块追加到规划稿数据（没有挂载编辑器的静态回退 / 测试环境用）：笔记 / 对话 / 批注都追加为行内链接节点。 */
function boardPlanAppendMaterialBlocks(nodeId, plan) {
  const hit = findChapter(S.data.outline || [], nodeId)
  if (!hit) return false
  let atom = null
  if (plan.kind === 'note') atom = { type: 'note_ref', attrs: plan.noteAttrs }
  else if (plan.kind === 'annotation') atom = { type: 'anno_ref', attrs: plan.annoAttrs }
  else if (plan.kind === 'chat') atom = { type: 'chat_ref', attrs: plan.chatAttrs }
  let doc = boardPlanEnsureDoc(hit.node)
  let content = Array.isArray(doc.content) ? doc.content.slice() : []
  if (atom) {
    if (content.length === 1 && content[0].type === 'paragraph' && !(Array.isArray(content[0].content) && content[0].content.length)) content = []
    const last = content[content.length - 1]
    if (last && last.type === 'paragraph') {
      const inline = Array.isArray(last.content) ? last.content.slice() : []
      if (inline.length) inline.push({ type: 'hard_break' })
      inline.push(atom)
      content = [...content.slice(0, -1), { ...last, content: inline }]
    } else {
      content = [...content, { type: 'paragraph', content: [atom] }]
    }
  } else if (plan.kind === 'ref') {
    if (!plan.key) return false
    content = [...content, { type: 'paragraph', content: [{ type: 'citation', attrs: { key: plan.key, prefix: '', suffix: '', locator: '' } }] }]
  } else {
    return false
  }
  doc = normalizeRichDoc({ ...doc, content })
  boardPlanCommitDoc(nodeId, doc)
  boardPlanPaintChrome()
  const msg = boardPlanMaterialToast(plan)
  if (msg) toast(msg)
  return true
}

/** 插入到已挂载的规划编辑器落点（pos 为空 = 当前选区）。 */
function boardPlanDropIntoEntry(entry, plan, pos) {
  const handle = entry && entry.handle
  if (!handle || !handle.view) return false
  const pmDom = handle.view.dom
  const afterInsert = () => {
    try { hydrateRichMedia(pmDom) } catch { /* ignore */ }
    try {
      if (pmDom) {
        pmDom.classList.add('is-material-just-dropped')
        setTimeout(() => { try { pmDom.classList.remove('is-material-just-dropped') } catch { /* ignore */ } }, 720)
      }
    } catch { /* ignore */ }
    try { handle.focus() } catch { /* ignore */ }
    const msg = boardPlanMaterialToast(plan)
    if (msg) toast(msg)
  }
  if (plan.kind === 'note') {
    if (!insertRichEditorMarker(handle, 'note_ref', plan.noteAttrs, pos)) { toast(tr('board.failedInsertNoteLink'), 'err'); return false }
    afterInsert()
    return true
  }
  if (plan.kind === 'annotation') {
    if (!insertRichEditorMarker(handle, 'anno_ref', plan.annoAttrs, pos)) { toast(tr('board.failedInsertAnnotationReference'), 'err'); return false }
    afterInsert()
    return true
  }
  if (plan.kind === 'chat') {
    if (!insertRichEditorMarker(handle, 'chat_ref', plan.chatAttrs, pos)) { toast(tr('board.failedInsertChatLink'), 'err'); return false }
    afterInsert()
    return true
  }
  if (plan.kind === 'ref') {
    if (!plan.key || !insertRichEditorMarker(handle, 'citation', { key: plan.key }, pos)) { toast(tr('board.failedInsertCitation'), 'err'); return false }
    afterInsert()
    return true
  }
  return false
}

/**
 * 统一的材料插入入口：有挂载编辑器就插到落点（pos），没有（静态回退 / 无运行时测试）就追加到该节规划稿数据。
 * 批次 12：笔记 / 对话 / 批注都只插行内链接（不再复制全文，也不依赖笔记全文是否已加载）。
 */
function boardPlanApplyMaterialDrop(entry, nodeId, context, dm, pos) {
  const plan = boardPlanResolveMaterial(dm)
  if (!plan) {
    if (dm && dm.kind !== 'file') toast(tr('board.draggedItemNoLongerExists'), 'warn')
    return false
  }
  const targetNodeId = nodeId || (entry && entry.nodeId) || ''
  if (entry && entry.handle && entry.handle.view) return boardPlanDropIntoEntry(entry, plan, pos)
  return targetNodeId ? boardPlanAppendMaterialBlocks(targetNodeId, plan) : false
}

function boardPlanInstallHostEvents(entry) {
  const host = entry.host
  const handle = entry.handle
  if (!host || !handle) return
  installMaterialDropTarget(host, handle, {
    payloadOf: boardPlanMaterialPayload,
    hintOf: boardPlanDropHint,
    onDragOverExtra: e => {
      e.stopPropagation()
      { try { boardClearMark() } catch { /* ignore */ } }
      host.classList.add('is-note-over')
    },
    onDragLeaveExtra: () => { host.classList.remove('is-note-over') },
    onDropExtra: () => {
      host.classList.remove('is-note-over')
      boardClearMark()
      boardSetDragging(false)
    },
    onDrop: (dm, pos) => boardPlanApplyMaterialDrop(entry, entry.nodeId, entry.context, dm, pos),
  })
  host.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !e.isComposing) { try { handle.view.dom.blur() } catch { /* ignore */ } }
  })
}

/** 静态回退（无富文本运行时 / 测试环境）的落点事件：拖到规划稿上松开也会把内容追加进 planDoc。 */
function boardPlanInstallStaticDrop(host, context, nodeId) {
  if (!host || host.dataset.planStaticDrop === '1' || !host.addEventListener) return
  host.dataset.planStaticDrop = '1'
  host.addEventListener('dragover', e => {
    const dm = boardPlanMaterialPayload(e)
    if (!dm) return
    e.preventDefault()
    e.stopPropagation()
    try { if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy' } catch { /* ignore */ }
    host.classList.add('is-material-drop')
  }, true)
  host.addEventListener('dragleave', e => {
    if (e.relatedTarget && host.contains(e.relatedTarget)) return
    host.classList.remove('is-material-drop')
  }, true)
  host.addEventListener('drop', e => {
    const dm = boardPlanMaterialPayload(e)
    if (!dm) return
    e.preventDefault()
    e.stopPropagation()
    host.classList.remove('is-material-drop')
    boardClearMark()
    boardSetDragging(false)
    boardPlanApplyMaterialDrop(null, nodeId, context, dm, null)
    try { S.transient.dragMaterial = null } catch { /* ignore */ }
  }, true)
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
  const readOnly = host.dataset.planReadonly === '1'
  if (!richEditorAvailable()) {
    if (!readOnly) boardPlanInstallNoteRefDrag(host, ctx)
    host.appendChild(boardPlanStaticBlock(doc, ctx, nodeId, { readOnly }))
    if (!readOnly) boardPlanInstallStaticDrop(host, ctx, nodeId)
    return null
  }
  // ③ 右栏「大纲规划」已有小节标题，空规划再显示占位文案既重复又与其他文字的字号 / 行距不协调；只在 ② 大纲整页保留占位提示
  const placeholderText = ctx === 'material' ? '' : tr('board.planPlaceholder', { level: levelLabel(hit.depth) })
  const mountEl = h('div', { class: 'wd-plan-rich-mount' })
  host.appendChild(mountEl)
  let entry = null
  const handle = mountRichEditor(mountEl, {
    onRelease: boardPlanForgetHandle,
    doc,
    readOnly,
    placeholder: placeholderText,
    ariaLabel: tr('board.plan', { title: nodeTitle(node, hit.depth) }),
    focusKey: `org-plan-${ctx}-${nodeId}`,
    onChange(nextDoc) {
      if (readOnly) return
      boardPlanCommitDoc(nodeId, nextDoc)
      boardPlanPaintChrome()
    },
    onFocus() { if (!readOnly) boardPlanSetActive(entry) },
    onSelectionChange() {
      if (!readOnly && S.transient.boardActivePlanKey === boardPlanKey(ctx, nodeId)) boardPlanPaintChrome()
    },
    onNoteRefClick(attrs, nodePos, ev) { boardPlanOpenNoteLink(attrs, ctx, ev) },
    onChatRefClick(attrs, nodePos, ev) { boardPlanOpenChatLink(attrs, ctx, ev) },
    onAnnoRefClick(attrs, nodePos, ev) { boardPlanOpenAnnoLink(attrs, ctx, ev, null, { pos: nodePos, getHandle: () => entry && entry.handle }) },
    onCitationClick(attrs, nodePos, ev) { boardPlanOpenCitationLink(attrs, ctx, ev) },
  })
  if (!handle) {
    host.dataset.planMounted = ''
    host.appendChild(boardPlanStaticBlock(doc, ctx, nodeId, { readOnly }))
    return null
  }
  const chapter = findChapter(S.data.outline || [], nodeId)
  entry = {
    handle, nodeId, context: ctx, host, mountEl, readOnly,
    chapter: chapter ? chapter.node : node,
    mode: 'plan',
    focus() { try { handle.focus() } catch { /* ignore */ } },
  }
  S.transient.boardPlanEditors.set(boardPlanKey(ctx, nodeId), entry)
  if (readOnly) {
    // 只读查看：行内链接仍可点击预览，但不提供拖拽起手（不渲染浏览器拖影，也不接编辑/投放）
    try { boardPlanDecorateReadonlyLinks(host) } catch { /* ignore */ }
    return entry
  }
  // 与章节 / 全稿一致：⌘F 打开本节规划稿的查找替换条（工具条 ⋯ → 查找 / 替换… 也从这里打开）
  {
    try {
      installEditorFindBar(host, mountEl, () => (entry && entry.handle ? entry.handle : null), () => {
        try { boardPlanPaintChrome() } catch { /* ignore */ }
      })
    } catch { /* ignore */ }
  }
  // 点击宿主任意处也当作激活这一节（PM focus 可能被 preventDefault 拦截）
  host.addEventListener('mousedown', () => boardPlanSetActive(entry))
  boardPlanInstallHostEvents(entry)
  boardPlanInstallNoteRefDrag(host, ctx)
  return entry
}

/** ③ 右栏只读规划：把行内链接 DOM 的拖拽与提示改成只读预览口径（节点渲染不区分上下文，挂载后统一处理）。 */
function boardPlanDecorateReadonlyLinks(host) {
  if (!host || typeof host.querySelectorAll !== 'function') return
  for (const el of host.querySelectorAll('.wd-rd-cite')) {
    try { el.setAttribute('title', tr('board.citationClickPreviewThisReference', { text: el.textContent || '' })) } catch { /* ignore */ }
  }
  for (const el of host.querySelectorAll('.wd-rd-note, .wd-rd-anno, .wd-rd-chat')) {
    try { el.setAttribute('draggable', 'false') } catch { /* ignore */ }
    const label = el.getAttribute('data-note-label') || el.getAttribute('data-anno-label') || el.getAttribute('data-chat-label') || el.textContent || ''
    if (el.classList && el.classList.contains('wd-rd-note')) {
      const src = el.getAttribute('data-note-source') || ''
      el.setAttribute('title', tr('board.noteLinkClickPreviewNote', { label: label || (isEnglish() ? 'Note' : tr('lib.import.notes')), source: src ? ` · ${src}` : '' }))
    } else if (el.classList && el.classList.contains('wd-rd-anno')) {
      el.setAttribute('title', tr('board.annotationReferenceClickPreviewAnnotation', { label: label || (isEnglish() ? 'Annotation' : tr('lib.material.annotations')) }))
    } else if (el.classList && el.classList.contains('wd-rd-chat')) {
      el.setAttribute('title', tr('board.chatLinkClickPreviewChat', { label: label || (isEnglish() ? 'Chat' : tr('lib.detail.chats')) }))
    }
  }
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

/** ② 大纲 / ③ 右栏规划共用的一个小节：标题 + 富文本规划稿。 */
