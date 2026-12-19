    /* ───────────────────────── render: library mode (notes / files / refs) ───────────────────────── */

    let libListRefresh = null   // 当前资料库列表的局部重绘（由各 tab 渲染时登记）
    let libBarRefresh = null    // 当前批量操作条的局部重绘
    let noteRowEls = new Map()  // noteId -> { cb, row }（当前笔记列表里已渲染的行，用于就地更新勾选状态）
    let noteGroupEls = new Map() // 分组名 -> { cb, ids }（当前列表里的分组头复选框）
    let noteShownIds = []        // 当前清单里可见（已过筛选 / 搜索）的笔记 id，供「全选当前」用

    function renderLibrary() {
      return h('div', { class: 'wd-lib', 'data-region': 'lib' }, buildLibraryInner())
    }

    function buildLibraryInner() {
      // 资料库只留两层：笔记（唯一的工作对象）+ 同级的「引用」（文献池：同步 / 可引范围 / 引用检查 / 导出参考文献）。
      // 两个页签相邻放在左侧做成一组分段控件，右侧保留一句随页签变化的说明（引用页不再沿用笔记页的提示语）。
      // 「资料」（上传的本地文件）不再单独成页：上传入口收进笔记页「更多」，文件只作来源被「挑选笔记」和「回到原文」引用。
      const board = S.ui.libTab === 'notes' && S.ui.noteView === 'board'
      const notesList = S.ui.libTab === 'notes' && !board
      const onRefs = S.ui.libTab === 'refs'
      const detail = !board && S.ui.libDetail ? renderLibDetail() : null
      const detailEmpty = notesList && !S.ui.libDetail ? renderNoteDetailEmpty() : null
      const hint = board
        ? '② 大纲：左选章节 · 中写规划、把右栏笔记拖到对应小节挂成笔记链接（点击在右栏打开）· 双击标题改名，回车或双击空白处去 ③ 章节。'
        : onRefs
          ? '引用：项目文献池——Zotero 同步、本章可引范围、引用检查与导出参考文献；只做引用，不做整理。'
          : '① 笔记：左栏按状态 / 主题 / 章节 / 类型分拣 · 中间清单 · 右栏阅读编辑；写作时在右侧「资料 · 本节」取用。'
      const noteCountTip = `全部笔记 ${S.data.notes.length} 条（未归类 ${inboxCounts().unclassified} · 已挂章节 ${inboxCounts().linked}）`
      return [
        h('div', { class: 'wd-lib-nav' },
          h('div', { class: 'wd-lib-tabs', role: 'tablist', 'aria-label': '资料视图：笔记 / 引用' },
            h('button', {
              class: 'wd-lib-tab' + (onRefs ? '' : ' active'),
              type: 'button', role: 'tab', 'aria-selected': String(!onRefs),
              title: noteCountTip,
              onClick: () => switchLibTab('notes'),
            }, '笔记', h('span', { class: 'wd-lib-count' }, String(S.data.notes.length))),
            h('button', {
              class: 'wd-lib-tab wd-lib-tab-ref' + (onRefs ? ' active' : ''),
              type: 'button', role: 'tab', 'aria-selected': String(onRefs),
              title: '引用：项目文献池——Zotero 同步、本章可引范围、引用检查与导出参考文献。只做引用，不做整理。',
              onClick: () => switchLibTab('refs'),
            }, ic('book', 13), '引用', h('span', { class: 'wd-lib-count' }, String(S.data.refs.length))),
          ),
          h('span', { class: 'grow' }),
          h('span', { class: 'wd-faint' }, hint),
        ),
        h('div', { class: 'wd-lib-body' + (detail ? ' has-detail' : '') + (board ? ' board' : '') + (notesList ? ' notes3' : '') + (notesList && S.ui.noteNavOpen === false ? ' nav-collapsed' : '') },
          S.ui.libTab === 'refs' ? renderRefsTab() : renderNotesTab(),
          detail || detailEmpty,
        ),
      ]
    }

    /** 笔记页（清单 / 整理共用）「更多」菜单：存档文件 / 文件夹（资料），以及 Zotero 同步 / 全部导入。 */
    function noteMoreMenuItems() {
      return [
        { label: '上传文件…', icon: 'upload', hint: '存档到资料（PDF / 音视频等）', onClick: () => pickFiles(false) },
        { label: '导入文件夹…', icon: 'folder', hint: '整个文件夹存档到资料', onClick: () => pickFiles(true) },
        { divider: true },
        { label: '同步 Zotero 改动…', icon: 'refresh', hint: '先看后更新', onClick: openZoteroSyncModal },
        { label: '全部导入 Zotero 批注', icon: 'book', hint: '不挑选', onClick: importZoteroNotes },
      ]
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
        kind === 'note' ? h('button', { class: 'wd-btn wd-btn-sm', title: '给选中的笔记批量添加 / 替换主题标签', onClick: () => batchEditNoteTags() }, ic('tag', 12), '打标签…') : null,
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

    const NOTE_TYPE_DEFS = [
      ['zotero-note', 'Zotero 笔记'],
      ['zotero-annotation', 'Zotero 批注'],
      ['file', '文件段落'],
      ['image', '图片笔记'],
      ['local', '本地 / 导入笔记'],
    ]

    function noteTypeKeyOf(n) {
      if (!n) return 'local'
      if (n.kind === 'file-block') return 'file'
      if (n.kind === 'image-note') return 'image'
      if (n.kind === 'zotero-note' || n.kind === 'zotero-annotation') return n.kind
      return 'local'
    }

    function noteTypeLabelOf(key) {
      const hit = NOTE_TYPE_DEFS.find(x => x[0] === key)
      return hit ? hit[1] : '本地 / 导入笔记'
    }

    /** ① 笔记左栏的主分类：状态 / 主题标签 / 章节归属 / 类型 / 颜色，同一时间只生效一个。 */
    function noteActiveFilter() {
      if (S.ui.noteStatusFilter === 'unused') return { kind: 'status', value: 'unused', label: '待分拣' }
      if (S.ui.noteStatusFilter === 'linked') return { kind: 'status', value: 'linked', label: '已挂章节' }
      if (S.ui.noteTagFilter) return { kind: 'tag', value: S.ui.noteTagFilter, label: '主题标签 · ' + (S.ui.noteTagFilter === '__none__' ? '未标主题' : '#' + S.ui.noteTagFilter) }
      if (S.ui.noteChapterFilter) {
        const cf = S.ui.noteChapterFilter
        if (cf === '__none__') return { kind: 'chapter', value: cf, label: '章节归属 · 未挂章节' }
        const hit = findChapter(S.data.outline || [], cf)
        return { kind: 'chapter', value: cf, label: '章节归属 · ' + ((hit && hit.node.title) || '未命名章节') }
      }
      if (S.ui.noteKindFilter && S.ui.noteKindFilter !== 'all') return { kind: 'type', value: S.ui.noteKindFilter, label: '类型 · ' + noteTypeLabelOf(S.ui.noteKindFilter) }
      if (S.ui.noteColorFilter) return { kind: 'color', value: S.ui.noteColorFilter, label: '颜色 · ' + colorLabel(S.ui.noteColorFilter === 'none' ? '' : S.ui.noteColorFilter) }
      return null
    }

    function noteHasPrimaryFilter() {
      return !!noteActiveFilter()
    }

    function resetNotePrimaryFilter() {
      S.ui.noteStatusFilter = 'all'
      S.ui.noteTagFilter = ''
      S.ui.noteChapterFilter = ''
      S.ui.noteKindFilter = 'all'
      S.ui.noteColorFilter = ''
    }

    /** 左栏点击：再次点当前项 = 取消，回到全部；否则只保留这一个主分类。 */
    function setNotePrimaryFilter(kind, value) {
      const current = noteActiveFilter()
      if (kind === 'all' || (current && current.kind === kind && String(current.value) === String(value))) {
        resetNotePrimaryFilter()
        return
      }
      resetNotePrimaryFilter()
      if (kind === 'status') S.ui.noteStatusFilter = value
      else if (kind === 'tag') S.ui.noteTagFilter = value
      else if (kind === 'chapter') S.ui.noteChapterFilter = value
      else if (kind === 'type') S.ui.noteKindFilter = value
      else if (kind === 'color') S.ui.noteColorFilter = value
    }

    /** ② 大纲右栏只沿用类型 / 颜色 / 搜索，不继承 ① 的状态 / 标签 / 章节筛选。 */
    function notePassesBoardFilter(n, q) {
      const k = S.ui.noteKindFilter
      if (k === 'zotero-note' && n.kind !== 'zotero-note') return false
      if (k === 'zotero-annotation' && n.kind !== 'zotero-annotation') return false
      if (k === 'file' && n.kind !== 'file-block') return false
      if (k === 'image' && n.kind !== 'image-note') return false
      if (k === 'local' && (n.kind === 'zotero-note' || n.kind === 'zotero-annotation' || n.kind === 'file-block' || n.kind === 'image-note')) return false
      const cf = S.ui.noteColorFilter
      if (cf && noteColorKeyOf(n) !== cf) return false
      if (!q) return true
      const hits = S.transient.noteSearchHits
      if (hits && hits.q === q) return hits.ids.includes(n.id)
      return `${n.title || ''} ${notePlainText(noteText(n))} ${(n.tags || []).join(' ')}`.toLowerCase().includes(q)
    }

    /** ① 笔记清单筛选：左栏主分类 + 搜索（标题 / 正文 / 标签）。 */
    function notePassesFilter(n, q) {
      if (!notePassesBoardFilter(n, q)) return false
      if (S.ui.noteStatusFilter === 'unused' && usageOf('note', n.id).length) return false
      if (S.ui.noteStatusFilter === 'linked' && !usageOf('note', n.id).length) return false
      const tf = S.ui.noteTagFilter
      const tags = Array.isArray(n.tags) ? n.tags : []
      if (tf === '__none__') { if (tags.length) return false }
      else if (tf && !tags.includes(tf)) return false
      const chf = S.ui.noteChapterFilter
      if (chf === '__none__') { if (usageOf('note', n.id).length) return false }
      else if (chf) { if (!usageOf('note', n.id).some(x => x.node.id === chf)) return false }
      return true
    }

    /** 「全部笔记」时按来源（或专门来看颜色时按颜色）分组；选中任一主分类后自动平铺。 */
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

    /** 颜色筛选条（清单视图与整理页右栏共用）。onPick：选完颜色后重绘列表。 */
    function noteColorBar(host, onPick) {
      host.innerHTML = ''
      const counts = new Map()
      for (const n of S.data.notes) {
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

    /** ① 笔记左栏：状态 / 主题标签 / 章节归属 / 类型 / 颜色；每次只选一个主分类。 */
    function buildNoteNav(onPick) {
      const notes = S.data.notes || []
      const counts = inboxCounts()
      const active = noteActiveFilter()
      const isOn = (kind, value) => kind === 'all'
        ? !active
        : !!(active && active.kind === kind && String(active.value) === String(value))
      const navBtn = (kind, value, label, n, opts = {}) => h('button', {
        class: 'wd-note-nav-item' + (isOn(kind, value) ? ' active' : '') + (opts.class ? ' ' + opts.class : ''),
        type: 'button',
        title: opts.title || label,
        style: opts.style || null,
        onClick: opts.onClick || (() => onPick(kind, value)),
        'aria-pressed': String(isOn(kind, value)),
      },
        opts.swatch || null,
        h('span', { class: 'wd-note-nav-label' }, label),
        n === null || n === undefined ? null : h('span', { class: 'wd-note-nav-n' }, String(n)),
      )
      const sec = (title, children) => h('section', { class: 'wd-note-nav-sec' },
        h('div', { class: 'wd-note-nav-title' }, title),
        children,
      )
      const out = [h('div', { class: 'wd-note-nav-head' },
        h('span', { class: 'wd-note-nav-heading' }, '分类'),
        h('button', {
          class: 'wd-iconbtn wd-note-nav-close',
          type: 'button',
          title: '关闭分类目录',
          'aria-label': '关闭分类目录',
          onClick: () => closeNoteNavDrawer(),
        }, ic('close', 13)),
      )]

      // 状态：全部 / 待分拣 / 已挂章节 + 候选池入口（动作，不是筛选）
      out.push(sec('状态', [
        navBtn('all', 'all', '全部笔记', notes.length),
        navBtn('status', 'unused', '待分拣', counts.unclassified, { title: '还没有挂到任何章节的笔记' }),
        navBtn('status', 'linked', '已挂章节', counts.linked, { title: '至少挂到一个章节的笔记' }),
        navBtn('candidate', null, '候选池', counts.candidate == null ? '…' : counts.candidate, {
          class: 'wd-note-nav-cand',
          title: '从 Zotero 项目文献池 / 资料候选池挑选笔记导入（不改变当前筛选）',
          onClick: openZoteroPicker,
        }),
      ]))

      // 主题标签：沿用 note.tags，不另建主题树
      const tagMap = new Map()
      let untagged = 0
      for (const n of notes) {
        const tags = Array.isArray(n.tags) ? n.tags.filter(Boolean) : []
        if (!tags.length) { untagged++; continue }
        for (const t of new Set(tags)) tagMap.set(t, (tagMap.get(t) || 0) + 1)
      }
      const tagItems = [...tagMap].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]), 'zh'))
      if (tagItems.length || untagged) {
        out.push(sec('主题标签', [
          navBtn('tag', '__none__', '未标主题', untagged, { title: '还没有打任何标签的笔记' }),
          ...tagItems.map(([t, c]) => navBtn('tag', t, '#' + t, c, { title: `主题标签 #${t}：${c} 条` })),
        ]))
      } else {
        out.push(sec('主题标签', h('div', { class: 'wd-note-nav-empty' }, '暂无主题标签')))
      }

      // 章节归属：按大纲顺序列出章节（缩进体现层级）+ 未挂章节
      const flat = flatten(S.data.outline || [])
      const chapCounts = new Map()
      for (const n of notes) {
        for (const u of usageOf('note', n.id)) chapCounts.set(u.node.id, (chapCounts.get(u.node.id) || 0) + 1)
      }
      const chapterRows = [
        navBtn('chapter', '__none__', '未挂章节', counts.unclassified, { title: '还没有挂到任何章节的笔记' }),
        ...flat.map(x => navBtn('chapter', x.node.id, x.node.title || '未命名章节', chapCounts.get(x.node.id) || 0, {
          class: 'wd-note-nav-ch',
          title: `章节归属：${x.node.title || '未命名章节'}`,
          style: { paddingLeft: (8 + x.depth * 12) + 'px' },
        })),
      ]
      out.push(sec('章节归属', chapterRows))

      // 类型
      const typeCounts = new Map()
      for (const n of notes) {
        const k = noteTypeKeyOf(n)
        typeCounts.set(k, (typeCounts.get(k) || 0) + 1)
      }
      out.push(sec('类型', NOTE_TYPE_DEFS.map(([k, label]) => navBtn('type', k, label, typeCounts.get(k) || 0))))

      // 颜色：Zotero 高亮色没有固定语义，放最后；只有出现多种颜色时才显示
      const colorMap = new Map()
      for (const n of notes) {
        const k = noteColorKeyOf(n)
        colorMap.set(k, (colorMap.get(k) || 0) + 1)
      }
      if (colorMap.size >= 2) {
        const colorItems = [...colorMap].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])))
        out.push(sec('颜色', colorItems.map(([k, c]) => navBtn('color', k, colorLabel(k === 'none' ? '' : k), c, {
          title: `${colorLabel(k === 'none' ? '' : k)}：${c} 条（点击只看这个颜色）`,
          swatch: colorSwatch(k === 'none' ? '' : k, 10),
        }))))
      }
      return out
    }

    function renderNotesTab() {
      // 整理视图：左大纲 / 中本章资料板 / 右全部笔记（19n-organize-board.js），自己登记局部重绘
      if (S.ui.noteView === 'board') return buildNoteOrganize()
      boardResetHosts()
      const navEl = h('aside', { class: 'wd-note-nav wd-scroll', 'aria-label': '笔记分类' })
      const search = h('input', { class: 'wd-input', placeholder: '筛选笔记（标题 / 内容 / 标签）…', style: { flex: 1, minWidth: '110px' }, value: S.ui.noteFilter, 'data-focus-key': 'filter-notes' })
      const sortSel = libSelect([['updated', '最近更新'], ['title', '标题'], ['page', '页码']], S.ui.noteSort, '排序', v => { S.ui.noteSort = v; renderList() })
      const barHost = h('div', { class: 'wd-batch-host' })
      const listEl = h('div', { class: 'wd-left-list wd-scroll', 'data-scroll-key': 'list-notes' })
      const scopeTitle = h('span', { class: 'wd-note-scope-title' })
      const scopeCount = h('span', { class: 'wd-note-scope-count' })
      const clearBtn = h('button', { class: 'wd-linkbtn', title: '回到全部笔记', onClick: () => { resetNotePrimaryFilter(); paintNav(); renderList(); closeNoteNavDrawer() } }, '清除筛选')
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
          saveUiPrefs()
          if (bodyEl) {
            bodyEl.classList.toggle('nav-collapsed', !S.ui.noteNavOpen)
            bodyEl.classList.remove('nav-drawer-open')
          }
          btn.setAttribute('aria-expanded', String(S.ui.noteNavOpen))
        },
      }, ic('rows', 14))
      const shown = () => sortedNotes(S.data.notes.filter(n => notePassesFilter(n, S.ui.noteFilter.trim().toLowerCase())))
      const renderList = () => {
        const top = listEl.scrollTop
        const left = listEl.scrollLeft
        listEl.innerHTML = ''
        noteRowEls = new Map()
        noteGroupEls = new Map()
        const visible = shown()
        noteShownIds = visible.map(n => n.id)
        const active = noteActiveFilter()
        appendChildren(listEl, [buildNoteItems(visible, active)])
        listEl.scrollTop = top
        listEl.scrollLeft = left
        scopeTitle.textContent = active ? active.label : '全部笔记'
        scopeCount.textContent = `共 ${visible.length} 条`
        clearBtn.style.display = active ? 'inline-flex' : 'none'
        if (libBarRefresh) libBarRefresh()
      }
      const paintNav = () => {
        const top = navEl.scrollTop
        navEl.innerHTML = ''
        appendChildren(navEl, [buildNoteNav((kind, value) => {
          setNotePrimaryFilter(kind, value)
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
        h('div', { class: 'wd-left-col wd-note-list-col' },
          h('div', { class: 'wd-note-list-head' },
            navToggle,
            h('div', { class: 'wd-note-list-head-main' }, scopeTitle, scopeCount),
            clearBtn,
          ),
          h('div', { class: 'wd-left-tools wd-note-tools-row' }, search, sortSel),
          h('div', { class: 'wd-left-tools wd-note-actions-row' },
            h('button', { class: 'wd-btn wd-btn-sm', title: '新建一条空白笔记，直接开始写', onClick: () => openLibDetail('note', null) }, ic('plus', 13), '新建笔记'),
            h('button', {
              class: 'wd-btn wd-btn-sm',
              title: '从本机导入为笔记：Word / Markdown / 文本（各成一条独立笔记，Word 转为完整 Markdown），图片（每张生成一条图片笔记，可改标题和说明）',
              onClick: importNotesFromLocal,
            }, ic('download', 13), '导入笔记'),
            h('button', {
              class: 'wd-btn wd-btn-sm wd-btn-primary',
              title: '从 Zotero 项目文献池里按颜色 / 类型 / 关键词挑选要导入的批注（收件箱的主入口）',
              onClick: openZoteroPicker,
            }, ic('book', 13), '挑选批注…'),
            h('button', {
              class: 'wd-iconbtn',
              title: '更多：上传文件 / 导入文件夹（存档到资料） / 同步 Zotero 改动 / 全部导入',
              'aria-label': '更多操作',
              onClick: e => openMenu(e.currentTarget, noteMoreMenuItems(), 'left'),
            }, ic('more', 14)),
          ),
          barHost,
          listEl,
        ),
      ]
    }

    function buildNoteItems(list, activeFilter) {
      if (!list.length) {
        if (activeFilter) return h('div', { class: 'wd-empty' }, '当前分类下还没有笔记。\n可以点左上角「全部笔记」查看全部，或点上方「清除筛选」。')
        return h('div', { class: 'wd-empty' }, S.data.notes.length ? '没有匹配的笔记。' : '还没有笔记。\n可以点「新建笔记」从零写一条，点「导入笔记」从本机导入 Word / Markdown / 文本 / 图片，或点「挑选批注…」从 Zotero 只导入有用的那几条。')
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
          mode === 'color' ? colorSwatch(key === 'none' ? '' : key, 10) : null,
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
      const linkTitles = linkedChapterTitles(n.id)
      const linkBtn = h('button', {
        class: 'wd-iconbtn wd-li-link' + (linkTitles.length ? ' linked' : ''),
        title: linkTitles.length ? `已挂在：${linkTitles.join('、')}。点击勾选 / 取消要挂的章节（不写入正文）` : '挂到章节…（不写入正文）',
        'aria-label': linkTitles.length ? '管理挂接章节' : '挂到章节…',
        'aria-haspopup': 'menu',
        onClick: e => { e.stopPropagation(); openMenu(e.currentTarget, noteChapterMenuItems(n.id), 'right') },
      }, ic(linkTitles.length ? 'check' : 'plus', 13))
      const color = noteColorOf(n)
      const lead = noteCardLead(n, 90)
      const preview = noteCardPreview(n, 110)
      const row = h('div', { class: 'wd-listitem wd-li-sel' + (selected ? ' selected' : '') + (active ? ' active' : ''), dataset: { noteId: n.id } },
        cb,
        h('div', { class: 'wd-li-main', onClick: () => openLibDetail('note', n.id) },
          h('div', { class: 't' }, lead),
          preview ? h('div', { class: 'x wd-note-preview' }, preview) : null,
          noteCardSourceLine(n),
          h('div', { class: 's' },
            color ? colorSwatch(color, 9) : null,
            noteAiSummaryText(n) ? h('span', { class: 'wd-badge wd-badge-accent', title: '卡片主行显示的是 AI 生成的内容摘要' }, 'AI 摘要') : null,
            noteAiSummaryStale(n) ? h('span', { class: 'wd-badge wd-badge-warn', title: '笔记内容在生成摘要后改过，可重新生成摘要' }, '摘要待更新') : null,
            n.kind === 'zotero-annotation' ? h('span', { class: 'wd-badge wd-badge-accent' }, 'Zotero 批注')
              : n.kind === 'zotero-note' ? h('span', { class: 'wd-badge wd-badge-accent' }, 'Zotero 笔记')
                : n.kind === 'file-block' ? h('span', { class: 'wd-badge wd-badge-accent', title: (n.source && n.source.fileName) || '' }, '文件段落')
                  : n.kind === 'image-note' ? h('span', { class: 'wd-badge wd-badge-accent', title: (n.source && n.source.fileName) || '' }, '图片')
                    : n.source && n.source.kind === 'local-file' ? h('span', { class: 'wd-badge wd-badge-accent', title: n.source.fileName || '' }, '导入文档')
                      : h('span', { class: 'wd-badge' }, '笔记'),
            isNoteTruncated(n) ? h('span', { class: 'wd-badge wd-badge-err', title: '导入时只拿到一小段内容，可能被截断' }, '内容异常') : null,
            n.edited ? h('span', { class: 'wd-badge wd-badge-warn', title: '你手动修改过，重新导入 Zotero 时会保留你的修改' }, '已修改') : null,
            usageBadges('note', n.id),
            (n.tags || []).slice(0, 2).map(t => h('span', null, '#' + t)),
            h('span', null, fmtTime(n.updatedAt)),
          ),
        ),
        linkBtn,
      )
      noteRowEls.set(n.id, { cb, row })
      cb.addEventListener('change', () => {
        if (cb.checked) S.transient.noteSel.add(n.id); else S.transient.noteSel.delete(n.id)
        row.classList.toggle('selected', cb.checked)
        syncGroupCb(noteGroupKeyOf(n, noteAutoGroupMode()))
        if (libBarRefresh) libBarRefresh()
      })
      return row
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
