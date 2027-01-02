/** 点击文献引用夹注：② 大纲在右栏切到「文献批注」并钻进这篇文献的批注清单；③ 章节右栏只读规划弹出文献引用信息。 */
function boardPlanOpenCitationLink(attrs, context, event, fallbackEl) {
  const raw = String((attrs && attrs.key) || '')
  const keys = splitCiteKeys(raw)
  const refs = S.data.refs || []
  const valid = keys.filter(k => k && refs.some(r => r && String(r.key) === k))
  if (!valid.length) { toast(tr('lib.material.referenceNotFoundReferencePool', { keys: (keys.join(tr('lib.ref.listSep')) || tr('lib.material.emptyKey')) }), 'warn'); return }
  if (context === 'material') {
    // ③ 章节右栏「大纲规划」：与笔记 / 批注 / 对话链接同层级——先就地弹只读参考浮层，
    // 不再整窗弹「文献详情」；点浮层里的「打开详情」才落到文献详情弹窗（与正文其他地方一致）。
    const anchorEl = boardPlanRefAnchor(event, fallbackEl)
    const label = String(
      (fallbackEl && fallbackEl.textContent)
      || (event && event.target && event.target.textContent)
      || '',
    ).trim()
    openReferencePeek({
      kind: 'citation',
      attrs,
      refs: valid.map(k => refs.find(r => String(r.key) === k)).filter(Boolean),
      label,
      anchorEl,
      onOpenDetail: key => openDetailDrawer('ref', String(key || valid[0])),
    })
    return
  }
  const inBoard = S.ui.mode === 'library' && S.ui.noteView === 'board'
  if (!inBoard) { activateCitationReference(raw); return }
  const key = valid[0]
  const go = () => {
    if (!S.data.project) return
    try { resetLibDetail() } catch { /* ignore */ }
    S.ui.libDetail = null
    S.ui.boardPoolKind = 'annos'
    S.transient.matRefKey = key
    resetLitAnnoFilters()
    if (S.ui.rightOpen === false) {
      S.ui.rightOpen = true
      if (typeof S.transient.panePrefs === 'object' && S.transient.panePrefs) S.transient.panePrefs.right = true
    }
    saveUiPrefs()
    if (rootEl && rootEl.querySelector('[data-region="board-pool"]')) refreshRegion('board-pool')
    else render()
    setTimeout(() => {
      try {
        if (!rootEl || !S.data.project) return
        const safe = key.replace(/["\\]/g, '')
        const card = rootEl.querySelector(`.wd-lit-anno-head[data-lit-ref="${safe}"], .wd-lit-row[data-lit-ref="${safe}"]`)
        if (!card) return
        card.classList.add('is-cite-target')
        setTimeout(() => { try { card.classList.remove('is-cite-target') } catch { /* ignore */ } }, 2100)
      } catch { /* ignore */ }
    }, 50)
  }
  if (S.ui.libDetail && typeof flushLibDetailNote === 'function') {
    Promise.resolve(flushLibDetailNote()).then(ok => { if (ok) go() }).catch(() => { /* 保存失败留在原处 */ })
    return
  }
  go()
}

function boardPlanRichSection(sec, opts) {
  const inMat = !!(opts && opts.inMaterial)
  const readOnly = !!(opts && opts.readOnly)
  const context = inMat ? 'material' : 'board'
  const nodeKey = sec.node.id
  const doc = boardPlanEnsureDoc(sec.node)
  const noteCount = boardPlanRefIdsFromDoc(doc).length
  const host = h('div', {
    class: 'wd-plan-rich-host',
    dataset: { planNode: nodeKey, planContext: context, ...(readOnly ? { planReadonly: '1' } : {}) },
  })
  const hideHead = !inMat && sec.isRoot
  const showActs = !inMat && !readOnly
  const header = hideHead ? null : h('header', { class: 'wd-plan-sec-head' },
    sec.number ? h('span', { class: 'wd-plan-sec-no' }, sec.number) : null,
    h('h3', { class: 'wd-plan-sec-title' }, sec.title),
    showActs ? h('span', { class: 'wd-plan-sec-head-acts' },
      h('span', { class: 'wd-plan-sec-note-n' }, noteCount ? tr('board.notes', { n: noteCount }) : ''),
      h('button', {
        class: 'wd-iconbtn wd-plan-addbtn', type: 'button', disabled: projectIsArchived(),
        title: projectIsArchived() ? tr('board.projectIsArchivedReadOnly2') : tr('board.addNoteLink'), 'aria-label': tr('board.addNoteLink'),
        onClick: e => { e.stopPropagation(); openLinksModal('note', nodeKey, { planMode: true, onApplied: res => boardPlanApplyPickerResult(nodeKey, res) }) },
      }, ic('plus', 12)),
    ) : null,
  )
  const secEl = h('section', {
    class: 'wd-plan-sec' + (sec.isRoot ? ' is-root' : '') + (sec.depth > 0 ? ' depth-' + Math.min(sec.depth, 3) : '') + (readOnly ? ' is-readonly' : ''),
    dataset: { chapterId: nodeKey, depth: String(sec.depth) },
  }, header, host)
  if (!readOnly) {
    // 拖到小节标题 / 空白处：把材料（笔记 / 批注 / 对话）插到本节规划稿末尾（只读查看模式不接编辑）
    secEl.addEventListener('dragover', e => {
      const dm = boardPlanMaterialPayload(e)
      if (!dm) return
      if (e.target && e.target.closest && e.target.closest('.wd-plan-rich-host')) return
      e.preventDefault()
      try { if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy' } catch { /* ignore */ }
      boardSetMark(secEl, 'drop-into')
      showBoardDropHintNear(secEl, boardPlanDropHint(dm))
    })
    secEl.addEventListener('dragleave', e => {
      const to = e.relatedTarget
      if (to && secEl.contains(to)) return
      boardClearMark()
      try { hideMaterialDropCaret() } catch { /* ignore */ }
    })
    secEl.addEventListener('drop', e => {
      const dm = boardPlanMaterialPayload(e)
      if (!dm) return
      if (e.target && e.target.closest && e.target.closest('.wd-plan-rich-host')) return
      e.preventDefault()
      boardPlanDropAppend(e, nodeKey, context, dm)
    })
  }
  return secEl
}

function boardPlanDropAppend(e, nodeKey, context, dm) {
  const payload = dm || boardPlanMaterialPayload(e)
  boardClearMark()
  boardSetDragging(false)
  hideMaterialDropCaret()
  if (!payload) return
  const ctx = context || 'board'
  const entry = (boardPlanEntryForNode(ctx, nodeKey) || boardPlanEntryForNode('board', nodeKey) || boardPlanEntryForNode('material', nodeKey))
  let endPos = null
  try { if (entry && entry.handle && entry.handle.view) endPos = Math.max(0, entry.handle.view.state.doc.content.size - 1) } catch { endPos = null }
  boardPlanApplyMaterialDrop(entry, nodeKey, ctx, payload, endPos)
  try { S.transient.dragMaterial = null } catch { /* ignore */ }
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
