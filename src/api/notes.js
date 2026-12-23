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
  rebaseNoteToLocal,
  resolveZoteroConflict as resolveZoteroConflictByAction,
  publishNoteToZotero,
  detachZoteroNote as detachZoteroSource,
  looksTruncated,
} from '../zotero-sync.js'
import { pruneNoteRank, sanitizeNoteOrder } from '../note-order.js'
import { flattenOutline } from '../outline.js'
import { prepareLocalNote, runOpenCommand, zoteroRefUrl } from '../open.js'
import { loadZoteroNoteMedia, locateZoteroImage, statZoteroImage, streamZoteroImage } from '../zotero-media.js'
import { mergeSamePageNotes } from '../note-merge.js'
import { rankChapterNotes } from '../note-rank.js'
import { RICH_DOC_VERSION, normalizeRichDoc, richDocToMarkdown, richDocFingerprint } from '../shared/rich-text.js'
import { streamText } from '../llm.js'
import { applyAiPrefs, buildNoteLinkPrompt, parseNoteLinkSuggestions, buildKeypointsPrompt, parseNoteKeypoints, buildClassifyPrompt, parseClassifySuggestions, buildReadingSummaryPrompt, parseReadingSummary } from '../prompts.js'

const PREVIEW_LEN = 120

function notePreview(content) {
  return notePreviewText(content, PREVIEW_LEN)
}

/** List payload without the full body: keeps big note libraries (100+ notes) cheap to load. */
function summarizeNote(note) {
  const content = String(note.content || '')
  const { content: _dropped, doc: _droppedDoc, ...rest } = note
  return {
    ...rest,
    preview: notePreview(content),
    contentLength: content.length,
    truncated: note.truncated === true || looksTruncated(content),
  }
}

/** 校验并规范化客户端提交的富文本文档；不合法时退回由 content 派生的基础文档。 */
function richDocFromPayload(raw, fallbackContent) {
  try {
    const doc = normalizeRichDoc(raw)
    return doc
  } catch {
    return normalizeRichDoc(String(fallbackContent || ''))
  }
}

export function createNoteHandlers(shared) {
  const { ctx, store, trash, zotero, history, mustProject, mustWritableProject, getAppAiPrefs } = shared
  return {
    /* ── notes ── */
    async listNotes(id, query) {
      mustProject(id)
      const notes = store.getNotes(id)
      const raw = query && (typeof query.get === 'function' ? query.get('summary') : query.summary)
      const rawQ = query && (typeof query.get === 'function' ? query.get('q') : query.q)
      const q = String(rawQ || '').trim().toLowerCase()
      // 列表摘要只带 120 字预览，长笔记里靠后的词在前端匹配不到：带 q 时在服务端按全文（标题 / 正文纯文本 / 标签）筛选
      const filtered = q
        ? notes.filter(n => `${n.title || ''} ${(n.tags || []).join(' ')} ${notePreviewText(n.content, Infinity)}`.toLowerCase().includes(q))
        : notes
      return { notes: raw === '1' ? filtered.map(summarizeNote) : filtered, ...(q ? { q } : {}) }
    },

    async getNote(id, nid) {
      mustProject(id)
      const note = store.getNotes(id).find(n => n.id === nid)
      if (!note) throw new HttpError(404, '笔记不存在')
      return { note }
    },

    /**
     * 按需生成一条笔记的「AI 摘要」（卡片小标题）：不自动批量调用，由用户手动触发；
     * 只写 note.aiSummary，不改正文，也不动 updatedAt（排序 / 修改时间保持原样）。
     * body { provider, model }。
     */
    async summarizeNoteAi(id, nid, body) {
      const project = mustWritableProject(id)
      const note = store.getNotes(id).find(n => n.id === nid)
      if (!note) throw new HttpError(404, '笔记不存在')
      const plain = notePreviewText(note.content, 4000).replace(/\s+/g, ' ').trim()
      if (!plain) throw new HttpError(400, '这条笔记没有可摘要的文字内容')
      const system = '你是学术写作助手。只输出一个简短的中文摘要小标题，用来帮助用户在笔记卡片上快速识别这条笔记的内容；必须忠实于原文，保留关键术语和限定条件，不要编造，不要用引号或 Markdown。'
      const prompt = `请为下面这条学术笔记生成一个卡片小标题：12–24 个汉字，直接点出这条笔记的核心内容或论点；不要以“本文”“这条笔记”开头；只输出标题本身，不要解释。\n\n笔记内容：\n${plain}`
      const raw = await streamText(ctx, { provider: body && body.provider, model: body && body.model, system: applyAiPrefs(system, project, getAppAiPrefs()), prompt })
      let summary = String(raw || '')
        .replace(/```[a-zA-Z]*\n?/g, '').replace(/```/g, '')
        .replace(/^[\s"'“”‘’「」]+|[\s"'“”‘’「」]+$/g, '')
        .replace(/\s+/g, ' ').trim()
      if (summary.length > 48) summary = summary.slice(0, 48).replace(/[，、；：,;:。.!！?？\s]+$/, '')
      if (!summary) throw new HttpError(502, '模型没有返回可用的摘要，请重试')
      return store.withProject(id, async () => {
        const notes = store.getNotes(id)
        const fresh = notes.find(n => n.id === nid)
        if (!fresh) throw new HttpError(404, '笔记不存在')
        fresh.aiSummary = {
          text: summary,
          generatedAt: new Date().toISOString(),
          baseUpdatedAt: fresh.updatedAt || '',
          model: String((body && body.model) || ''),
        }
        store.saveNotes(id, notes)
        return { note: summarizeNote(fresh), aiSummary: fresh.aiSummary }
      })
    },

    /** 笔记 → 候选章节挂接建议（只读，不写任何关联）：客户端确认后走大纲保存，应用前留快照。 */
    async suggestNoteLinks(id, nid, body) {
      const project = mustProject(id)
      const notes = store.getNotes(id)
      const note = notes.find(n => n.id === nid)
      if (!note) throw new HttpError(404, '笔记不存在')
      const plain = notePreviewText(note.content, 8000).trim()
      if (!plain) throw new HttpError(400, '这条笔记还没有内容，无法判断适合挂到哪一章')
      const chapters = store.getOutline(id)
      const flat = flattenOutline(chapters)
      if (!flat.length) throw new HttpError(400, '项目还没有章节大纲：先到「大纲」里建立章节')
      const currentChapterIds = flat.filter(x => (x.node.noteIds || []).includes(nid)).map(x => x.node.id)
      const built = buildNoteLinkPrompt({ project, chapters, note, currentChapterIds })
      const raw = await streamText(ctx, {
        provider: body && body.provider,
        model: body && body.model,
        system: applyAiPrefs(built.system, project, getAppAiPrefs()),
        prompt: built.prompt,
      })
      const suggestions = parseNoteLinkSuggestions(raw, { chapters, alreadyLinkedIds: currentChapterIds })
      return {
        noteId: nid,
        noteTitle: note.title || '未命名笔记',
        currentChapterIds,
        suggestions,
        checkedAt: new Date().toISOString(),
        model: String((body && body.model) || ''),
        context: {
          chapters: flat.length,
          noteChars: plain.length,
          promptChars: built.prompt.length,
        },
      }
    },

    /**
     * 笔记「AI 要点」（3–5 条）：只读正文生成，只写 note.aiKeypoints，不改正文、不动 updatedAt。
     * body { provider, model }。
     */
    async noteKeypoints(id, nid, body) {
      const project = mustWritableProject(id)
      const note = store.getNotes(id).find(n => n.id === nid)
      if (!note) throw new HttpError(404, '笔记不存在')
      const plain = notePreviewText(note.content, 6000).replace(/\s+/g, ' ').trim()
      if (!plain) throw new HttpError(400, '这条笔记没有可提炼要点的文字内容')
      const built = buildKeypointsPrompt({ project, note })
      const raw = await streamText(ctx, {
        provider: body && body.provider,
        model: body && body.model,
        system: applyAiPrefs(built.system, project, getAppAiPrefs()),
        prompt: built.prompt,
      })
      const items = parseNoteKeypoints(raw)
      return store.withProject(id, async () => {
        const notes = store.getNotes(id)
        const fresh = notes.find(n => n.id === nid)
        if (!fresh) throw new HttpError(404, '笔记不存在')
        fresh.aiKeypoints = {
          items,
          generatedAt: new Date().toISOString(),
          baseUpdatedAt: fresh.updatedAt || '',
          model: String((body && body.model) || ''),
        }
        store.saveNotes(id, notes)
        return { note: summarizeNote(fresh), aiKeypoints: fresh.aiKeypoints }
      })
    },

    /**
     * 未挂章节笔记批量「✦ 建议归类」（只读候选，不写任何关联）。
     * 只考虑非批注、正文非空、当前不在任何章节 noteIds 里的笔记；服务端固定上限 40 条并返回 truncated。
     * body { provider, model, noteIds? }。
     */
    async suggestNotesClassify(id, body) {
      const project = mustProject(id)
      const chapters = store.getOutline(id)
      const flat = flattenOutline(chapters)
      if (!flat.length) throw new HttpError(400, '项目还没有章节大纲：先到「大纲」里建立章节')
      const linked = new Set()
      for (const x of flat) for (const nid of (x.node.noteIds || [])) linked.add(nid)
      const notes = store.getNotes(id)
      const unlinked = notes.filter(n => n && n.kind !== 'zotero-annotation' && !linked.has(n.id) && notePreviewText(n.content, 420).trim())
      const wanted = Array.isArray(body && body.noteIds) ? new Set(body.noteIds.filter(x => typeof x === 'string')) : null
      const pool = wanted ? unlinked.filter(n => wanted.has(n.id)) : unlinked
      if (!pool.length) throw new HttpError(400, '当前没有未挂章节且内容非空的笔记可以归类')
      const MAX = 40
      const selected = pool.slice(0, MAX)
      const truncated = pool.length > MAX
      const built = buildClassifyPrompt({ project, chapters, notes: selected })
      const raw = await streamText(ctx, {
        provider: body && body.provider,
        model: body && body.model,
        system: applyAiPrefs(built.system, project, getAppAiPrefs()),
        prompt: built.prompt,
      })
      const parsed = parseClassifySuggestions(raw, { chapters, notes: selected })
      const noteById = new Map(selected.map(n => [n.id, n]))
      const order = new Map(flattenOutline(chapters).map((x, i) => [x.node.id, i]))
      const entries = []
      const walk = list => { for (const n of list || []) { entries.push({ node: n, depth: 0 }); walk(n.children) } }
      walk(chapters)
      const groups = new Map()
      for (const s of parsed) {
        if (!groups.has(s.chapterId)) {
          const hit = entries.find(x => x.node.id === s.chapterId)
          const node = hit ? hit.node : {}
          groups.set(s.chapterId, {
            chapterId: s.chapterId,
            chapterTitle: node.title || '未命名章节',
            path: node.title || '未命名章节',
            notes: [],
          })
        }
        const n = noteById.get(s.noteId)
        if (!n) continue
        groups.get(s.chapterId).notes.push({
          noteId: n.id,
          title: n.title || '未命名笔记',
          preview: notePreviewText(n.content, 140),
          reason: s.reason,
        })
      }
      const suggestions = [...groups.values()].sort((a, b) => (order.get(a.chapterId) || 0) - (order.get(b.chapterId) || 0))
      return {
        suggestions,
        considered: selected.length,
        matched: suggestions.reduce((sum, g) => sum + g.notes.length, 0),
        unlinkedTotal: unlinked.length,
        truncated,
        checkedAt: new Date().toISOString(),
        model: String((body && body.model) || ''),
        context: {
          chapters: flat.length,
          unlinkedTotal: unlinked.length,
          considered: selected.length,
          matched: suggestions.reduce((sum, g) => sum + g.notes.length, 0),
          truncated,
          promptChars: built.prompt.length,
        },
      }
    },

    /**
     * 批注多选「合并为阅读小结」：只读生成预览（title + Markdown content），不写任何数据；
     * 客户端确认后走 POST /notes 新建一条笔记，原批注不变。
     * body { provider, model, annotationIds: string[] }。
     */
    async readingSummary(id, body) {
      const project = mustProject(id)
      const ids = [...new Set((Array.isArray(body && body.annotationIds) ? body.annotationIds : []).filter(x => typeof x === 'string' && x))]
      if (ids.length < 2) throw new HttpError(400, '至少选择 2 条批注才能合并为阅读小结')
      if (ids.length > 20) throw new HttpError(400, '一次最多合并 20 条批注')
      const notes = store.getNotes(id)
      const byId = new Map(notes.map(n => [n.id, n]))
      const selected = ids.map(nid => byId.get(nid)).filter(n => n && n.kind === 'zotero-annotation')
      if (selected.length < 2) throw new HttpError(400, '所选批注不存在或不足 2 条')
      const refs = store.getEffectiveRefs(id)
      const refByKey = new Map(refs.map(r => [r.key, r]))
      const workOf = n => {
        const key = n.source && n.source.itemKey
        const r = key ? refByKey.get(key) : null
        return (r && (r.shortTitle || r.title)) || (key ? `条目 ${key}` : '未知文献')
      }
      const ANNO_TYPE = { highlight: '高亮', underline: '下划线', note: '批注', text: '文本', image: '图片', ink: '手写' }
      let budget = 12000
      const annotations = []
      for (const n of selected) {
        const quote = notePreviewText(n.content, 900).replace(/\s+/g, ' ').trim()
        if (!quote) continue
        const clipped = quote.length > Math.max(160, Math.min(900, budget)) ? quote.slice(0, Math.max(160, Math.min(900, budget))) + '…' : quote
        budget -= clipped.length
        annotations.push({
          id: n.id,
          quote: clipped,
          work: workOf(n),
          page: Number(n.source && n.source.page) > 0 ? Number(n.source.page) : 0,
          typeLabel: ANNO_TYPE[String((n.source && n.source.annotationType) || 'highlight').toLowerCase()] || '批注',
        })
        if (budget <= 0) break
      }
      if (!annotations.length) throw new HttpError(400, '所选批注没有可用的文字内容')
      const built = buildReadingSummaryPrompt({ project, annotations })
      const raw = await streamText(ctx, {
        provider: body && body.provider,
        model: body && body.model,
        system: applyAiPrefs(built.system, project, getAppAiPrefs()),
        prompt: built.prompt,
      })
      const parsed = parseReadingSummary(raw)
      const title = parsed.title && parsed.title.startsWith('阅读小结') ? parsed.title : `阅读小结｜${parsed.title || annotations[0].work}`
      return {
        title: title.slice(0, 60),
        content: parsed.content,
        annotationIds: annotations.map(a => a.id),
        count: annotations.length,
        model: String((body && body.model) || ''),
        generatedAt: new Date().toISOString(),
        context: {
          annotations: annotations.length,
          chars: annotations.reduce((sum, a) => sum + a.quote.length, 0),
          promptChars: built.prompt.length,
        },
      }
    },

    async createNote(id, body) {
      return store.withProject(id, async () => {
        mustWritableProject(id)
        const now = new Date().toISOString()
        const rich = body && body.doc !== undefined && body.doc !== null
        const doc = rich ? richDocFromPayload(body.doc, body.content) : null
        const isAiChat = body && body.kind === 'ai-chat'
        let aiSource = null
        if (isAiChat) {
          const src = body.source && typeof body.source === 'object' ? body.source : {}
          const scopeRaw = src.scope && typeof src.scope === 'object' ? src.scope : {}
          const refsRaw = Array.isArray(src.contextRefs) ? src.contextRefs : []
          aiSource = {
            kind: 'ai-chat',
            threadId: str(src.threadId).slice(0, 80),
            scope: {
              mode: str(scopeRaw.mode).slice(0, 24) || 'chapter',
              ...(str(scopeRaw.chapterId) ? { chapterId: str(scopeRaw.chapterId).slice(0, 80) } : {}),
              ...(str(scopeRaw.noteId) ? { noteId: str(scopeRaw.noteId).slice(0, 80) } : {}),
              ...(str(scopeRaw.range) ? { range: str(scopeRaw.range).slice(0, 24) } : {}),
            },
            contextRefs: refsRaw.slice(0, 24).map(r => ({
              kind: str(r && r.kind).slice(0, 24) || 'note',
              id: str(r && r.id).slice(0, 120) || str(r && r.key).slice(0, 120),
              ...(str(r && r.key) ? { key: str(r.key).slice(0, 200) } : {}),
              ...(str(r && r.label) ? { label: str(r.label).slice(0, 200) } : {}),
            })).filter(r => r.id),
            model: str(src.model).slice(0, 160),
            savedAt: str(src.savedAt).slice(0, 40) || now,
          }
        }
        const note = {
          id: genId('n'),
          title: str(body.title).trim() || '未命名笔记',
          content: rich ? richDocToMarkdown(doc) : str(body.content),
          ...(rich ? { doc, docVersion: RICH_DOC_VERSION } : {}),
          kind: isAiChat ? 'ai-chat' : 'markdown',
          tags: Array.isArray(body.tags) ? body.tags.filter(t => typeof t === 'string') : [],
          source: aiSource,
          ...(typeof body?.fromAnnotationId === 'string' && body.fromAnnotationId.trim() ? { fromAnnotationId: body.fromAnnotationId.trim() } : {}),
          createdAt: now,
          updatedAt: now,
          processedAt: null,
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
        mustWritableProject(id)
        const notes = store.getNotes(id)
        const note = notes.find(n => n.id === nid)
        if (!note) throw new HttpError(404, '笔记不存在')
        // 乐观并发：客户端带上加载时的 updatedAt 作为基线，不一致说明这条笔记已在别处（另一个窗口 / 同步）被改过
        if (typeof body.baseUpdatedAt === 'string' && body.baseUpdatedAt && note.updatedAt && body.baseUpdatedAt !== note.updatedAt) {
          const err = new HttpError(409, '这条笔记已在别处被修改（另一个窗口或同步操作），请刷新后再保存')
          err.code = 'NOTE_CONFLICT'
          err.currentUpdatedAt = note.updatedAt
          throw err
        }
        const nextTitle = typeof body.title === 'string' ? (body.title.trim() || '未命名笔记') : note.title
        const hasDoc = Object.prototype.hasOwnProperty.call(body, 'doc')
        let nextDoc = note.doc
        let nextDocVersion = note.docVersion
        let nextContent = typeof body.content === 'string' ? body.content : note.content
        if (hasDoc && body.doc !== null && body.doc !== undefined) {
          nextDoc = richDocFromPayload(body.doc, nextContent)
          nextDocVersion = RICH_DOC_VERSION
          nextContent = richDocToMarkdown(nextDoc)
        } else if (hasDoc && body.doc === null) {
          nextDoc = undefined
          nextDocVersion = undefined
        }
        const docChanged = hasDoc && richDocFingerprint(nextDoc || { type: 'doc', content: [{ type: 'paragraph' }] }) !== richDocFingerprint(note.doc || { type: 'doc', content: [{ type: 'paragraph' }] })
        const isZotero = note.source && (note.source.kind === 'zotero-annotation' || note.source.kind === 'zotero-note')
        // Manual edits to a Zotero-sourced note must survive a later re-import.
        if (isZotero && (nextTitle !== note.title || nextContent !== note.content || docChanged)) {
          note.edited = true
          note.editedAt = new Date().toISOString()
        }
        const nextTagsPreview = Array.isArray(body.tags) ? body.tags.filter(t => typeof t === 'string') : note.tags
        if (history) {
          try {
            history.captureNote(id, note, {
              reason: 'before-edit',
              nextState: { title: nextTitle, content: nextContent, doc: nextDoc && typeof nextDoc === 'object' ? nextDoc : null, tags: nextTagsPreview },
            })
          } catch { /* 历史留档失败不阻塞笔记保存 */ }
        }
        const titleChanged = typeof body.title === 'string' && nextTitle !== note.title
        if (titleChanged) note.titleEdited = true
        note.title = nextTitle
        note.content = nextContent
        if (nextDoc && typeof nextDoc === 'object') {
          note.doc = nextDoc
          note.docVersion = nextDocVersion || RICH_DOC_VERSION
        } else if (hasDoc && body.doc === null) {
          delete note.doc
          delete note.docVersion
        }
        if (Array.isArray(body.tags)) {
          const nextTags = body.tags.filter(t => typeof t === 'string')
          // Zotero 标签镜像（sourceTags）与写作台标签分离：写作台删掉某个 Zotero 标签时记入 hiddenSourceTags，
          // 后续同步不会把它塞回来；重新加回则从隐藏名单移除。
          if (isZotero && Array.isArray(note.sourceTags)) {
            const hidden = new Set(Array.isArray(note.hiddenSourceTags) ? note.hiddenSourceTags : [])
            for (const t of note.sourceTags) {
              if (!nextTags.includes(t)) hidden.add(t)
              else hidden.delete(t)
            }
            if (hidden.size) note.hiddenSourceTags = [...hidden]
            else delete note.hiddenSourceTags
          }
          note.tags = nextTags
        }
        // 整理状态：processedAt 为 ISO 时间表示已整理，null 表示仍在收件箱；仅当请求显式带上该字段才改。
        if (Object.prototype.hasOwnProperty.call(body, 'processedAt')) {
          const v = body.processedAt
          note.processedAt = typeof v === 'string' && v.trim() ? v.trim() : null
        } else if (!Object.prototype.hasOwnProperty.call(note, 'processedAt')) {
          note.processedAt = null
        }
        // 主题层已并入大纲：body.topics 不再读写（盘上的旧 note.topics 原样保留，无害）
        note.updatedAt = new Date().toISOString()
        store.saveNotes(id, notes)
        store.touchProject(id)
        return { note }
      })
    },

    async deleteNote(id, nid) {
      return store.withProject(id, async () => {
        mustWritableProject(id)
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
        const chapterIds = flattenOutline(chapters).map(x => x.node.id)
        const noteIds = next.map(n => n.id)
        if (project.noteRank) project.noteRank = pruneNoteRank(project.noteRank, { chapterIds, noteIds })
        if (project.noteOrder) project.noteOrder = sanitizeNoteOrder(project.noteOrder, { chapterIds, noteIds })
        project.updatedAt = new Date().toISOString()
        store.saveProject(project)
        return { ok: true, chapters, revision: project.outlineRevision || 0 }
      })
    },

    /** 导入 Zotero 批注/笔记。body.stream=true 时走 SSE：逐条文献汇报进度，客户端断开即停止抓取（已抓到的仍会入库）。 */
    async importZoteroNotes(req, res, id, body) {
      const project = mustWritableProject(id)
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
     * 采纳勾选的候选：body { keys: string[] }。
     * 服务端按 key 重新抓取，不信任客户端传来的正文；已在项目里的候选一律跳过。
     */
    async adoptZoteroNotes(id, body) {
      const project = mustWritableProject(id)
      const keys = (Array.isArray(body && body.keys) ? body.keys : []).filter(k => typeof k === 'string')
      if (!keys.length) throw new HttpError(400, '没有选择任何批注')
      const result = await adoptZoteroDrafts(store, zotero, project, { keys })
      return { added: result.added, skipped: result.skipped, ignored: result.ignored }
    },

    /**
     * 图片文件 → 图片笔记：把已上传的图片资料变成一条笔记（正文用图片本身，标题默认取文件名）。
     * body: { fileId }
     */
    async createImageNote(id, body) {
      return store.withProject(id, async () => {
        mustWritableProject(id)
        const fid = str(body && body.fileId)
        if (!fid) throw new HttpError(400, '缺少 fileId')
        const file = store.getFiles(id).find(f => f.id === fid)
        if (!file) throw new HttpError(404, '文件不存在')
        if (file.kind !== 'image') throw new HttpError(400, '只能把图片文件导入为图片笔记')
        const now = new Date().toISOString()
        const baseName = String(file.name || '图片').replace(/\.[^.]+$/, '').trim() || '图片'
        const note = {
          id: genId('n'),
          title: baseName,
          content: '',
          kind: 'image-note',
          tags: [],
          source: { kind: 'image-file', fileId: file.id, fileName: file.name },
          createdAt: now,
          updatedAt: now,
          processedAt: null,
        }
        const notes = store.getNotes(id)
        notes.push(note)
        store.saveNotes(id, notes)
        store.touchProject(id)
        return { note }
      })
    },

    /**
     * 本机 Word / Markdown / 纯文本 / 有文字层的 PDF → 一条完整的独立 Markdown 笔记（不切块、不挑选）。
     * DOCX 与 PDF 的文字提取在上传时已完成（parseDocx → Markdown / extractPdfText），这里直接取提取后的全文。
     */
    async createFileNote(id, body) {
      return store.withProject(id, async () => {
        mustWritableProject(id)
        const fid = str(body && body.fileId)
        if (!fid) throw new HttpError(400, '缺少 fileId')
        const file = store.getFiles(id).find(f => f.id === fid)
        if (!file) throw new HttpError(404, '文件不存在')
        if (!['docx', 'markdown', 'txt', 'pdf'].includes(file.kind)) throw new HttpError(400, '只能把 Word / Markdown / 文本 / PDF 文件导入为笔记')
        const content = String(store.getFileText(id, fid) || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim()
        if (file.kind === 'pdf' && !content) throw new HttpError(400, '无法直接提取文字（可能是扫描版 PDF），请粘贴摘录')
        const now = new Date().toISOString()
        const baseName = String(file.name || '').replace(/\.[^.]+$/, '').trim() || '未命名笔记'
        const note = {
          id: genId('n'),
          title: baseName,
          content,
          kind: 'markdown',
          tags: [],
          source: { kind: 'local-file', fileId: file.id, fileName: file.name, fileKind: file.kind },
          createdAt: now,
          updatedAt: now,
          processedAt: null,
        }
        const notes = store.getNotes(id)
        notes.push(note)
        store.saveNotes(id, notes)
        store.touchProject(id)
        return { note }
      })
    },

    /** 再同步第 1 步：对照 Zotero 检查项目里来自 Zotero 的笔记有哪些改动（只读）。 */
    async checkZoteroSync(id) {
      const project = mustProject(id)
      return checkZoteroChanges(store, zotero, project)
    },

    /** 再同步第 2 步：按勾选的笔记更新（服务端重新抓取；手动改过 / Zotero 里已找不到的跳过）。body { noteIds } */
    async applyZoteroSync(id, body) {
      const project = mustWritableProject(id)
      const noteIds = (Array.isArray(body && body.noteIds) ? body.noteIds : []).filter(x => typeof x === 'string')
      if (!noteIds.length) throw new HttpError(400, '没有选择要更新的笔记')
      return applyZoteroChanges(store, zotero, project, { noteIds })
    },

    /** 「取消手动修改标记」：把 Zotero 来源笔记的同步基线重置为当前本地内容，之后可在同步面板里选择更新为 Zotero 版本。 */
    async clearZoteroEdited(id, nid) {
      mustWritableProject(id)
      const r = await rebaseNoteToLocal(store, id, nid)
      if (!r) throw new HttpError(404, '笔记不存在')
      return { note: r.note, changed: r.changed }
    },

    /** P2 发布为 Zotero 子笔记（显式单向出口）：create / update 先查后写，内容未变不重复写。 */
    async publishNoteToZotero(id, nid) {
      const project = mustWritableProject(id)
      const r = await publishNoteToZotero(store, zotero, project, nid)
      if (r.reason === 'not-found') throw new HttpError(404, '笔记不存在')
      if (r.reason === 'not-publishable') throw new HttpError(409, '只有来自 Zotero 的笔记才能发布为 Zotero 子笔记；独立笔记不回写')
      if (r.reason === 'unsupported') throw new HttpError(503, '当前 Zotero 连接不支持写入笔记')
      return r
    },

    /** P1 冲突三选：take-remote（采用 Zotero）/ keep-local（保留我的）/ fork-both（并存两条）。 */
    async resolveZoteroConflict(id, nid, action) {
      const project = mustWritableProject(id)
      if (!['take-remote', 'keep-local', 'fork-both'].includes(action)) throw new HttpError(400, '不支持的冲突处置方式')
      const r = await resolveZoteroConflictByAction(store, zotero, project, nid, action)
      if (r.reason === 'not-found') throw new HttpError(404, '笔记不存在')
      if (r.reason === 'not-zotero') throw new HttpError(409, '这条笔记不是来自 Zotero，无需同步')
      if (r.reason === 'source-gone') throw new HttpError(409, 'Zotero 里已找不到这条笔记的来源，可在同步面板里把它转为独立笔记')
      if (r.reason === 'item-gone') throw new HttpError(409, '这条笔记所属的文献已不在项目文献池里')
      return r
    },

    /** 「转为独立笔记」：解除与 Zotero 来源的同步关系，正文 / 标题 / 标签 / 章节关联保留，来源记入 originalSource。 */
    async detachZoteroNote(id, nid) {
      mustWritableProject(id)
      const r = await detachZoteroSource(store, id, nid)
      if (!r) throw new HttpError(404, '笔记不存在')
      return { note: r.note, changed: r.changed }
    },

    /**
     * 同页高亮合并（设计稿 §15.12 P1d）：把选中的笔记里所有「同一文献同一页 ≥2 条」的 Zotero 高亮批注合成一条。
     * body { noteIds }；保留最早创建的那条（id 不变），其余备份进回收站；章节材料 / 段落卡引用改指保留的那条。
     */
    async mergeNotes(id, body) {
      const project = mustWritableProject(id)
      const noteIds = (Array.isArray(body && body.noteIds) ? body.noteIds : []).filter(x => typeof x === 'string')
      if (!noteIds.length) throw new HttpError(400, '没有选择要合并的笔记')
      return mergeSamePageNotes(store, trash, project, { noteIds })
    },

    /**
     * 整理视图某列（章节）的「AI 相关性排序」：只排序与解释，不改章节关联与内容。
     * body { chapterId, provider, model }；结果写进 noteOrder[chapterId] 与 noteRank[chapterId]。
     */
    async rankNotes(id, body) {
      const project = mustWritableProject(id)
      return rankChapterNotes({ ctx, store, project, body: body || {} })
    },

    /* ── Zotero 内嵌截图与回链（P8）：右栏按需取；图从本机 Zotero 数据目录流式返回 ── */
    async noteZoteroMedia(id, nid) {
      const project = mustProject(id)
      const note = store.getNotes(id).find(n => n.id === nid)
      if (!note) throw new HttpError(404, '笔记不存在')
      const s = note.source || {}
      if (!s.annotationId || (s.kind !== 'zotero-note' && s.kind !== 'zotero-annotation' && s.kind !== 'zotero')) {
        return { images: [], citations: [], referred: [] }
      }
      const libraryID = project.zotero && project.zotero.libraryID
      const parsed = await loadZoteroNoteMedia(zotero, { annotationId: s.annotationId, libraryID })
      const images = (parsed.images || []).map((im, i) => ({
        index: i,
        page: im.page || '',
        color: im.color || '',
        key: im.annotationKey || '',
        att: im.attachmentKey || '',
        pdfKey: im.pdfKey || '',
        url: im.url || '',
        w: im.w || '',
        h: im.h || '',
        exists: !!locateZoteroImage(im.annotationKey, im.attachmentKey),
      }))
      // citations：Zotero 笔记里行内引文的原文与 Zotero 定位链接（笔记右栏把正文里的同文引文变成回链）
      const citations = (parsed.citations || []).map(c => ({
        text: c.text || '',
        url: c.url || '',
        page: c.page || '',
        annotationKey: c.annotationKey || '',
        itemKey: c.itemKey || '',
      })).filter(c => c.text && c.url)
      return { images, citations, referred: parsed.referred || [], ...(parsed.offline ? { offline: true } : {}) }
    },

    async zoteroImage(req, res, id) {
      mustProject(id)
      let key = ''
      let att = ''
      try {
        const u = new URL(req.url || '/', 'http://local')
        key = u.searchParams.get('key') || ''
        att = u.searchParams.get('att') || ''
      } catch { /* ignore */ }
      const hit = locateZoteroImage(key, att)
      if (!hit) {
        res.writeHead(404, { 'content-type': 'application/json; charset=utf-8' })
        res.end(JSON.stringify({ error: '截图未找到' }))
        return undefined
      }
      const stat = statZoteroImage(hit)
      if (!stat) {
        res.writeHead(404, { 'content-type': 'application/json; charset=utf-8' })
        res.end(JSON.stringify({ error: '截图未找到' }))
        return undefined
      }
      const etag = `"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`
      const baseHeaders = {
        'content-type': hit.mime,
        'content-length': stat.size,
        'x-content-type-options': 'nosniff',
        'cache-control': 'private, max-age=86400',
        etag,
        'last-modified': stat.mtime.toUTCString(),
      }
      // 浏览器缓存二次校验：同一张截图重开详情零下载（304）
      if (req && req.headers && req.headers['if-none-match'] === etag) {
        res.writeHead(304, { 'cache-control': baseHeaders['cache-control'], etag, 'last-modified': baseHeaders['last-modified'] })
        res.end()
        return undefined
      }
      res.writeHead(200, baseHeaders)
      streamZoteroImage(hit).pipe(res)
      return undefined
    },

    /**
     * 批次 11：Zotero 截图按需固化到项目文件库。
     * 展示仍走 /zotero-image 实时路由（不批量复制）；只有用户把截图 / 带截图的笔记插入正文时，
     * 才把本机 Zotero 数据目录里的原图复制成项目自己的图片文件（kind=image），
     * 供 figure 节点、离线阅读与导出使用。按截图标识（批注 key，退化为附件 key）去重，重复插入复用同一文件。
     */
    async zoteroImageMaterialize(id, body) {
      return store.withProject(id, async () => {
        mustWritableProject(id)
        const key = str(body && body.key).trim()
        const att = str(body && body.att).trim()
        const page = str(body && body.page).trim().slice(0, 40)
        const itemKey = str(body && body.itemKey).trim().slice(0, 64)
        if (!key && !att) throw new HttpError(400, '缺少截图标识')
        if (!/^[A-Za-z0-9]{1,64}$/.test(key) && key) throw new HttpError(400, '截图标识不合法')
        if (!/^[A-Za-z0-9]{1,64}$/.test(att) && att) throw new HttpError(400, '截图标识不合法')
        const sig = key || ('att:' + att)
        const files = store.getFiles(id)
        const onDisk = rec => !!rec && store.fileBlobExists(id, rec.storedName || rec.id)
        const existing = files.find(f => f && f.kind === 'image' && f.zoteroShot && f.zoteroShot.sig === sig)
        if (existing && onDisk(existing)) return { file: existing, reused: true }
        const hit = locateZoteroImage(key, att)
        if (!hit) throw new HttpError(404, '本机 Zotero 数据目录里找不到这张截图；可在 Zotero 中打开确认原图仍在本地')
        const extMatch = String(hit.path || '').toLowerCase().match(/\.[a-z0-9]{1,8}$/)
        const ext = extMatch ? extMatch[0] : '.png'
        const fid = genId('f')
        const storedName = `${fid}${ext}`
        const safeKey = key || att
        const nameBase = `Zotero截图${page ? '-p' + page.replace(/[^\w.-]+/g, '_') : ''}-${safeKey}`
        const copied = store.copyFileBlobFrom(id, storedName, hit.path)
        const record = {
          id: fid,
          name: nameBase + ext,
          relPath: nameBase + ext,
          kind: 'image',
          mime: hit.mime,
          size: copied ? copied.size : 0,
          storedName,
          hasText: false,
          headings: [],
          createdAt: new Date().toISOString(),
          zoteroShot: { sig, key, att, page, itemKey },
        }
        const next = existing ? files.filter(f => f !== existing) : files.slice()
        next.push(record)
        store.saveFiles(id, next)
        store.touchProject(id)
        return { file: record, reused: false }
      })
    },

    async openTarget(id, body) {
      mustProject(id)
      const kind = str(body.kind)
      const targetId = str(body.id || body.key)
      if (kind === 'url') {
        // 只放行 Zotero 自己的 zotero:// 链接（如 "Referred in" 回链 zotero://note/u/<key>/…）
        if (!/^zotero:\/\//i.test(targetId)) throw new HttpError(400, '只允许打开 Zotero 链接')
        await runOpenCommand(targetId)
        return { ok: true, mode: 'zotero', target: targetId }
      }
      if (kind === 'ref') {
        const ref = store.getEffectiveRefs(id).find(r => r.key === targetId)
        if (!ref) throw new HttpError(404, '文献不存在')
        const url = zoteroRefUrl(ref)
        await runOpenCommand(url)
        return { ok: true, mode: 'zotero', target: url }
      }
      if (kind === 'note') {
        const result = await store.withProject(id, async () => prepareLocalNote(store, id, targetId))
        if (result.url) {
          await runOpenCommand(result.url)
          return { ok: true, mode: 'zotero', target: result.url, ...(result.notice ? { notice: result.notice } : {}) }
        }
        await runOpenCommand(result.file)
        const out = { ok: true, mode: 'default-app', path: result.file }
        if (result.importedNote) out.note = result.importedNote
        return out
      }
      if (kind === 'file') {
        const rec = store.getFiles(id).find(f => f.id === targetId)
        if (!rec) throw new HttpError(404, '资料不存在')
        const blobName = rec.storedName || rec.id
        if (!store.fileBlobExists(id, blobName)) throw new HttpError(404, '资料文件已丢失')
        const full = store.fileBlobPath(id, blobName)
        await runOpenCommand(full)
        return { ok: true, mode: 'default-app', path: full }
      }
      throw new HttpError(400, '不支持的打开类型')
    },
  }
}
