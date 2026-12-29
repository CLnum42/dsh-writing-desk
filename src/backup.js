import fs from 'node:fs'
import path from 'node:path'
import { createHash, randomBytes } from 'node:crypto'
import { HttpError } from './http.js'
import {
  SAFE_ID, PRE_PURGE_KEEP, AUTO_KEEP_RECENT, AUTO_KEEP_DAYS, AUTO_CHECK_INTERVAL_MS, AUTO_MIN_INTERVAL_MS,
  ENC_EXT, ZIP_EXT, stampId, safeFilePart, nowIso, sha256,
  buildZip, parseZip, validatePassword, isEncryptedFileName, isEncryptedBackupBuffer,
  encryptZipBuffer, decryptEnvelopeBuffer, collectProjectFiles, fingerprintProject, safeEntryName,
} from './backup-codec.js'
import { readJsonQuarantined, writeJsonAtomic } from './json-file.js'
import { readJsonAllowCorrupt } from './util.js'
import { createBackupSettings } from './backup-settings.js'
import { createBackupViews } from './backup-views.js'

/**
 * 备份服务（P1）：设置、完整备份包、自动滚动备份、pre-purge 快照；
 * ZIP/加密编解码在 backup-codec.js，只读列表 / 状态 / 健康视图在 backup-views.js。
 */
export function createBackupService(store) {
  const dataDir = store.dataDir
  const backupsRoot = path.join(dataDir, 'backups')
  const prePurgeRoot = path.join(backupsRoot, 'pre-purge')
  const exportsRoot = path.join(backupsRoot, 'exports')
  const autoRoot = path.join(backupsRoot, 'auto')
  const preRestoreRoot = path.join(backupsRoot, 'pre-restore')
  const logFile = path.join(backupsRoot, 'backup-log.json')
  const autoStateFile = path.join(autoRoot, 'state.json')
  const settingsFile = path.join(dataDir, 'state', 'backup-settings.json')
  const legacySettingsFile = `${dataDir}.backup-settings.json`
  fs.mkdirSync(backupsRoot, { recursive: true })

  let busy = 0
  let hookTimer = null
  function withBusy(fn) {
    busy++
    try { return fn() } finally { busy-- }
  }

  function readLog() { const got = readJsonAllowCorrupt(() => store.readDataJson('backups/backup-log.json', []), []); return Array.isArray(got.value) ? got.value : [] } // 日志损坏时原文件已隔离为 .corrupt-*，本次按空日志继续

  function appendLog(entry) {
    return withBusy(() => {
      const list = readLog()
      list.push({ at: nowIso(), ...entry })
      try { store.writeDataJson('backups/backup-log.json', list.slice(-200)) } catch { /* 日志失败不影响本体 */ }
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

  /* ── 设置（<dataDir>/state/；兼容读取旧旁置文件，保存时写进 state/） ── */

  const settingsApi = createBackupSettings(settingsFile, legacySettingsFile)
  const { readSettings, writeSettings, recordVerify, saveSettings, settingsPublic } = settingsApi

  /* ── 完整备份包 ── */

  function createPackage(project, opts = {}) {
    return withBusy(() => {
      if (!project || !project.id || !SAFE_ID.test(project.id)) throw new Error('无效的项目')
      if (!store.projectDirExists(project.id)) throw new Error('项目目录不存在')
      const kind = opts.kind || 'manual'
      const includeFiles = opts.includeFiles !== false
      const destDir = opts.destDir || exportsRoot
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
      const files = collectProjectFiles(store, project.id, { includeFiles })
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
        note: (encrypted ? '加密项目备份：需要口令才能校验或恢复（scrypt + AES-256-GCM）；忘记口令无法恢复。' : includeFiles ? '完整项目备份：含笔记、章节、版本、文献覆盖与上传资料原件；逐文件 SHA-256 见 files；本地自动修订历史 .history 与导出副本 exports 不随包导出' : '项目文本备份：含笔记、章节、版本、文献覆盖与资料元数据/提取文字，不含 files/ 下上传原件；本地自动修订历史 .history 与导出副本 exports 不随包导出'),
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
        return info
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
      if (f && path.isAbsolute(f)) {
        try {
          const rel = path.relative(fs.realpathSync(backupsRoot), fs.realpathSync(f))
          if (!rel || rel.startsWith('..') || path.isAbsolute(rel) || !fs.statSync(f).isFile()) return ''
          return path.resolve(f)
        } catch { return '' }
      }
    }
    const backupId = String(input.backupId || '').trim()
    if (!backupId || backupId.length > 200 || /[\/\\\u0000-\u001f]/.test(backupId) || backupId.includes('..')) return ''
    const dirs = [exportsRoot, preRestoreRoot, autoRoot]
    for (const dir of dirs) {
      const hit = findPackageFiles(dir, { recursive: true, maxDepth: 2 }).find(x => x.backupId === backupId || x.name.includes(backupId))
      if (hit) return hit.file
    }
    return ''
  }

  /**
   * 恢复备份包。默认 copy：不覆盖任何现有数据；原项目还存在时生成新 ID 的「恢复副本」。
   * overwrite：先自动写 pre-restore 包，且必须 confirmName 与现有项目名（或清单项目名）一致。
   */
  function restorePackage(input = {}) {
    busy++; return store.withExclusive(() => { // 与项目写入/Git 目录换位互斥，在途写入不落进被替换的旧目录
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
      const tmpRel = `.restore-tmp-${stampId()}`
      store.ensureDataDir(tmpRel)
      try {
        for (const entry of entries) {
          if (entry.name === 'manifest.json') continue
          const safe = safeEntryName(entry.name)
          store.writeDataFile(`${tmpRel}/${safe}`, entry.data)
        }
        const projRel = `${tmpRel}/project.json`
        if (!store.dataExists(projRel)) throw new HttpError(400, '备份包缺少 project.json，无法恢复')
        const gotProject = readJsonAllowCorrupt(() => store.readDataJson(projRel, null))
        if (gotProject.corrupt) { const err = new HttpError(400, '备份包里的 project.json 已损坏，已中止恢复'); err.code = 'BACKUP_INVALID'; throw err }
        const project = gotProject.value
        if (!project || project.id !== manifest.projectId) throw new HttpError(400, '备份里的 project.json 与清单项目 ID 不一致')
        const existing = store.getProject(manifest.projectId)
        let targetId = manifest.projectId
        let targetName = project.name || manifest.projectName || '恢复的项目'
        let preRestore = null
        let copied = false
        let targetFolder = ''
        if (mode === 'overwrite') {
          if (existing) {
            if (existing.archivedAt) { const err = new HttpError(409, '项目已归档，当前为只读；取消归档后才能覆盖恢复'); err.code = 'PROJECT_ARCHIVED'; throw err }
            const given = typeof input.confirmName === 'string' ? input.confirmName.trim() : ''
            if (!given || (given !== String(existing.name || '').trim() && given !== String(manifest.projectName || '').trim())) {
              const err = new HttpError(400, '覆盖恢复需要输入原项目名确认')
              err.code = 'CONFIRM_NAME_REQUIRED'
              throw err
            }
            preRestore = createPackage(existing, { kind: 'pre-restore', destDir: preRestoreRoot, includeFiles: true })
            targetFolder = store.projectFolder(manifest.projectId)
          }
        } else {
          if (existing) {
            do { targetId = `p_${Date.now().toString(36)}${randomBytes(2).toString('hex')}` } while (store.hasProjectId(targetId))
            const baseName = project.name || manifest.projectName || '恢复的项目'
            targetName = `${baseName}（恢复副本）`
            copied = true
            project.id = targetId
            project.name = targetName
            project.updatedAt = nowIso()
            project.important = false
            project.archivedAt = null
            store.writeDataJson(projRel, project)
          }
        }
        if (!SAFE_ID.test(targetId)) throw new HttpError(400, '恢复目标项目 ID 无效')
        if (!targetFolder) targetFolder = store.allocateProjectFolderName(targetName)
        const destRel = `projects/${targetFolder}`
        const oldTmpRel = existing && mode === 'overwrite' ? `projects/.replacing-${targetId}-${stampId()}` : null
        if (existing && mode === 'overwrite') store.moveDataFile(destRel, oldTmpRel)
        try {
          store.moveDataFile(tmpRel, destRel)
          store.registerProjectFolder(targetId, targetFolder)
        } catch (error) {
          if (oldTmpRel && store.dataExists(oldTmpRel) && !store.dataExists(destRel)) {
            try { store.moveDataFile(oldTmpRel, destRel) } catch { /* ignore rollback failure */ }
          }
          throw error
        }
        if (oldTmpRel) { try { store.removeDataFile(oldTmpRel, { recursive: true }) } catch { /* ignore */ } }
        const restored = store.getProject(targetId)
        appendLog({ kind: 'restore', backupId: manifest.backupId || input.backupId || '', source: file, mode, projectId: targetId, projectName: restored ? restored.name : targetName, preRestoreId: preRestore ? preRestore.backupId : null })
        return {
          ok: true, projectId: targetId, name: restored ? restored.name : targetName, mode,
          copied, preRestore: preRestore ? { backupId: preRestore.backupId, file: preRestore.file, bytes: preRestore.bytes } : null,
          manifest: { projectId: manifest.projectId, projectName: manifest.projectName, createdAt: manifest.createdAt, fileCount: manifest.fileCount },
        }
      } catch (error) {
        try { if (store.dataExists(tmpRel)) store.removeDataFile(tmpRel, { recursive: true }) } catch { /* ignore */ }
        throw error instanceof HttpError ? error : new HttpError(400, `恢复失败：${error && error.message ? error.message : error}`)
      }
    }).finally(() => { busy-- })
  }

  /* ── 自动滚动备份 ── */

  function readAutoState() {
    const raw = readJsonQuarantined(autoStateFile, {}).value
    return raw && typeof raw === 'object' ? { lastCheckAt: raw.lastCheckAt || null, projects: raw.projects && typeof raw.projects === 'object' ? raw.projects : {} } : { lastCheckAt: null, projects: {} }
  }

  function writeAutoState(state) {
    writeJsonAtomic(autoStateFile, state)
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
   * 自动包只含文本数据（不含 files/ 原件）以控制体积；完整原件靠手动导出、Git/GitHub 云备份与整目录副本。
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
        try { fp = fingerprintProject(store, project.id) } catch (error) {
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
            error: null,
            lastAttemptAt: nowIso(),
          }
          created.push({ projectId: project.id, projectName: project.name, backupId: pkg.backupId, file: pkg.file, bytes: pkg.bytes })
          pruneAutoDir(dir, now, project.important ? settings.importantKeepDays : settings.autoKeepDays, settings.autoKeepRecent)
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

  function dispose() { if (hookTimer) { try { clearTimeout(hookTimer) } catch { /* ignore */ } hookTimer = null } }

  /* ── pre-purge 快照 ── */

  function prePurge(items, meta = {}) {
    return withBusy(() => {
      const list = (Array.isArray(items) ? items : []).filter(x => x && x.rel && store.dataExists(x.rel))
      const id = `pre-purge-${stampId()}`
      const destRel = `backups/pre-purge/${id}`
      const tmpRel = `${destRel}.tmp-${process.pid}`
      store.ensureDataDir('backups/pre-purge')
      try {
        store.ensureDataDir(tmpRel)
        const manifestItems = []
        for (const item of list) {
          const rel = String(item.label || item.rel).replace(/^\/+/, '').replace(/\.\./g, '_')
          const targetRel = `${tmpRel}/files/${rel}`
          store.copyDataFile(item.rel, targetRel, { recursive: true, preserveTimestamps: true })
          manifestItems.push({ label: rel, bytes: store.dataDirSize(targetRel) })
        }
        const manifest = {
          format: 'wd-pre-purge', version: 1, id, createdAt: nowIso(), ...meta,
          items: manifestItems, totalBytes: manifestItems.reduce((n, x) => n + x.bytes, 0),
        }
        store.writeDataJson(`${tmpRel}/manifest.json`, manifest)
        store.moveDataFile(tmpRel, destRel)
        const dest = store.dataPath(destRel)
        appendLog({ kind: 'pre-purge', id, path: dest, summary: meta.summary || '', itemCount: manifestItems.length, bytes: manifest.totalBytes })
        pruneDirs(prePurgeRoot, PRE_PURGE_KEEP)
        return { id, path: dest, at: manifest.createdAt, bytes: manifest.totalBytes, itemCount: manifestItems.length }
      } catch (error) {
        try { store.removeDataFile(tmpRel, { recursive: true }) } catch { /* ignore */ }
        throw error
      }
    })
  }

  const { listPackages, status, health } = createBackupViews({
    store, dataDir, backupsRoot, exportsRoot, prePurgeRoot, autoRoot, preRestoreRoot,
    readLog, readSettings, settingsPublic, settingsWarning: settingsApi.settingsWarning, readAutoState, findPackageFiles,
  })

  return {
    prePurge, quickBackupProject, createPackage, verifyPackage, restorePackage, resolvePackagePath,
    runAutoBackup, onStoreWrite, dispose, recordVerify, health,
    saveSettings, readSettings, settingsPublic, listPackages, status,
    readLog, backupsRoot, exportsRoot, autoRoot, preRestoreRoot, prePurgeRoot,
  }
}
