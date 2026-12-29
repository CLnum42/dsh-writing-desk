    /* ───────────────────────── 全书搜索与替换（⌥⌘F）─────────────────────────
     * 独立于章节内查找（⌘F）：范围可选正文 / 大纲规划 / 笔记 / 文献题录，完整分页；
     * 替换只作用于正文，先看差异预览并勾选，再带快照写回；引用/注释/公式/代码块等结构化内容不参与替换。
     */

    /** 在富文本编辑器的 ProseMirror doc 里收集与共享层同口径的可匹配文本组（附字符位置）。 */
    function bookSearchPmGroups(pmDoc) {
      const groups = []
      const skip = new Set(['code_block', 'math_block', 'math_inline', 'citation', 'note_ref', 'chat_ref', 'anno_ref', 'comment_ref', 'xref', 'figure', 'horizontal_rule', 'table_caption', 'table_note'])
      const walk = (node, pos) => {
        if (!node) return
        const name = node.type && node.type.name
        if (skip.has(name)) return
        if (name === 'paragraph' || name === 'heading') {
          let chars = []
          let poses = []
          const flush = () => { if (chars.length) groups.push({ chars, poses }); chars = []; poses = [] }
          const start = pos + 1
          node.forEach((child, offset) => {
            const cp = start + offset
            if (child && child.isText && child.text) {
              const isCode = child.marks && child.marks.some(m => m && m.type && m.type.name === 'code')
              if (isCode) { flush(); return }
              for (let i = 0; i < child.text.length; i++) { chars.push(child.text[i]); poses.push(cp + i) }
            } else {
              flush()
            }
          })
          flush()
          return
        }
        const start = name === 'doc' ? pos : pos + 1
        node.forEach((child, offset) => walk(child, start + offset))
      }
      walk(pmDoc, 0)
      return groups
    }

    /** 在富文本编辑器里按命中序号（chapter 内第 ordinal 处）选中并滚到视口中央。 */
    function bookSearchLocateInRichView(chapterId, query, ordinal, options) {
      const entry = S.transient.richChapterEditors && S.transient.richChapterEditors.get
        ? S.transient.richChapterEditors.get(chapterId) : null
      const view = entry && entry.handle && entry.handle.view
      if (!view || !view.state || !view.state.doc) return false
      if (view.dom && view.dom.isConnected === false) return false
      let target = null
      let ord = 0
      for (const g of bookSearchPmGroups(view.state.doc)) {
        const text = g.chars.join('')
        for (const m of findTextMatches(text, query, options)) {
          if (ord === ordinal) {
            const from = g.poses[m.start]
            const to = g.poses[m.end - 1]
            if (from != null && to != null) target = { from, to: to + 1 }
            break
          }
          ord++
        }
        if (target) break
      }
      if (!target) return false
      try {
        if (!(selectRichEditorRange(entry.handle, target.from, target.to, false) || selectRichTextRangeFallback(view, target.from, target.to))) return false
        try { if (entry.handle.focus) entry.handle.focus() } catch { /* ignore */ }
        return true
      } catch { return false }
    }

    /** Markdown 文本框兜底：按屏蔽保护区间后的命中序号选中。 */
    function bookSearchLocateInTextarea(chapterId, query, ordinal, options) {
      const ta = draftTextareaOf(chapterId)
      if (!ta || typeof ta.value !== 'string') return false
      const draft = String(ta.value || '')
      const { src, masked } = maskMarkdownForSearch(draft)
      const ms = findTextMatches(masked, query, options)
      const m = ms[ordinal]
      if (!m) return false
      try { ta.focus() } catch { /* ignore */ }
      try { if (typeof ta.setSelectionRange === 'function') ta.setSelectionRange(m.start, m.end) } catch { /* ignore */ }
      try { if (typeof ta.scrollIntoView === 'function') ta.scrollIntoView({ block: 'center' }) } catch { /* ignore */ }
      S.transient.sel = { chapterId, start: m.start, end: m.end, text: src.slice(m.start, m.end), draft }
      return true
    }

    /** ④ 全稿内定位搜索结果：留在全稿，滚到对应节并选中命中文字。 */
    function bodyJumpToBookSearchHit(chapterId, query, ordinal, options) {
      if (!rootEl || !chapterId) return false
      if (!S.transient.bodyMounted.has(chapterId)) { S.transient.bodyMounted.add(chapterId); bodyRemountSection(chapterId) }
      bodyActivate(chapterId)
      const sec = rootEl.querySelector(`.wd-body-sec[data-chapter-id="${chapterId}"]`)
      if (sec) {
        if (typeof sec.scrollIntoView === 'function') sec.scrollIntoView({ block: 'start' })
        else { const sc = rootEl.querySelector('.wd-body-scroll'); if (sc) sc.scrollTop = sec.offsetTop || 0 }
      }
      let tries = 18
      const attempt = () => {
        if (bookSearchLocateInRichView(chapterId, query, ordinal, options)) return
        if (bookSearchLocateInTextarea(chapterId, query, ordinal, options)) return
        if (--tries > 0) setTimeout(attempt, 45)
      }
      attempt()
      return true
    }

    /** ③ 章节视图：切到对应章节后选中命中文字（多等一会儿让富文本编辑器挂载）。 */
    function chapterJumpToBookSearchHit(chapterId, query, ordinal, options) {
      expandAncestors(chapterId)
      S.ui.selectedChapterId = chapterId
      S.transient.sel = null
      S.transient.preview = S.transient.preview && S.transient.preview.streaming ? S.transient.preview : null
      if (currentSeg() !== 'draft') setSeg('draft')
      else refreshChapterView()
      let tries = 24
      const attempt = () => {
        if (bookSearchLocateInRichView(chapterId, query, ordinal, options)) return
        if (bookSearchLocateInTextarea(chapterId, query, ordinal, options)) return
        if (--tries > 0) setTimeout(attempt, 50)
      }
      setTimeout(attempt, 130)
    }

    /** 点击搜索结果：正文（留在 ④ 全稿或去 ③ 章节）、大纲规划、笔记、文献各走各的定位。 */
    function bookSearchGoHit(group, match, query, options) {
      if (!group || !match) return
      const opts = options || {}
      if (group.scope === 'body') {
        if (S.ui.mode === 'body') bodyJumpToBookSearchHit(group.chapterId, query, match.ordinal, opts)
        else chapterJumpToBookSearchHit(group.chapterId, query, match.ordinal, opts)
        return
      }
      if (group.scope === 'plan') {
        if (group.chapterId) {
          expandAncestors(group.chapterId)
          S.ui.selectedChapterId = group.chapterId
          if (currentSeg() !== 'organize') setSeg('organize')
          else refreshChapterView()
          try { toast(tr('bookSearch.jumpedSectionPlan', { v1: (String(group.title || '')) })) } catch { /* ignore */ }
        }
        return
      }
      if (group.scope === 'notes' && group.noteId) { try { quickJumpGoNote(group.noteId) } catch { /* ignore */ }; return }
      if (group.scope === 'refs' && group.refKey) { try { quickJumpGoRef(group.refKey) } catch { /* ignore */ } }
    }

    /** 换行/删除后刷新项目：复用大纲数据、清掉富文本实例并按新正文重绘。 */
    function applyBookReplaceResult(pid, res) {
      if (!S.data.project || S.data.project.id !== pid) return
      try { releaseLiveRichChapterEditors() } catch { /* ignore */ }
      setOutlineData(res.outline || S.data.outline)
      clearWordCountCache()
      markOutlineSynced()
      if (typeof res.revision === 'number') S.data.outlineRevision = res.revision
      S.data.versions = res.versions || S.data.versions
      S.transient.sel = null
      S.transient.preview = null
      setSaveState('saved')
      if (!S.ui.selectedChapterId || !findChapter(S.data.outline, S.ui.selectedChapterId)) {
        const flat = flatten(S.data.outline || [])
        S.ui.selectedChapterId = flat.length ? flat[0].node.id : null
      }
      render()
      const undoId = res.undoVersionId || (res.version && res.version.id) || ''
      const nCh = Array.isArray(res.chapters) ? res.chapters.length : 0
      const msg = tr('bookSearch.replacedOccurrencesBackedUpAutomatically', { applied: (res.applied), v2: ((nCh ? tr('trash.acrossSections', { nCh: (nCh) }) : '')) })
      const pidNow = pid
      toast(msg, '', undoId ? { duration: 9000, action: { label: tr('common.undo'), onClick: () => { undoBookReplace(undoId, pidNow, res.revision) } } } : {})
    }

    /** 撤销本次全书替换：恢复替换前自动快照。 */
    async function undoBookReplace(snapshotId, projectId, expectedRevision) {
      const pid = projectId || (S.data.project && S.data.project.id)
      if (!snapshotId || !pid) return
      try {
        if (!projectId || (S.data.project && S.data.project.id === pid)) {
          if (!(await flushSave())) { toast(tr('version.currentChangesNotSavedYet'), 'err'); return }
        }
        const body = typeof expectedRevision === 'number' ? { expectedRevision } : {}
        const r = await api(`/projects/${pid}/versions/${snapshotId}/restore`, { method: 'POST', body })
        if (!S.data.project || S.data.project.id !== pid) {
          toast(tr('bookSearch.undidBookWideReplacementSwitch'))
          return
        }
        try { releaseLiveRichChapterEditors() } catch { /* ignore */ }
        setOutlineData(r.chapters || S.data.outline)
        clearWordCountCache()
        markOutlineSynced()
        if (typeof r.revision === 'number') S.data.outlineRevision = r.revision
        S.data.versions = r.versions || S.data.versions
        S.transient.sel = null
        S.transient.preview = null
        setSaveState('saved')
        if (!S.ui.selectedChapterId || !findChapter(S.data.outline, S.ui.selectedChapterId)) {
          const flat = flatten(S.data.outline || [])
          S.ui.selectedChapterId = flat.length ? flat[0].node.id : null
        }
        render()
        toast(tr('bookSearch.undidBookWideReplacementRestored'))
      } catch (e) {
        const conflict = e && e.code === 'VERSION_RESTORE_CONFLICT'
        toast((conflict ? tr('version.undoCancelled') : tr('version.undoFailed')) + (e && e.message ? e.message : String(e)), conflict ? 'warn' : 'err')
      }
    }

    /** 打开全书搜索与替换（独立弹窗，不混入单章 ⌘F）。 */
    async function openBookSearch(initial) {
      if (!S.transient.ready || S.ui.view !== 'project' || !S.data.project) return
      if (modalStack.length) return
      let saved = true
      try { saved = await flushSave() } catch { saved = false }
      if (!saved) { try { toast(tr('bookSearch.currentChangesNotSavedYet'), 'err') } catch { /* ignore */ } return }
      if (!S.data.project) return
      const init = typeof initial === 'string' ? { query: initial } : (initial && typeof initial === 'object' ? initial : {})
      const state = {
        scopes: new Set(['body']),
        caseSensitive: false,
        wholeWord: false,
        loading: false,
        searched: false,
        dirty: true,
        error: '',
        page: 1,
        data: null,
        groups: [],
        items: [],
        selIdx: -1,
        seq: 0,
        replaceOpen: init.replace === true,
      }
      const searchInput = h('input', {
        class: 'wd-bs-input', type: 'text', spellcheck: 'false', autocomplete: 'off',
        placeholder: tr('bookSearch.searchWholeBookBodyOutline'),
        'aria-label': tr('bookSearch.bookWideSearchKeyword'),
      })
      searchInput.value = String(init.query || '')
      const replaceInput = h('input', {
        class: 'wd-bs-input wd-bs-replace-input', type: 'text', spellcheck: 'false', autocomplete: 'off',
        placeholder: tr('bookSearch.replaceLeaveEmptyDelete'),
        'aria-label': tr('rich.replace2'),
      })
      replaceInput.value = ''
      let debounce = null
      const resultsEl = h('div', { class: 'wd-bs-results' })
      const scopeBtns = {}
      const optCase = h('button', { class: 'wd-bs-chip', type: 'button', 'aria-pressed': 'false', title: tr('bookSearch.matchCase') }, tr('bookSearch.aaMatchCase'))
      const optWord = h('button', { class: 'wd-bs-chip', type: 'button', 'aria-pressed': 'false', title: tr('bookSearch.matchWholeEnglishWordsOnly') }, tr('bookSearch.abWholeWord'))
      const replaceToggle = h('button', { class: 'wd-bs-chip wd-bs-chip-replace', type: 'button', 'aria-pressed': 'false' }, tr('bookSearch.replace'))
      const replaceRow = h('div', { class: 'wd-bs-replacerow' },
        replaceInput,
        h('button', { class: 'wd-btn wd-btn-primary', type: 'button', onClick: () => { runPreview() } }, tr('bookSearch.previewReplacement')),
      )
      const previewBtn = replaceRow.querySelectorAll('button')[0]
      const scopeRow = h('div', { class: 'wd-bs-scopes' })
      for (const sc of BOOK_SEARCH_SCOPES) {
        const btn = h('button', {
          class: 'wd-bs-chip', type: 'button', 'aria-pressed': sc === 'body' ? 'true' : 'false',
          onClick: () => {
            if (state.scopes.has(sc)) {
              if (state.scopes.size <= 1) { try { toast(tr('bookSearch.keepAtLeastOneSearch'), 'warn') } catch { /* ignore */ } return }
              state.scopes.delete(sc)
            } else {
              state.scopes.add(sc)
            }
            paintControls()
            if (String(searchInput.value || '').trim()) { state.page = 1; runSearch(1) }
          },
        }, BOOK_SEARCH_SCOPE_LABELS[sc] || sc)
        scopeBtns[sc] = btn
        scopeRow.appendChild(btn)
      }
      const optRow = h('div', { class: 'wd-bs-opts' }, optCase, optWord, h('span', { class: 'wd-bs-opts-grow' }), replaceToggle)
      const replaceHint = h('div', { class: 'wd-bs-replacehint' }, tr('bookSearch.replacesBodyTextOnlyCitations'))

      const paintControls = () => {
        for (const sc of BOOK_SEARCH_SCOPES) {
          const btn = scopeBtns[sc]
          if (btn) {
            const on = state.scopes.has(sc)
            btn.classList.toggle('is-active', on)
            btn.setAttribute('aria-pressed', on ? 'true' : 'false')
          }
        }
        optCase.classList.toggle('is-active', state.caseSensitive)
        optCase.setAttribute('aria-pressed', state.caseSensitive ? 'true' : 'false')
        optWord.classList.toggle('is-active', state.wholeWord)
        optWord.setAttribute('aria-pressed', state.wholeWord ? 'true' : 'false')
        replaceToggle.classList.toggle('is-active', state.replaceOpen)
        replaceToggle.setAttribute('aria-pressed', state.replaceOpen ? 'true' : 'false')
        replaceRow.style.display = state.replaceOpen ? '' : 'none'
        replaceHint.style.display = state.replaceOpen ? '' : 'none'
        if (previewBtn) previewBtn.disabled = !String(searchInput.value || '').trim() || !state.scopes.has('body')
        paintResults()
      }
      const flattenItems = () => {
        const items = []
        for (const g of state.groups || []) for (const m of g.matches || []) items.push({ group: g, match: m })
        state.items = items
        if (state.selIdx >= items.length) state.selIdx = items.length - 1
      }
      const paintPager = (p) => {
        const totalPages = Number(p.totalPages) || 1
        if (totalPages <= 1) return null
        return h('div', { class: 'wd-bs-pager' },
          h('button', { class: 'wd-btn', type: 'button', disabled: p.page <= 1, onClick: () => runSearch(p.page - 1) }, tr('review.previousPage')),
          h('span', { class: 'wd-bs-pager-info' }, tr('bookSearch.pageOf', { page: (p.page), totalPages: (totalPages) })),
          h('button', { class: 'wd-btn', type: 'button', disabled: p.page >= totalPages, onClick: () => runSearch(p.page + 1) }, tr('review.nextPage')),
        )
      }
      const snippetNode = (m) => h('span', { class: 'wd-bs-snip' },
        h('span', null, m.before || ''), h('mark', { class: 'wd-bs-mark' }, m.matchText || ''), h('span', null, m.after || ''),
      )
      const pickItem = (it) => {
        if (!it) return
        const q = String(state.data && state.data.query || searchInput.value || '').trim()
        const opts = { caseSensitive: state.caseSensitive, wholeWord: state.wholeWord }
        closeModal(true)
        bookSearchGoHit(it.group, it.match, q, opts)
      }
      const paintResults = () => {
        resultsEl.innerHTML = ''
        const q = String(searchInput.value || '').trim()
        if (!q && !state.loading) {
          resultsEl.appendChild(h('div', { class: 'wd-bs-empty' }, tr('bookSearch.enterKeywordsSearchWholeBook')))
          return
        }
        if (state.loading) {
          resultsEl.appendChild(h('div', { class: 'wd-bs-status' }, tr('bookSearch.searchingWholeBook')))
          return
        }
        if (state.error) {
          resultsEl.appendChild(h('div', { class: 'wd-bs-error' }, tr('bookSearch.searchFailed', { error: (state.error) })))
          return
        }
        if (!state.searched || !state.data) return
        const d = state.data
        const summary = h('div', { class: 'wd-bs-status' },
          h('span', null, d.total ? tr('bookSearch.matches', { total: (d.total), v2: ((d.totalGroups ? tr('trash.acrossSectionsItems', { totalGroups: (d.totalGroups) }) : '')) }) : tr('bookSearch.noMatchesFound')),
          d.total && d.totalPages > 1 ? h('span', { class: 'wd-bs-pageinfo' }, tr('bookSearch.pageOf', { page: (d.page), totalPages: (d.totalPages) })) : null,
        )
        resultsEl.appendChild(summary)
        if (!d.total) {
          resultsEl.appendChild(h('div', { class: 'wd-bs-empty' }, tr('bookSearch.noMatches', { q: (q), v2: ((state.scopes.size < BOOK_SEARCH_SCOPES.length ? tr('bookSearch.trySelectingMoreSearchScopes') : '。')) })))
          return
        }
        let flatIdx = 0
        const list = h('div', { class: 'wd-bs-list', role: 'listbox', 'aria-label': tr('bookSearch.bookWideSearchResults') })
        for (const g of state.groups) {
          const label = g.scope === 'body' || g.scope === 'plan'
            ? (g.number ? g.number + ' · ' : '') + String(g.title || tr('quickJump.untitledSection'))
            : String(g.title || '')
          list.appendChild(h('div', { class: 'wd-bs-group' },
            h('span', { class: 'wd-bs-group-t' }, (g.scope !== 'body' ? h('span', { class: 'wd-bs-scope-tag' }, BOOK_SEARCH_SCOPE_LABELS[g.scope] || g.scope) : null), label),
            h('span', { class: 'wd-bs-group-n' }, tr('bookSearch.matches2', { n: (g.matchTotal || g.matches.length) })),
          ))
          for (const m of g.matches) {
            const idx = flatIdx++
            const row = h('button', {
              class: 'wd-bs-row' + (idx === state.selIdx ? ' on' : ''), type: 'button', role: 'option',
              'aria-selected': idx === state.selIdx ? 'true' : 'false', dataset: { bsIdx: String(idx) },
              onMouseenter: () => { if (state.selIdx !== idx) { state.selIdx = idx; paintSel() } },
              onClick: e => { if (e && e.preventDefault) e.preventDefault(); pickItem({ group: g, match: m }) },
            }, h('span', { class: 'wd-bs-ico', 'aria-hidden': 'true' }, ic(g.scope === 'body' ? 'search' : g.scope === 'plan' ? 'pen' : g.scope === 'notes' ? 'note' : 'book', 13)), h('span', { class: 'wd-bs-row-main' }, snippetNode(m)))
            list.appendChild(row)
          }
        }
        resultsEl.appendChild(list)
        const pager = paintPager(d)
        if (pager) resultsEl.appendChild(pager)
      }
      const paintSel = () => {
        const rows = resultsEl.querySelectorAll('.wd-bs-row')
        rows.forEach((r, i) => {
          const on = i === state.selIdx
          r.classList.toggle('on', on)
          r.setAttribute('aria-selected', on ? 'true' : 'false')
        })
        const cur = rows[state.selIdx]
        if (cur && typeof cur.scrollIntoView === 'function') { try { cur.scrollIntoView({ block: 'nearest' }) } catch { /* ignore */ } }
      }
      async function runSearch(page) {
        const q = String(searchInput.value || '').trim()
        if (!q) {
          state.seq++; state.loading = false; state.searched = false; state.data = null; state.groups = []; state.items = []; state.error = ''; state.dirty = false
          paintControls(); return
        }
        const seq = ++state.seq
        state.loading = true; state.error = ''; state.dirty = false
        if (page) state.page = page
        paintControls()
        try {
          const res = await api(`/projects/${S.data.project.id}/search`, {
            method: 'POST',
            body: {
              query: q, scopes: Array.from(state.scopes), caseSensitive: state.caseSensitive, wholeWord: state.wholeWord,
              page: state.page || 1, pageSize: 40,
            },
          })
          if (seq !== state.seq) return
          state.loading = false; state.searched = true; state.data = res || null
          state.groups = (res && res.groups) || []
          state.page = (res && res.page) || 1
          flattenItems()
          state.selIdx = state.items.length ? 0 : -1
          paintControls()
          if (state.items.length && state.selIdx === 0) { /* 首条默认高亮，输入框仍保留焦点 */ }
        } catch (e) {
          if (seq !== state.seq) return
          state.loading = false; state.error = e && e.message ? e.message : String(e)
          paintControls()
        }
      }
      const scheduleSearch = () => {
        state.dirty = true
        if (debounce) clearTimeout(debounce)
        debounce = setTimeout(() => { debounce = null; state.page = 1; runSearch(1) }, 180)
      }
      searchInput.addEventListener('input', () => {
        state.page = 1
        scheduleSearch()
        if (previewBtn) previewBtn.disabled = !String(searchInput.value || '').trim() || !state.scopes.has('body')
      })
      searchInput.addEventListener('keydown', e => {
        if (e.isComposing) return
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          if (!state.items.length) return
          e.preventDefault()
          const n = state.items.length
          state.selIdx = (state.selIdx + (e.key === 'ArrowDown' ? 1 : n - 1)) % n
          paintSel(); return
        }
        if (e.key === 'Enter') {
          e.preventDefault()
          if (debounce) { clearTimeout(debounce); debounce = null }
          const q = String(searchInput.value || '').trim()
          if (!q) return
          if (state.dirty || state.loading || !state.searched || !state.data || String(state.data.query || '') !== q) {
            state.page = 1; runSearch(1); return
          }
          const it = state.items[state.selIdx] || state.items[0]
          if (it) pickItem(it)
        }
      })
      optCase.addEventListener('click', () => {
        state.caseSensitive = !state.caseSensitive
        paintControls()
        if (String(searchInput.value || '').trim()) { state.page = 1; runSearch(1) }
      })
      optWord.addEventListener('click', () => {
        state.wholeWord = !state.wholeWord
        paintControls()
        if (String(searchInput.value || '').trim()) { state.page = 1; runSearch(1) }
      })
      replaceToggle.addEventListener('click', () => {
        state.replaceOpen = !state.replaceOpen
        if (state.replaceOpen) state.scopes.add('body')
        paintControls()
        if (state.replaceOpen) { try { replaceInput.focus({ preventScroll: true }) } catch { /* ignore */ } }
      })
      replaceInput.addEventListener('input', () => { paintControls() })
      replaceInput.addEventListener('keydown', e => {
        if (e.isComposing) return
        if (e.key === 'Enter') { e.preventDefault(); runPreview() }
      })
      async function runPreview() {
        const q = String(searchInput.value || '').trim()
        if (!q) { try { toast(tr('bookSearch.typeWhatFindFirst'), 'warn') } catch { /* ignore */ } return }
        if (!state.scopes.has('body')) { try { toast(tr('bookSearch.replacementAppliesBodyOnlyCheck'), 'warn') } catch { /* ignore */ } return }
        const replacement = String(replaceInput.value || '')
        const pid = S.data.project.id
        const specBase = { query: q, replacement, caseSensitive: state.caseSensitive, wholeWord: state.wholeWord }
        try {
          const pv = await api(`/projects/${pid}/search/replace/preview`, { method: 'POST', body: specBase })
          if (!pv || !pv.total) { try { toast(tr('bookSearch.noReplaceableContentFoundBody'), '') } catch { /* ignore */ } return }
          openBookReplacePreview(pid, pv, specBase)
        } catch (e) {
          try { toast(tr('bookSearch.failedGenerateReplacePreview', { v1: ((e && e.message ? e.message : String(e))) }), 'err') } catch { /* ignore */ }
        }
      }
      const content = h('div', { class: 'wd-bs' },
        h('div', { class: 'wd-bs-searchrow' }, ic('search', 15), searchInput),
        h('div', { class: 'wd-bs-controls' }, scopeRow, optRow),
        replaceRow,
        replaceHint,
        resultsEl,
      )
      showModal({
        title: tr('bookSearch.bookWideSearchReplace'),
        width: 760,
        content,
        onClose: () => { if (debounce) { clearTimeout(debounce); debounce = null } state.seq++ },
        footer: [
          h('div', { class: 'wd-modal-foot-left wd-bs-foot-hint' }, h('kbd', null, '↑↓'), tr('bookSearch.select'), h('kbd', null, 'Enter'), tr('bookSearch.locateSearch'), h('kbd', null, 'Esc'), tr('quickJump.close')),
          h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, tr('modal.gotIt')),
        ],
      })
      paintControls()
      setTimeout(() => { try { searchInput.focus({ preventScroll: true }); searchInput.select() } catch { /* ignore */ } }, 30)
      if (String(searchInput.value || '').trim()) { state.page = 1; runSearch(1) }
    }
