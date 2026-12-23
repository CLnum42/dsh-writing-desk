import { HttpError } from '../http.js'
import { openSse } from '../sse.js'
import { streamText } from '../llm.js'
import { applyAiPrefs } from '../prompts.js'
import { findChapter, normalizeOutline } from '../outline.js'
import { prepareAssistantChat, finalizeAssistantChatDone } from '../assistant-chat.js'
import { normalizeAiThreads, upsertAiThread, aiThreadScopeKey } from '../ai-threads.js'
import { normalizeAiTasks, AI_TASKS_SCHEMA, AI_TASK_LABELS } from '../ai-tasks.js'
import * as AssistantWorkspace from '../assistant-workspace.js'
import * as AssistantRetrieval from '../assistant-retrieval.js'
import * as AssistantContext from '../assistant-context.js'
import * as ProjectRetrievalIndex from '../retrieval-index.js'
import * as AssistantWriteback from '../assistant-writeback.js'
import * as AssistantMemory from '../assistant-memory.js'
import * as AssistantP3 from '../assistant-p3.js'
import { createSnapshot } from '../versions.js'
import { searchWeb } from '../assistant-web.js'

/* 第三批 #3：写作台里的 AI 对话（右栏「AI」页签）。
 * 两个模式：
 *   - chapter：「问这一节」——把当前章节正文 / 规划 / 要求 / 选中文字 / 挂接笔记 / 可引文献按勾选送给模型；
 *              回答里的 ```wd-revise JSON 代码块解析成建议改法（原句 → 改后 + 理由），客户端一键送进修订预览。
 *   - notes：「问我的笔记」——本地按关键词检索笔记与批注（标题 / 标签 / 正文加权），编号后放进提示词，
 *              要求回答用 [1] 标注出处；start 事件带 sources，客户端渲染成可点击的来源。 */

export {
  adjacentChapterUnits,
  buildChapterAssistantPrompt,
  buildNotesAssistantPrompt,
  buildOutlineAssistantPrompt,
  buildLibraryAssistantPrompt,
  buildBodyAssistantPrompt,
} from '../assistant-prompts.js'

export function createAssistantHandlers(shared) {
  const { ctx, store, mustProject, mustWritableProject, getAppAiPrefs } = shared

  function workspaceHttpError(code, message, status = 400) {
    const error = new HttpError(status, message)
    error.code = code
    return error
  }

  function assertWorkspaceObject(id, object) {
    const outline = store.getOutline(id)
    const hasChapter = cid => !!findChapter(outline || [], cid)
    let message = ''
    if (['chapter', 'subtree', 'selection'].includes(object.kind) && !hasChapter(object.targetId)) {
      message = '本轮对象指向的章节已不存在'
    } else if (['chapters', 'note-group'].includes(object.kind)) {
      const notes = object.kind === 'note-group' ? new Set(store.getNotes(id).map(n => n && n.id)) : null
      const missing = object.targetIds.some(x => notes ? !notes.has(x) : !hasChapter(x))
      if (missing) message = object.kind === 'note-group' ? '本轮对象包含不存在的笔记' : '本轮对象包含不存在的章节'
    } else if (object.kind === 'note') {
      const notes = store.getNotes(id)
      if (!notes.some(n => n && n.id === object.targetId)) message = '本轮对象指向的笔记已不存在'
    }
    if (message) throw workspaceHttpError('ASSISTANT_OBJECT_UNKNOWN', message)
  }

  function checkWorkspaceRevision(doc, body) {
    if (!body || !Object.prototype.hasOwnProperty.call(body, 'baseRevision') || body.baseRevision == null) return
    if (Number(body.baseRevision) !== doc.revision) {
      const error = new HttpError(409, 'AI 工作区已在别处更新，请刷新后再试')
      error.code = 'ASSISTANT_WORKSPACE_CONFLICT'
      error.currentRevision = doc.revision
      throw error
    }
  }

  async function mutateWorkspace(id, body, apply) {
    mustWritableProject(id)
    return store.withProject(id, async () => {
      const doc = AssistantWorkspace.normalizeAssistantWorkspace(store.getAiWorkspace(id))
      checkWorkspaceRevision(doc, body)
      try {
        const result = apply(doc, body || {})
        store.saveAiWorkspace(id, result.workspace || result)
        return result
      } catch (error) {
        if (error instanceof AssistantWorkspace.AssistantWorkspaceError) {
          throw workspaceHttpError(error.code, error.message, error.status)
        }
        throw error
      }
    })
  }

  return {
    async assistantChat(req, res, id, body) {
      const project = mustProject(id)
      const plan = prepareAssistantChat({ store, project, id, body, getAppAiPrefs })
      const sse = openSse(req, res)
      sse.send({ type: 'start', mode: plan.mode, chapterId: plan.chapterId, sources: plan.sources })
      try {
        const text = await streamText(ctx, {
          provider: plan.provider, model: plan.model,
          system: plan.system, prompt: plan.prompt,
          signal: sse.signal,
          onDelta: delta => sse.send({ type: 'delta', text: delta }),
        })
        const raw = String(text || '').trim()
        sse.send({ type: 'done', ...finalizeAssistantChatDone(store, id, plan, raw) })
      } catch (error) {
        if (sse.signal.aborted) sse.send({ type: 'aborted' })
        else sse.send({ type: 'error', message: error?.message || String(error) })
      }
      sse.close()
    },

    /** 保存 / 清空一条 AI 对话线程。messages 为空数组即删除该线程。 */
    async saveAssistantThread(id, body) {
      const b = body && typeof body === 'object' ? body : {}
      mustWritableProject(id)
      const scopeKey = aiThreadScopeKey(id, b.key)
      if (!scopeKey) throw new HttpError(400, '无效的对话线程标识')
      if (!Array.isArray(b.messages)) throw new HttpError(400, 'messages 必须是数组')
      return store.withProject(id, async () => {
        const current = normalizeAiThreads(store.getAiThreads(id))
        const next = upsertAiThread(current, {
          key: scopeKey,
          messages: b.messages,
          include: b.include,
          updatedAt: new Date().toISOString(),
        })
        store.saveAiThreads(id, next)
        const saved = next.threads.find(t => t.key === scopeKey)
        return { ok: true, key: b.key, saved: !!saved, messageCount: saved ? saved.messages.length : 0, threadCount: next.threads.length }
      })
    },

    /* ── R2：项目级 AI 工作区。旧 ai-threads.json 保持原样；这里是新文档与操作边界。 ── */

    async getAssistantWorkspace(id, query) {
      mustProject(id)
      const doc = AssistantWorkspace.normalizeAssistantWorkspace(store.getAiWorkspace(id))
      if (query && typeof query.get === 'function' && query.get('summary') === '1') {
        return { workspace: AssistantWorkspace.workspaceSummary(doc), summary: true }
      }
      return { workspace: doc }
    },

    /**
     * B2-2：延伸阅读——按助手的 wd-need 申请读取指定材料（作者已点「允许并继续」）。
     * 只读，不写 ai-workspace；返回 included 的 references（origin:'read'、citeIndex 1..n，各 kind 读取上限不同），
     * 总预算 8000 字，超出部分标 included:false / omitted / budget（不静默截断）。
     */
    async readAssistantMaterials(id, body) {
      const project = store.getProject(id)
      if (!project) throw new HttpError(404, '项目不存在')
      const b = body && typeof body === 'object' ? body : {}
      const requests = (Array.isArray(b.requests) ? b.requests : []).slice(0, AssistantContext.ASSISTANT_READ_MAX_REQUESTS)
      if (!requests.length) throw new HttpError(400, '没有要读取的材料')
      const ctxData = AssistantContext.collectAssistantContextData(store, id)
      const read = AssistantContext.readAssistantMaterials(requests, ctxData)
      if (!read.refs.length) throw new HttpError(400, '申请读取的材料已不存在或不可读')
      const refs = read.refs.map((r, i) => AssistantWorkspace.normalizeContextRef({
        sourceType: r.sourceType, sourceId: r.sourceId, title: r.title, locator: r.locator, excerpt: r.excerpt,
        mode: 'fixed', included: true, citeIndex: i + 1, origin: 'read',
        truncated: r.truncated === true, sourceChars: r.sourceChars,
      }))
      let used = 0
      const references = []
      for (const r of refs) {
        if (used + r.chars <= AssistantRetrieval.RETRIEVAL_TOTAL_CHARS) {
          references.push(r)
          used += r.chars
        } else {
          references.push(AssistantWorkspace.normalizeContextRef({ ...r, included: false, mode: 'omitted', omitReason: 'budget' }))
        }
      }
      const included = references.filter(r => r.included === true)
      return {
        references,
        receipt: {
          budgetMode: 'read', includedCount: included.length, omittedCount: references.length - included.length,
          usedChars: used, maxTotalChars: AssistantRetrieval.RETRIEVAL_TOTAL_CHARS,
          truncatedCount: references.filter(r => r.truncated).length, dropped: read.dropped,
        },
      }
    },

    /** B2-2：更新单条消息的受限字段（阅读申请状态 pending → done / dismissed；及消息编辑）。 */
    async deleteAssistantMessage(id, sid, mid, body) {
      mustWritableProject(id)
      const b = body && typeof body === 'object' ? body : {}
      try {
        return await store.withProject(id, async () => {
          const doc = AssistantWorkspace.normalizeAssistantWorkspace(store.getAiWorkspace(id))
          checkWorkspaceRevision(doc, b)
          const result = AssistantWorkspace.deleteAssistantMessage(doc, sid, mid)
          store.saveAiWorkspace(id, result.workspace)
          return { workspace: result.workspace, deletedMessageId: result.deletedMessageId }
        })
      } catch (error) {
        if (error instanceof AssistantWorkspace.AssistantWorkspaceError) throw workspaceHttpError(error.code, error.message, error.status)
        throw error
      }
    },

    async patchAssistantMessage(id, sid, mid, body) {
      mustWritableProject(id)
      const b = body && typeof body === 'object' ? body : {}
      try {
        const doc = AssistantWorkspace.normalizeAssistantWorkspace(store.getAiWorkspace(id))
        checkWorkspaceRevision(doc, b)
        const patch = {}
        if (Object.prototype.hasOwnProperty.call(b, 'readState')) patch.readState = b.readState
        if (Object.prototype.hasOwnProperty.call(b, 'content')) patch.content = b.content
        const result = AssistantWorkspace.updateAssistantMessage(doc, sid, mid, patch)
        store.saveAiWorkspace(id, result.workspace)
        return { workspace: result.workspace, message: result.message }
      } catch (error) {
        if (error instanceof AssistantWorkspace.AssistantWorkspaceError) throw workspaceHttpError(error.code, error.message, error.status)
        throw error
      }
    },

    async retrieveAssistantEvidence(id, body) {
      mustProject(id)
      const b = body && typeof body === 'object' ? body : {}
      const query = String(b.query || '').trim()
      if (!query) throw new HttpError(400, '请输入要检索的问题')
      if (query.length > 2000) throw new HttpError(400, '检索问题最多 2000 字')
      const object = b.object == null ? null : AssistantWorkspace.normalizeWorkspaceObject(b.object)
      if (b.object != null && !object) throw workspaceHttpError('ASSISTANT_OBJECT_INVALID', '本轮对象类型或结构无效')
      if (object) assertWorkspaceObject(id, object)
      // B2：钉住参考（会话级，作者显式）与多查询扩展；地图版本写进回执便于排查
      const rawPins = Array.isArray(b.pins) ? b.pins : []
      const pins = rawPins.map(AssistantWorkspace.normalizePinRef).filter(Boolean).slice(0, AssistantWorkspace.WORKSPACE_PINS_LIMIT)
      const budgetMode = b.budgetMode === 'read' ? 'read' : 'qa'
      const queries = AssistantContext.expandQueries(query, object, typeof b.lastUser === 'string' ? b.lastUser : '')
      let ctxData = null
      let resolvedPins = []
      let droppedPins = 0
      let mapVersion = ''
      try {
        ctxData = AssistantContext.collectAssistantContextData(store, id)
        const resolved = AssistantContext.resolvePinRefs(pins, ctxData)
        resolvedPins = resolved.refs
        droppedPins = resolved.dropped
        mapVersion = AssistantContext.buildAssistantProjectMap({ ...ctxData, object, pins }).mapVersion
      } catch { ctxData = null }
      // 索引与分词表走 <dataDir>/derived/index/<pid>.json 持久缓存（见 src/retrieval-index.js）；
      // 检索来源只含章节 / 规划 / 大纲 / 笔记 / 批注 / 文献题录与摘要（批次 6 起不含全文与资料片段）。
      const index = ProjectRetrievalIndex.buildProjectRetrievalIndex(store, id)
      const receipt = AssistantRetrieval.buildRetrievalReceipt(index, {
        query, queries, object, pins: resolvedPins, budgetMode,
        ...(b.maxCandidates != null ? { maxCandidates: b.maxCandidates } : {}),
        ...(b.maxIncluded != null ? { maxIncluded: b.maxIncluded } : {}),
        ...(b.maxChars != null ? { maxChars: b.maxChars } : {}),
        ...(b.maxTotalChars != null ? { maxTotalChars: b.maxTotalChars } : {}),
      })
      receipt.mapVersion = mapVersion
      receipt.droppedPins = droppedPins
      return { receipt }
    },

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

    async createAssistantSession(id, body) {
      const b = body && typeof body === 'object' ? body : {}
      return mutateWorkspace(id, b, doc => AssistantWorkspace.createAssistantSession(
        doc,
        { title: b.title, activate: b.activate, at: b.at, id: b.sessionId || b.id },
      ))
    },

    async patchAssistantSession(id, sid, body) {
      const b = body && typeof body === 'object' ? body : {}
      return mutateWorkspace(id, b, doc => {
        const workspace = AssistantWorkspace.updateAssistantSession(doc, sid, {
          ...(Object.prototype.hasOwnProperty.call(b, 'title') ? { title: b.title } : {}),
          ...(Object.prototype.hasOwnProperty.call(b, 'active') ? { active: !!b.active } : {}),
          ...(Object.prototype.hasOwnProperty.call(b, 'pins') ? { pins: b.pins } : {}),
          ...(Object.prototype.hasOwnProperty.call(b, 'pinned') ? { pinned: b.pinned } : {}),
        })
        return { workspace, session: workspace.sessions.find(s => s.id === sid) || null }
      })
    },

    async deleteAssistantSession(id, sid, body) {
      return mutateWorkspace(id, body || {}, doc => {
        const workspace = AssistantWorkspace.deleteAssistantSession(doc, sid)
        return { workspace, deletedSessionId: sid }
      })
    },

    async appendAssistantMessage(id, sid, body) {
      const b = body && typeof body === 'object' ? body : {}
      if (Object.prototype.hasOwnProperty.call(b, 'turn')) {
        const obj = AssistantWorkspace.normalizeWorkspaceObject(b.turn && b.turn.object)
        if (!obj) throw workspaceHttpError('ASSISTANT_OBJECT_INVALID', '本轮对象类型或结构无效')
        assertWorkspaceObject(id, obj)
      }
      return mutateWorkspace(id, b, doc => AssistantWorkspace.appendAssistantMessage(doc, sid, b))
    },

    async createAssistantArtifact(id, body) {
      const b = body && typeof body === 'object' ? body : {}
      return mutateWorkspace(id, b, doc => AssistantWorkspace.createAssistantArtifact(doc, {
        ...b,
        id: b.artifactId || b.id,
      }))
    },

    async patchAssistantArtifact(id, aid, body) {
      const b = body && typeof body === 'object' ? body : {}
      return mutateWorkspace(id, b, doc => AssistantWorkspace.updateAssistantArtifact(doc, aid, b))
    },

    async deleteAssistantArtifact(id, aid, body) {
      return mutateWorkspace(id, body || {}, doc => ({
        workspace: AssistantWorkspace.deleteAssistantArtifact(doc, aid),
        deletedArtifactId: aid,
      }))
    },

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
        try { intent = AssistantWriteback.validateRevisionProposal(art, chapters, { itemIds: b.itemIds }) } catch (error) {
          if (error && typeof error.code === 'string' && error.status) throw workspaceHttpError(error.code, error.message, error.status)
          throw error
        }
        const nextChapters = AssistantWriteback.applyValidatedRevision(chapters, intent)
        const now = new Date().toISOString()
        const snap = createSnapshot(store, id, { label: 'AI 写回应用前（自动）', reason: 'before-revise' })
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
        const chapters = normalizeOutline(snap.chapters)
        store.saveOutline(id, chapters)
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
