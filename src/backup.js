import fs from 'node:fs'
import path from 'node:path'
import { createHash, randomBytes, scryptSync, createCipheriv, createDecipheriv } from 'node:crypto'
import { HttpError } from './http.js'

/**
 * 备份服务（P1）：
 *  - 完整备份包 .wdbackup.zip：manifest.json（逐文件 SHA-256 / size）+ 项目目录文件（store 模式无依赖 ZIP）
 *  - 校验（逐文件 SHA-256 + ZIP CRC）、恢复（默认副本，不覆盖；覆盖模式先写 pre-restore 备份并输入项目名）
 *  - 本机自动滚动备份：30 分钟检查、有变化且 ≥1 小时一份；保留最近 24 份 + 最近 14 天每日一份
 *  - 用户可选异盘 / 云盘备份目录镜像；设置存于数据目录旁边的 <dataDir>.backup-settings.json，数据目录被误删仍可保留路径
 *  - 清空回收站 / 单条永久删除前的 pre-purge 快照
 */

const SAFE_ID = /^[\w.-]+$/
const PRE_PURGE_KEEP = 5
const AUTO_KEEP_RECENT = 24
const AUTO_KEEP_DAYS = 14
const AUTO_CHECK_INTERVAL_MS = 30 * 60 * 1000
const AUTO_MIN_INTERVAL_MS = 60 * 60 * 1000
const EXTERNAL_WARN_DAYS = 14
const DEFAULT_SETTINGS = {
  externalDir: '',
  autoBackup: true,
  includeFiles: true,
  autoKeepRecent: 24,
  autoKeepDays: 14,
  importantKeepDays: 30,
  healthReminder: true,
  trashRetentionDays: 0,
  encryptBackups: false,
}
const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1, keylen: 32 }
const ENC_EXT = '.wdbackup.enc'
const ZIP_EXT = '.wdbackup.zip'

function stampId(date = new Date()) {
  const p = n => String(n).padStart(2, '0')
  return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}-${randomBytes(2).toString('hex')}`
}

function safeFilePart(name) {
  return String(name || '写作台备份')
    .replace(/[\/\\:*?"<>|\u0000-\u001f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60) || '写作台备份'
}

function nowIso() { return new Date().toISOString() }
function sha256(buf) { return createHash('sha256').update(buf).digest('hex') }

function writeJsonDirect(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}-${randomBytes(2).toString('hex')}`
  const fd = fs.openSync(tmp, 'w')
  try {
    fs.writeFileSync(fd, JSON.stringify(value, null, 2))
    fs.fsyncSync(fd)
  } finally { fs.closeSync(fd) }
  fs.renameSync(tmp, file)
}

function readJsonDirect(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return fallback }
}

export function dirSize(target) {
  let total = 0
  let entries
  try { entries = fs.readdirSync(target, { withFileTypes: true }) } catch { return 0 }
  for (const entry of entries) {
    const full = path.join(target, entry.name)
    if (entry.isDirectory()) total += dirSize(full)
    else if (entry.isFile()) {
      try { total += fs.statSync(full).size } catch { /* ignore */ }
    }
  }
  return total
}

/* ── 最小 ZIP 读写器（store 模式；只读写本服务生成的包，不依赖原生库） ── */

let crcTable = null
function crc32(buf) {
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

function validatePassword(password) {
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

function isEncryptedFileName(name) { return String(name || '').endsWith(ENC_EXT) }

export function isEncryptedBackupBuffer(buf) {
  try {
    if (!buf || buf.length > 64 * 1024) return false
    const text = buf.subarray(0, Math.min(buf.length, 64)).toString('utf8')
    return text.trimStart().startsWith('{')
  } catch { return false }
}

function encryptZipBuffer(zipBuf, password, meta = {}) {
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

function decryptEnvelopeBuffer(buf, password) {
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

/** 递归收集项目目录文件（跳过 .trash 和临时文件；includeFiles=false 时跳过 files/ 原件目录）。 */
function collectProjectFiles(root, { includeFiles = true } = {}) {
  const out = []
  const walk = (dir, base) => {
    let entries = []
    try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
    entries.sort((a, b) => a.name.localeCompare(b.name))
    for (const entry of entries) {
      if (entry.name === '.trash' || entry.name === '.history' || entry.name.includes('.tmp-')) continue
      const full = path.join(dir, entry.name)
      const rel = base ? `${base}/${entry.name}` : entry.name
      if (rel === '.DS_Store') continue
      if (!includeFiles && (rel === 'files' || rel.startsWith('files/'))) continue
      if (entry.isDirectory()) walk(full, rel)
      else if (entry.isFile()) {
        try {
          const st = fs.statSync(full)
          out.push({ name: rel, data: fs.readFileSync(full), mtime: st.mtime, size: st.size })
        } catch { /* 单个文件读失败不阻塞整包 */ }
      }
    }
  }
  walk(root, '')
  return out
}

function fingerprintProject(projectDir) {
  const h = createHash('sha256')
  const walk = (dir, base) => {
    let entries = []
    try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
    entries.sort((a, b) => a.name.localeCompare(b.name))
    for (const entry of entries) {
      if (entry.name === '.trash' || entry.name === '.history' || entry.name.includes('.tmp-') || entry.name === '.DS_Store') continue
      const full = path.join(dir, entry.name)
      const rel = base ? `${base}/${entry.name}` : entry.name
      if (entry.isDirectory()) walk(full, rel)
      else if (entry.isFile()) {
        try {
          const st = fs.statSync(full)
          h.update(`${rel}:${st.size}:${Math.round(st.mtimeMs)}\n`)
        } catch { /* ignore */ }
      }
    }
  }
  walk(projectDir, '')
  return h.digest('hex')
}

function safeEntryName(name) {
  const s = String(name || '').replace(/\\/g, '/')
  if (!s || s.startsWith('/') || /^[A-Za-z]:/.test(s) || s.split('/').includes('..')) throw new Error(`不安全的备份条目路径：${name}`)
  return s
}

export function createBackupService(store) {
  const dataDir = store.dataDir
  const backupsRoot = path.join(dataDir, 'backups')
  const prePurgeRoot = path.join(backupsRoot, 'pre-purge')
  const exportsRoot = path.join(backupsRoot, 'exports')
  const autoRoot = path.join(backupsRoot, 'auto')
  const preRestoreRoot = path.join(backupsRoot, 'pre-restore')
  const logFile = path.join(backupsRoot, 'backup-log.json')
  const autoStateFile = path.join(autoRoot, 'state.json')
  const settingsFile = `${dataDir}.backup-settings.json`
  fs.mkdirSync(backupsRoot, { recursive: true })

  let busy = 0
  let hookTimer = null
  function withBusy(fn) {
    busy++
    try { return fn() } finally { busy-- }
  }

  function readLog() {
    try {
      const raw = store.readJson(logFile, [])
      return Array.isArray(raw) ? raw : []
    } catch { return [] }
  }

  function appendLog(entry) {
    return withBusy(() => {
      const list = readLog()
      list.push({ at: nowIso(), ...entry })
      try { store.writeJson(logFile, list.slice(-200)) } catch { /* 日志失败不影响本体 */ }
      return entry
    })
  }

  function pruneDirs(root, keep) {
    let dirs = []
    try { dirs = fs.readdirSync(root, { withFileTypes: true }).filter(d => d.isDirectory() && !d.name.includes('.tmp-')).map(d => d.name).sort() } catch { return }
    for (const old of dirs.slice(0, Math.max(0, dirs.length - keep))) {
      try { fs.rmSync(path.join(root, old), { recursive: true, force: true }) } catch { /* ignore */ }
    }
  }

  /* ── 设置（旁置文件，数据目录整体丢失后仍保留异盘路径） ── */

  function readSettings() {
    const raw = readJsonDirect(settingsFile, {})
    const s = raw && typeof raw === 'object' ? raw : {}
    const st = s.state && typeof s.state === 'object' ? s.state : {}
    const int = (v, d, min, max) => {
      const n = Number(v)
      return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : d
    }
    return {
      externalDir: typeof s.externalDir === 'string' ? s.externalDir : DEFAULT_SETTINGS.externalDir,
      autoBackup: s.autoBackup !== false,
      includeFiles: s.includeFiles !== false,
      autoKeepRecent: int(s.autoKeepRecent, DEFAULT_SETTINGS.autoKeepRecent, 5, 200),
      autoKeepDays: int(s.autoKeepDays, DEFAULT_SETTINGS.autoKeepDays, 1, 365),
      importantKeepDays: int(s.importantKeepDays, DEFAULT_SETTINGS.importantKeepDays, 1, 365),
      healthReminder: s.healthReminder !== false,
      trashRetentionDays: int(s.trashRetentionDays, DEFAULT_SETTINGS.trashRetentionDays, 0, 3650),
      encryptBackups: s.encryptBackups === true,
      state: {
        lastMirrorAt: st.lastMirrorAt || null,
        lastMirrorError: st.lastMirrorError || null,
        lastMirrorFile: st.lastMirrorFile || null,
        lastVerifyAt: st.lastVerifyAt || null,
        lastVerifyOk: typeof st.lastVerifyOk === 'boolean' ? st.lastVerifyOk : null,
        lastVerifyFile: st.lastVerifyFile || null,
        lastVerifyError: st.lastVerifyError || null,
      },
    }
  }

  function writeSettings(settings) {
    writeJsonDirect(settingsFile, settings)
  }

  function updateMirrorState(patch) {
    const s = readSettings()
    s.state = { ...s.state, ...patch }
    writeSettings(s)
    return s
  }

  function recordVerify(result, file) {
    const s = readSettings()
    const issues = result && Array.isArray(result.issues) ? result.issues : []
    s.state = {
      ...s.state,
      lastVerifyAt: nowIso(),
      lastVerifyOk: !!(result && result.ok),
      lastVerifyFile: file || '',
      lastVerifyError: result && result.ok ? null : (issues[0] || '校验失败'),
    }
    try { writeSettings(s) } catch { /* 记录失败不影响校验结果 */ }
    return s.state
  }

  function externalAvailable(dir) {
    if (!dir) return false
    try {
      if (!fs.statSync(dir).isDirectory()) return false
      fs.accessSync(dir, fs.constants.W_OK)
      return true
    } catch { return false }
  }

  /** 设置异盘 / 云盘目录、保留策略、加密默认值等；externalDir 必须绝对路径、不能位于数据目录内、必须可写。 */
  function saveSettings(patch = {}) {
    const s = readSettings()
    if (typeof patch.autoBackup === 'boolean') s.autoBackup = patch.autoBackup
    if (typeof patch.includeFiles === 'boolean') s.includeFiles = patch.includeFiles
    if (typeof patch.healthReminder === 'boolean') s.healthReminder = patch.healthReminder
    if (typeof patch.encryptBackups === 'boolean') s.encryptBackups = patch.encryptBackups
    const numeric = [
      ['autoKeepRecent', 5, 200, '自动备份保留份数需在 5–200 之间'],
      ['autoKeepDays', 1, 365, '每日自动备份保留天数需在 1–365 之间'],
      ['importantKeepDays', 1, 365, '重要项目自动备份保留天数需在 1–365 之间'],
      ['trashRetentionDays', 0, 3650, '回收站提示天数需在 0–3650 之间（0 表示不提示）'],
    ]
    for (const [key, min, max, message] of numeric) {
      if (!Object.prototype.hasOwnProperty.call(patch, key) || patch[key] === undefined || patch[key] === null || patch[key] === '') continue
      const n = Number(patch[key])
      if (!Number.isFinite(n) || n < min || n > max) {
        const err = new HttpError(400, message)
        err.code = 'SETTING_INVALID'
        throw err
      }
      s[key] = Math.round(n)
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'externalDir')) {
      const raw = typeof patch.externalDir === 'string' ? patch.externalDir.trim() : ''
      if (!raw) s.externalDir = ''
      else {
        if (!path.isAbsolute(raw)) {
          const err = new HttpError(400, '异盘备份目录必须填写绝对路径（例如 /Volumes/移动硬盘/写作台备份 或云盘同步文件夹）')
          err.code = 'EXTERNAL_DIR_INVALID'
          throw err
        }
        const dir = path.resolve(raw)
        const dataResolved = path.resolve(dataDir)
        if (dir === dataResolved || dir.startsWith(dataResolved + path.sep)) {
          const err = new HttpError(400, '异盘备份目录不能位于写作台数据目录内，请选择另一块盘或云盘的同步文件夹')
          err.code = 'EXTERNAL_DIR_INSIDE_DATA'
          throw err
        }
        try {
          fs.mkdirSync(dir, { recursive: true })
          const probe = path.join(dir, `.wd-write-test-${process.pid}-${Date.now()}`)
          fs.writeFileSync(probe, 'ok')
          fs.unlinkSync(probe)
        } catch (error) {
          const err = new HttpError(400, `异盘备份目录不可写：${error && error.message ? error.message : error}`)
          err.code = 'EXTERNAL_DIR_UNWRITABLE'
          throw err
        }
        s.externalDir = dir
      }
    }
    writeSettings(s)
    return settingsPublic(s)
  }

  function settingsPublic(s = readSettings()) {
    const dir = s.externalDir
    const configured = Boolean(dir)
    const available = configured && externalAvailable(dir)
    const lastAt = s.state.lastMirrorAt
    let daysSince = null
    if (lastAt) {
      const t = Date.parse(lastAt)
      if (!Number.isNaN(t)) daysSince = Math.max(0, (Date.now() - t) / 86400000)
    }
    let warning = ''
    if (!configured) warning = '尚未设置异盘 / 云盘备份目录：当前备份都在本机数据目录，整块硬盘损坏会一起丢失。'
    else if (!available) warning = `异盘备份目录当前不可用（${dir}）：可能是移动硬盘未连接或云盘未同步。`
    else if (s.state.lastMirrorError) warning = `最近一次异盘镜像失败：${s.state.lastMirrorError}`
    else if (!lastAt) warning = '已设置异盘目录但尚未成功镜像过备份。'
    else if (daysSince > EXTERNAL_WARN_DAYS) warning = `已超过 ${EXTERNAL_WARN_DAYS} 天未成功镜像备份到异盘。`
    return {
      externalDir: dir,
      autoBackup: s.autoBackup,
      includeFiles: s.includeFiles,
      autoKeepRecent: s.autoKeepRecent,
      autoKeepDays: s.autoKeepDays,
      importantKeepDays: s.importantKeepDays,
      healthReminder: s.healthReminder,
      trashRetentionDays: s.trashRetentionDays,
      encryptBackups: s.encryptBackups,
      external: {
        configured,
        available,
        lastMirrorAt: lastAt,
        lastMirrorError: s.state.lastMirrorError,
        lastMirrorFile: s.state.lastMirrorFile,
        daysSinceMirror: daysSince == null ? null : Math.round(daysSince * 10) / 10,
        warning,
      },
      lastVerify: {
        at: s.state.lastVerifyAt,
        ok: s.state.lastVerifyOk,
        file: s.state.lastVerifyFile,
        error: s.state.lastVerifyError,
      },
    }
  }

  function externalRoot(dir = readSettings().externalDir) {
    return dir ? path.join(dir, 'writing-desk-backups') : ''
  }

  /* ── 完整备份包 ── */

  function createPackage(project, opts = {}) {
    return withBusy(() => {
      if (!project || !project.id || !SAFE_ID.test(project.id)) throw new Error('无效的项目')
      const projectDir = store.dirOf(project.id)
      if (!fs.existsSync(projectDir)) throw new Error('项目目录不存在')
      const kind = opts.kind || 'manual'
      const includeFiles = opts.includeFiles !== false
      const destDir = opts.destDir || exportsRoot
      // 仅手动导出允许加密；自动备份 / 覆盖前保护包始终为普通 ZIP，避免用户忘记口令导致自动恢复链断掉
      const password = kind === 'manual' ? validatePassword(opts.password) : ''
      const encrypted = Boolean(password)
      const ext = encrypted ? ENC_EXT : ZIP_EXT
      const now = new Date()
      const stamp = stampId(now)
      const fileName = opts.fileName || (kind === 'pre-restore'
        ? `pre-restore-${stamp}-${safeFilePart(project.name)}.wdbackup.zip`
        : kind === 'auto'
          ? `auto-${stamp}.wdbackup.zip`
          : `${safeFilePart(project.name)}_${stamp}${ext}`)
      const backupId = fileName.replace(/\.wdbackup(?:\.zip|\.enc)$/, '')
      fs.mkdirSync(destDir, { recursive: true })
      const dest = path.join(destDir, fileName)
      const tmp = `${dest}.tmp-${process.pid}`
      const files = collectProjectFiles(projectDir, { includeFiles })
      const manifestFiles = []
      const zipEntries = []
      for (const f of files) {
        const sha = sha256(f.data)
        manifestFiles.push({ path: f.name, size: f.data.length, sha256: sha })
        zipEntries.push({ name: f.name, data: f.data, mtime: f.mtime })
      }
      const manifest = {
        format: 'wd-backup',
        version: 1,
        backupId,
        kind,
        projectId: project.id,
        projectName: project.name || '未命名项目',
        createdAt: now.toISOString(),
        includeFiles,
        encrypted,
        fileCount: manifestFiles.length,
        totalBytes: manifestFiles.reduce((n, x) => n + x.size, 0),
        files: manifestFiles,
        note: (encrypted ? '加密项目备份：需要口令才能校验或恢复（scrypt + AES-256-GCM）；忘记口令无法恢复。' : includeFiles ? '完整项目备份：含笔记、章节、版本、文献覆盖与上传资料原件；逐文件 SHA-256 见 files' : '项目文本备份：含笔记、章节、版本、文献覆盖与资料元数据/提取文字，不含 files/ 下上传原件；本地自动修订历史 .history 不随包导出'),
      }
      try {
        const zip = buildZip([{ name: 'manifest.json', data: JSON.stringify(manifest, null, 2), mtime: now }, ...zipEntries])
        const payload = encrypted ? encryptZipBuffer(zip, password, {
          createdAt: manifest.createdAt, backupId, kind, projectId: project.id, projectName: manifest.projectName, fileName,
        }) : zip
        fs.writeFileSync(tmp, payload)
        fs.renameSync(tmp, dest)
        const stat = fs.statSync(dest)
        const info = {
          backupId, id: backupId, kind, projectId: project.id, projectName: manifest.projectName,
          file: dest, fileName, bytes: stat.size, fileCount: manifestFiles.length, totalBytes: manifest.totalBytes,
          includeFiles, encrypted, createdAt: manifest.createdAt,
        }
        appendLog({
          kind: kind === 'manual' ? 'manual-export' : kind === 'auto' ? 'auto' : 'pre-restore',
          id: backupId, backupId, projectId: project.id, projectName: manifest.projectName,
          file: dest, bytes: stat.size, fileCount: manifestFiles.length, includeFiles, encrypted,
        })
        let mirror = null
        if (kind === 'manual' || kind === 'auto') mirror = mirrorFile(dest, kind === 'auto' ? 'auto' : 'exports')
        return { ...info, mirror }
      } catch (error) {
        try { fs.unlinkSync(tmp) } catch { /* ignore */ }
        throw error
      }
    })
  }

  /** 兼容 P0 入口：快速备份默认读设置里的 includeFiles；password 非空时导出加密包。 */
  function quickBackupProject(project, opts = {}) {
    const settings = readSettings()
    return createPackage(project, {
      kind: 'manual',
      includeFiles: opts.includeFiles !== undefined ? opts.includeFiles !== false : settings.includeFiles,
      destDir: exportsRoot,
      password: opts.password,
    })
  }

  function loadPackageBuffer(file, password) {
    const raw = fs.readFileSync(file)
    if (isEncryptedFileName(file) || isEncryptedBackupBuffer(raw)) {
      return { buf: decryptEnvelopeBuffer(raw, password), encrypted: true }
    }
    return { buf: raw, encrypted: false }
  }

  function verifyZipBuffer(buf, file) {
    const issues = []
    let manifest = null
    try {
      const entries = parseZip(buf)
      const map = new Map(entries.map(e => [e.name, e.data]))
      const mraw = map.get('manifest.json')
      if (!mraw) return { ok: false, issues: ['备份包缺少 manifest.json'], manifest: null, file }
      try { manifest = JSON.parse(mraw.toString('utf8')) } catch { return { ok: false, issues: ['manifest.json 不是有效 JSON'], manifest: null, file } }
      if (!manifest || manifest.format !== 'wd-backup') issues.push('manifest.format 不是 wd-backup')
      if (manifest && Number(manifest.version) < 1) issues.push('备份包版本过旧（P0 快速备份不含逐文件校验清单，请重新导出）')
      if (!manifest || !Array.isArray(manifest.files)) issues.push('manifest.files 缺失')
      else {
        for (const item of manifest.files) {
          if (!item || typeof item.path !== 'string') { issues.push('manifest.files 含无效条目'); continue }
          let safe
          try { safe = safeEntryName(item.path) } catch (e) { issues.push(e.message); continue }
          if (safe === '.history' || safe.startsWith('.history/')) { issues.push(`备份包不应包含本地修订历史：${safe}`); continue }
          const data = map.get(safe)
          if (!data) { issues.push(`缺少文件：${safe}`); continue }
          if (data.length !== item.size) issues.push(`文件大小不符：${safe}`)
          if (sha256(data) !== item.sha256) issues.push(`SHA-256 不符：${safe}`)
        }
        for (const name of map.keys()) {
          if (name === 'manifest.json') continue
          if (!manifest.files.some(x => x && x.path === name)) issues.push(`清单外的多余文件：${name}`)
        }
      }
      return { ok: issues.length === 0, issues, manifest, file }
    } catch (error) {
      issues.push(error && error.message ? error.message : String(error))
      return { ok: false, issues, manifest, file }
    }
  }

  /** 校验备份包（支持普通 ZIP 与加密 .wdbackup.enc）；加密包无口令 / 口令错误分别给出 needPassword / issues。 */
  function verifyPackage(file, password) {
    if (!file || !fs.existsSync(file)) return { ok: false, issues: ['备份文件不存在'], manifest: null, file, encrypted: false }
    let loaded
    try {
      loaded = loadPackageBuffer(file, password)
    } catch (error) {
      const encrypted = isEncryptedFileName(file) || (error && /BACKUP_PASSWORD/.test(error.code || ''))
      const needPassword = error && error.code === 'BACKUP_PASSWORD_REQUIRED'
      const passwordError = error && error.code === 'BACKUP_PASSWORD_INVALID'
      return { ok: false, issues: [error && error.message ? error.message : String(error)], manifest: null, file, encrypted, needPassword, passwordError }
    }
    const result = verifyZipBuffer(loaded.buf, file)
    return { ...result, encrypted: loaded.encrypted }
  }

  function findPackageFiles(root, { recursive = false, maxDepth = 2, depth = 0 } = {}) {
    let out = []
    let entries = []
    try { entries = fs.readdirSync(root, { withFileTypes: true }) } catch { return out }
    for (const entry of entries) {
      const full = path.join(root, entry.name)
      if (entry.isDirectory() && recursive && depth < maxDepth && !entry.name.includes('.tmp-')) out = out.concat(findPackageFiles(full, { recursive, maxDepth, depth: depth + 1 }))
      else if (entry.isFile() && (entry.name.endsWith(ZIP_EXT) || entry.name.endsWith(ENC_EXT))) {
        try {
          const st = fs.statSync(full)
          out.push({ file: full, name: entry.name, backupId: entry.name.replace(/\.wdbackup(?:\.zip|\.enc)$/, ''), bytes: st.size, mtime: st.mtime.toISOString(), mtimeMs: st.mtimeMs, encrypted: entry.name.endsWith(ENC_EXT) })
        } catch { /* ignore */ }
      }
    }
    return out
  }

  function resolvePackagePath(input = {}) {
    if (input.file && typeof input.file === 'string') {
      const f = input.file.trim()
      if (f && path.isAbsolute(f) && fs.existsSync(f) && fs.statSync(f).isFile()) return path.resolve(f)
      if (f && path.isAbsolute(f)) return ''
    }
    const backupId = String(input.backupId || '').trim()
    if (!backupId || backupId.length > 200 || /[\/\\\u0000-\u001f]/.test(backupId) || backupId.includes('..')) return ''
    const dirs = [exportsRoot, preRestoreRoot, autoRoot]
    for (const dir of dirs) {
      const hit = findPackageFiles(dir, { recursive: true, maxDepth: 2 }).find(x => x.backupId === backupId || x.name.includes(backupId))
      if (hit) return hit.file
    }
    const ext = externalRoot()
    if (ext) {
      const hit = findPackageFiles(ext, { recursive: true, maxDepth: 3 }).find(x => x.backupId === backupId || x.name.includes(backupId))
      if (hit) return hit.file
    }
    return ''
  }

  /**
   * 恢复备份包。默认 copy：不覆盖任何现有数据；原项目还存在时生成新 ID 的「恢复副本」。
   * overwrite：先自动写 pre-restore 包，且必须 confirmName 与现有项目名（或清单项目名）一致。
   */
  function restorePackage(input = {}) {
    return withBusy(() => {
      const file = resolvePackagePath(input)
      if (!file) {
        const err = new HttpError(404, '找不到备份包（请确认 backupId 或绝对路径）')
        err.code = 'BACKUP_NOT_FOUND'
        throw err
      }
      let loaded
      try {
        loaded = loadPackageBuffer(file, input.password)
      } catch (error) {
        if (error instanceof HttpError) throw error
        throw new HttpError(400, `无法读取备份包：${error && error.message ? error.message : error}`)
      }
      const verified = verifyZipBuffer(loaded.buf, file)
      if (!verified.ok) {
        const err = new HttpError(400, `备份包校验失败，已中止恢复：${verified.issues.slice(0, 3).join('；')}`)
        err.code = 'BACKUP_INVALID'
        throw err
      }
      const manifest = verified.manifest
      if (!manifest.projectId || !SAFE_ID.test(manifest.projectId)) {
        const err = new HttpError(400, '备份清单里的项目 ID 无效')
        err.code = 'BACKUP_INVALID'
        throw err
      }
      const mode = input.mode === 'overwrite' ? 'overwrite' : 'copy'
      const entries = parseZip(loaded.buf)
      const tmp = path.join(dataDir, `.restore-tmp-${stampId()}`)
      fs.mkdirSync(tmp, { recursive: true })
      try {
        for (const entry of entries) {
          if (entry.name === 'manifest.json') continue
          const safe = safeEntryName(entry.name)
          const target = path.join(tmp, safe)
          fs.mkdirSync(path.dirname(target), { recursive: true })
          fs.writeFileSync(target, entry.data)
        }
        const projFile = path.join(tmp, 'project.json')
        if (!fs.existsSync(projFile)) throw new HttpError(400, '备份包缺少 project.json，无法恢复')
        const project = JSON.parse(fs.readFileSync(projFile, 'utf8'))
        if (!project || project.id !== manifest.projectId) throw new HttpError(400, '备份里的 project.json 与清单项目 ID 不一致')
        const existing = store.getProject(manifest.projectId)
        let targetId = manifest.projectId
        let targetName = project.name || manifest.projectName || '恢复的项目'
        let preRestore = null
        let copied = false
        if (mode === 'overwrite') {
          if (existing) {
            const given = typeof input.confirmName === 'string' ? input.confirmName.trim() : ''
            if (!given || (given !== String(existing.name || '').trim() && given !== String(manifest.projectName || '').trim())) {
              const err = new HttpError(400, '覆盖恢复需要输入原项目名确认')
              err.code = 'CONFIRM_NAME_REQUIRED'
              throw err
            }
            preRestore = createPackage(existing, { kind: 'pre-restore', destDir: preRestoreRoot, includeFiles: true })
          }
        } else {
          if (existing) {
            do { targetId = `p_${Date.now().toString(36)}${randomBytes(2).toString('hex')}` } while (fs.existsSync(store.dirOf(targetId)))
            const baseName = project.name || manifest.projectName || '恢复的项目'
            targetName = `${baseName}（恢复副本）`
            copied = true
            project.id = targetId
            project.name = targetName
            project.updatedAt = nowIso()
            project.important = false
            project.archivedAt = null
            fs.writeFileSync(projFile, JSON.stringify(project, null, 1))
          }
        }
        // 防御：copy 生成的 ID 或 overwrite 的旧 ID 都需要安全字符
        if (!SAFE_ID.test(targetId)) throw new HttpError(400, '恢复目标项目 ID 无效')
        const dest = store.dirOf(targetId)
        fs.mkdirSync(path.dirname(dest), { recursive: true })
        const oldTmp = existing && mode === 'overwrite' ? `${dest}.replacing-${stampId()}` : null
        if (existing && mode === 'overwrite') fs.renameSync(dest, oldTmp)
        try {
          if (fs.existsSync(dest)) fs.rmSync(dest, { recursive: true, force: true })
          fs.renameSync(tmp, dest)
        } catch (error) {
          if (oldTmp && fs.existsSync(oldTmp) && !fs.existsSync(dest)) {
            try { fs.renameSync(oldTmp, dest) } catch { /* ignore rollback failure */ }
          }
          throw error
        }
        if (oldTmp) { try { fs.rmSync(oldTmp, { recursive: true, force: true }) } catch { /* ignore */ } }
        const restored = store.getProject(targetId)
        appendLog({ kind: 'restore', backupId: manifest.backupId || input.backupId || '', source: file, mode, projectId: targetId, projectName: restored ? restored.name : targetName, preRestoreId: preRestore ? preRestore.backupId : null })
        return {
          ok: true, projectId: targetId, name: restored ? restored.name : targetName, mode,
          copied, preRestore: preRestore ? { backupId: preRestore.backupId, file: preRestore.file, bytes: preRestore.bytes } : null,
          manifest: { projectId: manifest.projectId, projectName: manifest.projectName, createdAt: manifest.createdAt, fileCount: manifest.fileCount },
        }
      } catch (error) {
        try { if (fs.existsSync(tmp)) fs.rmSync(tmp, { recursive: true, force: true }) } catch { /* ignore */ }
        throw error instanceof HttpError ? error : new HttpError(400, `恢复失败：${error && error.message ? error.message : error}`)
      }
    })
  }

  /* ── 异盘 / 云盘镜像 ── */

  function mirrorFile(srcFile, subdir = 'exports') {
    const settings = readSettings()
    const dir = settings.externalDir
    if (!dir) return { ok: true, skipped: true }
    const targetDir = path.join(externalRoot(dir), subdir)
    const target = path.join(targetDir, path.basename(srcFile))
    try {
      if (!externalAvailable(dir)) throw new Error('备份目录不存在或不可写')
      fs.mkdirSync(targetDir, { recursive: true })
      const tmp = `${target}.tmp-${process.pid}`
      fs.copyFileSync(srcFile, tmp)
      fs.renameSync(tmp, target)
      updateMirrorState({ lastMirrorAt: nowIso(), lastMirrorError: null, lastMirrorFile: target })
      appendLog({ kind: 'mirror', file: target, bytes: (() => { try { return fs.statSync(target).size } catch { return 0 } })() })
      return { ok: true, target }
    } catch (error) {
      const message = error && error.message ? error.message : String(error)
      try { updateMirrorState({ lastMirrorError: message }) } catch { /* ignore */ }
      try { appendLog({ kind: 'mirror-error', file: target, error: message }) } catch { /* ignore */ }
      return { ok: false, error: message }
    }
  }

  /** 把每个项目最新的手动导出包与最新自动包镜像到异盘目录；失败不抛到写路径，结果给面板。 */
  function mirrorLatest() {
    const settings = readSettings()
    if (!settings.externalDir) {
      const err = new HttpError(400, '尚未设置异盘 / 云盘备份目录')
      err.code = 'EXTERNAL_DIR_NOT_SET'
      throw err
    }
    const exportsFiles = findPackageFiles(exportsRoot).sort((a, b) => b.mtimeMs - a.mtimeMs)
    const latestExportByProject = new Map()
    for (const item of exportsFiles) {
      try {
        let m
        if (isEncryptedFileName(item.file)) {
          // 加密包只读外层元数据即可判断所属项目，镜像原样复制密文文件
          const env = JSON.parse(fs.readFileSync(item.file, 'utf8'))
          m = env && env.format === 'wd-backup-encrypted' ? { projectId: env.projectId } : null
        } else {
          const entries = parseZip(fs.readFileSync(item.file))
          m = JSON.parse((entries.find(e => e.name === 'manifest.json') || { data: Buffer.from('{}') }).data.toString('utf8'))
        }
        if (m && m.projectId && !latestExportByProject.has(m.projectId)) latestExportByProject.set(m.projectId, item.file)
      } catch { /* skip broken */ }
    }
    const toCopy = [...latestExportByProject.values()].map(f => [f, 'exports'])
    // 自动包
    let autoDirs = []
    try { autoDirs = fs.readdirSync(autoRoot, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => path.join(autoRoot, d.name)) } catch { /* ignore */ }
    for (const dir of autoDirs) {
      const files = findPackageFiles(dir).sort((a, b) => b.mtimeMs - a.mtimeMs)
      if (files[0]) toCopy.push([files[0].file, 'auto'])
    }
    if (!toCopy.length) return { ok: true, copied: 0, failed: 0, errors: [] }
    let copied = 0
    const errors = []
    for (const [file, subdir] of toCopy) {
      const r = mirrorFile(file, subdir)
      if (r && r.ok && !r.skipped) copied++
      else if (r && !r.ok) errors.push(r.error)
    }
    return { ok: errors.length === 0, copied, failed: errors.length, errors }
  }

  /* ── 自动滚动备份 ── */

  function readAutoState() {
    const raw = readJsonDirect(autoStateFile, {})
    return raw && typeof raw === 'object' ? { lastCheckAt: raw.lastCheckAt || null, projects: raw.projects && typeof raw.projects === 'object' ? raw.projects : {} } : { lastCheckAt: null, projects: {} }
  }

  function writeAutoState(state) {
    writeJsonDirect(autoStateFile, state)
  }

  /** 自动包保留策略：至少保留最近 keepRecent 份；每天最后一份保留 keepDays 天；重要项目可由调用方传入更长的 keepDays。 */
  function pruneAutoDir(dir, now, keepDays = AUTO_KEEP_DAYS, keepRecent = AUTO_KEEP_RECENT) {
    let files = []
    try { files = fs.readdirSync(dir).filter(n => n.endsWith('.wdbackup.zip') || n.endsWith('.wdbackup.enc')).map(n => { const p = path.join(dir, n); const st = fs.statSync(p); return { name: n, path: p, mtimeMs: st.mtimeMs } }).sort((a, b) => b.mtimeMs - a.mtimeMs) } catch { return }
    if (files.length <= keepRecent) return
    const keep = new Set(files.slice(0, keepRecent).map(f => f.name))
    const dayOf = ms => new Date(ms).toISOString().slice(0, 10)
    const latestPerDay = new Map()
    for (const f of files) {
      const d = dayOf(f.mtimeMs)
      if (!latestPerDay.has(d)) latestPerDay.set(d, f.name)
    }
    const wantDays = new Set()
    for (let i = 0; i < keepDays; i++) wantDays.add(dayOf(now - i * 86400000))
    for (const d of wantDays) if (latestPerDay.has(d)) keep.add(latestPerDay.get(d))
    for (const f of files) if (!keep.has(f.name)) { try { fs.unlinkSync(f.path) } catch { /* ignore */ } }
  }

  /**
   * 自动备份检查（默认 30 分钟一次；每个项目内容有变化且距上次 ≥1 小时才打一份，保留 24 + 14 天每日）。
   * 自动包只含文本数据（不含 files/ 原件）以控制体积；完整原件靠手动导出与异盘镜像。
   */
  function runAutoBackup(opts = {}) {
    return withBusy(() => {
      const force = opts.force === true
      const now = typeof opts.now === 'number' ? opts.now : Date.now()
      const settings = readSettings()
      if (!settings.autoBackup && !force) return { skipped: true, reason: 'autoBackup 已关闭', checked: 0, created: [] }
      const state = readAutoState()
      if (!force && state.lastCheckAt) {
        const last = Date.parse(state.lastCheckAt)
        if (!Number.isNaN(last) && now - last < AUTO_CHECK_INTERVAL_MS) return { skipped: true, reason: '距离上次检查不足 30 分钟', checked: 0, created: [] }
      }
      state.lastCheckAt = new Date(now).toISOString()
      const created = []
      const errors = []
      let checked = 0
      for (const project of store.listProjects()) {
        checked++
        const prev = state.projects[project.id] || {}
        let fp
        try { fp = fingerprintProject(store.dirOf(project.id)) } catch (error) {
          state.projects[project.id] = { ...prev, error: error.message || String(error), lastAttemptAt: nowIso() }
          errors.push({ projectId: project.id, error: error.message || String(error) })
          continue
        }
        const changed = !prev.fingerprint || prev.fingerprint !== fp
        const lastAt = prev.backupAt ? Date.parse(prev.backupAt) : 0
        const due = !prev.backupAt || !lastAt || now - lastAt >= AUTO_MIN_INTERVAL_MS
        if (!changed || (!due && !force)) continue
        try {
          const dir = path.join(autoRoot, project.id)
          const pkg = createPackage(project, { kind: 'auto', destDir: dir, includeFiles: false })
          state.projects[project.id] = {
            fingerprint: fp,
            backupAt: new Date(now).toISOString(),
            backupId: pkg.backupId,
            file: pkg.file,
            mirror: pkg.mirror && pkg.mirror.ok === false ? { error: pkg.mirror.error } : null,
            error: null,
            lastAttemptAt: nowIso(),
          }
          created.push({ projectId: project.id, projectName: project.name, backupId: pkg.backupId, file: pkg.file, bytes: pkg.bytes })
          pruneAutoDir(dir, now, project.important ? settings.importantKeepDays : settings.autoKeepDays, settings.autoKeepRecent)
          if (pkg.mirror && pkg.mirror.ok === false) errors.push({ projectId: project.id, error: `异盘镜像失败：${pkg.mirror.error}` })
        } catch (error) {
          const message = error && error.message ? error.message : String(error)
          state.projects[project.id] = { ...prev, error: message, lastAttemptAt: nowIso() }
          errors.push({ projectId: project.id, error: message })
        }
      }
      writeAutoState(state)
      appendLog({ kind: 'auto-check', checked, created: created.length, errors: errors.length })
      return { ok: errors.length === 0, skipped: false, checked, created, errors, state }
    })
  }

  /** 写入后防抖调度：8 秒无写入再检查，不阻塞请求、不抛错。 */
  function scheduleAutoCheck() {
    if (busy > 0) return
    if (hookTimer) return
    hookTimer = setTimeout(() => {
      hookTimer = null
      try { runAutoBackup() } catch { /* 自动备份失败不能影响写作 */ }
    }, 8000)
    if (hookTimer.unref) hookTimer.unref()
  }

  function onStoreWrite() { scheduleAutoCheck() }

  /* ── pre-purge 快照 ── */

  function prePurge(items, meta = {}) {
    return withBusy(() => {
      const list = (Array.isArray(items) ? items : []).filter(x => x && x.path && fs.existsSync(x.path))
      const id = `pre-purge-${stampId()}`
      const dest = path.join(prePurgeRoot, id)
      const tmp = `${dest}.tmp-${process.pid}`
      fs.mkdirSync(prePurgeRoot, { recursive: true })
      try {
        fs.mkdirSync(tmp, { recursive: true })
        const manifestItems = []
        for (const item of list) {
          const rel = String(item.label || path.basename(item.path)).replace(/^\/+/, '').replace(/\.\./g, '_')
          const target = path.join(tmp, 'files', rel)
          fs.mkdirSync(path.dirname(target), { recursive: true })
          fs.cpSync(item.path, target, { recursive: true, dereference: false, preserveTimestamps: true })
          manifestItems.push({ label: rel, bytes: dirSize(target) })
        }
        const manifest = {
          format: 'wd-pre-purge', version: 1, id, createdAt: nowIso(), ...meta,
          items: manifestItems, totalBytes: manifestItems.reduce((n, x) => n + x.bytes, 0),
        }
        store.writeJson(path.join(tmp, 'manifest.json'), manifest)
        fs.renameSync(tmp, dest)
        appendLog({ kind: 'pre-purge', id, path: dest, summary: meta.summary || '', itemCount: manifestItems.length, bytes: manifest.totalBytes })
        pruneDirs(prePurgeRoot, PRE_PURGE_KEEP)
        return { id, path: dest, at: manifest.createdAt, bytes: manifest.totalBytes, itemCount: manifestItems.length }
      } catch (error) {
        try { fs.rmSync(tmp, { recursive: true, force: true }) } catch { /* ignore */ }
        throw error
      }
    })
  }

  /* ── 列包 / 状态 ── */

  function describePackage(item, kind) {
    let manifest = null
    const encrypted = isEncryptedFileName(item.name)
    if (encrypted) {
      // 加密包不解密（列表展示不等同于校验），只读取外层明文元数据，不接触正文
      try {
        const env = JSON.parse(fs.readFileSync(item.file, 'utf8'))
        if (env && env.format === 'wd-backup-encrypted') {
          return {
            backupId: item.backupId, fileName: item.name, file: item.file, bytes: item.bytes, kind,
            createdAt: env.createdAt || item.mtime, projectId: env.projectId || null, projectName: env.projectName || null,
            includeFiles: null, fileCount: null, version: null, encrypted: true, cipher: env.cipher || 'aes-256-gcm',
          }
        }
      } catch { /* 损坏的加密包仍列出，校验/恢复时报错 */ }
    }
    try {
      const entries = parseZip(fs.readFileSync(item.file))
      const m = entries.find(e => e.name === 'manifest.json')
      if (m) manifest = JSON.parse(m.data.toString('utf8'))
    } catch { /* 损坏包在列表里仍显示，校验时会报错 */ }
    return {
      backupId: item.backupId, fileName: item.name, file: item.file, bytes: item.bytes, kind,
      createdAt: manifest && manifest.createdAt ? manifest.createdAt : item.mtime,
      projectId: manifest && manifest.projectId || null,
      projectName: manifest && manifest.projectName || null,
      includeFiles: manifest ? manifest.includeFiles !== false : null,
      fileCount: manifest && manifest.fileCount || null,
      version: manifest && manifest.version || null,
      encrypted: encrypted || !!(manifest && manifest.encrypted),
    }
  }

  function listPackages() {
    const settings = readSettings()
    const exportsList = findPackageFiles(exportsRoot).sort((a, b) => b.mtimeMs - a.mtimeMs).slice(0, 12).map(x => describePackage(x, 'manual'))
    const autoList = []
    let dirs = []
    try { dirs = fs.readdirSync(autoRoot, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => path.join(autoRoot, d.name)) } catch { /* ignore */ }
    for (const dir of dirs) {
      for (const x of findPackageFiles(dir).sort((a, b) => b.mtimeMs - a.mtimeMs).slice(0, 2)) autoList.push(describePackage(x, 'auto'))
    }
    autoList.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    const preRestore = findPackageFiles(preRestoreRoot).sort((a, b) => b.mtimeMs - a.mtimeMs).slice(0, 5).map(x => describePackage(x, 'pre-restore'))
    let external = []
    if (settings.externalDir && fs.existsSync(externalRoot(settings.externalDir))) {
      external = findPackageFiles(externalRoot(settings.externalDir), { recursive: true, maxDepth: 3 }).sort((a, b) => b.mtimeMs - a.mtimeMs).slice(0, 8).map(x => describePackage(x, 'external'))
    }
    return { exports: exportsList, auto: autoList, preRestore, external }
  }

  function autoInfo() {
    const state = readAutoState()
    let count = 0
    let bytes = 0
    try {
      const dirs = fs.readdirSync(autoRoot, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => path.join(autoRoot, d.name))
      for (const dir of dirs) {
        const files = findPackageFiles(dir)
        count += files.length
        bytes += files.reduce((n, f) => n + f.bytes, 0)
      }
    } catch { /* ignore */ }
    return { lastCheckAt: state.lastCheckAt, projects: state.projects, count, bytes }
  }

  function status(trashStats = null) {
    const log = readLog()
    const lastManual = [...log].reverse().find(x => x.kind === 'manual-export')
    const lastAuto = [...log].reverse().find(x => x.kind === 'auto')
    const lastPre = [...log].reverse().find(x => x.kind === 'pre-purge')
    const exports = (() => {
      try { return fs.readdirSync(exportsRoot).filter(f => f.endsWith('.wdbackup.zip') || f.endsWith('.wdbackup.enc')).map(name => {
        const full = path.join(exportsRoot, name)
        try { const st = fs.statSync(full); return { name, bytes: st.size, mtime: st.mtime.toISOString() } } catch { return null }
      }).filter(Boolean).sort((a, b) => b.mtime.localeCompare(a.mtime)) } catch { return [] }
    })()
    const prePurgers = (() => {
      try { return fs.readdirSync(prePurgeRoot, { withFileTypes: true }).filter(d => d.isDirectory() && !d.name.includes('.tmp-')).map(d => d.name).sort().reverse() } catch { return [] }
    })()
    const preRestore = (() => {
      try { return fs.readdirSync(preRestoreRoot).filter(f => f.endsWith('.wdbackup.zip') || f.endsWith('.wdbackup.enc')).sort().reverse() } catch { return [] }
    })()
    const prePurgeBytes = prePurgers.reduce((n, name) => n + dirSize(path.join(prePurgeRoot, name)), 0)
    let freeBytes = null
    try {
      const st = fs.statfsSync(dataDir)
      freeBytes = typeof st.bavail === 'number' && typeof st.bsize === 'number' ? st.bavail * st.bsize : null
    } catch { /* ignore */ }
    const trashBytes = trashStats && typeof trashStats.bytes === 'number' ? trashStats.bytes : 0
    const auto = autoInfo()
    const settings = settingsPublic()
    return {
      dataDir,
      backupsDir: backupsRoot,
      exportsDir: exportsRoot,
      prePurgeDir: prePurgeRoot,
      autoDir: autoRoot,
      totalBytes: dirSize(dataDir),
      trashBytes,
      trashCounts: trashStats ? trashStats.counts : null,
      freeBytes,
      lastBackupAt: lastManual ? lastManual.at : null,
      lastAutoAt: lastAuto ? lastAuto.at : null,
      lastPrePurgeAt: lastPre ? lastPre.at : null,
      lastPreRestoreAt: preRestore.length ? (() => { try { return fs.statSync(path.join(preRestoreRoot, preRestore[0])).mtime.toISOString() } catch { return null } })() : null,
      exportCount: exports.length,
      exportBytes: exports.reduce((n, x) => n + x.bytes, 0),
      autoCount: auto.count,
      autoBytes: auto.bytes,
      autoLastCheckAt: auto.lastCheckAt,
      prePurgeCount: prePurgers.length,
      prePurgeBytes,
      preRestoreCount: preRestore.length,
      recentExports: exports.slice(0, 5).map(x => ({ name: x.name, bytes: x.bytes, at: x.mtime })),
      recentPrePurger: prePurgers.slice(0, 5),
      settings: {
        externalDir: settings.externalDir, autoBackup: settings.autoBackup, includeFiles: settings.includeFiles,
        autoKeepRecent: settings.autoKeepRecent, autoKeepDays: settings.autoKeepDays, importantKeepDays: settings.importantKeepDays,
        healthReminder: settings.healthReminder, trashRetentionDays: settings.trashRetentionDays, encryptBackups: settings.encryptBackups,
      },
      external: settings.external,
      lastVerify: settings.lastVerify,
      log: log.slice(-12).reverse(),
    }
  }

  /** 备份健康检查（只读；首页提醒与数据面板共用）：异盘告警、自动备份失败项目、最近一次人工校验失败。 */
  function health() {
    const settings = readSettings()
    const pub = settingsPublic(settings)
    const base = { autoFailed: [], external: pub.external, lastVerify: pub.lastVerify }
    if (!settings.healthReminder) return { enabled: false, ok: true, level: 'ok', messages: [], ...base }
    const messages = []
    const autoFailed = []
    const state = readAutoState()
    for (const [projectId, info] of Object.entries(state.projects || {})) {
      if (info && info.error) {
        let name = projectId
        try { const p = store.getProject(projectId); if (p && p.name) name = p.name } catch { /* ignore */ }
        autoFailed.push({ projectId, projectName: name, error: info.error })
      }
    }
    if (autoFailed.length) messages.push(`自动备份失败 ${autoFailed.length} 个项目：${autoFailed.slice(0, 3).map(x => x.projectName).join('、')}`)
    if (pub.external.warning) messages.push(pub.external.warning)
    if (pub.lastVerify && pub.lastVerify.ok === false) messages.push(`最近一次备份校验失败${pub.lastVerify.file ? `（${path.basename(pub.lastVerify.file)}）` : ''}：${pub.lastVerify.error || '未知原因'}`)
    return { enabled: true, ok: messages.length === 0, level: messages.length ? 'warn' : 'ok', messages, ...base }
  }

  return {
    prePurge, quickBackupProject, createPackage, verifyPackage, restorePackage, resolvePackagePath,
    runAutoBackup, onStoreWrite, mirrorLatest, mirrorFile, recordVerify, health,
    saveSettings, readSettings, settingsPublic, listPackages, status,
    readLog, backupsRoot, exportsRoot, autoRoot, preRestoreRoot, prePurgeRoot,
  }
}