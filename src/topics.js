/**
 * 项目主题（扁平标签层）。
 *
 *   project.topics      = [{ id, name }]            项目级主题清单，扁平、可增删改名
 *   note.topics         = [topicId]                 一条笔记可属多个主题
 *   project.topicOrder  = { [列键]: [noteId, ...] } 整理视图（卡片墙）里每列的笔记顺序
 *
 * 主题只回答「这条笔记写到哪去」，层级留给大纲（主题 → 章节）。删除主题时只从笔记上剥离 id，不删笔记。
 * 旧数据没有这些字段时一律按空处理，不迁移、不报错。
 */
import { randomBytes } from 'node:crypto'

export const TOPIC_ID_RE = /^tp_[0-9a-f]{8,32}$/i
export const TOPIC_NAME_MAX = 40
export const TOPIC_LIST_MAX = 60

/** 整理视图里「未归类」列的键。不是合法主题 id，不会和真实主题撞名。 */
export const UNCLASSIFIED_KEY = 'none'
export const TOPIC_ORDER_COLUMNS_MAX = 80
export const TOPIC_ORDER_ITEMS_MAX = 2000

export function genTopicId() {
  return `tp_${randomBytes(6).toString('hex')}`
}

/** 项目里已有的主题（过滤掉坏数据）。 */
export function projectTopics(project) {
  const list = project && Array.isArray(project.topics) ? project.topics : []
  return list.filter(t => t && typeof t.id === 'string' && typeof t.name === 'string')
}

/** 规范化主题列表：合法 id 原样保留（否则新生成），名字压空白、限长、去重，空名丢弃。 */
export function sanitizeTopicList(list) {
  const out = []
  const seenIds = new Set()
  const seenNames = new Set()
  for (const raw of Array.isArray(list) ? list : []) {
    if (!raw || typeof raw !== 'object') continue
    const name = String(raw.name ?? '').replace(/\s+/g, ' ').trim().slice(0, TOPIC_NAME_MAX)
    if (!name || seenNames.has(name)) continue
    let id = typeof raw.id === 'string' && TOPIC_ID_RE.test(raw.id) ? raw.id : ''
    // 同一个 id 出现两次：id 是身份，后来的那条直接丢弃（不偷偷换个新 id 变成第二个主题）。
    if (id && seenIds.has(id)) continue
    if (!id) {
      id = genTopicId()
      while (seenIds.has(id)) id = genTopicId()
    }
    seenIds.add(id)
    seenNames.add(name)
    out.push({ id, name })
    if (out.length >= TOPIC_LIST_MAX) break
  }
  return out
}

/** 把请求里的主题 id 过滤成项目里真实存在的（未知 id 直接丢弃，不报错）。 */
export function validTopicIds(project, ids) {
  const known = new Set(projectTopics(project).map(t => t.id))
  const out = []
  for (const id of Array.isArray(ids) ? ids : []) {
    if (typeof id === 'string' && known.has(id) && !out.includes(id)) out.push(id)
  }
  return out
}

/** 一条笔记上的主题 id（没有字段时为空数组）。 */
export function noteTopics(note) {
  return Array.isArray(note && note.topics) ? note.topics.filter(t => typeof t === 'string') : []
}

/**
 * 主题被删掉后，把笔记上失效的 id 剥掉。返回被改动的笔记数。
 * 从没有过 topics 字段的笔记不会被补一个空数组，保持旧数据原样。
 */
export function stripUnknownTopics(notes, validIds) {
  let changed = 0
  for (const n of Array.isArray(notes) ? notes : []) {
    const cur = noteTopics(n)
    if (!cur.length) continue
    const next = cur.filter(id => validIds.has(id))
    if (next.length !== cur.length) {
      n.topics = next
      changed++
    }
  }
  return changed
}

/**
 * 整理视图里每列的笔记顺序：project.topicOrder = { [topicId | 'none']: [noteId, ...] }。
 * 只保留项目里真实存在的主题与笔记，去重、限长；空列直接丢掉。
 * 顺序里没有的笔记由客户端按默认顺序补在后面，所以这里不做「必须覆盖全部笔记」的校验。
 */
export function sanitizeTopicOrder(raw, { topicIds, noteIds }) {
  const knownTopics = new Set(Array.isArray(topicIds) ? topicIds : [])
  const knownNotes = new Set(Array.isArray(noteIds) ? noteIds : [])
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const out = {}
  let columns = 0
  for (const key of Object.keys(src)) {
    if (columns >= TOPIC_ORDER_COLUMNS_MAX) break
    const col = String(key)
    if (col !== UNCLASSIFIED_KEY && !knownTopics.has(col)) continue
    const list = []
    const seen = new Set()
    for (const id of Array.isArray(src[col]) ? src[col] : []) {
      if (typeof id !== 'string' || !knownNotes.has(id) || seen.has(id)) continue
      seen.add(id)
      list.push(id)
      if (list.length >= TOPIC_ORDER_ITEMS_MAX) break
    }
    if (!list.length) continue
    out[col] = list
    columns++
  }
  return out
}

/** 主题清单被替换后，剪掉 topicOrder 里已经不存在的主题列（笔记列不动）。 */
export function pruneTopicOrder(order, validTopicIds) {
  if (!order || typeof order !== 'object' || Array.isArray(order)) return {}
  const keep = new Set([...(validTopicIds || []), UNCLASSIFIED_KEY])
  const out = {}
  for (const key of Object.keys(order)) {
    if (keep.has(String(key))) out[key] = order[key]
  }
  return out
}

/**
 * 整理视图里「AI 相关性排序」的结果（每列一份）：
 *   project.topicRank = { [主题 id]: { at, reasons: { [noteId]: '一句理由' } } }
 * 「未归类」不参与 AI 排序；只保留真实存在的主题与笔记，理由限 160 字；没有理由的列直接丢掉。
 */
export const TOPIC_RANK_REASON_MAX = 160

export function sanitizeTopicRank(raw, { topicIds, noteIds }) {
  const knownTopics = new Set(Array.isArray(topicIds) ? topicIds : [])
  const knownNotes = new Set(Array.isArray(noteIds) ? noteIds : [])
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const out = {}
  for (const key of Object.keys(src)) {
    const col = String(key)
    if (col === UNCLASSIFIED_KEY || !knownTopics.has(col)) continue
    const v = src[col]
    if (!v || typeof v !== 'object' || Array.isArray(v)) continue
    const rr = v.reasons && typeof v.reasons === 'object' && !Array.isArray(v.reasons) ? v.reasons : {}
    const reasons = {}
    for (const id of Object.keys(rr)) {
      if (!knownNotes.has(id)) continue
      const text = String(rr[id] ?? '').replace(/\s+/g, ' ').trim().slice(0, TOPIC_RANK_REASON_MAX)
      if (text) reasons[id] = text
    }
    if (!Object.keys(reasons).length) continue
    out[col] = { at: typeof v.at === 'string' ? v.at : '', reasons }
  }
  return out
}

/** 剪掉指向已删除主题 / 已移出笔记的 AI 排序结果。 */
export function pruneTopicRank(rank, { topicIds, noteIds }) {
  if (!rank || typeof rank !== 'object' || Array.isArray(rank)) return {}
  return sanitizeTopicRank(rank, { topicIds, noteIds })
}
