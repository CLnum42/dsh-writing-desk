/**
 * 整理视图（卡片墙）的「AI 相关性排序」（设计稿 §15.12 P1e）。
 *
 * 对某一列（主题）里的笔记，让模型按「主题 + 项目大纲」排相关性顺序并给每条一句理由。
 * 只做排序与解释：不改主题、不改笔记内容、不删笔记；结果写进 project.topicOrder[列]（用户仍可拖动调整），
 * 理由写进 project.topicRank[列].reasons（卡片上显示，可被下一次排序覆盖或撤销）。
 */
import { HttpError } from './http.js'
import { streamText } from './llm.js'
import { buildRankPrompt, parseRankSuggestion } from './prompts.js'
import { projectTopics } from './topics.js'

/** 一条笔记在卡片墙里落在哪一列：第一个（仍然存在的）主题；没有就是「未归类」。与服务端 / 客户端一致。 */
export function boardColumnKeyOf(note, topicIds) {
  const ids = Array.isArray(note && note.topics) ? note.topics : []
  const known = new Set(topicIds || [])
  for (const id of ids) if (known.has(id)) return id
  return 'none'
}

/** 某一列（主题）当前的全部笔记（按现有项目顺序）。 */
export function columnNotesOf(notes, topicIds, column) {
  return (notes || []).filter(n => boardColumnKeyOf(n, topicIds) === column)
}

export async function rankTopicNotes({ ctx, store, project, body = {} }) {
  const column = String(body.column || '')
  const topics = projectTopics(project)
  const topic = topics.find(t => t.id === column)
  if (!topic) {
    throw new HttpError(400, column === 'none' ? '未归类列没有主题，先把笔记拖到某个主题列再排序' : '主题不存在')
  }
  const topicIds = topics.map(t => t.id)
  const colNotes = columnNotesOf(store.getNotes(project.id), topicIds, column)
  if (colNotes.length < 2) throw new HttpError(400, '这一列至少要有 2 条笔记才能用 AI 排序')
  const chapters = store.getOutline(project.id)
  const { system, prompt } = buildRankPrompt({ project, chapters, topic, notes: colNotes })
  const text = await streamText(ctx, { provider: body.provider, model: body.model, system, prompt })
  const parsed = parseRankSuggestion(text, colNotes.length)
  return store.withProject(project.id, async () => {
    const fresh = store.getProject(project.id) || project
    const freshTopics = projectTopics(fresh)
    const freshIds = freshTopics.map(t => t.id)
    if (!freshIds.includes(column)) throw new HttpError(409, '主题已被删除，无法写入排序结果')
    const notesNow = store.getNotes(project.id)
    const colNow = columnNotesOf(notesNow, freshIds, column)
    if (colNow.length < 2) throw new HttpError(409, '这一列的笔记已经变了，请重新排序')
    const nowIds = new Set(colNow.map(n => n.id))
    const ordered = []
    const reasons = {}
    for (const r of parsed) {
      const oldNote = colNotes[r.i - 1]
      if (!oldNote || !nowIds.has(oldNote.id) || ordered.includes(oldNote.id)) continue
      ordered.push(oldNote.id)
      if (r.reason) reasons[oldNote.id] = r.reason
    }
    // 排序期间新拖进这一列的笔记：接在末尾，不丢
    for (const n of colNow) if (!ordered.includes(n.id)) ordered.push(n.id)
    const at = new Date().toISOString()
    fresh.topicOrder = { ...(fresh.topicOrder && typeof fresh.topicOrder === 'object' && !Array.isArray(fresh.topicOrder) ? fresh.topicOrder : {}), [column]: ordered }
    fresh.topicRank = { ...(fresh.topicRank && typeof fresh.topicRank === 'object' && !Array.isArray(fresh.topicRank) ? fresh.topicRank : {}), [column]: { at, reasons } }
    fresh.updatedAt = at
    store.saveProject(fresh)
    return { column, order: ordered, rank: fresh.topicRank[column], project: fresh }
  })
}
