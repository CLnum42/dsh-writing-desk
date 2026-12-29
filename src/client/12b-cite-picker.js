    /* ───────────────────────── cite picker（正文输入 [[ 触发） ───────────────────────── */


    function closeCitePicker() {
      if (S.transient.pickerBlurTimer) { clearTimeout(S.transient.pickerBlurTimer); S.transient.pickerBlurTimer = null }
      const p = S.transient.picker
      if (p) {
        try { if (p.onScroll) window.removeEventListener('scroll', p.onScroll, true) } catch { /* ignore */ }
        try { if (p.onResize) window.removeEventListener('resize', p.onResize) } catch { /* ignore */ }
      }
      if (S.transient.pickerEl) { S.transient.pickerEl.remove(); S.transient.pickerEl = null }
      S.transient.picker = null
    }

    /** 引用选择器的本章范围信息：是否限定了本节可引文献（chapter.refKeys）、本章正文已引哪些文献。 */
    function citePickerScopeInfo(chapterId) {
      const hit = chapterId ? findChapter(S.data.outline || [], chapterId) : null
      const node = hit ? hit.node : null
      const limitedKeys = node && Array.isArray(node.refKeys) ? node.refKeys.map(String).filter(Boolean) : []
      return { chapterId: chapterId || '', node: node || null, limitedKeys, limited: limitedKeys.length > 0, cited: node ? citedKeysOf(node) : new Set() }
    }

    function pickerMatches(query, scope) {
      const q = String(query || '').trim().toLowerCase()
      const info = scope || citePickerScopeInfo(S.ui.selectedChapterId)
      const limit = info.limited ? new Set(info.limitedKeys) : null
      const list = S.data.refs.filter(r => {
        if (!r || r.status === 'missing') return false
        if (limit && !limit.has(r.key)) return false
        if (!q) return true
        const authors = (r.creators || []).map(c => `${c.lastName || ''} ${c.firstName || ''} ${c.name || ''}`).join(' ')
        return `${r.title || ''} ${authors} ${r.date || ''} ${r.key} ${r.publication || ''}`.toLowerCase().includes(q)
      })
      // 本章已引的排在前面（稳定排序，其余保持文献池顺序）
      const ranked = list.map((r, i) => ({ r, i, cited: info.cited.has(r.key) ? 0 : 1 }))
      ranked.sort((a, b) => a.cited - b.cited || a.i - b.i)
      return ranked.slice(0, 12).map(x => x.r)
    }

    /** Pixel offset of the caret inside a textarea, measured with a hidden mirror element. */
    function caretCoords(ta, pos) {
      const cs = getComputedStyle(ta)
      const mirror = document.createElement('div')
      const props = ['boxSizing', 'width', 'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'lineHeight', 'letterSpacing', 'textTransform', 'wordSpacing', 'tabSize', 'textIndent', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth']
      for (const k of props) mirror.style[k] = cs[k]
      mirror.style.position = 'fixed'
      mirror.style.left = '-99999px'
      mirror.style.top = '0'
      mirror.style.visibility = 'hidden'
      mirror.style.whiteSpace = 'pre-wrap'
      mirror.style.wordBreak = 'break-word'
      mirror.style.overflowWrap = 'break-word'
      mirror.style.height = 'auto'
      mirror.style.overflow = 'hidden'
      mirror.textContent = ta.value.slice(0, pos)
      const marker = document.createElement('span')
      marker.textContent = '\u200b'
      mirror.appendChild(marker)
      document.body.appendChild(mirror)
      const out = { left: marker.offsetLeft, top: marker.offsetTop, height: parseFloat(cs.lineHeight) || marker.offsetHeight || 20 }
      mirror.remove()
      return out
    }

    function drawCitePicker(ta) {
      const p = S.transient.picker
      if (!p || !ta) return
      if (!S.transient.pickerEl) {
        S.transient.pickerEl = h('div', { class: 'wd-citepicker', role: 'listbox' })
        document.body.appendChild(S.transient.pickerEl)
      }
      S.transient.pickerEl.innerHTML = ''
      const info = citePickerScopeInfo(p.chapterId)
      p.scope = info
      S.transient.pickerEl.appendChild(h('div', { class: 'wd-cp-head' },
        h('span', null, (p.query ? tr('editor.searchQueryParen', { q: p.query }) : tr('editor.chooseReferenceCite'))),
        h('span', { class: 'grow' }),
        h('span', { class: 'wd-faint' }, tr('editor.selectEnterInsertEscClose')),
      ))
      S.transient.pickerEl.appendChild(h('div', { class: 'wd-cp-scope' },
        h('span', { class: 'wd-cp-scope-t' },
          (info.limited ? tr('editor.secLimitedCount', { n: info.limitedKeys.length }) : tr('editor.secUnlimitedPoolCount', { n: (S.data.refs || []).filter(r => r && r.status !== 'missing').length })),
          (info.cited.size ? tr('editor.secAlreadyCitedSuffix', { n: info.cited.size }) : '')),
        h('span', { class: 'grow' }),
        h('button', {
          class: 'wd-linkbtn wd-cp-scope-btn', type: 'button',
          title: tr('editor.restrictAICitationPickerReferences'),
          onMousedown: e => { e.preventDefault(); e.stopPropagation(); closeCitePicker(); try { openRefPickerModal(p.chapterId) } catch { /* ignore */ } },
        }, info.limited ? tr('editor.adjustReferences') : tr('editor.limitReferences')),
      ))
      if (!p.items.length) {
        S.transient.pickerEl.appendChild(h('div', { class: 'wd-cp-empty' },
          (S.data.refs.length ? ((info.limited ? tr('editor.noMatchInLimitedRef', { n: info.limitedKeys.length }) : tr('lib.material.noMatchingReferences'))) : (tr('editor.referencePoolIsEmptyGo')))))
      } else {
        p.items.forEach((r, i) => {
          const authors = (r.creators || []).map(c => c.lastName || c.name || c.firstName || '').filter(Boolean).slice(0, 2).join(', ')
          S.transient.pickerEl.appendChild(h('div', {
            class: 'wd-cp-item' + (i === p.index ? ' on' : ''),
            role: 'option',
            onMousedown: e => { e.preventDefault(); pickCite(ta, r) },
          },
            h('div', { class: 't' }, r.title || r.key,
              info.cited.has(r.key) ? h('span', { class: 'wd-cp-tag is-cited', title: tr('lib.material.alreadyCitedHere') }, tr('lib.material.cited')) : null),
            h('div', { class: 's' }, `${authors || tr('lib.material.anon')} · ${r.date || 'n.d.'} · ${r.key}`),
          ))
        })
      }
      positionCitePicker(ta)
      if (S.transient.picker !== p) return
      if (!p.wired) {
        p.wired = true
        // 页面或编辑面滚动 / 缩放时只把选择器跟着光标挪，不关闭（写长文时光标自动滚动很常见）
        p.onScroll = e => {
          if (S.transient.picker !== p) return
          const el = S.transient.pickerEl
          if (e && e.target && el && el.contains(e.target)) return
          positionCitePicker(p.ta)
        }
        p.onResize = () => { if (S.transient.picker === p) positionCitePicker(p.ta) }
        try { window.addEventListener('scroll', p.onScroll, true); window.addEventListener('resize', p.onResize) } catch { /* ignore */ }
      }
    }

    /** 把纯文本选择器贴到光标下方（放不下翻上方）；编辑面已滚出视口才关闭。 */
    function positionCitePicker(ta) {
      const p = S.transient.picker
      const el = S.transient.pickerEl
      if (!p || !el) return
      const input = ta || p.ta
      if (!input || typeof input.getBoundingClientRect !== 'function') return
      const rect = input.getBoundingClientRect()
      const vh = window.innerHeight || 768
      if (rect.bottom < -4 || rect.top > vh + 4) { closeCitePicker(); return }
      const c = caretCoords(input, input.selectionStart || 0)
      const w = el.offsetWidth || 360
      const hgt = el.offsetHeight || 220
      const vw = window.innerWidth || 1024
      const left = Math.max(8, Math.min(rect.left + c.left, vw - w - 8))
      let top = rect.top + c.top + c.height + 6
      if (top + hgt > vh - 8) top = Math.max(8, rect.top + c.top - hgt - 6)
      el.style.left = `${Math.round(left)}px`
      el.style.top = `${Math.round(top)}px`
    }

    /** Re-evaluate the unclosed [[ token before the caret: open, update or close the picker. */
    function updateCitePicker(ta) {
      // 正文连续视图里每节一个编辑面：优先认这个编辑面自己的章节，其次才是当前选中章节
      const chapterId = (ta && ta.dataset && ta.dataset.chapterId) || S.ui.selectedChapterId
      if (!ta || !chapterId || !S.data.project) { closeCitePicker(); return }
      if (ta.selectionStart !== ta.selectionEnd) { closeCitePicker(); return }
      const pos = ta.selectionStart
      const before = ta.value.slice(0, pos)
      let m = /\[\[([^\[\]\n]*)$/.exec(before)
      let atMode = false
      if (!m) {
        // `@` 触发：行首 / 空白 / 标点（含中文句读、引号、括号）均可，只排除紧跟在英文邮箱字符后的 @
        const ma = /(^|[^A-Za-z0-9._%+\-@])@([^\s@\[\]{}，。；;、,.!?！？：:()（）“”"'‘’…—]{0,24})$/.exec(before)
        if (ma) { m = ['@' + ma[2], ma[2]]; atMode = true }
      }
      if (!m) { closeCitePicker(); return }
      const raw = m[1]
      const hasPrefix = !atMode && /^cite:/i.test(raw)
      const body = hasPrefix ? raw.slice(5) : raw
      const parts = body.split(/[,，;；]/)
      const query = parts[parts.length - 1].trim()
      // Keys already typed after `cite:` are kept; the new pick is appended to them.
      const existing = hasPrefix ? parts.slice(0, -1).map(s => s.trim()).filter(Boolean) : []
      const scope = citePickerScopeInfo(chapterId)
      const items = pickerMatches(query, scope)
      const prev = S.transient.picker
      const keepIndex = prev && prev.query === query ? Math.min(prev.index, Math.max(0, items.length - 1)) : 0
      // 复用同一个对象：滚动 / 缩放监听只需装一次，关闭时统一摘掉
      const p = prev || { wired: false, onScroll: null, onResize: null }
      p.chapterId = chapterId
      p.tokenStart = pos - m[0].length
      p.query = query
      p.existing = existing
      p.items = items
      p.index = keepIndex
      p.scope = scope
      p.ta = ta
      S.transient.picker = p
      drawCitePicker(ta)
    }

    function pickCite(ta, ref) {
      const p = S.transient.picker
      if (!p || !ref) return
      const keys = [...new Set([...p.existing, ref.key])]
      const marker = `[[cite:${keys.join(',')}]]`
      const pos = ta.selectionStart
      const next = ta.value.slice(0, p.tokenStart) + marker + ta.value.slice(pos)
      const hit = findChapter(S.data.outline, p.chapterId)
      if (hit) {
        hit.node.draft = next
        const pool = Array.isArray(hit.node.refKeys) ? hit.node.refKeys : []
        const existing = expandCitationKeys(pool)
        if (pool.length && keys.some(k => !existing.includes(k))) hit.node.refKeys = expandCitationKeys([...pool, ...keys])
        scheduleSave()
      }
      ta.value = next
      const caret = p.tokenStart + marker.length
      closeCitePicker()
      ta.focus()
      ta.setSelectionRange(caret, caret)
      S.transient.caret = { chapterId: p.chapterId, start: caret, end: caret }
      refreshDraftMeta()
      refreshPaperMirror(p.chapterId)
    }

    /** Keyboard handling while the picker is open; returns true when the key was consumed. */
    function citePickerKey(e, ta) {
      const p = S.transient.picker
      if (!p) return false
      if (e.key === 'Escape' && !e.isComposing) { e.preventDefault(); closeCitePicker(); return true }
      const n = p.items.length
      if (e.key === 'ArrowDown') { e.preventDefault(); if (n) { p.index = (p.index + 1) % n; drawCitePicker(ta) } return true }
      if (e.key === 'ArrowUp') { e.preventDefault(); if (n) { p.index = (p.index - 1 + n) % n; drawCitePicker(ta) } return true }
      if ((e.key === 'Enter' || e.key === 'Tab') && !e.isComposing) {
        if (!n) return false
        e.preventDefault()
        pickCite(ta, p.items[Math.min(p.index, n - 1)])
        return true
      }
      return false
    }

    function blurCitePicker() {
      if (S.transient.pickerBlurTimer) clearTimeout(S.transient.pickerBlurTimer)
      S.transient.pickerBlurTimer = setTimeout(closeCitePicker, 150)
    }

    /** ⌘K：在正文光标处插入「[[」并立即唤起文献选择器（有选区时替换选区）。 */
    function openCitePickerAtCaret() {
      if (!S.data.project) return
      // ③ 章节 / ④ 全稿用富文本编辑器（没有 textarea）：优先找当前聚焦的富文本编辑器，在其光标处插入 `[[` 触发文献候选
      let richEntry = null
      try {
        if (typeof activeRichBodyEntry === 'function') richEntry = activeRichBodyEntry()
        if (!richEntry) {
          const ae = document.activeElement
          for (const en of Array.from(S.transient.richChapterEditors && S.transient.richChapterEditors.values ? S.transient.richChapterEditors.values() : [])) {
            const dom = en && en.handle && en.handle.view && en.handle.view.dom
            if (dom && (en.handle.view.hasFocus && en.handle.view.hasFocus() || dom.contains(ae))) { richEntry = en; break }
          }
        }
      } catch { richEntry = null }
      if (richEntry && richEntry.handle && richEntry.handle.view) {
        const view = richEntry.handle.view
        try {
          const sel = view.state.selection
          view.dispatch(view.state.tr.insertText('[[', sel.from, sel.to).scrollIntoView())
          view.focus()
          try { scheduleSave() } catch { /* ignore */ }
          try { syncRichInlineCite(richEntry.handle, richEntry.chapter || null) } catch { /* ignore */ }
          return
        } catch { /* 富文本插入失败时继续走纯文本兜底 */ }
      }
      const chapterId = (richEntry && richEntry.chapter && richEntry.chapter.id) || S.ui.selectedChapterId
      const hit = chapterId ? findChapter(S.data.outline, chapterId) : null
      const ta = draftTextareaOf(chapterId)
      if (!ta || !hit) { toast(tr('editor.placeCursorBodyFirstThen'), 'warn'); return }
      const start = typeof ta.selectionStart === 'number' ? ta.selectionStart : ta.value.length
      const end = typeof ta.selectionEnd === 'number' ? ta.selectionEnd : start
      const next = ta.value.slice(0, start) + '[[' + ta.value.slice(end)
      ta.value = next
      hit.node.draft = next
      scheduleSave()
      const caret = start + 2
      ta.focus()
      ta.setSelectionRange(caret, caret)
      S.transient.caret = { chapterId, start: caret, end: caret }
      S.transient.sel = null
      refreshDraftMeta()
      refreshPaperMirror(chapterId)
      updateReviseBtn()
      updateCitePicker(ta)
    }
