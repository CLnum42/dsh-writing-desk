import fs from 'node:fs'
import path from 'node:path'
import { createHash, randomBytes } from 'node:crypto'

export const CURRENT_SCHEMA_VERSION = 1

export const genId = prefix => `${prefix}_${Date.now().toString(36)}${randomBytes(3).toString('hex')}`

const nowIso = () => new Date().toISOString()

/** File-backed store: one directory per writing project under <dataDir>/projects. */
export function createStore(dataDir) {
  const projectsRoot = path.join(dataDir, 'projects')
  const trashRoot = path.join(dataDir, 'trash')
  fs.mkdirSync(projectsRoot, { recursive: true })

  const dirOf = id => path.join(projectsRoot, id)
  const fileOf = (id, name) => path.join(dirOf(id), name)
  const filesTextDir = id => fileOf(id, 'filesText')
  const filesTextPath = (id, fid) => path.join(filesTextDir(id), `${fid}.txt`)

  /* ── chapters: 每章草稿一个文件 chapters/<章节ID>.md ── */
  const chaptersDir = id => fileOf(id, 'chapters')
  /** 章节 ID 直接做文件名；万一出现不安全的字符，退回哈希文件名，保证不会写到目录外。 */
  const chapterFile = cid => {
    const s = String(cid ?? '')
    return /^[\w-]+$/.test(s) ? `${s}.md` : `x_${createHash('sha256').update(s).digest('hex').slice(0, 32)}.md`
  }
  const chapterPath = (id, cid) => path.join(chaptersDir(id), chapterFile(cid))
  const writeChapterText = (id, cid, text) => {
    fs.mkdirSync(chaptersDir(id), { recursive: true })
    writeJsonText(chapterPath(id, cid), text)
  }
  const hashDraft = text => {
    const s = String(text ?? '')
    return s ? createHash('sha256').update(s).digest('hex') : ''
  }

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

  const getNotes = id => readJson(fileOf(id, 'notes.json'), [])
  const saveNotes = (id, notes) => writeJson(fileOf(id, 'notes.json'), notes)

  /* ── outline: 结构存 outline.json，每章草稿存 chapters/<章节ID>.md ── */

  function walkNodes(nodes, fn) {
    for (const n of Array.isArray(nodes) ? nodes : []) {
      if (!n || typeof n !== 'object') continue
      fn(n)
      walkNodes(n.children, fn)
    }
  }

  function hasInlineDrafts(nodes) {
    let found = false
    walkNodes(nodes, n => { if (Object.prototype.hasOwnProperty.call(n, 'draft')) found = true })
    return found
  }

  /** 读一章草稿；文件不存在返回 null。 */
  function readChapterText(id, cid) {
    try {
      return fs.readFileSync(chapterPath(id, cid), 'utf8')
    } catch (error) {
      if (error && error.code === 'ENOENT') return null
      throw error
    }
  }

  /** 章节被删除或草稿被清空时，把旧草稿文件移进项目内的 .trash/chapters。 */
  function trashChapterFile(id, cid) {
    const src = chapterPath(id, cid)
    if (!fs.existsSync(src)) return
    const dir = fileOf(id, '.trash/chapters')
    try {
      fs.mkdirSync(dir, { recursive: true })
      fs.renameSync(src, path.join(dir, `${chapterFile(cid).replace(/\.md$/, '')}-${Date.now()}.md`))
    } catch { /* 备份失败不影响主流程 */ }
  }

  /**
   * 旧格式（草稿内联在 outline.json）第一次被读到时拆成章节文件。
   * 先备份 outline.json.pre-split-<时间戳>；章节文件已存在时以文件为准
   * （同步后没重启的旧实例可能把空草稿写回了 outline.json）。
   */
  function splitLegacyOutline(id, raw) {
    const file = fileOf(id, 'outline.json')
    try { fs.copyFileSync(file, `${file}.pre-split-${Date.now()}-${randomBytes(2).toString('hex')}`) } catch { /* 没有原文件就跳过 */ }
    const convert = nodes => (Array.isArray(nodes) ? nodes : []).map(n => {
      if (!n || typeof n !== 'object') return n
      const inline = typeof n.draft === 'string' ? n.draft : ''
      const { draft, children, ...rest } = n
      let text = null
      try { text = readChapterText(id, n.id) } catch { text = null }
      if (text === null) {
        text = inline
        if (text) writeChapterText(id, n.id, text)
      }
      const hash = hashDraft(text)
      const out = { ...rest, children: convert(children) }
      if (hash) out.draftHash = hash
      return out
    })
    const structure = convert(raw)
    writeJson(file, structure)
    return structure
  }

  /** 把章节文件的内容填回 draft；文件缺失或读不了时告警并按空草稿处理。 */
  function hydrateOutline(id, structure) {
    const hydrate = nodes => (Array.isArray(nodes) ? nodes : []).map(n => {
      if (!n || typeof n !== 'object') return n
      const { draftHash, children, ...rest } = n
      let text = null
      try {
        text = readChapterText(id, n.id)
      } catch (error) {
        console.warn(`[writing-desk] 章节草稿文件无法读取（${chapterFile(n.id)}），已按空草稿处理：${error && error.message ? error.message : error}`)
      }
      if (text === null && draftHash) console.warn(`[writing-desk] 章节草稿文件缺失（${chapterFile(n.id)}），已按空草稿处理`)
      return { ...rest, draft: text || '', children: hydrate(children) }
    })
    return hydrate(structure)
  }

  function getOutline(id) {
    let raw = readJson(fileOf(id, 'outline.json'), [])
    if (!Array.isArray(raw)) raw = []
    if (hasInlineDrafts(raw)) raw = splitLegacyOutline(id, raw)
    return hydrateOutline(id, raw)
  }

  /**
   * 保存大纲：outline.json 只写结构；逐章比对 sha256，只重写内容变了的章节文件。
   * 被移除的章节和被清空的草稿文件移进 .trash/chapters。返回传入的大纲（调用方不变）。
   */
  function saveOutline(id, outline) {
    const next = Array.isArray(outline) ? outline : []
    const prev = readJson(fileOf(id, 'outline.json'), [])
    const prevHash = new Map()
    walkNodes(prev, n => {
      if (typeof n.id !== 'string') return
      prevHash.set(n.id, typeof n.draftHash === 'string' ? n.draftHash : hashDraft(n.draft))
    })
    const keep = new Set()
    const convert = nodes => (Array.isArray(nodes) ? nodes : []).map(n => {
      if (!n || typeof n !== 'object') return n
      const text = typeof n.draft === 'string' ? n.draft : ''
      const hash = hashDraft(text)
      const file = chapterPath(id, n.id)
      const hadFile = fs.existsSync(file)
      if (hash && (hash !== prevHash.get(n.id) || !hadFile)) writeChapterText(id, n.id, text)
      else if (!hash && hadFile) trashChapterFile(id, n.id)
      if (typeof n.id === 'string') keep.add(n.id)
      const { draft, ...rest } = n
      const node = { ...rest, children: convert(n.children) }
      if (hash) node.draftHash = hash
      return node
    })
    const structure = convert(next)
    for (const cid of prevHash.keys()) if (!keep.has(cid)) trashChapterFile(id, cid)
    writeJson(fileOf(id, 'outline.json'), structure)
    return next
  }

  const getRefs = id => readJson(fileOf(id, 'refs.json'), [])
  const saveRefs = (id, refs) => writeJson(fileOf(id, 'refs.json'), refs)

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

  const getVersionIndex = id => readJson(fileOf(id, 'versions.json'), [])
  const saveVersionIndex = (id, index) => writeJson(fileOf(id, 'versions.json'), index)

  const versionsDir = id => path.join(dirOf(id), 'versions')
  const saveVersionSnapshot = (id, snapshot) =>
    writeJson(path.join(versionsDir(id), `${snapshot.id}.json`), snapshot)

  const getVersionSnapshot = (id, vid) =>
    readJson(path.join(versionsDir(id), `${vid}.json`), null)

  const deleteVersionSnapshot = (id, vid) => {
    const file = path.join(versionsDir(id), `${vid}.json`)
    if (!fs.existsSync(file)) return false
    fs.rmSync(file)
    return true
  }

  const filesDir = id => fileOf(id, 'files')
  const notesDir = id => fileOf(id, 'notes')

  return {
    dataDir,
    dirOf,
    readJson,
    writeJson,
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
    saveOutline,
    getRefs,
    saveRefs,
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
    filesDir,
    filesTextDir,
    notesDir,
  }
}
