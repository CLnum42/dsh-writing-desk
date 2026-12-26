    function renderNoteDetail(backLabel = '列表', headHost = null, onBack = null) {
      const st = S.transient.libDetailState
      const backFn = typeof onBack === 'function' ? onBack : closeLibDetail
      const note = st.id ? S.data.notes.find(n => n.id === st.id) : null
      const archived = !!(S.data.project && S.data.project.archivedAt)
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
      titleInput.value = st.title; if (archived) titleInput.readOnly = true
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
      const tagsInput = h('input', { class: 'wd-input wd-chip-input wd-note-tags-input', placeholder: '＋ 标签', title: archived ? '项目已归档，当前为只读' : '添加标签：输入后回车或逗号确认；退格删除最后一个', disabled: archived, 'aria-label': '添加标签', 'data-focus-key': 'lib-detail-tags' })
      // 标签行折叠：折叠态最多 3 枚 chip + 「+N」；编辑态才露出输入框（S.transient.noteTagEditing 记当前在编辑哪条笔记）
      const tagKey = () => st.id || '__new__'
      const isTagEditing = () => S.transient.noteTagEditing === tagKey()
      const tagRow = h('div', { class: 'wd-note-tagrow' }, h('div', { class: 'wd-note-tag-edit' }, chipsHost, tagsInput))
      const tagToggleLabel = h('span', null, '添加标签')
      const tagToggle = h('button', {
        class: 'wd-note-tag-toggle',
        type: 'button',
        disabled: archived,
        'aria-label': '添加 / 编辑标签',
        'aria-expanded': 'false',
        onClick: () => {
          if (archived) return
          if (isTagEditing()) { commitTagInput(); S.transient.noteTagEditing = ''; paintChips(); return }
          S.transient.noteTagEditing = tagKey()
          paintChips()
          try { tagsInput.focus() } catch { /* ignore */ }
        },
      }, ic('plus', 12), tagToggleLabel)

      const contentArea = richAvail ? null : h('textarea', { class: 'wd-textarea wd-lib-detail-text', placeholder: '开始写…（摘录、转述或评论）', 'data-focus-key': 'lib-detail-content' })
      if (contentArea) { contentArea.value = st.content; contentArea.readOnly = archived }
      const sourceHint = h('div', { class: 'wd-form-hint' })
      sourceHint.textContent = noteSourceHint(note) || (note && note.fromAnnotationId ? '由 Zotero 批注提炼，原文已作引文。' : '')
      const warn = h('div', { class: 'wd-err-text' })
      if (isNoteTruncated(note)) {
        warn.textContent = '导入时内容可能被截断；可「在 Zotero 中打开」看原文或重新导入。'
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
          stateHint.textContent = st.saving ? '正在保存…' : st.dirty ? '正在输入…' : st.savedAt ? ('已自动保存 ' + fmtTime(st.savedAt)) : st.isNew ? '尚未保存' : ''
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
        if (archived) return
        st.templateUntouched = false
        st.title = titleInput.value
        if (contentArea) { st.content = contentArea.value; st.doc = markdownToRichDoc(st.content) }
        if (!st.dirty) st.dirty = true
        if (!st.conflict && st.error) st.error = ''
        paintState()
        scheduleAutoSave()
      }

      const paintChips = () => {
        chipsHost.innerHTML = ''
        const tags = getTags()
        const editing = !archived && isTagEditing()
        const shown = editing ? tags : tags.slice(0, 3)
        for (const t of shown) {
          chipsHost.appendChild(h('span', { class: 'wd-note-tagchip' },
            h('span', null, '#' + t),
            archived ? null : h('button', {
              type: 'button',
              class: 'wd-note-tagchip-x',
              title: `移除标签 #${t}`,
              'aria-label': `移除标签 ${t}`,
              onClick: () => {
                setTags(getTags().filter(x => x !== t))
                st.dirty = true
                if (!st.conflict && st.error) st.error = ''
                paintChips()
                paintState()
                scheduleAutoSave()
              },
            }, '×'),
          ))
        }
        if (!editing && tags.length > shown.length) {
          if (archived) chipsHost.appendChild(h('span', { class: 'wd-note-tagchip wd-note-tagmore', title: `还有 ${tags.length - shown.length} 个标签` }, `+${tags.length - shown.length}`))
          else chipsHost.appendChild(h('button', {
            type: 'button',
            class: 'wd-note-tagchip wd-note-tagmore',
            title: `还有 ${tags.length - shown.length} 个标签，点击展开编辑`,
            onClick: () => {
              S.transient.noteTagEditing = tagKey()
              paintChips()
              try { tagsInput.focus() } catch { /* ignore */ }
            },
          }, `+${tags.length - shown.length}`))
        }
        tagRow.classList.toggle('is-editing', editing)
        tagRow.classList.toggle('is-empty', !tags.length && !editing)
        tagsInput.style.display = editing ? '' : 'none'
        tagToggle.classList.toggle('on', editing)
        tagToggle.setAttribute('aria-expanded', String(editing))
        tagToggle.title = editing ? '收起标签编辑' : '添加 / 编辑标签'
        tagToggleLabel.textContent = editing ? '完成' : (tags.length ? '标签' : '添加标签')
      }
      const commitTagInput = () => {
        if (archived) return
        const parts = tagsInput.value.split(/[,，]/).map(x => x.trim()).filter(Boolean)
        if (!parts.length) return
        const cur = getTags()
        const next = [...cur]
        for (const p of parts) if (!next.includes(p)) next.push(p)
        tagsInput.value = ''
        if (next.length !== cur.length) {
          setTags(next)
          st.dirty = true
          if (!st.conflict && st.error) st.error = ''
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
        }
        paintState()
        // 顶栏保存圆点 / 时间与步骤计数跟随笔记保存刷新（此前只刷新页内那个时间，顶栏停在旧值）
        try { S.transient.lastSavedAt = new Date().toISOString(); if (S.transient.saveState !== 'saving') S.transient.saveState = 'saved'; if (typeof updateSaveIndicator === 'function') updateSaveIndicator(); if (typeof refreshFlowNavBadges === 'function') refreshFlowNavBadges() } catch { /* ignore */ }
        // 保存期间又有输入（st.dirty 仍为 true）：立刻再排一次自动保存，不把尾部输入漏在防抖之外
        if (st.dirty) scheduleAutoSave()
        // 只刷新左侧清单与左栏计数，不重建正在编辑的详情区（保住焦点与 ProseMirror 实例）
        if (S.transient.libListRefresh) { try { S.transient.libListRefresh() } catch { /* ignore */ } }
        if (S.transient.libNavRefresh) { try { S.transient.libNavRefresh() } catch { /* ignore */ } }
        return true
      }

      const onKey = e => {
        if (e.isComposing) return   // 组合态 Esc 是取消候选词，不当成「返回 / 关闭详情」
        const mod = e.metaKey || e.ctrlKey
        const key = String(e.key || '').toLowerCase()
        if (mod && !e.altKey && !e.shiftKey && key === 's') {
          e.preventDefault()
          e.stopPropagation()
          saveNow()
        } else if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          backFn()
        }
      }
      titleInput.addEventListener('input', () => { autosizeTitle(); markDirty() })
      titleInput.addEventListener('keydown', e => {
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); titleInput.blur(); return }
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
        if (!e.isComposing && (e.key === 'Enter' || e.key === ',' || e.key === '，')) { e.preventDefault(); commitTagInput(); return }
        if (e.key === 'Backspace' && !tagsInput.value) {
          const cur = getTags()
          if (cur.length) {
            setTags(cur.slice(0, -1))
            st.dirty = true
            if (!st.conflict && st.error) st.error = ''
            paintChips()
            paintState()
            scheduleAutoSave()
            return
          }
        }
        onKey(e)
      })
      tagsInput.addEventListener('blur', () => {
        commitTagInput(); if (st.dirty && !st.saving) saveNow()
        setTimeout(() => {
          if (!isTagEditing()) return
          if (tagsInput.value.trim()) return
          const ae = typeof document !== 'undefined' && document ? document.activeElement : null
          if (ae && tagRow.contains(ae)) return
          S.transient.noteTagEditing = ''
          paintChips()
        }, 0)
      })

      st._postCreateBtns = []
      // 页脚只放「处理这条笔记」的高频动作：标为已整理 / 挂章节 / 插入正文；删除、打开来源、AI 摘要移到头部与正文上方
      const inboxBtn = h('button', {
        class: 'wd-btn wd-btn-sm' + (inInbox() ? ' wd-btn-primary' : ''),
        disabled: archived,
        title: archived ? '项目已归档，当前为只读；取消归档后才能修改整理状态' : '标为已整理；再点移回收件箱',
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
        disabled: archived,
        title: archived ? '项目已归档，当前为只读；取消归档后才能修改章节关联' : (chapterTitles.length ? `已挂在：${chapterTitles.join('、')}。点击勾选 / 取消（不改正文）` : '选择要挂的章节（不改正文）'),
        'aria-haspopup': 'menu',
        onClick: e => { if (!st.id) return; openMenu(e.currentTarget, noteChapterMenuItems(st.id), 'right') },
      }, ic(chapterTitles.length ? 'link' : 'plus', 13), chapterTitles.length ? `已挂 ${chapterTitles.length} 节 ▾` : '挂到章节…')
      if (!st.id) chapterBtn.style.display = 'none'
      const insertBtn = st.id && !inOrganizeView() ? h('button', {
        class: 'wd-btn wd-btn-sm',
        title: '把笔记全文插入当前章节（光标处或末尾）',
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
            ? '发布为 Zotero 子笔记；本地修改需再次点此更新'
             : pubStale ? '更新已发布的 Zotero 子笔记' : '内容与已发布的 Zotero 子笔记一致（' + (pub.at || '').slice(0, 16).replace('T', ' ') + '）',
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
        title: 'AI 建议更适合挂到的章节（确认后才改关联）',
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
        title: '更多笔记操作', 'aria-label': '更多操作', 'aria-haspopup': 'menu',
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
      if (archived && overflow.length) { footMoreBtn.disabled = true; footMoreBtn.title = '项目已归档，当前为只读；取消归档后才能插入、挂接或发布笔记' }
      const detailExtBtn = st.id && note ? h('button', {
        class: 'wd-btn wd-btn-sm wd-note-foot-ext', type: 'button',
        disabled: archived,
        dataset: { noteFootExt: zoteroSourced ? 'zotero' : 'default' },
        title: archived ? '项目已归档，当前为只读；取消归档后才能用默认应用打开' : (zoteroSourced ? '在 Zotero 中打开这条笔记' : '用系统默认应用打开（在大视窗阅读 / 编辑这条笔记）'),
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
      const richTools = richAvail ? buildRichNoteToolbar(st, { readOnly: archived }) : null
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
            readOnly: archived,
            onChange: nextDoc => {
              st.doc = nextDoc
              st.content = richDocToMarkdown(nextDoc)
              markDirty()
              if (richTools) richTools.paint()
            },
            onSelectionChange: () => { if (richTools) richTools.paint() },
            onSave: () => { saveNow() },
            onEscape: () => { backFn() },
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
            ta.readOnly = archived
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
      const provTip = noteSourceHint(note) || (note && note.fromAnnotationId ? '由 Zotero 批注提炼，原文已作引文。' : '')
      const kpItems = note ? noteAiKeypoints(note) : []
      const kpStale = note ? noteAiKeypointsStale(note) : false
      const kpBusy = typeof S.transient.noteKeypointsBusy !== 'undefined' && S.transient.noteKeypointsBusy === st.id
      const canAiKeypoints = !!(st.id && note && (plainLen >= 120 || kpItems.length))
      const runSummary = async () => {
        if (archived) return toast('项目已归档，当前为只读；取消归档后才能使用 AI', 'warn')
        if (await flushLibDetailNote()) generateNoteSummary(st.id)
      }
      const runKeypoints = async () => {
        if (archived) return toast('项目已归档，当前为只读；取消归档后才能使用 AI', 'warn')
        if (kpBusy) return
        if (await flushLibDetailNote()) generateNoteKeypoints(st.id)
      }
      const aiWriteBtn = buildNoteAiWriteButton(st, archived, () => flushLibDetailNote())
      // 旧「✦ AI ▾」摘要 / 要点菜单保留到 P2 并入
      const aiMenuBtn = noteAiMenuButton({
        canSummary: canAiSummary,
        canKeypoints: canAiKeypoints,
        hasSummary: !!aiText,
        kpCount: kpItems.length,
        aiBusy, kpBusy, aiStale, kpStale,
        onSummary: runSummary,
        onKeypoints: runKeypoints,
      })
      if (archived && aiMenuBtn) { aiMenuBtn.disabled = true; aiMenuBtn.title = '项目已归档，取消归档后才能使用 AI' }
      // 摘要与要点合成一条单行信息条（点开才展开全文），无任何内容时不占位
      const aiStrip = buildNoteAIStrip({
        aiText, aiStale, aiBusy,
        kpItems, kpStale, kpBusy,
        kpTime: note && note.aiKeypoints ? note.aiKeypoints.generatedAt : '',
        kpModel: note && note.aiKeypoints ? note.aiKeypoints.model : '',
        onSummary: runSummary,
        onKeypoints: runKeypoints,
      })
      const moreBtn = st.id ? h('button', {
        class: 'wd-iconbtn wd-note-more-btn',
        type: 'button',
        title: '更多：修订历史 / 删除' + (note && note.updatedAt ? ' · 更新于 ' + fmtTime(note.updatedAt) : ''),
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
          items.push({ divider: true }, { label: '删除这条笔记', icon: 'trash', disabled: archived, onClick: deleteNoteFromDetail })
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
      const askBtn = st.id ? materialAskButton('note', st.id, '就这条问助手：打开助手并把这条笔记放进「仅这一轮」') : null
      const headNodes = [
        h('div', { class: 'wd-note-headmeta' },
          provPill,
          note && note.edited ? h('span', { class: 'wd-note-flag is-warn', title: '手动修改过；再次导入时不会覆盖' }, '已修改') : null,
          isNoteTruncated(note) ? h('span', { class: 'wd-note-flag is-err', title: '导入时只拿到一小段内容，可能被截断' }, '内容异常') : null,
        ),
        headRefsHost,
        askBtn,
        aiWriteBtn,
        aiMenuBtn,
        moreBtn,
      ]
      // 合并两层头部：有外层面板头的宿主时，把来源胶囊 / AI / ⋯ 挂进那一行（返回已并入外层栏头标题）；没有宿主时退回旧的内层头部
      if (headHost) appendChildren(headHost, headNodes)
      const headRow = headHost ? null : h('div', { class: 'wd-lib-detail-head wd-note-head' },
        renderPaneTitleBack(backLabel, () => backFn()),
        ...headNodes,
        h('button', { class: 'wd-iconbtn wd-note-close-btn', title: '关闭（Esc）', 'aria-label': '关闭笔记', onClick: () => backFn() }, ic('close', 14)),
      )
      const detailEl = h('div', { class: 'wd-lib-detail wd-note-detail', 'data-detail-kind': 'note', 'data-mode': 'edit' },
        headRow,
        h('div', { class: 'wd-lib-detail-body col wd-note-body' },
          isImageNote(note) ? h('div', { class: 'wd-note-imagerow' }, buildNoteImage(note, 'wd-note-image-edit')) : null,
          h('div', { class: 'wd-note-titlerow' },
            h('div', { class: 'wd-note-titlewrap' }, titleInput),
            tagToggle,
          ),
          tagRow,
          st.isNew && st.templateUntouched
            ? h('div', { class: 'wd-note-draft-hint', dataset: { noteDraftHint: '1' } }, ic('info', 12),
              h('span', null, `${(noteTemplateOf(st.templateKey) || { label: '模板' }).label}已填入，尚未保存；写点内容就会自动保存，直接离开会丢弃这份草稿。`))
            : null,
          noteAiChatSourceBlock(note),
          note && note.fromAnnotationId ? h('div', { class: 'wd-note-origin', title: provTip }, ic('comment', 12), '由 Zotero 批注提炼，原文已作引文。') : null,
          aiStrip,
          shotsHost,
          h('div', { class: 'wd-note-editorwrap' + (richAvail ? '' : ' is-plain') },
            isImageNote(note) ? h('label', { class: 'wd-note-fieldlabel' }, '说明（Markdown，可留空）') : null,
            richAvail ? richBox : contentArea),
          !richAvail && noteLooksHtml(st.content) ? h('div', { class: 'wd-form-hint' }, '旧版导入的 Zotero HTML 原文；重新导入一次会转为轻 Markdown。') : null,
          warn,
        ),
        h('div', { class: 'wd-lib-detail-foot wd-note-foot' }, footer),
      )
      if (wantMedia) hookNoteZoteroMedia(st, note, shotsHost, headRefsHost)
      return detailEl
    }
    /* —— 批注：转为笔记 —— */
async function convertAnnotationToNote(annoId) {
      if (!S.data.project || !annoId) return false
      const existing = promotedNoteOfAnnotation(annoId)
      if (existing) return openLibDetail('note', existing.id)
      // 批注笔记化后批注不再各是一条笔记：按 annotationId 从所属文献的批注笔记里取这条批注卡
      const full = annoCardById(annoId)
      if (!full) { toast('找不到这条批注', 'warn'); return false }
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
            fromAnnotationId: annoId,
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
          S.ui.noteKindScope = 'mine'   // 新提炼的是「我的笔记」，左栏类型跟着切过去，清单里才看得到它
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
