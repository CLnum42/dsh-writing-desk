    /* ───────────────────────── 章节头 ✦ AI 浮层 ───────────────────────── */

    /**
     * 章节头 ✦ AI 浮层：按正文状态给出明确动作（空章→生成初稿；已有正文→从文末续写 / 重写本章），
     * 附「检查本节」（只读审稿）与「本次参考」清单；模型统一用右上角选择器，这里只显示当前模型名。
     * 选中文字的润色 / AI 改写预设仍在浮动工具条里（见 19j）。
     */
    let aiPopEl = null
    let aiPopOff = null

    function closeAiPopover() {
      if (aiPopOff) { aiPopOff(); aiPopOff = null }
      if (aiPopEl) { aiPopEl.remove(); aiPopEl = null }
    }

    /** 章节与全文共用的「✦ AI 起草」入口：点开浮层时再解析目标章节。 */
    function buildAiTriggerButton(getChapter, extraClass) {
      const btn = h('button', {
        class: 'wd-btn wd-btn-sm wd-ai-trigger' + (extraClass ? ' ' + extraClass : ''), type: 'button',
        title: 'AI 起草：生成初稿 / 续写、重写本章或检查本节；选中正文可用「AI 改写」润色、压缩、扩写或按要求修订',
        dataset: { aiBtn: '1' }, 'aria-haspopup': 'dialog',
        onClick: e => {
          const chapter = typeof getChapter === 'function' ? getChapter() : null
          if (!chapter) return
          toggleAiPopover(e.currentTarget, chapter)
        },
      }, ic('spark', 13), h('span', { class: 'wd-ai-trigger-label' }, 'AI 起草'))
      return btn
    }

    function toggleAiPopover(anchor, chapter) {
      if (aiPopEl) { closeAiPopover(); return }
      closeMenus()
      const busy = !!(S.transient.preview && S.transient.preview.streaming)
      const hasDraft = !!String(chapter.draft || '').trim()
      const primaryMode = hasDraft ? 'continue' : 'draft'
      const input = h('input', {
        class: 'wd-input wd-ai-instruction', type: 'text',
        value: getAiInstructionForChapter(chapter.id),
        placeholder: '补充要求（可选）：例如 语气克制、术语统一、举例用中国语境',
        'aria-label': 'AI 补充要求',
      })
      input.addEventListener('input', () => setAiInstructionForChapter(chapter.id, input.value))
      const run = mode => {
        const instruction = input.value
        closeAiPopover()
        startGenerate(chapter.id, { mode, instruction })
      }
      input.addEventListener('keydown', e => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeAiPopover(); try { anchor.focus() } catch { /* ignore */ } }
        else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); if (!busy && S.ui.model) run(primaryMode) }
      })
      const ctx = aiChapterContextInfo(chapter.id)
      const ctxInfo = ctx ? previewContextInfo({ context: ctx, modelLabel: aiModelLabel(), chapterTitle: chapter.title }) : null
      const canCheck = !!S.ui.model && !busy && hasDraft
      const primaryBtn = hasDraft
        ? h('button', {
            class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', dataset: { aiAction: 'continue' },
            disabled: !S.ui.model || busy,
            title: '以正文结尾为上下文继续往下写（先预览，确认后才写入）',
            onClick: () => run('continue'),
          }, ic('plus', 13), '从文末续写')
        : h('button', {
            class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', dataset: { aiAction: 'draft' },
            disabled: !S.ui.model || busy,
            title: '按写作要求与关联材料生成本节初稿（先预览，确认后才写入）',
            onClick: () => run('draft'),
          }, ic('spark', 13), '生成初稿')
      const secondBtn = hasDraft
        ? h('button', {
            class: 'wd-btn wd-btn-sm', type: 'button', dataset: { aiAction: 'draft' },
            disabled: !S.ui.model || busy,
            title: '按写作要求与关联材料重写本章；会先预览，不直接覆盖现有草稿',
            onClick: () => run('draft'),
          }, ic('refresh', 13), '重写本章')
        : h('button', {
            class: 'wd-btn wd-btn-sm', type: 'button', dataset: { aiAction: 'continue' },
            disabled: true,
            title: '正文为空时不能续写，请先生成初稿或自己写一段',
            onClick: () => run('continue'),
          }, ic('plus', 13), '续写')
      const pop = h('div', { class: 'wd-aipop', role: 'dialog', 'aria-label': 'AI 起草' },
        h('div', { class: 'wd-aipop-title' }, `本节 AI 起草 · ${chapter.title || '未命名章节'}`),
        input,
        h('div', { class: 'wd-aipop-actions' },
          primaryBtn,
          secondBtn,
          h('button', {
            class: 'wd-btn wd-btn-sm', type: 'button', dataset: { aiAction: 'audit' },
            disabled: !canCheck,
            title: !hasDraft ? '正文为空，先写一段或生成初稿再检查' : !S.ui.model ? '还没有选择模型' : busy ? '当前有生成任务在进行' : '只读检查本节的论证、结构、语言与引用，不改动正文',
            onClick: () => runSectionAudit(chapter.id),
          }, ic('search', 13), '检查本节'),
        ),
        ctxInfo ? h('details', { class: 'wd-aipop-context' },
          h('summary', null, `本次参考：关联笔记 ${ctx.notesTotal || 0} 条 · 可用文献 ${ctx.refsTotal || 0} 篇`),
          h('div', { class: 'wd-aipop-context-list' }, ctxInfo.lines.map(line => h('div', { class: 'wd-aipop-context-line' }, line))),
          h('div', { class: 'wd-aipop-context-note' }, '篇幅预算与仅标题条目以生成开始后的预览为准；生成时可在预览里查看完整清单。'),
        ) : null,
        h('div', { class: 'wd-aipop-hint' }, S.ui.model
          ? `模型：${aiModelLabel()}（在右上角切换）。在正文中选中文字，可用「AI 改写」润色、压缩、扩写或按要求修订。`
          : '还没有选择模型，请先在右上角选择一个模型。'),
      )
      document.body.appendChild(pop)
      aiPopEl = pop
      const r = anchor.getBoundingClientRect()
      const pw = pop.offsetWidth || 340
      const ph = pop.offsetHeight || 200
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
        try { input.focus(); input.select() } catch { /* ignore */ }
      }, 0)
      aiPopOff = () => {
        document.removeEventListener('mousedown', off)
        document.removeEventListener('keydown', onEsc)
        try { anchor.removeAttribute('aria-haspopup'); anchor.removeAttribute('aria-expanded') } catch { /* ignore */ }
      }
    }
