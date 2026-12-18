/* ───────────────────────── 纸面：块级切分 + 位置投影 + 两态（写作 / 规划） ───────────────────────── */

/*
 * 第 17 章「收敛」：
 *   - 正文是内容的唯一事实源：写作态里它是一个连续 textarea（撤销、跨段选择、回车分段、查找都是浏览器原生行为）；
 *   - 计划条目（storyboard）与正文段落之间没有持久绑定：第 i 条对第 i 块是渲染时的位置投影；
 *   - 纸面只有两态：写作（正文 + 上方「本段提示」）与规划（本章计划清单）；不做三级折叠；
 *   - 引用胶囊 / 段落高亮在镜像层（19l-paper-mirror.js），不改 draft。
 */

    const PAPER_MODE_LABEL = { write: '写作', plan: '规划' }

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

    /* —— 两态 —— */

    function paperMode() {
      return S.ui.paperMode === 'plan' ? 'plan' : 'write'
    }

    function setPaperMode(mode) {
      if (mode !== 'write' && mode !== 'plan') return
      if (paperMode() === mode) return
      S.ui.paperMode = mode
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

    /** 正文编辑面（写作态的整章 textarea）；规划态下没有。 */
    function draftTextarea() {
      return rootEl ? rootEl.querySelector('.wd-draft') : null
    }

    /** 光标在正文里的全局偏移：正文聚焦时取实时位置，否则用上次记下的位置；都没有返回 null。 */
    function caretOffset(chapter) {
      const ta = draftTextarea()
      if (ta && document.activeElement === ta && currentPaper.chapterId === chapter.id) return ta.selectionStart
      if (S.transient.caret && S.transient.caret.chapterId === chapter.id) {
        return Math.min(S.transient.caret.start, String(chapter.draft || '').length)
      }
      return null
    }

    /** 光标所在块按位置投影到的那条计划：{ item, i, idx } | { item: null, i: -1, idx } | null（没有正文 / 没有光标）。 */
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

    /** 光标换到别的段后：右栏顶部「当前段的材料」跟着换（只在换了位置时重绘右栏）。 */
    function maybeRefreshParaMaterials(chapter) {
      if (!chapter || !S.ui.rightOpen || S.ui.dockNote) return
      const cur = activePlanItem(chapter)
      const key = cur ? (cur.item ? 'i:' + cur.idx : 'b:' + cur.idx) : null
      if (S.transient.paraMatKey === key) return
      S.transient.paraMatKey = key
      refreshRegion('materials')
    }

    /* —— 正文编辑面助手 —— */

    /** 正文在 textarea 之外被改了（插入材料 / AI 应用）：把值同步回编辑面与镜像层。 */
    function syncDraftTextarea() {
      const ta = draftTextarea()
      if (!ta) return
      const chapter = selectedChapterNode()
      if (!chapter || currentPaper.chapterId !== chapter.id) return
      const cur = String(chapter.draft || '')
      if (ta.value !== cur) ta.value = cur
      refreshPaperMirror()
    }

    /** 把光标放到正文的某个全局位置并滚进可视区。 */
    function focusPaperAt(chapter, pos) {
      const cur = String(chapter.draft || '')
      const p = Math.max(0, Math.min(cur.length, Number(pos) || 0))
      S.transient.caret = { chapterId: chapter.id, start: p, end: p }
      S.transient.sel = null
      const ta = draftTextarea()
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
      maybeRefreshParaMaterials(chapter)
      return p
    }

    /** 把一段文本插到正文当前光标处（不在正文聚焦时用上次记下的光标，否则追加到末尾）。 */
    function insertDraftText(chapter, text) {
      const cur = String(chapter.draft || '')
      const ta = draftTextarea()
      let pos
      if (ta && document.activeElement === ta && currentPaper.chapterId === chapter.id) pos = ta.selectionStart
      else if (S.transient.caret && S.transient.caret.chapterId === chapter.id) pos = Math.min(S.transient.caret.start, cur.length)
      else pos = cur.length
      const caret = pos + String(text || '').length
      if (paperMode() !== 'write') {
        // 规划态下没有编辑面：切回写作态再插入
        S.ui.paperMode = 'write'
        saveUiPrefs()
        refreshRegion('center')
      }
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
      if (paperMode() !== 'write') { setPaperMode('write'); setTimeout(focusPaperInput, 30); return }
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
      maybeRefreshParaMaterials(chapter)
    }

    /** 从计划条目跳到正文对应段：切回写作态、光标落到段首、高亮 1.5s。 */
    function jumpToBlock(chapter, idx) {
      const blocks = parseDraftBlocks(String(chapter.draft || ''))
      const b = blocks[idx]
      if (!b) { toast(`正文里没有第 ${idx + 1} 段`, 'warn'); return }
      if (paperMode() !== 'write') {
        S.ui.paperMode = 'write'
        saveUiPrefs()
        refreshRegion('center')
      }
      setTimeout(() => {
        focusPaperAt(chapter, b.start)
        highlightDraftParagraph(chapter, idx)
      }, 40)
    }

    /* —— 渲染：纸面（工具栏 + 写作态 / 规划态） —— */

    function renderPaperToolbar(chapter, proj) {
      const mode = paperMode()
      const seg = h('div', { class: 'wd-pf-seg', role: 'group', 'aria-label': '纸面模式' },
        ['write', 'plan'].map(m => h('button', {
          class: 'wd-pf-segbtn' + (m === mode ? ' active' : ''),
          type: 'button', 'aria-pressed': String(m === mode),
          title: m === 'write' ? '写作：整章一个连续编辑面，上方提示光标所在段计划写什么' : '规划：本章计划清单（主旨 / 要点 / 材料 / 顺序），不改正文',
          onClick: () => setPaperMode(m),
        }, PAPER_MODE_LABEL[m])),
      )
      const words = countWords(chapter.draft)
      return h('div', { class: 'wd-pf-bar' },
        h('span', { class: 'wd-pf-bartitle' }, '纸面'),
        seg,
        h('span', { class: 'wd-pf-barnote wd-faint' },
          mode === 'write' ? '计划与正文按位置对应：第 i 条对第 i 段' : '在这里排这一章要写几段、每段说什么'),
        h('span', { class: 'grow' }),
        h('span', { class: 'wd-pf-progress wd-faint' }, `正文 ${proj.blocks.length} 段 · 计划 ${proj.items.length} 条 · ${words} 字`),
      )
    }

    function renderPaperFlow(chapter) {
      const proj = paperProjection(chapter)
      currentPaper = { chapterId: chapter.id, blocks: proj.blocks }
      if (S.transient.paraMatKey === undefined) S.transient.paraMatKey = null
      return h('div', { class: 'wd-paper', dataset: { mode: paperMode() } },
        renderPaperToolbar(chapter, proj),
        paperMode() === 'plan' ? renderPlanPaper(chapter, proj) : renderWritePaper(chapter, proj),
      )
    }

    /* —— 写作态 —— */

    let paperHint = null

    function renderWritePaper(chapter) {
      const mirror = h('div', { class: 'wd-paper-mirror', 'aria-hidden': 'true' })
      const ta = h('textarea', {
        class: 'wd-draft', spellcheck: 'false',
        placeholder: '在这里写这一章的正文（Markdown）…输入 [[ 可插入文献引用',
        'aria-label': '本章正文',
        'data-focus-key': 'draft',
        'data-scroll-key': 'draft:' + chapter.id,
      })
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
        maybeRefreshParaMaterials(chapter)
      }
      ta.addEventListener('input', () => {
        chapter.draft = ta.value
        scheduleSave()
        refreshDraftMeta()
        scheduleMirrorRefresh()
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
      const total = Math.max(blocks.length, items.length)
      const pos = caretOffset(chapter)
      const idx = pos == null ? -1 : blockIdxAtPos(blocks, pos)
      const toPlan = h('button', { class: 'wd-linkbtn', type: 'button', onClick: () => setPaperMode('plan') }, '排计划')
      if (!total) {
        appendChildren(el, [
          h('span', { class: 'wd-faint' }, '这一章还没有正文，也没有计划条目：可以直接写，也可以先排计划。'),
          h('span', { class: 'grow' }),
          toPlan,
        ])
        return
      }
      if (idx < 0) {
        appendChildren(el, [
          h('span', { class: 'wd-faint' }, '把光标放到正文某一段里，这里显示这一段计划写什么。'),
          h('span', { class: 'grow' }),
          toPlan,
        ])
        return
      }
      const pos_ = h('span', { class: 'wd-pf-hintpos' }, `第 ${idx + 1} 段 / 共 ${total} 段`)
      const item = items[idx] || null
      if (!item) {
        appendChildren(el, [
          pos_,
          h('span', { class: 'wd-pf-hintclaim empty' }, '这一段不在计划里'),
          h('span', { class: 'grow' }),
          h('button', { class: 'wd-linkbtn', type: 'button', title: '用这一段的首句作主旨，在同一位置插入一条计划条目', onClick: () => addPlanItemFromBlock(chapter, idx) }, '提炼为计划条目'),
          toPlan,
        ])
        return
      }
      appendChildren(el, [
        pos_,
        h('span', { class: 'wd-pf-hintclaim' + (item.claim ? '' : ' empty') }, item.claim || '（这一条还没写主旨）'),
        item.note ? h('span', { class: 'wd-pf-hintnote' }, item.note) : null,
        h('span', { class: 'grow' }),
        toPlan,
      ])
    }

    /* —— 规划态：本章计划清单 —— */

    /**
     * 计划顺序是否需要用户确认（一次性提示，不自动推断、不改数据）：
     *   · 章节里还留着旧版的 anchors 字段（那时按锚点对应段落）；或
     *   · 已经有正文，却没有任何一条计划被标成「已写」——位置投影很可能把「还没写」的条目对到了已有段落上。
     * 用户点「知道了」之后，这一章不再提示。
     */
    function planNeedsReview(chapter, proj) {
      if (!chapter) return false
      if (S.ui.planReviewDismissed && S.ui.planReviewDismissed[chapter.id]) return false
      if (proj.items.some(it => it && (Array.isArray(it.anchors) || it.anchor))) return true
      if (!proj.blocks.length || !proj.items.length) return false
      return !proj.items.some(it => it && it.done === true)
    }

    function dismissPlanReview(chapterId) {
      if (!S.ui.planReviewDismissed) S.ui.planReviewDismissed = {}
      S.ui.planReviewDismissed[chapterId] = true
      saveUiPrefs()
      refreshRegion('center')
    }

    function renderPlanReview(chapter, proj) {
      if (!planNeedsReview(chapter, proj)) return null
      const legacy = proj.items.some(it => it && (Array.isArray(it.anchors) || it.anchor))
      const text = legacy
        ? '这一章的计划条目来自旧版（那时按锚点对应段落）。现在按位置对应（第 i 条对第 i 段），请确认顺序是否仍然合适。'
        : '这一章已经有正文，但没有任何一条计划标成「已写」。位置投影按「第 i 条对第 i 段」显示，原先打算另起一段的条目会落到已有段落上。核对后可以上下移动、删除，或把对上的那条标成已写。'
      return h('div', { class: 'wd-plan-review', role: 'note' },
        h('span', { class: 'wd-plan-review-t' }, '计划顺序请确认'),
        h('span', { class: 'wd-plan-review-x' }, text),
        h('button', { class: 'wd-linkbtn', type: 'button', onClick: () => dismissPlanReview(chapter.id) }, '知道了'),
      )
    }

    function autoGrowLine(ta) {
      ta.style.height = 'auto'
      ta.style.height = Math.max(26, Math.min(200, (ta.scrollHeight || 0) + 2)) + 'px'
    }

    function renderPlanPaper(chapter, proj) {
      paperHint = null
      const head = h('div', { class: 'wd-plan-head' },
        h('span', null, `本章正文 ${proj.blocks.length} 段 · 计划 ${proj.items.length} 条`),
        h('span', { class: 'wd-faint' }, '按位置对应：第 i 条对第 i 段。不记录绑定关系，所以不会「失联」，也不需要维护对应。'),
      )
      const rows = proj.rows.length
        ? proj.rows.map(row => renderPlanRow(chapter, row, proj))
        : h('div', { class: 'wd-plan-empty' },
            h('div', { class: 'wd-plan-empty-t' }, '这一章还没有计划条目。'),
            h('div', { class: 'wd-faint' }, '每一条是一段：写主旨（这一段说什么）、要点（准备怎么展开）、把要用的笔记拖进材料。'),
          )
      return h('div', { class: 'wd-plan wd-scroll', 'data-scroll-key': 'plan:' + chapter.id },
        head,
        renderPlanReview(chapter, proj),
        rows,
        h('div', { class: 'wd-plan-foot' },
          h('button', {
            class: 'wd-btn wd-btn-sm', type: 'button',
            onClick: () => { addStoryboardCard(chapter.id) },
          }, ic('plus', 12), '新增计划条目'),
          h('span', { class: 'grow' }),
          h('button', { class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', onClick: () => setPaperMode('write') }, ic('pen', 12), '回去写正文'),
        ),
      )
    }

    function renderPlanRow(chapter, row, proj) {
      const { i, item, block } = row
      const num = h('span', { class: 'wd-plan-num' + (item && item.done ? ' done' : '') }, item && item.done ? '✓' : String(i + 1))
      const blockInfo = block
        ? h('button', { class: 'wd-linkbtn', type: 'button', title: '切回写作态，把光标放到这一段开头', onClick: () => jumpToBlock(chapter, i) }, `正文第 ${i + 1} 段 · ${countWords(block.text)} 字`)
        : h('span', { class: 'wd-plan-tag off' }, '还没写这一段')

      if (!item) {
        return h('div', { class: 'wd-plan-row ghost', dataset: { row: String(i) } },
          num,
          h('span', { class: 'wd-plan-ghosttext' }, `正文第 ${i + 1} 段（${countWords(block.text)} 字）不在计划里`),
          h('span', { class: 'grow' }),
          h('button', { class: 'wd-btn wd-btn-sm', type: 'button', title: '用这一段的首句作主旨，在同一位置插入一条计划条目', onClick: () => addPlanItemFromBlock(chapter, i) }, ic('plus', 11), '提炼为计划条目'),
        )
      }

      const claimArea = h('textarea', {
        class: 'wd-textarea wd-plan-claim', rows: 1,
        placeholder: '主旨：这一段用一句话说什么', 'aria-label': `第 ${i + 1} 条主旨`,
      })
      claimArea.value = item.claim || ''
      claimArea.addEventListener('input', () => { item.claim = claimArea.value; scheduleSave(); autoGrowLine(claimArea) })

      const noteArea = h('textarea', {
        class: 'wd-textarea wd-plan-note', rows: 1,
        placeholder: '要点：准备怎么展开（分点 / 例子 / 过渡；可留空）', 'aria-label': `第 ${i + 1} 条要点`,
      })
      noteArea.value = item.note || ''
      noteArea.addEventListener('input', () => { item.note = noteArea.value; scheduleSave(); autoGrowLine(noteArea) })

      const evzone = h('div', { class: 'wd-sb-evzone wd-plan-evzone' },
        h('span', { class: 'wd-sb-evlabel' }, '材料'),
        (item.evidence || []).length
          ? item.evidence.map(ev => renderSbEvChip(chapter, item, ev))
          : h('span', { class: 'wd-faint', style: { fontSize: '11px' } }, '还没有材料：把右侧笔记拖到这里'),
        h('button', { class: 'wd-btn wd-btn-sm wd-sb-addbtn', type: 'button', title: '从本章已挂的笔记 / 资料里选一条', onClick: e => openSbEvidenceMenu(e.currentTarget, chapter, item) }, ic('plus', 11), '材料'),
      )
      bindEvidenceDrop(evzone, chapter.id, item.id)

      const roleSel = h('select', { class: 'wd-select wd-plan-role', title: '这一条在论证里扮演的角色（只作标注，不影响正文）', 'aria-label': '角色', ref: el => { el.value = SB_ROLE_KEYS.includes(item.role) ? item.role : 'other' } },
        SB_ROLE_KEYS.map(k => h('option', { value: k }, SB_ROLE_LABEL[k])),
      )
      roleSel.addEventListener('change', () => setCardRole(chapter.id, item.id, roleSel.value))

      const meta = h('div', { class: 'wd-plan-meta' },
        roleSel,
        h('span', { class: 'grow' }),
        block ? h('button', { class: 'wd-linkbtn', type: 'button', title: '用这一段正文的首句作为主旨（覆盖当前主旨）', onClick: () => extractClaimFromBlock(chapter, i) }, '用正文首句作主旨') : null,
        h('button', { class: 'wd-iconbtn', type: 'button', title: '上移一条', disabled: i === 0, 'aria-label': '上移', onClick: () => moveStoryboardCard(chapter.id, item.id, -1) }, ic('up', 12)),
        h('button', { class: 'wd-iconbtn', type: 'button', title: '下移一条', disabled: i >= proj.items.length - 1, 'aria-label': '下移', onClick: () => moveStoryboardCard(chapter.id, item.id, 1) }, ic('down', 12)),
        h('button', { class: 'wd-iconbtn wd-sb-donebtn' + (item.done ? ' on' : ''), type: 'button', title: item.done ? '取消「已写」标记' : '标记这一条已经写进正文', 'aria-label': item.done ? '取消已写' : '标记已写', onClick: () => toggleStoryboardDone(chapter.id, item.id) }, ic('check', 12)),
        h('button', { class: 'wd-iconbtn', type: 'button', title: '删除这一条（不删正文）', 'aria-label': '删除这一条', onClick: () => { removeStoryboardCard(chapter.id, item.id); toast('已删除这一条计划条目（正文未改动）') } }, ic('trash', 12)),
      )

      return h('div', { class: 'wd-plan-row' + (item.done ? ' done' : ''), dataset: { row: String(i) } },
        h('div', { class: 'wd-plan-line' }, num, blockInfo, h('span', { class: 'grow' })),
        claimArea,
        noteArea,
        evzone,
        meta,
      )
    }

    /** 重绘后把规划态里被裁切的主旨 / 要点框长高。 */
    function growPlanInputs() {
      if (!rootEl) return
      rootEl.querySelectorAll('.wd-plan-claim, .wd-plan-note').forEach(autoGrowLine)
    }
