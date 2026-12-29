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
      const bodyText = commentDisplayText(chapter, comment) || tr('rich.emptyNoteClickEdit')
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
        title: orphan ? tr('review.doubleClickEditNoteStructured') : tr('review.clickLocateBodyMarkerDouble'),
        'aria-label': orphan ? tr('review.noteContentDoubleClickEdit', { n: badge }) : tr('review.noteContentClickLocateIts', { n: badge }),
      }, bodyText)
      const q = String(opts.query || '').trim()
      if (q && commentDisplayText(chapter, comment)) {
        paneSearchFillPreview(bodyBox, bodyText, q, { minVisible: 40, windowLen: 150 })
      }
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

      const quoteBox = h('div', { class: 'wd-comment-quote', title: quote }, quote)
      if (q && quote) paneSearchFillPreview(quoteBox, quote, q, { minVisible: 14, windowLen: 64 })
      quoteBox.title = quote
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
              title: orphan ? tr('review.correspondingMarkerNoLongerFound') : tr('review.locateBodyMarker', { n: comment.marker }),
              onClick: e => { e.stopPropagation(); if (!orphan) locateComment(chapter.id, comment.id) },
            }, tr('review.note', { n: badge })),
          ),
          bodyBox,
          quoteBox,
          h('div', { class: 'wd-comment-foot wd-rp-foot' },
            h('div', { class: 'wd-rp-meta' },
              orphan
                ? h('span', { class: 'wd-badge wd-badge-warn' }, tr('review.bodyMarkerLost'))
                : h('span', { class: 'wd-comment-markmeta' }, tr('review.bodyMarker', { n: comment.marker })),
            ),
            h('div', { class: 'wd-rp-acts' },
              orphan
                ? h('button', { class: 'wd-btn wd-btn-sm wd-rp-action', type: 'button', disabled: projectIsArchived(), title: projectIsArchived() ? tr('review.projectIsArchivedReadOnly2') : tr('review.reinsertNoteMarkerCurrentCursor'), onClick: e => { e.stopPropagation(); reinsertCommentMarker(chapter, comment.id) } }, tr('review.insertBackIntoBody'))
                : null,
              h('button', {
                class: 'wd-btn wd-btn-sm wd-rp-action wd-comment-editbtn', type: 'button', disabled: projectIsArchived(), title: projectIsArchived() ? tr('rich.projectIsArchivedReadOnly') : tr('review.editNoteContentStructuredCitations'), 'aria-label': tr('review.editNoteAria', { badge }),
                onClick: e => { e.stopPropagation(); openEditor(e.currentTarget) },
              }, ic('pen', 12), tr('review.edit')),
              h('button', {
                class: 'wd-iconbtn wd-danger wd-comment-delbtn', type: 'button', disabled: projectIsArchived(), title: projectIsArchived() ? tr('review.projectIsArchivedReadOnly') : tr('review.deleteNoteAlsoRemovesBody'), 'aria-label': tr('review.deleteNote'),
                onClick: e => { e.stopPropagation(); deleteComment(chapter.id, comment.id) },
              }, ic('trash', 12)),
            ),
          ),
        ),
      )
      return card
    }

    function commentItemMatches(chapter, comment, item, query, chapTitle = '') {
      const q = String(query || '').trim()
      if (!q) return true
      return paneSearchMatches([
        commentDisplayText(chapter, comment),
        commentContextQuote(chapter, comment, item),
        chapTitle,
      ], q)
    }

    function commentListItems(chapter, info, query = '', chapTitle = '') {
      const q = String(query || '').trim()
      const items = info.items.filter(it => commentItemMatches(chapter, it.comment, it, q, chapTitle))
      const orphans = info.orphans.filter(c => commentItemMatches(chapter, c, null, q, chapTitle))
      return [
        ...items.map(it => renderCommentCard(chapter, it.comment, { item: it, query: q })),
        ...orphans.map(c => renderCommentCard(chapter, c, { item: null, query: q })),
      ]
    }

    function emptyCommentsBlock(chapterId) {
      return h('div', { class: 'wd-comments-empty' },
        h('div', { class: 'wd-comments-empty-t' }, tr('review.noNotesYet')),
        h('div', { class: 'wd-comments-empty-d' }, tr('review.selectTextClickNoteToolbar')),
        chapterId ? h('button', {
          class: 'wd-btn wd-btn-sm wd-comments-empty-act', type: 'button', disabled: projectIsArchived(),
          title: projectIsArchived() ? tr('editor.projectIsArchivedReadOnly') : undefined,
          onClick: () => createCommentAtCurrentPosition(chapterId),
        }, ic('plus', 12), tr('review.addNoteCursor')) : null,
      )
    }

    function buildChapterCommentsBody(chapter) {
      const info = chapterCommentInfo(chapter)
      scheduleFitCommentAreas()
      const total = info.list.length
      const scrollKey = 'materials-comments'
      if (!total) {
        return h('div', { class: 'wd-rp-scroll', dataset: { scrollKey } }, emptyCommentsBlock(chapter.id))
      }
      const listHost = h('div', { class: 'wd-comments-list', dataset: { rpSearchList: 'mat-comments' } })
      const paintList = () => {
        const q = String(S.transient.matCommentQuery || '').trim()
        const shownNodes = commentListItems(chapter, chapterCommentInfo(chapter), q)
        listHost.innerHTML = ''
        if (shownNodes.length) appendChildren(listHost, shownNodes)
        else appendChildren(listHost, [paneSearchEmptyBlock(tr('review.sectionNotes'), q, () => bar.clear())])
      }
      // 搜索框 + 右侧操作按钮同一行（与 ③ 大纲规划、④ 引用/注释一致）；总数已由页签徽标承担，不再重复「共 N 条」。
      // 丢失正文标记的注释收成 ⚠N 徽标，悬停说明数量，详情在下方孤儿卡片的「插回正文」。
      const bar = paneSearchBar({
        value: S.transient.matCommentQuery || '', focusKey: 'filter-mat-comments',
        placeholder: tr('review.searchSectionNotesQuotes'), ariaLabel: tr('review.searchSectionNotesQuotes2'),
        setValue: v => { S.transient.matCommentQuery = v }, onChange: () => paintList(),
        trailing: [
          info.orphans.length
            ? paneActWarn({
              className: 'wd-comments-orphan-n', text: `⚠${info.orphans.length}`,
              title: tr('review.noteMarkersLostUseReinsert', { n: info.orphans.length }),
            })
            : null,
          paneActionBtn({
            label: tr('editor.addNote'), icon: 'plus', className: 'wd-comment-add',
            disabled: projectIsArchived(),
            title: projectIsArchived() ? tr('editor.projectIsArchivedReadOnly') : tr('review.insertNoteMarkerCurrentBody'),
            onClick: () => createCommentAtCurrentPosition(chapter.id),
          }),
        ],
      })
      paintList()
      return [bar.root, h('div', { class: 'wd-rp-scroll', dataset: { scrollKey } }, listHost)]
    }

    function bookCommentsCount() {
      let n = 0
      for (const x of flatten(S.data.outline || [])) n += commentsOf(x.node).length
      return n
    }

    /** ④ 全稿右栏「注释」卡片列表：按大纲章节分组；query 非空时只留含命中的章节与注释，组头计数为命中数。 */
    function buildBookCommentsView(query = '', onClear = null) {
      const q = String(query || '').trim()
      const nums = numberingOf(S.data.outline || [])
      const groups = []
      let total = 0
      let shown = 0
      for (const x of bodyFlat()) {
        const info = chapterCommentInfo(x.node)
        if (!info.list.length) continue
        total += info.list.length
        const chapTitle = nodeTitle(x.node, x.depth)
        const items = info.items.filter(it => commentItemMatches(x.node, it.comment, it, q, chapTitle))
        const orphans = info.orphans.filter(c => commentItemMatches(x.node, c, null, q, chapTitle))
        const matchedCount = items.length + orphans.length
        if (matchedCount) {
          shown += matchedCount
          groups.push(h('div', { class: 'wd-comment-group' },
            h('button', { class: 'wd-comment-grouphead', type: 'button', title: tr('review.jumpThisSection'), onClick: () => bodyJumpTo(x.node.id) },
              h('span', { class: 'wd-node-num' }, (nums.get(x.node.id) || {}).number || ''),
              h('span', { class: 'wd-comment-group-t' }, chapTitle),
              h('span', { class: 'wd-comment-group-n' }, String(matchedCount)),
            ),
            ...items.map(it => renderCommentCard(x.node, it.comment, { item: it, query: q })),
            ...orphans.map(c => renderCommentCard(x.node, c, { item: null, query: q })),
          ))
        }
      }
      scheduleFitCommentAreas()
      if (!total) return { el: emptyCommentsBlock(bodyActiveId()), shown: 0, total: 0 }
      if (q && !shown) {
        return { el: h('div', { class: 'wd-comments-list wd-comments-book' }, paneSearchEmptyBlock(tr('review.manuscriptNotes'), q, onClear)), shown: 0, total }
      }
      return { el: h('div', { class: 'wd-comments-list wd-comments-book' }, groups), shown, total }
    }
