/* ───────────────────────── 项目总览（只读派生弹层） ─────────────────────────
     * 独立于 ①–④ 四段流程：顶栏右侧入口，打开一张居中的纸面总览。
     * 两个页签：「概览」= 项目抬头 / 关键指标 / 写作统计与版本记录 / 四段摘要 / 章节卡；
     * 「检查」= 全稿检查摘要与手动检查入口 + 引用核对 / 规范检查 / 文字体检 / 修订清单 / 论证结构 / 各节状态。
     * 只读派生：不改写正文；手动「检查全稿」只重新读取文字体检并刷新客户端检查结果，不调用 AI、不写文件。
     */
    function overviewNum(n) {
      const v = Number(n)
      return Number.isFinite(v) ? v.toLocaleString('en-US') : '0'
    }

    /** 顶层章节是否真的有规划：不是只看 planDoc 对象存在，空对象 / 空文本不算已规划。 */
    function overviewHasPlan(node) {
      const unit = chapterUnitNodes(node)
      for (const n of unit) {
        if (String(n && n.plan || '').trim() || String(n && n.gist || '').trim()) return true
        if (n && n.planDoc && typeof n.planDoc === 'object') {
          try {
            if (String(richDocToPlainText(n.planDoc) || '').trim()) return true
          } catch { /* 损坏的规划稿按未规划处理 */ }
        }
      }
      return false
    }

    /** 四段摘要（只调缓存计数与 segCounts，不扫全稿文本）。 */
    function overviewStageModel(c) {
      const counts = c || segCounts()
      const top = Array.isArray(S.data.outline) ? S.data.outline : []
      const planned = top.filter(node => overviewHasPlan(node)).length
      return [
        { key: 'inbox', no: '1', label: tr('nav.stepMaterials'), value: tr('review.inboxUnlinked', { inbox: counts.inbox, unclassified: counts.unclassified }) },
        { key: 'organize', no: '2', label: tr('shell.paneOutline'), value: tr('review.sectionsPlanned', { planned, chapters: flatten(S.data.outline || []).length }) },
        { key: 'draft', no: '3', label: tr('nav.stepChapter'), value: tr('review.sectionsWriteUncommitted', { todo: counts.todo, uncommitted: counts.uncommitted }) },
        { key: 'body', no: '4', label: tr('nav.stepBody'), value: tr('review.citationIssues', { issues: counts.issues }) },
      ]
    }

    /** 章节卡上的材料计数：按单元内所有节点的 noteIds / refKeys 去重。 */
    function overviewMaterialCounts(node) {
      const unit = chapterUnitNodes(node)
      const noteIds = new Set()
      const refKeys = new Set()
      for (const n of unit) {
        for (const id of (n && n.noteIds) || []) if (id) noteIds.add(id)
        for (const k of (n && n.refKeys) || []) if (k) refKeys.add(k)
      }
      const byId = new Map()
      for (const n of (S.data.notes || [])) if (n && n.id) byId.set(n.id, n)
      let noteCount = 0
      let annoCount = 0
      for (const id of noteIds) {
        const n = byId.get(id)
        if (!n) continue
        if (isAnnotationNote(n)) {
          const entries = Array.isArray(n.annotations) ? n.annotations.length : 1
          annoCount += entries
        } else noteCount++
      }
      return { noteCount, annoCount, refCount: refKeys.size }
    }

    function overviewProjectTotalWords(top) {
      try {
        return flatten(top || []).reduce((sum, x) => sum + chapterWords(x.node), 0)
      } catch { return 0 }
    }

    /** 概览用的一组只读派生数字：章节 / 节 / 正文覆盖 / 素材总量。 */
    function overviewSnapshot(top, c) {
      const flat = flatten(top || [])
      const withBody = flat.filter(x => String((x.node && x.node.draft) || '').trim()).length
      const notes = Array.isArray(S.data.notes) ? S.data.notes : []
      let noteCount = 0
      let annoCount = 0
      for (const n of notes) {
        if (!n) continue
        if (isAnnotationNote(n)) annoCount += Array.isArray(n.annotations) ? n.annotations.length : 1
        else noteCount++
      }
      const counts = c || segCounts()
      return {
        flat, withBody, sections: flat.length, blank: Math.max(0, flat.length - withBody),
        noteCount, annoCount, refs: Array.isArray(S.data.refs) ? S.data.refs.length : 0, counts,
      }
    }

    function overviewStageSummary(c) {
      return h('div', { class: 'wd-ov-stages', role: 'group', 'aria-label': tr('review.workflowProgressSummary') },
        ...overviewStageModel(c).map(s => h('button', {
          class: 'wd-ov-stage', type: 'button', dataset: { overviewStage: s.key },
          'aria-label': s.label + (isEnglish() ? ': ' : '：') + s.value,
          onClick: () => overviewGoStage(s.key),
        },
          h('span', { class: 'wd-ov-stage-top' },
            h('span', { class: 'wd-ov-stage-no' }, s.no),
            h('span', null, s.label),
            h('span', { class: 'wd-ov-stage-arrow', 'aria-hidden': 'true' }, '→')),
          h('span', { class: 'wd-ov-stage-val' }, s.value))))
    }

    /** 概览顶部四块关键指标：字数、章节、素材、近 30 天写作 —— 都是可点入口。 */
    function overviewKpiRow(top, totalWords, snap) {
      const project = S.data.project || {}
      const meta = project.meta || {}
      const targetWords = Number(meta.projectTargetWords) || 0
      const planned = top.filter(node => overviewHasPlan(node)).length
      const pid = project.id
      const d = (S.cache.writingStatsCaches && pid && S.cache.writingStatsCaches[pid] && S.cache.writingStatsCaches[pid].data) || null
      const statsVal = d ? writingCountText('exportWord', { n: overviewNum(d.totalWords30 || 0) }) : tr('review.loading')
      const statsSub = d
        ? tr('review.todayWordsDayStreakActive', {
            today: d.todayWords > 0 ? '+' + overviewNum(d.todayWords) : '0',
            streak: d.streakDays || 0,
            active: d.activeDays30 || 0,
          })
        : tr('review.writingTrendLastDays')
      const tiles = [
        { key: 'words', icon: 'bookOpen', label: tr('review.manuscriptWords'), value: writingCountText('reviewWord', { words: overviewNum(totalWords) }),
          sub: targetWords > 0 ? tr('review.targetWordsReached', { target: overviewNum(targetWords), pct: Math.min(100, Math.round(totalWords / targetWords * 100)) }) : tr('review.sectionsText', { done: snap.withBody, total: snap.sections }),
          onClick: () => overviewGoStage('body') },
        { key: 'chapters', icon: 'board', label: tr('review.sectionProgress'), value: tr('review.chaptersSections', { ch: top.length, sec: snap.sections }),
          sub: tr('review.sectionsPlannedBlankSections', { planned, ch: top.length, blank: snap.blank }),
          onClick: () => overviewGoStage('organize') },
        { key: 'materials', icon: 'note', label: tr('review.researchMaterials'), value: tr('review.notesReferences', { notes: snap.noteCount, refs: snap.refs }),
          sub: tr('review.annotationsInbox', { anno: snap.annoCount, inbox: snap.counts.inbox }),
          onClick: () => overviewGoStage('inbox') },
        { key: 'rhythm', icon: 'spark', label: tr('review.writingRhythm'), value: statsVal, sub: statsSub,
          onClick: () => { closeModal(true); try { openWritingStatsModal(pid, (project.name || '').trim()) } catch { /* ignore */ } } },
      ]
      return h('div', { class: 'wd-ov-kpis', role: 'group', 'aria-label': tr('review.keyMetrics') },
        ...tiles.map(t => h('button', {
          class: 'wd-ov-kpi', type: 'button', dataset: { overviewKpi: t.key }, title: t.label + ' · ' + t.sub,
          onClick: t.onClick,
        },
          h('span', { class: 'wd-ov-kpi-head' }, h('span', { class: 'wd-ov-kpi-ic' }, ic(t.icon, 13)), h('span', null, t.label)),
          h('span', { class: 'wd-ov-kpi-val' }, t.value),
          h('span', { class: 'wd-ov-kpi-sub' }, t.sub))))
    }

    /** 概览中部左侧：近 30 天写作统计卡（数据到达后原地刷新，不重绘弹层）。 */
    function overviewStatsInner() {
      const pid = S.data.project && S.data.project.id
      const cache = (S.cache.writingStatsCaches && pid && S.cache.writingStatsCaches[pid]) || null
      const d = cache && cache.data
      const pending = !!(S.cache.writingStatsPending && pid && S.cache.writingStatsPending[pid])
      const head = h('div', { class: 'wd-ov-panel-h' },
        h('span', { class: 'wd-ov-panel-title' }, ic('spark', 13), tr('review.writingLastDays')),
        h('span', { class: 'grow' }),
        h('button', { class: 'wd-linkbtn', type: 'button', onClick: () => { closeModal(true); try { openWritingStatsModal(pid, ((S.data.project && S.data.project.name) || '').trim()) } catch { /* ignore */ } } }, tr('review.detailedStats')))
      if (!d) {
        return h('section', { class: 'wd-ov-panel wd-ov-stats' }, head,
          h('div', { class: 'wd-ov-panel-empty' }, pending ? tr('review.gatheringWritingRhythm') : tr('review.noWritingRecordYetTrend')))
      }
      const days = Array.isArray(d.days30) ? d.days30 : []
      const maxDay = Math.max(1, ...days.map(x => Number(x.words) || 0))
      const bars = h('div', { class: 'wd-ov-spark', role: 'img', 'aria-label': tr('review.dailyWordsWrittenLastDays') },
        days.map(day => {
          const w = Number(day.words) || 0
          const pct = w > 0 ? Math.max(8, Math.round(w / maxDay * 100)) : 0
          return h('span', {
            class: 'wd-ov-sparkbar' + (w > 0 ? ' has' : '') + (day.isToday ? ' is-today' : ''),
            title: tr('{date} · {words}', { date: day.date, words: w > 0 ? String(writingCountText('exportWord', { n: '+' + overviewNum(w) })) : String(tr('review.notWritten')) }),
            style: { height: Math.max(4, pct) + '%' },
          })
        }))
      const metrics = [
        [tr('review.today'), d.todayWords > 0 ? writingCountText('exportWord', { n: '+' + overviewNum(d.todayWords) }) : writingCountText('exportWord', { n: 0 })],
        [tr('review.streak'), tr('review.days', { n: d.streakDays || 0 })],
        [tr('review.lastDays'), writingCountText('exportWord', { n: overviewNum(d.totalWords30 || 0) })],
        [tr('review.activeDays'), tr('review.days', { n: d.activeDays30 || 0 })],
        [tr('review.usualSession'), d.preferredSlot ? String(d.preferredSlot) : '—'],
      ]
      return h('section', { class: 'wd-ov-panel wd-ov-stats' },
        head,
        h('div', { class: 'wd-ov-stats-metrics' }, ...metrics.map(([k, v]) => h('span', { class: 'wd-ov-metric' }, h('span', { class: 'wd-ov-metric-k' }, k), h('b', { class: 'wd-ov-metric-v' }, v)))),
        bars)
    }

    function overviewStatsCard(onUpdate) {
      const box = h('div', { class: 'wd-ov-stats-host' })
      const paint = () => {
        if (box && typeof box.replaceChildren === 'function') box.replaceChildren(overviewStatsInner())
        if (typeof onUpdate === 'function') onUpdate()
      }
      try { ensureWritingStatsLoaded(false, S.data.project && S.data.project.id, () => paint()) } catch { /* ignore */ }
      paint(false)
      return box
    }

    /** 概览中部右侧：版本 / 提交记录（读 S.data.versions，不额外发请求）。 */
    function overviewRecordsCard() {
      const versions = (Array.isArray(S.data.versions) ? S.data.versions.slice() : [])
        .sort((a, b) => String((b && b.createdAt) || '').localeCompare(String((a && a.createdAt) || '')))
      const recent = versions.slice(0, 3)
      const head = h('div', { class: 'wd-ov-panel-h' },
        h('span', { class: 'wd-ov-panel-title' }, ic('history', 13), tr('review.versionHistory')),
        h('span', { class: 'wd-ov-panel-count' }, tr('review.snapshots', { n: versions.length })),
        h('span', { class: 'grow' }),
        versions.length ? h('button', { class: 'wd-linkbtn', type: 'button', onClick: () => { closeModal(true); try { toggleHistory(true) } catch { /* ignore */ } } }, tr('review.viewAll')) : null)
      if (!recent.length) {
        return h('section', { class: 'wd-ov-panel wd-ov-records' }, head,
          h('div', { class: 'wd-ov-panel-empty' }, tr('review.noSnapshotsYetUseCommit')))
      }
      const rows = recent.map(v => h('div', { class: 'wd-ov-record' },
        h('span', { class: 'wd-ov-record-dot', 'aria-hidden': 'true' }),
        h('span', { class: 'wd-ov-record-main' },
          h('span', { class: 'wd-ov-record-title' }, String(v.label || tr('review.snapshot'))),
          h('span', { class: 'wd-ov-record-meta' }, [fmtTime(v.createdAt), v.wordCount != null ? writingCountText('exportWord', { n: overviewNum(v.wordCount) }) : '', v.writtenCount != null ? tr('review.sectionsText2', { n: v.writtenCount }) : ''].filter(Boolean).join(' · ')))))
      return h('section', { class: 'wd-ov-panel wd-ov-records' }, head, h('div', { class: 'wd-ov-records-list' }, ...rows))
    }

    function overviewUnitStatusLabel(st) {
      if (!st) return ''
      switch (st.label) {
        case '空白': return tr('review.statusEmpty')
        case '未提交': return tr('review.statusUncommitted')
        case '有修改': return tr('review.statusModified')
        case '已提交': return tr('review.statusCommitted')
        default: return st.label || ''
      }
    }

    function overviewChapterCard(node, num) {
      const unit = chapterUnitNodes(node)
      const st = chapterUnitStatus(node)
      const words = chapterUnitWords(node)
      const mats = overviewMaterialCounts(node)
      const planned = overviewHasPlan(node)
      const subs = Math.max(0, unit.length - 1)
      const title = nodeTitle(node, 0)
      const current = S.ui.selectedChapterId === node.id
      const metaParts = []
      if (subs > 0) metaParts.push(tr('export.sections2', { n: subs }))
      metaParts.push(writingCountText('reviewWord', { words: overviewNum(words) }))
      const matParts = []
      if (mats.noteCount) matParts.push(tr('review.notes', { n: overviewNum(mats.noteCount) }))
      if (mats.annoCount) matParts.push(tr('review.annotations', { n: overviewNum(mats.annoCount) }))
      if (mats.refCount) matParts.push(tr('review.references', { n: overviewNum(mats.refCount) }))
      const showHint = !planned
      return h('button', {
        class: 'wd-ov-card' + (current ? ' on' : '') + (words > 0 && !planned ? ' is-draftish' : ''), type: 'button',
        dataset: { overviewChapter: node.id },
        'aria-current': current ? 'true' : null,
        onClick: () => overviewGoChapter(node.id, !planned && words === 0),
      },
        h('span', { class: 'wd-ov-card-top' },
          h('span', { class: 'wd-ov-card-num' }, num || ''),
          h('span', { class: 'wd-ov-card-state' }, statusDot(node), h('span', null, overviewUnitStatusLabel(st)))),
        h('span', { class: 'wd-ov-card-title' }, title),
        h('span', { class: 'wd-ov-card-meta' }, metaParts.join(' · ')),
        matParts.length ? h('span', { class: 'wd-ov-card-mats' }, matParts.join(' · ')) : null,
        showHint ? h('span', { class: 'wd-ov-card-hint' }, tr('review.notPlannedYetOpenOutline')) : null)
    }

    function overviewProjectHeader(top, totalWords) {
      const project = S.data.project || {}
      const meta = project.meta || {}
      const pieces = []
      if (String(meta.docKind || '').trim()) pieces.push(String(meta.docKind).trim())
      if (String(meta.dueDate || '').trim()) pieces.push(tr('review.due', { date: String(meta.dueDate).trim() }))
      pieces.push(writingCountText('manuscriptTotal', { words: overviewNum(totalWords) }))
      const targetWords = Number(meta.projectTargetWords) || 0
      if (targetWords > 0) pieces.push(tr('review.targetWords', { target: overviewNum(targetWords) }))
      const pct = targetWords > 0 ? Math.min(100, Math.round(totalWords / targetWords * 100)) : 0
      return h('div', { class: 'wd-ov-project' },
        h('div', { class: 'wd-ov-project-head' },
          h('div', { class: 'wd-ov-project-titlewrap' },
            h('div', { class: 'wd-ov-project-kicker' }, ic('bookOpen', 12), tr('shell.overviewTitle')),
            h('h2', { class: 'wd-ov-project-title' }, String(project.name || '').trim() || tr('review.untitledProject')),
            projectIsArchived() ? h('span', { class: 'wd-badge' }, tr('home.archivedBadge')) : null),
          h('div', { class: 'wd-ov-project-meta' }, pieces.map((p, i) => h('span', { class: 'wd-ov-chip' + (i === 0 && String(meta.docKind || '').trim() ? ' is-kind' : '') }, p)))),
        targetWords > 0
          ? h('div', { class: 'wd-ov-project-progress', title: tr('review.bookTargetComplete', { pct }) },
              h('span', { class: 'wd-ov-project-progressbar' }, h('i', { style: { width: pct + '%' } })),
              h('b', null, pct + '%'))
          : null)
    }

    function overviewGoStage(seg) {
      closeModal(true)
      setSeg(seg)
      setTimeout(() => {
        if (!rootEl) return
        const btn = rootEl.querySelector('.wd-flowseg-btn.on')
        if (btn) { try { btn.focus({ preventScroll: true }) } catch { /* ignore */ } }
      }, 20)
    }

    /** 把焦点交给 ③ 章节正文的富文本编辑器（挂载是异步的，短暂重试；旧 textarea 兜底）。 */
    function overviewFocusDraftEditor(id) {
      if (!id) return
      const tryFocus = () => {
        try {
          const map = S.transient.richChapterEditors
          const entry = (map && map.get && map.get(id))
          if (entry && entry.handle) {
            S.transient.activeRichBodyId = id
            try { paintUnifiedBodyRichToolbar() } catch { /* ignore */ }
            if (typeof entry.handle.focus === 'function') entry.handle.focus()
            else if (entry.handle.view && typeof entry.handle.view.focus === 'function') entry.handle.view.focus()
            return true
          }
          const ta = rootEl && rootEl.querySelector(`.wd-draft[data-chapter-id="${id}"]`)
          if (ta && typeof ta.focus === 'function') { ta.focus(); return true }
        } catch { /* ignore */ }
        return false
      }
      if (tryFocus()) return
      let tries = 8
      const retry = () => {
        if (tries-- <= 0) return
        if (tryFocus()) return
        setTimeout(retry, 40)
      }
      setTimeout(retry, 20)
    }

    /** 点击章节卡：有规划或已有正文 → ③ 章节；既无规划也无正文 → ② 大纲。 */
    function overviewGoChapter(id, toPlan) {
      if (!id) return
      closeModal(true)
      try { expandAncestors(id) } catch { /* ignore */ }
      if (toPlan) {
        setSeg('organize')
        boardSelectChapter(id)
        setTimeout(() => {
          try { focusOutlineRow() } catch { /* ignore */ }
        }, 20)
      } else {
        setSeg('draft')
        if (S.ui.selectedChapterId !== id) selectChapter(id)
        overviewFocusDraftEditor(id)
      }
    }

    /** 「继续写」目标：当前选中章（须在当前大纲）→ 第一章已有正文的节点 → 第一章。 */
    function overviewContinueTarget() {
      const top = Array.isArray(S.data.outline) ? S.data.outline : []
      if (!top.length) return null
      const flat = flatten(top)
      const sel = flat.find(x => x.node && x.node.id === S.ui.selectedChapterId)
      if (sel) return sel.node.id
      const withDraft = flat.find(x => String(x.node && x.node.draft || '').trim())
      if (withDraft) return withDraft.node.id
      return top[0] && top[0].id || null
    }

    /** 「概览」页：关键指标 + 写作统计 / 版本记录 + 四段摘要 + 章节卡网格（只读派生）。 */
    function overviewOverviewContent(top, totalWords, c, nums, archived) {
      const snap = overviewSnapshot(top, c)
      const kpiHost = h('div', { class: 'wd-ov-kpi-host' }, overviewKpiRow(top, totalWords, snap))
      return h('div', { class: 'wd-ov-overview' },
        kpiHost,
        h('div', { class: 'wd-ov-insights' },
          overviewStatsCard(() => {
            try { kpiHost.replaceChildren(overviewKpiRow(top, totalWords, snap)) } catch { /* ignore */ }
          }),
          overviewRecordsCard()),
        overviewStageSummary(c),
        h('div', { class: 'wd-ov-sec-head' },
          h('span', { class: 'wd-ov-sec-title' }, tr('nav.stepChapter')),
          h('span', { class: 'wd-ov-sec-count' }, tr('review.chaptersSectionsTotal', { chapters: top.length, sections: snap.sections }))),
        top.length
          ? h('div', { class: 'wd-ov-grid' }, ...top.map(node => overviewChapterCard(node, nums.get(node.id) ? nums.get(node.id).number : '')))
          : emptyState({
              icon: 'bookOpen',
              block: true,
              className: 'wd-ov-empty',
              title: tr('outline.noSectionsYet'),
              hint: archived ? tr('review.thisProjectIsArchivedUnarchive') : tr('review.createSectionsOutlineThenCome'),
            }))
    }

    /* ── 「检查」页：全稿检查摘要 / 手动检查 + 分组后的检查区块 ── */

    function overviewCheckCounts() {
      let cite = 0
      try { const iss = clientIssues(); cite = Number(iss && iss.total) || 0 } catch { /* ignore */ }
      let ac = 0
      try { const r = runClientAcademicChecks(); ac = Number(r && r.counts && r.counts.total) || 0 } catch { /* ignore */ }
      let lint = 0
      let lintReady = false
      let lintLoading = false
      try {
        const res = textLintVisibleResult()
        lintReady = !!res
        lint = res ? Number(res.total) || 0 : 0
        const st = textLintCurrent()
        lintLoading = !!(st && st.loading)
      } catch { /* ignore */ }
      return { cite, ac, lint, lintReady, lintLoading, total: cite + ac + lint }
    }

    /** 手动「检查全稿」：强制重新读取文字体检并刷新客户端检查（引用 / 规范 / 修订清单都由正文实时派生）。 */
    function runFullQualityCheck() {
      const st = S.transient.fullCheckState || (S.transient.fullCheckState = { running: false, lastAt: 0 })
      if (st.running || !S.data.project) return Promise.resolve(null)
      const pid = S.data.project.id
      st.running = true
      try { refreshChecksSurface() } catch { /* ignore */ }
      const finish = () => {
        if (!S.data.project || S.data.project.id !== pid) { st.running = false; return }
        st.running = false
        st.lastAt = Date.now()
        try { refreshChecksSurface() } catch { /* ignore */ }
        let k = { total: 0 }
        let snap = { blank: 0 }
        try { k = overviewCheckCounts(); snap = overviewSnapshot(Array.isArray(S.data.outline) ? S.data.outline : [], segCounts()) } catch { /* ignore */ }
        const ls = (() => { try { return textLintCurrent() } catch { return null } })()
        if (ls && ls.error) toast(tr('review.checkFinishedButTextLint'), 'warn')
        else if (k.total) toast(tr('review.checkFinishedPendingIssues', { n: k.total }) + (snap.blank ? tr('review.blankSections', { n: snap.blank }) : ''), 'warn')
        else toast(tr('review.checkFinishedNoPendingIssues') + (snap.blank ? tr('review.blankSections', { n: snap.blank }) : ''), 'ok')
      }
      let p
      try { p = runTextLint() } catch (e) { p = Promise.reject(e) }
      return Promise.resolve(p).then(finish, finish)
    }

    function overviewCheckHero(top, totalWords, k) {
      const flat = flatten(top || [])
      const st = S.transient.fullCheckState || { running: false, lastAt: 0 }
      const total = k ? k.total : 0
      const statusText = st.running
        ? tr('review.checkingWholeManuscript')
        : (total ? tr('review.pendingIssues', { n: total }) : tr('review.checkPassedNoPendingIssues'))
      const sub = [st.lastAt ? tr('review.lastChecked', { t: fmtTime(st.lastAt) }) : tr('review.noManualCheckYet'), writingCountText('wordsSections', { words: overviewNum(totalWords), n: flat.length })].join(' · ')
      return h('div', { class: 'wd-ov-check-hero' + (total ? ' is-warn' : ' is-ok') },
        h('div', { class: 'wd-ov-check-hero-main' },
          h('span', { class: 'wd-ov-check-hero-ic' }, ic(total ? 'warn' : 'check', 16)),
          h('div', { class: 'wd-ov-check-hero-txt' },
            h('div', { class: 'wd-ov-check-hero-title' }, statusText),
            h('div', { class: 'wd-ov-check-hero-sub' }, sub))),
        h('button', {
          class: 'wd-btn wd-btn-primary wd-ov-check-run', type: 'button', dataset: { overviewCheckRun: '1' },
          disabled: st.running || !S.data.project,
          title: tr('review.reCheckCitationsFormatText'),
          onClick: () => { runFullQualityCheck() },
        }, ic('refresh', 13), h('span', null, st.running ? tr('review.checking3') : tr('review.checkManuscript'))))
    }

    function overviewCheckKpis(k, snap) {
      const tiles = [
        { key: 'cite', label: tr('review.citations'), val: k.cite, unit: tr('review.items'), sub: tr('editor.citationsResolve') },
        { key: 'ac', label: tr('review.checks'), val: k.ac, unit: tr('review.items2'), sub: tr('review.formatAcademicRules') },
        { key: 'lint', label: tr('review.textLint'), val: (k.lintLoading && !k.lintReady) ? '…' : k.lint, unit: k.lintReady || !k.lintLoading ? tr('review.items') : '', sub: tr('review.termsPunctuationDuplicates') },
        { key: 'blank', label: tr('review.blankSections2'), val: snap.blank, unit: tr('outline.levelSection'), sub: tr('review.sections', { n: snap.sections }) },
      ]
      return h('div', { class: 'wd-ov-check-kpis', role: 'group', 'aria-label': tr('review.checkMetrics') },
        ...tiles.map(t => h('div', { class: 'wd-ov-check-kpi' + (Number(t.val) > 0 ? ' has' : ''), dataset: { overviewCheckKpi: t.key } },
          h('span', { class: 'wd-ov-check-kpi-k' }, t.label),
          h('span', { class: 'wd-ov-check-kpi-v' }, String(t.val), t.unit ? h('small', null, ' ' + t.unit) : null),
          h('span', { class: 'wd-ov-check-kpi-sub' }, t.sub))))
    }

    /** 「检查」页内容节点：摘要 + 手动检查 + 原有检查区块（也用于检查后原地刷新）。 */
    function overviewChecksInner(top, totalWords) {
      const snap = overviewSnapshot(top, segCounts())
      const k = overviewCheckCounts()
      return [
        overviewCheckHero(top, totalWords, k),
        overviewCheckKpis(k, snap),
        ...checksPanelNodes('overview'),
      ]
    }

    function overviewChecksContent(top, totalWords) {
      return h('div', { class: 'wd-ov-checks', dataset: { region: 'overview-checks' } }, overviewChecksInner(top, totalWords))
    }

    function openProjectOverview(initialTab) {
      if (!S.data.project) return null
      const c = segCounts()
      const top = Array.isArray(S.data.outline) ? S.data.outline : []
      const totalWords = overviewProjectTotalWords(top)
      const nums = numberingOf(top)
      const archived = projectIsArchived()
      let tab = initialTab === 'checks' ? 'checks' : 'overview'
      const tabs = h('div', { class: 'wd-ov-tabs', role: 'tablist', 'aria-label': tr('review.projectOverviewTabs') })
      const body = h('div', { class: 'wd-ov-tabbody' })
      const footHint = h('span', { class: 'wd-ov-foot-hint' })
      const paintTab = () => {
        try {
          const scroller = overlay && overlay.querySelector('.wd-modal-body')
          if (scroller) scroller.scrollTop = 0
        } catch { /* ignore */ }
        for (const b of tabs.querySelectorAll('.wd-ov-tab')) {
          const on = b.dataset.overviewTab === tab
          b.classList.toggle('on', on)
          b.setAttribute('aria-selected', String(on))
        }
        body.innerHTML = ''
        if (tab === 'checks') body.appendChild(overviewChecksContent(top, totalWords))
        else body.appendChild(overviewOverviewContent(top, totalWords, c, nums, archived))
        footHint.textContent = tab === 'checks' ? tr('review.escCloseClickItemLocate') : tr('review.escCloseClickSectionSummary')
      }
      const tabBtn = (key, label, tip) => h('button', {
        class: 'wd-ov-tab' + (tab === key ? ' on' : ''), type: 'button', role: 'tab',
        dataset: { overviewTab: key }, title: tip, 'aria-selected': String(tab === key),
        onClick: () => { if (tab === key) return; tab = key; paintTab() },
      }, label)
      tabs.appendChild(tabBtn('overview', tr('review.overview'), tr('review.projectHeaderKeyMetricsWriting')))
      tabs.appendChild(tabBtn('checks', tr('review.checks2'), tr('review.fullManuscriptCheckSummaryManual')))
      const content = h('div', { class: 'wd-ov', dataset: { projectOverview: '1' } },
        overviewProjectHeader(top, totalWords),
        tabs,
        body)
      const continueBtn = top.length
        ? h('button', {
            class: 'wd-btn wd-btn-primary', type: 'button', dataset: { overviewContinue: '1' },
            onClick: () => {
              const id = overviewContinueTarget()
              if (id) overviewGoChapter(id, false)
            },
          }, tr('review.continueWriting'))
        : h('button', {
            class: 'wd-btn wd-btn-primary', type: 'button', dataset: { overviewContinue: '1' },
            disabled: archived,
            onClick: () => { if (!archived) overviewGoStage('organize') },
          }, tr('review.createFirstChapterOutline'))
      const footer = [
        footHint,
        h('button', { class: 'wd-btn', type: 'button', dataset: { overviewClose: '1' }, onClick: () => closeModal() }, tr('modal.gotIt')),
        continueBtn,
      ]
      const overlay = showModal({ title: tr('shell.overviewTitle'), width: 1040, content, footer })
      try {
        const modal = overlay && overlay.querySelector('.wd-modal')
        if (modal && modal.classList) modal.classList.add('wd-ov-modal')
        paintTab()
      } catch { /* ignore */ }
      return overlay
    }