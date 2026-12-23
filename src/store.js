import fs from 'node:fs'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { normalizeWritingStats } from './shared/writing-stats.js'
import { createStorage } from './storage.js'
import { createOutlineStore } from './store-outline.js'
import { createVersionStore } from './store-versions.js'
import { createStorePersistence } from './store-persistence.js'

export const CURRENT_SCHEMA_VERSION = 1

export const genId = prefix => `${prefix}_${Date.now().toString(36)}${randomBytes(3).toString('hex')}`

const nowIso = () => new Date().toISOString()

/** File-backed store: one directory per writing project under <dataDir>/projects. */
export function createStore(dataDir) {
  const projectsRoot = path.join(dataDir, 'projects')
  const trashRoot = path.join(dataDir, 'trash')
  fs.mkdirSync(projectsRoot, { recursive: true })
  const storage = createStorage(dataDir)
  let afterWriteHandlers = []

  const dirOf = id => path.join(projectsRoot, id)
  const fileOf = (id, name) => path.join(dirOf(id), name)
  const filesTextDir = id => fileOf(id, 'filesText')
  const filesTextPath = (id, fid) => path.join(filesTextDir(id), `${fid}.txt`)

  // Per-project in-process write queue: serializes async read-modify-write operations.
  // 约定：凡是「读 → 改 → 写」的异步操作都必须放进 withProject，否则并发请求会互相覆盖
  // （典型后果：project.json 丢改名、outlineRevision 回退引发假冲突、versions.json 丢条目）。
  // 队列里只做读改写；耗时的外部调用（Zotero、LLM）放在队列外，拿到结果后再入队落盘。
  const projectQueues = new Map()
  function withProject(id, fn) {
    const prev = projectQueues.get(id) || Promise.resolve()
    const next = prev.then(fn, fn)
    const settled = next.catch(() => {})
    projectQueues.set(id, settled)
    settled.finally(() => {
      if (projectQueues.get(id) === settled) projectQueues.delete(id)
    })
    return next
  }

  function readJson(file, fallback) {
    let raw
    try {
      raw = fs.readFileSync(file, 'utf8')
    } catch (error) {
      if (error && error.code === 'ENOENT') return fallback
      throw error
    }
    try {
      return JSON.parse(raw)
    } catch (error) {
      // Never silently treat corrupt data as empty: preserve the original file and surface the failure.
      const stamp = `${Date.now()}-${randomBytes(2).toString('hex')}`
      const backup = `${file}.corrupt-${stamp}`
      try { fs.renameSync(file, backup) } catch { /* ignore backup failure; still report */ }
      const err = new Error(`数据文件损坏（${path.basename(file)}），原文件已备份为 ${path.basename(backup)}：${error.message}`)
      err.code = 'DATA_CORRUPT'
      err.backupPath = backup
      throw err
    }
  }

  function writeJson(file, value) {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const tmp = `${file}.tmp-${process.pid}-${Date.now()}-${randomBytes(2).toString('hex')}`
    const data = JSON.stringify(value, null, 1)
    const fd = fs.openSync(tmp, 'w')
    try {
      fs.writeFileSync(fd, data)
      fs.fsyncSync(fd)
    } finally {
      fs.closeSync(fd)
    }
    fs.renameSync(tmp, file)
    notifyAfterWrite()
  }

  function notifyAfterWrite() {
    for (const fn of afterWriteHandlers) {
      try { fn() } catch { /* 自动备份 / Git 同步调度失败不能影响写入 */ }
    }
  }

  /** 写入后钩子：所有 JSON 写入都会触发一次防抖检查（本机自动备份、Git 自动同步各一个监听）。 */
  function addAfterWrite(fn) { if (typeof fn === 'function') afterWriteHandlers.push(fn) }

  const outlineStore = createOutlineStore({ fileOf, readJson, writeJson, writeJsonText })
  const {
    getOutline, getOutlineStats, readStructure, getChapterState, saveChapterContent,
    saveChapterComments, saveOutline, readChapterDoc, writeChapterDoc, trashChapterDoc,
  } = outlineStore
  const versionStore = createVersionStore({ fileOf, dirOf, readJson, writeJson, writeJsonText })
  const {
    getVersionIndex, saveVersionIndex, saveVersionSnapshot, getVersionSnapshot, deleteVersionSnapshot,
  } = versionStore
  const persistence = createStorePersistence(storage, notifyAfterWrite)
  const {
    projectDirExists, projectPath, projectFileExists, projectFileStat, readProjectFile, readProjectFileText,
    readProjectJson, writeProjectFile, writeProjectJson, removeProjectFile, moveProjectFile, listProjectDir,
    listProjectTree, projectDirSize, ensureProjectDir,
    fileBlobPath, fileBlobExists, fileBlobStat, writeFileBlob, readFileBlob, readFileBlobHead, removeFileBlob,
    renameFileBlob, copyFileBlobFrom, createFileBlobReadStream, createFileBlobWriteStream,
    dataPath, dataExists, dataStat, listDataDir, readDataJson, writeDataFile, writeDataJson, ensureDataDir,
    removeDataFile, moveDataFile, copyDataFile, dataDirSize,
  } = persistence


  function listProjectIds() {
    try {
      return fs
        .readdirSync(projectsRoot, { withFileTypes: true })
        .filter(d => d.isDirectory())
        .map(d => d.name)
        .filter(id => fs.existsSync(fileOf(id, 'project.json')))
    } catch {
      return []
    }
  }

  function migrateProject(project) {
    if (!project || typeof project !== 'object') return project
    let changed = false
    if (!project.schemaVersion) {
      project.schemaVersion = CURRENT_SCHEMA_VERSION
      changed = true
    }
    if (typeof project.outlineRevision !== 'number' || !Number.isFinite(project.outlineRevision)) {
      project.outlineRevision = 0
      changed = true
    }
    if (typeof project.important !== 'boolean') {
      project.important = false
      changed = true
    }
    if (project.archivedAt === undefined) {
      project.archivedAt = null
      changed = true
    }
    if (changed) writeJson(fileOf(project.id, 'project.json'), project)
    return project
  }

  function getProject(id) {
    return migrateProject(readJson(fileOf(id, 'project.json'), null))
  }

  function saveProject(project) {
    project.schemaVersion = project.schemaVersion || CURRENT_SCHEMA_VERSION
    if (typeof project.outlineRevision !== 'number') project.outlineRevision = 0
    project.updatedAt = nowIso()
    writeJson(fileOf(project.id, 'project.json'), project)
    return project
  }

  function touchProject(id) {
    const p = getProject(id)
    if (!p) return null
    p.updatedAt = nowIso()
    writeJson(fileOf(id, 'project.json'), p)
    return p
  }

  function createProject(project) {
    project.schemaVersion = CURRENT_SCHEMA_VERSION
    if (typeof project.outlineRevision !== 'number') project.outlineRevision = 0
    if (typeof project.important !== 'boolean') project.important = false
    if (project.archivedAt === undefined) project.archivedAt = null
    fs.mkdirSync(dirOf(project.id), { recursive: true })
    fs.mkdirSync(fileOf(project.id, 'files'), { recursive: true })
    fs.mkdirSync(fileOf(project.id, 'filesText'), { recursive: true })
    fs.mkdirSync(fileOf(project.id, 'versions'), { recursive: true })
    fs.mkdirSync(fileOf(project.id, 'chapters'), { recursive: true })
    writeJson(fileOf(project.id, 'project.json'), project)
    writeJson(fileOf(project.id, 'notes.json'), [])
    writeJson(fileOf(project.id, 'outline.json'), [])
    writeJson(fileOf(project.id, 'refs.json'), [])
    writeJson(fileOf(project.id, 'files.json'), [])
    writeJson(fileOf(project.id, 'versions.json'), [])
    return project
  }

  function deleteProject(id) {
    const dir = dirOf(id)
    if (!fs.existsSync(dir)) return null
    // Soft-delete: move the whole project directory into <dataDir>/trash instead of rm -rf.
    const trashDir = path.join(trashRoot, 'projects')
    fs.mkdirSync(trashDir, { recursive: true })
    const dest = path.join(trashDir, `${id}-${Date.now()}`)
    fs.renameSync(dir, dest)
    return dest
  }

  const listProjects = () => listProjectIds().map(id => getProject(id)).filter(Boolean)

  /**
   * 旧笔记的整理状态（processedAt）一次性推导（2026-12-20 笔记页重构）：
   * 有用户标题 / 有标签 / 有 AI 摘要 / 已挂章节的旧笔记视为「已整理」，其余落「收件箱」。
   * 推导后立刻写回，后续缺省字段不再被重新判定；新建笔记一律显式写 processedAt（null = 收件箱）。
   */
  function deriveLegacyProcessedAt(note, linked) {
    if (!note || typeof note !== 'object') return null
    const stamp = note.updatedAt || note.createdAt || nowIso()
    if (linked) return stamp
    if (Array.isArray(note.tags) && note.tags.filter(Boolean).length) return stamp
    if (note.aiSummary) return stamp
    if (note.titleEdited === true) return stamp
    const title = String(note.title || '').trim()
    if (!title || title === '未命名笔记') return null
    const src = note.source || {}
    const kind = src.kind || note.kind || ''
    if (!src.kind && !src.itemKey && !src.fileName) return stamp   // 手工创建的本地笔记：标题就是用户起的
    if (kind === 'zotero-annotation' || kind === 'zotero-note') {
      return /(?: · p\.[^ ]+)? · (?:合并批注（\d+ 条）|批注|笔记)$/.test(title) ? null : stamp
    }
    const base = String(src.fileName || '').replace(/\.[^.]+$/, '').trim()
    if (kind === 'file-block') return base && title.startsWith(base + ' · ') ? null : stamp
    if (kind === 'image-note' || src.kind === 'image-file') return base && title !== base && title !== String(src.fileName || '') ? stamp : null
    if (src.kind === 'local-file') return base && title !== base && title !== String(src.fileName || '') ? stamp : null
    return stamp
  }

  const getNotes = id => {
    const notes = readJson(fileOf(id, 'notes.json'), [])
    if (Array.isArray(notes) && notes.some(n => n && typeof n === 'object' && !Object.prototype.hasOwnProperty.call(n, 'processedAt'))) {
      let linked = new Set()
      try {
        const outline = readJson(fileOf(id, 'outline.json'), [])
        const walk = nodes => {
          for (const n of Array.isArray(nodes) ? nodes : []) {
            if (!n || typeof n !== 'object') continue
            for (const nid of (Array.isArray(n.noteIds) ? n.noteIds : [])) linked.add(nid)
            walk(n.children)
          }
        }
        walk(outline)
      } catch { linked = new Set() }
      let changed = false
      for (const n of notes) {
        if (!n || typeof n !== 'object' || Object.prototype.hasOwnProperty.call(n, 'processedAt')) continue
        n.processedAt = deriveLegacyProcessedAt(n, linked.has(n.id))
        changed = true
      }
      if (changed) { try { writeJson(fileOf(id, 'notes.json'), notes) } catch { /* 下次读取再试 */ } }
    }
    return notes
  }
  const saveNotes = (id, notes) => writeJson(fileOf(id, 'notes.json'), notes)

  const getRefs = id => readJson(fileOf(id, 'refs.json'), [])
  const saveRefs = (id, refs) => writeJson(fileOf(id, 'refs.json'), refs)
  /* P2 本地元数据覆盖：refs.json 始终是 Zotero 的原始投影；ref-overrides.json 存项目级的本地修正，读「有效文献」时叠加 */
  const getRefOverrides = id => readJson(fileOf(id, 'ref-overrides.json'), {})
  const saveRefOverrides = (id, overrides) => writeJson(fileOf(id, 'ref-overrides.json'), overrides || {})
  /** 有效文献表 = Zotero 投影 + 本地覆盖；每条带 localOverrides（被覆盖字段）与 localOverrideOriginals（Zotero 原值）供 UI 展示与恢复 */
  const getEffectiveRefs = id => {
    const refs = getRefs(id)
    const overrides = getRefOverrides(id) || {}
    return (refs || []).map(r => {
      const ov = r && r.key ? overrides[r.key] : null
      if (!ov || typeof ov !== 'object' || !Object.keys(ov).length) return r
      const originals = {}
      for (const k of Object.keys(ov)) originals[k] = r[k]
      return { ...r, ...ov, localOverrides: { ...ov }, localOverrideOriginals: originals }
    })
  }

  /* ── Zotero 同步保护：同步前备份 + 同步日志（方案 P0） ──
   * 备份写在项目目录 .sync-backups/<kind>-<时间戳>.json（每类保留最近 10 份，不进版本历史）；
   * 日志写在 sync-log.json（最近 50 条），只记动作与计数，用于排查「什么时候同步改了什么」。 */
  const syncBackupsDir = id => fileOf(id, '.sync-backups')
  function backupSync(id, kind, payload) {
    const dir = syncBackupsDir(id)
    try {
      fs.mkdirSync(dir, { recursive: true })
      const stamp = new Date().toISOString().replace(/[:.]/g, '-')
      fs.writeFileSync(path.join(dir, `${kind}-${stamp}.json`), JSON.stringify(payload ?? null), 'utf8')
      const files = fs.readdirSync(dir).filter(f => f.startsWith(`${kind}-`) && f.endsWith('.json')).sort()
      for (const old of files.slice(0, Math.max(0, files.length - 10))) {
        try { fs.rmSync(path.join(dir, old)) } catch { /* ignore */ }
      }
    } catch { /* 备份失败不阻塞主流程 */ }
  }
  const getSyncLog = id => readJson(fileOf(id, 'sync-log.json'), [])
  function appendSyncLog(id, entry) {
    try {
      const list = getSyncLog(id)
      list.push({ at: new Date().toISOString(), ...entry })
      writeJson(fileOf(id, 'sync-log.json'), list.slice(-50))
    } catch { /* ignore */ }
  }

  /* ── files: metadata in files.json, extracted text in filesText/<fid>.txt ── */

  function saveFileText(id, fid, text) {
    if (!fid) return
    const value = String(text ?? '')
    if (!value) return
    fs.mkdirSync(filesTextDir(id), { recursive: true })
    writeJsonText(filesTextPath(id, fid), value)
  }

  function writeJsonText(file, text) {
    const tmp = `${file}.tmp-${process.pid}-${Date.now()}-${randomBytes(2).toString('hex')}`
    const fd = fs.openSync(tmp, 'w')
    try {
      fs.writeFileSync(fd, text, 'utf8')
      fs.fsyncSync(fd)
    } finally {
      fs.closeSync(fd)
    }
    fs.renameSync(tmp, file)
  }

  function getFileText(id, fid) {
    try {
      return fs.readFileSync(filesTextPath(id, fid), 'utf8')
    } catch (error) {
      if (!error || error.code !== 'ENOENT') throw error
    }
    // Legacy fallback: files.json used to embed text directly.
    const raw = readJson(fileOf(id, 'files.json'), [])
    const rec = Array.isArray(raw) ? raw.find(r => r && r.id === fid) : null
    return rec && typeof rec.text === 'string' ? rec.text : ''
  }

  function deleteFileText(id, fid) {
    try { fs.unlinkSync(filesTextPath(id, fid)) } catch { /* ignore */ }
  }

  function readFilesMigrated(id) {
    const file = fileOf(id, 'files.json')
    const arr = readJson(file, [])
    if (!Array.isArray(arr)) return []
    let changed = false
    for (const rec of arr) {
      if (!rec || typeof rec !== 'object') continue
      if (Object.prototype.hasOwnProperty.call(rec, 'text')) {
        const text = typeof rec.text === 'string' ? rec.text : ''
        delete rec.text
        if (text) {
          try { saveFileText(id, rec.id, text) } catch { /* keep going */ }
          rec.hasText = true
        } else if (typeof rec.hasText !== 'boolean') {
          rec.hasText = false
        }
        changed = true
      } else if (typeof rec.hasText !== 'boolean') {
        rec.hasText = false
        changed = true
      }
    }
    if (changed) writeJson(file, arr)
    return arr
  }

  const getFiles = id => readFilesMigrated(id)

  function saveFiles(id, files) {
    const arr = (files || []).map(rec => {
      if (!rec || typeof rec !== 'object') return rec
      const next = { ...rec }
      if (Object.prototype.hasOwnProperty.call(next, 'text')) {
        const text = typeof next.text === 'string' ? next.text : ''
        delete next.text
        if (text) {
          saveFileText(id, next.id, text)
          next.hasText = true
        }
      }
      if (typeof next.hasText !== 'boolean') next.hasText = false
      return next
    })
    writeJson(fileOf(id, 'files.json'), arr)
  }

  /** Preserve a deleted note list before mutation. */
  function backupNotes(id) {
    const src = fileOf(id, 'notes.json')
    if (!fs.existsSync(src)) return null
    const dir = fileOf(id, '.trash/notes')
    fs.mkdirSync(dir, { recursive: true })
    const dest = path.join(dir, `notes-${Date.now()}.json`)
    fs.copyFileSync(src, dest)
    return dest
  }

  /** Move a deleted file's blob and extracted text into the project's hidden .trash directory. */
  function backupFile(id, rec) {
    if (!rec) return null
    const destDir = fileOf(id, `.trash/files/${Date.now()}-${rec.id}`)
    fs.mkdirSync(destDir, { recursive: true })
    const blob = path.join(filesDir(id), rec.storedName || rec.id)
    if (fs.existsSync(blob)) {
      try { fs.renameSync(blob, path.join(destDir, rec.storedName || rec.id)) } catch { /* ignore */ }
    }
    const textPath = filesTextPath(id, rec.id)
    if (fs.existsSync(textPath)) {
      try { fs.renameSync(textPath, path.join(destDir, `${rec.id}.txt`)) } catch { /* ignore */ }
    }
    return destDir
  }

  const filesDir = id => fileOf(id, 'files')
  const notesDir = id => fileOf(id, 'notes')
  const exportsDir = id => fileOf(id, 'exports')
  const writingStatsPath = id => fileOf(id, 'writing-stats.json')
  /** 项目写作节奏统计（磁盘不存在时返回空结构）。 */
  function getWritingStats(id) {
    return normalizeWritingStats(readJson(writingStatsPath(id), null))
  }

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
    dataDir,
    addAfterWrite,
    withProject,
    listProjects,
    getProject,
    saveProject,
    touchProject,
    createProject,
    deleteProject,
    getNotes,
    saveNotes,
    backupNotes,
    getOutline,
    getOutlineStats,
    readStructure,
    getChapterState,
    saveChapterContent,
    saveChapterComments,
    saveOutline,
    readChapterDoc,
    writeChapterDoc,
    trashChapterDoc,
    getRefs,
    saveRefs,
    getRefOverrides,
    saveRefOverrides,
    getEffectiveRefs,
    backupSync,
    getSyncLog,
    appendSyncLog,
    getFiles,
    saveFiles,
    saveFileText,
    getFileText,
    deleteFileText,
    backupFile,
    getVersionIndex,
    saveVersionIndex,
    saveVersionSnapshot,
    getVersionSnapshot,
    deleteVersionSnapshot,
    getAuditCache,
    saveAuditCache,
    getAiThreads,
    saveAiThreads,
    getAiWorkspace,
    saveAiWorkspace,
    getAssistantMemory,
    saveAssistantMemory,
    getAiTasks,
    saveAiTasks,
    getWritingStats,
    listProjectIds,
    /* 持久化边界（批次 3）：项目内文件 / 资料原件 / 数据目录级文件 */
    projectDirExists,
    projectPath,
    projectFileExists,
    projectFileStat,
    readProjectFile,
    readProjectFileText,
    readProjectJson,
    writeProjectFile,
    writeProjectJson,
    removeProjectFile,
    moveProjectFile,
    listProjectDir,
    listProjectTree,
    projectDirSize,
    ensureProjectDir,
    fileBlobPath,
    fileBlobExists,
    fileBlobStat,
    writeFileBlob,
    readFileBlob,
    readFileBlobHead,
    removeFileBlob,
    renameFileBlob,
    copyFileBlobFrom,
    createFileBlobReadStream,
    createFileBlobWriteStream,
    dataPath,
    dataExists,
    dataStat,
    listDataDir,
    readDataJson,
    writeDataFile,
    writeDataJson,
    ensureDataDir,
    removeDataFile,
    moveDataFile,
    copyDataFile,
    dataDirSize,
  }
}
