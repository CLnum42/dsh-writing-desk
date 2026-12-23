import { HttpError } from './http.js'
import { str, notePreviewText } from './util.js'

const SAFE_NAME = /^[\w.-]+$/

/**
 * Trash service: soft-deleted projects, notes, files and chapter subtrees,
 * plus listing / restoring / single-item permanent delete / emptying (with pre-purge snapshot).
 * 所有落盘读写走 store 的持久化边界方法（项目内相对路径 / 数据目录相对路径），不直接调用 fs。
 */
export function createTrashService(store, backup = null) {
  const projectTrashRel = (projectId, sub = '') => (sub ? `.trash/${sub}` : '.trash')
  const noteTrashRel = projectId => projectTrashRel(projectId, 'notes')
  const fileTrashRel = projectId => projectTrashRel(projectId, 'files')
  const chapterTrashRel = projectId => projectTrashRel(projectId, 'chapters')
  const chapterDeletedRel = projectId => projectTrashRel(projectId, 'chapters/deleted')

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
    const safeId = String(note.id || 'note').replace(/[^\w-]/g, '') || 'note'
    const backupId = `note-${Date.now()}-${safeId}.json`
    store.writeProjectJson(projectId, `${noteTrashRel(projectId)}/${backupId}`, {
      projectId,
      deletedAt: new Date().toISOString(),
      note,
    })
    return backupId
  }

  function backupFile(projectId, rec) {
    if (!rec) return null
    const safeId = String(rec.id || 'file').replace(/[^\w-]/g, '')
    const backupDirRel = `${fileTrashRel(projectId)}/${Date.now()}-${safeId}`
    const backupId = backupDirRel.split('/').pop()
    store.writeProjectJson(projectId, `${backupDirRel}/meta.json`, {
      projectId,
      deletedAt: new Date().toISOString(),
      file: rec,
    })
    const blobRel = `files/${rec.storedName || rec.id}`
    if (store.projectFileExists(projectId, blobRel)) {
      try { store.moveProjectFile(projectId, blobRel, `${backupDirRel}/blob`) } catch { /* ignore */ }
    }
    const textRel = `filesText/${rec.id}.txt`
    if (store.projectFileExists(projectId, textRel)) {
      try { store.moveProjectFile(projectId, textRel, `${backupDirRel}/text`) } catch { /* ignore */ }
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
    const entries = store.listDataDir('trash/projects').filter(d => d.isDir).map(d => d.name)
    const out = []
    for (const backupId of entries) {
      const rel = `trash/projects/${backupId}`
      const project = store.readDataJson(`${rel}/project.json`, null)
      if (!project || !project.id) continue
      let deletedAt = timestampFromName(backupId)
      if (!deletedAt) {
        const st = store.dataStat(rel)
        deletedAt = st && st.mtime ? st.mtime.toISOString() : null
      }
      const countOf = name => {
        const arr = store.readDataJson(`${rel}/${name}`, [])
        return Array.isArray(arr) ? arr.length : 0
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
        bytes: store.dataDirSize(rel),
      })
    }
    out.sort((a, b) => String(b.deletedAt).localeCompare(String(a.deletedAt)))
    return out
  }

  function eachActiveProject(fn) {
    for (const id of store.listProjectIds()) {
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
      const dirRel = noteTrashRel(projectId)
      for (const entry of store.listProjectDir(projectId, dirRel)) {
        if (!entry.isFile || !entry.name.endsWith('.json')) continue
        const backupId = entry.name
        const rel = `${dirRel}/${backupId}`
        const data = store.readProjectJson(projectId, rel, null)
        if (!data || !data.note || !data.note.id) continue
        const note = data.note
        const st = store.projectFileStat(projectId, rel)
        out.push({
          backupId,
          projectId,
          projectName: project.name || '未命名项目',
          id: note.id,
          title: note.title || '未命名笔记',
          kind: note.kind || 'markdown',
          preview: notePreviewText(note.content, 80),
          deletedAt: data.deletedAt || timestampFromName(backupId) || null,
          bytes: st ? st.size : 0,
        })
      }
    })
    out.sort((a, b) => String(b.deletedAt).localeCompare(String(a.deletedAt)))
    return out
  }

  function listFiles() {
    const out = []
    eachActiveProject((projectId, project) => {
      const rootRel = fileTrashRel(projectId)
      for (const dirEntry of store.listProjectDir(projectId, rootRel)) {
        if (!dirEntry.isDir) continue
        const backupId = dirEntry.name
        const dirRel = `${rootRel}/${backupId}`
        const meta = store.readProjectJson(projectId, `${dirRel}/meta.json`, null)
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
          bytes: store.projectDirSize(projectId, dirRel),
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
      const dirRel = chapterDeletedRel(projectId)
      for (const entry of store.listProjectDir(projectId, dirRel)) {
        if (!entry.isFile || !entry.name.endsWith('.json')) continue
        const backupId = entry.name
        const rel = `${dirRel}/${backupId}`
        const data = store.readProjectJson(projectId, rel, null)
        if (!data || !data.rootId || !data.node) continue
        const directChildren = Array.isArray(data.node.children) ? data.node.children.length : 0
        const st = store.projectFileStat(projectId, rel)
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
          bytes: st ? st.size : 0,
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
    let bytes = store.dataDirSize('trash')
    eachActiveProject(projectId => { bytes += store.projectDirSize(projectId, '.trash') })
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
    const rel = `trash/projects/${backupId}`
    if (!store.dataExists(rel)) throw new HttpError(404, '回收站项目不存在')
    const project = store.readDataJson(`${rel}/project.json`, null)
    if (!project || !project.id || !SAFE_NAME.test(project.id)) throw new HttpError(400, '备份项目信息损坏')
    if (store.projectDirExists(project.id)) throw new HttpError(409, '同 ID 的项目已存在，无法恢复')
    store.moveDataFile(rel, `projects/${project.id}`)
    return { type: 'project', id: project.id, name: project.name || '未命名项目' }
  }

  async function restoreNote(body) {
    const projectId = str(body.projectId)
    const backupId = str(body.backupId)
    if (!SAFE_NAME.test(projectId) || !SAFE_NAME.test(backupId)) throw new HttpError(400, '无效的回收站条目')
    return store.withProject(projectId, async () => {
      const project = assertProjectWritable(projectId)
      const backupRel = `${noteTrashRel(projectId)}/${backupId}`
      if (!store.projectFileExists(projectId, backupRel)) throw new HttpError(404, '回收站笔记不存在')
      const data = store.readProjectJson(projectId, backupRel, null)
      const note = data && data.note
      if (!note || !note.id) throw new HttpError(400, '笔记备份损坏')
      const notes = store.getNotes(projectId)
      if (notes.some(n => n.id === note.id)) throw new HttpError(409, '该笔记已存在，无法重复恢复')
      notes.push(note)
      store.saveNotes(projectId, notes)
      store.touchProject(projectId)
      try { store.removeProjectFile(projectId, backupRel) } catch { /* ignore */ }
      return { type: 'note', projectId, note, projectName: project.name || '未命名项目' }
    })
  }

  async function restoreFile(body) {
    const projectId = str(body.projectId)
    const backupId = str(body.backupId)
    if (!SAFE_NAME.test(projectId) || !SAFE_NAME.test(backupId)) throw new HttpError(400, '无效的回收站条目')
    return store.withProject(projectId, async () => {
      assertProjectWritable(projectId)
      const backupDirRel = `${fileTrashRel(projectId)}/${backupId}`
      const meta = store.projectFileExists(projectId, `${backupDirRel}/meta.json`) ? store.readProjectJson(projectId, `${backupDirRel}/meta.json`, null) : null
      const rec = meta && meta.file
      if (!rec || !rec.id) throw new HttpError(404, '回收站资料不存在或备份损坏')
      const files = store.getFiles(projectId)
      if (files.some(f => f.id === rec.id)) throw new HttpError(409, '该资料已存在，无法重复恢复')
      const storedName = rec.storedName || rec.id
      const blobRel = `${backupDirRel}/blob`
      if (!store.projectFileExists(projectId, blobRel)) throw new HttpError(404, '备份资料文件已丢失')
      store.moveProjectFile(projectId, blobRel, `files/${storedName}`)
      let hasText = Boolean(rec.hasText)
      const textRel = `${backupDirRel}/text`
      if (store.projectFileExists(projectId, textRel)) {
        store.moveProjectFile(projectId, textRel, `filesText/${rec.id}.txt`)
        hasText = true
      }
      const restored = { ...rec, hasText }
      files.push(restored)
      store.saveFiles(projectId, files)
      store.touchProject(projectId)
      store.removeProjectFile(projectId, backupDirRel, { recursive: true })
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
      const fileRel = `${chapterDeletedRel(projectId)}/${backupId}`
      if (!store.projectFileExists(projectId, fileRel)) throw new HttpError(404, '回收站章节不存在')
      const data = store.readProjectJson(projectId, fileRel, null)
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
      try { store.removeProjectFile(projectId, fileRel) } catch { /* ignore */ }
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
      const rel = `trash/projects/${backupId}`
      if (!store.dataExists(rel)) throw new HttpError(404, '回收站项目不存在')
      return [{ label: `projects/${backupId}`, rel }]
    }
    if (!SAFE_NAME.test(projectId || '')) throw new HttpError(400, '无效的项目 ID')
    if (!store.projectDirExists(projectId)) throw new HttpError(404, '所属项目不存在')
    if (type === 'note') {
      const rel = `${noteTrashRel(projectId)}/${backupId}`
      if (!store.projectFileExists(projectId, rel)) throw new HttpError(404, '回收站笔记不存在')
      return [{ label: `projects/${projectId}/.trash/notes/${backupId}`, rel: `projects/${projectId}/${rel}` }]
    }
    if (type === 'file') {
      const rel = `${fileTrashRel(projectId)}/${backupId}`
      if (!store.projectDirExists(projectId, rel)) throw new HttpError(404, '回收站资料不存在')
      return [{ label: `projects/${projectId}/.trash/files/${backupId}`, rel: `projects/${projectId}/${rel}` }]
    }
    if (type === 'chapter') {
      const rel = `${chapterDeletedRel(projectId)}/${backupId}`
      if (!store.projectFileExists(projectId, rel)) throw new HttpError(404, '回收站章节不存在')
      return [{ label: `projects/${projectId}/.trash/chapters/deleted/${backupId}`, rel: `projects/${projectId}/${rel}` }]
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
        try { store.removeDataFile(item.rel, { recursive: true }) } catch (error) {
          throw new HttpError(500, `永久删除失败：${error && error.message ? error.message : error}`)
        }
      }
      return { ok: true, type, backupId, removed: 1, prePurge: snap }
    })
  }

  function empty() {
    const items = []
    // 1) 全局项目回收站
    for (const entry of store.listDataDir('trash/projects')) {
      if (!entry.isDir) continue
      items.push({ label: `trash/projects/${entry.name}`, rel: `trash/projects/${entry.name}` })
    }
    // 2) 活跃项目内的笔记 / 资料 / 章节回收站（不包含 .history）
    eachActiveProject(projectId => {
      for (const sub of ['notes', 'files', 'chapters']) {
        const rel = projectTrashRel(projectId, sub)
        const st = store.projectFileStat(projectId, rel)
        if (!st) continue
        // 目录存在就整体备份与删除，保留空目录里可能残留的损坏文件，避免静默丢失
        items.push({ label: `projects/${projectId}/.trash/${sub}`, rel: `projects/${projectId}/${rel}` })
      }
    })
    if (!items.length) {
      return { ok: true, removed: { projects: 0, notes: 0, files: 0, chapters: 0, total: 0 }, prePurge: null }
    }
    const before = list()
    const snap = safePrePurge(items, { kind: 'empty', summary: '清空回收站' })
    try {
      store.removeDataFile('trash', { recursive: true })
      eachActiveProject(projectId => {
        try { store.removeProjectFile(projectId, '.trash', { recursive: true }) } catch { /* ignore */ }
      })
    } catch (error) {
      throw new HttpError(500, `清空回收站失败：${error && error.message ? error.message : error}`)
    }
    const counts = before.stats.counts
    return { ok: true, removed: counts, prePurge: snap }
  }

  return { backupNote, backupFile, list, restore, purge, empty }
}