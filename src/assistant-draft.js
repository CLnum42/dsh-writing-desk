/**
 * P2：起草本节（两步：结构提案 → 初稿）。纯函数：材料装配 / 提示词 / 解析；模型调用在路由层。
 *
 * - 规划里链接的笔记 / 批注 / 对话（note_ref / anno_ref / chat_ref）作为「要用的材料」精读随附；
 *   初稿正文不照搬这些链接标签，只沿用作者已确认的结构与文献池引用 key；
 * - 结构提案必须标出「缺材料」的段落；解析容错：模型没按 JSON 输出时降级为纯文本提案，不假装成功。
 */
import { flattenOutline } from './outline.js'
import { notePreviewText } from './util.js'
import { cleanLabel, cleanText, planPlainOf } from './assistant-retrieval-index.js'
import { isAnnotationNote, isLegacyAnnotationNote, annotationEntriesOf, findAnnotationEntry } from './note-annotations.js'
import { applyWritingLanguageSystem, writingLanguageContextLine } from './shared/writing-language.js'

const DRAFT_PLAN_MAX_CHARS = 12000
export const DRAFT_LINKED_NOTE_CHARS = 6000
const DRAFT_LINKED_ANNO_CHARS = 3000
const DRAFT_LINKED_CHAT_CHARS = 1500
const DRAFT_LINKED_LIMIT = 16
const DRAFT_OUTPUT_MAX_CHARS = 60000

function fail(status, message) { return Object.assign(new Error(message), { status }) }

/** 校验起草请求：{ stage:'structure'|'draft', chapterId, structure?, mode?:'append'|'replace', instruction? }。 */
export function normalizeDraftRequest(body) {
  const b = body && typeof body === 'object' ? body : {}
  const stage = b.stage === 'draft' ? 'draft' : 'structure'
  const chapterId = String(b.chapterId || '').trim().slice(0, 120)
  if (!chapterId) throw fail(400, '请先选择要起草的章节')
  const mode = b.mode === 'replace' ? 'replace' : 'append'
  const instruction = cleanText(b.instruction).trim().slice(0, 2000)
  const structure = b.structure && typeof b.structure === 'object' ? b.structure : null
  return { stage, chapterId, mode, instruction, structure }
}

function notePlain(note) {
  try { return cleanText(notePreviewText(note && note.content, Infinity)) } catch { return cleanText(note && note.content) }
}

/** 遍历规划 Doc，收集 note_ref / anno_ref / chat_ref 指向的 id（保持出现顺序、去重）。 */
function linkedIdsOf(node) {
  const out = { note: [], anno: [], chat: [] }
  const seen = new Set()
  const walk = n => {
    if (!n || typeof n !== 'object') return
    const t = n.type
    const a = n.attrs && typeof n.attrs === 'object' ? n.attrs : {}
    if (t === 'note_ref' && a.noteId) { const k = `note|${a.noteId}`; if (!seen.has(k)) { seen.add(k); out.note.push(String(a.noteId)) } }
    if (t === 'anno_ref' && a.noteId) {
      const annotationId = a.annotationId ? String(a.annotationId) : ''
      const k = `anno|${a.noteId}|${annotationId}`
      if (!seen.has(k)) { seen.add(k); out.anno.push({ noteId: String(a.noteId), annotationId }) }
    }
    if (t === 'chat_ref' && a.chatId) { const k = `chat|${a.chatId}`; if (!seen.has(k)) { seen.add(k); out.chat.push(String(a.chatId)) } }
    for (const c of Array.isArray(n.content) ? n.content : []) walk(c)
  }
  walk(node && node.planDoc)
  if (node && node.planDoc == null && node.plan) {
    const s = String(node.plan)
    for (const m of s.matchAll(/\[\[(note|anno|chat):([A-Za-z0-9_-]+)/g)) {
      const key = `${m[1]}|${m[2]}`
      if (seen.has(key)) continue
      seen.add(key)
      out[m[1]].push(m[1] === 'anno' ? { noteId: m[2], annotationId: '' } : m[2])
    }
  }
  return out
}

/**
 * 装配起草材料：目标章节、规划正文、写作要求 / 目标字数、规划里链接到的笔记 / 批注 / 历史对话（精读，按上限截断）。
 * 返回 null 表示章节不存在。
 */
export function collectDraftMaterials(store, data, chapterId) {
  const flat = flattenOutline((data && data.chapters) || [])
  const hit = flat.find(x => x.node && String(x.node.id) === chapterId)
  if (!hit) return null
  const node = hit.node
  const notes = Array.isArray(data && data.notes) ? data.notes : []
  const sessions = Array.isArray(data && data.sessions) ? data.sessions : []
  const planText = cleanText(planPlainOf(node)).trim()
  const linked = []
  const missingLinked = []
  const ids = linkedIdsOf(node)
  const push = (kind, id, title, raw, cap) => {
    if (linked.length >= DRAFT_LINKED_LIMIT) return
    const text = cleanText(raw).trim()
    if (!text) { missingLinked.push({ kind, id }); return }
    const cut = text.slice(0, cap)
    linked.push({ kind, id, title: cleanLabel(title, 120) || id, text: cut, chars: cut.length, sourceChars: text.length, truncated: text.length > cut.length })
  }
  for (const id of ids.note) {
    const note = notes.find(n => n && String(n.id) === id)
    if (!note) { missingLinked.push({ kind: 'note', id }); continue }
    push('note', id, note.title || '笔记', notePlain(note), DRAFT_LINKED_NOTE_CHARS)
  }
  for (const ref of ids.anno) {
    // 新插入的 anno_ref：noteId 指向批注笔记 + annotationId 指向其中一条；旧节点只有 noteId（旧逐条批注笔记 id）
    const fallback = findAnnotationEntry(notes, ref.annotationId)
    const note = notes.find(n => n && String(n.id) === ref.noteId) || (fallback && fallback.note) || null
    if (!note) { missingLinked.push({ kind: 'annotation', id: ref.annotationId || ref.noteId }); continue }
    let text = notePlain(note)
    let title = note.title || '批注'
    let id = ref.noteId
    if (isAnnotationNote(note) && ref.annotationId) {
      const entry = annotationEntriesOf(note).find(e => e && e.annotationId === ref.annotationId)
      if (entry) {
        const parts = [entry.quote || '']
        if (entry.comment && !String(entry.quote || '').includes(entry.comment)) parts.push(`批注：${entry.comment}`)
        if (Array.isArray(entry.tags) && entry.tags.length) parts.push(`标签：${entry.tags.join('、')}`)
        text = cleanText(parts.filter(Boolean).join('\n'))
        title = `${note.title || '批注'}${entry.page ? ` · p.${entry.page}` : ''}`
        id = entry.annotationId
      }
    } else if (ref.annotationId) {
      id = ref.annotationId
    } else if (isLegacyAnnotationNote(note)) {
      id = String(note.id)
    }
    push('annotation', id, title, text, DRAFT_LINKED_ANNO_CHARS)
  }
  for (const id of ids.chat) {
    const session = sessions.find(x => x && String(x.id) === id)
    if (!session) { missingLinked.push({ kind: 'chat', id }); continue }
    const text = (Array.isArray(session.messages) ? session.messages : [])
      .filter(m => m && (m.role === 'user' || m.role === 'assistant') && String(m.content || '').trim())
      .map(m => `${m.role === 'user' ? '作者' : '助手'}：${String(m.content).trim()}`).join('\n')
    push('chat', id, `对话 · ${session.title || '新对话'}`, text, DRAFT_LINKED_CHAT_CHARS)
  }
  return {
    chapterId, chapterTitle: cleanLabel(node.title, 120) || chapterId,
    requirement: cleanText(node.requirement).trim().slice(0, 1000),
    targetWords: Math.max(0, Math.round(Number(node.targetWords) || 0)),
    planText: planText.slice(0, DRAFT_PLAN_MAX_CHARS), planChars: planText.length,
    currentDraft: cleanText(node.draft), linked, missingLinked,
  }
}

/** 起草检索用的查询串（规划正文 + 链接材料标题 + 写作要求），交给检索在文献池 / 全项目里找可引材料。 */
export function draftQueryOf(mats) {
  const bits = [mats.planText.slice(0, 600), mats.chapterTitle, mats.requirement]
  for (const l of (mats.linked || []).slice(0, 6)) bits.push(l.title)
  return bits.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim().slice(0, 1200)
}

function refsBlock(refs) {
  const list = Array.isArray(refs) ? refs : []
  if (!list.length) return '（没有检索到可引的文献 / 素材片段；不要编造引用编号）'
  return list.map((r, i) => `[R${i + 1}] ${cleanLabel(r.title || r.sourceId || '来源', 120)} · ${cleanLabel(r.locator || '', 80)}\n${String(r.excerpt || '').slice(0, 800)}`).join('\n\n')
}

function linkedBlock(linked) {
  const list = Array.isArray(linked) ? linked : []
  if (!list.length) return '（规划里没有链接到笔记 / 批注 / 对话）'
  return list.map((l, i) => `【M${i + 1}】${l.kind === 'note' ? '笔记' : l.kind === 'annotation' ? '批注' : '历史对话'} · ${l.title}${l.truncated ? `（共 ${l.sourceChars} 字，仅提供前 ${l.chars} 字）` : ''}\n${l.text}`).join('\n\n')
}

/** 第一步：结构提案提示词。 */
export function buildStructurePrompt({ projectTitle = '', project = null, mats, refs = [], instruction = '' } = {}) {
  const system = `你是学术写作助手的结构编辑。只依据给出的「规划」「规划链接的材料」「本轮检索片段」提出这一节的结构提案；不得引用未提供的内容，不得编造 [R#] 编号或文献 key。
- 输出一个 JSON 对象，不要解释、不要 Markdown 代码围栏：
{"sections":[{"order":1,"heading":"本段主题","points":["本段要写的要点"],"materials":["M1 / R2 等拟用材料编号"],"citations":["文献池 key（只在确认是文献池里的 key 时填写，否则留空数组）"],"missing":false,"missingNote":""}],"notes":"总体思路（≤300字）"}
- 规划里只有一句话、缺少对应素材支撑的段落，必须 missing:true 并在 missingNote 写清缺什么材料。
- 段落顺序按论证逻辑重排，不必照抄规划原文；materials 只能填上面列出的 M# / R# 编号。`
  const prompt = `【项目】${projectTitle || '未命名项目'}
【目标章节】${mats.chapterTitle}${mats.targetWords ? `（目标约 ${mats.targetWords} 字）` : ''}
【写作要求】${mats.requirement || '（未填写）'}
【本节规划（作者原文）】
${mats.planText || '（规划为空；请只按写作要求提出结构提案，并把缺少材料处标出来）'}
【规划链接的材料】
${linkedBlock(mats.linked)}
【本轮检索片段（可引依据）】
${refsBlock(refs)}
${instruction ? `【作者的补充要求】\n${instruction}\n` : ''}
请输出结构提案 JSON。

${writingLanguageContextLine(project)}`
  return { system: applyWritingLanguageSystem(system, project), prompt }
}

function parseJsonLoose(raw) {
  let s = String(raw || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim()
  const a = s.indexOf('{')
  const b = s.lastIndexOf('}')
  if (a < 0 || b <= a) return null
  try { return JSON.parse(s.slice(a, b + 1)) } catch { return null }
}

/** 解析结构提案：段落字段归一化；标出 missing 数量；不是 JSON 时降级为单段文本提案并标 needsReview。 */
export function parseStructureProposal(raw, refCount = 0) {
  const json = parseJsonLoose(raw)
  const sections = []
  if (json && Array.isArray(json.sections)) {
    for (const s of json.sections.slice(0, 40)) {
      if (!s || typeof s !== 'object') continue
      const heading = cleanLabel(s.heading, 120)
      const points = (Array.isArray(s.points) ? s.points : []).map(x => cleanLabel(x, 300)).filter(Boolean).slice(0, 12)
      if (!heading && !points.length) continue
      const materials = (Array.isArray(s.materials) ? s.materials : []).map(x => cleanLabel(x, 20)).filter(x => /^[MR]\d+$/i.test(x))
        .map(x => x.toUpperCase()).filter(x => x[0] !== 'R' || Number(x.slice(1)) <= refCount).slice(0, 12)
      const missing = s.missing === true || !!cleanLabel(s.missingNote, 200)
      sections.push({
        order: sections.length + 1, heading: heading || `第 ${sections.length + 1} 段`, points,
        materials, citations: (Array.isArray(s.citations) ? s.citations : []).map(x => cleanLabel(x, 80)).filter(Boolean).slice(0, 12),
        missing, missingNote: missing ? (cleanLabel(s.missingNote, 240) || '规划里缺少对应素材支撑') : '',
      })
    }
  }
  if (!sections.length) {
    return { sections: [], notes: cleanText(raw).trim().slice(0, 2000), missingCount: 0, needsReview: true, parsed: false }
  }
  return { sections, notes: cleanLabel(json.notes, 600), missingCount: sections.filter(s => s.missing).length, needsReview: false, parsed: true }
}

/** 第二步：初稿提示词（以作者确认后的结构为准）。 */
export function buildWorkDraftPrompt({ projectTitle = '', project = null, mats, refs = [], structure = null, mode = 'append', instruction = '' } = {}) {
  const structureText = structure && Array.isArray(structure.sections) && structure.sections.length
    ? structure.sections.map((s, i) => `${i + 1}. ${s.heading}${(s.points || []).length ? `：${(s.points || []).join('；')}` : ''}${(s.materials || []).length ? `（拟用材料：${(s.materials || []).join('、')}）` : ''}`).join('\n')
    : (mats.planText || '（无结构，只按写作要求起草）')
  const system = `你是学术写作助手的起草员。按作者已确认的结构，只依据「规划链接的材料」与「本轮检索片段」写这一节的正文初稿；材料没有的内容不要补，不要编造事实、年份、页码或引文。
- 不要照搬笔记链接标签、chat_ref 或 [M#] 标记；正文里不要出现 [R#]、[[note:…]] 这类标记，依据编号放在 JSON 的 evidence 字段里。
- 只输出一个 JSON 对象，不要解释、不要 Markdown 代码围栏：
{"paragraphs":[{"text":"段落正文（纯文本或轻 Markdown，不含引用标记）","evidence":["R1","M2"]}],"missing":[{"paragraph":2,"note":"这一段材料不足，需要作者补充"}],"notes":"≤200字"}
- evidence 只能填上面列出的 R# / M# 编号；没有依据的段落 evidence 留空数组，并在 missing 里说明。`
  const prompt = `【项目】${projectTitle || '未命名项目'}
【目标章节】${mats.chapterTitle}${mats.targetWords ? `（目标约 ${mats.targetWords} 字）` : ''}
【写作要求】${mats.requirement || '（未填写）'}
【作者确认的结构】
${structureText}
【规划链接的材料】
${linkedBlock(mats.linked)}
【本轮检索片段】
${refsBlock(refs)}
【现有正文】${mode === 'append' && String(mats.currentDraft || '').trim() ? '已有正文；本次只写后续内容，不要重复已写部分。' : (String(mats.currentDraft || '').trim() ? '已有正文；本次将整节重写（作者已确认）。' : '本章还没有正文。')}
${instruction ? `【作者的补充要求】\n${instruction}\n` : ''}
请输出初稿 JSON。所有 paragraphs[].text 正文段落必须使用该语言撰写（evidence 编号与 JSON 键名不变）。

${writingLanguageContextLine(project)}`
  return { system: applyWritingLanguageSystem(system, project), prompt }
}

/** 解析初稿：段落 + 依据编号；不是 JSON 时把模型输出当纯文本初稿（标 needsReview）。 */
export function parseWorkDraft(raw, refCount = 0) {
  const json = parseJsonLoose(raw)
  const paras = []
  const missing = []
  if (json && Array.isArray(json.paragraphs)) {
    for (const p of json.paragraphs.slice(0, 60)) {
      if (!p || typeof p !== 'object') continue
      const text = cleanText(p.text).trim()
      if (!text) continue
      const evidence = (Array.isArray(p.evidence) ? p.evidence : []).map(x => cleanLabel(x, 20)).filter(x => /^[MR]\d+$/i.test(x))
        .map(x => x.toUpperCase()).filter(x => x[0] !== 'R' || Number(x.slice(1)) <= refCount).slice(0, 12)
      paras.push({ text: text.slice(0, 6000), evidence })
    }
    for (const m of (Array.isArray(json.missing) ? json.missing : []).slice(0, 20)) {
      if (!m || typeof m !== 'object') continue
      const note = cleanLabel(m.note, 240)
      if (note) missing.push({ paragraph: Math.max(0, Math.floor(Number(m.paragraph) || 0)), note })
    }
  }
  let text = paras.map(p => p.text).join('\n\n').trim()
  let parsed = true
  if (!text) {
    // 降级：模型没给 JSON 就把原文当正文，但不冒充结构化结果
    text = cleanText(raw).replace(/^```[a-z]*\s*/i, '').replace(/```\s*$/i, '').trim().slice(0, DRAFT_OUTPUT_MAX_CHARS)
    parsed = false
    return { paragraphs: text ? [{ text, evidence: [] }] : [], text: text.slice(0, DRAFT_OUTPUT_MAX_CHARS), missing: [], notes: '', parsed, needsReview: true }
  }
  return { paragraphs: paras, text: text.slice(0, DRAFT_OUTPUT_MAX_CHARS), missing, notes: cleanLabel(json.notes, 300), parsed, needsReview: false }
}