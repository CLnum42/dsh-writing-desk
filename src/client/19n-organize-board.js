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
     *   · 右栏 = 素材笔记清单（范围「全部章节」）：搜索 / 类型 / 颜色 / 排序 / 只看未归类；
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
      const fitTitleWidth = () => {
        const text = String(titleInput.value || '') || `未命名${lvl}`
        const units = Array.from(text).reduce((n, ch) => n + (ch.charCodeAt(0) > 255 ? 1 : 0.56), 0)
        titleInput.style.width = Math.max(80, Math.min(460, Math.round(units * 17 + 26))) + 'px'
      }
      fitTitleWidth()
      let titleBeforeEdit = String(rootNode.title || '')
      titleInput.addEventListener('focus', () => {
        const h2 = findChapter(S.data.outline || [], key)
        titleBeforeEdit = h2 ? String(h2.node.title || '') : titleBeforeEdit
      })
      titleInput.addEventListener('input', () => {
        fitTitleWidth()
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
          fitTitleWidth()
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
        fitTitleWidth()
      })

      const paper = h('div', { class: 'wd-plan-paper' },
        sections.map(sec => boardPlanSection(sec)),
      )

      const el = h('section', {
        class: 'wd-org-board wd-org-board-rich',
        dataset: { chapterId: key, orgTab: 'plan' },
        'aria-label': `本${lvl}大纲规划：${title}`,
      },
        chrome.top,
        h('div', { class: 'wd-scroll wd-plan-scroll', 'data-scroll-key': 'org-plan' },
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
          paper,
        ),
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
        title: canDrop ? `单击打开；拖到中间的规划稿对应小节 = 挂到该节点下（当前选的是「${boardColTitle(key)}」）` : '单击打开',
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
          boardDrag = { noteId: n.id, fromKey: null }
          row.classList.add('dragging')
          boardSetDragging(true, orgScope())
          try {
            e.dataTransfer.effectAllowed = 'copyMove'
            e.dataTransfer.setData('text/plain', n.id)
          } catch { /* ignore */ }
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
      const list = boardPoolNotes()
      const top = els.list.scrollTop
      els.list.innerHTML = ''
      els.count.textContent = String(list.length)
      appendChildren(els.list, [boardPoolItems(list, els.key, els.canDrop)])
      els.list.scrollTop = top
      noteColorBar(els.colorHost, boardPaintPool)
    }

    /* —— ② 大纲右栏：三页签（笔记 / 体检 / 本章） —— */

    function boardRightTabKey() {
      return S.ui.boardRightTab === 'checks' ? 'checks' : S.ui.boardRightTab === 'chapter' ? 'chapter' : 'notes'
    }

    function boardPlanTextOf(node) {
      if (!node) return ''
      if (node.plan && String(node.plan).trim()) return String(node.plan)
      if (node.planDoc && typeof richDocToPlainText === 'function') {
        try { return richDocToPlainText(node.planDoc) || '' } catch { return '' }
      }
      return ''
    }

    /** 确定性的大纲体检（本地、即时、不调用 AI）：返回可直接渲染 / 定位的分组项。 */
    function buildOutlineHealth(outline) {
      const tree = Array.isArray(outline) ? outline : (S.data.outline || [])
      const flat = flatten(tree)
      const nums = numberingOf(tree)
      const labelOf = (x, raw) => {
        const n = nums.get(x.node.id)
        return (n && n.number ? n.number + ' ' : '') + String(raw == null ? nodeTitle(x.node, x.depth) : raw || '未命名章节')
      }
      const emptyPlan = []
      const noNotes = []
      const targetOutliers = []
      const dupTitles = []
      for (const x of flat) {
        const node = x.node
        const pt = boardPlanTextOf(node).replace(/\s+/g, '').trim()
        if (pt.length < 20) emptyPlan.push({ id: node.id, label: labelOf(x), detail: pt ? `规划只有 ${pt.length} 字` : '还没有规划内容' })
        const isLeaf = !(node.children && node.children.length)
        if (isLeaf && !(Array.isArray(node.noteIds) && node.noteIds.length)) noNotes.push({ id: node.id, label: labelOf(x), detail: '这一节还挂着 0 条笔记' })
      }
      const targets = flat.filter(x => (Number(x.node.targetWords) || 0) > 0)
      if (targets.length >= 2) {
        const avg = targets.reduce((s, x) => s + (Number(x.node.targetWords) || 0), 0) / targets.length
        for (const x of targets) {
          const tw = Number(x.node.targetWords) || 0
          if (tw > avg * 1.5 || tw < avg * 0.5) {
            targetOutliers.push({
              id: x.node.id, label: labelOf(x),
              detail: `目标 ${tw} 字，${tw > avg ? '高于' : '低于'}全书均值 ${Math.round(avg)} 字`,
            })
          }
        }
      }
      const titleMap = new Map()
      for (const x of flat) {
        const rawTitle = String(nodeTitle(x.node, x.depth) || '')
        const bareTitle = rawTitle.replace(/[\s\p{P}\p{S}]/gu, '').toLowerCase()
        const strippedTitle = rawTitle.replace(/^\s*(?:[（(]?[一二三四五六七八九十百零〇两\d]+[)）、.．:：\s]|第[一二三四五六七八九十百零〇两\d]+[章节篇])\s*/, '').replace(/[\s\p{P}\p{S}]/gu, '').toLowerCase()
        const key = strippedTitle || bareTitle
        if (!key) continue
        if (!titleMap.has(key)) titleMap.set(key, [])
        titleMap.get(key).push({ id: x.node.id, label: labelOf(x) })
      }
      for (const arr of titleMap.values()) {
        if (arr.length > 1) dupTitles.push({ ids: arr.map(a => a.id), label: arr.map(a => a.label).join(' / '), detail: '有多个章节标题相同或近似' })
      }
      const notes = typeof authorNotes === 'function' ? authorNotes() : (S.data.notes || [])
      const unclassified = notes.filter(n => !usageOf('note', n.id).length).length
      return { emptyPlan, noNotes, targetOutliers, dupTitles, unclassified }
    }

    function boardLocateNode(id, opts) {
      if (!id) return
      boardSelectChapter(id)
      if (opts && opts.jumpWrite) { boardOpenChapter(findChapter(S.data.outline || [], id)?.node); return }
      setTimeout(() => {
        try {
          const scope = rootEl && rootEl.querySelector('.wd-org')
          const el = scope && scope.querySelector('[data-chapter-id="' + String(id).replace(/"/g, '\\"') + '"]')
          if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'center', behavior: 'smooth' })
        } catch { /* ignore */ }
      }, 60)
    }

    function renderBoardChecks() {
      const health = buildOutlineHealth(S.data.outline || [])
      const groups = []
      const group = (key, title, icon, items, emptyText) => {
        const list = items.length
          ? h('div', { class: 'wd-board-health-list' }, items.slice(0, 8).map(it => h('button', {
              class: 'wd-board-health-row', type: 'button', dataset: { healthId: it.id || (it.ids && it.ids[0]) || '' },
              title: '点击定位到对应章节 / 位置',
              onClick: () => {
                if (it.go) { it.go(); return }
                boardLocateNode(it.id || (it.ids && it.ids[0]), { jumpWrite: false })
              },
            },
              h('span', { class: 'wd-board-health-t' }, it.label),
              h('span', { class: 'wd-board-health-d' }, it.detail),
            )))
          : h('div', { class: 'wd-side-ok' }, ic('check', 12), h('span', null, emptyText))
        const more = items.length > 8 ? h('div', { class: 'wd-side-hint' }, `另有 ${items.length - 8} 项，可到中栏逐节查看`) : null
        groups.push(h('div', { class: 'wd-side-section wd-board-health-group', dataset: { healthGroup: key } },
          h('div', { class: 'wd-side-section-h' },
            ic(icon, 12),
            h('span', null, title),
            h('span', { class: 'wd-side-count' + (items.length ? ' is-warn' : '') }, String(items.length)),
          ),
          list, more,
        ))
      }
      group('empty-plan', '空规划 / 规划过短', 'file', health.emptyPlan, '每节都有规划内容（至少 20 字）')
      group('no-notes', '没有挂笔记的章节', 'note', health.noNotes, '每一节都至少挂了 1 条笔记')
      group('target', '目标字数偏离均值', 'state', health.targetOutliers, '各节目标字数分布均衡（或还没设置多个目标）')
      group('dup-title', '相邻 / 重复标题', 'warn', health.dupTitles.map(d => ({ ...d, go: () => boardLocateNode(d.ids[0]) })), '没有发现重复或近似的章节标题')
      groups.push(h('div', { class: 'wd-side-section wd-board-health-group', dataset: { healthGroup: 'unclassified' } },
        h('div', { class: 'wd-side-section-h' }, ic('folder', 12), h('span', null, '未归类笔记'), h('span', { class: 'wd-side-count' + (health.unclassified ? ' is-warn' : '') }, String(health.unclassified))),
        health.unclassified
          ? h('button', { class: 'wd-board-health-row', type: 'button', title: '去 ① 素材查看未归类的笔记', onClick: () => { S.ui.libTab = 'notes'; setSeg('inbox') } },
              h('span', { class: 'wd-board-health-t' }, `还有 ${health.unclassified} 条笔记没挂到任何章节`),
              h('span', { class: 'wd-board-health-d' }, '点击去 ① 素材处理'),
            )
          : h('div', { class: 'wd-side-ok' }, ic('check', 12), h('span', null, '所有笔记都已挂到章节')),
      ))
      groups.push(h('div', { class: 'wd-side-section wd-board-health-ai' },
        h('button', {
          class: 'wd-btn wd-btn-sm wd-board-health-aibtn', type: 'button',
          title: '运行 AI 大纲检查：笔记可能挂错 / 相邻主题重复 / 规划是否偏离要求（只读报告）',
          onClick: () => { if (typeof runOutlineAudit === 'function') runOutlineAudit() },
        }, ic('spark', 12), '运行 AI 大纲检查'),
        h('div', { class: 'wd-side-hint' }, '以上体检项均在本机即时计算，不调用 AI；高级语义检查可运行 AI 报告。'),
      ))
      return h('div', { class: 'wd-board-health wd-scroll', dataset: { scrollKey: 'board-health' } }, groups)
    }

    function renderBoardChapter() {
      const key = orgChapterId()
      const hit = key ? findChapter(S.data.outline || [], key) : null
      if (!hit) {
        return h('div', { class: 'wd-board-chapter wd-scroll' }, emptyState({
          compact: true, icon: 'file',
          title: '还没有选中章节',
          hint: '在左侧大纲点选一节，这里会显示写作要求、目标字数、已挂笔记与子节，并可一键去 ③ 章节起草。',
        }))
      }
      const node = hit.node
      const nums = numberingOf(S.data.outline || [])
      const num = nums.get(node.id)?.number || ''
      const title = nodeTitle(node, hit.depth)
      // 祖先路径：从根往下回溯
      const findPath = (list, targetId, trail) => {
        for (const n of list || []) {
          const next = [...trail, n]
          if (n.id === targetId) return next
          const sub = findPath(n.children || [], targetId, next)
          if (sub) return sub
        }
        return null
      }
      const chain = findPath(S.data.outline || [], node.id, []) || []
      const pathText = chain.slice(0, -1).map(n => n.title || '未命名章节').join(' / ')
      const planText = boardPlanTextOf(node)
      const planWords = countWords(planText)
      const draftWords = chapterWords(node)
      const target = Number(node.targetWords) || 0
      const pct = target > 0 ? Math.min(100, Math.round(draftWords / target * 100)) : 0
      const reqArea = h('textarea', { class: 'wd-textarea wd-board-req', rows: 3, placeholder: '写这一节要回应什么问题、侧重什么、哪些不展开…', 'aria-label': '写作要求' })
      reqArea.value = node.requirement || ''
      reqArea.addEventListener('input', () => {
        const h2 = findChapter(S.data.outline || [], node.id)
        if (!h2) return
        h2.node.requirement = reqArea.value.slice(0, 5000)
        if (typeof scheduleSave === 'function') scheduleSave()
      })
      const targetInput = h('input', { class: 'wd-input wd-board-target', type: 'number', min: '0', step: '100', placeholder: '目标字数', 'aria-label': '目标字数', value: target ? String(target) : '' })
      targetInput.addEventListener('input', () => {
        const h2 = findChapter(S.data.outline || [], node.id)
        if (!h2) return
        h2.node.targetWords = Math.max(0, Math.round(Number(targetInput.value) || 0))
        if (typeof scheduleSave === 'function') scheduleSave()
      })
      const notes = (node.noteIds || []).map(id => (S.data.notes || []).find(n => n.id === id)).filter(Boolean)
      const kids = Array.isArray(node.children) ? node.children : []
      return h('div', { class: 'wd-board-chapter wd-scroll' },
        h('div', { class: 'wd-board-chapter-card' },
          h('div', { class: 'wd-board-chapter-path' }, pathText || '本书'),
          h('div', { class: 'wd-board-chapter-title' }, (num ? num + ' ' : '') + title),
          h('div', { class: 'wd-board-chapter-stats' },
            h('span', null, `规划 ${planWords} 字`),
            h('span', null, target ? `正文 ${draftWords} / ${target} 字` : `正文 ${draftWords} 字`),
            h('span', null, `已挂笔记 ${notes.length}`),
          ),
          target ? h('div', { class: 'wd-draft-progress wd-board-progress' }, h('i', { style: { width: pct + '%' } })) : null,
        ),
        h('div', { class: 'wd-side-section' },
          h('div', { class: 'wd-side-section-h' }, h('span', null, '写作要求')),
          reqArea,
        ),
        h('div', { class: 'wd-side-section wd-board-target-row' },
          h('span', { class: 'wd-side-section-h-inline' }, '目标字数'),
          targetInput,
          h('span', { class: 'wd-side-hint' }, targetInput.value ? '自动保存' : '留空表示不设目标'),
        ),
        h('div', { class: 'wd-side-section' },
          h('div', { class: 'wd-side-section-h' }, h('span', null, '已挂笔记'), h('span', { class: 'wd-side-count' }, String(notes.length))),
          notes.length
            ? h('div', { class: 'wd-board-chapter-notes' }, notes.map(n => h('button', {
                class: 'wd-board-chapter-note', type: 'button', title: '打开这条笔记',
                onClick: () => { if (typeof openLibDetail === 'function') openLibDetail('note', n.id) },
              }, h('span', { class: 't' }, typeof noteCardLead === 'function' ? noteCardLead(n, 80) : (n.title || '未命名笔记')), h('span', { class: 'x' }, typeof noteCardPreview === 'function' ? noteCardPreview(n, 60) : ''))))
            : h('div', { class: 'wd-side-hint' }, '这一节还没挂笔记：可在「笔记」页签把笔记拖到中栏规划稿，或点行尾 ＋。'),
        ),
        kids.length ? h('div', { class: 'wd-side-section' },
          h('div', { class: 'wd-side-section-h' }, h('span', null, '子节'), h('span', { class: 'wd-side-count' }, String(kids.length))),
          h('div', { class: 'wd-board-chapter-kids' }, kids.map(c => h('button', {
            class: 'wd-board-chapter-kid', type: 'button', title: '在大纲中选中这一节',
            onClick: () => boardLocateNode(c.id),
          }, h('span', { class: 'wd-node-num' }, nums.get(c.id)?.number || ''), h('span', { class: 'wd-body-nav-t' }, c.title || '未命名章节')))),
        ) : null,
        h('div', { class: 'wd-board-chapter-actions' },
          h('button', { class: 'wd-btn wd-btn-sm', type: 'button', title: '在中栏规划稿里查看 / 编辑这一节', onClick: () => boardLocateNode(node.id) }, ic('file', 12), '查看规划稿'),
          h('span', { class: 'grow' }),
          h('button', { class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', title: '去 ③ 章节写这一节（与左栏菜单同行为）', onClick: () => boardOpenChapter(node) }, ic('pen', 12), '去 ③ 写这一节'),
        ),
      )
    }

    function boardPoolCol() {
      if (S.ui.libDetail) {
        return h('section', { class: 'wd-org-pool detail wd-pane-right', 'aria-label': '阅读 / 编辑', style: { width: paneWidthPx('right') + 'px', flexBasis: paneWidthPx('right') + 'px' } },
          renderPaneHeader({ title: '笔记详情', onClose: () => togglePane('right'), closeTitle: '收起右栏面板', closeKey: 'board-pool' }),
          renderLibDetail({ backLabel: '素材笔记' }),
        )
      }
      const tab = boardRightTabKey()
      const key = orgChapterId()
      const canDrop = !!key && tab === 'notes'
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
      }, h('span', null, label), n != null ? h('span', { class: 'wd-mat-tab-n' + (k === 'checks' && n > 0 ? ' is-warn' : '') }, String(n)) : null)
      const health = tab === 'checks' ? buildOutlineHealth(S.data.outline || []) : null
      const checksN = health ? (health.emptyPlan.length + health.noNotes.length + health.targetOutliers.length + health.dupTitles.length + (health.unclassified ? 1 : 0)) : 0
      const tabs = h('div', { class: 'wd-mat-tabs wd-board-tabs', role: 'tablist', 'aria-label': '大纲右栏：笔记 / 体检 / 本章' },
        tabBtn('notes', '笔记', null, '全部笔记：筛选 / 拖到中栏挂到小节'),
        tabBtn('checks', '体检', checksN, '大纲体检：空规划 / 没挂笔记 / 目标失衡 / 重复标题 / 未归类'),
        tabBtn('chapter', '本章', null, '当前选中章节：写作要求、目标字数、已挂笔记、去写这一节'),
      )
      if (tab === 'checks') {
        boardPoolEls = null
        return h('section', { class: 'wd-org-pool wd-board-side', 'aria-label': '大纲体检', style: { width: paneWidthPx('right') + 'px', flexBasis: paneWidthPx('right') + 'px' } },
          renderPaneHeader({
            title: '大纲体检', titleClass: 'wd-org-head-t', className: 'wd-org-head',
            scope: '全书', scopeTitle: '范围：全书大纲',
            onClose: () => togglePane('right'), closeTitle: '收起右栏面板', closeKey: 'board-pool',
          }),
          tabs,
          renderBoardChecks(),
        )
      }
      if (tab === 'chapter') {
        boardPoolEls = null
        return h('section', { class: 'wd-org-pool wd-board-side', 'aria-label': '本章信息', style: { width: paneWidthPx('right') + 'px', flexBasis: paneWidthPx('right') + 'px' } },
          renderPaneHeader({
            title: '本章', titleClass: 'wd-org-head-t', className: 'wd-org-head',
            onClose: () => togglePane('right'), closeTitle: '收起右栏面板', closeKey: 'board-pool',
          }),
          tabs,
          renderBoardChapter(),
        )
      }
      const search = h('input', { class: 'wd-input', placeholder: '筛选笔记（标题 / 内容 / 标签）…', value: S.ui.noteFilter, 'data-focus-key': 'filter-notes' })
      const kindVal = S.ui.noteKindFilter === 'zotero-annotation' ? 'all' : S.ui.noteKindFilter
      const kindSel = libSelect([['all', '全部类型'], ['zotero-note', 'Zotero 笔记'], ['file', '文件段落'], ['image', '图片笔记'], ['ai-chat', 'AI 对话'], ['local', '本地笔记']], kindVal, '按类型筛选（不含批注）', v => { S.ui.noteKindFilter = v; boardPaintPool() })
      const sortSel = libSelect([['updated', '最近更新'], ['title', '标题'], ['page', '页码']], S.ui.noteSort, '排序', v => { S.ui.noteSort = v; boardPaintPool() })
      const colorHost = h('div', { class: 'wd-colorbar-host' })
      const countEl = h('span', { class: 'wd-mat-count' })
      const listEl = h('div', { class: 'wd-org-list wd-scroll', 'data-scroll-key': 'org-pool' })
      boardPoolEls = { list: listEl, count: countEl, colorHost, key, canDrop }
      search.addEventListener('input', () => { S.ui.noteFilter = search.value; if (typeof scheduleNoteSearch === 'function') scheduleNoteSearch(search.value); boardPaintPool() })
      const hideUsed = h('input', { type: 'checkbox', checked: S.ui.boardHideUsed, title: '隐藏已经挂到章节的笔记（只看未归类）' })
      hideUsed.addEventListener('change', () => {
        S.ui.boardHideUsed = hideUsed.checked
        saveUiPrefs()
        if (libListRefresh) libListRefresh()
      })
      // 新建 / 导入低频（② 的主任务是「把已有笔记挂到节点」），收进栏头 ⋯；工具区只留筛选与排序
      const moreBtn = h('button', {
        class: 'wd-iconbtn', type: 'button',
        title: '更多：新建笔记 / 导入笔记', 'aria-label': '更多：新建笔记 / 导入笔记',
        'aria-haspopup': 'menu',
        onClick: e => openMenu(e.currentTarget, [
          { label: '新建笔记', icon: 'plus', onClick: () => openLibDetail('note', null) },
          { label: '导入笔记…', icon: 'download', onClick: () => openImportPanel() },
        ], 'right'),
      }, ic('more', 14))
      const col = h('section', { class: 'wd-org-pool wd-board-side', 'aria-label': '素材笔记', style: { width: paneWidthPx('right') + 'px', flexBasis: paneWidthPx('right') + 'px' } },
        renderPaneHeader({
          title: '素材笔记', titleClass: 'wd-org-head-t', className: 'wd-org-head',
          scope: '全部章节', scopeTitle: '范围：全部章节（所有章节可用的笔记）',
          meta: countEl,
          actions: [h('label', { class: 'wd-picker-check' }, hideUsed, '只看未归类'), moreBtn],
          onClose: () => togglePane('right'), closeTitle: '收起右栏面板', closeKey: 'board-pool',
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
