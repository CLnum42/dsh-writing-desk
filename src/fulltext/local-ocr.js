/**
 * 文献全文派生层 · 本机 OCR 适配器（P2，见 docs/文献全文与资料池方案.md §4.7）。
 *
 * 离线、零费用、零下载：只调用本机已装的 poppler（pdftoppm）与 tesseract。
 *   每页：pdftoppm -r 200 -png -singlefile -f N -l N <pdf> <base> → tesseract <png> stdout -l <langs>
 * 输出为逐页纯文本（无版式 / 无公式），meta 标 extractor: 'local-ocr'。
 * 语言：按 tesseract --list-langs 探测，优先 chi_sim+eng（缺 chi_sim 时退回可用组合）。
 */
import fs from 'node:fs'
import path from 'node:path'
import { execFile, execFileSync } from 'node:child_process'
import { config } from '../config.js'

export class LocalOcrError extends Error {
  constructor(message, { code = '', fatal = false, aborted = false } = {}) {
    super(message)
    this.name = 'LocalOcrError'
    this.code = code
    this.fatal = Boolean(fatal)
    this.aborted = Boolean(aborted)
  }
}

const CANDIDATE_DIRS = ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin']

function findBin(name, cfgPath) {
  const cands = [cfgPath, ...CANDIDATE_DIRS.map(d => path.join(d, name))].filter(Boolean)
  for (const c of cands) {
    try { if (fs.existsSync(c)) return c } catch { /* ignore */ }
  }
  return name // 交给 PATH 解析
}

export function findTesseractBin() { return findBin('tesseract', config.tesseractPath || '') }
export function findPdftoppmBin() { return findBin('pdftoppm', config.pdftoppmPath || '') }

let detectCache = null

/** 探测本机 OCR 可用性（带缓存；按可执行路径与语言列表缓存，refresh=true 强制重查）。 */
export function detectLocalOcr({ refresh = false } = {}) {
  const tBin = findTesseractBin()
  const pBin = findPdftoppmBin()
  const key = tBin + '|' + pBin
  if (detectCache && detectCache.key === key && !refresh) return detectCache.value
  let tesseractOk = false
  let version = ''
  let langs = []
  try {
    const v = execFileSync(tBin, ['--version'], { timeout: 3000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    version = String(v).split(/\r?\n/)[0].trim()
    tesseractOk = true
  } catch { tesseractOk = false }
  if (tesseractOk) {
    try {
      const out = execFileSync(tBin, ['--list-langs'], { timeout: 3000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
      langs = String(out).split(/\r?\n/).map(s => s.trim()).filter(s => s && !/^List of/i.test(s))
    } catch { langs = [] }
  }
  let pdftoppmOk = false
  try {
    execFileSync(pBin, ['-v'], { timeout: 3000, stdio: 'ignore' })
    pdftoppmOk = true
  } catch (e) {
    // pdftoppm -v 把版本打到 stderr 但退出码为 0；部分构建退出码非 0 但有输出也算存在
    pdftoppmOk = Boolean(e && (e.status === 0 || /pdftoppm|poppler/i.test(String(e.stderr || e.message || ''))))
  }
  const preferred = ['chi_sim', 'chi_tra', 'eng'].filter(x => langs.includes(x))
  const value = {
    available: tesseractOk && pdftoppmOk,
    tesseract: tesseractOk,
    pdftoppm: pdftoppmOk,
    version,
    langs: preferred,
    langParam: (preferred.length ? preferred : (langs.includes('eng') ? ['eng'] : [])).join('+'),
  }
  detectCache = { key, value }
  return value
}

export function __clearLocalOcrDetectCache() { detectCache = null }

function abortedError() { return new LocalOcrError('已取消', { code: 'aborted', aborted: true }) }

function runExec(bin, args, { timeoutMs = 120000, signal, maxBuffer = 16 * 1024 * 1024 } = {}) {
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) return reject(abortedError())
    let settled = false
    const finish = (fn, v) => { if (settled) return; settled = true; if (signal) { try { signal.removeEventListener('abort', onAbort) } catch { /* ignore */ } } fn(v) }
    const child = execFile(bin, args, { timeout: timeoutMs, maxBuffer, encoding: 'utf8' }, (error, stdout, stderr) => {
      if (error) {
        if (signal && signal.aborted) return finish(reject, abortedError())
        if (error.code === 'ENOENT') return finish(reject, new LocalOcrError(`找不到 ${path.basename(bin)}（本机 OCR 需要 poppler 的 pdftoppm 与 tesseract）`, { code: 'missing_bin', fatal: true }))
        const detail = String(stderr || error.message || '').trim().split(/\r?\n/).slice(-2).join(' ').slice(0, 300)
        return finish(reject, new LocalOcrError(detail || `${path.basename(bin)} 执行失败`, { code: 'local_exec_failed' }))
      }
      finish(resolve, String(stdout || ''))
    })
    const onAbort = () => { try { child.kill('SIGTERM') } catch { /* ignore */ } }
    if (signal) signal.addEventListener('abort', onAbort, { once: true })
  })
}

/** 简单清洗：统一换行、去掉行尾空白、压缩 3 行以上空行。 */
export function cleanLocalOcrText(raw) {
  return String(raw == null ? '' : raw)
    .replace(/\r\n?/g, '\n')
    .split('\n').map(l => l.replace(/[ \t]+$/g, '')).join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/**
 * 识别 PDF 的 [startPage, endPage]（1 基、含端点）。逐页出图 → 识别 → 删图。
 * 返回 { pages:[{index (0 基相对本批), text, finishReason:'stop'}], pageCount: 0 }（本机 OCR 不计费）。
 */
export async function runLocalOcrBatch({ filePath, startPage, endPage, workDir, signal, timeoutMs = 180000 } = {}) {
  const det = detectLocalOcr()
  if (!det.available) {
    throw new LocalOcrError('本机 OCR 不可用：未检测到 tesseract 或 pdftoppm（可在设置里检查安装）', { code: 'local_unavailable', fatal: true })
  }
  if (!workDir) throw new LocalOcrError('缺少临时工作目录', { code: 'local_failed', fatal: true })
  const tBin = findTesseractBin()
  const pBin = findPdftoppmBin()
  const lang = det.langParam || ''
  const pages = []
  for (let p = startPage; p <= endPage; p++) {
    if (signal && signal.aborted) throw abortedError()
    const base = path.join(workDir, `local-p${p}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`)
    let png = base + '.png'
    try {
      await runExec(pBin, ['-r', '200', '-png', '-singlefile', '-f', String(p), '-l', String(p), filePath, base], { timeoutMs, signal })
    } catch (e) {
      if (e && e.aborted) throw e
      if (e && e.fatal) throw e
      throw new LocalOcrError(`第 ${p} 页转图片失败：${e.message}`, { code: 'pdftoppm_failed' })
    }
    if (!fs.existsSync(png)) {
      // 个别 poppler 版本忽略 -singlefile：按前缀找输出文件
      try {
        const dir = path.dirname(base)
        const hit = fs.readdirSync(dir).find(n => n.startsWith(path.basename(base)) && /\.png$/i.test(n))
        if (hit) png = path.join(dir, hit)
      } catch { /* ignore */ }
    }
    let text = ''
    try {
      const args = [png, 'stdout']
      if (lang) args.push('-l', lang)
      const out = await runExec(tBin, args, { timeoutMs, signal })
      text = cleanLocalOcrText(out)
    } catch (e) {
      if (e && e.aborted) throw e
      if (e && e.fatal) throw e
      throw new LocalOcrError(`第 ${p} 页识别失败：${e.message}`, { code: 'tesseract_failed' })
    } finally {
      try { fs.unlinkSync(png) } catch { /* ignore */ }
    }
    pages.push({ index: p - startPage, text, finishReason: 'stop' })
  }
  return { pages, pageCount: 0 }
}