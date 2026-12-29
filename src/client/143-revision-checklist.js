/* ───────────────────────── P0-3 修订清单（④ 全稿检查页顶部 + 全量弹窗） ─────────────────────────
     * 把规范检查 / 本机文字体检 / 引用检查的当前问题汇总成一张项目级清单：
     *   - 每条问题有 未处理 / 已忽略 / 已解决 三态，状态写进项目 review-list.json（跨会话持久化）；
     *   - 按规则 id + 章节 id + 规范化引文生成稳定指纹，正文变化导致定位失效的旧记录显示「原文已变，待复核」；
     *   - 顶部显示剩余计数，可按章节 / 类别 / 严重度 / 状态筛选，只看未处理；大项目分页渲染。 */

    const REVISION_SOURCE_ORDER = { 'text-lint': 0, academic: 1, citation: 2 }
    const REVISION_STATUS_RANK = { stale: 0, pending: 1, ignored: 2, resolved: 3 }
    const REVISION_SEVERITY_RANK = { block: 0, warn: 1, info: 2 }
    const REVISION_PAGE_SIZE = 40

    function revisionChapterIndex() {
      const order = new Map()
      const titles = new Map()
      let i = 0
      const walk = nodes => {
        for (const n of (Array.isArray(nodes) ? nodes : [])) {
          if (!n || !n.id) continue
          order.set(n.id, i++)
          titles.set(n.id, n.title || tr('lib.material.untitledSection'))
          walk(n.children)
        }
      }
      walk(S.data.outline)
      return { order, titles }
    }

    function revisionChecklistAcademicItem(it) {
      const rec = revisionRecordOfAcademic(it)
      return { ...rec, stale: false, live: true, status: rec.status, sourceLabel: tr('review.sourceAcademic'), displayQuote: String(it.location || it.chapterTitle || ''), issue: it }
    }

    function revisionChecklistLintItem(it) {
      const rec = revisionRecordOfLint(it)
      return { ...rec, stale: false, live: true, status: rec.status, sourceLabel: tr('review.sourceTextLint'), displayQuote: String(it.quote || it.match || ''), issue: it }
    }

    function revisionChecklistCitationItem(it) {
      const rec = revisionRecordOfCitation(it)
      return { ...rec, stale: false, live: true, status: rec.status, sourceLabel: tr('review.sourceCitation'), displayQuote: '', issue: it }
    }

    function revisionChecklistBuild() {
      if (!S.data.project) return { items: [], counts: { pending: 0, ignored: 0, resolved: 0, stale: 0, remaining: 0 }, lintLoading: false, missingLint: true }
      const items = []
      const liveFps = new Set()
      const pushLive = item => {
        if (!item || !item.fingerprint || liveFps.has(item.fingerprint)) return
        liveFps.add(item.fingerprint)
        items.push(item)
      }
      let acRes = null
      try { acRes = runClientAcademicChecks(null, { includeHandled: true }) } catch { acRes = null }
      for (const it of (acRes && acRes.allIssues) || []) {
        if (it.ruleId === 'language.textlint') continue // 体检明细已逐条列出，避免「还有 N 处」这种动态摘要重复成幽灵条目
        pushLive(revisionChecklistAcademicItem(it))
      }
      const lintRaw = textLintRawResult()
      for (const it of (lintRaw && lintRaw.issues) || []) pushLive(revisionChecklistLintItem(it))
      try {
        const cite = clientIssues(null, { includeHandled: true })
        for (const it of (cite && cite.items) || []) pushLive(revisionChecklistCitationItem(it))
      } catch { /* 引用检查失败不影响其他来源 */ }

      // 已持久化、但当前检查结果里找不到的旧记录：保留并标成「原文已变，待复核」，不能静默消失
      for (const rec of revisionStoredRecords()) {
        if (!rec || !isValidRevisionFingerprint(rec.fingerprint) || liveFps.has(rec.fingerprint)) continue
        items.push({
          ...rec,
          stale: true,
          live: false,
          status: rec.status === 'resolved' ? 'resolved' : 'ignored',
          sourceLabel: rec.source === 'text-lint' ? tr('review.sourceTextLint') : rec.source === 'citation' ? tr('review.sourceCitation') : tr('review.sourceAcademic'),
          displayQuote: rec.quote || '',
          issue: null,
        })
      }

      const { order } = revisionChapterIndex()
      items.sort((a, b) => {
        const ra = REVISION_STATUS_RANK[a.stale ? 'stale' : (a.status || 'pending')]
        const rb = REVISION_STATUS_RANK[b.stale ? 'stale' : (b.status || 'pending')]
        if (ra !== rb) return ra - rb
        const sa = REVISION_SEVERITY_RANK[a.severity] ?? 9
        const sb = REVISION_SEVERITY_RANK[b.severity] ?? 9
        if (sa !== sb) return sa - sb
        const ca = order.has(a.chapterId) ? order.get(a.chapterId) : 9999
        const cb = order.has(b.chapterId) ? order.get(b.chapterId) : 9999
        if (ca !== cb) return ca - cb
        const soa = REVISION_SOURCE_ORDER[a.source] ?? 9
        const sob = REVISION_SOURCE_ORDER[b.source] ?? 9
        if (soa !== sob) return soa - sob
        return String(a.title || '').localeCompare(String(b.title || ''))
      })
      const counts = { pending: 0, ignored: 0, resolved: 0, stale: 0, remaining: 0 }
      for (const it of items) {
        if (it.stale) counts.stale++
        else if (it.status === 'ignored') counts.ignored++
        else if (it.status === 'resolved') counts.resolved++
        else counts.pending++
      }
      counts.remaining = counts.pending + counts.stale
      const st = textLintCurrent()
      return { items, counts, lintLoading: !!(st && st.loading), missingLint: !lintRaw }
    }

    function revisionChecklistActiveItems(built) {
      return (built && built.items ? built.items : []).filter(it => it.stale || it.status === 'pending')
    }

    function revisionJumpChapter(cid) {
      if (!cid) return false
      checksOpenChapter(cid)
      return true
    }

    function revisionItemLocate(it) {
      if (!it) return
      if (it.stale) {
        if (!revisionJumpChapter(it.chapterId)) { dismissChecksUi(); toast(tr('review.sectionThisRecordNoLonger')) }
        return
      }
      if (it.source === 'text-lint' && it.issue) { try { jumpToTextLintIssue(it.issue) } catch { /* ignore */ } return }
      if (it.source === 'citation' && it.issue) {
        try { gotoCiteIssueFix(it.issue) } catch { /* ignore */ }
        return
      }
      if (it.source === 'academic' && it.issue) {
        const issue = it.issue
        if (issue.action === 'locate' && issue.chapterId) {
          revisionJumpChapter(issue.chapterId)
          return
        }
        try {
          const act = acIssueAction(issue, { onModalClose: () => { try { dismissChecksUi() } catch { /* ignore */ } } })
          if (act) { dismissChecksUi(); act(); return }
          openAcademicIssueDetail(issue)
        } catch { /* ignore */ }
        return
      }
      if (!revisionJumpChapter(it.chapterId)) toast(tr('review.thisRecordHasNoLocatable'))
    }

    function revisionStatusSelect(it, opts = {}) {
      const cur = it.status || 'pending'
      const sel = h('select', {
        class: 'wd-rev-status-sel is-' + cur, 'aria-label': tr('review.revisionStatus'),
        dataset: { revStatusSelect: '1', fingerprint: it.fingerprint },
      },
        h('option', { value: 'pending' }, tr('review.open')),
        h('option', { value: 'ignored' }, tr('review.ignored')),
        h('option', { value: 'resolved' }, tr('review.resolved')),
      )
      sel.value = cur
      sel.addEventListener('click', e => { if (e && e.stopPropagation) e.stopPropagation() })
      sel.addEventListener('change', e => {
        if (e && e.stopPropagation) e.stopPropagation()
        const next = sel.value
        sel.disabled = true
        revisionSetItemStatus(it, next, {
          onChanged: () => {
            if (opts.onChanged) opts.onChanged()
            refreshChecksSurface()
            try { refreshInlineLintMarksForEditors() } catch { /* ignore */ }
          },
        }).then(ok => { if (!ok) { sel.disabled = false; sel.value = cur } })
      })
      return sel
    }

    function revisionStaleRemoveBtn(it, opts = {}) {
      const b = h('button', {
        type: 'button', class: 'wd-linkbtn wd-rev-remove', title: tr('review.verifiedSourceChangesRemovedThis'),
        onClick: e => {
          if (e && e.stopPropagation) e.stopPropagation()
          b.disabled = true
          revisionSetItemStatus(it, 'pending', {
            onChanged: () => {
              if (opts.onChanged) opts.onChanged()
              refreshChecksSurface()
            },
          }).then(ok => { if (!ok) b.disabled = false })
        },
      }, tr('review.removeList'))
      return b
    }

    function revisionSevBadge(sev) {
      const label = sev === 'block' ? tr('review.sevBlock') : sev === 'warn' ? tr('review.sevWarn') : tr('review.hint')
      return h('span', { class: 'wd-rev-sev is-' + (sev || 'info'), title: label, 'aria-label': label }, sev === 'block' ? '!' : sev === 'warn' ? '▲' : 'i')
    }

    function revisionCategoryDisplayLabel(it) {
      const cat = String((it && it.category) || '')
      if (cat.indexOf('academic.') === 0) {
        const group = cat.slice(9)
        const labels = { structure: tr('review.groupStructure'), citations: tr('review.groupCitations'), format: tr('review.groupFormat'), language: tr('review.groupLanguage'), submission: tr('review.groupSubmission') }
        return labels[group] || (it.categoryLabel || '')
      }
      if (cat.indexOf('lint.') === 0) {
        const sub = cat.slice(5)
        return sub === 'terminology' ? tr('review.catTerminology') : sub === 'punctuation' ? tr('review.catPunctuation') : sub === 'typo' ? tr('review.catTypo') : tr('review.textLint')
      }
      if (cat === 'citation') return tr('review.sourceCitation')
      return (it && it.categoryLabel) || ''
    }

    function revisionChecklistRow(it, opts = {}) {
      const compact = !!opts.compact
      const metaParts = [it.sourceLabel || '', it.chapterTitle || '', revisionCategoryDisplayLabel(it)].filter(Boolean)
      const main = h('button', {
        type: 'button', class: 'wd-rev-main',
        dataset: { revLocate: '1', fingerprint: it.fingerprint },
        title: it.stale ? tr('review.sourceChangedOriginalLocationIs') : tr('review.locateSectionContainingThisIssue'),
        onClick: e => { if (e && e.stopPropagation) e.stopPropagation(); revisionItemLocate(it) },
      },
        h('span', { class: 'wd-rev-title' }, it.title || tr('review.checkNotice')),
        metaParts.length ? h('span', { class: 'wd-rev-meta' }, metaParts.join(' · ')) : null,
        !compact && it.detail ? h('span', { class: 'wd-rev-detail' }, it.detail) : null,
        !compact && it.displayQuote ? h('span', { class: 'wd-rev-quote' }, (it.stale ? (tr('review.original', { v: (String(it.displayQuote).slice(0, 120)) })) : String(it.displayQuote).slice(0, 120))) : null,
      )
      const right = it.stale
        ? h('div', { class: 'wd-rev-right' },
            h('span', { class: 'wd-rev-stale-tag', title: tr('review.changesBodyInvalidatedOriginalLocation') }, tr('review.textChangedReview')),
            revisionStaleRemoveBtn(it, opts))
        : h('div', { class: 'wd-rev-right' }, revisionStatusSelect(it, opts))
      return h('div', {
        class: 'wd-rev-row' + (it.stale ? ' is-stale' : '') + (compact ? ' is-compact' : ''),
        dataset: { revRow: '1', revFingerprint: it.fingerprint, revSource: it.source || '', revStatus: it.stale ? 'stale' : (it.status || 'pending'), revSeverity: it.severity || 'info', revCategory: it.category || '' },
      }, revisionSevBadge(it.severity), main, right)
    }

    /** ④ 全稿检查页顶部：修订清单（N）视图。 */
    function renderRevisionChecklistBlock() {
      if (!S.data.project) return null
      try { ensureTextLintLoaded() } catch { /* ignore */ }
      const built = revisionChecklistBuild()
      const { items, counts } = built
      const active = revisionChecklistActiveItems(built)
      const head = h('div', { class: 'wd-side-section-h wd-rev-head' },
        ic('check', 12),
        h('span', null, tr('review.revisionList')),
        h('span', { class: 'wd-side-count' + (counts.remaining ? ' is-warn' : ''), title: tr('review.unhandledSourceChangedNeedsReview') }, String(counts.remaining)),
        h('span', { class: 'grow' }),
        h('button', { class: 'wd-linkbtn', type: 'button', title: tr('review.openRevisionListFilterSection'), onClick: () => openRevisionChecklistModal() }, tr('review.viewAll')),
      )
      const summaryLine = tr('review.pendingRecheckIgnoredResolved', { pending: (counts.pending), stale: (counts.stale), ignored: (counts.ignored), resolved: (counts.resolved) })
      const kids = [head, h('div', { class: 'wd-rev-summary', title: tr('review.itemsNeedingReviewStayRemaining') }, summaryLine)]
      if (built.lintLoading && built.missingLint) kids.push(h('div', { class: 'wd-lint-hint' }, tr('review.completingLocalTextLint')))
      if (!active.length) {
        kids.push(h('div', { class: 'wd-side-ok' }, ic('check', 12), h('span', null, items.length ? tr('review.noPendingRevisionsIgnoredResolved') : tr('review.noRevisionsHandleCurrentCheck'))))
      } else {
        const top = active.slice(0, 4)
        kids.push(h('div', { class: 'wd-rev-list' }, top.map(it => revisionChecklistRow(it, { compact: true, onChanged: () => { /* 由 statusSelect 内部统一刷新 */ } }))))
        if (active.length > top.length) {
          kids.push(h('div', { class: 'wd-rev-more' },
            h('button', { class: 'wd-linkbtn', type: 'button', onClick: () => openRevisionChecklistModal() }, tr('review.viewAllCount', { n: active.length })),
            h('span', { class: 'wd-rev-more-hint' }, tr('review.summaryIgnoredResolved', { ignored: counts.ignored, resolved: counts.resolved })),
          ))
        }
      }
      return h('div', { class: 'wd-side-section wd-rev-block', dataset: { region: 'revision-checklist' }, 'data-region': 'revision-checklist' }, kids)
    }

    function revisionFilterOptions(items) {
      const chapters = new Map()
      const categories = new Map()
      const severities = new Map()
      const { order, titles } = revisionChapterIndex()
      for (const it of items) {
        const cid = it.chapterId || ''
        if (!chapters.has(cid)) chapters.set(cid, it.chapterTitle || titles.get(cid) || (cid ? cid : tr('review.wholeBookProjectLevel')))
        if (it.category) categories.set(it.category, revisionCategoryDisplayLabel(it))
        if (it.severity) severities.set(it.severity, it.severity === 'block' ? tr('review.sevBlock') : it.severity === 'warn' ? tr('review.sevWarn') : tr('review.hint'))
      }
      const byOrder = entries => entries.sort((a, b) => {
        const ao = order.has(a[0]) ? order.get(a[0]) : (a[0] ? 9998 : 9999)
        const bo = order.has(b[0]) ? order.get(b[0]) : (b[0] ? 9998 : 9999)
        return ao - bo
      })
      return {
        chapters: byOrder(Array.from(chapters.entries())),
        categories: Array.from(categories.entries()).sort((a, b) => String(a[1]).localeCompare(String(b[1]))),
        severities: Array.from(severities.entries()),
      }
    }

    function openRevisionChecklistModal() {
      if (!S.data.project) return
      const filters = { chapterId: '', category: '', severity: '', status: 'all', onlyPending: false, page: 1 }
      const box = h('div', { class: 'wd-rev-modal' })
      const paint = () => {
        const built = revisionChecklistBuild()
        const all = built.items
        const counts = built.counts
        const opts = revisionFilterOptions(all)
        let list = all.filter(it => {
          if (filters.chapterId && String(it.chapterId || '') !== filters.chapterId) return false
          if (filters.category && String(it.category || '') !== filters.category) return false
          if (filters.severity && String(it.severity || '') !== filters.severity) return false
          if (filters.onlyPending) return it.stale || it.status === 'pending'
          if (filters.status === 'stale') return it.stale
          if (filters.status !== 'all') return !it.stale && (it.status || 'pending') === filters.status
          return true
        })
        const pages = Math.max(1, Math.ceil(list.length / REVISION_PAGE_SIZE))
        filters.page = Math.min(Math.max(1, filters.page), pages)
        const pageItems = list.slice((filters.page - 1) * REVISION_PAGE_SIZE, filters.page * REVISION_PAGE_SIZE)
        const select = (label, value, entries, onChange) => {
          const s = h('select', { class: 'wd-input wd-rev-filter-sel', 'aria-label': label, dataset: { revFilter: label } },
            ...entries.map(([k, v]) => h('option', { value: k }, v)))
          s.value = value
          s.addEventListener('change', () => { onChange(s.value); filters.page = 1; paint() })
          return h('label', { class: 'wd-rev-filter-field' }, h('span', null, label), s)
        }
        const chapterEntries = [['', tr('board.allSections')], ...opts.chapters]
        const catEntries = [['', tr('review.allCategories')], ...opts.categories]
        const sevEntries = [['', tr('review.allSeverities')], ...opts.severities]
        const statusEntries = [['all', tr('review.allStatuses')], ['pending', tr('review.open')], ['ignored', tr('review.ignored')], ['resolved', tr('review.resolved')], ['stale', tr('review.needsReview')]]
        const onlyChk = h('input', { type: 'checkbox', checked: filters.onlyPending, dataset: { revOnlyPending: '1' } })
        onlyChk.addEventListener('change', () => { filters.onlyPending = !!onlyChk.checked; if (onlyChk.checked) { filters.status = 'all' } filters.page = 1; paint() })
        const filtersRow = h('div', { class: 'wd-rev-filters' },
          select(tr('nav.stepChapter'), filters.chapterId, chapterEntries, v => { filters.chapterId = v }),
          select(tr('review.category'), filters.category, catEntries, v => { filters.category = v }),
          select(tr('review.severity'), filters.severity, sevEntries, v => { filters.severity = v }),
          select(tr('review.status'), filters.status, statusEntries, v => { filters.status = v; filters.onlyPending = false }),
          h('label', { class: 'wd-rev-only' }, onlyChk, tr('review.unprocessedOnly')),
        )
        const summary = h('div', { class: 'wd-rev-modal-sum' },
          h('span', null, tr('review.remainingBreakdown', { remaining: counts.remaining, pending: counts.pending, stale: counts.stale })),
          h('span', { class: 'wd-rev-modal-sep' }, '·'),
          h('span', null, tr('review.ignoredResolvedCounts', { ignored: counts.ignored, resolved: counts.resolved })),
          h('span', { class: 'grow' }),
          h('span', { class: 'wd-form-hint' }, (filters.onlyPending ? (tr('review.unprocessedOnlyIncludingNeedsReview')) : (tr('review.showing', { v: (list.length), v2: (all.length) })))),
        )
        let bodyEl
        if (!all.length) {
          bodyEl = h('div', { class: 'wd-side-ok wd-rev-empty' }, ic('check', 12), h('span', null, built.lintLoading ? tr('review.completingLocalTextLint') : tr('review.noRevisionsHandleCurrentCheck')))
        } else if (!list.length) {
          bodyEl = h('div', { class: 'wd-side-ok wd-rev-empty' }, ic('check', 12), h('span', null, tr('review.noItemsUnderCurrentFilter')))
        } else {
          bodyEl = h('div', { class: 'wd-rev-modal-list' },
            pageItems.map(it => revisionChecklistRow(it, { onChanged: () => { paint(); refreshChecksSurface(); try { refreshInlineLintMarksForEditors() } catch { /* ignore */ } } })))
        }
        const pager = list.length > REVISION_PAGE_SIZE
          ? h('div', { class: 'wd-rev-pager' },
              h('button', { class: 'wd-btn wd-btn-sm', type: 'button', disabled: filters.page <= 1, onClick: () => { filters.page--; paint() } }, tr('review.previousPage')),
              h('span', { class: 'wd-form-hint' }, tr('review.pageOf', { page: filters.page, pages })),
              h('button', { class: 'wd-btn wd-btn-sm', type: 'button', disabled: filters.page >= pages, onClick: () => { filters.page++; paint() } }, tr('review.nextPage')))
          : null
        box.replaceChildren(
          h('div', { class: 'wd-rev-modal-inner' },
            h('div', { class: 'wd-form-hint', style: { marginBottom: '8px' } }, tr('review.summarizesConventionChecksLocalText')),
            summary, filtersRow, bodyEl, pager))
      }
      paint()
      showModal({
        title: tr('review.revisionList'),
        width: 920,
        content: box,
        footer: [
          h('button', { class: 'wd-btn', type: 'button', onClick: () => { openTerminologyModal(); } }, tr('review.managePreferredTerms')),
          h('span', { class: 'grow' }),
          h('button', { class: 'wd-btn', type: 'button', onClick: () => { runTextLint(); paint(); refreshChecksSurface(); try { refreshInlineLintMarksForEditors() } catch { /* ignore */ } } }, ic('refresh', 13), tr('review.recheck')),
          h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, tr('modal.gotIt')),
        ],
      })
    }