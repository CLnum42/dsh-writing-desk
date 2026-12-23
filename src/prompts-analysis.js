import { clip, oneLine, planningOf, findChapterIn } from './prompts-core.js'
import { flattenOutline, numberingOf, nodeTitle, scopeNodes, effectiveRequirement, countWords } from './outline.js'

export const AUDIT_CATEGORY_LABELS = {
  evidence: '论证与证据',
  structure: '结构衔接',
  language: '语言表达',
  citation: '引用',
  length: '篇幅',
}

const AUDIT_SYSTEM = `你是一位严谨的中文学术写作审稿人。请检查给出的章节草稿，找出最值得作者处理的问题；只提出有把握的问题，不要为了凑数而挑刺。
必须遵守以下规范：
1. 只输出 JSON，不要解释、不要代码块标记。格式：{"issues":[{"category":"evidence|structure|language|citation|length","quote":"…","problem":"…","suggestion":"…"}]}
2. category 只能取：evidence（论证与证据）、structure（结构衔接）、language（语言表达）、citation（引用）、length（篇幅）。
3. quote 必须是「待检查草稿」中逐字存在的连续原文（一句或一小段，不超过 80 个汉字），不要改写、不要省略、不要加省略号；无法逐字引用时不要输出该条。
4. problem 说明问题是什么（不超过 80 个汉字）；suggestion 给出具体可操作的修改方向（不超过 100 个汉字），不要替作者编造事实、文献或数据。
5. 最多 8 条，按严重程度从高到低排列；只检查草稿正文本身，不要检查挂接的笔记。`

/**
 * 本节 AI 检查的提示词：输入 = 当前章节正文 + 规划 / 写作要求 / 目标字数 + 挂接笔记摘录（仅作对照）。
 * 只读：结果由 parseAuditSuggestion 校验 quote 必须逐字出现在正文里，再交给客户端展示。
 */
export function buildAuditPrompt({ project, chapter, requirement, targetWords, draft, notes }) {
  const text = String(draft || '').trim()
  const clipped = text.length > 24000 ? clip(text, 24000) : text
  const planInfo = planningOf(chapter)
  const noteLines = (notes || []).slice(0, 8).map(n => `- ${n.title || '未命名笔记'}：${clip(oneLine(n.content), 160)}`).join('\n')
  const prompt = [
    `【项目名称】${project?.name || ''}`,
    `【当前章节】${(chapter && chapter.title) || '未命名章节'}\n目标字数：${Number(targetWords || (chapter && chapter.targetWords)) || 0} 字；当前正文：${countWords(text)} 字`,
    planInfo ? `【本节规划】（只作对照）${clip(oneLine(planInfo.text), 600)}` : '【本节规划】（未填写）',
    requirement ? `【写作要求】（只作对照）${clip(String(requirement).replace(/\s+/g, ' ').trim(), 300)}` : '【写作要求】（未填写）',
    noteLines ? `【本节挂接笔记摘录】（仅作对照，不是检查对象；不要要求作者引用未出现的文献）\n${noteLines}` : '',
    `【待检查草稿】\n${clipped}`,
    '【输出】只输出 JSON，对草稿中确有问题的地方逐条列出；没有问题则输出 {"issues":[]}。',
  ].filter(Boolean).join('\n\n')
  return { system: AUDIT_SYSTEM, prompt }
}

const AUDIT_CATEGORY_ALIASES = {
  evidence: 'evidence', argument: 'evidence', '论证': 'evidence', '论证与证据': 'evidence', logic: 'evidence',
  structure: 'structure', organization: 'structure', coherence: 'structure', '结构': 'structure', '结构衔接': 'structure',
  language: 'language', style: 'language', expression: 'language', '语言': 'language', '语言表达': 'language',
  citation: 'citation', citations: 'citation', reference: 'citation', '引用': 'citation',
  length: 'length', wordcount: 'length', '篇幅': 'length',
}

/**
 * 解析 AI 审稿结果：返回 [{ category, categoryLabel, quote, start, end, problem, suggestion }]。
 * 关键校验：quote 必须能在当前草稿里逐字找到（找不到的条目直接丢弃），位置由服务端计算，不信任模型给的位置。
 */
export function parseAuditSuggestion(text, draft) {
  const src = String(draft || '')
  let raw = String(text || '').trim()
  raw = raw.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim()
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  if (start < 0 || end <= start) throw new Error('模型返回的不是有效的 JSON 检查结果')
  let json
  try { json = JSON.parse(raw.slice(start, end + 1)) } catch { throw new Error('模型返回的检查结果不是有效的 JSON') }
  const arr = Array.isArray(json.issues) ? json.issues : Array.isArray(json.items) ? json.items : null
  if (!arr) throw new Error('模型返回的检查结果缺少 issues 列表')
  const out = []
  const seen = new Set()
  for (const item of arr) {
    if (!item || typeof item !== 'object') continue
    const catRaw = String(item.category || item.type || '').trim().toLowerCase()
    const category = AUDIT_CATEGORY_ALIASES[catRaw] || AUDIT_CATEGORY_ALIASES[String(item.category || '').trim()]
    if (!category) continue
    let quote = String(item.quote || item.excerpt || item.text || '').trim()
    quote = quote.replace(/^[\s"'“”‘’「」]+|[\s"'“”‘’「」]+$/g, '').slice(0, 120).trim()
    if (!quote) continue
    const idx = src.indexOf(quote)
    if (idx < 0) continue
    const problem = String(item.problem || item.issue || '').replace(/\s+/g, ' ').trim().slice(0, 200)
    const suggestion = String(item.suggestion || item.fix || '').replace(/\s+/g, ' ').trim().slice(0, 220)
    if (!problem && !suggestion) continue
    const key = `${category}|${idx}|${quote}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({
      category,
      categoryLabel: AUDIT_CATEGORY_LABELS[category],
      quote,
      start: idx,
      end: idx + quote.length,
      problem,
      suggestion,
    })
    if (out.length >= 8) break
  }
  return out
}

const RANK_SYSTEM = `你是学术写作的资料整理助手。你会拿到一个章节（标题、写作要求、计划条目）、项目大纲和挂在这一章材料里的若干条笔记。请判断每条笔记对「写这一章」的相关程度，从最相关到最不相关排序，并为每条给一句简短理由。
规则：
1. 只能调整顺序，不能新增、删除或改写笔记；每条编号必须恰好出现一次。
2. 理由不超过 25 个汉字，要具体指向这条笔记的内容与这一章 / 大纲的关系（例如「提供了霍译本双关处理的具体例证」），不要空话（避免只说"相关""有用"）。
3. 只输出 JSON，不要解释，不要代码块标记。格式：{"order":[{"i":1,"reason":"…"},…]}`

/** 某列（章节）「AI 相关性排序」的提示词（旧功能，接口保留兼容）；只排序 + 解释，不改章节关联、不改内容。 */
export function buildRankPrompt({ project, chapters, chapter, notes }) {
  const flat = flattenOutline(chapters || [])
  const nums = numberingOf(chapters || [])
  const outlineLines = flat
    .map(({ node, depth }) => {
      const req = node.requirement ? `：${clip(node.requirement, 80)}` : ''
      const target = node.targetWords ? `（目标 ${node.targetWords} 字）` : ''
      const num = nums.get(node.id)
      return `${'  '.repeat(depth)}- ${num ? num.number + ' ' : ''}${nodeTitle(node, depth)}${req}${target}`
    })
    .join('\n')
  let budget = 12000
  const blocks = []
  for (let i = 0; i < (notes || []).length; i++) {
    const n = notes[i]
    const src = n.source || {}
    const sourceBits = []
    if (src.page) sourceBits.push(`p.${src.page}`)
    if (n.kind === 'zotero-annotation') sourceBits.push('Zotero 批注')
    else if (n.kind === 'zotero-note') sourceBits.push('Zotero 笔记')
    else if (n.kind === 'file-block') sourceBits.push('文件段落')
    const head = `[${i + 1}] ${n.title || '未命名笔记'}${sourceBits.length ? `（${sourceBits.join('，')}）` : ''}`
    if (budget <= 0) { blocks.push(`${head}\n（超出篇幅预算，未附正文）`); continue }
    const body = clip(n.content, Math.min(500, budget))
    budget -= body.length
    blocks.push(`${head}\n${body}`)
  }
  const plan = Array.isArray(chapter && chapter.storyboard) ? chapter.storyboard : []
  const planLines = plan.slice(0, 20)
    .map((it, i) => `${i + 1}. ${clip(String((it && it.claim) || '').replace(/\s+/g, ' ').trim() || '（还没写主旨）', 60)}`)
    .join('\n')
  const chapterLines = [`【本章节】${(chapter && chapter.title) || '未命名章节'}`]
  const planInfo = planningOf(chapter)
  if (planInfo) {
    chapterLines.push(`【${planInfo.legacy ? '本章主旨' : '本章规划'}】${clip(oneLine(planInfo.text), 600)}`)
  }
  if (chapter && chapter.requirement) {
    chapterLines.push(`【本章写作要求】${clip(String(chapter.requirement).replace(/\s+/g, ' ').trim(), 200)}`)
  }
  const prompt = [
    `【项目名称】${project?.name || ''}`,
    chapterLines.join('\n'),
    planLines ? `【本章计划条目】\n${planLines}` : '【本章计划条目】（这一章还没有计划条目）',
    outlineLines ? `【全书大纲】\n${outlineLines}` : '【全书大纲】（还没有大纲，仅按本章节判断）',
    `【待排序笔记】（共 ${(notes || []).length} 条）\n${blocks.join('\n\n')}`,
    `【输出】只输出 JSON。`,
  ].join('\n\n')
  return { system: RANK_SYSTEM, prompt }
}

/** 解析 AI 排序：返回 [{ i, reason }]，i 为 1 起的笔记编号；没排到的按原顺序补在末尾。 */
export function parseRankSuggestion(text, count) {
  const n = Number(count) || 0
  if (n <= 0) return []
  let raw = String(text || '').trim()
  raw = raw.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim()
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  if (start < 0 || end <= start) throw new Error('模型返回的不是有效的 JSON 排序')
  let json
  try { json = JSON.parse(raw.slice(start, end + 1)) } catch { throw new Error('模型返回的排序不是有效的 JSON') }
  const arr = Array.isArray(json.order) ? json.order : Array.isArray(json.items) ? json.items : Array.isArray(json.ranking) ? json.ranking : null
  if (!arr) throw new Error('模型返回的排序缺少 order 列表')
  const out = []
  const seen = new Set()
  for (const item of arr) {
    let i = NaN
    let reason = ''
    if (typeof item === 'number') i = item
    else if (typeof item === 'string' && /^\d+$/.test(item.trim())) i = Number(item.trim())
    else if (item && typeof item === 'object') {
      i = Number(item.i ?? item.index ?? item.id)
      reason = String(item.reason ?? item.why ?? item.reasonText ?? '').replace(/\s+/g, ' ').trim().slice(0, 80)
    }
    if (!Number.isInteger(i) || i < 1 || i > n || seen.has(i)) continue
    seen.add(i)
    out.push({ i, reason })
  }
  if (!out.length) throw new Error('模型返回的排序无法解析（编号都不在范围内）')
  for (let i = 1; i <= n; i++) if (!seen.has(i)) out.push({ i, reason: '' })
  return out
}

/* ── 核心观点聚类（旧功能，设计稿 §5「✦ 生成核心观点」；接口保留兼容，② 已无 UI 入口） ── */

const INSIGHT_SYSTEM = `你是学术写作的资料整合助手。你会拿到一个章节（标题、规划、写作要求、已有计划条目）、项目大纲和挂在这一节的若干条笔记。
请把这些笔记整合成 K 条「核心观点」：每条观点用一句完整的话写出这一节要论证的判断，挂上支撑它的 2–4 条笔记（给笔记编号），再给一句理由说明这些笔记为什么支撑这条观点。
规则：
1. 只能使用给出的笔记：不能新增、编造笔记，也不能写出笔记里没有的事实；每条观点挂的笔记编号必须落在给定范围内。
2. 观点之间不要重复；按写作顺序排列（先背景 / 概念，再论点 / 证据，最后推进 / 转折）。
3. 「已有计划条目」里已经用过的笔记不要再单独成一条观点（可以顺带引用，但不要重复生成同一条观点）。
4. 观点不超过 60 个汉字，理由不超过 30 个汉字，要具体指向笔记内容，不要空话（避免只说"相关""有用"）。
5. 只输出 JSON，不要解释、不要代码块标记。格式：{"insights":[{"claim":"…","notes":[1,3],"reason":"…"},…]}`

/**
 * 「✦ 生成核心观点」的提示词：输入 = 本节点**汇总范围**的笔记（自身 + 后代，设计稿 §8.2）
 * + 本节点写作要求（自身没写就继承上级）+ 全书大纲标题 + 已有计划条目。
 * 输出由 parseInsightSuggestion 解析成 [{ claim, noteIdx, reason }]。
 */
export function buildInsightPrompt({ project, chapters, chapterId, notes, usedNoteIds }) {
  const list = notes || []
  const hit = (chapters || []).length ? findChapterIn(chapters, chapterId) : null
  const flat = flattenOutline(chapters || [])
  const nums = numberingOf(chapters || [])
  const outlineLines = flat
    .map(({ node, depth }) => {
      const req = node.requirement ? `：${clip(node.requirement, 80)}` : ''
      const num = nums.get(node.id)
      return `${'  '.repeat(depth)}- ${num ? num.number + ' ' : ''}${nodeTitle(node, depth)}${req}`
    })
    .join('\n')
  const used = usedNoteIds instanceof Set ? usedNoteIds : new Set(usedNoteIds || [])
  let budget = 12000
  const blocks = []
  for (let i = 0; i < list.length; i++) {
    const n = list[i]
    const src = n.source || {}
    const bits = []
    if (src.page) bits.push(`p.${src.page}`)
    if (n.kind === 'zotero-annotation') bits.push('Zotero 批注')
    else if (n.kind === 'zotero-note') bits.push('Zotero 笔记')
    else if (n.kind === 'file-block') bits.push('文件段落')
    if (used.has(n.id)) bits.push('已在计划条目里用过')
    const head = `[${i + 1}] ${n.title || '未命名笔记'}${bits.length ? `（${bits.join('，')}）` : ''}`
    if (budget <= 0) { blocks.push(`${head}\n（超出篇幅预算，未附正文）`); continue }
    const body = clip(n.content, Math.min(500, budget))
    budget -= body.length
    blocks.push(`${head}\n${body}`)
  }
  const eff = effectiveRequirement(chapters || [], chapterId)
  const chapterLines = [`【本章节】${(hit && hit.node.title) || '未命名章节'}`]
  const planInfo = planningOf(hit && hit.node)
  if (planInfo) chapterLines.push(`【${planInfo.legacy ? '本节主旨' : '本节规划'}】${clip(oneLine(planInfo.text), 600)}`)
  chapterLines.push(eff.requirement
    ? `【本节写作要求】${eff.inheritedFrom ? `（继承自「${eff.inheritedFrom.title || '未命名章节'}」）` : ''}${clip(String(eff.requirement).replace(/\s+/g, ' ').trim(), 200)}`
    : '【本节写作要求】（未填写）')
  const plan = hit && Array.isArray(hit.node.storyboard) ? hit.node.storyboard : []
  const planLines = plan.slice(0, 20)
    .map((it, i) => `${i + 1}. ${clip(String((it && it.claim) || '').replace(/\s+/g, ' ').trim() || '（还没写主旨）', 60)}`)
    .join('\n')
  const k = list.length < 4 ? '2–3' : list.length < 8 ? '3–4' : '4–6'
  const prompt = [
    `【项目名称】${project?.name || ''}`,
    chapterLines.join('\n'),
    planLines ? `【已有计划条目】\n${planLines}` : '【已有计划条目】（这一节还没有计划条目）',
    outlineLines ? `【全书大纲】\n${outlineLines}` : '【全书大纲】（还没有大纲）',
    `【待聚类笔记】（共 ${list.length} 条）\n${blocks.join('\n\n')}`,
    `【输出】生成 ${k} 条核心观点，只输出 JSON。`,
  ].join('\n\n')
  return { system: INSIGHT_SYSTEM, prompt }
}

/** 在大纲树里找节点（提示词只需要 node 与 depth；找不到时返回 null）。 */
export function parseInsightSuggestion(text, count) {
  const n = Number(count) || 0
  if (n <= 0) return []
  let raw = String(text || '').trim()
  raw = raw.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim()
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  if (start < 0 || end <= start) throw new Error('模型返回的不是有效的 JSON 核心观点')
  let json
  try { json = JSON.parse(raw.slice(start, end + 1)) } catch { throw new Error('模型返回的核心观点不是有效的 JSON') }
  const arr = Array.isArray(json.insights) ? json.insights : Array.isArray(json.items) ? json.items : Array.isArray(json.claims) ? json.claims : null
  if (!arr) throw new Error('模型返回的核心观点缺少 insights 列表')
  const out = []
  for (const item of arr) {
    if (!item || typeof item !== 'object') continue
    const claim = String(item.claim ?? item.point ?? item.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 120)
    if (!claim || out.some(o => o.claim === claim)) continue
    const rawNotes = Array.isArray(item.notes) ? item.notes : Array.isArray(item.noteIds) ? item.noteIds : item.note != null ? [item.note] : []
    const idx = []
    for (const v of rawNotes) {
      const i = typeof v === 'number' ? v : Number(String(v).trim())
      if (!Number.isInteger(i) || i < 1 || i > n || idx.includes(i)) continue
      idx.push(i)
      if (idx.length >= 4) break
    }
    if (!idx.length) continue
    const reason = String(item.reason ?? item.why ?? '').replace(/\s+/g, ' ').trim().slice(0, 80)
    out.push({ claim, noteIdx: idx, reason })
    if (out.length >= 6) break
  }
  if (!out.length) throw new Error('模型返回的核心观点无法解析（没有一条挂上有效笔记）')
  return out
}
