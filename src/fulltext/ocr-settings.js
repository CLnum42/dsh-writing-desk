/**
 * 文献全文派生层 · OCR 设置（P1，见 docs/文献全文与资料池方案.md §4.6 / §7）。
 *
 * 存储：<dataDir>.ocr-settings.json（与 .backup-settings.json / .git-settings.json 同模式，
 * 放在数据目录旁：数据目录整体丢失后 OCR 偏好仍在；文件权限 0600）。
 *
 * 安全边界：API Key 只在这里与 deepseek-ocr.js 读取；任何对外响应只给 hasKey / keyMasked，
 * 任何错误消息经 redactOcrKey 脱敏。环境变量 DEEPSEEK_API_KEY 可作兜底（设置里没填时用）。
 */
import fs from 'node:fs'
import { randomBytes } from 'node:crypto'
import { HttpError } from '../http.js'
import { config } from '../config.js'

export const OCR_ENGINES = Object.freeze(['auto', 'text-layer-only', 'deepseek', 'local-ocr', 'mineru'])
export const OCR_PURPOSES = Object.freeze(['text_recognition', 'rich_layout_recognition'])
export const OCR_BATCH_MIN = 5
export const OCR_BATCH_MAX = 50
export const OCR_CONC_MIN = 1
export const OCR_CONC_MAX = 4
export const OCR_CONFIRM_MODES = Object.freeze(['each', 'project'])
export const DEFAULT_DEEPSEEK_BASE_URL = 'https://api.deepseek.com'
export const OCR_PRICE_PER_1000_PAGES = 1.5

export const DEFAULT_OCR_SETTINGS = Object.freeze({
  engine: 'auto',
  apiKey: '',
  baseUrl: DEFAULT_DEEPSEEK_BASE_URL,
  purpose: 'text_recognition',
  batchPages: 24,
  concurrency: 2,
  confirmMode: 'each',
  mineruPath: '',
})

export function ocrSettingsFile(dataDir) {
  return `${dataDir}.ocr-settings.json`
}

function clampInt(v, def, min, max) {
  const n = Number(v)
  if (!Number.isFinite(n)) return def
  return Math.min(max, Math.max(min, Math.round(n)))
}

function normalizeBaseUrl(v) {
  const s = String(v == null ? '' : v).trim().replace(/\/+$/, '')
  if (!s) return DEFAULT_DEEPSEEK_BASE_URL
  if (!/^https?:\/\/[^\s]+$/i.test(s)) throw new HttpError(400, 'Base URL 需以 http:// 或 https:// 开头')
  return s.slice(0, 300)
}

function readRaw(dataDir) {
  try {
    const parsed = JSON.parse(fs.readFileSync(ocrSettingsFile(dataDir), 'utf8'))
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch { return {} }
}

export function maskOcrKey(key) {
  const k = String(key || '')
  if (!k) return ''
  const tail = k.slice(-4)
  if (k.length <= 8) return '••••' + tail
  return (k.startsWith('sk-') ? 'sk-' : '') + '…' + tail
}

/** 内部用（含明文 key）：只允许服务端适配器读取。 */
export function readOcrSettings(dataDir) {
  const raw = readRaw(dataDir)
  const storedKey = typeof raw.apiKey === 'string' ? raw.apiKey.trim() : ''
  const envKey = String(process.env.DEEPSEEK_API_KEY || '').trim()
  let baseUrl = DEFAULT_DEEPSEEK_BASE_URL
  try { baseUrl = normalizeBaseUrl(raw.baseUrl) } catch { baseUrl = DEFAULT_DEEPSEEK_BASE_URL }
  const purpose = OCR_PURPOSES.includes(raw.purpose) ? raw.purpose : DEFAULT_OCR_SETTINGS.purpose
  const confirmMode = OCR_CONFIRM_MODES.includes(raw.confirmMode) ? raw.confirmMode : DEFAULT_OCR_SETTINGS.confirmMode
  return {
    engine: OCR_ENGINES.includes(raw.engine) ? raw.engine : DEFAULT_OCR_SETTINGS.engine,
    apiKey: storedKey || envKey,
    keySource: storedKey ? 'settings' : (envKey ? 'env' : ''),
    baseUrl,
    purpose,
    batchPages: clampInt(raw.batchPages, DEFAULT_OCR_SETTINGS.batchPages, OCR_BATCH_MIN, OCR_BATCH_MAX),
    concurrency: clampInt(raw.concurrency, DEFAULT_OCR_SETTINGS.concurrency, OCR_CONC_MIN, OCR_CONC_MAX),
    confirmMode,
    mineruPath: (() => {
      let stored = ''
      try { stored = normalizeMineruPath(typeof raw.mineruPath === 'string' ? raw.mineruPath : '') } catch { stored = '' }
      return stored || String(config.mineruPath || '')
    })(),
  }
}

function normalizeMineruPath(v) {
  const s = String(v == null ? '' : v).trim()
  if (!s) return ''
  if (!/^[A-Za-z0-9_./~-]+$/.test(s)) throw new HttpError(400, 'MinerU 路径只能包含字母、数字、下划线、点、斜杠、波浪号与连字符')
  return s.slice(0, 500)
}

/** 对外安全视图：绝不包含明文 Key。 */
export function publicOcrSettings(dataDir) {
  const s = readOcrSettings(dataDir)
  return {
    engine: s.engine,
    baseUrl: s.baseUrl,
    purpose: s.purpose,
    batchPages: s.batchPages,
    concurrency: s.concurrency,
    confirmMode: s.confirmMode,
    mineruPath: s.mineruPath,
    hasKey: Boolean(s.apiKey),
    keyMasked: maskOcrKey(s.apiKey),
    keySource: s.keySource,
    limits: { batchPages: [OCR_BATCH_MIN, OCR_BATCH_MAX], concurrency: [OCR_CONC_MIN, OCR_CONC_MAX], pricePer1000Pages: OCR_PRICE_PER_1000_PAGES },
  }
}

/** 保存设置（局部 patch）；apiKey 传非空字符串才覆盖，clearKey:true 清除。返回安全视图。 */
export function saveOcrSettings(dataDir, patch) {
  const p = patch && typeof patch === 'object' ? patch : {}
  const raw = readRaw(dataDir)
  const next = {
    engine: OCR_ENGINES.includes(raw.engine) ? raw.engine : DEFAULT_OCR_SETTINGS.engine,
    apiKey: typeof raw.apiKey === 'string' ? raw.apiKey : '',
    baseUrl: typeof raw.baseUrl === 'string' ? raw.baseUrl : DEFAULT_DEEPSEEK_BASE_URL,
    purpose: OCR_PURPOSES.includes(raw.purpose) ? raw.purpose : DEFAULT_OCR_SETTINGS.purpose,
    batchPages: clampInt(raw.batchPages, DEFAULT_OCR_SETTINGS.batchPages, OCR_BATCH_MIN, OCR_BATCH_MAX),
    concurrency: clampInt(raw.concurrency, DEFAULT_OCR_SETTINGS.concurrency, OCR_CONC_MIN, OCR_CONC_MAX),
    confirmMode: OCR_CONFIRM_MODES.includes(raw.confirmMode) ? raw.confirmMode : DEFAULT_OCR_SETTINGS.confirmMode,
    mineruPath: typeof raw.mineruPath === 'string' ? raw.mineruPath : '',
  }
  if (p.engine !== undefined) {
    if (!OCR_ENGINES.includes(p.engine)) throw new HttpError(400, '不支持的 OCR 引擎（可选：自动 / 仅文字层 / DeepSeek OCR / 本机 OCR / MinerU）')
    next.engine = p.engine
  }
  if (p.purpose !== undefined) {
    if (!OCR_PURPOSES.includes(p.purpose)) throw new HttpError(400, '不支持的识别模式（text_recognition / rich_layout_recognition）')
    next.purpose = p.purpose
  }
  if (p.baseUrl !== undefined) next.baseUrl = normalizeBaseUrl(p.baseUrl)
  if (p.batchPages !== undefined) next.batchPages = clampInt(p.batchPages, next.batchPages, OCR_BATCH_MIN, OCR_BATCH_MAX)
  if (p.concurrency !== undefined) next.concurrency = clampInt(p.concurrency, next.concurrency, OCR_CONC_MIN, OCR_CONC_MAX)
  if (p.confirmMode !== undefined) {
    if (!OCR_CONFIRM_MODES.includes(p.confirmMode)) throw new HttpError(400, '不支持的确认方式')
    next.confirmMode = p.confirmMode
  }
  if (p.mineruPath !== undefined) next.mineruPath = normalizeMineruPath(p.mineruPath)
  if (p.clearKey === true) next.apiKey = ''
  else if (typeof p.apiKey === 'string' && p.apiKey.trim()) next.apiKey = p.apiKey.trim().slice(0, 300)
  const file = ocrSettingsFile(dataDir)
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}-${randomBytes(2).toString('hex')}`
  try {
    fs.writeFileSync(tmp, JSON.stringify(next, null, 1), { mode: 0o600 })
    fs.renameSync(tmp, file)
    try { fs.chmodSync(file, 0o600) } catch { /* ignore */ }
  } catch (error) {
    try { fs.rmSync(tmp, { force: true }) } catch { /* ignore */ }
    throw new HttpError(500, '保存 OCR 设置失败：' + (error && error.message ? error.message : error))
  }
  return publicOcrSettings(dataDir)
}

/** 任何要回显 / 记入日志 / 抛给客户端的文本都过一遍：把 Key 原文与常见片段抹掉。 */
export function redactOcrKey(text, apiKey) {
  let out = String(text == null ? '' : text)
  const k = String(apiKey || '').trim()
  if (k) {
    out = out.split(k).join('sk-***')
    if (k.length >= 8) out = out.split(k.slice(-4)).join('***')
  }
  return out.replace(/sk-[A-Za-z0-9_-]{8,}/g, 'sk-***')
}

/** 云端确认口径：confirmMode 为 project（本项目不再提示）或显式 confirmCloud:true 才放行。 */
export function needsCloudConfirm(settings, confirmCloud) {
  if (confirmCloud === true) return false
  return !(settings && settings.confirmMode === 'project')
}

export function estimateOcrCostYuan(pages) {
  const n = Math.max(0, Number(pages) || 0)
  return Math.round((n * OCR_PRICE_PER_1000_PAGES / 1000) * 10000) / 10000
}