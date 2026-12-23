export function createAiStore({ fileOf, readJson, writeJson, readStructure }) {
  /* ── AI 统稿增量缓存：按章节保存上一次局部扫描的哈希与问题，重跑时只扫改动过的章节 ── */
  function getAuditCache(id) {
    const raw = readJson(fileOf(id, 'audit-cache.json'), null)
    if (!raw || typeof raw !== 'object' || !raw.entries || typeof raw.entries !== 'object') return { schema: 1, entries: {} }
    return { schema: 1, entries: raw.entries }
  }
  function saveAuditCache(id, cache) {
    const entries = cache && cache.entries && typeof cache.entries === 'object' ? cache.entries : {}
    // 只保留当前大纲仍存在的章节，避免删章后缓存无限增长
    let alive = null
    try {
      const ids = new Set()
      const walk = nodes => { for (const n of (Array.isArray(nodes) ? nodes : [])) { if (n && n.id) ids.add(n.id); walk(n.children) } }
      walk(readStructure(id))
      alive = ids
    } catch { alive = null }
    const clean = {}
    let count = 0
    for (const [cid, entry] of Object.entries(entries)) {
      if (alive && !alive.has(cid)) continue
      if (!entry || typeof entry !== 'object' || typeof entry.key !== 'string') continue
      clean[cid] = { key: entry.key, scannedAt: entry.scannedAt || '', issues: Array.isArray(entry.issues) ? entry.issues : [] }
      count++
      if (count >= 200) break
    }
    writeJson(fileOf(id, 'audit-cache.json'), { schema: 1, entries: clean })
    return { schema: 1, entries: clean }
  }

  /* ── AI 对话历史：项目级 ai-threads.json，接口层统一做规范化与上限 ── */
  function getAiThreads(id) {
    return readJson(fileOf(id, 'ai-threads.json'), null)
  }
  function saveAiThreads(id, doc) {
    writeJson(fileOf(id, 'ai-threads.json'), doc)
    return doc
  }

  /* ── R2：项目级 AI 工作区 ai-workspace.json（规范化和操作在 assistant-workspace.js）── */
  function getAiWorkspace(id) {
    return readJson(fileOf(id, 'ai-workspace.json'), null)
  }
  function saveAiWorkspace(id, doc) {
    writeJson(fileOf(id, 'ai-workspace.json'), doc)
    return doc
  }

  /* ── P3：作者确认过的项目约定 project-memory.json（规范化在 assistant-memory.js）── */
  function getAssistantMemory(id) {
    return readJson(fileOf(id, 'project-memory.json'), null)
  }
  function saveAssistantMemory(id, doc) {
    writeJson(fileOf(id, 'project-memory.json'), doc)
    return doc
  }

  /* ── AI 任务记录：项目级 ai-tasks.json（接口 / 记录器统一做规范化与上限） ── */
  function getAiTasks(id) {
    return readJson(fileOf(id, 'ai-tasks.json'), null)
  }
  function saveAiTasks(id, doc) {
    writeJson(fileOf(id, 'ai-tasks.json'), doc)
    return doc
  }

  return {
    getAuditCache, saveAuditCache, getAiThreads, saveAiThreads, getAiWorkspace, saveAiWorkspace,
    getAssistantMemory, saveAssistantMemory, getAiTasks, saveAiTasks,
  }
}
