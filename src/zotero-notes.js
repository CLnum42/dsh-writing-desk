import { createHash } from 'node:crypto'
import { genId } from './store.js'
import { str } from './util.js'
import { zoteroHtmlToText, tidyExtractedText } from './zotero-html.js'
import { annotationIdsOf, isMergedNote, buildMergedFields, memberSnapshotsOf } from './note-merge.js'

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
 * 批注的「引文原文」。1.10+ 经 _normalizeAnnotation 后 content=评论、text=高亮原文；
 * 旧 1.9 形状 content=评论、text=原文；未规整的 1.10 原始形状 content=原文。
 * 因此文字批注先取 text，再退回 content；图片 / 手写 / 笔记不走引文（笔记正文由 annotationContent 取）。
 */
function annotationQuote(annotation) {
  const type = String(annotation?.type || '').toLowerCase()
  if (type === 'note' || type === 'image' || type === 'ink') return ''
  return str(annotation?.text).trim() || str(annotation?.content).trim()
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
  const isNote = draft?.kind === 'zotero-note' || String(draft?.source?.annotationType || '').toLowerCase() === 'note'
  const content = isNote ? annotationContent(fresh) : annotationQuote(fresh)
  if (!content) return null
  if (content.length <= String(draft.content || '').trim().length) return null
  return content
}

export function annotationToNote(item, annotation, index) {
  const type = String((annotation && annotation.type) || '').toLowerCase()
  const visual = type === 'image' || type === 'ink'
  const isNote = type === 'note'
  const quote = annotationQuote(annotation)
  const comment = str(annotation.comment).trim()
  // 文字批注的引文与评论分开存：draft.content 供旧笔记展示 / 截断检查，source.quote 给批注笔记条目做引文；
  // 图片 / 手写 / 仅有评论的批注仍保留条目，才能点开定位到原 PDF 页面。
  const content = isNote ? annotationContent(annotation) : (quote || comment)
  if (!content && !visual) return null
  const page = annotation.page ?? annotation.pageLabel ?? null
  const titleBase = item.shortTitle || item.title || item.key
  const kind = isNote ? 'zotero-note' : 'zotero-annotation'
  const parentKey = str(annotation.parentKey || annotation.parentItem)
  const label = isNote ? '笔记' : visual ? (type === 'image' ? '图片批注' : '手写批注') : '批注'
  return {
    id: null,
    title: `${titleBase}${page ? ` · p.${page}` : ''} · ${label}`,
    content,
    truncated: looksTruncated(content),
    kind,
    tags: Array.isArray(annotation.tags) ? annotation.tags.filter(t => typeof t === 'string') : [],
    source: {
      kind,
      itemKey: item.key,
      attachmentKey: parentKey && parentKey !== item.key ? parentKey : '',
      annotationId: annotation.id || annotation.itemKey || `${item.key}-${index}`,
      annotationType: type,
      page,
      color: annotation.color || '',
      ...(isNote ? {} : { quote, comment }),
      sortKey: str(annotation.sortIndex).trim(),
    },
  }
}

export const isZoteroSource = n => !!(n && n.source && (n.source.kind === 'zotero-annotation' || n.source.kind === 'zotero-note'))
export const sourceKeyOf = draft => `${draft.source.itemKey}::${draft.source.annotationId}`

/** 只保留真正的 Zotero 子笔记草稿（type === 'note'）：笔记导入 / 再同步 / 候选池都不收高亮批注。 */
export function noteDraftsOnly(drafts) {
  return (Array.isArray(drafts) ? drafts : []).filter(d => d && d.kind === 'zotero-note')
}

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
      if (!a) continue
      const draft = annotationToNote(item, a, idx++)
      if (!draft) continue
      if (looksCut(draft.content)) {
        const full = await refetchAnnotation(zotero, draft, z.libraryID)
        if (full) {
          draft.content = full
          if (draft.kind !== 'zotero-note' && draft.source) draft.source.quote = full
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
        if (draft.kind !== 'zotero-note' && draft.source) draft.source.quote = draft.content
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
export function mergeNoteTags(existing, draftTags) {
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
export function applyDraftToExisting(existing, draft, now) {
  const prevSrc = existing.source || {}
  const nextSrc = draft.source || {}
  const src = existing.source || {}
  const sourceChanged = src.attachmentKey !== nextSrc.attachmentKey || src.annotationType !== nextSrc.annotationType
  const colorChanged = (src.color || '') !== (nextSrc.color || '')
  const pageChanged = (src.page ?? null) !== (nextSrc.page ?? null)
  const merged = mergeNoteTags(existing, draft.tags)
  const tagsChanged = JSON.stringify(existing.tags || []) !== JSON.stringify(merged.tags)
  const contentChanged = existing.content !== draft.content
  if (contentChanged || existing.title !== draft.title || tagsChanged || sourceChanged || colorChanged || pageChanged || existing.truncated !== draft.truncated) {
    existing.content = draft.content
    existing.title = draft.title
    existing.tags = merged.tags
    existing.sourceTags = merged.sourceTags
    existing.kind = draft.kind
    existing.truncated = draft.truncated
    existing.source = { ...prevSrc, ...nextSrc }
    existing.sourceBase = baseOfDraft(draft, now)
    if (contentChanged && existing.doc) { // 富文本缓存已过期，清掉后由客户端按新正文重建
      delete existing.doc
      delete existing.docVersion
    }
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
