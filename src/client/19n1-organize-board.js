function boardPoolCol() {
      if (S.ui.libDetail) {
        const d = S.ui.libDetail
        const backLabel = '素材'
        // 非对话详情：来源胶囊 / AI / ⋯ 直接挂进外层面板头同一行，卡片内不再重复一层头部
        const detailActs = d.kind === 'chat' ? null : libDetailHeadHost(d)
        const backToList = () => { void closeLibDetail() }
        // 栏头标题就是列表名（素材）：详情态下它本身就是返回列表的按钮，不再另设返回箭头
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
      // 与右栏列表同口径：含「已挂到大纲的收件箱笔记」，避免类型徽标比实际可列出的条目少
      const notesTotal = boardNoteCandidatePool().length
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
      const typeSeg = h('div', { class: 'wd-seg wd-board-typeseg', role: 'group', 'aria-label': tr('素材类型：我的笔记 / 文献批注 / AI 对话') },
        kindBtn('notes', '我的笔记', '笔记', notesTotal, '我的笔记：搜索 / 筛选，拖到中栏规划稿的落点插入笔记链接'),
        kindBtn('annos', '文献批注', '文献', refsTotal, '文献批注：列出全部文献；拖动文献插入引用，点击文献看批注并拖动批注插入批注引用'),
        kindBtn('chats', 'AI 对话', '对话', chatsTotal, 'AI 对话：与助手的对话记录，拖到中栏规划稿的落点插入对话链接'),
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
      const listEl = h('div', kind === 'annos'
        ? { class: 'wd-mat-body wd-lit-host' }
        : { class: 'wd-org-list wd-scroll', 'data-scroll-key': 'org-pool-' + kind })
      const head = (scopeTip, scopeLabel, extraActions) => renderPaneHeader({
        title: '素材', titleClass: 'wd-org-head-t', className: 'wd-org-head',
        scope: scopeLabel || '全部章节', scopeTitle: scopeTip,
        meta: countEl, actions: [...(extraActions || []), moreBtn],
      })

      if (kind === 'chats') {
        S.transient.boardPoolEls = { kind: 'chats', list: listEl, count: countEl, key, canDrop }
        { try { libChatsEnsureLoaded() } catch { /* ignore */ } }
        const bar = paneSearchBar({
          value: S.ui.boardChatFilter || '', focusKey: 'filter-board-chats',
          placeholder: '搜索对话标题 / 内容…', ariaLabel: '搜索对话',
          setValue: v => { S.ui.boardChatFilter = v }, onChange: () => boardPaintPool(),
        })
        const scopeSel = libSelect([['all', '全部对话'], ['starred', '已星标'], ['chapter', '章节'], ['full', '全稿'], ['material', '素材'], ['project', '项目']], S.ui.boardChatScope || 'all', '按对象筛选对话', v => { S.ui.boardChatScope = v; boardPaintPool() })
        const col = h('section', {
          class: 'wd-org-pool wd-board-side', 'aria-label': '素材 · 对话', dataset: { boardPoolKind: 'chats' },
          style: { width: paneWidthPx('right') + 'px', flexBasis: paneWidthPx('right') + 'px' },
        },
          head('范围：全项目有效对话（可拖进规划稿插入对话链接）', '全项目'),
          typeSeg,
          h('div', { class: 'wd-left-tools wd-pool-tools' },
            h('div', { class: 'wd-pool-filterrow' }, scopeSel),
            bar.root,
          ),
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
          class: 'wd-org-pool wd-board-side', 'aria-label': '素材 · 文献批注', dataset: { boardPoolKind: 'annos' },
          style: { width: paneWidthPx('right') + 'px', flexBasis: paneWidthPx('right') + 'px' },
        },
          head(drillRef ? `当前文献：${drillRef.title || drillRef.key}（点列表上方「全部文献」返回文献列表）` : '范围：项目文献池（整本书通用）', drillRef ? '文献批注' : '全部文献'),
          typeSeg,
          listEl,
        )
        boardPaintPool()
        return col
      }

      const searchBar = paneSearchBar({
        value: S.ui.noteFilter || '', focusKey: 'filter-notes',
        placeholder: '搜索笔记标题 / 正文 / 标签…', ariaLabel: '搜索我的笔记',
        setValue: v => { S.ui.noteFilter = v }, onChange: () => { scheduleNoteSearch(S.ui.noteFilter); boardPaintPool() },
      })
      const scopeBtn = h('button', {
        class: 'wd-btn wd-btn-sm wd-pool-scope-btn', type: 'button', dataset: { boardNoteScopeBtn: '1' },
        'aria-haspopup': 'menu', 'aria-expanded': 'false',
        onClick: () => openBoardNoteScopeMenu(scopeBtn, key),
      }, h('span', { class: 'wd-pool-scope-label' }), h('span', { class: 'wd-ref-filter-n wd-pool-scope-n' }), ic('down', 11))
      const filterBadge = h('span', { class: 'wd-ref-filter-n', style: { display: 'none' } }, '0')
      const filterBtn = h('button', {
        class: 'wd-btn wd-btn-sm wd-pool-filter-btn', type: 'button', dataset: { boardNoteFilterBtn: '1' },
        title: tr('按类型、颜色筛选我的笔记'), 'aria-haspopup': 'dialog', 'aria-expanded': 'false',
        onClick: () => openLibFilterPop(filterBtn, (box, refresh, foot) => renderBoardNoteFilterPop(box, refresh, foot), { title: tr('筛选我的笔记'), ariaLabel: tr('筛选我的笔记') }),
      }, ic('select', 13), tr('筛选'), filterBadge, ic('down', 11))
      const sortSel = libSelect([['updated', '最近更新'], ['title', '标题'], ['page', '页码']], S.ui.noteSort, '排序', v => { S.ui.noteSort = v; boardPaintPool() })
      S.transient.boardPoolEls = { kind: 'notes', list: listEl, count: countEl, key, canDrop, paintTools: () => paintBoardNoteTools(scopeBtn, filterBadge, key) }
      const col = h('section', {
        class: 'wd-org-pool wd-board-side', 'aria-label': '素材 · 我的笔记', dataset: { boardPoolKind: 'notes' },
        style: { width: paneWidthPx('right') + 'px', flexBasis: paneWidthPx('right') + 'px' },
      },
        head('范围：全部章节（所有章节可用的素材）', '全部章节'),
        typeSeg,
        h('div', { class: 'wd-left-tools wd-pool-tools' },
          h('div', { class: 'wd-pool-filterrow' }, scopeBtn, filterBtn, sortSel),
          searchBar.root,
        ),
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

    /* —— ② 大纲右栏「我的笔记」范围与筛选（搜索不动；范围：全部 / 未归类 / 本章；筛选浮层：类型 + 颜色） —— */

    function boardNoteScopeNow(key) {
      const k = S.ui.boardNoteScope
      if (k === 'unused') return 'unused'
      if (k === 'chapter' && key) return 'chapter'
      return 'all'
    }

    function boardNoteScopeOptions(key) {
      return key ? [['all', '全部'], ['unused', '未归类'], ['chapter', '本章']] : [['all', '全部'], ['unused', '未归类']]
    }

    /** 已挂接进大纲的笔记 id（各节点 noteIds）：即使还在收件箱、设置了「未整理不进正文候选」也保留。 */
    function boardNoteKeptIds() {
      const ids = new Set()
      const walk = nodes => {
        for (const n of Array.isArray(nodes) ? nodes : []) {
          if (!n || typeof n !== 'object') continue
          for (const id of n.noteIds || []) if (id) ids.add(String(id))
          if (Array.isArray(n.children) && n.children.length) walk(n.children)
        }
      }
      walk(S.data.outline || [])
      return ids
    }

    /** 写作侧笔记候选池：应用「未整理不进正文候选」时，保留所有已经挂到大纲里的笔记（与关联弹窗口径一致）。 */
    function boardNoteCandidatePool() {
      return writingNoteCandidates(authorNotes(), boardNoteKeptIds())
    }

    /** 只按搜索词过滤的候选池（给筛选浮层里的类型 / 颜色计数用，不受当前类型 / 颜色筛选影响）。 */
    function boardNoteSearchPool() {
      const q = String(S.ui.noteFilter || '').trim().toLowerCase()
      return boardNoteCandidatePool().filter(n => noteSearchPasses(n, q))
    }

    /** 搜索 + 类型 + 颜色筛选后的候选池（尚未套用「全部 / 未归类 / 本章」范围）。 */
    function boardNoteFacetPool() {
      const q = String(S.ui.noteFilter || '').trim().toLowerCase()
      return boardNoteCandidatePool().filter(n => notePassesBoardFilter(n, q))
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

    function boardNoteFacetCount() {
      return (S.ui.noteKindFilter && S.ui.noteKindFilter !== 'all' ? 1 : 0) + (S.ui.noteColorFilter ? 1 : 0)
    }

    /** 范围菜单：把「全部 / 未归类 / 本章」收进一个与「筛选」「排序」同排的下拉按钮，不再和顶部素材类型分段抢层级。 */
    function openBoardNoteScopeMenu(anchor, key) {
      const cur = boardNoteScopeNow(key)
      const counts = boardNoteScopeCounts(key)
      const tips = { all: tr('全部写作候选笔记'), unused: tr('还没挂到任何章节的笔记'), chapter: tr('已挂到当前章节或其小节的笔记') }
      const items = boardNoteScopeOptions(key).map(([val, label]) => ({
        label, hint: String(counts[val] || 0), checked: cur === val,
        onClick: () => {
          if (S.ui.boardNoteScope === val) return
          S.ui.boardNoteScope = val
          boardPaintPool()
        },
      }))
      // openMenu 只认 label/hint，不把每项 title 透出；这里把范围说明挂到菜单项上，悬停可读
      openMenu(anchor, items, 'right')
      const menu = document.body.querySelector('.wd-menu')
      if (menu) {
        const rows = [...menu.querySelectorAll('.wd-menu-item')]
        boardNoteScopeOptions(key).forEach(([val], i) => { if (rows[i]) rows[i].title = tips[val] })
      }
    }

    /** 刷新范围下拉（当前范围 + 计数，随搜索 / 筛选联动）与「筛选」按钮上的生效筛选项数；不重建搜索框，输入焦点不丢。 */
    function paintBoardNoteTools(scopeBtn, filterBadge, key) {
      const cur = boardNoteScopeNow(key)
      const counts = boardNoteScopeCounts(key)
      const tips = { all: tr('全部写作候选笔记'), unused: tr('还没挂到任何章节的笔记'), chapter: tr('已挂到当前章节或其小节的笔记') }
      const label = (boardNoteScopeOptions(key).find(([v]) => v === cur) || ['all', '全部'])[1]
      if (scopeBtn) {
        const lab = scopeBtn.querySelector('.wd-pool-scope-label')
        const num = scopeBtn.querySelector('.wd-pool-scope-n')
        if (lab) lab.textContent = label
        if (num) {
          num.textContent = String(counts[cur] || 0)
          num.style.display = counts[cur] ? '' : 'none'
        }
        scopeBtn.title = tr('当前范围：{label}（{n} 条）。{tip}', { label, n: counts[cur] || 0, tip: tips[cur] })
        scopeBtn.setAttribute('aria-label', tr('笔记范围：{label}', { label }))
      }
      if (filterBadge) {
        const n = boardNoteFacetCount()
        filterBadge.textContent = String(n)
        filterBadge.style.display = n ? '' : 'none'
      }
    }

    /** 我的笔记筛选浮层（复用 `.wd-filter-pop`）：类型单选 + 颜色单选，选完只重绘本栏与浮层。 */
    function renderBoardNoteFilterPop(box, refresh, foot) {
      const base = boardNoteSearchPool()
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
      box.appendChild(h('div', { class: 'wd-filter-pop-sec' },
        h('div', { class: 'wd-filter-pop-label' }, tr('类型')),
        h('div', { class: 'wd-filter-pop-chips' },
          h('button', {
            class: 'wd-filter-chip' + (S.ui.noteKindFilter === 'all' ? ' on' : ''), type: 'button',
            dataset: { boardNoteKind: 'all' }, 'aria-pressed': String(S.ui.noteKindFilter === 'all'),
            onClick: () => pickKind('all'),
          }, tr('全部'), h('span', { class: 'wd-filter-chip-n' }, String(base.length))),
          ...kindDefs.map(([key, label]) => {
            const n = base.filter(x => noteTypeKeyOf(x) === key).length
            return h('button', {
              class: 'wd-filter-chip' + (S.ui.noteKindFilter === key ? ' on' : ''), type: 'button',
              dataset: { boardNoteKind: key }, 'aria-pressed': String(S.ui.noteKindFilter === key),
              onClick: () => pickKind(key),
            }, label, h('span', { class: 'wd-filter-chip-n' }, String(n)))
          }),
        ),
      ))
      const colorCounts = new Map()
      for (const n of base) {
        const k = noteColorKeyOf(n)
        colorCounts.set(k, (colorCounts.get(k) || 0) + 1)
      }
      if (colorCounts.size >= 2 || S.ui.noteColorFilter) {
        const curColor = S.ui.noteColorFilter || ''
        box.appendChild(h('div', { class: 'wd-filter-pop-sec' },
          h('div', { class: 'wd-filter-pop-label' }, tr('颜色')),
          h('div', { class: 'wd-filter-pop-chips' },
            h('button', {
              class: 'wd-filter-chip' + (!curColor ? ' on' : ''), type: 'button',
              dataset: { boardNoteColor: 'all' }, 'aria-pressed': String(!curColor),
              onClick: () => pickColor(''),
            }, tr('全部颜色')),
            ...[...colorCounts].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]))).map(([key, n]) => h('button', {
              class: 'wd-filter-chip' + (curColor === key ? ' on' : ''), type: 'button',
              dataset: { boardNoteColor: key }, 'aria-pressed': String(curColor === key),
              onClick: () => pickColor(key),
            }, colorSwatch(key === 'none' ? '' : key, 10), colorLabel(key === 'none' ? '' : key), h('span', { class: 'wd-filter-chip-n' }, String(n)))),
          ),
        ))
      }
      const activeN = boardNoteFacetCount()
      foot.appendChild(h('div', { class: 'wd-filter-pop-foot-inner' },
        h('span', { class: 'wd-faint' }, activeN ? tr('已选 {n} 项', { n: activeN }) : tr('可按类型、颜色叠加筛选')),
        h('span', { class: 'grow' }),
        h('button', {
          class: 'wd-btn wd-btn-sm', type: 'button', disabled: !activeN, dataset: { boardNoteFilterClear: '1' },
          title: tr('只清除类型与颜色筛选（保留范围与搜索）'),
          onClick: () => { S.ui.noteKindFilter = 'all'; S.ui.noteColorFilter = ''; boardPaintPool(); refresh() },
        }, tr('清除筛选')),
      ))
    }
