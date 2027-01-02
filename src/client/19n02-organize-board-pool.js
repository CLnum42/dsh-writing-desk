/* ───────────────────────── ② 提纲右栏「素材」池：范围分段与笔记卡片 ─────────────────────────
 * 范围分段常显在工具行（全部 / 未归类 / 本章，带计数）；右栏容器 ≤300px 时由 CSS 收起，选项回到筛选弹窗。
 * 卡片瘦身：标题最多 2 行，来源行与徽标合并一行（最多 2 枚徽标 + 「+N」），页脚只留时间与动作。
 */

/** 范围分段是否收进筛选弹窗：仅在真实布局窄栏（clientWidth ≤ 300）成立；未测量时按宽栏处理。 */
function boardNoteScopeCollapsedInPop() {
  const root = S.transient.boardPoolEls && S.transient.boardPoolEls.root
  const w = root && Number(root.clientWidth) || 0
  return w > 0 && w <= 300
}

/** 我的笔记范围分段（全部 / 未归类 / 本章，带计数）；点选即时重绘列表，搜索框保持原位不动。 */
function boardNoteScopeSeg(key) {
  const cur = boardNoteScopeNow(key)
  const counts = boardNoteScopeCounts(key)
  const btns = boardNoteScopeOptions(key).map(([val, label]) => h('button', {
    class: 'wd-seg-btn' + (cur === val ? ' on' : ''), type: 'button',
    'aria-pressed': String(cur === val), title: boardNoteScopeTipOf(val),
    dataset: { boardNoteScope: val, boardNoteScopeInline: '1' },
    onClick: () => {
      if (boardNoteScopeNow(key) === val) return
      S.ui.boardNoteScope = val
      boardPaintPool()
    },
  }, h('span', { class: 'wd-seg-t' }, tr(label)), h('span', { class: 'wd-seg-n' }, String(counts[val] || 0))))
  return h('div', { class: 'wd-seg wd-board-scope-seg', role: 'group', 'aria-label': tr('board.notesScope') }, ...btns)
}

/** 局部刷新范围分段的选中态与计数（不重建按钮，避免打断搜索框焦点与悬停）。 */
function paintBoardNoteScopeSeg(seg, key) {
  if (!seg || typeof seg.querySelectorAll !== 'function') return
  const cur = boardNoteScopeNow(key)
  const counts = boardNoteScopeCounts(key)
  for (const b of seg.querySelectorAll('[data-board-note-scope-inline]')) {
    const val = b.getAttribute('data-board-note-scope')
    const on = val === cur
    if (b.classList) b.classList.toggle('on', on)
    if (b.setAttribute) b.setAttribute('aria-pressed', String(on))
    const n = b.querySelector('.wd-seg-n')
    if (n) n.textContent = String(counts[val] || 0)
  }
}

/** 右栏的一行：统一右栏卡片（.wd-rp-card）；整卡可拖到中栏对应小节，页脚动作是键盘可达的同一动作。 */
function boardPoolRow(n, key, canDrop) {
  const archived = projectIsArchived()
  const canDropNow = canDrop && !archived
  const color = noteColorOf(n)
  const inChapter = !!key && boardChapterNoteIds(key).includes(n.id)
  const inScope = !!key && boardScopeNodeIds(key).some(k => boardChapterNoteIds(k).includes(n.id))
  const scopeSet = new Set(key ? boardScopeNodeIds(key) : [])
  const others = usageOf('note', n.id).filter(x => !scopeSet.has(x.node.id))
  const lead = noteCardLead(n, 90)
  const chapterBtn = key ? (inChapter ? h('button', {
    class: 'wd-btn wd-btn-sm wd-rp-action wd-rp-unlink',
    type: 'button', disabled: archived,
    title: tr('board.removeThisSectionSMaterials'),
    'aria-label': tr('board.removeThisSectionSMaterials'),
    onClick: e => { e.stopPropagation(); boardToggleChapter(n.id, key) },
  }, ic('close', 12), tr('board.remove')) : h('button', {
    class: 'wd-btn wd-btn-sm wd-rp-action',
    type: 'button', disabled: archived,
    title: archived ? tr('lib.material.projectArchivedReadOnlyUnarchive') : tr('board.linkMaterialsAlsoAddsNote', { title: boardColTitle(key) }),
    'aria-label': tr('board.linkSectionMaterials'),
    onClick: e => { e.stopPropagation(); boardToggleChapter(n.id, key) },
  }, ic('plus', 12), tr('board.linkSection'))) : (boardColumns().length ? (() => {
    const titles = linkedChapterTitles(n.id)
    return h('button', {
      class: 'wd-btn wd-btn-sm wd-rp-action' + (titles.length ? ' linked' : ''),
      type: 'button', disabled: archived,
      title: (archived ? (tr('lib.material.projectArchivedReadOnlyUnarchive')) : ((titles.length ? tr('board.linkedClickChooseSections', { titles: (titles.join(tr('lib.ref.listSep'))) }) : tr('lib.library.linkSectionDoesNotWrite')))),
      'aria-label': tr('lib.library.linkSection'),
      'aria-haspopup': 'menu',
      onClick: e => { e.stopPropagation(); openMenu(e.currentTarget, noteChapterMenuItems(n.id), 'right') },
    }, ic(titles.length ? 'check' : 'plus', 12), titles.length ? tr('board.linked3') : tr('lib.library.linkSection'))
  })() : null)
  // 徽标按「挂接关系 > 整理状态 > 内容提示」排序，最多显示 2 枚，其余收进「+N」；已挂本章的「已挂」固定在前两枚内。
  const badgeDefs = []
  if (inScope) badgeDefs.push({
    cls: 'wd-badge wd-badge-ok',
    text: inChapter ? tr('board.attached') : tr('board.thisSection2'),
    title: inChapter ? tr('board.alreadyAttachedUnderTitle', { title: boardColTitle(key) }) : tr('board.alreadyAttachedUnderSectionCurrent'),
  })
  if (others.length) badgeDefs.push({
    cls: 'wd-badge',
    text: tr('board.usedSections', { n: others.length }),
    title: tr('board.linked', { list: others.map(x => x.node.title || tr('outline.untitledChapter')).join(tr('lib.ref.listSep')) }),
  })
  if (noteInInbox(n)) badgeDefs.push({ cls: 'wd-badge', text: tr('lib.library.inbox'), title: tr('lib.library.inboxUnprocessed') })
  if (noteAiSummaryText(n)) badgeDefs.push({ cls: 'wd-badge wd-badge-accent', text: tr('lib.material.aiSummary'), title: tr('lib.material.hasAiSummary') })
  if (noteAiSummaryStale(n)) badgeDefs.push({ cls: 'wd-badge wd-badge-warn', text: tr('lib.material.summaryStale'), title: tr('lib.material.noteChangedAfterSummaryRegenerate') })
  if (n.kind === 'zotero-annotation') badgeDefs.push({ cls: 'wd-badge wd-badge-accent', text: tr('lib.material.zoteroAnnotation') })
  else if (n.kind === 'zotero-note') badgeDefs.push({ cls: 'wd-badge wd-badge-accent', text: tr('lib.noteSource.zoteroNote') })
  else if (n.kind === 'file-block') badgeDefs.push({ cls: 'wd-badge wd-badge-accent', text: tr('lib.material.fileExcerpt'), title: (n.source && n.source.fileName) || '' })
  else if (n.kind === 'image-note') badgeDefs.push({ cls: 'wd-badge wd-badge-accent', text: tr('lib.annoType.image'), title: (n.source && n.source.fileName) || '' })
  else if (n.source && n.source.kind === 'local-file') badgeDefs.push({ cls: 'wd-badge wd-badge-accent', text: tr('lib.detail.importedDocument'), title: n.source.fileName || '' })
  if (isNoteTruncated(n)) badgeDefs.push({ cls: 'wd-badge wd-badge-err', text: tr('lib.material.contentWarning'), title: tr('lib.library.onlyShortExcerptWasAvailable') })
  if (n.edited) badgeDefs.push({ cls: 'wd-badge wd-badge-warn', text: tr('lib.library.edited'), title: tr('lib.library.youEditedThisManuallyYour') })
  const shownBadges = badgeDefs.slice(0, 2)
  const restBadges = badgeDefs.slice(2)
  const badgeNodes = shownBadges.map(b => h('span', { class: b.cls, title: b.title || undefined }, b.text))
  if (restBadges.length) badgeNodes.push(h('span', {
    class: 'wd-badge wd-badge-more',
    title: tr('board.moreBadgesTip', { list: restBadges.map(b => b.text).join(tr('lib.ref.listSep')) }),
  }, tr('board.moreBadges', { n: restBadges.length })))
  const subParts = []
  const srcLine = noteCardSourceLine(n)
  if (srcLine) subParts.push(srcLine)
  if (badgeNodes.length) subParts.push(h('span', { class: 'wd-rp-badges' }, ...badgeNodes))
  const row = h('div', {
    class: 'wd-org-row wd-rp-card' + (isActiveLibDetail('note', n.id) ? ' active' : '') + (inScope ? ' in-chapter' : ''),
    style: color && !inScope ? { borderLeftColor: color } : undefined,
    draggable: canDropNow ? 'true' : null,
    dataset: { noteId: n.id },
    title: canDropNow ? tr('board.clickOpenDragDropPoint', { title: boardColTitle(key) }) : tr('board.clickOpen'),
  },
    canDropNow ? h('span', { class: 'wd-drag-handle', 'aria-hidden': 'true' }, ic('grip', 14)) : null,
    h('div', { class: 'wd-li-main wd-rp-main' },
      h('div', { class: 't' }, lead),
      subParts.length ? h('div', { class: 'wd-rp-subline' }, ...subParts) : null,
      h('div', { class: 's wd-rp-foot' },
        h('div', { class: 'wd-rp-meta' },
          color ? colorSwatch(color, 9) : null,
          h('span', { class: 'wd-rp-when' }, boardNoteTime(n.updatedAt)),
        ),
        h('div', { class: 'wd-rp-acts' },
          chapterBtn,
          noteOpenDefaultBtn(n, 'wd-li-open'),
        ),
      ),
    ),
  )
  row.addEventListener('click', e => {
    const t = e.target
    if (t && t.closest && (t.closest('button') || t.closest('.wd-note-open'))) return
    openLibDetail('note', n.id)
  })
  // 悬停即开始预取 Zotero 截图 / 回链，点开右栏详情时首帧直接显示
  row.addEventListener('mouseenter', () => { { try { prefetchNoteZoteroMedia(n, { high: true }) } catch { /* ignore */ } } })
  if (canDropNow) {
    const orgScope = () => (row.closest ? (row.closest('.wd-org') || rootEl) : rootEl)
    row.addEventListener('dragstart', e => {
      // 拖到左栏章节行仍可挂接（S.transient.boardDrag）；拖到规划稿落点则按材料拖放插入全文（startMaterialDrag）
      S.transient.boardDrag = { noteId: n.id, fromKey: null }
      row.classList.add('dragging')
      boardSetDragging(true, orgScope())
      startMaterialDrag(e, 'note', n)
    })
    row.addEventListener('dragend', () => {
      S.transient.boardDrag = null
      row.classList.remove('dragging')
      boardClearMark()
      boardSetDragging(false, orgScope())
    })
  }
  return row
}
