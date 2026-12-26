    /* ───────────────────────── 四段流程导航（设计稿 §3）+ inbox 三态（§4） ─────────────────────────
     *
     * 四段之间不做门禁：只做提示与计数，全部派生、不落盘。
     * 段位本身也是派生的——由既有的 S.ui.mode + S.ui.noteView 推出来，不新增第四个状态字段。
     * 顶栏是水平步骤条：圆形节点（编号）+ 细连接线 + 步骤名；待办数只进悬停提示与读屏标签，不再在节点上挂红点（像未读消息，打扰）。
     * 四步：1 素材 = library + noteView=list；2 大纲 = library + noteView=board；
     * 3 章节 = write（起草工位）；4 全稿 = body（审读检查台）。
     */

    const WORKFLOW_SEGS = [
      { key: 'inbox', no: '1', label: '素材', hint: '收集、整理与导入素材' },
      { key: 'organize', no: '2', label: '大纲', hint: '搭章节结构与每节规划' },
      { key: 'draft', no: '3', label: '章节', hint: '对着规划与笔记写正文' },
      { key: 'body', no: '4', label: '全稿', hint: '检查、提交版本与导出' },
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
      const inStudio = !!(S.ui.assistantFull && typeof assistantStudioClose === 'function')
      if (!target || (!inStudio && currentSeg() === seg)) return
      // 助手工作区里点任一步骤：先退出工作区，再进入对应步骤（生成中的回答不中断，后台继续保存）
      if (inStudio) assistantStudioClose({ skipRender: true })
      // 右栏详情（文献 / 普通笔记 / 批注笔记）只属于打开它的那一步：切段时统一收掉，避免跨进另一视图残留；
      // 普通笔记有未保存草稿时先存盘，存盘成功后再收，失败则保留草稿不清。
      const curDetail = S.ui.libDetail
      const curState = S.transient.libDetailState
      const dirtyDetail = !!(curDetail && curState && curState.kind === 'note' && (curState.dirty || curState.isNew) && !libDetailNoteIsBlank(curState))
      if (curDetail && !dirtyDetail) {
        resetLibDetail()
        S.ui.libDetail = null
        S.transient.annoAnchor = null
      }
      if (S.ui.mode === 'library') {
        if (curDetail && dirtyDetail) {
          const pending = curDetail
          flushLibDetailNote().then(ok => {
            if (!ok) return
            if (S.ui.libDetail !== pending) return
            resetLibDetail()
            S.ui.libDetail = null
            S.transient.annoAnchor = null
            render()
          }).catch(() => {})
        } else flushLibDetailNote()
      }
      const wasLib = S.ui.mode === 'library'
      const willLib = target.mode === 'library'
      // 专注模式只作用于 ③ 章节 / ④ 全文；进入 ①/② 时静默退出，避免把专注壳带进资料库
      if (willLib && S.ui.focusMode) {
        S.ui.focusMode = false
        S.ui.focusPane = ''
        { try { focusPlusOnModeChange(false) } catch { /* ignore */ } }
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

    /* —— 待办计数（全部派生） —— */

    /** 叶子节点（没有子节点的那些）——「待写 / 草稿」只数叶子，章自己不写正文。 */
    function inboxCounts() {
      // 只统计写作者的「笔记」；批注笔记（每篇文献一条的派生笔记）单列在 ① 笔记的类型筛选里，不混入收件箱 / 未归类。
      const notes = authorNotes()
      let unclassified = 0
      let inbox = 0
      for (const n of notes) {
        if (!usageOf('note', n.id).length) unclassified++
        if (noteInInbox(n)) inbox++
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
      if (!commit) return { count: dirty, tip: dirty ? tr('{dirty} 节有未提交修改', { dirty }) : tr('没有未提交修改') }
      if (!commitHasChanges(all)) return { count: 0, tip: tr('没有未提交修改') }
      if (dirty) return { count: dirty, tip: tr('{dirty} 节有未提交修改', { dirty }) }
      // 只有结构变化（新增空白章节、调整顺序、清空正文等）：按 1 项待办提示，不谎报 0 节有修改
      return { count: 1, tip: tr('有未提交修改（大纲或正文有调整）') }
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

    /** 输入时防抖刷新 ③ / ④ 的提示（不重绘顶栏；待办细节只进悬停提示与读屏标签，不再渲染红点角标）。 */
    function refreshFlowNavBadges() {
      if (!S.data.project || !rootEl) return
      const btns = rootEl.querySelectorAll('.wd-flowseg-btn')
      if (!btns || btns.length !== WORKFLOW_SEGS.length) return
      const all = flatten(S.data.outline || [])
      const leaves = all.filter(x => !(x.node.children && x.node.children.length))
      const todo = leaves.filter(x => !String(x.node.draft || '').trim()).length
      const un = uncommittedSummary(all)
      const ic = inboxCounts()
      const pendingList = []
      const patch = (i, tip, pending) => {
        const s = WORKFLOW_SEGS[i]
        const btn = btns[i]
        if (!s || !btn) return
        const isCur = btn.classList.contains('on')
        const label = tr(s.label)
        const hint = tr(s.hint)
        btn.title = `${s.no} ${label}: ${hint}\n${tip}\n${tr('快捷键 ⌘{n} / ⌥{n}', { n: i + 1 })}`
        btn.classList.toggle('is-done', !pending && !isCur)
        btn.setAttribute('aria-label', `${s.no} ${label}${isCur ? tr('（当前）') : ''}${pending && !isCur ? tr('，有待办：{tip}', { tip }) : ''}`)
        pendingList[i] = pending
      }
      patch(0, tr('收件箱 {inbox} 条（未整理）· 已整理 {processed} 条 · 已挂章节 {linked} 条', { inbox: ic.inbox, processed: ic.processed, linked: ic.linked }), ic.inbox > 0)
      patch(1, tr('未归类 {unclassified} 条笔记还没挂到任何节点（在 ① 素材里处理）', { unclassified: ic.unclassified }), ic.unclassified > 0)
      patch(2, tn('{todo} 节还没写', todo, { todo }), todo > 0)
      const issues = clientIssues().total
      patch(3, tr('{tip} · 引用问题 {issues}', { tip: un.tip, issues }), un.count > 0 || issues > 0)
      // 连接线：前一步没有待办 = 已走过段（强调色 30%），否则保持中性。
      rootEl.querySelectorAll('.wd-flowseg-link').forEach((link, i) => {
        link.classList.toggle('is-done', !pendingList[i])
      })
    }

    function renderSegNav() {
      if (!S.data.project) return null
      const cur = currentSeg()
      const inStudio = !!(S.ui.assistantFull && typeof assistantStudioActive === 'function' && assistantStudioActive())
      const c = segCounts()
      const un = uncommittedSummary()
      const meta = {
        inbox: { tip: tr('收件箱 {inbox} 条（未整理）· 已整理 {processed} 条 · 已挂章节 {linked} 条', { inbox: c.inbox, processed: c.processed, linked: c.linked }), pending: c.inbox > 0 },
        organize: { tip: tr('未归类 {unclassified} 条笔记还没挂到任何节点（在 ① 素材里处理）', { unclassified: c.unclassified }), pending: c.unclassified > 0 },
        draft: { tip: tn('{todo} 节还没写', c.todo, { todo: c.todo }), pending: c.todo > 0 },
        body: { tip: tr('{tip} · 引用问题 {issues}', { tip: un.tip, issues: c.issues }), pending: un.count > 0 || c.issues > 0 },
      }
      const btn = (s, i) => {
        const isCur = !inStudio && cur === s.key
        const pending = meta[s.key].pending && !isCur
        const done = !meta[s.key].pending && !isCur
        const label = tr(s.label)
        const hint = tr(s.hint)
        const leaveHint = inStudio ? tr('（点击返回该步骤）') : ''
        const fullTitle = `${s.no} ${label}: ${hint}${leaveHint}\n${meta[s.key].tip}\n${tr('快捷键 ⌘{n} / ⌥{n}', { n: i + 1 })}`
        return h('button', {
          class: 'wd-seg-btn wd-flowseg-btn' + (isCur ? ' on' : '') + (done ? ' is-done' : ''),
          type: 'button',
          'aria-current': isCur ? 'step' : null,
          'aria-label': `${s.no} ${label}${isCur ? tr('（当前）') : ''}${pending ? tr('，有待办：{tip}', { tip: meta[s.key].tip }) : ''}`,
          title: fullTitle,
          onClick: () => setSeg(s.key),
        },
          h('span', { class: 'wd-flowseg-node' },
            h('span', { class: 'wd-flowseg-no', 'aria-hidden': 'true' }, s.no),
          ),
          h('span', { class: 'wd-flowseg-label' }, label),
        )
      }
      const kids = []
      WORKFLOW_SEGS.forEach((s, i) => {
        if (i) {
          const prevDone = !meta[WORKFLOW_SEGS[i - 1].key].pending
          kids.push(h('span', { class: 'wd-flowseg-link' + (prevDone ? ' is-done' : ''), 'aria-hidden': 'true' }))
        }
        kids.push(btn(s, i))
      })
      return h('nav', { class: 'wd-seg wd-flowseg', 'aria-label': tr('写作流程：素材 → 大纲 → 章节 → 全稿') }, kids)
    }
