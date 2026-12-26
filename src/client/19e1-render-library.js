/** 素材 / 文献左栏的筛选芯片条：两边结构相同，按选项保留笔记 dataset 与文献空态隐藏的差异。 */
function paintFilterChips(host, chips, onRemove, opts = {}) {
  host.innerHTML = ''
  if (opts.toggleDisplay) host.style.display = chips.length ? '' : 'none'
  for (const c of chips) {
    host.appendChild(h('button', {
      class: 'wd-chip wd-note-chip',
      type: 'button',
      ...(opts.noteChip ? { dataset: { noteChip: c.key || c.label } } : {}),
      title: (c.title ? c.title + ' · ' : '') + '点击移除',
      onClick: () => { c.clear(); onRemove() },
    }, c.label, h('span', { class: 'wd-note-chip-x', 'aria-hidden': 'true' }, ' ×')))
  }
}

    function buildNoteNav(onPick) {
      const notes = authorNotes()
      const counts = inboxCounts()
      const tagFilters = Array.isArray(S.ui.noteTagFilters) ? S.ui.noteTagFilters : []
      const srcFilters = Array.isArray(S.ui.noteSourceFilters) ? S.ui.noteSourceFilters : []
      const navBtn = (opts) => h('button', {
        class: 'wd-note-nav-item' + (opts.on ? ' active' : '') + (opts.class ? ' ' + opts.class : ''),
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
      const sec = (title, children, opts = {}) => h('section', { class: 'wd-note-nav-sec' + (opts.cls ? ' ' + opts.cls : '') },
        h('div', { class: 'wd-note-nav-title' }, title),
        children,
      )
      // 左栏骨架（栏头 / 三类导航）由 setLibNavContent 统一装配，这里只返回当前类别的筛选区
      const out = []
      // 整理状态（全部 / 收件箱 / 已整理）在清单栏头做成三段开关，不再占左栏「视图」组
      // 类型：我的笔记（默认）/ 批注笔记（每篇 Zotero 文献一条只读派生笔记，默认不混入我的笔记）
      const annoBookCount = annotationBooks().length
      const kindScope = S.ui.noteKindScope === 'annotations' ? 'annotations' : 'mine'
      out.push(sec('类型', [
        navBtn({ label: '我的笔记', n: notes.length, on: kindScope === 'mine', class: 'wd-note-nav-scope', title: '我的笔记：自己写的、导入的、由批注提炼出来的笔记（不含批注笔记）', onClick: () => onPick('kindScope', 'mine') }),
        navBtn({ label: '批注笔记', n: annoBookCount, on: kindScope === 'annotations', class: 'wd-note-nav-scope', title: '批注笔记：每篇 Zotero 文献一条只读派生笔记，点开可看该文献全部批注', onClick: () => onPick('kindScope', 'annotations') }),
      ]))
      if (kindScope === 'annotations') return out

      // 主题标签：沿用 note.tags，可多选（同时含有选中的标签）
      const tagMap = new Map()
      let untagged = 0
      for (const n of notes) {
        const tags = Array.isArray(n.tags) ? n.tags.filter(Boolean) : []
        if (!tags.length) { untagged++; continue }
        for (const t of new Set(tags)) tagMap.set(t, (tagMap.get(t) || 0) + 1)
      }
      const tagItems = [...tagMap].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]), 'zh'))
      if (tagItems.length || untagged) {
        // A9：标签组默认折叠，左栏只展开「视图」「筛选」两组；有生效筛选或用户手动展开时才打开
        const tagOpen = S.ui.noteNavTagOpen === true || (S.ui.noteNavTagOpen !== false && tagFilters.length > 0)
        out.push(h('details', {
          class: 'wd-note-nav-more wd-note-nav-tags', open: tagOpen,
          onToggle: e => { S.ui.noteNavTagOpen = e.currentTarget.open },
        },
          h('summary', { class: 'wd-note-nav-title', title: '主题标签：可多选，同时含有选中的标签' }, '主题标签', tagFilters.length ? h('span', { class: 'wd-note-nav-n' }, String(tagFilters.length)) : null),
          h('div', { class: 'wd-note-nav-group' },
            navBtn({ label: '未标主题', n: untagged, on: tagFilters.includes('__none__'), title: '还没有打任何标签的笔记', onClick: () => onPick('tag', '__none__') }),
            ...tagItems.map(([t, c]) => h('div', { class: 'wd-note-tag-row' },
              navBtn({ label: '#' + t, n: c, on: tagFilters.includes(t), title: `主题标签 #${t}：${c} 条（可与其它筛选叠加）`, onClick: () => onPick('tag', t) }),
              h('button', {
                class: 'wd-note-tag-rename', type: 'button',
                title: `重命名标签 #${t}：批量替换 ${c} 条笔记里的这个标签（新标签已存在时自动合并）`,
                'aria-label': `重命名标签 ${t}`,
                onClick: async e => {
                  e.stopPropagation()
                  const v = await promptDialog({ title: `重命名标签 #${t}`, label: `把 ${c} 条笔记里的标签 #${t} 替换为`, defaultValue: t, multiline: false, confirmText: '重命名', maxLength: 40 })
                  if (v === null || v === undefined) return
                  await renameNoteTag(t, v)
                },
              }, '重命名'),
            )),
          ),
        ))
      } else {
        out.push(sec('主题标签', emptyState({ compact: true, title: '暂无主题标签' })))
      }

      // 筛选：章节归属（折叠为选择器） + 来源（可多选）
      const flat = flatten(S.data.outline || [])
      const chapCounts = new Map()
      for (const n of notes) {
        for (const u of usageOf('note', n.id)) chapCounts.set(u.node.id, (chapCounts.get(u.node.id) || 0) + 1)
      }
      const chf = S.ui.noteChapterFilter
      const activeChapter = chf && chf !== '__none__' ? findChapter(S.data.outline || [], chf) : null
      const chapterItems = [
        navBtn({ label: '未挂章节', n: counts.unclassified, on: chf === '__none__', title: '还没有挂到任何章节的笔记', onClick: () => onPick('chapter', '__none__') }),
        activeChapter ? navBtn({
          label: '章节：' + (activeChapter.node.title || '未命名章节'),
          n: chapCounts.get(chf) || 0,
          on: true,
          title: '只看挂在这个章节的笔记（再点取消）',
          onClick: () => onPick('chapter', ''),
        }) : null,
        h('button', {
          class: 'wd-note-nav-item wd-note-nav-pick' + (activeChapter ? ' on' : ''),
          type: 'button',
          title: '选择章节，只看挂在该章节的笔记',
          'aria-haspopup': 'menu',
          onClick: e => openMenu(e.currentTarget, [
            { label: '不限章节', checked: !chf, onClick: () => onPick('chapter', '') },
            { label: '未挂章节', hint: String(counts.unclassified), checked: chf === '__none__', onClick: () => onPick('chapter', '__none__') },
            ...(flat.length ? [{ divider: true }] : []),
            ...flat.map(x => ({ label: x.node.title || '未命名章节', hint: String(chapCounts.get(x.node.id) || 0), checked: chf === x.node.id, onClick: () => onPick('chapter', x.node.id) })),
          ], 'left'),
        }, h('span', { class: 'wd-note-nav-label' }, '选择章节…')),
      ].filter(Boolean)
      const sourceCounts = new Map()
      for (const n of notes) {
        const k = noteTypeKeyOf(n)
        sourceCounts.set(k, (sourceCounts.get(k) || 0) + 1)
      }
      out.push(sec('筛选', [
        h('div', { class: 'wd-note-filter-label' }, '章节归属'),
        h('div', { class: 'wd-note-nav-group' }, chapterItems),
        h('div', { class: 'wd-note-filter-label', title: '来源：可多选，可与其它筛选叠加' }, '来源'),
        // 计数为 0 的来源不占位（如还没有任何「对话摘录」）；已被选中的即使 0 条也保留，方便取消
        h('div', { class: 'wd-note-nav-group wd-note-nav-group-wrap' }, NOTE_TYPE_DEFS.filter(([k]) => (sourceCounts.get(k) || 0) > 0 || srcFilters.includes(k)).map(([k, label]) => navBtn({
          label,
          n: sourceCounts.get(k) || 0,
          on: srcFilters.includes(k),
          class: 'wd-note-nav-src',
          title: `来源：${label}（可与其它筛选叠加）`,
          onClick: () => onPick('source', k),
        }))),
      ]))

      // 颜色：Zotero 高亮色没有固定语义，收在「更多筛选」里；只有出现多种颜色时才显示
      const colorMap = new Map()
      for (const n of notes) {
        const k = noteColorKeyOf(n)
        colorMap.set(k, (colorMap.get(k) || 0) + 1)
      }
      if (colorMap.size >= 2) {
        const colorItems = [...colorMap].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])))
        out.push(h('details', { class: 'wd-note-nav-more' },
          h('summary', { class: 'wd-note-nav-title' }, '颜色（更多筛选）'),
          h('div', { class: 'wd-note-nav-group' }, colorItems.map(([k, c]) => navBtn({
            label: colorLabel(k === 'none' ? '' : k),
            n: c,
            on: S.ui.noteColorFilter === k,
            swatch: colorSwatch(k === 'none' ? '' : k, 10),
            title: `${colorLabel(k === 'none' ? '' : k)}：${c} 条（点击只看这个颜色）`,
            onClick: () => onPick('color', k),
          }))),
        ))
      }
      return out
    }

    /** 当前视图名（清单顶部标题）。 */
    function noteScopeLabel() {
      return S.ui.noteScope === 'inbox' ? '收件箱' : S.ui.noteScope === 'processed' ? '已整理' : '全部笔记'
    }

    /** 已生效的筛选筹码（清单顶部）：每个都带移除动作。 */
    function noteFilterChips() {
      const chips = []
      // 整理状态（全部 / 收件箱 / 已整理）由清单栏头的三段开关常驻表达，不再重复出筹码
      if (S.ui.noteKindFilter && S.ui.noteKindFilter !== 'all') {
        chips.push({ label: '类型：' + noteTypeLabelOf(S.ui.noteKindFilter), title: '类型', clear: () => { S.ui.noteKindFilter = 'all' } })
      }
      for (const t of (Array.isArray(S.ui.noteTagFilters) ? S.ui.noteTagFilters : [])) {
        chips.push({ label: t === '__none__' ? '未标主题' : '#' + t, title: '主题标签', clear: () => { S.ui.noteTagFilters = S.ui.noteTagFilters.filter(x => x !== t) } })
      }
      const chf = S.ui.noteChapterFilter
      if (chf) {
        const hit = chf === '__none__' ? null : findChapter(S.data.outline || [], chf)
        chips.push({ label: chf === '__none__' ? '未挂章节' : '章节：' + ((hit && hit.node.title) || '未命名章节'), title: '章节归属', clear: () => { S.ui.noteChapterFilter = '' } })
      }
      for (const s of (Array.isArray(S.ui.noteSourceFilters) ? S.ui.noteSourceFilters : [])) {
        chips.push({ label: '来源：' + noteTypeLabelOf(s), title: '来源', clear: () => { S.ui.noteSourceFilters = S.ui.noteSourceFilters.filter(x => x !== s) } })
      }
      if (S.ui.noteColorFilter) {
        chips.push({ label: '颜色：' + colorLabel(S.ui.noteColorFilter === 'none' ? '' : S.ui.noteColorFilter), title: '颜色', clear: () => { S.ui.noteColorFilter = '' } })
      }
      return chips
    }

    function renderNotesTab() {
      // ② 大纲：左章节树 / 中统一规划稿编辑器 / 右全部笔记（19n-organize-board.js），自己登记局部重绘
      if (S.ui.noteView === 'board') { S.transient.libNavRefresh = null; return buildNoteOrganize() }
      boardResetHosts()
      const annoScope = S.ui.noteKindScope === 'annotations'
      const navEl = h('aside', { class: 'wd-note-nav wd-scroll', 'aria-label': '笔记分类' })
      const search = h('input', { class: 'wd-input', placeholder: annoScope ? '筛选批注笔记（文献 / 摘录 / 批注 / 标签）…' : '筛选笔记（标题 / 内容 / 标签）…', style: { flex: 1, minWidth: '110px' }, value: S.ui.noteFilter, 'data-focus-key': 'filter-notes' })
      const sortSel = libSelect([['updated', '最近更新'], ['title', '标题'], ['page', '页码']], S.ui.noteSort, '排序', v => { S.ui.noteSort = v; renderList() })
      const barHost = h('div', { class: 'wd-batch-host' })
      const stateHost = h('div', { class: 'wd-note-state-host' })
      const chipsHost = h('div', { class: 'wd-note-chips' })
      const listEl = h('div', { class: 'wd-left-list wd-scroll', 'data-scroll-key': 'list-notes' })
      const scopeTitle = h('span', { class: 'wd-note-scope-title' })
      const scopeCount = h('span', { class: 'wd-note-scope-count' })
      const clearBtn = h('button', { class: 'wd-linkbtn', title: '清除所有筛选', onClick: () => { resetNoteFilters(); S.ui.noteFilter = ''; search.value = ''; paintNav(); renderList(); closeNoteNavDrawer() } }, '清除筛选')
      // 整理状态三段开关（全部 / 收件箱 / 已整理）：放在清单栏头，一眼可见、一键切换
      const paintStateSeg = () => {
        stateHost.innerHTML = ''
        if (annoScope) return   // 批注笔记是只读派生快照：不参与收件箱 / 已整理
        const pool = authorNotes()
        const c0 = inboxCounts()
        const sc = S.ui.noteScope
        stateHost.appendChild(h('div', { class: 'wd-seg wd-note-state-seg', role: 'group', 'aria-label': '整理状态' },
          ...[
            ['all', '全部', pool.length, '全部笔记'],
            ['inbox', '收件箱', c0.inbox, '收件箱：未整理的笔记（新建 / 导入默认在这里）'],
            ['processed', '已整理', c0.processed, '已标为已整理的笔记'],
          ].map(([val, label, n, tip]) => h('button', {
            class: 'wd-seg-btn' + (sc === val ? ' on' : ''), type: 'button',
            dataset: { noteScope: val }, title: tip, 'aria-pressed': String(sc === val),
            onClick: () => {
              if (S.ui.noteScope === val) return
              setNoteScope(val)
              paintNav(); renderList(); closeNoteNavDrawer()
            },
          }, label, h('span', { class: 'wd-seg-n' }, String(n))))))
      }
      // 列表栏头右端的操作簇：列表模式动作（选择 / 条件出现的建议归类）+ 导入 + 唯一的类别主操作（新建笔记）；导入只在笔记清单常驻
      const archived = projectIsArchived()
      const importBtn = h('button', {
        class: 'wd-btn wd-btn-sm wd-note-import-btn', type: 'button', dataset: { importCenter: '1' },
        disabled: archived,
        title: archived ? '项目已归档，当前为只读；取消归档后才能导入' : '导入：从 Zotero 或本地文件导入（转为笔记）',
        'aria-haspopup': 'dialog',
        onClick: () => openImportCenter('zotero'),
      }, ic('download', 13), '导入')
      const noteActions = annoScope
        ? h('div', { class: 'wd-note-actions' }, importBtn)
        : h('div', { class: 'wd-note-actions' },
        h('button', {
          class: 'wd-btn wd-btn-sm wd-note-select-btn',
          type: 'button', disabled: archived,
          title: archived ? '项目已归档，当前为只读；取消归档后才能批量整理笔记' : (S.transient.noteSelectMode ? '退出选择模式（并清空已选）' : '选择：显示复选框，批量整理 / 打标签 / 挂章节'),
          'aria-label': '选择',
          'aria-pressed': String(!!S.transient.noteSelectMode),
          onClick: () => {
            const on = !S.transient.noteSelectMode
            S.transient.noteSelectMode = on
            if (!on) S.transient.noteSel.clear()
            renderList()
          },
        }, ic('select', 13), '选择'),
        S.ui.noteChapterFilter === '__none__' && authorNotes().some(n => !usageOf('note', n.id).length && String(n.content || '').trim())
          ? h('button', {
            class: 'wd-btn wd-btn-sm wd-ai-classify-btn', type: 'button', dataset: { aiAction: 'notes-classify' }, disabled: archived,
            title: archived ? '项目已归档，当前为只读；取消归档后才能修改章节关联' : 'AI 建议可挂到的章节（确认后才改关联）',
            onClick: () => { runNoteClassifySuggest() },
          }, ic('spark', 13), '建议归类')
          : null,
        importBtn,
        h('button', {
          class: 'wd-btn wd-btn-sm wd-btn-primary wd-note-new-btn', type: 'button', dataset: { noteNew: '1' },
          title: '新建笔记：可选空白 / 文献笔记 / 观点卡 / 问题模板',
          'aria-haspopup': 'menu',
          onClick: e => openNoteTemplateMenu(e.currentTarget),
        }, ic('plus', 13), '新建笔记'),
      )
      const shown = () => {
        const q = S.ui.noteFilter.trim().toLowerCase()
        if (annoScope) return sortedNotes(annotationBooks().filter(n => annoBookPassesFilter(n, q)))
        return sortedNotes((authorNotes()).filter(n => notePassesFilter(n, q)))
      }
      const paintChips = () => paintFilterChips(chipsHost, annoScope ? [] : noteFilterChips(), () => { paintNav(); renderList(); closeNoteNavDrawer() }, { noteChip: true })
      const renderList = () => {
        const top = listEl.scrollTop
        const left = listEl.scrollLeft
        listEl.innerHTML = ''
        S.transient.noteRowEls = new Map()
        S.transient.noteGroupEls = new Map()
        const visible = shown()
        S.transient.noteShownIds = annoScope ? [] : visible.map(n => n.id)
        const active = annoScope ? !!S.ui.noteFilter.trim() : noteHasPrimaryFilter()
        appendChildren(listEl, [annoScope ? buildAnnoBookItems(visible) : buildNoteItems(visible, active)])
        listEl.scrollTop = top
        listEl.scrollLeft = left
        scopeTitle.textContent = annoScope ? '批注笔记' : noteScopeLabel()
        // 整理状态由栏头三段开关常驻表达（每段自带计数）；只有标签 / 章节 / 来源 / 颜色等筛选生效时才显示筛出条数与「清除筛选」
        const facet = annoScope ? !!S.ui.noteFilter.trim() : noteFilterCount() > 0
        scopeCount.textContent = facet ? (annoScope ? `共 ${visible.length} 篇` : `共 ${visible.length} 条`) : ''
        clearBtn.style.display = facet ? 'inline-flex' : 'none'
        paintChips()
        paintStateSeg()
        // 选择模式 UI 以状态为准（批量条「取消选择」也走 renderList 回来，需同步列类与按钮按下态）
        const col = listEl.closest ? listEl.closest('.wd-note-list-col') : null
        if (col) {
          col.classList.toggle('is-selecting', !!S.transient.noteSelectMode)
          const sb = col.querySelector('.wd-note-select-btn')
          if (sb) {
            sb.setAttribute('aria-pressed', String(!!S.transient.noteSelectMode))
            sb.title = S.transient.noteSelectMode ? '退出选择模式（并清空已选）' : '选择：显示复选框，批量整理 / 打标签 / 挂章节'
          }
        }
        if (S.transient.libBarRefresh) S.transient.libBarRefresh()
        // Zotero 来源笔记：清单出来后空闲预取前几条的截图 / 回链数据，点开详情首帧即有图
        { try { prefetchNoteZoteroMediaList(visible) } catch { /* ignore */ } }
      }
      // 切换「我的笔记 / 批注笔记」：annoScope 是本函数闭包常量，不能只改状态后局部 renderList（旧闭包仍按旧类型筛）；
      // 等未保存草稿落盘后清掉旧详情，再整区重绘，让清单 / 标题 / 搜索提示 / 动作按钮全部按新类型重建。
      const applyKindScopeSwitch = (next, prevDetail) => {
        S.ui.noteKindScope = next
        S.ui.noteFilter = ''
        S.ui.noteScope = 'all'
        S.transient.noteSelectMode = false
        if (S.transient.noteSel && S.transient.noteSel.clear) S.transient.noteSel.clear()
        S.transient.annoSelectMode = false
        if (S.transient.annoSel && S.transient.annoSel.clear) S.transient.annoSel.clear()
        if (prevDetail && S.ui.libDetail === prevDetail) {
          resetLibDetail()
          S.ui.libDetail = null
          S.transient.annoAnchor = null
        }
        closeNoteNavDrawer()
        refreshRegion('lib')
      }
      const switchKindScope = next => {
        if (!next || S.ui.noteKindScope === next) return
        const prevDetail = S.ui.libDetail
        const st = S.transient.libDetailState
        const dirty = !!(prevDetail && st && st.kind === 'note' && (st.dirty || st.isNew) && !libDetailNoteIsBlank(st))
        if (prevDetail && dirty) {
          flushLibDetailNote().then(ok => { if (ok) applyKindScopeSwitch(next, prevDetail) }).catch(() => {})
          return
        }
        applyKindScopeSwitch(next, prevDetail)
      }
      const paintNav = () => {
        setLibNavContent(navEl, buildNoteNav((kind, value) => {
          if (kind === 'kindScope') { switchKindScope(value === 'annotations' ? 'annotations' : 'mine'); return }
          if (kind === 'scope') setNoteScope(S.ui.noteScope === value && value !== 'all' ? 'all' : value)
          else if (kind === 'tag') toggleNoteTagFilter(value)
          else if (kind === 'source') toggleNoteSourceFilter(value)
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
      search.addEventListener('input', () => { S.ui.noteFilter = search.value; scheduleNoteSearch(search.value); renderList() })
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
          h('div', { class: 'wd-left-tools wd-note-tools-row' }, search, sortSel),
          chipsHost,
          barHost,
          listEl,
        ),
      ]
    }

    function buildNoteItems(list, activeFilter) {
      if (!list.length) {
        if (activeFilter) return emptyState({ icon: 'search', title: '当前筛选下还没有笔记', hint: '点上方「全部」或「清除筛选」查看全部。' })
        const hasNotes = authorNotes().length
        return hasNotes ? emptyState({ icon: 'search', title: '没有匹配的笔记。' })
          : emptyState({
            icon: 'note', title: '还没有笔记', hint: '点「新建笔记」或「导入」开始；导入可来自 Zotero 或本地文件。',
            action: [
              h('button', { class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', 'aria-haspopup': 'menu', title: '新建笔记：可选空白 / 文献笔记 / 观点卡 / 问题模板', onClick: e => openNoteTemplateMenu(e.currentTarget) }, ic('plus', 13), '新建笔记'),
              h('button', { class: 'wd-btn wd-btn-sm', type: 'button', 'aria-haspopup': 'dialog', onClick: () => openImportCenter('zotero') }, ic('download', 13), '导入…'),
            ],
          })
      }
      const mode = noteAutoGroupMode()
      if (mode === 'none') return h('div', null, list.map(n => noteRow(n)))
      const groups = new Map()
      for (const n of list) {
        const g = noteGroupKeyOf(n, mode)
        if (!groups.has(g)) groups.set(g, [])
        groups.get(g).push(n)
      }
      let entries = [...groups]
      if (mode === 'color') {
        entries = entries.sort((a, b) => b[1].length - a[1].length || String(a[0]).localeCompare(String(b[0])))
      }
      return h('div', null, entries.map(([g, arr]) => noteGroup(g, arr, mode)))
    }

    /** 让分组头复选框跟随组内勾选情况（全选 / 部分 / 未选）。 */
    function syncGroupCb(label) {
      const g = S.transient.noteGroupEls.get(label)
      if (!g) return
      const sel = g.ids.filter(id => S.transient.noteSel.has(id)).length
      g.cb.checked = sel === g.ids.length
      g.cb.indeterminate = sel > 0 && sel < g.ids.length
    }

    function noteGroup(key, arr, mode = noteAutoGroupMode()) {
      const collapsed = !!S.ui.noteCollapsed[key]
      const title = noteGroupTitleOf(key, mode)
      const ids = arr.map(n => n.id)
      const cb = h('input', { class: 'wd-group-cb', type: 'checkbox', checked: ids.every(id => S.transient.noteSel.has(id)), title: '全选本组', 'aria-label': '全选本组' })
      S.transient.noteGroupEls.set(key, { cb, ids })
      cb.indeterminate = ids.some(id => S.transient.noteSel.has(id)) && !cb.checked
      cb.addEventListener('change', () => {
        cb.indeterminate = false
        for (const id of ids) {
          if (cb.checked) S.transient.noteSel.add(id); else S.transient.noteSel.delete(id)
          const el = S.transient.noteRowEls.get(id)
          if (el) { el.cb.checked = cb.checked; el.row.classList.toggle('selected', cb.checked) }
        }
        if (S.transient.libBarRefresh) S.transient.libBarRefresh()
      })
      const toggle = () => { S.ui.noteCollapsed[key] = !collapsed; if (S.transient.libListRefresh) S.transient.libListRefresh() }
      return h('div', { class: 'wd-lib-group' },
        h('div', { class: 'wd-lib-grouphead' },
          h('button', { class: 'wd-node-caret', title: collapsed ? '展开' : '折叠', onClick: toggle }, ic(collapsed ? 'right' : 'down', 12)),
          cb,
          mode === 'color' ? colorSwatch(key === 'none' ? '' : key, 10) : null,
          h('span', { class: 'wd-lib-grouptitle', title, onClick: toggle }, title),
          h('span', { class: 'wd-mat-count' }, String(arr.length)),
        ),
        collapsed ? null : h('div', null, arr.map(n => noteRow(n, mode === 'source' ? { groupTitle: title } : null))),
      )
    }

    /** ① 卡片 / 详情的整理动作前移：单击 ✓ 就地切换「已整理 / 收件箱」，不打开详情、不清勾选。 */
    async function quickToggleNoteProcessed(n, btn) {
      if (projectIsArchived()) { toast('项目已归档，当前为只读；取消归档后才能修改整理状态', 'warn'); return }
      if (!n || !S.data.project) return
      const wasInbox = noteInInbox(n)
      try {
        if (btn) btn.disabled = true
        await setNoteProcessed(n.id, wasInbox)
        toast(wasInbox ? '已标为已整理' : '已移回收件箱')
        refreshRegion('lib')
        { try { refreshFlowNavBadges() } catch { /* ignore */ } }
      } catch (e) {
        if (btn) btn.disabled = false
        toast('更新整理状态失败：' + (e && e.message ? e.message : String(e)), 'err')
      }
    }

    /**
     * ① 笔记清单行（P5 索引卡式）：只回答三件事——这是什么（主行）、从哪来（来源）、要不要动（收件箱 / 已挂章节）。
     * 行首：收件箱空心点（已整理则不显示任何点）；行尾：hover 显出 ✓（标为已整理）/ ↺（移回收件箱）与挂接图标（已挂显示链环，未挂不占视觉）。
     * 类型徽标、本章 / 已用于 N 章、标签、具体时刻全部交给右栏详情；仅异常时以细字提醒（摘要待更新 / 内容异常 / 已修改）。
     */
    function noteRow(n, opts = {}) {
      const selected = S.transient.noteSel.has(n.id)
      const cb = h('input', { type: 'checkbox', checked: selected, title: '选择', 'aria-label': '选择这条笔记' })
      cb.addEventListener('click', e => e.stopPropagation())
      const setPicked = on => {
        cb.checked = !!on
        if (cb.checked) S.transient.noteSel.add(n.id); else S.transient.noteSel.delete(n.id)
        if (rowEl) { rowEl.classList.toggle('selected', cb.checked); rowEl.classList.add('wd-row-flash') }
        syncGroupCb(noteGroupKeyOf(n, noteAutoGroupMode()))
        if (S.transient.libBarRefresh) S.transient.libBarRefresh()
      }
      let rowEl = null
      const active = isActiveLibDetail('note', n.id)
      const linkTitles = linkedChapterTitles(n.id)
      const archived = projectIsArchived()
      const linkBtn = h('button', {
        class: 'wd-iconbtn wd-li-link' + (linkTitles.length ? ' linked' : ''),
        type: 'button', disabled: archived,
        title: archived ? '项目已归档，当前为只读；取消归档后才能修改章节关联' : (linkTitles.length ? `已挂在：${linkTitles.join('、')}。点击勾选 / 取消要挂的章节（不写入正文）` : '挂到章节…（不写入正文）'),
        'aria-label': linkTitles.length ? '管理挂接章节' : '挂到章节…',
        'aria-haspopup': 'menu',
        onClick: e => { e.stopPropagation(); openMenu(e.currentTarget, noteChapterMenuItems(n.id), 'right') },
      }, ic(linkTitles.length ? 'link' : 'plus', 13))
      const color = noteColorOf(n)
      const lead = noteCardLead(n, 90)
      const preview = noteCardPreview(n, 110)
      const inInbox = noteInInbox(n)
      const aiText = noteAiSummaryText(n)
      const aiStale = noteAiSummaryStale(n)
      // 按来源分组时组头已写出来源名：行内只留组头之外的余量（页码 / 段号），避免每行重复同一段来源标题
      let sourceLabel = noteSourceLabel(n)
      const groupTitle = opts && opts.groupTitle ? String(opts.groupTitle) : ''
      if (groupTitle && sourceLabel) {
        if (sourceLabel === groupTitle) sourceLabel = ''
        else if (sourceLabel.indexOf(groupTitle + ' · ') === 0) sourceLabel = sourceLabel.slice(groupTitle.length + 3)
        else if (sourceLabel.indexOf(groupTitle) === 0) sourceLabel = sourceLabel.slice(groupTitle.length).replace(/^\s*·\s*/, '')
      }
      const when = fmtDayShort(n.updatedAt)
      const doneBtn = h('button', {
        class: 'wd-iconbtn wd-li-done',
        type: 'button', disabled: archived,
        title: archived ? '项目已归档，当前为只读；取消归档后才能修改整理状态' : (inInbox ? '标为已整理（离开收件箱）' : '已整理：点击移回收件箱'),
        'aria-label': inInbox ? '标为已整理' : '移回收件箱',
        'aria-pressed': String(!inInbox),
        onClick: e => { e.stopPropagation(); quickToggleNoteProcessed(n, doneBtn) },
      }, ic(inInbox ? 'check' : 'undo', 13))
      const flags = []
      if (aiText) flags.push(aiStale
        ? h('span', { class: 'wd-note-flag is-warn', title: '笔记已修改，可重新生成摘要' }, '摘要待更新')
        : h('span', { class: 'wd-note-flag is-ai', title: '主行显示的是 AI 生成的内容摘要' }, 'AI'))
      if (isNoteTruncated(n)) flags.push(h('span', { class: 'wd-note-flag is-err', title: '导入时只拿到一小段内容，可能被截断' }, '内容异常'))
      if (n.edited) flags.push(h('span', { class: 'wd-note-flag is-warn', title: '你手动修改过，重新导入 Zotero 时会保留你的修改' }, '已修改'))
      const metaKids = [
        color ? colorSwatch(color, 8) : null,
        sourceLabel ? h('span', { class: 'wd-note-source', title: sourceLabel }, sourceLabel) : null,
        ...flags,
        when ? h('span', { class: 'wd-note-when', title: fmtTime(n.updatedAt) }, when) : null,
      ].filter(Boolean)
      const row = h('div', {
        class: 'wd-listitem wd-li-sel' + (selected ? ' selected' : '') + (active ? ' active' : '') + (inInbox ? '' : ' is-processed'), dataset: { noteId: n.id },
        onMouseenter: () => { { try { prefetchNoteZoteroMedia(n, { high: true }) } catch { /* ignore */ } } },
      },
        cb,
        h('div', { class: 'wd-li-main', onFocus: () => { { try { prefetchNoteZoteroMedia(n, { high: true }) } catch { /* ignore */ } } }, onClick: () => { if (S.transient.noteSelectMode) setPicked(!cb.checked); else openLibDetail('note', n.id) } },
          h('div', { class: 'wd-li-head' },
            inInbox ? h('span', { class: 'wd-note-state-dot is-inbox', title: '收件箱：还没整理', 'aria-label': '收件箱（未整理）' }) : null,
            h('div', { class: 't' }, lead),
          ),
          preview ? h('div', { class: 'x wd-note-preview' }, preview) : null,
          metaKids.length ? h('div', { class: 's wd-note-meta' }, ...metaKids) : null,
        ),
        doneBtn,
        linkBtn,
        noteOpenDefaultBtn(n, 'wd-li-open'),
      )
      rowEl = row
      S.transient.noteRowEls.set(n.id, { cb, row })
      cb.addEventListener('change', () => setPicked(cb.checked))
      return row
    }

    /* —— 批注：Zotero 原始阅读痕迹（只读依据；可提炼为笔记） —— */

    const ANNO_TYPE_LABELS = {
      highlight: '高亮', underline: '下划线', note: '批注', text: '文本', image: '图片', ink: '手写',
    }

    function annoTypeOf(n) {
      return String((n && n.source && n.source.annotationType) || 'highlight').toLowerCase()
    }

    function annoTypeLabelOf(type) {
      return ANNO_TYPE_LABELS[type] || '批注'
    }

    function annoPageOf(n) {
      const page = Number(n && n.source && n.source.page)
      return Number.isFinite(page) && page > 0 ? page : 0
    }

    function annoWorkLabel(n) {
      const src = (n && n.source) || {}
      const ref = (S.data.refs || []).find(r => r.key === src.itemKey)
      if (ref) return ref.shortTitle || ref.title || `条目 ${src.itemKey}`
      if (src.itemKey) return `条目 ${src.itemKey}`
      return '未知来源'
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
