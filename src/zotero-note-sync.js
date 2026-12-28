import { genId } from './store.js'
import { str } from './util.js'
import { zoteroHtmlToText } from './zotero-html.js'
import { annotationIdsOf, isMergedNote, buildMergedFields } from './note-merge.js'
import { incrementalOf, refKeySets, withIncremental } from './zotero-refs.js'
import { zoteroLocalBase, fetchLocalVersion, fetchLocalChangedSince, localItemTouchesRefs, localItemTouchesNotes } from './zotero-local.js'
import {
  applyDraftToExisting, baseOfDraft, collectAnnotationDrafts, diffDraftAgainstNote,
  isNoteLocallyDirty, isZoteroSource, mergedMemberDiffs, mergeNoteTags, noteBaseHash, noteDraftsOnly, sourceKeyOf, writeDrafts,
} from './zotero-notes.js'

export async function importZoteroNotes(store, zotero, project, body, hooks = {}) {
  let items = store.getRefs(project.id)
  if (Array.isArray(body.itemKeys) && body.itemKeys.length) {
    const wanted = new Set(body.itemKeys)
    items = items.filter(r => wanted.has(r.key))
  }
  const collected = await collectAnnotationDrafts(zotero, project, items, hooks)
  const drafts = noteDraftsOnly(collected.drafts)
  const { errors, cancelled } = collected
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
  const all = await collectAnnotationDrafts(zotero, project, items)
  const drafts = noteDraftsOnly(all.drafts)
  const { errors, itemTitles } = all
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
  const znotes = store.getNotes(project.id).filter(n => isZoteroSource(n) && n.kind === 'zotero-note')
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
  const collected = await collectAnnotationDrafts(zotero, project, items)
  const drafts = noteDraftsOnly(collected.drafts)
  const { errors } = collected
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
  const targets = notes.filter(n => wanted.has(n.id) && isZoteroSource(n) && n.kind === 'zotero-note')
  if (!targets.length) return { updated: 0, skipped: 0, errors: [] }
  const refs = store.getRefs(project.id)
  const refKeys = new Set(refs.map(r => r.key))
  const itemKeys = new Set(targets.map(n => n.source.itemKey).filter(k => refKeys.has(k)))
  const items = refs.filter(r => itemKeys.has(r.key))
  const collected = await collectAnnotationDrafts(zotero, project, items)
  const drafts = noteDraftsOnly(collected.drafts)
  const { errors } = collected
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
  // 不在这里推进批注增量游标：本次可能只勾选了部分笔记，或还有未处理的冲突 / 已删除笔记；
  // 交给下一次 checkZoteroSync 全量核对后，在确认全部一致时再推进，免得未勾选的改动被快路径跳过。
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
  const collected = await collectAnnotationDrafts(zotero, project, items)
  const drafts = noteDraftsOnly(collected.drafts)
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
  if (!isZoteroSource(target) || target.kind !== 'zotero-note') return { action, changed: false, reason: 'not-zotero' }
  const ref = store.getRefs(project.id).find(r => r.key === target.source.itemKey)
  if (!ref) return { action, changed: false, reason: 'item-gone' }
  const collected = await collectAnnotationDrafts(zotero, project, [ref])
  const drafts = noteDraftsOnly(collected.drafts)
  const src = target.source || {}
  let d = null
  if (isMergedNote(target)) {
    const ids = annotationIdsOf(target)
    const parts = ids.map(id => drafts.find(x => x.source.itemKey === src.itemKey && x.source.annotationId === id))
    if (parts.length && parts.every(Boolean)) d = buildMergedFields(parts, new Date().toISOString())
  } else {
    d = drafts.find(x => x.source.itemKey === src.itemKey && x.source.annotationId === src.annotationId) || null
  }
  if (!d) return { action, changed: false, reason: 'source-gone' }
  return store.withProject(project.id, () => {
    const cur = store.getNotes(project.id)
    const before = JSON.stringify(cur)
    const now = new Date().toISOString()
    const note = cur.find(n => n && n.id === noteId)
    if (!note) return { action, changed: false, reason: 'not-found' }
    // 抓取 Zotero 期间可能已有一次冲突处置落盘（例如并发两个 fork-both）：锁内重新核对来源，
    // 已处理过的笔记不再重复建副本。
    const curSrc = note.source || {}
    if (!isZoteroSource(note) || note.kind !== 'zotero-note'
      || curSrc.itemKey !== src.itemKey || curSrc.annotationId !== src.annotationId) {
      return { action, changed: false, reason: 'already-handled' }
    }
    if (action === 'take-remote') {
      const prev = { title: note.title || '', content: String(note.content || ''), at: now }
      if (isMergedNote(note)) {
        const mergedTags = mergeNoteTags(note, d.tags)
        const contentChanged = note.content !== d.content
        note.title = d.title
        note.content = d.content
        note.kind = d.kind
        note.tags = mergedTags.tags
        note.sourceTags = mergedTags.sourceTags
        note.truncated = d.truncated
        note.source = { ...(note.source || {}), ...(d.source || {}) }
        note.sourceBase = baseOfDraft(d, now)
        if (contentChanged && note.doc) { delete note.doc; delete note.docVersion }
        note.localBackup = prev
        note.updatedAt = now
      } else applyDraftToExisting(note, d, now)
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
