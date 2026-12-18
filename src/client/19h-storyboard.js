/* ───────────────────────── storyboard 段落板（每张卡 = 计划中的一段） ───────────────────────── */

    /*
     * 大纲（章）→ 段落板（段：功能 / 一句话要点 / 依据）→ 正文（自由写的 Markdown）。
     * 卡片只是写作计划：不是分段编辑器，不校验正文结构；依据只挂素材（笔记/资料）不改稿，
     * 入稿仍走「插入摘录」（整条或选中文字）。数据存在章节节点的 storyboard 字段，随大纲保存。
     */

    const SB_ROLES = [
      ['claim', '论点', '论点'],
      ['reason', '理由', '理由'],
      ['evidence', '证据', '证据'],
      ['rebuttal', '回应与反驳', '回应'],
      ['transition', '过渡', '过渡'],
      ['summary', '小结', '小结'],
      ['other', '其他', '其他'],
    ]

    function sbRoleLabel(role, short) {
      const hit = SB_ROLES.find(r => r[0] === role)
      if (!hit) return '其他'
      return short ? hit[2] : hit[1]
    }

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

    /** 「段落板 / 正文」视图切换。 */
    function setSbView(view) {
      const next = view === 'board' ? 'board' : 'draft'
      if ((S.transient.sbView === 'board' ? 'board' : 'draft') === next) return
      S.transient.sbView = next
      S.transient.sbCardId = null
      refreshRegion('center')
    }

    function addStoryboardCard(chapterId) {
      const hit = findChapter(S.data.outline, chapterId)
      if (!hit) return
      const list = ensureStoryboard(hit.node)
      const card = { id: newSbCardId(), role: list.length === 0 ? 'claim' : 'reason', claim: '', note: '', evidence: [] }
      list.push(card)
      scheduleSave()
      S.transient.sbView = 'board'
      S.transient.sbCardId = card.id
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

    function setStoryboardRole(chapterId, cardId, role) {
      const hit = findChapter(S.data.outline, chapterId)
      if (!hit) return
      const card = storyboardOf(hit.node).find(c => c.id === cardId)
      if (!card) return
      card.role = SB_ROLES.some(r => r[0] === role) ? role : 'other'
      scheduleSave()
      refreshRegion('center')
    }

    /** 某条笔记 / 资料被本节哪些段落卡挂为依据（返回 1 起的段号数组）。 */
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

    /** 把笔记 / 资料挂到某张段落卡的「依据」里——只挂素材，不写入正文。 */
    function addCardEvidence(chapterId, cardId, kind, id) {
      if (kind !== 'note' && kind !== 'file') return
      const hit = findChapter(S.data.outline, chapterId)
      if (!hit) return
      const card = storyboardOf(hit.node).find(c => c.id === cardId)
      if (!card) return
      if (cardHasEvidence(card, kind, id)) { toast('这条依据已经挂在这张段落卡上了'); return }
      if (!Array.isArray(card.evidence)) card.evidence = []
      card.evidence.push({ kind, id })
      scheduleSave()
      refreshRegions(['center', 'materials'])
      toast('已挂为这一段的依据（不写入正文）')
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

    /** 依据槽的拖放绑定：把右侧「本章材料」的笔记 / 资料拖进来即挂为依据（不写正文）。 */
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

    /** 「＋ 依据」菜单：列出本章已挂的笔记与资料（还没挂到本章的先去右侧「添加」）。 */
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

    function selectionTextIn(el) {
      const sel = window.getSelection && window.getSelection()
      if (!sel || sel.isCollapsed || !sel.rangeCount) return ''
      const range = sel.getRangeAt(0)
      if (!el.contains(range.commonAncestorContainer)) return ''
      return String(sel.toString() || '').trim()
    }

    /** 选中某张卡时把它的依据笔记全文拉下来（详情里可读全文、选段插入）。 */
    function selectSbCard(chapter, cardId) {
      const active = S.transient.sbCardId === cardId
      S.transient.sbCardId = active ? null : cardId
      refreshRegion('center')
      if (active) return
      const card = storyboardOf(chapter).find(c => c.id === cardId)
      if (!card) return
      const pending = (card.evidence || []).filter(e => e.kind === 'note')
        .map(e => S.data.notes.find(n => n.id === e.id)).filter(n => n && n.content === undefined)
      if (!pending.length) return
      Promise.all(pending.map(n => ensureNoteFull(n.id).catch(() => null))).then(() => {
        if (S.transient.sbCardId === cardId) refreshRegion('center')
      })
    }

    /* —— 正文视图：可收起的段落条 + 选中卡的要点/依据详情 —— */

    function renderStoryboardBar(chapter) {
      const cards = storyboardOf(chapter)
      if (!cards.length) return null
      const doneN = cards.filter(c => c.done).length
      const open = S.transient.sbBarOpen !== false
      const headBtn = h('button', {
        class: 'wd-sb-barhead', type: 'button', 'aria-expanded': String(open),
        title: open ? '收起段落板' : '展开段落板（写这一段时可以对照要点和依据）',
        onClick: () => { S.transient.sbBarOpen = !open; refreshRegion('center') },
      }, ic(open ? 'down' : 'right', 12), h('span', { class: 'wd-sb-bartitle' }, '段落板'), h('span', { class: 'wd-faint' }, `${cards.length} 段 · 已写 ${doneN} 段`))

      const chips = open ? h('div', { class: 'wd-sb-chips' }, cards.map((c, i) => {
        const active = S.transient.sbCardId === c.id
        return h('button', {
          class: 'wd-sb-chip wd-sb-tone-' + c.role + (c.done ? ' done' : '') + (active ? ' active' : ''),
          type: 'button',
          title: (c.claim || '（未写要点）') + '｜点击查看要点与依据',
          onClick: () => selectSbCard(chapter, c.id),
        },
          h('span', { class: 'wd-sb-num' }, c.done ? '✓' : String(i + 1)),
          h('span', { class: 'wd-sb-role' }, sbRoleLabel(c.role, true)),
          h('span', { class: 'wd-sb-claim' }, c.claim || '（未写要点）'),
          (c.evidence && c.evidence.length) ? h('span', { class: 'wd-sb-evcount', title: `依据 ${c.evidence.length} 条` }, '依据 ' + c.evidence.length) : null,
        )
      })) : null

      const idx = cards.findIndex(c => c.id === S.transient.sbCardId)
      const detail = open && idx >= 0 ? renderSbCardDetail(chapter, cards[idx], idx) : null
      return h('div', { class: 'wd-sb-bar' }, headBtn, chips, detail)
    }

    function renderSbEvidenceRead(chapter, card) {
      const evs = card.evidence || []
      if (!evs.length) return h('div', { class: 'wd-faint', style: { fontSize: '11.5px' } }, '这一段还没有挂依据。可在「段落板」里把右侧笔记拖到依据槽，或点「＋ 依据」。')
      return h('div', { class: 'wd-sb-evlist' }, evs.map(ev => {
        if (ev.kind === 'note') {
          const n = S.data.notes.find(x => x.id === ev.id)
          if (!n) return h('div', { class: 'wd-sb-evitem' }, h('div', { class: 'wd-sb-evitem-head' }, '（笔记已删除）'))
          const text = noteReadableText(noteText(n)) || '（空）'
          const textBox = h('div', { class: 'wd-sb-evtext', tabindex: '0' }, text)
          const insBtn = h('button', {
            class: 'wd-btn wd-btn-sm', type: 'button',
            title: '插入到正文光标处（光标不在正文时插到末尾）；在下面文字里选中一段后只插入选中的那段',
            onClick: () => {
              const picked = selectionTextIn(textBox)
              insertNoteExcerpt(n, picked || undefined)
            },
          }, ic('note', 12), '插入摘录')
          insBtn.addEventListener('mousedown', e => e.preventDefault())
          textBox.addEventListener('mouseup', () => { const picked = selectionTextIn(textBox); insBtn.lastChild.textContent = picked ? '插入选中的文字' : '插入摘录'; insBtn.classList.toggle('wd-btn-primary', !!picked) })
          return h('div', { class: 'wd-sb-evitem' },
            h('div', { class: 'wd-sb-evitem-head' },
              ic('note', 12),
              h('span', { class: 't', title: n.title || '未命名笔记' }, n.title || '未命名笔记'),
              h('button', { class: 'wd-btn wd-btn-sm', type: 'button', title: '速读全文（不改稿）', onClick: () => openNotePeek(n.id, chapter.noteIds || []) }, '读全文'),
              h('button', { class: 'wd-iconbtn', type: 'button', title: '从这一段的依据中移除', onClick: () => removeCardEvidence(chapter.id, card.id, 'note', n.id) }, ic('close', 11)),
            ),
            textBox,
            h('div', { class: 'wd-sb-evacts' }, insBtn),
          )
        }
        const f = S.data.files.find(x => x.id === ev.id)
        return h('div', { class: 'wd-sb-evitem' },
          h('div', { class: 'wd-sb-evitem-head' },
            ic('file', 12),
            h('span', { class: 't', title: f ? f.name : '' }, f ? f.name : '（资料已删除）'),
            f ? h('button', { class: 'wd-btn wd-btn-sm', type: 'button', onClick: () => openFileModal(f.id) }, '查看') : null,
            h('button', { class: 'wd-iconbtn', type: 'button', title: '从这一段的依据中移除', onClick: () => removeCardEvidence(chapter.id, card.id, 'file', f ? f.id : ev.id) }, ic('close', 11)),
          ),
        )
      }))
    }

    function renderSbCardDetail(chapter, card, idx) {
      return h('div', { class: 'wd-sb-detail' },
        h('div', { class: 'wd-sb-detail-head' },
          h('span', { class: 'wd-sb-num' }, card.done ? '✓' : String(idx + 1)),
          h('span', { class: 'wd-sb-role' }, sbRoleLabel(card.role)),
          h('span', { class: 'grow' }),
          h('button', { class: 'wd-btn wd-btn-sm' + (card.done ? ' wd-btn-primary' : ''), type: 'button', onClick: () => toggleStoryboardDone(chapter.id, card.id) }, card.done ? ic('check', 12) : null, card.done ? '已写完' : '标记已写完'),
          h('button', { class: 'wd-btn wd-btn-sm', type: 'button', title: '到段落板里修改这张卡', onClick: () => setSbView('board') }, ic('pen', 12), '在段落板中编辑'),
          h('button', { class: 'wd-iconbtn', type: 'button', title: '收起', 'aria-label': '收起卡片详情', onClick: () => { S.transient.sbCardId = null; refreshRegion('center') } }, ic('close', 12)),
        ),
        h('div', { class: 'wd-sb-detail-claim' }, card.claim || '（这一段的要点还没写）'),
        card.note ? h('div', { class: 'wd-sb-detail-note' }, '提醒：' + card.note) : null,
        renderSbEvidenceRead(chapter, card),
      )
    }

    /* —— 段落板视图：整页卡片编辑 —— */

    function renderStoryboardBoard(chapter) {
      const cards = storyboardOf(chapter)
      const tool = h('div', { class: 'wd-sb-boardtool' },
        h('div', { style: { minWidth: 0 } },
          h('div', { class: 'wd-sb-boardtitle' }, '段落板'),
          h('div', { class: 'wd-form-hint' }, '按写作顺序给本节排段：一张卡 = 一段。选功能、写一句话要点，再把右侧「本章材料」里的笔记拖进依据槽。卡片只是提纲，不写入正文。'),
        ),
        h('span', { class: 'grow' }),
        h('button', { class: 'wd-btn wd-btn-primary wd-btn-sm', type: 'button', onClick: () => addStoryboardCard(chapter.id) }, ic('plus', 13), '新增段落'),
      )
      const list = cards.length
        ? h('div', { class: 'wd-sb-cards' }, cards.map((c, i) => renderStoryboardCard(chapter, c, i, cards.length)))
        : h('div', { class: 'wd-empty', style: { padding: '34px 20px' } }, '这一节还没有段落卡。\n点右上角「新增段落」开始摆段落板：先想清楚这一节分几段、每段做什么、靠哪条笔记撑。')
      return h('div', { class: 'wd-sb-board wd-scroll', 'data-scroll-key': 'sb-board:' + chapter.id }, tool, list)
    }

    function renderStoryboardCard(chapter, card, i, total) {
      const claimArea = h('textarea', { class: 'wd-textarea wd-sb-claiminput', rows: 2, placeholder: '一句话要点：这一段要说的核心话（一两句，不是正文）', 'data-sb-field': 'claim', 'aria-label': '本段要点' })
      claimArea.value = card.claim || ''
      claimArea.addEventListener('input', () => { card.claim = claimArea.value; scheduleSave(); autoGrow(claimArea) })

      const noteInput = h('input', { class: 'wd-input wd-sb-noteinput', value: card.note || '', placeholder: '写作提醒（可选）：例如「这里要引闵福德 2004 的访谈」', 'data-sb-field': 'note', 'aria-label': '写作提醒' })
      noteInput.addEventListener('input', () => { card.note = noteInput.value; scheduleSave() })

      const roleSel = h('select', { class: 'wd-select wd-sb-rolesel', title: '这一段在论证里承担什么', 'aria-label': '段落功能' },
        SB_ROLES.map(([key, label]) => {
          const o = h('option', { value: key }, label)
          if (key === card.role) o.selected = true
          return o
        }))
      roleSel.addEventListener('change', () => setStoryboardRole(chapter.id, card.id, roleSel.value))

      const evzone = h('div', { class: 'wd-sb-evzone' },
        h('span', { class: 'wd-sb-evlabel' }, '依据'),
        (card.evidence || []).length
          ? card.evidence.map(ev => h('span', { class: 'wd-sb-evchip' },
              ic(ev.kind === 'note' ? 'note' : 'file', 11),
              h('span', { class: 't', title: evidenceLabel(ev.kind, ev.id) }, evidenceLabel(ev.kind, ev.id)),
              h('button', { class: 'wd-iconbtn', type: 'button', title: '移出依据', 'aria-label': '移出依据', onClick: e => { e.stopPropagation(); removeCardEvidence(chapter.id, card.id, ev.kind, ev.id) } }, ic('close', 10)),
            ))
          : h('span', { class: 'wd-faint', style: { fontSize: '11.5px' } }, '还没有依据：把右侧的笔记拖到这里，或点「依据」'),
        h('button', { class: 'wd-btn wd-btn-sm', type: 'button', title: '从本章已挂的笔记 / 资料里选一条', onClick: e => openSbEvidenceMenu(e.currentTarget, chapter, card) }, ic('plus', 12), '依据'),
      )
      bindEvidenceDrop(evzone, chapter.id, card.id)

      return h('div', { class: 'wd-sb-card wd-sb-tone-' + card.role + (card.done ? ' done' : ''), dataset: { sbCard: card.id } },
        h('div', { class: 'wd-sb-cardhead' },
          h('span', { class: 'wd-sb-num' }, card.done ? '✓' : String(i + 1)),
          roleSel,
          h('span', { class: 'grow' }),
          h('button', { class: 'wd-btn wd-btn-sm' + (card.done ? ' wd-btn-primary' : ''), type: 'button', title: card.done ? '取消「已写」标记' : '标记这一段已经写进正文', onClick: () => toggleStoryboardDone(chapter.id, card.id) }, card.done ? ic('check', 12) : null, card.done ? '已写' : '标记已写'),
          h('button', { class: 'wd-iconbtn', type: 'button', title: '上移一段', disabled: i === 0, 'aria-label': '上移', onClick: () => moveStoryboardCard(chapter.id, card.id, -1) }, ic('up', 13)),
          h('button', { class: 'wd-iconbtn', type: 'button', title: '下移一段', disabled: i === total - 1, 'aria-label': '下移', onClick: () => moveStoryboardCard(chapter.id, card.id, 1) }, ic('down', 13)),
          h('button', { class: 'wd-iconbtn', type: 'button', title: '删除这张段落卡', 'aria-label': '删除段落卡', onClick: () => removeStoryboardCard(chapter.id, card.id) }, ic('trash', 13)),
        ),
        claimArea,
        noteInput,
        evzone,
      )
    }