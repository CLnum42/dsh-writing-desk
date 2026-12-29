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
  if (kind === 'chat') return String((session && session.title) || a.label || tr('lib.material.newChat')).trim()
  if (kind === 'annotation') {
    const work = refPeekWorkLabel(n)
    if (work) return work
    const t = String((n && n.title) || '').trim()
    if (t) return t
    const lab = String(a.label || '').trim()
    return lab.length > 72 ? lab.slice(0, 72) + '…' : (lab || tr('lib.annoType.note'))
  }
  const t = String((n && n.title) || '').trim()
  if (t) return t
  const lab = String(a.label || '').trim()
  return lab || tr('outline.untitledNote')
}

/**
 * 打开只读参考浮层。参数：
 *   kind: 'note' | 'annotation' | 'chat' | 'citation'
 *   attrs: 行内链接节点属性（兜底标题）
 *   note / session: 已解析的摘要对象（只用清单已有字段，不读全文）
 *   refs / label: kind='citation' 时用——文献池里解析到的文献记录与正文夹注原文
 *   anchorEl: 被点的行内链接 DOM（浮层贴在它下方，空间不足翻到上方）
 *   onOpenDetail: 点「打开详情」时调用（由调用方决定切到 ② 右栏打开哪一类详情）
 */
/* 文献夹注浮层用的最小元数据格式化：只用文献池清单已有字段，不读 PDF、不查 Zotero。 */
function refPeekRefAuthors(r) {
  const names = (r && Array.isArray(r.creators) ? r.creators : [])
    .map(c => String((c && (c.lastName || c.name || c.firstName)) || '').trim())
    .filter(Boolean)
  if (!names.length) return ''
  return names.slice(0, 3).join('; ') + (names.length > 3 ? tr('peek.etc') : '')
}

function refPeekRefYear(r) {
  const raw = String((r && (r.date || r.year)) || '').trim()
  const m = raw.match(/(?:^|\D)(1[5-9]\d{2}|20\d{2})(?:\D|$)/)
  return m ? m[1] : raw
}

function refPeekRefSource(r) {
  return String((r && (r.publication || r.publisher || r.university || r.proceedingsTitle || r.websiteTitle)) || '').trim()
}

function refPeekRefShort(r) {
  return [refPeekRefAuthors(r), refPeekRefYear(r)].filter(Boolean).join(' · ') || String((r && r.key) || '')
}

/** 文献夹注浮层的标题：单篇给题名，合引给「N 篇文献合引」。 */
function refPeekCiteTitle(refs, attrs) {
  const list = Array.isArray(refs) ? refs : []
  if (list.length === 1) {
    const t = String((list[0] && list[0].title) || '').trim()
    if (t) return t
  }
  if (list.length > 1) return tr('peek.jointCitationReferences', { n: (list.length) })
  const raw = String((attrs && attrs.key) || '').trim()
  return raw ? tr('peek.unmatchedReference', { raw: (raw) }) : tr('rich.references')
}

/** 注释浮层的标题：优先「注释 N」，再挂注释首行，便于分辨。 */
function refPeekCommentTitle(o) {
  const c = (o && o.comment) || null
  const num = Number(c && c.marker)
  const head = Number.isFinite(num) && num > 0 ? tr('peek.note', { num: (num) }) : tr('editor.notes')
  const text = String((o && o.commentText) || '').replace(/\s+/g, ' ').trim()
  if (!text) return head
  return `${head} · ${text.length > 40 ? text.slice(0, 40) + '…' : text}`
}

function openReferencePeek(opts) {
  const o = opts || {}
  const kind = o.kind === 'chat' || o.kind === 'annotation' || o.kind === 'citation' || o.kind === 'comment' ? o.kind : 'note'
  const attrs = o.attrs || {}
  const n = o.note || null
  const session = o.session || null
  closeRefPeek()

  const citeRefs = kind === 'citation' && Array.isArray(o.refs) ? o.refs.filter(Boolean) : []
  const kindLabel = kind === 'chat' ? tr('aiRef.kindChat') : kind === 'annotation' ? tr('lib.annoType.note') : kind === 'comment' ? tr('editor.notes')
    : kind === 'citation' ? (citeRefs.length > 1 ? tr('peek.refsCitedTogether', { n: (citeRefs.length) }) : tr('aiRef.kindRef')) : tr('aiw.kindNote')
  const title = kind === 'citation' ? refPeekCiteTitle(citeRefs, attrs)
    : kind === 'comment' ? refPeekCommentTitle(o)
    : refPeekNodeTitle(kind, n, attrs, session)
  const meta = []
  const sections = []
  let hint = ''
  let external = null

  if (kind === 'chat') {
    meta.push(h('span', { class: 'wd-ref-peek-pill' }, kindLabel))
    const msgs = session && Array.isArray(session.messages) ? session.messages : []
    if (msgs.length) meta.push(h('span', { class: 'wd-ref-peek-meta-t' }, tr('peek.messages', { n: (msgs.length) })))
    let chatText = ''
    try { chatText = chatSessionInsertText(session) } catch { chatText = '' }
    if (!chatText) chatText = String((session && (session.lastMessage || session.preview)) || '')
    if (!chatText) chatText = String(attrs.label || '')
    const ex = refPeekClip(chatText, 320)
    sections.push(h('div', { class: 'wd-ref-peek-sec' },
      h('div', { class: 'wd-ref-peek-k' }, tr('lib.noteSource.aiChat')),
      h('div', { class: 'wd-ref-peek-text' }, ex.text || tr('peek.noMessagesPreviewChatYet')),
    ))
    if (ex.clipped) hint = tr('peek.truncatedOpenDetailsFullChat')
  } else if (kind === 'annotation') {
    let cite = null
    try { cite = annotationCitationFor(n) } catch { cite = null }
    const pageLabel = refPeekPageLabel(n, cite)
    meta.push(h('span', { class: 'wd-ref-peek-pill' }, kindLabel))
    if (pageLabel) meta.push(h('span', { class: 'wd-ref-peek-page', dataset: { refPeekPage: '1' } }, pageLabel))
    meta.push(h('span', { class: 'wd-ref-peek-meta-t' }, tr('lib.material.zoteroAnnotation')))
    let quote = ''
    try { quote = annotationQuoteText(n) } catch { quote = '' }
    if (!quote) quote = String((n && n.preview) || (n && n.title) || attrs.label || '')
    const ex = refPeekClip(quote, 360)
    const citeText = String((cite && cite.preview) || '').trim()
      || [refPeekWorkLabel(n), pageLabel].filter(Boolean).join(' · ')
      || tr('peek.noMatchingReferenceEntry')
    sections.push(h('div', { class: 'wd-ref-peek-sec' },
      h('div', { class: 'wd-ref-peek-k' }, tr('peek.excerpt')),
      h('div', { class: 'wd-ref-peek-quote' }, ex.text || tr('lib.material.thisAnnotationHasNoExcerpt2')),
    ))
    sections.push(h('div', { class: 'wd-ref-peek-sec' },
      h('div', { class: 'wd-ref-peek-k' }, tr('zoteroPick.signalQuote')),
      h('div', { class: 'wd-ref-peek-cite', dataset: { refPeekCite: '1' } }, citeText),
    ))
    const truncatedList = !(n && n.content !== undefined) && Number((n && n.contentLength) || 0) > String((n && n.preview) || '').length
    if (truncatedList) hint = tr('peek.showingSummaryOnlyOpenDetails')
    else if (ex.clipped) hint = tr('peek.truncatedOpenDetailsFullText')
  } else if (kind === 'citation') {
    // 文献夹注：与笔记 / 批注 / 对话链接同一层级——就地只读预览，弹整窗「文献详情」只在点「打开详情」时发生
    const label = String(o.label || '').replace(/\s+/g, ' ').trim()
    const citeText = label || citeRefs.map(refPeekRefShort).filter(Boolean).join('；')
    sections.push(h('div', { class: 'wd-ref-peek-sec' },
      h('div', { class: 'wd-ref-peek-k' }, tr('peek.bodyCitation')),
      h('div', { class: 'wd-ref-peek-cite', dataset: { refPeekCite: '1' } }, citeText || tr('peek.noReferenceFilled')),
    ))
    if (!citeRefs.length) {
      hint = tr('peek.referenceNotFoundReferencePool')
    } else if (citeRefs.length === 1) {
      const r = citeRefs[0]
      const typeLabel = (() => {
        const t = String(r.itemType || '')
        if (!t) return ''
        try { return typeof refTypeLabel === 'function' ? refTypeLabel(t) : t } catch { return t }
      })()
      if (refPeekRefShort(r)) meta.push(h('span', { class: 'wd-ref-peek-meta-t' }, refPeekRefShort(r)))
      if (typeLabel) meta.push(h('span', { class: 'wd-ref-peek-pill' }, typeLabel))
      const rows = [
        [tr('settings.label41'), refPeekRefAuthors(r)],
        [tr('lib.refField.date'), refPeekRefYear(r)],
        [tr('aiScope.kindSource'), refPeekRefSource(r)],
        [tr('aiRef.volumeIssuePages'), [r.volume, r.issue, r.pages].filter(Boolean).join(' / ')],
        ['DOI', String(r.DOI || '').trim()],
      ].filter(row => row[1])
      if (rows.length) {
        sections.push(h('div', { class: 'wd-ref-peek-sec' },
          h('div', { class: 'wd-ref-peek-k' }, tr('peek.referenceInfo')),
          h('div', { class: 'wd-ref-peek-refrows' }, rows.map(([k, v]) => h('div', { class: 'wd-ref-peek-refrow' },
            h('span', { class: 'wd-ref-peek-refk' }, k), h('span', { class: 'wd-ref-peek-refv' }, String(v))))),
        ))
      }
      if (r.abstractNote) hint = tr('peek.openDetailsSeeAbstractCollection')
      external = h('button', {
        type: 'button', class: 'wd-btn wd-btn-sm wd-ref-peek-ext',
        title: tr('peek.openReferenceZotero'),
        dataset: { refPeekExt: 'ref' },
        onClick: e => { if (e && e.stopPropagation) e.stopPropagation(); openExternal('ref', r.key) },
      }, ic('external', 12), tr('lib.ref.openZotero'))
    } else {
      // 合引（一个夹注挂多篇）：逐篇列出，点某篇单独看它的详情
      sections.push(h('div', { class: 'wd-ref-peek-sec' },
        h('div', { class: 'wd-ref-peek-k' }, tr('peek.refsCitedTogether', { n: (citeRefs.length) })),
        h('div', { class: 'wd-ref-peek-citelist' }, citeRefs.map(r => h('button', {
          type: 'button', class: 'wd-ref-peek-citerow',
          title: String(r.title || r.key || ''),
          dataset: { refPeekCiteKey: String(r.key || '') },
          onClick: e => {
            if (e && e.stopPropagation) e.stopPropagation()
            closeRefPeek()
            if (typeof o.onOpenDetail === 'function') { try { o.onOpenDetail(r.key) } catch { /* ignore */ } }
          },
        }, h('span', { class: 'wd-ref-peek-citerow-t' }, String(r.title || r.key || tr('lib.material.untitledReference'))),
          h('span', { class: 'wd-ref-peek-citerow-m' }, refPeekRefShort(r))))),
      ))
      hint = tr('peek.eachReferenceGroupedCitationCan')
    }
  } else if (kind === 'comment') {
    // 注释上标：点一下先只读看，改注释走浮层里的「改注释」（与夹注「改这条引用」同一口径）
    const c = o.comment || null
    const num = Number(c && c.marker)
    meta.push(h('span', { class: 'wd-ref-peek-pill' }, kindLabel))
    if (Number.isFinite(num) && num > 0) meta.push(h('span', { class: 'wd-ref-peek-page' }, tr('peek.no', { num: (num) })))
    const ex = refPeekClip(String(o.commentText || ''), 520)
    sections.push(h('div', { class: 'wd-ref-peek-sec' },
      h('div', { class: 'wd-ref-peek-k' }, tr('peek.noteText')),
      h('div', { class: 'wd-ref-peek-text' }, ex.text || tr('peek.noteHasNoContentYet')),
    ))
    if (ex.clipped) hint = tr('peek.truncatedClickEditNoteView')
  } else {
    meta.push(h('span', { class: 'wd-ref-peek-pill' }, kindLabel))
    let source = ''
    try { source = String(noteSourceLabel(n) || '').trim() } catch { source = '' }
    if (source) meta.push(h('span', { class: 'wd-ref-peek-meta-t' }, source))
    else meta.push(h('span', { class: 'wd-ref-peek-meta-t' }, tr('lib.noteSource.localNote')))
    const plain = refPeekPlainNote(n)
    const ex = refPeekClip(plain || String(attrs.label || ''), 340)
    sections.push(h('div', { class: 'wd-ref-peek-sec' },
      h('div', { class: 'wd-ref-peek-k' }, tr('peek.excerpt')),
      h('div', { class: 'wd-ref-peek-text' }, ex.text || tr('peek.noteHasNoBodyText')),
    ))
    const truncatedList = !(n && n.content !== undefined) && Number((n && n.contentLength) || 0) > String((n && n.preview) || '').length
    if (truncatedList) hint = tr('peek.showingSummaryOnlyOpenDetails')
    else if (ex.clipped) hint = tr('peek.truncatedOpenDetailsFullText')
  }

  if (kind !== 'chat' && n) {
    const zoteroSourced = (() => { try { return isZoteroSourcedNote(n) } catch { return false } })()
    const archived = (() => { try { return projectIsArchived() } catch { return false } })()
    const label = zoteroSourced ? tr('lib.ref.openZotero') : tr('lib.detail.openDefaultApp')
    const tip = archived ? tr('peek.projectArchivedReadOnlyUnarchive') : (zoteroSourced ? tr('peek.openNoteSItemAnnotation') : tr('peek.openNoteSystemDefaultApp'))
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
    class: 'wd-ref-peek' + (kind === 'annotation' ? ' is-annotation' : kind === 'chat' ? ' is-chat' : kind === 'citation' ? ' is-citation' : ' is-note'),
    role: 'dialog', 'aria-label': tr('peek.referencePreview', { name: tr(title) }),
    dataset: { refPeek: '1', refPeekKind: kind },
  },
    h('div', { class: 'wd-ref-peek-head' },
      h('span', { class: 'wd-ref-peek-kind' }, tr(kindLabel)),
      h('span', { class: 'wd-ref-peek-heading' }, tr('peek.readOnlyPreview')),
      h('button', {
        type: 'button', class: 'wd-ref-peek-x', title: tr('lib.detail.closeEsc'), 'aria-label': tr('peek.closeReferencePreview'),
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
      // 「改」永远是浮层里的显式按钮：夹注 → 改这条引用；批注引用 → 换一条批注；注释 → 改注释
      typeof o.onEdit === 'function' ? h('button', {
        type: 'button', class: 'wd-btn wd-btn-sm wd-ref-peek-edit' + (kind === 'comment' ? ' wd-btn-primary' : ''),
        title: String(o.editTitle || ''),
        dataset: { refPeekEdit: '1' },
        onClick: e => {
          if (e && e.stopPropagation) e.stopPropagation()
          closeRefPeek()
          try { o.onEdit() } catch { /* ignore */ }
        },
      }, ic('pen', 12), String(o.editLabel || tr('aiw.edit'))) : null,
      typeof o.onSwap === 'function' ? h('button', {
        type: 'button', class: 'wd-btn wd-btn-sm wd-ref-peek-edit',
        title: String(o.swapTitle || tr('rich.switchAnnotation')),
        dataset: { refPeekSwap: '1' },
        onClick: e => {
          if (e && e.stopPropagation) e.stopPropagation()
          closeRefPeek()
          try { o.onSwap() } catch { /* ignore */ }
        },
      }, ic('refresh', 12), String(o.swapLabel || tr('rich.switchAnnotation'))) : null,
      h('span', { class: 'grow' }),
      kind === 'comment' || typeof o.onOpenDetail !== 'function' ? null : h('button', {
        type: 'button', class: 'wd-btn wd-btn-sm wd-btn-primary wd-ref-peek-open',
        title: kind === 'citation' ? tr('peek.openReferenceDetailsDrawerPlace') : tr('peek.openDetailsDrawerPlaceWithout'),
        dataset: { refPeekDetail: '1' },
        onClick: e => {
          if (e && e.stopPropagation) e.stopPropagation()
          closeRefPeek()
          if (typeof o.onOpenDetail === 'function') { try { o.onOpenDetail() } catch { /* ignore */ } }
        },
      }, tr('peek.openDetails')),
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
    let top = (Number.isFinite(ar.bottom) ? ar.bottom : (Number.isFinite(ar.top) ? ar.top : 80)) + 8
    // 正文里的行内胶囊（prefer: 'side'）优先贴到它右侧：正文行很宽，浮层压在下一行会挡住正在读的句子
    if (o.prefer === 'side') {
      const atRight = (Number.isFinite(ar.right) ? ar.right : left) + 10
      const atLeft = (Number.isFinite(ar.left) ? ar.left : left) - 10 - w
      const topAligned = Math.max(8, Math.min((Number.isFinite(ar.top) ? ar.top : top) - 6, vh - hgt - 8))
      if (atRight + w <= vw - 8) { left = atRight; top = topAligned }
      else if (atLeft >= 8) { left = atLeft; top = topAligned }
    }
    if (left + w > vw - 8) left = (Number.isFinite(ar.right) ? ar.right : left) - w
    left = Math.max(8, Math.min(left, vw - w - 8))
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

/**
 * 文献夹注点开的统一入口（正文编辑器内 / 注释区 / 任何渲染了 .wd-rd-cite 的位置）：
 * 先给只读参考浮层（与 ③ 右栏规划稿、批注引用同一层级），要改引用再点浮层里的「改这条引用」。
 *   opts: { key: 夹注上的 data-cite-key（可多篇 'K1,K2'）, label: 夹注原文, anchorEl,
 *           prefer: 'side'（正文宽栏用，贴右侧）, onEdit: 进入编辑引用选择器, onOpenDetail }
 */
function openCitationPeek(anchorEl, opts = {}) {
  const o = opts || {}
  const raw = String(o.key == null ? '' : o.key).trim()
  let keys = []
  try { keys = splitCiteKeys(raw) } catch { keys = raw ? [raw] : [] }
  const pool = Array.isArray(S.data.refs) ? S.data.refs : []
  const refs = keys.map(k => pool.find(r => r && String(r.key) === k)).filter(Boolean)
  const label = String(o.label || '').trim()
    || (anchorEl && typeof anchorEl.textContent === 'string' ? anchorEl.textContent.trim() : '')
  return openReferencePeek({
    kind: 'citation',
    attrs: { key: raw },
    refs,
    label,
    anchorEl: anchorEl || null,
    prefer: o.prefer || 'side',
    onEdit: typeof o.onEdit === 'function' ? o.onEdit : null,
    editLabel: tr('peek.editCitation'),
    editTitle: tr('peek.editReferencePageSurroundingText'),
    // 「打开详情」的落点由调用方决定（详情抽屉 openDetailDrawer），本模块不反向依赖它
    onOpenDetail: typeof o.onOpenDetail === 'function' ? o.onOpenDetail : null,
  })
}
