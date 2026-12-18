/**
 * 整理视图（卡片墙）的「AI 相关性排序」（设计稿 §17.5：列 = 大纲章节）。
 *
 * 对挂在某一章材料里的笔记，让模型按「这一章的标题 / 写作要求 / 计划条目 + 全书大纲」排相关性顺序，
 * 并给每条一句理由。只做排序与解释：不改章节关联、不改笔记内容、不删笔记；
 * 结果写进 project.noteOrder[章节 id]（用户仍可拖动调整），理由写进 project.noteRank[章节 id].reasons
 * （卡片上显示，可被下一次排序覆盖或撤销）。
 */
import { HttpError } from './http.js'
import { streamText } from './llm.js'
import { buildRankPrompt, parseRankSuggestion } from './prompts.js'
import { flattenOutline, findChapter } from './outline.js'
import { UNCLASSIFIED_KEY } from './note-order.js'

/** 一条笔记落在哪一列：大纲顺序里第一个把它挂进材料的章节；没有就是「未归类」。与客户端一致。 */
export function boardColumnKeyOf(noteId, chapters) {
  for (const { node } of flattenOutline(chapters || [])) {
    if ((node.noteIds || []).includes(noteId)) return node.id
  }
  return UNCLASSIFIED_KEY
}

/** 某一列（章节）当前的全部笔记（按项目里的笔记顺序）。 */
export function columnNotesOf(notes, chapters, column) {
  return (notes || []).filter(n => boardColumnKeyOf(n.id, chapters) === column)
}

export async function rankChapterNotes({ ctx, store, project, body = {} }) {
  const chapterId = String(body.chapterId || '')
  const chapters = store.getOutline(project.id)
  const hit = findChapter(chapters, chapterId)
  if (!hit) {
    throw new HttpError(400, chapterId === UNCLASSIFIED_KEY
      ? '未归类列不参与 AI 排序，先把笔记拖到某一章再排序'
      : '章节不存在')
  }
  const colNotes = columnNotesOf(store.getNotes(project.id), chapters, chapterId)
  if (colNotes.length < 2) throw new HttpError(400, '这一列至少要有 2 条笔记才能用 AI 排序')
  const { system, prompt } = buildRankPrompt({ project, chapters, chapter: hit.node, notes: colNotes })
  const text = await streamText(ctx, { provider: body.provider, model: body.model, system, prompt })
  const parsed = parseRankSuggestion(text, colNotes.length)
  return store.withProject(project.id, async () => {
    const fresh = store.getProject(project.id) || project
    const freshChapters = store.getOutline(project.id)
    if (!findChapter(freshChapters, chapterId)) throw new HttpError(409, '章节已被删除，无法写入排序结果')
    const colNow = columnNotesOf(store.getNotes(project.id), freshChapters, chapterId)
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
    const asObj = v => (v && typeof v === 'object' && !Array.isArray(v) ? v : {})
    fresh.noteOrder = { ...asObj(fresh.noteOrder), [chapterId]: ordered }
    fresh.noteRank = { ...asObj(fresh.noteRank), [chapterId]: { at, reasons } }
    fresh.updatedAt = at
    store.saveProject(fresh)
    return { chapterId, order: ordered, rank: fresh.noteRank[chapterId], project: fresh }
  })
}
