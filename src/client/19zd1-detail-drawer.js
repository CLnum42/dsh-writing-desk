/* ───────────────────────── 详情抽屉：所有「打开详情」的统一落点 ─────────────────────────
 * 「点开 = 就地看」的三级统一口径：
 *   轻看 → .wd-ref-peek 只读小浮层（352px，贴着被点的链接）
 *   深看 → 本文件的详情抽屉（右侧滑出，不换视图、不卸载编辑器、不是整窗弹窗）
 *   改 / 管理 → 抽屉页脚的显式跳转（「在 ② 中打开」「修正引用字段」）
 * 四种素材（笔记 / 文献 / 批注 / 对话）共用同一个壳，只是正文与页脚动作不同；
 * 抽屉只读：不写 S.data，正文全文按需 ensureNoteFull 懒读。 */

function closeDetailDrawer() {
  const closer = S.transient.activeDetailDrawerCloser
  S.transient.activeDetailDrawerCloser = null
  S.transient.activeDetailDrawerSpec = null
  if (closer) { try { closer() } catch { /* ignore */ } }
  try { document.querySelectorAll('.wd-ddrawer-wrap').forEach(el => { if (el && typeof el.remove === 'function') el.remove() }) } catch { /* ignore */ }
}

const DETAIL_DRAWER_KIND_LABEL = { note: 'peek.kindNote', annotation: 'peek.kindAnnotation', chat: 'peek.kindChat', ref: 'peek.kindRef' }

function detailDrawerNote(id) {
  const key = String(id || '')
  if (!key) return null
  try {
    const hit = typeof noteOrAnnoById === 'function' ? noteOrAnnoById(key) : null
    if (hit) return hit
  } catch { /* ignore */ }
  return (S.data.notes || []).find(n => n && n.id === key) || null
}

function detailDrawerChat(id) {
  const key = String(id || '')
  if (!key) return null
  try {
    const ws = typeof libChatsWorkspace === 'function' ? libChatsWorkspace() : null
    const list = ws && Array.isArray(ws.sessions) ? ws.sessions : null
    if (list) return list.find(s => s && String(s.id) === key) || null
  } catch { /* ignore */ }
  return null
}

function detailDrawerRef(key) {
  const k = String(key || '')
  if (!k) return null
  return (S.data.refs || []).find(r => r && String(r.key) === k) || null
}

function detailDrawerSection(k, ...children) {
  return h('div', { class: 'wd-ddrawer-sec' },
    h('div', { class: 'wd-ddrawer-k' }, k),
    ...children)
}

function detailDrawerText(text, muted) {
  return h('div', { class: 'wd-ddrawer-text' + (muted ? ' is-muted' : '') }, String(text == null ? '' : text))
}

function detailDrawerArchiveTip() {
  try { return projectIsArchived() ? tr('home.archivedToast') : '' } catch { return '' }
}

/**
 * 打开详情抽屉。
 *   kind: 'note' | 'annotation' | 'chat' | 'ref'
 *   id:   笔记 id / 批注卡 id / 会话 id / 文献 key
 *   opts.session: 已知会话对象（避免再查一次）；opts.locator: 批注定位页码提示
 */
function openDetailDrawer(kind, id, opts = {}) {
  if (!S.data.project) return null
  const o = opts || {}
  const k = kind === 'annotation' || kind === 'chat' || kind === 'ref' ? kind : 'note'
  try {
    const blocked = typeof rightSlotBlockReason === 'function' ? rightSlotBlockReason('detail') : ''
    if (blocked) { toast(rightSlotBlockMessage(blocked), 'warn'); return null }
  } catch { /* ignore */ }
  try { if (typeof closeRefPeek === 'function') closeRefPeek() } catch { /* ignore */ }
  try { if (typeof closeAiPopover === 'function') closeAiPopover() } catch { /* ignore */ }
  try {
    if (S.ui.aiw && S.ui.aiw.open && typeof aiwClose === 'function') aiwClose({ silent: true })
    if (typeof renderAiWritingPanel === 'function') renderAiWritingPanel()
  } catch { /* ignore */ }
  try { if (S.ui.historyOpen && typeof toggleHistory === 'function') toggleHistory(false) } catch { /* ignore */ }
  try { if (typeof assistantV2State !== 'undefined' && assistantV2State.open && typeof closeAssistantV2 === 'function') closeAssistantV2() } catch { /* ignore */ }
  closeDetailDrawer()

  let entity = null
  if (k === 'ref') entity = detailDrawerRef(id)
  else if (k === 'chat') entity = o.session || detailDrawerChat(id)
  else entity = o.note || detailDrawerNote(id)
  if (!entity) {
    toast(tr('peek.kindItemMissing', { kind: tr(DETAIL_DRAWER_KIND_LABEL[k]) }), 'warn')
    return null
  }

  const archived = !!detailDrawerArchiveTip()
  const wrap = h('div', { class: 'wd-ddrawer-wrap', onMousedown: e => { if (e.target === wrap) closeDetailDrawer() } })
  const bodyEl = h('div', { class: 'wd-drawer-body wd-ddrawer-body' })
  const footEl = h('div', { class: 'wd-ddrawer-foot' })
  const titleEl = h('div', { class: 'wd-drawer-title wd-ddrawer-title' }, '')
  const kindEl = h('span', { class: 'wd-ddrawer-kind' }, tr(DETAIL_DRAWER_KIND_LABEL[k]))
  const closeBtn = h('button', {
    type: 'button', class: 'wd-iconbtn', title: tr('lib.detail.closeEsc'), 'aria-label': tr('peek.closeDetails'),
    dataset: { ddrawerClose: '1' },
    onClick: () => closeDetailDrawer(),
  }, ic('close', 14))
  const drawerW = typeof rightSlotWidthPx === 'function' ? rightSlotWidthPx() : 0
  const aside = h('aside', {
    class: 'wd-drawer wd-ddrawer', role: 'dialog', 'aria-modal': 'false', 'aria-label': tr('peek.details'),
    dataset: { ddrawerKind: k },
    style: drawerW ? { width: drawerW + 'px' } : null,
  },
    h('div', { class: 'wd-drawer-head' },
      kindEl,
      h('div', { class: 'grow wd-ddrawer-head' }, titleEl),
      closeBtn,
    ),
    bodyEl,
    footEl,
  )
  wrap.appendChild(aside)

  /** 页脚动作按钮：统一「次要 = 外部打开 / 主要 = 去别处编辑」。 */
  function footBtn(label, onClick, primary, tip, dataset) {
    return h('button', {
      type: 'button',
      class: 'wd-btn wd-btn-sm' + (primary ? ' wd-btn-primary' : ''),
      title: tip || label,
      dataset: dataset || {},
      onClick: onClick,
    }, label)
  }

  function renderRef(r) {
    titleEl.textContent = String(r.title || r.key || tr('lib.material.untitledReference'))
    const authors = (r.creators || []).map(refCreatorDisplayLine).filter(Boolean).join('; ')
    let collPaths = []
    try {
      const nodes = refTreeNodes()
      collPaths = (Array.isArray(r.collectionKeys) ? r.collectionKeys : []).map(k => refCollectionPath(k, nodes)).filter(Boolean)
    } catch { collPaths = [] }
    const ovFields = r.localOverrides ? Object.keys(r.localOverrides) : []
    if (r.status === 'leftProject') bodyEl.appendChild(h('div', { class: 'wd-form-hint' }, tr('lib.ref.removedProjectCollectionRecordCitations')))
    if (r.status === 'missing') bodyEl.appendChild(h('div', { class: 'wd-form-hint wd-err-text' }, tr('lib.ref.notFoundZoteroRecordCitations')))
    if (ovFields.length) bodyEl.appendChild(h('div', { class: 'wd-form-hint' }, (tr('lib.ref.localCorrection') + (ovFields.map(f => REF_OVERRIDE_LABELS[f] || f).join(tr('lib.ref.listSep'))) + tr('lib.ref.citationsExportsUseCorrectionClear'))))
    if (r.attachmentChangedAt) bodyEl.appendChild(h('div', { class: 'wd-form-hint' }, tr('lib.ref.attachmentChangedPageNumbersLocations')))
    let short = ''
    try { short = typeof refPeekRefShort === 'function' ? refPeekRefShort(r) : '' } catch { short = '' }
    if (short) bodyEl.appendChild(h('div', { class: 'wd-ddrawer-meta' }, short))
    const rows = [
      [tr('settings.label41'), authors],
      [tr('lib.refField.date'), (() => { try { return fmtRefDate(r.date) } catch { return refPeekRefYear(r) } })()],
      [tr('aiScope.kindSource'), (() => { try { return refPeekRefSource(r) } catch { return '' } })()],
      [tr('aiRef.volumeIssuePages'), [r.volume, r.issue, r.pages].filter(Boolean).join(' / ')],
      [tr('lib.zotero.changeType'), (() => { try { return r.itemType ? refTypeLabel(r.itemType) : '' } catch { return String(r.itemType || '') } })()],
      [tr('lib.ref.doiLabel'), String(r.DOI || '').trim()],
      [tr('lib.ref.zoteroKey'), String(r.key || '').trim()],
      [tr('lib.ref.collection'), collPaths.join(tr('lib.ref.semicolonSep'))],
    ].filter(row => row[1])
    if (rows.length) {
      bodyEl.appendChild(detailDrawerSection(tr('peek.referenceInfo'), h('div', { class: 'wd-ref-peek-refrows' },
        rows.map(([key, val]) => h('div', { class: 'wd-ref-peek-refrow' },
          h('span', { class: 'wd-ref-peek-refk' }, key),
          h('span', { class: 'wd-ref-peek-refv' }, String(val)))))))
    }
    const tags = (Array.isArray(r.tags) ? r.tags : []).map(t => String((t && t.tag) || t || '')).filter(Boolean)
    if (tags.length) {
      bodyEl.appendChild(detailDrawerSection(tr('lib.refField.tags'), h('div', { class: 'wd-ddrawer-tags' },
        tags.map(t => h('span', { class: 'wd-ddrawer-tag' }, t)))))
    }
    const abstract = String(r.abstractNote || '').trim()
    if (abstract) bodyEl.appendChild(detailDrawerSection(tr('settings.label42'), detailDrawerText(abstract)))
    if (!rows.length && !abstract && !tags.length) bodyEl.appendChild(detailDrawerText(tr('peek.referenceHasNoBibliographicInfo'), true))
    footEl.appendChild(footBtn(tr('lib.ref.openZotero'), () => { try { openExternal('ref', r.key) } catch { /* ignore */ } }, false,
      tr('peek.openReferenceZotero'), { ddrawerExt: 'ref' }))
    footEl.appendChild(h('span', { class: 'grow' }))
    const editBtn = footBtn(ovFields.length ? tr('lib.ref.fixFieldsCount', { n: (ovFields.length) }) : tr('lib.ref.fixCitationFields'), () => {
      if (archived) return
      closeDetailDrawer()
      setTimeout(() => { try { openRefOverrideModal(r) } catch { /* ignore */ } }, 0)
    }, true, archived ? tr('home.archivedToast') : tr('lib.ref.fixThisReferenceSCitation'), { ddrawerEdit: 'ref' })
    editBtn.disabled = archived
    footEl.appendChild(editBtn)
  }

  function renderNote(n, isAnno) {
    let source = ''
    try { source = isAnno ? String(noteSourceLabel(n) || '') : String(noteSourceLabel(n) || '') } catch { source = '' }
    titleEl.textContent = String(n.title || (isAnno ? tr('lib.material.tabRefAnno') : tr('outline.untitledNote')))
    if (source) bodyEl.appendChild(h('div', { class: 'wd-ddrawer-meta' }, source))
    const tags = (Array.isArray(n.tags) ? n.tags : []).map(t => String(t || '')).filter(Boolean)
    if (tags.length) {
      bodyEl.appendChild(h('div', { class: 'wd-ddrawer-tags' }, tags.map(t => h('span', { class: 'wd-ddrawer-tag' }, t))))
    }
    const textEl = h('div', { class: 'wd-ddrawer-text' }, '')
    bodyEl.appendChild(detailDrawerSection(isAnno ? tr('peek.annotationText') : tr('editor.body2'), textEl))
    let quote = ''
    if (isAnno) { try { quote = annotationQuoteText(n) } catch { quote = '' } }
    const paint = (plain) => {
      const raw = plain || quote
      textEl.textContent = raw || tr('peek.noBodyDisplayYet')
      if (!raw) textEl.classList.add('is-muted')
    }
    const known = isAnno ? (quote || String(n.preview || '')) : (n.content !== undefined ? String(n.content || '') : '')
    if (known) {
      let plain = ''
      try { plain = noteReadableText(known) } catch { plain = known }
      paint(String(plain || '').trim())
    } else if (n.preview) {
      paint(String(n.preview))
      const tip = h('div', { class: 'wd-ddrawer-hint' }, tr('peek.readingFullBody'))
      bodyEl.appendChild(tip)
      Promise.resolve(ensureNoteFull(n.id)).then(full => {
        tip.remove()
        let plain = ''
        const raw = full && full.content !== undefined ? full.content : ''
        try { plain = noteReadableText(raw) } catch { plain = String(raw || '') }
        paint(String(plain || '').trim())
      }).catch(() => { tip.textContent = tr('peek.failedLoadFullBodyOpen') })
    } else {
      paint('')
    }
    const zotero = (() => { try { return isZoteroSourcedNote(n) } catch { return false } })()
    footEl.appendChild(footBtn(zotero ? tr('lib.ref.openZotero') : tr('lib.detail.openDefaultApp'), () => {
      if (archived) return
      try { openExternal('note', n.id, zotero ? undefined : { defaultApp: true }) } catch { /* ignore */ }
    }, false, zotero ? tr('peek.openNoteSItemAnnotation') : tr('peek.openNoteSystemDefaultApp2'), { ddrawerExt: zotero ? 'zotero' : 'default' }))
    footEl.appendChild(h('span', { class: 'grow' }))
    footEl.appendChild(footBtn(isAnno ? tr('peek.openAnnotation') : tr('peek.openEditor'), () => {
      closeDetailDrawer()
      try {
        if (isAnno) openDetailInBoard('note', String(n.bookId || ''), { anchor: String(n.id || '') })
        else openDetailInBoard('note', n.id)
      } catch { /* ignore */ }
    }, true, tr('peek.switchOutlineRightPaneEdit'), { ddrawerOpen: 'board' }))
  }

  function renderChat(session) {
    titleEl.textContent = String(session.title || tr('lib.material.newChat'))
    const msgs = Array.isArray(session.messages) ? session.messages : []
    if (msgs.length) bodyEl.appendChild(h('div', { class: 'wd-ddrawer-meta' }, tr('peek.messages', { n: (msgs.length) })))
    const shown = msgs.slice(0, 30)
    if (!shown.length) {
      const fallback = String(session.lastMessage || session.preview || '')
      bodyEl.appendChild(detailDrawerSection(tr('lib.noteSource.aiChat'), detailDrawerText(fallback || tr('peek.chatHasNoMessagesPreview'), !fallback)))
    } else {
      bodyEl.appendChild(detailDrawerSection(tr('aiRef.kindChat'), h('div', { class: 'wd-ddrawer-msgs' }, shown.map(m => {
        const role = String((m && m.role) || '') === 'user' ? tr('board.speakerMe') : tr('shell.assistantLabel')
        let text = ''
        try { text = typeof m.text === 'string' ? m.text : String((m && m.content) || '') } catch { text = '' }
        return h('div', { class: 'wd-ddrawer-msg' },
          h('div', { class: 'wd-ddrawer-msg-role' }, role),
          h('div', { class: 'wd-ddrawer-msg-text' }, clipNoteText(text, 1200) || tr('modal.empty')))
      }))))
      if (msgs.length > shown.length) bodyEl.appendChild(h('div', { class: 'wd-ddrawer-hint' }, tr('peek.showingFirstOnlySeeRest', { n: (shown.length) })))
    }
    footEl.appendChild(h('span', { class: 'grow' }))
    footEl.appendChild(footBtn(tr('peek.openChat'), () => {
      closeDetailDrawer()
      try { openDetailInBoard('chat', session.id) } catch { /* ignore */ }
    }, true, tr('peek.switchOutlineRightPaneSee'), { ddrawerOpen: 'board' }))
  }

  if (k === 'ref') renderRef(entity)
  else if (k === 'chat') renderChat(entity)
  else renderNote(entity, k === 'annotation')

  S.transient.activeDetailDrawerSpec = { kind: k, id, opts: o }
  try { workspaceDrawerHost().appendChild(wrap) } catch { return null }

  let closed = false
  const onKey = e => {
    if (!e || e.key !== 'Escape' || e.isComposing) return
    if (e.preventDefault) e.preventDefault()
    if (e.stopPropagation) e.stopPropagation()
    closeDetailDrawer()
  }
  const closer = () => {
    if (closed) return
    closed = true
    try { document.removeEventListener('keydown', onKey, true) } catch { /* ignore */ }
    try { if (wrap.remove) wrap.remove(); else if (wrap.parentNode) wrap.parentNode.removeChild(wrap) } catch { /* ignore */ }
    if (S.transient.activeDetailDrawerCloser === closer) S.transient.activeDetailDrawerCloser = null
    if (S.transient.activeDetailDrawerSpec && S.transient.activeDetailDrawerSpec.id === id && S.transient.activeDetailDrawerSpec.kind === k) S.transient.activeDetailDrawerSpec = null
  }
  S.transient.activeDetailDrawerCloser = closer
  try { document.addEventListener('keydown', onKey, true) } catch { /* ignore */ }
  return wrap
}
