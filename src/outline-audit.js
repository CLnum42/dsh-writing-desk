import { HttpError } from './http.js'
import { flattenOutline, scopeNoteIds, scopeFileIds } from './outline.js'
import { OUTLINE_AUDIT_KIND_LABELS, buildOutlineAuditPrompt, parseOutlineAuditSuggestion } from './prompts.js'
import { runAiText } from './ai-run.js'
import { annotationCounts, notesWithLegacyAliases } from './note-annotations.js'

/** ② 检查大纲与材料（只读）：确定性空材料检查 + 模型语义检查，结果由客户端预览，不写回任何数据。 */
export async function runOutlineAudit({ store, ctx, project, id, body, getAppAiPrefs }) {
  const chapters = store.getOutline(id)
  const flat = flattenOutline(chapters)
  if (!flat.length) throw new HttpError(400, '还没有提纲可以检查')
  const notes = store.getNotes(id)
  const files = store.getFiles(id)
  const notesForAudit = notesWithLegacyAliases(notes)
  const knownNoteIds = new Set(notesForAudit.map(n => n.id))
  const knownFileIds = new Set(files.map(f => f.id))
  const counts = annotationCounts(notes)
  const deterministic = []
  for (const { node } of flat) {
    const nids = scopeNoteIds(chapters, node.id, 'down').filter(nid => knownNoteIds.has(nid))
    const fids = scopeFileIds(chapters, node.id, 'down').filter(fid => knownFileIds.has(fid))
    if (!nids.length && !fids.length) {
      deterministic.push({
        kind: 'empty-material',
        label: OUTLINE_AUDIT_KIND_LABELS['empty-material'],
        chapterId: node.id,
        chapterTitle: node.title || '',
        problem: '这一节连同下级还没有挂接任何笔记或资料',
        suggestion: '把相关笔记拖到这一节，或用笔记详情里的「✦ 建议挂到…」补充材料',
      })
    }
  }
  const built = buildOutlineAuditPrompt({ project, chapters, notes: notesForAudit })
  const raw = await runAiText({ ctx, project, system: built.system, prompt: built.prompt, body, getAppAiPrefs })
  const semantic = parseOutlineAuditSuggestion(raw, { chapters, notes: notesForAudit })
  const seen = new Set()
  const issues = [...deterministic, ...semantic].filter(i => {
    const k = `${i.kind}|${i.chapterId}|${i.noteId || ''}|${i.relatedChapterId || ''}|${i.problem || ''}`
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
  return {
    projectId: id,
    checkedAt: new Date().toISOString(),
    model: String((body && body.model) || ''),
    issues,
    context: {
      chapters: flat.length,
      notes: counts.noteCount + counts.annotationNoteCount,
      authorNotes: counts.noteCount,
      annotations: counts.annotationCount,
      promptChars: built.prompt.length,
    },
  }
}