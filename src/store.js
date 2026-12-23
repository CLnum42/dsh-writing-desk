import fs from 'node:fs'
import path from 'node:path'
import { createHash, randomBytes } from 'node:crypto'
import { richDocToMarkdown } from './shared/rich-text.js'
import { countWords } from './shared/outline-core.js'
import { normalizeWritingStats, recordWritingDelta } from './shared/writing-stats.js'
import { createStorage } from './storage.js'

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
  /** 章节结构化富文本文档 chapters/<章节ID>.json（与 Markdown 派生缓存 .md 并存）。 */
  const chapterDocPath = (id, cid) => path.join(chaptersDir(id), chapterFile(cid).replace(/\.md$/, '.json'))
  const writeChapterDoc = (id, cid, doc) => {
    fs.mkdirSync(chaptersDir(id), { recursive: true })
    writeJsonText(chapterDocPath(id, cid), JSON.stringify(doc))
  }
  const readChapterDoc = (id, cid) => {
    try {
      const raw = readJson(chapterDocPath(id, cid), null)
      return raw && typeof raw === 'object' ? raw : null
    } catch { return null }
  }
  function trashChapterDoc(id, cid) {
    const src = chapterDocPath(id, cid)
    if (!fs.existsSync(src)) return
    const dir = fileOf(id, '.trash/chapters')
    try {
      fs.mkdirSync(dir, { recursive: true })
      fs.renameSync(src, path.join(dir, `${chapterFile(cid).replace(/\.md$/, '')}-${Date.now()}.json`))
    } catch { /* 备份失败不影响主流程 */ }
  }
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
    notifyAfterWrite()
  }

  function notifyAfterWrite() {
    for (const fn of afterWriteHandlers) {
      try { fn() } catch { /* 自动备份 / Git 同步调度失败不能影响写入 */ }
    }
  }

  /** 写入后钩子：所有 JSON 写入都会触发一次防抖检查（本机自动备份、Git 自动同步各一个监听）。 */
  function addAfterWrite(fn) { if (typeof fn === 'function') afterWriteHandlers.push(fn) }
  /** 兼容旧接口：替换全部写入后监听。 */
  function setAfterWrite(fn) { afterWriteHandlers = typeof fn === 'function' ? [fn] : [] }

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

  /**
   * 旧笔记的整理状态（processedAt）一次性推导（2026-12-20 笔记页重构）：
   * 有用户标题 / 有标签 / 有 AI 摘要 / 已挂章节的旧笔记视为「已整理」，其余落「收件箱」。
   * 推导后立刻写回，后续缺省字段不再被重新判定；新建笔记一律显式写 processedAt（null = 收件箱）。
   */
  function deriveLegacyProcessedAt(note, linked) {
    if (!note || typeof note !== 'object') return null
    const stamp = note.updatedAt || note.createdAt || nowIso()
    if (linked) return stamp
    if (Array.isArray(note.tags) && note.tags.filter(Boolean).length) return stamp
    if (note.aiSummary) return stamp
    if (note.titleEdited === true) return stamp
    const title = String(note.title || '').trim()
    if (!title || title === '未命名笔记') return null
    const src = note.source || {}
    const kind = src.kind || note.kind || ''
    if (!src.kind && !src.itemKey && !src.fileName) return stamp   // 手工创建的本地笔记：标题就是用户起的
    if (kind === 'zotero-annotation' || kind === 'zotero-note') {
      return /(?: · p\.[^ ]+)? · (?:合并批注（\d+ 条）|批注|笔记)$/.test(title) ? null : stamp
    }
    const base = String(src.fileName || '').replace(/\.[^.]+$/, '').trim()
    if (kind === 'file-block') return base && title.startsWith(base + ' · ') ? null : stamp
    if (kind === 'image-note' || src.kind === 'image-file') return base && title !== base && title !== String(src.fileName || '') ? stamp : null
    if (src.kind === 'local-file') return base && title !== base && title !== String(src.fileName || '') ? stamp : null
    return stamp
  }

  const getNotes = id => {
    const notes = readJson(fileOf(id, 'notes.json'), [])
    if (Array.isArray(notes) && notes.some(n => n && typeof n === 'object' && !Object.prototype.hasOwnProperty.call(n, 'processedAt'))) {
      let linked = new Set()
      try {
        const outline = readJson(fileOf(id, 'outline.json'), [])
        const walk = nodes => {
          for (const n of Array.isArray(nodes) ? nodes : []) {
            if (!n || typeof n !== 'object') continue
            for (const nid of (Array.isArray(n.noteIds) ? n.noteIds : [])) linked.add(nid)
            walk(n.children)
          }
        }
        walk(outline)
      } catch { linked = new Set() }
      let changed = false
      for (const n of notes) {
        if (!n || typeof n !== 'object' || Object.prototype.hasOwnProperty.call(n, 'processedAt')) continue
        n.processedAt = deriveLegacyProcessedAt(n, linked.has(n.id))
        changed = true
      }
      if (changed) { try { writeJson(fileOf(id, 'notes.json'), notes) } catch { /* 下次读取再试 */ } }
    }
    return notes
  }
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
      const { draft, doc, children, ...rest } = n
      if (doc && typeof doc === 'object') { try { writeChapterDoc(id, n.id, doc) } catch { /* ignore */ } }
      let text = null
      try { text = readChapterText(id, n.id) } catch { text = null }
      if (text === null) {
        text = inline
        if (text) writeChapterText(id, n.id, text)
      }
      const hash = hashDraft(text)
      const out = { ...rest, children: convert(children) }
      if (hash) out.draftHash = hash
      out.wordCount = countWords(text)
      return out
    })
    const structure = convert(raw)
    writeJson(file, structure)
    return structure
  }

  /** 把章节文件的内容填回 draft；文件缺失或读不了时告警并按空草稿处理。wordCount 是磁盘派生字段，不外泄。 */
  function hydrateOutline(id, structure) {
    const hydrate = nodes => (Array.isArray(nodes) ? nodes : []).map(n => {
      if (!n || typeof n !== 'object') return n
      const { draftHash, wordCount: _wc, children, ...rest } = n
      let text = null
      try {
        text = readChapterText(id, n.id)
      } catch (error) {
        console.warn(`[writing-desk] 章节草稿文件无法读取（${chapterFile(n.id)}），已按空草稿处理：${error && error.message ? error.message : error}`)
      }
      if (text === null && draftHash) console.warn(`[writing-desk] 章节草稿文件缺失（${chapterFile(n.id)}），已按空草稿处理`)
      const hasDoc = fs.existsSync(chapterDocPath(id, n.id))
      return { ...rest, ...(hasDoc ? { hasDoc: true } : {}), draft: text || '', children: hydrate(children) }
    })
    return hydrate(structure)
  }

  /** 读取磁盘上的大纲结构（水合前）。只在首次读旧格式时拆分内联草稿。 */
  function readStructure(id) {
    let raw = readJson(fileOf(id, 'outline.json'), [])
    if (!Array.isArray(raw)) raw = []
    if (hasInlineDrafts(raw)) raw = splitLegacyOutline(id, raw)
    return raw
  }

  function getOutline(id) {
    return hydrateOutline(id, readStructure(id))
  }

  /**
   * 首页项目列表用的轻量统计：只读 outline.json 的结构与派生的 wordCount，不水合章节文件。
   * 旧数据没有 wordCount 的节点才回退读这一章的草稿文件（下一次结构保存会补齐）。
   */
  function getOutlineStats(id) {
    const structure = readStructure(id)
    let chapterCount = 0
    let writtenCount = 0
    let wordCount = 0
    let targetWords = 0
    const walk = nodes => {
      for (const n of Array.isArray(nodes) ? nodes : []) {
        if (!n || typeof n !== 'object') continue
        chapterCount++
        let w = typeof n.wordCount === 'number' ? n.wordCount : null
        if (w === null) {
          let text = null
          try { text = readChapterText(id, n.id) } catch { text = null }
          w = countWords(text !== null ? text : (typeof n.draft === 'string' ? n.draft : ''))
        }
        if (w > 0) writtenCount++
        wordCount += w
        targetWords += Number(n.targetWords) || 0
        walk(n.children)
      }
    }
    walk(structure)
    return { chapterCount, writtenCount, wordCount, targetWords }
  }

  function findStructureNode(nodes, cid) {
    for (const n of Array.isArray(nodes) ? nodes : []) {
      if (!n || typeof n !== 'object') continue
      if (n.id === cid) return n
      const hit = findStructureNode(n.children, cid)
      if (hit) return hit
    }
    return null
  }

  /** 单章读取（不水合整本书）：结构节点 + 该章磁盘上的草稿文本。 */
  function getChapterState(id, cid) {
    const structure = readStructure(id)
    const node = findStructureNode(structure, cid)
    if (!node) return null
    let draft = ''
    try {
      const text = readChapterText(id, cid)
      draft = text !== null ? text : (typeof node.draft === 'string' ? node.draft : '')
    } catch {
      draft = typeof node.draft === 'string' ? node.draft : ''
    }
    return { node, draft }
  }

  /**
   * 只写一章正文（草稿或富文本 doc）：不读取、不哈希其他章节。
   * 单章自动保存的热路径走这里，避免整本书级 I/O；其它低频整树保存仍走 saveOutline。
   */
  function saveChapterContent(id, cid, { draft, doc } = {}) {
    const structure = readStructure(id)
    const node = findStructureNode(structure, cid)
    if (!node) return null
    const hasDoc = !!doc && typeof doc === 'object'
    const text = hasDoc ? richDocToMarkdown(doc) : String(draft ?? '')
    const hash = hashDraft(text)
    const words = countWords(text)
    const prevWords = typeof node.wordCount === 'number' ? node.wordCount : null
    const file = chapterPath(id, cid)
    const hadFile = fs.existsSync(file)
    const prevHash = typeof node.draftHash === 'string' ? node.draftHash : ''
    if (!hasDoc && hash === prevHash && (hash ? hadFile : !hadFile) && node.wordCount === words) return { hash, text }
    if (hasDoc) {
      // 富文本文档是源：写 chapters/<id>.json，同时把派生的 Markdown 写入 .md 兼容缓存
      if (hash) writeChapterDoc(id, cid, doc)
      else trashChapterDoc(id, cid)
    } else {
      // 旧文本接口改了正文而没有带 doc：旧 JSON 作废，下次打开按 Markdown 惰性迁移
      trashChapterDoc(id, cid)
    }
    if (hash) writeChapterText(id, cid, text)
    else if (hadFile) trashChapterFile(id, cid)
    if (hash) node.draftHash = hash
    else delete node.draftHash
    node.wordCount = words
    writeJson(fileOf(id, 'outline.json'), structure)
    // 写作节奏统计：按单章保存的字数增量记到当天 / 当前小时（失败不影响保存）
    if (prevWords !== null && words !== prevWords) {
      try {
        const nextStats = recordWritingDelta(readJson(writingStatsPath(id), null), { delta: words - prevWords })
        writeJson(writingStatsPath(id), nextStats)
      } catch { /* ignore */ }
    }
    return { hash, text }
  }

  /** 只写一章注释（存于 outline.json 节点上，不动章节正文文件）。 */
  function saveChapterComments(id, cid, comments) {
    const structure = readStructure(id)
    const node = findStructureNode(structure, cid)
    if (!node) return false
    if (Array.isArray(comments) && comments.length) node.comments = comments
    else delete node.comments
    writeJson(fileOf(id, 'outline.json'), structure)
    return true
  }

  /** 捕获一棵章节子树的完整内容（正文 + 富文本 doc），用于删除进回收站后可原位置恢复。 */
  function captureChapterSubtree(id, node) {
    if (!node || typeof node !== 'object') return null
    const { children, draftHash: _dh, wordCount: _wc, hasDoc: _hd, ...rest } = node
    let draft = ''
    try {
      const text = readChapterText(id, node.id)
      draft = text !== null ? text : (typeof node.draft === 'string' ? node.draft : '')
    } catch {
      draft = typeof node.draft === 'string' ? node.draft : ''
    }
    const doc = readChapterDoc(id, node.id)
    const copy = { ...rest, draft, children: (Array.isArray(children) ? children : []).map(c => captureChapterSubtree(id, c)).filter(Boolean) }
    if (doc) copy.doc = doc
    return copy
  }

  function countSubtree(node) {
    if (!node || typeof node !== 'object') return { nodes: 0, words: 0 }
    let nodes = 1
    let words = countWords(typeof node.draft === 'string' ? node.draft : '')
    for (const c of (Array.isArray(node.children) ? node.children : [])) {
      const sub = countSubtree(c)
      nodes += sub.nodes
      words += sub.words
    }
    return { nodes, words }
  }

  /** 把被移除的章节子树写成独立回收站记录；恢复时据此插回原父节点与原 index。 */
  function recordDeletedChapters(id, removedRoots) {
    if (!removedRoots.length) return
    const dir = fileOf(id, '.trash/chapters/deleted')
    try { fs.mkdirSync(dir, { recursive: true }) } catch { return }
    for (const item of removedRoots) {
      const node = captureChapterSubtree(id, item.node)
      if (!node || !node.id) continue
      const safeId = String(node.id).replace(/[^\w-]/g, '').slice(0, 40) || 'chapter'
      const backupId = `chapter-${Date.now()}-${randomBytes(2).toString('hex')}-${safeId}.json`
      const totals = countSubtree(node)
      try {
        writeJson(path.join(dir, backupId), {
          schema: 1,
          projectId: id,
          backupId,
          rootId: node.id,
          parentId: item.parentId || null,
          index: item.index,
          deletedAt: nowIso(),
          node,
          nodeCount: totals.nodes,
          wordCount: totals.words,
        })
      } catch { /* 回收站记录失败不阻塞删除主流程，旧章节文件仍保留在 .trash/chapters */ }
    }
  }

  /**
   * 保存大纲：outline.json 只写结构；逐章比对 sha256，只重写内容变了的章节文件。
   * 被移除的章节先记录子树回收站条目再移进 .trash/chapters，被清空的草稿文件移进 .trash/chapters。
   * 返回传入的大纲（调用方不变）。
   */
  function saveOutline(id, outline) {
    const next = Array.isArray(outline) ? outline : []
    const prev = readJson(fileOf(id, 'outline.json'), [])
    const nextIds = new Set()
    walkNodes(next, n => { if (typeof n.id === 'string') nextIds.add(n.id) })
    // 只记录「父节点仍保留、自身被移除」的子树根，避免父与子被重复记录
    const removedRoots = []
    const collectRemoved = (nodes, parentId) => {
      ;(Array.isArray(nodes) ? nodes : []).forEach((n, index) => {
        if (!n || typeof n.id !== 'string') return
        if (!nextIds.has(n.id)) {
          removedRoots.push({ node: n, parentId: parentId || null, index })
          return
        }
        collectRemoved(n.children, n.id)
      })
    }
    collectRemoved(prev, null)
    recordDeletedChapters(id, removedRoots)
    const prevHash = new Map()
    walkNodes(prev, n => {
      if (typeof n.id !== 'string') return
      prevHash.set(n.id, typeof n.draftHash === 'string' ? n.draftHash : hashDraft(n.draft))
    })
    const keep = new Set()
    const convert = nodes => (Array.isArray(nodes) ? nodes : []).map(n => {
      if (!n || typeof n !== 'object') return n
      const hasDoc = !!n.doc && typeof n.doc === 'object'
      const text = hasDoc ? richDocToMarkdown(n.doc) : (typeof n.draft === 'string' ? n.draft : '')
      const hash = hashDraft(text)
      const file = chapterPath(id, n.id)
      const hadFile = fs.existsSync(file)
      const prev = prevHash.get(n.id)
      if (hasDoc) {
        // 富文本文档是源：写 chapters/<id>.json，同时把派生的 Markdown 写入 .md 兼容缓存
        if (hash) writeChapterDoc(id, n.id, n.doc)
        else trashChapterDoc(id, n.id)
      } else if (prev !== undefined && hash !== prev) {
        // 旧文本接口 / 恢复旧版本改了正文而没有带 doc：旧 JSON 作废，下次打开按 Markdown 惰性迁移
        trashChapterDoc(id, n.id)
      }
      if (hash && (hash !== prev || !hadFile)) writeChapterText(id, n.id, text)
      else if (!hash && hadFile) trashChapterFile(id, n.id)
      if (typeof n.id === 'string') keep.add(n.id)
      const { draft, doc, hasDoc: _h, ...rest } = n
      const node = { ...rest, children: convert(n.children) }
      if (hash) node.draftHash = hash
      node.wordCount = countWords(text)
      return node
    })
    const structure = convert(next)
    for (const cid of prevHash.keys()) if (!keep.has(cid)) { trashChapterFile(id, cid); trashChapterDoc(id, cid) }
    writeJson(fileOf(id, 'outline.json'), structure)
    return next
  }

  const getRefs = id => readJson(fileOf(id, 'refs.json'), [])
  const saveRefs = (id, refs) => writeJson(fileOf(id, 'refs.json'), refs)
  /* P2 本地元数据覆盖：refs.json 始终是 Zotero 的原始投影；ref-overrides.json 存项目级的本地修正，读「有效文献」时叠加 */
  const getRefOverrides = id => readJson(fileOf(id, 'ref-overrides.json'), {})
  const saveRefOverrides = (id, overrides) => writeJson(fileOf(id, 'ref-overrides.json'), overrides || {})
  /** 有效文献表 = Zotero 投影 + 本地覆盖；每条带 localOverrides（被覆盖字段）与 localOverrideOriginals（Zotero 原值）供 UI 展示与恢复 */
  const getEffectiveRefs = id => {
    const refs = getRefs(id)
    const overrides = getRefOverrides(id) || {}
    return (refs || []).map(r => {
      const ov = r && r.key ? overrides[r.key] : null
      if (!ov || typeof ov !== 'object' || !Object.keys(ov).length) return r
      const originals = {}
      for (const k of Object.keys(ov)) originals[k] = r[k]
      return { ...r, ...ov, localOverrides: { ...ov }, localOverrideOriginals: originals }
    })
  }

  /* ── Zotero 同步保护：同步前备份 + 同步日志（方案 P0） ──
   * 备份写在项目目录 .sync-backups/<kind>-<时间戳>.json（每类保留最近 10 份，不进版本历史）；
   * 日志写在 sync-log.json（最近 50 条），只记动作与计数，用于排查「什么时候同步改了什么」。 */
  const syncBackupsDir = id => fileOf(id, '.sync-backups')
  function backupSync(id, kind, payload) {
    const dir = syncBackupsDir(id)
    try {
      fs.mkdirSync(dir, { recursive: true })
      const stamp = new Date().toISOString().replace(/[:.]/g, '-')
      fs.writeFileSync(path.join(dir, `${kind}-${stamp}.json`), JSON.stringify(payload ?? null), 'utf8')
      const files = fs.readdirSync(dir).filter(f => f.startsWith(`${kind}-`) && f.endsWith('.json')).sort()
      for (const old of files.slice(0, Math.max(0, files.length - 10))) {
        try { fs.rmSync(path.join(dir, old)) } catch { /* ignore */ }
      }
    } catch { /* 备份失败不阻塞主流程 */ }
  }
  const getSyncLog = id => readJson(fileOf(id, 'sync-log.json'), [])
  function appendSyncLog(id, entry) {
    try {
      const list = getSyncLog(id)
      list.push({ at: new Date().toISOString(), ...entry })
      writeJson(fileOf(id, 'sync-log.json'), list.slice(-50))
    } catch { /* ignore */ }
  }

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
  // 版本正文按内容寻址去重存放在独立目录（不在 versions/ 下，历史版本索引与清单仍一一对应）。
  // 清单里每章只保存 draftRef（sha256），读回时还原为 draft；旧的完整快照（直接含 draft）保持兼容。
  const versionBlobsDir = id => path.join(dirOf(id), 'versionBlobs')
  const stripVersionDrafts = (id, nodes) => {
    if (!Array.isArray(nodes)) return nodes
    const blobs = versionBlobsDir(id)
    fs.mkdirSync(blobs, { recursive: true })
    return nodes.map(n => {
      if (!n || typeof n !== 'object') return n
      const copy = { ...n }
      if (Array.isArray(copy.children)) copy.children = stripVersionDrafts(id, copy.children)
      if (typeof copy.draft === 'string' && copy.draft.length) {
        const hash = createHash('sha256').update(copy.draft, 'utf8').digest('hex')
        const blob = path.join(blobs, hash)
        if (!fs.existsSync(blob)) writeJsonText(blob, copy.draft)
        delete copy.draft
        copy.draftRef = hash
      } else {
        delete copy.draft
      }
      return copy
    })
  }
  const rehydrateVersionDrafts = (id, nodes) => {
    if (!Array.isArray(nodes)) return nodes
    const blobs = versionBlobsDir(id)
    return nodes.map(n => {
      if (!n || typeof n !== 'object') return n
      const copy = { ...n }
      if (Array.isArray(copy.children)) copy.children = rehydrateVersionDrafts(id, copy.children)
      if (typeof copy.draftRef === 'string' && copy.draftRef) {
        let draft = ''
        try { draft = fs.readFileSync(path.join(blobs, copy.draftRef), 'utf8') } catch { draft = '' }
        copy.draft = draft
        delete copy.draftRef
      } else if (typeof copy.draft !== 'string') {
        copy.draft = ''
      }
      return copy
    })
  }
  const saveVersionSnapshot = (id, snapshot) => {
    const out = { ...snapshot }
    if (Array.isArray(out.chapters)) out.chapters = stripVersionDrafts(id, out.chapters)
    writeJson(path.join(versionsDir(id), `${snapshot.id}.json`), out)
  }

  const getVersionSnapshot = (id, vid) => {
    const raw = readJson(path.join(versionsDir(id), `${vid}.json`), null)
    if (!raw || !Array.isArray(raw.chapters)) return raw
    return { ...raw, chapters: rehydrateVersionDrafts(id, raw.chapters) }
  }

  const deleteVersionSnapshot = (id, vid) => {
    const file = path.join(versionsDir(id), `${vid}.json`)
    if (!fs.existsSync(file)) return false
    fs.rmSync(file)
    return true
  }

  const filesDir = id => fileOf(id, 'files')
  const notesDir = id => fileOf(id, 'notes')
  const exportsDir = id => fileOf(id, 'exports')
  const writingStatsPath = id => fileOf(id, 'writing-stats.json')
  /** 项目写作节奏统计（磁盘不存在时返回空结构）。 */
  function getWritingStats(id) {
    return normalizeWritingStats(readJson(writingStatsPath(id), null))
  }

  /* ── AI 统稿增量缓存：按章节保存上一次局部扫描的哈希与问题，重跑时只扫改动过的章节 ── */
  function getAuditCache(id) {
    const raw = readJson(fileOf(id, 'audit-cache.json'), null)
    if (!raw || typeof raw !== 'object' || !raw.entries || typeof raw.entries !== 'object') return { schema: 1, entries: {} }
    return { schema: 1, entries: raw.entries }
  }
  function saveAuditCache(id, cache) {
    const entries = cache && cache.entries && typeof cache.entries === 'object' ? cache.entries : {}
    // 只保留当前大纲仍存在的章节，避免删章后缓存无限增长
    let alive = null
    try {
      const ids = new Set()
      const walk = nodes => { for (const n of (Array.isArray(nodes) ? nodes : [])) { if (n && n.id) ids.add(n.id); walk(n.children) } }
      walk(readStructure(id))
      alive = ids
    } catch { alive = null }
    const clean = {}
    let count = 0
    for (const [cid, entry] of Object.entries(entries)) {
      if (alive && !alive.has(cid)) continue
      if (!entry || typeof entry !== 'object' || typeof entry.key !== 'string') continue
      clean[cid] = { key: entry.key, scannedAt: entry.scannedAt || '', issues: Array.isArray(entry.issues) ? entry.issues : [] }
      count++
      if (count >= 200) break
    }
    writeJson(fileOf(id, 'audit-cache.json'), { schema: 1, entries: clean })
    return { schema: 1, entries: clean }
  }

  /* ── AI 对话历史：项目级 ai-threads.json，接口层统一做规范化与上限 ── */
  function getAiThreads(id) {
    return readJson(fileOf(id, 'ai-threads.json'), null)
  }
  function saveAiThreads(id, doc) {
    writeJson(fileOf(id, 'ai-threads.json'), doc)
    return doc
  }

  /* ── R2：项目级 AI 工作区 ai-workspace.json（规范化和操作在 assistant-workspace.js）── */
  function getAiWorkspace(id) {
    return readJson(fileOf(id, 'ai-workspace.json'), null)
  }
  function saveAiWorkspace(id, doc) {
    writeJson(fileOf(id, 'ai-workspace.json'), doc)
    return doc
  }

  /* ── P3：作者确认过的项目约定 project-memory.json（规范化在 assistant-memory.js）── */
  function getAssistantMemory(id) {
    return readJson(fileOf(id, 'project-memory.json'), null)
  }
  function saveAssistantMemory(id, doc) {
    writeJson(fileOf(id, 'project-memory.json'), doc)
    return doc
  }

  /* ── AI 任务记录：项目级 ai-tasks.json（接口 / 记录器统一做规范化与上限） ── */
  function getAiTasks(id) {
    return readJson(fileOf(id, 'ai-tasks.json'), null)
  }
  function saveAiTasks(id, doc) {
    writeJson(fileOf(id, 'ai-tasks.json'), doc)
    return doc
  }


  /* ── 项目 / 数据目录文件访问（统一持久化边界） ──
   * 业务模块不直接对数据目录调 fs、不拼路径：
   * 项目内文件用 (项目 ID, 相对项目目录的路径)，数据目录级文件（回收站 / 备份 / 日志）用相对 dataDir 的路径。 */
  const PROJECT_ID_RE = /^[\w.-]+$/
  function projectRel(id, rel = '') {
    const pid = String(id ?? '')
    if (!PROJECT_ID_RE.test(pid) || pid === '.' || pid === '..') throw new Error('无效的项目 ID')
    const sub = String(rel ?? '').replace(/^\/+/, '')
    return sub ? `projects/${pid}/${sub}` : `projects/${pid}`
  }
  const fileBlobRel = name => `files/${String(name ?? '')}`

  function projectDirExists(id, rel = '') {
    const st = storage.stat(projectRel(id, rel))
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
    dataDir,
    setAfterWrite,
    addAfterWrite,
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
    deleteVersionSnapshot,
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
