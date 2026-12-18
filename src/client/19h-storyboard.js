/* ───────────────────────── storyboard 段落板（左栏：每张卡 = 计划中的一段） ───────────────────────── */

    /*
     * 大纲（章）→ 段落板（段：主旨 / 内容 / 材料）→ 正文（自由写的 Markdown）。
     * 卡片只是写作计划：不分类“论点/理由”，不校验正文结构；材料只挂素材（笔记/资料），
     * 点材料标签去速读/停靠阅读并选段插入，或直接拖进正文。数据存在章节节点的 storyboard 字段，随大纲保存。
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

    function setSbPaneOpen(open) {
      S.ui.sbPaneOpen = !!open
      saveUiPrefs()
      refreshRegion('center')
    }

    function addStoryboardCard(chapterId) {
      const hit = findChapter(S.data.outline, chapterId)
      if (!hit) return
      const list = ensureStoryboard(hit.node)
      const card = { id: newSbCardId(), claim: '', note: '', evidence: [] }
      list.push(card)
      scheduleSave()
      if (S.ui.sbPaneOpen === false) { S.ui.sbPaneOpen = true; saveUiPrefs() }
      refreshRegions(['center', 'materials'])
      setTimeout(() => {
        const el = rootEl && rootEl.querySelector(`[data-sb-card="${card.id}"] [data-sb-field="claim"]`)
        if (el) el.focus()
      }, 30)
    }

    function removeStoryboardCard(chapterId, cardId) {
      const hit = findChapter(S.data.outline, chapterId)
      if (!hit) return
      hit.node.storyboard = storyboardOf(hit.node).filter(c => c.id !== cardId)
      if (S.transient.sbCardId === cardId) S.transient.sbCardId = null
      scheduleSave()
      refreshRegions(['center', 'materials'])
      toast('已删除这张段落卡')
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
      refreshRegions(['center', 'materials'])
    }

    function toggleStoryboardDone(chapterId, cardId) {
      const hit = findChapter(S.data.outline, chapterId)
      if (!hit) return
      const card = storyboardOf(hit.node).find(c => c.id === cardId)
      if (!card) return
      if (card.done) delete card.done
      else card.done = true
      scheduleSave()
      refreshRegions(['center', 'materials'])
    }

    /** 某条笔记 / 资料被本节哪些段落卡挂为「材料」（返回 1 起的段号数组）。 */
    function storyboardCardRefs(chapter, kind, id) {
      const out = []
      storyboardOf(chapter).forEach((c, i) => {
        if ((c.evidence || []).some(e => e && e.kind === kind && e.id === id)) out.push(i + 1)
      })
      return out
    }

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

    /** 把笔记 / 资料挂到某张段落卡的「材料」里——只挂素材，不写入正文。 */
    function addCardEvidence(chapterId, cardId, kind, id) {
      if (kind !== 'note' && kind !== 'file') return
      const hit = findChapter(S.data.outline, chapterId)
      if (!hit) return
      const card = storyboardOf(hit.node).find(c => c.id === cardId)
      if (!card) return
      if (cardHasEvidence(card, kind, id)) { toast('这条材料已经挂在这段上了'); return }
      if (!Array.isArray(card.evidence)) card.evidence = []
      card.evidence.push({ kind, id })
      scheduleSave()
      refreshRegions(['center', 'materials'])
      toast('已挂为这一段的材料（不写入正文）')
    }

    function removeCardEvidence(chapterId, cardId, kind, id) {
      const hit = findChapter(S.data.outline, chapterId)
      if (!hit) return
      const card = storyboardOf(hit.node).find(c => c.id === cardId)
      if (!card) return
      card.evidence = (card.evidence || []).filter(e => !(e && e.kind === kind && e.id === id))
      scheduleSave()
      refreshRegions(['center', 'materials'])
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

    /** 材料槽的拖放绑定：把右侧「本章材料」的笔记 / 资料拖进来即挂为这段的材料（不写正文）。 */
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

    /* —— 单张段落卡（左栏与窄窗口顶部条共用） —— */

    function renderStoryboardCard(chapter, card, i, total) {
      const claimArea = h('textarea', { class: 'wd-textarea wd-sb-claiminput', rows: 1, placeholder: '主旨：这一段用一句话说什么', 'data-sb-field': 'claim', 'aria-label': '本段主旨' })
      claimArea.value = card.claim || ''
      claimArea.addEventListener('input', () => { card.claim = claimArea.value; scheduleSave(); autoGrow(claimArea) })

      const contentArea = h('textarea', { class: 'wd-textarea wd-sb-contentinput', rows: 2, placeholder: '内容：准备怎么展开（分点 / 例子 / 过渡；可留空）', 'data-sb-field': 'content', 'aria-label': '本段内容' })
      contentArea.value = card.note || ''
      contentArea.addEventListener('input', () => { card.note = contentArea.value; scheduleSave(); autoGrow(contentArea) })

      const evzone = h('div', { class: 'wd-sb-evzone' },
        h('span', { class: 'wd-sb-evlabel' }, '材料'),
        (card.evidence || []).length
          ? card.evidence.map(ev => renderSbEvChip(chapter, card, ev))
          : h('span', { class: 'wd-faint', style: { fontSize: '11px' } }, '还没有材料：把右侧笔记拖到这里'),
        h('button', { class: 'wd-btn wd-btn-sm wd-sb-addbtn', type: 'button', title: '从本章已挂的笔记 / 资料里选一条', onClick: e => openSbEvidenceMenu(e.currentTarget, chapter, card) }, ic('plus', 11), '材料'),
      )
      bindEvidenceDrop(evzone, chapter.id, card.id)

      return h('div', { class: 'wd-sb-card' + (card.done ? ' done' : ''), dataset: { sbCard: card.id } },
        h('div', { class: 'wd-sb-cardhead' },
          h('span', { class: 'wd-sb-num' }, card.done ? '✓' : String(i + 1)),
          h('span', { class: 'grow' }),
          h('button', { class: 'wd-iconbtn wd-sb-donebtn' + (card.done ? ' on' : ''), type: 'button', title: card.done ? '取消「已写」标记' : '标记这一段已经写进正文', 'aria-label': card.done ? '取消已写' : '标记已写', onClick: () => toggleStoryboardDone(chapter.id, card.id) }, ic('check', 12)),
          h('button', { class: 'wd-iconbtn', type: 'button', title: '上移一段', disabled: i === 0, 'aria-label': '上移', onClick: () => moveStoryboardCard(chapter.id, card.id, -1) }, ic('up', 12)),
          h('button', { class: 'wd-iconbtn', type: 'button', title: '下移一段', disabled: i === total - 1, 'aria-label': '下移', onClick: () => moveStoryboardCard(chapter.id, card.id, 1) }, ic('down', 12)),
          h('button', { class: 'wd-iconbtn', type: 'button', title: '删除这张段落卡', 'aria-label': '删除段落卡', onClick: () => removeStoryboardCard(chapter.id, card.id) }, ic('trash', 12)),
        ),
        claimArea,
        contentArea,
        evzone,
      )
    }

    /* —— 宽窗口：编辑区左栏「段落板」 —— */

    function renderStoryboardPane(chapter) {
      const cards = storyboardOf(chapter)
      const doneN = cards.filter(c => c.done).length
      const head = h('div', { class: 'wd-sb-pane-head' },
        h('span', { class: 'wd-sb-bartitle' }, '段落板'),
        h('span', { class: 'wd-faint', style: { fontSize: '11px' } }, cards.length ? `${cards.length} 段 · 已写 ${doneN}` : '先定段，再写'),
        h('span', { class: 'grow' }),
        h('button', { class: 'wd-btn wd-btn-sm wd-sb-addbtn', type: 'button', title: '给这一节加一张段落卡', onClick: () => addStoryboardCard(chapter.id) }, ic('plus', 12), '新增段落'),
      )
      const list = cards.length
        ? h('div', { class: 'wd-sb-pane-list wd-scroll', 'data-scroll-key': 'sb-pane:' + chapter.id },
            cards.map((c, i) => renderStoryboardCard(chapter, c, i, cards.length)))
        : h('div', { class: 'wd-sb-pane-list wd-scroll' },
            h('div', { class: 'wd-sb-pane-empty' },
              h('div', null, '这一节还没排段。'),
              h('div', { class: 'wd-faint' }, '每张卡是一段：写主旨、怎么展开（内容），再把要用的笔记拖进材料。'),
              h('button', { class: 'wd-btn wd-btn-sm', type: 'button', style: { marginTop: '8px' }, onClick: () => addStoryboardCard(chapter.id) }, ic('plus', 12), '新增第一段'),
            ))
      return h('div', { class: 'wd-sb-pane' }, head, list)
    }

    /* —— 窄窗口：收成正文上方的可收起段落条（点开卡片即可就地编辑） —— */

    function renderStoryboardBar(chapter) {
      const cards = storyboardOf(chapter)
      const doneN = cards.filter(c => c.done).length
      const open = S.transient.sbBarOpen !== false
      const headBtn = h('button', {
        class: 'wd-sb-barhead', type: 'button', 'aria-expanded': String(open),
        title: open ? '收起段落板' : '展开段落板',
        onClick: () => { S.transient.sbBarOpen = !open; refreshRegion('center') },
      }, ic(open ? 'down' : 'right', 12), h('span', { class: 'wd-sb-bartitle' }, '段落板'),
        h('span', { class: 'wd-faint' }, cards.length ? `${cards.length} 段 · 已写 ${doneN} 段` : '先定段，再写'))

      const chips = open && cards.length ? h('div', { class: 'wd-sb-chips' }, cards.map((c, i) => {
        const active = S.transient.sbCardId === c.id
        return h('button', {
          class: 'wd-sb-chip' + (c.done ? ' done' : '') + (active ? ' active' : ''),
          type: 'button',
          title: (c.claim || '（未写主旨）') + '｜点击展开编辑这张卡',
          onClick: () => { S.transient.sbCardId = c.id; refreshRegion('center') },
        },
          h('span', { class: 'wd-sb-num' }, c.done ? '✓' : String(i + 1)),
          h('span', { class: 'wd-sb-claim' }, c.claim || '（未写主旨）'),
          (c.evidence && c.evidence.length) ? h('span', { class: 'wd-sb-evcount', title: `材料 ${c.evidence.length} 条` }, '材 ' + c.evidence.length) : null,
        )
      })) : null

      let idx = cards.findIndex(c => c.id === S.transient.sbCardId)
      if (open && idx < 0 && cards.length) idx = 0
      const detail = open && idx >= 0
        ? renderStoryboardCard(chapter, cards[idx], idx, cards.length)
        : (open && !cards.length
            ? h('div', { class: 'wd-sb-bar-empty' },
                h('span', null, '这一节还没排段：每张卡是一段，写主旨、内容和材料。'),
                h('button', { class: 'wd-btn wd-btn-sm', type: 'button', onClick: () => addStoryboardCard(chapter.id) }, ic('plus', 12), '新增第一段'),
              )
            : null)
      return h('div', { class: 'wd-sb-bar wd-sb-mobile' }, headBtn, chips, detail)
    }