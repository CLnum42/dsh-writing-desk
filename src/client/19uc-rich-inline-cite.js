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
      try { if (st.onScroll) { window.removeEventListener('scroll', st.onScroll, true); window.removeEventListener('resize', st.onScroll) } } catch { /* ignore */ }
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
        // @：前面必须是行首 / 空白 / 常见左括号引号，避免邮箱、代码里的 @ 误触发
        m = /(^|[\s\u3000（(「『“"'‘《])@([^\s@\[\]{}，。；;、,.!?！？：:()（）“”"'‘’…—]{0,24})$/.exec(before)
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

    /** 把候选浮层摆到光标下方（放不下就翻到上方），左右夹在视口内。 */
    function positionRichInlineCite() {
      const st = S.transient.inlineCiteState
      if (!st || !st.pop) return
      let coords = null
      try { coords = st.handle.view.coordsAtPos(Math.min(st.token.end, st.handle.view.state.doc.content.size)) } catch { coords = null }
      if (!coords) return
      const w = st.pop.offsetWidth || 360
      const hgt = st.pop.offsetHeight || 240
      const vw = window.innerWidth || 1024
      const vh = window.innerHeight || 768
      let left = Math.max(8, Math.min(coords.left, vw - w - 8))
      let top = coords.bottom + 6
      if (top + hgt > vh - 8) top = Math.max(8, coords.top - hgt - 6)
      st.pop.style.left = Math.round(left) + 'px'
      st.pop.style.top = Math.round(top) + 'px'
    }

    function renderRichInlineCite() {
      const st = S.transient.inlineCiteState
      if (!st || !st.pop) return
      const items = st.items || []
      const info = st.scope || (st.scope = citePickerScopeInfo(st.chapterId))
      if (st.index >= items.length) st.index = Math.max(0, items.length - 1)
      st.pop.innerHTML = ''
      const head = st.token.query
        ? `引用：${st.token.query}`
        : (st.token.mode === 'at' ? '选择要引用的文献（继续输入作者 / 年份可筛选）' : '继续输入筛选文献，或直接选一篇')
      st.pop.appendChild(h('div', { class: 'wd-rich-cite-head wd-inline-cite-head' },
        h('span', null, head),
        st.token.existing.length ? h('span', { class: 'wd-faint' }, ` · 追加到已有 ${st.token.existing.length} 篇`) : null,
      ))
      st.pop.appendChild(h('div', { class: 'wd-rich-cite-scope wd-cp-scope' },
        h('span', { class: 'wd-cp-scope-t' },
          info.limited
            ? `本节限定 ${info.limitedKeys.length} 篇文献`
            : `本节未限定 · 可用文献池全部 ${(S.data.refs || []).filter(r => r && r.status !== 'missing').length} 篇`,
          info.cited.size ? ` · 本章已引 ${info.cited.size} 篇` : ''),
        h('span', { class: 'grow' }),
        h('button', {
          class: 'wd-linkbtn wd-cp-scope-btn', type: 'button',
          title: '指定只让 AI 和引用选择器使用本节勾选的那几篇文献；不勾选则可用整个文献池',
          onMousedown: e => {
            e.preventDefault(); e.stopPropagation()
            const cid = st.chapterId
            closeRichInlineCitePop(st.handle)
            try { openRefPickerModal(cid) } catch { /* ignore */ }
          },
        }, info.limited ? '调整本节限定…' : '限定本节文献…'),
      ))
      if (!items.length) {
        const emptyRefs = !Array.isArray(S.data.refs) || !S.data.refs.length
        const emptyText = emptyRefs
          ? '项目文献池为空：先到 ① 素材的「文献」里同步 Zotero'
          : (info.limited ? `本节限定的 ${info.limitedKeys.length} 篇里没有匹配的文献；可点上方「调整本节限定」` : '没有匹配的文献')
        st.pop.appendChild(h('div', { class: 'wd-rich-cite-empty' }, emptyText))
      } else {
        const list = h('div', { class: 'wd-inline-cite-list', role: 'listbox', 'aria-label': '文献候选' })
        items.forEach((r, i) => {
          const authors = (r.creators || []).map(c => c.lastName || c.name || c.firstName || '').filter(Boolean).slice(0, 2).join(', ')
          const sub = [authors || '佚名', r.date || 'n.d.', r.publication || '', r.key || ''].filter(Boolean).join(' · ')
          list.appendChild(h('button', {
            type: 'button', role: 'option', 'aria-selected': String(i === st.index),
            class: 'wd-rich-cite-item' + (i === st.index ? ' on' : ''),
            dataset: { citeKey: String(r.key || '') },
            onMousedown: e => { e.preventDefault(); commitRichInlineCite(r) },
            onMouseenter: () => { if (st.index !== i) { st.index = i; renderRichInlineCite() } },
          },
            h('span', { class: 't' }, r.title || r.key || '未命名文献',
              info.cited.has(r.key) ? h('span', { class: 'wd-cp-tag is-cited', title: '本章正文已经引用了这篇文献' }, '已引') : null),
            h('span', { class: 's' }, sub),
          ))
        })
        st.pop.appendChild(list)
      }
      st.pop.appendChild(h('div', { class: 'wd-inline-cite-hint' },
        h('kbd', null, '↑↓'), ' 选择 · ',
        h('kbd', null, 'Enter'), ' 插入引用 · ',
        h('kbd', null, 'Esc'), ' 取消',
      ))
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
      if (!keyStr) { toast('插入引用失败', 'err'); return }
      const hit = findChapter(S.data.outline || [], st.chapterId)
      const node = hit && hit.node
      if (node) {
        const pool = Array.isArray(node.refKeys) ? node.refKeys : []
        const add = keys.filter(k => !pool.includes(k))
        if (pool.length && add.length) node.refKeys = [...pool, ...add]
      }
      try { scheduleSave() } catch { /* ignore */ }
      { try { refreshRichCitationsInDom() } catch { /* ignore */ } }
      try { handle.focus() } catch { /* ignore */ }
      {
        const label = String(ref.shortTitle || ref.title || ref.key || '').slice(0, 36)
        toast(keys.length > 1 ? `已插入引用（共 ${keys.length} 篇）：${label}` : `已插入引用：${label}`)
      }
    }

    function openOrUpdateRichInlineCite(handle, chapter, token, sig) {
      let st = S.transient.inlineCiteState && S.transient.inlineCiteState.handle === handle ? S.transient.inlineCiteState : null
      if (!st) {
        closeRichInlineCitePop()
        const pop = h('div', { class: 'wd-inline-cite', role: 'dialog', 'aria-label': '插入文献引用' })
        st = S.transient.inlineCiteState = {
          handle, chapterId: chapter && chapter.id || (S.ui.selectedChapterId || ''), pop,
          token, sig, items: [], index: 0, onOutside: null, onKey: null, onScroll: null,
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
          closeRichInlineCitePop(handle)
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
        try { window.addEventListener('scroll', st.onScroll, true); window.addEventListener('resize', st.onScroll) } catch { /* ignore */ }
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