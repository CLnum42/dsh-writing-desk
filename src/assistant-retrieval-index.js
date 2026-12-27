/**
 * R4 / P2：检索索引的确定性构建（从 assistant-retrieval.js 拆出，避免模块超 500 行）。
 *
 * 来源：章节正文 / 规划 / 大纲、作者笔记、Zotero 批注、文献题录与摘要、历史对话（chat，受 aiRetainChats 约束）。
 * 全文笔记（标签含「全文」）带 fulltext 标记与页 / 小节 locator；历史对话只索引最近 100 个会话、总量 ≤200 万字。
 */
import { createHash } from 'node:crypto'
import { flattenOutline, numberingOf } from './outline.js'
import { notePreviewText } from './util.js'
import { creatorNames, refYear } from './citations.js'
import { planningPlainText } from './shared/rich-text.js'
import { buildMaterialTitleMap, materialTitleOf, materialMetaOf } from './shared/assistant-material-meta.js'

export const RETRIEVAL_VERSION = 'r9-material-meta'
export const RETRIEVAL_CHUNK_CHARS = 600
export const RETRIEVAL_OVERLAP_CHARS = 80
export const RETRIEVAL_MAX_PER_SOURCE = 2
export const RETRIEVAL_MAX_PER_SOURCE_FULLTEXT = 4
const RETRIEVAL_CHAT_SESSIONS_LIMIT = 100
const RETRIEVAL_CHAT_TOTAL_CHARS = 2_000_000

export const RETRIEVAL_SOURCE_ORDER = Object.freeze(['chapter', 'plan', 'outline', 'note', 'annotation', 'ref', 'chat'])
export const RETRIEVAL_SOURCE_LABELS = Object.freeze({
  chapter: '章节正文', plan: '章节规划', outline: '大纲', note: '作者笔记',
  annotation: '批注', ref: '文献', chat: '历史对话',
})

const STOP_WORDS = new Set(['the', 'and', 'for', 'with', 'from', 'that', 'this', 'into', 'are', 'was', 'were', 'not', 'but'])
const sha256 = text => createHash('sha256').update(String(text == null ? '' : text)).digest('hex')
export const cleanText = value => String(value == null ? '' : value).replace(/\r\n?/g, '\n').replace(/\u0000/g, '')
export const cleanLabel = (value, max = 400) => cleanText(value).replace(/\s+/g, ' ').trim().slice(0, max)

/** 英文单词 + 中文二元切片；只用于 v1 关键词评分，绝不把它称为语义检索。 */
export function retrievalTokens(text) {
  const freq = new Map()
  const s = cleanText(text).normalize('NFKC').toLowerCase()
  const add = token => {
    if (!token || token.length < 2 || STOP_WORDS.has(token)) return
    freq.set(token, (freq.get(token) || 0) + 1)
  }
  for (const m of s.matchAll(/[a-z0-9][a-z0-9_'-]*/g)) {
    const w = m[0]
    add(w)
    if (w.length > 5) add(w.slice(0, 5))
  }
  for (const run of s.match(/[\u3400-\u9fff]+/g) || []) {
    if (run.length === 1) add(run)
    for (let i = 0; i < run.length - 1; i++) add(run.slice(i, i + 2))
  }
  return freq
}

/** 按段落 / 句末边界切 600 字以内片段；start/end 是相对该来源纯文本的字符偏移。 */
export function chunkRetrievalText(text, { maxChars = RETRIEVAL_CHUNK_CHARS, overlap = RETRIEVAL_OVERLAP_CHARS } = {}) {
  const s = cleanText(text)
  if (!s.trim()) return []
  const max = Math.max(80, Math.min(600, Math.round(Number(maxChars) || RETRIEVAL_CHUNK_CHARS)))
  const ov = Math.max(0, Math.min(Math.round(Number(overlap) || 0), Math.floor(max * 0.35)))
  const out = []
  let pos = 0
  while (pos < s.length) {
    let end = Math.min(s.length, pos + max)
    if (end < s.length) {
      const floor = pos + Math.max(40, Math.floor(max * 0.55))
      for (let i = end; i > floor; i--) {
        if ('\n。！？；.!?;'.includes(s[i - 1])) { end = i; break }
      }
    }
    let a = pos
    let b = end
    while (a < b && /\s/.test(s[a])) a++
    while (b > a && /\s/.test(s[b - 1])) b--
    if (b > a) {
      const t = s.slice(a, b)
      out.push({ text: t, start: a, end: b, hash: sha256(t) })
    }
    if (end >= s.length) break
    pos = Math.max(pos + 1, end - ov)
  }
  return out
}

export function planPlainOf(node) {
  return planningPlainText(node, cleanText)
}

/**
 * 文献题录摘要文本（上下文「参考文献」与检索索引共用）。
 * collapse=true 时压缩空白（上下文引文的 display 口径）；titleMax / whereMax > 0 时按上限截断。
 */
export function refProfileOf(ref, { titleMax = 0, whereMax = 0, collapse = false } = {}) {
  const authors = creatorNames(ref).join(', ')
  const label = (value, max) => {
    const text = cleanText(value)
    const cleaned = collapse ? text.replace(/\s+/g, ' ').trim() : text.trim()
    return max > 0 ? cleaned.slice(0, max) : cleaned
  }
  const title = label(ref.title, titleMax) || '未命名文献'
  const year = refYear(ref)
  const where = label(ref.publicationTitle || ref.publisher || ref.university || '', whereMax)
  const abstract = cleanText(ref.abstractNote).trim()
  return {
    title,
    text: [
      title,
      [authors, year, where].filter(Boolean).join(' · '),
      abstract ? `摘要：${abstract}` : '',
    ].filter(Boolean).join('\n'),
  }
}

/** 全文笔记：以标签「全文」为准（不靠标题；导入后标题会带「· 笔记」后缀）。 */
function isFulltextNote(note) {
  if (!note || note.kind === 'zotero-annotation') return false
  const tags = [...(Array.isArray(note.tags) ? note.tags : []), ...(Array.isArray(note.sourceTags) ? note.sourceTags : [])]
  return tags.some(t => String(t || '').trim() === '全文')
}

/** 全文笔记的页标（`[p.N]`）与小标题（`## 标题`）位置表；用于给片段生成可回查的 locator。 */
function fulltextMarks(text) {
  const marks = []
  const s = cleanText(text)
  for (const m of s.matchAll(/^#{1,6}\s+(.{1,60})$/gm)) marks.push({ pos: m.index, section: cleanLabel(m[1], 60) })
  for (const m of s.matchAll(/\[p\.\s*(\d+)\]/g)) marks.push({ pos: m.index, page: Math.max(0, Math.floor(Number(m[1]) || 0)) })
  return marks.sort((a, b) => a.pos - b.pos)
}

/** 位置 start 之前最近的小节 / 页码（locator 与回答里的来源标签共用）。 */
function fulltextLocatorAt(marks, start) {
  let section = ''
  let page = null
  for (const mk of marks) {
    if (mk.pos > start) break
    if (mk.section != null) section = mk.section
    if (mk.page != null) page = mk.page
  }
  const bits = []
  if (page != null) bits.push(`p.${page}`)
  if (section) bits.push(`§ ${section}`)
  return { label: bits.join(' · '), page, section }
}

function chatDateOf(session) {
  const iso = String(session && (session.updatedAt || session.createdAt) || '')
  return iso ? iso.slice(0, 10) : ''
}

/**
 * 建立确定性索引：章节正文 / 规划 / 大纲、作者笔记、Zotero 批注、文献题录与摘要、历史对话。
 * sessions 只在「AI 对话历史随项目保存」开启时由调用方传入；空数组 = 不索引对话。
 */
export function buildRetrievalIndex({ chapters = [], notes = [], refs = [], sessions = [] } = {}) {
  const chunks = []
  const seen = new Set()
  const flatForTitles = flattenOutline(chapters)
  const numsForTitles = numberingOf(chapters)
  const titleMap = buildMaterialTitleMap({
    notes, refs,
    chapters: flatForTitles.map(x => ({ ...x.node, __num: (numsForTitles.get(x.node.id) || {}).number || '' })),
  })
  const stats = { chapter: 0, plan: 0, outline: 0, note: 0, annotation: 0, ref: 0, chat: 0, sources: 0 }
  const push = (sourceType, sourceId, title, text, locatorBase, extras = null) => {
    if (!sourceId) return
    let order = 0
    for (const part of chunkRetrievalText(text)) {
      const chunkId = `${sourceType}_${sha256(sourceId).slice(0, 12)}_${order}_${part.hash.slice(0, 8)}`
      if (seen.has(chunkId)) continue
      seen.add(chunkId)
      const extra = typeof extras === 'function' ? extras(part.start) : extras
      chunks.push({
        chunkId, sourceType, sourceId: String(sourceId), title: cleanLabel(title || '未命名来源'),
        locator: `${locatorBase || '字符'} ${part.start}–${part.end}`,
        text: part.text, hash: part.hash, start: part.start, end: part.end,
        ...(extra || {}),
      })
      stats[sourceType] = (stats[sourceType] || 0) + 1
      order += 1
    }
    stats.sources += 1
  }

  for (const note of Array.isArray(notes) ? notes : []) {
    if (!note || !note.id) continue
    // P2：AI 整理生成的笔记（标签「AI 整理」）不作为原始证据入索引，避免模型拿自己的整理结果当来源
    if (Array.isArray(note.tags) && note.tags.includes('AI 整理')) continue
    const kind = note.kind === 'zotero-annotation' ? 'annotation' : 'note'
    // 文献批注快照（zotero-annotations）仍进项目索引供「找相关」检索，但 AI 助手检索默认排除（annotationBook 标记）
    const annoBook = note.kind === 'zotero-annotations'
    const fulltext = isFulltextNote(note)
    const meta = materialMetaOf(titleMap, kind, note.id)
    const displayTitle = materialTitleOf(titleMap, kind, note.id, note.title || '未命名笔记')
    const quality = meta && meta.ocrNoise ? { ocrNoise: true } : null
    const colorExtras = meta && kind === 'annotation'
      ? { sourceColor: meta.color || '', ...(meta.page ? { page: meta.page } : {}) }
      : null
    // 全文笔记保留原始换行 / 小标题 / [p.N] 页标（notePreviewText 会把它们压成一行，页与节就定位不到了）
    const rawText = fulltext ? cleanText(note.content) : ''
    const text = fulltext && rawText.trim() && !/^\s*</.test(rawText.trim()) ? rawText : notePreviewText(note.content, Infinity)
    if (fulltext) {
      const marks = fulltextMarks(text)
      push(kind, note.id, displayTitle, text, '字符', start => {
        const at = fulltextLocatorAt(marks, start)
        const out = { fulltext: true, ...(quality || {}), ...(colorExtras || {}), ...(annoBook ? { annotationBook: true } : {}) }
        if (at.label) out.pageLabel = at.label
        if (at.page != null) out.page = at.page
        if (at.section) out.section = at.section
        return out
      })
    } else {
      push(kind, note.id, displayTitle, text, '字符', { ...(quality || {}), ...(colorExtras || {}), ...(annoBook ? { annotationBook: true } : {}) })
    }
  }
  for (const ref of Array.isArray(refs) ? refs : []) {
    if (!ref || ref.status === 'missing') continue
    const id = String(ref.key || ref.id || '').trim()
    if (!id) continue
    const built = refProfileOf(ref)
    const meta = materialMetaOf(titleMap, 'ref', id)
    const displayTitle = materialTitleOf(titleMap, 'ref', id, built.title)
    push('ref', id, displayTitle, built.text, ref.abstractNote ? '摘要 / 字符' : '题录 / 字符', meta && meta.duplicateRef ? { duplicateRef: true } : null)
  }
  // 历史对话：最近的 ≤100 个会话；用户消息最多 600 字、助手回答最多 1,500 字；总量 ≤200 万字
  const chatSessions = (Array.isArray(sessions) ? sessions : [])
    .filter(s => s && s.id && Array.isArray(s.messages))
    .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))
    .slice(0, RETRIEVAL_CHAT_SESSIONS_LIMIT)
  let chatChars = 0
  for (const session of chatSessions) {
    if (chatChars >= RETRIEVAL_CHAT_TOTAL_CHARS) break
    const title = `对话 · ${cleanLabel(session.title || '新对话', 80)}${chatDateOf(session) ? ` · ${chatDateOf(session)}` : ''}`
    const msgs = session.messages
    for (let i = 0; i < msgs.length; i++) {
      const m = msgs[i]
      if (!m || (m.role !== 'user' && m.role !== 'assistant')) continue
      const raw = cleanText(m.content).trim()
      if (!raw) continue
      const text = raw.slice(0, m.role === 'user' ? 600 : 1500)
      const before = stats.chat
      const remain = RETRIEVAL_CHAT_TOTAL_CHARS - chatChars
      if (remain <= 0) break
      push('chat', session.id, title, text.slice(0, remain), `对话 第${i + 1}条 / 字符`)
      chatChars += text.length
      if (stats.chat === before) continue
    }
  }
  const flat = flatForTitles
  const nums = numsForTitles
  for (const { node } of flat) {
    if (!node || !node.id) continue
    const name = materialTitleOf(titleMap, 'chapter', node.id, node.title || '未命名章节')
    if (String(node.draft || '').trim()) push('chapter', node.id, name, node.draft, '字符')
    const planText = planPlainOf(node)
    if (planText) push('plan', node.id, `规划 · ${name}`, planText, '字符')
    const outlineText = [`章节：${name}`, node.requirement ? `写作要求：${node.requirement}` : '', node.targetWords ? `目标字数：${node.targetWords}` : ''].filter(Boolean).join('\n')
    if (outlineText) push('outline', node.id, `大纲 · ${name}`, outlineText, '整节')
  }

  const avgLen = chunks.length ? chunks.reduce((n, c) => n + c.text.length, 0) / chunks.length : 1
  const fingerprint = sha256(`version=${RETRIEVAL_VERSION}\n` + chunks.map(c => `${c.chunkId}|${c.hash}|${c.start}|${c.end}`).sort().join('\n'))
  return {
    version: RETRIEVAL_VERSION,
    indexVersion: `r4idx_${fingerprint.slice(0, 20)}`,
    chunks, avgLen, stats: { ...stats, chunks: chunks.length },
  }
}