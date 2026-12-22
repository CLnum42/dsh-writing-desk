/**
 * 文献全文派生层 · MinerU 外部 CLI 适配器（P2，见 docs/文献全文与资料池方案.md §4.7）。
 *
 * 原则：不下载到仓库、不内嵌 Python 运行时、不进备份；只有用户在 设置 → 文献全文 显式填写
 * MinerU 可执行文件路径后才可用。调用形态按本机 `--help` 校准：`<bin> -p <pdf> -o <outDir>`
 * （mineru 2.x 与 magic-pdf 1.x 共用 -p / -o 两个参数）。
 *
 * 输出解析：MinerU 会把结果写到 <outDir>/<name>/auto/<name>.md 与 <name>_middle.json；
 * 页锚点必须从 middle.json 的 pdf_info[].page_idx 重建（不能只用它的 .md，因为 .md 没有页边界）。
 */
import fs from 'node:fs'
import path from 'node:path'
import { execFile, execFileSync } from 'node:child_process'

export class MineruError extends Error {
  constructor(message, { code = '', fatal = false, aborted = false } = {}) {
    super(message)
    this.name = 'MineruError'
    this.code = code
    this.fatal = Boolean(fatal)
    this.aborted = Boolean(aborted)
  }
}

const SAFE_BIN = /^[A-Za-z0-9_./~-]+$/

/** 简单的递归找文件：返回所有以 suffix 结尾的文件（按路径深度浅的优先）。 */
function findFilesBySuffix(rootDir, suffix) {
  const out = []
  const walk = (dir, depth) => {
    if (depth > 6) return
    let entries = []
    try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const e of entries) {
      const full = path.join(dir, e.name)
      if (e.isDirectory()) walk(full, depth + 1)
      else if (e.isFile() && e.name.toLowerCase().endsWith(suffix)) out.push({ full, depth })
    }
  }
  walk(rootDir, 0)
  out.sort((a, b) => a.depth - b.depth || a.full.localeCompare(b.full))
  return out.map(x => x.full)
}

let detectCache = null // { key, value }

/**
 * 探测 MinerU 可用性（带缓存；refresh=true 强制重查）。
 * binPath 为空 → configured:false（界面不出现 MinerU 选项）。返回 { configured, available, bin, name, version, message }。
 */
export function detectMineru({ binPath = '', refresh = false } = {}) {
  const raw = String(binPath || '').trim()
  const key = raw
  if (detectCache && detectCache.key === key && !refresh) return detectCache.value
  const value = (() => {
    if (!raw) return { configured: false, available: false, bin: '', name: '', version: '', message: '未配置 MinerU 路径' }
    if (!SAFE_BIN.test(raw)) return { configured: true, available: false, bin: raw, name: '', version: '', message: 'MinerU 路径包含不支持的字符' }
    const name = path.basename(raw)
    const probe = args => {
      try {
        const out = execFileSync(raw, args, { timeout: 4000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
        return { ok: true, text: String(out || '') }
      } catch (e) {
        if (e && e.code === 'ENOENT') return { ok: false, missing: true, text: '' }
        if (e && e.code === 'EACCES') return { ok: false, missing: true, text: '' }
        const text = String((e && (e.stdout || e.stderr)) || '')
        return { ok: false, text }
      }
    }
    let got = probe(['--version'])
    if (!got.ok && !got.missing) got = probe(['--help'])
    if (!got.ok && !got.missing) {
      // 有些 CLI 对 --version/--help 退出码非 0 但确实存在：再探一次可执行文件本身
      try { fs.accessSync(raw, fs.constants.X_OK); got = { ok: true, text: got.text } } catch { /* ignore */ }
    }
    if (!got.ok) {
      return {
        configured: true, available: false, bin: raw, name, version: '',
        message: got.missing ? `找不到 MinerU 可执行文件：${raw}` : 'MinerU 无法运行（--version / --help 均失败）',
      }
    }
    const version = String(got.text || '').split(/\r?\n/).map(s => s.trim()).find(Boolean) || ''
    return { configured: true, available: true, bin: raw, name, version: version.slice(0, 80), message: '' }
  })()
  detectCache = { key, value }
  return value
}

export function __clearMineruDetectCache() { detectCache = null }

function abortedError() { return new MineruError('已取消', { code: 'aborted', aborted: true }) }

function runExec(bin, args, { timeoutMs = 600000, signal, maxBuffer = 32 * 1024 * 1024, cwd } = {}) {
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) return reject(abortedError())
    let settled = false
    const finish = (fn, v) => {
      if (settled) return
      settled = true
      if (signal) { try { signal.removeEventListener('abort', onAbort) } catch { /* ignore */ } }
      fn(v)
    }
    const child = execFile(bin, args, { timeout: timeoutMs, maxBuffer, encoding: 'utf8', cwd, env: { ...process.env, NO_COLOR: '1' } }, (error, stdout, stderr) => {
      if (error) {
        if (signal && signal.aborted) return finish(reject, abortedError())
        if (error.code === 'ENOENT') return finish(reject, new MineruError(`找不到 MinerU 可执行文件：${bin}`, { code: 'missing_bin', fatal: true }))
        const detail = String(stderr || error.message || '').trim().split(/\r?\n/).filter(Boolean).slice(-2).join(' ').slice(0, 300)
        return finish(reject, new MineruError(detail || `${path.basename(bin)} 执行失败`, { code: 'mineru_exec_failed' }))
      }
      finish(resolve, String(stdout || ''))
    })
    const onAbort = () => { try { child.kill('SIGTERM') } catch { /* ignore */ } }
    if (signal) signal.addEventListener('abort', onAbort, { once: true })
  })
}

/** 单个 block 的纯文本：lines[].spans[].content，或嵌套 blocks，或直接 text。 */
function blockText(block) {
  if (!block || typeof block !== 'object') return ''
  if (Array.isArray(block.lines)) {
    return block.lines.map(line => {
      const spans = Array.isArray(line && line.spans) ? line.spans : []
      return spans.map(s => String((s && (s.content ?? s.text)) ?? '')).join('')
    }).filter(s => s.trim()).join('\n')
  }
  if (Array.isArray(block.blocks)) return block.blocks.map(blockText).filter(Boolean).join('\n\n')
  if (typeof block.text === 'string') return block.text
  return ''
}

/**
 * 解析 MinerU 的 middle.json → 逐页分段 [{ page (1 基), heading:null, text }]。
 * 兼容 pdf_info[].para_blocks / blocks；标题块（type=title）保留为 Markdown 标题（阅读层目录用）。
 */
export function parseMineruMiddle(middle) {
  const info = middle && Array.isArray(middle.pdf_info)
    ? middle.pdf_info
    : (middle && Array.isArray(middle.pages) ? middle.pages : [])
  const rows = []
  for (const p of info) {
    if (!p || typeof p !== 'object') continue
    const rawIdx = p.page_idx ?? p.page ?? p.index
    const idx = Number.isInteger(Number(rawIdx)) && Number(rawIdx) >= 0 ? Number(rawIdx) : rows.length
    const blocks = Array.isArray(p.para_blocks) ? p.para_blocks : (Array.isArray(p.blocks) ? p.blocks : [])
    const parts = []
    for (const b of blocks) {
      const text = blockText(b).trim()
      if (!text) continue
      const type = String((b && b.type) || '').toLowerCase()
      if (type === 'title' || type === 'chapter_title' || /title$/.test(type)) {
        const lv = Math.min(4, Math.max(1, Number(b && (b.text_level ?? b.level)) || 1))
        parts.push('#'.repeat(lv) + ' ' + text.replace(/\s*\n+\s*/g, ' '))
      } else if (type === 'table' && typeof b.html === 'string' && b.html.trim()) {
        parts.push(text || b.html)
      } else {
        parts.push(text)
      }
    }
    rows.push({ page: idx + 1, heading: null, text: parts.join('\n\n') })
  }
  rows.sort((a, b) => a.page - b.page)
  const out = []
  for (const r of rows) {
    if (out.length && out[out.length - 1].page === r.page) {
      const prev = out[out.length - 1]
      prev.text = [prev.text, r.text].filter(Boolean).join('\n\n')
    } else out.push(r)
  }
  return out
}

/**
 * 对单个 PDF 跑一次 MinerU（整篇，一次子进程）。
 * 返回 { pages:[{page,heading,text}], mdPath, middlePath }；失败抛 MineruError（fatal 表示不可重试）。
 */
export async function runMineruExtract({ filePath, workDir, bin = '', signal, timeoutMs = 600000 } = {}) {
  const det = detectMineru({ binPath: bin })
  if (!det.available) throw new MineruError(det.message || 'MinerU 不可用（请在 设置 → 文献全文 填写可执行文件路径）', { code: 'mineru_unavailable', fatal: true })
  if (!workDir) throw new MineruError('缺少临时工作目录', { code: 'mineru_failed', fatal: true })
  const outDir = path.join(workDir, 'mineru-out')
  fs.mkdirSync(outDir, { recursive: true })
  await runExec(det.bin, ['-p', filePath, '-o', outDir], { timeoutMs, signal })
  const mids = findFilesBySuffix(outDir, '_middle.json')
  if (!mids.length) throw new MineruError('MinerU 没有产出 *_middle.json（无法按页重建页锚点）', { code: 'mineru_no_middle', fatal: true })
  let middle
  try { middle = JSON.parse(fs.readFileSync(mids[0], 'utf8')) } catch (e) {
    throw new MineruError('MinerU 的 middle.json 无法解析：' + (e && e.message ? e.message : e), { code: 'mineru_bad_middle', fatal: true })
  }
  const pages = parseMineruMiddle(middle)
  if (!pages.length || !pages.some(p => String(p.text || '').trim())) {
    throw new MineruError('MinerU 没有识别出文字', { code: 'mineru_empty', fatal: true })
  }
  const md = findFilesBySuffix(outDir, '.md')[0] || ''
  return { pages, mdPath: md, middlePath: mids[0] }
}