/* 提示词构建按领域拆分为独立模块；本文件仅聚合公开导出，调用方继续从 prompts.js 引入。 */
export { briefRef, buildChapterPrompt, buildRevisePrompt, applyAiPrefs } from './prompts-core.js'
export {
  AUDIT_CATEGORY_LABELS, buildAuditPrompt, parseAuditSuggestion,
  buildRankPrompt, parseRankSuggestion, buildInsightPrompt, parseInsightSuggestion,
} from './prompts-analysis.js'
export {
  buildPlanPrompt, parsePlanText,
  OUTLINE_AUDIT_KIND_LABELS, buildOutlineAuditPrompt, parseOutlineAuditSuggestion,
  MANUSCRIPT_CATEGORY_LABELS, buildManuscriptLocalPrompt, buildManuscriptCrossPrompt, parseManuscriptIssues,
} from './prompts-planning.js'
export {
  buildNoteLinkPrompt, parseNoteLinkSuggestions,
  buildKeypointsPrompt, parseNoteKeypoints,
  buildClassifyPrompt, parseClassifySuggestions,
  buildReadingSummaryPrompt, parseReadingSummary,
  buildProjectMetaPrompt, parseProjectMetaResult,
} from './prompts-notes.js'
