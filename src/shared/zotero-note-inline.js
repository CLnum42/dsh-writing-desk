/* ── Zotero 笔记「内联截图 + 引文回链」的排布计划（服务端 / 客户端 / 编辑器共用，纯函数） ──
 *
 * Zotero 来源的笔记在导入时，内嵌截图被换成纯文本占位符 `[图片批注 · p.5]`，行内引文如
 * `(朱振武 和 闵福德, 2017, p. 5)` 只是普通文字。编辑器不修改持久化的文档内容，只根据
 * 这份计划画「装饰」（ProseMirror Decoration）：
 *   - shots ：每个占位符（文本区间 from..to、所在段落的起点 pos 与大小 nodeSize）及对应截图序号
 *             （优先按页码配对，其次按出现顺序）；图片以块级 widget 插在段落起点，占位符文字被隐藏；
 *   - cites ：正文中与 Zotero 引文原文一致的区间及其 zotero:// 定位链接；
 *   - leftoverImages：正文里找不到占位符的截图序号（右栏可在正文上方兜底显示）。
 * 位置算法与 ProseMirror 一致：doc 的内容从 0 开始，非文本节点自身占 2（开 / 闭各 1）。
 */

const ZOTERO_SHOT_PLACEHOLDER_RE = /^\[图片批注(?:\s*[·•]\s*p\.\s*([^\]]+?))?\]$/
const ZOTERO_INLINE_ATOMS = new Set(['hard_break', 'citation', 'note_ref', 'chat_ref', 'anno_ref', 'comment_ref', 'xref', 'math_inline'])

function zInlineIsAtom(n) {
  return !!n && ZOTERO_INLINE_ATOMS.has(n.type)
}

function zInlineNodeSize(n) {
  if (!n) return 0
  if (n.type === 'text') return String(n.text || '').length
  if (zInlineIsAtom(n)) return 1
  let size = 2
  for (const c of Array.isArray(n.content) ? n.content : []) size += zInlineNodeSize(c)
  return size
}

/**
 * @param {{type:string, content?:any[]}} doc 合法的富文本文档 JSON（与 ProseMirror 位置一致）
 * @param {{images?:any[], citations?:any[]}} media 服务端 zotero-media 返回的数据
 * @returns {{shots:any[], cites:any[], leftoverImages:number[], placeholderCount:number}}
 */
export function planZoteroNoteInline(doc, media) {
  const images = media && Array.isArray(media.images) ? media.images : []
  const citations = media && Array.isArray(media.citations) ? media.citations.filter(c => c && c.text && c.url) : []
  const placeholders = []
  const rawCites = []
  const root = doc && typeof doc === 'object' ? doc : { type: 'doc', content: [] }

  const visit = (node, start, inCode, para) => {
    if (!node || typeof node !== 'object') return
    if (node.type === 'text') {
      const text = String(node.text || '')
      if (!inCode && text && para) {
        // 导入时截图被替换成独立一行的占位符（常与后面的引文在同一段里，用硬换行隔开）
        const m = ZOTERO_SHOT_PLACEHOLDER_RE.exec(text.trim())
        if (m) placeholders.push({ pos: para.pos, nodeSize: para.size, from: start, to: start + text.length, page: (m[1] || '').trim() })
      }
      if (!inCode && text) {
        for (const c of citations) {
          const needle = String(c.text || '')
          if (!needle) continue
          let at = 0
          while (at <= text.length) {
            const i = text.indexOf(needle, at)
            if (i < 0) break
            rawCites.push({
              from: start + i,
              to: start + i + needle.length,
              text: needle,
              url: String(c.url || ''),
              page: c.page != null ? String(c.page) : '',
              annotationKey: c.annotationKey || '',
            })
            at = i + Math.max(1, needle.length)
          }
        }
      }
      return
    }
    const nextCode = inCode || node.type === 'code_block'
    const nextPara = node.type === 'paragraph' ? { pos: start, size: zInlineNodeSize(node) } : para
    const childStart = node.type === 'doc' ? start : start + 1
    let cur = childStart
    for (const c of Array.isArray(node.content) ? node.content : []) {
      visit(c, cur, nextCode, nextPara)
      cur += zInlineNodeSize(c)
    }
  }
  visit(root, 0, false, null)

  // 占位符 ↔ 截图：先按页码配对（同页多张按顺序），对不上再按出现顺序兜底
  const used = new Set()
  const shots = []
  for (const ph of placeholders) {
    let idx = -1
    if (ph.page) idx = images.findIndex((im, i) => !used.has(i) && String((im && im.page) || '') === ph.page)
    if (idx < 0) idx = images.findIndex((im, i) => !used.has(i))
    if (idx < 0) continue
    used.add(idx)
    const im = images[idx] || {}
    shots.push({
      pos: ph.pos,
      nodeSize: ph.nodeSize,
      from: ph.from,
      to: ph.to,
      page: ph.page || String(im.page || ''),
      imageIndex: idx,
      exists: !!im.exists,
    })
  }
  const leftoverImages = images.map((_, i) => i).filter(i => !used.has(i))

  // 引文区间去重（重叠时保留先出现的、较长的那条）
  rawCites.sort((a, b) => a.from - b.from || (b.to - b.from) - (a.to - a.from))
  const cites = []
  for (const c of rawCites) {
    const prev = cites[cites.length - 1]
    if (prev && c.from < prev.to) continue
    cites.push(c)
  }
  return { shots, cites, leftoverImages, placeholderCount: placeholders.length }
}