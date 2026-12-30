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
      const title = String(ref.title || (typeof assistantScopeResolveItem === 'function' ? assistantScopeResolveItem(sourceType, sourceId) : '') || tr('aiSrc.selectedExcerpt')).slice(0, 300)
      const locator = String(ref.locator || ref.loc || ref.pageLabel || ASSISTANT_LOCATOR_EXCERPT_DEFAULT).slice(0, 160)
      return { sourceType, sourceId, title, locator, excerpt }
    }

    function assistantAttachmentAdd(att, opts = {}) {
      const st = assistantV2State
      if (!att || !att.sourceType || !att.sourceId || !String(att.excerpt || '').trim()) return false
      const norm = {
        sourceType: String(att.sourceType),
        sourceId: String(att.sourceId),
        title: String(att.title || tr('aiSrc.selectedExcerpt')).slice(0, 300),
        locator: String(att.locator || ASSISTANT_LOCATOR_ATTACH_DEFAULT).slice(0, 160),
        excerpt: String(att.excerpt || '').trim().slice(0, ASSISTANT_ATTACHMENT_CHARS),
      }
      const list = Array.isArray(st.attachments) ? st.attachments.slice() : []
      if (list.some(x => assistantAttachmentKey(x) === assistantAttachmentKey(norm))) {
        if (!opts.quiet) toast(tr('aiSrc.materialIsAlreadyTurnOnly'), 'warn')
        return false
      }
      if (list.length >= ASSISTANT_ATTACHMENT_LIMIT) {
        toast(tr('aiSrc.turnOnlyAllowsUpItems', { ASSISTANT_ATTACHMENT_LIMIT: (ASSISTANT_ATTACHMENT_LIMIT) }), 'warn')
        return false
      }
      list.push(norm)
      st.attachments = list
      st.scopePreview = null
      if (!opts.quiet) toast(tr('aiSrc.addedTurnOnlyAlwaysSent'))
      assistantScopeSchedulePreview(assistantV2ActiveSession(), 150)
      return true
    }

    function assistantAttachmentAddRef(ref) {
      const att = assistantAttachmentFromRef(ref)
      if (!att) { toast(tr('aiSrc.referenceHasNoExcerptText'), 'warn'); return false }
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
      return h('div', { class: 'wd-aw-chips', dataset: { awChips: '1' }, 'aria-label': tr('aiSrc.turnOnly') },
        h('span', { class: 'wd-aw-chips-lead' }, tr('aiSrc.turnOnly')),
        ...list.map((a, i) => {
          const label = `${a.title || '片段'}${a.locator ? ' · ' + a.locator : ''}`
          return h('span', { class: 'wd-aw-chip', title: tr('aiSrc.alwaysSentNextQuestionUp', { label: (label), ASSISTANT_ATTACHMENT_LIMIT: (ASSISTANT_ATTACHMENT_LIMIT) }), dataset: { awChip: String(i) } },
            h('span', { class: 'wd-aw-chip-tag' }, tr('aiSrc.turnOnly')),
            h('span', { class: 'wd-aw-chip-t' }, label),
            h('button', {
              class: 'wd-aw-chip-x', type: 'button', title: tr('aiSrc.removeTurnOnlyItem'), dataset: { awChipRemove: String(i) },
              'aria-label': tr('aiSrc.remove', { label: (label) }),
              onClick: e => { if (e && e.stopPropagation) e.stopPropagation(); assistantAttachmentRemoveAt(i) },
            }, '×'))
        }))
    }

    /* ── 选择器本地候选与锚点 / 关闭（选择器本体在 19zm） ── */

    function assistantPickerKindLabel(kind) { return ASSISTANT_SCOPE_KIND_LABEL_KEYS[kind] ? tr(ASSISTANT_SCOPE_KIND_LABEL_KEYS[kind]) : tr('aiScope.kindMaterial') }

    function assistantPickerDrillable(kind) { return kind === 'note' || kind === 'annotation' || kind === 'chapter' || kind === 'plan' || kind === 'chat' }

    function assistantPickerInScope(session, kind, id, loc) {
      if (!session) return false
      const locKey = loc ? JSON.stringify(loc) : ''
      return assistantScopeOfSession(session).items.some(it => it.kind === kind && it.id === id && (!locKey || JSON.stringify(it.loc || null) === locKey))
    }

    function assistantPickerChatCandidates() {
      if (appPref('aiRetainChats', true) === false) return []
      const list = (assistantV2State.workspace && Array.isArray(assistantV2State.workspace.sessions)) ? assistantV2State.workspace.sessions : []
      return list.filter(s => s && s.id).map(s => ({ kind: 'chat', id: String(s.id), title: String(s.title || tr('lib.material.newChat')), hint: tr('aiRef.pastChat') }))
    }

    function assistantPickerAllLocal() {
      const out = []
      for (const x of assistantV2PinCandidates()) {
        const kind = String(x.sourceType || '')
        const meta = assistantMaterialClientMeta(kind, x.sourceId).meta
        out.push({
          kind, id: String(x.sourceId), title: String(x.title || tr('export.untitled')), hint: String(x.hint || ''),
          ...(meta && meta.ocrNoise ? { ocrNoise: true } : {}),
          ...(meta && meta.duplicateRef ? { duplicateRef: true } : {}),
          ...(meta && meta.sourceKind ? { sourceKind: meta.sourceKind } : {}),
        })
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
        const meta = assistantMaterialClientMeta(kind, sid).meta
        out.push({
          kind, id: sid, title: String(title || tr('export.untitled')), hint: hint || '', tag: tag || '', snippet: String(snippet || ''),
          ...(meta && meta.ocrNoise ? { ocrNoise: true } : {}),
          ...(meta && meta.duplicateRef ? { duplicateRef: true } : {}),
        })
      }
      for (const it of assistantScopeOfSession(session).items) {
        const title = assistantScopeResolveItem(it.kind, it.id, it.title)
        push(it.kind, it.id, title, it.loc ? tr('aiSrc.scopeExcerpt', { v1: (String((it.loc && it.loc.label) || tr('aiScope.selected'))) }) : tr('aiSrc.inScope', { v1: (it.role === 'read' ? tr('aiScope.alwaysRead') : tr('aiScope.findByQuestion')) }), tr('aiSrc.inScope2'))
      }
      const curCh = String(S.ui.selectedChapterId || '')
      if (curCh) {
        const hit = findChapter(S.data.outline || [], curCh)
        const node = hit && hit.node
        if (node) {
          const rawChName = assistantScopeResolveItem('chapter', curCh), name = rawChName === tr('aiScope.deletedBody') ? tr('aiScope.currentChapter') : rawChName
          if (String(node.draft || '').trim()) push('chapter', curCh, name, tr('aiSrc.writingNowChapterBody'), tr('awsp.writing'))
          if (String(node.plan || '').trim() || (node.planDoc && node.planDoc.type === 'doc')) push('plan', curCh, tr('aiSrc.plan', { name: (name) }), tr('aiSrc.planSectionBeingWritten'), tr('awsp.writing'))
          const linked = Array.isArray(node.noteIds) ? node.noteIds.map(String) : []
          for (const nid of linked) {
            const target = assistantScopeNormalizeTarget('note', nid)
            const n = (S.data.notes || []).find(x => x && String(x.id) === target.id)
            if (!n || !assistantSourceNoteEligible(n)) continue
            const snip = notePreviewPlain(n).slice(0, 44)
            push('note', n.id, assistantScopeResolveItem('note', n.id), tr('aiSrc.linkedIn', { name: (name) }), tr('aiSrc.linked'), snip)
          }
        }
      }
      const obj = assistantV2State.object && typeof assistantV2State.object === 'object' ? assistantV2State.object : null
      if (obj && obj.targetId) {
        const t = String(obj.targetId)
        if (['chapter', 'subtree', 'selection', 'plan'].includes(obj.kind)) push('chapter', t, assistantScopeResolveItem('chapter', t), tr('aiSrc.currentObject'), tr('awsp.objKindGeneric'))
        else if (obj.kind === 'note') push('note', t, assistantScopeResolveItem('note', t), tr('aiSrc.currentObject'), tr('awsp.objKindGeneric'))
      }
      const recentNotes = (S.data.notes || []).filter(n => n && n.id)
        .slice().sort((a, b) => (Date.parse(b.updatedAt || 0) || 0) - (Date.parse(a.updatedAt || 0) || 0))
        .slice(0, 3)
      for (const n of recentNotes) {
        const isAnn = n.kind === 'zotero-annotation'
        const k = isAnn ? 'annotation' : 'note'
        const snip = notePreviewPlain(n).slice(0, 44)
        push(k, n.id, assistantScopeResolveItem(k, n.id), isAnn ? tr('aiSrc.recentlyUpdatedAnnotation') : tr('lib.library.recentlyUpdated'), tr('aiSrc.recent'), snip)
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
          .replace(/\[图片批注(?:\s*·\s*p\.([^\]]+))?\]/g, (m, pg) => pg ? tr('aiSrc.imageP', { pg: (pg) }) : tr('aiSrc.imageAnnotation'))
          .replace(/📍\s*引自[:：]?\s*/g, '')
          .replace(/[（(][^()（）]{0,90}?(?:19|20)\d{2}[a-z]?,\s*pp?\.\s*[\d\-–—]+[^()（）]{0,24}[)）]/g, ' ')
      }
      return t.replace(/\[\[cite:[^\]]+\]\]/g, '').replace(/\[\^\d+\]/g, '').replace(/\s+/g, ' ').trim()
    }

    /** 预检行上的质量徽标：OCR 可能有识别错误；文献标题疑似重复。 */
    function assistantQualityBadgesNode(meta) {
      const nodes = []
      if (meta && meta.ocrNoise) nodes.push(h('span', { class: 'wd-aw-qbadge is-ocr', title: tr('aiSrc.fromOCRTextMayContain') }, 'OCR'))
      if (meta && meta.duplicateRef) nodes.push(h('span', { class: 'wd-aw-qbadge is-dup', title: tr('aiSrc.anotherReferenceHasSameTitle') }, tr('aiSrc.possibleDuplicate')))
      return nodes
    }

    /** 预检节点：发送前这一轮会送入什么、各读法条目与异常。 */
    function assistantScopePreviewNode(session) {
      const st = assistantV2State
      const pv = st.scopePreview
      const key = assistantScopeViewKey(session)
      if (!pv || pv.key !== key) {
        return h('div', { class: 'wd-aw-scope-pre', dataset: { awPreflight: 'loading' }, role: 'status' }, tr('aiSrc.preflightingWhatWillBeSent'))
      }
      if (pv.error) {
        return h('div', { class: 'wd-aw-scope-pre is-warn', dataset: { awPreflight: 'error' } },
          h('span', null, tr('aiSrc.preflightFailed', { error: (pv.error) })),
          h('button', { class: 'wd-aw-mini-btn', type: 'button', onClick: () => assistantScopePreviewRetry() }, tr('ai.retry')))
      }
      const d = pv.data
      if (!d || !d.totals || !d.budget) return h('div', { class: 'wd-aw-scope-pre', dataset: { awPreflight: 'empty' } }, tr('aiSrc.nothingPreflightRightNow'))
      const t = d.totals
      const warn = !!t.overBudget || (Array.isArray(d.warnings) && d.warnings.length > 0)
      const rows = []
      const atts = Array.isArray(d.attachments) ? d.attachments : []
      if (atts.length) {
        rows.push(h('div', { class: 'wd-aw-ref-group' }, tr('aiSrc.turnOnly2', { n: (atts.length) })))
        for (const a of atts) {
          rows.push(h('div', { class: 'wd-aw-scope-pre-row', dataset: { awPreAttach: `${a.sourceType}|${a.sourceId}` } },
            h('span', { class: 'wd-aw-ref-kind' }, tr('aiSrc.turnOnly')),
            h('span', { class: 'wd-aw-scope-pre-t' }, `${a.title || '片段'}${a.locator ? ' · ' + a.locator : ''}`),
            h('span', { class: 'wd-aw-scope-pre-n' }, tr('aiSrc.chars', { n: (a.chars), v2: (a.truncated ? tr('aiScope.truncated') : '') }))))
        }
      }
      const items = Array.isArray(d.items) ? d.items : []
      const readItems = items.filter(it => it.role === 'read')
      const readMeta = (it, label) => {
        const meta = it.stale ? tr('aiSrc.locatorStaleSkipped') : it.empty ? tr('aiSrc.noReadableContentSkipped')
          : label === 'read' ? tr('aiSrc.sendSegmentsChars', { plannedSegments: (it.plannedSegments), plannedChars: (it.plannedChars), v3: (it.truncated ? tr('aiScope.sourceCharsExceedsPerItem', { sourceChars: (it.sourceChars) }) : '') })
          : tr('aiSrc.searchable', { poolChunks: (it.poolChunks) })
        return h('div', { class: 'wd-aw-scope-pre-row' + (it.stale || it.empty ? ' is-warn' : ''), dataset: { awPreItem: `${it.kind}|${it.id}` } },
          h('span', { class: 'wd-aw-ref-kind' }, assistantScopeKindLabel(it.kind)),
          h('span', { class: 'wd-aw-scope-pre-t' }, `${it.title}${it.loc ? ' · ' + (it.locLabel || '选段') : ''}`),
          ...assistantQualityBadgesNode({ ocrNoise: !!it.ocrNoise, duplicateRef: !!it.duplicateRef }),
          h('span', { class: 'wd-aw-scope-pre-n' }, meta))
      }
      if (readItems.length) {
        rows.push(h('div', { class: 'wd-aw-ref-group' }, tr('aiSrc.alwaysRead', { n: (readItems.length) })))
        for (const it of readItems) rows.push(readMeta(it, 'read'))
      }
      const searchItems = items.filter(it => it.role === 'search')
      if (searchItems.length) {
        const sp = d.searchPool || { items: 0, chunks: 0, chars: 0 }
        rows.push(h('div', { class: 'wd-aw-ref-group' }, tr('aiSrc.findByQuestionSearchesSegments', { n: (searchItems.length), chunks: (sp.chunks), n2: (sp.chars) })))
        for (const it of searchItems) rows.push(readMeta(it, 'search'))
      }
      const bits = [
        t.attachments ? tr('aiSrc.turnOnlyItemsSegmentsChars', { attachments: (t.attachments), v2: (Number(t.attachSegments) || 0), v3: (Number(t.attachChars) || 0) }) : '',
        readItems.length ? tr('aiSrc.alwaysReadItemsSegmentsChars', { n: (readItems.length), v2: (Number(t.readSegments) || 0), v3: (Number(t.readChars) || 0) }) : '',
        searchItems.length ? tr('aiSrc.findByQuestionItemsFiltered', { n: (searchItems.length) }) : '',
        t.omittedSegments ? tr('aiSrc.omittedBeyondLimit', { omittedSegments: (t.omittedSegments) }) : '',
      ].filter(Boolean).join(' · ')
      const noFixed = items.length > 0 && !readItems.length && !t.attachments
      const main = noFixed
        ? tr('aiSrc.noAlwaysReadItemsHow', { maxTotalChars: (d.budget.maxTotalChars), maxIncluded: (d.budget.maxIncluded) })
        : (items.length || t.attachments || t.includedSegments)
          ? tr('aiSrc.estimatedSendSegmentsCharsLimit', { includedSegments: (t.includedSegments), includedChars: (t.includedChars), maxTotalChars: (d.budget.maxTotalChars), maxIncluded: (d.budget.maxIncluded) })
          : tr('aiSrc.noSourcesSelectedNotesAre')
      return h('div', { class: 'wd-aw-scope-pre-wrap', dataset: { awPreflight: 'ready' } },
        h('div', { class: 'wd-aw-scope-pre' + (warn ? ' is-warn' : '') },
          h('div', { class: 'wd-aw-scope-pre-main' }, main),
          bits ? h('div', { class: 'wd-aw-scope-pre-bits' }, bits) : null,
        ),
        warn && Array.isArray(d.warnings) && d.warnings.length
          ? h('div', { class: 'wd-aw-scope-pre-warns', dataset: { awPreWarns: '1' } }, ...d.warnings.map(w => h('div', { class: 'wd-aw-scope-pre-warn' }, '· ' + w)))
          : null,
        h('div', { class: 'wd-aw-scope-predet', dataset: { awPreDetail: '1' } },
          h('div', { class: 'wd-aw-scope-pre-head' }, h('span', null, tr('aiSrc.preSendPreflightDetails')), h('span', { class: 'wd-aw-scope-pre-tag' }, tr('aiSrc.text', { n: (rows.length) }))),
          rows.length ? h('div', { class: 'wd-aw-scope-preetail' }, ...rows) : h('div', { class: 'wd-aw-scope-preetail' }, tr('aiSrc.noReadableMaterialRightNow')),
        ),
      )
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

    /** 选区浮条「问助手」：打开右侧助手，把选中文字挂成本轮附件；工作区未加载 / 加载失败也不丢附件。 */
    async function askAssistantAboutSelection(sel) {
      if (!assistantV2Enabled()) { toast(tr('aiSrc.turnWritingAssistantSettingsAI'), 'warn'); return }
      const text = String((sel && sel.text) || '')
      if (text.trim().length < 1) return
      const chId = String((sel && sel.chapterId) || S.ui.selectedChapterId || '')
      const hit = chId ? findChapter(S.data.outline || [], chId) : null
      const title = (hit && hit.node && String(hit.node.title || '').trim()) || tr('settings.currentSection')
      const start = Number.isFinite(Number(sel && sel.start)) ? Math.max(0, Math.floor(Number(sel.start))) : 0
      const end = Number.isFinite(Number(sel && sel.end)) ? Math.max(start, Math.floor(Number(sel.end))) : start + text.length
      const att = {
        sourceType: 'chapter', sourceId: chId, title: tr('aiSrc.selection', { title: (title) }),
        locator: buildAssistantCharsLocator(start, end), excerpt: text.slice(0, ASSISTANT_ATTACHMENT_CHARS),
      }
      try { if (typeof closeSelToolbar === 'function') closeSelToolbar() } catch { /* ignore */ }
      try { if (typeof hideRichSelectionBar === 'function') hideRichSelectionBar() } catch { /* ignore */ }
      if (S.ui.assistantFull) {
        assistantV2StartFreshDraft()
        const okFull = assistantAttachmentAdd(att, { quiet: true })
        if (!okFull) toast(tr('aiSrc.selectionIsAlreadyTurnOnly'), 'warn')
        render(); assistantStudioFocusInput()
        return
      }
      const triggerEl = (sel && sel.view && sel.view.dom) || document.activeElement
      const opened = await assistantV2OpenSide({ captureTrigger: false })
      if (!opened) return
      const st = assistantV2State
      if (S.ui.assistantFull) { assistantV2StartFreshDraft(); render(); assistantStudioFocusInput(); return }
      if (triggerEl) st.openTriggerEl = triggerEl
      // 从写作区「问助手」开启一段新对话草稿：不把选区问题接进旧对话的上下文
      assistantV2StartFreshDraft()
      const added = assistantAttachmentAdd(att, { quiet: true })
      if (!added) toast(tr('aiSrc.selectionIsAlreadyTurnOnly'), 'warn')
      render()
      if (typeof assistantDockFocusInput === 'function') assistantDockFocusInput()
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
      if (typeof assistantSourceOpen !== 'function' && typeof assistantPickerOpen !== 'function') return false
      e.preventDefault()
      if (typeof assistantSourceOpen === 'function') assistantSourceOpen(session, { anchor: ta })
      else assistantPickerOpen(session, { anchor: ta })
      return true
    }