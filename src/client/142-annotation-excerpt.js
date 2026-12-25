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
  if (pool.length && !pool.includes(key)) chapter.refKeys = [...pool, key]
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
  return bits.length ? `${quote}（${bits.join('，')}）` : quote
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
  if (!full) { toast('这条批注没有可插入的摘录文字', 'warn'); return }
  if (full.length <= ANNOTATION_EXCERPT_SOFT_LIMIT) { onConfirm(full); return }
  const ta = h('textarea', {
    class: 'wd-input wd-anno-excerpt-input', rows: '8', 'aria-label': '要引用的摘录文字',
    placeholder: '只保留真正要引用的句子…',
  })
  ta.value = full
  const count = h('div', { class: 'wd-form-hint wd-anno-excerpt-count' }, '')
  const syncCount = () => {
    const len = String(ta.value || '').trim().length
    count.textContent = `当前 ${len} 字 · 建议只保留真正要引用的句子`
  }
  ta.addEventListener('input', syncCount)
  syncCount()
  showModal({
    title: '选择要引用的摘录',
    width: 620,
    content: h('div', { class: 'wd-anno-excerpt-edit' },
      h('div', { class: 'wd-form-hint' }, `这条批注较长（${full.length} 字）。插入前可以删减；源文与页码会自动保留，插入后仍可继续改。`),
      ta,
      count,
    ),
    footer: [
      h('button', { type: 'button', class: 'wd-btn', onClick: () => closeModal() }, '取消'),
      h('button', {
        type: 'button', class: 'wd-btn wd-btn-primary',
        onClick: () => {
          const text = String(ta.value || '').trim()
          if (!text) { toast('摘录不能为空', 'warn'); return }
          closeModal()
          onConfirm(text)
        },
      }, '插入摘录'),
    ],
  })
  setTimeout(() => { try { ta.focus() } catch { /* ignore */ } }, 30)
}

/** 直接读取当前目标章节已挂载的正文编辑器（避免依赖 19u 的查找函数导致模块环）。 */
function annotationExcerptDirectHandle(chapter) {
  if (!chapter) return null
  const map = S.transient.richChapterEditors
  if (!map) return null
  const direct = map.get(chapter.id)
  if (direct && direct.handle && direct.handle.view) {
    const dom = direct.handle.view.dom
    if (!dom || dom.isConnected !== false) return direct.handle
  }
  if (chapter.children && chapter.children.length) {
    const stack = Array.isArray(chapter.children) ? [...chapter.children] : []
    while (stack.length) {
      const node = stack.shift()
      if (!node) continue
      const e = map.get(node.id)
      if (e && e.mode === 'subtree' && e.handle && e.handle.view) return e.handle
      if (Array.isArray(node.children) && node.children.length) stack.push(...node.children)
    }
  }
  return null
}

/** 在刚切到 ③ 章节时等待富文本编辑器挂载；找不到再让调用方决定是否降级。 */
function annotationExcerptWaitForEditor(chapterId, tries, done) {
  const hit = findChapter(S.data.outline, chapterId)
  const node = hit && hit.node
  const handle = node ? annotationExcerptDirectHandle(node) : null
  if (handle) { done(node, handle); return }
  if (tries <= 0) { done(node, null); return }
  setTimeout(() => { annotationExcerptWaitForEditor(chapterId, tries - 1, done) }, 40)
}

/** 编辑器不可用时的纯文本降级：写回 Markdown 引用块，再让下一次挂载重建 doc。 */
function insertAnnotationExcerptFallback(chapter, note, quoteText) {
  if (!chapter) return false
  const md = annotationExcerptMarkdown(note, quoteText)
  if (!md) return false
  const prefix = String(chapter.draft || '').trim() ? '\n\n' : ''
  insertDraftText(chapter, `${prefix}${md}\n`)
  annotationExcerptAddRefKey(chapter, annotationExcerptPayload(note).key)
  try { chapter.doc = normalizeRichDoc(markdownToRichDoc(String(chapter.draft || ''))) } catch { /* ignore */ }
  try { refreshRichCitationsInDom() } catch { /* ignore */ }
  return true
}

/**
 * 从 ① / ② 的批注详情或批注行插入为摘录：
 * 当前已在正文编辑器 → 直接插入；在素材 / 大纲 → 先切到 ③ 目标章节，等编辑器挂载后再插入，保留 ⌘Z 撤销。
 */
function insertAnnotationExcerpt(noteOrId, opts = {}) {
  if (projectIsArchived()) { toast('项目已归档，当前为只读；取消归档后才能插入摘录', 'warn'); return false }
  const note = typeof noteOrId === 'string'
    ? (S.data.notes || []).find(n => n && n.id === noteOrId)
    : noteOrId
  if (!note || !isAnnotationNote(note)) { toast('找不到这条批注', 'warn'); return false }
  const quote = annotationQuoteText(note)
  if (!quote) { toast('这条批注没有可插入的摘录文字', 'warn'); return false }
  const hit = findChapter(S.data.outline, opts.chapterId || S.ui.selectedChapterId)
  if (!hit) { toast('请先在 ② 大纲或 ③ 章节里选中要插入的章节', 'warn'); return false }
  const targetId = hit.node.id
  const payload = annotationExcerptPayload(note)
  const doneText = payload.key ? '已插入引文块（含引用与页码）· ⌘Z 可撤销' : '已插入摘录（文献未收录，未生成结构化引用）· ⌘Z 可撤销'

  const commit = text => {
    const liveHit = findChapter(S.data.outline, targetId)
    const chapter = liveHit && liveHit.node
    if (!chapter) { toast('目标章节已不存在', 'warn'); return }
    const handle = annotationExcerptDirectHandle(chapter)
    if (handle && annotationExcerptApplyToEditor(handle, chapter, note, text)) {
      toast(doneText)
      return
    }
    if (!opts.goToChapter) { toast('插入引文块失败', 'err'); return }
    setSeg('draft')
    if (S.ui.selectedChapterId !== targetId) { try { selectChapter(targetId) } catch { /* ignore */ } }
    annotationExcerptWaitForEditor(targetId, 15, (node, editorHandle) => {
      const live = node || ((findChapter(S.data.outline, targetId) || {}).node)
      if (!live) return
      if (editorHandle && annotationExcerptApplyToEditor(editorHandle, live, note, text)) {
        toast(doneText)
        return
      }
      if (insertAnnotationExcerptFallback(live, note, text)) {
        toast(payload.key ? '已插入引文块（当前为纯文本编辑，可在正文中调整）' : '已插入摘录（当前为纯文本编辑）', 'warn')
      } else {
        toast('插入摘录失败', 'err')
      }
    })
  }
  annotationExcerptRequestText(note, commit)
  return true
}