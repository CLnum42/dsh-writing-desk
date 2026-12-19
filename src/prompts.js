import { creatorNames, refYear } from './citations.js'
import { flattenOutline, numberingOf, nodeTitle, scopeNodes, effectiveRequirement } from './outline.js'

const clip = (text, max) => {
  const s = String(text || '').trim()
  if (s.length <= max) return s
  return `${s.slice(0, max)}…（已截断）`
}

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

export function buildChapterPrompt({ project, chapters, chapterId, notes, files, allowedRefs, instruction, mode = 'draft' }) {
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
      const gist = node.gist ? `｜主旨：${clip(String(node.gist).replace(/\s+/g, ' ').trim(), 40)}` : ''
      const num = nums.get(node.id)
      return `${'  '.repeat(depth)}${mark}${num ? num.number + ' ' : ''}${nodeTitle(node, depth)}${target}${gist}`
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
  const gistLine = chapter.gist
    ? `本节主旨（只作规划提示，不是正文，不要照抄）：${clip(String(chapter.gist).replace(/\s+/g, ' ').trim(), 240)}`
    : '本节主旨：（未填写）'

  const prompt = [
    `【项目名称】${project?.name || ''}`,
    `【全书大纲】\n${outlineLines}`,
    `【当前章节】${cur.path.join(' / ')}\n${gistLine}\n${reqLine}\n目标字数：${chapter.targetWords || 0} 字`,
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

  return {
    system: isContinue ? CHAPTER_CONTINUE_SYSTEM : CHAPTER_SYSTEM,
    prompt,
    stats: { notesTotal: linkedNotes.length, notesSent, notesTitledOnly: titleOnlyNotes.length, filesTotal: linkedFiles.length, filesSent, scopeNodes: scope.length, inheritedRequirement: !!eff.inheritedFrom },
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

const OUTLINE_SYSTEM = `你是学术写作规划助手。请根据项目名称、已有笔记要点和用户的补充要求，提出一份章节框架。
只输出 JSON，不要解释，不要代码块标记。格式：
{"chapters":[{"title":"章节标题","requirement":"本节写作要求（1-2 句）","targetWords":1200,"children":[]}]}
要求：标题简洁准确，层级 2–3 层，总章节数 6–16 个；targetWords 为整数（字数）。`

export function buildOutlinePrompt({ projectName, instruction, notes }) {
  let budget = 14000
  const blocks = []
  for (const n of notes || []) {
    if (budget <= 0) break
    const body = clip(n.content, Math.min(2000, budget))
    budget -= body.length
    blocks.push(`【${n.title || '未命名'}】\n${body}`)
  }
  const prompt = [
    `【项目名称】${projectName || ''}`,
    instruction ? `【用户要求】${instruction}` : '',
    `【笔记要点】\n${blocks.length ? blocks.join('\n\n') : '（无）'}`,
    `【输出】只输出 JSON。`,
  ]
    .filter(Boolean)
    .join('\n\n')
  return { system: OUTLINE_SYSTEM, prompt }
}

export function parseOutlineSuggestion(text) {
  let raw = String(text || '').trim()
  raw = raw.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim()
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  if (start < 0 || end <= start) throw new Error('模型返回的不是有效的 JSON 大纲')
  const json = JSON.parse(raw.slice(start, end + 1))
  const list = Array.isArray(json) ? json : json.chapters || json.outline || []
  if (!Array.isArray(list) || list.length === 0) throw new Error('模型返回的大纲为空')
  return list
}
const RANK_SYSTEM = `你是学术写作的资料整理助手。你会拿到一个章节（标题、写作要求、计划条目）、项目大纲和挂在这一章材料里的若干条笔记。请判断每条笔记对「写这一章」的相关程度，从最相关到最不相关排序，并为每条给一句简短理由。
规则：
1. 只能调整顺序，不能新增、删除或改写笔记；每条编号必须恰好出现一次。
2. 理由不超过 25 个汉字，要具体指向这条笔记的内容与这一章 / 大纲的关系（例如「提供了霍译本双关处理的具体例证」），不要空话（避免只说"相关""有用"）。
3. 只输出 JSON，不要解释，不要代码块标记。格式：{"order":[{"i":1,"reason":"…"},…]}`

/** 整理视图某列（章节）「AI 相关性排序」的提示词；只排序 + 解释，不改章节关联、不改内容。 */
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
  if (chapter && chapter.gist) {
    chapterLines.push(`【本章主旨】${clip(String(chapter.gist).replace(/\s+/g, ' ').trim(), 200)}`)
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

/* ── 核心观点聚类（设计稿 §5：整理页「✦ 生成核心观点」） ── */

const INSIGHT_SYSTEM = `你是学术写作的资料整合助手。你会拿到一个章节（标题、写作要求、已有计划条目）、项目大纲和挂在这一节的若干条笔记。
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
  if (hit && hit.node.gist) chapterLines.push(`【本节主旨】${clip(String(hit.node.gist).replace(/\s+/g, ' ').trim(), 200)}`)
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
