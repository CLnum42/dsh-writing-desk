/* ───────────────────────── 项目总览（只读派生弹层） ─────────────────────────
     * 独立于 ①–④ 四段流程：顶栏右侧入口，打开一张居中的纸面总览。
     * 两个页签：「概览」= 项目抬头 / 四段摘要 / 章节卡；「规范检查」= 修订清单、论证结构、导出规范检查、文字体检、引用需处理与各节状态。
     * 不新增接口 / 持久化 / 状态字段；不修改 S.data，不改写正文；AI 仍只在用户显式触发时调用。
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
        { key: 'inbox', no: '1', label: tr('素材'), value: tr('收件箱 {inbox} 条 · 未归类 {unclassified} 条', { inbox: counts.inbox, unclassified: counts.unclassified }) },
        { key: 'organize', no: '2', label: tr('大纲'), value: tr('已规划 {planned}/{chapters} 章', { planned, chapters: flatten(S.data.outline || []).length }) },
        { key: 'draft', no: '3', label: tr('章节'), value: tr('{todo} 节待写 · {uncommitted} 节未提交', { todo: counts.todo, uncommitted: counts.uncommitted }) },
        { key: 'body', no: '4', label: tr('全稿'), value: tr('引用问题 {issues} 处', { issues: counts.issues }) },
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

    function overviewStageSummary(c) {
      return h('div', { class: 'wd-ov-stages', role: 'group', 'aria-label': tr('四段进度摘要') },
        ...overviewStageModel(c).map(s => h('button', {
          class: 'wd-ov-stage', type: 'button', dataset: { overviewStage: s.key },
          'aria-label': s.label + '：' + s.value,
          onClick: () => overviewGoStage(s.key),
        },
          h('span', { class: 'wd-ov-stage-top' },
            h('span', { class: 'wd-ov-stage-no' }, s.no),
            h('span', null, s.label)),
          h('span', { class: 'wd-ov-stage-val' }, s.value))))
    }

    function overviewChapterCard(node, num) {
      const unit = chapterUnitNodes(node)
      const st = chapterUnitStatus(node)
      const words = chapterUnitWords(node)
      const target = chapterUnitTarget(node)
      const mats = overviewMaterialCounts(node)
      const planned = overviewHasPlan(node)
      const subs = Math.max(0, unit.length - 1)
      const title = nodeTitle(node, 0)
      const current = S.ui.selectedChapterId === node.id
      const metaParts = []
      if (subs > 0) metaParts.push(tr('{n} 节', { n: subs }))
      metaParts.push(target > 0
        ? tr('{words} / {target} 字', { words: overviewNum(words), target: overviewNum(target) })
        : tr('{words} 字', { words: overviewNum(words) }))
      const matParts = []
      if (mats.noteCount) matParts.push(tr('笔记 {n}', { n: overviewNum(mats.noteCount) }))
      if (mats.annoCount) matParts.push(tr('批注 {n}', { n: overviewNum(mats.annoCount) }))
      if (mats.refCount) matParts.push(tr('文献 {n}', { n: overviewNum(mats.refCount) }))
      const showHint = !planned
      return h('button', {
        class: 'wd-ov-card' + (current ? ' on' : ''), type: 'button',
        dataset: { overviewChapter: node.id },
        'aria-current': current ? 'true' : null,
        onClick: () => overviewGoChapter(node.id, !planned && words === 0),
      },
        h('span', { class: 'wd-ov-card-top' },
          h('span', { class: 'wd-ov-card-num' }, num || ''),
          h('span', { class: 'wd-ov-card-state' }, statusDot(node), h('span', null, tr(st.label)))),
        h('span', { class: 'wd-ov-card-title' }, title),
        h('span', { class: 'wd-ov-card-meta' }, metaParts.join(' · ')),
        matParts.length ? h('span', { class: 'wd-ov-card-mats' }, matParts.join(' · ')) : null,
        showHint ? h('span', { class: 'wd-ov-card-hint' }, tr('尚未规划 · 去大纲')) : null)
    }

    function overviewProjectHeader(top, totalWords) {
      const project = S.data.project || {}
      const meta = project.meta || {}
      const pieces = []
      if (String(meta.docKind || '').trim()) pieces.push(String(meta.docKind).trim())
      if (String(meta.dueDate || '').trim()) pieces.push(tr('计划完成 {date}', { date: String(meta.dueDate).trim() }))
      pieces.push(tr('全稿 {words} 字', { words: overviewNum(totalWords) }))
      const targetWords = Number(meta.projectTargetWords) || 0
      if (targetWords > 0) pieces.push(tr('目标 {target} 字', { target: overviewNum(targetWords) }))
      return h('div', { class: 'wd-ov-project' },
        h('div', { class: 'wd-ov-project-head' },
          h('h2', { class: 'wd-ov-project-title' }, String(project.name || '').trim() || tr('未命名项目')),
          projectIsArchived() ? h('span', { class: 'wd-badge' }, tr('已归档')) : null),
        h('div', { class: 'wd-ov-project-meta' }, pieces.join(' · ')))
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

    /** 「概览」页：四段摘要 + 章节卡网格（原总览主体，保持只读派生）。 */
    function overviewOverviewContent(top, totalWords, c, nums, archived) {
      return h('div', { class: 'wd-ov-overview' },
        overviewStageSummary(c),
        h('div', { class: 'wd-ov-sec-head' },
          h('span', { class: 'wd-ov-sec-title' }, tr('章节')),
          h('span', { class: 'wd-ov-sec-count' }, tr('{chapters} 章 · 共 {sections} 节', { chapters: top.length, sections: flatten(S.data.outline || []).length }))),
        top.length
          ? h('div', { class: 'wd-ov-grid' }, ...top.map(node => overviewChapterCard(node, nums.get(node.id) ? nums.get(node.id).number : '')))
          : emptyState({
              icon: 'bookOpen',
              block: true,
              className: 'wd-ov-empty',
              title: tr('还没有章节'),
              hint: archived ? tr('项目已归档，取消归档后可添加章节') : tr('先在大纲里创建章节，再回来总览'),
            }))
    }

    /** 「规范检查」页：把原 ④ 右栏的规范检查、修订清单、论证结构、文字体检与引用需处理迁到总览宽弹层里。 */
    function overviewChecksContent() {
      return h('div', { class: 'wd-ov-checks', dataset: { region: 'overview-checks' } }, checksPanelNodes('overview'))
    }

    function openProjectOverview(initialTab) {
      if (!S.data.project) return null
      const c = segCounts()
      const top = Array.isArray(S.data.outline) ? S.data.outline : []
      const totalWords = overviewProjectTotalWords(top)
      const nums = numberingOf(top)
      const archived = projectIsArchived()
      let tab = initialTab === 'checks' ? 'checks' : 'overview'
      const tabs = h('div', { class: 'wd-ov-tabs', role: 'tablist', 'aria-label': tr('项目总览页签') })
      const body = h('div', { class: 'wd-ov-tabbody' })
      const footHint = h('span', { class: 'wd-ov-foot-hint' })
      const paintTab = () => {
        for (const b of tabs.querySelectorAll('.wd-ov-tab')) {
          const on = b.dataset.overviewTab === tab
          b.classList.toggle('on', on)
          b.setAttribute('aria-selected', String(on))
        }
        body.innerHTML = ''
        if (tab === 'checks') body.appendChild(overviewChecksContent())
        else body.appendChild(overviewOverviewContent(top, totalWords, c, nums, archived))
        footHint.textContent = tab === 'checks' ? tr('Esc 关闭 · 点条目定位正文') : tr('Esc 关闭 · 点击章节进入写作')
      }
      const tabBtn = (key, label, tip) => h('button', {
        class: 'wd-ov-tab' + (tab === key ? ' on' : ''), type: 'button', role: 'tab',
        dataset: { overviewTab: key }, title: tip, 'aria-selected': String(tab === key),
        onClick: () => { if (tab === key) return; tab = key; paintTab() },
      }, label)
      tabs.appendChild(tabBtn('overview', tr('概览'), tr('项目抬头、四段摘要与章节卡')))
      tabs.appendChild(tabBtn('checks', tr('规范检查'), tr('修订清单、论证结构、导出规范、文字体检与引用核查')))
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
          }, tr('继续写'))
        : h('button', {
            class: 'wd-btn wd-btn-primary', type: 'button', dataset: { overviewContinue: '1' },
            disabled: archived,
            onClick: () => { if (!archived) overviewGoStage('organize') },
          }, tr('去大纲创建第一章'))
      const footer = [
        footHint,
        h('button', { class: 'wd-btn', type: 'button', dataset: { overviewClose: '1' }, onClick: () => closeModal() }, tr('知道了')),
        continueBtn,
      ]
      const overlay = showModal({ title: tr('项目总览'), width: 1040, content, footer })
      try {
        const modal = overlay && overlay.querySelector('.wd-modal')
        if (modal && modal.classList) modal.classList.add('wd-ov-modal')
        paintTab()
        const cur = overlay && overlay.querySelector('.wd-ov-card.on')
        if (cur && typeof cur.scrollIntoView === 'function') cur.scrollIntoView({ block: 'nearest' })
      } catch { /* ignore */ }
      return overlay
    }