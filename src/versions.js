import { createHash } from 'node:crypto'
import { genId } from './store.js'
import { flattenOutline, countWords, totalWords, cloneOutline, draftFingerprint, commentFingerprint } from './outline.js'
import { str } from './util.js'
import { frozenRefsOf } from './ref-freeze.js'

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

/** 是否与最近一次正式提交的内容一致（只比较提交实际记录的内容：节点顺序、标题、草稿指纹）。 */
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
  }
  return true
}

export function createSnapshot(store, id, { label, reason } = {}) {
  const chapters = store.getOutline(id)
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
    chapterMeta[n.id] = { h: draftFingerprint(draft), t: String(n.title || ''), w: countWords(draft), c: commentFingerprint(n.comments) }
  }
  const parent = index.find(v => v && !isAutoSnapshot(v) && v.chapterMeta && typeof v.chapterMeta === 'object')
  const entry = {
    id: genId('v'),
    label: str(label).trim() || defaultVersionLabel(reason, now),
    reason: reason || 'manual',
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
    case 'commit': {
      const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date()
      const p = n => String(n).padStart(2, '0')
      return `未命名提交 ${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
    }
    default:
      return '手动快照'
  }
}
