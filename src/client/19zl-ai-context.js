/* ───────────────────────── 19zl：本轮附加 / 发送前预检 / 上下文预设 / 选区问助手 ─────────────────────────
     * 本轮附加（attachments）：只随下一轮送入、不写进会话 scope；发送成功后清空。
     * 预检（scopePreview）：范围或附加变化后 200ms 防抖调 /assistant/scope/preview，按区间键缓存，
     *   右栏账本与输入区共用同一份结果；键不变不重复请求。
     * 预设素材集（contextPresets）：把当前范围命名保存，可套用到任意会话。 */

    const ASSISTANT_ATTACHMENT_LIMIT = 6
    const ASSISTANT_ATTACHMENT_CHARS = 2000

    /** 本轮附件的去重键（与服务端 normalizeAttachments 口径一致：类型|来源|摘录前 60 字）。 */
    function assistantAttachmentKey(a) {
      if (!a || typeof a !== 'object') return ''
      return `${String(a.sourceType || '')}|${String(a.sourceId || '')}|${String(a.excerpt || '').trim().slice(0, 60)}`
    }

    /** 从引用 / 回执 ref 生成一条本轮附加；没有摘录文本时返回 null（整篇请用「加入范围」）。 */
    function assistantAttachmentFromRef(ref) {
      if (!ref || typeof ref !== 'object') return null
      const sourceType = String(ref.sourceType || ref.kind || '')
      const sourceId = String(ref.sourceId || ref.id || '')
      const excerpt = String(ref.quote || ref.excerpt || ref.text || '').replace(/[ \t]+\n/g, '\n').trim().slice(0, ASSISTANT_ATTACHMENT_CHARS)
      if (!sourceType || !sourceId || !excerpt) return null
      const title = String(ref.title || (typeof assistantScopeResolveItem === 'function' ? assistantScopeResolveItem(sourceType, sourceId) : '') || '选中片段').slice(0, 300)
      const locator = String(ref.locator || ref.loc || ref.pageLabel || '引用摘录').slice(0, 160)
      return { sourceType, sourceId, title, locator, excerpt }
    }

    function assistantAttachmentAdd(att, opts = {}) {
      const st = assistantV2State
      if (!att || !att.sourceType || !att.sourceId || !String(att.excerpt || '').trim()) return false
      const norm = {
        sourceType: String(att.sourceType),
        sourceId: String(att.sourceId),
        title: String(att.title || '选中片段').slice(0, 300),
        locator: String(att.locator || '本轮附加').slice(0, 160),
        excerpt: String(att.excerpt || '').trim().slice(0, ASSISTANT_ATTACHMENT_CHARS),
      }
      const list = Array.isArray(st.attachments) ? st.attachments.slice() : []
      if (list.some(x => assistantAttachmentKey(x) === assistantAttachmentKey(norm))) {
        if (!opts.quiet) toast('这条材料已在本轮附加里', 'warn')
        return false
      }
      if (list.length >= ASSISTANT_ATTACHMENT_LIMIT) {
        toast(`本轮附加最多 ${ASSISTANT_ATTACHMENT_LIMIT} 条，其余请加入范围`, 'warn')
        return false
      }
      list.push(norm)
      st.attachments = list
      st.scopePreview = null
      if (!opts.quiet) toast('已加入本轮附加：下一轮提问必送，发送后清空')
      assistantScopeSchedulePreview(assistantV2ActiveSession(), 150)
      return true
    }

    function assistantAttachmentAddRef(ref) {
      const att = assistantAttachmentFromRef(ref)
      if (!att) { toast('这条引用没有摘录文本：可用「加入范围」把整篇设为备查 / 必送', 'warn'); return false }
      return assistantAttachmentAdd(att)
    }

    function assistantAttachmentAddExcerpt(fields, opts) {
      return assistantAttachmentAdd(fields, opts)
    }

    function assistantAttachmentRemoveAt(idx) {
      const st = assistantV2State
      const list = Array.isArray(st.attachments) ? st.attachments.slice() : []
      if (idx < 0 || idx >= list.length) return
      list.splice(idx, 1)
      st.attachments = list
      st.scopePreview = null
      assistantScopeSchedulePreview(assistantV2ActiveSession(), 150)
      render()
    }

    function assistantAttachmentClear() {
      const st = assistantV2State
      if (!Array.isArray(st.attachments) || !st.attachments.length) return
      st.attachments = []
      st.scopePreview = null
      assistantScopeSchedulePreview(assistantV2ActiveSession(), 150)
    }

    /** 输入框上方的「本轮附加」chips；没有附加时返回 null。 */
    function assistantAttachmentChipsNode() {
      const list = Array.isArray(assistantV2State.attachments) ? assistantV2State.attachments : []
      if (!list.length) return null
      return h('div', { class: 'wd-aw-chips', dataset: { awChips: '1' }, 'aria-label': '本轮附加' },
        h('span', { class: 'wd-aw-chips-lead' }, '本轮附加'),
        ...list.map((a, i) => {
          const label = `${a.title || '片段'}${a.locator ? ' · ' + a.locator : ''}`
          return h('span', { class: 'wd-aw-chip', title: `${label}\n下一轮提问必送（最多 ${ASSISTANT_ATTACHMENT_LIMIT} 条），发送后清空`, dataset: { awChip: String(i) } },
            h('span', { class: 'wd-aw-chip-tag' }, '本轮'),
            h('span', { class: 'wd-aw-chip-t' }, label),
            h('button', {
              class: 'wd-aw-chip-x', type: 'button', title: '移除这条本轮附加', dataset: { awChipRemove: String(i) },
              'aria-label': '移除 ' + label,
              onClick: e => { if (e && e.stopPropagation) e.stopPropagation(); assistantAttachmentRemoveAt(i) },
            }, '×'))
        }))
    }

    /* ── 选择器本地候选与锚点 / 关闭（选择器本体在 19zm） ── */

    function assistantPickerKindLabel(kind) { return ASSISTANT_SCOPE_KIND_LABELS[kind] || '素材' }

    function assistantPickerDrillable(kind) { return kind === 'note' || kind === 'annotation' || kind === 'chapter' || kind === 'plan' || kind === 'chat' }

    function assistantPickerInScope(session, kind, id, loc) {
      if (!session) return false
      const locKey = loc ? JSON.stringify(loc) : ''
      return assistantScopeOfSession(session).items.some(it => it.kind === kind && it.id === id && (!locKey || JSON.stringify(it.loc || null) === locKey))
    }

    function assistantPickerChatCandidates() {
      if (appPref('aiRetainChats', true) === false) return []
      const list = (assistantV2State.workspace && Array.isArray(assistantV2State.workspace.sessions)) ? assistantV2State.workspace.sessions : []
      return list.filter(s => s && s.id).map(s => ({ kind: 'chat', id: String(s.id), title: String(s.title || '新对话'), hint: '历史对话' }))
    }

    function assistantPickerAllLocal() {
      const out = []
      for (const x of (typeof assistantV2PinCandidates === 'function' ? assistantV2PinCandidates() : [])) {
        out.push({ kind: x.sourceType, id: String(x.sourceId), title: String(x.title || '未命名'), hint: String(x.hint || '') })
      }
      const have = new Set(out.map(x => x.kind + '|' + x.id))
      for (const c of assistantPickerChatCandidates()) if (!have.has(c.kind + '|' + c.id)) out.push(c)
      return out
    }

    function assistantPickerLocalSearch(query) {
      const q = String(query || '').trim().toLowerCase()
      const all = assistantPickerAllLocal()
      if (!q) return all.slice(0, 80)
      const terms = q.split(/\s+/).filter(Boolean)
      return all.filter(x => {
        const hay = `${x.title} ${x.hint} ${x.id}`.toLowerCase()
        return terms.every(t => hay.includes(t))
      }).slice(0, 60)
    }

    /** 「当前相关」：在写章节的正文与规划、挂接的笔记 / 批注、本轮对象，以及已在范围里的条目。 */
    function assistantPickerQuickCandidates(session) {
      const out = []
      const seen = new Set()
      const push = (kind, id, title, hint, tag, snippet) => {
        const sid = String(id || '')
        if (!kind || !sid) return
        const key = kind + '|' + sid
        if (seen.has(key)) return
        seen.add(key)
        out.push({ kind, id: sid, title: String(title || '未命名'), hint: hint || '', tag: tag || '', snippet: String(snippet || '') })
      }
      for (const it of assistantScopeOfSession(session).items) {
        const title = assistantScopeResolveItem(it.kind, it.id, it.title)
        push(it.kind, it.id, title, it.loc ? `已在范围 · 选段：${String((it.loc && it.loc.label) || '已选')}` : `已在范围 · ${it.role === 'read' ? '必送' : '备查'}`, '已在范围')
      }
      const curCh = String(S.ui.selectedChapterId || '')
      if (curCh) {
        const hit = findChapter(S.data.outline || [], curCh)
        const node = hit && hit.node
        if (node) {
          const nums = numberingOf(S.data.outline || [])
          const num = nums && nums.get ? nums.get(curCh) : null
          const name = `${num ? num.number + ' ' : ''}${node.title || '当前章节'}`
          if (String(node.draft || '').trim()) push('chapter', curCh, name, '正在写 · 章节正文', '在写')
          if (String(node.plan || '').trim() || (node.planDoc && node.planDoc.type === 'doc')) push('plan', curCh, '规划 · ' + name, '在写章节的规划', '在写')
          const linked = Array.isArray(node.noteIds) ? node.noteIds.map(String) : []
          for (const nid of linked) {
            const n = (S.data.notes || []).find(x => x && String(x.id) === nid)
            if (!n) continue
            const isAnn = n.kind === 'zotero-annotation'
            const snip = notePreviewPlain(n).slice(0, 44)
            push(isAnn ? 'annotation' : 'note', n.id, n.title || '未命名笔记', `挂接在「${name}」`, '挂接', snip)
          }
        }
      }
      const obj = assistantV2State.object && typeof assistantV2State.object === 'object' ? assistantV2State.object : null
      if (obj && obj.targetId) {
        const t = String(obj.targetId)
        if (['chapter', 'subtree', 'selection', 'plan'].includes(obj.kind)) push('chapter', t, assistantScopeResolveItem('chapter', t), '本轮对象', '对象')
        else if (obj.kind === 'note') push('note', t, assistantScopeResolveItem('note', t), '本轮对象', '对象')
      }
      const recentNotes = (S.data.notes || []).filter(n => n && n.id)
        .slice().sort((a, b) => (Date.parse(b.updatedAt || 0) || 0) - (Date.parse(a.updatedAt || 0) || 0))
        .slice(0, 3)
      for (const n of recentNotes) {
        const isAnn = n.kind === 'zotero-annotation'
        const snip = notePreviewPlain(n).slice(0, 44)
        push(isAnn ? 'annotation' : 'note', n.id, n.title || '未命名笔记', isAnn ? '最近更新 · 批注' : '最近更新', '最近', snip)
      }
      return out.slice(0, 14)
    }

    function assistantPickerPosition(el, anchor) {
      if (!el || !el.style) return
      let r = null
      if (anchor && typeof anchor.getBoundingClientRect === 'function') r = anchor.getBoundingClientRect()
      if (!r || (!r.width && !r.height && !r.top && !r.left)) {
        const inp = document.querySelector('.wd-aw-input')
        if (inp && typeof inp.getBoundingClientRect === 'function') r = inp.getBoundingClientRect()
      }
      const vw = (typeof window !== 'undefined' && window.innerWidth) || 1280
      const vh = (typeof window !== 'undefined' && window.innerHeight) || 800
      const w = el.offsetWidth || 440
      const hgt = el.offsetHeight || 430
      let left = 16
      let top = 16
      if (r && (r.width || r.height || r.left || r.top)) {
        left = Math.min(Math.max(8, r.left), Math.max(8, vw - w - 8))
        top = r.top - hgt - 8
        if (top < 8) top = r.bottom + 8
        if (top + hgt > vh - 8) top = Math.max(8, vh - hgt - 8)
      }
      el.style.left = Math.round(left) + 'px'
      el.style.top = Math.round(top) + 'px'
    }

    function assistantPickerClose() {
      if (typeof document === 'undefined') return
      const nodes = document.querySelectorAll ? document.querySelectorAll('.wd-aw-picker') : []
      for (const el of nodes) {
        try { if (typeof el.__wdPickerOff === 'function') el.__wdPickerOff() } catch { /* ignore */ }
        try { el.remove() } catch { /* ignore */ }
      }
      if (assistantV2State) assistantV2State.pickerSessionId = ''
    }


    /* ── 发送前预检 ── */

    /** 预检缓存键：范围（含选段 loc）+ 本轮附加（类型 / 来源 / 定位 / 摘录头）。 */
    function assistantScopeViewKey(session) {
      const sc = typeof assistantScopePayload === 'function' ? assistantScopePayload(session) : null
      const att = (Array.isArray(assistantV2State.attachments) ? assistantV2State.attachments : []).map(a => ({
        t: a.sourceType, i: a.sourceId, l: a.locator || '', e: String(a.excerpt || '').slice(0, 40),
      }))
      return JSON.stringify({ b: sc ? sc.bounded : false, items: sc && sc.items ? sc.items : [], att })
    }

    /** 防抖预检：同一个键只自动请求一次（成功、失败、空结果都算已有结果）；
     *  失败后由「重试」按钮或范围 / 附加变更（键变化）再触发，绝不在同一键上自动循环重试。 */
    function assistantScopeSchedulePreview(session, delay) {
      const st = assistantV2State
      if (!session || !session.id || !S.data.project || !st.workspace) return
      const pid = S.data.project.id
      const key = assistantScopeViewKey(session)
      if (st.scopePreview && st.scopePreview.key === key) return
      if (st._scopePreviewInflight === key) return
      if (st._scopePreviewTimer) { clearTimeout(st._scopePreviewTimer); st._scopePreviewTimer = null }
      const wait = typeof delay === 'number' ? delay : 200
      st._scopePreviewTimer = setTimeout(async () => {
        st._scopePreviewTimer = null
        if (!assistantV2SameProject(pid)) return
        const cur = assistantV2ActiveSession()
        if (!cur || assistantScopeViewKey(cur) !== key) return
        if (st._scopePreviewInflight === key) return
        st._scopePreviewInflight = key
        const sc = assistantScopePayload(cur)
        const atts = Array.isArray(st.attachments) ? st.attachments : []
        const body = { budgetMode: 'qa', ...(sc ? { scope: sc } : {}), ...(atts.length ? { attachments: atts } : {}) }
        try {
          const r = await previewAssistantScopeRequest(pid, body)
          if (!assistantV2SameProject(pid)) return
          const now = assistantV2ActiveSession()
          if (!now || assistantScopeViewKey(now) !== key) return
          st.scopePreview = { key, data: (r && r.preview) || null, error: '' }
        } catch (e) {
          if (!assistantV2SameProject(pid)) return
          const now = assistantV2ActiveSession()
          if (!now || assistantScopeViewKey(now) !== key) return
          st.scopePreview = { key, data: null, error: (e && e.message) || String(e) }
        } finally {
          if (st._scopePreviewInflight === key) st._scopePreviewInflight = ''
        }
        assistantScopePreviewRefreshDom()
      }, wait)
    }

    /** 预检结果回来只就地刷新账本里的预检节点，不整页 render（避免重建输入框、抢焦点与闪烁）。 */
    function assistantScopePreviewRefreshDom() {
      try {
        const cur = assistantV2ActiveSession()
        if (!cur) return false
        const hosts = []
        const collect = r => {
          if (!r || typeof r.querySelectorAll !== 'function') return
          for (const el of r.querySelectorAll('[data-aw-preflight-host]')) if (!hosts.includes(el)) hosts.push(el)
        }
        if (typeof rootEl !== 'undefined' && rootEl) collect(rootEl)
        if (typeof document !== 'undefined') collect(document)
        if (!hosts.length) return false
        for (const host of hosts) host.replaceChildren(assistantScopePreviewNode(cur))
        return true
      } catch { return false }
    }

    function assistantScopePreviewRetry() {
      const st = assistantV2State
      st.scopePreview = null
      st._scopePreviewInflight = ''
      assistantScopeSchedulePreview(assistantV2ActiveSession(), 0)
      render()
    }

    /** 把预检结果画成可读摘要 + 明细（右栏账本「发送前预检」用）。 */
    /** 引用摘要的展示文本：去掉 Zotero 导出痕迹（Referred in 回链 / 引文括号 / 图片占位）与 wiki 引用标记，只留可读内容。 */
    /** 引用位置标签：已经单独显示「N 字」时，去掉 locator 末尾重复的「字符 a–b」。 */
    function assistantRefLocLabel(loc) {
      const full = loc ? String(loc) : ''
      const trim = full.replace(/\s*(?:[/·›]\s*)?字符\s*\d+\s*[–-]\s*\d+\s*$/, '').trim()
      return trim && trim !== full ? trim : full
    }

    function assistantRefExcerptDisplay(ref) {
      let t = String((ref && ref.excerpt) || '')
      const kind = ref && ref.sourceType
      if (kind === 'note' || kind === 'annotation') {
        t = t.replace(/\s*Referred in\s+[\s\S]*$/, ' ')
          .replace(/\[图片批注(?:\s*·\s*p\.([^\]]+))?\]/g, (m, pg) => pg ? `〔图片 p.${pg}〕` : '〔图片批注〕')
          .replace(/📍\s*引自[:：]?\s*/g, '')
          .replace(/[（(][^()（）]{0,90}?(?:19|20)\d{2}[a-z]?,\s*pp?\.\s*[\d\-–—]+[^()（）]{0,24}[)）]/g, ' ')
      }
      return t.replace(/\[\[cite:[^\]]+\]\]/g, '').replace(/\[\^\d+\]/g, '').replace(/\s+/g, ' ').trim()
    }

    function assistantScopePreviewNode(session) {
      const st = assistantV2State
      const pv = st.scopePreview
      const key = assistantScopeViewKey(session)
      if (!pv || pv.key !== key) {
        return h('div', { class: 'wd-aw-scope-pre', dataset: { awPreflight: 'loading' }, role: 'status' }, '正在预检这一轮会送入模型的内容…')
      }
      if (pv.error) {
        return h('div', { class: 'wd-aw-scope-pre is-warn', dataset: { awPreflight: 'error' } },
          h('span', null, '预检失败：' + pv.error),
          h('button', { class: 'wd-aw-mini-btn', type: 'button', onClick: () => assistantScopePreviewRetry() }, '重试'))
      }
      const d = pv.data
      if (!d || !d.totals || !d.budget) return h('div', { class: 'wd-aw-scope-pre', dataset: { awPreflight: 'empty' } }, '暂时没有可预检的内容。')
      const t = d.totals
      const warn = !!t.overBudget || (Array.isArray(d.warnings) && d.warnings.length > 0)
      const rows = []
      const atts = Array.isArray(d.attachments) ? d.attachments : []
      if (atts.length) {
        rows.push(h('div', { class: 'wd-aw-ref-group' }, `本轮附加 · ${atts.length} 条（不受范围过滤）`))
        for (const a of atts) {
          rows.push(h('div', { class: 'wd-aw-scope-pre-row', dataset: { awPreAttach: `${a.sourceType}|${a.sourceId}` } },
            h('span', { class: 'wd-aw-ref-kind' }, '本轮'),
            h('span', { class: 'wd-aw-scope-pre-t' }, `${a.title || '片段'}${a.locator ? ' · ' + a.locator : ''}`),
            h('span', { class: 'wd-aw-scope-pre-n' }, `${a.chars} 字${a.truncated ? '（超长已截）' : ''}`)))
        }
      }
      const items = Array.isArray(d.items) ? d.items : []
      const readItems = items.filter(it => it.role === 'read')
      if (readItems.length) {
        rows.push(h('div', { class: 'wd-aw-ref-group' }, `必送 · ${readItems.length} 项`))
        for (const it of readItems) {
          const meta = it.stale ? '定位失效（已跳过）'
            : it.empty ? '无内容（已跳过）'
            : `送 ${it.plannedSegments} 段 · ${it.plannedChars} 字${it.truncated ? `（原文 ${it.sourceChars} 字，超出单条上限）` : ''}`
          rows.push(h('div', { class: 'wd-aw-scope-pre-row' + (it.stale || it.empty ? ' is-warn' : ''), dataset: { awPreItem: `${it.kind}|${it.id}` } },
            h('span', { class: 'wd-aw-ref-kind' }, assistantScopeKindLabel(it.kind)),
            h('span', { class: 'wd-aw-scope-pre-t' }, `${it.title}${it.loc ? ' · ' + (it.locLabel || '选段') : ''}`),
            h('span', { class: 'wd-aw-scope-pre-n' }, meta)))
        }
      }
      const searchItems = items.filter(it => it.role === 'search')
      if (searchItems.length) {
        const sp = d.searchPool || { items: 0, chunks: 0, chars: 0 }
        rows.push(h('div', { class: 'wd-aw-ref-group' }, `备查 · ${searchItems.length} 项（按问题关键词从 ${sp.chunks} 段 / ${sp.chars} 字里筛）`))
        for (const it of searchItems) {
          rows.push(h('div', { class: 'wd-aw-scope-pre-row' + (it.stale || it.empty ? ' is-warn' : ''), dataset: { awPreItem: `${it.kind}|${it.id}` } },
            h('span', { class: 'wd-aw-ref-kind' }, assistantScopeKindLabel(it.kind)),
            h('span', { class: 'wd-aw-scope-pre-t' }, `${it.title}${it.loc ? ' · ' + (it.locLabel || '选段') : ''}`),
            h('span', { class: 'wd-aw-scope-pre-n' }, it.stale ? '定位失效（已跳过）' : it.empty ? '无内容' : `${it.poolChunks} 段可检索`)))
        }
      }
      const bits = [
        readItems.length ? `必送 ${readItems.length} 项` : '',
        searchItems.length ? `备查 ${searchItems.length} 项` : '',
        t.attachments ? `本轮附加 ${t.attachments} 条` : '',
        t.omittedSegments ? `超出 ${t.omittedSegments} 段` : '',
      ].filter(Boolean).join(' · ')
      const main = (items.length || t.attachments || t.includedSegments)
        ? `预计送入 ${t.includedSegments} 段 · ${t.includedChars} 字 / 上限 ${d.budget.maxTotalChars} 字`
        : `未设范围：按问题在全项目检索（上限 ${d.budget.maxTotalChars} 字）`
      return h('div', { class: 'wd-aw-scope-pre-wrap', dataset: { awPreflight: 'ready' } },
        h('div', { class: 'wd-aw-scope-pre' + (warn ? ' is-warn' : '') },
          h('div', { class: 'wd-aw-scope-pre-main' }, main),
          bits ? h('div', { class: 'wd-aw-scope-pre-bits' }, bits) : null,
        ),
        warn && Array.isArray(d.warnings) && d.warnings.length
          ? h('div', { class: 'wd-aw-scope-pre-warns', dataset: { awPreWarns: '1' } }, ...d.warnings.map(w => h('div', { class: 'wd-aw-scope-pre-warn' }, '· ' + w)))
          : null,
        h('details', { class: 'wd-aw-scope-predet' },
          h('summary', { class: 'wd-aw-scope-presum' }, `发送前预检明细（${rows.length} 行）`),
          rows.length ? h('div', { class: 'wd-aw-scope-preetail' }, ...rows) : h('div', { class: 'wd-aw-scope-preetail' }, '当前没有必送条目：助手会按问题在全项目里检索。'),
        ),
      )
    }

    /* ── 预设素材集 ── */

    function assistantContextPresets() {
      const ws = assistantV2State.workspace
      return ws && Array.isArray(ws.contextPresets) ? ws.contextPresets : []
    }

    function assistantPresetItemCount(p) {
      return p && p.scope && Array.isArray(p.scope.items) ? p.scope.items.length : 0
    }

    async function assistantPresetApply(session, preset) {
      if (!session || !preset) return
      if (!preset.scope || !assistantPresetItemCount(preset)) { toast('这个预设素材集是空的', 'warn'); return }
      const ok = await assistantScopePatch(session, preset.scope)
      if (ok) {
        toast(`已套用预设「${preset.name}」：范围 ${assistantPresetItemCount(preset)} 项`)
        assistantScopeSchedulePreview(assistantV2ActiveSession(), 80)
        render()
      }
    }

    async function assistantPresetDelete(session, presetId) {
      if (!S.data.project) return
      const pid = S.data.project.id
      try {
        const r = await deleteAssistantContextPresetRequest(pid, presetId, { baseRevision: assistantV2State.workspace.revision })
        if (!assistantV2SameProject(pid)) return
        assistantV2State.workspace = r.workspace
        toast('已删除预设')
        render()
      } catch (e) {
        toast('删除预设失败：' + ((e && e.message) || String(e)), 'err')
      }
    }

    function assistantPresetSaveDialog(session) {
      const sc = assistantScopePayload(session) || { v: 1, bounded: true, items: [] }
      const items = assistantScopeOfSession(session).items
      if (!items.length) { toast('当前范围是空的：先添加要长期参考的材料，再存为预设', 'warn'); return }
      const nameIn = h('input', { class: 'wd-input', type: 'text', maxlength: '40', value: `素材集 ${assistantContextPresets().length + 1}`, dataset: { awPresetName: '1' }, 'aria-label': '预设名称' })
      const doSave = async () => {
        const name = String(nameIn.value || '').trim()
        if (!name) { toast('先给预设起个名字', 'warn'); return }
        if (!S.data.project) return
        const pid = S.data.project.id
        try {
          const r = await saveAssistantContextPresetRequest(pid, { name, scope: sc, baseRevision: assistantV2State.workspace.revision })
          if (!assistantV2SameProject(pid)) return
          assistantV2State.workspace = r.workspace
          closeModal()
          toast(`已存为预设「${name}」`)
          render()
        } catch (e) {
          toast('保存预设失败：' + ((e && e.message) || String(e)), 'err')
        }
      }
      showModal({
        title: '存为预设素材集', width: 440,
        content: h('div', { class: 'wd-aw-memory-dialog' },
          h('div', { class: 'wd-data-sub' }, `把当前范围（${items.length} 项，含读法与选段）存下来，之后可一键套用到其他对话；范围以后再改不影响已存的预设。`),
          nameIn),
        footer: [h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, '取消'),
          h('button', { class: 'wd-btn wd-btn-primary', type: 'button', dataset: { awPresetSaveOk: '1' }, onClick: () => { doSave() } }, '保存预设')],
      })
      try { nameIn.focus && nameIn.focus() } catch { /* ignore */ }
    }

    function assistantPresetManageDialog(session) {
      const list = assistantContextPresets()
      const sc = assistantScopeOfSession(session)
      const cur = assistantScopePayload(session) || { v: 1, bounded: true, items: [] }
      const same = (scope, scn) => JSON.stringify(scope.items || []) === JSON.stringify(scn.items || []) && (scope.bounded !== false) === (scn.bounded !== false)
      const rows = list.map(p => h('div', { class: 'wd-aw-preset-row', dataset: { awPresetRow: p.id } },
        h('div', { class: 'wd-aw-preset-meta' },
          h('div', { class: 'wd-aw-preset-name' }, p.name, h('span', { class: 'wd-aw-ref-kind' }, ` ${assistantPresetItemCount(p)} 项`)),
          h('div', { class: 'wd-aw-muted' }, `${p.scope && p.scope.bounded === false ? '不限制（全项目可检索）' : '只在本范围里找'} · 更新于 ${p.updatedAt ? fmtTime(p.updatedAt) : '—'}`)),
        h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { awPresetUse: p.id }, disabled: same(p.scope || {}, cur), onClick: () => { closeModal(); assistantPresetApply(assistantV2ActiveSession(), p) } }, same(p.scope || {}, cur) ? '已在用' : '套用'),
        h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { awPresetDel: p.id }, title: '删除这个预设（不影响会话当前范围）', onClick: async () => { await assistantPresetDelete(session, p.id); closeModal(); assistantPresetManageDialog(assistantV2ActiveSession()) } }, '删除')))
      showModal({
        title: '预设素材集', width: 520,
        content: h('div', { class: 'wd-aw-memory-dialog' },
          h('div', { class: 'wd-data-sub' }, '预设保存的是一套「范围 + 读法 + 选段」。套用后会替换当前会话的范围，可随时再改。'),
          rows.length ? h('div', { class: 'wd-aw-preset-list' }, ...rows) : h('div', { class: 'wd-aw-muted' }, '还没有保存过预设：配好范围后点「存为预设」。')),
        footer: [h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, '关闭')],
      })
    }

    /** 右栏范围区里的预设一行：素材集（套用下拉）+ 存为预设 + 管理；空范围也能套用已有预设。 */
    function assistantPresetBarNode(session) {
      const list = assistantContextPresets()
      if (!session) return null
      const hasItems = assistantScopeOfSession(session).items.length > 0
      if (!list.length && !hasItems) return null
      return h('div', { class: 'wd-aw-scope-sub wd-aw-preset-bar', dataset: { awPresetBar: '1' } },
        h('span', { class: 'wd-aw-scope-sublabel' }, '素材集'),
        list.length ? h('select', {
          class: 'wd-input wd-aw-preset-sel', dataset: { awPresetSelect: '1' }, 'aria-label': '套用预设素材集',
          onChange: e => {
            const id = e.currentTarget.value
            if (e.currentTarget) e.currentTarget.value = ''
            const p = list.find(x => x.id === id)
            if (p) assistantPresetApply(session, p)
          },
        }, h('option', { value: '' }, `套用预设（${list.length}）…`), ...list.map(p => h('option', { value: p.id }, `${p.name} · ${assistantPresetItemCount(p)} 项`))) : null,
        hasItems ? h('button', { class: 'wd-aw-preset-link', type: 'button', dataset: { awPresetSave: '1' }, title: '把当前范围命名保存，之后可一键套用', onClick: () => assistantPresetSaveDialog(session) }, '存为预设') : null,
        list.length ? h('button', { class: 'wd-aw-preset-link', type: 'button', dataset: { awPresetManage: '1' }, title: '查看 / 套用 / 删除已存预设', onClick: () => assistantPresetManageDialog(session) }, '管理') : null)
    }

    /* ── 编辑器选区 → 问助手 ── */

    function assistantV2FocusComposerSoon() {
      setTimeout(() => {
        try {
          const el = document.querySelector('.wd-aw-input')
          if (el && typeof el.focus === 'function') el.focus()
        } catch { /* ignore */ }
      }, 30)
    }

    /** 选区浮条「问助手」：把选中文字作为本轮附加放进助手输入框，直接问（不切走写作上下文可停靠）。 */
    function askAssistantAboutSelection(sel) {
      if (!assistantV2Enabled()) { toast('先在「设置 → AI」里打开写作助手', 'warn'); return }
      const text = String((sel && sel.text) || '')
      if (text.trim().length < 1) return
      const chId = String((sel && sel.chapterId) || S.ui.selectedChapterId || '')
      const hit = chId ? findChapter(S.data.outline || [], chId) : null
      const title = (hit && hit.node && String(hit.node.title || '').trim()) || '当前章节'
      const start = Number.isFinite(Number(sel && sel.start)) ? Math.max(0, Math.floor(Number(sel.start))) : 0
      const end = Number.isFinite(Number(sel && sel.end)) ? Math.max(start, Math.floor(Number(sel.end))) : start + text.length
      const added = assistantAttachmentAdd({
        sourceType: 'chapter', sourceId: chId, title: '选区 · ' + title,
        locator: `字符 ${start}–${end}`, excerpt: text.slice(0, ASSISTANT_ATTACHMENT_CHARS),
      }, { quiet: true })
      if (!added) { toast('这段选区已在本轮附加里（可先发送或移除再选）', 'warn'); return }
      try { if (typeof closeSelToolbar === 'function') closeSelToolbar() } catch { /* ignore */ }
      try { if (typeof hideRichSelectionBar === 'function') hideRichSelectionBar() } catch { /* ignore */ }
      const st = assistantV2State
      if (S.ui.assistantFull) { render(); assistantV2FocusComposerSoon(); return }
      st.open = true
      if (!st.workspace && S.data.project && typeof assistantV2HydrateProject === 'function') {
        const pid = S.data.project.id
        assistantV2HydrateProject(pid).then(() => { render(); assistantV2FocusComposerSoon() })
      } else {
        render()
        assistantV2FocusComposerSoon()
      }
    }

    /** 输入框里在开头或空白后键入 @：打开素材选择器（不把 @ 写进草稿）；其它位置照常输入。 */
    function assistantV2AtKeyOpensPicker(e, session) {
      if (!e || e.key !== '@' || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return false
      const ta = e.currentTarget
      const v = ta && typeof ta.value === 'string' ? ta.value : ''
      const pos = ta && typeof ta.selectionStart === 'number' ? ta.selectionStart : v.length
      const before = v.slice(0, pos)
      if (before.trim() && !/\s$/.test(before)) return false
      if (!session || !session.id) return false
      if (typeof assistantPickerOpen !== 'function') return false
      e.preventDefault()
      assistantPickerOpen(session, { anchor: ta })
      return true
    }