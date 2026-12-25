    function buildAnnoNav(onPick) {
      const annos = annotationNotes()
      const navBtn = (opts) => h('button', {
        class: 'wd-note-nav-item' + (opts.on ? ' active' : ''),
        type: 'button',
        title: opts.title || opts.label,
        style: opts.style || null,
        onClick: opts.onClick,
        'aria-pressed': String(!!opts.on),
      },
        opts.swatch || null,
        h('span', { class: 'wd-note-nav-label' }, opts.label),
        opts.n === null || opts.n === undefined ? null : h('span', { class: 'wd-note-nav-n' }, String(opts.n)),
      )
      const sec = (title, children) => h('section', { class: 'wd-note-nav-sec' },
        h('div', { class: 'wd-note-nav-title' }, title),
        children,
      )
      // 左栏骨架（栏头 / 四类导航 / 底部导入）由 setLibNavContent 统一装配，这里只返回当前类别的筛选区
      const out = []
      out.push(sec('范围', [
        navBtn({ label: '全部批注', n: annos.length, on: !S.ui.annoSourceFilter && !S.ui.annoColorFilter, title: '全部批注（Zotero 阅读痕迹，不含已提炼的笔记）', onClick: () => onPick('all') }),
      ]))
      // 按文献：每篇文献下有多少条批注
      const works = new Map()
      for (const n of annos) {
        const key = annoSourceKeyOf(n)
        if (!works.has(key)) works.set(key, { label: annoWorkLabel(n), n: 0 })
        works.get(key).n++
      }
      if (works.size) {
        const entries = [...works].sort((a, b) => b[1].n - a[1].n || String(a[1].label).localeCompare(String(b[1].label), 'zh'))
        out.push(sec('按文献', entries.map(([key, w]) => navBtn({
          label: w.label,
          n: w.n,
          on: S.ui.annoSourceFilter === key,
          title: `${w.label}：${w.n} 条批注（可与颜色叠加）`,
          onClick: () => onPick('source', key),
        }))))
      }
      // 颜色筛选移到清单栏头下一排色点（.wd-colorbar，见 renderAnnotationsTab），左栏保留「按文献」与多类型时的「按类型」
      // 按类型：目前多为高亮；下划线 / 文本等多类型出现时自动显示，点选按类型筛选
      const types = new Map()
      for (const n of annos) {
        const t = annoTypeOf(n)
        types.set(t, (types.get(t) || 0) + 1)
      }
      if (types.size >= 2) {
        out.push(sec('按类型', [...types].sort((a, b) => b[1] - a[1]).map(([type, c]) => navBtn({
          label: annoTypeLabelOf(type),
          n: c,
          on: S.ui.annoTypeFilter === type,
          title: `${annoTypeLabelOf(type)}：${c} 条（点击只看这个类型，可与文献 / 颜色叠加）`,
          onClick: () => onPick('type', type),
        }))))
      }
      return out
    }

    function annoAutoGroupMode() {
      if (annoHasFilter()) return 'none'
      return 'source'
    }

    /**
     * ① 批注清单行（P5 引文式）：左侧色条 = 批注颜色兼「引文」标记；正文用较轻的引文色。
     * 组内条目不重复文献名（组头已写明），页码只出现一次；「高亮」不标（颜色已表达），仅非高亮类型以细字标出；
     * 标签最多留一个；「已提炼」以 ok 色链环标出；具体时刻交给右栏。
     */
    function annoSelSet() {
      if (!S.transient.annoSel || !S.transient.annoSel.add) S.transient.annoSel = new Set()
      return S.transient.annoSel
    }

    function toggleAnnoSelected(id, on) {
      const sel = annoSelSet()
      if (on) sel.add(id)
      else sel.delete(id)
      if (S.transient.libListRefresh) { try { S.transient.libListRefresh() } catch { /* ignore */ } }
      if (S.transient.libBarRefresh) { try { S.transient.libBarRefresh() } catch { /* ignore */ } }
    }

    function annoGroupRow(n, inGroup) {
      const active = isActiveLibDetail('note', n.id)
      const selecting = !!S.transient.annoSelectMode
      const selected = selecting && annoSelSet().has(n.id)
      const prom = promotedNoteOfAnnotation(n.id)
      const color = noteColorOf(n)
      const page = annoPageOf(n)
      const type = annoTypeOf(n)
      const plain = annoPlainText(n)
      const lead = clipNoteText(plain, 96) || '（空批注）'
      const srcLabel = inGroup ? (page ? `p.${page}` : '') : annoSourceHeading(n)
      const tags = n.tags || []
      const metaKids = []
      if (srcLabel) metaKids.push(h('span', { class: 'wd-anno-src', title: annoSourceHeading(n) }, srcLabel))
      if (type !== 'highlight') metaKids.push(h('span', { class: 'wd-anno-type' }, annoTypeLabelOf(type)))
      if (tags.length) metaKids.push(h('span', { class: 'wd-anno-tag', title: tags.map(t => '#' + t).join(' ') }, '#' + tags[0]))
      if (prom) metaKids.push(h('span', { class: 'wd-anno-promoted', title: `已提炼为笔记：${prom.title || '未命名笔记'}` }, ic('link', 11), '已提炼'))
      const rowCb = selecting ? h('input', {
        class: 'wd-anno-cb', type: 'checkbox', checked: selected,
        'aria-label': `选择批注：${lead}`, title: '选择这条批注',
        onClick: e => { if (e && e.stopPropagation) e.stopPropagation() },
        onChange: e => toggleAnnoSelected(n.id, !!(e.target && e.target.checked)),
      }) : null
      const row = h('div', {
        class: 'wd-listitem wd-anno-row' + (active ? ' active' : '') + (selecting ? ' is-selecting' : '') + (selected ? ' selected' : ''),
        dataset: { noteId: n.id, annoId: n.id, annoSource: annoSourceKeyOf(n) },
        onClick: () => { if (selecting) toggleAnnoSelected(n.id, !selected); else openLibDetail('note', n.id) },
      },
        rowCb,
        h('div', { class: 'wd-li-main', style: color ? { borderLeftColor: color } : null },
          h('div', { class: 't wd-anno-quote-t' }, lead),
          metaKids.length ? h('div', { class: 's wd-anno-rowmeta' }, ...metaKids) : null,
        ),
        // P8：悬停 / 聚焦时行尾出现统一的 Zotero 跳转小钮（书 + ↗），不进右栏也能直接跳回 Zotero 原文批注
        !selecting ? h('button', {
          type: 'button', class: 'wd-iconbtn wd-anno-excerpt-btn',
          title: '插入为摘录（连同引用与页码进入当前章节正文；⌘Z 可撤销）',
          'aria-label': '插入为摘录',
          dataset: { annoInsertExcerpt: '1' },
          onClick: e => { if (e && e.stopPropagation) e.stopPropagation(); insertAnnotationExcerpt(n.id, { goToChapter: true }) },
        }, ic('insert', 13)) : null,
        zoteroOpenIconBtn({ kind: 'note', id: n.id, title: '在 Zotero 中打开这条批注（跳到原文所在位置）', className: 'wd-anno-zopen' }),
      )
      return row
    }

    function buildAnnoItems(list, activeFilter) {
      if (!list.length) {
        if (activeFilter) return emptyState({ icon: 'search', title: '当前筛选下没有批注', hint: '点左栏「全部批注」或「清除筛选」查看全部。' })
        return emptyState({
          icon: 'comment', title: '还没有批注', hint: '去笔记清单点「导入」，从 Zotero 挑选批注与笔记。',
          action: h('button', { class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', 'aria-haspopup': 'dialog', dataset: { annoImportEmpty: '1' }, onClick: () => openImportCenter('zotero') }, ic('download', 13), '从 Zotero 导入…'),
        })
      }
      const mode = annoAutoGroupMode()
      if (mode === 'none') return h('div', null, list.map(n => annoGroupRow(n, false)))
      const groups = new Map()
      for (const n of list) {
        const g = annoSourceKeyOf(n)
        if (!groups.has(g)) groups.set(g, { label: annoWorkLabel(n), items: [] })
        groups.get(g).items.push(n)
      }
      const entries = [...groups].sort((a, b) => b[1].items.length - a[1].items.length || String(a[1].label).localeCompare(String(b[1].label), 'zh'))
      return h('div', null, entries.map(([key, g]) => {
        const collapsed = !!S.ui.annoCollapsed[key]
        const toggle = () => { S.ui.annoCollapsed[key] = !collapsed; if (S.transient.libListRefresh) S.transient.libListRefresh() }
        const gItemKey = (g.items.find(x => x.source && x.source.itemKey) || {}).source
        return h('div', { class: 'wd-lib-group wd-anno-group' },
          h('div', { class: 'wd-lib-grouphead' },
            h('button', { class: 'wd-node-caret', title: collapsed ? '展开' : '折叠', 'aria-label': collapsed ? '展开文献批注' : '折叠文献批注', onClick: toggle }, ic(collapsed ? 'right' : 'down', 12)),
            h('span', { class: 'wd-lib-grouptitle', title: g.label, onClick: toggle }, g.label),
            h('span', { class: 'wd-mat-count' }, String(g.items.length)),
            gItemKey ? zoteroOpenIconBtn({ kind: 'ref', id: gItemKey.itemKey, title: '在 Zotero 中打开这篇文献：' + g.label, className: 'wd-group-zopen' }) : null,
          ),
          collapsed ? null : h('div', null, g.items.map(n => annoGroupRow(n, true))),
        )
      }))
    }

    function renderAnnotationsTab() {
      S.ui.annoNavOpen = S.ui.leftOpen !== false
      boardResetHosts()
      const pid = S.data.project && S.data.project.id
      if (S.ui.annoPid !== pid) {
        S.ui.annoPid = pid; S.ui.annoSourceFilter = ''; S.ui.annoColorFilter = ''; S.ui.annoTypeFilter = ''; S.ui.annoCollapsed = {}
        S.transient.annoSelectMode = false
        annoSelSet().clear()
      }
      // 清理已不存在的批注；非选择模式下不保留已选集合
      {
        const validIds = new Set(annotationNotes().map(n => n.id))
        for (const id of [...annoSelSet()]) if (!validIds.has(id)) annoSelSet().delete(id)
        if (!S.transient.annoSelectMode) annoSelSet().clear()
      }
      const navEl = h('aside', { class: 'wd-note-nav wd-anno-nav wd-scroll', 'aria-label': '批注分类' })
      const search = h('input', { class: 'wd-input', placeholder: '筛选批注（原文 / 文献 / 标签）…', style: { flex: 1, minWidth: '100px' }, value: S.ui.noteFilter, 'data-focus-key': 'filter-annos', type: 'search' })
      const sortSel = libSelect([['updated', '最近更新'], ['page', '页码'], ['title', '文献标题']], S.ui.noteSort, '排序', v => { S.ui.noteSort = v; renderList() })
      const chipsHost = h('div', { class: 'wd-note-chips' })
      const colorHost = h('div', { class: 'wd-colorbar-host wd-anno-colorbar-host' })
      const barHost = h('div', { class: 'wd-batch-host wd-anno-batch-host' })
      const annoSelectBtn = h('button', {
        class: 'wd-btn wd-btn-sm wd-anno-select-btn', type: 'button',
        dataset: { annoSelectBtn: '1' },
        title: S.transient.annoSelectMode ? '退出批注选择模式（并清空已选）' : '选择：显示复选框，多选批注后可合并为阅读小结',
        'aria-label': '选择批注', 'aria-pressed': String(!!S.transient.annoSelectMode),
        onClick: () => {
          const on = !S.transient.annoSelectMode
          S.transient.annoSelectMode = on
          if (!on) annoSelSet().clear()
          renderList()
        },
      }, ic('select', 13), '选择')
      // 颜色筛选：清单栏头下一排色点（● 黄 87 · ● 蓝 41 …），点选筛选、再点取消；色点行本身表达选中态
      const paintColors = () => {
        colorHost.innerHTML = ''
        const annos = annotationNotes()
        const counts = new Map()
        for (const n of annos) { const k = annoColorKeyOf(n); counts.set(k, (counts.get(k) || 0) + 1) }
        if (!counts.size) { colorHost.style.display = 'none'; return }
        colorHost.style.display = ''
        colorHost.appendChild(h('div', { class: 'wd-colorbar', role: 'group', 'aria-label': '按颜色筛选批注' },
          h('button', {
            class: 'wd-colorpick' + (S.ui.annoColorFilter ? '' : ' on'), type: 'button', dataset: { annoColor: 'all' },
            title: '看全部颜色的批注', 'aria-pressed': String(!S.ui.annoColorFilter),
            onClick: () => { if (S.ui.annoColorFilter) { S.ui.annoColorFilter = ''; paintNav(); renderList() } },
          }, '全部'),
          [...counts].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]))).map(([key, n]) => h('button', {
            class: 'wd-colorpick' + (S.ui.annoColorFilter === key ? ' on' : ''), type: 'button', dataset: { annoColor: key },
            title: `${colorLabel(key === 'none' ? '' : key)}：${n} 条批注（点击只看这个颜色，再点取消）`,
            'aria-pressed': String(S.ui.annoColorFilter === key),
            onClick: () => { S.ui.annoColorFilter = S.ui.annoColorFilter === key ? '' : key; paintNav(); renderList() },
          }, colorSwatch(key === 'none' ? '' : key, 11), h('span', { class: 'wd-colorpick-n' }, String(n)))),
        ))
      }
      // 批注类别没有「新建」：导入入口在笔记清单栏头（导入中心的 Zotero 区），栏头右端只保留列表模式动作「选择」
      const annoActions = h('div', { class: 'wd-note-actions' }, annoSelectBtn)
      const listEl = h('div', { class: 'wd-left-list wd-scroll', 'data-scroll-key': 'list-annos' })
      const scopeTitle = h('span', { class: 'wd-note-scope-title' })
      const scopeCount = h('span', { class: 'wd-note-scope-count' })
      const clearBtn = h('button', { class: 'wd-linkbtn', title: '回到全部批注并清除所有筛选', onClick: () => { resetAnnoFilters(); paintNav(); renderList(); closeNoteNavDrawer() } }, '清除筛选')
      const shown = () => sortedNotes(annotationNotes().filter(n => annoPassesFilter(n, S.ui.noteFilter.trim().toLowerCase())))
      const paintChips = () => {
        chipsHost.innerHTML = ''
        if (S.ui.annoSourceFilter) {
          const sample = annotationNotes().find(n => annoSourceKeyOf(n) === S.ui.annoSourceFilter)
          chipsHost.appendChild(h('button', {
            class: 'wd-chip wd-note-chip', type: 'button', title: '文献筛选 · 点击移除',
            onClick: () => { S.ui.annoSourceFilter = ''; paintNav(); renderList(); closeNoteNavDrawer() },
          }, '文献：' + (sample ? annoWorkLabel(sample) : '所选文献'), h('span', { class: 'wd-note-chip-x', 'aria-hidden': 'true' }, ' ×')))
        }
        if (S.ui.annoTypeFilter) {
          chipsHost.appendChild(h('button', {
            class: 'wd-chip wd-note-chip', type: 'button', title: '类型筛选 · 点击移除',
            onClick: () => { S.ui.annoTypeFilter = ''; paintNav(); renderList(); closeNoteNavDrawer() },
          }, '类型：' + annoTypeLabelOf(S.ui.annoTypeFilter), h('span', { class: 'wd-note-chip-x', 'aria-hidden': 'true' }, ' ×')))
        }
      }
      const renderList = () => {
        const top = listEl.scrollTop
        listEl.innerHTML = ''
        S.transient.noteRowEls = new Map()
        S.transient.noteGroupEls = new Map()
        const visible = shown()
        S.transient.noteShownIds = []
        appendChildren(listEl, [buildAnnoItems(visible, annoHasFilter())])
        listEl.scrollTop = top
        const srcKey = S.ui.annoSourceFilter
        const sample = srcKey ? annotationNotes().find(n => annoSourceKeyOf(n) === srcKey) : null
        scopeTitle.textContent = sample ? annoWorkLabel(sample) : (S.ui.annoColorFilter ? '颜色 · ' + colorLabel(S.ui.annoColorFilter === 'none' ? '' : S.ui.annoColorFilter) : (S.ui.annoTypeFilter ? '类型 · ' + annoTypeLabelOf(S.ui.annoTypeFilter) : '全部批注'))
        scopeCount.textContent = annoHasFilter() ? `共 ${visible.length} 条` : ''
        clearBtn.style.display = annoHasFilter() ? 'inline-flex' : 'none'
        paintColors()
        paintChips()
        const col = listEl.closest ? listEl.closest('.wd-anno-list-col') : null
        if (col) {
          col.classList.toggle('is-selecting', !!S.transient.annoSelectMode)
          const sb = col.querySelector('.wd-anno-select-btn')
          if (sb) {
            sb.setAttribute('aria-pressed', String(!!S.transient.annoSelectMode))
            sb.title = S.transient.annoSelectMode ? '退出批注选择模式（并清空已选）' : '选择：显示复选框，多选批注后可合并为阅读小结'
          }
        }
        if (S.transient.libBarRefresh) S.transient.libBarRefresh()
      }
      const updateBar = () => {
        barHost.innerHTML = ''
        if (!S.transient.annoSelectMode) return
        const visibleIds = shown().map(n => n.id)
        const sel = annoSelSet()
        const selectedCount = sel.size
        const allVisible = visibleIds.length > 0 && visibleIds.every(id => sel.has(id))
        barHost.appendChild(h('div', { class: 'wd-batch-bar wd-anno-batch-bar' },
          h('span', { class: 'wd-anno-batch-count' }, `已选 ${selectedCount} 条`),
          h('span', { class: 'grow' }),
          h('button', {
            class: 'wd-btn wd-btn-sm', type: 'button', dataset: { annoSelectAll: '1' }, disabled: !visibleIds.length,
            title: allVisible ? '取消选择当前清单中的全部批注' : '选择当前清单中显示的全部批注',
            onClick: () => {
              if (allVisible) visibleIds.forEach(id => sel.delete(id))
              else visibleIds.forEach(id => sel.add(id))
              renderList()
            },
          }, allVisible ? '取消全选当前' : '全选当前'),
          h('button', {
            class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', dataset: { annoSummaryBtn: '1' },
            disabled: selectedCount < 2,
            title: selectedCount < 2 ? '至少选择 2 条批注才能合并为阅读小结' : 'AI 将选中的批注合并为阅读小结预览（不改动原批注；确认后新建笔记）',
            onClick: () => { if (selectedCount >= 2) runAnnoReadingSummary() },
          }, ic('spark', 12), '合并为阅读小结'),
          h('button', {
            class: 'wd-btn wd-btn-sm', type: 'button', dataset: { annoSelectCancel: '1' },
            onClick: () => { S.transient.annoSelectMode = false; sel.clear(); renderList() },
          }, '取消选择'),
        ))
      }
      const paintNav = () => {
        setLibNavContent(navEl, buildAnnoNav((kind, value) => {
          if (kind === 'all') { S.ui.annoSourceFilter = ''; S.ui.annoColorFilter = ''; S.ui.annoTypeFilter = '' }
          else if (kind === 'source') S.ui.annoSourceFilter = S.ui.annoSourceFilter === value ? '' : value
          else if (kind === 'color') S.ui.annoColorFilter = S.ui.annoColorFilter === value ? '' : value
          else if (kind === 'type') S.ui.annoTypeFilter = S.ui.annoTypeFilter === value ? '' : value
          paintNav(); renderList(); closeNoteNavDrawer()
        }))
      }
      S.transient.libListRefresh = renderList
      S.transient.libNavRefresh = paintNav
      S.transient.libBarRefresh = updateBar
      search.addEventListener('input', () => { S.ui.noteFilter = search.value; scheduleNoteSearch(search.value); renderList() })
      paintNav()
      renderList()
      const navBackdrop = h('div', { class: 'wd-note-nav-backdrop', 'aria-hidden': 'true', onClick: () => closeNoteNavDrawer() })
      return [
        navEl,
        navBackdrop,
        h('div', { class: 'wd-left-col wd-note-list-col wd-anno-list-col' },
          h('div', { class: 'wd-note-list-head' },
            h('div', { class: 'wd-note-list-head-main' }, scopeTitle, scopeCount),
            clearBtn,
            annoActions,
          ),
          h('div', { class: 'wd-left-tools wd-note-tools-row' }, search, sortSel),
          colorHost,
          chipsHost,
          barHost,
          listEl,
        ),
      ]
    }

    /* —— 资料：左栏分类（Zotero 集合树 / 类型 / 标签 / 所选章节）+ 中栏清单 + 右栏详情 —— */

    function refHasPrimaryFilter() {
      return !!(S.ui.refCollectionKey || (S.ui.refTypeFilters || []).length || (S.ui.refTagFilters || []).length || S.ui.refOnlyCited || S.ui.refOnlyChapter)
    }

    function resetRefFilters() {
      S.ui.refCollectionKey = ''
      S.ui.refTypeFilters = []
      S.ui.refTagFilters = []
      S.ui.refOnlyCited = false
      S.ui.refOnlyChapter = false
    }

    function refScopeLabel() {
      const key = S.ui.refCollectionKey
      if (key) {
        const node = refTreeNodes().find(n => n.key === key)
        return node ? node.name : '所选集合'
      }
      return '全部文献'
    }

    function refContext() {
      const hit = findChapter(S.data.outline, S.ui.selectedChapterId)
      return {
        hit,
        chapterKeys: new Set(hit ? (hit.node.refKeys || []) : []),
        cited: hit ? citedKeysOf(hit.node) : new Set(),
        nodes: refTreeNodes(),
      }
    }

    function refPassesFilter(r, ctx) {
      if (!refInCollection(r, S.ui.refCollectionKey, ctx.nodes)) return false
      const types = S.ui.refTypeFilters || []
      if (types.length && !types.includes(r.itemType || '')) return false
      const tags = S.ui.refTagFilters || []
      if (tags.length) {
        const own = new Set(Array.isArray(r.tags) ? r.tags : [])
        for (const t of tags) if (!own.has(t)) return false
      }
      if (S.ui.refOnlyCited && !ctx.cited.has(r.key)) return false
      if (S.ui.refOnlyChapter && !ctx.chapterKeys.has(r.key)) return false
      return true
    }

    function refSearchHit(r, q) {
      if (!q) return true
      const workers = (r.creators || []).map(c => c.lastName || c.name || c.firstName || '').filter(Boolean)
      return `${r.title} ${workers.join(' ')} ${r.date} ${r.publication} ${r.key} ${refTypeLabel(r.itemType)}`.toLowerCase().includes(q)
    }

    function sortedRefs(list) {
      const arr = [...list]
      arr.sort((a, b) => {
        if (S.ui.refSort === 'title') return String(a.title || '').localeCompare(String(b.title || ''), 'zh')
        const ya = refYear(a), yb = refYear(b)
        return S.ui.refSort === 'yearAsc' ? ya - yb : yb - ya
      })
      return arr
    }

    function refVisibleRefs(ctx = refContext()) {
      const q = S.ui.refFilter.trim().toLowerCase()
      return sortedRefs(S.data.refs.filter(r => refPassesFilter(r, ctx) && refSearchHit(r, q)))
    }

    function refFilterChips() {
      const chips = []
      const nodes = refTreeNodes()
      if (S.ui.refCollectionKey) {
        const node = nodes.find(n => n.key === S.ui.refCollectionKey)
        chips.push({ key: 'collection', label: '集合：' + (node ? node.name : S.ui.refCollectionKey), title: 'Zotero 集合（含子集合）', clear: () => { S.ui.refCollectionKey = '' } })
      }
      for (const t of (S.ui.refTypeFilters || [])) {
        chips.push({ key: 'type:' + t, label: '类型：' + refTypeLabel(t), clear: () => { S.ui.refTypeFilters = (S.ui.refTypeFilters || []).filter(x => x !== t) } })
      }
      for (const tag of (S.ui.refTagFilters || [])) {
        chips.push({ key: 'tag:' + tag, label: '#' + tag, clear: () => { S.ui.refTagFilters = (S.ui.refTagFilters || []).filter(x => x !== tag) } })
      }
      if (S.ui.refOnlyCited) chips.push({ key: 'cited', label: '章节：已引用', title: '所选章节正文已引用文献', clear: () => { S.ui.refOnlyCited = false } })
      if (S.ui.refOnlyChapter) chips.push({ key: 'chapter', label: '章节：可引范围', title: '所选章节的可引范围', clear: () => { S.ui.refOnlyChapter = false } })
      return chips
    }
