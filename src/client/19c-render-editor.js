    /* ───────────────────────── render: editor / preview / run bar ───────────────────────── */

    function currentDraftRoot() {
      const hit = findChapter(S.outline, S.selectedChapterId)
      if (!hit) return null
      return hit
    }

    function refreshDraftMeta() {
      const hit = currentDraftRoot()
      if (!hit) return
      const words = countWords(hit.node.draft)
      const w = document.querySelector('.wd-draft-words')
      if (w) w.textContent = hit.node.targetWords ? `${words} / ${hit.node.targetWords} 字` : `${words} 字`
      const iss = document.querySelector('.wd-draft-issues')
      if (iss) {
        const s = clientIssues()
        iss.textContent = s.total ? `⚠ ${s.total} 处引用需检查` : '✓ 引用均在文献池内'
        iss.className = 'wd-draft-issues ' + (s.total ? 'wd-issue-link' : 'wd-faint')
      }
      const total = flatten(S.outline).reduce((sum, x) => sum + countWords(x.node.draft), 0)
      const totEl = document.querySelector('.wd-outline-total')
      if (totEl) totEl.textContent = `${total} 字`
    }

    function renderPreview() {
      const p = S.preview
      if (!p) return null
      const head = h('div', { class: 'wd-preview-head' },
        ic('spark', 14),
        h('span', { class: p.streaming ? 'wd-dots' : null },
          p.kind === 'generate'
            ? (p.streaming ? `AI 正在生成「${p.chapterTitle}」` : p.error ? `生成出错：${p.chapterTitle}` : `AI 生成预览：${p.chapterTitle}`)
            : (p.streaming ? `AI 正在修订选段` : p.error ? 'AI 修订出错' : p.aborted ? 'AI 修订已停止' : 'AI 修订预览')),
        h('span', { class: 'grow' }),
        h('span', { class: 'wd-faint', style: { fontWeight: 400 }, ref: el => { els.previewCount = el } }, `${countWords(p.text)} 字`),
        p.streaming ? h('button', { class: 'wd-btn wd-btn-sm', onClick: stopGeneration }, ic('stop', 11), '停止') : null,
        h('button', { class: 'wd-iconbtn', title: '放弃预览', onClick: () => { if (p.streaming) stopGeneration(); S.preview = null; render() } }, ic('close', 13)),
      )
      const body = h('div', { class: 'wd-preview-body wd-scroll', 'data-scroll-key': 'preview' })
      if (p.aborted && !p.text) {
        body.appendChild(h('div', { class: 'wd-faint', style: { padding: '6px 2px' } }, '已停止，本次没有产生结果。可以调整要求后重试。'))
      } else if (p.kind === 'revise' && !p.streaming && !p.error) {
        body.appendChild(h('div', { class: 'wd-preview-diff' },
          h('div', null,
            h('div', { class: 'lbl' }, `原文（选中的 ${p.selection.length} 字符）`),
            h('div', { class: 'box old' }, p.selection),
          ),
          h('div', null,
            h('div', { class: 'lbl' }, `修改后${p.instruction ? ' · ' + p.instruction : ''}`),
            h('div', { class: 'box new' }, p.text || ''),
          ),
        ))
      } else if (p.error) {
        if (p.text) {
          const pre = h('pre', { class: 'wd-preview-text wd-preview-text-er' }, p.text)
          body.appendChild(pre)
        }
        body.appendChild(h('div', { class: 'wd-preview-err', style: { marginTop: '8px' } }, `错误：${p.error}`))
      } else {
        const pre = h('pre', { class: 'wd-preview-text', ref: el => { els.previewText = el } }, p.text || '')
        body.appendChild(pre)
      }
      const foot = h('div', { class: 'wd-preview-foot' },
        p.kind === 'generate' && p.issues && p.issues.length
          ? h('span', { class: 'wd-err-text' }, `⚠ ${p.issues.length} 处引用问题：${p.issues.slice(0, 2).map(i => i.key).join(', ')}${p.issues.length > 2 ? '…' : ''}`)
          : h('span', { class: 'wd-faint' }, p.kind === 'generate' ? (p.streaming ? '生成中…' : '预览内容尚未写入草稿') : (p.streaming ? '正在修订…' : '确认后才会修改草稿中的选段')),
        h('span', { class: 'grow' }),
        h('button', { class: 'wd-btn wd-btn-sm', disabled: p.streaming, onClick: () => { S.preview = null; render() } }, '放弃'),
        h('button', { class: 'wd-btn wd-btn-sm wd-btn-primary', disabled: p.streaming || !p.text, onClick: applyPreview }, p.kind === 'generate' ? '应用到本章草稿' : '应用修改'),
      )
      return h('div', { class: 'wd-preview' }, head, body, foot)
    }

    function renderEditorPane() {
      const hit = currentDraftRoot()
      if (!hit) {
        return h('div', { class: 'wd-editor-wrap' },
          h('div', { class: 'wd-editor-empty' }, '从左侧大纲选择一个章节开始写作，或先添加章节。'))
      }
      const chapter = hit.node
      const path = hit.siblings === S.outline ? chapter.title : flatten(S.outline).find(x => x.node.id === chapter.id)?.path.join(' / ') || chapter.title

      const titleInput = h('input', { class: 'wd-chapter-title', value: chapter.title, placeholder: '章节标题', 'data-focus-key': 'chapter-title' })
      titleInput.addEventListener('input', () => {
        chapter.title = titleInput.value
        scheduleSave()
        const t = document.querySelector('.wd-node-row.active .wd-node-title')
        if (t) t.textContent = titleInput.value || '未命名章节'
      })
      titleInput.addEventListener('blur', () => { if (!chapter.title.trim()) { chapter.title = '未命名章节'; render() } })

      const reqArea = h('textarea', { class: 'wd-textarea wd-req', rows: 2, placeholder: '写作要求：这一节要写什么、论证什么、用什么材料、避免什么…', 'data-focus-key': 'requirement' })
      reqArea.value = chapter.requirement || ''
      reqArea.addEventListener('input', () => { chapter.requirement = reqArea.value; scheduleSave(); autoGrow(reqArea) })

      const targetInput = h('input', { class: 'wd-input', type: 'number', min: '0', step: '100', value: String(chapter.targetWords || 0) })
      targetInput.addEventListener('change', () => {
        chapter.targetWords = Math.max(0, Math.round(Number(targetInput.value) || 0))
        scheduleSave()
        refreshDraftMeta()
      })

      const draft = h('textarea', {
        class: 'wd-draft', placeholder: '在这里撰写本章正文（Markdown）…\n\n也可以点击上方「AI 生成本节」生成初稿，或选中一段文字后点击「AI 修订选中」。',
        'data-focus-key': 'draft', 'data-scroll-key': 'draft:' + chapter.id, spellcheck: 'false',
      })
      draft.value = chapter.draft || ''
      draft.addEventListener('input', () => {
        chapter.draft = draft.value
        scheduleSave()
        refreshDraftMeta()
        updateReviseBtn()
      })
      const onSel = () => {
        const s = draft.selectionStart, e = draft.selectionEnd
        if (e > s) S.sel = { chapterId: chapter.id, start: s, end: e, text: draft.value.slice(s, e), draft: draft.value }
        else S.sel = null
        updateReviseBtn()
      }
      draft.addEventListener('select', onSel)
      draft.addEventListener('keyup', onSel)
      draft.addEventListener('mouseup', onSel)
      draft.addEventListener('focus', () => setTimeout(autoGrow, 0))

      const reviseBtn = h('button', { class: 'wd-btn wd-btn-sm wd-revise-btn', title: '选中草稿中的文字后点击，让 AI 只修改选段', onClick: reviseSelection }, ic('pen', 13), 'AI 修订选中')
      reviseBtn.disabled = !(S.sel && S.sel.chapterId === chapter.id) || !!(S.preview && S.preview.streaming) || !!(S.run && S.run.running)

      const genBtn = h('button', { class: 'wd-btn wd-btn-sm wd-btn-primary', disabled: !S.model || !!(S.preview && S.preview.streaming) || !!(S.run && S.run.running), onClick: () => startGenerate(chapter.id) }, ic('spark', 13), 'AI 生成本节')

      const words = countWords(chapter.draft)
      const iss = clientIssues()
      const foot = h('div', { class: 'wd-editor-foot' },
        h('span', { class: 'wd-draft-words' }, chapter.targetWords ? `${words} / ${chapter.targetWords} 字` : `${words} 字`),
        h('span', { class: 'grow' }),
        h('span', { class: iss.total ? 'wd-draft-issues wd-issue-link' : 'wd-draft-issues wd-faint', title: '点击查看引用检查', onClick: () => { if (clientIssues().total) checkIssuesDialog() } }, iss.total ? `⚠ ${iss.total} 处引用需检查` : '✓ 引用均在文献池内'),
      )

      const editor = h('div', { class: 'wd-editor' },
        h('div', { class: 'wd-chapter-head' },
          titleInput,
          h('div', { class: 'wd-chapter-actions' },
            buildModelSelect(),
            genBtn,
            h('button', { class: 'wd-btn wd-btn-sm', title: S.focusMode ? '退出专注模式' : '专注模式（收起两侧面板）', onClick: () => togglePane('focus') }, S.focusMode ? '退出专注' : '专注'),
          ),
        ),
        h('div', { class: 'wd-chapter-path' }, path),
        h('div', { class: 'wd-reqrow' }, reqArea, h('div', { class: 'wd-target' }, '目标', targetInput, '字')),
        renderPreview(),
        h('div', { class: 'wd-draft-wrap' },
          h('div', { class: 'wd-draft-tools' },
            reviseBtn,
            h('span', { class: 'grow' }),
            h('span', { class: 'wd-faint', style: { fontSize: '11.5px' } }, '草稿编辑区（Markdown）'),
          ),
          draft,
        ),
        foot,
      )
      setTimeout(() => autoGrow(reqArea), 0)
      return h('div', { class: 'wd-editor-wrap' }, editor)
    }

    function autoGrow(ta) {
      ta.style.height = 'auto'
      ta.style.height = Math.min(120, Math.max(34, ta.scrollHeight + 2)) + 'px'
    }

    function updateReviseBtn() {
      const btn = document.querySelector('.wd-revise-btn')
      if (!btn) return
      const ok = S.sel && S.sel.chapterId === S.selectedChapterId && !(S.preview && S.preview.streaming) && !(S.run && S.run.running)
      btn.disabled = !ok
      const lbl = btn.querySelector('span:last-child')
      if (lbl) lbl.textContent = S.sel && S.sel.chapterId === S.selectedChapterId ? `AI 修订选中（${S.sel.text.length} 字）` : 'AI 修订选中'
    }

    async function checkIssuesDialog() {
      try {
        const r = await api(`/projects/${S.project.id}/citations/check`)
        const issues = r.issues || []
        const lines = issues.map(i => `「${i.chapterTitle}」${i.reason === 'missing' ? '引用了不在 Zotero 文献池中的键' : '引用了未分配给本章的文献'}：${i.key}`)
        showModal({
          title: `引用检查（${issues.length} 处）`,
          width: 560,
          content: issues.length
            ? h('div', { class: 'wd-dialog-text' }, lines.join('\n') + '\n\n说明：「缺失」表示该文献键不在项目 Zotero 集合中，导出时会显示为 [?缺失文献:键]；「未分配」表示该文献在文献池中但未勾选到本章可引文献，仅作提醒。')
            : h('div', { class: 'wd-dialog-text' }, '没有发现引用问题。'),
          footer: [h('button', { class: 'wd-btn', onClick: () => closeModal() }, '关闭')],
        })
      } catch (e) { toast(e.message, 'err') }
    }

    function renderRunBar() {
      if (!S.run) return null
      return h('div', { class: 'wd-runbar' },
        ic('spark', 14),
        h('span', { class: 'grow' }, `正在生成全文初稿：第 ${S.run.index}/${S.run.total} 节「${S.run.title || ''}」…（已有内容的章节会跳过，不会覆盖）`),
        h('button', { class: 'wd-btn wd-btn-sm', onClick: stopGeneration }, ic('stop', 11), '停止'),
      )
    }
