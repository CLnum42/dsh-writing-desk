    /* ───────────────────────── render: library mode (notes / files / refs) ───────────────────────── */

    let libListRefresh = null   // 当前资料库列表的局部重绘（由各 tab 渲染时登记）
    let libBarRefresh = null    // 当前批量操作条的局部重绘
    let noteRowEls = new Map()  // noteId -> { cb, row }（当前笔记列表里已渲染的行，用于就地更新勾选状态）
    let noteGroupEls = new Map() // 分组名 -> { cb, ids }（当前列表里的分组头复选框）
    let noteShownIds = []        // 当前清单里可见（已过筛选 / 搜索 / 主题）的笔记 id，供「全选当前」用

    function renderLibrary() {
      return h('div', { class: 'wd-lib', 'data-region': 'lib' }, buildLibraryInner())
    }

    function buildLibraryInner() {
      const tabs = [['notes', '笔记', S.data.notes.length], ['files', '资料', S.data.files.length], ['refs', '文献', S.data.refs.length]]
      // 右栏：当前条目的阅读 / 编辑区（点列表条目只换右栏，不再弹窗，方便连续切换）
      const detail = S.ui.libDetail ? renderLibDetail() : null
      const board = S.ui.libTab === 'notes' && S.ui.noteView === 'board'
      return [
        h('div', { class: 'wd-lib-nav' },
          tabs.map(([k, label, n]) => h('button', {
            class: 'wd-lib-tab' + (S.ui.libTab === k ? ' active' : ''),
            onClick: () => switchLibTab(k),
          }, label, h('span', { class: 'wd-lib-count' }, String(n)))),
          S.ui.libTab === 'notes' ? noteViewSwitch() : null,
          h('span', { class: 'grow' }),
          h('span', { class: 'wd-faint' }, board
            ? '整理：按主题分列，拖动归类与排序；一列理顺了，点列头图标提升为大纲骨架。'
            : '在这里整理、导入和管理材料；写作时在右侧「本章材料」按章节取用。'),
        ),
        h('div', { class: 'wd-lib-body' + (detail ? ' has-detail' : '') + (board ? ' board' : '') },
          S.ui.libTab === 'notes' ? renderNotesTab() : S.ui.libTab === 'files' ? renderFilesTab() : renderRefsTab(),
          detail,
        ),
      ]
    }

    /** 笔记页的呈现方式：清单（列表）/ 整理（按主题分列的卡片墙，见 19n-organize-board.js）。 */
    function noteViewSwitch() {
      const board = S.ui.noteView === 'board'
      return h('div', { class: 'wd-seg wd-lib-viewseg', role: 'group', 'aria-label': '笔记呈现方式' },
        h('button', { class: 'wd-seg-btn' + (board ? '' : ' on'), title: '清单：按文献 / 主题 / 颜色分组的列表', onClick: () => setNoteView('list') }, ic('rows', 13), '清单'),
        h('button', { class: 'wd-seg-btn' + (board ? ' on' : ''), title: '整理：按主题分列的卡片墙，可拖动归类、排序，再提升为大纲骨架', onClick: () => setNoteView('board') }, ic('board', 13), '整理'),
      )
    }

    function setNoteView(v) {
      const next = v === 'board' ? 'board' : 'list'
      if (S.ui.noteView === next) return
      S.ui.noteView = next
      saveUiPrefs()
      refreshRegion('lib')
    }

    function libSelect(options, value, title, onChange) {
      const sel = h('select', { class: 'wd-select wd-select-sm', title }, options.map(([v, label]) => h('option', { value: v }, label)))
      sel.value = value
      sel.addEventListener('change', () => onChange(sel.value))
      return sel
    }

    /** 批量操作条：只在有选中项时出现。 */
    function buildBatchBar(kind, rebuild) {
      const sel = kind === 'note' ? S.transient.noteSel : S.transient.fileSel
      if (!sel.size) return null
      const label = kind === 'note' ? '笔记' : '资料'
      const poolCount = kind === 'note' ? [...sel].filter(id => noteHasSourcePool(S.data.notes.find(n => n.id === id))).length : 0
      const mergeGroups = kind === 'note' ? mergeGroupsForSelection() : []
      const mergeCount = mergeGroups.length
      const moreShown = kind === 'note' && noteShownIds.length > sel.size
      return h('div', { class: 'wd-batchbar' },
        h('span', { class: 'wd-batch-count' }, `已选 ${sel.size} 条${label}`),
        moreShown ? h('button', { class: 'wd-linkbtn', title: '把当前筛选 / 搜索结果里的笔记全部勾上', onClick: () => { for (const id of noteShownIds) sel.add(id); rebuild() } }, `全选当前 ${noteShownIds.length} 条`) : null,
        h('button', { class: 'wd-btn wd-btn-sm wd-btn-primary', title: '把选中的项目关联到章节（可多选章节）', onClick: () => openSendToChapterModal(kind) }, ic('link', 12), '发送到章节…'),
        kind === 'note' ? h('button', { class: 'wd-btn wd-btn-sm', title: '给选中的笔记打 / 取消主题（可多选）', onClick: () => openTopicAssignModal([...sel]) }, ic('tag', 12), '打主题…') : null,
        kind === 'note' ? h('button', {
          class: 'wd-btn wd-btn-sm',
          disabled: !mergeCount,
          title: mergeCount ? `把同一页的 Zotero 高亮批注合并成一条笔记（${mergeCount} 组：${mergeGroups.map(g => g.length).join(' + ')} 条）` : '选中的笔记里没有同一页的 2 条以上 Zotero 高亮批注',
          onClick: () => batchMergeSamePage(),
        }, ic('merge', 12), mergeCount ? `合并同页（${mergeCount} 组）` : '合并同页') : null,
        kind === 'note' ? h('button', {
          class: 'wd-btn wd-btn-sm',
          disabled: !poolCount,
          title: poolCount ? `把选中的 ${poolCount} 条来自 Zotero / 资料文件的笔记移出项目，退回候选池（以后在「挑选批注…」里还能重新采纳）` : '选中的都是本地笔记，没有候选池可退',
          onClick: () => batchReturnToPool(),
        }, ic('up', 12), '退回候选池') : null,
        h('button', { class: 'wd-btn wd-btn-sm wd-btn-danger', onClick: () => batchDeleteMaterials(kind) }, ic('trash', 12), '删除'),
        h('span', { class: 'grow' }),
        h('button', { class: 'wd-linkbtn', onClick: () => { sel.clear(); rebuild() } }, '取消选择'),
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

    function notePassesFilter(n, q) {
      const k = S.ui.noteKindFilter
      if (k === 'zotero-note' && n.kind !== 'zotero-note') return false
      if (k === 'zotero-annotation' && n.kind !== 'zotero-annotation') return false
      if (k === 'file' && n.kind !== 'file-block') return false
      if (k === 'local' && (n.kind === 'zotero-note' || n.kind === 'zotero-annotation' || n.kind === 'file-block')) return false
      if (k === 'unused' && usageOf('note', n.id).length) return false
      const cf = S.ui.noteColorFilter
      if (cf && noteColorKeyOf(n) !== cf) return false
      const tf = S.ui.noteTopicFilter
      if (tf === 'none' && noteTopicIds(n).length) return false
      if (tf && tf !== 'none' && !noteTopicIds(n).includes(tf)) return false
      if (!q) return true
      const topicNames = noteTopicIds(n).map(id => (topicById(id) || {}).name || '').join(' ')
      return `${n.title || ''} ${notePlainText(noteText(n))} ${(n.tags || []).join(' ')} ${topicNames}`.toLowerCase().includes(q)
    }

    function sortedNotes(list) {
      const arr = [...list]
      if (S.ui.noteSort === 'title') arr.sort((a, b) => String(a.title || '').localeCompare(String(b.title || ''), 'zh'))
      else if (S.ui.noteSort === 'page') arr.sort((a, b) => ((Number(a.source && a.source.page) || 0) - (Number(b.source && b.source.page) || 0)) || String(a.title || '').localeCompare(String(b.title || ''), 'zh'))
      else arr.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))
      return arr
    }

    /** 分组键：按文献 = 文献标题；按主题 = 第一主题 id（一条笔记只出现在一个组里，避免重复行）；按颜色 = 色块。 */
    function noteGroupKeyOf(n) {
      const mode = S.ui.noteGroupBy
      if (mode === 'color') return noteColorKeyOf(n)
      if (mode === 'topic') return noteTopicIds(n)[0] || ''
      return materialGroupLabel('note', n)
    }

    function noteGroupTitleOf(key) {
      const mode = S.ui.noteGroupBy
      if (mode === 'color') return colorLabel(key === 'none' ? '' : key)
      if (mode === 'topic') {
        const t = key ? topicById(key) : null
        return t ? t.name : '未归类'
      }
      return key
    }

    function renderNotesTab() {
      const board = S.ui.noteView === 'board'
      if (S.ui.noteTopicFilter && S.ui.noteTopicFilter !== 'none' && !topicById(S.ui.noteTopicFilter)) S.ui.noteTopicFilter = ''
      // 整理视图里列就是主题，主题筛选没有意义（也无处可清），进去时直接归零
      if (board) S.ui.noteTopicFilter = ''
      const search = h('input', { class: 'wd-input', placeholder: '筛选笔记（标题 / 内容 / 标签 / 主题）…', style: { flex: 1, minWidth: '110px' }, value: S.ui.noteFilter, 'data-focus-key': 'filter-notes' })
      const kindSel = libSelect([['all', '全部类型'], ['zotero-note', 'Zotero 笔记'], ['zotero-annotation', 'Zotero 批注'], ['file', '文件段落'], ['local', '本地笔记'], ['unused', '未挂到章节']], S.ui.noteKindFilter, '按类型筛选', v => { S.ui.noteKindFilter = v; renderList() })
      const sortSel = libSelect([['updated', '最近更新'], ['title', '标题'], ['page', '页码']], S.ui.noteSort, '排序', v => { S.ui.noteSort = v; renderList() })
      const groupSel = libSelect([['source', '按文献分组'], ['topic', '按主题分组'], ['color', '按颜色分组'], ['none', '不分组']], S.ui.noteGroupBy, '分组方式', v => { S.ui.noteGroupBy = v; S.ui.noteCollapsed = {}; renderList() })
      const topicSel = projectTopics().length
        ? libSelect([['', '全部主题'], ['none', '未归类'], ...projectTopics().map(t => [t.id, t.name])], S.ui.noteTopicFilter, '只看某个主题', v => { S.ui.noteTopicFilter = v; renderList() })
        : null
      const colorHost = h('div', { class: 'wd-colorbar-host' })
      const barHost = h('div', { class: 'wd-batch-host' })
      const listEl = h('div', { class: 'wd-left-list wd-scroll' + (board ? ' wd-board-host' : ''), 'data-scroll-key': 'list-notes' })
      const shown = () => sortedNotes(S.data.notes.filter(n => notePassesFilter(n, S.ui.noteFilter.trim().toLowerCase())))
      const paintColors = () => {
        colorHost.innerHTML = ''
        const counts = new Map()
        for (const n of S.data.notes) {
          const key = noteColorKeyOf(n)
          counts.set(key, (counts.get(key) || 0) + 1)
        }
        if (counts.size < 2) return
        const cur = S.ui.noteColorFilter
        colorHost.appendChild(h('div', { class: 'wd-colorbar' },
          h('button', { class: 'wd-colorpick' + (cur ? '' : ' on'), title: '看全部颜色', onClick: () => { S.ui.noteColorFilter = ''; renderList() } }, '全部'),
          [...counts].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]))).map(([key, n]) => h('button', {
            class: 'wd-colorpick' + (cur === key ? ' on' : ''),
            title: `${colorLabel(key === 'none' ? '' : key)}：${n} 条（点击只看这个颜色）`,
            onClick: () => { S.ui.noteColorFilter = cur === key ? '' : key; renderList() },
          }, colorSwatch(key === 'none' ? '' : key, 11), h('span', { class: 'wd-colorpick-n' }, String(n)))),
        ))
      }
      const renderList = () => {
        const top = listEl.scrollTop
        const left = listEl.scrollLeft
        listEl.innerHTML = ''
        noteRowEls = new Map()
        noteGroupEls = new Map()
        const visible = shown()
        noteShownIds = visible.map(n => n.id)
        appendChildren(listEl, [board ? buildNoteBoard(visible) : buildNoteItems(visible)])
        listEl.scrollTop = top
        listEl.scrollLeft = left
        paintColors()
        if (libBarRefresh) libBarRefresh()
      }
      const updateBar = () => {
        barHost.innerHTML = ''
        const bar = buildBatchBar('note', renderList)
        if (bar) barHost.appendChild(bar)
      }
      libListRefresh = renderList
      libBarRefresh = updateBar
      search.addEventListener('input', () => { S.ui.noteFilter = search.value; renderList() })
      renderList()
      return h('div', { class: 'wd-left-col' },
        h('div', { class: 'wd-left-tools' },
          search,
          kindSel,
          board ? null : sortSel,
          board ? null : groupSel,
          board ? null : topicSel,
          h('button', { class: 'wd-btn wd-btn-sm', onClick: () => openLibDetail('note', null) }, ic('plus', 13), '新建'),
          h('button', {
            class: 'wd-btn wd-btn-sm wd-btn-primary',
            title: '按颜色 / 类型 / 关键词挑选要导入的 Zotero 批注，导入时顺手打上主题',
            onClick: openZoteroPicker,
          }, ic('book', 13), '挑选批注…'),
          h('button', {
            class: 'wd-iconbtn',
            title: '更多：同步 Zotero 改动 / 全部导入 / 管理主题',
            'aria-label': '更多操作',
            onClick: e => openMenu(e.currentTarget, [
              { label: '同步 Zotero 改动…', icon: 'refresh', hint: '先看后更新', onClick: openZoteroSyncModal },
              { label: '全部导入 Zotero 批注', icon: 'book', hint: '不挑选', onClick: importZoteroNotes },
              { label: '管理主题…', icon: 'tag', onClick: () => openTopicManager() },
            ], 'left'),
          }, ic('more', 14)),
        ),
        colorHost,
        barHost,
        listEl,
      )
    }

    function buildNoteItems(list) {
      if (!list.length) return h('div', { class: 'wd-empty' }, S.data.notes.length ? '没有匹配的笔记。' : '还没有笔记。\n可以新建 Markdown 笔记，或点「挑选批注…」从 Zotero 只导入有用的那几条。')
      if (S.ui.noteGroupBy === 'none') return h('div', null, list.map(n => noteRow(n)))
      const groups = new Map()
      for (const n of list) {
        const g = noteGroupKeyOf(n)
        if (!groups.has(g)) groups.set(g, [])
        groups.get(g).push(n)
      }
      let entries = [...groups]
      if (S.ui.noteGroupBy === 'color') {
        entries = entries.sort((a, b) => b[1].length - a[1].length || String(a[0]).localeCompare(String(b[0])))
      } else if (S.ui.noteGroupBy === 'topic') {
        const order = projectTopics().map(t => t.id)
        const rank = k => { if (!k) return 1e9; const i = order.indexOf(k); return i < 0 ? 1e8 : i }
        entries = entries.sort((a, b) => rank(a[0]) - rank(b[0]))
      }
      return h('div', null, entries.map(([g, arr]) => noteGroup(g, arr)))
    }

    /** 让分组头复选框跟随组内勾选情况（全选 / 部分 / 未选）。 */
    function syncGroupCb(label) {
      const g = noteGroupEls.get(label)
      if (!g) return
      const sel = g.ids.filter(id => S.transient.noteSel.has(id)).length
      g.cb.checked = sel === g.ids.length
      g.cb.indeterminate = sel > 0 && sel < g.ids.length
    }

    function noteGroup(key, arr) {
      const collapsed = !!S.ui.noteCollapsed[key]
      const title = noteGroupTitleOf(key)
      const ids = arr.map(n => n.id)
      const cb = h('input', { type: 'checkbox', checked: ids.every(id => S.transient.noteSel.has(id)), title: '全选本组' })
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
          S.ui.noteGroupBy === 'color' ? colorSwatch(key === 'none' ? '' : key, 10) : null,
          h('span', { class: 'wd-lib-grouptitle', title, onClick: toggle }, title),
          h('span', { class: 'wd-mat-count' }, String(arr.length)),
        ),
        collapsed ? null : h('div', null, arr.map(n => noteRow(n))),
      )
    }

    function noteRow(n) {
      const selected = S.transient.noteSel.has(n.id)
      const cb = h('input', { type: 'checkbox', checked: selected, title: '选择' })
      cb.addEventListener('click', e => e.stopPropagation())
      const active = isActiveLibDetail('note', n.id)
      const linkCh = currentChapterForLink()
      const linkedHere = !!(linkCh && (linkCh.noteIds || []).includes(n.id))
      const linkBtn = h('button', {
        class: 'wd-iconbtn wd-li-link' + (linkedHere ? ' linked' : ''),
        title: !linkCh ? '先在写作模式选择一个章节' : linkedHere ? `已关联到「${linkCh.title}」（点击取消）` : `加入「${linkCh.title}」的材料（不写入正文）`,
        'aria-label': linkedHere ? '取消关联当前章节' : '加入当前章节材料',
        disabled: !linkCh,
        onClick: e => { e.stopPropagation(); toggleChapterLinkNote(n.id) },
      }, ic(linkedHere ? 'check' : 'plus', 13))
      const color = noteColorOf(n)
      const row = h('div', { class: 'wd-listitem wd-li-sel' + (selected ? ' selected' : '') + (active ? ' active' : ''), dataset: { noteId: n.id } },
        cb,
        h('div', { class: 'wd-li-main', onClick: () => openLibDetail('note', n.id) },
          h('div', { class: 't' }, n.title || '未命名笔记'),
          h('div', { class: 's' },
            color ? colorSwatch(color, 9) : null,
            n.kind === 'zotero-annotation' ? h('span', { class: 'wd-badge wd-badge-accent' }, 'Zotero 批注')
              : n.kind === 'zotero-note' ? h('span', { class: 'wd-badge wd-badge-accent' }, 'Zotero 笔记')
                : n.kind === 'file-block' ? h('span', { class: 'wd-badge wd-badge-accent', title: (n.source && n.source.fileName) || '' }, '文件段落')
                  : h('span', { class: 'wd-badge' }, '笔记'),
            isNoteTruncated(n) ? h('span', { class: 'wd-badge wd-badge-err', title: '导入时只拿到一小段内容，可能被截断' }, '内容异常') : null,
            n.edited ? h('span', { class: 'wd-badge wd-badge-warn', title: '你手动修改过，重新导入 Zotero 时会保留你的修改' }, '已修改') : null,
            usageBadges('note', n.id),
            noteTopicChips(n, 3),
            (n.tags || []).slice(0, 2).map(t => h('span', null, '#' + t)),
            h('span', null, fmtTime(n.updatedAt)),
          ),
          h('div', { class: 'x' }, notePlainText(noteText(n)).slice(0, 90)),
        ),
        linkBtn,
      )
      noteRowEls.set(n.id, { cb, row })
      cb.addEventListener('change', () => {
        if (cb.checked) S.transient.noteSel.add(n.id); else S.transient.noteSel.delete(n.id)
        row.classList.toggle('selected', cb.checked)
        syncGroupCb(noteGroupKeyOf(n))
        if (libBarRefresh) libBarRefresh()
      })
      return row
    }

    /* —— 资料 —— */

    function dragHasFiles(e) {
      const t = e.dataTransfer && e.dataTransfer.types
      return !!t && Array.prototype.includes.call(t, 'Files')
    }

    function sortedFiles(list) {
      const arr = [...list]
      if (S.ui.fileSort === 'size') arr.sort((a, b) => (Number(b.size) || 0) - (Number(a.size) || 0))
      else if (S.ui.fileSort === 'updated') arr.sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')))
      else arr.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'zh'))
      return arr
    }

    function renderFilesTab() {
      const search = h('input', { class: 'wd-input', placeholder: '筛选资料（文件名 / 路径）…', style: { flex: 1, minWidth: '90px' }, value: S.ui.fileFilter, 'data-focus-key': 'filter-files' })
      const sortSel = libSelect([['name', '按名称'], ['size', '按大小'], ['updated', '最近更新']], S.ui.fileSort, '排序', v => { S.ui.fileSort = v; renderList() })
      const barHost = h('div', { class: 'wd-batch-host' })
      const listEl = h('div', { class: 'wd-left-list wd-scroll', 'data-scroll-key': 'list-files' })
      const shown = () => {
        const q = S.ui.fileFilter.trim().toLowerCase()
        return sortedFiles(S.data.files.filter(f => !q || `${f.name} ${f.relPath || ''}`.toLowerCase().includes(q)))
      }
      const renderList = () => {
        const top = listEl.scrollTop
        listEl.innerHTML = ''
        appendChildren(listEl, [buildFileItems(shown())])
        listEl.scrollTop = top
        if (libBarRefresh) libBarRefresh()
      }
      const updateBar = () => {
        barHost.innerHTML = ''
        const b = buildBatchBar('file', renderList)
        if (b) barHost.appendChild(b)
      }
      libListRefresh = renderList
      libBarRefresh = updateBar
      search.addEventListener('input', () => { S.ui.fileFilter = search.value; renderList() })
      renderList()
      const p = S.transient.importProgress
      const bar = p
        ? h('div', { class: 'wd-import-bar' },
            h('span', null, p.cancelling ? `正在取消…（已完成 ${p.done}/${p.total}）` : `正在导入 ${p.done}/${p.total}：${p.name || ''}`),
            h('span', { class: 'grow' }),
            h('button', { class: 'wd-linkbtn', disabled: !!p.cancelling, onClick: () => { if (p.cancel) p.cancel() } }, '取消'))
        : null
      const wrap = h('div', {
        class: 'wd-left-col wd-dropzone',
        onDragover: e => { if (dragHasFiles(e)) { e.preventDefault(); wrap.classList.add('over') } },
        onDragleave: e => { if (!wrap.contains(e.relatedTarget)) wrap.classList.remove('over') },
        onDrop: e => {
          if (!dragHasFiles(e)) return
          e.preventDefault()
          wrap.classList.remove('over')
          const list = [...(e.dataTransfer.files || [])]
          if (list.length) importFileList(list, false)
        },
      },
        h('div', { class: 'wd-left-tools', style: { flexWrap: 'wrap' } },
          search,
          sortSel,
          h('button', { class: 'wd-btn wd-btn-sm', onClick: () => pickFiles(false), title: '上传一个或多个文件（Word/PDF/文本/图片/音频/视频）', disabled: S.transient._importingFiles }, ic('upload', 13), '上传文件'),
          h('button', { class: 'wd-btn wd-btn-sm', onClick: () => pickFiles(true), title: '导入整个文件夹（含子文件夹）作为资料/数据来源', disabled: S.transient._importingFiles }, ic('folder', 13), '导入文件夹'),
        ),
        bar,
        barHost,
        listEl,
        h('div', { class: 'wd-drop-hint' }, '松开鼠标，把文件上传到资料库'),
      )
      return wrap
    }

    function buildFileItems(list) {
      if (!list.length) {
        return h('div', { class: 'wd-empty' }, S.data.files.length ? '没有匹配的资料。' : '还没有本地资料。\n支持 Word / PDF / 纯文本 / Markdown / 图片 / 音频 / 视频等本地文件和整个文件夹：\n可点击「上传文件」「导入文件夹」，或直接把文件拖到这里。')
      }
      return list.map(f => {
        const selected = S.transient.fileSel.has(f.id)
        const cb = h('input', { type: 'checkbox', checked: selected, title: '选择' })
        cb.addEventListener('click', e => e.stopPropagation())
        const active = isActiveLibDetail('file', f.id)
        const row = h('div', { class: 'wd-listitem wd-li-sel' + (selected ? ' selected' : '') + (active ? ' active' : ''), dataset: { fileId: f.id } },
          cb,
          h('div', { class: 'wd-li-main', onClick: () => openLibDetail('file', f.id) },
            h('div', { class: 't', title: f.relPath || f.name }, f.name),
            f.relPath && f.relPath.includes('/') ? h('div', { class: 'wd-faint', style: { fontSize: '11px', marginTop: '1px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }, title: f.relPath }, f.relPath) : null,
            h('div', { class: 's' },
              h('span', { class: 'wd-badge' }, kindLabel(f.kind)),
              h('span', null, fmtSize(f.size)),
              f.hasText || f.text ? h('span', { class: 'wd-badge wd-badge-accent' }, '已提取文字') : null,
              usageBadges('file', f.id),
              PICKER_FILE_KINDS.includes(f.kind)
                ? h('button', {
                    class: 'wd-linkbtn',
                    title: '把这份文件切成段落，只挑有用的导入为笔记',
                    onClick: e => { e.stopPropagation(); openZoteroPicker({ fileId: f.id }) },
                  }, '挑选笔记…')
                : null,
            ),
            f.text ? h('div', { class: 'x' }, f.text.replace(/\s+/g, ' ').slice(0, 80)) : null,
          ),
        )
        cb.addEventListener('change', () => {
          if (cb.checked) S.transient.fileSel.add(f.id); else S.transient.fileSel.delete(f.id)
          row.classList.toggle('selected', cb.checked)
          if (libBarRefresh) libBarRefresh()
        })
        return row
      })
    }

    /* —— 文献 —— */

    function renderRefsTab() {
      const search = h('input', { class: 'wd-input', placeholder: '筛选文献（标题 / 作者 / 年份 / 类型 / 键）…', style: { flex: 1, minWidth: '110px' }, value: S.ui.refFilter, 'data-focus-key': 'filter-refs' })
      const sortSel = libSelect([['year', '年份（新→旧）'], ['yearAsc', '年份（旧→新）'], ['title', '标题']], S.ui.refSort, '排序', v => { S.ui.refSort = v; renderList() })
      const syncLbl = h('span', { class: 'wd-faint', style: { fontSize: '11.5px', whiteSpace: 'nowrap' } }, S.data.project && S.data.project.lastSyncAt ? `同步于 ${fmtTime(S.data.project.lastSyncAt)}` : '尚未同步')
      const listEl = h('div', { class: 'wd-left-list wd-scroll', 'data-scroll-key': 'list-refs' })
      const renderList = () => {
        const top = listEl.scrollTop
        listEl.innerHTML = ''
        appendChildren(listEl, [buildRefItems()])
        listEl.scrollTop = top
      }
      libListRefresh = renderList
      libBarRefresh = null
      search.addEventListener('input', () => { S.ui.refFilter = search.value; renderList() })
      renderList()
      return h('div', { class: 'wd-left-col' },
        h('div', { class: 'wd-left-tools' },
          search,
          sortSel,
          h('button', { class: 'wd-btn wd-btn-sm', onClick: syncRefsFromZotero, title: '重新从 Zotero 集合同步文献' }, ic('refresh', 13), '同步'),
          syncLbl,
        ),
        listEl,
      )
    }

    function buildRefItems() {
      const q = S.ui.refFilter.trim().toLowerCase()
      const workers = (r) => (r.creators || []).map(c => c.lastName || c.name || c.firstName || '').filter(Boolean)
      const hit = findChapter(S.data.outline, S.ui.selectedChapterId)
      const chapterKeys = new Set(hit ? (hit.node.refKeys || []) : [])
      const cited = hit ? citedKeysOf(hit.node) : new Set()
      const list = S.data.refs.filter(r => {
        if (!q) return true
        return `${r.title} ${workers(r).join(' ')} ${r.date} ${r.publication} ${r.key} ${refTypeLabel(r.itemType)}`.toLowerCase().includes(q)
      })
      list.sort((a, b) => {
        if (S.ui.refSort === 'title') return String(a.title || '').localeCompare(String(b.title || ''), 'zh')
        const ya = refYear(a), yb = refYear(b)
        return S.ui.refSort === 'yearAsc' ? ya - yb : yb - ya
      })
      if (!list.length) {
        return h('div', { class: 'wd-empty' }, S.data.refs.length ? '没有匹配的文献。' : S.data.project && S.data.project.zotero?.collectionKey
          ? `Zotero 集合中还没有文献。\n在 Zotero 中给集合「${S.data.project.name}」添加文献后，点击「同步」。`
          : '暂无文献。')
      }
      return list.map(r => h('div', { class: 'wd-listitem' + (isActiveLibDetail('ref', r.key) ? ' active' : ''), onClick: () => openLibDetail('ref', r.key) },
        h('div', { class: 't' }, r.title || r.key),
        h('div', { class: 's' },
          h('span', null, `${workers(r).slice(0, 2).join(', ') || '佚名'} · ${fmtRefDate(r.date)}`),
          h('span', { class: 'wd-badge', title: r.itemType || '' }, refTypeLabel(r.itemType)),
          cited.has(r.key) ? h('span', { class: 'wd-badge wd-badge-ok', title: '当前章节正文已引用这篇文献' }, '本章已引') : null,
          chapterKeys.has(r.key) ? h('span', { class: 'wd-badge wd-badge-accent', title: '当前章节的可引范围包含这篇文献' }, '本章限定') : null,
        ),
      ))
    }
