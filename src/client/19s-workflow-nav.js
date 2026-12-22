    /* ───────────────────────── 四段流程导航（设计稿 §3）+ inbox 三态（§4） ─────────────────────────
     *
     * 四段之间不做门禁：只做提示与计数，全部派生、不落盘。
     * 段位本身也是派生的——由既有的 S.ui.mode + S.ui.noteView 推出来，不新增第四个状态字段。
     * P6 起顶栏文案是 ① 素材 / ② 大纲 / ③ 章节 / ④ 全文（2026-12-20 第①段由「笔记」改名为「素材」）；对应关系（括号内是设计稿旧称谓）：
     *   ① 素材（笔记 / 批注 / 资料）= library + noteView=list      ② 大纲 = library + noteView=board
     *   ③ 章节（整合） = write（起草工位：对着本节规划与笔记写正文）   ④ 全文（正文）= body（统稿检查台）
     */

    const WORKFLOW_SEGS = [
      { key: 'inbox', no: '①', label: '素材', hint: '收集与整理笔记、批注与资料：导入、Zotero 同步、分类、挂到章节' },
      { key: 'organize', no: '②', label: '大纲', hint: '搭好章节结构与每节规划，把笔记挂到对应小节' },
      { key: 'draft', no: '③', label: '章节', hint: '起草工位：对着本节规划与笔记写正文，可把笔记全文拖进正文' },
      { key: 'body', no: '④', label: '全文', hint: '统稿检查台：通读各章、检查引用与衔接、提交版本并导出' },
    ]

    /** 当前停在第几段（由既有状态派生，所以旧偏好、旧入口都不用迁移）。 */
    function currentSeg() {
      if (S.ui.mode === 'body') return 'body'
      if (S.ui.mode === 'write') return 'draft'
      return S.ui.noteView === 'board' ? 'organize' : 'inbox'
    }

    function segTarget(seg) {
      if (seg === 'inbox') return { mode: 'library', libTab: 'notes', noteView: 'list' }
      if (seg === 'organize') return { mode: 'library', libTab: 'notes', noteView: 'board' }
      if (seg === 'draft') return { mode: 'write' }
      if (seg === 'body') return { mode: 'body' }
      return null
    }

    /** 切到第几段：等价于「设好 mode / libTab / noteView 再整页重绘」，四段之间不设门禁。 */
    function setSeg(seg) {
      const target = segTarget(seg)
      if (!target || currentSeg() === seg) return
      S.transient.peek = null
      // 离开素材页前把右栏未保存的笔记草稿存掉
      if (S.ui.mode === 'library') flushLibDetailNote()
      // 批注只属于 ① 素材 → 批注页：切到 ② 大纲 / ③ 章节 / ④ 全文（或 ① 的笔记视图）时收掉批注阅读面板，
      // 避免 ② 右栏「全部笔记」池旁残留一条批注，跨进写作侧。
      const curDetail = S.ui.libDetail
      const curDetailNote = curDetail && curDetail.kind === 'note' && curDetail.id
        ? (S.data.notes || []).find(n => n.id === curDetail.id)
        : null
      if (curDetailNote && typeof isAnnotationNote === 'function' && isAnnotationNote(curDetailNote)) {
        resetLibDetail()
        S.ui.libDetail = null
      }
      const wasLib = S.ui.mode === 'library'
      const willLib = target.mode === 'library'
      // 专注模式只作用于 ③ 章节 / ④ 全文；进入 ①/② 时静默退出，避免把专注壳带进资料库
      if (willLib && S.ui.focusMode) {
        S.ui.focusMode = false
        S.ui.focusPane = ''
        if (typeof focusPlusOnModeChange === 'function') { try { focusPlusOnModeChange(false) } catch { /* ignore */ } }
      }
      S.ui.mode = target.mode
      if (target.libTab) S.ui.libTab = target.libTab
      if (target.noteView) S.ui.noteView = target.noteView
      // 跨出 / 跨进素材页：换一套三栏，浮层与预览都按新视图重算
      if (wasLib !== willLib) {
        S.transient.sel = null
        S.transient.preview = null
        closeCitePicker()
        closeSelToolbar()
      }
      saveUiPrefs()
      render()
    }

    /**
     * 进度点直达：点步骤条上的待办小点 = 切到该段并把视图预置到那件待办上——
     * ① → 收件箱（未整理）视图；② → 勾上「只看未归类」；③ → 定位到第一节还没写正文的章节；④ → 直接到全文。
     */
    function segGoPending(seg) {
      if (seg === 'inbox') {
        S.ui.libTab = 'notes'
        S.ui.noteScope = 'inbox'
      } else if (seg === 'organize') {
        S.ui.boardHideUsed = true
      } else if (seg === 'draft') {
        const all = flatten(S.data.outline || [])
        const leaves = all.filter(x => !(x.node.children && x.node.children.length))
        const hit = leaves.find(x => !String(x.node.draft || '').trim())
        if (hit) {
          if (typeof expandAncestors === 'function') expandAncestors(hit.node.id)
          S.ui.selectedChapterId = hit.node.id
          S.transient.peek = null
          S.transient.sel = null
          S.transient.preview = S.transient.preview && S.transient.preview.streaming ? S.transient.preview : null
        } else if (typeof toast === 'function') toast('每一节都已经有正文了')
      }
      if (currentSeg() === seg) {
        if (typeof saveUiPrefs === 'function') saveUiPrefs()
        render()
      } else setSeg(seg)
    }

    /* —— 待办计数（全部派生） —— */

    /** 叶子节点（没有子节点的那些）——「待写 / 草稿」只数叶子，章自己不写正文。 */
    function inboxCounts() {
      // 只统计写作者的「笔记」；Zotero 批注单列在 ① 批注页，不混入收件箱 / 未归类。
      const notes = typeof authorNotes === 'function' ? authorNotes() : (S.data.notes || [])
      let unclassified = 0
      let inbox = 0
      for (const n of notes) {
        if (!usageOf('note', n.id).length) unclassified++
        if (typeof noteInInbox === 'function' ? noteInInbox(n) : !n.processedAt) inbox++
      }
      return {
        candidate: S.cache.candidateCount == null ? null : S.cache.candidateCount,
        unclassified,
        linked: notes.length - unclassified,
        inbox,
        processed: notes.length - inbox,
      }
    }

    function uncommittedSummary(flat) {
      const all = flat || flatten(S.data.outline || [])
      const dirty = all.filter(x => chapterStatus(x.node).key === 'dirty').length
      const commit = latestCommitVersion()
      if (!commit) return { count: dirty, tip: dirty ? `${dirty} 节有未提交修改` : '没有未提交修改' }
      if (!commitHasChanges(all)) return { count: 0, tip: '没有未提交修改' }
      if (dirty) return { count: dirty, tip: `${dirty} 节有未提交修改` }
      // 只有结构变化（新增空白章节、调整顺序、清空正文等）：按 1 项待办提示，不谎报 0 节有修改
      return { count: 1, tip: '有未提交修改（大纲或正文有调整）' }
    }

    function segCounts() {
      const all = flatten(S.data.outline || [])
      const leaves = all.filter(x => !(x.node.children && x.node.children.length))
      const c = inboxCounts()
      return {
        candidate: c.candidate,
        unclassified: c.unclassified,
        linked: c.linked,
        inbox: c.inbox,
        processed: c.processed,
        todo: leaves.filter(x => !String(x.node.draft || '').trim()).length,
        // 提交覆盖所有节点（含带子章节但自己也写了正文的节点），未提交计数与提交范围一致
        uncommitted: uncommittedSummary(all).count,
        issues: clientIssues().total,
      }
    }

    /* —— 顶栏：四段导航 —— */

    /** 输入时防抖刷新 ③ / ④ 的提示（不重绘顶栏，不扫描引用问题；导航按钮本身保持简洁，不挂数量徽标）。 */
    function refreshFlowNavBadges() {
      if (!S.data.project || !rootEl) return
      const btns = rootEl.querySelectorAll('.wd-flowseg-btn')
      if (!btns || btns.length !== WORKFLOW_SEGS.length) return
      const all = flatten(S.data.outline || [])
      const leaves = all.filter(x => !(x.node.children && x.node.children.length))
      const todo = leaves.filter(x => !String(x.node.draft || '').trim()).length
      const un = uncommittedSummary(all)
      const patch = (i, tip, pending) => {
        const s = WORKFLOW_SEGS[i]
        const btn = btns[i]
        if (!s || !btn) return
        btn.title = `${s.no} ${s.label}：${s.hint}\n${tip}\n快捷键 ⌘${i + 1} / ⌥${i + 1}`
        // 进度点：只有「别的段还有待办」才亮一枚中性小点；当前段靠白底药丸表达选中，不再蓝叠蓝（四段全亮 = 没信号）
        let dot = btn.querySelector('.wd-flowseg-dot')
        const show = pending && !btn.classList.contains('on')
        if (show && !dot) { dot = h('span', { class: 'wd-flowseg-dot', 'aria-hidden': 'true' }); btn.appendChild(dot) }
        else if (!show && dot) dot.remove()
      }
      patch(2, `${todo} 节还没写`, todo > 0)
      const bodyBtn = btns[3]
      const oldTitle = bodyBtn ? String(bodyBtn.title || '') : ''
      const m = oldTitle.match(/引用问题 (\d+)/)
      const issues = m ? Number(m[1]) : 0
      patch(3, `${un.tip} · 引用问题 ${issues}`, un.count > 0 || issues > 0)
    }

    function renderSegNav() {
      if (!S.data.project) return null
      const cur = currentSeg()
      const c = segCounts()
      const un = uncommittedSummary()
      // 导航按钮只保留序号 + 名称（保持简洁，不显示「XX 条 / XX 节」）；数量细节放在悬停提示里。
      const meta = {
        inbox: { tip: `收件箱 ${c.inbox} 条（未整理）· 已整理 ${c.processed} 条 · 已挂章节 ${c.linked} 条`, pending: c.inbox > 0 },
        organize: { tip: `未归类 ${c.unclassified} 条笔记还没挂到任何节点（在 ① 素材里处理）`, pending: c.unclassified > 0 },
        draft: { tip: `${c.todo} 节还没写`, pending: c.todo > 0 },
        body: { tip: `${un.tip} · 引用问题 ${c.issues}`, pending: un.count > 0 || c.issues > 0 },
      }
      const btn = (s, i) => h('button', {
        class: 'wd-seg-btn wd-flowseg-btn' + (cur === s.key ? ' on' : ''),
        type: 'button',
        role: 'tab',
        'aria-selected': String(cur === s.key),
        title: `${s.no} ${s.label}：${s.hint}\n${meta[s.key].tip}\n快捷键 ⌘${i + 1} / ⌥${i + 1}`,
        onClick: e => {
          const t = e && e.target
          const dot = t && typeof t.closest === 'function' ? t.closest('.wd-flowseg-dot') : null
          if (dot) return segGoPending(s.key)
          setSeg(s.key)
        },
      },
        h('span', { class: 'wd-flowseg-no', 'aria-hidden': 'true' }, s.no),
        h('span', { class: 'wd-flowseg-label' }, s.label),
        meta[s.key].pending && cur !== s.key ? h('span', { class: 'wd-flowseg-dot', 'aria-hidden': 'true' }) : null,
      )
      const kids = []
      WORKFLOW_SEGS.forEach((s, i) => {
        if (i) kids.push(h('span', { class: 'wd-flowseg-arrow', 'aria-hidden': 'true' }, ic('right', 11)))
        kids.push(btn(s, i))
      })
      return h('div', { class: 'wd-seg wd-flowseg', role: 'tablist', 'aria-label': '写作流程：素材 → 大纲 → 章节 → 全文' }, kids)
    }
