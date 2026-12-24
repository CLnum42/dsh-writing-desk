/** 回收站只读列表（项目 / 笔记 / 资料 / 章节 / 统计）——从 trash.js 拆出，列表与恢复/删除操作分离。 */
import { notePreviewText, readJsonAllowCorrupt as readCorruptible } from './util.js'

export function createTrashViews({ store, eachActiveProject }) {
  const noteTrashRel = projectId => `.trash/notes`
  const fileTrashRel = projectId => `.trash/files`
  const chapterDeletedRel = projectId => `.trash/chapters/deleted`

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
      let deletedAt = timestampFromName(backupId)
      if (!deletedAt) {
        const st = store.dataStat(rel)
        deletedAt = st && st.mtime ? st.mtime.toISOString() : null
      }
      const got = readCorruptible(() => store.readDataJson(`${rel}/project.json`, null))
      const project = got.value
      if (!project || !project.id) {
        // 元数据损坏 / 缺失：保留条目并标记，不再静默从回收站消失（否则清空回收站会无提示删掉）
        out.push({
          backupId,
          id: '',
          name: '项目信息损坏',
          corrupt: true,
          important: false,
          archivedAt: null,
          deletedAt,
          updatedAt: null,
          noteCount: 0,
          fileCount: 0,
          refCount: 0,
          bytes: store.dataDirSize(rel),
        })
        continue
      }
      const countOf = name => {
        const r = readCorruptible(() => store.readDataJson(`${rel}/${name}`, []), [])
        return Array.isArray(r.value) ? r.value.length : 0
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

  function listNotes() {
    const out = []
    eachActiveProject((projectId, project) => {
      const dirRel = noteTrashRel(projectId)
      for (const entry of store.listProjectDir(projectId, dirRel)) {
        if (!entry.isFile || !entry.name.endsWith('.json')) continue
        const backupId = entry.name
        const rel = `${dirRel}/${backupId}`
        const got = readCorruptible(() => store.readProjectJson(projectId, rel, null))
        const data = got.value
        if (!data || !data.note || !data.note.id) {
          const st = store.projectFileStat(projectId, rel)
          out.push({
            backupId,
            projectId,
            projectName: project.name || '未命名项目',
            id: '',
            title: '笔记备份损坏',
            kind: 'markdown',
            preview: '',
            corrupt: true,
            deletedAt: timestampFromName(backupId.replace(/\.json$/, '')) || null,
            bytes: st ? st.size : 0,
          })
          continue
        }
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
        const hasMeta = store.projectFileExists(projectId, `${dirRel}/meta.json`)
        const got = hasMeta ? readCorruptible(() => store.readProjectJson(projectId, `${dirRel}/meta.json`, null)) : { value: null, corrupt: false }
        const meta = got.value
        if (!meta || !meta.file || !meta.file.id) {
          out.push({
            backupId,
            projectId,
            projectName: project.name || '未命名项目',
            id: '',
            name: '资料备份损坏',
            kind: 'other',
            mime: '',
            size: 0,
            relPath: '',
            hasText: false,
            corrupt: true,
            deletedAt: timestampFromName(backupId) || null,
            bytes: store.projectDirSize(projectId, dirRel),
          })
          continue
        }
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
        const got = readCorruptible(() => store.readProjectJson(projectId, rel, null))
        const data = got.value
        if (!data || !data.rootId || !data.node) {
          const st = store.projectFileStat(projectId, rel)
          out.push({
            backupId,
            projectId,
            projectName: project.name || '未命名项目',
            id: '',
            chapterId: '',
            title: '章节备份损坏',
            parentId: null,
            index: 0,
            childCount: 0,
            nodeCount: 0,
            wordCount: 0,
            corrupt: true,
            deletedAt: timestampFromName(backupId.replace(/\.json$/, '')) || null,
            bytes: st ? st.size : 0,
          })
          continue
        }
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

  return { list }
}
