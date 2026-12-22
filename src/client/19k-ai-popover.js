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
    let aiPopEl = null
    let aiPopOff = null

    function closeAiPopover() {
      if (aiPopOff) { aiPopOff(); aiPopOff = null }
      if (aiPopEl) { aiPopEl.remove(); aiPopEl = null }
    }

    /** 章节与全文共用的「✦ AI 起草」入口：点开起草卡时再解析目标章节。 */
    function buildAiTriggerButton(getChapter, extraClass) {
      const btn = h('button', {
        class: 'wd-btn wd-btn-sm wd-ai-trigger' + (extraClass ? ' ' + extraClass : ''), type: 'button',
        title: 'AI 起草：带入本节提纲、补充要求与篇幅，先预览再写入；选中正文可用「AI 改写」润色、压缩、扩写或按要求修订',
        dataset: { aiBtn: '1' }, 'aria-haspopup': 'dialog',
        onClick: e => {
          const chapter = typeof getChapter === 'function' ? getChapter() : null
          if (!chapter) return
          toggleAiPopover(e.currentTarget, chapter)
        },
      }, ic('spark', 13), h('span', { class: 'wd-ai-trigger-label' }, 'AI 起草'))
      return btn
    }

    /** 把本节规划（plan / planDoc / gist）整理成 3–5 条编号要点，作起草卡「本节提纲」的初始内容；无规划返回 ''。 */
    function aiDraftOutlineFromPlan(node) {
      if (!node) return ''
      let text = String(node.plan || '').trim()
      if (!text && node.planDoc && typeof richDocToPlainText === 'function') {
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

    function toggleAiPopover(anchor, chapter) {
      if (aiPopEl) { closeAiPopover(); return }
      const busy = !!(S.transient.preview && S.transient.preview.streaming)
      const hasDraft = !!String(chapter.draft || '').trim()
      const primaryMode = hasDraft ? 'continue' : 'draft'
      const planDerived = aiDraftOutlineFromPlan(chapter)
      const hasPlan = !!planDerived
      const models = Array.isArray(S.data.models) ? S.data.models : []
      let primaryBtn = null
      let rewriteBtn = null
      const syncModelButtons = () => {
        const dis = busy || !S.ui.model
        if (primaryBtn) primaryBtn.disabled = dis
        if (rewriteBtn) rewriteBtn.disabled = dis
      }

      // 1) 卡头右侧：模型下拉（与顶栏共用 S.ui.model / localStorage / 项目 model 字段）
      const modelSel = h('select', {
        class: 'wd-select wd-dc-model', dataset: { dcModel: '1' }, title: '切换生成用的模型（与右上角模型选择同步）', 'aria-label': '生成模型',
      },
        h('option', { value: '' }, models.length ? '选择模型…' : '无可用模型'),
        models.map(m => h('option', { value: typeof modelValue === 'function' ? modelValue(m) : `${m.provider}::${m.model}` }, m.name && m.name !== m.model ? `${m.name} · ${m.model}` : (m.model || m.name || ''))),
      )
      try { modelSel.value = S.ui.model ? (typeof modelValue === 'function' ? modelValue(S.ui.model) : `${S.ui.model.provider}::${S.ui.model.model}`) : '' } catch { /* ignore */ }
      modelSel.addEventListener('change', () => {
        const mv = typeof modelValue === 'function' ? modelValue : m => `${m.provider}::${m.model}`
        const hit = models.find(m => mv(m) === modelSel.value)
        S.ui.model = hit ? { provider: hit.provider, model: hit.model } : null
        try { localStorage.setItem(MODEL_KEY, JSON.stringify(S.ui.model)) } catch { /* ignore */ }
        if (S.data.project && S.ui.model) api(`/projects/${S.data.project.id}`, { method: 'PATCH', body: { model: S.ui.model } }).catch(() => {})
        syncModelButtons()
      })

      // 2) 材料芯片 + 明细
      const ctx = aiChapterContextInfo(chapter.id) || {}
      const ctxInfo = previewContextInfo({ context: ctx, modelLabel: aiModelLabel(), chapterTitle: chapter.title })
      const chips = []
      if (hasPlan) {
        chips.push(h('span', { class: 'wd-dc-chip is-ok', dataset: { dcChip: 'plan' }, title: '本节规划已整理进下方提纲，可逐行改' }, '规划 ✓'))
      } else {
        chips.push(h('button', {
          class: 'wd-dc-chip is-gap', type: 'button', dataset: { dcPlanGap: '1' },
          title: '去 ② 大纲给这一节补两句规划，再回 ③ 起草',
          onClick: e => {
            if (e) { e.preventDefault(); e.stopPropagation() }
            closeAiPopover()
            if (typeof setSeg === 'function') setSeg('organize')
            else { S.ui.mode = 'organize'; render() }
            if (typeof boardSelectChapter === 'function') boardSelectChapter(chapter.id)
            toast('先在 ② 大纲给这一节补两句规划，再回 ③ 起草', 'ok')
          },
        }, '本节还没写规划 · 去 ② 大纲补两句'))
      }
      chips.push(h('span', { class: 'wd-dc-chip', dataset: { dcChip: 'notes' } }, `笔记 ${ctx.notesTotal || 0} 条`))
      chips.push(h('span', { class: 'wd-dc-chip', dataset: { dcChip: 'refs' } }, `文献 ${ctx.refsTotal || 0} 篇`))
      chips.push(h('span', { class: 'wd-dc-chip', dataset: { dcChip: 'target' } }, chapter.targetWords ? `目标 ${chapter.targetWords} 字` : '未设目标'))
      const detailLines = (ctxInfo ? ctxInfo.lines : []).filter(l => !/^模型：/.test(l) && !/^章节：/.test(l))

      // 3) 本节提纲：空章自动带入规划要点（可改）；已有正文续写时不预填
      const storedOutline = S.transient.aiPopOutlineChapterId === chapter.id ? String(S.transient.aiPopOutline || '') : ''
      const outline = h('textarea', {
        class: 'wd-input wd-dc-outline', rows: 4, spellcheck: 'false', dataset: { dcOutline: '1' },
        placeholder: hasDraft ? '接下来写什么（可选）：每行一个要点，按这些要点接着写' : '每行一个要点，生成时按这些要点分段展开',
        'aria-label': hasDraft ? '接下来写什么（可选）' : '本节提纲',
      })
      outline.value = storedOutline || (!hasDraft ? planDerived : '')
      outline.addEventListener('input', () => {
        S.transient.aiPopOutlineChapterId = chapter.id
        S.transient.aiPopOutline = outline.value
      })

      // 4) 补充要求（按章节记忆）
      const input = h('input', {
        class: 'wd-input wd-ai-instruction wd-dc-req', type: 'text',
        placeholder: '补充要求（可选）：如 多用短句、避免第一人称、第二段补一个反例',
        'aria-label': 'AI 补充要求', dataset: { dcReq: '1' },
      })
      input.value = getAiInstructionForChapter(chapter.id)
      input.addEventListener('input', () => setAiInstructionForChapter(chapter.id, input.value))

      // 5) 约束：篇幅 + 引证开关
      const targetW = Number(chapter.targetWords) || 0
      const lengthSel = h('select', { class: 'wd-select wd-dc-length', dataset: { dcLength: '1' }, title: '本次生成的篇幅', 'aria-label': '篇幅' },
        targetW > 0 ? h('option', { value: 'target' }, `跟随目标（${targetW} 字）`) : null,
        h('option', { value: '400' }, '约 400 字'),
        h('option', { value: '800' }, '约 800 字'),
      )
      lengthSel.value = targetW > 0 ? 'target' : '800'
      const citeCk = h('input', { type: 'checkbox', dataset: { dcCite: '1' } })
      citeCk.checked = true
      const citeLabel = h('label', {
        class: 'wd-dc-cite', title: '开启：允许按项目文献池插入 [[cite:键]] 引用；关闭：不插入任何引用标记，适合纯论述段',
      }, citeCk, '只用项目文献池的引用')

      const run = mode => {
        const baseIns = String(input.value || '').trim()
        const instruction = [baseIns, citeCk.checked ? '' : '不要插入任何 [[cite:...]] 文献引用标记，也不要引用具体文献（本段为纯论述，不引证）。'].filter(Boolean).join('\n')
        const outVal = String(outline.value || '').trim().slice(0, 1500)
        const lengthHint = String(lengthSel.value || '')
        closeAiPopover()
        startGenerate(chapter.id, { mode, instruction, outline: outVal, lengthHint })
      }

      // 6) 动作区：主按钮唯一；有正文时次按钮「重写全节…」沿用现有确认弹窗
      primaryBtn = h('button', {
        class: 'wd-btn wd-btn-sm wd-btn-primary wd-dc-primary', type: 'button',
        dataset: { dcPrimary: '1', aiAction: primaryMode }, disabled: !S.ui.model || busy,
        title: hasDraft ? '以正文结尾为上下文续写，按提纲与要求接着写（先预览，确认后才写入）' : '按提纲、写作要求与关联材料生成本节初稿（先预览，确认后才写入）',
        onClick: () => run(primaryMode),
      }, ic(hasDraft ? 'plus' : 'spark', 13), hasDraft ? '续写预览' : '生成预览')
      rewriteBtn = hasDraft ? h('button', {
        class: 'wd-btn wd-btn-sm wd-dc-rewrite', type: 'button', dataset: { dcRewrite: '1', aiAction: 'draft' },
        disabled: !S.ui.model || busy,
        title: '按提纲、写作要求与关联材料重写全节；先预览，不直接覆盖现有草稿',
        onClick: () => run('draft'),
      }, ic('refresh', 13), '重写全节…') : null

      const onPopKey = e => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeAiPopover(); try { anchor.focus() } catch { /* ignore */ } }
        else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && e.target === outline) { e.preventDefault(); e.stopPropagation(); if (!busy && S.ui.model) run(primaryMode) }
      }
      input.addEventListener('keydown', e => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeAiPopover(); try { anchor.focus() } catch { /* ignore */ } }
        else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); if (!busy && S.ui.model) run(primaryMode) }
      })
      outline.addEventListener('keydown', onPopKey)

      const pop = h('div', { class: 'wd-aipop wd-draftcard', role: 'dialog', 'aria-label': 'AI 起草' },
        h('div', { class: 'wd-dc-head' },
          h('div', { class: 'wd-aipop-title' }, `起草 · ${chapter.title || '未命名章节'}`),
          modelSel,
        ),
        h('details', { class: 'wd-dc-mats', dataset: { dcMats: '1' } },
          h('summary', { class: 'wd-dc-mats-sum', title: '本节可用的材料；点开看明细（不含模型）' }, h('span', { class: 'wd-dc-chips' }, chips)),
          h('div', { class: 'wd-dc-mats-list' },
            detailLines.length ? detailLines.map(line => h('div', { class: 'wd-aipop-context-line' }, line)) : h('div', { class: 'wd-aipop-context-line' }, '本期没有挂接笔记或可用文献。'),
            h('div', { class: 'wd-aipop-context-note' }, '篇幅预算与仅标题条目以生成开始后的预览为准；生成时可在预览里查看完整清单。'),
          ),
        ),
        h('div', { class: 'wd-dc-field' },
          h('label', { class: 'wd-dc-label' }, hasDraft ? '接下来写什么（可选）' : '本节提纲'),
          outline,
        ),
        h('div', { class: 'wd-dc-field' },
          h('label', { class: 'wd-dc-label' }, '补充要求'),
          input,
        ),
        h('div', { class: 'wd-dc-constraints' }, lengthSel, citeLabel),
        h('div', { class: 'wd-aipop-actions wd-dc-actions' }, primaryBtn, rewriteBtn),
        h('div', { class: 'wd-aipop-hint wd-dc-foot' }, S.ui.model
          ? '先在预览里确认，再决定替换 / 插入 / 追加 / 另存；写入前自动留版本。'
          : '还没有选择模型，请先在右上角或上面的模型菜单里选择一个模型。'),
      )
      document.body.appendChild(pop)
      aiPopEl = pop
      const r = anchor.getBoundingClientRect()
      const pw = pop.offsetWidth || 444
      const ph = pop.offsetHeight || 360
      let top = r.bottom + 6
      if (top + ph > window.innerHeight - 8) top = Math.max(8, r.top - ph - 6)
      const left = Math.max(8, Math.min(Math.round(r.right - pw), window.innerWidth - pw - 8))
      pop.style.top = `${Math.round(top)}px`
      pop.style.left = `${Math.round(left)}px`
      anchor.setAttribute('aria-haspopup', 'dialog')
      anchor.setAttribute('aria-expanded', 'true')
      const off = e => { if (!pop.contains(e.target) && !anchor.contains(e.target)) closeAiPopover() }
      // Esc 关闭并把焦点还给 ✦ AI 按钮。挂在冒泡阶段：输入框自己的 Esc 处理优先（stopPropagation），不会重复触发。
      const onEsc = e => {
        if (e.key !== 'Escape') return
        e.preventDefault()
        closeAiPopover()
        try { anchor.focus() } catch { /* ignore */ }
      }
      document.addEventListener('keydown', onEsc)
      setTimeout(() => {
        document.addEventListener('mousedown', off)
        try { input.focus() } catch { /* ignore */ }
      }, 0)
      aiPopOff = () => {
        document.removeEventListener('mousedown', off)
        document.removeEventListener('keydown', onEsc)
        try { anchor.removeAttribute('aria-haspopup'); anchor.removeAttribute('aria-expanded') } catch { /* ignore */ }
      }
    }