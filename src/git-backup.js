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

const DEFAULT_BRANCH = 'main'
const MAX_SINGLE_FILE = 45 * 1024 * 1024
const AUTO_DEBOUNCE_MS = 30 * 1000
const AUTO_MIN_INTERVAL_MS = 10 * 60 * 1000
const GIT_TIMEOUT_MS = 120 * 1000
const GH_TIMEOUT_MS = 30 * 1000
const LOG_KEEP = 100
const GITIGNORE_START = '# >>> writing-desk managed (auto-generated; edit outside this block) >>>'
const GITIGNORE_END = '# <<< writing-desk managed <<<'

const nowIso = () => new Date().toISOString()
const pad = n => String(n).padStart(2, '0')
function localStamp(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}
function gitBin() { return process.env.WRITING_DESK_GIT_BIN || 'git' }
function ghBin() { return process.env.WRITING_DESK_GH_BIN || 'gh' }
function allowLocalRemote() { return process.env.WRITING_DESK_GIT_ALLOW_LOCAL === '1' }
/** 测试接缝：把 GitHub https 地址映射到本地裸仓库目录，避免自动化测试访问真实 GitHub。 */
function actualRemoteUrl(settings) {
  const localRoot = process.env.WRITING_DESK_GIT_LOCAL_REMOTE_DIR
  if (localRoot && settings.githubSlug && /^https:\/\/github\.com\//.test(settings.remoteUrl || '')) {
    return path.join(localRoot, `${settings.githubSlug.replace('/', '__')}.git`)
  }
  return settings.remoteUrl
}

function readJsonDirect(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return fallback }
}
function writeJsonDirect(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2))
  fs.renameSync(tmp, file)
}
function writeFileIfChanged(file, text) {
  try { if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === text) return false } catch { /* ignore */ }
  fs.writeFileSync(file, text)
  return true
}
function truncate(text, max = 500) {
  const s = String(text || '').replace(/\s+/g, ' ').trim()
  return s.length > max ? s.slice(0, max) + '…' : s
}

function execCmd(bin, args, opts = {}) {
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

function validateBranch(raw) {
  const b = String(raw || '').trim() || DEFAULT_BRANCH
  if (b.length > 100 || !/^[A-Za-z0-9._/-]+$/.test(b) || b.startsWith('-') || b.startsWith('/') || b.endsWith('/') || b.includes('..') || b.includes('//')) {
    const err = new HttpError(400, 'Git 分支名无效（只能包含字母、数字、. _ / -，且不能以 - 或 / 开头）')
    err.code = 'GIT_BRANCH_INVALID'
    throw err
  }
  return b
}

function mapGitError(result, fallback = 'Git 操作失败') {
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

export function createGitBackupService(store) {
  const dataDir = store.dataDir
  const settingsFile = `${dataDir}.git-settings.json`
  const logFile = path.join(dataDir, 'backups', 'git-log.json')
  const gitDir = path.join(dataDir, '.git')

  let ghCache = null
  let writeTimer = null
  let syncQueue = Promise.resolve()
  let restoring = false

  function readSettings() {
    const raw = readJsonDirect(settingsFile, {})
    const s = raw && typeof raw === 'object' ? raw : {}
    const st = s.state && typeof s.state === 'object' ? s.state : {}
    return {
      enabled: s.enabled === true,
      remoteUrl: typeof s.remoteUrl === 'string' ? s.remoteUrl : '',
      githubSlug: typeof s.githubSlug === 'string' ? s.githubSlug : '',
      remotePrivateVerified: s.remotePrivateVerified === true,
      branch: validateBranch(s.branch || DEFAULT_BRANCH),
      autoPush: s.autoPush !== false,
      includeFiles: s.includeFiles !== false,
      state: {
        lastAttemptAt: st.lastAttemptAt || null,
        lastSyncAt: st.lastSyncAt || null,
        lastSyncKind: st.lastSyncKind || null,
        lastCommitAt: st.lastCommitAt || null,
        lastCommit: st.lastCommit || null,
        lastMessage: st.lastMessage || null,
        lastPushAt: st.lastPushAt || null,
        lastPushOk: typeof st.lastPushOk === 'boolean' ? st.lastPushOk : null,
        lastError: st.lastError || null,
        lastWarning: st.lastWarning || null,
        lastLargeSkipped: Array.isArray(st.lastLargeSkipped) ? st.lastLargeSkipped : [],
      },
    }
  }

  function writeSettings(settings) {
    writeJsonDirect(settingsFile, settings)
  }

  function readLog() {
    const raw = readJsonDirect(logFile, [])
    return Array.isArray(raw) ? raw : []
  }

  function appendLog(entry) {
    const list = readLog()
    list.push({ at: nowIso(), ...entry })
    try { writeJsonDirect(logFile, list.slice(-LOG_KEEP)) } catch { /* 日志失败不影响同步 */ }
  }

  async function runGit(args, opts = {}) {
    return execCmd(gitBin(), ['-c', 'core.quotepath=false', ...args], { cwd: dataDir, timeout: opts.timeout || GIT_TIMEOUT_MS, input: opts.input })
  }

  async function runGh(args, opts = {}) {
    return execCmd(ghBin(), args, { cwd: dataDir, timeout: opts.timeout || GH_TIMEOUT_MS })
  }

  async function ghInfo(refresh = false) {
    if (!refresh && ghCache && Date.now() - ghCache.at < 30000) return ghCache.value
    const r = await runGh(['auth', 'status'], { timeout: 10000 })
    const text = `${r.stdout}\n${r.stderr}`
    const m = text.match(/account\s+([A-Za-z0-9_-]+)/i)
    const value = {
      available: !r.missing,
      authenticated: !!r.ok,
      login: r.ok && m ? m[1] : null,
    }
    ghCache = { at: Date.now(), value }
    return value
  }

  async function verifyGithubPrivate(slug) {
    const r = await runGh(['repo', 'view', slug, '--json', 'visibility,isPrivate'])
    if (!r.ok) {
      const gh = await ghInfo(true)
      if (!gh.available) {
        const err = new HttpError(400, '未找到 GitHub CLI（gh），无法核验私有仓库。请安装 gh 并执行 gh auth login')
        err.code = 'GIT_GH_MISSING'
        throw err
      }
      if (!gh.authenticated) {
        const err = new HttpError(400, '尚未登录 GitHub CLI，无法核验私有仓库。请先在终端执行 gh auth login')
        err.code = 'GIT_GH_UNAUTHENTICATED'
        throw err
      }
      const err = new HttpError(400, `无法访问 GitHub 仓库 ${slug}：请确认仓库已创建且当前账号有权限（${truncate(r.stderr || r.error, 180)}）`)
      err.code = 'GIT_REPO_UNAVAILABLE'
      throw err
    }
    let info = null
    try { info = JSON.parse(r.stdout) } catch { /* ignore */ }
    const isPrivate = !!(info && (info.isPrivate === true || String(info.visibility || '').toUpperCase() === 'PRIVATE'))
    if (!isPrivate) {
      const err = new HttpError(400, `写作台只允许使用 GitHub 私有仓库：${slug} 当前是公开仓库，请先改为 Private 再连接`)
      err.code = 'GIT_REPO_NOT_PRIVATE'
      throw err
    }
    return info
  }

  function gitignoreContent(includeFiles) {
    const managed = [
      GITIGNORE_START,
      '# 本地运行数据：备份包 / 回收站 / 自动修订历史 / 同步前备份 / 临时与损坏文件 / 派生缓存（全文提取与检索索引，可再生）',
      'backups/',
      'trash/',
      'derived/',
      '**/.trash/',
      '**/.history/',
      '**/.sync-backups/',
      '**/exports/',
      '**/*.corrupt-*',
      '**/*.tmp-*',
      '.DS_Store',
      '*.log',
    ]
    if (!includeFiles) managed.push('# 不包含资料原件（files/ 下上传文件）', 'projects/*/files/')
    managed.push(GITIGNORE_END)
    return managed.join('\n') + '\n'
  }

  function writeGitignore(includeFiles) {
    const file = path.join(dataDir, '.gitignore')
    let existing = ''
    try { existing = fs.readFileSync(file, 'utf8') } catch { /* new file */ }
    const block = gitignoreContent(includeFiles)
    const start = existing.indexOf(GITIGNORE_START)
    const end = existing.indexOf(GITIGNORE_END)
    let next
    if (start >= 0 && end > start) {
      next = existing.slice(0, start) + block + existing.slice(end + GITIGNORE_END.length).replace(/^\n*/, '\n')
    } else {
      const base = existing.trimEnd()
      next = (base ? base + '\n\n' : '') + block
    }
    writeFileIfChanged(file, next)
  }

  async function hasHead() {
    const r = await runGit(['rev-parse', '--verify', 'HEAD'])
    return r.ok
  }

  async function ensureRepo(settings) {
    fs.mkdirSync(dataDir, { recursive: true })
    if (!fs.existsSync(gitDir)) {
      const r = await runGit(['init', '-b', settings.branch])
      if (!r.ok) {
        const r2 = await runGit(['init'])
        if (!r2.ok) throw new Error(mapGitError(r2, 'git init 失败'))
        await runGit(['symbolic-ref', 'HEAD', `refs/heads/${settings.branch}`])
      }
      appendLog({ kind: 'init', branch: settings.branch })
    }
    writeGitignore(settings.includeFiles)
    if (!(await hasHead())) {
      // 空仓库：确保当前分支名与设置一致
      await runGit(['symbolic-ref', 'HEAD', `refs/heads/${settings.branch}`])
    }
    if (settings.remoteUrl) {
      const remote = actualRemoteUrl(settings)
      const cur = await runGit(['remote', 'get-url', 'origin'])
      const changed = !cur.ok || cur.stdout.trim() !== remote
      if (cur.ok && changed) await runGit(['remote', 'set-url', 'origin', remote])
      else if (!cur.ok) await runGit(['remote', 'add', 'origin', remote])
      // 绑定到新的远程仓库时清掉旧的远程跟踪引用，否则旧提交会被误判为「已推送」而跳过首次推送
      if (changed) await runGit(['update-ref', '-d', `refs/remotes/origin/${settings.branch}`])
    }
    return true
  }

  async function commitWithIdentity(message) {
    const name = (await runGit(['config', 'user.name'])).stdout.trim()
    const email = (await runGit(['config', 'user.email'])).stdout.trim()
    const args = []
    if (!name) args.push('-c', 'user.name=写作台')
    if (!email) args.push('-c', 'user.email=writing-desk@localhost')
    args.push('commit', '-m', message)
    return runGit(args)
  }

  async function statusPorcelain() {
    const r = await runGit(['status', '--porcelain', '-z', '-uall'])
    if (!r.ok) return { ok: false, paths: [], raw: '', result: r }
    const tokens = r.stdout.split('\0').filter(Boolean)
    const paths = []
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i]
      if (t.length < 4) continue
      const xy = t.slice(0, 2)
      const p = t.slice(3)
      paths.push({ xy, path: p })
      if (/[RC]/.test(xy) && i + 1 < tokens.length) {
        paths.push({ xy: '  ', path: tokens[i + 1], renamedFrom: p })
        i++
      }
    }
    return { ok: true, paths, raw: r.stdout, result: r }
  }

  async function excludeBigFile(rel) {
    const infoDir = path.join(gitDir, 'info')
    const file = path.join(infoDir, 'exclude')
    fs.mkdirSync(infoDir, { recursive: true })
    let cur = ''
    try { cur = fs.readFileSync(file, 'utf8') } catch { /* ignore */ }
    const line = '/' + rel.replace(/\\/g, '/').replace(/^\/+/, '')
    if (!cur.split('\n').map(x => x.trim()).includes(line)) {
      fs.writeFileSync(file, (cur && !cur.endsWith('\n') ? cur + '\n' : cur) + line + '\n')
    }
  }

  async function aheadCount(settings) {
    const r = await runGit(['rev-list', '--left-right', '--count', `HEAD...refs/remotes/origin/${settings.branch}`])
    if (!r.ok) return { ahead: null, behind: null }
    const parts = r.stdout.trim().split(/\s+/).map(n => Number(n))
    if (parts.length !== 2 || parts.some(n => !Number.isFinite(n))) return { ahead: null, behind: null }
    return { ahead: parts[0], behind: parts[1] }
  }

  async function doSync(opts = {}) {
    const settings = readSettings()
    if (!settings.enabled || !settings.remoteUrl) {
      const err = new HttpError(400, '尚未配置 Git / GitHub 云端备份')
      err.code = 'GIT_NOT_CONFIGURED'
      throw err
    }
    const started = nowIso()
    const message = truncate(opts.message || `自动备份：${localStamp()}`, 200)
    const largeSkipped = []
    const state = { ...settings.state, lastAttemptAt: started, lastSyncKind: opts.kind || 'auto' }
    try {
      await ensureRepo(settings)
      const st = await statusPorcelain()
      if (!st.ok) throw new Error(mapGitError(st.result, 'git status 失败'))
      // 单文件超过 45MB：不进入 Git（GitHub 单文件上限 100MB），写入本地 .git/info/exclude 并记录提示
      for (const item of st.paths) {
        if (!item.path || item.renamedFrom) continue
        const full = path.join(dataDir, item.path)
        let stat = null
        try { stat = fs.statSync(full) } catch { continue }
        if (stat && stat.isFile() && stat.size > MAX_SINGLE_FILE) {
          await excludeBigFile(item.path)
          largeSkipped.push(item.path)
        }
      }
      const pending = st.paths.filter(item => item.path && !item.renamedFrom && !largeSkipped.includes(item.path))
      let committed = false
      let commit = null
      if (pending.length) {
        const add = await runGit(['add', '-A'])
        if (!add.ok) throw new Error(mapGitError(add, 'git add 失败'))
        const diff = await runGit(['diff', '--cached', '--quiet'])
        if (diff.code !== 0) {
          const cm = await commitWithIdentity(message)
          if (!cm.ok) throw new Error(mapGitError(cm, 'git commit 失败'))
          committed = true
          const rev = await runGit(['rev-parse', '--short', 'HEAD'])
          commit = rev.ok ? rev.stdout.trim() : null
          state.lastCommitAt = nowIso()
          state.lastCommit = commit
          state.lastMessage = message
          appendLog({ kind: 'commit', commit, message, files: pending.length })
        }
      }
      let pushed = false
      let pushError = null
      const aheadInfo = await aheadCount(settings)
      const ahead = aheadInfo.ahead
      const shouldPush = opts.push !== false && settings.autoPush && (committed || ahead == null || ahead > 0)
      if (shouldPush) {
        const pr = await runGit(['push', '-u', 'origin', `HEAD:refs/heads/${settings.branch}`], { timeout: GIT_TIMEOUT_MS })
        if (pr.ok) {
          pushed = true
          state.lastPushAt = nowIso()
          state.lastPushOk = true
          state.lastError = null
          appendLog({ kind: 'push', ok: true, commit: commit || state.lastCommit, branch: settings.branch })
        } else {
          pushError = mapGitError(pr, 'git push 失败')
          state.lastPushOk = false
          state.lastError = pushError
          appendLog({ kind: 'push', ok: false, error: pushError, stderr: truncate(pr.stderr || pr.error, 300) })
        }
      }
      state.lastSyncAt = nowIso()
      state.lastLargeSkipped = largeSkipped
      state.lastWarning = largeSkipped.length ? `已跳过 ${largeSkipped.length} 个大于 45MB 的文件（不进入 Git）` : null
      if (pushed || opts.push === false || settings.autoPush === false) { if (!pushError) state.lastError = null }
      writeSettings({ ...settings, state })
      return {
        ok: !pushError, committed, pushed, commit: commit || state.lastCommit || null,
        message, pushError, warning: state.lastWarning, largeSkipped, aheadBefore: ahead,
        state,
      }
    } catch (error) {
      const msg = error && error.message ? error.message : String(error)
      state.lastError = msg
      state.lastSyncAt = nowIso()
      state.lastLargeSkipped = largeSkipped
      try { writeSettings({ ...settings, state }) } catch { /* ignore */ }
      appendLog({ kind: 'error', kindDetail: opts.kind || 'auto', error: msg })
      return { ok: false, committed: false, pushed: false, commit: null, message, pushError: msg, error: msg, largeSkipped, state }
    }
  }

  /** 提交并推送（队列串行，避免并发 git 锁）；opts: {kind, message, push}；永不 force push */
  function sync(opts = {}) {
    const next = syncQueue.then(() => doSync(opts), () => doSync(opts))
    syncQueue = next.catch(() => null)
    return next
  }

  async function saveSettings(patch = {}) {
    const current = readSettings()
    const rawRemote = Object.prototype.hasOwnProperty.call(patch, 'remoteUrl') ? patch.remoteUrl : current.remoteUrl
    const parsed = normalizeGitRemote(rawRemote)
    if (parsed.github) await verifyGithubPrivate(parsed.github.slug)
    const branch = validateBranch(Object.prototype.hasOwnProperty.call(patch, 'branch') ? patch.branch : current.branch)
    const autoPush = typeof patch.autoPush === 'boolean' ? patch.autoPush : current.autoPush
    const includeFiles = typeof patch.includeFiles === 'boolean' ? patch.includeFiles : current.includeFiles
    const enabled = parsed.url ? (typeof patch.enabled === 'boolean' ? patch.enabled : true) : false
    const next = {
      ...current,
      enabled, remoteUrl: parsed.url, githubSlug: parsed.github ? parsed.github.slug : '',
      remotePrivateVerified: parsed.github ? true : false,
      branch, autoPush, includeFiles,
    }
    writeSettings(next)
    if (enabled) {
      try { await ensureRepo(next) } catch (error) {
        throw new HttpError(400, `Git 仓库初始化失败：${error && error.message ? error.message : error}`)
      }
    }
    if (enabled && patch.autoSync === true) {
      await sync({ kind: 'initial', message: patch.message || `配置 Git 备份：${localStamp()}` })
    }
    return next
  }

  async function createPrivateRepo(body = {}) {
    const gh = await ghInfo(true)
    if (!gh.available) {
      const err = new HttpError(400, '未找到 GitHub CLI（gh）。请先在终端安装 gh 并执行 gh auth login，或在 GitHub 网页创建私有仓库后把地址填进来')
      err.code = 'GIT_GH_MISSING'
      throw err
    }
    if (!gh.authenticated || !gh.login) {
      const err = new HttpError(400, '尚未登录 GitHub CLI。请先在终端执行 gh auth login')
      err.code = 'GIT_GH_UNAUTHENTICATED'
      throw err
    }
    const name = String(body.name || 'writing-desk-data').trim()
    if (!/^[A-Za-z0-9._-]{1,80}$/.test(name) || name.startsWith('.') || name.startsWith('-')) {
      const err = new HttpError(400, 'GitHub 仓库名只能包含字母、数字、点、下划线和连字符（1–80 个字符）')
      err.code = 'GIT_REPO_NAME_INVALID'
      throw err
    }
    const slug = `${gh.login}/${name}`
    const exists = await runGh(['repo', 'view', slug, '--json', 'visibility,isPrivate'])
    if (exists.ok) {
      let info = null
      try { info = JSON.parse(exists.stdout) } catch { /* ignore */ }
      const isPrivate = !!(info && (info.isPrivate === true || String(info.visibility || '').toUpperCase() === 'PRIVATE'))
      if (!isPrivate) {
        const err = new HttpError(400, `GitHub 仓库 ${slug} 已存在但为公开仓库；写作台不会使用公开仓库，请更换仓库名`)
        err.code = 'GIT_REPO_NOT_PRIVATE'
        throw err
      }
      // 已存在且是私有仓库：直接绑定，方便重装 / 重连
    } else {
      const create = await runGh(['repo', 'create', slug, '--private', '--description', '写作台私有数据备份（自动同步）'])
      if (!create.ok) {
        const err = new HttpError(400, `创建 GitHub 私有仓库失败：${truncate(create.stderr || create.error, 300)}`)
        err.code = 'GIT_REPO_CREATE_FAILED'
        throw err
      }
      appendLog({ kind: 'repo-create', repo: slug, private: true })
    }
    await verifyGithubPrivate(slug)
    const remoteUrl = `https://github.com/${slug}.git`
    const localRoot = process.env.WRITING_DESK_GIT_LOCAL_REMOTE_DIR
    if (localRoot) {
      const bare = path.join(localRoot, `${slug.replace('/', '__')}.git`)
      if (!fs.existsSync(bare)) {
        fs.mkdirSync(localRoot, { recursive: true })
        const init = await execCmd('git', ['init', '--bare', bare], { timeout: 20000 })
        if (!init.ok) {
          const err = new HttpError(400, `初始化本地测试 remote 失败：${truncate(init.stderr || init.error, 200)}`)
          err.code = 'GIT_REPO_CREATE_FAILED'
          throw err
        }
      }
    }
    const cur = readSettings()
    const saved = await saveSettings({ ...cur, remoteUrl, enabled: true, autoPush: typeof body.autoPush === 'boolean' ? body.autoPush : cur.autoPush, includeFiles: typeof body.includeFiles === 'boolean' ? body.includeFiles : cur.includeFiles, branch: body.branch || cur.branch })
    const synced = await sync({ kind: 'initial', message: `初始化 GitHub 私有备份：${slug}` })
    return { ok: true, repo: slug, private: true, settings: await settingsPublic(saved), sync: synced }
  }

  async function status() {
    const settings = readSettings()
    const repoInitialized = fs.existsSync(gitDir)
    let dirty = null
    let currentBranch = null
    let ahead = null
    let behind = null
    let lastCommit = null
    let lastCommitAt = null
    let lastMessage = null
    if (repoInitialized) {
      const br = await runGit(['rev-parse', '--abbrev-ref', 'HEAD'], { timeout: 10000 })
      if (br.ok) { const b = br.stdout.trim(); currentBranch = b === 'HEAD' ? null : b }
      const st = await runGit(['status', '--porcelain'], { timeout: 10000 })
      if (st.ok) dirty = st.stdout.split('\n').filter(l => l.trim()).length
      const lg = await runGit(['log', '-1', '--format=%h%x1f%cI%x1f%s'], { timeout: 10000 })
      if (lg.ok && lg.stdout.trim()) {
        const parts = lg.stdout.trim().split('\x1f')
        lastCommit = parts[0] || null
        lastCommitAt = parts[1] || null
        lastMessage = parts[2] || null
      }
      const ab = await aheadCount(settings)
      ahead = ab.ahead; behind = ab.behind
    }
    const gh = await ghInfo()
    return {
      enabled: settings.enabled,
      configured: !!(settings.enabled && settings.remoteUrl && repoInitialized),
      remoteUrl: settings.remoteUrl,
      githubSlug: settings.githubSlug,
      remotePrivateVerified: settings.remotePrivateVerified,
      branch: settings.branch,
      autoPush: settings.autoPush,
      includeFiles: settings.includeFiles,
      repoInitialized,
      currentBranch,
      dirty,
      ahead,
      behind,
      lastCommit,
      lastCommitAt,
      lastMessage,
      state: settings.state,
      gh,
      log: readLog().slice(-12).reverse(),
      dataDir,
    }
  }

  async function settingsPublic(s = readSettings()) {
    const st = await status()
    return { ...st, enabled: s.enabled, branch: s.branch, autoPush: s.autoPush, includeFiles: s.includeFiles }
  }

  function health() {
    const s = readSettings()
    const messages = []
    if (s.enabled && s.remoteUrl) {
      if (s.state.lastError) messages.push(`GitHub 备份异常：${s.state.lastError}`)
      else if (s.state.lastPushOk === false) messages.push('GitHub 备份推送失败：请打开设置检查网络与 gh 登录状态')
    }
    return { messages }
  }

  function onStoreWrite() {
    let s
    try { s = readSettings() } catch { return }
    if (!s.enabled || !s.remoteUrl) return
    // 固定等待一次（不因持续自动保存而反复重置），连续写作时也能按固定节奏提交
    if (writeTimer) return
    writeTimer = setTimeout(() => {
      writeTimer = null
      tickAuto().catch(() => { /* 自动同步失败只记录状态，不影响写作 */ })
    }, AUTO_DEBOUNCE_MS)
    if (writeTimer.unref) writeTimer.unref()
  }

  async function tickAuto(force = false) {
    const s = readSettings()
    if (!s.enabled || !s.remoteUrl) return { skipped: true, reason: 'Git 备份未启用' }
    const now = Date.now()
    const last = Date.parse(s.state.lastAttemptAt || '') || 0
    if (!force && last && now - last < AUTO_MIN_INTERVAL_MS) {
      if (writeTimer) clearTimeout(writeTimer)
      writeTimer = setTimeout(() => {
        writeTimer = null
        tickAuto().catch(() => {})
      }, Math.max(1000, AUTO_MIN_INTERVAL_MS - (now - last)))
      if (writeTimer.unref) writeTimer.unref()
      return { skipped: true, reason: '距离上次同步不足 10 分钟' }
    }
    const result = await sync({ kind: force ? 'manual' : 'auto', message: force ? `手动备份：${localStamp()}` : `自动备份：${localStamp()}` })
    return result
  }

  async function syncNow(body = {}) {
    const s = readSettings()
    if (!s.enabled || !s.remoteUrl) {
      const err = new HttpError(400, '尚未配置 Git / GitHub 云端备份')
      err.code = 'GIT_NOT_CONFIGURED'
      throw err
    }
    return sync({ kind: 'manual', message: body.message || `手动备份：${localStamp()}` })
  }

  /**
   * 第七轮：从 GitHub 私有仓库一键 clone 覆盖恢复。
   * 流程：验私有 → clone --depth 1 到数据目录旁的临时文件夹 → 校验像写作台数据（有 projects/*\/project.json、无符号链接）
   * → 把当前数据目录整体改名移走 → 把 clone 换到数据目录 → 旧数据移进新目录 backups/pre-restore-git/<时间戳>/ → 写回 Git 设置。
   * 任何一步失败都回滚到原目录；覆盖前保护是整目录（含 .history / .sync-backups / exports）。
   */
  async function restoreFromRemote(input = {}) {
    if (restoring) throw new HttpError(409, '已有一次从 GitHub 恢复正在进行，请稍候再试')
    const cur = readSettings()
    const rawRemote = (typeof input.remoteUrl === 'string' && input.remoteUrl.trim()) || cur.remoteUrl
    if (!rawRemote) throw new HttpError(400, '请先填写要恢复的 GitHub 私有仓库地址（或 owner/repo）')
    const parsed = normalizeGitRemote(rawRemote)
    if (!parsed.url) throw new HttpError(400, '仓库地址无效')
    if (parsed.github) await verifyGithubPrivate(parsed.github.slug)
    const branch = validateBranch(input.branch || cur.branch || DEFAULT_BRANCH)
    restoring = true
    let tempDir = ''
    let oldDir = ''
    let swapped = false
    try {
      tempDir = fs.mkdtempSync(path.join(path.dirname(dataDir), '.wd-restore-clone-'))
      const clone = await execCmd(gitBin(), ['clone', '--depth', '1', '--branch', branch, parsed.url, tempDir], {
        cwd: path.dirname(dataDir), timeout: GIT_TIMEOUT_MS,
      })
      if (!clone.ok) throw new HttpError(400, `无法 clone 远程仓库：${mapGitError(clone, 'git clone 失败')}`)

      // 校验：像写作台数据仓库；遍历时拒绝符号链接（避免把数据写到仓库外）。
      const projRoot = path.join(tempDir, 'projects')
      if (!fs.existsSync(projRoot) || !fs.statSync(projRoot).isDirectory()) {
        throw new HttpError(400, '这个仓库不像是写作台数据（缺少 projects/ 目录），已中止恢复')
      }
      const stack = [tempDir]
      while (stack.length) {
        const dir = stack.pop()
        for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
          if (ent.name === '.git') continue
          const full = path.join(dir, ent.name)
          const st = fs.lstatSync(full)
          if (st.isSymbolicLink()) throw new HttpError(400, `仓库里含符号链接（${path.relative(tempDir, full)}），已中止恢复`)
          if (st.isDirectory()) stack.push(full)
        }
      }
      const projectDirs = fs.readdirSync(projRoot, { withFileTypes: true }).filter(e => e.isDirectory() && fs.existsSync(path.join(projRoot, e.name, 'project.json')))
      if (!projectDirs.length) throw new HttpError(400, '这个仓库的 projects/ 里没有可恢复的项目（缺少 project.json），已中止恢复')
      // 目录换位之前先读出项目名（换位后 tempDir 路径就失效了）。
      const projectSummaries = projectDirs.map(e => {
        let name = e.name
        try { name = JSON.parse(fs.readFileSync(path.join(projRoot, e.name, 'project.json'), 'utf8')).name || e.name } catch { /* ignore */ }
        return { id: e.name, name }
      })

      const oldHead = await runGit(['rev-parse', '--short', 'HEAD'], { timeout: 10000 })
      const stamp = `${localStamp().replace(/[: ]/g, '-')}-${Date.now().toString(36)}`
      oldDir = `${dataDir}.pre-restore-git-${stamp}`
      // 同文件系统内两次 rename：先移走现数据，再把 clone 换到数据目录；失败则立即换回。
      fs.renameSync(dataDir, oldDir)
      try {
        fs.renameSync(tempDir, dataDir)
        tempDir = ''
        swapped = true
      } catch (error) {
        try { fs.renameSync(oldDir, dataDir) } catch { /* 尽力回滚 */ }
        oldDir = ''
        throw error
      }
      // 旧数据留在新数据目录的 backups/pre-restore-git/<stamp>/（backups/ 被 Git 忽略，也不进备份包）。
      let preRestorePath = ''
      try {
        const keepRoot = path.join(dataDir, 'backups', 'pre-restore-git')
        fs.mkdirSync(keepRoot, { recursive: true })
        preRestorePath = path.join(keepRoot, stamp)
        fs.renameSync(oldDir, preRestorePath)
        oldDir = ''
      } catch {
        preRestorePath = oldDir // 跨盘等情况：保留在同级目录，路径照实返回
        oldDir = ''
      }
      // 恢复后把 Git 设置接上这个仓库：继续自动备份，下次写入时提交到同一分支。
      const nextSettings = { ...cur, enabled: true, remoteUrl: parsed.url, remotePrivateVerified: !!parsed.github || cur.remotePrivateVerified, branch }
      if (parsed.github) nextSettings.githubSlug = parsed.github.slug
      nextSettings.state = { ...cur.state, lastError: null, lastAttemptAt: nowIso(), lastSyncAt: nowIso() }
      nextSettings.state.lastCommit = null
      nextSettings.state.lastCommitAt = null
      nextSettings.state.lastMessage = null
      nextSettings.state.lastPushAt = null
      nextSettings.state.lastPushOk = null
      nextSettings.state.lastSyncKind = 'restore-clone'
      nextSettings.state.lastWarning = null
      writeSettings(nextSettings)
      // 清理可能排队中的延迟自动同步，让恢复后的首次同步由用户 / 自动写入自然触发。
      if (writeTimer) { try { clearTimeout(writeTimer) } catch { /* ignore */ } writeTimer = null }
      appendLog({ kind: 'restore-clone', ok: true, branch, projects: projectDirs.length })
      return {
        ok: true,
        restoredAt: nowIso(),
        branch,
        remoteUrl: parsed.url,
        projectCount: projectDirs.length,
        projects: projectSummaries,
        previousHead: oldHead.ok ? oldHead.stdout.trim() : null,
        preRestorePath,
        settings: await status(),
      }
    } catch (error) {
      if (swapped) {
        // clone 已就位但后处理失败：尽量把旧数据换回来。
        try {
          if (oldDir && fs.existsSync(oldDir)) {
            const bad = `${dataDir}.restore-failed-${Date.now().toString(36)}`
            fs.renameSync(dataDir, bad)
            fs.renameSync(oldDir, dataDir)
            oldDir = ''
            try { fs.rmSync(bad, { recursive: true, force: true }) } catch { /* ignore */ }
          }
        } catch { /* 回滚失败时保留现场，错误照常抛出 */ }
      }
      if (tempDir) { try { fs.rmSync(tempDir, { recursive: true, force: true }) } catch { /* ignore */ } }
      appendLog({ kind: 'restore-clone', ok: false, error: truncate(error && error.message ? error.message : String(error), 300) })
      if (error instanceof HttpError) throw error
      throw new HttpError(500, `从 GitHub 恢复失败：${(error && error.message) || error}`)
    } finally {
      restoring = false
    }
  }

  function dispose() {
    if (writeTimer) { try { clearTimeout(writeTimer) } catch { /* ignore */ } writeTimer = null }
  }

  return {
    readSettings, saveSettings, createPrivateRepo, sync, syncNow, tickAuto, onStoreWrite, status, settingsPublic, health, dispose, restoreFromRemote,
    settingsFile, _normalizeGitRemote: normalizeGitRemote,
  }
}
