import fs from 'node:fs'
import path from 'node:path'
import { dirSize } from './util.js'
import { isEncryptedFileName, parseZip } from './backup-codec.js'

/** 备份列表、状态与健康检查（只读视图，不写盘）。 */
export function createBackupViews(env) {
  const {
    store, dataDir, backupsRoot, exportsRoot, prePurgeRoot, autoRoot, preRestoreRoot,
    readLog, readSettings, settingsPublic, settingsWarning, readAutoState, findPackageFiles,
  } = env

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
  return { exports: exportsList, auto: autoList, preRestore }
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
      autoBackup: settings.autoBackup, includeFiles: settings.includeFiles,
      autoKeepRecent: settings.autoKeepRecent, autoKeepDays: settings.autoKeepDays, importantKeepDays: settings.importantKeepDays,
      healthReminder: settings.healthReminder, trashRetentionDays: settings.trashRetentionDays, encryptBackups: settings.encryptBackups,
      aiTone: settings.aiTone, aiTerminology: settings.aiTerminology, aiRetainChats: settings.aiRetainChats,
      embeddingEnabled: settings.embeddingEnabled, embeddingEndpoint: settings.embeddingEndpoint, embeddingModel: settings.embeddingModel,
    },
    lastVerify: settings.lastVerify,
    log: log.slice(-12).reverse(),
  }
}

/** 本地备份健康检查（只读；首页提醒与数据面板共用）：设置文件损坏隔离、自动备份失败项目、最近一次人工校验失败。Git 远端健康由 git-backup.js 合并。 */
function health() {
  const settings = readSettings()
  const pub = settingsPublic(settings)
  const base = { autoFailed: [], lastVerify: pub.lastVerify }
  if (!settings.healthReminder) return { enabled: false, ok: true, level: 'ok', messages: [], ...base }
  const messages = []
  const corrupt = typeof settingsWarning === 'function' ? settingsWarning() : null
  if (corrupt) {
    messages.push(corrupt.backupPath
      ? `备份设置文件损坏（${corrupt.fileName}），原文件已隔离为 ${path.basename(corrupt.backupPath)}，当前按默认设置运行；重新保存备份设置后清除此提醒`
      : `备份设置文件无法读取（${corrupt.fileName}），当前按默认设置运行；请检查文件权限`)
  }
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
  if (pub.lastVerify && pub.lastVerify.ok === false) messages.push(`最近一次备份校验失败${pub.lastVerify.file ? `（${path.basename(pub.lastVerify.file)}）` : ''}：${pub.lastVerify.error || '未知原因'}`)
  return { enabled: true, ok: messages.length === 0, level: messages.length ? 'warn' : 'ok', messages, ...base }
}

  return { listPackages, status, health }
}
