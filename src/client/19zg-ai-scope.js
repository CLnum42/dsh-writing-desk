/* ───────────────────────── 19zg：助手全屏工作台的「范围」模型与右栏账本 ─────────────────────────
     * 范围（scope）是会话级设置：{ v: 1, bounded, items: [{ kind, id, role }] }。
     *   - role = 'read'（精读）：不依赖查询词，固定把该来源前几段送进本轮参考；
     *   - role = 'search'（可检索）：只在检索时从这一来源里找；
     *   - bounded 为真且有条目时「只在本范围里找、只按本范围说」；空范围 = 不设范围（全项目可检索）。
     * 旧会话的 pins（钉住参考）在读取时并入范围（只读兼容）；下次保存范围后服务端清掉 pins。
     * 右栏账本四段：范围 / 本轮实际送入 / 此前对话 / 项目约定。 */

    const ASSISTANT_SCOPE_KIND_LABELS = {
      chapter: '正文', plan: '规划', note: '笔记', annotation: '批注', ref: '文献', chat: '历史对话',
    }
    const ASSISTANT_SCOPE_LIMIT = 60
    const ASSISTANT_SCOPE_READ_LIMIT = 12
    const ASSISTANT_SCOPE_LOC_LIMIT = 12

    /** 选段定位的归一化副本（ranges：字符区间 + 指纹头；msgs：对话消息序号闭区间）；无有效定位返回 null。 */
    function assistantScopeCopyLoc(loc) {
      if (!loc || typeof loc !== 'object' || Array.isArray(loc)) return null
      const label = String(loc.label || '').slice(0, 120)
      const ranges = (Array.isArray(loc.ranges) ? loc.ranges : []).slice(0, ASSISTANT_SCOPE_LOC_LIMIT * 2)
        .map(r => ({ start: Math.floor(Number(r && r.start)), end: Math.floor(Number(r && r.end)), head: String((r && r.head) || '').slice(0, 80) }))
        .filter(r => Number.isFinite(r.start) && Number.isFinite(r.end) && r.start >= 0 && r.end > r.start)
        .sort((a, b) => a.start - b.start || a.end - b.end)
        .slice(0, ASSISTANT_SCOPE_LOC_LIMIT)
      const msgs = (Array.isArray(loc.msgs) ? loc.msgs : []).slice(0, ASSISTANT_SCOPE_LOC_LIMIT * 2)
        .map(m => Array.isArray(m) && m.length >= 2 ? [Math.floor(Number(m[0])), Math.floor(Number(m[1]))] : null)
        .filter(m => m && Number.isFinite(m[0]) && Number.isFinite(m[1]) && m[0] >= 1 && m[1] >= m[0])
        .sort((a, b) => a[0] - b[0] || a[1] - b[1])
        .slice(0, ASSISTANT_SCOPE_LOC_LIMIT)
      if (!ranges.length && !msgs.length) return null
      return { label, ranges, msgs }
    }

    /** 同一来源的选段并集（补选段时合并 ranges / msgs，label 去重拼接）。 */
    function assistantScopeMergeLoc(a, b) {
      if (!a) return b
      if (!b) return a
      const rmap = new Map()
      for (const r of [...(a.ranges || []), ...(b.ranges || [])]) { const k = `${r.start}|${r.end}`; if (!rmap.has(k)) rmap.set(k, r) }
      const mmap = new Map()
      for (const m of [...(a.msgs || []), ...(b.msgs || [])]) { const k = `${m[0]}|${m[1]}`; if (!mmap.has(k)) mmap.set(k, m) }
      const labels = [...new Set(`${a.label || ''},${b.label || ''}`.split(/[,，、]/).map(x => x.trim()).filter(Boolean))]
      return assistantScopeCopyLoc({
        label: labels.join('、').slice(0, 120),
        ranges: [...rmap.values()].sort((x, y) => x.start - y.start || x.end - y.end),
        msgs: [...mmap.values()].sort((x, y) => x[0] - y[0] || x[1] - y[1]),
      })
    }

    /** 条目的唯一键：同一来源带不同选段算两条。 */
    function assistantScopeItemKey(it) {
      if (!it) return ''
      const loc = it.loc && typeof it.loc === 'object' ? it.loc : null
      return `${it.kind || it.sourceType || ''}|${it.id || it.sourceId || ''}|${loc ? JSON.stringify(loc) : ''}`
    }

    /** 会话当前范围（含旧版 pins 的只读并入）；旧 pins 并入时条目带 legacy 标记。 */
    function assistantScopeOfSession(session) {
      const out = { v: 1, bounded: true, items: [] }
      if (!session || typeof session !== 'object') return out
      const src = session.scope && typeof session.scope === 'object' ? session.scope : null
      if (src && Array.isArray(src.items)) {
        out.bounded = src.bounded !== false
        const seen = new Set()
        for (const it of src.items) {
          const kind = String((it && (it.kind || it.sourceType)) || '')
          const id = String((it && (it.id || it.sourceId)) || '')
          if (!ASSISTANT_SCOPE_KIND_LABELS[kind] || !id) continue
          const loc = assistantScopeCopyLoc(it && it.loc)
          const next = { kind, id, role: it.role === 'read' ? 'read' : 'search', ...(loc ? { loc } : {}) }
          const key = assistantScopeItemKey(next)
          if (seen.has(key)) continue
          seen.add(key)
          out.items.push(next)
          if (out.items.length >= ASSISTANT_SCOPE_LIMIT) break
        }
        return out
      }
      // 旧 pins（没有 scope 字段的会话）：按「可检索」并入，不改服务端数据，等作者下次编辑范围时再写回
      const pins = Array.isArray(session.pins) ? session.pins : []
      const seen = new Set()
      for (const p of pins) {
        const kind = String((p && p.sourceType) || '')
        const id = String((p && p.sourceId) || '')
        if (!ASSISTANT_SCOPE_KIND_LABELS[kind] || !id) continue
        const key = kind + '|' + id
        if (seen.has(key)) continue
        seen.add(key)
        out.items.push({ kind, id, role: 'search', legacy: true, title: String(p.title || '') })
      }
      return out
    }

    /** 发给 /assistant/retrieve 的范围载荷；空范围返回 null（不设范围）。 */
    function assistantScopePayload(session) {
      // 只发会话显式保存的 scope（旧 pins 仍走 pins 参数；不把旧 pins 伪装成本轮 scope）
      const raw = session && session.scope
      if (!raw || typeof raw !== 'object' || !Array.isArray(raw.items)) return null
      const sc = assistantScopeOfSession({ scope: raw })
      if (!sc.items.length) return null
      return { v: 1, bounded: sc.bounded !== false, items: sc.items.map(it => ({ kind: it.kind, id: it.id, role: it.role, ...(it.loc ? { loc: it.loc } : {}) })) }
    }

    /** 由「本轮对象」生成新会话的初始范围：③ 章节带本章、笔记对象带该笔记、多节带各章；全稿 / 项目不设范围。 */
    function assistantScopeFromObject(object) {
      const items = []
      const push = (kind, id) => { if (id && !items.some(x => x.kind === kind && x.id === id)) items.push({ kind, id, role: 'search' }) }
      if (object && typeof object === 'object') {
        if (['chapter', 'subtree', 'selection'].includes(object.kind)) push('chapter', object.targetId)
        else if (object.kind === 'chapters' && Array.isArray(object.targetIds)) for (const id of object.targetIds) push('chapter', id)
        else if (object.kind === 'note') push('note', object.targetId)
        else if (object.kind === 'note-group' && Array.isArray(object.targetIds)) for (const id of object.targetIds) push('note', id)
      }
      if (!items.length) return null
      return { v: 1, bounded: true, items: items.slice(0, ASSISTANT_SCOPE_LIMIT) }
    }

    /** 把范围条目解析成可读标题（优先用会话里旧 pins 带的标题，其次查已加载的项目数据）。 */
    function assistantScopeResolveItem(kind, id, legacyTitle) {
      const title = String(legacyTitle || '').trim()
      if (kind === 'chapter' || kind === 'plan') {
        const hit = findChapter(S.data.outline || [], id)
        const name = hit && hit.node ? String(hit.node.title || '未命名章节') : ''
        if (kind === 'plan') return name ? '规划 · ' + name : (title || '已删除的规划')
        return name || title || '已删除的正文'
      }
      if (kind === 'note' || kind === 'annotation') {
        const n = (S.data.notes || []).find(x => x && x.id === id)
        return (n && String(n.title || '').trim()) || title || '已删除的' + (ASSISTANT_SCOPE_KIND_LABELS[kind] || '笔记')
      }
      if (kind === 'ref') {
        const r = (S.data.refs || []).find(x => x && (x.key === id || x.id === id))
        return (r && String(r.title || '').trim()) || title || '已删除的文献'
      }
      if (kind === 'chat') {
        const list = (assistantV2State.workspace && Array.isArray(assistantV2State.workspace.sessions)) ? assistantV2State.workspace.sessions : []
        const sess = list.find(x => x && x.id === id)
        return (sess && String(sess.title || '').trim()) || title || '已删除的对话'
      }
      return title || String(id || '未命名')
    }

    /** 范围的一行摘要（给中栏输入框下的细芯片用）。 */
    function assistantScopeSummary(session) {
      const sc = assistantScopeOfSession(session)
      if (!sc.items.length) return '未设范围 · 全项目可检索'
      if (sc.bounded === false) return `范围 ${sc.items.length} 项 · 未限制（全项目可检索）`
      const readCount = sc.items.filter(x => x.role === 'read').length
      const locCount = sc.items.filter(x => x.loc).length
      return `范围 ${sc.items.length} 项${readCount ? ` · 必送 ${readCount}` : ''}${locCount ? ` · 选段 ${locCount}` : ''}`
    }

    /** 保存范围到会话（PATCH）；成功后更新本地工作区并返回 true。next 为 null 表示清空范围。 */
    async function assistantScopePatch(session, next) {
      const st = assistantV2State
      if (!session || !session.id || st.busy || !S.data.project) return false
      const pid = S.data.project.id
      st.busy = 'scope'
      st.error = ''
      try {
        const r = await updateAssistantSessionRequest(pid, session.id, { scope: next, baseRevision: st.workspace.revision })
        if (!assistantV2SameProject(pid)) return false
        st.workspace = r.workspace
        st.scopePreview = null
        if (typeof assistantScopeSchedulePreview === 'function') assistantScopeSchedulePreview(assistantV2ActiveSession(), 120)
        return true
      } catch (e) {
        st.error = '保存范围失败：' + ((e && e.message) || String(e))
        toast(st.error, 'err')
        return false
      } finally {
        if (assistantV2SameProject(pid)) { st.busy = ''; render() }
      }
    }

    function assistantScopeNext(session, mutate) {
      const sc = assistantScopeOfSession(session)
      const items = sc.items.map(it => ({ kind: it.kind, id: it.id, role: it.role, ...(it.loc ? { loc: it.loc } : {}) }))
      const out = mutate({ bounded: sc.bounded !== false, items })
      if (!out || !out.items.length) return null
      return { v: 1, bounded: out.bounded !== false, items: out.items.slice(0, ASSISTANT_SCOPE_LIMIT) }
    }

    function assistantScopeSetBounded(session, bounded) {
      const sc = assistantScopeOfSession(session)
      if (!sc.items.length) { toast('先添加范围条目，再开启「只在本范围检索」', 'warn'); return }
      assistantScopePatch(session, assistantScopeNext(session, cur => ({ ...cur, bounded: !!bounded })))
    }

    /** 切换某条目的读法（必送 / 备查）；必送超过上限时拒绝并提示。locKey 为空时作用于该来源的全部条目。 */
    function assistantScopeSetRole(session, kind, id, role, locKey) {
      const sc = assistantScopeOfSession(session)
      const nextRole = role === 'read' ? 'read' : 'search'
      const hit = it => it.kind === kind && it.id === id && (locKey === undefined || locKey === null
        ? true
        : locKey === '' ? !it.loc : assistantScopeItemKey(it).endsWith('|' + locKey))
      const readNow = sc.items.filter(x => x.role === 'read' && !hit(x)).length
      if (nextRole === 'read' && readNow + sc.items.filter(x => hit(x)).length > ASSISTANT_SCOPE_READ_LIMIT) {
        toast(`必送最多 ${ASSISTANT_SCOPE_READ_LIMIT} 项，其余请设为备查`, 'warn')
        return
      }
      const next = sc.items.map(it => ({ kind: it.kind, id: it.id, role: hit(it) ? nextRole : it.role, ...(it.loc ? { loc: it.loc } : {}) }))
      assistantScopePatch(session, { ...assistantScopePayload(session) || { v: 1, bounded: true, items: [] }, items: next })
    }

    function assistantScopeRemove(session, kind, id, locKey) {
      const sc = assistantScopeOfSession(session)
      const isTarget = it => it.kind === kind && it.id === id && (locKey === undefined || locKey === null
        ? true
        : locKey === '' ? !it.loc : assistantScopeItemKey(it).endsWith('|' + locKey))
      const items = sc.items.filter(it => !isTarget(it)).map(it => ({ kind: it.kind, id: it.id, role: it.role, ...(it.loc ? { loc: it.loc } : {}) }))
      assistantScopePatch(session, items.length ? { v: 1, bounded: sc.bounded !== false, items } : null)
    }

    /** 把选择器里勾选 / 选段的候选并入范围：同一来源只留一条（补选段合并 locator，读法保留原值）；超过 60 项截断。 */
    async function assistantScopeAddPicked(session, picked, role) {
      const sc = assistantScopeOfSession(session)
      const items = sc.items.map(it => ({ kind: it.kind, id: it.id, role: it.role, ...(it.loc ? { loc: it.loc } : {}) }))
      let readCount = items.filter(x => x.role === 'read').length
      let added = 0
      let downgraded = 0
      for (const p of (Array.isArray(picked) ? picked : [])) {
        const kind = String(p && (p.sourceType || p.kind) || '')
        const id = String(p && (p.sourceId || p.id) || '')
        if (!ASSISTANT_SCOPE_KIND_LABELS[kind] || !id) continue
        const loc = assistantScopeCopyLoc(p && p.loc)
        const prev = items.find(x => x.kind === kind && x.id === id)
        if (prev) {
          if (loc && prev.loc) {
            const merged = assistantScopeMergeLoc(prev.loc, loc)
            if (JSON.stringify(merged) !== JSON.stringify(prev.loc)) { prev.loc = merged; added++ }
          }
          continue
        }
        if (items.length >= ASSISTANT_SCOPE_LIMIT) break
        let r = role === 'read' ? 'read' : 'search'
        if (r === 'read') {
          if (readCount >= ASSISTANT_SCOPE_READ_LIMIT) { r = 'search'; downgraded++ } else readCount++
        }
        items.push({ kind, id, role: r, ...(loc ? { loc } : {}) })
        added++
      }
      if (!added) { toast('所选条目都已在范围里', 'warn'); return false }
      const ok = await assistantScopePatch(session, { v: 1, bounded: sc.bounded !== false, items })
      if (ok) toast(`已加入范围 ${added} 项${downgraded ? `（必送已满 ${ASSISTANT_SCOPE_READ_LIMIT} 项，其余按备查）` : ''}`)
      return ok
    }

    /* ── 右栏账本渲染 ── */

    function assistantScopeKindLabel(kind) { return ASSISTANT_SCOPE_KIND_LABELS[kind] || '来源' }

    function assistantScopeAddButton(session) {
      return h('button', {
        class: 'wd-aw-scope-addbtn', type: 'button', dataset: { awScopeAdd: '1' },
        title: '打开素材选择器：当前相关 / 搜索 / 选段下钻',
        onClick: e => assistantPickerOpen(session, { anchor: e && e.currentTarget }),
      }, '＋ 添加素材')
    }

    function assistantStudioScopeRow(session, item) {
      const title = assistantScopeResolveItem(item.kind, item.id, item.title)
      const locKey = item.loc ? JSON.stringify(item.loc) : ''
      const locLabel = item.loc ? String(item.loc.label || '已选段') : ''
      const drillable = typeof assistantPickerDrillable === 'function' && assistantPickerDrillable(item.kind)
      let stale = null
      const pv = assistantV2State.scopePreview
      if (pv && pv.key === assistantScopeViewKey(session) && pv.data && Array.isArray(pv.data.items)) {
        const hit = pv.data.items.find(x => x.kind === item.kind && x.id === item.id && !!x.loc === !!item.loc)
        if (hit && hit.stale) stale = hit
      }
      const openDrill = e => {
        if (e && e.stopPropagation) e.stopPropagation()
        assistantPickerOpen(session, { anchor: e && e.currentTarget, drill: { kind: item.kind, id: item.id, title } })
      }
      const nextRole = item.role === 'read' ? 'search' : 'read'
      const roleBtn = h('button', {
        class: 'wd-aw-scope-actbtn', type: 'button', dataset: { awScopeItemRole: `${item.kind}|${item.id}|${nextRole}` },
        title: nextRole === 'read' ? '设为必送：每轮固定送入，不靠关键词（最多 12 项）' : '改为备查：提问时按关键词从这类材料里找',
        onClick: e => { if (e && e.stopPropagation) e.stopPropagation(); assistantScopeSetRole(session, item.kind, item.id, nextRole, locKey) },
      }, nextRole === 'read' ? '设为必送' : '改为备查')
      const openTitle = e => {
        if (e && e.stopPropagation) e.stopPropagation()
        const ref = { sourceType: item.kind, sourceId: item.id, title, ...(item.loc ? { locator: locLabel } : {}) }
        if (item.kind === 'chat') {
          if (S.ui.assistantFull && typeof assistantStudioPickSession === 'function') assistantStudioPickSession(item.id)
          return
        }
        if (typeof assistantCardOpen === 'function' && typeof assistantRefCardSupports === 'function' && assistantRefCardSupports(ref)) assistantCardOpen(ref, e && e.currentTarget)
      }
      return h('div', { class: 'wd-aw-scope-row' + (stale ? ' is-warn' : ''), dataset: { awScopeItem: `${item.kind}|${item.id}` } },
        h('div', { class: 'wd-aw-scope-rowtop' },
          h('span', { class: 'wd-aw-ref-kind' }, assistantScopeKindLabel(item.kind)),
          h('button', { class: 'wd-aw-scope-title is-link', type: 'button', title: '在右栏看原文', onClick: openTitle }, title + (item.legacy ? '（旧钉住）' : '')),
          h('button', {
            class: 'wd-aw-scope-x', type: 'button', title: '移出范围', 'aria-label': `移出范围：${title}`, dataset: { awScopeRemove: `${item.kind}|${item.id}` },
            onClick: e => { if (e && e.stopPropagation) e.stopPropagation(); assistantScopeRemove(session, item.kind, item.id, locKey) },
          }, '×'),
        ),
        stale ? h('div', { class: 'wd-aw-scope-stale' },
          `选段定位已失效${stale.staleReason ? '（' + stale.staleReason + '）' : ''}，本轮会跳过：`,
          h('button', { class: 'wd-aw-scope-ext-btn', type: 'button', dataset: { awScopeReLoc: `${item.kind}|${item.id}` }, onClick: openDrill }, '重选段')) : null,
        h('div', { class: 'wd-aw-scope-rowfoot' },
          item.loc
            ? h('span', { class: 'wd-aw-scope-rowloc', dataset: { awScopeLoc: locLabel }, title: '只把所选段落送入 / 纳入检索，其余部分不读' },
                h('span', { class: 'wd-aw-scope-itemloc' }, `选段 · ${locLabel}`),
                drillable ? h('button', { class: 'wd-aw-scope-linkbtn', type: 'button', title: '再选另外几节，合并进这条', dataset: { awScopeMoreLoc: `${item.kind}|${item.id}` }, onClick: openDrill }, '补选段') : null)
            : h('span', { class: 'wd-aw-scope-rowsub' }, item.kind === 'chat' ? '所选消息' : '整篇'),
          h('span', { class: 'wd-aw-scope-rowacts' },
            !item.loc && drillable ? h('button', { class: 'wd-aw-scope-linkbtn', type: 'button', title: '只读这篇的某几节', dataset: { awScopePickLoc: `${item.kind}|${item.id}` }, onClick: openDrill }, '选段') : null,
            roleBtn,
          ),
        ),
      )
    }

    /** 范围列表按读法分组：必送（每轮固定送入）在上，备查（按问题关键词检索）在下。 */
    function assistantStudioScopeGroup(session, role, items) {
      const on = role === 'read'
      return h('div', { class: 'wd-aw-scope-group', dataset: { awScopeGroup: role } },
        h('div', { class: 'wd-aw-scope-grouphead' },
          h('span', { class: 'wd-aw-scope-gname' }, on ? '必送' : '备查', h('span', { class: 'wd-aw-scope-gn' }, String(items.length))),
          h('span', { class: 'wd-aw-scope-ghint' }, on ? '每轮固定送入' : '按问题关键词检索')),
        h('div', { class: 'wd-aw-scope-list' }, ...items.map(it => assistantStudioScopeRow(session, it))),
      )
    }

    function assistantStudioScopeSection(session) {
      if (!session) {
        return h('div', { class: 'wd-aw-led-sec-body' }, h('div', { class: 'wd-aw-led-hint' }, '还没有当前对话：新建一个对话后，再添加要参考的素材。'))
      }
      const sc = assistantScopeOfSession(session)
      const items = sc.items
      const readItems = items.filter(it => it.role === 'read')
      const searchItems = items.filter(it => it.role !== 'read')
      const bounded = items.length ? sc.bounded !== false : false
      const toggle = h('label', { class: 'wd-aw-scope-bound' + (items.length ? '' : ' is-off'), title: items.length ? '开启后：只在范围里找资料，范围外的内容不会送进模型' : '还没有范围条目：当前全项目可检索' },
        h('input', {
          type: 'checkbox', checked: bounded, disabled: !items.length, dataset: { awScopeBound: '1' },
          onChange: e => { if (e && e.target) assistantScopeSetBounded(session, !!e.target.checked) },
        }),
        h('span', null, '只在范围内检索与回答'),
      )
      const quick = items.length ? [] : assistantPickerQuickCandidates(session).filter(c => !assistantPickerInScope(session, c.kind, c.id))
      const empty = !items.length ? h('div', { class: 'wd-aw-scope-empty', dataset: { awScopeEmpty: '1' } },
        h('div', { class: 'wd-aw-scope-empty-t' }, '还没有参考材料'),
        h('div', { class: 'wd-aw-scope-empty-s' }, '未设范围时，助手会从整个项目里检索。添加正文、笔记或文献后，只依据这些材料回答，范围外的内容不会送进模型。'),
        quick.length ? h('button', {
          class: 'wd-aw-scope-quick', type: 'button', dataset: { awScopeQuickAdd: '1' },
          title: '把当前章节、规划、挂接笔记等一并加入范围（按备查）',
          onClick: () => assistantScopeAddPicked(session, quick.map(c => ({ sourceType: c.kind, sourceId: c.id })), 'search'),
        }, `一键加入当前相关（${quick.length} 项）`) : null,
      ) : null
      return h('div', { class: 'wd-aw-led-sec-body wd-aw-scope-sec' },
        empty,
        readItems.length ? assistantStudioScopeGroup(session, 'read', readItems) : null,
        searchItems.length ? assistantStudioScopeGroup(session, 'search', searchItems) : null,
        items.length ? h('div', { class: 'wd-aw-scope-optrow' }, toggle) : null,
        items.length && sc.bounded === false ? h('div', { class: 'wd-aw-led-hint' }, '范围只作加权，仍会检索范围外的材料。') : null,
        assistantPresetBarNode(session),
        h('div', { class: 'wd-aw-scope-pre-head' }, h('span', null, '本轮将送入'), h('span', { class: 'wd-aw-scope-pre-tag' }, '发送前预检')),
        h('div', { class: 'wd-aw-preflight-host', dataset: { awPreflightHost: '1' } }, assistantScopePreviewNode(session)),
      )
    }

    /** 账本「本轮实际送入」：来自最近一条带 refs 回执的回答消息。 */
    function assistantStudioReceiptSection(session) {
      const latest = assistantV2RefMessage ? assistantV2RefMessage(session) : null
      const msgs = session && Array.isArray(session.messages) ? session.messages : []
      const pickedId = S.ui.assistantFull && S.ui.awStudio && S.ui.awStudio.receiptMsgId ? String(S.ui.awStudio.receiptMsgId) : ''
      const picked = pickedId ? msgs.find(m => m && m.id === pickedId && Array.isArray(m.refs) && m.refs.length) || null : null
      const target = picked || latest
      const refs = target && Array.isArray(target.refs) ? target.refs : []
      const included = refs.filter(r => r && r.included === true)
      const omitted = refs.length - included.length
      const chars = included.reduce((n, r) => n + (Number(r.chars) || 0), 0)
      if (!refs.length) {
        return h('div', { class: 'wd-aw-led-sec-body' }, h('div', { class: 'wd-aw-led-hint' }, '还没有发送过问题。发出后这里会列出这一轮模型实际读到的片段、字数与被省略的候选。'))
      }
      const cap = 8000
      const ratio = Math.min(1, chars / cap)
      const bar = h('div', { class: 'wd-aw-budget' + (ratio > 0.9 ? ' is-warn' : ''), role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(cap), 'aria-valuenow': String(chars), 'aria-label': '本轮参考预算' },
        h('span', { class: 'wd-aw-budget-fill', style: { width: Math.round(ratio * 100) + '%' } }))
      const citeNos = assistantV2RefCiteNumbers(refs)
      const nodes = []
      const attachCount = refs.filter(r => r && r.origin === 'attach').length
      let attachHead = false
      let normalHead = false
      refs.forEach((r, i) => {
        const isAttach = !!(r && r.origin === 'attach')
        if (attachCount && isAttach && !attachHead) { attachHead = true; nodes.push(h('div', { class: 'wd-aw-ref-group' }, '本轮附加')) }
        if (attachCount && !isAttach && !normalHead) { normalHead = true; nodes.push(h('div', { class: 'wd-aw-ref-group' }, '范围 / 检索')) }
        nodes.push(assistantV2RefNode(r, citeNos[i]))
      })
      return h('div', { class: 'wd-aw-led-sec-body' },
        picked ? h('div', { class: 'wd-aw-receipt-turn' },
          h('span', null, `正在看较早一轮的回执${target.at ? ' · ' + fmtTime(target.at) : ''}`),
          h('button', { class: 'wd-linkbtn', type: 'button', dataset: { awReceiptBack: '1' }, onClick: () => { S.ui.awStudio.receiptMsgId = ''; render() } }, '回到最近一轮'),
        ) : null,
        h('div', { class: 'wd-aw-led-meta' }, `已送入 ${included.length} 段 · ${chars} 字 / 8,000${omitted ? ` · 省略 ${omitted}` : ''}`),
        bar,
        h('div', { class: 'wd-aw-ref-list' }, ...nodes),
        h('div', { class: 'wd-aw-led-hint' }, '模型只看到这里标「已发送」的片段；回答里的 [R#] 与上面编号一一对应，点开可在右栏看原文。'),
      )
    }

    /** 点中栏某条用户消息的「本轮参考 N 条」：右栏回到账本并显示那一轮的回执（不清空范围）。 */
    function assistantStudioPickReceipt(msgId) {
      if (!S.ui.assistantFull) return
      const ui = S.ui.awStudio
      ui.cardStack = []
      ui.cardRestore = null
      ui.receiptMsgId = String(msgId || '')
      const restore = ui.cardRestore
      void restore
      render()
    }

    /** 账本「此前对话」：最近 8 轮随提问一并送入（与后端 prompt 口径一致）。 */
    function assistantStudioHistorySection(session) {
      const msgs = session && Array.isArray(session.messages) ? session.messages : []
      const withContent = msgs.filter(m => m && (m.role === 'user' || m.role === 'assistant') && String(m.content || '').trim())
      const lastQuestion = [...withContent].reverse().find(m => m.role === 'user')
      const history = lastQuestion ? withContent.slice(0, withContent.indexOf(lastQuestion)).slice(-8) : []
      if (!msgs.length) return h('div', { class: 'wd-aw-led-sec-body' }, h('div', { class: 'wd-aw-led-hint' }, '新会话：还没有此前的对话。'))
      if (!history.length) {
        return h('div', { class: 'wd-aw-led-sec-body' }, h('div', { class: 'wd-aw-led-hint' }, `这是第一轮（共 ${msgs.length} 条消息）。以后每轮会自动带上最近 8 轮对话作为上下文。`))
      }
      const rows = history.map(m => h('div', { class: 'wd-aw-led-histrow' },
        h('span', { class: 'wd-aw-led-histrole' }, m.role === 'user' ? '作者' : '助手'),
        h('span', { class: 'wd-aw-led-histtext' }, String(m.content || '').replace(/\s+/g, ' ').slice(0, 120)),
      ))
      return h('div', { class: 'wd-aw-led-sec-body' },
        h('div', { class: 'wd-aw-led-meta' }, `最近 ${history.length} 轮对话会随本轮提问一并送入`),
        h('div', { class: 'wd-aw-led-histlist' }, ...rows),
        h('div', { class: 'wd-aw-led-hint' }, '只带最近 8 轮、每轮截前 500 字；更早的内容可用左栏回到那段对话，或让它重整成笔记。'),
      )
    }

    /** 账本「项目约定」：已确认的写作约定（M#）；可打开原弹窗管理。 */
    function assistantStudioConventionsSection() {
      const list = Array.isArray(assistantV2State.memories) ? assistantV2State.memories.filter(m => m && String(m.text || '').trim()) : []
      const head = h('div', { class: 'wd-aw-led-row' },
        h('span', { class: 'wd-aw-led-meta' }, list.length ? `已确认 ${list.length} 条 · 随每轮送入` : '还没有项目约定'),
        h('button', { class: 'wd-aw-mini-btn', type: 'button', dataset: { awMemOpen: '1' }, title: '查看 / 编辑项目约定', onClick: () => assistantV2OpenMemoryDialog() }, '管理…'))
      return h('div', { class: 'wd-aw-led-sec-body' }, head,
        list.length ? h('div', { class: 'wd-aw-led-histlist' }, ...list.slice(0, 12).map(m => h('div', { class: 'wd-aw-led-histrow' },
          h('span', { class: 'wd-aw-led-histrole' }, '约定'),
          h('span', { class: 'wd-aw-led-histtext' }, String(m.text || '').replace(/\s+/g, ' ').slice(0, 120)),
        ))) : h('div', { class: 'wd-aw-led-hint' }, '角色、术语、写作要求等约定会随每轮送入，但它不是证据；需要改口径时写进这里。'),
      )
    }

    function assistantStudioLedgerSection(key, title, meta, body, open, headAction) {
      const head = key === 'scope'
        ? h('div', { class: 'wd-aw-led-sec-h wd-aw-scope-head' },
            h('span', { class: 'wd-aw-led-sec-t' }, title),
            h('span', { class: 'wd-aw-led-sec-n' }, meta),
            headAction || null)
        : h('button', {
            class: 'wd-aw-led-sec-h', type: 'button', 'aria-expanded': open ? 'true' : 'false', dataset: { awLedToggle: key },
            onClick: () => {
              const st = S.ui.awStudio
              if (key === 'receipt') st.receiptOpen = !st.receiptOpen
              else if (key === 'history') st.historyOpen = !st.historyOpen
              else if (key === 'conventions') st.conventionOpen = !st.conventionOpen
              render()
            },
          },
          h('span', { class: 'wd-aw-led-sec-t' }, title),
          h('span', { class: 'wd-aw-led-sec-n' }, meta),
          h('span', { class: 'wd-aw-led-sec-caret', 'aria-hidden': 'true' }, open ? '▴' : '▾'),
        )
      return h('section', { class: 'wd-aw-led-sec' + (open ? '' : ' is-closed'), dataset: { awLedSec: key } }, head, open ? body : null)
    }

    /** 全屏工作台右栏：上下文账本（参考范围 / 本轮实际送入 / 此前对话 / 项目约定）。 */
    function assistantStudioLedger(session) {
      const st = S.ui.awStudio
      const sc = assistantScopeOfSession(session)
      const readCount = sc.items.filter(x => x.role === 'read').length
      assistantScopeSchedulePreview(session, 200)
      return h('aside', { class: 'wd-aw-st-right', dataset: { awCol: 'right' }, 'aria-label': '上下文范围与账本' },
        h('div', { class: 'wd-aw-led' },
          assistantStudioLedgerSection('scope', '参考范围', sc.items.length ? `${sc.items.length} 项${readCount ? ` · 必送 ${readCount}` : ''}` : '未添加', assistantStudioScopeSection(session), true, session ? assistantScopeAddButton(session) : null),
          assistantStudioLedgerSection('receipt', '本轮实际送入', '回执', assistantStudioReceiptSection(session), st.receiptOpen !== false),
          assistantStudioLedgerSection('history', '此前对话', '最近 8 轮', assistantStudioHistorySection(session), st.historyOpen === true),
          assistantStudioLedgerSection('conventions', '项目约定', 'M#', assistantStudioConventionsSection(), st.conventionOpen === true),
        ),
      )
    }