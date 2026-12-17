import fs from 'node:fs'
import path from 'node:path'
import { HttpError } from './http.js'
import { str } from './util.js'

const SAFE_NAME = /^[\w.-]+$/

/**
 * Trash service: backups for soft-deleted projects, notes and files,
 * plus listing / restoring / emptying for the graphical recycle bin.
 */
export function createTrashService(store) {
  const dataDir = store.dataDir
  const trashRoot = path.join(dataDir, 'trash')
  const projectTrashRoot = path.join(trashRoot, 'projects')
  const projectTrashDir = projectId => path.join(store.dirOf(projectId), '.trash')
  const noteTrashDir = projectId => path.join(projectTrashDir(projectId), 'notes')
  const fileTrashDir = projectId => path.join(projectTrashDir(projectId), 'files')

  function backupNote(projectId, note) {
    if (!note) return null
    const dir = noteTrashDir(projectId)
    fs.mkdirSync(dir, { recursive: true })
    const safeId = String(note.id || 'note').replace(/[^\w-]/g, '') || 'note'
    const backupId = `note-${Date.now()}-${safeId}.json`
    store.writeJson(path.join(dir, backupId), {
      projectId,
      deletedAt: new Date().toISOString(),
      note,
    })
    return backupId
  }

  function backupFile(projectId, rec) {
    if (!rec) return null
    const dir = path.join(fileTrashDir(projectId), `${Date.now()}-${String(rec.id || 'file').replace(/[^\w-]/g, '')}`)
    fs.mkdirSync(dir, { recursive: true })
    const backupId = path.basename(dir)
    store.writeJson(path.join(dir, 'meta.json'), {
      projectId,
      deletedAt: new Date().toISOString(),
      file: rec,
    })
    const blob = path.join(store.filesDir(projectId), rec.storedName || rec.id)
    if (fs.existsSync(blob)) {
      try { fs.renameSync(blob, path.join(dir, 'blob')) } catch { /* ignore */ }
    }
    const textPath = path.join(store.filesTextDir(projectId), `${rec.id}.txt`)
    if (fs.existsSync(textPath)) {
      try { fs.renameSync(textPath, path.join(dir, 'text')) } catch { /* ignore */ }
    }
    return backupId
  }

  function timestampFromName(name) {
    const m = /-(\d{10,})$/.exec(String(name || ''))
    if (!m) return null
    const n = Number(m[1])
    if (!Number.isFinite(n)) return null
    try { return new Date(n).toISOString() } catch { return null }
  }

  function listProjects() {
    let entries = []
    try {
      entries = fs.readdirSync(projectTrashRoot, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name)
    } catch { return [] }
    const out = []
    for (const backupId of entries) {
      const dir = path.join(projectTrashRoot, backupId)
      let project = null
      try { project = store.readJson(path.join(dir, 'project.json'), null) } catch { project = null }
      if (!project || !project.id) continue
      let deletedAt = timestampFromName(backupId)
      if (!deletedAt) {
        try { deletedAt = fs.statSync(dir).mtime.toISOString() } catch { deletedAt = null }
      }
      const countOf = name => {
        try {
          const arr = store.readJson(path.join(dir, name), [])
          return Array.isArray(arr) ? arr.length : 0
        } catch { return 0 }
      }
      out.push({
        backupId,
        id: project.id,
        name: project.name || '未命名项目',
        deletedAt,
        updatedAt: project.updatedAt || null,
        noteCount: countOf('notes.json'),
        fileCount: countOf('files.json'),
        refCount: countOf('refs.json'),
      })
    }
    out.sort((a, b) => String(b.deletedAt).localeCompare(String(a.deletedAt)))
    return out
  }

  function eachActiveProject(fn) {
    for (const id of (() => {
      try { return fs.readdirSync(path.join(dataDir, 'projects'), { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name) } catch { return [] }
    })()) {
      if (!SAFE_NAME.test(id)) continue
      let project = null
      try { project = store.getProject(id) } catch { project = null }
      if (!project) continue
      fn(id, project)
    }
  }

  function listNotes() {
    const out = []
    eachActiveProject((projectId, project) => {
      const dir = noteTrashDir(projectId)
      let entries = []
      try { entries = fs.readdirSync(dir).filter(n => n.endsWith('.json')) } catch { return }
      for (const backupId of entries) {
        let data = null
        try { data = store.readJson(path.join(dir, backupId), null) } catch { data = null }
        if (!data || !data.note || !data.note.id) continue
        const note = data.note
        out.push({
          backupId,
          projectId,
          projectName: project.name || '未命名项目',
          id: note.id,
          title: note.title || '未命名笔记',
          kind: note.kind || 'markdown',
          preview: String(note.content || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').slice(0, 80),
          deletedAt: data.deletedAt || timestampFromName(backupId) || null,
        })
      }
    })
    out.sort((a, b) => String(b.deletedAt).localeCompare(String(a.deletedAt)))
    return out
  }

  function listFiles() {
    const out = []
    eachActiveProject((projectId, project) => {
      const root = fileTrashDir(projectId)
      let dirs = []
      try { dirs = fs.readdirSync(root, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name) } catch { return }
      for (const backupId of dirs) {
        let meta = null
        try { meta = store.readJson(path.join(root, backupId, 'meta.json'), null) } catch { meta = null }
        if (!meta || !meta.file || !meta.file.id) continue
        const rec = meta.file
        out.push({
          backupId,
          projectId,
          projectName: project.name || '未命名项目',
          id: rec.id,
          name: rec.name || '未命名资料',
          kind: rec.kind || 'other',
          mime: rec.mime || '',
          size: typeof rec.size === 'number' ? rec.size : 0,
          relPath: rec.relPath || rec.name || '',
          hasText: Boolean(rec.hasText),
          deletedAt: meta.deletedAt || timestampFromName(backupId) || null,
        })
      }
    })
    out.sort((a, b) => String(b.deletedAt).localeCompare(String(a.deletedAt)))
    return out
  }

  function list() {
    return { projects: listProjects(), notes: listNotes(), files: listFiles() }
  }

  function restoreProject(backupId) {
    const dir = path.join(projectTrashRoot, backupId)
    if (!fs.existsSync(dir)) throw new HttpError(404, '回收站项目不存在')
    let project = null
    try { project = store.readJson(path.join(dir, 'project.json'), null) } catch { project = null }
    if (!project || !project.id || !SAFE_NAME.test(project.id)) throw new HttpError(400, '备份项目信息损坏')
    const dest = store.dirOf(project.id)
    if (fs.existsSync(dest)) throw new HttpError(409, '同 ID 的项目已存在，无法恢复')
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    fs.renameSync(dir, dest)
    return { type: 'project', id: project.id, name: project.name || '未命名项目' }
  }

  async function restoreNote(body) {
    const projectId = str(body.projectId)
    const backupId = str(body.backupId)
    if (!SAFE_NAME.test(projectId) || !SAFE_NAME.test(backupId)) throw new HttpError(400, '无效的回收站条目')
    return store.withProject(projectId, async () => {
      if (!store.getProject(projectId)) throw new HttpError(404, '所属项目不存在')
      const backupPath = path.join(noteTrashDir(projectId), backupId)
      if (!fs.existsSync(backupPath)) throw new HttpError(404, '回收站笔记不存在')
      const data = store.readJson(backupPath, null)
      const note = data && data.note
      if (!note || !note.id) throw new HttpError(400, '笔记备份损坏')
      const notes = store.getNotes(projectId)
      if (notes.some(n => n.id === note.id)) throw new HttpError(409, '该笔记已存在，无法重复恢复')
      notes.push(note)
      store.saveNotes(projectId, notes)
      store.touchProject(projectId)
      try { fs.unlinkSync(backupPath) } catch { /* ignore */ }
      return { type: 'note', projectId, note }
    })
  }

  async function restoreFile(body) {
    const projectId = str(body.projectId)
    const backupId = str(body.backupId)
    if (!SAFE_NAME.test(projectId) || !SAFE_NAME.test(backupId)) throw new HttpError(400, '无效的回收站条目')
    return store.withProject(projectId, async () => {
      if (!store.getProject(projectId)) throw new HttpError(404, '所属项目不存在')
      const backupDir = path.join(fileTrashDir(projectId), backupId)
      const meta = fs.existsSync(backupDir) ? store.readJson(path.join(backupDir, 'meta.json'), null) : null
      const rec = meta && meta.file
      if (!rec || !rec.id) throw new HttpError(404, '回收站资料不存在或备份损坏')
      const files = store.getFiles(projectId)
      if (files.some(f => f.id === rec.id)) throw new HttpError(409, '该资料已存在，无法重复恢复')
      const storedName = rec.storedName || rec.id
      const blobSrc = path.join(backupDir, 'blob')
      if (!fs.existsSync(blobSrc)) throw new HttpError(404, '备份资料文件已丢失')
      const filesDir = store.filesDir(projectId)
      fs.mkdirSync(filesDir, { recursive: true })
      fs.renameSync(blobSrc, path.join(filesDir, storedName))
      let hasText = Boolean(rec.hasText)
      const textSrc = path.join(backupDir, 'text')
      if (fs.existsSync(textSrc)) {
        const textDir = store.filesTextDir(projectId)
        fs.mkdirSync(textDir, { recursive: true })
        fs.renameSync(textSrc, path.join(textDir, `${rec.id}.txt`))
        hasText = true
      }
      const restored = { ...rec, hasText }
      files.push(restored)
      store.saveFiles(projectId, files)
      store.touchProject(projectId)
      fs.rmSync(backupDir, { recursive: true, force: true })
      return { type: 'file', projectId, file: restored }
    })
  }

  async function restore(body) {
    const type = str(body.type)
    const backupId = str(body.backupId)
    if (!SAFE_NAME.test(backupId)) throw new HttpError(400, '无效的回收站条目')
    if (type === 'project') return restoreProject(backupId)
    if (type === 'note') return restoreNote(body)
    if (type === 'file') return restoreFile(body)
    throw new HttpError(400, '不支持的回收站恢复类型')
  }

  function empty() {
    fs.rmSync(trashRoot, { recursive: true, force: true })
    eachActiveProject(projectId => {
      fs.rmSync(projectTrashDir(projectId), { recursive: true, force: true })
    })
    return { ok: true }
  }

  return { backupNote, backupFile, list, restore, empty }
}
