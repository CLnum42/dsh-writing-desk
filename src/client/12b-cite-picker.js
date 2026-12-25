    /* ───────────────────────── cite picker（正文输入 [[ 触发） ───────────────────────── */


    function closeCitePicker() {
      if (S.transient.pickerBlurTimer) { clearTimeout(S.transient.pickerBlurTimer); S.transient.pickerBlurTimer = null }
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
        h('span', null, p.query ? `搜索「${p.query}」` : '选择要引用的文献'),
        h('span', { class: 'grow' }),
        h('span', { class: 'wd-faint' }, '↑↓ 选择 · Enter 插入 · Esc 关闭'),
      ))
      S.transient.pickerEl.appendChild(h('div', { class: 'wd-cp-scope' },
        h('span', { class: 'wd-cp-scope-t' },
          info.limited
            ? `本节限定 ${info.limitedKeys.length} 篇文献`
            : `本节未限定 · 可用文献池全部 ${(S.data.refs || []).filter(r => r && r.status !== 'missing').length} 篇`,
          info.cited.size ? ` · 本章已引 ${info.cited.size} 篇` : ''),
        h('span', { class: 'grow' }),
        h('button', {
          class: 'wd-linkbtn wd-cp-scope-btn', type: 'button',
          title: '指定只让 AI 和引用选择器使用本节勾选的那几篇文献；不勾选则可用整个文献池',
          onMousedown: e => { e.preventDefault(); e.stopPropagation(); closeCitePicker(); try { openRefPickerModal(p.chapterId) } catch { /* ignore */ } },
        }, info.limited ? '调整本节限定…' : '限定本节文献…'),
      ))
      if (!p.items.length) {
        S.transient.pickerEl.appendChild(h('div', { class: 'wd-cp-empty' },
          S.data.refs.length
            ? (info.limited ? `本节限定的 ${info.limitedKeys.length} 篇里没有匹配的文献；可点上方「调整本节限定」` : '没有匹配的文献')
            : '项目文献池为空，请先到 ① 素材的「文献」里点「同步 Zotero 集合」'))
      } else {
        p.items.forEach((r, i) => {
          const authors = (r.creators || []).map(c => c.lastName || c.name || c.firstName || '').filter(Boolean).slice(0, 2).join(', ')
          S.transient.pickerEl.appendChild(h('div', {
            class: 'wd-cp-item' + (i === p.index ? ' on' : ''),
            role: 'option',
            onMousedown: e => { e.preventDefault(); pickCite(ta, r) },
          },
            h('div', { class: 't' }, r.title || r.key,
              info.cited.has(r.key) ? h('span', { class: 'wd-cp-tag is-cited', title: '本章正文已经引用了这篇文献' }, '已引') : null),
            h('div', { class: 's' }, `${authors || '佚名'} · ${r.date || 'n.d.'} · ${r.key}`),
          ))
        })
      }
      const rect = ta.getBoundingClientRect()
      const c = caretCoords(ta, ta.selectionStart)
      const w = S.transient.pickerEl.offsetWidth || 360
      const hgt = S.transient.pickerEl.offsetHeight || 220
      const left = Math.max(8, Math.min(rect.left + c.left, window.innerWidth - w - 8))
      let top = rect.top + c.top + c.height + 6
      if (top + hgt > window.innerHeight - 8) top = Math.max(8, rect.top + c.top - hgt - 6)
      S.transient.pickerEl.style.left = `${Math.round(left)}px`
      S.transient.pickerEl.style.top = `${Math.round(top)}px`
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
        // `@` 触发：前面必须是行首 / 空白 / 常见左括号引号（避免邮箱、代码里的 @ 误触发）
        const ma = /(^|[\s\u3000（(「『“"'‘《])@([^\s@\[\]{}，。；;、,.!?！？：:()（）“”"'‘’…—]{0,24})$/.exec(before)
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
      const keepIndex = S.transient.picker && S.transient.picker.query === query ? Math.min(S.transient.picker.index, Math.max(0, items.length - 1)) : 0
      S.transient.picker = { chapterId, tokenStart: pos - m[0].length, query, existing, items, index: keepIndex, scope }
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
        if (pool.length && keys.some(k => !pool.includes(k))) hit.node.refKeys = [...new Set([...pool, ...keys])]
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
      const chapterId = S.ui.selectedChapterId
      const hit = chapterId ? findChapter(S.data.outline, chapterId) : null
      const ta = draftTextareaOf(chapterId)
      if (!ta || !hit) { toast('先在大纲选择一个章节，并把光标放到这一节的正文里', 'warn'); return }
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
