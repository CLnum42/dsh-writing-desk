/**
 * 文献全文派生层 · DeepSeek OCR 适配器（P1，见 docs/文献全文与资料池方案.md §4.6）。
 *
 * 接口：POST {baseUrl}/v1/tools/ocr，Authorization: Bearer <API Key>，multipart/form-data：
 *   file    —— 一个 PDF 文件（带文件名）
 *   purpose —— text_recognition | rich_layout_recognition
 * 单请求（上传+识别+返回）≤ 180s，≤ 100 MiB，≤ 1000 页；返回单个 JSON：
 *   { id, object:'ocr.result', created, purpose, page_count, pages:[{index, text, finish_reason}], usage }
 * 错误：HTTP 4xx/5xx 或 HTTP 200 + { error:{message,type,code} }。计费按成功响应的 page_count。
 *
 * 本文件只做「协议 + 清洗 + 拆批原语」，不含重试与任务状态（在 queue.js）。
 * 错误统一抛 DeepseekOcrError：status / code / retryable / timeout / fatal / aborted，message 已脱敏。
 */
import fs from 'node:fs'
import { execFile } from 'node:child_process'
import { config } from '../config.js'
import { redactOcrKey } from './ocr-settings.js'

export const DEEPSEEK_OCR_MAX_PAGES = 1000
export const DEEPSEEK_OCR_MAX_BYTES = 100 * 1024 * 1024
export const DEEPSEEK_OCR_TIMEOUT_MS = 180000
export const DEEPSEEK_OCR_CONCURRENCY_LIMIT = 15
export const OCR_GLOBAL_INFLIGHT_LIMIT = 8

export class DeepseekOcrError extends Error {
  constructor(message, { status = 0, code = '', type = '', retryable = false, timeout = false, fatal = false, aborted = false } = {}) {
    super(message)
    this.name = 'DeepseekOcrError'
    this.status = status
    this.code = code
    this.type = type
    this.retryable = Boolean(retryable)
    this.timeout = Boolean(timeout)
    this.fatal = Boolean(fatal)
    this.aborted = Boolean(aborted)
  }
}

export function findQpdfBin() {
  const candidates = [
    process.env.QPDF_PATH,
    config.qpdfPath,
    '/opt/homebrew/bin/qpdf',
    '/usr/local/bin/qpdf',
    '/usr/bin/qpdf',
  ].filter(Boolean)
  for (const c of candidates) {
    try { if (c !== 'qpdf' && fs.existsSync(c)) return c } catch { /* ignore */ }
  }
  return 'qpdf'
}

/** 用 qpdf 从 srcPdf 抽出 [startPage, endPage]（1 基，含端点）写到 outPath。 */
export function runQpdfSlice(srcPdf, startPage, endPage, outPath, { timeoutMs = 60000 } = {}) {
  return new Promise((resolve, reject) => {
    const bin = findQpdfBin()
    execFile(bin, [srcPdf, '--pages', srcPdf, `${startPage}-${endPage}`, '--', outPath], { timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024 }, (error, _stdout, stderr) => {
      if (error) {
        const msg = error.code === 'ENOENT'
          ? '找不到 qpdf（拆分 OCR 批次需要 qpdf）'
          : `qpdf 拆批失败：${String(stderr || error.message || error).trim().split('\n')[0].slice(0, 200)}`
        const err = new Error(msg)
        err.code = 'QPDF_FAILED'
        reject(err)
        return
      }
      resolve(outPath)
    })
  })
}

/** 按 batchPages 把 PDF 划成批次（页数 ≤ batchPages 且文件 ≤ 100 MiB 时整份一个批次，不调用 qpdf）。 */
export async function buildOcrBatches(resolved, { batchPages, pageCount, workDir }) {
  const total = Math.max(1, Number(pageCount) || 1)
  const size = Number(resolved.size) || 0
  if (total <= batchPages && size <= DEEPSEEK_OCR_MAX_BYTES) {
    return [{ index: 0, startPage: 1, endPage: total, pageCount: total, filePath: resolved.filePath, fileName: resolved.fileName, temp: false }]
  }
  fs.mkdirSync(workDir, { recursive: true })
  const out = []
  let index = 0
  for (let start = 1; start <= total; start += batchPages) {
    const end = Math.min(total, start + batchPages - 1)
    const outPath = `${workDir}/batch-${String(index).padStart(4, '0')}-${start}-${end}.pdf`
    await runQpdfSlice(resolved.filePath, start, end, outPath)
    out.push({ index, startPage: start, endPage: end, pageCount: end - start + 1, filePath: outPath, fileName: `${resolved.fileName.replace(/\.pdf$/i, '')}-p${start}-${end}.pdf`, temp: true })
    index += 1
  }
  return out
}

/* ── 标记清洗 ─────────────────────────────────────────────── */

const COORD_RE = /\[\[\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\]\]/
// 结构标记（全角竖线）：<｜ref｜> <｜/ref｜> <｜box｜>[[x1,y1,x2,y2]]<｜/box｜> 等
const MARK_RE = /<｜\s*(\/?)\s*([a-zA-Z_]+)\s*｜>/g

function stripMarkers(text) {
  return String(text || '')
    .replace(MARK_RE, '')
    .replace(/\[\[\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*\d+\s*\]\]/g, '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** 把 rich_layout 文本切成带坐标的块：<｜box｜>[[x1,y1,x2,y2]]<｜/box｜> 之后的文字归该块。 */
function parseLayoutBlocks(raw) {
  const s = String(raw || '')
  const blocks = []
  let cursor = 0
  const re = /<｜\s*box\s*｜>\s*(\[\[\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*\d+\s*\]\])?\s*<｜\s*\/\s*box\s*｜>|\[\[\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\]\]<｜\s*\/\s*box\s*｜>/g
  let m
  while ((m = re.exec(s))) {
    const before = stripMarkers(s.slice(cursor, m.index))
    const coordText = m[1] || m[0]
    const c = COORD_RE.exec(coordText)
    const coords = c ? { x1: Number(c[1]), y1: Number(c[2]), x2: Number(c[3]), y2: Number(c[4]) } : null
    if (before) blocks.push({ text: before, coords: null })
    cursor = re.lastIndex
    // 该坐标块对应的文字：到下一个坐标标记之前
    const nextRe = /<｜\s*box\s*｜>|\[\[\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*\d+\s*\]\]\s*<｜\s*\/\s*box\s*｜>/g
    nextRe.lastIndex = cursor
    const n = nextRe.exec(s)
    const end = n ? n.index : s.length
    const body = stripMarkers(s.slice(cursor, end))
    cursor = end
    if (body) blocks.push({ text: body, coords })
    re.lastIndex = cursor
  }
  const tail = stripMarkers(s.slice(cursor))
  if (tail) blocks.push({ text: tail, coords: null })
  return blocks
}

/** 两栏重排：左栏（x2 ≤ 520）与右栏（x1 ≥ 480）各 ≥ 2 块时先左栏再右栏，否则按 (y 行, x) 排。 */
function reorderBlocks(blocks) {
  const boxed = blocks.filter(b => b.coords)
  if (boxed.length < 2) return blocks.map(b => b.text).join('\n\n')
  const left = boxed.filter(b => b.coords.x2 <= 520).sort((a, b) => a.coords.y1 - b.coords.y1 || a.coords.x1 - b.coords.x1)
  const right = boxed.filter(b => b.coords.x1 >= 480).sort((a, b) => a.coords.y1 - b.coords.y1 || a.coords.x1 - b.coords.x1)
  const loose = blocks.filter(b => !b.coords)
  let ordered
  if (left.length >= 2 && right.length >= 2 && left.length + right.length === boxed.length) {
    ordered = [...left, ...right]
  } else {
    ordered = boxed.slice().sort((a, b) => (Math.round(a.coords.y1 / 40) - Math.round(b.coords.y1 / 40)) || (a.coords.x1 - b.coords.x1))
  }
  return [...loose.map(b => b.text), ...ordered.map(b => b.text)].join('\n\n')
}

/** 清洗一页 OCR 文本：去 <｜ref｜>/<｜box｜> 等标记（保留块内文字）；rich_layout 按坐标两栏重排。 */
export function cleanOcrText(raw, purpose = 'text_recognition') {
  const text = String(raw == null ? '' : raw)
  if (!text.trim()) return ''
  if (purpose === 'rich_layout_recognition' && /<｜\s*box\s*｜>|<｜\s*\/\s*box\s*｜>|\[\[\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*\d+\s*\]\]\s*<｜\s*\/\s*box\s*｜>/.test(text)) {
    const blocks = parseLayoutBlocks(text)
    if (blocks.some(b => b.coords)) return reorderBlocks(blocks)
  }
  return stripMarkers(text)
}

/* ── 错误归类（脱敏） ─────────────────────────────────────── */

function errMessageOf(json) {
  if (!json || typeof json !== 'object') return ''
  const e = json.error && typeof json.error === 'object' ? json.error : json
  return String(e.message || e.msg || json.message || '').trim()
}

function classifyErrorBody(status, bodyText, apiKey) {
  let json = null
  try { json = JSON.parse(bodyText) } catch { /* 非 JSON */ }
  const rawMsg = errMessageOf(json) || String(bodyText || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200)
  const msg = redactOcrKey(rawMsg, apiKey)
  const e = json && json.error && typeof json.error === 'object' ? json.error : (json && typeof json === 'object' ? json : {})
  const code = String(e.code || e.type || '').toLowerCase()
  const isTimeout = code === 'gateway_timeout_error' || code === 'timeout' || code === 'request_timeout'
  if (status === 402 || code.includes('insufficient') || code.includes('balance')) {
    return new DeepseekOcrError(msg || 'DeepSeek OCR：余额不足（HTTP 402）', { status, code: code || 'insufficient_balance', fatal: true })
  }
  if (status === 400 || status === 413 || code === 'invalid_request_error' || code === 'file_too_large') {
    return new DeepseekOcrError(msg || `DeepSeek OCR 请求被拒绝（HTTP ${status}）`, { status, code: code || 'bad_request', fatal: true })
  }
  if (status === 429 || code === 'rate_limit_exceeded') {
    return new DeepseekOcrError(msg || 'DeepSeek OCR：请求过于频繁（HTTP 429）', { status, code: code || 'rate_limit_exceeded', retryable: true })
  }
  if (isTimeout) return new DeepseekOcrError(msg || 'DeepSeek OCR：网关超时（gateway_timeout_error）', { status: status || 200, code: 'gateway_timeout_error', retryable: true, timeout: true })
  if (status === 408 || status >= 500 || code === 'server_error') {
    return new DeepseekOcrError(msg || `DeepSeek OCR 服务端错误（HTTP ${status}）`, { status, code: code || 'server_error', retryable: true })
  }
  return new DeepseekOcrError(msg || `DeepSeek OCR 调用失败（HTTP ${status || 0}）`, { status, code })
}

function abortedError() {
  return new DeepseekOcrError('已取消', { code: 'aborted', aborted: true })
}

/* ── 请求 ─────────────────────────────────────────────────── */

/**
 * 识别一个批次文件（单个 PDF，≤ 100MiB）。成功返回 { pageCount, pages:[{index,text,finishReason}], usage, id }。
 * 失败抛 DeepseekOcrError（401/403 归为 fatal）。
 */
export async function runOcrBatch({ filePath, fileName, purpose, apiKey, baseUrl, signal, fetchImpl, timeoutMs = DEEPSEEK_OCR_TIMEOUT_MS }) {
  const buf = fs.readFileSync(filePath)
  if (buf.length > DEEPSEEK_OCR_MAX_BYTES) {
    throw new DeepseekOcrError('单个 PDF 超过 100 MiB 限制，无法上传识别', { code: 'file_too_large', fatal: true })
  }
  const form = new FormData()
  form.append('purpose', purpose)
  form.append('file', new Blob([buf], { type: 'application/pdf' }), fileName || 'batch.pdf')
  const url = `${String(baseUrl || '').replace(/\/+$/, '')}/v1/tools/ocr`
  const doFetch = fetchImpl || globalThis.fetch
  let timer = null
  const ctl = new AbortController()
  const onAbort = () => { try { ctl.abort() } catch { /* ignore */ } }
  if (signal) {
    if (signal.aborted) throw abortedError()
    signal.addEventListener('abort', onAbort, { once: true })
  }
  timer = setTimeout(() => { try { ctl.abort() } catch { /* ignore */ } }, Math.max(1000, timeoutMs))
  let res
  let text
  try {
    res = await doFetch(url, { method: 'POST', headers: { Authorization: `Bearer ${apiKey}` }, body: form, signal: ctl.signal })
    text = String(await res.text()).trim()
  } catch (error) {
    if (signal && signal.aborted) throw abortedError()
    if (error && (error.name === 'AbortError' || error.name === 'TimeoutError')) {
      const e = new DeepseekOcrError('DeepSeek OCR 请求超时（180 秒）', { code: 'gateway_timeout_error', retryable: true, timeout: true })
      throw e
    }
    throw new DeepseekOcrError('网络连接中断：' + redactOcrKey(error && error.message ? error.message : String(error), apiKey), { code: 'network_error' })
  } finally {
    if (timer) clearTimeout(timer)
    if (signal) signal.removeEventListener('abort', onAbort)
  }
  let json = null
  try { json = JSON.parse(text) } catch { /* 非 JSON */ }
  if (!res.ok) {
    const err = classifyErrorBody(res.status, text, apiKey)
    if (res.status === 401 || res.status === 403) {
      throw new DeepseekOcrError(err.message ? `鉴权失败（HTTP ${res.status}）：${err.message}` : `DeepSeek OCR 鉴权失败（HTTP ${res.status}）`, { status: res.status, code: 'auth_error', fatal: true })
    }
    throw err
  }
  if (!json || typeof json !== 'object') {
    throw new DeepseekOcrError('DeepSeek OCR 返回的不是 JSON', { status: res.status, code: 'bad_response' })
  }
  if (json.error) throw classifyErrorBody(res.status, text, apiKey)
  const rawPages = Array.isArray(json.pages) ? json.pages : []
  const pages = rawPages.map((p, i) => ({
    index: Number.isFinite(Number(p && p.index)) ? Number(p.index) : i,
    text: cleanOcrText(p && p.text, purpose),
    finishReason: String((p && (p.finish_reason || p.finishReason)) || 'stop'),
  }))
  const pageCount = Math.max(0, Number(json.page_count) || pages.length)
  return { id: String(json.id || ''), pageCount, pages, usage: json.usage || null }
}

/** 探活：GET {baseUrl}/models（免费，不上传文件）；404 时再试 /v1/models。 */
export async function testDeepSeekOcrConnection({ baseUrl, apiKey, fetchImpl, timeoutMs = 15000 }) {
  const doFetch = fetchImpl || globalThis.fetch
  const base = String(baseUrl || '').replace(/\/+$/, '')
  const t0 = Date.now()
  const tryUrl = async url => {
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), timeoutMs)
    try {
      const res = await doFetch(url, { method: 'GET', headers: { Authorization: `Bearer ${apiKey}` }, signal: ctl.signal })
      let text = ''
      try { text = String(await res.text()) } catch { /* ignore */ }
      return { status: res.status, text }
    } finally { clearTimeout(timer) }
  }
  try {
    let got = await tryUrl(`${base}/models`)
    if (got.status === 404) got = await tryUrl(`${base}/v1/models`)
    const latencyMs = Date.now() - t0
    if (got.status === 200) return { ok: true, latencyMs, message: '连接正常（鉴权通过）' }
    if (got.status === 401 || got.status === 403) return { ok: false, latencyMs, message: `API Key 无效或无权限（HTTP ${got.status}）` }
    let json = null
    try { json = JSON.parse(got.text) } catch { /* ignore */ }
    const msg = redactOcrKey(errMessageOf(json) || `HTTP ${got.status}`, apiKey)
    return { ok: false, latencyMs, message: `服务返回 ${got.status}：${msg}` }
  } catch (error) {
    return { ok: false, latencyMs: Date.now() - t0, message: '无法连接：' + redactOcrKey(error && error.message ? error.message : String(error), apiKey) }
  }
}

/* ── 数据目录级全局并发闸（同时在途 ≤ 8） ─────────────────── */

const globalSlots = new Map() // dataDir → { active, waiters: [] }

export async function withGlobalOcrSlot(dataDir, fn, limit = OCR_GLOBAL_INFLIGHT_LIMIT) {
  const key = String(dataDir || '')
  let slot = globalSlots.get(key)
  if (!slot) { slot = { active: 0, waiters: [] }; globalSlots.set(key, slot) }
  if (slot.active >= limit) {
    await new Promise(resolve => slot.waiters.push(resolve))
  }
  slot.active += 1
  try {
    return await fn()
  } finally {
    slot.active -= 1
    const next = slot.waiters.shift()
    if (next) next()
    else if (slot.active === 0) globalSlots.delete(key)
  }
}

/* ── 重试等待（测试可注入） ───────────────────────────────── */

const defaultSleep = ms => new Promise(resolve => setTimeout(resolve, ms))
let sleepImpl = defaultSleep
export function __setOcrSleep(fn) { sleepImpl = typeof fn === 'function' ? fn : defaultSleep }
export function ocrSleep(ms) { return sleepImpl(ms) }