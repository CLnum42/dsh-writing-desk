    function renderBodyWorkspace() {
      const showLeft = S.ui.leftOpen && !S.ui.focusMode
      const showRight = S.ui.bodyPane !== false && S.ui.rightOpen && !S.ui.focusMode
      const awDock = assistantV2DockedRail()
      return h('div', { class: 'wd-ws body' + (S.ui.focusMode ? ' focus' : '') },
        showLeft ? [renderBodyOutlineNav(), renderPaneSplitter('left')] : renderRail('left', '大纲'),
        h('div', { class: 'wd-center wd-body-center', 'data-region': 'center' }, renderBodyCenter()),
        awDock ? [renderPaneSplitter('ai'), renderAssistantV2DockPane()] : (showRight ? [renderPaneSplitter('right'), renderBodyChecks()] : renderRail('right', '检查')),
        S.ui.focusMode ? renderFocusEdges() : null,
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
          if (w) w.textContent = `${words} 字`
          const dot = sec.querySelector('.wd-body-h .wd-dot')
          if (dot) setStatusDot(dot, hit.node)
        }
        const row = rootEl.querySelector(`.wd-body-nav-row[data-chapter-id="${id}"]`)
        if (row) {
          const rw = row.querySelector('.wd-body-nav-w')
          if (rw) rw.textContent = words ? `${words} 字` : ''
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
      { try { clearMirrorTimers() } catch { /* ignore */ } }
    }
