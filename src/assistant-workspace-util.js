import { randomBytes } from 'node:crypto'

/** 助手工作区序列化的最小文本工具（叶子模块：不依赖任何业务模块）。 */
export const cleanText = (value, max = 12000) => String(value == null ? '' : value)
  .replace(/\r\n/g, '\n').replace(/\u0000/g, '').slice(0, Math.max(0, Number(max) || 0))
export const trimText = (value, max) => cleanText(value, max).trim()
export const cleanId = (value, max = 160) => trimText(value, max)
export const cleanIso = (value, fallback = '') => {
  const text = trimText(value, 64)
  const ms = Date.parse(text)
  return Number.isFinite(ms) ? new Date(ms).toISOString() : fallback
}
export const nowIso = () => new Date().toISOString()
export const idFor = prefix => `${prefix}_${Date.now().toString(36)}${randomBytes(3).toString('hex')}`
