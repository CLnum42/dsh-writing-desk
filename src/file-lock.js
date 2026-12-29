/**
 * 跨进程文件锁：用 O_EXCL 创建锁文件，写入 pid / 时间 / 随机 token。
 * 冲突时短轮询；只有持有进程已退出、或锁文件损坏且久未更新的锁会被清理（活进程持锁即使超过 staleMs 也不抢，
 * 由持有方心跳续期证明存活）；释放时只删 token 匹配的锁。
 * 用途：同一数据目录可能被多个插件实例共享（宿主重载、多窗口），进程内队列不够，
 * 需要一把落在数据目录之外的写锁，避免整份 JSON 的读-改-写互相覆盖。
 */
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { randomBytes } from 'node:crypto'

const DEFAULT_TIMEOUT_MS = 30000
const DEFAULT_STALE_MS = 60000
const DEFAULT_POLL_MS = 15

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

function lockBusyError() {
  const err = new Error('数据目录正被其他写入占用，请稍后重试')
  err.code = 'WRITE_BUSY'
  err.status = 503
  return err
}

function readLockInfo(lockPath) {
  try {
    const raw = fs.readFileSync(lockPath, 'utf8')
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch {
    return null
  }
}

function pidAlive(pid) {
  if (!Number.isFinite(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    return !!(err && err.code === 'EPERM')
  }
}

/**
 * 只有「持锁进程确实不在了」或「锁文件损坏且久未更新」才清理。
 * 活进程持锁时不看锁龄：长操作（备份恢复 / 迁移 / Git 换目录）持有时间可以任意久，
 * 靠持有方心跳续期证明存活；抢走活锁会让两个实例同时写同一份 JSON，正是本锁要防的情况。
 */
function cleanupStaleLock(lockPath) {
  let stat
  try { stat = fs.statSync(lockPath) } catch (err) { if (err && err.code === 'ENOENT') return true; return false }
  const info = readLockInfo(lockPath)
  const pid = info && Number.isFinite(Number(info.pid)) ? Number(info.pid) : 0
  const age = Date.now() - stat.mtimeMs
  if (pid > 0) {
    if (pidAlive(pid)) return false
  } else if (age <= 2000) {
    return false
  }
  // 清理前再确认一次：如果锁刚被新持有者换掉（token 变了）或新持有者还活着，不要误删。
  try {
    const again = readLockInfo(lockPath)
    const againPid = again && Number.isFinite(Number(again.pid)) ? Number(again.pid) : 0
    if (again && info && again.token !== info.token) return false
    if (againPid > 0 && pidAlive(againPid)) return false
    fs.unlinkSync(lockPath)
    return true
  } catch (err) {
    return !!(err && err.code === 'ENOENT')
  }
}

/** 在 lockPath 指定的锁内执行 fn；锁文件放在数据目录之外，数据目录被恢复/换位时锁路径不变。 */
export async function withFileLock(lockPath, fn, opts = {}) {
  const timeoutMs = Number.isFinite(Number(opts.timeoutMs)) && Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : DEFAULT_TIMEOUT_MS
  const staleMs = Number.isFinite(Number(opts.staleMs)) && Number(opts.staleMs) > 0 ? Math.max(1000, Number(opts.staleMs)) : DEFAULT_STALE_MS
  const pollMs = Number.isFinite(Number(opts.pollMs)) && Number(opts.pollMs) > 0 ? Number(opts.pollMs) : DEFAULT_POLL_MS
  const token = `${process.pid}-${Date.now().toString(36)}-${randomBytes(6).toString('hex')}`
  await fsp.mkdir(path.dirname(lockPath), { recursive: true })
  const started = Date.now()
  let fd = null
  while (fd === null) {
    try {
      fd = await fsp.open(lockPath, 'wx')
    } catch (err) {
      if (!err || err.code !== 'EEXIST') throw err
      if (cleanupStaleLock(lockPath)) continue
      if (Date.now() - started > timeoutMs) throw lockBusyError()
      await sleep(pollMs)
    }
  }
  try {
    await fd.writeFile(JSON.stringify({ pid: process.pid, at: Date.now(), token }))
    await fd.sync().catch(() => {})
    await fd.close()
    fd = null
  } catch (err) {
    try { if (fd) await fd.close() } catch { /* ignore */ }
    try { fs.unlinkSync(lockPath) } catch { /* ignore */ }
    throw err
  }
  // 心跳续期：持锁期间定期刷新锁文件 mtime，长操作（迁移 / 备份恢复）超过 staleMs 也不会被误判为遗留锁。
  let heartbeat = null
  try {
    const beatMs = Math.max(1000, Math.floor(staleMs / 3))
    heartbeat = setInterval(() => {
      try { const now = new Date(); fs.utimesSync(lockPath, now, now) } catch { /* 锁已被释放或换手：心跳自动失效 */ }
    }, beatMs)
    if (heartbeat.unref) heartbeat.unref()
  } catch { heartbeat = null }
  try {
    return await fn()
  } finally {
    if (heartbeat) { try { clearInterval(heartbeat) } catch { /* ignore */ } }
    try {
      const info = readLockInfo(lockPath)
      if (!info || info.token === token) fs.unlinkSync(lockPath)
    } catch { /* ignore */ }
  }
}