/** 项目 / 数据目录级文件访问（统一持久化边界）；业务模块不直接对数据目录调 fs、不拼路径。 */
export function createStorePersistence(storage, notifyAfterWrite, resolveFolder) {
  /* ── 项目 / 数据目录文件访问（统一持久化边界） ──
   * 业务模块不直接对数据目录调 fs、不拼路径：
   * 项目内文件用 (项目 ID, 相对项目目录的路径)，数据目录级文件（回收站 / 备份 / 日志）用相对 dataDir 的路径。 */
  const PROJECT_ID_RE = /^[\w.-]+$/
  const validId = pid => PROJECT_ID_RE.test(pid) && pid !== '.' && pid !== '..'
  // 项目身份认 ID，落盘目录名认可读文件夹名：ID 校验与文件夹名校验分开。
  function folderFor(id) {
    const pid = String(id ?? '')
    if (!validId(pid)) return ''
    return String(resolveFolder(pid) || '')
  }
  function projectRel(id, rel = '') {
    const folder = folderFor(id)
    if (!folder) {
      const err = new Error('项目目录不存在或已被移出')
      err.code = 'PROJECT_DIR_MISSING'
      err.status = 404
      throw err
    }
    const sub = String(rel ?? '').replace(/^\/+/, '')
    return sub ? `projects/${folder}/${sub}` : `projects/${folder}`
  }
  const fileBlobRel = name => `files/${String(name ?? '')}`

  function projectDirExists(id, rel = '') {
    const folder = folderFor(id)
    if (!folder) return false
    const sub = String(rel ?? '').replace(/^\/+/, '')
    const relPath = sub ? `projects/${folder}/${sub}` : `projects/${folder}`
    const st = storage.stat(relPath)
    return !!(st && st.isDir)
  }
  const projectPath = (id, rel = '') => storage.abs(projectRel(id, rel))
  const projectFileExists = (id, rel) => storage.exists(projectRel(id, rel))
  const projectFileStat = (id, rel) => storage.stat(projectRel(id, rel))
  const readProjectFile = (id, rel) => storage.read(projectRel(id, rel))
  const readProjectFileText = (id, rel) => storage.readText(projectRel(id, rel))
  const readProjectJson = (id, rel, fallback) => storage.readJson(projectRel(id, rel), fallback)
  const writeProjectFile = (id, rel, data) => storage.write(projectRel(id, rel), data)
  function writeProjectJson(id, rel, value, { notify = true, space = 1 } = {}) {
    storage.writeJson(projectRel(id, rel), value, space)
    if (notify) notifyAfterWrite()
  }
  const removeProjectFile = (id, rel, opts) => storage.remove(projectRel(id, rel), opts)
  const moveProjectFile = (id, fromRel, toRel) => storage.move(projectRel(id, fromRel), projectRel(id, toRel))
  const listProjectDir = (id, rel) => storage.list(projectRel(id, rel))
  function listProjectTree(id, rel = '') {
    const out = []
    const walk = base => {
      const entries = storage.list(projectRel(id, base)).slice().sort((a, b) => a.name.localeCompare(b.name))
      for (const e of entries) {
        const r = base ? `${base}/${e.name}` : e.name
        const st = storage.stat(projectRel(id, r))
        out.push({ rel: r, name: e.name, isDir: e.isDir, isFile: e.isFile, size: st ? st.size : 0, mtimeMs: st ? st.mtimeMs : 0, mtime: st ? st.mtime : new Date(0) })
        if (e.isDir) walk(r)
      }
    }
    walk(String(rel ?? '').replace(/^\/+|\/+$/g, ''))
    return out
  }
  const projectDirSize = (id, rel = '') => storage.dirSize(projectRel(id, rel))
  const ensureProjectDir = (id, rel = '') => storage.mkdir(projectRel(id, rel))

  /* ── 项目资料原件（files/）：唯一读写入口 ── */
  const fileBlobPath = (id, name) => projectPath(id, fileBlobRel(name))
  const fileBlobExists = (id, name) => projectFileExists(id, fileBlobRel(name))
  const fileBlobStat = (id, name) => projectFileStat(id, fileBlobRel(name))
  const writeFileBlob = (id, name, data) => writeProjectFile(id, fileBlobRel(name), data)
  const readFileBlob = (id, name) => readProjectFile(id, fileBlobRel(name))
  const readFileBlobHead = (id, name, maxBytes) => storage.readHead(projectRel(id, fileBlobRel(name)), maxBytes)
  const removeFileBlob = (id, name) => storage.remove(projectRel(id, fileBlobRel(name)))
  const renameFileBlob = (id, fromName, toName) => moveProjectFile(id, fileBlobRel(fromName), fileBlobRel(toName))
  function copyFileBlobFrom(id, name, srcPath) {
    const rel = projectRel(id, fileBlobRel(name))
    storage.copyFromExternal(srcPath, rel)
    return storage.stat(rel)
  }
  const createFileBlobReadStream = (id, name, opts) => storage.createReadStream(projectRel(id, fileBlobRel(name)), opts)
  const createFileBlobWriteStream = (id, name) => storage.createWriteStream(projectRel(id, fileBlobRel(name)))

  /* ── 数据目录级文件（回收站 / 备份 / 日志），路径相对 dataDir ── */
  const dataPath = rel => storage.abs(rel)
  const dataExists = rel => storage.exists(rel)
  const dataStat = rel => storage.stat(rel)
  const listDataDir = rel => storage.list(rel)
  const readDataJson = (rel, fallback) => storage.readJson(rel, fallback)
  const writeDataFile = (rel, data) => storage.write(rel, data)
  const writeDataJson = (rel, value, opts = {}) => storage.writeJson(rel, value, opts.space === undefined ? 1 : opts.space)
  const ensureDataDir = (rel = '') => storage.mkdir(rel)
  const removeDataFile = (rel, opts) => storage.remove(rel, opts)
  const moveDataFile = (fromRel, toRel) => storage.move(fromRel, toRel)
  const copyDataFile = (fromRel, toRel, opts) => storage.copy(fromRel, toRel, opts)
  const dataDirSize = rel => storage.dirSize(rel)

  return {
    projectRel, projectDirExists, projectPath, projectFileExists, projectFileStat, readProjectFile, readProjectFileText,
    readProjectJson, writeProjectFile, writeProjectJson, removeProjectFile, moveProjectFile, listProjectDir,
    listProjectTree, projectDirSize, ensureProjectDir,
    fileBlobPath, fileBlobExists, fileBlobStat, writeFileBlob, readFileBlob, readFileBlobHead, removeFileBlob,
    renameFileBlob, copyFileBlobFrom, createFileBlobReadStream, createFileBlobWriteStream,
    dataPath, dataExists, dataStat, listDataDir, readDataJson, writeDataFile, writeDataJson, ensureDataDir,
    removeDataFile, moveDataFile, copyDataFile, dataDirSize,
  }
}
