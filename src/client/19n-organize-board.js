    /* ───────────────────────── render: 整理视图（左大纲 / 中本章资料板 / 右全部笔记） ───────────────────────── */

    /*
     * 资料库·笔记的「整理」子视图（设计稿 §17.7）：三栏。
     *   · 左栏 = 大纲章节：既是「看哪一章」的选择器，也是投放目标
     *           （拖到章节行 = 挂到这一章；从中栏拖来 = 从当前章改挂过去；拖到「未归类」= 解除全部章节关联）；
     *   · 中栏 = 选中章节的资料板（卡片）：本节挂着的全部笔记，列内拖动 / ↑↓ 调序；
     *           与写作页右栏「本节资料板」是同一个组件（boardCard + 同一套顺序 / AI 排序）；
     *           ✦ 让 AI 按本章排相关性并给理由；「生成核心观点」把本节（连同下级）的笔记聚成几条主张，
     *           勾选后写进本节计划条目（设计稿 §5，只读预览 + 写入前快照可撤销）；
     *           「按顺序逐条生成计划条目」退到「⋯」菜单里（每条笔记一条，机械版）；
     *   · 右栏 = 全部笔记清单：搜索 / 类型 / 颜色 / 排序 / 只看未归类，拖到中栏 = 挂到本章；
     *           点开某条笔记时右栏换成阅读 / 编辑区（关掉回到清单）。
     * 还没有大纲时：中栏提示先在大纲里搭章节，右栏仍可浏览，但不提供投放目标。
     * 一条笔记可以同时挂在多章（chapter.noteIds）：中栏显示的是「本章挂着的全部笔记」，
     * 顺序按 project.noteOrder[章节 id]，AI 理由按 project.noteRank[章节 id]。
     * 颜色仍然只是色块：卡片上带一个色块方便认人，不映射章节、没有固定含义。
     * 拖拽之外，↑/↓、「移到…」菜单和右栏行尾的 ＋ 提供键盘可达的同一套操作。
     */

    const BOARD_NONE = 'none'          // 「未归类」投放目标的键（与服务端 note-order.js 的 UNCLASSIFIED_KEY 一致）
    const BOARD_GIST_MAX = 60          // 计划条目主旨 / 卡片摘录的截断长度

    let boardDrag = null               // 正在拖动的笔记：{ noteId, fromKey }（fromKey = 中栏章节 id；从右栏拖出时为 null）
    let boardMarkEl = null             // 当前显示落点指示的元素
    let boardMarkCls = ''
    let boardColEls = new Map()        // 中栏列头复选框：章节 id -> { cb, ids }
    let boardRankBusy = null           // 正在让 AI 排序的章节 id（排序中禁用按钮）
    let boardRankUndo = null           // 最近一次 AI 排序前的状态：{ colKey, order, rank }（供「撤销 AI 排序」）
    let insightBusy = null             // 正在生成核心观点的章节 id（生成中禁用按钮）
    let insightUndo = null             // 最近一次写入核心观点前的计划条目快照：{ chapterId, before, addedIds }（供「撤销核心观点」）
    let boardBarHost = null            // 中栏批量操作条的宿主（局部重绘用）
    let boardPoolEls = null            // 右栏清单的局部重绘入口：{ list, count, colorHost, key, canDrop }

    function boardErr(e) {
      return e && e.message ? e.message : String(e)
    }

    /** 整理视图的局部宿主（切回清单视图时清掉，免得旧引用被误用）。 */
    function boardResetHosts() {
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

    /** 卡片上的来源：文献标题（+ 页码）。 */
    function boardSourceLabel(n) {
      const src = (n && n.source) || {}
      const base = materialGroupLabel('note', n)
      const page = Number(src.page)
      return Number.isFinite(page) && page > 0 ? `${base} · p.${page}` : base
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
      if (!ids.includes(noteId)) { target.node.noteIds = [...ids, noteId]; changed = true }
      if (fromKey && fromKey !== toKey) {
        const from = findChapter(S.data.outline || [], fromKey)
        const fids = (from && from.node.noteIds) || []
        if (fids.includes(noteId)) { from.node.noteIds = fids.filter(x => x !== noteId); changed = true }
      }
      if (changed) scheduleSave()
      return changed
    }

    /** 解除全部章节关联（拖到「未归类」）。 */
    function boardDetachAll(noteId) {
      let changed = false
      for (const { node } of flatten(S.data.outline || [])) {
        const ids = node.noteIds || []
        if (ids.includes(noteId)) { node.noteIds = ids.filter(x => x !== noteId); changed = true }
      }
      if (changed) scheduleSave()
      return changed
    }

    /** 整理页里的「挂到本章 / 移出本章」开关（右栏行尾的 ＋ / ✓，也是键盘可达路径）。 */
    function boardToggleChapter(noteId, key) {
      const hit = findChapter(S.data.outline || [], key)
      if (!hit) return
      const ids = hit.node.noteIds || []
      const had = ids.includes(noteId)
      hit.node.noteIds = had ? ids.filter(x => x !== noteId) : [...ids, noteId]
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
      const el = rootEl.querySelector(`.wd-bcard[data-note-id="${noteId}"]`)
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

    function boardRankWhen(iso) {
      try {
        const d = new Date(iso)
        if (isNaN(d.getTime())) return ''
        const pad = n => String(n).padStart(2, '0')
        return `${d.getMonth() + 1}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
      } catch { return '' }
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

    /* —— 「生成核心观点」（设计稿 §5）：只看笔记，只写计划条目 —— */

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
                return h('span', { class: 'wd-insight-note', title: n ? (n.title || '') : '这条笔记已经不在资料库里' },
                  n ? colorSwatch(noteColorOf(n), 9) : null,
                  h('span', { class: 't' }, n ? (n.title || noteGist(n, 40) || '未命名笔记') : '（已删除的笔记）'),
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

    /** 移出单条核心观点（整理页中栏「本节核心观点」行尾的 ×）。 */
    function boardRemoveClaim(colKey, cardId) {
      const hit = findChapter(S.data.outline || [], colKey)
      const card = hit && storyboardOf(hit.node).find(c => c.id === cardId)
      if (!hit || !card) return
      removeStoryboardCard(colKey, cardId)
      if (insightUndo && insightUndo.chapterId === colKey) insightUndo = null
      refreshChapterView()
      boardRefresh()
      toast('已移出 1 条核心观点')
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
      const card = h('article', {
        class: 'wd-bcard' + (selected ? ' selected' : '') + (active ? ' active' : ''),
        draggable: 'true',
        tabIndex: 0,
        dataset: { noteId: n.id },
        title: ctx.title || '单击在右侧打开 · 拖动调序',
        'aria-label': `笔记：${n.title || '未命名笔记'}（${ctx.ariaHint || '单击在右侧打开'}）`,
      },
        h('div', { class: 'wd-bcard-top' },
          cb,
          h('div', { class: 'wd-bcard-title' }, n.title || '未命名笔记'),
        ),
        h('div', { class: 'wd-bcard-x' }, noteGist(n, 90) || '（空笔记）'),
        (() => {
          const why = boardRankReason(colKey, n.id)
          return null
        })(),
        h('div', { class: 'wd-bcard-meta' },
          color ? colorSwatch(color, 9) : null,
          h('span', { class: 'wd-bcard-src', title: boardSourceLabel(n) }, boardSourceLabel(n)),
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
            // 写作页：拖到正文 = 插入摘录块、拖到计划条目 = 挂为该条材料；落在另一张卡片上 = 调序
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
      return h('section', { class: 'wd-org-board gate', 'aria-label': '资料板' },
        h('div', { class: 'wd-org-gate' },
          h('div', { class: 'wd-org-gate-t' }, '先在大纲里搭出章节，再把资料挂进来'),
          h('div', { class: 'wd-org-gate-s' }, '大纲页按章节收资料：左栏选章节，中栏是这一章的资料板，右栏是全部笔记。现在还没有章节，右栏可以先浏览。'),
          h('button', { class: 'wd-btn wd-btn-primary', type: 'button', onClick: orgGoEditOutline }, ic('pen', 13), '去编辑大纲'),
        ))
    }

    function boardPickGate() {
      return h('section', { class: 'wd-org-board gate', 'aria-label': '资料板' },
        h('div', { class: 'wd-org-gate' },
          h('div', { class: 'wd-org-gate-t' }, '先在左侧选择一个章节'),
          h('div', { class: 'wd-org-gate-s' }, '点左栏的章节，中间就显示它的资料板（大纲页与章节页共用同一个选中项：这里选了哪一节，回去就接着写哪一节）。新建或导入的笔记不会自动挂到任何章节——看中哪条笔记，再拖进来或点它右侧的 ＋，或者点右栏「挂到章节…」勾选。'),
        ))
    }

    function boardMiddleCol() {
      const key = orgChapterId()
      if (!key) return boardColumns().length ? boardPickGate() : boardGate()
      const hit = findChapter(S.data.outline || [], key)
      if (!hit) return boardPickGate()
      const notes = boardColumnAll(key)
      const ids = notes.map(n => n.id)
      const sbCards = storyboardOf(hit.node)
      const title = boardColTitle(key)
      const lvl = levelName(hit.depth)   // 章 / 节 / 小节：文案随层级走（设计稿 §6）
      const orgTab = S.ui.orgTab === 'notes' ? 'notes' : 'plan'

      // 中栏视图切换：左「内容规划」（自由书写、只作参考、不回写草稿）/ 右「参考笔记」（笔记整理）
      const tabBtn = (tab, icon, label, badge) => h('button', {
        class: 'wd-mat-tab wd-org-tab' + (orgTab === tab ? ' on' : ''),
        type: 'button', role: 'tab', 'aria-selected': String(orgTab === tab),
        title: tab === 'plan'
          ? '内容规划：在这里自由写这一节打算怎么写，只作参考；不同步到章节和全文，不计字数'
          : '参考笔记：这一章挂着的笔记，可拖动调序、拖到左侧大纲改挂到别的章节',
        onClick: () => {
          if (orgTab === tab) return
          S.ui.orgTab = tab
          saveUiPrefs()
          refreshRegion('center')
        },
      }, ic(icon, 12), h('span', null, label), badge !== undefined ? h('span', { class: 'wd-mat-tab-n' }, String(badge)) : null)

      const tabsEl = h('div', { class: 'wd-mat-tabs wd-org-tabs', role: 'tablist', 'aria-label': `本${lvl}视图：内容规划 / 参考笔记` },
        tabBtn('plan', 'pen', '内容规划'),
        tabBtn('notes', 'note', '参考笔记', ids.length),
      )

      // —— 左：内容规划（自由书写的空白编辑视图，只作参考，不与章节/全文同步） ——
      const planArea = h('textarea', {
        class: 'wd-textarea wd-plan-area', rows: 8,
        placeholder: `在这里自由写本${lvl}的内容规划：先写什么、分几段、每段放什么材料、哪些先不写……\n\n只作为你的规划参考，不会同步到「章节」和「全文」。`,
        'aria-label': `本${lvl}内容规划`, 'data-focus-key': 'org-plan',
      })
      planArea.value = hit.node.plan || ''
      planArea.addEventListener('input', () => {
        const h2 = findChapter(S.data.outline || [], key)
        if (!h2) return
        h2.node.plan = planArea.value.slice(0, 50000)
        scheduleSave()
      })
      // —— 本章设定：写作要求 / 目标字数 / 主旨（供 AI 生成、AI 排序与页脚目标字数进度使用；保存进大纲结构） ——
      const setField = (label, control, cls) => h('label', { class: 'wd-set-field' + (cls ? ' ' + cls : '') }, h('span', { class: 'wd-set-label' }, label), control)
      const reqArea = h('textarea', {
        class: 'wd-textarea wd-set-requirement', rows: 3,
        placeholder: `本${lvl}要回应什么问题、篇幅侧重、哪些内容不展开……（供 AI 生成初稿与 AI 排序参考）`,
        'aria-label': '写作要求',
      })
      reqArea.value = hit.node.requirement || ''
      reqArea.addEventListener('input', () => {
        const h2 = findChapter(S.data.outline || [], key)
        if (!h2) return
        h2.node.requirement = reqArea.value.slice(0, 5000)
        scheduleSave()
      })
      const targetInput = h('input', {
        class: 'wd-input wd-set-target', type: 'number', min: '0', step: '100',
        placeholder: '如 3000', 'aria-label': '目标字数',
        value: hit.node.targetWords ? String(hit.node.targetWords) : '',
      })
      targetInput.addEventListener('input', () => {
        const h2 = findChapter(S.data.outline || [], key)
        if (!h2) return
        h2.node.targetWords = Math.max(0, Math.round(Number(targetInput.value) || 0))
        scheduleSave()
        if (typeof refreshDraftMeta === 'function') { try { refreshDraftMeta() } catch { /* ignore */ } }
      })
      const gistInput = h('input', {
        class: 'wd-input wd-set-gist', type: 'text', maxLength: 600,
        placeholder: '一句话概括本节主旨（供 AI 参考）', 'aria-label': '主旨',
        value: hit.node.gist || '',
      })
      gistInput.addEventListener('input', () => {
        const h2 = findChapter(S.data.outline || [], key)
        if (!h2) return
        h2.node.gist = gistInput.value.slice(0, 600)
        scheduleSave()
      })
      const settingCard = h('section', { class: 'wd-plan-card wd-set-card', 'aria-label': `本${lvl}设定` },
        h('div', { class: 'wd-plan-head' },
          h('span', { class: 'wd-plan-title' }, '本章设定'),
          h('span', { class: 'wd-faint' }, '供 AI 生成 / AI 排序与页脚目标字数进度使用'),
        ),
        h('div', { class: 'wd-set-grid' },
          setField('写作要求', reqArea, 'wd-set-wide'),
          setField('目标字数', targetInput, 'wd-set-narrow'),
          setField('主旨', gistInput, 'wd-set-grow'),
        ),
      )

      // —— 核心观点（storyboard）：由「生成核心观点」写入或手动添加；可改可删，写作 / AI 排序都会参考 ——
      const claimsCard = h('section', { class: 'wd-plan-card wd-claims-card', 'aria-label': `本${lvl}核心观点` },
        h('div', { class: 'wd-plan-head' },
          h('span', { class: 'wd-plan-title' }, '核心观点'),
          h('span', { class: 'wd-faint' }, sbCards.length ? `共 ${sbCards.length} 条 · 可改可删` : '还没有核心观点'),
          h('span', { class: 'grow' }),
          h('button', { class: 'wd-btn wd-btn-sm', type: 'button', title: '手动添加一条核心观点', onClick: () => { addStoryboardCard(key, {}); boardRefresh() } }, ic('plus', 12), '添加'),
        ),
        sbCards.length
          ? h('div', { class: 'wd-claim-list' }, sbCards.map((c, i) => {
              const noteN = (Array.isArray(c.evidence) ? c.evidence : []).filter(e => e && e.kind === 'note').length
              const ta = h('textarea', { class: 'wd-input wd-claim-input', rows: 2, placeholder: '用一两句话写明这条核心观点…', 'aria-label': `核心观点 ${i + 1}` })
              ta.value = c.claim || ''
              ta.addEventListener('input', () => {
                const h2 = findChapter(S.data.outline || [], key)
                const card = h2 && storyboardOf(h2.node).find(x => x.id === c.id)
                if (!card) return
                card.claim = ta.value.slice(0, 500)
                scheduleSave()
              })
              return h('div', { class: 'wd-claim-row' },
                h('span', { class: 'wd-claim-idx' }, String(i + 1)),
                ta,
                noteN ? h('span', { class: 'wd-claim-ev', title: '挂为依据的笔记数' }, `${noteN} 条笔记`) : null,
                h('button', { class: 'wd-iconbtn', type: 'button', title: '删除这条核心观点', 'aria-label': `删除核心观点 ${i + 1}`, onClick: () => { removeStoryboardCard(key, c.id); boardRefresh() } }, ic('close', 12)),
              )
            }))
          : h('div', { class: 'wd-plan-empty' }, '切到「参考笔记」点「生成核心观点」，或在右上角点「添加」手写一条。'),
      )

      const planView = h('div', { class: 'wd-plan-view wd-scroll', 'data-scroll-key': 'org-plan' },
        settingCard,
        claimsCard,
        h('section', { class: 'wd-plan-card', 'aria-label': `本${lvl}内容规划` },
          h('div', { class: 'wd-plan-head' },
            h('span', { class: 'wd-plan-title' }, '内容规划'),
            h('span', { class: 'wd-faint' }, '只作参考：不同步到章节和全文，不计字数、不参与导出'),
          ),
          planArea,
        ),
      )

      // —— 右：参考笔记（目前的笔记整理功能） ——
      const prevLvl = lvl
      const cb = h('input', { type: 'checkbox', checked: ids.length > 0 && ids.every(id => S.transient.noteSel.has(id)), title: `全选本${prevLvl}` })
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
      if (orgTab === 'notes') boardColEls = new Map([[key, { cb, ids }]])
      else boardColEls = new Map()
      boardBarHost = orgTab === 'notes' ? h('div', { class: 'wd-batch-host' }) : null
      const notesView = h('div', { class: 'wd-org-notesview' },
        h('div', { class: 'wd-org-bar' },
          h('span', { class: 'wd-faint' }, `从右栏拖入笔记；拖到左侧大纲 = 转移到那一节（当前${lvl}会移出）；单击在右侧打开；拖动调序（Alt+↑/↓）。`),
        ),
        boardBarHost,
        h('div', { class: 'wd-board-cards wd-scroll', 'data-scroll-key': 'org-board' }, notes.map(n => boardCard(n, key, ids))),
        notes.length ? null : h('div', { class: 'wd-board-empty' }, `把右栏的笔记拖到这里（挂到本${lvl}）；也可以点右栏笔记右侧的 ＋`),
      )

      // —— AI 工具条：参考笔记页 = 相关性排序 / 撤销 / 生成核心观点；内容规划页 = 生成核心观点 ——
      // 这些动作一直在后端与 19n 的 boardRankColumn / boardGenerateInsights 里，只是重构后没有按钮调用它们。
      const aiBar = h('div', { class: 'wd-board-ai' },
        orgTab === 'notes' ? h('button', {
          class: 'wd-btn wd-btn-sm', type: 'button',
          disabled: !ids.length || boardRankBusy === key,
          title: ids.length ? `让 AI 按本${lvl}的写作要求、核心观点和项目大纲给 ${ids.length} 条笔记排相关性顺序（只改顺序与解释，可撤销）` : '本节点还没有挂笔记',
          onClick: () => openBoardRankConfirm(key, ids.length),
        }, ic('spark', 13), boardRankBusy === key ? '排序中…' : 'AI 相关性排序') : null,
        orgTab === 'notes' && boardRankUndo && boardRankUndo.colKey === key ? h('button', {
          class: 'wd-btn wd-btn-sm', type: 'button', title: '恢复 AI 排序前的顺序与理由',
          onClick: () => boardUndoRank(),
        }, '撤销 AI 排序') : null,
        h('span', { class: 'grow' }),
        h('button', {
          class: 'wd-btn wd-btn-sm', type: 'button',
          disabled: insightBusy === key,
          title: `把本${lvl}及下级挂着的笔记聚成几条核心观点：先预览、勾选改写后再写入（不会直接改正文）`,
          onClick: () => boardGenerateInsights(key),
        }, ic('spark', 13), insightBusy === key ? '生成中…' : '生成核心观点'),
      )

      const el = h('section', { class: 'wd-org-board', dataset: { chapterId: key, orgTab }, 'aria-label': `本${lvl}资料板：${title}` },
        h('header', { class: 'wd-board-head' },
          orgTab === 'notes' ? cb : null,
          h('span', { class: 'wd-board-title', title }, title),
          orgTab === 'notes' ? h('span', { class: 'wd-mat-count' }, String(ids.length)) : null,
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
        tabsEl,
        aiBar,
        orgTab === 'notes' ? notesView : planView,
      )
      // 参考笔记视图：拖到资料板的空白处 = 挂到这一章末尾（卡片之间的落点由卡片自己处理）
      if (orgTab === 'notes') {
        el.addEventListener('dragover', e => {
          if (!boardDrag) return
          e.preventDefault()
          boardSetMark(el, 'drop-into')
        })
        el.addEventListener('drop', e => {
          if (!boardDrag) return
          e.preventDefault()
          const dragged = boardDrag.noteId
          const fromKey = boardDrag.fromKey
          boardDrag = null
          boardClearMark()
          boardDrop(dragged, key, null, 'after', fromKey)
        })
      }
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
      const list = sortedNotes(S.data.notes.filter(n => notePassesFilter(n, q)))
      return S.ui.boardHideUsed ? list.filter(n => !usageOf('note', n.id).length) : list
    }

    function boardPoolItems(list, key, canDrop) {
      if (!S.data.notes.length) return h('div', { class: 'wd-empty' }, '还没有笔记。\n可以点「新建笔记」从零写一条，点「导入笔记」从本机导入 Word / Markdown / 文本 / 图片，或点「挑选批注…」从 Zotero 只导入有用的那几条。')
      if (!list.length) return h('div', { class: 'wd-empty' }, S.ui.boardHideUsed ? '没有未归类的笔记。' : '没有匹配的笔记。')
      return list.map(n => boardPoolRow(n, key, canDrop))
    }

    /** 右栏的一行：可拖到中栏（= 挂到本章），行尾 ＋ / ✓ 是键盘可达的同一动作。 */
    function boardPoolRow(n, key, canDrop) {
      const color = noteColorOf(n)
      const inChapter = !!key && boardChapterNoteIds(key).includes(n.id)
      const others = usageOf('note', n.id).filter(x => x.node.id !== key)
      const row = h('div', {
        class: 'wd-org-row' + (isActiveLibDetail('note', n.id) ? ' active' : '') + (inChapter ? ' in-chapter' : ''),
        draggable: canDrop ? 'true' : null,
        dataset: { noteId: n.id },
        title: canDrop ? `单击打开；拖到中间的资料板 = 挂到「${boardColTitle(key)}」` : '单击打开',
      },
        h('div', { class: 'wd-li-main' },
          h('div', { class: 't' }, n.title || '未命名笔记'),
          h('div', { class: 's' },
            color ? colorSwatch(color, 9) : null,
            n.kind === 'zotero-annotation' ? h('span', { class: 'wd-badge wd-badge-accent' }, 'Zotero 批注')
              : n.kind === 'zotero-note' ? h('span', { class: 'wd-badge wd-badge-accent' }, 'Zotero 笔记')
                : n.kind === 'file-block' ? h('span', { class: 'wd-badge wd-badge-accent', title: (n.source && n.source.fileName) || '' }, '文件段落')
                  : n.kind === 'image-note' ? h('span', { class: 'wd-badge wd-badge-accent', title: (n.source && n.source.fileName) || '' }, '图片')
                    : n.source && n.source.kind === 'local-file' ? h('span', { class: 'wd-badge wd-badge-accent', title: n.source.fileName || '' }, '导入文档')
                      : h('span', { class: 'wd-badge' }, '笔记'),
            isNoteTruncated(n) ? h('span', { class: 'wd-badge wd-badge-err', title: '导入时只拿到一小段内容，可能被截断' }, '内容异常') : null,
            n.edited ? h('span', { class: 'wd-badge wd-badge-warn', title: '你手动修改过，重新导入 Zotero 时会保留你的修改' }, '已修改') : null,
            inChapter ? h('span', { class: 'wd-badge wd-badge-ok', title: `已经挂在「${boardColTitle(key)}」` }, '在本章') : null,
            others.length ? h('span', { class: 'wd-badge', title: '已挂在：' + others.map(x => x.node.title || '未命名章节').join('、') }, `已用于 ${others.length} 章`) : null,
            (n.tags || []).slice(0, 2).map(t => h('span', null, '#' + t)),
            h('span', null, fmtTime(n.updatedAt)),
          ),
          h('div', { class: 'x' }, noteListPreview(n, 90)),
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
          try {
            e.dataTransfer.effectAllowed = 'copyMove'
            e.dataTransfer.setData('text/plain', n.id)
          } catch { /* ignore */ }
        })
        row.addEventListener('dragend', () => {
          boardDrag = null
          row.classList.remove('dragging')
          boardClearMark()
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
      boardResetHosts()
      const org = h('div', { class: 'wd-org' }, boardOutlineCol(), boardMiddleCol(), boardPoolCol())
      // 右栏不做批量勾选：选中只来自中栏卡片，「全选当前」不出现
      noteShownIds = []
      libListRefresh = () => refreshRegion('lib')
      libBarRefresh = boardPaintBar
      boardPaintBar()
      return org
    }

    /* —— 生成计划条目 —— */

    /**
     * 把一章里的笔记按当前顺序写成这一章的计划条目：每条笔记一条
     * （主旨 = 笔记首句，材料 = 这条笔记）。不新建章节、也不改章节材料。
     */
    function openPlanFromColumnModal(colKey, noteIds) {
      if (!S.data.project) return
      const col = boardColumns().find(c => c.key === colKey)
      if (!col || !col.node) return
      const notes = (noteIds || []).map(id => S.data.notes.find(n => n.id === id)).filter(Boolean)
      if (!notes.length) return
      const list = ensureStoryboard(col.node)
      const haveEv = new Set()
      for (const c of list) for (const e of (c.evidence || [])) if (e && e.kind === 'note') haveEv.add(e.id)
      const fresh = notes.filter(n => !haveEv.has(n.id))
      const skipped = notes.length - fresh.length
      if (!fresh.length) {
        toast(`「${col.title}」的核心观点里已经有这 ${notes.length} 条笔记`)
        return
      }
      const preview = h('div', { class: 'wd-promote-preview' }, fresh.slice(0, 5).map(n => h('div', { class: 'wd-promote-row' },
        colorSwatch(noteColorOf(n), 9),
        h('span', { class: 't' }, noteGist(n, 70) || n.title || '未命名笔记'),
      )))
      const status = h('div', { class: 'wd-form-hint' })
      const apply = () => {
        const hit = findChapter(S.data.outline || [], col.node.id)
        if (!hit) { status.textContent = '这一章已经被删除'; return }
        const target = ensureStoryboard(hit.node)
        const have = new Set()
        for (const c of target) for (const e of (c.evidence || [])) if (e && e.kind === 'note') have.add(e.id)
        let added = 0
        for (const n of fresh) {
          if (have.has(n.id)) continue
          target.push({ id: newSbCardId(), role: 'other', claim: noteGist(n), note: boardSourceLabel(n), evidence: [{ kind: 'note', id: n.id }] })
          added++
        }
        S.ui.selectedChapterId = hit.node.id
        S.ui.collapsed[hit.node.id] = false
        S.transient.preview = null
        scheduleSave()
        closeModal()
        refreshChapterView()
        boardRefresh()
        toast(`已按当前顺序给「${col.title}」生成 ${added} 条核心观点${skipped ? `，跳过 ${skipped} 条已有观点的笔记` : ''}`)
      }
      showModal({
        title: '逐条生成核心观点',
        width: 560,
        content: h('div', { class: 'wd-promote' },
          h('div', { class: 'wd-form-hint' }, `把「${col.title}」这一章的 ${notes.length} 条笔记按当前顺序写成核心观点：每条笔记一条（主旨 = 笔记首句，材料 = 这条笔记）。${skipped ? `其中 ${skipped} 条已经有观点，会跳过。` : ''}`),
          h('div', { class: 'wd-form-label', style: { marginTop: '8px' } }, `预览（前 ${Math.min(5, fresh.length)} 条）`),
          preview,
          fresh.length > 5 ? h('div', { class: 'wd-faint' }, `… 另有 ${fresh.length - 5} 条`) : null,
          status,
        ),
        footer: [
          h('button', { class: 'wd-btn', onClick: () => closeModal() }, '取消'),
          h('button', { class: 'wd-btn wd-btn-primary', onClick: apply }, '生成'),
        ],
      })
    }
