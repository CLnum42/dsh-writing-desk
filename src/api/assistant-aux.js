import { HttpError } from '../http.js'
import { streamText } from '../llm.js'
import { applyAiPrefs } from '../prompts.js'
import { normalizeAiThreads } from '../ai-threads.js'
import { normalizeAiTasks, AI_TASKS_SCHEMA, AI_TASK_LABELS } from '../ai-tasks.js'
import * as AssistantMemory from '../assistant-memory.js'
import * as AssistantP3 from '../assistant-p3.js'
import { searchWeb } from '../assistant-web.js'
import { workspaceHttpError } from './assistant-common.js'

/** 助手附属能力：记忆、外部检索、审稿回应、旧线程读取与 AI 任务记录。 */
export function createAssistantAuxHandlers(shared) {
  const { ctx, store, mustProject, mustWritableProject, getAppAiPrefs } = shared
  return {
    async getAssistantMemory(id) {
      mustProject(id)
      return { memory: AssistantMemory.normalizeAssistantMemory(store.getAssistantMemory(id)) }
    },

    async addAssistantMemory(id, body) {
      mustWritableProject(id)
      return store.withProject(id, async () => {
        const doc = AssistantMemory.normalizeAssistantMemory(store.getAssistantMemory(id))
        let result
        try { result = AssistantMemory.addAssistantMemory(doc, body || {}) } catch (error) {
          if (error && error.code && error.status) throw workspaceHttpError(error.code, error.message, error.status)
          throw error
        }
        store.saveAssistantMemory(id, result.memory)
        return result
      })
    },

    async updateAssistantMemory(id, mid, body) {
      mustWritableProject(id)
      return store.withProject(id, async () => {
        const doc = AssistantMemory.normalizeAssistantMemory(store.getAssistantMemory(id))
        let result
        try { result = AssistantMemory.updateAssistantMemory(doc, mid, body || {}) } catch (error) {
          if (error && error.code && error.status) throw workspaceHttpError(error.code, error.message, error.status)
          throw error
        }
        store.saveAssistantMemory(id, result.memory)
        return result
      })
    },

    async deleteAssistantMemory(id, mid) {
      mustWritableProject(id)
      return store.withProject(id, async () => {
        const doc = AssistantMemory.normalizeAssistantMemory(store.getAssistantMemory(id))
        let result
        try { result = AssistantMemory.deleteAssistantMemory(doc, mid) } catch (error) {
          if (error && error.code && error.status) throw workspaceHttpError(error.code, error.message, error.status)
          throw error
        }
        store.saveAssistantMemory(id, result.memory)
        return result
      })
    },

    async assistantWebSearch(id, body) {
      mustProject(id)
      const query = String((body && body.query) || '').trim()
      if (!query) throw new HttpError(400, '请输入检索关键词')
      if (query.length > 200) throw new HttpError(400, '检索关键词最多 200 字')
      try {
        const r = await searchWeb(query, { limit: 5 })
        return { ok: true, query: r.query, provider: r.provider, results: r.results, fetchedAt: r.fetchedAt }
      } catch (e) {
        throw new HttpError(502, '外部检索失败：' + ((e && e.message) || String(e)))
      }
    },

    async reviewerResponseLetter(id, body) {
      const project = mustProject(id)
      const b = body && typeof body === 'object' ? body : {}
      const comments = String(b.comments || '').trim()
      if (!comments) throw new HttpError(400, '请先粘贴审稿意见')
      if (comments.length > 16000) throw new HttpError(400, '审稿意见最多 16000 字')
      const tasks = Array.isArray(b.tasks) && b.tasks.length
        ? b.tasks.slice(0, 80).map(t => ({ id: String((t && t.id) || '').slice(0, 80), text: String((t && t.text) || '').slice(0, 2000) }))
        : AssistantP3.reviewerCommentTasks(comments)
      const memories = AssistantMemory.assistantMemoryForPrompt(AssistantMemory.normalizeAssistantMemory(store.getAssistantMemory(id)))
      const built = AssistantP3.buildReviewerResponsePrompt({ project, comments, tasks, memories })
      const text = await streamText(ctx, {
        provider: b.provider, model: b.model,
        system: applyAiPrefs(built.system, project, getAppAiPrefs()),
        prompt: built.prompt,
      })
      const out = String(text || '').trim()
      if (!out) throw new HttpError(502, '模型没有返回可用的回应稿')
      return { text: out, model: String(b.model || ''), generatedAt: new Date().toISOString() }
    },

    async listLegacyAssistantThreads(id) {
      mustProject(id)
      return { readOnly: true, threads: normalizeAiThreads(store.getAiThreads(id)).threads }
    },

    /* ── 第七轮：AI 任务记录（项目内独立页面） ── */

    async listAiTasks(id) {
      mustProject(id)
      const doc = normalizeAiTasks(store.getAiTasks(id))
      return { schema: AI_TASKS_SCHEMA, tasks: doc.tasks, count: doc.tasks.length, labels: AI_TASK_LABELS }
    },

    async deleteAiTask(id, tid) {
      mustWritableProject(id)
      return store.withProject(id, async () => {
        const doc = normalizeAiTasks(store.getAiTasks(id))
        const tasks = doc.tasks.filter(t => t.id !== tid)
        if (tasks.length === doc.tasks.length) throw new HttpError(404, '这条 AI 任务记录不存在')
        store.saveAiTasks(id, { schema: AI_TASKS_SCHEMA, tasks })
        return { ok: true, count: tasks.length }
      })
    },

    async clearAiTasks(id) {
      mustWritableProject(id)
      return store.withProject(id, async () => {
        store.saveAiTasks(id, { schema: AI_TASKS_SCHEMA, tasks: [] })
        return { ok: true, count: 0 }
      })
    },
  }
}
