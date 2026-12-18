    /* ───────────────────────── 四段流程导航（设计稿 §3）+ inbox 三态（§4） ─────────────────────────
     *
     * 四段之间不做门禁：只做提示与计数，全部派生、不落盘。
     * 段位本身也是派生的——由既有的 S.ui.mode + S.ui.noteView 推出来，不新增第四个状态字段：
     *   ① 资料库 = library + 清单      ② 整理 = library + 整理
     *   ③ 整合   = write（看着笔记写本节草稿）   ④ 正文 = body（连续纸面）
     */

    const WORKFLOW_SEGS = [
      { key: 'inbox', no: '①', label: '资料库', hint: '笔记 inbox：候选池 → 未归类 → 已挂章节' },
      { key: 'organize', no: '②', label: '整理', hint: '三级大纲树 + 本节资料板 + 生成核心观点' },
      { key: 'draft', no: '③', label: '整合', hint: '看着本节的笔记写这一节的草稿' },
      { key: 'body', no: '④', label: '正文', hint: '各节草稿按大纲顺序连成连续正文' },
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

    function segCounts() {
      const leaves = outlineLeaves()
      const c = inboxCounts()
      return {
        candidate: c.candidate,
        unclassified: c.unclassified,
        linked: c.linked,
        todo: leaves.filter(x => !String(x.node.draft || '').trim()).length,
        drafting: leaves.filter(x => x.node.done !== true).length,
        issues: clientIssues().total,
      }
    }

    /* —— 顶栏：四段导航 —— */

    function renderSegNav() {
      if (!S.data.project) return null
      const cur = currentSeg()
      const c = segCounts()
      const meta = {
        inbox: { badge: c.unclassified, tip: `候选池 ${c.candidate == null ? '（打开「挑选批注…」后现算）' : c.candidate} · 未归类 ${c.unclassified} · 已挂章节 ${c.linked}` },
        organize: { badge: c.unclassified, tip: `未归类 ${c.unclassified} 条笔记还没挂到任何节点` },
        draft: { badge: c.todo, tip: `${c.todo} 节还没写` },
        body: { badge: c.drafting, tip: `${c.drafting} 节还是草稿 · 引用问题 ${c.issues}` },
      }
      const btn = (s, i) => h('button', {
        class: 'wd-seg-btn wd-flowseg-btn' + (cur === s.key ? ' on' : ''),
        type: 'button',
        role: 'tab',
        'aria-selected': String(cur === s.key),
        title: `${s.no} ${s.label}：${s.hint}\n${meta[s.key].tip}\n快捷键 ⌘${i + 1}`,
        onClick: () => setSeg(s.key),
      },
        h('span', { class: 'wd-flowseg-no' }, s.no),
        h('span', { class: 'wd-flowseg-label' }, s.label),
        meta[s.key].badge ? h('span', { class: 'wd-flowseg-badge', 'aria-label': `${meta[s.key].badge} 项待办` }, String(meta[s.key].badge)) : null,
      )
      const kids = []
      WORKFLOW_SEGS.forEach((s, i) => {
        if (i) kids.push(h('span', { class: 'wd-flowseg-arrow', 'aria-hidden': 'true' }, '→'))
        kids.push(btn(s, i))
      })
      return h('div', { class: 'wd-seg wd-flowseg', role: 'tablist', 'aria-label': '写作流程：资料库 → 整理 → 整合 → 正文' }, kids)
    }

    /* —— ① 资料库：inbox 三态分段 —— */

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
