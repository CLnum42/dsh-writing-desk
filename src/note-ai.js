import { HttpError } from './http.js'
import { notePreviewText } from './util.js'
import { flattenOutline } from './outline.js'
import { runAiText } from './ai-run.js'
import { resolveAnnotationsByIds } from './note-annotations.js'
import { summarizeNote } from './note-service.js'
import { projectWritingLanguage } from './shared/writing-language.js'
import { buildNoteLinkPrompt, parseNoteLinkSuggestions, buildKeypointsPrompt, parseNoteKeypoints, buildReadingSummaryPrompt, parseReadingSummary } from './prompts.js'

/** 把 AI 摘要 / 要点写回最新笔记：重读 notes、校验仍存在、保留 baseUpdatedAt 与 model，不动 updatedAt。 */
function persistNoteAiField(store, id, nid, field, value, model) {
  return store.withProject(id, async () => {
    const notes = store.getNotes(id)
    const fresh = notes.find(n => n.id === nid)
    if (!fresh) throw new HttpError(404, '笔记不存在')
    fresh[field] = {
      ...value,
      generatedAt: new Date().toISOString(),
      baseUpdatedAt: fresh.updatedAt || '',
      model,
    }
    store.saveNotes(id, notes)
    return fresh
  })
}

/**
 * 按需生成一条笔记的「AI 摘要」（卡片小标题）：不自动批量调用，由用户手动触发；
 * 只写 note.aiSummary，不改正文，也不动 updatedAt（排序 / 修改时间保持原样）。
 */
export async function runNoteSummary({ store, ctx, project, id, nid, body, getAppAiPrefs }) {
  const note = store.getNotes(id).find(n => n.id === nid)
  if (!note) throw new HttpError(404, '笔记不存在')
  const plain = notePreviewText(note.content, 4000).replace(/\s+/g, ' ').trim()
  if (!plain) throw new HttpError(400, '这条笔记没有可摘要的文字内容')
  const isEn = projectWritingLanguage(project) === 'en'
  const system = isEn
    ? 'You are an academic writing assistant. Output one short English card title summarizing the note faithfully, keeping key terms and qualifiers, with no quotation marks, Markdown, or explanation.'
    : '你是学术写作助手。只输出一个简短的中文摘要小标题，用来帮助用户在笔记卡片上快速识别这条笔记的内容；必须忠实于原文，保留关键术语和限定条件，不要编造，不要用引号或 Markdown。'
  const prompt = isEn
    ? `Write one English card title for this academic note: 6–14 words, directly naming its main topic or claim, not starting with "This paper" or "This note", output title only.\n\nNote content:\n${plain}`
    : `请为下面这条学术笔记生成一个卡片小标题：12–24 个汉字，直接点出这条笔记的核心内容或论点；不要以“本文”“这条笔记”开头；只输出标题本身，不要解释。\n\n笔记内容：\n${plain}`
  const raw = await runAiText({ ctx, project, system, prompt, body, getAppAiPrefs })
  let summary = String(raw || '')
    .replace(/```[a-zA-Z]*\n?/g, '').replace(/```/g, '')
    .replace(/^[\s"'“”‘’「」]+|[\s"'“”‘’「」]+$/g, '')
    .replace(/\s+/g, ' ').trim()
  if (summary.length > 48) summary = summary.slice(0, 48).replace(/[，、；：,;:。.!！?？\s]+$/, '')
  if (!summary) throw new HttpError(502, '模型没有返回可用的摘要，请重试')
  const fresh = await persistNoteAiField(store, id, nid, 'aiSummary', { text: summary }, String((body && body.model) || ''))
  return { note: summarizeNote(fresh), aiSummary: fresh.aiSummary }
}

/** 笔记 → 候选章节挂接建议（只读，不写任何关联）：客户端确认后走大纲保存，应用前留快照。 */
export async function runNoteLinkSuggestions({ store, ctx, project, id, nid, body, getAppAiPrefs }) {
  const notes = store.getNotes(id)
  const note = notes.find(n => n.id === nid)
  if (!note) throw new HttpError(404, '笔记不存在')
  const plain = notePreviewText(note.content, 8000).trim()
  if (!plain) throw new HttpError(400, '这条笔记还没有内容，无法判断适合挂到哪一章')
  const chapters = store.getOutline(id)
  const flat = flattenOutline(chapters)
  if (!flat.length) throw new HttpError(400, '项目还没有章节提纲：先到「提纲」里建立章节')
  const currentChapterIds = flat.filter(x => (x.node.noteIds || []).includes(nid)).map(x => x.node.id)
  const built = buildNoteLinkPrompt({ project, chapters, note, currentChapterIds })
  const raw = await runAiText({ ctx, project, system: built.system, prompt: built.prompt, body, getAppAiPrefs })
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
}

/**
 * 笔记「AI 要点」（3–5 条）：只读正文生成，只写 note.aiKeypoints，不改正文、不动 updatedAt。
 */
export async function runNoteKeypoints({ store, ctx, project, id, nid, body, getAppAiPrefs }) {
  const note = store.getNotes(id).find(n => n.id === nid)
  if (!note) throw new HttpError(404, '笔记不存在')
  const plain = notePreviewText(note.content, 6000).replace(/\s+/g, ' ').trim()
  if (!plain) throw new HttpError(400, '这条笔记没有可提炼要点的文字内容')
  const built = buildKeypointsPrompt({ project, note })
  const raw = await runAiText({ ctx, project, system: built.system, prompt: built.prompt, body, getAppAiPrefs })
  const items = parseNoteKeypoints(raw)
  const fresh = await persistNoteAiField(store, id, nid, 'aiKeypoints', { items }, String((body && body.model) || ''))
  return { note: summarizeNote(fresh), aiKeypoints: fresh.aiKeypoints }
}

/**
 * 批注多选「合并为阅读小结」：只读生成预览（title + Markdown content），不写任何数据；
 * 客户端确认后走 POST /notes 新建一条笔记，原批注不变。
 */
export async function runReadingSummary({ store, ctx, project, id, body, getAppAiPrefs }) {
  const ids = [...new Set((Array.isArray(body && body.annotationIds) ? body.annotationIds : []).filter(x => typeof x === 'string' && x))]
  if (ids.length < 2) throw new HttpError(400, '至少选择 2 条批注才能合并为阅读小结')
  if (ids.length > 20) throw new HttpError(400, '一次最多合并 20 条批注')
  // 批注笔记化后批注不再各自是一条笔记：按 annotationId 从各文献批注笔记（兼容旧逐条笔记）里解析条目
  const notes = store.getNotes(id)
  const selected = resolveAnnotationsByIds(notes, ids)
  if (selected.length < 2) throw new HttpError(400, '所选批注不存在或不足 2 条')
  const refs = store.getEffectiveRefs(id)
  const refByKey = new Map(refs.map(r => [r.key, r]))
  const workOf = key => {
    const r = key ? refByKey.get(key) : null
    return (r && (r.shortTitle || r.title)) || (key ? `条目 ${key}` : '未知文献')
  }
  const ANNO_TYPE = { highlight: '高亮', underline: '下划线', note: '批注', text: '文本', image: '图片', ink: '手写' }
  let budget = 12000
  const annotations = []
  for (const a of selected) {
    const quote = notePreviewText(a.quote, 900).replace(/\s+/g, ' ').trim()
    if (!quote) continue
    const clipped = quote.length > Math.max(160, Math.min(900, budget)) ? quote.slice(0, Math.max(160, Math.min(900, budget))) + '…' : quote
    budget -= clipped.length
    annotations.push({
      id: a.annotationId,
      quote: clipped,
      work: workOf(a.itemKey),
      page: Number(a.page) > 0 ? Number(a.page) : 0,
      typeLabel: ANNO_TYPE[String(a.type || 'highlight').toLowerCase()] || '批注',
    })
    if (budget <= 0) break
  }
  if (!annotations.length) throw new HttpError(400, '所选批注没有可用的文字内容')
  const built = buildReadingSummaryPrompt({ project, annotations })
  const raw = await runAiText({ ctx, project, system: built.system, prompt: built.prompt, body, getAppAiPrefs })
  const parsed = parseReadingSummary(raw)
  const isEn = projectWritingLanguage(project) === 'en'
  const title = isEn
    ? (/^reading summary\b/i.test(parsed.title) ? parsed.title : `Reading summary: ${parsed.title || annotations[0].work}`)
    : (parsed.title && parsed.title.startsWith('阅读小结') ? parsed.title : `阅读小结｜${parsed.title || annotations[0].work}`)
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
}