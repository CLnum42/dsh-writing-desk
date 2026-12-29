/* ── P0-2：批注 / 摘录 → 结构化引文块（blockquote + citation） ── */

const ANNOTATION_EXCERPT_SOFT_LIMIT = 260

/** 批注摘录与结构化引用的原始材料：key 只在文献池收录时有效，locator 取批注页码。 */
function annotationExcerptPayload(n) {
  const cite = annotationCitationFor(n)
  return {
    key: cite && cite.hasRef ? String(cite.key || '') : '',
    locator: String((cite && cite.locator) || '').trim(),
    source: (() => { try { return String(annoWorkLabel(n) || '').trim() } catch { return '' } })(),
    quote: annotationQuoteText(n),
  }
}

/** 把文献加入本章可引范围（章节已有范围时），避免引用检查误报「未分配给本章」。 */
function annotationExcerptAddRefKey(chapter, key) {
  if (!chapter || !key) return
  const pool = Array.isArray(chapter.refKeys) ? chapter.refKeys : []
  if (pool.length && !expandCitationKeys(pool).includes(key)) chapter.refKeys = [...pool, key]
}

/** 无正式文献键时，把来源与页码作为摘录末尾的括注文本；有 key 时交给结构化 citation。 */
function annotationExcerptDisplayText(n, quoteOverride) {
  const payload = annotationExcerptPayload(n)
  const quote = String(quoteOverride == null ? payload.quote : quoteOverride).trim()
  if (!quote) return ''
  if (payload.key) return quote
  const bits = []
  if (payload.source) bits.push(payload.source)
  if (payload.locator) bits.push(`p.${payload.locator}`)
  return bits.length ? tr('lib.material.quoteWithMetaParen', { quote, meta: bits.join(tr('lib.material.commaSep')) }) : quote
}

/** 编辑器不可用时的 Markdown 降级：引用块 + 结构化引用标记（后续加载会迁移回 doc 节点）。 */
function annotationExcerptMarkdown(n, quoteOverride) {
  const payload = annotationExcerptPayload(n)
  const quote = annotationExcerptDisplayText(n, quoteOverride)
  if (!quote) return ''
  const lines = quote.replace(/\r\n?/g, '\n').split('\n').map(line => line.replace(/^>\s?/, '').trim())
  const body = lines.map(line => (line ? `> ${line}` : '>')).join('\n')
  const marker = payload.key ? `[[cite:${buildCitationRaw(payload.key, '', '', payload.locator)}]]` : ''
  return marker ? `${body} ${marker}` : body
}

/** 把摘录插入已挂载的正文编辑器；成功后同步章节引用池、刷新引用显示并保留编辑器撤销栈。 */
function annotationExcerptApplyToEditor(handle, chapter, n, quoteOverride, pos) {
  if (!handle || !chapter || !n) return false
  const payload = annotationExcerptPayload(n)
  const bodyText = annotationExcerptDisplayText(n, quoteOverride)
  if (!bodyText) return false
  const ok = insertRichEditorTextWithCitation(handle, bodyText, {
    key: payload.key, prefix: '', suffix: '', locator: payload.locator,
  }, pos)
  if (!ok) return false
  annotationExcerptAddRefKey(chapter, payload.key)
  scheduleSave()
  try { refreshRichCitationsInDom() } catch { /* ignore */ }
  try { hydrateRichMedia(handle.view && handle.view.dom) } catch { /* ignore */ }
  try { handle.focus() } catch { /* ignore */ }
  return true
}

/** 长摘录先给作者一次删减机会；短摘录直接确认。 */
function annotationExcerptRequestText(n, onConfirm) {
  const full = annotationQuoteText(n)
  if (!full) { toast(tr('lib.material.thisAnnotationHasNoExcerpt'), 'warn'); return }
  if (full.length <= ANNOTATION_EXCERPT_SOFT_LIMIT) { onConfirm(full); return }
  const ta = h('textarea', {
    class: 'wd-input wd-anno-excerpt-input', rows: '8', 'aria-label': tr('lib.material.excerptTextQuote'),
    placeholder: tr('lib.material.keepOnlySentencesYouActually'),
  })
  ta.value = full
  const count = h('div', { class: 'wd-form-hint wd-anno-excerpt-count' }, '')
  const syncCount = () => {
    const len = String(ta.value || '').trim().length
    count.textContent = (tr('lib.material.excerptLenAdvice', { len }))
  }
  ta.addEventListener('input', syncCount)
  syncCount()
  showModal({
    title: tr('lib.material.chooseExcerptQuote'),
    width: 620,
    content: h('div', { class: 'wd-anno-excerpt-edit' },
      h('div', { class: 'wd-form-hint' }, (tr('lib.material.longAnnoExcerptHint', { n: full.length }))),
      ta,
      count,
    ),
    footer: [
      h('button', { type: 'button', class: 'wd-btn', onClick: () => closeModal() }, tr('common.cancel')),
      h('button', {
        type: 'button', class: 'wd-btn wd-btn-primary',
        onClick: () => {
          const text = String(ta.value || '').trim()
          if (!text) { toast(tr('lib.material.excerptCannotBeEmpty'), 'warn'); return }
          closeModal()
          onConfirm(text)
        },
      }, tr('lib.material.insertExcerpt')),
    ],
  })
  setTimeout(() => { try { ta.focus() } catch { /* ignore */ } }, 30)
}
