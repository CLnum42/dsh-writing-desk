import { runPlanRewrite, applyPlanRewrite, runPlanDraft, applyPlanDraft } from '../plan-ai.js'
import { runPlanOrganize, applyPlanOrganize } from '../plan-ai-organize.js'

export function createPlanAiHandlers(shared) {
  const { ctx, store, mustProject, mustWritableProject, getAppAiPrefs } = shared
  return {
    async planAiRewrite(id, cid, body) {
      const project = mustWritableProject(id)
      return runPlanRewrite({ store, ctx, project, id, cid, body, getAppAiPrefs })
    },
    async planAiRewriteApply(id, cid, body) {
      mustWritableProject(id)
      return applyPlanRewrite({ store, id, cid, body })
    },
    async planAiDraft(id, cid, body) {
      const project = mustWritableProject(id)
      return runPlanDraft({ store, ctx, project, id, cid, body, getAppAiPrefs })
    },
    async planAiDraftApply(id, cid, body) {
      mustWritableProject(id)
      return applyPlanDraft({ store, id, cid, body })
    },
    async planAiOrganize(id, cid, body) {
      const project = mustWritableProject(id)
      return runPlanOrganize({ store, ctx, project, id, cid, body, getAppAiPrefs })
    },
    async planAiOrganizeApply(id, cid, body) {
      mustWritableProject(id)
      return applyPlanOrganize({ store, id, cid, body })
    },
  }
}
