/* ───────────────────────── P0-3 行内体检：③ 正文细下划线 + 悬停小卡片 ─────────────────────────
     * 只读提示，不自动改稿：按当前章节本地重算 lintChapterText（不请求服务端、不调用 AI），
     * 用 ProseMirror Decoration 在句内画细下划线；悬停浮出规则、原因与「定位 / 忽略 / 已解决」。
     * 开关默认关闭（S.ui.inlineLint），按项目记在 uiPrefs；关闭时不计算也不挂任何标记。 */

    function inlineLintChapterIssues(chapter) {
      if (!chapter) return []
      const draft = String(chapter.draft || '')
      if (!draft.trim()) return []
      let raw = []
      try {
        raw = lintChapterText(draft, {
          chapterId: chapter.id || '',
          chapterTitle: chapter.title || '',
          terms: textLintTermsOfProject(),
        })
      } catch { return [] }
      try {
        const filtered = textLintApplyPrefs({ issues: raw, total: raw.length, counts: {}, checkedChapters: 1, wordCount: draft.length, termsCount: textLintTermsOfProject().length })
        raw = filtered && Array.isArray(filtered.issues) ? filtered.issues : raw
      } catch { /* 应用偏好读取失败时按原始结果标注 */ }
      return raw.filter(it => !revisionIsHandledStatus(revisionStatusOfLint(it)))
    }

    function inlineLintApplyToEntry(entry) {
      if (!entry || !entry.handle || !entry.handle.view || typeof entry.handle.setLintMarks !== 'function') return
      inlineLintBindHover(entry)
      if (!S.ui.inlineLint) {
        try { entry.handle.setLintMarks({ enabled: false }) } catch { /* ignore */ }
        return
      }
      const chapter = entry.chapter || {}
      const issues = inlineLintChapterIssues(chapter)
      try {
        entry.handle.setLintMarks({ enabled: true, issues, draft: String(chapter.draft || '') })
      } catch { /* 单次绘制失败不影响编辑 */ }
    }

    /** 等编辑停顿后重算本章标记（默认 420ms），避免每个按键都全章扫描。 */
    function scheduleInlineLintRefreshForChapter(cid, delay) {
      if (!S.ui.inlineLint) return
      const entry = S.transient.richChapterEditors && S.transient.richChapterEditors.get ? S.transient.richChapterEditors.get(cid) : null
      const handle = entry && entry.handle
      if (!handle) return
      if (handle.__wdLintTimer) clearTimeout(handle.__wdLintTimer)
      handle.__wdLintTimer = setTimeout(() => {
        handle.__wdLintTimer = 0
        const live = S.transient.richChapterEditors && S.transient.richChapterEditors.get ? S.transient.richChapterEditors.get(cid) : null
        if (!live || live.handle !== handle) return
        inlineLintApplyToEntry(live)
      }, typeof delay === 'number' ? delay : 420)
    }

    function refreshInlineLintMarksForEditors() {
      inlineLintHidePopoverNow()
      const map = S.transient.richChapterEditors
      if (!map || typeof map.forEach !== 'function') return
      map.forEach(entry => { inlineLintApplyToEntry(entry) })
    }

    function inlineLintBindHover(entry) {
      const handle = entry && entry.handle
      if (!handle || !handle.view || !handle.view.dom || handle.__wdLintHoverBound) return
      handle.__wdLintHoverBound = true
      const dom = handle.view.dom
      dom.addEventListener('mouseover', e => {
        if (!S.ui.inlineLint) return
        const mark = e.target && e.target.closest ? e.target.closest('.wd-lint-mark') : null
        if (!mark || !dom.contains(mark)) return
        const idx = Number(mark.getAttribute('data-wd-lint-idx'))
        if (!Number.isFinite(idx)) return
        const issue = typeof handle.getLintIssue === 'function' ? handle.getLintIssue(idx) : null
        if (!issue) return
        inlineLintShowPopover(handle, entry.chapter || {}, issue, idx, mark.getBoundingClientRect())
      })
      dom.addEventListener('mouseout', e => {
        const mark = e.target && e.target.closest ? e.target.closest('.wd-lint-mark') : null
        if (!mark) return
        const to = e.relatedTarget
        const pop = S.transient.inlineLintPop
        if (to && (mark.contains(to) || (pop && pop.el && pop.el.contains(to)))) return
        inlineLintHidePopoverSoon()
      })
      dom.addEventListener('scroll', () => inlineLintHidePopoverNow(), true)
    }

    function inlineLintHidePopoverNow() {
      const pop = S.transient.inlineLintPop
      if (pop && pop.timer) { try { clearTimeout(pop.timer) } catch { /* ignore */ } }
      if (pop && pop.el) { try { if (typeof pop.el.remove === 'function') pop.el.remove(); else if (pop.el.parentNode) pop.el.parentNode.removeChild(pop.el) } catch { /* ignore */ } }
      S.transient.inlineLintPop = null
    }

    function inlineLintHidePopoverSoon() {
      const pop = S.transient.inlineLintPop
      if (!pop) return
      if (pop.timer) { try { clearTimeout(pop.timer) } catch { /* ignore */ } }
      pop.timer = setTimeout(() => {
        const cur = S.transient.inlineLintPop
        if (cur === pop) inlineLintHidePopoverNow()
      }, 160)
    }

    function inlineLintShowPopover(handle, chapter, issue, idx, rect) {
      inlineLintHidePopoverNow()
      const catLabel = issue.categoryLabel || '文字体检'
      const actionBtn = (label, title, cls, onClick) => h('button', {
        type: 'button', class: 'wd-lint-pop-btn' + (cls ? ' ' + cls : ''), title,
        onClick: e => { if (e && e.stopPropagation) e.stopPropagation(); onClick() },
      }, label)
      let el
      const closeAndRefresh = status => revisionSetLintStatus(issue, status, {
        onChanged: () => {
          inlineLintHidePopoverNow()
          refreshInlineLintMarksForEditors()
          if (rootEl && rootEl.querySelector('[data-region="body-checks"]')) refreshRegion('body-checks')
        },
      })
      el = h('div', { class: 'wd-lint-pop', role: 'dialog', 'aria-label': '行内体检提示' },
        h('div', { class: 'wd-lint-pop-head' },
          h('span', { class: 'wd-lint-pop-tag' }, catLabel),
          h('span', { class: 'wd-lint-pop-match' }, issue.match ? `「${issue.match}」` : ''),
          h('button', { type: 'button', class: 'wd-lint-pop-x', title: '关闭提示', 'aria-label': '关闭提示', onClick: () => inlineLintHidePopoverNow() }, ic('close', 11)),
        ),
        h('div', { class: 'wd-lint-pop-problem' }, issue.problem || '文字体检提示'),
        issue.suggestion ? h('div', { class: 'wd-lint-pop-suggest' }, '建议：' + issue.suggestion) : null,
        h('div', { class: 'wd-lint-pop-actions' },
          actionBtn('定位', '选中正文中的问题文字', 'is-primary', () => { try { handle.focusLintIssue(idx) } catch { /* ignore */ } inlineLintHidePopoverNow() }),
          h('span', { class: 'grow' }),
          actionBtn('忽略', '忽略这一条，写入项目修订清单，不再重复报警', '', () => closeAndRefresh('ignored')),
          actionBtn('已解决', '标记为已解决，写入项目修订清单', '', () => closeAndRefresh('resolved')),
        ),
      )
      try {
        document.body.appendChild(el)
        const r = el.getBoundingClientRect ? el.getBoundingClientRect() : { width: 0, height: 0 }
        const vw = (typeof window !== 'undefined' && window.innerWidth) || 1280
        const vh = (typeof window !== 'undefined' && window.innerHeight) || 800
        const left = Math.max(8, Math.min((rect ? rect.left : 40), vw - (r.width || 280) - 8))
        let top = (rect ? rect.bottom : 40) + 8
        if (top + (r.height || 120) > vh - 8) top = Math.max(8, (rect ? rect.top : 40) - (r.height || 120) - 8)
        el.style.left = Math.round(left) + 'px'
        el.style.top = Math.round(top) + 'px'
      } catch { /* 定位失败时仍以默认位置显示 */ }
      el.addEventListener('mouseenter', () => {
        const cur = S.transient.inlineLintPop
        if (cur && cur.el === el && cur.timer) { clearTimeout(cur.timer); cur.timer = 0 }
      })
      el.addEventListener('mouseleave', () => inlineLintHidePopoverSoon())
      S.transient.inlineLintPop = { el, timer: 0, handle }
    }

    function toggleInlineLintMarks() {
      S.ui.inlineLint = !S.ui.inlineLint
      try { saveUiPrefs() } catch { /* ignore */ }
      refreshInlineLintMarksForEditors()
      toast(S.ui.inlineLint ? '已开启体检标记（细下划线只提示，不改稿）' : '已关闭体检标记')
      return S.ui.inlineLint
    }