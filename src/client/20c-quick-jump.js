/* ───────────────────────── 快速跳转（⌘K / ⌥⌘K）：轻量命令面板 ─────────────────────────
     *
     * 从任意段一键跳到 章节 / 笔记 / 文献：输入即筛（空格分词，全部命中），↑↓ 选择，Enter 跳转，Esc 关闭。
     *   · 章节 → 选中并切到 ③ 章节（含子节的章整块聚焦）
     *   · 笔记 → 切到 ① 素材 · 笔记 并打开该条详情
     *   · 文献 → 切到 ① 素材 · 资料 并打开该条详情
     * ⌘K 在 DSH 宿主里被「搜索会话」占用时用 ⌥⌘K；两种按键都走这里（插入文献引用改用 ⇧⌘K 或正文 [[）。
     */

    let qiSeq = 0

    function quickJumpEntries(query) {
      const out = []
      const raw = String(query || '').trim()
      const tokens = raw ? raw.toLowerCase().split(/\s+/).filter(Boolean) : []
      const matchScore = (hay, titleHay) => {
        if (!tokens.length) return 0
        for (const t of tokens) if (hay.indexOf(t) < 0) return -1
        return titleHay.indexOf(tokens[0]) === 0 ? 0 : titleHay.indexOf(tokens[0]) >= 0 ? 1 : 2
      }
      const pushGroup = (kind, rows, limit) => {
        const scored = []
        rows.forEach((r, i) => {
          const sc = matchScore(r.hay.toLowerCase(), r.title.toLowerCase())
          if (sc >= 0) scored.push({ r, sc, i })
        })
        scored.sort((a, b) => a.sc - b.sc || a.i - b.i)
        scored.slice(0, limit).forEach(x => out.push(x.r))
      }
      // 章节
      let nums = null
      try { if (typeof numberingOf === 'function') nums = numberingOf(S.data.outline || []) } catch { /* ignore */ }
      const chapterRows = flatten(S.data.outline || []).map(x => {
        const n = x.node
        const title = String(n.title || '（未命名章节）')
        const num = nums && nums.get && nums.get(n.id) ? String(nums.get(n.id).number || '') : ''
        const kids = n.children && n.children.length ? ` · 含 ${n.children.length} 个子节` : ''
        return { kind: 'chapter', id: n.id, icon: 'pen', kindLabel: '章节', title, sub: `章节${num ? ' ' + num : ''}${kids}`, hay: (num + ' ' + title + ' ' + (n.draft || '').slice(0, 80)) }
      })
      pushGroup('chapter', chapterRows, tokens.length ? 8 : 99)
      // 笔记（写作者的笔记，不含 Zotero 原始批注）
      const notes = typeof authorNotes === 'function' ? authorNotes() : (S.data.notes || [])
      const noteRows = notes.map(n => {
        let plain = ''
        try { plain = typeof notePlainText === 'function' ? notePlainText(noteText(n)) : noteText(n) } catch { plain = '' }
        plain = String(plain || '').replace(/\s+/g, ' ').trim()
        const title = String(n.title || '').trim() || (plain ? plain.slice(0, 36) : '（无标题笔记）')
        const label = typeof noteKindLabel === 'function' ? noteKindLabel(n) : '笔记'
        return { kind: 'note', id: n.id, icon: 'note', kindLabel: '笔记', title, sub: label + (plain && plain !== title ? ' · ' + plain.slice(0, 48) : ''), hay: (title + ' ' + plain) }
      })
      pushGroup('note', noteRows, tokens.length ? 8 : 8)
      // 文献（Zotero 资料池）
      const refRows = (S.data.refs || []).map(r => {
        const title = String(r.title || r.shortTitle || r.key || '').trim() || '（无题文献）'
        const authors = typeof refAuthorsLine === 'function' ? refAuthorsLine(r) : ''
        return { kind: 'ref', id: r.key, icon: 'book', kindLabel: '文献', title, sub: [authors, r.publication || ''].filter(Boolean).join(' · '), hay: (title + ' ' + (r.shortTitle || '') + ' ' + authors + ' ' + (r.publication || '') + ' ' + (r.abstract || '')).slice(0, 600) }
      })
      pushGroup('ref', refRows, tokens.length ? 8 : 8)
      return out
    }

    function quickJumpGoChapter(id) {
      if (typeof expandAncestors === 'function') expandAncestors(id)
      S.ui.selectedChapterId = id
      S.transient.peek = null
      S.transient.sel = null
      S.transient.preview = S.transient.preview && S.transient.preview.streaming ? S.transient.preview : null
      if (currentSeg() !== 'draft') setSeg('draft')
      else if (typeof refreshChapterView === 'function') refreshChapterView()
      setTimeout(() => { try { if (typeof focusSelectedChapter === 'function') focusSelectedChapter() } catch { /* ignore */ } }, 30)
    }

    async function quickJumpGoNote(id) {
      S.ui.libTab = 'notes'
      S.ui.noteFilter = ''
      if (currentSeg() !== 'inbox') setSeg('inbox')
      if (typeof openLibDetail === 'function') await openLibDetail('note', id)
    }

    async function quickJumpGoRef(key) {
      S.ui.libTab = 'refs'
      if (currentSeg() !== 'inbox') setSeg('inbox')
      if (typeof openLibDetail === 'function') await openLibDetail('ref', key)
    }

    function quickJumpPick(it) {
      closeModal(true)
      if (!it) return
      if (it.kind === 'chapter') quickJumpGoChapter(it.id)
      else if (it.kind === 'note') quickJumpGoNote(it.id)
      else if (it.kind === 'ref') quickJumpGoRef(it.id)
    }

    /** 打开快速跳转面板；已在其它弹窗里时不再叠加（与其余弹窗共用模态栈）。 */
    function openQuickJump(initialQuery) {
      if (!S.transient.ready || S.ui.view !== 'project' || !S.data.project) return
      if (modalStack.length) return
      const seq = ++qiSeq
      const state = { items: [], idx: 0, rows: [] }
      const input = h('input', {
        class: 'wd-qj-input', type: 'text', spellcheck: 'false', autocomplete: 'off',
        placeholder: '跳到章节、笔记或文献…', 'aria-label': '快速跳转：搜索章节、笔记或文献',
      })
      if (initialQuery) input.value = String(initialQuery)
      const listEl = h('div', { class: 'wd-qj-list', role: 'listbox', 'aria-label': '跳转结果' })
      const hint = h('div', { class: 'wd-qj-hint' },
        h('span', null, h('kbd', null, '↑↓'), ' 选择'),
        h('span', null, h('kbd', null, 'Enter'), ' 跳转'),
        h('span', null, h('kbd', null, 'Esc'), ' 关闭'),
      )
      const paintSel = () => {
        state.rows.forEach((r, i) => { if (r && r.classList) r.classList.toggle('on', i === state.idx) })
        const cur = state.rows[state.idx]
        if (cur && typeof cur.scrollIntoView === 'function') { try { cur.scrollIntoView({ block: 'nearest' }) } catch { /* ignore */ } }
      }
      const paintList = () => {
        if (seq !== qiSeq) return
        state.items = quickJumpEntries(input.value)
        if (state.idx >= state.items.length) state.idx = Math.max(0, state.items.length - 1)
        state.rows = []
        listEl.innerHTML = ''
        if (!state.items.length) {
          listEl.appendChild(h('div', { class: 'wd-qj-empty' }, String(input.value || '').trim() ? '没有匹配的章节、笔记或文献' : '还没有可跳转的内容'))
          return
        }
        state.items.forEach((it, i) => {
          const row = h('button', {
            class: 'wd-qj-row' + (i === state.idx ? ' on' : ''), type: 'button', role: 'option', 'aria-selected': String(i === state.idx),
            dataset: { qjKind: it.kind, qjId: String(it.id) },
            onMouseenter: () => { if (state.idx !== i) { state.idx = i; paintSel() } },
            onClick: e => { e.preventDefault(); e.stopPropagation(); quickJumpPick(it) },
          },
            h('span', { class: 'wd-qj-ico', 'aria-hidden': 'true' }, ic(it.icon || 'search', 13)),
            h('span', { class: 'wd-qj-main' },
              h('span', { class: 'wd-qj-title' }, it.title),
              it.sub ? h('span', { class: 'wd-qj-sub' }, it.sub) : null,
            ),
            h('span', { class: 'wd-qj-kind' }, it.kindLabel),
          )
          state.rows.push(row)
          listEl.appendChild(row)
        })
        if (seq === qiSeq) setTimeout(() => { if (seq === qiSeq && state.rows[state.idx] && state.rows[state.idx].classList) state.rows[state.idx].classList.add('on') }, 0)
      }
      input.addEventListener('input', () => { state.idx = 0; paintList() })
      input.addEventListener('keydown', e => {
        if (e.isComposing) return
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault()
          if (!state.items.length) return
          const n = state.items.length
          state.idx = (state.idx + (e.key === 'ArrowDown' ? 1 : n - 1)) % n
          paintSel()
          return
        }
        if (e.key === 'Enter') {
          e.preventDefault()
          const it = state.items[state.idx]
          if (it) quickJumpPick(it)
        }
      })
      const overlay = showModal({
        title: '快速跳转',
        width: 540,
        onClose: () => { if (qiSeq === seq) qiSeq++ },
        content: h('div', { class: 'wd-qj' }, input, listEl, hint),
      })
      paintList()
      setTimeout(() => { if (seq === qiSeq) { try { input.focus({ preventScroll: true }); input.select() } catch { /* ignore */ } } }, 30)
      return overlay
    }