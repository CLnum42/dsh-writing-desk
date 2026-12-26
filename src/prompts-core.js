import { creatorNames, refYear } from './citations.js'
import { flattenOutline, numberingOf, nodeTitle, scopeNodes, effectiveRequirement, countWords, findChapter } from './outline.js'
import { notePreviewText } from './util.js'
import { terminologyPromptLines } from './shared/text-health.js'
import { notesWithLegacyAliases } from './note-annotations.js'

export const clip = (text, max) => {
  const s = String(text || '').trim()
  if (s.length <= max) return s
  return `${s.slice(0, max)}…（已截断）`
}

/** 节点规划文本：优先用规划正文（plan）；plan 为空时才回退旧版「主旨」（gist）。 */
export function planningOf(node) {
  const plan = String((node && node.plan) || '').trim()
  if (plan) return { text: plan, legacy: false }
  const gist = String((node && node.gist) || '').trim()
  if (gist) return { text: gist, legacy: true }
  return null
}
export const oneLine = text => String(text || '').replace(/\s+/g, ' ').trim()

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

/** 规划生成与章节生成共用「本节 + 下级汇总」材料选取口径：笔记正文优先，预算用完后仅列标题。 */
export function gatherScopeMaterials({
  project, chapters, chapterId, notes, budget = 24000,
  titleOnlyNotice = '【未送入正文的笔记（仅标题，不要臆造内容）】',
  scopeLineOf = (total, sent, titled) => `（本节及下级共 ${total} 条笔记；已送入 ${sent} 条笔记${titled ? `，另有 ${titled} 条仅列标题` : ''}）`,
}) {
  // 旧逐条批注被折叠后，章节 noteIds 里可能还留着旧 id：补一组别名映射回所属批注笔记，挂接材料不丢
  const notesById = new Map(notesWithLegacyAliases(notes).map(n => [n.id, n]))
  // 批次 5 #11：章节的 fileIds（旧「资料」关联）不再送入写作提示词，只保留笔记与文献两类材料。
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
  let left = budget
  let notesSent = 0
  const blocks = []
  for (const n of linkedNotes) {
    if (left <= 0) break
    const body = clip(n.content, Math.min(4000, left))
    left -= body.length
    notesSent++
    blocks.push(`【笔记：${n.title || '未命名'}${n.kind === 'zotero-annotation' ? '（Zotero 批注）' : n.kind === 'zotero-annotations' ? '（Zotero 批注笔记）' : n.kind === 'zotero-note' ? '（Zotero 笔记）' : ''}】\n${body}`)
  }
  // 预算用完后剩下的笔记不整条丢弃，只给标题（设计稿 §8.2），让模型知道还有哪些材料可用
  const titleOnlyNotes = linkedNotes.slice(notesSent)
  if (titleOnlyNotes.length) {
    blocks.push(`${titleOnlyNotice}\n${titleOnlyNotes.map(n => `- ${n.title || '未命名'}`).join('\n')}`)
  }
  const scopeLine = scopeLineOf(linkedNotes.length, notesSent, titleOnlyNotes.length)
  return {
    linkedNotes, notesSent, titleOnlyNotes, blocks, scopeLine,
    stats: {
      notesTotal: linkedNotes.length,
      notesSent,
      notesTitledOnly: titleOnlyNotes.length,
      scopeNodes: scope.length,
    },
  }
}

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

  const {
    blocks: noteBlocks, scopeLine, stats: materialStats,
  } = gatherScopeMaterials({
    project, chapters, chapterId, notes,
    titleOnlyNotice: '【未送入正文的笔记（仅标题，供判断是否需要；不要臆造其内容）】',
    scopeLineOf: (total, sent, titled) => `（本节及下级小节共 ${total} 条笔记；受篇幅预算限制，已送入 ${sent} 条笔记${titled ? `，另有 ${titled} 条仅列标题` : ''}）`,
  })

  const refs = (Array.isArray(allowedRefs) ? allowedRefs : []).filter(r => r && typeof r === 'object')
  // 已从 Zotero 移出的文献（status:'missing'）不能再当作可用文献写进提示词，否则模型会引用查不到的键
  const usableRefs = refs.filter(r => r.status !== 'missing')
  const refBlock = usableRefs.length
    ? usableRefs.map(r => briefRef(r)).join('\n')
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
  const lengthLine = lengthWords > 0 ? `【篇幅要求】约 ${lengthWords} 字（不要明显偏离；若【补充指示】另有明确字数或篇幅要求，以补充指示为准）` : ''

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
    `【关联笔记】${scopeLine}\n${noteBlocks.length ? noteBlocks.join('\n\n') : '（无）'}`,
    `【可用文献】（[[cite:键]] 中「键」即下一行标注的文献键）\n${refBlock}`,
    isContinue
      ? `【输出要求】只输出紧接在「已写正文」之后的新增正文 Markdown，不要输出标题、参考文献列表或任何解释，也不要重复已有内容。`
      : `【输出要求】只输出「${chapter.title}」一节的正文 Markdown，不要输出标题、参考文献列表或任何解释。`,
  ]
    .filter(Boolean)
    .join('\n\n')

  const availableRefs = usableRefs
  return {
    system: isContinue ? CHAPTER_CONTINUE_SYSTEM : CHAPTER_SYSTEM,
    prompt,
    stats: {
      ...materialStats,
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


export function findChapterIn(chapters, id) {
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

