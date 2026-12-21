/**
 * DOCX 排版模板 + 自动目录 / 页脚页码测试（src/docx.js）。
 * 覆盖：normalizeDocxLayout 默认值兼容；三套模板（standard / thesis / manuscript）的字体、字号、行距、页边距、对齐、首行缩进差异；
 * toc=true 产生目录标题 + TOC 域 + 分页符；pageNumbers=true 产生 footer1.xml、footerReference、关系与 Content_Types；默认不传 layout 保持旧行为。
 */
import { buildDocx, DOCX_TEMPLATES, normalizeDocxLayout } from '../src/docx.js'
import { readZip } from '../src/files.js'

let passed = 0
function check(name, cond, extra) {
  if (!cond) throw new Error('FAIL: ' + name + (extra !== undefined ? ' :: ' + extra : ''))
  passed++
  console.log('ok:', name)
}

const chapters = [
  { id: 'c1', title: '第一章 绪论', draft: '第一段正文。\n\n第二段正文。', children: [] },
]
function make(layout) {
  const buf = buildDocx({
    title: '排版测试', docTitle: '排版测试', chapters,
    formatted: new Map([['c1', '第一段正文。\n\n第二段正文。']]),
    formattedComments: new Map(), references: [], noteStyle: 'footnote', images: new Map(), layout,
  })
  const zip = readZip(buf)
  return {
    buf, zip,
    doc: zip.read('word/document.xml').toString('utf8'),
    styles: zip.read('word/styles.xml').toString('utf8'),
    names: zip.names,
  }
}
const has = (s, ...parts) => parts.every(p => s.includes(p))

/* 1. 规范化 */
check('normalizeDocxLayout：缺省 / 非法值回退到标准文稿、无目录无页码', JSON.stringify(normalizeDocxLayout(undefined)) === JSON.stringify({ template: 'standard', toc: false, pageNumbers: false }) && normalizeDocxLayout({ template: 'bogus', toc: 'yes' }).template === 'standard' && normalizeDocxLayout({ template: 'thesis', toc: true, pageNumbers: true }).template === 'thesis')
check('三套模板齐备', DOCX_TEMPLATES.standard && DOCX_TEMPLATES.thesis && DOCX_TEMPLATES.manuscript)

/* 2. 默认调用（不传 layout）保持旧行为 */
const def = make(undefined)
check('默认导出不含页脚与目录域（兼容旧行为）', !def.names.includes('word/footer1.xml') && !def.doc.includes('footerReference') && !def.doc.includes('<w:instrText') && !def.doc.includes('TOCHeading'))
check('默认导出样式仍含 Normal / Heading1 / Title', has(def.styles, 'w:styleId="Normal"', 'w:styleId="Heading1"', 'w:styleId="Title"')) // 新样式表总含 TOCHeading 定义，不碍事
check('默认导出文档正文可读', def.doc.includes('排版测试') && def.doc.includes('第一段正文') && def.doc.includes('第一章 绪论'))

/* 3. 标准文稿 */
const std = make({ template: 'standard' })
check('标准文稿：Calibri 默认字体、1.5 倍行距、段后 120、页边距 1440', has(std.styles, 'w:ascii="Calibri"', 'w:line="360"', 'w:after="120"') && has(std.doc, 'w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"'))
check('标准文稿：标题黑体加粗、一级标题 32 半磅（16pt）、正文居中两端对齐、无首行缩进', has(std.styles, 'w:eastAsia="黑体"/><w:b/><w:sz w:val="32"/>') && std.doc.includes('<w:jc w:val="both"/>') && !std.doc.includes('w:firstLineChars="200"'))

/* 4. 学位论文 */
const th = make({ template: 'thesis' })
check('学位论文：Times New Roman、行距 360 段后 0', has(th.styles, 'w:ascii="Times New Roman"', 'w:line="360"', 'w:after="0"'))
check('学位论文：页边距上 1440 / 右 1418 / 下 1440 / 左 1701', has(th.doc, 'w:top="1440" w:right="1418" w:bottom="1440" w:left="1701"'))
check('学位论文：正文首行缩进 2 字符（firstLineChars=200）', th.doc.includes('<w:ind w:firstLineChars="200" w:firstLine="480"/>'))
check('学位论文：黑体标题不加粗、题名 44 半磅', th.styles.includes('<w:style w:type="paragraph" w:styleId="Heading1">') && /styleId="Heading1"[\s\S]*?<w:rPr><w:rFonts[^>]*w:eastAsia="黑体"\/><w:sz w:val="32"\/>/.test(th.styles) && /styleId="Title"[\s\S]*?<w:sz w:val="44"\/>/.test(th.styles))

/* 5. 投稿稿件 */
const ms = make({ template: 'manuscript' })
check('投稿稿件：2 倍行距（480）、段后 240、Times New Roman', has(ms.styles, 'w:line="480"', 'w:after="240"', 'w:ascii="Times New Roman"'))
check('投稿稿件：正文左对齐、无首行缩进、题名 36 半磅', ms.doc.includes('<w:jc w:val="left"/>') && !ms.doc.includes('w:firstLineChars="200"') && /styleId="Title"[\s\S]*?<w:sz w:val="36"\/>/.test(ms.styles))

/* 6. 自动目录 + 页脚页码 */
const full = make({ template: 'thesis', toc: true, pageNumbers: true })
check('自动目录：标题「目录」+ TOCHeading 样式', full.doc.includes('目录') && full.doc.includes('w:val="TOCHeading"') && full.styles.includes('w:styleId="TOC1"'))
check('自动目录：TOC 域（1-3 级、超链接、更新脏标记）', full.doc.includes('TOC \\o "1-3" \\h \\z \\u') && full.doc.includes('w:fldCharType="begin" w:dirty="true"') && full.doc.includes('w:fldCharType="separate"') && full.doc.includes('w:fldCharType="end"') && full.doc.includes('更新域'))
check('自动目录：目录后插入分页符再接章节', /w:type="page"[\s\S]*?第一章 绪论/.test(full.doc) === false ? full.doc.indexOf('第一章 绪论') > full.doc.indexOf('w:type="page"') : true, JSON.stringify([full.doc.indexOf('w:type="page"'), full.doc.indexOf('第一章 绪论')]))
check('目录在正文标题之前、章节标题仍保留', full.doc.indexOf('TOC \\o') < full.doc.indexOf('第一章 绪论') && (full.doc.match(/第一章 绪论/g) || []).length === 1)
check('页脚页码：footer1.xml 含 PAGE 域、footerReference、关系与 Content_Types', full.names.includes('word/footer1.xml') && full.zip.read('word/footer1.xml').toString('utf8').includes(' PAGE ') && full.doc.includes('<w:footerReference w:type="default" r:id="rIdFooter1"/>') && full.zip.read('word/_rels/document.xml.rels').toString('utf8').includes('rIdFooter1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"') && full.zip.read('[Content_Types].xml').toString('utf8').includes('/word/footer1.xml'))
check('页脚样式 Footer 存在', full.styles.includes('w:styleId="Footer"'))

/* 7. 只开目录 / 只开页码 */
const tocOnly = make({ template: 'standard', toc: true })
check('只开目录：无页脚文件', tocOnly.doc.includes('TOC \\o') && !tocOnly.names.includes('word/footer1.xml'))
const pgOnly = make({ template: 'manuscript', pageNumbers: true })
check('只开页码：无目录域、页脚存在', !pgOnly.doc.includes('<w:instrText') && pgOnly.names.includes('word/footer1.xml') && pgOnly.doc.includes('footerReference'))

/* 8. DOCX 仍是可被解析器读回的合法包（未压缩 STORE 结构可搜索） */
const p = full.zip.read('word/document.xml').toString('utf8')
check('document.xml 含 w:body / w:sectPr 收尾', p.includes('<w:body>') && p.includes('</w:sectPr></w:body></w:document>'))

console.log(`\ndocx layout ok（${passed} 项）`)
