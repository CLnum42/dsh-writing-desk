    /* ───────────────────────── render: editor / preview / run bar ───────────────────────── */

    function currentDraftRoot() {
      const hit = findChapter(S.data.outline, S.ui.selectedChapterId)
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
      const flat = flatten(S.data.outline)
      const total = flat.reduce((sum, x) => sum + countWords(x.node.draft), 0)
      const totalT = flat.reduce((sum, x) => sum + (Number(x.node.targetWords) || 0), 0)
      const totEl = document.querySelector('.wd-outline-total')
      if (totEl) totEl.textContent = `${total}${totalT ? ' / ' + totalT : ''} 字`
      const row = document.querySelector('.wd-node-row.active')
      if (row) {
        const st = chapterStatus(hit.node)
        const badge = row.querySelector('.wd-node-status')
        if (badge) { badge.className = 'wd-badge wd-node-status ' + st.cls; badge.textContent = st.label }
        const rw = row.querySelector('.wd-node-words')
        if (rw) rw.textContent = words ? `${words}字` : (hit.node.targetWords ? `/ ${hit.node.targetWords}` : '')
      }
    }

    function renderPreview() {
      const p = S.transient.preview
      if (!p) return null
      const isGen = p.kind === 'generate'
      const label = previewLabel(p)
      const headText = p.streaming ? `${label}中：${p.chapterTitle}` : p.error ? `${label}出错：${p.chapterTitle}` : p.aborted ? `${label}已停止` : `${label}预览：${p.chapterTitle}`
      const showingPrev = !!(p.showPrev && p.prev)
      const shownText = showingPrev ? p.prev.text : p.text
      const head = h('div', { class: 'wd-preview-head' },
        ic('spark', 14),
        h('span', { class: p.streaming ? 'wd-dots' : null }, headText + (showingPrev ? '（上次结果）' : '')),
        h('span', { class: 'grow' }),
        h('span', { class: 'wd-faint', style: { fontWeight: 400 }, ref: el => { els.previewCount = el } }, `${countWords(shownText)} 字`),
        p.streaming
          ? h('button', { class: 'wd-btn wd-btn-sm', onClick: stopGeneration }, ic('stop', 11), '停止')
          : h('button', { class: 'wd-btn wd-btn-sm', title: '保留这次结果，再生成一次用于对比', onClick: regeneratePreview }, ic('refresh', 12), '重新生成'),
        p.prev && !p.streaming
          ? h('button', { class: 'wd-btn wd-btn-sm' + (showingPrev ? ' wd-btn-primary' : ''), title: '在「本次结果」和「上次结果」之间切换', onClick: () => { p.showPrev = !p.showPrev; refreshRegions(['center']) } }, showingPrev ? '看本次结果' : '看上次结果')
          : null,
        h('button', { class: 'wd-iconbtn', title: '放弃预览', onClick: () => { if (p.streaming) stopGeneration(); S.transient.preview = null; refreshRegions(['center']) } }, ic('close', 13)),
      )
      const body = h('div', { class: 'wd-preview-body wd-scroll', 'data-scroll-key': 'preview' })
      if (p.aborted && !p.text && !showingPrev) {
        body.appendChild(h('div', { class: 'wd-faint', style: { padding: '6px 2px' } }, '已停止，本次没有产生结果。可以调整「AI 指示」后重试。'))
      } else if (!isGen && !p.streaming && !p.error) {
        body.appendChild(h('div', { class: 'wd-preview-diff' },
          h('div', null,
            h('div', { class: 'lbl' }, `原文（选中的 ${p.selection.length} 字符）`),
            h('div', { class: 'box old' }, p.selection),
          ),
          h('div', null,
            h('div', { class: 'lbl' }, (showingPrev ? '上次结果' : '修改后') + (p.instruction ? ' · ' + p.instruction : p.mode === 'polish' ? ' · 润色' : '')),
            h('div', { class: 'box new' }, shownText || ''),
          ),
        ))
      } else if (p.error) {
        if (shownText) {
          const pre = h('pre', { class: 'wd-preview-text wd-preview-text-er' }, shownText)
          body.appendChild(pre)
        }
        body.appendChild(h('div', { class: 'wd-preview-err', style: { marginTop: '8px' } }, `错误：${p.error}`))
      } else {
        const pre = h('pre', { class: 'wd-preview-text', ref: el => { els.previewText = el } }, (p.streaming ? p.text : shownText) || '')
        body.appendChild(pre)
      }
      const hit = findChapter(S.data.outline, p.chapterId)
      const hadContent = !!(hit && String(hit.node.draft || '').trim())
      const canApply = !p.streaming && !p.error && !!shownText
      const primaryHow = isGen ? (hadContent ? 'append' : 'replace') : 'replace'
      const applyBtn = (how, text, title) => h('button', {
        class: 'wd-btn wd-btn-sm' + (how === primaryHow ? ' wd-btn-primary' : ''),
        disabled: !canApply,
        title,
        onClick: () => applyPreview(how),
      }, text)
      const footText = showingPrev ? '当前显示的是上次结果。'
        : p.error ? '生成失败，可调整后「重新生成」。'
          : p.aborted ? (shownText ? '已停止：保留的是停止前生成的部分，可直接应用或「重新生成」。' : '已停止，本次没有产生结果。')
            : isGen
              ? (p.issues && p.issues.length
                ? `⚠ ${p.issues.length} 处引用问题：${p.issues.slice(0, 2).map(i => i.key).join(', ')}${p.issues.length > 2 ? '…' : ''}`
                : p.streaming ? '生成中…' : hadContent ? '本章已有内容：默认「追加到末尾」，不会覆盖。' : '预览内容尚未写入草稿。')
              : (p.streaming ? '正在修订…' : '确认后才会修改草稿中的选段。')
      const foot = h('div', { class: 'wd-preview-foot' },
        h('span', { class: p.error || (isGen && p.issues && p.issues.length) ? 'wd-err-text' : 'wd-faint' }, footText),
        h('span', { class: 'grow' }),
        h('button', { class: 'wd-btn wd-btn-sm', disabled: p.streaming, onClick: () => { S.transient.preview = null; refreshRegions(['center']) } }, '放弃'),
        applyBtn('newChapter', '另存为新章节', '不动本章，新建一个章节保存这段结果'),
        applyBtn('insert', '插入到光标', '插到正文光标所在位置'),
        applyBtn('append', '追加到末尾', '接在本章正文末尾'),
        applyBtn('replace', isGen ? '替换本章' : '替换选段', isGen ? '用这段内容替换本章现有草稿（会先保存历史版本）' : '用修改后的文字替换原选段（会先保存历史版本）'),
      )
      return h('div', { class: 'wd-preview' }, head, body, foot)
    }

    /** No chapter selected: guide the first step (empty outline) or list the chapters to pick from. */
    function renderEditorEmpty() {
      if (!S.data.outline.length) {
        return h('div', { class: 'wd-editor-wrap' },
          h('div', { class: 'wd-editor-empty' },
            h('div', { class: 'wd-empty-cards' },
              h('div', { class: 'wd-empty-card' },
                h('div', { class: 't' }, 'AI 建议大纲'),
                h('div', { class: 's' }, '根据项目里的笔记自动给一份章节框架'),
                h('button', { class: 'wd-btn wd-btn-sm wd-btn-primary', disabled: !S.ui.model, title: S.ui.model ? '' : '未选择模型', onClick: aiSuggestOutline }, '生成建议'),
              ),
              h('div', { class: 'wd-empty-card' },
                h('div', { class: 't' }, '导入大纲'),
                h('div', { class: 's' }, '粘贴 Markdown 标题，或选择已上传的 Word 文件'),
                h('button', { class: 'wd-btn wd-btn-sm', onClick: openImportOutlineModal }, '导入'),
              ),
              h('div', { class: 'wd-empty-card' },
                h('div', { class: 't' }, '手动添加'),
                h('div', { class: 's' }, '先建一个章节，边写边补'),
                h('button', { class: 'wd-btn wd-btn-sm', onClick: () => addChapter(null) }, '添加章节'),
              ),
            ),
          ))
      }
      const flat = flatten(S.data.outline)
      return h('div', { class: 'wd-editor-wrap' },
        h('div', { class: 'wd-editor-empty' },
          h('div', { class: 'wd-chapter-cards' },
            h('div', { class: 'wd-faint', style: { marginBottom: '4px' } }, '选择一个章节开始写作：'),
            flat.map(x => {
              const st = chapterStatus(x.node)
              return h('button', { class: 'wd-chapter-card', onClick: () => { S.ui.selectedChapterId = x.node.id; S.transient.sel = null; refreshChapterView(); setTimeout(focusSelectedChapter, 20) } },
                h('span', { class: 't' }, x.node.title || '未命名章节'),
                h('span', { class: 'wd-badge ' + st.cls }, st.label),
                h('span', { class: 'wd-faint' }, `${countWords(x.node.draft)} 字`),
              )
            }),
          ),
        ))
    }

    /** 文稿题名：论文 / 专著题目（project.name）+ 可选副标题（project.subtitle），常驻编辑区顶部，不随章节切换。 */
    function renderDocTitleBlock() {
      const p = S.data.project
      if (!p) return null
      const nameInput = h('input', { class: 'wd-doc-title', value: p.name || '', placeholder: '论文 / 专著题目', 'aria-label': '论文或专著题目', 'data-focus-key': 'project-title', spellcheck: 'false' })
      const subInput = h('input', { class: 'wd-doc-subtitle', value: p.subtitle || '', placeholder: '副标题（可选，点击填写）', 'aria-label': '副标题（可选）', 'data-focus-key': 'project-subtitle', spellcheck: 'false' })
      const savedTip = h('span', { class: 'wd-doc-savedtip' })
      const commit = async () => {
        const cur = S.data.project
        if (!cur) return
        const name = nameInput.value.trim() || cur.name
        const subtitle = subInput.value.trim()
        if (name === cur.name && subtitle === (cur.subtitle || '')) { nameInput.value = name; subInput.value = subtitle; return }
        try {
          const r = await api(`/projects/${cur.id}`, { method: 'PATCH', body: { name, subtitle } })
          if (S.data.project && S.data.project.id === cur.id) {
            S.data.project = r.project
            if (r.stats) S.data.stats = r.stats
          }
          const pi = S.data.projects.findIndex(x => x.id === cur.id)
          if (pi >= 0) S.data.projects[pi] = { ...S.data.projects[pi], name: r.project.name }
          nameInput.value = r.project.name
          subInput.value = r.project.subtitle || ''
          // 顶栏的项目下拉同步显示新题目
          const sel = rootEl && rootEl.querySelector('.wd-proj-select')
          if (sel) { const opt = [...sel.options].find(o => o.value === cur.id); if (opt) opt.textContent = r.project.name }
          savedTip.textContent = '题目已保存'
          setTimeout(() => { if (savedTip.isConnected) savedTip.textContent = '' }, 1600)
        } catch (e) {
          toast('题目保存失败：' + e.message, 'err')
          nameInput.value = cur.name
          subInput.value = cur.subtitle || ''
        }
      }
      for (const inp of [nameInput, subInput]) {
        inp.addEventListener('blur', commit)
        inp.addEventListener('keydown', e => {
          if (e.key === 'Enter') { e.preventDefault(); inp.blur() }
          else if (e.key === 'Escape') {
            e.preventDefault()
            const cur = S.data.project || p
            nameInput.value = cur.name || ''
            subInput.value = cur.subtitle || ''
            inp.blur()
          }
        })
      }
      return h('div', { class: 'wd-doctitle' }, nameInput, subInput, savedTip)
    }

    /** 把焦点放到正文编辑框末尾（「开始写 / 写下一节」和空章节引导用）。 */
    function focusDraftInput() {
      if (!rootEl) return
      const ta = rootEl.querySelector('.wd-draft')
      if (!ta) return
      try {
        ta.focus()
        const n = ta.value.length
        ta.setSelectionRange(n, n)
      } catch { /* ignore */ }
    }

    function renderEditorPane() {
      return h('div', { class: 'wd-editor-wrap' }, renderDocTitleBlock(), renderEditorBody())
    }

    function renderEditorBody() {
      const hit = currentDraftRoot()
      if (!hit) return renderEditorEmpty()
      const chapter = hit.node
      const isTop = hit.siblings === S.data.outline
      const pathEl = isTop ? null : h('div', { class: 'wd-chapter-path' }, flatten(S.data.outline).find(x => x.node.id === chapter.id)?.path.join(' / ') || chapter.title)

      const titleInput = h('input', { class: 'wd-chapter-title', value: chapter.title, placeholder: '章节标题', 'aria-label': '章节标题', 'data-focus-key': 'chapter-title' })
      titleInput.addEventListener('input', () => {
        chapter.title = titleInput.value
        scheduleSave()
        const t = document.querySelector('.wd-node-row.active .wd-node-title')
        if (t) t.textContent = titleInput.value || '未命名章节'
        if (pathEl) {
          const p = flatten(S.data.outline).find(x => x.node.id === chapter.id)
          if (p) pathEl.textContent = p.path.join(' / ')
        }
        refreshNextStepBar()
      })
      titleInput.addEventListener('blur', () => { if (!chapter.title.trim()) { chapter.title = '未命名章节'; refreshRegions(['center', 'outline']) } })

      const helperOpen = S.ui.helperOpen === true

      const reqArea = h('textarea', { class: 'wd-textarea wd-req', rows: 2, placeholder: '写作要求：这一节要写什么、论证什么、用什么材料、避免什么…', 'aria-label': '写作要求', 'data-focus-key': 'requirement' })
      reqArea.value = chapter.requirement || ''
      reqArea.addEventListener('input', () => { chapter.requirement = reqArea.value; scheduleSave(); autoGrow(reqArea) })

      const targetInput = h('input', { class: 'wd-input', type: 'number', min: '0', step: '100', value: String(chapter.targetWords || 0), 'aria-label': '目标字数' })
      targetInput.addEventListener('change', () => {
        chapter.targetWords = Math.max(0, Math.round(Number(targetInput.value) || 0))
        scheduleSave()
        refreshDraftMeta()
      })

      const aiInput = h('input', { class: 'wd-input wd-ai-instruction', value: S.transient.aiInstruction || '', placeholder: 'AI 指示（可选）：生成/续写时的补充要求；「修订选中」时作为修改要求', 'aria-label': 'AI 指示', 'data-focus-key': 'ai-instruction' })
      aiInput.addEventListener('input', () => { S.transient.aiInstruction = aiInput.value })

      const openHelperAtReq = () => {
        S.ui.helperOpen = true
        saveUiPrefs()
        refreshRegion('center')
        setTimeout(() => { const el = rootEl && rootEl.querySelector('[data-focus-key="requirement"]'); if (el) el.focus() }, 40)
      }

      const emptyHint = !String(chapter.draft || '').trim() && !String(chapter.requirement || '').trim()
        ? h('div', { class: 'wd-empty-hints' },
            h('span', { class: 'wd-faint' }, '这一节还是空的：'),
            h('button', { class: 'wd-chip', onClick: openHelperAtReq }, '① 写写作要求'),
            h('button', { class: 'wd-chip', onClick: () => openLinksModal('note') }, '② 挂材料'),
            h('button', { class: 'wd-chip', onClick: () => addStoryboardCard(chapter.id) }, '③ 摆段落板'),
            h('button', { class: 'wd-chip', onClick: focusDraftInput }, '④ 从正文开始写'),
          )
        : null

      // 空白章节：把段落板当前这张卡的主旨/内容作为写作提示摆在正文上方（只提示，不写入正文）。
      const hintCards = storyboardOf(chapter)
      let sbHint = null
      if (!String(chapter.draft || '').trim() && hintCards.length) {
        let hintIdx = hintCards.findIndex(c => !c.done)
        if (hintIdx < 0) hintIdx = 0
        const openHintCard = (card) => {
          S.transient.sbPaneOpen = true
          S.transient.sbPinnedChapterId = chapter.id
          S.transient.sbCardId = card.id
          refreshRegion('center')
        }
        const paintHint = () => {
          sbHint.textContent = ''
          const card = hintCards[Math.min(hintIdx, hintCards.length - 1)]
          if (!card) return
          const evN = Array.isArray(card.evidence) ? card.evidence.length : 0
          const claim = String(card.claim || '').trim()
          const note = String(card.note || '').trim()
          sbHint.appendChild(h('div', { class: 'wd-sb-hint-head' },
            h('span', { class: 'wd-sb-hint-badge' }, '段落板提示'),
            hintCards.length > 1
              ? h('span', { class: 'wd-sb-hint-pos' },
                  h('button', { class: 'wd-sb-hint-nav', type: 'button', title: '上一张', 'aria-label': '上一张段落卡', onClick: () => { hintIdx = (hintIdx - 1 + hintCards.length) % hintCards.length; paintHint() } }, '‹'),
                  `第 ${hintIdx + 1} / ${hintCards.length} 段`,
                  h('button', { class: 'wd-sb-hint-nav', type: 'button', title: '下一张', 'aria-label': '下一张段落卡', onClick: () => { hintIdx = (hintIdx + 1) % hintCards.length; paintHint() } }, '›'),
                )
              : h('span', { class: 'wd-sb-hint-pos' }, '第 1 段'),
            h('span', { class: 'grow' }),
            h('button', { class: 'wd-sb-hint-edit', type: 'button', title: '在段落板中展开这张卡', onClick: () => openHintCard(card) }, '编辑这张卡'),
          ))
          sbHint.appendChild(h('div', { class: 'wd-sb-hint-claim' + (claim ? '' : ' is-empty') }, claim || '（还没写主旨）'))
          sbHint.appendChild(h('div', { class: 'wd-sb-hint-note' + (note ? '' : ' is-empty') }, note || '（还没写内容）'))
          sbHint.appendChild(h('div', { class: 'wd-sb-hint-foot' },
            h('span', null, evN ? `材料 ${evN} 条` : '还没有挂材料'),
            h('span', { class: 'wd-sb-hint-tip' }, '写正文时提示会自动收起，不会写入正文'),
          ))
        }
        sbHint = h('div', { class: 'wd-sb-hint', 'aria-label': '段落板提示' })
        paintHint()
      }

      const draft = h('textarea', {
        class: 'wd-draft', placeholder: '在这里撰写本章正文（Markdown）…\n\n输入「[[」可搜索并插入文献引用。',
        'data-focus-key': 'draft', 'data-scroll-key': 'draft:' + chapter.id, spellcheck: 'false', 'aria-label': '本章正文（Markdown）',
      })
      draft.value = chapter.draft || ''
      const trackCaret = () => { S.transient.caret = { chapterId: chapter.id, start: draft.selectionStart, end: draft.selectionEnd } }
      draft.addEventListener('input', () => {
        chapter.draft = draft.value
        scheduleSave()
        refreshDraftMeta()
        updateReviseBtn()
        trackCaret()
        updateCitePicker(draft)
        if (emptyHint && emptyHint.parentNode) emptyHint.remove()
        if (sbHint && sbHint.parentNode && draft.value.trim()) sbHint.remove()
      })
      const onSel = () => {
        const s = draft.selectionStart, e = draft.selectionEnd
        if (e > s) S.transient.sel = { chapterId: chapter.id, start: s, end: e, text: draft.value.slice(s, e), draft: draft.value }
        else S.transient.sel = null
        updateReviseBtn()
        trackCaret()
        updateCitePicker(draft)
      }
      draft.addEventListener('select', onSel)
      draft.addEventListener('keyup', onSel)
      draft.addEventListener('mouseup', onSel)
      draft.addEventListener('click', onSel)
      draft.addEventListener('keydown', e => { if (citePickerKey(e, draft)) return })
      draft.addEventListener('blur', blurCitePicker)
      draft.addEventListener('focus', () => setTimeout(autoGrow, 0))

      const busy = !!(S.transient.preview && S.transient.preview.streaming) || !!(S.transient.run && S.transient.run.running)
      // AI 按钮不再用主色：写作台默认是作者自己写，AI 是展开「写作设定」后才出现的辅助工具。
      const genBtn = h('button', { class: 'wd-btn wd-btn-sm', disabled: !S.ui.model || busy, title: '按写作要求与关联材料生成本节初稿', onClick: () => startGenerate(chapter.id, { mode: 'draft', instruction: S.transient.aiInstruction }) }, ic('spark', 13), '生成初稿')
      const contBtn = h('button', { class: 'wd-btn wd-btn-sm', disabled: !S.ui.model || busy || !String(chapter.draft || '').trim(), title: '以正文结尾为上下文继续往下写', onClick: () => startGenerate(chapter.id, { mode: 'continue', instruction: S.transient.aiInstruction }) }, ic('plus', 13), '续写')
      const reviseBtn = h('button', { class: 'wd-btn wd-btn-sm wd-revise-btn', style: { display: 'none' }, dataset: { label: '修订选中' }, title: '选中草稿中的文字后点击，按「AI 指示」修改选段', onClick: () => reviseSelection('revise') }, ic('pen', 13), h('span', { class: 'wd-btn-label' }, '修订选中'))
      const polishBtn = h('button', { class: 'wd-btn wd-btn-sm wd-revise-btn', style: { display: 'none' }, dataset: { label: '润色选中' }, title: '选中草稿中的文字后点击，只做润色（不需要填写指示）', onClick: () => reviseSelection('polish') }, ic('spark', 13), h('span', { class: 'wd-btn-label' }, '润色选中'))

      const sbCards = storyboardOf(chapter)
      const sbDoneN = sbCards.filter(c => c.done).length
      const sbOpen = S.transient.sbPaneOpen === true
      const sbToggle = h('button', {
        class: 'wd-btn wd-btn-sm' + (sbOpen ? ' wd-btn-primary' : ''),
        type: 'button', 'aria-pressed': String(sbOpen),
        title: sbOpen ? '收起段落板（左栏：主旨 / 内容 / 材料）' : '展开段落板：先定段（主旨 / 内容 / 材料），再写正文',
        onClick: () => setSbPaneOpen(!sbOpen),
      }, ic('note', 12), '段落板' + (sbCards.length ? ` ${sbDoneN}/${sbCards.length}` : ''))

      const helperToggle = h('button', {
        class: 'wd-btn wd-btn-sm' + (helperOpen ? ' wd-btn-primary' : ''),
        title: helperOpen ? '收起本节设定与 AI 辅助' : '展开本节设定（写作要求 / 目标字数）与 AI 辅助；默认收起',
        'aria-expanded': String(helperOpen),
        'data-focus-key': 'helper-toggle',
        onClick: () => { S.ui.helperOpen = !helperOpen; saveUiPrefs(); refreshRegion('center') },
      }, ic(helperOpen ? 'up' : 'down', 12), '写作设定')

      const helperPanel = helperOpen
        ? h('div', { class: 'wd-helper' },
            h('div', { class: 'wd-helper-group' },
              h('div', { class: 'wd-helper-title' }, '本节设定', h('span', { class: 'wd-faint' }, '给自己看：这一节写什么、论证什么、写多长')),
              h('div', { class: 'wd-reqrow' }, reqArea, h('div', { class: 'wd-target' }, '目标', targetInput, '字')),
            ),
            h('div', { class: 'wd-helper-group' },
              h('div', { class: 'wd-helper-title' }, 'AI 辅助', h('span', { class: 'wd-faint' }, '需要时才用；模型用于生成与修订')),
              h('div', { class: 'wd-ai-bar' }, genBtn, contBtn, buildModelSelect(), aiInput),
            ),
          )
        : null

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
            sbToggle,
            helperToggle,
            h('button', { class: 'wd-btn wd-btn-sm' + (chapter.done ? ' wd-btn-primary' : ''), title: chapter.done ? '已定稿：点击取消定稿标记' : '标记本节为定稿', onClick: () => toggleChapterDone(chapter.id) }, chapter.done ? ic('check', 12) : null, chapter.done ? '已定稿' : '标记定稿'),
            h('button', { class: 'wd-btn wd-btn-sm', title: S.ui.focusMode ? '退出专注模式' : '专注模式（收起两侧面板）', onClick: () => togglePane('focus') }, S.ui.focusMode ? '退出专注' : '专注'),
          ),
        ),
        pathEl,
        helperPanel,
        h('div', { class: 'wd-editor-split' },
          sbOpen ? renderStoryboardPane(chapter) : null,
          h('div', { class: 'wd-editor-main' },
            renderPreview(),
            sbOpen ? renderStoryboardBar(chapter) : null,
            emptyHint,
            sbHint,
            h('div', { class: 'wd-draft-wrap' },
              h('div', { class: 'wd-draft-tools' },
                reviseBtn,
                polishBtn,
                h('span', { class: 'grow' }),
                h('span', { class: 'wd-faint', style: { fontSize: '11.5px' } }, '草稿编辑区（Markdown）'),
              ),
              draft,
            ),
          ),
        ),
        foot,
      )
      setTimeout(() => {
        autoGrow(reqArea)
        if (rootEl) rootEl.querySelectorAll('.wd-sb-claiminput, .wd-sb-contentinput').forEach(autoGrow)
        updateReviseBtn()
      }, 0)
      return editor
    }

    function autoGrow(ta) {
      ta.style.height = 'auto'
      ta.style.height = Math.min(120, Math.max(34, ta.scrollHeight + 2)) + 'px'
    }

    function updateReviseBtn() {
      const ok = !!(S.transient.sel && S.transient.sel.chapterId === S.ui.selectedChapterId) && !(S.transient.preview && S.transient.preview.streaming) && !(S.transient.run && S.transient.run.running)
      for (const btn of document.querySelectorAll('.wd-revise-btn')) {
        btn.disabled = !ok
        btn.style.display = ok ? '' : 'none'
        const lbl = btn.querySelector('.wd-btn-label')
        if (lbl) lbl.textContent = `${btn.dataset.label || '修订选中'}${ok ? `（${S.transient.sel.text.length} 字）` : ''}`
      }
    }

    async function checkIssuesDialog() {
      try {
        const r = await api(`/projects/${S.data.project.id}/citations/check`)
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
      if (!S.transient.run) return null
      return h('div', { class: 'wd-runbar' },
        ic('spark', 14),
        h('span', { class: 'grow' }, `正在生成全文初稿：第 ${S.transient.run.index}/${S.transient.run.total} 节「${S.transient.run.title || ''}」…（已有内容的章节会跳过，不会覆盖）`),
        h('button', { class: 'wd-btn wd-btn-sm', onClick: stopGeneration }, ic('stop', 11), '停止'),
      )
    }
