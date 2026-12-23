import { clip, oneLine, planningOf } from './prompts-core.js'
import { outlinePathEntries } from './prompts-planning.js'
import { flattenOutline, scopeNodes, effectiveRequirement } from './outline.js'
import { notePreviewText } from './util.js'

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
