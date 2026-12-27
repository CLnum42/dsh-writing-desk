/* ───────────────────────── 正文里的行内引用链接跳转（对话 / 批注） ─────────────────────────
 * ③ 右栏「大纲规划」的范围搜索已收口到 19zj-plan-find.js（只搜规划文字与其中链接的笔记全文），
 * 这里只保留正文 chat_ref / anno_ref 点击后的详情跳转，不再做全项目「找相关」检索。
 */

/** 点正文里的对话链接（chat_ref）：切到 ② 大纲右栏的对话详情。 */
function writingOpenChatRef(chatId) {
  const id = String(chatId || '')
  if (!id || !S.data.project) return
  try { void openDetailInBoard('chat', id) } catch { /* ignore */ }
}

/** 正文档内的批注引用链接：点击弹只读参考预览，「打开详情」切到 ② 大纲右栏的批注详情卡。 */
function writingOpenAnnoRef(attrs, ev) {
  const a = attrs || {}
  const aid = String(a.annotationId || '')
  const bid = String(a.noteId || '')
  let card = null
  try { card = aid && typeof annoCardById === 'function' ? annoCardById(aid) : null } catch { card = null }
  if (!card && bid) { try { card = annoCardById(bid) } catch { card = null } }
  if (!card || card.kind !== 'zotero-annotation') { toast('这条批注已不存在', 'warn'); return }
  const bookId = String(card.bookId || bid || '')
  const anchorId = String(card.id || aid || '')
  const anchorEl = ev && ev.target && ev.target.closest ? ev.target.closest('.wd-rd-anno') : null
  try {
    openReferencePeek({
      kind: 'annotation', attrs: a, note: card, anchorEl,
      onOpenDetail: () => { try { void openDetailInBoard('note', bookId, { anchor: anchorId }) } catch { /* ignore */ } },
    })
  } catch { try { void openDetailInBoard('note', bookId, { anchor: anchorId }) } catch { /* ignore */ } }
}
