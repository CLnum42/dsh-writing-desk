    function buildNoteNav(onPick) {
      const notes = authorNotes()
      const counts = inboxCounts()
      const tagFilters = Array.isArray(S.ui.noteTagFilters) ? S.ui.noteTagFilters : []
      const srcFilters = Array.isArray(S.ui.noteSourceFilters) ? S.ui.noteSourceFilters : []
      const navBtn = (opts) => h('button', {
        class: 'wd-note-nav-item wd-nav-sub' + (opts.on ? ' active' : '') + (opts.class ? ' ' + opts.class : ''),
        type: 'button',
        title: opts.title || opts.label,
        style: opts.style || null,
        onClick: opts.onClick,
        'aria-pressed': String(!!opts.on),
      },
        opts.check ? h('span', { class: 'wd-nav-check' + (opts.on ? ' on' : ''), 'aria-hidden': 'true' }, opts.on ? ic('check', 10) : null) : (opts.swatch || null),
        h('span', { class: 'wd-note-nav-label' }, opts.label),
        opts.n === null || opts.n === undefined ? null : h('span', { class: 'wd-note-nav-n' }, String(opts.n)),
      )
      const sec = (title, children, opts = {}) => h('section', { class: 'wd-note-nav-sec' + (opts.cls ? ' ' + opts.cls : '') },
        h('div', { class: 'wd-note-nav-title' }, title),
        children,
      )
      // 左栏骨架（栏头 / 三类导航）由 setLibNavContent 统一装配，这里只返回当前类别的筛选区
      const out = []
      // 整理状态（全部 / 收件箱 / 已整理）在清单栏头做成三段开关；「我的笔记」只列可编辑笔记，批注在 ① 文献批注

      // 主题标签：沿用 note.tags，可多选（同时含有选中的标签）
      const tagMap = new Map()
      let untagged = 0
      for (const n of notes) {
        const tags = Array.isArray(n.tags) ? n.tags.filter(Boolean) : []
        if (!tags.length) { untagged++; continue }
        for (const t of new Set(tags)) tagMap.set(t, (tagMap.get(t) || 0) + 1)
      }
      const tagItems = [...tagMap].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]), 'zh'))
      // 主题标签 / 章节归属 / 来源统一收进一个「筛选」分组：分组标题只出现一次，三个子组各有可辨识的控件形态
      let tagDetails = null
      if (tagItems.length || untagged) {
        // A9：标签组默认折叠，有生效筛选或用户手动展开时才打开
        const tagOpen = S.ui.noteNavTagOpen === true || (S.ui.noteNavTagOpen !== false && tagFilters.length > 0)
        tagDetails = h('details', {
          class: 'wd-note-nav-more wd-note-nav-tags', open: tagOpen,
          onToggle: e => { S.ui.noteNavTagOpen = e.currentTarget.open },
        },
          h('summary', { class: 'wd-note-nav-title', title: tr('lib.library.topicTagsMultiSelectMatches') }, tr('lib.library.topicTags'), tagFilters.length ? h('span', { class: 'wd-note-nav-n' }, String(tagFilters.length)) : null),
          h('div', { class: 'wd-note-nav-group' },
            navBtn({ label: tr('lib.library.untagged'), n: untagged, on: tagFilters.includes('__none__'), title: tr('lib.library.notesWithoutAnyTags'), onClick: () => onPick('tag', '__none__') }),
            ...tagItems.map(([t, c]) => h('div', { class: 'wd-note-tag-row' },
              navBtn({ label: '#' + t, n: c, on: tagFilters.includes(t), title: (tr('lib.library.tagFilterStackTip', { tag: t, n: c })), onClick: () => onPick('tag', t) }),
              h('button', {
                class: 'wd-note-tag-rename', type: 'button',
                title: (tr('lib.library.tagRenameStackTip', { tag: t, n: c })),
                'aria-label': (tr('lib.library.tagRenameAria', { tag: t })),
                onClick: async e => {
                  e.stopPropagation()
                  const v = await promptDialog({ title: (tr('lib.library.tagRenameHashTitle', { tag: t })), label: (tr('lib.library.tagReplaceInNotesLabel', { n: c, tag: t })), defaultValue: t, multiline: false, confirmText: tr('lib.library.rename'), maxLength: 40 })
                  if (v === null || v === undefined) return
                  await renameNoteTag(t, v)
                },
              }, tr('lib.library.rename')),
            )),
          ),
        )
      }

      // 空项目（还没有任何笔记）时筛选区没有可筛内容，整组隐藏，左栏只留三类导航，减少空态噪音
      if (!notes.length) return out

      // 筛选：章节归属（折叠为选择器） + 来源（可多选）
      const flat = flatten(S.data.outline || [])
      const chapCounts = new Map()
      for (const n of notes) {
        for (const u of usageOf('note', n.id)) chapCounts.set(u.node.id, (chapCounts.get(u.node.id) || 0) + 1)
      }
      const chf = S.ui.noteChapterFilter
      const activeChapter = chf && chf !== '__none__' ? findChapter(S.data.outline || [], chf) : null
      const chapterItems = [
        navBtn({ label: tr('lib.library.noSection'), n: counts.unclassified, on: chf === '__none__', check: true, title: tr('lib.library.notesNotLinkedAnySection'), onClick: () => onPick('chapter', '__none__') }),
        activeChapter ? navBtn({
          label: (tr('lib.library.section') + ((activeChapter.node.title || tr('lib.material.untitledSection')))),
          n: chapCounts.get(chf) || 0,
          on: true,
          check: true,
          title: tr('lib.library.showOnlyNotesLinkedThis'),
          onClick: () => onPick('chapter', ''),
        }) : null,
        h('button', {
          class: 'wd-note-nav-item wd-nav-sub wd-note-nav-pick' + (activeChapter ? ' on' : ''),
          type: 'button',
          title: tr('lib.library.chooseSectionShowOnlyIts'),
          'aria-haspopup': 'menu',
          onClick: e => openMenu(e.currentTarget, [
            { label: tr('lib.library.anySection'), checked: !chf, onClick: () => onPick('chapter', '') },
            { label: tr('lib.library.noSection'), hint: String(counts.unclassified), checked: chf === '__none__', onClick: () => onPick('chapter', '__none__') },
            ...(flat.length ? [{ divider: true }] : []),
            ...flat.map(x => ({ label: x.node.title || tr('lib.material.untitledSection'), hint: String(chapCounts.get(x.node.id) || 0), checked: chf === x.node.id, onClick: () => onPick('chapter', x.node.id) })),
          ], 'left'),
        }, h('span', { class: 'wd-note-nav-label' }, tr('lib.library.chooseSection')), h('span', { class: 'wd-note-nav-caret', 'aria-hidden': 'true' }, ic('down', 11))),
      ].filter(Boolean)
      const sourceCounts = new Map()
      for (const n of notes) {
        const k = noteTypeKeyOf(n)
        sourceCounts.set(k, (sourceCounts.get(k) || 0) + 1)
      }
      // 文献筛选：只列有笔记的文献（按笔记数降序），单选、再点取消；多于 5 篇折叠，展开后可搜索。
      const litItems = noteLitItems(notes)
      const litFilterKey = S.ui.noteLitFilter || ''
      const litExpanded = !!S.transient.noteLitExpanded
      const previewKeys = new Set(litItems.slice(0, 5).map(x => x.key))
      if (litFilterKey) previewKeys.add(litFilterKey)
      const litRenderItems = litExpanded ? litItems : litItems.filter(it => previewKeys.has(it.key))
      const litSearchEl = litExpanded && litItems.length > 5 ? h('input', {
        class: 'wd-note-lit-search', type: 'search',
        placeholder: tr('lib.library.searchLiterature'), 'aria-label': tr('lib.library.searchLiterature'),
      }) : null
      if (litSearchEl) litSearchEl.value = S.transient.noteLitQuery || ''
      const litRows = litRenderItems.map(it => ({
        it,
        el: navBtn({
          label: it.label, n: it.count, on: litFilterKey === it.key, class: 'wd-note-nav-lit',
          title: tr('lib.library.literatureFilterTip', { title: it.title, n: it.count }),
          onClick: () => onPick('lit', it.key),
        }),
      }))
      const litEmptyEl = h('div', { class: 'wd-note-lit-empty' }, tr('lib.library.noMatchingLiterature'))
      const syncLitFilter = () => {
        const raw = String(litSearchEl ? litSearchEl.value : '').trim().toLowerCase()
        if (litSearchEl) S.transient.noteLitQuery = litSearchEl.value
        let vis = 0
        for (const r of litRows) {
          const hit = !raw || r.it.label.toLowerCase().includes(raw) || r.it.title.toLowerCase().includes(raw)
          r.el.style.display = hit ? '' : 'none'
          if (hit) vis++
        }
        litEmptyEl.style.display = vis ? 'none' : ''
      }
      if (litSearchEl) {
        litSearchEl.addEventListener('input', syncLitFilter)
        syncLitFilter()
      } else {
        litEmptyEl.style.display = 'none'
      }
      const litKids = litItems.length ? [
        h('div', { class: 'wd-note-filter-label' }, tr('lib.library.literature')),
        litSearchEl,
        h('div', { class: 'wd-note-nav-group wd-note-nav-lit-group' }, ...litRows.map(r => r.el), litEmptyEl),
        litItems.length > 5 ? h('button', {
          class: 'wd-note-lit-more', type: 'button',
          onClick: () => onPick('litMore'),
        }, litExpanded ? tr('lib.library.literatureLess') : tr('lib.library.literatureMore', { n: litItems.length })) : null,
      ].filter(Boolean) : []
      const filterKids = [
        tagDetails || h('div', { class: 'wd-note-filter-empty' }, emptyState({ compact: true, title: tr('lib.library.noTopicTagsYet') })),
        h('div', { class: 'wd-note-filter-label' }, tr('lib.library.section2')),
        h('div', { class: 'wd-note-nav-group' }, chapterItems),
        ...litKids,
        h('div', { class: 'wd-note-filter-label', title: tr('lib.library.sourceMultiSelectCombinesOther') }, tr('lib.library.sources')),
        // 计数为 0 的来源不占位（如还没有任何「对话摘录」）；已被选中的即使 0 条也保留，方便取消。Zotero 笔记改由「文献」单选筛选。
        h('div', { class: 'wd-note-nav-group wd-note-nav-group-wrap' }, NOTE_TYPE_DEFS.filter(([k]) => k !== 'zotero-note' && ((sourceCounts.get(k) || 0) > 0 || srcFilters.includes(k))).map(([k, labelKey]) => navBtn({
          label: tr(labelKey),
          n: sourceCounts.get(k) || 0,
          on: srcFilters.includes(k),
          class: 'wd-note-nav-src',
          title: (tr('lib.library.sourceFilterStackTip', { label: tr(labelKey) })),
          onClick: () => onPick('source', k),
        }))),
      ]
      out.push(sec(tr('lib.library.filter'), filterKids))

      // 颜色：Zotero 高亮色没有固定语义，收在「更多筛选」里；只有出现多种颜色时才显示
      const colorMap = new Map()
      for (const n of notes) {
        const k = noteColorKeyOf(n)
        colorMap.set(k, (colorMap.get(k) || 0) + 1)
      }
      if (colorMap.size >= 2) {
        const colorItems = [...colorMap].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])))
        out.push(h('details', { class: 'wd-note-nav-more' },
          h('summary', { class: 'wd-note-nav-title' }, tr('lib.library.colorMoreFilters')),
          h('div', { class: 'wd-note-nav-group' }, colorItems.map(([k, c]) => navBtn({
            label: colorLabel(k === 'none' ? '' : k),
            n: c,
            on: S.ui.noteColorFilter === k,
            swatch: colorSwatch(k === 'none' ? '' : k, 10),
            title: (tr('lib.library.colorFilterStackTip', { color: colorLabel(k === 'none' ? '' : k), n: c })),
            onClick: () => onPick('color', k),
          }))),
        ))
      }
      return out
    }

    /** 当前视图名（清单顶部标题）。 */
    function noteScopeLabel() {
      return S.ui.noteScope === 'inbox' ? tr('lib.library.inbox') : S.ui.noteScope === 'processed' ? tr('lib.library.processed') : tr('lib.material.allNotes')
    }

    /** 已生效的筛选筹码（清单顶部）：每个都带移除动作。 */
    function noteFilterChips() {
      const chips = []
      // 整理状态（全部 / 收件箱 / 已整理）由清单栏头的三段开关常驻表达，不再重复出筹码
      if (S.ui.noteKindFilter && S.ui.noteKindFilter !== 'all') {
        chips.push({ label: (tr('lib.ref.type') + (noteTypeLabelOf(S.ui.noteKindFilter))), title: tr('lib.refField.itemType'), clear: () => { S.ui.noteKindFilter = 'all' } })
      }
      for (const t of (Array.isArray(S.ui.noteTagFilters) ? S.ui.noteTagFilters : [])) {
        chips.push({ label: (t === '__none__' ? (tr('lib.library.untagged')) : '#' + t), title: tr('lib.library.topicTags'), clear: () => { S.ui.noteTagFilters = S.ui.noteTagFilters.filter(x => x !== t) } })
      }
      const chf = S.ui.noteChapterFilter
      if (chf) {
        const hit = chf === '__none__' ? null : findChapter(S.data.outline || [], chf)
        chips.push({ label: (chf === '__none__' ? (tr('lib.library.noSection')) : (tr('lib.library.section') + (((hit && hit.node.title) || tr('lib.material.untitledSection'))))), title: tr('lib.library.section2'), clear: () => { S.ui.noteChapterFilter = '' } })
      }
      for (const s of (Array.isArray(S.ui.noteSourceFilters) ? S.ui.noteSourceFilters : [])) {
        chips.push({ label: (tr('lib.ref.source') + (noteTypeLabelOf(s))), title: tr('lib.library.sources'), clear: () => { S.ui.noteSourceFilters = S.ui.noteSourceFilters.filter(x => x !== s) } })
      }
      if (S.ui.noteLitFilter) {
        const lf = S.ui.noteLitFilter
        chips.push({ label: tr('lib.library.literature') + noteLitLabelOf(lf), title: tr('lib.library.literatureFilterStackTip', { label: noteLitTitleOf(lf) }), clear: () => { S.ui.noteLitFilter = '' } })
      }
      if (S.ui.noteColorFilter) {
        chips.push({ label: (tr('lib.library.color') + (colorLabel(S.ui.noteColorFilter === 'none' ? '' : S.ui.noteColorFilter))), title: tr('lib.zotero.changeColor'), clear: () => { S.ui.noteColorFilter = '' } })
      }
      return chips
    }

    function renderNotesTab() {
      // ② 大纲：左章节树 / 中统一规划稿编辑器 / 右全部笔记（19n-organize-board.js），自己登记局部重绘
      if (S.ui.noteView === 'board') { S.transient.libNavRefresh = null; return buildNoteOrganize() }
      boardResetHosts()
      const navEl = h('aside', { class: 'wd-note-nav wd-scroll', 'aria-label': tr('lib.library.noteCategories') })
      const filterBtn = paneFilterButton({
        dataset: { noteListFilterBtn: '1' },
        label: tr('lib.material.sort'), icon: 'sort', title: tr('lib.material.sort'), ariaLabel: tr('lib.material.sort'),
        onClick: () => openLibFilterPop(filterBtn.btn, (box, refresh, foot) => renderNoteListFilterPop(box, refresh, foot), { title: tr('lib.material.sort'), ariaLabel: tr('lib.material.sort') }),
      })
      const searchBar = paneSearchBar({
        value: S.ui.noteFilter, focusKey: 'filter-notes',
        placeholder: tr('lib.library.filterNotesTitleContentTags'), ariaLabel: tr('lib.library.filterNotesTitleContentTags'),
        extraRowClass: 'wd-note-tools-row',
        setValue: v => { S.ui.noteFilter = v },
        onChange: () => { scheduleNoteSearch(S.ui.noteFilter); renderList() },
        trailing: [filterBtn.btn],
      })
      const barHost = h('div', { class: 'wd-batch-host' })
      const stateHost = h('div', { class: 'wd-note-state-host' })
      const chipsHost = h('div', { class: 'wd-note-chips' })
      const listEl = h('div', { class: 'wd-left-list wd-scroll', 'data-scroll-key': 'list-notes' })
      const scopeTitle = h('span', { class: 'wd-note-scope-title' })
      const scopeCount = h('span', { class: 'wd-note-scope-count' })
      const clearBtn = h('button', { class: 'wd-linkbtn', title: tr('lib.library.clearAllFilters'), onClick: () => { resetNoteFilters(); searchBar.clear(false); paintNav(); renderList(); closeNoteNavDrawer() } }, tr('lib.library.clearFilters'))
      // 整理状态三段开关（全部 / 收件箱 / 已整理）：放在清单栏头，一眼可见、一键切换
      const paintStateSeg = () => {
        stateHost.innerHTML = ''
        const c0 = inboxCounts()
        const sc = S.ui.noteScope
        stateHost.appendChild(h('div', { class: 'wd-seg wd-note-state-seg', role: 'group', 'aria-label': tr('lib.library.status') },
          ...[
            ['all', tr('lib.material.all'), 0, tr('lib.material.allNotes')],
            ['inbox', tr('lib.library.inbox'), c0.inbox, tr('lib.library.inboxUnprocessedNotesNewImported')],
            ['processed', tr('lib.library.processed'), c0.processed, tr('lib.library.notesMarkedAsProcessed')],
          ].map(([val, label, n, tip]) => h('button', {
            class: 'wd-seg-btn' + (sc === val ? ' on' : ''), type: 'button',
            dataset: { noteScope: val }, title: tip, 'aria-pressed': String(sc === val),
            onClick: () => {
              if (S.ui.noteScope === val) return
              setNoteScope(val)
              paintNav(); renderList(); closeNoteNavDrawer()
            },
          }, label, val !== 'all' && n > 0 ? h('span', { class: 'wd-seg-n' }, String(n)) : null))))
      }
      // 列表栏头右端的操作簇：列表模式动作（选择 / 条件出现的建议归类）+ 导入 + 唯一的类别主操作（新建笔记）；导入只在笔记清单常驻
      const archived = projectIsArchived()
      const importBtn = h('button', {
        class: 'wd-btn wd-btn-sm wd-note-import-btn', type: 'button', dataset: { importCenter: '1' },
        disabled: archived,
        title: archived ? tr('lib.import.projectIsArchivedReadOnly') : tr('lib.library.importZoteroLocalFilesBecomes'),
        'aria-haspopup': 'dialog',
        onClick: () => openImportCenter('zotero'),
      }, ic('download', 13), tr('lib.import.import'))
      const showHeadActions = authorNotes().length > 0
      const noteActions = !showHeadActions ? null : h('div', { class: 'wd-note-actions' },
        h('button', {
          class: 'wd-btn wd-btn-sm wd-note-select-btn',
          type: 'button', disabled: archived,
          title: archived ? tr('lib.library.projectIsArchivedReadOnly') : (S.transient.noteSelectMode ? tr('lib.library.exitSelectionModeClearSelection') : tr('lib.library.selectShowCheckboxesBulkProcessing')),
          'aria-label': tr('lib.library.select'),
          'aria-pressed': String(!!S.transient.noteSelectMode),
          onClick: () => {
            const on = !S.transient.noteSelectMode
            S.transient.noteSelectMode = on
            if (!on) S.transient.noteSel.clear()
            renderList()
          },
        }, ic('select', 13), tr('lib.library.select')),
        S.ui.noteChapterFilter === '__none__' && authorNotes().some(n => !usageOf('note', n.id).length && String(n.content || '').trim())
          ? h('button', {
            class: 'wd-btn wd-btn-sm wd-ai-classify-btn', type: 'button', dataset: { aiAction: 'notes-classify' }, disabled: archived,
            title: archived ? tr('lib.material.projectArchivedReadOnlyUnarchive') : tr('lib.library.sectionsAISuggestsLinkingLinks'),
            onClick: () => { runNoteClassifySuggest() },
          }, ic('spark', 13), tr('lib.library.suggestCategory'))
          : null,
        importBtn,
        h('button', {
          class: 'wd-btn wd-btn-sm wd-btn-primary wd-note-new-btn', type: 'button', dataset: { noteNew: '1' },
          title: tr('lib.library.newNoteChooseBlankReference'),
          'aria-haspopup': 'menu',
          onClick: e => openNoteTemplateMenu(e.currentTarget),
        }, ic('plus', 13), tr('lib.library.newNote')),
      )
      const shown = () => {
        const q = S.ui.noteFilter.trim().toLowerCase()
        return sortedNotes((authorNotes()).filter(n => notePassesFilter(n, q)))
      }
      const paintChips = () => paintFilterChips(chipsHost, noteFilterChips(), () => { paintNav(); renderList(); closeNoteNavDrawer() }, { noteChip: true })
      const paintTools = () => filterBtn.setActive(S.ui.noteSort && S.ui.noteSort !== 'updated' ? 1 : 0)
      const renderList = () => {
        const top = listEl.scrollTop
        const left = listEl.scrollLeft
        listEl.innerHTML = ''
        S.transient.noteRowEls = new Map()
        const visible = shown()
        S.transient.noteShownIds = visible.map(n => n.id)
        const active = noteHasPrimaryFilter()
        appendChildren(listEl, [buildNoteItems(visible, active)])
        listEl.scrollTop = top
        listEl.scrollLeft = left
        scopeTitle.textContent = noteScopeLabel()
        // 整理状态由栏头三段开关常驻表达（每段自带计数）；只有标签 / 章节 / 来源 / 颜色等筛选生效时才显示筛出条数与「清除筛选」
        const facet = noteFilterCount() > 0
        scopeCount.textContent = (facet ? (tr('lib.library.totalItemsCount', { n: visible.length })) : '')
        clearBtn.style.display = facet ? 'inline-flex' : 'none'
        paintChips()
        paintTools()
        paintStateSeg()
        // 选择模式 UI 以状态为准（批量条「取消选择」也走 renderList 回来，需同步列类与按钮按下态）
        const col = listEl.closest ? listEl.closest('.wd-note-list-col') : null
        if (col) {
          col.classList.toggle('is-selecting', !!S.transient.noteSelectMode)
          const sb = col.querySelector('.wd-note-select-btn')
          if (sb) {
            sb.setAttribute('aria-pressed', String(!!S.transient.noteSelectMode))
            sb.title = S.transient.noteSelectMode ? tr('lib.library.exitSelectionModeClearSelection') : tr('lib.library.selectShowCheckboxesBulkProcessing')
          }
        }
        if (S.transient.libBarRefresh) S.transient.libBarRefresh()
        // Zotero 来源笔记：清单出来后空闲预取前几条的截图 / 回链数据，点开详情首帧即有图
        { try { prefetchNoteZoteroMediaList(visible) } catch { /* ignore */ } }
      }
      const paintNav = () => {
        setLibNavContent(navEl, buildNoteNav((kind, value) => {
          if (kind === 'litMore') { S.transient.noteLitExpanded = !S.transient.noteLitExpanded; paintNav(); return }
          if (kind === 'scope') setNoteScope(S.ui.noteScope === value && value !== 'all' ? 'all' : value)
          else if (kind === 'tag') toggleNoteTagFilter(value)
          else if (kind === 'source') toggleNoteSourceFilter(value)
          else if (kind === 'lit') toggleNoteLitFilter(value)
          else if (kind === 'chapter') setNoteChapterFilter(S.ui.noteChapterFilter === value ? '' : value)
          else if (kind === 'color') toggleNoteColorFilter(value)
          paintNav()
          renderList()
          closeNoteNavDrawer()
        }))
      }
      const updateBar = () => {
        barHost.innerHTML = ''
        const bar = buildBatchBar('note', renderList)
        if (bar) barHost.appendChild(bar)
      }
      S.transient.libListRefresh = renderList
      S.transient.libNavRefresh = paintNav
      S.transient.libBarRefresh = updateBar
      paintNav()
      renderList()
      const navBackdrop = h('div', {
        class: 'wd-note-nav-backdrop',
        'aria-hidden': 'true',
        onClick: () => closeNoteNavDrawer(),
      })
      return [
        navEl,
        navBackdrop,
        h('div', { class: 'wd-left-col wd-note-list-col' + (S.transient.noteSelectMode ? ' is-selecting' : '') },
          h('div', { class: 'wd-note-list-head' },
            h('div', { class: 'wd-note-list-head-main' }, scopeTitle, scopeCount),
            clearBtn,
            noteActions,
          ),
          stateHost,
          searchBar.root,
          chipsHost,
          barHost,
          listEl,
        ),
      ]
    }

    function buildNoteItems(list, activeFilter) {
      const draftRow = noteDraftRow()
      if (!list.length) {
        if (draftRow) return draftRow
        if (activeFilter) return emptyState({ icon: 'search', title: tr('lib.library.noNotesUnderCurrentFilters'), hint: tr('lib.library.clickAllClearFiltersAbove') })
        const hasNotes = authorNotes().length
        return hasNotes ? emptyState({ icon: 'search', title: tr('lib.library.noMatchingNotes') })
          : emptyState({
            icon: 'note', title: tr('lib.library.noNotesYet'), hint: tr('lib.library.clickNewNoteImportStart'),
            action: [
              h('button', { class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', 'aria-haspopup': 'menu', title: tr('lib.library.newNoteChooseBlankReference'), onClick: e => openNoteTemplateMenu(e.currentTarget) }, ic('plus', 13), tr('lib.library.newNote')),
              h('button', { class: 'wd-btn wd-btn-sm', type: 'button', 'aria-haspopup': 'dialog', onClick: () => openImportCenter('zotero') }, ic('download', 13), tr('lib.library.import')),
            ],
          })
      }
      // 我的笔记是扁平清单：不再按文献 / 颜色分组，每行副行自带来源标注（弱色小字，不可点）。
      return h('div', null, [draftRow, ...list.map(n => noteRow(n))].filter(Boolean))
    }

    /** ① 卡片 / 详情的整理动作前移：单击 ✓ 就地切换「已整理 / 收件箱」，不打开详情、不清勾选。 */
    async function quickToggleNoteProcessed(n, btn) {
      if (projectIsArchived()) { toast(tr('lib.material.projectArchivedReadOnlyUnarchive2'), 'warn'); return }
      if (!n || !S.data.project) return
      const pid = S.data.project.id
      const sameProject = () => !!(S.data.project && S.data.project.id === pid)
      const wasInbox = noteInInbox(n)
      try {
        if (btn) btn.disabled = true
        await setNoteProcessed(n.id, wasInbox)
        if (!sameProject()) return
        toast(wasInbox ? tr('lib.library.markedAsProcessed') : tr('lib.library.movedBackInbox'))
        refreshMaterialViews()
      } catch (e) {
        if (!sameProject()) return
        if (btn) btn.disabled = false
        toast(tr('lib.library.failedUpdateProcessedState') + (e && e.message ? e.message : String(e)), 'err')
      }
    }

    /**
     * ① 笔记清单行：每行最多两层文字——主行（标题单行 + 行尾非今天日期）+ 副行（来源 / 单行预览 / 异常标记，没有就不出）。
     * 收件箱状态交给栏头分段页签表达，行内不再挂圆点；整理「✓」与挂章节「＋」只在悬停 / 聚焦时浮到右上角（盖住日期），不常驻占宽。
     * 色点移到主行标题前；「用默认应用打开」收进右栏详情页脚。类型徽标、本章 / 已用于 / 标签 / 具体时刻仍交给右栏详情。
     */
    function noteRow(n) {
      const selected = S.transient.noteSel.has(n.id)
      const cb = h('input', { type: 'checkbox', checked: selected, title: tr('lib.library.select'), 'aria-label': tr('lib.library.selectThisNote') })
      cb.addEventListener('click', e => e.stopPropagation())
      const setPicked = on => {
        cb.checked = !!on
        if (cb.checked) S.transient.noteSel.add(n.id); else S.transient.noteSel.delete(n.id)
        if (rowEl) { rowEl.classList.toggle('selected', cb.checked); rowEl.classList.add('wd-row-flash') }
        if (S.transient.libBarRefresh) S.transient.libBarRefresh()
      }
      let rowEl = null
      const active = isActiveLibDetail('note', n.id)
      const linkTitles = linkedChapterTitles(n.id)
      const archived = projectIsArchived()
      const linkBtn = h('button', {
        class: 'wd-iconbtn wd-li-link' + (linkTitles.length ? ' linked' : ''),
        type: 'button', disabled: archived,
        title: archived ? tr('lib.material.projectArchivedReadOnlyUnarchive') : (linkTitles.length ? tr('lib.library.linkedClickLinkUnlinkSections', { list: linkTitles.join(isEnglish() ? ', ' : '、') }) : tr('lib.library.linkSectionDoesNotWrite')),
        'aria-label': linkTitles.length ? tr('lib.library.manageLinkedSections') : tr('lib.library.linkSection'),
        'aria-haspopup': 'menu',
        onClick: e => { e.stopPropagation(); openMenu(e.currentTarget, noteChapterMenuItems(n.id), 'right') },
      }, ic(linkTitles.length ? 'link' : 'plus', 13))
      const color = noteColorOf(n)
      const lead = noteCardLead(n, 90)
      const preview = noteCardPreview(n, 110)
      const inInbox = noteInInbox(n)
      const aiText = noteAiSummaryText(n)
      const aiStale = noteAiSummaryStale(n)
      // 扁平清单每行自带来源标注：短名 + 页码 / 段号，仅展示不可点；悬停 title 给完整文献名与页码
      const sourceLabel = noteSourceLabel(n)
      const sourceTitle = noteSourceTitleOf(n) || sourceLabel
      const when = fmtDayShort(n.updatedAt)
      const doneBtn = h('button', {
        class: 'wd-iconbtn wd-li-done',
        type: 'button', disabled: archived,
        title: archived ? tr('lib.material.projectArchivedReadOnlyUnarchive2') : (inInbox ? tr('lib.library.markAsProcessedLeaveInbox') : tr('lib.library.processedClickMoveBackInbox')),
        'aria-label': inInbox ? tr('lib.library.markAsProcessed') : tr('lib.library.moveBackInbox'),
        'aria-pressed': String(!inInbox),
        onClick: e => { e.stopPropagation(); quickToggleNoteProcessed(n, doneBtn) },
      }, ic(inInbox ? 'check' : 'undo', 13))
      const flags = []
      if (aiText) flags.push(aiStale
        ? h('span', { class: 'wd-note-flag is-warn', title: tr('lib.library.noteEditedSummaryCanBe') }, tr('lib.material.summaryStale'))
        : h('span', { class: 'wd-note-flag is-ai', title: tr('lib.library.headlineShowsAIGeneratedSummary') }, 'AI'))
      if (isNoteTruncated(n)) flags.push(h('span', { class: 'wd-note-flag is-err', title: tr('lib.library.onlyShortExcerptWasAvailable') }, tr('lib.material.contentWarning')))
      if (n.edited) flags.push(h('span', { class: 'wd-note-flag is-warn', title: tr('lib.library.youEditedThisManuallyYour') }, tr('lib.library.edited')))
      const subKids = [
        sourceLabel ? h('span', { class: 'wd-note-source', title: sourceTitle }, sourceLabel) : null,
        preview ? h('span', { class: 'wd-note-preview', title: preview }, preview) : null,
        flags.length ? h('span', { class: 'wd-note-flags' }, ...flags) : null,
      ].filter(Boolean)
      const activate = () => { if (S.transient.noteSelectMode) setPicked(!cb.checked); else openLibDetail('note', n.id) }
      const row = h('div', {
        class: 'wd-listitem wd-li-sel wd-li-note' + (selected ? ' selected' : '') + (active ? ' active' : '') + (inInbox ? '' : ' is-processed'), dataset: { noteId: n.id },
        onMouseenter: () => { { try { prefetchNoteZoteroMedia(n, { high: true }) } catch { /* ignore */ } } },
      },
        cb,
        h('div', pressableProps({ class: 'wd-li-main', onFocus: () => { { try { prefetchNoteZoteroMedia(n, { high: true }) } catch { /* ignore */ } } } }),
          h('div', { class: 'wd-li-head' },
            color ? colorSwatch(color, 8) : null,
            h('div', { class: 't' }, lead),
            when ? h('span', { class: 'wd-note-when', title: fmtTime(n.updatedAt) }, when) : null,
          ),
          subKids.length ? h('div', { class: 'wd-note-sub' }, ...subKids) : null,
        ),
        h('div', { class: 'wd-note-rowacts' }, doneBtn, linkBtn),
      )
      // 整行可点（含上下内边距与左右留白）：点击行内空白同样打开详情 / 勾选；行内按钮与复选框各自拦截冒泡。
      row.addEventListener('click', e => {
        const t = e && e.target
        if (t && t.closest && (t.closest('button') || t.closest('input'))) return
        activate()
      })
      rowEl = row
      S.transient.noteRowEls.set(n.id, { cb, row })
      cb.addEventListener('change', () => setPicked(cb.checked))
      return row
    }

    /* —— 批注：Zotero 原始阅读痕迹（只读依据；可提炼为笔记） —— */

    const ANNO_TYPE_LABELS = { highlight: 'lib.annoType.highlight', underline: 'lib.annoType.underline', note: 'lib.annoType.note', text: 'lib.annoType.text', image: 'lib.annoType.image', ink: 'lib.annoType.ink' }

    function annoTypeOf(n) {
      return String((n && n.source && n.source.annotationType) || 'highlight').toLowerCase()
    }

    function annoTypeLabelOf(type) {
      return ANNO_TYPE_LABELS[type] ? tr(ANNO_TYPE_LABELS[type]) : tr('lib.annoType.note')
    }

    function annoPageOf(n) {
      const page = Number(n && n.source && n.source.page)
      return Number.isFinite(page) && page > 0 ? page : 0
    }

    function annoWorkLabel(n) {
      const src = (n && n.source) || {}
      const ref = (S.data.refs || []).find(r => r.key === src.itemKey)
      if (ref) return ref.shortTitle || ref.title || tr('lib.material.itemKeyLabel', { key: src.itemKey })
      if (src.itemKey) return tr('lib.material.itemKeyLabel', { key: src.itemKey })
      return tr('lib.library.unknownSource')
    }

    function annoSourceKeyOf(n) {
      return String((n && n.source && n.source.itemKey) || '__unknown__')
    }

    function annoSourceHeading(n) {
      const work = annoWorkLabel(n)
      const page = annoPageOf(n)
      return page ? `${work} · p.${page}` : work
    }

    function annoColorKeyOf(n) {
      return noteColorOf(n) || 'none'
    }

    function annoPlainText(n) {
      if (!n) return ''
      return notePlainText(noteText(n)).replace(/\s+/g, ' ').trim()
    }

    /** ① 批注左栏：按文献（最常用）/ 按颜色 / 按批注类型定位。 */
