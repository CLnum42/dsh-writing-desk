import fs from 'node:fs'
import path from 'node:path'
import { randomBytes } from 'node:crypto'

/**
 * 数据目录旁侧的设置 / 状态 / 日志 JSON 共用读写：
 *  - 写：临时文件 + fsync + rename，避免崩溃时留下半截文件；
 *  - 读：文件不存在返回 fallback；读取或解析失败时把原文件隔离为 <file>.corrupt-<stamp>，
 *    返回 { value: fallback, corrupt }，由调用方决定如何告警（不静默把损坏文件当空覆盖掉）。
 */

export function writeJsonAtomic(file, value) {
  const text = JSON.stringify(value, null, 2)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}-${randomBytes(2).toString('hex')}`
  try {
    const fd = fs.openSync(tmp, 'w')
    try {
      fs.writeFileSync(fd, text)
      fs.fsyncSync(fd)
    } finally { fs.closeSync(fd) }
    fs.renameSync(tmp, file)
  } catch (error) {
    try { fs.unlinkSync(tmp) } catch { /* ignore */ }
    throw error
  }
}

function quarantineCorrupt(file, error) {
  const stamp = `${Date.now()}-${randomBytes(2).toString('hex')}`
  const backupPath = `${file}.corrupt-${stamp}`
  let renamed = true
  try { fs.renameSync(file, backupPath) } catch { renamed = false }
  return {
    file,
    fileName: path.basename(file),
    backupPath: renamed ? backupPath : null,
    message: error && error.message ? error.message : String(error),
  }
}

export function readJsonQuarantined(file, fallback) {
  let raw
  try {
    raw = fs.readFileSync(file, 'utf8')
  } catch (error) {
    if (error && error.code === 'ENOENT') return { value: fallback, corrupt: null }
    return {
      value: fallback,
      corrupt: { file, fileName: path.basename(file), backupPath: null, message: error && error.message ? error.message : String(error) },
    }
  }
  try {
    return { value: JSON.parse(raw), corrupt: null }
  } catch (error) {
    return { value: fallback, corrupt: quarantineCorrupt(file, error) }
  }
}