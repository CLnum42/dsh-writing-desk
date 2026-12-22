import zlib from 'node:zlib'
import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { config } from './config.js'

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

/* ───────────────────────── DOCX → Markdown ───────────────────────── */

const DOCX_HIGHLIGHT = {} // kept for compatibility with older callers (not used here)

function parseDocxStyles(stylesXml) {
  const map = new Map()
  const re = /<w:style\b([^>]*)>([\s\S]*?)<\/w:style>/g
  let m
  while ((m = re.exec(String(stylesXml || '')))) {
    const id = (m[1].match(/w:styleId="([^"]+)"/) || [])[1]
    if (!id) continue
    const body = m[2]
    const name = (body.match(/<w:name\s+w:val="([^"]*)"/) || [])[1] || ''
    const basedOn = (body.match(/<w:basedOn\s+w:val="([^"]*)"/) || [])[1] || ''
    const pPr = (body.match(/<w:pPr\b[^>]*>[\s\S]*?<\/w:pPr>/) || [''])[0]
    const outline = pPr.match(/<w:outlineLvl\s+w:val="(\d+)"/)
    const numPr = pPr.match(/<w:numPr\b[^>]*>[\s\S]*?<\/w:numPr>/)
    const numId = numPr ? (numPr[0].match(/<w:numId\s+w:val="(\d+)"/) || [])[1] : null
    const ilvl = numPr ? (numPr[0].match(/<w:ilvl\s+w:val="(\d+)"/) || [])[1] : null
    const rPr = (body.match(/<w:rPr\b[^>]*>[\s\S]*?<\/w:rPr>/) || [''])[0]
    const sz = Number((rPr.match(/<w:sz\s+w:val="(\d+)"/) || [])[1] || 0)
    map.set(id, {
      id,
      name,
      basedOn,
      outlineLvl: outline ? Number(outline[1]) : null,
      numPr: numId !== null ? { numId: Number(numId), ilvl: Number(ilvl || 0) } : null,
      sz,
    })
  }
  return map
}

function resolveDocxStyle(id, styles) {
  const chain = []
  let cur = id ? styles.get(id) : null
  let guard = 0
  while (cur && guard++ < 8) {
    chain.push(cur)
    cur = cur.basedOn ? styles.get(cur.basedOn) : null
  }
  const direct = chain[0] || null
  const own = chain.map(c => c.name).filter(Boolean)
  const names = own.length ? own : []
  let numPr = null
  for (const c of chain) { if (c.numPr) { numPr = c.numPr; break } }
  let outlineLvl = null
  for (const c of chain) { if (c.outlineLvl !== null && c.outlineLvl !== undefined) { outlineLvl = c.outlineLvl; break } }
  const sz = chain.reduce((acc, c) => acc || c.sz || 0, 0)
  return { id: id || '', name: direct ? direct.name : '', names, numPr, outlineLvl, sz }
}

function parseDocxNumbering(numberingXml) {
  const abstractFmts = new Map()
  const numToAbstract = new Map()
  const absRe = /<w:abstractNum\b[^>]*w:abstractNumId="(\d+)"[^>]*>([\s\S]*?)<\/w:abstractNum>/g
  let m
  while ((m = absRe.exec(String(numberingXml || '')))) {
    const levels = new Map()
    const lvlRe = /<w:lvl\b[^>]*w:ilvl="(\d+)"[^>]*>([\s\S]*?)<\/w:lvl>/g
    let lm
    while ((lm = lvlRe.exec(m[2]))) {
      const fmt = (lm[2].match(/<w:numFmt\s+w:val="([^"]+)"/) || [])[1] || ''
      levels.set(Number(lm[1]), fmt)
    }
    abstractFmts.set(m[1], levels)
  }
  const numRe = /<w:num\b[^>]*w:numId="(\d+)"[^>]*>([\s\S]*?)<\/w:num>/g
  while ((m = numRe.exec(String(numberingXml || '')))) {
    const abs = (m[2].match(/<w:abstractNumId\s+w:val="(\d+)"/) || [])[1]
    if (abs !== undefined) numToAbstract.set(m[1], abs)
  }
  return (numId, ilvl = 0) => {
    const abs = numToAbstract.get(String(numId))
    const levels = abs !== undefined ? abstractFmts.get(abs) : null
    if (!levels) return ''
    return levels.get(Number(ilvl)) || levels.get(0) || ''
  }
}

function docxBoolProp(rPr, tag) {
  const re = new RegExp(`<w:${tag}(?:\\s+w:val="([^"]*)")?\\s*\\/>`)
  const m = String(rPr || '').match(re)
  if (!m) return false
  const v = (m[1] || '').toLowerCase()
  return !(v === '0' || v === 'false' || v === 'off')
}

function wrapMarkdownRun(text, { bold, italic, strike }) {
  if (!text) return ''
  const lead = (text.match(/^\s*/) || [''])[0]
  const trail = (text.match(/\s*$/) || [''])[0]
  let core = text.slice(lead.length, text.length - trail.length)
  if (!core) return text
  if (italic) core = '*' + core + '*'
  if (strike) core = '~~' + core + '~~'
  if (bold) core = '**' + core + '**'
  return lead + core + trail
}

function docxRuns(pXml) {
  const runs = (pXml.match(/<w:r\b[^>]*>[\s\S]*?<\/w:r>/g) || []).map(run => {
    const rPr = (run.match(/<w:rPr\b[^>]*>[\s\S]*?<\/w:rPr>/) || [''])[0]
    const flags = {
      bold: docxBoolProp(rPr, 'b'),
      italic: docxBoolProp(rPr, 'i'),
      strike: docxBoolProp(rPr, 'strike'),
    }
    const sizeMatch = rPr.match(/<w:sz\s+w:val="(\d+)"/)
    const size = sizeMatch ? Number(sizeMatch[1]) : 0
    let text = ''
    const tRe = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>|<w:tab\s*\/>|<w:br\b[^>]*\/>|<w:cr\s*\/>/g
    let tm
    while ((tm = tRe.exec(run))) {
      if (tm[1] !== undefined) text += decodeXmlEntities(tm[1])
      else if (/^<w:tab/.test(tm[0])) text += ' '
      else text += '\n'
    }
    return { text, flags, size }
  }).filter(r => r.text)
  const md = runs.map(r => wrapMarkdownRun(r.text, r.flags)).join('')
  const plain = runs.map(r => r.text).join('')
  let boldChars = 0
  let totalChars = 0
  let maxSize = 0
  for (const r of runs) {
    const n = r.text.replace(/\s+/g, '').length
    totalChars += n
    if (r.flags.bold) boldChars += n
    if (r.size > maxSize) maxSize = r.size
  }
  return { md, plain, maxSize, allBold: totalChars > 0 && boldChars / totalChars >= 0.85 }
}

function parseDocxParagraph(pXml, ctx, opts = {}) {
  const pPr = (pXml.match(/<w:pPr\b[^>]*>[\s\S]*?<\/w:pPr>/) || [''])[0]
  const pStyleId = pPr ? ((pPr.match(/<w:pStyle\s+w:val="([^"]+)"/) || [])[1] || '') : ''
  const style = resolveDocxStyle(pStyleId, ctx.styles)
  const runs = docxRuns(pXml)
  const plain = runs.plain.replace(/\u00a0/g, ' ').replace(/[ \t]+$/g, '').trim()
  if (!plain) return { type: 'empty', md: '' }

  const names = style.names.join(' | ').toLowerCase()
  const isToc = /toc\s*\d/.test(names) || /<w:instrText[^>]*>\s*TOC\b/i.test(pXml)
  if (isToc) return { type: 'empty', md: '' }

  // 列表：pPr 直接 numPr 优先，其次样式继承的 numPr
  const numPrXml = pPr.match(/<w:numPr\b[^>]*>[\s\S]*?<\/w:numPr>/)
  let numId = style.numPr ? style.numPr.numId : null
  let ilvl = style.numPr ? style.numPr.ilvl : 0
  if (numPrXml) {
    const nid = numPrXml[0].match(/<w:numId\s+w:val="(\d+)"/)
    const ilv = numPrXml[0].match(/<w:ilvl\s+w:val="(\d+)"/)
    if (nid) numId = Number(nid[1])
    if (ilv) ilvl = Number(ilv[1])
  }
  const fmt = numId ? ctx.numbering(numId, ilvl) : ''
  let listKind = ''
  if (numId && numId !== 0) {
    if (/list bullet|项目符号/.test(names)) listKind = 'bullet'
    else if (/list number|编号/.test(names)) listKind = 'ordered'
    else if (/bullet|none/.test(String(fmt).toLowerCase())) listKind = 'bullet'
    else if (/decimal|number|letter|roman|chinese|legal/i.test(String(fmt))) listKind = 'ordered'
    else if (numPrXml) listKind = 'bullet'
  }
  const isList = !!listKind && !opts.noList

  // 标题：显式样式 / 大纲级别优先；没有样式时按加粗、字号、段底边线推断（很多讲义是手工排版）
  let level = 0
  if (!opts.noHeading) {
    for (const nm of style.names) {
      const hm = String(nm).match(/^(?:heading|标题)\s*(\d)/i)
      if (hm) { level = Math.min(6, Number(hm[1])); break }
      if (/^title$/i.test(String(nm)) || /^标题$/.test(String(nm))) { level = 1; break }
    }
    if (!level) {
      const ol = pPr.match(/<w:outlineLvl\s+w:val="(\d+)"/)
      const ov = ol ? Number(ol[1]) : style.outlineLvl
      if (ov !== null && ov !== undefined && ov >= 0 && ov < 9) level = Math.min(6, ov + 1)
    }
    if (!level && !isList) {
      const keepNext = /<w:keepNext(?:\s+w:val="(?:1|true|on)")?\s*\/>/.test(pPr)
      const hasBottomBorder = /<w:pBdr\b[^>]*>[\s\S]*?<w:bottom\b/.test(pPr)
      if (runs.maxSize >= 32) level = 1
      else if (hasBottomBorder && runs.allBold) level = 2
      else if (keepNext && runs.allBold && runs.maxSize >= 22) level = 3
      else if (ctx.firstContent && runs.allBold && runs.maxSize >= 24 && plain.length <= 80) level = 1
    }
  }

  if (level > 0 && !opts.noHeading) {
    return { type: 'h', level, md: `${'#'.repeat(level)} ${plain}`, plain }
  }
  if (isList) {
    const indent = '  '.repeat(Math.max(0, Math.min(ilvl, 4)))
    let prefix = '-'
    if (listKind === 'ordered') {
      const key = `${numId}:${ilvl}`
      const n = (ctx.listCounters.get(key) || 0) + 1
      ctx.listCounters.set(key, n)
      prefix = `${n}.`
    }
    return { type: 'list', md: `${indent}${prefix} ${runs.md.trim()}`, plain }
  }
  return { type: 'p', md: runs.md.trim(), plain }
}

function docxTableToMarkdown(tblXml, ctx) {
  const CELL_SEP = '\u2029'
  const rows = (tblXml.match(/<w:tr\b[^>]*>[\s\S]*?<\/w:tr>/g) || []).map(tr =>
    (tr.match(/<w:tc\b[^>]*>[\s\S]*?<\/w:tc>/g) || []).map(tc => {
      const paras = (tc.match(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/g) || [])
        .map(pp => parseDocxParagraph(pp, ctx, { noHeading: true, noList: true }).md.trim())
        .filter(Boolean)
      return paras.join(CELL_SEP).replace(/\|/g, '\\|').replace(/\r?\n+/g, ' ')
    })
  ).filter(r => r.length)
  if (!rows.length) return ''
  const cols = Math.max(...rows.map(r => r.length))
  // 单格 / 单列 / 单行的表格通常是排版用的提示框或双栏布局，还原成普通段落，不硬转成表
  if (rows.length < 2 || cols < 2) {
    return rows.flat().map(c => c.split(CELL_SEP).filter(Boolean).join('\n\n')).filter(Boolean).join('\n\n')
  }
  const norm = r => [...r, ...Array(Math.max(0, cols - r.length)).fill('')]
  const cellText = c => c.split(CELL_SEP).filter(Boolean).join('<br>')
  const lines = [
    `| ${norm(rows[0]).map(cellText).join(' | ')} |`,
    `| ${Array(cols).fill('---').join(' | ')} |`,
    ...rows.slice(1).map(r => `| ${norm(r).map(cellText).join(' | ')} |`),
  ]
  return lines.join('\n')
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
  const stylesXml = zip.has('word/styles.xml') ? zip.read('word/styles.xml').toString('utf8') : ''
  const numberingXml = zip.has('word/numbering.xml') ? zip.read('word/numbering.xml').toString('utf8') : ''
  const styles = parseDocxStyles(stylesXml)
  const numbering = parseDocxNumbering(numberingXml)
  const bodyMatch = xml.match(/<w:body\b[^>]*>([\s\S]*)<\/w:body>/)
  const body = bodyMatch ? bodyMatch[1] : xml
  // 修订：去掉被删除的内容（保留 <w:ins> = 接受修订后的结果）
  const cleaned = body.replace(/<w:del\b[^>]*>[\s\S]*?<\/w:del>/g, '')
  const ctx = { styles, numbering, firstContent: true, listCounters: new Map() }
  const blocks = []
  const headings = []
  const tokenRe = /<w:tbl\b[^>]*>[\s\S]*?<\/w:tbl>|<w:p\b[^>]*>[\s\S]*?<\/w:p>/g
  let m
  while ((m = tokenRe.exec(cleaned))) {
    const token = m[0]
    if (/^<w:tbl\b/.test(token)) {
      const md = docxTableToMarkdown(token, ctx)
      if (md) {
        ctx.listCounters = new Map()
        ctx.firstContent = false
        blocks.push({ type: 'table', md })
      }
      continue
    }
    const item = parseDocxParagraph(token, ctx)
    if (item.type === 'empty') continue
    ctx.firstContent = false
    if (item.type === 'h') {
      const clean = item.md.replace(/^#+\s*/, '').trim()
      if (clean) {
        headings.push({ level: item.level, text: clean })
        ctx.listCounters = new Map()
        blocks.push({ type: 'h', md: item.md })
      }
    } else if (item.type === 'list') {
      if (blocks.length && blocks[blocks.length - 1].type === 'list') {
        blocks[blocks.length - 1].md += '\n' + item.md
      } else {
        blocks.push({ type: 'list', md: item.md })
      }
    } else {
      ctx.listCounters = new Map()
      blocks.push({ type: 'p', md: item.md })
    }
  }
  const markdown = blocks.map(b => b.md).filter(Boolean).join('\n\n').replace(/\n{3,}/g, '\n\n').trim()
  return { markdown: markdown ? markdown + '\n' : '', headings }
}

export function inferKind(name = '', mime = '') {
  const lower = String(name).toLowerCase()
  const m = String(mime || '').toLowerCase()
  if (/\.(png|jpe?g|gif|webp|bmp|svg|heic|tiff?)$/.test(lower) || /^image\//.test(m)) return 'image'
  if (/\.(mp3|wav|m4a|aac|flac|ogg|oga|opus|wma|aiff?)$/.test(lower) || /^audio\//.test(m)) return 'audio'
  if (/\.(mp4|m4v|mov|webm|mkv|avi|wmv|flv|mpg|mpeg|3gp)$/.test(lower) || /^video\//.test(m)) return 'video'
  if (lower.endsWith('.pdf') || m.includes('pdf')) return 'pdf'
  if (lower.endsWith('.docx') || m.includes('wordprocessingml')) return 'docx'
  if (lower.endsWith('.md') || lower.endsWith('.markdown')) return 'markdown'
  if (/\.(txt|csv|tsv|json|log)$/.test(lower) || /^text\/plain/.test(m)) return 'txt'
  if (lower.endsWith('.doc')) return 'doc'
  return 'other'
}

const MIME_BY_EXT = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
  '.bmp': 'image/bmp', '.svg': 'image/svg+xml', '.heic': 'image/heic', '.tif': 'image/tiff', '.tiff': 'image/tiff',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.flac': 'audio/flac',
  '.ogg': 'audio/ogg', '.oga': 'audio/ogg', '.opus': 'audio/ogg', '.aiff': 'audio/aiff', '.aif': 'audio/aiff',
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.mkv': 'video/x-matroska',
  '.avi': 'video/x-msvideo', '.wmv': 'video/x-ms-wmv', '.flv': 'video/x-flv', '.mpg': 'video/mpeg', '.mpeg': 'video/mpeg',
  '.pdf': 'application/pdf',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.doc': 'application/msword',
  '.md': 'text/markdown; charset=utf-8', '.markdown': 'text/markdown; charset=utf-8',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.txt': 'text/plain; charset=utf-8', '.csv': 'text/csv; charset=utf-8', '.tsv': 'text/tab-separated-values; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.log': 'text/plain; charset=utf-8',
}

export function inferMime(name = '', mime = '') {
  const given = String(mime || '').trim()
  const ext = path.extname(String(name || '')).toLowerCase()
  const byExt = MIME_BY_EXT[ext] || ''
  // 扩展名映射优先：上传端上报的 mime 只用于没有扩展名的文件（例如剪贴板粘贴的图片），
  // 不信任「.png 却声称 text/html」这类伪造。
  if (byExt) return byExt
  return given || 'application/octet-stream'
}

/**
 * 原生内联允许的 MIME（fileRaw 用）：只白名单常见图片 / 音视频 / PDF / 纯文本；
 * SVG、HTML、XML 等可执行脚本的主动类型一律降级为附件下载（application/octet-stream + attachment）。
 */
const INLINE_SAFE_BASES = new Set([
  'image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/bmp', 'image/heic', 'image/tiff',
  'audio/mpeg', 'audio/wav', 'audio/mp4', 'audio/aac', 'audio/flac', 'audio/ogg', 'audio/aiff',
  'video/mp4', 'video/quicktime', 'video/webm', 'video/x-matroska', 'video/x-msvideo', 'video/x-ms-wmv', 'video/x-flv', 'video/mpeg',
  'application/pdf',
  'text/plain', 'text/markdown', 'text/csv', 'text/tab-separated-values', 'application/json',
])

/** 决定 fileRaw 的响应头：白名单类型内联返回原 MIME，其余强制二进制下载。 */
export function inlineSafeMime(rec) {
  const raw = inferMime((rec && (rec.name || rec.storedName)) || '', (rec && rec.mime) || '')
  const base = raw.split(';')[0].trim().toLowerCase()
  if (INLINE_SAFE_BASES.has(base)) return { type: raw, inline: true }
  return { type: 'application/octet-stream', inline: false }
}

export function isTextExtractable(kind) {
  return kind === 'docx' || kind === 'markdown' || kind === 'txt' || kind === 'pdf'
}

function findPdftotext() {
  const candidates = [
    config.pdftotextPath,
    '/opt/homebrew/bin/pdftotext',
    '/usr/local/bin/pdftotext',
    '/usr/bin/pdftotext',
  ].filter(Boolean)
  for (const c of candidates) {
    try {
      if (c !== 'pdftotext' && fs.existsSync(c)) return c
    } catch { /* ignore */ }
  }
  return 'pdftotext'
}

/** Extract text from a PDF on disk using poppler's pdftotext (when available). */
export function extractPdfText(filePath, { timeoutMs = 30000, maxBuffer = 64 * 1024 * 1024 } = {}) {
  return new Promise(resolve => {
    if (config.disablePdftotext) return resolve('')
    const bin = findPdftotext()
    execFile(
      bin,
      ['-layout', '-enc', 'UTF-8', filePath, '-'],
      { timeout: timeoutMs, maxBuffer, encoding: 'utf8' },
      (error, stdout) => {
        if (error) return resolve('')
        resolve(String(stdout || '').replace(/\f/g, '\n\n').trim())
      },
    )
  })
}

export function uuid() {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
}
/* ── XLSX（OOXML 表格）解析：资料页签表格预览 + 数据表抽文字（P2） ── */

export function isXlsxName(name = '') {
  return /\.xlsx$/i.test(String(name || '').trim())
}

function xlsxColIndex(letters) {
  let n = 0
  for (const ch of String(letters || '').toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64)
  return Math.max(0, n - 1)
}

/**
 * 解析 .xlsx：只用已有 readZip（sharedStrings + workbook + 每张表 XML），不引第三方依赖。
 * 限制：最多 4 张表、每表 200 行 × 40 列（超出部分截断并标 truncated）。
 * 返回 { sheets: [{ name, rows: string[][], rowCount, colCount, truncated }] }。
 */
export function parseXlsx(buffer) {
  const zip = readZip(buffer)
  const sharedXml = zip.has('xl/sharedStrings.xml') ? zip.read('xl/sharedStrings.xml').toString('utf8') : ''
  const shared = []
  if (sharedXml) {
    const siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/g
    let m
    while ((m = siRe.exec(sharedXml))) {
      let text = ''
      const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/g
      let tm
      while ((tm = tRe.exec(m[1]))) text += decodeXmlEntities(tm[1])
      shared.push(text)
    }
  }
  const wbXml = zip.has('xl/workbook.xml') ? zip.read('xl/workbook.xml').toString('utf8') : ''
  const relsXml = zip.has('xl/_rels/workbook.xml.rels') ? zip.read('xl/_rels/workbook.xml.rels').toString('utf8') : ''
  const relMap = new Map()
  {
    const re = /<Relationship\b[^>]*>/g
    let m
    while ((m = re.exec(relsXml))) {
      const id = /\bId="([^"]+)"/.exec(m[0])
      const target = /\bTarget="([^"]+)"/.exec(m[0])
      if (id && target) relMap.set(id[1], target[1].replace(/^\/?xl\//, '').replace(/^\//, ''))
    }
  }
  const sheetDefs = []
  {
    const re = /<sheet\b[^>]*>/g
    let m
    while ((m = re.exec(wbXml))) {
      const name = /\bname="([^"]*)"/.exec(m[0])
      const rid = /\br:id="([^"]+)"/.exec(m[0])
      if (name && rid) {
        const rel = relMap.get(rid[1])
        const sheetPath = 'xl/' + (rel && rel.endsWith('.xml') ? rel : ('worksheets/sheet' + (sheetDefs.length + 1) + '.xml'))
        sheetDefs.push({ name: decodeXmlEntities(name[1]), path: sheetPath })
      }
    }
  }
  if (!sheetDefs.length) {
    zip.names.filter(n => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort().forEach((p, i) => sheetDefs.push({ name: 'Sheet' + (i + 1), path: p }))
  }
  const MAX_SHEETS = 4
  const MAX_ROWS = 200
  const MAX_COLS = 40
  const sheets = []
  for (const def of sheetDefs.slice(0, MAX_SHEETS)) {
    if (!zip.has(def.path)) continue
    const xml = zip.read(def.path).toString('utf8')
    const rows = []
    let truncated = false
    const rowRe = /<row\b[^>]*>([\s\S]*?)<\/row>/g
    let rm
    while ((rm = rowRe.exec(xml))) {
      if (rows.length >= MAX_ROWS) { truncated = true; break }
      const cells = []
      const cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g
      let cm
      while ((cm = cellRe.exec(rm[1]))) {
        const attrs = cm[1] || ''
        const inner = cm[2] || ''
        const ref = /\br="([A-Za-z]+)\d+"/.exec(attrs)
        const colIdx = ref ? xlsxColIndex(ref[1]) : cells.length
        if (colIdx >= MAX_COLS) continue
        const type = (/\bt="([^"]+)"/.exec(attrs) || [])[1] || ''
        let val = ''
        if (type === 'inlineStr') {
          val = decodeXmlEntities((inner.match(/<t\b[^>]*>([\s\S]*?)<\/t>/) || [])[1] || '')
        } else {
          const v = (inner.match(/<v>([\s\S]*?)<\/v>/) || [])[1]
          if (v != null) {
            if (type === 's') val = shared[Number(v)] || ''
            else if (type === 'b') val = String(v).trim() === '1' ? 'TRUE' : 'FALSE'
            else val = decodeXmlEntities(v)
          }
        }
        while (cells.length < colIdx) cells.push('')
        cells[colIdx] = val
      }
      if (cells.some(c => String(c == null ? '' : c).trim() !== '')) rows.push(cells.map(c => String(c == null ? '' : c)))
    }
    const cols = rows.reduce((n, r) => Math.max(n, r.length), 0)
    const norm = rows.map(r => { const a = r.slice(0, cols); while (a.length < cols) a.push(''); return a })
    sheets.push({ name: def.name, rows: norm, rowCount: norm.length, colCount: cols, truncated })
  }
  if (!sheets.length) throw new Error('XLSX 中没有可读的工作表')
  return { sheets }
}

/** 把解析后的工作簿摊成纯文本（每表一个 # 名称 + TSV 行），供资料抽文字 / 检索 / 导入笔记用。 */
export function xlsxToText(parsed) {
  const sheets = parsed && Array.isArray(parsed.sheets) ? parsed.sheets : []
  return sheets.map(s => {
    const body = (s.rows || []).map(r => r.map(c => String(c == null ? '' : c).replace(/\t/g, ' ').replace(/\r?\n/g, ' ')).join('\t')).join('\n')
    return `# ${s.name}${s.truncated ? '（仅前 200 行）' : ''}\n${body}`
  }).join('\n\n')
}
