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
        const title = nodeTitle(node, x.depth) || '未命名章节'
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
      const statsText = tr('全稿共引 {refs} 篇 · 正文 {body} 处 · 注释 {comments} 处 · {issues} 处需处理', { refs: m.totalRefs, body: m.totalBodyMarks, comments: m.totalCommentMarks, issues: m.issueCount })
      const apa = S.data.project && S.data.project.citationStyle === 'apa'
      const hintText = apa
        ? tr('需处理项（文献池缺失 / 章节未分配）置顶，其余按全稿首次引用顺序排列（含正文与注释）；APA 导出参考文献由 CSL 按作者—年份排序。点条目跳到首次引用，点「展开全部」查看每一处。')
        : tr('需处理项（文献池缺失 / 章节未分配）置顶，其余按全稿首次引用顺序排列（含正文与注释），序号与 GB/T 7714 参考文献编号一致。点条目跳到首次引用，点「展开全部」查看每一处。')
      return statsText + '。' + hintText
    }

    /** 引用搜索行右侧的操作节点：需处理警示徽标（可点去规范检查）+「+ 添加引用」。 */
    function bodyCiteActionNodes(model) {
      const out = []
      if (model.issueCount > 0) {
        out.push(paneActWarn({
          className: 'wd-cite-sum-warn', text: `⚠${model.issueCount}`,
          title: tr('{n} 处引用需处理，点击查看项目规范检查', { n: model.issueCount }),
          onClick: () => openProjectOverview('checks'),
        }))
      }
      out.push(paneActionBtn({
        label: '添加引用', icon: 'plus', className: 'wd-cite-add',
        title: tr('在正文当前光标处插入文献引用（也可在正文输入 [[ 或按 ⇧⌘K）'),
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
          compact: true, icon: 'book', title: tr('全稿还没有引用文献'),
          hint: tr('在正文输入 [[ 或 @ 选择要引用的文献，正文或注释中的引用都会自动列在这里。'),
          action: paneActionBtn({
            label: '添加引用', icon: 'plus', className: 'wd-cite-add',
            title: tr('在正文当前光标处插入文献引用（也可在正文输入 [[ 或按 ⇧⌘K）'),
            disabled: projectIsArchived(),
            onClick: () => { if (!projectIsArchived()) openCitePickerAtCaret() },
          }),
        })]
      }
      if (q && !entries.length) return [paneSearchEmptyBlock('引用文献', q, opts.onClearSearch)]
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
        const authors = e.missing ? '未收录到文献池' : refAuthorsLine(ref)
        const meta = e.missing
          ? `引用键 ${e.key} · ${authors}`
          : `${authors}${ref.publication ? ' · ' + ref.publication : ''}`
        const chaps = e.chapters.map(c => `${c.number ? c.number + ' ' : ''}${c.title}`).join('、')
        const total = e.occurrences.length
        const countText = e.bodyCount && e.commentCount
          ? `正文 ${e.bodyCount} · 注释 ${e.commentCount}`
          : e.commentCount ? `注释 ${e.commentCount} 处` : `共 ${e.bodyCount} 处`
        const need = e.missing || e.unassignedChapters.length > 0
        const open = S.transient.bodyCiteOpen === e.key
        const rowClass = 'wd-cite-row' + (e.missing ? ' is-missing' : e.unassignedChapters.length ? ' is-unassigned' : '')
        const occList = open ? h('div', { class: 'wd-cite-occs' }, e.occurrences.map(occ => {
          const chap = `${occ.chapterNumber ? occ.chapterNumber + ' ' : ''}${occ.chapterTitle}`
          const isNote = occ.kind === 'comment'
          const groupN = occ.groupKeys && occ.groupKeys.length > 1 ? occ.groupKeys.length : 0
          const headRow = h('span', { class: 'wd-cite-occ-head' },
            h('span', { class: 'wd-cite-occ-chap' }, chap),
            h('span', { class: 'wd-cite-occ-tag' + (isNote ? ' is-note' : '') }, isNote ? `注释${occ.commentMarker ? ' ' + occ.commentMarker : ''}` : '正文'),
            groupN ? h('span', {
              class: 'wd-cite-occ-tag is-group',
              title: `与 ${occ.groupKeys.filter(k => k !== e.key).join('、')} 在同一处引用`,
            }, `合引 ${groupN} 篇`) : null,
            h('span', { class: 'wd-cite-occ-go' }, ic('right', 10)),
          )
          const quote = isNote
            ? h('span', { class: 'wd-cite-occ-quote' }, occ.snippet.text || '（注释内容为空）')
            : h('span', { class: 'wd-cite-occ-quote' },
              occ.snippet.before ? occ.snippet.before + ' ' : '',
              h('span', { class: 'wd-cite-occ-hit' }, '引用'),
              occ.snippet.after ? ' ' + occ.snippet.after : '',
            )
          const onClick = () => {
            if (isNote) { locateComment(occ.chapterId, occ.commentId); return }
            bodyJumpToCiteIssue({ chapterId: occ.chapterId, key: e.key, ordinal: occ.chapterOrdinal })
          }
          return h('button', {
            class: 'wd-cite-occ', type: 'button',
            dataset: { citeKey: e.key, citeOccKind: occ.kind, citeCommentId: occ.commentId || '' },
            title: isNote ? '打开这条注释' : '跳到这一处引用并选中',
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
            title: `跳到首次引用位置（${e.firstChapterTitle || '章节'}）`,
            onClick: () => jumpFirst(e),
          },
            h('span', { class: 'wd-cite-no' }, String(e.refNo)),
            h('span', { class: 'wd-cite-main' },
              h('span', { class: 'wd-cite-titleline' },
                h('span', { class: 'wd-cite-title' }, paneSearchMarkChildren(e.missing ? `未收录文献：${e.key}` : (ref.title || e.key), q)),
                e.missing ? h('span', { class: 'wd-cite-badge is-missing' }, '文献池缺失') : null,
                e.unassignedChapters.length ? h('span', { class: 'wd-cite-badge is-unassigned', title: '这些章节限定了可引文献，但未把这篇加入范围' }, `${e.unassignedChapters.length} 节未分配`) : null,
                e.commentCount ? h('span', { class: 'wd-cite-badge is-note', title: '该文献在注释中也被引用' }, `注释 ${e.commentCount}`) : null,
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
            title: open ? '收起出现位置' : `展开这篇文献的全部 ${total} 处出现位置`,
            onClick: () => {
              S.transient.bodyCiteOpen = open ? '' : e.key
              if (rootEl && rootEl.querySelector('[data-region="body-checks"]')) refreshRegion('body-checks')
              else render()
            },
          },
            h('span', { class: 'wd-cite-caret' }, ic('right', 10)),
            h('span', { class: 'wd-cite-toggle-label' }, open ? '收起出现位置' : `展开全部 ${total} 处`),
          ),
          occList,
        )
        ;(need ? needRows : restRows).push(rowNode)
      })
      if (q) {
        return [h('div', {
          class: 'wd-cite-list wd-cite-search-list',
          title: tr('搜索「{q}」：命中 {shown} / {total} 篇', { q, shown: entries.length, total: model.totalRefs }),
        }, ...needRows, ...restRows)]
      }
      const out = []
      if (needRows.length) {
        out.push(h('div', { class: 'wd-cite-group' },
          h('span', { class: 'wd-cite-group-t' }, tr('需处理 · {n} 处', { n: model.issueCount })),
          h('span', { class: 'grow' }),
          h('button', {
            class: 'wd-linkbtn wd-cite-grouplink', type: 'button',
            title: tr('打开项目总览「规范检查」，统一处理缺失文献与章节未分配的引用'),
            onClick: () => { try { openProjectOverview('checks') } catch { /* ignore */ } },
          }, tr('去总览处理')),
        ))
        out.push(h('div', { class: 'wd-cite-list wd-cite-list-need' }, needRows))
        if (restRows.length) out.push(h('div', { class: 'wd-cite-group' }, h('span', { class: 'wd-cite-group-t' }, tr('其余参考文献 · {n} 篇', { n: restRows.length }))))
        if (restRows.length) out.push(h('div', { class: 'wd-cite-list' }, restRows))
      } else {
        out.push(h('div', { class: 'wd-cite-group' }, h('span', { class: 'wd-cite-group-t' }, tr('参考文献 · {n} 篇', { n: restRows.length }))))
        out.push(h('div', { class: 'wd-cite-list' }, restRows))
      }
      return out
    }