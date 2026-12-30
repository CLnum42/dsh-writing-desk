    function renderBodyWorkspace() {
      const showLeft = S.ui.leftOpen && !S.ui.focusMode
      const showRight = S.ui.bodyPane !== false && S.ui.rightOpen && !S.ui.focusMode
      const awDock = assistantV2DockedRail()
      const aiwSlot = typeof aiwSlotInFlow === 'function' && aiwSlotInFlow()
      return h('div', { class: 'wd-ws body' + (S.ui.focusMode ? ' focus' : '') + (aiwSlot ? ' has-aiw-slot' : '') },
        // 栏开着：把手骑在分隔条上；栏收起（含专注模式）：把手贴工作区边缘——位置恒定
        showLeft ? [renderBodyOutlineNav(), renderPaneSplitter('left')] : renderPaneEdge('left'),
        h('div', { class: 'wd-center wd-body-center', 'data-region': 'center' }, renderBodyCenter()),
        aiwSlot ? [renderPaneSplitter(awDock ? 'ai' : 'right'), renderAiWSlot()] : awDock ? [renderPaneSplitter('ai'), renderAssistantV2DockPane()] : (showRight ? [renderPaneSplitter('right'), renderBodyChecks()] : renderPaneEdge('right')),
        S.ui.focusMode ? renderFocusOverlay('left', renderBodyOutlineNav()) : null,
        S.ui.focusMode ? renderFocusOverlay('right', renderBodyChecks()) : null,
        S.ui.focusMode ? renderFocusDock() : null,
        renderHistoryDrawer(),
      )
    }

    /* —— 聚焦 / 跳转 —— */

    /** 聚焦某一节：把它设为活动节点，选区工具条 / 引用选择器 / AI 修订继续按章节工作。 */
    function bodyActivate(id) {
      if (!id) return
      if (S.ui.selectedChapterId !== id) {
        S.ui.selectedChapterId = id
        expandAncestors(id)
      }
      { try { rememberWritingCaret(id) } catch { /* ignore */ } }
      { try { noteWritingSession(id) } catch { /* ignore */ } }
      S.transient.bodyFocusId = id
      bodyMarkActive()
    }

    /** 只切换左栏大纲与右栏「各节状态」的高亮，不重绘（输入时不能重建 DOM）。 */
    function bodyMarkActive() {
      if (!rootEl) return
      const id = bodyActiveId()
      let found = false
      for (const row of rootEl.querySelectorAll('.wd-body-nav-row')) {
        const on = row.getAttribute('data-chapter-id') === id
        row.classList.toggle('active', on)
        if (on) found = true
      }
      // 右栏「各节状态」同样跟随当前聚焦节（只切 class，不重绘）；没有聚焦节时与渲染口径一致，回退到第一节
      let rid = id
      if (!rid) { const flat = bodyFlat(); rid = flat.length ? flat[0].node.id : null }
      for (const row of rootEl.querySelectorAll('.wd-body-checks .wd-body-stat-row')) {
        row.classList.toggle('on', row.getAttribute('data-chapter-id') === rid)
      }
      // 活动节被折叠的父节点挡住了：只重画左栏大纲（不动纸面），让这一行重新出现
      if (id && !found && rootEl.querySelector('[data-region="outline"]')) {
        try { refreshRegion('outline') } catch { /* ignore */ }
      }
    }

    /** 规范检查动作里离开弹层：若总览的「规范检查」开着，连它上面的嵌套弹窗一起关掉；否则只关最上层。 */
    function dismissChecksUi() {
      try {
        if (typeof document !== 'undefined' && document.querySelector && document.querySelector('[data-region="overview-checks"]')) closeAllModals()
        else closeModal(true)
      } catch { /* ignore */ }
    }

    /** 重新绘制规范检查界面：总览打开时刷新总览页，否则刷新 ④ 右栏。 */
    function refreshChecksSurface() {
      try {
        if (typeof document !== 'undefined' && document.querySelector && document.querySelector('[data-region="overview-checks"]')) { refreshRegion('overview-checks'); return }
        if (rootEl && rootEl.querySelector('[data-region="body-checks"]')) refreshRegion('body-checks')
      } catch { /* ignore */ }
    }

    /** 规范检查里点击章节 / 条目：关掉弹层，在全稿模式下定位到该节；在 ③ / ① 则进入该章编辑。 */
    function checksOpenChapter(id) {
      if (!id) return false
      dismissChecksUi()
      if (S.ui.mode === 'body') { try { bodyJumpTo(id) } catch { /* ignore */ } return true }
      if (S.ui.mode !== 'write') { try { setSeg('draft') } catch { S.ui.mode = 'write'; render() } }
      if (S.ui.selectedChapterId !== id) { try { selectChapter(id) } catch { /* ignore */ } }
      return true
    }

    function bodyJumpTo(id) {
      if (!rootEl || !id) return
      if (!S.transient.bodyMounted.has(id)) { S.transient.bodyMounted.add(id); bodyRemountSection(id) }
      bodyActivate(id)
      const sec = rootEl.querySelector(`.wd-body-sec[data-chapter-id="${id}"]`)
      if (sec) {
        if (typeof sec.scrollIntoView === 'function') sec.scrollIntoView({ block: 'start' })
        else { const sc = rootEl.querySelector('.wd-body-scroll'); if (sc) sc.scrollTop = sec.offsetTop || 0 }
      }
      const ta = draftTextareaOf(id)
      if (ta) { try { ta.focus({ preventScroll: true }) } catch { /* ignore */ } }
      else { try { focusRichBodyEditor(id) } catch { /* ignore */ } }
    }

    /** 在全稿某节的富文本编辑器里选中体检命中的那一处文字：按草稿 start 对应的出现序号映射，失败时按唯一/首次命中兜底。 */
    function bodyLocateLintInRichEditor(chapterId, issue) {
      const entry = S.transient.richChapterEditors && S.transient.richChapterEditors.get
        ? S.transient.richChapterEditors.get(chapterId) : null
      const view = entry && entry.handle && entry.handle.view
      if (!view || !view.state || !view.state.doc) return false
      const hit = findChapter(S.data.outline || [], chapterId)
      const draft = String(hit && hit.node ? hit.node.draft || '' : '')
      let range = null
      try {
        const docJson = typeof view.state.doc.toJSON === 'function' ? view.state.doc.toJSON() : view.state.doc
        const mapped = mapLintIssuesToDoc(docJson, draft, [issue])
        if (mapped && mapped.length) range = { from: mapped[0].from, to: mapped[0].to }
      } catch { /* fall through */ }
      if (!range) {
        const match = String(issue && (issue.match || issue.quote) || '')
        if (!match) return false
        const chars = []
        const poses = []
        try {
          view.state.doc.descendants((node, pos) => {
            if (node && node.isText && node.text) {
              for (let i = 0; i < node.text.length; i++) { chars.push(node.text[i]); poses.push(pos + i) }
            } else if (node && node.type && node.type.name === 'hard_break') { chars.push(' '); poses.push(pos) }
          })
        } catch { return false }
        const joined = chars.join('')
        const occ = []
        let i = 0
        while ((i = joined.indexOf(match, i)) >= 0) { occ.push(i); i += match.length }
        if (!occ.length) return false
        let idx = occ[0]
        if (occ.length > 1) {
          const start = Number(issue && issue.start)
          let ordinal = 0
          if (Number.isFinite(start) && start >= 0 && draft.slice(start, start + match.length) === match) {
            let k = 0
            while ((k = draft.indexOf(match, k)) >= 0 && k < start) { ordinal++; k += match.length }
          }
          idx = occ[Math.min(ordinal, occ.length - 1)]
        }
        const from = poses[idx]
        const end = poses[idx + match.length - 1]
        if (from == null || end == null) return false
        range = { from, to: end + 1 }
      }
      try {
        if (!(selectRichEditorRange(entry.handle, range.from, range.to, false) || selectRichTextRangeFallback(view, range.from, range.to))) return false
        try { if (entry.handle.focus) entry.handle.focus() } catch { /* ignore */ }
        return true
      } catch { return false }
    }

    /** Markdown 文本框兜底：按 lint 的 start / match 选中并滚到中央。 */
    function bodyLocateLintInTextarea(chapterId, issue) {
      const ta = draftTextareaOf(chapterId)
      if (!ta || typeof ta.value !== 'string') return false
      const draft = String(ta.value || '')
      const match = String(issue && issue.match || '')
      if (!match) return false
      let start = Number(issue && issue.start)
      if (!Number.isFinite(start) || start < 0 || draft.slice(start, start + match.length) !== match) {
        let ordinal = 0
        if (Number.isFinite(start) && start >= 0) {
          let k = 0
          while ((k = draft.indexOf(match, k)) >= 0 && k < start) { ordinal++; k += match.length }
        }
        let k = 0
        start = -1
        for (let n = 0; n <= ordinal; n++) {
          start = draft.indexOf(match, k)
          if (start < 0) break
          k = start + match.length
        }
      }
      if (start < 0) return false
      const end = start + match.length
      try { ta.focus() } catch { /* ignore */ }
      try { if (typeof ta.setSelectionRange === 'function') ta.setSelectionRange(start, end) } catch { /* ignore */ }
      const h = findChapter(S.data.outline || [], chapterId)
      S.transient.sel = { chapterId, start, end, text: match, draft: String(h && h.node ? h.node.draft || draft : draft) }
      try { if (typeof ta.scrollIntoView === 'function') ta.scrollIntoView({ block: 'center' }) } catch { /* ignore */ }
      return true
    }

    /** ④ 全稿视图内跳到体检问题：保持在全稿，不切回 ③ 章节视图；富文本挂载需要一点时间时短轮询重试。 */
    function bodyJumpToLintIssue(issue) {
      if (!rootEl || !issue || !issue.chapterId) return false
      const id = issue.chapterId
      if (!S.transient.bodyMounted.has(id)) { S.transient.bodyMounted.add(id); bodyRemountSection(id) }
      bodyActivate(id)
      const sec = rootEl.querySelector(`.wd-body-sec[data-chapter-id="${id}"]`)
      if (sec) {
        if (typeof sec.scrollIntoView === 'function') sec.scrollIntoView({ block: 'start' })
        else { const sc = rootEl.querySelector('.wd-body-scroll'); if (sc) sc.scrollTop = sec.offsetTop || 0 }
      }
      let tries = 15
      const attempt = () => {
        if (bodyLocateLintInRichEditor(id, issue)) return
        if (bodyLocateLintInTextarea(id, issue)) return
        if (--tries > 0) setTimeout(attempt, 40)
      }
      attempt()
      return true
    }

    /** ④ 全稿右栏切到「引用」页签；右栏收起时一并打开，并高亮对应引用条目（如果有）。 */
    function bodyShowCitationRefsPane(key) {
      const structural = !S.ui.rightOpen || S.ui.focusMode || S.ui.bodyPane === false
      S.ui.rightOpen = true
      if (S.transient.panePrefs && typeof S.transient.panePrefs === 'object') S.transient.panePrefs.right = true
      S.ui.focusMode = false
      S.ui.bodyPane = true
      S.ui.bodyRightTab = 'cites'
      saveUiPrefs()
      if (structural) render()
      else if (rootEl && rootEl.querySelector('[data-region="body-checks"]')) refreshRegion('body-checks')
      else render()
      if (!key) return
      setTimeout(() => {
        try {
          const targets = rootEl ? Array.from(rootEl.querySelectorAll('.wd-cite-row')).filter(el => el.getAttribute('data-cite-key') === key) : []
          for (const el of targets) {
            if (typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'center', behavior: 'smooth' })
            el.classList.add('is-cite-target')
            const item = typeof el.closest === 'function' ? el.closest('.wd-cite-item') : null
            if (item) item.classList.add('is-cite-target')
            setTimeout(() => {
              try { el.classList.remove('is-cite-target'); if (item) item.classList.remove('is-cite-target') } catch { /* ignore */ }
            }, 2200)
          }
        } catch { /* ignore */ }
      }, 60)
    }

    /** 在全稿某节里定位引用键：富文本找含该键的引用节点并闪烁高亮；文本框兜底选中对应的 `[[cite:…]]` 标记。ordinal 指定该节内第几处（从 0 起，默认首次）。 */
    function bodyLocateCitationInBody(chapterId, key, ordinal = 0) {
      if (!rootEl || !key) return false
      const target = Math.max(0, Number(ordinal) || 0)
      const sec = rootEl.querySelector(`.wd-body-sec[data-chapter-id="${chapterId}"]`)
      if (sec) {
        let hitEl = null
        let firstHit = null
        let seen = 0
        try {
          for (const el of sec.querySelectorAll('.wd-rd-cite[data-cite-key]')) {
            if (splitCiteKeys(el.getAttribute('data-cite-key') || '').indexOf(key) < 0) continue
            if (!firstHit) firstHit = el
            if (seen === target) { hitEl = el; break }
            seen++
          }
        } catch { /* ignore */ }
        hitEl = hitEl || firstHit
        if (hitEl) {
          if (typeof hitEl.scrollIntoView === 'function') hitEl.scrollIntoView({ block: 'center' })
          hitEl.classList.remove('is-cite-target', 'is-cite-located')
          try { void hitEl.offsetWidth } catch { /* ignore */ }
          hitEl.classList.add('is-cite-target', 'is-cite-located')
          // 定位后保持一段显眼的高亮（背景 + 外圈），不只靠 1.7s 的闪烁动画
          setTimeout(() => { try { hitEl.classList.remove('is-cite-target', 'is-cite-located') } catch { /* ignore */ } }, 3600)
          return true
        }
      }
      const ta = draftTextareaOf(chapterId)
      if (!ta || typeof ta.value !== 'string') return false
      const draft = String(ta.value || '')
      const re = /\[\[cite:([^\]]+)\]\]/g
      let m
      let chosen = null
      let seen = 0
      while ((m = re.exec(draft))) {
        if (splitCiteKeys(m[1]).indexOf(key) < 0) continue
        if (!chosen) chosen = m
        if (seen === target) { chosen = m; break }
        seen++
      }
      if (!chosen) return false
      {
        const start = chosen.index
        const end = start + chosen[0].length
        try { ta.focus() } catch { /* ignore */ }
        try { if (typeof ta.setSelectionRange === 'function') ta.setSelectionRange(start, end) } catch { /* ignore */ }
        const h = findChapter(S.data.outline || [], chapterId)
        S.transient.sel = { chapterId, start, end, text: chosen[0], draft: String(h && h.node ? h.node.draft || draft : draft) }
        try { if (typeof ta.scrollIntoView === 'function') ta.scrollIntoView({ block: 'center' }) } catch { /* ignore */ }
        return true
      }
    }

    /** ④ 全稿视图内定位引用问题：保持在全稿，切到右栏「引用」页签，并滚动高亮对应引用处。 */
    function bodyJumpToCiteIssue(item) {
      if (!rootEl || !item || !item.chapterId) return false
      const id = item.chapterId
      const key = String(item.key || '')
      const ordinal = Math.max(0, Number(item.ordinal || 0) || 0)
      bodyShowCitationRefsPane(key)
      if (!S.transient.bodyMounted.has(id)) { S.transient.bodyMounted.add(id); bodyRemountSection(id) }
      bodyActivate(id)
      const sec = rootEl.querySelector(`.wd-body-sec[data-chapter-id="${id}"]`)
      if (sec) {
        if (typeof sec.scrollIntoView === 'function') sec.scrollIntoView({ block: 'start' })
        else { const sc = rootEl.querySelector('.wd-body-scroll'); if (sc) sc.scrollTop = sec.offsetTop || 0 }
      }
      // ④ 全稿是懒挂载：节刚滚进视口时富文本还没挂好，定位要等挂载完成再高亮；最多等约 4 秒
      let tries = 40
      const attempt = () => {
        if (bodyLocateCitationInBody(id, key, ordinal)) return
        if (--tries > 0) setTimeout(attempt, 100)
      }
      attempt()
      return true
    }

    /* —— 懒挂载 ——
     *
     * 关键约束：外层 <section> 节点必须稳定，只替换内层 [data-region="body:<id>"] 的内容。
     * 之前整节 replaceWith 会让 IntersectionObserver 仍持有旧节点，旧节点离场回调把刚挂上的
     * 新节又卸载掉，形成「挂载 → 卸载 → 再挂载」的振荡：占位高度被写成 132px、滚动条跳动、
     * 正文被截断。这里改用稳定的观察目标，并在改动高度时锚定当前可见节，避免滚动位置漂移。
     */

    /** 只刷新一节的内层内容；外层 section 与观察目标保持不变。 */
    function bodyPaintSection(id) {
      if (!rootEl) return
      const sec = rootEl.querySelector(`.wd-body-sec[data-chapter-id="${id}"]`)
      if (!sec) return
      const host = sec.querySelector(`[data-region="body:${id}"]`)
      if (!host) return
      const mounted = S.transient.bodyMounted.has(id)
      sec.classList.toggle('is-mounted', mounted)
      sec.classList.toggle('is-lazy', !mounted)
      { try { destroyRichEditors(host) } catch { /* ignore */ } }
      host.innerHTML = ''
      appendChildren(host, [renderBodySectionInner(id)])
    }

    /** 改动某节前记录第一个可见节的屏幕位置，改完后补回 scrollTop，避免挂载 / 卸载导致画面跳动。 */
    function bodyKeepScroll(change) {
      const scroller = rootEl ? rootEl.querySelector('.wd-body-scroll') : null
      if (!scroller || typeof scroller.getBoundingClientRect !== 'function') { change(); return }
      const scRect = scroller.getBoundingClientRect()
      let anchor = null
      let topBefore = null
      for (const sec of scroller.querySelectorAll('.wd-body-sec')) {
        const r = sec.getBoundingClientRect()
        if (r.bottom > scRect.top + 1) { anchor = sec; topBefore = r.top; break }
      }
      change()
      if (anchor && anchor.parentElement && topBefore !== null) {
        const delta = anchor.getBoundingClientRect().top - topBefore
        if (Math.abs(delta) > 0.5) scroller.scrollTop += delta
      }
    }

    function bodyRemountSection(id) {
      bodyPaintSection(id)
    }

    function bodyMount(id) {
      if (S.transient.bodyMounted.has(id)) return
      bodyKeepScroll(() => {
        S.transient.bodyMounted.add(id)
        bodyPaintSection(id)
      })
    }

    function bodyUnmount(id) {
      if (!S.transient.bodyMounted.has(id) || !rootEl) return
      const sec = rootEl.querySelector(`.wd-body-sec[data-chapter-id="${id}"]`)
      // 正在这一节里打字：宁可多留一会儿，也不要把光标所在的面拆掉
      if (sec && document.activeElement && sec.contains(document.activeElement)) return
      const write = sec ? sec.querySelector('.wd-body-write') : null
      const ta = sec ? sec.querySelector('.wd-body-draft') : null
      const hgt = Math.max(write && write.offsetHeight ? write.offsetHeight : 0, ta && ta.offsetHeight ? ta.offsetHeight : 0)
      if (hgt) S.transient.bodyHeights.set(id, hgt)
      bodyKeepScroll(() => {
        S.transient.bodyMounted.delete(id)
        bodyPaintSection(id)
      })
    }

    function bodyMountAll() {
      let changed = false
      for (const x of bodyFlat()) if (!S.transient.bodyMounted.has(x.node.id)) { S.transient.bodyMounted.add(x.node.id); changed = true }
      if (!changed || !rootEl) return
      for (const x of bodyFlat()) bodyPaintSection(x.node.id)
    }

    function bodyObserve(scroller) {
      if (!rootEl || disposed || !bodyMode()) return
      if (typeof IntersectionObserver !== 'function') { bodyMountAll(); return }
      if (S.transient.bodyObserver) { try { S.transient.bodyObserver.disconnect() } catch { /* ignore */ } S.transient.bodyObserver = null }
      S.transient.bodyObserver = new IntersectionObserver(entries => {
        for (const en of entries) {
          const target = en.target
          const id = target && target.getAttribute ? target.getAttribute('data-chapter-id') : null
          if (!id) continue
          // 忽略已经被移出文档 / 已被替换的旧节点回调，避免卸载刚挂好的新编辑面
          if (typeof target.isConnected === 'boolean' && !target.isConnected) continue
          const current = rootEl ? rootEl.querySelector(`.wd-body-sec[data-chapter-id="${id}"]`) : null
          if (!current || current !== target) continue
          if (en.isIntersecting) bodyMount(id)
          else bodyUnmount(id)
        }
      }, { root: scroller, rootMargin: `${BODY_MOUNT_MARGIN}px 0px` })
      for (const sec of scroller.querySelectorAll('.wd-body-sec')) {
        try { S.transient.bodyObserver.observe(sec) } catch { /* ignore */ }
      }
    }

    /* —— 就地刷新（不重建编辑面，不打断输入） —— */

    function refreshBodyMeta(chapterId, opts = {}) {
      if (!rootEl || !bodyMode()) return
      const id = chapterId || bodyActiveId()
      const hit = id ? findChapter(S.data.outline || [], id) : null
      if (hit) {
        const words = chapterWords(hit.node)
        const sec = rootEl.querySelector(`.wd-body-sec[data-chapter-id="${id}"]`)
        if (sec) {
          const w = sec.querySelector('.wd-body-words')
          if (w) w.textContent = (writingCountText('short', { words: (words) }))
          const dot = sec.querySelector('.wd-body-h .wd-dot')
          if (dot) setStatusDot(dot, hit.node)
        }
        const row = rootEl.querySelector(`.wd-body-nav-row[data-chapter-id="${id}"]`)
        if (row) {
          const rw = row.querySelector('.wd-body-nav-w')
          if (rw) rw.textContent = (words ? (writingCountText('short', { words: (words) })) : '')
          const rd = row.querySelector('.wd-dot')
          if (rd) setStatusDot(rd, hit.node)
        }
      }
      if (rootEl) {
        const flatNow = bodyFlat()
        const totalW = flatNow.reduce((sum, x) => sum + chapterWords(x.node), 0)
        const allTargetedNow = flatNow.length > 0 && flatNow.every(x => (Number(x.node.targetWords) || 0) > 0)
        const totalTarget = allTargetedNow ? flatNow.reduce((sum, x) => sum + (Number(x.node.targetWords) || 0), 0) : 0
        refreshEditorFootWords(rootEl.querySelector('.wd-body-foot'), totalW, totalTarget)
        { try { refreshEditorFootSession() } catch { /* ignore */ } }
        syncCommitButton(rootEl.querySelector('.wd-body-totalbar .wd-commit-btn'), commitHasChanges(flatNow))
      }
      // 引用检查 / 全稿字数要扫全部章节：防抖后刷新底栏检查数与右栏（写注释正文时跳过，避免重建卡片打断输入）
      if (opts.skipPane) return
      if (S.transient.bodyChecksTimer) clearTimeout(S.transient.bodyChecksTimer)
      S.transient.bodyChecksTimer = setTimeout(() => {
        S.transient.bodyChecksTimer = null
        if (!rootEl || disposed || !bodyMode()) return
        refreshEditorFootIssues(rootEl.querySelector('.wd-body-foot'), clientIssues())
        refreshFlowNavBadges()
        if (!rootEl.querySelector('[data-region="body-checks"]')) return
        refreshRegion('body-checks')
      }, 400)
    }

    /** 宽度变化后把所有已挂载的镜像层重新对齐一次。 */
    function refreshBodyMirrors() {
      if (!rootEl || !bodyMode()) return
      for (const x of bodyFlat()) if (S.transient.bodyMounted.has(x.node.id)) refreshPaperMirror(x.node.id)
    }

    /** 插件卸载时清空正文连续视图的挂载缓存，避免重新挂载后拿旧节点 id 跳过挂载。 */
    function resetBodyRuntime() {
      if (S.transient.bodyObserver) { try { S.transient.bodyObserver.disconnect() } catch { /* ignore */ } S.transient.bodyObserver = null }
      if (S.transient.bodyChecksTimer) { clearTimeout(S.transient.bodyChecksTimer); S.transient.bodyChecksTimer = null }
      S.transient.bodyMounted.clear()
      S.transient.bodyHeights.clear()
      S.transient.bodyCacheKey = null
      S.transient.bodyCiteOpen = ''
      { try { clearMirrorTimers() } catch { /* ignore */ } }
    }
