    /* ───────────────────────── P1 AI 辅助：④ 全文审读 / ① 笔记挂接建议（② 的 AI 规划 / 检查大纲已收进助手任务，入口不再放工具栏） ─────────────────────────
     * 原则与 P0 一致：服务端只产出候选 / 只读审查；任何写入必须由作者在预览里确认，写入前统一建版本快照，成功后 toast 可撤销。
     */

    /* ═══════════ ④ 全文 AI 审读（只读）：跨章审查 + 确定性结构 / 引用检查，不改任何正文 ═══════════ */


    function buildManuscriptTriggerButton(extraClass) {
      return h('button', {
        class: 'wd-btn wd-btn-sm wd-btn-primary wd-ai-trigger wd-body-ai-trigger' + (extraClass ? ' ' + extraClass : ''), type: 'button',
        title: 'AI 审读：只读通读全稿，检查章节衔接、重复与矛盾、术语统一、规划完成度、引用与结构；问题可定位、可转成修订预览',
        dataset: { aiBtn: '1', aiAction: 'manuscript-audit' }, 'aria-haspopup': 'dialog',
        onClick: e => toggleManuscriptAuditPopover(e.currentTarget),
      }, ic('spark', 13), h('span', { class: 'wd-ai-trigger-label' }, 'AI 审读'))
    }

    /** ④ AI 审读前确认卡：先展示本次范围、6 类检查与只读说明，用户确认「开始审读」后才进右侧助手 / 旧弹窗运行。 */
    function toggleManuscriptAuditPopover(anchor) {
      const owner = S.transient.aiPopEl ? S.transient.aiPopEl.dataset.aiPop : ''
      if (owner === 'manuscript-audit') { closeAiPopover(); return }
      if (!S.data.project) return
      const flat = flattenOutline(S.data.outline || [])
      if (!flat.length) { toast('还没有章节：先到 ② 大纲里建立章节并写正文', 'warn'); return }
      const drafted = flat.filter(x => String(x.node.draft || '').trim())
      if (!drafted.length) { toast('还没有正文可以审读：请先在至少一章写一些内容', 'warn'); return }
      const totalWords = flat.reduce((sum, x) => sum + chapterWords(x.node), 0)
      const refCount = (Array.isArray(S.data.refs) ? S.data.refs : []).filter(r => r && r.status !== 'missing').length
      const emptyN = flat.length - drafted.length
      const busy = !!assistantV2State.busy
      let startBtn = null
      const syncBtn = () => { if (startBtn) startBtn.disabled = busy || !S.ui.model }
      const modelSel = buildAiModelSelect('wd-ac-model', { acModel: '1' }, syncBtn)
      const chip = (key, text, cls, title) => h('span', { class: 'wd-dc-chip' + (cls ? ' ' + cls : ''), dataset: { acChip: key }, title }, text)
      const scopeChips = [
        chip('chapters', `全稿 ${flat.length} 章`, '', '按当前大纲顺序审读所有章节'),
        chip('draft', `有正文 ${drafted.length} 章`, '', '没有正文的章节会跳过模型扫描，只做结构检查'),
        chip('words', `${totalWords} 字`, '', '全稿正文总字数'),
        chip('refs', `文献 ${refCount} 篇`, '', '项目文献池中可用的文献'),
      ]
      if (emptyN > 0) scopeChips.push(chip('empty', `空白 ${emptyN} 章`, 'is-warn', '空白章节会被列为「结构与篇幅」问题'))
      const cats = [
        ['结构与篇幅', '空章、篇幅与目标偏差'],
        ['章节衔接', '跨章逻辑、过渡与呼应'],
        ['重复与矛盾', '前后重复或相互矛盾'],
        ['术语与人名', '术语、人名、译名统一'],
        ['规划完成度', '正文是否落实本节规划'],
        ['引用与文献', '未知 / 超范围引用、文献池未用'],
      ]
      const checks = h('div', { class: 'wd-ac-checks' }, cats.map(([label, desc]) => h('div', { class: 'wd-ac-check' },
        h('span', { class: 'wd-ac-dot', 'aria-hidden': 'true' }),
        h('div', { class: 'wd-ac-check-body' },
          h('div', { class: 'wd-ac-check-label' }, label),
          h('div', { class: 'wd-ac-check-desc' }, desc),
        ),
      )))
      startBtn = h('button', {
        class: 'wd-btn wd-btn-sm wd-btn-primary wd-ac-start', type: 'button', dataset: { acStart: '1' },
        disabled: busy || !S.ui.model,
        title: busy ? '助手正在处理另一项任务' : '开始只读审读：不改正文，结果生成在右侧助手 / 审读弹窗',
        onClick: () => { if (busy || !S.ui.model) return; closeAiPopover(); runManuscriptAudit() },
      }, ic('spark', 13), busy ? '助手正忙' : '开始审读')
      const footText = busy ? '助手正在处理另一项任务，完成后再开始。'
        : !S.ui.model ? '先选择模型，再开始审读。'
          : '只读检查，不改正文；未改动章节自动复用缓存，结果可定位、可生成修改建议。'
      const pop = h('div', { class: 'wd-aipop wd-auditcard', role: 'dialog', 'aria-label': 'AI 审读', dataset: { aiPop: 'manuscript-audit' } },
        h('div', { class: 'wd-dc-head' },
          h('div', { class: 'wd-dc-titles' },
            h('div', { class: 'wd-aipop-title' }, '审读 · 全稿'),
            h('div', { class: 'wd-dc-sub' }, '只读通读全稿，不改正文'),
          ),
          modelSel,
        ),
        h('div', { class: 'wd-ac-scope' },
          h('span', { class: 'wd-dc-chips' }, scopeChips),
          h('div', { class: 'wd-ac-scope-note' }, '确定性规则检查结构与引用；AI 分章扫描正文，再做跨章一致性检查。'),
        ),
        h('div', { class: 'wd-dc-field' },
          h('div', { class: 'wd-dc-labelrow' },
            h('span', { class: 'wd-dc-label' }, '会检查什么'),
            h('span', { class: 'wd-dc-opt' }, '6 类 · 只读'),
          ),
          checks,
        ),
        h('div', { class: 'wd-aipop-actions wd-dc-actions' }, startBtn),
        h('div', { class: 'wd-aipop-hint wd-dc-foot' }, footText),
      )
      mountAiPopover(anchor, pop)
    }

    function runManuscriptAudit() {
      if (assistantV2TakeoverLegacyTask('manuscript')) return
      if (!S.data.project || !requireModel()) return
      const flat = flattenOutline(S.data.outline || [])
      if (!flat.length) { toast('还没有章节：先到 ② 大纲里建立章节并写正文', 'warn'); return }
      if (!flat.some(x => String(x.node.draft || '').trim())) { toast('还没有正文可以审读：请先在至少一章写一些内容', 'warn'); return }
      S.transient.manuscriptAuditModal = { loading: true, error: '', result: null, filter: 'all' }
      const body = h('div', { class: 'wd-audit wd-manuscript-audit' })
      const overlay = showModal({
        title: 'AI 审读 · 全稿（只读）',
        width: 900,
        content: body,
        footer: [
          h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, '关闭'),
          h('button', {
            class: 'wd-btn wd-btn-primary', type: 'button', dataset: { msAction: 'recheck' },
            onClick: () => { if (S.transient.manuscriptAuditModal && S.transient.manuscriptAuditModal.loading) return; executeManuscriptAudit() },
          }, ic('refresh', 13), '重新检查'),
        ],
        onClose: () => { S.transient.manuscriptAuditModal = null; S.transient.manuscriptAuditBodyEl = null },
      })
      S.transient.manuscriptAuditBodyEl = overlay.querySelector('.wd-modal-body')
      paintManuscriptAudit()
      executeManuscriptAudit()
    }

    function filterManuscriptIssues(r) {
      const out = []
      const chapterIds = new Set(flattenOutline(S.data.outline || []).map(x => x.node.id))
      for (const issue of (Array.isArray(r && r.issues) ? r.issues : [])) {
        if (!issue || typeof issue !== 'object') continue
        if (issue.chapterId && !chapterIds.has(issue.chapterId)) continue
        if (!issue.chapterId && issue.category !== 'citation') continue
        if (issue.relatedChapterId && !chapterIds.has(issue.relatedChapterId)) continue
        const next = { ...issue }
        if (next.chapterId && next.quote) {
          const hit = findChapter(S.data.outline || [], next.chapterId)
          const draft = String((hit && hit.node.draft) || '')
          const idx = draft.indexOf(String(next.quote))
          if (idx < 0) {
            if (!['planning', 'structure'].includes(next.category)) continue
            next.quote = ''; next.start = null; next.end = null
          } else {
            next.start = idx
            next.end = idx + String(next.quote).length
          }
        }
        if (next.relatedChapterId && next.relatedQuote) {
          const rel = findChapter(S.data.outline || [], next.relatedChapterId)
          const relDraft = String((rel && rel.node.draft) || '')
          if (relDraft.indexOf(String(next.relatedQuote)) < 0) next.relatedQuote = ''
        }
        out.push(next)
      }
      return out
    }

    async function executeManuscriptAudit() {
      if (!S.data.project || !requireModel()) return
      const modal = S.transient.manuscriptAuditModal || (S.transient.manuscriptAuditModal = { loading: true, error: '', result: null, filter: 'all' })
      modal.loading = true
      modal.error = ''
      paintManuscriptAudit()
      const run = modal
      try {
        const r = await api(`/projects/${S.data.project.id}/audit`, {
          method: 'POST', body: { provider: S.ui.model.provider, model: S.ui.model.model },
        })
        if (S.transient.manuscriptAuditModal !== run) return
        const issues = filterManuscriptIssues(r)
        run.result = { ...(r || {}), issues, modelLabel: aiModelLabel() }
        run.loading = false
        run.error = ''
      } catch (e) {
        if (S.transient.manuscriptAuditModal !== run) return
        run.loading = false
        run.error = (e && e.message) || String(e)
      }
      paintManuscriptAudit()
    }

    function manuscriptCategoryOrder() {
      return ['cohesion', 'duplication', 'terminology', 'planning', 'citation', 'structure']
    }

    function manuscriptCategoryLabel(cat) {
      const map = {
        cohesion: '章节衔接', duplication: '重复与矛盾', terminology: '术语与人名统一',
        planning: '规划完成度', citation: '引用与文献', structure: '结构完整性',
      }
      return map[cat] || cat || '问题'
    }

    function paintManuscriptAudit() {
      const st = S.transient.manuscriptAuditModal
      if (!st || !S.transient.manuscriptAuditBodyEl) return
      if (st.loading && !st.result) {
        S.transient.manuscriptAuditBodyEl.replaceChildren(
          h('div', { class: 'wd-audit-loading' }, ic('spark', 14), 'AI 正在分章扫描全稿并做跨章一致性检查…'),
          h('div', { class: 'wd-form-hint' }, '只读检查，不会改动任何正文。已扫描过且未改动的章节会自动复用缓存，只重扫改动过的章节；章节较多时会分批扫描，可稍后继续。'),
        )
        return
      }
      if (st.error) {
        S.transient.manuscriptAuditBodyEl.replaceChildren(
          h('div', { class: 'wd-audit-err' }, '审读失败：' + st.error),
          h('div', { class: 'wd-form-hint' }, '正文没有被改动。可以点「重新检查」再试一次，或关闭后继续写作。'),
        )
        return
      }
      const r = st.result || {}
      const issues = Array.isArray(r.issues) ? r.issues : []
      const counts = {}
      for (const k of manuscriptCategoryOrder()) counts[k] = 0
      for (const it of issues) counts[it.category] = (counts[it.category] || 0) + 1
      const cov = r.coverage || {}
      const warnings = Array.isArray(r.warnings) ? r.warnings : []
      const cacheInfo = (cov.cachedChapters || cov.freshChapters) ? `（本次新扫 ${cov.freshChapters || 0} 章 · 复用缓存 ${cov.cachedChapters || 0} 章${cov.deferredChapters ? ` · 待下次 ${cov.deferredChapters} 章` : ''}）` : ''
      const meta = h('div', { class: 'wd-audit-meta' },
        `已扫描 ${cov.scannedChapters || 0}/${cov.totalChapters || 0} 章${cacheInfo} · 全稿 ${cov.totalWords || 0} 字（扫描 ${cov.scannedWords || 0} 字）· 模型 ${r.modelLabel || r.model || aiModelLabel()}`
        + (st.loading ? ' · 正在扫描…' : ''),
      )
      const hint = h('div', { class: 'wd-form-hint' },
        '只读检查，不会改动正文。结构与引用由确定性规则检查，衔接 / 重复 / 术语 / 规划由 AI 判断并已校验章节与引文；点「定位」跳到原句，点「生成修改建议」送入修订预览，确认后才会写入。',
      )
      const deferredN = Number(cov.deferredChapters != null ? cov.deferredChapters : cov.skippedChapters) || 0
      const skipNote = deferredN ? h('div', { class: 'wd-form-hint wd-ms-warn wd-ms-deferred', dataset: { msDeferred: String(deferredN) } },
        `受篇幅预算限制，还有 ${deferredN} 章待下次扫描（仍参与跨章一致性、结构与引用检查）。已扫描的章节已写入缓存，继续时不会重复调用模型。`,
        h('button', {
          class: 'wd-btn wd-btn-sm wd-ms-continue', type: 'button', dataset: { msAction: 'continue' },
          disabled: !!st.loading,
          onClick: () => { if (!S.transient.manuscriptAuditModal || S.transient.manuscriptAuditModal.loading) return; executeManuscriptAudit() },
        }, ic('spark', 12), `继续扫描剩余 ${deferredN} 章`),
      ) : null
      const warnBlock = warnings.length ? h('div', { class: 'wd-ms-warn' }, warnings.map(w => h('div', null, '· ' + w))) : null
      const filter = st.filter || 'all'
      const chip = (key, label, n) => h('button', {
        class: 'wd-ms-filter' + (filter === key ? ' on' : ''), type: 'button',
        dataset: { msFilter: key },
        onClick: () => { if (!S.transient.manuscriptAuditModal) return; S.transient.manuscriptAuditModal.filter = key; paintManuscriptAudit() },
      }, label, h('span', { class: 'wd-ms-filter-n' }, String(n)))
      const chips = h('div', { class: 'wd-ms-filters', role: 'group', 'aria-label': '按类别筛选审读问题' },
        chip('all', '全部', issues.length),
        ...manuscriptCategoryOrder().map(k => chip(k, manuscriptCategoryLabel(k), counts[k] || 0)),
      )
      const shown = filter === 'all' ? issues : issues.filter(i => i.category === filter)
      const head = [meta, hint, skipNote, warnBlock, issues.length ? chips : null].filter(Boolean)
      if (!issues.length) {
        S.transient.manuscriptAuditBodyEl.replaceChildren(...head, h('div', { class: 'wd-empty' }, '没有发现需要处理的审读问题。AI 检查仅供参考，仍建议通读一遍。'))
        return
      }
      if (!shown.length) {
        S.transient.manuscriptAuditBodyEl.replaceChildren(...head, h('div', { class: 'wd-empty' }, `「${manuscriptCategoryLabel(filter)}」类别下没有待处理问题。`))
        return
      }
      const rows = shown.map((issue, i) => {
        const hit = issue.chapterId ? findChapter(S.data.outline || [], issue.chapterId) : null
        const title = hit ? (hit.node.title || '未命名章节') : (issue.chapterTitle || '')
        const rel = issue.relatedChapterId ? findChapter(S.data.outline || [], issue.relatedChapterId) : null
        const relTitle = rel ? (rel.node.title || '未命名章节') : (issue.relatedChapterTitle || '')
        let where = '全稿 · 文献池'
        if (title && relTitle) where = `${title} ↔ ${relTitle}`
        else if (title) where = title
        const canRevise = !!(issue.chapterId && issue.quote)
        return h('div', { class: 'wd-audit-item', dataset: { msCategory: issue.category || '', msChapter: issue.chapterId || '' } },
          h('div', { class: 'wd-audit-item-head' },
            h('span', { class: 'wd-badge wd-badge-accent' }, issue.categoryLabel || manuscriptCategoryLabel(issue.category)),
            h('span', { class: 'wd-audit-idx' }, String(i + 1)),
            h('span', { class: 'wd-outline-audit-where' }, `位置：${where}`),
          ),
          issue.quote ? h('div', { class: 'wd-audit-quote' }, `「${issue.quote}」`) : null,
          issue.relatedQuote ? h('div', { class: 'wd-audit-quote wd-ms-relquote' }, `相关原句：「${issue.relatedQuote}」`) : null,
          issue.refKey ? h('div', { class: 'wd-outline-audit-note' }, `文献键：${issue.refKey}`) : null,
          issue.problem ? h('div', { class: 'wd-audit-problem' }, issue.problem) : null,
          issue.suggestion ? h('div', { class: 'wd-audit-suggestion' }, '建议：' + issue.suggestion) : null,
          (issue.chapterId || canRevise) ? h('div', { class: 'wd-audit-actions' },
            issue.chapterId ? h('button', {
              class: 'wd-btn wd-btn-sm', type: 'button', dataset: { msLocate: issue.chapterId },
              onClick: () => locateManuscriptIssue(issue),
            }, '定位') : null,
            canRevise ? h('button', {
              class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', dataset: { msRevise: issue.chapterId },
              onClick: () => applyManuscriptIssueAsRevision(issue),
            }, ic('spark', 12), '生成修改建议') : null,
          ) : null,
        )
      })
      S.transient.manuscriptAuditBodyEl.replaceChildren(...head, h('div', { class: 'wd-audit-list' }, rows))
    }

    function locateManuscriptIssue(issue) {
      closeAllModals(true)
      const hit = findChapter(S.data.outline || [], issue.chapterId)
      if (!hit) { toast('章节已不存在', 'err'); return }
      if (S.ui.mode !== 'body') setMode('body')
      const run = () => {
        try {
          bodyJumpTo(issue.chapterId)
        } catch { /* ignore */ }
        if (!issue.quote) return
        setTimeout(() => { selectQuoteInChapterEditor(issue.chapterId, issue.quote, issue.start, issue.end) }, 220)
      }
      setTimeout(run, 80)
    }

    /** 把一条审读问题转成修订请求：只把该原句选段送入预览，作者确认后才会写入。 */
    function applyManuscriptIssueAsRevision(issue) {
      const hit = findChapter(S.data.outline || [], issue.chapterId)
      if (!hit) { toast('章节已不存在', 'err'); return }
      const quote = String(issue.quote || '')
      if (!quote) { toast('这条问题没有可定位的原句，请先用「定位」进入本章手动修改', 'warn'); return }
      const draft = String(hit.node.draft || '')
      const start = draft.indexOf(quote)
      if (start < 0) { toast('原句已在正文中变化，无法定位；请重新审读后再试', 'warn'); return }
      closeAllModals(true)
      if (S.ui.mode !== 'body') setMode('body')
      const relate = issue.relatedChapterTitle ? `（关联章节：${issue.relatedChapterTitle}）` : ''
      const instruction = `针对以下全稿审读问题修改这个选段；除问题所指之处，尽量保持原意、事实和原引用标记不变：\n问题：${issue.problem || '按审读建议改进'}${relate}\n修改建议：${issue.suggestion || '在不改变原意与引用标记的前提下改进表达'}`
      setTimeout(() => {
        try {
          bodyJumpTo(issue.chapterId)
        } catch { /* ignore */ }
        setTimeout(() => {
          const sel = { chapterId: issue.chapterId, start, end: start + quote.length, text: quote, draft }
          S.transient.sel = sel
          reviseSelection('revise', { sel, instruction })
        }, 180)
      }, 60)
    }

    /* ═══════════ ① 笔记详情「✦ 建议挂到…」：AI 只给候选章节，确认后只改关联，不改正文 ═══════════ */


    function noteTitleOf(noteId) {
      const n = (S.data.notes || []).find(x => x.id === noteId)
      return (n && n.title) || '未命名笔记'
    }

    function runNoteLinkSuggest(noteId) {
      if (!S.data.project || !requireModel()) return
      const note = (S.data.notes || []).find(n => n.id === noteId)
      if (!note) { toast('这条笔记不存在或尚未保存', 'err'); return }
      if (!String(note.content || '').trim()) { toast('这条笔记还没有内容，无法判断适合挂到哪一章', 'warn'); return }
      if (!flattenOutline(S.data.outline || []).length) { toast('项目还没有章节大纲：先到 ② 大纲里建立章节', 'warn'); return }
      closeAiPopover()
      const st = { noteId, loading: true, error: '', result: null, selected: new Set(), busy: false }
      S.transient.noteLinkModal = st
      const body = h('div', { class: 'wd-audit wd-link-sug' })
      const confirmBtn = h('button', {
        class: 'wd-btn wd-btn-primary', type: 'button', dataset: { linkConfirm: '1' }, disabled: true,
        onClick: () => applyNoteLinkSuggestions(),
      }, '确认挂接')
      S.transient.noteLinkConfirmBtn = confirmBtn
      const overlay = showModal({
        title: '建议挂到… · ' + (note.title || '未命名笔记'),
        width: 720,
        content: body,
        footer: [
          h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, '关闭'),
          h('button', {
            class: 'wd-btn', type: 'button',
            onClick: () => { if (S.transient.noteLinkModal && S.transient.noteLinkModal.loading) return; executeNoteLinkSuggest(st.noteId) },
          }, ic('refresh', 13), '重新建议'),
          confirmBtn,
        ],
        onClose: () => { S.transient.noteLinkModal = null; S.transient.noteLinkBodyEl = null; S.transient.noteLinkConfirmBtn = null; st.selected = new Set() },
      })
      S.transient.noteLinkBodyEl = overlay.querySelector('.wd-modal-body')
      paintNoteLinkModal()
      executeNoteLinkSuggest(noteId)
    }

    async function executeNoteLinkSuggest(noteId) {
      if (!S.data.project || !requireModel()) return
      const st = S.transient.noteLinkModal && S.transient.noteLinkModal.noteId === noteId ? S.transient.noteLinkModal : (S.transient.noteLinkModal = { noteId, loading: true, error: '', result: null, selected: new Set(), busy: false })
      st.loading = true
      st.error = ''
      st.result = null
      st.selected = new Set()
      paintNoteLinkModal()
      try {
        const r = await api(`/projects/${S.data.project.id}/notes/${noteId}/link-suggestions`, {
          method: 'POST', body: { provider: S.ui.model.provider, model: S.ui.model.model },
        })
        if (S.transient.noteLinkModal !== st) return
        // 客户端再次校验：章节仍在、未被删除、且尚未挂过
        const suggestions = (Array.isArray(r.suggestions) ? r.suggestions : []).filter(s => {
          if (!s || !s.chapterId) return false
          const hit = findChapter(S.data.outline || [], s.chapterId)
          if (!hit) return false
          const linked = Array.isArray(hit.node.noteIds) ? hit.node.noteIds : []
          return !linked.includes(noteId)
        })
        st.result = { ...(r || {}), suggestions, modelLabel: aiModelLabel() }
        st.selected = new Set(suggestions.map(s => s.chapterId))
        st.loading = false
        st.error = ''
      } catch (e) {
        if (S.transient.noteLinkModal !== st) return
        st.loading = false
        st.error = (e && e.message) || String(e)
      }
      paintNoteLinkModal()
    }

    function updateNoteLinkConfirmState() {
      if (!S.transient.noteLinkConfirmBtn || !S.transient.noteLinkModal) return
      const n = S.transient.noteLinkModal.selected ? S.transient.noteLinkModal.selected.size : 0
      const busy = !!(S.transient.noteLinkModal.busy || S.transient.noteLinkModal.loading || S.transient.noteLinkModal.error)
      S.transient.noteLinkConfirmBtn.disabled = busy || n === 0
      S.transient.noteLinkConfirmBtn.textContent = S.transient.noteLinkModal.busy ? '挂接中…' : (n ? `确认挂到 ${n} 个章节` : '确认挂接')
    }

    function paintNoteLinkModal() {
      const st = S.transient.noteLinkModal
      if (!st || !S.transient.noteLinkBodyEl) return
      if (st.loading) {
        S.transient.noteLinkBodyEl.replaceChildren(
          h('div', { class: 'wd-audit-loading' }, ic('spark', 14), `AI 正在阅读「${noteTitleOf(st.noteId)}」并对照大纲判断适合挂到哪一章…`),
          h('div', { class: 'wd-form-hint' }, '只读建议，不会改动任何章节关联。'),
        )
        updateNoteLinkConfirmState()
        return
      }
      if (st.error) {
        S.transient.noteLinkBodyEl.replaceChildren(
          h('div', { class: 'wd-audit-err' }, '生成建议失败：' + st.error),
          h('div', { class: 'wd-form-hint' }, '笔记和章节关联都没有被改动。可以点「重新建议」再试。'),
        )
        updateNoteLinkConfirmState()
        return
      }
      const r = st.result || {}
      const suggestions = Array.isArray(r.suggestions) ? r.suggestions : []
      const linked = (Array.isArray(r.currentChapterIds) ? r.currentChapterIds : []).map(id => {
        const hit = findChapter(S.data.outline || [], id)
        return hit ? (hit.node.title || '未命名章节') : id
      })
      const meta = h('div', { class: 'wd-audit-meta' },
        `笔记「${r.noteTitle || noteTitleOf(st.noteId)}」 · 大纲 ${(r.context && r.context.chapters) || flattenOutline(S.data.outline || []).length} 章 · 模型 ${r.modelLabel || r.model || aiModelLabel()}`,
      )
      const current = h('div', { class: 'wd-form-hint' }, linked.length ? `目前挂在：${linked.join('、')}` : '目前还没有挂到任何章节')
      const hint = h('div', { class: 'wd-form-hint' }, 'AI 只提出候选章节。确认后只把这条笔记挂到勾选的章节（追加关联，不解除已有挂接，不改正文与其它章节）；应用前会自动保存版本快照。')
      if (!suggestions.length) {
        S.transient.noteLinkBodyEl.replaceChildren(meta, current, hint,
          h('div', { class: 'wd-empty' }, linked.length ? '没有发现其它明显适合的新章节。' : 'AI 没有找到明显适合的章节：可以检查大纲里的各章规划是否已填写，或手动在章节里挂接。'))
        updateNoteLinkConfirmState()
        return
      }
      const rows = suggestions.map(s => {
        const hit = findChapter(S.data.outline || [], s.chapterId)
        const title = hit ? (hit.node.title || '未命名章节') : (s.chapterTitle || '未命名章节')
        const cb = h('input', {
          type: 'checkbox', checked: st.selected.has(s.chapterId), 'data-link-chapter': s.chapterId,
          'aria-label': `挂到「${title}」`,
          onChange: e => {
            if (!S.transient.noteLinkModal) return
            if (e.target.checked) S.transient.noteLinkModal.selected.add(s.chapterId)
            else S.transient.noteLinkModal.selected.delete(s.chapterId)
            updateNoteLinkConfirmState()
          },
        })
        return h('label', { class: 'wd-link-sug-item', dataset: { linkChapter: s.chapterId } },
          cb,
          h('div', { class: 'wd-link-sug-body' },
            h('div', { class: 'wd-link-sug-title' }, title, hit ? h('span', { class: 'wd-link-sug-path' }, ` · ${s.label || s.path || ''}`) : null),
            h('div', { class: 'wd-link-sug-reason' }, s.reason || 'AI 认为这条笔记与该章相关'),
          ),
        )
      })
      S.transient.noteLinkBodyEl.replaceChildren(meta, current, hint, h('div', { class: 'wd-link-sug-list' }, rows))
      updateNoteLinkConfirmState()
    }

    /** 把这条笔记追加挂到所选章节（只改关联：通过规划稿 note_ref 同步，不改正文），写前建 before-links 快照。 */
    async function applyNoteLinkSuggestions() {
      const st = S.transient.noteLinkModal
      if (!st || st.busy || st.loading || st.error) return
      const r = st.result || {}
      const all = Array.isArray(r.suggestions) ? r.suggestions : []
      const chosen = all.filter(s => s && st.selected.has(s.chapterId))
      if (!chosen.length) { toast('请先勾选要挂到的章节', 'warn'); return }
      if (!S.data.project) return
      st.busy = true
      st.error = ''
      paintNoteLinkModal()
      try {
        const snapshotId = await createBeforeLinksSnapshot()
        const added = []
        for (const s of chosen) {
          const hit = findChapter(S.data.outline || [], s.chapterId)
          if (!hit) continue
          const cur = Array.isArray(hit.node.noteIds) ? hit.node.noteIds : []
          if (cur.includes(st.noteId)) continue
          let ok = false
          try {
            ok = !!boardPlanAppendNoteRef(s.chapterId, st.noteId, 'board')
          } catch { ok = false }
          if (!ok) appendNoteRefToPlan(hit.node, st.noteId)
          added.push(s.chapterId)
        }
        if (!added.length) {
          toast('所选章节已经挂过这条笔记了，无需重复挂接')
          if (S.transient.noteLinkModal === st) closeModal(true)
          return
        }
        await saveOutlineNow()
        boardPlanPaintChrome()
        if (S.ui.mode === 'library' && S.ui.noteView === 'board') {
          boardRefresh()
        } else {
          refreshChapterView()
        }
        if (S.transient.noteLinkModal === st) closeModal(true)
        const opts = snapshotId
          ? { duration: 9000, action: { label: '撤销', onClick: () => { undoAiApply(snapshotId, null) } } }
          : {}
        toast(`已把「${noteTitleOf(st.noteId)}」挂到 ${added.length} 个章节（未改动正文）`, 'ok', opts)
      } catch (e) {
        if (S.transient.noteLinkModal === st) {
          st.busy = false
          st.error = (e && e.message) || String(e)
          paintNoteLinkModal()
        }
        toast('挂接失败：' + ((e && e.message) || String(e)), 'err')
      }
    }
