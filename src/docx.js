import { flattenOutline } from './outline.js'

/* ───────────────────────── Markdown 构建 ───────────────────────── */

export function buildMarkdown({ title, docTitle, chapters, formatted, references }) {
  const blocks = []
  // 整书导出把题名放在最前面，章节标题整体降一级（## 起）；节选 / 单章导出没有题名，章节从 # 起。
  if (docTitle) blocks.push(`# ${docTitle}`)
  const base = docTitle ? 2 : 1
  for (const { node, depth } of flattenOutline(chapters || [])) {
    const level = Math.min(6, depth + base)
    blocks.push(`${'#'.repeat(level)} ${node.title}`)
    const body = String(formatted.get(node.id) || node.draft || '').trim()
    if (body) blocks.push(body)
  }
  if (references && references.length) {
    blocks.push('# 参考文献')
    blocks.push(references.join('\n\n'))
  }
  return blocks.join('\n\n') + '\n'
}

/* ───────────────────────── 行内解析 ───────────────────────── */

/**
 * Parse inline markdown into styled runs.
 * @returns {{text:string, bold?:boolean, italic?:boolean, code?:boolean, strike?:boolean}[]}
 */
export function parseInline(text) {
  const runs = []
  const src = String(text || '')
  const re = /\*\*([^*]+)\*\*|__([^_]+)__|\*([^*\n]+)\*|_([^_\n]+)_|`([^`]+)`|~~([^~]+)~~|\[([^\]]+)\]\(([^)]+)\)/g
  let last = 0
  let m
  while ((m = re.exec(src))) {
    if (m.index > last) runs.push({ text: src.slice(last, m.index) })
    if (m[1] !== undefined || m[2] !== undefined) runs.push({ text: m[1] ?? m[2], bold: true })
    else if (m[3] !== undefined || m[4] !== undefined) runs.push({ text: m[3] ?? m[4], italic: true })
    else if (m[5] !== undefined) runs.push({ text: m[5], code: true })
    else if (m[6] !== undefined) runs.push({ text: m[6], strike: true })
    else if (m[7] !== undefined) runs.push({ text: m[7] })
    last = m.index + m[0].length
  }
  if (last < src.length) runs.push({ text: src.slice(last) })
  return runs.length ? runs : [{ text: src }]
}

/** Parse block markdown into a simple block list for DOCX rendering. */
export function parseBlocks(markdown) {
  const lines = String(markdown || '').replace(/\r\n?/g, '\n').split('\n')
  const blocks = []
  let i = 0
  let para = []
  const flush = () => {
    if (para.length) {
      blocks.push({ type: 'p', text: para.join('\n') })
      para = []
    }
  }
  while (i < lines.length) {
    const line = lines[i]
    const heading = line.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/)
    if (heading) {
      flush()
      blocks.push({ type: 'h', level: heading[1].length, text: heading[2] })
      i++
      continue
    }
    if (/^\s*(```|~~~)/.test(line)) {
      flush()
      const fence = line.trim().slice(0, 3)
      const code = []
      i++
      while (i < lines.length && !lines[i].trim().startsWith(fence)) {
        code.push(lines[i])
        i++
      }
      i++ // closing fence
      blocks.push({ type: 'code', text: code.join('\n') })
      continue
    }
    if (/^\s*$/.test(line)) {
      flush()
      i++
      continue
    }
    if (/^\s*([-*_])\1{2,}\s*$/.test(line)) {
      flush()
      i++
      continue
    }
    const quote = line.match(/^\s*>\s?(.*)$/)
    if (quote) {
      flush()
      const buf = [quote[1]]
      i++
      while (i < lines.length) {
        const q2 = lines[i].match(/^\s*>\s?(.*)$/)
        if (!q2) break
        buf.push(q2[1])
        i++
      }
      blocks.push({ type: 'quote', text: buf.join('\n') })
      continue
    }
    const bullet = line.match(/^\s*[-*+]\s+(.*)$/)
    if (bullet) {
      flush()
      blocks.push({ type: 'li', ordered: false, text: bullet[1] })
      i++
      continue
    }
    const ordered = line.match(/^\s*(\d+)[.)]\s+(.*)$/)
    if (ordered) {
      flush()
      blocks.push({ type: 'li', ordered: true, index: Number(ordered[1]), text: ordered[2] })
      i++
      continue
    }
    para.push(line.trim())
    i++
  }
  flush()
  return blocks
}

/* ───────────────────────── DOCX 生成 ───────────────────────── */

function escXml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function runsXml(text, base = {}) {
  return parseInline(text)
    .map(r => {
      const bold = r.bold || base.bold
      const italic = r.italic || base.italic
      const code = r.code
      const strike = r.strike
      return (
        '<w:r><w:rPr>' +
        `<w:rFonts w:ascii="${code ? 'Consolas' : 'Calibri'}" w:hAnsi="${code ? 'Consolas' : 'Calibri'}" w:eastAsia="宋体"/>` +
        (bold ? '<w:b/>' : '') +
        (italic ? '<w:i/>' : '') +
        (strike ? '<w:strike/>' : '') +
        (code ? '<w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/>' : '') +
        (base.size ? `<w:sz w:val="${base.size}"/><w:szCs w:val="${base.size}"/>` : '') +
        (base.color ? `<w:color w:val="${base.color}"/>` : '') +
        '</w:rPr>' +
        `<w:t xml:space="preserve">${escXml(r.text)}</w:t></w:r>`
      )
    })
    .join('')
}

function pXml(inner, opts = {}) {
  const pPr = []
  if (opts.style) pPr.push(`<w:pStyle w:val="${opts.style}"/>`)
  if (opts.indentLeft) pPr.push(`<w:ind w:left="${opts.indentLeft}"/>`)
  if (opts.align) pPr.push(`<w:jc w:val="${opts.align}"/>`)
  if (opts.spacing) pPr.push(opts.spacing)
  return `<w:p>${pPr.length ? `<w:pPr>${pPr.join('')}</w:pPr>` : ''}${inner}</w:p>`
}

function lineBreakRuns(text) {
  const parts = String(text).split('\n')
  const out = []
  parts.forEach((part, idx) => {
    if (idx > 0) out.push('<w:r><w:br/></w:r>')
    out.push(runsXml(part))
  })
  return out.join('')
}

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'

function stylesXml() {
  const heading = n => {
    const sizes = { 1: 32, 2: 28, 3: 26, 4: 24, 5: 22, 6: 22 }
    return `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="120"/><w:outlineLvl w:val="${n - 1}"/></w:pPr><w:rPr><w:b/><w:sz w:val="${sizes[n]}"/><w:szCs w:val="${sizes[n]}"/></w:rPr></w:style>`
  }
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="${W_NS}">
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="宋体" w:cs="Times New Roman"/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="360" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:jc w:val="center"/><w:spacing w:before="240" w:after="360"/></w:pPr><w:rPr><w:b/><w:sz w:val="40"/><w:szCs w:val="40"/></w:rPr></w:style>
${[1, 2, 3, 4, 5, 6].map(heading).join('\n')}
<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:ind w:left="720"/><w:jc w:val="both"/></w:pPr><w:rPr><w:i/><w:color w:val="595959"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:ind w:left="720"/></w:pPr></w:style>
</w:styles>`
}

function documentXml({ title, chapters, formatted, references }) {
  const body = []
  if (title) {
    body.push(pXml(runsXml(title, { bold: true, size: 40 }), { style: 'Title' }))
  }
  for (const { node, depth } of flattenOutline(chapters || [])) {
    const level = Math.min(6, depth + 1)
    body.push(pXml(runsXml(node.title), { style: `Heading${level}` }))
    const md = String(formatted.get(node.id) ?? node.draft ?? '').trim()
    if (!md) continue
    for (const block of parseBlocks(md)) {
      if (block.type === 'h') {
        const lv = Math.min(6, block.level)
        body.push(pXml(runsXml(block.text), { style: `Heading${lv}` }))
      } else if (block.type === 'quote') {
        body.push(pXml(lineBreakRuns(block.text), { style: 'Quote' }))
      } else if (block.type === 'li') {
        const prefix = block.ordered ? `${block.index}. ` : '• '
        body.push(pXml(runsXml(prefix + block.text), { style: 'ListParagraph' }))
      } else if (block.type === 'code') {
        for (const line of block.text.split('\n')) {
          body.push(pXml(runsXml('`' + (line || ' ') + '`'), { style: 'Normal' }))
        }
      } else {
        body.push(pXml(lineBreakRuns(block.text), { style: 'Normal', align: 'both' }))
      }
    }
  }
  if (references && references.length) {
    body.push(pXml(runsXml('参考文献'), { style: 'Heading1' }))
    for (const ref of references) {
      body.push(pXml(runsXml(ref), { style: 'Normal' }))
    }
  }
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="${W_NS}" xmlns:r="${R_NS}"><w:body>${body.join('')}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`
}

/* zip (store method) */
const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function zipStore(files) {
  const chunks = []
  const central = []
  let offset = 0
  for (const f of files) {
    const nameBuf = Buffer.from(f.name, 'utf8')
    const data = Buffer.isBuffer(f.data) ? f.data : Buffer.from(f.data, 'utf8')
    const crc = crc32(data)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x0800, 6)
    local.writeUInt16LE(0, 8)
    local.writeUInt16LE(0, 10)
    local.writeUInt16LE(0, 12)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(data.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(nameBuf.length, 26)
    local.writeUInt16LE(0, 28)
    chunks.push(local, nameBuf, data)

    const cd = Buffer.alloc(46)
    cd.writeUInt32LE(0x02014b50, 0)
    cd.writeUInt16LE(20, 4)
    cd.writeUInt16LE(20, 6)
    cd.writeUInt16LE(0x0800, 8)
    cd.writeUInt16LE(0, 10)
    cd.writeUInt16LE(0, 12)
    cd.writeUInt16LE(0, 14)
    cd.writeUInt32LE(crc, 16)
    cd.writeUInt32LE(data.length, 20)
    cd.writeUInt32LE(data.length, 24)
    cd.writeUInt16LE(nameBuf.length, 28)
    cd.writeUInt16LE(0, 30)
    cd.writeUInt16LE(0, 32)
    cd.writeUInt16LE(0, 34)
    cd.writeUInt16LE(0, 36)
    cd.writeUInt32LE(0, 38)
    cd.writeUInt32LE(offset, 42)
    central.push(cd, nameBuf)
    offset += local.length + nameBuf.length + data.length
  }
  const centralBuf = Buffer.concat(central)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(0, 4)
  eocd.writeUInt16LE(0, 6)
  eocd.writeUInt16LE(files.length, 8)
  eocd.writeUInt16LE(files.length, 10)
  eocd.writeUInt32LE(centralBuf.length, 12)
  eocd.writeUInt32LE(offset, 16)
  eocd.writeUInt16LE(0, 20)
  return Buffer.concat([...chunks, centralBuf, eocd])
}

export function buildDocx({ title, chapters, formatted, references }) {
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`
  const docRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`
  return zipStore([
    { name: '[Content_Types].xml', data: contentTypes },
    { name: '_rels/.rels', data: rels },
    { name: 'word/document.xml', data: documentXml({ title, chapters, formatted, references }) },
    { name: 'word/styles.xml', data: stylesXml() },
    { name: 'word/_rels/document.xml.rels', data: docRels },
  ])
}