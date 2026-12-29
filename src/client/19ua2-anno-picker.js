/* ───────────────────────── 引用类的「看 / 改」入口（注释浮层 + 批注引用换一条） ─────────────────────────
 * 统一口径：点开先只读看（.wd-ref-peek），「改」永远是浮层里的显式按钮。
 *   夹注 citation → 改这条引用（19zd 的 openCitationPeek onEdit）
 *   批注引用 anno_ref → 换一条批注（本文件的 openAnnoRefPicker）
 *   注释上标 comment → 改注释（openCommentPeek 的 onEdit） */

/** 注释上标点开：先只读浮层，改注释再点「改注释」进编辑器（与夹注「改这条引用」同一口径）。 */
function openCommentPeek(anchorEl, opts) {
  const o = opts || {}
  const chapter = o.chapter || null
  const comment = o.comment || null
  if (!comment) return null
  let text = String(comment.body || '')
  try {
    const styleKey = S.data.project && S.data.project.citationStyle === 'apa' ? 'apa' : 'gb7714'
    const map = resolveAllCommentCitations({
      chapters: S.data.outline || [],
      refs: (S.data.refs || []).filter(r => r && r.status !== 'missing'),
      styleKey,
    })
    const entry = chapter ? map.get(`${chapter.id}:${comment.id}`) : null
    if (entry && entry.text) text = String(entry.text)
  } catch { /* 解析失败就用注释原文 */ }
  return openReferencePeek({
    kind: 'comment', attrs: {}, comment, commentText: text, anchorEl: anchorEl || null,
    onEdit: typeof o.onEdit === 'function' ? o.onEdit : null,
    editLabel: tr('rich.editNote2'), editTitle: tr('rich.openNoteEditorSavesAutomatically'),
  })
}

function closeAnnoRefPicker() {
  const closer = S.transient.activeAnnoPickerCloser
  S.transient.activeAnnoPickerCloser = null
  if (closer) { try { closer() } catch { /* ignore */ } }
  try { document.querySelectorAll('.wd-anno-picker').forEach(el => { if (el && typeof el.remove === 'function') el.remove() }) } catch { /* ignore */ }
}

/**
 * 「换一条批注」：列出同一条文献下的其它批注，点一条就把当前位置的 anno_ref 换成它。
 *   edit: { pos, attrs }（attrs 是当前节点的 attrs，用于保留 key / locator 之外的语义）
 */
function openAnnoRefPicker(anchorEl, handle, edit) {
  if (projectIsArchived()) { toast(tr('rich.projectIsArchivedReadOnly3'), 'warn'); return null }
  const cur = (edit && edit.attrs) || {}
  const pos = edit && typeof edit.pos === 'number' ? edit.pos : -1
  if (!handle || pos < 0) { toast(tr('rich.cannotFindLocationThisAnnotation'), 'warn'); return null }
  closeAnnoRefPicker()
  closeRefPeek()
  const curId = String(cur.annotationId || cur.noteId || '')
  let card = null
  try { card = typeof annoCardById === 'function' ? annoCardById(curId) : null } catch { card = null }
  const bookId = String((card && card.bookId) || (Object.prototype.hasOwnProperty.call(cur, 'bookId') ? cur.bookId : '') || '')
  const all = (() => { try { return annotationNotes() } catch { return [] } })()
  const pool = bookId ? all.filter(c => String(c.bookId || '') === bookId) : all
  if (!pool.length) { toast(tr('rich.noOtherAnnotationsThisReference'), 'warn'); return null }

  const pop = h('div', { class: 'wd-anno-picker', role: 'dialog', 'aria-label': tr('rich.switchAnnotation') })
  let closed = false
  let dismiss = null
  const close = () => {
    if (closed) return
    closed = true
    try { pop.remove() } catch { /* ignore */ }
    if (dismiss) { try { dismiss.detach() } catch { /* ignore */ } dismiss = null }
    try { document.removeEventListener('keydown', onKey, true) } catch { /* ignore */ }
    if (S.transient.activeAnnoPickerCloser === close) S.transient.activeAnnoPickerCloser = null
  }
  const onKey = e => { if (e && e.key === 'Escape' && !e.isComposing) { e.preventDefault(); e.stopPropagation(); close() } }
  S.transient.activeAnnoPickerCloser = close
  dismiss = installRichPopoverDismiss(pop, close, { anchorEl: anchorEl || null })

  pop.appendChild(h('div', { class: 'wd-anno-picker-head' }, tr('rich.switchAnnotation')))
  const search = h('input', {
    type: 'search', class: 'wd-anno-picker-search', placeholder: tr('rich.searchAnnotationsThisReference'),
    'aria-label': tr('rich.searchAnnotations'), dataset: { annoPickSearch: '1' },
  })
  pop.appendChild(h('div', { class: 'wd-anno-picker-tools' }, search))
  const list = h('div', { class: 'wd-anno-picker-list', role: 'listbox', 'aria-label': tr('rich.annotationList') })
  pop.appendChild(list)

  const paint = () => {
    const q = String(search.value || '').trim().toLowerCase()
    list.textContent = ''
    const rows = pool.filter(c => {
      if (!q) return true
      const quote = (() => { try { return annotationQuoteText(c) } catch { return '' } })()
      return `${c.title || ''} ${quote} ${(c.tags || []).join(' ')}`.toLowerCase().includes(q)
    })
    if (!rows.length) { list.appendChild(h('div', { class: 'wd-anno-picker-empty' }, tr('rich.noMatchingAnnotations2'))); return }
    for (const c of rows) {
      const isCur = String(c.id || '') === curId
      const quote = (() => { try { return annotationQuoteText(c) } catch { return '' } })()
      const page = (() => {
        try {
          const cite = annotationCitationFor(c)
          return refPeekPageLabel(c, cite)
        } catch { return '' }
      })()
      list.appendChild(h('button', {
        type: 'button', class: 'wd-anno-picker-row' + (isCur ? ' is-current' : ''), role: 'option',
        'aria-selected': isCur ? 'true' : 'false',
        dataset: { annoPickId: String(c.id || '') },
        title: isCur ? tr('rich.thisIsOneCurrentlyCited') : tr('rich.switchThisAnnotation'),
        onClick: () => {
          if (isCur) { close(); return }
          let attrs = null
          try { attrs = typeof edit.buildAttrs === 'function' ? edit.buildAttrs(String(c.id || '')) : null } catch { attrs = null }
          if (!attrs) { toast(tr('rich.thisAnnotationIsMissingUsable'), 'warn'); return }
          if (!updateRichEditorMarker(handle, pos, 'anno_ref', attrs)) { toast(tr('rich.failedSwitchAnnotation'), 'err'); return }
          close()
          toast(tr('rich.switchedThisAnnotationZUndo'))
          try { handle.focus() } catch { /* ignore */ }
        },
      },
        h('span', { class: 'wd-anno-picker-quote' }, clipNoteText(quote, 120) || tr('rich.emptyAnnotation')),
        h('span', { class: 'wd-anno-picker-meta' },
          h('span', { class: 'wd-anno-picker-src' }, refPeekWorkLabel(c) || tr('lib.library.unknownSource')),
          page ? h('span', { class: 'wd-anno-picker-page' }, page) : null),
      ))
    }
  }
  search.addEventListener('input', paint)
  paint()

  try { document.body.appendChild(pop) } catch { return null }
  try {
    const r = anchorEl && anchorEl.getBoundingClientRect ? anchorEl.getBoundingClientRect() : { left: 24, top: 80, bottom: 100 }
    const w = pop.offsetWidth || 360
    const ph = pop.offsetHeight || 360
    const left = Math.max(8, Math.min(r.left, ((typeof window !== 'undefined' && window.innerWidth) || 1280) - w - 8))
    const below = (Number.isFinite(r.bottom) ? r.bottom : 100) + 6
    const vh = (typeof window !== 'undefined' && window.innerHeight) || 800
    pop.style.left = `${Math.round(left)}px`
    pop.style.top = `${Math.round(below + ph > vh - 8 ? Math.max(8, (r.top || 80) - ph - 6) : below)}px`
  } catch { /* 定位失败不影响可用 */ }
  setTimeout(() => {
    if (closed) return
    try { dismiss.attach() } catch { /* ignore */ }
    try { document.addEventListener('keydown', onKey, true) } catch { /* ignore */ }
    try { search.focus() } catch { /* ignore */ }
  }, 0)
  return pop
}
