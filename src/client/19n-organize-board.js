    /* ───────────────────────── render: 整理视图（按章节分列的卡片墙） ───────────────────────── */

    /*
     * 资料库·笔记的「整理」子视图（设计稿 §17.5：主题层并入大纲）：列 = 大纲章节（+ 未归类），卡片 = 笔记。
     *   · 一条笔记只出现在「大纲顺序里第一个把它挂进材料的章节」那一列（一条笔记一行，避免重复卡片）；
     *   · 列内拖动 = 调序，跨列拖动 = 改挂章节（从来源章移除、加入目标章）；顺序写进 project.noteOrder；
     *   · 列头「生成计划条目」把这一列的笔记按当前顺序写成这一章的计划条目。
     * 颜色仍然只是色块：卡片上带一个色块方便认人，不映射章节、没有固定含义。
     * 拖拽之外，↑/↓ 与「移到…」菜单提供键盘可达的同一套操作。
     */

    const BOARD_NONE = 'none'          // 「未归类」列键（与服务端 note-order.js 的 UNCLASSIFIED_KEY 一致）
    const BOARD_GIST_MAX = 60          // 计划条目主旨 / 卡片摘录的截断长度

    let boardDrag = null               // 正在拖动的卡片：{ noteId }
    let boardMarkEl = null             // 当前显示落点指示的元素
    let boardMarkCls = ''
    let boardColEls = new Map()        // 列键 -> { cb, ids }（当前卡片墙里的列头复选框）
    let boardRankBusy = null           // 正在让 AI 排序的列键（排序中禁用该列按钮）
    let boardRankUndo = null           // 最近一次 AI 排序前的状态：{ colKey, order: [...], rank: 旧理由|null }（供「撤销 AI 排序」）

    function boardErr(e) {
      return e && e.message ? e.message : String(e)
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

    /** 一条笔记落在哪一列：大纲顺序里第一个把它挂进材料的章节；没有就是「未归类」。 */
    function boardKeyOf(n) {
      const id = n && n.id
      if (!id) return BOARD_NONE
      for (const { node } of flatten(S.data.outline || [])) {
        if ((node.noteIds || []).includes(id)) return node.id
      }
      return BOARD_NONE
    }

    function boardColumns() {
      const cols = flatten(S.data.outline || []).map(({ node, depth }) => ({
        key: node.id,
        title: String(node.title || '').trim() || '未命名章节',
        node,
        depth: depth || 0,
      }))
      cols.push({ key: BOARD_NONE, title: '未归类', node: null, depth: 0 })
      return cols
    }

    function boardColTitle(key) {
      if (key === BOARD_NONE) return '未归类'
      const hit = findChapter(S.data.outline || [], key)
      return hit ? (String(hit.node.title || '').trim() || '未命名章节') : '未归类'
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

    /** 某一列里当前可见（已筛选）的笔记，按列顺序。 */
    function boardColumnNotes(list, key) {
      return boardSortByOrder(list.filter(n => boardKeyOf(n) === key), key)
    }

    /** 某一列里全部笔记（不受筛选影响），按列顺序。写顺序时用它，隐藏的笔记不会被丢掉。 */
    function boardColumnAll(key) {
      return boardSortByOrder(sortedNotes(S.data.notes).filter(n => boardKeyOf(n) === key), key)
    }

    /** 整张卡片墙的顺序（每列都覆盖）。服务端是整体替换，所以每次都发全量。 */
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
     * 改挂章节：从来源章的材料里移除、加入目标章的材料；拖到「未归类」= 解除全部章节关联。
     * 只改大纲（章节材料），随自动保存落盘；返回这次是否真的改了。其它章节的关联不动。
     */
    function boardAttachNote(noteId, fromKey, toKey) {
      let changed = false
      if (toKey === BOARD_NONE) {
        for (const { node } of flatten(S.data.outline || [])) {
          const ids = node.noteIds || []
          if (ids.includes(noteId)) { node.noteIds = ids.filter(x => x !== noteId); changed = true }
        }
      } else {
        const target = findChapter(S.data.outline || [], toKey)
        if (!target) throw new Error('目标章节已不存在')
        const ids = target.node.noteIds || []
        if (!ids.includes(noteId)) { target.node.noteIds = [...ids, noteId]; changed = true }
        if (fromKey && fromKey !== BOARD_NONE && fromKey !== toKey) {
          const from = findChapter(S.data.outline || [], fromKey)
          const fids = (from && from.node.noteIds) || []
          if (fids.includes(noteId)) { from.node.noteIds = fids.filter(x => x !== noteId); changed = true }
        }
      }
      if (changed) scheduleSave()
      return changed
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

    /** 列头复选框跟随列内勾选情况（全选 / 部分 / 未选）。 */
    function boardSyncColCb(key) {
      const g = boardColEls.get(key)
      if (!g) return
      const sel = g.ids.filter(id => S.transient.noteSel.has(id)).length
      g.cb.checked = g.ids.length > 0 && sel === g.ids.length
      g.cb.indeterminate = sel > 0 && sel < g.ids.length
    }

    /* —— 移动：拖放 / ↑↓ / 「移到…」共用 —— */

    /**
     * 把一条笔记放到某列的某个位置。targetId 为空 = 放到该列末尾；where = 'before' | 'after'。
     * 跨列时先改挂章节再写顺序（改完后它自然不在原列的顺序里）。
     */
    async function boardDrop(noteId, toKey, targetId, where) {
      const n = S.data.notes.find(x => x.id === noteId)
      if (!n) return
      const fromKey = boardKeyOf(n)
      // 拖回自己身上不算数；拖到本列空白处 = 移到本列末尾
      if (targetId && targetId === noteId) return
      let moved = false
      let landed = toKey
      try {
        if (fromKey !== toKey) {
          boardAttachNote(noteId, fromKey, toKey)
          const after = S.data.notes.find(x => x.id === noteId)
          landed = after ? boardKeyOf(after) : toKey
          moved = true
        }
        const next = boardFullOrder()
        const ids = (next[landed] || []).filter(id => id !== noteId)
        const at = targetId && landed === toKey ? ids.indexOf(targetId) : -1
        ids.splice(at < 0 ? ids.length : where === 'before' ? at : at + 1, 0, noteId)
        next[landed] = ids
        await boardSaveOrder(next)
        if (moved) {
          if (landed === toKey) toast(toKey === BOARD_NONE ? '已解除章节关联（未归类）' : `已挂到「${boardColTitle(toKey)}」`)
          else toast(`已挂到「${boardColTitle(toKey)}」，但它还挂在「${boardColTitle(landed)}」，卡片显示在后者`)
        }
      } catch (e) {
        toast(moved ? '已改挂章节，但顺序没保存成功：' + boardErr(e) : '移动失败：' + boardErr(e), 'err')
      }
      if (moved) refreshChapterView()
      else if (libListRefresh) libListRefresh()
      boardRefocus(noteId)
    }

    /** 列内上移 / 下移一格：相邻的那张按「当前可见顺序」算，筛选时也符合直觉。 */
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
      if (libListRefresh) libListRefresh()
      boardRefocus(noteId)
    }

    /** 「移到…」：不靠拖拽也能换列（键盘可达）。 */
    function openBoardMoveMenu(anchor, n) {
      const cur = boardKeyOf(n)
      const items = boardColumns().map(col => ({
        label: col.key === BOARD_NONE ? '未归类（解除全部章节关联）' : '　'.repeat(Math.max(0, col.depth || 0)) + col.title,
        icon: col.key === BOARD_NONE ? 'note' : 'link',
        checked: col.key === cur,
        disabled: col.key === cur,
        onClick: () => boardDrop(n.id, col.key, null, 'after'),
      }))
      openMenu(anchor, items, 'right')
    }

    /** 列头 ⋯ → 打开这一章（回到写作模式并选中）。 */
    function boardOpenChapter(node) {
      if (!node) return
      expandAncestors(node.id)
      S.ui.selectedChapterId = node.id
      S.transient.sel = null
      setMode('write')
      refreshChapterView()
    }

    /** 列头 ⋯ → 重命名章节（就地改大纲里的标题，随自动保存落盘）。 */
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
      confirmDialog({
        title: 'AI 相关性排序',
        message: `让 AI 按章节「${title}」的写作要求、计划条目和项目大纲，给挂在这一章的 ${count} 条笔记排一个相关性顺序，并给每条一句理由。\n\n只调整这一列里的顺序和解释：不会改章节关联、不会改笔记内容、不会删笔记。排完仍可拖动调整，也可以点「撤销 AI 排序」恢复原来的顺序与理由。`,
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
      if (libListRefresh) libListRefresh()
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
        if (libListRefresh) libListRefresh()
      }
    }

    async function boardUndoRank() {
      if (!boardRankUndo || !S.data.project || boardRankBusy) return
      const { colKey, order, rank } = boardRankUndo
      const pid = S.data.project.id
      boardRankBusy = colKey
      try {
        // 只恢复这一列：排序期间新拖进这一列的笔记接在旧顺序后面；其他列不动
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
        if (libListRefresh) libListRefresh()
      }
    }

    /* —— 卡片 —— */

    function boardCard(n, colKey, siblingIds) {
      const selected = S.transient.noteSel.has(n.id)
      const cb = h('input', { type: 'checkbox', checked: selected, title: '选择' })
      cb.addEventListener('click', e => e.stopPropagation())
      const active = isActiveLibDetail('note', n.id)
      const color = noteColorOf(n)
      const first = siblingIds[0] === n.id
      const last = siblingIds[siblingIds.length - 1] === n.id
      const card = h('article', {
        class: 'wd-bcard' + (selected ? ' selected' : '') + (active ? ' active' : ''),
        draggable: 'true',
        tabIndex: 0,
        dataset: { noteId: n.id },
        'aria-label': `笔记：${n.title || '未命名笔记'}`,
      },
        h('div', { class: 'wd-bcard-top' },
          cb,
          h('button', { class: 'wd-bcard-title', type: 'button', title: n.title || '未命名笔记', onClick: () => openLibDetail('note', n.id) }, n.title || '未命名笔记'),
        ),
        h('div', { class: 'wd-bcard-x', title: '点击阅读 / 编辑', onClick: () => openLibDetail('note', n.id) }, noteGist(n, 90) || '（空笔记）'),
        (() => {
          const why = colKey === BOARD_NONE ? '' : boardRankReason(colKey, n.id)
          return why ? h('div', { class: 'wd-bcard-why', title: 'AI 排序理由：' + why }, ic('spark', 10), h('span', { class: 'wd-bcard-why-t' }, why)) : null
        })(),
        h('div', { class: 'wd-bcard-meta' },
          color ? colorSwatch(color, 9) : null,
          h('span', { class: 'wd-bcard-src', title: boardSourceLabel(n) }, boardSourceLabel(n)),
          usageBadges('note', n.id),
          isNoteTruncated(n) ? h('span', { class: 'wd-badge wd-badge-err', title: '导入时只拿到一小段内容，可能被截断' }, '内容异常') : null,
        ),
        h('div', { class: 'wd-bcard-acts' },
          h('button', { class: 'wd-iconbtn', type: 'button', title: '上移', 'aria-label': '上移', disabled: first, onClick: () => boardMove(n.id, colKey, -1, siblingIds) }, ic('up', 12)),
          h('button', { class: 'wd-iconbtn', type: 'button', title: '下移', 'aria-label': '下移', disabled: last, onClick: () => boardMove(n.id, colKey, 1, siblingIds) }, ic('down', 12)),
          h('button', { class: 'wd-iconbtn', type: 'button', title: '移到…', 'aria-label': '移到其他章节', onClick: e => openBoardMoveMenu(e.currentTarget, n) }, ic('more', 12)),
        ),
      )
      noteRowEls.set(n.id, { cb, row: card })
      cb.addEventListener('change', () => {
        if (cb.checked) S.transient.noteSel.add(n.id); else S.transient.noteSel.delete(n.id)
        card.classList.toggle('selected', cb.checked)
        boardSyncColCb(colKey)
        if (libBarRefresh) libBarRefresh()
      })
      // 复选框与右上角按钮上按下鼠标不该开始拖卡片
      let noDrag = false
      card.addEventListener('mousedown', e => {
        const t = e.target
        noDrag = !!(t && t.closest && t.closest('input, .wd-bcard-acts'))
      }, true)
      card.addEventListener('dragstart', e => {
        if (noDrag) { e.preventDefault(); noDrag = false; return }
        boardDrag = { noteId: n.id }
        card.classList.add('dragging')
        try {
          e.dataTransfer.effectAllowed = 'move'
          e.dataTransfer.setData('text/plain', n.id)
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
        boardDrag = null
        boardClearMark()
        boardDrop(dragged, colKey, n.id, before ? 'before' : 'after')
      })
      card.addEventListener('keydown', e => {
        if (e.target !== card) return
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openLibDetail('note', n.id) }
        else if (e.altKey && e.key === 'ArrowUp') { e.preventDefault(); boardMove(n.id, colKey, -1, siblingIds) }
        else if (e.altKey && e.key === 'ArrowDown') { e.preventDefault(); boardMove(n.id, colKey, 1, siblingIds) }
      })
      return card
    }

    /* —— 卡片墙 —— */

    /** 末尾的「新建章节」：点一下变成输入框，回车创建（列就是章节，所以直接在大纲末尾加一章）。 */
    function boardAddCol() {
      const input = h('input', { class: 'wd-input wd-input-sm', placeholder: '章节标题，回车创建', 'data-focus-key': 'board-new-chapter' })
      let done = false
      const finish = ok => {
        if (done) return
        done = true
        const name = input.value.replace(/\s+/g, ' ').trim()
        input.value = ''
        if (ok && name) {
          try {
            const node = newChapter(name)
            S.data.outline.push(node)
            S.ui.selectedChapterId = node.id
            S.ui.collapsed[node.id] = false
            S.transient.preview = null
            scheduleSave()
            toast(`已新建章节「${name}」`)
          } catch (e) {
            toast('新建章节失败：' + boardErr(e), 'err')
          }
        }
        if (libListRefresh) libListRefresh()
      }
      input.addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); finish(true) }
        else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false) }
      })
      input.addEventListener('blur', () => finish(true))
      const el = h('div', { class: 'wd-board-addcol editing' }, input)
      setTimeout(() => { try { input.focus() } catch { /* ignore */ } }, 0)
      return el
    }

    function buildNoteBoard(list) {
      boardColEls = new Map()
      boardDrag = null
      boardClearMark()
      if (!S.data.notes.length) {
        return h('div', { class: 'wd-empty' }, '还没有笔记。\n可以新建 Markdown 笔记，或点「挑选批注…」从 Zotero 只导入有用的那几条。')
      }
      if (!list.length) return h('div', { class: 'wd-empty' }, '没有匹配的笔记。')
      let notes = list
      if (S.ui.boardHideUsed) notes = list.filter(n => !usageOf('note', n.id).length)
      const wrap = h('div', { class: 'wd-board' })
      for (const col of boardColumns()) {
        const colNotes = boardColumnNotes(notes, col.key)
        const ids = colNotes.map(n => n.id)
        const cb = h('input', { type: 'checkbox', checked: ids.length > 0 && ids.every(id => S.transient.noteSel.has(id)), title: '全选本列' })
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
        boardColEls.set(col.key, { cb, ids })
        const colEl = h('section', { class: 'wd-board-col' + (col.node ? '' : ' none'), dataset: { colKey: col.key }, 'aria-label': `章节列：${col.title}` },
          h('header', { class: 'wd-board-head' },
            cb,
            h('span', { class: 'wd-board-title', title: col.title, style: col.depth ? { paddingLeft: `${Math.min(col.depth, 4) * 10}px` } : null }, col.title),
            h('span', { class: 'wd-mat-count' }, String(colNotes.length)),
            h('span', { class: 'grow' }),
            col.node ? (() => {
              const busy = boardRankBusy === col.key
              const ranked = boardRankOf(col.key)
              const hasModel = !!(S.ui.model && S.ui.model.provider && S.ui.model.model)
              const ttl = busy ? 'AI 正在排序…'
                : colNotes.length < 2 ? '这一列至少要有 2 条笔记才能用 AI 排序'
                : !hasModel ? 'AI 排序：请先在右上角选择一个模型'
                : ranked ? `AI 已排序${boardRankWhen(ranked.at) ? `（${boardRankWhen(ranked.at)}）` : ''} · 点击重新按相关性排序（只排序并给理由，不改章节关联）`
                : 'AI 排序：按本章的写作要求、计划条目和大纲排相关性顺序并给理由（只排序，不改章节关联）'
              return h('button', {
                class: 'wd-iconbtn wd-board-ai' + (ranked ? ' is-on' : ''),
                type: 'button',
                title: ttl,
                'aria-label': 'AI 相关性排序',
                'aria-pressed': ranked ? 'true' : 'false',
                disabled: busy || colNotes.length < 2,
                onClick: () => openBoardRankConfirm(col.key, colNotes.length),
              }, ic('spark', 13))
            })() : null,
            col.node ? h('button', {
              class: 'wd-iconbtn',
              type: 'button',
              title: '把这一列的笔记按当前顺序生成计划条目…',
              'aria-label': '生成计划条目',
              disabled: !colNotes.length,
              onClick: () => openPlanFromColumnModal(col.key, ids),
            }, ic('rows', 13)) : null,
            col.node ? h('button', {
              class: 'wd-iconbtn',
              type: 'button',
              title: '章节操作',
              'aria-label': '章节操作',
              onClick: e => openMenu(e.currentTarget, [
                { label: '打开这一章', icon: 'pen', onClick: () => boardOpenChapter(col.node) },
                { label: '重命名…', icon: 'note', onClick: () => boardRenameChapter(col.node) },
              ], 'right'),
            }, ic('more', 13)) : null,
          ),
          h('div', { class: 'wd-board-cards' }, colNotes.map(n => boardCard(n, col.key, ids))),
          colNotes.length ? null : h('div', { class: 'wd-board-empty' }, col.node ? '把笔记拖到这里（挂到这一章）' : '没有未归类的笔记'),
        )
        // 拖到列的空白处 = 挂到这一列（卡片之间的落点由卡片自己处理）
        colEl.addEventListener('dragover', e => {
          if (!boardDrag) return
          e.preventDefault()
          boardSetMark(colEl, 'drop-into')
        })
        colEl.addEventListener('drop', e => {
          if (!boardDrag) return
          e.preventDefault()
          const dragged = boardDrag.noteId
          boardDrag = null
          boardClearMark()
          boardDrop(dragged, col.key, null, 'after')
        })
        wrap.appendChild(colEl)
      }
      const addBtn = h('button', {
        class: 'wd-board-addcol',
        type: 'button',
        title: '在大纲末尾新建一章（列就是章节）',
        onClick: () => { try { addBtn.replaceWith(boardAddCol()) } catch { addChapter(null) } },
      }, ic('plus', 13), '新建章节')
      wrap.appendChild(addBtn)
      const hideUsed = h('input', { type: 'checkbox', checked: S.ui.boardHideUsed, title: '隐藏已经挂到章节的笔记（只看未归类）' })
      hideUsed.addEventListener('change', () => {
        S.ui.boardHideUsed = hideUsed.checked
        saveUiPrefs()
        if (libListRefresh) libListRefresh()
      })
      return h('div', { class: 'wd-board-wrap' },
        h('div', { class: 'wd-board-bar' },
          h('span', { class: 'wd-faint' }, `共 ${notes.length} 条 · 列 = 大纲章节；拖动卡片改挂章节或调序；Alt+↑/↓ 也能调序；列头 ✦ 让 AI 按本章排相关性，列头「生成计划条目」把这一列的笔记按顺序写成计划。`),
          boardRankUndo && boardRankOf(boardRankUndo.colKey)
            ? h('button', { class: 'wd-linkbtn', title: '恢复 AI 排序前的列内顺序与理由', onClick: () => boardUndoRank() }, `撤销 AI 排序（${boardColTitle(boardRankUndo.colKey)}）`)
            : null,
          h('span', { class: 'grow' }),
          h('label', { class: 'wd-picker-check' }, hideUsed, '只看未归类'),
        ),
        wrap,
      )
    }

    /* —— 生成计划条目 —— */

    /**
     * 把一列（章节）里的笔记按当前顺序写成这一章的计划条目：每条笔记一条
     * （主旨 = 笔记首句，材料 = 这条笔记）。列本身就是章节，所以不再新建章节、也不再改章节材料。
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
        toast(`「${col.title}」的计划条目里已经有这 ${notes.length} 条笔记`)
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
        toast(`已按当前顺序给「${col.title}」生成 ${added} 条计划条目${skipped ? `，跳过 ${skipped} 条已在计划里的笔记` : ''}`)
      }
      showModal({
        title: '生成计划条目',
        width: 560,
        content: h('div', { class: 'wd-promote' },
          h('div', { class: 'wd-form-hint' }, `把「${col.title}」这一列的 ${notes.length} 条笔记按当前顺序写成计划条目：每条笔记一条（主旨 = 笔记首句，材料 = 这条笔记）。${skipped ? `其中 ${skipped} 条已经在计划里，会跳过。` : ''}`),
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
