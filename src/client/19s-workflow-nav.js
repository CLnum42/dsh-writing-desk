    /* ───────────────────────── 四段流程导航（设计稿 §3）+ inbox 三态（§4） ─────────────────────────
     *
     * 四段之间不做门禁：只做提示与计数，全部派生、不落盘。
     * 段位本身也是派生的——由既有的 S.ui.mode + S.ui.noteView 推出来，不新增第四个状态字段。
     * P6 起顶栏文案是 ① 笔记 / ② 大纲 / ③ 章节 / ④ 全文；对应关系（括号内是设计稿旧称谓）：
     *   ① 笔记（资料库）= library + 清单      ② 大纲（整理）= library + 整理
     *   ③ 章节（整合） = write（看着笔记写本节草稿）   ④ 全文（正文）= body（连续纸面）
     */

    const WORKFLOW_SEGS = [
      { key: 'inbox', no: '①', label: '笔记', hint: '笔记 inbox：候选池 → 未归类 → 已挂章节' },
      { key: 'organize', no: '②', label: '大纲', hint: '三级大纲 + 内容规划 / 参考笔记' },
      { key: 'draft', no: '③', label: '章节', hint: '按章节写草稿：看着本节的笔记写这一章的正文' },
      { key: 'body', no: '④', label: '全文', hint: '各章草稿按大纲顺序连成连续全文' },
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
      // 离开资料库前把右栏未保存的笔记草稿存掉
      if (S.ui.mode === 'library') flushLibDetailNote()
      const wasLib = S.ui.mode === 'library'
      const willLib = target.mode === 'library'
      S.ui.mode = target.mode
      if (target.libTab) S.ui.libTab = target.libTab
      if (target.noteView) S.ui.noteView = target.noteView
      // 跨出 / 跨进资料库：换一套三栏，浮层与预览都按新视图重算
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
    function outlineLeaves() {
      return flatten(S.data.outline || []).filter(x => !(x.node.children && x.node.children.length))
    }

    function inboxCounts() {
      const notes = S.data.notes || []
      let unclassified = 0
      for (const n of notes) if (!usageOf('note', n.id).length) unclassified++
      return {
        candidate: S.cache.candidateCount == null ? null : S.cache.candidateCount,
        unclassified,
        linked: notes.length - unclassified,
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
        todo: leaves.filter(x => !String(x.node.draft || '').trim()).length,
        // 提交覆盖所有节点（含带子章节但自己也写了正文的节点），未提交计数与提交范围一致
        uncommitted: uncommittedSummary(all).count,
        issues: clientIssues().total,
      }
    }

    /* —— 顶栏：四段导航 —— */

    /** 输入时防抖刷新 ③ / ④ 的派生徽标与提示（不重绘顶栏，不扫描引用问题）。 */
    function refreshFlowNavBadges() {
      if (!S.data.project || !rootEl) return
      const btns = rootEl.querySelectorAll('.wd-flowseg-btn')
      if (!btns || btns.length !== WORKFLOW_SEGS.length) return
      const all = flatten(S.data.outline || [])
      const leaves = all.filter(x => !(x.node.children && x.node.children.length))
      const todo = leaves.filter(x => !String(x.node.draft || '').trim()).length
      const un = uncommittedSummary(all)
      const patch = (i, badge, tip, aria) => {
        const s = WORKFLOW_SEGS[i]
        const btn = btns[i]
        if (!s || !btn) return
        btn.title = `${s.no} ${s.label}：${s.hint}\n${tip}\n快捷键 ⌘${i + 1} / ⌥${i + 1}`
        let el = btn.querySelector('.wd-flowseg-badge')
        if (badge) {
          if (!el) { el = h('span', { class: 'wd-flowseg-badge' }, ''); btn.appendChild(el) }
          el.textContent = String(badge)
          el.setAttribute('aria-label', aria || String(badge))
        } else if (el && el.parentElement) {
          el.parentElement.removeChild(el)
        }
      }
      patch(2, todo ? `${todo} 节` : null, `${todo} 节还没写`, `${todo} 节待写`)
      const bodyBtn = btns[3]
      const oldTitle = bodyBtn ? String(bodyBtn.title || '') : ''
      const m = oldTitle.match(/引用问题 (\d+)/)
      const issues = m ? Number(m[1]) : 0
      patch(3, un.count ? `${un.count} 节` : null, `${un.tip} · 引用问题 ${issues}`, `${un.count} 节未提交`)
    }

    function renderSegNav() {
      if (!S.data.project) return null
      const cur = currentSeg()
      const c = segCounts()
      const un = uncommittedSummary()
      // 徽标语义：单位直接写进徽标（条 / 节）；② 大纲不再重复显示「未归类笔记」计数（与 ① 完全重复），
      // 大纲自己的待办（有章节未挂笔记等）不在导航层制造噪音。引用问题 28 只留在 ④ 的检查页签与页脚。
      const meta = {
        inbox: { badge: c.unclassified ? `${c.unclassified} 条` : null, aria: `${c.unclassified} 条笔记待归类`, tip: `未归类 ${c.unclassified} 条（待归类）· 已挂章节 ${c.linked} 条 · 候选池 ${c.candidate == null ? '打开「挑选批注…」后现算' : c.candidate}` },
        organize: { badge: null, aria: '', tip: `未归类 ${c.unclassified} 条笔记还没挂到任何节点（在 ① 笔记里处理）` },
        draft: { badge: c.todo ? `${c.todo} 节` : null, aria: `${c.todo} 节待写`, tip: `${c.todo} 节还没写` },
        body: { badge: c.uncommitted ? `${c.uncommitted} 节` : null, aria: `${c.uncommitted} 节未提交`, tip: `${un.tip} · 引用问题 ${c.issues}` },
      }
      const btn = (s, i) => h('button', {
        class: 'wd-seg-btn wd-flowseg-btn' + (cur === s.key ? ' on' : ''),
        type: 'button',
        role: 'tab',
        'aria-selected': String(cur === s.key),
        title: `${s.no} ${s.label}：${s.hint}\n${meta[s.key].tip}\n快捷键 ⌘${i + 1} / ⌥${i + 1}`,
        onClick: () => setSeg(s.key),
      },
        h('span', { class: 'wd-flowseg-no', 'aria-hidden': 'true' }, s.no),
        h('span', { class: 'wd-flowseg-label' }, s.label),
        meta[s.key].badge ? h('span', { class: 'wd-flowseg-badge', 'aria-label': meta[s.key].aria }, String(meta[s.key].badge)) : null,
      )
      const kids = []
      WORKFLOW_SEGS.forEach((s, i) => {
        if (i) kids.push(h('span', { class: 'wd-flowseg-arrow', 'aria-hidden': 'true' }, ic('right', 11)))
        kids.push(btn(s, i))
      })
      return h('div', { class: 'wd-seg wd-flowseg', role: 'tablist', 'aria-label': '写作流程：笔记 → 大纲 → 章节 → 全文' }, kids)
    }

    /* —— ① 笔记：inbox 三态分段 —— */

    /**
     * 清单视图顶部的三态分段（候选池 / 未归类 / 已挂章节）。
     * onPick(kindFilter) 由调用方负责刷新清单；这里自己重绘分段本身，保证高亮跟上。
     */
    function renderInboxTriad(onPick) {
      const host = h('div', { class: 'wd-triad-host' })
      const paint = () => {
        const c = inboxCounts()
        const k = S.ui.noteKindFilter
        const item = (label, n, tip, on, onClick) => h('button', {
          class: 'wd-seg-btn wd-triad-btn' + (on ? ' on' : ''),
          type: 'button',
          title: tip,
          'aria-pressed': String(!!on),
          onClick,
        }, h('span', { class: 'wd-triad-label' }, label), h('span', { class: 'wd-flowseg-badge' }, n == null ? '…' : String(n)))
        host.innerHTML = ''
        appendChildren(host, [h('div', { class: 'wd-seg wd-triad', role: 'group', 'aria-label': '笔记收件箱：候选池 / 未归类 / 已挂章节' },
          item('候选池', c.candidate, '还没采纳的 Zotero 批注 / 文件切块（不落盘）：点一下打开「挑选批注…」，数量现算', false, () => openZoteroPicker()),
          item('未归类', c.unclassified, '已采纳、没挂任何节点：点一下只看这些，再点一下取消', k === 'unused', () => { onPick(k === 'unused' ? 'all' : 'unused'); paint() }),
          item('已挂章节', c.linked, '已挂到至少一个节点：点一下只看这些，再点一下取消', k === 'linked', () => { onPick(k === 'linked' ? 'all' : 'linked'); paint() }),
        )])
      }
      paint()
      return host
    }
