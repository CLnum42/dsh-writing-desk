/* ───────────────────────── 纸面：块级切分 + 编辑面 ───────────────────────── */

/*
 * ③ 章节页（原设计稿称「整合」）的中间只留「正文写作的编辑窗口」：
 *   - 正常章节优先挂载 ProseMirror 富文本（19u-rich-chapter.js），本文件提供无 bundle / 超大章节的 textarea 回退面；
 *   - textarea 回退面下撤销 / 跨段选择 / 回车分段 / 查找由浏览器原生行为接管；
 *   - textarea 回退面下引用胶囊 / 段落高亮在镜像层（19l-paper-mirror.js），不改 draft；
 *   - 旧数据里的 storyboard（计划条目）不删不搬，只是不再作为写作页的功能入口。
 */

    /**
     * 章节标题编辑框：章节页放在编辑框内顶部（随正文滚动），全文页放在每一节的滚动纸面里；
     * 输入直接写回大纲节点 node.title，并同步左栏大纲 / 全文导航 / 同一节点的其它标题框。
     */
    function makeChapterTitleInput(chapter, opts = {}) {
      if (!chapter) return null
      const archived = projectIsArchived()
      const input = h('input', {
        class: 'wd-chapter-title-editor' + (opts.variant === 'body' ? ' wd-body-title-input' : ''),
        type: 'text',
        value: chapter.title || '',
        placeholder: '章节标题',
        'aria-label': '章节标题',
        'data-chapter-id': chapter.id,
        'data-focus-key': opts.focusKey || 'chapter-title',
        spellcheck: 'false',
        maxlength: String(CHAPTER_TITLE_MAX),
      })
      if (archived) { input.readOnly = true; input.title = '项目已归档，当前为只读；取消归档后才能修改章节标题' }
      const syncDom = () => {
        const value = String(chapter.title || '')
        const label = value || '未命名章节'
        if (typeof rootEl === 'undefined' || !rootEl) return
        const cid = String(chapter.id || '').replace(/"/g, '\\"')
        for (const el of Array.from(rootEl.querySelectorAll(`.wd-chapter-title-editor[data-chapter-id="${cid}"]`))) {
          if (el !== input && el.value !== value) el.value = value
        }
        for (const el of Array.from(rootEl.querySelectorAll(`.wd-node-row[data-chapter-id="${cid}"] .wd-node-title`))) {
          el.textContent = label
        }
        for (const el of Array.from(rootEl.querySelectorAll(`.wd-body-nav-row[data-chapter-id="${cid}"] .wd-body-nav-t`))) {
          el.textContent = label
        }
        const parent = input.parentElement
        const numEl = parent && parent.querySelector ? parent.querySelector('.wd-body-num') : null
        if (numEl) {
          numEl.style.display = bodyTitleHasOwnNumber(value) ? 'none' : ''
        }
      }
      input.addEventListener('input', () => {
        if (archived) { input.value = String(chapter.title || ''); return }
        // 4.5：标题上限 60 字（粘贴 / 程序赋值超限时截断并提示；手输由 maxlength 拦截）
        if (chapterTitleLen(input.value) > CHAPTER_TITLE_MAX) {
          input.value = Array.from(String(input.value).replace(/\s+/g, ' ').trim()).slice(0, CHAPTER_TITLE_MAX).join('')
          try { toast(`章节标题最多 ${CHAPTER_TITLE_MAX} 字，已截断`, 'warn') } catch { /* ignore */ }
        }
        chapter.title = input.value
        syncDom()
        scheduleSave()
        scheduleHeavyMeta()
        if (typeof opts.onInput === 'function') opts.onInput(input.value)
      })
      input.addEventListener('blur', () => {
        if (archived) return
        if (!String(chapter.title || '').trim()) {
          chapter.title = '未命名章节'
          input.value = chapter.title
          syncDom()
          scheduleSave()
        }
      })
      input.addEventListener('keydown', e => {
        if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); input.blur() }
      })
      if (typeof opts.onFocus === 'function') input.addEventListener('focus', () => opts.onFocus())
      return input
    }

    /**
     * 块级切分：返回按位置排序的块 [{ kind, start, end, text }]，每块是原文的精确切片。
     * 不变量：块之间只有空白（空行）；把块放回原来的位置一定逐字还原原文。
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

    /** 当前这次渲染的纸面结构：{ chapterId, blocks }。 */

    function paperProjection(chapter) {
      const blocks = parseDraftBlocks(String(chapter && chapter.draft || ''))
      return { blocks }
    }

    /**
     * 正文编辑面：写作页只有一章一个 textarea；正文连续视图里每节一个（设计稿 §7）。
     * 每个编辑面都带 data-chapter-id，按 id 精确取；取不到再退回第一个（兼容只挂了一个编辑面的旧场景）。
     */
    function draftTextareaOf(chapterId) {
      if (!rootEl || !chapterId) return null
      return rootEl.querySelector(`.wd-draft[data-chapter-id="${chapterId}"]`)
    }

    /** 在章节 / 全文视图里选中某段原句（富文本优先，旧 textarea 兜底）。 */
    function selectQuoteInChapterEditor(chapterId, quote, start, end) {
      const q = String(quote || '')
      if (!q) return false
      let done = false
      try {
        if (typeof S.transient.richChapterEditors !== 'undefined' && S.transient.richChapterEditors) {
          const entry = S.transient.richChapterEditors.get(chapterId)
          const view = entry && entry.handle && entry.handle.view
          if (view && view.state && view.state.doc) {
            let found = null
            view.state.doc.descendants((node, pos) => {
              if (found) return false
              if (node && node.isText && node.text) {
                const i = node.text.indexOf(q)
                if (i >= 0) found = { from: pos + i, to: pos + i + q.length }
              }
              return true
            })
            const SelCtor = view.state.selection && view.state.selection.constructor
            if (found && SelCtor && typeof SelCtor.create === 'function') {
              view.dispatch(view.state.tr.setSelection(SelCtor.create(view.state.doc, found.from, found.to)).scrollIntoView())
              try { if (entry.handle.focus) entry.handle.focus() } catch { /* ignore */ }
              try {
                const at = view.domAtPos ? view.domAtPos(found.from) : null
                const node = at && at.node
                const el = node && (node.nodeType === 1 ? node : node.parentElement)
                if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'center' })
              } catch { /* ignore */ }
              done = true
            }
          }
        }
      } catch { /* fall through */ }
      if (!done) {
        const ta = draftTextareaOf(chapterId)
        if (ta) {
          try {
            const s = Number.isFinite(Number(start)) && Number(start) >= 0 ? Number(start) : 0
            const e = Number.isFinite(Number(end)) && Number(end) >= s ? Number(end) : s + q.length
            ta.focus()
            ta.setSelectionRange(s, e)
            const hit = findChapter(S.data.outline || [], chapterId)
            if (hit) S.transient.sel = { chapterId, start: s, end: e, text: q, draft: String(hit.node.draft || '') }
            if (ta.scrollIntoView) ta.scrollIntoView({ block: 'center' })
            done = true
          } catch { /* ignore */ }
        }
      }
      return done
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

    /* —— 正文编辑面助手 —— */

    /** 正文在 textarea 之外被改了（插入材料 / AI 应用）：把值同步回编辑面与镜像层。 */
    function syncDraftTextarea(chapterId) {
      const chapter = chapterId ? (findChapter(S.data.outline || [], chapterId) || {}).node : selectedChapterNode()
      if (!chapter) return
      const ta = draftTextareaOf(chapter.id)
      if (!ta) {
        // 富文本章节：外部文本入口（插入材料、右栏加注释等）改了 draft，直接重新生成 doc 同步进编辑器
        syncRichChapterText(chapter)
        return
      }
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

    /* —— 渲染：纸面就是整章一个连续的正文编辑窗口 —— */

    function renderPaperFlow(chapter) {
      const proj = paperProjection(chapter)
      S.transient.currentPaper = { chapterId: chapter.id, blocks: proj.blocks }
      return h('div', { class: 'wd-paper' }, renderWritePaper(chapter))
    }

    /* —— 编辑面 —— */

    function renderWritePaper(chapter) {
      // P2：章节写作区优先挂载 ProseMirror 富文本；无 bundle 的 Node 测试或超大章节退回下面的 textarea
      if (!richChapterFallbackReason(chapter)) {
        const host = h('div', { class: 'wd-rich-chapter-host', dataset: { chapterId: chapter.id } })
        scheduleRichChapterMount(chapter, host)
        return h('div', { class: 'wd-pf-write' }, h('div', { class: 'wd-draft-wrap wd-draft-wrap-rich' }, host))
      }
      const mirror = h('div', { class: 'wd-paper-mirror', 'aria-hidden': 'true' })
      const titleInput = makeChapterTitleInput(chapter, { variant: 'chapter' })
      const ta = h('textarea', {
        class: 'wd-draft', spellcheck: 'false',
        readonly: !!(S.data.project && S.data.project.archivedAt),
        placeholder: '在这里写这一章的正文（Markdown）…输入 [[ 可插入文献引用',
        'aria-label': '本章正文',
        'data-focus-key': 'draft',
        'data-scroll-key': 'draft:' + chapter.id,
        dataset: { chapterId: chapter.id },
      })
      mirror.dataset.chapterId = chapter.id
      ta.value = String(chapter.draft || '')
      buildPaperMirror(mirror, ta.value)

      // 回退文本面：标题与正文共用外层滚动，随内容一起滚动
      const grow = () => {
        if (!ta.style) return
        ta.style.height = 'auto'
        ta.style.height = Math.max(240, (ta.scrollHeight || 0) + 2) + 'px'
      }
      const track = () => trackDraftSelection(chapter.id, ta)
      ta.addEventListener('input', () => {
        chapter.draft = ta.value
        let commentSync = null
        {
          commentSync = renumberChapterComments(chapter)
          if (chapter.draft !== ta.value) {
            const caret = ta.selectionEnd
            ta.value = chapter.draft
            try { ta.selectionStart = ta.selectionEnd = Math.min(caret, ta.value.length) } catch { /* ignore */ }
          }
        }
        scheduleSave()
        refreshDraftMeta()
        if (commentSync && (commentSync.removed || commentSync.commentsChanged || commentSync.draftChanged)) {
          try { commentDraftChangedRefresh(chapter, { draftChanged: true, activeId: S.transient.activeCommentId }) } catch { /* ignore */ }
        }
        scheduleMirrorRefresh(chapter.id)
        track()
        updateCitePicker(ta)
        grow()
      })
      const onSel = () => { track(); updateCitePicker(ta) }
      ta.addEventListener('select', onSel)
      ta.addEventListener('keyup', onSel)
      ta.addEventListener('mouseup', onSel)
      ta.addEventListener('click', onSel)
      attachCommentMarkerClick(ta, chapter)
      ta.addEventListener('focus', track)
      ta.addEventListener('keydown', e => { if (citePickerKey(e, ta)) return })
      ta.addEventListener('scroll', () => syncMirrorScroll(ta))
      ta.addEventListener('blur', () => { blurCitePicker() })
      setTimeout(grow, 0)

      return h('div', { class: 'wd-pf-write wd-pf-fallback' }, titleInput, h('div', { class: 'wd-draft-wrap' }, mirror, ta))
    }