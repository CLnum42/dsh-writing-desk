/* AI 写作预览草稿的无模型校验：按当前 text / applyMode 重算字数、引用与结构差量，不调用模型、不写项目。
 * preview done 事件与 /writing-ai/validate 共用 writingAiDraftResult，保证口径一致。 */
import { HttpError } from './http.js'
import { str } from './util.js'
import { countWords } from './outline.js'
import { WRITING_AI_APPLY_LABELS, writingAiAction } from './shared/writing-ai-actions.js'
import {
  resolveWritingTarget, checkActionForState, writingAiPreviewDeltas, afterValueForState, writingAiBaseWords,
} from './writing-ai-context.js'
import { allowedModesFor } from './writing-ai-apply.js'

const LIMIT = 160000

function writingAiDraftWarnings(citationDelta, structureDelta, text, opts = {}) {
  const warnings = []
  if (citationDelta.lost.length) warnings.push({ code: 'CITATION_LOST', message: `会丢失引用：${citationDelta.lost.join('、')}`, level: 'warn' })
  if (citationDelta.unknown.length) warnings.push({ code: 'CITATION_UNKNOWN', message: `出现项目里没有的引用：${citationDelta.unknown.join('、')}`, level: 'warn' })
  if (structureDelta.removedTotal > 0) warnings.push({ code: 'STRUCTURE_LOST', message: `会丢失结构节点：${Object.keys(structureDelta.removedTypes).join('、')}`, level: 'warn' })
  if (!String(text || '').trim()) warnings.push({ code: 'EMPTY_OUTPUT', message: opts.emptyMessage || '模型没有返回可用文字', level: 'error' })
  return warnings
}

/** 与 preview done 事件、validate 接口、apply 最终校验同口径的草稿结果。 */
export function writingAiDraftResult(state, text, mode, refs, opts = {}) {
  const finalText = String(text == null ? '' : text)
  const empty = !finalText.trim()
  const { citationDelta, structureDelta } = writingAiPreviewDeltas(state, finalText, mode, refs)
  const warnings = writingAiDraftWarnings(citationDelta, structureDelta, finalText, opts)
  const baseWords = writingAiBaseWords(state, mode)
  const afterWords = state.kind === 'selection'
    ? countWords(finalText)
    : countWords(afterValueForState(state, finalText, mode))
  return {
    wordCount: afterWords,
    charCount: finalText.length,
    wordDelta: { before: baseWords, after: afterWords, delta: afterWords - baseWords },
    citationDelta,
    structureDelta,
    warnings,
    empty,
  }
}

/** 无模型、无写入的草稿校验；目标与写回方式校验与 apply 保持一致。 */
export function validateWritingAi({ store, id, body }) {
  const b = body && typeof body === 'object' ? body : {}
  const action = writingAiAction(b.actionId)
  if (!action) throw new HttpError(400, '未知的 AI 写作动作')
  const text = str(b.text)
  if (text.length > LIMIT) throw new HttpError(400, '待写入文字过长')
  const applyMode = str(b.applyMode)
  if (!WRITING_AI_APPLY_LABELS[applyMode]) throw new HttpError(400, '不支持的写回方式')
  const { state } = resolveWritingTarget(store, id, b.target)
  checkActionForState(b.actionId, state, b.requirement, b.customInstruction)
  if (applyMode === 'new_chapter') throw new HttpError(400, '请先在左栏新建章节，再让 AI 在新章节里起草')
  const allowed = allowedModesFor(state, action)
  if (!allowed.includes(applyMode)) throw new HttpError(400, '当前目标不允许这种写回方式')
  if (state.kind === 'selection' && action.target !== 'selection') throw new HttpError(400, '选区目标只能使用选区动作')
  if (state.kind !== 'selection' && action.target === 'selection') throw new HttpError(400, '选区动作只能用于选中的文字')
  return writingAiDraftResult(state, text, applyMode, store.getEffectiveRefs(id), { emptyMessage: '草稿为空，不能应用' })
}