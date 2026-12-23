/**
 * readZip（src/files.js）解包边界测试：
 * 解压炸弹（单条目 / 累计大小超限）、条目数超限、stored 条目超限、截断 / 非 ZIP 输入。
 */
import zlib from 'node:zlib'
import {
  readZip,
  ZIP_MAX_ENTRIES,
  ZIP_MAX_ENTRY_BYTES,
  ZIP_MAX_TOTAL_BYTES,
} from '../src/files.js'

let passed = 0
function check(name, cond, extra) {
  if (!cond) throw new Error('FAIL: ' + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''))
  passed++
  console.log('ok:', name)
}
function checkThrows(name, fn, pattern) {
  let error = null
  try { fn() } catch (e) { error = e }
  check(name, !!error && (!pattern || pattern.test(String(error.message || error))), error && String(error.message || error))
}

/** 最小 ZIP 构造器（stored / deflate），只写 readZip 会读取的字段。 */
function makeZip(entries) {
  const localParts = []
  const centralParts = []
  let offset = 0
  for (const e of entries) {
    const raw = Buffer.isBuffer(e.data) ? e.data : Buffer.from(e.data)
    const method = e.method ?? 0
    const comp = method === 8 ? zlib.deflateRawSync(raw) : raw
    const name = Buffer.from(e.name, 'utf8')
    const lh = Buffer.alloc(30)
    lh.writeUInt32LE(0x04034b50, 0)
    lh.writeUInt16LE(20, 4)
    lh.writeUInt16LE(method, 8)
    lh.writeUInt32LE(comp.length, 18)
    lh.writeUInt32LE(raw.length, 22)
    lh.writeUInt16LE(name.length, 26)
    localParts.push(lh, name, comp)
    const ch = Buffer.alloc(46)
    ch.writeUInt32LE(0x02014b50, 0)
    ch.writeUInt16LE(20, 4)
    ch.writeUInt16LE(20, 6)
    ch.writeUInt16LE(method, 10)
    ch.writeUInt32LE(comp.length, 20)
    ch.writeUInt32LE(raw.length, 24)
    ch.writeUInt16LE(name.length, 28)
    ch.writeUInt32LE(offset, 42)
    centralParts.push(ch, name)
    offset += lh.length + name.length + comp.length
  }
  const central = Buffer.concat(centralParts)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(entries.length, 8)
  eocd.writeUInt16LE(entries.length, 10)
  eocd.writeUInt32LE(central.length, 12)
  eocd.writeUInt32LE(offset, 16)
  return Buffer.concat([...localParts, central, eocd])
}

// 1) 正常 ZIP 仍可读（stored + deflate）
{
  const zip = makeZip([
    { name: 'word/document.xml', data: '<w:document>正文</w:document>', method: 8 },
    { name: 'mimetype', data: 'stored-entry', method: 0 },
  ])
  const r = readZip(zip)
  check('正常 ZIP：stored 与 deflate 条目按原样读出',
    r.read('word/document.xml').toString('utf8') === '<w:document>正文</w:document>' &&
    r.read('mimetype').toString('utf8') === 'stored-entry')
}

// 2) 单条目解压炸弹：deflate 后很小、解压后超上限
{
  const bomb = makeZip([{ name: 'word/document.xml', data: Buffer.alloc(300 * 1024, 65), method: 8 }])
  check('压缩炸弹包本身很小（< 5KB）', bomb.length < 5 * 1024, bomb.length)
  checkThrows('deflate 条目解压后超过单条目上限被拒', () => readZip(bomb, { maxEntryBytes: 128 * 1024 }).read('word/document.xml'), /ZIP 条目解压后过大/)
  checkThrows('默认上限下同一炸弹也被拒（单条目 64MB）',
    () => readZip(makeZip([{ name: 'word/document.xml', data: Buffer.alloc(ZIP_MAX_ENTRY_BYTES + 64 * 1024, 65), method: 8 }])).read('word/document.xml'),
    /ZIP 条目解压后过大/)
  const ok = readZip(bomb, { maxEntryBytes: 512 * 1024 })
  check('未超限时解压正常', ok.read('word/document.xml').length === 300 * 1024)
}

// 3) stored 条目超过单条目上限
{
  const zip = makeZip([{ name: 'a.bin', data: Buffer.alloc(64, 1), method: 0 }])
  checkThrows('stored 条目超过单条目上限被拒', () => readZip(zip, { maxEntryBytes: 32 }).read('a.bin'), /ZIP 条目解压后过大/)
}

// 4) 累计解压大小上限：逐条读时累计超限
{
  const mk = () => makeZip([
    { name: 'a.bin', data: Buffer.alloc(300 * 1024, 1), method: 8 },
    { name: 'b.bin', data: Buffer.alloc(300 * 1024, 2), method: 8 },
  ])
  const r = readZip(mk(), { maxEntryBytes: 512 * 1024, maxTotalBytes: 500 * 1024 })
  check('第一条累计未超限可读', r.read('a.bin').length === 300 * 1024)
  checkThrows('第二条使累计解压大小超限被拒', () => r.read('b.bin'), /ZIP 解压总大小超出上限/)
}

// 5) 条目数上限
{
  const many = [
    { name: 'a.txt', data: 'a' },
    { name: 'b.txt', data: 'b' },
    { name: 'c.txt', data: 'c' },
  ]
  checkThrows('条目数超过上限在打开时被拒', () => readZip(makeZip(many), { maxEntries: 2 }), /ZIP 条目数过多/)
  check('未超条目数上限可正常打开', readZip(makeZip(many), { maxEntries: 3 }).names.length === 3)
}

// 6) 默认上限是有限的正值（护栏：防止有人把上限调回 Infinity）
{
  check('默认上限为有限值', Number.isFinite(ZIP_MAX_ENTRIES) && Number.isFinite(ZIP_MAX_ENTRY_BYTES) && Number.isFinite(ZIP_MAX_TOTAL_BYTES) &&
    ZIP_MAX_ENTRIES <= 8192 && ZIP_MAX_ENTRY_BYTES <= 128 * 1024 * 1024 && ZIP_MAX_TOTAL_BYTES <= 256 * 1024 * 1024)
}

// 7) 截断 / 非 ZIP 输入
{
  checkThrows('过小缓冲区报文件过小', () => readZip(Buffer.from('abc')), /文件过小/)
  checkThrows('无 EOCD 的随机数据不是有效 ZIP', () => readZip(Buffer.alloc(64, 7)), /不是有效的 ZIP/)
}

console.log(`\nzip-safety ok（${passed} 项）`)