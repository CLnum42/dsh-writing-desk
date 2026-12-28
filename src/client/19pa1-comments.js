    function activateCommentAtCaret(chapter, pos) {
      if (!chapter || !rootEl) return
      const info = chapterCommentInfo(chapter)
      if (!info.items.length) return
      const p = info.items.find(it => pos >= it.start && pos <= it.end)
      if (!p) {
        if (S.transient.activeCommentId) setActiveCommentCard(null)
        return
      }
      const id = p.comment.id
      S.transient.activeCommentId = id
      if (S.ui.mode === 'body') {
        if (S.ui.bodyRightTab !== 'comments' || S.ui.bodyPane === false || !S.ui.rightOpen || S.ui.focusMode) {
          S.ui.bodyRightTab = 'comments'
          S.ui.bodyPane = true
          S.ui.rightOpen = true
          if (S.transient.panePrefs) S.transient.panePrefs.right = true
          S.ui.focusMode = false
          saveUiPrefs()
          render()
        } else {
          setActiveCommentCard(id)
        }
      } else if (S.ui.matTab !== 'comments' || !S.ui.rightOpen || S.ui.focusMode) {
        S.ui.matTab = 'comments'
        S.ui.rightOpen = true
        if (S.transient.panePrefs) S.transient.panePrefs.right = true
        S.ui.focusMode = false
        saveUiPrefs()
        render()
      } else {
        setActiveCommentCard(id)
      }
      setTimeout(() => setActiveCommentCard(id), 20)
    }

    function attachCommentMarkerClick(ta, chapter) {
      if (!ta || !chapter) return
      ta.addEventListener('click', () => {
        if (ta.selectionStart !== ta.selectionEnd) return
        activateCommentAtCaret(chapter, ta.selectionStart)
      })
    }


    function commentResolveStyleKey() {
      return S.data.project && S.data.project.citationStyle === 'apa' ? 'apa' : 'gb7714'
    }

    function commentResolvedEntry(chapter, comment) {
      if (!chapter || !comment) return null
      try {
        const map = resolveAllCommentCitations({ chapters: S.data.outline || [], refs: (S.data.refs || []).filter(r => r && r.status !== 'missing'), styleKey: commentResolveStyleKey() })
        return map.get(`${chapter.id}:${comment.id}`) || null
      } catch { return null }
    }

    function commentDisplayText(chapter, comment) {
      const entry = commentResolvedEntry(chapter, comment)
      if (entry) return entry.text
      return String((comment && comment.body) || '')
    }

    /* —— 卡片渲染（章节右栏 / 全文右栏共用） —— */

    function renderCommentCard(chapter, comment, opts = {}) {
      const item = opts.item || null
      const active = S.transient.activeCommentId === comment.id
      const orphan = !item
      const quote = commentContextQuote(chapter, comment, item)
      const badge = orphan ? '?' : String(comment.marker || '?')
      const bodyText = commentDisplayText(chapter, comment) || '（空注释，点击编辑）'
      const openEditor = anchorEl => {
        setActiveCommentCard(comment.id)
        openRichCommentPopover(anchorEl, null, chapter, comment)
      }
      const bodyBox = h('div', {
        class: 'wd-comment-text wd-comment-rendered' + (commentDisplayText(chapter, comment) ? '' : ' is-empty'),
        'data-comment-render': comment.id,
        'data-comment-edit': comment.id,
        'data-focus-key': 'comment:' + comment.id,
        tabindex: '0',
        role: 'button',
        title: orphan ? '双击编辑注释（可插入结构化文献引用）' : '点击定位到正文标记；双击编辑注释',
        'aria-label': orphan ? `注释 ${badge} 的内容，双击编辑` : `注释 ${badge} 的内容，点击定位到正文标记`,
      }, bodyText)
      bodyBox.addEventListener('click', e => {
        e.stopPropagation()
        setActiveCommentCard(comment.id)
        if (!orphan) scrollCommentToEditor(chapter, comment)
      })
      bodyBox.addEventListener('dblclick', e => {
        e.preventDefault()
        e.stopPropagation()
        openEditor(bodyBox)
      })
      bodyBox.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          setActiveCommentCard(comment.id)
          if (orphan) openEditor(bodyBox)
          else scrollCommentToEditor(chapter, comment)
        }
      })

      const card = h('div', {
        class: 'wd-comment-card wd-rp-card' + (active ? ' on' : '') + (orphan ? ' orphan' : ''),
        dataset: { commentId: comment.id, chapterId: chapter.id },
        onMousedown: () => setActiveCommentCard(comment.id),
        onClick: e => {
          if (orphan) return
          const t = e && e.target
          if (t && typeof t.closest === 'function' && t.closest('button, input, label')) return
          scrollCommentToEditor(chapter, comment)
        },
      },
        h('div', { class: 'wd-rp-main' },
          h('div', { class: 'wd-comment-top' },
            h('button', {
              class: 'wd-comment-badge' + (orphan ? ' orphan' : ''), type: 'button',
              title: orphan ? '正文里已找不到对应标记；可点下方「插回正文」' : `定位到正文标记 [^${comment.marker}]`,
              onClick: e => { e.stopPropagation(); if (!orphan) locateComment(chapter.id, comment.id) },
            }, `注 ${badge}`),
          ),
          bodyBox,
          h('div', { class: 'wd-comment-quote', title: quote }, quote),
          h('div', { class: 'wd-comment-foot wd-rp-foot' },
            h('div', { class: 'wd-rp-meta' },
              orphan
                ? h('span', { class: 'wd-badge wd-badge-warn' }, '正文标记已丢失')
                : h('span', { class: 'wd-comment-markmeta' }, `正文标记 [^${comment.marker}]`),
            ),
            h('div', { class: 'wd-rp-acts' },
              orphan
                ? h('button', { class: 'wd-btn wd-btn-sm wd-rp-action', type: 'button', disabled: projectIsArchived(), title: projectIsArchived() ? '项目已归档，当前为只读；取消归档后才能修改注释' : '在当前光标处（或本章末尾）重新插入注释标记', onClick: e => { e.stopPropagation(); reinsertCommentMarker(chapter, comment.id) } }, '插回正文')
                : null,
              h('button', {
                class: 'wd-btn wd-btn-sm wd-rp-action wd-comment-editbtn', type: 'button', disabled: projectIsArchived(), title: projectIsArchived() ? '项目已归档，当前为只读；取消归档后才能编辑注释' : '编辑注释内容（可插入结构化文献引用）', 'aria-label': `编辑注释 [${badge}]`,
                onClick: e => { e.stopPropagation(); openEditor(e.currentTarget) },
              }, ic('pen', 12), '编辑'),
              h('button', {
                class: 'wd-iconbtn wd-danger wd-comment-delbtn', type: 'button', disabled: projectIsArchived(), title: projectIsArchived() ? '项目已归档，当前为只读；取消归档后才能删除注释' : '删除注释（同时移除正文标记）', 'aria-label': '删除注释',
                onClick: e => { e.stopPropagation(); deleteComment(chapter.id, comment.id) },
              }, ic('trash', 12)),
            ),
          ),
        ),
      )
      return card
    }

    function commentListItems(chapter, info) {
      return [
        ...info.items.map(it => renderCommentCard(chapter, it.comment, { item: it })),
        ...info.orphans.map(c => renderCommentCard(chapter, c, { item: null })),
      ]
    }

    function emptyCommentsBlock(chapterId) {
      return h('div', { class: 'wd-comments-empty' },
        h('div', { class: 'wd-comments-empty-t' }, '还没有注释'),
        h('div', { class: 'wd-comments-empty-d' }, '选中文字后点浮条「注释」，或直接在光标处添加；导出时可作为脚注或尾注。'),
        chapterId ? h('button', {
          class: 'wd-btn wd-btn-sm wd-comments-empty-act', type: 'button', disabled: projectIsArchived(),
          title: projectIsArchived() ? '项目已归档，当前为只读；取消归档后才能添加注释' : undefined,
          onClick: () => createCommentAtCurrentPosition(chapterId),
        }, ic('plus', 12), '在光标处添加注释') : null,
      )
    }

    /** 章节右栏「注释」页签内容：固定工具行 + 独立滚动的注释卡片列表（与 ② 右栏同一结构）。 */
    function buildChapterCommentsBody(chapter) {
      const info = chapterCommentInfo(chapter)
      scheduleFitCommentAreas()
      const scrollKey = 'materials-comments'
      if (!info.list.length) {
        return h('div', { class: 'wd-rp-scroll', dataset: { scrollKey } }, emptyCommentsBlock(chapter.id))
      }
      return [
        h('div', { class: 'wd-comments-summary wd-comments-actionrow wd-rp-tools' },
          h('span', null, `共 ${info.list.length} 条`, info.orphans.length ? h('span', { class: 'wd-comments-orphan-n' }, ` · ${info.orphans.length} 条标记已丢失`) : null),
          h('span', { class: 'grow' }),
          h('button', { class: 'wd-btn wd-btn-sm wd-rp-action wd-comment-add', type: 'button', disabled: projectIsArchived(), title: projectIsArchived() ? '项目已归档，当前为只读；取消归档后才能添加注释' : '在正文当前光标处插入注释标记', onClick: () => createCommentAtCurrentPosition(chapter.id) }, ic('plus', 12), '添加注释'),
        ),
        h('div', { class: 'wd-rp-scroll', dataset: { scrollKey } },
          h('div', { class: 'wd-comments-list' }, commentListItems(chapter, info)),
        ),
      ]
    }

    function bookCommentsCount() {
      let n = 0
      for (const x of flatten(S.data.outline || [])) n += commentsOf(x.node).length
      return n
    }

    /** 全文右栏「全稿注释」页签内容：按大纲顺序分组，支持跨章定位。 */
    function buildBookCommentsInner() {
      const groups = []
      const nums = numberingOf(S.data.outline || [])
      let orphanTotal = 0
      let totalCount = 0
      for (const x of bodyFlat()) {
        const info = chapterCommentInfo(x.node)
        if (!info.list.length) continue
        groups.push({ x, info })
        orphanTotal += info.orphans.length
        totalCount += info.list.length
      }
      scheduleFitCommentAreas()
      if (!groups.length) return emptyCommentsBlock(bodyActiveId())
      const nodes = []
      for (const g of groups) {
        const node = g.x.node
        const num = nums.get(node.id)
        nodes.push(h('div', { class: 'wd-comment-group' },
          h('button', {
            class: 'wd-comment-grouphead', type: 'button', title: '跳到这一节',
            onClick: () => bodyJumpTo(node.id),
          },
            h('span', { class: 'wd-node-num' }, num ? num.number : ''),
            h('span', { class: 'wd-comment-group-t' }, nodeTitle(node, g.x.depth)),
            h('span', { class: 'wd-comment-group-n' }, String(g.info.list.length)),
          ),
          g.info.items.map(it => renderCommentCard(node, it.comment, { item: it })),
          g.info.orphans.map(c => renderCommentCard(node, c, { item: null })),
        ))
      }
      const listEl = h('div', { class: 'wd-comments-list wd-comments-book' }, nodes)
      if (!orphanTotal) return listEl
      return [
        h('div', { class: 'wd-comments-summary' },
          `共 ${totalCount} 条`,
          h('span', { class: 'wd-comments-orphan-n' }, ` · ${orphanTotal} 条标记已丢失`),
        ),
        listEl,
      ]
    }
