import fs from 'node:fs'
import path from 'node:path'
import { randomBytes } from 'node:crypto'

export const genId = prefix => `${prefix}_${Date.now().toString(36)}${randomBytes(3).toString('hex')}`

/** File-backed store: one directory per writing project under <dataDir>/projects. */
export function createStore(dataDir) {
  const projectsRoot = path.join(dataDir, 'projects')
  fs.mkdirSync(projectsRoot, { recursive: true })

  const dirOf = id => path.join(projectsRoot, id)
  const fileOf = (id, name) => path.join(dirOf(id), name)

  function readJson(file, fallback) {
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'))
    } catch {
      return fallback
    }
  }

  function writeJson(file, value) {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const tmp = `${file}.tmp-${process.pid}-${Date.now()}`
    fs.writeFileSync(tmp, JSON.stringify(value, null, 1))
    fs.renameSync(tmp, file)
  }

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

  function getProject(id) {
    return readJson(fileOf(id, 'project.json'), null)
  }

  function saveProject(project) {
    project.updatedAt = new Date().toISOString()
    writeJson(fileOf(project.id, 'project.json'), project)
    return project
  }

  function touchProject(id) {
    const p = getProject(id)
    if (!p) return null
    p.updatedAt = new Date().toISOString()
    writeJson(fileOf(id, 'project.json'), p)
    return p
  }

  function createProject(project) {
    fs.mkdirSync(dirOf(project.id), { recursive: true })
    fs.mkdirSync(fileOf(project.id, 'files'), { recursive: true })
    fs.mkdirSync(fileOf(project.id, 'versions'), { recursive: true })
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
    if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true })
  }

  const listProjects = () => listProjectIds().map(id => getProject(id)).filter(Boolean)

  const getNotes = id => readJson(fileOf(id, 'notes.json'), [])
  const saveNotes = (id, notes) => writeJson(fileOf(id, 'notes.json'), notes)

  const getOutline = id => readJson(fileOf(id, 'outline.json'), [])
  const saveOutline = (id, outline) => writeJson(fileOf(id, 'outline.json'), outline)

  const getRefs = id => readJson(fileOf(id, 'refs.json'), [])
  const saveRefs = (id, refs) => writeJson(fileOf(id, 'refs.json'), refs)

  const getFiles = id => readJson(fileOf(id, 'files.json'), [])
  const saveFiles = (id, files) => writeJson(fileOf(id, 'files.json'), files)

  const getVersionIndex = id => readJson(fileOf(id, 'versions.json'), [])
  const saveVersionIndex = (id, index) => writeJson(fileOf(id, 'versions.json'), index)

  const versionsDir = id => path.join(dirOf(id), 'versions')
  const saveVersionSnapshot = (id, snapshot) =>
    writeJson(path.join(versionsDir(id), `${snapshot.id}.json`), snapshot)

  const getVersionSnapshot = (id, vid) =>
    readJson(path.join(versionsDir(id), `${vid}.json`), null)

  const filesDir = id => fileOf(id, 'files')
  const notesDir = id => fileOf(id, 'notes')

  return {
    dataDir,
    dirOf,
    readJson,
    writeJson,
    listProjects,
    getProject,
    saveProject,
    touchProject,
    createProject,
    deleteProject,
    getNotes,
    saveNotes,
    getOutline,
    saveOutline,
    getRefs,
    saveRefs,
    getFiles,
    saveFiles,
    getVersionIndex,
    saveVersionIndex,
    saveVersionSnapshot,
    getVersionSnapshot,
    filesDir,
    notesDir,
  }
}