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
import { extractEpubMarkdown, extractPandocMarkdown, splitMarkdownSections } from './epub.js'
import * as Sources from './sources.js'
import * as Adapters from './adapters.js'
import { extractPdfStructure } from './extractors/poppler-structure.js'
import * as OcrSettings from './ocr-settings.js'
import * as OcrQueue from './queue.js'
import { testDeepSeekOcrConnection, DEEPSEEK_OCR_MAX_PAGES } from './deepseek-ocr.js'
import * as LocalOcr from './local-ocr.js'
import * as Mineru from './mineru.js'
import { notePreviewText } from '../util.js'

/** 适配器版本：算法 / 输出归一化有变化时升一档，旧缓存自动判 stale（schema 1 会在读取时迁移）。 */
export const EXTRACTOR_VERSION = '2'
export const FULLTEXT_MODES = Object.freeze(['auto', 'pdftotext', 'epub-pandoc', 'deepseek-ocr', 'local-ocr', 'mineru', 'docling', 'markitdown'])
export const EXTRACTOR_LABELS = Object.freeze({
  pdftotext: '文字层提取', 'poppler-structure': '文字层结构化提取', 'epub-pandoc': 'EPUB 转写',
  'pandoc': '文档转写', 'plain-text': '纯文本', 'deepseek-ocr': 'OCR 识别', 'local-ocr': '本机 OCR', mineru: 'MinerU 识别',
  docling: 'Docling 转换', markitdown: 'MarkItDown 转换',
})
const ADAPTER_MODES = new Set(['docling', 'markitdown'])
const ADAPTER_EXTRACTORS = new Set(['docling', 'markitdown'])
const PROJECT_FILE_MODES = new Set(['auto', 'pdftotext', 'pandoc', 'epub-pandoc', 'docling', 'markitdown'])

/** 对外 OCR 设置视图 + 本机 OCR 可用性（tesseract / pdftoppm 是否就绪、可用语言）。 */
function publicOcrView(store) {
  const view = OcrSettings.publicOcrSettings(store.dataDir)
  const det = LocalOcr.detectLocalOcr()
  const mdet = Mineru.detectMineru({ binPath: view.mineruPath || '' })
  return {
    ...view,
    localOcr: { available: det.available, tesseract: det.tesseract, pdftoppm: det.pdftoppm, langs: det.langs, version: det.version },
    mineru: { configured: mdet.configured, available: mdet.available, bin: mdet.bin, name: mdet.name, version: mdet.version, message: mdet.message },
    // P3 增强转换器：只有本机 PATH 中探测得到的才 available=true（客户端只显示 available 的项）
    enhanced: Adapters.detectEnhancedAdapters().map(a => ({ id: a.id, label: a.label, desc: a.desc, available: a.available })),
  }
}

const probeCache = new Map()      // `${key}|${size}|${mtimeMs}` → Promise<{ pages, probe }>
const probeResult = new Map()     // `${key}|${size}|${mtimeMs}` → { ok, pageCount, avgCharsPerPage, … }（已出结果，摘要可同步读）
const inflight = new Map()        // `${dataDir}|${key}` → Promise<extract result>
const prepareFailAt = new Map()   // `${dataDir}|${key}` → 最近一次后台准备失败的时刻（冷却 10 分钟，避免反复重试）
const PREPARE_FAIL_COOLDOWN_MS = 10 * 60 * 1000
const OCR_EXTRACTORS = new Set(['deepseek-ocr', 'local-ocr', 'mineru'])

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

function resolveZoteroStorageAttachment(att) {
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
    if (!st.isFile()) return null
    return {
      key, filePath, fileName: pick,
      size: st.size, mtimeMs: Math.round(st.mtimeMs),
      kind: attachmentKind(att, pick),
      source: 'zotero',
    }
  } catch { return null }
}

/**
 * 在 <zoteroDataDir>/storage/<attachmentKey>/ 下找到附件文件；找不到时（P3）再看项目级链接文件路径兜底。
 * ctx = { store, projectId }（可选；不传则只查 Zotero 存储，保持旧行为）。
 */
export function resolveAttachmentFile(att, ctx = {}) {
  const direct = resolveZoteroStorageAttachment(att)
  if (direct) return direct
  const key = String((att && att.key) || '')
  const store = ctx && ctx.store
  if (!store || !/^[A-Za-z0-9]{1,64}$/.test(key)) return null
  let linked = ''
  try { linked = Sources.linkedAttachmentPath(store, key, ctx.projectId || '') } catch { linked = '' }
  if (!linked) return null
  try {
    const st = fs.statSync(linked)
    if (!st.isFile()) return null
    const fileName = path.basename(linked)
    return {
      key, filePath: linked, fileName,
      size: st.size, mtimeMs: Math.round(st.mtimeMs),
      kind: attachmentKind(att, fileName),
      source: 'zotero-linked',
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
  const p = runPdftotextPages(resolved.filePath).then(pages => {
    const probe = probePages(pages)
    probeResult.set(ck, probe)
    return { pages, probe }
  })
  probeCache.set(ck, p)
  p.catch(() => { if (probeCache.get(ck) === p) { probeCache.delete(ck); probeResult.delete(ck) } })
  return p
}

function cachedProbeOf(resolved) {
  return probeResult.get(`${resolved.key}|${resolved.size}|${resolved.mtimeMs}`) || null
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
export async function attachmentFulltextStatus(store, att, { probe = true, projectId = '' } = {}) {
  const dataDir = store.dataDir
  const key = String(att.key)
  const job = OcrQueue.jobForAttachment(dataDir, key)
  if (job && job.state === 'running') {
    return {
      attachmentKey: key, status: 'running', jobId: job.jobId,
      progress: { pagesDone: job.pagesDone, pagesTotal: job.pagesTotal, batchesDone: job.batchesDone, batchesTotal: job.batchesTotal },
    }
  }
  if (inflight.has(flightKey(store, key))) return { attachmentKey: key, status: 'running' }
  const resolved = resolveAttachmentFile(att, { store, projectId })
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
    const row = {
      ...base,
      status: 'needsOcr',
      message: `文字层不足（平均 ${got.probe.avgCharsPerPage} 字/页），疑似扫描版，需要 OCR`,
    }
    // OCR 进度线索：最近一次任务（失败 / 中止 / 取消，可继续）与已落盘的逐页进度
    if (job && job.state !== 'done') {
      row.ocrJob = {
        jobId: job.jobId, state: job.state, message: job.message || '',
        pagesDone: job.pagesDone, pagesTotal: job.pagesTotal || got.probe.pageCount,
        resumable: Boolean(job.resumable), errorCode: job.errorCode || '',
      }
    }
    const partial = OcrQueue.partialOf(dataDir, key)
    if (partial) row.ocrPartial = { pagesDone: partial.pagesDone, billedPages: partial.billedPages }
    return row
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
export async function projectFulltextStatus(store, refs, { attachmentKey, refKey, projectId = '' } = {}) {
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
    const st = await attachmentFulltextStatus(store, att, { projectId })
    return { ...st, refKey: String(ref.key || ''), refTitle: String(ref.title || '') }
  })
  return { attachments: rows, ocr: publicOcrView(store) }
}

/* ── 零点击准备（P0）：概览 / 后台补齐 / 检索前兜底 ─────────── */

function prepareFailActive(dataDir, key) {
  const at = prepareFailAt.get(`${dataDir}|${key}`) || 0
  return at > 0 && Date.now() - at < PREPARE_FAIL_COOLDOWN_MS
}

/**
 * 项目全文概览：只读 meta.json / 文件存在性 / 进程内探测缓存，不逐个跑 pdftotext。
 * 状态：converted / extractable（已确认有文字层，待准备）/ pending（还没探测）/ needsOcr /
 *      running / stale / failed / missing / unsupported。
 */
export function fulltextSummary(store, refs, { projectId = '' } = {}) {
  const dataDir = store.dataDir
  const items = []
  const summary = { total: 0, converted: 0, todo: 0, needsOcr: 0, running: 0, stale: 0, failed: 0, missing: 0, unsupported: 0 }
  const seen = new Set()
  for (const ref of Array.isArray(refs) ? refs : []) {
    if (!ref) continue
    for (const att of attachmentsOfRef(ref)) {
      if (seen.has(att.key)) continue
      seen.add(att.key)
      const key = att.key
      const job = OcrQueue.jobForAttachment(dataDir, key)
      const resolved = resolveAttachmentFile(att, { store, projectId })
      const meta = FtStore.readMeta(dataDir, key)
      const kind = resolved ? resolved.kind : attachmentKind(att, '')
      const row = { attachmentKey: key, refKey: String(ref.key || ''), kind, filename: resolved ? resolved.fileName : (att.filename || att.title || ''), status: 'unknown' }
      if (job && job.state === 'running') {
        row.status = 'running'
        row.jobId = job.jobId
        row.progress = { pagesDone: job.pagesDone, pagesTotal: job.pagesTotal, batchesDone: job.batchesDone, batchesTotal: job.batchesTotal }
      } else if (meta && (resolved ? isMetaFresh(meta, resolved) : meta.extractorVersion === EXTRACTOR_VERSION)) {
        row.status = 'converted'
        Object.assign(row, metaSummary(meta))
        if (!resolved) row.sourceMissing = true
      } else if (!resolved) {
        row.status = meta ? 'stale' : 'missing'
      } else if (meta) {
        row.status = 'stale'
      } else if (prepareFailActive(dataDir, key)) {
        row.status = 'failed'
      } else if (kind === 'epub') {
        row.status = 'extractable'
      } else if (kind === 'pdf') {
        const probe = cachedProbeOf(resolved)
        if (probe) row.status = probe.ok ? 'extractable' : 'needsOcr'
        else if ((job && job.state !== 'done') || OcrQueue.partialOf(dataDir, key)) row.status = 'needsOcr'
        else row.status = 'pending'
      } else {
        row.status = 'unsupported'
      }
      const st = row.status
      if (st === 'pending' || st === 'extractable') summary.todo += 1
      else if (summary[st] !== undefined) summary[st] += 1
      summary.total += 1
      items.push(row)
    }
  }
  return { items, summary, ocr: publicOcrView(store) }
}

/** 需要后台准备的附件：PDF / EPUB、未转换或仅文字层已过期；跳过 OCR 缓存（不自动重跑）、扫描版（已探测不可用）与冷却中的失败项。 */
function prepareTargets(store, refs, projectId = '') {
  const dataDir = store.dataDir
  const out = []
  const seen = new Set()
  for (const ref of Array.isArray(refs) ? refs : []) {
    if (!ref) continue
    for (const att of attachmentsOfRef(ref)) {
      if (seen.has(att.key)) continue
      seen.add(att.key)
      const resolved = resolveAttachmentFile(att, { store, projectId })
      if (!resolved || (resolved.kind !== 'pdf' && resolved.kind !== 'epub')) continue
      const meta = FtStore.readMeta(dataDir, att.key)
      if (meta && isMetaFresh(meta, resolved)) continue
      if (meta && (OCR_EXTRACTORS.has(meta.extractor) || ADAPTER_EXTRACTORS.has(meta.extractor))) continue
      if (prepareFailActive(dataDir, att.key)) continue
      const job = OcrQueue.jobForAttachment(dataDir, att.key)
      if (job && job.state === 'running') continue
      if (resolved.kind === 'pdf') {
        const probe = cachedProbeOf(resolved)
        if (probe && !probe.ok) continue
      }
      out.push({ ref, att })
    }
  }
  return out
}

/**
 * 后台自动准备（零点击）：只为「有文字层的 PDF / EPUB」生成派生全文；不 OCR、不联网。
 * 幂等；limit 控制单次最多处理几篇，客户端可分批调用直到 remaining=0。
 * 返回 { prepared, failed, needsOcr, remaining, total, summary }。
 */
export async function prepareProjectFulltext(store, projectId, refs, { limit = 4, timeBudgetMs = 15000 } = {}) {
  if (fulltextDisabled()) return { prepared: 0, failed: 0, needsOcr: 0, remaining: 0, total: 0, disabled: true }
  const t0 = Date.now()
  const targets = prepareTargets(store, refs, projectId)
  let prepared = 0
  let failed = 0
  let needsOcr = 0
  let touched = 0
  for (const { ref, att } of targets) {
    if (touched >= Math.max(1, Number(limit) || 1) || Date.now() - t0 > Math.max(500, Number(timeBudgetMs) || 15000)) break
    touched += 1
    try {
      const res = await extractAttachment(store, ref, att, { mode: 'auto', projectId, textOnly: true })
      if (res && res.status === 'converted') prepared += 1
      else if (res && res.status === 'needsOcr') needsOcr += 1
      else if (res && res.status !== 'running') { failed += 1; prepareFailAt.set(`${store.dataDir}|${att.key}`, Date.now()) }
    } catch {
      failed += 1
      prepareFailAt.set(`${store.dataDir}|${att.key}`, Date.now())
    }
  }
  const sm = fulltextSummary(store, refs, { projectId })
  return { prepared, failed, needsOcr, remaining: sm.summary.todo, total: targets.length, summary: sm.summary }
}

/** 检索前兜底：有时限地补齐文字层 / EPUB（扫描版与 OCR 缓存不动），保证「刚同步就问 AI」也能命中。 */
export async function prepareTextLayerQuick(store, refs, { timeBudgetMs = 2500, limit = 6, projectId = '' } = {}) {
  if (fulltextDisabled()) return { prepared: 0 }
  const t0 = Date.now()
  let prepared = 0
  let touched = 0
  for (const { ref, att } of prepareTargets(store, refs, projectId)) {
    if (touched >= limit || Date.now() - t0 > timeBudgetMs) break
    touched += 1
    try {
      const res = await extractAttachment(store, ref, att, { mode: 'auto', textOnly: true })
      if (res && res.status === 'converted') prepared += 1
    } catch { /* 兜底失败不影响检索；留给后台队列 */ }
  }
  return { prepared }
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
 * 「自动」策略：扫描版默认用哪个引擎 —— 本机 tesseract 可用 → 本机（离线免费）；
 * 否则已配置云端 Key → DeepSeek（仍走确认门）；否则 MinerU 可用 → MinerU；否则仅文字层。
 * 显式指定的 mode（deepseek-ocr / local-ocr / mineru）不受设置里的策略限制（行内选择用）。
 */
export function resolveAutoOcrEngine(settings) {
  const s = settings || {}
  if (s.engine && s.engine !== 'auto') return s.engine
  const local = LocalOcr.detectLocalOcr()
  if (local.available) return 'local-ocr'
  if (s.apiKey) return 'deepseek'
  const mdet = Mineru.detectMineru({ binPath: s.mineruPath || '' })
  if (mdet.available) return 'mineru'
  return 'text-layer-only'
}

/**
 * OCR 分支（P1）：扫描版 PDF 走 OCR。
 * 返回 needsConfirm（尚未确认上传，不扣费）或 running（已入队，带 jobId）；参数 / 配置问题抛 HttpError。
 */
function startOcrOrNeedsConfirm({ store, ref, att, resolved, got, m, confirmCloud, projectId }) {
  const settings = OcrSettings.readOcrSettings(store.dataDir)
  const explicitCloud = m === 'deepseek-ocr'
  const explicitLocal = m === 'local-ocr'
  const explicitMineru = m === 'mineru'
  const explicit = explicitCloud || explicitLocal || explicitMineru
  const engine = explicitLocal ? 'local-ocr' : explicitCloud ? 'deepseek' : explicitMineru ? 'mineru' : resolveAutoOcrEngine(settings)
  const needsOcrRow = message => ({
    status: 'needsOcr', attachmentKey: att.key, probe: got.probe,
    message: message || (explicit
      ? '尚未配置 OCR 引擎（设置 → 文献全文）'
      : `文字层不足（平均 ${got.probe.avgCharsPerPage} 字/页），疑似扫描版，需要 OCR`),
  })
  if (engine !== 'deepseek' && engine !== 'local-ocr' && engine !== 'mineru') return needsOcrRow()
  const pageCount = Math.max(1, Number(got.probe.pageCount) || 1)
  const existing = OcrQueue.jobForAttachment(store.dataDir, att.key)
  const refKey = String(ref.key || '')
  const refTitle = String(ref.title || '')

  // 本机 OCR（P2）：离线、免费、无需确认；引擎不可用时给出明确原因
  if (engine === 'local-ocr') {
    const det = LocalOcr.detectLocalOcr()
    if (!det.available) {
      const msg = '本机 OCR 不可用：未检测到 tesseract 或 pdftoppm'
      if (explicitLocal) throw new HttpError(400, msg)
      return needsOcrRow(msg)
    }
    const base = { attachmentKey: att.key, pages: pageCount, batchPages: 1, purpose: 'tesseract', estYuan: 0, pricePer1000Pages: 0 }
    if (existing && existing.state === 'running') {
      return { status: 'running', ...base, jobId: existing.jobId, batches: existing.batchesTotal, resumed: true }
    }
    const job = OcrQueue.enqueueOcrJob({
      store, projectId, refKey, refTitle, attachmentKey: att.key, resolved, pageCount, extractorVersion: EXTRACTOR_VERSION, engine: 'local-ocr',
    })
    return { status: 'running', ...base, jobId: job.jobId, batches: job.batchesTotal || pageCount, resumed: job.pagesDone > 0 }
  }

  // MinerU（P2 可选）：外部 CLI，离线免费、不需确认门；整篇一次跑完
  if (engine === 'mineru') {
    const det = Mineru.detectMineru({ binPath: settings.mineruPath })
    if (!det.available) {
      const msg = 'MinerU 不可用：' + (det.message || '请在 设置 → 文献全文 填写 MinerU 可执行文件路径')
      if (explicitMineru) throw new HttpError(400, msg)
      return needsOcrRow(msg)
    }
    const base = { attachmentKey: att.key, pages: pageCount, batchPages: 0, purpose: 'mineru', estYuan: 0, pricePer1000Pages: 0 }
    if (existing && existing.state === 'running') {
      return { status: 'running', ...base, jobId: existing.jobId, batches: 1, resumed: true }
    }
    const job = OcrQueue.enqueueOcrJob({
      store, projectId, refKey, refTitle, attachmentKey: att.key, resolved, pageCount, extractorVersion: EXTRACTOR_VERSION, engine: 'mineru',
    })
    return { status: 'running', ...base, jobId: job.jobId, batches: 1, resumed: false }
  }

  // DeepSeek OCR（P1）：需 Key 与确认门
  if (!settings.apiKey) {
    if (explicitCloud) throw new HttpError(400, '尚未配置 DeepSeek OCR API Key（设置 → 文献全文）')
    return needsOcrRow()
  }
  if (pageCount > DEEPSEEK_OCR_MAX_PAGES) {
    throw new HttpError(400, `PDF 共 ${pageCount} 页，超过 DeepSeek OCR 单文件 ${DEEPSEEK_OCR_MAX_PAGES} 页上限`)
  }
  const base = {
    attachmentKey: att.key, pages: pageCount, batchPages: settings.batchPages, purpose: settings.purpose,
    estYuan: OcrSettings.estimateOcrCostYuan(pageCount), pricePer1000Pages: OcrSettings.OCR_PRICE_PER_1000_PAGES,
  }
  if (existing && existing.state === 'running') {
    return { status: 'running', ...base, jobId: existing.jobId, batches: existing.batchesTotal, resumed: true }
  }
  if (OcrSettings.needsCloudConfirm(settings, confirmCloud)) {
    const partial = OcrQueue.partialOf(store.dataDir, att.key)
    return {
      status: 'needsConfirm', ...base,
      resumeFrom: partial ? partial.pagesDone : 0,
      message: `将把《${String(ref.title || att.filename || '未命名文献')}》共 ${pageCount} 页上传到 DeepSeek 识别`,
    }
  }
  const job = OcrQueue.enqueueOcrJob({
    store, projectId, refKey, refTitle, attachmentKey: att.key, resolved, pageCount, extractorVersion: EXTRACTOR_VERSION, engine: 'deepseek',
  })
  return { status: 'running', ...base, jobId: job.jobId, batches: job.batchesTotal || Math.ceil(pageCount / settings.batchPages), resumed: job.pagesDone > 0 }
}

/**
 * 提取一个附件的全文并写入派生缓存。
 * 返回 { status:'converted', meta }；扫描版在 auto 下返回 { status:'needsOcr', probe, message }，不写缓存、不发任何外部请求。
 * P1：mode 含 deepseek-ocr；OCR 需 confirmCloud:true（或设置为「本项目不再提示」）才入队，否则返回 { status:'needsConfirm' }（不扣费）。
 */
export async function extractAttachment(store, ref, att, { mode = 'auto', confirmCloud = false, projectId = '', textOnly = false } = {}) {
  assertEnabled()
  const m = String(mode || 'auto')
  if (!FULLTEXT_MODES.includes(m)) throw new HttpError(400, '不支持的转换方式（可选：auto / pdftotext / epub-pandoc / deepseek-ocr / local-ocr / mineru / docling / markitdown）')
  const key = String(att.key)
  const resolved = resolveAttachmentFile(att, { store, projectId })
  if (!resolved) throw new HttpError(404, '本机 Zotero 存储中找不到该附件文件（也可在文献详情里指定本机文件路径）')
  if (resolved.kind !== 'pdf' && resolved.kind !== 'epub') throw new HttpError(400, '这类附件暂不支持提取全文')

  const fk = flightKey(store, key)
  if (inflight.has(fk)) return inflight.get(fk)
  const run = (async () => {
    const t0 = Date.now()
    const dataDir = store.dataDir
    // P3 增强转换器（显式选择才用）：Docling / MarkItDown → Markdown；不参与 auto 流程
    if (ADAPTER_MODES.has(m)) {
      let md
      try { md = await Adapters.runAdapterMarkdown(m, resolved.filePath) } catch (error) { throw new HttpError(422, error.message || '增强转换失败') }
      const segments = splitMarkdownSections(md)
      if (!segments.length) throw new HttpError(422, '没有提取到文字')
      const meta = makeMeta(resolved, m, 'section', { mode: 'adapter', emptyPages: [], warnings: [] }, t0)
      const saved = FtStore.writeFulltext(dataDir, key, { meta, pages: segments, markdown: md })
      return { status: 'converted', attachmentKey: key, meta: saved.meta }
    }
    if (resolved.kind === 'epub') {
      if (m === 'pdftotext') throw new HttpError(400, 'EPUB 附件应使用 EPUB 提取')
      if (m === 'deepseek-ocr' || m === 'local-ocr' || m === 'mineru') throw new HttpError(400, 'EPUB 附件无需 OCR，直接提取即可')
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
    const ocrCtx = { store, ref, att, resolved, got, m, confirmCloud, projectId }
    if (m === 'deepseek-ocr' || m === 'local-ocr' || m === 'mineru') return startOcrOrNeedsConfirm(ocrCtx)
    if (m === 'auto' && !got.probe.ok) {
      // textOnly：后台自动准备 / 检索前兜底只做文字层与 EPUB，不替用户发起 OCR（扫描版留给行内「识别此篇」）
      if (textOnly) {
        return {
          status: 'needsOcr', attachmentKey: key, probe: got.probe,
          message: `文字层不足（平均 ${got.probe.avgCharsPerPage} 字/页），疑似扫描版，需要 OCR`,
        }
      }
      // auto：文字层不足时按「自动」策略选引擎；DeepSeek 仍走确认门（needsConfirm 不扣费），本机 / MinerU 免费直接入队
      return startOcrOrNeedsConfirm(ocrCtx)
    }
    // P1：优先用 poppler 结构化重建（去页眉页脚 / 双栏 / 标题→目录 / 归段）；工具缺失或无法解析时回退 pdftotext 纯文本
    if (m !== 'pdftotext') {
      const structured = await extractPdfStructure(resolved.filePath)
      if (structured && structured.pages.length) {
        const meta = makeMeta(resolved, 'poppler-structure', 'page', structured.quality, t0)
        meta.toc = structured.toc
        meta.pageCount = structured.quality.pageCount
        const saved = FtStore.writeFulltext(dataDir, key, { meta, pages: structured.pages, markdown: structured.markdown })
        return { status: 'converted', attachmentKey: key, meta: saved.meta }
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

/**
 * 阅读层批注高亮（P2）：从项目笔记里挑出这篇文献（附件）的 Zotero 批注，给阅读层按 quote 匹配高亮与回链。
 * 返回 [{ annotationId, page, color, type, quote, comment }]；quote 取批注正文的第一段（Zotero 的 content 把原文与评论拼在一起）。
 */
export function annotationsForAttachment(notes, ref, att) {
  const refKey = String((ref && ref.key) || '')
  const attKey = String((att && att.key) || '')
  const pdfKey = String((ref && ref.pdfKey) || attKey)
  const out = []
  const seen = new Set()
  for (const n of Array.isArray(notes) ? notes : []) {
    if (!n || n.kind !== 'zotero-annotation' || !n.source || typeof n.source !== 'object') continue
    const src = n.source
    if (src.kind && src.kind !== 'zotero-annotation') continue
    const srcAtt = String(src.attachmentKey || '')
    const srcItem = String(src.itemKey || '')
    const matchAtt = srcAtt
      ? (srcAtt === attKey || srcAtt === pdfKey)
      : (srcItem && (srcItem === refKey || srcItem === pdfKey))
    if (!matchAtt) continue
    const annotationId = String(src.annotationId || n.id || '')
    if (!annotationId || seen.has(annotationId)) continue
    seen.add(annotationId)
    // 先在原始文本上按空行分段（Zotero 批注：首段是被高亮的原文，其余是作者自己的评论），再压缩空白
    const raw = String(n.content == null ? '' : n.content).replace(/\r\n?/g, '\n')
    const paras = raw.split(/\n{2,}/).map(s => String(notePreviewText(s, 4000) || '').replace(/\s+/g, ' ').trim()).filter(Boolean)
    if (!paras.length) continue
    const quote = paras[0].slice(0, 2000)
    const comment = paras.slice(1).join('\n').slice(0, 4000)
    const pageNum = Number(src.page)
    out.push({
      annotationId,
      page: Number.isFinite(pageNum) && pageNum > 0 ? pageNum : null,
      color: String(src.color || ''),
      type: String(src.annotationType || 'highlight'),
      quote,
      comment,
      itemKey: srcItem,
      noteId: String(n.id || ''),
    })
  }
  return out
}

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
export function collectFulltextsForRetrieval(store, refs, { projectId = '' } = {}) {
  const dataDir = store.dataDir
  const out = []
  const seen = new Set()
  for (const ref of Array.isArray(refs) ? refs : []) {
    if (!ref) continue
    for (const att of attachmentsOfRef(ref)) {
      if (seen.has(att.key)) continue
      const meta = FtStore.readMeta(dataDir, att.key)
      if (!meta || meta.extractorVersion !== EXTRACTOR_VERSION) continue
      const resolved = resolveAttachmentFile(att, { store, projectId })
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
  probeResult.clear()
  return before
}

/* ── OCR 设置 / 任务（P1） ────────────────────────────────── */

export function getOcrSettings(store) {
  return publicOcrView(store)
}

export function updateOcrSettings(store, patch) {
  const p = patch && typeof patch === 'object' ? patch : {}
  OcrSettings.saveOcrSettings(store.dataDir, p)
  if (p.mineruPath !== undefined) Mineru.__clearMineruDetectCache()
  return publicOcrView(store)
}

/** 探活（GET {baseUrl}/models，不上传文件、不扣费）。返回 { ok, latencyMs, message }（已脱敏）。 */
export async function testOcrConnection(store, { fetchImpl } = {}) {
  const s = OcrSettings.readOcrSettings(store.dataDir)
  if (!s.apiKey) return { ok: false, latencyMs: 0, message: '尚未配置 DeepSeek OCR API Key' }
  return testDeepSeekOcrConnection({ baseUrl: s.baseUrl, apiKey: s.apiKey, fetchImpl })
}

export function projectOcrJobs(store, projectId) {
  return { jobs: OcrQueue.listJobs(store.dataDir, { projectId }) }
}

export function cancelOcrJob(store, projectId, jobId) {
  const job = OcrQueue.getJob(store.dataDir, jobId)
  if (!job || String(job.projectId) !== String(projectId)) throw new HttpError(404, '没有这个 OCR 任务')
  return { ok: true, job: OcrQueue.cancelJob(store.dataDir, jobId) }
}

/** 「继续」：只补缺失批次（逐页进度已在 partial/ 里）。返回 needsConfirm 或 running。 */
export function resumeOcrJob(store, projectId, refs, jobId, { confirmCloud = false } = {}) {
  assertEnabled()
  const job = OcrQueue.getJob(store.dataDir, jobId)
  if (!job || String(job.projectId) !== String(projectId)) throw new HttpError(404, '没有这个 OCR 任务')
  if (job.state === 'running') return { status: 'running', attachmentKey: job.attachmentKey, jobId: job.jobId, pages: job.pagesTotal }
  const target = findProjectAttachment(refs, job.attachmentKey)
  if (!target) throw new HttpError(404, '本项目文献中没有这个附件')
  const settings = OcrSettings.readOcrSettings(store.dataDir)
  const engine = job.engine === 'local-ocr' ? 'local-ocr' : job.engine === 'mineru' ? 'mineru' : 'deepseek'
  if (engine === 'mineru') throw new HttpError(400, 'MinerU 识别不支持续跑，请回到文献详情重新点「重新 OCR」')
  const resolved = resolveAttachmentFile(target.att, { store, projectId })
  if (!resolved || resolved.kind !== 'pdf') throw new HttpError(404, '本机 Zotero 存储中找不到该附件文件')
  const total = Math.max(1, Number(job.pagesTotal) || 1)
  const partial = OcrQueue.partialOf(store.dataDir, job.attachmentKey)
  const done = partial ? partial.pagesDone : 0
  const remaining = Math.max(1, total - done)
  if (engine === 'local-ocr') {
    if (!LocalOcr.detectLocalOcr().available) throw new HttpError(400, '本机 OCR 不可用：未检测到 tesseract 或 pdftoppm')
    const next = OcrQueue.enqueueOcrJob({
      store, projectId, refKey: String(target.ref.key || ''), refTitle: String(target.ref.title || ''),
      attachmentKey: job.attachmentKey, resolved, pageCount: total, extractorVersion: EXTRACTOR_VERSION, engine: 'local-ocr',
    })
    return { status: 'running', attachmentKey: job.attachmentKey, pages: total, resumeFrom: done, estYuan: 0, pricePer1000Pages: 0, jobId: next.jobId, resumed: true }
  }
  if (!settings.apiKey) throw new HttpError(400, '尚未配置 DeepSeek OCR API Key（设置 → 文献全文）')
  const base = {
    attachmentKey: job.attachmentKey, pages: total, resumeFrom: done,
    estYuan: OcrSettings.estimateOcrCostYuan(remaining), pricePer1000Pages: OcrSettings.OCR_PRICE_PER_1000_PAGES,
  }
  if (OcrSettings.needsCloudConfirm(settings, confirmCloud)) {
    return { status: 'needsConfirm', ...base, message: `将把《${String(target.ref.title || '未命名文献')}》剩余 ${remaining} 页继续上传到 DeepSeek 识别` }
  }
  const next = OcrQueue.enqueueOcrJob({
    store, projectId, refKey: String(target.ref.key || ''), refTitle: String(target.ref.title || ''),
    attachmentKey: job.attachmentKey, resolved, pageCount: total, extractorVersion: EXTRACTOR_VERSION, engine: 'deepseek',
  })
  return { status: 'running', ...base, jobId: next.jobId, resumed: true }
}

/* ── 项目资料（P3）：资料页签的 PDF / DOCX / HTML / TXT 走同一个全文层，docId = file-<fid> ── */

export function findProjectFile(store, projectId, fileId) {
  const fid = String(fileId || '').trim()
  if (!fid) return null
  const files = store.getFiles(projectId) || []
  return files.find(f => f && String(f.id) === fid) || null
}

/** 单个项目资料的全文状态（形状与附件行对齐，多带 docId / fileId / source）。 */
export async function projectFileFulltextStatus(store, projectId, file, { probe = true } = {}) {
  const fid = String((file && file.id) || '')
  const docId = Sources.makeProjectFileDocId(fid)
  if (!docId) return { docId: '', fileId: fid, source: 'project-file', status: 'unsupported', message: '无效的资料标识' }
  if (inflight.has(flightKey(store, docId))) return { docId, fileId: fid, source: 'project-file', status: 'running' }
  const resolved = Sources.resolveProjectFile(store, projectId, file)
  const kind = resolved ? resolved.kind : Sources.projectFileKind(file)
  const base = {
    docId, fileId: fid, source: 'project-file', kind,
    filename: resolved ? resolved.fileName : String((file && file.name) || ''),
  }
  const meta = FtStore.readMeta(store.dataDir, docId)
  if (meta && isMetaFresh(meta, resolved)) return { ...base, status: 'converted', ...metaSummary(meta) }
  if (!resolved) return { ...base, status: meta ? 'stale' : 'missing', message: '项目资料原文件已丢失' }
  if (!Sources.PROJECT_FILE_EXTRACTABLE.includes(kind)) return { ...base, status: 'unsupported', message: '这类资料不支持提取全文' }
  const stale = Boolean(meta)
  if (kind === 'pdf') {
    if (!probe) return { ...base, status: stale ? 'stale' : 'unknown' }
    let got
    try { got = await getProbe(resolved) } catch (error) { return { ...base, status: 'failed', message: error.message || 'PDF 文字层探测失败' } }
    base.pageCount = got.probe.pageCount
    base.avgCharsPerPage = got.probe.avgCharsPerPage
    if (stale) return { ...base, status: 'stale', message: '源文件有变化，需要重新准备' }
    if (got.probe.ok) return { ...base, status: 'extractable' }
    return { ...base, status: 'needsOcr', message: `文字层不足（平均 ${got.probe.avgCharsPerPage} 字/页），疑似扫描版（资料暂不自动 OCR；可用 Zotero 文献识别或增强转换器）` }
  }
  if (stale) return { ...base, status: 'stale', message: '源文件有变化，需要重新准备' }
  return { ...base, status: 'extractable' }
}

/** 资料页签项目的全文概况（同步、便宜：只看 meta 与探测缓存）。todo = 还可在后台自动准备的数量。 */
export function projectFilesSummary(store, projectId) {
  const summary = { total: 0, converted: 0, todo: 0, needsOcr: 0, running: 0, stale: 0, failed: 0, missing: 0, unsupported: 0 }
  const dataDir = store.dataDir
  for (const file of store.getFiles(projectId) || []) {
    if (!file) continue
    const resolved = Sources.resolveProjectFile(store, projectId, file)
    const kind = resolved ? resolved.kind : Sources.projectFileKind(file)
    if (!Sources.PROJECT_FILE_EXTRACTABLE.includes(kind)) continue
    const docId = Sources.makeProjectFileDocId(file.id)
    if (!docId) continue
    summary.total += 1
    const meta = FtStore.readMeta(dataDir, docId)
    if (!resolved) { summary[meta ? 'stale' : 'missing'] += 1; continue }
    if (meta && isMetaFresh(meta, resolved)) { summary.converted += 1; continue }
    if (meta) { summary.stale += 1; continue }
    if (inflight.has(flightKey(store, docId))) { summary.running += 1; continue }
    if (prepareFailActive(dataDir, docId)) { summary.failed += 1; continue }
    if (kind === 'pdf') {
      const probe = cachedProbeOf(resolved)
      if (probe) summary[probe.ok ? 'todo' : 'needsOcr'] += 1
      else summary.todo += 1
    } else {
      summary.todo += 1
    }
  }
  return summary
}

/**
 * 提取一个项目资料的派生全文（Markdown）并写入同一派生缓存。
 * 支持：PDF（poppler 结构化 / pdftotext 文字层）、DOCX / HTML / EPUB（pandoc → GFM）、Markdown / TXT（直读）、
 * 以及显式 mode=docling / markitdown 的增强转换。扫描版 PDF 返回 { status:'needsOcr' }，不写缓存、不发外部请求。
 */
export async function extractProjectFile(store, projectId, file, { mode = 'auto', textOnly = true } = {}) {
  assertEnabled()
  const m = String(mode || 'auto')
  if (!PROJECT_FILE_MODES.has(m)) throw new HttpError(400, '不支持的转换方式（资料可选：auto / pdftotext / pandoc / docling / markitdown）')
  const resolved = Sources.resolveProjectFile(store, projectId, file)
  if (!resolved) throw new HttpError(404, '项目资料原文件已丢失')
  if (!Sources.PROJECT_FILE_EXTRACTABLE.includes(resolved.kind)) throw new HttpError(400, '这类资料暂不支持提取全文')
  const docId = resolved.docId
  const fk = flightKey(store, docId)
  if (inflight.has(fk)) return inflight.get(fk)
  const run = (async () => {
    const t0 = Date.now()
    const dataDir = store.dataDir
    const kind = resolved.kind
    const done = (saved, extra = {}) => ({ status: 'converted', docId, fileId: resolved.fileId, ...extra, meta: saved.meta })

    if (ADAPTER_MODES.has(m) || m === 'docling' || m === 'markitdown') {
      let md
      try { md = await Adapters.runAdapterMarkdown(m, resolved.filePath) } catch (error) { throw new HttpError(422, error.message || '增强转换失败') }
      const segments = splitMarkdownSections(md)
      if (!segments.length) throw new HttpError(422, '没有提取到文字')
      const meta = makeMeta(resolved, m, 'section', { mode: 'adapter', emptyPages: [], warnings: [] }, t0)
      return done(FtStore.writeFulltext(dataDir, docId, { meta, pages: segments, markdown: md }))
    }

    if (kind === 'markdown' || kind === 'txt') {
      if (m !== 'auto' && m !== 'pandoc' && m !== 'pdftotext') {
        if (m === 'epub-pandoc') throw new HttpError(400, '纯文本资料直接读取即可，不需要 pandoc')
      }
      let md = ''
      try { md = fs.readFileSync(resolved.filePath, 'utf8') } catch (error) { throw new HttpError(422, '读取资料失败：' + (error.message || '')) }
      md = md.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim()
      if (md.length > 6_000_000) md = md.slice(0, 6_000_000)
      if (!md) throw new HttpError(422, '资料中没有文字')
      const segments = kind === 'markdown' ? splitMarkdownSections(md) : [{ page: null, heading: null, chars: md.length, text: md }]
      if (!segments.length) segments.push({ page: null, heading: null, chars: md.length, text: md })
      const meta = makeMeta(resolved, 'plain-text', 'section', { mode: kind, emptyPages: [], warnings: [] }, t0)
      meta.pages = segments.length
      return done(FtStore.writeFulltext(dataDir, docId, { meta, pages: segments, markdown: md }))
    }

    if (kind === 'docx' || kind === 'html' || kind === 'epub') {
      if (m === 'pdftotext') throw new HttpError(400, '这类资料请用文档转写（pandoc）提取')
      const fmt = kind === 'html' ? 'html' : kind === 'docx' ? 'docx' : 'epub'
      let md
      try { md = await extractPandocMarkdown(resolved.filePath, fmt) } catch (error) { throw new HttpError(422, error.message || '文档转写失败') }
      const segments = splitMarkdownSections(md)
      if (!segments.length) throw new HttpError(422, '资料中没有提取到文字')
      const meta = makeMeta(resolved, kind === 'epub' ? 'epub-pandoc' : 'pandoc', 'section', { mode: kind, emptyPages: [], warnings: [] }, t0)
      return done(FtStore.writeFulltext(dataDir, docId, { meta, pages: segments, markdown: md }))
    }

    // pdf
    if (m === 'pandoc' || m === 'epub-pandoc') throw new HttpError(400, 'PDF 资料应使用文字层提取')
    let got
    try { got = await getProbe(resolved) } catch (error) { throw new HttpError(422, error.message || 'PDF 文字层提取失败') }
    if (!got.probe.ok) {
      return {
        status: 'needsOcr', docId, fileId: resolved.fileId, probe: got.probe,
        message: `文字层不足（平均 ${got.probe.avgCharsPerPage} 字/页），疑似扫描版（资料暂不自动 OCR）`,
      }
    }
    if (m !== 'pdftotext') {
      const structured = await extractPdfStructure(resolved.filePath)
      if (structured && structured.pages.length) {
        const meta = makeMeta(resolved, 'poppler-structure', 'page', structured.quality, t0)
        meta.toc = structured.toc
        meta.pageCount = structured.quality.pageCount
        return done(FtStore.writeFulltext(dataDir, docId, { meta, pages: structured.pages, markdown: structured.markdown }))
      }
    }
    const segments = pagesToSegments(got.pages)
    const totalChars = segments.reduce((n, s) => n + s.chars, 0)
    if (!totalChars) throw new HttpError(422, 'PDF 中没有提取到文字，可能需要 OCR')
    const meta = makeMeta(resolved, 'pdftotext', 'page', qualityOfPages(got.pages), t0)
    return done(FtStore.writeFulltext(dataDir, docId, { meta, pages: segments }))
  })()
  inflight.set(fk, run)
  try { return await run } finally { inflight.delete(fk) }
}

/**
 * 后台自动准备项目资料（零点击）：只做文字层 / 文档转写 / 纯文本，不 OCR、不联网。
 * 返回 { prepared, failed, needsOcr, remaining, total, summary }。
 */
export async function prepareProjectFiles(store, projectId, { limit = 4, timeBudgetMs = 15000 } = {}) {
  if (fulltextDisabled()) return { prepared: 0, failed: 0, needsOcr: 0, remaining: 0, total: 0, disabled: true }
  const t0 = Date.now()
  const dataDir = store.dataDir
  const targets = []
  for (const file of store.getFiles(projectId) || []) {
    if (!file) continue
    const resolved = Sources.resolveProjectFile(store, projectId, file)
    if (!resolved) continue
    if (!Sources.PROJECT_FILE_EXTRACTABLE.includes(resolved.kind)) continue
    const docId = resolved.docId
    const meta = FtStore.readMeta(dataDir, docId)
    if (meta && isMetaFresh(meta, resolved)) continue
    if (meta && (OCR_EXTRACTORS.has(meta.extractor) || ADAPTER_EXTRACTORS.has(meta.extractor))) continue
    if (prepareFailActive(dataDir, docId)) continue
    if (inflight.has(flightKey(store, docId))) continue
    if (resolved.kind === 'pdf') {
      const probe = cachedProbeOf(resolved)
      if (probe && !probe.ok) continue
    }
    targets.push(file)
  }
  let prepared = 0
  let failed = 0
  let needsOcr = 0
  let touched = 0
  for (const file of targets) {
    if (touched >= Math.max(1, Number(limit) || 1) || Date.now() - t0 > Math.max(500, Number(timeBudgetMs) || 15000)) break
    touched += 1
    const docId = Sources.makeProjectFileDocId(file.id)
    try {
      const res = await extractProjectFile(store, projectId, file, { mode: 'auto', textOnly: true })
      if (res && res.status === 'converted') prepared += 1
      else if (res && res.status === 'needsOcr') needsOcr += 1
      else if (res && res.status !== 'running') { failed += 1; prepareFailAt.set(`${dataDir}|${docId}`, Date.now()) }
    } catch {
      failed += 1
      prepareFailAt.set(`${dataDir}|${docId}`, Date.now())
    }
  }
  const summary = projectFilesSummary(store, projectId)
  return { prepared, failed, needsOcr, remaining: summary.todo, total: targets.length, summary }
}

/** 检索前兜底（时限内）：补齐项目资料里可直接转文字层的文件。 */
export async function prepareProjectFilesQuick(store, projectId, { timeBudgetMs = 1500, limit = 4 } = {}) {
  if (fulltextDisabled()) return { prepared: 0 }
  try {
    const res = await prepareProjectFiles(store, projectId, { limit, timeBudgetMs })
    return { prepared: res.prepared || 0 }
  } catch { return { prepared: 0 } }
}

export function readProjectFileFulltext(store, fileId) {
  const docId = Sources.makeProjectFileDocId(fileId)
  if (!docId) return null
  const meta = FtStore.readMeta(store.dataDir, docId)
  if (!meta) return null
  const markdown = FtStore.readDocMarkdown(store.dataDir, docId)
  if (markdown == null) return null
  return { meta, markdown }
}

/** 项目资料给检索 / AI 地图用的最佳文本：有新鲜派生全文就用 Markdown（结构化、去页眉页脚），否则回落上传时抽的文字。 */
export function bestTextForProjectFile(store, projectId, file) {
  const fid = String((file && file.id) || '')
  let fallback = ''
  try { fallback = store.getFileText(projectId, fid) || '' } catch { fallback = '' }
  const docId = Sources.makeProjectFileDocId(fid)
  if (!docId) return fallback
  const meta = FtStore.readMeta(store.dataDir, docId)
  if (!meta || meta.extractorVersion !== EXTRACTOR_VERSION) return fallback
  const resolved = Sources.resolveProjectFile(store, projectId, file)
  if (resolved && !isMetaFresh(meta, resolved)) return fallback
  const md = FtStore.readDocMarkdown(store.dataDir, docId)
  return md && md.trim() ? md : fallback
}

/** 测试接缝：清空进程内探测缓存（不改磁盘）。 */
export function __clearFulltextProbeCache() {
  probeCache.clear()
  probeResult.clear()
  prepareFailAt.clear()
}