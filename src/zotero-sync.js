import { genId } from './store.js'
import { str } from './util.js'
import { zoteroHtmlToText, tidyExtractedText } from './zotero-html.js'

export function flattenCollections(nodes, parents = [], out = []) {
  for (const c of nodes || []) {
    if (!c || !c.key) continue
    const pathNames = [...parents, c.name || '未命名集合']
    out.push({
      key: c.key,
      name: c.name || '未命名集合',
      path: pathNames.join(' / '),
      depth: parents.length,
      libraryID: c.libraryID,
      itemCount: typeof c.numItems === 'number' ? c.numItems : undefined,
      children: c.subcollections || [],
    })
    flattenCollections(c.subcollections || [], pathNames, out)
  }
  return out
}

export function findCollection(nodes, key) {
  for (const c of nodes || []) {
    if (!c || !c.key) continue
    if (c.key === key) return c
    const hit = findCollection(c.subcollections || [], key)
    if (hit) return hit
  }
  return null
}

export function collectSubKeys(node, set) {
  for (const c of node.subcollections || []) {
    if (c && c.key && !set.has(c.key)) {
      set.add(c.key)
      collectSubKeys(c, set)
    }
  }
}

export function mapRef(item) {
  return {
    key: item.key,
    itemType: item.itemType || '',
    title: item.title || '',
    creators: Array.isArray(item.creators) ? item.creators : [],
    date: item.date || '',
    publication: item.publicationTitle || item.publisher || item.university || item.bookTitle || '',
    publicationTitle: item.publicationTitle || '',
    publisher: item.publisher || '',
    place: item.place || '',
    volume: item.volume || '',
    issue: item.issue || '',
    pages: item.pages || '',
    DOI: item.DOI || '',
    url: item.url || '',
    abstractNote: item.abstractNote || '',
    tags: Array.isArray(item.tags) ? item.tags.filter(t => typeof t === 'string') : [],
    citationKey: item.citationKey || '',
    shortTitle: item.shortTitle || '',
    language: item.language || '',
  }
}

export async function syncRefs(store, zotero, project) {
  const z = project.zotero || {}
  const tree = await zotero.getCollections(z.libraryID)
  const keySet = new Set()
  if (z.collectionKey) keySet.add(z.collectionKey)
  if (z.includeSubcollections && z.collectionKey) {
    const node = findCollection(tree, z.collectionKey)
    if (node) collectSubKeys(node, keySet)
  }
  const byKey = new Map()
  for (const ck of keySet) {
    let items = []
    try {
      items = await zotero.getCollectionItems(ck, { libraryID: z.libraryID })
    } catch (error) {
      if (ck === z.collectionKey) throw error
    }
    for (const item of items) {
      if (!item || !item.key) continue
      if (item.itemType === 'attachment' || item.itemType === 'note') continue
      if (!byKey.has(item.key)) byKey.set(item.key, mapRef(item))
    }
  }
  const refs = [...byKey.values()]
  return store.withProject(project.id, async () => {
    const fresh = store.getProject(project.id) || project
    store.saveRefs(project.id, refs)
    fresh.lastSyncAt = new Date().toISOString()
    store.saveProject(fresh)
    return refs
  })
}

/**
 * Zotero's MCP sometimes returns only the opening fragment of a note's HTML
 * (e.g. `<div data-citation-items="…` with no closing tag). Flag those so the UI can warn
 * instead of silently storing a useless stub.
 */
export function looksTruncated(content) {
  const s = String(content || '').trim()
  if (!s || s.length > 400) return false
  if (!/^<[a-zA-Z!]/.test(s)) return false
  return !/<\/[a-zA-Z][^>]*>\s*$/.test(s)
}

/**
 * The MCP cuts content to fit its token budget and appends "..." (e.g. a highlight stored as
 * 53 chars). Short content ending in "..." is therefore suspicious and worth re-fetching;
 * the caller only replaces it when the re-fetched content is actually longer.
 */
export function looksCut(content) {
  const s = String(content || '').trim()
  if (looksTruncated(s)) return true
  return s.length > 0 && s.length <= 200 && /\.\.\.$/.test(s)
}

/** Same content rule as annotationToNote: prefer `content`, fall back to text + comment. */
export function annotationContent(annotation) {
  return str(annotation?.content).trim()
    || [str(annotation?.text).trim(), str(annotation?.comment).trim()].filter(Boolean).join('\n\n')
}

/**
 * Fetch one annotation by id. The single-id call misses PDF highlights (returns nothing), so
 * fall back to the item-level list with an explicit budget.
 */
export async function fetchAnnotationById(zotero, { id, itemKey, libraryID }) {
  if (!zotero || !id) return null
  if (typeof zotero.getAnnotation === 'function') {
    try {
      const one = await zotero.getAnnotation(id, { libraryID })
      if (one) return one
    } catch { /* fall through to the item-level list */ }
  }
  if (!itemKey || typeof zotero.getAnnotations !== 'function') return null
  try {
    const list = await zotero.getAnnotations(itemKey, { libraryID, maxTokens: 100000 })
    return (list || []).find(a => a && (a.id === id || a.itemKey === id)) || null
  } catch {
    return null
  }
}

/** Re-fetch a single annotation with a large budget; returns the longer content or null. */
export async function refetchAnnotation(zotero, draft, libraryID) {
  const id = draft?.source?.annotationId
  if (!id) return null
  const fresh = await fetchAnnotationById(zotero, { id, itemKey: draft?.source?.itemKey, libraryID })
  const content = annotationContent(fresh)
  if (!content) return null
  if (content.length <= String(draft.content || '').trim().length) return null
  return content
}

export function annotationToNote(item, annotation, index) {
  const content = annotationContent(annotation)
  if (!content) return null
  const page = annotation.page ?? annotation.pageLabel ?? null
  const titleBase = item.shortTitle || item.title || item.key
  const isNote = annotation.type === 'note'
  const kind = isNote ? 'zotero-note' : 'zotero-annotation'
  const parentKey = str(annotation.parentKey)
  return {
    id: null,
    title: `${titleBase}${page ? ` · p.${page}` : ''} · ${isNote ? '笔记' : '批注'}`,
    content,
    truncated: looksTruncated(content),
    kind,
    tags: Array.isArray(annotation.tags) ? annotation.tags.filter(t => typeof t === 'string') : [],
    source: {
      kind,
      itemKey: item.key,
      attachmentKey: parentKey && parentKey !== item.key ? parentKey : '',
      annotationId: annotation.id || annotation.itemKey || `${item.key}-${index}`,
      annotationType: annotation.type || '',
      page,
      color: annotation.color || '',
    },
  }
}

export async function importZoteroNotes(store, zotero, project, body, hooks = {}) {
  const z = project.zotero || {}
  // Explicit budget: without it the MCP silently drops / cuts annotations to fit the user's default.
  const maxTokens = 100000
  const onProgress = typeof hooks.onProgress === 'function' ? hooks.onProgress : () => {}
  const isAborted = typeof hooks.isAborted === 'function' ? hooks.isAborted : () => false
  let items = store.getRefs(project.id)
  if (Array.isArray(body.itemKeys) && body.itemKeys.length) {
    const wanted = new Set(body.itemKeys)
    items = items.filter(r => wanted.has(r.key))
  }
  const drafts = []
  const maxItems = 300
  const list = items.slice(0, maxItems)
  let cancelled = false
  for (let i = 0; i < list.length; i++) {
    if (isAborted()) { cancelled = true; break }
    const item = list[i]
    onProgress({ done: i, total: list.length, key: item.key, title: item.title || '' })
    let annotations = []
    try {
      annotations = await zotero.getAnnotations(item.key, { libraryID: z.libraryID, maxTokens })
    } catch {
      annotations = []
    }
    let idx = 0
    // 取消粒度是「一条文献」：这条已经抓回来的批注照常处理完，只在下一条开始前检查
    for (const a of annotations || []) {
      if (!a || a.type === 'image' || a.type === 'ink') continue
      const draft = annotationToNote(item, a, idx++)
      if (!draft) continue
      if (looksCut(draft.content)) {
        const full = await refetchAnnotation(zotero, draft, z.libraryID)
        if (full) {
          draft.content = full
          draft.truncated = looksTruncated(full)
        }
      }
      // 重新导入时把 Zotero 笔记 HTML 转成文本 / 轻 Markdown，并规整 PDF 文本层的空格与私用区字符
      // （截断残片不转换，交给修复流程）。批注整条都是抽取文本；笔记只规整引用块里的高亮，
      // 标题、自己的批注文字和 "Referred in …" 回链行保持原样。
      if (!draft.truncated) {
        const text = zoteroHtmlToText(draft.content)
        draft.content = draft.kind === 'zotero-note'
          ? tidyExtractedText(text, { quotedOnly: true })
          : tidyExtractedText(text)
      }
      drafts.push(draft)
    }
    if (cancelled) break
  }
  if (!cancelled) onProgress({ done: list.length, total: list.length, key: '', title: '' })
  // Re-read the live notes under the project lock so notes created/edited during the slow MCP fetch survive.
  return store.withProject(project.id, async () => {
    const notes = store.getNotes(project.id)
    const bySource = new Map()
    notes.forEach(n => {
      if (n.source && (n.source.kind === 'zotero-annotation' || n.source.kind === 'zotero-note')) {
        bySource.set(`${n.source.itemKey}::${n.source.annotationId}`, n)
      }
    })
    const now = () => new Date().toISOString()
    let added = 0
    let updated = 0
    let skipped = 0
    for (const draft of drafts) {
      const sourceKey = `${draft.source.itemKey}::${draft.source.annotationId}`
      const existing = bySource.get(sourceKey)
      if (existing) {
        // Manual edits win: never overwrite a note the user changed in the writing desk.
        if (existing.edited) { skipped++; continue }
        const sourceChanged = existing.source?.attachmentKey !== draft.source.attachmentKey || existing.source?.annotationType !== draft.source.annotationType
        if (existing.content !== draft.content || existing.title !== draft.title || sourceChanged || existing.truncated !== draft.truncated) {
          existing.content = draft.content
          existing.title = draft.title
          existing.tags = draft.tags
          existing.kind = draft.kind
          existing.truncated = draft.truncated
          existing.source = { ...existing.source, ...draft.source }
          existing.updatedAt = now()
          updated++
        }
      } else {
        const note = {
          ...draft,
          id: genId('n'),
          createdAt: now(),
          updatedAt: now(),
        }
        notes.push(note)
        bySource.set(sourceKey, note)
        added++
      }
    }
    store.saveNotes(project.id, notes)
    store.touchProject(project.id)
    return { notes, added, updated, skipped, cancelled, processed: cancelled ? drafts.length : undefined }
  })
}

