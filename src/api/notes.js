import fs from 'node:fs'
import path from 'node:path'
import { genId } from '../store.js'
import { HttpError } from '../http.js'
import { str, stripOutlineField } from '../util.js'
import { importZoteroNotes, looksTruncated } from '../zotero-sync.js'
import { prepareLocalNote, runOpenCommand, zoteroRefUrl } from '../open.js'

const PREVIEW_LEN = 120

function notePreview(content) {
  const text = String(content || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
  return text.length > PREVIEW_LEN ? text.slice(0, PREVIEW_LEN) : text
}

/** List payload without the full body: keeps big note libraries (100+ notes) cheap to load. */
function summarizeNote(note) {
  const content = String(note.content || '')
  const { content: _dropped, ...rest } = note
  return {
    ...rest,
    preview: notePreview(content),
    contentLength: content.length,
    truncated: note.truncated === true || looksTruncated(content),
  }
}

export function createNoteHandlers(shared) {
  const { store, trash, zotero, mustProject } = shared
  return {
    /* ── notes ── */
    async listNotes(id, query) {
      mustProject(id)
      const notes = store.getNotes(id)
      const raw = query && (typeof query.get === 'function' ? query.get('summary') : query.summary)
      return { notes: raw === '1' ? notes.map(summarizeNote) : notes }
    },

    async getNote(id, nid) {
      mustProject(id)
      const note = store.getNotes(id).find(n => n.id === nid)
      if (!note) throw new HttpError(404, '笔记不存在')
      return { note }
    },

    async createNote(id, body) {
      return store.withProject(id, async () => {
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
      })
    },

    async updateNote(id, nid, body) {
      return store.withProject(id, async () => {
        mustProject(id)
        const notes = store.getNotes(id)
        const note = notes.find(n => n.id === nid)
        if (!note) throw new HttpError(404, '笔记不存在')
        const nextTitle = typeof body.title === 'string' ? (body.title.trim() || '未命名笔记') : note.title
        const nextContent = typeof body.content === 'string' ? body.content : note.content
        const isZotero = note.source && (note.source.kind === 'zotero-annotation' || note.source.kind === 'zotero-note')
        // Manual edits to a Zotero-sourced note must survive a later re-import.
        if (isZotero && (nextTitle !== note.title || nextContent !== note.content)) {
          note.edited = true
          note.editedAt = new Date().toISOString()
        }
        note.title = nextTitle
        note.content = nextContent
        if (Array.isArray(body.tags)) note.tags = body.tags.filter(t => typeof t === 'string')
        note.updatedAt = new Date().toISOString()
        store.saveNotes(id, notes)
        store.touchProject(id)
        return { note }
      })
    },

    async deleteNote(id, nid) {
      return store.withProject(id, async () => {
        mustProject(id)
        const notes = store.getNotes(id)
        const removedNote = notes.find(n => n.id === nid)
        if (!removedNote) throw new HttpError(404, '笔记不存在')
        trash.backupNote(id, removedNote)
        const next = notes.filter(n => n.id !== nid)
        store.saveNotes(id, next)
        const stripped = stripOutlineField(store.getOutline(id), 'noteIds', nid)
        let chapters = stripped.chapters
        const project = store.getProject(id)
        if (stripped.changed) {
          store.saveOutline(id, chapters)
          project.outlineRevision = (project.outlineRevision || 0) + 1
        }
        project.updatedAt = new Date().toISOString()
        store.saveProject(project)
        return { ok: true, chapters, revision: project.outlineRevision || 0 }
      })
    },

    /** 导入 Zotero 批注/笔记。body.stream=true 时走 SSE：逐条文献汇报进度，客户端断开即停止抓取（已抓到的仍会入库）。 */
    async importZoteroNotes(req, res, id, body) {
      const project = mustProject(id)
      if (!body || body.stream !== true) return importZoteroNotes(store, zotero, project, body || {})
      let aborted = false
      // 注意：请求体读完后 req.destroyed 会变成 true，不能拿它当断开信号；只看响应端是否提前关闭
      const markAborted = () => { if (!res.writableEnded) aborted = true }
      req.on('aborted', markAborted)
      res.on('close', markAborted)
      res.writeHead(200, {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache, no-transform',
        connection: 'keep-alive',
        'x-accel-buffering': 'no',
      })
      const send = obj => {
        if (res.writableEnded || res.destroyed) return
        res.write(`data: ${JSON.stringify(obj)}\n\n`)
      }
      const result = await importZoteroNotes(store, zotero, project, body, {
        onProgress: p => send({ type: 'progress', done: p.done, total: p.total, key: p.key, title: p.title }),
        isAborted: () => aborted || res.destroyed,
      })
      send({ type: 'done', added: result.added, updated: result.updated, skipped: result.skipped, cancelled: result.cancelled === true })
      if (!res.writableEnded && !res.destroyed) res.end()
      return undefined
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
        const result = await store.withProject(id, async () => prepareLocalNote(store, id, targetId))
        if (result.url) {
          await runOpenCommand(result.url)
          return { ok: true, mode: 'zotero', target: result.url }
        }
        await runOpenCommand(result.file)
        const out = { ok: true, mode: 'default-app', path: result.file }
        if (result.importedNote) out.note = result.importedNote
        return out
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
  }
}
