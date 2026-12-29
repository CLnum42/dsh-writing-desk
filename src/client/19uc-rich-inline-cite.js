/* ───────────────────────── 行内触发插入文献引用：正文里打 `[[` 或 `@` ─────────────────────────
     *
     * 富文本章节 / 全文编辑器里，在段落文字中敲 `[[` 或 `@` 会紧跟光标弹出文献候选：
     *   · 继续输入即筛选（标题 / 作者 / 年份 / 期刊 / key；`[[` 下可写 `[[cite:KEY1, 查询` 追加到已有引用）
     *   · ↑↓ 选择，Enter / Tab 插入，Esc 取消（保留已敲的字）；鼠标点选同样插入
     *   · 插入时删掉整段触发串（`[[查询` 或 `@查询`），在原位换成结构化 citation 节点，光标落到引用之后
     * 纯文本域编辑面里的 `[[` 由 12b-cite-picker.js 负责（`@` 也走那边）。
     */


    /** 关闭行内引用候选（不传 handle 则无条件关闭）。 */
    function closeRichInlineCitePop(handle) {
      const st = S.transient.inlineCiteState
      if (!st) return
      if (handle && st.handle !== handle) return
      S.transient.inlineCiteState = null
      try { if (st.pop && st.pop.parentNode) st.pop.parentNode.removeChild(st.pop) } catch { /* ignore */ }
      try { document.removeEventListener('mousedown', st.onOutside, true) } catch { /* ignore */ }
      try { document.removeEventListener('keydown', st.onKey, true) } catch { /* ignore */ }
      try { if (st.scrollRaf) { if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(st.scrollRaf); else clearTimeout(st.scrollRaf); st.scrollRaf = 0 } } catch { /* ignore */ }
      try { if (st.onScroll) window.removeEventListener('scroll', st.onScroll, true) } catch { /* ignore */ }
      try { if (st.onResize) window.removeEventListener('resize', st.onResize) } catch { /* ignore */ }
    }

    /** 失焦时延后一拍再确认：输入法组合、光标自动滚动等瞬态失焦不应把刚打开的候选关掉。 */
    function blurRichInlineCite(handle) {
      if (!handle) return
      setTimeout(() => {
        const st = S.transient.inlineCiteState
        if (!st || st.handle !== handle) return
        const ae = document.activeElement
        if (ae && st.pop && (ae === st.pop || st.pop.contains(ae))) return
        try { if (ae && handle.view && handle.view.dom && handle.view.dom.contains(ae)) return } catch { /* ignore */ }
        if (ae && ae !== document.body && ae !== document.documentElement) { closeRichInlineCitePop(handle); return }
        let focused = true
        try { focused = typeof document.hasFocus === 'function' ? document.hasFocus() : true } catch { focused = true }
        if (!focused) closeRichInlineCitePop(handle)
      }, 0)
    }

    /** 匹配文献池（标题 / 作者 / 年份 / 期刊 / key / 摘要），标题命中优先；本章已引优先、本节限定内生效。最多 8 条。 */
    function richInlineCiteMatches(query, scope) {
      const q = String(query || '').trim().toLowerCase()
      const info = scope || citePickerScopeInfo('')
      const limit = info.limited ? new Set(info.limitedKeys) : null
      const refs = Array.isArray(S.data.refs) ? S.data.refs.filter(r => r && r.status !== 'missing' && (!limit || limit.has(r.key))) : []
      const ordered = query === undefined || query === null ? refs : refs
      if (!q) {
        return [...ordered].sort((a, b) => (info.cited.has(a.key) ? 0 : 1) - (info.cited.has(b.key) ? 0 : 1)).slice(0, 8)
      }
      const scored = []
      for (const r of refs) {
        const authors = (r.creators || []).map(c => `${c.lastName || ''} ${c.firstName || ''} ${c.name || ''}`).join(' ')
        const title = String(r.title || '')
        const titleLow = title.toLowerCase()
        const authorLow = authors.toLowerCase()
        const all = `${title} ${r.shortTitle || ''} ${authors} ${r.date || ''} ${r.publication || ''} ${r.abstract || ''} ${r.key || ''}`.toLowerCase()
        if (!all.includes(q)) continue
        const sc = titleLow.startsWith(q) ? 0 : titleLow.includes(q) ? 1 : authorLow.includes(q) ? 2 : 3
        const citedPenalty = info.cited.has(r.key) ? 0 : 1
        scored.push({ r, sc, citedPenalty })
      }
      scored.sort((a, b) => a.citedPenalty - b.citedPenalty || a.sc - b.sc)
      return scored.slice(0, 8).map(x => x.r)
    }

    /** 从编辑器当前选区往前看：是否正处在一个未收尾的 `[[查询` 或 `@查询` 里。 */
    function detectInlineCiteToken(view) {
      const state = view && view.state
      if (!state || !state.selection || !state.selection.empty) return null
      const sel = state.selection
      const $from = sel.$from
      const parent = $from.parent
      if (!parent || !parent.isTextblock || parent.type.name === 'code_block') return null
      const offset = $from.parentOffset
      if (offset <= 0) return null
      const before = parent.textBetween(Math.max(0, offset - 96), offset, '\n', ' ')
      let mode = 'bracket'
      let raw = ''
      let m = /\[\[([^\[\]\n]*)$/.exec(before)
      if (m) raw = m[1]
      else {
        // @：前面是行首 / 空白 / 标点（含中文句读、引号、括号）都触发；只排除紧跟在英文邮箱字符后的 @，避免误触邮箱
        m = /(^|[^A-Za-z0-9._%+\-@])@([^\s@\[\]{}，。；;、,.!?！？：:()（）“”"'‘’…—]{0,24})$/.exec(before)
        if (!m) return null
        mode = 'at'
        raw = m[2]
        m = ['@' + raw]
      }
      const tokenLen = m[0].length
      const startInBlock = offset - tokenLen
      const existing = []
      let query = ''
      if (mode === 'bracket') {
        const hasPrefix = /^cite:/i.test(raw)
        const body = hasPrefix ? raw.slice(5) : raw
        const parts = body.split(/[,，;；]/)
        query = String(parts[parts.length - 1] || '').trim()
        if (hasPrefix) for (const p of parts.slice(0, -1)) { const k = String(p || '').trim(); if (k && !existing.includes(k)) existing.push(k) }
      } else {
        query = raw.trim()
      }
      return {
        mode, tokenLen, text: m[0], query, existing,
        start: $from.start() + startInBlock,
        end: $from.start() + offset,
      }
    }

    /** 把候选浮层摆到光标下方（放不下就翻到上方），左右夹在视口内；光标已滚出视口则收起。 */
    function positionRichInlineCite() {
      const st = S.transient.inlineCiteState
      if (!st || !st.pop) return null
      let coords = null
      try { coords = st.handle.view.coordsAtPos(Math.min(st.token.end, st.handle.view.state.doc.content.size)) } catch { coords = null }
      if (!coords) return null
      const vw = window.innerWidth || 1024
      const vh = window.innerHeight || 768
      if (coords.bottom < -4 || coords.top > vh + 4) { closeRichInlineCitePop(st.handle); return null }
      const w = st.pop.offsetWidth || 360
      const hgt = st.pop.offsetHeight || 240
      let left = Math.max(8, Math.min(coords.left, vw - w - 8))
      let top = coords.bottom + 6
      if (top + hgt > vh - 8) top = Math.max(8, coords.top - hgt - 6)
      st.pop.style.left = Math.round(left) + 'px'
      st.pop.style.top = Math.round(top) + 'px'
      return coords
    }

    /** 编辑器或窗口滚动 / 缩放时只把浮层跟着光标挪，不关闭（打字时浏览器自动滚动光标很常见）。 */
    function scheduleRichInlineCitePosition(st) {
      if (!st || !st.pop || S.transient.inlineCiteState !== st) return
      if (st.scrollRaf) return
      const run = () => {
        st.scrollRaf = 0
        if (S.transient.inlineCiteState !== st || !st.pop) return
        positionRichInlineCite()
      }
      try {
        st.scrollRaf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(run) : setTimeout(run, 16)
      } catch { run() }
    }

    function renderRichInlineCite() {
      const st = S.transient.inlineCiteState
      if (!st || !st.pop) return
      const items = st.items || []
      const info = st.scope || (st.scope = citePickerScopeInfo(st.chapterId))
      if (st.index >= items.length) st.index = Math.max(0, items.length - 1)
      const keepScroll = st.pop.scrollTop || 0
      st.pop.innerHTML = ''
      const head = st.token.query
        ? tr('editor.inlineCiteQueryLabel', { q: st.token.query })
        : (st.token.mode === 'at' ? tr('rich.chooseReferenceCiteKeepTyping') : tr('rich.keepTypingFilterReferencesPick'))
      st.pop.appendChild(h('div', { class: 'wd-rich-cite-head wd-inline-cite-head' },
        h('span', null, head),
        st.token.existing.length ? h('span', { class: 'wd-faint' }, tr('editor.inlineCiteAppendSuffix', { n: st.token.existing.length })) : null,
      ))
      st.pop.appendChild(h('div', { class: 'wd-rich-cite-scope wd-cp-scope' },
        h('span', { class: 'wd-cp-scope-t' },
          (info.limited ? tr('editor.secLimitedCount', { n: info.limitedKeys.length }) : tr('editor.secUnlimitedPoolCount', { n: (S.data.refs || []).filter(r => r && r.status !== 'missing').length })),
          (info.cited.size ? tr('editor.secAlreadyCitedSuffix', { n: info.cited.size }) : '')),
        h('span', { class: 'grow' }),
        h('button', {
          class: 'wd-linkbtn wd-cp-scope-btn', type: 'button',
          title: tr('editor.restrictAICitationPickerReferences'),
          onMousedown: e => {
            e.preventDefault(); e.stopPropagation()
            const cid = st.chapterId
            closeRichInlineCitePop(st.handle)
            try { openRefPickerModal(cid) } catch { /* ignore */ }
          },
        }, info.limited ? tr('editor.adjustReferences') : tr('editor.limitReferences')),
      ))
      if (!items.length) {
        const emptyRefs = !Array.isArray(S.data.refs) || !S.data.refs.length
        const emptyText = emptyRefs
          ? tr('rich.projectReferencePoolIsEmpty')
          : (info.limited ? tr('editor.noMatchInLimitedRef', { n: info.limitedKeys.length }) : tr('lib.material.noMatchingReferences'))
        st.pop.appendChild(h('div', { class: 'wd-rich-cite-empty' }, emptyText))
      } else {
        const list = h('div', { class: 'wd-inline-cite-list', role: 'listbox', 'aria-label': tr('rich.referenceSuggestions') })
        items.forEach((r, i) => {
          const authors = (r.creators || []).map(c => c.lastName || c.name || c.firstName || '').filter(Boolean).slice(0, 2).join(', ')
          const sub = [authors || tr('lib.material.anon'), r.date || 'n.d.', r.publication || '', r.key || ''].filter(Boolean).join(' · ')
          list.appendChild(h('button', {
            type: 'button', role: 'option', 'aria-selected': String(i === st.index),
            class: 'wd-rich-cite-item' + (i === st.index ? ' on' : ''),
            dataset: { citeKey: String(r.key || '') },
            onMousedown: e => { e.preventDefault(); commitRichInlineCite(r) },
            onMouseenter: () => { if (st.index !== i) { st.index = i; renderRichInlineCite() } },
          },
            h('span', { class: 't' }, r.title || r.key || tr('lib.material.untitledReference'),
              info.cited.has(r.key) ? h('span', { class: 'wd-cp-tag is-cited', title: tr('lib.material.alreadyCitedHere') }, tr('lib.material.cited')) : null),
            h('span', { class: 's' }, sub),
          ))
        })
        st.pop.appendChild(list)
      }
      st.pop.appendChild(h('div', { class: 'wd-inline-cite-hint' },
        h('kbd', null, '↑↓'), tr('rich.select'),
        h('kbd', null, 'Enter'), tr('rich.insertCitation'),
        h('kbd', null, 'Esc'), tr('rich.cancel'),
      ))
      st.pop.scrollTop = keepScroll
      // 方向键 / 鼠标经过重绘后，让当前高亮项留在浮层可见区内（不滚动外层页面）
      try {
        const on = st.pop.querySelector('.wd-rich-cite-item.on')
        if (on) {
          const top = on.offsetTop || 0
          const bottom = top + (on.offsetHeight || 0)
          const viewTop = st.pop.scrollTop || 0
          const viewH = st.pop.clientHeight || 0
          if (top < viewTop) st.pop.scrollTop = top
          else if (bottom > viewTop + viewH) st.pop.scrollTop = bottom - viewH
        }
      } catch { /* ignore */ }
      positionRichInlineCite()
    }

    function commitRichInlineCite(ref) {
      const st = S.transient.inlineCiteState
      if (!st || !ref || !ref.key) return
      const handle = st.handle
      const view = handle && handle.view
      if (!view) { closeRichInlineCitePop(); return }
      const token = detectInlineCiteToken(view) || st.token
      const keys = [...new Set([...(token.existing || []), String(ref.key)])]
      const keyStr = replaceRichEditorRangeWithCitation(handle, token.start, token.end, keys)
      closeRichInlineCitePop(handle)
      if (!keyStr) { toast(tr('board.failedInsertCitation'), 'err'); return }
      const hit = findChapter(S.data.outline || [], st.chapterId)
      const node = hit && hit.node
      if (node) {
        const pool = Array.isArray(node.refKeys) ? node.refKeys : []
        const existing = expandCitationKeys(pool)
        const add = keys.filter(k => !existing.includes(k))
        if (pool.length && add.length) node.refKeys = expandCitationKeys([...pool, ...add])
      }
      try { scheduleSave() } catch { /* ignore */ }
      { try { refreshRichCitationsInDom() } catch { /* ignore */ } }
      try { handle.focus() } catch { /* ignore */ }
      {
        const label = String(ref.shortTitle || ref.title || ref.key || '').slice(0, 36)
        toast(keys.length > 1 ? tr('editor.insertedCiteMultiToast', { n: keys.length, label }) : tr('editor.insertedCiteOneToast', { label }))
      }
    }

    function openOrUpdateRichInlineCite(handle, chapter, token, sig) {
      let st = S.transient.inlineCiteState && S.transient.inlineCiteState.handle === handle ? S.transient.inlineCiteState : null
      if (!st) {
        closeRichInlineCitePop()
        const pop = h('div', { class: 'wd-inline-cite', role: 'dialog', 'aria-label': tr('editor.insertCitation') })
        st = S.transient.inlineCiteState = {
          handle, chapterId: chapter && chapter.id || (S.ui.selectedChapterId || ''), pop,
          token, sig, items: [], index: 0, onOutside: null, onKey: null, onScroll: null, onResize: null, scrollRaf: 0,
        }
        st.onOutside = e => {
          if (!S.transient.inlineCiteState || S.transient.inlineCiteState !== st) return
          const t = e.target
          if (t && st.pop && (t === st.pop || st.pop.contains(t))) return
          // 点在编辑器里：等这次点击/选区更新后由 sync 决定是否重新打开
          closeRichInlineCitePop(handle)
        }
        st.onScroll = e => {
          if (!S.transient.inlineCiteState || S.transient.inlineCiteState !== st) return
          if (e && e.target && st.pop && st.pop.contains(e.target)) return
          scheduleRichInlineCitePosition(st)
        }
        st.onResize = () => {
          if (!S.transient.inlineCiteState || S.transient.inlineCiteState !== st) return
          scheduleRichInlineCitePosition(st)
        }
        st.onKey = e => {
          if (!S.transient.inlineCiteState || S.transient.inlineCiteState !== st) return
          if (e.isComposing || e.keyCode === 229) return
          const n = st.items.length
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault(); e.stopPropagation()
            if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation()
            if (!n) return
            st.index = (st.index + (e.key === 'ArrowDown' ? 1 : n - 1)) % n
            renderRichInlineCite()
            return
          }
          if ((e.key === 'Enter' || e.key === 'Tab') && !e.isComposing) {
            if (!n) return
            e.preventDefault(); e.stopPropagation()
            if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation()
            commitRichInlineCite(st.items[Math.min(st.index, n - 1)])
            return
          }
          if (e.key === 'Escape') {
            e.preventDefault(); e.stopPropagation()
            if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation()
            // 记住这次「已取消」的触发位置：不删已敲的字，但原地继续打字时不再反复弹出
            const keep = { handle, dismissed: { start: token.start } }
            closeRichInlineCitePop(handle)
            S.transient.inlineCiteDismissed = keep
          }
        }
        try { document.body.appendChild(pop) } catch { /* ignore */ }
        document.addEventListener('mousedown', st.onOutside, true)
        document.addEventListener('keydown', st.onKey, true)
        try { window.addEventListener('scroll', st.onScroll, true); window.addEventListener('resize', st.onResize) } catch { /* ignore */ }
      }
      st.token = token
      st.sig = sig
      st.chapterId = chapter && chapter.id || st.chapterId
      st.scope = citePickerScopeInfo(st.chapterId)
      const prevQuery = st.lastQuery
      st.lastQuery = token.query
      st.items = richInlineCiteMatches(token.query, st.scope)
      if (prevQuery !== token.query) st.index = 0
      renderRichInlineCite()
    }

    /** Esc 取消后的记忆：同一位置（start 相同）继续打字不再自动弹出，直到触发串被删或光标移走。 */

    /** 文档 / 选区变化后调用：判断是否处于 `[[` 或 `@` 触发串里，开、更新或关掉候选浮层。 */
    function syncRichInlineCite(handle, chapter) {
      if (!handle || !handle.view || typeof document === 'undefined') return
      if (S.ui.view !== 'project' || !S.data.project) { closeRichInlineCitePop(handle); return }
      const view = handle.view
      if (view.composing) return
      let focused = false
      try { focused = view.hasFocus ? view.hasFocus() : (document.activeElement === view.dom) } catch { focused = false }
      if (!focused) { closeRichInlineCitePop(handle); return }
      const token = detectInlineCiteToken(view)
      if (!token) {
        if (S.transient.inlineCiteDismissed && S.transient.inlineCiteDismissed.handle === handle) S.transient.inlineCiteDismissed = null
        closeRichInlineCitePop(handle)
        return
      }
      if (S.transient.inlineCiteDismissed && S.transient.inlineCiteDismissed.handle === handle) {
        if (S.transient.inlineCiteDismissed.dismissed && S.transient.inlineCiteDismissed.dismissed.start === token.start) return
        S.transient.inlineCiteDismissed = null
      }
      // 正在编辑已有引用卡片 / 其它文献选择弹层时不抢焦点
      if (document.querySelector && document.querySelector('.wd-rich-cite-pop:not(.wd-inline-cite)')) { closeRichInlineCitePop(handle); return }
      const sig = `${token.mode}|${token.start}|${token.end}|${token.text}`
      const cur = S.transient.inlineCiteState && S.transient.inlineCiteState.handle === handle ? S.transient.inlineCiteState : null
      if (cur && cur.sig === sig && cur.pop) return
      openOrUpdateRichInlineCite(handle, chapter, token, sig)
    }