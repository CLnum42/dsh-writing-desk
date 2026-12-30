/* ───────────────────────── 19zr：助手「来源」选择面板 ─────────────────────────
 * 来源只收研究笔记（分组与计数在 19zr1）：按所属文献 / 原文件折叠，组头整组全选，行内复选框即时保存。
 * 交互只保留「选 / 不选」：搜索（含笔记全文）、全选、只看已选、清空、组折叠 / 组全选。
 * 右栏（19zn）与浮层共用这里的行 / 分组渲染、串行保存队列和来源提示按钮。 */

    function assistantSourceCheckBox(on, mixed) {
      return h('span', {
        class: 'wd-aw-src-box' + (on ? ' is-on' : '') + (mixed ? ' is-mixed' : ''),
        'aria-hidden': 'true',
      }, on ? '✓' : (mixed ? '–' : ''))
    }

    /** 来源行（右栏与浮层共用）：整行可点，左边勾选框，右边标题 + 精简副行。 */
    function assistantSourceRowNode(c, on, onToggle) {
      const tags = []
      if (c.ocrNoise) tags.push(h('span', { class: 'wd-aw-qbadge is-ocr', title: tr('aiSrc.fromOCRTextMayContain2') }, 'OCR'))
      return h('button', {
        class: 'wd-aw-src-row' + (on ? ' is-on' : ''), type: 'button', role: 'checkbox',
        'aria-checked': on ? 'true' : 'false', dataset: { awSourceRow: c.key }, title: c.title,
        onClick: e => { if (e && e.stopPropagation) e.stopPropagation(); onToggle() },
      },
      assistantSourceCheckBox(on, false),
      h('span', { class: 'wd-aw-src-rowm' },
        h('span', { class: 'wd-aw-src-rowt' },
          c.color ? colorSwatch(c.color, 9) : null,
          h('span', { class: 'wd-aw-src-rowtitle' }, c.title),
          ...tags),
        c.sub ? h('span', { class: 'wd-aw-src-rows' }, c.sub) : null))
    }

    /** 一个所属文献 / 原文件分组：多条笔记可折叠、组头整组全选；单条笔记直接显示为一行。 */
    function assistantSourceGroupSectionNode(g, visible, selected, open, onToggleOpen, onToggleItems, opts = {}) {
      if (g.items.length <= 1) {
        const c = (visible && visible[0]) || g.items[0]
        if (!c) return null
        return h('section', { class: 'wd-aw-src-group is-single', dataset: { awSourceGroupSec: g.key, awSourceWork: g.key } },
          h('div', { class: 'wd-aw-src-rows-wrap' },
            assistantSourceRowNode(c, selected.has(c.key), () => onToggleItems([c], !selected.has(c.key)))))
      }
      const gSel = visible.filter(c => selected.has(c.key)).length
      const gOn = visible.length > 0 && gSel === visible.length
      const gMixed = gSel > 0 && gSel < visible.length
      const countText = gSel > 0 ? `${gSel}/${g.items.length}` : tr('aiSrc.items3', { n: (g.items.length) })
      const section = h('section', { class: 'wd-aw-src-group' + (open ? '' : ' is-collapsed'), dataset: { awSourceGroupSec: g.key, awSourceWork: g.key } },
        h('div', { class: 'wd-aw-src-ghead' },
          h('button', {
            class: 'wd-aw-src-gcheck', type: 'button', role: 'checkbox',
            'aria-checked': gMixed ? 'mixed' : (gOn ? 'true' : 'false'), disabled: !visible.length,
            dataset: { awSourceGroupCheck: g.key },
            title: gOn ? String(tr('aiSrc.deselectAllNotesGroup', { name: g.label })) : String(tr('aiSrc.selectAllNotesGroupVisible', { name: g.label, n: visible.length })),
            onClick: e => { if (e && e.stopPropagation) e.stopPropagation(); onToggleItems(visible, !gOn) },
          }, assistantSourceCheckBox(gOn, gMixed)),
          h('button', {
            class: 'wd-aw-src-gtoggle', type: 'button', 'aria-expanded': open ? 'true' : 'false',
            title: open ? String(tr('aiSrc.collapse', { name: g.label })) : String(tr('aiSrc.expand', { name: g.label })), dataset: { awSourceGroupToggle: g.key },
            onClick: onToggleOpen,
          },
          h('span', { class: 'wd-aw-src-chev' }, open ? '▾' : '▸'),
          h('span', { class: 'wd-aw-src-gname', title: g.label }, g.label),
          h('span', { class: 'wd-aw-src-gn' }, countText))))
      if (open) {
        if (!visible.length) section.appendChild(h('div', { class: 'wd-aw-src-empty' }, opts.emptyText || tr('aiSrc.nothingMatchesCurrentSearch')))
        else section.appendChild(h('div', { class: 'wd-aw-src-rows-wrap', role: 'group', 'aria-label': g.label },
          ...visible.map(c => assistantSourceRowNode(c, selected.has(c.key), () => onToggleItems([c], !selected.has(c.key))))))
      }
      return section
    }

    function assistantSourceLiveSession(session) {
      if (session && session.__draft) return typeof assistantV2DraftSession === 'function' ? assistantV2DraftSession() : null
      const ws = assistantV2State && assistantV2State.workspace
      const list = ws && Array.isArray(ws.sessions) ? ws.sessions : []
      const id = session && session.id != null ? String(session.id) : ''
      return (id && list.find(x => x && String(x.id) === id)) || session || null
    }

    /** 一次保存：把来源笔记加入或移出 scope；只写 kind=note（统一 role=search），bounded 固定 true。 */
    async function assistantSourceApplyToggle(session, items, wantOn) {
      const picks = (Array.isArray(items) ? items : []).filter(c => c && (c.kind || 'note') === 'note' && (c.id || c.sourceId))
      if (!picks.length) return false
      const s = assistantSourceLiveSession(session)
      if (!s || !s.id) return false
      if (assistantV2State.busy) {
        toast(assistantV2State.busy === 'scope' ? tr('aiSrc.savingPreviousSourceChangePlease') : tr('aiSrc.assistantIsBusyAdjustSources'), 'warn')
        return false
      }
      const sc = assistantScopeOfSession(s)
      let arr = sc.items.filter(it => it.kind === 'note').map(it => {
        const next = { kind: 'note', id: it.id, role: 'search' }
        if (it.loc) next.loc = it.loc
        return next
      })
      const keys = new Set(picks.map(c => 'note|' + String(c.id || c.sourceId)))
      const applyNext = (next, undoLabel) => (s.__draft
        ? Promise.resolve(typeof assistantV2DraftScopeCommit === 'function' ? assistantV2DraftScopeCommit(next) : false)
        : assistantScopePatch(s, next, { undoLabel }))
      let added = 0
      let skipped = 0
      if (wantOn) {
        const have = new Set(arr.map(it => it.kind + '|' + it.id))
        for (const c of picks) {
          const id = String(c.id || c.sourceId)
          const key = 'note|' + id
          if (have.has(key)) continue
          if (arr.length >= ASSISTANT_SCOPE_LIMIT) { skipped++; continue }
          arr.push({ kind: 'note', id, role: 'search' })
          have.add(key)
          added++
        }
        if (!added) {
          if (skipped) toast(tr('aiSrc.atMostSourcesExtraItems', { ASSISTANT_SCOPE_LIMIT: (ASSISTANT_SCOPE_LIMIT) }), 'warn')
          return false
        }
        const ok = await applyNext({ v: 1, bounded: true, items: arr }, tr('aiSrc.addSources', { added: (added) }))
        if (ok && skipped) toast(tr('aiSrc.atMostSourcesMoreWere', { ASSISTANT_SCOPE_LIMIT: (ASSISTANT_SCOPE_LIMIT), skipped: (skipped) }), 'warn')
        return ok
      }
      const before = arr.length
      arr = arr.filter(it => !keys.has('note|' + it.id))
      if (arr.length === before) return false
      return applyNext(arr.length ? { v: 1, bounded: true, items: arr } : null, tr('aiSrc.removeSources', { n: (before - arr.length) }))
    }

    /** 来源勾选串行队列：右栏和浮层共用，快速连续点选不会因为 busy 丢点击。 */
    function assistantSourceToggleItems(session, items, wantOn) {
      const ui = S.ui && S.ui.awStudio
      if (!ui) return assistantSourceApplyToggle(session, items, wantOn)
      const prev = ui.sourceQueue && typeof ui.sourceQueue.then === 'function' ? ui.sourceQueue : Promise.resolve()
      const run = prev.catch(() => {}).then(() => assistantSourceApplyToggle(session, items, wantOn))
      ui.sourceQueue = run.catch(() => {})
      return run
    }

    /** 输入框里的来源提示按钮（全屏与覆盖层共用）：0 个显示「选择来源」，N 个显示「N 个来源」；只计研究笔记。 */
    function assistantSourcePillNode(session, opts = {}) {
      const info = assistantSourceCount(session)
      const label = info.count ? String(tr('aiSrc.sources', { n: info.count })) : String(tr('aiSrc.selectSources'))
      const writingText = info.writing ? String(info.writing) : ''
      const locText = info.loc ? String(info.loc) : ''
      const bits = []
      if (info.count) {
        bits.push(String(tr('aiSrc.sourcesMyNotes', { n: info.count })), String(tr('aiSrc.readsSelectedSourcesOnly')))
        if (locText) bits.push(String(tr('aiSrc.excerpts', { loc: locText })))
      } else {
        bits.push(String(tr('aiSrc.noSourcesSelected')), writingText ? String(tr('aiSrc.writingContextOnly', { writing: writingText })) : String(tr('aiSrc.noScopeSetNotesNot')))
      }
      if (writingText && info.count) bits.push(String(tr('aiSrc.writingContextAutomaticallyIncludedNot', { writing: writingText })))
      if (info.atts) bits.push(String(tr('aiSrc.turnOnlyItemsNotCounted', { n: info.atts })))
      const title = String(tr('aiSrc.sourcesClickChooseAdjustSources', { bits: bits.join(' · ') }))
      return h('button', {
        class: 'wd-aw-scope-chip wd-aw-source-pill' + (info.count ? '' : ' is-empty') + (opts.className ? ' ' + opts.className : ''),
        type: 'button', title, 'aria-label': String(tr('aiSrc.sourcesClickChooseSources', { label })), 'aria-haspopup': 'dialog',
        dataset: { awScopeChip: '1', awSourcePill: '1' },
        onClick: e => assistantSourceOpen(session, { anchor: e && e.currentTarget }),
      },
      ic('bookOpen', 12),
      h('span', { class: 'wd-aw-source-pill-main' }, label),
      info.atts ? h('span', { class: 'wd-aw-source-pill-extra' }, tr('aiSrc.turnOnly3', { atts: (info.atts) })) : null,
      h('span', { class: 'wd-aw-source-pill-chev', 'aria-hidden': 'true' }, ic('down', 11)))
    }

    function assistantSourceClose() {
      if (typeof document === 'undefined' || !document.querySelectorAll) return
      const nodes = document.querySelectorAll('.wd-aw-sources')
      for (const el of nodes) {
        try { if (typeof el.__wdSourceOff === 'function') el.__wdSourceOff() } catch { /* ignore */ }
        try { el.remove() } catch { /* ignore */ }
      }
    }

    /** 打开「来源」选择面板：body 挂载轻量浮层，勾选即时保存到当前会话 scope。 */
    function assistantSourceOpen(session, opts = {}) {
      if (!session || !session.id || !S.data.project) { toast(tr('aiSrc.askQuestionStartNewChat'), 'warn'); return }
      if (typeof assistantPickerClose === 'function') assistantPickerClose()
      if (document.querySelector && document.querySelector('.wd-aw-sources')) {
        assistantSourceClose()
        if (opts.toggle !== false) return
      }
      const pid = S.data.project.id
      const sid = String(session.id)
      const anchor = opts.anchor || null
      const sideSheet = (anchor && typeof anchor.closest === 'function' && anchor.closest('.wd-aw-side'))
        || (!S.ui.assistantFull && document.querySelector ? document.querySelector('.wd-aw-side') : null)
      const inSide = !!sideSheet
      let qv = ''
      let onlySel = false
      let openSet = new Set()
      let closed = false
      let searchIn = null
      let bar = null
      let body = null
      let foot = null
      let el = null

      const isDraft = !!session.__draft
      const liveSession = () => {
        if (isDraft) return assistantV2State.freshDraft && typeof assistantV2DraftSession === 'function' ? assistantV2DraftSession() : null
        const ws = assistantV2State && assistantV2State.workspace
        const list = ws && Array.isArray(ws.sessions) ? ws.sessions : []
        return list.find(s => s && String(s.id) === sid) || null
      }
      function close() {
        if (closed) return
        closed = true
        try { if (typeof el.__wdSourceOff === 'function') el.__wdSourceOff() } catch { /* ignore */ }
        try { el.remove() } catch { /* ignore */ }
      }
      function computeState() {
        const s = liveSession()
        if (!s) { close(); return null }
        const info = assistantSourceCount(s)
        const sc = assistantScopeOfSession(s)
        const selected = new Set(sc.items.filter(it => it.kind === 'note').map(it => 'note|' + it.id))
        const allGroups = assistantSourceBuildGroups(s)
        const groups = allGroups.map(g => {
          let visible = assistantSourceGroupFiltered(g, qv)
          if (onlySel) visible = visible.filter(c => selected.has(c.key))
          return { ...g, visible }
        }).filter(g => (!qv && !onlySel) || g.visible.length)
        const visibleAll = groups.flatMap(g => g.visible)
        return { s, info, selected, groups, visibleAll, allItems: allGroups.flatMap(g => g.items) }
      }
      function enqueueToggle(items, wantOn) {
        const s = liveSession()
        if (!s) { close(); return }
        assistantSourceToggleItems(s, items, wantOn).catch(e => {
          if (!closed) toast(String(tr('aiSrc.failedSaveSources')) + ((e && e.message) || String(e)), 'err')
        })
      }
      function emptyTextFor(state) {
        if (qv) return tr('aiSrc.noMatchingSources')
        if (onlySel) return tr('aiSrc.noSourcesSelectedYetTurn')
        return tr('aiSrc.noNotesYetImportNotes')
      }
      function paint() {
        if (closed) return
        const state = computeState()
        if (!state) return
        const { info, selected, groups, visibleAll, allItems } = state
        const total = visibleAll.length
        const nSel = visibleAll.filter(c => selected.has(c.key)).length
        const allOn = !onlySel && total > 0 && nSel === total
        const allMixed = !onlySel && nSel > 0 && nSel < total
        const topLabel = qv ? String(tr('aiSrc.selectAllCurrentItems', { n: total })) : String(tr('aiSrc.selectAll'))
        const barNodes = [
          h('button', {
            class: 'wd-aw-src-all' + (allOn ? ' is-on' : '') + (allMixed ? ' is-mixed' : ''), type: 'button',
            role: 'checkbox', 'aria-checked': allMixed ? 'mixed' : (allOn ? 'true' : 'false'),
            disabled: !total || onlySel, dataset: { awSourceAll: '1' }, title: onlySel ? tr('aiSrc.cannotSelectAllWhileViewing') : (allOn ? tr('aiSrc.deselectAllCurrentList') : tr('aiSrc.selectAllSourcesCurrentList')),
            onClick: () => enqueueToggle(visibleAll, !allOn),
          }, assistantSourceCheckBox(allOn, allMixed), h('span', null, topLabel)),
          h('span', { class: 'wd-aw-src-sum', dataset: { awSourceSum: '1' } }, String(tr('aiSrc.sourcesSelected', { n: info.count }))),
          h('button', {
            class: 'wd-aw-src-act' + (onlySel ? ' is-on' : ''), type: 'button', dataset: { awSourceOnlySelected: '1' },
            title: onlySel ? tr('aiSrc.showAllSources') : tr('aiSrc.showOnlyCheckedSources'), onClick: () => { onlySel = !onlySel; paint() },
          }, tr('aiSrc.selectedOnly')),
        ]
        if (info.count) {
          barNodes.push(h('button', {
            class: 'wd-aw-src-act', type: 'button', dataset: { awSourceClear: '1' }, title: tr('aiSrc.clearSelectedSourcesRemoveFrom'),
            onClick: () => enqueueToggle(allItems, false),
          }, tr('lib.material.clear')))
        }
        bar.replaceChildren(...barNodes)

        const bodyNodes = []
        for (const g of groups) {
          const open = !!qv || openSet.has(g.key)
          const node = assistantSourceGroupSectionNode(g, g.visible, selected, open, () => {
            if (openSet.has(g.key)) openSet.delete(g.key); else openSet.add(g.key)
            paint()
          }, (items, wantOn) => enqueueToggle(items, wantOn), { emptyText: tr('aiSrc.nothingMatchesCurrentSearch') })
          if (node) bodyNodes.push(node)
        }
        if (!bodyNodes.length) bodyNodes.push(h('div', { class: 'wd-aw-src-empty is-all', dataset: { awSourceEmpty: 'all' } }, emptyTextFor(state)))
        body.replaceChildren(...bodyNodes)

        const footSum = info.count ? String(tr('aiSrc.sourcesSelected', { n: info.count })) : String(tr('aiSrc.noSourcesSelectedYet'))
        const footHint = info.count ? String(tr('aiSrc.readsCheckedSourcesOnlyBody', { writing: String((info.writingOn ? tr('ai.stateIncluded') : tr('awsp.isolated'))), web: String((info.webSearch ? tr('aiScope.on') : tr('aiScope.off'))) }))
          : (info.writing ? String(tr('aiSrc.noSourcesSelectedNotesNot', { writing: info.writing })) : String(tr('aiSrc.noSourcesSelectedNotesAre2')))
        foot.replaceChildren(
          h('span', { class: 'wd-aw-src-footsum', dataset: { awSourceFootSum: '1' } }, footSum),
          h('span', { class: 'wd-aw-src-foothint' }, footHint),
          h('button', {
            class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', dataset: { awSourceDone: '1' },
            title: String(tr('aiSrc.closeSourcePanelSelectedSources')), onClick: close,
          }, String(tr('aiSrc.done'))))
      }

      searchIn = h('input', {
        class: 'wd-input wd-aw-src-search', type: 'search', placeholder: tr('aiSrc.searchSourcesTitleTagsFull'),
        'aria-label': tr('aiSrc.searchSources'), dataset: { awSourceSearch: '1' },
        onInput: () => { qv = String(searchIn.value || '').trim().toLowerCase(); paint() },
      })
      bar = h('div', { class: 'wd-aw-src-bar', dataset: { awSourceBar: '1' } })
      body = h('div', { class: 'wd-aw-src-body', dataset: { awSourceBody: '1' } })
      foot = h('div', { class: 'wd-aw-src-foot', dataset: { awSourceFoot: '1' } })
      const overlayForm = typeof assistantDockSideOverlay === 'function' ? assistantDockSideOverlay() : false
      el = h('div', {
        class: 'wd-aw-sources' + (inSide ? ' is-in-side' + (overlayForm ? ' is-sheet-cover' : ' is-pane-cover') : ''),
        role: 'dialog', 'aria-modal': 'false', 'aria-label': tr('awsp.sourceFallback'),
        dataset: { awSources: '1', awSourceSession: sid, ...(inSide ? { awSourceInSide: '1' } : {}) },
      },
      h('div', { class: 'wd-aw-src-head' },
        h('div', { class: 'wd-aw-src-top' },
          h('span', { class: 'wd-aw-src-topt' }, tr('awsp.sourceFallback')),
          h('span', { class: 'wd-aw-src-tophint', title: tr('aiSrc.sourcesOnlyIncludeMyNotes') }, tr('aiSrc.onlyCheckedNotesAreRead')),
          h('button', {
            class: 'wd-aw-picker-x wd-aw-src-x', type: 'button', title: tr('modal.close'), 'aria-label': tr('modal.close'),
            dataset: { awSourceClose: '1' }, onClick: close,
          }, ic('close', 12))),
        searchIn),
      bar, body, foot)
      if (inSide) el.__wdSourceSheet = sideSheet

      function onKey(e) {
        if (closed) return
        if (e && e.key === 'Escape') {
          try { e.preventDefault(); e.stopPropagation() } catch { /* ignore */ }
          close()
        }
      }
      function onDown(e) {
        if (closed) return
        const t = e && e.target
        if (t && el && (t === el || (el.contains && el.contains(t)))) return
        if (t && typeof t.closest === 'function' && t.closest('[data-aw-source-pill],[data-aw-scope-add]')) return
        close()
      }
      function onResize() { if (!closed) assistantSourcePosition(el, opts.anchor) }

      el.__wdSourcePaint = () => { if (!closed) paint() }
      el.__wdSourceOff = () => {
        closed = true
        try { document.removeEventListener('keydown', onKey, true) } catch { /* ignore */ }
        try { document.removeEventListener('mousedown', onDown, true) } catch { /* ignore */ }
        try { window.removeEventListener('resize', onResize) } catch { /* ignore */ }
      }

      paint()
      document.body.appendChild(el)
      assistantSourceHydrateBodies((done, total) => { if (!closed && (done === total || done % 4 === 0)) paint() })
      assistantSourcePosition(el, opts.anchor)
      try { document.addEventListener('keydown', onKey, true) } catch { /* ignore */ }
      try { document.addEventListener('mousedown', onDown, true) } catch { /* ignore */ }
      try { window.addEventListener('resize', onResize) } catch { /* ignore */ }
      try { if (searchIn && typeof searchIn.focus === 'function') searchIn.focus() } catch { /* ignore */ }
      return el
    }

    /** 外部改了会话范围后，同步重画已打开的来源面板。 */
    function assistantSourceRepaint() {
      if (typeof document === 'undefined' || !document.querySelectorAll) return
      const nodes = document.querySelectorAll('.wd-aw-sources')
      for (const el of nodes) {
        try {
          if (String(el.className || '').indexOf('is-in-side') >= 0) assistantSourcePosition(el)
          if (typeof el.__wdSourcePaint === 'function') el.__wdSourcePaint()
        } catch { /* ignore */ }
      }
    }

    function assistantSourcePosition(el, anchor) {
      if (!el || !el.style) return
      if (String(el.className || '').indexOf('is-in-side') >= 0) {
        const sheet = (document.querySelector && document.querySelector('.wd-aw-side')) || el.__wdSourceSheet || null
        const r = sheet && typeof sheet.getBoundingClientRect === 'function' ? sheet.getBoundingClientRect() : null
        if (r && r.width > 0 && r.height > 0) {
          el.style.position = 'fixed'
          el.style.left = Math.round(r.left) + 'px'
          el.style.top = Math.round(r.top) + 'px'
          el.style.width = Math.round(r.width) + 'px'
          el.style.height = Math.round(r.height) + 'px'
          el.style.maxWidth = 'none'
          el.style.maxHeight = 'none'
          el.style.zIndex = String(WD_Z.aiInner)
          return
        }
      }
      if (typeof assistantPickerPosition === 'function') { assistantPickerPosition(el, anchor); return }
      el.style.position = 'fixed'
      el.style.left = '24px'
      el.style.top = '72px'
      el.style.zIndex = String(WD_Z.aiInner)
    }