import { createHash } from 'node:crypto'
import { genId } from './store.js'
import { flattenOutline, countWords, totalWords, cloneOutline, normalizeOutline, draftFingerprint, commentFingerprint, findChapter, makeChapter } from './outline.js'
import { str } from './util.js'
import { frozenRefsOf } from './ref-freeze.js'
import { HttpError } from './http.js'
import { markdownToRichDoc } from './shared/rich-text.js'
import { vdiffRestoreParagraph } from './shared/version-diff.js'
import { planEntryFromNode, planEntryEqual } from './shared/plan-version.js'

/** 自动快照（AI 生成 / 修订 / 全文生成 / 恢复前的备份）每个项目最多保留的个数；手动快照不裁剪。 */
export const AUTO_SNAPSHOT_KEEP = 20

const AUTO_REASONS = new Set(['before-generate', 'before-generate-empty', 'before-revise', 'before-restore', 'before-full-generate', 'before-import', 'before-plan', 'before-links', 'before-replace'])

export const isAutoSnapshot = v => AUTO_REASONS.has(v && v.reason)

/** 内容指纹：覆盖章节树本身（结构、标题、草稿、关联材料），用来判断「和最新快照比有没有变」。 */
function contentHash(chapters) {
  return createHash('sha256').update(JSON.stringify(chapters)).digest('hex')
}

/** 正式提交快照的判定（与客户端 isCommitVersion 一致）：reason 明确为 commit，且带章节提交元数据。 */
export function isCommitSnapshot(v) {
  return !!v && v.reason === 'commit' && !!v.chapterMeta && typeof v.chapterMeta === 'object'
}

function docFingerprintOf(node) {
  const doc = node && node.doc && typeof node.doc === 'object' ? node.doc : null
  return doc ? createHash('sha256').update(JSON.stringify(doc)).digest('hex').slice(0, 16) : ''
}

/** 是否与最近一次正式提交的内容一致（只比较提交实际记录的内容：节点顺序、标题、草稿指纹；新快照另比 doc 指纹）。 */
function sameAsLatestCommit(chapters, latestCommit) {
  if (!latestCommit) return false
  const flat = flattenOutline(chapters)
  const meta = latestCommit.chapterMeta || {}
  const order = Array.isArray(latestCommit.chapterOrder) ? latestCommit.chapterOrder : Object.keys(meta)
  if (order.length !== flat.length) return false
  for (let i = 0; i < flat.length; i++) {
    const node = flat[i].node
    const cm = meta[node.id]
    if (!cm || order[i] !== node.id) return false
    const draft = typeof node.draft === 'string' ? node.draft : ''
    if (String(cm.t || '') !== String(node.title || '') || cm.h !== draftFingerprint(draft)) return false
    if ((cm.c || '') !== commentFingerprint(node.comments)) return false
    // 旧提交没有 d 字段：保持旧口径跳过 doc 比较；新提交用 d 兜住「Markdown 相同但富文本节点不同」
    if (Object.prototype.hasOwnProperty.call(cm, 'd') && String(cm.d || '') !== docFingerprintOf(node)) return false
  }
  return true
}

/** 快照章节树：把各章富文本 doc 一并读入（getOutline 的水合节点只带 hasDoc，不带 doc）。 */
function chaptersWithDocs(store, id) {
  const chapters = cloneOutline(store.getOutline(id))
  const readDoc = typeof store.readChapterDoc === 'function' ? store.readChapterDoc.bind(store) : null
  const walk = nodes => {
    for (const n of Array.isArray(nodes) ? nodes : []) {
      if (n && typeof n === 'object' && typeof n.id === 'string') {
        const doc = readDoc ? readDoc(id, n.id) : (n.doc && typeof n.doc === 'object' ? n.doc : null)
        if (doc && typeof doc === 'object') n.doc = doc
        else delete n.doc
      }
      if (n && Array.isArray(n.children)) walk(n.children)
    }
  }
  walk(chapters)
  return chapters
}

/**
 * 从版本快照恢复出可交给 store.saveOutline 的章节树：
 * - 快照自带富文本 doc 时直接保留（避免降级成 Markdown 后把 chapters/<id>.json 移进回收站）；
 * - 旧快照没有 doc、但当前章节本身是富文本时，按恢复后的 Markdown 重建 doc，保持富文本形态。
 */
export function restoreChaptersFromSnapshot(store, id, snap) {
  const currentById = new Map(flattenOutline(store.getOutline(id)).map(x => [x.node.id, x.node]))
  const chapters = normalizeOutline(snap && snap.chapters)
  const readDoc = typeof store.readChapterDoc === 'function' ? store.readChapterDoc.bind(store) : null
  const walk = nodes => (Array.isArray(nodes) ? nodes : []).map(n => {
    if (n && !n.doc) {
      const cur = currentById.get(n.id)
      if (cur && (cur.hasDoc === true || (readDoc && readDoc(id, n.id)))) {
        try { n.doc = markdownToRichDoc(n.draft || '') } catch { /* 保留无 doc 的纯文本形态 */ }
      }
    }
    if (n && Array.isArray(n.children)) n.children = walk(n.children)
    return n
  })
  return walk(chapters)
}

export function createSnapshot(store, id, { label, reason, note } = {}) {
  const chapters = chaptersWithDocs(store, id)
  const index = store.getVersionIndex(id)
  const hash = contentHash(chapters)
  const newest = index[0]
  // 自动快照：内容与最新快照完全一致时不重复落盘（原来每次 AI 生成、修订、恢复前都全量克隆一遍全书大纲，
  // 内容没变也新增一条）。手动快照照建；正式提交则与最近一次提交比较，没改内容时返回 unchanged，不落重复版本。
  if (isAutoSnapshot({ reason }) && newest && newest.contentHash === hash) {
    return { ...newest, skipped: true }
  }
  if (reason === 'commit') {
    const latestCommit = index.find(isCommitSnapshot)
    if (latestCommit && sameAsLatestCommit(chapters, latestCommit)) {
      return { ...latestCommit, skipped: true, unchanged: true }
    }
  }
  const now = new Date()
  const flat = flattenOutline(chapters)
  // 章节级提交元数据：客户端据此在 O(1) 内判断每章「已提交 / 有修改」，并生成提交变更摘要。
  const chapterMeta = {}
  for (const x of flat) {
    const n = x.node
    const draft = typeof n.draft === 'string' ? n.draft : ''
    chapterMeta[n.id] = { h: draftFingerprint(draft), t: String(n.title || ''), w: countWords(draft), c: commentFingerprint(n.comments), ...(n.doc ? { d: docFingerprintOf(n) } : {}) }
  }
  const parent = index.find(v => v && !isAutoSnapshot(v) && v.chapterMeta && typeof v.chapterMeta === 'object')
  const entry = {
    id: genId('v'),
    label: str(label).trim() || defaultVersionLabel(reason, now),
    reason: reason || 'manual',
    ...(str(note).trim() ? { note: str(note).trim().slice(0, 500) } : {}),
    createdAt: now.toISOString(),
    wordCount: totalWords(chapters),
    chapterCount: flat.length,
    writtenCount: flat.filter(x => countWords(x.node.draft) > 0).length,
    contentHash: hash,
    chapterMeta,
    chapterOrder: flat.map(x => x.node.id),
    ...(parent ? { parentId: parent.id } : {}),
  }
  // 冻结当时的引用文献表：历史提交的参考文献不随之后 Zotero 元数据变化而变（按版本导出时使用这份快照）
  // 冻结「有效文献表」：包含本地元数据修正，历史版本的参考文献不会因修正或 Zotero 后续改动而变
  const refs = frozenRefsOf(store.getEffectiveRefs(id))
  store.saveVersionSnapshot(id, { ...entry, refs, chapters: cloneOutline(chapters) })
  store.saveVersionIndex(id, pruneAutoSnapshots(store, id, [entry, ...index]))
  return entry
}

/** 自动快照只留最近 AUTO_SNAPSHOT_KEEP 个，更早的连同快照文件一起删；手动快照不动。 */
function pruneAutoSnapshots(store, id, index) {
  let auto = 0
  let removedAny = false
  const keep = []
  for (const v of index) {
    if (isAutoSnapshot(v)) {
      auto++
      if (auto > AUTO_SNAPSHOT_KEEP) {
        if (store.deleteVersionSnapshot(id, v.id)) removedAny = true
        continue
      }
    }
    keep.push(v)
  }
  // 被裁掉的快照引用过的正文 blob 已无人引用：顺手回收，避免 versionBlobs/ 只增不减
  if (removedAny && typeof store.gcVersionBlobs === 'function') {
    try { store.gcVersionBlobs(id) } catch { /* 回收失败不影响快照裁剪 */ }
  }
  return keep
}

export function defaultVersionLabel(reason, date = new Date()) {
  switch (reason) {
    case 'before-generate':
      return '应用 AI 生成前（自动）'
    case 'before-generate-empty':
      return '应用 AI 初稿前（空章，自动）'
    case 'before-revise':
      return '应用 AI 修订前（自动）'
    case 'before-restore':
      return '恢复前自动备份'
    case 'before-full-generate':
      return '全文生成前（自动）'
    case 'before-plan':
      return '应用 AI 规划前（自动）'
    case 'before-links':
      return '应用 AI 挂接建议前（自动）'
    case 'before-import':
      return '导入外部修改前（自动）'
    case 'before-replace':
      return '全书替换前（自动）'
    case 'before-conflict-overwrite':
      return '冲突覆盖前（自动）'
    case 'commit': {
      const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date()
      const p = n => String(n).padStart(2, '0')
      return `未命名提交 ${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
    }
    default:
      return '手动快照'
  }
}

/** 只修改版本展示元信息（名称 / 备注，可清空备注），同时更新索引与快照文件，不改正文 blob。 */
export function updateVersionMeta(store, id, vid, patch = {}) {
  const index = store.getVersionIndex(id)
  const i = index.findIndex(v => v && v.id === vid)
  if (i < 0) return null
  const next = { ...index[i] }
  if (patch && Object.prototype.hasOwnProperty.call(patch, 'label')) {
    const label = str(patch.label).trim().slice(0, 80)
    if (!label) throw new HttpError(400, '版本名称不能为空')
    next.label = label
  }
  if (patch && Object.prototype.hasOwnProperty.call(patch, 'note')) {
    const note = str(patch.note).trim().slice(0, 500)
    if (note) next.note = note
    else delete next.note
  }
  index[i] = next
  store.saveVersionIndex(id, index)
  if (typeof store.updateVersionSnapshotMeta === 'function') {
    store.updateVersionSnapshotMeta(id, vid, { label: next.label, note: next.note || '' })
  }
  return { version: next, versions: index }
}

const CHAPTER_RESTORE_KEYS = ['title', 'requirement', 'gist', 'plan', 'planDoc', 'targetWords', 'draft', 'doc', 'comments', 'noteIds', 'noteGaps', 'fileIds', 'refKeys', 'storyboard']

function chapterRestoreShape(node) {
  const out = {}
  for (const key of CHAPTER_RESTORE_KEYS) {
    const v = node && node[key]
    if (v === undefined || v === null || v === '') continue
    out[key] = v
  }
  return out
}

/** 写回后的内容指纹：用于撤销 / 局部恢复前确认目标内容自那次写入后没有被继续编辑。 */
export function chapterRestoreFingerprint(store, id, chapterId, scope = 'chapter') {
  const hit = findChapter(store.getOutline(id), chapterId)
  if (!hit) return ''
  if (scope === 'plan') {
    const n = hit.node
    const planState = { plan: String(n.plan || ''), planDoc: n.planDoc && typeof n.planDoc === 'object' ? n.planDoc : null, gist: String(n.gist || ''), noteIds: Array.isArray(n.noteIds) ? n.noteIds : [] }
    return createHash('sha256').update(JSON.stringify(planState)).digest('hex')
  }
  const shape = chapterRestoreShape(hit.node)
  const doc = store.readChapterDoc(id, chapterId)
  if (doc) shape.doc = doc
  return createHash('sha256').update(JSON.stringify(shape)).digest('hex')
}

function replaceChapterNode(nodes, chapterId, nextNode) {
  return (Array.isArray(nodes) ? nodes : []).map(n => {
    if (!n || typeof n !== 'object') return n
    if (n.id === chapterId) return nextNode
    if (Array.isArray(n.children) && n.children.length) return { ...n, children: replaceChapterNode(n.children, chapterId, nextNode) }
    return n
  })
}

/**
 * 局部恢复：从某个历史版本（默认 vid，也可 fromVersionId 指定另一版本）恢复一章或其中一段到当前内容。
 * - 只替换目标章节 / 目标段落，其他章节保持当前内容不动；
 * - 写入前检测当前章节草稿指纹（expectedDraftHash），已被改动时 409 VERSION_RESTORE_CONFLICT，不静默覆盖；
 * - 写入前自动保存 before-restore 快照，可用 beforeVersionId 整书回滚。
 */
export function restoreVersionPart(store, id, vid, opts = {}) {
  const chapterId = String((opts && opts.chapterId) || '')
  if (!chapterId || !/^[\w-]+$/.test(chapterId)) throw new HttpError(400, '无效的章节 ID')
  const scope = opts.scope === 'paragraph' ? 'paragraph' : (opts.scope === 'plan' ? 'plan' : 'chapter')
  const sourceId = String((opts && opts.fromVersionId) || vid)
  if (!/^[\w-]+$/.test(sourceId)) throw new HttpError(400, '无效的版本 ID')
  const snap = store.getVersionSnapshot(id, sourceId)
  if (!snap) throw new HttpError(404, '版本不存在')
  const srcHit = findChapter(snap.chapters || [], chapterId)
  if (!srcHit) throw new HttpError(404, '该版本中没有这个章节')
  const chapters = store.getOutline(id)
  const curHit = findChapter(chapters, chapterId)
  if (!curHit) {
    const err = new HttpError(409, '当前提纲中已没有这个章节，无法局部恢复')
    err.code = 'VERSION_RESTORE_CHAPTER_MISSING'
    throw err
  }
  const curNode = curHit.node
  if (opts && opts.expectedRestoreHash !== undefined && opts.expectedRestoreHash !== null) {
    if (String(opts.expectedRestoreHash) !== chapterRestoreFingerprint(store, id, chapterId, scope)) {
      const err = new HttpError(409, '当前内容在写入后已被修改，请重新确认后再恢复')
      err.code = 'VERSION_RESTORE_CONFLICT'
      throw err
    }
  }
  if (opts && opts.expectedDraftHash !== undefined && opts.expectedDraftHash !== null) {
    if (String(opts.expectedDraftHash) !== draftFingerprint(curNode.draft || '')) {
      const err = new HttpError(409, '当前章节内容已被改动，请重新载入版本对比后再恢复')
      err.code = 'VERSION_RESTORE_CONFLICT'
      throw err
    }
  }
  const project = store.getProject(id)
  const baseResult = {
    chapters,
    versions: store.getVersionIndex(id),
    revision: Number(project && project.outlineRevision) || 0,
    restoredChapterId: chapterId,
  }
  if (scope === 'plan') {
    const pick = ['plan', 'planDoc', 'gist', 'noteIds', 'noteGaps']
    const merged = { ...curNode, children: curNode.children }
    for (const key of pick) {
      if (srcHit.node[key] === undefined) delete merged[key]
      else merged[key] = srcHit.node[key]
    }
    const nextNode = makeChapter(merged)
    const curDoc = store.readChapterDoc(id, chapterId)
    if (curDoc) nextNode.doc = curDoc
    else if (curNode.hasDoc === true) {
      try { nextNode.doc = markdownToRichDoc(curNode.draft || '') } catch { delete nextNode.doc }
    }
    if (JSON.stringify(chapterRestoreShape(curNode)) === JSON.stringify(chapterRestoreShape(nextNode))) {
      return { ...baseResult, unchanged: true, scope, action: 'same' }
    }
    const before = createSnapshot(store, id, { reason: 'before-restore' })
    store.saveOutline(id, replaceChapterNode(chapters, chapterId, nextNode))
    project.outlineRevision = (Number(project.outlineRevision) || 0) + 1
    if (!planEntryEqual(planEntryFromNode(curNode), planEntryFromNode(nextNode))) project.planRevision = (Number(project.planRevision) || 0) + 1
    store.saveProject(project)
    const nextChapters = store.getOutline(id)
    return {
      chapters: nextChapters,
      versions: store.getVersionIndex(id),
      wordCount: totalWords(nextChapters),
      revision: project.outlineRevision,
      restoredChapterId: chapterId,
      scope,
      action: 'replace',
      beforeVersionId: before.id,
      unchanged: false,
    }
  }
  if (scope === 'paragraph') {
    const pidx = Number(opts.paragraphIndex)
    if (!Number.isInteger(pidx) || pidx < 0) throw new HttpError(400, '无效的段落序号')
    const res = vdiffRestoreParagraph(curNode.draft || '', srcHit.node.draft || '', pidx)
    if (!res || res.missing) throw new HttpError(400, '该版本中没有这个段落')
    if (!res.changed) return { ...baseResult, unchanged: true, scope, action: 'same', paragraphIndex: pidx }
    const before = createSnapshot(store, id, { reason: 'before-restore' })
    // getOutline 返回的是水合后的节点（只带 hasDoc 标记，不挂 doc），有富文本文档时要继续按 doc 写回，
    // 否则走 { draft } 分支会触发 saveChapterContent 把章节 JSON 移进回收站。
    const hasDoc = !!(curNode.hasDoc === true || store.readChapterDoc(id, chapterId))
    let saved = null
    if (hasDoc) {
      try {
        const nextDoc = markdownToRichDoc(res.draft)
        saved = store.saveChapterContent(id, chapterId, { doc: nextDoc })
      } catch { saved = null }
    }
    if (!saved) saved = store.saveChapterContent(id, chapterId, { draft: res.draft })
    if (!saved) throw new HttpError(404, '章节不存在')
    project.outlineRevision = (Number(project.outlineRevision) || 0) + 1
    store.saveProject(project)
    const nextChapters = store.getOutline(id)
    return {
      chapters: nextChapters,
      versions: store.getVersionIndex(id),
      wordCount: totalWords(nextChapters),
      revision: project.outlineRevision,
      restoredChapterId: chapterId,
      scope,
      action: res.action,
      paragraphIndex: pidx,
      beforeVersionId: before.id,
      unchanged: false,
    }
  }
  const nextNode = makeChapter({ ...srcHit.node, id: curNode.id, children: curNode.children })
  if (JSON.stringify(chapterRestoreShape(curNode)) === JSON.stringify(chapterRestoreShape(nextNode))) {
    return { ...baseResult, unchanged: true, scope, action: 'same' }
  }
  // 整章恢复同样保留富文本形态：新快照已带回当时的 doc 时原样保留；旧快照没有 doc 但当前章节有富文本时，
  // 才把恢复后的 Markdown 转回 doc 再交给 saveOutline 写回（不能覆盖快照自带的 doc）。
  if (!nextNode.doc && (curNode.hasDoc === true || store.readChapterDoc(id, chapterId))) {
    try { nextNode.doc = markdownToRichDoc(nextNode.draft || '') } catch { delete nextNode.doc }
  }
  const before = createSnapshot(store, id, { reason: 'before-restore' })
  store.saveOutline(id, replaceChapterNode(chapters, chapterId, nextNode))
  project.outlineRevision = (Number(project.outlineRevision) || 0) + 1
  if (!planEntryEqual(planEntryFromNode(curNode), planEntryFromNode(nextNode))) project.planRevision = (Number(project.planRevision) || 0) + 1
  store.saveProject(project)
  const nextChapters = store.getOutline(id)
  return {
    chapters: nextChapters,
    versions: store.getVersionIndex(id),
    wordCount: totalWords(nextChapters),
    revision: project.outlineRevision,
    restoredChapterId: chapterId,
    scope,
    action: 'replace',
    beforeVersionId: before.id,
    unchanged: false,
  }
}
