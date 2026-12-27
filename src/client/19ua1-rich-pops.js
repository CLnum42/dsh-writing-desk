function openRichReferencePicker(anchorEl, handle, chapter, edit = null) {
  if (projectIsArchived()) { toast('项目已归档，当前为只读；取消归档后才能修改引用', 'warn'); return }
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
  pop.appendChild(h('div', { class: 'wd-rich-cite-head' }, editing ? '编辑引用' : '插入引用'))
  let refTab = null
  let annoTab = null
  let setTab = null
  if (!editing) {
    refTab = h('button', { type: 'button', class: 'wd-rich-cite-tab on', role: 'tab', 'aria-selected': 'true', dataset: { citeTab: 'refs' } }, '文献引用')
    annoTab = h('button', { type: 'button', class: 'wd-rich-cite-tab', role: 'tab', 'aria-selected': 'false', dataset: { citeTab: 'annos' } }, '从批注')
    pop.appendChild(h('div', { class: 'wd-rich-cite-tabs', role: 'tablist', 'aria-label': '引用来源' }, refTab, annoTab))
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
  refPane.appendChild(h('div', { class: 'wd-rich-cite-section' }, '外部文献'))
  if (!refs.length) {
    refPane.appendChild(h('div', { class: 'wd-rich-cite-empty' }, '项目文献池为空，可先到 ① 素材的「文献」里点「同步 Zotero 集合」'))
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
    refPane.appendChild(h('div', { class: 'wd-rich-cite-section' }, '文内引用'))
    if (!flat.length) {
      refPane.appendChild(h('div', { class: 'wd-rich-cite-empty' }, '大纲里还没有章节可以引用'))
    } else {
      for (const x of flat) {
        const node = x.node
        const num = nums.get(node.id)
        const label = num ? `第 ${num.number} 节` : (node.title || '未命名章节')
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
        }, h('span', { class: 't' }, `${num ? num.number + '　' : ''}${nodeTitle(node, x.depth)}${self ? '（本节）' : ''}`),
           h('span', { class: 's' }, `显示为：（见 ${label}）`)))
      }
    }
    const tableRefs = collectProjectTableRefs()
    if (tableRefs.length) {
      refPane.appendChild(h('div', { class: 'wd-rich-cite-section' }, '表格（交叉引用）'))
      for (const t of tableRefs) {
        const label = `表 ${t.seq}`
        refPane.appendChild(h('button', {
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
        ? '没有匹配的批注。'
        : '项目里还没有 Zotero 批注。可先到 ① 素材的「导入 → 同步批注… / 全部导入 Zotero 批注…」里从 Zotero 导入。'))
      return
    }
    for (const n of list) {
      const quote = annotationQuoteText(n)
      const cite = annotationCitationFor(n)
      const page = cite && cite.locator ? `p.${cite.locator}` : ''
      const srcLabel = annoWorkLabel(n) || '未知来源'
      const citeText = cite && cite.preview ? cite.preview : '文献未收录 · 仅插入摘录'
      aeList.appendChild(h('button', {
        type: 'button', class: 'wd-rich-cite-item wd-rich-cite-anno', role: 'option',
        dataset: { annoId: n.id }, title: '点击插入为引文块（⌘Z 可撤销）',
        onMousedown: e => { if (e && e.preventDefault) e.preventDefault() },
        onClick: () => insertAnnoExcerpt(n),
      },
        h('span', { class: 'wd-rich-cite-anno-quote' }, clipNoteText(quote, 120) || '（空批注）'),
        h('span', { class: 'wd-rich-cite-anno-meta' },
          h('span', { class: 'wd-rich-cite-anno-src', title: srcLabel }, `${srcLabel}${page ? ` · ${page}` : ''}`),
          h('span', { class: 'wd-rich-cite-anno-cite' }, citeText),
        ),
        h('span', { class: 'wd-rich-cite-anno-go', 'aria-hidden': 'true' }, '插入引文块 ›'),
      ))
    }
  }

  function buildAnnoPane() {
    if (aeBuilt) return
    aeBuilt = true
    const all = aeAll()
    aeSearch = h('input', { type: 'search', class: 'wd-rich-cite-search', placeholder: '搜索批注原文 / 文献 / 标签…', 'aria-label': '搜索批注' })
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
      if (!sources.has(k)) sources.set(k, annoWorkLabel(n) || '未知来源')
    }
    aeSource = h('select', { class: 'wd-rich-cite-select', 'aria-label': '按文献筛选批注' },
      h('option', { value: '' }, '全部文献'),
      ...[...sources].map(([key, label]) => h('option', { value: key }, label)),
    )
    aeSource.addEventListener('change', renderAnnoList)
    aeList = h('div', { class: 'wd-rich-cite-anno-list', role: 'listbox', 'aria-label': '批注摘录' })
    annoPane.appendChild(h('div', { class: 'wd-rich-cite-anno-tools' }, aeSearch, aeSource))
    annoPane.appendChild(aeList)
    renderAnnoList()
  }

  function insertAnnoExcerpt(n) {
    const quote = annotationQuoteText(n)
    if (!quote) { toast('这条批注没有可插入的摘录文字', 'warn'); return }
    const payload = annotationExcerptPayload(n)
    const done = text => {
      if (!annotationExcerptApplyToEditor(handle, chapter, n, text)) { toast('插入引文块失败', 'err'); return }
      close()
      toast(payload.key ? '已插入引文块（含引用与页码）· ⌘Z 可撤销' : '已插入摘录（文献未收录，未生成结构化引用）· ⌘Z 可撤销')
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
      pop.setAttribute('aria-label', tab === 'annos' ? '从批注插入引文块' : '插入引用')
      if (tab === 'annos') {
        insertBtn.style.display = 'none'
        footCount.textContent = '点击批注即插入为摘录 · ⌘Z 可撤销'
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
