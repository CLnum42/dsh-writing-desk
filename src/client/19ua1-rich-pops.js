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
    if (S.transient.activeRichCiteCloser === close) S.transient.activeRichCiteCloser = null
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
  S.transient.activeRichCiteCloser = close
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
    const missing = keys.filter(k => k && !pool.includes(k))
    if (missing.length) chapter.refKeys = [...new Set([...pool, ...missing])]
    close()
    scheduleSave()
    if (handle && handle.view) { try { hydrateRichMedia(handle.view.dom) } catch { /* ignore */ } }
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
    const tableRefs = collectProjectTableRefs()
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
