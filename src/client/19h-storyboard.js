/* ───────────────────────── 核心观点 / 计划条目（storyboard）：每章一个有序清单 ───────────────────────── */

    /*
     * 数据口径：章节节点的 storyboard 数组同时承载两类内容——
     *   · 核心观点（② 大纲 → 内容规划）：由「生成核心观点」写入或手动添加，字段 { id, role, claim, note, evidence }；
     *   · 旧版「计划条目」：仅作旧数据兼容保留（不再有生成入口，也不作为 ③ 章节页的写作区入口）。
     * 计划条目与正文段落之间没有持久绑定（旧 anchors / anchor 字段不再读写，服务端原样保留）。
     */

    function storyboardOf(chapter) {
      return chapter && Array.isArray(chapter.storyboard) ? chapter.storyboard : []
    }

    function ensureStoryboard(chapter) {
      if (!Array.isArray(chapter.storyboard)) chapter.storyboard = []
      return chapter.storyboard
    }

    function newSbCardId() {
      return 'sb_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7)
    }

    function selectedChapterNode() {
      const hit = findChapter(S.data.outline, S.ui.selectedChapterId)
      return hit ? hit.node : null
    }

    /* —— 增删改 —— */

    /** 核心观点 / 计划条目数据变了之后刷新写作页右栏材料；整理页由调用方自己 boardRefresh()。 */
    function afterPlanChange() {
      refreshRegion('materials')
    }

    /** 新增一条计划条目。opts.at 指定插入位置（0 起，缺省追加到末尾）；opts.claim 预填主旨。 */
    function addStoryboardCard(chapterId, opts = {}) {
      const hit = findChapter(S.data.outline, chapterId)
      if (!hit) return null
      const list = ensureStoryboard(hit.node)
      const card = { id: newSbCardId(), claim: opts.claim || '', note: '', evidence: [] }
      const at = Number.isInteger(opts.at) ? Math.max(0, Math.min(list.length, opts.at)) : list.length
      list.splice(at, 0, card)
      scheduleSave()
      afterPlanChange()
      return card
    }

    function removeStoryboardCard(chapterId, cardId) {
      const hit = findChapter(S.data.outline, chapterId)
      if (!hit) return
      hit.node.storyboard = storyboardOf(hit.node).filter(c => c.id !== cardId)
      scheduleSave()
      afterPlanChange()
    }