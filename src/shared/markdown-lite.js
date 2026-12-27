// 轻 Markdown → HTML：笔记阅读区（mode: 'note'）与 AI 助手回答（mode: 'chat'）共用。
// 纯函数：输入先整体转义再套规则（不信任任何原始 HTML），输出只含固定白名单标签。
//   - note：保持既有 markdownLiteToHtml 的输出（h1–h6、p、br、ul/ol/li、blockquote、pre/code、hr、strong/em/a/code）。
//   - chat：标题统一降为 h3/h4（气泡内不抢层级）、支持 GFM 表格 / 任务清单 / 删除线；
//           [R#] / [M#] 引用标记输出占位 <span data-cite="R1"></span>，由调用方按来源表替换成可点 chip。
//   - streaming：未闭合的 ``` 围栏按已开始的 <pre> 渲染；未闭合的表格分隔行先按段落显示。

export function escapeMdHtml(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/** 行内规则（输入已转义）：先摘出行内代码 → 链接 → 粗体 → 删除线（chat）→ 斜体 → 引用占位（chat）。 */
export function mdLiteInline(escaped, chat) {
  const codes = []
  const links = []
  const emphasis = str => {
    let s = String(str)
    s = s.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
    s = s.replace(/__([^_\n]+)__/g, '<strong>$1</strong>')
    if (chat) s = s.replace(/~~([^~\n]+)~~/g, '<del>$1</del>')
    s = s.replace(/(^|[^*\w])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>')
    if (chat) s = s.replace(/\[([RM])(\d{1,2})\]/g, (m, k, n) => `<span data-cite="${k}${n}"></span>`)
    return s
  }
  let s = String(escaped == null ? '' : escaped).replace(/`([^`\n]+)`/g, (m, c) => {
    codes.push(c)
    return `\u0000M${codes.length - 1}\u0000`
  })
  s = s.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, (m, t, u) => {
    links.push(`<a href="${u}" target="_blank" rel="noopener noreferrer">${emphasis(t)}</a>`)
    return `\u0000L${links.length - 1}\u0000`
  })
  s = emphasis(s)
  s = s.replace(/\u0000L(\d+)\u0000/g, (m, i) => links[Number(i)])
  s = s.replace(/\u0000M(\d+)\u0000/g, (m, i) => `<code>${codes[Number(i)]}</code>`)
  return s
}

/** 我们自己产出的空元素（不占深度）：分隔线与换行。 */
const MD_VOID_TAGS = new Set(['br', 'hr'])

/**
 * 把 renderChatMarkdown() 的输出按「顶层块」切开（每块正好对应一个顶层元素）。
 * 流式绘制靠它做增量：已经画完的块原样留着，只重画最后那几块还在长的。
 * 只适用于本文件自己产出的白名单标签（不处理注释 / CDATA / 裸文本标签）。
 */
export function splitMdTopBlocks(html) {
  const src = String(html == null ? '' : html)
  const out = []
  const re = /<(\/?)([a-zA-Z][\w-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>/g
  let depth = 0
  let start = 0
  let m
  while ((m = re.exec(src))) {
    const closing = m[1] === '/'
    const tag = m[2].toLowerCase()
    const voidTag = MD_VOID_TAGS.has(tag) || /\/\s*$/.test(m[3] || '')
    if (closing) {
      if (depth > 0) depth--
      if (depth === 0) { out.push(src.slice(start, re.lastIndex)); start = re.lastIndex }
      continue
    }
    if (voidTag) {
      if (depth === 0) {
        if (m.index > start) out.push(src.slice(start, m.index))
        out.push(m[0])
        start = re.lastIndex
      }
      continue
    }
    if (depth === 0) {
      if (m.index > start) out.push(src.slice(start, m.index))
      start = m.index
    }
    depth++
  }
  if (start < src.length) out.push(src.slice(start))
  return out.filter(Boolean)
}

const MD_TABLE_SEP_RE = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/
const MD_HR_RE = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/
const MD_LIST_RE = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/

function splitTableRow(line) {
  let s = String(line).trim()
  if (s.startsWith('|')) s = s.slice(1)
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1)
  return s.split('|').map(c => c.trim())
}

function mdAlignOf(sepCell) {
  const c = String(sepCell || '')
  const l = c.startsWith(':')
  const r = c.endsWith(':')
  return l && r ? 'center' : r ? 'right' : l ? 'left' : ''
}

/** 列表块（已按缩进归并到 1–2 级）→ ul/ol 嵌套 HTML。 */
function renderMdList(entries, chat) {
  const html = []
  let i = 0
  while (i < entries.length) {
    const topOrdered = entries[i].ordered
    html.push(topOrdered ? '<ol>' : '<ul>')
    while (i < entries.length && entries[i].depth === 1 && entries[i].ordered === topOrdered) {
      const e = entries[i]
      i++
      const kids = []
      while (i < entries.length && entries[i].depth === 2) { kids.push(entries[i]); i++ }
      let li = '<li>' + e.html
      if (kids.length) {
        const kt = kids[0].ordered ? 'ol' : 'ul'
        li += `<${kt}>` + kids.map(k => '<li>' + k.html + '</li>').join('') + `</${kt}>`
      }
      li += '</li>'
      html.push(li)
    }
    html.push(topOrdered ? '</ol>' : '</ul>')
  }
  return html.join('')
}

/**
 * 轻 Markdown → HTML 字符串。
 * opts: { mode: 'note' | 'chat', streaming?: boolean }
 */
export function renderChatMarkdown(src, opts) {
  const o = opts || {}
  const chat = o.mode === 'chat'
  const streaming = o.streaming === true
  const lines = String(src == null ? '' : src).replace(/\r\n?/g, '\n').split('\n')
  const out = []
  let para = []
  let quote = []
  let listEntries = null   // { base, depth, ordered, html }[]
  let table = null          // { header:[], align:[], rows:[[...]] }
  let code = null           // { lang, lines:[] }

  const inline = raw => mdLiteInline(escapeMdHtml(raw), chat)

  const flushPara = () => {
    if (para.length) { out.push('<p>' + para.map(inline).join('<br>') + '</p>'); para = [] }
  }
  const flushQuote = () => {
    if (quote.length) { out.push('<blockquote>' + quote.map(inline).join('<br>') + '</blockquote>'); quote = [] }
  }
  const flushList = () => {
    if (listEntries && listEntries.length) out.push(renderMdList(listEntries, chat))
    listEntries = null
  }
  const flushTable = () => {
    if (!table) return
    const th = table.header.map((c, i) => `<th${table.align[i] ? ` style="text-align:${table.align[i]}"` : ''}>${inline(c)}</th>`).join('')
    const body = table.rows.length
      ? '<tbody>' + table.rows.map(r => '<tr>' + r.map((c, i) => `<td${table.align[i] ? ` style="text-align:${table.align[i]}"` : ''}>${inline(c)}</td>`).join('') + '</tr>').join('') + '</tbody>'
      : ''
    out.push(`<div class="wd-md-tablewrap"><table class="wd-md-table"><thead><tr>${th}</tr></thead>${body}</table></div>`)
    table = null
  }
  const flushAll = () => { flushPara(); flushQuote(); flushList(); flushTable() }

  const pushListItem = (m) => {
    const indent = m[1].replace(/\t/g, '  ').length
    const ordered = /^\d/.test(m[2])
    let text = m[3]
    let prefix = ''
    if (chat) {
      const tm = /^\[([ xX])\]\s+(.*)$/.exec(text)
      if (tm) {
        prefix = (tm[1].toLowerCase() === 'x' ? '☑ ' : '☐ ')
        text = tm[2]
      }
    }
    if (!listEntries) listEntries = []
    if (!listEntries.length) listEntries.base = indent
    const base = listEntries.base
    const depth = indent >= base + 2 ? 2 : 1
    listEntries.push({ depth, ordered, html: inline(text) + '' , prefix })
    listEntries[listEntries.length - 1].html = escapeMdHtml(prefix) + listEntries[listEntries.length - 1].html
  }

  const isTableStart = idx => {
    if (!chat) return false
    const head = lines[idx]
    const sep = lines[idx + 1]
    if (!head || !sep) return false
    if (!head.includes('|')) return false
    if (!MD_TABLE_SEP_RE.test(sep)) return false
    return splitTableRow(head).length >= 1 && splitTableRow(sep).length === splitTableRow(head).length
  }

  for (let idx = 0; idx < lines.length; idx++) {
    const rawLine = lines[idx]
    const line = rawLine.replace(/\s+$/, '')

    if (code !== null) {
      if (/^\s*```/.test(line)) {
        out.push(`<pre class="wd-md-pre"${code.lang ? ` data-lang="${escapeMdHtml(code.lang)}"` : ''}><code>${escapeMdHtml(code.lines.join('\n'))}</code></pre>`)
        code = null
      } else code.lines.push(rawLine)
      continue
    }
    if (/^\s*```/.test(line)) {
      flushAll()
      const m = /^\s*```\s*([^\s`]*)\s*$/.exec(line)
      code = { lang: m && m[1] ? m[1] : '', lines: [] }
      continue
    }
    if (table) {
      if (line.trim() && line.includes('|')) {
        table.rows.push(splitTableRow(line))
        continue
      }
      flushTable()
      // 不 continue：这一行可能开启新块
    }
    if (!line.trim()) { flushAll(); continue }
    let m
    if (isTableStart(idx)) {
      flushAll()
      const header = splitTableRow(line)
      const align = splitTableRow(lines[idx + 1]).map(mdAlignOf)
      table = { header, align, rows: [] }
      idx++
      continue
    }
    if ((m = /^(#{1,6})\s+(.*)$/.exec(line))) {
      flushAll()
      const rawLevel = m[1].length
      const level = chat ? (rawLevel <= 2 ? 3 : 4) : Math.min(6, rawLevel)
      out.push(`<h${level}>` + inline(m[2].replace(/\s+#+\s*$/, '')) + `</h${level}>`)
      continue
    }
    if (MD_HR_RE.test(line)) { flushAll(); out.push('<hr>'); continue }
    if ((m = /^\s*>\s?(.*)$/.exec(line))) {
      flushPara(); flushList(); flushTable()
      quote.push(m[1])
      continue
    }
    if ((m = MD_LIST_RE.exec(line))) {
      flushPara(); flushQuote(); flushTable()
      pushListItem(m)
      continue
    }
    // 列表项的续行（缩进的普通文字）：并入上一项
    if (listEntries && listEntries.length && /^\s+\S/.test(rawLine)) {
      const last = listEntries[listEntries.length - 1]
      last.html += ' ' + inline(line.trim())
      continue
    }
    flushList(); flushQuote(); flushTable()
    para.push(line.trim())
  }
  if (code !== null) {
    // 未闭合围栏：流式时按已开始的代码块输出；否则也容错成代码块（与旧笔记渲染一致）
    out.push(`<pre class="wd-md-pre"${code.lang ? ` data-lang="${escapeMdHtml(code.lang)}"` : ''}><code>${escapeMdHtml(code.lines.join('\n'))}</code></pre>`)
    code = null
  }
  flushAll()
  return out.join('')
}