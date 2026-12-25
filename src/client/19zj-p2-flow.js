/* ───────────────────────── 19zj：P2 素材整理 / 关联分析 / 起草本节（行动与成果卡） ─────────────────────────
 * 约束：19* 渲染模块不直接调 api / postSse；请求都走 18d 的动作封装（streamAssistantDigestRequest / runAssistantDraftRequest）。
 * 流程：先确认、再调用模型；素材整理结果先存成果（material_digest），是否存成笔记由作者点；起草两步（结构提案 → 初稿）都不改正文，
 *       初稿应用走既有「应用 / 撤销」写回骨架（服务端建 before-generate 快照）。 */

    const ASSISTANT_P2_DIGEST_TYPES = [
      ['keypoints', '提炼要点'], ['group', '按主题归类'], ['argument', '论点—证据—反例'],
      ['duplicate', '找重复与矛盾'], ['outline', '综述素材提纲'],
    ]
    const ASSISTANT_P2_DIGEST_KINDS = ['chapter', 'plan', 'note', 'annotation', 'ref', 'chat']
    const ASSISTANT_P2_CARD_KIND_LABELS = { chapter: '正文', plan: '规划', outline: '大纲', note: '笔记', annotation: '批注', ref: '文献', chat: '历史对话' }

    function assistantP2DigestTypeLabel(type) {
      const hit = ASSISTANT_P2_DIGEST_TYPES.find(x => x[0] === type)
      return hit ? hit[1] : '提炼要点'
    }

    function assistantP2ScopeDigestItems(session) {
      const sc = assistantScopeOfSession(session)
      const out = []
      const seen = new Set()
      for (const it of sc.items) {
        if (!it || !ASSISTANT_P2_DIGEST_KINDS.includes(it.kind) || !it.id) continue
        const k = it.kind + '|' + it.id
        if (seen.has(k)) continue
        seen.add(k)
        out.push({ kind: it.kind, id: it.id })
      }
      return out
    }

    /** 中栏输入框下的 P2 工具条（整理素材 / 类型 / 起草本节）。 */
    function assistantP2ComposerTools(session) {
      const st = assistantV2State
      if (!session) return null
      const items = assistantP2ScopeDigestItems(session)
      const type = ASSISTANT_P2_DIGEST_TYPES.some(x => x[0] === (S.ui.awStudio && S.ui.awStudio.digestType)) ? S.ui.awStudio.digestType : 'keypoints'
      const select = h('select', {
        class: 'wd-aw-select wd-aw-p2-digesttype', 'aria-label': '素材整理类型', title: '素材整理的类型',
        dataset: { awDigestType: '1' },
        onChange: e => { const v = e.currentTarget && e.currentTarget.value; if (ASSISTANT_P2_DIGEST_TYPES.some(x => x[0] === v)) S.ui.awStudio.digestType = v },
      }, ...ASSISTANT_P2_DIGEST_TYPES.map(([v, label]) => h('option', { value: v }, label)))
      select.value = type
      return h('div', { class: 'wd-aw-p2-tools', dataset: { awP2Tools: '1' } },
        h('button', {
          class: 'wd-aw-mini-btn', type: 'button', dataset: { awDigestRun: '1' },
          disabled: !!(st.busy || st.loading) || !items.length,
          title: items.length ? '把范围里的素材分批整理成条目卡片与分组摘要（不改原文）' : '先在右侧「范围」里添加要整理的素材',
          onClick: () => assistantP2RunDigest(session),
        }, items.length ? `整理素材（${items.length}）` : '整理素材'),
        select,
        h('button', {
          class: 'wd-aw-mini-btn', type: 'button', dataset: { awRelationRun: '1' }, disabled: !!(st.busy || st.loading),
          title: '把输入框里的问题做成关系表：只依据范围内素材，每行摘录逐字核对（不改正文）',
          onClick: () => assistantP2RunRelation(session),
        }, '关联分析'),
        h('button', {
          class: 'wd-aw-mini-btn', type: 'button', dataset: { awDraftRun: '1' }, disabled: !!(st.busy || st.loading),
          title: '读本节规划与链接材料，先出结构提案，再出初稿（不直接改正文）',
          onClick: () => assistantP2RunStructure(session),
        }, '起草本节'),
      )
    }

    /** 关联分析：用输入框里的话做问题 → 服务端检索 + 模型出关系表 + 逐字核对 → 存成 relation_map 成果（不改正文）。 */
    async function assistantP2RunRelation(session) {
      const st = assistantV2State
      if (!session || !st.workspace || st.busy || !S.data.project) return
      if (!requireModel()) return
      const question = String(st.draft || '').trim()
      if (!question) { toast('先在输入框写下想让助手比较的两方或问题（例如「归化与异化在导论里是什么关系」），再点「关联分析」', 'warn'); return }
      const scopePayload = assistantScopePayload(session)
      const inScope = scopePayload && scopePayload.bounded !== false
      const ok = await confirmDialog({
        title: '做关联分析？',
        message: `问题：「${question.slice(0, 120)}」\n\n将只在${inScope ? '右侧「范围」里的素材' : '当前项目素材'}中检索片段，让模型列出「A ⇄ B + 关系 + 原文摘录」。\n\n每行摘录都会逐字核对：不是所引片段原文的行会被丢弃并计数；没有依据时写「未找到直接依据」。结果先存为成果卡，不改任何正文。`,
        confirmText: '开始分析',
      })
      if (!ok || !S.data.project) return
      const pid = S.data.project.id
      const model = S.ui.model || {}
      st.busy = 'relation'; st.error = ''; st.notice = ''; st.streamingText = '正在检索素材并整理关系表（摘录会逐字核对）…'
      render()
      try {
        const r = await runAssistantRelationRequest(pid, { question, ...(scopePayload ? { scope: scopePayload } : {}), provider: model.provider, model: model.model })
        if (!assistantV2SameProject(pid)) return
        const refs = Array.isArray(r && r.refs) ? r.refs : []
        if (!refs.length) { st.notice = (r && r.note) || '所选范围内没有检索到与问题相关的素材，未调用模型。'; return }
        if (r.needsReview) throw new Error((r && r.note) || '模型没有按约定输出关系表，请重试')
        const rows = Array.isArray(r.rows) ? r.rows : []
        const dropped = Number(r.dropped) || 0
        if (!rows.length) { st.error = '关联分析没有得到可核对的关系行' + (dropped ? `（${dropped} 行摘录未通过逐字核对，已丢弃）` : '') + '；请换个更具体的问法，或增补范围素材。'; return }
        const payload = { kind: 'relation', question, rows, dropped, droppedReasons: Array.isArray(r.droppedReasons) ? r.droppedReasons : [], model: r.model || model.model || '', generatedAt: new Date().toISOString() }
        const created = await createAssistantArtifactRequest(pid, {
          sessionId: session.id, type: 'relation_map', title: `关联分析 · ${question}`.slice(0, 100), payload, refs,
          base: { label: `关联分析 · ${question.slice(0, 40)}`, revision: st.workspace.revision }, baseRevision: st.workspace.revision,
        })
        if (!assistantV2SameProject(pid)) return
        st.workspace = created.workspace
        st.expandedArtifactId = created.artifact && created.artifact.id || ''
        st.draft = ''
        st.notice = `关联分析：${rows.length} 行关系${dropped ? `，丢弃 ${dropped} 行摘录未通过逐字核对的` : ''}；未改正文。`
      } catch (e) {
        if (!assistantV2SameProject(pid)) return
        st.error = '关联分析失败：' + ((e && e.message) || String(e))
        toast(st.error, 'err')
      } finally {
        if (assistantV2SameProject(pid) && st.busy === 'relation') { st.busy = ''; st.streamingText = ''; render() }
      }
    }

    /** 素材整理：确认 → SSE 分批 → 收到 done / aborted 后存成 material_digest 成果（不自动写笔记）。 */
    async function assistantP2RunDigest(session) {
      const st = assistantV2State
      if (!session || !st.workspace || st.busy || !S.data.project) return
      if (!requireModel()) return
      const items = assistantP2ScopeDigestItems(session)
      if (!items.length) { toast('先在右侧「范围」里添加要整理的素材（笔记 / 批注 / 文献 / 章节 / 对话）', 'warn'); return }
      const type = ASSISTANT_P2_DIGEST_TYPES.some(x => x[0] === S.ui.awStudio.digestType) ? S.ui.awStudio.digestType : 'keypoints'
      const label = assistantP2DigestTypeLabel(type)
      const ok = await confirmDialog({
        title: '整理这些素材？',
        message: `将把范围里的 ${items.length} 项素材按「${label}」分批交给模型精读。\n\n每批最多 12 项、约 12,000 字原文；分批整理，完成后先存为成果卡（条目卡片 + 分组摘要），不改任何原文。是否存成笔记由你之后再决定。`,
        confirmText: '开始整理',
      })
      if (!ok || !S.data.project) return
      const pid = S.data.project.id
      const model = S.ui.model || {}
      st.busy = 'digest'; st.error = ''; st.notice = ''; st.streamingText = '准备整理素材…'
      st.controller = new AbortController()
      render()
      let got = null
      let fatal = ''
      let cards = 0
      let doneBatches = 0
      try {
        await streamAssistantDigestRequest(pid, { type, items, provider: model.provider, model: model.model }, st.controller.signal, evt => {
          if (!assistantV2SameProject(pid) || !evt || typeof evt !== 'object') return
          if (evt.type === 'start') {
            st.streamingText = `正在整理 ${Number(evt.totalItems) || items.length} 项素材（分 ${Number(evt.totalBatches) || 1} 批）…`
          } else if (evt.type === 'batch-start') {
            st.streamingText = `正在精读第 ${evt.index}/${evt.total} 批（${evt.itemCount} 项 · ${evt.chars} 字）…`
          } else if (evt.type === 'batch') {
            cards += Array.isArray(evt.cards) ? evt.cards.length : 0
            doneBatches += 1
            st.streamingText = `已完成 ${doneBatches}/${evt.total} 批 · 得到 ${cards} 张条目卡片…`
          } else if (evt.type === 'summary-start') {
            st.streamingText = '正在汇总分组…'
          } else if (evt.type === 'delta') {
            const t = String(evt.text || '')
            if (t) st.streamingText = t.slice(0, 1200)
          } else if (evt.type === 'done' || evt.type === 'aborted') {
            got = evt.payload || null
          } else if (evt.type === 'error') {
            fatal = String(evt.message || '整理失败')
          }
          render()
        })
        if (!assistantV2SameProject(pid)) return
        if (fatal) throw new Error(fatal)
        if (!got || typeof got !== 'object') throw new Error('没有收到整理结果')
        const payload = { ...got, kind: 'material_digest' }
        const cardCount = Array.isArray(payload.cards) ? payload.cards.length : 0
        const title = `素材整理 · ${label} · ${cardCount} 条`.slice(0, 120)
        const created = await createAssistantArtifactRequest(pid, {
          sessionId: session.id, type: 'material_digest', title, payload,
          base: { label: `素材整理 · ${items.length} 项素材`, revision: st.workspace.revision },
          baseRevision: st.workspace.revision,
        })
        if (!assistantV2SameProject(pid)) return
        st.workspace = created.workspace
        st.expandedArtifactId = created.artifact && created.artifact.id || ''
        st.notice = payload.aborted
          ? `整理已停止：已保留完成批次的 ${cardCount} 张卡片，未改任何原文。`
          : `整理完成：${cardCount} 张条目卡片、${Array.isArray(payload.groups) ? payload.groups.length : 0} 个分组；未改任何原文。`
      } catch (e) {
        if (!assistantV2SameProject(pid)) return
        const msg = (e && e.name === 'AbortError') ? '已停止整理' : ((e && e.message) || String(e))
        st.error = '整理素材失败：' + msg
        toast(st.error, 'err')
      } finally {
        if (assistantV2SameProject(pid)) {
          if (st.busy === 'digest') st.busy = ''
          st.controller = null
          st.streamingText = ''
          render()
        }
      }
    }

    function assistantP2DigestMarkdown(art) {
      const p = (art && art.payload) || {}
      const lines = []
      lines.push(`# ${(art && art.title) || '素材整理'}`)
      lines.push('')
      lines.push(`> AI 整理（${p.digestLabel || '提炼要点'}）· 仅作线索与提纲要材料，不作为原始证据；核对原文后再引用。`)
      if (p.overview) { lines.push('', '## 总览', '', String(p.overview)) }
      for (const g of Array.isArray(p.groups) ? p.groups : []) {
        lines.push('', `## ${g.title || '分组'}`, '', String(g.summary || ''))
        if (Array.isArray(g.cards) && g.cards.length) lines.push('', `> 涉及卡片：${g.cards.join('、')}`)
      }
      lines.push('', '## 条目卡片', '')
      const byId = new Map((Array.isArray(p.cards) ? p.cards : []).map(c => [c.id, c]))
      for (const c of Array.isArray(p.cards) ? p.cards : []) {
        lines.push(`### ${c.title || c.sourceId || c.id}（${ASSISTANT_P2_CARD_KIND_LABELS[c.kind] || c.kind || '材料'}${c.truncated ? ' · 原文过长仅读前段' : ''}）`, '')
        for (const pt of Array.isArray(c.points) ? c.points : []) lines.push(`- ${pt}`)
        for (const q of Array.isArray(c.quotes) ? c.quotes : []) lines.push(`> 「${q}」`)
        if (c.note) lines.push(`- 备注：${c.note}`)
        lines.push('')
      }
      const used = new Set((Array.isArray(p.cards) ? p.cards : []).map(c => c.id))
      if (used.size && byId.size) lines.push('')
      return lines.join('\n').trim()
    }

    /** 把整理成果存成一条笔记（标签「AI 整理」；不入检索索引，避免模型拿整理结果当原始证据）。 */
    async function assistantP2SaveDigestNote(art) {
      if (!S.data.project || !art || !art.payload) return
      const pid = S.data.project.id
      const cardCount = Array.isArray(art.payload.cards) ? art.payload.cards.length : 0
      const ok = await confirmDialog({
        title: '存为整理笔记？',
        message: `将新建一条整理笔记（${cardCount} 张条目卡片 + 分组摘要，约 ${assistantP2DigestMarkdown(art).length} 字），标签「AI 整理 · 素材整理」。\n\n只新建笔记，不改原文；这条笔记带「AI 整理」标签，不会被 AI 当原始证据检索。`,
        confirmText: '存为笔记',
      })
      if (!ok || !S.data.project) return
      try {
        const title = `整理笔记 · ${(art.payload.digestLabel || '提炼要点')} · ${String(art.createdAt || '').slice(5, 10) || ''}`.slice(0, 80)
        const r = await createNoteRequest(pid, { title, content: assistantP2DigestMarkdown(art), kind: 'markdown', tags: ['AI 整理', '素材整理'] })
        if (!assistantV2SameProject(pid)) return
        if (r && r.note) { addNoteSummary(r.note); toast('已存为整理笔记（收件箱）'); assistantV2State.notice = '已把整理结果存为笔记（标签：AI 整理），可到笔记里继续改。' }
      } catch (e) { if (assistantV2SameProject(pid)) toast('存为笔记失败：' + ((e && e.message) || String(e)), 'err') }
    }

    function assistantP2DigestDetail(art, payload) {
      const cards = Array.isArray(payload.cards) ? payload.cards : []
      const groups = Array.isArray(payload.groups) ? payload.groups : []
      const byId = new Map(cards.map(c => [c.id, c]))
      const rows = cards.slice(0, 30).map(c => h('div', { class: 'wd-aw-p2-card', dataset: { awDigestCard: c.id || '' } },
        h('div', { class: 'wd-aw-art-issue-head' },
          h('span', { class: 'wd-aw-art-tag' }, ASSISTANT_P2_CARD_KIND_LABELS[c.kind] || c.kind || '材料'),
          h('span', null, c.title || c.sourceId || ''),
          c.truncated ? h('span', { class: 'wd-aw-art-tag is-muted', title: `共 ${c.sourceChars || '?'} 字，仅读前 ${c.chars || '?'} 字` }, '仅读前段') : null,
        ),
        Array.isArray(c.points) && c.points.length ? h('ul', { class: 'wd-aw-p2-points' }, ...c.points.map(pt => h('li', null, String(pt)))) : null,
        Array.isArray(c.quotes) && c.quotes.length ? h('div', { class: 'wd-aw-p2-quotes' }, ...c.quotes.map(q => h('div', { class: 'wd-aw-art-quote' }, '「' + String(q).slice(0, 300) + '」'))) : null,
        c.note ? h('div', { class: 'wd-aw-muted' }, '备注：' + String(c.note)) : null,
      ))
      return h('div', { class: 'wd-aw-p2-digest', dataset: { awMaterialDigest: '1' } },
        h('div', { class: 'wd-aw-muted' }, `AI 整理 · ${payload.digestLabel || '提炼要点'} · ${cards.length} 张条目卡片 / ${groups.length} 个分组`
          + (payload.aborted ? ' · 中途停止，仅含已完成批次' : '')
          + (payload.skipped && payload.skipped.length ? ` · 跳过 ${payload.skipped.length} 项（已删除或为空）` : '')
          + ' · 原句已逐字核对，未通过的不保留 · 不改原文；整理笔记不作为原始证据'),
        payload.overview ? h('div', { class: 'wd-aw-plan-text wd-aw-p2-overview' }, String(payload.overview)) : null,
        groups.length ? h('div', { class: 'wd-aw-p2-groups' }, ...groups.map(g => h('div', { class: 'wd-aw-art-issue' },
          h('div', { class: 'wd-aw-art-issue-head' }, h('span', { class: 'wd-aw-art-tag' }, '分组'), h('span', null, g.title || '未命名分组')),
          h('div', null, String(g.summary || '').slice(0, 1200)),
          Array.isArray(g.cards) && g.cards.length ? h('div', { class: 'wd-aw-muted' }, '涉及：' + g.cards.map(id => (byId.get(id) || {}).title || id).join('、')) : null,
        ))) : null,
        rows.length ? h('div', { class: 'wd-aw-p2-cards' }, ...rows) : h('div', { class: 'wd-aw-art-empty' }, '没有可用的条目卡片。'),
        cards.length > 30 ? h('div', { class: 'wd-aw-muted' }, `还有 ${cards.length - 30} 张卡片，完整内容见成果 payload。`) : null,
        h('div', { class: 'wd-aw-art-actions' },
          h('button', {
            class: 'wd-aw-mini-btn', type: 'button', dataset: { awDigestSaveNote: '1' }, disabled: !!assistantV2State.busy || !cards.length,
            onClick: () => assistantP2SaveDigestNote(art),
          }, '存为整理笔记'),
          h('span', { class: 'wd-aw-muted' }, '只新建一条笔记（标签「AI 整理」），不改原文。'),
        ),
      )
    }

    /** 关系表（relation_map）：服务端已校验每行摘录是所引来源片段的原文子串。 */
    function assistantP2RelationDetail(art, payload) {
      const rows = Array.isArray(payload.rows) ? payload.rows : []
      const refs = Array.isArray(art.refs) ? art.refs : []
      const citeTitle = n => { const r = refs.find(x => Number(x.citeIndex) === Number(n)); return r ? (r.title || r.sourceId || `R${n}`) : '' }
      return h('div', { class: 'wd-aw-p2-relations', dataset: { awRelationMap: '1' } },
        h('div', { class: 'wd-aw-muted' }, `关联分析 · ${rows.length} 行 · 摘录已逐字核对（不是来源里原文的行不会保存）· 不改正文`),
        ...rows.slice(0, 40).map((r, i) => h('div', { class: 'wd-aw-p2-relrow' + (r.unsupported ? ' is-unsupported' : ''), dataset: { awRelationRow: String(i) } },
          h('div', { class: 'wd-aw-art-issue-head' },
            h('span', { class: 'wd-aw-art-tag' }, r.relation || '相关'),
            h('span', null, `${r.a || ''} ⇄ ${r.b || ''}`),
            r.refCite ? h('span', { class: 'wd-aw-muted' }, `R${r.refCite}${citeTitle(r.refCite) ? ' · ' + citeTitle(r.refCite) : ''}`) : null,
          ),
          r.quote ? h('div', { class: 'wd-aw-art-quote' }, '「' + String(r.quote).slice(0, 300) + '」') : null,
          r.note ? h('div', { class: 'wd-aw-muted' }, String(r.note).slice(0, 400)) : null,
        )),
        rows.length ? null : h('div', { class: 'wd-aw-art-empty' }, '关系表没有行。'),
      )
    }

    function assistantP2StructureDetail(art, payload) {
      const sections = Array.isArray(payload.sections) ? payload.sections : []
      const st = assistantV2State
      const busy = !!st.busy
      const hit = assistantV2ChapterHit(payload.chapterId)
      const hasDraft = !!(hit && hit.node && String(hit.node.draft || '').trim())
      if (!sections.length) {
        return h('div', { class: 'wd-aw-art-empty' },
          h('div', { class: 'wd-aw-muted' }, payload.needsReview
            ? '模型没有按约定给出结构化段落，下面是原始文本；请重新生成，或按它手动改规划。'
            : '这份结构提案没有段落，请重新生成。'),
          payload.notes ? h('div', { class: 'wd-aw-plan-text' }, String(payload.notes).slice(0, 2000)) : null,
        )
      }
      const rows = sections.slice(0, 30).map((s, i) => h('div', { class: 'wd-aw-p2-sec' + (s.missing ? ' is-missing' : ''), dataset: { awStructureSec: String(i) } },
        h('div', { class: 'wd-aw-art-issue-head' },
          h('span', { class: 'wd-aw-art-tag' }, `第 ${i + 1} 段`),
          h('span', null, s.heading || ''),
          s.missing ? h('span', { class: 'wd-aw-art-tag is-warn', dataset: { awStructureMissing: '1' } }, '缺材料') : null,
        ),
        Array.isArray(s.points) && s.points.length ? h('ul', { class: 'wd-aw-p2-points' }, ...s.points.map(pt => h('li', null, String(pt)))) : null,
        (Array.isArray(s.materials) && s.materials.length) || (Array.isArray(s.citations) && s.citations.length)
          ? h('div', { class: 'wd-aw-muted' }, `拟用：${[...(s.materials || []), ...(s.citations || [])].join('、')}`) : null,
        s.missing && s.missingNote ? h('div', { class: 'wd-aw-art-sug' }, '缺：' + s.missingNote) : null,
      ))
      const missingCount = payload.missingCount || sections.filter(s => s.missing).length
      return h('div', { class: 'wd-aw-p2-structure', dataset: { awStructureProposal: '1' } },
        h('div', { class: 'wd-aw-muted' }, `结构提案 · ${sections.length} 段${missingCount ? ` · ${missingCount} 段缺材料` : ''}`
          + (payload.linkedCount ? ` · 精读规划链接材料 ${payload.linkedCount} 条` : '')
          + (Array.isArray(payload.refs) && payload.refs.length ? ` · 检索片段 ${payload.refs.length} 条` : '')
          + ' · 不改正文；确认后再生成初稿'),
        payload.notes ? h('div', { class: 'wd-aw-plan-text wd-aw-p2-overview' }, String(payload.notes).slice(0, 1200)) : null,
        ...rows,
        h('div', { class: 'wd-aw-art-actions' },
          h('button', {
            class: 'wd-aw-mini-btn wd-aw-p2-make-append', type: 'button', dataset: { awDraftAppend: art.id }, disabled: busy,
            onClick: () => assistantP2RunWorkDraft(art, 'append'),
          }, hasDraft ? '生成初稿（续写）' : '生成初稿'),
          hasDraft ? h('button', {
            class: 'wd-aw-mini-btn wd-aw-p2-make-replace', type: 'button', dataset: { awDraftReplace: art.id }, disabled: busy,
            onClick: () => assistantP2RunWorkDraft(art, 'replace'),
          }, '整节重写初稿') : null,
          h('span', { class: 'wd-aw-muted' }, '初稿先成成果卡，应用时才写入正文并自动建快照。'),
        ),
      )
    }

    /** 第二步：按作者确认的结构生成初稿（续写 / 整节重写，写前先确认）。 */
    async function assistantP2RunWorkDraft(art, mode) {
      const st = assistantV2State
      const p = (art && art.payload) || {}
      const session = assistantV2ActiveSession()
      if (!session || !st.workspace || st.busy || !S.data.project) return
      if (!requireModel()) return
      const sections = Array.isArray(p.sections) ? p.sections : []
      if (!sections.length) { toast('这份结构提案没有可用的段落，请重新生成', 'warn'); return }
      const chapterId = p.chapterId || ''
      const title = p.chapterTitle || '本章节'
      const replace = mode === 'replace'
      const ok = await confirmDialog({
        title: replace ? '整节重写正文？' : '生成初稿？',
        message: replace
          ? `将按这份结构整节重写「${title}」的正文初稿。\n\n初稿会先出现在成果卡里，应用时会再次确认，并在写入前自动建版本快照（可撤销）。`
          : `将按这份结构，在「${title}」现有正文之后续写初稿，不覆盖已有内容。\n\n初稿先出现在成果卡里，应用时才写入正文并自动建快照。`,
        confirmText: replace ? '生成整节重写初稿' : '生成初稿',
      })
      if (!ok || !S.data.project) return
      const pid = S.data.project.id
      const model = S.ui.model || {}
      st.busy = 'draft'; st.error = ''; st.notice = ''; st.streamingText = '正在按确认的结构起草初稿…'
      render()
      try {
        const r = await runAssistantDraftRequest(pid, { stage: 'draft', chapterId, mode: replace ? 'replace' : 'append', structure: { sections }, provider: model.provider, model: model.model })
        if (!assistantV2SameProject(pid)) return
        const text = String(r && r.text || '').trim()
        if (!text) throw new Error('模型没有返回可用的初稿')
        const refs = Array.isArray(r.refs) ? r.refs : (Array.isArray(p.refs) ? p.refs : [])
        const payload = {
          kind: 'work_draft', chapterId, chapterTitle: title, mode: replace ? 'replace' : 'append',
          text: text.slice(0, 60000), paragraphs: Array.isArray(r.paragraphs) ? r.paragraphs : [], missing: Array.isArray(r.missing) ? r.missing : [],
          notes: r.notes || '', needsReview: !!r.needsReview, sourceArtifactId: art.id, model: r.model || model.model || '',
          refs, generatedAt: new Date().toISOString(),
        }
        const created = await createAssistantArtifactRequest(pid, {
          sessionId: session.id, type: 'work_draft', title: `初稿 · ${title}`.slice(0, 120), payload, refs,
          base: { label: `初稿 · ${title}`, fingerprint: r.baseFingerprint || '', chapterId },
          items: [{
            id: 'wd_1', status: 'pending', before: '', after: text.slice(0, 60000),
            reason: replace ? '整节重写（按已确认结构）' : '续写（按已确认结构）',
            target: { documentType: 'chapterDraft', documentId: chapterId, mode: 'work_draft' },
          }],
          baseRevision: st.workspace.revision,
        })
        if (!assistantV2SameProject(pid)) return
        st.workspace = created.workspace
        st.expandedArtifactId = created.artifact && created.artifact.id || ''
        st.notice = '已生成初稿成果（未写入正文）。核对后点「应用到本章节」，写入前会自动建快照。'
      } catch (e) {
        if (!assistantV2SameProject(pid)) return
        st.error = '生成初稿失败：' + ((e && e.message) || String(e))
        toast(st.error, 'err')
      } finally {
        if (assistantV2SameProject(pid) && st.busy === 'draft') { st.busy = ''; st.streamingText = ''; render() }
      }
    }

    /** 第一步：读规划与链接材料 → 结构提案成果（不改正文）。 */
    async function assistantP2RunStructure(session) {
      const st = assistantV2State
      if (!session || !st.workspace || st.busy || !S.data.project) return
      if (!requireModel()) return
      const object = assistantV2CurrentObject()
      const chapterId = (typeof assistantV2ObjectChapterId === 'function' && assistantV2ObjectChapterId(object))
        || S.ui.selectedChapterId || (S.ui.mode === 'body' ? S.transient.activeRichBodyId : '') || ''
      if (!chapterId) { toast('先在③章节或中栏「在写」里选一节，再起草本节', 'warn'); return }
      const hit = assistantV2ChapterHit(chapterId)
      const title = (hit && hit.node && hit.node.title) || '未命名章节'
      const hasDraft = !!(hit && hit.node && String(hit.node.draft || '').trim())
      const ok = await confirmDialog({
        title: '起草本节？',
        message: `第一步只生成「结构提案」：读「${title}」的规划、规划里链接的笔记 / 批注 / 历史对话，以及检索到的文献片段，给出段落顺序、每段要点、拟用材料和缺材料处。\n\n不会改正文${hasDraft ? '；本节已有正文，生成初稿时会再问「续写 / 整节重写」' : ''}。`,
        confirmText: '生成结构提案',
      })
      if (!ok || !S.data.project) return
      const pid = S.data.project.id
      const model = S.ui.model || {}
      st.busy = 'draft'; st.error = ''; st.notice = ''; st.streamingText = '正在读规划与链接材料，生成结构提案…'
      render()
      try {
        const r = await runAssistantDraftRequest(pid, { stage: 'structure', chapterId, provider: model.provider, model: model.model })
        if (!assistantV2SameProject(pid)) return
        const payload = {
          kind: 'chapter_structure', chapterId, chapterTitle: r.chapterTitle || title,
          sections: Array.isArray(r.sections) ? r.sections : [], notes: r.notes || '', missingCount: r.missingCount || 0,
          needsReview: !!r.needsReview, refs: Array.isArray(r.refs) ? r.refs : [],
          linkedCount: r.linkedCount || 0, missingLinked: r.missingLinked || [],
          baseFingerprint: r.baseFingerprint || '', model: r.model || model.model || '', generatedAt: new Date().toISOString(),
        }
        const created = await createAssistantArtifactRequest(pid, {
          sessionId: session.id, type: 'structure_proposal', title: `结构提案 · ${payload.chapterTitle}`.slice(0, 120), payload,
          refs: payload.refs, base: { label: `结构提案 · ${payload.chapterTitle}`, fingerprint: payload.baseFingerprint, chapterId },
          baseRevision: st.workspace.revision,
        })
        if (!assistantV2SameProject(pid)) return
        st.workspace = created.workspace
        st.expandedArtifactId = created.artifact && created.artifact.id || ''
        st.notice = payload.needsReview
          ? '模型没有按约定输出结构化段落（已保留原始文本）。请检查后重新生成。'
          : `已生成结构提案：${payload.sections.length} 段${payload.missingCount ? `，其中 ${payload.missingCount} 段缺材料` : ''}；未改正文。`
      } catch (e) {
        if (!assistantV2SameProject(pid)) return
        st.error = '生成结构提案失败：' + ((e && e.message) || String(e))
        toast(st.error, 'err')
      } finally {
        if (assistantV2SameProject(pid) && st.busy === 'draft') { st.busy = ''; st.streamingText = ''; render() }
      }
    }

    function assistantP2WorkDraftDetail(art, payload) {
      const items = Array.isArray(art.items) ? art.items : []
      const pending = items.filter(i => i.status === 'pending' || i.status === 'accepted')
      const undo = payload.undo
      const canUndo = !!(undo && undo.versionId && !undo.undoneAt)
      const paragraphs = Array.isArray(payload.paragraphs) && payload.paragraphs.length ? payload.paragraphs : [{ text: String(payload.text || ''), evidence: [] }]
      const missing = Array.isArray(payload.missing) ? payload.missing : []
      return h('div', { class: 'wd-aw-p2-workdraft', dataset: { awWorkDraft: '1' } },
        h('div', { class: 'wd-aw-muted' }, `${payload.mode === 'replace' ? '整节重写' : '续写'} · 约 ${String(payload.text || '').length} 字`
          + (payload.needsReview ? ' · 模型未按结构化输出，已保留纯文本初稿，请重点核对' : '')
          + ' · 尚未写入正文'),
        ...paragraphs.slice(0, 30).map((p, i) => h('div', { class: 'wd-aw-p2-para', dataset: { awWorkPara: String(i) } },
          h('div', { class: 'wd-aw-plan-text' }, String(p.text || '').slice(0, 3000) + (String(p.text || '').length > 3000 ? '\n…' : '')),
          Array.isArray(p.evidence) && p.evidence.length ? h('div', { class: 'wd-aw-muted' }, '依据：' + p.evidence.join('、')) : null,
        )),
        missing.length ? h('div', { class: 'wd-aw-p2-missing' }, ...missing.map(m => h('div', { class: 'wd-aw-art-sug' }, `第 ${m.paragraph} 段材料不足：${m.note}`))) : null,
        payload.notes ? h('div', { class: 'wd-aw-muted' }, String(payload.notes).slice(0, 400)) : null,
        h('div', { class: 'wd-aw-art-actions' },
          pending.length ? h('button', {
            class: 'wd-aw-mini-btn wd-aw-p2-apply-draft', type: 'button', dataset: { awApplyWorkDraft: '1' }, disabled: !!assistantV2State.busy,
            onClick: () => assistantV2ApplyArtifact(art, pending.map(i => i.id)),
          }, payload.mode === 'replace' ? '整节替换到本章节' : '续写到本章节') : null,
          canUndo ? h('button', {
            class: 'wd-aw-mini-btn', type: 'button', dataset: { awUndo: '1' }, disabled: !!assistantV2State.busy,
            onClick: () => assistantV2UndoArtifact(art),
          }, '撤销应用') : null,
          h('span', { class: 'wd-aw-muted' }, canUndo || (undo && undo.versionId)
            ? (undo && undo.undoneAt ? `已撤销，应用前快照 ${undo.versionId} 仍保留。` : `应用前快照：${undo.versionId}`)
            : '应用时先建 before-generate 快照；正文在生成后被改过会拒绝应用，不会静默覆盖。'),
        ),
      )
    }