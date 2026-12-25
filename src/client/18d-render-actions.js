/* ───────────────────────── 渲染层动作接口（08–18 动作层） ─────────────────────────
 * 19* 渲染模块不直接调用 api / postSse，也不直接拼接接口路径；
 * 所有网络写入与读取在这里收口，渲染层只消费返回值 / 事件。
 */

function restoreArchivedProjectRequest(pid) {
  return api(`/projects/${pid}`, { method: 'PATCH', body: { archivedAt: null } })
}

function checkProjectCitationsRequest(pid) {
  return api(`/projects/${pid}/citations/check`)
}

function updateNoteProcessedRequest(pid, noteId, processedAt) {
  return api(`/projects/${pid}/notes/${noteId}`, { method: 'PUT', body: { processedAt } })
}

function saveNoteFromDetailRequest(pid, noteId, payload) {
  if (noteId) return api(`/projects/${pid}/notes/${noteId}`, { method: 'PUT', body: payload })
  return api(`/projects/${pid}/notes`, { method: 'POST', body: payload })
}

function fetchNoteDetailRequest(pid, noteId) {
  return api(`/projects/${pid}/notes/${noteId}`)
}

function deleteNoteRequest(pid, noteId) {
  return api(`/projects/${pid}/notes/${noteId}`, { method: 'DELETE' })
}

function fetchNoteZoteroMediaRequest(pid, noteId) {
  return api(`/projects/${pid}/notes/${noteId}/zotero-media`)
}

function fetchNoteHistoryListRequest(pid, noteId) {
  return api(`/projects/${pid}/history/notes/${noteId}`)
}

function restoreNoteHistoryRequest(pid, noteId, entryId) {
  return api(`/projects/${pid}/history/notes/${noteId}/restore`, { method: 'POST', body: { entryId } })
}

function fetchNoteHistoryEntryRequest(pid, noteId, entryId) {
  return api(`/projects/${pid}/history/notes/${noteId}/${entryId}`)
}

function publishNoteToZoteroRequest(pid, noteId) {
  return api(`/projects/${pid}/notes/${noteId}/zotero-publish`, { method: 'POST', body: {} })
}

function createNoteRequest(pid, payload) {
  return api(`/projects/${pid}/notes`, { method: 'POST', body: payload })
}

function fetchZoteroCandidatesRequest(pid, itemKeys) {
  return api(`/projects/${pid}/notes/zotero-candidates`, { method: 'POST', body: { itemKeys } })
}

function adoptZoteroNotesRequest(pid, keys) {
  return api(`/projects/${pid}/notes/adopt`, { method: 'POST', body: { keys } })
}

function fetchNotesSummaryRequest(pid) {
  return api(`/projects/${pid}/notes?summary=1`)
}

function updateProjectModelRequest(pid, model) {
  return api(`/projects/${pid}`, { method: 'PATCH', body: { model } })
}

function persistNoteOrderRequest(pid, noteOrder) {
  return api(`/projects/${pid}`, { method: 'PATCH', body: { noteOrder } })
}

function saveTerminologyRequest(pid, terminology) {
  return api(`/projects/${pid}`, { method: 'PATCH', body: { terminology } })
}

function fetchFileTextRequest(pid, fileId) {
  return api(`/projects/${pid}/files/${fileId}/text`)
}

function applyZoteroSyncRequest(pid, noteIds) {
  return api(`/projects/${pid}/notes/zotero-sync/apply`, { method: 'POST', body: { noteIds } })
}

function checkZoteroSyncRequest(pid) {
  return api(`/projects/${pid}/notes/zotero-sync/check`, { method: 'POST' })
}

function resolveZoteroSyncNoteRequest(pid, noteId, action) {
  return api(`/projects/${pid}/notes/${noteId}/zotero-sync/${action}`, { method: 'POST', body: {} })
}

function fetchFileRawRequest(pid, fileId) {
  return api(`/projects/${pid}/files/${fileId}/raw`, { raw: true })
}

function fetchChapterDocRequest(pid, chapterId) {
  return api(`/projects/${pid}/chapters/${chapterId}/doc`)
}

function fetchChapterHistoryListRequest(pid, chapterId) {
  return api(`/projects/${pid}/history/chapters/${chapterId}`)
}

function restoreChapterHistoryRequest(pid, chapterId, entryId) {
  return api(`/projects/${pid}/history/chapters/${chapterId}/restore`, { method: 'POST', body: { entryId } })
}

function fetchChapterHistoryEntryRequest(pid, chapterId, entryId) {
  return api(`/projects/${pid}/history/chapters/${chapterId}/${entryId}`)
}

function runTextLintRequest(pid) {
  return api(`/projects/${pid}/lint`, { method: 'POST', body: {} })
}

function saveAssistantThreadRequest(pid, key, snapshot) {
  return api(`/projects/${pid}/assistant/threads`, { method: 'PUT', body: { key, ...snapshot } })
}

function streamAssistantChatRequest(pid, payload, signal, onEvent) {
  return postSse(`/projects/${pid}/assistant/chat`, payload, signal, onEvent)
}

function streamAssistantDigestRequest(pid, payload, signal, onEvent) {
  return postSse(`/projects/${pid}/assistant/digest`, payload, signal, onEvent)
}

function runAssistantDraftRequest(pid, payload) {
  return api(`/projects/${pid}/assistant/draft`, { method: 'POST', body: payload })
}

function runAssistantRelationRequest(pid, payload) {
  return api(`/projects/${pid}/assistant/relation`, { method: 'POST', body: payload })
}

function fetchWritingStatsRequest(pid) {
  return api(`/projects/${pid}/stats`)
}

function fetchWritingActivityRequest() {
  return api('/data/writing-activity?days=365')
}

function fetchAiTasksRequest(pid) {
  return api(`/projects/${pid}/ai-tasks`)
}

function clearAiTasksRequest(pid) {
  return api(`/projects/${pid}/ai-tasks`, { method: 'DELETE' })
}

function deleteAiTaskRequest(pid, taskId) {
  return api(`/projects/${pid}/ai-tasks/${taskId}`, { method: 'DELETE' })
}

function fetchAssistantWorkspaceRequest(pid) {
  return api(`/projects/${pid}/assistant/workspace`)
}

function fetchAssistantMemoryRequest(pid) {
  return api(`/projects/${pid}/assistant/memory`)
}

function createAssistantSessionRequest(pid, body) {
  return api(`/projects/${pid}/assistant/sessions`, { method: 'POST', body })
}

function updateAssistantSessionRequest(pid, sessionId, body) {
  return api(`/projects/${pid}/assistant/sessions/${sessionId}`, { method: 'PATCH', body })
}

function deleteAssistantSessionRequest(pid, sessionId, body) {
  return api(`/projects/${pid}/assistant/sessions/${sessionId}`, { method: 'DELETE', body: body || {} })
}

function retrieveAssistantRequest(pid, body) {
  return api(`/projects/${pid}/assistant/retrieve`, { method: 'POST', body })
}

function previewAssistantScopeRequest(pid, body) {
  return api(`/projects/${pid}/assistant/scope/preview`, { method: 'POST', body })
}

function searchAssistantContextRequest(pid, q, limit) {
  const qs = `q=${encodeURIComponent(String(q || ''))}${limit ? `&limit=${encodeURIComponent(String(limit))}` : ''}`
  return api(`/projects/${pid}/assistant/context-search?${qs}`)
}

function assistantSourceStructureRequest(pid, kind, id) {
  return api(`/projects/${pid}/assistant/source-structure?kind=${encodeURIComponent(String(kind || ''))}&id=${encodeURIComponent(String(id || ''))}`)
}

function saveAssistantContextPresetRequest(pid, body) {
  return api(`/projects/${pid}/assistant/presets`, { method: 'POST', body })
}

function deleteAssistantContextPresetRequest(pid, presetId, body) {
  return api(`/projects/${pid}/assistant/presets/${encodeURIComponent(String(presetId || ''))}`, { method: 'DELETE', body: body || {} })
}

function postAssistantMessageRequest(pid, sessionId, body) {
  return api(`/projects/${pid}/assistant/sessions/${sessionId}/messages`, { method: 'POST', body })
}

function createAssistantArtifactRequest(pid, body) {
  return api(`/projects/${pid}/assistant/artifacts`, { method: 'POST', body })
}

function patchAssistantArtifactRequest(pid, artifactId, body) {
  return api(`/projects/${pid}/assistant/artifacts/${artifactId}`, { method: 'PATCH', body })
}

function deleteAssistantMemoryRequest(pid, memoryId) {
  return api(`/projects/${pid}/assistant/memory/${memoryId}`, { method: 'DELETE' })
}

function patchAssistantMemoryRequest(pid, memoryId, body) {
  return api(`/projects/${pid}/assistant/memory/${memoryId}`, { method: 'PATCH', body })
}

function createAssistantMemoryRequest(pid, body) {
  return api(`/projects/${pid}/assistant/memory`, { method: 'POST', body })
}

function assistantReviewerResponseRequest(pid, body) {
  return api(`/projects/${pid}/assistant/reviewer-response`, { method: 'POST', body })
}

function assistantWebSearchRequest(pid, query) {
  return api(`/projects/${pid}/assistant/web-search`, { method: 'POST', body: { query } })
}

function assistantReviewItemRequest(pid, artifactId, body) {
  return api(`/projects/${pid}/assistant/artifacts/${artifactId}/review-item`, { method: 'POST', body })
}

function reviseRequest(pid, body) {
  return api(`/projects/${pid}/revise`, { method: 'POST', body })
}

function applyAssistantArtifactRequest(pid, artifactId, body) {
  return api(`/projects/${pid}/assistant/artifacts/${artifactId}/apply`, { method: 'POST', body })
}

function undoAssistantArtifactRequest(pid, artifactId, body) {
  return api(`/projects/${pid}/assistant/artifacts/${artifactId}/undo`, { method: 'POST', body })
}

function planChapterRequest(pid, chapterId, body) {
  return api(`/projects/${pid}/chapters/${chapterId}/plan`, { method: 'POST', body })
}

function assistantAuditRequest(kind, pid, chapterId, body) {
  if (kind === 'section') return api(`/projects/${pid}/chapters/${chapterId}/audit`, { method: 'POST', body })
  if (kind === 'outline') return api(`/projects/${pid}/outline/audit`, { method: 'POST', body })
  return api(`/projects/${pid}/audit`, { method: 'POST', body })
}

function patchAssistantMessageRequest(pid, sessionId, messageId, body) {
  return api(`/projects/${pid}/assistant/sessions/${sessionId}/messages/${messageId}`, { method: 'PATCH', body })
}

function assistantReadRequest(pid, requests) {
  return api(`/projects/${pid}/assistant/read`, { method: 'POST', body: { requests } })
}

function assistantWorkspaceCallRequest(pid, path, method, body) {
  return api(`/projects/${pid}${path}`, { method, body })
}

    /** 右栏详情卡的「标题即返回」按钮：用列表名（笔记 / 批注 / 文献 / 对话 / 大纲）取代独立的返回箭头，点击回到列表。 */
    function renderPaneTitleBack(label, onClick, opts = {}) {
      const text = String(label || '')
      const tip = opts.title || (text === '列表' ? '返回列表' : ('返回' + text + '列表'))
      return h('button', {
        class: 'wd-pane-title wd-pane-back' + (opts.className ? ' ' + opts.className : ''),
        type: 'button',
        title: tip,
        'aria-label': tip,
        onClick: e => { if (e && e.stopPropagation) e.stopPropagation(); if (typeof onClick === 'function') onClick(e) },
      }, ic('left', 14), h('span', { class: 'wd-pane-back-t' }, text))
    }
