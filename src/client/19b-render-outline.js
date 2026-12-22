/* ───────────────────────── render: outline（写作页与整理页共用同一套大纲） ───────────────────────── */

    /*
     * 设计稿 §17.6.3 之后，「整理」左栏与「整合」左栏是同一份大纲的两个视图：
     *   · 同一套行（折叠箭头 / 派生编号 / 标题 / 字数 / 状态点 / ⋯ 菜单 / 第二行进度）；
     *   · 同一套编辑操作（单击选中、双击标题或 F2 就地重命名、Enter 进入正文、⇧Enter 新建同级、
     *     ⌥↑↓ 移动、⌘⌫ 删除、Space 折叠、行内拖拽排序；新建的章节直接落在改名输入框里）；
     *   · 同一套头部（标题 + 总数 + 「＋ 章节」菜单）与底部（＋同级 / ＋子级 / ＋新建章节 / 图例）。
     * 差别只在「选中后做什么」：
     *   · 写作页（variant = 'write'）：选中章节 → 编辑区换到这一章；Enter 或双击行空白处进入正文；
     *   · 整理页（variant = 'organize'）：选中章节 → 中栏资料板换到这一章（写回共享的 selectedChapterId）；
     *     Enter 或双击行空白处去 ③ 章节页写这一章；行同时是笔记的投放目标（拖笔记到行上 = 挂到这一章）。
     */

    /** 大纲重绘：写作页只重画大纲栏，② 大纲重画整个素材分区（三栏共享选中项与投放目标）。 */
    function outlineRerender() {
      if (S.ui.mode === 'library') {
        if (typeof libListRefresh === 'function' && libListRefresh) { libListRefresh(); return }
        render()
        return
      }
      refreshRegion('outline')
    }

    /** 大纲里选中一个节点：写作页选中章节，整理页同时记为「已显式点选」。 */
    function outlinePick(chapterId, keepFocus) {
      if (S.ui.mode === 'library' && typeof boardSelectChapter === 'function') {
        boardSelectChapter(chapterId)
        if (keepFocus) setTimeout(focusOutlineRow, 20)
        return
      }
      selectChapter(chapterId, !!keepFocus)
    }

    /** ↑↓：按大纲顺序切换选中节点（两种视图共用同一套顺序与折叠展开规则）。 */
    function outlinePickAdjacent(dir) {
      if (S.ui.mode === 'library' && typeof boardSelectChapter === 'function') {
        const flat = flatten(S.data.outline)
        if (!flat.length) return
        const i = flat.findIndex(x => x.node.id === S.ui.selectedChapterId)
        const j = i < 0 ? 0 : Math.min(flat.length - 1, Math.max(0, i + dir))
        const id = flat[j].node.id
        expandAncestors(id)
        if (id === S.ui.selectedChapterId && S.ui.orgPicked) { setTimeout(focusOutlineRow, 20); return }
        boardSelectChapter(id)
        setTimeout(focusOutlineRow, 20)
        return
      }
      if (S.ui.mode === 'body' && typeof bodyJumpTo === 'function') {
        // 全文页：↑↓ 沿大纲顺序跳到上一节 / 下一节（与 ③ 同一份大纲顺序与折叠规则）
        const flatB = flatten(S.data.outline)
        if (!flatB.length) return
        const cur = (typeof bodyActiveId === 'function' && bodyActiveId()) || S.ui.selectedChapterId
        const iB = flatB.findIndex(x => x.node.id === cur)
        const jB = iB < 0 ? 0 : Math.min(flatB.length - 1, Math.max(0, iB + dir))
        if (flatB[jB].node.id !== cur) bodyJumpTo(flatB[jB].node.id)
        return
      }
      selectAdjacentChapter(dir, true)
    }

    /** Enter / 双击：章节页聚焦编辑面，整理页打开 ③ 章节写这一章，全文页跳到这一节。 */
    function outlineOpenNode(node, variant) {
      if (variant === 'organize') {
        if (typeof boardOpenChapter === 'function') boardOpenChapter(node)
        return
      }
      if (variant === 'body') {
        if (typeof bodyJumpTo === 'function') bodyJumpTo(node.id)
        return
      }
      setTimeout(focusSelectedChapter, 20)
    }

    /** 上一次点在章节标题上的时间：用于手动识别「双击标题」（首击可能触发重绘换掉 DOM，浏览器原生 dblclick 会丢）。 */
    let outlineLastTitleClick = null

    /** 行内就地重命名：把标题临时换成输入框，Enter / 失焦提交，Esc 取消。 */
    function beginOutlineRename(row, titleEl, node) {
      if (!row || !titleEl || !node || row.dataset.editing === '1') return false
      row.dataset.editing = '1'
      try { row.draggable = false } catch { /* ignore */ }
      const oldTitle = String(node.title || '')
      const input = h('input', {
        class: 'wd-node-edit',
        type: 'text',
        value: oldTitle,
        placeholder: '章节标题',
        'aria-label': '重命名章节',
        'data-focus-key': 'outline-rename',
      })
      titleEl.replaceWith(input)
      let done = false
      let offOutside = null
      const close = commit => {
        if (done) return
        done = true
        if (offOutside) { try { offOutside() } catch { /* ignore */ } offOutside = null }
        delete row.dataset.editing
        const next = String(input.value || '').replace(/\s+/g, ' ').trim()
        const changed = commit && next && next !== oldTitle
        if (changed) {
          if (!renameChapter(node.id, next)) { node.title = next; scheduleSave(); refreshChapterView() }
          toast('已重命名')
          return
        }
        // 取消或没改动：退回原样，把焦点还给这一行
        try { outlineRerender() } catch { /* ignore */ }
        setTimeout(() => {
          try {
            const el = rootEl && rootEl.querySelector(`.wd-node-row[data-chapter-id="${node.id}"]`)
            if (el) el.focus({ preventScroll: true })
          } catch { /* ignore */ }
        }, 10)
      }
      input.addEventListener('click', e => e.stopPropagation())
      input.addEventListener('dblclick', e => e.stopPropagation())
      input.addEventListener('keydown', e => {
        e.stopPropagation()
        if (e.key === 'Enter') { e.preventDefault(); close(true) }
        else if (e.key === 'Escape') { e.preventDefault(); close(false) }
      })
      input.addEventListener('blur', () => close(true))
      offOutside = bindOutsidePointer(input, () => close(true))
      setTimeout(() => { try { input.focus(); input.select() } catch { /* ignore */ } }, 0)
      return true
    }

    /** 按章节 id 找到大纲里的行并进入就地重命名（新建章节 / 中栏菜单 / 快捷键共用）。 */
    function startOutlineRename(chapterId) {
      if (!rootEl || !chapterId) return false
      const rows = rootEl.querySelectorAll('.wd-node-row[data-chapter-id]')
      let row = null
      for (const r of rows) { if (r.dataset.chapterId === chapterId) { row = r; break } }
      if (!row || !row.querySelector) return false
      const hit = findChapter(S.data.outline || [], chapterId)
      const titleEl = row.querySelector('.wd-node-title')
      if (!hit || !titleEl) return false
      try { row.scrollIntoView({ block: 'nearest' }) } catch { /* ignore */ }
      return beginOutlineRename(row, titleEl, hit.node)
    }

    /** 章节行菜单：去 ③ 起草（仅 ② / ④）、新建（同级 / 子级）、重命名、移动、删除（行内 ⋯ 与右键共用）。 */
    function outlineNodeMenuItems(row, titleEl, node, canAddChild, flatIdx, flatAll, variant = 'write') {
      const openDraft = variant !== 'write'
        ? [
            { icon: 'pen', label: '去 ③ 章节写这一节', hint: '起草工位', onClick: () => { if (typeof boardOpenChapter === 'function') boardOpenChapter(node) } },
            { divider: true },
          ]
        : []
      return [
        ...openDraft,
        { icon: 'plus', label: '新建同级章节', hint: '⇧Enter', onClick: () => addSiblingChapter(node.id) },
        { icon: 'plus', label: canAddChild ? '新建子章节' : '新建子章节（已是第三级）', disabled: !canAddChild, onClick: () => addChapter(node.id) },
        { icon: 'pen', label: '重命名', hint: '双击标题', onClick: () => beginOutlineRename(row, titleEl, node) },
        { divider: true },
        { icon: 'up', label: '上移', hint: '⌥↑', disabled: flatIdx <= 0, onClick: () => moveChapter(node.id, -1) },
        { icon: 'down', label: '下移', hint: '⌥↓', disabled: flatIdx < 0 || flatIdx >= flatAll.length - 1, onClick: () => moveChapter(node.id, 1) },
        { divider: true },
        { icon: 'trash', label: '删除章节', hint: '⌘⌫', onClick: () => deleteChapter(node.id) },
      ]
    }

    function renderOutlineTree(nodes, depth = 0, numMap = null, opts = {}) {
      const variant = opts.variant || 'write'
      const isOrg = variant === 'organize'
      const isBody = variant === 'body'
      const flatAll = opts.flatAll || flatten(S.data.outline)
      const flatIdxMap = opts.flatIdxMap || new Map(flatAll.map((x, i) => [x.node.id, i]))
      const childOpts = opts.flatAll ? opts : { ...opts, flatAll, flatIdxMap }
      const nums = numMap || numberingOf(S.data.outline)
      return h('div', { class: depth ? 'wd-node-children' : null }, (nodes || []).map(node => {
        const flatIdx = flatIdxMap.has(node.id) ? flatIdxMap.get(node.id) : -1
        // 整理页的「选中」以 orgPicked 为准（与 orgChapterId 一致）：只是从别的页切过来、没显式点过时不高亮；
        // 全文页的「选中」= 当前聚焦的那一节（随滚动 / 点击变化）
        const active = isBody
          ? (typeof bodyActiveId === 'function' && bodyActiveId() === node.id)
          : S.ui.selectedChapterId === node.id && (!isOrg || S.ui.orgPicked)
        const hasKids = node.children && node.children.length > 0
        const collapsed = !!S.ui.collapsed[node.id]
        const num = nums.get(node.id)
        const canAddChild = depth + 1 < OUTLINE_MAX_DEPTH
        const caret = h('button', {
          class: 'wd-node-caret' + (hasKids ? '' : ' leaf'),
          type: 'button',
          title: collapsed ? '展开' : '折叠',
          'aria-label': collapsed ? '展开' : '折叠',
          onClick: e => { e.stopPropagation(); S.ui.collapsed[node.id] = !collapsed; outlineRerender() },
        }, ic(collapsed ? 'right' : 'down', 12))
        const rowTip = isOrg
          ? '单击选中（键盘焦点留在大纲）；双击标题或 F2 重命名，Enter 去 ③ 章节写这一章，⇧Enter 新建同级，⌥↑/⌥↓ 移动，⌘⌫ 删除，Space 折叠；把笔记拖到这里 = 挂到这一章'
          : isBody
            ? '单击跳到这一节；双击标题或 F2 重命名，Enter 进入正文，⇧Enter 新建同级，⌥↑/⌥↓ 上下移动，⌘⌫ 删除，Space 折叠'
            : '单击选中（键盘焦点留在大纲）；双击标题或 F2 重命名，Enter 进入正文，⇧Enter 新建同级，⌥↑/⌥↓ 上下移动，⌘⌫ 删除，Space 折叠'
        const titleEl = h('span', { class: 'wd-node-title', title: nodeTitle(node, depth) }, nodeTitle(node, depth))
        const row = h('div', {
          class: 'wd-node-row' + (active ? ' active' : '') + (isOrg ? ' wd-org-ch' : '') + (isBody ? ' wd-body-nav-row' : ''),
          style: { paddingLeft: '2px' },
          tabindex: '0',
          role: 'treeitem',
          'aria-selected': String(active),
          draggable: 'true',
          dataset: { chapterId: node.id },
          title: rowTip,
          // 单击只选中、不抢焦点：想用 ↑↓ 切换章节不必先点两次。
          // 标题上连点两下 = 就地重命名（首击可能触发整栏重绘，所以这里自己记时间，不依赖原生 dblclick）。
          onClick: e => {
            const t = e && e.target
            const onTitle = !!(t && typeof t.closest === 'function' && t.closest('.wd-node-title, .wd-node-num'))
            const now = Date.now()
            if (onTitle && outlineLastTitleClick && outlineLastTitleClick.id === node.id && now - outlineLastTitleClick.t < 650) {
              outlineLastTitleClick = null
              e.preventDefault(); e.stopPropagation()
              beginOutlineRename(row, titleEl, node)
              return
            }
            outlineLastTitleClick = onTitle ? { id: node.id, t: now } : null
            if (isBody) {
              if (typeof bodyJumpTo === 'function') bodyJumpTo(node.id)
              return
            }
            outlinePick(node.id, true)
          },
          // 双击标题 = 就地改名；双击行空白处 = 打开（章节页聚焦编辑面 / 整理页去 ③ 章节）
          onDblclick: e => {
            const t = e && e.target
            if (t && typeof t.closest === 'function' && t.closest('.wd-node-title, .wd-node-num')) {
              e.preventDefault(); e.stopPropagation()
              beginOutlineRename(row, titleEl, node)
              return
            }
            outlineOpenNode(node, variant)
          },
          onContextmenu: e => {
            e.preventDefault(); e.stopPropagation()
            // 全文页只开菜单、不改选中（选中会整页重绘纸面）；菜单项都直接作用于这一行
            if (!isBody) outlinePick(node.id, false)
            openMenu(row, outlineNodeMenuItems(row, titleEl, node, canAddChild, flatIdx, flatAll, variant), 'left')
          },
          onKeydown: e => {
            if (e.target !== row) return
            if (e.key === 'F2') { e.preventDefault(); e.stopPropagation(); beginOutlineRename(row, titleEl, node) }
            else if (e.key === 'Enter' && e.shiftKey) { e.preventDefault(); e.stopPropagation(); addSiblingChapter(node.id) }
            else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); outlineOpenNode(node, variant) }
            else if (e.altKey && e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); moveChapter(node.id, -1) }
            else if (e.altKey && e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); moveChapter(node.id, 1) }
            else if ((e.metaKey || e.ctrlKey) && e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); deleteChapter(node.id) }
            else if (e.key === ' ' && hasKids) { e.preventDefault(); e.stopPropagation(); S.ui.collapsed[node.id] = !collapsed; outlineRerender() }
            else if (!e.altKey && !e.metaKey && !e.ctrlKey && e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); outlinePickAdjacent(-1) }
            else if (!e.altKey && !e.metaKey && !e.ctrlKey && e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); outlinePickAdjacent(1) }
          },
          onDragstart: e => startChapterDrag(e, node.id),
          onDragover: e => overChapterDrag(e, row, node.id),
          onDragleave: e => { if (!row.contains(e.relatedTarget)) delete row.dataset.dropPos },
          onDrop: e => dropChapterDrag(e, row, node.id),
          onDragend: () => endChapterDrag(),
        },
          h('span', { class: 'wd-node-grip', 'aria-hidden': 'true' }, ic('grip', 10)),
          caret,
          num ? h('span', { class: 'wd-node-num', title: `第 ${num.number} ${levelName(depth)}` }, num.number) : null,
          titleEl,
          h('button', {
            class: 'wd-iconbtn wd-node-more',
            type: 'button',
            title: '更多操作',
            'aria-label': '更多操作',
            onClick: e => {
              e.stopPropagation()
              openMenu(e.currentTarget, outlineNodeMenuItems(row, titleEl, node, canAddChild, flatIdx, flatAll, variant))
            },
          }, ic('more', 13)),
        )
        // 整理页：这一行同时是笔记的投放目标（拖笔记到这里 = 挂到这一章；中栏拖来 = 改挂）
        if (isOrg && typeof boardDropTarget === 'function') boardDropTarget(row, node.id)
        return h('div', null, row, hasKids && !collapsed ? renderOutlineTree(node.children, depth + 1, nums, childOpts) : null)
      }))
    }

    /** 大纲树主体（可由 refreshRegion('outline') / libListRefresh 就地重绘）。 */
    function buildOutlineTreeRegion(variant = 'write') {
      return S.data.outline.length
        ? renderOutlineTree(S.data.outline, 0, null, { variant })
        : emptyState({ icon: 'file', title: '还没有章节', hint: '点右上角「＋ 章节」手动添加，或导入 Markdown 大纲 / 完整稿件（Word / Markdown）。' })
    }

    /** 大纲头部（三种视图同一套：标题 + 「＋ 章节」菜单（新建 / 导入都收在这里）+ 更多 + 收起大纲）。 */
    function renderOutlineHead(variant = 'write') {
      const isOrg = variant === 'organize'
      const selId = S.ui.mode === 'library'
        ? (typeof orgChapterId === 'function' ? orgChapterId() : null)
        : S.ui.selectedChapterId
      const hit = selId ? findChapter(S.data.outline || [], selId) : null
      const canChild = !!hit && hit.depth + 1 < OUTLINE_MAX_DEPTH
      const items = []
      if (hit) {
        items.push({ icon: 'plus', label: `新建同级${levelName(hit.depth)}`, hint: '⇧Enter', onClick: () => addSiblingChapter(hit.node.id) })
        items.push({ icon: 'plus', label: canChild ? '新建子章节' : '新建子章节（已是第三级）', disabled: !canChild, onClick: () => addChapter(hit.node.id) })
        items.push({ divider: true })
      }
      items.push({ icon: 'plus', label: hit ? '在末尾新建一级章' : '新建一级章节', onClick: () => addChapter(null) })
      items.push({ icon: 'upload', label: '导入大纲（Markdown）', onClick: openImportOutlineModal })
      items.push({ icon: 'upload', label: '导入完整稿件（Word / Markdown）', onClick: openImportManuscriptModal })
      const issues = typeof clientIssues === 'function' ? clientIssues() : { total: 0 }
      return h('div', { class: 'wd-pane-head wd-org-head' },
        h('span', { class: 'wd-pane-title wd-outline-title wd-org-head-t' }, '章节大纲'),
        h('span', { class: 'grow' }),
        h('button', {
          class: 'wd-btn wd-btn-sm',
          type: 'button',
          title: '新建章节 / 导入大纲 / 导入完整稿件（选中章节时可在菜单里新建同级或子级）',
          onClick: e => openMenu(e.currentTarget, items, 'left'),
        }, ic('plus', 13), '章节', ic('down', 11)),
        h('button', {
          class: 'wd-iconbtn',
          type: 'button',
          title: '更多：引用检查',
          'aria-label': '更多',
          'aria-haspopup': 'menu',
          onClick: e => openMenu(e.currentTarget, [
            { icon: 'warn', label: issues.total ? `引用检查（${issues.total} 处待处理）` : '引用检查', onClick: checkIssuesDialog },
          ], 'right'),
        }, ic('more', 14)),
        h('button', { class: 'wd-iconbtn', type: 'button', title: '收起大纲', 'aria-label': '收起大纲', onClick: () => togglePane('left') }, ic('close', 13)),
      )
    }

    /** 总进度条：设置了目标字数的项目才显示（两种视图同一条）。 */
    function renderOutlineProgress() {
      const flat = flatten(S.data.outline || [])
      const totalW = flat.reduce((s, x) => s + chapterWords(x.node), 0)
      const totalT = flat.reduce((s, x) => s + (Number(x.node.targetWords) || 0), 0)
      if (!(totalT > 0)) return null
      const pct = Math.min(100, Math.round(totalW / totalT * 100))
      return h('div', { class: 'wd-outline-progress', title: `总进度 ${pct}%（已写 ${totalW} / 目标 ${totalT} 字）` },
        h('span', null, h('i', { style: { width: pct + '%' } })),
        h('b', null, pct + '%'))
    }

    /** 选中的节点（写作页 = 当前章节；整理页 = 已显式点选的章节）。 */
    /** 写作页大纲面板主体（可由 refreshRegion('outline') 就地重绘）。 */
    function buildOutlineRegion() {
      return [
        renderOutlineHead('write'),
        renderOutlineProgress(),
        h('div', { class: 'wd-tree wd-scroll', 'data-scroll-key': 'outline-tree' }, buildOutlineTreeRegion('write')),
      ]
    }

    function renderOutlinePane() {
      return h('div', { class: 'wd-outline', 'data-region': 'outline', style: { width: paneWidthPx('left') + 'px' } }, buildOutlineRegion())
    }

    function focusSelectedChapter() {
      if (!S.ui.selectedChapterId) return
      if (typeof focusPaperInput === 'function') focusPaperInput()
    }

    function focusOutlineRow() {
      if (!rootEl) return
      const row = rootEl.querySelector('.wd-node-row.active')
      if (row) { try { row.focus({ preventScroll: true }); row.scrollIntoView({ block: 'nearest' }) } catch { /* ignore */ } }
    }

    /* —— 拖拽排序 —— */

    function startChapterDrag(e, chapterId) {
      S.transient.dragChapterId = chapterId
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = 'move'
        try { e.dataTransfer.setData('text/plain', chapterId) } catch { /* ignore */ }
      }
      const row = e.currentTarget
      if (row && row.classList) row.classList.add('dragging')
    }

    function overChapterDrag(e, row, targetId) {
      const id = S.transient.dragChapterId
      if (!id || id === targetId) return
      if (isDescendantOrSelf(id, targetId)) { delete row.dataset.dropPos; return }
      e.preventDefault()
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'
      const rect = row.getBoundingClientRect()
      const ratio = (e.clientY - rect.top) / Math.max(1, rect.height)
      row.dataset.dropPos = ratio < 0.25 ? 'before' : ratio > 0.75 ? 'after' : 'inside'
    }

    function dropChapterDrag(e, row, targetId) {
      const id = S.transient.dragChapterId
      const pos = row.dataset.dropPos
      delete row.dataset.dropPos
      if (!id || !pos || id === targetId) return
      e.preventDefault()
      e.stopPropagation()
      S.transient.dragChapterId = null
      moveChapterTo(id, targetId, pos)
    }

    function endChapterDrag() {
      S.transient.dragChapterId = null
      if (!rootEl) return
      for (const el of rootEl.querySelectorAll('.wd-node-row[data-drop-pos]')) delete el.dataset.dropPos
      for (const el of rootEl.querySelectorAll('.wd-node-row.dragging')) el.classList.remove('dragging')
    }