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
    .replace(/\*\*\*\*/g, '')
    .replace(/`\s*`/g, '')
    .replace(/\*\*\s+/g, '**')
    .replace(/\s+\*\*/g, '**')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}
