    /* ───────────────────────── render: 整理视图（按主题分列的卡片墙） ───────────────────────── */

    /*
     * 资料库·笔记的「整理」子视图（设计稿 §15.4）：列 = 主题（+ 未归类），卡片 = 笔记。
     *   · 一条笔记只出现在它的第一个主题列里（与清单「按主题分组」一致，避免重复行）；
     *   · 列内拖动 = 调序，跨列拖动 = 改主主题；顺序写进 project.topicOrder；
     *   · 列头「提升为大纲…」把一列笔记变成章节骨架（段落卡 + 材料），这一步才是「第二步 → 第三步」的桥。
     * 颜色仍然只是色块：卡片上带一个色块方便认人，不映射主题、没有固定含义。
     * 拖拽之外，↑/↓ 与「移到…」菜单提供键盘可达的同一套操作。
     */

    const BOARD_NONE = 'none'          // 「未归类」列键（与服务端 topics.js 的 UNCLASSIFIED_KEY 一致）
    const BOARD_GIST_MAX = 60          // 段落卡要点 / 卡片摘录的截断长度

    let boardDrag = null               // 正在拖动的卡片：{ noteId }
    let boardMarkEl = null             // 当前显示落点指示的元素
    let boardMarkCls = ''
    let boardColEls = new Map()        // 列键 -> { cb, ids }（当前卡片墙里的列头复选框）
    let boardRankBusy = null           // 正在让 AI 排序的列键（排序中禁用该列按钮）
    let boardRankUndo = null           // 最近一次 AI 排序前的状态：{ colKey, order: [...], rank: 旧理由|null }（供「撤销 AI 排序」）

    function boardErr(e) {
      return e && e.message ? e.message : String(e)
    }

    /** 卡片 / 段落卡上的一句话：取正文首句，超长截断。 */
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

    /** 一条笔记落在哪一列：它的第一个（仍然存在的）主题；没有就是「未归类」。 */
    function boardKeyOf(n) {
      const ids = noteTopicIds(n).filter(id => topicById(id))
      return ids[0] || BOARD_NONE
    }

    function boardColumns() {
      return [...projectTopics().map(t => ({ key: t.id, title: t.name, topic: t })), { key: BOARD_NONE, title: '未归类', topic: null }]
    }

    function boardColTitle(key) {
      if (key === BOARD_NONE) return '未归类'
      const t = topicById(key)
      return t ? t.name : '未归类'
    }

    /* —— 顺序：project.topicOrder 里显式排过的在前，没排过的按当前清单顺序跟在后面 —— */

    function boardOrderMap(key) {
      const order = (S.data.project && S.data.project.topicOrder && S.data.project.topicOrder[key]) || []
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

    async function boardSaveTopicOrder(next) {
      if (!S.data.project) return
      const r = await api(`/projects/${S.data.project.id}`, { method: 'PATCH', body: { topicOrder: next } })
      if (r && r.project) S.data.project = r.project
    }

    /** 改主主题：目标主题排到最前（其余主题保留在后面）；拖到「未归类」= 清空主题。返回落库后的主题。 */
    async function boardSetPrimaryTopic(noteId, toKey) {
      const n = S.data.notes.find(x => x.id === noteId)
      if (!n || !S.data.project) return null
      const rest = noteTopicIds(n).filter(id => id !== toKey && topicById(id))
      // 「未归类」不是真实主题 id，filter 掉它等于没滤：这里必须整列清空，否则会把原主题原样发回去。
      const topics = toKey === BOARD_NONE ? [] : [toKey, ...rest]
      const r = await api(`/projects/${S.data.project.id}/notes/${noteId}`, { method: 'PUT', body: { topics } })
      const got = (r && r.note && r.note.topics) || topics
      const idx = S.data.notes.findIndex(x => x.id === noteId)
      if (idx >= 0) S.data.notes[idx] = { ...S.data.notes[idx], topics: got }
      if (S.cache.noteFull && S.cache.noteFull[noteId]) S.cache.noteFull[noteId] = { ...S.cache.noteFull[noteId], topics: got }
      return got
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
     * 跨列时先改主主题再写顺序（改完主题后它自然不在原列的顺序里）。
     */
    async function boardDrop(noteId, toKey, targetId, where) {
      const n = S.data.notes.find(x => x.id === noteId)
      if (!n) return
      const fromKey = boardKeyOf(n)
      // 拖回自己身上不算数；拖到本列空白处 = 移到本列末尾
      if (targetId && targetId === noteId) return
      let moved = false
      try {
        if (fromKey !== toKey) {
          await boardSetPrimaryTopic(noteId, toKey)
          // 主题没真的改成（比如被服务端过滤掉）就别接着写顺序、也别报成功。
          const after = S.data.notes.find(x => x.id === noteId)
          if (!after || boardKeyOf(after) !== toKey) throw new Error(`主题没有改成「${boardColTitle(toKey)}」`)
          moved = true
        }
        const next = boardFullOrder()
        const ids = (next[toKey] || []).filter(id => id !== noteId)
        const at = targetId ? ids.indexOf(targetId) : -1
        ids.splice(at < 0 ? ids.length : where === 'before' ? at : at + 1, 0, noteId)
        next[toKey] = ids
        await boardSaveTopicOrder(next)
        if (moved) toast(`已归到「${boardColTitle(toKey)}」`)
      } catch (e) {
        toast(moved ? '已归类，但顺序没保存成功：' + boardErr(e) : '移动失败：' + boardErr(e), 'err')
      }
      if (libListRefresh) libListRefresh()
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
        await boardSaveTopicOrder(order)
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
        label: col.key === BOARD_NONE ? '未归类（清空主题）' : col.title,
        icon: col.key === BOARD_NONE ? 'note' : 'tag',
        checked: col.key === cur,
        disabled: col.key === cur,
        onClick: () => boardDrop(n.id, col.key, null, 'after'),
      }))
      items.push({ divider: true })
      items.push({ label: '打主题…', icon: 'tag', hint: '可多选', onClick: () => openTopicAssignModal([n.id]) })
      openMenu(anchor, items, 'right')
    }

    /** 列头 ⋯ → 改名（不改名直接保存不会谎报「已改名」）。 */
    function openBoardRenameTopic(topic) {
      if (!topic) return
      const input = h('input', { class: 'wd-input', value: topic.name })
      const status = h('div', { class: 'wd-form-hint' })
      const apply = async () => {
        const name = input.value.replace(/\s+/g, ' ').trim()
        if (!name) { status.textContent = '名称不能为空'; return }
        if (name === topic.name) { closeModal(); return }
        try {
          await renameTopic(topic.id, name)
          closeModal()
          toast(`已改名为「${name}」`)
          refreshRegion('lib')
        } catch (e) {
          status.textContent = '改名失败：' + boardErr(e)
        }
      }
      input.addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); apply() }
      })
      showModal({
        title: '改名主题',
        width: 420,
        content: h('div', null,
          h('div', { class: 'wd-form-hint', style: { marginBottom: '8px' } }, '改主题名不会动笔记，也不会动已经提升出去的大纲。'),
          input,
          status,
        ),
        footer: [
          h('button', { class: 'wd-btn', onClick: () => closeModal() }, '取消'),
          h('button', { class: 'wd-btn wd-btn-primary', onClick: apply }, '保存'),
        ],
      })
      setTimeout(() => { try { input.focus(); input.select() } catch { /* ignore */ } }, 30)
    }

    /* —— P1e：AI 相关性排序（只排序并解释，不改主题、不改内容） —— */

    function boardRankOf(key) {
      const tr = S.data.project && S.data.project.topicRank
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
        message: `让 AI 按主题「${title}」和项目大纲，给这一列的 ${count} 条笔记排一个相关性顺序，并给每条一句理由。\n\n只调整这一列里的顺序和解释：不会改主题、不会改笔记内容、不会删笔记。排完仍可拖动调整，也可以点「撤销 AI 排序」恢复原来的顺序与理由。`,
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
          body: { column: colKey, provider: S.ui.model.provider, model: S.ui.model.model },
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
        const nextRank = { ...(S.data.project.topicRank || {}) }
        if (rank) nextRank[colKey] = rank; else delete nextRank[colKey]
        const r = await api(`/projects/${pid}`, { method: 'PATCH', body: { topicOrder: nextOrder, topicRank: nextRank } })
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
          noteTopicChips(n, 2),
        ),
        h('div', { class: 'wd-bcard-acts' },
          h('button', { class: 'wd-iconbtn', type: 'button', title: '上移', 'aria-label': '上移', disabled: first, onClick: () => boardMove(n.id, colKey, -1, siblingIds) }, ic('up', 12)),
          h('button', { class: 'wd-iconbtn', type: 'button', title: '下移', 'aria-label': '下移', disabled: last, onClick: () => boardMove(n.id, colKey, 1, siblingIds) }, ic('down', 12)),
          h('button', { class: 'wd-iconbtn', type: 'button', title: '移到…', 'aria-label': '移到其他主题', onClick: e => openBoardMoveMenu(e.currentTarget, n) }, ic('more', 12)),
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

    /** 末尾的「新建主题」：点一下变成输入框，回车创建（比开弹窗快）。 */
    function boardAddCol() {
      const input = h('input', { class: 'wd-input wd-input-sm', placeholder: '主题名称，回车创建' })
      let done = false
      const finish = async ok => {
        if (done) return
        done = true
        const name = input.value.replace(/\s+/g, ' ').trim()
        if (ok && name) {
          try {
            const t = await createTopic(name)
            if (t) toast(`已新建主题「${t.name}」`)
          } catch (e) {
            toast('新建主题失败：' + boardErr(e), 'err')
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
        const colEl = h('section', { class: 'wd-board-col' + (col.topic ? '' : ' none'), dataset: { colKey: col.key }, 'aria-label': `主题列：${col.title}` },
          h('header', { class: 'wd-board-head' },
            cb,
            h('span', { class: 'wd-board-title', title: col.title }, col.title),
            h('span', { class: 'wd-mat-count' }, String(colNotes.length)),
            h('span', { class: 'grow' }),
            col.topic ? (() => {
              const busy = boardRankBusy === col.key
              const ranked = boardRankOf(col.key)
              const hasModel = !!(S.ui.model && S.ui.model.provider && S.ui.model.model)
              const ttl = busy ? 'AI 正在排序…'
                : colNotes.length < 2 ? '这一列至少要有 2 条笔记才能用 AI 排序'
                : !hasModel ? 'AI 排序：请先在右上角选择一个模型'
                : ranked ? `AI 已排序${boardRankWhen(ranked.at) ? `（${boardRankWhen(ranked.at)}）` : ''} · 点击重新按相关性排序（只排序并给理由，不改主题）`
                : 'AI 排序：按主题和大纲给这一列排相关性顺序并给理由（只排序，不改主题）'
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
            h('button', {
              class: 'wd-iconbtn',
              type: 'button',
              title: '把这一列提升为大纲骨架…',
              'aria-label': '提升为大纲骨架',
              disabled: !colNotes.length,
              onClick: () => openPromoteModal(col.key, ids),
            }, ic('rows', 13)),
            col.topic ? h('button', {
              class: 'wd-iconbtn',
              type: 'button',
              title: '主题操作',
              'aria-label': '主题操作',
              onClick: e => openMenu(e.currentTarget, [
                { label: '改名…', icon: 'pen', onClick: () => openBoardRenameTopic(col.topic) },
                { label: '管理主题…', icon: 'tag', onClick: () => openTopicManager() },
              ], 'right'),
            }, ic('more', 13)) : null,
          ),
          h('div', { class: 'wd-board-cards' }, colNotes.map(n => boardCard(n, col.key, ids))),
          colNotes.length ? null : h('div', { class: 'wd-board-empty' }, col.topic ? '把笔记拖到这里' : '没有未归类的笔记'),
        )
        // 拖到列的空白处 = 归到这一列（卡片之间的落点由卡片自己处理）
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
        title: '新建一个主题列',
        onClick: () => { try { addBtn.replaceWith(boardAddCol()) } catch { openTopicManager() } },
      }, ic('plus', 13), '新建主题')
      wrap.appendChild(addBtn)
      const hideUsed = h('input', { type: 'checkbox', checked: S.ui.boardHideUsed, title: '隐藏已经关联到章节的笔记' })
      hideUsed.addEventListener('change', () => {
        S.ui.boardHideUsed = hideUsed.checked
        saveUiPrefs()
        if (libListRefresh) libListRefresh()
      })
      return h('div', { class: 'wd-board-wrap' },
        h('div', { class: 'wd-board-bar' },
          h('span', { class: 'wd-faint' }, `共 ${notes.length} 条 · 拖动卡片归类或排序；Alt+↑/↓ 也能调序；列头 ✦ 让 AI 排相关性。`),
          boardRankUndo && boardRankOf(boardRankUndo.colKey)
            ? h('button', { class: 'wd-linkbtn', title: '恢复 AI 排序前的列内顺序与理由', onClick: () => boardUndoRank() }, `撤销 AI 排序（${boardColTitle(boardRankUndo.colKey)}）`)
            : null,
          h('span', { class: 'grow' }),
          h('label', { class: 'wd-picker-check' }, hideUsed, '隐藏已用'),
          h('button', { class: 'wd-linkbtn', onClick: () => openTopicManager() }, '管理主题…'),
        ),
        wrap,
      )
    }

    /* —— 提升为大纲骨架 —— */

    /**
     * 把一列笔记变成章节骨架：每条笔记一张段落卡（要点 = 笔记首句，材料 = 这条笔记）。
     * 位置有三种：新建一章放在末尾 / 新建子章节 / 并入已有章节（只追加段落卡）。
     */
    function openPromoteModal(colKey, noteIds) {
      if (!S.data.project) return
      const col = boardColumns().find(c => c.key === colKey)
      const notes = (noteIds || []).map(id => S.data.notes.find(n => n.id === id)).filter(Boolean)
      if (!col || !notes.length) return
      const chapters = flatten(S.data.outline)
      const same = chapters.find(x => String(x.node.title || '').trim() === col.title)
      const indent = depth => '　'.repeat(Math.max(0, depth))
      const titleOf = x => x.node.title || '未命名章节'
      const titleInput = h('input', { class: 'wd-input', value: col.title, placeholder: '章节标题' })
      const posSel = h('select', { class: 'wd-select' },
        h('optgroup', { label: '新建一章' },
          h('option', { value: 'end' }, '放在大纲末尾'),
          chapters.map(x => h('option', { value: 'child:' + x.node.id }, `${indent(x.depth)}作为「${titleOf(x)}」的子章节`)),
        ),
        chapters.length ? h('optgroup', { label: '并入已有章节（只追加段落卡）' },
          chapters.map(x => h('option', { value: 'into:' + x.node.id }, `${indent(x.depth)}${titleOf(x)}`)),
        ) : null,
      )
      posSel.value = same ? 'into:' + same.node.id : 'end'
      // 并入已有章节时沿用该章标题：标题框置灰，免得以为会改掉那一章
      const syncTitle = () => {
        const into = String(posSel.value || '').startsWith('into:')
        titleInput.disabled = into
        titleInput.title = into ? '并入已有章节时沿用该章标题' : ''
      }
      posSel.addEventListener('change', syncTitle)
      syncTitle()
      const linkCb = h('input', { type: 'checkbox', checked: true })
      const status = h('div', { class: 'wd-form-hint' })
      const preview = h('div', { class: 'wd-promote-preview' }, notes.slice(0, 5).map(n => h('div', { class: 'wd-promote-row' },
        colorSwatch(noteColorOf(n), 9),
        h('span', { class: 't' }, noteGist(n, 70) || n.title || '未命名笔记'),
      )))
      const apply = () => {
        const title = titleInput.value.trim() || col.title
        const pos = String(posSel.value || 'end')
        const mode = pos.startsWith('child:') ? 'child' : pos.startsWith('into:') ? 'into' : 'end'
        const targetId = pos.slice(pos.indexOf(':') + 1)
        let node = null
        let created = false
        if (mode === 'into') {
          node = (findChapter(S.data.outline, targetId) || {}).node || null
          if (!node) { status.textContent = '目标章节已不存在，请重新选择'; return }
        } else {
          node = newChapter(title)
          if (mode === 'child') {
            const parent = (findChapter(S.data.outline, targetId) || {}).node
            if (!parent) { status.textContent = '目标章节已不存在，请重新选择'; return }
            parent.children = parent.children || []
            parent.children.push(node)
            S.ui.collapsed[parent.id] = false
          } else {
            S.data.outline.push(node)
          }
          created = true
        }
        const list = ensureStoryboard(node)
        const haveEv = new Set()
        for (const c of list) for (const e of (c.evidence || [])) if (e && e.kind === 'note') haveEv.add(e.id)
        let added = 0
        let skipped = 0
        for (const n of notes) {
          if (haveEv.has(n.id)) { skipped++; continue }
          list.push({ id: newSbCardId(), role: 'other', claim: noteGist(n), note: boardSourceLabel(n), evidence: [{ kind: 'note', id: n.id }] })
          added++
        }
        if (linkCb.checked) {
          const have = new Set(node.noteIds || [])
          for (const n of notes) have.add(n.id)
          node.noteIds = [...have]
        }
        S.ui.selectedChapterId = node.id
        S.ui.collapsed[node.id] = false
        S.transient.preview = null
        if (typeof syncSbPaneForChapter === 'function') syncSbPaneForChapter(node)
        scheduleSave()
        closeModal()
        refreshChapterView()
        const tail = skipped ? `，跳过 ${skipped} 条已在该章段落卡里的笔记` : ''
        toast(created ? `已新增章节「${node.title}」并写入 ${added} 张段落卡${tail}` : `已把 ${added} 张段落卡加入「${node.title}」${tail}`)
      }
      showModal({
        title: '提升为大纲骨架',
        width: 560,
        content: h('div', { class: 'wd-promote' },
          h('div', { class: 'wd-form-hint' }, `把「${col.title}」里的 ${notes.length} 条笔记变成章节骨架：每条笔记生成一张段落卡（要点 = 笔记首句，材料 = 这条笔记）。`),
          h('div', { class: 'wd-form-row' }, h('label', { class: 'wd-form-label' }, '章节标题'), titleInput),
          h('div', { class: 'wd-form-row' }, h('label', { class: 'wd-form-label' }, '放在哪里'), posSel),
          h('label', { class: 'wd-picker-check' }, linkCb, '同时把这些笔记加入该章材料'),
          h('div', { class: 'wd-form-label', style: { marginTop: '8px' } }, `预览（前 ${Math.min(5, notes.length)} 条）`),
          preview,
          notes.length > 5 ? h('div', { class: 'wd-faint' }, `… 另有 ${notes.length - 5} 条`) : null,
          status,
        ),
        footer: [
          h('button', { class: 'wd-btn', onClick: () => closeModal() }, '取消'),
          h('button', { class: 'wd-btn wd-btn-primary', onClick: apply }, '提升'),
        ],
      })
    }
