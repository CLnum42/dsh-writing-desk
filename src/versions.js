import { genId } from './store.js'
import { flattenOutline, countWords, totalWords, cloneOutline } from './outline.js'
import { str } from './util.js'

export function createSnapshot(store, id, { label, reason } = {}) {
  const chapters = store.getOutline(id)
  const flat = flattenOutline(chapters)
  const entry = {
    id: genId('v'),
    label: str(label).trim() || defaultVersionLabel(reason),
    reason: reason || 'manual',
    createdAt: new Date().toISOString(),
    wordCount: totalWords(chapters),
    chapterCount: flat.length,
    writtenCount: flat.filter(x => countWords(x.node.draft) > 0).length,
  }
  store.saveVersionSnapshot(id, { ...entry, chapters: cloneOutline(chapters) })
  const index = store.getVersionIndex(id)
  index.unshift(entry)
  store.saveVersionIndex(id, index)
  return entry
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

