/**
 * 第七轮：GitHub「一键 clone 覆盖恢复」测试（用本地裸仓库当 remote，不访问真实 GitHub）。
 * 覆盖：clone → 校验 → 整目录换入 → 旧数据保存到 backups/pre-restore-git；失败时原数据不动；
 *      恢复后 Git 设置已接着仓库；恢复后还能继续 commit + push。
 */
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { createGitBackupService } from '../src/git-backup.js'
import { createGitBackupOps } from '../src/git-backup-ops.js'

let passed = 0
function check(name, cond, extra) {
  if (!cond) throw new Error('FAIL: ' + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''))
  passed++
  console.log('ok:', name)
}
const git = (args, cwd) => execFileSync('git', ['-C', cwd, ...args], {
  encoding: 'utf8', env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
}).trim()

const root = '/tmp/wd-test-git-restore'
fs.rmSync(root, { recursive: true, force: true })
fs.mkdirSync(root, { recursive: true })
process.env.WRITING_DESK_GIT_ALLOW_LOCAL = '1'

function writeData(dir, name, extra = {}) {
  fs.mkdirSync(path.join(dir, 'projects', 'p1'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'projects', 'p1', 'project.json'), JSON.stringify({ id: 'p1', name, schemaVersion: 1 }))
  fs.writeFileSync(path.join(dir, 'projects', 'p1', 'notes.json'), JSON.stringify({ notes: extra.notes || [] }))
  fs.writeFileSync(path.join(dir, 'root.txt'), name)
}

// 云端来源仓库：一个「云端版本」的数据快照
const source = path.join(root, 'source')
writeData(source, '云端版本')
git(['init', '-b', 'main'], source)
git(['add', '-A'], source)
git(['-c', 'user.name=Cloud', '-c', 'user.email=cloud@example.com', 'commit', '-m', '云端数据'], source)
const remote = path.join(root, 'remote.git')
execFileSync('git', ['init', '--bare', remote], { stdio: 'ignore' })
git(['remote', 'add', 'origin', remote], source)
git(['push', '-u', 'origin', 'main'], source)

// 本机当前数据（将被覆盖）
const dataDir = path.join(root, 'data')
writeData(dataDir, '本机改过', { notes: [{ id: 'n_local', title: '只在本地' }] })
const svc = createGitBackupService({ dataDir })

// 1) 一个不是写作台数据的仓库 → 400，本机数据不动
const badSrc = path.join(root, 'badsrc')
fs.mkdirSync(badSrc, { recursive: true })
fs.writeFileSync(path.join(badSrc, 'README.md'), 'not writing desk')
git(['init', '-b', 'main'], badSrc)
git(['add', '-A'], badSrc)
git(['-c', 'user.name=Bad', '-c', 'user.email=bad@example.com', 'commit', '-m', 'bad'], badSrc)
const badRemote = path.join(root, 'bad.git')
execFileSync('git', ['init', '--bare', badRemote], { stdio: 'ignore' })
git(['remote', 'add', 'origin', badRemote], badSrc)
git(['push', '-u', 'origin', 'main'], badSrc)
let badErr = ''
try { await svc.restoreFromRemote({ remoteUrl: badRemote, branch: 'main' }) } catch (e) { badErr = e.message || String(e) }
check('非写作台数据的仓库被拒绝（400）且本机数据未被覆盖', /不像是写作台数据|没有可恢复的项目/.test(badErr) && JSON.parse(fs.readFileSync(path.join(dataDir, 'projects/p1/project.json'), 'utf8')).name === '本机改过', badErr)
let branchErr = ''
try { await svc.restoreFromRemote({ remoteUrl: remote, branch: 'a..b' }) } catch (e) { branchErr = e.message || String(e) }
check('无效分支名被拒绝', /分支名无效/.test(branchErr), branchErr)

// 2) 正常恢复（先写入一份带旧自动重试计划的设置，恢复后应清掉）
const preSettings = svc.readSettings()
preSettings.state = { ...preSettings.state, lastError: '旧推送失败', lastPushOk: false, nextRetryAt: new Date(Date.now() + 60000).toISOString(), retryCount: 3 }
fs.mkdirSync(path.dirname(svc.settingsFile), { recursive: true })
fs.writeFileSync(svc.settingsFile, JSON.stringify(preSettings))
const r = await svc.restoreFromRemote({ remoteUrl: remote, branch: 'main' })
check('返回恢复结果：1 个项目、云端版本', r.ok && r.projectCount === 1 && r.projects[0].name === '云端版本', r && r.projects)
check('数据目录已换成云端快照', JSON.parse(fs.readFileSync(path.join(dataDir, 'projects/p1/project.json'), 'utf8')).name === '云端版本')
check('旧数据整目录保存在 backups/pre-restore-git/<时间戳>/', r.preRestorePath && fs.existsSync(r.preRestorePath) && JSON.parse(fs.readFileSync(path.join(r.preRestorePath, 'projects/p1/project.json'), 'utf8')).name === '本机改过', r.preRestorePath)
check('旧数据留在新数据目录的 backups/pre-restore-git 下', String(r.preRestorePath).startsWith(path.join(dataDir, 'backups', 'pre-restore-git')))
check('旧数据里的 .history / 等本地内容也一起搬走（整目录）', fs.existsSync(path.join(r.preRestorePath, 'root.txt')))
check('恢复后 .git 存在，Git 设置接着这个仓库并启用', fs.existsSync(path.join(dataDir, '.git')) && svc.readSettings().enabled === true && svc.readSettings().remoteUrl === remote && svc.readSettings().branch === 'main')
check('恢复后清掉旧的自动重试计划', svc.readSettings().state.nextRetryAt === null && svc.readSettings().state.retryCount === 0 && r.settings && r.settings.state && r.settings.state.nextRetryAt === null, svc.readSettings().state)
const st = await svc.status()
check('恢复后 status.configured 为 true', st.configured === true && st.repoInitialized === true, { configured: st.configured, repo: st.repoInitialized, branch: st.currentBranch })

// 3) 恢复后继续 commit + push
fs.writeFileSync(path.join(dataDir, 'root.txt'), '恢复后继续写')
const s2 = await svc.sync({ kind: 'manual', message: '恢复后继续同步' })
check('恢复后还能继续 commit + push', s2.ok && s2.committed && s2.pushed, s2 && { ok: s2.ok, committed: s2.committed, pushed: s2.pushed, err: s2.pushError })
const remoteLog = git(['log', '--oneline', '-1'], remote)
check('远程已收到恢复后的新提交', remoteLog.includes('恢复后继续同步'), remoteLog)

// 3b) 恢复与在途同步互斥：慢 push 期间发起恢复，恢复必须等同步完成后才 clone，且不会被旧的同步设置覆盖
{
  const marker = '/tmp/wd-git-restore-slow-push.marker'
  fs.rmSync(marker, { force: true })
  const hook = path.join(dataDir, '.git', 'hooks', 'pre-push')
  fs.writeFileSync(hook, `#!/bin/sh\ntouch ${marker}\nsleep 0.6\nexit 0\n`, { mode: 0o755 })
  fs.writeFileSync(path.join(dataDir, 'slow-dirty.txt'), '慢推送期间的新文件')
  const syncP = svc.sync({ kind: 'manual', message: '慢推送' })
  const waitStart = Date.now()
  while (!fs.existsSync(marker)) {
    if (Date.now() - waitStart > 3000) throw new Error('pre-push hook 未触发，无法验证恢复与同步互斥')
    await new Promise(r => setTimeout(r, 10))
  }
  const restoreP = svc.restoreFromRemote({ remoteUrl: remote, branch: 'main' })
  const [syncRes, restoreRes] = await Promise.all([syncP, restoreP])
  fs.rmSync(hook, { force: true })
  const remoteHead = git(['rev-parse', '--short', 'HEAD'], remote)
  const after = svc.readSettings()
  check('BE-7 慢 push 未结束时发起的恢复排队等待同步完成',
    syncRes.ok && syncRes.pushed && restoreRes.ok && restoreRes.previousHead === remoteHead,
    { syncPushed: syncRes.pushed, previousHead: restoreRes.previousHead, remoteHead })
  check('BE-7 恢复后的设置不被先前同步的旧快照覆盖（仍为 restore-clone）',
    after.state && after.state.lastSyncKind === 'restore-clone' && JSON.parse(fs.readFileSync(path.join(dataDir, 'projects/p1/project.json'), 'utf8')).name === '云端版本',
    after && after.state)
}

// 4) 数据目录已换入、但写 Git 设置失败：必须完整回滚原数据，不能报失败却留下云端数据
{
  const failData = path.join(root, 'fail-data')
  writeData(failData, '本机待回滚', { notes: [{ id: 'n_keep', title: '回滚后仍应存在' }] })
  const failOps = createGitBackupOps({
    dataDir: failData,
    readSettings: () => ({ enabled: false, remoteUrl: '', githubSlug: '', remotePrivateVerified: false, branch: 'main', autoPush: true, includeFiles: true, state: {} }),
    writeSettings: () => { throw new Error('模拟设置文件写入失败') },
    saveSettings: async s => s,
    settingsPublic: async s => s,
    appendLog: () => {},
    status: async () => ({}),
    ghInfo: async () => ({ available: false, authenticated: false, login: null }),
    runGh: async () => ({ ok: false, stdout: '', stderr: '' }),
    verifyGithubPrivate: async () => ({}),
    runGit: async () => ({ ok: false, stdout: '', stderr: '' }),
    sync: async () => ({}),
    getRestoring: () => false,
    setRestoring: () => {},
    clearWriteTimer: () => {},
  })
  let failErr = ''
  try { await failOps.restoreFromRemote({ remoteUrl: remote, branch: 'main' }) } catch (e) { failErr = e.message || String(e) }
  const restoredName = JSON.parse(fs.readFileSync(path.join(failData, 'projects/p1/project.json'), 'utf8')).name
  const restoredNotes = JSON.parse(fs.readFileSync(path.join(failData, 'projects/p1/notes.json'), 'utf8')).notes
  check('写 Git 设置失败时整目录回滚原数据，不留下云端版本', /从 GitHub 恢复失败|设置文件写入失败/.test(failErr) && restoredName === '本机待回滚' && restoredNotes[0]?.id === 'n_keep' && fs.existsSync(path.join(failData, 'root.txt')) && fs.readFileSync(path.join(failData, 'root.txt'), 'utf8') === '本机待回滚', { failErr, restoredName, restoredNotes })
  const leftovers = fs.readdirSync(root).filter(n => n.startsWith('fail-data.restore-failed-') || n.startsWith('.wd-restore-clone-'))
  check('回滚后不遗留 restore-failed / 临时 clone 目录', leftovers.length === 0, leftovers)
}

console.log(`\ngit-restore ok（${passed} 项）`)
