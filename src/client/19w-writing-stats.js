    /* ───────────────────────── 写作节奏与统计 + 章节会话计时（第三批 #6） ─────────────────────────
     * 数据来源：GET /projects/:id/stats（服务端按单章保存增量写入 writing-stats.json）。
     * 入口：① 首页项目卡静默一行、④ 检查页顶部静默一行（点开统计弹窗）、命令面板「写作统计…」。
     * 会话计时：进入 ③ 某节时自动开始，只在底栏角落安静显示「本节 N 分钟」。
     */

    let writingStatsCache = { projectId: '', at: 0, data: null }
    let writingStatsPending = null
    let writingStatsModal = null
    let writingStatsBodyEl = null
    let writingSession = { projectId: '', chapterId: '', dayKey: '', startedAt: 0, timer: null }

    function writingStatsFmt(n) {
      return String(Math.max(0, Math.round(Number(n) || 0))).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
    }

    /** 静默拉取项目写作统计（15 秒内复用缓存；失败不影响界面，稍后重试）。 */
    function ensureWritingStatsLoaded(force) {
      const pid = S.data.project && S.data.project.id
      if (!pid) return null
      if (writingStatsCache.projectId !== pid) writingStatsCache = { projectId: pid, at: 0, data: null }
      const fresh = writingStatsCache.data && Date.now() - writingStatsCache.at < 15000
      if (!force && fresh) return writingStatsCache.data
      if (writingStatsPending && writingStatsPending.pid === pid) return writingStatsCache.data
      writingStatsPending = { pid }
      api(`/projects/${pid}/stats`).then(r => {
        writingStatsPending = null
        if (!S.data.project || S.data.project.id !== pid) return
        writingStatsCache = { projectId: pid, at: Date.now(), data: r }
        if (typeof rootEl !== 'undefined' && rootEl && rootEl.querySelector('[data-region="body-checks"]')) {
          try { refreshRegion('body-checks') } catch { /* ignore */ }
        }
        if (writingStatsModal && writingStatsModal.projectId === pid && writingStatsModal.waiting) {
          writingStatsModal = { ...writingStatsModal, loading: false, waiting: false, error: '', data: r }
          paintWritingStatsModal()
        }
      }).catch(() => {
        writingStatsPending = null
        writingStatsCache = { projectId: pid, at: Date.now(), data: writingStatsCache.data }
        if (writingStatsModal && writingStatsModal.projectId === pid && writingStatsModal.waiting) {
          writingStatsModal = { ...writingStatsModal, loading: false, waiting: false, error: '读取写作统计失败' }
          paintWritingStatsModal()
        }
      })
      return writingStatsCache.data
    }

    /** ④ 检查页顶部的静默一行：今日 +N 字 · 连续 N 天（点开统计弹窗）。 */
    function renderWritingStatsCheckBlock() {
      if (!S.data.project) return null
      const data = ensureWritingStatsLoaded(false)
      const fallback = S.data.stats || {}
      const today = data ? data.todayWords : (Number(fallback.todayWords) || 0)
      const streak = data ? data.streakDays : (Number(fallback.streakDays) || 0)
      const label = today > 0 ? `今日 +${writingStatsFmt(today)} 字` : '今日还没写'
      return h('button', {
        class: 'wd-side-rhythm', type: 'button', dataset: { region: 'writing-rhythm' },
        title: '写作节奏与统计：近 30 天柱状图、章节字数分布、写作时段偏好',
        onClick: () => openWritingStatsModal(),
      },
        ic('history', 12),
        h('span', { class: 'wd-side-rhythm-main' }, label + (streak > 0 ? ` · 连续 ${streak} 天` : '')),
        h('span', { class: 'wd-side-rhythm-go' }, '统计 ›'),
      )
    }

    function openWritingStatsModal() {
      if (!S.data.project) return
      const pid = S.data.project.id
      writingStatsModal = { projectId: pid, loading: true, waiting: true, error: '', data: writingStatsCache.projectId === pid ? writingStatsCache.data : null }
      const body = h('div', { class: 'wd-ws-modal' })
      const overlay = showModal({
        title: '写作节奏与统计',
        width: 800,
        content: body,
        footer: [h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, '关闭')],
        onClose: () => { writingStatsModal = null; writingStatsBodyEl = null },
      })
      writingStatsBodyEl = overlay.querySelector('.wd-modal-body')
      paintWritingStatsModal()
      writingStatsCache.at = 0
      const cached = ensureWritingStatsLoaded(true)
      if (cached && writingStatsModal) {
        writingStatsModal = { ...writingStatsModal, loading: false, waiting: false, data: cached }
        paintWritingStatsModal()
        // 后台再刷新一次，拿到刚刚保存的最新字数
        writingStatsCache.at = 0
        ensureWritingStatsLoaded(true)
      }
    }

    function paintWritingStatsModal() {
      const st = writingStatsModal
      if (!st || !writingStatsBodyEl) return
      if (st.loading && !st.data) {
        writingStatsBodyEl.replaceChildren(h('div', { class: 'wd-ws-empty' }, '正在整理写作节奏…'))
        return
      }
      if (st.error && !st.data) {
        writingStatsBodyEl.replaceChildren(
          h('div', { class: 'wd-audit-err' }, st.error),
          h('div', { class: 'wd-form-hint' }, '写作统计读取失败，不影响正文。可以关闭后稍后重试。'),
        )
        return
      }
      const d = st.data || {}
      const days = Array.isArray(d.days30) ? d.days30 : []
      const chapters = Array.isArray(d.chapters) ? d.chapters : []
      const maxDay = Math.max(1, ...days.map(x => Number(x.words) || 0))
      const summary = h('div', { class: 'wd-ws-summary' },
        h('div', { class: 'wd-ws-today' },
          h('b', null, d.todayWords > 0 ? `今日 +${writingStatsFmt(d.todayWords)} 字` : '今日还没写'),
          d.streakDays > 0 ? h('span', { class: 'wd-ws-streak' }, ic('spark', 12), `连续 ${d.streakDays} 天`) : h('span', { class: 'wd-ws-streak idle' }, '写下第一段，就开始连续记录'),
        ),
        h('div', { class: 'wd-ws-sub' }, `近 30 天共写 ${writingStatsFmt(d.totalWords30)} 字 · 活跃 ${d.activeDays30 || 0} 天 · 全稿 ${writingStatsFmt(d.totalWords)} 字${d.targetWords ? ` / 目标 ${writingStatsFmt(d.targetWords)} 字` : ''}`),
      )
      const hasAny = (d.totalWords30 || 0) > 0 || (d.totalDays || 0) > 0
      const bars = h('div', { class: 'wd-ws-bars', role: 'img', 'aria-label': '近 30 天每日写作字数柱状图' },
        days.map(day => {
          const w = Number(day.words) || 0
          const pct = w > 0 ? Math.max(6, Math.round(w / maxDay * 100)) : 0
          return h('div', { class: 'wd-ws-barcol' + (day.isToday ? ' is-today' : '') + (w > 0 ? ' has' : ''), title: `${day.date} · ${w > 0 ? '+' + writingStatsFmt(w) + ' 字' : '没写'}` },
            h('div', { class: 'wd-ws-bar', style: { height: pct + '%' } }),
          )
        }),
      )
      const axis = days.length ? h('div', { class: 'wd-ws-axis' },
        h('span', null, days[0].date.slice(5)),
        h('span', null, days[Math.floor(days.length / 2)].date.slice(5)),
        h('span', null, '今天'),
      ) : null
      const daysSection = h('div', { class: 'wd-ws-sec' },
        h('div', { class: 'wd-ws-sec-h' }, h('span', null, '近 30 天'), h('span', { class: 'wd-ws-sec-sub' }, maxDay > 1 ? `单日最高 ${writingStatsFmt(maxDay)} 字` : '')),
        bars, axis,
      )
      const maxCh = Math.max(1, ...chapters.map(x => Number(x.words) || 0))
      const chapterRows = chapters.length
        ? chapters.map(ch => {
            const w = Number(ch.words) || 0
            return h('div', { class: 'wd-ws-chrow' + (w ? '' : ' is-empty'), style: { paddingLeft: (Number(ch.depth) || 0) * 12 + 'px' }, title: `${ch.title}：${writingStatsFmt(w)} 字${ch.targetWords ? ' / 目标 ' + writingStatsFmt(ch.targetWords) + ' 字' : ''}` },
              h('span', { class: 'wd-ws-chtitle' }, ch.title),
              h('span', { class: 'wd-ws-chtrack' }, h('i', { style: { width: (w ? Math.max(2, Math.round(w / maxCh * 100)) : 0) + '%' } })),
              h('span', { class: 'wd-ws-chnum' }, writingStatsFmt(w)),
            )
          })
        : [h('div', { class: 'wd-ws-empty-inline' }, '还没有章节')]
      const chaptersSection = h('div', { class: 'wd-ws-sec' },
        h('div', { class: 'wd-ws-sec-h' }, h('span', null, '章节字数分布'), h('span', { class: 'wd-ws-sec-sub' }, `${chapters.length} 节`)),
        h('div', { class: 'wd-ws-chlist' }, chapterRows),
      )
      const slots = typeof WRITING_SLOTS !== 'undefined' ? WRITING_SLOTS : []
      const slotTotals = d.slotTotals || {}
      const maxSlot = Math.max(1, ...slots.map(s => Number(slotTotals[s.key]) || 0))
      const hourSection = h('div', { class: 'wd-ws-sec' },
        h('div', { class: 'wd-ws-sec-h' },
          h('span', null, '写作时段偏好'),
          h('span', { class: 'wd-ws-sec-sub' }, d.preferredSlot ? `最常在「${d.preferredSlot}」写作` : '还没有足够记录'),
        ),
        h('div', { class: 'wd-ws-slots' }, slots.map(slot => {
          const w = Number(slotTotals[slot.key]) || 0
          const on = d.preferredSlot === slot.label && w > 0
          return h('div', { class: 'wd-ws-slot' + (on ? ' is-best' : ''), title: `${slot.label} · ${writingStatsFmt(w)} 字` },
            h('span', { class: 'wd-ws-slot-label' }, slot.label),
            h('span', { class: 'wd-ws-slot-track' }, h('i', { style: { width: (w ? Math.max(4, Math.round(w / maxSlot * 100)) : 0) + '%' } })),
            h('span', { class: 'wd-ws-slot-num' }, writingStatsFmt(w)),
          )
        })),
      )
      writingStatsBodyEl.replaceChildren(...[
        summary,
        hasAny ? null : h('div', { class: 'wd-ws-empty' }, '还没有写作记录。开始写第一段，这里会安静地记下每天的节奏。'),
        daysSection, chaptersSection, hourSection,
      ].filter(Boolean))
    }

    /* ── 会话计时：进入 ③ 章节自动开始，只安静显示在底栏角落 ── */

    function writingSessionMinutes() {
      return writingSession.startedAt ? Math.max(0, Math.floor((Date.now() - writingSession.startedAt) / 60000)) : 0
    }
    function writingSessionLabel() {
      const m = writingSessionMinutes()
      return m >= 60 ? `本节 ${Math.floor(m / 60)} 小时 ${m % 60} 分` : `本节 ${m} 分钟`
    }
    function refreshEditorFootSession() {
      if (typeof rootEl === 'undefined' || !rootEl) return
      if (!S.data.project || writingSession.projectId !== S.data.project.id) {
        if (writingSession.timer) { try { clearInterval(writingSession.timer) } catch { /* ignore */ } }
        writingSession = { projectId: '', chapterId: '', dayKey: '', startedAt: 0, timer: null }
        return
      }
      const el = rootEl.querySelector('.wd-session-timer')
      if (!el) return
      if (!writingSession.startedAt) { el.textContent = ''; return }
      el.textContent = writingSessionLabel()
      el.title = '本次进入本节后的会话计时（只安静记录，不打扰写作；切到别的章节重新计时）'
    }
    /** 进入章节时调用（renderEditorBody 每次重绘都会调用，同一章同一天不会重置）。 */
    function noteWritingSession(chapterId) {
      const pid = S.data.project && S.data.project.id
      if (!pid || !chapterId) return
      const today = typeof localDateKey === 'function' ? localDateKey(new Date()) : new Date().toDateString()
      if (writingSession.projectId === pid && writingSession.chapterId === chapterId && writingSession.dayKey === today && writingSession.startedAt) {
        refreshEditorFootSession()
        return
      }
      if (writingSession.timer) { try { clearInterval(writingSession.timer) } catch { /* ignore */ } }
      writingSession = { projectId: pid, chapterId, dayKey: today, startedAt: Date.now(), timer: setInterval(refreshEditorFootSession, 15000) }
      refreshEditorFootSession()
    }
