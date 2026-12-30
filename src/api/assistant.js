import { HttpError } from '../http.js'
import { openSse } from '../sse.js'
import { streamText } from '../llm.js'
import { applyAiPrefs } from '../prompts.js'
import { findChapter, normalizeOutline } from '../outline.js'
import { prepareAssistantChat, finalizeAssistantChatDone, buildCitationCorrectionPrompt } from '../assistant-chat.js'
import { normalizeAiThreads, upsertAiThread, aiThreadScopeKey } from '../ai-threads.js'
import * as AssistantWorkspace from '../assistant-workspace.js'
import * as AssistantRetrieval from '../assistant-retrieval.js'
import * as AssistantContext from '../assistant-context.js'
import * as ProjectRetrievalIndex from '../retrieval-index.js'
import * as AssistantWriteback from '../assistant-writeback.js'
import { createSnapshot } from '../versions.js'
import { createAssistantAuxHandlers } from './assistant-aux.js'
import { createAssistantApplyHandlers } from './assistant-apply.js'
import { createAssistantContextReadHandlers } from './assistant-context-read.js'
import { workspaceHttpError, parseRetrieveScope } from './assistant-common.js'
import { findInvalidCitations, normalizeAttachments } from '../assistant-scope.js'
import { validateRelationRows } from '../assistant-verify.js'
import * as AssistantDigest from '../assistant-digest.js'
import * as AssistantStructure from '../assistant-structure.js'
import * as AssistantDraft from '../assistant-draft.js'
import * as AssistantRelation from '../assistant-relation.js'
import { runGroundingRoute } from '../assistant-grounding-run.js'
import { draftFingerprint } from '../outline.js'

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

/** getOutline 只给 hasDoc 标记不带富文本 doc；写回前挂上目标章节 doc，applyValidatedRevision 才能同步重算，避免 saveOutline 把旧 JSON 当过期文档移走。 */
function attachChapterDocForWriteback(store, id, chapters, chapterId) {
  try {
    const target = findChapter(chapters, chapterId)
    const doc = target && target.node && typeof store.readChapterDoc === 'function' ? store.readChapterDoc(id, target.node.id) : null
    if (doc && typeof doc === 'object') target.node.doc = doc
  } catch { /* 读取 doc 失败时沿用 Markdown 写回路径 */ }
}

/** 工作区回答里可用的最大引用编号（retrieve 回执里 included 的 1 起始序号）。 */
function validCitationCount(sources) {
  let n = 0
  for (const r of Array.isArray(sources) ? sources : []) {
    if (!r || r.included !== true) continue
    n += 1
    const ci = Math.floor(Number(r.citeIndex))
    if (Number.isFinite(ci) && ci > n) n = ci
  }
  return n
}


export function createAssistantHandlers(shared) {
  const { ctx, store, mustProject, mustWritableProject, getAppAiPrefs, backup } = shared
  const aiRetainChats = () => { try { return !backup || backup.settingsPublic().aiRetainChats !== false } catch { return true } }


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

  const applyHandlers = createAssistantApplyHandlers({ store, mustWritableProject, mutateWorkspace, checkWorkspaceRevision, attachChapterDocForWriteback })

  return {
    ...createAssistantAuxHandlers(shared),
    ...createAssistantContextReadHandlers(shared),
    ...applyHandlers,

    async assistantChat(req, res, id, body) {
      const project = mustProject(id)
      const st = (() => { try { return backup && backup.settingsPublic ? backup.settingsPublic() : {} } catch { return {} } })()
      const embedding = { endpoint: st.embeddingEndpoint, model: st.embeddingModel }
      const plan = prepareAssistantChat({ store, project, id, body, getAppAiPrefs, embedding })
      const sse = openSse(req, res)
      sse.send({ type: 'start', mode: plan.mode, chapterId: plan.chapterId, sources: plan.sources })
      try {
        if (plan.mode === 'workspace' && plan.grounding) {
          await runGroundingRoute({ ctx, streamText, sse, plan, store, id })
          sse.close()
          return
        }
        let raw = String(await streamText(ctx, {
          provider: plan.provider, model: plan.model,
          system: plan.system, prompt: plan.prompt,
          signal: sse.signal,
          onDelta: delta => sse.send({ type: 'delta', text: delta }),
        }) || '').trim()
        // 引用编号白名单：出现本轮来源里没有的 [Rn] 时，不直接交付，先让模型按原参考重写一次；仍不合法则标「未在来源中核实」
        let invalidCitations = []
        let retried = false
        if (plan.mode === 'workspace') {
          const valid = validCitationCount(plan.sources)
          invalidCitations = findInvalidCitations(raw, valid)
          if (invalidCitations.length) {
            retried = true
            try {
              const second = await streamText(ctx, {
                provider: plan.provider, model: plan.model, system: plan.system,
                prompt: buildCitationCorrectionPrompt(plan.prompt, raw, valid), signal: sse.signal,
              })
              const fixed = String(second || '').trim()
              if (fixed) { raw = fixed; invalidCitations = findInvalidCitations(raw, valid) }
            } catch { /* 修正轮失败：保留第一次回答，由未核实提示兜底 */ }
          }
        }
        sse.send({ type: 'done', ...finalizeAssistantChatDone(store, id, plan, raw, { invalidCitations, retried }) })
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
        const prevThread = current.threads.find(t => t.key === scopeKey)
        let messages = b.messages
        // 同一线程被多窗口同时打开时：按发起端上次已保存的消息数，只追加本地新增，保留别端已写入的消息。
        // 空数组仍表示用户明确清空该线程；未带 baseCount 的旧调用保持整线程覆盖。
        if (Array.isArray(b.messages) && b.messages.length && Number.isInteger(b.baseCount) && b.baseCount >= 0 && prevThread) {
          const base = Math.min(b.baseCount, b.messages.length)
          if (prevThread.messages.length > base) messages = [...prevThread.messages, ...b.messages.slice(base)]
        }
        const next = upsertAiThread(current, {
          key: scopeKey,
          messages,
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
      const ctxData = AssistantContext.collectAssistantContextData(store, id, { includeChats: aiRetainChats() })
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
        return await store.withProject(id, async () => {
          const doc = AssistantWorkspace.normalizeAssistantWorkspace(store.getAiWorkspace(id))
          checkWorkspaceRevision(doc, b)
          const patch = {}
          if (Object.prototype.hasOwnProperty.call(b, 'readState')) patch.readState = b.readState
          if (Object.prototype.hasOwnProperty.call(b, 'content')) patch.content = b.content
          const result = AssistantWorkspace.updateAssistantMessage(doc, sid, mid, patch)
          store.saveAiWorkspace(id, result.workspace)
          return { workspace: result.workspace, message: result.message }
        })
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
      const scope = parseRetrieveScope(b.scope)
      const attachments = normalizeAttachments(b.attachments)
      const budgetMode = ['read', 'draft', 'digest'].includes(b.budgetMode) ? b.budgetMode : 'qa'
      const withChats = aiRetainChats()
      const queries = AssistantContext.expandQueries(query, object, typeof b.lastUser === 'string' ? b.lastUser : '')
      let ctxData = null
      let resolvedPins = []
      let droppedPins = 0
      let mapVersion = ''
      try {
        ctxData = AssistantContext.collectAssistantContextData(store, id, { includeChats: withChats })
        const resolved = AssistantContext.resolvePinRefs(pins, ctxData)
        resolvedPins = resolved.refs
        droppedPins = resolved.dropped
        mapVersion = AssistantContext.buildAssistantProjectMap({ ...ctxData, object, pins }).mapVersion
      } catch { ctxData = null }
      // 索引与分词表走 <dataDir>/derived/index/<pid>.json 持久缓存（见 src/retrieval-index.js）；
      // 检索来源只含章节 / 规划 / 大纲 / 笔记 / 批注 / 文献题录与摘要（批次 6 起不含全文与资料片段）。
      const index = ProjectRetrievalIndex.buildProjectRetrievalIndex(store, id, { includeChats: withChats })
      const receipt = AssistantRetrieval.buildRetrievalReceipt(index, {
        query, queries, object, pins: resolvedPins, budgetMode, scope, attachments,
        includeAnnotationBooks: b.forWritingFind === true,
        ...(b.maxCandidates != null ? { maxCandidates: b.maxCandidates } : {}),
        ...(b.maxIncluded != null ? { maxIncluded: b.maxIncluded } : {}),
        ...(b.maxChars != null ? { maxChars: b.maxChars } : {}),
        ...(b.maxTotalChars != null ? { maxTotalChars: b.maxTotalChars } : {}),
      })
      receipt.mapVersion = mapVersion
      receipt.droppedPins = droppedPins
      return { receipt }
    },


    /** 发送前预检：不调模型、不改工作区；按真实预算档位模拟本轮附加 + 必送会送几段 / 多少字。 */
    /** 保存上下文预设（素材集）：命名保存当前范围，可应用到任意会话。 */
    async saveAssistantContextPreset(id, body) {
      const b = body && typeof body === 'object' ? body : {}
      return mutateWorkspace(id, b, doc => {
        const result = AssistantWorkspace.saveContextPreset(doc, { id: b.id, name: b.name, scope: b.scope })
        return { workspace: result.workspace, preset: result.preset }
      })
    },

    async deleteAssistantContextPreset(id, presetId, body) {
      return mutateWorkspace(id, body || {}, doc => {
        const workspace = AssistantWorkspace.deleteContextPreset(doc, presetId)
        return { workspace, deletedPresetId: presetId }
      })
    },

    async createAssistantSession(id, body) {
      const b = body && typeof body === 'object' ? body : {}
      return mutateWorkspace(id, b, doc => AssistantWorkspace.createAssistantSession(
        doc,
        { title: b.title, activate: b.activate, at: b.at, id: b.sessionId || b.id, ...(Object.prototype.hasOwnProperty.call(b, 'scope') ? { scope: b.scope } : {}), ...(Object.prototype.hasOwnProperty.call(b, 'context') ? { context: b.context } : {}), ...(Object.prototype.hasOwnProperty.call(b, 'object') ? { object: b.object } : {}) },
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
          ...(Object.prototype.hasOwnProperty.call(b, 'scope') ? { scope: b.scope } : {}),
          ...(Object.prototype.hasOwnProperty.call(b, 'context') ? { context: b.context } : {}),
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

    /** P2：素材整理（SSE：分批进度 → 每批条目卡片 → 汇总）；是否保存为 material_digest 成果由客户端决定。 */
    async assistantDigest(req, res, id, body) {
      const project = mustProject(id)
      const reqBody = AssistantDigest.normalizeDigestRequest(body)
      const data = AssistantContext.collectAssistantContextData(store, id, { includeChats: aiRetainChats() })
      const collected = AssistantDigest.collectDigestItems(reqBody.items, data)
      if (!collected.items.length) throw new HttpError(400, '选中的材料已不存在或没有可整理的文字')
      const batches = AssistantDigest.planDigestBatches(collected.items)
      const sse = openSse(req, res)
      try {
        await AssistantDigest.runDigestTask({
          ctx, type: reqBody.type, instruction: reqBody.instruction, items: collected.items, batches,
          provider: body.provider, model: body.model, signal: sse.signal,
          emit: obj => sse.send(obj), skipped: collected.skipped, project,
        })
      } catch (error) {
        if (sse.signal.aborted) sse.send({ type: 'aborted' })
        else sse.send({ type: 'error', message: error?.message || String(error) })
      }
      sse.close()
    },

    /** P2：起草本节两步（structure：结构提案；draft：按已确认结构生成初稿）；不写盘、不改正文。 */
    async assistantDraft(id, body) {
      const project = mustProject(id)
      const req = AssistantDraft.normalizeDraftRequest(body)
      if (req.stage === 'draft' && !(req.structure && Array.isArray(req.structure.sections) && req.structure.sections.length)) {
        throw new HttpError(400, '请先确认结构提案，再生成初稿')
      }
      const data = AssistantContext.collectAssistantContextData(store, id, { includeChats: aiRetainChats() })
      const mats = AssistantDraft.collectDraftMaterials(store, data, req.chapterId)
      if (!mats) throw new HttpError(404, '目标章节已不存在')
      const index = ProjectRetrievalIndex.buildProjectRetrievalIndex(store, id, { includeChats: true })
      const receipt = AssistantRetrieval.buildRetrievalReceipt(index, { query: AssistantDraft.draftQueryOf(mats), budgetMode: 'draft' })
      const included = (receipt.included || []).slice(0, 12)
      const refs = included.map(r => AssistantWorkspace.normalizeContextRef({ ...r, mode: 'fixed', included: true, origin: 'retrieval' })).filter(Boolean)
      const built = req.stage === 'structure'
        ? AssistantDraft.buildStructurePrompt({ projectTitle: project.title || project.name || '', project, mats, refs, instruction: req.instruction || '' })
        : AssistantDraft.buildWorkDraftPrompt({ projectTitle: project.title || project.name || '', project, mats, refs, structure: req.structure, mode: req.mode, instruction: req.instruction || '' })
      const raw = String(await streamText(ctx, { provider: body.provider, model: body.model, system: built.system, prompt: built.prompt }) || '').trim()
      const parsed = req.stage === 'structure' ? AssistantDraft.parseStructureProposal(raw, refs.length) : AssistantDraft.parseWorkDraft(raw, refs.length)
      return {
        stage: req.stage, chapterId: req.chapterId, chapterTitle: mats.chapterTitle, mode: req.mode,
        ...parsed, refs, linkedCount: mats.linked.length, missingLinked: mats.missingLinked,
        upcomingDraftChars: mats.currentDraft.length, baseFingerprint: draftFingerprint(mats.currentDraft), model: String(body.model || ''),
      }
    },

    /** P2：关联分析——范围检索 → 模型给关系表 → 服务端逐行核对摘录（不合格的行丢弃，不保存假摘录）。 */
    async assistantRelation(id, body) {
      const project = mustProject(id)
      const req = AssistantRelation.normalizeRelationRequest(body)
      const scope = parseRetrieveScope(body && body.scope)
      const index = ProjectRetrievalIndex.buildProjectRetrievalIndex(store, id, { includeChats: aiRetainChats() })
      const receipt = AssistantRetrieval.buildRetrievalReceipt(index, { query: req.question, budgetMode: 'read', scope })
      const included = (receipt.included || []).slice(0, 12)
      const refs = included.map(r => AssistantWorkspace.normalizeContextRef({ ...r, mode: 'fixed', included: true, origin: 'retrieval' })).filter(Boolean)
      if (!refs.length) {
        return { rows: [], dropped: 0, droppedReasons: [], parsed: true, needsReview: false, refs: [], receipt, model: '', note: '所选范围内没有检索到与问题相关的素材，未调用模型。' }
      }
      const built = AssistantRelation.buildRelationPrompt({ question: req.question, refs, projectTitle: project.title || project.name || '' })
      const raw = String(await streamText(ctx, { provider: body.provider, model: body.model, system: built.system, prompt: built.prompt }) || '').trim()
      const parsed = AssistantRelation.parseRelationRows(raw, refs)
      return { ...parsed, refs, receipt, model: String(body.model || ''), note: parsed.parsed ? '' : '模型没有按约定输出关系表，请重试。' }
    },

    async createAssistantArtifact(id, body) {
      const b = body && typeof body === 'object' ? body : {}
      return mutateWorkspace(id, b, doc => {
        const result = AssistantWorkspace.createAssistantArtifact(doc, { ...b, id: b.artifactId || b.id })
        // P2：关系表摘录必须能在所引来源片段里逐字找到（没有依据必须写「未找到直接依据」）
        const art = result.artifact
        if (art && art.type === 'relation_map') {
          const payload = art.payload && typeof art.payload === 'object' ? art.payload : {}
          const check = validateRelationRows(payload.rows, art.refs || [])
          if (!check.ok) throw workspaceHttpError('ASSISTANT_EXCERPT_INVALID', check.errors[0] || '关系表摘录未通过逐字校验', 400)
          art.payload = { ...payload, rows: check.rows, verifiedAt: new Date().toISOString() }
          // createAssistantArtifact 返回的 workspace 是规范化副本，必须同步更新其中的成果副本，
          // 否则 mutateWorkspace 落盘的是未校验 payload（重新加载后 verified / unsupported 丢失）。
          const savedArt = Array.isArray(result.workspace && result.workspace.artifacts)
            ? result.workspace.artifacts.find(a => a && a.id === art.id)
            : null
          if (savedArt) savedArt.payload = art.payload
        }
        return result
      })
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

  }
}
