/**
 * 文献全文派生层（P0）：把 Zotero 附件（PDF / EPUB）变成可检索、可阅读的派生全文。
 *
 * 原则（见 docs/文献全文与资料池方案.md §2）：
 *   - 派生可弃：只读 Zotero 附件，不写回 Zotero；缓存可再生，不进备份与 Git。
 *   - 能取文字层就不 OCR：有文字层的 PDF 走 pdftotext，EPUB 走 pandoc；扫描版只标 needsOcr，不自动调 OCR。
 *
 * P0 范围：epub-pandoc 与 pdftotext 两个适配器；DeepSeek OCR / 本机 OCR / MinerU 在 P1/P2 再接入。
 */
import fs from 'node:fs'
import path from 'node:path'
import { HttpError } from '../http.js'
import { zoteroDataDir } from '../zotero-media.js'
import * as FtStore from './store.js'
import {
  runPdftotextPages, probePages, pagesToSegments, qualityOfPages, fulltextDisabled,
} from './pdftotext.js'
import { extractEpubMarkdown, splitMarkdownSections } from './epub.js'

/** 适配器版本：算法 / 输出归一化有变化时升一档，旧缓存自动判 stale。 */
export const EXTRACTOR_VERSION = '1'
export const FULLTEXT_MODES = Object.freeze(['auto', 'pdftotext', 'epub-pandoc'])

const probeCache = new Map()      // `${key}|${size}|${mtimeMs}` → Promise<{ pages, probe }>
const inflight = new Map()        // `${dataDir}|${key}` → Promise<extract result>

const flightKey = (store, key) => `${store.dataDir}|${key}`

function assertEnabled() {
  if (fulltextDisabled()) throw new HttpError(503, '全文提取已停用（WRITING_DESK_DISABLE_FULLTEXT=1）')
}

/* ── 附件定位 ─────────────────────────────────────────────── */

/** 一篇文献的全部附件（快照优先，缺字段时用 attachmentKeys / pdfKey 兜底）。 */
export function attachmentsOfRef(ref) {
  const out = []
  const seen = new Set()
  const push = a => {
    if (!a || !a.key) return
    const key = String(a.key)
    if (seen.has(key)) return
    const safe = /^[A-Za-z0-9]{1,64}$/.test(key)
    if (!safe) return
    seen.add(key)
    out.push({
      key,
      filename: String(a.filename || ''),
      title: String(a.title || ''),
      contentType: String(a.contentType || ''),
      size: Math.max(0, Number(a.size) || 0),
    })
  }
  if (Array.isArray(ref && ref.attachments)) ref.attachments.forEach(push)
  if (Array.isArray(ref && ref.attachmentKeys)) {
    for (const k of ref.attachmentKeys) push({ key: k, contentType: String(k) === String(ref.pdfKey || '') ? 'application/pdf' : '' })
  }
  if (ref && ref.pdfKey) push({ key: ref.pdfKey, contentType: 'application/pdf' })
  return out
}

/** 本项目文献里找附件（防越权读任意文件：attachmentKey 必须属于本项目文献）。 */
export function findProjectAttachment(refs, attachmentKey) {
  const key = String(attachmentKey || '')
  if (!key) return null
  for (const ref of Array.isArray(refs) ? refs : []) {
    if (!ref) continue
    const att = attachmentsOfRef(ref).find(a => a.key === key)
    if (att) return { ref, att }
  }
  return null
}

export function attachmentKind(att, fileName) {
  const ct = String((att && att.contentType) || '').toLowerCase()
  const name = String(fileName || (att && (att.filename || att.title)) || '').toLowerCase()
  if (ct.includes('epub') || /\.epub$/.test(name)) return 'epub'
  if (ct.includes('pdf') || /\.pdf$/.test(name)) return 'pdf'
  return 'other'
}

/** 在 <zoteroDataDir>/storage/<attachmentKey>/ 下找到附件文件。找不到返回 null。 */
export function resolveAttachmentFile(att) {
  const key = String((att && att.key) || '')
  if (!/^[A-Za-z0-9]{1,64}$/.test(key)) return null
  const dir = path.join(zoteroDataDir(), 'storage', key)
  let names = []
  try {
    names = fs.readdirSync(dir, { withFileTypes: true }).filter(e => e.isFile() && !e.name.startsWith('.')).map(e => e.name)
  } catch { return null }
  if (!names.length) return null
  let pick = ''
  const wanted = String((att && att.filename) || '').trim()
  if (wanted && names.includes(wanted)) pick = wanted
  if (!pick) {
    const kind = attachmentKind(att, '')
    const wantExt = kind === 'epub' ? '.epub' : kind === 'pdf' ? '.pdf' : ''
    if (wantExt) pick = names.find(n => n.toLowerCase().endsWith(wantExt)) || ''
    if (!pick) pick = names.find(n => /\.(pdf|epub)$/i.test(n)) || ''
    if (!pick) pick = names[0]
  }
  if (!pick) return null
  const filePath = path.join(dir, pick)
  try {
    const st = fs.statSync(filePath)
    return {
      key, filePath, fileName: pick,
      size: st.size, mtimeMs: Math.round(st.mtimeMs),
      kind: attachmentKind(att, pick),
    }
  } catch { return null }
}

export function isMetaFresh(meta, resolved) {
  if (!meta || meta.extractorVersion !== EXTRACTOR_VERSION) return false
  if (!resolved) return true // 源文件不在本机时，已有缓存仍可阅读与检索
  return Number(meta.source && meta.source.size) === resolved.size
    && Number(meta.source && meta.source.mtimeMs) === resolved.mtimeMs
}

/* ── 探测（带缓存；探测结果里保留逐页文本，提取时直接复用，不必再跑一次 pdftotext） ── */

function getProbe(resolved) {
  const ck = `${resolved.key}|${resolved.size}|${resolved.mtimeMs}`
  if (probeCache.has(ck)) return probeCache.get(ck)
  const p = runPdftotextPages(resolved.filePath).then(pages => ({ pages, probe: probePages(pages) }))
  probeCache.set(ck, p)
  p.catch(() => { if (probeCache.get(ck) === p) probeCache.delete(ck) })
  return p
}

/* ── 状态 ─────────────────────────────────────────────────── */

function metaSummary(meta) {
  return {
    pages: meta.pages,
    chars: meta.chars,
    unit: meta.unit || 'page',
    extractor: meta.extractor,
    extractorVersion: meta.extractorVersion,
    createdAt: meta.createdAt || '',
    elapsedMs: meta.elapsedMs || 0,
    quality: meta.quality || null,
  }
}

/** 单个附件的全文状态：converted / extractable / needsOcr / stale / running / missing / unsupported / failed。 */
export async function attachmentFulltextStatus(store, att, { probe = true } = {}) {
  const dataDir = store.dataDir
  const key = String(att.key)
  if (inflight.has(flightKey(store, key))) return { attachmentKey: key, status: 'running' }
  const resolved = resolveAttachmentFile(att)
  const base = {
    attachmentKey: key,
    kind: resolved ? resolved.kind : attachmentKind(att, ''),
    filename: resolved ? resolved.fileName : (att.filename || att.title || ''),
  }
  const meta = FtStore.readMeta(dataDir, key)
  if (!resolved) {
    if (meta && meta.extractorVersion === EXTRACTOR_VERSION) return { ...base, status: 'converted', sourceMissing: true, ...metaSummary(meta) }
    if (attachmentKind(att, '') === 'other' && !att.contentType) return { ...base, status: 'missing', message: '本机 Zotero 存储中找不到该附件文件' }
    return { ...base, status: 'missing', message: '本机 Zotero 存储中找不到该附件文件' }
  }
  const fresh = meta && isMetaFresh(meta, resolved)
  if (fresh) return { ...base, status: 'converted', ...metaSummary(meta) }
  const stale = Boolean(meta)
  if (resolved.kind === 'epub') {
    return { ...base, status: stale ? 'stale' : 'extractable', message: stale ? '源文件有变化，需要重新提取' : '' }
  }
  if (resolved.kind === 'pdf') {
    if (!probe) return { ...base, status: stale ? 'stale' : 'unknown' }
    let got
    try {
      got = await getProbe(resolved)
    } catch (error) {
      return { ...base, status: 'failed', message: error.message || 'PDF 文字层探测失败' }
    }
    base.pageCount = got.probe.pageCount
    base.avgCharsPerPage = got.probe.avgCharsPerPage
    if (stale) return { ...base, status: 'stale', message: '源文件有变化，需要重新提取' }
    if (got.probe.ok) return { ...base, status: 'extractable' }
    return {
      ...base,
      status: 'needsOcr',
      message: `文字层不足（平均 ${got.probe.avgCharsPerPage} 字/页），疑似扫描版，需要 OCR`,
    }
  }
  return { ...base, status: 'unsupported', message: '这类附件暂不支持提取全文' }
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length)
  let next = 0
  const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    for (;;) {
      const i = next++
      if (i >= items.length) return
      out[i] = await fn(items[i], i)
    }
  })
  await Promise.all(workers)
  return out
}

/** 项目内全部（或指定文献 / 附件）的全文状态。传 refKey 只探测该文献名下的附件（资料详情用，避免整库探测）。 */
export async function projectFulltextStatus(store, refs, { attachmentKey, refKey } = {}) {
  const targets = []
  const wantRef = String(refKey || '').trim()
  for (const ref of Array.isArray(refs) ? refs : []) {
    if (!ref) continue
    if (wantRef && String(ref.key || '') !== wantRef) continue
    for (const att of attachmentsOfRef(ref)) {
      if (attachmentKey && att.key !== attachmentKey) continue
      targets.push({ ref, att })
    }
  }
  const rows = await mapLimit(targets, 2, async ({ ref, att }) => {
    const st = await attachmentFulltextStatus(store, att)
    return { ...st, refKey: String(ref.key || ''), refTitle: String(ref.title || '') }
  })
  return { attachments: rows }
}

/* ── 提取 ─────────────────────────────────────────────────── */

function makeMeta(resolved, extractor, unit, quality, t0) {
  return {
    source: { filename: resolved.fileName, size: resolved.size, mtimeMs: resolved.mtimeMs },
    extractor, extractorVersion: EXTRACTOR_VERSION, unit, quality,
    elapsedMs: Math.max(0, Date.now() - t0),
    createdAt: new Date().toISOString(),
  }
}

/**
 * 提取一个附件的全文并写入派生缓存。
 * 返回 { status:'converted', meta }；扫描版在 auto 下返回 { status:'needsOcr', probe, message }，不写缓存、不发任何外部请求。
 */
export async function extractAttachment(store, ref, att, { mode = 'auto' } = {}) {
  assertEnabled()
  const m = String(mode || 'auto')
  if (!FULLTEXT_MODES.includes(m)) throw new HttpError(400, '该转换方式尚未提供（当前仅支持文字层提取与 EPUB）')
  const key = String(att.key)
  const resolved = resolveAttachmentFile(att)
  if (!resolved) throw new HttpError(404, '本机 Zotero 存储中找不到该附件文件')
  if (resolved.kind !== 'pdf' && resolved.kind !== 'epub') throw new HttpError(400, '这类附件暂不支持提取全文')

  const fk = flightKey(store, key)
  if (inflight.has(fk)) return inflight.get(fk)
  const run = (async () => {
    const t0 = Date.now()
    const dataDir = store.dataDir
    if (resolved.kind === 'epub') {
      if (m === 'pdftotext') throw new HttpError(400, 'EPUB 附件应使用 EPUB 提取')
      let md
      try { md = await extractEpubMarkdown(resolved.filePath) } catch (error) { throw new HttpError(422, error.message || 'EPUB 提取失败') }
      const segments = splitMarkdownSections(md)
      if (!segments.length) throw new HttpError(422, 'EPUB 中没有提取到文字')
      const meta = makeMeta(resolved, 'epub-pandoc', 'section', { mode: 'epub', emptyPages: [], warnings: [] }, t0)
      const saved = FtStore.writeFulltext(dataDir, key, { meta, pages: segments })
      return { status: 'converted', attachmentKey: key, meta: saved.meta }
    }
    // pdf
    if (m === 'epub-pandoc') throw new HttpError(400, 'PDF 附件应使用文字层提取')
    let got
    try { got = await getProbe(resolved) } catch (error) { throw new HttpError(422, error.message || 'PDF 文字层提取失败') }
    if (m === 'auto' && !got.probe.ok) {
      return {
        status: 'needsOcr', attachmentKey: key, probe: got.probe,
        message: `文字层不足（平均 ${got.probe.avgCharsPerPage} 字/页），疑似扫描版，需要 OCR`,
      }
    }
    const segments = pagesToSegments(got.pages)
    const totalChars = segments.reduce((n, s) => n + s.chars, 0)
    if (!totalChars) throw new HttpError(422, 'PDF 中没有提取到文字，可能需要 OCR')
    const meta = makeMeta(resolved, 'pdftotext', 'page', qualityOfPages(got.pages), t0)
    const saved = FtStore.writeFulltext(dataDir, key, { meta, pages: segments })
    return { status: 'converted', attachmentKey: key, meta: saved.meta }
  })()
  inflight.set(fk, run)
  try { return await run } finally { inflight.delete(fk) }
}

/* ── 读取 / 删除 / 清理 ───────────────────────────────────── */

export function readFulltext(store, attachmentKey) {
  const meta = FtStore.readMeta(store.dataDir, attachmentKey)
  if (!meta) return null
  const markdown = FtStore.readDocMarkdown(store.dataDir, attachmentKey)
  if (markdown == null) return null
  return { meta, markdown }
}

export function deleteFulltext(store, attachmentKey) {
  const removed = FtStore.removeFulltext(store.dataDir, attachmentKey)
  return { ok: true, removed }
}

/** 供检索层读取：本项目文献中所有已转换且未过期的全文分段。 */
export function collectFulltextsForRetrieval(store, refs) {
  const dataDir = store.dataDir
  const out = []
  const seen = new Set()
  for (const ref of Array.isArray(refs) ? refs : []) {
    if (!ref) continue
    for (const att of attachmentsOfRef(ref)) {
      if (seen.has(att.key)) continue
      const meta = FtStore.readMeta(dataDir, att.key)
      if (!meta || meta.extractorVersion !== EXTRACTOR_VERSION) continue
      const resolved = resolveAttachmentFile(att)
      if (resolved && !isMetaFresh(meta, resolved)) continue
      const pages = FtStore.readPages(dataDir, att.key)
      if (!Array.isArray(pages) || !pages.length) continue
      const hasText = pages.some(s => s && typeof s.text === 'string' && s.text.trim())
      if (!hasText) continue
      seen.add(att.key)
      out.push({
        attachmentKey: att.key,
        refKey: String(ref.key || ''),
        title: String(ref.title || att.title || '未命名文献'),
        unit: meta.unit || 'page',
        segments: pages.map(s => ({ page: s.page == null ? null : Number(s.page), heading: s.heading || null, text: String(s.text || '') })),
      })
    }
  }
  return out
}

export function derivedStats(store) {
  return FtStore.derivedStats(store.dataDir)
}

export function cleanDerived(store) {
  const before = FtStore.cleanDerived(store.dataDir)
  probeCache.clear()
  return before
}

/** 测试接缝：清空进程内探测缓存（不改磁盘）。 */
export function __clearFulltextProbeCache() {
  probeCache.clear()
}