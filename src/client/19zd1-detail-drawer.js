/* ───────────────────────── 详情抽屉：所有「打开详情」的统一落点 ─────────────────────────
 * 「点开 = 就地看」的三级统一口径：
 *   轻看 → .wd-ref-peek 只读小浮层（352px，贴着被点的链接）
 *   深看 → 本文件的详情抽屉（右侧滑出，不换视图、不卸载编辑器、不是整窗弹窗）
 *   改 / 管理 → 抽屉页脚的显式跳转（「在 ② 中打开」「打开完整文献详情」）
 * 四种素材（笔记 / 文献 / 批注 / 对话）共用同一个壳，只是正文与页脚动作不同；
 * 抽屉只读：不写 S.data，正文全文按需 ensureNoteFull 懒读。 */

function closeDetailDrawer() {
  const closer = S.transient.activeDetailDrawerCloser
  S.transient.activeDetailDrawerCloser = null
  if (closer) { try { closer() } catch { /* ignore */ } }
  try { document.querySelectorAll('.wd-ddrawer-wrap').forEach(el => { if (el && typeof el.remove === 'function') el.remove() }) } catch { /* ignore */ }
}

const DETAIL_DRAWER_KIND_LABEL = { note: '笔记', annotation: '批注', chat: '对话', ref: '文献' }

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
  try { return projectIsArchived() ? '项目已归档，当前为只读' : '' } catch { return '' }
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
  closeDetailDrawer()

  let entity = null
  if (k === 'ref') entity = detailDrawerRef(id)
  else if (k === 'chat') entity = o.session || detailDrawerChat(id)
  else entity = o.note || detailDrawerNote(id)
  if (!entity) {
    toast(`${DETAIL_DRAWER_KIND_LABEL[k]}已不存在`, 'warn')
    return null
  }

  const archived = !!detailDrawerArchiveTip()
  const wrap = h('div', { class: 'wd-ddrawer-wrap', onMousedown: e => { if (e.target === wrap) closeDetailDrawer() } })
  const bodyEl = h('div', { class: 'wd-drawer-body wd-ddrawer-body' })
  const footEl = h('div', { class: 'wd-ddrawer-foot' })
  const titleEl = h('div', { class: 'wd-drawer-title wd-ddrawer-title' }, '')
  const kindEl = h('span', { class: 'wd-ddrawer-kind' }, DETAIL_DRAWER_KIND_LABEL[k])
  const closeBtn = h('button', {
    type: 'button', class: 'wd-iconbtn', title: '关闭（Esc）', 'aria-label': '关闭详情',
    dataset: { ddrawerClose: '1' },
    html: ic('close', 14),
    onClick: () => closeDetailDrawer(),
  })
  const aside = h('aside', {
    class: 'wd-drawer wd-ddrawer', role: 'dialog', 'aria-modal': 'false', 'aria-label': '详情',
    dataset: { ddrawerKind: k },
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
    titleEl.textContent = String(r.title || r.key || '未命名文献')
    let short = ''
    try { short = typeof refPeekRefShort === 'function' ? refPeekRefShort(r) : '' } catch { short = '' }
    if (short) bodyEl.appendChild(h('div', { class: 'wd-ddrawer-meta' }, short))
    const rows = [
      ['作者', (() => { try { return refPeekRefAuthors(r) } catch { return '' } })()],
      ['年份', (() => { try { return refPeekRefYear(r) } catch { return '' } })()],
      ['来源', (() => { try { return refPeekRefSource(r) } catch { return '' } })()],
      ['卷期页', [r.volume, r.issue, r.pages].filter(Boolean).join(' / ')],
      ['DOI', String(r.DOI || '').trim()],
      ['类型', String(r.itemType || '').trim()],
    ].filter(row => row[1])
    if (rows.length) {
      bodyEl.appendChild(detailDrawerSection('文献信息', h('div', { class: 'wd-ref-peek-refrows' },
        rows.map(([key, val]) => h('div', { class: 'wd-ref-peek-refrow' },
          h('span', { class: 'wd-ref-peek-refk' }, key),
          h('span', { class: 'wd-ref-peek-refv' }, String(val)))))))
    }
    const abstract = String(r.abstractNote || '').trim()
    if (abstract) {
      const ex = refPeekClip(abstract, 1600)
      bodyEl.appendChild(detailDrawerSection('摘要', detailDrawerText(ex.text)))
    }
    const tags = (Array.isArray(r.tags) ? r.tags : []).map(t => String((t && t.tag) || t || '')).filter(Boolean)
    if (tags.length) {
      bodyEl.appendChild(detailDrawerSection('标签', h('div', { class: 'wd-ddrawer-tags' },
        tags.slice(0, 16).map(t => h('span', { class: 'wd-ddrawer-tag' }, t)))))
    }
    if (!rows.length && !abstract && !tags.length) bodyEl.appendChild(detailDrawerText('这篇文献还没有题录信息，可在素材·文献页补全。', true))
    footEl.appendChild(footBtn('在 Zotero 中打开', () => { try { openExternal('ref', r.key) } catch { /* ignore */ } }, false,
      '在 Zotero 中打开这篇文献', { ddrawerExt: 'ref' }))
    footEl.appendChild(h('span', { class: 'grow' }))
    footEl.appendChild(footBtn('打开完整文献详情', () => {
      closeDetailDrawer()
      try { openRefModal(String(r.key || '')) } catch { /* ignore */ }
    }, true, '整窗文献详情：题录、摘要、集合与本地修正字段', { ddrawerFull: 'ref' }))
  }

  function renderNote(n, isAnno) {
    let source = ''
    try { source = isAnno ? String(noteSourceLabel(n) || '') : String(noteSourceLabel(n) || '') } catch { source = '' }
    titleEl.textContent = String(n.title || (isAnno ? '文献批注' : '未命名笔记'))
    if (source) bodyEl.appendChild(h('div', { class: 'wd-ddrawer-meta' }, source))
    const tags = (Array.isArray(n.tags) ? n.tags : []).map(t => String(t || '')).filter(Boolean)
    if (tags.length) {
      bodyEl.appendChild(h('div', { class: 'wd-ddrawer-tags' }, tags.map(t => h('span', { class: 'wd-ddrawer-tag' }, t))))
    }
    const textEl = h('div', { class: 'wd-ddrawer-text' }, '')
    bodyEl.appendChild(detailDrawerSection(isAnno ? '批注原文' : '正文', textEl))
    let quote = ''
    if (isAnno) { try { quote = annotationQuoteText(n) } catch { quote = '' } }
    const paint = (plain) => {
      const raw = plain || quote
      textEl.textContent = raw || '（还没有可显示的正文）'
      if (!raw) textEl.classList.add('is-muted')
    }
    const known = isAnno ? (quote || String(n.preview || '')) : (n.content !== undefined ? String(n.content || '') : '')
    if (known) {
      let plain = ''
      try { plain = noteReadableText(known) } catch { plain = known }
      paint(String(plain || '').trim())
    } else if (n.preview) {
      paint(String(n.preview))
      const tip = h('div', { class: 'wd-ddrawer-hint' }, '正在读取完整正文…')
      bodyEl.appendChild(tip)
      Promise.resolve(ensureNoteFull(n.id)).then(full => {
        tip.remove()
        let plain = ''
        const raw = full && full.content !== undefined ? full.content : ''
        try { plain = noteReadableText(raw) } catch { plain = String(raw || '') }
        paint(String(plain || '').trim())
      }).catch(() => { tip.textContent = '完整正文读取失败，可在 ② 中打开后重试' })
    } else {
      paint('')
    }
    const zotero = (() => { try { return isZoteroSourcedNote(n) } catch { return false } })()
    footEl.appendChild(footBtn(zotero ? '在 Zotero 中打开' : '默认应用打开', () => {
      if (archived) return
      try { openExternal('note', n.id, zotero ? undefined : { defaultApp: true }) } catch { /* ignore */ }
    }, false, zotero ? '在 Zotero 中打开这条笔记对应的条目 / 批注' : '用系统默认应用打开这条笔记', { ddrawerExt: zotero ? 'zotero' : 'default' }))
    footEl.appendChild(h('span', { class: 'grow' }))
    footEl.appendChild(footBtn(isAnno ? '在 ② 中打开批注' : '在 ② 中打开编辑', () => {
      closeDetailDrawer()
      try {
        if (isAnno) openDetailInBoard('note', String(n.bookId || ''), { anchor: String(n.id || '') })
        else openDetailInBoard('note', n.id)
      } catch { /* ignore */ }
    }, true, '切到 ② 大纲右栏，在那里编辑 / 定位', { ddrawerOpen: 'board' }))
  }

  function renderChat(session) {
    titleEl.textContent = String(session.title || '新对话')
    const msgs = Array.isArray(session.messages) ? session.messages : []
    if (msgs.length) bodyEl.appendChild(h('div', { class: 'wd-ddrawer-meta' }, `${msgs.length} 条消息`))
    const shown = msgs.slice(0, 30)
    if (!shown.length) {
      const fallback = String(session.lastMessage || session.preview || '')
      bodyEl.appendChild(detailDrawerSection('对话摘录', detailDrawerText(fallback || '这段对话还没有可预览的消息', !fallback)))
    } else {
      bodyEl.appendChild(detailDrawerSection('对话', h('div', { class: 'wd-ddrawer-msgs' }, shown.map(m => {
        const role = String((m && m.role) || '') === 'user' ? '我' : '助手'
        let text = ''
        try { text = typeof m.text === 'string' ? m.text : String((m && m.content) || '') } catch { text = '' }
        return h('div', { class: 'wd-ddrawer-msg' },
          h('div', { class: 'wd-ddrawer-msg-role' }, role),
          h('div', { class: 'wd-ddrawer-msg-text' }, clipNoteText(text, 1200) || '（空）'))
      }))))
      if (msgs.length > shown.length) bodyEl.appendChild(h('div', { class: 'wd-ddrawer-hint' }, `只显示前 ${shown.length} 条，其余在 ② 中查看`))
    }
    footEl.appendChild(h('span', { class: 'grow' }))
    footEl.appendChild(footBtn('在 ② 中打开对话', () => {
      closeDetailDrawer()
      try { openDetailInBoard('chat', session.id) } catch { /* ignore */ }
    }, true, '切到 ② 大纲右栏查看完整对话', { ddrawerOpen: 'board' }))
  }

  if (k === 'ref') renderRef(entity)
  else if (k === 'chat') renderChat(entity)
  else renderNote(entity, k === 'annotation')

  try { document.body.appendChild(wrap) } catch { return null }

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
  }
  S.transient.activeDetailDrawerCloser = closer
  try { document.addEventListener('keydown', onKey, true) } catch { /* ignore */ }
  return wrap
}
