/* ── 19na4：② 规划稿行内素材引用块（笔记 / 批注 / 对话） ——
 * 点击统一先弹只读参考浮层（openReferencePeek），浮层里「打开详情」才在右栏展开；
 * ② 大纲（board）与 ③ 章节右栏只读规划（material）各按上下文落地；静态回退与编辑器同一套三段结构。 */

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
  const anno = (() => { try { return isAnnotationNote(n) } catch { return false } })()
  const anchorEl = boardPlanRefAnchor(event, fallbackEl)
  if (context === 'material') {
    // ③ 章节右栏：只读参考浮层就地预览，不切到 ②、不卸载编辑器；「打开详情」进详情抽屉（仍在写作现场）
    openReferencePeek({
      kind: anno ? 'annotation' : 'note', attrs, note: n, anchorEl,
      onOpenDetail: () => openDetailDrawer(anno ? 'annotation' : 'note', id, { note: n }),
    })
    return
  }
  // ② 提纲：与 ③ 右栏规划同一行为——先就地弹只读预览浮层，不换掉右栏素材列表；「打开详情」再落到右栏详情
  openReferencePeek({
    kind: anno ? 'annotation' : 'note', attrs, note: n, anchorEl,
    onOpenDetail: () => { void openLibDetail('note', id) },
  })
}

/** 点击批注引用链接：就地弹只读参考浮层；「打开详情」在右栏切到「文献批注」并定位到那一条批注。 */
function boardPlanOpenAnnoLink(attrs, context, event, fallbackEl, edit) {
  const a = attrs || {}
  const lookupId = String(a.annotationId || a.noteId || '')
  if (!lookupId) return
  const card = boardPlanFindNote(lookupId)
  if (!card || card.kind !== 'zotero-annotation') { toast(tr('lib.detail.thisAnnotationNoLongerExists'), 'warn'); return }
  // 批注笔记化：新节点的 noteId 是所属批注笔记 id（旧节点 noteId 是旧逐条批注笔记 id）
  const bookId = String(card.bookId || a.noteId || '')
  const annotationId = String(card.id || a.annotationId || '')
  const anchorEl = boardPlanRefAnchor(event, fallbackEl)
  const openAnnoDetail = () => {
    S.ui.boardPoolKind = 'annos'
    if (S.ui.mode === 'library' && S.ui.noteView === 'board') { openLibDetail('note', bookId, { keepBoard: true, anchor: annotationId }); return }
    openLibDetail('note', bookId, { anchor: annotationId })
  }
  if (context === 'material') {
    const pickPos = edit && typeof edit.pos === 'number' ? edit.pos : -1
    const pickHandle = edit && typeof edit.getHandle === 'function' ? edit.getHandle() : null
    openReferencePeek({
      kind: 'annotation', attrs, note: card, anchorEl,
      onOpenDetail: () => openDetailDrawer('annotation', annotationId, { note: card }),
      onSwap: pickPos >= 0 && pickHandle
        ? () => { openAnnoRefPicker(anchorEl, pickHandle, { pos: pickPos, attrs: a, buildAttrs: id => boardPlanAnnoAttrs(id, a) }) }
        : null,
      swapTitle: tr('board.switchAnotherAnnotationThisReference'),
    })
    return
  }
  openReferencePeek({
    kind: 'annotation', attrs, note: card, anchorEl,
    onOpenDetail: openAnnoDetail,
  })
}

/** 点击对话链接：就地弹只读参考浮层；「打开详情」在右栏打开对应会话详情。 */
function boardPlanOpenChatLink(attrs, context, event, fallbackEl) {
  const id = String(attrs && attrs.chatId || '')
  if (!id) return
  const s = boardPlanFindChat(id)
  if (!s) { toast(tr('board.thisChatNoLongerExists'), 'warn'); return }
  const anchorEl = boardPlanRefAnchor(event, fallbackEl)
  if (context === 'material') {
    openReferencePeek({
      kind: 'chat', attrs, session: s, anchorEl,
      onOpenDetail: () => openDetailDrawer('chat', id, { session: s }),
    })
    return
  }
  openReferencePeek({
    kind: 'chat', attrs, session: s, anchorEl,
    onOpenDetail: () => {
      const inBoard = S.ui.mode === 'library' && S.ui.noteView === 'board'
      if (inBoard) {
        // ② 大纲里点「打开详情」：与笔记 / 批注链接一致，先落盘当前正在编辑的笔记再切详情，
        // 不能直接覆盖 S.ui.libDetail，否则笔记自动保存缓冲期内未落盘的修改会丢失。
        S.ui.boardPoolKind = 'chats'
        void openLibDetail('chat', id, { keepBoard: true })
        return
      }
      S.ui.libDetail = { kind: 'chat', id }
      if (S.ui.rightOpen === false) { S.ui.rightOpen = true; if (typeof S.transient.panePrefs === 'object' && S.transient.panePrefs) S.transient.panePrefs.right = true }
      saveUiPrefs()
      refreshRegion('lib')
    },
  })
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
