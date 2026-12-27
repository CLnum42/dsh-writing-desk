import { HttpError } from './http.js'
import { str } from './util.js'
import { findChapter, countWords, scopeNoteIds, scopeFileIds, effectiveRequirement } from './outline.js'
import { buildAuditPrompt, parseAuditSuggestion, buildPlanPrompt, parsePlanText } from './prompts.js'
import { runAiText } from './ai-run.js'
import { expandCitationKeys } from './shared/citations-format.js'

/* ── AI 检查（本节审稿，只读；不写回任何数据） ── */
export async function runChapterAudit({ store, ctx, project, id, cid, body, getAppAiPrefs }) {
  const chapters = store.getOutline(id)
  const found = findChapter(chapters, cid)
  if (!found) throw new HttpError(404, '章节不存在')
  const draft = String(found.node.draft || '')
  if (!draft.trim()) throw new HttpError(400, '这一节还没有正文可以检查')
  const eff = effectiveRequirement(chapters, cid)
  const byId = new Map(store.getNotes(id).map(n => [n.id, n]))
  const scopedNotes = scopeNoteIds(chapters, cid, 'down').map(nid => byId.get(nid)).filter(Boolean)
  const built = buildAuditPrompt({
    project,
    chapter: found.node,
    requirement: eff.requirement || '',
    targetWords: found.node.targetWords || 0,
    draft,
    notes: scopedNotes,
  })
  const text = await runAiText({ ctx, project, system: built.system, prompt: built.prompt, body, getAppAiPrefs })
  const issues = parseAuditSuggestion(text, draft)
  return {
    chapterId: cid,
    chapterTitle: found.node.title || '',
    issues,
    wordCount: countWords(draft),
    targetWords: Number(found.node.targetWords) || 0,
    checkedAt: new Date().toISOString(),
    model: String((body && body.model) || ''),
    context: {
      draftChars: draft.length,
      notesCount: scopedNotes.length,
      promptChars: built.prompt.length,
    },
  }
}

/* ── ② AI 规划：根据本节及下级材料生成规划稿（只读返回，不落盘） ── */
export async function runChapterPlan({ store, ctx, project, id, cid, body, getAppAiPrefs }) {
  const chapters = store.getOutline(id)
  const found = findChapter(chapters, cid)
  if (!found) throw new HttpError(404, '章节不存在')
  const refs = store.getEffectiveRefs(id)
  const notes = store.getNotes(id)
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
  const built = buildPlanPrompt({
    project,
    chapters,
    chapterId: cid,
    notes,
    files,
    allowedRefs,
    instruction: str(body && body.instruction),
  })
  const raw = await runAiText({ ctx, project, system: built.system, prompt: built.prompt, body, getAppAiPrefs })
  const text = parsePlanText(raw)
  return {
    chapterId: cid,
    chapterTitle: found.node.title || '',
    text,
    wordCount: countWords(text),
    generatedAt: new Date().toISOString(),
    model: String((body && body.model) || ''),
    context: {
      ...built.stats,
      refsRestricted: assigned.length > 0,
      refsPoolTotal: refs.filter(r => r && r.status !== 'missing').length,
      promptChars: built.prompt.length,
    },
  }
}