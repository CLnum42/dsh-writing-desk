import { HttpError } from '../http.js'
import * as AssistantWorkspace from '../assistant-workspace.js'

export function workspaceHttpError(code, message, status = 400) {
  const error = new HttpError(status, message)
  error.code = code
  return error
}

/** 检索请求里的范围（scope）：与保存会话范围同一套校验；非法或超限转成 HTTP 错误。 */
export function parseRetrieveScope(raw) {
  if (raw == null) return null
  try {
    return AssistantWorkspace.normalizeScopePatch(raw)
  } catch (error) {
    if (error instanceof AssistantWorkspace.AssistantWorkspaceError) throw workspaceHttpError(error.code, error.message, error.status)
    throw error
  }
}
