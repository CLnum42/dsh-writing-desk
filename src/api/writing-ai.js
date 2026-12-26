import { str } from '../util.js'
import { countWords } from '../outline.js'
import { normalizeChineseQuotes } from '../shared/smart-quotes.js'
import { openSse } from '../sse.js'
import { runAiText } from '../ai-run.js'
import {
  resolveWritingTarget, afterValueForState, checkActionForState, writingAiPreviewDeltas,
} from '../writing-ai-context.js'
import { prepareWritingAi } from '../writing-ai-prompts.js'
import { applyWritingAi } from '../writing-ai-apply.js'

function previewBaseWords(state, mode) {
  if (state.kind === 'selection') return mode === 'replace_selection' ? countWords(state.selectionText) : 0
  return countWords(state.text)
}

export function createWritingAiHandlers(shared) {
  const { ctx, store, history, mustWritableProject, getAppAiPrefs } = shared
  return {
    async writingAiPreview(req, res, id, body) {
      const project = mustWritableProject(id)
      const b = body && typeof body === 'object' ? body : {}
      const { state } = resolveWritingTarget(store, id, b.target)
      checkActionForState(b.actionId, state, b.requirement, b.customInstruction)
      const built = prepareWritingAi({
        store, project, id, state, actionId: b.actionId,
        requirement: b.requirement, customInstruction: b.customInstruction, options: b.options || {},
      })
      const sse = openSse(req, res)
      const clientTaskId = str(b.clientTaskId).slice(0, 80) || ''
      sse.send({
        type: 'start', clientTaskId, actionId: b.actionId, targetFingerprint: state.fingerprint,
        model: str(b.model), context: built.context, applyOptions: built.applyOptions,
        defaultApplyMode: built.defaultApplyMode, outputKind: built.outputKind,
        targetSummary: { kind: state.kind, sourceKind: state.sourceKind || state.kind, targetId: state.targetId, title: state.title },
      })
      try {
        const text = await runAiText({
          ctx, project, system: built.system, prompt: built.prompt, body: b, getAppAiPrefs,
          signal: sse.signal, onDelta: delta => sse.send({ type: 'delta', text: delta }),
        })
        const finalText = normalizeChineseQuotes(String(text || '').trim())
        const mode = built.defaultApplyMode
        const baseWords = previewBaseWords(state, mode)
        const { citationDelta: cDelta, structureDelta: sDelta } = writingAiPreviewDeltas(state, finalText, mode, store.getEffectiveRefs(id))
        const warnings = []
        if (cDelta.lost.length) warnings.push({ code: 'CITATION_LOST', message: `会丢失引用：${cDelta.lost.join('、')}`, level: 'warn' })
        if (cDelta.unknown.length) warnings.push({ code: 'CITATION_UNKNOWN', message: `出现项目里没有的引用：${cDelta.unknown.join('、')}`, level: 'warn' })
        if (sDelta.removedTotal > 0) warnings.push({ code: 'STRUCTURE_LOST', message: `会丢失结构节点：${Object.keys(sDelta.removedTypes).join('、')}`, level: 'warn' })
        if (!finalText) warnings.push({ code: 'EMPTY_OUTPUT', message: '模型没有返回可用文字', level: 'error' })
        // 续写默认追加：afterWords 要按写回后的完整文本算（与 apply 返回的 wordCount 同口径），
        // 不能只算本次生成片段，否则会出现「641 → 541（-100）」这种反向字数。
        const afterWords = state.kind === 'selection'
          ? countWords(finalText)
          : countWords(afterValueForState(state, finalText, mode))
        sse.send({
          type: 'done', text: finalText, wordCount: afterWords, charCount: finalText.length,
          context: built.context, citationDelta: cDelta, structureDelta: sDelta,
          wordDelta: { before: baseWords, after: afterWords, delta: afterWords - baseWords },
          warnings, truncated: false,
        })
      } catch (error) {
        if (sse.signal.aborted) sse.send({ type: 'aborted' })
        else sse.send({ type: 'error', message: error && error.message ? error.message : String(error) })
      }
      sse.close()
    },

    async writingAiApply(id, body) {
      return store.withProject(id, async () => {
        mustWritableProject(id)
        return applyWritingAi({ store, history, id, body: body || {} })
      })
    },
  }
}
