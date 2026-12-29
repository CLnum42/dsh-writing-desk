async function mountRichChapterEditor(chapter, host, opts = {}) {
  if (!chapter || !host || !richEditorAvailable()) return false
  const isBody = opts.mode === 'body'
  const isSubtree = opts.mode === 'subtree'
  const isFlow = isBody || isSubtree
  const pid = S.data.project && S.data.project.id
  if (!pid) return false
  const cid = chapter.id
  const failFallback = () => {
    chapter._richFailed = true
    if (!host.isConnected) return
    try {
      if (isBody) { refreshRegion('body:' + cid) }
      else refreshChapterView()
    } catch { /* ignore */ }
    setTimeout(() => { try { tryResumeWritingTextarea() } catch { /* ignore */ } }, 80)
  }
  try {
    if (!chapter.doc || typeof chapter.doc !== 'object') {
      const res = await fetchChapterDocRequest(pid, cid)
      if (!S.data.project || S.data.project.id !== pid) return false
      chapter.doc = normalizeRichDoc(res && res.doc)
      // 磁盘上的 draft 可能比 JSON 更新（例如刚保存的旧文本入口）：以更新的一方为准
      reconcileRichChapterDoc(chapter)
      try { refreshOutlineXrefLabels() } catch { /* ignore */ }
      markChapterDocLoaded(chapter, res && (res.baseHash || res.hash))
    } else {
      reconcileRichChapterDoc(chapter)
    }
  } catch (e) {
    if (e && e.status === 404) {
      // 刚新建、还没随大纲保存到服务端的章节：先按内存草稿惰性建 doc 继续挂富文本
      // （保存时结构先 PUT /outline 落盘，再 PUT /doc）；不能当成编辑器失败而掉进纯文本回退。
      try {
        chapter.doc = normalizeRichDoc(markdownToRichDoc(String(chapter.draft || '')))
      } catch {
        failFallback()
        return false
      }
    } else {
      failFallback()
      return false
    }
  }
  if (!host.isConnected) return false
  const live = findChapter(S.data.outline || [], cid)
  if (!live) return false
  const current = live.node
  try {
    const old = S.transient.richChapterEditors.get(cid)
    if (old && old.handle) releaseRichEditorHandle(old.handle)
    host.innerHTML = ''
    const wrapEl = h('div', { class: 'wd-rich-chapter-editor' + (isFlow ? ' wd-rich-body-editor' : '') })
    // 表号全书连续：当前章节编辑器里的表题计数器从前面章节已用的表格数继续（与导出编号一致）
    let tableOffsetBefore = 0
    try {
      const flatNow = flatten(S.data.outline || [])
      for (const x of flatNow) {
        if (x.node.id === cid) break
        const md = String(x.node.draft || '')
        const re = /^\s*\[\[tablecap:[^|\]\n]+\|.*?\]\]\s*$/gm
        let tm
        while ((tm = re.exec(md))) tableOffsetBefore++
      }
    } catch { tableOffsetBefore = 0 }
    wrapEl.setAttribute('data-tbl-offset', String(tableOffsetBefore))
    if (tableOffsetBefore > 0) wrapEl.style.counterReset = `wd-tbl ${tableOffsetBefore}`
    const mountEl = h('div', { class: 'wd-rich-chapter-mount' })
    const paintRef = { paint: () => {} }
    let handle = null
    let entry = null
    const toolbar = isFlow ? null : buildRichChapterToolbar({ get view() { return handle && handle.view }, getDoc() { return handle && handle.getDoc() }, setDoc(d) { if (handle) handle.setDoc(d) }, focus() { if (handle) handle.focus() } }, current, paintRef, '', { createComment: createRichChapterComment })
    if (toolbar && toolbar.el) { try { toolbar.el.title = translateText(tr('editor.sectionFormattingToolbarClickSection')) } catch { /* ignore */ } }
    if (isFlow) paintRef.paint = () => { if (S.transient.activeRichBodyId === cid) paintUnifiedBodyRichToolbar() }
    // 工具条并入章节顶栏一行；找不到顶栏槽位（如嵌入其它容器）时仍放在纸面顶部
    if (toolbar && !(mountDocToolbarInSlot(toolbar.el))) wrapEl.appendChild(toolbar.el)
    wrapEl.appendChild(mountEl)
    host.appendChild(wrapEl)
    handle = mountRichEditor(mountEl, {
      onRelease: h => unregisterRichChapterHandle(h),
      doc: current.doc,
      placeholder: isBody ? tr('editor.writeThisSectionSBody2') : tr('editor.writeThisSectionSBody3'),
      ariaLabel: opts.ariaLabel || tr('editor.sectionBody'),
      focusKey: opts.focusKey || 'draft',
      commentClipboard: {
        getPayload(attrs) {
          try {
            const marker = Number(attrs && attrs.marker) || 0
            const c = commentsOf(current).find(x => Number(x.marker) === marker)
            if (!c) return null
            const doc = c.doc && c.doc.type === 'doc' ? c.doc : (commentDocOf(c))
            return { v: 1, sourceChapterId: cid, id: c.id, marker, doc: doc || null, body: c.body || '', quote: c.quote || '' }
          } catch { return null }
        },
        onPaste(payload, oldMarker) { try { return materializePastedComment(current, cid, payload, oldMarker) } catch { return 0 } },
      },
      onChatRefClick: (attrs) => { try { writingOpenChatRef(attrs && attrs.chatId) } catch { /* ignore */ } },
      onAnnoRefClick: (attrs, pos, ev) => { try { writingOpenAnnoRef(attrs, ev, { pos, getHandle: () => handle }) } catch { /* ignore */ } },
      onXrefClick: (attrs) => {
        if (!attrs || !attrs.targetId) return
        try { jumpToXrefTarget(attrs.targetId, attrs.label || '') } catch { /* ignore */ }
      },
      onPasteImage: async (file) => {
        if (!file || !file.type || !/^image\/(png|jpe?g|webp)$/i.test(file.type)) {
          toast(tr('editor.onlyPNGJPEGWebPImages'), 'warn')
          throw new Error(tr('editor.onlyPNGJPEGWebPImages'))
        }
        if (file.size > 25 * 1024 * 1024) {
          toast(tr('editor.imagesMustBeMBSmaller'), 'warn')
          throw new Error(tr('editor.imagesMustBeMBSmaller'))
        }
        const r = await uploadFileRaw(file, file.name || tr('editor.pastedImagePng'), undefined, pid)
        if (!S.data.project || S.data.project.id !== pid) return null
        const rec = r && r.file
        if (!rec) throw new Error(tr('editor.uploadFailed'))
        if (!S.data.files) S.data.files = []
        if (!S.data.files.some(f => f.id === rec.id)) S.data.files.push(rec)
        return { fileId: rec.id, name: rec.name || file.name || tr('editor.pastedImage'), caption: '' }
      },
      onPasteStart() { toast(tr('editor.uploadingImage')) },
      onPasteError(e) { if (!S.data.project || S.data.project.id !== pid) return; toast(tr('editor.failedPasteImage') + (e && e.message ? e.message : tr('settings.unknownError')), 'err') },
      onPasted(inserted) {
        try { if (handle && handle.view) hydrateRichMedia(handle.view.dom) } catch { /* ignore */ }
        try { scheduleSave() } catch { /* ignore */ }
        try { refreshMaterialPane() } catch { /* ignore */ }
        if (inserted > 0) { try { handle.focus() } catch { /* ignore */ } }
      },
      onChange(nextDoc) {
        current.doc = nextDoc
        current.draft = richDocToMarkdown(nextDoc)
        scheduleSave()
        // 引用编号按全文顺序计算，当前文档变动后刷新所有可见引用显示
        refreshRichCitationsInDom()
        // 题注编辑 / 剪切粘贴等会重建 figure DOM，补一次媒体挂载，避免图片丢失
        try { if (handle && handle.view) hydrateRichMedia(handle.view.dom) } catch { /* ignore */ }
        if (opts.onChange) { try { opts.onChange() } catch { /* ignore */ } }
        else {
          refreshDraftMeta()
          { try { refreshChapterCommitButton(current) } catch { /* ignore */ } }
        }
        { try { scheduleInlineLintRefreshForChapter(current.id) } catch { /* ignore */ } }
        paintRef.paint()
        if (entry) { try { syncRichChapterDerived(current, handle, entry) } catch { /* ignore */ } }
        // 行内触发：正文里打 `[[` 或 `@` 弹出文献候选（筛选、↑↓、Enter 插入）
        { try { syncRichInlineCite(handle, current) } catch { /* ignore */ } }
        { try { focusApplyScope(handle) } catch { /* ignore */ } }
      },
      onSelectionChange() {
        paintRef.paint()
        // P0-6：记住当前章节与光标，供首页「继续上次」回到原处
        {
          try {
            const sel = handle && handle.view && handle.view.state ? handle.view.state.selection : null
            const head = sel ? sel.head : 0
            let plainOff = 0
            try { plainOff = handle.view.state.doc.textBetween(0, head, '\n', '\n').length } catch { plainOff = 0 }
            rememberWritingCaret(cid, { offset: plainOff, pos: head, via: 'rich' })
          } catch { /* ignore */ }
        }
        // 专注模式：段落 / 句式聚焦
        { try { focusApplyScope(handle) } catch { /* ignore */ } }
        // 章节正文与全文视图里选中文字都弹出选区浮条（注释 / 引用 / 润色 / AI 改写）
        { try { syncRichSelectionBar() } catch { /* ignore */ } }
        { try { syncRichInlineCite(handle, current) } catch { /* ignore */ } }
      },
      onFocus() {
        // ③ 单章与 ④ / ③ 子树同一口径：聚焦即登记为激活编辑器，工具条（格式按钮 / 撤销重做）随之可用
        S.transient.activeRichBodyId = cid
        if (isFlow) paintUnifiedBodyRichToolbar()
        else paintRef.paint()
        { setTimeout(() => { try { syncRichSelectionBar() } catch { /* ignore */ } }, 0) }
        if (opts.onFocus) { try { opts.onFocus() } catch { /* ignore */ } }
      },
      onBlur() {
        // 失焦延后一拍确认：输入法组合 / 光标自动滚动可能触发瞬时 blur，不能把刚弹出的引用候选立刻关掉
        { try { blurRichInlineCite(handle) } catch { /* ignore */ } }
        { try { onRichEditorBlur() } catch { /* ignore */ } }
        if (opts.onBlur) { try { opts.onBlur() } catch { /* ignore */ } }
      },
      onSave() { try { manualSaveNow() } catch { /* ignore */ } },
    })
    if (!handle) throw new Error('rich editor unavailable')
    // 章节标题放进编辑框内部（与正文同一个滚动区，随正文一起滚动）；工具栏在其上方，是编辑框最顶部的操作区
    if (!isFlow) {
      const titleInput = makeChapterTitleInput(current, { variant: 'chapter', focusKey: 'chapter-title' })
      if (titleInput) {
        mountEl.insertBefore(titleInput, mountEl.firstChild)
        // 编辑器异步挂载发生在根节点翻译之后，标题框补译一次，避免英文界面占位符残留中文
        try { applyI18nDom(titleInput) } catch { /* ignore */ }
        // 标题插到正文前以后，空态占位需要按新的正文起点重新定位
        try { handle.syncEmpty() } catch { /* ignore */ }
      }
    }
    let liveHandle = handle
    const findBar = installEditorFindBar(wrapEl, mountEl, () => liveHandle, () => {
      try {
        if (isFlow) paintUnifiedBodyRichToolbar()
        else paintRef.paint()
      } catch { /* ignore */ }
    })
    hydrateRichMedia(handle.view && handle.view.dom)
    // 拖放落点提示：文献 / 笔记拖进编辑器时在真实插入位置显示光标；拖到夹注上时高亮该夹注（文献并入夹注）
    const pmDom = handle.view && handle.view.dom
    const materialDropPayload = e => {
      const dt = e && e.dataTransfer
      const dm = S.transient.dragMaterial
      let payload = null
      try { payload = JSON.parse((dt && dt.getData('application/x-wd-material')) || 'null') } catch { payload = null }
      if (payload && typeof payload === 'object' && payload.kind) {
        if (!payload.id && dm && dm.id) payload = { ...payload, id: dm.id }
        return payload
      }
      if (dm && ['ref', 'note', 'annotation', 'chat', 'file'].includes(dm.kind)) return dm
      try {
        if (dt && Array.from(dt.types || []).includes('application/x-wd-material')) return { kind: 'ref', id: '' }
      } catch { /* ignore */ }
      return null
    }
    const noteDropText = note => {
      if (!note) return ''
      let plain = ''
      try {
        plain = materialInsertText('note', note)
      } catch { plain = '' }
      return String(plain || '').replace(/^>\s/gm, '').replace(/\n{3,}/g, '\n\n').trim()
    }
    const findDropChat = id => {
      const pid = S.data.project && S.data.project.id
      const lc = S.transient.libChatsState
      let ws = lc && lc.pid === pid ? lc.workspace : null
      const aw = S.transient.assistantV2State
      if (aw && aw.projectId === pid && aw.workspace && (!ws || (Number(aw.workspace.revision) || 0) >= (Number(ws.revision) || 0))) ws = aw.workspace
      return ws && Array.isArray(ws.sessions) ? (ws.sessions.find(x => x && x.id === String(id || '')) || null) : null
    }
    const materialDropHint = dm => {
      if (!dm) return ''
      if (dm.kind === 'ref') return tr('editor.insertCitation')
      if (dm.kind === 'file') return tr('editor.insertFileName')
      if (dm.kind === 'annotation') return tr('board.insertAnnotationCitation')
      if (dm.kind === 'chat') {
        const session = findDropChat(dm.id)
        const len = session ? chatSessionInsertText(session).length : 0
        return len ? tr('editor.insertChatRecordWords', { n: len }) : tr('editor.insertChatRecord')
      }
      if (dm.kind !== 'note') return ''
      const note = (S.data.notes || []).find(n => n.id === String(dm.id || ''))
      if (!note) return tr('lib.material.insertFullNote')
      const len = note.content !== undefined
        ? noteDropText(note).length
        : Number(note.contentLength || (note.preview || '').length || 0)
      return len ? tr('editor.insertNoteFullWords', { n: len }) : tr('lib.material.insertFullNote')
    }
    installMaterialDropTarget(host, handle, {
      payloadOf: materialDropPayload,
      hintOf: materialDropHint,
      clearDropOnNoPayload: true,
      onDragOverExtra: (e, dm) => {
        { try { boardClearMark() } catch { /* ignore */ } }
        const citeEl = dm.kind === 'ref' && e.target && e.target.closest ? e.target.closest('.wd-rd-cite[data-cite-key]') : null
        host.querySelectorAll('.wd-rd-cite.is-cite-drop').forEach(el => { if (el !== citeEl) el.classList.remove('is-cite-drop') })
        if (citeEl && host.contains(citeEl)) citeEl.classList.add('is-cite-drop')
      },
      onDragLeaveExtra: () => {
        try { host.querySelectorAll('.wd-rd-cite.is-cite-drop').forEach(el => el.classList.remove('is-cite-drop')) } catch { /* ignore */ }
        { try { boardClearMark() } catch { /* ignore */ } }
      },
      onDropExtra: () => {
        try { host.querySelectorAll('.wd-rd-cite.is-cite-drop').forEach(el => el.classList.remove('is-cite-drop')) } catch { /* ignore */ }
        { try { boardClearMark() } catch { /* ignore */ } }
      },
      onDrop: (dm, pos, e) => {
        const dt = e.dataTransfer
        const kind = dm.kind
        const id = String(dm.id || '')
        if (kind === 'ref') {
          let key = id
          if (!key) {
            try {
              const plain = (dt && dt.getData('text/plain')) || ''
              const m = /\[\[cite:([^|\[\]\n]+)/.exec(plain)
              if (m) key = m[1].trim()
            } catch { /* ignore */ }
          }
          if (!key) return
          // 拖到已有夹注上：把这篇文献并入那条夹注，而不是插入第二处引用
          const citeEl = e.target && e.target.closest ? e.target.closest('.wd-rd-cite[data-cite-key]') : null
          if (citeEl && host.contains(citeEl)) {
            const cpos = locateRichEditorMarker(handle, citeEl, 'citation')
            if (cpos >= 0) {
              const res = appendRichEditorCitationKey(handle, cpos, key)
              if (res === 'exists') { toast(tr('editor.thisReferenceIsAlreadyThis'), 'warn'); return }
              if (res === 'added') {
                if (Array.isArray(current.refKeys) && current.refKeys.length && !expandCitationKeys(current.refKeys).includes(key)) current.refKeys = [...current.refKeys, key]
                scheduleSave()
                if (handle && handle.view) { try { hydrateRichMedia(handle.view.dom) } catch { /* ignore */ } }
                try { handle.focus() } catch { /* ignore */ }
                try { S.transient.dragMaterial = null } catch { /* ignore */ }
                return
              }
            }
          }
          if (!insertRichEditorMarker(handle, 'citation', { key }, pos)) { toast(tr('board.failedInsertCitation'), 'err'); return }
          if (Array.isArray(current.refKeys) && current.refKeys.length && !expandCitationKeys(current.refKeys).includes(key)) {
            current.refKeys = [...current.refKeys, key]
          }
          scheduleSave()
          refreshRichCitationsInDom()
          try { handle.focus() } catch { /* ignore */ }
        } else if (kind === 'note') {
          const pidAtDrop = S.data.project && S.data.project.id
          const note = (S.data.notes || []).find(n => n.id === id)
          if (!note) { try { S.transient.dragMaterial = null } catch { /* ignore */ } return }
          const finishNoteInsert = fullNote => {
            if (!S.data.project || S.data.project.id !== pidAtDrop) return
            const plain = noteDropText(fullNote)
            if (!plain) { toast(tr('lib.material.thisNoteHasNoText'), 'warn'); return }
            // 批次 11：含 Zotero 截图占位的笔记由异步助手按需固化截图并替换为真实图片块；返回 false 时继续走下面的纯文字插入
            if (noteDropWithZoteroShots(handle, fullNote, plain, pos, pmDom)) return
            // 笔记拖入正文只插入纯净文字（不带 > 引用符号 / 摘录标签），整条笔记多行按普通段落插入
            if (!insertRichEditorPlainText(handle, plain, pos)) { toast(tr('lib.note.failedInsertFullNote'), 'err'); return }
            scheduleSave()
            try { handle.focus() } catch { /* ignore */ }
            if (pmDom) {
              pmDom.classList.add('is-material-just-dropped')
              setTimeout(() => { try { pmDom.classList.remove('is-material-just-dropped') } catch { /* ignore */ } }, 720)
            }
            toast(tr('editor.insertedNoteFullCursor', { n: plain.length }))
          }
          if (note.content !== undefined) {
            finishNoteInsert(note)
          } else {
            // 项目笔记列表只带 120 字预览：拖入正文时先按需取回整条笔记全文，再插到刚才的落点
            const pending = ensureNoteFull(id)
            Promise.resolve(pending).then(got => {
              const full = got || (S.data.notes || []).find(n => n.id === id)
              if (!full || full.content === undefined) { toast(tr('lib.note.failedLoadFullNote'), 'err'); return }
              finishNoteInsert(full)
            }).catch(() => { toast(tr('lib.note.failedLoadFullNote'), 'err') })
          }
        } else if (kind === 'annotation') {
          const card = noteOrAnnoById(id)
          const attrs = card && card.kind === 'zotero-annotation' && typeof boardPlanAnnoAttrs === 'function' ? boardPlanAnnoAttrs(id) : null
          if (attrs && insertRichEditorMarker(handle, 'anno_ref', attrs, pos)) {
            const key = String(attrs.key || '')
            if (key && Array.isArray(current.refKeys) && current.refKeys.length && !expandCitationKeys(current.refKeys).includes(key)) current.refKeys = [...current.refKeys, key]
            scheduleSave()
            try { handle.focus() } catch { /* ignore */ }
            toast(tr('lib.material.annotationCitationInsertedZUndo', { label: (attrs.label || tr('lib.material.annotations')) }))
          } else {
            const text = card ? materialInsertText('annotation', card) : ''
            if (text && insertRichEditorPlainText(handle, text, pos)) {
              scheduleSave()
              try { handle.focus() } catch { /* ignore */ }
              toast(tr('editor.annotationExcerptInsertedZUndo'))
            }
          }
        } else if (kind === 'chat') {
          const session = findDropChat(id)
          const text = session ? materialInsertText('chat', session) : ''
          if (text && insertRichEditorPlainText(handle, text, pos)) {
            scheduleSave()
            try { handle.focus() } catch { /* ignore */ }
            toast(tr('editor.chatRecordInsertedZUndo'))
          }
        } else if (kind === 'file') {
          const file = (S.data.files || []).find(f => f.id === id)
          const name = file ? String(file.name || '') : ''
          if (name && insertRichEditorPlainText(handle, name, pos)) { scheduleSave(); try { handle.focus() } catch { /* ignore */ } }
        }
        try { S.transient.dragMaterial = null } catch { /* ignore */ }
      },
    })
    entry = {
      handle, chapter: current, host, paint: paintRef.paint, toolbar, mode: opts.mode || 'chapter',
      lastCommentSig: richDraftCommentMarkerSig(current.draft),
      lastCommentListSig: commentsOf(current).map(c => `${c.id}:${Number(c.marker) || 0}`).join('|'),
      lastCiteSig: richDraftCiteSig(current.draft),
    }
    S.transient.richChapterEditors.set(cid, entry)
    { try { scheduleInlineLintRefreshForChapter(cid, 0) } catch { /* ignore */ } }
    { try { focusApplyScope(handle) } catch { /* ignore */ } }
    { try { maybeApplyResumeWriting(cid, handle) } catch { /* ignore */ } }
    // 点击正文末尾下方 / 宿主空白区：聚焦到当前文档末尾（不新建段落）
    if (host && typeof host.addEventListener === 'function' && !host._wdBlankClickBound) {
      host._wdBlankClickBound = true
      host.addEventListener('mousedown', e => {
        if (!e || e.button !== 0 || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return
        if (e.target !== host) return
        const cur = S.transient.richChapterEditors.get(cid)
        if (!cur || !cur.handle || typeof cur.handle.focusEnd !== 'function') return
        try { e.preventDefault() } catch { /* ignore */ }
        cur.handle.focusEnd()
      })
    }
    handle.view.dom.addEventListener('click', e => {
      const cite = e.target && e.target.closest ? e.target.closest('.wd-rd-cite[data-cite-key]') : null
      if (cite) {
        const rawKey = cite.getAttribute('data-cite-key') || ''
        // 与 ③ 右栏规划稿、批注引用同一层级：点一下先给只读预览，要改这条引用再点浮层里的「改这条引用」
        openCitationPeek(cite, {
          key: rawKey,
          label: cite.textContent || '',
          onOpenDetail: k => { openDetailDrawer('ref', String(k || rawKey.split(/[;,]/)[0] || '').trim()) },
          onEdit: () => {
            const openPicker = (anchorEl, h2) => {
              const pos = locateRichEditorMarker(h2, anchorEl, 'citation')
              if (pos < 0) { toast(tr('editor.cannotFindThisCitationS'), 'warn'); return }
              openRichReferencePicker(anchorEl, h2, current, {
                pos,
                key: anchorEl.getAttribute('data-cite-key') || '',
                prefix: anchorEl.getAttribute('data-cite-prefix') || '',
                suffix: anchorEl.getAttribute('data-cite-suffix') || '',
                locator: anchorEl.getAttribute('data-cite-locator') || '',
              })
            }
            if (host.isConnected) { openPicker(cite, handle); return }
            setTimeout(() => {
              const entry = S.transient.richChapterEditors.get(cid)
              if (!entry || !entry.handle || !entry.host) return
              const again = Array.from(entry.host.querySelectorAll('.wd-rd-cite[data-cite-key]')).find(el => el.getAttribute('data-cite-key') === rawKey)
              if (!again) return
              openPicker(again, entry.handle)
            }, 120)
          },
        })
        return
      }
      const el = e.target && e.target.closest ? e.target.closest('[data-comment-marker]') : null
      if (!el) return
      const markerNum = Number(el.getAttribute('data-comment-marker'))
      const cmt = commentsOf(current).find(x => Number(x.marker) === markerNum)
      if (cmt) {
        // 点一下先只读看注释原文；要改再点浮层里的「改注释」（与夹注「改这条引用」同层级）
        openCommentPeek(el, {
          chapter: current,
          comment: cmt,
          onEdit: () => openRichCommentPopover(el, handle, current, cmt, { renumberChapter: renumberRichChapter }),
        })
      } else activateRichCommentMarker(current, markerNum)
    })
    if (toolbar) toolbar.paint()
    else paintUnifiedBodyRichToolbar()
    return true
  } catch (e) {
    failFallback()
    return false
  }
}

function scheduleRichChapterMount(chapter, host) {
  if (!chapter || !host) return
  setTimeout(() => {
    if (disposed || !host.isConnected) return
    // 中栏局部重绘可能已经把这一章正在用的编辑器 DOM 搬进了新宿主（refreshRegion 的保留逻辑）：不要再挂第二遍
    if (host.querySelector('.wd-rich-chapter-editor')) return
    mountRichChapterEditor(chapter, host)
  }, 0)
}

/** 章节页选中上级节点：为子树里的每个节点挂独立 ProseMirror 编辑器（与全文页同构，合用顶部工具条）。 */
function scheduleRichSubtreeMount(chapter, host) {
  if (!chapter || !host) return
  setTimeout(() => {
    if (disposed || !host.isConnected) return
    if (host.querySelector('.wd-rich-chapter-editor')) return
    mountRichChapterEditor(chapter, host, {
      mode: 'subtree',
      ariaLabel: tr('editor.body', { title: nodeTitle(chapter, 0) }),
      focusKey: 'draft:' + chapter.id,
      onChange() {
        { try { refreshDraftMeta() } catch { /* ignore */ } }
        { try { refreshChapterCommitButton(chapter) } catch { /* ignore */ } }
      },
    })
  }, 0)
}

/** 章节聚合视图里当前激活的子树编辑器（顶行历史按钮、选区浮条用）。 */
function activeChapterSubtreeEntry(rootNode) {
  if (!S.transient.activeRichBodyId) return null
  const entry = S.transient.richChapterEditors.get(S.transient.activeRichBodyId)
  if (!entry || entry.mode !== 'subtree' || !entry.handle || !entry.handle.view) return null
  if (rootNode && rootNode.id !== S.transient.activeRichBodyId) {
    const hit = findChapter([rootNode], S.transient.activeRichBodyId)
    if (!hit) return null
  }
  const dom = entry.handle.view.dom
  if (dom && typeof dom.isConnected === 'boolean' && !dom.isConnected) return null
  return entry
}

/** 右栏材料（文献 / 笔记）插入时，找到当前正在编辑的富文本句柄；找不到则退回旧 draft 文本面。 */
function richHandleForMaterial(chapter) {
  if (!chapter) return null
  const direct = S.transient.richChapterEditors.get(chapter.id)
  if (direct && direct.mode !== 'subtree' && direct.mode !== 'body' && direct.handle && direct.handle.view) {
    const dom = direct.handle.view.dom
    if (!dom || dom.isConnected !== false) return direct.handle
  }
  const active = activeRichBodyEntry()
  if (active && active.handle && active.handle.view) {
    if (chapter.children && chapter.children.length) {
      if (findChapter([chapter], (active.chapter && active.chapter.id) || '')) return active.handle
    } else if (active.mode === 'body' && active.chapter && active.chapter.id === chapter.id) {
      return active.handle
    }
  }
  if (direct && direct.mode === 'body' && direct.handle && direct.handle.view) {
    const dom = direct.handle.view.dom
    if (!dom || dom.isConnected !== false) return direct.handle
  }
  if (chapter.children && chapter.children.length) {
    const sub = activeChapterSubtreeEntry(chapter)
    if (sub && sub.handle && sub.handle.view) return sub.handle
    for (const x of flatten([chapter])) {
      const e = S.transient.richChapterEditors.get(x.node.id)
      if (e && e.mode === 'subtree' && e.handle && e.handle.view) return e.handle
    }
  }
  return null
}

/** P3：全文连续视图里的一节也挂独立 ProseMirror 编辑器（由视口懒挂载 / 卸载）。 */
/** 全文左栏跳转到某一节后，把焦点交给那一节的富文本编辑器（尚未挂载完则稍等重试一次）。 */
function focusRichBodyEditor(chapterId) {
  if (!chapterId) return false
  const pid = S.data.project && S.data.project.id
  const focusLive = entry => {
    if (S.data.project && S.data.project.id !== pid) return false
    if (S.transient.bodyFocusId && S.transient.bodyFocusId !== chapterId) return false
    S.transient.activeRichBodyId = chapterId
    paintUnifiedBodyRichToolbar()
    try { entry.handle.focus() } catch { /* ignore */ }
    return true
  }
  const entry = S.transient.richChapterEditors.get(chapterId)
  if (entry && entry.mode === 'body' && entry.handle && entry.handle.view) return focusLive(entry)
  let tries = 6
  const retry = () => {
    if (tries-- <= 0 || !S.data.project || S.data.project.id !== pid) return
    const live = S.transient.richChapterEditors.get(chapterId)
    if (live && live.mode === 'body' && live.handle && live.handle.view) { focusLive(live); return }
    setTimeout(retry, 40)
  }
  setTimeout(retry, 40)
  return false
}

function scheduleRichBodyMount(chapter, host) {
  if (!chapter || !host) return
  setTimeout(() => {
    mountRichChapterEditor(chapter, host, {
      mode: 'body',
      ariaLabel: tr('editor.body', { title: nodeTitle(chapter, 0) }),
      focusKey: 'draft:' + chapter.id,
      onChange() { refreshBodyMeta(chapter.id) },
      onFocus() { bodyActivate(chapter.id) },
    })
  }, 0)
}

/* 编辑器之外（注释卡片、只读摘要等）渲染的文献引用：与编辑器内一致，先弹只读参考浮层。
   编辑器内由 ProseMirror 容器自己的监听处理；注释编辑浮层里另有注释引用选择器，这里都跳过。
   监听器随 mountApp 挂载 / 卸载，不再挂在模块加载期或 window 上。 */
function onRichCiteClick(e) {
  const t = e.target
  const cite = t && t.closest ? t.closest('.wd-rd-cite[data-cite-key]') : null
  if (!cite || cite.closest('.wd-rich-pm') || cite.closest('.wd-comment-pop') || cite.closest('.wd-rich-ref-pop') || cite.closest('.wd-comment-cite-pop')) return
  const rawKey = cite.getAttribute('data-cite-key') || ''
  openCitationPeek(cite, {
    key: rawKey,
    label: cite.textContent || '',
    onOpenDetail: k => { openDetailDrawer('ref', String(k || rawKey.split(/[;,]/)[0] || '').trim()) },
  })
}
