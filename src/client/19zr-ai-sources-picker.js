/* ───────────────────────── 19zr：助手「来源」面板的共享零件 ─────────────────────────
 * 来源只收研究笔记（分组与计数在 19zr1）：按所属文献 / 原文件折叠，组头整组全选，行内复选框即时保存。
 * 全屏右栏与侧栏来源页共用 19zn 的同一套面板（assistantStudioLedger），本文件只留行 / 分组渲染、
 * 串行保存队列、来源提示按钮与打开入口：全屏展开并聚焦右栏来源列表，侧栏切到右栏内部「来源」页。 */

    function assistantSourceCheckBox(on, mixed) {
      return h('span', {
        class: 'wd-aw-src-box' + (on ? ' is-on' : '') + (mixed ? ' is-mixed' : ''),
        'aria-hidden': 'true',
      }, on ? '✓' : (mixed ? '–' : ''))
    }

    /** 来源行（全屏右栏与侧栏来源页共用）：整行可点，左边勾选框，右边标题 + 精简副行。 */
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

    /** 组内笔记列表：独立成体，折叠时整体高度过渡（grid 0fr ↔ 1fr），收起后再移除节点。 */
    function assistantSourceGroupBodyNode(g, visible, selected, onToggleItems, opts = {}) {
      const wrap = h('div', { class: 'wd-aw-src-rows-wrap', role: 'group', 'aria-label': g.label })
      if (!visible.length) wrap.appendChild(h('div', { class: 'wd-aw-src-empty' }, opts.emptyText || tr('aiSrc.nothingMatchesCurrentSearch')))
      else for (const c of visible) wrap.appendChild(assistantSourceRowNode(c, selected.has(c.key), () => onToggleItems([c], !selected.has(c.key))))
      return h('div', { class: 'wd-aw-src-gbody' }, wrap)
    }

    /** 一个所属文献 / 原文件分组：多条笔记可折叠、组头整组全选；单条笔记直接显示为一行。
     *  折叠 / 展开只切本组 DOM 的类名（不重绘整个列表），让箭头旋转与内容高度平滑过渡；展开态由调用方记账。 */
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
      const forcedOpen = !!opts.forcedOpen
      const toggleTitle = isOpen => isOpen ? String(tr('aiSrc.collapse', { name: g.label })) : String(tr('aiSrc.expand', { name: g.label }))
      let isOpen = !!open
      let bodyNode = isOpen ? assistantSourceGroupBodyNode(g, visible, selected, onToggleItems, opts) : null
      let leavingBody = null
      let leavingTimer = 0
      const clearLeaving = () => {
        if (leavingTimer) { try { clearTimeout(leavingTimer) } catch { /* ignore */ } leavingTimer = 0 }
        if (leavingBody) { try { leavingBody.remove() } catch { /* ignore */ } leavingBody = null }
      }
      const toggleBtn = h('button', {
        class: 'wd-aw-src-gtoggle', type: 'button', 'aria-expanded': isOpen ? 'true' : 'false',
        'aria-disabled': forcedOpen ? 'true' : null,
        title: toggleTitle(isOpen), dataset: { awSourceGroupToggle: g.key },
        onClick: e => {
          if (e && e.stopPropagation) e.stopPropagation()
          if (forcedOpen) return
          isOpen = !isOpen
          section.classList.toggle('is-open', isOpen)
          section.classList.toggle('is-collapsed', !isOpen)
          toggleBtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false')
          toggleBtn.title = toggleTitle(isOpen)
          if (isOpen) {
            clearLeaving()
            if (!bodyNode) {
              bodyNode = assistantSourceGroupBodyNode(g, visible, selected, onToggleItems, opts)
              bodyNode.classList.add('is-enter')
              section.appendChild(bodyNode)
              try { void bodyNode.offsetHeight } catch { /* ignore */ }
              bodyNode.classList.remove('is-enter')
            }
          } else if (bodyNode) {
            clearLeaving()
            const b = bodyNode
            bodyNode = null
            leavingBody = b
            b.classList.add('is-leave')
            let done = false
            const finish = () => {
              if (done) return
              done = true
              if (leavingTimer) { try { clearTimeout(leavingTimer) } catch { /* ignore */ } leavingTimer = 0 }
              if (leavingBody === b) leavingBody = null
              try { b.remove() } catch { /* ignore */ }
            }
            try { b.addEventListener('transitionend', ev => { if (ev && (ev.propertyName === 'grid-template-rows' || !ev.propertyName)) finish() }) } catch { /* ignore */ }
            try { leavingTimer = setTimeout(finish, 240) } catch { finish() }
          }
          if (typeof onToggleOpen === 'function') onToggleOpen(isOpen)
        },
      },
      h('span', { class: 'wd-aw-src-chev', 'aria-hidden': 'true' }, ic('right', 12)),
      h('span', { class: 'wd-aw-src-gname', title: g.label }, g.label),
      h('span', { class: 'wd-aw-src-gn' + (gOn ? ' is-on' : (gSel > 0 ? ' is-partial' : '')) }, countText))
      const section = h('section', { class: 'wd-aw-src-group' + (isOpen ? ' is-open' : ' is-collapsed'), dataset: { awSourceGroupSec: g.key, awSourceWork: g.key } },
        h('div', { class: 'wd-aw-src-ghead' },
          h('button', {
            class: 'wd-aw-src-gcheck', type: 'button', role: 'checkbox',
            'aria-checked': gMixed ? 'mixed' : (gOn ? 'true' : 'false'), disabled: !visible.length,
            dataset: { awSourceGroupCheck: g.key },
            title: gOn ? String(tr('aiSrc.deselectAllNotesGroup', { name: g.label })) : String(tr('aiSrc.selectAllNotesGroupVisible', { name: g.label, n: visible.length })),
            onClick: e => { if (e && e.stopPropagation) e.stopPropagation(); onToggleItems(visible, !gOn) },
          }, assistantSourceCheckBox(gOn, gMixed)),
          toggleBtn))
      if (isOpen) section.appendChild(bodyNode)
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

    /** 来源勾选串行队列：全屏右栏与侧栏来源页共用，快速连续点选不会因为 busy 丢点击。 */
    function assistantSourceToggleItems(session, items, wantOn) {
      const ui = S.ui && S.ui.awStudio
      if (!ui) return assistantSourceApplyToggle(session, items, wantOn)
      const prev = ui.sourceQueue && typeof ui.sourceQueue.then === 'function' ? ui.sourceQueue : Promise.resolve()
      const run = prev.catch(() => {}).then(() => assistantSourceApplyToggle(session, items, wantOn))
      ui.sourceQueue = run.catch(() => {})
      return run
    }

    /** 输入框里的来源提示按钮（全屏与侧栏共用）：0 个显示「选择来源」，N 个显示「N 个来源」；只计研究笔记。 */
    function assistantSourcePillNode(session, opts = {}) {
      const info = assistantSourceCount(session)
      const compact = !!(opts && opts.compact)
      const label = compact ? String(tr('awsp.compactSources')) : info.count ? String(tr('aiSrc.sources', { n: info.count })) : String(tr('aiSrc.selectSources'))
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
        type: 'button', title, 'aria-label': String(tr('aiSrc.sourcesClickChooseSources', { label })),
        dataset: { awScopeChip: '1', awSourcePill: '1' },
        onClick: e => assistantSourceOpen(session, { anchor: e && e.currentTarget }),
      },
      ic('bookOpen', 12),
      h('span', { class: 'wd-aw-source-pill-main' }, label),
      !compact && info.atts ? h('span', { class: 'wd-aw-source-pill-extra' }, tr('aiSrc.turnOnly3', { atts: (info.atts) })) : null,
      h('span', { class: 'wd-aw-source-pill-chev', 'aria-hidden': 'true' }, ic('down', 11)))
    }

    /** 来源 pill / @：全屏工作台把右栏切回来源列表并聚焦搜索框。
     *  宽屏若右栏被收起就先展开；若右栏正显示引用卡片栈就先退回来源列表；窄窗切到「来源」栏。 */
    function assistantSourceRevealStudio() {
      const ui = S.ui.awStudio
      let changed = false
      if (typeof assistantCardStudioStack === 'function' && assistantCardStudioStack().length) {
        ui.cardStack = []
        ui.cardRestore = null
        changed = true
      }
      if (ui.right === false) { ui.right = true; clearAssistantStudioFit(); changed = true }
      if (narrowStudioCols() && ui.narrow !== 'right') { ui.narrow = 'right'; changed = true }
      if (changed) render()
      const focusSearch = () => {
        try {
          if (!S.ui.assistantFull || !rootEl || !rootEl.querySelector) return
          const inp = rootEl.querySelector('[data-assistant-studio] [data-aw-source-pane] [data-aw-source-search]')
          if (inp && typeof inp.focus === 'function') { inp.focus({ preventScroll: true }); S.ui.awStudio.focusComposer = false }
        } catch { /* ignore */ }
      }
      if (changed) setTimeout(focusSearch, 40); else focusSearch()
    }

    /** 打开「来源」：全屏工作台展开并聚焦右栏来源面板；侧栏把右栏内部切换为「来源」页。
     *  两处都是 19zn 的同一个 assistantStudioLedger，不再另建 body 浮层。 */
    function assistantSourceOpen(session, opts = {}) {
      if (!session || !session.id || !S.data.project) { toast(tr('aiSrc.askQuestionStartNewChat'), 'warn'); return null }
      if (S.ui.assistantFull) { assistantSourceRevealStudio(); return null }
      if (typeof assistantDockSidePageOpen === 'function') { assistantDockSidePageOpen('sources'); return null }
      return null
    }

    /** 外部改了会话范围后，同步重画已打开的来源面板（全屏右栏 / 侧栏来源页）。 */
    function assistantSourceRepaint() {
      if (typeof document === 'undefined' || !document.querySelectorAll) return
      const nodes = document.querySelectorAll('[data-aw-source-pane]')
      for (const el of nodes) {
        try {
          if (typeof el.__wdSourcePaint === 'function') el.__wdSourcePaint()
        } catch { /* ignore */ }
      }
    }
