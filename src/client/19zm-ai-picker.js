/* ───────────────────────── 19zm：上下文选择器（body 挂载单实例） ─────────────────────────
 * 入口：右栏「＋ 添加素材」、输入框 @（见 19zl 的 assistantV2AtKeyOpensPicker）。
 * 4 个页签（对齐素材页）：相关 / 笔记·批注 / 正文·规划 / 文献·对话；分类内用筛选筹码（类型、整理状态、是否已在范围，以及颜色 / 章节归属）。
 * 搜索框常驻：输入即搜（标题本地即时过滤 + 正文服务端检索），清空回到当前页签。
 * 行内两行：标题与质量标记 / 类型、定位与摘录；点一行或按 Enter 都是勾选 / 取消（不关闭、不直接加入）；
 * 底部「已勾选 N 项 · 加入范围」批量写入并保持打开，可撤销；⌘Enter 加入并关闭；选段 › 下钻后加入并关闭。 */

    function assistantPickerOpen(session, opts = {}) {
      if (!session || !session.id || !S.data.project) { toast('先发一个问题或新建对话，再选素材范围', 'warn'); return }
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
      const baseTabs = [['related', '相关'], ['notes', '笔记·批注'], ['text', '正文·规划'], ['refs', '文献·对话']]
      const filterDefs = {
        related: [],
        notes: [['all', '全部'], ['note', '笔记'], ['annotation', '批注'], ['inbox', '未整理'], ['out', '不在范围']],
        text: [['all', '全部'], ['chapter', '正文'], ['plan', '规划'], ['out', '不在范围']],
        refs: [['all', '全部'], ['ref', '文献'], ['chat', '对话'], ['out', '不在范围']],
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
        placeholder: '搜素材：标题 / 正文关键词（正文走服务端检索，标题本地即时过滤）',
        dataset: { awPickerSearch: '1' }, 'aria-label': '搜索素材',
      })
      const topTitleEl = h('span', { class: 'wd-aw-picker-topt' }, '添加参考素材')
      const topEl = h('div', { class: 'wd-aw-picker-top' },
        topTitleEl,
        h('button', {
          class: 'wd-aw-picker-x', type: 'button', title: '关闭', 'aria-label': '关闭', dataset: { awPickerClose: '1' },
          onClick: () => assistantPickerClose(),
        }, ic('close', 12)),
      )
      const tabsEl = h('div', { class: 'wd-aw-picker-tabs', role: 'tablist', 'aria-label': '素材分类', dataset: { awPickerTabs: '1' } })
      const backEl = h('div', { class: 'wd-aw-picker-back', dataset: { awPickerBack: '1' } })
      const headEl = h('div', { class: 'wd-aw-picker-head' }, topEl, backEl, searchIn, tabsEl)
      const bodyEl = h('div', { class: 'wd-aw-picker-body', role: 'listbox', 'aria-multiselectable': 'true', dataset: { awPickerBody: '1' } })
      const prevEl = h('div', { class: 'wd-aw-picker-prev', dataset: { awPickerPrev: '1' } })
      const footEl = h('div', { class: 'wd-aw-picker-foot', dataset: { awPickerFoot: '1' } })
      const el = h('div', { class: 'wd-aw-picker', role: 'dialog', 'aria-modal': 'false', 'aria-label': '添加参考素材', dataset: { awPicker: '1' } }, headEl, bodyEl, prevEl, footEl)
      if (!document.body) return

      const roleLabel = r => (r === 'read' ? '每轮都读' : '按问题查找')
      const setPreview = text => { prevEl.textContent = text || '↑↓ 选择 · Enter 勾选 / 取消 · 点「选段 ›」只选几节 · Esc 关闭' }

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
        if (!list.length) { toast('勾选的条目都已在范围里', 'warn'); checked = new Map(); paint(); return }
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
          toast(`已撤销刚才加入的 ${u.count} 项`)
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
        setPreview('正在读取可拆分的小节 / 页段…')
        paint()
        assistantSourceStructureRequest(pid, c.kind, c.id).then(r => {
          if (drill !== d || closed) return
          const st = r && r.structure
          if (!st) throw new Error('没有返回可选段')
          d.sections = Array.isArray(st.sections) ? st.sections : []
          d.totalMessages = Number(st.totalMessages) || 0
          d.chars = Number(st.chars) || 0
          d.loading = false
          if (!d.sections.length) d.error = '这份材料没有可拆分的小节 / 页段，可直接整篇加入范围'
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
          if (!msgs.length) { toast('所选消息没有可定位的序号', 'warn'); return }
          picked = [{ sourceType: 'chat', sourceId: d.id, loc: { label, ranges: [], msgs } }]
        } else {
          const ranges = secs.map(s => ({ start: Math.floor(Number(s.start) || 0), end: Math.floor(Number(s.end) || 0), head: String(s.head || '').slice(0, 80) }))
            .filter(r => r.end > r.start)
          if (!ranges.length) { toast('所选段落没有可定位的字符范围', 'warn'); return }
          picked = [{ sourceType: d.kind, sourceId: d.id, loc: { label, ranges, msgs: [] } }]
        }
        addPickedAndClose(picked, `已把「${d.title}」的 ${secs.length} 节加入范围（${roleLabel(role)}）`)
      }

      /* ── 头部 / 页签 ── */
      function paintHead() {
        topTitleEl.textContent = drill ? '选择要送入的段落' : '添加参考素材'
        if (drill) {
          searchIn.style.display = 'none'
          tabsEl.style.display = 'none'
          backEl.style.display = 'flex'
          backEl.replaceChildren(
            h('button', { class: 'wd-aw-mini-btn', type: 'button', dataset: { awPickerBackBtn: '1' }, title: '返回素材列表', onClick: () => { drill = null; active = -1; paint() } }, '‹ 返回'),
            h('span', { class: 'wd-aw-picker-title' }, `${assistantPickerKindLabel(drill.kind)} · ${drill.title}`),
            h('span', { class: 'wd-aw-picker-sech' }, drill.loading ? '读取中…' : `${drill.sections.length} 节${drill.totalMessages ? ` / ${drill.totalMessages} 条消息` : ''}`),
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
            if (inScope) { toast('这项已在范围里：可在右栏换读法、移除，或点「补选段」', 'warn'); return }
            toggleCheck(c)
          },
        },
          h('input', { type: 'checkbox', checked: isChecked, disabled: inScope, tabindex: '-1', 'aria-hidden': 'true' }),
          h('div', { class: 'wd-aw-picker-rowm' },
            h('div', { class: 'wd-aw-picker-rowt' },
              h('span', { class: 'wd-aw-picker-rowtitle' }, `${c.tag && !inScope ? `⟨${c.tag}⟩ ` : ''}${c.title}`),
              cColor ? colorSwatch(cColor, 8) : null,
              ...badges,
              inScope ? h('span', { class: 'wd-aw-picker-in' }, '已在范围') : (pickedNow ? h('span', { class: 'wd-aw-picker-picked' }, '已勾选') : null)),
            h('div', { class: 'wd-aw-picker-rowh' }, lineTwo)),
          assistantPickerDrillable(c.kind) ? h('button', {
            class: 'wd-aw-picker-add', type: 'button', dataset: { awPickAct: 'drill' },
            title: inScope ? '再补选另外几节（合并进范围里这条的选段）' : '选段下钻：只把某些小节 / 页段 / 消息加入范围',
            onClick: e => { if (e && e.stopPropagation) e.stopPropagation(); openDrill(c) },
          }, inScope ? '补选段 ›' : '选段 ›')
            : null,
        )
      }
      function catPrevText(c) {
        if (!c) return ''
        const head = `${assistantPickerKindLabel(c.kind)} · ${c.title}${c.hint ? ' · ' + c.hint : ''}`
        const body = c.snippet ? `\n${c.snippet}` : ''
        const tail = '\nEnter 勾选 / 取消 · 点底部「加入范围」统一加入 · 点「选段 ›」只选其中几节'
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
        let emptyText = '没有匹配的素材'
        const qv = String(searchIn.value || '').trim()
        const inScopeOf = c => assistantPickerInScope(s, c.kind, c.id)
        if (qv) {
          if (searchState.q !== qv) {
            list = assistantPickerLocalSearch(qv)
          } else {
            list = searchState.rows
            if (searchState.error) rows.push(h('div', { class: 'wd-aw-picker-status is-warn', dataset: { awPickerStatus: '1' } }, searchState.error))
            if (searchState.loading) rows.push(h('div', { class: 'wd-aw-picker-status', dataset: { awPickerStatus: '1' } }, '正在检索正文 / 笔记 / 批注…'))
            emptyText = searchState.loading ? '正在检索…' : `没有找到与「${qv}」相关的素材`
          }
        } else if (tab === 'related') {
          const quick = assistantPickerQuickCandidates(s).filter(c => !inScopeOf(c))
          if (quick.length) {
            const counts = {}
            for (const c of quick) counts[c.kind] = (counts[c.kind] || 0) + 1
            const summary = Object.keys(counts).map(k => `${assistantPickerKindLabel(k)} ${counts[k]}`).join(' · ')
            list.push({ __action: 'bundle', title: `一键加入「当前相关」（${quick.length} 项）`, hint: `未在范围里的 ${quick.length} 项：${summary}`, tag: '一键包' })
          }
          for (const c of quick) list.push(c)
          const sc = assistantScopeOfSession(s)
          if (showInScope) {
            for (const it of sc.items) {
              const title = assistantScopeResolveItem(it.kind, it.id, it.title)
              const hint = it.loc ? '选段：' + String((it.loc && it.loc.label) || '已选') : (it.role === 'read' ? '每轮都读' : '按问题查找')
              list.push({ kind: it.kind, id: it.id, title, hint, tag: '已在范围' })
            }
          }
          emptyText = justAdded
            ? `已加入 ${justAdded} 项${undoState ? '，可点底部「撤销加入」撤回' : ''}`
            : (sc.items.length ? '当前相关材料都已在范围里：点上方「已在范围 · 查看」可看明细' : '目前没有「当前相关」的素材：切到分类页签或直接输入关键词搜索')
        } else {
          const defs = filterDefs[tab] || []
          if (defs.length) {
            rows.push(h('div', { class: 'wd-aw-picker-filters', dataset: { awPickerFilters: '1' }, role: 'group', 'aria-label': '筛选素材' },
              ...defs.map(([key, label]) => h('button', {
                class: 'wd-aw-picker-filter' + (catFilter === key ? ' is-on' : ''), type: 'button',
                'aria-pressed': catFilter === key ? 'true' : 'false', dataset: { awPickerFilter: key },
                onClick: () => { catFilter = key; colorFilter = ''; chapterFilter = ''; active = -1; justAdded = 0; paint() },
              }, label))))
          }
          const groups = { notes: ['note', 'annotation'], text: ['chapter', 'plan'], refs: ['ref', 'chat'] }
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
          const tabLabel = tab === 'notes' ? '笔记 / 批注' : tab === 'text' ? '正文 / 规划' : '文献 / 对话'
          emptyText = colorFilter || chapterFilter
            ? `当前筛选下没有匹配的${tabLabel}（点上方筹码清除）`
            : `这里还没有可加入的${tabLabel}${catFilter === 'out' ? '（或都已在范围里）' : ''}`
        }
        items = list
        if (active >= items.length) active = items.length ? items.length - 1 : -1
        if (active < 0 && items.length) active = 0
        if (!qv && tab === 'related') {
          const sc = assistantScopeOfSession(s)
          rows.push(h('div', { class: 'wd-aw-picker-scopesum', dataset: { awPickerScopeSummary: '1' } },
            h('button', {
              class: 'wd-linkbtn', type: 'button', disabled: !sc.items.length, dataset: { awPickerScopeToggle: '1' },
              title: showInScope ? '收起已在范围的条目' : '查看已在范围的条目（只读，不占用勾选）',
              onClick: () => { if (!sc.items.length) return; showInScope = !showInScope; active = -1; paint() },
            }, `已在范围 ${sc.items.length} 项` + (sc.items.length ? ` · ${showInScope ? '收起' : '查看'}` : ''))))
        }
        for (let i = 0; i < list.length; i++) {
          const c = list[i]
          if (c.__action === 'bundle') {
            rows.push(h('div', {
              class: 'wd-aw-picker-row wd-aw-picker-bundle' + (i === active ? ' is-cur' : ''), role: 'option', dataset: { awPickBundle: '1', awPickIdx: String(i) },
              onMouseenter: () => { if (active !== i) { active = i; paintCur(); } setPreview('把「当前相关」里还没在范围里的材料一次性加入（读法按下方所选）') },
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
        setPreview(cur && cur.__action === 'bundle' ? '把「当前相关」里还没在范围里的材料一次性加入（读法按下方所选）' : catPrevText(cur))
      }

      function paintDrillBody() {
        const d = drill
        if (!d) return
        const rows = []
        if (d.loading) {
          bodyEl.replaceChildren(h('div', { class: 'wd-aw-picker-empty' }, '正在读取结构…'))
          return
        }
        if (d.error) {
          rows.push(h('div', { class: 'wd-aw-picker-empty' }, d.error))
          if (d.kind !== 'chat') rows.push(h('div', { class: 'wd-aw-picker-pg' },
            h('button', { class: 'wd-aw-mini-btn', type: 'button', onClick: () => addPickedAndClose([{ sourceType: d.kind, sourceId: d.id }]) }, '整篇加入范围')))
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
            ? `${sec.chars || 0} 字`
            : [`p.${sec.pageFrom}${sec.pageTo != null && sec.pageTo !== sec.pageFrom ? '–' + sec.pageTo : ''}`.trim(), `${sec.chars || 0} 字`].filter((x, j) => j === 0 ? sec.pageFrom != null : true).join(' · ')
          rows.push(h('div', {
            class: 'wd-aw-picker-sec' + (on ? ' is-on' : '') + (i === active ? ' is-cur' : ''), role: 'option', 'aria-selected': on ? 'true' : 'false',
            dataset: { awPickSec: sec.key },
            onMouseenter: () => { if (active !== i) { active = i; paintCur(); } setPreview(`${sec.title}\n${sec.head || ''}\n${sec.chars || 0} 字`) },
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
            h('button', { class: 'wd-aw-mini-btn', type: 'button', disabled: d.page <= 0, dataset: { awPickPrevPage: '1' }, onClick: () => { if (d.page > 0) { d.page--; active = 0; paint() } } }, '‹ 上页'),
            h('span', null, `第 ${d.page * 40 + 1}–${Math.min(total, d.page * 40 + 40)} 节 / 共 ${total} 节`),
            h('button', { class: 'wd-aw-mini-btn', type: 'button', disabled: d.page >= pages - 1, dataset: { awPickNextPage: '1' }, onClick: () => { if (d.page < pages - 1) { d.page++; active = 0; paint() } } }, '下页 ›')))
        }
        if (total > 1) {
          rows.push(h('div', { class: 'wd-aw-picker-pg' },
            h('button', { class: 'wd-aw-mini-btn', type: 'button', dataset: { awPickAllPage: '1' }, onClick: () => { for (const sec of vis) d.sel.add(sec.key); paint() } }, '本页全选'),
            h('button', { class: 'wd-aw-mini-btn', type: 'button', dataset: { awPickClearSel: '1' }, onClick: () => { d.sel.clear(); paint() } }, '清空勾选')))
        }
        bodyEl.replaceChildren(...rows)
        const cur = vis[active]
        setPreview(cur ? `${cur.title}\n${cur.head || ''}\n${cur.chars || 0} 字` : '勾选要精确限定的段落，再点「加入所选」')
      }

      function runBundle() {
        const s = liveSession()
        if (!s) { assistantPickerClose(); return }
        const quick = assistantPickerQuickCandidates(s).filter(c => !assistantPickerInScope(s, c.kind, c.id))
        if (!quick.length) { toast('当前相关材料都已在范围里', 'warn'); return }
        addPickedAndClose(quick.map(c => ({ sourceType: c.kind, sourceId: c.id })), `已加入当前相关 ${quick.length} 项（${roleLabel(role)}）`)
      }

      /* ── 底部：读法 + 主按钮 + 撤销 ── */
      function paintFoot() {
        const seg = h('div', { class: 'wd-aw-picker-seg', role: 'radiogroup', 'aria-label': '加入后的读法' },
          ...[['search', '按问题查找'], ['read', '每轮都读']].map(([val, label]) => h('button', {
            class: role === val ? 'is-on' : '', type: 'button', role: 'radio', 'aria-checked': role === val ? 'true' : 'false',
            dataset: { awPickerRole: val },
            title: val === 'read' ? '每轮都读：不靠关键词，每轮固定送入（选段按所选范围；最多 12 项）' : '按问题查找：提问时按关键词从这条里筛，不是全读',
            onClick: () => { role = val; S.ui.awStudio.scopeRole = val; paintFoot() },
          }, label)))
        if (drill) {
          const d = drill
          const n = d && d.sel ? d.sel.size : 0
          const foot = [
            seg,
            h('button', {
              class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', disabled: !(d && d.sel && n), dataset: { awPickerDrillAdd: '1' },
              title: '把勾选的小节 / 页段 / 消息作为一个定位条目加入范围',
              onClick: () => drillAdd(),
            }, n ? `加入所选（${n} 节）` : '先勾选要限定的段落'),
            h('div', { class: 'wd-aw-picker-hint' }, '↑↓ 选小节 · 空格 / Enter 勾选 · Esc 返回素材列表'),
          ]
          footEl.replaceChildren(...foot)
          return
        }
        const n = checked.size
        const addBtn = h('button', {
          class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', disabled: !n, dataset: { awPickerAdd: '1' },
          title: '把勾选的素材加入当前会话范围（加入后选择器保持打开，可继续加或撤销；⌘Enter 加入并关闭）',
          onClick: () => addChecked(false),
        }, n ? `已勾选 ${n} 项 · 加入范围` : '加入范围')
        const undoBtn = undoState
          ? h('button', { class: 'wd-aw-mini-btn', type: 'button', dataset: { awPickerUndo: '1' }, title: `撤销刚才加入的 ${undoState.count} 项`, onClick: () => undoLastAdd() }, '撤销加入')
          : null
        const line = justAdded && undoState ? ` · 刚加入 ${justAdded} 项，可撤销` : ''
        footEl.replaceChildren(
          seg,
          addBtn,
          undoBtn,
          h('div', { class: 'wd-aw-picker-hint' }, `↑↓ 选择 · Enter 勾选 / 取消 · ⌘Enter 加入并关闭 · 选段 › 下钻 · Esc 关闭${line}`),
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
              kind: String(x.kind || ''), id: String(x.id || ''), title: String(x.title || '未命名'),
              hint: String(x.hint || ''), snippet: String(x.snippet || ''), locator: String(x.locator || ''),
              ...(x.ocrNoise ? { ocrNoise: true } : {}), ...(x.duplicateRef ? { duplicateRef: true } : {}),
            })).filter(x => x.kind && x.id) : []
            searchState = { q: qv, loading: false, error: '', rows }
            if (String(searchIn.value || '').trim() === qv) { paintBody(); paintFoot() }
          }).catch(e => {
            if (seq !== searchSeq || closed) return
            searchState = { q: qv, loading: false, error: '服务器检索失败，已用本地候选：' + ((e && e.message) || String(e)), rows: assistantPickerLocalSearch(qv) }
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
        if (drill) { const sec = list[active]; if (sec) setPreview(`${sec.title}\n${sec.head || ''}\n${sec.chars || 0} 字`) }
        else { const c = list[active]; if (c) setPreview(c.__action === 'bundle' ? '把「当前相关」里还没在范围里的材料一次性加入（读法按下方所选）' : catPrevText(c)) }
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
        const dTitle = String(drillReq.title || assistantScopeResolveItem(drillReq.kind, drillReq.id) || '未命名')
        openDrill({ kind: drillReq.kind, id: drillReq.id, title: dTitle })
      } else {
        paint()
        try { searchIn.focus && searchIn.focus() } catch { /* ignore */ }
      }
    }