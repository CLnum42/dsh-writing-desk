import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { randomBytes } from 'node:crypto'

/**
 * 本地备份服务（P0 第一版）：
 *  - pre-purge：清空回收站 / 单条永久删除前的目录快照（先写 tmp 再 rename，失败不产生半成品）
 *  - quickBackupProject：把单个项目目录打成可下载 / 可解压的 .wdbackup.zip（store 模式，无外部依赖）
 *  - status：数据目录、回收站、备份日志与磁盘余量统计
 *
 * 完整的备份包格式（manifest + SHA-256 + 校验 / 恢复）在 P1 继续扩展，这里先保证「删之前有东西可找回」。
 */

const SAFE_ID = /^[\w.-]+$/
const PRE_PURGE_KEEP = 5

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

/* ── 最小 ZIP 写入器（store 模式；只依赖 node:zlib 之外的标准能力，不引入原生依赖） ── */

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
    local.writeUInt16LE(0x0800, 6) // UTF-8 文件名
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

function collectFiles(root, base = '') {
  const out = []
  let entries = []
  try { entries = fs.readdirSync(root, { withFileTypes: true }) } catch { return out }
  entries.sort((a, b) => a.name.localeCompare(b.name))
  for (const entry of entries) {
    // 跳过临时文件与正在进行的写入残留
    if (entry.name.includes('.tmp-')) continue
    const full = path.join(root, entry.name)
    const rel = base ? `${base}/${entry.name}` : entry.name
    if (entry.isDirectory()) out.push(...collectFiles(full, rel))
    else if (entry.isFile()) {
      try {
        const st = fs.statSync(full)
        out.push({ name: rel, data: fs.readFileSync(full), mtime: st.mtime })
      } catch { /* 单个文件读失败不阻塞整包 */ }
    }
  }
  return out
}

export function createBackupService(store) {
  const dataDir = store.dataDir
  const backupsRoot = path.join(dataDir, 'backups')
  const prePurgeRoot = path.join(backupsRoot, 'pre-purge')
  const exportsRoot = path.join(backupsRoot, 'exports')
  const logFile = path.join(backupsRoot, 'backup-log.json')
  fs.mkdirSync(backupsRoot, { recursive: true })

  function readLog() {
    try {
      const raw = store.readJson(logFile, [])
      return Array.isArray(raw) ? raw : []
    } catch { return [] }
  }

  function appendLog(entry) {
    const list = readLog()
    list.push({ at: new Date().toISOString(), ...entry })
    try { store.writeJson(logFile, list.slice(-100)) } catch { /* 日志失败不影响备份本体 */ }
    return entry
  }

  function pruneDirs(root, keep) {
    let dirs = []
    try { dirs = fs.readdirSync(root, { withFileTypes: true }).filter(d => d.isDirectory() && !d.name.includes('.tmp-')).map(d => d.name).sort() } catch { return }
    for (const old of dirs.slice(0, Math.max(0, dirs.length - keep))) {
      try { fs.rmSync(path.join(root, old), { recursive: true, force: true }) } catch { /* ignore */ }
    }
  }

  /**
   * 永久删除前的快照。items: [{ label, path }]，label 用于在快照里保留来源结构；
   * 任何复制失败都会删除半成品并抛出，让调用方中止删除。
   */
  function prePurge(items, meta = {}) {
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
        format: 'wd-pre-purge',
        version: 1,
        id,
        createdAt: new Date().toISOString(),
        ...meta,
        items: manifestItems,
        totalBytes: manifestItems.reduce((n, x) => n + x.bytes, 0),
      }
      store.writeJson(path.join(tmp, 'manifest.json'), manifest)
      fs.renameSync(tmp, dest)
      const logEntry = appendLog({ kind: 'pre-purge', id, path: dest, summary: meta.summary || '', itemCount: manifestItems.length, bytes: manifest.totalBytes })
      pruneDirs(prePurgeRoot, PRE_PURGE_KEEP)
      return { id, path: dest, at: manifest.createdAt, bytes: manifest.totalBytes, itemCount: manifestItems.length, logEntry }
    } catch (error) {
      try { fs.rmSync(tmp, { recursive: true, force: true }) } catch { /* ignore */ }
      throw error
    }
  }

  /** 把一个项目目录打成 .wdbackup.zip（P0 快速备份；P1 会升级为带校验清单的正式格式）。 */
  function quickBackupProject(project) {
    if (!project || !project.id || !SAFE_ID.test(project.id)) throw new Error('无效的项目')
    const projectDir = store.dirOf(project.id)
    if (!fs.existsSync(projectDir)) throw new Error('项目目录不存在')
    const now = new Date()
    const id = `export-${stampId(now)}`
    const filename = `${safeFilePart(project.name)}_${id}.wdbackup.zip`
    fs.mkdirSync(exportsRoot, { recursive: true })
    const dest = path.join(exportsRoot, filename)
    const tmp = `${dest}.tmp-${process.pid}`
    try {
      const files = collectFiles(projectDir)
      const manifest = {
        format: 'wd-backup',
        version: 0.1,
        projectId: project.id,
        projectName: project.name || '未命名项目',
        createdAt: now.toISOString(),
        fileCount: files.length,
        note: 'P0 快速备份：项目目录完整副本（不含校验清单，恢复功能在 P1 提供）',
      }
      const entries = [{ name: 'manifest.json', data: JSON.stringify(manifest, null, 2), mtime: now }, ...files]
      const zip = buildZip(entries)
      fs.writeFileSync(tmp, zip)
      fs.renameSync(tmp, dest)
      const stat = fs.statSync(dest)
      appendLog({ kind: 'manual-export', id, projectId: project.id, projectName: project.name || '未命名项目', file: dest, bytes: stat.size, fileCount: files.length })
      return { id, projectId: project.id, projectName: project.name || '未命名项目', file: dest, fileName: filename, bytes: stat.size, fileCount: files.length, createdAt: manifest.createdAt }
    } catch (error) {
      try { fs.unlinkSync(tmp) } catch { /* ignore */ }
      throw error
    }
  }

  function status(trashStats = null) {
    const log = readLog()
    const lastManual = [...log].reverse().find(x => x.kind === 'manual-export')
    const lastPre = [...log].reverse().find(x => x.kind === 'pre-purge')
    const exports = (() => {
      try { return fs.readdirSync(exportsRoot).filter(f => f.endsWith('.wdbackup.zip')).map(name => {
        const full = path.join(exportsRoot, name)
        try { const st = fs.statSync(full); return { name, bytes: st.size, mtime: st.mtime.toISOString() } } catch { return null }
      }).filter(Boolean).sort((a, b) => b.mtime.localeCompare(a.mtime)) } catch { return [] }
    })()
    const prePurgers = (() => {
      try { return fs.readdirSync(prePurgeRoot, { withFileTypes: true }).filter(d => d.isDirectory() && !d.name.includes('.tmp-')).map(d => d.name).sort().reverse() } catch { return [] }
    })()
    const prePurgeBytes = prePurgers.reduce((n, name) => n + dirSize(path.join(prePurgeRoot, name)), 0)
    let freeBytes = null
    try {
      const st = fs.statfsSync(dataDir)
      freeBytes = typeof st.bavail === 'number' && typeof st.bsize === 'number' ? st.bavail * st.bsize : null
    } catch { /* ignore */ }
    const trashBytes = trashStats && typeof trashStats.bytes === 'number' ? trashStats.bytes : 0
    return {
      dataDir,
      backupsDir: backupsRoot,
      exportsDir: exportsRoot,
      prePurgeDir: prePurgeRoot,
      totalBytes: dirSize(dataDir),
      trashBytes,
      trashCounts: trashStats ? trashStats.counts : null,
      freeBytes,
      lastBackupAt: lastManual ? lastManual.at : null,
      lastPrePurgeAt: lastPre ? lastPre.at : null,
      exportCount: exports.length,
      exportBytes: exports.reduce((n, x) => n + x.bytes, 0),
      prePurgeCount: prePurgers.length,
      prePurgeBytes,
      recentExports: exports.slice(0, 5).map(x => ({ name: x.name, bytes: x.bytes, at: x.mtime })),
      recentPrePurger: prePurgers.slice(0, 5),
      log: log.slice(-10).reverse(),
    }
  }

  return { prePurge, quickBackupProject, status, readLog, backupsRoot, exportsRoot, prePurgeRoot }
}