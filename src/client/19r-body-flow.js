    /* ───────────────────────── ④ 正文：连续纸面（设计稿 §7） ─────────────────────────
     *
     * 草稿与正文是同一份文本的两种视图：这里不改数据模型，只换呈现——按大纲顺序把每一节的
     * draft 竖排在一张连续纸面上，标题由大纲渲染（只读），正文仍是「每节一个自己的编辑面」
     * （撤销 / 选择 / 查找都不跨节）。离开视口的节卸载编辑面、只留高度占位，滚回来再挂上。
     */

    /** 视口上下各留这么远：离开这个范围就卸载编辑面（保留占位高度），滚回来时重新挂载。 */
    const BODY_MOUNT_MARGIN = 1400
    const BODY_MIN_HEIGHT = 132            // 空节的编辑面最小高度

    const bodyMounted = new Set()          // 已挂载编辑面的节点 id
    const bodyHeights = new Map()          // 节点 id -> 上次测到的编辑面高度（卸载后占位用）
    let bodyObserver = null                // IntersectionObserver（没有就退化为全部挂载）
    let bodyChecksTimer = null

    function bodyMode() { return S.ui.mode === 'body' }

    function bodyFlat() { return flatten(S.data.outline || []) }

    function bodyNums() { return numberingOf(S.data.outline || []) }

    /** 正文视图里「当前聚焦的那一节」：优先 bodyFocusId，其次沿用写作页的选中章节。 */
    function bodyActiveId() {
      return S.transient.bodyFocusId || S.ui.selectedChapterId || null
    }

    /* —— 左栏：大纲只读导航 —— */

    function renderBodyOutlineNav() {
      const flat = bodyFlat()
      const nums = bodyNums()
      const active = bodyActiveId()
      const rows = flat.map(x => {
        const num = nums.get(x.node.id)
        const words = countWords(x.node.draft)
        return h('button', {
          class: 'wd-node-row wd-body-nav-row' + (active === x.node.id ? ' active' : ''),
          type: 'button',
          dataset: { chapterId: x.node.id },
          style: { paddingLeft: (10 + x.depth * 14) + 'px' },
          title: `跳到「${nodeTitle(x.node, x.depth)}」`,
          onClick: () => bodyJumpTo(x.node.id),
        },
          h('span', { class: 'wd-node-num' }, num ? num.number : ''),
          h('span', { class: 'wd-body-nav-t' }, nodeTitle(x.node, x.depth)),
          h('span', { class: 'grow' }),
          h('span', { class: 'wd-body-nav-w' }, words ? `${words} 字` : ''),
          statusDot(x.node, 'wd-node-dot'),
        )
      })
      return h('div', { class: 'wd-outline wd-body-nav', style: { width: paneWidthPx('left') + 'px' } },
        h('div', { class: 'wd-pane-head' },
          h('span', { class: 'wd-pane-title' }, '大纲'),
          h('span', { class: 'wd-faint' }, '只读导航'),
        ),
        h('div', { class: 'wd-body-nav-body wd-scroll', 'data-scroll-key': 'body-nav' },
          rows.length ? rows : h('div', { class: 'wd-empty' }, '还没有章节：先到「整理」里搭出章节，正文会按大纲顺序连起来。'),
        ),
      )
    }

    /* —— 中栏：连续纸面 —— */

    function renderBodyHeading(node, depth, num) {
      const words = countWords(node.draft)
      const tag = 'h' + Math.min(3, (depth || 0) + 1)
      return h(tag, { class: 'wd-body-h', dataset: { chapterId: node.id } },
        h('span', { class: 'wd-body-num' }, num ? num.number : ''),
        h('span', { class: 'wd-body-title' }, nodeTitle(node, depth)),
        h('span', { class: 'wd-body-hmeta' }, statusDot(node), h('span', { class: 'wd-body-words' }, `${words} 字`)),
      )
    }

    /**
     * 一节的内容 = 只读标题（来自大纲）+ 这一节自己的编辑面。
     * 分区宿主（data-region="body:<id>"）挂在内层：分区重绘只换这一节的内容，外层 <section> 保持不动。
     */
    function renderBodySectionInner(chapterId) {
      const hit = findChapter(S.data.outline || [], chapterId)
      if (!hit) return h('div', { class: 'wd-faint' }, '这一节已被删除')
      const node = hit.node
      const num = bodyNums().get(node.id)
      const mounted = bodyMounted.has(node.id)
      return [
        renderBodyHeading(node, hit.depth, num),
        mounted
          ? renderBodySurface(node)
          : h('div', {
              class: 'wd-body-lazy',
              style: { height: (bodyHeights.get(node.id) || BODY_MIN_HEIGHT) + 'px' },
            }, '（滚到这里时载入这一节的正文）'),
      ]
    }

    function renderBodySection(chapterId) {
      const hit = findChapter(S.data.outline || [], chapterId)
      const mounted = bodyMounted.has(chapterId)
      return h('section', {
        class: 'wd-body-sec' + (!hit ? ' is-gone' : mounted ? ' is-mounted' : ' is-lazy'),
        dataset: { chapterId },
      }, h('div', { class: 'wd-body-sec-in', 'data-region': 'body:' + chapterId }, renderBodySectionInner(chapterId)))
    }

    function renderBodySurface(node) {
      const mirror = h('div', { class: 'wd-paper-mirror', 'aria-hidden': 'true' })
      const ta = h('textarea', {
        class: 'wd-draft wd-body-draft', spellcheck: 'false',
        placeholder: '在这里写这一节的正文（Markdown）…输入 [[ 可插入文献引用',
        'aria-label': `${nodeTitle(node, 0)} 正文`,
        'data-focus-key': 'draft:' + node.id,
        dataset: { chapterId: node.id },
      })
      mirror.dataset.chapterId = node.id
      ta.value = String(node.draft || '')
      buildPaperMirror(mirror, ta.value)

      const track = () => {
        const s = ta.selectionStart
        const e = ta.selectionEnd
        S.transient.caret = { chapterId: node.id, start: s, end: e }
        if (e > s) S.transient.sel = { chapterId: node.id, start: s, end: e, text: ta.value.slice(s, e), draft: ta.value }
        else S.transient.sel = null
        updateReviseBtn()
      }
      // 连续纸面不靠内滚：编辑面随内容自动撑高，整个纸面由外层滚动容器滚动
      const grow = () => {
        ta.style.height = 'auto'
        const hgt = Math.max(BODY_MIN_HEIGHT, (ta.scrollHeight || 0) + 2)
        ta.style.height = hgt + 'px'
        bodyHeights.set(node.id, hgt)
      }
      ta.addEventListener('input', () => {
        node.draft = ta.value
        scheduleSave()
        refreshBodyMeta(node.id)
        scheduleMirrorRefresh(node.id)
        track()
        updateCitePicker(ta)
        grow()
      })
      const onSel = () => { track(); updateCitePicker(ta) }
      ta.addEventListener('select', onSel)
      ta.addEventListener('keyup', onSel)
      ta.addEventListener('mouseup', onSel)
      ta.addEventListener('click', onSel)
      ta.addEventListener('focus', () => { bodyActivate(node.id); track() })
      ta.addEventListener('keydown', e => { if (citePickerKey(e, ta)) return })
      ta.addEventListener('blur', () => { blurCitePicker() })

      const wrap = h('div', { class: 'wd-draft-wrap wd-body-write' }, mirror, ta)
      setTimeout(grow, 0)
      return wrap
    }

    function renderBodyCenter() {
      const flat = bodyFlat()
      const scroller = h('div', { class: 'wd-body-scroll wd-scroll', 'data-scroll-key': 'body' },
        h('div', { class: 'wd-body-paper' },
          renderDocTitleBlock(),
          flat.length
            ? flat.map(x => renderBodySection(x.node.id))
            : h('div', { class: 'wd-empty' }, '还没有章节：先到「整理」里搭出章节，正文会按大纲顺序连起来。'),
        ),
      )
      setTimeout(() => bodyObserve(scroller), 0)
      return [renderRunBar(), h('div', { class: 'wd-body-main' }, scroller, renderPreview())]
    }

    /* —— 右栏：全书检查 —— */

    /** 右栏内容（分区重绘只换内容，外层宿主保持不动）。 */
    function renderBodyChecksInner() {
      const flat = bodyFlat()
      const nums = bodyNums()
      const total = flat.reduce((s, x) => s + countWords(x.node.draft), 0)
      const target = flat.reduce((s, x) => s + (Number(x.node.targetWords) || 0), 0)
      const iss = clientIssues()
      const leaves = flat.filter(x => !(x.node.children && x.node.children.length))
      const blank = leaves.filter(x => !String(x.node.draft || '').trim()).length
      const rows = flat.map(x => {
        const st = chapterStatus(x.node)
        const words = countWords(x.node.draft)
        return h('button', {
          class: 'wd-body-stat-row', type: 'button',
          dataset: { chapterId: x.node.id },
          style: { paddingLeft: (8 + x.depth * 12) + 'px' },
          title: `跳到「${nodeTitle(x.node, x.depth)}」`,
          onClick: () => bodyJumpTo(x.node.id),
        },
          h('span', { class: 'wd-node-num' }, nums.get(x.node.id)?.number || ''),
          h('span', { class: 'wd-body-nav-t' }, nodeTitle(x.node, x.depth)),
          h('span', { class: 'grow' }),
          h('span', { class: 'wd-body-stat-w' }, words ? `${words} 字` : '—'),
          statusDot(x.node),
          h('span', { class: 'wd-faint wd-body-stat-s' }, st.label),
        )
      })
      return [
        h('div', { class: 'wd-pane-head' },
          h('span', { class: 'wd-pane-title' }, '全书检查'),
          h('span', { class: 'wd-faint' }, `${flat.length} 节`),
        ),
        h('div', { class: 'wd-pane-body wd-scroll', 'data-scroll-key': 'body-checks' },
          h('div', { class: 'wd-body-card' },
            h('div', { class: 'wd-body-card-h' }, ic(iss.total ? 'warn' : 'check', 13), iss.total ? `引用有 ${iss.total} 处要处理` : '引用都对得上'),
            iss.total
              ? h('div', { class: 'wd-body-issues' }, iss.details.slice(0, 6).map(d => h('div', { class: 'wd-body-issue' }, d)),
                  iss.details.length > 6 ? h('div', { class: 'wd-faint' }, `…还有 ${iss.details.length - 6} 条`) : null,
                  h('button', { class: 'wd-btn sm', onClick: () => checkIssuesDialog() }, '查看全部'))
              : h('div', { class: 'wd-faint' }, '正文里的 [[cite:…]] 都在文献池里，也都分配给了所在章节。'),
          ),
          h('div', { class: 'wd-body-card' },
            h('div', { class: 'wd-body-card-h' }, ic('rows', 13), `字数 ${total}${target ? ' / ' + target : ''}`),
            target
              ? h('div', { class: 'wd-draft-progress', style: { width: '100%' } }, h('i', { style: { width: Math.min(100, Math.round(total / target * 100)) + '%' } }))
              : null,
            h('div', { class: 'wd-faint' }, blank ? `还有 ${blank} 节是空的` : (leaves.length ? '每一节都有正文了' : '还没有章节')),
          ),
          h('div', { class: 'wd-body-card' },
            h('div', { class: 'wd-body-card-h' }, ic('board', 13), '各节状态'),
            h('div', { class: 'wd-body-stats' }, rows.length ? rows : h('div', { class: 'wd-faint' }, '还没有章节')),
          ),
          h('div', { class: 'wd-body-card' },
            h('button', {
              class: 'wd-btn primary',
              title: '按大纲顺序给每一节生成初稿（只填空节，不覆盖已有正文）',
              onClick: () => runFullDraft(),
            }, ic('spark', 13), '✦ 全文初稿'),
            h('div', { class: 'wd-faint' }, '逐节生成；已经有正文的节会跳过。'),
          ),
        ),
      ]
    }

    function renderBodyChecks() {
      return h('div', {
        class: 'wd-materials wd-body-checks',
        'data-region': 'body-checks',
        style: { width: paneWidthPx('right') + 'px' },
      }, renderBodyChecksInner())
    }

    /* —— 分区重绘入口（20-render-root 的动态分区） —— */

    function renderBodyRegion(name) {
      if (name === 'body-checks') return renderBodyChecksInner()
      if (name.startsWith('body:')) return renderBodySectionInner(name.slice(5))
      return null
    }

    function renderBodyWorkspace() {
      const showLeft = S.ui.leftOpen && !S.ui.focusMode
      const showRight = S.ui.bodyPane !== false && S.ui.rightOpen && !S.ui.focusMode
      return h('div', { class: 'wd-ws body' + (S.ui.focusMode ? ' focus' : '') },
        showLeft ? renderBodyOutlineNav() : renderRail('left', '大纲'),
        h('div', { class: 'wd-center wd-body-center', 'data-region': 'center' }, renderBodyCenter()),
        showRight ? renderBodyChecks() : renderRail('right', '检查'),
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

    /** 只切换左栏高亮，不重绘（输入时不能重建 DOM）。 */
    function bodyMarkActive() {
      if (!rootEl) return
      const id = bodyActiveId()
      for (const row of rootEl.querySelectorAll('.wd-body-nav-row')) {
        row.classList.toggle('active', row.getAttribute('data-chapter-id') === id)
      }
    }

    function bodyJumpTo(id) {
      if (!rootEl || !id) return
      if (!bodyMounted.has(id)) { bodyMounted.add(id); bodyRemountSection(id) }
      bodyActivate(id)
      const sec = rootEl.querySelector(`.wd-body-sec[data-chapter-id="${id}"]`)
      if (sec) {
        if (typeof sec.scrollIntoView === 'function') sec.scrollIntoView({ block: 'start' })
        else { const sc = rootEl.querySelector('.wd-body-scroll'); if (sc) sc.scrollTop = sec.offsetTop || 0 }
      }
      const ta = draftTextareaOf(id)
      if (ta) { try { ta.focus({ preventScroll: true }) } catch { /* ignore */ } }
    }

    /* —— 懒挂载 —— */

    function bodyRemountSection(id) {
      if (!rootEl) return
      const old = rootEl.querySelector(`.wd-body-sec[data-chapter-id="${id}"]`)
      if (!old || !old.parentElement) return
      const fresh = renderBodySection(id)
      old.replaceWith(fresh)
      if (bodyObserver) { try { bodyObserver.observe(fresh) } catch { /* ignore */ } }
    }

    function bodyMount(id) {
      if (bodyMounted.has(id)) return
      bodyMounted.add(id)
      bodyRemountSection(id)
    }

    function bodyUnmount(id) {
      if (!bodyMounted.has(id) || !rootEl) return
      const sec = rootEl.querySelector(`.wd-body-sec[data-chapter-id="${id}"]`)
      // 正在这一节里打字：宁可多留一会儿，也不要把光标所在的面拆掉
      if (sec && document.activeElement && sec.contains(document.activeElement)) return
      const write = sec ? sec.querySelector('.wd-body-write') : null
      if (write && write.offsetHeight) bodyHeights.set(id, write.offsetHeight)
      bodyMounted.delete(id)
      bodyRemountSection(id)
    }

    function bodyMountAll() {
      let changed = false
      for (const x of bodyFlat()) if (!bodyMounted.has(x.node.id)) { bodyMounted.add(x.node.id); changed = true }
      if (!changed || !rootEl) return
      for (const x of bodyFlat()) bodyRemountSection(x.node.id)
    }

    function bodyObserve(scroller) {
      if (!rootEl || disposed || !bodyMode()) return
      if (typeof IntersectionObserver !== 'function') { bodyMountAll(); return }
      if (bodyObserver) { try { bodyObserver.disconnect() } catch { /* ignore */ } bodyObserver = null }
      bodyObserver = new IntersectionObserver(entries => {
        for (const en of entries) {
          const id = en.target && en.target.getAttribute ? en.target.getAttribute('data-chapter-id') : null
          if (!id) continue
          if (en.isIntersecting) bodyMount(id)
          else bodyUnmount(id)
        }
      }, { root: scroller, rootMargin: `${BODY_MOUNT_MARGIN}px 0px` })
      for (const sec of scroller.querySelectorAll('.wd-body-sec')) {
        try { bodyObserver.observe(sec) } catch { /* ignore */ }
      }
    }

    /* —— 就地刷新（不重建编辑面，不打断输入） —— */

    function refreshBodyMeta(chapterId) {
      if (!rootEl || !bodyMode()) return
      const id = chapterId || bodyActiveId()
      const hit = id ? findChapter(S.data.outline || [], id) : null
      if (hit) {
        const words = countWords(hit.node.draft)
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
      // 引用检查 / 全书字数要扫全部章节：防抖后整块重绘右栏
      if (bodyChecksTimer) clearTimeout(bodyChecksTimer)
      bodyChecksTimer = setTimeout(() => {
        bodyChecksTimer = null
        if (!rootEl || disposed || !bodyMode()) return
        if (!rootEl.querySelector('[data-region="body-checks"]')) return
        refreshRegion('body-checks')
      }, 400)
    }

    /** 宽度变化后把所有已挂载的镜像层重新对齐一次。 */
    function refreshBodyMirrors() {
      if (!rootEl || !bodyMode()) return
      for (const x of bodyFlat()) if (bodyMounted.has(x.node.id)) refreshPaperMirror(x.node.id)
    }
