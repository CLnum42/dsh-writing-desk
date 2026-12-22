/**
 * 资料表格预览 · xlsx 解析单元测试（P2）。
 * 不依赖真实 Office 文件：现场拼一个 stored（无压缩）的最小 .xlsx zip 验证 parseXlsx / xlsxToText。
 */
import { parseXlsx, xlsxToText, isXlsxName } from '../src/files.js'

let total = 0
let fails = 0
function check(name, cond, extra) {
  total++
  if (cond) { console.log('ok:', name); return }
  fails++
  console.log('FAIL', name, extra !== undefined ? ':: ' + JSON.stringify(extra).slice(0, 500) : '')
}

/* ── 最小 ZIP 写入（stored，CRC32 表驱动）用于拼 xlsx ── */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1)
    t[n] = c >>> 0
  }
  return t
})()
function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function storedZip(entries) {
  const chunks = []
  const central = []
  let offset = 0
  const names = Object.keys(entries)
  for (const name of names) {
    const data = Buffer.from(entries[name], 'utf8')
    const nameBuf = Buffer.from(name, 'utf8')
    const crc = crc32(data)
    const lh = Buffer.alloc(30)
    lh.writeUInt32LE(0x04034b50, 0)
    lh.writeUInt16LE(20, 4)
    lh.writeUInt16LE(0, 6)
    lh.writeUInt16LE(0, 8)
    lh.writeUInt16LE(0, 10)
    lh.writeUInt16LE(0, 12)
    lh.writeUInt32LE(crc, 14)
    lh.writeUInt32LE(data.length, 18)
    lh.writeUInt32LE(data.length, 22)
    lh.writeUInt16LE(nameBuf.length, 26)
    lh.writeUInt16LE(0, 28)
    chunks.push(lh, nameBuf, data)
    const ch = Buffer.alloc(46)
    ch.writeUInt32LE(0x02014b50, 0)
    ch.writeUInt16LE(20, 4)
    ch.writeUInt16LE(20, 6)
    ch.writeUInt16LE(0, 8)
    ch.writeUInt16LE(0, 10)
    ch.writeUInt16LE(0, 12)
    ch.writeUInt16LE(0, 14)
    ch.writeUInt32LE(crc, 16)
    ch.writeUInt32LE(data.length, 20)
    ch.writeUInt32LE(data.length, 24)
    ch.writeUInt16LE(nameBuf.length, 28)
    ch.writeUInt16LE(0, 30)
    ch.writeUInt16LE(0, 32)
    ch.writeUInt16LE(0, 34)
    ch.writeUInt16LE(0, 36)
    ch.writeUInt32LE(0, 38)
    ch.writeUInt32LE(offset, 42)
    central.push(ch, nameBuf)
    offset += 30 + nameBuf.length + data.length
  }
  const centralBuf = Buffer.concat(central)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(0, 4)
  eocd.writeUInt16LE(0, 6)
  eocd.writeUInt16LE(names.length, 8)
  eocd.writeUInt16LE(names.length, 10)
  eocd.writeUInt32LE(centralBuf.length, 12)
  eocd.writeUInt32LE(offset, 16)
  eocd.writeUInt16LE(0, 20)
  return Buffer.concat([...chunks, centralBuf, eocd])
}

const xlsxBuf = storedZip({
  'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="实验结果" sheetId="1" r:id="rId1"/><sheet name="原始数据" sheetId="2" r:id="rId2"/></sheets></workbook>`,
  'xl/_rels/workbook.xml.rels': `<?xml version="1.0" encoding="UTF-8"?><Relationships><Relationship Id="rId1" Type="worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="worksheet" Target="worksheets/sheet2.xml"/></Relationships>`,
  'xl/sharedStrings.xml': `<?xml version="1.0" encoding="UTF-8"?><sst><si><t>指标</t></si><si><t>均值</t></si><si><t>准确率</t></si><si><t>召回率</t></si><si><t>样本 &amp; 数量</t></si></sst>`,
  'xl/worksheets/sheet1.xml': `<?xml version="1.0" encoding="UTF-8"?><worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>4</v></c></row><row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>0.92</v></c><c r="C2"><v>120</v></c></row><row r="3"><c r="A3" t="s"><v>3</v></c><c r="B3"><v>0.88</v></c><c r="C3"><v>120</v></c></row></sheetData></worksheet>`,
  'xl/worksheets/sheet2.xml': `<?xml version="1.0" encoding="UTF-8"?><worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>样本</t></is></c><c r="C1" t="inlineStr"><is><t>是否命中</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>S1</t></is></c><c r="C2" t="b"><v>1</v></c></row></sheetData></worksheet>`,
})

check('isXlsxName 识别 .xlsx（大小写均可）', isXlsxName('实验结果.xlsx') && isXlsxName('A.XLSX') && !isXlsxName('a.csv'))

const parsed = parseXlsx(xlsxBuf)
check('parseXlsx：读出 2 张工作表与中文表名', parsed.sheets.length === 2 && parsed.sheets[0].name === '实验结果' && parsed.sheets[1].name === '原始数据', parsed.sheets.map(s => s.name))
check('parseXlsx：共享字符串 + 数值 + 实体解码（样本 & 数量）正确落到单元格',
  JSON.stringify(parsed.sheets[0].rows[0]) === JSON.stringify(['指标', '均值', '样本 & 数量'])
    && JSON.stringify(parsed.sheets[0].rows[1]) === JSON.stringify(['准确率', '0.92', '120'])
    && parsed.sheets[0].rowCount === 3 && parsed.sheets[0].colCount === 3,
  parsed.sheets[0])
check('parseXlsx：第二张表 inlineStr + 跳列（B 列空）+ 布尔值 TRUE',
  JSON.stringify(parsed.sheets[1].rows[0]) === JSON.stringify(['样本', '', '是否命中'])
    && JSON.stringify(parsed.sheets[1].rows[1]) === JSON.stringify(['S1', '', 'TRUE']),
  parsed.sheets[1])
const txt = xlsxToText(parsed)
check('xlsxToText：每表一个 # 表名 + TSV 行（可用于检索 / 导入笔记）',
  txt.includes('# 实验结果') && txt.includes('指标\t均值\t样本 & 数量') && txt.includes('准确率\t0.92\t120') && txt.includes('# 原始数据') && txt.includes('S1\t\tTRUE'),
  txt)
let badErr = null
try { parseXlsx(Buffer.from('not a zip')) } catch (e) { badErr = e }
check('parseXlsx：非 zip / 损坏文件抛错（不静默返回空表）', !!badErr, badErr && badErr.message)

console.log(fails ? `\n${fails} 项失败 / 共 ${total} 项` : `\nxlsx ok（${total} 项）`)
process.exit(fails ? 1 : 0)