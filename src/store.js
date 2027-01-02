import fs from 'node:fs'
import path from 'node:path'
import { randomBytes, createHash } from 'node:crypto'
import { withFileLock } from './file-lock.js'
import { createStorage } from './storage.js'
import { HttpError } from './http.js'
import { runtimeDirFor, allocateFolderName } from './data-location-fs.js'
import { createOutlineStore } from './store-outline.js'
import { createVersionStore } from './store-versions.js'
import { createPlanVersionStore } from './store-plan-versions.js'
import { createStorePersistence } from './store-persistence.js'
import { createNotesStore } from './store-notes.js'
import { createFilesStore, writeJsonText } from './store-files.js'
import { createAiStore } from './store-ai.js'
import { createReviewStore } from './store-review.js'
import { normalizeWritingLanguage } from './shared/writing-language.js'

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
  const PROJECT_ID_RE = /^[\w.-]+$/
  const folderById = new Map()
  let folderConflicts = []

  function projectMetaOfFolder(folder) {
    try {
      const raw = fs.readFileSync(path.join(projectsRoot, folder, 'project.json'), 'utf8')
      const p = JSON.parse(raw)
      if (!p || typeof p.id !== 'string' || !PROJECT_ID_RE.test(p.id) || p.id === '.' || p.id === '..') return null
      const t = Date.parse(p.updatedAt || '')
      return { id: p.id, updatedAt: Number.isFinite(t) ? t : 0 }
    } catch { return null }
  }
  const skipFolderName = name => !name || name.startsWith('.') || name.includes('.replacing-') || name.includes('.restore-tmp-')
  // 冲突记录按「项目 ID + 原文件夹名」去重：每次扫描重建，已隔离的旧记录保留（供设置页提示），不会随请求次数累积。
  const conflictKey = c => `${c.id}\u0000${c.folder}`
  function addFolderConflict(entry) {
    if (folderConflicts.some(c => conflictKey(c) === conflictKey(entry))) return
    folderConflicts = [...folderConflicts, entry]
  }
  function quarantineFolder(folder, id) {
    const conflictsRoot = path.join(projectsRoot, '.conflicts')
    fs.mkdirSync(conflictsRoot, { recursive: true })
    let destName = `${folder}-${Date.now()}`
    if (fs.existsSync(path.join(conflictsRoot, destName))) destName = `${destName}-${randomBytes(2).toString('hex')}`
    const dest = path.join(conflictsRoot, destName)
    try { fs.renameSync(path.join(projectsRoot, folder), dest) } catch { return false }
    addFolderConflict({ id, folder, movedTo: `projects/.conflicts/${destName}` })
    return true
  }
  /** 扫描 projects/ 建 id → 文件夹索引；同 ID 多份时按 updatedAt 较新者生效，另一份隔离到 .conflicts（仅启动时）。 */
  let scanSignature = ''
  function scanProjects({ quarantine = false } = {}) {
    const quarantineNotices = folderConflicts.filter(c => c.movedTo)
    folderConflicts = []
    folderById.clear()
    let entries = []
    try { entries = fs.readdirSync(projectsRoot, { withFileTypes: true }) } catch { scanSignature = ''; return }
    scanSignature = entries.map(e => e.name).sort().join('\u0000')
    const byId = new Map()
    for (const ent of entries) {
      if (!ent.isDirectory() || skipFolderName(ent.name)) continue
      const meta = projectMetaOfFolder(ent.name)
      if (!meta) continue
      if (!byId.has(meta.id)) byId.set(meta.id, [])
      byId.get(meta.id).push({ folder: ent.name, updatedAt: meta.updatedAt })
    }
    for (const [id, list] of byId) {
      list.sort((a, b) => b.updatedAt - a.updatedAt || a.folder.localeCompare(b.folder))
      const winner = list[0]
      folderById.set(id, winner.folder)
      for (const loser of list.slice(1)) {
        if (quarantine && quarantineFolder(loser.folder, id)) continue
        addFolderConflict({ id, folder: loser.folder, movedTo: '' })
      }
    }
    for (const notice of quarantineNotices) addFolderConflict(notice)
  }
  scanProjects({ quarantine: true })
  /** 项目身份认 IDs、落盘用文件夹名；索引里记录的目录不在了（被外部改名/移走）先重扫确认，绝不按旧名新建目录。 */
  function folderForId(id) {
    const pid = String(id ?? '')
    if (!PROJECT_ID_RE.test(pid) || pid === '.' || pid === '..') return null
    let folder = folderById.get(pid)
    if (folder && fs.existsSync(path.join(projectsRoot, folder, 'project.json'))) return folder
    if (!folder || !fs.existsSync(path.join(projectsRoot, folder))) scanProjects({ quarantine: false })
    else scanProjects({ quarantine: false })
    folder = folderById.get(pid) || null
    if (folder && fs.existsSync(path.join(projectsRoot, folder, 'project.json'))) return folder
    return null
  }
  const dirOf = id => {
    const folder = folderForId(id)
    if (!folder) throw new HttpError(404, '项目目录不存在或已被移出', 'PROJECT_DIR_MISSING')
    return path.join(projectsRoot, folder)
  }
  const fileOf = (id, name) => path.join(dirOf(id), name)

  // 数据目录级写队列 + 跨进程文件锁：同一数据目录可能被多个插件实例共享（宿主重载、多窗口），
  // 进程内队列只保证单实例串行，文件锁放在数据目录之外（备份/恢复换目录时锁路径不变），保证跨实例串行。
  // 约定：凡是「读 → 改 → 写」的操作都必须放进 withProject / withExclusive，回调内保持同步；
  // 耗时的外部调用（Zotero、LLM、网络检索）放在锁外，拿到结果后再入队重新校验并落盘。
  const runtimeDir = runtimeDirFor(dataDir)
  const writeLockPath = path.join(runtimeDir, 'write.lock')
  const namedLocksDir = path.join(runtimeDir, 'locks')
  const uploadsDir = path.join(runtimeDir, 'uploads')
  let writeQueue = Promise.resolve()
  let closed = false

  function enqueueWrite(fn) {
    if (closed) {
      const err = new Error('写作台正在重载，本次写入已取消')
      err.code = 'STORE_DISPOSED'
      err.status = 503
      return Promise.reject(err)
    }
    const run = () => withFileLock(writeLockPath, fn, { timeoutMs: 30000, staleMs: 60000 })
    const next = writeQueue.then(run, run)
    writeQueue = next.catch(() => {})
    return next
  }
  /** 项目写操作：同步回调内完成读-改-写；外部等待一律放在回调外。 */
  function withProject(id, fn) {
    return enqueueWrite(fn)
  }
  /** 与项目写互斥的全局排他操作（备份恢复覆盖、Git 目录换位等），回调内保持同步。 */
  function withExclusive(fn) {
    return enqueueWrite(fn)
  }
  /** 跨网络长操作的命名锁（如 Zotero 发布），不占用全局写队列；不同 key 可并行。 */
  function withNamedLock(name, fn, opts = {}) {
    const safe = createHash('sha256').update(String(name || '')).digest('hex').slice(0, 40)
    return withFileLock(path.join(namedLocksDir, `${safe}.lock`), fn, {
      timeoutMs: Number(opts.timeoutMs) || 120000,
      staleMs: Number(opts.staleMs) || 300000,
    })
  }
  function close() { closed = true }

  const uploadStageName = name => {
    const s = String(name || '')
    if (!/^[\w.-]+$/.test(s) || s.startsWith('.')) throw new Error('非法的上传暂存名')
    return s
  }
  const uploadStagePath = name => path.join(uploadsDir, uploadStageName(name))
  function writeUploadStage(name, data) {
    const file = uploadStagePath(name)
    fs.mkdirSync(uploadsDir, { recursive: true })
    fs.writeFileSync(file, data)
  }
  function createUploadStageWriteStream(name) {
    const file = uploadStagePath(name)
    fs.mkdirSync(uploadsDir, { recursive: true })
    return fs.createWriteStream(file)
  }
  function readUploadStage(name) { return fs.readFileSync(uploadStagePath(name)) }
  function readUploadStageHead(name, maxBytes = 4 * 1024 * 1024) {
    const file = uploadStagePath(name)
    const fd = fs.openSync(file, 'r')
    try {
      const size = fs.fstatSync(fd).size
      const len = Math.min(size, maxBytes)
      const buf = Buffer.alloc(len)
      fs.readSync(fd, buf, 0, len, 0)
      let text = buf.toString('utf8').replace(/^\uFEFF/, '')
      if (size > len) text += '\n\n……（内容过长，已截断）'
      return text
    } finally { fs.closeSync(fd) }
  }
  function removeUploadStage(name) {
    try { fs.rmSync(uploadStagePath(name), { force: true }) } catch { /* ignore */ }
  }
  /** 在 withProject 回调内把上传暂存文件原子移入项目的 files/ 目录。 */
  function commitUploadStage(id, name, storedName) {
    const stage = uploadStagePath(name)
    if (path.basename(String(storedName || '')) !== String(storedName || '')) throw new Error('非法的附件文件名')
    const target = path.join(dirOf(id), 'files', String(storedName))
    fs.mkdirSync(path.dirname(target), { recursive: true })
    try {
      fs.renameSync(stage, target)
    } catch (err) {
      if (!err || err.code !== 'EXDEV') throw err
      fs.copyFileSync(stage, target)
      fs.rmSync(stage, { force: true })
    }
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
  function removeAfterWrite(fn) { afterWriteHandlers = afterWriteHandlers.filter(h => h !== fn) }

  const outlineStore = createOutlineStore({ fileOf, readJson, writeJson, writeJsonText })
  const {
    getOutline, getOutlineStats, readStructure, getChapterState, saveChapterContent,
    saveChapterComments, saveOutline, readChapterDoc, writeChapterDoc, trashChapterDoc,
  } = outlineStore
  const versionStore = createVersionStore({ fileOf, dirOf, readJson, writeJson, writeJsonText })
  const {
    getVersionIndex, saveVersionIndex, saveVersionSnapshot, getVersionSnapshot, updateVersionSnapshotMeta, deleteVersionSnapshot, gcVersionBlobs,
  } = versionStore
  const planVersionStore = createPlanVersionStore({ fileOf, readJson, writeJson })
  const {
    getPlanVersionIndex, savePlanVersionIndex, savePlanVersionSnapshot, getPlanVersionSnapshot,
    updatePlanVersionSnapshotMeta, deletePlanVersionSnapshot, versionSnapshotPlanMeta,
  } = planVersionStore
  const persistence = createStorePersistence(storage, notifyAfterWrite, folderForId)
  const reviewStore = createReviewStore({ fileOf, readJson, writeJson })
  const { getReviewList, saveReviewList } = reviewStore
  const {
    projectRel, projectDirExists, projectPath, projectFileExists, projectFileStat, readProjectFile, readProjectFileText,
    readProjectJson, writeProjectFile, writeProjectJson, removeProjectFile, moveProjectFile, listProjectDir,
    listProjectTree, projectDirSize, ensureProjectDir,
    fileBlobPath, fileBlobExists, fileBlobStat, writeFileBlob, readFileBlob, readFileBlobHead, removeFileBlob,
    renameFileBlob, copyFileBlobFrom, createFileBlobReadStream, createFileBlobWriteStream,
    dataPath, dataExists, dataStat, listDataDir, readDataJson, writeDataFile, writeDataJson, ensureDataDir,
    removeDataFile, moveDataFile, copyDataFile, dataDirSize,
  } = persistence

  const notesStore = createNotesStore({ fileOf, readJson, writeJson })
  const { getNotes, saveNotes, backupNotes, getRefs, saveRefs, getRefOverrides, saveRefOverrides, getEffectiveRefs, backupSync, getSyncLog, appendSyncLog } = notesStore
  const filesStore = createFilesStore({ fileOf, readJson, writeJson })
  const { getFiles, saveFiles, saveFileText, getFileText, deleteFileText, backupFile, getWritingStats } = filesStore
  const aiStore = createAiStore({ fileOf, readJson, writeJson, readStructure })
  const { getAuditCache, saveAuditCache, getAiThreads, saveAiThreads, getAiWorkspace, saveAiWorkspace, getAssistantMemory, saveAssistantMemory, getAiTasks, saveAiTasks } = aiStore


  /** 目录条目没变就复用上次扫描结果（列项目是高频请求，不必每次解析所有 project.json）。 */
  function ensureScanned() {
    const sig = (() => {
      try { return fs.readdirSync(projectsRoot).sort().join('\u0000') } catch { return '' }
    })()
    if (sig && sig === scanSignature) return
    scanProjects({ quarantine: false })
  }

  function listProjectIds() {
    ensureScanned()
    return Array.from(folderById.keys())
  }
  function projectFolder(id) { return folderForId(id) || '' }
  function hasProjectId(id) { return !!folderForId(id) }
  function registerProjectFolder(id, folder) {
    const pid = String(id ?? '')
    const name = String(folder ?? '')
    if (!PROJECT_ID_RE.test(pid) || !name || name !== path.basename(name) || name.startsWith('.') || skipFolderName(name)) throw new Error('无效的项目文件夹登记')
    folderById.set(pid, name)
  }
  function allocateProjectFolderName(title) { return allocateFolderName(projectsRoot, title) }
  function renameProjectFolder(id) {
    const folder = folderForId(id)
    if (!folder) throw new HttpError(404, '项目不存在')
    const project = getProject(id)
    if (!project) throw new HttpError(404, '项目不存在')
    const next = allocateFolderName(projectsRoot, project.name || '未命名项目', folder)
    if (next === folder) return { ok: true, unchanged: true, folder }
    const oldDir = path.join(projectsRoot, folder)
    const newDir = path.join(projectsRoot, next)
    fs.renameSync(oldDir, newDir)
    folderById.set(id, next)
    return { ok: true, unchanged: false, folder: next, oldFolder: folder }
  }
  function listFolderConflicts() { return folderConflicts.slice() }

  /** 补齐旧项目缺的字段（只在内存对象上补），返回是否发生变化。 */
  function migrateProjectFields(project) {
    if (!project || typeof project !== 'object') return false
    let changed = false
    if (!project.schemaVersion) {
      project.schemaVersion = CURRENT_SCHEMA_VERSION
      changed = true
    }
    if (typeof project.outlineRevision !== 'number' || !Number.isFinite(project.outlineRevision)) {
      project.outlineRevision = 0
      changed = true
    }
    if (typeof project.planRevision !== 'number' || !Number.isFinite(project.planRevision)) {
      project.planRevision = 0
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
    if (project.language !== 'zh' && project.language !== 'en') {
      project.language = normalizeWritingLanguage(project.language)
      changed = true
    }
    return changed
  }

  const pendingMigrationWrites = new Set()
  /** 迁移补字段的落盘走进写队列，并在锁内重新读最新内容后再补：读路径不会用旧快照覆盖别处刚保存的修改。 */
  function scheduleProjectMigrationWrite(id) {
    const pid = String(id || '')
    if (!pid || pendingMigrationWrites.has(pid)) return
    pendingMigrationWrites.add(pid)
    enqueueWrite(async () => {
      pendingMigrationWrites.delete(pid)
      const folder = folderForId(pid)
      if (!folder) return
      const file = path.join(projectsRoot, folder, 'project.json')
      const fresh = readJson(file, null)
      if (!fresh || fresh.id !== pid) return
      if (migrateProjectFields(fresh)) writeJson(file, fresh)
    }).catch(() => { pendingMigrationWrites.delete(pid) /* 迁移补字段失败不影响本次读取：下次读到会再排一次 */ })
  }

  function migrateProject(project) {
    if (!project || typeof project !== 'object') return project
    if (migrateProjectFields(project) && project.id) scheduleProjectMigrationWrite(project.id)
    return project
  }

  function getProject(id) {
    const folder = folderForId(id)
    if (!folder) return null
    const project = migrateProject(readJson(path.join(projectsRoot, folder, 'project.json'), null))
    return project && project.id === id ? project : (project || null)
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
    project.language = normalizeWritingLanguage(project.language)
    if (typeof project.outlineRevision !== 'number') project.outlineRevision = 0
    if (typeof project.planRevision !== 'number') project.planRevision = 0
    if (typeof project.important !== 'boolean') project.important = false
    if (project.archivedAt === undefined) project.archivedAt = null
    const folder = allocateFolderName(projectsRoot, project.name || '未命名项目')
    const dir = path.join(projectsRoot, folder)
    fs.mkdirSync(dir, { recursive: true })
    fs.mkdirSync(path.join(dir, 'files'), { recursive: true })
    fs.mkdirSync(path.join(dir, 'filesText'), { recursive: true })
    fs.mkdirSync(path.join(dir, 'versions'), { recursive: true })
    fs.mkdirSync(path.join(dir, 'chapters'), { recursive: true })
    folderById.set(project.id, folder)
    writeJson(path.join(dir, 'project.json'), project)
    writeJson(path.join(dir, 'notes.json'), [])
    writeJson(path.join(dir, 'outline.json'), [])
    writeJson(path.join(dir, 'refs.json'), [])
    writeJson(path.join(dir, 'files.json'), [])
    writeJson(path.join(dir, 'versions.json'), [])
    return project
  }

  function deleteProject(id) {
    const folder = folderForId(id)
    if (!folder) return null
    const dir = path.join(projectsRoot, folder)
    if (!fs.existsSync(dir)) return null
    // Soft-delete: move the whole project directory into <dataDir>/trash instead of rm -rf.
    const trashDir = path.join(trashRoot, 'projects')
    fs.mkdirSync(trashDir, { recursive: true })
    const dest = path.join(trashDir, `${id}-${Date.now()}`)
    fs.renameSync(dir, dest)
    folderById.delete(id)
    return dest
  }

  const listProjects = () => listProjectIds().map(id => getProject(id)).filter(Boolean)



  return {
    dataDir,
    addAfterWrite,
    removeAfterWrite,
    withProject,
    withExclusive,
    withNamedLock,
    close,
    uploadStagePath,
    writeUploadStage,
    createUploadStageWriteStream,
    readUploadStage,
    readUploadStageHead,
    removeUploadStage,
    commitUploadStage,
    listProjects,
    getProject,
    projectFolder,
    hasProjectId,
    registerProjectFolder,
    allocateProjectFolderName,
    renameProjectFolder,
    listFolderConflicts,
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
    updateVersionSnapshotMeta,
    deleteVersionSnapshot,
    gcVersionBlobs,
    getPlanVersionIndex,
    savePlanVersionIndex,
    savePlanVersionSnapshot,
    getPlanVersionSnapshot,
    updatePlanVersionSnapshotMeta,
    deletePlanVersionSnapshot,
    versionSnapshotPlanMeta,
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
    getReviewList,
    saveReviewList,
    getWritingStats,
    listProjectIds,
    /* 持久化边界（批次 3）：项目内文件 / 资料原件 / 数据目录级文件 */
    projectRel,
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
