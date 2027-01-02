import { clip, oneLine, planningOf, briefRef, findChapterIn, gatherScopeMaterials } from './prompts-core.js'
import { flattenOutline, numberingOf, nodeTitle, effectiveRequirement, countWords } from './outline.js'
import { notePreviewText } from './util.js'
import { extractLlmJsonObject, stripLlmCodeFence } from './shared/llm-json.js'
import { projectWritingLanguage, writingLanguageContextLine } from './shared/writing-language.js'

export function outlinePathEntries(chapters) {
  const flat = flattenOutline(chapters || [])
  const nums = numberingOf(chapters || [])
  const stack = []
  return flat.map(({ node, depth }) => {
    stack.length = depth
    stack[depth] = nodeTitle(node, depth)
    const num = nums.get(node.id)
    const path = stack.slice(0, depth + 1).join(' / ')
    const number = num ? num.number : ''
    return { node, depth, number, path, label: `${number ? number + ' ' : ''}${path}` }
  })
}

const PLAN_SYSTEM = `你是一位严谨的中文学术写作规划助手。请根据项目大纲、当前节点的写作要求、现有规划与关联笔记 / 文献，为当前节点写一份可直接交给作者修改的写作规划。
必须遵守以下规范：
1. 只输出规划稿本身（Markdown）：不要输出章节标题，不要写正文成稿，不要输出解释或前言。可用小标题、编号列表或短段落，建议交代：本节要回答的问题 / 核心论点、展开顺序（分几层论证）、每一层拟使用哪些已挂材料或文献、需要补充的材料或存疑。
2. 只能使用输入里真实存在的笔记与文献：提到某条笔记时用其标题指代，不得编造其内容；不得编造作者、年份、页码、数据或未列出的文献。
3. 只有在需要标出引用位置时才使用 [[cite:文献键]]，文献键必须来自【可用文献】；不要把规划写成引文堆砌。
4. 规划要受本节写作要求与目标字数约束；篇幅控制在 300–900 字（目标字数很少时可更短）。
5. 不要重复其他章节的规划；不要写「本文将……」之类空话。`

/** 根据材料生成本节规划（只读返回规划文本 + 上下文清单）；客户端预览确认后才写入 planDoc。 */
const PLAN_SYSTEM_EN = `You are a rigorous academic writing planner for an English manuscript. Based on the outline, section requirement, current plan, linked notes, and allowed references, write an actionable writing plan for the author to revise.
Rules:
1. Output only the planning text in Markdown: no section heading line, no full manuscript prose, no explanation or code fence. You may use short subheadings, numbered lists, or brief paragraphs covering the research question / argument, sequence of reasoning, which linked materials or citations to use, and gaps to verify.
2. Write the entire plan in English, even when requirements or notes are in Chinese. Keep note titles and [[cite:KEY]] identifiers exact when referring to materials; never invent sources, facts, or page numbers.
3. Respect the section requirement and target length. Keep the plan concise (about 200–500 English words, shorter when the target is small).`

export function buildPlanPrompt({ project, chapters, chapterId, notes, allowedRefs, instruction }) {
  const isEn = projectWritingLanguage(project) === 'en'
  const hit = findChapterIn(chapters || [], chapterId)
  if (!hit) throw new Error('未找到章节')
  const chapter = hit.node
  const entries = outlinePathEntries(chapters || [])
  const cur = entries.find(x => x.node.id === chapterId)
  const outlineLines = entries
    .map(x => `${'  '.repeat(x.depth)}${x.node.id === chapterId ? '▶ ' : '- '}${x.label}${x.node.targetWords ? `（目标 ${x.node.targetWords} 字）` : ''}${planningOf(x.node) ? '｜已有规划' : ''}`)
    .join('\n')
  const eff = effectiveRequirement(chapters || [], chapterId)
  const planInfo = planningOf(chapter)
  const gathered = gatherScopeMaterials({
    project, chapters, chapterId, notes,
    titleOnlyNotice: '【未送入正文的笔记（仅标题，不要臆造内容）】',
    scopeLineOf: (total, sent, titled) => `（本节及下级共 ${total} 条笔记；已送入 ${sent} 条笔记${titled ? `，另有 ${titled} 条仅列标题` : ''}）`,
  })
  // 已从 Zotero 移出的文献（status:'missing'）不作为可用文献给出，避免规划里写进查不到的引用键
  const refs = (Array.isArray(allowedRefs) ? allowedRefs : []).filter(r => r && typeof r === 'object' && r.status !== 'missing')
  const refBlock = refs.length ? refs.slice(0, 40).map(r => briefRef(r)).join('\n') : '（无可用文献）'
  const reqLine = eff.requirement
    ? `【写作要求】${eff.inheritedFrom ? `（继承自「${eff.inheritedFrom.title || '未命名章节'}」，本节可覆盖）` : ''}${String(eff.requirement).trim()}`
    : '【写作要求】（未填写）'
  const prompt = [
    `【项目名称】${project?.name || ''}`,
    writingLanguageContextLine(project),
    `【全书大纲】\n${outlineLines}`,
    `【当前节点】${cur ? cur.path : (chapter.title || '未命名章节')}\n${isEn ? `目标长度：${chapter.targetWords || 0} words` : `目标字数：${chapter.targetWords || 0} 字`}\n${reqLine}\n【现有规划】${planInfo ? clip(oneLine(planInfo.text), 1200) : '（未填写）'}`,
    instruction ? `【作者补充要求】${clip(String(instruction).trim(), 500)}` : '',
    `【本节及下级的关联笔记】${gathered.scopeLine}\n${gathered.blocks.length ? gathered.blocks.join('\n\n') : '（无）'}`,
    `【可用文献】\n${refBlock}`,
    `【输出要求】只输出「${chapter.title || '当前节点'}」的规划稿 Markdown（不是正文），不要输出标题行、参考文献、解释或前言。`,
  ].filter(Boolean).join('\n\n')
  return {
    system: isEn ? PLAN_SYSTEM_EN : PLAN_SYSTEM,
    prompt,
    stats: {
      ...gathered.stats,
      reqNodes: entries.length,
      inheritedRequirement: !!eff.inheritedFrom,
      planIncluded: !!planInfo,
      requirementIncluded: !!eff.requirement,
      refsTotal: refs.length,
      targetWords: Number(chapter.targetWords) || 0,
      existingPlanChars: planInfo ? String(planInfo.text || '').length : 0,
    },
  }
}

/** 规划稿输出清洗：去代码块围栏、去最外层多余空行；空内容抛出可读错误。 */
export function parsePlanText(raw) {
  let text = stripLlmCodeFence(raw, 'markdown')
  if (!text) throw new Error('模型没有返回可用的规划内容，请重试')
  if (text.length > 20000) text = text.slice(0, 20000)
  return text
}

/* ── ② 检查大纲与材料（只读） ── */

export const OUTLINE_AUDIT_KIND_LABELS = {
  'empty-material': '缺少材料',
  'misplaced-note': '笔记可能挂错',
  'duplicate-topic': '相邻主题重复',
  'plan-requirement': '规划偏离要求',
  'structure-logic': '结构与逻辑',
  'material-coverage': '材料覆盖',
  'length-balance': '篇幅与平衡',
  'actionable-suggestion': '可执行建议',
}

const OUTLINE_AUDIT_SYSTEM = `你是一位严谨的学术写作大纲审查助手。请检查项目大纲的结构逻辑、材料覆盖、篇幅平衡，以及主题重复、材料与章节是否匹配、章节规划是否偏离写作要求。
必须遵守以下规范：
1. 只输出 JSON，不要解释、不要代码块标记。格式：{"issues":[{"kind":"…","chapterId":"…","noteId":"…","relatedChapterId":"…","problem":"…","suggestion":"…"}]}
2. kind 只能取以下七种（全部只读建议，不自动改字、不改结构）：
   - structure-logic：论点是否清楚、章节顺序、层次是否平坦、上下节衔接有问题；给出 chapterId。
   - material-coverage：要点缺材料支撑，或挂载笔记未被任何要点引用；给出 chapterId（可带 noteId）。
   - length-balance：某些节规划过少或过多、篇幅明显失衡；给出 chapterId。
   - actionable-suggestion：给出具体改动方向与定位入口（指向 chapterId），不得要求删除、合并或移动章节。
   - misplaced-note：某条已挂笔记与所在章节主题 / 规划不符，或显然更适合另一章；必须给出 chapterId 与 noteId（笔记只能取输入里真实出现且带 [noteId] 的）。
   - duplicate-topic：相邻或不同章节主题、规划高度重复；必须给出 chapterId 与 relatedChapterId。
   - plan-requirement：本章规划偏离写作要求、目标字数或与全书主题不符；给出 chapterId。
3. chapterId / relatedChapterId 必须逐字取自输入里的章节 id，不得编造；noteId 必须逐字取自输入。
4. 章节结构问题只给建议，提示作者在左栏调整；不得直接给出改写后的整节文本。
5. 只报有把握的问题，宁缺毋滥；problem 不超过 80 个汉字，suggestion 不超过 100 个汉字。最多 14 条，按重要程度排序。`

/** 大纲与材料检查提示词：附全文大纲（含规划、要求、已挂笔记摘录）供语义检查；确定性空材料项由服务端另算。 */
export function buildOutlineAuditPrompt({ project, chapters, notes }) {
  const entries = outlinePathEntries(chapters || [])
  const notesById = new Map((notes || []).map(n => [n.id, n]))
  let budget = 22000
  const blocks = []
  for (const x of entries) {
    const eff = effectiveRequirement(chapters || [], x.node.id)
    const planInfo = planningOf(x.node)
    const ownIds = Array.isArray(x.node.noteIds) ? x.node.noteIds : []
    const lines = [`## [${x.node.id}] ${x.label}${x.node.targetWords ? `（目标 ${x.node.targetWords} 字）` : ''}`]
    lines.push(planInfo ? `规划：${clip(oneLine(planInfo.text), 360)}` : '规划：（未填写）')
    lines.push(eff.requirement ? `写作要求${eff.inheritedFrom ? '（继承）' : ''}：${clip(oneLine(eff.requirement), 220)}` : '写作要求：（未填写）')
    if (ownIds.length) {
      lines.push('已挂笔记：')
      for (const nid of ownIds) {
        const n = notesById.get(nid)
        if (!n) continue
        if (budget <= 0) { lines.push(`- [${nid}] ${n.title || '未命名笔记'}（超出篇幅预算，未附摘录）`); continue }
        const preview = clip(oneLine(n.content), Math.min(160, budget))
        budget -= preview.length
        lines.push(`- [${nid}] ${n.title || '未命名笔记'}：${preview}`)
      }
    } else {
      lines.push('已挂笔记：（无）')
    }
    blocks.push(lines.join('\n'))
  }
  const prompt = [
    `【项目名称】${project?.name || ''}`,
    '【审查任务】从四个维度给出只读建议：1）结构与逻辑（论点、顺序、层次、衔接）；2）材料覆盖（缺材料支撑、挂载笔记未被引用）；3）篇幅与平衡（规划过少 / 过多）；4）主题重复、笔记挂错与规划偏离要求。章节结构问题只建议，提醒作者在左栏调整，不要给出整节改写稿。没有挂材料的章节服务端会另行检查，这里不必重复。',
    `【大纲与已挂材料】\n${blocks.join('\n\n')}`,
    '【输出】只输出 JSON。',
  ].join('\n\n')
  return { system: OUTLINE_AUDIT_SYSTEM, prompt }
}

const OUTLINE_AUDIT_KIND_ALIASES = {
  'misplaced-note': 'misplaced-note', misplaced: 'misplaced-note', wrongmaterial: 'misplaced-note', 'wrong-material': 'misplaced-note', '材料不符': 'misplaced-note', '挂错材料': 'misplaced-note',
  'duplicate-topic': 'duplicate-topic', duplicate: 'duplicate-topic', overlap: 'duplicate-topic', '主题重复': 'duplicate-topic', '相邻重复': 'duplicate-topic',
  'plan-requirement': 'plan-requirement', deviation: 'plan-requirement', 'requirement-deviation': 'plan-requirement', '规划偏离': 'plan-requirement', '偏离要求': 'plan-requirement',
  'structure-logic': 'structure-logic', structure: 'structure-logic', logic: 'structure-logic', '结构逻辑': 'structure-logic', '结构与逻辑': 'structure-logic',
  'material-coverage': 'material-coverage', coverage: 'material-coverage', '材料覆盖': 'material-coverage',
  'length-balance': 'length-balance', balance: 'length-balance', '篇幅平衡': 'length-balance', '篇幅与平衡': 'length-balance',
  'actionable-suggestion': 'actionable-suggestion', action: 'actionable-suggestion', '可执行建议': 'actionable-suggestion',
}

/** 解析大纲检查结果并校验 ID：章节 / 笔记必须真实存在，挂错笔记必须真的挂在该章。 */
export function parseOutlineAuditSuggestion(text, { chapters, notes }) {
  const entries = outlinePathEntries(chapters || [])
  const chapterIds = new Set(entries.map(x => x.node.id))
  const noteById = new Map((notes || []).map(n => [n.id, n]))
  const linkedChapterIds = noteId => entries.filter(x => (x.node.noteIds || []).includes(noteId)).map(x => x.node.id)
  const json = extractLlmJsonObject(text, '模型返回的不是有效的 JSON 检查结果', '模型返回的检查结果不是有效的 JSON')
  const arr = Array.isArray(json.issues) ? json.issues : Array.isArray(json.items) ? json.items : null
  if (!arr) throw new Error('模型返回的检查结果缺少 issues 列表')
  const out = []
  const seen = new Set()
  for (const item of arr) {
    if (!item || typeof item !== 'object') continue
    const kindRaw = String(item.kind || item.type || item.category || '').trim().toLowerCase()
    const kind = OUTLINE_AUDIT_KIND_ALIASES[kindRaw] || OUTLINE_AUDIT_KIND_ALIASES[String(item.kind || '').trim()]
    if (!kind) continue
    let chapterId = String(item.chapterId || '').trim()
    const relatedChapterId = String(item.relatedChapterId || item.otherChapterId || '').trim()
    const noteId = String(item.noteId || '').trim()
    if (!chapterIds.has(chapterId)) continue
    if (kind === 'misplaced-note') {
      const n = noteById.get(noteId)
      if (!n) continue
      const linked = linkedChapterIds(noteId)
      if (!linked.includes(chapterId)) continue
      if (linked.length < 2 && entries.length < 2) continue
    } else if (kind === 'duplicate-topic') {
      if (!chapterIds.has(relatedChapterId) || relatedChapterId === chapterId) continue
    } else if (kind === 'plan-requirement') {
      const hit = entries.find(x => x.node.id === chapterId)
      if (!hit) continue
      const hasReq = !!(effectiveRequirement(chapters || [], chapterId).requirement || '').trim()
      const hasPlan = !!(planningOf(hit.node) || String(hit.node.title || '').trim())
      if (!hasReq || !hasPlan) continue
    }
    const problem = String(item.problem || item.issue || '').replace(/\s+/g, ' ').trim().slice(0, 200)
    const suggestion = String(item.suggestion || item.fix || '').replace(/\s+/g, ' ').trim().slice(0, 220)
    if (!problem && !suggestion) continue
    const key = `${kind}|${chapterId}|${noteId}|${relatedChapterId}|${problem}`
    if (seen.has(key)) continue
    seen.add(key)
    const hit = entries.find(x => x.node.id === chapterId)
    out.push({
      kind,
      label: OUTLINE_AUDIT_KIND_LABELS[kind],
      chapterId,
      chapterTitle: hit ? hit.node.title : '',
      ...(kind === 'misplaced-note' ? { noteId, noteTitle: noteById.get(noteId).title || '未命名笔记' } : {}),
      ...(kind === 'duplicate-topic' ? {
        relatedChapterId,
        relatedChapterTitle: (entries.find(x => x.node.id === relatedChapterId) || {}).node?.title || '',
      } : {}),
      problem,
      suggestion,
    })
    if (out.length >= 10) break
  }
  return out
}

/* ── ④ 全文统稿（按预算分章局部扫描 + 跨章一致性） ── */

export const MANUSCRIPT_CATEGORY_LABELS = {
  cohesion: '章节衔接',
  duplication: '重复与矛盾',
  terminology: '术语与人名统一',
  planning: '规划完成度',
  citation: '引用与文献',
  structure: '结构完整性',
}

const MANUSCRIPT_CATEGORY_ALIASES = {
  cohesion: 'cohesion', transition: 'cohesion', coherence: 'cohesion', '衔接': 'cohesion', '章节衔接': 'cohesion',
  duplication: 'duplication', repetition: 'duplication', consistency: 'duplication', contradiction: 'duplication', '重复': 'duplication', '重复与矛盾': 'duplication',
  terminology: 'terminology', terms: 'terminology', names: 'terminology', '术语': 'terminology', '术语与人名统一': 'terminology',
  planning: 'planning', plan: 'planning', completeness: 'planning', coverage: 'planning', '规划': 'planning', '规划完成度': 'planning',
  citation: 'citation', citations: 'citation', references: 'citation', '引用': 'citation', '引用与文献': 'citation',
  structure: 'structure', length: 'structure', balance: 'structure', empty: 'structure', '结构': 'structure', '结构完整性': 'structure',
}

const MANUSCRIPT_LOCAL_SYSTEM = `你是一位严谨的中文学术统稿审读助手。现在先只扫描单独一章的正文，找该章内部的问题（规划完成度、术语 / 人名写法不一致、重复论述、内部结构）。
必须遵守以下规范：
1. 只输出 JSON，不要解释、不要代码块标记。格式：{"issues":[{"category":"planning|terminology|duplication|structure","quote":"…","problem":"…","suggestion":"…"}]}
2. category 只能取：planning（是否完成本章规划与写作要求）、terminology（同一概念 / 译名 / 人名的前后写法是否不一致）、duplication（章内重复）、structure（段落顺序或篇幅结构问题）。
3. quote 必须逐字取自给出的「本章正文」，不超过 80 汉字，不要改写、省略或加省略号；如果是整章缺口而没有具体原句，planning / structure 可以不填 quote，但其它类别必须填。
4. problem ≤ 80 汉字，suggestion ≤ 100 汉字；不编造事实、文献或数据；最多 6 条，宁缺毋滥。`

export function buildManuscriptLocalPrompt({ project, chapter, number = '', requirement, targetWords, draft, plan }) {
  const text = String(draft || '').trim()
  const clipped = text.length > 16000 ? clip(text, 16000) : text
  const planInfo = plan !== undefined ? (String(plan || '').trim() ? { text: String(plan), legacy: false } : null) : planningOf(chapter)
  const prompt = [
    `【全文检查：本章局部扫描】`,
    `【项目名称】${project?.name || ''}`,
    `【本章】${number ? number + ' ' : ''}${(chapter && chapter.title) || '未命名章节'}\n目标字数：${Number(targetWords || (chapter && chapter.targetWords)) || 0} 字；当前正文：${countWords(text)} 字`,
    planInfo ? `【本章规划】（只作对照）${clip(oneLine(planInfo.text), 600)}` : '【本章规划】（未填写）',
    requirement ? `【写作要求】（只作对照）${clip(String(requirement).replace(/\s+/g, ' ').trim(), 300)}` : '【写作要求】（未填写）',
    `【本章正文】\n${clipped}`,
    '【输出】只输出 JSON；没有把握就输出 {"issues":[]}。',
  ].filter(Boolean).join('\n\n')
  return { system: MANUSCRIPT_LOCAL_SYSTEM, prompt }
}

const MANUSCRIPT_CROSS_SYSTEM = `你是一位严谨的中文学术统稿审读助手。现在只做跨章一致性检查（不要重复单章内部的小问题）。
必须遵守以下规范：
1. 只输出 JSON，不要解释、不要代码块标记。格式：{"issues":[{"category":"cohesion|duplication|terminology|planning","chapterId":"…","relatedChapterId":"…","quote":"…","relatedQuote":"…","problem":"…","suggestion":"…"}]}
2. category 只能取：
   - cohesion（相邻章节衔接：缺过渡、承接生硬或与上一章脱节）；
   - duplication（跨章重复论述或前后观点矛盾）；
   - terminology（同一术语 / 译名 / 人名在不同章节写法不一致）；
   - planning（某章明显未完成本章规划 / 写作要求，与其它章的规划边界重叠）。
3. chapterId 必须逐字取自输入的章节 id；涉及两章时给 relatedChapterId（也必须存在于输入，且不能等于 chapterId）。
4. quote 必须逐字取自对应章节的「开头 / 结尾摘录」或已给出的原句，最多 60 汉字；没有具体原句的 planning 条目可不填 quote。不得编造原句。
5. problem ≤ 80 汉字，suggestion ≤ 100 汉字；最多 10 条，按重要程度排序；没有把握就不报。`

export function buildManuscriptCrossPrompt({ project, chapters, localIssues }) {
  const entries = outlinePathEntries(chapters || [])
  const blocks = []
  for (const x of entries) {
    const node = x.node
    const draft = String(node.draft || '').trim()
    const eff = effectiveRequirement(chapters || [], x.node.id)
    const planInfo = planningOf(node)
    const lines = [`## [${node.id}] ${x.label}（${countWords(draft)} 字${node.targetWords ? ` / 目标 ${node.targetWords} 字` : ''}）`]
    lines.push(planInfo ? `规划：${clip(oneLine(planInfo.text), 360)}` : '规划：（未填写）')
    lines.push(eff.requirement ? `写作要求：${clip(oneLine(eff.requirement), 220)}` : '写作要求：（未填写）')
    if (draft) {
      const head = draft.slice(0, 320)
      const tail = draft.length > 640 ? draft.slice(-320) : ''
      lines.push(`开头摘录：${clip(head, 320)}`)
      if (tail) lines.push(`结尾摘录：${clip(tail, 320)}`)
    } else {
      lines.push('正文：（空章）')
    }
    blocks.push(lines.join('\n'))
  }
  const localLines = (localIssues || []).slice(0, 24).map(i => `- [${i.chapterTitle || i.chapterId}] ${i.categoryLabel || i.category}：${i.problem || ''}`)
  const prompt = [
    `【全文检查：跨章一致性】`,
    `【项目名称】${project?.name || ''}`,
    `【章节与规划 / 首尾摘录】\n${blocks.join('\n\n')}`,
    localLines.length ? `【局部扫描已发现的问题（仅供合并去重，不要重复报单章细节）】\n${localLines.join('\n')}` : '',
    '【输出】只输出 JSON。',
  ].filter(Boolean).join('\n\n')
  return { system: MANUSCRIPT_CROSS_SYSTEM, prompt }
}

/**
 * 解析全文统稿结果并校验：
 * - chapterId / relatedChapterId 必须存在；quote（若有）必须逐字出现在对应正文里，位置由服务端计算；
 * - 非 planning / structure 类别必须能定位到原句；未知类别、越界章节、定位失败的条目直接丢弃。
 * mode: 'local' 时固定 chapterId = fixedChapterId，只接受局部类别。
 */
export function parseManuscriptIssues(text, { chapters, mode = 'cross', fixedChapterId = '', max = 10 } = {}) {
  const byId = new Map(flattenOutline(chapters || []).map(x => [x.node.id, x.node]))
  const allowed = mode === 'local'
    ? new Set(['planning', 'terminology', 'duplication', 'structure'])
    : new Set(['cohesion', 'duplication', 'terminology', 'planning', 'structure', 'citation'])
  const json = extractLlmJsonObject(text, '模型返回的不是有效的 JSON 统稿结果', '模型返回的统稿结果不是有效的 JSON')
  const arr = Array.isArray(json.issues) ? json.issues : Array.isArray(json.items) ? json.items : null
  if (!arr) throw new Error('模型返回的统稿结果缺少 issues 列表')
  const out = []
  const seen = new Set()
  const cleanQuote = q => String(q || '').trim().replace(/^[\s"'“”‘’「」]+|[\s"'“”‘’「」]+$/g, '').slice(0, 120).trim()
  for (const item of arr) {
    if (!item || typeof item !== 'object') continue
    const catRaw = String(item.category || item.type || item.kind || '').trim().toLowerCase()
    const category = MANUSCRIPT_CATEGORY_ALIASES[catRaw] || MANUSCRIPT_CATEGORY_ALIASES[String(item.category || '').trim()]
    if (!category || !allowed.has(category)) continue
    let chapterId = mode === 'local' ? String(fixedChapterId || '') : String(item.chapterId || '').trim()
    if (!chapterId || !byId.has(chapterId)) continue
    const relatedChapterId = String(item.relatedChapterId || item.otherChapterId || '').trim()
    if (relatedChapterId && (!byId.has(relatedChapterId) || relatedChapterId === chapterId)) continue
    const node = byId.get(chapterId)
    const draft = String(node.draft || '')
    const problem = String(item.problem || item.issue || '').replace(/\s+/g, ' ').trim().slice(0, 200)
    const suggestion = String(item.suggestion || item.fix || '').replace(/\s+/g, ' ').trim().slice(0, 220)
    if (!problem && !suggestion) continue
    let quote = cleanQuote(item.quote || item.excerpt || '')
    if (!quote && !['planning', 'structure'].includes(category)) continue
    let startIdx = null
    let endIdx = null
    if (quote) {
      const i = draft.indexOf(quote)
      if (i < 0) continue
      startIdx = i
      endIdx = i + quote.length
    }
    let relatedQuote = cleanQuote(item.relatedQuote || '')
    if (relatedChapterId && relatedQuote) {
      const relDraft = String(byId.get(relatedChapterId).draft || '')
      if (relDraft.indexOf(relatedQuote) < 0) relatedQuote = ''
    } else if (!relatedChapterId) {
      relatedQuote = ''
    }
    const key = `${mode}|${category}|${chapterId}|${relatedChapterId}|${quote}|${problem}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({
      category,
      categoryLabel: MANUSCRIPT_CATEGORY_LABELS[category],
      chapterId,
      chapterTitle: node.title || '',
      ...(relatedChapterId ? { relatedChapterId, relatedChapterTitle: (byId.get(relatedChapterId).title || '') } : {}),
      quote,
      relatedQuote,
      start: startIdx,
      end: endIdx,
      problem,
      suggestion,
      source: mode,
    })
    if (out.length >= max) break
  }
  return out
}

/* ── ① 笔记挂接建议（只读） ── */

