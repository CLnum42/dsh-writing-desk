import { createHash } from 'node:crypto'
import { genId } from './store.js'
import { str } from './util.js'
import { zoteroHtmlToText, tidyExtractedText } from './zotero-html.js'
import { annotationIdsOf, isMergedNote, buildMergedFields, memberSnapshotsOf } from './note-merge.js'
import { zoteroLocalBase, fetchLocalVersion, fetchLocalChangedSince, localItemTouchesRefs, localItemTouchesNotes } from './zotero-local.js'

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

/** 条目附件摘要（P1 附件健康）：全部附件的 key / 标题 / 类型 / 大小，并保留旧 PDF 主附件字段。 */
export function refAttachments(item) {
  const atts = Array.isArray(item && item.attachments) ? item.attachments.filter(a => a && a.key) : []
  const pdf = atts.find(a => /pdf/i.test(String(a.contentType || '')) || /\.pdf$/i.test(String(a.filename || a.title || '')))
  return {
    attachmentKeys: atts.map(a => String(a.key)),
    attachments: atts.map(a => ({
      key: String(a.key),
      title: String(a.title || a.filename || '').slice(0, 400),
      filename: String(a.filename || '').slice(0, 400),
      contentType: String(a.contentType || '').slice(0, 120),
      size: Math.max(0, Math.round(Number(a.size) || 0)),
    })),
    pdfKey: pdf ? String(pdf.key) : '',
    pdfSize: pdf ? (Number(pdf.size) || 0) : 0,
  }
}

export function mapRef(item) {
  const att = refAttachments(item)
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
    attachmentKeys: att.attachmentKeys,
    attachments: att.attachments,
    pdfKey: att.pdfKey,
    pdfSize: att.pdfSize,
  }
}

function attachmentSnapshotOfRef(ref) {
  if (Array.isArray(ref && ref.attachments)) {
    return ref.attachments.filter(a => a && a.key).map(a => ({
      key: String(a.key), title: String(a.title || a.filename || ''), filename: String(a.filename || ''),
      contentType: String(a.contentType || ''), size: Math.max(0, Math.round(Number(a.size) || 0)),
    }))
  }
  if (Array.isArray(ref && ref.attachmentKeys)) {
    return ref.attachmentKeys.filter(Boolean).map(key => ({
      key: String(key), title: '', filename: '',
      contentType: String(key) === String(ref.pdfKey || '') ? 'application/pdf' : '',
      size: String(key) === String(ref.pdfKey || '') ? (Number(ref.pdfSize) || 0) : 0,
    }))
  }
  return null
}

/**
 * Compare every attachment (not just the primary PDF). Returns null when the old
 * record predates attachment snapshots, so the first sync after upgrade is silent.
 */
export function diffRefAttachments(oldRef, nextRef) {
  const from = attachmentSnapshotOfRef(oldRef)
  const to = attachmentSnapshotOfRef(nextRef)
  if (from === null || to === null) return null
  const fromBy = new Map(from.map(a => [a.key, a]))
  const toBy = new Map(to.map(a => [a.key, a]))
  const removed = from.filter(a => !toBy.has(a.key))
  const added = to.filter(a => !fromBy.has(a.key))
  const modified = to.filter(a => {
    const b = fromBy.get(a.key)
    if (!b) return false
    return (b.size > 0 && a.size > 0 && b.size !== a.size)
      || (!!b.contentType && !!a.contentType && b.contentType !== a.contentType)
      || (!!b.filename && !!a.filename && b.filename !== a.filename)
      || (!!b.title && !!a.title && b.title !== a.title)
  }).map(a => {
    const b = fromBy.get(a.key)
    return {
      key: a.key, title: a.title || b.title || a.key,
      before: { size: b.size, contentType: b.contentType, filename: b.filename, title: b.title },
      after: { size: a.size, contentType: a.contentType, filename: a.filename, title: a.title },
    }
  })
  const oldPdf = String(oldRef.pdfKey || '')
  const newPdf = String(nextRef.pdfKey || '')
  let kind = ''
  if (oldPdf && newPdf && oldPdf !== newPdf) kind = 'replaced'
  else if (oldPdf && !newPdf) kind = 'removed'
  else if (oldPdf && newPdf && oldPdf === newPdf && oldRef.pdfSize && nextRef.pdfSize && Number(oldRef.pdfSize) !== Number(nextRef.pdfSize)) kind = 'modified'
  else if (removed.length) kind = 'removed'
  else if (modified.length) kind = 'modified'
  else if (added.length) kind = 'added'
  return { kind, removed, added, modified }
}

/** 书目元数据字段（变化时触发「元信息有更新」，比较与哈希只看这些字段；集合归属另算）。 */
export const REF_META_FIELDS = [
  'title', 'itemType', 'creators', 'date', 'publication', 'publicationTitle', 'publisher', 'place',
  'volume', 'issue', 'pages', 'DOI', 'url', 'abstractNote', 'tags', 'citationKey', 'shortTitle', 'language',
]

/** 一条文献元信息的指纹（16 位），用于快速判断两次同步之间书目字段有没有变。 */
export function refFieldsHash(ref) {
  const pick = {}
  for (const k of REF_META_FIELDS) pick[k] = ref && ref[k] !== undefined ? ref[k] : null
  return createHash('sha256').update(JSON.stringify(pick)).digest('hex').slice(0, 16)
}

/** 两条文献记录之间哪些书目字段变了（字段名数组，空数组 = 一致）。 */
export function diffRefFields(a, b) {
  const out = []
  for (const k of REF_META_FIELDS) {
    if (JSON.stringify(a?.[k] ?? null) !== JSON.stringify(b?.[k] ?? null)) out.push(k)
  }
  return out
}

/** 冻结进版本快照的文献表：只留书目与来源字段，去掉同步状态。 */
export function frozenRefsOf(refs) {
  return (Array.isArray(refs) ? refs : []).filter(r => r && r.key).map(r => {
    const out = {}
    for (const k of REF_META_FIELDS) out[k] = r[k]
    out.key = r.key
    out.collectionKeys = Array.isArray(r.collectionKeys) ? [...r.collectionKeys] : []
    // 标记这条文献含本地修正：按版本导出时这些字段不能被 Zotero 原始引文覆盖，需走本地格式化
    if (r.localCorrected || (r.localOverrides && Object.keys(r.localOverrides).length)) out.localCorrected = true
    return out
  })
}

/**
 * 本次集合遍历没返回的旧文献：温和核验它是否还在 Zotero（进回收站 / 彻底删除 → missing；仍在库里只是不在本项目集合 → leftProject）。
 * 核验失败或运行环境没有 getItemDetails 时不猜成 missing，按 leftProject 处理并在 changes.unverified 里报告。
 */
async function classifyLeftRef(zotero, key, libraryID) {
  if (!zotero || typeof zotero.getItemDetails !== 'function') return 'leftProject'
  try {
    const det = await zotero.getItemDetails(key, { libraryID })
    return det ? 'leftProject' : 'missing'
  } catch {
    return 'unverified'
  }
}


/* ── 第七轮：Zotero 本机 API 增量同步（version / since） ───────────────────────────── */

function incrementalOf(project) {
  const inc = project && project.zoteroSync && project.zoteroSync.incremental
  return inc && typeof inc === 'object' ? inc : {}
}

function refKeySets(refs) {
  const refKeys = new Set()
  const attachmentKeys = new Set()
  for (const r of refs || []) {
    if (!r || !r.key) continue
    refKeys.add(String(r.key))
    if (Array.isArray(r.attachments)) for (const a of r.attachments) if (a && a.key) attachmentKeys.add(String(a.key))
    if (Array.isArray(r.attachmentKeys)) for (const k of r.attachmentKeys) if (k) attachmentKeys.add(String(k))
  }
  return { refKeys, attachmentKeys }
}

function incrementalLogCounts(changes) {
  return {
    added: changes.added.length, updated: changes.updated.length, moved: changes.moved.length,
    leftProject: changes.leftProject.length, missing: changes.missing.length, restored: changes.restored.length,
    attachments: changes.attachments.length, unchanged: changes.unchanged, unverified: changes.unverified.length,
  }
}

/** 记录增量游标（refsVersion / notesVersion）并保留 zoteroSync 的其他字段。 */
function withIncremental(project, patch) {
  const cur = freshIncremental(project)
  const merged = { ...cur }
  for (const [k, v] of Object.entries(patch || {})) {
    if (v === null || v === undefined) delete merged[k]
    else merged[k] = v
  }
  project.zoteroSync = { ...(project.zoteroSync || {}), incremental: merged }
  return merged
}

function freshIncremental(project) {
  const inc = project && project.zoteroSync && project.zoteroSync.incremental
  return inc && typeof inc === 'object' ? { ...inc } : {}
}

/**
 * 同步项目文献池（方案 P0：比较合并，不再整表替换）。
 * - 本次集合遍历返回的文献 → status:'active'，记录 fieldsHash / lastSeenAt；逐条产出 added / updated（元信息字段）/ moved / restored。
 * - 旧文献这次没返回 → 保留记录不删：仍在 Zotero 的标 leftProject（移出项目集合），查不到 / 已进回收站的标 missing（已不在 Zotero）。
 * 返回 { refs, changes }；refs 包含 active / leftProject / missing 三种状态，供资料页留痕、恢复与引用检查区分口径。
 */
export async function syncRefs(store, zotero, project) {
  const z = project.zotero || {}
  const tree = await zotero.getCollections(z.libraryID)
  const includeSub = !!z.includeSubcollections
  const treeNodes = projectCollectionTree(tree, z.collectionKey, includeSub)
  const keySet = new Set(treeNodes.map(n => n.key))
  if (!keySet.size && z.collectionKey) keySet.add(z.collectionKey)

  /* 增量探测：已有游标时，先看本机 API 从上次版本之后有没有改过本项目相关的东西。
     完全没有 → 不调用 MCP 的逐集合 / 逐条抓取，直接记一次「已是最新」；有改动或本机 API
     不可用 / 改动太多 → 仍走原来的全量比较合并（语义不变），同步成功后刷新游标。 */
  let observedVersion = null
  {
    const prevVersion = Number(incrementalOf(project).refsVersion)
    if (Number.isFinite(prevVersion) && prevVersion >= 0) {
      const probe = await fetchLocalChangedSince(prevVersion, zoteroLocalBase())
      if (probe.ok) {
        observedVersion = probe.lastModifiedVersion
        if (!probe.truncated) {
          const oldRefsProbe = store.getRefs(project.id) || []
          const sets = refKeySets(oldRefsProbe)
          const oldTree = new Set((project.zoteroTree || []).map(n => n && n.key).filter(Boolean))
          const newTree = new Set(treeNodes.map(n => n.key))
          const treeChanged = oldTree.size !== newTree.size || [...newTree].some(k => !oldTree.has(k))
          const relevant = probe.items.some(it => localItemTouchesRefs(it, { ...sets, collectionKeys: keySet }))
          if (!relevant && !treeChanged) {
            const nowFast = new Date().toISOString()
            const changesFast = { added: [], updated: [], moved: [], leftProject: [], missing: [], restored: [], attachments: [], unverified: [], unchanged: oldRefsProbe.length }
            return store.withProject(project.id, async () => {
              const fresh = store.getProject(project.id) || project
              fresh.zoteroTree = treeNodes
              fresh.lastSyncAt = nowFast
              withIncremental(fresh, { refsVersion: observedVersion })
              fresh.zoteroSync = { ...(fresh.zoteroSync || {}), lastRefSyncAt: nowFast }
              store.saveProject(fresh)
              if (typeof store.appendSyncLog === 'function') {
                store.appendSyncLog(project.id, { action: 'refs-sync', ...incrementalLogCounts(changesFast), incremental: true })
              }
              return { refs: oldRefsProbe, changes: changesFast, incremental: true, version: observedVersion }
            })
          }
        }
      }
    }
    if (observedVersion === null) {
      const v = await fetchLocalVersion(zoteroLocalBase())
      if (v.ok) observedVersion = v.version
    }
  }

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
  const now = new Date().toISOString()
  const oldRefs = store.getRefs(project.id)
  const oldByKey = new Map((oldRefs || []).filter(r => r && r.key).map(r => [r.key, r]))
  const changes = { added: [], updated: [], moved: [], leftProject: [], missing: [], restored: [], attachments: [], unverified: [], unchanged: 0 }
  const freshNext = new Map()
  for (const r0 of byKey.values()) {
    const r = { ...r0, collectionKeys: [...(membership.get(r0.key) || [])] }
    const old = oldByKey.get(r.key)
    const next = { ...r, fieldsHash: refFieldsHash(r), status: 'active', lastSeenAt: now }
    if (!old) {
      changes.added.push({ key: r.key, title: r.title || r.key })
    } else {
      const fields = diffRefFields(old, next)
      if (fields.length) changes.updated.push({ key: r.key, title: next.title || r.key, fields })
      const oldCols = Array.isArray(old.collectionKeys) ? old.collectionKeys : []
      const newCols = next.collectionKeys
      const movedCols = JSON.stringify([...oldCols].sort()) !== JSON.stringify([...newCols].sort())
      if (movedCols) changes.moved.push({ key: r.key, title: next.title || r.key, from: oldCols, to: newCols })
      const wasOut = old.status === 'leftProject' || old.status === 'missing'
      if (wasOut) changes.restored.push({ key: r.key, title: next.title || r.key, from: old.status })
      // 附件健康：比较全部附件（PDF 主附件 + 其他附件）；只提示，不改批注页码
      const attDiff = diffRefAttachments(old, next)
      const attKind = attDiff ? attDiff.kind : ''
      if (attKind) {
        changes.attachments.push({
          key: r.key, title: next.title || r.key, kind: attKind,
          from: String(old.pdfKey || ''), to: String(next.pdfKey || ''),
          details: { removed: attDiff.removed, added: attDiff.added, modified: attDiff.modified },
        })
        next.attachmentChangedAt = now
        next.attachmentChangeKind = attKind
      } else if (old.attachmentChangedAt) {
        next.attachmentChangedAt = old.attachmentChangedAt
        next.attachmentChangeKind = old.attachmentChangeKind || ''
      }
      if (!fields.length && !movedCols && !wasOut && !attKind) changes.unchanged++
    }
    freshNext.set(r.key, next)
  }
  const keptNext = new Map()
  for (const old of oldRefs || []) {
    if (!old || !old.key || byKey.has(old.key)) continue
    let status = old.status === 'missing' || old.status === 'leftProject' ? old.status : ''
    if (!status) {
      const verdict = await classifyLeftRef(zotero, old.key, z.libraryID)
      if (verdict === 'unverified') { changes.unverified.push({ key: old.key, title: old.title || old.key }); status = 'leftProject' }
      else status = verdict
    }
    const next = { ...old, status }
    if (old.attachmentChangedAt) { next.attachmentChangedAt = old.attachmentChangedAt; next.attachmentChangeKind = old.attachmentChangeKind || '' }
    if (!next.fieldsHash) next.fieldsHash = refFieldsHash(next)
    if (status === 'leftProject') { if (!next.leftAt) next.leftAt = now }
    if (status === 'missing') { if (!next.missingAt) next.missingAt = now }
    if (old.status !== status) changes[status].push({ key: old.key, title: old.title || old.key })
    keptNext.set(old.key, next)
  }
  // 保持旧顺序（已在资料页里的位置不乱），新增的排在后面
  const refs = []
  const pushed = new Set()
  for (const old of oldRefs || []) {
    if (!old || !old.key || pushed.has(old.key)) continue
    const next = freshNext.get(old.key) || keptNext.get(old.key)
    if (next) { refs.push(next); pushed.add(old.key) }
  }
  for (const [key, next] of freshNext) if (!pushed.has(key)) refs.push(next)
  const changedCount = changes.added.length + changes.updated.length + changes.moved.length + changes.leftProject.length + changes.missing.length + changes.restored.length + changes.attachments.length
  return store.withProject(project.id, async () => {
    const fresh = store.getProject(project.id) || project
    if (changedCount && typeof store.backupSync === 'function') store.backupSync(project.id, 'refs', oldRefs)
    store.saveRefs(project.id, refs)
    fresh.zoteroTree = treeNodes
    fresh.lastSyncAt = now
    withIncremental(fresh, observedVersion === null ? {} : { refsVersion: observedVersion })
    fresh.zoteroSync = { ...(fresh.zoteroSync || {}), lastRefSyncAt: now }
    store.saveProject(fresh)
    if (typeof store.appendSyncLog === 'function') {
      store.appendSyncLog(project.id, {
        action: 'refs-sync',
        ...incrementalLogCounts(changes),
      })
    }
    return { refs, changes }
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
/** 本地笔记内容（标题 + 正文）的基线指纹：用来派生「本地是否改过」，不再只靠单向闩锁 edited。 */
export function noteBaseHash(title, content) {
  return createHash('sha256').update(String(title || '') + '\u0000' + String(content || '')).digest('hex').slice(0, 16)
}

export function baseOfDraft(draft, now = new Date().toISOString()) {
  return { hash: noteBaseHash(draft && draft.title, draft && draft.content), syncedAt: now }
}

/** 这条 Zotero 来源笔记在写作台里是否被改过：有基线时比指纹；旧数据没有基线时回退到 edited 标记。 */
export function isNoteLocallyDirty(note) {
  if (!isZoteroSource(note)) return false
  const base = note && note.sourceBase
  if (base && typeof base.hash === 'string' && base.hash) return noteBaseHash(note.title, note.content) !== base.hash
  return !!(note && note.edited)
}

/** 把 Zotero 标签镜像与写作台自己的标签合并成一份展示 / 写入用的 tags：写作台标签优先保留，Zotero 标签跟随源头。 */
function mergeNoteTags(existing, draftTags) {
  const hidden = new Set(Array.isArray(existing.hiddenSourceTags) ? existing.hiddenSourceTags : [])
  const oldMirror = Array.isArray(existing.sourceTags) ? existing.sourceTags : []
  const userTags = (Array.isArray(existing.tags) ? existing.tags : []).filter(t => typeof t === 'string' && t && !oldMirror.includes(t))
  const out = []
  for (const t of [...userTags, ...(Array.isArray(draftTags) ? draftTags : []).filter(t => !hidden.has(t))]) {
    if (t && !out.includes(t)) out.push(t)
  }
  return { tags: out, sourceTags: Array.isArray(draftTags) ? [...draftTags] : [] }
}

/**
 * 把一条草稿的字段写到已有笔记上（不改 id / createdAt / processedAt / 挂接关系）。
 * 内容、标题、标签镜像、截断标记、来源（附件键 / 批注类型 / 颜色 / 页码）任一有变化就落并刷新 updatedAt，同时刷新基线；
 * 写作台自己加的标签保留。返回是否真的改了。
 */
function applyDraftToExisting(existing, draft, now) {
  const prevSrc = existing.source || {}
  const nextSrc = draft.source || {}
  const src = existing.source || {}
  const sourceChanged = src.attachmentKey !== nextSrc.attachmentKey || src.annotationType !== nextSrc.annotationType
  const colorChanged = (src.color || '') !== (nextSrc.color || '')
  const pageChanged = (src.page ?? null) !== (nextSrc.page ?? null)
  const merged = mergeNoteTags(existing, draft.tags)
  const tagsChanged = JSON.stringify(existing.tags || []) !== JSON.stringify(merged.tags)
  if (existing.content !== draft.content || existing.title !== draft.title || tagsChanged || sourceChanged || colorChanged || pageChanged || existing.truncated !== draft.truncated) {
    existing.content = draft.content
    existing.title = draft.title
    existing.tags = merged.tags
    existing.sourceTags = merged.sourceTags
    existing.kind = draft.kind
    existing.truncated = draft.truncated
    existing.source = { ...prevSrc, ...nextSrc }
    existing.sourceBase = baseOfDraft(draft, now)
    delete existing.edited
    delete existing.editedAt
    delete existing.remoteDismissedHash
    existing.updatedAt = now
    return true
  }
  // 字段一致但还没有基线（旧笔记第一次参与同步）：静默补齐基线与标签镜像，不算改动
  if (!existing.sourceBase) existing.sourceBase = baseOfDraft(draft, now)
  if (!Array.isArray(existing.sourceTags)) existing.sourceTags = Array.isArray(draft.tags) ? [...draft.tags] : []
  return false
}

/**
 * 笔记正文比较前的空白规范化：Zotero 抽取文本常在中文之间 / 标点旁留下多余空格（「约为 44 万」对「约为44万」），
 * 这类差异不是内容改动。折叠连续空白、统一换行，并去掉两个 CJK 字符之间的空格；不改存储内容。
 */
export function normalizeNoteText(text) {
  return String(text == null ? '' : text)
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n+/g, '\n')
    .replace(/ ([\u3400-\u9fff])/g, (m, c) => c)
    .replace(/([\u3400-\u9fff]) /g, '$1')
    .trim()
}

/** 一条项目笔记和 Zotero 现在的内容差在哪些字段上（只列同步会改的字段）。 */
export function diffDraftAgainstNote(note, draft) {
  const changes = []
  if (normalizeNoteText(note.content) !== normalizeNoteText(draft.content)) changes.push('content')
  if (note.title !== draft.title) changes.push('title')
  // 标签只比 Zotero 镜像：写作台自己加的标签不算「Zotero 有变化」；旧数据没有镜像时退回整组比对
  if (Array.isArray(note.sourceTags)) {
    const hidden = new Set(Array.isArray(note.hiddenSourceTags) ? note.hiddenSourceTags : [])
    const a = note.sourceTags.filter(t => !hidden.has(t)).join('\u0000')
    const b = (draft.tags || []).filter(t => !hidden.has(t)).join('\u0000')
    if (a !== b) changes.push('tags')
  } else if ((note.tags || []).join('\u0000') !== (draft.tags || []).join('\u0000')) {
    changes.push('tags')
  }
  const src = note.source || {}
  if ((src.color || '') !== ((draft.source && draft.source.color) || '')) changes.push('color')
  if ((src.page ?? null) !== ((draft.source && draft.source.page) ?? null)) changes.push('page')
  if ((src.annotationType || '') !== ((draft.source && draft.source.annotationType) || '')) changes.push('type')
  return changes
}

function mergedMemberChanges(snapshot, draft) {
  const changes = []
  if (normalizeNoteText(snapshot.content) !== normalizeNoteText(draft.content)) changes.push('content')
  if (snapshot.legacy === true) return changes
  if (String(snapshot.title || '') !== String(draft.title || '')) changes.push('title')
  if (JSON.stringify(snapshot.tags || []) !== JSON.stringify(draft.tags || [])) changes.push('tags')
  const src = draft.source || {}
  if ((snapshot.color || '') !== (src.color || '')) changes.push('color')
  if ((snapshot.page ?? null) !== (src.page ?? null)) changes.push('page')
  if ((snapshot.annotationType || '') !== (src.annotationType || '')) changes.push('type')
  return changes
}

/** Per-annotation changes for a merged note: answer 「which member changed?」 before the aggregate diff. */
export function mergedMemberDiffs(note, ids, byKey, itemKey) {
  const snapshots = memberSnapshotsOf(note)
  if (!snapshots.length) return []
  const snapById = new Map(snapshots.map(s => [s.annotationId, s]))
  const out = []
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i]
    const snapshot = snapById.get(id)
    const draft = byKey.get(`${itemKey}::${id}`)
    if (!snapshot || !draft) continue
    const changes = mergedMemberChanges(snapshot, draft)
    if (!changes.length) continue
    const src = draft.source || {}
    out.push({
      annotationId: id,
      index: i + 1,
      title: draft.title || snapshot.title || '',
      legacy: snapshot.legacy === true,
      changes,
      from: { title: snapshot.title || '', content: snapshot.content || '', color: snapshot.color || '', page: snapshot.page ?? null, tags: snapshot.tags || [] },
      to: { title: draft.title || '', content: draft.content || '', color: src.color || '', page: src.page ?? null, tags: draft.tags || [] },
    })
  }
  return out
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
        if (isNoteLocallyDirty(existing)) { skipped++; continue }
        if (applyDraftToExisting(existing, draft, now())) updated++
      } else {
        const stamp = now()
        const note = {
          ...draft,
          id: genId('n'),
          createdAt: stamp,
          updatedAt: stamp,
          processedAt: null,
          tags: Array.isArray(draft.tags) ? [...draft.tags] : [],
          sourceTags: Array.isArray(draft.tags) ? [...draft.tags] : [],
          sourceBase: baseOfDraft(draft, stamp),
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

  /* 第七轮增量快路径：本机 API 的 since 版本没有相关改动 → 不必逐条 get_annotations。
     有任何相关改动（批注 / 附件 / 书目条目 / 所属集合变化）→ 走原全量检查，语义不变。 */
  {
    const prevNotesVersion = Number(incrementalOf(project).notesVersion)
    if (Number.isFinite(prevNotesVersion) && prevNotesVersion >= 0) {
      const probe = await fetchLocalChangedSince(prevNotesVersion, zoteroLocalBase())
      if (probe.ok && !probe.truncated) {
        const oldRefsProbe = store.getRefs(project.id) || []
        const sets = refKeySets(oldRefsProbe)
        const colKeys = new Set((project.zoteroTree || []).map(n => n && n.key).filter(Boolean))
        if (!colKeys.size && project.zotero && project.zotero.collectionKey) colKeys.add(project.zotero.collectionKey)
        const relevant = probe.items.some(it => localItemTouchesNotes(it, { ...sets, collectionKeys: colKeys }))
        if (!relevant) {
          out.checked = znotes.length
          out.unchanged = znotes.length
          out.incremental = true
          try {
            await store.withProject(project.id, async () => {
              const fresh = store.getProject(project.id) || project
              withIncremental(fresh, { notesVersion: probe.lastModifiedVersion })
              store.saveProject(fresh)
            })
          } catch { /* 游标写失败不影响本次检查结果 */ }
          return out
        }
      }
    }
  }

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
    let missingMemberIds = []
    if (isMergedNote(n)) {
      // 同页合并的笔记：把成员的现内容按 annotationIds 顺序拼回「合并后的样子」再对照
      const ids = annotationIdsOf(n)
      const parts = ids.map(id => byKey.get(`${src.itemKey}::${id}`))
      missingMemberIds = ids.filter((id, i) => !parts[i])
      if (!missingMemberIds.length) d = buildMergedFields(parts, '')
      else d = null
    } else {
      d = byKey.get(`${src.itemKey}::${src.annotationId}`)
    }
    if (!d) {
      out.deleted.push({ noteId: n.id, title: n.title || '', page: src.page ?? null, itemKey: src.itemKey, annotationType: src.annotationType || '', ...(missingMemberIds.length ? { missingMemberIds } : {}) })
      continue
    }
    const memberDiffs = isMergedNote(n) ? mergedMemberDiffs(n, annotationIdsOf(n), byKey, src.itemKey) : []
    // P1：「保留我的」之后记住被拒绝的 Zotero 版本指纹；Zotero 没再变就不再提示，真变了才会重新出现
    if (n.remoteDismissedHash && n.remoteDismissedHash === noteBaseHash(d.title, d.content) && !memberDiffs.length) { out.unchanged++; continue }
    let changes = diffDraftAgainstNote(n, d)
    if (memberDiffs.length) changes = [...new Set([...changes, ...memberDiffs.flatMap(m => m.changes)])]
    if (!changes.length) { out.unchanged++; continue }
    const row = {
      noteId: n.id,
      title: n.title || '',
      changes,
      from: { title: n.title || '', content: String(n.content || ''), color: src.color || '', page: src.page ?? null, tags: n.tags || [] },
      to: { title: d.title || '', content: String(d.content || ''), color: (d.source && d.source.color) || '', page: (d.source && d.source.page) ?? null, tags: d.tags || [] },
      ...(memberDiffs.length ? { memberDiffs } : {}),
    }
    // 本地改过（有基线比指纹，旧数据看 edited）且 Zotero 也变了 → 冲突 / 保留我的（兼容字段名 edited）
    if (isNoteLocallyDirty(n)) out.edited.push({ ...row, localDirty: true })
    else out.changed.push(row)
  }
  // 没有待处理的差异时，记下本轮看到的本机版本号 → 下次只看此后的改动。
  // 有差异时不推进，直到 /apply 成功（或用户处理）为止，免得未解决的差异在下次「增量未变」里消失。
  if (!out.changed.length && !out.edited.length && !out.deleted.length && out.failed === 0 && out.orphaned === 0) {
    try {
      const v = await fetchLocalVersion(zoteroLocalBase())
      if (v.ok) {
        await store.withProject(project.id, async () => {
          const fresh = store.getProject(project.id) || project
          withIncremental(fresh, { notesVersion: v.version })
          store.saveProject(fresh)
        })
      }
    } catch { /* ignore */ }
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
    const before = JSON.stringify(cur)
    const now = new Date().toISOString()
    let updated = 0
    let skipped = 0
    for (const n of cur) {
      if (!wanted.has(n.id) || !isZoteroSource(n)) continue
      // 合并过的笔记由用户主持拼合，同步只检查、不覆盖
      if (isMergedNote(n)) { skipped++; continue }
      const d = byKey.get(`${n.source.itemKey}::${n.source.annotationId}`)
      if (!d || isNoteLocallyDirty(n)) { skipped++; continue }
      if (applyDraftToExisting(n, d, now)) updated++
      else skipped++
    }
    if (updated) {
      if (typeof store.backupSync === 'function') store.backupSync(project.id, 'notes', JSON.parse(before))
      store.saveNotes(project.id, cur)
      store.touchProject(project.id)
    }
    if (typeof store.appendSyncLog === 'function') store.appendSyncLog(project.id, { action: 'notes-sync', updated, skipped })
    return { updated, skipped }
  })
  res.errors = errors.map(e => ({ key: e.key, title: e.title || '', message: e.message }))
  // 应用成功且没有跳过项时推进批注增量游标；有任何跳过 / 错误都保留旧游标，下次检查仍能看见未解决差异。
  if (!res.errors.length && res.skipped === 0) {
    try {
      const v = await fetchLocalVersion(zoteroLocalBase())
      if (v.ok) {
        await store.withProject(project.id, async () => {
          const fresh = store.getProject(project.id) || project
          withIncremental(fresh, { notesVersion: v.version })
          store.saveProject(fresh)
        })
      }
    } catch { /* ignore */ }
  }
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



/**
 * 「取消手动修改标记」：把这条 Zotero 来源笔记的基线重置为当前本地内容，并清掉 edited。
 * 之后 check 会把它当作「本地没改、Zotero 有变化」，用户即可在同步面板里选择更新为 Zotero 版本。
 */
export function rebaseNoteToLocal(store, projectId, noteId) {
  return store.withProject(projectId, async () => {
    const notes = store.getNotes(projectId)
    const note = notes.find(n => n && n.id === noteId)
    if (!note) return null
    if (!isZoteroSource(note)) return { note, changed: false }
    note.sourceBase = { hash: noteBaseHash(note.title, note.content), syncedAt: new Date().toISOString() }
    delete note.edited
    delete note.editedAt
    note.updatedAt = new Date().toISOString()
    store.saveNotes(projectId, notes)
    store.touchProject(projectId)
    return { note, changed: true }
  })
}

/**
 * 「转为独立笔记」：解除与 Zotero 来源的同步关系，保留笔记本身（正文、标题、标签、章节关联原样不动）。
 * 来源记录移到 originalSource 留作血缘；批注类笔记（kind === 'zotero-annotation'）改回普通笔记，从「批注」页签回到「笔记」页签。
 * 之后同步检查不再对照这条笔记，Zotero 那边删改也不会影响它。
 */
export function detachZoteroNote(store, projectId, noteId) {
  return store.withProject(projectId, async () => {
    const notes = store.getNotes(projectId)
    const note = notes.find(n => n && n.id === noteId)
    if (!note) return null
    if (!isZoteroSource(note)) return { note, changed: false }
    const now = new Date().toISOString()
    note.originalSource = { ...(note.source || {}), detachedAt: now }
    note.detachedAt = now
    note.source = null
    if (note.kind === 'zotero-annotation' || note.kind === 'zotero-note') note.kind = 'note'
    delete note.sourceBase
    delete note.edited
    delete note.editedAt
    delete note.sourceTags
    delete note.hiddenSourceTags
    note.updatedAt = now
    store.saveNotes(projectId, notes)
    store.touchProject(projectId)
    return { note, changed: true }
  })
}


/**
 * P1 冲突三选（服务端重新抓取 Zotero 当前版本，不信任客户端）：
 *   take-remote — 采用 Zotero：覆盖前把整份旧笔记快照写入 .sync-backups，并把被覆盖的本地标题 / 正文留在 note.localBackup
 *   keep-local  — 保留我的：内容不动，记下被拒绝的 Zotero 版本指纹（remoteDismissedHash），Zotero 再改前不再提示
 *   fork-both   — 并存两条：按 Zotero 新版新建一条笔记并挂同一来源；本地这条保留内容，解除来源并记 forkedFrom
 * 返回 { action, changed, note, newNote? }；Zotero 里已找不到来源时 changed=false, reason='source-gone'。
 */
export async function resolveZoteroConflict(store, zotero, project, noteId, action) {
  const notes = store.getNotes(project.id)
  const target = notes.find(n => n && n.id === noteId)
  if (!target) return { action, changed: false, reason: 'not-found' }
  if (!isZoteroSource(target)) return { action, changed: false, reason: 'not-zotero' }
  const ref = store.getRefs(project.id).find(r => r.key === target.source.itemKey)
  if (!ref) return { action, changed: false, reason: 'item-gone' }
  const { drafts } = await collectAnnotationDrafts(zotero, project, [ref])
  const src = target.source || {}
  let d = null
  if (isMergedNote(target)) {
    const ids = annotationIdsOf(target)
    const parts = ids.map(id => drafts.find(x => x.source.itemKey === src.itemKey && x.source.annotationId === id))
    if (parts.length && parts.every(Boolean)) d = buildMergedFields(parts, target.title || '')
  } else {
    d = drafts.find(x => x.source.itemKey === src.itemKey && x.source.annotationId === src.annotationId) || null
  }
  if (!d) return { action, changed: false, reason: 'source-gone' }
  return store.withProject(project.id, async () => {
    const cur = store.getNotes(project.id)
    const before = JSON.stringify(cur)
    const now = new Date().toISOString()
    const note = cur.find(n => n && n.id === noteId)
    if (!note) return { action, changed: false, reason: 'not-found' }
    if (action === 'take-remote') {
      const prev = { title: note.title || '', content: String(note.content || ''), at: now }
      if (isMergedNote(note)) { note.title = d.title; note.content = d.content; note.truncated = d.truncated; note.source = { ...(note.source || {}), ...(d.source || {}) }; note.sourceBase = baseOfDraft(d, now); note.localBackup = prev; note.updatedAt = now }
      else applyDraftToExisting(note, d, now)
      note.localBackup = prev
      delete note.edited
      delete note.editedAt
      delete note.remoteDismissedHash
      if (typeof store.backupSync === 'function') store.backupSync(project.id, 'notes', JSON.parse(before))
      store.saveNotes(project.id, cur)
      store.touchProject(project.id)
      if (typeof store.appendSyncLog === 'function') store.appendSyncLog(project.id, { action: 'note-take-remote', noteId, title: note.title || '' })
      return { action, changed: true, note }
    }
    if (action === 'keep-local') {
      if (isMergedNote(note) && d.source && Array.isArray(d.source.memberSnapshots)) {
        note.source = { ...(note.source || {}), memberSnapshots: d.source.memberSnapshots }
      }
      note.sourceBase = { hash: noteBaseHash(note.title, note.content), syncedAt: now }
      note.remoteDismissedHash = noteBaseHash(d.title, d.content)
      delete note.edited
      delete note.editedAt
      note.updatedAt = now
      store.saveNotes(project.id, cur)
      store.touchProject(project.id)
      if (typeof store.appendSyncLog === 'function') store.appendSyncLog(project.id, { action: 'note-keep-local', noteId, title: note.title || '' })
      return { action, changed: true, note }
    }
    if (action === 'fork-both') {
      const copy = {
        ...d,
        id: genId('n'),
        createdAt: now,
        updatedAt: now,
        processedAt: null,
        tags: Array.isArray(d.tags) ? [...d.tags] : [],
        sourceTags: Array.isArray(d.tags) ? [...d.tags] : [],
        sourceBase: baseOfDraft(d, now),
        forkedFrom: note.id,
      }
      cur.push(copy)
      note.forkedAt = now
      note.forkedFromZotero = { title: copy.title || '', noteId: copy.id, at: now }
      note.originalSource = { ...(note.source || {}), forkedAt: now }
      note.source = null
      if (note.kind === 'zotero-annotation' || note.kind === 'zotero-note') note.kind = 'note'
      delete note.sourceBase
      delete note.edited
      delete note.editedAt
      delete note.sourceTags
      delete note.hiddenSourceTags
      delete note.remoteDismissedHash
      note.updatedAt = now
      if (typeof store.backupSync === 'function') store.backupSync(project.id, 'notes', JSON.parse(before))
      store.saveNotes(project.id, cur)
      store.touchProject(project.id)
      if (typeof store.appendSyncLog === 'function') store.appendSyncLog(project.id, { action: 'note-fork', noteId, newNoteId: copy.id, title: note.title || '' })
      return { action, changed: true, note, newNote: copy }
    }
    return { action, changed: false, reason: 'unknown-action' }
  })
}


/** 笔记正文 → Zotero 子笔记 HTML（P2 发布）：标题作二级标题，正文按空行分段、段内换行用 <br>，末尾注明来源。 */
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
  const hash = noteBaseHash(target.title, target.content)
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
  const tags = Array.isArray(target.tags) ? target.tags.filter(t => typeof t === 'string' && t.trim()).slice(0, 50) : []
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
