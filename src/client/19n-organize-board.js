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
     *   · 右栏 = 「素材」单池（我的笔记 / 文献批注 / AI 对话）：搜索 / 范围分段（全部 / 未归类 / 本章）/
     *           筛选浮层（类型 + 颜色）/ 排序；卡片统一 .wd-rp-card 与页脚动作；
     *           拖到中栏规划稿按落点插入笔记链接；页脚「挂到本章 / 挂到章节…」切换当前选中根节点的挂接；
     *           点开某条笔记时右栏换成阅读 / 编辑区。
     * 还没有大纲时：中栏提示先在大纲里搭章节，右栏仍可浏览，但不提供投放目标。
     * 一条笔记可以同时挂在多章（chapter.noteIds）；顺序存 project.noteOrder，保存走 PATCH /projects/:id。
     */

    const BOARD_NONE = 'none'          // 「未归类」投放目标的键（与服务端 note-order.js 的 UNCLASSIFIED_KEY 一致）
    const BOARD_GIST_MAX = 60          // 卡片摘录的截断长度


    function boardErr(e) {
      return e && e.message ? e.message : String(e)
    }

    /** ② 大纲的局部宿主（离开大纲时清掉，免得旧引用被误用）。 */
    function boardResetHosts() {
      boardPlanResetEditors()
      S.transient.boardColEls = new Map()
      S.transient.boardPoolEls = null
      S.transient.boardBarHost = null
      S.transient.boardDrag = null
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
      if (S.transient.preview && !S.transient.preview.streaming) S.transient.preview = null
      expandAncestors(key)
      saveUiPrefs()
      if (S.transient.libListRefresh) S.transient.libListRefresh()
    }

    /** 资料板上的改动（挂接 / 调序）之后重绘：整理页重绘中右栏，写作页只重绘右栏资料板。 */
    function boardRefresh() {
      if (S.ui.mode === 'library') { if (S.transient.libListRefresh) S.transient.libListRefresh(); return }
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
      if (!S.data.project) return false
      const pid = S.data.project.id
      const r = await persistNoteOrderRequest(pid, next)
      // 请求期间切了项目：旧项目的排序响应不能覆盖新项目的 S.data.project
      if (!S.data.project || S.data.project.id !== pid) return false
      if (r && r.project) S.data.project = r.project
      return true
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
      if (!ids.includes(noteId)) { target.node.noteIds = [...ids, noteId]; boardPlanSyncAssociation(target.node, [noteId], []); changed = true }
      if (fromKey && fromKey !== toKey) {
        const from = findChapter(S.data.outline || [], fromKey)
        const fids = (from && from.node.noteIds) || []
        if (from && fids.includes(noteId)) { boardTransferGapOnRemove(from.node, noteId); from.node.noteIds = fids.filter(x => x !== noteId); boardPlanSyncAssociation(from.node, [], [noteId]); changed = true }
      }
      if (changed) scheduleSave()
      return changed
    }

    /** 解除全部章节关联（拖到「未归类」）。 */
    function boardDetachAll(noteId) {
      let changed = false
      for (const { node } of flatten(S.data.outline || [])) {
        const ids = node.noteIds || []
        if (ids.includes(noteId)) { boardTransferGapOnRemove(node, noteId); node.noteIds = ids.filter(x => x !== noteId); boardPlanSyncAssociation(node, [], [noteId]); changed = true }
      }
      if (changed) scheduleSave()
      return changed
    }

    /** 整理页里的「挂到本章 / 移出本章」开关（右栏行尾的 ＋ / ✓，也是键盘可达路径）；同时把顺序记到 noteOrder。 */
    async function boardToggleChapter(noteId, key) {
      if (projectIsArchived()) { toast('项目已归档，当前为只读；取消归档后才能修改章节关联', 'warn'); return }
      const hit = findChapter(S.data.outline || [], key)
      if (!hit) return
      const ids = hit.node.noteIds || []
      const had = ids.includes(noteId)
      // 移出会连带删掉规划稿里的笔记链接：操作前留快照，toast 里给「撤销」把材料与链接一起找回
      const before = {
        noteIds: ids.slice(),
        planDoc: hit.node.planDoc && typeof hit.node.planDoc === 'object' ? JSON.parse(JSON.stringify(hit.node.planDoc)) : null,
        plan: hit.node.plan || '',
        hadPlanRef: (() => { try { return typeof boardPlanRefIdsFromDoc === 'function' && typeof boardPlanDocForNode === 'function' ? boardPlanRefIdsFromDoc(boardPlanDocForNode(hit.node)).includes(noteId) : false } catch { return false } })(),
      }
      if (had) boardTransferGapOnRemove(hit.node, noteId)
      hit.node.noteIds = had ? ids.filter(x => x !== noteId) : [...ids, noteId]
      boardPlanSyncAssociation(hit.node, had ? [] : [noteId], had ? [noteId] : [])
      const pid = S.data.project && S.data.project.id
      let switched = false
      try {
        const next = boardFullOrder()
        if (!had) {
          // 重新挂上的笔记落在末尾：旧 noteOrder 里可能还留着它被移出前的位置，不能沿用。
          next[key] = [...(next[key] || []).filter(x => x !== noteId), noteId]
        }
        if ((await boardSaveOrder(next)) === false) switched = true
      } catch { /* 顺序保存失败不阻止挂接本身，后续拖动/保存会修正 */ }
      if (switched || !S.data.project || S.data.project.id !== pid) return
      scheduleSave()
      refreshChapterView()
      if (had) {
        const msg = before.hadPlanRef
          ? `已从「${boardColTitle(key)}」的素材里移出（同时移除了规划稿里的笔记链接）`
          : `已从「${boardColTitle(key)}」的素材里移出`
        toast(msg, '', {
          action: {
            label: '撤销',
            onClick: () => {
              const cur = findChapter(S.data.outline || [], key)
              if (!cur) return
              cur.node.noteIds = before.noteIds
              if (before.planDoc) { cur.node.planDoc = before.planDoc; cur.node.plan = before.plan }
              scheduleSave()
              refreshChapterView()
              toast('已撤销移出，素材与规划稿链接已恢复')
            },
          },
          duration: 10000,
        })
      } else {
        toast(`已挂到「${boardColTitle(key)}」的素材，并同步在规划稿补上笔记链接（不写入正文）`)
      }
    }

    /* —— 落点指示 —— */

    function boardSetMark(el, cls) {
      if (S.transient.boardMarkEl === el && S.transient.boardMarkCls === cls) return
      if (S.transient.boardMarkEl) S.transient.boardMarkEl.classList.remove(S.transient.boardMarkCls)
      S.transient.boardMarkEl = el
      S.transient.boardMarkCls = cls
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

      const pid = S.data.project && S.data.project.id
      const elsewhere = usageOf('note', noteId).filter(x => x.node.id !== toKey).length
      let moved = false
      try {
        moved = boardAttachNote(noteId, src, toKey)
        const next = boardFullOrder()
        const ids = (next[toKey] || []).filter(id => id !== noteId)
        const at = targetId ? ids.indexOf(targetId) : -1
        ids.splice(at < 0 ? ids.length : where === 'before' ? at : at + 1, 0, noteId)
        next[toKey] = ids
        if ((await boardSaveOrder(next)) === false) return
        if (!S.data.project || S.data.project.id !== pid) return
        if (src && src !== toKey) toast(`已从「${boardColTitle(src)}」改挂到「${boardColTitle(toKey)}」`)
        else if (moved) toast(`已挂到「${boardColTitle(toKey)}」${elsewhere ? `（它在其它 ${elsewhere} 章的关联保留）` : ''}`)
      } catch (e) {
        if (!S.data.project || S.data.project.id !== pid) return
        toast(moved ? '已改挂章节，但顺序没保存成功：' + boardErr(e) : '移动失败：' + boardErr(e), 'err')
      }
      if (moved && S.ui.mode === 'library') refreshChapterView()
      else boardRefresh()
      boardRefocus(noteId)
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
      if (projectIsArchived()) { toast('项目已归档，当前为只读；取消归档后才能修改章节标题', 'warn'); return }
      if (!node) return
      const name = await promptDialog({ title: '重命名章节', label: '章节标题', defaultValue: node.title || '', multiline: false, confirmText: '保存', maxLength: CHAPTER_TITLE_MAX })
      if (name === null) return
      const clean = String(name).replace(/\s+/g, ' ').trim()
      if (!clean || clean === node.title) return
      const oldTitle = node.title
      node.title = clean
      scheduleSave()
      refreshChapterView()
      // 4.7：改名提示带「撤销」，写回旧标题
      toast(`已改名为「${clean}」`, '', {
        duration: 8000,
        action: {
          label: '撤销',
          onClick: () => {
            const h2 = findChapter(S.data.outline || [], node.id)
            if (!h2) return
            h2.node.title = oldTitle
            scheduleSave()
            refreshChapterView()
            toast('已恢复原章节名')
          },
        },
      })
    }

    /** 「去编辑大纲」：留在大纲视图并展开左侧大纲栏（大纲创建在「大纲」视图完成）。 */
    function orgGoEditOutline() {
      if (S.ui.focusMode) S.ui.focusMode = false
      S.ui.mode = 'library'
      S.ui.libTab = 'notes'
      S.ui.noteView = 'board'
      S.ui.leftOpen = true
      S.ui.noteNavOpen = true
      S.ui.refNavOpen = true
      S.transient.panePrefs.left = true
      saveUiPrefs()
      render()
      toast('在左侧目录点「章节 ▾」可以添加章节或导入大纲')
    }

    /* —— 卡片（中栏） —— */

    /* —— 左栏：大纲（选择器 + 投放目标） —— */

    /** 把一个元素变成投放目标：拖到它上面 = boardDrop 到 key。 */
    function boardDropTarget(el, key) {
      el.addEventListener('dragover', e => {
        if (!S.transient.boardDrag) return
        e.preventDefault()
        boardSetMark(el, 'drop-into')
      })
      el.addEventListener('dragleave', e => {
        if (S.transient.boardMarkEl === el && !(e.relatedTarget && el.contains(e.relatedTarget))) boardClearMark()
      })
      el.addEventListener('drop', e => {
        if (!S.transient.boardDrag) return
        e.preventDefault()
        const dragged = S.transient.boardDrag.noteId
        const fromKey = S.transient.boardDrag.fromKey
        S.transient.boardDrag = null
        boardClearMark()
        boardSetDragging(false)
        boardDrop(dragged, key, null, 'after', fromKey)
      })
    }

    /**
     * 左栏：目录（与写作页左栏共用同一套组件与交互，见 19b-render-outline.js）。
     * 整理页多出的只有一件事：每行同时是笔记的投放目标（解除全部章节关联走「挂到章节…」菜单）。
     */
    function boardOutlineCol() {
      const cols = boardColumns()
      const treeHost = h('div', { class: 'wd-tree wd-scroll', 'data-scroll-key': 'org-outline' },
        cols.length
          ? renderOutlineTree(S.data.outline, 0, null, { variant: 'organize' })
          : h('div', { class: 'wd-org-empty' }, '还没有章节。点右上角「＋ 章节」手动添加或导入大纲。'),
      )
      return h('aside', { class: 'wd-org-outline', 'aria-label': '目录', style: { width: paneWidthPx('left') + 'px', flexBasis: paneWidthPx('left') + 'px' } },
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
          h('div', { class: 'wd-org-gate-s' }, '左栏搭大纲，中栏写规划，右栏拖笔记。'),
          h('button', { class: 'wd-btn wd-btn-primary', type: 'button', onClick: orgGoEditOutline }, ic('pen', 13), '去编辑大纲'),
        ))
    }

    function boardPickGate() {
      return h('section', { class: 'wd-org-board gate', 'aria-label': '大纲规划' },
        h('div', { class: 'wd-org-gate' },
          h('div', { class: 'wd-org-gate-t' }, '先在左侧选择一个节点'),
          h('div', { class: 'wd-org-gate-s' }, '点左栏节点，中栏显示其规划稿；可直接写正文，也能从右栏拖笔记挂到本节。'),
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

    /** 4.3 目标字数输入：只接受非负整数；输入非法字符当场标红，失焦时清空并给一句说明（不静默写 0）。 */
    function bindTargetWordsInput(input, hintEl, getVal, setVal) {
      const clearErr = () => { input.classList.remove('is-invalid'); input.removeAttribute('aria-invalid'); if (hintEl) hintEl.textContent = '' }
      let last = Math.max(0, Math.round(Number(getVal()) || 0))
      input.addEventListener('input', () => {
        if (projectIsArchived()) return
        const raw = String(input.value || '').trim()
        if (raw === '') return
        if (!/^\d+$/.test(raw)) { input.classList.add('is-invalid'); input.setAttribute('aria-invalid', 'true'); return }
        clearErr()
        const v = Math.round(Number(raw)) || 0
        if (v !== last) { last = v; setVal(v) }
      })
      input.addEventListener('blur', () => {
        if (projectIsArchived()) { clearErr(); return }
        const raw = String(input.value || '').trim()
        if (raw === '') { if (last !== 0) { last = 0; setVal(0) } clearErr(); return }
        if (!/^\d+$/.test(raw)) {
          input.value = ''
          input.classList.add('is-invalid'); input.setAttribute('aria-invalid', 'true')
          if (hintEl) hintEl.textContent = '目标字数需为数字，已清空'
          if (last !== 0) { last = 0; setVal(0) }
          return
        }
        const v = Math.round(Number(raw)) || 0
        if (v !== last) { last = v; setVal(v) }
        clearErr()
      })
    }

    /** 每节规划正文下方折叠的「写作设定」：该节点的写作要求 / 目标字数（② 中栏与 ③ 右栏「规划」页共用；供 AI 起草与进度参考）。 */
    function boardPlanMetaDetails(node, key) {
      const archived = projectIsArchived()
      const hit = findChapter(S.data.outline || [], key)
      const lvl = levelName(hit ? hit.depth : 0)
      const nodeNow = () => {
        const h2 = findChapter(S.data.outline || [], key)
        return h2 ? h2.node : null
      }
      const targetHint = h('div', { class: 'wd-field-err wd-plan-target-hint', dataset: { targetHint: '1' }, role: 'alert' })
      const targetInput = h('input', {
        class: 'wd-input', type: 'text', inputmode: 'numeric', pattern: '[0-9]*', autocomplete: 'off',
        placeholder: '如 3000', 'aria-label': '目标字数', disabled: archived,
        value: node.targetWords ? String(node.targetWords) : '',
      })
      bindTargetWordsInput(targetInput, targetHint, () => { const n = nodeNow(); return n ? n.targetWords : 0 }, v => {
        const n = nodeNow()
        if (!n) return
        n.targetWords = v
        scheduleSave()
        { try { refreshDraftMeta() } catch { /* ignore */ } }
        { try { refreshOutlineProgress() } catch { /* ignore */ } }
      })
      const reqArea = h('textarea', {
        class: 'wd-textarea wd-plan-req', rows: 2,
        placeholder: `本${lvl}要回应什么问题、侧重什么、哪些不展开（可选，供 AI 起草参考）`,
        'aria-label': '写作要求',
      })
      reqArea.value = node.requirement || ''
      if (archived) reqArea.readOnly = true
      reqArea.addEventListener('input', () => {
        if (archived) return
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
        h('summary', { class: 'wd-plan-meta-sum', title: '本节写作要求与目标字数（可选，供 AI 起草参考）' },
          h('span', { class: 'wd-plan-meta-label' }, metaLabel)),
        h('div', { class: 'wd-plan-meta-grid' },
          field('写作要求', reqArea, 'wide'),
          field('目标字数', targetInput, 'narrow'),
          targetHint,
          hasChildren ? h('div', { class: 'wd-plan-meta-hint' }, '有子节时，建议只在本节或子节填目标字数。') : null,
        ),
      )
    }
