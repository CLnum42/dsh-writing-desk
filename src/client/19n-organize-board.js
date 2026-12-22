    /* ───────────────────────── render: ② 大纲视图（左大纲 / 中统一规划稿编辑器 / 右全部笔记） ───────────────────────── */

    /*
     * ② 大纲三栏（2026-12-20 统一规划稿编辑器）：
     *   · 左栏 = 大纲章节：只显示标题与层级，既是「看哪一章」的选择器，也是投放目标
     *           （拖到章节行 = 挂到这一章；从选中节点拖来 = 改挂过去；解除全部章节关联走菜单）；
     *   · 中栏 = 选中节点及其全部后代合并成的一张连续规划稿（先序展开，每个节点一节）：
     *           - 顶栏（保存 / 撤销 / 重做 + 写作设定浮层 + 章节正文跳转）、工具栏（含「笔记」插入）、ProseMirror 编辑面与底栏，
     *             由 19na-board-plan-rich.js 统一构建；每节正文绑定 node.planDoc（不进入章节 / 全文）；
     *           - 每节笔记是规划正文中的行内原子节点 note_ref（点击右栏打开、可拖动、可退格解除），
     *             node.noteIds 由文档中的链接同步派生；旧 plan / noteGaps 由 boardPlanEnsureDoc 迁移；
     *           - 不再设「核心观点」编辑区（storyboard 数据与旧后端接口仅保留兼容，② 无入口）；
     *   · 右栏 = 笔记清单（范围「全部章节」）：搜索 / 类型 / 颜色 / 排序 / 只看未归类；
     *           拖到中栏规划稿按落点插入笔记链接；行尾 ＋ / ✓ 只切换当前选中根节点的挂接；
     *           点开某条笔记时右栏换成阅读 / 编辑区。
     * 还没有大纲时：中栏提示先在大纲里搭章节，右栏仍可浏览，但不提供投放目标。
     * 一条笔记可以同时挂在多章（chapter.noteIds）；顺序存 project.noteOrder，保存走 PATCH /projects/:id。
     */

    const BOARD_NONE = 'none'          // 「未归类」投放目标的键（与服务端 note-order.js 的 UNCLASSIFIED_KEY 一致）
    const BOARD_GIST_MAX = 60          // 卡片摘录的截断长度

    let boardDrag = null               // 正在拖动的笔记：{ noteId, fromKey }（fromKey = 中栏章节 id；从右栏拖出时为 null）
    let boardMarkEl = null             // 当前显示落点指示的元素
    let boardMarkCls = ''
    let boardColEls = new Map()        // 中栏列头复选框：章节 id -> { cb, ids }
    let boardBarHost = null            // 中栏批量操作条的宿主（局部重绘用）
    let boardPoolEls = null            // 右栏清单的局部重绘入口：{ list, count, colorHost, key, canDrop }

    function boardErr(e) {
      return e && e.message ? e.message : String(e)
    }

    /** ② 大纲的局部宿主（离开大纲时清掉，免得旧引用被误用）。 */
    function boardResetHosts() {
      if (typeof boardPlanResetEditors === 'function') boardPlanResetEditors()
      boardColEls = new Map()
      boardPoolEls = null
      boardBarHost = null
      boardDrag = null
      boardClearMark()
    }

    /** 卡片 / 计划条目上的一句话：取正文首句，超长截断。 */
    function noteGist(n, max = BOARD_GIST_MAX) {
      const plain = notePlainText(noteText(n)).replace(/\s+/g, ' ').trim()
      if (!plain) return ''
      const m = plain.match(/^[^。！？；.!?;]+[。！？；.!?;]?/)
      const first = m ? m[0].trim() : plain
      return first.length > max ? first.slice(0, max) + '…' : first
    }

    /** 卡片上的来源：文献 / 文件来源（次要信息，与其它页面的笔记卡片一致）。 */
    function boardSourceLabel(n) {
      return noteSourceLabel(n) || materialGroupLabel('note', n)
    }

    /** 大纲顺序里的全部章节（带层级）。 */
    function boardColumns() {
      return flatten(S.data.outline || []).map(({ node, depth }) => ({
        key: node.id,
        title: nodeTitle(node, depth || 0),
        node,
        depth: depth || 0,
      }))
    }

    function boardColTitle(key) {
      if (key === BOARD_NONE) return '未归类'
      const hit = findChapter(S.data.outline || [], key)
      return hit ? nodeTitle(hit.node, hit.depth) : '未归类'
    }

    /** 某一章挂着的笔记 id（按章节材料原样）。 */
    function boardChapterNoteIds(key) {
      const hit = findChapter(S.data.outline || [], key)
      return hit ? (hit.node.noteIds || []) : []
    }

    /**
     * 整理页当前选中的章节：与写作页**共用** S.ui.selectedChapterId（设计稿 §6「共享选中节点」）。
     * 但仍保留 §17.6.6 的口径——用户还没在左栏显式点过章节（orgPicked 为假）时不预设投放目标，
     * 免得新建 / 导入的笔记被误挂到「引言」。
     */
    function orgChapterId() {
      const cols = boardColumns()
      if (!cols.length) return null
      if (!S.ui.orgPicked) return null
      const id = S.ui.selectedChapterId
      return id && cols.some(c => c.key === id) ? id : null
    }

    /** 左栏选章节：改的是共享的选中项（整理页与写作页是同一个节点），并记下「已显式点选」。 */
    function boardSelectChapter(key) {
      if (!key || key === BOARD_NONE) return
      if (S.ui.selectedChapterId === key && S.ui.orgPicked) return
      S.ui.selectedChapterId = key
      S.ui.orgPicked = true
      S.transient.sel = null
      S.transient.peek = null
      if (S.transient.preview && !S.transient.preview.streaming) S.transient.preview = null
      expandAncestors(key)
      saveUiPrefs()
      if (libListRefresh) libListRefresh()
    }

    /** 资料板上的改动（挂接 / 调序）之后重绘：整理页重绘中右栏，写作页只重绘右栏资料板。 */
    function boardRefresh() {
      if (S.ui.mode === 'library') { if (libListRefresh) libListRefresh(); return }
      refreshRegion('materials')
    }

    /* —— 顺序：project.noteOrder 里显式排过的在前，没排过的按当前清单顺序跟在后面 —— */

    function boardOrderMap(key) {
      const order = (S.data.project && S.data.project.noteOrder && S.data.project.noteOrder[key]) || []
      const m = new Map()
      order.forEach((id, i) => m.set(id, i))
      return m
    }

    function boardSortByOrder(list, key) {
      const rank = boardOrderMap(key)
      if (!rank.size) return [...list]
      // Array.prototype.sort 是稳定排序：没排过的笔记保持清单里的相对顺序
      return [...list].sort((a, b) => (rank.has(a.id) ? rank.get(a.id) : 1e9) - (rank.has(b.id) ? rank.get(b.id) : 1e9))
    }

    /** 中栏：这一章当前挂着的全部笔记，按本章顺序（不受右栏筛选 / 排序影响）。 */
    function boardColumnAll(key) {
      const ids = boardChapterNoteIds(key)
      if (!ids.length) return []
      const byId = new Map(S.data.notes.map(n => [n.id, n]))
      // 没显式排过的按章节材料顺序（noteIds = 挂接先后，新挂的自然落在最后），不跟着右栏排序变
      return boardSortByOrder(ids.map(id => byId.get(id)).filter(Boolean), key)
    }

    /** 全部章节的顺序（服务端是整体替换，所以每次都发全量；隐藏的笔记不会被丢掉）。 */
    function boardFullOrder() {
      const out = {}
      for (const col of boardColumns()) {
        const ids = boardColumnAll(col.key).map(x => x.id)
        if (ids.length) out[col.key] = ids
      }
      return out
    }

    async function boardSaveOrder(next) {
      if (!S.data.project) return
      const r = await api(`/projects/${S.data.project.id}`, { method: 'PATCH', body: { noteOrder: next } })
      if (r && r.project) S.data.project = r.project
    }

    /**
     * 挂接 / 改挂：把 noteId 挂到 toKey 这一章；fromKey 是章节时同时从那一章移走（改挂），
     * fromKey 为空（从右栏拖来）时保留它在其它章节的关联。只改大纲（章节材料），随自动保存落盘。
     */
    function boardAttachNote(noteId, fromKey, toKey) {
      let changed = false
      const target = findChapter(S.data.outline || [], toKey)
      if (!target) throw new Error('目标章节已不存在')
      const ids = target.node.noteIds || []
      if (!ids.includes(noteId)) { target.node.noteIds = [...ids, noteId]; if (typeof boardPlanSyncAssociation === 'function') boardPlanSyncAssociation(target.node, [noteId], []); changed = true }
      if (fromKey && fromKey !== toKey) {
        const from = findChapter(S.data.outline || [], fromKey)
        const fids = (from && from.node.noteIds) || []
        if (from && fids.includes(noteId)) { boardTransferGapOnRemove(from.node, noteId); from.node.noteIds = fids.filter(x => x !== noteId); if (typeof boardPlanSyncAssociation === 'function') boardPlanSyncAssociation(from.node, [], [noteId]); changed = true }
      }
      if (changed) scheduleSave()
      return changed
    }

    /** 解除全部章节关联（拖到「未归类」）。 */
    function boardDetachAll(noteId) {
      let changed = false
      for (const { node } of flatten(S.data.outline || [])) {
        const ids = node.noteIds || []
        if (ids.includes(noteId)) { boardTransferGapOnRemove(node, noteId); node.noteIds = ids.filter(x => x !== noteId); if (typeof boardPlanSyncAssociation === 'function') boardPlanSyncAssociation(node, [], [noteId]); changed = true }
      }
      if (changed) scheduleSave()
      return changed
    }

    /** 整理页里的「挂到本章 / 移出本章」开关（右栏行尾的 ＋ / ✓，也是键盘可达路径）；同时把顺序记到 noteOrder。 */
    async function boardToggleChapter(noteId, key) {
      const hit = findChapter(S.data.outline || [], key)
      if (!hit) return
      const ids = hit.node.noteIds || []
      const had = ids.includes(noteId)
      if (had) boardTransferGapOnRemove(hit.node, noteId)
      hit.node.noteIds = had ? ids.filter(x => x !== noteId) : [...ids, noteId]
      if (typeof boardPlanSyncAssociation === 'function') boardPlanSyncAssociation(hit.node, had ? [] : [noteId], had ? [noteId] : [])
      try {
        const next = boardFullOrder()
        if (!had) {
          // 重新挂上的笔记落在末尾：旧 noteOrder 里可能还留着它被移出前的位置，不能沿用。
          next[key] = [...(next[key] || []).filter(x => x !== noteId), noteId]
        }
        await boardSaveOrder(next)
      } catch { /* 顺序保存失败不阻止挂接本身，后续拖动/保存会修正 */ }
      scheduleSave()
      refreshChapterView()
      toast(had ? `已从「${boardColTitle(key)}」的材料里移出` : `已挂到「${boardColTitle(key)}」的材料（不写入正文）`)
    }

    /* —— 落点指示 —— */

    function boardSetMark(el, cls) {
      if (boardMarkEl === el && boardMarkCls === cls) return
      if (boardMarkEl) boardMarkEl.classList.remove(boardMarkCls)
      boardMarkEl = el
      boardMarkCls = cls
      if (el) el.classList.add(cls)
    }

    function boardClearMark() {
      boardSetMark(null, '')
    }

    function boardRefocus(noteId) {
      if (!rootEl || !noteId) return
      const el = rootEl.querySelector(`.wd-plan-rich-host .wd-rd-note[data-note-id="${noteId}"], .wd-org-row[data-note-id="${noteId}"]`)
      if (el) { try { el.focus({ preventScroll: true }) } catch { /* ignore */ } }
    }

    /** 中栏列头复选框跟随本章勾选情况（全选 / 部分 / 未选）。 */
    function boardSyncColCb(key) {
      const g = boardColEls.get(key)
      if (!g) return
      const sel = g.ids.filter(id => S.transient.noteSel.has(id)).length
      g.cb.checked = g.ids.length > 0 && sel === g.ids.length
      g.cb.indeterminate = sel > 0 && sel < g.ids.length
    }

    /* —— 移动：拖放 / ↑↓ / 「移到…」共用 —— */

    /**
     * 把一条笔记放到某一章的某个位置。targetId 为空 = 放到这一章末尾；where = 'before' | 'after'。
     * fromKey 省略 / 为空 = 从右栏拖来（只挂接，不动其它章节）；fromKey 是章节 = 从那一章改挂过来。
     * toKey 为「未归类」= 解除全部章节关联（不写顺序）。
     */
    async function boardDrop(noteId, toKey, targetId, where, fromKey) {
      const n = S.data.notes.find(x => x.id === noteId)
      if (!n) return
      const src = fromKey && fromKey !== BOARD_NONE ? fromKey : null
      // 拖回自己身上不算数
      if (targetId && targetId === noteId) return

      if (toKey === BOARD_NONE) {
        if (boardDetachAll(noteId)) {
          toast('已解除全部章节关联（未归类）')
          refreshChapterView()
        }
        boardRefocus(noteId)
        return
      }
      if (!findChapter(S.data.outline || [], toKey)) return
      // 从中栏拖到它自己那一章的大纲行：没有落点可言，什么都不做
      if (src === toKey && !targetId) return

      const elsewhere = usageOf('note', noteId).filter(x => x.node.id !== toKey).length
      let moved = false
      try {
        moved = boardAttachNote(noteId, src, toKey)
        const next = boardFullOrder()
        const ids = (next[toKey] || []).filter(id => id !== noteId)
        const at = targetId ? ids.indexOf(targetId) : -1
        ids.splice(at < 0 ? ids.length : where === 'before' ? at : at + 1, 0, noteId)
        next[toKey] = ids
        await boardSaveOrder(next)
        if (src && src !== toKey) toast(`已从「${boardColTitle(src)}」改挂到「${boardColTitle(toKey)}」`)
        else if (moved) toast(`已挂到「${boardColTitle(toKey)}」${elsewhere ? `（它在其它 ${elsewhere} 章的关联保留）` : ''}`)
      } catch (e) {
        toast(moved ? '已改挂章节，但顺序没保存成功：' + boardErr(e) : '移动失败：' + boardErr(e), 'err')
      }
      if (moved && S.ui.mode === 'library') refreshChapterView()
      else boardRefresh()
      boardRefocus(noteId)
    }

    /** 中栏上移 / 下移一格：相邻的那张按「当前可见顺序」算。 */
    async function boardMove(noteId, key, dir, visibleIds) {
      const full = boardColumnAll(key).map(x => x.id)
      const vis = visibleIds && visibleIds.length ? visibleIds : full
      const vi = vis.indexOf(noteId)
      if (vi < 0) return
      const neighbor = vis[vi + dir]
      if (!neighbor) return
      const next = full.filter(id => id !== noteId)
      const at = next.indexOf(neighbor)
      if (at < 0) return
      next.splice(dir < 0 ? at : at + 1, 0, noteId)
      try {
        const order = boardFullOrder()
        order[key] = next
        await boardSaveOrder(order)
      } catch (e) {
        toast('顺序没保存成功：' + boardErr(e), 'err')
      }
      boardRefresh()
      boardRefocus(noteId)
    }

    /** 「移到…」：不靠拖拽也能换章节（键盘可达）。curKey = 它现在所在的章节（从右栏打开时为空）。 */
    function openBoardMoveMenu(anchor, n, curKey) {
      const cur = curKey && curKey !== BOARD_NONE ? curKey : null
      const nums = numberingOf(S.data.outline || [])
      const items = boardColumns().map(col => ({
        label: `${nums.get(col.key) ? nums.get(col.key).number + ' ' : ''}${col.title}`,
        icon: 'link',
        checked: col.key === cur,
        disabled: col.key === cur,
        onClick: () => boardDrop(n.id, col.key, null, 'after', cur),
      }))
      items.push({ divider: true })
      items.push({
        label: '未归类（解除全部章节关联）',
        icon: 'note',
        disabled: !usageOf('note', n.id).length,
        onClick: () => boardDrop(n.id, BOARD_NONE, null, 'after', cur),
      })
      openMenu(anchor, items, 'right')
    }

    /** 中栏 ⋯ → 打开这一章（回到写作模式并选中）。 */
    function boardOpenChapter(node) {
      if (!node) return
      expandAncestors(node.id)
      S.ui.selectedChapterId = node.id
      S.transient.sel = null
      setMode('write')
      refreshChapterView()
    }

    /** 中栏 ⋯ → 重命名章节（就地改大纲里的标题，随自动保存落盘）。 */
    async function boardRenameChapter(node) {
      if (!node) return
      const name = await promptDialog({ title: '重命名章节', label: '章节标题', defaultValue: node.title || '', multiline: false, confirmText: '保存' })
      if (name === null) return
      const clean = String(name).replace(/\s+/g, ' ').trim()
      if (!clean || clean === node.title) return
      node.title = clean
      scheduleSave()
      refreshChapterView()
      toast(`已改名为「${clean}」`)
    }

    /** 「去编辑大纲」：回到写作模式并确保大纲栏打开。 */
    function orgGoEditOutline() {
      if (S.ui.focusMode) S.ui.focusMode = false
      S.ui.leftOpen = true
      panePrefs.left = true
      setMode('write')
      toast('在大纲栏点「章节 ▾」可以添加章节或导入大纲')
    }

    /* —— 卡片（中栏） —— */

    /* —— 左栏：大纲（选择器 + 投放目标） —— */

    /** 把一个元素变成投放目标：拖到它上面 = boardDrop 到 key。 */
    function boardDropTarget(el, key) {
      el.addEventListener('dragover', e => {
        if (!boardDrag) return
        e.preventDefault()
        boardSetMark(el, 'drop-into')
      })
      el.addEventListener('dragleave', e => {
        if (boardMarkEl === el && !(e.relatedTarget && el.contains(e.relatedTarget))) boardClearMark()
      })
      el.addEventListener('drop', e => {
        if (!boardDrag) return
        e.preventDefault()
        const dragged = boardDrag.noteId
        const fromKey = boardDrag.fromKey
        boardDrag = null
        boardClearMark()
        boardSetDragging(false)
        boardDrop(dragged, key, null, 'after', fromKey)
      })
    }

    /**
     * 左栏：章节大纲（与写作页左栏共用同一套组件与交互，见 19b-render-outline.js）。
     * 整理页多出的只有一件事：每行同时是笔记的投放目标（解除全部章节关联走「挂到章节…」菜单）。
     */
    function boardOutlineCol() {
      const cols = boardColumns()
      const treeHost = h('div', { class: 'wd-tree wd-scroll', 'data-scroll-key': 'org-outline' },
        cols.length
          ? renderOutlineTree(S.data.outline, 0, null, { variant: 'organize' })
          : h('div', { class: 'wd-org-empty' }, '还没有章节。点右上角「＋ 章节」手动添加或导入大纲。'),
      )
      return h('aside', { class: 'wd-org-outline', 'aria-label': '章节大纲', style: { width: paneWidthPx('left') + 'px', flexBasis: paneWidthPx('left') + 'px' } },
        renderOutlineHead('organize'),
        renderOutlineProgress(),
        treeHost,
      )
    }

    /* —— 中栏：选中章节的资料板 —— */

    function boardGate() {
      return h('section', { class: 'wd-org-board gate', 'aria-label': '大纲规划' },
        h('div', { class: 'wd-org-gate' },
          h('div', { class: 'wd-org-gate-t' }, '先在大纲里搭出章节，再写规划、挂笔记'),
          h('div', { class: 'wd-org-gate-s' }, '大纲页按节点写规划：左栏搭大纲，中栏是一张连续的规划稿，右栏是全部笔记。现在还没有章节，右栏可以先浏览。'),
          h('button', { class: 'wd-btn wd-btn-primary', type: 'button', onClick: orgGoEditOutline }, ic('pen', 13), '去编辑大纲'),
        ))
    }

    function boardPickGate() {
      return h('section', { class: 'wd-org-board gate', 'aria-label': '大纲规划' },
        h('div', { class: 'wd-org-gate' },
          h('div', { class: 'wd-org-gate-t' }, '先在左侧选择一个节点'),
          h('div', { class: 'wd-org-gate-s' }, '点左栏的大纲节点，中间就显示这个节点（连同下级）的一张规划稿：直接写正文，从右栏拖笔记挂到对应小节下。大纲页与章节页共用同一个选中项：这里选了哪一节，回去就接着写哪一节。新建或导入的笔记不会自动挂到任何章节——看中哪条笔记，再拖进来或点它右侧的 ＋。'),
        ))
    }

    /** 左栏选中的节点 + 全部下级，按阅读顺序展开成同一张规划稿。 */
    function boardPlanSections(key) {
      const hit = findChapter(S.data.outline || [], key)
      if (!hit) return []
      const nums = numberingOf(S.data.outline || [])
      return flattenOutline([hit.node], hit.depth).map(({ node, depth }) => ({
        node,
        depth,
        isRoot: node.id === key,
        number: nums.get(node.id) ? nums.get(node.id).number : '',
        title: nodeTitle(node, depth),
      }))
    }

    function boardScopeNodeIds(key) {
      return boardPlanSections(key).map(sec => sec.node.id)
    }

    /** 拖拽笔记经过中栏时给大纲板标记 is-dragging（显示各小节的投放提示）。scopeEl 缺省为整个应用根。 */
    function boardSetDragging(on, scopeEl) {
      const scope = scopeEl || rootEl
      if (!scope || typeof scope.querySelector !== 'function') return
      const el = scope.querySelector('.wd-plan-paper') || scope.querySelector('.wd-org-board')
      const board = el && el.closest ? el.closest('.wd-org-board') : null
      if (board) board.classList.toggle('is-dragging', !!on)
    }

    /* —— 旧数据兼容：node.noteGaps 的编辑 UI 已移除（规划正文改存 planDoc，旧 noteGaps 在
     * boardPlanMigrateDoc 中展开为规划段落）。这里只保留「移出笔记时把旧分组文字顺延给下一条 / 末尾」，
     * 避免尚未迁移的旧数据在挂接变化时丢文字。 */

    function boardGapOf(node) {
      return node && node.noteGaps && typeof node.noteGaps === 'object' && !Array.isArray(node.noteGaps) ? node.noteGaps : null
    }

    /** 把一条笔记从节点移出前：若它前面带有旧分组文字，把文字顺延给后一条笔记（或末尾 '$'）。 */
    function boardTransferGapOnRemove(node, noteId) {
      const gaps = boardGapOf(node)
      if (!gaps || !Object.prototype.hasOwnProperty.call(gaps, noteId)) return
      const text = gaps[noteId]
      delete gaps[noteId]
      let ordered = []
      try { ordered = boardColumnAll(node.id).map(n => n.id) } catch { /* ignore */ }
      if (!ordered.length) ordered = Array.isArray(node.noteIds) ? node.noteIds.slice() : []
      const at = ordered.indexOf(noteId)
      const nextId = at >= 0 ? ordered.slice(at + 1).find(id => id !== noteId) : null
      const toKey = nextId || '$'
      if (typeof text === 'string' && text) {
        const cur = gaps[toKey]
        gaps[toKey] = cur ? (text + '\n' + cur).slice(0, 5000) : text
      }
      if (!Object.keys(gaps).length) delete node.noteGaps
    }

    /** 规划稿的一节：统一富文本规划稿（实现在 19na-board-plan-rich.js），② 中栏与 ③ 右栏共用。 */
    function boardPlanSection(sec, opts) {
      return boardPlanRichSection(sec, opts)
    }

    /** 每节规划正文下方折叠的「写作设定」：该节点的写作要求 / 目标字数（② 中栏与 ③ 右栏「规划」页共用；供 AI 起草与进度参考）。 */
    function boardPlanMetaDetails(node, key) {
      const hit = findChapter(S.data.outline || [], key)
      const lvl = levelName(hit ? hit.depth : 0)
      const nodeNow = () => {
        const h2 = findChapter(S.data.outline || [], key)
        return h2 ? h2.node : null
      }
      const targetInput = h('input', {
        class: 'wd-input', type: 'number', min: '0', step: '100',
        placeholder: '如 3000', 'aria-label': '目标字数',
        value: node.targetWords ? String(node.targetWords) : '',
      })
      targetInput.addEventListener('input', () => {
        const n = nodeNow()
        if (!n) return
        n.targetWords = Math.max(0, Math.round(Number(targetInput.value) || 0))
        scheduleSave()
        if (typeof refreshDraftMeta === 'function') { try { refreshDraftMeta() } catch { /* ignore */ } }
      })
      const reqArea = h('textarea', {
        class: 'wd-textarea wd-plan-req', rows: 2,
        placeholder: `本${lvl}要回应什么问题、侧重什么、哪些不展开（可选，供 AI 起草参考）`,
        'aria-label': '写作要求',
      })
      reqArea.value = node.requirement || ''
      reqArea.addEventListener('input', () => {
        const n = nodeNow()
        if (!n) return
        n.requirement = reqArea.value.slice(0, 5000)
        scheduleSave()
      })
      const metaBits = []
      if (node.targetWords) metaBits.push(`目标 ${node.targetWords} 字`)
      if (node.requirement) metaBits.push('已填写作要求')
      const metaLabel = metaBits.length ? metaBits.join(' · ') : '写作要求 / 目标字数（可选）'
      const field = (label, control, cls) => h('label', { class: 'wd-plan-field' + (cls ? ' ' + cls : '') }, h('span', null, label), control)
      const hasChildren = Array.isArray(node.children) && node.children.length > 0
      return h('details', { class: 'wd-plan-meta' },
        h('summary', { class: 'wd-plan-meta-sum', title: '写作设定：本节写作要求与目标字数（可选，供 AI 起草与进度参考，不进入正文）' },
          h('span', { class: 'wd-plan-meta-label' }, metaLabel)),
        h('div', { class: 'wd-plan-meta-grid' },
          field('写作要求', reqArea, 'wide'),
          field('目标字数', targetInput, 'narrow'),
          hasChildren ? h('div', { class: 'wd-plan-meta-hint' }, '有子节时，目标字数建议只填在子节或只填在本节，避免进度重复累计。') : null,
        ),
      )
    }

    function boardMiddleCol() {
      const key = orgChapterId()
      if (!key) return boardColumns().length ? boardPickGate() : boardGate()
      const hit = findChapter(S.data.outline || [], key)
      if (!hit) return boardPickGate()
      const lvl = levelName(hit.depth)
      const title = boardColTitle(key)
      const sections = boardPlanSections(key)
      const rootNode = hit.node
      // 打开即完成旧数据迁移（plan 纯文本 + noteIds → planDoc）
      sections.forEach(sec => { if (typeof boardPlanEnsureDoc === 'function') boardPlanEnsureDoc(sec.node) })
      const chrome = typeof boardPlanBuildChrome === 'function' ? boardPlanBuildChrome(hit, sections) : { top: null, foot: null }

      // 中栏标题：只显示作者写的节点标题（不带自动派生编号），可直接编辑并实时同步到左侧大纲与自动保存
      const titleInput = h('input', {
        class: 'wd-board-title-input',
        type: 'text',
        value: nodeTitle(rootNode, hit.depth),
        placeholder: `未命名${lvl}`,
        'aria-label': `${lvl}标题`,
        title: '可直接修改标题，自动同步到左侧大纲',
        spellcheck: 'false',
        maxlength: '200',
      })
      const syncOutlineTitle = text => {
        try {
          if (!rootEl || typeof rootEl.querySelectorAll !== 'function') return
          const rows = rootEl.querySelectorAll(`.wd-node-row[data-chapter-id="${key}"]`)
          for (const r of rows) {
            const t = r.querySelector ? r.querySelector('.wd-node-title') : null
            if (t) t.textContent = text || `未命名${lvl}`
          }
        } catch { /* ignore */ }
      }
      let titleBeforeEdit = String(rootNode.title || '')
      titleInput.addEventListener('focus', () => {
        const h2 = findChapter(S.data.outline || [], key)
        titleBeforeEdit = h2 ? String(h2.node.title || '') : titleBeforeEdit
      })
      titleInput.addEventListener('input', () => {
        const h2 = findChapter(S.data.outline || [], key)
        if (!h2) return
        const clean = String(titleInput.value || '').replace(/\s+/g, ' ').trim()
        if (!clean) { syncOutlineTitle(''); return }
        if (h2.node.title !== clean) { h2.node.title = clean; scheduleSave() }
        syncOutlineTitle(clean)
      })
      titleInput.addEventListener('keydown', e => {
        e.stopPropagation()
        if (e.key === 'Enter') { e.preventDefault(); titleInput.blur() }
        else if (e.key === 'Escape') {
          e.preventDefault()
          const h2 = findChapter(S.data.outline || [], key)
          if (h2 && h2.node.title !== titleBeforeEdit) { h2.node.title = titleBeforeEdit; scheduleSave() }
          titleInput.value = titleBeforeEdit
          syncOutlineTitle(titleBeforeEdit)
          titleInput.blur()
        }
      })
      titleInput.addEventListener('blur', () => {
        const h2 = findChapter(S.data.outline || [], key)
        if (!h2) return
        const clean = String(titleInput.value || '').replace(/\s+/g, ' ').trim()
        if (!clean) {
          if (h2.node.title !== titleBeforeEdit) { h2.node.title = titleBeforeEdit; scheduleSave() }
          titleInput.value = titleBeforeEdit
          syncOutlineTitle(titleBeforeEdit)
        } else {
          if (titleInput.value !== clean) titleInput.value = clean
          if (h2.node.title !== clean) { h2.node.title = clean; scheduleSave() }
          syncOutlineTitle(clean)
        }
      })

      // 与 ③ 章节 / ④ 全稿同一结构：顶栏在纸外 → 滚动区 → 纸卡（标题 + 各小节规划）→ 底栏
      const paper = h('div', { class: 'wd-plan-paper' },
        h('header', { class: 'wd-board-head' },
          titleInput,
          h('span', { class: 'grow' }),
          h('button', {
            class: 'wd-iconbtn',
            type: 'button',
            title: '章节操作',
            'aria-label': '章节操作',
            onClick: e => openMenu(e.currentTarget, [
              { label: `打开这一${lvl}`, icon: 'pen', onClick: () => boardOpenChapter(hit.node) },
              { label: '重命名', hint: '双击标题', icon: 'note', onClick: () => { if (!(typeof startOutlineRename === 'function' && startOutlineRename(hit.node.id))) boardRenameChapter(hit.node) } },
            ], 'right'),
          }, ic('more', 13)),
        ),
        sections.map(sec => boardPlanSection(sec)),
      )

      const el = h('section', {
        class: 'wd-org-board wd-org-board-rich',
        dataset: { chapterId: key, orgTab: 'plan' },
        'aria-label': `本${lvl}大纲规划：${title}`,
      },
        chrome.top,
        h('div', { class: 'wd-scroll wd-plan-scroll', 'data-scroll-key': 'org-plan' }, paper),
        chrome.foot,
      )
      if (typeof boardPlanPaintChrome === 'function') boardPlanPaintChrome()
      if (typeof boardPlanQueueMount === 'function') boardPlanQueueMount(el)
      return el
    }

    function boardPaintBar() {
      if (!boardBarHost) return
      boardBarHost.innerHTML = ''
      const bar = buildBatchBar('note', () => { if (libListRefresh) libListRefresh() })
      if (bar) boardBarHost.appendChild(bar)
    }

    /* —— 右栏：全部笔记清单（或正在阅读 / 编辑的那一条） —— */

    function boardPoolNotes() {
      const q = S.ui.noteFilter.trim().toLowerCase()
      // ② 大纲右栏「全部笔记」只放写作者的笔记；Zotero 批注留在 ① 批注页，提炼为笔记后才进入这里
      const pool = typeof authorNotes === 'function' ? authorNotes() : (S.data.notes || [])
      const list = sortedNotes(pool.filter(n => notePassesBoardFilter(n, q)))
      return S.ui.boardHideUsed ? list.filter(n => !usageOf('note', n.id).length) : list
    }

    /** ② 右栏卡片时间：今天写「今天 HH:mm」，更早用短日期（与 ① 清单同一口径，不再每条都顶着一串数字）。 */
    function boardNoteTime(iso) {
      if (!iso) return ''
      const d = new Date(iso)
      if (Number.isNaN(d.getTime())) return ''
      const now = new Date()
      if (d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate()) {
        const p = n => String(n).padStart(2, '0')
        return `今天 ${p(d.getHours())}:${p(d.getMinutes())}`
      }
      return fmtTime(iso)
    }

    function boardPoolItems(list, key, canDrop) {
      const poolHasNotes = (typeof authorNotes === 'function' ? authorNotes().length : S.data.notes.length) > 0
      if (!poolHasNotes) return emptyState({ icon: 'note', title: '还没有笔记', hint: '点右上角 ⋯ 里的「新建笔记」从零写一条，或「导入笔记」从 Zotero / 本机导入；也可以先去 ① 素材的「批注」把有用的批注转为笔记。' })
      if (!list.length) return emptyState({ icon: S.ui.boardHideUsed ? 'check' : 'search', title: S.ui.boardHideUsed ? '没有未归类的笔记。' : '没有匹配的笔记。' })
      // 同一来源连续出现时，后续卡片不再重复来源行（与 ① 素材清单同一套去重口径）
      let prevSrc = null
      return list.map(n => {
        const src = boardSourceLabel(n) || ''
        const hideSource = !!src && src === prevSrc
        prevSrc = src || null
        return boardPoolRow(n, key, canDrop, { hideSource })
      })
    }

    /** 右栏的一行：可拖到中栏对应小节（= 挂到该节点），行尾 ＋ / ✓ 是键盘可达的同一动作（挂到当前选中节点）。 */
    function boardPoolRow(n, key, canDrop, opts) {
      const o = opts || {}
      const color = noteColorOf(n)
      const inChapter = !!key && boardChapterNoteIds(key).includes(n.id)
      const inScope = !!key && boardScopeNodeIds(key).some(k => boardChapterNoteIds(k).includes(n.id))
      const scopeSet = new Set(key ? boardScopeNodeIds(key) : [])
      const others = usageOf('note', n.id).filter(x => !scopeSet.has(x.node.id))
      const lead = noteCardLead(n, 90)
      const preview = noteCardPreview(n, 110)
      const row = h('div', {
        class: 'wd-org-row' + (isActiveLibDetail('note', n.id) ? ' active' : '') + (inScope ? ' in-chapter' : ''),
        draggable: canDrop ? 'true' : null,
        dataset: { noteId: n.id },
        title: canDrop ? `单击打开；拖到中间规划稿的落点 = 在该处插入笔记链接（当前选的是「${boardColTitle(key)}」）` : '单击打开',
      },
        canDrop ? h('span', { class: 'wd-drag-handle', 'aria-hidden': 'true' }, ic('grip', 14)) : null,
        h('div', { class: 'wd-li-main' },
          h('div', { class: 't' }, lead),
          preview ? h('div', { class: 'x wd-note-preview' }, preview) : null,
          o.hideSource ? null : noteCardSourceLine(n),
          h('div', { class: 's' },
            color ? colorSwatch(color, 9) : null,
            noteAiSummaryText(n) ? h('span', { class: 'wd-badge wd-badge-accent', title: '主行是 AI 生成的内容摘要' }, 'AI 摘要') : null,
            noteAiSummaryStale(n) ? h('span', { class: 'wd-badge wd-badge-warn', title: '笔记内容在生成摘要后改过，可重新生成摘要' }, '摘要待更新') : null,
            n.kind === 'zotero-annotation' ? h('span', { class: 'wd-badge wd-badge-accent' }, 'Zotero 批注')
              : n.kind === 'zotero-note' ? h('span', { class: 'wd-badge wd-badge-accent' }, 'Zotero 笔记')
                : n.kind === 'file-block' ? h('span', { class: 'wd-badge wd-badge-accent', title: (n.source && n.source.fileName) || '' }, '文件段落')
                  : n.kind === 'image-note' ? h('span', { class: 'wd-badge wd-badge-accent', title: (n.source && n.source.fileName) || '' }, '图片')
                    : n.source && n.source.kind === 'local-file' ? h('span', { class: 'wd-badge wd-badge-accent', title: n.source.fileName || '' }, '导入文档')
                      : null,
            isNoteTruncated(n) ? h('span', { class: 'wd-badge wd-badge-err', title: '导入时只拿到一小段内容，可能被截断' }, '内容异常') : null,
            n.edited ? h('span', { class: 'wd-badge wd-badge-warn', title: '你手动修改过，重新导入 Zotero 时会保留你的修改' }, '已修改') : null,
            inScope ? h('span', { class: 'wd-badge wd-badge-ok', title: inChapter ? `已经挂在「${boardColTitle(key)}」` : '已经挂在当前大纲范围内的小节下' }, inChapter ? '在本章' : '在本节') : null,
            others.length ? h('span', { class: 'wd-badge', title: '已挂在：' + others.map(x => x.node.title || '未命名章节').join('、') }, `已用于 ${others.length} 章`) : null,
            (n.tags || []).slice(0, 2).map(t => h('span', null, '#' + t)),
            h('span', null, boardNoteTime(n.updatedAt)),
          ),
        ),
        key ? h('button', {
          class: 'wd-iconbtn wd-li-link' + (inChapter ? ' linked' : ''),
          type: 'button',
          title: inChapter ? `已挂在「${boardColTitle(key)}」，点击移出` : `挂到「${boardColTitle(key)}」（不写入正文）`,
          'aria-label': inChapter ? '从本章材料移出' : '挂到本章材料',
          onClick: e => { e.stopPropagation(); boardToggleChapter(n.id, key) },
        }, ic(inChapter ? 'check' : 'plus', 13)) : (boardColumns().length ? (() => {
          const titles = linkedChapterTitles(n.id)
          return h('button', {
            class: 'wd-iconbtn wd-li-link' + (titles.length ? ' linked' : ''),
            type: 'button',
            title: titles.length ? `已挂在：${titles.join('、')}。点击选择要挂的章节` : '挂到章节…（不写入正文）',
            'aria-label': '挂到章节…',
            'aria-haspopup': 'menu',
            onClick: e => { e.stopPropagation(); openMenu(e.currentTarget, noteChapterMenuItems(n.id), 'right') },
          }, ic(titles.length ? 'check' : 'plus', 13))
        })() : null),
      )
      row.addEventListener('click', e => {
        const t = e.target
        if (t && t.closest && t.closest('.wd-li-link')) return
        openLibDetail('note', n.id)
      })
      // 悬停即开始预取 Zotero 截图 / 回链，点开右栏详情时首帧直接显示
      row.addEventListener('mouseenter', () => { if (typeof prefetchNoteZoteroMedia === 'function') { try { prefetchNoteZoteroMedia(n, { high: true }) } catch { /* ignore */ } } })
      if (canDrop) {
        const orgScope = () => (row.closest ? (row.closest('.wd-org') || rootEl) : rootEl)
        row.addEventListener('dragstart', e => {
          // 拖到左栏章节行仍可挂接（boardDrag）；拖到规划稿落点则按材料拖放插入全文（startMaterialDrag）
          boardDrag = { noteId: n.id, fromKey: null }
          row.classList.add('dragging')
          boardSetDragging(true, orgScope())
          if (typeof startMaterialDrag === 'function') startMaterialDrag(e, 'note', n)
          else {
            try {
              e.dataTransfer.effectAllowed = 'copyMove'
              e.dataTransfer.setData('text/plain', n.id)
            } catch { /* ignore */ }
          }
        })
        row.addEventListener('dragend', () => {
          boardDrag = null
          row.classList.remove('dragging')
          boardClearMark()
          boardSetDragging(false, orgScope())
        })
      }
      return row
    }

    /** 右栏清单的局部重绘（搜索 / 筛选 / 排序 / 颜色只影响右栏，中栏与左栏不动）。 */
    function boardPaintPool() {
      const els = boardPoolEls
      if (!els || !els.list) return
      const top = els.list.scrollTop
      els.list.innerHTML = ''
      const tab = els.tab || 'notes'
      if (tab === 'annos') {
        const list = boardAnnoList()
        if (els.count) els.count.textContent = String(list.length)
        appendChildren(els.list, [boardAnnoItems(list, els.key, els.canDrop)])
      } else if (tab === 'chats') {
        const list = boardChatList()
        if (els.count) els.count.textContent = String(list.length)
        appendChildren(els.list, [boardChatItems(list, els.key, els.canDrop)])
      } else {
        const list = boardPoolNotes()
        if (els.count) els.count.textContent = String(list.length)
        appendChildren(els.list, [boardPoolItems(list, els.key, els.canDrop)])
        if (els.colorHost && typeof noteColorBar === 'function') noteColorBar(els.colorHost, boardPaintPool)
      }
      els.list.scrollTop = top
    }

    /* —— ② 大纲右栏：三页签（笔记 / 批注 / 对话） —— */

    function boardRightTabKey() {
      const t = S.ui.boardRightTab
      return t === 'annos' || t === 'chats' ? t : 'notes'
    }

    /* —— 批注页签：Zotero 阅读摘录 + 文献引用信息；拖到规划稿落点 = 摘录 + 自动引用 —— */

    function boardAnnoList() {
      const annos = typeof annotationNotes === 'function' ? annotationNotes() : []
      const q = String(S.ui.boardAnnoFilter || '').trim().toLowerCase()
      const srcFilter = String(S.ui.boardAnnoSource || '')
      const colorFilter = String(S.ui.boardAnnoColor || '')
      const list = annos.filter(n => {
        if (srcFilter && annoSourceKeyOf(n) !== srcFilter) return false
        if (colorFilter && annoColorKeyOf(n) !== colorFilter) return false
        if (!q) return true
        const cite = typeof annotationCitationFor === 'function' ? annotationCitationFor(n) : null
        return `${n.title || ''} ${annoPlainText(n)} ${(n.tags || []).join(' ')} ${annoWorkLabel(n)} ${(cite && cite.preview) || ''}`.toLowerCase().includes(q)
      })
      return list.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))
    }

    function boardAnnoRow(n, key, canDrop) {
      const active = isActiveLibDetail('note', n.id)
      const color = typeof noteColorOf === 'function' ? noteColorOf(n) : ''
      const plain = typeof annoPlainText === 'function' ? annoPlainText(n) : ''
      const quote = (typeof clipNoteText === 'function' ? clipNoteText(plain, 140) : String(plain || '').slice(0, 140)) || '（空批注）'
      const cite = typeof annotationCitationFor === 'function' ? annotationCitationFor(n) : null
      const citeText = cite && cite.preview ? cite.preview : ''
      const srcText = typeof annoSourceHeading === 'function' ? annoSourceHeading(n) : annoWorkLabel(n)
      const prom = typeof promotedNoteOfAnnotation === 'function' ? promotedNoteOfAnnotation(n.id) : null
      const row = h('div', {
        class: 'wd-org-row wd-anno-pool-row' + (active ? ' active' : ''),
        dataset: { annoId: n.id },
        draggable: canDrop ? 'true' : null,
        title: canDrop ? '单击打开；拖到中间规划稿的落点 = 在该处插入带文献出处的批注引用链接（点击可打开这条批注）' : '单击打开',
      },
        canDrop ? h('span', { class: 'wd-drag-handle', 'aria-hidden': 'true' }, ic('grip', 14)) : null,
        h('div', { class: 'wd-li-main' + (color ? ' wd-anno-pool-main' : ''), style: color ? { borderLeftColor: color } : null },
          h('div', { class: 't wd-anno-pool-quote' }, quote),
          h('div', { class: 'wd-anno-pool-src' },
            color ? colorSwatch(color, 8) : null,
            h('span', { class: 'wd-anno-pool-work', title: srcText }, srcText || '未知来源'),
            citeText
              ? h('span', { class: 'wd-anno-pool-cite', title: '拖进大纲时会自动生成这条引用' }, citeText)
              : h('span', { class: 'wd-anno-pool-nocite', title: '文献未收录：拖进大纲会插入带来源出处的批注引用链接' }, '文献未收录'),
          ),
          (prom || (n.tags || []).length) ? h('div', { class: 's' },
            prom ? h('span', { class: 'wd-badge wd-badge-ok', title: `已提炼为笔记：${prom.title || '未命名笔记'}` }, '已提炼') : null,
            (n.tags || []).slice(0, 2).map(t => h('span', null, '#' + t)),
          ) : null,
        ),
        typeof zoteroOpenIconBtn === 'function' ? zoteroOpenIconBtn({ kind: 'note', id: n.id, title: '在 Zotero 中打开这条批注（跳到原文所在位置）', className: 'wd-anno-zopen' }) : null,
      )
      row.addEventListener('click', e => {
        const t = e.target
        if (t && t.closest && t.closest('.wd-anno-zopen')) return
        openLibDetail('note', n.id)
      })
      if (canDrop) {
        const orgScope = () => (row.closest ? (row.closest('.wd-org') || rootEl) : rootEl)
        row.addEventListener('dragstart', e => {
          row.classList.add('dragging')
          boardSetDragging(true, orgScope())
          if (typeof startMaterialDrag === 'function') startMaterialDrag(e, 'annotation', n)
        })
        row.addEventListener('dragend', () => {
          row.classList.remove('dragging')
          boardClearMark()
          boardSetDragging(false, orgScope())
        })
      }
      return row
    }

    function boardAnnoItems(list, key, canDrop) {
      const all = typeof annotationNotes === 'function' ? annotationNotes() : []
      if (!all.length) return emptyState({ icon: 'comment', title: '还没有批注', hint: '到 ① 素材的「批注」页签从 Zotero 导入批注后，就能在这里拖进大纲。' })
      if (!list.length) return emptyState({ icon: 'search', title: '当前筛选下没有批注。' })
      return list.map(n => boardAnnoRow(n, key, canDrop))
    }

    /* —— 对话页签：助手工作区里的会话；拖到规划稿落点 = 插入对话链接 —— */

    function boardChatList() {
      const ws = typeof libChatsWorkspace === 'function' ? libChatsWorkspace() : null
      const scope = String(S.ui.boardChatScope || 'all')
      const q = String(S.ui.boardChatFilter || '').trim().toLowerCase()
      const sessions = typeof libChatsSessions === 'function' ? libChatsSessions(ws) : (ws && Array.isArray(ws.sessions) ? [...ws.sessions] : [])
      return sessions.filter(s => {
        if (!s) return false
        if (scope === 'starred') { if (s.pinned !== true) return false }
        else if (scope !== 'all') {
          const obj = typeof libChatsObjectOf === 'function' ? libChatsObjectOf(s) : null
          const g = typeof libChatsObjectGroup === 'function' ? libChatsObjectGroup(obj) : ''
          if (g !== scope) return false
        }
        if (!q) return true
        if (String(s.title || '').toLowerCase().includes(q)) return true
        return Array.isArray(s.messages) && s.messages.some(m => String(m && m.content || '').toLowerCase().includes(q))
      })
    }

    function boardChatPreview(s) {
      const msgs = Array.isArray(s && s.messages) ? s.messages : []
      for (let i = msgs.length - 1; i >= 0; i--) {
        const m = msgs[i]
        if (!m || (m.role !== 'user' && m.role !== 'assistant')) continue
        const raw = String(m.content == null ? '' : m.content).trim()
        if (!raw) continue
        let text = raw
        try { if (typeof notePlainText === 'function') text = notePlainText(raw) || raw } catch { /* ignore */ }
        const cut = typeof clipNoteText === 'function' ? clipNoteText(text, 90) : text.slice(0, 90)
        return `${m.role === 'user' ? '我：' : '助手：'}${cut}`
      }
      return ''
    }

    function boardChatRow(s, key, canDrop) {
      const active = !!(S.ui.libDetail && S.ui.libDetail.kind === 'chat' && S.ui.libDetail.id === s.id)
      const count = Array.isArray(s.messages) ? s.messages.length : 0
      const objLabel = typeof libChatsObjectLabel === 'function' ? libChatsObjectLabel(s) : ''
      const time = typeof libChatsTimeLabel === 'function' ? libChatsTimeLabel(s.updatedAt) : ''
      const preview = boardChatPreview(s)
      const row = h('div', {
        class: 'wd-org-row wd-chat-pool-row' + (active ? ' active' : ''),
        dataset: { chatId: s.id },
        draggable: canDrop ? 'true' : null,
        title: canDrop ? '单击查看；拖到中间规划稿的落点 = 在该处插入对话链接（点击可打开这段对话）' : '单击查看',
      },
        canDrop ? h('span', { class: 'wd-drag-handle', 'aria-hidden': 'true' }, ic('grip', 14)) : null,
        h('div', { class: 'wd-li-main' },
          h('div', { class: 't' }, (s.pinned === true ? '★ ' : '') + (String(s.title || '').trim() || '新对话')),
          preview ? h('div', { class: 'x wd-chat-pool-preview' }, preview) : null,
          h('div', { class: 's' },
            objLabel ? h('span', { class: 'wd-badge' }, objLabel) : null,
            h('span', null, `${count} 条消息`),
            time ? h('span', null, time) : null,
          ),
        ),
      )
      row.addEventListener('click', () => { if (typeof libChatsOpen === 'function') libChatsOpen(s.id) })
      if (canDrop) {
        const orgScope = () => (row.closest ? (row.closest('.wd-org') || rootEl) : rootEl)
        row.addEventListener('dragstart', e => {
          row.classList.add('dragging')
          boardSetDragging(true, orgScope())
          if (typeof startMaterialDrag === 'function') startMaterialDrag(e, 'chat', s)
        })
        row.addEventListener('dragend', () => {
          row.classList.remove('dragging')
          boardClearMark()
          boardSetDragging(false, orgScope())
        })
      }
      return row
    }

    function boardChatItems(list, key, canDrop) {
      const enabled = typeof libChatsEnabled === 'function' ? libChatsEnabled() : true
      if (!enabled) return emptyState({ icon: 'spark', title: '未开启对话保留', hint: '在设置里开启助手对话记录后，对话会出现在这里。' })
      const ws = typeof libChatsWorkspace === 'function' ? libChatsWorkspace() : null
      const loading = typeof libChatsState === 'object' && libChatsState && libChatsState.loading
      if (!ws && loading) return h('div', { class: 'wd-org-empty' }, '正在读取对话…')
      if (!ws) return emptyState({ icon: 'spark', title: '还没有对话', hint: '在右侧助手面板发起对话后，会出现在这里，可拖进大纲。' })
      const all = typeof libChatsSessions === 'function' ? libChatsSessions(ws) : []
      if (!all.length) return emptyState({ icon: 'spark', title: '还没有对话', hint: '在右侧助手面板发起对话后，会出现在这里，可拖进大纲。' })
      if (!list.length) return emptyState({ icon: 'search', title: '没有匹配的对话。' })
      return list.map(s => boardChatRow(s, key, canDrop))
    }

function boardPoolCol() {
      if (S.ui.libDetail) {
        const d = S.ui.libDetail
        let detailTitle = '笔记详情'
        let backLabel = '笔记'
        if (d.kind === 'chat') { detailTitle = '对话详情'; backLabel = '对话' }
        else if (d.kind === 'note') {
          const cur = (S.data.notes || []).find(x => x && x.id === d.id)
          if (cur && typeof isAnnotationNote === 'function' && isAnnotationNote(cur)) { detailTitle = '批注详情'; backLabel = '批注' }
        }
        const chatBack = d.kind === 'chat' ? h('button', {
          class: 'wd-iconbtn wd-lib-detail-back', type: 'button', title: '返回对话', 'aria-label': '返回对话',
          onClick: () => { if (typeof closeLibDetail === 'function') closeLibDetail() },
        }, ic('left', 14)) : null
        return h('section', { class: 'wd-org-pool detail wd-pane-right', 'aria-label': '阅读 / 编辑', style: { width: paneWidthPx('right') + 'px', flexBasis: paneWidthPx('right') + 'px' } },
          renderPaneHeader({ title: detailTitle, actions: chatBack, onClose: () => togglePane('right'), closeTitle: '收起右栏面板', side: 'right', closeKey: 'board-pool' }),
          renderLibDetail({ backLabel }),
        )
      }
      const tab = boardRightTabKey()
      const key = orgChapterId()
      const canDrop = !!key
      const tabBtn = (k, label, n, title) => h('button', {
        class: 'wd-mat-tab' + (tab === k ? ' on' : ''), type: 'button', role: 'tab', 'aria-selected': String(tab === k),
        title,
        onClick: () => {
          if (tab === k) return
          if (S.ui.libDetail && typeof flushLibDetailNote === 'function') flushLibDetailNote()
          S.ui.libDetail = null
          S.ui.boardRightTab = k
          saveUiPrefs()
          render()
        },
      }, h('span', null, label), n != null ? h('span', { class: 'wd-mat-tab-n' }, String(n)) : null)
      const notesCount = typeof authorNotes === 'function' ? authorNotes().length : (S.data.notes || []).length
      const annosCount = typeof annotationNotes === 'function' ? annotationNotes().length : 0
      const wsNow = typeof libChatsWorkspace === 'function' ? libChatsWorkspace() : null
      const chatsCount = wsNow && Array.isArray(wsNow.sessions) ? wsNow.sessions.length : null
      const tabs = h('div', { class: 'wd-mat-tabs wd-board-tabs', role: 'tablist', 'aria-label': '大纲右栏：笔记 / 批注 / 对话' },
        tabBtn('notes', '笔记', notesCount, '笔记：搜索 / 筛选，拖到中栏规划稿的落点插入笔记链接'),
        tabBtn('annos', '批注', annosCount, '批注：Zotero 阅读摘录 + 文献引用信息，拖到中栏规划稿的落点插入带出处的批注引用链接'),
        tabBtn('chats', '对话', chatsCount, '对话：与助手的对话记录，拖到中栏规划稿的落点插入对话链接'),
      )
      const countEl = h('span', { class: 'wd-mat-count' })
      const listEl = h('div', { class: 'wd-org-list wd-scroll', 'data-scroll-key': 'org-pool' })

      if (tab === 'annos') {
        boardPoolEls = { tab: 'annos', list: listEl, count: countEl, key, canDrop }
        const search = h('input', { class: 'wd-input', placeholder: '筛选批注（摘录 / 文献 / 标签）…', value: S.ui.boardAnnoFilter || '', 'data-focus-key': 'filter-board-annos' })
        search.addEventListener('input', () => { S.ui.boardAnnoFilter = search.value; boardPaintPool() })
        const annos = typeof annotationNotes === 'function' ? annotationNotes() : []
        const works = new Map()
        for (const n of annos) {
          const k = annoSourceKeyOf(n)
          if (!works.has(k)) works.set(k, { label: annoWorkLabel(n), n: 0 })
          works.get(k).n++
        }
        if (S.ui.boardAnnoSource && !works.has(S.ui.boardAnnoSource)) S.ui.boardAnnoSource = ''
        const srcOpts = [['', '全部文献'], ...Array.from(works.entries())
          .sort((a, b) => b[1].n - a[1].n || String(a[1].label).localeCompare(String(b[1].label), 'zh'))
          .map(([k, w]) => [k, `${w.label}（${w.n}）`])]
        const srcSel = libSelect(srcOpts, S.ui.boardAnnoSource || '', '按文献筛选批注', v => { S.ui.boardAnnoSource = v; boardPaintPool() })
        const colors = new Map()
        for (const n of annos) {
          const k = annoColorKeyOf(n)
          colors.set(k, (colors.get(k) || 0) + 1)
        }
        if (S.ui.boardAnnoColor && !colors.has(S.ui.boardAnnoColor)) S.ui.boardAnnoColor = ''
        const colorOpts = [['', '全部颜色'], ...Array.from(colors.entries())
          .sort((a, b) => b[1] - a[1])
          .map(([k, c]) => [k, `${k === 'none' ? '无颜色' : colorLabel(k)}（${c}）`])]
        const colorSel = libSelect(colorOpts, S.ui.boardAnnoColor || '', '按颜色筛选批注', v => { S.ui.boardAnnoColor = v; boardPaintPool() })
        const col = h('section', {
          class: 'wd-org-pool wd-board-side', 'aria-label': '批注', dataset: { boardPoolTab: 'annos' },
          style: { width: paneWidthPx('right') + 'px', flexBasis: paneWidthPx('right') + 'px' },
        },
          renderPaneHeader({
            title: '批注', titleClass: 'wd-org-head-t', className: 'wd-org-head',
            scope: '摘录 + 引用', scopeTitle: '范围：全部 Zotero 批注（拖进大纲时自动生成文献引用）',
            meta: countEl,
            onClose: () => togglePane('right'), closeTitle: '收起右栏面板', side: 'right', closeKey: 'board-pool',
          }),
          tabs,
          h('div', { class: 'wd-left-tools' }, search, srcSel, colorSel),
          listEl,
        )
        boardPaintPool()
        return col
      }

      if (tab === 'chats') {
        boardPoolEls = { tab: 'chats', list: listEl, count: countEl, key, canDrop }
        if (typeof libChatsEnsureLoaded === 'function') { try { libChatsEnsureLoaded() } catch { /* ignore */ } }
        const search = h('input', { class: 'wd-input', placeholder: '筛选对话（标题 / 消息内容）…', value: S.ui.boardChatFilter || '', 'data-focus-key': 'filter-board-chats' })
        search.addEventListener('input', () => { S.ui.boardChatFilter = search.value; boardPaintPool() })
        const scopeSel = libSelect([['all', '全部对话'], ['starred', '已星标'], ['chapter', '章节'], ['full', '全稿'], ['material', '素材'], ['project', '项目']], S.ui.boardChatScope || 'all', '按对象筛选对话', v => { S.ui.boardChatScope = v; boardPaintPool() })
        const col = h('section', {
          class: 'wd-org-pool wd-board-side', 'aria-label': '对话', dataset: { boardPoolTab: 'chats' },
          style: { width: paneWidthPx('right') + 'px', flexBasis: paneWidthPx('right') + 'px' },
        },
          renderPaneHeader({
            title: '对话', titleClass: 'wd-org-head-t', className: 'wd-org-head',
            scope: '助手工作区', scopeTitle: '范围：项目的助手对话记录（可拖进大纲）',
            meta: countEl,
            onClose: () => togglePane('right'), closeTitle: '收起右栏面板', side: 'right', closeKey: 'board-pool',
          }),
          tabs,
          h('div', { class: 'wd-left-tools' }, search, scopeSel),
          listEl,
        )
        boardPaintPool()
        return col
      }

      const search = h('input', { class: 'wd-input', placeholder: '筛选笔记（标题 / 内容 / 标签）…', value: S.ui.noteFilter, 'data-focus-key': 'filter-notes' })
      const kindVal = S.ui.noteKindFilter === 'zotero-annotation' ? 'all' : S.ui.noteKindFilter
      const kindSel = libSelect([['all', '全部类型'], ['zotero-note', 'Zotero 笔记'], ['file', '文件段落'], ['image', '图片笔记'], ['ai-chat', 'AI 对话'], ['local', '本地笔记']], kindVal, '按类型筛选（不含批注）', v => { S.ui.noteKindFilter = v; boardPaintPool() })
      const sortSel = libSelect([['updated', '最近更新'], ['title', '标题'], ['page', '页码']], S.ui.noteSort, '排序', v => { S.ui.noteSort = v; boardPaintPool() })
      const colorHost = h('div', { class: 'wd-colorbar-host' })
      boardPoolEls = { tab: 'notes', list: listEl, count: countEl, colorHost, key, canDrop }
      search.addEventListener('input', () => { S.ui.noteFilter = search.value; if (typeof scheduleNoteSearch === 'function') scheduleNoteSearch(search.value); boardPaintPool() })
      const hideUsed = h('input', { type: 'checkbox', checked: S.ui.boardHideUsed, title: '隐藏已经挂到章节的笔记（只看未归类）' })
      hideUsed.addEventListener('change', () => {
        S.ui.boardHideUsed = hideUsed.checked
        saveUiPrefs()
        if (libListRefresh) libListRefresh()
      })
      // 新建 / 导入低频（② 的主任务是「把已有素材拖进规划稿」），收进栏头 ⋯；工具区只留筛选与排序
      const moreBtn = h('button', {
        class: 'wd-iconbtn', type: 'button',
        title: '更多：新建笔记 / 导入笔记', 'aria-label': '更多：新建笔记 / 导入笔记',
        'aria-haspopup': 'menu',
        onClick: e => openMenu(e.currentTarget, [
          { label: '新建笔记', icon: 'plus', onClick: () => openLibDetail('note', null) },
          { label: '导入笔记…', icon: 'download', onClick: () => openImportPanel() },
        ], 'right'),
      }, ic('more', 14))
      const col = h('section', {
        class: 'wd-org-pool wd-board-side', 'aria-label': '笔记', dataset: { boardPoolTab: 'notes' },
        style: { width: paneWidthPx('right') + 'px', flexBasis: paneWidthPx('right') + 'px' },
      },
        renderPaneHeader({
          title: '笔记', titleClass: 'wd-org-head-t', className: 'wd-org-head',
          scope: '全部章节', scopeTitle: '范围：全部章节（所有章节可用的笔记）',
          meta: countEl,
          actions: [h('label', { class: 'wd-picker-check' }, hideUsed, '只看未归类'), moreBtn],
          onClose: () => togglePane('right'), closeTitle: '收起右栏面板', side: 'right', closeKey: 'board-pool',
        }),
        tabs,
        h('div', { class: 'wd-left-tools' },
          search,
          kindSel,
          sortSel,
        ),
        colorHost,
        listEl,
      )
      boardPaintPool()
      return col
    }

    /* —— 三栏 —— */

    function buildNoteOrganize() {
      boardResetHosts()
      // 左栏与 ③ / ④ 同一套大纲：可以收起（收起后留一条竖轨），专注模式下同样收起
      const showLeft = S.ui.leftOpen && !S.ui.focusMode
      const showRight = S.ui.rightOpen && !S.ui.focusMode
      const awDock = typeof assistantV2DockedRail === 'function' && assistantV2DockedRail()
      const org = h('div', { class: 'wd-org' },
        showLeft ? [boardOutlineCol(), renderPaneSplitter('left')] : renderRail('left', '大纲'),
        boardMiddleCol(),
        awDock ? [renderPaneSplitter('ai'), renderAssistantV2DockPane()] : (showRight ? [renderPaneSplitter('right'), boardPoolCol()] : renderRail('right', '笔记')),
      )
      // 右栏不做批量勾选：选中只来自中栏卡片，「全选当前」不出现
      noteShownIds = []
      libListRefresh = () => refreshRegion('lib')
      libBarRefresh = boardPaintBar
      boardPaintBar()
      return org
    }
