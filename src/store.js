import fs from 'node:fs'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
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
