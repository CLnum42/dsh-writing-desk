    function renderNoteDetail(backLabel = '列表') {
      const st = S.transient.libDetailState
      const note = st.id ? S.data.notes.find(n => n.id === st.id) : null
      const richAvail = richEditorAvailable()
      if (!st.doc) st.doc = legacyContentToRichDoc(st.content)
      const zoteroSourced = note && note.source && (note.source.kind === 'zotero-annotation' || note.source.kind === 'zotero-note')
      // P9：Zotero 来源（带截图 / 引文 / Referred in）需要在正文内原位画出截图与回链；宿主提前创建，编辑器挂载与数据到达都会用
      const wantMedia = !!note && !isImageNote(note) && noteHasZoteroMedia(note, st.content || note.content || '')
      // 同步命中预取缓存：交给下方编辑器挂载时直接 setNoteZotero（首帧即显示截图）
      if (wantMedia) {
        prefetchNoteZoteroMedia(note, { high: true })
        if (!st._zmedia) { const cachedMedia = noteZoteroMediaCached(note); if (cachedMedia) st._zmedia = cachedMedia }
      }
      const plainLen = note ? notePlainText(noteText(note)).length : 0
      const canAiSummary = !!(st.id && note && (plainLen >= 240 || noteAiSummaryText(note)))
      const curNote = () => (S.data.notes || []).find(n => n.id === st.id) || note
      const inInbox = () => (st.id ? noteInInbox(curNote()) : true)

      // 标题：常驻输入框；占位提示引导写观点，而不是主题词
      // 标题：1 行起、自动增高的无边框文本域；长标题（Zotero 笔记常见）能完整换行显示，不截断
      const titleInput = h('textarea', {
        class: 'wd-input wd-note-title-input',
        rows: '1',
        placeholder: '用一句自己的话概括这条笔记（观点 / 结论）',
        'aria-label': '笔记标题',
        'data-focus-key': 'lib-detail-title',
      })
      titleInput.value = st.title
      const autosizeTitle = () => {
        try {
          titleInput.style.height = 'auto'
          const sh = titleInput.scrollHeight
          if (sh) titleInput.style.height = Math.min(sh, 132) + 'px'
        } catch { /* ignore */ }
      }

      // 标签：chip 编辑（已有标签点 × 移除；输入框回车或逗号确认添加）
      const getTags = () => st.tags.split(/[,，]/).map(x => x.trim()).filter(Boolean)
      const setTags = tags => { st.tags = tags.join(', ') }
      const chipsHost = h('div', { class: 'wd-note-tagchips' })
      const tagsInput = h('input', { class: 'wd-input wd-chip-input wd-note-tags-input', placeholder: '＋ 标签', title: '添加标签：输入后回车或逗号确认；退格删除最后一个', 'aria-label': '添加标签', 'data-focus-key': 'lib-detail-tags' })

      const contentArea = richAvail ? null : h('textarea', { class: 'wd-textarea wd-lib-detail-text', placeholder: '开始写…（摘录原文、写下自己的转述和评论都可以）', 'data-focus-key': 'lib-detail-content' })
      if (contentArea) contentArea.value = st.content
      const sourceHint = h('div', { class: 'wd-form-hint' })
      sourceHint.textContent = noteSourceHint(note) || (note && note.fromAnnotationId ? '这条笔记由一条 Zotero 批注提炼而来：原文已作为引文带入，下面由你写下自己的判断。' : '')
      const warn = h('div', { class: 'wd-err-text' })
      if (isNoteTruncated(note)) {
        warn.textContent = '这条笔记在导入时只拿到一小段内容（可能被截断），内容不完整。可点击「在 Zotero 中打开」查看原文，或重新导入。'
      }
      const stateHint = h('span', { class: 'wd-form-hint wd-note-savehint' })
      const inboxLabel = h('span', null, inInbox() ? '标为已整理' : '移回收件箱')
      const conflictBtn = h('button', { class: 'wd-btn wd-btn-sm', title: '放弃我的未保存修改，重新载入服务端的最新版本', onClick: () => reloadLibDetailNoteFromServer() }, '载入最新版本')
      if (!st.conflict) conflictBtn.style.display = 'none'
      let saveTimer = null
      let inboxBtnRef = null

      const paintState = () => {
        if (st.error) { stateHint.className = 'wd-err-text wd-note-savehint'; stateHint.textContent = st.error }
        else {
          stateHint.className = 'wd-form-hint wd-note-savehint'
          stateHint.textContent = st.saving ? '正在保存…' : st.dirty ? '正在输入…' : st.savedAt ? ('已自动保存 ' + fmtTime(st.savedAt)) : ''
        }
        conflictBtn.style.display = st.conflict ? '' : 'none'
        inboxLabel.textContent = inInbox() ? '标为已整理' : '移回收件箱'
        if (inboxBtnRef) inboxBtnRef.classList.toggle('wd-btn-primary', inInbox())
      }

      const scheduleAutoSave = () => {
        if (saveTimer) clearTimeout(saveTimer)
        saveTimer = setTimeout(() => { saveTimer = null; saveNow() }, 550)
      }

      const markDirty = () => {
        st.templateUntouched = false
        st.title = titleInput.value
        if (contentArea) { st.content = contentArea.value; st.doc = markdownToRichDoc(st.content) }
        if (!st.dirty || st.error) {
          st.dirty = true
          st.error = ''
          if (st.conflict) st.conflict = false
        }
        paintState()
        scheduleAutoSave()
      }

      const paintChips = () => {
        chipsHost.innerHTML = ''
        const tags = getTags()
        for (const t of tags) {
          chipsHost.appendChild(h('span', { class: 'wd-note-tagchip' },
            h('span', null, '#' + t),
            h('button', {
              type: 'button',
              class: 'wd-note-tagchip-x',
              title: `移除标签 #${t}`,
              'aria-label': `移除标签 ${t}`,
              onClick: () => {
                setTags(getTags().filter(x => x !== t))
                st.dirty = true
                if (st.error) st.error = ''
                paintChips()
                paintState()
                scheduleAutoSave()
              },
            }, '×'),
          ))
        }
      }
      const commitTagInput = () => {
        const parts = tagsInput.value.split(/[,，]/).map(x => x.trim()).filter(Boolean)
        if (!parts.length) return
        const cur = getTags()
        const next = [...cur]
        for (const p of parts) if (!next.includes(p)) next.push(p)
        tagsInput.value = ''
        if (next.length !== cur.length) {
          setTags(next)
          st.dirty = true
          if (st.error) st.error = ''
          paintChips()
          paintState()
          scheduleAutoSave()
        }
      }

      const saveNow = async () => {
        if (saveTimer) { clearTimeout(saveTimer); saveTimer = null }
        if (st._richEditor) {
          st.doc = st._richEditor.getDoc()
          st.content = richDocToMarkdown(st.doc)
        }
        if (!st.dirty && !st.isNew) return true
        if (libDetailNoteIsBlank(st)) { paintState(); return true }
        const ok = await saveLibDetailNote({ silent: true })
        if (!ok) { paintState(); return false }
        if (S.transient.libDetailState === st) {
          st.savedAt = new Date().toISOString()
          const saved = (S.data.notes || []).find(n => n.id === st.id)
          if (saved && saved.updatedAt) st.baseUpdatedAt = saved.updatedAt
        }
        paintState()
        // 只刷新左侧清单与左栏计数，不重建正在编辑的详情区（保住焦点与 ProseMirror 实例）
        if (S.transient.libListRefresh) { try { S.transient.libListRefresh() } catch { /* ignore */ } }
        if (S.transient.libNavRefresh) { try { S.transient.libNavRefresh() } catch { /* ignore */ } }
        return true
      }

      const onKey = e => {
        const mod = e.metaKey || e.ctrlKey
        const key = String(e.key || '').toLowerCase()
        if (mod && !e.altKey && !e.shiftKey && key === 's') {
          e.preventDefault()
          e.stopPropagation()
          saveNow()
        } else if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          closeLibDetail()
        }
      }
      titleInput.addEventListener('input', () => { autosizeTitle(); markDirty() })
      titleInput.addEventListener('keydown', e => {
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); titleInput.blur(); return }
        onKey(e)
      })
      setTimeout(autosizeTitle, 0)
      titleInput.addEventListener('blur', () => { if (st.dirty && !st.saving) saveNow() })
      if (contentArea) {
        contentArea.addEventListener('input', markDirty)
        contentArea.addEventListener('keydown', onKey)
        contentArea.addEventListener('blur', () => { if (st.dirty && !st.saving) saveNow() })
      }
      tagsInput.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ',' || e.key === '，') { e.preventDefault(); commitTagInput(); return }
        if (e.key === 'Backspace' && !tagsInput.value) {
          const cur = getTags()
          if (cur.length) {
            setTags(cur.slice(0, -1))
            st.dirty = true
            if (st.error) st.error = ''
            paintChips()
            paintState()
            scheduleAutoSave()
            return
          }
        }
        onKey(e)
      })
      tagsInput.addEventListener('blur', () => { commitTagInput(); if (st.dirty && !st.saving) saveNow() })

      st._postCreateBtns = []
      // 页脚只放「处理这条笔记」的高频动作：标为已整理 / 挂章节 / 插入正文；删除、打开来源、AI 摘要移到头部与正文上方
      const inboxBtn = h('button', {
        class: 'wd-btn wd-btn-sm' + (inInbox() ? ' wd-btn-primary' : ''),
        title: '整理状态：标为已整理表示这条笔记你已经加工过（与是否挂章节无关）；再点可移回收件箱',
        onClick: async () => {
          if (!st.id) return
          const ok = await saveNow()
          if (!ok) return
          try {
            const wasInbox = inInbox()
            await setNoteProcessed(st.id, wasInbox)
            toast(wasInbox ? '已标为已整理' : '已移回收件箱')
            refreshRegion('lib')
          } catch (e) { toast('更新整理状态失败：' + (e && e.message ? e.message : e), 'err') }
        },
      }, ic('check', 13), inboxLabel)
      if (!st.id) inboxBtn.style.display = 'none'
      inboxBtnRef = inboxBtn
      const chapterTitles = linkedChapterTitles(st.id)
      const chapterBtn = h('button', {
        class: 'wd-btn wd-btn-sm',
        title: chapterTitles.length ? `已挂在：${chapterTitles.join('、')}。点击勾选 / 取消要挂的章节（不写入正文）` : '选择要挂的章节（不写入正文）',
        'aria-haspopup': 'menu',
        onClick: e => { if (!st.id) return; openMenu(e.currentTarget, noteChapterMenuItems(st.id), 'right') },
      }, ic(chapterTitles.length ? 'link' : 'plus', 13), chapterTitles.length ? `已挂 ${chapterTitles.length} 章 ▾` : '挂到章节…')
      if (!st.id) chapterBtn.style.display = 'none'
      const insertBtn = st.id && !inOrganizeView() ? h('button', {
        class: 'wd-btn wd-btn-sm',
        title: '把整条笔记文字插入当前章节正文的光标处（光标不在正文时插到末尾）',
        onClick: () => insertNoteExcerpt(note || st, undefined),
      }, ic('note', 13), '插入笔记全文') : null
      // P2 发布为 Zotero 子笔记：只对 Zotero 来源笔记开放，显式点击才写回；更新后按钮变为「已发布」
      const canPublish = !!(st.id && note && note.source && note.source.itemKey && ['zotero-annotation', 'zotero-note', 'zotero'].includes(note.source.kind))
      let publishBtn = null
      let pubLinkBtn = null
      if (canPublish) {
        const pub = note.zoteroPublished && note.zoteroPublished.noteKey ? note.zoteroPublished : null
        const pubStale = !!(pub && note.updatedAt && Date.parse(note.updatedAt) > Date.parse(pub.at))
        const pubLabel = !pub ? '发布到 Zotero' : pubStale ? '更新 Zotero 子笔记' : '已发布到 Zotero'
        publishBtn = h('button', {
          class: 'wd-btn wd-btn-sm', type: 'button',
          disabled: !!pub && !pubStale,
          title: !pub
            ? '把这条笔记显式发布为 Zotero 子笔记（挂在来源条目下）；发布后本地修改不会自动回写，需再次点此更新'
            : pubStale ? '把最新修改更新到已发布的 Zotero 子笔记（同一个子笔记，不重复新建）' : '内容与已发布的 Zotero 子笔记一致（' + (pub.at || '').slice(0, 16).replace('T', ' ') + '）',
          onClick: async () => {
            if (!publishBtn || publishBtn.disabled) return
            const ok = await saveNow()
            if (!ok) return
            publishBtn.disabled = true
            try {
              const r = await publishNoteToZoteroRequest(S.data.project.id, st.id)
              if (r && r.note && r.note.zoteroPublished) {
                updateNoteSummary(st.id, { zoteroPublished: r.note.zoteroPublished })
                try { S.cache.noteFull = S.cache.noteFull || {}; if (S.cache.noteFull[st.id]) S.cache.noteFull[st.id].zoteroPublished = r.note.zoteroPublished } catch { /* ignore */ }
              }
              if (r && r.same) toast('没有新改动，Zotero 子笔记已是最新')
              else if (r && r.recreated) toast('原 Zotero 子笔记已不存在，已重新发布')
              else toast(r && r.mode === 'update' ? '已更新 Zotero 子笔记' : '已发布为 Zotero 子笔记')
              refreshRegion('lib')
            } catch (e) { toast('发布失败：' + (e && e.message ? e.message : e), 'err'); publishBtn.disabled = false }
          },
        }, ic('note', 13), pubLabel)
        if (pub) {
          pubLinkBtn = h('button', {
            class: 'wd-iconbtn', type: 'button',
            title: '在 Zotero 中打开已发布的子笔记',
            'aria-label': '在 Zotero 中打开已发布的子笔记',
            onClick: () => openExternal('url', 'zotero://select/library/items/' + encodeURIComponent(pub.noteKey)),
          }, ic('external', 13))
        }
      }
      const linkSuggestBtn = st.id && !inOrganizeView() ? h('button', {
        class: 'wd-btn wd-btn-sm wd-note-link-suggest',
        type: 'button', dataset: { aiAction: 'note-link' },
        title: 'AI 根据这条笔记的内容与大纲，建议更适合挂到的章节（只提出候选；确认后只改关联，不改正文；应用前自动保存快照）',
        onClick: async () => {
          if (linkSuggestBtn && linkSuggestBtn.disabled) return
          linkSuggestBtn.disabled = true
          try {
            const ok = await saveNow()
            if (!ok) return
            runNoteLinkSuggest(st.id)
          } finally { if (linkSuggestBtn) linkSuggestBtn.disabled = false }
        },
      }, ic('spark', 13), '建议挂到…') : null
      // A5：页脚只留「1 主（整理状态）+ 1 次（挂章节）+ ⋯」；其余动作收进更多菜单。
      // 被收起的按钮仍留在 DOM 里（隐藏），状态更新、既有引用与测试都不受影响。
      const overflow = [insertBtn, linkSuggestBtn, publishBtn, pubLinkBtn].filter(Boolean)
      const footMoreBtn = h('button', {
        class: 'wd-iconbtn wd-note-foot-more', type: 'button',
        title: '更多操作（插入笔记全文 / AI 建议挂到 / 发布到 Zotero）', 'aria-label': '更多操作', 'aria-haspopup': 'menu',
        onClick: e => {
          const items = []
          if (insertBtn) items.push({ label: insertBtn.textContent, icon: 'note', onClick: () => insertBtn.click() })
          if (linkSuggestBtn) items.push({ label: linkSuggestBtn.textContent, icon: 'spark', disabled: !!linkSuggestBtn.disabled, onClick: () => linkSuggestBtn.click() })
          if (publishBtn) items.push({ label: publishBtn.textContent, icon: 'note', disabled: !!publishBtn.disabled, onClick: () => publishBtn.click() })
          if (pubLinkBtn) items.push({ label: '在 Zotero 中打开已发布的子笔记', icon: 'external', onClick: () => pubLinkBtn.click() })
          if (!items.length) items.push({ label: '没有更多操作', disabled: true })
          openMenu(e.currentTarget, items, 'right')
        },
      }, ic('more', 15))
      if (!overflow.length) footMoreBtn.style.display = 'none'
      const detailExtBtn = st.id && note ? h('button', {
        class: 'wd-btn wd-btn-sm wd-note-foot-ext', type: 'button',
        dataset: { noteFootExt: zoteroSourced ? 'zotero' : 'default' },
        title: zoteroSourced ? '在 Zotero 中打开这条笔记' : '用系统默认应用打开（在大视窗阅读 / 编辑这条笔记）',
        onClick: async () => {
          const ok = await flushLibDetailNote()
          if (!ok) return
          openExternal('note', st.id, zoteroSourced ? undefined : { defaultApp: true })
        },
      }, ic('external', 12), zoteroSourced ? '在 Zotero 中打开' : '默认应用打开') : null
      const footer = [
        inboxBtn,
        chapterBtn,
        h('span', { class: 'grow' }),
        conflictBtn,
        stateHint,
        detailExtBtn,
        footMoreBtn,
        h('span', { class: 'wd-note-foot-overflow', style: { display: 'none' } }, ...overflow),
      ]
      st._postCreateBtns = footer.filter(b => b && (b.textContent === '标为已整理' || b.textContent === '移回收件箱' || /挂到章节|已挂/.test(b.textContent || '')))

      const editorMount = richAvail ? h('div', { class: 'wd-rich-editor wd-lib-detail-editor' }) : null
      const richTools = richAvail ? buildRichNoteToolbar(st, {}) : null
      const richBox = richAvail ? h('div', { class: 'wd-rich-box wd-note-richbox' }, richTools.el, editorMount) : null
      if (richTools) richTools.paint()

      // DOM 插入后再挂载 ProseMirror；自动保存只刷新左栏 / 清单，不会重建详情区。
      if (richAvail) {
        setTimeout(() => {
          if (!rootEl || !rootEl.contains(editorMount) || S.transient.libDetailState !== st) return
          if (st._richEditor) { releaseRichEditorHandle(st._richEditor); st._richEditor = null }
          const handle = mountRichEditor(editorMount, {
            doc: st.doc,
            placeholder: '在这里写笔记…',
            onChange: nextDoc => {
              st.doc = nextDoc
              st.content = richDocToMarkdown(nextDoc)
              markDirty()
              if (richTools) richTools.paint()
            },
            onSelectionChange: () => { if (richTools) richTools.paint() },
            onSave: () => { saveNow() },
            onEscape: () => { closeLibDetail() },
            // P9：Zotero 笔记内联层——截图原位显示（点开看大图）、行内引文点击直达 Zotero 对应页 / 批注
            noteZotero: wantMedia ? {
              shotUrl: im => zoteroShotUrl(im),
              onOpenShot: idx => { const d = st._zmedia; if (d && d.images) openZoteroShotModal(d.images, idx, curNote()) },
              onOpenCite: url => openExternal('url', url),
            } : undefined,
          })
          if (handle) {
            st._richEditor = handle
            if (richTools) richTools.paint()
            if (wantMedia && st._zmedia) syncNoteZoteroInline(st, note, st._zmedia, shotsHost)
          } else {
            // 极端情况（打包缺失 / 挂载失败）：退回纯文本编辑，保证笔记仍可修改。
            const ta = h('textarea', { class: 'wd-textarea wd-lib-detail-text', placeholder: '开始写…', 'data-focus-key': 'lib-detail-content' })
            ta.value = st.content
            ta.addEventListener('input', () => { st.content = ta.value; st.doc = markdownToRichDoc(ta.value); markDirty() })
            ta.addEventListener('keydown', onKey)
            ta.addEventListener('blur', () => { if (st.dirty && !st.saving) saveNow() })
            editorMount.appendChild(ta)
          }
        }, 0)
      }

      paintChips()
      paintState()

      /* —— P7 右栏信息分层：头部（来源 / 状态 / 溢出菜单）→ 标题 → 标签 → AI 摘要 → 正文（工具条 + 编辑器合一）→ 页脚 —— */
      const aiText = note ? noteAiSummaryText(note) : ''
      const aiStale = note ? noteAiSummaryStale(note) : false
      const aiBusy = S.transient.noteSummaryBusy === st.id
      const provLabel = st.isNew ? '新建笔记'
        : (note && note.fromAnnotationId ? '由批注提炼' : '') || noteSourceLabel(note)
          || (note && note.kind === 'image-note' ? '图片笔记' : note && note.kind === 'zotero-note' ? 'Zotero 笔记' : note && note.kind === 'zotero-annotation' ? 'Zotero 批注' : note && note.kind === 'ai-chat' ? 'AI 对话' : '本地笔记')
      const provIcon = note && note.source && (note.source.kind === 'zotero-note' || note.source.kind === 'zotero-annotation') ? 'book'
        : note && note.source && note.source.kind === 'image-file' ? 'image' : note && note.kind === 'ai-chat' ? 'spark' : note && note.source ? 'file' : 'note'
      const provTip = noteSourceHint(note) || (note && note.fromAnnotationId ? '这条笔记由一条 Zotero 批注提炼而来：原文已作为引文带入，下面由你写下自己的判断。' : '')
      const aiHeaderBtn = canAiSummary && !aiText ? h('button', {
        class: 'wd-iconbtn wd-note-ai-btn',
        type: 'button',
        disabled: aiBusy,
        title: aiBusy ? '正在生成 AI 摘要…' : '用 AI 为这条长笔记生成卡片摘要（只写摘要，不改正文；不会自动批量生成）',
        'aria-label': '生成 AI 摘要',
        onClick: () => generateNoteSummary(st.id),
      }, ic('spark', 14)) : null
      const kpItems = note ? noteAiKeypoints(note) : []
      const kpStale = note ? noteAiKeypointsStale(note) : false
      const kpBusy = typeof S.transient.noteKeypointsBusy !== 'undefined' && S.transient.noteKeypointsBusy === st.id
      const canAiKeypoints = !!(st.id && note && (plainLen >= 120 || kpItems.length))
      const kpHeaderBtn = canAiKeypoints ? h('button', {
        class: 'wd-iconbtn wd-note-keypoints-btn',
        type: 'button',
        disabled: kpBusy,
        title: kpBusy ? '正在提炼 AI 要点…' : 'AI 提炼 3–5 条要点（只写要点，不改正文；不会自动生成）',
        'aria-label': '生成 AI 要点',
        onClick: async () => {
          if (kpBusy) return
          { const ok = await flushLibDetailNote(); if (!ok) return }
          generateNoteKeypoints(st.id)
        },
      }, ic('spark', 14)) : null
      // AI 摘要默认收成一行（标签 + 单行预览），点开才展开全文与刷新；给正文让出高度
      const aiBlock = aiText ? h('details', { class: 'wd-note-aisum' + (aiStale ? ' is-stale' : '') },
        h('summary', { class: 'wd-note-aisum-head', title: '展开 / 收起 AI 摘要' },
          h('span', { class: 'wd-note-aisum-tag', title: '清单卡片主行显示的就是这段 AI 内容摘要（只写摘要，不改正文）' }, ic('spark', 11), 'AI 摘要'),
          aiStale ? h('span', { class: 'wd-note-aisum-stale', title: '生成摘要后正文或标题又改过，可展开后刷新' }, '待更新') : null,
          h('span', { class: 'wd-note-aisum-preview' }, aiText),
        ),
        h('div', { class: 'wd-note-aisum-body' },
          h('div', { class: 'wd-note-aisum-text' }, aiText),
          h('div', { class: 'wd-note-aisum-acts' },
            h('button', {
              class: 'wd-btn wd-btn-sm wd-btn-ghost wd-note-aisum-refresh',
              type: 'button',
              disabled: aiBusy,
              title: '重新生成 AI 摘要（只写摘要，不改正文）',
              onClick: () => generateNoteSummary(st.id),
            }, ic('refresh', 11), aiBusy ? '生成中…' : '刷新'),
          ),
        ),
      ) : null
      const kpBlock = (canAiKeypoints || kpItems.length) ? h('details', { class: 'wd-note-keypoints' + (kpStale ? ' is-stale' : '') },
        h('summary', { class: 'wd-note-keypoints-head', title: '展开 / 收起 AI 要点' },
          h('span', { class: 'wd-note-keypoints-tag', title: 'AI 从正文提炼的 3–5 条要点，保存在独立字段中，不覆盖正文' }, ic('spark', 11), 'AI 要点'),
          kpStale ? h('span', { class: 'wd-note-keypoints-stale', title: '生成要点后正文或标题又改过，可展开后刷新' }, '待更新') : null,
          h('span', { class: 'wd-note-keypoints-preview' }, kpItems.length ? `${kpItems.length} 条 · ${clipNoteText(kpItems[0], 60)}` : '尚未生成'),
        ),
        h('div', { class: 'wd-note-keypoints-body' },
          kpItems.length
            ? h('ol', { class: 'wd-note-keypoints-list' }, kpItems.map(t => h('li', null, t)))
            : h('div', { class: 'wd-form-hint' }, '点击右上角 ✦ 按钮，提炼 3–5 条忠实原文的要点；不会改动正文。'),
          h('div', { class: 'wd-note-keypoints-acts' },
            kpItems.length || canAiKeypoints ? h('button', {
              class: 'wd-btn wd-btn-sm wd-btn-ghost wd-note-keypoints-refresh',
              type: 'button',
              disabled: kpBusy,
              title: '重新提炼 AI 要点（只写要点，不改正文）',
              onClick: () => { generateNoteKeypoints(st.id) },
            }, ic('refresh', 11), kpBusy ? '生成中…' : (kpItems.length ? '刷新要点' : '生成要点')) : null,
            note && note.aiKeypoints && note.aiKeypoints.generatedAt ? h('span', { class: 'wd-note-keypoints-time' }, '生成于 ' + fmtTime(note.aiKeypoints.generatedAt) + (note.aiKeypoints.model ? ' · ' + note.aiKeypoints.model : '')) : null,
          ),
        ),
      ) : null
      const moreBtn = st.id ? h('button', {
        class: 'wd-iconbtn wd-note-more-btn',
        type: 'button',
        title: '更多：修订历史 / 删除这条笔记' + (note && note.updatedAt ? ' · 更新于 ' + fmtTime(note.updatedAt) : ''),
        'aria-label': '更多笔记操作',
        'aria-haspopup': 'menu',
        onClick: e => {
          if (!st.id) return
          const cur = curNote()
          const items = []
          // 打开来源 / 默认应用打开统一走页脚右侧的外部打开按钮（与批注、文献卡片同位置），菜单里不再重复一份
          if (cur && cur.source && cur.source.kind === 'file-block') items.push({ label: '回到原文', icon: 'file', onClick: () => openSourceLocateModal(cur) })
          else if (cur && cur.source && cur.source.kind === 'image-file') items.push({ label: '打开原图', icon: 'external', onClick: () => openExternal('file', cur.source.fileId) })
          items.push({ label: '修订历史…', icon: 'history', onClick: () => openNoteHistoryModal(st.id) })
          items.push({ divider: true }, { label: '删除这条笔记', icon: 'trash', onClick: deleteNoteFromDetail })
          openMenu(e.currentTarget, items, 'right')
        },
      }, ic('more', 15)) : null

      // P8：Zotero 来源胶囊就是「在 Zotero 中打开」的统一入口（书 + 文献名 + ↗）；非 Zotero 来源保持静态胶囊
      const provPill = zoteroSourced && st.id
        ? h('button', {
          type: 'button',
          class: 'wd-zlink wd-note-prov',
          title: '在 Zotero 中打开：' + (provTip || provLabel),
          'aria-label': '在 Zotero 中打开来源：' + provLabel,
          onClick: e => { if (e && e.stopPropagation) e.stopPropagation(); openExternal('note', st.id) },
        }, ic(provIcon, 12), h('span', { class: 'wd-note-prov-t' }, provLabel), ic('external', 10))
        : h('span', { class: 'wd-note-prov', title: provTip }, ic(provIcon, 12), h('span', { class: 'wd-note-prov-t' }, provLabel))
      // 宿主：富文本路径下只用来兜底显示「正文里没有占位符」的残留截图；纯文本退路下放全部截图
      const shotsHost = wantMedia ? h('div', { class: 'wd-note-media-host' }) : null
      // 被引用于回链只在头部放一枚图标按钮（有回链时才渲染），不再占用正文下方的可视面积
      const headRefsHost = wantMedia ? h('div', { class: 'wd-note-headrefs' }) : null

      const detailEl = h('div', { class: 'wd-lib-detail wd-note-detail', 'data-detail-kind': 'note', 'data-mode': 'edit' },
        h('div', { class: 'wd-lib-detail-head wd-note-head' },
          h('button', { class: 'wd-iconbtn wd-lib-detail-back', title: '返回' + backLabel, 'aria-label': '返回' + backLabel, onClick: () => closeLibDetail() }, ic('left', 14)),
          h('div', { class: 'wd-note-headmeta' },
            provPill,
            note && note.edited ? h('span', { class: 'wd-note-flag is-warn', title: '你手动修改过这条笔记；再次导入时不会被覆盖' }, '已修改') : null,
            isNoteTruncated(note) ? h('span', { class: 'wd-note-flag is-err', title: '导入时只拿到一小段内容，可能被截断' }, '内容异常') : null,
          ),
          headRefsHost,
          kpHeaderBtn,
          aiHeaderBtn,
          moreBtn,
          h('button', { class: 'wd-iconbtn wd-note-close-btn', title: '关闭（Esc）', 'aria-label': '关闭笔记', onClick: () => closeLibDetail() }, ic('close', 14)),
        ),
        h('div', { class: 'wd-lib-detail-body col wd-note-body' },
          isImageNote(note) ? h('div', { class: 'wd-note-imagerow' }, buildNoteImage(note, 'wd-note-image-edit')) : null,
          h('div', { class: 'wd-note-titlewrap' }, titleInput),
          h('div', { class: 'wd-note-tagrow' }, h('div', { class: 'wd-note-tag-edit' }, chipsHost, tagsInput)),
          noteAiChatSourceBlock(note),
          note && note.fromAnnotationId ? h('div', { class: 'wd-note-origin', title: provTip }, ic('comment', 12), '这条笔记由一条 Zotero 批注提炼而来：原文已作为引文带入，下面由你写下自己的判断。') : null,
          aiBlock,
          kpBlock,
          shotsHost,
          h('div', { class: 'wd-note-editorwrap' + (richAvail ? '' : ' is-plain') },
            isImageNote(note) ? h('label', { class: 'wd-note-fieldlabel' }, '说明（Markdown，可留空）') : null,
            richAvail ? richBox : contentArea),
          !richAvail && noteLooksHtml(st.content) ? h('div', { class: 'wd-form-hint' }, '这条笔记存的是 Zotero 的 HTML 原文（旧版导入）；重新从 Zotero 导入一次，正文会规范成轻 Markdown。') : null,
          warn,
        ),
        h('div', { class: 'wd-lib-detail-foot wd-note-foot' }, footer),
      )
      if (wantMedia) hookNoteZoteroMedia(st, note, shotsHost, headRefsHost)
      return detailEl
    }

    /* —— 批注：右侧阅读与「转为笔记」 —— */

    /**
     * 把一条 Zotero 批注提炼成笔记：新建一条本地笔记，带入原文引文、来源、页码，
     * 留出「我的判断」空白；并用 fromAnnotationId 记住来源，便于标注「已提炼」。
     */
    async function convertAnnotationToNote(annoId) {
      if (!S.data.project || !annoId) return false
      const existing = promotedNoteOfAnnotation(annoId)
      if (existing) {
        await openLibDetail('note', existing.id)
        return true
      }
      const full = (await ensureNoteFull(annoId)) || (S.data.notes || []).find(n => n.id === annoId)
      if (!full) return false
      const src = full.source || {}
      const work = annoWorkLabel(full)
      const page = annoPageOf(full)
      const quote = noteReadableText(noteText(full)).trim()
      const cite = `${work}${page ? '，p.' + page : ''}`
      const quoteMd = quote
        ? quote.split('\n').map(line => '> ' + line).join('\n')
        : '> （这条批注没有文字内容）'
      const content = `${quoteMd}\n>\n> —— ${cite}\n\n我的判断：\n`
      const title = `批注提炼｜${work}${page ? ' · p.' + page : ''}`
      try {
        const r = await createNoteRequest(S.data.project.id, {
            title,
            content,
            tags: Array.isArray(full.tags) ? full.tags : [],
            fromAnnotationId: full.id,
          })
        const note = r && r.note
        if (!note) throw new Error('服务端没有返回新笔记')
        prependNoteSummary(note)
        S.cache.noteFull = S.cache.noteFull || {}
        S.cache.noteFull[note.id] = note
        resetLibDetail()
        if (!inOrganizeView()) {
          // ① 素材里提炼：停在「笔记」页签并打开新笔记；② 大纲右栏里提炼则留在大纲右栏（不跳回素材清单）
          S.ui.libTab = 'notes'
          S.ui.noteView = 'list'
          S.ui.noteFilter = ''
          S.ui.noteColorFilter = ''
          resetNoteSearch()
        }
        S.ui.libDetail = { kind: 'note', id: note.id }
        syncLibDetailState()
        refreshRegion('lib')
        toast('已转为笔记——在右栏「我的判断」处写下自己的观点')
        return true
      } catch (e) {
        toast('转为笔记失败：' + (e && e.message ? e.message : String(e)), 'err')
        return false
      }
    }
