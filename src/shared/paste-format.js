/*
 * 粘贴文本 / 表格解析（纯函数，不依赖 DOM）。
 *
 * 这里的规则刻意保持克制：
 *  - 普通纯文字不解释 Markdown 语法，只识别 Markdown 管道表格和 Excel 制表符文本；
 *  - 文本块之间的空行分段，段内单换行保留为 hard_break（由编辑器端转换）；
 *  - 表格统一输出为 { rows, aligns, headerRows } 结构，由编辑器端转成 table 节点。
 */

export function normalizePasteText(raw) {
  let s = String(raw == null ? '' : raw)
  if (s.charCodeAt(0) === 0xfeff) s = s.slice(1)
  return s
    .replace(/\r\n?/g, '\n')
    .replace(/\u0000/g, '')
    .replace(/[\u0001-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/\u00a0/g, ' ')
}

function splitMdTableRow(line) {
  let s = String(line || '').trim()
  if (!s) return []
  if (s.startsWith('|')) s = s.slice(1)
  // 去掉末尾未转义的竖线
  if (s.endsWith('|')) {
    let bs = 0
    for (let i = s.length - 2; i >= 0 && s[i] === '\\'; i--) bs++
    if (bs % 2 === 0) s = s.slice(0, -1)
  }
  const cells = []
  let cur = ''
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if (ch === '\\' && i + 1 < s.length && s[i + 1] === '|') {
      cur += '|'
      i++
      continue
    }
    if (ch === '|') {
      cells.push(cur.trim())
      cur = ''
      continue
    }
    cur += ch
  }
  cells.push(cur.trim())
  return cells
}

function parseMdAlignRow(line) {
  if (!String(line || '').includes('-')) return null
  const cells = splitMdTableRow(line)
  if (!cells.length) return null
  const aligns = []
  for (const raw of cells) {
    const cell = String(raw || '').trim()
    if (!/^:?-{3,}:?$/.test(cell)) return null
    const left = cell.startsWith(':')
    const right = cell.endsWith(':')
    aligns.push(left && right ? 'center' : right ? 'right' : left ? 'left' : '')
  }
  return aligns
}

/** 解析 Excel 风格的制表符文本，支持引号内换行/制表符/双写引号。 */
export function parseTsvTable(text) {
  const s = normalizePasteText(text)
  const rows = []
  let row = []
  let cell = ''
  let inQuotes = false
  let atCellStart = true
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if (inQuotes) {
      if (ch === '"') {
        if (s[i + 1] === '"') { cell += '"'; i++ }
        else inQuotes = false
      } else cell += ch
      continue
    }
    if (ch === '"' && atCellStart) {
      inQuotes = true
      atCellStart = false
      continue
    }
    if (ch === '\t') {
      row.push(cell)
      cell = ''
      atCellStart = true
      continue
    }
    if (ch === '\n') {
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
      atCellStart = true
      continue
    }
    cell += ch
    atCellStart = false
  }
  if (cell !== '' || row.length || atCellStart === false) {
    row.push(cell)
    rows.push(row)
  }
  return rows
}

function tableLooksLikeTsv(text) {
  const s = normalizePasteText(text)
  if (!s.includes('\t')) return false
  const lines = s.split('\n').filter(l => l.trim() !== '')
  if (!lines.length) return false
  const withTab = lines.filter(l => l.includes('\t')).length
  if (!withTab) return false
  // 纯 Excel 区域复制：绝大多数行都含制表符；只有一行时也必须是整段唯一的非空行
  if (lines.length === 1) return true
  return withTab >= Math.max(1, Math.ceil(lines.length * 0.6))
}

function trimTextChunk(lines) {
  let a = 0
  let b = lines.length
  while (a < b && lines[a].trim() === '') a++
  while (b > a && lines[b - 1].trim() === '') b--
  return lines.slice(a, b).join('\n')
}

/** 把行数组整理成矩形：去尾部全空行、右侧全空列，补齐缺失单元格。 */
export function normalizePasteTableRows(inputRows) {
  let rows = (Array.isArray(inputRows) ? inputRows : [])
    .map(r => (Array.isArray(r) ? r.map(c => String(c == null ? '' : c)) : []))
    .filter(r => r.length > 0)
  while (rows.length > 1) {
    const last = rows[rows.length - 1]
    if (last.every(c => !String(c).trim())) rows.pop()
    else break
  }
  if (!rows.length) return { rows: [], aligns: [] }
  let width = Math.max(...rows.map(r => r.length), 1)
  for (const r of rows) while (r.length < width) r.push('')
  while (width > 1 && rows.every(r => !String(r[width - 1]).trim())) {
    width--
    for (const r of rows) r.length = width
  }
  rows = rows.map(r => r.slice(0, width))
  return { rows, aligns: Array(width).fill('') }
}

/**
 * 解析纯文本粘贴内容。
 * 返回 { blocks, hasTable }：
 *  - text 块：{ type:'text', text }
 *  - table 块：{ type:'table', format:'markdown'|'tsv', headerRows, aligns, rows }
 */
export function parsePastedPlainText(raw) {
  const text = normalizePasteText(raw)
  const lines = text.split('\n')
  const blocks = []
  let buf = []
  let inFence = false

  const flushText = () => {
    if (!buf.length) return
    const chunk = trimTextChunk(buf)
    buf = []
    if (chunk.trim() !== '' || chunk === '') {
      if (chunk.trim() !== '') blocks.push({ type: 'text', text: chunk })
    }
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (/^\s*```/.test(line)) {
      inFence = !inFence
      buf.push(line)
      continue
    }
    if (!inFence && line.includes('|') && i + 1 < lines.length) {
      const aligns = parseMdAlignRow(lines[i + 1])
      if (aligns) {
        flushText()
        const header = splitMdTableRow(line)
        const rows = [header]
        i += 2
        while (i < lines.length && lines[i].trim() !== '' && lines[i].includes('|')) {
          rows.push(splitMdTableRow(lines[i]))
          i++
        }
        i--
        const norm = normalizePasteTableRows(rows)
        const width = norm.rows.length ? Math.max(...norm.rows.map(r => r.length)) : 0
        const colAligns = Array.from({ length: width }, (_, ci) => aligns[ci] || '')
        blocks.push({ type: 'table', format: 'markdown', headerRows: 1, aligns: colAligns, rows: norm.rows })
        continue
      }
    }
    buf.push(line)
  }
  flushText()

  if (!blocks.some(b => b.type === 'table') && tableLooksLikeTsv(text)) {
    const parsed = parseTsvTable(text)
    const norm = normalizePasteTableRows(parsed)
    if (norm.rows.length && norm.rows.some(r => r.length >= 2)) {
      return {
        blocks: [{ type: 'table', format: 'tsv', headerRows: 0, aligns: norm.aligns, rows: norm.rows }],
        hasTable: true,
      }
    }
  }

  if (!blocks.length && text.trim() !== '') blocks.push({ type: 'text', text })
  return { blocks, hasTable: blocks.some(b => b.type === 'table') }
}