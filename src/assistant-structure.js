/**
 * 上下文选择的支撑查询（不调模型、不写盘）：
 *  - buildSourceStructure：把一篇笔记 / 正文 / 规划 / 对话拆成可勾选的小节 / 页段 / 段落（带字符区间与指纹头）；
 *  - searchContextCandidates：按关键词（检索索引）找候选素材，带命中摘录与位置；
 *  - 字符区间与 assistant-retrieval-index.js 的清洗口径一致，选段 locator 直接用在索引块上。
 */
import { flattenOutline, numberingOf } from './outline.js'
import { notePreviewText } from './util.js'
import { cleanText, cleanLabel, planPlainOf } from './assistant-retrieval-index.js'
import { rankRetrievalChunks } from './assistant-retrieval.js'
import { buildMaterialTitleMap, materialTitleOf } from './shared/assistant-material-meta.js'

const MAX_STRUCTURE_SECTIONS = 160
const MAX_PARA_CHARS = 1500

const isFulltext = note => Array.isArray(note && note.tags) && note.tags.includes('全文')

function sectionHead(text, start, end) {
  return cleanLabel(String(text).slice(start, Math.min(end, start + 40)), 40)
}

/** 按空行分段并适度合并，得到可勾选的段落 / 小节（无标题的长文用）。 */
function paragraphSections(text) {
  const out = []
  let cur = null
  for (const m of text.matchAll(/[^\n]+(?:\n(?!\s*\n)[^\n]+)*/g)) {
    const start = m.index
    const end = m.index + m[0].length
    const piece = m[0].trim()
    if (!piece) continue
    if (!cur) cur = { start, end, title: cleanLabel(piece, 26) }
    cur.end = end
    const len = cur.end - cur.start
    if (len >= MAX_PARA_CHARS || piece.length > MAX_PARA_CHARS) {
      out.push(cur)
      cur = null
    }
  }
  if (cur) out.push(cur)
  return out
}

/** 把长文切成 sections：有 Markdown 标题按标题；全文笔记无标题时按 [p.N] 页标；否则按段落。 */
function splitTextSections(text, { fulltext = false } = {}) {
  const s = String(text || '')
  const raw = []
  const headings = [...s.matchAll(/^#{1,6}\s+(.{1,60})$/gm)]
  if (headings.length) {
    if (s.slice(0, headings[0].index).trim()) raw.push({ start: 0, end: headings[0].index, title: '开头' })
    headings.forEach((m, i) => {
      const start = m.index
      const end = i + 1 < headings.length ? headings[i + 1].index : s.length
      raw.push({ start, end, title: cleanLabel(m[1], 40) || '小节' })
    })
  } else if (fulltext) {
    const pages = [...s.matchAll(/\[p\.\s*(\d+)\]/g)]
    if (pages.length) {
      if (s.slice(0, pages[0].index).trim()) raw.push({ start: 0, end: pages[0].index, title: '开头', pageFrom: null })
      pages.forEach((m, i) => {
        const start = m.index
        const end = i + 1 < pages.length ? pages[i + 1].index : s.length
        const n = Math.max(0, Math.floor(Number(m[1]) || 0))
        raw.push({ start, end, title: `p.${n}`, pageFrom: n, pageTo: n })
      })
    } else raw.push(...paragraphSections(s))
  } else raw.push(...paragraphSections(s))

  let list = raw.filter(x => x.end > x.start && s.slice(x.start, x.end).trim())
  if (list.length > MAX_STRUCTURE_SECTIONS) {
    const head = list.slice(0, MAX_STRUCTURE_SECTIONS - 1)
    const tailStart = list[MAX_STRUCTURE_SECTIONS - 1].start
    head.push({ start: tailStart, end: s.length, title: '其余部分' })
    list = head
  }
  return list.map((x, i) => {
    const start = x.start
    const end = x.end
    let pageFrom = x.pageFrom == null ? null : x.pageFrom
    let pageTo = x.pageTo == null ? null : x.pageTo
    if (fulltext && (pageFrom == null || pageTo == null)) {
      const a = pageOfAt(s, start)
      const b = pageOfAt(s, Math.max(start, end - 1))
      if (a != null) { pageFrom = pageFrom == null ? a : pageFrom; pageTo = pageTo == null ? b : pageTo }
    }
    return {
      key: `sec-${i}`, title: x.title || `第 ${i + 1} 节`, start, end, chars: end - start,
      head: sectionHead(s, start, end), pageFrom, pageTo,
    }
  })
}

function pageOfAt(text, pos) {
  let page = null
  for (const m of text.matchAll(/\[p\.\s*(\d+)\]/g)) {
    if (m.index > pos) break
    page = Math.max(0, Math.floor(Number(m[1]) || 0))
  }
  return page
}

function findChapterNode(chapters, id) {
  const hit = flattenOutline(chapters || []).find(x => x && x.node && x.node.id === id)
  return hit && hit.node ? hit.node : null
}

/** 单个来源的可选结构；kind 不在支持范围 / 来源不存在时返回 null。 */
export function buildSourceStructure(data, kind, id) {
  const k = String(kind || '')
  const sid = String(id || '')
  const notes = Array.isArray(data && data.notes) ? data.notes : []
  const chapters = Array.isArray(data && data.chapters) ? data.chapters : []
  const sessions = Array.isArray(data && data.sessions) ? data.sessions : []
  if (!sid) return null
  const titleMap = buildMaterialTitleMap({ notes, refs: Array.isArray(data && data.refs) ? data.refs : [], chapters })
  if (k === 'note') {
    const note = notes.find(n => n && n.id === sid && n.kind !== 'zotero-annotation' && n.kind !== 'zotero-annotations')
    if (!note) return null
    const fulltext = isFulltext(note)
    const rawText = fulltext ? cleanText(note.content) : ''
    const text = fulltext && rawText.trim() && !/^\s*</.test(rawText.trim()) ? rawText : notePreviewText(note.content, Infinity)
    const sections = splitTextSections(text, { fulltext })
    return { kind: k, id: sid, title: materialTitleOf(titleMap, k, sid, note.title || '未命名笔记'), chars: text.length, fulltext, supported: true, sections }
  }
  if (k === 'chapter' || k === 'plan' || k === 'outline') {
    const node = findChapterNode(chapters, sid)
    if (!node) return null
    const nums = numberingOf(chapters)
    const num = nums.get(node.id)
    const name = `${num ? num.number + ' ' : ''}${node.title || '未命名章节'}`
    let text = ''
    if (k === 'chapter') text = String(node.draft || '')
    else if (k === 'plan') text = planPlainOf(node) || ''
    else text = [`章节：${name}`, node.requirement ? `写作要求：${node.requirement}` : '', node.targetWords ? `目标字数：${node.targetWords}` : ''].filter(Boolean).join('\n')
    const sections = k === 'outline' ? [] : splitTextSections(text, { fulltext: false })
    const title = materialTitleOf(titleMap, k, sid, name)
    return { kind: k, id: sid, title: k === 'plan' ? `规划 · ${title}` : title, chars: text.length, fulltext: false, supported: k !== 'outline', sections }
  }
  if (k === 'chat') {
    const sess = sessions.find(s => s && s.id === sid)
    if (!sess) return null
    const msgs = (Array.isArray(sess.messages) ? sess.messages : []).filter(m => m && (m.role === 'user' || m.role === 'assistant') && String(m.content || '').trim())
    let sections = msgs.slice(0, 200).map((m, i) => ({
      key: `msg-${i}`, title: `第 ${i + 1} 条 · ${m.role === 'user' ? '作者' : '助手'}`, from: i + 1, to: i + 1,
      chars: Math.min(String(m.content || '').length, m.role === 'user' ? 600 : 1500), head: cleanLabel(m.content, 40), pageFrom: null, pageTo: null,
    }))
    if (msgs.length > 200) {
      sections = sections.slice(0, 199)
      sections.push({ key: 'msg-rest', title: `第 200–${msgs.length} 条`, from: 200, to: msgs.length, chars: 0, head: '', pageFrom: null, pageTo: null })
    }
    return { kind: 'chat', id: sid, title: String(sess.title || '历史对话'), chars: msgs.reduce((n, m) => n + String(m.content || '').length, 0), fulltext: false, supported: true, sections, totalMessages: msgs.length }
  }
  return null
}

/** 按关键词找候选素材（标题 / 正文 / 批注 / 对话都走检索索引）；每个来源只留最高分块。 */
export function searchContextCandidates(index, query, { limit = 30 } = {}) {
  const q = String(query == null ? '' : query).trim()
  if (!q) return []
  const cap = Math.max(1, Math.min(50, Math.round(Number(limit) || 30)))
  const hits = rankRetrievalChunks(index, q, { limit: Math.max(cap * 4, 80) })
  const bySource = new Map()
  for (const c of hits) {
    if (!c || c.sourceType === 'outline' || c.annotationBook) continue
    const kind = c.sourceType
    const id = String(c.sourceId || '')
    if (!id) continue
    const key = `${kind}|${id}`
    if (bySource.has(key)) continue
    const snippet = cleanLabel(c.text, 120)
    bySource.set(key, {
      kind, id, title: String(c.title || '未命名来源').replace(/^规划 · |^大纲 · |^对话 · /, ''),
      hint: String(c.locator || ''), snippet,
      locator: c.pageLabel || c.locator || '', fulltext: !!c.fulltext,
      ...(c.ocrNoise ? { ocrNoise: true } : {}),
      ...(c.duplicateRef ? { duplicateRef: true } : {}),
      ...(c.sourceColor ? { sourceColor: c.sourceColor } : {}),
      ...(c.page != null ? { page: c.page } : {}),
      _score: c.score,
    })
    if (bySource.size >= cap) break
  }
  return [...bySource.values()].map(x => { const { _score, ...rest } = x; void _score; return rest })
}