// 单测：文件来源切块（Markdown / Word）。纯 Node，不需要宿主。
// 运行：node scripts/file-sources-test.mjs
import zlib from 'node:zlib'
import { chunkMarkdown, blocksFromDocxXml, chunkDocx } from '../src/file-sources.js'

let fails = 0
let total = 0
function check(name, cond, detail) {
  total++
  if (cond) { console.log('ok   ' + name); return }
  fails++
  console.error('FAIL ' + name + (detail !== undefined ? '\n     got: ' + JSON.stringify(detail) : ''))
}

/* ───────────── Markdown ───────────── */
const md = `# 一、引言

翻译风格研究长期存在两种路径。==本研究主张把译者声音放在首位==，理由是：

- 第一条理由
- 第二条理由
  续行补一句
- 第三条理由

## 1.1 问题提出

> 引文：风格是一种选择。
> 第二行引文。

| 表格 | 列 |
| --- | --- |
| 数据 | 数据 |

\`\`\`
const code = 1
# 不是标题
\`\`\`

**这是加粗的重点句。**

---

普通段落。[链接文字](https://example.com)
`
const mk = chunkMarkdown(md)
check('md：块数（段落 + 列表 + 引用 + 加粗 + 末尾段 = 5）', mk.blocks.length === 5, mk.blocks.map(b => [b.kind, b.signal, b.text.slice(0, 12)]))
check('md：第一个块带一级标题路径', mk.blocks[0].heading === '一、引言', mk.blocks[0])
check('md：==高亮== 去掉记号、标 highlight + 黄色', mk.blocks[0].signal === 'highlight' && mk.blocks[0].color === '#ffd400' && !mk.blocks[0].text.includes('=='), mk.blocks[0])
check('md：连续列表合并成一条、缩进续行接上', mk.blocks[1].kind === 'list' && /第一条理由/.test(mk.blocks[1].text) && /第三条理由/.test(mk.blocks[1].text) && /续行补一句/.test(mk.blocks[1].text), mk.blocks[1])
check('md：列表块挂在小节路径下', mk.blocks[1].heading === '一、引言', mk.blocks[1].heading)
check('md：引用块两行合成一条、signal=quote', mk.blocks[2].kind === 'quote' && mk.blocks[2].signal === 'quote' && /第二行引文/.test(mk.blocks[2].text), mk.blocks[2])
check('md：二级标题更新路径', mk.blocks[2].heading === '一、引言 › 1.1 问题提出', mk.blocks[2].heading)
check('md：表格与代码块被跳过（无 == 表格 / code / 不是标题）', !mk.blocks.some(b => /表格|列|const code|# 不是标题/.test(b.text)), mk.blocks.map(b => b.text))
check('md：**加粗** 去记号、signal=bold', mk.blocks[3].signal === 'bold' && mk.blocks[3].text === '这是加粗的重点句。', mk.blocks[3])
check('md：链接保留文字与地址、去掉 markdown 记号', mk.blocks[4].text === '普通段落。链接文字（https://example.com）', mk.blocks[4].text)
check('md：块 id 连续 b1…bN', mk.blocks.every((b, i) => b.blockId === 'b' + (i + 1) && b.index === i + 1))
check('md：total 等于块数（未截断）', mk.total === mk.blocks.length)

const capped = chunkMarkdown(md, { maxBlocks: 2 })
check('md：maxBlocks 截断保留前 N 条、total 仍是全量', capped.blocks.length === 2 && capped.total === 5, [capped.blocks.length, capped.total])

/* ───────────── Word (document.xml) ───────────── */
const docXml = `<w:document xmlns:w="x"><w:body>
<w:p><w:pPr><w:pStyle w:val="TOC1"/></w:pPr><w:r><w:t>目录项一</w:t></w:r></w:p>
<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Chapter 1 Introduction</w:t></w:r></w:p>
<w:p><w:r><w:t xml:space="preserve">Plain paragraph one.</w:t></w:r></w:p>
<w:p><w:r><w:rPr><w:highlight w:val="yellow"/></w:rPr><w:t>The key claim of this study.</w:t></w:r></w:p>
<w:p><w:r><w:rPr><w:shd w:val="clear" w:color="auto" w:fill="5FB236"/></w:rPr><w:t>Green shaded sentence.</w:t></w:r></w:p>
<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Bold sentence here.</w:t></w:r></w:p>
<w:p><w:r><w:t>List item one</w:t></w:r><w:r><w:t> continues</w:t></w:r></w:p>
<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/></w:numPr></w:pPr><w:r><w:t>List item A</w:t></w:r></w:p>
<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/></w:numPr></w:pPr><w:r><w:t>List item B</w:t></w:r></w:p>
<w:p><w:del w:id="1"><w:r><w:delText>Deleted text should not appear</w:delText></w:r></w:del><w:r><w:t>Kept after revision.</w:t></w:r></w:p>
<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Table cell text</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
<w:p><w:commentRangeStart w:id="2"/><w:r><w:t>Anchored paragraph for the comment.</w:t></w:r><w:commentRangeEnd w:id="2"/></w:p>
<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>参考文献</w:t></w:r></w:p>
<w:p><w:r><w:t>Munday J. Introducing Translation Studies.</w:t></w:r></w:p>
<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Appendix</w:t></w:r></w:p>
<w:p><w:r><w:t>Back matter paragraph.</w:t></w:r></w:p>
</w:body></w:document>`

const commentsXml = `<w:comments xmlns:w="x">
<w:comment w:id="2" w:author="Chen"><w:p><w:r><w:t>这里需要补一个例子。</w:t></w:r></w:p></w:comment>
</w:comments>`

const dx = blocksFromDocxXml(docXml, commentsXml)
const texts = dx.blocks.map(b => b.text)
check('docx：目录项被跳过', !texts.some(t => /目录项/.test(t)), texts)
check('docx：表格不产生候选', !texts.some(t => /Table cell/.test(t)), texts)
check('docx：修订删除的文字不出现、保留文字并入同段', texts.includes('Kept after revision.') && !texts.some(t => /Deleted text/.test(t)), texts)
check('docx：参考文献小节整体跳过，下一个标题后恢复', !texts.some(t => /Introducing Translation/.test(t)) && texts.includes('Back matter paragraph.'), texts)

const plain = dx.blocks.find(b => b.text === 'Plain paragraph one.')
check('docx：普通段落小节路径 = 所在标题', plain && plain.heading === 'Chapter 1 Introduction' && plain.signal === '', plain)

const hi = dx.blocks.find(b => b.text === 'The key claim of this study.')
check('docx：w:highlight yellow → signal highlight + #ffd400', hi && hi.signal === 'highlight' && hi.color === '#ffd400', hi)

const shd = dx.blocks.find(b => b.text === 'Green shaded sentence.')
check('docx：w:shd 底色 5FB236 → #5fb236 高亮', shd && shd.signal === 'highlight' && shd.color === '#5fb236', shd)

const bold = dx.blocks.find(b => b.text === 'Bold sentence here.')
check('docx：整段加粗 → signal bold', bold && bold.signal === 'bold', bold)

const list = dx.blocks.find(b => b.kind === 'list')
check('docx：连续列表项合并成一条', list && /• List item A/.test(list.text) && /• List item B/.test(list.text), list)
check('docx：多个 run 的段落文本拼接', texts.includes('List item one continues'), texts)

const comment = dx.blocks.find(b => b.kind === 'comment')
check('docx：批注单独成条，带上被批注原段落', comment && /这里需要补一个例子。/.test(comment.text) && /Anchored paragraph for the comment\./.test(comment.text), comment)
check('docx：批注块紧跟锚点段落之前、同一小节', comment && comment.heading === 'Chapter 1 Introduction' && dx.blocks.indexOf(dx.blocks.find(b => b.kind === 'para' && /Anchored paragraph/.test(b.text))) === dx.blocks.indexOf(comment) + 1, dx.blocks.map(b => b.kind))

/* ───────────── chunkDocx：手搓一个 stored 方式的最小 zip ───────────── */
function crc32(buf) {
  let c
  let crc = 0xffffffff
  for (let i = 0; i < buf.length; i++) {
    c = (crc ^ buf[i]) & 0xff
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    crc = (crc >>> 8) ^ c
  }
  return (crc ^ 0xffffffff) >>> 0
}
function makeZip(files) {
  const locals = []
  const centrals = []
  let offset = 0
  for (const [name, content] of Object.entries(files)) {
    const nameBuf = Buffer.from(name, 'utf8')
    const data = Buffer.from(content, 'utf8')
    const crc = crc32(data)
    const local = Buffer.alloc(30 + nameBuf.length)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0, 6)
    local.writeUInt16LE(0, 8) // stored
    local.writeUInt16LE(0, 10)
    local.writeUInt16LE(0, 12)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(data.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(nameBuf.length, 26)
    local.writeUInt16LE(0, 28)
    nameBuf.copy(local, 30)
    locals.push(local, data)

    const central = Buffer.alloc(46 + nameBuf.length)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(0, 8)
    central.writeUInt16LE(0, 10) // stored
    central.writeUInt16LE(0, 12)
    central.writeUInt16LE(0, 14)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(data.length, 20)
    central.writeUInt32LE(data.length, 24)
    central.writeUInt16LE(nameBuf.length, 28)
    central.writeUInt32LE(offset, 42)
    nameBuf.copy(central, 46)
    centrals.push(central)
    offset += 30 + nameBuf.length + data.length
  }
  const centralBuf = Buffer.concat(centrals)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(centrals.length, 8)
  eocd.writeUInt16LE(centrals.length, 10)
  eocd.writeUInt32LE(centralBuf.length, 12)
  eocd.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, centralBuf, eocd])
}

const zipBuf = makeZip({ 'word/document.xml': docXml, 'word/comments.xml': commentsXml })
const dz = chunkDocx(zipBuf)
check('chunkDocx：读出 document.xml 并切块（与块函数一致）', dz.blocks.length === dx.blocks.length && dz.blocks.some(b => b.text === 'Plain paragraph one.'), dz.blocks.length)
check('chunkDocx：comments.xml 一起读入', dz.blocks.some(b => b.kind === 'comment' && /这里需要补一个例子。/.test(b.text)))
const noComments = chunkDocx(makeZip({ 'word/document.xml': docXml }))
check('chunkDocx：没有 comments.xml 时正文照常切块', noComments.blocks.some(b => b.text === 'Plain paragraph one.'))
check('chunkDocx：缺少 document.xml 报错', (() => { try { chunkDocx(makeZip({ 'x.txt': 'a' })); return false } catch (e) { return /document\.xml/.test(e.message) } })())

console.log(`\n${total - fails}/${total} 通过`)
if (fails) { console.error(`\n${fails} 项失败`); process.exit(1) }