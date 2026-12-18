/**
 * 文件笔记来源：把项目「资料」里的 Word（.docx）/ Markdown / 纯文本切成可挑选的候选段落。
 *
 * 和 Zotero 批注的区别：批注天然是「一小块」；文件是一整篇，需要服务端先切块，
 * 用户再从候选池里勾出值得进项目的那几块。切块只依赖文件内容，同样的文件切出来永远一样，
 * 所以 blockId 稳定，可以拿来判重（已导入的笔记用 source.blockId 对回去）。
 *
 * 设计口径（设计稿 §15.6）：
 *  - Markdown：按标题层级记录「小节路径」；连续列表合并成一条；表格、代码块、分隔线跳过；
 *    `==高亮==`（→ 黄色）、`**加粗**`、`> 引用` 作为重点信号，正文里去掉标记符号。
 *  - Word：按段落 + Heading 样式分块；`w:highlight` / `w:shd` 底色映射到 Zotero 同一套色板；
 *    `word/comments.xml` 的批注单独成条（正文带上被批注的原段落，便于单独读）；
 *    页眉页脚不在 document.xml 里天然排除；目录、参考文献跳过；修订取「接受后」文本（<w:del> 整段去掉）。
 *  - 每条候选带来源定位：文件 + 小节路径（或段序号），可回源。
 */
import fs from 'node:fs'
import path from 'node:path'
import { readZip } from './files.js'
import { genId } from './store.js'
import { HttpError } from './http.js'

/** Zotero 同一套色板（批注颜色 → 色块分组共用）。 */
const HIGHLIGHT_COLOR = '#ffd400'

/** Word `w:highlight w:val` 的命名色 → hex（与 Zotero 色板对齐）。 */
const DOCX_HIGHLIGHT = {
  yellow: '#ffd400', green: '#5fb236', blue: '#2ea8e5', cyan: '#2ea8e5', magenta: '#e56eee', pink: '#e56eee',
  red: '#ff6666', gray: '#aaaaaa', darkGray: '#aaaaaa', lightGray: '#aaaaaa', black: '#000000',
  darkRed: '#c0392b', darkBlue: '#1a5fb4', darkGreen: '#2e7d32', darkYellow: '#a68a00',
  darkMagenta: '#8e44ad', darkCyan: '#007b83', white: '',
}

const MAX_BLOCKS = 400

const decodeXml = text =>
  String(text)
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')

/** 去掉行内 Markdown 记号（客户端笔记预览是纯文本，不做富文本渲染）。 */
function cleanInline(text) {
  return String(text || '')
    .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, '（图：$1）')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1（$2）')
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/\*\*([^*\n]+)\*\*/g, '$1')
    .replace(/__([^_\n]+)__/g, '$1')
    .replace(/==([^=\n]+)==/g, '$1')
    .replace(/~~([^~\n]+)~~/g, '$1')
}

const headingPathOf = headings => headings.map(h => h.text).join(' › ')

const blockIdOf = index => `b${index}`

/* ───────────────────────── Markdown ───────────────────────── */

/**
 * 把 Markdown 切成块。
 * @returns {{ blocks: {blockId:string,index:number,kind:string,heading:string,text:string,signal:string,color:string}[], total: number }}
 */
export function chunkMarkdown(text, opts = {}) {
  const maxBlocks = opts.maxBlocks || MAX_BLOCKS
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n')
  const blocks = []
  const headings = [] // { level, text }
  let total = 0
  let inCode = false
  let codeFence = ''
  let para = []
  let quote = []
  let list = []

  const push = (kind, rawText, extra = {}) => {
    const clean = String(rawText || '').split('\n').map(l => l.trim()).filter(Boolean).join('\n').trim()
    if (!clean || /^[#>*\-\s|:]+$/.test(clean)) return
    total++
    if (blocks.length >= maxBlocks) return
    const raw = extra.raw || rawText
    let signal = extra.signal || ''
    let color = extra.color || ''
    if (!signal) {
      if (kind === 'quote') signal = 'quote'
      else if (/==[^=\n]+==/.test(raw)) { signal = 'highlight'; color = HIGHLIGHT_COLOR }
      else if (/\*\*[^*\n]+\*\*|__[^_\n]+__/.test(raw)) signal = 'bold'
    }
    const index = blocks.length + 1
    blocks.push({ blockId: blockIdOf(index), index, kind, heading: headingPathOf(headings), text: clean, signal, color })
  }

  const flushPara = () => { if (para.length) { push('para', cleanInline(para.join('\n')), { raw: para.join('\n') }); para = [] } }
  const flushQuote = () => { if (quote.length) { push('quote', cleanInline(quote.join('\n')), { raw: quote.join('\n') }); quote = [] } }
  const flushList = () => { if (list.length) { push('list', cleanInline(list.join('\n')), { raw: list.join('\n') }); list = [] } }
  const flushAll = () => { flushPara(); flushQuote(); flushList() }

  for (const rawLine of lines) {
    const line = rawLine.replace(/\s+$/, '')
    const fence = line.match(/^\s*(```+|~~~+)/)
    if (inCode) {
      if (fence && fence[1][0] === codeFence[0] && fence[1].length >= codeFence.length) inCode = false
      continue
    }
    if (fence) { flushAll(); inCode = true; codeFence = fence[1]; continue }

    // 空行：终止当前块
    if (!line.trim()) { flushAll(); continue }

    // 表格（含表头分隔行）整块跳过
    if (/^\s*\|.*\|\s*$/.test(line) || /^\s*\|?[\s:|-]+\|?\s*$/.test(line) && line.includes('-') && line.includes('|')) continue

    // 分隔线、HTML 注释
    if (/^\s*([-*_])\s*\1\s*\1[\s\-*_]*$/.test(line) || /^\s*<!--.*-->\s*$/.test(line)) { flushAll(); continue }

    // ATX 标题
    const h = line.match(/^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/)
    if (h) {
      flushAll()
      const level = h[1].length
      const title = cleanInline(h[2]).trim()
      if (title) {
        while (headings.length && headings[headings.length - 1].level >= level) headings.pop()
        headings.push({ level, text: title })
      }
      continue
    }

    // 引用块：连续 > 行合成一条
    const q = line.match(/^\s{0,3}>\s?(.*)$/)
    if (q) {
      if (!quote.length) { flushPara(); flushList() }
      quote.push(q[1])
      continue
    }

    // 列表：连续列表项合并成一条
    const li = line.match(/^\s*(?:[-*+]|\d+[.)])\s+(.*)$/)
    if (li) {
      if (!list.length) { flushPara(); flushQuote() }
      // 列表项的续行（缩进但没有记号）接到上一条
      list.push('• ' + li[1])
      continue
    }
    if (list.length && /^\s{2,}\S/.test(line)) { list[list.length - 1] += ' ' + line.trim(); continue }

    // 普通段落
    if (quote.length) flushQuote()
    if (list.length) flushList()
    para.push(line.trim())
  }
  flushAll()
  return { blocks, total }
}

/* ───────────────────────── Word (.docx) ───────────────────────── */

/** 段落信息：文本、标题层级、高亮色、是否加粗为主、引用的批注 id。 */
function paragraphInfo(pXml) {
  const style = ((pXml.match(/<w:pStyle\s+w:val="([^"]+)"/) || [])[1]) || ''
  let level = 0
  let m = style.match(/^(?:Heading|heading|标题)\s*(\d)/)
  if (m) level = Math.min(6, Number(m[1]))
  else if (/^[1-6]$/.test(style)) level = Number(style)
  else {
    const outline = (pXml.match(/<w:outlineLvl\s+w:val="(\d)"/) || [])[1]
    if (outline !== undefined) level = Math.min(6, Number(outline) + 1)
  }
  const isToc = /^TOC\d$/i.test(style) || /TOC\s*\\/.test(pXml) || /<w:instrText[^>]*>\s*TOC\b/i.test(pXml)

  const texts = []
  const tRe = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g
  let tm
  while ((tm = tRe.exec(pXml))) texts.push(decodeXml(tm[1]))
  const text = texts.join('').replace(/\u00a0/g, ' ').replace(/\t/g, ' ').trim()

  // 高亮色：w:highlight 优先；其次 w:shd 底色（很多人在 Word 里用「底纹」当荧光笔）
  let color = ''
  const hl = pXml.match(/<w:highlight\s+w:val="([^"]+)"/)
  if (hl) color = DOCX_HIGHLIGHT[hl[1]] || ''
  if (!color) {
    const shd = pXml.match(/<w:shd\b[^>]*w:fill="([0-9a-fA-F]{6})"/)
    if (shd) {
      const fill = shd[1].toUpperCase()
      if (fill !== 'FFFFFF' && fill !== 'AUTO') color = '#' + fill.toLowerCase()
    }
  }

  // 加粗为主（≥60% 字符来自加粗 run）→ 重点信号
  let boldChars = 0
  const rRe = /<w:r\b[^>]*>([\s\S]*?)<\/w:r>/g
  let rm
  while ((rm = rRe.exec(pXml))) {
    const run = rm[1]
    if (!/<w:b(?:\s+w:val="(?:1|true|on)")?\s*\/>|<w:b(?:\s+w:val="(?:1|true|on)")?\s*\/>/.test(run)) continue
    const runTexts = run.match(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g) || []
    for (const rt of runTexts) boldChars += decodeXml(rt.replace(/<[^>]+>/g, '')).length
  }
  const bold = text.length > 0 && boldChars / text.length >= 0.6

  const commentIds = []
  const cRe = /<w:commentRangeStart\b[^>]*w:id="([^"]+)"/g
  let cm
  while ((cm = cRe.exec(pXml))) commentIds.push(cm[1])

  const isList = /<w:numPr\b/.test(pXml) || /^List/i.test(style)

  return { text, level, style, isToc, color, bold, commentIds, isList }
}

function parseDocxComments(xml) {
  const map = new Map()
  const re = /<w:comment\b([^>]*)>([\s\S]*?)<\/w:comment>/g
  let m
  while ((m = re.exec(String(xml || '')))) {
    const attrs = m[1]
    const id = (attrs.match(/w:id="([^"]+)"/) || [])[1]
    if (!id) continue
    const author = (attrs.match(/w:author="([^"]*)"/) || [])[1] || ''
    const paras = (m[2].match(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/g) || [m[2]]).map(pp => {
      const texts = []
      const tRe = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g
      let tm
      while ((tm = tRe.exec(pp))) texts.push(decodeXml(tm[1]))
      return texts.join('').trim()
    }).filter(Boolean)
    const text = paras.join('\n').trim()
    if (text) map.set(id, { text, author })
  }
  return map
}

const isBackMatterHeading = text => /^(参考文献|引用文献|references|bibliography|works\s+cited|works cited)\s*$/i.test(String(text || '').trim())

/**
 * 从 document.xml（+ comments.xml）解析出块。纯函数，便于单测。
 * @returns {{ blocks: object[], total: number }}
 */
export function blocksFromDocxXml(docXml, commentsXml = '', opts = {}) {
  const maxBlocks = opts.maxBlocks || MAX_BLOCKS
  const comments = parseDocxComments(commentsXml)
  let xml = String(docXml || '')
  // 修订：去掉被删除的整段 <w:del>（保留 <w:ins> 里的文本 = 接受修订后的结果）
  xml = xml.replace(/<w:del\b[^>]*>[\s\S]*?<\/w:del>/g, '')
  // 表格与文本框不产生候选（表格属于数据材料，按设计跳过）
  xml = xml.replace(/<w:tbl\b[^>]*>[\s\S]*?<\/w:tbl>/g, '')

  const paragraphs = xml.match(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/g) || []
  const blocks = []
  const headings = []
  let total = 0
  let listBuf = []
  let skipLevel = 0 // >0 表示处在「参考文献」之类的跳过区，值为进入时的标题层级（非标题段落记 7）

  const push = (kind, text, extra = {}) => {
    const clean = String(text || '').trim()
    if (!clean) return
    total++
    if (blocks.length >= maxBlocks) return
    const index = blocks.length + 1
    let signal = extra.signal || ''
    let color = extra.color || ''
    if (!signal && color) signal = 'highlight'
    if (!signal && extra.bold) signal = 'bold'
    blocks.push({ blockId: blockIdOf(index), index, kind, heading: headingPathOf(headings), text: clean, signal, color })
  }

  const flushList = () => {
    if (!listBuf.length) return
    push('list', listBuf.join('\n'), {})
    listBuf = []
  }

  for (const p of paragraphs) {
    const info = paragraphInfo(p)
    if (!info.text && !info.commentIds.length) continue
    if (info.isToc) continue

    if (info.level > 0) {
      flushList()
      if (skipLevel && info.level <= skipLevel) skipLevel = 0
      while (headings.length && headings[headings.length - 1].level >= info.level) headings.pop()
      headings.push({ level: info.level, text: cleanInline(info.text) })
      if (isBackMatterHeading(info.text)) { skipLevel = info.level; continue }
      // 标题本身也做成候选：很多人把「一节的小结」直接写成标题下的短句，但标题单独一条通常是噪声，跳过
      continue
    }

    if (skipLevel) continue
    if (isBackMatterHeading(info.text) && info.text.length <= 16) { skipLevel = 7; continue }

    // 批注单独成条（正文带上被批注的原段落）
    for (const id of info.commentIds) {
      const c = comments.get(id)
      if (!c) continue
      const anchor = cleanInline(info.text).slice(0, 140)
      const body = anchor ? `${c.text}\n批注于：${anchor}` : c.text
      push('comment', body, {})
    }

    if (!info.text) continue
    if (info.isList) { listBuf.push('• ' + cleanInline(info.text)); continue }
    flushList()
    push('para', cleanInline(info.text), { color: info.color, bold: info.bold })
  }
  flushList()
  return { blocks, total }
}

/** 从 .docx 二进制切块。 */
export function chunkDocx(buffer, opts = {}) {
  const zip = readZip(buffer)
  const doc = zip.read('word/document.xml')
  if (!doc) throw new Error('DOCX 缺少 word/document.xml')
  let commentsXml = ''
  if (zip.has('word/comments.xml')) {
    try { commentsXml = zip.read('word/comments.xml').toString('utf8') } catch { /* 批注读不出不影响正文 */ }
  }
  return blocksFromDocxXml(doc.toString('utf8'), commentsXml, opts)
}

/* ───────────────────────── 项目里的文件 → 候选 / 采纳 ───────────────────────── */

export const FILE_NOTE_KINDS = ['docx', 'markdown', 'txt']

export const isFileBlockSource = n => !!(n && n.source && n.source.kind === 'file-block')

export const fileCandidateKey = (fileId, blockId) => `f:${fileId}:${blockId}`

function baseNameOf(name) {
  const s = String(name || '')
  const i = s.lastIndexOf('.')
  return i > 0 ? s.slice(0, i) : s
}

function fileNoteTitle(base, b) {
  const last = b.heading ? b.heading.split(' › ').pop() : ''
  const tag = last || `段 ${b.index}`
  const short = tag.length > 24 ? tag.slice(0, 23) + '…' : tag
  if (b.kind === 'comment') return `${base} · 批注 · ${short}`
  return `${base} · ${short}`
}

function chunkChunkableFile(store, projectId, rec) {
  if (rec.kind === 'docx') {
    const buf = fs.readFileSync(path.join(store.filesDir(projectId), rec.storedName || rec.id))
    return chunkDocx(buf)
  }
  const text = store.getFileText(projectId, rec.id)
  if (text == null) throw new HttpError(400, '这个文件还没有可读的文本')
  return chunkMarkdown(text)
}

function findChunkableFile(store, projectId, fileId) {
  const rec = store.getFiles(projectId).find(f => f.id === fileId)
  if (!rec) throw new HttpError(404, '文件不存在')
  if (!FILE_NOTE_KINDS.includes(rec.kind)) throw new HttpError(400, '只支持 Word（.docx）和 Markdown / 纯文本文件')
  return rec
}

/**
 * 候选池：把一份文件切块，标出哪些已经导入（noteId）。
 * body: { fileId }
 */
export function listFileCandidates(store, project, body = {}) {
  const fileId = typeof body.fileId === 'string' ? body.fileId : ''
  if (!fileId) throw new HttpError(400, '缺少 fileId')
  const rec = findChunkableFile(store, project.id, fileId)
  const { blocks, total } = chunkChunkableFile(store, project.id, rec)
  const byBlock = new Map()
  for (const n of store.getNotes(project.id)) {
    if (isFileBlockSource(n) && n.source.fileId === rec.id) byBlock.set(n.source.blockId, n.id)
  }
  const base = baseNameOf(rec.name)
  const candidates = blocks.map(b => ({
    key: fileCandidateKey(rec.id, b.blockId),
    blockId: b.blockId,
    blockIndex: b.index,
    fileId: rec.id,
    fileName: rec.name,
    itemTitle: rec.name,
    heading: b.heading || '',
    kind: 'file-block',
    annotationId: b.blockId,
    annotationType: b.signal ? 'highlight' : 'note',
    signal: b.signal || '',
    color: b.color || '',
    page: null,
    title: fileNoteTitle(base, b),
    content: b.text,
    truncated: false,
    tags: [],
    noteId: byBlock.get(b.blockId) || null,
  }))
  return {
    file: { id: rec.id, name: rec.name, kind: rec.kind, total },
    candidates,
    total,
    truncated: total > blocks.length,
    fetchedAt: new Date().toISOString(),
  }
}

/**
 * 采纳勾选的段落：服务端重新切块取正文（不信任客户端传的正文）；已导入的按 blockId 跳过。
 * body: { fileId, keys: string[], topics?: string[] }
 */
export async function adoptFileNotes(store, project, body = {}) {
  const fileId = typeof body.fileId === 'string' ? body.fileId : ''
  const wanted = new Set((Array.isArray(body.keys) ? body.keys : []).filter(k => typeof k === 'string'))
  if (!fileId || !wanted.size) return { added: 0, skipped: 0, ignored: 0 }
  const topics = (Array.isArray(body.topics) ? body.topics : []).filter(t => typeof t === 'string')
  return store.withProject(project.id, async () => {
    const rec = findChunkableFile(store, project.id, fileId)
    const { blocks } = chunkChunkableFile(store, project.id, rec)
    const notes = store.getNotes(project.id)
    const existing = new Map()
    for (const n of notes) if (isFileBlockSource(n) && n.source.fileId === rec.id) existing.set(n.source.blockId, n)
    const base = baseNameOf(rec.name)
    const now = new Date().toISOString()
    let added = 0
    let skipped = 0
    let matched = 0
    for (const b of blocks) {
      const key = fileCandidateKey(rec.id, b.blockId)
      if (!wanted.has(key)) continue
      matched++
      if (existing.has(b.blockId)) { skipped++; continue }
      const note = {
        id: genId('n'),
        title: fileNoteTitle(base, b),
        content: b.text,
        truncated: false,
        kind: 'file-block',
        tags: [],
        source: {
          kind: 'file-block',
          fileId: rec.id,
          fileName: rec.name,
          blockId: b.blockId,
          blockIndex: b.index,
          heading: b.heading || '',
          blockKind: b.kind,
          signal: b.signal || '',
          color: b.color || '',
        },
        createdAt: now,
        updatedAt: now,
      }
      if (topics.length) note.topics = [...topics]
      notes.push(note)
      existing.set(b.blockId, note)
      added++
    }
    if (added) {
      store.saveNotes(project.id, notes)
      store.touchProject(project.id)
    }
    return { added, skipped, ignored: wanted.size - matched }
  })
}