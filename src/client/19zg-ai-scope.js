/* ───────────────────────── 19zg：助手全屏工作台的「范围」模型与右栏账本 ─────────────────────────
     * 范围（scope）是会话级设置：{ v: 1, bounded, items: [{ kind, id, role }] }。
     *   - role = 'read'（精读）：不依赖查询词，固定把该来源前几段送进本轮参考；
     *   - role = 'search'（可检索）：只在检索时从这一来源里找；
     *   - bounded 为真且有条目时「只在本范围里找、只按本范围说」；空范围 = 不读笔记（新助手发送按 context.sources 严格限定，不再回落到全项目检索）。
     * 旧会话的 pins（钉住参考）在读取时并入范围（只读兼容）；下次保存范围后服务端清掉 pins。
     * 右栏「本轮上下文」面板的模型与动作；渲染在 19zn。 */

    const ASSISTANT_SCOPE_KIND_LABEL_KEYS = { chapter: 'aiScope.kindChapter', plan: 'aiScope.kindPlan', note: 'aiScope.kindNote', annotation: 'aiScope.kindAnnotation', ref: 'aiScope.kindRef', chat: 'aiScope.kindChat' }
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
    /** 范围条目的旧口径归一：旧 kind:'annotation' 留在旧口径（不再算来源）；笔记条目按 id 对齐。 */
    function assistantScopeNormalizeTarget(kind, id) {
      const sid = String(id || '')
      if (!sid) return { kind, id: '' }
      if (kind !== 'annotation' && kind !== 'note') return { kind, id: sid }
      if (kind === 'annotation') return { kind: 'annotation', id: sid }
      return { kind: 'note', id: sid }
    }
    /** 历史会话里被自动剔除的文献批注来源数（kind=note 但指向 zotero-annotations，或旧 kind=annotation）。 */
    function assistantScopePrunedAnnotationCount(session) {
      const raw = session && session.scope && Array.isArray(session.scope.items) ? session.scope.items : []
      const notes = Array.isArray(S.data.notes) ? S.data.notes : []
      let n = 0
      for (const it of raw) {
        if (!it) continue
        const kind = String(it.kind || it.sourceType || '')
        const id = String(it.id || it.sourceId || '')
        if (!id) continue
        if (kind === 'annotation') { n += 1; continue }
        if (kind !== 'note') continue
        const note = notes.find(x => x && String(x.id) === id)
        if (note && !assistantSourceNoteEligible(note)) n += 1
      }
      return n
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
          const rawKind = String((it && (it.kind || it.sourceType)) || '')
          const rawId = String((it && (it.id || it.sourceId)) || '')
          const norm = assistantScopeNormalizeTarget(rawKind, rawId)
          const kind = norm.kind
          const id = norm.id
          if (!ASSISTANT_SCOPE_KIND_LABEL_KEYS[kind] || !id) continue
          if (kind === 'annotation') continue
          if (kind === 'note') {
            const note = (Array.isArray(S.data.notes) ? S.data.notes : []).find(x => x && String(x.id) === id)
            if (note && !assistantSourceNoteEligible(note)) continue
          }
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
        const rawKind = String((p && p.sourceType) || '')
        const rawId = String((p && p.sourceId) || '')
        const norm = assistantScopeNormalizeTarget(rawKind, rawId)
        const kind = norm.kind
        const id = norm.id
        if (!ASSISTANT_SCOPE_KIND_LABEL_KEYS[kind] || !id) continue
        if (kind === 'annotation') continue
        if (kind === 'note') {
          const note = (Array.isArray(S.data.notes) ? S.data.notes : []).find(x => x && String(x.id) === id)
          if (note && !assistantSourceNoteEligible(note)) continue
        }
        const key = kind + '|' + id
        if (seen.has(key)) continue
        seen.add(key)
        out.items.push({ kind, id, role: 'search', legacy: true, title: String(p.title || '') })
      }
      return out
    }
    /** 能否作为「来源」的笔记：只收「我的笔记」，排除旧逐条批注（zotero-annotation）与文献批注快照（zotero-annotations）。 */
    function assistantSourceNoteEligible(n) { return !!n && n.kind !== 'zotero-annotation' && n.kind !== 'zotero-annotations' }

    /** 当前已选来源（只保留仍存在且可作为来源的笔记；旧版批注 / 文献 / 对话 / 写作条目不再算来源）。 */
    function assistantScopeSourceItems(session) {
      const byId = new Map((Array.isArray(S.data.notes) ? S.data.notes : []).map(n => [String(n && n.id), n]))
      return assistantScopeOfSession(session).items.filter(it => {
        if (it.kind !== 'note') return false
        const n = byId.get(String(it.id))
        return assistantSourceNoteEligible(n)
      })
    }

    /** 旧版范围载荷（供 P2 检索 / 旧测试兼容）= 勾选的研究笔记 + 当前写作上下文；都没有时返回 null。新助手对话发送不再用它检索全项目。 */
    function assistantScopePayload(session) {
      const raw = session && session.scope
      const rawNotes = raw && typeof raw === 'object' && Array.isArray(raw.items)
        ? assistantScopeOfSession({ scope: raw }).items.filter(it => it.kind === 'note')
        : []
      const noteById = new Map((Array.isArray(S.data.notes) ? S.data.notes : []).map(n => [String(n && n.id), n]))
      const notes = rawNotes.filter(it => assistantSourceNoteEligible(noteById.get(String(it.id))))
      const object = typeof assistantV2CurrentObject === 'function' ? assistantV2CurrentObject() : null
      const writing = typeof assistantWritingContextItems === 'function' ? assistantWritingContextItems(object) : []
      const items = []
      const seen = new Set()
      const add = it => {
        const key = it.kind + '|' + it.id
        if (!it.id || seen.has(key) || items.length >= ASSISTANT_SCOPE_LIMIT) return
        seen.add(key)
        items.push(it)
      }
      for (const it of notes) add({ kind: 'note', id: it.id, role: it.role === 'read' ? 'read' : 'search', ...(it.loc ? { loc: it.loc } : {}) })
      for (const it of writing) add({ kind: it.kind, id: it.id, role: 'search' })
      if (!items.length) return null
      // 来源只读所选笔记；写作上下文自动并入，不算来源。
      return { v: 1, bounded: true, items }
    }

    /** 由「本轮对象」生成新会话的初始来源：只把笔记对象（或笔记组）当初选来源；章节 / 全稿的写作上下文自动带入，不写进来源。 */
    function assistantScopeFromObject(object) {
      const items = []
      const pushNote = id => {
        const sid = String(id || '')
        if (!sid || items.some(x => x.kind === 'note' && x.id === sid)) return
        const n = (S.data.notes || []).find(x => x && String(x.id) === sid)
        if (!assistantSourceNoteEligible(n)) return
        items.push({ kind: 'note', id: sid, role: 'search' })
      }
      if (object && typeof object === 'object') {
        if (object.kind === 'note') pushNote(object.targetId)
        else if (object.kind === 'note-group' && Array.isArray(object.targetIds)) for (const id of object.targetIds) pushNote(id)
      }
      if (!items.length) return null
      return { v: 1, bounded: true, items: items.slice(0, ASSISTANT_SCOPE_LIMIT) }
    }

    function assistantScopeKindLabel(kind) { return ASSISTANT_SCOPE_KIND_LABEL_KEYS[kind] ? tr(ASSISTANT_SCOPE_KIND_LABEL_KEYS[kind]) : tr('aiScope.kindSource') }

    /** 客户端统一素材显示名映射（与服务端 buildRetrievalIndex / scope preview 同一份规则）。 */
    function assistantMaterialClientTitleMap() {
      const flat = flattenOutline(S.data.outline || [])
      const nums = numberingOf(S.data.outline || [])
      const chapters = flat.map(({ node }) => ({ ...node, __num: (nums.get(node.id) || {}).number || '' }))
      return buildMaterialTitleMap({ notes: S.data.notes || [], refs: S.data.refs || [], chapters })
    }

    /** 某个素材的统一显示名与质量元数据（OCR / 重复文献 / 颜色 / 页码）。 */
    function assistantMaterialClientMeta(kind, id) {
      const map = assistantMaterialClientTitleMap()
      const key = kind === 'note' ? 'note' : kind === 'annotation' ? 'annotation' : kind === 'ref' ? 'ref' : (kind === 'chapter' || kind === 'plan') ? kind : ''
      if (!key) return { title: '', meta: null }
      const hit = map.get(`${key}|${String(id || '')}`) || null
      return { title: hit ? hit.title : '', meta: hit }
    }

    /** 把范围条目解析成可读标题（优先用会话里旧 pins 带的标题，其次查已加载的项目数据）。 */
    function assistantScopeResolveItem(kind, id, legacyTitle) {
      const title = String(legacyTitle || '').trim()
      if (kind === 'chapter' || kind === 'plan') {
        const hit = findChapter(S.data.outline || [], id)
        const name = hit && hit.node ? String(hit.node.title || tr('outline.untitledChapter')) : ''
        const displayed = (hit && hit.node) ? (assistantMaterialClientMeta(kind, id).title || name) : ''
        if (kind === 'plan') return displayed ? tr('aiScope.plan', { displayed: (displayed) }) : (title || tr('aiScope.deletedPlan'))
        return displayed || title || tr('aiScope.deletedBody')
      }
      if (kind === 'note' || kind === 'annotation') {
        const n = (S.data.notes || []).find(x => x && x.id === id)
        if (n) {
          const shown = assistantMaterialClientMeta(kind, id).title
          if (shown) return shown
          return String(n.title || '').trim() || title || tr('aiScope.untitledKind', { kind: assistantScopeKindLabel(kind) })
        }
        return title || tr('aiScope.deletedKind', { kind: assistantScopeKindLabel(kind) })
      }
      if (kind === 'ref') {
        const r = (S.data.refs || []).find(x => x && (x.key === id || x.id === id))
        if (r) return assistantMaterialClientMeta('ref', id).title || String(r.title || '').trim() || title || tr('aiScope.deletedReference')
        return title || tr('aiScope.deletedReference')
      }
      if (kind === 'chat') {
        const list = (assistantV2State.workspace && Array.isArray(assistantV2State.workspace.sessions)) ? assistantV2State.workspace.sessions : []
        const sess = list.find(x => x && x.id === id)
        return (sess && String(sess.title || '').trim()) || title || tr('aiScope.deletedChat')
      }
      return title || String(id || tr('export.untitled'))
    }

    /** 范围的一行摘要（给中栏输入框下的细芯片用）：只计研究笔记，写作上下文不计入来源。 */
    function assistantScopeSummary(session) {
      const items = assistantScopeSourceItems(session)
      const atts = Array.isArray(assistantV2State.attachments) ? assistantV2State.attachments.length : 0
      const object = typeof assistantV2CurrentObject === 'function' ? assistantV2CurrentObject() : null
      const writing = typeof assistantWritingContextLabel === 'function' ? assistantWritingContextLabel(object) : ''
      if (!items.length) return `${atts ? `仅这一轮 ${atts} 条 · ` : ''}${writing ? `写作上下文：${writing}` : '未选来源 · 不读笔记'}`
      const keys = new Set(items.map(x => 'note|' + x.id))
      const locCount = items.filter(x => x.loc).length
      return tr('aiScope.text2', { n: (keys.size), v2: (locCount ? tr('aiScope.text', { locCount: (locCount) }) : ''), v3: (atts ? tr('aiScope.forThisTurn', { atts: (atts) }) : '') })
    }

    /** 范围改动的撤销快照（只保留最近一次；按会话 id 隔离）。 */
    function assistantScopeCloneRawScope(session) {
      const raw = session && session.scope && typeof session.scope === 'object' ? session.scope : null
      return raw ? JSON.parse(JSON.stringify(raw)) : null
    }

    /** 保存范围到会话（PATCH）；成功后更新本地工作区并返回 true。next 为 null 表示清空范围。
     *  opts.undoLabel：成功后记下本次改动前的快照，供右栏「撤销」；opts.clearUndo：撤销后清掉撤销条。 */
    async function assistantScopePatch(session, next, opts) {
      const st = assistantV2State
      if (!session || !session.id || st.busy || !S.data.project) return false
      const pid = S.data.project.id
      const before = assistantScopeCloneRawScope(session)
      st.busy = 'scope'
      st.error = ''
      try {
        const r = await updateAssistantSessionRequest(pid, session.id, { scope: next, baseRevision: st.workspace.revision })
        if (!assistantV2SameProject(pid)) return false
        st.workspace = r.workspace
        st.scopePreview = null
        if (S.ui.awStudio) {
          if (opts && opts.clearUndo) S.ui.awStudio.scopeUndo = null
          else if (opts && opts.undoLabel) {
            S.ui.awStudio.scopeUndo = { sessionId: String(session.id), label: String(opts.undoLabel), scope: before }
          }
        }
        if (typeof assistantScopeSchedulePreview === 'function') assistantScopeSchedulePreview(assistantV2ActiveSession(), 120)
        return true
      } catch (e) {
        st.error = tr('aiScope.failedSaveScope', { v1: (((e && e.message) || String(e))) })
        toast(st.error, 'err')
        return false
      } finally {
        if (assistantV2SameProject(pid)) { st.busy = ''; render(); if (typeof assistantSourceRepaint === 'function') assistantSourceRepaint() }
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
      if (!sc.items.length) { toast(tr('aiScope.addScopeItemsFirstThen'), 'warn'); return }
      assistantScopePatch(session, assistantScopeNext(session, cur => ({ ...cur, bounded: !!bounded })),
        { undoLabel: bounded ? tr('aiScope.enableBoundedScopeAnswers') : tr('aiScope.disableScopeLimit') })
    }

    /** 切换某条目的读法（每轮都读 / 按问题查找）；每轮都读超过上限时拒绝并提示。locKey 为空时作用于该来源的全部条目。 */
    function assistantScopeSetRole(session, kind, id, role, locKey) {
      const sc = assistantScopeOfSession(session)
      const nextRole = role === 'read' ? 'read' : 'search'
      const hit = it => it.kind === kind && it.id === id && (locKey === undefined || locKey === null
        ? true
        : locKey === '' ? !it.loc : assistantScopeItemKey(it).endsWith('|' + locKey))
      const readNow = sc.items.filter(x => x.role === 'read' && !hit(x)).length
      if (nextRole === 'read' && readNow + sc.items.filter(x => hit(x)).length > ASSISTANT_SCOPE_READ_LIMIT) {
        toast(tr('aiScope.alwaysReadAllowsUpItems', { ASSISTANT_SCOPE_READ_LIMIT: (ASSISTANT_SCOPE_READ_LIMIT) }), 'warn')
        return
      }
      const next = sc.items.map(it => ({ kind: it.kind, id: it.id, role: hit(it) ? nextRole : it.role, ...(it.loc ? { loc: it.loc } : {}) }))
      assistantScopePatch(session, { ...assistantScopePayload(session) || { v: 1, bounded: true, items: [] }, items: next },
        { undoLabel: nextRole === 'read' ? tr('aiScope.changeAlwaysRead') : tr('aiScope.changeFindByQuestion') })
    }

    /** 整组切换读法（每轮都读 ↔ 按问题查找）；「每轮都读」超过 12 项时拒绝并提示。 */
    function assistantScopeSetGroupRole(session, fromRole, toRole) {
      const sc = assistantScopeOfSession(session)
      const from = fromRole === 'read' ? 'read' : 'search'
      const to = toRole === 'read' ? 'read' : 'search'
      if (from === to) return
      const targets = sc.items.filter(it => it.role === from)
      if (!targets.length) return
      const readCount = sc.items.filter(it => it.role === 'read').length
      if (to === 'read' && readCount + targets.length > ASSISTANT_SCOPE_READ_LIMIT) {
        toast(tr('aiScope.alwaysReadAllowsUpItems2', { ASSISTANT_SCOPE_READ_LIMIT: (ASSISTANT_SCOPE_READ_LIMIT) }), 'warn')
        return
      }
      const items = sc.items.map(it => ({ kind: it.kind, id: it.id, role: it.role === from ? to : it.role, ...(it.loc ? { loc: it.loc } : {}) }))
      assistantScopePatch(session, { v: 1, bounded: sc.bounded !== false, items },
        { undoLabel: to === 'read' ? tr('aiScope.changeGroupAlwaysRead', { n: (targets.length) }) : tr('aiScope.changeGroupFindByQuestion', { n: (targets.length) }) })
    }

    /** 整组移出范围（整组为空则清空范围）；可撤销。 */
    function assistantScopeRemoveGroup(session, role) {
      const sc = assistantScopeOfSession(session)
      const targetRole = role === 'read' ? 'read' : 'search'
      const targets = sc.items.filter(it => it.role === targetRole)
      if (!targets.length) return
      const items = sc.items.filter(it => it.role !== targetRole).map(it => ({ kind: it.kind, id: it.id, role: it.role, ...(it.loc ? { loc: it.loc } : {}) }))
      assistantScopePatch(session, items.length ? { v: 1, bounded: sc.bounded !== false, items } : null,
        { undoLabel: tr('aiScope.removeFromGroup', { n: (targets.length) }) })
    }

    /** 撤销最近一次范围改动（按当前会话隔离）。 */
    async function assistantScopeUndoLast() {
      const session = assistantV2ActiveSession()
      const ui = S.ui.awStudio
      const u = ui && ui.scopeUndo
      if (!session || !session.id || !u || String(u.sessionId) !== String(session.id)) return
      if (assistantV2State.busy) return
      const label = u.label || tr('aiScope.scopeChange')
      const ok = await assistantScopePatch(session, u.scope || null, { clearUndo: true })
      if (ok) {
        ui.rowMenu = ''
        toast(tr('aiScope.undone', { label: (label) }))
      }
    }

    function assistantScopeRemove(session, kind, id, locKey) {
      const sc = assistantScopeOfSession(session)
      const isTarget = it => it.kind === kind && it.id === id && (locKey === undefined || locKey === null
        ? true
        : locKey === '' ? !it.loc : assistantScopeItemKey(it).endsWith('|' + locKey))
      const items = sc.items.filter(it => !isTarget(it)).map(it => ({ kind: it.kind, id: it.id, role: it.role, ...(it.loc ? { loc: it.loc } : {}) }))
      assistantScopePatch(session, items.length ? { v: 1, bounded: sc.bounded !== false, items } : null, { undoLabel: tr('aiScope.remove1Item') })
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
        if (!ASSISTANT_SCOPE_KIND_LABEL_KEYS[kind] || !id) continue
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
      if (!added) { toast(tr('aiScope.allSelectedItemsAreAlready'), 'warn'); return false }
      const ok = await assistantScopePatch(session, { v: 1, bounded: sc.bounded !== false, items }, { undoLabel: tr('aiScope.add', { added: (added) }) })
      if (ok) toast(tr('aiScope.addedScope', { added: (added), v2: (downgraded ? tr('aiScope.alwaysReadLimitReachedRemaining', { ASSISTANT_SCOPE_READ_LIMIT: (ASSISTANT_SCOPE_READ_LIMIT) }) : '') }))
      return ok
    }

    /** 选段标签拆成可逐个移除的胶囊：字符区间（ranges）与对话消息区间（msgs）统一编号。 */
    function assistantScopeLocParts(loc) {
      if (!loc) return []
      const ranges = Array.isArray(loc.ranges) ? loc.ranges : []
      const msgs = Array.isArray(loc.msgs) ? loc.msgs : []
      const labels = String(loc.label || '').split(/[、,，]/).map(x => x.trim()).filter(Boolean)
      const total = ranges.length + msgs.length
      if (!total) return []
      const exact = labels.length === total
      return [
        ...ranges.map((r, i) => ({ type: 'range', label: (exact && labels[i]) || buildAssistantRangeLocLabel(i + 1), chars: Math.max(0, r.end - r.start), start: r.start, end: r.end })),
        ...msgs.map((m, i) => ({ type: 'msg', label: (exact && labels[ranges.length + i]) || buildAssistantMsgLocLabel(m[0], m[1]), start: m[0], end: m[1] })),
      ]
    }

    /** 移除某条素材的一个选段胶囊：其余选段保留重算 loc；只剩 0 段则退回「整篇」而不是删掉素材。 */
    function assistantScopeRemoveLocPart(session, item, partIdx) {
      if (!session || !item || !item.loc) return
      const ranges = Array.isArray(item.loc.ranges) ? item.loc.ranges.slice() : []
      const msgs = Array.isArray(item.loc.msgs) ? item.loc.msgs.slice() : []
      const parts = assistantScopeLocParts(item.loc)
      const removed = parts[partIdx]
      if (!removed) return
      if (removed.type === 'range') ranges.splice(partIdx, 1)
      else msgs.splice(Math.max(0, partIdx - ranges.length), 1)
      const remainLabels = parts.filter((_, i) => i !== partIdx).map(p => p.label)
      let nextLoc = null
      if (ranges.length || msgs.length) {
        const label = remainLabels.join('、')
        nextLoc = assistantScopeCopyLoc({
          label: (remainLabels.length === ranges.length + msgs.length && label) ? label : (remainLabels[0] || ASSISTANT_LOC_PART_FALLBACK),
          ranges,
          msgs: msgs.map(m => [m[0], m[1]]),
        })
        // assistantScopeCopyLoc 只认 {start,end,head} 对象；msgs 入参已经构造为对象形态
        if (nextLoc) nextLoc = assistantScopeCopyLoc(nextLoc)
      }
      const sc = assistantScopeOfSession(session)
      const items = sc.items.map(it => {
        if (it.kind !== item.kind || it.id !== item.id) return { kind: it.kind, id: it.id, role: it.role, ...(it.loc ? { loc: it.loc } : {}) }
        return { kind: it.kind, id: it.id, role: it.role, ...(nextLoc ? { loc: nextLoc } : {}) }
      })
      const out = { v: 1, bounded: sc.bounded !== false, items }
      assistantScopePatch(session, out, { undoLabel: tr('aiScope.removeOneExcerpt') }).then(ok => { if (ok) toast(nextLoc ? tr('aiScope.removedExcerpt') : tr('aiScope.removedExcerptFullItemStays')) })
    }

    /** 清掉预检里定位失效 / 无内容的范围条目（只清异常项，其余不动）。 */
    function assistantScopeClearInvalid(session) {
      if (!session) return
      const pv = assistantV2State.scopePreview
      if (!pv || pv.key !== assistantScopeViewKey(session) || !pv.data || !Array.isArray(pv.data.items)) {
        toast(tr('aiScope.waitPreflightFinishBeforeCleaning'), 'warn')
        return
      }
      const bad = new Set(pv.data.items.filter(it => it && (it.stale || it.empty)).map(it => `${it.kind}|${it.id}`))
      if (!bad.size) { toast(tr('aiScope.noBrokenItemsCleanUp')); return }
      const sc = assistantScopeOfSession(session)
      const items = sc.items
        .filter(it => !bad.has(`${it.kind}|${it.id}`))
        .map(it => ({ kind: it.kind, id: it.id, role: it.role, ...(it.loc ? { loc: it.loc } : {}) }))
      assistantScopePatch(session, items.length ? { v: 1, bounded: sc.bounded !== false, items } : null, { undoLabel: tr('aiScope.cleanUp', { n: (bad.size) }) }).then(ok => {
        if (ok) toast(tr('aiScope.removedNoReadableContent', { n: (bad.size) }))
      })
    }

    /* ── 右栏条目内联选段 / 「⋯」菜单 / 当前章节快捷范围 ── */

    function assistantScopeRowMenuKey(session, item) {
      if (!session || !item) return ''
      const loc = item.loc ? JSON.stringify(item.loc) : ''
      return `${session.id}|${item.kind}|${item.id}|${loc}`
    }

    /** 展开 / 收起某条范围的「⋯」动作菜单（一次只开一条）。 */
    function assistantScopeRowMenuToggle(session, item) {
      if (!session || !item || !S.ui.awStudio) return
      const key = assistantScopeRowMenuKey(session, item)
      S.ui.awStudio.rowMenu = S.ui.awStudio.rowMenu === key ? '' : key
      render()
    }

    /** 右栏条目的「选段 / 补选段 / 重选段」：就地展开小节列表（不离开右栏）。 */
    function assistantScopeInlineOpen(session, kind, id, title) {
      if (!session || !session.id || !kind || !id || !S.data.project) return
      const ui = S.ui.awStudio
      const key = `${session.id}|${kind}|${id}`
      const cur = ui.inlineLoc
      ui.rowMenu = ''
      if (cur && cur.key === key) { ui.inlineLoc = null; render(); return }
      const st = {
        key, sessionId: String(session.id), kind: String(kind), id: String(id),
        title: String(title || assistantScopeResolveItem(kind, id) || tr('export.untitled')),
        loading: true, error: '', sections: [], totalMessages: 0, chars: 0, page: 0,
      }
      ui.inlineLoc = st
      render()
      const pid = S.data.project.id
      assistantSourceStructureRequest(pid, kind, id).then(r => {
        if (ui.inlineLoc !== st || !assistantV2SameProject(pid)) return
        const s = r && r.structure
        if (!s) throw new Error(tr('aiScope.noSelectableSectionsReturned'))
        st.sections = Array.isArray(s.sections) ? s.sections : []
        st.totalMessages = Number(s.totalMessages) || 0
        st.chars = Number(s.chars) || 0
        st.loading = false
        if (!st.sections.length) st.error = tr('aiScope.itemHasNoSubsectionsPages')
        render()
      }).catch(e => {
        if (ui.inlineLoc !== st) return
        st.loading = false
        st.error = (e && e.message) || String(e)
        render()
      })
    }

    function assistantScopeInlineClose() {
      if (!S.ui.awStudio) return
      S.ui.awStudio.inlineLoc = null
      render()
    }

    function assistantScopeInlinePage(delta) {
      const st = S.ui.awStudio && S.ui.awStudio.inlineLoc
      if (!st) return
      const pages = Math.max(1, Math.ceil(st.sections.length / 40))
      st.page = Math.max(0, Math.min(pages - 1, (Number(st.page) || 0) + delta))
      render()
    }

    /** 内联选段勾选：加入 / 移除一个选段区间并立即 PATCH 保存；全部取消 = 回到整篇。 */
    function assistantScopeInlineToggleSection(session, item, sec) {
      const st = S.ui.awStudio && S.ui.awStudio.inlineLoc
      if (!session || !item || !sec || !st) return
      if (st.sessionId !== String(session.id) || st.kind !== item.kind || st.id !== item.id) return
      if (assistantV2State.busy) { toast(tr('aiScope.savingPreviousChangePleaseTry'), 'warn'); return }
      const sc = assistantScopeOfSession(session)
      const locKey = item.loc ? JSON.stringify(item.loc) : ''
      const cur = sc.items.find(it => it.kind === item.kind && it.id === item.id && (it.loc ? JSON.stringify(it.loc) : '') === locKey)
      if (!cur) return
      const isChat = cur.kind === 'chat'
      const ranges = cur.loc && Array.isArray(cur.loc.ranges) ? cur.loc.ranges.map(r => ({ ...r })) : []
      const msgs = cur.loc && Array.isArray(cur.loc.msgs) ? cur.loc.msgs.map(m => m.slice()) : []
      if (isChat) {
        const from = Math.floor(Number(sec.from) || 0)
        const to = Math.floor(Number(sec.to) || 0)
        const idx = msgs.findIndex(m => Number(m[0]) === from && Number(m[1]) === to)
        if (idx >= 0) msgs.splice(idx, 1)
        else if (from >= 1 && to >= from) msgs.push([from, to])
      } else {
        const start = Math.floor(Number(sec.start) || 0)
        const end = Math.floor(Number(sec.end) || 0)
        const idx = ranges.findIndex(r => Number(r.start) === start && Number(r.end) === end)
        if (idx >= 0) ranges.splice(idx, 1)
        else if (end > start) ranges.push({ start, end, head: String(sec.head || '').slice(0, 80) })
      }
      ranges.sort((a, b) => Number(a.start) - Number(b.start) || Number(a.end) - Number(b.end))
      msgs.sort((a, b) => Number(a[0]) - Number(b[0]) || Number(a[1]) - Number(b[1]))
      const titleForRange = r => { const hit = st.sections.find(s => Number(s.start) === Number(r.start) && Number(s.end) === Number(r.end)); return hit ? String(hit.title || '') : '' }
      const titleForMsg = m => { const hit = st.sections.find(s => Number(s.from) === Number(m[0]) && Number(s.to) === Number(m[1])); return hit ? String(hit.title || '') : '' }
      const labels = [...ranges.map(titleForRange).filter(Boolean), ...msgs.map(titleForMsg).filter(Boolean)]
      if (ranges.some(r => !titleForRange(r)) || msgs.some(m => !titleForMsg(m))) labels.push(tr('aiScope.otherExcerpts'))
      const nextLoc = (ranges.length || msgs.length)
        ? assistantScopeCopyLoc({ label: labels.join('、').slice(0, 120), ranges, msgs })
        : null
      const items = sc.items.map(it => {
        if (it.kind !== cur.kind || it.id !== cur.id) return { kind: it.kind, id: it.id, role: it.role, ...(it.loc ? { loc: it.loc } : {}) }
        if ((it.loc ? JSON.stringify(it.loc) : '') !== locKey) return { kind: it.kind, id: it.id, role: it.role, ...(it.loc ? { loc: it.loc } : {}) }
        return { kind: it.kind, id: it.id, role: it.role, ...(nextLoc ? { loc: nextLoc } : {}) }
      })
      assistantScopePatch(session, { v: 1, bounded: sc.bounded !== false, items }, { undoLabel: nextLoc ? tr('aiScope.adjustExcerpts') : tr('aiScope.clearExcerptsKeepFullItem') })
    }

    /** 「写作上下文」控件切换对象：写作对象（章节 / 全稿）不写来源（会自动带入）；只有笔记对象同步勾进来源。 */
    async function assistantScopeSyncObject(session, object) {
      if (!session || !session.id || !object) return false
      const sc = assistantScopeOfSession(session)
      const noteById = new Map((S.data.notes || []).map(x => [String(x && x.id), x]))
      const items = sc.items.filter(it => it.kind === 'note' && assistantSourceNoteEligible(noteById.get(String(it.id))))
        .map(it => ({ kind: 'note', id: it.id, role: it.role, ...(it.loc ? { loc: it.loc } : {}) }))
      let changed = false
      const add = id => {
        const sid = String(id || '')
        if (!sid || items.length >= ASSISTANT_SCOPE_LIMIT) return
        if (items.some(x => x.kind === 'note' && x.id === sid)) return
        const n = noteById.get(sid)
        if (!assistantSourceNoteEligible(n)) return
        items.push({ kind: 'note', id: sid, role: 'search' })
        changed = true
      }
      if (object.kind === 'note') add(object.targetId)
      else if (object.kind === 'note-group' && Array.isArray(object.targetIds)) for (const id of object.targetIds) add(id)
      else return false
      if (!changed) return false
      return assistantScopePatch(session, { v: 1, bounded: true, items }, { undoLabel: tr('aiScope.addNoteSources') })
    }
