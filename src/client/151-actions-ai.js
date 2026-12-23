    function runSectionAudit(chapterId) {
      if (assistantV2TakeoverLegacyTask('section', chapterId)) return
      if (!S.data.project || !requireModel()) return
      const hit = findChapter(S.data.outline || [], chapterId)
      if (!hit) return
      if (!String(hit.node.draft || '').trim()) { toast('这一节还没有正文可以检查；先写一段或生成初稿再检查', 'warn'); return }
      closeAiPopover()
      S.transient.aiAudit = { chapterId, loading: true, error: null, result: null }
      openSectionAuditModal(chapterId)
      executeSectionAudit(chapterId)
    }

    function openSectionAuditModal(chapterId) {
      const hit = findChapter(S.data.outline || [], chapterId)
      const title = (hit && hit.node.title) || '未命名章节'
      const overlay = showModal({
        title: `本节 AI 检查：${title}`,
        width: 720,
        content: h('div', { class: 'wd-audit' }),
        footer: [
          h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, '关闭'),
          h('button', {
            class: 'wd-btn wd-btn-primary', type: 'button',
            onClick: () => { const st = S.transient.aiAudit; if (st && st.loading) return; executeSectionAudit(chapterId) },
          }, ic('refresh', 13), '重新检查'),
        ],
        onClose: () => { S.transient.auditBodyEl = null; S.transient.aiAudit = null },
      })
      S.transient.auditBodyEl = overlay.querySelector('.wd-modal-body')
      paintSectionAudit()
    }

    async function executeSectionAudit(chapterId) {
      if (!S.data.project || !requireModel()) return
      S.transient.aiAudit = { chapterId, loading: true, error: null, result: null }
      paintSectionAudit()
      try {
        const r = await api(`/projects/${S.data.project.id}/chapters/${chapterId}/audit`, {
          method: 'POST', body: { provider: S.ui.model.provider, model: S.ui.model.model },
        })
        if (!S.transient.aiAudit || S.transient.aiAudit.chapterId !== chapterId) return
        S.transient.aiAudit = { chapterId, loading: false, error: null, result: { ...(r || {}), modelLabel: aiModelLabel() } }
      } catch (e) {
        if (!S.transient.aiAudit || S.transient.aiAudit.chapterId !== chapterId) return
        S.transient.aiAudit = { chapterId, loading: false, error: (e && e.message) || String(e), result: null }
      }
      paintSectionAudit()
    }

    function paintSectionAudit() {
      if (!S.transient.auditBodyEl) return
      const st = S.transient.aiAudit
      if (!st) { S.transient.auditBodyEl.replaceChildren(h('div', { class: 'wd-empty' }, '还没有检查结果')); return }
      const hit = findChapter(S.data.outline || [], st.chapterId)
      const title = (hit && hit.node.title) || '未命名章节'
      if (st.loading) {
        S.transient.auditBodyEl.replaceChildren(h('div', { class: 'wd-audit-loading' }, ic('spark', 14), `AI 正在通读「${title}」并核对论证、结构、语言与引用…`))
        return
      }
      if (st.error) {
        S.transient.auditBodyEl.replaceChildren(
          h('div', { class: 'wd-audit-err' }, '检查失败：' + st.error),
          h('div', { class: 'wd-form-hint' }, '不会改动任何正文。可以点「重新检查」再试一次，或关闭后继续写作。'),
        )
        return
      }
      const r = st.result || {}
      const issues = Array.isArray(r.issues) ? r.issues : []
      const meta = h('div', { class: 'wd-audit-meta' },
        `检查范围：本章正文 ${r.wordCount || 0} 字` + (r.targetWords ? `（目标 ${r.targetWords} 字）` : '')
        + ` · 参考挂接笔记 ${(r.context && r.context.notesCount) || 0} 条 · 模型 ${r.modelLabel || r.model || aiModelLabel()}`,
      )
      const hint = h('div', { class: 'wd-form-hint' }, '只读检查，不会改动正文。点「定位」跳到原句；点「生成修改建议」会把该选段送入修订预览，确认后才会写入。')
      if (!issues.length) {
        S.transient.auditBodyEl.replaceChildren(meta, hint, h('div', { class: 'wd-empty' }, '没有发现需要处理的问题。AI 检查仅供参考，仍建议通读一遍。'))
        return
      }
      const rows = issues.map((issue, i) => h('div', { class: 'wd-audit-item' },
        h('div', { class: 'wd-audit-item-head' },
          h('span', { class: 'wd-badge wd-badge-accent' }, issue.categoryLabel || issue.category || '问题'),
          h('span', { class: 'wd-audit-idx' }, String(i + 1)),
        ),
        h('div', { class: 'wd-audit-quote' }, `「${issue.quote || ''}」`),
        issue.problem ? h('div', { class: 'wd-audit-problem' }, issue.problem) : null,
        issue.suggestion ? h('div', { class: 'wd-audit-suggestion' }, '建议：' + issue.suggestion) : null,
        h('div', { class: 'wd-audit-actions' },
          h('button', { class: 'wd-btn wd-btn-sm', type: 'button', onClick: () => locateAuditIssue(st.chapterId, issue) }, '定位'),
          h('button', { class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', onClick: () => applyAuditIssueAsRevision(st.chapterId, issue) }, ic('spark', 12), '生成修改建议'),
        ),
      ))
      S.transient.auditBodyEl.replaceChildren(meta, hint, h('div', { class: 'wd-audit-list' }, rows))
    }

    /** 在章节正文里选中并滚动到 issue.quote 所在位置（富文本与旧 textarea 都支持）。 */
    function locateAuditIssue(chapterId, issue) {
      const hit = findChapter(S.data.outline || [], chapterId)
      if (!hit) { toast('章节已不存在', 'err'); return }
      closeAllModals()
      if (S.ui.mode !== 'write') setMode('write')
      if (S.ui.selectedChapterId !== chapterId) {
        S.ui.selectedChapterId = chapterId
        S.transient.sel = null
        refreshChapterView()
      }
      const quote = String(issue.quote || '')
      const start = Number(issue.start) || 0
      const end = Number(issue.end) || (start + quote.length)
      setTimeout(() => {
        let done = false
        if (typeof S.transient.richChapterEditors !== 'undefined' && S.transient.richChapterEditors) {
          const entry = S.transient.richChapterEditors.get(chapterId)
          const view = entry && entry.handle && entry.handle.view
          if (view && view.state && view.state.doc) {
            try {
              let found = null
              view.state.doc.descendants((node, pos) => {
                if (found) return false
                if (node && node.isText && node.text) {
                  const i = node.text.indexOf(quote)
                  if (i >= 0) found = { from: pos + i, to: pos + i + quote.length }
                }
                return true
              })
              const SelCtor = view.state.selection && view.state.selection.constructor
              if (found && SelCtor && typeof SelCtor.create === 'function') {
                view.dispatch(view.state.tr.setSelection(SelCtor.create(view.state.doc, found.from, found.to)).scrollIntoView())
                try { if (entry.handle.focus) entry.handle.focus() } catch { /* ignore */ }
                try {
                  const at = view.domAtPos ? view.domAtPos(found.from) : null
                  const node = at && at.node
                  const el = node && (node.nodeType === 1 ? node : node.parentElement)
                  if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'center' })
                } catch { /* ignore */ }
                done = true
              }
            } catch { /* fall through to textarea */ }
          }
        }
        if (!done) {
          const ta = draftTextareaOf(chapterId)
          if (ta) {
            try {
              ta.focus()
              ta.setSelectionRange(Math.max(0, start), Math.max(0, end))
              const cur = findChapter(S.data.outline || [], chapterId)
              if (cur) S.transient.sel = { chapterId, start, end, text: quote, draft: String(cur.node.draft || '') }
              if (ta.scrollIntoView) ta.scrollIntoView({ block: 'center' })
            } catch { /* ignore */ }
          }
        }
      }, 100)
    }

    /** 把一条审稿问题转成修订请求：只把该 quote 选段送入预览，确认后才写入。 */
    function applyAuditIssueAsRevision(chapterId, issue) {
      const hit = findChapter(S.data.outline || [], chapterId)
      if (!hit) { toast('章节已不存在', 'err'); return }
      const draft = String(hit.node.draft || '')
      const quote = String(issue.quote || '')
      const start = draft.indexOf(quote)
      if (start < 0) { toast('原句已在正文中变化，无法定位；请重新检查后再试', 'warn'); return }
      closeAllModals()
      if (S.ui.mode !== 'write') setMode('write')
      if (S.ui.selectedChapterId !== chapterId) {
        S.ui.selectedChapterId = chapterId
        refreshChapterView()
      }
      const sel = { chapterId, start, end: start + quote.length, text: quote, draft }
      S.transient.sel = sel
      const instruction = `针对以下审稿问题修改这个选段；除问题所指之处，尽量保持原意、事实和原引用标记不变：\n问题：${issue.problem || '按审稿建议改进'}\n修改建议：${issue.suggestion || '在不改变原意与引用标记的前提下改进表达'}`
      setTimeout(() => { reviseSelection('revise', { sel, instruction }) }, 100)
    }
