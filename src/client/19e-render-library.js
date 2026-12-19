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
      const onRefs = S.ui.libTab === 'refs'
      const detail = !board && S.ui.libDetail ? renderLibDetail() : null
      const hint = board
        ? '② 大纲：左选章节 · 中写内容规划 / 整理参考笔记 · 右栏选笔记拖入；双击标题改名，回车或双击空白处去 ③ 章节。'
        : onRefs
          ? '引用：项目文献池——Zotero 同步、本章可引范围、引用检查与导出参考文献；只做引用，不做整理。'
          : '① 笔记：导入 → 挑选 → 挂到章节；写作时在右侧「资料 · 本节」取用。'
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
        h('div', { class: 'wd-lib-body' + (detail ? ' has-detail' : '') + (board ? ' board' : '') },
          S.ui.libTab === 'refs' ? renderRefsTab() : renderNotesTab(),
          detail,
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
      if (k === 'image' && n.kind !== 'image-note') return false
      if (k === 'local' && (n.kind === 'zotero-note' || n.kind === 'zotero-annotation' || n.kind === 'file-block' || n.kind === 'image-note')) return false
      if (k === 'unused' && usageOf('note', n.id).length) return false
      if (k === 'linked' && !usageOf('note', n.id).length) return false
      const cf = S.ui.noteColorFilter
      if (cf && noteColorKeyOf(n) !== cf) return false
      if (!q) return true
      const hits = S.transient.noteSearchHits
      if (hits && hits.q === q) return hits.ids.includes(n.id)
      return `${n.title || ''} ${notePlainText(noteText(n))} ${(n.tags || []).join(' ')}`.toLowerCase().includes(q)
    }

    function sortedNotes(list) {
      const arr = [...list]
      if (S.ui.noteSort === 'title') arr.sort((a, b) => String(a.title || '').localeCompare(String(b.title || ''), 'zh'))
      else if (S.ui.noteSort === 'page') arr.sort((a, b) => ((Number(a.source && a.source.page) || 0) - (Number(b.source && b.source.page) || 0)) || String(a.title || '').localeCompare(String(b.title || ''), 'zh'))
      else arr.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))
      return arr
    }

    /** 分组键：按文献 = 文献标题；按颜色 = 色块。（旧偏好里的「按主题」不再支持，自动落回按文献。） */
    function noteGroupKeyOf(n) {
      const mode = S.ui.noteGroupBy
      if (mode === 'color') return noteColorKeyOf(n)
      return materialGroupLabel('note', n)
    }

    function noteGroupTitleOf(key) {
      const mode = S.ui.noteGroupBy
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

    function renderNotesTab() {
      // 整理视图：左大纲 / 中本章资料板 / 右全部笔记（19n-organize-board.js），自己登记局部重绘
      if (S.ui.noteView === 'board') return buildNoteOrganize()
      boardResetHosts()
      const search = h('input', { class: 'wd-input', placeholder: '筛选笔记（标题 / 内容 / 标签）…', style: { flex: 1, minWidth: '110px' }, value: S.ui.noteFilter, 'data-focus-key': 'filter-notes' })
      const kindSel = libSelect([['all', '全部类型'], ['zotero-note', 'Zotero 笔记'], ['zotero-annotation', 'Zotero 批注'], ['file', '文件段落'], ['image', '图片笔记'], ['local', '本地笔记']], ['unused', 'linked'].includes(S.ui.noteKindFilter) ? 'all' : S.ui.noteKindFilter, '按类型筛选（挂接状态用上方「未归类 / 已挂章节」筛选）', v => { S.ui.noteKindFilter = v; renderList(); paintTriad() })
      const sortSel = libSelect([['updated', '最近更新'], ['title', '标题'], ['page', '页码']], S.ui.noteSort, '排序', v => { S.ui.noteSort = v; renderList() })
      const groupSel = libSelect([['source', '按文献分组'], ['color', '按颜色分组'], ['none', '不分组']], S.ui.noteGroupBy === 'topic' ? 'source' : S.ui.noteGroupBy, '分组方式', v => { S.ui.noteGroupBy = v; S.ui.noteCollapsed = {}; renderList() })
      const colorHost = h('div', { class: 'wd-colorbar-host' })
      const barHost = h('div', { class: 'wd-batch-host' })
      const listEl = h('div', { class: 'wd-left-list wd-scroll', 'data-scroll-key': 'list-notes' })
      const shown = () => sortedNotes(S.data.notes.filter(n => notePassesFilter(n, S.ui.noteFilter.trim().toLowerCase())))
      const paintColors = () => noteColorBar(colorHost, renderList)
      const renderList = () => {
        const top = listEl.scrollTop
        const left = listEl.scrollLeft
        listEl.innerHTML = ''
        noteRowEls = new Map()
        noteGroupEls = new Map()
        const visible = shown()
        noteShownIds = visible.map(n => n.id)
        appendChildren(listEl, [buildNoteItems(visible)])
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
      // inbox 三态（候选池 / 未归类 / 已挂章节）：点一下就按这一态过滤清单
      const triad = renderInboxTriad(v => { S.ui.noteKindFilter = v; kindSel.value = (v === 'unused' || v === 'linked') ? 'all' : v; renderList() })
      const paintTriad = () => { const fresh = renderInboxTriad(v => { S.ui.noteKindFilter = v; kindSel.value = (v === 'unused' || v === 'linked') ? 'all' : v; renderList() }); triad.replaceWith(fresh) }
      search.addEventListener('input', () => { S.ui.noteFilter = search.value; if (typeof scheduleNoteSearch === 'function') scheduleNoteSearch(search.value); renderList() })
      renderList()
      return h('div', { class: 'wd-left-col' },
        triad,
        h('div', { class: 'wd-left-tools' },
          search,
          kindSel,
          sortSel,
          groupSel,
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
        colorHost,
        barHost,
        listEl,
      )
    }

    function buildNoteItems(list) {
      if (!list.length) return h('div', { class: 'wd-empty' }, S.data.notes.length ? '没有匹配的笔记。' : '还没有笔记。\n可以点「新建笔记」从零写一条，点「导入笔记」从本机导入 Word / Markdown / 文本 / 图片，或点「挑选批注…」从 Zotero 只导入有用的那几条。')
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
        syncGroupCb(noteGroupKeyOf(n))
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
