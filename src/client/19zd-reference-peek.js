/* ───────────────────────── P1-6 ③ 行内参考链接只读浮层 ─────────────────────────
 * ③ 章节右栏的大纲稿里点行内笔记 / 批注 / 对话链接时，就地弹出只读参考浮层：
 * 摘录、出处引用、页码，以及「打开详情」「在 Zotero / 默认应用打开」。
 * 不切到 ②、不触发整页重绘、不卸载编辑器；也绝不在这里调用 ensureNoteFull 读取全文，
 * 只用项目清单里已有的摘要预览（全文留给「打开详情」后按需读取）。 */

function closeRefPeek() {
  const closer = S.transient.activeRefPeekCloser
  S.transient.activeRefPeekCloser = null
  if (closer) { try { closer() } catch { /* ignore */ } }
  try { document.querySelectorAll('.wd-ref-peek').forEach(el => { if (el && typeof el.remove === 'function') el.remove() }) } catch { /* ignore */ }
}

function refPeekClip(text, max) {
  const s = String(text == null ? '' : text)
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  const limit = max || 320
  if (s.length <= limit) return { text: s, clipped: false }
  return { text: s.slice(0, limit).replace(/\s+$/, '') + '…', clipped: true }
}

function refPeekPlainNote(n) {
  const raw = n && n.content !== undefined ? n.content : ((n && n.preview) || '')
  let plain = ''
  try { plain = noteReadableText(raw) } catch { plain = String(raw || '') }
  return String(plain || '').trim()
}

function refPeekWorkLabel(n) {
  let label = ''
  try { label = String(noteSourceLabel(n) || '').trim() } catch { label = '' }
  return label.replace(/\s*·\s*p\.\d+\s*$/i, '').trim()
}

function refPeekPageLabel(n, cite) {
  const loc = String((cite && cite.locator) || '').trim()
  if (loc) return /^p\./i.test(loc) ? loc : `p.${loc}`
  const p = Number(n && n.source && n.source.page)
  return Number.isFinite(p) && p > 0 ? `p.${p}` : ''
}

function refPeekNodeTitle(kind, n, attrs, session) {
  const a = attrs || {}
  if (kind === 'chat') return String((session && session.title) || a.label || '新对话').trim()
  if (kind === 'annotation') {
    const work = refPeekWorkLabel(n)
    if (work) return work
    const t = String((n && n.title) || '').trim()
    if (t) return t
    const lab = String(a.label || '').trim()
    return lab.length > 72 ? lab.slice(0, 72) + '…' : (lab || '批注')
  }
  const t = String((n && n.title) || '').trim()
  if (t) return t
  const lab = String(a.label || '').trim()
  return lab || '未命名笔记'
}

/**
 * 打开只读参考浮层。参数：
 *   kind: 'note' | 'annotation' | 'chat'
 *   attrs: 行内链接节点属性（兜底标题）
 *   note / session: 已解析的摘要对象（只用清单已有字段，不读全文）
 *   anchorEl: 被点的行内链接 DOM（浮层贴在它下方，空间不足翻到上方）
 *   onOpenDetail: 点「打开详情」时调用（由调用方决定切到 ② 右栏打开哪一类详情）
 */
function openReferencePeek(opts) {
  const o = opts || {}
  const kind = o.kind === 'chat' || o.kind === 'annotation' ? o.kind : 'note'
  const attrs = o.attrs || {}
  const n = o.note || null
  const session = o.session || null
  closeRefPeek()

  const kindLabel = kind === 'chat' ? '对话' : kind === 'annotation' ? '批注' : '笔记'
  const title = refPeekNodeTitle(kind, n, attrs, session)
  const meta = []
  const sections = []
  let hint = ''
  let external = null

  if (kind === 'chat') {
    meta.push(h('span', { class: 'wd-ref-peek-pill' }, kindLabel))
    const msgs = session && Array.isArray(session.messages) ? session.messages : []
    if (msgs.length) meta.push(h('span', { class: 'wd-ref-peek-meta-t' }, `${msgs.length} 条消息`))
    let chatText = ''
    try { chatText = chatSessionInsertText(session) } catch { chatText = '' }
    if (!chatText) chatText = String((session && (session.lastMessage || session.preview)) || '')
    if (!chatText) chatText = String(attrs.label || '')
    const ex = refPeekClip(chatText, 320)
    sections.push(h('div', { class: 'wd-ref-peek-sec' },
      h('div', { class: 'wd-ref-peek-k' }, '对话摘录'),
      h('div', { class: 'wd-ref-peek-text' }, ex.text || '（这段对话还没有可预览的消息）'),
    ))
    if (ex.clipped) hint = '已截断 · 打开详情查看完整对话'
  } else if (kind === 'annotation') {
    let cite = null
    try { cite = annotationCitationFor(n) } catch { cite = null }
    const pageLabel = refPeekPageLabel(n, cite)
    meta.push(h('span', { class: 'wd-ref-peek-pill' }, kindLabel))
    if (pageLabel) meta.push(h('span', { class: 'wd-ref-peek-page', dataset: { refPeekPage: '1' } }, pageLabel))
    meta.push(h('span', { class: 'wd-ref-peek-meta-t' }, 'Zotero 批注'))
    let quote = ''
    try { quote = annotationQuoteText(n) } catch { quote = '' }
    if (!quote) quote = String((n && n.preview) || (n && n.title) || attrs.label || '')
    const ex = refPeekClip(quote, 360)
    const citeText = String((cite && cite.preview) || '').trim()
      || [refPeekWorkLabel(n), pageLabel].filter(Boolean).join(' · ')
      || '未匹配到参考文献条目'
    sections.push(h('div', { class: 'wd-ref-peek-sec' },
      h('div', { class: 'wd-ref-peek-k' }, '摘录'),
      h('div', { class: 'wd-ref-peek-quote' }, ex.text || '（这条批注没有摘录文字）'),
    ))
    sections.push(h('div', { class: 'wd-ref-peek-sec' },
      h('div', { class: 'wd-ref-peek-k' }, '引用'),
      h('div', { class: 'wd-ref-peek-cite', dataset: { refPeekCite: '1' } }, citeText),
    ))
    const truncatedList = !(n && n.content !== undefined) && Number((n && n.contentLength) || 0) > String((n && n.preview) || '').length
    if (truncatedList) hint = '当前仅显示摘要 · 打开详情查看全文'
    else if (ex.clipped) hint = '已截断 · 打开详情查看全文'
  } else {
    meta.push(h('span', { class: 'wd-ref-peek-pill' }, kindLabel))
    let source = ''
    try { source = String(noteSourceLabel(n) || '').trim() } catch { source = '' }
    if (source) meta.push(h('span', { class: 'wd-ref-peek-meta-t' }, source))
    else meta.push(h('span', { class: 'wd-ref-peek-meta-t' }, '本地笔记'))
    const plain = refPeekPlainNote(n)
    const ex = refPeekClip(plain || String(attrs.label || ''), 340)
    sections.push(h('div', { class: 'wd-ref-peek-sec' },
      h('div', { class: 'wd-ref-peek-k' }, '摘录'),
      h('div', { class: 'wd-ref-peek-text' }, ex.text || '（这条笔记还没有正文）'),
    ))
    const truncatedList = !(n && n.content !== undefined) && Number((n && n.contentLength) || 0) > String((n && n.preview) || '').length
    if (truncatedList) hint = '当前仅显示摘要 · 打开详情查看全文'
    else if (ex.clipped) hint = '已截断 · 打开详情查看全文'
  }

  if (kind !== 'chat' && n) {
    const zoteroSourced = (() => { try { return isZoteroSourcedNote(n) } catch { return false } })()
    const archived = (() => { try { return projectIsArchived() } catch { return false } })()
    const label = zoteroSourced ? '在 Zotero 中打开' : '默认应用打开'
    const tip = archived ? '项目已归档，当前为只读；取消归档后才能打开' : (zoteroSourced ? '在 Zotero 中打开这条笔记对应的条目 / 批注' : '用系统默认应用打开这条笔记（转成本地 Markdown）')
    external = h('button', {
      type: 'button', class: 'wd-btn wd-btn-sm wd-ref-peek-ext', disabled: archived, title: tip,
      dataset: { refPeekExt: zoteroSourced ? 'zotero' : 'default' },
      onClick: e => {
        if (e && e.stopPropagation) e.stopPropagation()
        if (archived) return
        openExternal('note', n.id, zoteroSourced ? undefined : { defaultApp: true })
      },
    }, ic('external', 12), label)
  }

  const el = h('div', {
    class: 'wd-ref-peek' + (kind === 'annotation' ? ' is-annotation' : kind === 'chat' ? ' is-chat' : ' is-note'),
    role: 'dialog', 'aria-label': `参考预览：${title}`,
    dataset: { refPeek: '1', refPeekKind: kind },
  },
    h('div', { class: 'wd-ref-peek-head' },
      h('span', { class: 'wd-ref-peek-kind' }, kindLabel),
      h('span', { class: 'wd-ref-peek-heading' }, '只读预览'),
      h('button', {
        type: 'button', class: 'wd-ref-peek-x', title: '关闭（Esc）', 'aria-label': '关闭参考预览',
        dataset: { refPeekClose: '1' },
        onClick: e => { if (e && e.stopPropagation) e.stopPropagation(); closeRefPeek() },
      }, ic('close', 12)),
    ),
    h('div', { class: 'wd-ref-peek-body' },
      h('div', { class: 'wd-ref-peek-title', title }, title),
      meta.length ? h('div', { class: 'wd-ref-peek-meta' }, meta) : null,
      ...sections,
      hint ? h('div', { class: 'wd-ref-peek-hint' }, hint) : null,
    ),
    h('div', { class: 'wd-ref-peek-foot' },
      external,
      h('span', { class: 'grow' }),
      h('button', {
        type: 'button', class: 'wd-btn wd-btn-sm wd-btn-primary wd-ref-peek-open',
        title: '到 ② 大纲右栏打开完整详情',
        dataset: { refPeekDetail: '1' },
        onClick: e => {
          if (e && e.stopPropagation) e.stopPropagation()
          closeRefPeek()
          if (typeof o.onOpenDetail === 'function') { try { o.onOpenDetail() } catch { /* ignore */ } }
        },
      }, '打开详情'),
    ),
  )

  let dismiss = null
  let closed = false
  const onKey = e => {
    if (!e || e.key !== 'Escape' || e.isComposing) return
    if (e.preventDefault) e.preventDefault()
    if (e.stopPropagation) e.stopPropagation()
    closeRefPeek()
  }
  const closer = () => {
    if (closed) return
    closed = true
    if (dismiss) { try { dismiss.detach() } catch { /* ignore */ } dismiss = null }
    try { document.removeEventListener('keydown', onKey, true) } catch { /* ignore */ }
    try { if (typeof el.remove === 'function') el.remove(); else if (el.parentNode) el.parentNode.removeChild(el) } catch { /* ignore */ }
    if (S.transient.activeRefPeekCloser === closer) S.transient.activeRefPeekCloser = null
  }
  S.transient.activeRefPeekCloser = closer

  try {
    document.body.appendChild(el)
    const ar = (() => {
      try {
        if (o.anchorEl && typeof o.anchorEl.getBoundingClientRect === 'function') return o.anchorEl.getBoundingClientRect()
      } catch { /* ignore */ }
      return o.rect || { top: 80, bottom: 80, left: 24, right: 24 }
    })()
    const vw = (typeof window !== 'undefined' && window.innerWidth) || 1280
    const vh = (typeof window !== 'undefined' && window.innerHeight) || 800
    const br = el.getBoundingClientRect ? el.getBoundingClientRect() : { width: 340, height: 260 }
    const w = br.width || 340
    const hgt = br.height || 260
    let left = Number.isFinite(ar.left) ? ar.left : 24
    if (left + w > vw - 8) left = (Number.isFinite(ar.right) ? ar.right : left) - w
    left = Math.max(8, Math.min(left, vw - w - 8))
    let top = (Number.isFinite(ar.bottom) ? ar.bottom : (Number.isFinite(ar.top) ? ar.top : 80)) + 8
    if (top + hgt > vh - 8) {
      const above = (Number.isFinite(ar.top) ? ar.top : top) - hgt - 8
      top = above >= 8 ? above : Math.max(8, vh - hgt - 8)
    }
    el.style.left = Math.round(left) + 'px'
    el.style.top = Math.round(top) + 'px'
    dismiss = installRichPopoverDismiss(el, () => closeRefPeek(), { anchorEl: o.anchorEl || null })
    dismiss.attach()
    document.addEventListener('keydown', onKey, true)
  } catch { /* 定位失败 / 测试环境能力缺失时仍保留浮层 */ }
  return el
}
