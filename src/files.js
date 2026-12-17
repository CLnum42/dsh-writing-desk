import zlib from 'node:zlib'

/** Minimal ZIP reader (stored + deflate) — enough for .docx (OOXML) packages. */
export function readZip(buffer) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer)
  if (buf.length < 22) throw new Error('文件过小，不是有效的 DOCX/ZIP')
  let eocd = -1
  const minPos = Math.max(0, buf.length - 65557)
  for (let i = buf.length - 22; i >= minPos; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i
      break
    }
  }
  if (eocd < 0) throw new Error('不是有效的 ZIP（DOCX）文件')
  const count = buf.readUInt16LE(eocd + 10)
  let off = buf.readUInt32LE(eocd + 16)
  const entries = new Map()
  for (let n = 0; n < count; n++) {
    if (off + 46 > buf.length || buf.readUInt32LE(off) !== 0x02014b50) break
    const method = buf.readUInt16LE(off + 10)
    const compSize = buf.readUInt32LE(off + 20)
    const nameLen = buf.readUInt16LE(off + 28)
    const extraLen = buf.readUInt16LE(off + 30)
    const commentLen = buf.readUInt16LE(off + 32)
    const localOff = buf.readUInt32LE(off + 42)
    const name = buf.subarray(off + 46, off + 46 + nameLen).toString('utf8')
    entries.set(name, { method, compSize, localOff })
    off += 46 + nameLen + extraLen + commentLen
  }
  return {
    names: [...entries.keys()],
    has: name => entries.has(name),
    read(name) {
      const e = entries.get(name)
      if (!e) return null
      const lo = e.localOff
      if (buf.readUInt32LE(lo) !== 0x04034b50) throw new Error('ZIP 本地文件头损坏')
      const nl = buf.readUInt16LE(lo + 26)
      const el = buf.readUInt16LE(lo + 28)
      const start = lo + 30 + nl + el
      const data = buf.subarray(start, start + e.compSize)
      if (e.method === 0) return Buffer.from(data)
      if (e.method === 8) return zlib.inflateRawSync(data)
      throw new Error(`不支持的 ZIP 压缩方式: ${e.method}`)
    },
  }
}

function decodeXmlEntities(text) {
  return String(text)
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
}

function headingLevelOf(pXml) {
  const style = pXml.match(/<w:pStyle\s+w:val="([^"]+)"/)
  const val = style ? style[1] : ''
  let m = val.match(/^(?:Heading|heading|标题)\s*(\d)/)
  if (m) return Math.min(6, Number(m[1]))
  if (/^[1-6]$/.test(val)) return Number(val)
  const outline = pXml.match(/<w:outlineLvl\s+w:val="(\d)"/)
  if (outline) return Math.min(6, Number(outline[1]) + 1)
  return 0
}

/**
 * Extract editable text from a .docx buffer.
 * @returns {{ markdown: string, headings: {level:number,text:string}[] }}
 */
export function parseDocx(buffer) {
  const zip = readZip(buffer)
  const xmlBuf = zip.read('word/document.xml')
  if (!xmlBuf) throw new Error('DOCX 缺少 word/document.xml')
  const xml = xmlBuf.toString('utf8')
  const paragraphs = xml.match(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/g) || []
  const blocks = []
  const headings = []
  for (const p of paragraphs) {
    const texts = []
    const tRe = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g
    let m
    while ((m = tRe.exec(p))) texts.push(decodeXmlEntities(m[1]))
    const isTab = /<w:tab\/>/.test(p)
    let line = texts.join('')
    if (isTab &&!line) line = '\t'
    if (!line.trim()) continue
    const level = headingLevelOf(p)
    if (level > 0) {
      headings.push({ level, text: line.trim() })
      blocks.push(`${'#'.repeat(level)} ${line.trim()}`)
    } else {
      blocks.push(line.trim())
    }
  }
  return { markdown: blocks.join('\n\n'), headings }
}

export function inferKind(name = '', mime = '') {
  const lower = String(name).toLowerCase()
  if (/\.(png|jpe?g|gif|webp|bmp|svg)$/.test(lower) || /^image\//.test(mime)) return 'image'
  if (lower.endsWith('.docx') || mime.includes('wordprocessingml')) return 'docx'
  if (lower.endsWith('.md') || lower.endsWith('.markdown')) return 'markdown'
  if (lower.endsWith('.txt') || /^text\/plain/.test(mime)) return 'txt'
  if (lower.endsWith('.doc')) return 'doc'
  return 'other'
}

export function uuid() {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
}