import fs from 'node:fs'
import { HttpError, sendJson, readJsonBody } from './http.js'

export const API_PREFIX = '/api/writing-desk'

function matchRoute(method, sub) {
  const table = [
    ['GET', /^\/health$/, 'health'],
    ['GET', /^\/models$/, 'models'],
    ['GET', /^\/zotero\/collections$/, 'collections'],
    ['GET', /^\/projects$/, 'listProjects'],
    ['POST', /^\/projects$/, 'createProject'],
    ['GET', /^\/projects\/([\w-]+)$/, 'getProject'],
    ['PATCH', /^\/projects\/([\w-]+)$/, 'patchProject'],
    ['DELETE', /^\/projects\/([\w-]+)$/, 'deleteProject'],
    ['GET', /^\/projects\/([\w-]+)\/refs$/, 'projectRefs'],
    ['POST', /^\/projects\/([\w-]+)\/sync$/, 'syncProject'],
    ['POST', /^\/projects\/([\w-]+)\/open$/, 'openTarget'],
    ['GET', /^\/projects\/([\w-]+)\/notes$/, 'listNotes'],
    ['POST', /^\/projects\/([\w-]+)\/notes$/, 'createNote'],
    ['POST', /^\/projects\/([\w-]+)\/notes\/import-zotero$/, 'importZoteroNotes'],
    ['GET', /^\/projects\/([\w-]+)\/notes\/([\w-]+)$/, 'getNote'],
    ['PUT', /^\/projects\/([\w-]+)\/notes\/([\w-]+)$/, 'updateNote'],
    ['DELETE', /^\/projects\/([\w-]+)\/notes\/([\w-]+)$/, 'deleteNote'],
    ['GET', /^\/projects\/([\w-]+)\/files$/, 'listFiles'],
    ['POST', /^\/projects\/([\w-]+)\/files$/, 'uploadFile'],
    ['POST', /^\/projects\/([\w-]+)\/files\/raw-upload$/, 'uploadFileRaw'],
    ['GET', /^\/projects\/([\w-]+)\/files\/([\w-]+)\/raw$/, 'fileRaw'],
    ['GET', /^\/projects\/([\w-]+)\/files\/([\w-]+)\/text$/, 'fileText'],
    ['DELETE', /^\/projects\/([\w-]+)\/files\/([\w-]+)$/, 'deleteFile'],
    ['GET', /^\/projects\/([\w-]+)\/outline$/, 'getOutline'],
    ['PUT', /^\/projects\/([\w-]+)\/outline$/, 'putOutline'],
    ['POST', /^\/projects\/([\w-]+)\/outline\/import$/, 'importOutline'],
    ['POST', /^\/projects\/([\w-]+)\/outline\/suggest$/, 'suggestOutline'],
    ['POST', /^\/projects\/([\w-]+)\/chapters\/([\w-]+)\/generate$/, 'generateChapter'],
    ['POST', /^\/projects\/([\w-]+)\/revise$/, 'revise'],
    ['GET', /^\/projects\/([\w-]+)\/versions$/, 'listVersions'],
    ['POST', /^\/projects\/([\w-]+)\/versions$/, 'createVersion'],
    ['GET', /^\/projects\/([\w-]+)\/versions\/([\w-]+)$/, 'getVersion'],
    ['POST', /^\/projects\/([\w-]+)\/versions\/([\w-]+)\/restore$/, 'restoreVersion'],
    ['GET', /^\/projects\/([\w-]+)\/citations\/check$/, 'checkCitations'],
    ['POST', /^\/projects\/([\w-]+)\/export$/, 'exportProject'],
    ['GET', /^\/trash$/, 'listTrash'],
    ['POST', /^\/trash\/restore$/, 'restoreTrash'],
    ['DELETE', /^\/trash$/, 'emptyTrash'],
  ]
  for (const [m, re, key] of table) {
    if (m !== method) continue
    const hit = sub.match(re)
    if (hit) return { key, params: hit.slice(1) }
  }
  return null
}

export async function dispatch(handlers, req, res, timingLog) {
  const t0 = Date.now()
  const url = new URL(req.url, 'http://local')
  if (!url.pathname.startsWith(API_PREFIX)) {
    sendJson(res, 404, { error: 'not found' })
    return
  }
  const sub = url.pathname.slice(API_PREFIX.length) || '/'
  const hit = matchRoute(req.method.toUpperCase(), sub)
  if (!hit) {
    sendJson(res, 404, { error: `未知接口：${req.method} ${sub}` })
    return
  }
  try {
    let result
    if (hit.key === 'fileRaw') {
      result = await handlers.fileRaw(req, res, ...hit.params)
    } else if (hit.key === 'uploadFileRaw') {
      result = await handlers.uploadFileRaw(req, res, ...hit.params)
    } else if (hit.key === 'exportProject') {
      const body = req.method === 'GET' ? {} : await readJsonBody(req)
      result = await handlers.exportProject(req, res, ...hit.params, body)
    } else if (hit.key === 'generateChapter') {
      const body = await readJsonBody(req)
      result = await handlers.generateChapter(req, res, ...hit.params, body)
    } else if (hit.key === 'revise') {
      const body = await readJsonBody(req)
      result = await handlers.revise(req, res, ...hit.params, body)
    } else if (hit.key === 'importZoteroNotes') {
      const body = await readJsonBody(req)
      result = await handlers.importZoteroNotes(req, res, ...hit.params, body)
    } else if (req.method === 'GET') {
      // GET handlers may read query parameters (e.g. notes?summary=1); extra args are ignored otherwise.
      result = await handlers[hit.key](...hit.params, url.searchParams)
    } else {
      const body = await readJsonBody(req)
      result = await handlers[hit.key](...hit.params, body)
    }
    if (result !== undefined && !res.writableEnded && !res.headersSent) {
      sendJson(res, 200, result)
    }
  } catch (error) {
    const status = error instanceof HttpError ? error.status : 500
    const message = error?.message || String(error)
    if (!res.headersSent) {
      const payload = { error: message }
      if (error && typeof error.code === 'string' && error.code) payload.code = error.code
      if (error && typeof error.currentRevision === 'number') payload.currentRevision = error.currentRevision
      sendJson(res, status, payload)
    } else if (!res.writableEnded) {
      res.end()
    }
    if (status >= 500) {
      console.warn(`[writing-desk] ${req.method} ${sub} 失败：`, error)
    }
  } finally {
    try { if (timingLog) fs.appendFileSync(timingLog, `${new Date().toISOString()} ${req.method} ${req.url} ${Date.now() - t0}ms\n`) } catch {}
  }
}
