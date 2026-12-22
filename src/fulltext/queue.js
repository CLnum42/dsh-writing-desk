/**
 * 文献全文派生层 · OCR 任务队列（P1，见 docs/文献全文与资料池方案.md §4.6 / §9 P1）。
 *
 * 任务状态只在内存（重启后消失；已落盘的逐页进度保留在 derived/fulltext/<key>/partial/state.json，
 * 再次发起 OCR 时自动续跑）。逐页进度文件结构：
 *   { purpose, pages: { "<页码>": { text, finishReason } }, billedPages, elapsedMs, updatedAt }
 * 所有批次都到齐后才写 meta.json / pages.json / doc.md（与 P0 同一套缓存格式），然后删掉 partial/。
 *
 * 重试口径（与方案 §4.6 一致）：
 *   gateway_timeout_error（含 408/504）→ 对半拆批重试一次；仍失败 → 该批记失败，其余批次继续
 *   429 → 2s / 4s / 8s 退避重排，最多 3 次
 *   400 / 402 / 413 / 401 / 403 → 立即中止整任务，原样显示（脱敏后的）服务端消息
 *   网络断开 → 不自动重试，标「已中止」，进度保留可继续
 *   用户取消 → 不自动重试，标「已取消」，进度保留可继续
 *   finish_reason != 'stop'（如 length）→ 写入 quality.incompletePages，不自动重发
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import * as FtStore from './store.js'
import {
  readOcrSettings, redactOcrKey, OCR_PRICE_PER_1000_PAGES, estimateOcrCostYuan,
} from './ocr-settings.js'
import {
  runOcrBatch, buildOcrBatches, runQpdfSlice, withGlobalOcrSlot, ocrSleep,
  DeepseekOcrError, DEEPSEEK_OCR_MAX_PAGES,
} from './deepseek-ocr.js'
import { runLocalOcrBatch } from './local-ocr.js'
import { runMineruExtract, MineruError } from './mineru.js'

const jobsByDir = new Map()   // dataDir → Map<jobId, job>
let jobSeq = 0
let tempSeq = 0

function jobMap(dataDir) {
  const k = String(dataDir || '')
  let m = jobsByDir.get(k)
  if (!m) { m = new Map(); jobsByDir.set(k, m) }
  return m
}

export function publicJob(job) {
  return {
    jobId: job.jobId,
    engine: job.engine || 'deepseek',
    projectId: job.projectId,
    attachmentKey: job.attachmentKey,
    refKey: job.refKey,
    refTitle: job.refTitle,
    state: job.state,
    pagesTotal: job.pagesTotal,
    pagesDone: job.pagesDone,
    batchesTotal: job.batchesTotal,
    batchesDone: job.batchesDone,
    billedPages: job.billedPages,
    message: job.message || '',
    errorCode: job.errorCode || '',
    resumable: Boolean(job.resumable),
    cancelRequested: Boolean(job.cancelRequested),
    startedAt: job.startedAt,
    finishedAt: job.finishedAt || '',
    elapsedMs: job.elapsedMs || 0,
  }
}

export function getJob(dataDir, jobId) {
  return jobMap(dataDir).get(String(jobId || '')) || null
}

export function listJobs(dataDir, { projectId } = {}) {
  const out = []
  for (const job of jobMap(dataDir).values()) {
    if (projectId && String(job.projectId) !== String(projectId)) continue
    out.push(publicJob(job))
  }
  out.sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)))
  return out
}

/** 某个附件最近一次任务（状态接口据此显示 running / failed / 进度）。 */
export function jobForAttachment(dataDir, attachmentKey) {
  let latest = null
  for (const job of jobMap(dataDir).values()) {
    if (job.attachmentKey !== attachmentKey) continue
    if (!latest || String(job.startedAt) >= String(latest.startedAt)) latest = job
  }
  return latest
}

export function cancelJob(dataDir, jobId) {
  const job = getJob(dataDir, jobId)
  if (!job) return null
  if (job.state === 'running') {
    job.cancelRequested = true
    try { job.abort.abort() } catch { /* ignore */ }
  }
  return publicJob(job)
}

/* ── 逐页进度（断点续跑） ─────────────────────────────────── */

export function partialDir(dataDir, attachmentKey) {
  const base = FtStore.fulltextDir(dataDir, attachmentKey)
  if (!base) return ''
  return path.join(base, 'partial')
}

function readPartial(dataDir, key, purpose) {
  const dir = partialDir(dataDir, key)
  if (!dir) return null
  try {
    const s = JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8'))
    if (!s || typeof s !== 'object') return null
    if (purpose && s.purpose !== purpose) return null
    if (!s.pages || typeof s.pages !== 'object') return null
    return { purpose: s.purpose || purpose, pages: s.pages, billedPages: Number(s.billedPages) || 0, elapsedMs: Number(s.elapsedMs) || 0, updatedAt: s.updatedAt || '' }
  } catch { return null }
}

function writePartial(dataDir, key, partial) {
  const dir = partialDir(dataDir, key)
  if (!dir) return
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, 'state.json')
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}-${tempSeq++}`
  fs.writeFileSync(tmp, JSON.stringify(partial))
  fs.renameSync(tmp, file)
}

/** 已落盘的逐页进度摘要（没有则为 null）：状态接口用来显示「已完成 x 页，可继续」。 */
export function partialOf(dataDir, attachmentKey) {
  const dir = partialDir(dataDir, attachmentKey)
  if (!dir) return null
  try {
    const s = JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8'))
    const keys = Object.keys((s && s.pages) || {})
    if (!keys.length) return null
    return { pagesDone: keys.length, billedPages: Number(s.billedPages) || 0, purpose: s.purpose || '', updatedAt: s.updatedAt || '' }
  } catch { return null }
}

/* ── 队列 ─────────────────────────────────────────────────── */

function abortError() {
  return new DeepseekOcrError('已取消', { code: 'aborted', aborted: true })
}

function waitAbort(ms, signal) {
  if (signal && signal.aborted) return Promise.reject(abortError())
  if (!(ms > 0)) return Promise.resolve()
  return new Promise((resolve, reject) => {
    let done = false
    const onAbort = () => { if (!done) { done = true; reject(abortError()) } }
    if (signal) signal.addEventListener('abort', onAbort, { once: true })
    Promise.resolve(ocrSleep(ms)).then(() => {
      if (done) return
      done = true
      if (signal) signal.removeEventListener('abort', onAbort)
      resolve()
    })
  })
}

function pageRangesText(list) {
  // [1,2,3,7] → '1–3、7'
  const sorted = list.slice().sort((a, b) => a - b)
  const parts = []
  let i = 0
  while (i < sorted.length) {
    let j = i
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++
    parts.push(i === j ? String(sorted[i]) : `${sorted[i]}–${sorted[j]}`)
    i = j + 1
  }
  return parts.join('、')
}

/**
 * 建一个 OCR 任务并异步开跑。返回 publicJob。
 * ctx: { store, projectId, refKey, refTitle, attachmentKey, resolved, pageCount, extractorVersion, engine? }
 *   engine: 'deepseek'（默认，云端）/ 'local-ocr'（P2 本机 tesseract，离线免费，逐页批次）
 * 设置每次调用时从磁盘重读（用户中途改设置，下一次任务生效）。
 */
export function enqueueOcrJob(ctx) {
  const { store, resolved, pageCount, extractorVersion = '1' } = ctx
  const dataDir = store.dataDir
  const key = String(ctx.attachmentKey)
  const engine = ctx.engine === 'local-ocr' ? 'local-ocr' : ctx.engine === 'mineru' ? 'mineru' : 'deepseek'
  const existing = jobForAttachment(dataDir, key)
  if (existing && existing.state === 'running') return publicJob(existing)
  const jobId = `ocr-${Date.now().toString(36)}-${(++jobSeq).toString(36)}`
  const job = {
    jobId, engine, dataDir, projectId: String(ctx.projectId || ''),
    attachmentKey: key, refKey: String(ctx.refKey || ''), refTitle: String(ctx.refTitle || ''),
    state: 'running', pagesTotal: Math.max(0, Number(pageCount) || 0), pagesDone: 0,
    batchesTotal: 0, batchesDone: 0, billedPages: 0,
    message: '', errorCode: '', resumable: false, cancelRequested: false,
    startedAt: new Date().toISOString(), finishedAt: '', elapsedMs: 0,
    abort: new AbortController(),
  }
  jobMap(dataDir).set(jobId, job)
  const run = runJob(job, { store, resolved, extractorVersion })
  job.promise = run.catch(() => {})
  return publicJob(job)
}

/**
 * MinerU 外部 CLI 任务：整篇一次跑完（不拆批、不落 partial、不计费、不需确认门）。
 * 输出按 middle.json 的 page_idx 重建逐页分段，写与其它适配器相同的派生缓存。
 */
async function runMineruJob(job, { resolved, extractorVersion, settings, signal }) {
  const dataDir = job.dataDir
  const key = job.attachmentKey
  const jobT0 = Date.now()
  const finish = (state, { message = '', errorCode = '', resumable = false } = {}) => {
    job.state = state
    job.message = message
    job.errorCode = errorCode
    job.resumable = Boolean(resumable)
    job.finishedAt = new Date().toISOString()
    job.elapsedMs = Math.max(0, Date.now() - jobT0)
    job.batchesDone = job.batchesTotal
    return publicJob(job)
  }
  job.batchesTotal = 1
  job.batchesDone = 0
  let tempDir = ''
  try {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wd-mineru-'))
    const r = await runMineruExtract({ filePath: resolved.filePath, workDir: tempDir, bin: settings.mineruPath, signal })
    const pages = (Array.isArray(r.pages) ? r.pages : []).map(pg => ({
      page: Number(pg.page) || 0, heading: null, text: String(pg.text || ''),
    })).filter(pg => pg.page > 0)
    const emptyPages = pages.filter(pg => !pg.text.trim()).map(pg => pg.page)
    const meta = {
      source: { filename: resolved.fileName, size: resolved.size, mtimeMs: resolved.mtimeMs },
      extractor: 'mineru',
      extractorVersion,
      unit: 'page',
      quality: { mode: 'mineru', emptyPages, warnings: [] },
      cost: { billedPages: 0, estYuan: 0, ratePer1000Pages: 0 },
      ocr: { engine: 'mineru', purpose: 'mineru', batchPages: 0, pagesRequested: job.pagesTotal, pagesReturned: pages.length },
      elapsedMs: Math.max(0, Date.now() - jobT0),
      createdAt: new Date().toISOString(),
    }
    FtStore.writeFulltext(dataDir, key, { meta, pages })
    job.pagesTotal = pages.length
    job.pagesDone = pages.length
    const dir = partialDir(dataDir, key)
    if (dir) { try { fs.rmSync(dir, { recursive: true, force: true }) } catch { /* ignore */ } }
    return finish('done', { message: `已识别 ${pages.length} 页（MinerU，本机免费）` })
  } catch (error) {
    if (job.cancelRequested || (error && error.aborted)) {
      return finish('cancelled', { errorCode: 'cancelled', message: '已取消 MinerU 识别' })
    }
    const code = (error && error.code) || 'mineru_failed'
    const msg = (error && error.message) || String(error)
    return finish('failed', { errorCode: code, message: 'MinerU 识别失败：' + msg })
  } finally {
    if (tempDir) { try { fs.rmSync(tempDir, { recursive: true, force: true }) } catch { /* ignore */ } }
  }
}

async function runJob(job, { store, resolved, extractorVersion }) {
  const dataDir = job.dataDir
  const key = job.attachmentKey
  const engine = job.engine === 'local-ocr' ? 'local-ocr' : job.engine === 'mineru' ? 'mineru' : 'deepseek'
  const settings = readOcrSettings(dataDir)
  if (engine === 'mineru') return runMineruJob(job, { resolved, extractorVersion, settings, signal: job.abort.signal })
  const apiKey = settings.apiKey
  const purpose = engine === 'local-ocr' ? 'tesseract' : settings.purpose
  const baseUrl = settings.baseUrl
  const jobT0 = Date.now()
  const signal = job.abort.signal
  let tempDir = ''
  let partial = readPartial(dataDir, key, purpose)
  if (!partial) partial = { purpose, pages: {}, billedPages: 0, elapsedMs: 0, updatedAt: '' }
  job.billedPages = partial.billedPages || 0
  job.pagesDone = Object.keys(partial.pages).length
  const failures = [] // { startPage, endPage, message }
  let fatal = null
  let interrupted = null

  const sliceToTemp = async (srcBatch, startPage, endPage) => {
    if (!tempDir) tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wd-ocr-'))
    const out = path.join(tempDir, `slice-${tempSeq++}-${startPage}-${endPage}.pdf`)
    await runQpdfSlice(resolved.filePath, startPage, endPage, out)
    return {
      index: srcBatch.index, startPage, endPage, pageCount: endPage - startPage + 1,
      filePath: out, fileName: `${resolved.fileName.replace(/\.pdf$/i, '')}-p${startPage}-${endPage}.pdf`, temp: true,
    }
  }

  const recordResult = (batch, result) => {
    const got = Array.isArray(result.pages) ? result.pages : []
    const seen = new Set()
    for (let i = 0; i < got.length; i++) {
      const p = got[i]
      let rel = i
      if (p && Number.isInteger(p.index) && p.index >= 0 && p.index < batch.pageCount) rel = p.index
      if (seen.has(rel)) continue
      seen.add(rel)
      const pageNo = batch.startPage + rel
      if (pageNo < batch.startPage || pageNo > batch.endPage) continue
      if (partial.pages[pageNo]) continue // 续跑：已有页不重复计
      partial.pages[pageNo] = { text: String(p && p.text || ''), finishReason: String(p && p.finishReason || 'stop') }
    }
    partial.billedPages = (partial.billedPages || 0) + Math.max(0, Number(result.pageCount) || 0)
    job.billedPages = partial.billedPages
    job.pagesDone = Object.keys(partial.pages).length
    partial.updatedAt = new Date().toISOString()
    writePartial(dataDir, key, partial)
  }

  const runOnce = async batch => {
    if (signal.aborted) throw abortError()
    if (engine === 'local-ocr') {
      const r = await runLocalOcrBatch({
        filePath: batch.filePath, startPage: batch.startPage, endPage: batch.endPage, workDir: tempDir, signal,
      })
      recordResult(batch, r)
      return
    }
    const r = await withGlobalOcrSlot(dataDir, () => runOcrBatch({
      filePath: batch.filePath, fileName: batch.fileName, purpose, apiKey, baseUrl, signal,
    }))
    recordResult(batch, r)
  }

  const pushFailure = (batch, message) => {
    failures.push({ startPage: batch.startPage, endPage: batch.endPage, message: redactOcrKey(message || '识别失败', apiKey) })
  }

  const processBatch = async (batch, { allowSplit = true } = {}) => {
    const waits = [2000, 4000, 8000]
    let waitIdx = 0
    let serverTries = 0
    for (;;) {
      if (signal.aborted) throw abortError()
      try {
        await runOnce(batch)
        return
      } catch (error) {
        if (error && error.aborted) throw error
        if (error && error.fatal) throw error
        if (!(error instanceof DeepseekOcrError)) {
          pushFailure(batch, error && error.message ? error.message : String(error))
          return
        }
        if (error.fatal) throw error
        const is429 = error.status === 429 || error.code === 'rate_limit_exceeded'
        if (is429 && waitIdx < waits.length) {
          await waitAbort(waits[waitIdx++], signal)
          continue
        }
        const isTimeout = error.timeout || error.code === 'gateway_timeout_error' || error.status === 504 || error.status === 408
        if (isTimeout) {
          if (allowSplit && batch.pageCount > 1) {
            const mid = batch.startPage + Math.floor(batch.pageCount / 2) - 1
            let halves = null
            try {
              halves = [await sliceToTemp(batch, batch.startPage, mid), await sliceToTemp(batch, mid + 1, batch.endPage)]
            } catch (splitErr) {
              pushFailure(batch, error.message + '；' + (splitErr && splitErr.message ? splitErr.message : '拆批失败'))
              return
            }
            for (const h of halves) {
              // 对半拆出来的子批只试一次（不再拆）
              await processBatch(h, { allowSplit: false })
            }
            return
          }
          pushFailure(batch, error.message)
          return
        }
        if (error.retryable && error.status >= 500 && serverTries < 1) {
          serverTries += 1
          await waitAbort(2000, signal)
          continue
        }
        // 网络中断 / 其它未归类错误：整任务中止，不自动重试（进度已保留）
        throw error
      }
    }
  }

  try {
    if (job.pagesTotal <= 0) throw new DeepseekOcrError('PDF 页数为 0，无法识别', { code: 'empty_pdf', fatal: true })
    if (engine === 'deepseek' && job.pagesTotal > DEEPSEEK_OCR_MAX_PAGES) {
      throw new DeepseekOcrError(`PDF 共 ${job.pagesTotal} 页，超过 DeepSeek OCR 单文件 ${DEEPSEEK_OCR_MAX_PAGES} 页上限`, { code: 'too_many_pages', fatal: true })
    }
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wd-ocr-'))
    let batches
    if (engine === 'local-ocr') {
      // 本机 OCR：一页一批（进度按页推进、取消更及时、不依赖 qpdf 拆批）
      batches = []
      for (let p = 1; p <= job.pagesTotal; p++) {
        batches.push({ index: p - 1, startPage: p, endPage: p, pageCount: 1, filePath: resolved.filePath, fileName: resolved.fileName, temp: false })
      }
    } else {
      try {
        batches = await buildOcrBatches(resolved, { batchPages: settings.batchPages, pageCount: job.pagesTotal, workDir: tempDir })
      } catch (error) {
        throw new DeepseekOcrError(error && error.message ? error.message : '拆分 OCR 批次失败', { code: 'qpdf_failed', fatal: true })
      }
    }
    job.batchesTotal = batches.length
    const pending = []
    for (const b of batches) {
      let complete = true
      for (let p = b.startPage; p <= b.endPage; p++) {
        if (!partial.pages[p]) { complete = false; break }
      }
      if (complete) { job.batchesDone += 1; continue }
      pending.push(b)
    }
    let cursor = 0
    let stopErr = null
    const worker = async () => {
      for (;;) {
        if (signal.aborted) throw abortError()
        if (stopErr) throw stopErr
        const i = cursor++
        if (i >= pending.length) return
        try {
          await processBatch(pending[i])
        } catch (error) {
          stopErr = stopErr || error
          throw error
        }
        job.batchesDone += 1
      }
    }
    const width = Math.max(1, Math.min(settings.concurrency, pending.length))
    const results = await Promise.allSettled(Array.from({ length: width }, () => worker()))
    const rejected = results.find(r => r.status === 'rejected')
    if (rejected && !fatal && !interrupted && !signal.aborted) {
      const reason = rejected.reason
      if (reason && reason.fatal) fatal = reason
      else if (reason && reason.aborted) { /* 取消 */ }
      else interrupted = reason
    }
  } catch (error) {
    if (error && error.fatal) fatal = error
    else if (error && error.aborted) { /* 取消 */ }
    else if (!interrupted) interrupted = error
  } finally {
    if (tempDir) { try { fs.rmSync(tempDir, { recursive: true, force: true }) } catch { /* ignore */ } }
  }

  const elapsedMs = (partial.elapsedMs || 0) + (Date.now() - jobT0)
  const finish = (state, { message = '', errorCode = '', resumable = false } = {}) => {
    job.state = state
    job.message = message
    job.errorCode = errorCode
    job.resumable = Boolean(resumable)
    job.finishedAt = new Date().toISOString()
    job.elapsedMs = elapsedMs
  }

  if (job.cancelRequested) {
    finish('cancelled', {
      errorCode: 'cancelled', resumable: job.pagesDone > 0,
      message: `已取消：已识别 ${job.pagesDone}/${job.pagesTotal} 页（进度已保留，可继续）`,
    })
    return publicJob(job)
  }
  if (fatal) {
    finish('failed', { errorCode: fatal.code || 'ocr_failed', resumable: job.pagesDone > 0, message: redactOcrKey(fatal.message || 'OCR 失败', apiKey) })
    return publicJob(job)
  }
  if (interrupted) {
    finish('interrupted', {
      errorCode: (interrupted && interrupted.code) || 'network_error', resumable: job.pagesDone > 0,
      message: `已中止：${redactOcrKey(interrupted && interrupted.message ? interrupted.message : String(interrupted), apiKey)}（已识别 ${job.pagesDone}/${job.pagesTotal} 页，进度已保留，可继续）`,
    })
    return publicJob(job)
  }

  // 没报错但页不齐：缺的页算失败（比如响应里少了页）
  const missing = []
  for (let p = 1; p <= job.pagesTotal; p++) if (!partial.pages[p]) missing.push(p)
  const failedPages = [...new Set([...failures.flatMap(f => rangeList(f.startPage, f.endPage)), ...missing])].sort((a, b) => a - b)
  if (failedPages.length) {
    finish('failed', {
      errorCode: 'partial_failure', resumable: true,
      message: `有 ${failedPages.length} 页未识别成功（第 ${pageRangesText(failedPages)} 页），已保留进度，可继续补跑`,
    })
    return publicJob(job)
  }

  // 全部到齐：写正式缓存（meta 最后写）
  const segments = []
  const incompletePages = []
  const emptyPages = []
  for (let p = 1; p <= job.pagesTotal; p++) {
    const rec = partial.pages[p]
    const text = String(rec.text || '')
    if (!text.trim()) emptyPages.push(p)
    if (rec.finishReason && rec.finishReason !== 'stop') incompletePages.push(p)
    segments.push({ page: p, heading: null, text })
  }
  const billedPages = partial.billedPages || 0
  const local = engine === 'local-ocr'
  const meta = {
    source: { filename: resolved.fileName, size: resolved.size, mtimeMs: resolved.mtimeMs },
    extractor: local ? 'local-ocr' : 'deepseek-ocr',
    extractorVersion,
    unit: 'page',
    quality: {
      mode: purpose,
      incompletePages,
      emptyPages,
      failedPages: [],
      warnings: incompletePages.length ? [`第 ${pageRangesText(incompletePages)} 页输出可能不完整（finish_reason 非 stop）`] : [],
    },
    cost: local ? { billedPages: 0, estYuan: 0, ratePer1000Pages: 0 } : { billedPages, estYuan: estimateOcrCostYuan(billedPages), ratePer1000Pages: OCR_PRICE_PER_1000_PAGES },
    ocr: { engine, purpose, batchPages: local ? 1 : settings.batchPages, pagesRequested: job.pagesTotal },
    elapsedMs,
    createdAt: new Date().toISOString(),
  }
  job.elapsedMs = elapsedMs
  try {
    FtStore.writeFulltext(dataDir, key, { meta, pages: segments })
  } catch (error) {
    finish('failed', { errorCode: 'write_failed', resumable: true, message: '写入全文缓存失败：' + redactOcrKey(error && error.message ? error.message : String(error), apiKey) })
    return publicJob(job)
  }
  const dir = partialDir(dataDir, key)
  if (dir) { try { fs.rmSync(dir, { recursive: true, force: true }) } catch { /* ignore */ } }
  finish('done', {
    errorCode: '', resumable: false,
    message: (local ? `已识别 ${job.pagesTotal} 页（本机 OCR，免费）` : `已识别 ${job.pagesTotal} 页（计费 ${billedPages} 页）`) + (incompletePages.length ? `；第 ${pageRangesText(incompletePages)} 页内容可能不完整` : ''),
  })
  return publicJob(job)
}

function rangeList(a, b) {
  const out = []
  for (let p = a; p <= b; p++) out.push(p)
  return out
}

/** 测试接缝：清空内存任务（不动磁盘进度文件）。 */
export function clearJobsForTest() {
  jobsByDir.clear()
}