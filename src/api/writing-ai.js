import { str } from '../util.js'
import { normalizeChineseQuotes } from '../shared/smart-quotes.js'
import { openSse } from '../sse.js'
import { runAiText } from '../ai-run.js'
import { resolveWritingTarget, checkActionForState } from '../writing-ai-context.js'
import { prepareWritingAi } from '../writing-ai-prompts.js'
import { applyWritingAi } from '../writing-ai-apply.js'
import { writingAiDraftResult, validateWritingAi } from '../writing-ai-validate.js'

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
        const draft = writingAiDraftResult(state, finalText, mode, store.getEffectiveRefs(id))
        sse.send({
          type: 'done', text: finalText, ...draft,
          context: built.context, truncated: false,
        })
      } catch (error) {
        if (sse.signal.aborted) sse.send({ type: 'aborted' })
        else sse.send({ type: 'error', message: error && error.message ? error.message : String(error) })
      }
      sse.close()
    },

    async writingAiApply(id, body) {
      return store.withProject(id, () => {
        mustWritableProject(id)
        return applyWritingAi({ store, history, id, body: body || {} })
      })
    },

    async writingAiValidate(id, body) {
      mustWritableProject(id)
      return validateWritingAi({ store, id, body: body || {} })
    },
  }
}
