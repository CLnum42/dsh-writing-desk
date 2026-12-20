/**
 * ② 大纲的笔记顺序与旧 AI 排序理由（旧卡片墙兼容模型）。**列 = 大纲章节**（+「未归类」兼容键）。
 *
 *   project.noteOrder = { [chapterId | 'none']: [noteId, ...] }
 *   project.noteRank  = { [chapterId]: { at, reasons: { [noteId]: '一句理由' } } }
 *
 * 第 17 章「主题层并入大纲」：主题层（project.topics / note.topics / project.topicOrder /
 * project.topicRank）不再读写，盘上的旧字段原样保留、不迁移、不报错；卡片墙的列改由大纲章节决定，
 * 顺序与理由按章节 id 存。旧数据没有这些字段时一律按空处理。
 */

/** 旧整理列里「未归类」列的键（笔记没挂到任何章节），仅作兼容；不是合法章节 id，不会和真实章节撞名。 */
export const UNCLASSIFIED_KEY = 'none'
export const NOTE_ORDER_COLUMNS_MAX = 120
export const NOTE_ORDER_ITEMS_MAX = 2000
export const NOTE_RANK_REASON_MAX = 160

/**
 * 每列的笔记顺序（② 大纲与旧整理列共用）：只保留项目里真实存在的章节与笔记，去重、限长；空列直接丢掉。
 * 顺序里没有的笔记由客户端按默认顺序补在后面，所以这里不做「必须覆盖全部笔记」的校验。
 */
export function sanitizeNoteOrder(raw, { chapterIds, noteIds }) {
  const knownChapters = new Set(Array.isArray(chapterIds) ? chapterIds : [])
  const knownNotes = new Set(Array.isArray(noteIds) ? noteIds : [])
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const out = {}
  let columns = 0
  for (const key of Object.keys(src)) {
    if (columns >= NOTE_ORDER_COLUMNS_MAX) break
    const col = String(key)
    if (col !== UNCLASSIFIED_KEY && !knownChapters.has(col)) continue
    const list = []
    const seen = new Set()
    for (const id of Array.isArray(src[col]) ? src[col] : []) {
      if (typeof id !== 'string' || !knownNotes.has(id) || seen.has(id)) continue
      seen.add(id)
      list.push(id)
      if (list.length >= NOTE_ORDER_ITEMS_MAX) break
    }
    if (!list.length) continue
    out[col] = list
    columns++
  }
  return out
}

/**
 * 旧「AI 相关性排序」的结果（每列一份，接口保留兼容）：
 *   project.noteRank = { [章节 id]: { at, reasons: { [noteId]: '一句理由' } } }
 * 「未归类」不参与 AI 排序；只保留真实存在的章节与笔记，理由限 160 字；没有理由的列直接丢掉。
 */
export function sanitizeNoteRank(raw, { chapterIds, noteIds }) {
  const knownChapters = new Set(Array.isArray(chapterIds) ? chapterIds : [])
  const knownNotes = new Set(Array.isArray(noteIds) ? noteIds : [])
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const out = {}
  for (const key of Object.keys(src)) {
    const col = String(key)
    if (col === UNCLASSIFIED_KEY || !knownChapters.has(col)) continue
    const v = src[col]
    if (!v || typeof v !== 'object' || Array.isArray(v)) continue
    const rr = v.reasons && typeof v.reasons === 'object' && !Array.isArray(v.reasons) ? v.reasons : {}
    const reasons = {}
    for (const id of Object.keys(rr)) {
      if (!knownNotes.has(id)) continue
      const text = String(rr[id] ?? '').replace(/\s+/g, ' ').trim().slice(0, NOTE_RANK_REASON_MAX)
      if (text) reasons[id] = text
    }
    if (!Object.keys(reasons).length) continue
    out[col] = { at: typeof v.at === 'string' ? v.at : '', reasons }
  }
  return out
}

/** 剪掉指向已删除章节 / 已移出笔记的 AI 排序结果。 */
export function pruneNoteRank(rank, { chapterIds, noteIds }) {
  if (!rank || typeof rank !== 'object' || Array.isArray(rank)) return {}
  return sanitizeNoteRank(rank, { chapterIds, noteIds })
}

/** 剪掉指向已删除章节的列顺序（笔记不动）。 */
export function pruneNoteOrder(order, { chapterIds }) {
  if (!order || typeof order !== 'object' || Array.isArray(order)) return {}
  const keep = new Set([...(Array.isArray(chapterIds) ? chapterIds : []), UNCLASSIFIED_KEY])
  const out = {}
  for (const key of Object.keys(order)) {
    if (keep.has(String(key))) out[key] = order[key]
  }
  return out
}
