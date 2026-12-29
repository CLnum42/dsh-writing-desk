    /* ───────────────────────── 批次 5：首页「写作记录」写作日历（跨项目聚合，只读） ─────────────────────────
     * 数据：GET /data/writing-activity?days=365（服务端聚合各项目 writing-stats.json 的每日 added 字数）。
     * 交互：GitHub 贡献图式 53 周 × 7 天、五档色阶；悬停 title 看字数，点某天看各项目明细；可按项目筛选。
     * 刻意不做每日目标 / 连续天数催促 / 里程碑，只安静记录「你已经写下的字」。
     */


    /** 写作记录缓存时效：超过 5 分钟自动重拉（不只靠手动刷新）。 */
    const WRITING_ACTIVITY_TTL_MS = 5 * 60 * 1000

    function homeWritingActivityStale() {
      if (!S.cache.writingActivity) return true
      const at = Number(S.cache.writingActivityAt) || 0
      return !at || (Date.now() - at) > WRITING_ACTIVITY_TTL_MS
    }

    /** 卡片副标题里的「数据截至 HH:MM」（用已有的 writingActivityAt）。 */
    function homeWcAtLabel(ts) {
      const t = Number(ts) || 0
      if (!t) return ''
      const d = new Date(t)
      if (Number.isNaN(d.getTime())) return ''
      const p = n => String(n).padStart(2, '0')
      return tr('home.wcAtLabel', { time: `${p(d.getHours())}:${p(d.getMinutes())}` })
    }

    function homeWcFmt(n) {
      return String(Math.max(0, Math.round(Number(n) || 0))).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
    }

    function homeWcDateTitle(key) {
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key || ''))
      if (!m) return String(key || '')
      if (isEnglish()) {
        return `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m[2]) - 1]} ${Number(m[3])}, ${m[1]}`
      }
      return tr('home.wcDateYmd', { year: m[1], month: Number(m[2]), day: Number(m[3]) })
    }

    async function loadHomeWritingActivity(force) {
      if (S.transient.homeWcPending) { if (force) S.transient.homeWcForcePending = true; return }
      S.transient.homeWcPending = true
      if (!S.cache.writingActivity) repaintHomeWritingCalendar()
      try {
        const r = await fetchWritingActivityRequest()
        S.cache.writingActivity = r || null
        S.cache.writingActivityError = ''
        S.cache.writingActivityAt = Date.now()
      } catch (e) {
        if (!S.cache.writingActivity) { S.cache.writingActivityError = (e && e.message) || tr('home.wcReadFailed'); S.cache.writingActivityAt = 0 }
      }
      S.transient.homeWcPending = false
      repaintHomeWritingCalendar()
      if (S.transient.homeWcForcePending) { S.transient.homeWcForcePending = false; void loadHomeWritingActivity(true) }
    }

    function repaintHomeWritingCalendar() {
      try {
        const slot = rootEl && rootEl.querySelector('[data-writing-calendar-home]')
        if (!slot) return
        slot.replaceChildren(renderHomeWritingCalendar())
      } catch { /* ignore */ }
    }

    /** 当前筛选项目下某天的字数（project='all' 取总和）。 */
    function homeWcDayAdded(day, projectId) {
      if (!day) return 0
      if (!projectId || projectId === 'all') return Math.max(0, Number(day.added) || 0)
      const bp = day.byProject && day.byProject[projectId]
      return bp ? Math.max(0, Number(bp.added) || 0) : 0
    }

    /** 按当前筛选项目重新生成用于着色的 activity 映射（不修改原始缓存）。 */
    function homeWcViewActivity(data, projectId) {
      const src = (data && data.activity) || {}
      if (!projectId || projectId === 'all') return src
      const out = {}
      for (const [k, day] of Object.entries(src)) {
        const bp = day && day.byProject && day.byProject[projectId]
        out[k] = { added: bp ? bp.added : 0, removed: 0, saves: bp ? bp.saves || 0 : 0, byProject: bp ? { [projectId]: bp } : {} }
      }
      return out
    }

    function renderHomeWritingCalendar() {
      const data = S.cache.writingActivity
      const pid = S.ui.writingCalendarProject || 'all'
      if (!data) {
        return h('section', { class: 'wd-wc-card is-loading', dataset: { writingCalendar: '1' }, 'aria-label': tr('home.wcTitle') },
          h('div', { class: 'wd-wc-head' },
            h('div', { class: 'wd-wc-title-wrap' }, h('div', { class: 'wd-wc-title' }, tr('home.wcTitle')), h('div', { class: 'wd-wc-sub' }, tr('home.wcSubtitle'))),
          ),
          h('div', { class: 'wd-wc-loading', dataset: { wcLoading: '1' } }, S.cache.writingActivityError || tr('home.wcLoading')),
        )
      }
      const projects = Array.isArray(data.projects) ? data.projects : []
      if (pid !== 'all' && !projects.some(p => p.id === pid)) S.ui.writingCalendarProject = 'all'
      // 筛选的项目可能已被删除：上面会把状态回落到 all，这里之后一律以 curPid 为准（含当天明细）
      const curPid = S.ui.writingCalendarProject || 'all'
      const viewActivity = homeWcViewActivity(data, curPid)
      const todayKey = data.today || ''
      const cells = calendarCells(viewActivity, { today: todayKey, weeks: 53 })
      // 汇总当前筛选范围
      let totalAdded = 0
      let activeDays = 0
      for (const day of Object.values(viewActivity)) {
        const a = Math.max(0, Number(day.added) || 0)
        totalAdded += a
        if (a > 0) activeDays += 1
      }
      const selKey = S.ui.writingCalendarDay || ''
      const selDay = selKey && viewActivity[selKey] ? viewActivity[selKey] : null

      // 月份标签：某周周一的月份与上一周不同时，在该周上方标月份
      const months = []
      let lastMonth = ''
      const weekFirstKeys = []
      for (let w = 0; w < 53; w++) weekFirstKeys.push(cells[w * 7] ? cells[w * 7].key : '')
      for (let w = 0; w < 53; w++) {
        const k = weekFirstKeys[w]
        const m = /^\d{4}-(\d{2})/.exec(k || '')
        const mon = m ? String(Number(m[1])) : ''
        if (!mon) continue
        if (mon !== lastMonth) {
          // 第一列常是上个月末尾的残缺周，跳过以免与下一列月份标签重叠
          if (w === 0) { lastMonth = mon; continue }
          // 只有与本周有实际重叠的月份才标（避免第一列标出上上个月）
          const en = isEnglish()
          const label = en ? ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(mon) - 1] : tr('home.wcMonthNum', { m: mon })
          months.push(h('span', { class: 'wd-wc-month', style: { gridColumn: String(w + 1) } }, label))
          lastMonth = mon
        }
      }

      const grid = h('div', { class: 'wd-wc-scroll' },
        h('div', { class: 'wd-wc-body' },
          h('div', { class: 'wd-wc-weekdays', 'aria-hidden': 'true' },
            [0, 1, 2, 3, 4, 5, 6].map(d => h('span', { class: 'wd-wc-wd' + (d === 0 || d === 2 || d === 4 ? ' is-shown' : '') },
              d === 0 ? tr('home.wcWd0') : d === 2 ? tr('home.wcWd2') : d === 4 ? tr('home.wcWd4') : '')),
          ),
          h('div', { class: 'wd-wc-gridwrap' },
            h('div', { class: 'wd-wc-months', 'aria-hidden': 'true' }, ...months),
            h('div', { class: 'wd-wc-grid', role: 'grid', 'aria-label': tr('home.wcGridAria'), dataset: { wcGrid: '1' } },
              ...cells.map(c => {
                if (!c.inRange) {
                  return h('span', { class: 'wd-wc-cell is-out' + (c.isToday ? ' is-today' : ''), 'aria-hidden': 'true', title: c.isFuture ? tr('home.wcDateUpcoming', { date: c.key }) : '' }, '')
                }
                const words = homeWcDayAdded(viewActivity[c.key], 'all')
                const title = words > 0 ? tr('home.wcDateAdded', { date: homeWcDateTitle(c.key), words }) : tr('home.wcDateNone', { date: homeWcDateTitle(c.key) })
                return h('button', {
                  class: 'wd-wc-cell lv' + c.level + (c.isToday ? ' is-today' : '') + (selKey === c.key ? ' is-sel' : ''),
                  type: 'button', role: 'gridcell',
                  dataset: { wcDay: c.key, wcLevel: String(c.level) },
                  title, 'aria-label': title, 'aria-pressed': selKey === c.key ? 'true' : 'false',
                  onClick: () => {
                    S.ui.writingCalendarDay = S.ui.writingCalendarDay === c.key ? '' : c.key
                    repaintHomeWritingCalendar()
                  },
                })
              }),
            ),
          ),
        ),
      )

      const projectSel = h('select', { class: 'wd-input wd-select wd-select-sm wd-wc-proj', dataset: { wcProject: '1' }, title: tr('home.wcFilterLabel'), 'aria-label': tr('home.wcFilterLabel') },
        h('option', { value: 'all' }, data.totals ? tr('home.allProjectsWithWords', { words: Number(data.totals.added) || 0 }) : tr('home.allProjects')),
        ...projects.map(p => h('option', { value: p.id }, tr('home.projectWithWords', { name: p.name + (p.archived ? tr('home.archivedInline') : ''), words: Math.max(0, Number(p.added) || 0) }))),
      )
      projectSel.value = curPid
      projectSel.addEventListener('change', () => {
        S.ui.writingCalendarProject = projectSel.value || 'all'
        S.ui.writingCalendarDay = ''
        repaintHomeWritingCalendar()
      })

      const legend = h('div', { class: 'wd-wc-legend', 'aria-label': tr('home.wcHeatLegendAria') },
        h('span', { class: 'wd-wc-legend-l' }, tr('home.wcLess')),
        ...[0, 1, 2, 3, 4].map(l => h('span', { class: 'wd-wc-cell wd-wc-legend-cell lv' + l, title: (WRITING_HEAT_LEVELS[l] && WRITING_HEAT_LEVELS[l].label) || '' }, '')),
        h('span', { class: 'wd-wc-legend-r' }, tr('home.wcMore')),
        h('span', { class: 'wd-wc-legend-sep', 'aria-hidden': 'true' }, '·'),
        h('span', { class: 'wd-wc-legend-note' }, tr('home.wcHeatScale')),
      )

      let detail = null
      if (selKey) {
        const day = viewActivity[selKey]
        // 以回落后的 curPid 为准：筛选项目失效被重置为 all 时，明细与着色的统计范围必须一致
        const allProj = curPid === 'all'
        const breakdown = []
        if (allProj) {
          for (const p of projects) {
            const a = homeWcDayAdded(day, p.id)
            if (a > 0) breakdown.push({ id: p.id, name: p.name, added: a, archived: p.archived })
          }
          breakdown.sort((a, b) => b.added - a.added)
        } else {
          const p = projects.find(x => x.id === curPid)
          const a = homeWcDayAdded(day, curPid)
          if (a > 0) breakdown.push({ id: curPid, name: p ? p.name : tr('home.wcCurrentProject'), added: a, archived: p && p.archived })
        }
        const total = homeWcDayAdded(day, allProj ? 'all' : curPid)
        detail = h('div', { class: 'wd-wc-detail', dataset: { wcDetail: selKey }, role: 'region', 'aria-label': tr('home.wcDetailAria', { date: homeWcDateTitle(selKey) }) },
          h('div', { class: 'wd-wc-detail-head' },
            h('div', { class: 'wd-wc-detail-date' }, homeWcDateTitle(selKey)),
            h('div', { class: 'wd-wc-detail-total' }, total > 0 ? tr('home.wcWroteWords', { words: total }) : tr('home.wcNoRecordDay')),
            h('span', { class: 'grow' }),
            h('button', { class: 'wd-linkbtn', type: 'button', dataset: { wcDetailClose: '1' }, title: tr('home.wcCollapseDay'), onClick: () => { S.ui.writingCalendarDay = ''; repaintHomeWritingCalendar() } }, tr('home.wcCollapse')),
          ),
          detailRows(detail, breakdown, allProj, projects, curPid),
        )
      }

      const scopeName = curPid === 'all' ? tr('home.wcScopeAll') : tr('home.wcScopeOne', { name: (projects.find(p => p.id === curPid) || {}).name || curPid })
      const atLabel = homeWcAtLabel(S.cache.writingActivityAt)
      return h('section', { class: 'wd-wc-card', dataset: { writingCalendar: '1' }, 'aria-label': tr('home.wcTitle') },
        h('div', { class: 'wd-wc-head' },
          h('div', { class: 'wd-wc-title-wrap' },
            h('div', { class: 'wd-wc-title-row' },
              h('div', { class: 'wd-wc-title' }, tr('home.wcTitle')),
              h('span', { class: 'wd-wc-scope', dataset: { wcScope: '1' } }, scopeName),
              h('div', { class: 'wd-wc-sum', dataset: { wcSummary: '1' } }, tr('home.wcYearSummary', { added: totalAdded, days: activeDays })),
            ),
            h('div', { class: 'wd-wc-sub' }, tr('home.wcSubHint'),
              atLabel ? h('span', { class: 'wd-wc-at', dataset: { wcAt: '1' } }, ' · ' + atLabel) : null),
          ),
          h('div', { class: 'wd-wc-tools' },
            projectSel,
            h('button', { class: 'wd-iconbtn wd-wc-refresh', type: 'button', title: tr('home.wcRefresh'), 'aria-label': tr('home.wcRefresh'), dataset: { wcRefresh: '1' }, onClick: () => { void loadHomeWritingActivity(true) } }, ic('refresh', 13)),
          ),
        ),
        projects.length ? grid : h('div', { class: 'wd-wc-empty', dataset: { wcEmpty: '1' } }, tr('home.wcEmpty')),
        projects.length ? h('div', { class: 'wd-wc-foot' }, legend) : null,
        detail,
      )
    }

    function detailRows(detail, breakdown, allProj, projects, pid) {
      const kids = []
      if (breakdown.length) {
        for (const b of breakdown) {
          kids.push(h('div', { class: 'wd-wc-detail-row', dataset: { wcDetailRow: b.id } },
            h('span', { class: 'wd-wc-detail-name' }, b.name + (b.archived ? tr('home.archivedInline') : '')),
            h('span', { class: 'wd-wc-detail-words' }, tr('home.wcPlusWords', { words: b.added })),
          ))
        }
      } else {
        kids.push(h('div', { class: 'wd-wc-detail-empty' }, allProj ? tr('home.wcDayAllNone') : tr('home.wcDayOneNone')))
      }
      return h('div', { class: 'wd-wc-detail-list' }, ...kids)
    }
