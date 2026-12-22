    /* ───────────────────────── 批次 5：首页「写作记录」写作日历（跨项目聚合，只读） ─────────────────────────
     * 数据：GET /data/writing-activity?days=365（服务端聚合各项目 writing-stats.json 的每日 added 字数）。
     * 交互：GitHub 贡献图式 53 周 × 7 天、五档色阶；悬停 title 看字数，点某天看各项目明细；可按项目筛选。
     * 刻意不做每日目标 / 连续天数催促 / 里程碑，只安静记录「你已经写下的字」。
     */

    let homeWcPending = false
    let homeWcForcePending = false

    function homeWcFmt(n) {
      return String(Math.max(0, Math.round(Number(n) || 0))).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
    }

    function homeWcWeekdayLabel(d) {
      return ['一', '二', '三', '四', '五', '六', '日'][d] || ''
    }

    function homeWcDateTitle(key) {
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key || ''))
      if (!m) return String(key || '')
      return `${m[1]} 年 ${Number(m[2])} 月 ${Number(m[3])} 日`
    }

    async function loadHomeWritingActivity(force) {
      if (homeWcPending) { if (force) homeWcForcePending = true; return }
      homeWcPending = true
      if (!S.cache.writingActivity) repaintHomeWritingCalendar()
      try {
        const r = await api('/data/writing-activity?days=365')
        S.cache.writingActivity = r || null
        S.cache.writingActivityError = ''
      } catch (e) {
        if (!S.cache.writingActivity) S.cache.writingActivityError = (e && e.message) || '读取写作记录失败'
      }
      S.cache.writingActivityAt = Date.now()
      homeWcPending = false
      repaintHomeWritingCalendar()
      if (homeWcForcePending) { homeWcForcePending = false; void loadHomeWritingActivity(true) }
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
        return h('section', { class: 'wd-wc-card is-loading', dataset: { writingCalendar: '1' }, 'aria-label': '写作记录' },
          h('div', { class: 'wd-wc-head' },
            h('div', { class: 'wd-wc-title-wrap' }, h('div', { class: 'wd-wc-title' }, '写作记录'), h('div', { class: 'wd-wc-sub' }, '每天写下的字数')),
          ),
          h('div', { class: 'wd-wc-loading', dataset: { wcLoading: '1' } }, S.cache.writingActivityError || (homeWcPending ? '正在读取写作记录…' : '正在读取写作记录…')),
        )
      }
      const projects = Array.isArray(data.projects) ? data.projects : []
      if (pid !== 'all' && !projects.some(p => p.id === pid)) S.ui.writingCalendarProject = 'all'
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
          // 只有与本周有实际重叠的月份才标（避免第一列标出上上个月）
          months.push(h('span', { class: 'wd-wc-month', style: { gridColumn: String(w + 1) } }, `${mon} 月`))
          lastMonth = mon
        }
      }

      const grid = h('div', { class: 'wd-wc-scroll' },
        h('div', { class: 'wd-wc-body' },
          h('div', { class: 'wd-wc-weekdays', 'aria-hidden': 'true' },
            [0, 1, 2, 3, 4, 5, 6].map(d => h('span', { class: 'wd-wc-wd' + (d === 0 || d === 2 || d === 4 ? ' is-shown' : '') }, d === 0 ? '一' : d === 2 ? '三' : d === 4 ? '五' : '')),
          ),
          h('div', { class: 'wd-wc-gridwrap' },
            h('div', { class: 'wd-wc-months', 'aria-hidden': 'true' }, ...months),
            h('div', { class: 'wd-wc-grid', role: 'grid', 'aria-label': '写作记录日历：近 53 周每天写下的字数', dataset: { wcGrid: '1' } },
              ...cells.map(c => {
                if (!c.inRange) {
                  return h('span', { class: 'wd-wc-cell is-out' + (c.isToday ? ' is-today' : ''), 'aria-hidden': 'true', title: c.isFuture ? c.key + '（还没到）' : '' }, '')
                }
                const words = homeWcDayAdded(viewActivity[c.key], 'all')
                const title = words > 0 ? `${homeWcDateTitle(c.key)} · 新增 ${homeWcFmt(words)} 字` : `${homeWcDateTitle(c.key)} · 没有写作记录`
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

      const projectSel = h('select', { class: 'wd-input wd-select wd-select-sm wd-wc-proj', dataset: { wcProject: '1' }, title: '按项目筛选写作记录', 'aria-label': '按项目筛选写作记录' },
        h('option', { value: 'all' }, `全部项目${data.totals ? `（${homeWcFmt(data.totals.added)} 字）` : ''}`),
        ...projects.map(p => h('option', { value: p.id }, `${p.name}${p.archived ? '（已归档）' : ''} · ${homeWcFmt(p.added)} 字`)),
      )
      projectSel.value = curPid
      projectSel.addEventListener('change', () => {
        S.ui.writingCalendarProject = projectSel.value || 'all'
        S.ui.writingCalendarDay = ''
        repaintHomeWritingCalendar()
      })

      const legend = h('div', { class: 'wd-wc-legend', 'aria-label': '色阶图例：每天写下的字数' },
        h('span', { class: 'wd-wc-legend-l' }, '少'),
        ...[0, 1, 2, 3, 4].map(l => h('span', { class: 'wd-wc-cell wd-wc-legend-cell lv' + l, title: (WRITING_HEAT_LEVELS[l] && WRITING_HEAT_LEVELS[l].label) || '' }, '')),
        h('span', { class: 'wd-wc-legend-r' }, '多'),
        h('span', { class: 'wd-wc-legend-sep', 'aria-hidden': 'true' }, '·'),
        h('span', { class: 'wd-wc-legend-note' }, '1–199 / 200–499 / 500–999 / 1000+ 字'),
      )

      let detail = null
      if (selKey) {
        const day = viewActivity[selKey]
        const allProj = pid === 'all'
        const breakdown = []
        if (allProj) {
          for (const p of projects) {
            const a = homeWcDayAdded(day, p.id)
            if (a > 0) breakdown.push({ id: p.id, name: p.name, added: a, archived: p.archived })
          }
          breakdown.sort((a, b) => b.added - a.added)
        } else {
          const p = projects.find(x => x.id === pid)
          const a = homeWcDayAdded(day, pid)
          if (a > 0) breakdown.push({ id: pid, name: p ? p.name : '当前项目', added: a, archived: p && p.archived })
        }
        const total = homeWcDayAdded(day, allProj ? 'all' : pid)
        detail = h('div', { class: 'wd-wc-detail', dataset: { wcDetail: selKey }, role: 'region', 'aria-label': homeWcDateTitle(selKey) + '写作明细' },
          h('div', { class: 'wd-wc-detail-head' },
            h('div', { class: 'wd-wc-detail-date' }, homeWcDateTitle(selKey)),
            h('div', { class: 'wd-wc-detail-total' }, total > 0 ? `写下 ${homeWcFmt(total)} 字` : '这一天没有写作记录'),
            h('span', { class: 'grow' }),
            h('button', { class: 'wd-linkbtn', type: 'button', dataset: { wcDetailClose: '1' }, title: '收起当天明细', onClick: () => { S.ui.writingCalendarDay = ''; repaintHomeWritingCalendar() } }, '收起'),
          ),
          detailRows(detail, breakdown, allProj, projects, pid),
        )
      }

      return h('section', { class: 'wd-wc-card', dataset: { writingCalendar: '1' }, 'aria-label': '写作记录' },
        h('div', { class: 'wd-wc-head' },
          h('div', { class: 'wd-wc-title-wrap' },
            h('div', { class: 'wd-wc-title-row' },
              h('div', { class: 'wd-wc-title' }, '写作记录'),
              h('div', { class: 'wd-wc-sum', dataset: { wcSummary: '1' } }, `近一年写下 ${homeWcFmt(totalAdded)} 字 · 活跃 ${activeDays} 天`),
            ),
            h('div', { class: 'wd-wc-sub' }, '每一天写下的字数，颜色越深写得越多；点任意一天看当天明细。'),
          ),
          h('div', { class: 'wd-wc-tools' },
            projectSel,
            h('button', { class: 'wd-iconbtn wd-wc-refresh', type: 'button', title: '刷新写作记录', 'aria-label': '刷新写作记录', dataset: { wcRefresh: '1' }, onClick: () => { void loadHomeWritingActivity(true) } }, ic('refresh', 13)),
          ),
        ),
        projects.length ? grid : h('div', { class: 'wd-wc-empty', dataset: { wcEmpty: '1' } }, '还没有写作记录。开始写作后，每天写下的字数会安静地出现在这里。'),
        projects.length ? h('div', { class: 'wd-wc-foot' }, legend) : null,
        detail,
      )
    }

    function detailRows(detail, breakdown, allProj, projects, pid) {
      const kids = []
      if (breakdown.length) {
        for (const b of breakdown) {
          kids.push(h('div', { class: 'wd-wc-detail-row', dataset: { wcDetailRow: b.id } },
            h('span', { class: 'wd-wc-detail-name' }, b.name + (b.archived ? '（已归档）' : '')),
            h('span', { class: 'wd-wc-detail-words' }, `+${homeWcFmt(b.added)} 字`),
          ))
        }
      } else {
        kids.push(h('div', { class: 'wd-wc-detail-empty' }, allProj ? '这一天所有项目都没有写入记录。' : '这一天这个项目没有写入记录。'))
      }
      return h('div', { class: 'wd-wc-detail-list' }, ...kids)
    }
