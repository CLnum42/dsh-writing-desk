/**
 * P3：项目记忆（作者确认过的约定）。独立于会话历史，不保存模型猜测。
 * 存在 project-memory.json；不做自动抽取，只接受作者点「保存为约定」或明确修改。
 */
import { randomUUID } from 'node:crypto'

export const ASSISTANT_MEMORY_SCHEMA = 1
export const ASSISTANT_MEMORY_LIMIT = 200
export const ASSISTANT_MEMORY_TEXT_LIMIT = 1000
export const ASSISTANT_MEMORY_TYPES = Object.freeze(['question', 'thesis', 'concept', 'term', 'counterargument', 'constraint'])
export const ASSISTANT_MEMORY_LABELS = Object.freeze({
  question: '核心研究问题', thesis: '中心论点', concept: '概念定义', term: '术语约定',
  counterargument: '反例及拟回应', constraint: '写作要求',
})
const SOURCE_TYPES = new Set(['manual', 'message', 'artifact', 'note', 'requirement', 'style'])

const text = (v, max) => String(v == null ? '' : v).replace(/\u0000/g, '').trim().slice(0, max)

function cleanSource(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { type: 'manual', label: '作者手动确认' }
  const type = SOURCE_TYPES.has(String(raw.type || '')) ? String(raw.type) : 'manual'
  const out = { type, label: text(raw.label, 200) || (type === 'manual' ? '作者手动确认' : '项目来源') }
  for (const key of ['messageId', 'artifactId', 'noteId', 'excerpt']) {
    if (typeof raw[key] === 'string' && raw[key].trim()) out[key] = text(raw[key], key === 'excerpt' ? 400 : 160)
  }
  return out
}

function cleanKind(kind) { return ASSISTANT_MEMORY_TYPES.includes(kind) ? kind : 'concept' }

export function emptyAssistantMemory() {
  return { schema: ASSISTANT_MEMORY_SCHEMA, revision: 0, updatedAt: '', items: [] }
}

export function normalizeAssistantMemory(raw) {
  const base = emptyAssistantMemory()
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base
  const out = { ...base }
  out.revision = Number.isFinite(Number(raw.revision)) && Number(raw.revision) >= 0 ? Math.floor(Number(raw.revision)) : 0
  out.updatedAt = typeof raw.updatedAt === 'string' ? raw.updatedAt.slice(0, 40) : ''
  const seen = new Set()
  for (const item of Array.isArray(raw.items) ? raw.items : []) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const val = text(item.text, ASSISTANT_MEMORY_TEXT_LIMIT)
    if (!val) continue
    const id = text(item.id, 120) || `mem_${randomUUID().replace(/-/g, '').slice(0, 12)}`
    if (seen.has(id)) continue
    seen.add(id)
    const now = typeof item.createdAt === 'string' ? item.createdAt.slice(0, 40) : ''
    out.items.push({
      id, kind: cleanKind(item.kind), text: val, source: cleanSource(item.source),
      createdAt: now, updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt.slice(0, 40) : now,
    })
    if (out.items.length >= ASSISTANT_MEMORY_LIMIT) break
  }
  return out
}

function next(doc, now) { return { ...doc, revision: (doc.revision || 0) + 1, updatedAt: now } }

export function addAssistantMemory(raw, input = {}, { now = new Date().toISOString() } = {}) {
  const doc = normalizeAssistantMemory(raw)
  if (doc.items.length >= ASSISTANT_MEMORY_LIMIT) {
    const err = new Error(`项目约定最多保存 ${ASSISTANT_MEMORY_LIMIT} 条`)
    err.code = 'ASSISTANT_MEMORY_LIMIT'; err.status = 409; throw err
  }
  const value = text(input.text, ASSISTANT_MEMORY_TEXT_LIMIT)
  if (!value) {
    const err = new Error('项目约定内容不能为空'); err.code = 'ASSISTANT_MEMORY_TEXT_REQUIRED'; err.status = 400; throw err
  }
  const item = {
    id: `mem_${randomUUID().replace(/-/g, '').slice(0, 12)}`,
    kind: cleanKind(input.kind), text: value, source: cleanSource(input.source),
    createdAt: now, updatedAt: now,
  }
  const out = next(doc, now)
  out.items = [...doc.items, item]
  return { memory: out, item }
}

export function updateAssistantMemory(raw, id, patch = {}, { now = new Date().toISOString() } = {}) {
  const doc = normalizeAssistantMemory(raw)
  const i = doc.items.findIndex(x => x.id === id)
  if (i < 0) { const e = new Error('这条项目约定不存在'); e.code = 'ASSISTANT_MEMORY_NOT_FOUND'; e.status = 404; throw e }
  const hasText = Object.prototype.hasOwnProperty.call(patch, 'text')
  const hasKind = Object.prototype.hasOwnProperty.call(patch, 'kind')
  if (!hasText && !hasKind) { const e = new Error('没有可更新的内容'); e.code = 'ASSISTANT_MEMORY_EMPTY_PATCH'; e.status = 400; throw e }
  const nextText = hasText ? text(patch.text, ASSISTANT_MEMORY_TEXT_LIMIT) : doc.items[i].text
  if (!nextText) { const e = new Error('项目约定内容不能为空'); e.code = 'ASSISTANT_MEMORY_TEXT_REQUIRED'; e.status = 400; throw e }
  const out = next(doc, now)
  out.items = doc.items.map((x, j) => j === i ? { ...x, ...(hasText ? { text: nextText } : {}), ...(hasKind ? { kind: cleanKind(patch.kind) } : {}), updatedAt: now } : x)
  return { memory: out, item: out.items[i] }
}

export function deleteAssistantMemory(raw, id, { now = new Date().toISOString() } = {}) {
  const doc = normalizeAssistantMemory(raw)
  if (!doc.items.some(x => x.id === id)) { const e = new Error('这条项目约定不存在'); e.code = 'ASSISTANT_MEMORY_NOT_FOUND'; e.status = 404; throw e }
  const out = next(doc, now)
  out.items = doc.items.filter(x => x.id !== id)
  return { memory: out, deletedId: id }
}

/** 提示词最多带入 30 条 / 6000 字；界面仍显示全部。 */
export function assistantMemoryForPrompt(raw, { limit = 30, chars = 6000 } = {}) {
  const doc = normalizeAssistantMemory(raw)
  const out = []
  let total = 0
  for (const item of doc.items) {
    if (out.length >= limit) break
    const body = String(item.text || '')
    if (total + body.length > chars) break
    total += body.length
    out.push(item)
  }
  return out
}
