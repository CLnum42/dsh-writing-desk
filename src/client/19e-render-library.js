    /* ───────────────────────── render: library mode (notes / refs / chats) ───────────────────────── */


    function renderLibrary() {
      // 整页重渲染（切类别 / 刷新区域）时，挂载在 body 上的筛选浮层随旧锚点一并关闭，避免悬空
      closeLibFilterPop()
      return h('div', { class: 'wd-lib', 'data-region': 'lib' }, buildLibraryInner())
    }

    function buildLibraryInner() {
      // 旧偏好 / 旧状态里的 libTab='files'（已下线的「资料」页签）统一回落到笔记页。
      if (!['notes', 'refs', 'chats'].includes(S.ui.libTab)) S.ui.libTab = 'notes'
      // ① 素材分三类：我的笔记（Zotero 子笔记 + 本地笔记）| 文献批注（文献池 + 每篇的 Zotero 批注）| AI 对话。
      // 项目内部附件（正文插图 / 图片笔记的原图）仍存于 files/，不再作为对外的「资料」素材类别露出。
      const board = S.ui.libTab === 'notes' && S.ui.noteView === 'board'
      const onRefs = S.ui.libTab === 'refs'
      const onChats = S.ui.libTab === 'chats'
      const notesList = S.ui.libTab === 'notes' && !board
      const rightLabel = onChats ? tr('lib.library.tabAiChats') : onRefs ? tr('lib.material.tabRefAnno') : tr('lib.library.tabMyNotes')
      const detailHeadHost = !board && !onRefs && S.ui.libDetail && S.ui.libDetail.kind !== 'chat' ? libDetailHeadHost(S.ui.libDetail) : null
      const detail = !board && !onRefs && S.ui.libDetail ? renderLibDetail({ headHost: detailHeadHost, backLabel: rightLabel, onBack: () => { void closeLibDetail() } }) : null
      // ① 文献批注的右栏常驻：未选文献时给空态；选中后列这篇文献的批注（不再单独渲染文献详情卡）
      const refsAnnoBody = onRefs ? renderLibraryAnnoBody() : null
      const detailEmpty = !board && !onRefs && !S.ui.libDetail
        ? (onChats ? renderChatDetailEmpty() : renderNoteDetailEmpty())
        : null
      // 批次 12：素材页三个类别左栏统一由同一份状态驱动（旧字段 noteNavOpen / refNavOpen 仅保留兼容）
      // 开关已按组（① 素材 / ②③④）：旧字段只属于素材组，② 大纲不参与这个与运算，否则素材收起的左栏会连累大纲
      if (currentPaneLayoutKey() === 'lib') {
        const leftOpen = S.ui.leftOpen !== false && S.ui.noteNavOpen !== false && S.ui.refNavOpen !== false
        S.ui.leftOpen = leftOpen; S.ui.noteNavOpen = leftOpen; S.ui.refNavOpen = leftOpen
      }
      const navCollapsed = S.ui.leftOpen === false
      const rightOpen = S.ui.rightOpen !== false
      const awDock = assistantV2DockedRail()
      const tabContent = board ? renderNotesTab() : (onChats ? renderChatsTab() : onRefs ? renderRefsTab() : renderNotesTab())
      let bodyChildren
      if (board) {
        bodyChildren = [tabContent]
      } else {
        // #9 统一三栏壳：分类目录（左）｜清单（中）｜详情（右）；左右栏收起后不留竖轨，把手贴工作区边缘
        const cols = Array.isArray(tabContent) ? tabContent : [tabContent]
        const navEl = cols[0]
        const backdrop = cols[1]
        const listCol = cols[2]
        const extraCols = cols.slice(3)
        if (navEl && navEl.style) {
          navEl.style.width = paneWidthPx('left') + 'px'
          navEl.style.flexBasis = paneWidthPx('left') + 'px'
        }
        const rightPane = awDock
          ? renderAssistantV2DockPane()
          : rightOpen
            ? h('div', { class: 'wd-lib-right wd-pane-right', style: { width: paneWidthPx('right') + 'px', flexBasis: paneWidthPx('right') + 'px' } },
                (renderPaneHeader({
                  title: rightLabel, className: 'wd-lib-right-head',
                  // 笔记 / 对话详情打开时，栏头标题本身就是返回列表的按钮（不再另设返回箭头）；文献批注右栏常驻清单
                  onTitleClick: (!onRefs && S.ui.libDetail) ? () => { void closeLibDetail() } : null,
                  titleTitle: (!onRefs && S.ui.libDetail) ? (tr('lib.library.back') + rightLabel + tr('lib.library.list')) : (onRefs ? tr('lib.library.referenceAnnotationsPickReferenceMiddle') : rightLabel),
                  actions: detailHeadHost,
                })),
                onRefs ? refsAnnoBody : (detail || detailEmpty),
              )
            : null
        // 宽屏：栏开着就骑分隔条、收起就贴边；窄窗下分隔条被 CSS 隐藏（左栏改抽屉），把手一律贴边
        const narrow = !!(rootEl && rootEl.getAttribute && rootEl.getAttribute('data-narrow'))
        bodyChildren = [
          navEl,
          backdrop,
          (!narrow && !navCollapsed) ? renderPaneSplitter('left') : libLeftPaneEdge(narrow),
          listCol,
          ...extraCols,
          awDock ? renderPaneSplitter('ai') : ((!narrow && rightOpen) ? renderPaneSplitter('right') : libRightPaneEdge(narrow)),
          rightPane,
        ]
      }
      // 顶部不再有水平页签行：三类导航在左栏顶部（.wd-lib-cats），笔记导入在笔记清单栏头，① 与 ②③④ 第一行对齐
      return h('div', { class: 'wd-lib-body' + ((awDock || (rightOpen && (onRefs || detail || detailEmpty))) ? ' has-detail' : '') + (board ? ' board' : '') + ((notesList || onRefs || onChats) ? ' notes3' : '') + (navCollapsed ? ' nav-collapsed' : '') + (!rightOpen ? ' right-collapsed' : '') },
        bodyChildren,
      )
    }

    /* ── 素材页左栏公共骨架：三类导航（取代顶部水平页签）+ 可滚动筛选区 ── */

    /** 左栏栏头（与 ②③④ 同款）：标题「素材」；左栏开关移到中间清单栏头左端。 */
    function libNavHead() {
      return renderPaneHeader({ title: tr('nav.stepMaterials'), className: 'wd-note-nav-head-u' })
    }

    /** 左栏三类导航：我的笔记 / 文献批注 / AI 对话（图标 + 名称 + 计数）；长说明不做 title（避免悬停盖住导航），计数与列表同口径。 */
    function libCategoryNav() {
      const notePool = authorNotes()
      const ws = (libChatsEnabled() && libChatsWorkspace()) ? libChatsWorkspace() : null
      const defs = [
        ['notes', tr('lib.library.tabMyNotes'), notePool.length, 'note'],
        ['refs', tr('lib.material.tabRefAnno'), (S.data.refs || []).length, 'book'],
        ['chats', tr('lib.library.tabAiChats'), ws ? assistantVisibleSessions(ws).length : 0, 'spark'],
      ]
      return h('div', { class: 'wd-lib-cats', role: 'tablist', 'aria-label': tr('lib.library.materialCategoriesNotesAnnotationsChats'), 'aria-orientation': 'vertical' },
        defs.map(([key, label, count, icon]) => h('button', {
          class: 'wd-note-nav-item wd-lib-cat wd-lib-cat-' + key + (S.ui.libTab === key ? ' active' : ''),
          type: 'button', role: 'tab', dataset: { libCat: key },
          'aria-selected': String(S.ui.libTab === key),
          onClick: () => switchLibTab(key),
        }, ic(icon, 14), h('span', { class: 'wd-note-nav-label' }, label), h('span', { class: 'wd-note-nav-n' }, String(count))))
      )
    }

    /** 把「栏头 + 三类导航 + 筛选区」装进左栏，并保留筛选区滚动位置。 */
    function setLibNavContent(navEl, sections) {
      const prev = navEl.querySelector ? navEl.querySelector('.wd-note-nav-scroll') : null
      const top = prev ? prev.scrollTop : 0
      navEl.innerHTML = ''
      const scroller = h('div', { class: 'wd-note-nav-scroll wd-scroll' }, sections)
      appendChildren(navEl, [libNavHead(), libCategoryNav(), scroller])
      scroller.scrollTop = top
    }

    /* ── 列表栏头「筛选」浮层（文献类型 / 主题标签多选）：挂在 body 上，点外部 / Esc / 再点按钮 / 重渲染关闭 ── */

    function libFilterPopOutside(e) {
      if (!S.transient.libFilterPopEl) return
      const t = e && e.target
      if (S.transient.libFilterPopEl.contains(t) || (S.transient.libFilterPopAnchor && S.transient.libFilterPopAnchor.contains(t))) return
      closeLibFilterPop()
    }

    /** Esc 关闭筛选浮层（注释与无障碍提示都承诺 Esc 可关；它与菜单监听分开，浮层单独打开时也能关）。 */
    function libFilterPopKey(e) {
      if (!e || e.key !== 'Escape') return
      if (!S.transient.libFilterPopEl) return
      if (e.preventDefault) e.preventDefault()
      const anchor = S.transient.libFilterPopAnchor
      closeLibFilterPop()
      if (anchor && typeof anchor.focus === 'function') { try { anchor.focus({ preventScroll: true }) } catch { /* ignore */ } }
    }

    function closeLibFilterPop() {
      if (S.transient.libFilterPopEl) { try { S.transient.libFilterPopEl.remove() } catch { /* ignore */ } }
      S.transient.libFilterPopEl = null
      if (S.transient.libFilterPopAnchor) { try { S.transient.libFilterPopAnchor.setAttribute('aria-expanded', 'false') } catch { /* ignore */ } }
      S.transient.libFilterPopAnchor = null
      if (typeof document !== 'undefined') {
        document.removeEventListener('mousedown', libFilterPopOutside, true)
        document.removeEventListener('keydown', libFilterPopKey, true)
      }
    }

    function openLibFilterPop(anchor, renderBody, opts) {
      const o = opts || {}
      const popTitle = o.title || tr('lib.library.filterReferences')
      const popLabel = o.ariaLabel || popTitle
      const same = !!(S.transient.libFilterPopEl && S.transient.libFilterPopAnchor === anchor)
      closeLibFilterPop()
      if (same) return false
      S.transient.libFilterPopAnchor = anchor || null
      const body = h('div', { class: 'wd-filter-pop-body' })
      // 页脚（已选 N 项 / 清除类型与标签）固定在浮层底部，不随标签列表滚动
      const foot = h('div', { class: 'wd-filter-pop-foot' })
      const pop = h('div', { class: 'wd-filter-pop', role: 'dialog', 'aria-label': popLabel },
        h('div', { class: 'wd-filter-pop-head' },
          h('span', { class: 'wd-filter-pop-title' }, popTitle),
          h('button', { class: 'wd-iconbtn', type: 'button', title: tr('modal.close'), 'aria-label': tr('lib.library.closeFilter'), onClick: () => closeLibFilterPop() }, ic('close', 12)),
        ),
        body,
        foot,
      )
      S.transient.libFilterPopEl = pop
      const refresh = () => {
        if (!S.transient.libFilterPopEl) return
        body.innerHTML = ''
        try { foot.innerHTML = ''; renderBody(body, refresh, foot) } catch (err) { body.appendChild(h('div', { class: 'wd-faint' }, String((err && err.message) || err))) }
      }
      refresh()
      document.body.appendChild(pop)
      if (anchor) anchor.setAttribute('aria-expanded', 'true')
      // 定位：筛选按钮正下方右对齐，不超出视口；下方放不下时翻到按钮上方
      try {
        const r = anchor.getBoundingClientRect()
        const pw = pop.offsetWidth || 280
        const ph = pop.offsetHeight || 220
        let left = Math.min(r.right - pw, (window.innerWidth || 1200) - pw - 8)
        left = Math.max(8, left)
        let top = r.bottom + 6
        if (top + ph > (window.innerHeight || 800) - 8) top = Math.max(8, r.top - ph - 6)
        pop.style.left = left + 'px'
        pop.style.top = top + 'px'
      } catch { /* ignore */ }
      document.addEventListener('mousedown', libFilterPopOutside, true)
      document.addEventListener('keydown', libFilterPopKey, true)
      return true
    }

    function libSelect(options, value, title, onChange) {
      const sel = h('select', { class: 'wd-select wd-select-sm', title }, options.map(([v, label]) => h('option', { value: v }, label)))
      sel.value = value
      sel.addEventListener('change', () => onChange(sel.value))
      return sel
    }

    /** 批量操作条：只在有选中项时出现；内联在清单顶部（不再悬浮遮挡列表），动作图标优先，低频动作收进「⋯」菜单。 */
    function buildBatchBar(kind, rebuild) {
      const sel = kind === 'note' ? S.transient.noteSel : S.transient.fileSel
      if (!sel.size) return null
      const poolCount = kind === 'note' ? [...sel].filter(id => noteHasSourcePool(S.data.notes.find(n => n.id === id))).length : 0
      const moreShown = kind === 'note' && S.transient.noteShownIds.length > sel.size
      const picked = kind === 'note' ? [...sel].map(id => (S.data.notes || []).find(n => n.id === id)).filter(Boolean) : []
      const inboxN = picked.filter(noteInInbox).length
      const moreItems = []
      if (moreShown) moreItems.push({ label: (tr('lib.library.selectAllShown', { v: (S.transient.noteShownIds.length) })), icon: 'check', onClick: () => { for (const id of S.transient.noteShownIds) sel.add(id); rebuild() } })
      if (kind === 'note') moreItems.push({ label: tr('lib.material.returnUnimported'), icon: 'up', disabled: !poolCount, onClick: () => batchReturnToPool() })
      moreItems.push({ divider: true })
      moreItems.push({ label: (kind === 'note' ? tr('lib.library.deleteSelectedNotes') : tr('lib.library.deleteSelectedFiles')), icon: 'trash', onClick: () => batchDeleteMaterials(kind) })
      return h('div', { class: 'wd-batchbar', role: 'group', 'aria-label': (kind === 'note' ? tr('lib.library.selectedNotesAria', { n: sel.size }) : tr('lib.library.selectedFilesAria', { n: sel.size })) },
        h('span', { class: 'wd-batch-count' }, (tr('lib.material.selected2', { size: (sel.size) }))),
        h('button', { class: 'wd-btn wd-btn-sm wd-batch-ico', type: 'button', title: tr('lib.library.sendSectionsLinkSelectedItems'), 'aria-label': tr('lib.library.sendSection'), onClick: () => openSendToChapterModal(kind) }, ic('link', 13)),
        kind === 'note' ? h('button', { class: 'wd-btn wd-btn-sm wd-batch-ico', type: 'button', title: tr('lib.library.tagAddReplaceTopicTags'), 'aria-label': tr('lib.library.tag'), onClick: () => batchEditNoteTags() }, ic('tag', 13)) : null,
        kind === 'note' ? h('button', {
          class: 'wd-btn wd-btn-sm wd-batch-ico', type: 'button', disabled: !picked.length,
          title: (inboxN ? (tr('lib.library.markSelectedOrganizedTip', { n: inboxN })) : (tr('lib.library.moveInboxSelectedNotesAre'))),
          'aria-label': inboxN ? tr('lib.library.markAsProcessed') : tr('lib.library.moveBackInbox'),
          onClick: () => batchSetNotesProcessed(picked.filter(n => inboxN ? noteInInbox(n) : !noteInInbox(n)), inboxN > 0),
        }, ic('check', 13)) : null,
        h('button', { class: 'wd-btn wd-btn-sm wd-batch-ico', type: 'button', title: tr('lib.library.moreBulkActionsSelectAll'), 'aria-label': tr('lib.library.moreBulkActions'), 'aria-haspopup': 'menu', onClick: e => { e.stopPropagation(); openMenu(e.currentTarget, moreItems, 'left') } }, ic('more', 13)),
        h('span', { class: 'grow' }),
        h('button', { class: 'wd-btn wd-btn-sm wd-batch-ico', type: 'button', title: kind === 'note' ? tr('lib.library.cancelSelectionExitSelectionMode') : tr('lib.library.cancelSelection'), 'aria-label': tr('lib.library.cancelSelection'), onClick: () => { sel.clear(); if (kind === 'note') S.transient.noteSelectMode = false; rebuild() } }, ic('close', 12)),
      )
    }

    /* —— 笔记 —— */

    /** 颜色筛选 / 分组用的键：hex，或 'none'（无颜色）。 */
    function noteColorKeyOf(n) {
      return noteColorOf(n) || 'none'
    }

    const NOTE_TYPE_DEFS = [
      ['zotero-note', 'lib.noteSource.zoteroNote'],
      ['file', 'lib.noteSource.file'],
      ['image', 'lib.noteSource.imageNote'],
      ['ai-chat', 'lib.noteSource.aiChat'],
      ['local', 'lib.noteSource.localNote'],
    ]

    function noteTypeKeyOf(n) {
      if (!n) return 'local'
      if (n.kind === 'file-block') return 'file'
      if (n.kind === 'image-note') return 'image'
      if (n.kind === 'zotero-note') return n.kind
      if (n.kind === 'ai-chat') return 'ai-chat'
      return 'local'
    }

    function noteTypeLabelOf(key) {
      const hit = NOTE_TYPE_DEFS.find(x => x[0] === key)
      return hit ? tr(hit[1]) : tr('lib.noteSource.localNote')
    }

    /** 笔记所属文献 key：有 Zotero 条目 key 才计入「文献」筛选；本地笔记 / 对话摘录等返回 ''。 */
    function noteLitKeyOf(n) {
      const k = n && n.source && n.source.itemKey
      return k ? String(k) : ''
    }

    /** 文献筛选显示名：与行内来源短名同口径（shortTitle 优先，缺省回落完整 title / 条目 key）。 */
    function noteLitLabelOf(key) {
      const ref = (S.data.refs || []).find(r => r && r.key === key)
      return (ref && (ref.shortTitle || ref.title)) || tr('lib.material.itemKeyLabel', { key })
    }

    /** 文献筛选悬停完整名（短名与全名不同时用完整 title）。 */
    function noteLitTitleOf(key) {
      const ref = (S.data.refs || []).find(r => r && r.key === key)
      return (ref && (ref.title || ref.shortTitle)) || tr('lib.material.itemKeyLabel', { key })
    }

    /** 把笔记按所属文献归并成筛选条目：{ key, label, title, count }，按笔记数降序、同名按标题序。 */
    function noteLitItems(notes) {
      const map = new Map()
      for (const n of (notes || [])) {
        const k = noteLitKeyOf(n)
        if (!k) continue
        map.set(k, (map.get(k) || 0) + 1)
      }
      return [...map].map(([key, count]) => ({ key, count, label: noteLitLabelOf(key), title: noteLitTitleOf(key) }))
        .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'zh'))
    }

    /* —— 整理状态：收件箱 / 已整理 —— */

    /** 是否在「收件箱」（尚未标为已整理）：processedAt 为空 / 缺省即收件箱。 */
    function noteInInbox(n) {
      if (!n) return true
      const v = n.processedAt
      return !(typeof v === 'string' && v.trim())
    }

    /** 标为已整理 / 移回收件箱：走现有 PUT /notes/:nid 写 processedAt，并同步本地摘要缓存。 */
    async function setNoteProcessed(noteId, processed) {
      const pid = S.data.project && S.data.project.id
      if (!pid || !noteId) return null
      const now = new Date().toISOString()
      const r = await updateNoteProcessedRequest(pid, noteId, processed ? now : null)
      if (!S.data.project || S.data.project.id !== pid) return null
      const stamp = processed ? ((r && r.note && r.note.processedAt) || now) : null
      const local = (S.data.notes || []).find(n => n.id === noteId)
      const cached = S.cache.noteFull && S.cache.noteFull[noteId]
      if (r && r.note) {
        // 服务端写 processedAt 也会推进 updatedAt：用回包整体替换摘要（含 updatedAt），并同步详情里的并发基线
        replaceNoteSummary(noteId, r.note)
        if (cached && typeof cached === 'object') S.cache.noteFull[noteId] = { ...cached, ...r.note }
      } else if (local) {
        local.processedAt = stamp
        if (cached && typeof cached === 'object') cached.processedAt = stamp
      }
      return r && r.note
    }

    /* —— 筛选：视图（全部 / 收件箱 / 已整理）+ 可叠加筛选（主题标签 AND / 章节归属 / 来源 OR / 颜色）+ 搜索 —— */

    function noteFilterCount() {
      let n = (Array.isArray(S.ui.noteTagFilters) ? S.ui.noteTagFilters.length : 0) + (Array.isArray(S.ui.noteSourceFilters) ? S.ui.noteSourceFilters.length : 0)
      if (S.ui.noteKindFilter && S.ui.noteKindFilter !== 'all') n++
      if (S.ui.noteLitFilter) n++
      if (S.ui.noteChapterFilter) n++
      if (S.ui.noteColorFilter) n++
      return n
    }

    function noteHasPrimaryFilter() {
      return S.ui.noteScope !== 'all' || noteFilterCount() > 0
    }

    function resetNoteFilters() {
      S.ui.noteScope = 'all'
      S.ui.noteKindFilter = 'all'
      S.ui.noteTagFilters = []
      S.ui.noteSourceFilters = []
      S.ui.noteLitFilter = ''
      S.ui.noteChapterFilter = ''
      S.ui.noteColorFilter = ''
      S.transient.noteLitQuery = ''
    }

    function setNoteScope(scope) {
      S.ui.noteScope = ['all', 'inbox', 'processed'].includes(scope) ? scope : 'all'
    }

    function toggleNoteTagFilter(tag) {
      const arr = Array.isArray(S.ui.noteTagFilters) ? S.ui.noteTagFilters : (S.ui.noteTagFilters = [])
      if (tag === '__none__') { S.ui.noteTagFilters = arr.includes('__none__') ? [] : ['__none__']; return }
      S.ui.noteTagFilters = arr.includes(tag) ? arr.filter(x => x !== tag) : arr.filter(x => x !== '__none__').concat(tag)
    }

    function toggleNoteSourceFilter(src) {
      const arr = Array.isArray(S.ui.noteSourceFilters) ? S.ui.noteSourceFilters : (S.ui.noteSourceFilters = [])
      S.ui.noteSourceFilters = arr.includes(src) ? arr.filter(x => x !== src) : arr.concat(src)
    }

    function toggleNoteLitFilter(key) { S.ui.noteLitFilter = S.ui.noteLitFilter === key ? '' : key }

    function setNoteChapterFilter(value) { S.ui.noteChapterFilter = value || '' }

    function toggleNoteColorFilter(key) { S.ui.noteColorFilter = S.ui.noteColorFilter === key ? '' : key }

    function noteSearchPasses(n, q) {
      if (!q) return true
      const hits = S.transient.noteSearchHits
      if (hits && hits.q === q) return hits.ids.includes(n.id)
      return `${n.title || ''} ${notePlainText(noteText(n))} ${(n.tags || []).join(' ')}`.toLowerCase().includes(q)
    }

    /** ② 大纲右栏沿用类型 / 颜色 / 文献 / 搜索，不继承 ① 的视图 / 标签 / 章节 / 来源筛选。 */
    function notePassesBoardFilter(n, q) {
      if (S.ui.noteLitFilter && noteLitKeyOf(n) !== S.ui.noteLitFilter) return false
      const k = S.ui.noteKindFilter
      if (k === 'zotero-note' && n.kind !== 'zotero-note') return false
      if (k === 'file' && n.kind !== 'file-block') return false
      if (k === 'image' && n.kind !== 'image-note') return false
      if (k === 'ai-chat' && n.kind !== 'ai-chat') return false
      if (k === 'local' && (n.kind === 'zotero-note' || n.kind === 'zotero-annotation' || n.kind === 'zotero-annotations' || n.kind === 'file-block' || n.kind === 'image-note' || n.kind === 'ai-chat')) return false
      const cf = S.ui.noteColorFilter
      if (cf && noteColorKeyOf(n) !== cf) return false
      return noteSearchPasses(n, q)
    }

    /** ① 笔记清单筛选：视图 + 叠加筛选（组间 AND：来源任一 / 标签全含）+ 搜索。 */
    function notePassesFilter(n, q) {
      if (S.ui.noteScope === 'inbox' && !noteInInbox(n)) return false
      if (S.ui.noteScope === 'processed' && noteInInbox(n)) return false
      const cf = S.ui.noteColorFilter
      if (cf && noteColorKeyOf(n) !== cf) return false
      const kf = S.ui.noteKindFilter
      if (kf && kf !== 'all' && noteTypeKeyOf(n) !== kf) return false
      const sources = Array.isArray(S.ui.noteSourceFilters) ? S.ui.noteSourceFilters : []
      if (sources.length && !sources.includes(noteTypeKeyOf(n))) return false
      if (S.ui.noteLitFilter && noteLitKeyOf(n) !== S.ui.noteLitFilter) return false
      const tfs = Array.isArray(S.ui.noteTagFilters) ? S.ui.noteTagFilters : []
      const tags = Array.isArray(n.tags) ? n.tags : []
      for (const tf of tfs) {
        if (tf === '__none__') { if (tags.length) return false }
        else if (!tags.includes(tf)) return false
      }
      const chf = S.ui.noteChapterFilter
      if (chf === '__none__') { if (usageOf('note', n.id).length) return false }
      else if (chf) { if (!usageOf('note', n.id).some(x => x.node.id === chf)) return false }
      return noteSearchPasses(n, q)
    }

    /** 关闭窄窗口下的左栏抽屉（选完分类或打开笔记后调用），不改变宽屏偏好。 */
    function closeNoteNavDrawer() {
      if (!rootEl) return
      const opens = rootEl.querySelectorAll('.wd-lib-body.notes3.nav-drawer-open')
      for (const b of opens) {
        b.classList.remove('nav-drawer-open')
        setLibNavEdgeOpen(b.querySelector('.wd-pane-edge.is-left'), false)
      }
    }

    /** 窄窗抽屉的开合状态只活在 DOM 上（不写偏好）：同步左把手的 aria 与 chevron 方向。 */
    function setLibNavEdgeOpen(btn, open) {
      if (!btn) return
      btn.setAttribute('aria-expanded', String(open))
      btn.classList.toggle('is-open', open)
      btn.classList.toggle('is-closed', !open)
      const ico = btn.querySelector('.wd-ic')
      if (ico) ico.innerHTML = ICONS[open ? 'left' : 'right'] || ''
    }

    /** 素材页左把手（窄窗开关抽屉、宽屏走 togglePane）——四个页签共用这一套逻辑。 */
    function toggleLibNavControl(btn) {
      const bodyEl = btn && btn.closest ? btn.closest('.wd-lib-body') : null
      const root = btn && btn.closest ? btn.closest('.wd-root') : rootEl
      const narrow = !!(root && root.getAttribute && root.getAttribute('data-narrow'))
      if (narrow) {
        const open = !!(bodyEl && !bodyEl.classList.contains('nav-drawer-open'))
        if (bodyEl) bodyEl.classList.toggle('nav-drawer-open', open)
        setLibNavEdgeOpen(btn, open)
        return
      }
      togglePane('left')
    }

    /** ① 素材左边界把手：宽屏走 togglePane；窄窗开合左栏抽屉，把手状态跟着抽屉走。 */
    function libLeftPaneEdge(narrow) {
      return renderPaneEdge('left', {
        open: narrow ? false : S.ui.leftOpen !== false,
        name: tr('lib.library.materials'),
        onClick: e => toggleLibNavControl(e.currentTarget),
      })
    }

    /** ① 素材右边界把手：与 ②③④ 一致，开合右栏（详情 / 空态）。 */
    function libRightPaneEdge() {
      return renderPaneEdge('right', { open: S.ui.rightOpen !== false })
    }

    function sortedNotes(list) {
      const arr = [...list]
      // 按「标题」排序用清单实际显示的主行（清洗后的标题 / 正文首句），别让 AI 回答、Zotero 自动标题按原始机器标题乱序
      const leadOf = n => {
        try { return noteCardLead(n, 90) } catch { return String((n && n.title) || '') }
      }
      if (S.ui.noteSort === 'title') arr.sort((a, b) => leadOf(a).localeCompare(leadOf(b), 'zh'))
      else if (S.ui.noteSort === 'page') arr.sort((a, b) => ((Number(a.source && a.source.page) || 0) - (Number(b.source && b.source.page) || 0)) || leadOf(a).localeCompare(leadOf(b), 'zh'))
      else arr.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))
      return arr
    }

    /** 颜色筛选条（① 笔记清单与 ② 大纲右栏共用）。onPick：选完颜色后重绘列表。 */
    function noteColorBar(host, onPick) {
      host.innerHTML = ''
      const counts = new Map()
      for (const n of (authorNotes())) {
        const key = noteColorKeyOf(n)
        counts.set(key, (counts.get(key) || 0) + 1)
      }
      if (counts.size < 2) return
      const cur = S.ui.noteColorFilter
      host.appendChild(h('div', { class: 'wd-colorbar' },
        h('button', { class: 'wd-colorpick' + (cur ? '' : ' on'), title: tr('lib.library.allColors'), onClick: () => { S.ui.noteColorFilter = ''; onPick() } }, tr('lib.material.all')),
        [...counts].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]))).map(([key, n]) => h('button', {
          class: 'wd-colorpick' + (cur === key ? ' on' : ''),
          title: (tr('lib.library.itemsClickFilterThisColor', { key: (colorLabel(key === 'none' ? '' : key)), n: (n) })),
          onClick: () => { S.ui.noteColorFilter = cur === key ? '' : key; onPick() },
        }, colorSwatch(key === 'none' ? '' : key, 11), h('span', { class: 'wd-colorpick-n' }, String(n)))),
      ))
    }

    /** ① 笔记左栏：视图（全部 / 收件箱 / 已整理） + 可叠加筛选（主题标签 / 章节归属 / 来源 / 颜色）。 */

    /** 素材 / 文献左栏的筛选芯片条：两边结构相同，按选项保留笔记 dataset 与文献空态隐藏的差异。 */
    function paintFilterChips(host, chips, onRemove, opts = {}) {
      host.innerHTML = ''
      if (opts.toggleDisplay) host.style.display = chips.length ? '' : 'none'
      for (const c of chips) {
        host.appendChild(h('button', {
          class: 'wd-chip wd-note-chip',
          type: 'button',
          ...(opts.noteChip ? { dataset: { noteChip: c.key || c.label } } : {}),
          title: (((c.title ? c.title + ' · ' : '')) + tr('lib.library.clickRemove')),
          onClick: () => { c.clear(); onRemove() },
        }, c.label, h('span', { class: 'wd-note-chip-x', 'aria-hidden': 'true' }, ' ×')))
      }
    }

    /** ① 笔记清单「排序」弹窗：只放排序（范围 / 来源 / 标签 / 颜色在左栏筛选区与栏头分段页签），点选即时重排并刷新浮层。 */
    function renderNoteListFilterPop(box, refresh, foot) {
      const sortNow = S.ui.noteSort || 'updated'
      const opts = [['updated', 'lib.library.recentlyUpdated'], ['title', 'lib.zotero.changeTitle'], ['page', 'lib.zotero.changePage']]
      box.appendChild(paneFilterSec(tr('lib.material.sort'), opts.map(([val, key]) => paneFilterChip({
        label: tr(key), on: sortNow === val, dataset: { noteListSort: val },
        onClick: () => {
          if ((S.ui.noteSort || 'updated') === val) return
          S.ui.noteSort = val
          if (S.transient.libListRefresh) S.transient.libListRefresh()
          refresh()
        },
      }))))
      const active = sortNow !== 'updated' ? 1 : 0
      paneFilterFoot(foot, {
        text: active ? tr('lib.material.selected', { n: active }) : '',
        resetDisabled: !active, resetDataset: { noteListFilterClear: '1' },
        onReset: () => {
          S.ui.noteSort = 'updated'
          if (S.transient.libListRefresh) S.transient.libListRefresh()
          refresh()
        },
      })
    }

    /** 中栏顶部的未保存草稿行：新建笔记（含刚选的模板）落库前也能看到它，避免以为没新建成功或静默丢弃。 */
    function noteDraftRow() {
      const st = S.transient.libDetailState
      if (!st || st.kind !== 'note' || !st.isNew) return null
      const tpl = noteTemplateOf(st.templateKey)
      const title = String(st.title || '').trim() || (tpl && tpl.key !== 'blank' ? tr('lib.library.draft', { label: (tpl.label) }) : tr('lib.note.untitledNote'))
      const preview = String(st.content || '').replace(/\s+/g, ' ').trim().slice(0, 90)
      return h('div', pressableProps({
        class: 'wd-listitem wd-li-sel wd-note-draft-row active', dataset: { noteDraft: '1' },
        title: tr('lib.library.newNoteIsNotSaved'),
        onClick: () => { void openLibDetail('note', null); setTimeout(() => { try { focusLibDetailNote(true) } catch { /* ignore */ } }, 0) },
      }),
        h('div', { class: 'wd-li-main' },
          h('div', { class: 'wd-li-head' }, h('div', { class: 't' }, title)),
          preview ? h('div', { class: 'x wd-note-preview' }, preview) : null,
          h('div', { class: 's wd-note-meta' },
            h('span', { class: 'wd-note-flag is-draft' }, tr('lib.library.unsavedDraft')),
            h('span', { class: 'wd-note-source' }, (tpl && tpl.key !== 'blank' ? (tr('lib.library.templateNotSavedNotebookYet', { label: (tpl.label) })) : (tr('lib.library.autosavesOnceYouType')))),
          ),
        ),
      )
    }
