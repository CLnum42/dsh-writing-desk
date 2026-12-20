import fs from 'node:fs'
import path from 'node:path'
import { HttpError } from './http.js'
import { str, notePreviewText } from './util.js'
import { dirSize } from './backup.js'

const SAFE_NAME = /^[\w.-]+$/

/**
 * Trash service: soft-deleted projects, notes, files and chapter subtrees,
 * plus listing / restoring / single-item permanent delete / emptying (with pre-purge snapshot).
 */
export function createTrashService(store, backup = null) {
  const dataDir = store.dataDir
  const trashRoot = path.join(dataDir, 'trash')
  const projectTrashRoot = path.join(trashRoot, 'projects')
  const projectTrashDir = projectId => path.join(store.dirOf(projectId), '.trash')
  const noteTrashDir = projectId => path.join(projectTrashDir(projectId), 'notes')
  const fileTrashDir = projectId => path.join(projectTrashDir(projectId), 'files')
  const chapterTrashDir = projectId => path.join(projectTrashDir(projectId), 'chapters')
  const chapterDeletedDir = projectId => path.join(chapterTrashDir(projectId), 'deleted')

  function assertProjectWritable(projectId) {
    const project = store.getProject(projectId)
    if (!project) throw new HttpError(404, '所属项目不存在')
    if (project.archivedAt) {
      const err = new HttpError(409, '项目已归档，当前为只读；取消归档后才能恢复内容')
      err.code = 'PROJECT_ARCHIVED'
      throw err
    }
    return project
  }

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
        important: project.important === true,
        archivedAt: project.archivedAt || null,
        deletedAt,
        updatedAt: project.updatedAt || null,
        noteCount: countOf('notes.json'),
        fileCount: countOf('files.json'),
        refCount: countOf('refs.json'),
        bytes: dirSize(dir),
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
        const full = path.join(dir, backupId)
        try { data = store.readJson(full, null) } catch { data = null }
        if (!data || !data.note || !data.note.id) continue
        const note = data.note
        out.push({
          backupId,
          projectId,
          projectName: project.name || '未命名项目',
          id: note.id,
          title: note.title || '未命名笔记',
          kind: note.kind || 'markdown',
          preview: notePreviewText(note.content, 80),
          deletedAt: data.deletedAt || timestampFromName(backupId) || null,
          bytes: (() => { try { return fs.statSync(full).size } catch { return 0 } })(),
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
        const dir = path.join(root, backupId)
        try { meta = store.readJson(path.join(dir, 'meta.json'), null) } catch { meta = null }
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
          bytes: dirSize(dir),
        })
      }
    })
    out.sort((a, b) => String(b.deletedAt).localeCompare(String(a.deletedAt)))
    return out
  }

  /** 章节子树删除记录（.trash/chapters/deleted/<backupId>.json）→ 统一回收站的「章节」组。 */
  function listChapters() {
    const out = []
    eachActiveProject((projectId, project) => {
      const dir = chapterDeletedDir(projectId)
      let entries = []
      try { entries = fs.readdirSync(dir).filter(n => n.endsWith('.json')) } catch { return }
      for (const backupId of entries) {
        const full = path.join(dir, backupId)
        let data = null
        try { data = store.readJson(full, null) } catch { data = null }
        if (!data || !data.rootId || !data.node) continue
        const directChildren = Array.isArray(data.node.children) ? data.node.children.length : 0
        out.push({
          backupId,
          projectId,
          projectName: project.name || '未命名项目',
          id: data.rootId,
          chapterId: data.rootId,
          title: data.node.title || '未命名章节',
          parentId: data.parentId || null,
          index: typeof data.index === 'number' ? data.index : 0,
          childCount: directChildren,
          nodeCount: typeof data.nodeCount === 'number' ? data.nodeCount : 1,
          wordCount: typeof data.wordCount === 'number' ? data.wordCount : 0,
          deletedAt: data.deletedAt || null,
          bytes: (() => { try { return fs.statSync(full).size } catch { return 0 } })(),
        })
      }
    })
    out.sort((a, b) => String(b.deletedAt).localeCompare(String(a.deletedAt)))
    return out
  }

  function statsOf(lists) {
    const counts = {
      projects: lists.projects.length,
      notes: lists.notes.length,
      files: lists.files.length,
      chapters: lists.chapters.length,
    }
    counts.total = counts.projects + counts.notes + counts.files + counts.chapters
    let bytes = dirSize(trashRoot)
    eachActiveProject(projectId => { bytes += dirSize(projectTrashDir(projectId)) })
    return { counts, bytes, total: counts.total }
  }

  function list() {
    const projects = listProjects()
    const notes = listNotes()
    const files = listFiles()
    const chapters = listChapters()
    return { projects, notes, files, chapters, stats: statsOf({ projects, notes, files, chapters }) }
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
      const project = assertProjectWritable(projectId)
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
      return { type: 'note', projectId, note, projectName: project.name || '未命名项目' }
    })
  }

  async function restoreFile(body) {
    const projectId = str(body.projectId)
    const backupId = str(body.backupId)
    if (!SAFE_NAME.test(projectId) || !SAFE_NAME.test(backupId)) throw new HttpError(400, '无效的回收站条目')
    return store.withProject(projectId, async () => {
      assertProjectWritable(projectId)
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

  function allNodeIds(nodes, set = new Set()) {
    for (const n of Array.isArray(nodes) ? nodes : []) {
      if (!n || typeof n !== 'object') continue
      if (n.id) set.add(n.id)
      allNodeIds(n.children, set)
    }
    return set
  }

  function insertRestoredNode(nodes, parentId, index, node) {
    if (parentId) {
      for (const n of nodes) {
        if (!n || typeof n !== 'object') continue
        if (n.id === parentId) {
          if (!Array.isArray(n.children)) n.children = []
          const at = Math.max(0, Math.min(typeof index === 'number' ? index : n.children.length, n.children.length))
          n.children.splice(at, 0, node)
          return true
        }
        if (insertRestoredNode(Array.isArray(n.children) ? n.children : [], parentId, index, node)) return true
      }
      return false
    }
    const at = Math.max(0, Math.min(typeof index === 'number' ? index : nodes.length, nodes.length))
    nodes.splice(at, 0, node)
    return true
  }

  async function restoreChapter(body) {
    const projectId = str(body.projectId)
    const backupId = str(body.backupId)
    if (!SAFE_NAME.test(projectId) || !SAFE_NAME.test(backupId)) throw new HttpError(400, '无效的回收站条目')
    return store.withProject(projectId, async () => {
      const project = assertProjectWritable(projectId)
      const file = path.join(chapterDeletedDir(projectId), backupId)
      if (!fs.existsSync(file)) throw new HttpError(404, '回收站章节不存在')
      const data = store.readJson(file, null)
      if (!data || !data.node || !data.rootId) throw new HttpError(400, '章节备份损坏')
      const current = store.getOutline(projectId)
      const existing = allNodeIds(current)
      const incoming = allNodeIds([data.node])
      const clash = [...incoming].find(id => existing.has(id))
      if (clash) throw new HttpError(409, `章节或其子章节已存在（${clash}），无法重复恢复`)
      let movedToRoot = false
      let inserted = false
      if (data.parentId) {
        const cloned = JSON.parse(JSON.stringify(data.node))
        inserted = insertRestoredNode(current, data.parentId, data.index, cloned)
      }
      if (!inserted) {
        const cloned = JSON.parse(JSON.stringify(data.node))
        current.push(cloned)
        movedToRoot = true
      }
      store.saveOutline(projectId, current)
      project.outlineRevision = (project.outlineRevision || 0) + 1
      store.saveProject(project)
      try { fs.unlinkSync(file) } catch { /* ignore */ }
      return {
        type: 'chapter',
        projectId,
        projectName: project.name || '未命名项目',
        chapterId: data.rootId,
        title: data.node.title || '未命名章节',
        movedToRoot,
        revision: project.outlineRevision,
      }
    })
  }

  async function restore(body) {
    const type = str(body.type)
    const backupId = str(body.backupId)
    if (!SAFE_NAME.test(backupId)) throw new HttpError(400, '无效的回收站条目')
    if (type === 'project') return restoreProject(backupId)
    if (type === 'note') return restoreNote(body)
    if (type === 'file') return restoreFile(body)
    if (type === 'chapter') return restoreChapter(body)
    throw new HttpError(400, '不支持的回收站恢复类型')
  }

  /* ── 永久删除：先写 pre-purge 快照，成功后再删除；备份失败直接中止 ── */

  function collectSingle(type, backupId, projectId) {
    if (type === 'project') {
      if (!SAFE_NAME.test(backupId)) throw new HttpError(400, '无效的回收站条目')
      const dir = path.join(projectTrashRoot, backupId)
      if (!fs.existsSync(dir)) throw new HttpError(404, '回收站项目不存在')
      return [{ label: `projects/${backupId}`, path: dir }]
    }
    if (!SAFE_NAME.test(projectId || '')) throw new HttpError(400, '无效的项目 ID')
    if (!fs.existsSync(store.dirOf(projectId))) throw new HttpError(404, '所属项目不存在')
    if (type === 'note') {
      const file = path.join(noteTrashDir(projectId), backupId)
      if (!fs.existsSync(file)) throw new HttpError(404, '回收站笔记不存在')
      return [{ label: `projects/${projectId}/.trash/notes/${backupId}`, path: file }]
    }
    if (type === 'file') {
      const dir = path.join(fileTrashDir(projectId), backupId)
      if (!fs.existsSync(dir)) throw new HttpError(404, '回收站资料不存在')
      return [{ label: `projects/${projectId}/.trash/files/${backupId}`, path: dir }]
    }
    if (type === 'chapter') {
      const file = path.join(chapterDeletedDir(projectId), backupId)
      if (!fs.existsSync(file)) throw new HttpError(404, '回收站章节不存在')
      return [{ label: `projects/${projectId}/.trash/chapters/deleted/${backupId}`, path: file }]
    }
    throw new HttpError(400, '不支持的回收站条目类型')
  }

  function safePrePurge(items, meta) {
    if (!backup || typeof backup.prePurge !== 'function') return null
    try {
      return backup.prePurge(items, meta)
    } catch (error) {
      throw new HttpError(500, `删除前备份失败，已中止永久删除：${error && error.message ? error.message : error}`)
    }
  }

  async function purge(body) {
    const type = str(body.type)
    const backupId = str(body.backupId)
    const projectId = str(body.projectId)
    const items = collectSingle(type, backupId, projectId)
    const snap = safePrePurge(items, { kind: 'single', summary: `永久删除${type}` })
    return store.withProject(`purge-${projectId || 'global'}-${Date.now()}`, async () => {
      for (const item of items) {
        try { fs.rmSync(item.path, { recursive: true, force: true }) } catch (error) {
          throw new HttpError(500, `永久删除失败：${error && error.message ? error.message : error}`)
        }
      }
      return { ok: true, type, backupId, removed: 1, prePurge: snap }
    })
  }

  function empty() {
    const items = []
    // 1) 全局项目回收站
    try {
      const entries = fs.readdirSync(projectTrashRoot, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name)
      for (const name of entries) items.push({ label: `trash/projects/${name}`, path: path.join(projectTrashRoot, name) })
    } catch { /* ignore */ }
    // 2) 活跃项目内的笔记 / 资料 / 章节回收站（不包含 .history）
    eachActiveProject(projectId => {
      for (const [sub, dir] of [['notes', noteTrashDir(projectId)], ['files', fileTrashDir(projectId)], ['chapters', chapterTrashDir(projectId)]]) {
        if (!fs.existsSync(dir)) continue
        // 目录存在就整体备份与删除，保留空目录里可能残留的损坏文件，避免静默丢失
        items.push({ label: `projects/${projectId}/.trash/${sub}`, path: dir })
      }
    })
    if (!items.length) {
      return { ok: true, removed: { projects: 0, notes: 0, files: 0, chapters: 0, total: 0 }, prePurge: null }
    }
    const before = list()
    const snap = safePrePurge(items, { kind: 'empty', summary: '清空回收站' })
    try {
      fs.rmSync(trashRoot, { recursive: true, force: true })
      eachActiveProject(projectId => {
        try { fs.rmSync(projectTrashDir(projectId), { recursive: true, force: true }) } catch { /* ignore */ }
      })
    } catch (error) {
      throw new HttpError(500, `清空回收站失败：${error && error.message ? error.message : error}`)
    }
    const counts = before.stats.counts
    return { ok: true, removed: counts, prePurge: snap }
  }

  return { backupNote, backupFile, list, restore, purge, empty }
}