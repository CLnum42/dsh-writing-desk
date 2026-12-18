/* ───────────────────────── 计划条目（storyboard）：每章一个有序清单 ───────────────────────── */

    /*
     * 大纲（章）→ 计划条目（这一章打算写几段、每段说什么、挂哪些材料）→ 正文（一个连续的 Markdown 字符串）。
     *
     * 第 17 章口径：计划条目与正文段落之间**没有持久绑定**。第 i 条对第 i 段是渲染时的位置投影
     * （见 19q-paper-flow.js 的 paperProjection），不落盘、不维护、不会「失联」。
     * 旧数据里的 anchors / anchor 字段不再读取也不再写入（服务端会原样保留，无害）。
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

    /** 正文块（块级切分，返回 { kind, start, end, text }；见 19q-paper-flow.js 的 parseDraftBlocks）。 */
    function draftParagraphs(chapter) {
      return parseDraftBlocks(String(chapter && chapter.draft || ''))
    }

    function normParaText(text) {
      return String(text || '').replace(/\s+/g, ' ').trim()
    }

    function selectedChapterNode() {
      const hit = findChapter(S.data.outline, S.ui.selectedChapterId)
      return hit ? hit.node : null
    }

    /** 从一段正文开头取一句当作计划条目的主旨。 */
    function claimFromParagraph(text) {
      const one = normParaText(text).replace(/^[#>*\-\s]+/, '')
      const m = one.match(/^.*?[。！？!?；;]/)
      const cut = (m ? m[0] : one).replace(/[。！？!?；;]$/, '')
      return cut.length > 44 ? cut.slice(0, 44) + '…' : cut
    }

    const SB_ROLE_LABEL = { claim: '主张', reason: '理由', evidence: '证据', rebuttal: '反驳', transition: '过渡', summary: '小结', other: '其他' }
    const SB_ROLE_KEYS = ['claim', 'reason', 'evidence', 'rebuttal', 'transition', 'summary', 'other']

    function setCardRole(chapterId, cardId, role) {
      const hit = findChapter(S.data.outline, chapterId)
      if (!hit) return
      const card = storyboardOf(hit.node).find(c => c.id === cardId)
      if (!card) return
      card.role = SB_ROLE_KEYS.includes(role) ? role : 'other'
      scheduleSave()
    }

    /* —— 增删改 —— */

    /**
     * 计划条目变了之后刷新界面：材料栏的「当前段的材料」可能变；规划态要重画清单。
     * 写作态**不重绘中栏**——正文是一个连续 textarea，重建会丢光标与撤销栈。
     */
    function afterPlanChange() {
      refreshRegion('materials')
      if (typeof paperMode === 'function' && paperMode() === 'plan') refreshRegion('center')
    }

    /**
     * 新增一条计划条目。opts.at 指定插入位置（0 起，缺省追加到末尾）；opts.claim 预填主旨。
     * 插到中间会让后面条目与正文的 positional 对应整体顺延——这是显式动作，由调用方在提示里说明。
     */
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

    function moveStoryboardCard(chapterId, cardId, dir) {
      const hit = findChapter(S.data.outline, chapterId)
      if (!hit) return
      const list = ensureStoryboard(hit.node)
      const i = list.findIndex(c => c.id === cardId)
      const j = i + dir
      if (i < 0 || j < 0 || j >= list.length) return
      const tmp = list[i]; list[i] = list[j]; list[j] = tmp
      scheduleSave()
      afterPlanChange()
    }

    function toggleStoryboardDone(chapterId, cardId) {
      const hit = findChapter(S.data.outline, chapterId)
      if (!hit) return
      const card = storyboardOf(hit.node).find(c => c.id === cardId)
      if (!card) return
      if (card.done) delete card.done
      else card.done = true
      scheduleSave()
      afterPlanChange()
    }

    /** 某条笔记 / 资料被本节哪些计划条目挂为「材料」（返回 1 起的序号数组）。 */
    function storyboardCardRefs(chapter, kind, id) {
      const out = []
      storyboardOf(chapter).forEach((c, i) => {
        if ((c.evidence || []).some(e => e && e.kind === kind && e.id === id)) out.push(i + 1)
      })
      return out
    }

    /* —— 材料（证据引用）：结构 → 笔记/资料 的多对多引用，唯一落盘的关系 —— */

    function evidenceLabel(kind, id) {
      if (kind === 'note') {
        const n = S.data.notes.find(x => x.id === id)
        return n ? (n.title || '未命名笔记') : '（笔记已删除）'
      }
      const f = S.data.files.find(x => x.id === id)
      return f ? f.name : '（资料已删除）'
    }

    function cardHasEvidence(card, kind, id) {
      return (card.evidence || []).some(e => e && e.kind === kind && e.id === id)
    }

    /** 把笔记 / 资料挂到某条计划条目的「材料」里——只挂素材，不写入正文。 */
    function addCardEvidence(chapterId, cardId, kind, id) {
      if (kind !== 'note' && kind !== 'file') return
      const hit = findChapter(S.data.outline, chapterId)
      if (!hit) return
      const card = storyboardOf(hit.node).find(c => c.id === cardId)
      if (!card) return
      if (cardHasEvidence(card, kind, id)) { toast('这条材料已经挂在这一条上了'); return }
      if (!Array.isArray(card.evidence)) card.evidence = []
      card.evidence.push({ kind, id })
      scheduleSave()
      afterPlanChange()
      toast('已挂为这一条的材料（不写入正文）')
    }

    function removeCardEvidence(chapterId, cardId, kind, id) {
      const hit = findChapter(S.data.outline, chapterId)
      if (!hit) return
      const card = storyboardOf(hit.node).find(c => c.id === cardId)
      if (!card) return
      card.evidence = (card.evidence || []).filter(e => !(e && e.kind === kind && e.id === id))
      scheduleSave()
      afterPlanChange()
    }

    function dragHasMaterial(e) {
      const t = e.dataTransfer && e.dataTransfer.types
      return !!t && Array.prototype.includes.call(t, 'application/x-wd-material')
    }

    function readMaterialDrag(e) {
      try {
        const raw = e.dataTransfer.getData('application/x-wd-material')
        if (!raw) return null
        const data = JSON.parse(raw)
        if (data && (data.kind === 'note' || data.kind === 'file') && typeof data.id === 'string' && data.id) return data
      } catch { /* ignore */ }
      return null
    }

    /** 材料槽的拖放绑定：把右侧「本章材料」的笔记 / 资料拖进来即挂为这一条的材料（不写正文）。 */
    function bindEvidenceDrop(el, chapterId, cardId) {
      el.addEventListener('dragover', e => {
        if (!dragHasMaterial(e)) return
        e.preventDefault()
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
        el.classList.add('over')
      })
      el.addEventListener('dragleave', e => { if (!el.contains(e.relatedTarget)) el.classList.remove('over') })
      el.addEventListener('drop', e => {
        if (!dragHasMaterial(e)) return
        e.preventDefault()
        el.classList.remove('over')
        const data = readMaterialDrag(e)
        if (data) addCardEvidence(chapterId, cardId, data.kind, data.id)
      })
      return el
    }

    /** 「＋ 材料」菜单：列出本章已挂的笔记与资料（还没挂到本章的先去右侧「添加」）。 */
    function openSbEvidenceMenu(anchor, chapter, card) {
      const notes = (chapter.noteIds || []).map(id => S.data.notes.find(n => n.id === id)).filter(Boolean)
      const files = (chapter.fileIds || []).map(id => S.data.files.find(f => f.id === id)).filter(Boolean)
      const items = []
      for (const n of notes) {
        items.push({
          label: n.title || '未命名笔记', icon: 'note',
          disabled: cardHasEvidence(card, 'note', n.id),
          hint: cardHasEvidence(card, 'note', n.id) ? '已挂' : '',
          onClick: () => addCardEvidence(chapter.id, card.id, 'note', n.id),
        })
      }
      for (const f of files) {
        items.push({
          label: f.name, icon: 'file',
          disabled: cardHasEvidence(card, 'file', f.id),
          hint: cardHasEvidence(card, 'file', f.id) ? '已挂' : '',
          onClick: () => addCardEvidence(chapter.id, card.id, 'file', f.id),
        })
      }
      if (!items.length) {
        items.push({ label: '本章还没有挂笔记或资料：先在右侧「本章材料」添加', disabled: true, onClick: () => {} })
      }
      openMenu(anchor, items)
    }

    /** 材料标签：笔记点开速读/停靠（可读全文、选段插入）；资料打开预览；× 移出。 */
    function renderSbEvChip(chapter, card, ev) {
      const label = evidenceLabel(ev.kind, ev.id)
      const openIt = () => {
        if (ev.kind === 'note') {
          const list = (chapter.noteIds || []).filter(id => S.data.notes.some(n => n.id === id))
          openNotePeek(ev.id, list.includes(ev.id) ? list : [ev.id, ...list])
        } else {
          const f = S.data.files.find(x => x.id === ev.id)
          if (f) openFileModal(f.id)
        }
      }
      return h('span', { class: 'wd-sb-evchip', title: ev.kind === 'note' ? '点击速读全文（可选中文字插入正文）；× 移出材料' : '点击查看资料；× 移出材料' },
        h('button', { class: 'wd-sb-evopen', type: 'button', onClick: openIt }, ic(ev.kind === 'note' ? 'note' : 'file', 11), h('span', { class: 't' }, label)),
        h('button', { class: 'wd-iconbtn', type: 'button', title: '移出材料', 'aria-label': '移出材料', onClick: e => { e.stopPropagation(); removeCardEvidence(chapter.id, card.id, ev.kind, ev.id) } }, ic('close', 10)),
      )
    }
