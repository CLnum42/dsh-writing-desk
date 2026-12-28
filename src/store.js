import fs from 'node:fs'
import path from 'node:path'
import { randomBytes, createHash } from 'node:crypto'
import { withFileLock } from './file-lock.js'
import { createStorage } from './storage.js'
import { createOutlineStore } from './store-outline.js'
import { createVersionStore } from './store-versions.js'
import { createStorePersistence } from './store-persistence.js'
import { createNotesStore } from './store-notes.js'
import { createFilesStore, writeJsonText } from './store-files.js'
import { createAiStore } from './store-ai.js'
import { createReviewStore } from './store-review.js'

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

  // 数据目录级写队列 + 跨进程文件锁：同一数据目录可能被多个插件实例共享（宿主重载、多窗口），
  // 进程内队列只保证单实例串行，文件锁放在数据目录之外（备份/恢复换目录时锁路径不变），保证跨实例串行。
  // 约定：凡是「读 → 改 → 写」的操作都必须放进 withProject / withExclusive，回调内保持同步；
  // 耗时的外部调用（Zotero、LLM、网络检索）放在锁外，拿到结果后再入队重新校验并落盘。
  const absDataDir = path.resolve(dataDir)
  const writeLockPath = `${absDataDir}.write.lock`
  const namedLocksDir = `${absDataDir}.locks`
  const uploadsDir = `${absDataDir}.uploads`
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
    const target = path.join(projectsRoot, id, 'files', String(storedName))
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
  const persistence = createStorePersistence(storage, notifyAfterWrite)
  const reviewStore = createReviewStore({ fileOf, readJson, writeJson })
  const { getReviewList, saveReviewList } = reviewStore
  const {
    projectDirExists, projectPath, projectFileExists, projectFileStat, readProjectFile, readProjectFileText,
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
