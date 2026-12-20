import { genId } from './store.js'
import { str } from './util.js'
import { zoteroHtmlToText, tidyExtractedText } from './zotero-html.js'
import { annotationIdsOf, isMergedNote, buildMergedFields } from './note-merge.js'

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

/** 项目绑定的 Zotero 集合子树（扁平先序）：根在 collectionKey；不含子集合时只留根节点。 */
export function projectCollectionTree(tree, rootKey, includeSub = true) {
  const out = []
  if (!rootKey) return out
  const root = findCollection(tree, rootKey)
  if (!root) return out
  const walk = (c, parentKey, depth) => {
    if (!c || !c.key) return
    out.push({ key: c.key, name: c.name || '未命名集合', parentKey: parentKey || null, depth })
    if (!includeSub) return
    for (const ch of c.subcollections || []) walk(ch, c.key, depth + 1)
  }
  walk(root, null, 0)
  return out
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
    collectionKeys: [],
  }
}

export async function syncRefs(store, zotero, project) {
  const z = project.zotero || {}
  const tree = await zotero.getCollections(z.libraryID)
  const includeSub = !!z.includeSubcollections
  const treeNodes = projectCollectionTree(tree, z.collectionKey, includeSub)
  const keySet = new Set(treeNodes.map(n => n.key))
  if (!keySet.size && z.collectionKey) keySet.add(z.collectionKey)
  const byKey = new Map()
  const membership = new Map()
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
      if (!membership.has(item.key)) membership.set(item.key, new Set())
      membership.get(item.key).add(ck)
    }
  }
  const refs = [...byKey.values()].map(r => ({ ...r, collectionKeys: [...(membership.get(r.key) || [])] }))
  return store.withProject(project.id, async () => {
    const fresh = store.getProject(project.id) || project
    store.saveRefs(project.id, refs)
    fresh.zoteroTree = treeNodes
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

const isZoteroSource = n => !!(n && n.source && (n.source.kind === 'zotero-annotation' || n.source.kind === 'zotero-note'))
const sourceKeyOf = draft => `${draft.source.itemKey}::${draft.source.annotationId}`

/**
 * 抓取一批文献条目的批注并整形成草稿（不落盘）。
 * 取消粒度是「一条文献」：这条已经抓回来的批注照常处理完，只在下一条开始前检查。
 * 返回 { drafts, errors, itemTitles, cancelled }；errors 是抓取失败的条目（原来直接吞掉，现在报给调用方）。
 */
export async function collectAnnotationDrafts(zotero, project, items, hooks = {}) {
  const z = project.zotero || {}
  // Explicit budget: without it the MCP silently drops / cuts annotations to fit the user's default.
  const maxTokens = 100000
  const onProgress = typeof hooks.onProgress === 'function' ? hooks.onProgress : () => {}
  const isAborted = typeof hooks.isAborted === 'function' ? hooks.isAborted : () => false
  const drafts = []
  const errors = []
  const itemTitles = {}
  const maxItems = 300
  const list = (items || []).slice(0, maxItems)
  let cancelled = false
  for (let i = 0; i < list.length; i++) {
    if (isAborted()) { cancelled = true; break }
    const item = list[i]
    onProgress({ done: i, total: list.length, key: item.key, title: item.title || '' })
    itemTitles[item.key] = item.shortTitle || item.title || item.key
    let annotations = []
    try {
      annotations = await zotero.getAnnotations(item.key, { libraryID: z.libraryID, maxTokens })
    } catch (error) {
      errors.push({ key: item.key, title: item.title || '', message: (error && error.message) || String(error) })
      annotations = []
    }
    let idx = 0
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
  }
  if (!cancelled) onProgress({ done: list.length, total: list.length, key: '', title: '' })
  return { drafts, errors, itemTitles, cancelled }
}

/**
 * 把一条草稿的字段写到已有笔记上（不改 id / createdAt）。
 * 内容、标题、标签、截断标记、来源（附件键 / 批注类型 / 颜色 / 页码）任一有变化就落并刷新 updatedAt。
 * 返回是否真的改了。
 */
function applyDraftToExisting(existing, draft, now) {
  const prevSrc = existing.source || {}
  const nextSrc = draft.source || {}
  const src = existing.source || {}
  const sourceChanged = src.attachmentKey !== nextSrc.attachmentKey || src.annotationType !== nextSrc.annotationType
  const colorChanged = (src.color || '') !== (nextSrc.color || '')
  const pageChanged = (src.page ?? null) !== (nextSrc.page ?? null)
  if (existing.content !== draft.content || existing.title !== draft.title || sourceChanged || colorChanged || pageChanged || existing.truncated !== draft.truncated) {
    existing.content = draft.content
    existing.title = draft.title
    existing.tags = draft.tags
    existing.kind = draft.kind
    existing.truncated = draft.truncated
    existing.source = { ...prevSrc, ...nextSrc }
    existing.updatedAt = now
    return true
  }
  return false
}

/** 一条项目笔记和 Zotero 现在的内容差在哪些字段上（只列同步会改的字段）。 */
export function diffDraftAgainstNote(note, draft) {
  const changes = []
  if (note.content !== draft.content) changes.push('content')
  if (note.title !== draft.title) changes.push('title')
  if ((note.tags || []).join('\u0000') !== (draft.tags || []).join('\u0000')) changes.push('tags')
  const src = note.source || {}
  if ((src.color || '') !== ((draft.source && draft.source.color) || '')) changes.push('color')
  if ((src.page ?? null) !== ((draft.source && draft.source.page) ?? null)) changes.push('page')
  if ((src.annotationType || '') !== ((draft.source && draft.source.annotationType) || '')) changes.push('type')
  return changes
}

/**
 * 把草稿合并进项目笔记。读 → 改 → 写整个过程在 withProject 锁内完成，
 * 抓取期间用户新建 / 改过的笔记不会被覆盖。
 *
 * opts.pick(draft)          返回 false 的草稿直接跳过（计入 ignored）
 * opts.updateExisting       默认 true：已存在的笔记按内容刷新；false：一律跳过（采纳流程）
 *
 * 返回 { notes, added, updated, skipped, ignored }：skipped = 命中已有笔记但没更新的条数。
 */
export function writeDrafts(store, projectId, drafts, opts = {}) {
  const pick = typeof opts.pick === 'function' ? opts.pick : () => true
  const updateExisting = opts.updateExisting !== false
  return store.withProject(projectId, async () => {
    const notes = store.getNotes(projectId)
    const bySource = new Map()
    notes.forEach(n => {
      if (!isZoteroSource(n)) return
      // 合并过的笔记挂着多条批注 id：成员候选都算「已在项目里」，不会重复采纳
      for (const id of annotationIdsOf(n)) bySource.set(`${n.source.itemKey}::${id}`, n)
    })
    const now = () => new Date().toISOString()
    let added = 0
    let updated = 0
    let skipped = 0
    let ignored = 0
    for (const draft of drafts || []) {
      if (!draft || !draft.source || !pick(draft)) { ignored++; continue }
      const sourceKey = sourceKeyOf(draft)
      const existing = bySource.get(sourceKey)
      if (existing) {
        if (!updateExisting) { skipped++; continue }
        // Manual edits win: never overwrite a note the user changed in the writing desk.
        if (existing.edited) { skipped++; continue }
        if (applyDraftToExisting(existing, draft, now())) updated++
      } else {
        const note = {
          ...draft,
          id: genId('n'),
          createdAt: now(),
          updatedAt: now(),
          processedAt: null,
        }
        notes.push(note)
        bySource.set(sourceKey, note)
        added++
      }
    }
    store.saveNotes(projectId, notes)
    store.touchProject(projectId)
    return { notes, added, updated, skipped, ignored }
  })
}

/** 全量导入（原有行为）：所选条目抓多少进多少。 */
export async function importZoteroNotes(store, zotero, project, body, hooks = {}) {
  let items = store.getRefs(project.id)
  if (Array.isArray(body.itemKeys) && body.itemKeys.length) {
    const wanted = new Set(body.itemKeys)
    items = items.filter(r => wanted.has(r.key))
  }
  const { drafts, errors, cancelled } = await collectAnnotationDrafts(zotero, project, items, hooks)
  const result = await writeDrafts(store, project.id, drafts)
  return { ...result, cancelled, errors, processed: cancelled ? drafts.length : undefined }
}

/**
 * 候选池：抓取所选条目的批注、整形成草稿，并标出哪些已经在项目里。不落盘。
 * 返回 { candidates, items, fetchedAt }；candidates[].key 形如 `${itemKey}::${annotationId}`。
 */
export async function listZoteroCandidates(store, zotero, project, body = {}) {
  let items = store.getRefs(project.id)
  if (Array.isArray(body.itemKeys) && body.itemKeys.length) {
    const wanted = new Set(body.itemKeys.filter(k => typeof k === 'string'))
    items = items.filter(r => wanted.has(r.key))
  }
  const { drafts, errors, itemTitles } = await collectAnnotationDrafts(zotero, project, items)
  const bySource = new Map()
  for (const n of store.getNotes(project.id)) {
    if (!isZoteroSource(n)) continue
    for (const id of annotationIdsOf(n)) bySource.set(`${n.source.itemKey}::${id}`, n.id)
  }
  const countByItem = new Map()
  const candidates = drafts.map(d => {
    const key = sourceKeyOf(d)
    countByItem.set(d.source.itemKey, (countByItem.get(d.source.itemKey) || 0) + 1)
    return {
      key,
      itemKey: d.source.itemKey,
      itemTitle: itemTitles[d.source.itemKey] || '',
      annotationId: d.source.annotationId,
      annotationType: d.source.annotationType || (d.kind === 'zotero-note' ? 'note' : 'highlight'),
      kind: d.kind,
      color: d.source.color || '',
      page: d.source.page ?? null,
      title: d.title,
      content: d.content,
      truncated: d.truncated === true,
      tags: d.tags || [],
      noteId: bySource.get(key) || null,
    }
  })
  const errorByKey = new Map(errors.map(e => [e.key, e.message]))
  return {
    candidates,
    items: items.map(r => ({
      key: r.key,
      title: r.title || r.key,
      count: countByItem.get(r.key) || 0,
      error: errorByKey.get(r.key) || '',
    })),
    fetchedAt: new Date().toISOString(),
  }
}

/**
 * 再同步第 1 步：对照 Zotero 现在的内容，检查项目里来自 Zotero 的笔记有哪些飘了。不落盘。
 * 分组：
 *   changed  — 有改动且可以直接更新（没手动改过）
 *   edited   — 有改动但你手动改过：同步不会覆盖，交给你决定
 *   deleted  — Zotero 里已经找不到这条批注（删了 / 移出集合）；不自动删笔记
 *   orphaned — 所属文献条目已经不在项目文献列表里，没法对照
 *   failed   — 所属文献这次抓取失败（不计入 deleted）
 * 返回 { checkedAt, checked, unchanged, changed, edited, deleted, orphaned, failed, errors }
 */
export async function checkZoteroSync(store, zotero, project) {
  const znotes = store.getNotes(project.id).filter(isZoteroSource)
  const out = { checkedAt: new Date().toISOString(), checked: 0, unchanged: 0, changed: [], edited: [], deleted: [], orphaned: 0, failed: 0, errors: [] }
  if (!znotes.length) return out
  const refs = store.getRefs(project.id)
  const refByKey = new Map(refs.map(r => [r.key, r]))
  const itemKeys = new Set()
  for (const n of znotes) {
    if (refByKey.has(n.source.itemKey)) itemKeys.add(n.source.itemKey)
    else out.orphaned++
  }
  const items = refs.filter(r => itemKeys.has(r.key))
  const { drafts, errors } = await collectAnnotationDrafts(zotero, project, items)
  const errKeys = new Set(errors.map(e => e.key))
  const byKey = new Map(drafts.map(d => [sourceKeyOf(d), d]))
  out.errors = errors.map(e => ({ key: e.key, title: e.title || '', message: e.message }))
  for (const n of znotes) {
    if (!refByKey.has(n.source.itemKey)) continue
    if (errKeys.has(n.source.itemKey)) { out.failed++; continue }
    out.checked++
    const src = n.source || {}
    let d
    if (isMergedNote(n)) {
      // 同页合并的笔记：把成员的现内容按 annotationIds 顺序拼回「合并后的样子」再对照
      const ids = annotationIdsOf(n)
      const parts = ids.map(id => byKey.get(`${src.itemKey}::${id}`))
      if (!parts.some(p => !p)) d = buildMergedFields(parts, '')
      else d = null
    } else {
      d = byKey.get(`${src.itemKey}::${src.annotationId}`)
    }
    if (!d) {
      out.deleted.push({ noteId: n.id, title: n.title || '', page: src.page ?? null, itemKey: src.itemKey, annotationType: src.annotationType || '' })
      continue
    }
    const changes = diffDraftAgainstNote(n, d)
    if (!changes.length) { out.unchanged++; continue }
    const row = {
      noteId: n.id,
      title: n.title || '',
      changes,
      from: { title: n.title || '', content: String(n.content || ''), color: src.color || '', page: src.page ?? null, tags: n.tags || [] },
      to: { title: d.title || '', content: String(d.content || ''), color: (d.source && d.source.color) || '', page: (d.source && d.source.page) ?? null, tags: d.tags || [] },
    }
    if (n.edited) out.edited.push(row)
    else out.changed.push(row)
  }
  return out
}

/**
 * 再同步第 2 步：按勾选的笔记更新。服务端重新抓取（不信任客户端）；手动改过的、Zotero 里已经没有的一律跳过。
 * 返回 { updated, skipped, errors }。
 */
export async function applyZoteroSync(store, zotero, project, body = {}) {
  const wanted = new Set((Array.isArray(body.noteIds) ? body.noteIds : []).filter(x => typeof x === 'string'))
  if (!wanted.size) return { updated: 0, skipped: 0, errors: [] }
  const notes = store.getNotes(project.id)
  const targets = notes.filter(n => wanted.has(n.id) && isZoteroSource(n))
  if (!targets.length) return { updated: 0, skipped: 0, errors: [] }
  const refs = store.getRefs(project.id)
  const refKeys = new Set(refs.map(r => r.key))
  const itemKeys = new Set(targets.map(n => n.source.itemKey).filter(k => refKeys.has(k)))
  const items = refs.filter(r => itemKeys.has(r.key))
  const { drafts, errors } = await collectAnnotationDrafts(zotero, project, items)
  const byKey = new Map(drafts.map(d => [sourceKeyOf(d), d]))
  const res = await store.withProject(project.id, async () => {
    const cur = store.getNotes(project.id)
    const now = new Date().toISOString()
    let updated = 0
    let skipped = 0
    for (const n of cur) {
      if (!wanted.has(n.id) || !isZoteroSource(n)) continue
      // 合并过的笔记由用户主持拼合，同步只检查、不覆盖
      if (isMergedNote(n)) { skipped++; continue }
      const d = byKey.get(`${n.source.itemKey}::${n.source.annotationId}`)
      if (!d || n.edited) { skipped++; continue }
      if (applyDraftToExisting(n, d, now)) updated++
      else skipped++
    }
    if (updated) {
      store.saveNotes(project.id, cur)
      store.touchProject(project.id)
    }
    return { updated, skipped }
  })
  res.errors = errors.map(e => ({ key: e.key, title: e.title || '', message: e.message }))
  return res
}

/**
 * 采纳：只把勾选的候选写进项目笔记（可同时打标签；主题层已并入大纲）。
 * 服务端按 key 重新抓取（不信任客户端传来的正文）；已在项目里的候选一律跳过。
 * 返回 { added, skipped, ignored, notes }；ignored = 勾选了但 Zotero 里已经找不到的条数。
 */
export async function adoptZoteroNotes(store, zotero, project, body = {}) {
  const wanted = new Set((Array.isArray(body.keys) ? body.keys : []).filter(k => typeof k === 'string'))
  if (!wanted.size) return { added: 0, skipped: 0, ignored: 0, notes: store.getNotes(project.id) }
  const itemKeys = new Set()
  for (const k of wanted) {
    const idx = k.indexOf('::')
    if (idx > 0) itemKeys.add(k.slice(0, idx))
  }
  const items = store.getRefs(project.id).filter(r => itemKeys.has(r.key))
  const { drafts } = await collectAnnotationDrafts(zotero, project, items)
  const picked = drafts.filter(d => wanted.has(sourceKeyOf(d)))
  const result = await writeDrafts(store, project.id, picked, { updateExisting: false })
  return { added: result.added, skipped: result.skipped, ignored: wanted.size - picked.length, notes: result.notes }
}


