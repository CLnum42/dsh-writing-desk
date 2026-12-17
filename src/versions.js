import { createHash } from 'node:crypto'
import { genId } from './store.js'
import { flattenOutline, countWords, totalWords, cloneOutline } from './outline.js'
import { str } from './util.js'

/** 自动快照（AI 生成 / 修订 / 全文生成 / 恢复前的备份）每个项目最多保留的个数；手动快照不裁剪。 */
export const AUTO_SNAPSHOT_KEEP = 20

const AUTO_REASONS = new Set(['before-generate', 'before-revise', 'before-restore', 'before-full-generate'])

export const isAutoSnapshot = v => AUTO_REASONS.has(v && v.reason)

/** 内容指纹：覆盖章节树本身（结构、标题、草稿、关联材料），用来判断「和最新快照比有没有变」。 */
function contentHash(chapters) {
  return createHash('sha256').update(JSON.stringify(chapters)).digest('hex')
}

export function createSnapshot(store, id, { label, reason } = {}) {
  const chapters = store.getOutline(id)
  const index = store.getVersionIndex(id)
  const hash = contentHash(chapters)
  const newest = index[0]
  // 自动快照：内容与最新快照完全一致时不重复落盘（原来每次 AI 生成、修订、恢复前都全量克隆一遍全书大纲，
  // 内容没变也新增一条）。手动快照是用户明确要求的，内容没变也照建。
  if (isAutoSnapshot({ reason }) && newest && newest.contentHash === hash) {
    return { ...newest, skipped: true }
  }
  const flat = flattenOutline(chapters)
  const entry = {
    id: genId('v'),
    label: str(label).trim() || defaultVersionLabel(reason),
    reason: reason || 'manual',
    createdAt: new Date().toISOString(),
    wordCount: totalWords(chapters),
    chapterCount: flat.length,
    writtenCount: flat.filter(x => countWords(x.node.draft) > 0).length,
    contentHash: hash,
  }
  store.saveVersionSnapshot(id, { ...entry, chapters: cloneOutline(chapters) })
  store.saveVersionIndex(id, pruneAutoSnapshots(store, id, [entry, ...index]))
  return entry
}

/** 自动快照只留最近 AUTO_SNAPSHOT_KEEP 个，更早的连同快照文件一起删；手动快照不动。 */
function pruneAutoSnapshots(store, id, index) {
  let auto = 0
  const keep = []
  for (const v of index) {
    if (isAutoSnapshot(v)) {
      auto++
      if (auto > AUTO_SNAPSHOT_KEEP) {
        store.deleteVersionSnapshot(id, v.id)
        continue
      }
    }
    keep.push(v)
  }
  return keep
}

export function defaultVersionLabel(reason) {
  switch (reason) {
    case 'before-generate':
      return '应用 AI 生成前（自动）'
    case 'before-revise':
      return '应用 AI 修订前（自动）'
    case 'before-restore':
      return '恢复前自动备份'
    case 'before-full-generate':
      return '全文生成前（自动）'
    default:
      return '手动快照'
  }
}
