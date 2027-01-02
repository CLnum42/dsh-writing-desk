    function renderRefsTab() {
      const navEl = h('aside', { class: 'wd-note-nav wd-ref-nav wd-scroll', 'aria-label': tr('lib.library.referenceCategories') })
      const search = h('input', { class: 'wd-input', placeholder: tr('lib.library.filterReferencesTitleAuthorYear'), style: { flex: 1, minWidth: '100px' }, value: S.ui.refFilter, 'data-focus-key': 'filter-refs' })
      const sortSel = libSelect([['year', tr('lib.library.yearNewOld')], ['yearAsc', tr('lib.library.yearOldNew')], ['title', tr('lib.zotero.changeTitle')]], S.ui.refSort, tr('lib.material.sort'), v => { S.ui.refSort = v; renderList() })
      const syncLbl = h('span', { class: 'wd-faint wd-ref-sync-lbl', title: (S.data.project && S.data.project.lastSyncAt ? (tr('lib.library.lastSyncTitle', { time: fmtTime(S.data.project.lastSyncAt) })) : (tr('lib.library.notSyncedYet'))) }, (S.data.project && S.data.project.lastSyncAt ? (tr('lib.library.lastSyncShort', { time: fmtTime(S.data.project.lastSyncAt) })) : (tr('lib.library.notSyncedYet'))))
      const chipsHost = h('div', { class: 'wd-note-chips' })
      const filterBadge = h('span', { class: 'wd-ref-filter-n', style: { display: 'none' } }, '0')
      const filterBtn = h('button', {
        class: 'wd-btn wd-btn-sm wd-ref-filter-btn', type: 'button', dataset: { refFilterBtn: '1' },
        title: tr('lib.library.filterItemTypeTagsMulti'), 'aria-haspopup': 'dialog', 'aria-expanded': 'false',
        onClick: () => openLibFilterPop(filterBtn, (box, refresh, foot) => renderFilterPop(box, refresh, foot)),
      }, ic('filter', 13), tr('lib.library.filter'), filterBadge, ic('down', 11))
      // 未绑定 Zotero 集合的本地项目没有可同步的对象：隐藏「同步」按钮，避免给出“已同步 0 条”的假成功反馈
      const zoteroBound = !!(S.data.project && S.data.project.zotero && S.data.project.zotero.collectionKey)
      const syncBtn = zoteroBound ? h('button', {
        class: 'wd-btn wd-btn-sm wd-ref-sync-btn', type: 'button', dataset: { refSyncZotero: '1' },
        title: tr('lib.library.syncZoteroBibliographyCollectionList'),
        'aria-label': tr('lib.library.syncZoteroReferences'),
        onClick: () => runRefSyncFromZotero(syncBtn),
      }, ic('refresh', 13), tr('lib.import.sync')) : null
      // 批注属于文献批注页：按当前列表范围（集合 / 搜索 / 筛选后的可见文献）批量核对批注，不再塞进「我的笔记」的导入中心
      const syncAnnoBtn = zoteroBound && (S.data.refs || []).length ? h('button', {
        class: 'wd-btn wd-btn-sm wd-ref-anno-sync-btn', type: 'button', dataset: { refAnnoSync: '1' },
        title: tr('lib.material.syncAnnotationsScopeTitle'),
        'aria-label': tr('lib.material.syncAnnotationsAction'),
        onClick: () => {
          const visible = refVisibleRefs()
          if (!visible.length) { toast(tr('lib.material.noMatchingReferences2'), 'warn'); return }
          openAnnotationSyncModal({ itemKeys: visible.map(r => r.key) })
        },
      }, ic('refresh', 13), tr('lib.material.syncAnnotationsAction')) : null
      // 栏头右端操作簇：列表模式动作「筛选」+ 类别主操作「同步」（书目）与「导入批注…」（批注）
      const refActions = h('div', { class: 'wd-note-actions' }, filterBtn, syncBtn, syncAnnoBtn)
      const listEl = h('div', { class: 'wd-left-list wd-scroll', 'data-scroll-key': 'list-refs' })
      const scopeTitle = h('span', { class: 'wd-note-scope-title' })
      const scopeCount = h('span', { class: 'wd-note-scope-count' })
      const clearBtn = h('button', { class: 'wd-linkbtn', title: tr('lib.library.backAllReferencesClearFilters'), onClick: () => { resetRefFilters(); paintNav(); renderList(); closeNoteNavDrawer() } }, tr('lib.library.clearFilters'))

      // 筛选浮层内容（每次选择后重绘自身，浮层保持打开以便连续多选）
      const renderFilterPop = (box, refresh, foot) => {
        const refs = S.data.refs || []
        const typeCounts = new Map()
        for (const r of refs) {
          const k = r.itemType || ''
          typeCounts.set(k, (typeCounts.get(k) || 0) + 1)
        }
        const typeOn = new Set(S.ui.refTypeFilters || [])
        box.appendChild(h('div', { class: 'wd-filter-pop-sec' },
          h('div', { class: 'wd-filter-pop-label' }, tr('lib.library.typeMultiSelect')),
          typeCounts.size
            ? h('div', { class: 'wd-filter-pop-chips' }, ...[...typeCounts.entries()].sort((a, b) => b[1] - a[1] || refTypeLabel(a[0]).localeCompare(refTypeLabel(b[0]), 'zh')).map(([type, count]) => h('button', {
              class: 'wd-filter-chip' + (typeOn.has(type) ? ' on' : ''), type: 'button', dataset: { refType: type },
              'aria-pressed': String(typeOn.has(type)), title: (tr('lib.library.typeFilterStackTip', { type: refTypeLabel(type) })),
              onClick: () => { onPick('type', type); refresh() },
            }, h('span', null, refTypeLabel(type)), h('span', { class: 'wd-filter-chip-n' }, String(count)))))
            : h('div', { class: 'wd-faint' }, tr('lib.library.syncReferencesSeeTypes')),
        ))
        const tagCounts = new Map()
        for (const r of refs) {
          for (const tag of (Array.isArray(r.tags) ? r.tags : [])) {
            if (typeof tag !== 'string' || !tag) continue
            tagCounts.set(tag, (tagCounts.get(tag) || 0) + 1)
          }
        }
        const tagOn = new Set(S.ui.refTagFilters || [])
        const shownTags = [...tagCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh')).slice(0, 30)
        // 已选中的标签即使排在 30 名之外也要显示，方便取消
        for (const t of tagOn) if (tagCounts.has(t) && !shownTags.some(([k]) => k === t)) shownTags.push([t, tagCounts.get(t)])
        box.appendChild(h('div', { class: 'wd-filter-pop-sec' },
          h('div', { class: 'wd-filter-pop-label' }, tr('lib.library.topicTagsMultiSelect')),
          shownTags.length
            ? h('div', { class: 'wd-filter-pop-chips' }, ...shownTags.map(([tag, count]) => h('button', {
              class: 'wd-filter-chip' + (tagOn.has(tag) ? ' on' : ''), type: 'button', dataset: { refTag: tag },
              'aria-pressed': String(tagOn.has(tag)), title: (tr('lib.library.tagFilterMultiTip', { tag, n: count })),
              onClick: () => { onPick('tag', tag); refresh() },
            }, '#' + tag, h('span', { class: 'wd-filter-chip-n' }, String(count)))))
            : h('div', { class: 'wd-faint' }, tr('lib.library.noZoteroTagsReferencesYet')),
        ))
        const activeN = typeOn.size + tagOn.size
        foot.appendChild(h('div', { class: 'wd-filter-pop-foot-inner' },
          h('span', { class: 'wd-faint' }, (activeN ? (tr('lib.library.selectedOptionsCount', { n: activeN })) : (tr('lib.library.multiSelectClickAgainClear')))),
          h('span', { class: 'grow' }),
          h('button', {
            class: 'wd-btn wd-btn-sm', type: 'button', disabled: !activeN, dataset: { refFilterClear: '1' },
            title: tr('lib.library.clearOnlyTypeTagFilters'),
            onClick: () => { S.ui.refTypeFilters = []; S.ui.refTagFilters = []; paintNav(); renderList(); refresh() },
          }, tr('lib.library.clearTypeTag')),
        ))
      }
      const updateFilterBtn = () => {
        const n = (S.ui.refTypeFilters || []).length + (S.ui.refTagFilters || []).length
        filterBadge.textContent = String(n)
        filterBadge.style.display = n ? '' : 'none'
      }

      const paintChips = () => paintFilterChips(chipsHost, refFilterChips(), () => { paintNav(); renderList(); closeNoteNavDrawer() }, { toggleDisplay: true })

      const renderList = () => {
        const top = listEl.scrollTop
        listEl.innerHTML = ''
        const visible = refVisibleRefs()
        appendChildren(listEl, [buildRefItems(visible)])
        listEl.scrollTop = top
        scopeTitle.textContent = refScopeLabel()
        scopeCount.textContent = (refHasPrimaryFilter() ? (tr('lib.library.totalItemsCount', { n: visible.length })) : '')
        clearBtn.style.display = refHasPrimaryFilter() ? 'inline-flex' : 'none'
        updateFilterBtn()
        paintChips()
      }

      const onPick = (kind, value) => {
        if (kind === 'collection') S.ui.refCollectionKey = S.ui.refCollectionKey === value ? '' : value
        else if (kind === 'type') {
          const cur = new Set(S.ui.refTypeFilters || [])
          if (cur.has(value)) cur.delete(value); else cur.add(value)
          S.ui.refTypeFilters = [...cur]
        } else if (kind === 'tag') {
          const cur = new Set(S.ui.refTagFilters || [])
          if (cur.has(value)) cur.delete(value); else cur.add(value)
          S.ui.refTagFilters = [...cur]
        } else if (kind === 'chapter') S.ui.refOnlyChapter = !S.ui.refOnlyChapter
        else if (kind === 'cited') S.ui.refOnlyCited = !S.ui.refOnlyCited
        paintNav()
        renderList()
        closeNoteNavDrawer()
      }

      const paintNav = () => {
        const refs = S.data.refs || []
        const nodes = refTreeNodes()
        const ctx = refContext()
        // 左栏骨架（栏头 / 四类导航 / 底部导入）由 setLibNavContent 统一装配，secs 只放当前类别的筛选区
        const secs = []

        secs.push(h('div', { class: 'wd-note-nav-sec' },
          h('div', { class: 'wd-note-nav-title' }, tr('lib.library.scope')),
          h('button', {
            class: 'wd-note-nav-item wd-nav-sub' + (!S.ui.refCollectionKey ? ' active' : ''),
            type: 'button', dataset: { refScope: 'all' },
            title: tr('lib.library.anyCollectionShowAllReferences'),
            onClick: () => onPick('collection', ''),
          }, h('span', { class: 'wd-note-nav-label' }, tr('lib.material.allReferences')), h('span', { class: 'wd-note-nav-n' }, String(refs.length))),
        ))

        const collSec = h('div', { class: 'wd-note-nav-sec' }, h('div', { class: 'wd-note-nav-title' }, tr('lib.library.zoteroCollections')))
        if (!nodes.length) {
          collSec.appendChild(emptyState({ compact: true, title: S.data.project && S.data.project.zotero && S.data.project.zotero.collectionKey ? tr('lib.library.syncZoteroSeeCollections') : tr('lib.library.noZoteroCollectionBound') }))
        } else {
          const byParent = new Map()
          for (const node of nodes) {
            const p = node.parentKey || ''
            if (!byParent.has(p)) byParent.set(p, [])
            byParent.get(p).push(node)
          }
          const roots = byParent.get('') || []
          const rows = []
          const walk = (node, depth) => {
            const children = byParent.get(node.key) || []
            const collapsed = !!(S.ui.refCollapsed && S.ui.refCollapsed[node.key])
            const count = refs.filter(r => refInCollection(r, node.key, nodes)).length
            rows.push(h('div', { class: 'wd-ref-tree-row', style: { paddingLeft: (depth * 12) + 'px' } },
              children.length
                ? h('button', {
                  class: 'wd-ref-tree-toggle', type: 'button',
                  title: collapsed ? tr('lib.library.expandSubcollections') : tr('lib.library.collapseSubcollections'),
                  'aria-label': collapsed ? tr('lib.library.expandSubcollections') : tr('lib.library.collapseSubcollections'),
                  'aria-expanded': String(!collapsed),
                  onClick: e => {
                    e.stopPropagation()
                    S.ui.refCollapsed = { ...(S.ui.refCollapsed || {}), [node.key]: !collapsed }
                    saveUiPrefs()
                    paintNav()
                  },
                }, ic(collapsed ? 'right' : 'down', 12))
                : h('span', { class: 'wd-ref-tree-spacer', 'aria-hidden': 'true' }),
              h('button', {
                class: 'wd-note-nav-item wd-nav-sub' + (S.ui.refCollectionKey === node.key ? ' active' : ''),
                type: 'button', dataset: { collectionKey: node.key },
                title: tr('settings.message', { part: ((node.name || tr('lib.ref.untitledCollection')) + (children.length ? tr('lib.library.inclSubcollections') : '')) }),
                onClick: () => onPick('collection', node.key),
              }, h('span', { class: 'wd-note-nav-label' }, node.name || tr('lib.ref.untitledCollection')), h('span', { class: 'wd-note-nav-n' }, String(count))),
            ))
            if (!collapsed) for (const ch of children) walk(ch, depth + 1)
          }
          for (const r of roots) walk(r, 0)
          appendChildren(collSec, rows)
        }
        secs.push(collSec)

        // 类型 / 主题标签筛选移入清单栏头「筛选」弹出的浮层（可多选、不占左栏高度），左栏只留范围 / 集合 / 所选章节
        const chapterTitle = ctx.hit && ctx.hit.node ? (ctx.hit.node.title || tr('lib.material.untitledSection')) : ''
        const chapterSec = h('div', { class: 'wd-note-nav-sec' }, h('div', { class: 'wd-note-nav-title' }, tr('settings.selectedSections')))
        if (ctx.hit) chapterSec.appendChild(h('div', { class: 'wd-ref-chapter-name', title: chapterTitle }, chapterTitle))
        else chapterSec.appendChild(emptyState({ compact: true, title: tr('lib.library.selectSectionOutlineFirst') }))
        chapterSec.appendChild(h('button', {
          class: 'wd-note-nav-item wd-nav-sub' + (S.ui.refOnlyChapter ? ' active' : ''),
          type: 'button', dataset: { refFlag: 'chapter' },
          disabled: !ctx.hit,
          title: (ctx.hit ? (tr('lib.library.onlyReferencesCitableScopeSelected', { chapterTitle: (chapterTitle) })) : (tr('lib.library.selectSectionFirst'))),
          onClick: () => onPick('chapter'),
        }, h('span', { class: 'wd-note-nav-label' }, tr('lib.library.citableScope')), h('span', { class: 'wd-note-nav-n' }, String(ctx.chapterKeys.size))))
        chapterSec.appendChild(h('button', {
          class: 'wd-note-nav-item wd-nav-sub' + (S.ui.refOnlyCited ? ' active' : ''),
          type: 'button', dataset: { refFlag: 'cited' },
          disabled: !ctx.hit,
          title: (ctx.hit ? (tr('lib.library.onlyReferencesAlreadyCitedBody', { chapterTitle: (chapterTitle) })) : (tr('lib.library.selectSectionFirst'))),
          onClick: () => onPick('cited'),
        }, h('span', { class: 'wd-note-nav-label' }, tr('lib.material.cited2')), h('span', { class: 'wd-note-nav-n' }, String(ctx.cited.size))))
        secs.push(chapterSec)

        setLibNavContent(navEl, secs)
      }

      S.transient.libListRefresh = renderList
      S.transient.libNavRefresh = paintNav
      S.transient.libBarRefresh = null
      search.addEventListener('input', () => { S.ui.refFilter = search.value; renderList() })
      paintNav()
      renderList()
      const navBackdrop = h('div', { class: 'wd-note-nav-backdrop', 'aria-hidden': 'true', onClick: () => closeNoteNavDrawer() })
      return [
        navEl,
        navBackdrop,
        h('div', { class: 'wd-left-col wd-note-list-col wd-ref-list-col' },
          h('div', { class: 'wd-note-list-head' },
            h('div', { class: 'wd-note-list-head-main' }, scopeTitle, scopeCount),
            clearBtn,
            refActions,
          ),
          h('div', { class: 'wd-left-tools wd-note-tools-row' }, search, sortSel),
          syncLbl,
          chipsHost,
          listEl,
        ),
      ]
    }

    /** 4.4 同步 Zotero 文献：栏头「同步」与文献空态主按钮共用同一动作（防重入 + busy 态）。 */
    function runRefSyncFromZotero(btn) {
      if (S.transient._syncingRefs) return
      if (btn) { btn.disabled = true; btn.classList.add('is-busy') }
      Promise.resolve(syncRefsFromZotero()).finally(() => { if (btn) { btn.disabled = false; btn.classList.remove('is-busy') } })
    }

    function buildRefItems(list = refVisibleRefs()) {
      const ctx = refContext()
      if (!list.length) {
        if (S.data.refs.length && (refHasPrimaryFilter() || S.ui.refFilter.trim())) {
          return emptyState({ icon: 'search', title: tr('lib.library.noReferencesUnderCurrentFilters'), hint: tr('lib.library.clearLeftPaneFilterClick') })
        }
        if (S.data.refs.length) return emptyState({ icon: 'search', title: tr('lib.material.noMatchingReferences2') })
        return S.data.project && S.data.project.zotero?.collectionKey
          ? emptyState({
              icon: 'book', title: tr('lib.library.noReferencesThisZoteroCollection'),
              hint: (tr('lib.library.zoteroCollectionSyncHint', { name: S.data.project.name })),
              action: h('button', {
                class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', dataset: { refEmptySync: '1' },
                title: tr('lib.library.syncReferencesZoteroCollectionRefresh'),
                onClick: e => runRefSyncFromZotero((e && e.currentTarget) || null),
              }, ic('refresh', 13), tr('lib.library.syncZoteroCollections')),
            })
          : emptyState({ icon: 'book', title: tr('lib.library.noReferencesYet') })
      }
      // 中栏文献清单与 ②③ 文献批注共用同一套行（批注数徽标 / 状态徽标）；点击只在右栏切换批注，不再打开独立文献详情卡
      return h('div', { class: 'wd-lit-list' }, list.map(r => litRefRow(r)))
    }

    /** ① 文献批注：点中栏某篇文献 → 右栏列出它的批注（标记已读「新增」并重置这一篇的筛选 / 多选）。 */
    function openLibraryAnnoRef(refKey) {
      const key = String(refKey || '')
      if (!key) return
      if (String(S.transient.matRefKey || '') === key) return
      S.transient.matRefKey = key
      S.transient.annoAnchor = ''
      resetLitAnnoFilters()
      const book = (annotationBooks() || []).find(b => b && b.source && String(b.source.itemKey) === key) || null
      if (book) openAnnotationBookPrep(book)
      else {
        S.transient.annoSelectMode = false
        if (S.transient.annoSel && S.transient.annoSel.clear) S.transient.annoSel.clear()
      }
      refreshRegion('lib')
    }

    /** ① 文献批注右栏正文：未选文献给空态；选中后复用 ②③ 的文献批注组件（无返回键、多同步/多选/转为笔记）。 */
    function renderLibraryAnnoBody() {
      const refs = S.data.refs || []
      const key = String(S.transient.matRefKey || '')
      const ref = key ? refs.find(r => r && String(r.key) === key) : null
      if (!ref) {
        return h('section', { class: 'wd-lib-detail wd-lib-detail-empty wd-refanno-empty', 'aria-label': tr('lib.material.referenceAnnotations') },
          emptyState({
            icon: 'book', block: true,
            title: refs.length ? tr('lib.library.pickReferenceMiddlePaneSee') : tr('lib.material.noReferencesLibraryYet'),
            hint: refs.length ? tr('lib.library.rightPaneListsThisReference') : tr('lib.library.clickSyncCenterPaneFirst'),
          }),
        )
      }
      const sec = h('section', { class: 'wd-lib-detail wd-refanno-pane', 'data-detail-kind': 'lit-annos', 'aria-label': tr('lib.material.referenceAnnotations') })
      appendChildren(sec, [buildLitAnnotationsBody(ref)])
      return sec
    }
