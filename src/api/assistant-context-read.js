import { HttpError } from '../http.js'
import * as AssistantRetrieval from '../assistant-retrieval.js'
import * as AssistantStructure from '../assistant-structure.js'
import * as AssistantContext from '../assistant-context.js'
import * as ProjectRetrievalIndex from '../retrieval-index.js'
import { normalizeAttachments } from '../assistant-scope.js'
import { parseRetrieveScope } from './assistant-common.js'

/** 上下文只读接口：发送前预检、素材搜索、选段结构（不下发全文，不改工作区）。 */
export function createAssistantContextReadHandlers(shared) {
  const { store, mustProject, backup } = shared
  const aiRetainChats = () => { try { return !backup || backup.settingsPublic().aiRetainChats !== false } catch { return true } }

  return {
    async previewAssistantScope(id, body) {
      mustProject(id)
      const b = body && typeof body === 'object' ? body : {}
      const scope = parseRetrieveScope(b.scope)
      const attachments = normalizeAttachments(b.attachments)
      const budgetMode = ['read', 'draft', 'digest'].includes(b.budgetMode) ? b.budgetMode : 'qa'
      const index = ProjectRetrievalIndex.buildProjectRetrievalIndex(store, id, { includeChats: aiRetainChats() })
      return { preview: AssistantRetrieval.previewRetrievalScope(index, { scope, attachments, budgetMode }) }
    },

    async searchAssistantContext(id, query) {
      mustProject(id)
      const get = k => (query && typeof query.get === 'function' ? query.get(k) : query && query[k]) || ''
      const q = String(get('q') || '').trim().slice(0, 200)
      if (!q) return { query: '', results: [] }
      const full = ProjectRetrievalIndex.buildProjectRetrievalIndex(store, id, { includeChats: aiRetainChats() })
      // 助手选源搜索不列文献批注快照（assistant-structure 同样跳过 annotationBook）
      const limit = Math.max(1, Math.min(50, Math.floor(Number(get('limit')) || 30)))
      return { query: q, results: AssistantStructure.searchContextCandidates(full, q, { limit }) }
    },

    async getAssistantSourceStructure(id, query) {
      mustProject(id)
      const get = k => (query && typeof query.get === 'function' ? query.get(k) : query && query[k]) || ''
      const kind = String(get('kind') || '')
      const sourceId = String(get('id') || '')
      if (!['note', 'chapter', 'plan', 'outline', 'chat'].includes(kind) || !sourceId) throw new HttpError(400, '缺少或非法的 kind / id')
      const data = AssistantContext.collectAssistantContextData(store, id, { includeChats: aiRetainChats() })
      const structure = AssistantStructure.buildSourceStructure(data, kind, sourceId)
      if (!structure) throw new HttpError(404, '这份材料已不存在')
      return { structure }
    },
  }
}
