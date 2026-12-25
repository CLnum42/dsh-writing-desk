// json-file 共用模块测试：原子写（fsync + rename + 失败清理）与损坏文件隔离读取
import fs from 'node:fs'
import path from 'node:path'
import { writeJsonAtomic, readJsonQuarantined } from '../src/json-file.js'
import { writeJsonText } from '../src/store-files.js'

const dir = `/tmp/wd-json-file-test-${process.pid}`
fs.rmSync(dir, { recursive: true, force: true })
fs.mkdirSync(dir, { recursive: true })
let pass = 0
function ok(cond, msg) {
  if (!cond) throw new Error('FAIL: ' + msg)
  pass++
}

try {
  // 1) 缺文件 → 返回 fallback，不算损坏
  const missing = readJsonQuarantined(path.join(dir, 'missing.json'), { a: 1 })
  ok(missing.value && missing.value.a === 1, 'missing file returns fallback')
  ok(missing.corrupt === null, 'missing file is not corrupt')
  ok(fs.readdirSync(dir).length === 0, 'missing read creates nothing')

  // 2) 原子写：自动建父目录、内容可读、无临时文件残留、覆盖旧值
  const nested = path.join(dir, 'sub', 'data.json')
  writeJsonAtomic(nested, { hello: '世界', n: 2 })
  ok(JSON.parse(fs.readFileSync(nested, 'utf8')).hello === '世界', 'atomic write writes JSON')
  ok(fs.readdirSync(path.dirname(nested)).join() === 'data.json', 'no tmp files left after write')
  writeJsonAtomic(nested, { n: 3 })
  ok(JSON.parse(fs.readFileSync(nested, 'utf8')).n === 3, 'atomic write overwrites previous value')

  // 3) 正常读取
  const good = readJsonQuarantined(nested, {})
  ok(good.value.n === 3 && good.corrupt === null, 'valid JSON returns parsed value')

  // 4) 无法序列化的值：抛错且不留下临时文件，原文件不变
  let threw = false
  try { writeJsonAtomic(path.join(dir, 'sub', 'data.json'), { bad: 1n }) } catch { threw = true }
  ok(threw, 'non-serializable value throws')
  ok(fs.readdirSync(path.dirname(nested)).join() === 'data.json', 'failed write leaves no tmp file')
  ok(JSON.parse(fs.readFileSync(nested, 'utf8')).n === 3, 'failed write keeps original file intact')

  // 5) 损坏 JSON：隔离为 *.corrupt-*，原路径移除，返回 fallback，隔离件保留原内容
  const bad = path.join(dir, 'broken.json')
  fs.writeFileSync(bad, '{ not json')
  const r1 = readJsonQuarantined(bad, { fallback: true })
  ok(r1.value.fallback === true, 'corrupt file returns fallback value')
  ok(!fs.existsSync(bad), 'corrupt file moved away from original path')
  ok(r1.corrupt && r1.corrupt.fileName === 'broken.json', 'corrupt info carries file name')
  ok(typeof r1.corrupt.backupPath === 'string', 'corrupt info carries quarantine path')
  ok(path.basename(r1.corrupt.backupPath).startsWith('broken.json.corrupt-'), 'quarantine name uses .corrupt- suffix')
  ok(fs.readFileSync(r1.corrupt.backupPath, 'utf8') === '{ not json', 'quarantine preserves original bytes')
  ok(typeof r1.corrupt.message === 'string' && r1.corrupt.message.length > 0, 'corrupt info carries parse error message')

  // 6) 再次读取（文件已隔离）→ 返回 fallback 且不再报损坏
  const r2 = readJsonQuarantined(bad, { again: true })
  ok(r2.value.again === true && r2.corrupt === null, 'second read after quarantine is clean fallback')

  // 7) 路径是目录（读取失败而非解析失败）：返回 fallback 并报告，但不搬动目录
  const dirPath = path.join(dir, 'as-dir')
  fs.mkdirSync(dirPath)
  const r3 = readJsonQuarantined(dirPath, null)
  ok(r3.value === null, 'unreadable path returns fallback')
  ok(r3.corrupt && r3.corrupt.fileName === 'as-dir' && r3.corrupt.backupPath === null, 'unreadable path reported without quarantine move')
  ok(fs.existsSync(dirPath), 'directory is not moved when reading fails')

  // 8) store-files 的文本原子写 writeJsonText：正常写无残留；rename 失败时清掉临时文件并抛错
  const wtDir = path.join(dir, 'wt')
  fs.mkdirSync(wtDir)
  const wtFile = path.join(wtDir, 'blob.txt')
  writeJsonText(wtFile, '第一版')
  ok(fs.readFileSync(wtFile, 'utf8') === '第一版', 'writeJsonText writes text')
  ok(fs.readdirSync(wtDir).join() === 'blob.txt', 'writeJsonText leaves no tmp after success')
  const wtBlocked = path.join(wtDir, 'occupied')
  fs.mkdirSync(wtBlocked)
  let wtThrew = false
  try { writeJsonText(wtBlocked, '不能覆盖目录') } catch { wtThrew = true }
  ok(wtThrew, 'writeJsonText throws when rename fails')
  ok(fs.readdirSync(wtDir).sort().join() === 'blob.txt,occupied', 'writeJsonText failed write leaves no tmp file')

  console.log(`json-file ok (${pass} checks)`)
} finally {
  fs.rmSync(dir, { recursive: true, force: true })
}