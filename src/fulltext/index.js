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
import * as OcrSettings from './ocr-settings.js'
import * as OcrQueue from './queue.js'
import { testDeepSeekOcrConnection, DEEPSEEK_OCR_MAX_PAGES } from './deepseek-ocr.js'
import * as LocalOcr from './local-ocr.js'
import * as Mineru from './mineru.js'
import { notePreviewText } from '../util.js'

/** 适配器版本：算法 / 输出归一化有变化时升一档，旧缓存自动判 stale。 */
export const EXTRACTOR_VERSION = '1'
export const FULLTEXT_MODES = Object.freeze(['auto', 'pdftotext', 'epub-pandoc', 'deepseek-ocr', 'local-ocr', 'mineru'])

/** 对外 OCR 设置视图 + 本机 OCR 可用性（tesseract / pdftoppm 是否就绪、可用语言）。 */
function publicOcrView(store) {
  const view = OcrSettings.publicOcrSettings(store.dataDir)
  const det = LocalOcr.detectLocalOcr()
  const mdet = Mineru.detectMineru({ binPath: view.mineruPath || '' })
  return {
    ...view,
    localOcr: { available: det.available, tesseract: det.tesseract, pdftoppm: det.pdftoppm, langs: det.langs, version: det.version },
    mineru: { configured: mdet.configured, available: mdet.available, bin: mdet.bin, name: mdet.name, version: mdet.version, message: mdet.message },
  }
}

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
  const job = OcrQueue.jobForAttachment(dataDir, key)
  if (job && job.state === 'running') {
    return {
      attachmentKey: key, status: 'running', jobId: job.jobId,
      progress: { pagesDone: job.pagesDone, pagesTotal: job.pagesTotal, batchesDone: job.batchesDone, batchesTotal: job.batchesTotal },
    }
  }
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
  return { attachments: rows, ocr: publicOcrView(store) }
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
 * OCR 分支（P1）：扫描版 PDF 走 DeepSeek OCR。
 * 返回 needsConfirm（尚未确认上传，不扣费）或 running（已入队，带 jobId）；参数 / 配置问题抛 HttpError。
 */
function startOcrOrNeedsConfirm({ store, ref, att, resolved, got, m, confirmCloud, projectId }) {
  const settings = OcrSettings.readOcrSettings(store.dataDir)
  const explicitCloud = m === 'deepseek-ocr'
  const explicitLocal = m === 'local-ocr'
  const explicitMineru = m === 'mineru'
  const explicit = explicitCloud || explicitLocal || explicitMineru
  const engine = explicitLocal ? 'local-ocr' : explicitCloud ? 'deepseek' : explicitMineru ? 'mineru' : settings.engine
  const needsOcrRow = message => ({
    status: 'needsOcr', attachmentKey: att.key, probe: got.probe,
    message: message || (explicit
      ? '尚未配置 OCR 引擎（设置 → 文献全文）'
      : `文字层不足（平均 ${got.probe.avgCharsPerPage} 字/页），疑似扫描版，需要 OCR`),
  })
  const engineLabel = e => e === 'local-ocr' ? '本机 OCR（tesseract）' : e === 'mineru' ? 'MinerU' : e === 'deepseek' ? 'DeepSeek OCR' : '仅文字层（不上传）'
  if (explicitCloud && settings.engine !== 'deepseek') {
    throw new HttpError(400, `当前 OCR 引擎为「${engineLabel(settings.engine)}」，请先在 设置 → 文献全文 切换到 DeepSeek OCR`)
  }
  if (explicitLocal && settings.engine !== 'local-ocr') {
    throw new HttpError(400, `当前 OCR 引擎为「${engineLabel(settings.engine)}」，请先在 设置 → 文献全文 切换到本机 OCR`)
  }
  if (explicitMineru && settings.engine !== 'mineru') {
    throw new HttpError(400, `当前 OCR 引擎为「${engineLabel(settings.engine)}」，请先在 设置 → 文献全文 切换到 MinerU`)
  }
  if (engine !== 'deepseek' && engine !== 'local-ocr' && engine !== 'mineru') {
    if (explicitCloud) throw new HttpError(400, '当前 OCR 引擎为「仅文字层（不上传）」，请先在 设置 → 文献全文 切换到 DeepSeek OCR')
    return needsOcrRow()
  }
  const pageCount = Math.max(1, Number(got.probe.pageCount) || 1)
  const existing = OcrQueue.jobForAttachment(store.dataDir, att.key)
  const refKey = String(ref.key || '')
  const refTitle = String(ref.title || '')

  // 本机 OCR（P2）：离线、免费、无需确认；引擎不可用时给出明确原因
  if (engine === 'local-ocr') {
    const det = LocalOcr.detectLocalOcr()
    if (!det.available) {
      const msg = '本机 OCR 不可用：未检测到 tesseract 或 pdftoppm（设置 → 文献全文 可查看检测结果）'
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
export async function extractAttachment(store, ref, att, { mode = 'auto', confirmCloud = false, projectId = '' } = {}) {
  assertEnabled()
  const m = String(mode || 'auto')
  if (!FULLTEXT_MODES.includes(m)) throw new HttpError(400, '不支持的转换方式（可选：auto / pdftotext / epub-pandoc / deepseek-ocr / local-ocr / mineru）')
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
      // 引擎开启且配了 Key 时不自动上传：返回 needsConfirm，等客户端确认后再带 confirmCloud:true 重发；
      // 本机 OCR 引擎离线免费，auto 直接入队（不需要确认门）。
      const settings = OcrSettings.readOcrSettings(store.dataDir)
      if (settings.engine === 'deepseek' && settings.apiKey) return startOcrOrNeedsConfirm(ocrCtx)
      if (settings.engine === 'local-ocr') return startOcrOrNeedsConfirm(ocrCtx)
      if (settings.engine === 'mineru') return startOcrOrNeedsConfirm(ocrCtx)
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
  const resolved = resolveAttachmentFile(target.att)
  if (!resolved || resolved.kind !== 'pdf') throw new HttpError(404, '本机 Zotero 存储中找不到该附件文件')
  const total = Math.max(1, Number(job.pagesTotal) || 1)
  const partial = OcrQueue.partialOf(store.dataDir, job.attachmentKey)
  const done = partial ? partial.pagesDone : 0
  const remaining = Math.max(1, total - done)
  if (engine === 'local-ocr') {
    if (settings.engine !== 'local-ocr') throw new HttpError(400, '当前 OCR 引擎不是「本机 OCR」，请先在 设置 → 文献全文 切换')
    if (!LocalOcr.detectLocalOcr().available) throw new HttpError(400, '本机 OCR 不可用：未检测到 tesseract 或 pdftoppm')
    const next = OcrQueue.enqueueOcrJob({
      store, projectId, refKey: String(target.ref.key || ''), refTitle: String(target.ref.title || ''),
      attachmentKey: job.attachmentKey, resolved, pageCount: total, extractorVersion: EXTRACTOR_VERSION, engine: 'local-ocr',
    })
    return { status: 'running', attachmentKey: job.attachmentKey, pages: total, resumeFrom: done, estYuan: 0, pricePer1000Pages: 0, jobId: next.jobId, resumed: true }
  }
  if (settings.engine !== 'deepseek') {
    if (settings.engine === 'local-ocr') throw new HttpError(400, '当前 OCR 引擎为「本机 OCR（tesseract）」，无法继续云端 OCR；请用「OCR 重做」以本机 OCR 重新识别')
    throw new HttpError(400, '当前 OCR 引擎为「仅文字层（不上传）」，无法继续 OCR')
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

/** 测试接缝：清空进程内探测缓存（不改磁盘）。 */
export function __clearFulltextProbeCache() {
  probeCache.clear()
}