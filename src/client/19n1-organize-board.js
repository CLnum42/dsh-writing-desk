function boardPoolCol() {
      if (S.ui.libDetail) {
        const d = S.ui.libDetail
        const backLabel = '材料'
        // 非对话详情：来源胶囊 / AI / ⋯ 直接挂进外层面板头同一行，卡片内不再重复一层头部
        const detailActs = d.kind === 'chat' ? null : libDetailHeadHost(d)
        const backToList = () => { void closeLibDetail() }
        // 栏头标题就是列表名（材料）：详情态下它本身就是返回列表的按钮，不再另设返回箭头
        return h('section', { class: 'wd-org-pool detail wd-pane-right', 'aria-label': '阅读 / 编辑', style: { width: paneWidthPx('right') + 'px', flexBasis: paneWidthPx('right') + 'px' } },
          renderPaneHeader({
            title: backLabel, titleTitle: '返回' + backLabel + '列表', onTitleClick: backToList,
            actions: detailActs
          }),
          renderLibDetail({ backLabel, headHost: detailActs, onBack: backToList }),
        )
      }
      const kind = boardPoolKindNow()
      const key = orgChapterId()
      const canDrop = !!key
      const packBtn = assistantPackButton(key)
      const notesTotal = writingNoteCandidates(authorNotes()).length
      const refsTotal = (S.data.refs || []).length
      const chatsTotal = boardChatUniverse().length
      const kindBtn = (k, label, n, title) => h('button', {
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
      }, h('span', null, label), h('span', { class: 'wd-seg-n' }, String(n)))
      // ② 右栏只有一个「材料」池，用类型切换在 我的笔记 / 文献批注 / 对话 之间切换（不再占顶层页签）
      const typeSeg = h('div', { class: 'wd-seg wd-board-typeseg', role: 'group', 'aria-label': tr('材料类型：我的笔记 / 文献批注 / 对话') },
        kindBtn('notes', '我的笔记', notesTotal, '我的笔记：搜索 / 筛选，拖到中栏规划稿的落点插入笔记链接'),
        kindBtn('annos', '文献批注', refsTotal, '文献批注：列出全部文献；拖动文献插入引用，点击文献看批注并拖动批注插入批注引用'),
        kindBtn('chats', '对话', chatsTotal, '对话：与助手的对话记录，拖到中栏规划稿的落点插入对话链接'),
      )
      // 新建 / 导入低频收进栏头 ⋯，但在我的笔记 / 文献批注 / 对话三种类型下都常驻，切到文献或对话也能随手新建笔记
      const moreBtn = h('button', {
        class: 'wd-iconbtn wd-pool-more-btn', type: 'button',
        title: '更多：新建笔记 / 导入笔记', 'aria-label': '更多：新建笔记 / 导入笔记',
        'aria-haspopup': 'menu',
        onClick: e => openMenu(e.currentTarget, [
          { label: '新建笔记', hint: '空白', icon: 'plus', onClick: () => { closeMenus(); openLibDetail('note', null, { template: 'blank' }) } },
          ...noteTemplateMenuItems().slice(1).map(it => ({ ...it, label: it.label, hint: `模板：${it.hint}` })),
          { divider: true },
          { label: '导入笔记…', icon: 'download', onClick: () => openImportPanel() },
        ], 'right'),
      }, ic('more', 14))
      const countEl = h('span', { class: 'wd-mat-count' })
      const litScrollKey = 'org-pool-lit' + (String(S.transient.matRefKey || '') ? '-anno' : '')
      const listEl = h('div', {
        class: kind === 'annos' ? 'wd-mat-body wd-scroll' : 'wd-org-list wd-scroll',
        'data-scroll-key': kind === 'annos' ? litScrollKey : 'org-pool-' + kind,
      })
      const head = (scopeTip, scopeLabel, extraActions) => renderPaneHeader({
        title: '材料', titleClass: 'wd-org-head-t', className: 'wd-org-head',
        scope: scopeLabel || '全部章节', scopeTitle: scopeTip,
        meta: countEl, actions: [packBtn, ...(extraActions || []), moreBtn],
      })

      if (kind === 'chats') {
        S.transient.boardPoolEls = { kind: 'chats', list: listEl, count: countEl, key, canDrop }
        { try { libChatsEnsureLoaded() } catch { /* ignore */ } }
        const search = h('input', { class: 'wd-input', placeholder: '筛选对话（标题 / 消息内容）…', value: S.ui.boardChatFilter || '', 'data-focus-key': 'filter-board-chats' })
        search.addEventListener('input', () => { S.ui.boardChatFilter = search.value; boardPaintPool() })
        const scopeSel = libSelect([['all', '全部对话'], ['starred', '已星标'], ['chapter', '章节'], ['full', '全稿'], ['material', '素材'], ['project', '项目']], S.ui.boardChatScope || 'all', '按对象筛选对话', v => { S.ui.boardChatScope = v; boardPaintPool() })
        const col = h('section', {
          class: 'wd-org-pool wd-board-side', 'aria-label': '材料 · 对话', dataset: { boardPoolKind: 'chats' },
          style: { width: paneWidthPx('right') + 'px', flexBasis: paneWidthPx('right') + 'px' },
        },
          head('范围：全项目有效对话（可拖进规划稿插入对话链接）', '全项目'),
          typeSeg,
          h('div', { class: 'wd-left-tools' }, search, scopeSel),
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
          class: 'wd-org-pool wd-board-side', 'aria-label': '材料 · 文献批注', dataset: { boardPoolKind: 'annos' },
          style: { width: paneWidthPx('right') + 'px', flexBasis: paneWidthPx('right') + 'px' },
        },
          head(drillRef ? `当前文献：${drillRef.title || drillRef.key}（点列表上方「全部文献」返回文献列表）` : '范围：项目文献池（整本书通用）', drillRef ? '文献批注' : '全部文献'),
          typeSeg,
          listEl,
        )
        boardPaintPool()
        return col
      }

      const search = h('input', { class: 'wd-input', placeholder: '筛选笔记（标题 / 内容 / 标签）…', value: S.ui.noteFilter, 'data-focus-key': 'filter-notes' })
      const kindVal = S.ui.noteKindFilter
      const kindSel = libSelect([['all', '全部类型'], ['zotero-note', 'Zotero 笔记'], ['file', '文件段落'], ['image', '图片笔记'], ['ai-chat', 'AI 对话'], ['local', '本地笔记']], kindVal, '按类型筛选（不含批注）', v => { S.ui.noteKindFilter = v; boardPaintPool() })
      const sortSel = libSelect([['updated', '最近更新'], ['title', '标题'], ['page', '页码']], S.ui.noteSort, '排序', v => { S.ui.noteSort = v; boardPaintPool() })
      const colorHost = h('div', { class: 'wd-colorbar-host' })
      S.transient.boardPoolEls = { kind: 'notes', list: listEl, count: countEl, colorHost, key, canDrop }
      search.addEventListener('input', () => { S.ui.noteFilter = search.value; scheduleNoteSearch(search.value); boardPaintPool() })
      const hideUsed = h('input', { type: 'checkbox', checked: S.ui.boardHideUsed, title: '隐藏已经挂到章节的笔记（只看未归类）' })
      hideUsed.addEventListener('change', () => {
        S.ui.boardHideUsed = hideUsed.checked
        if (S.transient.libListRefresh) S.transient.libListRefresh()
      })
      const col = h('section', {
        class: 'wd-org-pool wd-board-side', 'aria-label': '材料 · 我的笔记', dataset: { boardPoolKind: 'notes' },
        style: { width: paneWidthPx('right') + 'px', flexBasis: paneWidthPx('right') + 'px' },
      },
        head('范围：全部章节（所有章节可用的材料）', '全部章节'),
        typeSeg,
        h('div', { class: 'wd-left-tools' },
          search,
          kindSel,
          sortSel,
          h('label', { class: 'wd-picker-check wd-pool-hideused', title: '隐藏已经挂到本章的笔记（只看未归类）' }, hideUsed, '只看未归类'),
        ),
        colorHost,
        listEl,
      )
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
      const org = h('div', { class: 'wd-org' },
        showLeft ? [boardOutlineCol(), renderPaneSplitter('left')] : renderPaneEdge('left'),
        boardMiddleCol(),
        awDock ? [renderPaneSplitter('ai'), renderAssistantV2DockPane()] : (showRight ? [renderPaneSplitter('right'), h('div', { class: 'wd-board-pool-region', 'data-region': 'board-pool', style: { display: 'contents' } }, boardPoolCol())] : renderPaneEdge('right')),
      )
      // 右栏不做批量勾选：选中只来自中栏卡片，「全选当前」不出现
      S.transient.noteShownIds = []
      S.transient.libListRefresh = () => refreshRegion('lib')
      S.transient.libBarRefresh = boardPaintBar
      boardPaintBar()
      return org
    }
