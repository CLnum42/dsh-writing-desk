/* 富文本选区 → Markdown 原文区间（服务端 AI 写作按 Markdown 保存，需要精确命中且保留行内标记）。
 * 思路：从 Markdown 源码抽出「可见字符 → 源码区间」映射（结构节点如 [[cite:]] / 图片 / 批注标记不产出可见字符，
 * 与 ProseMirror textBetween 跳过原子节点一致），再用选区前后的纯文本字符数定位。只有整篇压缩后逐字一致时才采用，
 * 避免源文本与编辑器文档不同步时误映射。 */

const isWs = ch => /\s/.test(ch)

function pushVisible(out, ch, start, end) {
  if (ch && !isWs(ch)) out.push({ ch, start, end })
}

function findCloseMarker(text, marker, from) {
  let i = from
  while (i < text.length) {
    if (text[i] === '\\') { i += 2; continue }
    if (text.startsWith(marker, i)) {
      if (marker === '*') {
        const prev = i > 0 ? text[i - 1] : ''
        const next = text[i + marker.length] || ''
        if (prev === '*' || next === '*') { i++; continue }
      }
      return i
    }
    i++
  }
  return -1
}

function parseInline(text, base) {
  const out = []
  let i = 0
  const appendWrapped = (entries, openStart, closeEnd) => {
    if (!entries.length) return
    entries[0].start = Math.min(entries[0].start, openStart)
    entries[entries.length - 1].end = Math.max(entries[entries.length - 1].end, closeEnd)
    out.push(...entries)
  }
  while (i < text.length) {
    const ch = text[i]
    if (ch === '\\' && i + 1 < text.length) {
      pushVisible(out, text[i + 1], base + i + 1, base + i + 2)
      i += 2
      continue
    }
    if (ch === '[' && text[i + 1] === '[') {
      const end = text.indexOf(']]', i + 2)
      if (end >= 0) { i = end + 2; continue }
    }
    if (ch === '[' && text[i + 1] === '^') {
      const end = text.indexOf(']', i + 2)
      if (end >= 0) { i = end + 1; continue }
    }
    if (ch === '$') {
      const end = findCloseMarker(text, '$', i + 1)
      if (end >= 0) { i = end + 1; continue }
    }
    if (ch === '`') {
      let n = 0
      while (text[i + n] === '`') n++
      const marker = '`'.repeat(n)
      const close = findCloseMarker(text, marker, i + n)
      if (close >= 0) {
        const inner = text.slice(i + n, close)
        const sub = []
        for (let k = 0; k < inner.length; k++) pushVisible(sub, inner[k], base + i + n + k, base + i + n + k + 1)
        appendWrapped(sub, base + i, base + close + n)
        i = close + n
        continue
      }
    }
    if (ch === '*' && text.startsWith('***', i)) {
      const close = findCloseMarker(text, '***', i + 3)
      if (close >= 0) {
        appendWrapped(parseInline(text.slice(i + 3, close), base + i + 3), base + i, base + close + 3)
        i = close + 3
        continue
      }
    }
    if (ch === '*' && text[i + 1] === '*') {
      const close = findCloseMarker(text, '**', i + 2)
      if (close >= 0) {
        appendWrapped(parseInline(text.slice(i + 2, close), base + i + 2), base + i, base + close + 2)
        i = close + 2
        continue
      }
    }
    if (ch === '*') {
      const close = findCloseMarker(text, '*', i + 1)
      if (close >= 0) {
        appendWrapped(parseInline(text.slice(i + 1, close), base + i + 1), base + i, base + close + 1)
        i = close + 1
        continue
      }
    }
    if (ch === '[') {
      const closeLabel = text.indexOf('](', i + 1)
      if (closeLabel >= 0) {
        const closeUrl = text.indexOf(')', closeLabel + 2)
        if (closeUrl >= 0) {
          appendWrapped(parseInline(text.slice(i + 1, closeLabel), base + i + 1), base + i, base + closeUrl + 1)
          i = closeUrl + 1
          continue
        }
      }
    }
    pushVisible(out, ch, base + i, base + i + 1)
    i++
  }
  return out
}

/** 把 Markdown 粗解析成可见字符表（只收非空白字符；每个字符的 start/end 含其所属强调 / 行内代码 / 链接标记）。 */
function richMarkdownVisibleEntries(markdown) {
  const md = String(markdown == null ? '' : markdown).replace(/\r\n?/g, '\n')
  const out = []
  let fence = false
  let i = 0
  while (i <= md.length) {
    let end = md.indexOf('\n', i)
    if (end < 0) end = md.length
    const line = md.slice(i, end)
    if (/^\s*```/.test(line)) { fence = !fence; i = end + 1; continue }
    if (fence) {
      for (let k = 0; k < line.length; k++) pushVisible(out, line[k], i + k, i + k + 1)
      i = end + 1
      continue
    }
    if (!line.trim()) { i = end + 1; continue }
    if (/^\s*\[\[(?:figure|tablecap|tablenote):/.test(line)) { i = end + 1; continue }
    if (/^\s*\$\$/.test(line)) { i = end + 1; continue }
    if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) { i = end + 1; continue }
    if (/^\s*\|?\s*:?-{3,}/.test(line) && line.includes('|')) { i = end + 1; continue }
    const leading = line.length - line.trimStart().length
    let pos = leading
    let rest = line.slice(leading)
    if (rest.startsWith('|') && rest.endsWith('|')) {
      // 表格行：按未转义的 | 切单元格，管道符与单元格边界不产出可见字符。
      const rowEnd = line.length - 1
      let cellStart = pos + 1
      for (let k = pos + 1; k < rowEnd; k++) {
        if (line[k] === '\\') { k++; continue }
        if (line[k] === '|') {
          out.push(...parseInline(line.slice(cellStart, k), i + cellStart))
          cellStart = k + 1
        }
      }
      if (cellStart < rowEnd) out.push(...parseInline(line.slice(cellStart, rowEnd), i + cellStart))
      i = end + 1
      continue
    }
    while (true) {
      const m = rest.match(/^(?:>\s?|#{1,6}\s+|[-+*]\s+|\d+\.\s+)/)
      if (!m) break
      pos += m[0].length
      rest = rest.slice(m[0].length)
    }
    out.push(...parseInline(rest, i + pos))
    i = end + 1
  }
  return out
}

const compact = s => String(s == null ? '' : s).replace(/\s+/g, '')

/**
 * 在 Markdown 源码中定位 ProseMirror 选区对应的原文区间。
 * beforePlain / selectedPlain / fullPlain 来自 doc.textBetween(0|from, from|to|size, '\n')；
 * 若传入 fullPlain，会先核对整篇可见字符是否与 Markdown 一致，不一致返回 null（交给调用方回退）。
 */
export function locateRichSelectionInMarkdown(markdown, beforePlain, selectedPlain, fullPlain) {
  const before = compact(beforePlain)
  const selected = compact(selectedPlain)
  if (!selected) return null
  const entries = richMarkdownVisibleEntries(markdown)
  const visible = entries.map(e => e.ch).join('')
  if (fullPlain !== undefined && fullPlain !== null && visible !== compact(fullPlain)) return null
  if (selected !== visible.slice(before.length, before.length + selected.length)) return null
  const first = entries[before.length]
  const last = entries[before.length + selected.length - 1]
  if (!first || !last) return null
  const start = first.start
  const end = last.end
  if (!(end > start)) return null
  return { start, end, quote: String(markdown).slice(start, end) }
}
