import fs from 'node:fs'
import path from 'node:path'
import { genId } from '../store.js'
import { HttpError } from '../http.js'
import { openSse } from '../sse.js'
import { str, stripOutlineField, notePreviewText } from '../util.js'
import {
  importZoteroNotes,
  listZoteroCandidates as collectZoteroCandidates,
  adoptZoteroNotes as adoptZoteroDrafts,
  checkZoteroSync as checkZoteroChanges,
  applyZoteroSync as applyZoteroChanges,
  looksTruncated,
} from '../zotero-sync.js'
import { validTopicIds, noteTopics, projectTopics, pruneTopicRank } from '../topics.js'
import { listFileCandidates, adoptFileNotes as adoptFileBlocks } from '../file-sources.js'
import { prepareLocalNote, runOpenCommand, zoteroRefUrl } from '../open.js'
import { mergeSamePageNotes } from '../note-merge.js'
import { rankTopicNotes } from '../note-rank.js'

const PREVIEW_LEN = 120

function notePreview(content) {
  return notePreviewText(content, PREVIEW_LEN)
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
  const { ctx, store, trash, zotero, mustProject } = shared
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
        const project = mustProject(id)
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
        // 主题是元数据：只改主题不算「手动编辑过」，也不会顶掉 Zotero 的重新导入。
        const topicsOnly = Array.isArray(body.topics) && typeof body.title !== 'string' && typeof body.content !== 'string' && !Array.isArray(body.tags)
        if (Array.isArray(body.topics)) note.topics = validTopicIds(project, body.topics)
        // 整理视图里拖动归类只改主题：不动 updatedAt，否则「最近更新」排序会被打乱（与批量打主题一致）
        if (!topicsOnly) note.updatedAt = new Date().toISOString()
        store.saveNotes(id, notes)
        store.touchProject(id)
        return { note }
      })
    },

    /**
     * 批量打 / 取消主题。body: { noteIds, add?: [topicId], remove?: [topicId] }。
     * 只动主题，不改 updatedAt（否则「最近更新」排序会被打乱）。
     */
    async batchNoteTopics(id, body) {
      return store.withProject(id, async () => {
        const project = mustProject(id)
        const wanted = new Set((Array.isArray(body.noteIds) ? body.noteIds : []).filter(x => typeof x === 'string'))
        const add = validTopicIds(project, body.add)
        const remove = new Set((Array.isArray(body.remove) ? body.remove : []).filter(x => typeof x === 'string'))
        const notes = store.getNotes(id)
        const touched = []
        let changed = 0
        for (const note of notes) {
          if (!wanted.has(note.id)) continue
          const cur = new Set(noteTopics(note))
          const before = [...cur].join('\u0000')
          for (const t of add) cur.add(t)
          for (const t of remove) cur.delete(t)
          const next = [...cur]
          if (next.join('\u0000') !== before) {
            note.topics = next
            changed++
          }
          touched.push(note)
        }
        if (changed) {
          store.saveNotes(id, notes)
          store.touchProject(id)
        }
        return { ok: true, changed, notes: touched }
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
        if (project.topicRank) {
          project.topicRank = pruneTopicRank(project.topicRank, {
            topicIds: projectTopics(project).map(t => t.id),
            noteIds: next.map(n => n.id),
          })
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
      const sse = openSse(req, res)
      const result = await importZoteroNotes(store, zotero, project, body, {
        onProgress: p => sse.send({ type: 'progress', done: p.done, total: p.total, key: p.key, title: p.title }),
        isAborted: () => sse.isAborted(),
      })
      sse.send({ type: 'done', added: result.added, updated: result.updated, skipped: result.skipped, cancelled: result.cancelled === true })
      sse.close()
      return undefined
    },

    /**
     * 候选池：抓取所选文献条目的批注（不落盘），供「从 Zotero 挑选笔记」面板筛选。
     * body: { itemKeys?: string[] }（不传 = 项目全部文献）。
     */
    async zoteroCandidates(id, body) {
      const project = mustProject(id)
      return collectZoteroCandidates(store, zotero, project, body || {})
    },

    /**
     * 采纳勾选的候选：body { keys: string[], topics?: string[] }。
     * 服务端按 key 重新抓取，不信任客户端传来的正文；已在项目里的候选一律跳过。
     */
    async adoptZoteroNotes(id, body) {
      const project = mustProject(id)
      const keys = (Array.isArray(body && body.keys) ? body.keys : []).filter(k => typeof k === 'string')
      if (!keys.length) throw new HttpError(400, '没有选择任何批注')
      const topics = validTopicIds(project, body && body.topics)
      const result = await adoptZoteroDrafts(store, zotero, project, { keys, topics })
      return { added: result.added, skipped: result.skipped, ignored: result.ignored }
    },

    /**
     * 文件来源候选池：把一份 Word / Markdown / 纯文本切块（不落盘），供挑选面板筛选。
     * body: { fileId }
     */
    async fileCandidates(id, body) {
      const project = mustProject(id)
      return listFileCandidates(store, project, body || {})
    },

    /**
     * 采纳勾选的文件段落：body { fileId, keys: string[], topics?: string[] }。
     * 服务端重新切块取正文，不信任客户端传来的正文；已导入的按 blockId 跳过。
     */
    async adoptFileNotes(id, body) {
      const project = mustProject(id)
      const fileId = str(body && body.fileId)
      const keys = (Array.isArray(body && body.keys) ? body.keys : []).filter(k => typeof k === 'string')
      if (!fileId) throw new HttpError(400, '缺少 fileId')
      if (!keys.length) throw new HttpError(400, '没有选择任何段落')
      const topics = validTopicIds(project, body && body.topics)
      const result = await adoptFileBlocks(store, project, { fileId, keys, topics })
      return { added: result.added, skipped: result.skipped, ignored: result.ignored }
    },

    /** 再同步第 1 步：对照 Zotero 检查项目里来自 Zotero 的笔记有哪些改动（只读）。 */
    async checkZoteroSync(id) {
      const project = mustProject(id)
      return checkZoteroChanges(store, zotero, project)
    },

    /** 再同步第 2 步：按勾选的笔记更新（服务端重新抓取；手动改过 / Zotero 里已找不到的跳过）。body { noteIds } */
    async applyZoteroSync(id, body) {
      const project = mustProject(id)
      const noteIds = (Array.isArray(body && body.noteIds) ? body.noteIds : []).filter(x => typeof x === 'string')
      if (!noteIds.length) throw new HttpError(400, '没有选择要更新的笔记')
      return applyZoteroChanges(store, zotero, project, { noteIds })
    },

    /**
     * 同页高亮合并（设计稿 §15.12 P1d）：把选中的笔记里所有「同一文献同一页 ≥2 条」的 Zotero 高亮批注合成一条。
     * body { noteIds }；保留最早创建的那条（id 不变），其余备份进回收站；章节材料 / 段落卡引用改指保留的那条。
     */
    async mergeNotes(id, body) {
      const project = mustProject(id)
      const noteIds = (Array.isArray(body && body.noteIds) ? body.noteIds : []).filter(x => typeof x === 'string')
      if (!noteIds.length) throw new HttpError(400, '没有选择要合并的笔记')
      return mergeSamePageNotes(store, trash, project, { noteIds })
    },

    /**
     * 整理视图某列的「AI 相关性排序」（设计稿 §15.12 P1e）：只排序与解释，不改主题与内容。
     * body { column: topicId, provider, model }；结果写进 topicOrder[column] 与 topicRank[column]。
     */
    async rankNotes(id, body) {
      const project = mustProject(id)
      return rankTopicNotes({ ctx, store, project, body: body || {} })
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
