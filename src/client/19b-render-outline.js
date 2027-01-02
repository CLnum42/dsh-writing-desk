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

    /** 大纲重绘：写作页只重画大纲栏，② 大纲整板重绘（左大纲与中规划稿、右素材池），其余视图重画素材分区。 */
    function outlineRerender() {
      if (S.ui.mode === 'library') {
        if (S.ui.noteView === 'board') { refreshBoardView(); return }
        if (S.transient.libListRefresh) { S.transient.libListRefresh(); return }
        render()
        return
      }
      refreshRegion('outline')
    }

    /** 大纲里选中一个节点：写作页选中章节，整理页同时记为「已显式点选」。 */
    function outlinePick(chapterId, keepFocus) {
      if (S.ui.mode === 'library') {
        boardSelectChapter(chapterId)
        if (keepFocus) setTimeout(focusOutlineRow, 20)
        return
      }
      selectChapter(chapterId, !!keepFocus)
    }

    /** ↑↓：按大纲顺序切换选中节点（两种视图共用同一套顺序与折叠展开规则）。 */
    function outlinePickAdjacent(dir) {
      if (S.ui.mode === 'library') {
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
      if (S.ui.mode === 'body') {
        // 全文页：↑↓ 沿大纲顺序跳到上一节 / 下一节（与 ③ 同一份大纲顺序与折叠规则）
        const flatB = flatten(S.data.outline)
        if (!flatB.length) return
        const cur = (bodyActiveId()) || S.ui.selectedChapterId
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
        boardOpenChapter(node)
        return
      }
      if (variant === 'body') {
        bodyJumpTo(node.id)
        return
      }
      // 键盘 Tab 聚焦到某一行时未必先点选过：Enter 必须先选中这一行，不能只聚焦旧的选中章节
      if (S.ui.selectedChapterId !== node.id) selectChapter(node.id)
      else setTimeout(focusSelectedChapter, 20)
    }

    /** 上一次点在章节标题上的时间：用于手动识别「双击标题」（首击可能触发重绘换掉 DOM，浏览器原生 dblclick 会丢）。 */

    /** 行内就地重命名：把标题临时换成输入框，Enter / 失焦提交，Esc 取消。 */
    function beginOutlineRename(row, titleEl, node) {
      if (projectIsArchived()) { toast(tr('outline.projectIsArchivedReadOnly2'), 'warn'); return false }
      if (!row || !titleEl || !node || row.dataset.editing === '1') return false
      row.dataset.editing = '1'
      try { row.draggable = false } catch { /* ignore */ }
      const oldTitle = String(node.title || '')
      const input = h('input', {
        class: 'wd-node-edit',
        type: 'text',
        value: oldTitle,
        placeholder: tr('outline.sectionTitle'),
        'aria-label': tr('outline.renameSection'),
        'data-focus-key': 'outline-rename',
      })
      // 4.5：上限 60 字——输入时显示计数器，超限标红并拒绝回车提交（失焦按取消处理，保留原名）
      const countEl = h('span', { class: 'wd-node-edit-count', dataset: { renameCount: '1' }, role: 'status' })
      titleEl.replaceWith(input)
      row.appendChild(countEl)
      const paintCount = () => {
        const len = chapterTitleLen(input.value)
        const over = len > CHAPTER_TITLE_MAX
        countEl.textContent = (over ? tr('outline.titleOverLimit', { len, max: CHAPTER_TITLE_MAX }) : `${len}/${CHAPTER_TITLE_MAX}`)
        countEl.classList.toggle('is-over', over)
        input.classList.toggle('is-invalid', over)
        if (over) input.setAttribute('aria-invalid', 'true')
        else input.removeAttribute('aria-invalid')
        return over
      }
      paintCount()
      let done = false
      let offOutside = null
      const close = commit => {
        if (done) return
        done = true
        if (offOutside) { try { offOutside() } catch { /* ignore */ } offOutside = null }
        delete row.dataset.editing
        try { countEl.remove() } catch { /* ignore */ }
        const next = String(input.value || '').replace(/\s+/g, ' ').trim()
        const over = chapterTitleLen(next) > CHAPTER_TITLE_MAX
        if (commit && over) toast(tr('outline.titleTooLongKept', { max: CHAPTER_TITLE_MAX }), 'warn')
        const changed = commit && !over && next && next !== oldTitle
        if (changed) {
          if (!renameChapter(node.id, next)) { node.title = next; scheduleSave(); refreshChapterView() }
          // 4.7：改名提示带「撤销」，写回旧标题（章节还在才恢复）
          toast(tr('outline.renamed'), '', {
            duration: 8000,
            action: {
              label: tr('common.undo'),
              onClick: () => {
                const h2 = findChapter(S.data.outline, node.id)
                if (!h2) return
                h2.node.title = oldTitle
                scheduleSave()
                refreshChapterView()
                toast(tr('outline.sectionTitleRestored'))
              },
            },
          })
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
      input.addEventListener('input', () => paintCount())
      input.addEventListener('click', e => e.stopPropagation())
      input.addEventListener('dblclick', e => e.stopPropagation())
      input.addEventListener('keydown', e => {
        e.stopPropagation()
        if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); if (paintCount()) return; close(true) }
        else if (e.key === 'Escape' && !e.isComposing) { e.preventDefault(); close(false) }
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
      const archived = projectIsArchived()
      const openDraft = variant !== 'write'
        ? [
            { icon: 'pen', label: tr('outline.goSectionsWriteThisSection'), hint: tr('outline.draftWorkspace'), onClick: () => { boardOpenChapter(node) } },
            { divider: true },
          ]
        : []
      return [
        ...openDraft,
        { icon: 'plus', label: tr('outline.newSiblingSection'), hint: '⇧Enter', disabled: archived, onClick: () => addSiblingChapter(node.id) },
        { icon: 'plus', label: canAddChild ? tr('outline.newSubsection') : tr('outline.newSubsectionAlreadyLevel'), disabled: archived || !canAddChild, onClick: () => addChapter(node.id) },
        { icon: 'pen', label: tr('lib.library.rename'), hint: tr('outline.doubleClickTitle'), disabled: archived, onClick: () => beginOutlineRename(row, titleEl, node) },
        { divider: true },
        { icon: 'up', label: tr('outline.moveUp'), hint: '⌥↑', disabled: archived || flatIdx <= 0, onClick: () => moveChapter(node.id, -1) },
        { icon: 'down', label: tr('outline.moveDown'), hint: '⌥↓', disabled: archived || flatIdx < 0 || flatIdx >= flatAll.length - 1, onClick: () => moveChapter(node.id, 1) },
        { divider: true },
        { icon: 'trash', label: tr('outline.deleteSection'), hint: '⌘⌫', disabled: archived, onClick: () => deleteChapter(node.id) },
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
          ? (bodyActiveId() === node.id)
          : S.ui.selectedChapterId === node.id && (!isOrg || S.ui.orgPicked)
        const hasKids = node.children && node.children.length > 0
        const collapsed = !!S.ui.collapsed[node.id]
        const num = nums.get(node.id)
        const canAddChild = depth + 1 < OUTLINE_MAX_DEPTH
        const caret = h('button', {
          class: 'wd-node-caret' + (hasKids ? '' : ' leaf'),
          type: 'button',
          title: collapsed ? tr('lib.library.expand') : tr('lib.library.collapse'),
          'aria-label': collapsed ? tr('lib.library.expand') : tr('lib.library.collapse'),
          onClick: e => { e.stopPropagation(); S.ui.collapsed[node.id] = !collapsed; outlineRerender() },
        }, ic(collapsed ? 'right' : 'down', 12))
        const rowTip = isOrg
          ? tr('outline.dragReorderSectionsClickSelect')
          : isBody
            ? tr('outline.dragReorderSectionsClickJump')
            : tr('outline.dragReorderSectionsClickSelect2')
        const titleEl = h('span', { class: 'wd-node-title', title: String(node.title || '').trim() || tr('outline.untitledLevel', { level: levelLabel(depth) }) }, String(node.title || '').trim() || tr('outline.untitledLevel', { level: levelLabel(depth) }))
        const row = h('div', {
          class: 'wd-node-row' + (active ? ' active' : '') + (isOrg ? ' wd-org-ch' : '') + (isBody ? ' wd-body-nav-row' : ''),
          style: { paddingLeft: '2px' },
          tabindex: '0',
          role: 'treeitem',
          'aria-selected': String(active),
          draggable: projectIsArchived() ? 'false' : 'true',
          dataset: { chapterId: node.id },
          title: rowTip,
          // 单击只选中、不抢焦点：想用 ↑↓ 切换章节不必先点两次。
          // 标题上连点两下 = 就地重命名（首击可能触发整栏重绘，所以这里自己记时间，不依赖原生 dblclick）。
          onClick: e => {
            const t = e && e.target
            const onTitle = !!(t && typeof t.closest === 'function' && t.closest('.wd-node-title, .wd-node-num'))
            const now = Date.now()
            if (onTitle && S.transient.outlineLastTitleClick && S.transient.outlineLastTitleClick.id === node.id && now - S.transient.outlineLastTitleClick.t < 650) {
              S.transient.outlineLastTitleClick = null
              e.preventDefault(); e.stopPropagation()
              beginOutlineRename(row, titleEl, node)
              return
            }
            S.transient.outlineLastTitleClick = onTitle ? { id: node.id, t: now } : null
            if (isBody) {
              bodyJumpTo(node.id)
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
          num ? h('span', { class: 'wd-node-num', title: tr('outline.levelNumTip', { n: num.number, level: levelLabel(depth) }) }, num.number) : null,
          titleEl,
          (() => {
            // 行内摘要（②③④ 同一套）：素材数（>0 才出）、规划字数（有规划才出）、正文状态点（无 / 有正文）
            const matN = Array.isArray(node.noteIds) ? node.noteIds.length : 0
            const planStat = chapterPlanStat(node)
            const hasBody = !!String(node.draft || '').trim()
            const metaKids = []
            if (matN > 0) metaKids.push(h('span', { class: 'wd-node-meta-item wd-node-meta-mat', title: tr('outline.rowMaterialsTip', { n: matN }) }, tr('outline.rowMaterials', { n: matN })))
            if (planStat.words > 0) metaKids.push(h('span', { class: 'wd-node-meta-item wd-node-meta-plan', title: tr('outline.rowPlanWordsTip', { n: planStat.words }) }, tr('outline.rowPlanWords', { n: planStat.words })))
            metaKids.push(h('span', {
              class: 'wd-node-body-dot ' + (hasBody ? 'has-body' : 'no-body'),
              title: hasBody ? tr('outline.rowBodyDone') : tr('outline.rowBodyNone'),
              'aria-label': hasBody ? tr('outline.rowBodyDone') : tr('outline.rowBodyNone'),
              role: 'img',
            }))
            return h('span', { class: 'wd-node-summary' }, ...metaKids)
          })(),
          h('button', {
            class: 'wd-iconbtn wd-node-more',
            type: 'button',
            title: tr('lib.detail.moreActions'),
            'aria-label': tr('lib.detail.moreActions'),
            onClick: e => {
              e.stopPropagation()
              openMenu(e.currentTarget, outlineNodeMenuItems(row, titleEl, node, canAddChild, flatIdx, flatAll, variant))
            },
          }, ic('more', 13)),
        )
        // 整理页：这一行同时是笔记的投放目标（拖笔记到这里 = 挂到这一章；中栏拖来 = 改挂）
        if (isOrg) boardDropTarget(row, node.id)
        return h('div', null, row, hasKids && !collapsed ? renderOutlineTree(node.children, depth + 1, nums, childOpts) : null)
      }))
    }

    /** 大纲树主体（可由 refreshRegion('outline') / S.transient.libListRefresh 就地重绘）。 */
    function buildOutlineTreeRegion(variant = 'write') {
      return S.data.outline.length
        ? renderOutlineTree(S.data.outline, 0, null, { variant })
        : emptyState({ icon: 'file', title: tr('outline.noSectionsYet'), hint: tr('outline.clickSectionTopRightAdd') })
    }

    /** 新建 / 导入章节菜单项（头部「＋ 章节」与 ② 左栏底部「＋ 添加章节」共用）：同级 / 子级跟着当前选中章节。 */
    function outlineAddMenuItems(variant = 'write') {
      const selId = S.ui.mode === 'library'
        ? (orgChapterId())
        : S.ui.selectedChapterId
      const hit = selId ? findChapter(S.data.outline || [], selId) : null
      const canChild = !!hit && hit.depth + 1 < OUTLINE_MAX_DEPTH
      const items = []
      if (hit) {
        items.push({ icon: 'plus', label: tr('outline.newSiblingSection'), hint: '⇧Enter', disabled: projectIsArchived(), onClick: () => addSiblingChapter(hit.node.id) })
        items.push({ icon: 'plus', label: canChild ? tr('outline.newSubsection') : tr('outline.newSubsectionAlreadyLevel'), disabled: !canChild, onClick: () => addChapter(hit.node.id) })
        items.push({ divider: true })
      }
      items.push({ icon: 'plus', label: hit ? tr('outline.newTopLevelSectionEnd') : tr('outline.newTopLevelSection'), onClick: () => addChapter(null) })
      items.push({ icon: 'upload', label: tr('outline.importOutlineMarkdown'), onClick: openImportOutlineModal })
      items.push({ icon: 'upload', label: tr('outline.importFullManuscriptWordMarkdown'), onClick: openImportManuscriptModal })
      return items
    }

    /** 大纲头部（三种视图同一套：标题 + 「＋ 章节」菜单（新建 / 导入都收在这里）+ 更多；收起走中栏两端的栏开关）。 */
    function renderOutlineHead(variant = 'write') {
      const archived = projectIsArchived()
      const items = outlineAddMenuItems(variant)
      const issues = clientIssues()
      return h('div', { class: 'wd-pane-head wd-org-head' },
        h('span', { class: 'wd-pane-title wd-outline-title wd-org-head-t' }, tr('outline.contents')),
        h('span', { class: 'grow' }),
        h('button', {
          class: 'wd-btn wd-btn-sm',
          type: 'button', disabled: archived,
          title: archived ? tr('outline.projectIsArchivedReadOnly6') : tr('outline.newImportSections'),
          onClick: e => openMenu(e.currentTarget, items, 'left'),
        }, ic('plus', 13), tr('nav.stepChapter'), ic('down', 11)),
        h('button', {
          class: 'wd-iconbtn',
          type: 'button',
          title: tr('outline.moreCitationCheck'),
          'aria-label': tr('shell.moreAria'),
          'aria-haspopup': 'menu',
          onClick: e => openMenu(e.currentTarget, [
            { icon: 'warn', label: (issues.total ? (tr('outline.citationCheckResolve', { total: (issues.total) })) : (tr('outline.citationCheck'))), onClick: checkIssuesDialog },
          ], 'right'),
        }, ic('more', 14)),
      )
    }

    /** 字数变化后就地刷新目录顶部字数提示（不整树重绘，避免打断规划稿输入）。 */
    function refreshOutlineProgress() {
      const old = document.querySelector('.wd-outline-progress')
      const next = renderOutlineProgress()
      if (!next) { if (old) old.remove(); return }
      if (old) { old.replaceWith(next); return }
      const host = document.querySelector('.wd-outline > .wd-pane-head, .wd-org-outline > .wd-pane-head')
      if (host && host.parentNode) host.parentNode.insertBefore(next, host.nextSibling)
    }

    /** 目录顶部进度卡：两段进度（规划浅色 / 正文深色）+ 已写字数保留；节数读作「规划 x/total 节 · 正文 y/total 节」。 */
    function renderOutlineProgress() {
      const flat = flatten(S.data.outline || [])
      if (!flat.length) return null
      const totalW = flat.reduce((s, x) => s + chapterWords(x.node), 0)
      const withPlan = flat.filter(x => chapterPlanStat(x.node).hasPlan).length
      const withBody = flat.filter(x => String(x.node && x.node.draft || '').trim()).length
      const planPct = Math.round(withPlan / flat.length * 100)
      const bodyPct = Math.round(withBody / flat.length * 100)
      const counts = tr('outline.progressPlanBody', { plan: withPlan, body: withBody, total: flat.length })
      const progTitle = writingCountText('manuscript', { n: totalW, total: flat.length, done: withBody }) + ' · ' + counts
      return h('div', { class: 'wd-outline-progress', title: progTitle, 'aria-label': progTitle },
        h('div', { class: 'wd-outline-progress-line' },
          h('span', { class: 'wd-outline-progress-text' }, writingCountText('written', { n: totalW })),
          h('b', null, counts)),
        h('span', { class: 'wd-outline-progress-bar', 'aria-hidden': 'true' },
          h('i', { class: 'is-plan', style: { width: planPct + '%' } }),
          h('i', { class: 'is-body', style: { width: bodyPct + '%' } })))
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
      focusPaperInput()
    }

    function focusOutlineRow() {
      if (!rootEl) return
      const row = rootEl.querySelector('.wd-node-row.active')
      if (row) { try { row.focus({ preventScroll: true }); row.scrollIntoView({ block: 'nearest' }) } catch { /* ignore */ } }
    }

    /* —— 拖拽排序 —— */

    function startChapterDrag(e, chapterId) {
      if (projectIsArchived()) return
      S.transient.dragChapterId = chapterId
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = 'move'
        try { e.dataTransfer.setData('text/plain', chapterId) } catch { /* ignore */ }
      }
      const hit = findChapter(S.data.outline || [], chapterId)
      const title = hit && hit.node ? String(nodeTitle(hit.node, 0) || hit.node.title || '').trim() : ''
      try { setWDDragGhost(e, { kind: 'chapter', label: clipNoteText(title || tr('nav.stepChapter'), 18), icon: 'rows', typeLabel: tr('nav.stepChapter') }) } catch { /* ignore */ }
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
      // 默认按上下半区排到目标前 / 后，避免想换顺序却总是被吸成子章节；要降级为子章节时拖到行的右半区中部。
      let pos
      if (ratio < 0.35) pos = 'before'
      else if (ratio > 0.65) pos = 'after'
      else if ((e.clientX - rect.left) > rect.width * 0.55) pos = 'inside'
      else pos = ratio < 0.5 ? 'before' : 'after'
      row.dataset.dropPos = pos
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
      clearWDDragGhost()
      if (!rootEl) return
      for (const el of rootEl.querySelectorAll('.wd-node-row[data-drop-pos]')) delete el.dataset.dropPos
      for (const el of rootEl.querySelectorAll('.wd-node-row.dragging')) el.classList.remove('dragging')
    }