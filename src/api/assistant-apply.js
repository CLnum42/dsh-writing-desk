import { createSnapshot, restoreChaptersFromSnapshot } from '../versions.js'
import * as AssistantWorkspace from '../assistant-workspace.js'
import * as AssistantWriteback from '../assistant-writeback.js'
import { workspaceHttpError } from './assistant-common.js'

/** P2：从 api/assistant.js 拆出的成果审阅 / 应用 / 撤销处理器（模块 ≤500 行）。 */
export function createAssistantApplyHandlers({ store, mustWritableProject, mutateWorkspace, checkWorkspaceRevision, attachChapterDocForWriteback }) {
  return {
    async reviewAssistantArtifactItem(id, aid, body) {
      mustWritableProject(id)
      const b = body && typeof body === 'object' ? body : {}
      return store.withProject(id, async () => {
        const doc = AssistantWorkspace.normalizeAssistantWorkspace(store.getAiWorkspace(id))
        checkWorkspaceRevision(doc, b)
        const art = doc.artifacts.find(a => a.id === aid)
        if (!art) throw workspaceHttpError('ASSISTANT_ARTIFACT_NOT_FOUND', '成果不存在', 404)
        if (art.type !== 'review_report') throw workspaceHttpError('ASSISTANT_NOT_REVIEW', '只有审阅报告能逐项接受 / 忽略', 400)
        if (art.status === 'stale') throw workspaceHttpError('ASSISTANT_REVIEW_STALE', '这份报告已过期，请重查后再处理', 409)
        const payload = art.payload && typeof art.payload === 'object' ? art.payload : {}
        if (typeof payload.kind === 'string' && payload.kind.endsWith('_audit') && art.base && art.base.fingerprint) {
          const nowFp = AssistantWriteback.reviewBaseFingerprint(payload.kind, store.getOutline(id), payload.chapterId || '')
          if (nowFp && nowFp !== art.base.fingerprint) {
            const stale = AssistantWorkspace.updateAssistantArtifact(doc, aid, { status: 'stale' }, { now: new Date().toISOString() })
            store.saveAiWorkspace(id, stale.workspace)
            throw workspaceHttpError('ASSISTANT_REVIEW_STALE', '这份报告已过期，请重查后再处理', 409)
          }
        }
        const itemId = String(b.itemId || '').trim()
        const status = String(b.status || '').trim()
        if (!['pending', 'accepted', 'rejected'].includes(status)) throw workspaceHttpError('ASSISTANT_REVIEW_STATUS_INVALID', '审阅条目状态只能是待处理 / 接受 / 忽略', 400)
        if (!Array.isArray(art.items) || !art.items.some(i => i.id === itemId)) throw workspaceHttpError('ASSISTANT_REVIEW_ITEM_NOT_FOUND', '审阅条目不存在', 404)
        const now = new Date().toISOString()
        const items = art.items.map(i => i.id === itemId ? { ...i, status } : i)
        const up = AssistantWorkspace.updateAssistantArtifact(doc, aid, { items }, { now })
        store.saveAiWorkspace(id, up.workspace)
        return { workspace: up.workspace, artifact: up.artifact, item: up.artifact.items.find(i => i.id === itemId) }
      })
    },

    async applyAssistantArtifact(id, aid, body) {
      mustWritableProject(id)
      const b = body && typeof body === 'object' ? body : {}
      const requestId = String(b.requestId || '').trim()
      if (!requestId) throw workspaceHttpError('ASSISTANT_REQUEST_ID_REQUIRED', '应用操作需要 requestId 防重复提交', 400)
      return store.withProject(id, async () => {
        const doc = AssistantWorkspace.normalizeAssistantWorkspace(store.getAiWorkspace(id))
        const art = doc.artifacts.find(a => a.id === aid)
        if (!art) throw workspaceHttpError('ASSISTANT_ARTIFACT_NOT_FOUND', '成果不存在', 404)
        const priorLogs = art.payload && Array.isArray(art.payload.appliedRequests) ? art.payload.appliedRequests : []
        const prior = priorLogs.find(x => x && x.requestId === requestId)
        if (prior) {
          return {
            workspace: doc, artifact: art, chapters: store.getOutline(id),
            versionId: prior.versionId || '', appliedItemIds: prior.itemIds || [], idempotent: true,
            outlineRevision: (store.getProject(id) || {}).outlineRevision || 0,
          }
        }
        checkWorkspaceRevision(doc, b)
        const chapters = store.getOutline(id)
        let intent
        try { intent = art.type === 'work_draft' ? AssistantWriteback.validateWorkDraft(art, chapters, { itemIds: b.itemIds }) : AssistantWriteback.validateRevisionProposal(art, chapters, { itemIds: b.itemIds }) } catch (error) {
          if (error && typeof error.code === 'string' && error.status) throw workspaceHttpError(error.code, error.message, error.status)
          throw error
        }
        attachChapterDocForWriteback(store, id, chapters, intent.chapterId)
        const nextChapters = AssistantWriteback.applyValidatedRevision(chapters, intent)
        const now = new Date().toISOString()
        const snap = createSnapshot(store, id, { label: intent.kind === 'work_draft' ? 'AI 初稿应用前（自动）' : 'AI 写回应用前（自动）', reason: intent.kind === 'work_draft' ? 'before-generate' : 'before-revise' })
        const payload = art.payload && typeof art.payload === 'object' ? art.payload : {}
        const newItems = AssistantWriteback.itemStatusAfterApply(art.items, intent.itemIds)
        store.saveOutline(id, nextChapters)
        const savedChapters = store.getOutline(id)
        const newPayload = {
          ...payload,
          undo: {
            versionId: snap.id, requestId, itemIds: intent.itemIds, at: now,
            afterOutlineHash: AssistantWriteback.chaptersFingerprint(savedChapters), undoneAt: '', undoneRequestId: '',
          },
          appliedRequests: [
            ...(Array.isArray(payload.appliedRequests) ? payload.appliedRequests.slice(-19) : []),
            { requestId, itemIds: intent.itemIds, at: now, versionId: snap.id },
          ],
        }
        const up = AssistantWorkspace.updateAssistantArtifact(doc, aid, { items: newItems, payload: newPayload }, { now })
        const project = store.getProject(id)
        project.outlineRevision = (project.outlineRevision || 0) + 1
        store.saveProject(project)
        store.saveAiWorkspace(id, up.workspace)
        return {
          workspace: up.workspace, artifact: up.artifact, chapters: savedChapters,
          versionId: snap.id, appliedItemIds: intent.itemIds, idempotent: false,
          outlineRevision: project.outlineRevision,
        }
      })
    },

    async undoAssistantArtifact(id, aid, body) {
      mustWritableProject(id)
      const b = body && typeof body === 'object' ? body : {}
      const requestId = String(b.requestId || '').trim()
      if (!requestId) throw workspaceHttpError('ASSISTANT_REQUEST_ID_REQUIRED', '撤销操作需要 requestId 防重复提交', 400)
      return store.withProject(id, async () => {
        const doc = AssistantWorkspace.normalizeAssistantWorkspace(store.getAiWorkspace(id))
        const art = doc.artifacts.find(a => a.id === aid)
        if (!art) throw workspaceHttpError('ASSISTANT_ARTIFACT_NOT_FOUND', '成果不存在', 404)
        const undo = art.payload && typeof art.payload === 'object' ? art.payload.undo : null
        if (!undo || !undo.versionId) throw workspaceHttpError('ASSISTANT_UNDO_UNAVAILABLE', '这份成果没有可撤销的应用记录', 409)
        if (undo.undoneAt) {
          if (undo.undoneRequestId === requestId) {
            return { workspace: doc, artifact: art, chapters: store.getOutline(id), idempotent: true, restored: true, versionId: undo.versionId, outlineRevision: (store.getProject(id) || {}).outlineRevision || 0 }
          }
          throw workspaceHttpError('ASSISTANT_UNDO_ALREADY_DONE', '这份应用已经撤销过', 409)
        }
        checkWorkspaceRevision(doc, b)
        const currentHash = AssistantWriteback.chaptersFingerprint(store.getOutline(id))
        if (undo.afterOutlineHash && currentHash !== undo.afterOutlineHash) {
          throw workspaceHttpError('ASSISTANT_UNDO_CONFLICT', '应用之后又改过文稿，未自动覆盖；请在版本历史里手动恢复', 409)
        }
        const snap = store.getVersionSnapshot(id, undo.versionId)
        if (!snap) throw workspaceHttpError('ASSISTANT_UNDO_SNAPSHOT_MISSING', '应用前的版本快照已不存在，无法撤销', 409)
        const now = new Date().toISOString()
        createSnapshot(store, id, { label: '撤销 AI 写回前（自动）', reason: 'before-restore' })
        store.saveOutline(id, restoreChaptersFromSnapshot(store, id, snap))
        const chapters = store.getOutline(id)
        const project = store.getProject(id)
        project.outlineRevision = (project.outlineRevision || 0) + 1
        store.saveProject(project)
        const appliedIds = new Set(Array.isArray(undo.itemIds) ? undo.itemIds : [])
        const newItems = art.items.map(item => appliedIds.has(item.id) && item.status === 'applied' ? { ...item, status: 'pending' } : item)
        const newPayload = { ...art.payload, undo: { ...undo, undoneAt: now, undoneRequestId: requestId } }
        const up = AssistantWorkspace.updateAssistantArtifact(doc, aid, { items: newItems, payload: newPayload }, { now })
        store.saveAiWorkspace(id, up.workspace)
        return { workspace: up.workspace, artifact: up.artifact, chapters, idempotent: false, restored: true, versionId: undo.versionId, outlineRevision: project.outlineRevision }
      })
    },
  }
}
