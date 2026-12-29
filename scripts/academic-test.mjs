import { buildMarkdown, buildDocx } from '../src/docx.js'
import { createAcademicContext, transformAcademicMarkdown } from '../src/academic.js'
import { formatDocument } from '../src/citations.js'
import { readZip } from '../src/files.js'
import { buildCanonicalBaseline, canonicalizeImportedBody } from '../src/export-roundtrip.js'
import { parseBlocks } from '../src/docx-markdown.js'

let fails = 0
function check(name, cond, extra) { if (!cond) { fails++; console.error('FAIL:', name, extra ?? '') } else console.log('ok:', name) }

const now = new Date().toISOString()
const chapters = [
  { id: 'c1', title: '导论', draft: '', children: [], comments: [
    { id: 'n1', marker: 1, body: '可导出的脚注内容', exportable: true, createdAt: now, updatedAt: now },
    { id: 'n2', marker: 2, body: '旧版备忘现已一并导出', exportable: false, createdAt: now, updatedAt: now },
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
check('Markdown 脚注：注释一律导出（旧数据 exportable=false 也忽略、不再当备忘）', mdFoot.includes('[^2]: 旧版备忘现已一并导出'))

const mdEnd = buildMarkdown({ docTitle: '测试书', chapters, formatted, references: [], noteStyle: 'endnote' })
check('Markdown 尾注：正文上标 + 尾注区', mdEnd.includes('<sup>1</sup>') && mdEnd.includes('# 尾注') && mdEnd.includes('1. 可导出的脚注内容'))

const docxFoot = buildDocx({ title: '测试书', docTitle: '测试书', chapters, formatted, references: [], noteStyle: 'footnote' })
const zipTextF = docxFoot.toString('utf8')
check('DOCX：生成 word/footnotes.xml 与关系', zipTextF.includes('word/footnotes.xml') && zipTextF.includes('relationships/footnotes'))
check('DOCX 脚注：正文含 footnoteReference', zipTextF.includes('<w:footnoteReference w:id="1"/>'))
check('DOCX 脚注：脚注内容进入脚注部件（旧 exportable=false 同样导出）', zipTextF.includes('可导出的脚注内容') && zipTextF.includes('旧版备忘现已一并导出'))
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
// Q-02 / Q-03：英文写作项目的导出结构文案、图表题注、目录与占位提示随写作语言切换
{
  const enChapters = [{ id: 'e1', title: 'Introduction', draft: '', comments: [] }]
  const enFormatted = new Map([['e1', 'As shown in [[xref:e1|Section 1]].\n\n[[tablecap:t1|Sample]]\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n[[tablenote:t1|Source: author.]]\n\n[[figure:f1|model|Model framework]]\n\nFootnote text[^1].']])
  const enMd = buildMarkdown({ docTitle: 'English Project: Subtitle', chapters: enChapters, formatted: enFormatted, references: ['Reference entry'], noteStyle: 'footnote', language: 'en', frontMatter: { abstract: 'Abstract text', keywords: 'one; two', keywordsLabel: 'Keywords' } })
  check('Q-02 英文项目 Markdown：References 标题与英文摘要/关键词分隔符', enMd.includes('# References') && enMd.includes('**Abstract**: Abstract text') && enMd.includes('**Keywords**: one; two') && !enMd.includes('参考文献'), enMd.slice(0, 400))
  check('Q-03 英文项目 Markdown：图表题注 / 表注 / 交叉引用用英文', enMd.includes('**Table 1**  Sample') && enMd.includes('Note: Source: author.') && enMd.includes('**Figure 1**  Model framework') && enMd.includes('(see Section 1)'), enMd)
  const enDocx = buildDocx({ title: 'English Project', docTitle: 'English Project: Subtitle', chapters: enChapters, formatted: enFormatted, references: ['Reference entry'], noteStyle: 'footnote', images: new Map(), layout: { toc: true }, language: 'en', frontMatter: { abstract: 'Abstract text', keywords: 'one; two' } }).toString('utf8')
  check('Q-02 英文项目 DOCX：Contents / 英文更新域提示 / References / Abstract / Keywords', enDocx.includes('Contents') && enDocx.includes('Right-click here in Word') && enDocx.includes('References') && enDocx.includes('>Abstract<') && enDocx.includes('Abstract text') && enDocx.includes('Keywords: one; two') && !enDocx.includes('参考文献') && !enDocx.includes('更新域') && !enDocx.includes('目录'), enDocx.slice(0, 400))
  check('Q-03 英文项目 DOCX：表题 / 表注 / 图题用英文', enDocx.includes('Table 1') && enDocx.includes('Note: Source: author.') && enDocx.includes('Figure 1') && !enDocx.includes('注：') && !enDocx.includes('表 1'), enDocx.slice(0, 400))
  // 中文项目默认行为保持不变
  const zhMd = buildMarkdown({ docTitle: '中文项目：副标题', chapters: [{ id: 'z1', title: '导论', draft: '', comments: [] }], formatted: new Map([['z1', '[[tablecap:t1|样本]]']]), references: ['[1] 文献'], noteStyle: 'footnote' })
  check('Q-02/03 中文项目默认仍用参考文献 / 表 / 表注', zhMd.includes('# 参考文献') && zhMd.includes('**表 1**　样本') && !zhMd.includes('Table 1'), zhMd)
}
const imgEmptyCapFmt = new Map([['c1', '[[figure:fig_pic|||f_pic]]']])
const docxEmptyCap = buildDocx({ title: '测试书', docTitle: '测试书', chapters: imgChapters, formatted: imgEmptyCapFmt, references: [], noteStyle: 'footnote', images }).toString('utf8')
check('DOCX 空图题图片：内嵌图片、自动编号且不残留占位标记', docxEmptyCap.includes('word/media/image1.png') && docxEmptyCap.includes('<w:drawing>') && docxEmptyCap.includes('图 1') && !docxEmptyCap.includes('@@WD_FIGURE'), docxEmptyCap.slice(0, 200))
const mdEmptyDocx = buildDocx({ title: '测试书', docTitle: '测试书', chapters: imgChapters, formatted: imgEmptyCapFmt, references: [], noteStyle: 'footnote', images: new Map() }).toString('utf8')
check('DOCX 空图题缺图：退化为自动编号图题且不残留标记', !mdEmptyDocx.includes('@@WD_FIGURE') && mdEmptyDocx.includes('图 1') && !mdEmptyDocx.includes('**图 1**'))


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

// 表注 / 全书连续表号 / 表格交叉引用 / 单元格内引用与脚注（#4）
{
  const chA = { id: 'ca', title: '一', draft: '', comments: [{ id: 'cmA', marker: 1, body: '单元格脚注内容', exportable: true }], children: [] }
  const chB = { id: 'cb', title: '二', draft: '', comments: [], children: [] }
  const fA = '[[tablecap:ta|甲表]]\n\n| 指标 | 值 |\n| --- | --- |\n| X | 1[^1] |\n\n[[tablenote:ta|数据来源：作者整理。]]\n\n见表[[xref:tb|表 2]]和[[xref:ta|表 1]]。'
  const fB = '[[tablecap:tb|乙表]]\n\n| 指标 | 值 |\n| --- | --- |\n| Y | 2 |\n\n[[tablenote:tb|样本 N=100。]]'
  const fmt2 = new Map([['ca', fA], ['cb', fB]])
  const outMd2 = buildMarkdown({ docTitle: '书', chapters: [chA, chB], formatted: fmt2, references: [], noteStyle: 'footnote' })
  check('Markdown 表注导出为「注：」段落', outMd2.includes('注：数据来源：作者整理。') && outMd2.includes('注：样本 N=100。'), outMd2)
  check('表号全书连续编号（跨章不重置）', outMd2.includes('**表 1**　甲表') && outMd2.includes('**表 2**　乙表'), outMd2)
  check('表格交叉引用按表号解析（含前向引用），不再显示失效', outMd2.includes('见表（见表 2）和（见表 1）') && !outMd2.includes('【交叉引用已失效】'), outMd2)
  const buf2 = buildDocx({ title: '书', docTitle: '书', chapters: [chA, chB], formatted: fmt2, references: [], noteStyle: 'footnote', formattedComments: new Map([['ca:cmA', '单元格脚注内容']]) })
  const z2 = readZip(buf2)
  const xml2 = z2.read('word/document.xml').toString('utf8')
  const fn2 = z2.read('word/footnotes.xml').toString('utf8')
  const tblSeg = (xml2.match(/<w:tbl>[\s\S]*?<\/w:tbl>/g) || [])[0] || ''
  check('DOCX 表注：注：段落紧跟在表格之后，小字号左对齐且不残留标记', xml2.indexOf('注：数据来源：作者整理。') > xml2.indexOf('</w:tbl>') && /<w:r><w:rPr>(?:(?!<\/w:rPr>)[\s\S])*?<w:sz w:val="18"\/>(?:(?!<\/w:rPr>)[\s\S])*?<\/w:rPr><w:t xml:space="preserve">注：数据来源：作者整理。<\/w:t><\/w:r>/.test(xml2) && /<w:jc w:val="left"\/>/.test(xml2) && !xml2.includes('tablenote'), xml2.match(/.{0,120}注：数据来源.{0,40}/)?.[0])
  check('DOCX 表格单元格内脚注输出 footnoteReference 且进脚注部件', tblSeg.includes('<w:footnoteReference w:id="1"/>') && fn2.includes('单元格脚注内容'), tblSeg.slice(0, 200))
  check('DOCX 表格交叉引用解析为（见表 N）', xml2.includes('（见表 2）') && xml2.includes('（见表 1）'))
  // 回导基线：表注保持规范标记、跨章表号偏移匹配；外部文件未修改时不判为变更
  const snapshots2 = new Map([
    ['ca', { figures: [], tables: [{ id: 'ta', seq: 1, caption: '甲表' }] }],
    ['cb', { figures: [], tables: [{ id: 'tb', seq: 1, caption: '乙表' }] }],
  ])
  const base2 = buildCanonicalBaseline({ chapters: [chA, chB], formatted: fmt2, noteStyle: 'footnote', snapshots: snapshots2 })
  check('回导基线保留表注规范标记与表题 id', base2.baseline.get('ca').includes('[[tablenote:ta|数据来源：作者整理。]]') && base2.baseline.get('cb').includes('[[tablenote:tb|样本 N=100。]]') && base2.baseline.get('cb').includes('[[tablecap:tb|乙表]]'), base2.baseline.get('ca'))
  const canonB = canonicalizeImportedBody('**表 2**　乙表\n\n| 指标 | 值 |\n| --- | --- |\n| Y | 2 |\n\n注：样本 N=100。', { chapterId: 'cb', snapshot: snapshots2.get('cb'), tableSeqOffset: 1, warnings: [] })
  check('回导：外部文件「注：」还原为表注并匹配第二章表题', canonB.text.trim() === base2.baseline.get('cb').trim() && canonB.text.includes('[[tablenote:tb|样本 N=100。]]') && canonB.text.includes('[[tablecap:tb|乙表]]'), canonB.text)
}

// 单元格底色（#4 收尾）：Markdown 表格不带样式，导出 Word 时由章节 doc 的底色矩阵还原 w:shd
{
  const fCh = [{ id: 'c1', title: '导论', draft: '', comments: [], children: [] }]
  const fMd = new Map([['c1', '[[tablecap:t1|带底色的表]]\n\n| 指标 | 数值 |\n| --- | --- |\n| 甲 | 1 |\n\n| X |\n| --- |\n| y |']])
  const fFills = new Map([['c1', [[['', '#ffd966'], ['E7F3E7', '']], []]]])
  const fBuf = buildDocx({ title: '测试', docTitle: '测试', chapters: fCh, formatted: fMd, references: [], noteStyle: 'footnote', tableFills: fFills })
  const fXml = readZip(fBuf).read('word/document.xml').toString('utf8')
  const fShd = (fXml.match(/<w:shd w:val="clear" w:color="auto" w:fill="[0-9A-F]{6}"\/>/g) || [])
  check('DOCX 输出自定义单元格底色（w:shd，颜色规整为大写 6 位）', fXml.includes('<w:shd w:val="clear" w:color="auto" w:fill="FFD966"/>') && fXml.includes('<w:shd w:val="clear" w:color="auto" w:fill="E7F3E7"/>') && fXml.includes('<w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/>'), fShd.join(' '))
  const fNo = buildDocx({ title: '测试', docTitle: '测试', chapters: fCh, formatted: fMd, references: [], noteStyle: 'footnote' }).toString('utf8')
  check('不传 tableFills 时保持旧行为（仅表头浅灰，不含自定义底色）', !fNo.includes('FFD966') && !fNo.includes('E7F3E7'))
  // 三线表 Profile：自定义底色仍输出，未设底色的表头不再自动铺浅灰
  const fTpl = buildDocx({ title: '测试', docTitle: '测试', chapters: fCh, formatted: fMd, references: [], noteStyle: 'footnote', layout: { styleProfile: { basedOn: 'zh-journal-gb7714', tables: { style: 'three-line' } } }, tableFills: fFills })
  const fTplXml = readZip(fTpl).read('word/document.xml').toString('utf8')
  check('三线表下自定义底色仍保留', fTplXml.includes('w:fill="FFD966"') && fTplXml.includes('w:fill="E7F3E7"') && !fTplXml.includes('w:fill="F2F2F2"'), (fTplXml.match(/<w:shd[^>]*>/g) || []).join(' '))
}

// 并发导出的引用格式化不能因共享 /g 正则 lastIndex 串位（审查修复）
{
  const refs2 = [
    { key: 'k1', title: 'A', creators: [{ lastName: '张三' }], date: '2020' },
    { key: 'k2', title: 'B', creators: [{ lastName: '李四' }], date: '2021' },
  ]
  const delayed = { getCitation: async ({ itemKeys }) => { await new Promise(r => setTimeout(r, 5)); return { content: `(${itemKeys.join(',')})` } } }
  const ch2 = [{ id: 'c1', title: 'C', draft: '甲[[cite:k1]]乙[[cite:k2]]丙', children: [] }]
  const [a, b] = await Promise.all([
    formatDocument({ chapters: ch2, refs: refs2, styleKey: 'apa', zotero: delayed }),
    formatDocument({ chapters: ch2, refs: refs2, styleKey: 'apa', zotero: delayed }),
  ])
  check('并发 formatDocument 不重复 / 不漏渲染引用', a.formatted.get('c1') === '甲(k1)乙(k2)丙' && b.formatted.get('c1') === '甲(k1)乙(k2)丙', JSON.stringify([a.formatted.get('c1'), b.formatted.get('c1')]))
}

// 表格后的普通段落再出现「注：」，不能误判成紧跟表格的表注（审查修复）
{
  const pb1 = parseBlocks('| A | B |\n| --- | --- |\n| 1 | 2 |\n\n注：表注紧跟表格')
  check('紧跟表格的「注：」仍是表注', pb1.map(b => b.type).join(',') === 'table,tablenote', pb1.map(b => b.type).join(','))
  const pb2 = parseBlocks('| A | B |\n| --- | --- |\n| 1 | 2 |\n\n普通段落\n\n注：跟在普通段落后面')
  check('普通段落之后的「注：」不再被当成表注', pb2.map(b => b.type).join(',') === 'table,p,p', pb2.map(b => b.type).join(','))
}

if (fails) { console.error(`academic test failed: ${fails}`); process.exit(1) }
console.log('academic export ok')
