/**
 * 项目主题（扁平标签层）。
 *
 *   project.topics = [{ id, name }]   项目级主题清单，扁平、可增删改名
 *   note.topics    = [topicId]        一条笔记可属多个主题
 *
 * 主题只回答「这条笔记写到哪去」，层级留给大纲（主题 → 章节）。删除主题时只从笔记上剥离 id，不删笔记。
 * 旧数据没有这两个字段时一律按空处理，不迁移、不报错。
 */
import { randomBytes } from 'node:crypto'

export const TOPIC_ID_RE = /^tp_[0-9a-f]{8,32}$/i
export const TOPIC_NAME_MAX = 40
export const TOPIC_LIST_MAX = 60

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
