    /* ───────────────────────── render: library mode (notes / annos / refs / files) ───────────────────────── */


    function renderLibrary() {
      // 整页重渲染（切类别 / 刷新区域）时，挂载在 body 上的筛选浮层随旧锚点一并关闭，避免悬空
      closeLibFilterPop()
      return h('div', { class: 'wd-lib', 'data-region': 'lib' }, buildLibraryInner())
    }

    function buildLibraryInner() {
      // 旧偏好 / 旧状态里的 libTab='files'（已下线的「资料」页签）统一回落到笔记页。
      if (!['notes', 'annos', 'refs', 'chats'].includes(S.ui.libTab)) S.ui.libTab = 'notes'
      // ① 素材分四类：笔记（写作者输出）| 批注（Zotero 原始阅读痕迹）| 文献（Zotero 文献池）| 对话（助手会话记录）。
      // 项目内部附件（正文插图 / 图片笔记的原图）仍存于 files/，不再作为对外的「资料」素材类别露出。
      const board = S.ui.libTab === 'notes' && S.ui.noteView === 'board'
      const onAnnos = S.ui.libTab === 'annos'
      const onRefs = S.ui.libTab === 'refs'
      const onChats = S.ui.libTab === 'chats'
      const notesList = (S.ui.libTab === 'notes' && !board) || onAnnos
      const rightLabel = onChats ? '对话' : onRefs ? '文献' : onAnnos ? '批注' : '笔记'
      const detailHeadHost = !board && S.ui.libDetail && S.ui.libDetail.kind !== 'chat' ? libDetailHeadHost(S.ui.libDetail) : null
      const detail = !board && S.ui.libDetail ? renderLibDetail({ headHost: detailHeadHost, backLabel: rightLabel, onBack: () => { void closeLibDetail() } }) : null
      const detailEmpty = !board && !S.ui.libDetail
        ? (onChats ? renderChatDetailEmpty() : onRefs ? renderRefDetailEmpty() : onAnnos ? renderAnnoDetailEmpty() : renderNoteDetailEmpty())
        : null
      // 批次 12：素材页四个页签左栏统一由同一份状态驱动（旧字段 noteNavOpen / refNavOpen 仅保留兼容）
      const leftOpen = S.ui.leftOpen !== false && S.ui.noteNavOpen !== false && S.ui.refNavOpen !== false
      S.ui.leftOpen = leftOpen; S.ui.noteNavOpen = leftOpen; S.ui.refNavOpen = leftOpen
      const navCollapsed = !leftOpen
      const rightOpen = S.ui.rightOpen !== false
      const awDock = assistantV2DockedRail()
      const tabContent = board ? renderNotesTab() : (onChats ? renderChatsTab() : onRefs ? renderRefsTab() : onAnnos ? renderAnnotationsTab() : renderNotesTab())
      let bodyChildren
      if (board) {
        bodyChildren = [tabContent]
      } else {
        // #9 统一三栏壳：分类目录（左）｜清单（中）｜详情（右），栏头 / 竖轨 / 分隔条 / 收起行为与 ②③④ 同构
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
                renderPaneHeader({
                  title: rightLabel, className: 'wd-lib-right-head',
                  // 详情打开时，栏头标题「笔记 / 批注 / 文献 / 对话」本身就是返回列表的按钮（不再另设返回箭头）
                  onTitleClick: S.ui.libDetail ? () => { void closeLibDetail() } : null,
                  titleTitle: S.ui.libDetail ? ('返回' + rightLabel + '列表') : rightLabel,
                  actions: detailHeadHost,
                  onClose: () => togglePane('right'), closeTitle: '收起右栏面板', side: 'right', closeKey: 'lib-right',
                }),
                detail || detailEmpty,
              )
            : null
        bodyChildren = [
          navEl,
          backdrop,
          renderLibCategoryRail(),
          navCollapsed ? null : renderPaneSplitter('left'),
          listCol,
          ...extraCols,
          awDock ? renderPaneSplitter('ai') : (rightOpen ? renderPaneSplitter('right') : null),
          rightPane || renderRail('right', rightLabel),
        ]
      }
      // 顶部不再有水平页签行：四类导航在左栏顶部（.wd-lib-cats），导入在左栏底部（.wd-lib-import-foot），① 与 ②③④ 第一行对齐
      return h('div', { class: 'wd-lib-body' + ((awDock || (rightOpen && (detail || detailEmpty))) ? ' has-detail' : '') + (board ? ' board' : '') + ((notesList || onRefs || onChats) ? ' notes3' : '') + (navCollapsed ? ' nav-collapsed' : '') + (!rightOpen ? ' right-collapsed' : '') },
        bodyChildren,
      )
    }

    /* ── 素材页左栏公共骨架：四类导航（取代顶部水平页签）+ 可滚动筛选区 + 底部唯一「＋ 导入」 ── */

    /** 左栏栏头（与 ②③④ 同款）：标题「素材」+ 收起按钮。 */
    function libNavHead() {
      return renderPaneHeader({
        title: '素材', className: 'wd-note-nav-head-u', side: 'left',
        onClose: () => closeOrCollapseLibNav(), closeTitle: '收起素材导航', closeClass: 'wd-note-nav-close', closeKey: 'lib-left',
      })
    }

    /** 左栏四类导航：笔记 / 批注 / 文献 / 对话（图标 + 名称 + 计数）。 */
    function libCategoryNav() {
      const notePool = authorNotes()
      const annoPool = annotationNotes()
      const counts = inboxCounts()
      const defs = [
        ['notes', '笔记', notePool.length, 'note', `全部笔记 ${notePool.length} 条（收件箱 ${counts.inbox} · 已整理 ${counts.processed} · 已挂章节 ${counts.linked}）`],
        ['annos', '批注', annoPool.length, 'comment', `批注：Zotero 原始阅读痕迹 ${annoPool.length} 条；转为笔记后写判断。`],
        ['refs', '文献', (S.data.refs || []).length, 'book', '项目文献池：同步、引用范围、检查与导出。'],
        ['chats', '对话', (libChatsEnabled() && libChatsWorkspace()) ? (libChatsWorkspace().sessions || []).length : 0, 'spark', '与 AI 的对话记录；可继续对话或存为笔记，不作引用证据。'],
      ]
      return h('div', { class: 'wd-lib-cats', role: 'tablist', 'aria-label': '素材类别：笔记 / 批注 / 文献 / 对话', 'aria-orientation': 'vertical' },
        defs.map(([key, label, count, icon, tip]) => h('button', {
          class: 'wd-note-nav-item wd-lib-cat wd-lib-cat-' + key + (S.ui.libTab === key ? ' active' : ''),
          type: 'button', role: 'tab', dataset: { libCat: key },
          'aria-selected': String(S.ui.libTab === key),
          title: tip,
          onClick: () => switchLibTab(key),
        }, ic(icon, 14), h('span', { class: 'wd-note-nav-label' }, label), h('span', { class: 'wd-note-nav-n' }, String(count))))
      )
    }

    /** 左栏底部固定：全素材唯一的导入入口（导入产物都是笔记 → 自动落到「笔记 · 收件箱」）。 */
    function libImportFoot() {
      const archived = projectIsArchived()
      return h('div', { class: 'wd-lib-import-foot' },
        h('button', {
          class: 'wd-btn wd-btn-sm wd-btn-primary wd-lib-import-btn', type: 'button', dataset: { importCenter: '1' },
          disabled: archived,
          title: archived ? '项目已归档，当前为只读；取消归档后才能导入' : '打开导入中心：从 Zotero 或本地文件导入（本地文件直接转为笔记）',
          'aria-haspopup': 'dialog',
          onClick: () => openImportCenter('zotero'),
        }, ic('plus', 13), '导入'),
      )
    }

    /** 把「栏头 + 四类导航 + 筛选区 + 底部导入」装进左栏，并保留筛选区滚动位置。 */
    function setLibNavContent(navEl, sections) {
      const prev = navEl.querySelector ? navEl.querySelector('.wd-note-nav-scroll') : null
      const top = prev ? prev.scrollTop : 0
      navEl.innerHTML = ''
      const scroller = h('div', { class: 'wd-note-nav-scroll wd-scroll' }, sections)
      appendChildren(navEl, [libNavHead(), libCategoryNav(), scroller, libImportFoot()])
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

    function openLibFilterPop(anchor, renderBody) {
      const same = !!(S.transient.libFilterPopEl && S.transient.libFilterPopAnchor === anchor)
      closeLibFilterPop()
      if (same) return false
      S.transient.libFilterPopAnchor = anchor || null
      const body = h('div', { class: 'wd-filter-pop-body' })
      // 页脚（已选 N 项 / 清除类型与标签）固定在浮层底部，不随标签列表滚动
      const foot = h('div', { class: 'wd-filter-pop-foot' })
      const pop = h('div', { class: 'wd-filter-pop', role: 'dialog', 'aria-label': '筛选文献' },
        h('div', { class: 'wd-filter-pop-head' },
          h('span', { class: 'wd-filter-pop-title' }, '筛选文献'),
          h('button', { class: 'wd-iconbtn', type: 'button', title: '关闭', 'aria-label': '关闭筛选', onClick: () => closeLibFilterPop() }, ic('close', 12)),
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

    /** 左栏收起时的「类别轨」：四个类别图标（当前类别高亮）+ 底部 ＋（导入）。点非当前类别直接切换；点当前类别展开左栏。 */
    function renderLibCategoryRail() {
      const notePool = authorNotes()
      const annoPool = annotationNotes()
      const defs = [
        ['notes', '笔记', notePool.length, 'note'],
        ['annos', '批注', annoPool.length, 'comment'],
        ['refs', '文献', (S.data.refs || []).length, 'book'],
        ['chats', '对话', (libChatsEnabled() && libChatsWorkspace()) ? (libChatsWorkspace().sessions || []).length : 0, 'spark'],
      ]
      const catBtns = defs.map(([key, label, count, icon]) => {
        const on = S.ui.libTab === key
        return h('button', {
          class: 'wd-rail-cat' + (on ? ' active' : ''), type: 'button',
          dataset: { libCatRail: key },
          title: on ? `${label} ${count} · 点击展开素材导航` : `${label} ${count} · 切换并展开`,
          'aria-label': `${label} ${count}`, 'aria-current': on ? 'page' : null,
          onClick: () => {
            if (S.ui.libTab === key) { togglePane('left'); return }
            switchLibTab(key)
            // 批次 12：收起状态下点其它类别，直接切换并展开，避免「只剩图标点不开」的死路
            if (S.ui.leftOpen === false) togglePane('left')
          },
        }, ic(icon, 15))
      })
      const importBtn = h('button', { class: 'wd-rail-cat wd-rail-import', type: 'button', dataset: { importCenter: '1' }, disabled: projectIsArchived(), title: projectIsArchived() ? '项目已归档，当前为只读；取消归档后才能导入' : '导入：从 Zotero 或本地文件导入（转为笔记）', 'aria-label': '导入', onClick: () => openImportCenter('zotero') }, ic('plus', 15))
      // 复用全站统一的竖轨组件 renderRail：顶部箭头 + 竖排「素材」+ 四类快捷图标
      return renderRail('left', '素材', {
        className: 'wd-lib-cat-rail', name: '素材导航',
        icons: h('div', { class: 'wd-rail-cats' }, ...catBtns, h('span', { class: 'grow' }), importBtn),
      })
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
      const label = kind === 'note' ? '笔记' : '资料'
      const poolCount = kind === 'note' ? [...sel].filter(id => noteHasSourcePool(S.data.notes.find(n => n.id === id))).length : 0
      const mergeGroups = kind === 'note' ? mergeGroupsForSelection() : []
      const mergeCount = mergeGroups.length
      const moreShown = kind === 'note' && S.transient.noteShownIds.length > sel.size
      const picked = kind === 'note' ? [...sel].map(id => (S.data.notes || []).find(n => n.id === id)).filter(Boolean) : []
      const inboxN = picked.filter(noteInInbox).length
      const moreItems = []
      if (moreShown) moreItems.push({ label: `全选当前 ${S.transient.noteShownIds.length} 条`, icon: 'check', onClick: () => { for (const id of S.transient.noteShownIds) sel.add(id); rebuild() } })
      if (kind === 'note') moreItems.push({ label: mergeCount ? `合并同页（${mergeCount} 组）` : '合并同页', icon: 'merge', disabled: !mergeCount, onClick: () => batchMergeSamePage() })
      if (kind === 'note') moreItems.push({ label: '退回未导入', icon: 'up', disabled: !poolCount, onClick: () => batchReturnToPool() })
      moreItems.push({ divider: true })
      moreItems.push({ label: `删除所选${label}…`, icon: 'trash', onClick: () => batchDeleteMaterials(kind) })
      return h('div', { class: 'wd-batchbar', role: 'group', 'aria-label': `已选 ${sel.size} 条${label}` },
        h('span', { class: 'wd-batch-count' }, `已选 ${sel.size} 条`),
        h('button', { class: 'wd-btn wd-btn-sm wd-batch-ico', type: 'button', title: '发送到章节：把选中的项目关联到章节（可多选章节）', 'aria-label': '发送到章节', onClick: () => openSendToChapterModal(kind) }, ic('link', 13)),
        kind === 'note' ? h('button', { class: 'wd-btn wd-btn-sm wd-batch-ico', type: 'button', title: '打标签：给选中的笔记批量添加 / 替换主题标签', 'aria-label': '打标签', onClick: () => batchEditNoteTags() }, ic('tag', 13)) : null,
        kind === 'note' ? h('button', {
          class: 'wd-btn wd-btn-sm wd-batch-ico', type: 'button', disabled: !picked.length,
          title: inboxN ? `标为已整理：把选中的 ${inboxN} 条标为已整理（离开收件箱）` : '移回收件箱：选中的都已整理，点击移回收件箱',
          'aria-label': inboxN ? '标为已整理' : '移回收件箱',
          onClick: () => batchSetNotesProcessed(picked.filter(n => inboxN ? noteInInbox(n) : !noteInInbox(n)), inboxN > 0),
        }, ic('check', 13)) : null,
        h('button', { class: 'wd-btn wd-btn-sm wd-batch-ico', type: 'button', title: '更多批量操作：全选当前 / 合并同页 / 退回未导入 / 删除', 'aria-label': '更多批量操作', 'aria-haspopup': 'menu', onClick: e => { e.stopPropagation(); openMenu(e.currentTarget, moreItems, 'left') } }, ic('more', 13)),
        h('span', { class: 'grow' }),
        h('button', { class: 'wd-btn wd-btn-sm wd-batch-ico', type: 'button', title: kind === 'note' ? '取消选择并退出选择模式' : '取消选择', 'aria-label': '取消选择', onClick: () => { sel.clear(); if (kind === 'note') S.transient.noteSelectMode = false; rebuild() } }, ic('close', 12)),
      )
    }

    /* —— 笔记 —— */

    /** 颜色筛选 / 分组用的键：hex，或 'none'（无颜色）。 */
    function noteColorKeyOf(n) {
      return noteColorOf(n) || 'none'
    }

    const NOTE_TYPE_DEFS = [
      ['zotero-note', 'Zotero 笔记'],
      ['file', '文档'],
      ['image', '图片笔记'],
      ['ai-chat', '对话摘录'],
      ['local', '本地笔记'],
    ]

    function noteTypeKeyOf(n) {
      if (!n) return 'local'
      if (n.kind === 'file-block') return 'file'
      if (n.kind === 'image-note') return 'image'
      if (n.kind === 'zotero-note' || n.kind === 'zotero-annotation') return n.kind
      if (n.kind === 'ai-chat') return 'ai-chat'
      return 'local'
    }

    function noteTypeLabelOf(key) {
      const hit = NOTE_TYPE_DEFS.find(x => x[0] === key)
      return hit ? hit[1] : '本地笔记'
    }

    /* —— 整理状态：收件箱 / 已整理 —— */

    /** 是否在「收件箱」（尚未标为已整理）：processedAt 为空 / 缺省即收件箱。 */
    function noteInInbox(n) {
      if (!n) return true
      const v = n.processedAt
      return !(typeof v === 'string' && v.trim())
    }

    /** 写作侧笔记候选（② 大纲笔记池 / 规划稿笔记关联与链接）：开启「未整理不进正文候选」时隐藏收件箱笔记；① 素材页不受影响。 */
    function writingHideInboxEnabled() {
      return appPref('writingHideInbox', false) === true
    }

    function writingNoteCandidates(pool, keepIds) {
      const list = Array.isArray(pool) ? pool : authorNotes()
      if (!writingHideInboxEnabled()) return list
      const keep = keepIds && typeof keepIds.has === 'function' ? keepIds : null
      return list.filter(n => !noteInInbox(n) || (keep ? keep.has(n.id) : false))
    }

    /** 标为已整理 / 移回收件箱：走现有 PUT /notes/:nid 写 processedAt，并同步本地摘要缓存。 */
    async function setNoteProcessed(noteId, processed) {
      const pid = S.data.project && S.data.project.id
      if (!pid || !noteId) return null
      const now = new Date().toISOString()
      const r = await updateNoteProcessedRequest(pid, noteId, processed ? now : null)
      const stamp = processed ? ((r && r.note && r.note.processedAt) || now) : null
      const local = (S.data.notes || []).find(n => n.id === noteId)
      if (local) local.processedAt = stamp
      const cached = S.cache.noteFull && S.cache.noteFull[noteId]
      if (cached && typeof cached === 'object') cached.processedAt = stamp
      return r && r.note
    }

    /* —— 筛选：视图（全部 / 收件箱 / 已整理）+ 可叠加筛选（主题标签 AND / 章节归属 / 来源 OR / 颜色）+ 搜索 —— */

    function noteFilterCount() {
      let n = (Array.isArray(S.ui.noteTagFilters) ? S.ui.noteTagFilters.length : 0) + (Array.isArray(S.ui.noteSourceFilters) ? S.ui.noteSourceFilters.length : 0)
      if (S.ui.noteChapterFilter) n++
      if (S.ui.noteColorFilter) n++
      return n
    }

    function noteHasPrimaryFilter() {
      return S.ui.noteScope !== 'all' || noteFilterCount() > 0
    }

    function resetNoteFilters() {
      S.ui.noteScope = 'all'
      S.ui.noteTagFilters = []
      S.ui.noteSourceFilters = []
      S.ui.noteChapterFilter = ''
      S.ui.noteColorFilter = ''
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

    function setNoteChapterFilter(value) { S.ui.noteChapterFilter = value || '' }

    function toggleNoteColorFilter(key) { S.ui.noteColorFilter = S.ui.noteColorFilter === key ? '' : key }

    function noteSearchPasses(n, q) {
      if (!q) return true
      const hits = S.transient.noteSearchHits
      if (hits && hits.q === q) return hits.ids.includes(n.id)
      return `${n.title || ''} ${notePlainText(noteText(n))} ${(n.tags || []).join(' ')}`.toLowerCase().includes(q)
    }

    /** ② 大纲右栏只沿用类型 / 颜色 / 搜索，不继承 ① 的视图 / 标签 / 章节 / 来源筛选。 */
    function notePassesBoardFilter(n, q) {
      const k = S.ui.noteKindFilter
      if (k === 'zotero-note' && n.kind !== 'zotero-note') return false
      if (k === 'zotero-annotation' && n.kind !== 'zotero-annotation') return false
      if (k === 'file' && n.kind !== 'file-block') return false
      if (k === 'image' && n.kind !== 'image-note') return false
      if (k === 'ai-chat' && n.kind !== 'ai-chat') return false
      if (k === 'local' && (n.kind === 'zotero-note' || n.kind === 'zotero-annotation' || n.kind === 'file-block' || n.kind === 'image-note' || n.kind === 'ai-chat')) return false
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

    /** 没有生效的视图 / 筛选时按来源（或专门来看颜色时按颜色）分组；有任一筛选后自动平铺。 */
    function noteAutoGroupMode() {
      if (noteHasPrimaryFilter()) return 'none'
      const m = S.ui.noteGroupBy
      if (m === 'color') return 'color'
      if (m === 'none') return 'none'
      return 'source'
    }

    /** 关闭窄窗口下的左栏抽屉（选完分类或打开笔记后调用），不改变宽屏偏好。 */
    function closeNoteNavDrawer() {
      if (!rootEl) return
      const opens = rootEl.querySelectorAll('.wd-lib-body.notes3.nav-drawer-open')
      for (const b of opens) {
        b.classList.remove('nav-drawer-open')
        const btn = b.querySelector('.wd-note-nav-toggle')
        if (btn) btn.setAttribute('aria-expanded', 'false')
      }
    }

    /** 批次 12：素材清单栏头按钮（窄窗开关抽屉、宽屏走 togglePane）——四个页签共用这一套逻辑。 */
    function toggleLibNavControl(btn) {
      const bodyEl = btn && btn.closest ? btn.closest('.wd-lib-body') : null
      const root = btn && btn.closest ? btn.closest('.wd-root') : rootEl
      const narrow = !!(root && root.getAttribute && root.getAttribute('data-narrow'))
      if (narrow) {
        const open = !!(bodyEl && !bodyEl.classList.contains('nav-drawer-open'))
        if (bodyEl) bodyEl.classList.toggle('nav-drawer-open', open)
        if (btn) btn.setAttribute('aria-expanded', String(open))
        return
      }
      togglePane('left')
    }

    /** #9 统一左栏统一关闭：窄窗关抽屉，宽屏收栏（走 togglePane 写布局偏好）。 */
    function closeOrCollapseLibNav() {
      const narrow = !!(rootEl && rootEl.getAttribute('data-narrow'))
      if (narrow) closeNoteNavDrawer()
      else togglePane('left')
    }

    function sortedNotes(list) {
      const arr = [...list]
      if (S.ui.noteSort === 'title') arr.sort((a, b) => String(a.title || '').localeCompare(String(b.title || ''), 'zh'))
      else if (S.ui.noteSort === 'page') arr.sort((a, b) => ((Number(a.source && a.source.page) || 0) - (Number(b.source && b.source.page) || 0)) || String(a.title || '').localeCompare(String(b.title || ''), 'zh'))
      else arr.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))
      return arr
    }

    /** 分组键：按文献 = 文献标题；按颜色 = 色块。（旧偏好里的「按主题」不再支持，自动落回按文献。） */
    function noteGroupKeyOf(n, mode = noteAutoGroupMode()) {
      if (mode === 'color') return noteColorKeyOf(n)
      return materialGroupLabel('note', n)
    }

    function noteGroupTitleOf(key, mode = noteAutoGroupMode()) {
      if (mode === 'color') return colorLabel(key === 'none' ? '' : key)
      return key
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
        h('button', { class: 'wd-colorpick' + (cur ? '' : ' on'), title: '看全部颜色', onClick: () => { S.ui.noteColorFilter = ''; onPick() } }, '全部'),
        [...counts].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]))).map(([key, n]) => h('button', {
          class: 'wd-colorpick' + (cur === key ? ' on' : ''),
          title: `${colorLabel(key === 'none' ? '' : key)}：${n} 条（点击只看这个颜色）`,
          onClick: () => { S.ui.noteColorFilter = cur === key ? '' : key; onPick() },
        }, colorSwatch(key === 'none' ? '' : key, 11), h('span', { class: 'wd-colorpick-n' }, String(n)))),
      ))
    }

    /** ① 笔记左栏：视图（全部 / 收件箱 / 已整理） + 可叠加筛选（主题标签 / 章节归属 / 来源 / 颜色）。 */
