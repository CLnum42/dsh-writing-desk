import fs from 'node:fs'
import path from 'node:path'
import { HttpError } from './http.js'
import { createGitBackupOps } from './git-backup-ops.js'
import { createGitRetryController } from './git-backup-retry.js'
import { createGitBackupState } from './git-backup-state.js'
import {
  MAX_SINGLE_FILE, AUTO_DEBOUNCE_MS, AUTO_MIN_INTERVAL_MS, GIT_TIMEOUT_MS, GH_TIMEOUT_MS,
  GITIGNORE_START, GITIGNORE_END, nowIso, localStamp, gitBin, ghBin, allowLocalRemote, actualRemoteUrl,
  writeFileIfChanged, truncate, execCmd, normalizeGitRemote, validateBranch, mapGitError,
} from './git-backup-common.js'

export function createGitBackupService(store) {
  const dataDir = store.dataDir
  const settingsFile = path.join(dataDir, 'state', 'git-settings.json')
  const legacySettingsFile = `${dataDir}.git-settings.json`
  const logFile = path.join(dataDir, 'backups', 'git-log.json')
  const gitDir = path.join(dataDir, '.git')

  let ghCache = null
  let writeTimer = null
  let syncQueue = Promise.resolve()
  let restoring = false

  const gitState = createGitBackupState({ settingsFile, legacyFile: legacySettingsFile, logFile })
  const { readSettings, writeSettings, readLog, appendLog } = gitState
  const retryCtl = createGitRetryController({
    readSettings,
    appendLog: entry => appendLog(entry),
    runRetry: attempt => sync({ kind: 'retry', message: `失败重试（第 ${attempt} 次）：${localStamp()}` }),
  })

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
      'state/',
      '.migrating',
      '.restore-tmp-*',
      'projects/.conflicts/',
      'projects/*.replacing-*',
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
      await runGit(['symbolic-ref', 'HEAD', `refs/heads/${settings.branch}`])
    }
    if (settings.remoteUrl) {
      const remote = actualRemoteUrl(settings)
      const cur = await runGit(['remote', 'get-url', 'origin'])
      const changed = !cur.ok || cur.stdout.trim() !== remote
      if (cur.ok && changed) await runGit(['remote', 'set-url', 'origin', remote])
      else if (!cur.ok) await runGit(['remote', 'add', 'origin', remote])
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
      let retryScheduled = false
      if (!pushError) {
        retryCtl.clear()
        state.nextRetryAt = null
        state.retryCount = 0
      } else if (opts.push !== false && !(aheadInfo.behind > 0) && !/不会强制覆盖/.test(pushError || '')) {
        const r = retryCtl.arm(state, settings)
        retryScheduled = !!r.scheduled
      } else {
        retryCtl.clear()
        state.nextRetryAt = null
        state.retryCount = 0
      }
      const latest = readSettings()
      writeSettings({ ...latest, state })
      return {
        ok: !pushError, committed, pushed, commit: commit || state.lastCommit || null,
        message, pushError, warning: state.lastWarning, largeSkipped, aheadBefore: ahead,
        retryScheduled, nextRetryAt: retryScheduled ? state.nextRetryAt : null,
        state,
      }
    } catch (error) {
      const msg = error && error.message ? error.message : String(error)
      state.lastError = msg
      state.lastSyncAt = nowIso()
      state.lastLargeSkipped = largeSkipped
      let retryScheduled = false
      if (opts.push !== false && !/认证失败|不会强制覆盖|尚未配置/.test(msg)) {
        const r = retryCtl.arm(state, settings)
        retryScheduled = !!r.scheduled
      } else {
        retryCtl.clear()
        state.nextRetryAt = null
        state.retryCount = 0
      }
      try { const latest = readSettings(); writeSettings({ ...latest, state }) } catch { /* ignore */ }
      appendLog({ kind: 'error', kindDetail: opts.kind || 'auto', error: msg })
      return { ok: false, committed: false, pushed: false, commit: null, message, pushError: msg, error: msg, largeSkipped, retryScheduled, nextRetryAt: retryScheduled ? state.nextRetryAt : null, state }
    }
  }

  /** 所有 Git 工作（同步 / 远程恢复换目录）共用一条队列，避免旧同步与换目录交错。 */
  function enqueueSync(fn) {
    const next = syncQueue.then(fn, fn)
    syncQueue = next.catch(() => null)
    return next
  }
  /** 迁移 / 切换数据目录前等待在途同步结束。 */
  function waitIdle() { return enqueueSync(() => null) }

  /** 提交并推送（队列串行，避免并发 git 锁）；opts: {kind, message, push}；永不 force push */
  function sync(opts = {}) {
    let cfg = null
    try { cfg = readSettings() } catch { cfg = null }
    if (!cfg || !cfg.enabled || !cfg.remoteUrl) {
      return Promise.resolve({ ok: true, skipped: true, skippedReason: 'not-configured', committed: false, pushed: false, commit: null })
    }
    return enqueueSync(() => doSync(opts))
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
    writeSettings(next, { clearCorrupt: true })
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
    if (gitState.corruptWarning) {
      const corruptWarning = gitState.corruptWarning
      messages.push(corruptWarning.backupPath
        ? `Git 设置文件损坏（${corruptWarning.fileName}），原文件已隔离为 ${path.basename(corruptWarning.backupPath)}，当前按默认设置运行；重新保存 Git 设置后清除此提醒`
        : `Git 设置文件无法读取（${corruptWarning.fileName}），当前按默认设置运行；请检查文件权限`)
    }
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
  function dispose() {
    if (writeTimer) { try { clearTimeout(writeTimer) } catch { /* ignore */ } writeTimer = null }
    retryCtl.clear()
  }

  const { createPrivateRepo, restoreFromRemote } = createGitBackupOps({
    dataDir, readSettings, writeSettings, saveSettings, settingsPublic, appendLog, status,
    ghInfo, runGh, verifyGithubPrivate, runGit, sync,
    enqueueSync,
    withExclusive: fn => (typeof store.withExclusive === 'function' ? store.withExclusive(fn) : Promise.resolve(fn())),
    getRestoring: () => restoring, setRestoring: v => { restoring = v },
    clearWriteTimer: () => { if (writeTimer) { try { clearTimeout(writeTimer) } catch { /* ignore */ } writeTimer = null } },
    clearRetry: () => retryCtl.clear(),
  })

  return {
    readSettings, saveSettings, createPrivateRepo, sync, syncNow, tickAuto, onStoreWrite, status, settingsPublic, health, dispose, restoreFromRemote, waitIdle,
    settingsFile, _normalizeGitRemote: normalizeGitRemote,
  }
}

