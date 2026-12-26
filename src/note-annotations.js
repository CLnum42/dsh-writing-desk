/**
 * 批注笔记（zotero-annotations）：每篇 Zotero 文献一条只读派生笔记。
 *
 * 批注条目以结构化数组存在 note.annotations 里，content 由条目派生（给搜索 / embedding / 助手用）；
 * 旧版逐条 zotero-annotation 笔记在项目打开时迁移折叠进来（改过 / 合并过的转普通笔记保留血缘）。
 * 口径见 docs/批注笔记化设计方案.md。
 */
import { createHash } from 'node:crypto'
import { genId } from './store.js'
import { HttpError } from './http.js'
import { str } from './util.js'
import { collectAnnotationDrafts, isNoteLocallyDirty } from './zotero-notes.js'
import { isMergedNote } from './note-merge.js'

const ANNOTATION_NOTE_KIND = 'zotero-annotations'
const LEGACY_ANNOTATION_KIND = 'zotero-annotation'
const ANNOTATION_MIGRATION_VERSION = 1
const MAX_SYNC_ITEMS = 300

export const isAnnotationNote = n => !!(n && n.kind === ANNOTATION_NOTE_KIND)
export const isLegacyAnnotationNote = n => !!(n && n.kind === LEGACY_ANNOTATION_KIND)
export const annotationEntriesOf = n => (isAnnotationNote(n) && Array.isArray(n.annotations) ? n.annotations : [])

function annotationNoteForItem(notes, itemKey) {
  if (!itemKey) return null
  return (Array.isArray(notes) ? notes : []).find(n => isAnnotationNote(n) && n.source && n.source.itemKey === itemKey) || null
}

/** 按 annotationId 找条目（返回 { note, entry }）；兼容旧逐条批注笔记。 */
export function findAnnotationEntry(notes, annotationId, itemKey) {
  if (!annotationId) return null
  for (const n of Array.isArray(notes) ? notes : []) {
    if (isAnnotationNote(n) && (!itemKey || (n.source && n.source.itemKey === itemKey))) {
      const entry = annotationEntriesOf(n).find(e => e && e.annotationId === annotationId)
      if (entry) return { note: n, entry }
    } else if (isLegacyAnnotationNote(n) && n.source && ((n.source.annotationId || n.id) === annotationId) && (!itemKey || n.source.itemKey === itemKey)) {
      return { note: n, entry: entryFromLegacyNote(n) }
    }
  }
  return null
}

/** 解析一组 annotationId 为 { annotationId, quote, page, type, itemKey }（新批注笔记与旧逐条笔记都认）。 */
export function resolveAnnotationsByIds(notes, ids) {
  const wanted = new Set(Array.isArray(ids) ? ids : [])
  const byId = new Map()
  const alias = new Map()
  for (const n of Array.isArray(notes) ? notes : []) {
    if (isAnnotationNote(n)) {
      for (const e of annotationEntriesOf(n)) {
        // 兼容旧调用：旧客户端仍可能传旧逐条批注笔记的 noteId，按 legacyNoteId 反查同一条目
        const hit = e && (wanted.has(e.annotationId) || (e.legacyNoteId && wanted.has(e.legacyNoteId)))
        if (hit) {
          byId.set(e.annotationId, { annotationId: e.annotationId, quote: e.quote || '', page: e.page ?? null, type: e.type || 'highlight', itemKey: (n.source && n.source.itemKey) || '' })
          if (e.legacyNoteId) alias.set(String(e.legacyNoteId), e.annotationId)
        }
      }
    } else if (isLegacyAnnotationNote(n)) {
      const aid = (n.source && n.source.annotationId) || n.id
      if (wanted.has(aid) || wanted.has(n.id)) byId.set(aid, { annotationId: aid, quote: String(n.content || ''), page: (n.source && n.source.page) ?? null, type: (n.source && n.source.annotationType) || 'highlight', itemKey: (n.source && n.source.itemKey) || '' })
    }
  }
  const picked = [...wanted].map(id => byId.get(id) || byId.get(alias.get(String(id)))).filter(Boolean)
  return picked.filter((a, i) => picked.findIndex(x => x.annotationId === a.annotationId) === i)
}

function pageNumber(page) {
  const s = page == null ? '' : String(page).trim()
  if (!s) return null
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}

/** 排序：附件 → 数字页码 → 页内位置（sortKey）→ 原顺序（稳定排序）。 */
function sortAnnotationEntries(entries) {
  return (Array.isArray(entries) ? entries : []).map((e, i) => ({ e, i })).sort((a, b) => {
    const ea = a.e || {}, eb = b.e || {}
    const ka = str(ea.attachmentKey), kb = str(eb.attachmentKey)
    if (ka !== kb) { if (!ka) return 1; if (!kb) return -1; return ka < kb ? -1 : 1 }
    const pa = pageNumber(ea.page), pb = pageNumber(eb.page)
    if (pa !== pb) { if (pa == null) return 1; if (pb == null) return -1; return pa - pb }
    if (pa == null) {
      const sa = str(ea.page).trim(), sb = str(eb.page).trim()
      if (sa !== sb) { if (!sa) return 1; if (!sb) return -1; return sa < sb ? -1 : 1 }
    }
    const sa = str(ea.sortKey), sb = str(eb.sortKey)
    if (sa !== sb) { if (!sa) return 1; if (!sb) return -1; return sa < sb ? -1 : 1 }
    return a.i - b.i
  }).map(x => x.e)
}

const COMPARABLE = ['attachmentKey', 'type', 'page', 'color', 'quote', 'comment', 'tags', 'sortKey', 'state']

function comparableOf(entry) {
  const e = entry || {}
  return {
    attachmentKey: str(e.attachmentKey),
    type: str(e.type),
    page: e.page == null || e.page === '' ? null : e.page,
    color: str(e.color),
    quote: str(e.quote),
    comment: str(e.comment),
    tags: Array.isArray(e.tags) ? e.tags.map(String) : [],
    sortKey: str(e.sortKey),
    state: str(e.state) || 'active',
  }
}

function annotationEntriesHash(entries) {
  const data = sortAnnotationEntries(entries).map(e => COMPARABLE.map(k => comparableOf(e)[k]))
  return createHash('sha256').update(JSON.stringify(data)).digest('hex').slice(0, 32)
}

function diffEntryFields(prev, next) {
  const a = comparableOf(prev), b = comparableOf(next)
  const fields = []
  for (const k of ['quote', 'comment', 'color', 'page', 'type', 'tags', 'attachmentKey']) {
    if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) fields.push(k)
  }
  return fields
}

const fmtTime = iso => { const s = str(iso); const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(s); return m ? `${m[1]} ${m[2]}` : s }

/** 由结构化条目派生 Markdown 正文：按页分节，引文用引用块，批注 / 标签各起一行。 */
function deriveAnnotationContent({ title, entries, syncedAt } = {}) {
  const list = sortAnnotationEntries(entries)
  const lines = [`# ${str(title) || '批注'}`, '', `> ${list.length} 条批注${syncedAt ? ` · 同步于 ${fmtTime(syncedAt)}` : ''}`, '']
  let lastHead = null
  for (const e of list) {
    const page = e.page == null ? '' : String(e.page).trim()
    const label = page ? `p. ${page}` : '（无页码）'
    if (label !== lastHead && (page || lastHead !== null)) { lines.push('', `## ${label}`, ''); lastHead = label }
    const quote = str(e.quote)
    const quoteLines = quote.split(/\r?\n/).map(s => s.trim()).filter(Boolean)
    if (quoteLines.length) for (const q of quoteLines) lines.push('> ' + q.replace(/^([#>])/, '\\$1'))
    else lines.push('> ' + (str(e.type).toLowerCase() === 'image' ? '〔图片批注〕' : str(e.type).toLowerCase() === 'ink' ? '〔手写批注〕' : '（无文字）'))
    const comment = str(e.comment).trim()
    if (comment && !quote.includes(comment)) lines.push('', `批注：${comment}`)
    if (e.state === 'sourceDeleted') lines.push('', '（Zotero 已删除）')
    const tags = (Array.isArray(e.tags) ? e.tags : []).filter(Boolean).map(String)
    if (tags.length) lines.push('', `标签：${tags.join('、')}`)
    lines.push('')
  }
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n'
}

function cleanEntry(e) {
  const out = {
    annotationId: str(e.annotationId),
    attachmentKey: str(e.attachmentKey),
    type: str(e.type) || 'highlight',
    page: e.page == null || e.page === '' ? null : e.page,
    color: str(e.color),
    quote: str(e.quote),
    comment: str(e.comment),
    tags: (Array.isArray(e.tags) ? e.tags : []).filter(t => typeof t === 'string' && t).map(String),
    sortKey: str(e.sortKey),
    state: e.state === 'sourceDeleted' ? 'sourceDeleted' : 'active',
  }
  if (e.legacyNoteId) out.legacyNoteId = str(e.legacyNoteId)
  if (e.truncated === true) out.truncated = true
  if (e.isNew === true) out.isNew = true
  return out
}

function entryFromLegacyNote(n) {
  const src = n.source || {}
  return cleanEntry({
    annotationId: src.annotationId || n.id, legacyNoteId: n.id, attachmentKey: src.attachmentKey || '',
    type: src.annotationType || 'highlight', page: src.page ?? null, color: src.color || '',
    quote: typeof src.quote === 'string' ? src.quote : String(n.content || ''), comment: str(src.comment).trim(),
    tags: Array.isArray(n.tags) ? n.tags : [], sortKey: src.sortKey || '', state: 'active', truncated: n.truncated === true,
  })
}

function entryFromDraft(d, existing) {
  const src = d.source || {}
  return cleanEntry({
    annotationId: src.annotationId, legacyNoteId: existing && existing.legacyNoteId, attachmentKey: src.attachmentKey || '',
    type: src.annotationType || 'highlight', page: src.page ?? null, color: src.color || '',
    quote: typeof src.quote === 'string' ? src.quote : String(d.content || ''), comment: str(src.comment).trim(),
    tags: Array.isArray(d.tags) ? d.tags : [], sortKey: src.sortKey || '', state: 'active', truncated: d.truncated === true,
  })
}

/** 同步草稿（来自 collectAnnotationDrafts）→ 按 itemKey 分组的新鲜条目；只看批注草稿，zotero-note 不进批注笔记。 */
function entriesFromDrafts(drafts) {
  const map = new Map()
  for (const d of Array.isArray(drafts) ? drafts : []) {
    if (!d || d.kind !== LEGACY_ANNOTATION_KIND || !d.source || !d.source.itemKey || !d.source.annotationId) continue
    const key = d.source.itemKey
    const item = map.get(key) || { itemKey: key, itemTitle: d.source.itemTitle || '', entries: [] }
    item.entries.push(entryFromDraft(d))
    map.set(key, item)
  }
  return map
}

function dedupeEntries(entries) {
  const seen = new Set()
  const out = []
  for (const e of entries) {
    if (seen.has(e.annotationId)) continue
    seen.add(e.annotationId)
    out.push(e)
  }
  return out
}

function buildAnnotationNote(entries, meta) {
  const sorted = sortAnnotationEntries(dedupeEntries(entries.map(cleanEntry)))
  const now = meta.now
  const title = `${meta.shortTitle || meta.itemTitle || meta.itemKey} · 批注`
  const shared = sorted.length && sorted.every(e => e.attachmentKey && e.attachmentKey === sorted[0].attachmentKey) ? sorted[0].attachmentKey : ''
  // 唯一附件才在笔记 source 上记 attachmentKey；附件变化 / 多附件时不能沿用旧值（条目各自带 attachmentKey 精确定位）
  const attachmentKey = shared
  return {
    id: (meta.existing && meta.existing.id) || genId('n'),
    kind: ANNOTATION_NOTE_KIND,
    title,
    content: deriveAnnotationContent({ title, entries: sorted, syncedAt: now }),
    source: { kind: ANNOTATION_NOTE_KIND, itemKey: meta.itemKey, ...(attachmentKey ? { attachmentKey } : {}), itemTitle: str(meta.itemTitle).slice(0, 300) },
    annotations: sorted,
    sourceBase: { hash: annotationEntriesHash(sorted), syncedAt: now },
    processedAt: (meta.existing && meta.existing.processedAt) || now,
    createdAt: (meta.existing && meta.existing.createdAt) || now,
    updatedAt: now,
  }
}

function errorKeysOf(errors) {
  return new Set((Array.isArray(errors) ? errors : []).map(e => e && (e.key || e.itemKey)).filter(Boolean))
}

function refTitles(ref) {
  return { itemKey: ref.key, itemTitle: str(ref.title) || str(ref.shortTitle), shortTitle: str(ref.shortTitle) || str(ref.title) }
}

/** 批注同步预检：只读，按 itemKey 列出 added / changed / removed / restored（不改任何文件）。 */
export async function checkAnnotationSync(store, zotero, project, body = {}) {
  const pid = project.id
  const notes = store.getNotes(pid) || []
  const wanted = Array.isArray(body.itemKeys) ? new Set(body.itemKeys.filter(k => typeof k === 'string' && k)) : null
  let refs = store.getRefs(pid) || []
  if (wanted) refs = refs.filter(r => r && wanted.has(r.key))
  const items = refs.slice(0, MAX_SYNC_ITEMS)
  const { drafts, errors } = await collectAnnotationDrafts(zotero, project, items)
  const freshByItem = entriesFromDrafts(drafts)
  const errKeys = errorKeysOf(errors)
  const out = { checkedAt: new Date().toISOString(), checked: 0, unchanged: 0, items: [], errors: (errors || []).map(e => ({ key: e.key || '', message: str(e.message) })) }
  for (const ref of items) {
    if (errKeys.has(ref.key)) continue
    out.checked++
    const fresh = (freshByItem.get(ref.key) || { entries: [] }).entries
    const existing = annotationNoteForItem(notes, ref.key)
    const prev = annotationEntriesOf(existing)
    const prevById = new Map(prev.map(e => [e.annotationId, e]))
    const freshIds = new Set(fresh.map(e => e.annotationId))
    const added = [], changed = [], restored = []
    for (const e of fresh) {
      const old = prevById.get(e.annotationId)
      if (!old) { added.push(e); continue }
      if (old.state === 'sourceDeleted') restored.push({ annotationId: e.annotationId, page: e.page ?? null })
      const fields = diffEntryFields(old, e)
      if (fields.length) changed.push({ annotationId: e.annotationId, page: e.page ?? null, fields })
    }
    const removed = prev.filter(e => e.state !== 'sourceDeleted' && !freshIds.has(e.annotationId)).map(e => ({ annotationId: e.annotationId, page: e.page ?? null, quote: str(e.quote).replace(/\s+/g, ' ').slice(0, 60) }))
    if (!added.length && !changed.length && !removed.length && !restored.length) { out.unchanged++; continue }
    out.items.push({ ...refTitles(ref), noteId: existing ? existing.id : null, added, changed, removed, restored })
  }
  return out
}

function normalizeDecisions(body) {
  const raw = Array.isArray(body && body.decisions) ? body.decisions : (Array.isArray(body && body.items) ? body.items : [])
  const out = []
  for (const d of raw) {
    if (!d || typeof d.itemKey !== 'string' || !d.itemKey) continue
    out.push({ itemKey: d.itemKey, add: d.add !== false, update: d.update !== false, markDeleted: d.markDeleted !== false })
  }
  return out
}

/** 批注同步应用：重新拉取 Zotero 批注，按决策写入批注笔记（新增 / 更新 / 标记来源已删除）。 */
export async function applyAnnotationSync(store, zotero, project, body = {}) {
  const decisions = normalizeDecisions(body)
  if (!decisions.length) return { created: 0, updated: 0, unchanged: 0, items: [], errors: [] }
  const pid = project.id
  const wanted = new Set(decisions.map(d => d.itemKey))
  const refs = (store.getRefs(pid) || []).filter(r => r && wanted.has(r.key))
  const { drafts, errors } = await collectAnnotationDrafts(zotero, project, refs)
  const freshByItem = entriesFromDrafts(drafts)
  const errKeys = errorKeysOf(errors)
  const refByKey = new Map(refs.map(r => [r.key, r]))
  const summary = { items: [], errors: (errors || []).map(e => ({ key: e.key || '', message: str(e.message) })) }
  await store.withProject(pid, async () => {
    const notes = store.getNotes(pid) || []
    const before = JSON.parse(JSON.stringify(notes))
    const now = new Date().toISOString()
    let created = 0, updated = 0, unchanged = 0
    for (const dec of decisions) {
      const ref = refByKey.get(dec.itemKey)
      if (!ref || errKeys.has(dec.itemKey)) continue
      const fresh = (freshByItem.get(dec.itemKey) || { entries: [] }).entries
      const idx = notes.findIndex(n => isAnnotationNote(n) && n.source && n.source.itemKey === dec.itemKey)
      const note = idx >= 0 ? notes[idx] : null
      const prev = annotationEntriesOf(note)
      const prevById = new Map(prev.map(e => [e.annotationId, e]))
      const freshIds = new Set(fresh.map(e => e.annotationId))
      const next = []
      let added = 0, changed = 0, removed = 0
      for (const f of fresh) {
        const old = prevById.get(f.annotationId)
        if (old) {
          const wasDeleted = old.state === 'sourceDeleted'
          const fields = diffEntryFields(old, f)
          if (dec.update && (fields.length || wasDeleted)) {
            next.push(cleanEntry({ ...old, ...f, legacyNoteId: old.legacyNoteId, state: 'active', isNew: old.isNew === true || wasDeleted ? true : undefined }))
            changed++
          } else next.push(cleanEntry(old))
        } else if (dec.add) {
          next.push(cleanEntry({ ...f, isNew: true }))
          added++
        }
      }
      for (const old of prev) {
        if (freshIds.has(old.annotationId)) continue
        if (old.state !== 'sourceDeleted' && dec.markDeleted) { next.push(cleanEntry({ ...old, state: 'sourceDeleted' })); removed++ } else next.push(cleanEntry(old))
      }
      const titles = refTitles(ref)
      if (!note) {
        if (!next.length) { unchanged++; continue }
        notes.push(buildAnnotationNote(next, { ...titles, existing: null, now }))
        created++
      } else {
        const sorted = sortAnnotationEntries(dedupeEntries(next))
        const hash = annotationEntriesHash(sorted)
        if (hash === (note.sourceBase && note.sourceBase.hash) && !added && !changed && !removed) { unchanged++; continue }
        const title = `${titles.shortTitle || titles.itemTitle || titles.itemKey} · 批注`
        note.title = title
        note.annotations = sorted
        note.content = deriveAnnotationContent({ title, entries: sorted, syncedAt: now })
        const sharedAtt = sorted.length && sorted.every(e => e.attachmentKey && e.attachmentKey === sorted[0].attachmentKey) ? sorted[0].attachmentKey : ''
        const nextSource = { ...(note.source || {}), kind: ANNOTATION_NOTE_KIND, itemKey: ref.key, itemTitle: str(titles.itemTitle).slice(0, 300) }
        if (sharedAtt) nextSource.attachmentKey = sharedAtt
        else delete nextSource.attachmentKey
        note.source = nextSource
        note.sourceBase = { hash, syncedAt: now }
        note.updatedAt = now
        updated++
      }
      summary.items.push({ itemKey: ref.key, noteId: note ? note.id : notes[notes.length - 1].id, added, changed, removed })
    }
    if (created || updated) {
      if (typeof store.backupSync === 'function') store.backupSync(pid, 'annotations', before)
      store.saveNotes(pid, notes)
      store.touchProject(pid)
      if (typeof store.appendSyncLog === 'function') store.appendSyncLog(pid, { kind: 'annotations-sync', created, updated, unchanged, at: now })
    }
    Object.assign(summary, { created, updated, unchanged })
  })
  return summary
}

/** 清理来源已删除的批注条目（只删条目，整篇笔记保留）。 */
export async function cleanupDeletedAnnotations(store, project, noteId) {
  const pid = project.id
  return store.withProject(pid, async () => {
    const notes = store.getNotes(pid) || []
    const note = notes.find(n => n.id === noteId && isAnnotationNote(n))
    if (!note) throw new HttpError(404, '批注笔记不存在')
    const entries = annotationEntriesOf(note)
    const kept = entries.filter(e => e.state !== 'sourceDeleted')
    if (kept.length === entries.length) return { removed: 0, note }
    if (typeof store.backupSync === 'function') store.backupSync(pid, 'annotations', JSON.parse(JSON.stringify(notes)))
    const sorted = sortAnnotationEntries(kept)
    const now = new Date().toISOString()
    note.annotations = sorted
    note.content = deriveAnnotationContent({ title: note.title, entries: sorted, syncedAt: now })
    note.sourceBase = { hash: annotationEntriesHash(sorted), syncedAt: now }
    note.updatedAt = now
    store.saveNotes(pid, notes)
    store.touchProject(pid)
    return { removed: entries.length - kept.length, note }
  })
}

/** 用户打开批注笔记后清掉「新增」标记。 */
export async function markAnnotationsSeen(store, project, noteId) {
  const pid = project.id
  return store.withProject(pid, async () => {
    const notes = store.getNotes(pid) || []
    const note = notes.find(n => n.id === noteId && isAnnotationNote(n))
    if (!note) throw new HttpError(404, '批注笔记不存在')
    let changed = false
    for (const e of annotationEntriesOf(note)) if (e.isNew) { delete e.isNew; changed = true }
    if (changed) { store.saveNotes(pid, notes); store.touchProject(pid) }
    return { cleared: changed, note }
  })
}

/**
 * 项目打开时的幂等迁移：旧逐条 zotero-annotation 笔记 →
 *   未改未合并：折叠进批注笔记（legacyNoteId 保留血缘），旧记录进回收站备份；
 *   改过 / 同页合并过：转普通笔记（kind:'note'），source 移到 originalSource 保留血缘；
 *   已提炼的笔记（kind:'note'）不动。
 * 调用方需已持有该项目写锁（store.withProject）。
 */
export function migrateAnnotationNotes(store, project, opts = {}) {
  if (!project || !project.id) return { changed: false, folded: 0, converted: 0 }
  const mark = Number(project.notesMigration && project.notesMigration.annotations) || 0
  if (mark >= ANNOTATION_MIGRATION_VERSION) return { changed: false, folded: 0, converted: 0 }
  const legacy = (store.getNotes(project.id) || []).filter(isLegacyAnnotationNote)
  if (!legacy.length) return { changed: false, folded: 0, converted: 0 }
  return foldLegacyAnnotations(store, project, opts)
}

/** 折叠当前项目里所有旧逐条批注笔记（供迁移与旧导入入口收尾复用；写前备份、幂等）。 */
export function foldLegacyAnnotations(store, project, opts = {}) {
  const pid = project.id
  const notes = store.getNotes(pid) || []
  const legacy = notes.filter(isLegacyAnnotationNote)
  if (!legacy.length) return { changed: false, folded: 0, converted: 0 }
  const now = new Date().toISOString()
  if (typeof store.backupSync === 'function') store.backupSync(pid, 'pre-annotations-migration', JSON.parse(JSON.stringify(notes)))
  const refByKey = new Map((store.getRefs(pid) || []).map(r => [r.key, r]))
  const next = notes.filter(n => !isLegacyAnnotationNote(n))
  const dropped = []
  const groups = new Map()
  let converted = 0
  const demote = n => {
    n.originalSource = { ...(n.source || {}), detachedAt: now, reason: 'annotations-migrated' }
    n.detachedAt = now
    n.source = null
    delete n.sourceBase; delete n.edited; delete n.editedAt; delete n.sourceTags; delete n.hiddenSourceTags
    n.kind = 'note'
    if (!n.fromAnnotationId) n.fromAnnotationId = (n.originalSource && n.originalSource.annotationId) || n.id
    if (!n.processedAt) n.processedAt = n.updatedAt || now
    converted++
  }
  for (const n of legacy) {
    const src = n.source || {}
    if (isMergedNote(n) || isNoteLocallyDirty(n) || !src.itemKey) { demote(n); next.push(n); continue }
    const list = groups.get(src.itemKey) || []
    list.push(entryFromLegacyNote(n))
    groups.set(src.itemKey, list)
    dropped.push(n)
  }
  for (const [itemKey, entries] of groups) {
    const ref = refByKey.get(itemKey) || { key: itemKey }
    const existing = annotationNoteForItem(next, itemKey)
    const merged = existing ? [...annotationEntriesOf(existing), ...entries] : entries
    const built = buildAnnotationNote(merged, { ...refTitles(ref), existing, now })
    if (existing) Object.assign(existing, built, { id: existing.id, createdAt: existing.createdAt || built.createdAt })
    else next.push(built)
  }
  for (const n of dropped) {
    try {
      if (opts.trash && typeof opts.trash.backupNote === 'function') opts.trash.backupNote(pid, n)
      else if (typeof store.backupNote === 'function') store.backupNote(pid, n)
    } catch {}
  }
  store.saveNotes(pid, next)
  project.notesMigration = { ...(project.notesMigration || {}), annotations: ANNOTATION_MIGRATION_VERSION, at: now, folded: dropped.length, converted }
  store.saveProject(project)
  if (typeof store.appendSyncLog === 'function') store.appendSyncLog(pid, { kind: 'annotations-migration', folded: dropped.length, converted, at: now })
  return { changed: true, folded: dropped.length, converted }
}

/** 项目统计用：批注总条数（新旧两种存储都算）与笔记数（不含批注）。 */
export function annotationCounts(notes) {
  let annotationCount = 0, annotationNoteCount = 0, noteCount = 0
  for (const n of Array.isArray(notes) ? notes : []) {
    if (!n) continue
    if (n.kind === LEGACY_ANNOTATION_KIND) annotationCount++
    else if (n.kind === ANNOTATION_NOTE_KIND) { annotationNoteCount++; annotationCount += annotationEntriesOf(n).length }
    else noteCount++
  }
  return { annotationCount, annotationNoteCount, noteCount }
}

/** 旧逐条批注被折叠后，章节 noteIds 等仍可能留着旧笔记 id：补一组别名笔记（id=legacyNoteId），让提示词与检查按旧 id 仍能取到所属批注笔记。 */
export function notesWithLegacyAliases(notes) {
  const out = []
  for (const n of Array.isArray(notes) ? notes : []) {
    if (!n) continue
    out.push(n)
    if (n.kind === ANNOTATION_NOTE_KIND) for (const e of annotationEntriesOf(n)) { const id = str(e.legacyNoteId); if (id && id !== n.id) out.push({ ...n, id }) }
  }
  return out
}
