/**
 * 研究笔记 → 助手来源文本（与向量库共用的唯一口径）。
 *
 * 来源 = 项目里的「我的笔记」（排除旧逐条批注 zotero-annotation 与文献批注快照 zotero-annotations）、提取文本非空的笔记；
 * 具体文本清洗 / 标题规则在这里统一，保证 assistant-grounding 的 [S#] 内容
 * 与 derived/embeddings 向量库按同一份文本、同一套偏移建库和比对哈希。
 */
import { notePreviewText } from './util.js'
import { cleanText, cleanLabel } from './assistant-retrieval-index.js'

const trim = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n)

/** 笔记 → 来源正文（去掉 Markdown / HTML 标记并压空白；全文笔记也走同一清洗）。 */
export function noteSourceText(note) {
  const raw = note && typeof note.content === 'string' ? note.content : ''
  try { return cleanText(notePreviewText(raw, Infinity)).replace(/\n{3,}/g, '\n\n').trim() } catch { return cleanText(raw).trim() }
}

/** 笔记 → 来源标题：优先笔记内 Markdown 标题，其次笔记标题，最后取正文首句。 */
export function noteSourceTitle(note, text) {
  const raw = note && typeof note.content === 'string' ? note.content : ''
  const m = /^\s*#{1,6}\s+(.+?)\s*$/m.exec(raw)
  if (m && m[1].trim()) return cleanLabel(m[1].trim(), 100)
  const t = cleanLabel(note && note.title, 100)
  if (t && !/^\s*$/.test(t) && !/ · 笔记$/.test(t)) return t
  return trim(String(text || '').replace(/^[#>*\-_\s]+/, ''), 40) || t || '未命名笔记'
}

/** 是否属于助手来源 / 向量库收录范围：非批注且有可提取正文。 */
export function isSourceNote(note) {
  if (!note || typeof note !== 'object' || !note.id) return false
  if (note.kind === 'zotero-annotation' || note.kind === 'zotero-annotations') return false
  return !!noteSourceText(note)
}
