import { HttpError } from '../http.js'

export function workspaceHttpError(code, message, status = 400) {
  const error = new HttpError(status, message)
  error.code = code
  return error
}
