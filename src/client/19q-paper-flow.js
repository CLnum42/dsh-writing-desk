/* ───────────────────────── 纸面：块级切分 + 位置投影 + 计划条 ───────────────────────── */

/*
 * 第 18 章「合一」：
 *   - 正文是内容的唯一事实源：整章一个连续 textarea（撤销、跨段选择、回车分段、查找都是浏览器原生行为）；
 *   - 计划条目（storyboard）与正文段落之间没有持久绑定：第 i 条对第 i 块是渲染时的位置投影；
 *   - 计划不再是「另一个页面」：它是正文上方一条可折叠的「本章计划」。折叠时一行摘要
 *     （几条 · 已写几条），展开时一行一条（这条写什么 / 有没有写 / 挂了几条材料），
 *     正文始终在下半屏，排计划时看得见自己排的位置——不需要在两屏之间来回。
 *   - 引用胶囊 / 段落高亮在镜像层（19l-paper-mirror.js），不改 draft。
 */

    /**
     * 块级切分：返回按位置排序的块 [{ kind, start, end, text }]，每块是原文的精确切片。
     * 不变量：块之间只有空白（空行）；把块放回原来的位置一定逐字还原原文。
     * 块只用于「位置投影」与「替换这一段」，不用于拆编辑面。
     */
    function parseDraftBlocks(text) {
      const src = String(text == null ? '' : text)
      const lines = []
      let pos = 0
      while (pos <= src.length) {
        const nl = src.indexOf('\n', pos)
        let end = nl < 0 ? src.length : nl
        if (nl >= 0 && end > pos && src[end - 1] === '\r') end--   // CRLF：行文本不带 \r
        lines.push({ start: pos, end, text: src.slice(pos, end) })
        if (nl < 0) break
        pos = nl + 1
      }
      const out = []
      const blank = s => !s.trim()
      const reFence = /^\s{0,3}(`{3,}|~{3,})/
      const reHeading = /^\s{0,3}#{1,6}\s/
      const reQuote = /^\s{0,3}>/
      const reList = /^\s{0,3}(?:[-*+]|\d{1,9}[.)])\s+/
      const pushBlock = (from, to, kind) => {
        if (to < from) return
        const start = lines[from].start
        const end = lines[to].end
        if (end <= start) return
        out.push({ kind, start, end, text: src.slice(start, end) })
      }
      let i = 0
      while (i < lines.length) {
        const ln = lines[i].text
        if (blank(ln)) { i++; continue }
        const fm = reFence.exec(ln)
        if (fm) {
          const ch = fm[1][0]
          const n = fm[1].length
          const reClose = new RegExp('^\\s{0,3}' + (ch === '`' ? '`' : '~') + '{' + n + ',}\\s*$')
          let j = i + 1
          while (j < lines.length) {
            if (reClose.test(lines[j].text)) { j++; break }
            j++
          }
          if (j > lines.length) j = lines.length
          pushBlock(i, j - 1, 'code')
          i = j
          continue
        }
        if (reHeading.test(ln)) { pushBlock(i, i, 'heading'); i++; continue }
        if (reQuote.test(ln)) {
          let j = i
          while (j + 1 < lines.length && isQuoteLine(lines[j + 1].text)) j++
          pushBlock(i, j, 'quote')
          i = j + 1
          continue
        }
        if (reList.test(ln)) {
          let j = i
          while (j + 1 < lines.length) {
            const nx = lines[j + 1].text
            if (blank(nx) || reFence.test(nx) || reHeading.test(nx) || reQuote.test(nx)) break
            j++
          }
          pushBlock(i, j, 'list')
          i = j + 1
          continue
        }
        let j = i
        while (j + 1 < lines.length) {
          const nx = lines[j + 1].text
          if (blank(nx) || startsOtherBlock(nx)) break
          j++
        }
        pushBlock(i, j, 'para')
        i = j + 1
      }
      return out

      function isQuoteLine(s) { return reQuote.test(s) }
      function startsOtherBlock(s) {
        return reFence.test(s) || reHeading.test(s) || reQuote.test(s) || reList.test(s)
      }
    }

    /* —— 计划条的开合（按项目记住；默认展开：计划与正文同屏才算「一层」） —— */

    function planBarOpen() {
      return S.ui.planBarOpen !== false
    }

    /** 只改开合状态、就地重建中心区；不在这里抢光标（调用方需要时自己 focus）。 */
    function setPlanBarOpen(open) {
      const next = !!open
      if (planBarOpen() === next) return
      S.ui.planBarOpen = next
      saveUiPrefs()
      refreshRegion('center')
    }

    /* —— 位置投影：第 i 条计划 ↔ 第 i 个正文块（渲染时算，不落盘） —— */

    /** 当前这次渲染的纸面结构：{ chapterId, blocks }。 */
    let currentPaper = { chapterId: null, blocks: [] }

    function paperProjection(chapter) {
      const blocks = parseDraftBlocks(String(chapter && chapter.draft || ''))
      const items = storyboardOf(chapter)
      const n = Math.max(blocks.length, items.length)
      const rows = []
      for (let i = 0; i < n; i++) rows.push({ i, item: items[i] || null, block: blocks[i] || null })
      return { blocks, items, rows }
    }

    function blockIdxAtPos(blocks, pos) {
      if (!blocks.length) return -1
      let idx = blocks.findIndex(b => pos >= b.start && pos <= b.end)
      if (idx < 0) {
        for (let k = blocks.length - 1; k >= 0; k--) if (blocks[k].start <= pos) { idx = k; break }
      }
      return idx
    }

    /**
     * 正文编辑面：写作页只有一章一个 textarea；正文连续视图里每节一个（设计稿 §7）。
     * 每个编辑面都带 data-chapter-id，按 id 精确取；取不到再退回第一个（兼容只挂了一个编辑面的旧场景）。
     */
    function draftTextareaOf(chapterId) {
      if (!rootEl || !chapterId) return null
      return rootEl.querySelector(`.wd-draft[data-chapter-id="${chapterId}"]`)
    }

    /** 这一节的编辑面是否挂着（正文视图里离开视口会卸载）。 */
    function paperMounted(chapterId) {
      return !!draftTextareaOf(chapterId)
    }

    /** 当前正文编辑面：优先「当前选中章节」那一个，否则任意一个。 */
    function draftTextarea() {
      if (!rootEl) return null
      return draftTextareaOf(S.ui.selectedChapterId) || rootEl.querySelector('.wd-draft')
    }

    /** 光标在正文里的全局偏移：正文聚焦时取实时位置，否则用上次记下的位置；都没有返回 null。 */
    function caretOffset(chapter) {
      const ta = draftTextareaOf(chapter.id)
      if (ta && document.activeElement === ta) return ta.selectionStart
      if (S.transient.caret && S.transient.caret.chapterId === chapter.id) {
        return Math.min(S.transient.caret.start, String(chapter.draft || '').length)
      }
      return null
    }

    /**
     * 光标所在块按位置投影到的那条计划：{ item, i, idx } | { item: null, i: -1, idx } | null（没有正文 / 没有光标）。
     * 右栏不再按段显示材料（材料只挂在章上），这里保留给「这一段属于哪条计划」的查询与回归测试。
     */
    function activePlanItem(chapter) {
      if (!chapter) return null
      const blocks = parseDraftBlocks(String(chapter.draft || ''))
      if (!blocks.length) return null
      const pos = caretOffset(chapter)
      if (pos == null) return null
      const idx = blockIdxAtPos(blocks, pos)
      if (idx < 0) return null
      const item = storyboardOf(chapter)[idx] || null
      return item ? { item, i: idx, idx } : { item: null, i: -1, idx }
    }

    /* —— 正文编辑面助手 —— */

    /** 正文在 textarea 之外被改了（插入材料 / AI 应用）：把值同步回编辑面与镜像层。 */
    function syncDraftTextarea(chapterId) {
      const chapter = chapterId ? (findChapter(S.data.outline || [], chapterId) || {}).node : selectedChapterNode()
      if (!chapter) return
      const ta = draftTextareaOf(chapter.id)
      if (!ta) return
      const cur = String(chapter.draft || '')
      if (ta.value !== cur) ta.value = cur
      refreshPaperMirror(chapter.id)
    }

    /** 把光标放到正文的某个全局位置并滚进可视区。 */
    function focusPaperAt(chapter, pos) {
      const cur = String(chapter.draft || '')
      const p = Math.max(0, Math.min(cur.length, Number(pos) || 0))
      S.transient.caret = { chapterId: chapter.id, start: p, end: p }
      S.transient.sel = null
      const ta = draftTextareaOf(chapter.id)
      if (!ta) return p
      try {
        ta.focus()
        ta.setSelectionRange(p, p)
        const c = caretCoords(ta, p)
        if (c.top < ta.scrollTop || c.top + c.height > ta.scrollTop + ta.clientHeight) {
          ta.scrollTop = Math.max(0, c.top - Math.round(ta.clientHeight / 3))
        }
        syncMirrorScroll(ta)
      } catch { /* ignore */ }
      updatePaperHint()
      return p
    }

    /** 把一段文本插到正文当前光标处（不在正文聚焦时用上次记下的光标，否则追加到末尾）。 */
    function insertDraftText(chapter, text) {
      const cur = String(chapter.draft || '')
      const ta = draftTextareaOf(chapter.id)
      let pos
      if (ta && document.activeElement === ta) pos = ta.selectionStart
      else if (S.transient.caret && S.transient.caret.chapterId === chapter.id) pos = Math.min(S.transient.caret.start, cur.length)
      else pos = cur.length
      const caret = pos + String(text || '').length
      chapter.draft = cur.slice(0, pos) + text + cur.slice(pos)
      scheduleSave()
      refreshDraftMeta()
      syncDraftTextarea()
      setTimeout(() => { focusPaperAt(chapter, caret) }, 30)
      return caret
    }

    /** 「开始写 / 写下一节」：把光标放到正文末尾。 */
    function focusPaperInput() {
      if (!rootEl) return
      const node = selectedChapterNode()
      if (!node) return
      focusPaperAt(node, String(node.draft || '').length)
    }

    /* —— 计划条目上的显式动作（自下而上的升格；不做自动推断） —— */

    /** 用第 i 段正文的首句作为第 i 条计划的主旨（覆盖当前主旨）。 */
    function extractClaimFromBlock(chapter, i) {
      const blocks = parseDraftBlocks(String(chapter.draft || ''))
      const b = blocks[i]
      if (!b) { toast('这一条还没有对应的正文段落：先在写作态里把这一段写出来', 'warn'); return }
      const claim = claimFromParagraph(b.text)
      if (!claim) { toast('没能从这一段正文里提炼出主旨', 'warn'); return }
      const item = storyboardOf(chapter)[i]
      if (!item) return
      item.claim = claim
      scheduleSave()
      afterPlanChange()
      toast('已用这一段正文的首句更新主旨')
    }

    /** 把第 idx 段正文提炼成一条新的计划条目，插在位置 idx（后面的条目整体顺延）。 */
    function addPlanItemFromBlock(chapter, idx) {
      const blocks = parseDraftBlocks(String(chapter.draft || ''))
      const b = blocks[idx]
      if (!b) return
      addStoryboardCard(chapter.id, { at: idx, claim: claimFromParagraph(b.text) })
      toast(`已把第 ${idx + 1} 段提炼为第 ${idx + 1} 条计划条目（后面的条目顺延）`)
      updatePaperHint()
    }

    /** 从计划条目跳到正文对应段：切回写作态、光标落到段首、高亮 1.5s。 */
    function jumpToBlock(chapter, idx) {
      const blocks = parseDraftBlocks(String(chapter.draft || ''))
      const b = blocks[idx]
      if (!b) { toast(`正文里没有第 ${idx + 1} 段`, 'warn'); return }
      focusPaperAt(chapter, b.start)
      highlightDraftParagraph(chapter, idx)
    }

    /* —— 渲染：纸面（工具栏 + 计划条 + 连续编辑面） —— */

    function renderPaperToolbar(chapter, proj) {
      const words = countWords(chapter.draft)
      // 计划条的开关就在计划条自己的头一行（折叠时也在），工具条只报这一章的规模，不再放第二个开关
      return h('div', { class: 'wd-pf-bar' },
        h('span', { class: 'wd-pf-bartitle' }, '纸面'),
        h('span', { class: 'wd-pf-progress wd-faint' }, `正文 ${proj.blocks.length} 段 · ${words} 字`),
        h('span', { class: 'grow' }),
        proj.items.length ? h('span', { class: 'wd-pf-progress wd-faint' }, `计划 ${proj.items.length} 条`) : null,
      )
    }

    function renderPaperFlow(chapter) {
      const proj = paperProjection(chapter)
      currentPaper = { chapterId: chapter.id, blocks: proj.blocks }
      return h('div', { class: 'wd-paper' },
        renderPaperToolbar(chapter, proj),
        renderPlanBar(chapter, proj),
        renderWritePaper(chapter, proj),
      )
    }

    /* —— 编辑面 —— */

    let paperHint = null

    function renderWritePaper(chapter) {
      const mirror = h('div', { class: 'wd-paper-mirror', 'aria-hidden': 'true' })
      const ta = h('textarea', {
        class: 'wd-draft', spellcheck: 'false',
        placeholder: '在这里写这一章的正文（Markdown）…输入 [[ 可插入文献引用',
        'aria-label': '本章正文',
        'data-focus-key': 'draft',
        'data-scroll-key': 'draft:' + chapter.id,
        dataset: { chapterId: chapter.id },
      })
      mirror.dataset.chapterId = chapter.id
      ta.value = String(chapter.draft || '')
      buildPaperMirror(mirror, ta.value)

      const track = () => {
        const s = ta.selectionStart
        const e = ta.selectionEnd
        S.transient.caret = { chapterId: chapter.id, start: s, end: e }
        if (e > s) S.transient.sel = { chapterId: chapter.id, start: s, end: e, text: ta.value.slice(s, e), draft: ta.value }
        else S.transient.sel = null
        updateReviseBtn()
        updatePaperHint()
      }
      ta.addEventListener('input', () => {
        chapter.draft = ta.value
        scheduleSave()
        refreshDraftMeta()
        scheduleMirrorRefresh(chapter.id)
        track()
        updateCitePicker(ta)
        // 写作态不重绘中栏，所以「这一节还是空的」那排提示要自己跟上：一旦开始写就收起，清空再回来
        const emptyHints = rootEl ? rootEl.querySelector('.wd-empty-hints') : null
        if (emptyHints) emptyHints.style.display = ta.value.trim() ? 'none' : ''
      })
      const onSel = () => { track(); updateCitePicker(ta) }
      ta.addEventListener('select', onSel)
      ta.addEventListener('keyup', onSel)
      ta.addEventListener('mouseup', onSel)
      ta.addEventListener('click', onSel)
      ta.addEventListener('focus', track)
      ta.addEventListener('keydown', e => { if (citePickerKey(e, ta)) return })
      ta.addEventListener('scroll', () => syncMirrorScroll(ta))
      ta.addEventListener('blur', () => { blurCitePicker() })

      const hint = h('div', { class: 'wd-pf-hint' })
      paperHint = { el: hint, chapter }
      updatePaperHint()

      return h('div', { class: 'wd-pf-write' }, hint, h('div', { class: 'wd-draft-wrap' }, mirror, ta))
    }

    /** 就地刷新「本段提示」（不重建正文，不打断输入）。 */
    function updatePaperHint() {
      const ctx = paperHint
      if (!ctx || !ctx.el) return
      const chapter = ctx.chapter
      if (!chapter || !S.data.outline || !findChapter(S.data.outline, chapter.id)) return
      const el = ctx.el
      el.textContent = ''
      const blocks = parseDraftBlocks(String(chapter.draft || ''))
      const items = storyboardOf(chapter)
      const pos = caretOffset(chapter)
      const idx = pos == null ? -1 : blockIdxAtPos(blocks, pos)
      const anyBlock = blocks.length > 0
      const total = Math.max(blocks.length, items.length)
      if (!anyBlock && !items.length) {
        appendChildren(el, [
          h('span', { class: 'wd-faint' }, '这一章还空着：直接写第 1 段，或先在上方计划条里写下这一段准备说什么。'),
        ])
        return
      }
      if (!anyBlock) {
        appendChildren(el, [
          h('span', { class: 'wd-faint' }, `计划里已经有 ${items.length} 条，正文还空着：从第一条开始写。`),
        ])
        return
      }
      if (idx < 0) {
        appendChildren(el, [
          h('span', { class: 'wd-faint' }, '把光标放到正文某一段里，这里显示这一段计划写什么。'),
        ])
        return
      }
      const pos_ = h('span', { class: 'wd-pf-hintpos' }, `第 ${idx + 1} 段 / 共 ${total} 段`)
      const item = items[idx] || null
      if (!item) {
        appendChildren(el, [
          pos_,
          h('span', { class: 'wd-pf-hintclaim empty' }, '这一段还没排进计划'),
          h('span', { class: 'grow' }),
          h('button', { class: 'wd-linkbtn', type: 'button', title: '用这一段的首句作主旨，在同一位置插入一条计划', onClick: () => addPlanItemFromBlock(chapter, idx) }, '用首句补一条计划'),
        ])
        return
      }
      appendChildren(el, [
        pos_,
        h('span', { class: 'wd-pf-hintclaim' + (item.claim ? '' : ' empty') }, item.claim || '（这一条还没写主旨）'),
        item.note ? h('span', { class: 'wd-pf-hintnote' }, item.note) : null,
      ])
    }

    /* —— 计划条：本章计划，一行一条 —— */

    /**
     * 计划顺序是否需要用户看一眼（一次性提示，不自动推断、不改数据）。
     * 只有一种情况：这一章还留着旧版的 anchors 字段（那时按锚点绑定段落）；
     * 现在读的是「第 i 条对第 i 段」，旧顺序可能已经对不上。点「知道了」后这一章不再提示。
     * 注：旧数据不搬、不删——计划条与正文同屏，「待写」是正常状态，不需要再把 claim 灌进正文当占位。
     */
    function planNeedsReview(chapter, proj) {
      if (!chapter) return false
      if (S.ui.planReviewDismissed && S.ui.planReviewDismissed[chapter.id]) return false
      return proj.items.some(it => it && (Array.isArray(it.anchors) || it.anchor))
    }

    function dismissPlanReview(chapterId) {
      if (!S.ui.planReviewDismissed) S.ui.planReviewDismissed = {}
      S.ui.planReviewDismissed[chapterId] = true
      saveUiPrefs()
      refreshRegion('center')
    }

    function renderPlanReview(chapter, proj) {
      if (!planNeedsReview(chapter, proj)) return null
      return h('div', { class: 'wd-plan-review', role: 'note' },
        h('span', { class: 'wd-plan-review-t' }, '旧版顺序请核对'),
        h('span', { class: 'wd-plan-review-x' }, '这一章的计划是旧版留下的（那时按锚点绑定段落）。现在按顺序对应：第 i 条对正文第 i 段，请看一眼顺序还合不合适。'),
        h('button', { class: 'wd-linkbtn', type: 'button', onClick: () => dismissPlanReview(chapter.id) }, '知道了'),
      )
    }

    /**
     * 计划条：本章计划，一行一条。
     *   · 折叠：一行摘要（几条已写 / 几条待写），占 30px，写着人的时候不挡正文；
     *   · 展开：一条一行（这一段写什么、写了没有、挂了几条材料），正文仍在下半屏——
     *     排计划时看得见自己排到第几段，不需要在两屏之间来回。
     * 「写了没有」由正文派生（第 i 条对第 i 块），不再有手工的「已写」开关。
     */
    function renderPlanBar(chapter, proj) {
      // 正文还空着的时候折叠没有意义：计划条就是这一章唯一的内容，直接摊开
      const forceOpen = !String(chapter.draft || '').trim()
      const open = planBarOpen() || forceOpen
      const total = proj.items.length
      const written = proj.rows.filter(r => r.item && r.block).length
      const head = h('div', { class: 'wd-planbar-head' },
        h('button', {
          class: 'wd-planbar-toggle', type: 'button',
          'aria-expanded': String(open),
          title: forceOpen ? '这一章还没有正文：计划条先摊开着' : (open ? '收起计划条（正文不受影响）' : '展开计划条：一条一段，写着这一段准备说什么'),
          onClick: forceOpen ? null : () => setPlanBarOpen(!open),
        },
          ic(open ? 'up' : 'down', 11),
          h('span', { class: 'wd-planbar-title' }, '本节计划'),
          h('span', { class: 'wd-planbar-sum' },
            total ? `${written} 条已写 · ${total - written} 条待写` : '还没排'),
        ),
        h('span', { class: 'grow' }),
        h('button', {
          class: 'wd-btn wd-btn-sm wd-btn-ghost wd-planbar-add', type: 'button',
          title: '在末尾加一条：这一段准备写什么',
          onClick: () => addPlanBarRow(chapter),
        }, ic('plus', 11), '加一条'),
      )
      if (!open) return h('div', { class: 'wd-planbar', dataset: { open: '0' } }, head)

      const body = total
        ? h('div', { class: 'wd-planbar-rows' }, proj.items.map((item, i) => renderPlanBarRow(chapter, i, item, proj)))
        : h('div', { class: 'wd-planbar-empty' },
            h('span', null, '这一章还没排计划。'),
            h('span', { class: 'wd-faint' }, '一条就是一段：写下这一段准备说什么，再按顺序往下写。也可以什么都不排，直接从正文开始——想清楚了再补一条也不迟。'),
          )

      return h('div', { class: 'wd-planbar', dataset: { open: '1' } },
        head,
        h('div', { class: 'wd-planbar-body' },
          renderPlanReview(chapter, proj),
          body,
          h('div', { class: 'wd-planbar-foot' },
            h('button', { class: 'wd-btn wd-btn-sm', type: 'button', onClick: () => addPlanBarRow(chapter) }, ic('plus', 11), '再加一段'),
            h('span', { class: 'grow' }),
            h('span', {
              class: 'wd-planbar-legend',
              title: '计划与正文按位置对应：第 i 条对正文第 i 段。这只是一种看法，不写进数据，所以不会「失联」，也不需要维护对应关系。',
            }, '第 i 条 ↔ 正文第 i 段'),
          ),
        ),
      )
    }

    /** 追加一条计划，并把它展开好的输入框焦点给出去。 */
    function addPlanBarRow(chapter) {
      const at = storyboardOf(chapter).length
      if (!planBarOpen()) { S.ui.planBarOpen = true; saveUiPrefs() }
      // addStoryboardCard → afterPlanChange()：计划条开着，中栏会就地重画
      addStoryboardCard(chapter.id, { at })
      setTimeout(() => {
        const el = rootEl && rootEl.querySelector(`.wd-planbar-row[data-plan-row="${at}"] .wd-planbar-claim`)
        if (el) el.focus()
      }, 40)
    }

    /** 一条计划 = 一行：序号（点了跳正文）+ 这一段说什么 + 要点/材料 + 更多。 */
    function renderPlanBarRow(chapter, i, item, proj) {
      const block = proj.blocks[i] || null
      const words = block ? countWords(block.text) : 0
      const written = !!block

      const jump = () => { if (block) jumpToBlock(chapter, i) }

      const claimInput = h('input', {
        class: 'wd-planbar-claim', type: 'text',
        placeholder: written ? '这一段用一句话说什么' : (i === 0 ? '第一段准备说什么' : '这一段准备说什么'),
        'aria-label': `第 ${i + 1} 条：这一段写什么`,
        'data-focus-key': `plan-claim-${i}`,
      })
      claimInput.value = item.claim || ''
      claimInput.addEventListener('input', () => { item.claim = claimInput.value; scheduleSave() })
      claimInput.addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); addPlanBarRow(chapter) }
      })

      const noteInput = h('input', {
        class: 'wd-planbar-note', type: 'text',
        placeholder: '要点：怎么展开（可留空）',
        'aria-label': `第 ${i + 1} 条：怎么展开`,
      })
      noteInput.value = item.note || ''
      noteInput.addEventListener('input', () => { item.note = noteInput.value; scheduleSave() })

      const evCount = (item.evidence || []).length
      const evAddBtn = h('button', {
        class: 'wd-planbar-evadd', type: 'button',
        title: evCount ? '再加一条笔记' : '从本章挂着的笔记里选一条，或把右侧笔记拖到这一行',
        onClick: e => { e.stopPropagation(); openSbEvidenceMenu(e.currentTarget, chapter, item) },
      }, ic('plus', 10), evCount ? `材料 ${evCount}` : '材料')
      // 材料 chips 独占一行：与「要点」混排会把两样都挤得看不清
      const evRow = evCount
        ? h('div', { class: 'wd-planbar-ev' }, (item.evidence || []).map(ev => renderSbEvChip(chapter, item, ev)))
        : null

      const state = written
        ? h('button', {
            class: 'wd-planbar-state on', type: 'button',
            title: `正文第 ${i + 1} 段 · ${words} 字，点击跳过去`,
            onClick: e => { e.stopPropagation(); jump() },
          }, `${words} 字`)
        : h('span', { class: 'wd-planbar-state off', title: '正文里还没有这一段：写到这一段时它会自己变成「已写」' }, '待写')

      const row = h('div', {
        class: 'wd-planbar-row' + (written ? '' : ' pending'),
        dataset: { planRow: String(i) },
        // 点行的空白处 = 跳到正文这一段；输入框和按钮自己处理
        onClick: e => { if (!e.target.closest('input, button, select, textarea, a')) jump() },
      },
        h('button', {
          class: 'wd-planbar-num', type: 'button',
          title: written ? `跳到正文第 ${i + 1} 段` : '正文里还没有这一段',
          onClick: e => { e.stopPropagation(); jump() },
        }, String(i + 1)),
        h('div', { class: 'wd-planbar-main' },
          claimInput,
          h('div', { class: 'wd-planbar-sub' }, noteInput, evAddBtn),
          evRow,
        ),
        state,
        h('button', {
          class: 'wd-iconbtn wd-planbar-more', type: 'button',
          title: '这一条的更多操作', 'aria-label': '更多操作',
          onClick: e => {
            e.stopPropagation()
            const anchor = e.currentTarget
            openMenu(anchor, [
              { icon: 'plus', label: '加材料…', onClick: () => openSbEvidenceMenu(anchor, chapter, item) },
              written ? { icon: 'pen', label: '用这一段首句作主旨', onClick: () => extractClaimFromBlock(chapter, i) } : null,
              { divider: true },
              { icon: 'up', label: '上移一条', disabled: i === 0, onClick: () => moveStoryboardCard(chapter.id, item.id, -1) },
              { icon: 'down', label: '下移一条', disabled: i >= proj.items.length - 1, onClick: () => moveStoryboardCard(chapter.id, item.id, 1) },
              { divider: true },
              { icon: 'trash', label: '删除这一条（正文不动）', onClick: () => { removeStoryboardCard(chapter.id, item.id); afterPlanChange() } },
            ].filter(Boolean))
          },
        }, ic('more', 13)),
      )
      bindEvidenceDrop(row, chapter.id, item.id)
      return row
    }
