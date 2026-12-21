import { HttpError } from '../http.js'
import { openSse } from '../sse.js'
import { streamText } from '../llm.js'
import { applyAiPrefs, briefRef } from '../prompts.js'
import { findChapter, flattenOutline, numberingOf, nodeTitle, scopeNoteIds, effectiveRequirement, countWords } from '../outline.js'
import { richDocToPlainText } from '../shared/rich-text.js'
import { extractReviseSuggestions, rankNotesForQuery } from '../shared/assistant-format.js'
import { normalizeAiThreads, upsertAiThread, aiThreadScopeKey } from '../ai-threads.js'
import { normalizeAiTasks, AI_TASKS_SCHEMA, AI_TASK_LABELS } from '../ai-tasks.js'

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
  return {
    async assistantChat(req, res, id, body) {
      const project = mustProject(id)
      const b = body && typeof body === 'object' ? body : {}
      const rawMode = String(b.mode || 'chapter')
      const mode = ['chapter', 'notes', 'library', 'outline', 'body'].includes(rawMode) ? rawMode : 'chapter'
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
      if (mode === 'chapter') {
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
