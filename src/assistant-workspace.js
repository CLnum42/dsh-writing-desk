import {
  AssistantWorkspaceError, WORKSPACE_SESSIONS_LIMIT, WORKSPACE_MESSAGES_LIMIT, WORKSPACE_ARTIFACTS_LIMIT,
  WORKSPACE_MESSAGE_CHARS_LIMIT, WORKSPACE_ARTIFACT_STATUSES, WORKSPACE_PINS_LIMIT,
  WORKSPACE_SCOPE_LIMIT, WORKSPACE_SCOPE_READ_LIMIT,
  cleanText, trimText, cleanId, cleanIso, nowIso, idFor, safeObject, fitsPayload, recentFirstByUpdatedAt,
  normalizeAssistantWorkspace, normalizeArtifact, normalizeArtifactItem, normalizeMessage, normalizePinList, normalizeScope,
  normalizeContextPresets, WORKSPACE_CONTEXT_PRESETS_LIMIT, normalizeWorkspaceObject,
} from './assistant-workspace-schema.js'

export * from './assistant-workspace-schema.js'

function fail(code, message, status = 400) { throw new AssistantWorkspaceError(code, message, status) }
function fresh(doc, at) { return { ...doc, revision: doc.revision + 1, updatedAt: at || nowIso() } }
function sessionIndex(doc, id) { return doc.sessions.findIndex(s => s.id === id) }

/** 校验并归一化会话范围（scope）入参；null 表示清空范围。总量与精读上限超限时明确报错。 */
export function normalizeScopePatch(raw) {
  if (raw == null) return null
  if (typeof raw !== 'object' || Array.isArray(raw)) fail('ASSISTANT_SCOPE_INVALID', '范围格式无效')
  const rawItems = Array.isArray(raw.items) ? raw.items : []
  if (rawItems.length > WORKSPACE_SCOPE_LIMIT) fail('ASSISTANT_SCOPE_LIMIT', `每个会话最多选 ${WORKSPACE_SCOPE_LIMIT} 项范围`, 409)
  const readKeys = new Set()
  for (const x of rawItems) {
    if (!x || typeof x !== 'object' || x.role !== 'read') continue
    const kind = String(x.kind || x.sourceType || '')
    const id = cleanId(x.id ?? x.sourceId, 200)
    if (kind && id) readKeys.add(`${kind}|${id}`)
  }
  if (readKeys.size > WORKSPACE_SCOPE_READ_LIMIT) fail('ASSISTANT_SCOPE_READ_LIMIT', `「每轮都读」最多 ${WORKSPACE_SCOPE_READ_LIMIT} 项，其余请设为「按问题查找」`, 409)
  const scope = normalizeScope(raw)
  if (rawItems.length && !scope) fail('ASSISTANT_SCOPE_INVALID', '范围条目无效（类型或 id 不合法）')
  return scope
}

export function createAssistantSession(workspace, opts = {}, { id, now = nowIso() } = {}) {
  const doc = normalizeAssistantWorkspace(workspace, { now })
  if (doc.sessions.length >= WORKSPACE_SESSIONS_LIMIT) fail('ASSISTANT_WORKSPACE_SESSION_LIMIT', `最多保留 ${WORKSPACE_SESSIONS_LIMIT} 个会话`, 409)
  const at = cleanIso(opts.at, now)
  const sid = cleanId(opts.id, 160) || cleanId(id, 160) || idFor('as')
  if (doc.sessions.some(s => s.id === sid)) fail('ASSISTANT_SESSION_EXISTS', '会话已存在', 409)
  const scope = opts.scope != null ? normalizeScopePatch(opts.scope) : null
  const hasContext = Object.prototype.hasOwnProperty.call(opts, 'context')
  if (hasContext && (!opts.context || typeof opts.context !== 'object' || Array.isArray(opts.context))) fail('ASSISTANT_CONTEXT_INVALID', '上下文开关格式无效')
  const contextOptions = hasContext ? {
    writing: opts.context.writing !== false,
    webSearch: opts.context.webSearch === true,
  } : null
  let sessionObject = null
  if (opts.object != null) {
    sessionObject = normalizeWorkspaceObject(opts.object)
    if (!sessionObject) fail('ASSISTANT_OBJECT_INVALID', '写作上下文对象无效')
  }
  const session = {
    id: sid, title: trimText(opts.title, 120) || '新对话', createdAt: at, updatedAt: at, messages: [],
    ...(scope ? { scope } : {}),
    ...(contextOptions ? { contextOptions } : {}),
    ...(sessionObject ? { object: sessionObject } : {}),
  }
  const next = fresh(doc, at)
  next.sessions = [...doc.sessions, session]
  if (opts.activate !== false) next.activeSessionId = sid
  return { workspace: normalizeAssistantWorkspace(next, { now: at }), session }
}

export function updateAssistantSession(workspace, sid, patch = {}, { now = nowIso() } = {}) {
  const doc = normalizeAssistantWorkspace(workspace, { now })
  const i = sessionIndex(doc, sid)
  if (i < 0) fail('ASSISTANT_SESSION_NOT_FOUND', '会话不存在', 404)
  const hasTitle = Object.prototype.hasOwnProperty.call(patch, 'title')
  const hasActive = Object.prototype.hasOwnProperty.call(patch, 'active')
  const hasPins = Object.prototype.hasOwnProperty.call(patch, 'pins')
  const hasPinned = Object.prototype.hasOwnProperty.call(patch, 'pinned')
  const hasScope = Object.prototype.hasOwnProperty.call(patch, 'scope')
  const hasContext = Object.prototype.hasOwnProperty.call(patch, 'context')
  const hasObject = Object.prototype.hasOwnProperty.call(patch, 'object')
  if (!hasTitle && !hasActive && !hasPins && !hasPinned && !hasScope && !hasContext && !hasObject) fail('ASSISTANT_SESSION_PATCH_EMPTY', '没有可更新的会话字段')
  let sessionObject = null
  if (hasObject && patch.object != null) {
    sessionObject = normalizeWorkspaceObject(patch.object)
    if (!sessionObject) fail('ASSISTANT_OBJECT_INVALID', '写作上下文对象无效')
  }
  if (hasContext && (!patch.context || typeof patch.context !== 'object' || Array.isArray(patch.context))) fail('ASSISTANT_CONTEXT_INVALID', '上下文开关格式无效')
  if (hasTitle && !String(patch.title || '').trim()) fail('ASSISTANT_SESSION_TITLE_EMPTY', '会话标题不能为空')
  if (hasPinned && typeof patch.pinned !== 'boolean') fail('ASSISTANT_SESSION_PINNED_INVALID', '星标必须是布尔值')
  let pins = null
  if (hasPins) {
    if (!Array.isArray(patch.pins)) fail('ASSISTANT_PINS_INVALID', '钉住参考必须是数组')
    pins = normalizePinList(patch.pins, { limit: WORKSPACE_PINS_LIMIT + 1 })
    if (pins.length > WORKSPACE_PINS_LIMIT) fail('ASSISTANT_PINS_LIMIT', `每个会话最多钉住 ${WORKSPACE_PINS_LIMIT} 条参考`, 409)
  }
  const scope = hasScope ? normalizeScopePatch(patch.scope) : null
  const at = now
  const next = fresh(doc, at)
  if (hasTitle) next.sessions[i].title = trimText(patch.title, 120)
  if (hasPins) {
    if (pins.length) next.sessions[i].pins = pins
    else delete next.sessions[i].pins
  }
  // 范围（scope）是新口径：保存范围时顺手清掉旧版 pins（旧钉住由客户端先并入范围再提交）
  if (hasScope) {
    if (scope) next.sessions[i].scope = scope
    else delete next.sessions[i].scope
    delete next.sessions[i].pins
  }
  if (hasPinned) {
    if (patch.pinned) next.sessions[i].pinned = true
    else delete next.sessions[i].pinned
  }
  if (hasObject) {
    if (sessionObject) next.sessions[i].object = sessionObject
    else delete next.sessions[i].object
  }
  if (hasContext) {
    const cur = next.sessions[i].contextOptions || { writing: true, webSearch: false }
    next.sessions[i].contextOptions = {
      writing: Object.prototype.hasOwnProperty.call(patch.context, 'writing') ? patch.context.writing !== false : cur.writing !== false,
      webSearch: Object.prototype.hasOwnProperty.call(patch.context, 'webSearch') ? patch.context.webSearch === true : cur.webSearch === true,
    }
  }
  // 星标 / 切换激活不改 updatedAt（不因星标改变列表时间顺序）；改名才刷新
  if (hasTitle) next.sessions[i].updatedAt = at
  if (hasActive) {
    if (patch.active) next.activeSessionId = sid
    else if (next.activeSessionId === sid) next.activeSessionId = ''
  }
  return normalizeAssistantWorkspace(next, { now: at })
}

export function deleteAssistantSession(workspace, sid, { now = nowIso() } = {}) {
  const doc = normalizeAssistantWorkspace(workspace, { now })
  if (sessionIndex(doc, sid) < 0) fail('ASSISTANT_SESSION_NOT_FOUND', '会话不存在', 404)
  const next = fresh(doc, now)
  next.sessions = doc.sessions.filter(s => s.id !== sid)
  next.artifacts = doc.artifacts.filter(a => a.sessionId !== sid)
  if (next.activeSessionId === sid) next.activeSessionId = next.sessions.length ? recentFirstByUpdatedAt(next.sessions)[0].id : ''
  return normalizeAssistantWorkspace(next, { now })
}

/** 保存上下文预设（同名覆盖 / 带 id 更新）；预览与范围共用 normalizeScopePatch 校验。 */
export function saveContextPreset(workspace, raw = {}, { now = nowIso() } = {}) {
  const doc = normalizeAssistantWorkspace(workspace, { now })
  const scope = normalizeScopePatch(raw.scope)
  if (!scope) fail('ASSISTANT_PRESET_EMPTY', '预设里没有可保存的范围条目')
  const name = trimText(raw.name, 60)
  if (!name) fail('ASSISTANT_PRESET_NAME_EMPTY', '预设名称不能为空')
  const list = Array.isArray(doc.contextPresets) ? [...doc.contextPresets] : []
  const id = cleanId(raw.id, 160)
  let i = id ? list.findIndex(p => p.id === id) : list.findIndex(p => p.name === name)
  if (i < 0) {
    if (list.length >= WORKSPACE_CONTEXT_PRESETS_LIMIT) fail('ASSISTANT_PRESET_LIMIT', `最多保存 ${WORKSPACE_CONTEXT_PRESETS_LIMIT} 个上下文预设`, 409)
    const preset = { id: id || idFor('cp'), name, updatedAt: now, scope }
    list.push(preset)
    const next = fresh(doc, now)
    next.contextPresets = list
    return { workspace: normalizeAssistantWorkspace(next, { now }), preset }
  }
  const preset = { ...list[i], name, updatedAt: now, scope }
  if (id) preset.id = id
  list[i] = preset
  const next = fresh(doc, now)
  next.contextPresets = list
  return { workspace: normalizeAssistantWorkspace(next, { now }), preset }
}

export function deleteContextPreset(workspace, presetId, { now = nowIso() } = {}) {
  const doc = normalizeAssistantWorkspace(workspace, { now })
  const id = cleanId(presetId, 160)
  const list = Array.isArray(doc.contextPresets) ? doc.contextPresets : []
  if (!id || !list.some(p => p.id === id)) fail('ASSISTANT_PRESET_NOT_FOUND', '预设不存在', 404)
  const next = fresh(doc, now)
  const rest = list.filter(p => p.id !== id)
  if (rest.length) next.contextPresets = rest
  else delete next.contextPresets
  return normalizeAssistantWorkspace(next, { now })
}

export { normalizeContextPresets }

export function appendAssistantMessage(workspace, sid, rawMessage, { now = nowIso() } = {}) {
  const doc = normalizeAssistantWorkspace(workspace, { now })
  const i = sessionIndex(doc, sid)
  if (i < 0) fail('ASSISTANT_SESSION_NOT_FOUND', '会话不存在', 404)
  const msg = normalizeMessage(rawMessage && { ...rawMessage, id: rawMessage.id || idFor('msg'), at: rawMessage.at || now }, now)
  if (!msg) fail('ASSISTANT_MESSAGE_INVALID', '消息角色或内容无效')
  const next = fresh(doc, msg.at)
  const cur = doc.sessions[i]
  next.sessions[i] = { ...cur, updatedAt: msg.at, messages: [...cur.messages, msg].slice(-WORKSPACE_MESSAGES_LIMIT) }
  // B3：自动标题——会话标题仍是默认「新对话」且这是第一条用户消息时，用问题前 24 字作标题（不调模型，作者可改）
  if (msg.role === 'user' && (!trimText(cur.title) || cur.title === '新对话') && !cur.messages.some(m => m.role === 'user')) {
    const auto = trimText(String(msg.content || '').replace(/\s+/g, ' ').trim(), 24)
    if (auto) next.sessions[i].title = auto
  }
  return { workspace: normalizeAssistantWorkspace(next, { now }), message: msg }
}

/** 更新单条消息的受限字段（B2-2：阅读申请处理状态；readState 只允许 pending / done / dismissed）。 */
export function updateAssistantMessage(workspace, sid, mid, patch = {}, { now = nowIso() } = {}) {
  const doc = normalizeAssistantWorkspace(workspace, { now })
  const i = sessionIndex(doc, sid)
  if (i < 0) fail('ASSISTANT_SESSION_NOT_FOUND', '会话不存在', 404)
  const mi = doc.sessions[i].messages.findIndex(m => m.id === mid)
  if (mi < 0) fail('ASSISTANT_MESSAGE_NOT_FOUND', '消息不存在', 404)
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) fail('ASSISTANT_MESSAGE_PATCH_INVALID', '消息更新无效')
  const cur = doc.sessions[i].messages[mi]
  const merged = { ...cur }
  let changed = false
  if (Object.prototype.hasOwnProperty.call(patch, 'readState')) {
    if (!['pending', 'done', 'dismissed'].includes(patch.readState)) fail('ASSISTANT_READ_STATE_INVALID', '阅读申请状态无效')
    if (!cur.readRequests || !cur.readRequests.length) fail('ASSISTANT_READ_NOT_FOUND', '这条消息没有阅读申请', 400)
    merged.readState = patch.readState
    changed = true
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'content')) {
    const content = cleanText(patch.content, WORKSPACE_MESSAGE_CHARS_LIMIT)
    if (!content.trim()) fail('ASSISTANT_MESSAGE_EMPTY', '消息内容不能为空')
    merged.content = content
    merged.editedAt = cleanIso(patch.at, now)
    changed = true
  }
  if (!changed) fail('ASSISTANT_MESSAGE_PATCH_EMPTY', '没有可更新的消息字段')
  const next = fresh(doc, now)
  next.sessions[i].messages[mi] = normalizeMessage(merged, now)
  next.sessions[i].updatedAt = now
  return { workspace: normalizeAssistantWorkspace(next, { now }), message: next.sessions[i].messages[mi] }
}

/** B3：删除单条消息（不级联删除其他消息；删后会话保留，可继续用）。 */
export function deleteAssistantMessage(workspace, sid, mid, { now = nowIso() } = {}) {
  const doc = normalizeAssistantWorkspace(workspace, { now })
  const i = sessionIndex(doc, sid)
  if (i < 0) fail('ASSISTANT_SESSION_NOT_FOUND', '会话不存在', 404)
  const mi = doc.sessions[i].messages.findIndex(m => m.id === mid)
  if (mi < 0) fail('ASSISTANT_MESSAGE_NOT_FOUND', '消息不存在', 404)
  const next = fresh(doc, now)
  next.sessions[i] = { ...doc.sessions[i], updatedAt: now, messages: doc.sessions[i].messages.filter(m => m.id !== mid) }
  return { workspace: normalizeAssistantWorkspace(next, { now }), deletedMessageId: mid }
}


/** 根据成果项状态派生成果的汇总状态。单项已应用而仍有待处理项 → partially_applied。 */
export function deriveArtifactStatus(items) {
  const xs = Array.isArray(items) ? items.map(x => x && x.status).filter(Boolean) : []
  if (!xs.length) return 'ready'
  if (xs.some(x => x === 'stale')) return 'stale'
  if (xs.every(x => x === 'applied')) return 'applied'
  if (xs.some(x => x === 'applied')) return 'partially_applied'
  if (xs.every(x => x === 'rejected')) return 'rejected'
  return 'ready'
}

export function createAssistantArtifact(workspace, raw, { now = nowIso() } = {}) {
  const doc = normalizeAssistantWorkspace(workspace, { now })
  if (!raw || typeof raw !== 'object') fail('ASSISTANT_ARTIFACT_INVALID', '成果结构无效')
  if (!doc.sessions.some(s => s.id === raw.sessionId)) fail('ASSISTANT_SESSION_NOT_FOUND', '成果所属会话不存在', 404)
  if (doc.artifacts.length >= WORKSPACE_ARTIFACTS_LIMIT) fail('ASSISTANT_WORKSPACE_ARTIFACT_LIMIT', `最多保留 ${WORKSPACE_ARTIFACTS_LIMIT} 个成果`, 409)
  const art0 = normalizeArtifact({ ...raw, id: raw.id || idFor('art'), createdAt: raw.createdAt || now, updatedAt: raw.updatedAt || now }, now)
  if (!art0) fail('ASSISTANT_ARTIFACT_INVALID', '成果类型、会话或 payload 无效')
  if (doc.artifacts.some(a => a.id === art0.id)) fail('ASSISTANT_ARTIFACT_EXISTS', '成果已存在', 409)
  const art = { ...art0 }
  if (Array.isArray(raw.items) && raw.items.length) {
    // 未显式指定状态时，按条目状态派生；显式 stale/rejected 等仍由调用方负责。
    if (!raw.status) art.status = deriveArtifactStatus(art.items)
  }
  const next = fresh(doc, now)
  next.artifacts = [...doc.artifacts, art]
  const si = sessionIndex(next, art.sessionId)
  if (si >= 0) next.sessions[si] = { ...next.sessions[si], updatedAt: now }
  return { workspace: normalizeAssistantWorkspace(next, { now }), artifact: art }
}

export function updateAssistantArtifact(workspace, aid, patch = {}, { now = nowIso() } = {}) {
  const doc = normalizeAssistantWorkspace(workspace, { now })
  const i = doc.artifacts.findIndex(a => a.id === aid)
  if (i < 0) fail('ASSISTANT_ARTIFACT_NOT_FOUND', '成果不存在', 404)
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) fail('ASSISTANT_ARTIFACT_INVALID', '成果更新无效')
  const next = fresh(doc, now)
  const cur = doc.artifacts[i]
  const merged = { ...cur, updatedAt: now }
  if (Object.prototype.hasOwnProperty.call(patch, 'title')) {
    const title = trimText(patch.title, 300)
    if (!title) fail('ASSISTANT_ARTIFACT_TITLE_EMPTY', '成果标题不能为空')
    merged.title = title
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'status')) {
    if (!WORKSPACE_ARTIFACT_STATUSES.includes(patch.status)) fail('ASSISTANT_ARTIFACT_STATUS_INVALID', '成果状态无效')
    merged.status = patch.status
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'payload')) {
    if (!patch.payload || typeof patch.payload !== 'object' || Array.isArray(patch.payload)) fail('ASSISTANT_ARTIFACT_PAYLOAD_INVALID', '成果 payload 必须是对象')
    const payload = safeObject(patch.payload)
    if (!fitsPayload(payload)) fail('ASSISTANT_ARTIFACT_PAYLOAD_TOO_LARGE', '成果 payload 超过大小上限', 413)
    merged.payload = payload
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'items')) {
    if (!Array.isArray(patch.items)) fail('ASSISTANT_ARTIFACT_ITEMS_INVALID', '成果 items 必须是数组')
    const items = patch.items.map(normalizeArtifactItem).filter(Boolean).slice(0, 100)
    merged.items = items
    if (!Object.prototype.hasOwnProperty.call(patch, 'status')) merged.status = deriveArtifactStatus(items)
  }
  merged.version = Math.max(1, (Number(cur.version) || 1) + 1)
  const art = normalizeArtifact(merged, now)
  if (!art) fail('ASSISTANT_ARTIFACT_INVALID', '更新后的成果无效')
  next.artifacts[i] = art
  return { workspace: normalizeAssistantWorkspace(next, { now }), artifact: art }
}

export function deleteAssistantArtifact(workspace, aid, { now = nowIso() } = {}) {
  const doc = normalizeAssistantWorkspace(workspace, { now })
  if (!doc.artifacts.some(a => a.id === aid)) fail('ASSISTANT_ARTIFACT_NOT_FOUND', '成果不存在', 404)
  const next = fresh(doc, now)
  next.artifacts = doc.artifacts.filter(a => a.id !== aid)
  return normalizeAssistantWorkspace(next, { now })
}

export function workspaceSummary(workspace) {
  const doc = normalizeAssistantWorkspace(workspace)
  return {
    schema: doc.schema,
    revision: doc.revision,
    activeSessionId: doc.activeSessionId,
    updatedAt: doc.updatedAt,
    sessionCount: doc.sessions.length,
    artifactCount: doc.artifacts.length,
    sessions: recentFirstByUpdatedAt(doc.sessions).map(s => ({
      id: s.id, title: s.title, createdAt: s.createdAt, updatedAt: s.updatedAt, messageCount: s.messages.length,
    })),
  }
}

