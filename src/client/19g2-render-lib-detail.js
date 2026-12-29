    function renderNoteDetail(backLabel = tr('lib.library.list'), headHost = null, onBack = null) {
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
        placeholder: tr('lib.detail.summarizeThisNoteOneSentence'),
        'aria-label': tr('lib.detail.noteTitle'),
        'data-focus-key': 'lib-detail-title',
      })
      titleInput.value = st.title; if (archived) titleInput.readOnly = true
      const autosizeTitle = () => {
        try {
          titleInput.style.height = 'auto'
          const sh = titleInput.scrollHeight
          if (sh) titleInput.style.height = sh + 'px'
        } catch { /* ignore */ }
      }

      // 标签：chip 编辑（已有标签点 × 移除；输入框回车或逗号确认添加）
      const getTags = () => st.tags.split(/[,，]/).map(x => x.trim()).filter(Boolean)
      const setTags = tags => { st.tags = tags.join(', ') }
      const chipsHost = h('div', { class: 'wd-note-tagchips' })
      const tagsInput = h('input', { class: 'wd-input wd-chip-input wd-note-tags-input', placeholder: tr('lib.detail.tag'), title: archived ? tr('home.archivedToast') : tr('lib.detail.addTagsEnterCommaConfirm'), disabled: archived, 'aria-label': tr('lib.detail.addTag'), 'data-focus-key': 'lib-detail-tags' })
      // 标签行折叠：折叠态最多 3 枚 chip + 「+N」；编辑态才露出输入框（S.transient.noteTagEditing 记当前在编辑哪条笔记）
      const tagKey = () => st.id || '__new__'
      const isTagEditing = () => S.transient.noteTagEditing === tagKey()
      const tagToggleLabel = h('span', null, tr('lib.detail.addTag'))
      const tagToggle = h('button', {
        class: 'wd-note-tag-toggle',
        type: 'button',
        disabled: archived,
        'aria-label': tr('lib.detail.addEditTags'),
        'aria-expanded': 'false',
        onClick: () => {
          if (archived) return
          if (isTagEditing()) { commitTagInput(); S.transient.noteTagEditing = ''; paintChips(); return }
          S.transient.noteTagEditing = tagKey()
          paintChips()
          try { tagsInput.focus() } catch { /* ignore */ }
        },
      }, ic('plus', 12), tagToggleLabel)
      const tagRow = h('div', { class: 'wd-note-tagrow' }, h('div', { class: 'wd-note-tag-edit' }, chipsHost, tagsInput, tagToggle))

      const contentArea = richAvail ? null : h('textarea', { class: 'wd-textarea wd-lib-detail-text', placeholder: tr('lib.detail.startWritingExcerptParaphraseComment'), 'data-focus-key': 'lib-detail-content' })
      if (contentArea) { contentArea.value = st.content; contentArea.readOnly = archived }
      const sourceHint = h('div', { class: 'wd-form-hint' })
      sourceHint.textContent = noteSourceHint(note) || (note && note.fromAnnotationId ? tr('lib.detail.extractedZoteroAnnotationOriginalText2') : '')
      const warn = h('div', { class: 'wd-err-text' })
      if (isNoteTruncated(note)) {
        warn.textContent = tr('lib.detail.contentMayBeTruncatedOpen')
      }
      const stateHint = h('span', { class: 'wd-form-hint wd-note-savehint' })
      const inboxLabel = h('span', null, inInbox() ? tr('lib.library.markAsProcessed') : tr('lib.library.moveBackInbox'))
      const conflictBtn = h('button', { class: 'wd-btn wd-btn-sm', title: tr('lib.detail.discardMyUnsavedChangesReload'), onClick: () => reloadLibDetailNoteFromServer() }, tr('lib.detail.loadLatestVersion'))
      if (!st.conflict) conflictBtn.style.display = 'none'
      let saveTimer = null
      let inboxBtnRef = null

      const paintState = () => {
        if (st.error) { stateHint.className = 'wd-err-text wd-note-savehint'; stateHint.textContent = st.error }
        else {
          stateHint.className = 'wd-form-hint wd-note-savehint'
          stateHint.textContent = (st.saving ? (tr('lib.detail.saving')) : (st.dirty ? (tr('lib.detail.typing')) : (st.savedAt ? ((tr('lib.detail.savedAutomatically') + fmtTime(st.savedAt))) : (st.isNew ? (tr('lib.detail.notSavedYet')) : ''))))
        }
        conflictBtn.style.display = st.conflict ? '' : 'none'
        inboxLabel.textContent = inInbox() ? tr('lib.library.markAsProcessed') : tr('lib.library.moveBackInbox')
        if (inboxBtnRef) inboxBtnRef.classList.toggle('wd-btn-primary', inInbox())
      }

      const scheduleAutoSave = () => {
        if (saveTimer) clearTimeout(saveTimer)
        saveTimer = setTimeout(() => { if (st._saveTimer === saveTimer) st._saveTimer = 0; saveTimer = null; saveNow() }, 550)
        st._saveTimer = saveTimer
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
              title: (tr('lib.detail.removeTagTitle', { tag: t })),
              'aria-label': (tr('lib.detail.removeTagAria', { tag: t })),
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
          if (archived) chipsHost.appendChild(h('span', { class: 'wd-note-tagchip wd-note-tagmore', title: (tr('lib.detail.moreTagsCountTip', { n: tags.length - shown.length })) }, `+${tags.length - shown.length}`))
          else chipsHost.appendChild(h('button', {
            type: 'button',
            class: 'wd-note-tagchip wd-note-tagmore',
            title: (tr('lib.detail.moreTagsExpandTip', { n: tags.length - shown.length })),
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
        tagToggle.title = editing ? tr('lib.detail.collapseTagEditing') : tr('lib.detail.addEditTags')
        tagToggleLabel.textContent = editing ? tr('lib.detail.done') : (tags.length ? tr('lib.refField.tags') : tr('lib.detail.addTag'))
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
        if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; st._saveTimer = 0 }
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
        title: archived ? tr('lib.material.projectArchivedReadOnlyUnarchive2') : tr('lib.detail.markAsProcessedClickAgain'),
        onClick: async () => {
          if (!st.id || !S.data.project) return
          const pid = S.data.project.id
          const sameProject = () => !!(S.data.project && S.data.project.id === pid)
          const ok = await saveNow()
          if (!ok || !sameProject()) return
          try {
            const wasInbox = inInbox()
            await setNoteProcessed(st.id, wasInbox)
            if (!sameProject()) return
            toast(wasInbox ? tr('lib.library.markedAsProcessed') : tr('lib.library.movedBackInbox'))
            refreshMaterialViews()
          } catch (e) { if (sameProject()) toast(tr('lib.library.failedUpdateProcessedState') + (e && e.message ? e.message : e), 'err') }
        },
      }, ic('check', 13), inboxLabel)
      if (!st.id) inboxBtn.style.display = 'none'
      inboxBtnRef = inboxBtn
      const chapterTitles = linkedChapterTitles(st.id)
      const chapterBtn = h('button', {
        class: 'wd-btn wd-btn-sm',
        disabled: archived,
        title: (archived ? (tr('lib.material.projectArchivedReadOnlyUnarchive')) : ((chapterTitles.length ? tr('lib.detail.linkedClickLinkUnlinkBody', { chapterTitles: (chapterTitles.join(tr('lib.ref.listSep'))) }) : tr('lib.detail.chooseSectionsLinkBodyUnchanged')))),
        'aria-haspopup': 'menu',
        onClick: e => { if (!st.id) return; openMenu(e.currentTarget, noteChapterMenuItems(st.id), 'right') },
      }, ic(chapterTitles.length ? 'link' : 'plus', 13), (chapterTitles.length ? (tr('lib.detail.linkedSectionsDropdown', { n: chapterTitles.length })) : (tr('lib.library.linkSection'))))
      if (!st.id) chapterBtn.style.display = 'none'
      const insertBtn = st.id && !inOrganizeView() ? h('button', {
        class: 'wd-btn wd-btn-sm',
        title: tr('lib.detail.insertFullNoteIntoThis'),
        onClick: () => insertNoteExcerpt(note || st, undefined),
      }, ic('note', 13), tr('lib.material.insertFullNote')) : null
      // P2 发布为 Zotero 子笔记：只对 Zotero 来源笔记开放，显式点击才写回；更新后按钮变为「已发布」
      const canPublish = !!(st.id && note && note.source && note.source.itemKey && ['zotero-annotation', 'zotero-note', 'zotero'].includes(note.source.kind))
      let publishBtn = null
      let pubLinkBtn = null
      if (canPublish) {
        const pub = note.zoteroPublished && note.zoteroPublished.noteKey ? note.zoteroPublished : null
        const pubStale = !!(pub && note.updatedAt && Date.parse(note.updatedAt) > Date.parse(pub.at))
        const pubLabel = !pub ? tr('lib.detail.publishZotero') : pubStale ? tr('lib.detail.updateZoteroSubNote') : tr('lib.detail.publishedZotero')
        publishBtn = h('button', {
          class: 'wd-btn wd-btn-sm', type: 'button',
          disabled: !!pub && !pubStale,
          title: (!pub ? (tr('lib.detail.publishAsZoteroChildNote')) : (pubStale ? (tr('lib.detail.updatePublishedZoteroChildNote')) : (tr('lib.detail.matchesPublishedZoteroChildNote') + ((pub.at || '').slice(0, 16).replace('T', ' ')) + tr('lib.detail.message')))),
          onClick: async () => {
            if (!publishBtn || publishBtn.disabled || !S.data.project) return
            const pid = S.data.project.id
            const sameProject = () => !!(S.data.project && S.data.project.id === pid)
            const ok = await saveNow()
            if (!ok || !sameProject()) return
            publishBtn.disabled = true
            try {
              const r = await publishNoteToZoteroRequest(pid, st.id)
              if (!sameProject()) return
              if (r && r.note && r.note.zoteroPublished) {
                updateNoteSummary(st.id, { zoteroPublished: r.note.zoteroPublished })
                try { S.cache.noteFull = S.cache.noteFull || {}; if (S.cache.noteFull[st.id]) S.cache.noteFull[st.id].zoteroPublished = r.note.zoteroPublished } catch { /* ignore */ }
              }
              if (r && r.same) toast(tr('lib.detail.noNewChangesZoteroSub'))
              else if (r && r.recreated) toast(tr('lib.detail.originalZoteroSubNoteNo'))
              else toast(r && r.mode === 'update' ? tr('lib.detail.zoteroSubNoteUpdated') : tr('lib.detail.publishedAsZoteroSubNote'))
              refreshMaterialViews()
            } catch (e) { if (!sameProject()) return; toast(tr('lib.detail.publishFailed') + (e && e.message ? e.message : e), 'err'); publishBtn.disabled = false }
          },
        }, ic('note', 13), pubLabel)
        if (pub) {
          pubLinkBtn = h('button', {
            class: 'wd-iconbtn', type: 'button',
            title: tr('lib.detail.openPublishedSubNoteZotero'),
            'aria-label': tr('lib.detail.openPublishedSubNoteZotero'),
            onClick: () => openExternal('url', 'zotero://select/library/items/' + encodeURIComponent(pub.noteKey)),
          }, ic('external', 13))
        }
      }
      const linkSuggestBtn = st.id && !inOrganizeView() ? h('button', {
        class: 'wd-btn wd-btn-sm wd-note-link-suggest',
        type: 'button', dataset: { aiAction: 'note-link' },
        title: tr('lib.detail.aiSuggestedSectionsLinksChange'),
        onClick: async () => {
          if (linkSuggestBtn && linkSuggestBtn.disabled) return
          linkSuggestBtn.disabled = true
          try {
            const ok = await saveNow()
            if (!ok) return
            runNoteLinkSuggest(st.id)
          } finally { if (linkSuggestBtn) linkSuggestBtn.disabled = false }
        },
      }, ic('spark', 13), tr('lib.detail.suggestLink')) : null
      // A5：页脚只留「1 主（整理状态）+ 1 次（挂章节）+ ⋯」；其余动作收进更多菜单。
      // 被收起的按钮仍留在 DOM 里（隐藏），状态更新、既有引用与测试都不受影响。
      const overflow = [insertBtn, linkSuggestBtn, publishBtn, pubLinkBtn].filter(Boolean)
      const footMoreBtn = h('button', {
        class: 'wd-iconbtn wd-note-foot-more', type: 'button',
        title: tr('lib.detail.moreNoteActions'), 'aria-label': tr('lib.detail.moreActions'), 'aria-haspopup': 'menu',
        onClick: e => {
          const items = []
          if (insertBtn) items.push({ label: insertBtn.textContent, icon: 'note', onClick: () => insertBtn.click() })
          if (linkSuggestBtn) items.push({ label: linkSuggestBtn.textContent, icon: 'spark', disabled: !!linkSuggestBtn.disabled, onClick: () => linkSuggestBtn.click() })
          if (publishBtn) items.push({ label: publishBtn.textContent, icon: 'note', disabled: !!publishBtn.disabled, onClick: () => publishBtn.click() })
          if (pubLinkBtn) items.push({ label: tr('lib.detail.openPublishedSubNoteZotero'), icon: 'external', onClick: () => pubLinkBtn.click() })
          if (!items.length) items.push({ label: tr('lib.detail.noMoreActions'), disabled: true })
          openMenu(e.currentTarget, items, 'right')
        },
      }, ic('more', 15))
      if (!overflow.length) footMoreBtn.style.display = 'none'
      if (archived && overflow.length) { footMoreBtn.disabled = true; footMoreBtn.title = tr('lib.detail.projectIsArchivedReadOnly3') }
      const detailExtBtn = st.id && note ? h('button', {
        class: 'wd-btn wd-btn-sm wd-note-foot-ext', type: 'button',
        disabled: archived,
        dataset: { noteFootExt: zoteroSourced ? 'zotero' : 'default' },
        title: archived ? tr('lib.detail.projectIsArchivedReadOnly2') : (zoteroSourced ? tr('lib.detail.openThisNoteZotero') : tr('lib.detail.openSystemDefaultAppRead')),
        onClick: async () => {
          const ok = await flushLibDetailNote()
          if (!ok) return
          openExternal('note', st.id, zoteroSourced ? undefined : { defaultApp: true })
        },
      }, ic('external', 12), zoteroSourced ? tr('lib.ref.openZotero') : tr('lib.detail.openDefaultApp')) : null
      const footer = [
        h('div', { class: 'wd-note-foot-left' }, inboxBtn, chapterBtn),
        h('div', { class: 'wd-note-foot-right' }, conflictBtn, stateHint, detailExtBtn, footMoreBtn),
        h('span', { class: 'wd-note-foot-overflow', style: { display: 'none' } }, ...overflow),
      ]
      st._postCreateBtns = [inboxBtn, chapterBtn]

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
            placeholder: tr('lib.detail.writeNoteHere'),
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
            const ta = h('textarea', { class: 'wd-textarea wd-lib-detail-text', placeholder: tr('lib.detail.startWriting'), 'data-focus-key': 'lib-detail-content' })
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
      const provLabel = st.isNew ? tr('lib.library.newNote')
        : (note && note.fromAnnotationId ? tr('lib.detail.extractedAnnotation') : '') || noteSourceLabel(note)
          || (note && note.kind === 'image-note' ? tr('lib.noteSource.imageNote') : note && note.kind === 'zotero-note' ? tr('lib.noteSource.zoteroNote') : note && note.kind === 'zotero-annotation' ? tr('lib.material.zoteroAnnotation') : note && note.kind === 'ai-chat' ? tr('lib.material.aiChats') : tr('lib.noteSource.localNote'))
      const provIcon = note && note.source && (note.source.kind === 'zotero-note' || note.source.kind === 'zotero-annotation') ? 'book'
        : note && note.source && note.source.kind === 'image-file' ? 'image' : note && note.kind === 'ai-chat' ? 'spark' : note && note.source ? 'file' : 'note'
      const provTip = noteSourceHint(note) || (note && note.fromAnnotationId ? tr('lib.detail.extractedZoteroAnnotationOriginalText2') : '')
      const kpItems = note ? noteAiKeypoints(note) : []
      const kpStale = note ? noteAiKeypointsStale(note) : false
      const kpBusy = typeof S.transient.noteKeypointsBusy !== 'undefined' && S.transient.noteKeypointsBusy === st.id
      const canAiKeypoints = !!(st.id && note && (plainLen >= 120 || kpItems.length))
      const runSummary = async () => {
        if (archived) return toast(tr('lib.detail.projectIsArchivedReadOnly4'), 'warn')
        if (await flushLibDetailNote()) generateNoteSummary(st.id)
      }
      const runKeypoints = async () => {
        if (archived) return toast(tr('lib.detail.projectIsArchivedReadOnly4'), 'warn')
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
      if (archived && aiMenuBtn) { aiMenuBtn.disabled = true; aiMenuBtn.title = tr('lib.detail.projectArchivedUnarchiveUseAI') }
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
        title: (tr('lib.detail.moreRevisionHistoryDelete') + ((note && note.updatedAt ? tr('lib.detail.updated') + fmtTime(note.updatedAt) : ''))),
        'aria-label': tr('lib.detail.moreNoteActions'),
        'aria-haspopup': 'menu',
        onClick: e => {
          if (!st.id) return
          const cur = curNote()
          const items = []
          // 打开来源 / 默认应用打开统一走页脚右侧的外部打开按钮（与批注、文献卡片同位置），菜单里不再重复一份
          if (cur && cur.source && cur.source.kind === 'file-block') items.push({ label: tr('lib.material.backSource'), icon: 'file', onClick: () => openSourceLocateModal(cur) })
          else if (cur && cur.source && cur.source.kind === 'image-file') items.push({ label: tr('lib.detail.openOriginalImage'), icon: 'external', onClick: () => openExternal('file', cur.source.fileId) })
          items.push({ label: tr('lib.detail.revisionHistory'), icon: 'history', onClick: () => openNoteHistoryModal(st.id) })
          items.push({ divider: true }, { label: tr('lib.detail.deleteThisNote'), icon: 'trash', disabled: archived, onClick: deleteNoteFromDetail })
          openMenu(e.currentTarget, items, 'right')
        },
      }, ic('more', 15)) : null
      // P8：Zotero 来源胶囊就是「在 Zotero 中打开」的统一入口（书 + 文献名 + ↗）；非 Zotero 来源保持静态胶囊
      const provPill = zoteroSourced && st.id
        ? h('button', {
          type: 'button',
          class: 'wd-zlink wd-note-prov',
          title: tr('lib.detail.openZotero2', { provLabel: ((provTip || provLabel)) }),
          'aria-label': (tr('lib.detail.openSourceZotero') + (provLabel)),
          onClick: e => { if (e && e.stopPropagation) e.stopPropagation(); openExternal('note', st.id) },
        }, ic(provIcon, 12), h('span', { class: 'wd-note-prov-t' }, provLabel), ic('external', 10))
        : h('span', { class: 'wd-note-prov', title: provTip }, ic(provIcon, 12), h('span', { class: 'wd-note-prov-t' }, provLabel))
      // 宿主：富文本路径下只用来兜底显示「正文里没有占位符」的残留截图；纯文本退路下放全部截图
      const shotsHost = wantMedia ? h('div', { class: 'wd-note-media-host' }) : null
      // 被引用于回链只在头部放一枚图标按钮（有回链时才渲染），不再占用正文下方的可视面积
      const headRefsHost = wantMedia ? h('div', { class: 'wd-note-headrefs' }) : null
      const askBtn = st.id ? materialAskButton('note', st.id, tr('lib.detail.askAssistantAboutThisOpen')) : null
      const provMeta = h('div', { class: 'wd-note-headmeta' },
        provPill,
        note && note.edited ? h('span', { class: 'wd-note-flag is-warn', title: tr('lib.detail.manuallyEditedLaterImportsWill') }, tr('lib.library.edited')) : null,
        isNoteTruncated(note) ? h('span', { class: 'wd-note-flag is-err', title: tr('lib.library.onlyShortExcerptWasAvailable') }, tr('lib.material.contentWarning')) : null,
      )
      const headActions = [headRefsHost, askBtn, aiWriteBtn, aiMenuBtn, moreBtn]
      const headNodes = [provMeta, ...headActions]
      // 合并两层头部：有外层面板头的宿主时，只把动作按钮挂进那一行（来源胶囊放回卡内标题上方，避免被挤成碎片）；没有宿主时退回旧的内层头部
      if (headHost) appendChildren(headHost, headActions)
      const headRow = headHost ? null : h('div', { class: 'wd-lib-detail-head wd-note-head' },
        renderPaneTitleBack(backLabel, () => backFn()),
        ...headNodes,
        h('button', { class: 'wd-iconbtn wd-note-close-btn', title: tr('lib.detail.closeEsc'), 'aria-label': tr('lib.detail.closeNote'), onClick: () => backFn() }, ic('close', 14)),
      )
      const detailEl = h('div', { class: 'wd-lib-detail wd-note-detail', 'data-detail-kind': 'note', 'data-mode': 'edit' },
        headRow,
        h('div', { class: 'wd-lib-detail-body col wd-note-body' },
          isImageNote(note) ? h('div', { class: 'wd-note-imagerow' }, buildNoteImage(note, 'wd-note-image-edit')) : null,
          headHost ? h('div', { class: 'wd-note-srcrow' }, provMeta) : null,
          h('div', { class: 'wd-note-titlerow' },
            h('div', { class: 'wd-note-titlewrap' }, titleInput),
          ),
          tagRow,
          st.isNew && st.templateUntouched
            ? h('div', { class: 'wd-note-draft-hint', dataset: { noteDraftHint: '1' } }, ic('info', 12),
              h('span', null, (tr('lib.detail.filledButNotSavedStart', { label: ((noteTemplateOf(st.templateKey) || { label: tr('lib.detail.template') }).label) }))))
            : null,
          noteAiChatSourceBlock(note),
          note && note.fromAnnotationId ? h('div', { class: 'wd-note-origin', title: provTip }, ic('comment', 12), tr('lib.detail.extractedZoteroAnnotationOriginalText2')) : null,
          aiStrip,
          shotsHost,
          h('div', { class: 'wd-note-editorwrap' + (richAvail ? '' : ' is-plain') },
            isImageNote(note) ? h('label', { class: 'wd-note-fieldlabel' }, tr('lib.detail.captionMarkdownOptional')) : null,
            richAvail ? richBox : contentArea),
          !richAvail && noteLooksHtml(st.content) ? h('div', { class: 'wd-form-hint' }, tr('lib.detail.legacyImportedZoteroHTMLText')) : null,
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
      if (!full) { toast(tr('lib.detail.thisAnnotationCouldNotBe'), 'warn'); return false }
      const work = annoWorkLabel(full)
      const page = annoPageOf(full)
      const quote = noteReadableText(noteText(full)).trim()
      const cite = `${work}${page ? tr('lib.detail.citePagePart', { page }) : ''}`
      const quoteMd = quote
        ? quote.split('\n').map(line => '> ' + line).join('\n')
        : tr('lib.detail.thisAnnotationHasNoText')
      const content = tr('lib.detail.excerptQuoteBody', { quote: quoteMd, cite })
      const title = tr('lib.detail.excerptAnnoTitle', { work, page: page ? ' · p.' + page : '' })
      const pid = S.data.project.id
      const sameProject = () => !!(S.data.project && S.data.project.id === pid)
      try {
        const r = await createNoteRequest(pid, {
            title,
            content,
            tags: Array.isArray(full.tags) ? full.tags : [],
            fromAnnotationId: annoId,
          })
        const note = r && r.note
        if (!note) throw new Error(tr('lib.detail.serverReturnedNoNewNote'))
        if (!sameProject()) return false
        prependNoteSummary(note)
        S.cache.noteFull = S.cache.noteFull || {}
        S.cache.noteFull[note.id] = note
        // 原地停留：不跳页签、不改当前详情（锚点与滚动位置都保留），只刷新当前区域让按钮变成「打开已提炼的笔记」
        // ③ / ④ 只刷素材分区，不整页 render()（保住章节编辑器的焦点与选区）
        refreshMaterialViews()
        toast(tr('lib.detail.convertedNoteKeepWritingMy'))
        return true
      } catch (e) {
        toast(tr('lib.detail.failedConvertNote') + (e && e.message ? e.message : String(e)), 'err')
        return false
      }
    }
