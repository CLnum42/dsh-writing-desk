/**
 * 旧主题层的一次性迁移：把笔记上的主题名落成普通标签（幂等）。
 *
 * 第 17 章把主题层并入大纲后，`project.topics` / `note.topics` 不再被界面读写。为了不丢用户
 * 已经打过的分类，这里在打开项目时把「主题名」追加到 `note.tags`（标签是笔记自带的、无结构的属性）。
 *
 * · 只追加标签，不删任何旧字段：`project.topics` / `note.topics` / `topicOrder` / `topicRank`
 *   原样留在盘上，既是备份，也让这段迁移可以重复执行而不出错。
 * · 幂等：已经加过同名标签的笔记不会被再改一次；没有主题的项目直接返回 0。
 */

/** 项目里已有的主题（过滤掉坏数据）。 */
export function legacyTopics(project) {
  const list = project && Array.isArray(project.topics) ? project.topics : []
  return list.filter(t => t && typeof t.id === 'string' && typeof t.name === 'string' && t.name.trim())
}

/**
 * 就地改 notes（调用方负责落盘）。返回被改动的笔记数。
 * 主题 id 在项目清单里找不到的（悬空 id）直接跳过，不报错。
 */
export function migrateTopicsToTags(notes, project) {
  const nameOf = new Map(legacyTopics(project).map(t => [t.id, t.name.trim()]))
  if (!nameOf.size) return 0
  let changed = 0
  for (const n of Array.isArray(notes) ? notes : []) {
    const ids = Array.isArray(n && n.topics) ? n.topics : []
    if (!ids.length) continue
    const tags = Array.isArray(n.tags) ? n.tags : []
    const add = []
    for (const id of ids) {
      const name = nameOf.get(id)
      if (name && !tags.includes(name) && !add.includes(name)) add.push(name)
    }
    if (!add.length) continue
    n.tags = [...tags, ...add]
    changed++
  }
  return changed
}

/** 打开项目时调用：需要改就落盘，返回改动的笔记数。 */
export function migrateLegacyTopics(store, project) {
  if (!project || !legacyTopics(project).length) return 0
  const notes = store.getNotes(project.id)
  const changed = migrateTopicsToTags(notes, project)
  if (changed) store.saveNotes(project.id, notes)
  return changed
}
