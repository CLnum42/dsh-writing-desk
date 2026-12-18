    /* ───────────────────────── 纸面镜像层：引用胶囊 + 段落槽 ───────────────────────── */

    /**
     * textarea 不能画背景块，所以在纸面里垫一层与正文逐字对齐的「镜像层」：
     *   - 引用胶囊：把 [[cite:KEY]] 渲染成浅蓝圆角块（不改 textarea 的 value，保存 / 导出 / 引用校验逻辑全部不变）；
     *   - 段落槽：每个正文段落一个 8px 标记，垂直位置取段落首行；颜色 = 对应段落卡的状态；
     *     没归属卡片的段落是空心灰点，点一下就地「设为新卡 / 并入第 N 卡 / 解除对应」；
     *   - 段落高亮：从段落轨跳到正文时，对应段高亮 1.5s。
     * 镜像层与正文共用同一套字体 / 行高 / 内边距，宽度取 textarea 的 clientWidth（避开滚动条），滚动时同步 scrollTop。
     */
    const CITE_RE = /\[\[cite:[^\[\]\n]*\]\]/g

    function appendWithCites(parent, text) {
      CITE_RE.lastIndex = 0
      let last = 0
      let m
      while ((m = CITE_RE.exec(text))) {
        if (m.index > last) parent.appendChild(document.createTextNode(text.slice(last, m.index)))
        parent.appendChild(h('span', { class: 'wd-bd-cite' }, m[0]))
        last = m.index + m[0].length
      }
      if (last < text.length) parent.appendChild(document.createTextNode(text.slice(last)))
    }

    /** 段落 → 卡片（一张卡可对应多段；一段只归属第一张命中的卡）。 */
    function paragraphCardMap(chapter, paras) {
      const map = new Map()
      storyboardOf(chapter).forEach((card, ci) => {
        for (const a of cardAnchors(card)) {
          const r = resolveAnchor(paras, a)
          if (r && r.ok && !map.has(r.idx)) map.set(r.idx, { card, ci })
        }
      })
      return map
    }

    function buildPaperMirror(chapter) {
      const text = String(chapter.draft || '')
      const paras = draftParagraphs(chapter)
      const flow = h('div', { class: 'wd-bd-flow', 'aria-hidden': 'true' })
      let pos = 0
      paras.forEach((p, idx) => {
        if (p.start > pos) flow.appendChild(document.createTextNode(text.slice(pos, p.start)))
        const span = h('span', { class: 'wd-bd-para', dataset: { para: String(idx) } })
        appendWithCites(span, p.text)
        flow.appendChild(span)
        pos = p.end
      })
      if (pos < text.length) flow.appendChild(document.createTextNode(text.slice(pos)))
      return { flow, paras }
    }

    /** 段落槽标记的菜单：设为新卡 / 并入已有卡 / 解除对应（取代原来的「对照正文」弹窗）。 */
    function openGutterMenu(anchor, chapter, idx) {
      const paras = draftParagraphs(chapter)
      const p = paras[idx]
      if (!p) return
      const cards = storyboardOf(chapter)
      const bound = paragraphCardMap(chapter, paras).get(idx)
      const items = [{
        label: '设为新段落卡', icon: 'plus', hint: `第 ${idx + 1} 段`,
        onClick: () => addStoryboardCard(chapter.id, { paraIdx: idx }),
      }]
      cards.forEach((c, ci) => {
        if (bound && bound.card === c) return
        items.push({
          label: `并入第 ${ci + 1} 张卡`, icon: 'note',
          hint: (String(c.claim || '').trim() || '（还没写主旨）').slice(0, 14),
          onClick: () => {
            const list = ensureCardAnchors(c)
            if (list.some(a => { const r = resolveAnchor(paras, a); return r && r.ok && r.idx === idx })) { toast('这张卡已经对应这一段了'); return }
            list.push(makeAnchor(p, idx))
            scheduleSave()
            refreshStoryboardPane()
            toast(`已并入第 ${ci + 1} 张段落卡`)
          },
        })
      })
      if (bound) {
        items.push({ divider: true }, {
          label: '解除这一段的对应', icon: 'close', hint: `第 ${bound.ci + 1} 张卡`,
          onClick: () => {
            bound.card.anchors = cardAnchors(bound.card).filter(a => { const r = resolveAnchor(paras, a); return !(r && r.ok && r.idx === idx) })
            scheduleSave()
            refreshStoryboardPane()
            toast('已解除这一段的对应')
          },
        })
      }
      openMenu(anchor, items, 'left')
    }

    function renderGutterMarkers(mirror, chapter, paras) {
      const map = paragraphCardMap(chapter, paras)
      const lh = parseFloat(getComputedStyle(mirror).lineHeight) || 28
      const dy = Math.max(0, Math.round((lh - 11) / 2))
      paras.forEach((p, idx) => {
        const span = mirror.querySelector(`[data-para="${idx}"]`)
        if (!span) return
        const hit = map.get(idx)
        const claim = hit ? (String(hit.card.claim || '').trim() || '（还没写主旨）') : ''
        mirror.appendChild(h('button', {
          class: 'wd-gutter-dot' + (hit ? ' on' : '') + (hit && hit.card.done ? ' done' : ''),
          type: 'button',
          style: { top: `${span.offsetTop + dy}px` },
          title: hit ? `第 ${hit.ci + 1} 张段落卡：${claim}（点击改归属）` : `第 ${idx + 1} 段还没归属段落卡：点击设为新卡或并入已有卡`,
          'aria-label': hit ? `第 ${idx + 1} 段，归属第 ${hit.ci + 1} 张段落卡` : `第 ${idx + 1} 段，未归属段落卡`,
          onMousedown: e => e.preventDefault(),
          onClick: e => openGutterMenu(e.currentTarget, chapter, idx),
        }))
      })
    }

    /** 重建镜像层（文本、引用胶囊、段落槽标记）；不改动 textarea 本身。 */
    function refreshPaperMirror() {
      const mirror = rootEl && rootEl.querySelector('.wd-paper-mirror')
      const ta = rootEl && rootEl.querySelector('.wd-draft')
      const node = selectedChapterNode()
      if (!mirror || !ta || !node) return
      const { flow, paras } = buildPaperMirror(node)
      mirror.innerHTML = ''
      mirror.appendChild(flow)
      mirror.style.width = `${ta.clientWidth}px`
      renderGutterMarkers(mirror, node, paras)
      mirror.scrollTop = ta.scrollTop
    }

    let mirrorTimer = null

    /** 输入时防抖重建（120ms）：镜像层只是装饰，稍晚一点不影响输入与输入法组合。 */
    function scheduleMirrorRefresh() {
      if (mirrorTimer) clearTimeout(mirrorTimer)
      mirrorTimer = setTimeout(() => { mirrorTimer = null; refreshPaperMirror() }, 120)
    }

    /** 从段落轨 / 段落卡跳到正文某段时高亮 1.5s。 */
    let mirrorHlTimer = null

    function highlightDraftParagraph(chapter, idx) {
      const mirror = rootEl && rootEl.querySelector('.wd-paper-mirror')
      if (!mirror) return
      mirror.querySelectorAll('.wd-bd-para.hl').forEach(el => el.classList.remove('hl'))
      const span = mirror.querySelector(`[data-para="${idx}"]`)
      if (!span) return
      span.classList.add('hl')
      if (mirrorHlTimer) clearTimeout(mirrorHlTimer)
      mirrorHlTimer = setTimeout(() => { try { span.classList.remove('hl') } catch { /* ignore */ } }, 1500)
    }

    /** 镜像层里某段的首行偏移（用于精确滚动）；没有镜像层时返回 null。 */
    function mirrorParagraphTop(idx) {
      const mirror = rootEl && rootEl.querySelector('.wd-paper-mirror')
      const span = mirror && mirror.querySelector(`[data-para="${idx}"]`)
      return span ? span.offsetTop : null
    }
