import fs from 'node:fs'
import path from 'node:path'
import { HttpError } from './http.js'
import { config } from './config.js'
import {
  DEFAULT_BRANCH, GIT_TIMEOUT_MS, execCmd, gitBin, localStamp, mapGitError, normalizeGitRemote, nowIso, truncate, validateBranch,
} from './git-backup-common.js'

/** Git 备份的仓库创建与远程覆盖恢复（需与服务工作区状态协作，故由 env 注入读写钩子）。 */
export function createGitBackupOps(env) {
  const {
    dataDir, readSettings, writeSettings, saveSettings, settingsPublic, appendLog, status,
    ghInfo, runGh, verifyGithubPrivate, runGit, sync, getRestoring, setRestoring, clearWriteTimer, clearRetry,
    enqueueSync = fn => fn(),
    withExclusive = fn => Promise.resolve(fn()),
  } = env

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
    const localRoot = config.gitLocalRemoteDir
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

  async function restoreFromRemote(input = {}) {
    if (getRestoring()) throw new HttpError(409, '已有一次从 GitHub 恢复正在进行，请稍候再试')
    setRestoring(true)
    try {
      const cur = readSettings()
      const rawRemote = (typeof input.remoteUrl === 'string' && input.remoteUrl.trim()) || cur.remoteUrl
      if (!rawRemote) throw new HttpError(400, '请先填写要恢复的 GitHub 私有仓库地址（或 owner/repo）')
      const parsed = normalizeGitRemote(rawRemote)
      if (!parsed.url) throw new HttpError(400, '仓库地址无效')
      if (parsed.github) await verifyGithubPrivate(parsed.github.slug)
      const branch = validateBranch(input.branch || cur.branch || DEFAULT_BRANCH)
      // 恢复与同步共用同一条 Git 队列：先等在途同步结束，再换目录，避免旧 push 与换目录交错。
      return await enqueueSync(async () => {
        let tempDir = ''
        try {
          // 克隆临时目录必须与数据目录同盘同级（随后要原子改名成数据目录），点开头避免干扰用户目录
          try {
            for (const old of fs.readdirSync(path.dirname(dataDir))) {
              if (!old.startsWith('.wd-restore-clone-')) continue
              const full = path.join(path.dirname(dataDir), old)
              try { if (Date.now() - fs.statSync(full).mtimeMs > 3600000) fs.rmSync(full, { recursive: true, force: true }) } catch { /* ignore */ }
            }
          } catch { /* ignore */ }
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
          const projectDirs = fs.readdirSync(projRoot, { withFileTypes: true }).filter(e =>
            e.isDirectory() && !e.name.startsWith('.') && !/\.replacing-|\.restore-tmp-/.test(e.name) && fs.existsSync(path.join(projRoot, e.name, 'project.json')))
          if (!projectDirs.length) throw new HttpError(400, '这个仓库的 projects/ 里没有可恢复的项目（缺少 project.json），已中止恢复')
          // 目录换位之前先读出项目名（换位后 tempDir 路径就失效了）；项目身份认 project.json 里的 id，不认文件夹名。
          const projectSummaries = projectDirs.map(e => {
            let name = e.name
            let id = e.name
            try {
              const pj = JSON.parse(fs.readFileSync(path.join(projRoot, e.name, 'project.json'), 'utf8'))
              if (pj && typeof pj.name === 'string' && pj.name) name = pj.name
              if (pj && typeof pj.id === 'string' && pj.id) id = pj.id
            } catch { /* ignore */ }
            return { id, name }
          })

          const oldHead = await runGit(['rev-parse', '--short', 'HEAD'], { timeout: 10000 })
          const stamp = `${localStamp().replace(/[: ]/g, '-')}-${Date.now().toString(36)}`
          // 与项目写入 / 备份恢复互斥：换目录和写设置期间，其它实例不能在旧目录里继续落盘。
          const swappedResult = await withExclusive(() => {
            const latest = readSettings()
            let oldDir = `${dataDir}.pre-restore-git-${stamp}`
            fs.renameSync(dataDir, oldDir)
            try {
              fs.renameSync(tempDir, dataDir)
              tempDir = ''
            } catch (error) {
              try { fs.renameSync(oldDir, dataDir) } catch { /* 尽力回滚 */ }
              oldDir = ''
              throw error
            }
            // 先接上 Git 设置：写入失败时把新数据换出并完整恢复旧数据。
            // 设置写入成功即视为恢复已提交；旧数据归档、日志与状态读取失败不再回滚已恢复的数据。
            const nextSettings = { ...latest, enabled: true, remoteUrl: parsed.url, remotePrivateVerified: !!parsed.github || latest.remotePrivateVerified, branch }
            if (parsed.github) nextSettings.githubSlug = parsed.github.slug
            nextSettings.state = { ...latest.state, lastError: null, lastAttemptAt: nowIso(), lastSyncAt: nowIso() }
            nextSettings.state.lastCommit = null
            nextSettings.state.lastCommitAt = null
            nextSettings.state.lastMessage = null
            nextSettings.state.lastPushAt = null
            nextSettings.state.lastPushOk = null
            nextSettings.state.lastSyncKind = 'restore-clone'
            nextSettings.state.lastWarning = null
            nextSettings.state.nextRetryAt = null
            nextSettings.state.retryCount = 0
            try {
              writeSettings(nextSettings)
            } catch (error) {
              try {
                const bad = `${dataDir}.restore-failed-${Date.now().toString(36)}`
                fs.renameSync(dataDir, bad)
                fs.renameSync(oldDir, dataDir)
                try { fs.rmSync(bad, { recursive: true, force: true }) } catch { /* ignore */ }
              } catch { /* 回滚失败时保留现场，错误照常抛出 */ }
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
            // 清理可能排队中的延迟自动同步与旧重试计划，让恢复后的首次同步由用户 / 自动写入自然触发。
            clearWriteTimer()
            if (typeof clearRetry === 'function') clearRetry()
            return { preRestorePath, previousHead: oldHead.ok ? oldHead.stdout.trim() : null }
          })
          appendLog({ kind: 'restore-clone', ok: true, branch, projects: projectDirs.length })
          return {
            ok: true,
            restoredAt: nowIso(),
            branch,
            remoteUrl: parsed.url,
            projectCount: projectDirs.length,
            projects: projectSummaries,
            previousHead: swappedResult.previousHead,
            preRestorePath: swappedResult.preRestorePath,
            settings: await status().catch(() => null),
          }
        } catch (error) {
          if (tempDir) { try { fs.rmSync(tempDir, { recursive: true, force: true }) } catch { /* ignore */ } }
          try { appendLog({ kind: 'restore-clone', ok: false, error: truncate(error && error.message ? error.message : String(error), 300) }) } catch { /* ignore */ }
          if (error instanceof HttpError) throw error
          throw new HttpError(500, `从 GitHub 恢复失败：${(error && error.message) || error}`)
        }
      })
    } finally {
      setRestoring(false)
    }
  }

  return { createPrivateRepo, restoreFromRemote }
}
