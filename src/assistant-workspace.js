/**
 * R2：项目级 AI 工作区（projects/<pid>/ai-workspace.json）。
 *
 * 与旧 ai-threads.json 分开：旧文件是按 mode/scope 切段的聊天容器，本项目级文档承载
 * 会话、消息、每轮对象快照、实际送入的参考、成果与修改项。所有外部输入都在这里归一化；
 * 不改写、不迁移旧 ai-threads.json（由 API 以只读历史另取）。
 */
import { createHash, randomBytes } from 'node:crypto'

export const ASSISTANT_WORKSPACE_SCHEMA = 1
export const WORKSPACE_SESSIONS_LIMIT = 200   // B3-2：50 → 200（写整本书的对话量）
export const WORKSPACE_MESSAGES_LIMIT = 500   // B3-2：200 → 500
export const WORKSPACE_ARTIFACTS_LIMIT = 200
export const WORKSPACE_MESSAGE_CHARS_LIMIT = 12000
export const WORKSPACE_EXCERPT_CHARS_LIMIT = 4000
export const WORKSPACE_PAYLOAD_CHARS_LIMIT = 200000
export const WORKSPACE_TOTAL_CHARS_LIMIT = 8000000   // B3-2：300 万 → 800 万字符

export const WORKSPACE_OBJECT_KINDS = Object.freeze([
  'chapter', 'subtree', 'chapters', 'selection', 'note', 'note-group', 'full', 'project',
])
export const WORKSPACE_REF_TYPES = Object.freeze(['chapter', 'plan', 'outline', 'note', 'annotation', 'ref', 'refFulltext', 'fileChunk'])
export const WORKSPACE_REF_MODES = Object.freeze(['fixed', 'retrieved', 'omitted'])
export const WORKSPACE_REF_ORIGINS = Object.freeze(['object', 'pin', 'retrieval', 'read'])
export const WORKSPACE_PINS_LIMIT = 20
export const WORKSPACE_READ_REQUESTS_LIMIT = 3
// 批次 5 #10/#11：文献全文与「资料」下线后，助手不再能申请读取这两类材料（旧会话里的 refFulltext 引用仍保留为历史参考，只做题录预览）。
export const WORKSPACE_READABLE_KINDS = Object.freeze(['chapter', 'plan', 'note', 'annotation', 'ref'])
export const WORKSPACE_OMIT_REASONS = Object.freeze(['off', 'budget', 'duplicate', 'notRelevant', 'other'])
export const WORKSPACE_ARTIFACT_TYPES = Object.freeze([
  'answer', 'evidence_table', 'structure_proposal', 'work_draft', 'review_report', 'revision_proposal',
  'response_plan', 'research_gap', 'framework_compare', 'web_search', 'paper_card',
])
export const WORKSPACE_ARTIFACT_STATUSES = Object.freeze(['ready', 'applied', 'partially_applied', 'rejected', 'stale'])
export const WORKSPACE_ITEM_STATUSES = Object.freeze(['pending', 'accepted', 'rejected', 'applied', 'stale'])

export const WORKSPACE_ARTIFACT_LABELS = {
  answer: '回答分析',
  evidence_table: '证据表',
  structure_proposal: '结构提案',
  work_draft: '工作稿',
  review_report: '审阅报告',
  revision_proposal: '修改提案',
  response_plan: '审稿回应',
  research_gap: '研究缺口',
  framework_compare: '理论框架比较',
  web_search: '外部检索',
  paper_card: '文献摘要卡',
}
const ARTIFACT_TYPE_LABELS = WORKSPACE_ARTIFACT_LABELS

export class AssistantWorkspaceError extends Error {
  constructor(code, message, status = 400) {
    super(message)
    this.name = 'AssistantWorkspaceError'
    this.code = code
    this.status = status
  }
}

const cleanText = (value, max = 12000) => String(value == null ? '' : value)
  .replace(/\r\n/g, '\n').replace(/\u0000/g, '').slice(0, Math.max(0, Number(max) || 0))
const trimText = (value, max) => cleanText(value, max).trim()
const cleanId = (value, max = 160) => trimText(value, max)
const cleanIso = (value, fallback = '') => {
  const text = trimText(value, 64)
  const ms = Date.parse(text)
  return Number.isFinite(ms) ? new Date(ms).toISOString() : fallback
}
const sha256 = text => createHash('sha256').update(String(text == null ? '' : text)).digest('hex')
const nowIso = () => new Date().toISOString()
const idFor = prefix => `${prefix}_${Date.now().toString(36)}${randomBytes(3).toString('hex')}`

/** 只复制普通 JSON 值；拒绝原型键，限制深度 / 数组长度 / 单字符串长度，防止外部对象污染或无限增长。 */
function safeJsonValue(value, depth = 0) {
  if (value === null) return null
  if (typeof value === 'string') return cleanText(value, 20000)
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'boolean') return value
  if (!value || typeof value !== 'object' || depth > 8) return undefined
  if (Array.isArray(value)) {
    return value.slice(0, 500).map(v => {
      const out = safeJsonValue(v, depth + 1)
      return out === undefined ? null : out
    })
  }
  const out = {}
  for (const key of Object.keys(value).slice(0, 300)) {
    if (key === '__proto__' || key === 'prototype' || key === 'constructor') continue
    const v = safeJsonValue(value[key], depth + 1)
    if (v !== undefined) out[key] = v
  }
  return out
}

function safeObject(value) {
  const out = safeJsonValue(value, 0)
  return out && typeof out === 'object' && !Array.isArray(out) ? out : {}
}

function fitsPayload(value) {
  try { return JSON.stringify(value == null ? {} : value).length <= WORKSPACE_PAYLOAD_CHARS_LIMIT } catch { return false }
}

export function emptyAssistantWorkspace(now = nowIso()) {
  return { schema: ASSISTANT_WORKSPACE_SCHEMA, revision: 0, activeSessionId: '', updatedAt: '', sessions: [], artifacts: [] }
}

/** 对象快照：kind 是白名单；本体 / 选择 / 当时路径都可存，但服务端不执行其中的任何指令。 */
export function normalizeWorkspaceObject(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const kind = String(raw.kind || '')
  if (!WORKSPACE_OBJECT_KINDS.includes(kind)) return null
  const targetId = cleanId(raw.targetId ?? raw.id, 160)
  const targetIds = Array.isArray(raw.targetIds)
    ? [...new Set(raw.targetIds.map(x => cleanId(x, 160)).filter(Boolean))].slice(0, 100)
    : []
  const plural = kind === 'chapters' || kind === 'note-group'
  if (plural ? !targetIds.length : (kind === 'full' || kind === 'project' ? false : !targetId)) return null
  const out = {
    kind,
    targetId,
    targetIds,
    title: trimText(raw.title, 300),
    pathAtTime: trimText(raw.pathAtTime, 1000),
    baseFingerprint: trimText(raw.baseFingerprint, 160),
  }
  if (raw.selection && typeof raw.selection === 'object' && !Array.isArray(raw.selection)) {
    const start = Number(raw.selection.start)
    const end = Number(raw.selection.end)
    if (Number.isInteger(start) && Number.isInteger(end) && start >= 0 && end > start) {
      out.selection = {
        start,
        end,
        excerpt: cleanText(raw.selection.excerpt, WORKSPACE_EXCERPT_CHARS_LIMIT),
        occurrence: Number.isInteger(Number(raw.selection.occurrence)) ? Math.max(0, Number(raw.selection.occurrence)) : 0,
      }
    }
  }
  if (kind === 'selection' && !out.selection) return null
  return out
}

export function normalizeContextRef(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const sourceType = String(raw.sourceType || '')
  if (!WORKSPACE_REF_TYPES.includes(sourceType)) return null
  const sourceId = cleanId(raw.sourceId, 200)
  if (!sourceId) return null
  const chunkId = cleanId(raw.chunkId, 200)
  const excerpt = cleanText(raw.excerpt, WORKSPACE_EXCERPT_CHARS_LIMIT)
  if (!excerpt.trim()) return null
  const excerptHash = sha256(excerpt)
  let included = raw.included !== false
  let mode = WORKSPACE_REF_MODES.includes(raw.mode) ? raw.mode : 'fixed'
  if (!included || mode === 'omitted') { included = false; mode = 'omitted' }
  const omitReason = !included
    ? (WORKSPACE_OMIT_REASONS.includes(raw.omitReason) ? raw.omitReason : 'other')
    : ''
  const stableId = `ctx_${sha256(`${sourceType}|${sourceId}|${chunkId}|${excerptHash}`).slice(0, 20)}`
  const out = {
    id: cleanId(raw.id, 160) || stableId,
    sourceType,
    sourceId,
    chunkId,
    title: trimText(raw.title, 400),
    locator: trimText(raw.locator, 300),
    excerpt,
    excerptHash,
    chars: excerpt.length,
    mode,
    included,
    omitReason,
  }
  // 引用编号（included 的 1 起始序号，对应回答里的 [R#]）；旧数据没有该字段，客户端按 included 顺序回退编号。
  const citeIndex = Math.floor(Number(raw.citeIndex))
  if (included && Number.isFinite(citeIndex) && citeIndex >= 1 && citeIndex <= 100) out.citeIndex = citeIndex
  // B2：来源（object / pin / retrieval / read）；旧数据缺省按 mode 推断（fixed→object，其余→retrieval）。
  out.origin = WORKSPACE_REF_ORIGINS.includes(raw.origin) ? raw.origin : (mode === 'fixed' ? 'object' : 'retrieval')
  // 被预算截断的片段：truncated + 原文总字数（选区 / 长文）
  if (raw.truncated === true) {
    out.truncated = true
    const sourceChars = Math.floor(Number(raw.sourceChars))
    if (Number.isFinite(sourceChars) && sourceChars > excerpt.length) out.sourceChars = sourceChars
  }
  return out
}

/** 会话级「钉住」参考：只存定位信息（sourceType / sourceId / title / locator），原文每轮按当前内容重取。 */
export function normalizePinRef(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const sourceType = String(raw.sourceType || '')
  if (!WORKSPACE_READABLE_KINDS.includes(sourceType)) return null
  const sourceId = cleanId(raw.sourceId, 200)
  if (!sourceId) return null
  return {
    sourceType,
    sourceId,
    title: trimText(raw.title, 400),
    locator: trimText(raw.locator, 300),
  }
}

function normalizePinList(raw, { limit = WORKSPACE_PINS_LIMIT } = {}) {
  const out = []
  const seen = new Set()
  for (const r of Array.isArray(raw) ? raw : []) {
    const p = normalizePinRef(r)
    if (!p) continue
    const key = `${p.sourceType}|${p.sourceId}|${p.locator}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(p)
    if (out.length >= limit) break
  }
  return out
}

export function normalizeTurnSnapshot(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const object = normalizeWorkspaceObject(raw.object)
  if (!object) return null
  return { id: cleanId(raw.id, 160) || idFor('turn'), object }
}

function normalizeMessage(raw, now) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const role = raw.role === 'user' || raw.role === 'assistant' ? raw.role : ''
  if (!role) return null
  const status = ['done', 'error', 'aborted'].includes(raw.status) ? raw.status : 'done'
  const content = cleanText(raw.content, WORKSPACE_MESSAGE_CHARS_LIMIT)
  const error = role === 'assistant' && status === 'error' ? cleanText(raw.error, 1000) : ''
  if (!content.trim() && !(role === 'assistant' && error.trim())) return null
  const out = {
    id: cleanId(raw.id, 160) || idFor('msg'),
    role,
    at: cleanIso(raw.at, now),
    content,
    status,
  }
  const turn = normalizeTurnSnapshot(raw.turn)
  if (turn) {
    out.turn = turn
    out.turnId = cleanId(raw.turnId, 160) || turn.id
  } else if (cleanId(raw.turnId, 160)) out.turnId = cleanId(raw.turnId, 160)
  if (Array.isArray(raw.refs)) {
    const refs = raw.refs.map(normalizeContextRef).filter(Boolean).slice(0, 100)
    // 空数组也是一条回执：R4 无命中时用它表明「本次检索过且为 0 条」，区别于没有检索过的旧消息。
    out.refs = refs
  }
  if (Array.isArray(raw.artifactIds)) {
    const ids = [...new Set(raw.artifactIds.map(x => cleanId(x, 160)).filter(Boolean))].slice(0, 50)
    if (ids.length) out.artifactIds = ids
  }
  // B2-2：延伸阅读申请（wd-need）与状态；旧消息没有这两个字段。
  if (Array.isArray(raw.readRequests)) {
    const reqs = []
    const seenReq = new Set()
    for (const r of raw.readRequests) {
      if (!r || typeof r !== 'object') continue
      const kind = String(r.kind || '')
      const id = cleanId(r.id, 200)
      if (!WORKSPACE_READABLE_KINDS.includes(kind) || !id) continue
      const key = `${kind}|${id}|${r.locator || ''}`
      if (seenReq.has(key)) continue
      seenReq.add(key)
      reqs.push({ kind, id, locator: trimText(r.locator, 120), ...(trimText(r.question, 500) ? { question: trimText(r.question, 500) } : {}) })
      if (reqs.length >= WORKSPACE_READ_REQUESTS_LIMIT) break
    }
    if (reqs.length) {
      out.readRequests = reqs
      out.readState = ['pending', 'done', 'dismissed'].includes(raw.readState) ? raw.readState : 'pending'
      const rq = trimText(raw.readQuestion, 300)
      if (rq) out.readQuestion = rq
    }
  }
  if (raw.origin === 'read') out.origin = 'read'
  const editedAt = cleanIso(raw.editedAt)
  if (editedAt) out.editedAt = editedAt
  if (raw.model && typeof raw.model === 'object') {
    const provider = cleanId(raw.model.provider, 120)
    const model = cleanId(raw.model.model, 200)
    if (provider || model) out.model = { provider, model }
  }
  if (error) out.error = error
  return out
}

function normalizeArtifactItem(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const status = WORKSPACE_ITEM_STATUSES.includes(raw.status) ? raw.status : 'pending'
  const before = cleanText(raw.before, 12000)
  const after = cleanText(raw.after, 12000)
  const target = raw.target && typeof raw.target === 'object' && !Array.isArray(raw.target) ? safeObject(raw.target) : {}
  if (!Object.keys(target).length && !before && !after) return null
  const out = { id: cleanId(raw.id, 160) || idFor('item'), status, target, before, after }
  const reason = trimText(raw.reason, 1000)
  if (reason) out.reason = reason
  for (const key of ['evidenceIds', 'dependsOn']) {
    if (Array.isArray(raw[key])) {
      const xs = [...new Set(raw[key].map(x => cleanId(x, 160)).filter(Boolean))].slice(0, 100)
      if (xs.length) out[key] = xs
    }
  }
  return out
}

function normalizeArtifact(raw, now) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const type = String(raw.type || '')
  if (!WORKSPACE_ARTIFACT_TYPES.includes(type)) return null
  const sessionId = cleanId(raw.sessionId, 160)
  if (!sessionId) return null
  const payload = raw.payload && typeof raw.payload === 'object' && !Array.isArray(raw.payload) ? safeObject(raw.payload) : {}
  if (!fitsPayload(payload)) return null
  const base = raw.base && typeof raw.base === 'object' && !Array.isArray(raw.base) ? safeObject(raw.base) : {}
  const out = {
    id: cleanId(raw.id, 160) || idFor('art'),
    sessionId,
    type,
    title: trimText(raw.title, 300) || ARTIFACT_TYPE_LABELS[type],
    schemaVersion: 1,
    version: Math.max(1, Math.floor(Number(raw.version) || 1)),
    status: WORKSPACE_ARTIFACT_STATUSES.includes(raw.status) ? raw.status : 'ready',
    createdAt: cleanIso(raw.createdAt, now),
    updatedAt: cleanIso(raw.updatedAt, now),
    base,
    payload,
  }
  if (Array.isArray(raw.refs)) {
    const refs = raw.refs.map(normalizeContextRef).filter(Boolean).slice(0, 100)
    if (refs.length) out.refs = refs
  }
  if (Array.isArray(raw.items)) {
    const seen = new Set()
    const items = []
    for (const item of raw.items) {
      const it = normalizeArtifactItem(item)
      if (!it || seen.has(it.id)) continue
      seen.add(it.id)
      items.push(it)
      if (items.length >= 100) break
    }
    if (items.length) out.items = items
  }
  return out
}

function workspaceCharCount(doc) {
  let total = 0
  for (const s of doc.sessions) for (const m of s.messages) {
    total += m.content.length + (m.error ? m.error.length : 0)
    for (const r of m.refs || []) total += r.excerpt.length
  }
  for (const a of doc.artifacts) {
    try { total += JSON.stringify(a.payload).length } catch { /* ignore */ }
  }
  return total
}

function recentFirstByUpdatedAt(list) {
  return [...list].sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')) || String(b.id).localeCompare(String(a.id)))
}

/** 归一化整份工作区。坏条目被丢弃而不是扩散；无效 activeSessionId 回落第一条会话。 */
export function normalizeAssistantWorkspace(raw, { now = nowIso() } = {}) {
  const base = emptyAssistantWorkspace(now)
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base
  const revision = Number.isFinite(Number(raw.revision)) && Number(raw.revision) >= 0 ? Math.floor(Number(raw.revision)) : 0
  let sessions = []
  const seenSessions = new Set()
  for (const rs of Array.isArray(raw.sessions) ? raw.sessions : []) {
    if (!rs || typeof rs !== 'object' || Array.isArray(rs)) continue
    const id = cleanId(rs.id, 160)
    if (!id || seenSessions.has(id)) continue
    seenSessions.add(id)
    const createdAt = cleanIso(rs.createdAt, now)
    const messages = []
    const seenMessages = new Set()
    for (const rm of Array.isArray(rs.messages) ? rs.messages : []) {
      const m = normalizeMessage(rm, now)
      if (!m || seenMessages.has(m.id)) continue
      seenMessages.add(m.id)
      messages.push(m)
    }
    const sessionOut = {
      id,
      title: trimText(rs.title, 120) || '新对话',
      createdAt,
      updatedAt: cleanIso(rs.updatedAt, createdAt),
      messages: messages.slice(-WORKSPACE_MESSAGES_LIMIT),
    }
    const pins = normalizePinList(rs.pins)
    if (pins.length) sessionOut.pins = pins
    if (rs.pinned === true) sessionOut.pinned = true
    sessions.push(sessionOut)
  }
  if (sessions.length > WORKSPACE_SESSIONS_LIMIT) {
    // B3-2：超出上限时星标会话优先保留（免于按时间淘汰），其余按最近更新补足名额
    const pinned = recentFirstByUpdatedAt(sessions.filter(s => s.pinned === true))
    const rest = recentFirstByUpdatedAt(sessions.filter(s => s.pinned !== true))
    const keep = new Set([...pinned, ...rest].slice(0, WORKSPACE_SESSIONS_LIMIT).map(s => s.id))
    sessions = sessions.filter(s => keep.has(s.id))
  }
  const knownSessions = new Set(sessions.map(s => s.id))
  const seenArtifacts = new Set()
  let artifacts = []
  for (const ra of Array.isArray(raw.artifacts) ? raw.artifacts : []) {
    const a = normalizeArtifact(ra, now)
    if (!a || !knownSessions.has(a.sessionId) || seenArtifacts.has(a.id)) continue
    seenArtifacts.add(a.id)
    artifacts.push(a)
  }
  if (artifacts.length > WORKSPACE_ARTIFACTS_LIMIT) {
    const keep = new Set(recentFirstByUpdatedAt(artifacts).slice(0, WORKSPACE_ARTIFACTS_LIMIT).map(a => a.id))
    artifacts = artifacts.filter(a => keep.has(a.id))
  }
  let activeSessionId = cleanId(raw.activeSessionId, 160)
  if (!knownSessions.has(activeSessionId)) activeSessionId = sessions.length ? recentFirstByUpdatedAt(sessions)[0].id : ''
  let doc = {
    schema: ASSISTANT_WORKSPACE_SCHEMA,
    revision,
    activeSessionId,
    updatedAt: cleanIso(raw.updatedAt, ''),
    sessions,
    artifacts,
  }
  // 总字符预算：超限从最旧的「非星标」会话开始丢（连带其成果）；星标会话不淘汰，极端输入也不无限膨胀。
  if (workspaceCharCount(doc) > WORKSPACE_TOTAL_CHARS_LIMIT) {
    const byAge = [...sessions].filter(s => s.pinned !== true).sort((a, b) => String(a.updatedAt).localeCompare(String(b.updatedAt)))
    for (const s of byAge) {
      if (workspaceCharCount(doc) <= WORKSPACE_TOTAL_CHARS_LIMIT) break
      doc.sessions = doc.sessions.filter(x => x.id !== s.id)
      doc.artifacts = doc.artifacts.filter(a => a.sessionId !== s.id)
    }
    if (!doc.sessions.some(s => s.id === doc.activeSessionId)) doc.activeSessionId = doc.sessions.length ? recentFirstByUpdatedAt(doc.sessions)[0].id : ''
  }
  return doc
}

function fail(code, message, status = 400) { throw new AssistantWorkspaceError(code, message, status) }
function fresh(doc, at) { return { ...doc, revision: doc.revision + 1, updatedAt: at || nowIso() } }
function sessionIndex(doc, id) { return doc.sessions.findIndex(s => s.id === id) }

export function createAssistantSession(workspace, opts = {}, { id, now = nowIso() } = {}) {
  const doc = normalizeAssistantWorkspace(workspace, { now })
  if (doc.sessions.length >= WORKSPACE_SESSIONS_LIMIT) fail('ASSISTANT_WORKSPACE_SESSION_LIMIT', `最多保留 ${WORKSPACE_SESSIONS_LIMIT} 个会话`, 409)
  const at = cleanIso(opts.at, now)
  const sid = cleanId(opts.id, 160) || cleanId(id, 160) || idFor('as')
  if (doc.sessions.some(s => s.id === sid)) fail('ASSISTANT_SESSION_EXISTS', '会话已存在', 409)
  const session = { id: sid, title: trimText(opts.title, 120) || '新对话', createdAt: at, updatedAt: at, messages: [] }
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
  if (!hasTitle && !hasActive && !hasPins && !hasPinned) fail('ASSISTANT_SESSION_PATCH_EMPTY', '没有可更新的会话字段')
  if (hasTitle && !String(patch.title || '').trim()) fail('ASSISTANT_SESSION_TITLE_EMPTY', '会话标题不能为空')
  if (hasPinned && typeof patch.pinned !== 'boolean') fail('ASSISTANT_SESSION_PINNED_INVALID', '星标必须是布尔值')
  let pins = null
  if (hasPins) {
    if (!Array.isArray(patch.pins)) fail('ASSISTANT_PINS_INVALID', '钉住参考必须是数组')
    pins = normalizePinList(patch.pins, { limit: WORKSPACE_PINS_LIMIT + 1 })
    if (pins.length > WORKSPACE_PINS_LIMIT) fail('ASSISTANT_PINS_LIMIT', `每个会话最多钉住 ${WORKSPACE_PINS_LIMIT} 条参考`, 409)
  }
  const at = now
  const next = fresh(doc, at)
  if (hasTitle) next.sessions[i].title = trimText(patch.title, 120)
  if (hasPins) {
    if (pins.length) next.sessions[i].pins = pins
    else delete next.sessions[i].pins
  }
  if (hasPinned) {
    if (patch.pinned) next.sessions[i].pinned = true
    else delete next.sessions[i].pinned
  }
  // 星标 / 切换激活不改 updatedAt（不因星标改变列表时间顺序）；改名才刷新
  if (hasTitle) next.sessions[i].updatedAt = at
  if (hasActive) {
    if (patch.active) next.activeSessionId = sid
    else if (next.activeSessionId === sid) next.activeSessionId = ''
  }
  return normalizeAssistantWorkspace(next, { now: at })
}

export function setActiveAssistantSession(workspace, sid, { now = nowIso() } = {}) {
  return updateAssistantSession(workspace, sid, { active: true }, { now })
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
