// 富文本转换层回归测试（纯 Node，不依赖浏览器）
import {
  emptyRichDoc, normalizeRichDoc, richDocIsEmpty, richDocToMarkdown, richDocToPlainText,
  richDocWordCount, richDocFingerprint, richDocToDisplayHtml, markdownToRichDoc, richDocTableFills,
  richSplitTableRow, richNormalizeHexFill,
  htmlToRichDoc, legacyContentToRichDoc, richSafeHref, richCitationKeysOfDoc, planRichCommentSync,
} from '../src/shared/rich-text.js'
import { resolveAllCommentCitations, commentDocOf, commentDocIsEmpty, commentCitationKeysOf, normalizeCommentDoc, formatCitationPreview, formatCitationLocator, formatCitationMarkersInText, citationMarkerParts, buildCitationRaw } from '../src/shared/citations-format.js'
import { normalizePasteText, parsePastedPlainText, parseTsvTable, normalizePasteTableRows } from '../src/shared/paste-format.js'
import { smartQuoteChar } from '../src/shared/smart-quotes.js'
import { splitPipeTableRow } from '../src/shared/table-row.js'

let fails = 0
let total = 0
function check(name, cond, detail) {
  total++
  if (cond) { console.log('ok   ' + name); return }
  fails++
  console.error('FAIL ' + name + (detail !== undefined ? '\n     got: ' + JSON.stringify(detail) : ''))
}

const md = [
  '# 论文笔记',
  '',
  '一段包含 **粗体**、*斜体*、`行内代码` 与 [链接](https://example.com/a) 的文字。',
  '第二行换行。',
  '',
  '- 要点一',
  '- 要点二',
  '',
  '1. 第一步',
  '2. 第二步',
  '',
  '> 引用一段原文',
  '',
  '| 术语 | 译法 |',
  '| --- | --- |',
  '| voice | 声音 |',
  '',
  '```',
  'plain <code>',
  '```',
].join('\n')

const doc = markdownToRichDoc(md)
const types = doc.content.map(b => b.type)
check('Markdown 解析出标题/段落/列表/引用/表格/代码块', ['heading', 'paragraph', 'bullet_list', 'ordered_list', 'blockquote', 'table', 'code_block'].every(t => types.includes(t)), types)
check('行内粗体/斜体/代码/链接解析为 marks', JSON.stringify(doc).includes('"strong"') && JSON.stringify(doc).includes('"em"') && JSON.stringify(doc).includes('"code"') && JSON.stringify(doc).includes('"link"'))
const back = richDocToMarkdown(doc)
check('Markdown → doc → Markdown 保留标题与列表', back.startsWith('# 论文笔记') && back.includes('- 要点一') && back.includes('1. 第一步') && back.includes('> 引用一段原文'))
check('表格往返保留单元格内容', back.includes('| 术语 | 译法 |') && back.includes('| voice | 声音 |'), back.slice(-300))
check('纯文本派生包含正文与列表', richDocToPlainText(doc).includes('粗体') && richDocToPlainText(doc).includes('要点一'))
check('字数统计不把 Markdown 标记计入', richDocWordCount(doc) > 10 && richDocWordCount(doc) < 200, richDocWordCount(doc))

const fp1 = richDocFingerprint(doc)
const fp2 = richDocFingerprint(normalizeRichDoc(JSON.parse(JSON.stringify(doc))))
check('指纹对等价文档稳定', fp1 === fp2, [fp1, fp2])
check('空文档识别', richDocIsEmpty(emptyRichDoc()) && richDocIsEmpty({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '   ' }] }] }))
check('非空文档识别', !richDocIsEmpty(doc))

// HTML 迁移（Zotero 旧笔记）
const html = '<h3>小标题</h3><p>这是<strong>重点</strong>和<a href="https://zotero.org">链接</a><br>第二行</p><ul><li>条目一</li><li>条目二</li></ul><table><tr><th>列</th><th>值</th></tr><tr><td>a</td><td>b</td></tr></table>'
const hdoc = htmlToRichDoc(html)
check('HTML 迁移保留标题与列表', hdoc.content[0].type === 'heading' && hdoc.content[0].attrs.level === 3 && hdoc.content.some(b => b.type === 'bullet_list'), JSON.stringify(hdoc).slice(0, 300))
check('HTML 迁移保留粗体/换行/表格', richDocToDisplayHtml(hdoc).includes('<strong>重点</strong>') && richDocToDisplayHtml(hdoc).includes('<br>') && richDocToDisplayHtml(hdoc).includes('<table>'))
check('legacyContentToRichDoc 自动区分 HTML / Markdown', legacyContentToRichDoc(html).content[0].type === 'heading' && legacyContentToRichDoc(md).content[0].type === 'heading')
// 回归：连续空段落（</p><p> </p>）曾让闭合标签搜索回到文档开头，导致 lastIndex 倒退并死循环卡死界面
const zoteroHtml = '<div><h1>标题</h1><p>第一段</p>\n<p> </p>\n<hr><h3>列表</h3><ol><li><p><strong>一</strong></p><ul><li>子项</li></ul></li><li>二</li></ol><table><tr><th><p>列</p></th></tr><tr><td><p>值</p></td></tr></table><p>最后一段</p></div>'
const zdoc = htmlToRichDoc(zoteroHtml)
check('连续空段落 HTML 正常解析且不丢后文', richDocToPlainText(zdoc).includes('最后一段') && zdoc.content.some(b => b.type === 'ordered_list') && zdoc.content.some(b => b.type === 'table') && zdoc.content.some(b => b.type === 'horizontal_rule'), JSON.stringify(zdoc).slice(0, 500))
const nestedDivDoc = htmlToRichDoc('<div><div><p>内层</p></div><p>外层</p></div>')
check('同类嵌套标签按深度匹配', richDocToPlainText(nestedDivDoc).includes('内层') && richDocToPlainText(nestedDivDoc).includes('外层'))

// 安全与异常输入
const xss = normalizeRichDoc({ type: 'doc', content: [
  { type: 'paragraph', content: [{ type: 'text', text: '危险链接', marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }] }] },
  { type: 'unknown', content: [{ type: 'text', text: '未知节点文字' }] },
  { type: 'heading', attrs: { level: 99 }, content: [{ type: 'text', text: '过深标题' }] },
] })
const xhtml = richDocToDisplayHtml(xss)
check('javascript: 链接被丢弃', !xhtml.includes('javascript:') && !JSON.stringify(xss).includes('javascript:'))
check('未知节点文字保留', richDocToPlainText(xss).includes('未知节点文字'))
check('标题层级收敛到 1–4', xss.content.find(b => b.type === 'heading').attrs.level === 4)
check('richSafeHref 仅允许 http/https/mailto', richSafeHref('https://a.com') !== '' && richSafeHref('mailto:a@b.com') !== '' && richSafeHref('data:text/html,x') === '' && richSafeHref('javascript:1') === '')

check('富文本 HTML 输出不含原始 script', richDocToDisplayHtml(markdownToRichDoc('<script>alert(1)</script>')).includes('&lt;script&gt;'))
const cycle = { type: 'doc', content: [] }
cycle.content.push(cycle)
let survived = true
try { normalizeRichDoc(cycle) } catch { survived = false }
check('循环结构不抛异常（深度保护）', survived)


// P2：章节注释锚点与文献引用作为语义节点往返
{
  const chMd = '论证前文[^1]并引用[[cite:KEY1]]。\n\n## 小节\n\n- 条目[^2]'
  const chDoc = markdownToRichDoc(chMd)
  const json = JSON.stringify(chDoc)
  check('章节 [^n] 解析为 comment_ref 节点', json.includes('"comment_ref"') && json.includes('"marker":1'))
  check('章节 [[cite:key]] 解析为 citation 节点', json.includes('"citation"') && json.includes('"key":"KEY1"'))
  check('章节语义节点 Markdown 往返保真', richDocToMarkdown(chDoc) === chMd, richDocToMarkdown(chDoc))
  check('注释/引用锚点不计入正文字数', richDocWordCount(chDoc) === 11, richDocWordCount(chDoc))
  check('注释/引用不进入纯文本', !richDocToPlainText(chDoc).includes('KEY1') && !richDocToPlainText(chDoc).includes('[^'))
  check('富文本展示 HTML 输出注释与引用标记', richDocToDisplayHtml(chDoc).includes('data-comment-marker="1"') && richDocToDisplayHtml(chDoc).includes('data-cite-key="KEY1"'))
  check('只有锚点的文档不算空', !richDocIsEmpty({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'citation', attrs: { key: 'K' } }] }] }))
}


// P4：章节互指与图题的语义节点往返
{
  const acMd = '见[[xref:c2|第 2 节]]，如下图所示。\n\n[[figure:fig_a||研究框架]]'
  const acDoc = markdownToRichDoc(acMd)
  check('互指解析为 xref 节点并保真往返', JSON.stringify(acDoc).includes('"type":"xref"') && JSON.stringify(acDoc).includes('"targetId":"c2"') && richDocToMarkdown(acDoc) === acMd, richDocToMarkdown(acDoc))
  check('图题解析为 figure 块并保真往返', JSON.stringify(acDoc).includes('"type":"figure"') && JSON.stringify(acDoc).includes('"caption":"研究框架"'))
  check('互指与图题展示 HTML 安全输出', richDocToDisplayHtml(acDoc).includes('data-xref-target="c2"') && richDocToDisplayHtml(acDoc).includes('data-figure-id="fig_a"'))
}


// P5：公式节点与带图片的图题
{
  const mathMd = '质能方程 $E=mc^2$ 很简洁。\n\n$$a^2+b^2=c^2$$\n\n[[figure:fig_pic||研究框架|f_123]]'
  const mathDoc = markdownToRichDoc(mathMd)
  const j = JSON.stringify(mathDoc)
  check('行内公式解析为 math_inline 并保真往返', j.includes('"type":"math_inline"') && richDocToMarkdown(mathDoc) === mathMd, richDocToMarkdown(mathDoc))
  check('公式块解析为 math_block', j.includes('"type":"math_block"') && j.includes('a^2+b^2=c^2'))
  check('带图片的图题保留 fileId', mathDoc.content.some(n => n.type === 'figure' && n.attrs.fileId === 'f_123' && n.attrs.caption === '研究框架'))
  check('公式纯文本与展示 HTML', richDocToPlainText(mathDoc).includes('E=mc^2') && richDocToDisplayHtml(mathDoc).includes('data-math-tex="E=mc^2"'))
  check('普通美元价格不被误解析为公式', !JSON.stringify(markdownToRichDoc('价格是 $5，不是公式。')).includes('math_inline'))
}


// P6：表题
{
  const capMd = '[[tablecap:tbl_a|样本基本信息]]\n\n| 变量 | 取值 |\n| --- | --- |\n| X | 1 |'
  const capDoc = markdownToRichDoc(capMd)
  check('表题解析为 table_caption 并保真往返', JSON.stringify(capDoc).includes('"type":"table_caption"') && richDocToMarkdown(capDoc) === capMd, richDocToMarkdown(capDoc))
  check('表题展示 HTML 输出编号容器', richDocToDisplayHtml(capDoc).includes('data-tablecap-id="tbl_a"') && richDocToDisplayHtml(capDoc).includes('wd-tbl-num'))
  // 自动题注绑定：未经 tablecap 的 Markdown / HTML / 嵌套表格也要补上表题槽位；已有题注不能重复
  const autoTableDoc = normalizeRichDoc({ type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: '前文' }] },
    { type: 'table', content: [{ type: 'table_row', content: [{ type: 'table_cell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'A' }] }] }] }] },
    { type: 'table', content: [{ type: 'table_row', content: [{ type: 'table_cell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'B' }] }] }] }] },
  ] })
  const autoTableCap = autoTableDoc.content.filter(n => n.type === 'table_caption')
  check('无显式表题的两张表格自动绑定独立表题槽位', autoTableCap.length === 2 && autoTableDoc.content[1].type === 'table_caption' && autoTableDoc.content[3].type === 'table_caption' && autoTableDoc.content[4].type === 'table' && autoTableCap.every(n => n.attrs.id.startsWith('tbl_auto_') && n.attrs.caption === ''), autoTableDoc.content.map(n => n.type + ':' + (n.attrs && n.attrs.id || '')))
  const autoCapMd = markdownToRichDoc('| 术语 | 译法 |\n| --- | --- |\n| voice | 声音 |')
  const autoCapMd2 = normalizeRichDoc(autoCapMd)
  check('Markdown 表格自动绑定表题且规范化幂等', autoCapMd.content[0].type === 'table_caption' && autoCapMd.content[1].type === 'table' && richDocFingerprint(autoCapMd) === richDocFingerprint(autoCapMd2), autoCapMd.content.map(n => n.type))
  const htmlCapTypes = hdoc.content.map(n => n.type)
  check('HTML 迁移的表格同样自动绑定表题', htmlCapTypes[htmlCapTypes.indexOf('table') - 1] === 'table_caption', htmlCapTypes)
  const explicitCapDoc = normalizeRichDoc({ type: 'doc', content: [
    { type: 'table_caption', attrs: { id: 'tbl_keep', caption: '保留的表题' } },
    { type: 'table', content: [{ type: 'table_row', content: [{ type: 'table_cell', content: [{ type: 'paragraph' }] }] }] },
  ] })
  check('已有表题不被重复添加也不覆盖内容', explicitCapDoc.content.filter(n => n.type === 'table_caption').length === 1 && explicitCapDoc.content[0].attrs.id === 'tbl_keep' && explicitCapDoc.content[0].attrs.caption === '保留的表题')
  const nestedTableDoc = normalizeRichDoc({ type: 'doc', content: [
    { type: 'blockquote', content: [{ type: 'table', content: [{ type: 'table_row', content: [{ type: 'table_cell', content: [{ type: 'paragraph' }] }] }] }] },
    { type: 'bullet_list', content: [{ type: 'list_item', content: [{ type: 'table', content: [{ type: 'table_row', content: [{ type: 'table_cell', content: [{ type: 'paragraph' }] }] }] }] }] },
  ] })
  check('引用块与列表内的表格也自动绑定表题', nestedTableDoc.content[0].content[0].type === 'table_caption' && nestedTableDoc.content[0].content[1].type === 'table' && nestedTableDoc.content[1].content[0].content[0].type === 'table_caption' && nestedTableDoc.content[1].content[0].content[1].type === 'table' && richDocFingerprint(nestedTableDoc) === richDocFingerprint(normalizeRichDoc(nestedTableDoc)), JSON.stringify(nestedTableDoc).slice(0, 400))
  const bareFigure = normalizeRichDoc({ type: 'doc', content: [{ type: 'figure', attrs: { id: 'fig_only', fileId: 'f_1' } }] })
  const bareFigureHtml = richDocToDisplayHtml(bareFigure)
  check('所有 figure 节点自带 caption 字段并由 schema 固定输出 figcaption', bareFigure.content[0].attrs.caption === '' && bareFigureHtml.includes('<figcaption>') && bareFigureHtml.includes('wd-fig-num'), bareFigureHtml)
}


// P11：表注与单元格内引用 / 脚注 / 公式（#4）
{
  const noteMd = '[[tablecap:tbl_n|样本信息]]\n\n| 变量 | 取值 |\n| --- | --- |\n| X | 1 |\n\n[[tablenote:tbl_n|数据来源：作者整理；*** p<0.01。]]'
  const noteDoc = markdownToRichDoc(noteMd)
  check('表注解析为 table_note 并保真往返', JSON.stringify(noteDoc).includes('"type":"table_note"') && noteDoc.content[2].attrs.note === '数据来源：作者整理；*** p<0.01。' && richDocToMarkdown(noteDoc) === noteMd, richDocToMarkdown(noteDoc))
  const noteHtml = richDocToDisplayHtml(noteDoc)
  check('表注展示 HTML 输出注：前缀与 data 标记', noteHtml.includes('class="wd-rd-tablenote"') && noteHtml.includes('data-tablenote-id="tbl_n"') && noteHtml.includes('注：') && noteHtml.includes('数据来源'), noteHtml)
  check('空表注 Markdown 往返仍为空表注', richDocToMarkdown(markdownToRichDoc('[[tablenote:tbl_x|]]')) === '[[tablenote:tbl_x|]]')
  // 单元格内文献引用 / 脚注 / 交叉引用 / 行内公式 / 强调都要保留，不能退化成纯文字
  const cellMd = '[[tablecap:tbl_r|引用表]]\n\n| 变量 | 说明 |\n| --- | --- |\n| A | 甲[[cite:K1]][^2]见表[[xref:tbl_r|表 1]] $x^2$ **重要** |'
  const cellDoc = markdownToRichDoc(cellMd)
  const cell = cellDoc.content[1].content[1].content[1].content[0]
  check('表格单元格内支持引用 / 脚注 / 交叉引用 / 行内公式 / 强调', cell.content.some(n => n.type === 'citation') && cell.content.some(n => n.type === 'comment_ref') && cell.content.some(n => n.type === 'xref') && cell.content.some(n => n.type === 'math_inline') && cell.content.some(n => Array.isArray(n.marks) && n.marks.some(m => m.type === 'strong')), JSON.stringify(cell))
  const cellOut = richDocToMarkdown(cellDoc)
  check('单元格内结构化行内节点随 Markdown 往返保留（标记内竖线转义不破列）', cellOut.includes('[[cite:K1]]') && cellOut.includes('[^2]') && cellOut.includes('[[xref:tbl_r\\|表 1]]') && cellOut.includes('$x^2$') && cellOut.includes('**重要**') && richDocToMarkdown(markdownToRichDoc(cellOut)) === cellOut, cellOut)
  // R1：表格行拆分 / 底色归一化收口（rich-text / docx / docx-xml 共用）
  const splitRow = richSplitTableRow('| 甲\\|乙 | [[xref:tbl_r|表 1]] | 丙 |')
  check('richSplitTableRow：转义竖线还原、结构化标记内竖线不分列、首尾竖线去除', JSON.stringify(splitRow) === JSON.stringify(['甲|乙', '[[xref:tbl_r|表 1]]', '丙']), splitRow)
  check('richSplitTableRow：空值与非字符串入参容错', JSON.stringify(richSplitTableRow(null)) === JSON.stringify(['']) && JSON.stringify(richSplitTableRow(123)) === JSON.stringify(['123']))
  check('shared/table-row.js：学术检查与富文本共用同一份行拆分（含转义、结构化标记、空值）', JSON.stringify(splitPipeTableRow('| 甲\\|乙 | [[xref:tbl_r|表 1]] | 丙 |')) === JSON.stringify(splitRow) && JSON.stringify(splitPipeTableRow(123)) === JSON.stringify(['123']) && JSON.stringify(splitPipeTableRow(null)) === JSON.stringify(['']))
  check('richNormalizeHexFill：3 / 6 / 8 位 hex 规整为大写 6 位，非法输入返回空串', richNormalizeHexFill('#abc') === 'AABBCC' && richNormalizeHexFill(' #ff0000 ') === 'FF0000' && richNormalizeHexFill('ff000080') === 'FF0000' && richNormalizeHexFill('zzz') === '')
}

// P7：注释结构化引用与上下文解析（完整引 / 同上·Ibid. / 前引短引）
{
  const refs = [
    { key: 'A', title: 'Book A', creators: [{ lastName: 'Smith', firstName: 'John' }], date: '2016', publisher: 'Press X' },
    { key: 'B', title: 'Article B', creators: [{ lastName: 'Lee', firstName: 'Ann' }], date: '2020', publication: 'Journal Y' },
    { key: 'C', title: 'Book C', creators: [{ lastName: 'Zhou', firstName: 'Lin' }], date: '1999' },
  ]
  const pd = nodes => ({ type: 'doc', content: [{ type: 'paragraph', content: nodes }] })
  const cite = (refKey, locator = '') => ({ type: 'note_citation', attrs: { refKey, locator, override: '' } })
  const chapters = [{
    id: 'ch1',
    comments: [
      { id: 'c1', marker: 1, doc: pd([{ type: 'text', text: '见 ' }, cite('A')]) },
      { id: 'c2', marker: 2, doc: pd([cite('A', '第 12 页')]) },
      { id: 'c3', marker: 3, doc: pd([cite('B')]) },
      { id: 'c4', marker: 4, doc: pd([cite('A'), { type: 'text', text: '；' }, cite('C')]) },
      { id: 'c5', marker: 5, doc: pd([cite('C')]) },
      { id: 'c6', marker: 6, body: '旧标记 [[cite:B]]' },
    ],
  }]
  const apa = resolveAllCommentCitations({ chapters, refs, styleKey: 'apa' })
  check('注释引用首次为完整文献条目', apa.get('ch1:c1').items[0].form === 'full' && apa.get('ch1:c1').text.startsWith('见 Smith, John (2016). Book A.'), apa.get('ch1:c1').text)
  check('紧邻同一文献输出 Ibid. 并带定位', apa.get('ch1:c2').items[0].form === 'ibid' && apa.get('ch1:c2').text === 'Ibid., 第 12 页', apa.get('ch1:c2').text)
  check('上一注多篇引用后不再使用 Ibid.', apa.get('ch1:c5').items[0].form === 'short' && apa.get('ch1:c5').text.includes('Book C'), apa.get('ch1:c5').text)
  check('非紧邻重复文献输出短引（前引）', apa.get('ch1:c4').items[0].form === 'short' && apa.get('ch1:c4').items[0].text.includes('Book A'), apa.get('ch1:c4').items[0].text)
  check('旧 [[cite:KEY]] 自动迁移为引用对象并参与解析', commentDocOf(chapters[0].comments[5]).content[0].content.some(n => n.type === 'note_citation' && n.attrs.refKey === 'B') && apa.get('ch1:c6').items[0].form === 'short', apa.get('ch1:c6'))
  const gb = resolveAllCommentCitations({ chapters, refs, styleKey: 'gb7714' })
  check('GB/T 样式下输出「同上」与「前引」', gb.get('ch1:c2').text === '同上，第 12 页' && gb.get('ch1:c5').text.includes('前引'), [gb.get('ch1:c2').text, gb.get('ch1:c5').text])
  check('注释 doc 规范化与空判断', commentDocIsEmpty(pd([])) === true && commentDocIsEmpty(pd([cite('A')])) === false && normalizeCommentDoc({ type: 'doc', content: [{ type: 'paragraph', content: [cite('A')] }] }).content[0].content[0].type === 'note_citation')
  check('提取注释引用键（doc + 旧 body）', commentCitationKeysOf(chapters[0].comments[3]).join(',') === 'A,C' && commentCitationKeysOf(chapters[0].comments[5]).join(',') === 'B')
}


// P8：引用键提取与注释标记对账（剪切 / 复制 / 粘贴后的结构同步基础）
{
  const pd = nodes => ({ type: 'doc', content: [{ type: 'paragraph', content: nodes }] })
  const citeNode = key => ({ type: 'citation', attrs: { key } })
  const cmt = marker => ({ type: 'comment_ref', attrs: { marker } })
  const doc = pd([citeNode('A; B'), { type: 'text', text: ' x ' }, citeNode('B, C'), { type: 'text', text: ' y ' }, citeNode('D；E|参见|')])
  check('引用键提取支持分号 / 逗号 / 定位分隔的多文献夹注并按出现顺序去重', richCitationKeysOfDoc(doc).join(',') === 'A,B,C,D,E', richCitationKeysOfDoc(doc).join(','))
  const comments = [
    { id: 'c1', marker: 1 }, { id: 'c2', marker: 2 }, { id: 'c3', marker: 3 },
  ]
  const reorder = planRichCommentSync(comments, pd([cmt(2), cmt(1)]))
  check('注释标记顺序变化时重排编号并孤立丢失的注释', reorder.updates.length === 2 && reorder.updates[0].commentId === 'c2' && reorder.updates[0].to === 1 && reorder.updates[1].commentId === 'c1' && reorder.updates[1].to === 2 && reorder.unlinkIds.join(',') === 'c3', JSON.stringify(reorder))
  const dup = planRichCommentSync(comments, pd([cmt(1), cmt(1), cmt(99)]))
  check('粘贴产生的重复/无效注释标记会被清理', dup.removeNodeIndexes.join(',') === '1,2' && dup.unlinkIds.length === 2, JSON.stringify(dup))
  const cidCmt = { type: 'comment_ref', attrs: { marker: 1, cid: 'c1' } }
  const none = planRichCommentSync([{ id: 'c1', marker: 1 }], pd([cidCmt]))
  check('正常的注释标记（已带稳定注释 id）不产生变更', none.hasChanges === false, JSON.stringify(none))
  const backfill = planRichCommentSync([{ id: 'c1', marker: 1 }], pd([cmt(1)]))
  check('旧标记自动补写稳定注释 id', backfill.nodeUpdates.length === 1 && backfill.nodeUpdates[0].cid === 'c1' && backfill.updates.length === 0, JSON.stringify(backfill))
  // 删除第一条注释后撤销：重排 + 稳定 id 能还原两条注释而不误删标记
  const cs = [{ id: 'c1', marker: 1 }, { id: 'c2', marker: 2 }]
  const del = planRichCommentSync(cs, pd([cmt(2)]))
  check('删除注释标记后报告待清理原注释并重排剩余标记', del.unlinkIds.join(',') === 'c1' && del.keptIds.join(',') === 'c2' && del.updates.length === 1 && del.updates[0].to === 1 && del.nodeUpdates[0].cid === 'c2', JSON.stringify(del))
  const staleOrphan = planRichCommentSync([{ id: 'c1', marker: 0 }, { id: 'c2', marker: 2 }], pd([cmt(2)]))
  check('历史遗留的无标记孤注也会进入清理计划', staleOrphan.orphanIds.join(',') === 'c1' && staleOrphan.unlinkIds.length === 0 && staleOrphan.keptIds.join(',') === 'c2' && staleOrphan.hasChanges === true, JSON.stringify(staleOrphan))
  cs[0]._lastMarker = 1; cs[0].marker = 0; cs[1].marker = 1
  const undoDoc = pd([cmt(1), { type: 'comment_ref', attrs: { marker: 2, cid: 'c2' } }])
  const undo = planRichCommentSync(cs, undoDoc)
  check('撤销删除后按 cid / 孤立记录还原注释编号且不删标记', undo.removeNodeIndexes.length === 0 && undo.updates.some(u => u.commentId === 'c1' && u.to === 1) && undo.updates.some(u => u.commentId === 'c2' && u.to === 2) && undo.nodeUpdates.some(u => u.cid === 'c1' && u.nodeIndex === 0), JSON.stringify(undo))
}

// P9：粘贴纯文本 / Markdown 表格 / Excel TSV 解析与表格对齐往返
{
  check('粘贴文本统一换行并去除 BOM/控制字符/NBSP', normalizePasteText('\ufeffa\r\nb\u0000\u00a0c') === 'a\nb c', JSON.stringify(normalizePasteText('\ufeffa\r\nb\u0000\u00a0c')))
  const plain = parsePastedPlainText('第一行\n第二行\n\n第二段')
  check('普通纯文字不拆 Markdown，保留单换行与空行', plain.hasTable === false && plain.blocks.length === 1 && plain.blocks[0].type === 'text' && plain.blocks[0].text.includes('\n\n'), JSON.stringify(plain))
  const mdT = ['前文', '| 名称 | 数值 | 说明 |', '|:---|:---:|---:|', '| A | 1 | a\\|b |', '| B | 2 | c |', '后文'].join('\n')
  const mdP = parsePastedPlainText(mdT)
  const t1 = mdP.blocks.find(b => b.type === 'table')
  check('Markdown 表格识别表头、对齐、转义竖线和前后文字', mdP.hasTable === true && t1 && t1.format === 'markdown' && t1.headerRows === 1 && t1.aligns.join(',') === 'left,center,right' && t1.rows.length === 3 && t1.rows[1][2] === 'a|b' && mdP.blocks[0].text === '前文' && mdP.blocks[2].text === '后文', JSON.stringify(mdP))
  const fence = parsePastedPlainText('```\n| a | b |\n| --- | --- |\n| 1 | 2 |\n```')
  check('代码围栏里的表格不当成表格解析', fence.hasTable === false, JSON.stringify(fence))
  const tsv = '姓名\t备注\t分数\n张三\t"第一行\n第二行"\t90\n"""李四"""\t"含\t制表符"\t88\n\t\t\n\n'
  const ts = parseTsvTable(tsv)
  check('Excel TSV 支持引号内换行/制表符/双写引号', ts[0].join(',') === '姓名,备注,分数' && ts[1][1] === '第一行\n第二行' && ts[2][0] === '"李四"' && ts[2][1] === '含\t制表符', JSON.stringify(ts))
  const tp = parsePastedPlainText(tsv)
  const t2 = tp.blocks.find(b => b.type === 'table')
  check('Excel TSV 转表格并清掉尾部空行空列', tp.hasTable && t2 && t2.format === 'tsv' && t2.headerRows === 0 && t2.rows.length === 3 && t2.rows.every(r => r.length === 3), JSON.stringify(tp))
  const rect = normalizePasteTableRows([['a', 'b', ' ', ''], ['c'], [' ', ' ', ' ', ' ']])
  check('表格矩形化：补齐缺格并去掉右侧全空列/尾部空行', rect.rows.length === 2 && rect.rows.every(r => r.length === 2) && rect.rows[1].join(',') === 'c,', JSON.stringify(rect))
  const alignMd = '| 左 | 中 | 右 |\n|:---|:---:|---:|\n| a | b | c |'
  const adoc = markdownToRichDoc(alignMd)
  const adocTable = adoc.content.find(b => b.type === 'table')
  const cellAttrs = adocTable.content[0].content.map(c => c.attrs && c.attrs.align)
  check('Markdown 表格对齐解析进单元格属性', cellAttrs.join(',') === 'left,center,right', JSON.stringify(cellAttrs))
  check('Markdown 导回时还原表格对齐分隔行并带自动表题', richDocToMarkdown(adoc) === '[[tablecap:tbl_auto_1|]]\n\n| 左 | 中 | 右 |\n| :--- | :---: | ---: |\n| a | b | c |', richDocToMarkdown(adoc))
  const disp = richDocToDisplayHtml(adoc)
  check('展示 HTML 表格输出列对齐样式', disp.includes('<th style="text-align:left">') && disp.includes('<td style="text-align:center">'), disp)
  const nd = normalizeRichDoc(adoc)
  const ndTable = nd.content.find(b => b.type === 'table')
  check('normalizeRichDoc 保留表格对齐属性', ndTable.content[1].content[1].attrs.align === 'center', JSON.stringify(ndTable.content[1].content[1]))
}

// P10：空题注只保留编号、不把占位提示写进导出；填写后显示编号 + 题注
{
  const emptyDoc = { type: 'doc', content: [
    { type: 'table_caption', attrs: { id: 't1', caption: '' } },
    { type: 'figure', attrs: { id: 'f1', label: '', caption: '' } },
  ] }
  const emptyHtml = richDocToDisplayHtml(emptyDoc)
  check('空图题/表题展示 HTML 不含占位文字，只留编号容器', !emptyHtml.includes('点击添加') && emptyHtml.includes('<div class="wd-rd-tablecap" data-tablecap-id="t1"><span class="wd-tbl-num"></span></div>') && emptyHtml.includes('<figcaption><span class="wd-fig-num"></span></figcaption>'), emptyHtml)
  const emptyMd = richDocToMarkdown(emptyDoc)
  const back = markdownToRichDoc(emptyMd)
  check('空题注 Markdown 往返仍为空题注', back.content[0].attrs.caption === '' && back.content[1].attrs.caption === '', JSON.stringify(back))
  const filledDoc = { type: 'doc', content: [
    { type: 'table_caption', attrs: { id: 't1', caption: '样本基本信息' } },
    { type: 'figure', attrs: { id: 'f1', label: '', caption: '研究框架' } },
  ] }
  const filledHtml = richDocToDisplayHtml(filledDoc)
  check('填写题注后展示 HTML 为编号 + 题注', filledHtml.includes('<span class="wd-tbl-num"></span>　样本基本信息') && filledHtml.includes('<span class="wd-fig-num"></span>　研究框架'), filledHtml)
}

// 引用定位（页码范围）与括号内文字编辑：APA 写在圆括号内，GB/T 紧跟在方括号后
{
  const refs = [
    { key: 'A1', title: '甲书', creators: [{ lastName: '王宁', firstName: '' }], date: '2020' },
    { key: 'B2', title: '乙书', creators: [{ lastName: 'Smith', firstName: 'J.' }], date: '2021' },
  ]
  const numbers = new Map([['A1', 1], ['B2', 2]])
  check('APA 页码范围放在圆括号内（pp. 12–15）', formatCitationPreview('A1', { styleKey: 'apa', refs, numbers, locator: '12-15' }) === '(王宁, 2020, pp. 12-15)', formatCitationPreview('A1', { styleKey: 'apa', refs, numbers, locator: '12-15' }))
  check('APA 单页用 p. 前缀', formatCitationPreview('A1', { styleKey: 'apa', refs, numbers, locator: '8' }) === '(王宁, 2020, p. 8)', formatCitationPreview('A1', { styleKey: 'apa', refs, numbers, locator: '8' }))
  check('APA 中文页码范围原样保留在括号内', formatCitationPreview('A1', { styleKey: 'apa', refs, numbers, locator: '第 12–15 页' }) === '(王宁, 2020, 第 12–15 页)', formatCitationPreview('A1', { styleKey: 'apa', refs, numbers, locator: '第 12–15 页' }))
  check('APA 前缀 / 后缀写在圆括号内', formatCitationPreview('A1', { styleKey: 'apa', refs, numbers, prefix: '参见 ', suffix: '，转引', locator: '12-15' }) === '(参见 王宁, 2020, pp. 12-15，转引)', formatCitationPreview('A1', { styleKey: 'apa', refs, numbers, prefix: '参见 ', suffix: '，转引', locator: '12-15' }))
  check('GB/T 页码范围紧跟方括号（[1]12-15）', formatCitationPreview('A1', { styleKey: 'gb7714', refs, numbers, locator: '12-15' }) === '[1]12-15', formatCitationPreview('A1', { styleKey: 'gb7714', refs, numbers, locator: '12-15' }))
  check('GB/T 前后文字保持在方括号外', formatCitationPreview('A1', { styleKey: 'gb7714', refs, numbers, prefix: '参见', suffix: '。', locator: '12-15' }) === '参见[1]12-15。', formatCitationPreview('A1', { styleKey: 'gb7714', refs, numbers, prefix: '参见', suffix: '。', locator: '12-15' }))
  // Q-01：APA 7 文内引用只显示姓；3 人及以上 et al.，不夹带名；与写作语言一致
  const enRefs = [
    { key: 'W', title: 'A', creators: [{ lastName: 'Marcia A. Winter', firstName: '' }], date: '2010' },
    { key: 'K', title: 'B', creators: [{ lastName: 'Ackerman', firstName: 'Brian P.' }, { lastName: 'Lee', firstName: 'C.' }, { lastName: 'Zhou', firstName: 'D.' }], date: '1999' },
    { key: 'T', title: 'C', creators: [{ lastName: 'Smith', firstName: 'J.' }, { lastName: 'Brown', firstName: 'K.' }], date: '2018' },
    { key: 'N', title: 'D', creators: [], date: '' },
  ]
  const enNums = new Map([['W', 1], ['K', 2], ['T', 3], ['N', 4]])
  check('Q-01 APA 7 英文项目：单作者含全名 lastName 只取姓', formatCitationPreview('W', { styleKey: 'apa', language: 'en', refs: enRefs, numbers: enNums }) === '(Winter, 2010)', formatCitationPreview('W', { styleKey: 'apa', language: 'en', refs: enRefs, numbers: enNums }))
  check('Q-01 APA 7 英文项目：3 人及以上用 et al. 且不夹名', formatCitationPreview('K', { styleKey: 'apa', language: 'en', refs: enRefs, numbers: enNums }) === '(Ackerman et al., 1999)', formatCitationPreview('K', { styleKey: 'apa', language: 'en', refs: enRefs, numbers: enNums }))
  check('Q-01 APA 7 英文项目：2 人用 & 连接', formatCitationPreview('T', { styleKey: 'apa', language: 'en', refs: enRefs, numbers: enNums }) === '(Smith & Brown, 2018)', formatCitationPreview('T', { styleKey: 'apa', language: 'en', refs: enRefs, numbers: enNums }))
  check('Q-01 APA 英文项目：无作者用 Anon.，中文项目保持佚名', formatCitationPreview('N', { styleKey: 'apa', language: 'en', refs: enRefs, numbers: enNums }) === '(Anon., n.d.)' && formatCitationPreview('N', { styleKey: 'apa', language: 'zh', refs: enRefs, numbers: enNums }) === '(佚名, n.d.)', [formatCitationPreview('N', { styleKey: 'apa', language: 'en', refs: enRefs, numbers: enNums }), formatCitationPreview('N', { styleKey: 'apa', language: 'zh', refs: enRefs, numbers: enNums })])
  check('Q-10 版本对比引用标记可读渲染：APA 英文夹注不带内部 key', formatCitationMarkersInText('见[[cite:W]]。', { styleKey: 'apa', language: 'en', refs: enRefs, numbers: enNums }) === '见(Winter, 2010)。', formatCitationMarkersInText('见[[cite:W]]。', { styleKey: 'apa', language: 'en', refs: enRefs, numbers: enNums }))
  check('formatCitationLocator 纯文字定位不改变', formatCitationLocator('chap. 2', 'apa') === 'chap. 2')
  const raw = buildCitationRaw(['A1'], '参见 ', '，转引', '12-15')
  const parts = citationMarkerParts(raw)
  check('引用标记编码/解码保留 locator', parts.prefix === '参见 ' && parts.suffix === '，转引' && parts.locator === '12-15', parts)
  const doc = markdownToRichDoc('正文[[cite:' + raw + ']]。')
  const citeNode = doc.content[0].content.find(n => n.type === 'citation')
  check('Markdown → 富文本文档保留 citation.locator', citeNode && citeNode.attrs.locator === '12-15' && citeNode.attrs.prefix === '参见 ', citeNode && citeNode.attrs)
  const roundMd = richDocToMarkdown(doc)
  check('富文本文档 → Markdown 往返保留 locator', roundMd.includes('|' + encodeURIComponent('12-15') + ']]'), roundMd)
  const roundDoc = markdownToRichDoc(roundMd)
  const cite2 = roundDoc.content[0].content.find(n => n.type === 'citation')
  check('往返后 citation.locator 不丢', cite2 && cite2.attrs.locator === '12-15', cite2 && cite2.attrs)
  const html = richDocToDisplayHtml(doc)
  check('展示 HTML 输出 data-cite-locator', html.includes('data-cite-locator="12-15"'), html)
  check('formatCitationMarkersInText 按样式渲染正文里的引用标记', formatCitationMarkersInText('依据[[cite:A1|' + encodeURIComponent('') + '|' + encodeURIComponent('') + '|' + encodeURIComponent('12-15') + ']]。', { styleKey: 'apa', refs, numbers }) === '依据(王宁, 2020, pp. 12-15)。', formatCitationMarkersInText('依据[[cite:A1|||12-15]]。', { styleKey: 'apa', refs, numbers }))
}

// 旧文档修复：历史拖入留下的纯文本 [[cite:key]] 标记与 > 摘录前缀在规范化时还原
{
  const legacy = normalizeRichDoc({ type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: '甲[[cite:K1]]乙' }] },
    { type: 'paragraph', content: [{ type: 'text', text: '[[cite:K2|' + encodeURIComponent('参见 ') + '||' + encodeURIComponent('12-15') + ']]' }] },
    { type: 'paragraph', content: [{ type: 'text', text: '> 【摘录 · 副词从句压缩与降级专题讲义】' }] },
    { type: 'paragraph', content: [{ type: 'text', text: '> 保留完整从句，适合表达时态对比。' }] },
  ] })
  const first = legacy.content[0]
  const inlines = first.content || []
  check('旧文档文本里的 [[cite:key]] 自动转换为结构化 citation 节点', inlines.length === 3 && inlines[0].text === '甲' && inlines[1].type === 'citation' && inlines[1].attrs.key === 'K1' && inlines[2].text === '乙', JSON.stringify(legacy))
  const secondCite = legacy.content[1].content[0]
  check('旧文档 [[cite:key|prefix|suffix|locator]] 迁移保留前后文字与定位', secondCite.type === 'citation' && secondCite.attrs.key === 'K2' && secondCite.attrs.prefix === '参见 ' && secondCite.attrs.locator === '12-15', JSON.stringify(secondCite))
  check('旧版笔记摘录标题段落被清理，正文段去掉 > 引用前缀', legacy.content.length === 3 && legacy.content[2].content[0].text === '保留完整从句，适合表达时态对比。', JSON.stringify(legacy))
  const legacyMd = markdownToRichDoc('> 【摘录 · 副词从句压缩与降级专题讲义】\n\n> 保留完整从句，适合表达时态对比。')
  check('旧版摘录在 Markdown 中拆成两个引用块时也迁移为纯文字段落', legacyMd.content.length === 1 && legacyMd.content[0].type === 'paragraph' && legacyMd.content[0].content[0].text === '保留完整从句，适合表达时态对比。', JSON.stringify(legacyMd))
}

// P12：DOCX 单元格底色来源（richDocTableFills）
{
  const fdoc = { type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: '前文' }] },
    { type: 'table', content: [
      { type: 'table_row', content: [
        { type: 'table_header', content: [{ type: 'paragraph' }] },
        { type: 'table_header', attrs: { background: '#ffd966' }, content: [{ type: 'paragraph' }] },
        { type: 'table_header', content: [{ type: 'paragraph' }] },
      ] },
      { type: 'table_row', content: [
        { type: 'table_cell', attrs: { background: '#e7f3e7' }, content: [{ type: 'paragraph' }] },
        { type: 'table_cell', attrs: { background: '#ABC', colspan: 2 }, content: [{ type: 'paragraph' }] },
      ] },
      { type: 'table_row', content: [
        { type: 'table_cell', attrs: { background: '#11223344', rowspan: 2 }, content: [{ type: 'paragraph' }] },
        { type: 'table_cell', content: [{ type: 'paragraph' }] },
        { type: 'table_cell', content: [{ type: 'paragraph' }] },
      ] },
      { type: 'table_row', content: [
        { type: 'table_cell', content: [{ type: 'paragraph' }] },
        { type: 'table_cell', content: [{ type: 'paragraph' }] },
      ] },
    ] },
    { type: 'paragraph', content: [{ type: 'text', text: '中间' }] },
    { type: 'table', content: [
      { type: 'table_row', content: [{ type: 'table_cell', content: [{ type: 'paragraph' }] }] },
    ] },
  ] }
  const fills = richDocTableFills(fdoc)
  check('richDocTableFills：只提取表格，底色规整为 6 位大写 hex', fills.length === 2 && fills[0].length === 4 && fills[0][0].length === 3 && fills[0][0][1] === 'FFD966' && fills[0][1][0] === 'E7F3E7' && fills[0][0][0] === '' && fills[0][0][2] === '', JSON.stringify(fills))
  check('richDocTableFills：合并格底色铺满网格，3 位 hex / 8 位带 alpha 正确规整', fills[0][1][1] === 'AABBCC' && fills[0][1][2] === 'AABBCC' && fills[0][2][0] === '112233' && fills[0][3][0] === '112233' && fills[0][2][1] === '' && fills[0][3][1] === '', JSON.stringify(fills))
  check('richDocTableFills：无底色表格返回空矩阵，非富文本输入不报错', JSON.stringify(fills[1]) === '[[""]]' && richDocTableFills(null).length === 0 && richDocTableFills({}).length === 0)
}

// P13：智能引号（#8）
{
  check('智能引号：中文语境按段落配对判断开闭', smartQuoteChar('"', '他说') === '“' && smartQuoteChar('"', '他说“你好') === '”' && smartQuoteChar('"', '') === '“' && smartQuoteChar("'", '他说') === '‘' && smartQuoteChar("'", '他说‘好') === '’', JSON.stringify([smartQuoteChar('"', '他说'), smartQuoteChar('"', '他说“你好')]))
  check('智能引号：英文引号成对、缩写撇号用右单引号', smartQuoteChar('"', 'He said ') === '“' && smartQuoteChar('"', 'He said “hi') === '”' && smartQuoteChar("'", "don") === '’' && smartQuoteChar("'", "don't") === '’' && smartQuoteChar("'", 'She said ') === '‘' && smartQuoteChar("'", 'She said ‘hi') === '’', JSON.stringify([smartQuoteChar("'", 'don'), smartQuoteChar("'", 'She said ‘hi')]))
  check('智能引号：非直引号原样返回（中文弯引号 / 普通字符不受影响）', smartQuoteChar('a', 'x') === 'a' && smartQuoteChar('“', '') === '“' && smartQuoteChar('。', '他说') === '。')
}

// 列表续行与图题属性转义（审查修复回归）
{
  const listDoc = markdownToRichDoc('- 第一条\n  续行A\n  续行B\n- 第二条')
  const items = listDoc.content[0] && listDoc.content[0].content
  const firstText = items && items[0] ? richDocToPlainText({ type: 'doc', content: items[0].content }).replace(/\s+/g, '') : ''
  check('Markdown 无序列表续行归入当前项，不产生 undefined 伪条目',
    listDoc.content[0].type === 'bullet_list' && items.length === 2
      && firstText === '第一条续行A续行B'
      && richDocToPlainText({ type: 'doc', content: items[1].content }).trim() === '第二条',
    JSON.stringify(listDoc.content[0]))
  const figDoc = { type: 'doc', content: [{ type: 'figure', attrs: { id: 'f1', label: '', caption: 'x" onerror="alert(1)', fileId: 'abc' } }] }
  const figHtml = richDocToDisplayHtml(figDoc)
  check('图题引号转义，不能从 alt 属性逃逸注入事件属性',
    !/\sonerror="/.test(figHtml) && figHtml.includes('alt="x&quot; onerror=&quot;alert(1)"'),
    figHtml)
}

// 段首比较式不能被当成 Markdown 引用前缀剥掉（审查修复）
{
  const cmp = normalizeRichDoc({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '>= 5 时结论成立' }] }] })
  check('段首「>=」等比较式不被当作引用前缀剥离', richDocToPlainText(cmp) === '>= 5 时结论成立', richDocToPlainText(cmp))
  const q = normalizeRichDoc({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '> 引用文字' }] }] })
  check('段首「> 」引用前缀仍按旧规则剥离', richDocToPlainText(q) === '引用文字', richDocToPlainText(q))
}

if (fails) { console.error(`\n${fails} / ${total} 项失败`); process.exit(1) }
console.log(`\nrich text ok（${total} 项）`)
