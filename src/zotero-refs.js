import { createHash } from 'node:crypto'
import { HttpError } from './http.js'
import { genId } from './store.js'
import { REF_META_FIELDS } from './ref-freeze.js'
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

export function incrementalOf(project) {
  const inc = project && project.zoteroSync && project.zoteroSync.incremental
  return inc && typeof inc === 'object' ? inc : {}
}

export function refKeySets(refs) {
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

function emptyRefChanges(unchanged = 0) {
  return { added: [], updated: [], moved: [], leftProject: [], missing: [], restored: [], attachments: [], unverified: [], unchanged }
}

/** 记录增量游标（refsVersion / notesVersion）并保留 zoteroSync 的其他字段。 */
export function withIncremental(project, patch) {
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
  const selection = { libraryID: z.libraryID, collectionKey: String(z.collectionKey || ''), includeSubcollections: !!z.includeSubcollections }
  const assertSelection = fresh => {
    const fz = fresh.zotero || {}
    if (fz.libraryID !== selection.libraryID || String(fz.collectionKey || '') !== selection.collectionKey
      || !!fz.includeSubcollections !== selection.includeSubcollections) {
      const err = new HttpError(409, '项目 Zotero 集合已变更，请重新同步')
      err.code = 'ZOTERO_SELECTION_CHANGED'
      throw err
    }
  }
  const tree = await zotero.getCollections(z.libraryID)
  const includeSub = !!z.includeSubcollections
  const treeNodes = projectCollectionTree(tree, z.collectionKey, includeSub)
  const keySet = new Set(treeNodes.map(n => n.key))
  if (!keySet.size && z.collectionKey) keySet.add(z.collectionKey)
  const prevVersion = Number(incrementalOf(project).refsVersion)
  const hasPrevVersion = Number.isFinite(prevVersion) && prevVersion >= 0

  /* 增量探测：已有游标时，先看本机 API 从上次版本之后有没有改过本项目相关的东西。
     完全没有 → 不调用 MCP 的逐集合 / 逐条抓取，直接记一次「已是最新」；有改动或本机 API
     不可用 / 改动太多 → 仍走原来的全量比较合并（语义不变），同步成功后刷新游标。 */
  let observedVersion = null
  {
    if (hasPrevVersion) {
      const probe = await fetchLocalChangedSince(prevVersion, zoteroLocalBase())
      if (probe.ok) {
        observedVersion = probe.lastModifiedVersion
        if (!probe.truncated) {
          const fast = await store.withProject(project.id, () => {
            const fresh = store.getProject(project.id) || project
            assertSelection(fresh)
            const freshRefs = store.getRefs(project.id) || []
            const freshPrev = Number(incrementalOf(fresh).refsVersion)
            if (Number.isFinite(freshPrev) && freshPrev > prevVersion && freshPrev >= observedVersion) {
              return { done: true, refs: freshRefs, changes: emptyRefChanges(freshRefs.length), incremental: true, version: freshPrev }
            }
            const sets = refKeySets(freshRefs)
            const oldTree = new Set((fresh.zoteroTree || []).map(n => n && n.key).filter(Boolean))
            const newTree = new Set(treeNodes.map(n => n.key))
            const treeChanged = oldTree.size !== newTree.size || [...newTree].some(k => !oldTree.has(k))
            const relevant = probe.items.some(it => localItemTouchesRefs(it, { ...sets, collectionKeys: keySet }))
            if (relevant || treeChanged) return { done: false }
            const nowFast = new Date().toISOString()
            const changesFast = emptyRefChanges(freshRefs.length)
            fresh.zoteroTree = treeNodes
            fresh.lastSyncAt = nowFast
            withIncremental(fresh, { refsVersion: observedVersion })
            fresh.zoteroSync = { ...(fresh.zoteroSync || {}), lastRefSyncAt: nowFast }
            store.saveProject(fresh)
            if (typeof store.appendSyncLog === 'function') {
              store.appendSyncLog(project.id, { action: 'refs-sync', ...incrementalLogCounts(changesFast), incremental: true })
            }
            return { done: true, refs: freshRefs, changes: changesFast, incremental: true, version: observedVersion }
          })
          if (fast && fast.done) return fast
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
  // 温和核验旧文献去向（网络调用留在锁外）；锁内再基于最新 refs 合并，避免覆盖并发同步写入的新值。
  const preRefs = store.getRefs(project.id) || []
  const verdicts = new Map()
  for (const old of preRefs) {
    if (!old || !old.key || byKey.has(old.key)) continue
    if (old.status === 'missing' || old.status === 'leftProject') continue
    verdicts.set(old.key, await classifyLeftRef(zotero, old.key, z.libraryID))
  }
  const now = new Date().toISOString()
  return store.withProject(project.id, () => {
    const fresh = store.getProject(project.id) || project
    assertSelection(fresh)
    const oldRefs = store.getRefs(project.id) || []
    const freshPrev = Number(incrementalOf(fresh).refsVersion)
    if (observedVersion !== null && Number.isFinite(freshPrev) && freshPrev > prevVersion && freshPrev >= observedVersion) {
      return { refs: oldRefs, changes: emptyRefChanges(oldRefs.length), incremental: true, version: freshPrev }
    }
    const oldByKey = new Map(oldRefs.filter(r => r && r.key).map(r => [r.key, r]))
    const changes = emptyRefChanges(0)
    const freshNext = new Map()
    for (const r0 of byKey.values()) {
      const r = { ...r0, collectionKeys: [...(membership.get(r0.key) || [])] }
      const old = oldByKey.get(r.key)
      const next = { ...r, fieldsHash: refFieldsHash(r), status: 'active', lastSeenAt: now }
      if (!old) {
        changes.added.push({ key: r.key, title: r.title || r.key })
      } else {
        const fields = diffRefFields(old, next)
        if (fields.length) {
          const fieldDiffs = {}
          for (const f of fields) fieldDiffs[f] = { from: old[f] === undefined ? null : old[f], to: next[f] === undefined ? null : next[f] }
          changes.updated.push({ key: r.key, title: next.title || r.key, fields, fieldDiffs })
        }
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
    for (const old of oldRefs) {
      if (!old || !old.key || byKey.has(old.key)) continue
      let status = old.status === 'missing' || old.status === 'leftProject' ? old.status : ''
      if (!status) {
        const verdict = verdicts.has(old.key) ? verdicts.get(old.key) : 'leftProject'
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
    for (const old of oldRefs) {
      if (!old || !old.key || pushed.has(old.key)) continue
      const next = freshNext.get(old.key) || keptNext.get(old.key)
      if (next) { refs.push(next); pushed.add(old.key) }
    }
    for (const [key, next] of freshNext) if (!pushed.has(key)) refs.push(next)
    const changedCount = changes.added.length + changes.updated.length + changes.moved.length + changes.leftProject.length + changes.missing.length + changes.restored.length + changes.attachments.length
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
