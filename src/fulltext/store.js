/**
 * 文献全文派生层 · 缓存读写（schema 2 / 2.0）。
 *
 * 目录：<dataDir>/derived/fulltext/<docId>/
 *   doc.md     唯一正文（规范 Markdown；PDF 每页前一行 <!-- wd:page:N -->，EPUB 原样拼接）
 *   meta.json  清单 / 目录 / 质量报告（最后写入 —— 有 meta 才算完整）
 * 不再单独存 pages.json：分段在读取时由 doc.md 按页锚（unit=page）或标题（unit=section）即时派生。
 * 旧 schema 1 缓存（meta.json + pages.json）首次读取时自动迁移为 schema 2（不丢 OCR 缓存）。
 *
 * 派生缓存是「可再生产物」：不进项目备份包、不进 Git（.gitignore 排除 derived/），
 * 删掉后可按需重转。
 */
import fs from 'node:fs'
import path from 'node:path'
import { randomBytes } from 'node:crypto'

export const FULLTEXT_SCHEMA = 2
export const SAFE_ATTACHMENT_KEY = /^[A-Za-z0-9_-]{1,64}$/

export function derivedRoot(dataDir) {
  return path.join(String(dataDir || ''), 'derived')
}

export function fulltextRoot(dataDir) {
  return path.join(derivedRoot(dataDir), 'fulltext')
}

export function indexCacheDir(dataDir) {
  return path.join(derivedRoot(dataDir), 'index')
}

export function fulltextDir(dataDir, attachmentKey) {
  const key = String(attachmentKey || '')
  if (!SAFE_ATTACHMENT_KEY.test(key)) return ''
  return path.join(fulltextRoot(dataDir), key)
}

function atomicWrite(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}-${randomBytes(2).toString('hex')}`
  fs.writeFileSync(tmp, data)
  fs.renameSync(tmp, file)
}

function readJsonFile(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return fallback
  }
}

/** 把分段数组拼成阅读层用的 doc.md。 */
export function buildDocMarkdown(pages) {
  const out = []
  for (const seg of Array.isArray(pages) ? pages : []) {
    if (!seg || typeof seg.text !== 'string') continue
    if (seg.page != null) out.push(`<!-- wd:page:${Number(seg.page)} -->\n${seg.text}`)
    else out.push(seg.text)
  }
  return out.join('\n\n').trimEnd() + '\n'
}

const HEADING_RE = /^(#{1,6})\s+(.+?)\s*#*\s*$/
const PAGE_ANCHOR_RE = /^<!--\s*wd:page:(\d+)\s*-->\s*$/

function lastHeadingOf(lines) {
  for (let i = lines.length - 1; i >= 0; i--) {
    const m = HEADING_RE.exec(String(lines[i] || '').trim())
    if (m) return m[2].replace(/[*_`]/g, '').trim().slice(0, 160)
  }
  return null
}

/**
 * 由 doc.md 派生分段：
 *   unit=page    → 按 <!-- wd:page:N --> 页锚切分
 *   unit=section → 按 Markdown 标题切分（与 splitMarkdownSections 同构）
 */
export function pagesFromMarkdown(markdown, unit = 'page') {
  const text = String(markdown || '').replace(/\r\n?/g, '\n')
  if (!text.trim()) return []
  const lines = text.split('\n')
  const out = []
  if (unit === 'section') {
    let cur = { heading: null, lines: [] }
    const flush = () => {
      const body = cur.lines.join('\n').trim()
      if (body) out.push({ page: null, heading: cur.heading, chars: body.length, text: body })
    }
    for (const line of lines) {
      const m = HEADING_RE.exec(line.trim())
      if (m) {
        flush()
        cur = { heading: m[2].replace(/[*_`]/g, '').trim().slice(0, 160), lines: [line] }
      } else cur.lines.push(line)
    }
    flush()
    return out
  }
  let cur = null
  const flushPage = () => {
    if (!cur) return
    const body = cur.lines.join('\n').trim()
    if (body || cur.page != null) {
      out.push({ page: cur.page, heading: lastHeadingOf(cur.lines), chars: body.length, text: body })
    }
  }
  for (const line of lines) {
    const m = PAGE_ANCHOR_RE.exec(line.trim())
    if (m) {
      flushPage()
      cur = { page: Number(m[1]), lines: [] }
    } else {
      if (!cur) cur = { page: null, lines: [] }
      cur.lines.push(line)
    }
  }
  flushPage()
  // 没写页锚（容错旧文档 / 单段文本）：整篇作为一段
  if (!out.length && text.trim()) return [{ page: 1, heading: lastHeadingOf(lines), chars: text.trim().length, text: text.trim() }]
  return out
}

function migrateSchema1(dataDir, attachmentKey, dir, meta) {
  const pages = readJsonFile(path.join(dir, 'pages.json'), null)
  if (!Array.isArray(pages) || !pages.length) return null
  const saved = writeFulltext(dataDir, attachmentKey, { meta: { ...meta }, pages })
  return saved.meta
}

export function readMeta(dataDir, attachmentKey) {
  const dir = fulltextDir(dataDir, attachmentKey)
  if (!dir) return null
  const meta = readJsonFile(path.join(dir, 'meta.json'), null)
  if (!meta || typeof meta !== 'object') return null
  if (meta.schema === FULLTEXT_SCHEMA) return meta
  if (meta.schema === 1) {
    try { return migrateSchema1(dataDir, attachmentKey, dir, meta) } catch { return null }
  }
  return null
}

export function readPages(dataDir, attachmentKey) {
  const dir = fulltextDir(dataDir, attachmentKey)
  if (!dir) return null
  const meta = readMeta(dataDir, attachmentKey)
  if (!meta) {
    const legacy = readJsonFile(path.join(dir, 'pages.json'), null)
    return Array.isArray(legacy) ? legacy : null
  }
  const markdown = readDocMarkdown(dataDir, attachmentKey)
  if (markdown == null) return null
  const pages = pagesFromMarkdown(markdown, meta.unit || 'page')
  return pages.length ? pages : null
}

export function readDocMarkdown(dataDir, attachmentKey) {
  const dir = fulltextDir(dataDir, attachmentKey)
  if (!dir) return null
  try {
    return fs.readFileSync(path.join(dir, 'doc.md'), 'utf8')
  } catch {
    return null
  }
}

/** 写一整套缓存：doc.md → meta.json（meta 最后写，作为完整标记）。 */
export function writeFulltext(dataDir, attachmentKey, { meta, pages, markdown }) {
  const dir = fulltextDir(dataDir, attachmentKey)
  if (!dir) throw new Error('无效的附件标识')
  fs.mkdirSync(dir, { recursive: true })
  const cleanPages = (Array.isArray(pages) ? pages : []).map(seg => ({
    page: seg.page == null ? null : Number(seg.page),
    heading: seg.heading == null ? null : String(seg.heading),
    chars: String(seg.text || '').length,
    text: String(seg.text || ''),
  }))
  const docMd = typeof markdown === 'string' ? markdown : buildDocMarkdown(cleanPages)
  const fullMeta = {
    ...meta,
    schema: FULLTEXT_SCHEMA,
    attachmentKey,
    unit: meta.unit || 'page',
    pages: cleanPages.length || (Number(meta.pages) || 0),
    pageCount: Number(meta.pageCount) || (meta.unit === 'section' ? (cleanPages.length || Number(meta.pages) || 0) : (cleanPages.length || Number(meta.pages) || 0)),
    toc: Array.isArray(meta.toc) ? meta.toc : [],
    chars: docMd.replace(/\s+/g, '').length,
  }
  atomicWrite(path.join(dir, 'doc.md'), docMd)
  atomicWrite(path.join(dir, 'meta.json'), JSON.stringify(fullMeta, null, 1))
  try { fs.rmSync(path.join(dir, 'pages.json'), { force: true }) } catch { /* legacy cleanup */ }
  return { meta: fullMeta, markdown: docMd, pages: cleanPages }
}

export function removeFulltext(dataDir, attachmentKey) {
  const dir = fulltextDir(dataDir, attachmentKey)
  if (!dir) return false
  if (!fs.existsSync(dir)) return false
  fs.rmSync(dir, { recursive: true, force: true })
  return true
}

/** derived/ 总占用（字节）与全文缓存数量。 */
export function derivedStats(dataDir) {
  const root = derivedRoot(dataDir)
  let bytes = 0
  let fulltextCount = 0
  const walk = dir => {
    let entries = []
    try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const e of entries) {
      const full = path.join(dir, e.name)
      if (e.isDirectory()) walk(full)
      else if (e.isFile()) { try { bytes += fs.statSync(full).size } catch { /* ignore */ } }
    }
  }
  walk(root)
  try {
    fulltextCount = fs.readdirSync(fulltextRoot(dataDir), { withFileTypes: true }).filter(e => e.isDirectory() && readMeta(dataDir, e.name)).length
  } catch { /* none */ }
  return { bytes, fulltextCount }
}

/** 清理全部派生缓存（全文 + 索引）。返回清理前占用。 */
export function cleanDerived(dataDir) {
  const before = derivedStats(dataDir)
  fs.rmSync(derivedRoot(dataDir), { recursive: true, force: true })
  return { removed: true, ...before }
}