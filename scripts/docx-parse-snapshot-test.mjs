/**
 * DOCX 解析差异快照测试：
 * `src/files.js`（素材提取：纯文本 / 样式与编号启发式）与 `src/export-docx-import.js`（导出回导：行内标记 / 书签 / 脚注 / 引用清单）
 * 共用 `src/docx-parse.js` 的包读取、正文清理、块与表格遍历骨架，但对外输出语义各自保留。
 * 本测试锁定两种解析器在同一份代表袋 DOCX 上的完整输出，防止后续收口时无意改变任何一侧的行为。
 */
import { zipStore } from '../src/docx-xml.js'
import { parseDocx } from '../src/files.js'
import { readDocxForImport, docxBlocksToBodyMarkdown, splitDocxSections } from '../src/export-docx-import.js'

let fails = 0
let total = 0
function check(name, cond, detail) {
  total++
  if (!cond) { fails++; console.error('FAIL:', name, detail ?? '') } else console.log('ok:', name)
}

const run = (text, rPr = '') => `<w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ''}<w:t xml:space="preserve">${text}</w:t></w:r>`
const para = (inner, pPr = '') => `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ''}${inner}</w:p>`
const style = id => `<w:pStyle w:val="${id}"/>`

const stylesXml = `<w:styles>
<w:style w:type="paragraph" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/></w:style>
<w:style w:type="paragraph" w:styleId="ListBullet"><w:name w:val="List Bullet"/></w:style>
<w:style w:type="paragraph" w:styleId="ListNumber"><w:name w:val="List Number"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="2"/></w:numPr></w:style>
<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/></w:style>
</w:styles>`
const numberingXml = `<w:numbering>
<w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum>
<w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:numFmt w:val="decimal"/></w:lvl></w:abstractNum>
<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>
<w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num>
</w:numbering>`
const body = [
  para(run('测试书'), style('Title')),
  `<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:bookmarkStart w:id="0" w:name="_wd_ch_c1"/>${run('第一章 绪论')}<w:bookmarkEnd w:id="0"/></w:p>`,
  para(
    run('正文') +
    run('加粗', '<w:b/>') +
    run('斜体', '<w:i/>') +
    run('删除', '<w:strike/>') +
    run('code', '<w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/>') +
    '<w:r><w:tab/><w:br/><w:t>换行</w:t></w:r>' +
    '<w:del w:id="1" w:author="x"><w:r><w:t>删掉</w:t></w:r></w:del>' +
    '<w:ins w:id="2" w:author="x"><w:r><w:t>插入</w:t></w:r></w:ins>' +
    '<w:r><w:footnoteReference w:id="1"/></w:r>' +
    '<w:hyperlink r:id="rId1"><w:r><w:t>链接</w:t></w:r></w:hyperlink>'
  ),
  para(run('1.1 研究背景'), style('Heading2')),
  para(run('要点一'), style('ListBullet')),
  para(run('要点二'), `<w:pStyle w:val="ListBullet"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>`),
  para(run('步骤一'), `<w:pStyle w:val="ListNumber"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="2"/></w:numPr>`),
  `<w:tbl><w:tr><w:tc><w:p><w:r><w:rPr><w:b/></w:rPr><w:t>列一</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:rPr><w:b/></w:rPr><w:t>列二</w:t></w:r></w:p></w:tc></w:tr>` +
  `<w:tr><w:tc><w:p><w:r><w:t>甲段</w:t></w:r></w:p><w:p><w:r><w:t>乙|丙</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>丁</w:t></w:r></w:p></w:tc></w:tr></w:tbl>`,
  para(run('引用句子'), style('Quote')),
  para(run('参考文献'), style('Heading1')),
  para(run('文献条目')),
].join('')
const documentXml = `<?xml version="1.0" encoding="UTF-8"?><w:document><w:body>${body}</w:body></w:document>`
const meta = { schema: 'writing-desk-export@1', projectId: 'p1', projectName: '测试项目', docTitle: '测试书', format: 'docx', chapters: [{ id: 'c1', title: '第一章 绪论', depth: 0 }] }
const customXml = `<Properties><property name="wd_export_meta"><vt:lpwstr>${JSON.stringify(meta).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')}</vt:lpwstr></property></Properties>`
const footnotesXml = `<w:footnotes><w:footnote w:id="1"><w:p><w:r><w:t>脚注内容</w:t></w:r></w:p></w:footnote></w:footnotes>`
const relsXml = `<Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.com/a" TargetMode="External"/></Relationships>`
const buf = zipStore([
  { name: 'word/document.xml', data: documentXml },
  { name: 'word/styles.xml', data: stylesXml },
  { name: 'word/numbering.xml', data: numberingXml },
  { name: 'word/footnotes.xml', data: footnotesXml },
  { name: 'word/_rels/document.xml.rels', data: relsXml },
  { name: 'docProps/custom.xml', data: customXml },
])

const EXPECTED = {
  "plain": {
    "markdown": "# 测试书\n\n# 第一章 绪论\n\n正文**加粗***斜体*~~删除~~code \n换行插入链接\n\n## 1.1 研究背景\n\n要点一\n\n- 要点二\n1. 步骤一\n\n| **列一** | **列二** |\n| --- | --- |\n| 甲段<br>乙\\|丙 | 丁 |\n\n引用句子\n\n# 参考文献\n\n文献条目\n",
    "headings": [
      {
        "level": 1,
        "text": "测试书"
      },
      {
        "level": 1,
        "text": "第一章 绪论"
      },
      {
        "level": 2,
        "text": "1.1 研究背景"
      },
      {
        "level": 1,
        "text": "参考文献"
      }
    ]
  },
  "imported": {
    "meta": {
      "schema": "writing-desk-export@1",
      "exportId": "",
      "exportedAt": "",
      "projectId": "p1",
      "projectName": "测试项目",
      "docTitle": "测试书",
      "titleEn": "",
      "versionId": "",
      "format": "docx",
      "scope": "all",
      "styleKey": "",
      "noteStyle": "footnote",
      "chapterIds": [
        "c1"
      ],
      "chapters": [
        {
          "id": "c1",
          "title": "第一章 绪论",
          "depth": 0,
          "headingLevel": 1,
          "docxHeadingLevel": 1,
          "draftHash": "",
          "figures": [],
          "tables": [],
          "math": []
        }
      ]
    },
    "blocks": [
      {
        "type": "title",
        "bookmarks": [],
        "plain": "测试书",
        "level": 0
      },
      {
        "type": "heading",
        "level": 1,
        "bookmarks": [
          "_wd_ch_c1"
        ],
        "plain": "第一章 绪论",
        "md": "第一章 绪论"
      },
      {
        "type": "paragraph",
        "bookmarks": [],
        "plain": "正文加粗斜体删除code \n换行插入链接",
        "md": "正文**加粗***斜体*~~删除~~`code` \n换行插入[^1][链接](https://example.com/a)"
      },
      {
        "type": "heading",
        "level": 2,
        "bookmarks": [],
        "plain": "1.1 研究背景",
        "md": "1.1 研究背景"
      },
      {
        "type": "li",
        "listKind": "bullet",
        "bookmarks": [],
        "plain": "要点一",
        "md": "要点一"
      },
      {
        "type": "li",
        "listKind": "bullet",
        "bookmarks": [],
        "plain": "要点二",
        "md": "要点二"
      },
      {
        "type": "li",
        "listKind": "bullet",
        "bookmarks": [],
        "plain": "步骤一",
        "md": "步骤一"
      },
      {
        "type": "table",
        "md": "| 列一 | 列二 |\n| --- | --- |\n| 甲段 乙\\|丙 | 丁 |",
        "plain": "| 列一 | 列二 |\n| --- | --- |\n| 甲段 乙\\|丙 | 丁 |"
      },
      {
        "type": "quote",
        "bookmarks": [],
        "plain": "引用句子",
        "md": "引用句子"
      },
      {
        "type": "heading",
        "level": 1,
        "bookmarks": [],
        "plain": "参考文献",
        "md": "参考文献"
      },
      {
        "type": "paragraph",
        "bookmarks": [],
        "plain": "文献条目",
        "md": "文献条目"
      }
    ],
    "footnotes": [
      [
        1,
        "脚注内容"
      ]
    ],
    "endnotes": []
  },
  "bodyMd": "# 第一章 绪论\n\n正文**加粗***斜体*~~删除~~`code` \n换行插入[^1][链接](https://example.com/a)\n\n## 1.1 研究背景\n\n- 要点一\n- 要点二\n- 步骤一\n\n| 列一 | 列二 |\n| --- | --- |\n| 甲段 乙\\|丙 | 丁 |\n\n> 引用句子\n\n# 参考文献\n\n文献条目",
  "split": {
    "sections": [
      [
        "c1",
        {
          "id": "c1",
          "title": "第一章 绪论",
          "body": "正文**加粗***斜体*~~删除~~`code` \n换行插入[^1][链接](https://example.com/a)\n\n## 1.1 研究背景\n\n- 要点一\n- 要点二\n- 步骤一\n\n| 列一 | 列二 |\n| --- | --- |\n| 甲段 乙\\|丙 | 丁 |\n\n> 引用句子",
          "foundBy": "bookmark"
        }
      ]
    ],
    "warnings": []
  }
}

const plain = parseDocx(buf)
const imported = readDocxForImport(buf)
const bodyMd = docxBlocksToBodyMarkdown(imported.blocks)
const split = splitDocxSections(imported.blocks, { meta: imported.meta, targets: [{ id: 'c1', title: '第一章 绪论' }] })
const actual = {
  plain,
  imported: { meta: imported.meta, blocks: imported.blocks, footnotes: [...imported.footnotes], endnotes: [...imported.endnotes] },
  bodyMd,
  split: { sections: [...split.sections], warnings: split.warnings },
}
check('素材提取 parseDocx 与导出回导 readDocxForImport 差异快照不变', JSON.stringify(actual) === JSON.stringify(EXPECTED), JSON.stringify(actual, null, 2))
check('差异边界：素材提取保留删除后的插入内容与纯文本样式，回导额外产出书签 / 脚注 / 行内标记', plain.markdown.includes('插入链接') && !plain.markdown.includes('删掉') && imported.blocks[1].bookmarks.includes('_wd_ch_c1') && bodyMd.includes('[^1][链接](https://example.com/a)'))
check('缺少 word/document.xml 时两侧抛同一错误', (() => {
  const bad = zipStore([{ name: 'word/styles.xml', data: stylesXml }])
  const msg = fn => { try { fn(bad); return '' } catch (e) { return e.message } }
  return msg(parseDocx) === 'DOCX 缺少 word/document.xml' && msg(readDocxForImport) === 'DOCX 缺少 word/document.xml'
})())

if (fails) { console.error(`\n${fails} / ${total} 项失败`); process.exit(1) }
console.log(`\ndocx parse snapshot ok（${total} 项）`)
