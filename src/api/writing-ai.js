import { str } from '../util.js'
import { openSse } from '../sse.js'
import { runAiText } from '../ai-run.js'
import {
  resolveWritingTarget, checkActionForState, afterValueForState, structureDelta, citationDelta,
} from '../writing-ai-context.js'
import { prepareWritingAi } from '../writing-ai-prompts.js'
import { applyWritingAi } from '../writing-ai-apply.js'
import { markdownToRichDoc } from '../shared/rich-text.js'

function beforeAfterForPreview(state, mode, text) {
  if (state.kind === 'selection') {
    return { before: mode === 'replace_selection' ? state.selectionText : '', after: text, baseWords: mode === 'replace_selection' ? state.selectionText.replace(/\s+/g, '').length : 0 }
  }
  return { before: state.text, after: text, baseWords: String(state.text || '').replace(/\s+/g, '').length }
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
        const finalText = String(text || '').trim()
        const mode = built.defaultApplyMode
        const fa = beforeAfterForPreview(state, mode, finalText)
        // 按默认写回方式合成结果全文后再比引用与结构，避免「追加」时把原正文误报为丢失
        const isolatedNew = mode === 'new_note' || mode === 'new_chapter'
        const beforeFull = isolatedNew ? '' : state.text
        const afterFull = isolatedNew ? finalText : afterValueForState(state, finalText, mode)
        const beforeDoc = isolatedNew ? null : (state.kind === 'selection' ? null : (state.doc && typeof state.doc === 'object' ? state.doc : markdownToRichDoc(beforeFull)))
        const afterDoc = state.kind === 'selection' ? null : markdownToRichDoc(afterFull)
        const cDelta = citationDelta(beforeFull, afterFull, store.getEffectiveRefs(id))
        const sDelta = structureDelta(beforeFull, beforeDoc, afterFull, afterDoc)
        const warnings = []
        if (cDelta.lost.length) warnings.push({ code: 'CITATION_LOST', message: `会丢失引用：${cDelta.lost.join('、')}`, level: 'warn' })
        if (cDelta.unknown.length) warnings.push({ code: 'CITATION_UNKNOWN', message: `出现项目里没有的引用：${cDelta.unknown.join('、')}`, level: 'warn' })
        if (sDelta.removedTotal > 0) warnings.push({ code: 'STRUCTURE_LOST', message: `会丢失结构节点：${Object.keys(sDelta.removedTypes).join('、')}`, level: 'warn' })
        if (!finalText) warnings.push({ code: 'EMPTY_OUTPUT', message: '模型没有返回可用文字', level: 'error' })
        const afterWords = finalText.replace(/\s+/g, '').length
        sse.send({
          type: 'done', text: finalText, wordCount: afterWords, charCount: finalText.length,
          context: built.context, citationDelta: cDelta, structureDelta: sDelta,
          wordDelta: { before: fa.baseWords, after: afterWords, delta: afterWords - fa.baseWords },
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
