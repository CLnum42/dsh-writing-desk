/* ───────────────────────── 章节头 ✦ AI 起草卡（批次 3 #6） ───────────────────────── */

    /**
     * 章节头 ✦ AI 起草卡：把「从大纲规划到初稿」的学术写作痛点收进一个卡里——
     *  · 卡头：章节名 + 当前模型下拉（随顶栏同步，改这里也写回项目）
     *  · 材料芯片：本节规划 ✓ / 笔记 N 条 / 文献 M 篇 / 目标 N 字（缺规划时直接给「去 ② 大纲补两句」入口）
     *  · 本节提纲：空章自动带入本节规划整理出的要点，可逐行改；续写时不预填（标「可选」）
     *  · 补充要求：沿用按章记忆的 aiInstruction
     *  · 约束：篇幅（跟随目标 / 约 400 / 约 800 字）+「只用项目文献池的引用」开关（关＝不插引用标记）
     *  · 主按钮唯一：空章「生成预览」，有正文「续写预览」+ 次按钮「重写全节…」；写入一律先走预览
     * 「检查本节」已移出起草卡（只读审稿走 AI 助手「任务 ▾」或正文预览）；选中文字的润色 / AI 改写见 19j。
     */

    function closeAiPopover() {
      if (S.transient.aiPopOff) { S.transient.aiPopOff(); S.transient.aiPopOff = null }
      if (S.transient.aiPopEl) { S.transient.aiPopEl.remove(); S.transient.aiPopEl = null }
    }

    /** ③ 章节顶栏「✦ AI 写作」入口：统一打开 AI 写作面板（整节动作 + 自定义要求），写入一律先预览。 */
    function buildAiTriggerButton(getChapter, extraClass) {
      const archived = projectIsArchived()
      return buildDocActionBtn({
        tone: 'primary', icon: 'spark', label: tr('lib.detail.aiWriting'), labelClass: 'wd-ai-trigger-label',
        className: 'wd-ai-trigger' + (extraClass ? ' ' + extraClass : ''),
        disabled: archived,
        title: archived ? tr('lib.detail.projectIsArchivedReadOnly5') : tr('aiw.aiWritingDraftContinueRewrite'),
        dataset: { aiBtn: '1', aiwEntry: 'chapter' }, haspopup: 'dialog',
        onClick: e => {
          if (archived) return
          const chapter = typeof getChapter === 'function' ? getChapter() : null
          if (!chapter) return
          openAiWritingPanel({ kind: 'chapter', targetId: chapter.id }, e.currentTarget)
        },
      })
    }

    /** 把本节规划（plan / planDoc / gist）整理成 3–5 条编号要点，作起草卡「本节提纲」的初始内容；无规划返回 ''。 */
    function aiDraftOutlineFromPlan(node) {
      if (!node) return ''
      let text = String(node.plan || '').trim()
      if (!text && node.planDoc) {
        try { text = String(richDocToPlainText(node.planDoc) || '').trim() } catch { text = '' }
      }
      if (!text) text = String(node.gist || '').trim()
      if (!text) return ''
      let parts = text.split(/\n+/)
        .map(s => s.replace(/^\s*(?:[-*•·]|\d+[.、)])\s*/, '').trim())
        .filter(Boolean)
      if (parts.length <= 1) {
        parts = text.split(/(?<=[。！？!?；;])/).map(s => s.trim()).filter(Boolean)
      }
      const points = []
      for (const p of parts) {
        const clean = p.replace(/[。；;]\s*$/, '').trim().slice(0, 120)
        if (clean && !points.includes(clean)) points.push(clean)
        if (points.length >= 5) break
      }
      if (!points.length) return ''
      return points.map((p, i) => `${i + 1}. ${p}`).join('\n')
    }

    /** 起草卡 / 审读卡共用的模型下拉：读 S.ui.model，切换即写回偏好与项目；选项只显示短名，完整名称放 title。 */
    function buildAiModelSelect(className, dataset, onChange) {
      const models = Array.isArray(S.data.models) ? S.data.models : []
      const sel = h('select', {
        class: 'wd-select ' + (className || ''), dataset: dataset || {},
        title: tr('aiw.switchModelSyncedTopBar'), 'aria-label': tr('aiw.generationModel'),
      },
        h('option', { value: '' }, models.length ? tr('aiw.chooseModel') : tr('aiw.noModelsAvailable')),
        models.map(m => {
          const label = m.name || m.model || ''
          const full = m.name && m.model && m.name !== m.model ? `${m.name} · ${m.model}` : label
          return h('option', { value: modelValue(m), title: full }, label)
        }),
      )
      try { sel.value = S.ui.model ? modelValue(S.ui.model) : '' } catch { /* ignore */ }
      sel.addEventListener('change', async () => {
        const pid = S.data.project && S.data.project.id
        const prev = S.ui.model ? { ...S.ui.model } : null
        const hit = models.find(m => modelValue(m) === sel.value)
        const chosen = hit ? { provider: hit.provider, model: hit.model } : null
        S.ui.model = chosen
        saveModelPref(S.ui.model)
        if (typeof onChange === 'function') onChange(sel)
        if (!pid || !chosen) return
        const sameChoice = () => !!(S.ui.model && S.ui.model.provider === chosen.provider && S.ui.model.model === chosen.model)
        try {
          const r = await updateProjectModelRequest(pid, chosen)
          if (!S.data.project || S.data.project.id !== pid || !sameChoice()) return
          if (r && r.project) S.data.project = r.project
          S.ui.model = { provider: chosen.provider, model: chosen.model }
          saveModelPref(S.ui.model)
          try { refreshRegion('topbar') } catch { /* ignore */ }
        } catch (e) {
          if (!S.data.project || S.data.project.id !== pid || !sameChoice()) return
          // 服务端没有保存成功：回滚本地显示与偏好，避免「界面已切模型、重开项目又变回去」的前后端分叉
          const projectModel = S.data.project.model && S.data.project.model.provider && S.data.project.model.model ? { ...S.data.project.model } : prev
          S.ui.model = projectModel || null
          saveModelPref(S.ui.model)
          try { sel.value = S.ui.model ? modelValue(S.ui.model) : '' } catch { /* ignore */ }
          try { refreshRegion('topbar') } catch { /* ignore */ }
          toast(tr('aiw.modelSwitchNotSaved') + ((e && e.message) || tr('settings.unknownError')), 'err')
        }
      })
      return sel
    }

    /** 把挂在 document.body 的 AI 浮层定位到触发按钮下方；下方放不下改放上方，水平靠右对齐并留在视口内。 */
    function positionAiPopover(anchor, pop, fallbackWidth) {
      const r = anchor.getBoundingClientRect()
      const pw = pop.offsetWidth || fallbackWidth || 460
      const ph = pop.offsetHeight || 380
      let top = r.bottom + 6
      if (top + ph > window.innerHeight - 8) top = Math.max(8, r.top - ph - 6)
      const left = Math.max(8, Math.min(Math.round(r.right - pw), window.innerWidth - pw - 8))
      pop.style.top = `${Math.round(top)}px`
      pop.style.left = `${Math.round(left)}px`
    }

    /** 挂载并接管 AI 浮层（起草 / 审读共用）：点外部或 Esc 关闭，Esc 后焦点还给触发按钮。 */
    function mountAiPopover(anchor, pop, focusEl) {
      closeAiPopover()
      document.body.appendChild(pop)
      S.transient.aiPopEl = pop
      positionAiPopover(anchor, pop)
      anchor.setAttribute('aria-haspopup', 'dialog')
      anchor.setAttribute('aria-expanded', 'true')
      const off = e => { if (!pop.contains(e.target) && !anchor.contains(e.target)) closeAiPopover() }
      const onEsc = e => {
        if (e.key !== 'Escape' || e.isComposing) return
        e.preventDefault()
        closeAiPopover()
        try { anchor.focus() } catch { /* ignore */ }
      }
      document.addEventListener('keydown', onEsc)
      // 延到下一轮再挂 mousedown（避免开浮层那一下点击立刻把它关掉）；关浮层时连这个计时器一起撤，否则关掉后仍会补挂一个永远不摘的监听
      const attachTimer = setTimeout(() => {
        document.addEventListener('mousedown', off)
        if (focusEl) { try { focusEl.focus() } catch { /* ignore */ } }
      }, 0)
      S.transient.aiPopOff = () => {
        clearTimeout(attachTimer)
        document.removeEventListener('mousedown', off)
        document.removeEventListener('keydown', onEsc)
        try { anchor.removeAttribute('aria-expanded') } catch { /* ignore */ }
      }
    }

    /** 挂载右侧抽屉型 AI 面板（④ 全稿 AI 审读确认卡）：与提交历史 / 文献详情 / AI 写作共用同一右栏层。 */
    function mountAiRightDrawer(wrap, anchor, focusEl) {
      closeAiPopover()
      workspaceDrawerHost().appendChild(wrap)
      S.transient.aiPopEl = wrap
      try { if (anchor && anchor.setAttribute) { anchor.setAttribute('aria-haspopup', 'dialog'); anchor.setAttribute('aria-expanded', 'true') } } catch { /* ignore */ }
      const onEsc = e => {
        if (!e || e.key !== 'Escape' || e.isComposing) return
        if (document.querySelector('.wd-modal')) return
        e.preventDefault(); e.stopPropagation()
        closeAiPopover()
        try { if (anchor && typeof anchor.focus === 'function') anchor.focus() } catch { /* ignore */ }
      }
      document.addEventListener('keydown', onEsc, true)
      wrap.addEventListener('mousedown', e => { if (e.target === wrap) closeAiPopover() })
      S.transient.aiPopOff = () => {
        document.removeEventListener('keydown', onEsc, true)
        try { if (anchor && anchor.removeAttribute) anchor.removeAttribute('aria-expanded') } catch { /* ignore */ }
      }
      if (focusEl) setTimeout(() => { try { focusEl.focus() } catch { /* ignore */ } }, 0)
    }

    function toggleAiPopover(anchor, chapter) {
      const owner = S.transient.aiPopEl ? S.transient.aiPopEl.dataset.aiPop : ''
      if (owner === 'draft') { closeAiPopover(); return }
      const busy = !!(S.transient.preview && S.transient.preview.streaming)
      const hasDraft = !!String(chapter.draft || '').trim()
      const primaryMode = hasDraft ? 'continue' : 'draft'
      const planDerived = aiDraftOutlineFromPlan(chapter)
      const hasPlan = !!planDerived
      let primaryBtn = null
      let rewriteBtn = null
      const syncModelButtons = () => {
        const dis = busy || !S.ui.model
        if (primaryBtn) primaryBtn.disabled = dis
        if (rewriteBtn) rewriteBtn.disabled = dis
      }

      // 1) 卡头右侧：模型下拉（与顶栏共用 S.ui.model / localStorage / 项目 model 字段）
      const modelSel = buildAiModelSelect('wd-dc-model', { dcModel: '1' }, syncModelButtons)

      // 2) 材料芯片 + 明细
      const ctx = aiChapterContextInfo(chapter.id) || {}
      const ctxInfo = previewContextInfo({ context: ctx, modelLabel: aiModelLabel(), chapterTitle: chapter.title })
      const chips = []
      if (hasPlan) {
        chips.push(h('span', { class: 'wd-dc-chip is-ok', dataset: { dcChip: 'plan' }, title: tr('aiw.sectionPlanOrganizedIntoOutline') }, tr('aiw.plan')))
      } else {
        chips.push(h('button', {
          class: 'wd-dc-chip is-gap', type: 'button', dataset: { dcPlanGap: '1' },
          title: tr('aiw.addCouplePlanLinesOutline'),
          onClick: e => {
            if (e) { e.preventDefault(); e.stopPropagation() }
            closeAiPopover()
            setSeg('organize')
            boardSelectChapter(chapter.id)
            toast(tr('aiw.addCouplePlanLinesOutline2'), 'ok')
          },
        }, tr('aiw.noPlanThisSectionYet')))
      }
      chips.push(h('span', { class: 'wd-dc-chip', dataset: { dcChip: 'notes' }, title: tr('aiw.notesLinkedThisSectionIts') }, (tr('aiw.notes', { notesTotal: (ctx.notesTotal || 0) }))))
      chips.push(h('span', { class: 'wd-dc-chip', dataset: { dcChip: 'refs' }, title: tr('aiw.projectReferencesAvailableThisSection') }, (tr('aiw.references', { refsTotal: (ctx.refsTotal || 0) }))))
      chips.push(h('span', { class: 'wd-dc-chip', dataset: { dcChip: 'target' }, title: tr('aiw.targetWordsThisSectionPrevious') }, (chapter.targetWords ? (tr('aiw.targetWords', { targetWords: (chapter.targetWords) })) : (tr('aiw.noTarget')))))
      const detailLines = (ctxInfo ? ctxInfo.lines : []).filter(l => !/^模型：/.test(l) && !/^章节：/.test(l))

      // 3) 本节提纲：空章自动带入规划要点（可改）；已有正文续写时不预填
      const storedOutline = S.transient.aiPopOutlineChapterId === chapter.id ? String(S.transient.aiPopOutline || '') : ''
      const outline = h('textarea', {
        class: 'wd-input wd-dc-outline', rows: 3, spellcheck: 'false', dataset: { dcOutline: '1' },
        placeholder: hasDraft ? tr('aiw.onePointPerLineContinue') : tr('aiw.onePointPerLineLeave'),
        'aria-label': hasDraft ? tr('aiw.whatComesNextOptional') : tr('aiw.sectionOutlineOptional'),
      })
      outline.value = storedOutline || (!hasDraft ? planDerived : '')
      outline.addEventListener('input', () => {
        S.transient.aiPopOutlineChapterId = chapter.id
        S.transient.aiPopOutline = outline.value
      })

      // 4) 补充要求（按章节记忆）：多行文本，长要求不被单行输入框截断
      const input = h('textarea', {
        class: 'wd-input wd-ai-instruction wd-dc-req', rows: 2, spellcheck: 'false', maxlength: '1000',
        placeholder: tr('aiw.eGUseShortSentences'),
        'aria-label': tr('aiw.additionalRequirementsOptional'), dataset: { dcReq: '1' },
      })
      input.value = getAiInstructionForChapter(chapter.id)
      input.addEventListener('input', () => setAiInstructionForChapter(chapter.id, input.value))

      // 5) 约束：篇幅（可自定义字数）+ 引证开关
      const targetW = Number(chapter.targetWords) || 0
      const lengthSel = h('select', { class: 'wd-select wd-dc-length', dataset: { dcLength: '1' }, title: tr('aiw.lengthThisGeneration'), 'aria-label': tr('aiw.length') },
        targetW > 0 ? h('option', { value: 'target' }, tr('aiw.followTargetOption', { n: targetW })) : null,
        h('option', { value: '400' }, tr('aiw.aboutWords')),
        h('option', { value: '800' }, tr('aiw.aboutWords2')),
        h('option', { value: '1500' }, tr('aiw.aboutWords3')),
        h('option', { value: 'custom' }, tr('aiw.custom')),
      )
      lengthSel.value = targetW > 0 ? 'target' : '800'
      const lengthNum = h('input', {
        class: 'wd-input wd-dc-length-num', type: 'number', min: '100', max: '4000', step: '50', value: '1000',
        'aria-label': tr('aiw.customWordCount'), dataset: { dcLengthNum: '1' },
      })
      const lengthCustom = h('span', { class: 'wd-dc-length-customwrap', hidden: true }, lengthNum, h('span', { class: 'wd-dc-unit' }, tr('aiw.words')))
      lengthCustom.hidden = true
      const syncLengthUi = () => {
        const custom = lengthSel.value === 'custom'
        lengthCustom.hidden = !custom
        if (custom) { try { lengthNum.focus(); lengthNum.select() } catch { /* ignore */ } }
      }
      lengthSel.addEventListener('change', syncLengthUi)
      const citeCk = h('input', { type: 'checkbox', dataset: { dcCite: '1' } })
      citeCk.checked = true
      const citeLabel = h('label', {
        class: 'wd-dc-cite', title: tr('aiw.allowInsertingCiteKeyCitations'),
      }, citeCk, h('span', null, tr('aiw.citationsOnlyProjectReferencePool')))

      const run = mode => {
        const baseIns = String(input.value || '').trim()
        const instruction = [baseIns, citeCk.checked ? '' : AIW_NO_CITE_INSTRUCTION].filter(Boolean).join('\n')
        const outVal = String(outline.value || '').trim().slice(0, 1500)
        let lengthHint = String(lengthSel.value || '')
        if (lengthHint === 'custom') {
          const n = Math.round(Number(lengthNum.value))
          lengthHint = Number.isFinite(n) && n > 0 ? String(Math.max(100, Math.min(4000, n))) : '800'
        }
        closeAiPopover()
        startGenerate(chapter.id, { mode, instruction, outline: outVal, lengthHint })
      }

      // 6) 动作区：主按钮唯一；有正文时次按钮「重写全节…」沿用现有确认弹窗
      primaryBtn = h('button', {
        class: 'wd-btn wd-btn-sm wd-btn-primary wd-dc-primary', type: 'button',
        dataset: { dcPrimary: '1', aiAction: primaryMode }, disabled: !S.ui.model || busy,
        title: hasDraft ? tr('aiw.continueEndBodyFollowingOutline') : tr('aiw.generateThisSectionSDraft'),
        onClick: () => run(primaryMode),
      }, ic(hasDraft ? 'plus' : 'spark', 13), hasDraft ? tr('aiw.continuePreview') : tr('aiw.generatePreview'))
      rewriteBtn = hasDraft ? h('button', {
        class: 'wd-btn wd-btn-sm wd-dc-rewrite', type: 'button', dataset: { dcRewrite: '1', aiAction: 'draft' },
        disabled: !S.ui.model || busy,
        title: tr('aiw.rewriteWholeSectionOutlineWriting'),
        onClick: () => run('draft'),
      }, ic('refresh', 13), tr('aiw.rewriteSection')) : null

      const onPopKey = e => {
        if (e.key === 'Escape' && !e.isComposing) { e.preventDefault(); e.stopPropagation(); closeAiPopover(); try { anchor.focus() } catch { /* ignore */ } }
        else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); e.stopPropagation(); if (!busy && S.ui.model) run(primaryMode) }
      }
      outline.addEventListener('keydown', onPopKey)
      input.addEventListener('keydown', onPopKey)
      lengthNum.addEventListener('keydown', onPopKey)

      const pop = h('div', { class: 'wd-aipop wd-draftcard', role: 'dialog', 'aria-label': tr('aiw.aiDraft'), dataset: { aiPop: 'draft' } },
        h('div', { class: 'wd-dc-head' },
          h('div', { class: 'wd-dc-titles' },
            h('div', { class: 'wd-aipop-title' }, (tr('aiw.draft', { title: (chapter.title || tr('lib.material.untitledSection')) }))),
            h('div', { class: 'wd-dc-sub' }, hasDraft ? tr('aiw.continueWritingCurrentBody') : tr('aiw.generateDraftThisSectionS')),
          ),
          modelSel,
        ),
        h('details', { class: 'wd-dc-mats', dataset: { dcMats: '1' } },
          h('summary', { class: 'wd-dc-mats-sum', title: tr('aiw.materialsAvailableThisSectionExpand') },
            h('span', { class: 'wd-dc-chips' }, chips),
            h('span', { class: 'wd-dc-mats-more' }, tr('aiw.details'), ic('down', 12)),
          ),
          h('div', { class: 'wd-dc-mats-list' },
            detailLines.length ? detailLines.map(line => h('div', { class: 'wd-aipop-context-line' }, line)) : h('div', { class: 'wd-aipop-context-line' }, tr('aiw.noLinkedNotesUsableReferences')),
            h('div', { class: 'wd-aipop-context-note' }, tr('aiw.lengthBudgetTitleOnlyEntries')),
          ),
        ),
        h('div', { class: 'wd-dc-field' },
          h('div', { class: 'wd-dc-labelrow' },
            h('label', { class: 'wd-dc-label' }, hasDraft ? tr('aiw.whatWriteNext') : tr('aiw.sectionOutline')),
            h('span', { class: 'wd-dc-opt' }, hasDraft ? tr('settings.optional') : (hasPlan ? tr('aiw.sectionPlanIncludedEditable') : tr('settings.optional'))),
          ),
          outline,
        ),
        h('div', { class: 'wd-dc-field' },
          h('div', { class: 'wd-dc-labelrow' },
            h('label', { class: 'wd-dc-label' }, tr('aiw.extraRequirements')),
            h('span', { class: 'wd-dc-opt' }, tr('aiw.optionalRememberedPerSection')),
          ),
          input,
        ),
        h('div', { class: 'wd-dc-constraints' },
          h('div', { class: 'wd-dc-length-group' },
            h('span', { class: 'wd-dc-label' }, tr('aiw.lengthThisRun')),
            lengthSel,
            lengthCustom,
          ),
          citeLabel,
        ),
        h('div', { class: 'wd-aipop-actions wd-dc-actions' }, primaryBtn, rewriteBtn),
        h('div', { class: 'wd-aipop-hint wd-dc-foot' }, S.ui.model
          ? tr('aiw.confirmPreviewThenInsertVersion')
          : tr('aiw.noModelSelectedChooseOne')),
      )
      syncModelButtons()
      mountAiPopover(anchor, pop, outline)
    }
