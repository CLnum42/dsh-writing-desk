/* ───────────────────────── 19zm：上下文选择器（body 挂载单实例） ─────────────────────────
 * 入口：右栏「＋ 添加素材」、输入框 @（见 19zl 的 assistantV2AtKeyOpensPicker）。
 * 4 个页签：相关 / 笔记 / 正文·规划 / 文献·对话；批注并入笔记来源，不再单列批注页签与筛选项。分类内用筛选筹码（类型、整理状态、是否已在范围，以及颜色 / 章节归属）。
 * 搜索框常驻：输入即搜（标题本地即时过滤 + 正文服务端检索），清空回到当前页签。
 * 行内两行：标题与质量标记 / 类型、定位与摘录；点一行或按 Enter 都是勾选 / 取消（不关闭、不直接加入）；
 * 底部「已勾选 N 项 · 加入范围」批量写入并保持打开，可撤销；⌘Enter 加入并关闭；选段 › 下钻后加入并关闭。 */

    function assistantPickerOpen(session, opts = {}) {
      if (!session || !session.id || !S.data.project) { toast(tr('aiPick.askQuestionStartNewChat'), 'warn'); return }
      if (typeof assistantSourceClose === 'function') assistantSourceClose()
      const pid = S.data.project.id
      const sid = String(session.id)
      if (assistantV2State.pickerSessionId === sid && document.querySelector && document.querySelector('.wd-aw-picker')) {
        assistantPickerClose()
        return
      }
      assistantPickerClose()
      assistantV2State.pickerSessionId = sid
      const anchor = opts.anchor || null
      const liveSession = () => {
        const cur = assistantV2ActiveSession()
        return cur && String(cur.id) === sid ? cur : null
      }
      const baseTabs = [['related', tr('ai.related')], ['notes', tr('aiw.kindNote')], ['text', tr('aiPick.bodyPlan')], ['refs', tr('aiPick.referencesChats')]]
      const filterDefs = {
        related: [],
        notes: [['all', tr('lib.material.all')], ['inbox', tr('aiPick.unfiled')], ['out', tr('aiPick.outsideScope')]],
        text: [['all', tr('lib.material.all')], ['chapter', tr('aiScope.bodyLabel')], ['plan', tr('aiw.kindPlan')], ['out', tr('aiPick.outsideScope')]],
        refs: [['all', tr('lib.material.all')], ['ref', tr('awsp.refKindRef')], ['chat', tr('awsp.chatLabel')], ['out', tr('aiPick.outsideScope')]],
      }
      let tab = typeof opts.tab === 'string' && baseTabs.some(x => x[0] === opts.tab) ? opts.tab : 'related'
      let catFilter = typeof opts.kind === 'string' && (filterDefs[tab] || []).some(x => x[0] === opts.kind) ? opts.kind : 'all'
      let colorFilter = ''
      let chapterFilter = ''
      let showInScope = false
      let role = S.ui.awStudio && S.ui.awStudio.scopeRole === 'read' ? 'read' : 'search'
      let checked = new Map()
      let undoState = null
      let justAdded = 0
      let drill = null
      let searchState = { q: '', loading: false, error: '', rows: [] }
      let searchSeq = 0
      let searchTimer = null
      let items = []
      let active = -1
      let closed = false

      /* ── 结构 ── */
      const searchIn = h('input', {
        class: 'wd-input wd-aw-picker-search', type: 'search', autocomplete: 'off',
        placeholder: tr('aiPick.searchMaterialTitleBodyKeywords'),
        dataset: { awPickerSearch: '1' }, 'aria-label': tr('aiPick.searchMaterial'),
      })
      const topTitleEl = h('span', { class: 'wd-aw-picker-topt' }, tr('aiPick.addReferenceMaterial'))
      const topEl = h('div', { class: 'wd-aw-picker-top' },
        topTitleEl,
        h('button', {
          class: 'wd-aw-picker-x', type: 'button', title: tr('modal.close'), 'aria-label': tr('modal.close'), dataset: { awPickerClose: '1' },
          onClick: () => assistantPickerClose(),
        }, ic('close', 12)),
      )
      const tabsEl = h('div', { class: 'wd-aw-picker-tabs', role: 'tablist', 'aria-label': tr('aiPick.materialCategories'), dataset: { awPickerTabs: '1' } })
      const backEl = h('div', { class: 'wd-aw-picker-back', dataset: { awPickerBack: '1' } })
      const headEl = h('div', { class: 'wd-aw-picker-head' }, topEl, backEl, searchIn, tabsEl)
      const bodyEl = h('div', { class: 'wd-aw-picker-body', role: 'listbox', 'aria-multiselectable': 'true', dataset: { awPickerBody: '1' } })
      const prevEl = h('div', { class: 'wd-aw-picker-prev', dataset: { awPickerPrev: '1' } })
      const footEl = h('div', { class: 'wd-aw-picker-foot', dataset: { awPickerFoot: '1' } })
      const el = h('div', { class: 'wd-aw-picker', role: 'dialog', 'aria-modal': 'false', 'aria-label': tr('aiPick.addReferenceMaterial'), dataset: { awPicker: '1' } }, headEl, bodyEl, prevEl, footEl)
      if (!document.body) return

      const roleLabel = r => (r === 'read' ? tr('aiSrc.alwaysRead2') : tr('aiSrc.findByQuestion'))
      const setPreview = text => { prevEl.textContent = text || tr('aiPick.selectEnterCheckUncheckPick') }

      /* ── 加入范围（批量保持打开，可撤销） ── */
      async function addPickedAndClose(picked, msg) {
        const s = liveSession()
        if (!s) { assistantPickerClose(); return }
        const ok = await assistantScopeAddPicked(s, picked, role)
        if (closed) return
        if (ok) {
          if (msg) toast(msg)
          assistantPickerClose()
          assistantScopeSchedulePreview(assistantV2ActiveSession(), 120)
        } else {
          paint()
        }
      }
      function addChecked(closeAfter) {
        if (!checked.size) return
        const s = liveSession()
        if (!s) { assistantPickerClose(); return }
        const list = [...checked.values()].filter(c => c && c.kind && c.id && !assistantPickerInScope(s, c.kind, c.id))
        if (!list.length) { toast(tr('aiPick.allCheckedItemsAreAlready'), 'warn'); checked = new Map(); paint(); return }
        const before = s.scope && typeof s.scope === 'object' ? JSON.parse(JSON.stringify(s.scope)) : null
        const picked = list.map(c => ({ sourceType: c.kind, sourceId: c.id }))
        const n = picked.length
        assistantScopeAddPicked(s, picked, role).then(ok => {
          if (closed || !ok) { if (!closed) paint(); return }
          checked = new Map()
          if (closeAfter) {
            assistantScopeSchedulePreview(assistantV2ActiveSession(), 120)
            assistantPickerClose()
            return
          }
          undoState = { before, count: n }
          justAdded = n
          paint()
          assistantScopeSchedulePreview(assistantV2ActiveSession(), 120)
        })
      }
      async function undoLastAdd() {
        const s = liveSession()
        if (!s || !undoState) return
        if (assistantV2State.busy) return
        const u = undoState
        undoState = null
        const ok = await assistantScopePatch(s, u.before || null, { clearUndo: true })
        if (closed) return
        if (ok) {
          justAdded = 0
          assistantScopeSchedulePreview(liveSession(), 120)
          toast(tr('aiPick.undidAdding', { count: (u.count) }))
          paint()
        }
      }
      function toggleCheck(c) {
        if (!c || !c.kind || !c.id) return
        const key = c.kind + '|' + c.id
        const s = liveSession()
        if (s && assistantPickerInScope(s, c.kind, c.id) && !checked.has(key)) return
        if (checked.has(key)) checked.delete(key)
        else checked.set(key, c)
        justAdded = 0
        paint()
      }

      /* ── 选段下钻 ── */
      function openDrill(c) {
        if (!c || !assistantPickerDrillable(c.kind)) return
        const d = { kind: c.kind, id: c.id, title: c.title, loading: true, error: '', sections: [], totalMessages: 0, chars: 0, sel: new Set(), page: 0, cat: c.kind }
        drill = d
        active = -1
        setPreview(tr('aiPick.readingSelectableSubsectionsPages'))
        paint()
        assistantSourceStructureRequest(pid, c.kind, c.id).then(r => {
          if (drill !== d || closed) return
          const st = r && r.structure
          if (!st) throw new Error(tr('aiScope.noSelectableSectionsReturned'))
          d.sections = Array.isArray(st.sections) ? st.sections : []
          d.totalMessages = Number(st.totalMessages) || 0
          d.chars = Number(st.chars) || 0
          d.loading = false
          if (!d.sections.length) d.error = tr('aiPick.itemHasNoSubsectionsPages')
          paint()
        }).catch(e => {
          if (drill !== d || closed) return
          d.loading = false
          d.error = (e && e.message) || String(e)
          paint()
        })
      }
      function drillVisible() {
        if (!drill) return []
        return drill.sections.slice(drill.page * 40, drill.page * 40 + 40)
      }
      function toggleDrillSection(sec) {
        if (!drill || !sec) return
        if (drill.sel.has(sec.key)) drill.sel.delete(sec.key)
        else drill.sel.add(sec.key)
        paint()
      }
      function drillAdd() {
        const d = drill
        if (!d || !d.sel.size) return
        const secs = d.sections.filter(s => d.sel.has(s.key))
        if (!secs.length) return
        const label = secs.map(s => s.title).join('、').slice(0, 120)
        let picked
        if (d.kind === 'chat') {
          const msgs = secs.map(s => [Math.floor(Number(s.from) || 0), Math.floor(Number(s.to) || 0)]).filter(m => m[0] >= 1 && m[1] >= m[0])
          if (!msgs.length) { toast(tr('aiPick.selectedMessagesHaveNoLocatable'), 'warn'); return }
          picked = [{ sourceType: 'chat', sourceId: d.id, loc: { label, ranges: [], msgs } }]
        } else {
          const ranges = secs.map(s => ({ start: Math.floor(Number(s.start) || 0), end: Math.floor(Number(s.end) || 0), head: String(s.head || '').slice(0, 80) }))
            .filter(r => r.end > r.start)
          if (!ranges.length) { toast(tr('aiPick.selectedParagraphsHaveNoLocatable'), 'warn'); return }
          picked = [{ sourceType: d.kind, sourceId: d.id, loc: { label, ranges, msgs: [] } }]
        }
        addPickedAndClose(picked, tr('aiPick.addedSectionsScope', { title: (d.title), n: (secs.length), v3: (roleLabel(role)) }))
      }

      /* ── 头部 / 页签 ── */
      function paintHead() {
        topTitleEl.textContent = drill ? tr('aiPick.chooseSectionsSend') : tr('aiPick.addReferenceMaterial')
        if (drill) {
          searchIn.style.display = 'none'
          tabsEl.style.display = 'none'
          backEl.style.display = 'flex'
          backEl.replaceChildren(
            h('button', { class: 'wd-aw-mini-btn', type: 'button', dataset: { awPickerBackBtn: '1' }, title: tr('aiPick.backMaterialList'), onClick: () => { drill = null; active = -1; paint() } }, tr('aiPick.back')),
            h('span', { class: 'wd-aw-picker-title' }, `${assistantPickerKindLabel(drill.kind)} · ${drill.title}`),
            h('span', { class: 'wd-aw-picker-sech' }, drill.loading ? tr('modal.loading') : tr('aiPick.sections', { n: (drill.sections.length), v2: (drill.totalMessages ? tr('aiScope.messages', { totalMessages: (drill.totalMessages) }) : '') })),
          )
          return
        }
        backEl.style.display = 'none'
        backEl.replaceChildren()
        searchIn.style.display = ''
        tabsEl.style.display = ''
        tabsEl.replaceChildren(...baseTabs.map(([key, label]) => h('button', {
          class: 'wd-aw-picker-tab' + (tab === key ? ' is-on' : ''), type: 'button', role: 'tab',
          'aria-selected': tab === key ? 'true' : 'false', dataset: { awPickerTab: key },
          onClick: () => {
            tab = key; catFilter = 'all'; colorFilter = ''; chapterFilter = ''; showInScope = false; active = -1; justAdded = 0
            if (String(searchIn.value || '').trim()) {
              searchIn.value = ''
              if (searchTimer) { clearTimeout(searchTimer); searchTimer = null }
              searchSeq++
              searchState = { q: '', loading: false, error: '', rows: [] }
            }
            paint()
          },
        }, label)))
      }

      /* ── 行构建：两行（标题 + 标记 / 类型 + 摘录），选段动作放行尾 ── */
      function candidateRow(c, idx) {
        const s = liveSession()
        const inScope = s ? assistantPickerInScope(s, c.kind, c.id) : false
        const key = c.kind + '|' + c.id
        const isChecked = checked.has(key)
        const pickedNow = isChecked && !inScope
        const meta = assistantMaterialClientMeta(c.kind, c.id).meta
        const cColor = assistantPickerCandidateColor(c.kind, c.id)
        const cPage = assistantPickerCandidatePage(c.kind, c.id)
        const badges = assistantQualityBadgesNode({ ocrNoise: !!(c.ocrNoise || (meta && meta.ocrNoise)), duplicateRef: !!(c.duplicateRef || (meta && meta.duplicateRef)) })
        const lineTwo = [assistantPickerKindLabel(c.kind), cColor ? noteColorDisplayOf(cColor) : '', cPage != null ? `p.${cPage}` : '', c.hint, c.snippet].filter(Boolean).join(' · ').slice(0, 150)
        return h('div', {
          class: 'wd-aw-picker-row' + (idx === active ? ' is-cur' : '') + (pickedNow ? ' is-checked' : '') + (inScope ? ' is-in' : ''), role: 'option',
          'aria-selected': isChecked ? 'true' : 'false', dataset: { awPickRow: key, awPickIdx: String(idx) },
          onMouseenter: () => { if (active !== idx) { active = idx; paintCur(); } setPreview(catPrevText(c)) },
          onClick: e => {
            if (e && e.target && e.target.closest && e.target.closest('[data-aw-pick-act]')) return
            if (inScope) { toast(tr('aiPick.alreadyScopeChangeReadMode'), 'warn'); return }
            toggleCheck(c)
          },
        },
          h('input', { type: 'checkbox', checked: isChecked, disabled: inScope, tabindex: '-1', 'aria-hidden': 'true' }),
          h('div', { class: 'wd-aw-picker-rowm' },
            h('div', { class: 'wd-aw-picker-rowt' },
              h('span', { class: 'wd-aw-picker-rowtitle' }, `${c.tag && !inScope ? `⟨${c.tag}⟩ ` : ''}${c.title}`),
              cColor ? colorSwatch(cColor, 8) : null,
              ...badges,
              inScope ? h('span', { class: 'wd-aw-picker-in' }, tr('aiSrc.inScope2')) : (pickedNow ? h('span', { class: 'wd-aw-picker-picked' }, tr('aiPick.checked')) : null)),
            h('div', { class: 'wd-aw-picker-rowh' }, lineTwo)),
          assistantPickerDrillable(c.kind) ? h('button', {
            class: 'wd-aw-picker-add', type: 'button', dataset: { awPickAct: 'drill' },
            title: inScope ? tr('aiPick.pickMoreSectionsMergeInto') : tr('aiPick.drillIntoSectionsAddOnly'),
            onClick: e => { if (e && e.stopPropagation) e.stopPropagation(); openDrill(c) },
          }, inScope ? tr('aiPick.addSections') : tr('aiPick.pickSections'))
            : null,
        )
      }
      function catPrevText(c) {
        if (!c) return ''
        const head = `${assistantPickerKindLabel(c.kind)} · ${c.title}${c.hint ? ' · ' + c.hint : ''}`
        const body = c.snippet ? `\n${c.snippet}` : ''
        const tail = tr('aiPick.enterCheckUncheckClickAdd')
        return head + body + tail
      }
      function paintCur() {
        const rows = bodyEl.querySelectorAll ? bodyEl.querySelectorAll('.wd-aw-picker-row') : []
        rows.forEach((r, i) => { if (r.classList) r.classList.toggle('is-cur', i === active) })
      }

      /* ── 主体 ── */
      function paintBody() {
        if (drill) { paintDrillBody(); return }
        const s = liveSession()
        if (!s) { assistantPickerClose(); return }
        const keepScroll = bodyEl.scrollTop || 0
        const rows = []
        let list = []
        let emptyText = tr('aiPick.noMatchingMaterial')
        const qv = String(searchIn.value || '').trim()
        const inScopeOf = c => assistantPickerInScope(s, c.kind, c.id)
        if (qv) {
          if (searchState.q !== qv) {
            list = assistantPickerLocalSearch(qv)
          } else {
            list = searchState.rows
            if (searchState.error) rows.push(h('div', { class: 'wd-aw-picker-status is-warn', dataset: { awPickerStatus: '1' } }, searchState.error))
            if (searchState.loading) rows.push(h('div', { class: 'wd-aw-picker-status', dataset: { awPickerStatus: '1' } }, tr('aiPick.searchingBodyNotesAnnotations')))
            emptyText = searchState.loading ? tr('aiPick.searching') : tr('aiPick.noMaterialRelatedFound', { qv: (qv) })
          }
        } else if (tab === 'related') {
          const quick = assistantPickerQuickCandidates(s).filter(c => !inScopeOf(c))
          if (quick.length) {
            const counts = {}
            for (const c of quick) counts[c.kind] = (counts[c.kind] || 0) + 1
            const summary = Object.keys(counts).map(k => `${assistantPickerKindLabel(k)} ${counts[k]}`).join(' · ')
            list.push({ __action: 'bundle', title: tr('aiPick.addAllCurrentlyRelatedOne', { n: (quick.length) }), hint: tr('aiPick.itemsNotYetScope', { n: (quick.length), summary: (summary) }), tag: tr('aiPick.quickBundle') })
          }
          for (const c of quick) list.push(c)
          const sc = assistantScopeOfSession(s)
          if (showInScope) {
            for (const it of sc.items) {
              const title = assistantScopeResolveItem(it.kind, it.id, it.title)
              const hint = it.loc ? tr('aiPick.excerpts', { v1: (String((it.loc && it.loc.label) || tr('aiScope.selected'))) }) : (it.role === 'read' ? tr('aiSrc.alwaysRead2') : tr('aiSrc.findByQuestion'))
              list.push({ kind: it.kind, id: it.id, title, hint, tag: tr('aiSrc.inScope2') })
            }
          }
          emptyText = justAdded
            ? tr('aiPick.addedItems', { justAdded: (justAdded), v2: (undoState ? tr('aiScope.canBeUndoneUndoAdd') : '') })
            : (sc.items.length ? tr('aiPick.allRelatedMaterialsAreAlready') : tr('aiPick.noCurrentlyRelatedMaterialYet'))
        } else {
          const defs = filterDefs[tab] || []
          if (defs.length) {
            rows.push(h('div', { class: 'wd-aw-picker-filters', dataset: { awPickerFilters: '1' }, role: 'group', 'aria-label': tr('aiPick.filterMaterial') },
              ...defs.map(([key, label]) => h('button', {
                class: 'wd-aw-picker-filter' + (catFilter === key ? ' is-on' : ''), type: 'button',
                'aria-pressed': catFilter === key ? 'true' : 'false', dataset: { awPickerFilter: key },
                onClick: () => { catFilter = key; colorFilter = ''; chapterFilter = ''; active = -1; justAdded = 0; paint() },
              }, label))))
          }
          const groups = { notes: ['note'], text: ['chapter', 'plan'], refs: ['ref', 'chat'] }
          let arr = assistantPickerAllLocal().filter(x => (groups[tab] || []).includes(x.kind))
          if (catFilter === 'out') arr = arr.filter(x => !inScopeOf(x))
          else if (catFilter === 'inbox') arr = arr.filter(x => {
            const n = (S.data.notes || []).find(y => y && String(y.id) === String(x.id))
            return !!n && noteInInbox(n)
          })
          else if (catFilter !== 'all') arr = arr.filter(x => x.kind === catFilter)
          rows.push(...assistantPickerFacetRows(arr, colorFilter, chapterFilter,
            key => { colorFilter = key; active = -1; justAdded = 0; paint() },
            id => { chapterFilter = id; active = -1; justAdded = 0; paint() }))
          arr = assistantPickerFilteredCandidates(arr, colorFilter, chapterFilter)
          list = arr
          const tabLabel = tab === 'notes' ? tr('aiw.kindNote') : tab === 'text' ? tr('aiPick.bodyPlan2') : tr('aiPick.referencesChats2')
          emptyText = colorFilter || chapterFilter
            ? tr('aiPick.noMatchingUnderCurrentFilters', { tabLabel: (tabLabel) })
            : tr('aiPick.noAvailableAddHere', { tabLabel: (tabLabel), v2: (catFilter === 'out' ? tr('aiScope.allAreAlreadyScope') : '') })
        }
        items = list
        if (active >= items.length) active = items.length ? items.length - 1 : -1
        if (active < 0 && items.length) active = 0
        if (!qv && tab === 'related') {
          const sc = assistantScopeOfSession(s)
          rows.push(h('div', { class: 'wd-aw-picker-scopesum', dataset: { awPickerScopeSummary: '1' } },
            h('button', {
              class: 'wd-linkbtn', type: 'button', disabled: !sc.items.length, dataset: { awPickerScopeToggle: '1' },
              title: showInScope ? tr('aiPick.hideItemsAlreadyScope') : tr('aiPick.viewItemsAlreadyScopeRead'),
              onClick: () => { if (!sc.items.length) return; showInScope = !showInScope; active = -1; paint() },
            }, tr('aiPick.itemsScope', { n: (sc.items.length), v2: ((sc.items.length ? ` · ${showInScope ? '收起' : '查看'}` : '')) }))))
        }
        for (let i = 0; i < list.length; i++) {
          const c = list[i]
          if (c.__action === 'bundle') {
            rows.push(h('div', {
              class: 'wd-aw-picker-row wd-aw-picker-bundle' + (i === active ? ' is-cur' : ''), role: 'option', dataset: { awPickBundle: '1', awPickIdx: String(i) },
              onMouseenter: () => { if (active !== i) { active = i; paintCur(); } setPreview(tr('aiPick.addAllMaterialsCurrentlyRelated')) },
              onClick: () => runBundle(),
            },
              h('span', { class: 'wd-aw-picker-plus', 'aria-hidden': 'true' }, '＋'),
              h('div', { class: 'wd-aw-picker-rowm' },
                h('div', { class: 'wd-aw-picker-rowt' }, h('span', { class: 'wd-aw-picker-rowtitle' }, c.title)),
                h('div', { class: 'wd-aw-picker-rowh' }, c.hint))))
            continue
          }
          rows.push(candidateRow(c, i))
        }
        if (!list.length) rows.push(h('div', { class: 'wd-aw-picker-empty', dataset: { awPickerEmpty: '1' } }, emptyText))
        bodyEl.replaceChildren(...rows)
        bodyEl.scrollTop = keepScroll
        const cur = items[active]
        setPreview(cur && cur.__action === 'bundle' ? tr('aiPick.addAllMaterialsCurrentlyRelated') : catPrevText(cur))
      }

      function paintDrillBody() {
        const d = drill
        if (!d) return
        const rows = []
        if (d.loading) {
          bodyEl.replaceChildren(h('div', { class: 'wd-aw-picker-empty' }, tr('aiPick.loadingStructure')))
          return
        }
        if (d.error) {
          rows.push(h('div', { class: 'wd-aw-picker-empty' }, d.error))
          if (d.kind !== 'chat') rows.push(h('div', { class: 'wd-aw-picker-pg' },
            h('button', { class: 'wd-aw-mini-btn', type: 'button', onClick: () => addPickedAndClose([{ sourceType: d.kind, sourceId: d.id }]) }, tr('aiPick.addWholeItemScope'))))
          bodyEl.replaceChildren(...rows)
          return
        }
        const vis = drillVisible()
        items = vis
        if (active >= vis.length) active = vis.length ? vis.length - 1 : -1
        if (active < 0 && vis.length) active = 0
        vis.forEach((sec, i) => {
          const on = d.sel.has(sec.key)
          const meta = d.kind === 'chat'
            ? tr('aiPick.chars', { v1: (sec.chars || 0) })
            : [`p.${sec.pageFrom}${sec.pageTo != null && sec.pageTo !== sec.pageFrom ? '–' + sec.pageTo : ''}`.trim(), tr('aiPick.chars', { v1: (sec.chars || 0) })].filter((x, j) => j === 0 ? sec.pageFrom != null : true).join(' · ')
          rows.push(h('div', {
            class: 'wd-aw-picker-sec' + (on ? ' is-on' : '') + (i === active ? ' is-cur' : ''), role: 'option', 'aria-selected': on ? 'true' : 'false',
            dataset: { awPickSec: sec.key },
            onMouseenter: () => { if (active !== i) { active = i; paintCur(); } setPreview(tr('aiPick.chars2', { title: (sec.title), v2: (sec.head || ''), v3: (sec.chars || 0) })) },
            onClick: () => toggleDrillSection(sec),
          },
            h('input', { type: 'checkbox', checked: on, tabindex: '-1', 'aria-hidden': 'true' }),
            h('div', { class: 'wd-aw-picker-sectext' },
              h('div', { class: 'wd-aw-picker-sect' }, sec.title),
              h('div', { class: 'wd-aw-picker-sech' }, `${meta}${sec.head ? ' · ' + sec.head : ''}`.slice(0, 120)))))
        })
        const total = d.sections.length
        const pages = Math.max(1, Math.ceil(total / 40))
        if (pages > 1) {
          rows.push(h('div', { class: 'wd-aw-picker-pg' },
            h('button', { class: 'wd-aw-mini-btn', type: 'button', disabled: d.page <= 0, dataset: { awPickPrevPage: '1' }, onClick: () => { if (d.page > 0) { d.page--; active = 0; paint() } } }, tr('aiPick.prevPage')),
            h('span', null, tr('aiPick.sectionsOf', { v1: (d.page * 40 + 1), v2: (Math.min(total, d.page * 40 + 40)), total: (total) })),
            h('button', { class: 'wd-aw-mini-btn', type: 'button', disabled: d.page >= pages - 1, dataset: { awPickNextPage: '1' }, onClick: () => { if (d.page < pages - 1) { d.page++; active = 0; paint() } } }, tr('aiPick.nextPage'))))
        }
        if (total > 1) {
          rows.push(h('div', { class: 'wd-aw-picker-pg' },
            h('button', { class: 'wd-aw-mini-btn', type: 'button', dataset: { awPickAllPage: '1' }, onClick: () => { for (const sec of vis) d.sel.add(sec.key); paint() } }, tr('aiPick.selectAllPage')),
            h('button', { class: 'wd-aw-mini-btn', type: 'button', dataset: { awPickClearSel: '1' }, onClick: () => { d.sel.clear(); paint() } }, tr('aiPick.clearSelection'))))
        }
        bodyEl.replaceChildren(...rows)
        const cur = vis[active]
        setPreview(cur ? tr('aiPick.chars2', { title: (cur.title), v2: (cur.head || ''), v3: (cur.chars || 0) }) : tr('aiPick.checkSectionsLimitThenClick'))
      }

      function runBundle() {
        const s = liveSession()
        if (!s) { assistantPickerClose(); return }
        const quick = assistantPickerQuickCandidates(s).filter(c => !assistantPickerInScope(s, c.kind, c.id))
        if (!quick.length) { toast(tr('aiPick.allCurrentlyRelatedMaterialsAre'), 'warn'); return }
        addPickedAndClose(quick.map(c => ({ sourceType: c.kind, sourceId: c.id })), tr('aiPick.addedRelatedItems', { n: (quick.length), v2: (roleLabel(role)) }))
      }

      /* ── 底部：读法 + 主按钮 + 撤销 ── */
      function paintFoot() {
        const seg = h('div', { class: 'wd-aw-picker-seg', role: 'radiogroup', 'aria-label': tr('aiPick.readModeAfterAdding') },
          ...[['search', tr('aiSrc.findByQuestion')], ['read', tr('aiSrc.alwaysRead2')]].map(([val, label]) => h('button', {
            class: role === val ? 'is-on' : '', type: 'button', role: 'radio', 'aria-checked': role === val ? 'true' : 'false',
            dataset: { awPickerRole: val },
            title: val === 'read' ? tr('aiPick.alwaysReadSentEveryTurn') : tr('aiPick.findByQuestionFilteredBy'),
            onClick: () => { role = val; S.ui.awStudio.scopeRole = val; paintFoot() },
          }, label)))
        if (drill) {
          const d = drill
          const n = d && d.sel ? d.sel.size : 0
          const foot = [
            seg,
            h('button', {
              class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', disabled: !(d && d.sel && n), dataset: { awPickerDrillAdd: '1' },
              title: tr('aiPick.addCheckedSubsectionsPagesMessages'),
              onClick: () => drillAdd(),
            }, n ? tr('aiPick.addSelectedSections', { n: (n) }) : tr('aiPick.checkSectionsLimitFirst')),
            h('div', { class: 'wd-aw-picker-hint' }, tr('aiPick.chooseSectionSpaceEnterCheck')),
          ]
          footEl.replaceChildren(...foot)
          return
        }
        const n = checked.size
        const addBtn = h('button', {
          class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', disabled: !n, dataset: { awPickerAdd: '1' },
          title: tr('aiPick.addCheckedMaterialCurrentSession'),
          onClick: () => addChecked(false),
        }, n ? tr('aiPick.checkedAddScope', { n: (n) }) : tr('aiPick.addScope'))
        const undoBtn = undoState
          ? h('button', { class: 'wd-aw-mini-btn', type: 'button', dataset: { awPickerUndo: '1' }, title: tr('aiPick.undoAddingLast', { count: (undoState.count) }), onClick: () => undoLastAdd() }, tr('aiPick.undoAdd'))
          : null
        const line = justAdded && undoState ? tr('aiPick.justAddedUndoable', { justAdded: (justAdded) }) : ''
        footEl.replaceChildren(
          seg,
          addBtn,
          undoBtn,
          h('div', { class: 'wd-aw-picker-hint' }, tr('aiPick.selectEnterCheckUncheckEnter', { line: (line) })),
        )
      }

      function paint() {
        if (closed) return
        paintHead()
        paintBody()
        paintFoot()
        assistantPickerPosition(el, anchor)
      }

      /* ── 搜索（防抖 + 序号防乱序） ── */
      function scheduleSearch() {
        const qv = String(searchIn.value || '').trim()
        const seq = ++searchSeq
        if (searchTimer) { clearTimeout(searchTimer); searchTimer = null }
        if (!qv) {
          searchState = { q: '', loading: false, error: '', rows: [] }
          paintBody(); paintFoot()
          return
        }
        searchState = { q: qv, loading: true, error: '', rows: assistantPickerLocalSearch(qv) }
        active = -1
        justAdded = 0
        paintHead(); paintBody(); paintFoot()
        searchTimer = setTimeout(() => {
          searchTimer = null
          searchAssistantContextRequest(pid, qv, 20).then(r => {
            if (seq !== searchSeq || closed) return
            const rows = Array.isArray(r && r.results) ? r.results.map(x => ({
              kind: String(x.kind || ''), id: String(x.id || ''), title: String(x.title || tr('export.untitled')),
              hint: String(x.hint || ''), snippet: String(x.snippet || ''), locator: String(x.locator || ''),
              ...(x.ocrNoise ? { ocrNoise: true } : {}), ...(x.duplicateRef ? { duplicateRef: true } : {}),
            })).filter(x => x.kind && x.id) : []
            searchState = { q: qv, loading: false, error: '', rows }
            if (String(searchIn.value || '').trim() === qv) { paintBody(); paintFoot() }
          }).catch(e => {
            if (seq !== searchSeq || closed) return
            searchState = { q: qv, loading: false, error: tr('aiPick.serverSearchFailedUsingLocal', { v1: (((e && e.message) || String(e))) }), rows: assistantPickerLocalSearch(qv) }
            if (String(searchIn.value || '').trim() === qv) { paintBody(); paintFoot() }
          })
        }, 220)
      }
      searchIn.addEventListener('input', () => scheduleSearch())

      /* ── 键盘 ── */
      function moveActive(delta) {
        const list = drill ? drillVisible() : items
        if (!list.length) return
        if (active < 0) active = 0
        else active = Math.max(0, Math.min(list.length - 1, active + delta))
        paintCur()
        const target = bodyEl.querySelector && bodyEl.querySelector('.wd-aw-picker-row.is-cur, .wd-aw-picker-sec.is-cur')
        if (target && typeof target.scrollIntoView === 'function') { try { target.scrollIntoView({ block: 'nearest' }) } catch { /* ignore */ } }
        if (drill) { const sec = list[active]; if (sec) setPreview(tr('aiPick.chars2', { title: (sec.title), v2: (sec.head || ''), v3: (sec.chars || 0) })) }
        else { const c = list[active]; if (c) setPreview(c.__action === 'bundle' ? tr('aiPick.addAllMaterialsCurrentlyRelated') : catPrevText(c)) }
      }
      function onKey(e) {
        if (closed || !e || e.isComposing) return
        if (e.key === 'Escape') {
          e.preventDefault(); e.stopPropagation()
          if (drill) { drill = null; active = -1; paint() } else assistantPickerClose()
          return
        }
        if (drill) {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); moveActive(e.key === 'ArrowDown' ? 1 : -1); return }
          if (e.key === ' ' || e.key === 'Enter') {
            if (e.target && e.target.tagName === 'BUTTON') return
            e.preventDefault()
            const vis = drillVisible(); const sec = vis[active >= 0 ? active : 0]
            if (sec) toggleDrillSection(sec)
          }
          return
        }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); moveActive(e.key === 'ArrowDown' ? 1 : -1); return }
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); if (checked.size) addChecked(true); return }
        if (e.key === 'Tab' || e.key === ' ' || e.key === 'Enter') {
          const tag = e.target && e.target.tagName
          if (!items.length) return
          if (tag === 'BUTTON' || tag === 'TEXTAREA') return
          if (e.key === 'Enter' || e.key === ' ' || e.key === 'Tab') e.preventDefault()
          const c = items[active >= 0 ? active : 0]
          if (!c) return
          if (c.__action === 'bundle') { if (e.key === 'Enter') runBundle(); return }
          toggleCheck(c)
        }
      }

      /* ── 外部点击 / 定位 / 挂载 ── */
      const onDown = e => {
        if (closed) return
        const t = e && e.target
        if (el.contains && el.contains(t)) return
        if (anchor && anchor.contains && anchor.contains(t)) return
        assistantPickerClose()
      }
      const onResize = () => assistantPickerPosition(el, anchor)
      el.__wdPickerOff = () => {
        closed = true
        if (searchTimer) { clearTimeout(searchTimer); searchTimer = null }
        try { document.removeEventListener('keydown', onKey, true) } catch { /* ignore */ }
        try { document.removeEventListener('mousedown', onDown, true) } catch { /* ignore */ }
        try { window.removeEventListener('resize', onResize) } catch { /* ignore */ }
        try { window.removeEventListener('scroll', onResize, true) } catch { /* ignore */ }
      }
      document.body.appendChild(el)
      document.addEventListener('keydown', onKey, true)
      document.addEventListener('mousedown', onDown, true)
      window.addEventListener('resize', onResize)
      window.addEventListener('scroll', onResize, true)
      const drillReq = opts.drill && opts.drill.kind && opts.drill.id && assistantPickerDrillable(opts.drill.kind) ? opts.drill : null
      if (opts.tab === 'library' && opts.kind) catFilter = opts.kind
      if (drillReq) {
        const dTitle = String(drillReq.title || assistantScopeResolveItem(drillReq.kind, drillReq.id) || tr('export.untitled'))
        openDrill({ kind: drillReq.kind, id: drillReq.id, title: dTitle })
      } else {
        paint()
        try { searchIn.focus && searchIn.focus() } catch { /* ignore */ }
      }
    }