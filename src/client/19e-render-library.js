    /* ───────────────────────── render: library mode (notes / annos / refs / files) ───────────────────────── */

    let libListRefresh = null   // 当前素材页列表的局部重绘（由各 tab 渲染时登记）
    let libNavRefresh = null    // ① 笔记左栏（视图 / 筛选 / 计数）的局部重绘；② 大纲下为 null
    let libBarRefresh = null    // 当前批量操作条的局部重绘
    let noteRowEls = new Map()  // noteId -> { cb, row }（当前笔记列表里已渲染的行，用于就地更新勾选状态）
    let noteGroupEls = new Map() // 分组名 -> { cb, ids }（当前列表里的分组头复选框）
    let noteShownIds = []        // 当前清单里可见（已过筛选 / 搜索）的笔记 id，供「全选当前」用

    function renderLibrary() {
      return h('div', { class: 'wd-lib', 'data-region': 'lib' }, buildLibraryInner())
    }

    function buildLibraryInner() {
      // ① 素材分四类：笔记（写作者输出）| 批注（Zotero 原始阅读痕迹）| 文献（Zotero 文献池）| 资料（项目内归档的本机文件：研究记录 / 实验报告 / 数据表 / 访谈稿等）。
      const board = S.ui.libTab === 'notes' && S.ui.noteView === 'board'
      const onAnnos = S.ui.libTab === 'annos'
      const onRefs = S.ui.libTab === 'refs'
      const onFiles = S.ui.libTab === 'files'
      const onChats = S.ui.libTab === 'chats'
      const notesList = (S.ui.libTab === 'notes' && !board) || onAnnos
      const notePool = typeof authorNotes === 'function' ? authorNotes() : (S.data.notes || [])
      const annoPool = typeof annotationNotes === 'function' ? annotationNotes() : []
      const detail = !board && S.ui.libDetail ? renderLibDetail() : null
      const detailEmpty = !board && !S.ui.libDetail
        ? (onChats ? renderChatDetailEmpty() : onRefs ? renderRefDetailEmpty() : onFiles ? renderFileDetailEmpty() : onAnnos ? renderAnnoDetailEmpty() : renderNoteDetailEmpty())
        : null
      const counts = inboxCounts()
      const noteCountTip = `全部笔记 ${notePool.length} 条（收件箱 ${counts.inbox} · 已整理 ${counts.processed} · 已挂章节 ${counts.linked}）`
      const tabBtn = (key, label, count, tip, extraCls = '', iconName = null) => h('button', {
        class: 'wd-lib-tab' + extraCls + (S.ui.libTab === key ? ' active' : ''),
        type: 'button', role: 'tab', 'aria-selected': String(S.ui.libTab === key),
        title: tip,
        onClick: () => switchLibTab(key),
      }, iconName ? ic(iconName, 13) : null, label, h('span', { class: 'wd-lib-count' }, String(count)))
      const leftOpen = S.ui.leftOpen !== false && (onChats ? S.ui.noteNavOpen !== false : (onRefs || onFiles) ? S.ui.refNavOpen !== false : onAnnos ? true : S.ui.noteNavOpen !== false)
      const navCollapsed = !leftOpen
      const rightOpen = S.ui.rightOpen !== false
      const awDock = typeof assistantV2DockedRail === 'function' && assistantV2DockedRail()
      const tabContent = board ? renderNotesTab() : (onChats ? renderChatsTab() : onRefs ? renderRefsTab() : onFiles ? renderFilesTab() : onAnnos ? renderAnnotationsTab() : renderNotesTab())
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
        const rightTitle = onChats ? '对话详情' : onRefs ? '文献详情' : onFiles ? '资料详情' : onAnnos ? '批注详情' : '笔记详情'
        const rightLabel = onChats ? '对话' : onRefs ? '文献' : onFiles ? '资料' : onAnnos ? '批注' : '笔记'
        const rightPane = awDock
          ? renderAssistantV2DockPane()
          : rightOpen
            ? h('div', { class: 'wd-lib-right wd-pane-right', style: { width: paneWidthPx('right') + 'px', flexBasis: paneWidthPx('right') + 'px' } },
                renderPaneHeader({
                  title: rightTitle, className: 'wd-lib-right-head',
                  onClose: () => togglePane('right'), closeTitle: '收起右栏面板', closeKey: 'lib-right',
                }),
                detail || detailEmpty,
              )
            : null
        bodyChildren = [
          navEl,
          backdrop,
          renderRail('left', '分类'),
          navCollapsed ? null : renderPaneSplitter('left'),
          listCol,
          ...extraCols,
          awDock ? renderPaneSplitter('ai') : (rightOpen ? renderPaneSplitter('right') : null),
          rightPane || renderRail('right', rightLabel),
        ]
      }
      return [
        // 页签行只放页签：操作引导不再以整句文字常驻（② 大纲没有子页签，整行省略）
        board ? null : h('div', { class: 'wd-lib-nav' },
          h('div', { class: 'wd-lib-tabs', role: 'tablist', 'aria-label': '素材视图：笔记 / 批注 / 文献 / 资料 / 对话' },
            tabBtn('notes', '笔记', notePool.length, noteCountTip, ' wd-lib-tab-notes', 'note'),
            tabBtn('annos', '批注', annoPool.length, `批注：来自 Zotero 的原始阅读痕迹 ${annoPool.length} 条（高亮 / 划线 / 摘录）。只读作依据；转为笔记后再写成自己的判断。`, ' wd-lib-tab-anno', 'comment'),
            tabBtn('refs', '文献', (S.data.refs || []).length, '文献：项目文献池——Zotero 同步、所选章节可引范围、附件全文与阅读层、引用检查与导出参考文献。只做引用，不做整理。', ' wd-lib-tab-ref', 'book'),
            tabBtn('files', '资料', (S.data.files || []).length, '资料：项目内归档的本机文件——研究记录、实验报告、数据表、访谈稿等。可预览、整份导入为笔记、挑选段落或导入为章节大纲。', ' wd-lib-tab-file', 'folder'),
            tabBtn('chats', '对话', (typeof libChatsEnabled === 'function' && libChatsEnabled() && libChatsWorkspace()) ? (libChatsWorkspace().sessions || []).length : 0, '对话：你与 AI 助手的对话记录，默认全部保留在项目里。可查看历史、逐条编辑或删除、继续对话、存为「对话摘录」笔记；对话不是写作证据，不会被检索进回答。', ' wd-lib-tab-chat', 'spark'),
          ),
          h('span', { class: 'grow' }),
          h('button', {
            class: 'wd-btn wd-btn-sm wd-btn-primary wd-lib-import-btn', type: 'button', dataset: { importCenter: '1' },
            title: '打开导入中心：从 Zotero / 本机文件 / Word·Markdown / 文本导入到写作台',
            'aria-haspopup': 'dialog',
            onClick: () => openImportCenter('zotero'),
          }, ic('plus', 13), '导入'),
        ),
        h('div', { class: 'wd-lib-body' + ((awDock || (rightOpen && (detail || detailEmpty))) ? ' has-detail' : '') + (board ? ' board' : '') + ((notesList || onRefs || onFiles || onChats) ? ' notes3' : '') + (navCollapsed ? ' nav-collapsed' : '') + (!rightOpen ? ' right-collapsed' : '') },
          bodyChildren,
        ),
      ]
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
      const moreShown = kind === 'note' && noteShownIds.length > sel.size
      const picked = kind === 'note' ? [...sel].map(id => (S.data.notes || []).find(n => n.id === id)).filter(Boolean) : []
      const inboxN = picked.filter(noteInInbox).length
      const moreItems = []
      if (moreShown) moreItems.push({ label: `全选当前 ${noteShownIds.length} 条`, icon: 'check', onClick: () => { for (const id of noteShownIds) sel.add(id); rebuild() } })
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

    function usageBadges(kind, id) {
      const usage = usageOf(kind, id)
      if (!usage.length) return null
      const inCurrent = usage.some(x => x.node.id === S.ui.selectedChapterId)
      return [
        inCurrent ? h('span', { class: 'wd-badge wd-badge-ok', title: '已关联到当前章节' }, '本章') : null,
        h('span', { class: 'wd-badge', title: '已关联：' + usage.map(x => x.node.title || '未命名章节').join('、') }, `已用于 ${usage.length} 章`),
      ]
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

    /** 标为已整理 / 移回收件箱：走现有 PUT /notes/:nid 写 processedAt，并同步本地摘要缓存。 */
    async function setNoteProcessed(noteId, processed) {
      const pid = S.data.project && S.data.project.id
      if (!pid || !noteId) return null
      const now = new Date().toISOString()
      const r = await api(`/projects/${pid}/notes/${noteId}`, { method: 'PUT', body: { processedAt: processed ? now : null } })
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

    /** #9 统一左栏统一关闭：窄窗关抽屉，宽屏收栏（走 togglePane 写布局偏好）。 */
    function closeOrCollapseLibNav() {
      const narrow = !!(rootEl && rootEl.getAttribute('data-narrow'))
      if (narrow) closeNoteNavDrawer()
      else if (typeof togglePane === 'function') togglePane('left')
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
      for (const n of (typeof authorNotes === 'function' ? authorNotes() : S.data.notes)) {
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
    function buildNoteNav(onPick) {
      const notes = typeof authorNotes === 'function' ? authorNotes() : (S.data.notes || [])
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
      const out = [renderPaneHeader({
        title: '分类', className: 'wd-note-nav-head-u',
        onClose: () => closeOrCollapseLibNav(), closeTitle: '收起分类目录', closeClass: 'wd-note-nav-close', closeKey: 'lib-left',
      })]

      // 视图：全部 / 收件箱（未标已整理）/ 已整理 —— 单选
      const scope = S.ui.noteScope
      out.push(sec('视图', [
        navBtn({ label: '全部笔记', n: notes.length, on: scope === 'all', title: '全部笔记', onClick: () => onPick('scope', 'all') }),
        navBtn({ label: '收件箱', n: counts.inbox, on: scope === 'inbox', title: '收件箱：还没标为已整理的笔记（新建 / 新导入的默认在这里）', onClick: () => onPick('scope', 'inbox') }),
        navBtn({ label: '已整理', n: counts.processed, on: scope === 'processed', title: '已标为已整理的笔记', onClick: () => onPick('scope', 'processed') }),
      ]))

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
            ...tagItems.map(([t, c]) => navBtn({ label: '#' + t, n: c, on: tagFilters.includes(t), title: `主题标签 #${t}：${c} 条（可与其它筛选叠加）`, onClick: () => onPick('tag', t) })),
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
      const scope = S.ui.noteScope
      if (scope === 'inbox') chips.push({ label: '收件箱', title: '视图：收件箱（未整理）', clear: () => { S.ui.noteScope = 'all' } })
      if (scope === 'processed') chips.push({ label: '已整理', title: '视图：已整理', clear: () => { S.ui.noteScope = 'all' } })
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
      if (S.ui.noteView === 'board') { libNavRefresh = null; return buildNoteOrganize() }
      boardResetHosts()
      const navEl = h('aside', { class: 'wd-note-nav wd-scroll', 'aria-label': '笔记分类' })
      const search = h('input', { class: 'wd-input', placeholder: '筛选笔记（标题 / 内容 / 标签）…', style: { flex: 1, minWidth: '110px' }, value: S.ui.noteFilter, 'data-focus-key': 'filter-notes' })
      const sortSel = libSelect([['updated', '最近更新'], ['title', '标题'], ['page', '页码']], S.ui.noteSort, '排序', v => { S.ui.noteSort = v; renderList() })
      const barHost = h('div', { class: 'wd-batch-host' })
      const chipsHost = h('div', { class: 'wd-note-chips' })
      const listEl = h('div', { class: 'wd-left-list wd-scroll', 'data-scroll-key': 'list-notes' })
      const scopeTitle = h('span', { class: 'wd-note-scope-title' })
      const scopeCount = h('span', { class: 'wd-note-scope-count' })
      const clearBtn = h('button', { class: 'wd-linkbtn', title: '回到全部笔记并清除所有筛选', onClick: () => { resetNoteFilters(); paintNav(); renderList(); closeNoteNavDrawer() } }, '清除筛选')
      const navToggle = h('button', {
        class: 'wd-iconbtn wd-note-nav-toggle',
        type: 'button',
        title: '收起 / 展开分类目录',
        'aria-label': '收起或展开分类目录',
        'aria-expanded': String(S.ui.noteNavOpen !== false),
        onClick: e => {
          const btn = e.currentTarget
          const bodyEl = btn.closest('.wd-lib-body')
          const root = btn.closest('.wd-root')
          const narrow = !!(root && root.getAttribute('data-narrow'))
          if (narrow) {
            // 窄窗口：分类栏是浮层抽屉，按钮只管临时开关，不改宽屏偏好
            const open = bodyEl && !bodyEl.classList.contains('nav-drawer-open')
            if (bodyEl) bodyEl.classList.toggle('nav-drawer-open', !!open)
            btn.setAttribute('aria-expanded', String(!!open))
            return
          }
          S.ui.noteNavOpen = S.ui.noteNavOpen === false
          S.ui.leftOpen = S.ui.noteNavOpen
          if (typeof panePrefs === 'object' && panePrefs) panePrefs.left = S.ui.leftOpen
          saveUiPrefs()
          if (bodyEl) {
            bodyEl.classList.toggle('nav-collapsed', !S.ui.noteNavOpen)
            bodyEl.classList.remove('nav-drawer-open')
          }
          btn.setAttribute('aria-expanded', String(S.ui.noteNavOpen))
        },
      }, ic('rows', 14))
      const shown = () => sortedNotes((typeof authorNotes === 'function' ? authorNotes() : S.data.notes).filter(n => notePassesFilter(n, S.ui.noteFilter.trim().toLowerCase())))
      const paintChips = () => {
        chipsHost.innerHTML = ''
        const chips = noteFilterChips()
        for (const c of chips) {
          chipsHost.appendChild(h('button', {
            class: 'wd-chip wd-note-chip',
            type: 'button',
            dataset: { noteChip: c.key || c.label },
            title: (c.title ? c.title + ' · ' : '') + '点击移除',
            onClick: () => { c.clear(); paintNav(); renderList(); closeNoteNavDrawer() },
          }, c.label, h('span', { class: 'wd-note-chip-x', 'aria-hidden': 'true' }, ' ×')))
        }
      }
      const renderList = () => {
        const top = listEl.scrollTop
        const left = listEl.scrollLeft
        listEl.innerHTML = ''
        noteRowEls = new Map()
        noteGroupEls = new Map()
        const visible = shown()
        noteShownIds = visible.map(n => n.id)
        const active = noteHasPrimaryFilter()
        appendChildren(listEl, [buildNoteItems(visible, active)])
        listEl.scrollTop = top
        listEl.scrollLeft = left
        scopeTitle.textContent = noteScopeLabel()
        // 未筛选时条数已在页签徽标与左栏视图里出现，清单头不再重复；筛选 / 搜索后才显示筛出条数
        scopeCount.textContent = active ? `共 ${visible.length} 条` : ''
        clearBtn.style.display = active ? 'inline-flex' : 'none'
        paintChips()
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
        if (libBarRefresh) libBarRefresh()
        // Zotero 来源笔记：清单出来后空闲预取前几条的截图 / 回链数据，点开详情首帧即有图
        if (typeof prefetchNoteZoteroMediaList === 'function') { try { prefetchNoteZoteroMediaList(visible) } catch { /* ignore */ } }
      }
      const paintNav = () => {
        const top = navEl.scrollTop
        navEl.innerHTML = ''
        appendChildren(navEl, [buildNoteNav((kind, value) => {
          if (kind === 'scope') setNoteScope(S.ui.noteScope === value && value !== 'all' ? 'all' : value)
          else if (kind === 'tag') toggleNoteTagFilter(value)
          else if (kind === 'source') toggleNoteSourceFilter(value)
          else if (kind === 'chapter') setNoteChapterFilter(S.ui.noteChapterFilter === value ? '' : value)
          else if (kind === 'color') toggleNoteColorFilter(value)
          paintNav()
          renderList()
          closeNoteNavDrawer()
        })])
        navEl.scrollTop = top
      }
      const updateBar = () => {
        barHost.innerHTML = ''
        const bar = buildBatchBar('note', renderList)
        if (bar) barHost.appendChild(bar)
      }
      libListRefresh = renderList
      libNavRefresh = paintNav
      libBarRefresh = updateBar
      search.addEventListener('input', () => { S.ui.noteFilter = search.value; if (typeof scheduleNoteSearch === 'function') scheduleNoteSearch(search.value); renderList() })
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
            navToggle,
            h('div', { class: 'wd-note-list-head-main' }, scopeTitle, scopeCount),
            clearBtn,
          ),
          chipsHost,
          h('div', { class: 'wd-left-tools wd-note-tools-row' }, search, sortSel),
          h('div', { class: 'wd-left-tools wd-note-actions-row' },
            h('button', { class: 'wd-btn wd-btn-sm', title: '新建一条空白笔记，直接开始写', onClick: () => openLibDetail('note', null) }, ic('plus', 13), '新建'),
            S.ui.noteChapterFilter === '__none__' && authorNotes().some(n => !usageOf('note', n.id).length && String(n.content || '').trim())
              ? h('button', {
                class: 'wd-btn wd-btn-sm wd-ai-classify-btn', type: 'button', dataset: { aiAction: 'notes-classify' },
                title: 'AI 根据全稿大纲与未挂章节笔记，批量建议可挂到的章节（只读生成候选；确认后只改关联，不改正文；应用前自动保存快照）',
                onClick: () => { if (typeof runNoteClassifySuggest === 'function') runNoteClassifySuggest() },
              }, ic('spark', 13), '建议归类')
              : null,
            h('button', {
              class: 'wd-btn wd-btn-sm wd-btn-primary',
              title: '打开导入中心：从 Zotero / 本机文件 / Word·Markdown / 文本导入笔记…',
              'aria-haspopup': 'dialog',
              dataset: { openImport: '1' },
              onClick: () => openImportCenter('zotero'),
            }, ic('download', 13), '导入'),
            h('button', {
              class: 'wd-btn wd-btn-sm wd-note-select-btn',
              type: 'button',
              title: S.transient.noteSelectMode ? '退出选择模式（并清空已选）' : '选择：显示复选框，批量整理 / 打标签 / 挂章节',
              'aria-label': '选择',
              'aria-pressed': String(!!S.transient.noteSelectMode),
              onClick: () => {
                const on = !S.transient.noteSelectMode
                S.transient.noteSelectMode = on
                if (!on) S.transient.noteSel.clear()
                renderList()
              },
            }, ic('select', 13), '选择'),
          ),
          barHost,
          listEl,
        ),
      ]
    }

    function buildNoteItems(list, activeFilter) {
      if (!list.length) {
        if (activeFilter) return emptyState({ icon: 'search', title: '当前筛选下还没有笔记', hint: '可以点左上角「全部笔记」查看全部，或点「清除筛选」。' })
        const hasNotes = typeof authorNotes === 'function' ? authorNotes().length : S.data.notes.length
        return hasNotes ? emptyState({ icon: 'search', title: '没有匹配的笔记。' }) : emptyState({ icon: 'note', title: '还没有笔记', hint: '点「新建」从零写一条，或点「导入」从 Zotero 文献 / 本机文件导入。' })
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
      const g = noteGroupEls.get(label)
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
      noteGroupEls.set(key, { cb, ids })
      cb.indeterminate = ids.some(id => S.transient.noteSel.has(id)) && !cb.checked
      cb.addEventListener('change', () => {
        cb.indeterminate = false
        for (const id of ids) {
          if (cb.checked) S.transient.noteSel.add(id); else S.transient.noteSel.delete(id)
          const el = noteRowEls.get(id)
          if (el) { el.cb.checked = cb.checked; el.row.classList.toggle('selected', cb.checked) }
        }
        if (libBarRefresh) libBarRefresh()
      })
      const toggle = () => { S.ui.noteCollapsed[key] = !collapsed; if (libListRefresh) libListRefresh() }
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
      if (!n || !S.data.project) return
      const wasInbox = noteInInbox(n)
      try {
        if (btn) btn.disabled = true
        await setNoteProcessed(n.id, wasInbox)
        toast(wasInbox ? '已标为已整理' : '已移回收件箱')
        if (typeof refreshRegion === 'function') refreshRegion('lib')
        if (typeof refreshFlowNavBadges === 'function') { try { refreshFlowNavBadges() } catch { /* ignore */ } }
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
        if (libBarRefresh) libBarRefresh()
      }
      let rowEl = null
      const active = isActiveLibDetail('note', n.id)
      const linkTitles = linkedChapterTitles(n.id)
      const linkBtn = h('button', {
        class: 'wd-iconbtn wd-li-link' + (linkTitles.length ? ' linked' : ''),
        type: 'button',
        title: linkTitles.length ? `已挂在：${linkTitles.join('、')}。点击勾选 / 取消要挂的章节（不写入正文）` : '挂到章节…（不写入正文）',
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
        type: 'button',
        title: inInbox ? '标为已整理（离开收件箱）' : '已整理：点击移回收件箱',
        'aria-label': inInbox ? '标为已整理' : '移回收件箱',
        'aria-pressed': String(!inInbox),
        onClick: e => { e.stopPropagation(); quickToggleNoteProcessed(n, doneBtn) },
      }, ic(inInbox ? 'check' : 'undo', 13))
      const flags = []
      if (aiText) flags.push(aiStale
        ? h('span', { class: 'wd-note-flag is-warn', title: '主行是 AI 摘要；笔记内容在生成摘要后改过，可重新生成摘要' }, '摘要待更新')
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
        onMouseenter: () => { if (typeof prefetchNoteZoteroMedia === 'function') { try { prefetchNoteZoteroMedia(n, { high: true }) } catch { /* ignore */ } } },
      },
        cb,
        h('div', { class: 'wd-li-main', onFocus: () => { if (typeof prefetchNoteZoteroMedia === 'function') { try { prefetchNoteZoteroMedia(n, { high: true }) } catch { /* ignore */ } } }, onClick: () => { if (S.transient.noteSelectMode) setPicked(!cb.checked); else openLibDetail('note', n.id) } },
          h('div', { class: 'wd-li-head' },
            inInbox ? h('span', { class: 'wd-note-state-dot is-inbox', title: '收件箱：还没整理', 'aria-label': '收件箱（未整理）' }) : null,
            h('div', { class: 't' }, lead),
          ),
          preview ? h('div', { class: 'x wd-note-preview' }, preview) : null,
          metaKids.length ? h('div', { class: 's wd-note-meta' }, ...metaKids) : null,
        ),
        doneBtn,
        linkBtn,
      )
      rowEl = row
      noteRowEls.set(n.id, { cb, row })
      cb.addEventListener('change', () => setPicked(cb.checked))
      return row
    }

    /* —— 批注：Zotero 原始阅读痕迹（只读依据；可提炼为笔记） —— */

    let annoNavOpen = true
    let annoSourceFilter = ''
    let annoColorFilter = ''
    let annoCollapsed = {}
    let annoPid = ''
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

    function annoPassesFilter(n, q) {
      if (annoSourceFilter && annoSourceKeyOf(n) !== annoSourceFilter) return false
      if (annoColorFilter && annoColorKeyOf(n) !== annoColorFilter) return false
      if (!q) return true
      const hits = S.transient.noteSearchHits
      if (hits && hits.q === q) return hits.ids.includes(n.id)
      return `${n.title || ''} ${notePlainText(noteText(n))} ${(n.tags || []).join(' ')} ${annoWorkLabel(n)}`.toLowerCase().includes(q)
    }

    function annoHasFilter() {
      return !!(annoSourceFilter || annoColorFilter || S.ui.noteFilter.trim())
    }

    function resetAnnoFilters() {
      annoSourceFilter = ''
      annoColorFilter = ''
      S.ui.noteFilter = ''
    }

    /** ① 批注左栏：按文献（最常用）/ 按颜色 / 按批注类型定位。 */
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
      const out = [renderPaneHeader({
        title: '分类', className: 'wd-note-nav-head-u',
        onClose: () => closeOrCollapseLibNav(), closeTitle: '收起分类目录', closeClass: 'wd-note-nav-close', closeKey: 'lib-left',
      })]
      out.push(sec('批注', [
        navBtn({ label: '全部批注', n: annos.length, on: !annoSourceFilter && !annoColorFilter, title: '全部批注（Zotero 阅读痕迹，不含已提炼的笔记）', onClick: () => onPick('all') }),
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
          on: annoSourceFilter === key,
          title: `${w.label}：${w.n} 条批注（可与颜色叠加）`,
          onClick: () => onPick('source', key),
        }))))
      }
      // 按颜色：Zotero 高亮的颜色常被研究者当作标记体系
      const colors = new Map()
      for (const n of annos) {
        const key = annoColorKeyOf(n)
        colors.set(key, (colors.get(key) || 0) + 1)
      }
      if (colors.size) {
        const entries = [...colors].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])))
        out.push(sec('按颜色', entries.map(([key, c]) => navBtn({
          label: colorLabel(key === 'none' ? '' : key),
          n: c,
          on: annoColorFilter === key,
          swatch: colorSwatch(key === 'none' ? '' : key, 10),
          title: `${colorLabel(key === 'none' ? '' : key)}：${c} 条批注（点击只看这个颜色）`,
          onClick: () => onPick('color', key),
        }))))
      }
      // 按类型：目前多为高亮；下划线 / 文本等多类型出现时自动显示
      const types = new Map()
      for (const n of annos) {
        const t = annoTypeOf(n)
        types.set(t, (types.get(t) || 0) + 1)
      }
      if (types.size >= 2) {
        out.push(sec('按类型', [...types].sort((a, b) => b[1] - a[1]).map(([type, c]) => navBtn({
          label: annoTypeLabelOf(type),
          n: c,
          on: false,
          title: `${annoTypeLabelOf(type)}：${c} 条`,
          onClick: () => { onPick('type-info') },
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
      if (!S.transient.annoSel || typeof S.transient.annoSel.add !== 'function') S.transient.annoSel = new Set()
      return S.transient.annoSel
    }

    function toggleAnnoSelected(id, on) {
      const sel = annoSelSet()
      if (on) sel.add(id)
      else sel.delete(id)
      if (typeof libListRefresh === 'function') { try { libListRefresh() } catch { /* ignore */ } }
      if (typeof libBarRefresh === 'function') { try { libBarRefresh() } catch { /* ignore */ } }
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
        zoteroOpenIconBtn({ kind: 'note', id: n.id, title: '在 Zotero 中打开这条批注（跳到原文所在位置）', className: 'wd-anno-zopen' }),
      )
      return row
    }

    function buildAnnoItems(list, activeFilter) {
      if (!list.length) {
        if (activeFilter) return emptyState({ icon: 'search', title: '当前筛选下没有批注', hint: '可以点「全部批注」查看全部，或点「清除筛选」。' })
        return emptyState({ icon: 'comment', title: '还没有批注', hint: '点上方「挑选批注…」从 Zotero 选择需要的批注；要一次全部导入，用「＋ 导入」→ Zotero 区。' })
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
        const collapsed = !!annoCollapsed[key]
        const toggle = () => { annoCollapsed[key] = !collapsed; if (libListRefresh) libListRefresh() }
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
      annoNavOpen = S.ui.leftOpen !== false
      boardResetHosts()
      const pid = S.data.project && S.data.project.id
      if (annoPid !== pid) {
        annoPid = pid; annoSourceFilter = ''; annoColorFilter = ''; annoCollapsed = {}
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
      const barHost = h('div', { class: 'wd-batch-host wd-anno-batch-host' })
      const listEl = h('div', { class: 'wd-left-list wd-scroll', 'data-scroll-key': 'list-annos' })
      const scopeTitle = h('span', { class: 'wd-note-scope-title' })
      const scopeCount = h('span', { class: 'wd-note-scope-count' })
      const clearBtn = h('button', { class: 'wd-linkbtn', title: '回到全部批注并清除所有筛选', onClick: () => { resetAnnoFilters(); paintNav(); renderList(); closeNoteNavDrawer() } }, '清除筛选')
      const navToggle = h('button', {
        class: 'wd-iconbtn wd-note-nav-toggle', type: 'button',
        title: '收起 / 展开批注分类', 'aria-label': '收起或展开批注分类',
        'aria-expanded': String(annoNavOpen !== false),
        onClick: e => {
          const btn = e.currentTarget
          const bodyEl = btn.closest('.wd-lib-body')
          const root = btn.closest('.wd-root')
          const narrow = !!(root && root.getAttribute('data-narrow'))
          if (narrow) {
            const open = bodyEl && !bodyEl.classList.contains('nav-drawer-open')
            if (bodyEl) bodyEl.classList.toggle('nav-drawer-open', !!open)
            btn.setAttribute('aria-expanded', String(!!open))
            return
          }
          annoNavOpen = annoNavOpen === false
          S.ui.leftOpen = annoNavOpen
          S.ui.noteNavOpen = annoNavOpen
          S.ui.refNavOpen = annoNavOpen
          if (typeof panePrefs === 'object' && panePrefs) panePrefs.left = annoNavOpen
          saveUiPrefs()
          if (bodyEl) {
            bodyEl.classList.toggle('nav-collapsed', !annoNavOpen)
            bodyEl.classList.remove('nav-drawer-open')
          }
          btn.setAttribute('aria-expanded', String(annoNavOpen))
        },
      }, ic('rows', 14))
      const shown = () => sortedNotes(annotationNotes().filter(n => annoPassesFilter(n, S.ui.noteFilter.trim().toLowerCase())))
      const paintChips = () => {
        chipsHost.innerHTML = ''
        if (annoSourceFilter) {
          const sample = annotationNotes().find(n => annoSourceKeyOf(n) === annoSourceFilter)
          chipsHost.appendChild(h('button', {
            class: 'wd-chip wd-note-chip', type: 'button', title: '文献筛选 · 点击移除',
            onClick: () => { annoSourceFilter = ''; paintNav(); renderList(); closeNoteNavDrawer() },
          }, '文献：' + (sample ? annoWorkLabel(sample) : '所选文献'), h('span', { class: 'wd-note-chip-x', 'aria-hidden': 'true' }, ' ×')))
        }
        if (annoColorFilter) {
          chipsHost.appendChild(h('button', {
            class: 'wd-chip wd-note-chip', type: 'button', title: '颜色筛选 · 点击移除',
            onClick: () => { annoColorFilter = ''; paintNav(); renderList(); closeNoteNavDrawer() },
          }, '颜色：' + colorLabel(annoColorFilter === 'none' ? '' : annoColorFilter), h('span', { class: 'wd-note-chip-x', 'aria-hidden': 'true' }, ' ×')))
        }
      }
      const renderList = () => {
        const top = listEl.scrollTop
        listEl.innerHTML = ''
        noteRowEls = new Map()
        noteGroupEls = new Map()
        const visible = shown()
        noteShownIds = []
        appendChildren(listEl, [buildAnnoItems(visible, annoHasFilter())])
        listEl.scrollTop = top
        const srcKey = annoSourceFilter
        const sample = srcKey ? annotationNotes().find(n => annoSourceKeyOf(n) === srcKey) : null
        scopeTitle.textContent = sample ? annoWorkLabel(sample) : (annoColorFilter ? colorLabel(annoColorFilter === 'none' ? '' : annoColorFilter) : '全部批注')
        scopeCount.textContent = annoHasFilter() ? `共 ${visible.length} 条` : ''
        clearBtn.style.display = annoHasFilter() ? 'inline-flex' : 'none'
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
        if (libBarRefresh) libBarRefresh()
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
            onClick: () => { if (selectedCount >= 2 && typeof runAnnoReadingSummary === 'function') runAnnoReadingSummary() },
          }, ic('spark', 12), '合并为阅读小结'),
          h('button', {
            class: 'wd-btn wd-btn-sm', type: 'button', dataset: { annoSelectCancel: '1' },
            onClick: () => { S.transient.annoSelectMode = false; sel.clear(); renderList() },
          }, '取消选择'),
        ))
      }
      const paintNav = () => {
        const top = navEl.scrollTop
        navEl.innerHTML = ''
        appendChildren(navEl, [buildAnnoNav((kind, value) => {
          if (kind === 'all') { annoSourceFilter = ''; annoColorFilter = '' }
          else if (kind === 'source') annoSourceFilter = annoSourceFilter === value ? '' : value
          else if (kind === 'color') annoColorFilter = annoColorFilter === value ? '' : value
          else if (kind === 'type-info') return
          paintNav(); renderList(); closeNoteNavDrawer()
        })])
        navEl.scrollTop = top
      }
      libListRefresh = renderList
      libNavRefresh = paintNav
      libBarRefresh = updateBar
      search.addEventListener('input', () => { S.ui.noteFilter = search.value; if (typeof scheduleNoteSearch === 'function') scheduleNoteSearch(search.value); renderList() })
      paintNav()
      renderList()
      const navBackdrop = h('div', { class: 'wd-note-nav-backdrop', 'aria-hidden': 'true', onClick: () => closeNoteNavDrawer() })
      return [
        navEl,
        navBackdrop,
        h('div', { class: 'wd-left-col wd-note-list-col wd-anno-list-col' },
          h('div', { class: 'wd-note-list-head' },
            navToggle,
            h('div', { class: 'wd-note-list-head-main' }, scopeTitle, scopeCount),
            clearBtn,
          ),
          chipsHost,
          h('div', { class: 'wd-left-tools wd-note-tools-row' }, search, sortSel),
          h('div', { class: 'wd-left-tools wd-note-actions-row' },
            h('span', { class: 'grow' }),
            h('button', {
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
            }, ic('select', 13), '选择'),
            h('button', {
              class: 'wd-btn wd-btn-sm wd-btn-primary',
              title: '从 Zotero 挑选阅读笔记与批注导入项目…',
              'aria-haspopup': 'dialog', dataset: { openImport: '1' },
              onClick: () => openZoteroPicker(),
            }, ic('download', 13), '挑选批注…'),
          ),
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
      if (S.ui.refOnlyCited) chips.push({ key: 'cited', label: '章节：已引用', title: '所选章节正文已引用资料', clear: () => { S.ui.refOnlyCited = false } })
      if (S.ui.refOnlyChapter) chips.push({ key: 'chapter', label: '章节：可引范围', title: '所选章节的可引范围', clear: () => { S.ui.refOnlyChapter = false } })
      return chips
    }

    function renderRefsTab() {
      const navEl = h('aside', { class: 'wd-note-nav wd-ref-nav wd-scroll', 'aria-label': '文献分类' })
      const search = h('input', { class: 'wd-input', placeholder: '筛选文献（标题 / 作者 / 年份 / 类型 / 键）…', style: { flex: 1, minWidth: '100px' }, value: S.ui.refFilter, 'data-focus-key': 'filter-refs' })
      const sortSel = libSelect([['year', '年份（新→旧）'], ['yearAsc', '年份（旧→新）'], ['title', '标题']], S.ui.refSort, '排序', v => { S.ui.refSort = v; renderList() })
      const syncLbl = h('span', { class: 'wd-faint wd-ref-sync-lbl', title: S.data.project && S.data.project.lastSyncAt ? `上次同步：${fmtTime(S.data.project.lastSyncAt)}` : '尚未同步' }, S.data.project && S.data.project.lastSyncAt ? `同步于 ${fmtTime(S.data.project.lastSyncAt)}` : '尚未同步')
      const chipsHost = h('div', { class: 'wd-note-chips' })
      const listEl = h('div', { class: 'wd-left-list wd-scroll', 'data-scroll-key': 'list-refs' })
      const scopeTitle = h('span', { class: 'wd-note-scope-title' })
      const scopeCount = h('span', { class: 'wd-note-scope-count' })
      const clearBtn = h('button', { class: 'wd-linkbtn', title: '回到全部文献并清除所有筛选', onClick: () => { resetRefFilters(); paintNav(); renderList(); closeNoteNavDrawer() } }, '清除筛选')
      const navToggle = h('button', {
        class: 'wd-iconbtn wd-note-nav-toggle',
        type: 'button',
        title: '收起 / 展开文献分类',
        'aria-label': '收起或展开文献分类',
        'aria-expanded': String(S.ui.refNavOpen !== false),
        onClick: e => {
          const btn = e.currentTarget
          const bodyEl = btn.closest('.wd-lib-body')
          const root = btn.closest('.wd-root')
          const narrow = !!(root && root.getAttribute('data-narrow'))
          if (narrow) {
            const open = bodyEl && !bodyEl.classList.contains('nav-drawer-open')
            if (bodyEl) bodyEl.classList.toggle('nav-drawer-open', !!open)
            btn.setAttribute('aria-expanded', String(!!open))
            return
          }
          S.ui.refNavOpen = S.ui.refNavOpen === false
          S.ui.leftOpen = S.ui.refNavOpen
          if (typeof panePrefs === 'object' && panePrefs) panePrefs.left = S.ui.leftOpen
          saveUiPrefs()
          if (bodyEl) {
            bodyEl.classList.toggle('nav-collapsed', !S.ui.refNavOpen)
            bodyEl.classList.remove('nav-drawer-open')
          }
          btn.setAttribute('aria-expanded', String(S.ui.refNavOpen))
        },
      }, ic('rows', 14))

      const paintChips = () => {
        chipsHost.innerHTML = ''
        const chips = refFilterChips()
        chipsHost.style.display = chips.length ? '' : 'none'
        for (const c of chips) {
          chipsHost.appendChild(h('button', {
            class: 'wd-chip wd-note-chip',
            type: 'button',
            title: (c.title ? c.title + ' · ' : '') + '点击移除',
            onClick: () => { c.clear(); paintNav(); renderList(); closeNoteNavDrawer() },
          }, c.label, h('span', { class: 'wd-note-chip-x', 'aria-hidden': 'true' }, ' ×')))
        }
      }

      const renderList = () => {
        const top = listEl.scrollTop
        listEl.innerHTML = ''
        const visible = refVisibleRefs()
        appendChildren(listEl, [buildRefItems(visible)])
        listEl.scrollTop = top
        scopeTitle.textContent = refScopeLabel()
        scopeCount.textContent = refHasPrimaryFilter() ? `共 ${visible.length} 条` : ''
        clearBtn.style.display = refHasPrimaryFilter() ? 'inline-flex' : 'none'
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
        const top = navEl.scrollTop
        navEl.innerHTML = ''
        const refs = S.data.refs || []
        const nodes = refTreeNodes()
        const ctx = refContext()
        const secs = [renderPaneHeader({
          title: '分类', className: 'wd-note-nav-head-u',
          onClose: () => closeOrCollapseLibNav(), closeTitle: '收起分类目录', closeClass: 'wd-note-nav-close', closeKey: 'lib-left',
        })]

        secs.push(h('div', { class: 'wd-note-nav-sec' },
          h('div', { class: 'wd-note-nav-title' }, '范围'),
          h('button', {
            class: 'wd-note-nav-item' + (!S.ui.refCollectionKey ? ' active' : ''),
            type: 'button', dataset: { refScope: 'all' },
            title: '不限集合，显示项目文献池里的全部文献',
            onClick: () => onPick('collection', ''),
          }, h('span', { class: 'wd-note-nav-label' }, '全部文献'), h('span', { class: 'wd-note-nav-n' }, String(refs.length))),
        ))

        const collSec = h('div', { class: 'wd-note-nav-sec' }, h('div', { class: 'wd-note-nav-title' }, 'Zotero 集合'))
        if (!nodes.length) {
          collSec.appendChild(emptyState({ compact: true, title: S.data.project && S.data.project.zotero && S.data.project.zotero.collectionKey ? '同步 Zotero 后显示集合目录' : '尚未绑定 Zotero 集合' }))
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
                  title: collapsed ? '展开子集合' : '折叠子集合',
                  'aria-label': collapsed ? '展开子集合' : '折叠子集合',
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
                class: 'wd-note-nav-item' + (S.ui.refCollectionKey === node.key ? ' active' : ''),
                type: 'button', dataset: { collectionKey: node.key },
                title: (node.name || '未命名集合') + (children.length ? '（含子集合）' : ''),
                onClick: () => onPick('collection', node.key),
              }, h('span', { class: 'wd-note-nav-label' }, node.name || '未命名集合'), h('span', { class: 'wd-note-nav-n' }, String(count))),
            ))
            if (!collapsed) for (const ch of children) walk(ch, depth + 1)
          }
          for (const r of roots) walk(r, 0)
          appendChildren(collSec, rows)
        }
        secs.push(collSec)

        const typeCounts = new Map()
        for (const r of refs) {
          const k = r.itemType || ''
          typeCounts.set(k, (typeCounts.get(k) || 0) + 1)
        }
        const typeSec = h('div', { class: 'wd-note-nav-sec' }, h('div', { class: 'wd-note-nav-title' }, '类型（可多选）'))
        if (!typeCounts.size) typeSec.appendChild(emptyState({ compact: true, title: '同步文献后显示类型' }))
        else {
          const entries = [...typeCounts.entries()].sort((a, b) => b[1] - a[1] || refTypeLabel(a[0]).localeCompare(refTypeLabel(b[0]), 'zh'))
          for (const [type, count] of entries) {
            const active = (S.ui.refTypeFilters || []).includes(type)
            typeSec.appendChild(h('button', {
              class: 'wd-note-nav-item' + (active ? ' active' : ''),
              type: 'button', dataset: { refType: type },
              title: `类型：${refTypeLabel(type)}（可与其它筛选叠加）`,
              onClick: () => onPick('type', type),
            }, h('span', { class: 'wd-note-nav-label' }, refTypeLabel(type)), h('span', { class: 'wd-note-nav-n' }, String(count))))
          }
        }
        secs.push(typeSec)

        const tagCounts = new Map()
        for (const r of refs) {
          for (const tag of (Array.isArray(r.tags) ? r.tags : [])) {
            if (typeof tag !== 'string' || !tag) continue
            tagCounts.set(tag, (tagCounts.get(tag) || 0) + 1)
          }
        }
        const tagSec = h('div', { class: 'wd-note-nav-sec' }, h('div', { class: 'wd-note-nav-title' }, '主题标签（可多选）'))
        if (!tagCounts.size) tagSec.appendChild(emptyState({ compact: true, title: '文献还没有 Zotero 标签' }))
        else {
          const entries = [...tagCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh')).slice(0, 30)
          for (const [tag, count] of entries) {
            const active = (S.ui.refTagFilters || []).includes(tag)
            tagSec.appendChild(h('button', {
              class: 'wd-note-nav-item' + (active ? ' active' : ''),
              type: 'button', dataset: { refTag: tag },
              title: `主题标签 #${tag}：${count} 条（多选为同时包含）`,
              onClick: () => onPick('tag', tag),
            }, h('span', { class: 'wd-note-nav-label' }, '#' + tag), h('span', { class: 'wd-note-nav-n' }, String(count))))
          }
        }
        secs.push(tagSec)

        const chapterTitle = ctx.hit && ctx.hit.node ? (ctx.hit.node.title || '未命名章节') : ''
        const chapterSec = h('div', { class: 'wd-note-nav-sec' }, h('div', { class: 'wd-note-nav-title' }, '所选章节'))
        if (ctx.hit) chapterSec.appendChild(h('div', { class: 'wd-ref-chapter-name', title: chapterTitle }, chapterTitle))
        else chapterSec.appendChild(emptyState({ compact: true, title: '先在 ② 大纲里选一个章节' }))
        chapterSec.appendChild(h('button', {
          class: 'wd-note-nav-item' + (S.ui.refOnlyChapter ? ' active' : ''),
          type: 'button', dataset: { refFlag: 'chapter' },
          disabled: !ctx.hit,
          title: ctx.hit ? `只看已加入所选章节「${chapterTitle}」可引范围的资料` : '先选一个章节',
          onClick: () => onPick('chapter'),
        }, h('span', { class: 'wd-note-nav-label' }, '可引范围'), h('span', { class: 'wd-note-nav-n' }, String(ctx.chapterKeys.size))))
        chapterSec.appendChild(h('button', {
          class: 'wd-note-nav-item' + (S.ui.refOnlyCited ? ' active' : ''),
          type: 'button', dataset: { refFlag: 'cited' },
          disabled: !ctx.hit,
          title: ctx.hit ? `只看所选章节「${chapterTitle}」正文已经引用过的资料` : '先选一个章节',
          onClick: () => onPick('cited'),
        }, h('span', { class: 'wd-note-nav-label' }, '已引用'), h('span', { class: 'wd-note-nav-n' }, String(ctx.cited.size))))
        secs.push(chapterSec)

        appendChildren(navEl, secs)
        navEl.scrollTop = top
      }

      libListRefresh = renderList
      libNavRefresh = paintNav
      libBarRefresh = null
      search.addEventListener('input', () => { S.ui.refFilter = search.value; renderList() })
      paintNav()
      renderList()
      const navBackdrop = h('div', { class: 'wd-note-nav-backdrop', 'aria-hidden': 'true', onClick: () => closeNoteNavDrawer() })
      return [
        navEl,
        navBackdrop,
        h('div', { class: 'wd-left-col wd-note-list-col wd-ref-list-col' },
          h('div', { class: 'wd-note-list-head' },
            navToggle,
            h('div', { class: 'wd-note-list-head-main' }, scopeTitle, scopeCount),
            clearBtn,
          ),
          chipsHost,
          h('div', { class: 'wd-left-tools wd-note-tools-row' }, search, sortSel),
          h('div', { class: 'wd-left-tools wd-note-actions-row wd-ref-sync-row' },
            h('button', { class: 'wd-btn wd-btn-sm', dataset: { refSyncZotero: '1' }, onClick: () => syncRefsFromZotero(), title: '从 Zotero 集合同步文献，并刷新集合目录与文献归属（只同步书目，不改你写的内容）' }, ic('refresh', 13), '同步 Zotero'),
            syncLbl,
          ),
          listEl,
        ),
      ]
    }

    /* ───── 资料页签：本机文件（研究记录 / 实验报告 / 数据表 / 访谈稿等） ───── */

    const FILE_POOL_TYPES = Object.freeze([['doc', '文档'], ['sheet', '表格'], ['text', '文本'], ['image', '图片'], ['other', '其他']])

    function filePoolTypeLabel(t) {
      const hit = FILE_POOL_TYPES.find(x => x[0] === t)
      return hit ? hit[1] : '其他'
    }

    /** 资料分类（按扩展名 / MIME 判断；与服务端 inferKind / inferMime 的口径一致）。 */
    function filePoolTypeOf(file) {
      const k = file && file.kind ? String(file.kind) : ''
      const name = String((file && (file.name || file.relPath)) || '').toLowerCase()
      const mime = String((file && file.mime) || '').toLowerCase()
      if (k === 'image' || /^image\//.test(mime)) return 'image'
      if (/\.(csv|tsv|xlsx|xls|numbers)$/.test(name) || /spreadsheet|text\/csv|tab-separated/.test(mime)) return 'sheet'
      if (k === 'pdf' || k === 'docx' || k === 'doc') return 'doc'
      if (k === 'markdown' || k === 'txt' || /\.(md|markdown|txt|json|log)$/.test(name) || /^text\/(plain|markdown)/.test(mime)) return 'text'
      return 'other'
    }

    function fileTypeBadgeLabel(file) {
      const t = filePoolTypeOf(file)
      if (t === 'sheet') return '表格'
      if (t === 'other') return '文件'
      if (typeof kindLabel === 'function') return kindLabel(file && file.kind)
      return String((file && file.kind) || '文件').toUpperCase()
    }

    function fileVisibleFiles() {
      const q = String(S.ui.fileFilter || '').trim().toLowerCase()
      const tf = S.ui.fileTypeFilter || ''
      return (S.data.files || []).filter(f => {
        if (tf && filePoolTypeOf(f) !== tf) return false
        if (q && (String(f.name || '') + ' ' + String(f.relPath || '')).toLowerCase().indexOf(q) < 0) return false
        return true
      })
    }

    function fileScopeLabel() {
      const t = S.ui.fileTypeFilter || ''
      return t ? '资料 · ' + filePoolTypeLabel(t) : '全部资料'
    }

    function buildFileItems(list = fileVisibleFiles()) {
      const all = S.data.files || []
      if (!list.length) {
        if (all.length && (S.ui.fileTypeFilter || String(S.ui.fileFilter || '').trim())) {
          return emptyState({ icon: 'search', title: '当前筛选下还没有资料', hint: '可以在左栏取消筛选，或点上方「清除筛选」。' })
        }
        if (all.length) return emptyState({ icon: 'search', title: '没有匹配的资料。' })
        return emptyState({ icon: 'folder', title: '还没有资料', hint: '研究记录、实验报告、数据表、访谈稿等放在这里：点「导入文件」把文件归档到项目，可预览、整份导入为笔记、挑选段落或导入为章节大纲。' })
      }
      const sorted = [...list].sort((a, b) => String(b.createdAt || b.uploadedAt || '').localeCompare(String(a.createdAt || a.uploadedAt || '')))
      return sorted.map(file => h('div', {
        class: 'wd-listitem' + (isActiveLibDetail('file', file.id) ? ' active' : ''),
        dataset: { fileRow: file.id },
        onClick: () => openLibDetail('file', file.id),
      },
        h('div', { class: 't' }, file.name || file.relPath || file.id),
        h('div', { class: 's' },
          h('span', { class: 'wd-badge', title: file.relPath || file.name }, fileTypeBadgeLabel(file)),
          h('span', null, fmtSize(file.size)),
          file.createdAt ? h('span', null, fmtTime(file.createdAt)) : null,
          file.hasText ? h('span', { class: 'wd-badge wd-badge-accent', title: '已提取可编辑文字，可用于导入笔记或章节大纲' }, '可提取文字') : null,
        ),
      ))
    }

    function renderFilesTab() {
      const navEl = h('aside', { class: 'wd-note-nav wd-ref-nav wd-file-nav wd-scroll', 'aria-label': '资料分类' })
      const search = h('input', { class: 'wd-input', placeholder: '筛选资料（文件名 / 路径）…', style: { flex: 1, minWidth: '100px' }, value: S.ui.fileFilter || '', 'data-focus-key': 'filter-files' })
      const listEl = h('div', { class: 'wd-left-list wd-scroll', 'data-scroll-key': 'list-files' })
      const scopeTitle = h('span', { class: 'wd-note-scope-title' })
      const scopeCount = h('span', { class: 'wd-note-scope-count' })
      const clearBtn = h('button', { class: 'wd-linkbtn', title: '回到全部资料并清除筛选', onClick: () => { S.ui.fileFilter = ''; S.ui.fileTypeFilter = ''; search.value = ''; paintNav(); renderList(); closeNoteNavDrawer() } }, '清除筛选')
      const navToggle = h('button', {
        class: 'wd-iconbtn wd-note-nav-toggle',
        type: 'button',
        title: '收起 / 展开资料分类',
        'aria-label': '收起或展开资料分类',
        'aria-expanded': String(S.ui.refNavOpen !== false),
        onClick: e => {
          const btn = e.currentTarget
          const bodyEl = btn.closest('.wd-lib-body')
          const root = btn.closest('.wd-root')
          const narrow = !!(root && root.getAttribute('data-narrow'))
          if (narrow) {
            const open = bodyEl && !bodyEl.classList.contains('nav-drawer-open')
            if (bodyEl) bodyEl.classList.toggle('nav-drawer-open', !!open)
            btn.setAttribute('aria-expanded', String(!!open))
            return
          }
          S.ui.refNavOpen = S.ui.refNavOpen === false
          S.ui.leftOpen = S.ui.refNavOpen
          if (typeof panePrefs === 'object' && panePrefs) panePrefs.left = S.ui.leftOpen
          saveUiPrefs()
          if (bodyEl) {
            bodyEl.classList.toggle('nav-collapsed', !S.ui.refNavOpen)
            bodyEl.classList.remove('nav-drawer-open')
          }
          btn.setAttribute('aria-expanded', String(S.ui.refNavOpen))
        },
      }, ic('rows', 14))

      const renderList = () => {
        const top = listEl.scrollTop
        listEl.innerHTML = ''
        const visible = fileVisibleFiles()
        appendChildren(listEl, [buildFileItems(visible)])
        listEl.scrollTop = top
        scopeTitle.textContent = fileScopeLabel()
        scopeCount.textContent = (S.ui.fileTypeFilter || String(S.ui.fileFilter || '').trim()) ? `共 ${visible.length} 条` : ''
        clearBtn.style.display = (S.ui.fileTypeFilter || String(S.ui.fileFilter || '').trim()) ? 'inline-flex' : 'none'
      }

      const onPick = t => {
        S.ui.fileTypeFilter = S.ui.fileTypeFilter === t ? '' : t
        paintNav()
        renderList()
        closeNoteNavDrawer()
      }

      const paintNav = () => {
        const top = navEl.scrollTop
        navEl.innerHTML = ''
        const all = S.data.files || []
        const secs = [renderPaneHeader({
          title: '分类', className: 'wd-note-nav-head-u',
          onClose: () => closeOrCollapseLibNav(), closeTitle: '收起分类目录', closeClass: 'wd-note-nav-close', closeKey: 'lib-left',
        })]
        secs.push(h('div', { class: 'wd-note-nav-sec' },
          h('div', { class: 'wd-note-nav-title' }, '范围'),
          h('button', {
            class: 'wd-note-nav-item' + (!S.ui.fileTypeFilter ? ' active' : ''),
            type: 'button', dataset: { fileScope: 'all' },
            title: '不限类型，显示项目里的全部资料（研究记录、实验报告、数据表、访谈稿等）',
            onClick: () => onPick(''),
          }, h('span', { class: 'wd-note-nav-label' }, '全部资料'), h('span', { class: 'wd-note-nav-n' }, String(all.length))),
        ))
        const counts = new Map()
        for (const f of all) { const t = filePoolTypeOf(f); counts.set(t, (counts.get(t) || 0) + 1) }
        const typeSec = h('div', { class: 'wd-note-nav-sec' }, h('div', { class: 'wd-note-nav-title' }, '类型'))
        if (!all.length) typeSec.appendChild(emptyState({ compact: true, title: '导入资料后显示类型' }))
        else {
          for (const [t, label] of FILE_POOL_TYPES) {
            const n = counts.get(t) || 0
            typeSec.appendChild(h('button', {
              class: 'wd-note-nav-item' + (S.ui.fileTypeFilter === t ? ' active' : ''),
              type: 'button', dataset: { fileType: t },
              disabled: !n,
              title: `只看${label}类资料`,
              onClick: () => onPick(t),
            }, h('span', { class: 'wd-note-nav-label' }, label), h('span', { class: 'wd-note-nav-n' }, String(n))))
          }
        }
        secs.push(typeSec)
        secs.push(h('div', { class: 'wd-note-nav-sec' },
          h('div', { class: 'wd-note-nav-title' }, '说明'),
          h('div', { class: 'wd-set-row-d' }, '资料不做版本快照；删除会移入项目回收站。文献（Zotero）在「文献」页签。'),
        ))
        appendChildren(navEl, secs)
        navEl.scrollTop = top
      }

      libListRefresh = renderList
      libNavRefresh = paintNav
      libBarRefresh = null
      search.addEventListener('input', () => { S.ui.fileFilter = search.value; renderList() })
      paintNav()
      renderList()
      const navBackdrop = h('div', { class: 'wd-note-nav-backdrop', 'aria-hidden': 'true', onClick: () => closeNoteNavDrawer() })
      return [
        navEl,
        navBackdrop,
        h('div', { class: 'wd-left-col wd-note-list-col wd-ref-list-col wd-file-list-col' },
          h('div', { class: 'wd-note-list-head' },
            navToggle,
            h('div', { class: 'wd-note-list-head-main' }, scopeTitle, scopeCount),
            clearBtn,
          ),
          h('div', { class: 'wd-left-tools wd-note-tools-row' }, search),
          h('div', { class: 'wd-left-tools wd-note-actions-row wd-ref-sync-row' },
            h('button', { class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', dataset: { fileUpload: '1' }, title: '打开导入中心（本机文件区）：导入文件或整个文件夹归档', 'aria-haspopup': 'dialog', onClick: () => openImportCenter('files') }, ic('upload', 13), '导入文件'),
            h('span', { class: 'wd-faint', title: '研究记录、实验报告、数据表、访谈稿等都可以放在这里' }, '归档到本项目'),
          ),
          listEl,
        ),
      ]
    }

    function buildRefItems(list = refVisibleRefs()) {
      const ctx = refContext()
      if (!list.length) {
        if (S.data.refs.length && (refHasPrimaryFilter() || S.ui.refFilter.trim())) {
          return emptyState({ icon: 'search', title: '当前筛选下还没有文献', hint: '可以在左栏取消筛选，或点上方「清除筛选」。' })
        }
        if (S.data.refs.length) return emptyState({ icon: 'search', title: '没有匹配的文献。' })
        return S.data.project && S.data.project.zotero?.collectionKey
          ? emptyState({ icon: 'book', title: 'Zotero 集合中还没有文献', hint: `在 Zotero 中给集合「${S.data.project.name}」添加文献后，点击「同步」。` })
          : emptyState({ icon: 'book', title: '暂无文献。' })
      }
      const chapterTitle = ctx.hit && ctx.hit.node ? (ctx.hit.node.title || '未命名章节') : '所选章节'
      return list.map(r => {
        const workers = (r.creators || []).map(c => c.lastName || c.name || c.firstName || '').filter(Boolean)
        return h('div', {
          class: 'wd-listitem' + (isActiveLibDetail('ref', r.key) ? ' active' : ''),
          dataset: { refKey: r.key },
          onClick: () => openLibDetail('ref', r.key),
        },
          h('div', { class: 't' }, r.title || r.key),
          h('div', { class: 's' },
            h('span', null, `${workers.slice(0, 2).join(', ') || '佚名'} · ${fmtRefDate(r.date)}`),
            h('span', { class: 'wd-badge', title: r.itemType || '' }, refTypeLabel(r.itemType)),
            (() => {
              const ftBadge = typeof refFulltextListBadge === 'function' ? refFulltextListBadge(r.key) : null
              if (!ftBadge) return null
              const toneCls = ftBadge.tone === 'accent' ? ' wd-badge-accent' : ftBadge.tone === 'warn' ? ' wd-badge-warn' : ''
              return h('span', { class: 'wd-badge' + toneCls, title: ftBadge.title }, ftBadge.label)
            })(),
            r.status === 'leftProject' ? h('span', { class: 'wd-badge wd-badge-warn', title: '仍在你 Zotero 的文献库里，只是不在本项目绑定的集合中；保留在资料池，引用不受影响；移回集合后下次同步自动恢复' }, '已移出项目集合') : null,
            r.status === 'missing' ? h('span', { class: 'wd-badge wd-badge-err', title: 'Zotero 里已查不到这条文献（可能已移入回收站或删除）；记录与引用都保留，恢复条目后下次同步自动回到正常' }, '已不在 Zotero') : null,
            r.attachmentChangedAt ? h('span', { class: 'wd-badge wd-badge-warn', title: ({ replaced: 'PDF 附件已更换：旧批注的打开链接会改为打开文献条目，不再跳旧 PDF', removed: '有附件被移除：旧批注的打开链接可能改为打开文献条目，请核对', modified: '附件大小或类型有变，可能已重新识别或增删页：已导入的批注页码可能偏移，请核对', added: '新增了附件；已导入的批注与截图不受影响' })[r.attachmentChangeKind] || '附件有变化，请核对附件与批注位置' }, r.attachmentChangeKind === 'modified' ? '附件可能有变' : '附件已变更') : null,
            ctx.cited.has(r.key) ? h('span', { class: 'wd-badge wd-badge-ok', title: `所选章节「${chapterTitle}」正文已引用这条文献` }, '已引用') : null,
            ctx.chapterKeys.has(r.key) ? h('span', { class: 'wd-badge wd-badge-accent', title: `已加入所选章节「${chapterTitle}」的可引范围` }, '章节可引') : null,
          ),
        )
      })
    }
