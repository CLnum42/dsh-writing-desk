function boardPoolCol() {
      if (S.ui.libDetail) {
        const d = S.ui.libDetail
        const backLabel = tr('nav.stepMaterials')
        // 非对话详情：来源胶囊 / AI / ⋯ 直接挂进外层面板头同一行，卡片内不再重复一层头部
        const detailActs = d.kind === 'chat' ? null : libDetailHeadHost(d)
        const backToList = () => { void closeLibDetail() }
        // 栏头标题就是列表名（素材）：详情态下它本身就是返回列表的按钮，不再另设返回箭头
        return h('section', { class: 'wd-org-pool detail wd-pane-right', 'aria-label': tr('board.readEdit'), style: { width: paneWidthPx('right') + 'px', flexBasis: paneWidthPx('right') + 'px' } },
          (renderPaneHeader({
            title: backLabel, titleTitle: tr('board.backToListTitle', { label: backLabel }), onTitleClick: backToList,
            actions: detailActs
          })),
          renderLibDetail({ backLabel, headHost: detailActs, onBack: backToList }),
        )
      }
      const kind = boardPoolKindNow()
      const key = orgChapterId()
      const canDrop = !!key
      // 与右栏列表同口径：含「已挂到大纲的收件箱笔记」，避免类型徽标比实际可列出的条目少
      const notesTotal = authorNotes().length
      const refsTotal = (S.data.refs || []).length
      const chatsTotal = boardChatUniverse().length
      const kindBtn = (k, label, shortLabel, n, title) => h('button', {
        class: 'wd-seg-btn' + (kind === k ? ' on' : ''), type: 'button', 'aria-pressed': String(kind === k),
        dataset: { boardPoolKind: k }, title,
        onClick: () => {
          if (kind === k) return
          if (S.ui.libDetail) flushLibDetailNote()
          S.ui.libDetail = null
          S.ui.boardPoolKind = k
          if (k === 'annos') S.transient.matRefKey = ''
          resetLitAnnoFilters()
          saveUiPrefs()
          refreshRegion('board-pool')
        },
      }, h('span', { class: 'wd-seg-long' }, label), h('span', { class: 'wd-seg-short' }, shortLabel), h('span', { class: 'wd-seg-n wd-mat-tab-n' }, String(n)))
      // ② 右栏只有一个「素材」池，用类型切换在 我的笔记 / 文献批注 / AI 对话 之间切换（不再占顶层页签）
      const typeSeg = h('div', { class: 'wd-seg wd-board-typeseg', role: 'group', 'aria-label': tr('board.materialTypeNotesAnnotationsChats') },
        kindBtn('notes', tr('lib.library.tabMyNotes'), tr('board.notesShort'), notesTotal, tr('board.myNotesSearchFilterDrag')),
        kindBtn('annos', tr('lib.material.tabRefAnno'), tr('board.refsShort'), refsTotal, tr('board.referenceAnnotationsListsAllReferences')),
        kindBtn('chats', tr('lib.library.tabAiChats'), tr('board.chatsShort'), chatsTotal, tr('board.aiChatsChatHistoryAssistant')),
      )
      // 新建 / 导入低频收进栏头 ⋯，但在我的笔记 / 文献批注 / 对话三种类型下都常驻，切到文献或对话也能随手新建笔记
      const moreBtn = h('button', {
        class: 'wd-iconbtn wd-pool-more-btn', type: 'button',
        title: tr('board.moreNewNoteImportNotes'), 'aria-label': tr('board.moreNewNoteImportNotes'),
        'aria-haspopup': 'menu',
        onClick: e => openMenu(e.currentTarget, [
          { label: tr('lib.library.newNote'), hint: tr('board.empty'), icon: 'plus', onClick: () => { closeMenus(); openLibDetail('note', null, { template: 'blank' }) } },
          ...noteTemplateMenuItems().slice(1).map(it => ({ ...it, label: it.label, hint: tr('board.templateHintPrefix', { hint: it.hint }) })),
          { divider: true },
          { label: tr('board.importNotes'), icon: 'download', onClick: () => openImportPanel() },
        ], 'right'),
      }, ic('more', 14))
      const countEl = h('span', { class: 'wd-mat-count' })
      const listEl = h('div', kind === 'annos'
        ? { class: 'wd-mat-body wd-lit-host' }
        : { class: 'wd-org-list wd-scroll', 'data-scroll-key': 'org-pool-' + kind })
      const head = (scopeTip, scopeLabel, extraActions) => renderPaneHeader({
        title: tr('nav.stepMaterials'), titleClass: 'wd-org-head-t', className: 'wd-org-head',
        scope: scopeLabel || tr('board.allSections'), scopeTitle: scopeTip,
        meta: countEl, actions: [...(extraActions || []), moreBtn],
      })

      if (kind === 'chats') {
        S.transient.boardPoolEls = { kind: 'chats', list: listEl, count: countEl, key, canDrop }
        { try { libChatsEnsureLoaded() } catch { /* ignore */ } }
        const filterBtn = paneFilterButton({
          dataset: { boardChatFilterBtn: '1' },
          onClick: () => openLibFilterPop(filterBtn.btn, (box, refresh, foot) => renderBoardChatFilterPop(box, refresh, foot), { title: tr('lib.material.filterSort'), ariaLabel: tr('lib.material.filterSort') }),
        })
        const bar = paneSearchBar({
          value: S.ui.boardChatFilter || '', focusKey: 'filter-board-chats',
          placeholder: tr('board.searchChatTitleMessages'), ariaLabel: tr('board.searchChats'),
          setValue: v => { S.ui.boardChatFilter = v }, onChange: () => boardPaintPool(),
          trailing: [filterBtn.btn],
        })
        S.transient.boardPoolEls.paintTools = () => paintBoardChatTools(filterBtn)
        const col = h('section', {
          class: 'wd-org-pool wd-board-side', 'aria-label': tr('board.materialsChats'), dataset: { boardPoolKind: 'chats' },
          style: { width: paneWidthPx('right') + 'px', flexBasis: paneWidthPx('right') + 'px' },
        },
          head(tr('board.scopeProjectWideChatsDrag'), tr('board.wholeProject')),
          typeSeg,
          h('div', { class: 'wd-left-tools wd-pool-tools' }, bar.root),
          listEl,
        )
        boardPaintPool()
        return col
      }

      if (kind === 'annos') {
        // 与 ③ 章节右栏「文献批注」共用同一套组件：全部文献 → 点击看批注；拖文献 / 批注进规划稿或点行内按钮插入。
        // 钻取到单篇文献时，栏头胶囊改为「文献批注」并在 title 给出当前文献名，计数同步显示批注条数（不再写「全部文献 25」误导层级）。
        const drillKey = String(S.transient.matRefKey || '')
        const drillRef = drillKey ? (S.data.refs || []).find(r => r && String(r.key) === drillKey) : null
        S.transient.boardPoolEls = { kind: 'annos', list: listEl, count: countEl, key, canDrop }
        const col = h('section', {
          class: 'wd-org-pool wd-board-side', 'aria-label': tr('board.materialsReferenceAnnotations'), dataset: { boardPoolKind: 'annos' },
          style: { width: paneWidthPx('right') + 'px', flexBasis: paneWidthPx('right') + 'px' },
        },
          (head(drillRef ? tr('board.currentRefDrillTip', { title: drillRef.title || drillRef.key }) : tr('lib.material.scopeProjectReferenceLibraryShared'), drillRef ? tr('lib.material.referenceAnnotations') : tr('lib.material.allReferences'))),
          typeSeg,
          listEl,
        )
        boardPaintPool()
        return col
      }

      const filterBtn = paneFilterButton({
        dataset: { boardNoteFilterBtn: '1' },
        onClick: () => openLibFilterPop(filterBtn.btn, (box, refresh, foot) => renderBoardNoteFilterPop(box, refresh, foot, key), { title: tr('lib.material.filterSort'), ariaLabel: tr('lib.material.filterSort') }),
      })
      const scopeSeg = boardNoteScopeSeg(key)
      const searchBar = paneSearchBar({
        value: S.ui.noteFilter || '', focusKey: 'filter-notes',
        placeholder: tr('board.searchNoteTitleTextTags'), ariaLabel: tr('board.searchNotes'),
        setValue: v => { S.ui.noteFilter = v }, onChange: () => { scheduleNoteSearch(S.ui.noteFilter); boardPaintPool() },
        trailing: [scopeSeg, filterBtn.btn],
      })
      S.transient.boardPoolEls = {
        kind: 'notes', list: listEl, count: countEl, key, canDrop, scopeSeg,
        paintTools: () => { paintBoardNoteTools(filterBtn, key); paintBoardNoteScopeSeg(scopeSeg, key) },
      }
      // 栏头只留标题「素材」与 ⋯ 菜单：总数已在类型分段上，范围已常显在工具行
      const col = h('section', {
        class: 'wd-org-pool wd-board-side', 'aria-label': tr('board.materialsNotes'), dataset: { boardPoolKind: 'notes' },
        style: { width: paneWidthPx('right') + 'px', flexBasis: paneWidthPx('right') + 'px' },
      },
        renderPaneHeader({
          title: tr('nav.stepMaterials'), titleClass: 'wd-org-head-t', className: 'wd-org-head',
          actions: [moreBtn],
        }),
        typeSeg,
        h('div', { class: 'wd-left-tools wd-pool-tools wd-notes-tools' }, searchBar.root),
        listEl,
      )
      S.transient.boardPoolEls.root = col
      boardPaintPool()
      return col
    }

    /* —— 三栏 —— */

    function buildNoteOrganize() {
      boardResetHosts()
      // 左栏与 ③ / ④ 同一套大纲：可以收起；收起后不留竖轨，把手贴工作区边缘（与 ③ / ④ 同一枚边界把手）
      const showLeft = S.ui.leftOpen && !S.ui.focusMode
      const showRight = S.ui.rightOpen && !S.ui.focusMode
      const awDock = assistantV2DockedRail()
      const aiwSlot = typeof aiwSlotInFlow === 'function' && aiwSlotInFlow()
      const org = h('div', { class: 'wd-org' + (aiwSlot ? ' has-aiw-slot' : '') },
        showLeft ? [boardOutlineCol(), renderPaneSplitter('left')] : renderPaneEdge('left'),
        boardMiddleCol(),
        aiwSlot ? [renderPaneSplitter(awDock ? 'ai' : 'right'), renderAiWSlot()] : awDock ? [renderPaneSplitter('ai'), renderAssistantV2DockPane()] : (showRight ? [renderPaneSplitter('right'), h('div', { class: 'wd-board-pool-region', 'data-region': 'board-pool', style: { display: 'contents' } }, boardPoolCol())] : renderPaneEdge('right')),
      )
      // 右栏不做批量勾选：选中只来自中栏卡片，「全选当前」不出现
      S.transient.noteShownIds = []
      // 详情打开时右栏只剩详情 DOM：自动保存 / 新建回包触发的列表刷新不能重建整个素材池，否则会销毁 ProseMirror、丢焦点与光标；
      // 关闭详情（closeLibDetail）或切换类型时再统一刷新清单与计数。
      S.transient.libListRefresh = () => {
        try {
          if (S.ui.mode === 'library' && S.ui.noteView === 'board' && S.ui.libDetail) return
          refreshMaterialViews()
        } catch { /* ignore */ }
      }
      S.transient.libBarRefresh = boardPaintBar
      boardPaintBar()
      return org
    }

    /* —— ② 大纲右栏「我的笔记」范围与筛选（搜索不动；范围：全部 / 未归类 / 本章；筛选浮层：类型 + 颜色） —— */

    function boardNoteScopeNow(key) {
      const k = S.ui.boardNoteScope
      if (k === 'unused') return 'unused'
      if (k === 'chapter' && key) return 'chapter'
      return 'all'
    }

    function boardNoteScopeOptions(key) {
      return key ? [['all', tr('lib.material.all')], ['unused', tr('board.unlinked')], ['chapter', tr('lib.material.thisSection')]] : [['all', tr('lib.material.all')], ['unused', tr('board.unlinked')]]
    }

    /** 只按搜索词过滤的候选池（给筛选浮层里的类型 / 颜色计数用，不受当前类型 / 颜色筛选影响）。 */
    function boardNoteSearchPool() {
      const q = String(S.ui.noteFilter || '').trim().toLowerCase()
      return authorNotes().filter(n => noteSearchPasses(n, q))
    }

    /** 搜索 + 类型 + 颜色筛选后的候选池（尚未套用「全部 / 未归类 / 本章」范围）。 */
    function boardNoteFacetPool() {
      const q = String(S.ui.noteFilter || '').trim().toLowerCase()
      return authorNotes().filter(n => notePassesBoardFilter(n, q))
    }

    function boardNoteInChapterScope(n, key) {
      if (!key) return false
      const scopeSet = new Set(boardScopeNodeIds(key))
      return usageOf('note', n.id).some(x => scopeSet.has(x.node.id))
    }

    function boardNoteScopeCounts(key) {
      const base = boardNoteFacetPool()
      const counts = { all: base.length, unused: 0, chapter: 0 }
      for (const n of base) {
        if (!usageOf('note', n.id).length) counts.unused++
        if (key && boardNoteInChapterScope(n, key)) counts.chapter++
      }
      return counts
    }

    /** 生效中的筛选 / 排序项数（文献 + 类型 + 颜色 + 排序；范围常显不计入徽标，搜索词留在搜索框里）。 */
    function boardNoteFilterCount(key) {
      return (S.ui.noteLitFilter ? 1 : 0)
        + (S.ui.noteKindFilter && S.ui.noteKindFilter !== 'all' ? 1 : 0)
        + (S.ui.noteColorFilter ? 1 : 0)
        + (S.ui.noteSort && S.ui.noteSort !== 'updated' ? 1 : 0)
    }

    function boardNoteScopeLabelOf(key, cur) {
      return (boardNoteScopeOptions(key).find(([v]) => v === cur) || ['all', tr('lib.material.all')])[1]
    }

    function boardNoteScopeTipOf(cur) {
      return cur === 'unused' ? tr('board.notesNotLinkedAnySection')
        : cur === 'chapter' ? tr('board.notesLinkedCurrentSectionIts')
          : tr('board.allNotesEligibleWriting')
    }

    /** 刷新「筛选排序」按钮上的生效项数字徽标与悬停摘要；不重建搜索框，输入焦点不丢。 */
    function paintBoardNoteTools(filterBtn, key) {
      const n = boardNoteFilterCount(key)
      if (filterBtn && filterBtn.setActive) filterBtn.setActive(n)
      if (filterBtn && filterBtn.btn) {
        const cur = boardNoteScopeNow(key)
        const counts = boardNoteScopeCounts(key)
        const base = tr('board.currentScope', { label: tr(boardNoteScopeLabelOf(key, cur)), n: counts[cur] || 0, tip: boardNoteScopeTipOf(cur) })
        filterBtn.btn.title = n ? base + tr('board.filterSortActive', { n }) : base
      }
    }

    /** 我的笔记「筛选排序」弹窗（复用 `.wd-filter-pop`）：宽栏只有文献 / 类型 / 颜色 / 排序；窄栏（≤300px）范围分段收进这里。 */
    function renderBoardNoteFilterPop(box, refresh, foot, key) {
      const base = boardNoteSearchPool()
      const hasScopeInPop = boardNoteScopeCollapsedInPop()
      const curScope = boardNoteScopeNow(key)
      const scopeCounts = boardNoteScopeCounts(key)
      const pickScope = v => {
        if (boardNoteScopeNow(key) === v) return
        S.ui.boardNoteScope = v
        boardPaintPool()
        refresh()
      }
      if (hasScopeInPop) {
        box.appendChild(paneFilterSec(tr('lib.library.scope'), boardNoteScopeOptions(key).map(([val, label]) =>
          paneFilterChip({
            label: tr(label), count: scopeCounts[val] || 0, on: curScope === val, title: boardNoteScopeTipOf(val),
            dataset: { boardNoteScope: val }, onClick: () => pickScope(val),
          }))))
      }
      // 文献筛选：与 ① 素材左栏同口径（按所属文献条目单选、再点取消；只列当前候选池里出现过的文献）
      const litItems = noteLitItems(base)
      if (litItems.length) {
        const curLit = S.ui.noteLitFilter || ''
        const pickLit = v => {
          if (!v) { if (!S.ui.noteLitFilter) return; S.ui.noteLitFilter = ''; boardPaintPool(); refresh(); return }
          S.ui.noteLitFilter = S.ui.noteLitFilter === v ? '' : v
          boardPaintPool(); refresh()
        }
        box.appendChild(paneFilterSec(tr('lib.library.literature'), [
          paneFilterChip({
            label: tr('lib.material.all'), count: base.length, on: !curLit,
            dataset: { boardNoteLit: 'all' }, onClick: () => pickLit(''),
          }),
          ...litItems.map(it => paneFilterChip({
            label: it.label, count: it.count, on: curLit === it.key,
            title: tr('lib.library.literatureFilterTip', { title: it.title, n: it.count }),
            dataset: { boardNoteLit: it.key }, onClick: () => pickLit(it.key),
          })),
        ], 'wd-filter-lit'))
      }
      const pickKind = v => {
        S.ui.noteKindFilter = (v === 'all' || S.ui.noteKindFilter === v) ? 'all' : v
        boardPaintPool()
        refresh()
      }
      const pickColor = v => {
        S.ui.noteColorFilter = (v === '' || S.ui.noteColorFilter === v) ? '' : v
        boardPaintPool()
        refresh()
      }
      const kindDefs = [['zotero-note', noteTypeLabelOf('zotero-note')], ['file', noteTypeLabelOf('file')], ['image', noteTypeLabelOf('image')], ['ai-chat', noteTypeLabelOf('ai-chat')], ['local', noteTypeLabelOf('local')]]
      box.appendChild(paneFilterSec(tr('lib.refField.itemType'), [
        paneFilterChip({
          label: tr('lib.material.all'), count: base.length, on: S.ui.noteKindFilter === 'all',
          dataset: { boardNoteKind: 'all' }, onClick: () => pickKind('all'),
        }),
        ...kindDefs.map(([k, label]) => paneFilterChip({
          label, count: base.filter(x => noteTypeKeyOf(x) === k).length, on: S.ui.noteKindFilter === k,
          dataset: { boardNoteKind: k }, onClick: () => pickKind(k),
        })),
      ]))
      const colorCounts = new Map()
      for (const n of base) {
        const k = noteColorKeyOf(n)
        colorCounts.set(k, (colorCounts.get(k) || 0) + 1)
      }
      if (colorCounts.size >= 2 || S.ui.noteColorFilter) {
        const curColor = S.ui.noteColorFilter || ''
        box.appendChild(paneFilterSec(tr('lib.zotero.changeColor'), [
          paneFilterChip({ label: tr('lib.material.allColors'), on: !curColor, dataset: { boardNoteColor: 'all' }, onClick: () => pickColor('') }),
          ...[...colorCounts].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]))).map(([k, cnt]) => paneFilterChip({
            swatch: k === 'none' ? '' : k, label: colorLabel(k === 'none' ? '' : k), count: cnt,
            on: curColor === k, dataset: { boardNoteColor: k }, onClick: () => pickColor(k),
          })),
        ]))
      }
      const sortNow = S.ui.noteSort || 'updated'
      box.appendChild(paneFilterSec(tr('lib.material.sort'), [
        ['updated', tr('lib.library.recentlyUpdated')], ['title', tr('lib.zotero.changeTitle')], ['page', tr('lib.zotero.changePage')],
      ].map(([val, label]) => paneFilterChip({
        label, on: sortNow === val, dataset: { boardNoteSort: val },
        onClick: () => { if (sortNow === val) return; S.ui.noteSort = val; boardPaintPool(); refresh() },
      }))))
      const activeN = boardNoteFilterCount(key) + (hasScopeInPop && curScope !== 'all' ? 1 : 0)
      paneFilterFoot(foot, {
        text: activeN ? tr('lib.material.selected', { n: activeN }) : tr('board.filterTypeSortHint'),
        resetDisabled: !activeN, resetDataset: { boardNoteFilterClear: '1' },
        resetTitle: tr('board.resetFiltersSortKeep'),
        onReset: () => {
          if (hasScopeInPop) S.ui.boardNoteScope = 'all'
          S.ui.noteLitFilter = ''; S.ui.noteKindFilter = 'all'; S.ui.noteColorFilter = ''; S.ui.noteSort = 'updated'
          boardPaintPool()
          refresh()
        },
      })
    }

    /* —— ② 素材 → 对话：「筛选排序」弹窗（范围 + 排序；与我的笔记 / 文献批注同一套弹窗与按钮） —— */

    function boardChatSortNow() {
      const v = S.ui.boardChatSort
      return v === 'title' || v === 'messages' ? v : 'updated'
    }

    function boardChatFilterCount() {
      return (S.ui.boardChatScope && S.ui.boardChatScope !== 'all' ? 1 : 0) + (boardChatSortNow() !== 'updated' ? 1 : 0)
    }

    function paintBoardChatTools(filterBtn) {
      if (filterBtn && filterBtn.setActive) filterBtn.setActive(boardChatFilterCount())
    }

    function boardChatScopeCounts() {
      const q = String(S.ui.boardChatFilter || '').trim()
      const base = boardChatUniverse().filter(s => !q || paneSearchMatches([s.title, ...(Array.isArray(s.messages) ? s.messages.map(m => String(m && m.content || '')) : [])], q))
      const counts = { all: base.length, starred: 0, chapter: 0, full: 0, material: 0, project: 0 }
      for (const s of base) {
        if (s.pinned === true) counts.starred++
        const g = libChatsObjectGroup(libChatsObjectOf(s))
        if (g && counts[g] != null) counts[g]++
      }
      return counts
    }

    function renderBoardChatFilterPop(box, refresh, foot) {
      const scope = String(S.ui.boardChatScope || 'all')
      const counts = boardChatScopeCounts()
      const pickScope = v => {
        if (String(S.ui.boardChatScope || 'all') === v) return
        S.ui.boardChatScope = v
        boardPaintPool()
        refresh()
      }
      box.appendChild(paneFilterSec(tr('lib.library.scope'), [
        paneFilterChip({ label: tr('board.allChats'), count: counts.all, on: scope === 'all', dataset: { boardChatScope: 'all' }, onClick: () => pickScope('all') }),
        paneFilterChip({ label: tr('board.starred'), count: counts.starred, on: scope === 'starred', dataset: { boardChatScope: 'starred' }, onClick: () => pickScope('starred') }),
        paneFilterChip({ label: tr('nav.stepChapter'), count: counts.chapter || 0, on: scope === 'chapter', dataset: { boardChatScope: 'chapter' }, onClick: () => pickScope('chapter') }),
        paneFilterChip({ label: tr('nav.stepBody'), count: counts.full || 0, on: scope === 'full', dataset: { boardChatScope: 'full' }, onClick: () => pickScope('full') }),
        paneFilterChip({ label: tr('nav.stepMaterials'), count: counts.material || 0, on: scope === 'material', dataset: { boardChatScope: 'material' }, onClick: () => pickScope('material') }),
        paneFilterChip({ label: tr('lib.detail.project'), count: counts.project || 0, on: scope === 'project', dataset: { boardChatScope: 'project' }, onClick: () => pickScope('project') }),
      ]))
      const sort = boardChatSortNow()
      box.appendChild(paneFilterSec(tr('lib.material.sort'), [
        ['updated', tr('lib.library.recentlyUpdated')], ['title', tr('lib.zotero.changeTitle')], ['messages', tr('board.messages2')],
      ].map(([val, label]) => paneFilterChip({
        label, on: sort === val, dataset: { boardChatSort: val },
        onClick: () => { if (sort === val) return; S.ui.boardChatSort = val; boardPaintPool(); refresh() },
      }))))
      const activeN = boardChatFilterCount()
      paneFilterFoot(foot, {
        text: activeN ? tr('lib.material.selected', { n: activeN }) : tr('board.filterChatsScopeSort'),
        resetDisabled: !activeN, resetDataset: { boardChatFilterClear: '1' },
        resetTitle: tr('board.resetAllChatsDefaultSort'),
        onReset: () => { S.ui.boardChatScope = 'all'; S.ui.boardChatSort = 'updated'; boardPaintPool(); refresh() },
      })
    }
