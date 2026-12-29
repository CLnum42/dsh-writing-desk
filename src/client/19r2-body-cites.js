/* ============================================================================
 * 19r2-body-cites.js — ④ 全稿右栏「引用」页签（纯客户端派生，无新接口 / 无新存储）
 *
 * 与 19r-body-flow.js 同一个客户端闭包（按文件名序号拼接），可调用其 h / S / bodyFlat 等。
 * 按全稿首次引用顺序（正文 + 注释）列出实际引用过的文献：序号 refNo 与导出参考文献口径一致；
 * 缺失 / 未分配置顶但保留真实编号；每篇可展开全部出现位置（章节、来源、上下文、合引标记）并精确定位。
 * ========================================================================== */
    function bodyCitePlain(text) {
      return String(text || '')
        .replace(/\[\[\w+:[^\]]*\]\]/g, ' ')
        .replace(/\[\^\d+\]/g, ' ')
        .replace(/[#>*_`~]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
    }

    function bodyCiteSnippet(text, start, end) {
      const raw = String(text || '')
      let before = bodyCitePlain(raw.slice(Math.max(0, start - 80), start))
      let after = bodyCitePlain(raw.slice(end, end + 80))
      if (before.length > 30) before = '…' + before.slice(-30)
      if (after.length > 30) after = after.slice(0, 30) + '…'
      return { before, after }
    }

    function bodyCiteNoteSnippet(comment) {
      const docText = comment && comment.doc ? bodyCitePlain(commentDocMarkerText(comment.doc)) : ''
      const bodyText = comment && comment.body ? bodyCitePlain(comment.body) : ''
      const clean = docText || bodyText
      return { text: clean.length > 60 ? clean.slice(0, 60) + '…' : clean }
    }

    /** 全稿引用清单（纯客户端派生）：按正文与注释的首次引用顺序编号，缺失 / 未分配置顶但保留真实编号。 */
    function buildBodyCitationsModel() {
      const flat = bodyFlat()
      const nums = bodyNums()
      const rawPool = Array.isArray(S.data.refs) ? S.data.refs : []
      const pool = new Map()
      for (const r of rawPool) {
        if (!r || !r.key) continue
        if (r.status === 'missing') { if (!pool.has(r.key)) pool.set(r.key, null); continue }
        pool.set(r.key, r)
      }
      const map = new Map()
      const order = []
      const issueSeen = new Set()
      const chapterKeyCounts = new Map()
      let issueCount = 0
      let seq = 0
      let markerSeq = 0
      let totalBodyMarks = 0
      let totalCommentMarks = 0
      let totalBodyOccurrences = 0
      let totalCommentOccurrences = 0

      const ensure = (key, node, title) => {
        let entry = map.get(key)
        if (!entry) {
          const ref = pool.get(key) || null
          entry = {
            key, ref, missing: !ref, refNo: 0, firstSeq: 0,
            occurrences: [], bodyCount: 0, commentCount: 0,
            chapters: [], firstChapterId: node.id, firstChapterTitle: title,
            firstOccurrence: null, unassignedChapters: [],
          }
          map.set(key, entry)
          order.push(key)
        }
        return entry
      }
      const flagIssue = (node, key, entry, reason, title) => {
        if (!reason) return
        const sig = `${node.id}|${key}|${reason}`
        if (!issueSeen.has(sig)) { issueSeen.add(sig); issueCount++ }
        if (reason === 'unassigned' && !entry.unassignedChapters.some(c => c.id === node.id)) {
          entry.unassignedChapters.push({ id: node.id, title: title || '' })
        }
      }
      const pushOccurrence = (entry, occ, node, nums) => {
        seq++
        occ.seq = seq
        entry.occurrences.push(occ)
        if (!entry.firstOccurrence) entry.firstOccurrence = occ
        if (!entry.firstSeq) entry.firstSeq = seq
        let ch = entry.chapters.find(c => c.id === node.id)
        if (!ch) {
          const numNow = nums.get(node.id) || {}
          ch = { id: node.id, title: occ.chapterTitle, number: numNow.number || '', count: 0, bodyCount: 0, commentCount: 0 }
          entry.chapters.push(ch)
        }
        ch.count++
        if (occ.kind === 'body') ch.bodyCount++
        else ch.commentCount++
      }

      for (const x of flat) {
        const node = x.node
        const title = nodeTitle(node, x.depth) || tr('lib.material.untitledSection')
        const number = nums.get(node.id)?.number || ''
        const draft = String(node.draft || '')
        const re = /\[\[cite:([^\]]+)\]\]/g
        let m
        while ((m = re.exec(draft))) {
          const keys = []
          for (const key of splitCiteKeys(m[1])) if (key && !keys.includes(key)) keys.push(key)
          if (!keys.length) continue
          totalBodyMarks++
          markerSeq++
          const snippet = bodyCiteSnippet(draft, m.index, m[0].length)
          const assignedKeys = expandCitationKeys(node.refKeys)
          for (const key of keys) {
            const entry = ensure(key, node, title)
            const chapterSig = `${node.id}|${key}`
            const chapterOrdinal = chapterKeyCounts.get(chapterSig) || 0
            chapterKeyCounts.set(chapterSig, chapterOrdinal + 1)
            const occ = {
              kind: 'body', key, chapterId: node.id, chapterTitle: title, chapterNumber: number,
              chapterOrdinal, markerSeq, snippet, groupKeys: keys.length > 1 ? keys.slice() : [],
            }
            pushOccurrence(entry, occ, node, nums)
            entry.bodyCount++
            totalBodyOccurrences++
            const limited = assignedKeys.length > 0
            const reason = !entry.ref ? 'missing' : (limited && !assignedKeys.includes(key) ? 'unassigned' : '')
            flagIssue(node, key, entry, reason, title)
          }
        }
        const comments = Array.isArray(node.comments) ? node.comments : []
        for (const c of comments) {
          const keys = commentCitationKeysOf(c)
          if (!keys.length) continue
          totalCommentMarks++
          const snippet = bodyCiteNoteSnippet(c)
          for (const key of keys) {
            const entry = ensure(key, node, title)
            const occ = {
              kind: 'comment', key, chapterId: node.id, chapterTitle: title, chapterNumber: number,
              commentId: c.id || '', commentMarker: c.marker || '', snippet, groupKeys: [],
            }
            pushOccurrence(entry, occ, node, nums)
            entry.commentCount++
            totalCommentOccurrences++
            flagIssue(node, key, entry, !entry.ref ? 'missing' : '', title)
          }
        }
      }
      order.forEach((key, i) => { const e = map.get(key); if (e) e.refNo = i + 1 })
      const entries = Array.from(map.values())
      const rank = e => e.missing ? 0 : e.unassignedChapters.length ? 1 : 2
      entries.sort((a, b) => rank(a) - rank(b) || a.refNo - b.refNo)
      return {
        entries, totalRefs: entries.length,
        totalOccurrences: totalBodyOccurrences + totalCommentOccurrences,
        totalBodyOccurrences, totalCommentOccurrences, totalBodyMarks, totalCommentMarks, issueCount,
      }
    }

    /** 全稿右栏「引用」页：需处理（文献池缺失 / 章节未分配）置顶 + 其余参考文献清单；点条目定位首次引用，展开查看每一处出现位置。 */
    function bodyCiteEntryMatches(e, q) {
      const ref = e.ref || {}
      const authors = (ref.creators || []).map(c => [c.lastName, c.firstName, c.name].filter(Boolean).join(' ')).join(' ')
      return paneSearchMatches([
        ref.title, ref.shortTitle, authors, ref.publication, ref.publisher,
        ref.date, ref.year, e.key,
        (e.chapters || []).map(c => `${c.number || ''} ${c.title || ''}`).join(' '),
      ], q)
    }

    /** 引用页签的悬停说明：总篇数 / 正文与注释引用处数 / 需处理数 + 排序口径（可见工具行不再重复计数）。 */
    function bodyCiteSummaryTitle(model) {
      const m = model || { totalRefs: 0, totalBodyMarks: 0, totalCommentMarks: 0, issueCount: 0 }
      const statsText = tr('editor.referencesCitedManuscriptBodyNotes', { refs: m.totalRefs, body: m.totalBodyMarks, comments: m.totalCommentMarks, issues: m.issueCount })
      const apa = S.data.project && S.data.project.citationStyle === 'apa'
      const hintText = apa
        ? tr('editor.itemsResolveMissingLibrarySection')
        : tr('editor.itemsResolveMissingLibrarySection2')
      return statsText + (isEnglish() ? '. ' : '。') + hintText
    }

    /** 引用搜索行右侧的操作节点：需处理警示徽标（可点去规范检查）+「+ 添加引用」。 */
    function bodyCiteActionNodes(model) {
      const out = []
      if (model.issueCount > 0) {
        out.push(paneActWarn({
          className: 'wd-cite-sum-warn', text: `⚠${model.issueCount}`,
          title: tr('editor.citationIssueSReviewClick', { n: model.issueCount }),
          onClick: () => openProjectOverview('checks'),
        }))
      }
      out.push(paneActionBtn({
        label: tr('editor.addCitation'), icon: 'plus', className: 'wd-cite-add',
        title: tr('editor.insertCitationCurrentBodyCaret'),
        disabled: projectIsArchived(),
        onClick: () => { if (!projectIsArchived()) openCitePickerAtCaret() },
      }))
      return out
    }

    function buildBodyCitationsBody(modelArg, opts = {}) {
      const model = modelArg || buildBodyCitationsModel()
      const q = String(opts.query || '').trim()
      const entries = q ? model.entries.filter(e => bodyCiteEntryMatches(e, q)) : model.entries
      if (!model.entries.length) {
        return [emptyState({
          compact: true, icon: 'book', title: tr('editor.noReferencesCitedManuscriptYet'),
          hint: tr('editor.typeBodyPickReferenceCitations'),
          action: paneActionBtn({
            label: tr('editor.addCitation'), icon: 'plus', className: 'wd-cite-add',
            title: tr('editor.insertCitationCurrentBodyCaret'),
            disabled: projectIsArchived(),
            onClick: () => { if (!projectIsArchived()) openCitePickerAtCaret() },
          }),
        })]
      }
      if (q && !entries.length) return [paneSearchEmptyBlock(tr('editor.references2'), q, opts.onClearSearch)]
      const jumpFirst = e => {
        const first = e.firstOccurrence
        if (!first) return
        if (first.kind === 'body') bodyJumpToCiteIssue({ chapterId: first.chapterId, key: e.key, ordinal: first.chapterOrdinal })
        else locateComment(first.chapterId, first.commentId)
      }
      const needRows = []
      const restRows = []
      entries.forEach(e => {
        const ref = e.ref || {}
        const authors = e.missing ? tr('editor.notReferencePool') : refAuthorsLine(ref)
        const meta = e.missing
          ? tr('editor.citeKeyMeta', { key: e.key, authors })
          : `${authors}${ref.publication ? ' · ' + ref.publication : ''}`
        const chaps = e.chapters.map(c => `${c.number ? c.number + ' ' : ''}${c.title}`).join(tr('lib.ref.listSep'))
        const total = e.occurrences.length
        const countText = e.bodyCount && e.commentCount
          ? tr('editor.countBodyAndNote', { body: e.bodyCount, note: e.commentCount })
          : e.commentCount ? tr('editor.countNoteOnly', { n: e.commentCount }) : tr('editor.matches', { bodyCount: (e.bodyCount) })
        const need = e.missing || e.unassignedChapters.length > 0
        const open = S.transient.bodyCiteOpen === e.key
        const rowClass = 'wd-cite-row' + (e.missing ? ' is-missing' : e.unassignedChapters.length ? ' is-unassigned' : '')
        const occList = open ? h('div', { class: 'wd-cite-occs' }, e.occurrences.map(occ => {
          const chap = `${occ.chapterNumber ? occ.chapterNumber + ' ' : ''}${occ.chapterTitle}`
          const isNote = occ.kind === 'comment'
          const groupN = occ.groupKeys && occ.groupKeys.length > 1 ? occ.groupKeys.length : 0
          const headRow = h('span', { class: 'wd-cite-occ-head' },
            h('span', { class: 'wd-cite-occ-chap' }, chap),
            h('span', { class: 'wd-cite-occ-tag' + (isNote ? ' is-note' : '') }, (isNote ? (occ.commentMarker ? tr('editor.noteTagWithMarker', { m: occ.commentMarker }) : tr('editor.noteTagShort')) : tr('editor.body2'))),
            groupN ? h('span', {
              class: 'wd-cite-occ-tag is-group',
              title: tr('editor.groupCiteWithTip', { keys: occ.groupKeys.filter(k => k !== e.key).join(tr('lib.ref.listSep')) }),
            }, tr('editor.groupCiteN', { n: groupN })) : null,
            h('span', { class: 'wd-cite-occ-go' }, ic('right', 10)),
          )
          const quote = isNote
            ? h('span', { class: 'wd-cite-occ-quote' }, occ.snippet.text || tr('editor.noteContentIsEmpty'))
            : h('span', { class: 'wd-cite-occ-quote' },
              occ.snippet.before ? occ.snippet.before + ' ' : '',
              h('span', { class: 'wd-cite-occ-hit' }, tr('lib.material.citations')),
              occ.snippet.after ? ' ' + occ.snippet.after : '',
            )
          const onClick = () => {
            if (isNote) { locateComment(occ.chapterId, occ.commentId); return }
            bodyJumpToCiteIssue({ chapterId: occ.chapterId, key: e.key, ordinal: occ.chapterOrdinal })
          }
          return h('button', {
            class: 'wd-cite-occ', type: 'button',
            dataset: { citeKey: e.key, citeOccKind: occ.kind, citeCommentId: occ.commentId || '' },
            title: isNote ? tr('editor.openThisNote') : tr('editor.jumpThisCitationSelectIt'),
            onClick,
          },
            headRow,
            quote,
          )
        })) : null
        const rowNode = h('div', {
          class: 'wd-cite-item wd-rp-card' + (e.missing ? ' is-missing' : e.unassignedChapters.length ? ' is-unassigned' : '') + (open ? ' is-open' : ''),
          dataset: { citeKey: e.key },
        },
          h('button', {
            class: rowClass,
            type: 'button', dataset: { citeKey: e.key, citeIndex: String(e.refNo) },
            title: (tr('editor.jumpFirstCitation', { firstChapterTitle: (e.firstChapterTitle || tr('nav.stepChapter')) })),
            onClick: () => jumpFirst(e),
          },
            h('span', { class: 'wd-cite-no' }, String(e.refNo)),
            h('span', { class: 'wd-cite-main' },
              h('span', { class: 'wd-cite-titleline' },
                h('span', { class: 'wd-cite-title' }, (paneSearchMarkChildren(e.missing ? tr('editor.unlistedRefTitle', { key: e.key }) : (ref.title || e.key), q))),
                e.missing ? h('span', { class: 'wd-cite-badge is-missing' }, tr('editor.missingReference')) : null,
                e.unassignedChapters.length ? h('span', { class: 'wd-cite-badge is-unassigned', title: tr('editor.excludedSectionScope') }, (tr('editor.unassigned', { v: (e.unassignedChapters.length) }))) : null,
                e.commentCount ? h('span', { class: 'wd-cite-badge is-note', title: tr('editor.alsoCitedNotes') }, tr('editor.notesCountBadge', { n: e.commentCount })) : null,
              ),
              h('span', { class: 'wd-cite-meta' }, paneSearchMarkChildren(meta, q)),
              h('span', { class: 'wd-cite-chapters' },
                h('span', { class: 'wd-cite-chapnames' }, paneSearchMarkChildren(chaps, q)),
                h('span', { class: 'wd-cite-count' }, countText),
              ),
            ),
            h('span', { class: 'wd-cite-go' + (need ? ' is-need' : '') }, ic('right', 11)),
          ),
          h('button', {
            class: 'wd-cite-toggle', type: 'button',
            'aria-expanded': open ? 'true' : 'false',
            dataset: { citeToggle: e.key },
            title: (open ? (tr('editor.hideOccurrences')) : (tr('editor.showAllOccurrencesThisReference', { total: (total) }))),
            onClick: () => {
              S.transient.bodyCiteOpen = open ? '' : e.key
              if (rootEl && rootEl.querySelector('[data-region="body-checks"]')) refreshRegion('body-checks')
              else render()
            },
          },
            h('span', { class: 'wd-cite-caret' }, ic('right', 10)),
            h('span', { class: 'wd-cite-toggle-label' }, (open ? (tr('editor.hideOccurrences')) : (tr('editor.showAllOccurrences', { total: (total) })))),
          ),
          occList,
        )
        ;(need ? needRows : restRows).push(rowNode)
      })
      if (q) {
        return [h('div', {
          class: 'wd-cite-list wd-cite-search-list',
          title: tr('editor.searchMatched', { q, shown: entries.length, total: model.totalRefs }),
        }, ...needRows, ...restRows)]
      }
      const out = []
      if (needRows.length) {
        out.push(h('div', { class: 'wd-cite-group' },
          h('span', { class: 'wd-cite-group-t' }, tr('editor.resolve', { n: model.issueCount })),
          h('span', { class: 'grow' }),
          h('button', {
            class: 'wd-linkbtn wd-cite-grouplink', type: 'button',
            title: tr('editor.openOverviewChecksResolveMissing'),
            onClick: () => { try { openProjectOverview('checks') } catch { /* ignore */ } },
          }, tr('editor.openChecks')),
        ))
        out.push(h('div', { class: 'wd-cite-list wd-cite-list-need' }, needRows))
        if (restRows.length) out.push(h('div', { class: 'wd-cite-group' }, h('span', { class: 'wd-cite-group-t' }, tr('editor.otherReferences', { n: restRows.length }))))
        if (restRows.length) out.push(h('div', { class: 'wd-cite-list' }, restRows))
      } else {
        out.push(h('div', { class: 'wd-cite-group' }, h('span', { class: 'wd-cite-group-t' }, tr('editor.references', { n: restRows.length }))))
        out.push(h('div', { class: 'wd-cite-list' }, restRows))
      }
      return out
    }