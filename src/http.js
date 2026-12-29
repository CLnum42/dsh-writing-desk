import { localizeServerErrorPayload, localizeServerNoticePayload } from './server-error-i18n.js'

const MAX_BODY_BYTES = 40 * 1024 * 1024

export class HttpError extends Error {
  constructor(status, message, code) {
    super(message)
    this.status = status
    if (code) this.code = code
  }
}

export function sendJson(res, status, payload) {
  if (res.writableEnded) return
  let data = payload
  if (res.__wdLocale === 'en') {
    // 成功响应里的提示（warning / warnings / syncRisk / gitRisk）也按目录换英文；结构与字段名不变。
    data = localizeServerNoticePayload(data, 'en')
    if (status >= 400) data = localizeServerErrorPayload(data, 'en')
  }
  const body = JSON.stringify(data)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  })
  res.end(body)
}

export async function readBody(req, limit = MAX_BODY_BYTES) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > limit) throw new HttpError(413, '请求体过大')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks.map(c => (Buffer.isBuffer(c) ? c : Buffer.from(c))))
}

export async function readJsonBody(req) {
  const buf = await readBody(req)
  if (!buf.length) return {}
  const contentType = String((req.headers && req.headers['content-type']) || '').split(';')[0].trim().toLowerCase()
  // 只接受 application/json：跨站表单可用的 text/plain 等简单请求不能触发写操作
  if (contentType !== 'application/json') throw new HttpError(415, '请求体必须是 application/json')
  try {
    return JSON.parse(buf.toString('utf8'))
  } catch {
    throw new HttpError(400, '请求体不是有效的 JSON')
  }
}

