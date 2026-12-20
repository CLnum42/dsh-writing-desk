/**
 * 旧整理视图的「AI 相关性排序」（接口保留兼容；2026-12-20 起 ② 大纲中栏为统一规划稿编辑器，已无 AI 排序 UI 入口）。
 *
 * 对挂在某一章材料里的笔记，让模型按「这一章的标题 / 写作要求 / 计划条目 + 全书大纲」排相关性顺序，
 * 并给每条一句理由。只做排序与解释：不改章节关联、不改笔记内容、不删笔记；
 * 结果写进 project.noteOrder[章节 id]（用户仍可拖动调整），理由写进 project.noteRank[章节 id].reasons
 * （卡片上显示，可被下一次排序覆盖或撤销）。
 *
 * 一条笔记可以同时挂在多章：这里取「这一章挂着的全部笔记」（与客户端中栏一致），
 * 而不是大纲顺序里第一个挂它的章节。
 */
import { HttpError } from './http.js'
import { streamText } from './llm.js'
import { buildRankPrompt, parseRankSuggestion } from './prompts.js'
import { findChapter } from './outline.js'
import { UNCLASSIFIED_KEY } from './note-order.js'

/** 某一章当前挂着的全部笔记（按项目里的笔记顺序）。章节不存在时返回空。 */
export function columnNotesOf(notes, chapters, column) {
  const hit = findChapter(chapters, column)
  if (!hit) return []
  const ids = new Set(hit.node.noteIds || [])
  return (notes || []).filter(n => ids.has(n.id))
}

export async function rankChapterNotes({ ctx, store, project, body = {} }) {
  const chapterId = String(body.chapterId || '')
  const chapters = store.getOutline(project.id)
  const hit = findChapter(chapters, chapterId)
  if (!hit) {
    throw new HttpError(400, chapterId === UNCLASSIFIED_KEY
      ? '未归类不参与 AI 排序，先把笔记挂到某一章再排序'
      : '章节不存在')
  }
  const colNotes = columnNotesOf(store.getNotes(project.id), chapters, chapterId)
  if (colNotes.length < 2) throw new HttpError(400, '这一章至少要挂 2 条笔记才能用 AI 排序')
  const { system, prompt } = buildRankPrompt({ project, chapters, chapter: hit.node, notes: colNotes })
  const text = await streamText(ctx, { provider: body.provider, model: body.model, system, prompt })
  const parsed = parseRankSuggestion(text, colNotes.length)
  return store.withProject(project.id, async () => {
    const fresh = store.getProject(project.id) || project
    const freshChapters = store.getOutline(project.id)
    if (!findChapter(freshChapters, chapterId)) throw new HttpError(409, '章节已被删除，无法写入排序结果')
    const colNow = columnNotesOf(store.getNotes(project.id), freshChapters, chapterId)
    if (colNow.length < 2) throw new HttpError(409, '这一章的笔记已经变了，请重新排序')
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
