/** DOCX 解析公共骨架：包内 document.xml 读取、修订清理、正文块与表格行 / 单元格遍历。
 * 只做 XML 结构切分，不解释文字语义：素材提取（files.js）与导出回导（export-docx-import.js）
 * 各自保留纯文本 / 行内 Markdown 的输出差异。 */

/** 从已打开的 DOCX ZIP 取正文 XML；缺失时抛统一错误。 */
export function docxDocumentXml(zip) {
  const xmlBuf = zip.read('word/document.xml')
  if (!xmlBuf) throw new Error('DOCX 缺少 word/document.xml')
  return xmlBuf.toString('utf8')
}

/** 取 <w:body> 内容并清理修订：总是丢弃 <w:del>；stripInsertedTags=true 时再去掉表示接受的 <w:ins> 标签。 */
export function docxBodyXml(xml, { stripInsertedTags = false } = {}) {
  const text = String(xml || '')
  const bodyMatch = /<w:body\b[^>]*>([\s\S]*)<\/w:body>/.exec(text)
  let body = bodyMatch ? bodyMatch[1] : text
  body = body.replace(/<w:del\b[^>]*>[\s\S]*?<\/w:del>/g, '')
  if (stripInsertedTags) body = body.replace(/<w:ins\b[^>]*>|<\/w:ins>/g, '')
  return body
}

/** 按文档顺序取正文顶层块（<w:tbl> 或 <w:p>），保留原始 XML 片段。 */
export function docxBodyTokens(body) {
  const tokens = []
  const tokenRe = /<w:tbl\b[^>]*>[\s\S]*?<\/w:tbl>|<w:p\b[^>]*>[\s\S]*?<\/w:p>/g
  let m
  while ((m = tokenRe.exec(String(body || '')))) tokens.push(m[0])
  return tokens
}

/** 表格 → 行 → 单元格内部 XML（不含 <w:tc> 外壳）。 */
export function docxTableRows(tblXml) {
  const rows = []
  const trRe = /<w:tr\b[^>]*>([\s\S]*?)<\/w:tr>/g
  let tr
  while ((tr = trRe.exec(String(tblXml || '')))) {
    const cells = []
    const tcRe = /<w:tc\b[^>]*>([\s\S]*?)<\/w:tc>/g
    let tc
    while ((tc = tcRe.exec(tr[1]))) cells.push(tc[1])
    rows.push(cells)
  }
  return rows
}

/** 容器 XML（单元格等）内的 <w:p> 段落 XML 列表。 */
export function docxParagraphs(xml) {
  return String(xml || '').match(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/g) || []
}
