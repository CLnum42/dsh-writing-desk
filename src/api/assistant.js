import { HttpError } from '../http.js'
import { openSse } from '../sse.js'
import { streamText } from '../llm.js'
import { applyAiPrefs, briefRef } from '../prompts.js'
import { findChapter, flattenOutline, numberingOf, nodeTitle, scopeNoteIds, effectiveRequirement, countWords, normalizeOutline } from '../outline.js'
import { richDocToPlainText } from '../shared/rich-text.js'
import { extractReviseSuggestions, extractReadRequests, rankNotesForQuery } from '../shared/assistant-format.js'
import { normalizeAiThreads, upsertAiThread, aiThreadScopeKey } from '../ai-threads.js'
import { normalizeAiTasks, AI_TASKS_SCHEMA, AI_TASK_LABELS } from '../ai-tasks.js'
import * as AssistantWorkspace from '../assistant-workspace.js'
import * as AssistantRetrieval from '../assistant-retrieval.js'
import * as AssistantContext from '../assistant-context.js'
import * as ProjectRetrievalIndex from '../retrieval-index.js'
import * as Fulltext from '../fulltext/index.js'
import * as PaperCard from '../paper-card.js'
import * as AssistantWriteback from '../assistant-writeback.js'
import * as AssistantMemory from '../assistant-memory.js'
import * as AssistantP3 from '../assistant-p3.js'
import { createSnapshot } from '../versions.js'
import { searchWeb } from '../assistant-web.js'
import * as Embeddings from '../embeddings.js'

/* 第三批 #3：写作台里的 AI 对话（右栏「AI」页签）。
 * 两个模式：
 *   - chapter：「问这一节」——把当前章节正文 / 规划 / 要求 / 选中文字 / 挂接笔记 / 可引文献按勾选送给模型；
 *              回答里的 ```wd-revise JSON 代码块解析成建议改法（原句 → 改后 + 理由），客户端一键送进修订预览。
 *   - notes：「问我的笔记」——本地按关键词检索笔记与批注（标题 / 标签 / 正文加权），编号后放进提示词，
 *              要求回答用 [1] 标注出处；start 事件带 sources，客户端渲染成可点击的来源。 */

const clipText = (s, max) => {
  const t = String(s || '').trim()
  const n = Math.max(1, Number(max) || 1000)
  return t.length > n ? t.slice(0, n) + `…（后略，共 ${t.length} 字）` : t
}

/** #16 相邻小节：按全书展开顺序取当前章节的上一节 / 下一节（供衔接检查；与客户端 chips 同一口径）。 */
export function adjacentChapterUnits(chapters, chapterId) {
  const flat = flattenOutline(chapters || [])
  const i = flat.findIndex(x => x.node && x.node.id === chapterId)
  if (i < 0) return { prev: null, next: null }
  const nums = numberingOf(chapters || [])
  const pick = x => {
    if (!x || !x.node) return null
    const n = x.node
    const num = nums.get(n.id)
    return {
      id: n.id,
      title: nodeTitle(n, x.depth || 0) || '未命名章节',
      number: num ? num.number : '',
      depth: x.depth || 0,
      draft: String(n.draft || '').trim(),
    }
  }
  return { prev: i > 0 ? pick(flat[i - 1]) : null, next: i < flat.length - 1 ? pick(flat[i + 1]) : null }
}

const NOTE_KIND_LABEL = { 'zotero-annotation': 'Zotero 批注', 'zotero-note': 'Zotero 笔记', 'file-block': '文件段落', 'ai-chat': 'AI 对话' }
const noteKindLabel = kind => NOTE_KIND_LABEL[kind] || '笔记'

const CHAPTER_SYSTEM = `你是写作台里的写作助手，正陪着作者写「当前这一节」。回答用中文，具体、直接、可执行：先给判断，再给理由或改法；不写空泛的鼓励和套话。
只依据下面提供的材料回答；材料里没有的事实、文献、引文就直说没有，不要编造。
如果需要引用参考文献，只能引用「可引文献」里列出的文献，沿用 [[cite:文献键]] 的写法。
当你的回答里有可以直接替换当前正文的改法时，在回答末尾附一个代码块（语言标记写成 wd-revise），内容是 JSON 数组，每一项形如 {"original":"原文逐字片段","revised":"改写后的文字","reason":"一句理由"}：
- original 必须逐字出现在上面给出的当前章节正文（或作者选中的文字）里，尽量取一两句完整片段，不要省略或改写其中的标点与引用标记；
- 一次最多 3 条，只给最有把握的；没有把握就不要输出这个代码块；
- 代码块之前先用自然语言解释你的判断与理由。`

const NOTES_SYSTEM = `你在帮作者回顾他的项目笔记与批注。只依据下面编号的笔记资料回答，不要编造资料里没有的内容；资料不够就直说「笔记里没有提到」。
回答用中文，先给结论，再分点展开。凡是来自某条笔记的观点、措辞或页码，在句末用 [1] 这样的编号注明出处（编号必须是下面出现过的）；可以综合多条，但不要虚构编号。`

/** 组装「问这一节」提示词（导出的纯函数便于单测）。 */
export function buildChapterAssistantPrompt({ project, chapters, chapterId, notes, refs, include, selectedText, question, history }) {
  const hit = findChapter(chapters, chapterId)
  const node = hit ? hit.node : null
  const inc = include || {}
  const flat = flattenOutline(chapters || [])
  const entry = flat.find(x => x.node.id === chapterId) || null
  const nums = numberingOf(chapters || [])
  const num = nums.get(chapterId)
  const title = nodeTitle(node || {}, entry ? entry.depth : (num ? num.depth : 0)) || '未命名章节'
  const pathText = entry && Array.isArray(entry.path) && entry.path.length ? entry.path.filter(Boolean).join(' › ') : title
  const parts = []
  parts.push(`【项目】${project && (project.title || project.name) ? (project.title || project.name) : '未命名项目'}`)
  parts.push(`【当前章节】${num ? num.number + ' ' : ''}${title}\n路径：${pathText}`)
  if (node) {
    const eff = effectiveRequirement(chapters || [], chapterId)
    if (eff && String(eff.requirement || '').trim()) parts.push(`【写作要求】\n${clipText(eff.requirement, 1500)}`)
    if (String(node.gist || '').trim()) parts.push(`【本节要点】\n${clipText(node.gist, 800)}`)
  }
  if (inc.selection !== false && String(selectedText || '').trim()) {
    parts.push(`【作者当前选中的文字】\n${clipText(selectedText, 2500)}`)
  }
  if (inc.plan !== false && node) {
    const scopeNodes = (flat.length ? flat : []).map(x => x.node)
    const idx = scopeNodes.findIndex(n => n.id === chapterId)
    let scope = []
    if (idx >= 0) {
      const base = entry ? entry.depth : 0
      for (let i = idx; i < scopeNodes.length; i++) {
        if (i > idx && flat[i].depth <= base) break
        scope.push(scopeNodes[i])
      }
    } else scope = [node]
    const planChunks = []
    for (const n of scope) {
      let txt = ''
      if (n.planDoc && typeof n.planDoc === 'object') { try { txt = richDocToPlainText(n.planDoc) } catch { txt = '' } }
      if (!txt && String(n.plan || '').trim()) txt = String(n.plan)
      if (String(txt).trim()) planChunks.push(`— ${n.id === chapterId ? '本节' : (n.title || '下级')}规划 —\n${clipText(txt, 1800)}`)
    }
    if (planChunks.length) parts.push(`【规划】\n${clipText(planChunks.join('\n'), 3500)}`)
  }
  if (inc.draft !== false && node) {
    const draft = String(node.draft || '').trim()
    if (draft) parts.push(`【当前章节正文】\n${clipText(draft, 8000)}`)
    else parts.push('【当前章节正文】\n（这一节还没有写正文。）')
  }
  // #16 相邻小节（上一节 / 下一节正文）：只有显式勾选 adjacent 才发送，便于检查衔接与过渡
  if (inc.adjacent === true && node) {
    const adj = adjacentChapterUnits(chapters || [], chapterId)
    const blocks = []
    const unit = (label, u) => {
      if (!u) return ''
      const head = `${label}：${u.number ? u.number + ' ' : ''}${u.title}`
      return `— ${head} —\n${u.draft ? clipText(u.draft, 1500) : '（还没有写正文。）'}`
    }
    if (adj.prev) blocks.push(unit('上一节', adj.prev))
    if (adj.next) blocks.push(unit('下一节', adj.next))
    if (blocks.length) parts.push(`【相邻小节（供衔接参考）】\n${clipText(blocks.join('\n\n'), 3500)}`)
  }
  if (inc.notes !== false && Array.isArray(notes)) {
    const noteIds = scopeNoteIds(chapters || [], chapterId, 'down')
    const byId = new Map((notes || []).map(n => [n.id, n]))
    const scoped = noteIds.map(id => byId.get(id)).filter(Boolean).slice(0, 8)
    if (scoped.length) {
      const lines = scoped.map((n, i) => `[笔记${i + 1}] ${n.title || '未命名笔记'}（${noteKindLabel(n.kind)}）\n${clipText(n.content, 600)}`)
      parts.push(`【本节挂接的笔记】\n${clipText(lines.join('\n\n'), 4500)}`)
    }
  }
  if (inc.refs !== false && Array.isArray(refs)) {
    const restricted = !!(node && Array.isArray(node.refKeys) && node.refKeys.length)
    let pool = restricted ? refs.filter(r => node.refKeys.includes(r.key)) : refs
    pool = pool.filter(r => r && r.key && r.status !== 'missing').slice(0, 14)
    if (pool.length) parts.push(`【可引文献】\n${clipText(pool.map(r => briefRef(r, 120)).join('\n'), 3500)}`)
  }
  const hist = (Array.isArray(history) ? history : []).slice(-8, -1)
  if (hist.length) {
    parts.push(`【之前的对话（供衔接）】\n${hist.map(m => (m.role === 'user' ? '作者：' : '助手：') + clipText(m.content, 900)).join('\n')}`)
  }
  parts.push(`【作者的问题】\n${String(question || '').trim()}`)
  return { system: CHAPTER_SYSTEM, prompt: parts.join('\n\n') }
}

/** 组装「问我的笔记」提示词（导出的纯函数便于单测）。 */
export function buildNotesAssistantPrompt({ project, notes, question, history }) {
  const ranked = rankNotesForQuery(notes, question, 6)
  const sources = ranked.map((hit, i) => {
    const n = hit.note
    const page = n.source && n.source.page ? ` · p.${n.source.page}` : ''
    return {
      index: i + 1,
      id: n.id,
      title: n.title || '未命名笔记',
      kind: n.kind || 'local',
      kindLabel: noteKindLabel(n.kind),
      label: `[${i + 1}] ${n.title || '未命名笔记'}（${noteKindLabel(n.kind)}${page}）`,
      snippet: hit.snippet || '',
      score: hit.score || 0,
    }
  })
  const parts = []
  parts.push(`【项目】${project && (project.title || project.name) ? (project.title || project.name) : '未命名项目'}`)
  if (sources.length) {
    const blocks = []
    for (const s of sources) {
      const n = notes.find(x => x.id === s.id) || {}
      const raw = String(n.content || '').trim()
      blocks.push(`[${s.index}] ${s.title}（${s.kindLabel}${n.source && n.source.page ? ` · p.${n.source.page}` : ''}）\n${clipText(raw, 900)}`)
    }
    parts.push(`【检索到的笔记与批注（按相关度排序；引用时用方括号编号）】\n${clipText(blocks.join('\n\n'), 7000)}`)
  } else {
    parts.push('【检索到的笔记与批注】\n（这个项目的笔记库目前是空的。）')
  }
  const hist = (Array.isArray(history) ? history : []).slice(-8, -1)
  if (hist.length) {
    parts.push(`【之前的对话（供衔接）】\n${hist.map(m => (m.role === 'user' ? '作者：' : '助手：') + clipText(m.content, 900)).join('\n')}`)
  }
  parts.push(`【作者的问题】\n${String(question || '').trim()}`)
  return { system: NOTES_SYSTEM, prompt: parts.join('\n\n'), sources }
}

const OUTLINE_SYSTEM = `你是写作台里的写作助手，正在和作者一起打磨「当前项目的大纲与章节规划」。只依据下面提供的大纲、写作要求、已有规划与挂接笔记回答，不要编造项目里没有的章节或材料。
回答用中文，先给判断，再分点给可执行的改法或规划建议；可以建议调整章节顺序、拆分/合并小节、补足论证缺口。不要直接改写项目数据，只给建议。`

const LIBRARY_SYSTEM = `你是写作台里的写作助手，正在帮作者整理「素材与笔记」。只依据下面编号的笔记资料回答，不要编造资料里没有的内容；资料不够就直说「笔记里没有提到」。
回答用中文，先给结论，再分点展开。凡是来自某条笔记的观点、措辞或页码，在句末用 [1] 这样的编号注明出处（编号必须是下面出现过的）；可以综合多条，但不要虚构编号。`

const BODY_SYSTEM = `你是写作台里的统稿助手，正在通读整个项目的文稿（含大纲、各章正文与写作要求）。只依据下面提供的材料回答，不要编造未提供的事实、引文或文献；需要引用文献时只引用材料中出现的文献键。
回答用中文，先给总体判断，再按「章节 / 问题 / 具体改法」分点展开，优先指出结构、论证衔接、重复表述、术语一致性和引用缺口。不要长篇复述原文，不要编造没有依据的修改。`

function outlineSkeleton(chapters, numbering) {
  const flat = flattenOutline(chapters || [])
  const lines = []
  for (const item of flat) {
    const n = item.node
    const num = numbering.get(n.id)
    const depth = item.depth || 0
    const indent = '  '.repeat(Math.max(0, depth))
    const title = nodeTitle(n, depth) || '未命名章节'
    const req = String(n.requirement || '').trim()
    const words = countWords(n.draft || '')
    const draftFlag = words ? `正文 ${words} 字` : '未写正文'
    lines.push(`${indent}- ${num ? num.number + ' ' : ''}${title}（${draftFlag}）${req ? ` · 要求：${clipText(req, 180)}` : ''}`)
  }
  return lines.join('\n') || '（大纲为空）'
}

function planTextOf(n) {
  if (!n) return ''
  let txt = ''
  if (n.planDoc && typeof n.planDoc === 'object') { try { txt = richDocToPlainText(n.planDoc) } catch { txt = '' } }
  if (!txt && String(n.plan || '').trim()) txt = String(n.plan)
  return String(txt || '').trim()
}

/** 组装「大纲与规划」提示词（导出的纯函数便于单测）。 */
export function buildOutlineAssistantPrompt({ project, chapters, chapterId, notes, question, history }) {
  const nums = numberingOf(chapters || [])
  const parts = []
  parts.push(`【项目】${project && (project.title || project.name) ? (project.title || project.name) : '未命名项目'}`)
  parts.push(`【全书大纲】\n${clipText(outlineSkeleton(chapters, nums), 7000)}`)
  const hit = chapterId ? findChapter(chapters || [], chapterId) : null
  if (hit) {
    const node = hit.node
    const depth = hit.depth || 0
    const num = nums.get(chapterId)
    parts.push(`【当前聚焦章节】${num ? num.number + ' ' : ''}${nodeTitle(node, depth) || '未命名章节'}`)
    const plan = planTextOf(node)
    parts.push(`【当前章节规划】\n${plan ? clipText(plan, 3000) : '（这一节还没有写规划。）'}`)
    const eff = effectiveRequirement(chapters || [], chapterId)
    if (eff && String(eff.requirement || '').trim()) parts.push(`【写作要求】\n${clipText(eff.requirement, 1500)}`)
    const scopedIds = scopeNoteIds(chapters || [], chapterId, 'down')
    const byId = new Map((notes || []).map(n => [n.id, n]))
    const scoped = scopedIds.map(id => byId.get(id)).filter(Boolean).slice(0, 10)
    if (scoped.length) {
      parts.push(`【本章挂接笔记（仅标题与摘要）】\n${clipText(scoped.map((n, i) => `[${i + 1}] ${n.title || '未命名笔记'}：${clipText(n.content, 180)}`).join('\n'), 3500)}`)
    }
  } else if ((notes || []).length) {
    parts.push(`【材料概况】项目内共 ${notes.length} 条笔记与批注。`)
  }
  const hist = (Array.isArray(history) ? history : []).slice(-8, -1)
  if (hist.length) parts.push(`【之前的对话（供衔接）】\n${hist.map(m => (m.role === 'user' ? '作者：' : '助手：') + clipText(m.content, 900)).join('\n')}`)
  parts.push(`【作者的问题】\n${String(question || '').trim()}`)
  return { system: OUTLINE_SYSTEM, prompt: parts.join('\n\n') }
}

/** 组装「素材与笔记」提示词：优先选中的笔记，否则按问题检索（导出的纯函数便于单测）。 */
export function buildLibraryAssistantPrompt({ project, chapters, notes, question, history, selectedNoteIds }) {
  const all = Array.isArray(notes) ? notes : []
  const byId = new Map(all.map(n => [n.id, n]))
  const selected = (Array.isArray(selectedNoteIds) ? selectedNoteIds : []).map(id => byId.get(id)).filter(Boolean).slice(0, 6)
  let chosen
  if (selected.length) {
    chosen = selected.map(n => ({ note: n, snippet: clipText(n.content, 240), score: 1 }))
  } else {
    chosen = rankNotesForQuery(all, question, 6)
  }
  const sources = chosen.map((hit, i) => {
    const n = hit.note
    const page = n.source && n.source.page ? ` · p.${n.source.page}` : ''
    return {
      index: i + 1,
      id: n.id,
      title: n.title || '未命名笔记',
      kind: n.kind || 'local',
      kindLabel: noteKindLabel(n.kind),
      label: `[${i + 1}] ${n.title || '未命名笔记'}（${noteKindLabel(n.kind)}${page}）`,
      snippet: hit.snippet || '',
      score: hit.score || 0,
    }
  })
  const parts = []
  parts.push(`【项目】${project && (project.title || project.name) ? (project.title || project.name) : '未命名项目'}`)
  if ((chapters || []).length) parts.push(`【大纲】\n${clipText(outlineSkeleton(chapters, numberingOf(chapters)), 2500)}`)
  if (sources.length) {
    const blocks = []
    for (const s of sources) {
      const n = byId.get(s.id) || {}
      blocks.push(`[${s.index}] ${s.title}（${s.kindLabel}${n.source && n.source.page ? ` · p.${n.source.page}` : ''}）\n${clipText(n.content, 1100)}`)
    }
    parts.push(`【${selected.length ? '作者选中的笔记' : '检索到的笔记与批注'}（引用时用方括号编号）】\n${clipText(blocks.join('\n\n'), 8000)}`)
  } else {
    parts.push('【笔记与批注】\n（这个项目的笔记库目前是空的。）')
  }
  const hist = (Array.isArray(history) ? history : []).slice(-8, -1)
  if (hist.length) parts.push(`【之前的对话（供衔接）】\n${hist.map(m => (m.role === 'user' ? '作者：' : '助手：') + clipText(m.content, 900)).join('\n')}`)
  parts.push(`【作者的问题】\n${String(question || '').trim()}`)
  return { system: LIBRARY_SYSTEM, prompt: parts.join('\n\n'), sources }
}

/** 组装「全文统稿」提示词（导出的纯函数便于单测）。 */
export function buildBodyAssistantPrompt({ project, chapters, question, history, include }) {
  const nums = numberingOf(chapters || [])
  const flat = flattenOutline(chapters || [])
  const parts = []
  parts.push(`【项目】${project && (project.title || project.name) ? (project.title || project.name) : '未命名项目'}`)
  parts.push(`【全书大纲】\n${clipText(outlineSkeleton(chapters, nums), 6000)}`)
  const sendFull = !(include && include.fullText === false)
  if (sendFull) {
    const chunks = []
    for (const item of flat) {
      const n = item.node
      const draft = String(n.draft || '').trim()
      if (!draft) continue
      const num = nums.get(n.id)
      chunks.push(`— ${num ? num.number + ' ' : ''}${nodeTitle(n, item.depth || 0) || '未命名章节'} —\n${clipText(draft, 1800)}`)
    }
    parts.push(chunks.length
      ? `【全稿正文（按章节顺序，过长处截断）】\n${clipText(chunks.join('\n\n'), 14000)}`
      : '【全稿正文】\n（所有章节都还没有写正文。）')
  } else {
    parts.push('【全稿正文】\n（作者已关闭发送全稿正文；本次只根据大纲与要求回答，不要引用或猜测具体正文措辞。）')
  }
  const hist = (Array.isArray(history) ? history : []).slice(-8, -1)
  if (hist.length) parts.push(`【之前的对话（供衔接）】\n${hist.map(m => (m.role === 'user' ? '作者：' : '助手：') + clipText(m.content, 900)).join('\n')}`)
  parts.push(`【作者的问题】\n${String(question || '').trim()}`)
  return { system: BODY_SYSTEM, prompt: parts.join('\n\n') }
}

export function createAssistantHandlers(shared) {
  const { ctx, store, mustProject, mustWritableProject, getAppAiPrefs } = shared

  function workspaceHttpError(code, message, status = 400) {
    const error = new HttpError(status, message)
    error.code = code
    return error
  }

  function assertWorkspaceObject(id, object) {
    const outline = store.getOutline(id)
    const hasChapter = cid => !!findChapter(outline || [], cid)
    let message = ''
    if (['chapter', 'subtree', 'selection'].includes(object.kind) && !hasChapter(object.targetId)) {
      message = '本轮对象指向的章节已不存在'
    } else if (['chapters', 'note-group'].includes(object.kind)) {
      const notes = object.kind === 'note-group' ? new Set(store.getNotes(id).map(n => n && n.id)) : null
      const missing = object.targetIds.some(x => notes ? !notes.has(x) : !hasChapter(x))
      if (missing) message = object.kind === 'note-group' ? '本轮对象包含不存在的笔记' : '本轮对象包含不存在的章节'
    } else if (object.kind === 'note') {
      const notes = store.getNotes(id)
      if (!notes.some(n => n && n.id === object.targetId)) message = '本轮对象指向的笔记已不存在'
    }
    if (message) throw workspaceHttpError('ASSISTANT_OBJECT_UNKNOWN', message)
  }

  function checkWorkspaceRevision(doc, body) {
    if (!body || !Object.prototype.hasOwnProperty.call(body, 'baseRevision') || body.baseRevision == null) return
    if (Number(body.baseRevision) !== doc.revision) {
      const error = new HttpError(409, 'AI 工作区已在别处更新，请刷新后再试')
      error.code = 'ASSISTANT_WORKSPACE_CONFLICT'
      error.currentRevision = doc.revision
      throw error
    }
  }

  async function mutateWorkspace(id, body, apply) {
    mustWritableProject(id)
    return store.withProject(id, async () => {
      const doc = AssistantWorkspace.normalizeAssistantWorkspace(store.getAiWorkspace(id))
      checkWorkspaceRevision(doc, body)
      try {
        const result = apply(doc, body || {})
        store.saveAiWorkspace(id, result.workspace || result)
        return result
      } catch (error) {
        if (error instanceof AssistantWorkspace.AssistantWorkspaceError) {
          throw workspaceHttpError(error.code, error.message, error.status)
        }
        throw error
      }
    })
  }

  return {
    async assistantChat(req, res, id, body) {
      const project = mustProject(id)
      const b = body && typeof body === 'object' ? body : {}
      const rawMode = String(b.mode || 'chapter')
      const mode = ['chapter', 'notes', 'library', 'outline', 'body', 'workspace'].includes(rawMode) ? rawMode : 'chapter'
      const rawMessages = Array.isArray(b.messages) ? b.messages : []
      const messages = rawMessages
        .filter(m => m && (m.role === 'user' || m.role === 'assistant') && String(m.content || '').trim())
        .slice(-16)
        .map(m => ({ role: m.role, content: String(m.content).slice(0, 6000) }))
      if (!messages.length || messages[messages.length - 1].role !== 'user') throw new HttpError(400, '请输入要问的问题')
      const question = messages[messages.length - 1].content
      const notes = store.getNotes(id)
      const chapters = store.getOutline(id)
      const provider = b.provider
      const model = b.model
      let built
      let sources = []
      let chapterId = ''
      let wsObject = null
      if (mode === 'workspace') {
        const object = AssistantWorkspace.normalizeWorkspaceObject(b.object)
        if (!object) throw new HttpError(400, '本轮对象缺失或无效，请重新选择')
        wsObject = object
        // B2-2：read 预算模式（延伸阅读）最多送 12 条；qa 模式 retrieve 侧仍只 included ≤6
        const references = (Array.isArray(b.references) ? b.references : [])
          .map(AssistantWorkspace.normalizeContextRef).filter(ref => ref && ref.included === true).slice(0, AssistantRetrieval.RETRIEVAL_MAX_INCLUDED_READ)
        const memories = AssistantMemory.assistantMemoryForPrompt(AssistantMemory.normalizeAssistantMemory(store.getAssistantMemory(id)))
        // B2：项目地图（目录，只读元数据）+ wd-need 规则；地图不是证据，不占参考预算
        let projectMap = ''
        try {
          const ctxData = AssistantContext.collectAssistantContextData(store, id)
          const wsDoc = AssistantWorkspace.normalizeAssistantWorkspace(store.getAiWorkspace(id))
          const activeSess = wsDoc.sessions.find(x => x.id === wsDoc.activeSessionId) || null
          projectMap = AssistantContext.buildAssistantProjectMap({
            ...ctxData, object, pins: (activeSess && activeSess.pins) || [],
          }).text
        } catch { projectMap = '' }
        built = AssistantRetrieval.buildWorkspaceAssistantPrompt({
          project, object, references, question, history: messages.slice(0, -1), memories, projectMap, allowRead: true,
        })
        sources = references
      } else if (mode === 'chapter') {
        chapterId = String(b.chapterId || '')
        if (!chapterId || !findChapter(chapters, chapterId)) throw new HttpError(400, '请先打开要提问的章节')
        const refs = store.getRefs(id)
        const include = b.include && typeof b.include === 'object' ? b.include : {}
        const selectedText = String(b.selectedText || '')
        // 只把与当前章节匹配的选中文字送进去，避免把别的章节选区错当成本节文字
        built = buildChapterAssistantPrompt({ project, chapters, chapterId, notes, refs, include, selectedText, question, history: messages })
      } else if (mode === 'outline') {
        chapterId = String(b.chapterId || '')
        if (chapterId && !findChapter(chapters, chapterId)) chapterId = ''
        built = buildOutlineAssistantPrompt({ project, chapters, chapterId, notes, question, history: messages })
      } else if (mode === 'library') {
        const selectedNoteIds = Array.isArray(b.selectedNoteIds) ? b.selectedNoteIds.map(x => String(x || '')).filter(Boolean) : []
        built = buildLibraryAssistantPrompt({ project, chapters, notes, question, history: messages, selectedNoteIds })
        sources = built.sources || []
      } else if (mode === 'body') {
        const include = b.include && typeof b.include === 'object' ? b.include : {}
        built = buildBodyAssistantPrompt({ project, chapters, question, history: messages, include })
      } else {
        built = buildNotesAssistantPrompt({ project, notes, question, history: messages })
        sources = built.sources || []
      }
      const sse = openSse(req, res)
      sse.send({ type: 'start', mode, chapterId, sources })
      try {
        const text = await streamText(ctx, {
          provider, model,
          system: applyAiPrefs(built.system, project, getAppAiPrefs()),
          prompt: built.prompt,
          signal: sse.signal,
          onDelta: delta => sse.send({ type: 'delta', text: delta }),
        })
        const raw = String(text || '').trim()
        if (mode === 'chapter') {
          const parsed = extractReviseSuggestions(raw)
          sse.send({ type: 'done', text: raw, displayText: parsed.displayText, suggestions: parsed.suggestions })
        } else if (mode === 'workspace') {
          // B2-2：拆出 wd-need 阅读申请（只认项目地图「可读取」清单里真实存在的 id），正文去掉 JSON 块
          let validIds = null
          try {
            const ctxData = AssistantContext.collectAssistantContextData(store, id)
            const map = AssistantContext.buildAssistantProjectMap({ ...ctxData, object: wsObject, pins: [] })
            validIds = new Set((map.readable || []).map(x => `${x.kind}:${x.id}`))
          } catch { validIds = null }
          const parsed = extractReadRequests(raw, { validIds })
          sse.send({
            type: 'done', text: raw, displayText: parsed.displayText || raw,
            requests: parsed.requests, requestQuestion: parsed.question || '', sources,
          })
        } else {
          sse.send({ type: 'done', text: raw, displayText: raw, sources })
        }
      } catch (error) {
        if (sse.signal.aborted) sse.send({ type: 'aborted' })
        else sse.send({ type: 'error', message: error?.message || String(error) })
      }
      sse.close()
    },

    /** 保存 / 清空一条 AI 对话线程。messages 为空数组即删除该线程。 */
    async saveAssistantThread(id, body) {
      const b = body && typeof body === 'object' ? body : {}
      mustWritableProject(id)
      const scopeKey = aiThreadScopeKey(id, b.key)
      if (!scopeKey) throw new HttpError(400, '无效的对话线程标识')
      if (!Array.isArray(b.messages)) throw new HttpError(400, 'messages 必须是数组')
      return store.withProject(id, async () => {
        const current = normalizeAiThreads(store.getAiThreads(id))
        const next = upsertAiThread(current, {
          key: scopeKey,
          messages: b.messages,
          include: b.include,
          updatedAt: new Date().toISOString(),
        })
        store.saveAiThreads(id, next)
        const saved = next.threads.find(t => t.key === scopeKey)
        return { ok: true, key: b.key, saved: !!saved, messageCount: saved ? saved.messages.length : 0, threadCount: next.threads.length }
      })
    },

    /* ── R2：项目级 AI 工作区。旧 ai-threads.json 保持原样；这里是新文档与操作边界。 ── */

    async getAssistantWorkspace(id, query) {
      mustProject(id)
      const doc = AssistantWorkspace.normalizeAssistantWorkspace(store.getAiWorkspace(id))
      if (query && typeof query.get === 'function' && query.get('summary') === '1') {
        return { workspace: AssistantWorkspace.workspaceSummary(doc), summary: true }
      }
      return { workspace: doc }
    },

    /**
     * B2-2：延伸阅读——按助手的 wd-need 申请读取指定材料（作者已点「允许并继续」）。
     * 只读，不写 ai-workspace；返回 included 的 references（origin:'read'、citeIndex 1..n，各 kind 读取上限不同），
     * 总预算 8000 字，超出部分标 included:false / omitted / budget（不静默截断）。
     */
    async readAssistantMaterials(id, body) {
      const project = store.getProject(id)
      if (!project) throw new HttpError(404, '项目不存在')
      const b = body && typeof body === 'object' ? body : {}
      const requests = (Array.isArray(b.requests) ? b.requests : []).slice(0, AssistantContext.ASSISTANT_READ_MAX_REQUESTS)
      if (!requests.length) throw new HttpError(400, '没有要读取的材料')
      const ctxData = AssistantContext.collectAssistantContextData(store, id)
      const read = AssistantContext.readAssistantMaterials(requests, ctxData)
      if (!read.refs.length) throw new HttpError(400, '申请读取的材料已不存在或不可读')
      const refs = read.refs.map((r, i) => AssistantWorkspace.normalizeContextRef({
        sourceType: r.sourceType, sourceId: r.sourceId, title: r.title, locator: r.locator, excerpt: r.excerpt,
        mode: 'fixed', included: true, citeIndex: i + 1, origin: 'read',
        truncated: r.truncated === true, sourceChars: r.sourceChars,
      }))
      let used = 0
      const references = []
      for (const r of refs) {
        if (used + r.chars <= AssistantRetrieval.RETRIEVAL_TOTAL_CHARS) {
          references.push(r)
          used += r.chars
        } else {
          references.push(AssistantWorkspace.normalizeContextRef({ ...r, included: false, mode: 'omitted', omitReason: 'budget' }))
        }
      }
      const included = references.filter(r => r.included === true)
      return {
        references,
        receipt: {
          budgetMode: 'read', includedCount: included.length, omittedCount: references.length - included.length,
          usedChars: used, maxTotalChars: AssistantRetrieval.RETRIEVAL_TOTAL_CHARS,
          truncatedCount: references.filter(r => r.truncated).length, dropped: read.dropped,
        },
      }
    },

    /** B2-2：更新单条消息的受限字段（阅读申请状态 pending → done / dismissed；及消息编辑）。 */
    async deleteAssistantMessage(id, sid, mid, body) {
      mustWritableProject(id)
      const b = body && typeof body === 'object' ? body : {}
      try {
        return await store.withProject(id, async () => {
          const doc = AssistantWorkspace.normalizeAssistantWorkspace(store.getAiWorkspace(id))
          checkWorkspaceRevision(doc, b)
          const result = AssistantWorkspace.deleteAssistantMessage(doc, sid, mid)
          store.saveAiWorkspace(id, result.workspace)
          return { workspace: result.workspace, deletedMessageId: result.deletedMessageId }
        })
      } catch (error) {
        if (error instanceof AssistantWorkspace.AssistantWorkspaceError) throw workspaceHttpError(error.code, error.message, error.status)
        throw error
      }
    },

    async patchAssistantMessage(id, sid, mid, body) {
      mustWritableProject(id)
      const b = body && typeof body === 'object' ? body : {}
      try {
        const doc = AssistantWorkspace.normalizeAssistantWorkspace(store.getAiWorkspace(id))
        checkWorkspaceRevision(doc, b)
        const patch = {}
        if (Object.prototype.hasOwnProperty.call(b, 'readState')) patch.readState = b.readState
        if (Object.prototype.hasOwnProperty.call(b, 'content')) patch.content = b.content
        const result = AssistantWorkspace.updateAssistantMessage(doc, sid, mid, patch)
        store.saveAiWorkspace(id, result.workspace)
        return { workspace: result.workspace, message: result.message }
      } catch (error) {
        if (error instanceof AssistantWorkspace.AssistantWorkspaceError) throw workspaceHttpError(error.code, error.message, error.status)
        throw error
      }
    },

    async retrieveAssistantEvidence(id, body) {
      mustProject(id)
      const b = body && typeof body === 'object' ? body : {}
      const query = String(b.query || '').trim()
      if (!query) throw new HttpError(400, '请输入要检索的问题')
      if (query.length > 2000) throw new HttpError(400, '检索问题最多 2000 字')
      const object = b.object == null ? null : AssistantWorkspace.normalizeWorkspaceObject(b.object)
      if (b.object != null && !object) throw workspaceHttpError('ASSISTANT_OBJECT_INVALID', '本轮对象类型或结构无效')
      if (object) assertWorkspaceObject(id, object)
      // B2：钉住参考（会话级，作者显式）与多查询扩展；地图版本写进回执便于排查
      const rawPins = Array.isArray(b.pins) ? b.pins : []
      const pins = rawPins.map(AssistantWorkspace.normalizePinRef).filter(Boolean).slice(0, AssistantWorkspace.WORKSPACE_PINS_LIMIT)
      const budgetMode = b.budgetMode === 'read' ? 'read' : 'qa'
      const queries = AssistantContext.expandQueries(query, object, typeof b.lastUser === 'string' ? b.lastUser : '')
      let ctxData = null
      let resolvedPins = []
      let droppedPins = 0
      let mapVersion = ''
      try {
        ctxData = AssistantContext.collectAssistantContextData(store, id)
        const resolved = AssistantContext.resolvePinRefs(pins, ctxData)
        resolvedPins = resolved.refs
        droppedPins = resolved.dropped
        mapVersion = AssistantContext.buildAssistantProjectMap({ ...ctxData, object, pins }).mapVersion
      } catch { ctxData = null }
      // 全文层 P0 零点击：检索前有时限地补齐文字层 / EPUB（扫描版与 OCR 缓存不动），刚同步就问也能命中
      try { await Fulltext.prepareTextLayerQuick(store, store.getEffectiveRefs(id), { projectId: id }) } catch { /* 兜底失败不影响检索 */ }
      // P3：项目资料（PDF / DOCX / HTML / TXT）同样在检索前有时限地补齐派生全文
      try { await Fulltext.prepareProjectFilesQuick(store, id) } catch { /* 兜底失败不影响检索 */ }
      // 全文层 P0：索引与分词表走 <dataDir>/derived/index/<pid>.json 持久缓存（见 src/retrieval-index.js）
      const index = ProjectRetrievalIndex.buildProjectRetrievalIndex(store, id)
      // P2 混合召回（默认关）：开关打开且端点可用时，BM25 ∪ 向量 Top-K 按 RRF 融合；失败只回落 BM25，不让检索报错
      let vector = null
      try {
        vector = await Embeddings.buildVectorContext(store, id, index, query)
        if (vector && vector.ok) vector.minScore = Embeddings.EMBEDDING_MIN_SCORE
      } catch (e) { vector = { ok: false, model: '', message: (e && e.message) || '向量检索不可用' } }
      const receipt = AssistantRetrieval.buildRetrievalReceipt(index, {
        query, queries, object, pins: resolvedPins, budgetMode, vector,
        ...(b.maxCandidates != null ? { maxCandidates: b.maxCandidates } : {}),
        ...(b.maxIncluded != null ? { maxIncluded: b.maxIncluded } : {}),
        ...(b.maxChars != null ? { maxChars: b.maxChars } : {}),
        ...(b.maxTotalChars != null ? { maxTotalChars: b.maxTotalChars } : {}),
      })
      receipt.mapVersion = mapVersion
      receipt.droppedPins = droppedPins
      // P2：命中文献已保存的摘要卡 → 每条参考前附 ≤200 字（作者确认过的概括，便于模型先对齐主题）
      try {
        const wsDoc = AssistantWorkspace.normalizeAssistantWorkspace(store.getAiWorkspace(id))
        const cards = (wsDoc.artifacts || []).filter(a => a && a.type === 'paper_card' && a.payload)
        if (cards.length) {
          const byAtt = new Map(); const byRef = new Map()
          const sorted = cards.slice().sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))
          for (const c of sorted) {
            const p = c.payload || {}
            if (p.attachmentKey && !byAtt.has(String(p.attachmentKey))) byAtt.set(String(p.attachmentKey), c)
            if (p.refKey && !byRef.has(String(p.refKey))) byRef.set(String(p.refKey), c)
          }
          const ftRefKeyOf = attKey => {
            const hit = (ctxData && Array.isArray(ctxData.fulltexts) ? ctxData.fulltexts : []).find(f => String(f.attachmentKey) === String(attKey))
            return hit ? String(hit.refKey || '') : ''
          }
          for (const r of receipt.included || []) {
            let card = null
            if (r.sourceType === 'refFulltext') card = byAtt.get(String(r.sourceId)) || byRef.get(ftRefKeyOf(r.sourceId)) || null
            else if (r.sourceType === 'ref') card = byRef.get(String(r.sourceId)) || null
            if (!card) continue
            let plain = ''
            try { plain = PaperCard.paperCardPlainText(card.payload) } catch { plain = '' }
            plain = String(plain || '').replace(/\s+/g, ' ').trim().slice(0, 200)
            if (plain) r.paperCardSummary = plain
          }
        }
      } catch { /* 摘要卡只是增强，失败不影响检索 */ }
      // P2：未识别扫描版轻提示（不自动 OCR、不上传；告诉作者有材料没进检索）
      try {
        const got = Fulltext.fulltextSummary(store, store.getEffectiveRefs(id), { projectId: id })
        const needsOcr = got && got.summary ? Number(got.summary.needsOcr) || 0 : 0
        if (needsOcr > 0) {
          receipt.notices = [`有 ${needsOcr} 篇扫描版文献尚未识别文字，未参与本轮检索；可在文献详情点「识别此篇…」识别后再引用。`]
          receipt.scannedUnrecognized = needsOcr
        }
      } catch { /* ignore */ }
      return { receipt }
    },

    async getAssistantMemory(id) {
      mustProject(id)
      return { memory: AssistantMemory.normalizeAssistantMemory(store.getAssistantMemory(id)) }
    },

    async addAssistantMemory(id, body) {
      mustWritableProject(id)
      return store.withProject(id, async () => {
        const doc = AssistantMemory.normalizeAssistantMemory(store.getAssistantMemory(id))
        let result
        try { result = AssistantMemory.addAssistantMemory(doc, body || {}) } catch (error) {
          if (error && error.code && error.status) throw workspaceHttpError(error.code, error.message, error.status)
          throw error
        }
        store.saveAssistantMemory(id, result.memory)
        return result
      })
    },

    async updateAssistantMemory(id, mid, body) {
      mustWritableProject(id)
      return store.withProject(id, async () => {
        const doc = AssistantMemory.normalizeAssistantMemory(store.getAssistantMemory(id))
        let result
        try { result = AssistantMemory.updateAssistantMemory(doc, mid, body || {}) } catch (error) {
          if (error && error.code && error.status) throw workspaceHttpError(error.code, error.message, error.status)
          throw error
        }
        store.saveAssistantMemory(id, result.memory)
        return result
      })
    },

    async deleteAssistantMemory(id, mid) {
      mustWritableProject(id)
      return store.withProject(id, async () => {
        const doc = AssistantMemory.normalizeAssistantMemory(store.getAssistantMemory(id))
        let result
        try { result = AssistantMemory.deleteAssistantMemory(doc, mid) } catch (error) {
          if (error && error.code && error.status) throw workspaceHttpError(error.code, error.message, error.status)
          throw error
        }
        store.saveAssistantMemory(id, result.memory)
        return result
      })
    },

    async assistantWebSearch(id, body) {
      mustProject(id)
      const query = String((body && body.query) || '').trim()
      if (!query) throw new HttpError(400, '请输入检索关键词')
      if (query.length > 200) throw new HttpError(400, '检索关键词最多 200 字')
      try {
        const r = await searchWeb(query, { limit: 5 })
        return { ok: true, query: r.query, provider: r.provider, results: r.results, fetchedAt: r.fetchedAt }
      } catch (e) {
        throw new HttpError(502, '外部检索失败：' + ((e && e.message) || String(e)))
      }
    },

    async reviewerResponseLetter(id, body) {
      const project = mustProject(id)
      const b = body && typeof body === 'object' ? body : {}
      const comments = String(b.comments || '').trim()
      if (!comments) throw new HttpError(400, '请先粘贴审稿意见')
      if (comments.length > 16000) throw new HttpError(400, '审稿意见最多 16000 字')
      const tasks = Array.isArray(b.tasks) && b.tasks.length
        ? b.tasks.slice(0, 80).map(t => ({ id: String((t && t.id) || '').slice(0, 80), text: String((t && t.text) || '').slice(0, 2000) }))
        : AssistantP3.reviewerCommentTasks(comments)
      const memories = AssistantMemory.assistantMemoryForPrompt(AssistantMemory.normalizeAssistantMemory(store.getAssistantMemory(id)))
      const built = AssistantP3.buildReviewerResponsePrompt({ project, comments, tasks, memories })
      const text = await streamText(ctx, {
        provider: b.provider, model: b.model,
        system: applyAiPrefs(built.system, project, getAppAiPrefs()),
        prompt: built.prompt,
      })
      const out = String(text || '').trim()
      if (!out) throw new HttpError(502, '模型没有返回可用的回应稿')
      return { text: out, model: String(b.model || ''), generatedAt: new Date().toISOString() }
    },

    async listLegacyAssistantThreads(id) {
      mustProject(id)
      return { readOnly: true, threads: normalizeAiThreads(store.getAiThreads(id)).threads }
    },

    async createAssistantSession(id, body) {
      const b = body && typeof body === 'object' ? body : {}
      return mutateWorkspace(id, b, doc => AssistantWorkspace.createAssistantSession(
        doc,
        { title: b.title, activate: b.activate, at: b.at, id: b.sessionId || b.id },
      ))
    },

    async patchAssistantSession(id, sid, body) {
      const b = body && typeof body === 'object' ? body : {}
      return mutateWorkspace(id, b, doc => {
        const workspace = AssistantWorkspace.updateAssistantSession(doc, sid, {
          ...(Object.prototype.hasOwnProperty.call(b, 'title') ? { title: b.title } : {}),
          ...(Object.prototype.hasOwnProperty.call(b, 'active') ? { active: !!b.active } : {}),
          ...(Object.prototype.hasOwnProperty.call(b, 'pins') ? { pins: b.pins } : {}),
          ...(Object.prototype.hasOwnProperty.call(b, 'pinned') ? { pinned: b.pinned } : {}),
        })
        return { workspace, session: workspace.sessions.find(s => s.id === sid) || null }
      })
    },

    async deleteAssistantSession(id, sid, body) {
      return mutateWorkspace(id, body || {}, doc => {
        const workspace = AssistantWorkspace.deleteAssistantSession(doc, sid)
        return { workspace, deletedSessionId: sid }
      })
    },

    async appendAssistantMessage(id, sid, body) {
      const b = body && typeof body === 'object' ? body : {}
      if (Object.prototype.hasOwnProperty.call(b, 'turn')) {
        const obj = AssistantWorkspace.normalizeWorkspaceObject(b.turn && b.turn.object)
        if (!obj) throw workspaceHttpError('ASSISTANT_OBJECT_INVALID', '本轮对象类型或结构无效')
        assertWorkspaceObject(id, obj)
      }
      return mutateWorkspace(id, b, doc => AssistantWorkspace.appendAssistantMessage(doc, sid, b))
    },

    async createAssistantArtifact(id, body) {
      const b = body && typeof body === 'object' ? body : {}
      return mutateWorkspace(id, b, doc => AssistantWorkspace.createAssistantArtifact(doc, {
        ...b,
        id: b.artifactId || b.id,
      }))
    },

    async patchAssistantArtifact(id, aid, body) {
      const b = body && typeof body === 'object' ? body : {}
      return mutateWorkspace(id, b, doc => AssistantWorkspace.updateAssistantArtifact(doc, aid, b))
    },

    async deleteAssistantArtifact(id, aid, body) {
      return mutateWorkspace(id, body || {}, doc => ({
        workspace: AssistantWorkspace.deleteAssistantArtifact(doc, aid),
        deletedArtifactId: aid,
      }))
    },

    async reviewAssistantArtifactItem(id, aid, body) {
      mustWritableProject(id)
      const b = body && typeof body === 'object' ? body : {}
      return store.withProject(id, async () => {
        const doc = AssistantWorkspace.normalizeAssistantWorkspace(store.getAiWorkspace(id))
        checkWorkspaceRevision(doc, b)
        const art = doc.artifacts.find(a => a.id === aid)
        if (!art) throw workspaceHttpError('ASSISTANT_ARTIFACT_NOT_FOUND', '成果不存在', 404)
        if (art.type !== 'review_report') throw workspaceHttpError('ASSISTANT_NOT_REVIEW', '只有审阅报告能逐项接受 / 忽略', 400)
        if (art.status === 'stale') throw workspaceHttpError('ASSISTANT_REVIEW_STALE', '这份报告已过期，请重查后再处理', 409)
        const payload = art.payload && typeof art.payload === 'object' ? art.payload : {}
        if (typeof payload.kind === 'string' && payload.kind.endsWith('_audit') && art.base && art.base.fingerprint) {
          const nowFp = AssistantWriteback.reviewBaseFingerprint(payload.kind, store.getOutline(id), payload.chapterId || '')
          if (nowFp && nowFp !== art.base.fingerprint) {
            const stale = AssistantWorkspace.updateAssistantArtifact(doc, aid, { status: 'stale' }, { now: new Date().toISOString() })
            store.saveAiWorkspace(id, stale.workspace)
            throw workspaceHttpError('ASSISTANT_REVIEW_STALE', '这份报告已过期，请重查后再处理', 409)
          }
        }
        const itemId = String(b.itemId || '').trim()
        const status = String(b.status || '').trim()
        if (!['pending', 'accepted', 'rejected'].includes(status)) throw workspaceHttpError('ASSISTANT_REVIEW_STATUS_INVALID', '审阅条目状态只能是待处理 / 接受 / 忽略', 400)
        if (!Array.isArray(art.items) || !art.items.some(i => i.id === itemId)) throw workspaceHttpError('ASSISTANT_REVIEW_ITEM_NOT_FOUND', '审阅条目不存在', 404)
        const now = new Date().toISOString()
        const items = art.items.map(i => i.id === itemId ? { ...i, status } : i)
        const up = AssistantWorkspace.updateAssistantArtifact(doc, aid, { items }, { now })
        store.saveAiWorkspace(id, up.workspace)
        return { workspace: up.workspace, artifact: up.artifact, item: up.artifact.items.find(i => i.id === itemId) }
      })
    },

    async applyAssistantArtifact(id, aid, body) {
      mustWritableProject(id)
      const b = body && typeof body === 'object' ? body : {}
      const requestId = String(b.requestId || '').trim()
      if (!requestId) throw workspaceHttpError('ASSISTANT_REQUEST_ID_REQUIRED', '应用操作需要 requestId 防重复提交', 400)
      return store.withProject(id, async () => {
        const doc = AssistantWorkspace.normalizeAssistantWorkspace(store.getAiWorkspace(id))
        const art = doc.artifacts.find(a => a.id === aid)
        if (!art) throw workspaceHttpError('ASSISTANT_ARTIFACT_NOT_FOUND', '成果不存在', 404)
        const priorLogs = art.payload && Array.isArray(art.payload.appliedRequests) ? art.payload.appliedRequests : []
        const prior = priorLogs.find(x => x && x.requestId === requestId)
        if (prior) {
          return {
            workspace: doc, artifact: art, chapters: store.getOutline(id),
            versionId: prior.versionId || '', appliedItemIds: prior.itemIds || [], idempotent: true,
            outlineRevision: (store.getProject(id) || {}).outlineRevision || 0,
          }
        }
        checkWorkspaceRevision(doc, b)
        const chapters = store.getOutline(id)
        let intent
        try { intent = AssistantWriteback.validateRevisionProposal(art, chapters, { itemIds: b.itemIds }) } catch (error) {
          if (error && typeof error.code === 'string' && error.status) throw workspaceHttpError(error.code, error.message, error.status)
          throw error
        }
        const nextChapters = AssistantWriteback.applyValidatedRevision(chapters, intent)
        const now = new Date().toISOString()
        const snap = createSnapshot(store, id, { label: 'AI 写回应用前（自动）', reason: 'before-revise' })
        const payload = art.payload && typeof art.payload === 'object' ? art.payload : {}
        const newItems = AssistantWriteback.itemStatusAfterApply(art.items, intent.itemIds)
        store.saveOutline(id, nextChapters)
        const savedChapters = store.getOutline(id)
        const newPayload = {
          ...payload,
          undo: {
            versionId: snap.id, requestId, itemIds: intent.itemIds, at: now,
            afterOutlineHash: AssistantWriteback.chaptersFingerprint(savedChapters), undoneAt: '', undoneRequestId: '',
          },
          appliedRequests: [
            ...(Array.isArray(payload.appliedRequests) ? payload.appliedRequests.slice(-19) : []),
            { requestId, itemIds: intent.itemIds, at: now, versionId: snap.id },
          ],
        }
        const up = AssistantWorkspace.updateAssistantArtifact(doc, aid, { items: newItems, payload: newPayload }, { now })
        const project = store.getProject(id)
        project.outlineRevision = (project.outlineRevision || 0) + 1
        store.saveProject(project)
        store.saveAiWorkspace(id, up.workspace)
        return {
          workspace: up.workspace, artifact: up.artifact, chapters: savedChapters,
          versionId: snap.id, appliedItemIds: intent.itemIds, idempotent: false,
          outlineRevision: project.outlineRevision,
        }
      })
    },

    async undoAssistantArtifact(id, aid, body) {
      mustWritableProject(id)
      const b = body && typeof body === 'object' ? body : {}
      const requestId = String(b.requestId || '').trim()
      if (!requestId) throw workspaceHttpError('ASSISTANT_REQUEST_ID_REQUIRED', '撤销操作需要 requestId 防重复提交', 400)
      return store.withProject(id, async () => {
        const doc = AssistantWorkspace.normalizeAssistantWorkspace(store.getAiWorkspace(id))
        const art = doc.artifacts.find(a => a.id === aid)
        if (!art) throw workspaceHttpError('ASSISTANT_ARTIFACT_NOT_FOUND', '成果不存在', 404)
        const undo = art.payload && typeof art.payload === 'object' ? art.payload.undo : null
        if (!undo || !undo.versionId) throw workspaceHttpError('ASSISTANT_UNDO_UNAVAILABLE', '这份成果没有可撤销的应用记录', 409)
        if (undo.undoneAt) {
          if (undo.undoneRequestId === requestId) {
            return { workspace: doc, artifact: art, chapters: store.getOutline(id), idempotent: true, restored: true, versionId: undo.versionId, outlineRevision: (store.getProject(id) || {}).outlineRevision || 0 }
          }
          throw workspaceHttpError('ASSISTANT_UNDO_ALREADY_DONE', '这份应用已经撤销过', 409)
        }
        checkWorkspaceRevision(doc, b)
        const currentHash = AssistantWriteback.chaptersFingerprint(store.getOutline(id))
        if (undo.afterOutlineHash && currentHash !== undo.afterOutlineHash) {
          throw workspaceHttpError('ASSISTANT_UNDO_CONFLICT', '应用之后又改过文稿，未自动覆盖；请在版本历史里手动恢复', 409)
        }
        const snap = store.getVersionSnapshot(id, undo.versionId)
        if (!snap) throw workspaceHttpError('ASSISTANT_UNDO_SNAPSHOT_MISSING', '应用前的版本快照已不存在，无法撤销', 409)
        const now = new Date().toISOString()
        createSnapshot(store, id, { label: '撤销 AI 写回前（自动）', reason: 'before-restore' })
        const chapters = normalizeOutline(snap.chapters)
        store.saveOutline(id, chapters)
        const project = store.getProject(id)
        project.outlineRevision = (project.outlineRevision || 0) + 1
        store.saveProject(project)
        const appliedIds = new Set(Array.isArray(undo.itemIds) ? undo.itemIds : [])
        const newItems = art.items.map(item => appliedIds.has(item.id) && item.status === 'applied' ? { ...item, status: 'pending' } : item)
        const newPayload = { ...art.payload, undo: { ...undo, undoneAt: now, undoneRequestId: requestId } }
        const up = AssistantWorkspace.updateAssistantArtifact(doc, aid, { items: newItems, payload: newPayload }, { now })
        store.saveAiWorkspace(id, up.workspace)
        return { workspace: up.workspace, artifact: up.artifact, chapters, idempotent: false, restored: true, versionId: undo.versionId, outlineRevision: project.outlineRevision }
      })
    },

    /* ── 第七轮：AI 任务记录（项目内独立页面） ── */

    async listAiTasks(id) {
      mustProject(id)
      const doc = normalizeAiTasks(store.getAiTasks(id))
      return { schema: AI_TASKS_SCHEMA, tasks: doc.tasks, count: doc.tasks.length, labels: AI_TASK_LABELS }
    },

    async deleteAiTask(id, tid) {
      mustWritableProject(id)
      return store.withProject(id, async () => {
        const doc = normalizeAiTasks(store.getAiTasks(id))
        const tasks = doc.tasks.filter(t => t.id !== tid)
        if (tasks.length === doc.tasks.length) throw new HttpError(404, '这条 AI 任务记录不存在')
        store.saveAiTasks(id, { schema: AI_TASKS_SCHEMA, tasks })
        return { ok: true, count: tasks.length }
      })
    },

    async clearAiTasks(id) {
      mustWritableProject(id)
      return store.withProject(id, async () => {
        store.saveAiTasks(id, { schema: AI_TASKS_SCHEMA, tasks: [] })
        return { ok: true, count: 0 }
      })
    },
  }
}
