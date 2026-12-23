/** 拆分 pipe 表格行：`\|` 还原为字面竖线，`[[...]]` 标记内部的 `|` 不作列分隔（与 rich-text / docx 保持一致）。 */
export function splitPipeTableRow(line) {
  let s = String(line == null ? '' : line).trim()
  if (s.startsWith('|')) s = s.slice(1)
  if (s.endsWith('|')) s = s.slice(0, -1)
  const out = []
  let cur = ''
  let depth = 0
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if (ch === '\\' && s[i + 1] === '|') { cur += '|'; i++; continue }
    if (ch === '[' && s[i + 1] === '[') { depth++; cur += '[['; i++; continue }
    if (depth > 0 && ch === ']' && s[i + 1] === ']') { depth--; cur += ']]'; i++; continue }
    if (ch === '|' && depth === 0) { out.push(cur.trim()); cur = ''; continue }
    cur += ch
  }
  out.push(cur.trim())
  return out
}
