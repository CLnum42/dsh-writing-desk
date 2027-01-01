/**
 * AI 任务记录（项目级 ai-tasks.json）。
 *
 * 每次调模型（streamText）都在请求的异步上下文里记一条：用了哪个模型、多久、成功与否、
 * 提示词与回复的截断正文、作用域（章节 / 笔记）与任务类型（生成 / 修订 / 检查 / 摘要 …）。
 * 记录只在本机项目数据里，不进版本快照；用于「AI 任务记录」独立页面。
 *
 * 预算：每条最多 200 条、全部文本合计约 1.2M 字符；先截断单字段，再按时间从旧到新裁剪。
 * 任何记录失败都不能影响 AI 主流程（所有写入 try/catch）。
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { genId } from './store.js'

export const AI_TASKS_SCHEMA = 1
export const AI_TASK_LIMIT = 200
export const AI_TASK_TOTAL_CHARS_LIMIT = 1200000
export const AI_TASK_PROMPT_CHARS = 8000
export const AI_TASK_SYSTEM_CHARS = 2000
export const AI_TASK_RESPONSE_CHARS = 8000
export const AI_TASK_ERROR_CHARS = 500

/** 路由名 → 可读任务类型。只有这些路由会建立任务上下文（都是会调用模型的处理器）。 */
export const AI_TASK_LABELS = {
  generateChapter: '生成章节正文',
  revise: '选段改写',
  assistantChat: 'AI 对话',
  chapterAudit: '检查本节',
  chapterPlan: 'AI 规划',
  outlineAudit: '检查大纲',
  auditManuscript: 'AI 审读',
  summarizeNoteAi: '笔记摘要',
  suggestNoteLinks: '建议挂到章节',
  noteKeypoints: '笔记要点',
  suggestNotesClassify: '批量建议归类',
  readingSummary: '批注合并为阅读小结',
  chapterInsights: '章节要点（旧）',
  extractStyleProfile: '规范档案提取',
  reviewerResponseLetter: '审稿回应',
  generateProjectMeta: '生成摘要与关键词',
  assistantDigest: '整理素材',
  assistantDraft: '起草本节',
  writingAiPreview: 'AI 写作',
}

const CHAPTER_SCOPED = new Set(['generateChapter', 'chapterAudit', 'chapterPlan', 'chapterInsights'])
const NOTE_SCOPED = new Set(['summarizeNoteAi', 'suggestNoteLinks', 'noteKeypoints'])

const textOf = value => String(value == null ? '' : value).replace(/\r\n/g, '\n').replace(/\u0000/g, '')

export function clipAiTaskText(value, max) {
  const s = textOf(value)
  const n = Math.max(1, Number(max) || 1)
  if (s.length <= n) return s
  return s.slice(0, n) + `…（已截断，原文共 ${s.length} 字）`
}

function cleanId(value) {
  return textOf(value).trim().slice(0, 120)
}

function cleanIso(value) {
  const ms = Date.parse(textOf(value))
  return Number.isFinite(ms) ? new Date(ms).toISOString() : ''
}

function cleanScope(raw) {
  const out = {}
  if (!raw || typeof raw !== 'object') return out
  for (const key of ['chapterId', 'chapterTitle', 'noteId', 'noteTitle', 'mode']) {
    if (typeof raw[key] === 'string' && raw[key].trim()) out[key] = textOf(raw[key]).trim().slice(0, 300)
  }
  return out
}

function cleanWriting(raw) {
  if (!raw || typeof raw !== 'object') return undefined
  const out = {}
  for (const key of ['actionId', 'targetKind', 'sourceKind', 'targetId', 'applyMode']) {
    if (typeof raw[key] === 'string' && raw[key].trim()) out[key] = textOf(raw[key]).trim().slice(0, 160)
  }
  if (typeof raw.appliedAt === 'string') out.appliedAt = cleanIso(raw.appliedAt)
  if (typeof raw.undoneAt === 'string') out.undoneAt = cleanIso(raw.undoneAt)
  return Object.keys(out).length ? out : undefined
}

/** 规范化单条任务；缺 id / 时间 / 类型的记录直接丢弃。 */
export function normalizeAiTask(raw) {
  if (!raw || typeof raw !== 'object') return null
  const route = cleanId(raw.route)
  const label = textOf(raw.label).trim().slice(0, 80) || AI_TASK_LABELS[route] || ''
  if (!route || !label || !AI_TASK_LABELS[route]) return null
  const at = cleanIso(raw.at)
  if (!at) return null
  const status = raw.status === 'error' || raw.status === 'aborted' ? raw.status : 'ok'
  // 「AI 对话历史随项目保存」关闭时，任务记录只保留调用元数据；正文 / 提示词 / 回答不再落盘。
  // contentRedacted 是服务端生成的标记；归一化时再清空一次，避免旧记录或手改文件把内容带回来。
  const contentRedacted = raw.contentRedacted === true
  const prompt = contentRedacted ? '' : textOf(raw.prompt)
  const response = contentRedacted ? '' : textOf(raw.response)
  const system = contentRedacted ? '' : textOf(raw.system)
  const error = contentRedacted ? '' : textOf(raw.error)
  return {
    id: cleanId(raw.id) || genId('at'),
    at,
    route,
    label,
    status,
    provider: textOf(raw.provider).trim().slice(0, 120),
    model: textOf(raw.model).trim().slice(0, 200),
    durationMs: Math.max(0, Math.round(Number(raw.durationMs) || 0)),
    promptChars: Math.max(0, Math.round(Number(raw.promptChars) || prompt.length)),
    responseChars: Math.max(0, Math.round(Number(raw.responseChars) || response.length)),
    prompt: clipAiTaskText(prompt, AI_TASK_PROMPT_CHARS),
    system: clipAiTaskText(system, AI_TASK_SYSTEM_CHARS),
    response: clipAiTaskText(response, AI_TASK_RESPONSE_CHARS),
    error: clipAiTaskText(error, AI_TASK_ERROR_CHARS),
    contentRedacted,
    scope: contentRedacted ? {} : cleanScope(raw.scope),
    ...(raw.writing && typeof raw.writing === 'object' ? { writing: cleanWriting(raw.writing) } : {}),
  }
}

/** 把 ai-tasks.json 的读入值规整成 { schema, tasks }；容忍旧数组 / 空文件。 */
export function normalizeAiTasks(raw) {
  const list = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.tasks) ? raw.tasks : [])
  const seen = new Set()
  const tasks = []
  for (const item of list) {
    const t = normalizeAiTask(item)
    if (!t || seen.has(t.id)) continue
    seen.add(t.id)
    tasks.push(t)
    if (tasks.length >= AI_TASK_LIMIT) break
  }
  return { schema: AI_TASKS_SCHEMA, tasks: pruneByChars(tasks) }
}

function taskChars(t) {
  return (t.prompt || '').length + (t.system || '').length + (t.response || '').length + (t.error || '').length
}

/** 按时间（数组头部为最新）累计字符预算，超过后丢弃最旧的记录。 */
function pruneByChars(tasks) {
  let total = 0
  const out = []
  for (const t of tasks) {
    total += taskChars(t)
    if (total > AI_TASK_TOTAL_CHARS_LIMIT) break
    out.push(t)
  }
  return out
}

function writeAiTask(store, projectId, task) {
  const doc = normalizeAiTasks(store.getAiTasks(projectId))
  const tasks = [task, ...doc.tasks.filter(t => t.id !== task.id)].slice(0, AI_TASK_LIMIT)
  store.saveAiTasks(projectId, { schema: AI_TASKS_SCHEMA, tasks: pruneByChars(tasks) })
}

/** 把规范化后的记录排入项目写队列（有 withProject 时串行加锁写入），返回在写入结束（成功或失败）后结算的 Promise。 */
function scheduleAiTask(store, projectId, task) {
  if (!store || !projectId || !task || typeof store.getAiTasks !== 'function' || typeof store.saveAiTasks !== 'function') return Promise.resolve(null)
  if (typeof store.withProject === 'function') {
    // 读-改-写必须进项目写队列 + 跨进程文件锁，避免并发模型调用或多窗口互相覆盖丢记录；
    // 记录失败不能影响 AI 主流程，所以吞掉回调与队列错误。
    try {
      return Promise.resolve(store.withProject(projectId, () => {
        try { writeAiTask(store, projectId, task) } catch { /* ignore */ }
      })).catch(() => {}).then(() => task)
    } catch {
      return Promise.resolve(task)
    }
  }
  try { writeAiTask(store, projectId, task) } catch { /* ignore */ }
  return Promise.resolve(task)
}

/** 追加一条记录（最新在前）。store 需要提供 getAiTasks / saveAiTasks（见 store.js）；有 withProject 时排入项目写队列串行写入。 */
export function pushAiTask(store, projectId, raw) {
  try {
    if (!store || !projectId || typeof store.getAiTasks !== 'function' || typeof store.saveAiTasks !== 'function') return null
    const task = normalizeAiTask(raw)
    if (!task) return null
    scheduleAiTask(store, projectId, task)
    return task
  } catch {
    return null
  }
}

/* ── 请求级异步上下文：router 在 dispatch 里用 runInAiTask 包住 AI 路由，llm.streamText 读写它 ── */

const aiTaskAls = new AsyncLocalStorage()

function chapterTitleOf(store, projectId, chapterId) {
  try {
    const outline = store.getOutline(projectId) || []
    const stack = [...outline]
    while (stack.length) {
      const node = stack.shift()
      if (!node || typeof node !== 'object') continue
      if (node.id === chapterId) return textOf(node.title).trim().slice(0, 200)
      if (Array.isArray(node.children)) stack.push(...node.children)
    }
  } catch { /* ignore */ }
  return ''
}

function noteTitleOf(store, projectId, noteId) {
  try {
    const notes = store.getNotes(projectId) || []
    const hit = notes.find(n => n && n.id === noteId)
    return hit ? textOf(hit.title).trim().slice(0, 200) : ''
  } catch { return '' }
}

/** 由路由名、路径参数与请求体推出任务元信息（作用域里带上可读标题，便于列表展示）。 */
export function aiTaskMetaFor(store, route, params, body) {
  if (!AI_TASK_LABELS[route]) return null
  const projectId = cleanId(params && params[0])
  if (!projectId) return null
  const second = cleanId(params && params[1])
  const scope = {}
  let writing = null
  if (CHAPTER_SCOPED.has(route) && second) scope.chapterId = second
  else if (NOTE_SCOPED.has(route) && second) scope.noteId = second
  if (body && typeof body === 'object') {
    if (typeof body.chapterId === 'string' && body.chapterId.trim()) scope.chapterId = cleanId(body.chapterId)
    if (route === 'revise' && typeof body.chapterTitle === 'string' && body.chapterTitle.trim()) scope.chapterTitle = textOf(body.chapterTitle).trim().slice(0, 200)
    if (route === 'assistantChat' && typeof body.mode === 'string' && body.mode.trim()) scope.mode = cleanId(body.mode)
    if (route === 'writingAiPreview' && body.target && typeof body.target === 'object') {
      const t = body.target
      const srcKind = t.kind === 'selection' ? (t.sourceKind || '') : t.kind
      const tid = cleanId(t.targetId)
      if (srcKind === 'note' && tid) scope.noteId = tid
      else if ((srcKind === 'chapter' || srcKind === 'plan') && tid) scope.chapterId = tid
      writing = { actionId: cleanId(body.actionId), targetKind: srcKind, targetId: tid, ...(t.kind === 'selection' ? { sourceKind: srcKind } : {}) }
    }
  }
  if (scope.chapterId && !scope.chapterTitle) {
    const title = chapterTitleOf(store, projectId, scope.chapterId)
    if (title) scope.chapterTitle = title
  }
  if (scope.noteId && !scope.noteTitle) {
    const title = noteTitleOf(store, projectId, scope.noteId)
    if (title) scope.noteTitle = title
  }
  return { projectId, route, label: AI_TASK_LABELS[route], scope, ...(writing ? { writing } : {}) }
}

/** 在 AI 任务上下文里执行 handler。没有 store 时退化为直接执行。 */
export function runInAiTask(store, meta, fn, opts = {}) {
  if (!store || !meta || !AI_TASK_LABELS[meta.route]) return fn()
  return aiTaskAls.run({ store, ...meta, retainContent: opts.retainContent !== false }, fn)
}

/** streamText 开始一次模型调用时调用；不在任务上下文里返回 null（不记录）。 */
export function beginAiCall({ provider, model, system, prompt } = {}) {
  const ctx = aiTaskAls.getStore()
  if (!ctx || !ctx.projectId) return null
  const promptText = textOf(prompt)
  const systemText = textOf(system)
  const retainContent = ctx.retainContent !== false
  return {
    ctx,
    startedAt: Date.now(),
    at: new Date().toISOString(),
    provider: textOf(provider).trim().slice(0, 120),
    model: textOf(model).trim().slice(0, 200),
    promptChars: promptText.length,
    retainContent,
    system: retainContent ? systemText : '',
    prompt: retainContent ? promptText : '',
  }
}

/** streamText 结束（成功 / 失败 / 中止）时调用：把这一次模型调用写成一条任务记录。 */
export function endAiCall(handle, { text, error, aborted } = {}) {
  if (!handle || !handle.ctx) return null
  const ctx = handle.ctx
  const errText = error ? (error.message || String(error)) : ''
  const responseText = textOf(text)
  const retainContent = handle.retainContent !== false
  let status = 'ok'
  if (error) {
    const isAbort = aborted === true || !!error.name && /abort/i.test(String(error.name)) || /abort|中止|取消/i.test(errText)
    status = isAbort ? 'aborted' : 'error'
  }
  const task = normalizeAiTask({
    id: genId('at'),
    at: handle.at,
    route: ctx.route,
    label: ctx.label || AI_TASK_LABELS[ctx.route] || ctx.route,
    status,
    provider: handle.provider,
    model: handle.model,
    durationMs: Date.now() - handle.startedAt,
    promptChars: handle.promptChars ?? handle.prompt.length,
    responseChars: responseText.length,
    prompt: retainContent ? handle.prompt : '',
    system: retainContent ? handle.system : '',
    response: retainContent ? responseText : '',
    error: retainContent ? (errText || (status === 'aborted' ? '已中止' : '')) : '',
    contentRedacted: !retainContent,
    scope: retainContent ? (ctx.scope || {}) : {},
    ...(ctx.writing ? { writing: ctx.writing } : {}),
  })
  if (!task) return Promise.resolve(null)
  return scheduleAiTask(ctx.store, ctx.projectId, task)
}
