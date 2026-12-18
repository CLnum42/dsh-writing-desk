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

    function chapterHasDraft(chapter) {
      return !!(chapter && String(chapter.draft || '').trim())
    }

    /** 切入某章时决定段落板初始展开：手动钉住优先；否则空章节展开（规划），有正文收起（写作）。 */
    function syncSbPaneForChapter(chapter) {
      const id = chapter && chapter.id ? chapter.id : null
      if (id && S.transient.sbPinnedChapterId === id) return
      S.transient.sbPinnedChapterId = null
      S.transient.sbPaneOpen = !chapterHasDraft(chapter)
    }

    /** 手动切换：只看当前章（钉住本章）；切到别的章后按「空章规划、有正文写作」自动决定。 */
    function setSbPaneOpen(open) {
      S.transient.sbPaneOpen = !!open
      S.transient.sbPinnedChapterId = S.ui.selectedChapterId || null
      refreshRegion('center')
    }

    /** 正文段落（按空行切分，返回 { start, end, text }）。 */
    function draftParagraphs(chapter) {
      const text = String(chapter && chapter.draft || '')
      const out = []
      let pos = 0
      for (const part of text.split(/\n\s*\n/)) {
        const at = text.indexOf(part, pos)
        const start = at < 0 ? pos : at
        const end = start + part.length
        pos = end
        if (part.trim()) out.push({ start, end, text: part })
      }
      return out
    }

    function normParaText(text) {
      return String(text || '').replace(/\s+/g, ' ').trim()
    }

    /** 卡片对应的正文锚点列表（兼容旧的单 anchor 数字 / 对象写法）。 */
    function cardAnchors(card) {
      if (!card) return []
      if (Array.isArray(card.anchors)) return card.anchors.filter(a => a && typeof a === 'object')
      if (card.anchor != null) {
        if (Number.isInteger(card.anchor) && card.anchor >= 0) return [{ index: card.anchor }]
        if (typeof card.anchor === 'object') return [card.anchor]
      }
      return []
    }

    function ensureCardAnchors(card) {
      if (!Array.isArray(card.anchors)) {
        const old = cardAnchors(card)
        card.anchors = old
      }
      delete card.anchor
      return card.anchors
    }

    /** 用段落开头文字做内容身份（不像段号那样会被前后插入 / 删除带偏）。 */
    function makeAnchor(paragraph, idx) {
      const norm = normParaText(paragraph && paragraph.text)
      const out = { index: idx }
      if (norm) out.lead = norm.slice(0, 40)
      return out
    }

    /** 把锚点解析到当前正文段落：先按开头文字找，找不到再按旧段号兜底；找不到即返回失联。 */
    function resolveAnchor(paras, anchor) {
      if (!anchor || typeof anchor !== 'object') return null
      const idx = Number.isInteger(anchor.index) && anchor.index >= 0 ? anchor.index : -1
      const lead = typeof anchor.lead === 'string' ? normParaText(anchor.lead) : ''
      const norms = paras.map(p => normParaText(p.text))
      if (lead) {
        let hits = []
        for (let i = 0; i < norms.length; i++) if (norms[i].startsWith(lead)) hits.push(i)
        if (!hits.length && lead.length >= 6) {
          const short = lead.slice(0, Math.min(14, Math.max(8, Math.floor(lead.length * 0.5))))
          for (let i = 0; i < norms.length; i++) if (norms[i].startsWith(short)) hits.push(i)
        }
        if (hits.length) {
          let pick = hits[0], best = Infinity
          for (const i of hits) { const d = Math.abs(i - idx); if (d < best) { best = d; pick = i } }
          return { ok: true, idx: pick, p: paras[pick] }
        }
        return { ok: false, idx, lost: true }
      }
      if (idx >= 0 && idx < paras.length) return { ok: true, idx, p: paras[idx] }
      return { ok: false, idx, lost: true }
    }

    /** 软锚点：把当前光标所在的正文段落挂到这张卡上（一张卡可对应多段）。 */
    function bindCardToCaret(chapter, card) {
      const paras = draftParagraphs(chapter)
      if (!paras.length) { toast('正文里还没有段落：先写一段，再回来关联'); return }
      const ta = rootEl && rootEl.querySelector('.wd-draft')
      let caret = ta ? ta.selectionStart : (S.transient.caret && S.transient.caret.chapterId === chapter.id ? S.transient.caret.start : null)
      if (caret == null) caret = 0
      let idx = paras.findIndex(p => caret >= p.start && caret <= p.end)
      if (idx < 0) {
        for (let k = paras.length - 1; k >= 0; k--) { if (paras[k].start <= caret) { idx = k; break } }
      }
      if (idx < 0) idx = 0
      const list = ensureCardAnchors(card)
      if (list.some(a => resolveAnchor(paras, a)?.ok && resolveAnchor(paras, a).idx === idx)) {
        toast('这张卡已经对应正文这一段了'); return
      }
      list.push(makeAnchor(paras[idx], idx))
      scheduleSave()
      refreshRegion('center')
      toast(`已对应到正文第 ${idx + 1} 段（${paras[idx].text.trim().length} 字）`)
    }

    /** 从段落卡跳到正文对应段落（光标落到段首并滚到可视区）。 */
    function focusDraftParagraph(chapter, idx) {
      const paras = draftParagraphs(chapter)
      const p = paras[idx]
      if (!p) { toast(`正文里已没有第 ${idx + 1} 段（正文改动过，可重新关联）`); return }
      const ta = rootEl && rootEl.querySelector('.wd-draft')
      if (!ta) return
      try {
        ta.focus()
        ta.setSelectionRange(p.start, p.start)
        ta.scrollTop = Math.max(0, Math.round((p.start / Math.max(1, ta.value.length)) * ta.scrollHeight) - 30)
      } catch { /* ignore */ }
      S.transient.caret = { chapterId: chapter.id, start: p.start, end: p.start }
    }

    /** 从段落开头取一句当作新卡的主旨。 */
    function claimFromParagraph(text) {
      const one = normParaText(text).replace(/^[#>*\-\s]+/, '')
      const m = one.match(/^.*?[。！？!?；;]/)
      const cut = (m ? m[0] : one).replace(/[。！？!?；;]$/, '')
      return cut.length > 44 ? cut.slice(0, 44) + '…' : cut
    }

    function cardAnchorSummary(chapter, card) {
      const paras = draftParagraphs(chapter)
      const anchors = cardAnchors(card)
      const rs = anchors.map(a => ({ a, r: resolveAnchor(paras, a) })).filter(x => x.r)
      const oks = rs.filter(x => x.r.ok).map(x => x.r.idx)
      const lost = rs.some(x => x.r.lost)
      return { oks, lost }
    }

    /* —— 对照正文：计划（段落板）与正文实际的差异清单 —— */

    function openStoryboardCompare(chapterId) {
      const box = h('div', { class: 'wd-cmp' })
      const rerender = () => {
        const hit = findChapter(S.data.outline, chapterId)
        if (!hit) { closeModal(true); return }
        while (box.firstChild) box.removeChild(box.firstChild)
        box.appendChild(renderCompareBody(hit.node, rerender))
      }
      showModal({
        title: '对照正文',
        width: 680,
        content: box,
        footer: h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, '关闭'),
      })
      rerender()
    }

    function renderCompareBody(chapter, rerender) {
      const paras = draftParagraphs(chapter)
      const cards = storyboardOf(chapter)
      const judged = cards.map((c, i) => {
        const anchors = cardAnchors(c)
        const rs = anchors.map(a => resolveAnchor(paras, a)).filter(Boolean)
        const oks = rs.filter(r => r.ok)
        const lostN = rs.filter(r => r.lost).length
        return { c, i, total: cards.length, anchors, oks, lostN }
      })
      const okSet = new Set()
      for (const j of judged) for (const r of j.oks) okSet.add(r.idx)
      const unbound = judged.filter(j => j.anchors.length === 0)
      const lost = judged.filter(j => j.anchors.length > 0 && j.oks.length === 0)
      const linked = judged.filter(j => j.oks.length > 0)
      const orphanParas = paras.map((p, idx) => ({ p, idx })).filter(x => !okSet.has(x.idx))

      const jump = idx => { closeModal(true); focusDraftParagraph(chapter, idx) }
      const afterChange = (msg) => {
        scheduleSave()
        refreshRegions(['center', 'materials'])
        rerender()
        if (msg) toast(msg)
      }
      const section = (title, count, rows, emptyText) => h('div', { class: 'wd-cmp-sec' },
        h('div', { class: 'wd-cmp-sechead' }, h('span', { class: 'wd-cmp-sectitle' }, title), h('span', { class: 'wd-cmp-count' }, String(count))),
        rows.length ? h('div', { class: 'wd-cmp-rows' }, rows) : h('div', { class: 'wd-cmp-empty' }, emptyText),
      )

      const cardRow = (j, extra) => h('div', { class: 'wd-cmp-row' },
        h('div', { class: 'wd-cmp-main' },
          h('span', { class: 'wd-sb-num' }, j.c.done ? '✓' : String(j.i + 1)),
          h('div', { class: 'wd-cmp-cardtext' },
            h('div', { class: 'wd-cmp-title' }, String(j.c.claim || '').trim() || h('span', { class: 'wd-faint' }, '（还没写主旨）')),
            extra || null,
          ),
        ),
      )

      const linkedRows = linked.map(j => {
        const parts = j.oks.map(r => {
          const p = r.p
          const link = h('button', { class: 'wd-cmp-link', type: 'button', title: '跳到正文这一段', onClick: () => jump(r.idx) }, `正文第 ${r.idx + 1} 段（${p ? normParaText(p.text).length : 0} 字）`)
          return link
        })
        return cardRow(j, h('div', { class: 'wd-cmp-sub' },
          parts,
          j.lostN ? h('span', { class: 'wd-cmp-warn' }, `另有 ${j.lostN} 段对应已失联`) : null,
        ))
      })

      const lostRows = lost.map(j => cardRow(j, h('div', { class: 'wd-cmp-sub' },
        h('span', { class: 'wd-cmp-warn' }, `对应段落已找不到（可能被删或改写）`),
        h('button', { class: 'wd-btn wd-btn-sm', type: 'button', title: '关联到正文中最后一次的光标位置', onClick: () => { const before = cardAnchors(j.c).length; bindCardToCaret(chapter, j.c); const now = cardAnchors(j.c).length; if (now > before) { rerender() } } }, '重新关联光标段'),
        h('button', { class: 'wd-btn wd-btn-sm', type: 'button', title: '清掉失联的对应关系，卡片保留为“未落位”', onClick: () => {
          j.c.anchors = cardAnchors(j.c).filter(a => { const r = resolveAnchor(paras, a); return r && r.ok })
          afterChange('已清除失联关系')
        } }, '清除失联'),
        h('button', { class: 'wd-btn wd-btn-sm wd-btn-danger', type: 'button', title: '删除这张段落卡', onClick: () => {
          removeStoryboardCard(chapter.id, j.c.id); rerender()
        } }, '删除卡片'),
      )))

      const unboundRows = unbound.map(j => cardRow(j, h('div', { class: 'wd-cmp-sub' },
        h('span', { class: 'wd-faint' }, '还没对应到正文'),
        h('button', { class: 'wd-btn wd-btn-sm', type: 'button', title: '关联到正文中最后一次的光标位置', onClick: () => { const before = cardAnchors(j.c).length; bindCardToCaret(chapter, j.c); if (cardAnchors(j.c).length > before) rerender() } }, '关联光标段'),
      )))

      const orphanRows = orphanParas.map(({ p, idx }) => {
        const txt = normParaText(p.text)
        const excerpt = txt.length > 80 ? txt.slice(0, 80) + '…' : txt
        const sel = h('select', { class: 'wd-select wd-cmp-select', 'aria-label': '选择要并入的段落卡' },
          cards.map((c, i) => h('option', { value: c.id }, `${i + 1}. ${(String(c.claim || '').trim() || '（还没写主旨）').slice(0, 16)}`)),
        )
        return h('div', { class: 'wd-cmp-row' },
          h('div', { class: 'wd-cmp-main' },
            h('div', { class: 'wd-cmp-parahead' },
              h('span', { class: 'wd-cmp-paraidx' }, `正文第 ${idx + 1} 段 · ${txt.length} 字`),
              h('button', { class: 'wd-cmp-link', type: 'button', onClick: () => jump(idx) }, '查看'),
            ),
            h('div', { class: 'wd-cmp-excerpt' }, excerpt),
            h('div', { class: 'wd-cmp-sub' },
              h('button', { class: 'wd-btn wd-btn-sm', type: 'button', title: '为这一段新建一张段落卡并自动对应', onClick: () => {
                const list = ensureStoryboard(chapter)
                const card = { id: newSbCardId(), claim: claimFromParagraph(p.text), note: '', evidence: [], anchors: [makeAnchor(p, idx)] }
                list.push(card)
                afterChange('已新建段落卡并对应到这一段')
              } }, '设为新卡'),
              cards.length ? h('span', { class: 'wd-cmp-merge' }, '并入', sel, h('button', { class: 'wd-btn wd-btn-sm', type: 'button', onClick: () => {
                const card = cards.find(c => c.id === sel.value)
                if (!card) return
                const list = ensureCardAnchors(card)
                list.push(makeAnchor(p, idx))
                afterChange('已并入所选段落卡')
              } }, '并入')) : null,
            ),
          ),
        )
      })

      const allGood = !orphanParas.length && !unbound.length && !lost.length && judged.every(j => !j.lostN)
      return h('div', { class: 'wd-cmp-body' },
        h('div', { class: 'wd-cmp-summary' },
          cards.length
            ? `${cards.length} 张段落卡 · ${paras.length} 段正文 · ${okSet.size} 段已对应${orphanParas.length ? ` · ${orphanParas.length} 段未归属` : ''}${lost.length ? ` · ${lost.length} 张卡失联` : ''}`
            : '这一节还没有段落卡；可以直接把正文段落设为新卡。',
        ),
        allGood && cards.length && paras.length ? h('div', { class: 'wd-cmp-ok' }, '✓ 段落板与正文完全对应') : null,
        section('正文新增 · 未归属段落', orphanParas.length, orphanRows, '没有新增的未归属段落。'),
        section('计划中未落位', lost.length + unbound.length, [...lostRows, ...unboundRows], '所有段落卡都已对应到正文。'),
        section('已对应', linked.length, linkedRows, '还没有段落卡对应到正文。'),
      )
    }

    function addStoryboardCard(chapterId) {
      const hit = findChapter(S.data.outline, chapterId)
      if (!hit) return
      const list = ensureStoryboard(hit.node)
      const card = { id: newSbCardId(), claim: '', note: '', evidence: [] }
      list.push(card)
      S.transient.sbCardId = card.id
      scheduleSave()
      if (!S.transient.sbPaneOpen) { S.transient.sbPaneOpen = true; S.transient.sbPinnedChapterId = hit.node.id }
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

    /* —— 单张段落卡（默认折叠只露主旨；点开展开 主旨 / 内容 / 材料 / 正文对应） —— */

    function renderStoryboardCard(chapter, card, i, total, forceOpen) {
      const isOpen = !!forceOpen || S.transient.sbCardId === card.id
      const doneBtn = (cls) => h('button', { class: 'wd-iconbtn wd-sb-donebtn' + (card.done ? ' on' : '') + (cls ? ' ' + cls : ''), type: 'button', title: card.done ? '取消「已写」标记' : '标记这一段已经写进正文', 'aria-label': card.done ? '取消已写' : '标记已写', onClick: e => { e.stopPropagation(); toggleStoryboardDone(chapter.id, card.id) } }, ic('check', 12))

      if (!isOpen) {
        const claimText = String(card.claim || '').trim()
        const evN = (card.evidence || []).length
        const asum = cardAnchorSummary(chapter, card)
        const anchorChip = asum.oks.length
          ? h('span', { class: 'wd-sb-anchorchip', title: '已对应正文第 ' + asum.oks.map(n => n + 1).join('、') + ' 段' }, '¶' + asum.oks.map(n => n + 1).join(','))
          : (asum.lost ? h('span', { class: 'wd-sb-anchorchip lost', title: '对应段落已找不到（可能被删或改写）' }, '失联') : null)
        return h('div', { class: 'wd-sb-card collapsed' + (card.done ? ' done' : ''), dataset: { sbCard: card.id } },
          h('div', { class: 'wd-sb-cardrow' },
            h('button', {
              class: 'wd-sb-summary', type: 'button', 'aria-expanded': 'false',
              title: (claimText || '（还没写主旨）') + '｜点击展开编辑这张卡',
              onClick: () => { S.transient.sbCardId = card.id; refreshRegion('center') },
            },
              h('span', { class: 'wd-sb-num' }, card.done ? '✓' : String(i + 1)),
              h('span', { class: 'wd-sb-summaryclaim' + (claimText ? '' : ' empty') }, claimText || '（还没写主旨）'),
              anchorChip,
              evN ? h('span', { class: 'wd-sb-evcount', title: `材料 ${evN} 条` }, '材 ' + evN) : null,
            ),
            doneBtn(),
          ),
        )
      }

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

      const parasNow = draftParagraphs(chapter)
      const anchorItems = cardAnchors(card).map((a, ai) => ({ a, ai, r: resolveAnchor(parasNow, a) })).filter(x => x.r)
      const anchorRow = h('div', { class: 'wd-sb-anchor' },
        anchorItems.length
          ? anchorItems.map(({ a, ai, r }) => r.ok
              ? h('span', { class: 'wd-sb-anchoritem', key: 'a' + ai },
                  h('button', { class: 'wd-sb-anchorbtn', type: 'button', title: '跳到正文这一段', onClick: () => focusDraftParagraph(chapter, r.idx) },
                    '正文第 ' + (r.idx + 1) + ' 段（' + normParaText(r.p.text).length + ' 字）'),
                  h('button', { class: 'wd-iconbtn', type: 'button', title: '解除对应', 'aria-label': '解除对应', onClick: () => { const list = ensureCardAnchors(card); const target = list.indexOf(a) >= 0 ? list.indexOf(a) : ai; if (target >= 0 && target < list.length) list.splice(target, 1); scheduleSave(); refreshRegion('center') } }, ic('close', 10)),
                )
              : h('span', { class: 'wd-sb-anchoritem lost', key: 'a' + ai },
                  h('span', { class: 'wd-sb-losttag', title: '原段落可能被删或改写' }, '对应段落已找不到'),
                  h('button', { class: 'wd-iconbtn', type: 'button', title: '清除这条失联对应', 'aria-label': '清除失联对应', onClick: () => { const list = ensureCardAnchors(card); const target = list.indexOf(a) >= 0 ? list.indexOf(a) : ai; if (target >= 0 && target < list.length) list.splice(target, 1); scheduleSave(); refreshRegion('center') } }, ic('close', 10)),
                ))
          : [h('span', { class: 'wd-faint wd-sb-anchortip' }, '还没对应到正文')],
        h('button', { class: 'wd-btn wd-btn-sm wd-sb-addbtn', type: 'button', title: '把当前光标所在的正文段落挂到这张卡上', onClick: () => bindCardToCaret(chapter, card) }, anchorItems.length ? '＋关联光标段' : '关联光标所在段'),
      )

      return h('div', { class: 'wd-sb-card open' + (card.done ? ' done' : ''), dataset: { sbCard: card.id } },
        h('div', { class: 'wd-sb-cardhead' },
          h('span', { class: 'wd-sb-num' }, card.done ? '✓' : String(i + 1)),
          h('span', { class: 'grow' }),
          forceOpen ? null : h('button', { class: 'wd-iconbtn', type: 'button', title: '收起这张卡', 'aria-label': '收起卡片', onClick: () => { S.transient.sbCardId = null; refreshRegion('center') } }, ic('right', 12)),
          doneBtn(),
          h('button', { class: 'wd-iconbtn', type: 'button', title: '上移一段', disabled: i === 0, 'aria-label': '上移', onClick: () => moveStoryboardCard(chapter.id, card.id, -1) }, ic('up', 12)),
          h('button', { class: 'wd-iconbtn', type: 'button', title: '下移一段', disabled: i === total - 1, 'aria-label': '下移', onClick: () => moveStoryboardCard(chapter.id, card.id, 1) }, ic('down', 12)),
          h('button', { class: 'wd-iconbtn', type: 'button', title: '删除这张段落卡', 'aria-label': '删除段落卡', onClick: () => removeStoryboardCard(chapter.id, card.id) }, ic('trash', 12)),
        ),
        claimArea,
        contentArea,
        anchorRow,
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
        h('button', { class: 'wd-btn wd-btn-sm wd-sb-addbtn', type: 'button', title: '对照正文：看哪些卡还没落位、哪些段落是正文新增的', onClick: () => openStoryboardCompare(chapter.id) }, '对照正文'),
        h('button', { class: 'wd-btn wd-btn-sm wd-sb-addbtn', type: 'button', title: '给这一节加一张段落卡', onClick: () => addStoryboardCard(chapter.id) }, ic('plus', 12), '新增'),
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
      const headRow = h('div', { class: 'wd-sb-barheadrow' }, headBtn,
        h('span', { class: 'grow' }),
        h('button', { class: 'wd-btn wd-btn-sm wd-sb-addbtn', type: 'button', title: '对照正文：看哪些卡还没落位、哪些段落是正文新增的', onClick: () => openStoryboardCompare(chapter.id) }, '对照正文'))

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
        ? renderStoryboardCard(chapter, cards[idx], idx, cards.length, true)
        : (open && !cards.length
            ? h('div', { class: 'wd-sb-bar-empty' },
                h('span', null, '这一节还没排段：每张卡是一段，写主旨、内容和材料。'),
                h('button', { class: 'wd-btn wd-btn-sm', type: 'button', onClick: () => addStoryboardCard(chapter.id) }, ic('plus', 12), '新增第一段'),
              )
            : null)
      return h('div', { class: 'wd-sb-bar wd-sb-mobile' }, headRow, chips, detail)
    }