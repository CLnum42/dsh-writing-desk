/* 学术对象导出层：图题编号、章节互指解析、注释导出为脚注 / 尾注。
 * 与富文本文档中的语义节点对应：
 *   xref   ↔ [[xref:targetId|label]]
 *   figure ↔ [[figure:id|label|caption]]
 *   table_caption ↔ [[tablecap:id|caption]]
 *   comment_ref ↔ [^n]（注释内容仍在 chapter.comments，exportable=false 不导出）
 */
import { flattenOutline, numberingOf } from './outline.js'

export function createAcademicContext(chapters) {
  return {
    numbers: numberingOf(chapters || []),
    byId: new Map(flattenOutline(chapters || []).map(x => [x.node.id, x.node])),
    noteMap: new Map(),
    notes: [],
    figures: [],
    tableCaptions: [],
    nextNoteId: 1,
    stats: { unresolvedXrefs: [], missingFigures: [] },
  }
}

function resolveXref(targetId, ctx) {
  const num = ctx.numbers.get(targetId)
  if (!num) {
    if (ctx.stats && Array.isArray(ctx.stats.unresolvedXrefs)) ctx.stats.unresolvedXrefs.push(targetId)
    return '【交叉引用已失效】'
  }
  return `（见 第 ${num.number} 节）`
}

function resolveFigures(md, ctx, opts = {}) {
  let seq = 0
  return String(md || '').replace(/^[ \t]*\[\[figure:[^\n]*\]\][ \t]*$/gm, line => {
    const m = /^\[\[figure:([^|\]\n]+)\|([^|\]\n]*)\|(.*?)(?:\|([^|\]\n]+))?\]\]$/.exec(line.trim())
    if (!m) return ''
    seq++
    const caption = String(m[3] || '').replace(/\|$/, '').replace(/\s+/g, ' ').trim()
    const fileId = m[4] || ''
    ctx.figures.push({ seq, caption, fileId })
    if (typeof opts.figureMarker === 'function') return opts.figureMarker(seq, caption, fileId)
    const capPart = caption ? `　${caption}` : ''
    const img = fileId && opts.images && opts.images.get(fileId)
    if (!img && fileId && opts.images && ctx.stats && Array.isArray(ctx.stats.missingFigures)) {
      ctx.stats.missingFigures.push({ fileId, caption })
    }
    if (img && img.data && img.mime) {
      const safeAlt = caption.replace(/[\[\]\n]/g, ' ').trim()
      const alt = safeAlt ? `图 ${seq}　${safeAlt}` : `图 ${seq}`
      return `![${alt}](data:${img.mime};base64,${Buffer.from(img.data).toString('base64')})`
    }
    return `**图 ${seq}**${capPart}`
  })
}

/**
 * 把一章的 Markdown 转成可导出的文本：
 * - 图题块按章内出现顺序编号；
 * - [[xref:targetId|label]] 按当前大纲编号解析，目标已删除则显式标为失效；
 * - 可导出注释分配给全局连续编号；markerFor(noteStyle, id, comment) 决定在文中留下什么标记。
 * 返回 { text, notes }。
 */
export function transformAcademicMarkdown(md, node, ctx, opts = {}) {
  const noteStyle = opts.noteStyle === 'endnote' ? 'endnote' : 'footnote'
  const markerFor = opts.markerFor || ((style, id) => (style === 'footnote' ? `[^${id}]` : `<sup>${id}</sup>`))
  let text = String(md || '')
  text = resolveFigures(text, ctx, opts)
  let tblSeq = 0
  text = text.replace(/^[ \t]*\[\[tablecap:([^|\]\n]+)\|(.*?)\]\][ \t]*$/gm, (all, id, caption) => {
    tblSeq++
    const cap = String(caption || '').replace(/\s+/g, ' ').trim()
    ctx.tableCaptions.push({ seq: tblSeq, id, caption: cap })
    if (typeof opts.tablecapMarker === 'function') return opts.tablecapMarker(tblSeq, cap, id)
    return cap ? `**表 ${tblSeq}**　${cap}` : `**表 ${tblSeq}**`
  })
  text = text.replace(/\[\[xref:([^|\]\n]+)\|([^\]\n]*)\]\]/g, (all, targetId) => resolveXref(targetId, ctx))

  const chapterId = node && node.id || ''
  const comments = Array.isArray(node && node.comments) ? node.comments : []
  const byMarker = new Map()
  for (const c of comments) {
    const m = Number(c && c.marker) || 0
    if (m > 0 && !byMarker.has(m)) byMarker.set(m, c)
  }
  text = text.replace(/\[\^(\d{1,4})\]/g, (all, digits) => {
    const marker = Number(digits)
    const c = byMarker.get(marker)
    if (!c || c.exportable === false) return ''
    const rawBody = opts.formattedComments && opts.formattedComments.get(`${chapterId}:${c.id}`)
    const body = String(rawBody != null ? rawBody : (c.body || '')).trim()
    if (!body) return ''
    const key = `${chapterId}:${marker}`
    let id = ctx.noteMap.get(key)
    if (!id) {
      id = ctx.nextNoteId++
      ctx.noteMap.set(key, id)
      ctx.notes.push({ id, kind: noteStyle === 'endnote' ? 'endnote' : 'footnote', chapterId, marker, body })
    }
    return markerFor(noteStyle, id, c)
  })
  return { text }
}

/** Markdown 导出用的脚注定义 / 尾注列表。 */
export function markdownNotesSection(ctx, noteStyle) {
  const notes = ctx.notes || []
  if (!notes.length) return ''
  if (noteStyle === 'endnote') {
    return '# 尾注\n\n' + notes.map((n, i) => `${i + 1}. ${n.body.replace(/\n+/g, ' ')}`).join('\n')
  }
  return notes.map(n => `[^${n.id}]: ${n.body.replace(/\n+/g, ' ')}`).join('\n')
}
