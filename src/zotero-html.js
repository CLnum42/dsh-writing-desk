/**
 * Zotero 笔记 HTML → 文本 / 轻 Markdown。
 *
 * 只做保守转换：保留文字与结构（标题、段落、强调、引用、列表、代码块、http 链接），
 * 丢弃写作台无法显示的内容：
 *   - `data-citation-items` / `data-citation` / `data-annotation` 等大属性（一条笔记能带几 KB）；
 *   - 内嵌图片（`<img>` 是批注截图，写作台拿不到图像数据）→ 换成占位行，保留页码；
 *   - `zotero://` 链接（宿主里打不开）→ 只保留文字。
 * 纯文本（例如 PDF 高亮）原样返回；疑似被预算截断的残片不转换（由 truncated 标记与修复流程处理）。
 */

const BLOCK_TAGS = new Set([
  'p', 'div', 'section', 'article', 'header', 'footer', 'main', 'aside',
  'table', 'thead', 'tbody', 'tr', 'figure', 'figcaption', 'dl', 'dt', 'dd',
])

export function looksLikeHtml(content) {
  return /^<[a-zA-Z!]/.test(String(content || '').trim())
}

/**
 * 中文排版范围：汉字、CJK 标点与符号、全角字符、缺字占位 □。
 * 落在这张表里的字符之间的空格是 PDF 文本层抽取的产物，不是原文。
 */
const CJKISH = '\\u3000-\\u303f\\u3400-\\u9fff\\uf900-\\ufaff\\ufe30-\\ufe4f\\uff00-\\uffef\\u25a1\\u2018-\\u201d\\u2014\\u2026'
const CJK_GAP_RE = new RegExp(`([${CJKISH}])[ \\t\\u00a0\\u3000]+(?=[${CJKISH}])`, 'g')
/** 私用区字符：PDF 内嵌字体里没有 Unicode 映射的字形（Zotero 存下来就是这些码位）。 */
const PUA_RE = /[\ue000-\uf8ff]/g
/** Zotero 的引文片段，如 "(朱振武 和 闵福德, 2017, p. 5)"：作者之间的空格是引文格式，不动。 */
const CITATION_SEG_RE = /(\([^()\n]*\b(?:19|20)\d{2}\b[^()\n]*\))/g

/**
 * 规整 Zotero 文本层抽出来的文字（PDF 高亮、批注）：
 *   - 去掉汉字 / 中文标点 / 全角字符之间的空格（PDF 抽取常在每个字之间插空格）；
 *     拉丁字母与数字之间的空格保留，"kind 的位置" 这类中英混排也只去掉中文一侧的空格；
 *   - 私用区字符（U+E000–U+F8FF）换成 □，不静默丢字：看到 □ 就知道原文这里有取不到字形的字；
 *   - 形如 "(作者 和 作者, 2017, p. 5)" 的引文片段保持原样。
 * quotedOnly：只规整引用行（以 ">" 开头的行）。Zotero 笔记正文里的高亮都落在引用块里，
 * 标题、自己的批注文字和 "Referred in 第三章 标题" 这类回链行不是抽取产物，一概不动。
 * 只在重新导入时生效，不改动已有笔记。
 */
export function tidyExtractedText(text, { quotedOnly = false } = {}) {
  return String(text || '')
    .split('\n')
    .map(line => {
      if (quotedOnly && !/^\s*>/.test(line)) return line
      return line
        .split(CITATION_SEG_RE)
        .map((seg, i) => (i % 2 ? seg : seg.replace(PUA_RE, '□').replace(CJK_GAP_RE, '$1')))
        .join('')
    })
    .join('\n')
}

export function decodeEntities(text) {
  return String(text)
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;|&#39;/gi, "'")
    .replace(/&#(\d+);/g, (m, d) => {
      const n = Number(d)
      return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m
    })
    .replace(/&#x([0-9a-f]+);/gi, (m, h) => {
      const n = parseInt(h, 16)
      return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m
    })
    .replace(/&amp;/gi, '&')
}

function attr(attrs, name) {
  const dq = new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`, 'i').exec(attrs)
  if (dq) return decodeEntities(dq[1])
  const sq = new RegExp(`\\b${name}\\s*=\\s*'([^']*)'`, 'i').exec(attrs)
  return sq ? decodeEntities(sq[1]) : ''
}

/** Zotero 内嵌批注图片的页码（data-annotation 是 URL 编码的 JSON）。 */
function annotationPage(attrs) {
  const raw = attr(attrs, 'data-annotation')
  if (!raw) return ''
  try {
    const j = JSON.parse(decodeURIComponent(raw))
    if (j.pageLabel) return String(j.pageLabel)
    if (j.position && typeof j.position.pageIndex === 'number') return String(j.position.pageIndex + 1)
  } catch { /* 属性不是合法 JSON：忽略 */ }
  return ''
}

export function zoteroHtmlToText(html) {
  const src = String(html || '')
  if (!looksLikeHtml(src)) return src
  const cleaned = src
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '')

  const lines = []      // { text, gap }：gap 表示这一行后面空一行
  const stack = []      // 块级上下文
  const lists = []      // { ordered, n }
  const links = []      // { href, start }
  let buf = ''
  let quote = 0
  let pre = 0

  const prefix = () => {
    let p = '> '.repeat(quote)
    const li = lists[lists.length - 1]
    const top = stack[stack.length - 1]
    if (li) p += li.ordered ? `${li.n}. ` : '- '
    else if (top && top.heading) p += '#'.repeat(top.heading) + ' '
    return p
  }
  const flush = (gap = true) => {
    const text = pre ? buf.replace(/[ \t]+$/g, '') : buf.replace(/[\s\u00a0]+/g, ' ').trim()
    buf = ''
    if (!text && !pre) return false
    lines.push({ text: prefix() + text, gap })
    return true
  }
  const openGap = () => { if (lines.length) lines[lines.length - 1].gap = true }

  const re = /<\/?([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>|([^<]+)/g
  let m
  while ((m = re.exec(cleaned))) {
    if (m[3] !== undefined) {
      buf += decodeEntities(pre ? m[3] : m[3].replace(/\s+/g, ' '))
      continue
    }
    const closing = m[0][1] === '/'
    const tag = m[1].toLowerCase()
    const attrs = m[2] || ''

    if (tag === 'img') {
      const alt = attr(attrs, 'alt').trim()
      const page = annotationPage(attrs)
      buf += `[${alt || '图片批注'}${page ? ` · p.${page}` : ''}]`
      continue
    }
    if (tag === 'br') { flush(false); continue }
    if (tag === 'hr') { flush(true); lines.push({ text: prefix() + '---', gap: true }); continue }
    if (tag === 'a') {
      if (!closing) links.push({ href: attr(attrs, 'href'), start: buf.length })
      else {
        const link = links.pop()
        const text = link ? buf.slice(link.start) : ''
        if (link && /^https?:/i.test(link.href) && text.trim()) {
          buf = buf.slice(0, link.start) + `[${text.trim()}](${link.href})` + buf.slice(link.start + text.length)
        }
      }
      continue
    }
    if (tag === 'strong' || tag === 'b') { buf += '**'; continue }
    if (tag === 'em' || tag === 'i') { buf += '*'; continue }
    if (tag === 'code') { buf += '`'; continue }
    if (tag === 'td' || tag === 'th') {
      if (!closing) { if (buf && !/\s$/.test(buf)) buf += '\t' }
      else buf += ' '
      continue
    }
    if (tag === 'pre') {
      if (!closing) { flush(true); pre++; lines.push({ text: prefix() + '```', gap: true }) }
      else { flush(true); pre = Math.max(0, pre - 1); lines.push({ text: prefix() + '```', gap: true }) }
      continue
    }
    if (tag === 'ul' || tag === 'ol') {
      if (!closing) { flush(true); lists.push({ ordered: tag === 'ol', n: 0 }) }
      else { flush(true); lists.pop(); openGap() }
      continue
    }
    if (tag === 'li') {
      if (!closing) {
        flush(true)
        const list = lists[lists.length - 1]
        if (list) list.n++
        stack.push({ tag })
      } else { flush(false); stack.pop() }
      continue
    }
    if (tag === 'blockquote') {
      if (!closing) { flush(true); quote++; stack.push({ tag }) }
      else {
        flush(true)
        quote = Math.max(0, quote - 1)
        stack.pop()
        if (lines.length && /^>+\s*$/.test(lines[lines.length - 1].text)) lines.pop()
        openGap()
      }
      continue
    }
    if (/^h[1-6]$/.test(tag)) {
      const level = Number(tag[1])
      if (!closing) { flush(true); stack.push({ tag, heading: level }) }
      else { flush(true); stack.pop() }
      continue
    }
    if (BLOCK_TAGS.has(tag)) {
      if (!closing) { flush(true); stack.push({ tag }) }
      else {
        const emitted = flush(true)
        stack.pop()
        if (!emitted && quote > 0 && tag === 'p') lines.push({ text: '>'.repeat(quote), gap: false })
      }
      continue
    }
    // 其余内联标签（span / mark / u / sub / sup …）：只保留文字
  }
  flush(true)

  let out = ''
  for (const line of lines) out += line.text + (line.gap ? '\n\n' : '\n')
  return out
    .replace(/`[ \t]*`/g, '')
    // 只收掉粗体标记「内侧」的空格（** 文本 ** → **文本**），不能动标记外侧的空格或换行：
    // 之前用 \s+ 会把换行也吞掉，标题里的粗体和下一段会被拼成同一行。
    .replace(/\*\*[ \t]*([^*\n]*?)[ \t]*\*\*/g, (m, t) => (t ? '**' + t + '**' : ''))
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}
