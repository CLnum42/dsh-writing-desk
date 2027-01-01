/**
 * 备份包编解码与恢复边界测试（不启动 HTTP 服务，直接用临时数据目录）：
 *  - safeEntryName 拒绝绝对路径 / 盘符 / `..` 条目；
 *  - parseZip 对 CRC 篡改、截断、非 store 压缩方式报错；
 *  - verifyPackage / restorePackage 对 zip-slip 条目、缺 manifest / files / 缺字段、截断 ZIP 返回校验失败并中止恢复，不向盘上写出任何文件。
 */
import fs from 'node:fs'
import path from 'node:path'
import { buildZip, parseZip, safeEntryName, sha256, encryptZipBuffer, decryptEnvelopeBuffer, isEncryptedBackupBuffer, collectProjectFiles, BACKUP_FILES_MAX_BYTES } from '../src/backup-codec.js'
import { createStore } from '../src/store.js'
import { createBackupService } from '../src/backup.js'
import { HttpError } from '../src/http.js'

let passed = 0
function check(name, cond, extra) {
  if (!cond) throw new Error('FAIL: ' + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''))
  passed++
  console.log('ok:', name)
}
function checkThrows(name, fn, pattern) {
  let error = null
  try { fn() } catch (e) { error = e }
  check(name, !!error && (!pattern || pattern.test(String(error.message || error))), error && String(error.message || error))
  return error
}
async function checkRejects(name, fn, pattern) {
  let error = null
  try { await fn() } catch (e) { error = e }
  check(name, !!error && (!pattern || pattern.test(String(error.message || error))), error && String(error.message || error))
  return error
}

const root = '/tmp/wd-backup-codec-test'
const dataDir = path.join(root, 'data')
fs.rmSync(root, { recursive: true, force: true })
fs.rmSync(`${dataDir}.backup-settings.json`, { force: true })
fs.mkdirSync(dataDir, { recursive: true })
const store = createStore(dataDir)
const backup = createBackupService(store)

const manifestFor = (files, extra = {}) => ({
  format: 'wd-backup', version: 1, backupId: 'bk_codec_test', kind: 'export',
  projectId: 'p_codec', projectName: '编解码边界测试', createdAt: '2026-01-01T00:00:00.000Z',
  includeFiles: true, fileCount: files.length, files, ...extra,
})
const backupDir = path.join(dataDir, 'backups')
const pkgFile = (name, zipBuf) => { const f = path.join(backupDir, name); fs.writeFileSync(f, zipBuf); return f }

// 1) safeEntryName：拒绝越界路径，接受正常相对路径
{
  for (const bad of ['/etc/passwd', 'C:/Windows/win.ini', '../evil.txt', 'files/../../evil.txt', 'a\\..\\b']) {
    checkThrows(`safeEntryName 拒绝不安全的条目路径：${bad}`, () => safeEntryName(bad), /不安全的备份条目路径/)
  }
  check('safeEntryName 接受常规相对路径', safeEntryName('files/pic.png') === 'files/pic.png' && safeEntryName('chapters/c1.json') === 'chapters/c1.json')
}

// 2) parseZip：CRC 篡改 / 截断 / 非 store 压缩方式
{
  const zip = buildZip([{ name: 'a.txt', data: Buffer.from('hello-backup') }])
  check('buildZip + parseZip 正常往返', parseZip(zip)[0].name === 'a.txt' && parseZip(zip)[0].data.toString() === 'hello-backup')
  const idx = zip.indexOf(Buffer.from('hello-backup'))
  const badCrc = Buffer.from(zip); badCrc[idx] ^= 0xff
  checkThrows('parseZip 检出 CRC 篡改', () => parseZip(badCrc), /ZIP CRC 校验失败/)
  checkThrows('parseZip 对截断 ZIP 报错', () => parseZip(zip.subarray(0, zip.length - 10)), /不是有效的 ZIP|ZIP 中央目录损坏/)
  // 把中央目录里的压缩方式从 0 改成 8（deflate）：备份包只支持 store 模式
  const methodMut = Buffer.from(zip)
  const cd = methodMut.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]))
  methodMut.writeUInt16LE(8, cd + 10)
  checkThrows('parseZip 拒绝非 store 压缩方式', () => parseZip(methodMut), /不支持的 ZIP 压缩方式/)
}

// 2.5) 加密信封嗅探：大包（> 64KB）改名后仍应被识别为加密包；普通 ZIP 不误判
{
  const bigZip = buildZip([{ name: 'blob.bin', data: Buffer.alloc(100 * 1024, 7) }])
  const enc = encryptZipBuffer(bigZip, 'pass1234', { kind: 'manual', projectId: 'p_codec' })
  check('isEncryptedBackupBuffer 识别 > 64KB 的加密包', enc.length > 64 * 1024 && isEncryptedBackupBuffer(enc) === true, enc.length)
  check('isEncryptedBackupBuffer 不把普通 ZIP 误判为加密包', isEncryptedBackupBuffer(bigZip) === false)
  const dec = decryptEnvelopeBuffer(enc, 'pass1234')
  check('大包加密往返一致', Buffer.compare(dec, bigZip) === 0)
}

// 3) 正常最小备份包：校验通过（正向基线）
const projectJson = Buffer.from(JSON.stringify({ id: 'p_codec', name: '编解码边界测试' }), 'utf8')
const goodManifest = Buffer.from(JSON.stringify(manifestFor([
  { path: 'project.json', size: projectJson.length, sha256: sha256(projectJson) },
]), null, 2), 'utf8')
const goodFile = pkgFile('good.wdbackup.zip', buildZip([
  { name: 'project.json', data: projectJson },
  { name: 'manifest.json', data: goodManifest },
]))
{
  const v = backup.verifyPackage(goodFile)
  check('正常最小备份包校验通过', v.ok === true && v.manifest && v.manifest.projectId === 'p_codec', v.issues)
}

// 4) zip-slip：清单与压缩包都含 ../ 条目 → 校验报不安全条目，恢复 400 BACKUP_INVALID 且不落盘
{
  const evilManifest = Buffer.from(JSON.stringify(manifestFor([
    { path: '../evil.txt', size: 4, sha256: sha256(Buffer.from('evil')) },
  ])), 'utf8')
  const evilFile = pkgFile('evil.wdbackup.zip', buildZip([
    { name: 'project.json', data: projectJson },
    { name: 'manifest.json', data: evilManifest },
    { name: '../evil.txt', data: Buffer.from('evil') },
  ]))
  const v = backup.verifyPackage(evilFile)
  check('zip-slip 条目：校验不通过且指出不安全路径', v.ok === false && v.issues.some(x => /不安全的备份条目路径/.test(x)), v.issues)
  const err = await checkRejects('zip-slip 条目：恢复抛 HttpError 400 BACKUP_INVALID', () => backup.restorePackage({ file: evilFile, mode: 'copy' }), /备份包校验失败/)
  check('zip-slip 条目：错误类型与错误码', err instanceof HttpError && err.status === 400 && err.code === 'BACKUP_INVALID')
  check('zip-slip 条目：越界文件未被写出', !fs.existsSync(path.join(root, 'evil.txt')) && !fs.existsSync(path.join(dataDir, 'evil.txt')))
  check('zip-slip 条目：未创建恢复目录', !fs.existsSync(path.join(dataDir, 'projects', 'p_codec')) && !fs.readdirSync(dataDir).some(n => n.startsWith('.restore-tmp')))
}

// 5) manifest 缺字段 / 缺 manifest → 校验失败、恢复 400
{
  const noFilesManifest = Buffer.from(JSON.stringify({ format: 'wd-backup', version: 1, projectId: 'p_codec' }), 'utf8')
  const noFilesFile = pkgFile('no-files.wdbackup.zip', buildZip([
    { name: 'project.json', data: projectJson },
    { name: 'manifest.json', data: noFilesManifest },
  ]))
  const v1 = backup.verifyPackage(noFilesFile)
  check('manifest.files 缺失：校验不通过', v1.ok === false && v1.issues.includes('manifest.files 缺失'), v1.issues)
  const e1 = await checkRejects('manifest.files 缺失：恢复拒绝', () => backup.restorePackage({ file: noFilesFile, mode: 'copy' }), /备份包校验失败/)
  check('manifest.files 缺失：错误码 BACKUP_INVALID', e1 instanceof HttpError && e1.status === 400 && e1.code === 'BACKUP_INVALID')

  const noManifestFile = pkgFile('no-manifest.wdbackup.zip', buildZip([{ name: 'project.json', data: projectJson }]))
  const v2 = backup.verifyPackage(noManifestFile)
  check('缺 manifest.json：校验不通过且说明清楚', v2.ok === false && v2.issues.includes('备份包缺少 manifest.json'), v2.issues)
  const e2 = await checkRejects('缺 manifest.json：恢复拒绝', () => backup.restorePackage({ file: noManifestFile, mode: 'copy' }), /备份包校验失败/)
  check('缺 manifest.json：错误码 BACKUP_INVALID', e2 instanceof HttpError && e2.status === 400 && e2.code === 'BACKUP_INVALID')
}

// 6) 截断 ZIP / 缺失文件：verifyPackage 返回结果而不是抛异常；恢复 400
{
  const goodBuf = fs.readFileSync(goodFile)
  const truncFile = pkgFile('truncated.wdbackup.zip', goodBuf.subarray(0, goodBuf.length - 12))
  const v = backup.verifyPackage(truncFile)
  check('截断 ZIP：verifyPackage 返回 ok:false + issues（不抛异常）', v.ok === false && v.issues.length > 0, v.issues)
  const et = await checkRejects('截断 ZIP：恢复抛 HttpError 400 BACKUP_INVALID', () => backup.restorePackage({ file: truncFile, mode: 'copy' }), /备份包校验失败/)
  check('截断 ZIP：错误码 BACKUP_INVALID', et instanceof HttpError && et.status === 400 && et.code === 'BACKUP_INVALID')
  const vMissing = backup.verifyPackage(path.join(root, 'not-exist.wdbackup.zip'))
  check('不存在的包：verifyPackage 返回 备份文件不存在', vMissing.ok === false && vMissing.issues.includes('备份文件不存在'))
  const em = await checkRejects('不存在的包：恢复抛 HttpError 404 BACKUP_NOT_FOUND', () => backup.restorePackage({ file: path.join(root, 'not-exist.wdbackup.zip'), mode: 'copy' }), /找不到备份包/)
  check('不存在的包：错误码 BACKUP_NOT_FOUND', em instanceof HttpError && em.status === 404 && em.code === 'BACKUP_NOT_FOUND')
}

// 7) 收尾：清理临时目录与旁置设置
fs.rmSync(root, { recursive: true, force: true })
fs.rmSync(`${dataDir}.backup-settings.json`, { force: true })

// 含原件备份体积上限：超过上限在读取任何文件前拒绝，不含原件时不受限
{
  const fakeStore = {
    listProjectTree: () => [
      { rel: 'project.json', isFile: true, size: 12, mtime: new Date('2026-01-01T00:00:00Z') },
      { rel: 'files/big.bin', isFile: true, size: BACKUP_FILES_MAX_BYTES + 1024, mtime: new Date('2026-01-01T00:00:00Z') },
    ],
    readProjectFile: (pid, rel) => {
      if (rel === 'files/big.bin') throw new Error('should not read oversized file')
      return Buffer.from('{"id":"p1"}')
    },
  }
  let bigErr = null
  try { collectProjectFiles(fakeStore, 'p1', { includeFiles: true }) } catch (e) { bigErr = e }
  check('含原件备份超过总量上限时返回 413 与明确提示（未读取原件）',
    bigErr && bigErr.status === 413 && bigErr.code === 'BACKUP_TOO_LARGE' && /超过上限/.test(bigErr.message) && bigErr.message.includes(String(Math.floor(BACKUP_FILES_MAX_BYTES / 1048576))),
    bigErr && { status: bigErr.status, code: bigErr.code, msg: bigErr.message })
  const textOnly = collectProjectFiles(fakeStore, 'p1', { includeFiles: false })
  check('不含原件备份不受原件体积上限影响，且不收集 files/', textOnly.length === 1 && textOnly[0].name === 'project.json')
  const smallStore = {
    listProjectTree: () => [
      { rel: 'project.json', isFile: true, size: 12, mtime: new Date('2026-01-01T00:00:00Z') },
      { rel: 'files/a.bin', isFile: true, size: 10, mtime: new Date('2026-01-01T00:00:00Z') },
    ],
    readProjectFile: (pid, rel) => Buffer.from(rel),
  }
  const normal = collectProjectFiles(smallStore, 'p1', { includeFiles: true })
  check('上限内的含原件备份正常收集全部文件', normal.length === 2 && normal.some(f => f.name === 'files/a.bin'))
}

console.log(`\nbackup-codec ok（${passed} 项）`)