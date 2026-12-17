import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { createStore, genId } from './src/store.js'
import { ZoteroClient } from './src/zotero.js'
import {
  normalizeOutline,
  cloneOutline,
  flattenOutline,
  findChapter,
  countWords,
  totalWords,
  totalTarget,
  makeChapter,
  parseMarkdownHeadings,
} from './src/outline.js'
import { parseDocx, inferKind, inferMime, extractPdfText } from './src/files.js'
import { collectIssues, formatDocument, STYLE_LABELS } from './src/citations.js'
import { buildMarkdown, buildDocx } from './src/docx.js'
import { listModelChoices, streamText } from './src/llm.js'
import {
  buildChapterPrompt,
  buildRevisePrompt,
  buildOutlinePrompt,
  parseOutlineSuggestion,
} from './src/prompts.js'

export const name = 'dsh-writing-desk'
export const inject = []

const API_PREFIX = '/api/writing-desk'
const MAX_BODY_BYTES = 40 * 1024 * 1024
const MAX_UPLOAD_BYTES = 1024 * 1024 * 1024
const MAX_STORED_TEXT = 600 * 1000
const ROOT_COLLECTION_NAME = '写作项目'

class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

function resolveDataDir() {
  const fromEnv = process.env.WRITING_DESK_DATA_DIR
  if (fromEnv) return fromEnv
  const dshHome = process.env.DSH_HOME
  if (dshHome) return path.join(dshHome, 'writing-desk')
  return path.join(os.homedir(), '.dsh', 'writing-desk')
}

/* ───────────────────────── OS open helpers ───────────────────────── */

/** Open a file path or URL with the system default handler (Zotero for zotero:// URLs). */
function runOpenCommand(target) {
  return new Promise((resolve, reject) => {
    if (process.env.WRITING_DESK_DISABLE_OPEN === '1') return resolve()
    let cmd
    let args
    if (process.platform === 'darwin') {
      cmd = 'open'
      args = [target]
    } else if (process.platform === 'win32') {
      cmd = 'cmd'
      args = ['/c', 'start', '', target]
    } else {
      cmd = 'xdg-open'
      args = [target]
    }
    execFile(cmd, args, { timeout: 15000 }, error => {
      if (error) reject(new HttpError(500, `无法调用系统打开：${error.message}`))
      else resolve()
    })
  })
}

function zoteroRefUrl(ref) {
  return `zotero://select/library/items/${encodeURIComponent(ref.key)}`
}

function zoteroNoteUrl(note) {
  const s = note && note.source
  if (!s) return ''
  if (s.kind !== 'zotero-annotation' && s.kind !== 'zotero-note' && s.kind !== 'zotero') return ''
  if (s.kind === 'zotero-annotation' && s.attachmentKey && s.annotationId) {
    const q = []
    if (/^\d+$/.test(String(s.page ?? ''))) q.push(`page=${encodeURIComponent(String(s.page))}`)
    q.push(`annotation=${encodeURIComponent(s.annotationId)}`)
    return `zotero://open-pdf/library/items/${encodeURIComponent(s.attachmentKey)}?${q.join('&')}`
  }
  const key = (s.kind === 'zotero-note' && s.annotationId) || s.itemKey || s.annotationId
  return key ? `zotero://select/library/items/${encodeURIComponent(key)}` : ''
}

function sanitizeRelPath(input) {
  const raw = String(input || '').replace(/\\/g, '/')
  const parts = raw
    .split('/')
    .map(part => part.trim())
    .filter(part => part && part !== '.' && part !== '..')
    .map(part => part.replace(/[\u0000-\u001f]/g, ''))
  return parts.join('/').slice(0, 800)
}

function baseNameOf(relPath) {
  const parts = String(relPath || '').split('/').filter(Boolean)
  return parts[parts.length - 1] || ''
}

function clipStoredText(text) {
  const value = String(text || '')
  if (value.length <= MAX_STORED_TEXT) return value
  return `${value.slice(0, MAX_STORED_TEXT)}\n\n……（内容过长，已截断）`
}

function readHeadText(filePath, maxBytes = 4 * 1024 * 1024) {
  const fd = fs.openSync(filePath, 'r')
  try {
    const size = fs.fstatSync(fd).size
    const len = Math.min(size, maxBytes)
    const buf = Buffer.alloc(len)
    fs.readSync(fd, buf, 0, len, 0)
    let text = buf.toString('utf8').replace(/^\uFEFF/, '')
    if (size > len) text += '\n\n……（内容过长，已截断）'
    return text
  } finally {
    fs.closeSync(fd)
  }
}

/* ───────────────────────── HTTP helpers ───────────────────────── */

function sendJson(res, status, payload) {
  if (res.writableEnded) return
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  })
  res.end(body)
}

async function readBody(req, limit = MAX_BODY_BYTES) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > limit) throw new HttpError(413, '请求体过大')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks.map(c => (Buffer.isBuffer(c) ? c : Buffer.from(c))))
}

async function readJsonBody(req) {
  const buf = await readBody(req)
  if (!buf.length) return {}
  try {
    return JSON.parse(buf.toString('utf8'))
  } catch {
    throw new HttpError(400, '请求体不是有效的 JSON')
  }
}

const str = (v, fallback = '') => (typeof v === 'string' ? v : fallback)

/* ───────────────────────── Zotero domain helpers ───────────────────────── */

function flattenCollections(nodes, parents = [], out = []) {
  for (const c of nodes || []) {
    if (!c || !c.key) continue
    const pathNames = [...parents, c.name || '未命名集合']
    out.push({
      key: c.key,
      name: c.name || '未命名集合',
      path: pathNames.join(' / '),
      depth: parents.length,
      libraryID: c.libraryID,
      itemCount: typeof c.numItems === 'number' ? c.numItems : undefined,
      children: c.subcollections || [],
    })
    flattenCollections(c.subcollections || [], pathNames, out)
  }
  return out
}

function findCollection(nodes, key) {
  for (const c of nodes || []) {
    if (!c || !c.key) continue
    if (c.key === key) return c
    const hit = findCollection(c.subcollections || [], key)
    if (hit) return hit
  }
  return null
}

function collectSubKeys(node, set) {
  for (const c of node.subcollections || []) {
    if (c && c.key && !set.has(c.key)) {
      set.add(c.key)
      collectSubKeys(c, set)
    }
  }
}

function mapRef(item) {
  return {
    key: item.key,
    itemType: item.itemType || '',
    title: item.title || '',
    creators: Array.isArray(item.creators) ? item.creators : [],
    date: item.date || '',
    publication: item.publicationTitle || item.publisher || item.university || item.bookTitle || '',
    publicationTitle: item.publicationTitle || '',
    publisher: item.publisher || '',
    place: item.place || '',
    volume: item.volume || '',
    issue: item.issue || '',
    pages: item.pages || '',
    DOI: item.DOI || '',
    url: item.url || '',
    abstractNote: item.abstractNote || '',
    tags: Array.isArray(item.tags) ? item.tags.filter(t => typeof t === 'string') : [],
    citationKey: item.citationKey || '',
    shortTitle: item.shortTitle || '',
    language: item.language || '',
  }
}

async function syncRefs(store, zotero, project) {
  const z = project.zotero || {}
  const tree = await zotero.getCollections(z.libraryID)
  const keySet = new Set()
  if (z.collectionKey) keySet.add(z.collectionKey)
  if (z.includeSubcollections && z.collectionKey) {
    const node = findCollection(tree, z.collectionKey)
    if (node) collectSubKeys(node, keySet)
  }
  const byKey = new Map()
  for (const ck of keySet) {
    let items = []
    try {
      items = await zotero.getCollectionItems(ck, { libraryID: z.libraryID })
    } catch (error) {
      if (ck === z.collectionKey) throw error
    }
    for (const item of items) {
      if (!item || !item.key) continue
      if (item.itemType === 'attachment' || item.itemType === 'note') continue
      if (!byKey.has(item.key)) byKey.set(item.key, mapRef(item))
    }
  }
  const refs = [...byKey.values()]
  store.saveRefs(project.id, refs)
  project.lastSyncAt = new Date().toISOString()
  store.saveProject(project)
  return refs
}

function annotationToNote(item, annotation, index) {
  const text = str(annotation.text).trim()
  const comment = str(annotation.comment).trim()
  const content =
    str(annotation.content).trim() || [text, comment].filter(Boolean).join('\n\n')
  if (!content) return null
  const page = annotation.page ?? annotation.pageLabel ?? null
  const titleBase = item.shortTitle || item.title || item.key
  const isNote = annotation.type === 'note'
  const kind = isNote ? 'zotero-note' : 'zotero-annotation'
  const parentKey = str(annotation.parentKey)
  return {
    id: null,
    title: `${titleBase}${page ? ` · p.${page}` : ''} · ${isNote ? '笔记' : '批注'}`,
    content,
    kind,
    tags: Array.isArray(annotation.tags) ? annotation.tags.filter(t => typeof t === 'string') : [],
    source: {
      kind,
      itemKey: item.key,
      attachmentKey: parentKey && parentKey !== item.key ? parentKey : '',
      annotationId: annotation.id || annotation.itemKey || `${item.key}-${index}`,
      annotationType: annotation.type || '',
      page,
      color: annotation.color || '',
    },
  }
}

async function importZoteroNotes(store, zotero, project, body) {
  const z = project.zotero || {}
  let items = store.getRefs(project.id)
  if (Array.isArray(body.itemKeys) && body.itemKeys.length) {
    const wanted = new Set(body.itemKeys)
    items = items.filter(r => wanted.has(r.key))
  }
  const notes = store.getNotes(project.id)
  const bySource = new Map()
  notes.forEach(n => {
    if (n.source && (n.source.kind === 'zotero-annotation' || n.source.kind === 'zotero-note')) {
      bySource.set(`${n.source.itemKey}::${n.source.annotationId}`, n)
    }
  })
  const now = () => new Date().toISOString()
  let added = 0
  let updated = 0
  const maxItems = 300
  for (const item of items.slice(0, maxItems)) {
    let annotations = []
    try {
      annotations = await zotero.getAnnotations(item.key, { libraryID: z.libraryID })
    } catch {
      annotations = []
    }
    let idx = 0
    for (const a of annotations || []) {
      if (!a || a.type === 'image' || a.type === 'ink') continue
      const draft = annotationToNote(item, a, idx++)
      if (!draft) continue
      const sourceKey = `${draft.source.itemKey}::${draft.source.annotationId}`
      const existing = bySource.get(sourceKey)
      if (existing) {
        const sourceChanged = existing.source?.attachmentKey !== draft.source.attachmentKey || existing.source?.annotationType !== draft.source.annotationType
        if (existing.content !== draft.content || existing.title !== draft.title || sourceChanged) {
          existing.content = draft.content
          existing.title = draft.title
          existing.tags = draft.tags
          existing.kind = draft.kind
          existing.source = { ...existing.source, ...draft.source }
          existing.updatedAt = now()
          updated++
        }
      } else {
        const note = {
          ...draft,
          id: genId('n'),
          createdAt: now(),
          updatedAt: now(),
        }
        notes.push(note)
        bySource.set(sourceKey, note)
        added++
      }
    }
  }
  store.saveNotes(project.id, notes)
  store.touchProject(project.id)
  return { notes, added, updated }
}

/* ───────────────────────── version helpers ───────────────────────── */

function createSnapshot(store, id, { label, reason } = {}) {
  const chapters = store.getOutline(id)
  const flat = flattenOutline(chapters)
  const entry = {
    id: genId('v'),
    label: str(label).trim() || defaultVersionLabel(reason),
    reason: reason || 'manual',
    createdAt: new Date().toISOString(),
    wordCount: totalWords(chapters),
    chapterCount: flat.length,
    writtenCount: flat.filter(x => countWords(x.node.draft) > 0).length,
  }
  store.saveVersionSnapshot(id, { ...entry, chapters: cloneOutline(chapters) })
  const index = store.getVersionIndex(id)
  index.unshift(entry)
  store.saveVersionIndex(id, index)
  return entry
}

function defaultVersionLabel(reason) {
  switch (reason) {
    case 'before-generate':
      return '应用 AI 生成前（自动）'
    case 'before-revise':
      return '应用 AI 修订前（自动）'
    case 'before-restore':
      return '恢复前自动备份'
    case 'before-full-generate':
      return '全文生成前（自动）'
    default:
      return '手动快照'
  }
}

/* ───────────────────────── Route handlers ───────────────────────── */

function makeHandlers(ctx, store, zotero) {
  const mustProject = id => {
    if (!/^[\w-]+$/.test(id)) throw new HttpError(400, '无效的项目 ID')
    const project = store.getProject(id)
    if (!project) throw new HttpError(404, '项目不存在')
    return project
  }

  const projectStats = project => {
    const outline = store.getOutline(project.id)
    const flat = flattenOutline(outline)
    return {
      chapterCount: flat.length,
      writtenCount: flat.filter(x => countWords(x.node.draft) > 0).length,
      wordCount: totalWords(outline),
      targetWords: totalTarget(outline),
      noteCount: store.getNotes(project.id).length,
      fileCount: store.getFiles(project.id).length,
      refCount: store.getRefs(project.id).length,
      versionCount: store.getVersionIndex(project.id).length,
    }
  }

  return {
    /* ── meta ── */
    async health() {
      const ok = await zotero.ping()
      return { ok: true, version: '0.1.0', zotero: ok, dataDir: store.dataDir }
    },

    async models() {
      return { models: await listModelChoices(ctx) }
    },

    async collections() {
      const libraryID = await zotero.defaultLibraryID()
      const tree = await zotero.getCollections(libraryID)
      const flat = flattenCollections(tree).map(({ children, ...rest }) => rest)
      return { libraryID, collections: flat }
    },

    /* ── projects ── */
    async listProjects() {
      const projects = store.listProjects().sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
      return {
        projects: projects.map(p => ({
          id: p.id,
          name: p.name,
          createdAt: p.createdAt,
          updatedAt: p.updatedAt,
          citationStyle: p.citationStyle || 'gb7714',
          lastSyncAt: p.lastSyncAt || null,
          zotero: p.zotero,
          ...projectStats(p),
        })),
        dataDir: store.dataDir,
      }
    },

    async createProject(body) {
      const projectName = str(body.name).trim()
      if (!projectName) throw new HttpError(400, '请填写项目名称')
      const zBody = body.zotero || {}
      const mode = zBody.mode === 'existing' ? 'existing' : 'new'
      const libraryID = await zotero.defaultLibraryID()
      const tree = await zotero.getCollections(libraryID)
      let collectionKey = ''
      let rootCollectionKey = null
      if (mode === 'existing') {
        if (!zBody.collectionKey) throw new HttpError(400, '请选择要绑定的 Zotero 集合')
        const node = findCollection(tree, zBody.collectionKey)
        if (!node) throw new HttpError(400, '所选 Zotero 集合不存在')
        collectionKey = node.key
      } else {
        const roots = (tree || []).filter(Boolean)
        const existingRoot = roots.find(c => (c.name || '').trim() === ROOT_COLLECTION_NAME)
        if (existingRoot) {
          rootCollectionKey = existingRoot.key
        } else {
          const created = await zotero.createCollection(ROOT_COLLECTION_NAME, { libraryID })
          if (!created.key) throw new Error('在 Zotero 中创建「写作项目」文件夹失败（未返回集合键）')
          rootCollectionKey = created.key
        }
        const created = await zotero.createCollection(projectName, {
          libraryID,
          parentCollection: rootCollectionKey,
        })
        if (!created.key) throw new Error('在 Zotero 中创建项目集合失败（未返回集合键）')
        collectionKey = created.key
      }
      const now = new Date().toISOString()
      const project = {
        id: genId('p'),
        name: projectName,
        createdAt: now,
        updatedAt: now,
        citationStyle: body.citationStyle === 'apa' ? 'apa' : 'gb7714',
        model: body.model && body.model.provider && body.model.model ? { provider: String(body.model.provider), model: String(body.model.model) } : null,
        zotero: {
          libraryID,
          collectionKey,
          rootCollectionKey,
          includeSubcollections: Boolean(zBody.includeSubcollections),
        },
        lastSyncAt: null,
      }
      store.createProject(project)
      let warning = ''
      let refs = []
      try {
        refs = await syncRefs(store, zotero, project)
      } catch (error) {
        warning = `项目已创建，但同步文献失败：${error.message}`
      }
      return { project: store.getProject(project.id), refs, warning }
    },

    async getProject(id) {
      const project = mustProject(id)
      return { project, stats: projectStats(project) }
    },

    async patchProject(id, body) {
      const project = mustProject(id)
      if (typeof body.name === 'string' && body.name.trim()) project.name = body.name.trim()
      if (body.citationStyle === 'apa' || body.citationStyle === 'gb7714') project.citationStyle = body.citationStyle
      if (body.includeSubcollections !== undefined) {
        project.zotero = { ...project.zotero, includeSubcollections: Boolean(body.includeSubcollections) }
      }
      if (body.model === null) project.model = null
      else if (body.model && body.model.provider && body.model.model) {
        project.model = { provider: String(body.model.provider), model: String(body.model.model) }
      }
      store.saveProject(project)
      return { project, stats: projectStats(project) }
    },

    async deleteProject(id) {
      mustProject(id)
      store.deleteProject(id)
      return { ok: true }
    },

    async projectRefs(id) {
      mustProject(id)
      return { refs: store.getRefs(id) }
    },

    async syncProject(id) {
      const project = mustProject(id)
      const refs = await syncRefs(store, zotero, project)
      return { refs, count: refs.length, lastSyncAt: project.lastSyncAt }
    },

    /* ── notes ── */
    async listNotes(id) {
      mustProject(id)
      return { notes: store.getNotes(id) }
    },

    async createNote(id, body) {
      mustProject(id)
      const now = new Date().toISOString()
      const note = {
        id: genId('n'),
        title: str(body.title).trim() || '未命名笔记',
        content: str(body.content),
        kind: 'markdown',
        tags: Array.isArray(body.tags) ? body.tags.filter(t => typeof t === 'string') : [],
        source: null,
        createdAt: now,
        updatedAt: now,
      }
      const notes = store.getNotes(id)
      notes.push(note)
      store.saveNotes(id, notes)
      store.touchProject(id)
      return { note }
    },

    async updateNote(id, nid, body) {
      mustProject(id)
      const notes = store.getNotes(id)
      const note = notes.find(n => n.id === nid)
      if (!note) throw new HttpError(404, '笔记不存在')
      if (typeof body.title === 'string') note.title = body.title.trim() || '未命名笔记'
      if (typeof body.content === 'string') note.content = body.content
      if (Array.isArray(body.tags)) note.tags = body.tags.filter(t => typeof t === 'string')
      note.updatedAt = new Date().toISOString()
      store.saveNotes(id, notes)
      store.touchProject(id)
      return { note }
    },

    async deleteNote(id, nid) {
      mustProject(id)
      const notes = store.getNotes(id)
      const next = notes.filter(n => n.id !== nid)
      if (next.length === notes.length) throw new HttpError(404, '笔记不存在')
      store.saveNotes(id, next)
      store.touchProject(id)
      return { ok: true }
    },

    async importZoteroNotes(id, body) {
      const project = mustProject(id)
      const result = await importZoteroNotes(store, zotero, project, body || {})
      return result
    },

    async openTarget(id, body) {
      mustProject(id)
      const kind = str(body.kind)
      const targetId = str(body.id || body.key)
      if (kind === 'ref') {
        const ref = store.getRefs(id).find(r => r.key === targetId)
        if (!ref) throw new HttpError(404, '文献不存在')
        const url = zoteroRefUrl(ref)
        await runOpenCommand(url)
        return { ok: true, mode: 'zotero', target: url }
      }
      if (kind === 'note') {
        const note = store.getNotes(id).find(n => n.id === targetId)
        if (!note) throw new HttpError(404, '笔记不存在')
        const url = zoteroNoteUrl(note)
        if (url) {
          await runOpenCommand(url)
          return { ok: true, mode: 'zotero', target: url }
        }
        const dir = store.notesDir(id)
        fs.mkdirSync(dir, { recursive: true })
        const safeId = String(note.id).replace(/[^\w-]/g, '') || genId('n')
        const file = path.join(dir, `${safeId}.md`)
        const md = `# ${note.title || '未命名笔记'}\n\n${note.content || ''}\n`
        fs.writeFileSync(file, md, 'utf8')
        await runOpenCommand(file)
        return { ok: true, mode: 'default-app', path: file }
      }
      if (kind === 'file') {
        const rec = store.getFiles(id).find(f => f.id === targetId)
        if (!rec) throw new HttpError(404, '资料不存在')
        const full = path.join(store.filesDir(id), rec.storedName || rec.id)
        if (!fs.existsSync(full)) throw new HttpError(404, '资料文件已丢失')
        await runOpenCommand(full)
        return { ok: true, mode: 'default-app', path: full }
      }
      throw new HttpError(400, '不支持的打开类型')
    },

    /* ── files ── */
    async listFiles(id) {
      mustProject(id)
      return { files: store.getFiles(id).map(({ text, ...rest }) => ({ ...rest, hasText: Boolean(text) })) }
    },

    async fileText(id, fid) {
      mustProject(id)
      const rec = store.getFiles(id).find(f => f.id === fid)
      if (!rec) throw new HttpError(404, '资料不存在')
      return { text: rec.text || '', hasText: Boolean(rec.text) }
    },

    async uploadFile(id, body) {
      mustProject(id)
      const fileName = str(body.name).trim()
      if (!fileName) throw new HttpError(400, '缺少文件名')
      if (typeof body.dataBase64 !== 'string' || !body.dataBase64) throw new HttpError(400, '缺少文件内容')
      let buf
      try {
        buf = Buffer.from(body.dataBase64, 'base64')
      } catch {
        throw new HttpError(400, '文件内容不是有效的 Base64')
      }
      if (buf.length > 25 * 1024 * 1024) throw new HttpError(413, '单个文件不能超过 25MB（网页端请使用「上传文件/导入文件夹」）')
      const mime = inferMime(fileName, str(body.mime))
      const kind = inferKind(fileName, mime)
      const extMatch = fileName.toLowerCase().match(/\.[a-z0-9]{1,8}$/)
      const ext = extMatch ? extMatch[0] : ''
      const fid = genId('f')
      const storedName = `${fid}${ext}`
      const record = {
        id: fid,
        name: fileName,
        relPath: sanitizeRelPath(str(body.relPath) || fileName),
        kind,
        mime,
        size: buf.length,
        storedName,
        text: '',
        headings: [],
        createdAt: new Date().toISOString(),
      }
      if (kind === 'docx') {
        let parsed
        try {
          parsed = parseDocx(buf)
        } catch (error) {
          throw new HttpError(400, `无法解析该 Word 文档：${error.message}`)
        }
        record.text = clipStoredText(parsed.markdown)
        record.headings = parsed.headings
        record.mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      } else if (kind === 'txt' || kind === 'markdown') {
        record.text = clipStoredText(buf.toString('utf8').replace(/^\uFEFF/, ''))
      }
      const dir = store.filesDir(id)
      fs.mkdirSync(dir, { recursive: true })
      fs.writeFileSync(path.join(dir, storedName), buf)
      const files = store.getFiles(id)
      files.push({ ...record, text: '' })
      // keep full text in a sidecar field only inside JSON store
      files[files.length - 1].text = record.text
      store.saveFiles(id, files)
      store.touchProject(id)
      return { file: { ...record, hasText: Boolean(record.text) } }
    },

    async uploadFileRaw(req, res, id) {
      mustProject(id)
      const url = new URL(req.url, 'http://local')
      const relPath = sanitizeRelPath(url.searchParams.get('relPath')) || ''
      const nameInput = str(url.searchParams.get('name')).trim()
      const fileName = baseNameOf(nameInput) || baseNameOf(relPath) || '未命名文件'
      const dir = store.filesDir(id)
      fs.mkdirSync(dir, { recursive: true })
      const fid = genId('f')
      const extMatch = fileName.toLowerCase().match(/\.[a-z0-9]{1,8}$/)
      const ext = extMatch ? extMatch[0] : ''
      const storedName = `${fid}${ext}`
      const finalPath = path.join(dir, storedName)
      const tmpPath = path.join(dir, `.upload-${fid}.tmp`)
      let size = 0
      try {
        const limiter = new Transform({
          transform(chunk, enc, cb) {
            size += chunk.length
            if (size > MAX_UPLOAD_BYTES) cb(new HttpError(413, '文件过大（单个文件上限 1GB）'))
            else cb(null, chunk)
          },
        })
        await pipeline(req, limiter, fs.createWriteStream(tmpPath))
        if (size === 0) throw new HttpError(400, '文件为空')
        fs.renameSync(tmpPath, finalPath)
      } catch (error) {
        try { fs.unlinkSync(tmpPath) } catch { /* ignore */ }
        try { fs.unlinkSync(finalPath) } catch { /* ignore */ }
        if (error instanceof HttpError) throw error
        throw new HttpError(500, `保存上传文件失败：${error.message}`)
      }
      const mime = inferMime(fileName, str(url.searchParams.get('mime')))
      const kind = inferKind(fileName, mime)
      const record = {
        id: fid,
        name: fileName,
        relPath: relPath || fileName,
        kind,
        mime,
        size,
        storedName,
        text: '',
        headings: [],
        createdAt: new Date().toISOString(),
      }
      try {
        if (kind === 'docx') {
          let parsed
          try {
            parsed = parseDocx(fs.readFileSync(finalPath))
          } catch (error) {
            throw new HttpError(400, `无法解析该 Word 文档：${error.message}`)
          }
          record.text = clipStoredText(parsed.markdown)
          record.headings = parsed.headings
          record.mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        } else if (kind === 'txt' || kind === 'markdown') {
          record.text = clipStoredText(readHeadText(finalPath))
        } else if (kind === 'pdf') {
          try {
            record.text = clipStoredText(await extractPdfText(finalPath))
          } catch {
            record.text = ''
          }
        }
      } catch (error) {
        try { fs.unlinkSync(finalPath) } catch { /* ignore */ }
        throw error instanceof HttpError ? error : new HttpError(500, error.message)
      }
      const files = store.getFiles(id)
      files.push(record)
      store.saveFiles(id, files)
      store.touchProject(id)
      const { text, ...rest } = record
      return { file: { ...rest, hasText: Boolean(text) } }
    },

    async fileRaw(req, res, id, fid) {
      mustProject(id)
      const files = store.getFiles(id)
      const rec = files.find(f => f.id === fid)
      if (!rec) throw new HttpError(404, '文件不存在')
      const full = path.join(store.filesDir(id), rec.storedName || fid)
      if (!fs.existsSync(full)) throw new HttpError(404, '文件已丢失')
      const stat = fs.statSync(full)
      const total = stat.size
      const type = rec.mime || inferMime(rec.name || rec.storedName || '')
      const headers = {
        'content-type': type,
        'accept-ranges': 'bytes',
        'cache-control': 'private, max-age=300',
      }
      const range = req.headers && req.headers.range
      if (range) {
        const m = /^bytes=(\d*)-(\d*)$/.exec(String(range).trim())
        if (m) {
          let start
          let end
          if (m[1] === '' && m[2] !== '') {
            const suffix = Number(m[2])
            start = Math.max(0, total - suffix)
            end = total - 1
          } else {
            start = Number(m[1])
            end = m[2] === '' ? total - 1 : Math.min(Number(m[2]), total - 1)
          }
          if (Number.isFinite(start) && Number.isFinite(end) && start >= 0 && start <= end && start < total) {
            res.writeHead(206, {
              ...headers,
              'content-range': `bytes ${start}-${end}/${total}`,
              'content-length': end - start + 1,
            })
            fs.createReadStream(full, { start, end }).pipe(res)
            return undefined
          }
          res.writeHead(416, { 'content-range': `bytes */${total}` })
          res.end()
          return undefined
        }
      }
      res.writeHead(200, { ...headers, 'content-length': total })
      fs.createReadStream(full).pipe(res)
      return undefined
    },

    async deleteFile(id, fid) {
      mustProject(id)
      const files = store.getFiles(id)
      const rec = files.find(f => f.id === fid)
      if (!rec) throw new HttpError(404, '文件不存在')
      const next = files.filter(f => f.id !== fid)
      store.saveFiles(id, next)
      try {
        fs.unlinkSync(path.join(store.filesDir(id), rec.storedName || fid))
      } catch {
        /* ignore */
      }
      store.touchProject(id)
      return { ok: true }
    },

    /* ── outline ── */
    async getOutline(id) {
      mustProject(id)
      const chapters = store.getOutline(id)
      return { chapters, wordCount: totalWords(chapters), targetWords: totalTarget(chapters) }
    },

    async putOutline(id, body) {
      mustProject(id)
      const chapters = normalizeOutline(body.chapters)
      store.saveOutline(id, chapters)
      store.touchProject(id)
      return { chapters, wordCount: totalWords(chapters), targetWords: totalTarget(chapters) }
    },

    async importOutline(id, body) {
      mustProject(id)
      let markdown = str(body.markdown)
      if (body.fileId) {
        const rec = store.getFiles(id).find(f => f.id === body.fileId)
        if (!rec) throw new HttpError(404, '文件不存在')
        markdown = rec.text || ''
      }
      const parsed = parseMarkdownHeadings(markdown)
      if (!parsed.length) {
        throw new HttpError(400, '没有找到标题行：Markdown 大纲需要以「# 」开头的标题，Word 需要应用了「标题 1/2/3」样式的段落')
      }
      const existing = body.mode === 'append' ? store.getOutline(id) : []
      const chapters = normalizeOutline([...existing, ...parsed])
      store.saveOutline(id, chapters)
      store.touchProject(id)
      return { chapters, imported: parsed.length, wordCount: totalWords(chapters) }
    },

    async suggestOutline(id, body) {
      const project = mustProject(id)
      const notes = store.getNotes(id)
      const wanted = Array.isArray(body.noteIds) && body.noteIds.length ? new Set(body.noteIds) : null
      const chosen = wanted ? notes.filter(n => wanted.has(n.id)) : notes
      const { system, prompt } = buildOutlinePrompt({
        projectName: project.name,
        instruction: str(body.instruction || body.prompt),
        notes: chosen,
      })
      const text = await streamText(ctx, {
        provider: body.provider,
        model: body.model,
        system,
        prompt,
      })
      const raw = parseOutlineSuggestion(text)
      const chapters = normalizeOutline(
        raw.map(c => ({
          title: str(c.title || c.name).trim() || '未命名章节',
          requirement: str(c.requirement || c.description || c.summary),
          targetWords: Number(c.targetWords ?? c.words ?? 0) || 0,
          children: Array.isArray(c.children) ? c.children : [],
        })),
      )
      return { chapters, rawText: text }
    },

    /* ── AI generation (SSE) ── */
    async generateChapter(req, res, id, cid, body) {
      const project = mustProject(id)
      const chapters = store.getOutline(id)
      const found = findChapter(chapters, cid)
      if (!found) throw new HttpError(404, '章节不存在')
      const refs = store.getRefs(id)
      const notes = store.getNotes(id)
      const files = store.getFiles(id)
      const assigned = Array.isArray(found.node.refKeys) ? found.node.refKeys : []
      let allowedRefs = refs
      if (assigned.length) {
        const set = new Set(assigned)
        allowedRefs = refs.filter(r => set.has(r.key))
      }
      const { system, prompt } = buildChapterPrompt({
        project,
        chapters,
        chapterId: cid,
        notes,
        files,
        allowedRefs,
        instruction: str(body.instruction),
      })

      const ac = new AbortController()
      res.on('close', () => {
        if (!res.writableEnded) ac.abort()
      })
      res.writeHead(200, {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache, no-transform',
        connection: 'keep-alive',
        'x-accel-buffering': 'no',
      })
      const send = obj => {
        if (!res.writableEnded) res.write(`data: ${JSON.stringify(obj)}\n\n`)
      }
      send({ type: 'start', chapterId: cid, model: body.model || '' })
      try {
        const text = await streamText(ctx, {
          provider: body.provider,
          model: body.model,
          system,
          prompt,
          signal: ac.signal,
          onDelta: delta => send({ type: 'delta', text: delta }),
        })
        const issues = collectIssues([{ ...found.node, draft: text, children: [] }], refs)
        send({ type: 'done', text, wordCount: countWords(text), issues })
      } catch (error) {
        send({ type: 'error', message: error?.message || String(error) })
      }
      if (!res.writableEnded) res.end()
    },

    async revise(id, body) {
      mustProject(id)
      const selection = str(body.selection)
      if (!selection.trim()) throw new HttpError(400, '请先选中要修改的文字')
      const instruction = str(body.instruction).trim()
      if (!instruction) throw new HttpError(400, '请填写修改要求')
      const { system, prompt } = buildRevisePrompt({
        chapterTitle: str(body.chapterTitle),
        selection,
        instruction,
        contextBefore: str(body.contextBefore),
        contextAfter: str(body.contextAfter),
      })
      const text = await streamText(ctx, {
        provider: body.provider,
        model: body.model,
        system,
        prompt,
      })
      return { text: text.trim() }
    },

    /* ── versions ── */
    async listVersions(id) {
      mustProject(id)
      return { versions: store.getVersionIndex(id) }
    },

    async createVersion(id, body) {
      mustProject(id)
      const entry = createSnapshot(store, id, { label: body.label, reason: body.reason || 'manual' })
      return { version: entry, versions: store.getVersionIndex(id) }
    },

    async getVersion(id, vid) {
      mustProject(id)
      if (!/^[\w-]+$/.test(vid)) throw new HttpError(400, '无效的版本 ID')
      const snap = store.getVersionSnapshot(id, vid)
      if (!snap) throw new HttpError(404, '版本不存在')
      return { version: snap }
    },

    async restoreVersion(id, vid) {
      mustProject(id)
      if (!/^[\w-]+$/.test(vid)) throw new HttpError(400, '无效的版本 ID')
      const snap = store.getVersionSnapshot(id, vid)
      if (!snap) throw new HttpError(404, '版本不存在')
      createSnapshot(store, id, { reason: 'before-restore' })
      const chapters = normalizeOutline(snap.chapters)
      store.saveOutline(id, chapters)
      store.touchProject(id)
      return { chapters, versions: store.getVersionIndex(id), wordCount: totalWords(chapters) }
    },

    /* ── citations & export ── */
    async checkCitations(id) {
      mustProject(id)
      const chapters = store.getOutline(id)
      const refs = store.getRefs(id)
      return { issues: collectIssues(chapters, refs), refCount: refs.length }
    },

    async exportProject(req, res, id, body) {
      const project = mustProject(id)
      const chapters = store.getOutline(id)
      const refs = store.getRefs(id)
      const format = body.format === 'docx' ? 'docx' : 'md'
      const formatted = await formatDocument({
        chapters,
        refs,
        styleKey: project.citationStyle || 'gb7714',
        zotero,
      })
      const issues = collectIssues(chapters, refs)
      const payload = {
        title: project.name,
        chapters,
        formatted: formatted.formatted,
        references: formatted.references,
      }
      if (format === 'md') {
        const markdown = buildMarkdown(payload)
        return {
          filename: `${project.name}.md`,
          markdown,
          issues,
          warnings: formatted.warnings,
          referenceCount: formatted.references.length,
        }
      }
      const buf = buildDocx(payload)
      const fname = `${project.name}.docx`
      res.writeHead(200, {
        'content-type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'content-length': buf.length,
        'content-disposition': `attachment; filename="writing-desk.docx"; filename*=UTF-8''${encodeURIComponent(fname)}`,
        'x-writing-desk-filename': encodeURIComponent(fname),
        'x-writing-desk-issues': encodeURIComponent(JSON.stringify(issues)),
        'x-writing-desk-warnings': encodeURIComponent(JSON.stringify(formatted.warnings)),
        'cache-control': 'no-store',
      })
      res.end(buf)
      return undefined
    },
  }
}

/* ───────────────────────── Router ───────────────────────── */

function matchRoute(method, sub) {
  const table = [
    ['GET', /^\/health$/, 'health'],
    ['GET', /^\/models$/, 'models'],
    ['GET', /^\/zotero\/collections$/, 'collections'],
    ['GET', /^\/projects$/, 'listProjects'],
    ['POST', /^\/projects$/, 'createProject'],
    ['GET', /^\/projects\/([\w-]+)$/, 'getProject'],
    ['PATCH', /^\/projects\/([\w-]+)$/, 'patchProject'],
    ['DELETE', /^\/projects\/([\w-]+)$/, 'deleteProject'],
    ['GET', /^\/projects\/([\w-]+)\/refs$/, 'projectRefs'],
    ['POST', /^\/projects\/([\w-]+)\/sync$/, 'syncProject'],
    ['POST', /^\/projects\/([\w-]+)\/open$/, 'openTarget'],
    ['GET', /^\/projects\/([\w-]+)\/notes$/, 'listNotes'],
    ['POST', /^\/projects\/([\w-]+)\/notes$/, 'createNote'],
    ['POST', /^\/projects\/([\w-]+)\/notes\/import-zotero$/, 'importZoteroNotes'],
    ['PUT', /^\/projects\/([\w-]+)\/notes\/([\w-]+)$/, 'updateNote'],
    ['DELETE', /^\/projects\/([\w-]+)\/notes\/([\w-]+)$/, 'deleteNote'],
    ['GET', /^\/projects\/([\w-]+)\/files$/, 'listFiles'],
    ['POST', /^\/projects\/([\w-]+)\/files$/, 'uploadFile'],
    ['POST', /^\/projects\/([\w-]+)\/files\/raw-upload$/, 'uploadFileRaw'],
    ['GET', /^\/projects\/([\w-]+)\/files\/([\w-]+)\/raw$/, 'fileRaw'],
    ['GET', /^\/projects\/([\w-]+)\/files\/([\w-]+)\/text$/, 'fileText'],
    ['DELETE', /^\/projects\/([\w-]+)\/files\/([\w-]+)$/, 'deleteFile'],
    ['GET', /^\/projects\/([\w-]+)\/outline$/, 'getOutline'],
    ['PUT', /^\/projects\/([\w-]+)\/outline$/, 'putOutline'],
    ['POST', /^\/projects\/([\w-]+)\/outline\/import$/, 'importOutline'],
    ['POST', /^\/projects\/([\w-]+)\/outline\/suggest$/, 'suggestOutline'],
    ['POST', /^\/projects\/([\w-]+)\/chapters\/([\w-]+)\/generate$/, 'generateChapter'],
    ['POST', /^\/projects\/([\w-]+)\/revise$/, 'revise'],
    ['GET', /^\/projects\/([\w-]+)\/versions$/, 'listVersions'],
    ['POST', /^\/projects\/([\w-]+)\/versions$/, 'createVersion'],
    ['GET', /^\/projects\/([\w-]+)\/versions\/([\w-]+)$/, 'getVersion'],
    ['POST', /^\/projects\/([\w-]+)\/versions\/([\w-]+)\/restore$/, 'restoreVersion'],
    ['GET', /^\/projects\/([\w-]+)\/citations\/check$/, 'checkCitations'],
    ['POST', /^\/projects\/([\w-]+)\/export$/, 'exportProject'],
  ]
  for (const [m, re, key] of table) {
    if (m !== method) continue
    const hit = sub.match(re)
    if (hit) return { key, params: hit.slice(1) }
  }
  return null
}

async function dispatch(handlers, req, res, timingLog) {
  const t0 = Date.now()
  const url = new URL(req.url, 'http://local')
  if (!url.pathname.startsWith(API_PREFIX)) {
    sendJson(res, 404, { error: 'not found' })
    return
  }
  const sub = url.pathname.slice(API_PREFIX.length) || '/'
  const hit = matchRoute(req.method.toUpperCase(), sub)
  if (!hit) {
    sendJson(res, 404, { error: `未知接口：${req.method} ${sub}` })
    return
  }
  try {
    let result
    if (hit.key === 'fileRaw') {
      result = await handlers.fileRaw(req, res, ...hit.params)
    } else if (hit.key === 'uploadFileRaw') {
      result = await handlers.uploadFileRaw(req, res, ...hit.params)
    } else if (hit.key === 'exportProject') {
      const body = req.method === 'GET' ? {} : await readJsonBody(req)
      result = await handlers.exportProject(req, res, ...hit.params, body)
    } else if (hit.key === 'generateChapter') {
      const body = await readJsonBody(req)
      result = await handlers.generateChapter(req, res, ...hit.params, body)
    } else if (req.method === 'GET') {
      result = await handlers[hit.key](...hit.params)
    } else {
      const body = await readJsonBody(req)
      result = await handlers[hit.key](...hit.params, body)
    }
    if (result !== undefined && !res.writableEnded && !res.headersSent) {
      sendJson(res, 200, result)
    }
  } catch (error) {
    const status = error instanceof HttpError ? error.status : 500
    const message = error?.message || String(error)
    if (!res.headersSent) {
      sendJson(res, status, { error: message })
    } else if (!res.writableEnded) {
      res.end()
    }
    if (status >= 500) {
      console.warn(`[writing-desk] ${req.method} ${sub} 失败：`, error)
    }
  } finally {
    try { if (timingLog) fs.appendFileSync(timingLog, `${new Date().toISOString()} ${req.method} ${req.url} ${Date.now() - t0}ms\n`) } catch {}
  }
}

/* ───────────────────────── Cordis plugin entry ───────────────────────── */

export function apply(ctx, config = {}) {
  const dataDir = str(config.dataDir) || resolveDataDir()
  const store = createStore(dataDir)
  const zotero = new ZoteroClient(str(config.zoteroMcpUrl) || undefined)
  const handlers = makeHandlers(ctx, store, zotero)
  const timingLog = process.env.WRITING_DESK_DEBUG_TIMING === '1' ? path.join(dataDir, 'timings.log') : null
  const handler = (req, res) => dispatch(handlers, req, res, timingLog)

  ctx.inject(['webServer'], scoped => {
    scoped.effect(
      () =>
        scoped.webServer.register({
          kind: 'prefix',
          path: API_PREFIX,
          auth: 'required',
          handler,
        }),
      'writing-desk: api routes',
    )
  })
}

export const __test = { countWords, flattenOutline, formatDocument, STYLE_LABELS, parseDocx, buildDocx, buildMarkdown }