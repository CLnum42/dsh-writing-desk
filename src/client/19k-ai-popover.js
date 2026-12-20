    /* ───────────────────────── 章节头 ✦ AI 浮层 ───────────────────────── */

    /**
     * AI 辅助从「写作设定」面板里搬出来，收进章节头的一个 ✦ AI 浮层：
     * 模型 + 补充要求 + 生成初稿 / 续写，三样东西在一个小面板里，点完即收。
     * 「写作设定」只留写作要求与目标字数；选中文字的润色 / 修订在浮动工具条里（见 19j）。
     */
    let aiPopEl = null
    let aiPopOff = null

    function closeAiPopover() {
      if (aiPopOff) { aiPopOff(); aiPopOff = null }
      if (aiPopEl) { aiPopEl.remove(); aiPopEl = null }
    }

    /** 章节与全文共用的「✦ AI 辅助」入口：点开浮层时再解析目标章节。 */
    function buildAiTriggerButton(getChapter, extraClass) {
      const btn = h('button', {
        class: 'wd-btn wd-btn-sm wd-ai-trigger' + (extraClass ? ' ' + extraClass : ''), type: 'button',
        title: 'AI 辅助：选择模型、填写补充要求，生成初稿或续写（选中正文可润色 / 修订）',
        dataset: { aiBtn: '1' }, 'aria-haspopup': 'dialog',
        onClick: e => {
          const chapter = typeof getChapter === 'function' ? getChapter() : null
          if (!chapter) return
          toggleAiPopover(e.currentTarget, chapter)
        },
      }, ic('spark', 13), h('span', { class: 'wd-ai-trigger-label' }, 'AI 辅助'))
      return btn
    }

    function toggleAiPopover(anchor, chapter) {
      if (aiPopEl) { closeAiPopover(); return }
      closeMenus()
      const busy = !!(S.transient.preview && S.transient.preview.streaming)
      const hasDraft = !!String(chapter.draft || '').trim()
      const input = h('input', {
        class: 'wd-input wd-ai-instruction', type: 'text',
        value: S.transient.aiInstruction || '',
        placeholder: '补充要求（可选）：例如 语气克制、举例用中国语境',
        'aria-label': 'AI 补充要求',
      })
      input.addEventListener('input', () => { S.transient.aiInstruction = input.value })
      const run = mode => {
        const instruction = input.value
        closeAiPopover()
        startGenerate(chapter.id, { mode, instruction })
      }
      input.addEventListener('keydown', e => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeAiPopover(); try { anchor.focus() } catch { /* ignore */ } }
        else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); if (!busy && S.ui.model) run('draft') }
      })
      const pop = h('div', { class: 'wd-aipop', role: 'dialog', 'aria-label': 'AI 辅助' },
        h('div', { class: 'wd-aipop-row' },
          h('span', { class: 'wd-aipop-label' }, '模型'),
          buildModelSelect(),
        ),
        input,
        h('div', { class: 'wd-aipop-actions' },
          h('button', {
            class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button',
            disabled: !S.ui.model || busy,
            title: '按写作要求与关联材料生成本节初稿（会替换现有正文）',
            onClick: () => run('draft'),
          }, ic('spark', 13), '生成初稿'),
          h('button', {
            class: 'wd-btn wd-btn-sm', type: 'button',
            disabled: !S.ui.model || busy || !hasDraft,
            title: hasDraft ? '以正文结尾为上下文继续往下写' : '正文为空时不能续写，请先生成初稿或自己写一段',
            onClick: () => run('continue'),
          }, ic('plus', 13), '续写'),
        ),
        h('div', { class: 'wd-aipop-hint' }, S.ui.model ? '选中正文里的文字，可直接润色或按要求修订。' : '还没有选择模型，先在上面挑一个。'),
      )
      document.body.appendChild(pop)
      aiPopEl = pop
      const r = anchor.getBoundingClientRect()
      const pw = pop.offsetWidth || 320
      const ph = pop.offsetHeight || 160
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
