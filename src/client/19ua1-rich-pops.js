function openRichReferencePicker(anchorEl, handle, chapter, edit = null) {
  if (projectIsArchived()) { toast(tr('rich.projectIsArchivedReadOnly2'), 'warn'); return }
  closeRichCommentPopover()
  closeRichCitePicker()
  const editing = !!(edit && edit.pos >= 0)
  const refs = Array.isArray(S.data.refs) ? S.data.refs.filter(r => r && r.status !== 'missing') : []
  const flat = flatten(S.data.outline || [])
  const nums = numberingOf(S.data.outline || [])
  const styleKey = S.data.project && S.data.project.citationStyle === 'apa' ? 'apa' : 'gb7714'
  const isApa = styleKey === 'apa'
  const pop = h('div', { class: 'wd-rich-cite-pop wd-rich-ref-pop', role: 'listbox', 'aria-label': editing ? tr('rich.editCitation') : tr('board.insertCitation') })
  let closed = false
  let dismiss = null
  const close = () => {
    if (closed) return
    closed = true
    pop.remove()
    if (dismiss) dismiss.detach()
    document.removeEventListener('keydown', onKey, true)
    if (S.transient.activeRichCiteCloser === close) S.transient.activeRichCiteCloser = null
    try { if (anchorEl && anchorEl.setAttribute) anchorEl.setAttribute('aria-expanded', 'false') } catch { /* ignore */ }
  }
  dismiss = installRichPopoverDismiss(pop, close, { anchorEl })
  const onKey = e => { if (e.key === 'Escape' && !e.isComposing) { e.preventDefault(); close() } }
  S.transient.activeRichCiteCloser = close
  pop.appendChild(h('div', { class: 'wd-rich-cite-head' }, editing ? tr('rich.editCitation') : tr('board.insertCitation')))
  let refTab = null
  let annoTab = null
  let setTab = null
  if (!editing) {
    refTab = h('button', { type: 'button', class: 'wd-rich-cite-tab on', role: 'tab', 'aria-selected': 'true', dataset: { citeTab: 'refs' } }, tr('rich.references'))
    annoTab = h('button', { type: 'button', class: 'wd-rich-cite-tab', role: 'tab', 'aria-selected': 'false', dataset: { citeTab: 'annos' } }, tr('rich.annotations'))
    pop.appendChild(h('div', { class: 'wd-rich-cite-tabs', role: 'tablist', 'aria-label': tr('rich.citationSource') }, refTab, annoTab))
  }

  const body = h('div', { class: 'wd-rich-cite-body' })
  const refPane = h('div', { class: 'wd-rich-cite-pane', dataset: { citePane: 'refs' } })
  const annoPane = h('div', { class: 'wd-rich-cite-pane', dataset: { citePane: 'annos' }, style: { display: 'none' } })
  body.appendChild(refPane)
  body.appendChild(annoPane)
  let aeBuilt = false
  let aeSearch = null
  let aeSource = null
  let aeList = null
  const aeAll = () => { try { return annotationNotes() } catch { return [] } }
  const footCount = h('span', { class: 'wd-rich-cite-count' }, '')
  const insertBtn = h('button', { type: 'button', class: 'wd-btn wd-btn-sm wd-btn-primary', disabled: 'disabled' }, editing ? tr('rich.saveCitation') : tr('board.insertCitation'))

  let sel = null

  // 引用文字与定位（参考 Zotero Word 插件）：页码范围 + 前后文字；作者—年份制下前后文字都写在括号内
  const prefixIn = h('input', { type: 'text', class: 'wd-rich-cite-textin', placeholder: isApa ? tr('rich.eGSee') : tr('rich.eGSee'), maxlength: '120', value: editing ? String(edit.prefix || '') : '', 'aria-label': isApa ? tr('rich.prefixParenthesesOptional') : tr('rich.prefixBeforeCitationOptional') })
  const suffixIn = h('input', { type: 'text', class: 'wd-rich-cite-textin', placeholder: isApa ? tr('rich.eGCited') : tr('rich.eGEtAl'), maxlength: '120', value: editing ? String(edit.suffix || '') : '', 'aria-label': isApa ? tr('rich.suffixParenthesesOptional') : tr('rich.suffixAfterCitationOptional') })
  const locatorIn = h('input', { type: 'text', class: 'wd-rich-cite-textin', placeholder: tr('rich.eGPp'), maxlength: '120', value: editing ? String(edit.locator || '') : '', 'aria-label': tr('rich.pageRangeLocatorOptional') })
  const previewEl = h('div', { class: 'wd-rich-cite-preview', 'aria-live': 'polite' })
  const previewBox = h('div', { class: 'wd-rich-cite-preview-wrap' },
    h('div', { class: 'wd-rich-cite-preview-label' }, tr('rich.citationPreview', { style: isApa ? 'APA 7' : 'GB/T 7714' })),
    previewEl,
    h('div', { class: 'wd-rich-cite-hint' }, isApa
      ? tr('rich.authorDateStylePrefixPage')
      : tr('rich.numericStylePageNumbersFollow')),
  )

  function refreshPreview() {
    const keys = sel ? sel.keys : (editing ? splitCiteKeys(edit.key) : [])
    // 前缀保留末尾空格（如「参见 」），后缀保留开头标点/空格；仅去掉无意义的外侧空白
    const prefix = String(prefixIn.value || '').replace(/^\s+/, '')
    const suffix = String(suffixIn.value || '').replace(/\s+$/, '')
    const locator = String(locatorIn.value || '').trim()
    if (!keys.length) { previewEl.textContent = tr('rich.selectReferencePreviewCitation'); previewEl.classList.add('is-empty'); return }
    previewEl.classList.remove('is-empty')
    try {
      const opts = richCitationOptions()
      const numbers = new Map(opts.numbers || [])
      let max = 0
      for (const v of numbers.values()) max = Math.max(max, Number(v) || 0)
      for (const k of keys) if (k && !numbers.has(k)) numbers.set(k, ++max)
      previewEl.textContent = formatCitationPreview(keys.join('; '), { ...opts, styleKey, numbers, prefix, suffix, locator })
    } catch { previewEl.textContent = keys.join('; ') }
  }

  const syncFoot = () => {
    const n = sel ? sel.keys.length : 0
    footCount.textContent = n ? tr('rich.selected', { n }) : tr('rich.selectReferencesMultiSelect')
    applyI18nDom(footCount)
    if (n) insertBtn.removeAttribute('disabled'); else insertBtn.setAttribute('disabled', 'disabled')
    refreshPreview()
  }
  for (const inp of [prefixIn, suffixIn, locatorIn]) inp.addEventListener('input', refreshPreview)

  const extras = h('div', { class: 'wd-rich-cite-extra' },
    h('label', null, h('span', null, isApa ? tr('rich.prefixParentheses') : tr('rich.prefixBeforeCitation')), prefixIn),
    h('label', null, h('span', null, isApa ? tr('rich.suffixParentheses') : tr('rich.suffixAfterCitation')), suffixIn),
    h('label', { class: 'wd-rich-cite-locator-field' }, h('span', null, tr('rich.pageRangeLocator')), locatorIn),
  )

  const confirm = () => {
    const keys = sel ? sel.keys : []
    if (!keys.length) { toast(tr('rich.selectLeastOneReference'), 'warn'); return }
    // 与预览一致：保留前缀末尾空格 / 后缀开头文字，避免「参见王宁」粘连
    const prefix = String(prefixIn.value || '').replace(/^\s+/, '')
    const suffix = String(suffixIn.value || '').replace(/\s+$/, '')
    const locator = String(locatorIn.value || '').trim()
    const attrs = { key: keys.join('; '), prefix, suffix, locator }
    if (editing) {
      if (!updateRichEditorMarker(handle, edit.pos, 'citation', attrs)) { toast(tr('rich.failedUpdateCitation'), 'err'); return }
    } else {
      if (!insertRichEditorMarker(handle, 'citation', attrs)) return
    }
    const pool = Array.isArray(chapter.refKeys) ? chapter.refKeys : []
    const existing = expandCitationKeys(pool)
    const missing = keys.filter(k => k && !existing.includes(k))
    if (missing.length) chapter.refKeys = expandCitationKeys([...pool, ...missing])
    close()
    scheduleSave()
    if (handle && handle.view) { try { hydrateRichMedia(handle.view.dom) } catch { /* ignore */ } }
    try { handle.focus() } catch { /* ignore */ }
  }
  insertBtn.addEventListener('click', confirm)

  // 文献引用页：外部文献（可多选）+ 预览 + 文内引用 / 表格交叉引用
  refPane.appendChild(h('div', { class: 'wd-rich-cite-section' }, tr('rich.externalReference')))
  if (!refs.length) {
    refPane.appendChild(h('div', { class: 'wd-rich-cite-empty' }, tr('rich.referencePoolIsEmptyGo')))
  } else {
    sel = buildRefMultiPicker(refPane, refs, {
      initialKeys: editing ? splitCiteKeys(edit.key) : [],
      onChange: syncFoot, onEnter: confirm, onEscape: close,
    })
  }
  refPane.appendChild(previewBox)
  refPane.appendChild(extras)

  // 文内引用（编辑外部文献引用时不显示，避免误改类型）
  if (!editing) {
    refPane.appendChild(h('div', { class: 'wd-rich-cite-sep' }))
    refPane.appendChild(h('div', { class: 'wd-rich-cite-section' }, tr('rich.textCitation')))
    if (!flat.length) {
      refPane.appendChild(h('div', { class: 'wd-rich-cite-empty' }, tr('rich.noSectionsOutlineCite')))
    } else {
      for (const x of flat) {
        const node = x.node
        const num = nums.get(node.id)
        const label = num ? xrefChapterLabel(num.number) : (node.title || nodeTitle(node, x.depth))
        const self = chapter && node.id === chapter.id
        refPane.appendChild(h('button', {
          type: 'button', class: 'wd-rich-cite-item', role: 'option',
          onMousedown: e => e.preventDefault(),
          onClick: () => {
            if (!insertRichEditorMarker(handle, 'xref', { targetId: node.id, label })) return
            close()
            scheduleSave()
            try { handle.focus() } catch { /* ignore */ }
          },
        }, h('span', { class: 't' }, `${num ? num.number + '　' : ''}${nodeTitle(node, x.depth)}${self ? ' ' + tr('rich.thisSectionParen') : ''}`),
           h('span', { class: 's' }, tr('rich.shownAsSee', { label }))))
      }
    }
    const tableRefs = collectProjectTableRefs()
    if (tableRefs.length) {
      refPane.appendChild(h('div', { class: 'wd-rich-cite-section' }, tr('rich.tableCrossReference')))
      for (const t of tableRefs) {
        const label = xrefTableLabel(t.seq)
        refPane.appendChild(h('button', {
          type: 'button', class: 'wd-rich-cite-item', role: 'option',
          onMousedown: e => e.preventDefault(),
          onClick: () => {
            if (!insertRichEditorMarker(handle, 'xref', { targetId: t.id, label })) return
            close()
            scheduleSave()
            try { handle.focus() } catch { /* ignore */ }
          },
        }, h('span', { class: 't' }, `${label}\u3000${t.caption || tr('rich.captionEmptyParen')}`),
           h('span', { class: 's' }, `${t.chapterTitle} · ${tr('rich.shownAsSee', { label })}`)))
      }
    }
  }
  pop.appendChild(body)
  const foot = h('div', { class: 'wd-rich-cite-foot' }, footCount, h('span', { class: 'grow' }), insertBtn)
  pop.appendChild(foot)

  /** 从批注页：把一条批注摘录插成引文块 + 结构化引用（行内展示摘录、来源、页码与引用预览，点击即插入）。 */
  function renderAnnoList() {
    if (!aeList) return
    const q = String((aeSearch && aeSearch.value) || '').trim().toLowerCase()
    const src = String((aeSource && aeSource.value) || '')
    const list = aeAll().filter(n => {
      const k = annoSourceKeyOf(n) || '__unknown__'
      if (src && k !== src) return false
      if (!q) return true
      const cite = annotationCitationFor(n)
      return `${n.title || ''} ${annoPlainText(n)} ${(n.tags || []).join(' ')} ${annoWorkLabel(n)} ${(cite && cite.preview) || ''}`.toLowerCase().includes(q)
    }).sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))
    aeList.innerHTML = ''
    if (!list.length) {
      aeList.appendChild(h('div', { class: 'wd-rich-cite-empty' }, aeAll().length
        ? tr('rich.noMatchingAnnotations')
        : tr('rich.noZoteroAnnotationsProjectYet')))
      applyI18nDom(aeList)
      return
    }
    for (const n of list) {
      const quote = annotationQuoteText(n)
      const cite = annotationCitationFor(n)
      const page = cite && cite.locator ? `p.${cite.locator}` : ''
      const srcLabel = annoWorkLabel(n) || tr('lib.library.unknownSource')
      const citeText = cite && cite.preview ? cite.preview : tr('rich.referenceNotFoundExcerptOnly')
      aeList.appendChild(h('button', {
        type: 'button', class: 'wd-rich-cite-item wd-rich-cite-anno', role: 'option',
        dataset: { annoId: n.id }, title: tr('rich.clickInsertAsQuoteBlock'),
        onMousedown: e => { if (e && e.preventDefault) e.preventDefault() },
        onClick: () => insertAnnoExcerpt(n),
      },
        h('span', { class: 'wd-rich-cite-anno-quote' }, clipNoteText(quote, 120) || tr('rich.emptyAnnotation')),
        h('span', { class: 'wd-rich-cite-anno-meta' },
          h('span', { class: 'wd-rich-cite-anno-src', title: srcLabel }, `${srcLabel}${page ? ` · ${page}` : ''}`),
          h('span', { class: 'wd-rich-cite-anno-cite' }, citeText),
        ),
        h('span', { class: 'wd-rich-cite-anno-go', 'aria-hidden': 'true' }, tr('rich.insertQuoteBlock')),
      ))
    }
    applyI18nDom(aeList)
  }

  function buildAnnoPane() {
    if (aeBuilt) return
    aeBuilt = true
    const all = aeAll()
    aeSearch = h('input', { type: 'search', class: 'wd-rich-cite-search', placeholder: tr('rich.searchAnnotationTextSourceTags'), 'aria-label': tr('rich.searchAnnotations') })
    aeSearch.addEventListener('input', renderAnnoList)
    aeSearch.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault()
        const first = aeList && aeList.querySelector && aeList.querySelector('.wd-rich-cite-anno')
        if (first && typeof first.click === 'function') first.click()
      }
    })
    const sources = new Map()
    for (const n of all) {
      const k = annoSourceKeyOf(n) || '__unknown__'
      if (!sources.has(k)) sources.set(k, annoWorkLabel(n) || tr('lib.library.unknownSource'))
    }
    aeSource = h('select', { class: 'wd-rich-cite-select', 'aria-label': tr('rich.filterAnnotationsReference') },
      h('option', { value: '' }, tr('lib.material.allReferences')),
      ...[...sources].map(([key, label]) => h('option', { value: key }, label)),
    )
    aeSource.addEventListener('change', renderAnnoList)
    aeList = h('div', { class: 'wd-rich-cite-anno-list', role: 'listbox', 'aria-label': tr('rich.annotationExcerpt') })
    annoPane.appendChild(h('div', { class: 'wd-rich-cite-anno-tools' }, aeSearch, aeSource))
    annoPane.appendChild(aeList)
    renderAnnoList()
  }

  function insertAnnoExcerpt(n) {
    const quote = annotationQuoteText(n)
    if (!quote) { toast(tr('lib.material.thisAnnotationHasNoExcerpt'), 'warn'); return }
    const payload = annotationExcerptPayload(n)
    const done = text => {
      if (!annotationExcerptApplyToEditor(handle, chapter, n, text)) { toast(tr('rich.failedInsertExcerptBlock'), 'err'); return }
      close()
      toast(payload.key ? tr('rich.excerptBlockInsertedCitationPage') : tr('rich.excerptInsertedReferenceNotFound'))
    }
    if (quote.length > ANNOTATION_EXCERPT_SOFT_LIMIT) {
      close()
      annotationExcerptRequestText(n, done)
      return
    }
    done(quote)
  }

  if (refTab && annoTab) {
    setTab = next => {
      const tab = next === 'annos' ? 'annos' : 'refs'
      if (tab === 'annos') buildAnnoPane()
      refPane.style.display = tab === 'refs' ? '' : 'none'
      annoPane.style.display = tab === 'annos' ? '' : 'none'
      refTab.classList.toggle('on', tab === 'refs')
      refTab.setAttribute('aria-selected', String(tab === 'refs'))
      annoTab.classList.toggle('on', tab === 'annos')
      annoTab.setAttribute('aria-selected', String(tab === 'annos'))
      pop.setAttribute('aria-label', tab === 'annos' ? tr('rich.insertExcerptBlockAnnotation') : tr('board.insertCitation'))
      if (tab === 'annos') {
        insertBtn.style.display = 'none'
        footCount.textContent = tr('rich.clickAnnotationInsertAsExcerpt')
        setTimeout(() => { try { if (aeSearch) aeSearch.focus() } catch { /* ignore */ } }, 0)
      } else {
        insertBtn.style.display = ''
        syncFoot()
      }
    }
    refTab.addEventListener('click', () => setTab('refs'))
    annoTab.addEventListener('click', () => setTab('annos'))
  }

  syncFoot()
  document.body.appendChild(pop)
  applyI18nDom(pop)
  try { if (anchorEl && anchorEl.setAttribute) anchorEl.setAttribute('aria-expanded', 'true') } catch { /* ignore */ }
  const r = anchorEl.getBoundingClientRect()
  const w = pop.offsetWidth || 360
  pop.style.left = `${Math.round(Math.max(8, Math.min(r.left, window.innerWidth - w - 8)))}px`
  const ph = pop.offsetHeight || 420
  const top = r.bottom + 6
  pop.style.top = `${Math.round(top + ph > window.innerHeight - 8 ? Math.max(8, r.top - ph - 6) : top)}px`
  setTimeout(() => {
    if (closed) return
    dismiss.attach()
    document.addEventListener('keydown', onKey, true)
    if (sel) sel.focusSearch()
  }, 0)
}

function activateRichCommentMarker(chapter, marker) {
  const c = commentsOf(chapter).find(x => Number(x.marker) === Number(marker))
  if (!c) return
  S.transient.activeCommentId = c.id
  if (S.ui.mode === 'body') {
    if (S.ui.bodyRightTab !== 'comments' || S.ui.bodyPane === false || !S.ui.rightOpen || S.ui.focusMode) {
      S.ui.bodyRightTab = 'comments'; S.ui.bodyPane = true; S.ui.rightOpen = true; if (S.transient.panePrefs) S.transient.panePrefs.right = true; S.ui.focusMode = false
      saveUiPrefs(); render()
    } else {
      setActiveCommentCard(c.id)
    }
    return
  }
  if (S.ui.matTab !== 'comments' || !S.ui.rightOpen || S.ui.focusMode) {
    S.ui.matTab = 'comments'; S.ui.rightOpen = true; if (S.transient.panePrefs) S.transient.panePrefs.right = true; S.ui.focusMode = false
    saveUiPrefs(); render()
  } else {
    setActiveCommentCard(c.id)
  }
}

/**
 * 材料拖放落点通用安装（规划稿富文本编辑器 / 正文富文本编辑器共用）：
 * dragover 跟随鼠标显示落点插入线，dragleave 清理，drop 取落点调用 onDrop。
 * 拖放提示文案、额外高亮与清理差异通过回调传入。
 */
function installMaterialDropTarget(host, handle, opts) {
  const { payloadOf, hintOf, onDrop, onDragOverExtra, onDragLeaveExtra, onDropExtra, clearDropOnNoPayload } = opts || {}
  if (!host || !handle || typeof host.addEventListener !== 'function') return
  const pmDom = handle.view && handle.view.dom
  const clearCommonDropUI = () => {
    hideMaterialDropCaret()
    if (pmDom) pmDom.classList.remove('is-material-drop')
  }
  host.addEventListener('dragover', e => {
    const dm = payloadOf(e)
    if (!dm) return
    e.preventDefault()
    if (typeof onDragOverExtra === 'function') onDragOverExtra(e, dm)
    try { if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy' } catch { /* ignore */ }
    if (pmDom) pmDom.classList.add('is-material-drop')
    let coords = null
    try { coords = handle.view && typeof handle.view.posAtCoords === 'function' ? handle.view.posAtCoords({ left: e.clientX, top: e.clientY }) : null } catch { coords = null }
    if (coords && typeof coords.pos === 'number' && typeof handle.view.coordsAtPos === 'function') {
      try {
        const c = handle.view.coordsAtPos(coords.pos)
        showMaterialDropCaretAt(c.left, c.top + 1, c.bottom - c.top, hintOf(dm))
      } catch { /* ignore */ }
    }
  }, true)
  host.addEventListener('dragleave', e => {
    const to = e.relatedTarget
    if (to && host.contains(to)) return
    clearCommonDropUI()
    if (typeof onDragLeaveExtra === 'function') onDragLeaveExtra(e)
  }, true)
  host.addEventListener('drop', e => {
    const dm = payloadOf(e)
    if (clearDropOnNoPayload) {
      clearCommonDropUI()
      if (typeof onDropExtra === 'function') onDropExtra(e, dm)
    }
    if (!dm) return
    e.preventDefault()
    e.stopPropagation()
    if (!clearDropOnNoPayload) {
      clearCommonDropUI()
      if (typeof onDropExtra === 'function') onDropExtra(e, dm)
    }
    let pos = null
    try {
      const coords = handle.view && typeof handle.view.posAtCoords === 'function'
        ? handle.view.posAtCoords({ left: e.clientX, top: e.clientY })
        : null
      if (coords && typeof coords.pos === 'number') pos = coords.pos
    } catch { /* ignore */ }
    onDrop(dm, pos, e)
    try { S.transient.dragMaterial = null } catch { /* ignore */ }
  }, true)
}
