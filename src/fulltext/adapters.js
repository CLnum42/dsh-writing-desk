/**
 * 文献全文 2.0 · 增强转换器探测与调用（P3：可移植与开源）。
 *
 * 设计原则：
 *   - 不内嵌、不自动安装：只有本机 PATH（或环境变量 / 设置）里真的找得到时才在界面出现；
 *   - 只作为「显式选择」的增强路径（转换菜单里点一下才用），不参与默认 auto 流程；
 *   - 输出统一转成 Markdown 文本，再交给同一个派生缓存写入（unit=section）。
 *
 * 支持的适配器：
 *   - docling    ：IBM Docling CLI（版式 / 表格 / 公式更好）。调用 `docling --to md --output <tmpDir> <file>` 后读产物 .md；
 *                  找不到产物时尝试 stdout。
 *   - markitdown ：Microsoft MarkItDown CLI（轻量多格式 → Markdown）。调用 `markitdown <file>` 读 stdout。
 */
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { execFile } from 'node:child_process'

export const ENHANCED_ADAPTERS = Object.freeze([
  {
    id: 'docling', label: 'Docling', extractorLabel: 'Docling 转换',
    desc: '版式 / 表格 / 公式更稳 · 本机运行 · 免费',
    envs: ['WRITING_DESK_DOCLING_PATH', 'DOCLING_PATH'], names: ['docling'],
  },
  {
    id: 'markitdown', label: 'MarkItDown', extractorLabel: 'MarkItDown 转换',
    desc: '轻量多格式转 Markdown · 本机运行 · 免费',
    envs: ['WRITING_DESK_MARKITDOWN_PATH', 'MARKITDOWN_PATH'], names: ['markitdown'],
  },
])

export const ENHANCED_ADAPTER_IDS = Object.freeze(ENHANCED_ADAPTERS.map(a => a.id))

function isExecutable(p) {
  try {
    const st = fs.statSync(p)
    if (!st.isFile()) return false
    fs.accessSync(p, fs.constants.X_OK)
    return true
  } catch { return false }
}

/** 在 PATH 与常见安装目录里找可执行文件；找不到返回空串。 */
export function findExecutableOnPath(names, extraDirs = []) {
  const dirs = []
  for (const d of String(process.env.PATH || '').split(path.delimiter)) if (d) dirs.push(d)
  for (const d of ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', ...extraDirs]) if (d) dirs.push(d)
  const seen = new Set()
  for (const raw of names) {
    const name = String(raw || '').trim()
    if (!name) continue
    if (name.includes('/') || name.includes(path.sep)) {
      if (isExecutable(name)) return name
      continue
    }
    for (const d of dirs) {
      const full = path.join(d, name)
      if (seen.has(full)) continue
      seen.add(full)
      if (isExecutable(full)) return full
    }
  }
  return ''
}

let detectCache = null // { key, list }

/** 探测本机可用的增强转换器：返回每个适配器 { id, label, desc, available, bin }；带缓存（env/PATH 变化自动失效）。 */
export function detectEnhancedAdapters({ refresh = false } = {}) {
  const key = [process.env.PATH || '', ...ENHANCED_ADAPTERS.flatMap(a => a.envs.map(e => process.env[e] || ''))].join('|')
  if (!refresh && detectCache && detectCache.key === key) return detectCache.list
  const list = ENHANCED_ADAPTERS.map(a => {
    let bin = ''
    for (const e of a.envs) {
      const v = String(process.env[e] || '').trim()
      if (v && isExecutable(v)) { bin = v; break }
    }
    if (!bin) bin = findExecutableOnPath(a.names)
    return { id: a.id, label: a.label, desc: a.desc, available: Boolean(bin), bin }
  })
  detectCache = { key, list }
  return list
}

export function __clearEnhancedAdapterCache() {
  detectCache = null
}

function cleanMarkdown(stdout) {
  return String(stdout || '')
    .replace(/\r\n?/g, '\n')
    .replace(/\u0000/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function execAdapter(bin, args, { timeoutMs = 180000, maxBuffer = 128 * 1024 * 1024 } = {}) {
  return new Promise(resolve => {
    execFile(bin, args, { timeout: timeoutMs, maxBuffer, encoding: 'utf8' }, (error, stdout, stderr) => {
      resolve({ error, stdout: String(stdout || ''), stderr: String(stderr || '') })
    })
  })
}

function findFirstMd(dir) {
  const out = []
  const walk = (d, depth) => {
    if (depth > 5) return
    let entries = []
    try { entries = fs.readdirSync(d, { withFileTypes: true }) } catch { return }
    for (const e of entries) {
      const full = path.join(d, e.name)
      if (e.isDirectory()) walk(full, depth + 1)
      else if (e.isFile() && e.name.toLowerCase().endsWith('.md')) out.push(full)
    }
  }
  walk(dir, 0)
  out.sort((a, b) => a.length - b.length || a.localeCompare(b))
  return out[0] || ''
}

/** 运行一个增强转换器，返回 Markdown 文本；不可用 / 失败时抛带中文说明的 Error。 */
export async function runAdapterMarkdown(id, filePath, { timeoutMs = 180000 } = {}) {
  const spec = ENHANCED_ADAPTERS.find(a => a.id === id)
  if (!spec) throw new Error('未知的增强转换器：' + String(id || ''))
  const det = detectEnhancedAdapters().find(a => a.id === id)
  if (!det || !det.available) throw new Error(`${spec.label} 不可用：本机 PATH 中找不到 ${spec.names[0]}（可选安装后重试）`)
  const bin = det.bin
  if (id === 'markitdown') {
    const got = await execAdapter(bin, [filePath], { timeoutMs })
    if (got.error) {
      const msg = got.error.code === 'ENOENT' ? `找不到 ${spec.label} 可执行文件` : `${spec.label} 运行失败：${String(got.stderr || got.error.message || got.error).trim().split('\n')[0].slice(0, 200)}`
      throw new Error(msg)
    }
    const md = cleanMarkdown(got.stdout)
    if (!md) throw new Error(`${spec.label} 没有输出 Markdown`)
    return md
  }
  // docling：输出到临时目录，优先读产物文件；没有产物再看 stdout
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wd-docling-'))
  try {
    const args = ['--to', 'md', '--output', tmpDir, filePath]
    const got = await execAdapter(bin, args, { timeoutMs })
    const produced = findFirstMd(tmpDir)
    let md = ''
    if (produced) {
      try { md = cleanMarkdown(fs.readFileSync(produced, 'utf8')) } catch { md = '' }
    }
    if (!md) md = cleanMarkdown(got.stdout)
    if (got.error && !md) {
      const msg = got.error.code === 'ENOENT' ? `找不到 ${spec.label} 可执行文件` : `${spec.label} 运行失败：${String(got.stderr || got.error.message || got.error).trim().split('\n')[0].slice(0, 200)}`
      throw new Error(msg)
    }
    if (!md) throw new Error(`${spec.label} 没有输出 Markdown`)
    return md
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }) } catch { /* ignore */ }
  }
}