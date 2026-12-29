// 全书搜索与替换的纯函数核心（服务端接口与客户端定位共用）。
// 约束：不碰 DOM / Node API；替换只动 text 节点，跳过 citation / note_ref / anno_ref / xref / 公式 / 代码等结构化内容。
import { normalizeRichDoc } from './rich-text.js'

export const BOOK_SEARCH_SCOPES = ['body', 'plan', 'notes', 'refs']
export const BOOK_SEARCH_SCOPE_LABELS = { body: '正文', plan: '提纲规划', notes: '笔记', refs: '文献题录' }
export const BOOK_REPLACE_MAX_PREVIEW = 2000

function escapeRe(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function isAsciiWordChar(ch) {
  return !!ch && /[A-Za-z0-9_]/.test(ch)
}

/** 规范化搜索参数（范围只认四个值，分页封顶 100 条/页）。 */
export function normalizeBookSearchOptions(input) {
  const o = input && typeof input === 'object' ? input : {}
  const rawScopes = Array.isArray(o.scopes) ? o.scopes : (typeof o.scope === 'string' ? [o.scope] : [])
  const picked = new Set(rawScopes.filter(s => BOOK_SEARCH_SCOPES.indexOf(s) >= 0))
  if (!picked.size) picked.add('body')
  const scopes = BOOK_SEARCH_SCOPES.filter(s => picked.has(s))
  const page = Math.max(1, Math.floor(Number(o.page) || 1))
  const pageSize = Math.min(100, Math.max(1, Math.floor(Number(o.pageSize) || 40)))
  return {
    query: String(o.query == null ? '' : o.query).trim().slice(0, 500),
    replacement: String(o.replacement == null ? '' : o.replacement).slice(0, 10000),
    scopes,
    caseSensitive: o.caseSensitive === true,
    wholeWord: o.wholeWord === true,
    page,
    pageSize,
  }
}

/**
 * 在一段纯文本里找全部不重叠命中。
 * wholeWord 只对英文 / 数字边界生效（中文查询不受影响）。
 */
export function findTextMatches(text, query, options = {}) {
  const src = String(text == null ? '' : text)
  const q = String(query == null ? '' : query)
  if (!src || !q) return []
  let re
  try { re = new RegExp(escapeRe(q), options.caseSensitive ? 'g' : 'gi') } catch { return [] }
  const needLeft = isAsciiWordChar(q[0])
  const needRight = isAsciiWordChar(q[q.length - 1])
  const out = []
  let m
  while ((m = re.exec(src))) {
    if (!m[0].length) { re.lastIndex++; continue }
    const start = m.index
    const end = start + m[0].length
    if (options.wholeWord) {
      if (needLeft && isAsciiWordChar(src[start - 1])) continue
      if (needRight && isAsciiWordChar(src[end])) continue
    }
    out.push({ start, end, text: m[0] })
  }
  return out
}

function contextOf(src, start, end, left = 26, right = 42) {
  const a = Math.max(0, start - left)
  const b = Math.min(src.length, end + right)
  const before = src.slice(a, start).replace(/\s+/g, ' ').replace(/^\s+/, '')
  const after = src.slice(end, b).replace(/\s+/g, ' ').replace(/\s+$/, '')
  return {
    before: (a > 0 ? '…' : '') + before,
    after: after + (b < src.length ? '…' : ''),
  }
}

function matchRow(src, m, ordinal, extra = {}) {
  const ctx = contextOf(src, m.start, m.end)
  return {
    ordinal,
    start: m.start,
    end: m.end,
    matchText: src.slice(m.start, m.end),
    before: ctx.before,
    after: ctx.after,
    ...extra,
  }
}

/* ── 富文本 doc：把每个段落的连续 text 片段拼成可匹配组；结构化节点是屏障 ── */

const RICH_SKIP_TYPES = new Set([
  'code_block', 'math_block', 'math_inline', 'citation', 'note_ref', 'chat_ref', 'anno_ref',
  'comment_ref', 'xref', 'figure', 'horizontal_rule', 'table_caption', 'table_note',
])

function hasCodeMark(node) {
  return Array.isArray(node && node.marks) && node.marks.some(m => m && m.type === 'code')
}

function collectParagraphGroups(node, out) {
  let current = null
  const flush = () => {
    if (current && current.runs.length) {
      current.text = current.runs.map(r => r.text).join('')
      out.push(current)
    }
    current = null
  }
  for (const child of Array.isArray(node && node.content) ? node.content : []) {
    if (child && child.type === 'text' && !hasCodeMark(child)) {
      const text = String(child.text == null ? '' : child.text)
      if (!text) continue
      if (!current) current = { runs: [] }
      current.runs.push({ node: child, text })
    } else {
      // hard_break / citation / note_ref / anno_ref / xref / 公式等一律当屏障，命中不能跨过去
      flush()
    }
  }
  flush()
}

function walkRichDoc(node, out) {
  if (!node || typeof node !== 'object') return
  if (RICH_SKIP_TYPES.has(node.type)) return
  if (node.type === 'paragraph' || node.type === 'heading') { collectParagraphGroups(node, out); return }
  if (Array.isArray(node.content)) for (const c of node.content) walkRichDoc(c, out)
}

/** 富文本 doc → 可搜索的文本组（runs 引用原节点，只用于定位/替换，不用于展示）。 */
function richDocSearchGroups(doc) {
  const out = []
  walkRichDoc(doc, out)
  return out
}

/** 在富文本 doc 的 text 节点里搜索；返回带 ordinal 的命中与上下文。 */
export function searchRichDoc(doc, query, options = {}) {
  let norm
  try { norm = normalizeRichDoc(doc) } catch { norm = doc }
  const groups = richDocSearchGroups(norm)
  const matches = []
  let ordinal = 0
  groups.forEach((group, groupIndex) => {
    for (const m of findTextMatches(group.text, query, options)) {
      matches.push(matchRow(group.text, m, ordinal++, { groupIndex }))
    }
  })
  return matches
}

function applyReplacementToGroup(group, ranges, replacement) {
  const spans = []
  let cursor = 0
  for (const r of group.runs) {
    const len = r.text.length
    spans.push({ run: r, start: cursor, end: cursor + len })
    cursor += len
  }
  for (const [ms, me] of ranges.slice().sort((a, b) => b[0] - a[0])) {
    let placed = false
    for (const sp of spans) {
      if (sp.end <= ms || sp.start >= me) continue
      const cur = String(sp.run.node.text == null ? '' : sp.run.node.text)
      const localStart = Math.max(ms, sp.start) - sp.start
      const localEnd = Math.min(me, sp.end) - sp.start
      if (!placed) {
        sp.run.node.text = cur.slice(0, localStart) + replacement + cur.slice(localEnd)
        placed = true
      } else {
        sp.run.node.text = cur.slice(0, localStart) + cur.slice(localEnd)
      }
    }
  }
}

/**
 * 富文本 doc 内按命中序号替换：只改 text 节点；引用/注释/公式/代码等节点原样保留。
 * selectedOrdinals 是 searchRichDoc 返回的 ordinal 集合；返回规范化后的新 doc。
 */
export function replaceRichDocMatches(doc, query, options, selectedOrdinals, replacement) {
  let clone
  try { clone = normalizeRichDoc(JSON.parse(JSON.stringify(doc || {}))) } catch { clone = normalizeRichDoc(doc) }
  const groups = richDocSearchGroups(clone)
  const picked = selectedOrdinals instanceof Set ? selectedOrdinals : new Set(selectedOrdinals || [])
  const byGroup = new Map()
  let ordinal = 0
  groups.forEach((group, gi) => {
    const ranges = []
    for (const m of findTextMatches(group.text, query, options)) {
      if (picked.has(ordinal)) ranges.push([m.start, m.end])
      ordinal++
    }
    if (ranges.length) byGroup.set(gi, ranges)
  })
  for (const [gi, ranges] of byGroup) applyReplacementToGroup(groups[gi], ranges, String(replacement == null ? '' : replacement))
  return normalizeRichDoc(clone)
}

/* ── 旧版 Markdown 草稿：受保护区间替换成哨兵字符，命中与下标仍一一对应 ── */

const MD_PROTECT_RES = [
  /```[\s\S]*?(?:```|$)/g,
  /~~~[\s\S]*?(?:~~~|$)/g,
  /!\[[^\]\n]*\]\([^)\n]*\)/g,
  /\[\[(?:cite|xref|note|chat|anno|figure|tablecap|tablenote|math):[^\]\n]*\]\]/g,
  /`[^`\n]*`/g,
  /\]\([^)\n]*\)/g,
  /\$\$[\s\S]*?(?:\$\$|$)/g,
  /\$[^$\n]+\$/g,
  /\[\^[^\]\s]+\]/g,
  /<[^>\n]+>/g,
]

/** Markdown 草稿 → 屏蔽保护区间后的等长字符串（保护字符换成 \u0000，不能与普通查询匹配）。 */
export function maskMarkdownForSearch(markdown) {
  const src = String(markdown == null ? '' : markdown)
  const chars = src.split('')
  for (const re of MD_PROTECT_RES) {
    re.lastIndex = 0
    let m
    while ((m = re.exec(src))) {
      if (!m[0].length) { re.lastIndex++; continue }
      for (let i = m.index; i < m.index + m[0].length && i < chars.length; i++) chars[i] = '\u0000'
    }
  }
  return { src, masked: chars.join('') }
}

/** 在旧版 Markdown 草稿里搜索（跳过引用 / 注释 / 公式 / 代码 / 链接地址）。 */
export function searchMarkdownText(markdown, query, options = {}) {
  const { src, masked } = maskMarkdownForSearch(markdown)
  const out = []
  let ordinal = 0
  for (const m of findTextMatches(masked, query, options)) {
    out.push(matchRow(src, m, ordinal++))
  }
  return out
}

/** 在旧版 Markdown 草稿里按命中序号替换；只替换未受保护的片段。 */
export function replaceMarkdownMatches(markdown, query, options, selectedOrdinals, replacement) {
  const { src, masked } = maskMarkdownForSearch(markdown)
  const picked = selectedOrdinals instanceof Set ? selectedOrdinals : new Set(selectedOrdinals || [])
  const rep = String(replacement == null ? '' : replacement)
  let out = ''
  let last = 0
  let ordinal = 0
  for (const m of findTextMatches(masked, query, options)) {
    if (picked.has(ordinal)) {
      out += src.slice(last, m.start) + rep
      last = m.end
    }
    ordinal++
  }
  return out + src.slice(last)
}

/* ── 笔记 / 文献的纯文本提取（避免把 HTML 标签和 Markdown 记号当正文搜索） ── */

function decodeBasicEntities(s) {
  return String(s)
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/gi, '&')
}

export function noteContentToSearchText(content) {
  let s = String(content == null ? '' : content)
  if (/<\/?[a-z][\s\S]*>/i.test(s)) {
    s = s
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<br\s*\/?>/gi, ' ')
      .replace(/<\/(?:p|div|section|article|h[1-6]|li|ul|ol|blockquote|pre|tr|td|th|table|figure|figcaption)\s*>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
    s = decodeBasicEntities(s)
  } else {
    s = decodeBasicEntities(s)
  }
  s = s
    .replace(/^[ \t]*(#{1,6}|>+|[-*+]|\d+[.)])[ \t]+/gm, '')
    .replace(/\[([^\]\n]+)\]\((?:https?:\/\/|mailto:)[^)\n]+\)/g, '$1')
    .replace(/[*_`~]{1,3}/g, '')
  return s.replace(/\s+/g, ' ').trim()
}

function refAuthorsText(ref) {
  const a = ref && ref.authors
  if (Array.isArray(a)) {
    return a.map(x => {
      if (typeof x === 'string') return x
      if (!x || typeof x !== 'object') return ''
      if (x.name) return String(x.name)
      if (x.literal) return String(x.literal)
      return [x.last || x.lastName || '', x.first || x.firstName || ''].filter(Boolean).join(' ')
    }).filter(Boolean).join('; ')
  }
  return String(a || '')
}

export function refSearchText(ref) {
  if (!ref || typeof ref !== 'object') return ''
  const parts = [
    ref.title, ref.shortTitle, refAuthorsText(ref), ref.publication, ref.publisher,
    ref.year, ref.date, ref.volume, ref.issue, ref.pages, ref.abstract, ref.key,
  ].filter(v => v != null && String(v).trim() !== '')
  return parts.map(v => String(v).replace(/\s+/g, ' ').trim()).join(' · ')
}
