import { HttpError } from './http.js'
import { str } from './util.js'
import { findChapter, scopeFileIds } from './outline.js'
import { buildChapterPrompt } from './prompts.js'
import { expandCitationKeys } from './shared/citations-format.js'

/** 组装章节草稿生成所需的资料范围、文献范围与提示词。 */
export function prepareChapterGeneration(store, id, project, cid, body) {
  const chapters = store.getOutline(id)
  const found = findChapter(chapters, cid)
  if (!found) throw new HttpError(404, '章节不存在')
  const refs = store.getEffectiveRefs(id)
  const notes = store.getNotes(id)
  // 资料文本按汇总范围（自身 + 后代）取，提示词里的资料范围与这里一致（设计稿 §8.2）
  const wantedFileIds = new Set(scopeFileIds(chapters, cid, 'down'))
  const files = store.getFiles(id).map(f => {
    if (!wantedFileIds.has(f.id) || !f.hasText) return f
    try { return { ...f, text: store.getFileText(id, f.id) } } catch { return f }
  })
  const assigned = expandCitationKeys(found.node.refKeys)
  let allowedRefs = refs
  if (assigned.length) {
    const set = new Set(assigned)
    allowedRefs = refs.filter(r => set.has(r.key))
  }
  const mode = body.mode === 'continue' ? 'continue' : 'draft'
  // 批次 3 #6：起草卡可选字段（向后兼容：不传则与旧行为一致）
  const outline = str(body.outline).trim().slice(0, 1500)
  let lengthHint = 0
  if (String(body.lengthHint) === 'target') lengthHint = Number(found.node.targetWords) || 0
  else {
    const n = Math.round(Number(body.lengthHint))
    if (Number.isFinite(n) && n > 0) lengthHint = Math.max(100, Math.min(4000, n))
  }
  const built = buildChapterPrompt({
    project,
    chapters,
    chapterId: cid,
    notes,
    files,
    allowedRefs,
    instruction: str(body.instruction),
    mode,
    outline,
    lengthHint,
  })
  const stats = {
    ...built.stats,
    refsRestricted: assigned.length > 0,
    refsPoolTotal: refs.filter(r => r && r.status !== 'missing').length,
  }
  return { found, refs, mode, built, stats }
}
