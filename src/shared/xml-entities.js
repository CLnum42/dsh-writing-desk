/* 轻量 XML / HTML 实体解码（DOCX 解析、导出回导与客户端共用）。
 * src/shared 是叶子层：不 import、不碰 Node / window，由构建脚本拼进同一闭包。 */

export function decodeXmlEntities(text) {
  return String(text == null ? '' : text)
    .replace(/&#x([0-9a-fA-F]+);/g, (m, h) => {
      const n = parseInt(h, 16)
      return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m
    })
    .replace(/&#(\d+);/g, (m, d) => {
      const n = parseInt(d, 10)
      return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m
    })
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
}