import { genId } from './store.js'
import { HttpError } from './http.js'
import { str, notePreviewText } from './util.js'
import { looksTruncated } from './zotero-sync.js'
import { flattenOutline } from './outline.js'
import { runAiText } from './ai-run.js'
import { buildClassifyPrompt, parseClassifySuggestions } from './prompts.js'
import { RICH_DOC_VERSION, normalizeRichDoc, richDocToMarkdown, richDocFingerprint } from './shared/rich-text.js'

const PREVIEW_LEN = 120

function notePreview(content) {
  return notePreviewText(content, PREVIEW_LEN)
}

/** List payload without the full body: keeps big note libraries (100+ notes) cheap to load. */
export function summarizeNote(note) {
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
    return normalizeRichDoc(raw)
  } catch {
    return normalizeRichDoc(String(fallbackContent || ''))
  }
}

/** 未挂章节笔记批量「建议归类」：只读候选，不写任何关联。 */
export async function suggestNoteClassification(store, ctx, project, id, body, getAppAiPrefs) {
  const chapters = store.getOutline(id)
  const flat = flattenOutline(chapters)
  if (!flat.length) throw new HttpError(400, '项目还没有章节大纲：先到「大纲」里建立章节')
  const linked = new Set()
  for (const x of flat) for (const nid of (x.node.noteIds || [])) linked.add(nid)
  const notes = store.getNotes(id)
  const unlinked = notes.filter(n => n && n.kind !== 'zotero-annotation' && n.kind !== 'zotero-annotations' && !linked.has(n.id) && notePreviewText(n.content, 420).trim())
  const wanted = Array.isArray(body && body.noteIds) ? new Set(body.noteIds.filter(x => typeof x === 'string')) : null
  const pool = wanted ? unlinked.filter(n => wanted.has(n.id)) : unlinked
  if (!pool.length) throw new HttpError(400, '当前没有未挂章节且内容非空的笔记可以归类')
  const MAX = 40
  const selected = pool.slice(0, MAX)
  const truncated = pool.length > MAX
  const built = buildClassifyPrompt({ project, chapters, notes: selected })
  const raw = await runAiText({ ctx, project, system: built.system, prompt: built.prompt, body, getAppAiPrefs })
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
}

/** 新建笔记记录（调用方已在 withProject 内并校验可写）。 */
export function createNoteRecord(store, id, body) {
  const clientRequestId = str(body && body.clientRequestId).trim().slice(0, 120)
  if (clientRequestId) {
    const existing = store.getNotes(id).find(n => n && n.clientRequestId === clientRequestId)
    if (existing) return { note: existing, replayed: true }
  }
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
    ...(typeof body?.writingAiRequestId === 'string' && body.writingAiRequestId.trim() ? { writingAiRequestId: body.writingAiRequestId.trim() } : {}),
    ...(clientRequestId ? { clientRequestId } : {}),
    createdAt: now,
    updatedAt: now,
    processedAt: null,
  }
  const notes = store.getNotes(id)
  notes.push(note)
  store.saveNotes(id, notes)
  store.touchProject(id)
  return { note }
}

/** 更新笔记：乐观并发、富文本同步、Zotero 编辑标记与历史留档（调用方已在 withProject 内并校验可写）。 */
export function updateNoteRecord(store, history, id, nid, body) {
  const notes = store.getNotes(id)
  const note = notes.find(n => n.id === nid)
  if (!note) throw new HttpError(404, '笔记不存在')
  if (note.kind === 'zotero-annotations') throw new HttpError(400, '批注笔记由 Zotero 同步维护，不能在写作台里直接修改；想整理某条批注请先把它提炼为独立笔记')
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
}
