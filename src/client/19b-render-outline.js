    /* ───────────────────────── render: outline pane ───────────────────────── */

    function renderOutlineTree(nodes, depth = 0) {
      return h('div', { class: depth ? 'wd-node-children' : null }, (nodes || []).map(node => {
        const flatIdx = flatten(S.outline).findIndex(x => x.node.id === node.id)
        const words = countWords(node.draft)
        const active = S.selectedChapterId === node.id
        const hasKids = node.children && node.children.length > 0
        const collapsed = !!S.collapsed[node.id]
        const st = chapterStatus(node)
        const matCount = (node.noteIds?.length || 0) + (node.fileIds?.length || 0)
        const caret = h('button', {
          class: 'wd-node-caret' + (hasKids ? '' : ' leaf'),
          title: collapsed ? '展开' : '折叠',
          onClick: e => { e.stopPropagation(); S.collapsed[node.id] = !collapsed; render() },
        }, ic(collapsed ? 'right' : 'down', 12))
        const row = h('div', {
          class: 'wd-node-row' + (active ? ' active' : ''),
          style: { paddingLeft: (depth * 12 + 2) + 'px' },
          onClick: () => { if (S.selectedChapterId !== node.id) { S.selectedChapterId = node.id; S.sel = null; S.preview = S.preview && S.preview.streaming ? S.preview : null; render(); setTimeout(focusSelectedChapter, 20) } },
        },
          caret,
          h('span', { class: 'wd-node-title', title: node.title }, node.title || '未命名章节'),
          h('span', { class: 'wd-badge wd-node-status ' + st.cls, title: st.key === 'done' ? '已标记为定稿' : st.key === 'near' ? '已达到目标字数的 80% 以上' : st.key === 'draft' ? '已有草稿' : '还没有正文' }, st.label),
          h('span', { class: 'wd-node-words', title: matCount ? `已关联 ${matCount} 项材料` : '' }, words ? `${words}字` : (node.targetWords ? `/ ${node.targetWords}` : '')),
          h('span', { class: 'wd-node-actions' },
            h('button', { class: 'wd-iconbtn', title: node.done ? '取消定稿标记' : '标记为定稿', onClick: e => { e.stopPropagation(); toggleChapterDone(node.id) } }, ic('check', 12)),
            h('button', { class: 'wd-iconbtn', title: '添加子章节', onClick: e => { e.stopPropagation(); addChapter(node.id) } }, ic('plus', 13)),
            h('button', { class: 'wd-iconbtn', title: '上移', disabled: flatIdx <= 0, onClick: e => { e.stopPropagation(); moveChapter(node.id, -1) } }, ic('up', 12)),
            h('button', { class: 'wd-iconbtn', title: '下移', onClick: e => { e.stopPropagation(); moveChapter(node.id, 1) } }, ic('down', 12)),
            h('button', { class: 'wd-iconbtn wd-danger', title: '删除章节', onClick: e => { e.stopPropagation(); deleteChapter(node.id) } }, ic('trash', 12)),
          ),
        )
        return h('div', null, row, hasKids && !collapsed ? renderOutlineTree(node.children, depth + 1) : null)
      }))
    }

    function renderOutlinePane() {
      const flat = flatten(S.outline)
      const totalW = flat.reduce((s, x) => s + countWords(x.node.draft), 0)
      const totalT = flat.reduce((s, x) => s + (Number(x.node.targetWords) || 0), 0)
      const pct = totalT > 0 ? Math.min(100, Math.round(totalW / totalT * 100)) : 0
      const issues = clientIssues()
      return h('div', { class: 'wd-outline' },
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
              { icon: 'spark', label: 'AI 建议大纲', disabled: !S.model, hint: S.model ? '' : '未选模型', onClick: aiSuggestOutline },
            ], 'left'),
          }, ic('plus', 13), '章节 ▾'),
          h('button', { class: 'wd-iconbtn', title: '收起大纲', onClick: () => togglePane('left') }, ic('close', 13)),
        ),
        totalT > 0 ? h('div', { style: { padding: '0 10px 8px' } },
          h('div', { style: { height: '5px', borderRadius: '3px', background: 'var(--wd-bg2)', overflow: 'hidden' } },
            h('div', { style: { width: pct + '%', height: '100%', background: 'var(--wd-accent)', opacity: .75 } }))) : null,
        h('div', { class: 'wd-tree wd-scroll', 'data-scroll-key': 'outline-tree' },
          S.outline.length
            ? renderOutlineTree(S.outline)
            : h('div', { class: 'wd-empty' }, '还没有章节。\n点右上角「＋ 章节」手动添加、粘贴 Markdown 大纲导入，或让 AI 先给一份大纲建议。'),
        ),
        h('div', { class: 'wd-outline-foot' },
          h('span', { class: 'wd-faint' }, totalT > 0 ? `进度 ${pct}%` : `${flat.length} 节`),
          h('span', { class: 'grow' }),
          S.nextStepDismissed ? h('button', { class: 'wd-linkbtn', title: '重新显示「下一步」引导条', onClick: () => { S.nextStepDismissed = false; saveUiPrefs(); render() } }, '显示引导') : null,
          issues.total ? h('button', { class: 'wd-linkbtn wd-issue-link', title: '查看引用检查', onClick: checkIssuesDialog }, `⚠ ${issues.total} 处引用`) : null,
          h('button', {
            class: 'wd-btn wd-btn-sm',
            disabled: !S.model || !flat.length || !!(S.run && S.run.running),
            title: '按大纲顺序为空白章节逐节生成初稿（不会覆盖已有内容）',
            onClick: runFullDraft,
          }, ic('spark', 12), '全文初稿'),
        ),
      )
    }

    function focusSelectedChapter() {
      const ta = document.querySelector('.wd-draft')
      if (ta && S.selectedChapterId) ta.focus()
    }
