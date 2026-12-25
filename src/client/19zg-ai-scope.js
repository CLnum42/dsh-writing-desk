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
          const key = kind + '|' + id
          if (seen.has(key)) continue
          seen.add(key)
          out.items.push({ kind, id, role: it.role === 'read' ? 'read' : 'search' })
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
      return { v: 1, bounded: sc.bounded !== false, items: sc.items.map(it => ({ kind: it.kind, id: it.id, role: it.role })) }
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
      return `范围 ${sc.items.length} 项${readCount ? ` · 精读 ${readCount}` : ''}`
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
      const items = sc.items.map(it => ({ kind: it.kind, id: it.id, role: it.role }))
      const out = mutate({ bounded: sc.bounded !== false, items })
      if (!out || !out.items.length) return null
      return { v: 1, bounded: out.bounded !== false, items: out.items.slice(0, ASSISTANT_SCOPE_LIMIT) }
    }

    function assistantScopeSetBounded(session, bounded) {
      const sc = assistantScopeOfSession(session)
      if (!sc.items.length) { toast('先添加范围条目，再开启「只在本范围检索」', 'warn'); return }
      assistantScopePatch(session, assistantScopeNext(session, cur => ({ ...cur, bounded: !!bounded })))
    }

    /** 切换某条目的读法（精读 / 可检索）；精读超过上限时拒绝并提示。 */
    function assistantScopeSetRole(session, kind, id, role) {
      const sc = assistantScopeOfSession(session)
      const nextRole = role === 'read' ? 'read' : 'search'
      const readNow = sc.items.filter(x => x.role === 'read' && !(x.kind === kind && x.id === id)).length
      if (nextRole === 'read' && readNow >= ASSISTANT_SCOPE_READ_LIMIT) {
        toast(`精读最多 ${ASSISTANT_SCOPE_READ_LIMIT} 项，其余请设为可检索`, 'warn')
        return
      }
      assistantScopePatch(session, { ...assistantScopePayload(session) || { v: 1, bounded: true, items: [] }, items: sc.items.map(it => ({ kind: it.kind, id: it.id, role: it.kind === kind && it.id === id ? nextRole : it.role })) })
    }

    function assistantScopeRemove(session, kind, id) {
      const sc = assistantScopeOfSession(session)
      const items = sc.items.filter(it => !(it.kind === kind && it.id === id)).map(it => ({ kind: it.kind, id: it.id, role: it.role }))
      assistantScopePatch(session, items.length ? { v: 1, bounded: sc.bounded !== false, items } : null)
    }

    /** 把弹窗里勾选的候选并入范围：重复项保留原读法；超过 60 项截断。 */
    async function assistantScopeAddPicked(session, picked, role) {
      const sc = assistantScopeOfSession(session)
      const items = sc.items.map(it => ({ kind: it.kind, id: it.id, role: it.role }))
      let readCount = items.filter(x => x.role === 'read').length
      let added = 0
      let downgraded = 0
      for (const p of picked) {
        const kind = String(p.sourceType || '')
        const id = String(p.sourceId || '')
        if (!ASSISTANT_SCOPE_KIND_LABELS[kind] || !id) continue
        if (items.some(x => x.kind === kind && x.id === id)) continue
        if (items.length >= ASSISTANT_SCOPE_LIMIT) break
        let r = role === 'read' ? 'read' : 'search'
        if (r === 'read') {
          if (readCount >= ASSISTANT_SCOPE_READ_LIMIT) { r = 'search'; downgraded++ } else readCount++
        }
        items.push({ kind, id, role: r })
        added++
      }
      if (!added) { toast('所选条目都已在范围里', 'warn'); return false }
      const ok = await assistantScopePatch(session, { v: 1, bounded: sc.bounded !== false, items })
      if (ok) toast(`已加入范围 ${added} 项${downgraded ? `（精读已满 ${ASSISTANT_SCOPE_READ_LIMIT} 项，其余按可检索）` : ''}`)
      return ok
    }

    /** 范围添加弹窗：列表来自已加载的项目数据（与「钉住参考」同一份候选）。 */
    function assistantScopeOpenPicker(session) {
      if (!session || !S.data.project) return
      const all = assistantV2PinCandidates().slice()
      // P2：历史对话也可加入范围（仅当作者没有关闭「保留对话历史」时列出）
      if (appPref('aiRetainChats', true) !== false) {
        const chats = (assistantV2State.workspace && Array.isArray(assistantV2State.workspace.sessions)) ? assistantV2State.workspace.sessions : []
        for (const sess of chats) {
          if (!sess || !sess.id) continue
          all.push({ sourceType: 'chat', sourceId: String(sess.id), title: String(sess.title || '新对话'), locator: '', hint: '历史对话' })
        }
      }
      const have = new Set(assistantScopeOfSession(session).items.map(it => `${it.kind}|${it.id}`))
      const kindOf = x => x.sourceType
      const qIn = h('input', { class: 'wd-input', type: 'search', placeholder: '搜索要加入范围的正文 / 规划 / 笔记 / 批注 / 文献 / 历史对话…', dataset: { awScopeSearch: '1' }, 'aria-label': '搜索范围候选' })
      const seg = h('div', { class: 'wd-aw-scope-seg', role: 'radiogroup', 'aria-label': '加入后的读法' })
      let role = S.ui.awStudio.scopeRole === 'read' ? 'read' : 'search'
      const paintSeg = () => {
        seg.replaceChildren(...[['search', '可检索', '提问时在这类材料里按关键词找'], ['read', '精读', '每轮固定送入前面几段（最多 12 项）']].map(([val, label, tip]) => h('button', {
          class: 'wd-aw-scope-segbtn' + (role === val ? ' is-on' : ''), type: 'button', role: 'radio', 'aria-checked': role === val ? 'true' : 'false', title: tip, dataset: { awScopeRole: val },
          onClick: () => { role = val; S.ui.awStudio.scopeRole = val; paintSeg() },
        }, label)))
      }
      paintSeg()
      const listBox = h('div', { class: 'wd-aw-pinpicker-list', dataset: { awScopeList: '1' } })
      const picked = new Map()
      const paint = () => {
        const q = String(qIn.value || '').trim().toLowerCase()
        const rows = all.filter(x => {
          if (have.has(`${kindOf(x)}|${x.sourceId}`)) return false
          if (!q) return true
          return `${x.title} ${x.hint} ${x.sourceId}`.toLowerCase().includes(q)
        }).slice(0, 100)
        listBox.replaceChildren(...(rows.length ? rows.map(x => {
          const key = `${kindOf(x)}|${x.sourceId}`
          const ck = h('input', { type: 'checkbox', checked: picked.has(key), dataset: { awScopePick: key } })
          ck.addEventListener('change', () => { if (ck.checked) picked.set(key, x); else picked.delete(key) })
          return h('label', { class: 'wd-aw-pinpick-row' }, ck,
            h('span', { class: 'wd-aw-ref-kind' }, x.hint),
            h('span', { class: 'wd-aw-pinpick-title' }, x.title))
        }) : [h('div', { class: 'wd-aw-muted' }, q ? '没有匹配的材料' : '项目里还没有可加入范围的材料')]))
      }
      qIn.addEventListener('input', paint)
      paint()
      const saveBtn = h('button', { class: 'wd-btn wd-btn-primary', type: 'button', dataset: { awScopeSave: '1' }, onClick: async () => {
        if (!picked.size) { toast('先勾选要加入范围的材料', 'warn'); return }
        saveBtn.disabled = true
        const ok = await assistantScopeAddPicked(session, [...picked.values()], role)
        saveBtn.disabled = false
        if (ok) closeModal()
      } }, '加入范围')
      showModal({
        title: '添加范围', width: 640,
        content: h('div', { class: 'wd-aw-memory-dialog' },
          h('div', { class: 'wd-data-sub' }, `范围决定助手这一轮能看哪些材料、只在哪些材料里找；当前已有 ${have.size} 项，最多 ${ASSISTANT_SCOPE_LIMIT} 项。`),
          h('div', { class: 'wd-aw-scope-pickbar' }, qIn, seg),
          listBox),
        footer: [h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, '取消'), saveBtn],
      })
    }

    /* ── 右栏账本渲染 ── */

    function assistantScopeKindLabel(kind) { return ASSISTANT_SCOPE_KIND_LABELS[kind] || '来源' }

    function assistantStudioScopeRow(session, item) {
      const title = assistantScopeResolveItem(item.kind, item.id, item.title)
      const roleBtns = [['search', '可检索'], ['read', '精读']].map(([v, label]) => h('button', {
        class: 'wd-aw-rolebtn' + (item.role === v ? ' is-on' : ''), type: 'button', dataset: { awScopeItemRole: `${item.kind}|${item.id}|${v}` },
        'aria-pressed': item.role === v ? 'true' : 'false', title: v === 'read' ? '每轮固定送入（不靠关键词）' : '提问时在这类材料里按关键词找',
        onClick: e => { if (e && e.stopPropagation) e.stopPropagation(); if (item.role !== v) assistantScopeSetRole(session, item.kind, item.id, v) },
      }, label))
      return h('div', { class: 'wd-aw-scope-row', dataset: { awScopeItem: `${item.kind}|${item.id}` } },
        h('div', { class: 'wd-aw-scope-rowtop' },
          h('span', { class: 'wd-aw-ref-kind' }, assistantScopeKindLabel(item.kind)),
          h('span', { class: 'wd-aw-scope-title', title }, title + (item.legacy ? '（旧钉住）' : '')),
          h('button', {
            class: 'wd-aw-ref-locate', type: 'button', title: '从这个会话的范围里移除', dataset: { awScopeRemove: `${item.kind}|${item.id}` },
            onClick: e => { if (e && e.stopPropagation) e.stopPropagation(); assistantScopeRemove(session, item.kind, item.id) },
          }, '移除'),
        ),
        h('div', { class: 'wd-aw-scope-rowfoot' }, h('div', { class: 'wd-aw-role-seg' }, ...roleBtns)),
      )
    }

    function assistantStudioScopeSection(session) {
      const sc = assistantScopeOfSession(session)
      const bounded = sc.items.length ? sc.bounded !== false : false
      const toggle = h('label', { class: 'wd-aw-scope-bound' + (sc.items.length ? '' : ' is-off'), title: sc.items.length ? '开启后：只在范围里找资料，范围外的内容不会送进模型' : '还没有范围条目：当前全项目可检索' },
        h('input', {
          type: 'checkbox', checked: bounded, disabled: !sc.items.length, dataset: { awScopeBound: '1' },
          onChange: e => { if (e && e.target) assistantScopeSetBounded(session, !!e.target.checked) },
        }),
        h('span', null, '只在本范围里找与回答'),
      )
      return h('div', { class: 'wd-aw-led-sec-body' },
        h('div', { class: 'wd-aw-led-row' },
          toggle,
          h('button', {
            class: 'wd-aw-mini-btn', type: 'button', dataset: { awScopeAdd: '1' }, title: '把正文 / 规划 / 笔记 / 批注 / 文献 / 历史对话加入会话范围',
            onClick: () => assistantScopeOpenPicker(session),
          }, '＋ 添加范围'),
        ),
        !sc.items.length
          ? h('div', { class: 'wd-aw-led-hint' }, '未设范围：助手会从整个项目里检索。给它划小范围（如“只在这一章和这两篇笔记里找”）会读得更细；设范围后只依据范围内的材料回答。')
          : (sc.bounded === false
            ? h('div', { class: 'wd-aw-led-hint' }, '范围只用来加权，仍可检索范围外材料。')
            : h('div', { class: 'wd-aw-led-hint' }, '检索与回答只用下面这些材料；范围外的正文 / 素材不会被送入模型。')),
        sc.items.length ? h('div', { class: 'wd-aw-scope-list' }, ...sc.items.map(it => assistantStudioScopeRow(session, it))) : null,
      )
    }

    /** 账本「本轮实际送入」：来自最近一条带 refs 回执的回答消息。 */
    function assistantStudioReceiptSection(session) {
      const latest = assistantV2RefMessage ? assistantV2RefMessage(session) : null
      const refs = latest && Array.isArray(latest.refs) ? latest.refs : []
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
      return h('div', { class: 'wd-aw-led-sec-body' },
        h('div', { class: 'wd-aw-led-meta' }, `已送入 ${included.length} 段 · ${chars} 字 / 8,000${omitted ? ` · 省略 ${omitted}` : ''}`),
        bar,
        h('div', { class: 'wd-aw-ref-list' }, ...refs.map((r, i) => assistantV2RefNode(r, citeNos[i]))),
        h('div', { class: 'wd-aw-led-hint' }, '模型只看到这里标「已发送」的片段；回答里的 [R#] 与上面编号一一对应，点开可看原文。'),
      )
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

    function assistantStudioLedgerSection(key, title, meta, body, open) {
      return h('section', { class: 'wd-aw-led-sec' + (open ? '' : ' is-closed'), dataset: { awLedSec: key } },
        h('button', {
          class: 'wd-aw-led-sec-h', type: 'button', 'aria-expanded': open ? 'true' : 'false', dataset: { awLedToggle: key },
          onClick: () => {
            const st = S.ui.awStudio
            if (key === 'scope') return
            if (key === 'receipt') st.receiptOpen = !st.receiptOpen
            else if (key === 'history') st.historyOpen = !st.historyOpen
            else if (key === 'conventions') st.conventionOpen = !st.conventionOpen
            render()
          },
        },
          h('span', { class: 'wd-aw-led-sec-t' }, title),
          h('span', { class: 'wd-aw-led-sec-n' }, meta),
          key === 'scope' ? null : h('span', { class: 'wd-aw-led-sec-caret', 'aria-hidden': 'true' }, open ? '▴' : '▾'),
        ),
        open ? body : null,
      )
    }

    /** 全屏工作台右栏：上下文账本（范围 / 本轮实际送入 / 此前对话 / 项目约定）。 */
    function assistantStudioLedger(session) {
      const st = S.ui.awStudio
      const sc = assistantScopeOfSession(session)
      return h('aside', { class: 'wd-aw-st-right', dataset: { awCol: 'right' }, 'aria-label': '上下文范围与账本' },
        h('div', { class: 'wd-aw-led' },
          assistantStudioLedgerSection('scope', '范围', sc.items.length ? `${sc.items.length} 项` : '全项目', assistantStudioScopeSection(session), true),
          assistantStudioLedgerSection('receipt', '本轮实际送入', '回执', assistantStudioReceiptSection(session), st.receiptOpen !== false),
          assistantStudioLedgerSection('history', '此前对话', '最近 8 轮', assistantStudioHistorySection(session), st.historyOpen === true),
          assistantStudioLedgerSection('conventions', '项目约定', 'M#', assistantStudioConventionsSection(), st.conventionOpen === true),
        ),
      )
    }