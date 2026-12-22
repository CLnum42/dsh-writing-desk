/**
 * 文献全文派生层 · 缓存读写（P0）。
 *
 * 目录：<dataDir>/derived/fulltext/<attachmentKey>/
 *   meta.json    清单与质量信息（最后写入 —— 有 meta 才算完整）
 *   pages.json   分段数组 [{ page, heading, chars, text }]（PDF 按页 / EPUB 按标题分段）
 *   doc.md       阅读层用的规范正文；PDF 每页前写一行 <!-- wd:page:N -->，EPUB 原样拼接
 *
 * 派生缓存是「可再生产物」：不进项目备份包、不进 Git（.gitignore 排除 derived/），
 * 删掉后可按需重转。attachmentKey 是 Zotero 附件 key（全局唯一），跨项目复用。
 */
import fs from 'node:fs'
import path from 'node:path'
import { randomBytes } from 'node:crypto'

export const FULLTEXT_SCHEMA = 1
export const SAFE_ATTACHMENT_KEY = /^[A-Za-z0-9]{1,64}$/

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

export function readMeta(dataDir, attachmentKey) {
  const dir = fulltextDir(dataDir, attachmentKey)
  if (!dir) return null
  const meta = readJsonFile(path.join(dir, 'meta.json'), null)
  if (!meta || typeof meta !== 'object') return null
  if (meta.schema !== FULLTEXT_SCHEMA) return null
  return meta
}

export function readPages(dataDir, attachmentKey) {
  const dir = fulltextDir(dataDir, attachmentKey)
  if (!dir) return null
  const pages = readJsonFile(path.join(dir, 'pages.json'), null)
  return Array.isArray(pages) ? pages : null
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

/** 写一整套缓存：pages.json → doc.md → meta.json（meta 最后写，作为完整标记）。 */
export function writeFulltext(dataDir, attachmentKey, { meta, pages }) {
  const dir = fulltextDir(dataDir, attachmentKey)
  if (!dir) throw new Error('无效的附件标识')
  fs.mkdirSync(dir, { recursive: true })
  const cleanPages = (Array.isArray(pages) ? pages : []).map(seg => ({
    page: seg.page == null ? null : Number(seg.page),
    heading: seg.heading == null ? null : String(seg.heading),
    chars: String(seg.text || '').length,
    text: String(seg.text || ''),
  }))
  const markdown = buildDocMarkdown(cleanPages)
  const fullMeta = {
    ...meta,
    schema: FULLTEXT_SCHEMA,
    attachmentKey,
    pages: cleanPages.length,
    chars: cleanPages.reduce((n, s) => n + s.chars, 0),
  }
  atomicWrite(path.join(dir, 'pages.json'), JSON.stringify(cleanPages))
  atomicWrite(path.join(dir, 'doc.md'), markdown)
  atomicWrite(path.join(dir, 'meta.json'), JSON.stringify(fullMeta, null, 1))
  return { meta: fullMeta, markdown, pages: cleanPages }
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