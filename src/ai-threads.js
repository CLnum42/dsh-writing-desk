/**
 * AI 对话历史（项目级 ai-threads.json）的规范化与合并。
 *
 * 文件里只存相对作用域键（如 chapter::c2 / notes / body），客户端按当前项目拼回
 * `${projectId}::...`；这样项目被备份、恢复为副本或换 ID 后仍能沿用历史。
 * 消息、来源与建议改法都来自外部输入，写入前统一截断 / 白名单化，并限制
 * 线程数、消息数与总字数，避免历史文件无上限增长。
 */

export const AI_THREADS_SCHEMA = 1
export const AI_THREADS_LIMIT = 80
export const AI_THREAD_MESSAGES_LIMIT = 60
export const AI_MESSAGE_CHARS_LIMIT = 12000
export const AI_THREAD_TOTAL_CHARS_LIMIT = 3000000

const INCLUDE_KEYS = ['draft', 'plan', 'selection', 'notes', 'refs', 'adjacent', 'body']

function cleanText(value, max) {
  return String(value == null ? '' : value).replace(/\r\n/g, '\n').replace(/\u0000/g, '').slice(0, max)
}

function cleanIso(value) {
  const text = cleanText(value, 64)
  const ms = Date.parse(text)
  return Number.isFinite(ms) ? new Date(ms).toISOString() : ''
}

/** 存储内的相对作用域键；不含项目 ID。 */
export function normalizeAiThreadScopeKey(key) {
  const s = cleanText(key, 200).trim()
  if (!s || /\s/.test(s)) return ''
  if (!/^(?:notes|body|(?:chapter|library)::[^\s]+|outline::[^\s]*)$/.test(s)) return ''
  return s
}

/** 客户端使用的 `${projectId}::scope` → 文件内的相对作用域键；不匹配返回空串。 */
export function aiThreadScopeKey(projectId, fullKey) {
  const pid = String(projectId || '')
  const key = String(fullKey || '')
  if (!pid || !key.startsWith(pid + '::')) return ''
  return normalizeAiThreadScopeKey(key.slice(pid.length + 2))
}

function cleanInclude(raw) {
  const out = {}
  if (!raw || typeof raw !== 'object') return out
  for (const key of INCLUDE_KEYS) if (typeof raw[key] === 'boolean') out[key] = raw[key]
  return out
}

function cleanSource(raw) {
  if (!raw || typeof raw !== 'object') return null
  const index = Math.max(1, Math.round(Number(raw.index) || 0))
  const id = cleanText(raw.id, 160).trim()
  if (!id) return null
  const score = Number(raw.score)
  return {
    index,
    id,
    title: cleanText(raw.title, 400).trim() || '未命名笔记',
    kind: cleanText(raw.kind, 40),
    kindLabel: cleanText(raw.kindLabel, 80) || '笔记',
    label: cleanText(raw.label, 600),
    snippet: cleanText(raw.snippet, 2000),
    score: Number.isFinite(score) ? score : 0,
  }
}

function cleanSuggestion(raw) {
  if (!raw || typeof raw !== 'object') return null
  const original = cleanText(raw.original, 6000)
  const revised = cleanText(raw.revised, 6000)
  if (!original.trim() || !revised.trim() || original === revised) return null
  return { original, revised, reason: cleanText(raw.reason, 1000) }
}

function cleanMessage(raw) {
  if (!raw || typeof raw !== 'object') return null
  const role = raw.role === 'assistant' ? 'assistant' : raw.role === 'user' ? 'user' : ''
  if (!role) return null
  const content = cleanText(raw.content, AI_MESSAGE_CHARS_LIMIT)
  const error = role === 'assistant' ? cleanText(raw.error, 1000) : ''
  if (role === 'user' ? !content.trim() : (!content.trim() && !error.trim())) return null
  const out = { role, content }
  const mode = cleanText(raw.mode, 30)
  if (mode) out.mode = mode
  const at = cleanIso(raw.at || raw.createdAt)
  if (at) out.at = at
  if (role === 'assistant') {
    if (error.trim()) out.error = error
    if (Array.isArray(raw.sources)) {
      const sources = raw.sources.map(cleanSource).filter(Boolean).slice(0, 12)
      if (sources.length) out.sources = sources
    }
    if (Array.isArray(raw.suggestions)) {
      const suggestions = raw.suggestions.map(cleanSuggestion).filter(Boolean).slice(0, 6)
      if (suggestions.length) out.suggestions = suggestions
    }
  }
  return out
}

function cleanMessages(raw) {
  if (!Array.isArray(raw)) return []
  return raw.slice(-200).map(cleanMessage).filter(Boolean).slice(-AI_THREAD_MESSAGES_LIMIT)
}

function messageChars(thread) {
  let n = 0
  for (const m of thread.messages || []) n += String(m.content || '').length
  return n
}

/**
 * 规范化整个 ai-threads.json 文档。丢弃坏 key / 坏消息、去重，按最近更新倒序，
 * 再应用线程数、单线程消息数（在 cleanMessages 中）与项目总字数预算。
 */
export function normalizeAiThreads(raw) {
  const source = raw && Array.isArray(raw.threads) ? raw.threads : []
  const byKey = new Map()
  for (const item of source) {
    if (!item || typeof item !== 'object') continue
    const key = normalizeAiThreadScopeKey(item.key)
    if (!key) continue
    const messages = cleanMessages(item.messages)
    if (!messages.length) continue
    const candidate = {
      key,
      updatedAt: cleanIso(item.updatedAt),
      include: cleanInclude(item.include),
      messages,
    }
    const previous = byKey.get(key)
    if (!previous || String(candidate.updatedAt).localeCompare(String(previous.updatedAt)) >= 0) byKey.set(key, candidate)
  }
  const ordered = [...byKey.values()].sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
  const threads = []
  let totalChars = 0
  for (const thread of ordered) {
    if (threads.length >= AI_THREADS_LIMIT) break
    const chars = messageChars(thread)
    if (threads.length && totalChars + chars > AI_THREAD_TOTAL_CHARS_LIMIT) break
    threads.push(thread)
    totalChars += chars
  }
  return { schema: AI_THREADS_SCHEMA, threads }
}

/** 写入一条线程（messages 为空即删除该线程），返回规范化后的完整文档。 */
export function upsertAiThread(raw, input) {
  const current = normalizeAiThreads(raw)
  const key = normalizeAiThreadScopeKey(input && input.key)
  if (!key) return current
  const messages = cleanMessages(input.messages)
  const rest = current.threads.filter(t => t.key !== key)
  if (messages.length) {
    rest.push({
      key,
      updatedAt: cleanIso(input.updatedAt) || new Date().toISOString(),
      include: cleanInclude(input.include),
      messages,
    })
  }
  return normalizeAiThreads({ schema: AI_THREADS_SCHEMA, threads: rest })
}
