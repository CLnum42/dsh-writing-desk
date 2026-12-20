    /* ───────────────────────── render: ② 大纲视图（左大纲 / 中连续规划稿 / 右全部笔记） ───────────────────────── */

    /*
     * ② 大纲三栏（2026-12-19 改版：去掉页签与卡片墙，中栏改为一整张连续的大纲规划稿）：
     *   · 左栏 = 大纲章节：只显示标题与层级，既是「看哪一章」的选择器，也是投放目标
     *           （拖到章节行 = 挂到这一章；从选中节点拖来 = 改挂过去；拖到「未归类」= 解除全部章节关联）；
     *   · 中栏 = 选中节点及其全部后代合并成的一张连续规划稿（先序展开，每个节点一节）：
     *           - 每节标题下方、规划正文上方折叠的「写作设定」（该节点的写作要求 / 目标字数）；② 中栏根节点标题只在顶部标题栏出现一次，规划稿内不再重复。
     *           - 每个节点一节：编号 + 标题 + 可直接编辑的规划正文（绑定 node.plan，不同步到章节 / 全文）；
     *           - 小节下方挂该节点的笔记链接：轻量文本行（图标 + 要点，最多 2 行），不是卡片；
     *             点击 / 回车在右栏打开笔记详情，× 只从当前节点移出，支持拖动调序或拖到别的小节 / 左栏改挂；
     *           - 不再设「核心观点」编辑区（storyboard 数据与旧后端接口保留兼容，② 不再提供入口）；
     *   · 右栏 = 全部笔记清单（作用域「全书」）：搜索 / 类型 / 颜色 / 排序 / 只看未归类；
     *           拖到中栏某个小节 = 挂到该节点，拖到已有链接上 = 插到它前 / 后；
     *           行尾 ＋ / ✓ 只切换当前选中根节点的挂接；点开某条笔记时右栏换成阅读 / 编辑区。
     * 还没有大纲时：中栏提示先在大纲里搭章节，右栏仍可浏览，但不提供投放目标。
     * 一条笔记可以同时挂在多章（chapter.noteIds）；顺序存 project.noteOrder，保存走 PATCH /projects/:id。
     */

    const BOARD_NONE = 'none'          // 「未归类」投放目标的键（与服务端 note-order.js 的 UNCLASSIFIED_KEY 一致）
    const BOARD_GIST_MAX = 60          // 核心观点 / 卡片摘录的截断长度

    let boardDrag = null               // 正在拖动的笔记：{ noteId, fromKey }（fromKey = 中栏章节 id；从右栏拖出时为 null）
    let boardOpenGap = null            // 刚刚点开、还没输入文字的笔记分组输入框：{ nodeKey, key }（失焦为空就合并回去）
    let boardMarkEl = null             // 当前显示落点指示的元素
    let boardMarkCls = ''
    let boardColEls = new Map()        // 中栏列头复选框：章节 id -> { cb, ids }
    let boardRankBusy = null           // 正在让 AI 排序的章节 id（排序中禁用按钮）
    let boardRankUndo = null           // 最近一次 AI 排序前的状态：{ colKey, order, rank }（供「撤销 AI 排序」）
    let insightBusy = null             // 正在生成核心观点的章节 id（生成中禁用按钮）
    let insightUndo = null             // 最近一次写入核心观点前的 storyboard 快照：{ chapterId, before, addedIds }（供「撤销核心观点」）
    let boardBarHost = null            // 中栏批量操作条的宿主（局部重绘用）
    let boardPoolEls = null            // 右栏清单的局部重绘入口：{ list, count, colorHost, key, canDrop }

    function boardErr(e) {
      return e && e.message ? e.message : String(e)
    }

    /** 整理视图的局部宿主（切回清单视图时清掉，免得旧引用被误用）。keepOpenGap 用于整理页自身重绘时保留刚点开的分组输入框。 */
    function boardResetHosts(keepOpenGap) {
      if (typeof boardPlanResetEditors === 'function') boardPlanResetEditors()
      boardColEls = new Map()
      boardPoolEls = null
      boardBarHost = null
      boardDrag = null
      if (!keepOpenGap) boardOpenGap = null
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
      boardOpenGap = null
      S.transient.sel = null
      S.transient.peek = null
      if (S.transient.preview && !S.transient.preview.streaming) S.transient.preview = null
      expandAncestors(key)
      saveUiPrefs()
      if (libListRefresh) libListRefresh()
    }

    /** 资料板上的改动（挂接 / 调序 / AI 排序）之后重绘：整理页重绘中右栏，写作页只重绘右栏资料板。 */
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

    /* —— AI 相关性排序（只排序并解释，不改章节关联、不改内容） —— */

    function boardRankOf(key) {
      const tr = S.data.project && S.data.project.noteRank
      const v = tr && typeof tr === 'object' ? tr[key] : null
      return v && typeof v === 'object' ? v : null
    }

    function boardRankReason(key, noteId) {
      const r = boardRankOf(key)
      return (r && r.reasons && r.reasons[noteId]) || ''
    }

    function openBoardRankConfirm(colKey, count) {
      if (!S.data.project || boardRankBusy) return
      if (!requireModel()) return
      const title = boardColTitle(colKey)
      const hit = findChapter(S.data.outline || [], colKey)
      const lvl = levelName(hit ? hit.depth : 0)
      confirmDialog({
        title: 'AI 相关性排序',
        message: `让 AI 按${lvl}「${title}」的写作要求、核心观点和项目大纲，给挂在本${lvl}的 ${count} 条笔记排一个相关性顺序，并给每条一句理由。\n\n只调整本${lvl}资料板里的顺序和解释：不会改章节关联、不会改笔记内容、不会删笔记。排完仍可拖动调整，也可以点「撤销 AI 排序」恢复原来的顺序与理由。`,
        confirmText: '开始排序',
      }).then(ok => { if (ok) boardRankColumn(colKey) })
    }

    async function boardRankColumn(colKey) {
      if (!S.data.project || boardRankBusy) return
      if (!requireModel()) return
      const pid = S.data.project.id
      const prevIds = boardColumnAll(colKey).map(n => n.id)
      const prevRank = boardRankOf(colKey)
      boardRankBusy = colKey
      boardRefresh()
      try {
        const r = await api(`/projects/${pid}/notes/rank`, {
          method: 'POST',
          body: { chapterId: colKey, provider: S.ui.model.provider, model: S.ui.model.model },
        })
        if (r && r.project) S.data.project = r.project
        boardRankUndo = { colKey, order: prevIds, rank: prevRank }
        const n = r && Array.isArray(r.order) ? r.order.length : 0
        toast(`已按相关性重排「${boardColTitle(colKey)}」的 ${n} 条笔记（只调整了顺序，可继续拖动，或点「撤销 AI 排序」恢复）`)
      } catch (e) {
        toast('AI 排序失败：' + boardErr(e), 'err')
      } finally {
        boardRankBusy = null
        boardRefresh()
      }
    }

    async function boardUndoRank() {
      if (!boardRankUndo || !S.data.project || boardRankBusy) return
      const { colKey, order, rank } = boardRankUndo
      const pid = S.data.project.id
      boardRankBusy = colKey
      try {
        // 只恢复这一章：排序期间新挂进这一章的笔记接在旧顺序后面；其它章节不动
        const curIds = boardColumnAll(colKey).map(n => n.id)
        const restored = [...order.filter(id => curIds.includes(id)), ...curIds.filter(id => !order.includes(id))]
        const nextOrder = { ...boardFullOrder(), [colKey]: restored }
        const nextRank = { ...((S.data.project && S.data.project.noteRank) || {}) }
        if (rank) nextRank[colKey] = rank; else delete nextRank[colKey]
        const r = await api(`/projects/${pid}`, { method: 'PATCH', body: { noteOrder: nextOrder, noteRank: nextRank } })
        if (r && r.project) S.data.project = r.project
        boardRankUndo = null
        toast(`已撤销「${boardColTitle(colKey)}」的 AI 排序，恢复原来的顺序`)
      } catch (e) {
        toast('撤销失败：' + boardErr(e), 'err')
      } finally {
        boardRankBusy = null
        boardRefresh()
      }
    }

    /* —— 「生成核心观点」（设计稿 §5）：只看笔记，写入本节 storyboard（核心观点） —— */

    function insightNormClaim(text) {
      return String(text || '').replace(/\s+/g, ' ').trim()
    }

    /**
     * 让 AI 把本节点汇总范围（自身 + 后代）的笔记聚成几条核心观点。
     * 接口是只读的（不落盘）：结果先进预览弹窗，用户勾选 / 改写后才写进 chapter.storyboard。
     */
    async function boardGenerateInsights(colKey) {
      if (!S.data.project || insightBusy) return
      const hit = findChapter(S.data.outline || [], colKey)
      if (!hit) return
      if (!requireModel()) return
      insightBusy = colKey
      boardRefresh()
      try {
        const r = await api(`/projects/${S.data.project.id}/chapters/${colKey}/insights`, {
          method: 'POST',
          body: { provider: S.ui.model.provider, model: S.ui.model.model },
          timeout: 180000,
        })
        const list = (r && Array.isArray(r.insights) ? r.insights : [])
          .filter(x => x && insightNormClaim(x.claim) && Array.isArray(x.noteIds) && x.noteIds.length)
          .map(x => ({ claim: insightNormClaim(x.claim), noteIds: x.noteIds.slice(0, 6).map(String), reason: String(x.reason || '').trim() }))
        if (!list.length) {
          toast('没有生成新的核心观点：这批笔记可能都已经在核心观点里了，或者模型没给出有效结果', 'warn')
          return
        }
        openInsightPreviewModal(colKey, { notesTotal: Number(r && r.notesTotal) || 0, items: list })
      } catch (e) {
        toast('生成核心观点失败：' + boardErr(e), 'err')
      } finally {
        insightBusy = null
        boardRefresh()
      }
    }

    /** 预览弹窗：逐条列出「主张 + 挂的笔记 + 一句理由」，可逐条勾选、可就地改主张；确认才写进计划条目。 */
    function openInsightPreviewModal(colKey, payload) {
      if (!S.data.project) return
      const hit = findChapter(S.data.outline || [], colKey)
      if (!hit) return
      const lvl = levelName(hit.depth)
      const title = hit.node.title || `未命名${lvl}`
      const byId = new Map((S.data.notes || []).map(n => [n.id, n]))
      const items = payload.items.map(x => ({ claim: x.claim, noteIds: x.noteIds, reason: x.reason, on: true }))
      S.transient.insightPreview = { chapterId: colKey, items }
      const status = h('div', { class: 'wd-form-hint' })
      let okBtn = null
      const sync = () => {
        if (!okBtn) return
        const n = items.filter(x => x.on).length
        okBtn.textContent = `写入本节核心观点（${n}）`
        okBtn.disabled = !n
      }
      const rows = items.map((it, i) => {
        const cb = h('input', { type: 'checkbox', checked: true, title: '写入这一条核心观点' })
        const ta = h('textarea', { class: 'wd-input wd-insight-claim', rows: 2, value: it.claim, title: '可以直接改这条主张', 'aria-label': `核心观点 ${i + 1} 的主张` })
        const row = h('div', { class: 'wd-insight-row' },
          h('label', { class: 'wd-insight-pick' }, cb, h('span', { class: 'wd-insight-idx' }, String(i + 1))),
          h('div', { class: 'wd-insight-main' },
            ta,
            h('div', { class: 'wd-insight-notes' },
              h('span', { class: 'wd-faint' }, '挂的笔记：'),
              it.noteIds.map(id => {
                const n = byId.get(id)
                const chipLead = n ? noteCardLead(n, 40) : ''
                return h('span', { class: 'wd-insight-note', title: n ? `${chipLead}${noteSourceLabel(n) ? ' · ' + noteSourceLabel(n) : ''}` : '这条笔记已经不在资料库里' },
                  n ? colorSwatch(noteColorOf(n), 9) : null,
                  h('span', { class: 't' }, n ? (chipLead || '未命名笔记') : '（已删除的笔记）'),
                )
              }),
            ),
            it.reason ? h('div', { class: 'wd-insight-reason' }, '理由：' + it.reason) : null,
          ),
        )
        cb.addEventListener('change', () => { it.on = cb.checked; row.classList.toggle('is-off', !cb.checked); sync() })
        ta.addEventListener('input', () => { it.claim = ta.value; sync() })
        return row
      })
      const apply = () => {
        const cur = findChapter(S.data.outline || [], colKey)
        if (!cur) { status.textContent = `这一${lvl}已经被删除`; return }
        const target = ensureStoryboard(cur.node)
        const have = new Set(target.map(c => insightNormClaim(c && c.claim)).filter(Boolean))
        const picked = items.filter(x => x.on)
        const blank = picked.find(x => !insightNormClaim(x.claim))
        if (blank) { status.textContent = '有勾选的条目主张是空的：补上它，或取消勾选'; return }
        const fresh = picked.filter(x => !have.has(insightNormClaim(x.claim)))
        if (!fresh.length) { status.textContent = '这些主张都已经在本节的核心观点里了'; return }
        // 写入前记一份内存快照：写完可以整体撤销（设计稿 §5）
        const before = JSON.parse(JSON.stringify(target))
        const addedIds = []
        for (const it of fresh) {
          const claim = insightNormClaim(it.claim)
          have.add(claim)
          const evidence = it.noteIds.filter(id => byId.has(id)).map(id => ({ kind: 'note', id }))
          const card = { id: newSbCardId(), role: 'claim', claim, note: it.reason || '', evidence }
          target.push(card)
          addedIds.push(card.id)
        }
        insightUndo = { chapterId: colKey, before, addedIds }
        S.ui.selectedChapterId = cur.node.id
        S.ui.collapsed[cur.node.id] = false
        S.transient.insightPreview = null
        scheduleSave()
        closeModal()
        refreshChapterView()
        boardRefresh()
        toast(`已给「${cur.node.title || `未命名${lvl}`}」写入 ${addedIds.length} 条核心观点`, '', {
          duration: 9000,
          action: { label: '撤销', onClick: () => boardUndoInsights() },
        })
      }
      okBtn = h('button', { class: 'wd-btn wd-btn-primary', type: 'button', onClick: apply }, '')
      sync()
      showModal({
        title: `生成核心观点：${title}`,
        width: 660,
        content: h('div', { class: 'wd-insight' },
          h('div', { class: 'wd-form-hint' }, `AI 把本${lvl}（连同下级）挂着的 ${payload.notesTotal || items.reduce((sum, x) => sum + x.noteIds.length, 0)} 条笔记聚成 ${items.length} 条核心观点。勾选要写入的，可以直接改「主张」；确认后列在本${lvl}资料板上方的「本节核心观点」里，材料指向它挂的那几条笔记。不会新增笔记，也不改章节关联和大纲结构。`),
          rows,
          status,
        ),
        footer: [
          h('button', { class: 'wd-btn', type: 'button', onClick: () => { S.transient.insightPreview = null; closeModal() } }, '取消'),
          okBtn,
        ],
        onClose: () => { S.transient.insightPreview = null },
      })
    }

    /** 撤销上一次写入的核心观点：整批回滚；期间手动改过计划就只删掉这批卡片。 */
    function boardUndoInsights() {
      if (!insightUndo || !S.data.project) return
      const { chapterId, before, addedIds } = insightUndo
      const hit = findChapter(S.data.outline || [], chapterId)
      insightUndo = null
      if (!hit) return
      const target = ensureStoryboard(hit.node)
      const intact = addedIds.every(id => target.some(c => c && c.id === id))
      hit.node.storyboard = intact ? before : target.filter(c => !addedIds.includes(c && c.id))
      scheduleSave()
      refreshChapterView()
      boardRefresh()
      toast(intact
        ? `已撤销「${hit.node.title || '未命名章节'}」的 ${addedIds.length} 条核心观点`
        : `已移除这 ${addedIds.length} 条核心观点（你之后手动改过计划，没有整体回滚）`)
    }

    /* —— 卡片（中栏） —— */

    /**
     * 资料板卡片：整理页中栏与写作页右栏「本节资料板」共用同一个组件（设计稿 §6）。
     * ctx：
     *   · onOpen(n)      单击 / 回车怎么打开（整理页 = 右栏打开阅读编辑；写作页 = 停靠到右栏速读）
     *   · selectable     是否显示批量勾选框（整理页 true；写作页 false——那里没有批量条）
     *   · materialDrag   拖出时是否同时带「插入正文」的载荷（写作页 true：拖到正文插摘录、拖到计划条目挂材料）
     *   · cited          这一条是否已被本节正文引用（由正文派生，不落盘）
     *   · extraActions   追加到卡片右上角的操作按钮
     *   · title / ariaHint 文案
     */
    function boardCard(n, colKey, siblingIds, ctx = {}) {
      const selectable = ctx.selectable !== false
      const selected = selectable && S.transient.noteSel.has(n.id)
      const cb = selectable ? h('input', { type: 'checkbox', checked: selected, title: '选择' }) : null
      if (cb) cb.addEventListener('click', e => e.stopPropagation())
      const active = isActiveLibDetail('note', n.id)
      const color = noteColorOf(n)
      const first = siblingIds[0] === n.id
      const last = siblingIds[siblingIds.length - 1] === n.id
      const openIt = () => { if (ctx.onOpen) ctx.onOpen(n); else openLibDetail('note', n.id) }
      const lead = noteCardLead(n, 90)
      const preview = noteCardPreview(n, 110)
      const srcLabel = noteSourceLabel(n) || boardSourceLabel(n)
      const card = h('article', {
        class: 'wd-bcard' + (selected ? ' selected' : '') + (active ? ' active' : ''),
        draggable: 'true',
        tabIndex: 0,
        dataset: { noteId: n.id },
        title: ctx.title || '单击在右侧打开 · 拖动调序',
        'aria-label': `笔记：${lead}（${ctx.ariaHint || '单击在右侧打开'}）`,
      },
        h('div', { class: 'wd-bcard-top' },
          cb,
          h('div', { class: 'wd-bcard-title' }, lead),
        ),
        preview ? h('div', { class: 'wd-bcard-x' }, preview) : null,
        (() => {
          const why = boardRankReason(colKey, n.id)
          return null
        })(),
        h('div', { class: 'wd-bcard-meta' },
          color ? colorSwatch(color, 9) : null,
          srcLabel ? h('span', { class: 'wd-bcard-src', title: srcLabel }, srcLabel) : null,
          noteAiSummaryText(n) ? h('span', { class: 'wd-mat-tag', title: '主行是 AI 生成的内容摘要' }, 'AI 摘要') : null,
          noteAiSummaryStale(n) ? h('span', { class: 'wd-mat-tag', title: '笔记内容在生成摘要后改过，可重新生成摘要' }, '摘要待更新') : null,
          ctx.cited ? h('span', { class: 'wd-mat-tag', title: '这一条的摘录或引用已经写进本节正文' }, '已引') : null,
          usageBadges('note', n.id),
          isNoteTruncated(n) ? h('span', { class: 'wd-badge wd-badge-err', title: '导入时只拿到一小段内容，可能被截断' }, '内容异常') : null,
        ),
        h('div', { class: 'wd-bcard-acts' },
          h('button', { class: 'wd-iconbtn', type: 'button', title: '上移', 'aria-label': '上移', disabled: first, onClick: () => boardMove(n.id, colKey, -1, siblingIds) }, ic('up', 12)),
          h('button', { class: 'wd-iconbtn', type: 'button', title: '下移', 'aria-label': '下移', disabled: last, onClick: () => boardMove(n.id, colKey, 1, siblingIds) }, ic('down', 12)),
          h('button', { class: 'wd-iconbtn', type: 'button', title: '移到…', 'aria-label': '移到其他章节', onClick: e => openBoardMoveMenu(e.currentTarget, n, colKey) }, ic('more', 12)),
          ...(ctx.extraActions || []),
        ),
      )
      if (cb) {
        noteRowEls.set(n.id, { cb, row: card })
        cb.addEventListener('change', () => {
          if (cb.checked) S.transient.noteSel.add(n.id); else S.transient.noteSel.delete(n.id)
          card.classList.toggle('selected', cb.checked)
          boardSyncColCb(colKey)
          if (libBarRefresh) libBarRefresh()
        })
      }
      // 卡片本体：单击（除复选框和右上角按钮外任意处）= 打开（整理页在右栏阅读 / 编辑；写作页停靠速读）
      card.addEventListener('click', e => {
        const t = e.target
        if (t && t.closest && t.closest('input, .wd-bcard-acts')) return
        openIt()
      })
      // 复选框与右上角按钮上按下鼠标不该开始拖卡片
      let noDrag = false
      card.addEventListener('mousedown', e => {
        const t = e.target
        noDrag = !!(t && t.closest && t.closest('input, .wd-bcard-acts'))
      }, true)
      card.addEventListener('dragstart', e => {
        if (noDrag) { e.preventDefault(); noDrag = false; return }
        boardDrag = { noteId: n.id, fromKey: colKey }
        card.classList.add('dragging')
        try {
          if (ctx.materialDrag) {
            // 写作页：拖到正文 = 插入整条笔记文字；落在另一张卡片上 = 调序
            startMaterialDrag(e, 'note', n)
            e.dataTransfer.effectAllowed = 'copyMove'
          } else {
            e.dataTransfer.effectAllowed = 'move'
            e.dataTransfer.setData('text/plain', n.id)
          }
        } catch { /* ignore */ }
      })
      card.addEventListener('dragend', () => {
        boardDrag = null
        noDrag = false
        card.classList.remove('dragging')
        boardClearMark()
      })
      card.addEventListener('dragover', e => {
        if (!boardDrag || boardDrag.noteId === n.id) return
        e.preventDefault()
        e.stopPropagation()
        const r = card.getBoundingClientRect()
        boardSetMark(card, e.clientY < r.top + r.height / 2 ? 'drop-before' : 'drop-after')
      })
      card.addEventListener('drop', e => {
        if (!boardDrag || boardDrag.noteId === n.id) return
        e.preventDefault()
        e.stopPropagation()
        const r = card.getBoundingClientRect()
        const before = e.clientY < r.top + r.height / 2
        const dragged = boardDrag.noteId
        const fromKey = boardDrag.fromKey
        boardDrag = null
        boardClearMark()
        boardDrop(dragged, colKey, n.id, before ? 'before' : 'after', fromKey)
      })
      card.addEventListener('keydown', e => {
        if (e.target !== card) return
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openIt() }
        else if (e.altKey && e.key === 'ArrowUp') { e.preventDefault(); boardMove(n.id, colKey, -1, siblingIds) }
        else if (e.altKey && e.key === 'ArrowDown') { e.preventDefault(); boardMove(n.id, colKey, 1, siblingIds) }
      })
      return card
    }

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
     * 整理页多出的只有两件事：每行同时是笔记的投放目标；底部多一行「未归类」。
     */
    function boardOutlineCol() {
      const cols = boardColumns()
      const treeHost = h('div', { class: 'wd-tree wd-scroll', 'data-scroll-key': 'org-outline' },
        cols.length
          ? renderOutlineTree(S.data.outline, 0, null, { variant: 'organize' })
          : h('div', { class: 'wd-org-empty' }, '还没有章节。点右上角「＋ 章节」手动添加或导入大纲。'),
      )
      if (cols.length) {
        // 「未归类」：投放目标（解除全部章节关联）；点一下 = 右栏只看未归类
        const noneRow = h('button', {
          class: 'wd-node-row wd-org-ch wd-org-none' + (S.ui.boardHideUsed ? ' active' : ''),
          type: 'button',
          dataset: { chapterId: BOARD_NONE },
          'aria-current': S.ui.boardHideUsed ? 'true' : null,
          title: '把笔记拖到这里 = 解除全部章节关联；点一下 = 右栏只看未归类',
          onClick: () => {
            S.ui.boardHideUsed = !S.ui.boardHideUsed
            saveUiPrefs()
            if (libListRefresh) libListRefresh()
          },
        },
          h('span', { class: 'wd-node-title wd-org-ch-t' }, '未归类'),
        )
        boardDropTarget(noneRow, BOARD_NONE)
        treeHost.appendChild(noneRow)
      }
      return h('aside', { class: 'wd-org-outline', 'aria-label': '章节大纲' },
        renderOutlineHead('organize'),
        typeof renderOutlineDocTitleBlock === 'function' ? renderOutlineDocTitleBlock() : null,
        renderOutlineProgress(),
        treeHost,
        cols.length ? h('div', { class: 'wd-outline-foot' },
          h('div', { class: 'wd-outline-foot-row' },
            h('div', { class: 'wd-outline-legend', title: '↑↓ 切换章节 · Enter 去 ③ 章节 · 双击标题或 F2 重命名 · ⇧Enter 新建同级 · ⌥↑↓ 移动 · ⌘⌫ 删除 · 拖动行可调整顺序' }, '↑↓ 切换 · Enter 去章节 · F2 改名'),
          ),
        ) : null,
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

    /** 规划正文自动长高：不用手动拉右下角，也不出现内部滚动条。 */
    function boardGrowPlanArea(ta) {
      if (!ta) return
      try {
        ta.style.height = 'auto'
        const h = ta.scrollHeight
        if (h && Number.isFinite(h)) ta.style.height = Math.max(56, h) + 'px'
      } catch { /* ignore */ }
    }

    function boardQueueGrowPlan() {
      const run = () => {
        if (!rootEl) return
        rootEl.querySelectorAll('.wd-plan-body').forEach(boardGrowPlanArea)
        rootEl.querySelectorAll('.wd-plan-note-text').forEach(boardGrowGapArea)
      }
      try { setTimeout(run, 0) } catch { /* ignore */ }
    }

    /** 拖拽笔记经过中栏时给大纲板标记 is-dragging（显示各小节的投放提示）。 */
    function boardSetDragging(on) {
      if (!rootEl) return
      const el = rootEl.querySelector('.wd-plan-paper') || rootEl.querySelector('.wd-org-board')
      const board = el && el.closest ? el.closest('.wd-org-board') : null
      if (board) board.classList.toggle('is-dragging', !!on)
    }

    /** 从某一小节移出笔记（笔记本身保留；其它章节的关联也不动）。 */
    function boardDetachFromNode(noteId, key) {
      const hit = findChapter(S.data.outline || [], key)
      if (!hit) return
      const ids = hit.node.noteIds || []
      if (!ids.includes(noteId)) return
      boardTransferGapOnRemove(hit.node, noteId)
      hit.node.noteIds = ids.filter(x => x !== noteId)
      if (typeof boardPlanSyncAssociation === 'function') boardPlanSyncAssociation(hit.node, [], [noteId])
      scheduleSave()
      refreshChapterView()
      toast(`已从「${boardColTitle(key)}」移出（笔记保留）`)
    }

    /* —— 笔记分组文字（node.noteGaps）：{ [noteId]: '写在这条笔记前面的分组标题 / 说明', '$': '末尾补充' } ——
     * 相邻笔记之间没有 key 就合并成同一块；有 key（哪怕是换行）才分成不同的块。
     * 笔记顺序和挂接仍以 noteIds / project.noteOrder 为准，分组文字只是挂在“某条笔记前面”的注释，
     * 拖动 / 移出笔记时不会丢：被移出的笔记若带有分组文字，文字留给后一条笔记（或末尾）。 */

    function boardGapOf(node) {
      return node && node.noteGaps && typeof node.noteGaps === 'object' && !Array.isArray(node.noteGaps) ? node.noteGaps : null
    }

    function boardGapHasText(node, key) {
      const gaps = boardGapOf(node)
      return !!(gaps && Object.prototype.hasOwnProperty.call(gaps, key) && typeof gaps[key] === 'string' && gaps[key].length > 0)
    }

    function boardGapIsOpen(nodeKey, key) {
      return !!(boardOpenGap && boardOpenGap.nodeKey === nodeKey && boardOpenGap.key === key)
    }

    function boardSetGapText(nodeKey, key, text) {
      const hit = findChapter(S.data.outline || [], nodeKey)
      if (!hit) return ''
      const node = hit.node
      const clean = String(text == null ? '' : text).replace(/\r\n?/g, '\n').slice(0, 5000)
      if (clean) {
        if (!node.noteGaps || typeof node.noteGaps !== 'object' || Array.isArray(node.noteGaps)) node.noteGaps = {}
        node.noteGaps[key] = clean
      } else if (node.noteGaps && typeof node.noteGaps === 'object' && !Array.isArray(node.noteGaps)) {
        delete node.noteGaps[key]
        if (!Object.keys(node.noteGaps).length) delete node.noteGaps
      }
      scheduleSave()
      return clean
    }

    /** 把一条笔记从节点移出前：若它前面带有分组文字，把文字顺延给后一条笔记（或末尾 '$'）。 */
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

    function boardGrowGapArea(ta) {
      if (!ta) return
      try {
        ta.style.height = 'auto'
        const h = ta.scrollHeight
        if (h && Number.isFinite(h)) ta.style.height = Math.max(24, h) + 'px'
      } catch { /* ignore */ }
    }

    function boardFocusOpenGap() {
      if (!rootEl || !boardOpenGap) return
      const list = Array.from(rootEl.querySelectorAll('.wd-plan-note-text'))
      const ta = list.find(el => el.dataset && el.dataset.gapKey === boardOpenGap.key && el.dataset.chapterId === boardOpenGap.nodeKey)
      if (!ta) return
      try {
        ta.focus()
        const len = ta.value.length
        ta.setSelectionRange(len, len)
      } catch { /* ignore */ }
    }

    function boardOpenGapAt(nodeKey, key) {
      boardOpenGap = { nodeKey, key }
      refreshChapterView()
      // 稍晚于大纲行 20ms 的聚焦回落，保证刚选完章节立刻点「文字 / 分段」时焦点仍落在输入框里。
      try { setTimeout(boardFocusOpenGap, 30) } catch { /* ignore */ }
    }

    /** 一条笔记前面的可编辑分组文字（点笔记间 ＋ 后出现；空着失焦就自动合并回去）。 */
    function boardPlanGapArea(nodeKey, gapKey, initial) {
      const ta = h('textarea', {
        class: 'wd-plan-note-text',
        rows: 1,
        placeholder: '写这一组的标题或说明…（回车可换行分段）',
        'aria-label': '笔记分组文字',
        dataset: { chapterId: nodeKey, gapKey },
      })
      ta.value = initial || ''
      ta.addEventListener('input', () => {
        boardSetGapText(nodeKey, gapKey, ta.value)
        boardGrowGapArea(ta)
        if (ta.value !== '' && boardGapIsOpen(nodeKey, gapKey)) boardOpenGap = null
      })
      ta.addEventListener('blur', () => {
        const closing = boardGapIsOpen(nodeKey, gapKey)
        if (closing) boardOpenGap = null
        if (ta.value === '') {
          boardSetGapText(nodeKey, gapKey, '')
          try {
            setTimeout(() => {
              if (!rootEl) return
              refreshChapterView()
              boardFocusOpenGap()
            }, 120)
          } catch { /* ignore */ }
        }
      })
      ta.addEventListener('keydown', e => {
        if (e.key === 'Escape' && ta.value === '') {
          e.preventDefault()
          if (boardGapIsOpen(nodeKey, gapKey)) boardOpenGap = null
          refreshChapterView()
        }
      })
      return ta
    }

    /** 两条相邻笔记之间（或首条之前 / 末条之后）的轻量插入点：悬停才出现「＋ 文字 / 分段」。 */
    function boardGapSlot(nodeKey, gapKey, where) {
      return h('div', { class: 'wd-plan-gap-slot' + (where ? ' ' + where : ''), dataset: { gapKey } },
        h('button', {
          class: 'wd-plan-gap-btn',
          type: 'button',
          title: '在这里插入文字或换行，把前后笔记分成两组',
          'aria-label': '插入笔记分组文字或换行',
          onClick: e => { e.stopPropagation(); boardOpenGapAt(nodeKey, gapKey) },
        }, ic('plus', 10), '文字 / 分段'))
    }

    /** 把一节里按顺序排好的笔记，按 node.noteGaps 切成若干块。 */
    function boardPlanNoteBlocks(node, notes) {
      const blocks = []
      let cur = null
      notes.forEach((n, i) => {
        const has = boardGapHasText(node, n.id) || boardGapIsOpen(node.id, n.id)
        if (i === 0) {
          cur = { gapKey: has ? n.id : null, text: has ? ((boardGapOf(node) && boardGapOf(node)[n.id]) || '') : '', notes: [n] }
        } else if (has) {
          if (cur) blocks.push(cur)
          cur = { gapKey: n.id, text: (boardGapOf(node) && boardGapOf(node)[n.id]) || '', notes: [n] }
        } else if (cur) {
          cur.notes.push(n)
        }
      })
      if (cur) blocks.push(cur)
      const tail = boardGapHasText(node, '$') || boardGapIsOpen(node.id, '$')
      if (tail) blocks.push({ gapKey: '$', text: (boardGapOf(node) && boardGapOf(node)['$']) || '', notes: [] })
      return blocks
    }

    function boardPlanNoteBlockEl(block, nodeKey, opts) {
      const blockEl = h('div', { class: 'wd-plan-note-block' + (block.notes.length ? '' : ' is-text-only') + (block.gapKey ? ' has-gap' : '') })
      if (opts && opts.showTopSlot) blockEl.appendChild(boardGapSlot(nodeKey, block.notes[0].id, 'is-top'))
      if (block.gapKey) blockEl.appendChild(boardPlanGapArea(nodeKey, block.gapKey, block.text))
      if (block.notes.length) {
        const wrap = h('div', { class: 'wd-plan-note-block-notes' })
        block.notes.forEach((n, i) => {
          wrap.appendChild(boardPlanNoteRow(n, nodeKey, opts))
          if (i < block.notes.length - 1) wrap.appendChild(boardGapSlot(nodeKey, block.notes[i + 1].id, 'is-between'))
        })
        blockEl.appendChild(wrap)
      }
      return blockEl
    }

    /** 中栏的一条“笔记链接”：比正文更轻，不是卡片；最多两行，点击在右栏打开笔记。
     * opts.inMaterial：用在 ③ 章节右栏的「规划」页——点击直接在右栏停靠打开（关闭回到规划）；
     * 拖到本规划稿内可调序，拖到中间正文则把整条笔记的纯文本插入到落点。 */
    function boardPlanNoteRow(n, nodeKey, opts) {
      const inMat = !!(opts && opts.inMaterial)
      const lead = noteCardLead(n, 160)
      const src = boardSourceLabel(n)
      const tip = inMat
        ? `点击在右栏打开这条笔记（关闭回到规划）${src ? ` · ${src}` : ''}\n拖到正文可插入整条笔记文字；拖到本规划稿内可调序`
        : `点击在右侧打开这条笔记${src ? ` · ${src}` : ''}\n拖动可调到别的小节或其它位置`
      const row = h('div', {
        class: 'wd-plan-note' + (!inMat && isActiveLibDetail('note', n.id) ? ' active' : ''),
        draggable: 'true',
        role: 'button',
        tabindex: '0',
        dataset: { noteId: n.id, chapterId: nodeKey },
        title: tip,
        'aria-label': `打开笔记：${lead}`,
      },
        h('span', { class: 'wd-plan-note-ic', 'aria-hidden': 'true' }, ic('note', 13)),
        h('span', { class: 'wd-plan-note-t' }, lead),
        h('button', {
          class: 'wd-iconbtn wd-plan-note-x',
          type: 'button',
          title: '从当前节点移出（笔记保留）',
          'aria-label': '从当前节点移出笔记',
          onClick: e => { e.stopPropagation(); boardDetachFromNode(n.id, nodeKey) },
        }, ic('close', 11)),
      )
      const openRow = () => {
        if (inMat && typeof openPlanNoteInDock === 'function') openPlanNoteInDock(n.id)
        else openLibDetail('note', n.id)
      }
      row.addEventListener('click', e => {
        if (e.target && e.target.closest && e.target.closest('.wd-plan-note-x')) return
        openRow()
      })
      row.addEventListener('keydown', e => {
        if (e.target !== row) return
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openRow() }
      })
      row.addEventListener('dragstart', e => {
        boardDrag = { noteId: n.id, fromKey: nodeKey }
        row.classList.add('dragging')
        boardSetDragging(true)
        if (inMat && typeof startMaterialDrag === 'function') {
          // 右栏规划：同时允许拖进正文（copy）与规划内调序（move），text/plain 保留整条笔记正文供落点使用
          startMaterialDrag(e, 'note', n, { effectAllowed: 'copyMove' })
        } else {
          try {
            e.dataTransfer.effectAllowed = 'move'
            e.dataTransfer.setData('text/plain', n.id)
          } catch { /* ignore */ }
        }
      })
      row.addEventListener('dragend', () => {
        boardDrag = null
        row.classList.remove('dragging')
        boardClearMark()
        boardSetDragging(false)
      })
      row.addEventListener('dragover', e => {
        if (!boardDrag) return
        e.preventDefault()
        e.stopPropagation()
        try { if (e.dataTransfer) e.dataTransfer.dropEffect = 'move' } catch { /* ignore */ }
        let where = 'after'
        try {
          const r = row.getBoundingClientRect()
          if (r && r.height > 0 && e.clientY && e.clientY < r.top + r.height / 2) where = 'before'
        } catch { /* ignore */ }
        boardSetMark(row, where === 'before' ? 'drop-before' : 'drop-after')
      })
      row.addEventListener('drop', e => {
        if (!boardDrag) return
        e.preventDefault()
        e.stopPropagation()
        const dragged = boardDrag.noteId
        const fromKey = boardDrag.fromKey
        const where = (boardMarkEl === row && boardMarkCls === 'drop-before') ? 'before' : 'after'
        boardDrag = null
        boardClearMark()
        boardSetDragging(false)
        boardDrop(dragged, nodeKey, n.id, where, fromKey)
      })
      return row
    }

    /** 规划稿的一节：大纲标题（来自左栏）+ 写作设定（折叠）+ 可编辑正文 + 下方挂载的笔记链接；② 中栏根节点不再重复标题。 */
    function boardPlanSection(sec, opts) {
      if (typeof boardPlanRichSection === 'function') return boardPlanRichSection(sec, opts)
      const inMat = !!(opts && opts.inMaterial)
      const nodeKey = sec.node.id
      const lvl = levelName(sec.depth)
      const notes = boardColumnAll(nodeKey)
      const ta = h('textarea', {
        class: 'wd-plan-body',
        rows: 1,
        placeholder: sec.isRoot
          ? `写本${lvl}主旨与思路：先写什么、分几步、每步用哪些材料…`
          : `写本${lvl}主旨与思路…`,
        'aria-label': `${sec.title}内容规划`,
        'data-focus-key': 'org-plan-' + nodeKey,
      })
      // 旧的「主旨」字段（gist）已并入规划正文：plan 为空时以旧主旨作为初始显示，用户一编辑就写入 plan 并清掉旧 gist
      const planText = String(sec.node.plan || '').trim()
      ta.value = planText ? sec.node.plan : (sec.node.gist || '')
      ta.addEventListener('input', () => {
        const h2 = findChapter(S.data.outline || [], nodeKey)
        if (!h2) return
        h2.node.plan = ta.value.slice(0, 50000)
        if (h2.node.gist) h2.node.gist = ''
        scheduleSave()
        boardGrowPlanArea(ta)
      })
      const metaDetails = boardPlanMetaDetails(sec.node, nodeKey)
      const rows = notes.map(n => boardPlanNoteRow(n, nodeKey, opts))
      let notesEl
      if (!notes.length) {
        notesEl = inMat
          ? h('div', { class: 'wd-plan-notes is-empty is-mat' },
              h('button', {
                class: 'wd-linkbtn wd-plan-addnote', type: 'button', title: '从项目笔记中给这一节挂笔记',
                onClick: e => { e.stopPropagation(); openLinksModal('note', nodeKey) },
              }, ic('plus', 11), '添加笔记'))
          : h('div', { class: 'wd-plan-notes is-empty' },
              h('div', { class: 'wd-plan-empty-note' }, ic('plus', 11), '从右侧拖一条笔记挂到这一节'))
      } else {
        const blocks = boardPlanNoteBlocks(sec.node, notes)
        const hasTail = blocks.some(b => b.gapKey === '$')
        const blockEls = blocks.map((b, i) => boardPlanNoteBlockEl(b, nodeKey, { showTopSlot: i === 0 && !b.gapKey, inMaterial: inMat }))
        if (!hasTail) blockEls.push(boardGapSlot(nodeKey, '$', 'is-bottom'))
        notesEl = h('div', { class: 'wd-plan-notes' }, blockEls)
      }
      // ② 大纲中栏：根节点标题已在顶部标题栏显示，规划稿内不再重复渲染，避免标题出现两次
      const hideHead = !inMat && sec.isRoot
      const secEl = h('section', {
        class: 'wd-plan-sec' + (sec.isRoot ? ' is-root' : '') + (sec.depth > 0 ? ' depth-' + Math.min(sec.depth, 3) : ''),
        dataset: { chapterId: nodeKey, depth: String(sec.depth) },
      },
        hideHead ? null : h('header', { class: 'wd-plan-sec-head' },
          sec.number ? h('span', { class: 'wd-plan-sec-no' }, sec.number) : null,
          h('h3', { class: 'wd-plan-sec-title' }, sec.title),
          inMat ? h('button', {
            class: 'wd-iconbtn wd-plan-addbtn', type: 'button', title: '给这一节添加笔记', 'aria-label': '给这一节添加笔记',
            onClick: e => { e.stopPropagation(); openLinksModal('note', nodeKey) },
          }, ic('plus', 12)) : null,
          h('span', { class: 'wd-plan-sec-note-n' }, rows.length ? `${rows.length} 条笔记` : ''),
        ),
        metaDetails,
        ta,
        notesEl,
      )
      secEl.addEventListener('dragover', e => {
        if (!boardDrag) return
        if (e.target && e.target.closest && e.target.closest('.wd-plan-note')) return
        e.preventDefault()
        try { if (e.dataTransfer) e.dataTransfer.dropEffect = 'move' } catch { /* ignore */ }
        boardSetMark(secEl, 'drop-into')
      })
      secEl.addEventListener('dragleave', e => {
        if (!boardDrag) return
        const to = e.relatedTarget
        if (to && secEl.contains(to)) return
        if (boardMarkEl === secEl) boardClearMark()
      })
      secEl.addEventListener('drop', e => {
        if (!boardDrag) return
        if (e.target && e.target.closest && e.target.closest('.wd-plan-note')) return
        e.preventDefault()
        const dragged = boardDrag.noteId
        const fromKey = boardDrag.fromKey
        boardDrag = null
        boardClearMark()
        boardSetDragging(false)
        boardDrop(dragged, nodeKey, null, 'after', fromKey)
      })
      return secEl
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
      // 打开即完成旧数据迁移（plan 纯文本 + noteIds → planDoc），再统计范围笔记数
      sections.forEach(sec => { if (typeof boardPlanEnsureDoc === 'function') boardPlanEnsureDoc(sec.node) })
      const scopeRefs = new Set()
      sections.forEach(sec => { for (const id of (typeof boardPlanRefIds === 'function' ? boardPlanRefIds(sec.node) : [])) scopeRefs.add(id) })
      const totalNotes = scopeRefs.size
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
      boardQueueGrowPlan()

      const el = h('section', {
        class: 'wd-org-board wd-org-board-rich',
        dataset: { chapterId: key, orgTab: 'plan' },
        'aria-label': `本${lvl}大纲规划：${title}`,
      },
        chrome.top,
        h('div', { class: 'wd-scroll wd-plan-scroll', 'data-scroll-key': 'org-plan' },
          h('header', { class: 'wd-board-head' },
            titleInput,
            h('span', { class: 'wd-mat-count', title: '本范围（含下级）挂载的笔记数' }, String(totalNotes)),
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
      const list = sortedNotes(S.data.notes.filter(n => notePassesBoardFilter(n, q)))
      return S.ui.boardHideUsed ? list.filter(n => !usageOf('note', n.id).length) : list
    }

    function boardPoolItems(list, key, canDrop) {
      if (!S.data.notes.length) return h('div', { class: 'wd-empty' }, '还没有笔记。\n可以点「新建笔记」从零写一条，点「导入笔记」从本机导入 Word / Markdown / 文本 / 图片，或点「挑选批注…」从 Zotero 只导入有用的那几条。')
      if (!list.length) return h('div', { class: 'wd-empty' }, S.ui.boardHideUsed ? '没有未归类的笔记。' : '没有匹配的笔记。')
      return list.map(n => boardPoolRow(n, key, canDrop))
    }

    /** 右栏的一行：可拖到中栏对应小节（= 挂到该节点），行尾 ＋ / ✓ 是键盘可达的同一动作（挂到当前选中节点）。 */
    function boardPoolRow(n, key, canDrop) {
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
        h('div', { class: 'wd-li-main' },
          h('div', { class: 't' }, lead),
          preview ? h('div', { class: 'x wd-note-preview' }, preview) : null,
          noteCardSourceLine(n),
          h('div', { class: 's' },
            color ? colorSwatch(color, 9) : null,
            noteAiSummaryText(n) ? h('span', { class: 'wd-badge wd-badge-accent', title: '主行是 AI 生成的内容摘要' }, 'AI 摘要') : null,
            noteAiSummaryStale(n) ? h('span', { class: 'wd-badge wd-badge-warn', title: '笔记内容在生成摘要后改过，可重新生成摘要' }, '摘要待更新') : null,
            n.kind === 'zotero-annotation' ? h('span', { class: 'wd-badge wd-badge-accent' }, 'Zotero 批注')
              : n.kind === 'zotero-note' ? h('span', { class: 'wd-badge wd-badge-accent' }, 'Zotero 笔记')
                : n.kind === 'file-block' ? h('span', { class: 'wd-badge wd-badge-accent', title: (n.source && n.source.fileName) || '' }, '文件段落')
                  : n.kind === 'image-note' ? h('span', { class: 'wd-badge wd-badge-accent', title: (n.source && n.source.fileName) || '' }, '图片')
                    : n.source && n.source.kind === 'local-file' ? h('span', { class: 'wd-badge wd-badge-accent', title: n.source.fileName || '' }, '导入文档')
                      : h('span', { class: 'wd-badge' }, '笔记'),
            isNoteTruncated(n) ? h('span', { class: 'wd-badge wd-badge-err', title: '导入时只拿到一小段内容，可能被截断' }, '内容异常') : null,
            n.edited ? h('span', { class: 'wd-badge wd-badge-warn', title: '你手动修改过，重新导入 Zotero 时会保留你的修改' }, '已修改') : null,
            inScope ? h('span', { class: 'wd-badge wd-badge-ok', title: inChapter ? `已经挂在「${boardColTitle(key)}」` : '已经挂在当前大纲范围内的小节下' }, inChapter ? '在本章' : '在本节') : null,
            others.length ? h('span', { class: 'wd-badge', title: '已挂在：' + others.map(x => x.node.title || '未命名章节').join('、') }, `已用于 ${others.length} 章`) : null,
            (n.tags || []).slice(0, 2).map(t => h('span', null, '#' + t)),
            h('span', null, fmtTime(n.updatedAt)),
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
      if (canDrop) {
        row.addEventListener('dragstart', e => {
          boardDrag = { noteId: n.id, fromKey: null }
          row.classList.add('dragging')
          boardSetDragging(true)
          try {
            e.dataTransfer.effectAllowed = 'copyMove'
            e.dataTransfer.setData('text/plain', n.id)
          } catch { /* ignore */ }
        })
        row.addEventListener('dragend', () => {
          boardDrag = null
          row.classList.remove('dragging')
          boardClearMark()
          boardSetDragging(false)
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

    function boardPoolCol() {
      if (S.ui.libDetail) {
        return h('section', { class: 'wd-org-pool detail', 'aria-label': '阅读 / 编辑' }, renderLibDetail({ backLabel: '全部笔记' }))
      }
      const key = orgChapterId()
      const canDrop = !!key
      const search = h('input', { class: 'wd-input', placeholder: '筛选笔记（标题 / 内容 / 标签）…', value: S.ui.noteFilter, 'data-focus-key': 'filter-notes' })
      const kindSel = libSelect([['all', '全部类型'], ['zotero-note', 'Zotero 笔记'], ['zotero-annotation', 'Zotero 批注'], ['file', '文件段落'], ['image', '图片笔记'], ['local', '本地笔记']], S.ui.noteKindFilter, '按类型筛选', v => { S.ui.noteKindFilter = v; boardPaintPool() })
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
      const col = h('section', { class: 'wd-org-pool', 'aria-label': '全部笔记' },
        h('header', { class: 'wd-pane-head wd-org-head' },
          h('span', { class: 'wd-pane-title wd-org-head-t' }, '全部笔记'),
          h('span', { class: 'wd-scope-chip', title: '作用域：全书（所有章节可用的笔记）' }, '全书'),
          countEl,
          h('span', { class: 'grow' }),
          h('label', { class: 'wd-picker-check' }, hideUsed, '只看未归类'),
        ),
        h('div', { class: 'wd-left-tools' },
          search,
          kindSel,
          sortSel,
          h('button', { class: 'wd-btn wd-btn-sm', title: '新建一条空白笔记，直接开始写', onClick: () => openLibDetail('note', null) }, ic('plus', 13), '新建笔记'),
          h('button', {
            class: 'wd-btn wd-btn-sm',
            title: '从本机导入为笔记：Word / Markdown / 文本（各成一条独立笔记，Word 转为完整 Markdown），图片（每张生成一条图片笔记，可改标题和说明）',
            onClick: importNotesFromLocal,
          }, ic('download', 13), '导入笔记'),
          h('button', {
            class: 'wd-btn wd-btn-sm wd-btn-primary',
            title: '从 Zotero 项目文献池里按颜色 / 类型 / 关键词挑选要导入的批注',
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
        listEl,
      )
      boardPaintPool()
      return col
    }

    /* —— 三栏 —— */

    function buildNoteOrganize() {
      // 整理页自身重绘（如点开/关闭分组输入框）要保留刚打开的 boardOpenGap，否则输入框会被清掉。
      boardResetHosts(true)
      const org = h('div', { class: 'wd-org' }, boardOutlineCol(), boardMiddleCol(), boardPoolCol())
      // 右栏不做批量勾选：选中只来自中栏卡片，「全选当前」不出现
      noteShownIds = []
      libListRefresh = () => refreshRegion('lib')
      libBarRefresh = boardPaintBar
      boardPaintBar()
      return org
    }
