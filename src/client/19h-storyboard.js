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

    /**
     * 段落板的双形态：
     *   规划态（cards）——章节还没有正文：256px 卡片列，完整编辑 主旨 / 内容 / 材料 / 正文对应。
     *   写作态（rail） ——章节已有正文：132px 窄轨，每段一行（序号 + 状态点 + 主旨首行），点一下跳到正文对应段。
     * 默认按「有没有正文」自动判断；手动切换只钉住当前章（sbForm），换章后回到自动。
     */
    function sbFormOf(chapter) {
      if (S.transient.sbForm === 'cards' || S.transient.sbForm === 'rail') return S.transient.sbForm
      return chapterHasDraft(chapter) ? 'rail' : 'cards'
    }

    function setSbForm(form) {
      S.transient.sbForm = form === 'cards' || form === 'rail' ? form : ''
      S.transient.sbPinnedChapterId = S.ui.selectedChapterId || null
      refreshRegion('center')
    }

    /** 段落板列占用的横向空间（卡片列 256 + 间距 12；窄轨 132 + 间距 12）；窄窗口下降级为段落条，不占宽。 */
    function sbPaneTotal() {
      if (!S.transient.sbPaneOpen) return 0
      const hit = findChapter(S.data.outline, S.ui.selectedChapterId)
      return sbFormOf(hit && hit.node) === 'rail' ? 144 : 268
    }

    /** 切入某章时决定段落板初始展开：手动钉住优先；否则始终显示，形态按「空章规划、有正文写作」自动判断。 */
    function syncSbPaneForChapter(chapter) {
      const id = chapter && chapter.id ? chapter.id : null
      if (id && S.transient.sbPinnedChapterId === id) return
      S.transient.sbPinnedChapterId = null
      S.transient.sbForm = ''
      S.transient.sbPaneOpen = true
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
        const top = typeof mirrorParagraphTop === 'function' ? mirrorParagraphTop(idx) : null
        if (top != null) ta.scrollTop = Math.max(0, top - 40)
        else ta.scrollTop = Math.max(0, Math.round((p.start / Math.max(1, ta.value.length)) * ta.scrollHeight) - 30)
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

    /* —— 「对照正文」弹窗已取消：未落位 / 失联 / 未归属段落改由段落轨与正文左侧的段落槽就地处理 —— */

    function selectedChapterNode() {
      const hit = findChapter(S.data.outline, S.ui.selectedChapterId)
      return hit ? hit.node : null
    }

    /** 光标所在的正文段号（正文为空、或光标不在任何段内时返回 -1）。 */
    function caretParagraphIdx(chapter) {
      const paras = draftParagraphs(chapter)
      if (!paras.length) return -1
      const ta = rootEl && rootEl.querySelector('.wd-draft')
      const caret = ta && document.activeElement === ta
        ? ta.selectionStart
        : (S.transient.caret && S.transient.caret.chapterId === chapter.id ? S.transient.caret.start : null)
      if (caret == null) return -1
      let idx = paras.findIndex(p => caret >= p.start && caret <= p.end)
      if (idx < 0) for (let k = paras.length - 1; k >= 0; k--) { if (paras[k].start <= caret) { idx = k; break } }
      return idx
    }

    /**
     * 自动对应：正文写完一段后，为「还没落位」的卡片按主旨去匹配正文段落
     * （先用 resolveAnchor 的段首文字匹配，再用「整段只出现一次」的包含匹配兜底）。
     * 命中即绑定并标「自动」，方便人工纠正；已经被别的卡占住的段落不重复绑定。
     */
    function autoBindCards(chapter) {
      const cards = storyboardOf(chapter)
      const paras = draftParagraphs(chapter)
      if (!cards.length || !paras.length) return 0
      const taken = new Set()
      for (const c of cards) for (const a of cardAnchors(c)) { const r = resolveAnchor(paras, a); if (r && r.ok) taken.add(r.idx) }
      const norms = paras.map(p => normParaText(p.text))
      let bound = 0
      cards.forEach((c, ci) => {
        if (cardAnchors(c).length) return
        const claim = normParaText(c.claim)
        if (claim.length < 6) return
        let r = resolveAnchor(paras, { index: ci, lead: claim.slice(0, 16) })
        if (!r || !r.ok) {
          const hits = []
          for (let i = 0; i < norms.length; i++) if (norms[i].includes(claim.slice(0, 12))) hits.push(i)
          if (hits.length === 1) r = { ok: true, idx: hits[0], p: paras[hits[0]] }
        }
        if (!r || !r.ok || taken.has(r.idx)) return
        const anchor = makeAnchor(paras[r.idx], r.idx)
        anchor.auto = true
        ensureCardAnchors(c).push(anchor)
        taken.add(r.idx)
        bound++
      })
      return bound
    }

    let autoBindTimer = null

    /** 正文输入后 400ms 防抖做一次自动对应；只重绘段落板 / 段落轨与段落槽，不碰正文（不打断输入与输入法组合）。 */
    function scheduleAutoBind(chapter) {
      if (autoBindTimer) clearTimeout(autoBindTimer)
      autoBindTimer = setTimeout(() => {
        autoBindTimer = null
        if (!rootEl || disposed || S.ui.selectedChapterId !== chapter.id) return
        const hit = findChapter(S.data.outline, chapter.id)
        if (!hit) return
        const n = autoBindCards(hit.node)
        if (n) scheduleSave()
        // 正文从空变成有内容时，形态会自动从卡片列切到段落轨：就地重绘一次
        const formChanged = sbFormOf(hit.node) !== renderedSbForm
        if (n || formChanged) refreshStoryboardPane()
        if (n) toast(`已自动对应 ${n} 张段落卡（标了「自动」，可在段落轨里核对）`)
      }, 400)
    }

    /** 只重绘段落板 / 段落轨与窄窗口段落条（不重建正文），并让段落槽标记跟着更新。 */
    function refreshStoryboardPane() {
      if (!rootEl || disposed) return
      const node = selectedChapterNode()
      if (!node) return
      const split = rootEl.querySelector('.wd-editor-split')
      if (split) {
        const old = split.querySelector(':scope > .wd-sb-pane, :scope > .wd-sb-rail')
        const next = renderStoryboardPane(node)
        if (old && next) old.replaceWith(next)
      }
      const main = rootEl.querySelector('.wd-editor-main')
      if (main) {
        const oldBar = main.querySelector(':scope > .wd-sb-bar')
        const nextBar = renderStoryboardBar(node)
        if (oldBar && nextBar) oldBar.replaceWith(nextBar)
      }
      const oldToggle = rootEl.querySelector('.wd-sb-toggle')
      const nextToggle = renderSbToggle(node)
      if (oldToggle && nextToggle) oldToggle.replaceWith(nextToggle)
      if (typeof refreshPaperMirror === 'function') refreshPaperMirror()
    }

    function addStoryboardCard(chapterId, opts = {}) {
      const hit = findChapter(S.data.outline, chapterId)
      if (!hit) return
      const list = ensureStoryboard(hit.node)
      const card = { id: newSbCardId(), claim: '', note: '', evidence: [] }
      // 从段落槽「设为新卡」进来：自带锚点与主旨；面板上的「新增」不绑定，保持「先规划」的语义
      const paras = draftParagraphs(hit.node)
      const idx = Number.isInteger(opts.paraIdx) ? opts.paraIdx : -1
      if (idx >= 0 && paras[idx]) {
        card.anchors = [makeAnchor(paras[idx], idx)]
        card.claim = opts.claim || claimFromParagraph(paras[idx].text)
      }
      list.push(card)
      S.transient.sbCardId = card.id
      scheduleSave()
      if (!S.transient.sbPaneOpen) { S.transient.sbPaneOpen = true; S.transient.sbPinnedChapterId = hit.node.id }
      // 从段落槽进来：只重绘段落板与段落槽，不重建正文（保住光标与输入法状态）
      if (Number.isInteger(opts.paraIdx)) refreshStoryboardPane()
      else refreshRegions(['center', 'materials'])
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
              cardAnchors(card).some(a => a && a.auto) ? h('span', { class: 'wd-sb-autotag', title: '自动对应的段落，可在卡片里人工纠正' }, '自动') : null,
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

    /* —— 宽窗口：编辑区左栏「段落板」—— 按章节状态切换 卡片列（规划态）/ 窄轨（写作态） —— */

    function renderStoryboardPane(chapter) {
      const form = sbFormOf(chapter)
      renderedSbForm = form
      return form === 'rail' ? renderStoryboardRail(chapter) : renderStoryboardCards(chapter)
    }

    let renderedSbForm = ''

    /** 章节头的段落板开关：形态与计数跟着当前章变化（面板就地重绘时也会替换它）。 */
    function renderSbToggle(chapter) {
      const cards = storyboardOf(chapter)
      const boundN = cards.filter(c => cardAnchorSummary(chapter, c).oks.length).length
      const open = S.transient.sbPaneOpen === true
      const rail = sbFormOf(chapter) === 'rail'
      return h('button', {
        class: 'wd-btn wd-btn-sm wd-sb-toggle' + (open ? ' wd-btn-primary' : ''),
        type: 'button', 'aria-pressed': String(open),
        title: open
          ? (rail ? '收起段落轨（写作态：每段一行）' : '收起段落板（规划态：主旨 / 内容 / 材料）')
          : '展开段落板：先定段（主旨 / 内容 / 材料），再写正文',
        onClick: () => setSbPaneOpen(!open),
      }, ic(rail ? 'rows' : 'note', 12), (rail ? '段落轨' : '段落板') + (cards.length ? ` ${boundN}/${cards.length}` : ''))
    }

    function renderStoryboardCards(chapter) {
      const cards = storyboardOf(chapter)
      const boundN = cards.filter(c => cardAnchorSummary(chapter, c).oks.length).length
      const head = h('div', { class: 'wd-sb-pane-head' },
        h('span', { class: 'wd-sb-bartitle' }, '段落板'),
        h('span', { class: 'wd-faint', style: { fontSize: '11px' }, title: cards.length ? `${cards.length} 张卡 · ${boundN} 张已对应正文` : '' }, cards.length ? `${boundN}/${cards.length}` : '先定段，再写'),
        h('span', { class: 'grow' }),
        h('button', { class: 'wd-iconbtn', type: 'button', title: '切到段落轨（写作态：每段一行）', 'aria-label': '切到段落轨', onClick: () => setSbForm('rail') }, ic('rows', 13)),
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

    /**
     * 段落轨（写作态，132px）：每张卡一行——序号 + 状态点 + 主旨首行。
     * 状态点：实心 = 已对应正文（点击跳到该段并高亮）；空心 = 未落位（点开卡片去关联）；红色虚线 = 失联（就地给「重新关联」）。
     */
    function renderStoryboardRail(chapter) {
      const cards = storyboardOf(chapter)
      const boundN = cards.filter(c => cardAnchorSummary(chapter, c).oks.length).length
      const head = h('div', { class: 'wd-sb-rail-head' },
        h('span', { class: 'wd-sb-bartitle' }, '段落轨'),
        h('span', { class: 'wd-faint', style: { fontSize: '11px' }, title: `${cards.length} 张卡 · ${boundN} 张已对应正文` }, cards.length ? `${boundN}/${cards.length}` : ''),
        h('span', { class: 'grow' }),
        h('button', { class: 'wd-iconbtn', type: 'button', title: '切回卡片形态（规划态：完整编辑）', 'aria-label': '切回卡片形态', onClick: () => setSbForm('cards') }, ic('note', 13)),
        h('button', { class: 'wd-iconbtn', type: 'button', title: '给这一节加一张段落卡', 'aria-label': '新增段落卡', onClick: () => addStoryboardCard(chapter.id) }, ic('plus', 13)),
      )
      const rows = cards.length
        ? cards.map((c, i) => {
            const asum = cardAnchorSummary(chapter, c)
            const state = asum.oks.length ? 'on' : (asum.lost ? 'lost' : 'off')
            const claim = String(c.claim || '').trim()
            const auto = cardAnchors(c).some(a => a && a.auto)
            const main = h('button', {
              class: 'wd-sb-railrow', type: 'button',
              title: state === 'on' ? `跳到正文第 ${asum.oks.map(n => n + 1).join('、')} 段`
                : state === 'lost' ? '对应段落已找不到（可能被删或改写）：用下面的「重新关联」'
                  : '还没对应到正文：点开卡片后关联光标所在段',
              onClick: () => {
                if (asum.oks.length) {
                  focusDraftParagraph(chapter, asum.oks[0])
                  if (typeof highlightDraftParagraph === 'function') highlightDraftParagraph(chapter, asum.oks[0])
                } else {
                  S.transient.sbCardId = c.id
                  setSbForm('cards')
                }
              },
            },
              h('span', { class: 'wd-sb-num' }, String(i + 1)),
              h('span', { class: 'wd-sb-raildot ' + state }),
              h('span', { class: 'wd-sb-railclaim' + (claim ? '' : ' empty') }, claim || '（还没写主旨）'),
              auto ? h('span', { class: 'wd-sb-autotag', title: '自动对应的段落，可在卡片里人工纠正' }, '自动') : null,
            )
            return h('div', { class: 'wd-sb-railitem ' + state + (c.done ? ' done' : '') },
              main,
              state === 'lost'
                ? h('button', { class: 'wd-sb-railfix', type: 'button', title: '关联到正文中最后一次的光标位置', onClick: () => bindCardToCaret(chapter, c) }, '重新关联')
                : null,
            )
          })
        : [h('div', { class: 'wd-sb-pane-empty' },
            h('div', null, '这一节还没排段。'),
            h('div', { class: 'wd-faint' }, '点右上角 ＋ 加一张卡；或在正文左侧的段落标记上「设为新卡」。'),
          )]
      return h('div', { class: 'wd-sb-rail wd-scroll', 'data-scroll-key': 'sb-rail:' + chapter.id },
        head,
        h('div', { class: 'wd-sb-rail-list' }, rows),
      )
    }

    /* —— 窄窗口：收成正文上方的可收起段落条（点开卡片即可就地编辑） —— */

    function renderStoryboardBar(chapter) {
      const cards = storyboardOf(chapter)
      const boundN = cards.filter(c => cardAnchorSummary(chapter, c).oks.length).length
      const open = S.transient.sbBarOpen !== false
      const headBtn = h('button', {
        class: 'wd-sb-barhead', type: 'button', 'aria-expanded': String(open),
        title: open ? '收起段落板' : '展开段落板',
        onClick: () => { S.transient.sbBarOpen = !open; refreshRegion('center') },
      }, ic(open ? 'down' : 'right', 12), h('span', { class: 'wd-sb-bartitle' }, '段落板'),
        h('span', { class: 'wd-faint' }, cards.length ? `${cards.length} 段 · 已对应 ${boundN} 段` : '先定段，再写'))
      const headRow = h('div', { class: 'wd-sb-barheadrow' }, headBtn,
        h('span', { class: 'grow' }),
        h('button', { class: 'wd-btn wd-btn-sm wd-sb-addbtn', type: 'button', title: '给这一节加一张段落卡', onClick: () => addStoryboardCard(chapter.id) }, ic('plus', 12), '新增'))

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