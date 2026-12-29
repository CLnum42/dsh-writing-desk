/* ───────────────────────── 章节富文本：注释卡片 / 注释内引用 / 正文引用选择器 / 拖放光标 ───────────────────────── */

// 从 19u-rich-chapter.js 拆出的弹层与交互工具；与 19u 共处同一个闭包，函数 / 状态互相可见（构建顺序：19u → 19ua → 19ub）。

/** 注释卡片定位：编辑器内锚点优先贴在标记正下方/正上方（夹在正文区域内）；右栏卡片锚点则展开在卡片左侧。 */
function positionCommentPopover(pop, anchorEl) {
  try {
    const vw = window.innerWidth || 1200
    const vh = window.innerHeight || 800
    const margin = 10
    const gap = 8
    const w = pop.offsetWidth || 360
    const ph = pop.offsetHeight || 260
    const ar = anchorEl && anchorEl.getBoundingClientRect ? anchorEl.getBoundingClientRect() : { left: 80, top: 120, bottom: 144, right: 120, width: 40, height: 24 }
    const sideAnchor = !!(anchorEl && anchorEl.closest && anchorEl.closest('.wd-side-body, .wd-sidebar, .wd-pane-body.wd-side-body, [data-side-panel]'))
    const host = sideAnchor ? null : (anchorEl && anchorEl.closest ? anchorEl.closest('.wd-rich-editor, .wd-paper, .wd-pane-body') : null)
    const hr = host && host.getBoundingClientRect ? host.getBoundingClientRect() : null
    const minX = Math.max(margin, hr ? hr.left + 8 : margin)
    const maxX = Math.min(vw - margin, hr ? hr.right - 8 : vw - margin)
    const minY = Math.max(margin, hr ? hr.top + 8 : margin)
    const maxY = Math.min(vh - margin, hr ? hr.bottom - 8 : vh - margin)
    let left = margin
    let top = margin
    if (sideAnchor) {
      // 右栏卡片：优先在卡片左侧展开，避免盖住正在看的批注列表
      left = ar.left - w - gap
      if (left < margin) left = Math.min(ar.right + gap, vw - margin - w)
      left = Math.max(margin, Math.min(left, vw - margin - w))
      top = Math.min(Math.max(ar.top, minY), Math.max(minY, maxY - ph))
    } else {
      // 正文标记：水平居中对齐标记并夹在正文可见区域内；优先下方，空间不够就翻到上方
      const anchorCenter = ar.left + (ar.width || 0) / 2
      const lo = Math.min(minX, Math.max(margin, vw - margin - w))
      const hi = Math.max(lo, Math.min(maxX, vw - margin) - w)
      left = Math.max(lo, Math.min(anchorCenter - w / 2, hi))
      const below = ar.bottom + gap
      const above = ar.top - ph - gap
      if (below + ph <= maxY) top = below
      else if (above >= minY) top = above
      else if (maxY - ar.bottom >= ar.top - minY) top = Math.max(minY, maxY - ph)
      else top = Math.max(minY, Math.min(above, Math.max(minY, maxY - ph)))
      top = Math.max(minY, Math.min(top, Math.max(minY, maxY - ph)))
    }
    pop.style.left = `${Math.round(left)}px`
    pop.style.top = `${Math.round(top)}px`
    pop.setAttribute('data-placement', top < ar.top ? 'above' : 'below')
  } catch { /* ignore */ }
}

/**
 * 富文本浮层（注释引用 / 正文引用选择器）共用的点击外部关闭监听：
 * 锚点二次点击先关闭并吞掉 450ms 内 click；面板内滚动不关闭；其余点外 / 滚轮 / resize 关闭。
 * Esc 的 onKey 由调用方自行注册与移除。
 */
function installRichPopoverDismiss(pop, close, opts = {}) {
  const anchorEl = opts.anchorEl || null
  const hitAnchor = el => !!(el && anchorEl && (el === anchorEl || (anchorEl.contains && anchorEl.contains(el))))
  const swallowAnchorClick = e => {
    if (hitAnchor(e.target)) {
      e.preventDefault(); e.stopPropagation()
      try { e.stopImmediatePropagation() } catch { /* ignore */ }
    }
  }
  const outside = e => {
    if (hitAnchor(e.target)) {
      close()
      document.addEventListener('click', swallowAnchorClick, true)
      setTimeout(() => document.removeEventListener('click', swallowAnchorClick, true), 450)
      e.preventDefault()
      return
    }
    if (!pop.contains(e.target)) close()
  }
  const onScroll = e => {
    const t = e.target
    if (t && t !== document && t !== window && pop.contains(t)) return
    close()
  }
  const onWheel = e => { if (!pop.contains(e.target)) close() }
  const onResize = () => close()
  return {
    attach() {
      document.addEventListener('mousedown', outside, true)
      document.addEventListener('scroll', onScroll, true)
      document.addEventListener('wheel', onWheel, { capture: true, passive: true })
      window.addEventListener('resize', onResize)
    },
    detach() {
      document.removeEventListener('mousedown', outside, true)
      document.removeEventListener('scroll', onScroll, true)
      document.removeEventListener('wheel', onWheel, true)
      window.removeEventListener('resize', onResize)
    },
  }
}

function closeRichCommentPopover() {
  if (S.transient.activeRichCommentCloser) { try { S.transient.activeRichCommentCloser() } catch { /* ignore */ } S.transient.activeRichCommentCloser = null }
  try { document.querySelectorAll('.wd-comment-pop').forEach(el => el.remove()) } catch { /* ignore */ }
}

function closeCommentCitationPicker() {
  if (S.transient.activeCommentCitePopCloser) { try { S.transient.activeCommentCitePopCloser() } catch { /* ignore */ } S.transient.activeCommentCitePopCloser = null }
  try { document.querySelectorAll('.wd-comment-cite-pop').forEach(el => el.remove()) } catch { /* ignore */ }
}

function openRichCommentPopover(anchorEl, handle = null, chapter, comment, opts = {}) {
  if (projectIsArchived()) { toast(tr('rich.projectIsArchivedReadOnly'), 'warn'); return }
  if (!chapter || !comment) return
  closeRichCommentPopover()
  closeRichCitePicker()
  closeCommentCitationPicker()
  const editing = !opts.isNew
  const pop = h('div', { class: 'wd-comment-pop', role: 'dialog', 'aria-label': editing ? tr('rich.editNote') : tr('editor.addNote') })

  // 旧数据迁移：没有结构化 doc 的注释从 body 生成（旧 [[cite:KEY]] 变成引用对象）
  try {
    const doc = commentDocOf(comment)
    if (doc) {
      const hadDoc = !!(comment.doc && comment.doc.type === 'doc')
      comment.doc = doc
      comment.body = commentDocMarkerText(doc)
      if (!hadDoc) { comment.updatedAt = new Date().toISOString(); scheduleSave() }
    }
  } catch { /* ignore */ }

  const editorMount = h('div', { class: 'wd-comment-pop-pm', 'aria-label': tr('rich.noteTextEditor') })
  const styleKey = S.data.project && S.data.project.citationStyle === 'apa' ? 'apa' : 'gb7714'
  let commentEditor = null

  const getResolvedEntry = () => {
    try {
      const map = resolveAllCommentCitations({ chapters: S.data.outline || [], refs: (S.data.refs || []).filter(r => r && r.status !== 'missing'), styleKey })
      return map.get(`${chapter.id}:${comment.id}`) || null
    } catch { return null }
  }

  const refreshCitationChips = () => {
    const entry = getResolvedEntry()
    const items = entry && Array.isArray(entry.items) ? entry.items : []
    try {
      editorMount.querySelectorAll('.wd-note-cite').forEach((el, i) => {
        const it = items[i]
        if (!it) { el.textContent = '[?]'; return }
        el.textContent = it.text
        el.setAttribute('data-form', it.form || 'full')
        const ref = (S.data.refs || []).find(r => r.key === it.refKey)
        if (ref) {
          const full = formatFullReference(ref, { styleKey, language: writingLanguageIsEnglish() ? 'en' : 'zh' })
          el.title = it.form === 'full' ? full : `${full}${it.locator ? ' · ' + it.locator : ''}`
        } else {
          el.title = it.text
        }
      })
    } catch { /* ignore */ }
    try {
      document.querySelectorAll(`[data-comment-render="${comment.id}"]`).forEach(el => {
        const text = entry ? entry.text : String(comment.body || '')
        el.textContent = text || tr('rich.emptyNoteClickEdit')
        el.classList.toggle('is-empty', !text.trim())
      })
    } catch { /* ignore */ }
    return entry
  }

  const onEditorChange = docJSON => {
    try { delete comment._pastedNew } catch { /* ignore */ }
    comment.doc = docJSON
    comment.body = commentDocMarkerText(docJSON)
    comment.updatedAt = new Date().toISOString()
    refreshCitationChips()
    scheduleSave()
  }

  commentEditor = mountCommentNoteEditor(editorMount, {
    doc: comment.doc,
    focusKey: 'comment-pop:' + comment.id,
    ariaLabel: tr('editor.commentContentAria', { n: Number(comment.marker) || 1 }),
    onChange: onEditorChange,
    onCitationClick: (node, nodePos) => {
      let anchor = null
      try { anchor = commentEditor && commentEditor.view ? commentEditor.view.nodeDOM(nodePos) : null } catch { anchor = null }
      if (!commentEditor) return
      openCommentCitationEditor(anchor || citeBtn, commentEditor, comment, chapter, { pos: nodePos, attrs: (node && node.attrs) || {} })
    },
  })

  if (!commentEditor) {
    // 运行时不可用时的最小兜底
    const ta = h('textarea', { class: 'wd-comment-pop-text', rows: '4', placeholder: tr('rich.writeNote'), value: comment.body || '' })
    ta.addEventListener('input', () => { comment.doc = null; comment.body = ta.value; comment.updatedAt = new Date().toISOString(); scheduleSave() })
    editorMount.appendChild(ta)
  }

  let closed = false
  const close = (fromOutside = false) => {
    if (closed) return
    closed = true
    closeCommentCitationPicker()
    try { if (commentEditor) commentEditor.destroy() } catch { /* ignore */ }
    try { if (ro) ro.disconnect() } catch { /* ignore */ }
    pop.remove()
    document.removeEventListener('mousedown', outside, true)
    document.removeEventListener('keydown', onKey, true)
    document.removeEventListener('scroll', onScroll, true)
    document.removeEventListener('wheel', onWheel, true)
    window.removeEventListener('resize', onResize)
    if (S.transient.activeRichCommentCloser === close) S.transient.activeRichCommentCloser = null
    const empty = commentDocIsEmpty(comment.doc)
    // 新建后未填写任何内容就关闭：清理标记与空注释
    if (opts.isNew && empty) {
      try {
        const marker = Number(comment.marker) || 0
        chapter.comments = commentsOf(chapter).filter(c => c.id !== comment.id)
        if (!chapter.comments.length) delete chapter.comments
        if (handle) {
          removeRichEditorMarkerByAttrs(handle, 'comment_ref', { marker })
          if (typeof opts.renumberChapter === 'function') opts.renumberChapter(chapter, handle)
        } else if (marker > 0) {
          const draft = String(chapter.draft || '')
          const at = draft.indexOf(`[^${marker}]`)
          if (at >= 0) chapter.draft = draft.slice(0, at) + draft.slice(at + `[^${marker}]`.length)
          renumberChapterComments(chapter)
          refreshDraftMeta()
        }
        scheduleSave()
      } catch { /* ignore */ }
    } else {
      scheduleSave()
    }
    try { refreshCommentCommitUI(chapter) } catch { /* ignore */ }
    if (fromOutside && handle && typeof handle.focus === 'function') { try { handle.focus() } catch { /* ignore */ } }
  }
  const hitAnchor = el => !!(el && anchorEl && (el === anchorEl || (anchorEl.contains && anchorEl.contains(el))))
  const isNested = el => !!(el && el.closest && el.closest('.wd-comment-cite-pop, .wd-rich-cite-pop:not(.wd-comment-pop)'))
  const swallowAnchorClick = e => {
    if (hitAnchor(e.target)) {
      e.preventDefault(); e.stopPropagation()
      try { e.stopImmediatePropagation() } catch { /* ignore */ }
    }
  }
  const outside = e => {
    if (isNested(e.target)) return
    if (hitAnchor(e.target)) {
      close(false)
      document.addEventListener('click', swallowAnchorClick, true)
      setTimeout(() => document.removeEventListener('click', swallowAnchorClick, true), 450)
      e.preventDefault()
      return
    }
    if (!pop.contains(e.target)) close(true)
  }
  const onScroll = e => {
    const t = e.target
    if (t && t !== document && t !== window && (pop.contains(t) || (t.closest && t.closest('.wd-comment-cite-pop, .wd-rich-cite-pop:not(.wd-comment-pop)')))) return
    close(false)
  }
  const onWheel = e => { if (!isNested(e.target) && !pop.contains(e.target)) close(false) }
  const onResize = () => close(false)
  const onKey = e => {
    if (e.key !== 'Escape' || e.isComposing) return
    // 注释里的文献选择器打开时，Esc 先只关闭那一层
    if (document.querySelector('.wd-comment-cite-pop')) return
    e.preventDefault()
    close(true)
  }

  pop.appendChild(h('div', { class: 'wd-comment-pop-head' },
    h('span', { class: 'wd-comment-pop-title' }, (editing ? tr('editor.editCommentNum', { n: Number(comment.marker) || 1 }) : tr('editor.addCommentNum', { n: Number(comment.marker) || 1 }))),
    h('span', { class: 'grow' }),
    h('button', { type: 'button', class: 'wd-comment-pop-x', title: tr('lib.detail.closeEsc'), 'aria-label': tr('rich.closeNoteCard'), onClick: () => close(true) }, ic('close', 13)),
  ))
  if (comment.quote) pop.appendChild(h('div', { class: 'wd-comment-pop-quote', title: comment.quote }, comment.quote))
  pop.appendChild(editorMount)
  const citeBtn = h('button', { type: 'button', class: 'wd-linkbtn', title: tr('rich.insertStructuredCitationNotePage'), disabled: !commentEditor ? 'disabled' : null }, tr('lib.material.citations'))
  citeBtn.addEventListener('click', e => {
    e.stopPropagation()
    if (!commentEditor) return
    openCommentCitationEditor(citeBtn, commentEditor, comment, chapter)
  })
  pop.appendChild(h('div', { class: 'wd-comment-pop-foot' },
    citeBtn,
    h('span', { class: 'grow' }),
    h('button', { type: 'button', class: 'wd-btn wd-btn-sm wd-btn-primary', onClick: () => close(true) }, editing ? tr('lib.detail.done') : tr('rich.saveNote')),
  ))

  document.body.appendChild(pop)
  refreshCitationChips()
  const reposition = () => { if (!closed) positionCommentPopover(pop, anchorEl) }
  reposition()
  let ro = null
  try {
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(reposition)
      ro.observe(pop)
    }
  } catch { ro = null }
  S.transient.activeRichCommentCloser = close
  setTimeout(() => {
    if (closed) return
    document.addEventListener('mousedown', outside, true)
    document.addEventListener('keydown', onKey, true)
    document.addEventListener('scroll', onScroll, true)
    document.addEventListener('wheel', onWheel, { capture: true, passive: true })
    window.addEventListener('resize', onResize)
    // 工具条 withTarget 会在点击回调结束后把焦点还给编辑器，这里延后一帧把焦点放到注释编辑器
    try {
      if (commentEditor) commentEditor.focus()
      else { const ta = editorMount.querySelector('textarea'); if (ta) ta.focus() }
    } catch { /* ignore */ }
  }, 0)
}

/** 注释内引用对象的选择器：单选文献 + 可选定位（页码/章节）；编辑时支持保存与删除。 */
function openCommentCitationEditor(anchorEl, commentEditor, comment, chapter, edit = null) {
  if (!commentEditor) return
  closeCommentCitationPicker()
  const refs = Array.isArray(S.data.refs) ? S.data.refs.filter(r => r && r.status !== 'missing') : []
  if (!refs.length) { toast(tr('editor.referencePoolIsEmptyGo'), 'warn'); return }
  const editing = !!(edit && edit.pos >= 0)
  const prevAttrs = editing ? (edit.attrs || {}) : {}
  const pop = h('div', { class: 'wd-comment-cite-pop', role: 'dialog', 'aria-label': editing ? tr('rich.editNoteCitation') : tr('rich.insertCitationNote') })
  let closed = false
  let dismiss = null
  const close = () => {
    if (closed) return
    closed = true
    pop.remove()
    if (dismiss) dismiss.detach()
    document.removeEventListener('keydown', onKey, true)
    if (S.transient.activeCommentCitePopCloser === close) S.transient.activeCommentCitePopCloser = null
  }
  dismiss = installRichPopoverDismiss(pop, close, { anchorEl })
  const onKey = e => { if (e.key === 'Escape' && !e.isComposing) { e.preventDefault(); close() } }
  S.transient.activeCommentCitePopCloser = close

  pop.appendChild(h('div', { class: 'wd-rich-cite-head' }, editing ? tr('rich.editNoteCitation') : tr('rich.insertCitationNote')))
  const body = h('div', { class: 'wd-rich-cite-body' })
  pop.appendChild(body)
  const locatorIn = h('input', {
    type: 'text', class: 'wd-comment-locator-in', placeholder: tr('rich.eGP'), maxlength: '80',
    value: editing ? String(prevAttrs.locator || '') : '', 'aria-label': tr('rich.citationLocatorPageSectionOptional'),
  })
  body.appendChild(h('label', { class: 'wd-comment-locator' }, h('span', null, tr('rich.locatorPageSectionOptional')), locatorIn))

  const footCount = h('span', { class: 'wd-rich-cite-count' }, '')
  const delBtn = editing ? h('button', { type: 'button', class: 'wd-linkbtn wd-danger' }, tr('rich.removeCitation')) : null
  const confirmBtn = h('button', { type: 'button', class: 'wd-btn wd-btn-sm wd-btn-primary', disabled: 'disabled' }, editing ? tr('rich.saveCitation') : tr('board.insertCitation'))
  let sel = null
  const syncFoot = () => {
    const keys = sel ? sel.keys : []
    const key = keys[0] || ''
    if (key) {
      const ref = refs.find(r => r.key === key)
      footCount.textContent = (ref ? tr('editor.selectedCiteTitle', { title: ref.title || key }) : tr('rich.referenceSelected'))
      footCount.title = footCount.textContent
      confirmBtn.removeAttribute('disabled')
    } else {
      footCount.textContent = tr('rich.chooseReference')
      confirmBtn.setAttribute('disabled', 'disabled')
    }
  }
  const confirm = () => {
    const keys = sel ? sel.keys : []
    const key = keys[0] || ''
    if (!key) return
    const locator = String(locatorIn.value || '').trim()
    const attrs = { refKey: key, locator, override: prevAttrs.override || '' }
    if (editing) commentEditor.updateCitation(edit.pos, attrs)
    else commentEditor.insertCitation(attrs)
    close()
    commentEditor.focus()
  }
  sel = buildRefMultiPicker(body, refs, {
    single: true,
    initialKeys: editing && prevAttrs.refKey ? [String(prevAttrs.refKey)] : [],
    onChange: syncFoot, onEnter: confirm, onEscape: close,
  })
  locatorIn.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); confirm() }
    else if (e.key === 'Escape' && !e.isComposing) { e.preventDefault(); close(); commentEditor.focus() }
  })
  confirmBtn.addEventListener('click', confirm)
  if (delBtn) delBtn.addEventListener('click', () => {
    commentEditor.removeCitation(edit.pos)
    close()
    commentEditor.focus()
  })
  const foot = h('div', { class: 'wd-rich-cite-foot' }, footCount, h('span', { class: 'grow' }), delBtn, confirmBtn)
  pop.appendChild(foot)
  syncFoot()
  document.body.appendChild(pop)
  try {
    const r = anchorEl && anchorEl.getBoundingClientRect ? anchorEl.getBoundingClientRect() : { left: 80, top: 120, bottom: 144 }
    const w = pop.offsetWidth || 360
    const ph = pop.offsetHeight || 420
    pop.style.left = `${Math.round(Math.max(8, Math.min(r.left, window.innerWidth - w - 8)))}px`
    const top = r.bottom + 6
    pop.style.top = `${Math.round(top + ph > window.innerHeight - 8 ? Math.max(8, r.top - ph - 6) : top)}px`
  } catch { /* ignore */ }
  setTimeout(() => {
    if (closed) return
    dismiss.attach()
    document.addEventListener('keydown', onKey, true)
    if (sel) sel.focusSearch()
  }, 0)
}

function closeRichCitePicker() {
  { try { closeRichInlineCitePop() } catch { /* ignore */ } }
  if (S.transient.activeRichCiteCloser) { try { S.transient.activeRichCiteCloser() } catch { /* ignore */ } S.transient.activeRichCiteCloser = null }
  const old = document.querySelector('.wd-rich-cite-pop')
  if (old) old.remove()
}

/** 外部文献多选列表：搜索 + 勾选（可多选，保持勾选顺序）+ 返回已选 key。 */
function buildRefMultiPicker(parent, refs, opts = {}) {
  const picked = []
  for (const k of opts.initialKeys || []) if (k && !picked.includes(k)) picked.push(k)
  const renderList = () => {
    list.innerHTML = ''
    const q = String(search.value || '').trim().toLowerCase()
    const matched = refs.filter(ref => {
      if (!q) return true
      const text = `${ref.title || ''} ${(ref.creators || []).map(c => `${c.lastName || ''} ${c.firstName || ''} ${c.name || ''}`).join(' ')} ${ref.date || ''} ${ref.publication || ''} ${ref.key || ''}`.toLowerCase()
      return text.includes(q)
    })
    const shown = matched.slice(0, 80)
    if (!shown.length) {
      list.appendChild(h('div', { class: 'wd-rich-cite-empty' }, tr('lib.material.noMatchingReferences')))
      return
    }
    for (const ref of shown) {
      const key = String(ref.key || '')
      const on = picked.includes(key)
      list.appendChild(h('button', {
        type: 'button', class: 'wd-rich-cite-item wd-multi' + (on ? ' picked' : ''), role: 'option', 'aria-selected': String(on),
        onMousedown: e => e.preventDefault(),
        onClick: () => {
          const i = picked.indexOf(key)
          if (opts.single) {
            picked.length = 0
            if (i < 0 && key) picked.push(key)
            else if (i >= 0 && key && !opts.allowEmpty) picked.push(key)
          } else if (i >= 0) picked.splice(i, 1)
          else if (key) picked.push(key)
          renderList()
          if (opts.onChange) opts.onChange()
        },
      },
        h('span', { class: 'wd-rich-cite-check' + (on ? ' on' : '') }, on ? ic('check', 11) : null),
        h('span', { class: 'wd-rich-cite-txt' },
          h('span', { class: 't' }, ref.title || ref.key || tr('lib.material.untitledReference')),
          h('span', { class: 's' }, `${(ref.creators || []).map(c => c.lastName || c.name || '').filter(Boolean).slice(0, 2).join(', ') || tr('lib.material.anon')} · ${ref.date || 'n.d.'}`),
        ),
      ))
    }
    if (matched.length > shown.length) list.appendChild(h('div', { class: 'wd-rich-cite-morefaint' }, tr('editor.moreRefsNarrowHint', { n: matched.length - shown.length })))
  }
  const search = h('input', {
    type: 'search', class: 'wd-rich-cite-search', placeholder: tr('rich.searchTitleAuthorYear'),
    'aria-label': tr('lib.material.searchReferences'), autocomplete: 'off',
  })
  search.addEventListener('input', renderList)
  search.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.isComposing && picked.length && opts.onEnter) { e.preventDefault(); opts.onEnter() }
    if (e.key === 'Escape' && !e.isComposing && opts.onEscape) { e.preventDefault(); opts.onEscape() }
  })
  const list = h('div', { class: 'wd-rich-cite-list', role: 'listbox', 'aria-multiselectable': opts.single ? 'false' : 'true', 'aria-label': opts.single ? tr('rich.externalReference') : tr('rich.externalReferencesMultiSelect') })
  parent.appendChild(search)
  parent.appendChild(list)
  renderList()
  return {
    get keys() { return picked.slice() },
    renderList,
    focusSearch() { try { search.focus() } catch { /* ignore */ } },
  }
}


/** 清掉页面上的统一拖拽虚影（快速落点 / 取消拖拽都调用；正常也会在下一拍自动移除）。 */
function clearWDDragGhost() {
  try {
    if (typeof document === 'undefined') return
    const ghosts = document.querySelectorAll ? document.querySelectorAll('.wd-drag-ghost') : []
    for (const el of Array.from(ghosts || [])) {
      try { if (typeof el.remove === 'function') el.remove(); else if (el.parentNode) el.parentNode.removeChild(el) } catch { /* ignore */ }
    }
  } catch { /* ignore */ }
}

/**
 * 统一拖拽虚影：把整张右栏卡片换成小号纸签「图标 + 类型 + 短标题」。
 * 通过 setDragImage 的偏移把虚影放到鼠标上方（顶部不够时放下方）、右侧（靠右时放左侧），
 * 让落点光标和提示气泡始终露在外面，不被卡片虚影遮住。
 */
function setWDDragGhost(e, opts = {}) {
  if (typeof document === 'undefined' || !document.body || !e || !e.dataTransfer) return null
  let ghost = null
  try {
    const o = opts || {}
    const label = String(o.label || '').replace(/\s+/g, ' ').trim()
    ghost = document.createElement('div')
    ghost.className = 'wd-drag-ghost'
    ghost.setAttribute('data-drag-kind', String(o.kind || ''))
    ghost.setAttribute('aria-hidden', 'true')
    if (o.icon) ghost.appendChild(h('span', { class: 'wd-drag-ghost-ic' }, ic(o.icon, 13)))
    if (o.typeLabel) ghost.appendChild(h('span', { class: 'wd-drag-ghost-type' }, o.typeLabel))
    if (label) ghost.appendChild(h('span', { class: 'wd-drag-ghost-label' }, label))
    document.body.appendChild(ghost)
    let gw = 148
    let gh = 28
    try {
      const rect = ghost.getBoundingClientRect ? ghost.getBoundingClientRect() : null
      if (rect && rect.width > 0 && rect.height > 0) { gw = Math.min(200, rect.width); gh = rect.height }
    } catch { /* ignore */ }
    const vw = (typeof window !== 'undefined' && Number(window.innerWidth)) || 1200
    const cx = Number(e.clientX) || 0
    const cy = Number(e.clientY) || 0
    // 光标在视口顶部附近（放不下上方）时改放下方；右侧空间不够时放左侧。
    const above = cy >= gh + 24
    const rightSide = cx + gw + 24 <= vw
    const offsetX = rightSide ? -14 : Math.round(gw + 14)
    const offsetY = above ? Math.round(gh + 14) : -14
    try {
      if (typeof e.dataTransfer.setDragImage === 'function') e.dataTransfer.setDragImage(ghost, offsetX, offsetY)
    } catch { /* ignore */ }
    setTimeout(clearWDDragGhost, 0)
    return ghost
  } catch {
    try { if (ghost) { if (typeof ghost.remove === 'function') ghost.remove(); else if (ghost.parentNode) ghost.parentNode.removeChild(ghost) } } catch { /* ignore */ }
    return null
  }
}

/** 隐藏拖放定位光标、落点说明气泡、拖拽虚影、编辑框高亮与夹注落点高亮。 */
function hideMaterialDropCaret() {
  try { const el = S.transient.wdDropCaretEl; if (el) { if (typeof el.remove === 'function') el.remove(); else if (el.parentNode) el.parentNode.removeChild(el) } } catch { /* ignore */ }
  S.transient.wdDropCaretEl = null
  try { const el = S.transient.wdDropHintEl; if (el) { if (typeof el.remove === 'function') el.remove(); else if (el.parentNode) el.parentNode.removeChild(el) } } catch { /* ignore */ }
  S.transient.wdDropHintEl = null
  clearWDDragGhost()
  try {
    if (typeof document !== 'undefined') {
      document.querySelectorAll('.wd-rd-cite.is-cite-drop').forEach(el => el.classList.remove('is-cite-drop'))
      document.querySelectorAll('.wd-rich-pm.is-material-drop').forEach(el => el.classList.remove('is-material-drop'))
    }
  } catch { /* ignore */ }
}

/** 在拖放落点画一根带端点的竖直落点线；提示气泡放在插入行下方（底部不够时翻到上方），不盖住正文和光标。 */
function showMaterialDropCaretAt(x, top, height, hint) {
  if (typeof document === 'undefined') return
  try {
    if (!S.transient.wdDropCaretEl) {
      S.transient.wdDropCaretEl = document.createElement('div')
      S.transient.wdDropCaretEl.className = 'wd-drop-caret'
      S.transient.wdDropCaretEl.setAttribute('aria-hidden', 'true')
      document.body.appendChild(S.transient.wdDropCaretEl)
    }
    const h = Math.max(16, Math.round(height || 18))
    S.transient.wdDropCaretEl.style.left = Math.round(x) + 'px'
    S.transient.wdDropCaretEl.style.top = Math.round(top) + 'px'
    S.transient.wdDropCaretEl.style.height = h + 'px'
    S.transient.wdDropCaretEl.style.display = 'block'
    const text = String(hint || '').trim()
    if (text) {
      if (!S.transient.wdDropHintEl) {
        S.transient.wdDropHintEl = document.createElement('div')
        S.transient.wdDropHintEl.className = 'wd-drop-hint'
        S.transient.wdDropHintEl.setAttribute('aria-hidden', 'true')
        document.body.appendChild(S.transient.wdDropHintEl)
      }
      const hintEl = S.transient.wdDropHintEl
      hintEl.textContent = text
      hintEl.style.display = 'block'
      hintEl.style.visibility = 'hidden'
      hintEl.style.left = '0px'
      hintEl.style.top = '0px'
      let hw = 0
      let hh = 0
      try { hw = Number(hintEl.offsetWidth) || 0; hh = Number(hintEl.offsetHeight) || 0 } catch { hw = 0; hh = 0 }
      if (!hw) hw = Math.min(260, Math.max(80, text.length * 9 + 28))
      if (!hh) hh = 24
      const vw = (typeof window !== 'undefined' && Number(window.innerWidth)) || 1200
      const vh = (typeof window !== 'undefined' && Number(window.innerHeight)) || 800
      const hx = Math.max(8, Math.min(Math.round(x - 2), Math.round(vw - hw - 8)))
      let hy = Math.round(top + h + 6)
      if (hy + hh > vh - 6) hy = Math.max(6, Math.round(top - hh - 6))
      hintEl.style.left = hx + 'px'
      hintEl.style.top = hy + 'px'
      hintEl.style.visibility = ''
    } else if (S.transient.wdDropHintEl) {
      S.transient.wdDropHintEl.style.display = 'none'
    }
  } catch { /* ignore */ }
}
