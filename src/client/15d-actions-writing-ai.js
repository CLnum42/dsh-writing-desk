    /* ───────────── 统一「AI 写作」动作层：请求、状态、写回与撤销 ───────────── */

    /** AI 写作动作界面标签的语义 key（与共享 ACTIONS.label 一一对应；ACTIONS.label / instruction 固定中文供模型提示词与校验）。 */
    const WRITING_AI_ACTION_LABEL_KEYS = {
      'note.organize_paragraphs': 'aiw.actOrganizeParagraphs',
      'note.organize_outline': 'aiw.actOrganizeOutline',
      'note.polish': 'aiw.actPolish',
      'note.academic': 'aiw.actAcademic',
      'note.concise': 'aiw.actConcise',
      'note.expand': 'aiw.actExpand',
      'note.draft_from_points': 'aiw.actDraftFromPoints',
      'note.custom': 'aiw.actCustomWrite',
      'plan.compose_from_notes': 'aiw.actPlanComposeFromNotes',
      'plan.add_subsection': 'aiw.actPlanAddSubsection',
      'plan.organize_outline': 'aiw.actOrganizeOutline',
      'plan.polish': 'aiw.actPlanPolish',
      'plan.concise': 'aiw.actPlanConcise',
      'plan.custom': 'aiw.actCustomWrite',
      'chapter.draft_from_plan': 'aiw.actChapterDraftFromPlan',
      'chapter.continue': 'aiw.actChapterContinue',
      'chapter.rewrite': 'aiw.actChapterRewrite',
      'chapter.polish': 'aiw.actChapterPolish',
      'chapter.custom': 'aiw.actCustomWrite',
      'selection.polish': 'aiw.actPolish',
      'selection.academic': 'aiw.presetAcademic',
      'selection.concise': 'aiw.presetConcise',
      'selection.expand': 'aiw.actExpand',
      'selection.argue': 'aiw.presetArgue',
      'selection.flow': 'aiw.presetFlow',
      'selection.organize_paragraphs': 'aiw.actOrganizeParagraphs',
      'selection.organize_outline': 'aiw.actOrganizeOutline',
      'selection.custom': 'aiw.actReviseCustom',
    }

    /** 写回方式下拉选项的语义 key（WRITING_AI_APPLY_LABELS 固定中文供服务端校验键存在性）。 */
    const WRITING_AI_APPLY_LABEL_KEYS = {
      'replace': 'aiw.applyReplace',
      'replace_selection': 'aiw.applyReplaceSelection',
      'insert_after_selection': 'aiw.applyInsertAfterSelection',
      'append': 'aiw.applyAppend',
      'new_note': 'aiw.applyNewNote',
      'new_chapter': 'aiw.applyNewChapter',
    }

    function aiwActionDisplayLabel(actionId, fallbackLabel) {
      const key = WRITING_AI_ACTION_LABEL_KEYS[actionId]
      return key ? tr(key) : (fallbackLabel || '')
    }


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
          message: (overLimit ? tr('aiw.selectionOverLimitMsg', { limit: aiwLimitLabel(limit) }) : (quote ? '' : tr('aiw.selectTextHandleFirst'))),
        }
      }
      const text = aiwTargetPlainText(target).trim()
      const limit = kind === 'plan' ? WRITING_AI_PLAN_MAX_CHARS : WRITING_AI_MAX_CHARS
      const empty = !text
      const overLimit = text.length > limit
      if (overLimit) {
        return { actions: [], recommended: '', empty, overLimit, limit, message: tr('aiw.contentOverLimitMsg', { limit: aiwLimitLabel(limit) }) }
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
      if (projectIsArchived()) { toast(tr('lib.detail.projectIsArchivedReadOnly5'), 'warn'); return }
      if (!target || !target.kind) { toast(tr('aiw.noWritableTarget'), 'warn'); return }
      if (target.kind === 'selection' && !(target.selection && String(target.selection.quote || '').trim())) { toast(tr('aiw.selectTextHandleFirst'), 'warn'); return }
      const activeEl = document.activeElement
      S.transient.aiwFocusBack = (anchor && typeof anchor.focus === 'function')
        ? anchor
        : ((opts.returnFocus && typeof opts.returnFocus.focus === 'function')
          ? opts.returnFocus
          : (activeEl && activeEl !== document.body ? activeEl : null))
      try { hideRichSelectionBar() } catch { /* ignore */ }
      try { closeMenus() } catch { /* ignore */ }
      // 右侧抽屉共用同一槽位：打开 AI 写作先收起文献详情 / 提交历史 / AI 审读
      try { if (typeof closeDetailDrawer === 'function') closeDetailDrawer() } catch { /* ignore */ }
      try { if (typeof closeAiPopover === 'function') closeAiPopover() } catch { /* ignore */ }
      try { if (S.ui.historyOpen && typeof toggleHistory === 'function') toggleHistory(false) } catch { /* ignore */ }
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
      S.transient.aiwTask = null
      aiwSaveDraft()
      // 宽窗口 ②③④：AI 写作直接作为临时右栏进入布局（同槽位同宽度，正文让位）；窄窗 / 未挂载测试根节点仍走覆盖式抽屉
      let inFlow = false
      try { inFlow = typeof aiwSlotInFlow === 'function' && aiwSlotInFlow() } catch { inFlow = false }
      if (inFlow) {
        S.transient.budgetKey = ''
        try { applyWidthBudget() } catch { /* ignore */ }
        try { render() } catch { /* ignore */ }
      } else {
        renderAiWritingPanel()
      }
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
      const wasInFlow = typeof aiwSlotInFlow === 'function' && aiwSlotInFlow()
      const task = S.transient.aiwTask
      if (task && task.abortController && task.status === 'streaming') { try { task.abortController.abort() } catch { /* ignore */ } }
      // 正在写入（applying）时不能把 task 丢掉：请求已经在服务端执行，丢了之后成功没有撤销入口、失败也没有任何提示
      const applying = !!(task && task.status === 'applying')
      if (applying && !opts.silent) { try { toast(tr('aiw.writingYouWillBeNotified')) } catch { /* ignore */ } }
      if (S.ui.aiw) S.ui.aiw.open = false
      if (S.ui.aiw) S.ui.aiw.target = null
      if (!applying) S.transient.aiwTask = null
      const focusBack = S.transient.aiwFocusBack
      S.transient.aiwFocusBack = null
      if (wasInFlow) {
        // 临时右栏：卸掉面板、解除正文编辑锁，按原右栏开合偏好重算预算并整体重绘，完整恢复打开前的右栏 / 正文宽度
        try { cleanupAiWritingPanel() } catch { /* ignore */ }
        S.transient.budgetKey = ''
        try { applyWidthBudget() } catch { /* ignore */ }
        try { render() } catch { /* ignore */ }
      } else if (!opts.silent) { try { renderAiWritingPanel() } catch { /* ignore */ } }
      else {
        // silent 关闭不重绘，但仍要卸掉右栏 DOM 与监听，避免留下孤儿浮层 / 重复 Esc 监听
        try { cleanupAiWritingPanel() } catch { /* ignore */ }
      }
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
      if (S.transient.aiwTask && S.transient.aiwTask.status === 'streaming') { toast(tr('aiw.generatingWaitStopFirst'), 'warn'); return }
      const action = writingAiAction(a.actionId)
      const availability = aiwTargetAvailability(a.target)
      if (!action || !aiwEligibleAction(a.target, a.actionId)) {
        toast(availability.message || tr('aiw.selectAvailableActionCurrentObject'), 'warn')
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
        status: 'streaming', actionId: a.actionId,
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
            task.error = evt.message || tr('ai.modelGenerationFailed')
          } else if (evt.type === 'aborted') {
            task.aborted = true
          }
        })
        if (S.transient.aiwTask !== task) return
        if (task.aborted) {
          if (String(task.text || '').trim()) {
            task.status = 'done'
            task.preview = task.preview || { warnings: [{ code: 'ABORTED', message: tr('aiw.generationStoppedPartialOutputIs'), level: 'warn' }] }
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
          const msg = task.error || tr('aiw.cannotGenerateThisTime')
          S.transient.aiwTask = null
          renderAiWritingPanel()
          toast(msg, 'warn')
          return
        }
        renderAiWritingPanel()
      } catch (e) {
        if (S.transient.aiwTask !== task) return
        if (e && e.name === 'AbortError') {
          if (String(task.text || '').trim()) { task.status = 'done'; task.aborted = true; task.preview = task.preview || { warnings: [{ code: 'ABORTED', message: tr('aiw.generationStoppedPartialOutputIs'), level: 'warn' }] }; task.warnings = task.preview.warnings; renderAiWritingPanel() }
          else { S.transient.aiwTask = null; renderAiWritingPanel() }
          return
        }
        task.status = 'error'
        task.error = e && e.message ? e.message : String(e)
        if (!String(task.text || '').trim() && !task.applyOptions.length && !task.targetFingerprint) {
          const msg = task.error || tr('aiw.cannotGenerateThisTime')
          S.transient.aiwTask = null
          renderAiWritingPanel()
          toast(msg, 'warn')
          return
        }
        renderAiWritingPanel()
      }
    }

    function aiwApplyConfirmMessage(err, task) {
      const base = err && err.message ? err.message : tr('aiw.thisWriteNeedsConfirmation')
      const extra = []
      if (task && task.target && task.target.kind === 'selection') extra.push(tr('aiw.afterConfirmationYourSelectedText'))
      else extra.push(tr('aiw.afterConfirmationTargetIsWritten'))
      return `${base}\n\n${extra.join('')}`
    }

    async function aiwApply() {
      const a = S.ui.aiw
      const task = S.transient.aiwTask
      if (!a || !task || task.status !== 'done' || !task.targetFingerprint) return
      if (!String(task.text || '').trim()) { toast(tr('aiw.noTextApply'), 'warn'); return }
      const mode = task.applyMode || task.defaultApplyMode
      if (!mode) { toast(tr('aiw.selectWriteBackMode'), 'warn'); return }
      const pid = S.data.project.id
      task.status = 'applying'
      task.error = ''
      renderAiWritingPanel()
      try {
        // 写前先把本地未保存的正文 / 笔记落盘：否则服务端快照不含这些修改，写回成功后再刷新会静默覆盖；
        // 落盘改变了目标指纹时apply会返回 TARGET_STALE，让用户重新生成预览，同样不会丢本地修改。
        if (!(await flushSave()) || !(await flushLibDetailNote())) {
          task.status = 'done'
          task.error = tr('aiw.currentChangesNotSavedYet')
          if (S.transient.aiwTask === task) { renderAiWritingPanel(); toast(task.error, 'err') }
          return
        }
      } catch (err) {
        task.status = 'done'
        task.error = (err && err.message) || String(err)
        if (S.transient.aiwTask === task) { renderAiWritingPanel(); toast(task.error, 'err') }
        return
      }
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
            const ok = await confirmDialog({ title: tr('aiw.confirmWrite'), message: aiwApplyConfirmMessage(err, task), confirmText: tr('aiw.confirmWrite') })
            if (!ok) { task.status = 'done'; renderAiWritingPanel(); return }
            r = await api(`/projects/${pid}/writing-ai/apply`, { method: 'POST', body: { ...payload(), confirmLoss: true } })
          } else { throw err }
        }
        task.status = 'applied'
        task.applied = true
        task.undo = r.undo || null
        task.result = r.result || null
        task.targetFingerprint = ''
        const kept = await aiwReloadProjectData(task.target, r)
        toast(kept ? tr('aiw.aiWritingInsertedEditsMade') : tr('aiw.aiWritingInsertedUndoIt'), kept ? 'warn' : 'ok', { duration: 9000, action: { label: tr('common.undo'), onClick: () => { try { void aiwUndo() } catch { /* ignore */ } } } })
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
        else toast(tr('aiw.aiWritingInsertFailed') + task.error, 'err')
      }
    }

    async function aiwReloadProjectData(target, result) {
      const pid = S.data.project.id
      const noteId = target && (target.kind === 'note' || target.sourceKind === 'note') ? target.targetId : ''
      let kept = false
      try {
        if (noteId) {
          const r = await api(`/projects/${pid}/notes?summary=1`)
          setNotesData(r.notes || [])
          const st = S.transient.libDetailState
          const stTarget = !!(st && st.kind === 'note' && (st.id === noteId || (result && result.updated && result.updated.id === st.id)))
          // 写入请求在途时用户又继续编辑了同一条笔记 / 正在新建：保留本地草稿与旧保存基线，下次保存交给冲突流程处理。
          if (stTarget && (st.dirty || st.isNew || st.saving)) kept = true
          else if (stTarget) await reloadLibDetailNoteFromServer()
          else refreshMaterialViews()
        } else if (outlineHasPendingChanges()) {
          // 写入在途期间本地又改了正文 / 规划：不拿服务端 GET 结果整棵覆盖，也不推进本地基线，避免下一次保存静默盖掉 AI 结果。
          kept = true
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
        toast(tr('aiw.insertSucceededButRefreshingPage') + (e.message || e), 'warn')
      }
      return kept
    }

    async function aiwUndo() {
      const task = S.transient.aiwTask
      const undo = task && task.undo
      if (!task || !undo) return
      const pid = S.data.project.id
      task.status = 'undoing'
      renderAiWritingPanel()
      const abortUndo = async msg => {
        task.status = 'applied'
        toast(msg, 'err')
        renderAiWritingPanel()
      }
      try {
        if (undo.kind === 'history') {
          if (!(await flushLibDetailNote())) { await abortUndo(tr('aiw.currentNoteNotSavedYet')); return }
          await restoreNoteHistoryRequest(pid, undo.noteId, undo.entryId, undo.afterUpdatedAt ? { baseUpdatedAt: undo.afterUpdatedAt } : {})
        } else if (undo.kind === 'version') {
          if (!(await flushSave())) { await abortUndo(tr('aiw.currentOutlineNotSavedYet')); return }
          const body = { chapterId: undo.chapterId, scope: undo.scope || 'chapter', ...(undo.afterHash ? { expectedRestoreHash: undo.afterHash } : {}) }
          await api(`/projects/${pid}/versions/${encodeURIComponent(undo.versionId)}/restore-part`, { method: 'POST', body })
        } else if (undo.kind === 'trash') {
          const del = base => api(`/projects/${pid}/notes/${encodeURIComponent(undo.noteId)}`, { method: 'DELETE', ...(base ? { body: { baseUpdatedAt: base } } : {}) })
          try {
            await del(undo.afterUpdatedAt || '')
          } catch (e) {
            if (!e || e.code !== 'NOTE_CONFLICT') throw e
            const ok = await confirmDialog({ title: tr('aiw.confirmUndoingAICreatedNote'), message: tr('aiw.thisAICreatedNoteWas'), confirmText: tr('aiw.deleteAnyway'), cancelText: tr('aiw.keepNote'), danger: true })
            if (!ok) { task.status = 'applied'; renderAiWritingPanel(); return }
            await del('')
          }
        } else if (undo.kind === 'new_chapter') {
          if (!(await flushSave())) { await abortUndo(tr('aiw.currentOutlineNotSavedYet')); return }
          const o = await api(`/projects/${pid}/outline`)
          const strip = nodes => (Array.isArray(nodes) ? nodes : []).filter(n => n && n.id !== undo.chapterId).map(n => ({ ...n, children: strip(n.children) }))
          const chapters = strip(o.chapters || [])
          const r = await api(`/projects/${pid}/outline`, { method: 'PUT', body: { chapters: outlineStructureNodes(chapters), baseRevision: o.revision } })
          if (r && typeof r.revision === 'number') S.data.outlineRevision = r.revision
        }
        const kept = await aiwReloadProjectData(task.target, { updated: undo })
        task.undo = null
        task.status = 'undone'
        toast(kept ? tr('aiw.undidThisAIWriteYour') : tr('aiw.undidThisAIWrite'), kept ? 'warn' : 'ok')
        renderAiWritingPanel()
      } catch (e) {
        task.status = 'applied'
        toast(tr('version.undoFailed') + (e.message || e), 'err')
        renderAiWritingPanel()
      }
    }
