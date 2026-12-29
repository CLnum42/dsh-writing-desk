    /* ───────────────────────── 写作节奏与统计 + 章节会话计时（第三批 #6） ─────────────────────────
     * 数据来源：GET /projects/:id/stats（服务端按单章保存增量写入 writing-stats.json）。
     * 入口：首页项目卡的节奏行按钮（直接打开该项目统计弹窗，不必先进入项目）、命令面板「写作统计…」。
     * ④ 检查右栏不再放写作节奏（检查页是导出前 QA 队列，批次 4 #4 已移出）。
     * 会话计时：进入 ③ 某节时自动开始，只在底栏角落安静显示「本节 N 分钟」。
     */


    function writingStatsFmt(n) {
      return String(Math.max(0, Math.round(Number(n) || 0))).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
    }

    /** P0-6 计划节奏：项目信息里同时填了计划完成日期与全书目标字数时才计算；只给中性提示，不做倒计时焦虑提醒。 */
    function writingPlanRhythm(dueDate, todayKey, projectTargetWords, totalWords, lang) {
      const planCount = (kind, vars) => writingCountTextFor(lang || (writingLanguageIsEnglish() ? 'en' : 'zh'), kind, vars)
      const raw = String(dueDate || '').trim()
      const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw)
      const today = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(todayKey || '').trim())
      const target = Math.max(0, Math.round(Number(projectTargetWords) || 0))
      if (!dm || !today || target <= 0) return null
      const dueMs = Date.UTC(Number(dm[1]), Number(dm[2]) - 1, Number(dm[3]))
      const todayMs = Date.UTC(Number(today[1]), Number(today[2]) - 1, Number(today[3]))
      if (!isFinite(dueMs) || !isFinite(todayMs)) return null
      const daysLeft = Math.round((dueMs - todayMs) / 86400000)
      const remaining = Math.max(0, target - Math.max(0, Math.round(Number(totalWords) || 0)))
      if (remaining <= 0) {
        return {
          daysLeft, remaining, perDay: 0,
          text: daysLeft >= 0
            ? tr('wstats.daysPlannedFinishBookGoal', { daysLeft: (daysLeft) })
            : tr('wstats.daysPastPlannedFinishBook', { v1: (-daysLeft) }),
        }
      }
      const writingDays = Math.max(1, Math.ceil(Math.max(1, daysLeft) * 5 / 7))
      const perDay = Math.ceil(remaining / writingDays)
      if (daysLeft < 0) {
        return { daysLeft, remaining, perDay, text: planCount('planPastWords', { v1: (-daysLeft), v2: (writingStatsFmt(remaining)), v3: (writingStatsFmt(perDay)) }) }
      }
      if (daysLeft === 0) {
        return { daysLeft, remaining, perDay, text: planCount('planToday', { v1: (writingStatsFmt(remaining)), v2: (writingStatsFmt(perDay)) }) }
      }
      return { daysLeft, remaining, perDay, text: planCount('planWordsLeft', { daysLeft: (daysLeft), v2: (writingStatsFmt(remaining)), v3: (writingStatsFmt(perDay)) }) }
    }

    /** 静默拉取项目写作统计（按项目缓存 15 秒；失败不影响界面，稍后重试）。
     *  pidOpt 可指定任意项目（首页项目卡不必先进入项目）；不传则取当前项目。 */
    function ensureWritingStatsLoaded(force, pidOpt, onDone) {
      const pid = pidOpt || (S.data.project && S.data.project.id)
      if (!pid) return null
      const cache = S.cache.writingStatsCaches[pid] || { at: 0, data: null }
      const fresh = cache.data && Date.now() - cache.at < 15000
      if (!force && fresh) return cache.data
      if (S.cache.writingStatsPending[pid]) {
        if (typeof onDone === 'function') S.cache.writingStatsPending[pid].push(onDone)
        return cache.data
      }
      const waiters = typeof onDone === 'function' ? [onDone] : []
      S.cache.writingStatsPending[pid] = waiters
      const flush = () => {
        for (const fn of waiters) { try { fn() } catch { /* ignore */ } }
      }
      fetchWritingStatsRequest(pid).then(r => {
        delete S.cache.writingStatsPending[pid]
        S.cache.writingStatsCaches[pid] = { at: Date.now(), data: r }
        if (S.transient.writingStatsModal && S.transient.writingStatsModal.projectId === pid && S.transient.writingStatsModal.waiting) {
          S.transient.writingStatsModal = { ...S.transient.writingStatsModal, loading: false, waiting: false, error: '', data: r }
          paintWritingStatsModal()
        }
        flush()
      }).catch(() => {
        delete S.cache.writingStatsPending[pid]
        S.cache.writingStatsCaches[pid] = { at: Date.now(), data: cache.data || null }
        if (S.transient.writingStatsModal && S.transient.writingStatsModal.projectId === pid && S.transient.writingStatsModal.waiting) {
          S.transient.writingStatsModal = { ...S.transient.writingStatsModal, loading: false, waiting: false, error: tr('wstats.failedLoadWritingStats') }
          paintWritingStatsModal()
        }
        flush()
      })
      return cache.data
    }

    /** 打开「写作节奏与统计」弹窗：可传 pid / 项目名（首页项目卡直接打开该项目，不必先进入项目）；不传则为当前项目。 */
    function openWritingStatsModal(pidOpt, nameOpt) {
      const pid = pidOpt || (S.data.project && S.data.project.id)
      if (!pid) return
      let projectName = nameOpt || ''
      if (!projectName && S.data.project && S.data.project.id === pid) projectName = S.data.project.name || ''
      if (!projectName && Array.isArray(S.data.projects)) {
        const hit = S.data.projects.find(x => x && x.id === pid)
        if (hit && hit.name) projectName = hit.name
      }
      const cached = S.cache.writingStatsCaches[pid] && S.cache.writingStatsCaches[pid].data
      S.transient.writingStatsModal = { projectId: pid, projectName, loading: !cached, waiting: true, error: '', data: cached || null }
      const body = h('div', { class: 'wd-ws-modal' })
      const overlay = showModal({
        title: tr('wstats.writingRhythmStats'),
        width: 800,
        content: body,
        footer: [h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, tr('modal.gotIt'))],
        onClose: () => { S.transient.writingStatsModal = null; S.transient.writingStatsBodyEl = null },
      })
      S.transient.writingStatsBodyEl = overlay.querySelector('.wd-modal-body')
      paintWritingStatsModal()
      // 始终强制刷新一次，拿到刚刚保存的最新字数；有缓存时先显示缓存再静默更新
      if (S.cache.writingStatsCaches[pid]) S.cache.writingStatsCaches[pid] = { at: 0, data: cached || null }
      const fresh = ensureWritingStatsLoaded(true, pid)
      if (fresh && S.transient.writingStatsModal && S.transient.writingStatsModal.projectId === pid && S.transient.writingStatsModal.loading) {
        S.transient.writingStatsModal = { ...S.transient.writingStatsModal, loading: false }
        paintWritingStatsModal()
      }
    }

    function paintWritingStatsModal() {
      const st = S.transient.writingStatsModal
      if (!st || !S.transient.writingStatsBodyEl) return
      if (st.loading && !st.data) {
        S.transient.writingStatsBodyEl.replaceChildren(h('div', { class: 'wd-ws-empty' }, tr('review.gatheringWritingRhythm')))
        return
      }
      if (st.error && !st.data) {
        S.transient.writingStatsBodyEl.replaceChildren(
          h('div', { class: 'wd-audit-err' }, st.error),
          h('div', { class: 'wd-form-hint' }, tr('wstats.failedLoadWritingStatsBody')),
        )
        return
      }
      const curProj = S.data && S.data.project
      const projHit = S.data && Array.isArray(S.data.projects) ? S.data.projects.find(x => x && x.id === st.projectId) : null
      const stLang = (curProj && curProj.id === st.projectId ? curProj.language : (projHit && projHit.language)) === 'en' ? 'en' : 'zh'
      const stCount = (kind, vars) => writingCountTextFor(stLang, kind, vars)
      const d = st.data || {}
      const days = Array.isArray(d.days30) ? d.days30 : []
      const chapters = Array.isArray(d.chapters) ? d.chapters : []
      const maxDay = Math.max(1, ...days.map(x => Number(x.words) || 0))
      const summary = h('div', { class: 'wd-ws-summary' },
        st.projectName ? h('div', { class: 'wd-ws-proj', dataset: { wsProject: '1' } }, tr('wstats.project', { projectName: (st.projectName) })) : null,
        h('div', { class: 'wd-ws-today' },
          h('b', null, d.todayWords > 0 ? stCount('statsToday', { v1: (writingStatsFmt(d.todayWords)) }) : tr('home.todayNone')),
          d.streakDays > 0 ? h('span', { class: 'wd-ws-streak' }, ic('spark', 12), tr('wstats.dayStreak', { streakDays: (d.streakDays) })) : h('span', { class: 'wd-ws-streak idle' }, tr('wstats.writeFirstParagraphTrackingBegins')),
        ),
        h('div', { class: 'wd-ws-sub' }, stCount('statsLast30', { v1: (writingStatsFmt(d.totalWords30)), v2: (d.activeDays30 || 0), v3: (writingStatsFmt(d.totalWords)), v4: (d.targetWords ? stCount('statsGoal', { v1: (writingStatsFmt(d.targetWords)) }) : '') })),
        (() => {
          const plan = writingPlanRhythm(d.dueDate, d.todayKey, d.projectTargetWords, d.totalWords, stLang)
          return plan ? h('div', { class: 'wd-ws-plan', dataset: { wsPlan: '1' } }, ic('bookOpen', 12), h('span', null, plan.text)) : null
        })(),
      )
      const hasAny = (d.totalWords30 || 0) > 0 || (d.totalDays || 0) > 0
      const bars = h('div', { class: 'wd-ws-bars', role: 'img', 'aria-label': stCount('statsChartAria') },
        days.map(day => {
          const w = Number(day.words) || 0
          const pct = w > 0 ? Math.max(6, Math.round(w / maxDay * 100)) : 0
          return h('div', { class: 'wd-ws-barcol' + (day.isToday ? ' is-today' : '') + (w > 0 ? ' has' : ''), title: (w > 0 ? String(stCount('statsDay', { date: day.date, v1: writingStatsFmt(w) })) : tr('wstats.dayCellEmpty')) },
            h('div', { class: 'wd-ws-bar', style: { height: pct + '%' } }),
          )
        }),
      )
      const axis = days.length ? h('div', { class: 'wd-ws-axis' },
        h('span', null, days[0].date.slice(5)),
        h('span', null, days[Math.floor(days.length / 2)].date.slice(5)),
        h('span', null, tr('awsp.today')),
      ) : null
      const daysSection = h('div', { class: 'wd-ws-sec' },
        h('div', { class: 'wd-ws-sec-h' }, h('span', null, tr('review.lastDays')), h('span', { class: 'wd-ws-sec-sub' }, maxDay > 1 ? stCount('statsBestDay', { v1: (writingStatsFmt(maxDay)) }) : '')),
        bars, axis,
      )
      const maxCh = Math.max(1, ...chapters.map(x => Number(x.words) || 0))
      const chapterRows = chapters.length
        ? chapters.map(ch => {
            const w = Number(ch.words) || 0
            return h('div', { class: 'wd-ws-chrow' + (w ? '' : ' is-empty'), style: { paddingLeft: (Number(ch.depth) || 0) * 12 + 'px' }, title: writingCountTextFor(stLang, 'statsWords', { title: (ch.title), v2: (writingStatsFmt(w)), v3: (ch.targetWords ? stCount('statsGoal', { v1: (writingStatsFmt(d.targetWords)) }) : '') }) },
              h('span', { class: 'wd-ws-chtitle' }, ch.title),
              h('span', { class: 'wd-ws-chtrack' }, h('i', { style: { width: (w ? Math.max(2, Math.round(w / maxCh * 100)) : 0) + '%' } })),
              h('span', { class: 'wd-ws-chnum' }, writingStatsFmt(w)),
            )
          })
        : [h('div', { class: 'wd-ws-empty-inline' }, tr('outline.noSectionsYet'))]
      const chaptersSection = h('div', { class: 'wd-ws-sec' },
        h('div', { class: 'wd-ws-sec-h' }, h('span', null, stCount('statsWordDist')), h('span', { class: 'wd-ws-sec-sub' }, tr('wstats.sections', { n: (chapters.length) }))),
        h('div', { class: 'wd-ws-chlist' }, chapterRows),
      )
      const slots = typeof WRITING_SLOTS !== 'undefined' ? WRITING_SLOTS : []
      const slotTotals = d.slotTotals || {}
      const maxSlot = Math.max(1, ...slots.map(s => Number(slotTotals[s.key]) || 0))
      const hourSection = h('div', { class: 'wd-ws-sec' },
        h('div', { class: 'wd-ws-sec-h' },
          h('span', null, tr('wstats.preferredWritingTimeSlots')),
          h('span', { class: 'wd-ws-sec-sub' }, d.preferredSlot ? tr('wstats.usuallyWriteDuring', { preferredSlot: (d.preferredSlot) }) : tr('wstats.notEnoughRecordsYet')),
        ),
        h('div', { class: 'wd-ws-slots' }, slots.map(slot => {
          const w = Number(slotTotals[slot.key]) || 0
          const on = d.preferredSlot === slot.label && w > 0
          return h('div', { class: 'wd-ws-slot' + (on ? ' is-best' : ''), title: writingCountTextFor(stLang, 'statsWords2', { label: (slot.label), v2: (writingStatsFmt(w)) }) },
            h('span', { class: 'wd-ws-slot-label' }, slot.label),
            h('span', { class: 'wd-ws-slot-track' }, h('i', { style: { width: (w ? Math.max(4, Math.round(w / maxSlot * 100)) : 0) + '%' } })),
            h('span', { class: 'wd-ws-slot-num' }, writingStatsFmt(w)),
          )
        })),
      )
      S.transient.writingStatsBodyEl.replaceChildren(...[
        summary,
        hasAny ? null : h('div', { class: 'wd-ws-empty' }, tr('wstats.noWritingLogYetStart')),
        daysSection, chaptersSection, hourSection,
      ].filter(Boolean))
    }

    /* ── 会话计时：进入 ③ 章节自动开始，只安静显示在底栏角落 ── */

    function writingSessionMinutes() {
      return S.transient.writingSession.startedAt ? Math.max(0, Math.floor((Date.now() - S.transient.writingSession.startedAt) / 60000)) : 0
    }
    function writingSessionCurrentWords() {
      const id = S.transient.writingSession.chapterId
      if (!id) return 0
      const hit = findChapter(S.data.outline || [], id)
      return hit ? chapterUnitWords(hit.node) : 0
    }
    function writingSessionDelta() {
      if (!S.transient.writingSession.startedAt) return 0
      return writingSessionCurrentWords() - (Number(S.transient.writingSession.baselineWords) || 0)
    }
    function writingSessionLabel() {
      const m = writingSessionMinutes()
      const d = writingSessionDelta()
      const deltaTxt = d < 0 ? writingCountText('sessionMinus', { n: writingStatsFmt(Math.abs(d)) }) : writingCountText('sessionPlus', { n: writingStatsFmt(d) })
      const timeTxt = m >= 60 ? tr('wstats.sectionHMin', { h: Math.floor(m / 60), m: m % 60 }) : tr('wstats.sectionMin', { m })
      return `${timeTxt} · ${deltaTxt}`
    }
    function refreshEditorFootSession() {
      if (typeof rootEl === 'undefined' || !rootEl) return
      if (!S.data.project || S.transient.writingSession.projectId !== S.data.project.id) {
        if (S.transient.writingSession.timer) { try { clearInterval(S.transient.writingSession.timer) } catch { /* ignore */ } }
        S.transient.writingSession = { projectId: '', chapterId: '', dayKey: '', startedAt: 0, baselineWords: 0, timer: null }
        return
      }
      const el = rootEl.querySelector('.wd-session-timer')
      if (!el) return
      if (!S.transient.writingSession.startedAt) { el.textContent = ''; return }
      const txt = writingSessionLabel()
      if (el.textContent !== txt) el.textContent = txt
      el.title = writingCountText('statsSessionHint')
    }
    /** 进入章节时调用（renderEditorBody 每次重绘都会调用，同一章同一天不会重置）。 */
    function noteWritingSession(chapterId) {
      const pid = S.data.project && S.data.project.id
      if (!pid || !chapterId) return
      const today = localDateKey(new Date())
      if (S.transient.writingSession.projectId === pid && S.transient.writingSession.chapterId === chapterId && S.transient.writingSession.dayKey === today && S.transient.writingSession.startedAt) {
        refreshEditorFootSession()
        return
      }
      if (S.transient.writingSession.timer) { try { clearInterval(S.transient.writingSession.timer) } catch { /* ignore */ } }
      const hit = findChapter(S.data.outline || [], chapterId)
      const baselineWords = hit ? chapterUnitWords(hit.node) : 0
      S.transient.writingSession = { projectId: pid, chapterId, dayKey: today, startedAt: Date.now(), baselineWords, timer: setInterval(refreshEditorFootSession, 15000) }
      refreshEditorFootSession()
    }
