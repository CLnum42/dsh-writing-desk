// SSE（text/event-stream）响应样板：响应头、逐帧发送、断开检测、收尾。
// 三个流式接口（生成章节、修订、导入 Zotero 批注）共用这一份，不要在各处手写一遍。

import { localizeSseErrorFrame, requestLocaleFromHeaders } from './server-error-i18n.js'

const SSE_HEADERS = {
  'content-type': 'text/event-stream; charset=utf-8',
  'cache-control': 'no-cache, no-transform',
  connection: 'keep-alive',
  'x-accel-buffering': 'no',
}

/** Write one SSE frame; silently skips when the client already went away (stop / tab close). */
export function sseSend(res, obj) {
  if (res.writableEnded || res.destroyed) return
  res.write(`data: ${JSON.stringify(obj)}\n\n`)
}

/**
 * Open an SSE response and return the handles a streaming handler needs:
 *   send(obj)     发送一帧（客户端已断开时静默丢弃）
 *   signal        AbortSignal：客户端提前断开时 abort（给支持 signal 的调用方）
 *   isAborted()   客户端是否已断开（给不支持 signal、只能轮询的调用方）
 *   close()       结束响应（已结束或已销毁时不会重复 end）
 *
 * 注意：请求体读完后 req.destroyed 会变成 true，不能拿它当断开信号；
 * 这里只在响应端「没正常结束就关闭」时判定为客户端断开。
 */
export function openSse(req, res) {
  const lang = requestLocaleFromHeaders(req && req.headers)
  let aborted = false
  const ac = new AbortController()
  const onClose = () => {
    if (res.writableEnded) return
    aborted = true
    ac.abort()
  }
  req.on('aborted', onClose)
  res.on('close', onClose)
  res.writeHead(200, SSE_HEADERS)
  return {
    send: obj => sseSend(res, localizeSseErrorFrame(obj, lang)),
    signal: ac.signal,
    isAborted: () => aborted || res.destroyed,
    close: () => { if (!res.writableEnded && !res.destroyed) res.end() },
  }
}
