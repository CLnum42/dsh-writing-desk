import { HttpError } from './http.js'
import { applyAiPrefs } from './prompts.js'
import { applyWritingLanguageSystem } from './shared/writing-language.js'
import { findChapter } from './outline.js'
import { extractReviseSuggestions, extractReadRequests } from './shared/assistant-format.js'
import * as AssistantWorkspace from './assistant-workspace.js'
import * as AssistantRetrieval from './assistant-retrieval.js'
import * as AssistantContext from './assistant-context.js'
import * as AssistantMemory from './assistant-memory.js'
import * as AssistantGrounding from './assistant-grounding.js'
import { verifyAnswerAgainstSources } from './assistant-verify.js'
import {
  buildChapterAssistantPrompt,
  buildNotesAssistantPrompt,
  buildOutlineAssistantPrompt,
  buildLibraryAssistantPrompt,
  buildBodyAssistantPrompt,
} from './assistant-prompts.js'

/** 校验请求并组装对话提示词；不负责 SSE 与模型调用。 */
export function prepareAssistantChat({ store, project, id, body, getAppAiPrefs, embedding }) {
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
  let built
  let sources = []
  let chapterId = ''
  let wsObject = null
  if (mode === 'workspace') {
    const object = AssistantWorkspace.normalizeWorkspaceObject(b.object)
    if (!object) throw new HttpError(400, '本轮对象缺失或无效，请重新选择')
    wsObject = object
    // B2-2：read 预算模式（延伸阅读）最多送 12 条；qa 模式 retrieve 侧仍只 included ≤6
    const grounding = AssistantGrounding.buildAssistantGrounding({ store, pid: id, object, rawContext: b.context, embedding })
    if (grounding) {
      built = {
        system: AssistantGrounding.buildGroundingSystemPrompt(grounding),
        prompt: AssistantGrounding.buildGroundingInitialPrompt(grounding, { project, question, history: messages.slice(0, -1) }),
      }
      wsObject = object
      return {
        mode, chapterId, sources: [], wsObject, grounding,
        provider: b.provider, model: b.model,
        system: applyWritingLanguageSystem(applyAiPrefs(built.system, project, getAppAiPrefs()), project, { conversational: true }), prompt: built.prompt,
      }
    }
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
  } else {
    const notes = store.getNotes(id)
    const chapters = store.getOutline(id)
    if (mode === 'chapter') {
    chapterId = String(b.chapterId || '')
    if (!chapterId || !findChapter(chapters, chapterId)) throw new HttpError(400, '请先打开要提问的章节')
    const refs = store.getEffectiveRefs(id)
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
  }
  return {
    mode, chapterId, sources, wsObject,
    provider: b.provider,
    model: b.model,
    system: applyWritingLanguageSystem(applyAiPrefs(built.system, project, getAppAiPrefs()), project, { conversational: true }),
    prompt: built.prompt,
  }
}

/** 引用编号核验不通过时的修正提示：仍只用同一份「本次实际参考」，只允许 1..validCount 的编号。 */
export function buildCitationCorrectionPrompt(originalPrompt, answer, validCount) {
  const allowed = validCount > 0 ? `R1–R${validCount}` : '（本轮没有可用来源编号）'
  return `${originalPrompt}

【上一次回答（含非法引用编号）】
${String(answer || '').slice(0, 8000)}

【核验修正】
上一次回答里出现了「本次实际参考」中不存在的来源编号。请按同样的参考重写一遍，遵守：
1. [R#] 只能使用 ${allowed} 里的编号；没有来源依据的判断不要编号，也不要编造编号。
2. 仍然只依据「本次实际参考」作答；参考里没有的内容不要写成事实，改写在「素材没提到」里。
3. 只输出修正后的回答正文，不要解释修正过程。`
}

/** 生成 done 事件负载：按模式解析 wd-revise / wd-need 标记；工作区模式附带引用核验结果。 */
export function finalizeAssistantChatDone(store, id, plan, raw, meta = {}) {
  if (plan.mode === 'chapter') {
    const parsed = extractReviseSuggestions(raw)
    return { text: raw, displayText: parsed.displayText, suggestions: parsed.suggestions }
  }
  if (plan.mode === 'workspace') {
    // B2-2：拆出 wd-need 阅读申请（只认项目地图「可读取」清单里真实存在的 id），正文去掉 JSON 块
    let validIds = null
    // 只有旧版 wd-need 协议才需要项目地图可读清单校验；全屏 grounding 不会输出 wd-need，跳过整份地图构建。
    if (/```[ \t]*wd-need\b/i.test(String(raw || ''))) {
      try {
        const ctxData = AssistantContext.collectAssistantContextData(store, id)
        const map = AssistantContext.buildAssistantProjectMap({ ...ctxData, object: plan.wsObject, pins: [] })
        validIds = new Set((map.readable || []).map(x => `${x.kind}:${x.id}`))
      } catch { validIds = null }
    }
    const parsed = extractReadRequests(raw, { validIds })
    const invalidCitations = Array.isArray(meta.invalidCitations) ? meta.invalidCitations.map(String).filter(Boolean).slice(0, 20) : []
    let displayText = parsed.displayText || raw
    if (invalidCitations.length) {
      displayText += `\n\n> 未在来源中核实：回答里有 ${invalidCitations.length} 处引用编号不在本轮参考中，不能当作依据，请对照来源核对。`
    }
    // P2 深层核验：引文逐字核对 / 数字与页码核对 / 无来源的事实句；只检查「依据素材」段
    const verification = meta.skipVerify ? { ok: true, total: 0, regionChars: 0, quotes: [], numbers: [], uncitedFacts: [], unverifiedQuotes: [], unverifiedNumbers: [], note: '' } : verifyAnswerAgainstSources(displayText, plan.sources, { webRefs: Array.isArray(meta.webRefs) ? meta.webRefs : [] })
    if (!verification.ok) displayText += verification.note
    return {
      text: raw,
      displayText,
      requests: parsed.requests,
      requestQuestion: parsed.question || '',
      sources: plan.sources,
      invalidCitations,
      citationRetried: meta.retried === true,
      verification,
    }
  }
  return { text: raw, displayText: raw, sources: plan.sources }
}
