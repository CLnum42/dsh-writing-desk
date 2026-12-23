function boardPoolCol() {
      if (S.ui.libDetail) {
        const d = S.ui.libDetail
        let detailTitle = '笔记详情'
        let backLabel = '笔记'
        if (d.kind === 'chat') { detailTitle = '对话详情'; backLabel = '对话' }
        else if (d.kind === 'ref') { detailTitle = '文献详情'; backLabel = '文献' }
        else if (d.kind === 'note') {
          const cur = (S.data.notes || []).find(x => x && x.id === d.id)
          if (cur && isAnnotationNote(cur)) { detailTitle = '批注详情'; backLabel = '批注' }
        }
        const chatBack = d.kind === 'chat' ? h('button', {
          class: 'wd-iconbtn wd-lib-detail-back', type: 'button', title: '返回对话', 'aria-label': '返回对话',
          onClick: () => { closeLibDetail() },
        }, ic('left', 14)) : null
        // 非对话详情：返回 / 来源胶囊 / AI / ⋯ 直接挂进外层面板头同一行，卡片内不再重复一层头部
        const detailActs = d.kind === 'chat' ? chatBack : libDetailHeadHost(d)
        return h('section', { class: 'wd-org-pool detail wd-pane-right', 'aria-label': '阅读 / 编辑', style: { width: paneWidthPx('right') + 'px', flexBasis: paneWidthPx('right') + 'px' } },
          renderPaneHeader({ title: detailTitle, actions: detailActs, onClose: () => togglePane('right'), closeTitle: '收起右栏面板', side: 'right', closeKey: 'board-pool' }),
          renderLibDetail({ backLabel, headHost: d.kind === 'chat' ? null : detailActs }),
        )
      }
      const tab = boardRightTabKey()
      const key = orgChapterId()
      const canDrop = !!key
      const tabBtn = (k, label, n, title) => h('button', {
        class: 'wd-mat-tab' + (tab === k ? ' on' : ''), type: 'button', role: 'tab', 'aria-selected': String(tab === k),
        title,
        onClick: () => {
          if (tab === k) return
          if (S.ui.libDetail) flushLibDetailNote()
          S.ui.libDetail = null
          S.ui.boardRightTab = k
          saveUiPrefs()
          render()
        },
      }, h('span', null, label), n != null ? h('span', { class: 'wd-mat-tab-n' }, String(n)) : null)
      const notesCount = authorNotes().length
      const annosCount = annotationNotes().length
      const wsNow = libChatsWorkspace()
      const chatsCount = wsNow && Array.isArray(wsNow.sessions) ? wsNow.sessions.length : null
      const tabs = h('div', { class: 'wd-mat-tabs wd-board-tabs', role: 'tablist', 'aria-label': '大纲右栏：笔记 / 批注 / 对话' },
        tabBtn('notes', '笔记', notesCount, '笔记：搜索 / 筛选，拖到中栏规划稿的落点插入笔记链接'),
        tabBtn('annos', '批注', annosCount, '批注：Zotero 阅读摘录 + 文献引用信息，拖到中栏规划稿的落点插入带出处的批注引用链接'),
        tabBtn('chats', '对话', chatsCount, '对话：与助手的对话记录，拖到中栏规划稿的落点插入对话链接'),
      )
      const countEl = h('span', { class: 'wd-mat-count' })
      const listEl = h('div', { class: 'wd-org-list wd-scroll', 'data-scroll-key': 'org-pool' })

      if (tab === 'annos') {
        S.transient.boardPoolEls = { tab: 'annos', list: listEl, count: countEl, key, canDrop }
        const search = h('input', { class: 'wd-input', placeholder: '筛选批注（摘录 / 文献 / 标签）…', value: S.ui.boardAnnoFilter || '', 'data-focus-key': 'filter-board-annos' })
        search.addEventListener('input', () => { S.ui.boardAnnoFilter = search.value; boardPaintPool() })
        const annos = annotationNotes()
        const works = new Map()
        for (const n of annos) {
          const k = annoSourceKeyOf(n)
          if (!works.has(k)) works.set(k, { label: annoWorkLabel(n), n: 0 })
          works.get(k).n++
        }
        if (S.ui.boardAnnoSource && !works.has(S.ui.boardAnnoSource)) S.ui.boardAnnoSource = ''
        const srcOpts = [['', '全部文献'], ...Array.from(works.entries())
          .sort((a, b) => b[1].n - a[1].n || String(a[1].label).localeCompare(String(b[1].label), 'zh'))
          .map(([k, w]) => [k, `${w.label}（${w.n}）`])]
        const srcSel = libSelect(srcOpts, S.ui.boardAnnoSource || '', '按文献筛选批注', v => { S.ui.boardAnnoSource = v; boardPaintPool() })
        const colors = new Map()
        for (const n of annos) {
          const k = annoColorKeyOf(n)
          colors.set(k, (colors.get(k) || 0) + 1)
        }
        if (S.ui.boardAnnoColor && !colors.has(S.ui.boardAnnoColor)) S.ui.boardAnnoColor = ''
        const colorOpts = [['', '全部颜色'], ...Array.from(colors.entries())
          .sort((a, b) => b[1] - a[1])
          .map(([k, c]) => [k, `${k === 'none' ? '无颜色' : colorLabel(k)}（${c}）`])]
        const colorSel = libSelect(colorOpts, S.ui.boardAnnoColor || '', '按颜色筛选批注', v => { S.ui.boardAnnoColor = v; boardPaintPool() })
        const col = h('section', {
          class: 'wd-org-pool wd-board-side', 'aria-label': '批注', dataset: { boardPoolTab: 'annos' },
          style: { width: paneWidthPx('right') + 'px', flexBasis: paneWidthPx('right') + 'px' },
        },
          renderPaneHeader({
            title: '批注', titleClass: 'wd-org-head-t', className: 'wd-org-head',
            scope: '摘录 + 引用', scopeTitle: '范围：全部 Zotero 批注（拖进大纲时自动生成文献引用）',
            meta: countEl,
            onClose: () => togglePane('right'), closeTitle: '收起右栏面板', side: 'right', closeKey: 'board-pool',
          }),
          tabs,
          h('div', { class: 'wd-left-tools' }, search, srcSel, colorSel),
          listEl,
        )
        boardPaintPool()
        return col
      }

      if (tab === 'chats') {
        S.transient.boardPoolEls = { tab: 'chats', list: listEl, count: countEl, key, canDrop }
        { try { libChatsEnsureLoaded() } catch { /* ignore */ } }
        const search = h('input', { class: 'wd-input', placeholder: '筛选对话（标题 / 消息内容）…', value: S.ui.boardChatFilter || '', 'data-focus-key': 'filter-board-chats' })
        search.addEventListener('input', () => { S.ui.boardChatFilter = search.value; boardPaintPool() })
        const scopeSel = libSelect([['all', '全部对话'], ['starred', '已星标'], ['chapter', '章节'], ['full', '全稿'], ['material', '素材'], ['project', '项目']], S.ui.boardChatScope || 'all', '按对象筛选对话', v => { S.ui.boardChatScope = v; boardPaintPool() })
        const col = h('section', {
          class: 'wd-org-pool wd-board-side', 'aria-label': '对话', dataset: { boardPoolTab: 'chats' },
          style: { width: paneWidthPx('right') + 'px', flexBasis: paneWidthPx('right') + 'px' },
        },
          renderPaneHeader({
            title: '对话', titleClass: 'wd-org-head-t', className: 'wd-org-head',
            scope: '助手工作区', scopeTitle: '范围：项目的助手对话记录（可拖进大纲）',
            meta: countEl,
            onClose: () => togglePane('right'), closeTitle: '收起右栏面板', side: 'right', closeKey: 'board-pool',
          }),
          tabs,
          h('div', { class: 'wd-left-tools' }, search, scopeSel),
          listEl,
        )
        boardPaintPool()
        return col
      }

      const search = h('input', { class: 'wd-input', placeholder: '筛选笔记（标题 / 内容 / 标签）…', value: S.ui.noteFilter, 'data-focus-key': 'filter-notes' })
      const kindVal = S.ui.noteKindFilter === 'zotero-annotation' ? 'all' : S.ui.noteKindFilter
      const kindSel = libSelect([['all', '全部类型'], ['zotero-note', 'Zotero 笔记'], ['file', '文件段落'], ['image', '图片笔记'], ['ai-chat', 'AI 对话'], ['local', '本地笔记']], kindVal, '按类型筛选（不含批注）', v => { S.ui.noteKindFilter = v; boardPaintPool() })
      const sortSel = libSelect([['updated', '最近更新'], ['title', '标题'], ['page', '页码']], S.ui.noteSort, '排序', v => { S.ui.noteSort = v; boardPaintPool() })
      const colorHost = h('div', { class: 'wd-colorbar-host' })
      S.transient.boardPoolEls = { tab: 'notes', list: listEl, count: countEl, colorHost, key, canDrop }
      search.addEventListener('input', () => { S.ui.noteFilter = search.value; scheduleNoteSearch(search.value); boardPaintPool() })
      const hideUsed = h('input', { type: 'checkbox', checked: S.ui.boardHideUsed, title: '隐藏已经挂到章节的笔记（只看未归类）' })
      hideUsed.addEventListener('change', () => {
        S.ui.boardHideUsed = hideUsed.checked
        saveUiPrefs()
        if (S.transient.libListRefresh) S.transient.libListRefresh()
      })
      // 新建 / 导入低频（② 的主任务是「把已有素材拖进规划稿」），收进栏头 ⋯；工具区只留筛选与排序
      const moreBtn = h('button', {
        class: 'wd-iconbtn', type: 'button',
        title: '更多：新建笔记 / 导入笔记', 'aria-label': '更多：新建笔记 / 导入笔记',
        'aria-haspopup': 'menu',
        onClick: e => openMenu(e.currentTarget, [
          { label: '新建笔记', hint: '空白', icon: 'plus', onClick: () => { closeMenus(); openLibDetail('note', null, { template: 'blank' }) } },
          ...noteTemplateMenuItems().slice(1).map(it => ({ ...it, label: it.label, hint: `模板：${it.hint}` })),
          { divider: true },
          { label: '导入笔记…', icon: 'download', onClick: () => openImportPanel() },
        ], 'right'),
      }, ic('more', 14))
      const col = h('section', {
        class: 'wd-org-pool wd-board-side', 'aria-label': '笔记', dataset: { boardPoolTab: 'notes' },
        style: { width: paneWidthPx('right') + 'px', flexBasis: paneWidthPx('right') + 'px' },
      },
        renderPaneHeader({
          title: '笔记', titleClass: 'wd-org-head-t', className: 'wd-org-head',
          scope: '全部章节', scopeTitle: '范围：全部章节（所有章节可用的笔记）',
          meta: countEl,
          actions: [h('label', { class: 'wd-picker-check' }, hideUsed, '只看未归类'), moreBtn],
          onClose: () => togglePane('right'), closeTitle: '收起右栏面板', side: 'right', closeKey: 'board-pool',
        }),
        tabs,
        h('div', { class: 'wd-left-tools' },
          search,
          kindSel,
          sortSel,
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
      // 左栏与 ③ / ④ 同一套大纲：可以收起（收起后留一条竖轨），专注模式下同样收起
      const showLeft = S.ui.leftOpen && !S.ui.focusMode
      const showRight = S.ui.rightOpen && !S.ui.focusMode
      const awDock = assistantV2DockedRail()
      const org = h('div', { class: 'wd-org' },
        showLeft ? [boardOutlineCol(), renderPaneSplitter('left')] : renderRail('left', '大纲'),
        boardMiddleCol(),
        awDock ? [renderPaneSplitter('ai'), renderAssistantV2DockPane()] : (showRight ? [renderPaneSplitter('right'), boardPoolCol()] : renderRail('right', '笔记')),
      )
      // 右栏不做批量勾选：选中只来自中栏卡片，「全选当前」不出现
      S.transient.noteShownIds = []
      S.transient.libListRefresh = () => refreshRegion('lib')
      S.transient.libBarRefresh = boardPaintBar
      boardPaintBar()
      return org
    }
