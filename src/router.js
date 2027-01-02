import fs from 'node:fs'
import { HttpError, sendJson, readJsonBody } from './http.js'
import { requestLocaleFromHeaders } from './server-error-i18n.js'
import { aiTaskMetaFor, runInAiTask } from './ai-tasks.js'

export const API_PREFIX = '/api/writing-desk'

/*
 * 路由表在模块级只建一次（原来是每次请求重建全部路由正则）。
 * 第 4 列是调用约定，dispatch 只按这一列分支，不再靠 if/else 链去认 handler 名字：
 *   （缺省）json   返回 JSON 的普通接口：GET → (...params, query)；其余方法 → (...params, body)
 *   raw            处理器自己读写响应：(req, res, ...params)，请求体不预读
 *   stream         处理器自己写 SSE：(req, res, ...params, body)
 *   export         处理器返回 JSON，或直接把文件写进响应：(...params, body, res)
 * 新增「自己写响应」的接口时在这里标约定，不要再往 dispatch 里加分支。
 */
const ROUTES = [
  ['GET', /^\/health$/, 'health'],
  ['GET', /^\/assets\/katex\.css$/, 'katexCss', 'raw'],
  ['GET', /^\/models$/, 'models'],
  ['GET', /^\/zotero\/collections$/, 'collections'],
  ['GET', /^\/projects$/, 'listProjects'],
  ['POST', /^\/projects$/, 'createProject'],
  ['GET', /^\/projects\/([\w-]+)$/, 'getProject'],
  ['POST', /^\/projects\/([\w-]+)\/folder\/rename$/, 'renameProjectFolder'],
  ['GET', /^\/projects\/([\w-]+)\/stats$/, 'projectWritingStats'],
  ['PATCH', /^\/projects\/([\w-]+)$/, 'patchProject'],
  ['POST', /^\/projects\/([\w-]+)\/meta\/generate$/, 'generateProjectMeta'],
  ['DELETE', /^\/projects\/([\w-]+)$/, 'deleteProject'],
  ['GET', /^\/projects\/([\w-]+)\/refs$/, 'projectRefs'],
  ['POST', /^\/projects\/([\w-]+)\/sync$/, 'syncProject'],
  ['POST', /^\/projects\/([\w-]+)\/open$/, 'openTarget'],
  ['GET', /^\/projects\/([\w-]+)\/notes$/, 'listNotes'],
  ['POST', /^\/projects\/([\w-]+)\/notes$/, 'createNote'],
  ['POST', /^\/projects\/([\w-]+)\/notes\/import-zotero$/, 'importZoteroNotes', 'stream'],
  ['POST', /^\/projects\/([\w-]+)\/notes\/zotero-candidates$/, 'zoteroCandidates'],
  ['POST', /^\/projects\/([\w-]+)\/notes\/adopt$/, 'adoptZoteroNotes'],
  ['POST', /^\/projects\/([\w-]+)\/notes\/from-image$/, 'createImageNote'],
  ['POST', /^\/projects\/([\w-]+)\/notes\/from-file$/, 'createFileNote'],
  ['POST', /^\/projects\/([\w-]+)\/notes\/merge$/, 'mergeNotes'],
  ['POST', /^\/projects\/([\w-]+)\/notes\/rank$/, 'rankNotes'],
  ['POST', /^\/projects\/([\w-]+)\/notes\/classify-suggestions$/, 'suggestNotesClassify'],
  ['POST', /^\/projects\/([\w-]+)\/notes\/reading-summary$/, 'readingSummary'],
  ['POST', /^\/projects\/([\w-]+)\/notes\/zotero-sync\/check$/, 'checkZoteroSync'],
  ['POST', /^\/projects\/([\w-]+)\/notes\/zotero-sync\/apply$/, 'applyZoteroSync'],
  ['POST', /^\/projects\/([\w-]+)\/annotations\/sync\/check$/, 'checkAnnotationSync'],
  ['POST', /^\/projects\/([\w-]+)\/annotations\/sync\/apply$/, 'applyAnnotationSync'],
  ['POST', /^\/projects\/([\w-]+)\/notes\/([\w-]+)\/annotations\/cleanup$/, 'cleanupAnnotationNote'],
  ['POST', /^\/projects\/([\w-]+)\/notes\/([\w-]+)\/annotations\/seen$/, 'seenAnnotationNote'],
  ['POST', /^\/projects\/([\w-]+)\/notes\/([\w-]+)\/zotero-sync\/clear-edited$/, 'clearZoteroEdited'],
  ['POST', /^\/projects\/([\w-]+)\/notes\/([\w-]+)\/zotero-sync\/(take-remote|keep-local|fork-both)$/, 'resolveZoteroConflict'],
  ['POST', /^\/projects\/([\w-]+)\/notes\/([\w-]+)\/zotero-publish$/, 'publishNoteToZotero'],
  ['PATCH', /^\/projects\/([\w-]+)\/refs\/([\w-]+)\/override$/, 'setRefOverride'],
  ['POST', /^\/projects\/([\w-]+)\/notes\/([\w-]+)\/zotero-sync\/detach$/, 'detachZoteroNote'],
  ['POST', /^\/projects\/([\w-]+)\/notes\/([\w-]+)\/summary$/, 'summarizeNoteAi'],
  ['POST', /^\/projects\/([\w-]+)\/notes\/([\w-]+)\/link-suggestions$/, 'suggestNoteLinks'],
  ['POST', /^\/projects\/([\w-]+)\/notes\/([\w-]+)\/keypoints$/, 'noteKeypoints'],
  ['GET', /^\/projects\/([\w-]+)\/notes\/([\w-]+)\/zotero-media$/, 'noteZoteroMedia'],
  ['GET', /^\/projects\/([\w-]+)\/zotero-image$/, 'zoteroImage', 'raw'],
  ['POST', /^\/projects\/([\w-]+)\/zotero-image\/materialize$/, 'zoteroImageMaterialize'],
  ['GET', /^\/projects\/([\w-]+)\/notes\/([\w-]+)$/, 'getNote'],
  ['PUT', /^\/projects\/([\w-]+)\/notes\/([\w-]+)$/, 'updateNote'],
  ['DELETE', /^\/projects\/([\w-]+)\/notes\/([\w-]+)$/, 'deleteNote'],
  ['GET', /^\/projects\/([\w-]+)\/files$/, 'listFiles'],
  ['POST', /^\/projects\/([\w-]+)\/files$/, 'uploadFile'],
  ['POST', /^\/projects\/([\w-]+)\/files\/raw-upload$/, 'uploadFileRaw', 'raw'],
  ['GET', /^\/projects\/([\w-]+)\/files\/([\w-]+)\/raw$/, 'fileRaw', 'raw'],
  ['GET', /^\/projects\/([\w-]+)\/files\/([\w-]+)\/text$/, 'fileText'],
  ['DELETE', /^\/projects\/([\w-]+)\/files\/([\w-]+)$/, 'deleteFile'],
  ['GET', /^\/derived\/status$/, 'derivedStatus'],
  ['DELETE', /^\/derived$/, 'cleanDerived'],
  ['POST', /^\/embedding\/test$/, 'testEmbedding'],
  ['GET', /^\/projects\/([\w-]+)\/embedding\/status$/, 'projectEmbeddingStatus'],
  ['POST', /^\/projects\/([\w-]+)\/embedding\/build$/, 'projectEmbeddingBuild', 'stream'],
  ['DELETE', /^\/projects\/([\w-]+)\/embedding$/, 'deleteProjectEmbedding'],
  ['GET', /^\/projects\/([\w-]+)\/outline$/, 'getOutline'],
  ['PUT', /^\/projects\/([\w-]+)\/outline$/, 'putOutline'],
  ['POST', /^\/projects\/([\w-]+)\/outline\/import$/, 'importOutline'],
  ['POST', /^\/projects\/([\w-]+)\/manuscript\/import$/, 'importManuscript'],
  ['POST', /^\/projects\/([\w-]+)\/lint$/, 'runLint'],
  ['POST', /^\/projects\/([\w-]+)\/academic-checks$/, 'checkAcademic'],
  ['POST', /^\/projects\/([\w-]+)\/search$/, 'searchBook'],
  ['POST', /^\/projects\/([\w-]+)\/search\/replace\/preview$/, 'previewBookReplace'],
  ['POST', /^\/projects\/([\w-]+)\/search\/replace\/apply$/, 'applyBookReplace'],
  ['GET', /^\/projects\/([\w-]+)\/review-list$/, 'getReviewList'],
  ['PATCH', /^\/projects\/([\w-]+)\/review-list\/(rv[a-f0-9]{16})$/, 'updateReviewItem'],
  ['POST', /^\/projects\/([\w-]+)\/style-profile\/extract$/, 'extractStyleProfile'],
  ['POST', /^\/projects\/([\w-]+)\/chapters\/([\w-]+)\/insights$/, 'chapterInsights'],
  ['POST', /^\/projects\/([\w-]+)\/chapters\/([\w-]+)\/audit$/, 'chapterAudit'],
  ['POST', /^\/projects\/([\w-]+)\/chapters\/([\w-]+)\/plan$/, 'chapterPlan'],
  ['POST', /^\/projects\/([\w-]+)\/outline\/audit$/, 'outlineAudit'],
  ['POST', /^\/projects\/([\w-]+)\/chapters\/([\w-]+)\/plan-ai\/rewrite$/, 'planAiRewrite'],
  ['POST', /^\/projects\/([\w-]+)\/chapters\/([\w-]+)\/plan-ai\/rewrite\/apply$/, 'planAiRewriteApply'],
  ['POST', /^\/projects\/([\w-]+)\/chapters\/([\w-]+)\/plan-ai\/draft$/, 'planAiDraft'],
  ['POST', /^\/projects\/([\w-]+)\/chapters\/([\w-]+)\/plan-ai\/draft\/apply$/, 'planAiDraftApply'],
  ['POST', /^\/projects\/([\w-]+)\/chapters\/([\w-]+)\/plan-ai\/organize$/, 'planAiOrganize'],
  ['POST', /^\/projects\/([\w-]+)\/chapters\/([\w-]+)\/plan-ai\/organize\/apply$/, 'planAiOrganizeApply'],
  ['POST', /^\/projects\/([\w-]+)\/audit$/, 'auditManuscript'],
  ['POST', /^\/projects\/([\w-]+)\/chapters\/([\w-]+)\/generate$/, 'generateChapter', 'stream'],
  ['PUT', /^\/projects\/([\w-]+)\/chapters\/([\w-]+)\/draft$/, 'putChapterDraft'],
  ['GET', /^\/projects\/([\w-]+)\/chapters\/([\w-]+)\/doc$/, 'getChapterDoc'],
  ['PUT', /^\/projects\/([\w-]+)\/chapters\/([\w-]+)\/doc$/, 'putChapterDoc'],
  ['PUT', /^\/projects\/([\w-]+)\/chapters\/([\w-]+)\/comments$/, 'putChapterComments'],
  ['POST', /^\/projects\/([\w-]+)\/revise$/, 'revise', 'stream'],
  ['POST', /^\/projects\/([\w-]+)\/writing-ai\/preview$/, 'writingAiPreview', 'stream'],
  ['POST', /^\/projects\/([\w-]+)\/writing-ai\/apply$/, 'writingAiApply'],
  ['POST', /^\/projects\/([\w-]+)\/writing-ai\/validate$/, 'writingAiValidate'],
  ['POST', /^\/projects\/([\w-]+)\/assistant\/chat$/, 'assistantChat', 'stream'],
  ['POST', /^\/projects\/([\w-]+)\/assistant\/digest$/, 'assistantDigest', 'stream'],
  ['POST', /^\/projects\/([\w-]+)\/assistant\/draft$/, 'assistantDraft'],
  ['POST', /^\/projects\/([\w-]+)\/assistant\/relation$/, 'assistantRelation'],
  ['POST', /^\/projects\/([\w-]+)\/assistant\/retrieve$/, 'retrieveAssistantEvidence'],
  ['POST', /^\/projects\/([\w-]+)\/assistant\/scope\/preview$/, 'previewAssistantScope'],
  ['GET', /^\/projects\/([\w-]+)\/assistant\/context-search$/, 'searchAssistantContext'],
  ['GET', /^\/projects\/([\w-]+)\/assistant\/source-structure$/, 'getAssistantSourceStructure'],
  ['POST', /^\/projects\/([\w-]+)\/assistant\/presets$/, 'saveAssistantContextPreset'],
  ['DELETE', /^\/projects\/([\w-]+)\/assistant\/presets\/([\w-]+)$/, 'deleteAssistantContextPreset'],
  ['POST', /^\/projects\/([\w-]+)\/assistant\/read$/, 'readAssistantMaterials'],
  ['PATCH', /^\/projects\/([\w-]+)\/assistant\/sessions\/([\w-]+)\/messages\/([\w-]+)$/, 'patchAssistantMessage'],
  ['DELETE', /^\/projects\/([\w-]+)\/assistant\/sessions\/([\w-]+)\/messages\/([\w-]+)$/, 'deleteAssistantMessage'],
  ['POST', /^\/projects\/([\w-]+)\/assistant\/web-search$/, 'assistantWebSearch'],
  ['POST', /^\/projects\/([\w-]+)\/assistant\/reviewer-response$/, 'reviewerResponseLetter'],
  ['GET', /^\/projects\/([\w-]+)\/assistant\/memory$/, 'getAssistantMemory'],
  ['POST', /^\/projects\/([\w-]+)\/assistant\/memory$/, 'addAssistantMemory'],
  ['PATCH', /^\/projects\/([\w-]+)\/assistant\/memory\/([\w-]+)$/, 'updateAssistantMemory'],
  ['DELETE', /^\/projects\/([\w-]+)\/assistant\/memory\/([\w-]+)$/, 'deleteAssistantMemory'],
  ['PUT', /^\/projects\/([\w-]+)\/assistant\/threads$/, 'saveAssistantThread'],
  ['GET', /^\/projects\/([\w-]+)\/assistant\/workspace$/, 'getAssistantWorkspace'],
  ['GET', /^\/projects\/([\w-]+)\/assistant\/legacy-threads$/, 'listLegacyAssistantThreads'],
  ['POST', /^\/projects\/([\w-]+)\/assistant\/sessions$/, 'createAssistantSession'],
  ['PATCH', /^\/projects\/([\w-]+)\/assistant\/sessions\/([\w-]+)$/, 'patchAssistantSession'],
  ['DELETE', /^\/projects\/([\w-]+)\/assistant\/sessions\/([\w-]+)$/, 'deleteAssistantSession'],
  ['POST', /^\/projects\/([\w-]+)\/assistant\/sessions\/([\w-]+)\/messages$/, 'appendAssistantMessage'],
  ['POST', /^\/projects\/([\w-]+)\/assistant\/artifacts$/, 'createAssistantArtifact'],
  ['PATCH', /^\/projects\/([\w-]+)\/assistant\/artifacts\/([\w-]+)$/, 'patchAssistantArtifact'],
  ['DELETE', /^\/projects\/([\w-]+)\/assistant\/artifacts\/([\w-]+)$/, 'deleteAssistantArtifact'],
  ['POST', /^\/projects\/([\w-]+)\/assistant\/artifacts\/([\w-]+)\/review-item$/, 'reviewAssistantArtifactItem'],
  ['POST', /^\/projects\/([\w-]+)\/assistant\/artifacts\/([\w-]+)\/apply$/, 'applyAssistantArtifact'],
  ['POST', /^\/projects\/([\w-]+)\/assistant\/artifacts\/([\w-]+)\/undo$/, 'undoAssistantArtifact'],
  ['GET', /^\/projects\/([\w-]+)\/ai-tasks$/, 'listAiTasks'],
  ['DELETE', /^\/projects\/([\w-]+)\/ai-tasks$/, 'clearAiTasks'],
  ['DELETE', /^\/projects\/([\w-]+)\/ai-tasks\/([\w-]+)$/, 'deleteAiTask'],
  ['GET', /^\/projects\/([\w-]+)\/history\/notes\/([\w-]+)$/, 'listNoteHistory'],
  ['GET', /^\/projects\/([\w-]+)\/history\/notes\/([\w-]+)\/([A-Za-z0-9_-]+)$/, 'getNoteHistoryEntry'],
  ['POST', /^\/projects\/([\w-]+)\/history\/notes\/([\w-]+)\/restore$/, 'restoreNoteHistory'],
  ['GET', /^\/projects\/([\w-]+)\/history\/chapters\/([\w-]+)$/, 'listChapterHistory'],
  ['GET', /^\/projects\/([\w-]+)\/history\/chapters\/([\w-]+)\/([A-Za-z0-9_-]+)$/, 'getChapterHistoryEntry'],
  ['POST', /^\/projects\/([\w-]+)\/history\/chapters\/([\w-]+)\/restore$/, 'restoreChapterHistory'],
  ['GET', /^\/projects\/([\w-]+)\/versions$/, 'listVersions'],
  ['POST', /^\/projects\/([\w-]+)\/versions$/, 'createVersion'],
  ['GET', /^\/projects\/([\w-]+)\/versions\/([\w-]+)$/, 'getVersion'],
  ['PATCH', /^\/projects\/([\w-]+)\/versions\/([\w-]+)$/, 'updateVersionMeta'],
  ['POST', /^\/projects\/([\w-]+)\/versions\/([\w-]+)\/restore$/, 'restoreVersion'],
  ['POST', /^\/projects\/([\w-]+)\/versions\/([\w-]+)\/restore-part$/, 'restoreVersionPart'],
  ['GET', /^\/projects\/([\w-]+)\/plan-versions$/, 'listPlanVersions'],
  ['POST', /^\/projects\/([\w-]+)\/plan-versions$/, 'createPlanVersion'],
  ['GET', /^\/projects\/([\w-]+)\/plan-versions\/([\w-]+)$/, 'getPlanVersion'],
  ['PATCH', /^\/projects\/([\w-]+)\/plan-versions\/([\w-]+)$/, 'updatePlanVersionMeta'],
  ['POST', /^\/projects\/([\w-]+)\/plan-versions\/([\w-]+)\/restore$/, 'restorePlanVersion'],
  ['GET', /^\/projects\/([\w-]+)\/citations\/check$/, 'checkCitations'],
  ['POST', /^\/projects\/([\w-]+)\/export$/, 'exportProject', 'export'],
  ['POST', /^\/projects\/([\w-]+)\/export\/layout-preview$/, 'previewExportLayout', 'export'],
  ['POST', /^\/projects\/([\w-]+)\/export\/import\/preview$/, 'previewExportImport'],
  ['POST', /^\/projects\/([\w-]+)\/export\/import\/apply$/, 'applyExportImport'],
  ['POST', /^\/projects\/([\w-]+)\/backup$/, 'backupProject'],
  ['GET', /^\/data\/location$/, 'dataLocation'],
  ['POST', /^\/data\/location\/set$/, 'setDataLocation'],
  ['POST', /^\/data\/location\/change$/, 'changeDataLocation'],
  ['POST', /^\/data\/location\/revert$/, 'revertDataLocation'],
  ['POST', /^\/data\/location\/retry$/, 'retryDataLocation'],
  ['POST', /^\/data\/location\/cleanup$/, 'cleanupLocationTarget'],
  ['GET', /^\/data\/status$/, 'dataStatus'],
  ['GET', /^\/data\/health$/, 'dataHealth'],
  ['GET', /^\/data\/writing-activity$/, 'writingActivity'],
  ['PATCH', /^\/data\/settings$/, 'updateBackupSettings'],
  ['POST', /^\/data\/open$/, 'openDataDir'],
  ['POST', /^\/data\/open-backups$/, 'openBackupsDir'],
  ['POST', /^\/data\/quick-backup$/, 'quickBackup'],
  ['GET', /^\/backups$/, 'listBackups'],
  ['POST', /^\/backups\/verify$/, 'verifyBackup'],
  ['POST', /^\/backups\/restore$/, 'restoreBackup'],
  ['POST', /^\/backups\/auto-run$/, 'runAutoBackup'],
  ['GET', /^\/git\/status$/, 'gitStatus'],
  ['PUT', /^\/git\/settings$/, 'saveGitSettings'],
  ['POST', /^\/git\/repo$/, 'createGithubRepo'],
  ['POST', /^\/git\/sync$/, 'syncGit'],
  ['POST', /^\/git\/restore$/, 'restoreGitFromRemote'],
  ['GET', /^\/trash$/, 'listTrash'],
  ['POST', /^\/trash\/restore$/, 'restoreTrash'],
  ['POST', /^\/trash\/purge$/, 'purgeTrash'],
  ['DELETE', /^\/trash$/, 'emptyTrash'],
]

/** 数据目录切换 / 迁移只读期间仍允许访问的接口（只读查询与位置恢复操作）。 */
const BLOCK_ALLOW = new Set(['health', 'dataLocation', 'revertDataLocation', 'retryDataLocation', 'changeDataLocation', 'cleanupLocationTarget'])

function matchRoute(method, sub) {
  for (const [m, re, key, call = 'json'] of ROUTES) {
    if (m !== method) continue
    const hit = sub.match(re)
    if (hit) return { key, params: hit.slice(1), call, method: m }
  }
  return null
}

export async function dispatch(app, req, res, timingLog) {
  res.__wdLocale = requestLocaleFromHeaders(req.headers)
  const handlers = app.handlers
  const runtime = app.runtime || {}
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
  const block = typeof runtime.getBlock === 'function' ? runtime.getBlock() : null
  if (block && !BLOCK_ALLOW.has(hit.key)) {
    const code = block.mode === 'migrating' ? 'DATA_DIR_MIGRATING' : 'DATA_DIR_RESTART_REQUIRED'
    sendJson(res, 503, { error: block.message || '数据目录正在切换，请稍候或重启 DSH', code })
    return
  }
  const handler = handlers[hit.key]
  if (typeof handler !== 'function') {
    if (runtime.location && !runtime.store) {
      sendJson(res, 503, { error: runtime.location.info().reason || '数据目录暂不可用，请先在设置中确认数据目录', code: 'DATA_DIR_UNAVAILABLE' })
    } else {
      sendJson(res, 404, { error: `未知接口：${req.method} ${sub}` })
    }
    return
  }
  try {
    const aiStore = runtime.store || null
    let result
    if (hit.call === 'raw') {
      result = await handler(req, res, ...hit.params)
    } else if (hit.call === 'stream') {
      const body = await readJsonBody(req)
      result = await runAiRoute(aiStore, hit, body, () => handler(req, res, ...hit.params, body), runtime.aiRetainContent)
    } else if (hit.call === 'export') {
      const body = await readJsonBody(req)
      result = await runAiRoute(aiStore, hit, body, () => handler(...hit.params, body, res), runtime.aiRetainContent)
    } else if (hit.method === 'GET') {
      // GET handlers may read query parameters (e.g. notes?summary=1); extra args are ignored otherwise.
      result = await handler(...hit.params, url.searchParams)
    } else {
      const body = await readJsonBody(req)
      result = await runAiRoute(aiStore, hit, body, () => handler(...hit.params, body), runtime.aiRetainContent)
    }
    if (result !== undefined && !res.writableEnded && !res.headersSent) {
      sendJson(res, 200, result)
    }
  } catch (error) {
    // 有些领域错误（WRITE_BUSY / STORE_DISPOSED / PROJECT_DIR_MISSING 等）用普通 Error 携带 status；
    // 统一按状态码取值，避免 503 / 404 被误降级成 500 丢失 code 与可读提示。
    const rawStatus = error && Number(error.status)
    const status = error instanceof HttpError
      ? error.status
      : (Number.isInteger(rawStatus) && rawStatus >= 400 && rawStatus < 600 ? rawStatus : 500)
    const rawMessage = error?.message || String(error)
    // 5xx 默认只回固定文案：内部异常 message 可能含绝对路径、远程地址等，完整细节只进宿主日志。
    // DATA_CORRUPT 的消息是面向用户的数据损坏提示（只含文件名），保留以便排查。
    const exposeMessage = status < 500 || status === 503 || (error && (error.code === 'DATA_CORRUPT' || error.code === 'MIGRATION_FAILED'))
    const message = exposeMessage ? rawMessage : '服务器内部错误，请查看宿主日志'
    if (!res.headersSent) {
      const payload = { error: message }
      if (exposeMessage && error && typeof error.code === 'string' && error.code) payload.code = error.code
      if (error && typeof error.currentRevision === 'number') payload.currentRevision = error.currentRevision
      if (error && typeof error.currentUpdatedAt === 'string' && error.currentUpdatedAt) payload.currentUpdatedAt = error.currentUpdatedAt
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

/** 第七轮：模型调用型路由建立 AI 任务记录上下文（只影响 src/ai-tasks.js 的异步本地存储；其他路由直接执行）。 */
function runAiRoute(store, hit, body, fn, getRetainContent) {
  const meta = aiTaskMetaFor(store, hit.key, hit.params, body)
  if (!meta) return fn()
  let retainContent = true
  try {
    if (typeof getRetainContent === 'function') retainContent = getRetainContent() !== false
  } catch { /* 读取设置失败时保持原行为，不影响主请求 */ }
  return runInAiTask(store, meta, fn, { retainContent })
}
