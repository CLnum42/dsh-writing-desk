    /* ───────────── 统一「AI 写作」动作层：请求、状态、写回与撤销 ───────────── */

    function aiwTargetKey(target) {
      if (!target) return ''
      const pid = (S.data.project && S.data.project.id) || 'p'
      if (target.kind === 'selection') {
        const r = target.selection || {}
        return `${pid}:sel:${target.sourceKind || ''}:${target.targetId || ''}:${Number(r.offsetHint) || 0}:${(r.quote || '').length}`
      }
      return `${pid}:${target.kind || ''}:${target.targetId || ''}`
    }

    function aiwSelectionTarget(sel, sourceKind, targetId) {
      if (!sel) return null
      const text = String(sel.text || sel.quote || '')
      const draft = String(sel.draft || '')
      const start = Number.isFinite(Number(sel.start)) ? Math.max(0, Number(sel.start)) : 0
      return {
        kind: 'selection', sourceKind, targetId,
        selection: {
          quote: text, offsetHint: start,
          before: draft.slice(Math.max(0, start - 80), start),
          after: draft.slice(start + text.length, start + text.length + 80),
        },
      }
    }

    function aiwTargetFromSelection(sel) {
      if (!sel) return null
      if (sel.sourceKind === 'note') return aiwSelectionTarget(sel, 'note', sel.targetId || sel.noteId)
      if (sel.sourceKind === 'plan') return aiwSelectionTarget(sel, 'plan', sel.targetId || sel.chapterId)
      return aiwSelectionTarget(sel, 'chapter', sel.chapterId || sel.targetId)
    }

    /** 读取目标当前正文的纯文本（优先用编辑器里的即时草稿，避免刚输入完还停在旧保存值）。 */
    function aiwTargetPlainText(target) {
      if (!target) return ''
      if (target.kind === 'selection') return String((target.selection && target.selection.quote) || '')
      if (target.kind === 'note') {
        const st = S.transient.libDetailState
        if (st && st.kind === 'note' && st.id === target.targetId && typeof st.content === 'string') return st.content
        const n = (S.data.notes || []).find(x => x && x.id === target.targetId)
        return String((n && n.content) || '')
      }
      if (target.kind === 'plan') {
        const hit = findChapter(S.data.outline || [], target.targetId)
        const node = hit && hit.node
        if (!node) return ''
        let text = ''
        if (node.planDoc && typeof richDocToPlainText === 'function') {
          try { text = String(richDocToPlainText(node.planDoc) || '') } catch { text = '' }
        }
        if (!text.trim()) text = String(node.plan || node.gist || '')
        return text
      }
      if (target.kind === 'chapter') {
        const hit = findChapter(S.data.outline || [], target.targetId)
        return String((hit && hit.node && hit.node.draft) || '')
      }
      return ''
    }

    function aiwLimitLabel(n) {
      return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
    }

    function aiwNoteLooksFragmentary(text) {
      const s = String(text || '').trim()
      if (!s || s.length > 600) return false
      if (/^(?:[-*•]\s+|\d+[.、)]\s*)/m.test(s)) return true
      const lines = s.split(/\n+/).map(x => x.trim()).filter(Boolean)
      return lines.length >= 2 && lines.filter(l => l.length <= 40).length >= 2
    }

    /** 按目标当前内容决定可用动作、推荐动作和是否超长；隐藏会对空内容 / 超长内容必然失败的动作。 */
    function aiwTargetAvailability(target) {
      if (!target || !target.kind) return { actions: [], recommended: '', empty: false, overLimit: false, limit: 0, message: '' }
      const kind = target.kind
      const base = writingAiActionsForTarget(kind)
      if (kind === 'selection') {
        const quote = String((target.selection && target.selection.quote) || '').trim()
        const limit = WRITING_AI_SELECTION_MAX_CHARS
        const overLimit = quote.length > limit
        return {
          actions: overLimit || !quote ? [] : base,
          recommended: overLimit || !quote ? '' : (base[0] || ''),
          empty: !quote, overLimit, limit,
          message: overLimit ? `选中的文字超过 ${aiwLimitLabel(limit)} 字，请缩小选区后再试` : (quote ? '' : '请先选中要处理的文字'),
        }
      }
      const text = aiwTargetPlainText(target).trim()
      const limit = kind === 'plan' ? WRITING_AI_PLAN_MAX_CHARS : WRITING_AI_MAX_CHARS
      const empty = !text
      const overLimit = text.length > limit
      if (overLimit) {
        return { actions: [], recommended: '', empty, overLimit, limit, message: `当前内容超过 ${aiwLimitLabel(limit)} 字，整篇动作不可用；请先选中要处理的一段再使用 AI 写作。` }
      }
      let ids = base.slice()
      let recommended = ids[0] || ''
      if (kind === 'note') {
        if (empty) { ids = ['note.custom']; recommended = 'note.custom' }
        else recommended = aiwNoteLooksFragmentary(text) ? 'note.organize_paragraphs' : 'note.polish'
      } else if (kind === 'plan') {
        if (empty) { ids = ['plan.compose_from_notes', 'plan.custom']; recommended = 'plan.compose_from_notes' }
      } else if (kind === 'chapter') {
        if (empty) { ids = ['chapter.draft_from_plan', 'chapter.custom']; recommended = 'chapter.draft_from_plan' }
        else { ids = ['chapter.continue', 'chapter.rewrite', 'chapter.polish', 'chapter.custom']; recommended = 'chapter.continue' }
      }
      ids = ids.filter(id => base.includes(id))
      return { actions: ids, recommended, empty, overLimit, limit, message: '' }
    }

    function aiwActionListForTarget(target) {
      return aiwTargetAvailability(target).actions
    }

    function aiwCurrentDraft(targetKey) {
      const drafts = S.ui.aiw && S.ui.aiw.drafts ? S.ui.aiw.drafts : {}
      return drafts[targetKey] || null
    }

    function aiwSaveDraft() {
      const a = S.ui.aiw
      if (!a || !a.targetKey) return
      S.ui.aiw.drafts = S.ui.aiw.drafts || {}
      S.ui.aiw.drafts[a.targetKey] = {
        actionId: a.actionId || '',
        requirement: a.requirement || '',
        customInstruction: a.customInstruction || '',
        applyMode: a.applyMode || '',
      }
    }

    function aiwEligibleAction(target, actionId) {
      return aiwActionListForTarget(target).includes(actionId) ? actionId : ''
    }

    /** 打开统一「AI 写作」面板：只记录目标与配置，不在打开时发起任何写操作。 */
    function openAiWritingPanel(target, anchor, opts = {}) {
      if (!S.data.project) return
      if (projectIsArchived()) { toast('项目已归档，当前为只读；取消归档后才能使用 AI 写作', 'warn'); return }
      if (!target || !target.kind) { toast('没有可写的目标', 'warn'); return }
      if (target.kind === 'selection' && !(target.selection && String(target.selection.quote || '').trim())) { toast('请先选中要处理的文字', 'warn'); return }
      const activeEl = document.activeElement
      S.transient.aiwFocusBack = (anchor && typeof anchor.focus === 'function')
        ? anchor
        : ((opts.returnFocus && typeof opts.returnFocus.focus === 'function')
          ? opts.returnFocus
          : (activeEl && activeEl !== document.body ? activeEl : null))
      try { hideRichSelectionBar() } catch { /* ignore */ }
      try { closeMenus() } catch { /* ignore */ }
      if (S.transient.aiwTask && S.transient.aiwTask.abortController) { try { S.transient.aiwTask.abortController.abort() } catch { /* ignore */ } }
      const key = aiwTargetKey(target)
      const saved = aiwCurrentDraft(key) || {}
      const availability = aiwTargetAvailability(target)
      const fallbackAction = aiwEligibleAction(target, opts.actionId) || aiwEligibleAction(target, saved.actionId) || availability.recommended || ''
      const a = S.ui.aiw
      a.open = true
      a.target = target
      a.targetKey = key
      a.actionId = fallbackAction
      a.requirement = opts.requirement !== undefined ? String(opts.requirement) : String(saved.requirement || '')
      a.customInstruction = opts.customInstruction !== undefined ? String(opts.customInstruction) : String(saved.customInstruction || '')
      a.applyMode = opts.applyMode !== undefined ? String(opts.applyMode) : String(saved.applyMode || '')
      const rect = anchor && typeof anchor.getBoundingClientRect === 'function' ? anchor.getBoundingClientRect() : (opts.rect || null)
      const hasRect = !!(rect && (rect.width > 0 || rect.height > 0 || rect.left !== 0 || rect.top !== 0 || rect.right !== 0 || rect.bottom !== 0))
      S.transient.aiwAnchor = hasRect ? { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height } : null
      S.transient.aiwTask = null
      aiwSaveDraft()
      renderAiWritingPanel()
      if (opts.autoRun) setTimeout(() => { try { void aiwGenerate() } catch { /* ignore */ } }, 0)
      else {
        setTimeout(() => {
          const input = S.transient.aiwEl && S.transient.aiwEl.querySelector('[data-aiw-req]')
          const fallback = S.transient.aiwEl && S.transient.aiwEl.querySelector('.wd-aiw-panel')
          const targetFocus = input || fallback
          if (targetFocus && targetFocus.focus) { try { targetFocus.focus({ preventScroll: true }) } catch { /* ignore */ } }
        }, 0)
      }
    }

    function aiwClose(opts = {}) {
      const task = S.transient.aiwTask
      if (task && task.abortController && task.status === 'streaming') { try { task.abortController.abort() } catch { /* ignore */ } }
      // 正在写入（applying）时不能把 task 丢掉：请求已经在服务端执行，丢了之后成功没有撤销入口、失败也没有任何提示
      const applying = !!(task && task.status === 'applying')
      if (applying && !opts.silent) { try { toast('正在写入，完成后会提示；也可在历史记录里撤销') } catch { /* ignore */ } }
      if (S.ui.aiw) S.ui.aiw.open = false
      if (S.ui.aiw) S.ui.aiw.target = null
      if (!applying) S.transient.aiwTask = null
      S.transient.aiwAnchor = null
      const focusBack = S.transient.aiwFocusBack
      S.transient.aiwFocusBack = null
      if (!opts.silent) { try { renderAiWritingPanel() } catch { /* ignore */ } }
      if (!opts.silent && focusBack && focusBack.isConnected !== false && typeof focusBack.focus === 'function') {
        setTimeout(() => { try { focusBack.focus({ preventScroll: true }) } catch { /* ignore */ } }, 0)
      }
    }

    function aiwSetAction(actionId) {
      if (!S.ui.aiw || !aiwEligibleAction(S.ui.aiw.target, actionId)) return
      if (S.transient.aiwTask && S.transient.aiwTask.status === 'streaming') return
      S.ui.aiw.actionId = actionId
      S.transient.aiwTask = null
      aiwSaveDraft()
      renderAiWritingPanel()
    }

    function aiwSetRequirement(value) {
      if (!S.ui.aiw) return
      const action = writingAiAction(S.ui.aiw.actionId)
      if (action && action.custom) S.ui.aiw.customInstruction = String(value == null ? '' : value)
      else S.ui.aiw.requirement = String(value == null ? '' : value)
      aiwSaveDraft()
    }

    function aiwSetApplyMode(mode) {
      if (!S.ui.aiw) return
      S.ui.aiw.applyMode = String(mode || '')
      const task = S.transient.aiwTask
      if (task && task.status === 'done') { task.applyMode = mode; task.warningAccepted = false }
      aiwSaveDraft()
      renderAiWritingPanel()
    }

    function aiwResetPreview() {
      const task = S.transient.aiwTask
      if (task && task.abortController && task.status === 'streaming') { try { task.abortController.abort() } catch { /* ignore */ } }
      S.transient.aiwTask = null
      renderAiWritingPanel()
    }

    function aiwStop() {
      const task = S.transient.aiwTask
      if (task && task.abortController) { try { task.abortController.abort() } catch { /* ignore */ } }
    }

    function aiwRefreshDraftFromServer() {
      const task = S.transient.aiwTask
      if (task && task.status === 'stale') {
        S.transient.aiwTask = null
        aiwSaveDraft()
        renderAiWritingPanel()
      }
    }

    async function aiwGenerate() {
      if (!S.data.project || !requireModel()) return
      const a = S.ui.aiw
      if (!a || !a.open || !a.target) return
      if (S.transient.aiwTask && S.transient.aiwTask.status === 'streaming') { toast('正在生成中，请稍候或先停止', 'warn'); return }
      const action = writingAiAction(a.actionId)
      const availability = aiwTargetAvailability(a.target)
      if (!action || !aiwEligibleAction(a.target, a.actionId)) {
        toast(availability.message || '请选择当前对象可用的动作', 'warn')
        return
      }
      const custom = action.custom ? String(a.customInstruction || '').trim() : ''
      if (action.custom && !custom) {
        const input = S.transient.aiwEl && S.transient.aiwEl.querySelector('[data-aiw-req]')
        const errEl = S.transient.aiwEl && S.transient.aiwEl.querySelector('[data-aiw-req-err]')
        if (errEl) errEl.classList.add('is-on')
        if (input) {
          try { input.setAttribute('aria-invalid', 'true') } catch { /* ignore */ }
          if (input.focus) { try { input.focus() } catch { /* ignore */ } }
        }
        return
      }
      aiwSaveDraft()
      const ctrl = new AbortController()
      const prevTask = S.transient.aiwTask
      const task = {
        status: 'streaming', actionId: a.actionId, actionLabel: action.label,
        target: a.target, targetKey: a.targetKey,
        requirement: a.requirement || '', customInstruction: a.customInstruction || '',
        text: '', error: '', modelLabel: aiModelLabel(), abortController: ctrl,
        applyOptions: [], defaultApplyMode: '', applyMode: a.applyMode || '',
        targetFingerprint: '', context: null, preview: null, warnings: [],
        applied: false, undo: null, result: null,
        clientTaskId: `aiw-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        applyRequestId: `aiw-apply-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      }
      S.transient.aiwTask = task
      if (prevTask && prevTask.abortController && prevTask.abortController !== ctrl) { try { prevTask.abortController.abort() } catch { /* ignore */ } }
      renderAiWritingPanel()
      const pid = S.data.project.id
      try {
        await postSse(`/projects/${pid}/writing-ai/preview`, {
          clientTaskId: task.clientTaskId,
          provider: S.ui.model.provider, model: S.ui.model.model,
          actionId: task.actionId, target: task.target,
          requirement: task.requirement, customInstruction: task.customInstruction,
        }, ctrl.signal, evt => {
          if (S.transient.aiwTask !== task) return
          if (evt.type === 'start') {
            task.targetFingerprint = evt.targetFingerprint || ''
            task.applyOptions = Array.isArray(evt.applyOptions) ? evt.applyOptions : []
            task.defaultApplyMode = evt.defaultApplyMode || ''
            if (!task.applyMode || !task.applyOptions.includes(task.applyMode)) task.applyMode = task.defaultApplyMode || task.applyOptions[0] || ''
            task.context = evt.context || null
            if (evt.model) task.modelLabel = evt.model
            aiwSaveDraft()
            renderAiWritingPanel()
          } else if (evt.type === 'delta') {
            task.text += evt.text || ''
            task.status = 'streaming'
            updateAiWritingStreamEl(task)
          } else if (evt.type === 'done') {
            task.status = 'done'
            task.text = evt.text || task.text
            task.preview = {
              wordDelta: evt.wordDelta || null,
              citationDelta: evt.citationDelta || null,
              structureDelta: evt.structureDelta || null,
              warnings: Array.isArray(evt.warnings) ? evt.warnings : [],
            }
            task.warnings = task.preview.warnings
            task.context = evt.context || task.context
            if (evt.model) task.modelLabel = evt.model
          } else if (evt.type === 'error') {
            task.status = 'error'
            task.error = evt.message || '模型生成失败'
          } else if (evt.type === 'aborted') {
            task.aborted = true
          }
        })
        if (S.transient.aiwTask !== task) return
        if (task.aborted) {
          if (String(task.text || '').trim()) {
            task.status = 'done'
            task.preview = task.preview || { warnings: [{ code: 'ABORTED', message: '生成已停止，下方是已生成的部分', level: 'warn' }] }
            task.warnings = task.preview.warnings
            renderAiWritingPanel()
          } else {
            S.transient.aiwTask = null
            renderAiWritingPanel()
          }
          return
        }
        task.status = task.error ? 'error' : 'done'
        // Q-19：还没开始生成就被服务端拒绝（例如本节没有挂接笔记）时，不进入假的「结果预览」卡，留在配置面板并提示原因
        if (task.status === 'error' && !String(task.text || '').trim() && !task.applyOptions.length && !task.targetFingerprint) {
          const msg = task.error || '这次无法生成'
          S.transient.aiwTask = null
          renderAiWritingPanel()
          toast(msg, 'warn')
          return
        }
        renderAiWritingPanel()
      } catch (e) {
        if (S.transient.aiwTask !== task) return
        if (e && e.name === 'AbortError') {
          if (String(task.text || '').trim()) { task.status = 'done'; task.aborted = true; task.preview = task.preview || { warnings: [{ code: 'ABORTED', message: '生成已停止，下方是已生成的部分', level: 'warn' }] }; task.warnings = task.preview.warnings; renderAiWritingPanel() }
          else { S.transient.aiwTask = null; renderAiWritingPanel() }
          return
        }
        task.status = 'error'
        task.error = e && e.message ? e.message : String(e)
        if (!String(task.text || '').trim() && !task.applyOptions.length && !task.targetFingerprint) {
          const msg = task.error || '这次无法生成'
          S.transient.aiwTask = null
          renderAiWritingPanel()
          toast(msg, 'warn')
          return
        }
        renderAiWritingPanel()
      }
    }

    function aiwApplyConfirmMessage(err, task) {
      const base = err && err.message ? err.message : '这次写入需要确认'
      const extra = []
      if (task && task.target && task.target.kind === 'selection') extra.push('确认后会替换你选中的文字，并在历史里保留写前版本。')
      else extra.push('确认后会写入目标，并在历史 / 版本里保留写前版本，可在应用后撤销。')
      return `${base}\n\n${extra.join('')}`
    }

    async function aiwApply() {
      const a = S.ui.aiw
      const task = S.transient.aiwTask
      if (!a || !task || task.status !== 'done' || !task.targetFingerprint) return
      if (!String(task.text || '').trim()) { toast('没有可应用的文字', 'warn'); return }
      const mode = task.applyMode || task.defaultApplyMode
      if (!mode) { toast('请选择写回方式', 'warn'); return }
      const pid = S.data.project.id
      task.status = 'applying'
      task.error = ''
      renderAiWritingPanel()
      const payload = () => ({
        actionId: task.actionId, target: task.target, targetFingerprint: task.targetFingerprint,
        text: task.text, applyMode: mode,
        requirement: task.requirement || '', customInstruction: task.customInstruction || '',
        requestId: task.applyRequestId || '',
        confirmLoss: false,
      })
      try {
        let r
        try {
          r = await api(`/projects/${pid}/writing-ai/apply`, { method: 'POST', body: payload() })
        } catch (err) {
          if (err && err.code === 'APPLY_NEEDS_CONFIRM') {
            const ok = await confirmDialog({ title: '确认写入', message: aiwApplyConfirmMessage(err, task), confirmText: '确认写入' })
            if (!ok) { task.status = 'done'; renderAiWritingPanel(); return }
            r = await api(`/projects/${pid}/writing-ai/apply`, { method: 'POST', body: { ...payload(), confirmLoss: true } })
          } else { throw err }
        }
        task.status = 'applied'
        task.applied = true
        task.undo = r.undo || null
        task.result = r.result || null
        task.targetFingerprint = ''
        await aiwReloadProjectData(task.target, r)
        toast('AI 写作内容已写入，可在面板里撤销', 'ok', { duration: 9000, action: { label: '撤销', onClick: () => { try { void aiwUndo() } catch { /* ignore */ } } } })
        if (S.transient.aiwTask === task) renderAiWritingPanel()
      } catch (err) {
        const current = S.transient.aiwTask === task
        if (err && err.code === 'TARGET_STALE') {
          task.status = 'stale'
          task.targetFingerprint = ''
          const input = S.transient.aiwEl && S.transient.aiwEl.querySelector('[data-aiw-regen]')
          if (input) { try { input.focus() } catch { /* ignore */ } }
        } else {
          task.status = 'done'
        }
        task.error = err && err.message ? err.message : String(err)
        if (current) { renderAiWritingPanel(); toast(task.error, 'err') }
        else toast('AI 写作写入失败：' + task.error, 'err')
      }
    }

    async function aiwReloadProjectData(target, result) {
      const pid = S.data.project.id
      const noteId = target && (target.kind === 'note' || target.sourceKind === 'note') ? target.targetId : ''
      try {
        if (noteId) {
          const r = await api(`/projects/${pid}/notes?summary=1`)
          setNotesData(r.notes || [])
          const st = S.transient.libDetailState
          if (st && st.kind === 'note' && (st.id === noteId || (result && result.updated && result.updated.id === st.id))) await reloadLibDetailNoteFromServer()
          else refreshRegions(['lib', 'materials'])
        } else {
          const outline = await api(`/projects/${pid}/outline`)
          // AI 写回会替换整棵大纲（正文 / 规划都可能变）：先释放已挂载的富文本实例，
          // 否则局部重绘会把旧 ProseMirror DOM 原样搬回，数据已更新但界面仍显示写入前的正文。
          releaseLiveRichChapterEditors()
          setOutlineData(outline.chapters || [])
          if (outline && typeof outline.revision === 'number') S.data.outlineRevision = outline.revision
          markOutlineSynced()
          refreshRegions(['outline', 'center', 'materials', 'history'])
        }
        const pr = await api(`/projects/${pid}`)
        if (pr && pr.project) S.data.project = pr.project
      } catch (e) {
        toast('写入已成功，但刷新页面数据失败：' + (e.message || e), 'warn')
      }
    }

    async function aiwUndo() {
      const task = S.transient.aiwTask
      const undo = task && task.undo
      if (!task || !undo) return
      const pid = S.data.project.id
      task.status = 'undoing'
      renderAiWritingPanel()
      try {
        if (undo.kind === 'history') {
          await restoreNoteHistoryRequest(pid, undo.noteId, undo.entryId)
        } else if (undo.kind === 'version') {
          const body = { chapterId: undo.chapterId, scope: undo.scope || 'chapter' }
          await api(`/projects/${pid}/versions/${encodeURIComponent(undo.versionId)}/restore-part`, { method: 'POST', body })
        } else if (undo.kind === 'trash') {
          await api(`/projects/${pid}/notes/${encodeURIComponent(undo.noteId)}`, { method: 'DELETE' })
        } else if (undo.kind === 'new_chapter') {
          const o = await api(`/projects/${pid}/outline`)
          const strip = nodes => (Array.isArray(nodes) ? nodes : []).filter(n => n && n.id !== undo.chapterId).map(n => ({ ...n, children: strip(n.children) }))
          const chapters = strip(o.chapters || [])
          const r = await api(`/projects/${pid}/outline`, { method: 'PUT', body: { chapters: outlineStructureNodes(chapters), baseRevision: o.revision } })
          if (r && typeof r.revision === 'number') S.data.outlineRevision = r.revision
        }
        task.undo = null
        task.status = 'undone'
        await aiwReloadProjectData(task.target, { updated: undo })
        toast('已撤销这次 AI 写入', 'ok')
        renderAiWritingPanel()
      } catch (e) {
        task.status = 'applied'
        toast('撤销失败：' + (e.message || e), 'err')
        renderAiWritingPanel()
      }
    }
