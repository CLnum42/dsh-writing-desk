import { createHash, randomBytes, scryptSync, createCipheriv, createDecipheriv } from 'node:crypto'
import { HttpError } from './http.js'
import { dirSize } from './util.js'

/**
 * 备份服务（P1）：
 *  - 完整备份包 .wdbackup.zip：manifest.json（逐文件 SHA-256 / size）+ 项目目录文件（store 模式无依赖 ZIP）
 *  - 校验（逐文件 SHA-256 + ZIP CRC）、恢复（默认副本，不覆盖；覆盖模式先写 pre-restore 备份并输入项目名）
 *  - 本机自动滚动备份：30 分钟检查、有变化且 ≥1 小时一份；保留最近 24 份 + 最近 14 天每日一份
 *  - 设置（保留策略 / 加密 / 健康提醒）存于数据目录旁边的 <dataDir>.backup-settings.json；异地备份由 git-backup.js 的 Git/GitHub 同步负责
 *  - 清空回收站 / 单条永久删除前的 pre-purge 快照
 */

export const SAFE_ID = /^[\w.-]+$/
export const PRE_PURGE_KEEP = 5
export const AUTO_KEEP_RECENT = 24
export const AUTO_KEEP_DAYS = 14
export const AUTO_CHECK_INTERVAL_MS = 30 * 60 * 1000
export const AUTO_MIN_INTERVAL_MS = 60 * 60 * 1000
export const DEFAULT_SETTINGS = {
  autoBackup: true,
  includeFiles: true,
  autoKeepRecent: 24,
  autoKeepDays: 14,
  importantKeepDays: 30,
  healthReminder: true,
  trashRetentionDays: 0,
  encryptBackups: false,
  aiTone: '',
  aiTerminology: '',
  aiRetainChats: true,
}
const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1, keylen: 32 }
export const ENC_EXT = '.wdbackup.enc'
export const ZIP_EXT = '.wdbackup.zip'
/** 含资料原件的备份会整包读入内存并拼接 ZIP，设总量上限避免大项目备份触发宿主内存告警。 */
export const BACKUP_FILES_MAX_BYTES = 256 * 1024 * 1024

export function stampId(date = new Date()) {
  const p = n => String(n).padStart(2, '0')
  return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}-${randomBytes(2).toString('hex')}`
}

export function safeFilePart(name) {
  return String(name || '写作台备份')
    .replace(/[\/\\:*?"<>|\u0000-\u001f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60) || '写作台备份'
}

export function nowIso() { return new Date().toISOString() }
export function sha256(buf) { return createHash('sha256').update(buf).digest('hex') }

/* ── 最小 ZIP 读写器（store 模式；只读写本服务生成的包，不依赖原生库） ── */

let crcTable = null
export function crc32(buf) {
  if (!crcTable) {
    crcTable = new Uint32Array(256)
    for (let n = 0; n < 256; n++) {
      let c = n
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1)
      crcTable[n] = c >>> 0
    }
  }
  let crc = 0xFFFFFFFF
  for (let i = 0; i < buf.length; i++) crc = crcTable[(crc ^ buf[i]) & 0xFF] ^ (crc >>> 8)
  return (crc ^ 0xFFFFFFFF) >>> 0
}

function dosDateTime(date) {
  const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date()
  const year = Math.max(1980, d.getFullYear())
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2)
  const day = ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()
  return { time, date: day }
}

export function buildZip(entries) {
  const localParts = []
  const centralParts = []
  let offset = 0
  for (const entry of entries) {
    const name = Buffer.from(String(entry.name).replace(/\\/g, '/'), 'utf8')
    const data = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data || '')
    const crc = crc32(data)
    const { time, date } = dosDateTime(entry.mtime)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x0800, 6)
    local.writeUInt16LE(0, 8)
    local.writeUInt16LE(time, 10)
    local.writeUInt16LE(date, 12)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(data.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(name.length, 26)
    local.writeUInt16LE(0, 28)
    localParts.push(local, name, data)

    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(0x031E, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(0x0800, 8)
    central.writeUInt16LE(0, 10)
    central.writeUInt16LE(time, 12)
    central.writeUInt16LE(date, 14)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(data.length, 20)
    central.writeUInt32LE(data.length, 24)
    central.writeUInt16LE(name.length, 28)
    central.writeUInt16LE(0, 30)
    central.writeUInt16LE(0, 32)
    central.writeUInt16LE(0, 34)
    central.writeUInt16LE(0, 36)
    central.writeUInt32LE(0, 38)
    central.writeUInt32LE(offset, 42)
    centralParts.push(central, name)
    offset += local.length + name.length + data.length
  }
  const centralSize = centralParts.reduce((n, b) => n + b.length, 0)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(0, 4)
  end.writeUInt16LE(0, 6)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(centralSize, 12)
  end.writeUInt32LE(offset, 16)
  end.writeUInt16LE(0, 20)
  return Buffer.concat([...localParts, ...centralParts, end])
}

export function parseZip(buf) {
  let eocd = -1
  const min = Math.max(0, buf.length - 22 - 65535)
  for (let i = buf.length - 22; i >= min; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break }
  }
  if (eocd < 0) throw new Error('不是有效的 ZIP 文件（找不到目录结尾）')
  const count = buf.readUInt16LE(eocd + 10)
  const cdOffset = buf.readUInt32LE(eocd + 16)
  let p = cdOffset
  const entries = []
  for (let i = 0; i < count; i++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw new Error('ZIP 中央目录损坏')
    const method = buf.readUInt16LE(p + 10)
    const crc = buf.readUInt32LE(p + 16)
    const csize = buf.readUInt32LE(p + 20)
    const usize = buf.readUInt32LE(p + 24)
    const nameLen = buf.readUInt16LE(p + 28)
    const extraLen = buf.readUInt16LE(p + 30)
    const commentLen = buf.readUInt16LE(p + 32)
    const localOff = buf.readUInt32LE(p + 42)
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString('utf8')
    if (method !== 0) throw new Error(`不支持的 ZIP 压缩方式（${name}，method=${method}）；仅支持写作台生成的 store 模式备份包`)
    if (localOff + 30 > buf.length || buf.readUInt32LE(localOff) !== 0x04034b50) throw new Error(`ZIP 本地头损坏（${name}）`)
    const lNameLen = buf.readUInt16LE(localOff + 26)
    const lExtraLen = buf.readUInt16LE(localOff + 28)
    const start = localOff + 30 + lNameLen + lExtraLen
    const data = buf.subarray(start, start + csize)
    if (data.length !== csize || data.length !== usize) throw new Error(`ZIP 条目长度不符（${name}）`)
    if (crc32(data) !== crc) throw new Error(`ZIP CRC 校验失败（${name}）`)
    entries.push({ name, data })
    p += 46 + nameLen + extraLen + commentLen
  }
  return entries
}

/* ── 可选加密备份包（scrypt + AES-256-GCM；不默认开启，忘记口令无法恢复） ── */

export function validatePassword(password) {
  if (password === undefined || password === null || password === '') return ''
  const pwd = String(password)
  if (pwd.length < 4) {
    const err = new HttpError(400, '加密备份包的口令至少需要 4 个字符')
    err.code = 'BACKUP_PASSWORD_WEAK'
    throw err
  }
  if (pwd.length > 256) {
    const err = new HttpError(400, '加密备份包口令过长（最多 256 个字符）')
    err.code = 'BACKUP_PASSWORD_INVALID'
    throw err
  }
  return pwd
}

export function isEncryptedFileName(name) { return String(name || '').endsWith(ENC_EXT) }

export function isEncryptedBackupBuffer(buf) {
  try {
    // 只看开头几十个字节判断是不是「{」起头的 JSON 信封；不能限制整个包大小，否则大项目加密包改名后认不出来
    if (!buf || !buf.length) return false
    const text = buf.subarray(0, Math.min(buf.length, 64)).toString('utf8')
    return text.trimStart().startsWith('{')
  } catch { return false }
}

export function encryptZipBuffer(zipBuf, password, meta = {}) {
  const pwd = validatePassword(password)
  if (!pwd) return zipBuf
  const salt = randomBytes(16)
  const iv = randomBytes(12)
  const key = scryptSync(pwd, salt, SCRYPT_PARAMS.keylen, { N: SCRYPT_PARAMS.N, r: SCRYPT_PARAMS.r, p: SCRYPT_PARAMS.p, maxmem: 64 * 1024 * 1024 })
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const ciphertext = Buffer.concat([cipher.update(zipBuf), cipher.final()])
  const tag = cipher.getAuthTag()
  const envelope = {
    format: 'wd-backup-encrypted',
    version: 1,
    kdf: 'scrypt',
    kdfParams: { N: SCRYPT_PARAMS.N, r: SCRYPT_PARAMS.r, p: SCRYPT_PARAMS.p, keylen: SCRYPT_PARAMS.keylen },
    cipher: 'aes-256-gcm',
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    data: ciphertext.toString('base64'),
    createdAt: meta.createdAt || nowIso(),
    backupId: meta.backupId || '',
    kind: meta.kind || 'manual',
    projectId: meta.projectId || '',
    projectName: meta.projectName || '',
    fileName: meta.fileName || '',
    note: '写作台加密备份包：需要口令才能校验或恢复；忘记口令无法找回内容。',
  }
  return Buffer.from(JSON.stringify(envelope), 'utf8')
}

export function decryptEnvelopeBuffer(buf, password) {
  let env
  try { env = JSON.parse(buf.toString('utf8')) } catch {
    const err = new HttpError(400, '加密备份包格式损坏')
    err.code = 'BACKUP_INVALID'
    throw err
  }
  if (!env || env.format !== 'wd-backup-encrypted') {
    const err = new HttpError(400, '不是写作台加密备份包')
    err.code = 'BACKUP_INVALID'
    throw err
  }
  if (!password) {
    const err = new HttpError(400, '此备份包已加密，需要输入口令')
    err.code = 'BACKUP_PASSWORD_REQUIRED'
    throw err
  }
  try {
    const params = env.kdfParams || SCRYPT_PARAMS
    const key = scryptSync(String(password), Buffer.from(env.salt, 'base64'), params.keylen || 32, { N: params.N || 16384, r: params.r || 8, p: params.p || 1, maxmem: 64 * 1024 * 1024 })
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(env.iv, 'base64'))
    decipher.setAuthTag(Buffer.from(env.tag, 'base64'))
    return Buffer.concat([decipher.update(Buffer.from(env.data, 'base64')), decipher.final()])
  } catch {
    const err = new HttpError(400, '口令不正确，或加密备份包已损坏')
    err.code = 'BACKUP_PASSWORD_INVALID'
    throw err
  }
}

/** 递归收集项目文件（跳过 .trash / .history / exports 与临时文件；includeFiles=false 时跳过 files/ 原件目录）。 */
export function collectProjectFiles(store, projectId, { includeFiles = true, maxTotalBytes = BACKUP_FILES_MAX_BYTES } = {}) {
  const candidates = []
  for (const e of store.listProjectTree(projectId)) {
    if (!e.isFile) continue
    const rel = e.rel
    const segs = rel.split('/')
    if (segs.some(seg => seg === '.trash' || seg === '.history' || seg.includes('.tmp-'))) continue
    if (rel === 'exports' || rel.startsWith('exports/')) continue
    if (rel === '.DS_Store') continue
    if (!includeFiles && (rel === 'files' || rel.startsWith('files/'))) continue
    candidates.push(e)
  }
  if (includeFiles && maxTotalBytes > 0) {
    const totalBytes = candidates.reduce((sum, e) => sum + Math.max(0, Number(e.size) || 0), 0)
    if (totalBytes > maxTotalBytes) {
      throw new HttpError(413, `含原件的备份体积约 ${Math.ceil(totalBytes / 1048576)} MB，超过上限 ${Math.floor(maxTotalBytes / 1048576)} MB；请取消「包含原件」或改用 Git / GitHub 云备份`, 'BACKUP_TOO_LARGE')
    }
  }
  const out = []
  for (const e of candidates) {
    try {
      const data = store.readProjectFile(projectId, e.rel)
      if (!data) continue
      out.push({ name: e.rel, data, mtime: e.mtime, size: e.size })
    } catch { /* 单个文件读失败不阻塞整包 */ }
  }
  return out
}

export function fingerprintProject(store, projectId) {
  const h = createHash('sha256')
  for (const e of store.listProjectTree(projectId)) {
    if (!e.isFile) continue
    const rel = e.rel
    const segs = rel.split('/')
    if (segs.some(seg => seg === '.trash' || seg === '.history' || seg.includes('.tmp-') || seg === '.DS_Store')) continue
    if (rel === 'exports' || rel.startsWith('exports/')) continue
    h.update(`${rel}:${e.size}:${Math.round(e.mtimeMs)}\n`)
  }
  return h.digest('hex')
}

export function safeEntryName(name) {
  const s = String(name || '').replace(/\\/g, '/')
  if (!s || s.startsWith('/') || /^[A-Za-z]:/.test(s) || s.split('/').includes('..')) throw new Error(`不安全的备份条目路径：${name}`)
  return s
}

