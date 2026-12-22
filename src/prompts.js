import { creatorNames, refYear } from './citations.js'
import { flattenOutline, numberingOf, nodeTitle, scopeNodes, effectiveRequirement, countWords, findChapter } from './outline.js'
import { notePreviewText } from './util.js'
import { terminologyPromptLines } from './shared/text-health.js'

const clip = (text, max) => {
  const s = String(text || '').trim()
  if (s.length <= max) return s
  return `${s.slice(0, max)}…（已截断）`
}

/** 节点规划文本：优先用规划正文（plan）；plan 为空时才回退旧版「主旨」（gist）。 */
function planningOf(node) {
  const plan = String((node && node.plan) || '').trim()
  if (plan) return { text: plan, legacy: false }
  const gist = String((node && node.gist) || '').trim()
  if (gist) return { text: gist, legacy: true }
  return null
}
const oneLine = text => String(text || '').replace(/\s+/g, ' ').trim()

export function briefRef(ref, maxAbstract = 240) {
  const authors = creatorNames(ref).slice(0, 3).join(', ') || '佚名'
  const kind = ref.itemType ? `[${ref.itemType}]` : ''
  const source = ref.publicationTitle || ref.publisher || ref.university || ''
  const head = `- [[cite:${ref.key}]] ${authors}. (${refYear(ref)}). ${ref.title || '（无题名）'}${kind}${source ? `. ${source}` : ''}${ref.pages ? `, ${ref.pages}` : ''}${ref.DOI ? `. DOI:${ref.DOI}` : ''}`
  const abstract = String(ref.abstractNote || '').trim()
  return abstract ? `${head}\n    摘要：${clip(abstract, maxAbstract)}` : head
}

const CHAPTER_SYSTEM = `你是一位严谨、专业的中文学术写作助手，受雇于一位高校教师，为其撰写学术论著/书稿的章节初稿。必须遵守以下规范：
1. 只输出本章节正文（Markdown）：自然段之间空一行；可使用加粗、斜体、引用块、列表。不要输出章节标题，不要写“参考文献”列表，不要复述写作要求，不要输出任何解释或前言。
2. 引用文献：只能引用下方「可用文献」中列出的文献，并且必须使用内联标记 [[cite:文献键]]（同一处引多篇写作 [[cite:键1,键2]]）。严禁编造文献、作者、年份、页码或数据；「可用文献」中没有依据的论断不要添加引用标记。
3. 引用标记紧跟在被引观点或数据所在的句子之后（通常放在句末标点前）。
4. 使用学术、准确、凝练的中文（除非写作要求明确要求其他语言）。避免“本文将……”“承接上文”等空话套话；不要重复其他章节已写的内容。
5. 篇幅尽量接近本章目标字数（上下浮动不超过 15%）。若目标字数为 0，则以完整说清写作要求为准（约 800–1500 字）。`

const CHAPTER_CONTINUE_SYSTEM = `你是一位严谨、专业的中文学术写作助手，受雇于一位高校教师，为其正在撰写的学术论著/书稿续写当前章节。必须遵守以下规范：
1. 只输出续写的新增正文（Markdown）：自然段之间空一行；可使用加粗、斜体、引用块、列表。不要输出章节标题，不要写“参考文献”列表，不要复述写作要求，不要输出任何解释或前言。
2. 紧接「已写正文」的结尾继续写：不要重复、不要改写、不要总结已有内容；第一句要能与上文自然衔接。
3. 引用文献：只能引用下方「可用文献」中列出的文献，并且必须使用内联标记 [[cite:文献键]]（同一处引多篇写作 [[cite:键1,键2]]）。严禁编造文献、作者、年份、页码或数据；「可用文献」中没有依据的论断不要添加引用标记。
4. 引用标记紧跟在被引观点或数据所在的句子之后（通常放在句末标点前）。
5. 使用学术、准确、凝练的中文（除非写作要求明确要求其他语言）。避免“本文将……”“承接上文”等空话套话。`

export function buildChapterPrompt({ project, chapters, chapterId, notes, files, allowedRefs, instruction, mode = 'draft', outline = '', lengthHint = 0 }) {
  const flat = flattenOutline(chapters || [])
  const curIndex = flat.findIndex(x => x.node.id === chapterId)
  const cur = curIndex >= 0 ? flat[curIndex] : null
  if (!cur) throw new Error('未找到章节')
  const chapter = cur.node

  const nums = numberingOf(chapters || [])
  const outlineLines = flat
    .map(({ node, depth }) => {
      const mark = node.id === chapterId ? '▶ ' : '- '
      const target = node.targetWords ? `（目标 ${node.targetWords} 字）` : ''
      const planInfo = planningOf(node)
      const planBit = planInfo ? `｜规划：${clip(oneLine(planInfo.text), 40)}` : ''
      const num = nums.get(node.id)
      return `${'  '.repeat(depth)}${mark}${num ? num.number + ' ' : ''}${nodeTitle(node, depth)}${target}${planBit}`
    })
    .join('\n')

  // previous written chapter tail for continuity
  let prevTail = ''
  for (let i = curIndex - 1; i >= 0; i--) {
    const text = String(flat[i].node.draft || '').trim()
    if (text) {
      prevTail = text.slice(-500)
      break
    }
  }

  const notesById = new Map((notes || []).map(n => [n.id, n]))
  const filesById = new Map((files || []).map(f => [f.id, f]))
  // 材料范围 = 汇总（自身 + 后代）：章级生成吃得到小节里挂的材料（设计稿 §8.2）。
  // 顺序：自身在前；每个节点内先按 project.noteOrder 显式排过的，再按挂接先后。
  const scope = scopeNodes(chapters || [], chapterId, 'down')
  const noteOrder = (project && project.noteOrder) || {}
  const pickScoped = key => {
    const out = []
    const seen = new Set()
    for (const node of scope) {
      const rank = new Map((noteOrder[node.id] || []).map((id, i) => [id, i]))
      const ids = [...(Array.isArray(node[key]) ? node[key] : [])]
        .sort((a, b) => (rank.has(a) ? rank.get(a) : 1e9) - (rank.has(b) ? rank.get(b) : 1e9))
      for (const id of ids) {
        if (typeof id !== 'string' || seen.has(id)) continue
        seen.add(id)
        out.push(id)
      }
    }
    return out
  }
  const linkedNotes = pickScoped('noteIds').map(id => notesById.get(id)).filter(Boolean)
  const linkedFiles = pickScoped('fileIds').map(id => filesById.get(id)).filter(Boolean)

  let noteBudget = 24000
  let notesSent = 0
  let filesSent = 0
  const noteBlocks = []
  for (const n of linkedNotes) {
    if (noteBudget <= 0) break
    const body = clip(n.content, Math.min(4000, noteBudget))
    noteBudget -= body.length
    notesSent++
    noteBlocks.push(`【笔记：${n.title || '未命名'}${n.kind === 'zotero-annotation' ? '（Zotero 批注）' : n.kind === 'zotero-note' ? '（Zotero 笔记）' : ''}】\n${body}`)
  }
  // 预算用完后剩下的笔记不整条丢弃，只给标题（设计稿 §8.2），让模型知道还有哪些材料可用
  const titleOnlyNotes = linkedNotes.slice(notesSent)
  if (titleOnlyNotes.length) {
    noteBlocks.push(`【未送入正文的笔记（仅标题，供判断是否需要；不要臆造其内容）】\n${titleOnlyNotes.map(n => `- ${n.title || '未命名'}`).join('\n')}`)
  }
  const otherFiles = []
  for (const f of linkedFiles) {
    if (!f.text) {
      const typeLabel = f.kind === 'pdf' ? 'PDF' : f.kind === 'image' ? '图片' : f.kind === 'audio' ? '音频' : f.kind === 'video' ? '视频' : f.kind === 'docx' || f.kind === 'doc' ? 'Word' : '文件'
      otherFiles.push(`${f.name}（${typeLabel}${f.relPath && f.relPath !== f.name ? `，路径：${f.relPath}` : ''}）`)
      continue
    }
    if (noteBudget <= 0) break
    const body = clip(f.text, Math.min(4000, noteBudget))
    noteBudget -= body.length
    filesSent++
    noteBlocks.push(`【资料：${f.name}】\n${body}`)
  }
  if (otherFiles.length) {
    noteBlocks.push(`【其他关联资料（仅登记为资料/数据来源，未提取文字内容）】\n${otherFiles.join('\n')}`)
  }
  const scopeLine = `（本节及下级小节共 ${linkedNotes.length} 条笔记 / ${linkedFiles.length} 份资料；受篇幅预算限制，已送入 ${notesSent} 条笔记${filesSent ? `、${filesSent} 份资料` : ''}${titleOnlyNotes.length ? `，另有 ${titleOnlyNotes.length} 条仅列标题` : ''}）`

  const refs = allowedRefs || []
  const refBlock = refs.length
    ? refs.map(r => briefRef(r)).join('\n')
    : '（无可用文献：本章不得出现任何 [[cite:...]] 引用标记）'

  const isContinue = mode === 'continue'
  const draftTail = isContinue ? clip(String(chapter.draft || '').trim().slice(-800), 800) : ''
  const sbCards = Array.isArray(chapter.storyboard) ? chapter.storyboard.filter(c => c && (c.claim || c.note)) : []
  const sbBlock = sbCards.length
    ? sbCards.map((c, i) => `${i + 1}. 核心观点：${c.claim || '（未写）'}${c.note ? `\n   内容：${String(c.note).replace(/\n/g, '；')}` : ''}`).join('\n')
    : ''

  // 写作要求：自身没写就继承最近的上级要求（设计稿 §8.2），并说明是继承来的
  const eff = effectiveRequirement(chapters || [], chapterId)
  const reqLine = eff.requirement
    ? `写作要求${eff.inheritedFrom ? `（继承自「${eff.inheritedFrom.title || '未命名章节'}」，本节可覆盖）` : ''}：${eff.requirement}`
    : '写作要求：（未填写）'
  const planInfo = planningOf(chapter)
  const planLine = planInfo
    ? `${planInfo.legacy ? '本节主旨（旧版设定）' : '本节规划'}（作者写作思路，只作规划参考，不是正文，不要照抄）：${clip(oneLine(planInfo.text), 600)}`
    : '本节规划：（未填写）'
  // 批次 3 #6：起草卡里作者确认（可改）的段落提纲与本次篇幅要求；不传则与旧行为完全一致
  const outlineText = clip(String(outline || '').trim(), 1500)
  const outlineLine = outlineText
    ? `【作者确认的段落提纲（按此顺序组织段落；不是正文，不要照抄）】\n${outlineText}`
    : ''
  const lengthWords = Math.max(0, Math.round(Number(lengthHint) || 0))
  const lengthLine = lengthWords > 0 ? `【篇幅要求】约 ${lengthWords} 字（不要明显偏离）` : ''

  const prompt = [
    `【项目名称】${project?.name || ''}`,
    `【全书大纲】\n${outlineLines}`,
    `【当前章节】${cur.path.join(' / ')}\n${planLine}\n${reqLine}\n目标字数：${chapter.targetWords || 0} 字`,
    outlineLine,
    lengthLine,
    instruction ? `【补充指示】${instruction}` : '',
    prevTail ? `【上一部分结尾（仅供衔接参考，勿重复）】\n${clip(prevTail, 500)}` : '',
    isContinue ? `【本章已写正文（结尾部分，仅供衔接，不要重复或改写）】\n${draftTail || '（本章暂无正文，请直接开始撰写）'}` : '',
    sbBlock ? `【本节段落板（写作顺序，请按此段落结构组织正文）】\n${sbBlock}` : '',
    `【关联笔记与资料】${scopeLine}\n${noteBlocks.length ? noteBlocks.join('\n\n') : '（无）'}`,
    `【可用文献】（[[cite:键]] 中「键」即下一行标注的文献键）\n${refBlock}`,
    isContinue
      ? `【输出要求】只输出紧接在「已写正文」之后的新增正文 Markdown，不要输出标题、参考文献列表或任何解释，也不要重复已有内容。`
      : `【输出要求】只输出「${chapter.title}」一节的正文 Markdown，不要输出标题、参考文献列表或任何解释。`,
  ]
    .filter(Boolean)
    .join('\n\n')

  const availableRefs = refs.filter(r => r && r.status !== 'missing')
  return {
    system: isContinue ? CHAPTER_CONTINUE_SYSTEM : CHAPTER_SYSTEM,
    prompt,
    stats: {
      notesTotal: linkedNotes.length,
      notesSent,
      notesTitledOnly: titleOnlyNotes.length,
      filesTotal: linkedFiles.length,
      filesSent,
      filesOther: otherFiles.length,
      filesSkipped: Math.max(0, linkedFiles.length - filesSent - otherFiles.length),
      scopeNodes: scope.length,
      inheritedRequirement: !!eff.inheritedFrom,
      planIncluded: !!planInfo,
      outlineIncluded: !!outlineText,
      outlineChars: outlineText.length,
      lengthHint: lengthWords,
      requirementIncluded: !!eff.requirement,
      prevTailIncluded: !!prevTail,
      refsTotal: availableRefs.length,
      targetWords: Number(chapter.targetWords) || 0,
      draftChars: countWords(chapter.draft),
    },
  }
}

const REVISE_SYSTEM = `你是一位严谨的中文学术写作编辑。只按用户的「修改要求」改写「待修改文本」，保持其原意、事实与引用标记不变。
要求：
1. 只输出修改后的文本本身，不要解释、不要加引号、不要输出前后缀。
2. 保留原文本中的所有 [[cite:...]] 引用标记（除非修改要求明确要求增删）；不得新增任何没有标记依据的文献引用。
3. 保持原文本的 Markdown 写法（加粗、斜体等）与语言。`

export function buildRevisePrompt({ chapterTitle, selection, instruction, contextBefore, contextAfter }) {
  const prompt = [
    `【章节】${chapterTitle || '（未知）'}`,
    contextBefore ? `【选段前文（仅供参考，不要修改，不要输出）】\n${clip(contextBefore, 800)}` : '',
    `【待修改文本】\n${selection}`,
    contextAfter ? `【选段后文（仅供参考，不要修改，不要输出）】\n${clip(contextAfter, 400)}` : '',
    `【修改要求】${instruction || '润色，使表达更学术、更通顺'}`,
    `【输出】只输出修改后的「待修改文本」。`,
  ]
    .filter(Boolean)
    .join('\n\n')
  return { system: REVISE_SYSTEM, prompt }
}

/* ── 本节 AI 检查（只读审稿，不写回） ── */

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
function findChapterIn(chapters, id) {
  const walk = (nodes, depth) => {
    for (const node of nodes || []) {
      if (!node) continue
      if (node.id === id) return { node, depth }
      const hit = walk(node.children, depth + 1)
      if (hit) return hit
    }
    return null
  }
  return walk(chapters, 0)
}

/**
 * 解析 AI 返回的核心观点：[{ claim, noteIdx: [1 起的笔记编号…], reason }]。
 * 编号越界 / 重复 / 没挂上任何有效笔记的观点直接丢掉；每条最多挂 4 条笔记，最多保留 6 条观点。
 */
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

/* ════════════════════════════════════════════════════════════════════
 * P1 AI 规划 / 全文统稿 / 笔记挂接建议（均只读生成候选，不直接写项目数据）
 * ════════════════════════════════════════════════════════════════════ */

function outlinePathEntries(chapters) {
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

/** 规划生成与章节生成共用「本节 + 下级汇总」材料选取口径：笔记正文优先，预算用完后仅列标题。 */
function gatherScopeMaterials({ project, chapters, chapterId, notes, files, budget = 24000 }) {
  const notesById = new Map((notes || []).map(n => [n.id, n]))
  const filesById = new Map((files || []).map(f => [f.id, f]))
  const scope = scopeNodes(chapters || [], chapterId, 'down')
  const noteOrder = (project && project.noteOrder) || {}
  const pickScoped = key => {
    const out = []
    const seen = new Set()
    for (const node of scope) {
      const rank = new Map((noteOrder[node.id] || []).map((id, i) => [id, i]))
      const ids = [...(Array.isArray(node[key]) ? node[key] : [])]
        .sort((a, b) => (rank.has(a) ? rank.get(a) : 1e9) - (rank.has(b) ? rank.get(b) : 1e9))
      for (const id of ids) {
        if (typeof id !== 'string' || seen.has(id)) continue
        seen.add(id)
        out.push(id)
      }
    }
    return out
  }
  const linkedNotes = pickScoped('noteIds').map(id => notesById.get(id)).filter(Boolean)
  const linkedFiles = pickScoped('fileIds').map(id => filesById.get(id)).filter(Boolean)
  let left = budget
  let notesSent = 0
  let filesSent = 0
  const blocks = []
  for (const n of linkedNotes) {
    if (left <= 0) break
    const body = clip(n.content, Math.min(4000, left))
    left -= body.length
    notesSent++
    blocks.push(`【笔记：${n.title || '未命名'}${n.kind === 'zotero-annotation' ? '（Zotero 批注）' : n.kind === 'zotero-note' ? '（Zotero 笔记）' : ''}】\n${body}`)
  }
  const titleOnlyNotes = linkedNotes.slice(notesSent)
  if (titleOnlyNotes.length) {
    blocks.push(`【未送入正文的笔记（仅标题，不要臆造内容）】\n${titleOnlyNotes.map(n => `- ${n.title || '未命名'}`).join('\n')}`)
  }
  const otherFiles = []
  for (const f of linkedFiles) {
    if (!f.text) {
      const typeLabel = f.kind === 'pdf' ? 'PDF' : f.kind === 'image' ? '图片' : f.kind === 'audio' ? '音频' : f.kind === 'video' ? '视频' : f.kind === 'docx' || f.kind === 'doc' ? 'Word' : '文件'
      otherFiles.push(`${f.name}（${typeLabel}${f.relPath && f.relPath !== f.name ? `，路径：${f.relPath}` : ''}）`)
      continue
    }
    if (left <= 0) break
    const body = clip(f.text, Math.min(4000, left))
    left -= body.length
    filesSent++
    blocks.push(`【资料：${f.name}】\n${body}`)
  }
  if (otherFiles.length) blocks.push(`【其他关联资料（未提取文字内容）】\n${otherFiles.join('\n')}`)
  const scopeLine = `（本节及下级共 ${linkedNotes.length} 条笔记 / ${linkedFiles.length} 份资料；已送入 ${notesSent} 条笔记${filesSent ? `、${filesSent} 份资料` : ''}${titleOnlyNotes.length ? `，另有 ${titleOnlyNotes.length} 条仅列标题` : ''}）`
  return {
    linkedNotes, linkedFiles, notesSent, titleOnlyNotes, filesSent, otherFiles, blocks, scopeLine,
    stats: {
      notesTotal: linkedNotes.length,
      notesSent,
      notesTitledOnly: titleOnlyNotes.length,
      filesTotal: linkedFiles.length,
      filesSent,
      filesOther: otherFiles.length,
      filesSkipped: Math.max(0, linkedFiles.length - filesSent - otherFiles.length),
      scopeNodes: scope.length,
    },
  }
}

const PLAN_SYSTEM = `你是一位严谨的中文学术写作规划助手。请根据项目大纲、当前节点的写作要求、现有规划与关联笔记 / 资料，为当前节点写一份可直接交给作者修改的写作规划。
必须遵守以下规范：
1. 只输出规划稿本身（Markdown）：不要输出章节标题，不要写正文成稿，不要输出解释或前言。可用小标题、编号列表或短段落，建议交代：本节要回答的问题 / 核心论点、展开顺序（分几层论证）、每一层拟使用哪些已挂材料或文献、需要补充的材料或存疑。
2. 只能使用输入里真实存在的笔记、资料与文献：提到某条笔记 / 资料时用其标题指代，不得编造其内容；不得编造作者、年份、页码、数据或未列出的文献。
3. 只有在需要标出引用位置时才使用 [[cite:文献键]]，文献键必须来自【可用文献】；不要把规划写成引文堆砌。
4. 规划要受本节写作要求与目标字数约束；篇幅控制在 300–900 字（目标字数很少时可更短）。
5. 不要重复其他章节的规划；不要写「本文将……」之类空话。`

/** 根据材料生成本节规划（只读返回规划文本 + 上下文清单）；客户端预览确认后才写入 planDoc。 */
export function buildPlanPrompt({ project, chapters, chapterId, notes, files, allowedRefs, instruction }) {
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
  const gathered = gatherScopeMaterials({ project, chapters, chapterId, notes, files })
  const refs = allowedRefs || []
  const refBlock = refs.length ? refs.slice(0, 40).map(r => briefRef(r)).join('\n') : '（无可用文献）'
  const reqLine = eff.requirement
    ? `【写作要求】${eff.inheritedFrom ? `（继承自「${eff.inheritedFrom.title || '未命名章节'}」，本节可覆盖）` : ''}${String(eff.requirement).trim()}`
    : '【写作要求】（未填写）'
  const prompt = [
    `【项目名称】${project?.name || ''}`,
    `【全书大纲】\n${outlineLines}`,
    `【当前节点】${cur ? cur.path : (chapter.title || '未命名章节')}\n目标字数：${chapter.targetWords || 0} 字\n${reqLine}\n【现有规划】${planInfo ? clip(oneLine(planInfo.text), 1200) : '（未填写）'}`,
    instruction ? `【作者补充要求】${clip(String(instruction).trim(), 500)}` : '',
    `【本节及下级的关联笔记与资料】${gathered.scopeLine}\n${gathered.blocks.length ? gathered.blocks.join('\n\n') : '（无）'}`,
    `【可用文献】\n${refBlock}`,
    `【输出要求】只输出「${chapter.title || '当前节点'}」的规划稿 Markdown（不是正文），不要输出标题行、参考文献、解释或前言。`,
  ].filter(Boolean).join('\n\n')
  return {
    system: PLAN_SYSTEM,
    prompt,
    stats: {
      ...gathered.stats,
      reqNodes: entries.length,
      inheritedRequirement: !!eff.inheritedFrom,
      planIncluded: !!planInfo,
      requirementIncluded: !!eff.requirement,
      refsTotal: refs.filter(r => r && r.status !== 'missing').length,
      targetWords: Number(chapter.targetWords) || 0,
      existingPlanChars: planInfo ? String(planInfo.text || '').length : 0,
    },
  }
}

/** 规划稿输出清洗：去代码块围栏、去最外层多余空行；空内容抛出可读错误。 */
export function parsePlanText(raw) {
  let text = String(raw || '').trim()
  text = text.replace(/^```(?:markdown|md)?\s*/i, '').replace(/```\s*$/i, '').trim()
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
}

const OUTLINE_AUDIT_SYSTEM = `你是一位严谨的学术写作大纲审查助手。请检查项目大纲中的主题重复、材料与章节是否匹配、章节规划是否偏离写作要求。
必须遵守以下规范：
1. 只输出 JSON，不要解释、不要代码块标记。格式：{"issues":[{"kind":"misplaced-note|duplicate-topic|plan-requirement","chapterId":"…","noteId":"…","relatedChapterId":"…","problem":"…","suggestion":"…"}]}
2. kind 只能取三种：
   - misplaced-note：某条已挂笔记与所在章节主题 / 规划不符，或显然更适合另一章；必须给出 chapterId 与 noteId（笔记只能取输入里真实出现且带 [noteId] 的）。
   - duplicate-topic：相邻或不同章节主题、规划高度重复；必须给出 chapterId 与 relatedChapterId。
   - plan-requirement：本章规划偏离写作要求、目标字数或与全书主题不符；给出 chapterId。
3. chapterId / relatedChapterId 必须逐字取自输入里的章节 id，不得编造；noteId 必须逐字取自输入。
4. 只报有把握的问题，宁缺毋滥；problem 不超过 80 个汉字，suggestion 不超过 100 个汉字。最多 10 条，按重要程度排序。`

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
    '【审查任务】找出：1）哪些已挂笔记可能挂错了章节；2）哪些章节主题 / 规划重复；3）哪些章节规划偏离写作要求。没有挂材料的章节服务端会另行检查，这里不必重复。',
    `【大纲与已挂材料】\n${blocks.join('\n\n')}`,
    '【输出】只输出 JSON。',
  ].join('\n\n')
  return { system: OUTLINE_AUDIT_SYSTEM, prompt }
}

const OUTLINE_AUDIT_KIND_ALIASES = {
  'misplaced-note': 'misplaced-note', misplaced: 'misplaced-note', wrongmaterial: 'misplaced-note', 'wrong-material': 'misplaced-note', '材料不符': 'misplaced-note', '挂错材料': 'misplaced-note',
  'duplicate-topic': 'duplicate-topic', duplicate: 'duplicate-topic', overlap: 'duplicate-topic', '主题重复': 'duplicate-topic', '相邻重复': 'duplicate-topic',
  'plan-requirement': 'plan-requirement', deviation: 'plan-requirement', 'requirement-deviation': 'plan-requirement', '规划偏离': 'plan-requirement', '偏离要求': 'plan-requirement',
}

/** 解析大纲检查结果并校验 ID：章节 / 笔记必须真实存在，挂错笔记必须真的挂在该章。 */
export function parseOutlineAuditSuggestion(text, { chapters, notes }) {
  const entries = outlinePathEntries(chapters || [])
  const chapterIds = new Set(entries.map(x => x.node.id))
  const noteById = new Map((notes || []).map(n => [n.id, n]))
  const linkedChapterIds = noteId => entries.filter(x => (x.node.noteIds || []).includes(noteId)).map(x => x.node.id)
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
  let raw = String(text || '').trim()
  raw = raw.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim()
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  if (start < 0 || end <= start) throw new Error('模型返回的不是有效的 JSON 统稿结果')
  let json
  try { json = JSON.parse(raw.slice(start, end + 1)) } catch { throw new Error('模型返回的统稿结果不是有效的 JSON') }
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

const NOTE_LINK_SYSTEM = `你是一位严谨的学术资料整理助手。请根据项目大纲（章节标题、层级、规划、写作要求）和一条笔记的内容，判断这条笔记最适合挂到哪 1–3 个章节（章节材料关联，不是写入正文）。
必须遵守以下规范：
1. 只输出 JSON，不要解释、不要代码块标记。格式：{"suggestions":[{"chapterId":"…","reason":"…"}]}
2. chapterId 必须逐字取自输入的大纲章节 id，不得编造；按适合程度从高到低排列，最多 3 个。
3. reason 用一句不超过 35 个汉字的具体理由说明这条笔记能为该章提供什么（例证 / 概念 / 数据 / 背景），要指向笔记或章节内容，不要空话。
4. 如果这条笔记明显不适合任何章节，输出 {"suggestions":[]}；宁可少报，也不要硬凑。`

export function buildNoteLinkPrompt({ project, chapters, note, currentChapterIds }) {
  const entries = outlinePathEntries(chapters || [])
  const linked = new Set(currentChapterIds || [])
  const outlineLines = entries.map(x => {
    const eff = effectiveRequirement(chapters || [], x.node.id)
    const planInfo = planningOf(x.node)
    const bits = [`[${x.node.id}] ${x.label}`]
    if (linked.has(x.node.id)) bits.push('（笔记目前已挂此章）')
    if (planInfo) bits.push(`规划：${clip(oneLine(planInfo.text), 180)}`)
    if (eff.requirement) bits.push(`要求：${clip(oneLine(eff.requirement), 120)}`)
    return `${'  '.repeat(x.depth)}- ${bits.join('｜')}`
  }).join('\n')
  const plain = notePreviewText(note.content, 4000).replace(/\s+/g, ' ').trim()
  const prompt = [
    `【项目名称】${project?.name || ''}`,
    `【全书大纲】\n${outlineLines}`,
    `【笔记标题】${note.title || '未命名笔记'}`,
    ...(Array.isArray(note.tags) && note.tags.length ? [`【笔记标签】${note.tags.join('、')}`] : []),
    `【笔记内容】\n${plain || '（空）'}`,
    '【输出】只输出 JSON；只建议尚未关联的章节。',
  ].join('\n\n')
  return { system: NOTE_LINK_SYSTEM, prompt }
}

export function parseNoteLinkSuggestions(text, { chapters, alreadyLinkedIds }) {
  const entries = outlinePathEntries(chapters || [])
  const byId = new Map(entries.map(x => [x.node.id, x]))
  const linked = new Set((alreadyLinkedIds || []).map(String))
  let raw = String(text || '').trim()
  raw = raw.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim()
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  if (start < 0 || end <= start) throw new Error('模型返回的不是有效的 JSON 挂接建议')
  let json
  try { json = JSON.parse(raw.slice(start, end + 1)) } catch { throw new Error('模型返回的挂接建议不是有效的 JSON') }
  const arr = Array.isArray(json.suggestions) ? json.suggestions : Array.isArray(json.items) ? json.items : Array.isArray(json.chapters) ? json.chapters : null
  if (!arr) throw new Error('模型返回的挂接建议缺少 suggestions 列表')
  const out = []
  const seen = new Set()
  for (const item of arr) {
    if (!item || typeof item !== 'object') continue
    const chapterId = String(item.chapterId || item.id || item.chapter || '').trim()
    const hit = byId.get(chapterId)
    if (!hit || seen.has(chapterId) || linked.has(chapterId)) continue
    const reason = String(item.reason || item.why || '').replace(/\s+/g, ' ').trim().slice(0, 100)
    seen.add(chapterId)
    out.push({
      chapterId,
      chapterTitle: hit.node.title || '未命名章节',
      path: hit.path,
      label: hit.label,
      reason,
    })
    if (out.length >= 3) break
  }
  return out
}

/* ── P2：作者的长期 AI 偏好注入（设置页「AI」） ── */

/** 把项目级 AI 偏好（默认语气 / 术语偏好）拼到系统提示末尾；未设置时原样返回，保持旧提示词可测试。 */
export function applyAiPrefs(system, project, appPrefs) {
  const app = appPrefs && typeof appPrefs === 'object' ? appPrefs : {}
  const tone = String((project && project.aiTone) || app.aiTone || '').replace(/\s+/g, ' ').trim()
  const terms = String((project && project.aiTerminology) || app.aiTerminology || '').trim()
  const glossary = terminologyPromptLines(project && project.terminology)
  if (!tone && !terms && !glossary.length) return system
  const lines = ['【作者的长期 AI 偏好（所有生成与审查都应遵守；与本次任务的具体要求冲突时，以本次明确要求为先）】']
  if (tone) lines.push(`- 语气与文风：${clip(tone, 600)}`)
  if (terms) lines.push(`- 术语与译名偏好：${clip(terms, 1200)}`)
  if (glossary.length) lines.push('- 术语表（统一用法；写作与审查时请优先采用，避免使用括号里的异体 / 误写）：\n' + glossary.join('\n'))
  return `${system}\n\n${lines.join('\n')}`
}

/* ── P2：笔记 AI 要点提炼（3–5 条，独立字段，不覆盖正文） ── */

const KEYPOINTS_SYSTEM = `你是一位严谨的中文学术阅读助手。请从一条学术笔记中提炼 3–5 条要点，帮助作者在写作时快速调用这条笔记。
必须遵守以下规范：
1. 只输出 JSON，不要解释、不要代码块标记。格式：{"points":["…","…"]}
2. 每条要点用完整的短句（约 10–50 个汉字），忠实于原文，保留关键术语、限定条件与数字；不要编造原文没有的信息。
3. 按重要性排序，尽量覆盖不同侧面，不要互相重复；不要写「本文」「这条笔记」之类空话，不要写评价。
4. 最多 5 条；原文只支持 1–2 条时如实少写，不要凑数。`

export function buildKeypointsPrompt({ project, note }) {
  const plain = notePreviewText(note && note.content, 6000).replace(/\s+/g, ' ').trim()
  const prompt = [
    `【项目名称】${project?.name || ''}`,
    `【笔记标题】${(note && note.title) || '未命名笔记'}`,
    ...(note && Array.isArray(note.tags) && note.tags.length ? [`【笔记标签】${note.tags.join('、')}`] : []),
    `【笔记内容】\n${plain || '（空）'}`,
    '【输出】只输出 JSON：{"points":["要点1","要点2","要点3"]}，3–5 条。',
  ].join('\n\n')
  return { system: KEYPOINTS_SYSTEM, prompt }
}

export function parseNoteKeypoints(raw) {
  let text = String(raw || '').trim()
  text = text.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim()
  let arr = null
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start >= 0 && end > start) {
    try {
      const json = JSON.parse(text.slice(start, end + 1))
      arr = Array.isArray(json.points) ? json.points : Array.isArray(json.keyPoints) ? json.keyPoints : Array.isArray(json.items) ? json.items : null
    } catch { /* fall through to line parsing */ }
  }
  if (!arr) arr = text.split(/\r?\n/)
  const out = []
  const seen = new Set()
  for (const item of arr) {
    let s = String(item || '').replace(/^```[a-z]*\s*/i, '').replace(/```\s*$/i, '')
      .replace(/^\s*(?:[-*•·]|\d+[.、)）])\s*/, '')
      .replace(/^[\s"'“”‘’「」]+|[\s"'“”‘’「」]+$/g, '')
      .replace(/\s+/g, ' ').trim()
    if (s.length < 4) continue
    if (s.length > 120) s = s.slice(0, 120).replace(/[，、；：,;:\s]+$/, '') + '…'
    if (seen.has(s)) continue
    seen.add(s)
    out.push(s)
    if (out.length >= 5) break
  }
  if (!out.length) throw new Error('模型没有返回可用的要点，请重试')
  return out
}

/* ── P2：未挂章节笔记批量「✦ 建议归类」（按章节分组；只读候选，不写关联） ── */

const CLASSIFY_SYSTEM = `你是一位严谨的学术资料整理助手。请根据项目大纲（章节标题、层级、规划、写作要求）和一批尚未挂到任何章节的学术笔记，为每条笔记判断最适合挂到哪一个章节（章节材料关联，不是写入正文）。
必须遵守以下规范：
1. 只输出 JSON，不要解释、不要代码块标记。格式：{"suggestions":[{"noteId":"…","chapterId":"…","reason":"…"}]}
2. noteId 与 chapterId 必须逐字取自输入，不得编造；每条笔记最多推荐一个章节，不要重复推荐同一条笔记。
3. reason 用一句不超过 30 个汉字的具体理由说明这条笔记为何属于该章（概念 / 例证 / 数据 / 背景），要指向笔记或章节内容，不要空话。
4. 不确定或明显不属于任何章节的笔记直接省略；宁可少报，也不要硬凑。`

export function buildClassifyPrompt({ project, chapters, notes }) {
  const entries = outlinePathEntries(chapters || [])
  const outlineLines = entries.map(x => {
    const eff = effectiveRequirement(chapters || [], x.node.id)
    const planInfo = planningOf(x.node)
    const bits = [`[${x.node.id}] ${x.label}`]
    if (planInfo) bits.push(`规划：${clip(oneLine(planInfo.text), 140)}`)
    if (eff.requirement) bits.push(`要求：${clip(oneLine(eff.requirement), 100)}`)
    return `${'  '.repeat(x.depth)}- ${bits.join('｜')}`
  }).join('\n')
  const noteLines = (notes || []).map(n => {
    const plain = notePreviewText(n.content, 420).replace(/\s+/g, ' ').trim()
    const tags = Array.isArray(n.tags) && n.tags.length ? `｜标签：${n.tags.slice(0, 4).join('、')}` : ''
    return `[${n.id}] ${n.title || '未命名笔记'}${tags}\n  摘录：${plain || '（空）'}`
  }).join('\n')
  const prompt = [
    `【项目名称】${project?.name || ''}`,
    `【全书大纲】\n${outlineLines}`,
    `【待归类笔记】（共 ${(notes || []).length} 条，均尚未挂到任何章节）\n${noteLines}`,
    '【输出】只输出 JSON；如没有合适的章节就输出 {"suggestions":[]}。',
  ].join('\n\n')
  return { system: CLASSIFY_SYSTEM, prompt }
}

export function parseClassifySuggestions(raw, { chapters, notes }) {
  const entries = outlinePathEntries(chapters || [])
  const chapById = new Map(entries.map(x => [x.node.id, x]))
  const noteById = new Map((notes || []).map(n => [n.id, n]))
  let text = String(raw || '').trim()
  text = text.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim()
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) throw new Error('模型返回的不是有效的 JSON 归类建议')
  let json
  try { json = JSON.parse(text.slice(start, end + 1)) } catch { throw new Error('模型返回的归类建议不是有效的 JSON') }
  let items = Array.isArray(json.suggestions) ? json.suggestions : Array.isArray(json.items) ? json.items : null
  if (!items && Array.isArray(json.groups)) {
    items = []
    for (const g of json.groups) {
      if (!g || typeof g !== 'object') continue
      const cid = String(g.chapterId || g.id || '').trim()
      for (const n of (Array.isArray(g.notes) ? g.notes : [])) {
        if (n && typeof n === 'object') items.push({ noteId: n.noteId || n.id, chapterId: cid, reason: n.reason })
        else items.push({ noteId: n, chapterId: cid, reason: g.reason })
      }
    }
  }
  if (!items) throw new Error('模型返回的归类建议缺少 suggestions 列表')
  const out = []
  const seen = new Set()
  for (const it of items) {
    if (!it || typeof it !== 'object') continue
    const noteId = String(it.noteId || it.note || '').trim()
    const chapterId = String(it.chapterId || it.chapter || '').trim()
    if (!noteById.has(noteId) || !chapById.has(chapterId) || seen.has(noteId)) continue
    seen.add(noteId)
    const reason = String(it.reason || it.why || '').replace(/\s+/g, ' ').trim().slice(0, 80)
    out.push({ noteId, chapterId, reason })
  }
  return out
}

/* ── P2：批注多选「合并为阅读小结」（只读生成预览，确认后新建笔记，不改原批注） ── */

const READING_SUMMARY_SYSTEM = `你是一位严谨的中文学术阅读助手。请根据选中的若干条 Zotero 批注（原文摘录，可能来自同一文献的不同页，也可能跨文献），为作者整理一份「阅读小结」草稿，供作者确认后新建为自己的笔记。
必须遵守以下规范：
1. 只输出 JSON，不要解释、不要代码块标记。格式：{"title":"…","content":"Markdown 正文"}
2. title 用 12–24 个汉字点明这批批注围绕的议题；不要以「阅读小结」开头，不要用引号。
3. content 用 Markdown：先写 2–3 段综述（把批注之间的共同点、差异或论证线索组织起来，用自己的话转述），再写「## 可继续追踪的问题」，用「- 」列 2–4 条；如某项判断来自特定批注，可在句末括注（p.X）或（文献简称，p.X）。必要引用少量原文时用 > 引用块，不要复制大段原文。
4. 严禁编造批注中没有的观点、数据、作者或页码；材料不足时宁可写得克制；不要输出与批注无关的泛泛之谈。
5. 使用中文（除非批注主体为英文且作者偏好要求）。`

export function buildReadingSummaryPrompt({ project, annotations }) {
  const list = (annotations || []).map((a, i) => {
    const head = `【批注 ${i + 1}】${a.work || '未知文献'}${a.page ? ` · p.${a.page}` : ''}${a.typeLabel ? ` · ${a.typeLabel}` : ''}`
    return `${head}\n${a.quote || '（空批注）'}`
  }).join('\n\n')
  const prompt = [
    `【项目名称】${project?.name || ''}`,
    `【选中的批注】（共 ${(annotations || []).length} 条）\n${list}`,
    '【输出】只输出 JSON：{"title":"…","content":"…"}；不要把批注原文直接当小结，不要改动或遗漏关键限定条件。',
  ].join('\n\n')
  return { system: READING_SUMMARY_SYSTEM, prompt }
}

export function parseReadingSummary(raw) {
  let text = String(raw || '').trim()
  text = text.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim()
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  let title = ''
  let content = ''
  if (start >= 0 && end > start) {
    try {
      const json = JSON.parse(text.slice(start, end + 1))
      title = String(json.title || '').replace(/^[\s"'“”‘’「」]+|[\s"'“”‘’「」]+$/g, '').replace(/\s+/g, ' ').trim()
      content = String(json.content || json.markdown || '').trim()
    } catch { /* fallback below */ }
  }
  if (!content) {
    const plain = text.replace(/^```(?:markdown|md)?\s*/i, '').replace(/```\s*$/i, '').trim()
    if (plain.startsWith('{')) throw new Error('模型返回的阅读小结不是有效的 JSON')
    content = plain
  }
  if (!title) {
    const firstLine = content.split(/\r?\n/).map(x => x.replace(/^#+\s*/, '').trim()).find(Boolean) || ''
    title = firstLine.slice(0, 24)
  }
  if (title.length > 48) title = title.slice(0, 48).replace(/[，、；：,;:。.!！?？\s]+$/, '')
  if (content.length > 12000) content = content.slice(0, 12000) + '\n\n…（已截断）'
  if (!content.trim()) throw new Error('模型没有返回可用的阅读小结，请重试')
  return { title, content }
}


/* ── 批次 4：项目摘要与关键词生成（只读生成预览；作者确认后由客户端 PATCH 写入项目 meta） ── */

const PROJECT_META_SYSTEM = `你是严谨的学术写作助手。请根据作者的项目题名、章节结构与正文内容，为这部书稿 / 论文生成「摘要」与「关键词」草稿，供作者核对后采用。
必须遵守以下规范：
1. 只输出 JSON（不要解释、不要 Markdown 代码块）。格式：{"abstract":"…","keywords":["…","…"]}
2. 摘要用一段连贯的学术中文（不要分点、不要小标题、不要「本文」「本文认为」堆砌）：交代研究问题、材料 / 语料、方法与主要发现 / 论点，忠实于正文，不得编造正文没有的理论、数据、作者或结论；正文信息不足时写得克制，不臆测。
3. 关键词是 2–8 个字的学术术语 / 主题词，不要用整句、不要用书名号包整句、不要与题名逐字重复、彼此不包含；按重要程度排序。
4. 严格遵守给定的字数与关键词个数约束；如给了语言要求（中 / 英）按对应语言输出。`

export function buildProjectMetaPrompt({ project, corpus, kind = 'both', constraints = {} }) {
  const c = constraints || {}
  const parts = []
  parts.push(`【项目题名】${project?.name || ''}${project?.subtitle ? ' —— ' + project.subtitle : ''}`)
  if (project?.meta?.docKind) parts.push(`【文体】${project.meta.docKind}`)
  if (c.abstractMin || c.abstractMax) parts.push(`【摘要字数】${c.abstractMin || 150}–${c.abstractMax || 300} 字（汉字计）`)
  if (c.keywordsMin || c.keywordsMax) parts.push(`【关键词个数】${c.keywordsMin || 3}–${c.keywordsMax || 5} 个`)
  if (c.language === 'en') parts.push('【输出语言】English（abstract 与 keywords 都用英文）')
  else parts.push('【输出语言】中文（关键词与摘要用中文学术表达；必要的外文专名保留原文）')
  parts.push(`【书稿内容（节选，供提炼依据）】\n${clip(corpus || '', 14000) || '（尚未写正文：请仅根据题名与章节标题谨慎生成，并在心里承认信息有限，不要编造具体发现）'}`)
  if (kind === 'abstract') parts.push('【本次只生成摘要】只输出 {"abstract":"…"}；不要输出关键词。')
  else if (kind === 'keywords') parts.push('【本次只生成关键词】只输出 {"keywords":["…","…"]}；不要输出摘要。')
  else parts.push('【输出】只输出 JSON：{"abstract":"…","keywords":["…","…"]}')
  if (project?.meta?.abstract && kind !== 'keywords') parts.push(`【现有摘要（供参考，可改写但不要照抄错误）】\n${clip(project.meta.abstract, 1200)}`)
  if (project?.meta?.keywords && kind !== 'abstract') parts.push(`【现有主题词（供参考，可保留合理的）】\n${clip(project.meta.keywords, 300)}`)
  return { system: PROJECT_META_SYSTEM, prompt: parts.join('\n\n') }
}

/** 清洗模型返回的摘要 / 关键词：去除 Markdown 围栏、引号、编号，按个数与长度约束裁剪。 */
export function parseProjectMetaResult(raw, { kind = 'both', maxKeywords = 6, maxAbstract = 1200 } = {}) {
  let text = String(raw || '').trim()
  text = text.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim()
  let obj = null
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start >= 0 && end > start) {
    try { obj = JSON.parse(text.slice(start, end + 1)) } catch { obj = null }
  }
  let abstract = ''
  let keywords = []
  if (obj && typeof obj === 'object') {
    abstract = String(obj.abstract || obj.summary || '')
    const kw = obj.keywords
    if (Array.isArray(kw)) keywords = kw.map(x => String(x || ''))
    else if (typeof kw === 'string') keywords = kw.split(/[;,，；、\n]+/)
  } else if (kind === 'keywords') {
    keywords = text.split(/[;,，；、\n]+/)
  } else {
    abstract = text
  }
  abstract = abstract
    .replace(/^```[a-z]*\s*/i, '').replace(/```\s*$/i, '')
    .replace(/^\s*[-*>]\s*/gm, '')
    .replace(/^\s*\d+[.、)]\s*/gm, '')
    .replace(/^\s*(?:摘\s*要|abstract)\s*[:：]\s*/i, '')
    .replace(/\*\*/g, '').replace(/\s+/g, ' ')
    .replace(/^["'“”‘’「」]+|["'“”‘’「」]+$/g, '')
    .trim()
  const cap = Math.max(80, Math.min(5000, Number(maxAbstract) || 1200))
  if (abstract.length > cap) abstract = abstract.slice(0, cap).replace(/[，、；：,;:.。!！?？\s]+$/, '')
  const seen = new Set()
  const out = []
  for (let kw of keywords) {
    kw = String(kw || '')
      .replace(/^[\s"'“”‘’「」《》【】\[\]()（）*•\-–—]+|[\s"'“”‘’「」《》【】\[\]()（）]+$/g, '')
      .replace(/\s+/g, ' ').trim()
    if (!kw) continue
    if (kw.length > 24) kw = kw.slice(0, 24).trim()
    const k = kw.toLowerCase()
    if (seen.has(k)) continue
    seen.add(k)
    out.push(kw)
    if (out.length >= Math.max(1, Math.min(12, Number(maxKeywords) || 6))) break
  }
  if (kind === 'abstract' && !abstract) throw new Error('模型没有返回可用的摘要，请重试')
  if (kind === 'keywords' && !out.length) throw new Error('模型没有返回可用的关键词，请重试')
  if (kind === 'both' && !abstract && !out.length) throw new Error('模型没有返回可用的摘要或关键词，请重试')
  return { abstract, keywords: out }
}
