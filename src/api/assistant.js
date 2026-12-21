import { HttpError } from '../http.js'
import { openSse } from '../sse.js'
import { streamText } from '../llm.js'
import { applyAiPrefs, briefRef } from '../prompts.js'
import { findChapter, flattenOutline, numberingOf, nodeTitle, scopeNoteIds, effectiveRequirement, countWords } from '../outline.js'
import { richDocToPlainText } from '../shared/rich-text.js'
import { extractReviseSuggestions, rankNotesForQuery } from '../shared/assistant-format.js'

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

const NOTE_KIND_LABEL = { 'zotero-annotation': 'Zotero 批注', 'zotero-note': 'Zotero 笔记', 'file-block': '文件段落' }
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

export function createAssistantHandlers(shared) {
  const { ctx, store, mustProject } = shared
  return {
    async assistantChat(req, res, id, body) {
      const project = mustProject(id)
      const b = body && typeof body === 'object' ? body : {}
      const mode = b.mode === 'notes' ? 'notes' : 'chapter'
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
      } else {
        built = buildNotesAssistantPrompt({ project, notes, question, history: messages })
        sources = built.sources || []
      }
      const sse = openSse(req, res)
      sse.send({ type: 'start', mode, chapterId, sources })
      try {
        const text = await streamText(ctx, {
          provider, model,
          system: applyAiPrefs(built.system, project),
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
  }
}
