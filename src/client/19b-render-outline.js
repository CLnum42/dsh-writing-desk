    /* ───────────────────────── render: outline pane ───────────────────────── */

    function renderOutlineTree(nodes, depth = 0, numMap = null) {
      const flatAll = flatten(S.data.outline)
      const nums = numMap || numberingOf(S.data.outline)
      return h('div', { class: depth ? 'wd-node-children' : null }, (nodes || []).map(node => {
        const flatIdx = flatAll.findIndex(x => x.node.id === node.id)
        const words = countWords(node.draft)
        const active = S.ui.selectedChapterId === node.id
        const hasKids = node.children && node.children.length > 0
        const collapsed = !!S.ui.collapsed[node.id]
        const num = nums.get(node.id)
        const canAddChild = depth + 1 < OUTLINE_MAX_DEPTH
        const matCount = (node.noteIds?.length || 0) + (node.fileIds?.length || 0)
        // 一行计划表：几条笔记 / 几条计划 / 几段已写。扫大纲就知道哪一章还没排、哪一章排了没写。
        const planCount = Array.isArray(node.storyboard) ? node.storyboard.length : 0
        const paraCount = String(node.draft || '').trim() ? parseDraftBlocks(String(node.draft || '')).length : 0
        const metaText = [
          matCount ? `${matCount} 笔记` : '',
          planCount ? `${planCount} 计划` : '',
          (planCount || paraCount) ? `${paraCount} 段已写` : '',
        ].filter(Boolean).join(' · ')
        const caret = h('button', {
          class: 'wd-node-caret' + (hasKids ? '' : ' leaf'),
          title: collapsed ? '展开' : '折叠',
          onClick: e => { e.stopPropagation(); S.ui.collapsed[node.id] = !collapsed; refreshRegion('outline') },
        }, ic(collapsed ? 'right' : 'down', 12))
        const row = h('div', {
          class: 'wd-node-row' + (active ? ' active' : ''),
          style: { paddingLeft: '2px' },
          tabindex: '0',
          role: 'treeitem',
          'aria-selected': String(active),
          draggable: 'true',
          dataset: { chapterId: node.id },
          title: '单击选中（键盘焦点留在大纲）；Enter 进入正文，⇧Enter 新建同级，⌥↑/⌥↓ 上下移动，⌘⌫ 删除，Space 折叠',
          // 单击只选中、不抢焦点：想用 ↑↓ 切换章节不必先点两次
          onClick: () => { if (S.ui.selectedChapterId !== node.id) selectChapter(node.id, true) },
          onDblclick: () => setTimeout(focusSelectedChapter, 20),
          onKeydown: e => {
            if (e.target !== row) return
            if (e.key === 'Enter' && e.shiftKey) { e.preventDefault(); e.stopPropagation(); addSiblingChapter(node.id) }
            else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); focusSelectedChapter() }
            else if (e.altKey && e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); moveChapter(node.id, -1) }
            else if (e.altKey && e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); moveChapter(node.id, 1) }
            else if ((e.metaKey || e.ctrlKey) && e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); deleteChapter(node.id) }
            else if (e.key === ' ' && hasKids) { e.preventDefault(); e.stopPropagation(); S.ui.collapsed[node.id] = !collapsed; refreshRegion('outline') }
            else if (!e.altKey && !e.metaKey && !e.ctrlKey && e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); selectAdjacentChapter(-1, true) }
            else if (!e.altKey && !e.metaKey && !e.ctrlKey && e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); selectAdjacentChapter(1, true) }
          },
          onDragstart: e => startChapterDrag(e, node.id),
          onDragover: e => overChapterDrag(e, row, node.id),
          onDragleave: e => { if (!row.contains(e.relatedTarget)) delete row.dataset.dropPos },
          onDrop: e => dropChapterDrag(e, row, node.id),
          onDragend: () => endChapterDrag(),
        },
          h('span', { class: 'wd-node-grip', 'aria-hidden': 'true' }, ic('grip', 10)),
          caret,
          statusDot(node, 'wd-node-dot'),
          num ? h('span', { class: 'wd-node-num', title: `第 ${num.number} ${levelName(depth)}` }, num.number) : null,
          h('span', { class: 'wd-node-title', title: nodeTitle(node, depth) }, nodeTitle(node, depth)),
          h('span', { class: 'wd-node-words', title: matCount ? `已关联 ${matCount} 项材料` : '' }, words ? `${words}字` : (node.targetWords ? `/ ${node.targetWords}` : '')),
          h('button', {
            class: 'wd-iconbtn wd-node-more',
            title: '更多操作',
            'aria-label': '更多操作',
            onClick: e => {
              e.stopPropagation()
              openMenu(e.currentTarget, [
                { icon: 'plus', label: '新建同级章节', hint: '⇧Enter', onClick: () => addSiblingChapter(node.id) },
                { icon: 'plus', label: canAddChild ? '新建子章节' : '新建子章节（已是第三级）', disabled: !canAddChild, onClick: () => addChapter(node.id) },
                { divider: true },
                { icon: 'check', label: node.done ? '取消定稿标记' : '标记为定稿', onClick: () => toggleChapterDone(node.id) },
                { icon: 'up', label: '上移', hint: '⌥↑', disabled: flatIdx <= 0, onClick: () => moveChapter(node.id, -1) },
                { icon: 'down', label: '下移', hint: '⌥↓', disabled: flatIdx < 0 || flatIdx >= flatAll.length - 1, onClick: () => moveChapter(node.id, 1) },
                { divider: true },
                { icon: 'trash', label: '删除章节', hint: '⌘⌫', onClick: () => deleteChapter(node.id) },
              ])
            },
          }, ic('more', 13)),
          metaText ? h('span', { class: 'wd-node-meta', title: `笔记 ${matCount} · 计划 ${planCount} 条 · 正文 ${paraCount} 段` }, metaText) : null,
        )
        return h('div', null, row, hasKids && !collapsed ? renderOutlineTree(node.children, depth + 1, nums) : null)
      }))
    }

    /** 大纲树主体（可由 refreshRegion('outline') 就地重绘）。 */
    function buildOutlineTreeRegion() {
      return S.data.outline.length
        ? renderOutlineTree(S.data.outline)
        : h('div', { class: 'wd-empty' }, '还没有章节。\n点右上角「＋ 章节」手动添加、粘贴 Markdown 大纲导入，或让 AI 先给一份大纲建议。')
    }

    /** 大纲面板主体（可由 refreshRegion('outline') 就地重绘）：标题栏、进度条、章节树、页脚。 */
    function buildOutlineRegion() {
      const flat = flatten(S.data.outline)
      const totalW = flat.reduce((s, x) => s + countWords(x.node.draft), 0)
      const totalT = flat.reduce((s, x) => s + (Number(x.node.targetWords) || 0), 0)
      const pct = totalT > 0 ? Math.min(100, Math.round(totalW / totalT * 100)) : 0
      const issues = clientIssues()
      return [
        h('div', { class: 'wd-pane-head' },
          h('span', { class: 'wd-pane-title' }, '章节大纲'),
          h('span', { class: 'wd-faint wd-outline-total', style: { fontSize: '11.5px' }, title: '已写字数 / 目标字数' }, `${totalW}${totalT ? ' / ' + totalT : ''} 字`),
          h('span', { style: { flex: 1 } }),
          h('button', {
            class: 'wd-btn wd-btn-sm',
            title: '添加章节 / 导入大纲 / AI 建议大纲',
            onClick: e => openMenu(e.currentTarget, [
              { icon: 'plus', label: '手动添加一级章节', onClick: () => addChapter(null) },
              { icon: 'upload', label: '导入大纲（Markdown）', onClick: openImportOutlineModal },
              { icon: 'spark', label: 'AI 建议大纲', disabled: !S.ui.model, hint: S.ui.model ? '' : '未选模型', onClick: aiSuggestOutline },
            ], 'left'),
          }, ic('plus', 13), '章节 ▾'),
          h('button', { class: 'wd-iconbtn', title: '收起大纲', onClick: () => togglePane('left') }, ic('close', 13)),
        ),
        totalT > 0 ? h('div', { style: { padding: '0 10px 8px' } },
          h('div', { style: { height: '5px', borderRadius: '3px', background: 'var(--wd-bg2)', overflow: 'hidden' } },
            h('div', { style: { width: pct + '%', height: '100%', background: 'var(--wd-accent)', opacity: .75 } }))) : null,
        h('div', { class: 'wd-tree wd-scroll', 'data-scroll-key': 'outline-tree' }, buildOutlineTreeRegion()),
        h('div', { class: 'wd-outline-foot' },
          renderNextStepBar(),
          h('div', { class: 'wd-outline-foot-row' },
            h('button', {
              class: 'wd-btn wd-btn-sm',
              disabled: !S.ui.model || !flat.length || !!(S.transient.run && S.transient.run.running),
              title: '按大纲顺序为空白章节逐节生成初稿（不会覆盖已有内容）',
              onClick: runFullDraft,
            }, ic('spark', 12), '全文初稿'),
            h('span', { class: 'grow' }),
            h('button', {
              class: 'wd-iconbtn',
              title: '更多：引用检查、显示 / 隐藏「下一步」引导',
              'aria-label': '更多',
              onClick: e => openMenu(e.currentTarget, [
                { icon: 'warn', label: issues.total ? `引用检查（${issues.total} 处待处理）` : '引用检查', onClick: checkIssuesDialog },
                { divider: true },
                S.ui.nextStepDismissed
                  ? { icon: 'plus', label: '显示「下一步」引导', onClick: () => { S.ui.nextStepDismissed = false; saveUiPrefs(); refreshRegion('outline') } }
                  : { icon: 'close', label: '不再提示「下一步」', onClick: () => { S.ui.nextStepDismissed = true; saveUiPrefs(); refreshRegion('outline') } },
              ], 'right'),
            }, ic('more', 14)),
          ),
          flat.length ? h('div', { class: 'wd-outline-legend' }, '↑↓ 切换 · Enter 写正文 · ⇧Enter 新建同级 · ⌥↑↓ 移动') : null,
        ),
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
