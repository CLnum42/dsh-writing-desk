import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { HttpError } from './http.js'

/**
 * Git / GitHub 云端备份服务（替代原异盘 / 云盘目录镜像）：
 *  - 直接把写作台数据目录作为 Git 工作区（.git 在数据目录根），只跟踪写作核心数据；
 *    backups/、trash/、项目 .trash/.history/.sync-backups/exports 等运行数据由 .gitignore 排除。
 *  - 只在 GitHub 私有仓库上工作：创建仓库用 `gh repo create --private`；绑定 GitHub 地址时用 `gh repo view` 核验私有可见性。
 *  - 自动备份：store 写入后防抖，最多每 10 分钟自动 commit + push 一次；「版本提交」时立即 commit + push。
 *  - 永不 force push；远程领先时只记录错误，等待人工处理，避免覆盖另一台设备的提交。
 *  - 配置与最近状态存于数据目录旁边的 <dataDir>.git-settings.json（数据目录整体丢失后仍保留远端信息）。
 */

export const DEFAULT_BRANCH = 'main'
export const MAX_SINGLE_FILE = 45 * 1024 * 1024
export const AUTO_DEBOUNCE_MS = 30 * 1000
export const AUTO_MIN_INTERVAL_MS = 10 * 60 * 1000
export const GIT_TIMEOUT_MS = 120 * 1000
export const GH_TIMEOUT_MS = 30 * 1000
export const LOG_KEEP = 100
export const GITIGNORE_START = '# >>> writing-desk managed (auto-generated; edit outside this block) >>>'
export const GITIGNORE_END = '# <<< writing-desk managed <<<'

export const nowIso = () => new Date().toISOString()
const pad = n => String(n).padStart(2, '0')
export function localStamp(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}
export function gitBin() { return process.env.WRITING_DESK_GIT_BIN || 'git' }
export function ghBin() { return process.env.WRITING_DESK_GH_BIN || 'gh' }
export function allowLocalRemote() { return process.env.WRITING_DESK_GIT_ALLOW_LOCAL === '1' }
/** 测试接缝：把 GitHub https 地址映射到本地裸仓库目录，避免自动化测试访问真实 GitHub。 */
export function actualRemoteUrl(settings) {
  const localRoot = process.env.WRITING_DESK_GIT_LOCAL_REMOTE_DIR
  if (localRoot && settings.githubSlug && /^https:\/\/github\.com\//.test(settings.remoteUrl || '')) {
    return path.join(localRoot, `${settings.githubSlug.replace('/', '__')}.git`)
  }
  return settings.remoteUrl
}

export function readJsonDirect(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return fallback }
}
export function writeJsonDirect(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2))
  fs.renameSync(tmp, file)
}
export function writeFileIfChanged(file, text) {
  try { if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === text) return false } catch { /* ignore */ }
  fs.writeFileSync(file, text)
  return true
}
export function truncate(text, max = 500) {
  const s = String(text || '').replace(/\s+/g, ' ').trim()
  return s.length > max ? s.slice(0, max) + '…' : s
}

export function execCmd(bin, args, opts = {}) {
  return new Promise(resolve => {
    const child = execFile(bin, args, {
      cwd: opts.cwd,
      timeout: opts.timeout || GIT_TIMEOUT_MS,
      maxBuffer: 8 * 1024 * 1024,
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: '0',
        GIT_ASKPASS: process.env.GIT_ASKPASS || '/usr/bin/true',
        LC_ALL: 'C',
        LANG: 'C',
      },
    }, (error, stdout, stderr) => {
      const code = error && typeof error.code === 'number' ? error.code : (error ? 1 : 0)
      const missing = !!(error && (error.code === 'ENOENT' || /ENOENT/.test(String(error.message || ''))))
      resolve({
        ok: !error, code, missing,
        stdout: String(stdout || ''), stderr: String(stderr || ''),
        error: error ? String(error.message || error) : '',
      })
    })
    if (opts.input !== undefined && child && child.stdin) child.stdin.end(opts.input)
  })
}

/** 解析并规范化远程地址；GitHub 仓库返回 owner/repo，用于私有可见性校验。 */
export function normalizeGitRemote(raw) {
  const v = String(raw || '').trim()
  if (!v) return { url: '', github: null }
  if (/^https?:\/\/[^/@\s]+:[^/@\s]+@/i.test(v) || /^https?:\/\/[^/@\s]+@/i.test(v)) {
    const err = new HttpError(400, '远程地址里不要直接写用户名或口令；请使用 https://github.com/owner/repo.git 或 SSH 地址，凭证交给系统钥匙串 / gh 管理')
    err.code = 'GIT_REMOTE_CREDENTIALS'
    throw err
  }
  let m = v.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/)
  if (m) {
    if (m[1].startsWith('.') || m[2].startsWith('.') || m[1] === '..' || m[2] === '..') {
      const err = new HttpError(400, 'GitHub 仓库名无效'); err.code = 'GIT_REMOTE_INVALID'; throw err
    }
    return { url: `https://github.com/${m[1]}/${m[2]}.git`, github: { owner: m[1], repo: m[2], slug: `${m[1]}/${m[2]}` } }
  }
  m = v.match(/^(?:https:\/\/github\.com\/|git@github\.com:)([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/)
  if (m) {
    const owner = m[1]; const repo = m[2]
    const prefix = v.startsWith('git@') ? `git@github.com:${owner}/${repo}.git` : `https://github.com/${owner}/${repo}.git`
    return { url: prefix, github: { owner, repo, slug: `${owner}/${repo}` } }
  }
  if (/^https?:\/\/github\.com\//i.test(v) || /github\.com[:/]/i.test(v)) {
    const err = new HttpError(400, 'GitHub 地址格式应类似 https://github.com/owner/repo.git 或 git@github.com:owner/repo.git')
    err.code = 'GIT_REMOTE_INVALID'
    throw err
  }
  if (/^https:\/\/[^\s]+$/i.test(v) || /^ssh:\/\/[^\s]+$/i.test(v) || /^git@[^:\s]+:[^\s]+$/i.test(v)) {
    return { url: v, github: null }
  }
  if (path.isAbsolute(v) || /^file:\/\//i.test(v)) {
    if (!allowLocalRemote()) {
      const err = new HttpError(400, '只支持 GitHub 远程仓库或 https/ssh Git 地址')
      err.code = 'GIT_REMOTE_INVALID'
      throw err
    }
    return { url: v, github: null, local: true }
  }
  const err = new HttpError(400, '远程地址格式无效：请填写 GitHub 私有仓库地址（如 https://github.com/owner/repo.git）或 owner/repo')
  err.code = 'GIT_REMOTE_INVALID'
  throw err
}

export function validateBranch(raw) {
  const b = String(raw || '').trim() || DEFAULT_BRANCH
  if (b.length > 100 || !/^[A-Za-z0-9._/-]+$/.test(b) || b.startsWith('-') || b.startsWith('/') || b.endsWith('/') || b.includes('..') || b.includes('//')) {
    const err = new HttpError(400, 'Git 分支名无效（只能包含字母、数字、. _ / -，且不能以 - 或 / 开头）')
    err.code = 'GIT_BRANCH_INVALID'
    throw err
  }
  return b
}

export function mapGitError(result, fallback = 'Git 操作失败') {
  const raw = `${result && result.stderr ? result.stderr : ''} ${result && result.stdout ? result.stdout : ''}`.trim()
  const low = raw.toLowerCase()
  if (low.includes('could not resolve host') || low.includes('unable to access') || low.includes('timed out') || low.includes('network is unreachable') || low.includes('connection refused')) {
    return '无法连接 GitHub（网络不可用或超时）'
  }
  if (low.includes('authentication failed') || low.includes('could not read username') || low.includes('could not read password') || low.includes('terminal prompts disabled') || low.includes('invalid username or token') || low.includes('permission denied (publickey)') || low.includes('support for password authentication')) {
    return 'GitHub 认证失败：请在终端确认 gh auth setup-git，或重新执行 gh auth login'
  }
  if (low.includes('rejected') || low.includes('non-fast-forward') || low.includes('fetch first') || low.includes('failed to push some refs')) {
    return '远程仓库有本机没有的新提交，已停止推送（不会强制覆盖）；请先在另一台设备或终端处理远程提交'
  }
  if (low.includes('nothing to commit')) return '没有新的改动可提交'
  return `${fallback}：${truncate(raw || (result && result.error) || '未知错误', 300)}`
}

