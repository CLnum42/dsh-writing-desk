import { buildMarkdown, buildDocx } from '../src/docx.js'
import { createAcademicContext, transformAcademicMarkdown } from '../src/academic.js'
import { formatDocument } from '../src/citations.js'

let fails = 0
function check(name, cond, extra) { if (!cond) { fails++; console.error('FAIL:', name, extra ?? '') } else console.log('ok:', name) }

const now = new Date().toISOString()
const chapters = [
  { id: 'c1', title: '导论', draft: '', children: [], comments: [
    { id: 'n1', marker: 1, body: '可导出的脚注内容', exportable: true, createdAt: now, updatedAt: now },
    { id: 'n2', marker: 2, body: '私人备忘不导出', exportable: false, createdAt: now, updatedAt: now },
  ] },
  { id: 'c2', title: '方法', draft: '', children: [], comments: [] },
]
const draft1 = '见[[xref:c2|第 2 节]]的论证[^1]，另有一处备忘[^2]，失效指向[[xref:gone|第 9 节]]。\n\n[[figure:fig1|model|研究框架]]\n\n[[figure:fig2||第二个图题]]'
const formatted = new Map([['c1', draft1], ['c2', '第二章正文。']])

const mdFoot = buildMarkdown({ docTitle: '测试书', chapters, formatted, references: ['[1] 文献'], noteStyle: 'footnote' })
check('Markdown 脚注：文内引用显示为（见 第 N 节）', mdFoot.includes('（见 第 2 节）'), mdFoot)
check('Markdown 脚注：失效互指显式标记', mdFoot.includes('【交叉引用已失效】'))
check('Markdown 脚注：图题按章内顺序编号', mdFoot.includes('**图 1**　研究框架') && mdFoot.includes('**图 2**　第二个图题'))
check('Markdown 脚注：导出脚注引用与定义', mdFoot.includes('[^1]') && mdFoot.includes('[^1]: 可导出的脚注内容'))
check('Markdown 脚注：不导出私人备忘且移除标记', !mdFoot.includes('[^2]') && !mdFoot.includes('私人备忘'))

const mdEnd = buildMarkdown({ docTitle: '测试书', chapters, formatted, references: [], noteStyle: 'endnote' })
check('Markdown 尾注：正文上标 + 尾注区', mdEnd.includes('<sup>1</sup>') && mdEnd.includes('# 尾注') && mdEnd.includes('1. 可导出的脚注内容'))

const docxFoot = buildDocx({ title: '测试书', docTitle: '测试书', chapters, formatted, references: [], noteStyle: 'footnote' })
const zipTextF = docxFoot.toString('utf8')
check('DOCX：生成 word/footnotes.xml 与关系', zipTextF.includes('word/footnotes.xml') && zipTextF.includes('relationships/footnotes'))
check('DOCX 脚注：正文含 footnoteReference', zipTextF.includes('<w:footnoteReference w:id="1"/>'))
check('DOCX 脚注：脚注内容进入脚注部件', zipTextF.includes('可导出的脚注内容') && !zipTextF.includes('私人备忘'))
const docxEnd = buildDocx({ title: '测试书', docTitle: '测试书', chapters, formatted, references: [], noteStyle: 'endnote' })
check('DOCX 尾注：正文含 endnoteReference', docxEnd.toString('utf8').includes('<w:endnoteReference w:id="1"/>'))

const ctx = createAcademicContext(chapters)
const t = transformAcademicMarkdown('A[[xref:c2|x]]B[^1]C', chapters[0], ctx, { noteStyle: 'footnote' })
check('学术转换：文内引用与注释', t.text === 'A（见 第 2 节）B[^1]C' && ctx.notes.length === 1, t.text)


// 图片图题 + 公式导出
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
const imgChapters = [{ id: 'c1', title: '导论', draft: '', comments: [], children: [] }]
const imgFormatted = new Map([['c1', '公式 $E=mc^2$。\n\n$$a^2+b^2=c^2$$\n\n[[figure:fig_pic||研究框架|f_pic]]']])
const images = new Map([['f_pic', { data: png, mime: 'image/png', ext: 'png', name: '框架.png' }]])
const mdImg = buildMarkdown({ docTitle: '测试书', chapters: imgChapters, formatted: imgFormatted, references: [], noteStyle: 'footnote', images })
check('Markdown 图片图题：内嵌图片并保留公式', mdImg.includes('![图 1　研究框架](data:image/png;base64,') && mdImg.includes('$E=mc^2$') && mdImg.includes('$$a^2+b^2=c^2$$'))
const docxImg = buildDocx({ title: '测试书', docTitle: '测试书', chapters: imgChapters, formatted: imgFormatted, references: [], noteStyle: 'footnote', images })
const zipImg = docxImg.toString('utf8')
check('DOCX 图片图题：写入 media、关系与 drawing', zipImg.includes('word/media/image1.png') && zipImg.includes('rIdImg1') && zipImg.includes('<w:drawing>') && zipImg.includes('图 1　研究框架'))
const mdMissing = buildMarkdown({ docTitle: '测试书', chapters: imgChapters, formatted: imgFormatted, references: [], noteStyle: 'footnote', images: new Map() })
check('图片缺失时退化导出图题', mdMissing.includes('**图 1**　研究框架'))


// 表格导出
const tblMd = '| 变量 | 含义 | 取值 |\n| --- | --- | --- |\n| X | 自变量 | 1–5 |\n| Y | 因变量 | 0–10 |'
const tblCh = [{ id: 'c1', title: '导论', draft: '', comments: [], children: [] }]
const tblMdOut = buildMarkdown({ docTitle: '测试', chapters: tblCh, formatted: new Map([['c1', tblMd]]), references: [], noteStyle: 'footnote' })
check('Markdown 表格导出保留 pipe 表格', tblMdOut.includes('| 变量 | 含义 | 取值 |') && tblMdOut.includes('| Y | 因变量 | 0–10 |'))
const tblDocx = buildDocx({ title: '测试', docTitle: '测试', chapters: tblCh, formatted: new Map([['c1', tblMd]]), references: [], noteStyle: 'footnote' }).toString('utf8')
check('DOCX 表格导出为原生 w:tbl', tblDocx.includes('<w:tbl>') && tblDocx.includes('<w:gridCol') && tblDocx.includes('<w:tblBorders>') && tblDocx.includes('自变量'))


// 表题自动编号与导出
const tcCh = [{ id: 'c1', title: '导论', draft: '', comments: [], children: [] }]
const tcMd = '[[tablecap:t1|样本基本信息]]\n\n| 变量 | 取值 |\n| --- | --- |\n| X | 1 |\n\n[[tablecap:t2|回归结果]]\n\n| 项 | 系数 |\n| --- | --- |\n| A | 0.5 |'
const tcFormatted = new Map([['c1', tcMd]])
const tcMdOut = buildMarkdown({ docTitle: '测试', chapters: tcCh, formatted: tcFormatted, references: [], noteStyle: 'footnote' })
check('Markdown 表题按章内顺序编号', tcMdOut.includes('**表 1**　样本基本信息') && tcMdOut.includes('**表 2**　回归结果'), tcMdOut)
const tcDocx = buildDocx({ title: '测试', docTitle: '测试', chapters: tcCh, formatted: tcFormatted, references: [], noteStyle: 'footnote' }).toString('utf8')
check('DOCX 表题居中输出且不残留标记', tcDocx.includes('表 1') && tcDocx.includes('回归结果') && !tcDocx.includes('tablecap') && tcDocx.includes('<w:jc w:val="center"/>'))


// 空题注：只导出自动编号，不输出多余分隔符
const emptyCapCh = [{ id: 'c1', title: '导论', draft: '', comments: [], children: [] }]
const emptyCapCtx = createAcademicContext(emptyCapCh)
const emptyCapT = transformAcademicMarkdown('[[figure:f1||]]\n\n[[tablecap:t1|]]', emptyCapCh[0], emptyCapCtx)
check('空图题/空表题只导出自动编号', emptyCapT.text === '**图 1**\n\n**表 1**', emptyCapT.text)

// 注释中的文献引用：用已按 citation style 格式化的正文替换 [ [cite:key] ]
const nCh = [{ id: 'c1', title: '导论', draft: '正文引用[^1]。', comments: [{ id: 'n1', marker: 1, body: '参见 [[cite:refA]] 的讨论', exportable: true }], children: [] }]
const nFormatted = new Map([['c1', '正文引用[^1]。']])
const nFc = new Map([['c1:n1', '参见 [1] 的讨论']])
const nMd = buildMarkdown({ docTitle: '测试', chapters: nCh, formatted: nFormatted, references: ['[1] 文献A'], formattedComments: nFc, noteStyle: 'footnote' })
check('Markdown 脚注正文内引用按样式格式化', nMd.includes('[^1]: 参见 [1] 的讨论') && !nMd.includes('[[cite:'), nMd)
const nDocx = buildDocx({ title: '测试', docTitle: '测试', chapters: nCh, formatted: nFormatted, references: [], formattedComments: nFc, noteStyle: 'endnote' }).toString('utf8')
check('DOCX 尾注正文内引用按样式格式化', nDocx.includes('参见 [1] 的讨论') && !nDocx.includes('[[cite:'))

// 导出时的引用定位（页码范围）与括号内文字：APA 写在圆括号内，GB/T 紧跟方括号
{
  const refs = [{ key: 'A1', title: '甲书', creators: [{ lastName: '王宁', firstName: '' }], date: '2020' }]
  const ach = [{ id: 'c1', title: '导论', draft: '甲[[cite:A1|' + encodeURIComponent('参见 ') + '|' + encodeURIComponent('，转引') + '|' + encodeURIComponent('12-15') + ']]。', children: [] }]
  const apaDoc = await formatDocument({ chapters: ach, refs, styleKey: 'apa' })
  check('导出 APA：前缀/页码范围/后缀进入圆括号', apaDoc.formatted.get('c1') === '甲(参见 王宁, 2020, pp. 12-15，转引)。', apaDoc.formatted.get('c1'))
  const gbDoc = await formatDocument({ chapters: ach, refs, styleKey: 'gb7714' })
  check('导出 GB/T：页码范围紧跟方括号、前后文字在外', gbDoc.formatted.get('c1') === '甲参见 [1]12-15，转引。', gbDoc.formatted.get('c1'))
}

if (fails) { console.error(`academic test failed: ${fails}`); process.exit(1) }
console.log('academic export ok')
