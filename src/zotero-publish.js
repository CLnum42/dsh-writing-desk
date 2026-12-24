import { noteBaseHash } from './zotero-notes.js'
export function noteToZoteroHtml(note) {
  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  const parts = []
  const title = String((note && note.title) || '').trim()
  if (title) parts.push(`<h2>${esc(title)}</h2>`)
  const lines = String((note && note.content) || '').replace(/\r\n?/g, '\n').split('\n')
  let buf = []
  const flush = () => { if (buf.length) { parts.push(`<p>${buf.map(esc).join('<br>')}</p>`); buf = [] } }
  for (const line of lines) {
    if (!line.trim()) flush()
    else buf.push(line)
  }
  flush()
  parts.push('<p><em>由写作台发布</em></p>')
  return parts.join('\n')
}

/** 一条笔记是否可以/已经发布为 Zotero 子笔记（只有 Zotero 来源笔记开放，独立笔记不回写）。 */
export function isPublishableNote(note) {
  const s = note && note.source
  return !!(note && note.id && s && s.itemKey && (s.kind === 'zotero-annotation' || s.kind === 'zotero-note' || s.kind === 'zotero'))
}

/**
 * P2 投影不复制：把一条 Zotero 来源笔记显式发布为 Zotero 子笔记（create / update，先查后写）。
 * - 首次发布 create（parentKey = 来源条目）；之后同一笔记再次发布走 update（noteKey = 上次写回的 key），不重复建。
 * - 内容未变（标题 + 正文指纹相同）→ 不调用 Zotero，返回 same: true。
 * - 先查后写：上次写回的 noteKey 在 Zotero 已查不到（子笔记被删 / 进回收站）→ 重新 create，并记录 recreated。
 * 返回 { changed, same?, mode, published, note }；不可发布的笔记返回 { changed:false, reason }。
 */
export async function publishNoteToZotero(store, zotero, project, noteId) {
  // 约定：耗时的 Zotero 读写放在 withProject 队列外；拿到写回结果后再入队落盘，避免阻塞同项目的其它写操作。
  const target = store.getNotes(project.id).find(n => n && n.id === noteId)
  if (!target) return { changed: false, reason: 'not-found' }
  if (!isPublishableNote(target)) return { changed: false, reason: 'not-publishable' }
  if (!zotero || typeof zotero.writeNote !== 'function') return { changed: false, reason: 'unsupported' }
  const tags = Array.isArray(target.tags) ? target.tags.filter(t => typeof t === 'string' && t.trim()).slice(0, 50) : []
  // 标签也会写回 Zotero 子笔记，必须计入指纹：只改标签时也要能触发 update。
  const hash = noteBaseHash(target.title, `${String(target.content || '')}\u0000${JSON.stringify(tags)}`)
  const prev = target.zoteroPublished && target.zoteroPublished.noteKey ? target.zoteroPublished : null
  if (prev && prev.contentHash === hash) {
    return { changed: false, same: true, mode: 'same', published: prev, note: target }
  }
  const libraryID = project.zotero && project.zotero.libraryID
  let mode = prev ? 'update' : 'create'
  let recreated = false
  if (prev && typeof zotero.getItemDetails === 'function') {
    // 先查：上次写回的子笔记是否还在 Zotero（getItemDetails 对已删 / 回收站返回 null）
    const exists = await zotero.getItemDetails(prev.noteKey, { libraryID })
    if (!exists) { mode = 'create'; recreated = true }
  }
  const content = noteToZoteroHtml(target)
  const written = await zotero.writeNote(mode === 'update'
    ? { action: 'update', noteKey: prev.noteKey, content, tags, libraryID }
    : { action: 'create', parentKey: target.source.itemKey, content, tags, libraryID })
  const key = String((written && written.key) || '').trim()
  if (!key) throw new Error('Zotero 未返回子笔记 key')
  return store.withProject(project.id, async () => {
    const notes = store.getNotes(project.id)
    const note = notes.find(n => n && n.id === noteId)
    if (!note) return { changed: false, reason: 'not-found' }
    const now = new Date().toISOString()
    const published = { noteKey: key, parentKey: target.source.itemKey, at: now, contentHash: hash, mode, ...(recreated ? { recreated: true } : {}) }
    note.zoteroPublished = published
    store.saveNotes(project.id, notes)
    store.touchProject(project.id)
    if (typeof store.appendSyncLog === 'function') {
      store.appendSyncLog(project.id, { action: 'note-publish', noteId, noteKey: key, mode: mode === 'update' ? 'update' : 'create', recreated, title: target.title || '' })
    }
    return { changed: true, mode, recreated, published, note }
  })
}

