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

function openRichCommentPopover(anchorEl, handle = null, chapter, comment, opts = {}) {
  if (!chapter || !comment) return
  closeRichCommentPopover()
  closeRichCitePicker()
  closeCommentCitationPicker()
  const editing = !opts.isNew
  const pop = h('div', { class: 'wd-comment-pop', role: 'dialog', 'aria-label': editing ? '编辑注释' : '添加注释' })

  // 旧数据迁移：没有结构化 doc 的注释从 body 生成（旧 [[cite:KEY]] 变成引用对象）
  try {
    const doc = typeof commentDocOf === 'function' ? commentDocOf(comment) : null
    if (doc) {
      const hadDoc = !!(comment.doc && comment.doc.type === 'doc')
      comment.doc = doc
      if (typeof commentDocMarkerText === 'function') comment.body = commentDocMarkerText(doc)
      if (!hadDoc) { comment.updatedAt = new Date().toISOString(); if (typeof scheduleSave === 'function') scheduleSave() }
    }
  } catch { /* ignore */ }

  const editorMount = h('div', { class: 'wd-comment-pop-pm', 'aria-label': '注释正文编辑器' })
  const styleKey = S.data.project && S.data.project.citationStyle === 'apa' ? 'apa' : 'gb7714'
  let commentEditor = null

  const getResolvedEntry = () => {
    try {
      if (typeof resolveAllCommentCitations !== 'function') return null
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
        if (ref && typeof formatFullReference === 'function') {
          const full = formatFullReference(ref, { styleKey })
          el.title = it.form === 'full' ? full : `${full}${it.locator ? ' · ' + it.locator : ''}`
        } else {
          el.title = it.text
        }
      })
    } catch { /* ignore */ }
    try {
      document.querySelectorAll(`[data-comment-render="${comment.id}"]`).forEach(el => {
        const text = entry ? entry.text : String(comment.body || '')
        el.textContent = text || '（空注释，点击编辑）'
        el.classList.toggle('is-empty', !text.trim())
      })
    } catch { /* ignore */ }
    return entry
  }

  const onEditorChange = docJSON => {
    try { delete comment._pastedNew } catch { /* ignore */ }
    comment.doc = docJSON
    if (typeof commentDocMarkerText === 'function') comment.body = commentDocMarkerText(docJSON)
    comment.updatedAt = new Date().toISOString()
    refreshCitationChips()
    if (typeof scheduleSave === 'function') scheduleSave()
  }

  commentEditor = typeof mountCommentNoteEditor === 'function' ? mountCommentNoteEditor(editorMount, {
    doc: comment.doc,
    focusKey: 'comment-pop:' + comment.id,
    ariaLabel: `注释 ${Number(comment.marker) || 1} 的内容`,
    onChange: onEditorChange,
    onCitationClick: (node, nodePos) => {
      let anchor = null
      try { anchor = commentEditor && commentEditor.view ? commentEditor.view.nodeDOM(nodePos) : null } catch { anchor = null }
      if (!commentEditor) return
      openCommentCitationEditor(anchor || citeBtn, commentEditor, comment, chapter, { pos: nodePos, attrs: (node && node.attrs) || {} })
    },
  }) : null

  if (!commentEditor) {
    // 运行时不可用时的最小兜底
    const ta = h('textarea', { class: 'wd-comment-pop-text', rows: '4', placeholder: '写注释内容…', value: comment.body || '' })
    ta.addEventListener('input', () => { comment.doc = null; comment.body = ta.value; comment.updatedAt = new Date().toISOString(); if (typeof scheduleSave === 'function') scheduleSave() })
    editorMount.appendChild(ta)
  }

  const check = h('input', { type: 'checkbox', checked: comment.exportable !== false })
  check.addEventListener('change', () => {
    comment.exportable = !!check.checked
    comment.updatedAt = new Date().toISOString()
    if (typeof scheduleSave === 'function') scheduleSave()
    try { if (typeof refreshCommentCommitUI === 'function') refreshCommentCommitUI(chapter) } catch { /* ignore */ }
  })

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
    if (activeRichCommentCloser === close) activeRichCommentCloser = null
    const empty = typeof commentDocIsEmpty === 'function' ? commentDocIsEmpty(comment.doc) : !String(comment.body || '').trim()
    // 新建后未填写任何内容就关闭：清理标记与空注释
    if (opts.isNew && empty) {
      try {
        const marker = Number(comment.marker) || 0
        chapter.comments = commentsOf(chapter).filter(c => c.id !== comment.id)
        if (!chapter.comments.length) delete chapter.comments
        if (handle) {
          removeRichEditorMarkerByAttrs(handle, 'comment_ref', { marker })
          renumberRichChapter(chapter, handle)
        } else if (marker > 0) {
          const draft = String(chapter.draft || '')
          const at = draft.indexOf(`[^${marker}]`)
          if (at >= 0) chapter.draft = draft.slice(0, at) + draft.slice(at + `[^${marker}]`.length)
          if (typeof renumberChapterComments === 'function') renumberChapterComments(chapter)
          if (typeof refreshDraftMeta === 'function') refreshDraftMeta()
        }
        if (typeof scheduleSave === 'function') scheduleSave()
      } catch { /* ignore */ }
    } else if (typeof scheduleSave === 'function') {
      scheduleSave()
    }
    try { if (typeof refreshCommentCommitUI === 'function') refreshCommentCommitUI(chapter) } catch { /* ignore */ }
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
    h('span', { class: 'wd-comment-pop-title' }, editing ? `编辑注释 · [${Number(comment.marker) || 1}]` : `添加注释 · [${Number(comment.marker) || 1}]`),
    h('span', { class: 'grow' }),
    h('button', { type: 'button', class: 'wd-comment-pop-x', title: '关闭（Esc）', 'aria-label': '关闭注释卡片', onClick: () => close(true) }, ic('close', 13)),
  ))
  if (comment.quote) pop.appendChild(h('div', { class: 'wd-comment-pop-quote', title: comment.quote }, comment.quote))
  pop.appendChild(editorMount)
  const citeBtn = h('button', { type: 'button', class: 'wd-linkbtn', title: '在注释中插入结构化文献引用（可填页码/章节）', disabled: !commentEditor ? 'disabled' : null }, '引用')
  citeBtn.addEventListener('click', e => {
    e.stopPropagation()
    if (!commentEditor) return
    openCommentCitationEditor(citeBtn, commentEditor, comment, chapter)
  })
  pop.appendChild(h('div', { class: 'wd-comment-pop-foot' },
    h('label', { class: 'wd-comment-export', title: '勾选：导出脚注 / 尾注时输出这条注释；取消勾选：只作个人备忘，不参与导出' }, check, '可导出'),
    citeBtn,
    h('span', { class: 'grow' }),
    h('button', { type: 'button', class: 'wd-btn wd-btn-sm wd-btn-primary', onClick: () => close(true) }, editing ? '完成' : '保存注释'),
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
  activeRichCommentCloser = close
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
  if (!refs.length) { toast('项目文献池为空，请先到「笔记」视图的「引用」里同步', 'warn'); return }
  const editing = !!(edit && edit.pos >= 0)
  const prevAttrs = editing ? (edit.attrs || {}) : {}
  const pop = h('div', { class: 'wd-comment-cite-pop', role: 'dialog', 'aria-label': editing ? '编辑注释引用' : '在注释中插入文献引用' })
  let closed = false
  const close = () => {
    if (closed) return
    closed = true
    pop.remove()
    document.removeEventListener('mousedown', outside, true)
    document.removeEventListener('keydown', onKey, true)
    document.removeEventListener('scroll', onScroll, true)
    document.removeEventListener('wheel', onWheel, true)
    window.removeEventListener('resize', onResize)
    if (activeCommentCitePopCloser === close) activeCommentCitePopCloser = null
  }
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
  const onKey = e => { if (e.key === 'Escape' && !e.isComposing) { e.preventDefault(); close() } }
  activeCommentCitePopCloser = close

  pop.appendChild(h('div', { class: 'wd-rich-cite-head' }, editing ? '编辑注释引用' : '在注释中插入文献引用'))
  const body = h('div', { class: 'wd-rich-cite-body' })
  pop.appendChild(body)
  const locatorIn = h('input', {
    type: 'text', class: 'wd-comment-locator-in', placeholder: '例如：第 12 页 / p. 12', maxlength: '80',
    value: editing ? String(prevAttrs.locator || '') : '', 'aria-label': '引用定位（页码或章节，可选）',
  })
  body.appendChild(h('label', { class: 'wd-comment-locator' }, h('span', null, '定位（页码/章节，可选）'), locatorIn))

  const footCount = h('span', { class: 'wd-rich-cite-count' }, '')
  const delBtn = editing ? h('button', { type: 'button', class: 'wd-linkbtn wd-danger' }, '删除引用') : null
  const confirmBtn = h('button', { type: 'button', class: 'wd-btn wd-btn-sm wd-btn-primary', disabled: 'disabled' }, editing ? '保存引用' : '插入引用')
  let sel = null
  const syncFoot = () => {
    const keys = sel ? sel.keys : []
    const key = keys[0] || ''
    if (key) {
      const ref = refs.find(r => r.key === key)
      footCount.textContent = ref ? `已选：${ref.title || key}` : '已选 1 篇'
      footCount.title = footCount.textContent
      confirmBtn.removeAttribute('disabled')
    } else {
      footCount.textContent = '请选择一篇文献'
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
    else if (e.key === 'Escape') { e.preventDefault(); close(); commentEditor.focus() }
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
    document.addEventListener('mousedown', outside, true)
    document.addEventListener('keydown', onKey, true)
    document.addEventListener('scroll', onScroll, true)
    document.addEventListener('wheel', onWheel, { capture: true, passive: true })
    window.addEventListener('resize', onResize)
    if (sel) sel.focusSearch()
  }, 0)
}

let activeRichCiteCloser = null
function closeRichCitePicker() {
  if (typeof closeRichInlineCitePop === 'function') { try { closeRichInlineCitePop() } catch { /* ignore */ } }
  if (typeof activeRichCiteCloser === 'function') { try { activeRichCiteCloser() } catch { /* ignore */ } activeRichCiteCloser = null }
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
      list.appendChild(h('div', { class: 'wd-rich-cite-empty' }, '没有匹配的文献'))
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
          h('span', { class: 't' }, ref.title || ref.key || '未命名文献'),
          h('span', { class: 's' }, `${(ref.creators || []).map(c => c.lastName || c.name || '').filter(Boolean).slice(0, 2).join(', ') || '佚名'} · ${ref.date || 'n.d.'}`),
        ),
      ))
    }
    if (matched.length > shown.length) list.appendChild(h('div', { class: 'wd-rich-cite-morefaint' }, `还有 ${matched.length - shown.length} 篇，输入关键词缩小范围`))
  }
  const search = h('input', {
    type: 'search', class: 'wd-rich-cite-search', placeholder: '搜索文献标题、作者、年份…',
    'aria-label': '搜索文献', autocomplete: 'off',
  })
  search.addEventListener('input', renderList)
  search.addEventListener('keydown', e => {
    if (e.key === 'Enter' && picked.length && opts.onEnter) { e.preventDefault(); opts.onEnter() }
    if (e.key === 'Escape' && opts.onEscape) { e.preventDefault(); opts.onEscape() }
  })
  const list = h('div', { class: 'wd-rich-cite-list', role: 'listbox', 'aria-multiselectable': opts.single ? 'false' : 'true', 'aria-label': opts.single ? '外部文献' : '外部文献（可多选）' })
  parent.appendChild(search)
  parent.appendChild(list)
  renderList()
  return {
    get keys() { return picked.slice() },
    renderList,
    focusSearch() { try { search.focus() } catch { /* ignore */ } },
  }
}

let wdDropCaretEl = null
let wdDropHintEl = null

/** 隐藏拖放定位光标、落点说明气泡、编辑框高亮与夹注落点高亮。 */
function hideMaterialDropCaret() {
  try { if (wdDropCaretEl && wdDropCaretEl.parentNode) wdDropCaretEl.parentNode.removeChild(wdDropCaretEl) } catch { /* ignore */ }
  wdDropCaretEl = null
  try { if (wdDropHintEl && wdDropHintEl.parentNode) wdDropHintEl.parentNode.removeChild(wdDropHintEl) } catch { /* ignore */ }
  wdDropHintEl = null
  try {
    if (typeof document !== 'undefined') {
      document.querySelectorAll('.wd-rd-cite.is-cite-drop').forEach(el => el.classList.remove('is-cite-drop'))
      document.querySelectorAll('.wd-rich-pm.is-material-drop').forEach(el => el.classList.remove('is-material-drop'))
    }
  } catch { /* ignore */ }
}

/** 在拖放落点画一根闪烁的竖直光标（和文字插入光标一致的定位提示）；hint 非空时在旁边显示「插入笔记全文 · N 字」气泡。 */
function showMaterialDropCaretAt(x, top, height, hint) {
  if (typeof document === 'undefined') return
  try {
    if (!wdDropCaretEl) {
      wdDropCaretEl = document.createElement('div')
      wdDropCaretEl.className = 'wd-drop-caret'
      wdDropCaretEl.setAttribute('aria-hidden', 'true')
      document.body.appendChild(wdDropCaretEl)
    }
    const h = Math.max(14, Math.round(height || 18))
    wdDropCaretEl.style.left = Math.round(x) + 'px'
    wdDropCaretEl.style.top = Math.round(top) + 'px'
    wdDropCaretEl.style.height = h + 'px'
    wdDropCaretEl.style.display = 'block'
    const text = String(hint || '').trim()
    if (text) {
      if (!wdDropHintEl) {
        wdDropHintEl = document.createElement('div')
        wdDropHintEl.className = 'wd-drop-hint'
        wdDropHintEl.setAttribute('aria-hidden', 'true')
        document.body.appendChild(wdDropHintEl)
      }
      wdDropHintEl.textContent = text
      wdDropHintEl.style.left = Math.round(x + 10) + 'px'
      wdDropHintEl.style.top = Math.max(4, Math.round(top - 2)) + 'px'
      wdDropHintEl.style.display = 'block'
    } else if (wdDropHintEl) {
      wdDropHintEl.style.display = 'none'
    }
  } catch { /* ignore */ }
}

function openRichReferencePicker(anchorEl, handle, chapter, edit = null) {
  closeRichCommentPopover()
  closeRichCitePicker()
  const editing = !!(edit && edit.pos >= 0)
  const refs = Array.isArray(S.data.refs) ? S.data.refs.filter(r => r && r.status !== 'missing') : []
  const flat = flatten(S.data.outline || [])
  const nums = numberingOf(S.data.outline || [])
  const styleKey = S.data.project && S.data.project.citationStyle === 'apa' ? 'apa' : 'gb7714'
  const isApa = styleKey === 'apa'
  const pop = h('div', { class: 'wd-rich-cite-pop wd-rich-ref-pop', role: 'listbox', 'aria-label': editing ? '编辑引用' : '插入引用' })
  let closed = false
  const close = () => {
    if (closed) return
    closed = true
    pop.remove()
    document.removeEventListener('mousedown', outside, true)
    document.removeEventListener('keydown', onKey, true)
    document.removeEventListener('scroll', onScroll, true)
    document.removeEventListener('wheel', onWheel, true)
    window.removeEventListener('resize', onResize)
    if (activeRichCiteCloser === close) activeRichCiteCloser = null
    try { if (anchorEl && anchorEl.setAttribute) anchorEl.setAttribute('aria-expanded', 'false') } catch { /* ignore */ }
  }
  const hitAnchor = el => !!(el && anchorEl && (el === anchorEl || (anchorEl.contains && anchorEl.contains(el))))
  const swallowAnchorClick = e => {
    if (hitAnchor(e.target)) {
      e.preventDefault()
      e.stopPropagation()
      try { e.stopImmediatePropagation() } catch { /* ignore */ }
    }
  }
  const outside = e => {
    if (hitAnchor(e.target)) {
      // 再次点击同一引用（或再次点工具栏按钮）：关闭卡片，并吞掉随后的 click，避免又立刻重新打开。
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
  const onKey = e => { if (e.key === 'Escape') { e.preventDefault(); close() } }
  activeRichCiteCloser = close
  pop.appendChild(h('div', { class: 'wd-rich-cite-head' }, editing ? '编辑引用' : '插入引用'))

  const body = h('div', { class: 'wd-rich-cite-body' })
  const footCount = h('span', { class: 'wd-rich-cite-count' }, '')
  const insertBtn = h('button', { type: 'button', class: 'wd-btn wd-btn-sm wd-btn-primary', disabled: 'disabled' }, editing ? '保存引用' : '插入引用')

  let sel = null

  // 引用文字与定位（参考 Zotero Word 插件）：页码范围 + 前后文字；作者—年份制下前后文字都写在括号内
  const prefixIn = h('input', { type: 'text', class: 'wd-rich-cite-textin', placeholder: isApa ? '例如：参见 ' : '例如：参见 ', maxlength: '120', value: editing ? String(edit.prefix || '') : '', 'aria-label': isApa ? '括号内前缀文字（可选）' : '引用前文字（可选）' })
  const suffixIn = h('input', { type: 'text', class: 'wd-rich-cite-textin', placeholder: isApa ? '例如：转引' : '例如：等', maxlength: '120', value: editing ? String(edit.suffix || '') : '', 'aria-label': isApa ? '括号内后缀文字（可选）' : '引用后文字（可选）' })
  const locatorIn = h('input', { type: 'text', class: 'wd-rich-cite-textin', placeholder: '例如：12-15 / 第 12–15 页', maxlength: '120', value: editing ? String(edit.locator || '') : '', 'aria-label': '页码范围或定位（可选）' })
  const previewEl = h('div', { class: 'wd-rich-cite-preview', 'aria-live': 'polite' })
  const previewBox = h('div', { class: 'wd-rich-cite-preview-wrap' },
    h('div', { class: 'wd-rich-cite-preview-label' }, `引用预览 · ${isApa ? 'APA 7' : 'GB/T 7714'}`),
    previewEl,
    h('div', { class: 'wd-rich-cite-hint' }, isApa
      ? '作者—年份制：前缀、页码与后缀都显示在圆括号内，例如 (Smith, 2020, pp. 12–15)。'
      : '顺序编码制：页码紧跟在方括号后，例如 [1]12-15。'),
  )

  function refreshPreview() {
    const keys = sel ? sel.keys : (editing ? splitCiteKeys(edit.key) : [])
    // 前缀保留末尾空格（如「参见 」），后缀保留开头标点/空格；仅去掉无意义的外侧空白
    const prefix = String(prefixIn.value || '').replace(/^\s+/, '')
    const suffix = String(suffixIn.value || '').replace(/\s+$/, '')
    const locator = String(locatorIn.value || '').trim()
    if (!keys.length) { previewEl.textContent = '选择文献后显示引用预览'; previewEl.classList.add('is-empty'); return }
    previewEl.classList.remove('is-empty')
    try {
      if (typeof formatCitationPreview !== 'function') { previewEl.textContent = keys.join('; '); return }
      const opts = typeof richCitationOptions === 'function' ? richCitationOptions() : { styleKey, refs, numbers: new Map() }
      const numbers = new Map(opts.numbers || [])
      let max = 0
      for (const v of numbers.values()) max = Math.max(max, Number(v) || 0)
      for (const k of keys) if (k && !numbers.has(k)) numbers.set(k, ++max)
      previewEl.textContent = formatCitationPreview(keys.join('; '), { ...opts, styleKey, numbers, prefix, suffix, locator })
    } catch { previewEl.textContent = keys.join('; ') }
  }

  const syncFoot = () => {
    const n = sel ? sel.keys.length : 0
    footCount.textContent = n ? `已选 ${n} 篇` : '勾选文献（可多选）'
    if (n) insertBtn.removeAttribute('disabled'); else insertBtn.setAttribute('disabled', 'disabled')
    refreshPreview()
  }
  for (const inp of [prefixIn, suffixIn, locatorIn]) inp.addEventListener('input', refreshPreview)

  const extras = h('div', { class: 'wd-rich-cite-extra' },
    h('label', null, h('span', null, isApa ? '括号内前缀' : '引用前文字'), prefixIn),
    h('label', null, h('span', null, isApa ? '括号内后缀' : '引用后文字'), suffixIn),
    h('label', { class: 'wd-rich-cite-locator-field' }, h('span', null, '页码范围 / 定位'), locatorIn),
  )

  const confirm = () => {
    const keys = sel ? sel.keys : []
    if (!keys.length) { toast('至少选择一篇文献', 'warn'); return }
    // 与预览一致：保留前缀末尾空格 / 后缀开头文字，避免「参见王宁」粘连
    const prefix = String(prefixIn.value || '').replace(/^\s+/, '')
    const suffix = String(suffixIn.value || '').replace(/\s+$/, '')
    const locator = String(locatorIn.value || '').trim()
    const attrs = { key: keys.join('; '), prefix, suffix, locator }
    if (editing) {
      if (!updateRichEditorMarker(handle, edit.pos, 'citation', attrs)) { toast('更新引用失败', 'err'); return }
    } else {
      if (!insertRichEditorMarker(handle, 'citation', attrs)) return
    }
    const pool = Array.isArray(chapter.refKeys) ? chapter.refKeys : []
    const missing = keys.filter(k => k && !pool.includes(k))
    if (missing.length) chapter.refKeys = [...new Set([...pool, ...missing])]
    close()
    scheduleSave()
    if (typeof hydrateRichMedia === 'function' && handle && handle.view) { try { hydrateRichMedia(handle.view.dom) } catch { /* ignore */ } }
    try { handle.focus() } catch { /* ignore */ }
  }
  insertBtn.addEventListener('click', confirm)

  // 外部文献（可多选）
  body.appendChild(h('div', { class: 'wd-rich-cite-section' }, '外部文献'))
  if (!refs.length) {
    body.appendChild(h('div', { class: 'wd-rich-cite-empty' }, '项目文献池为空，可先到「笔记」视图的「引用」里同步'))
  } else {
    sel = buildRefMultiPicker(body, refs, {
      initialKeys: editing ? splitCiteKeys(edit.key) : [],
      onChange: syncFoot, onEnter: confirm, onEscape: close,
    })
  }
  body.appendChild(previewBox)
  body.appendChild(extras)

  // 文内引用（编辑外部文献引用时不显示，避免误改类型）
  if (!editing) {
    body.appendChild(h('div', { class: 'wd-rich-cite-sep' }))
    body.appendChild(h('div', { class: 'wd-rich-cite-section' }, '文内引用'))
    if (!flat.length) {
      body.appendChild(h('div', { class: 'wd-rich-cite-empty' }, '大纲里还没有章节可以引用'))
    } else {
      for (const x of flat) {
        const node = x.node
        const num = nums.get(node.id)
        const label = num ? `第 ${num.number} 节` : (node.title || '未命名章节')
        const self = chapter && node.id === chapter.id
        body.appendChild(h('button', {
          type: 'button', class: 'wd-rich-cite-item', role: 'option',
          onMousedown: e => e.preventDefault(),
          onClick: () => {
            if (!insertRichEditorMarker(handle, 'xref', { targetId: node.id, label })) return
            close()
            scheduleSave()
            try { handle.focus() } catch { /* ignore */ }
          },
        }, h('span', { class: 't' }, `${num ? num.number + '　' : ''}${nodeTitle(node, x.depth)}${self ? '（本节）' : ''}`),
           h('span', { class: 's' }, `显示为：（见 ${label}）`)))
      }
    }
    const tableRefs = typeof collectProjectTableRefs === 'function' ? collectProjectTableRefs() : []
    if (tableRefs.length) {
      body.appendChild(h('div', { class: 'wd-rich-cite-section' }, '表格（交叉引用）'))
      for (const t of tableRefs) {
        const label = `表 ${t.seq}`
        body.appendChild(h('button', {
          type: 'button', class: 'wd-rich-cite-item', role: 'option',
          onMousedown: e => e.preventDefault(),
          onClick: () => {
            if (!insertRichEditorMarker(handle, 'xref', { targetId: t.id, label })) return
            close()
            scheduleSave()
            try { handle.focus() } catch { /* ignore */ }
          },
        }, h('span', { class: 't' }, `${label}　${t.caption || '（未填写表题）'}`),
           h('span', { class: 's' }, `${t.chapterTitle} · 显示为：（见 ${label}）`)))
      }
    }
  }
  pop.appendChild(body)
  const foot = h('div', { class: 'wd-rich-cite-foot' }, footCount, h('span', { class: 'grow' }), insertBtn)
  pop.appendChild(foot)
  syncFoot()
  document.body.appendChild(pop)
  try { if (anchorEl && anchorEl.setAttribute) anchorEl.setAttribute('aria-expanded', 'true') } catch { /* ignore */ }
  const r = anchorEl.getBoundingClientRect()
  const w = pop.offsetWidth || 360
  pop.style.left = `${Math.round(Math.max(8, Math.min(r.left, window.innerWidth - w - 8)))}px`
  const ph = pop.offsetHeight || 420
  const top = r.bottom + 6
  pop.style.top = `${Math.round(top + ph > window.innerHeight - 8 ? Math.max(8, r.top - ph - 6) : top)}px`
  setTimeout(() => {
    if (closed) return
    document.addEventListener('mousedown', outside, true)
    document.addEventListener('keydown', onKey, true)
    document.addEventListener('scroll', onScroll, true)
    document.addEventListener('wheel', onWheel, { capture: true, passive: true })
    window.addEventListener('resize', onResize)
    if (sel) sel.focusSearch()
  }, 0)
}

function activateRichCommentMarker(chapter, marker) {
  const c = commentsOf(chapter).find(x => Number(x.marker) === Number(marker))
  if (!c) return
  S.transient.activeCommentId = c.id
  if (S.ui.mode === 'body') {
    if (S.ui.bodyRightTab !== 'comments' || S.ui.bodyPane === false || !S.ui.rightOpen || S.ui.focusMode) {
      S.ui.bodyRightTab = 'comments'; S.ui.bodyPane = true; S.ui.rightOpen = true; S.ui.focusMode = false
      S.ui.dockNote = null; saveUiPrefs(); render()
    } else {
      setActiveCommentCard(c.id)
    }
    return
  }
  if (S.ui.matTab !== 'comments' || S.ui.dockNote || !S.ui.rightOpen || S.ui.focusMode) {
    S.ui.matTab = 'comments'; S.ui.dockNote = null; S.ui.rightOpen = true; S.ui.focusMode = false
    saveUiPrefs(); render()
  } else {
    setActiveCommentCard(c.id)
  }
}
