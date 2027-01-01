/**
 * 数据目录位置服务：解析（环境变量 → 插件配置 → 指针文件 → 默认）、首次设置、更改位置（切换 / 迁移）、
 * 回退旧位置、清理残留、重试。文件系统助手在 data-location-fs.js；路由与界面通过 api/location.js 调用。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { HttpError } from './http.js'
import { writeJsonAtomic } from './json-file.js'
import {
  MIGRATING_MARKER, MIGRATION_APP_ID, defaultDataDir, locationPointerPath, readPointerFile, writePointerFile,
  expandUserPath, isInside, inspectDataDir, dirLooksWritingDesk, dirIsEmpty, readMigratingMarker,
  cleanupMarkerTarget, collectTreeStats, copyTree, freeBytesAt, verifyCopiedTree, syncRootRisk,
} from './data-location-fs.js'

const SOURCE_LABELS = { env: '环境变量', config: '插件配置', pointer: '设置中选定', default: '默认位置' }

/** 解析生效的数据目录：环境变量 → 插件配置 → 指针文件 → 默认位置。 */
export function resolveDataLocation(opts = {}) {
  const envDir = opts.envDataDir !== undefined ? opts.envDataDir : String(process.env.WRITING_DESK_DATA_DIR || '').trim()
  const pluginDir = String(opts.pluginConfigDataDir || '').trim()
  const pointerPath = opts.pointerPath || locationPointerPath()
  const pointer = readPointerFile(pointerPath)
  let dataDir = ''
  let source = 'default'
  if (envDir) { dataDir = path.resolve(envDir); source = 'env' }
  else if (pluginDir) { dataDir = path.resolve(pluginDir); source = 'config' }
  else if (pointer.exists && pointer.dataDir) { dataDir = path.resolve(pointer.dataDir); source = 'pointer' }
  else { dataDir = defaultDataDir(); source = 'default' }
  return {
    dataDir,
    source,
    sourceLabel: SOURCE_LABELS[source] || source,
    fixed: source === 'env' || source === 'config',
    pointerPath,
    previousDataDir: pointer.previousDataDir || '',
    pointerExists: pointer.exists,
    error: pointer.error && source !== 'env' && source !== 'config' ? pointer.error : '',
  }
}

/**
 * 位置服务：初始解析、首次设置、更改位置（切换 / 迁移）、回退旧位置、清理残留、重试。
 * deps: getStore/getBackup/getGit/setBlocked/finalizeReadOnly/attachStore
 */
export function createDataLocationService({ pluginConfigDataDir = '', deps = {} } = {}) {
  let setupNeeded = false
  let unavailableReason = ''
  let blockedState = null
  let migrationsRunning = false

  function currentStore() { return typeof deps.getStore === 'function' ? deps.getStore() : null }
  function resolve() { return resolveDataLocation({ pluginConfigDataDir }) }

  function init() {
    const r = resolve()
    if (r.error) {
      setupNeeded = false
      unavailableReason = r.error
      return { attach: false, needsSetup: false, reason: r.error, dataDir: r.dataDir }
    }
    if (r.source === 'env') {
      try { fs.mkdirSync(r.dataDir, { recursive: true }) } catch (error) {
        unavailableReason = `无法创建或访问数据目录：${error && error.message ? error.message : error}`
        return { attach: false, needsSetup: false, reason: unavailableReason, dataDir: r.dataDir }
      }
      setupNeeded = false
      unavailableReason = ''
      return { attach: true, dataDir: r.dataDir }
    }
    const insp = inspectDataDir(r.dataDir)
    if (insp.ok && insp.isDir) {
      setupNeeded = false
      unavailableReason = ''
      return { attach: true, dataDir: r.dataDir }
    }
    if (r.source === 'default' && !insp.exists) {
      setupNeeded = true
      unavailableReason = ''
      return { attach: false, needsSetup: true, dataDir: r.dataDir }
    }
    setupNeeded = false
    unavailableReason = insp.reason || '数据目录不可用'
    return { attach: false, needsSetup: false, reason: unavailableReason, dataDir: r.dataDir }
  }

  function markUnavailable(reason) {
    unavailableReason = String(reason || '数据目录不可用')
    setupNeeded = false
  }

  function info() {
    const r = resolve()
    const store = currentStore()
    const pointer = readPointerFile(r.pointerPath)
    const activeDataDir = store ? store.dataDir : ''
    const available = !!store
    const canChange = !!store && !r.fixed && !blockedState && !migrationsRunning
    const effectiveDir = activeDataDir || r.dataDir
    const syncRisk = syncRootRisk(effectiveDir)
    const gitRisk = (() => {
      try {
        if (!fs.existsSync(path.join(effectiveDir, '.git'))) return ''
        if (fs.existsSync(path.join(effectiveDir, 'state', 'git-settings.json'))) return ''
        return '此目录由其他 Git 仓库管理，写作台 Git 云备份可能与其互相干扰（不会自动改动）'
      } catch { return '' }
    })()
    return {
      dataDir: r.dataDir,
      activeDataDir,
      defaultDataDir: defaultDataDir(),
      source: r.source,
      sourceLabel: r.sourceLabel,
      fixed: r.fixed,
      pointerPath: r.pointerPath,
      previousDataDir: pointer.previousDataDir || '',
      needsSetup: !store && setupNeeded,
      available,
      reason: store ? '' : unavailableReason,
      readOnly: !!blockedState,
      readOnlyMode: blockedState ? blockedState.mode : '',
      readOnlyMessage: blockedState ? blockedState.message : '',
      canChange,
      canRevert: !!pointer.previousDataDir && fs.existsSync(path.join(pointer.previousDataDir, 'projects')),
      conflicts: store && typeof store.listFolderConflicts === 'function' ? store.listFolderConflicts() : [],
      syncRisk,
      gitRisk,
    }
  }

  async function attachOrThrow(dataDir) {
    if (typeof deps.attachStore !== 'function') throw new HttpError(500, '无法装配数据存储')
    await deps.attachStore(dataDir)
    setupNeeded = false
    unavailableReason = ''
  }

  async function setInitialLocation(body = {}) {
    if (currentStore()) throw new HttpError(409, '数据目录已在运行，请使用「更改位置」')
    const r = resolve()
    if (r.fixed) throw new HttpError(409, '数据目录当前由环境变量或插件配置固定，请在对应位置修改')
    const target = expandUserPath(body.dataDir)
    const risk = syncRootRisk(target)
    if (risk && body.confirmRisk !== true) throw new HttpError(409, `所选位置有同步风险：${risk}。确认仍要继续吗？`, 'DATA_DIR_SYNC_RISK')
    const pointerPath = r.pointerPath
    const oldRaw = (() => { try { return fs.readFileSync(pointerPath, 'utf8') } catch { return null } })()
    let mode = 'new'
    let createdByUs = false
    let st = null
    try { st = fs.statSync(target) } catch { st = null }
    if (st) {
      if (!st.isDirectory()) throw new HttpError(400, '所选路径不是文件夹')
      if (readMigratingMarker(target)) throw new HttpError(409, '所选文件夹是上次迁移中断的残留；请先在设置中清理或换一个位置', 'TARGET_INCOMPLETE')
      if (dirLooksWritingDesk(target)) mode = 'switch'
      else if (dirIsEmpty(target)) mode = 'new'
      else {
        const suggested = path.join(target, 'DSH写作台数据')
        throw new HttpError(400, `所选文件夹不是空文件夹，也不是写作台数据目录。可改用其中的子文件夹：${suggested}`, 'TARGET_NOT_EMPTY')
      }
    } else {
      const existingAncestor = (() => { let d = path.dirname(target); while (d && d !== path.dirname(d)) { if (fs.existsSync(d)) return d; d = path.dirname(d) } return os.homedir() })()
      try { fs.accessSync(existingAncestor, fs.constants.W_OK) } catch { throw new HttpError(400, '目标位置不可写，请换一个位置') }
      createdByUs = true
    }
    const insp = inspectDataDir(target)
    if (insp.exists && (!insp.isDir || !insp.ok)) throw new HttpError(400, insp.reason || '目标文件夹不可写')
    try { if (!st) fs.mkdirSync(target, { recursive: true }) } catch (error) { throw new HttpError(400, `无法创建目标文件夹：${error && error.message ? error.message : error}`) }
    try {
      writePointerFile(pointerPath, target, '')
      await attachOrThrow(target)
    } catch (error) {
      try {
        if (oldRaw === null) fs.rmSync(pointerPath, { force: true })
        else writeJsonAtomic(pointerPath, JSON.parse(oldRaw))
      } catch { /* ignore pointer restore failure */ }
      if (createdByUs) { try { fs.rmSync(target, { recursive: true, force: true }) } catch { /* ignore */ } }
      throw error instanceof HttpError ? error : new HttpError(500, `无法打开所选数据目录：${error && error.message ? error.message : error}`)
    }
    return { ok: true, mode, ...info() }
  }

  function classifyChangeTarget(raw, cur) {
    const target = expandUserPath(raw)
    if (target === path.resolve(cur)) throw new HttpError(400, '目标就是当前数据目录，无需更改')
    if (isInside(target, cur)) throw new HttpError(400, '目标不能是当前数据目录的子目录，也不能在项目文件夹内', 'TARGET_INVALID')
    if (isInside(cur, target)) throw new HttpError(400, '目标不能是当前数据目录的父目录或上级目录', 'TARGET_INVALID')
    let st = null
    try { st = fs.statSync(target) } catch { st = null }
    if (st) {
      if (!st.isDirectory()) throw new HttpError(400, '目标路径不是文件夹')
      if (readMigratingMarker(target)) throw new HttpError(409, '目标文件夹是上次迁移中断的残留；请先清理残留或换一个位置', 'TARGET_INCOMPLETE')
      if (dirLooksWritingDesk(target)) return { abs: target, mode: 'switch', exists: true, empty: false }
      if (!dirIsEmpty(target)) {
        const suggested = path.join(target, 'DSH写作台数据')
        throw new HttpError(400, `目标文件夹不是空文件夹，也不是写作台数据目录。可改用其中的子文件夹：${suggested}`, 'TARGET_NOT_EMPTY')
      }
      return { abs: target, mode: 'migrate', exists: true, empty: true }
    }
    const parent = (() => { let d = path.dirname(target); while (d && d !== path.dirname(d)) { if (fs.existsSync(d)) return d; d = path.dirname(d) } return os.homedir() })()
    try { fs.accessSync(parent, fs.constants.W_OK) } catch { throw new HttpError(400, '目标位置的上级目录不可写，请换一个位置') }
    return { abs: target, mode: 'migrate', exists: false, empty: true }
  }

  async function changeLocation(body = {}) {
    const store = currentStore()
    if (!store) throw new HttpError(409, '当前没有已打开的数据目录')
    if (blockedState || migrationsRunning) throw new HttpError(409, '数据目录正在切换或迁移中，请稍候')
    const r = resolve()
    if (r.fixed) throw new HttpError(409, '数据目录当前由环境变量或插件配置固定，请在对应位置修改', 'DATA_DIR_FIXED')
    const cur = store.dataDir
    const plan = classifyChangeTarget(body.dataDir, cur)
    const risk = syncRootRisk(plan.abs)
    if (risk && body.confirmRisk !== true) throw new HttpError(409, `所选位置有同步风险：${risk}。确认仍要继续吗？`, 'DATA_DIR_SYNC_RISK')
    if (plan.mode === 'switch') {
      writePointerFile(r.pointerPath, plan.abs, cur)
      blockedState = { mode: 'switched', message: '已切换到新位置，请重启 DSH 后继续使用（当前只读）' }
      deps.finalizeReadOnly?.('switched', blockedState.message)
      return { ok: true, mode: 'switched', dataDir: plan.abs, previousDataDir: cur, restartRequired: true, ...info() }
    }
    // 迁移复制：先做体量与空间预检
    const srcStats = collectTreeStats(cur)
    if (plan.exists) {
      const targetCheck = inspectDataDir(plan.abs)
      if (!targetCheck.isDir || !targetCheck.ok) throw new HttpError(400, targetCheck.reason || '目标文件夹不可写')
    }
    const free = freeBytesAt(plan.exists ? plan.abs : (path.dirname(plan.abs) || os.homedir()))
    if (free != null && free < srcStats.bytes * 1.05 + 10 * 1024 * 1024) {
      throw new HttpError(400, `目标磁盘剩余空间不足：需要约 ${Math.ceil(srcStats.bytes * 1.05 / 1048576)} MB，当前可用约 ${Math.floor(free / 1048576)} MB`, 'DISK_FULL')
    }
    migrationsRunning = true
    blockedState = { mode: 'migrating', message: '正在迁移数据目录，请稍候（迁移期间暂停写入）' }
    deps.setBlocked?.(blockedState)
    const createdRoot = !plan.exists
    try {
      deps.getBackup?.()?.dispose?.()
      deps.getGit?.()?.dispose?.()
      if (typeof deps.getGit?.()?.waitIdle === 'function') await deps.getGit().waitIdle()
    } catch { /* 定时器停止失败不阻断迁移 */ }
    const marker = { app: MIGRATION_APP_ID, source: cur, startedAt: new Date().toISOString(), pid: process.pid, createdTargetRoot: createdRoot }
    try {
      const result = await store.withExclusive(async () => {
        const targetExisted = fs.existsSync(plan.abs)
        fs.mkdirSync(plan.abs, { recursive: true })
        fs.writeFileSync(path.join(plan.abs, MIGRATING_MARKER), JSON.stringify(marker, null, 2))
        try {
          copyTree(cur, plan.abs)
          const verify = verifyCopiedTree(cur, plan.abs)
          if (!verify.ok) {
            const err = new Error(verify.issues.join('；') || '迁移校验失败')
            err.code = 'MIGRATION_VERIFY_FAILED'
            throw err
          }
          fs.rmSync(path.join(plan.abs, MIGRATING_MARKER), { force: true })
          writePointerFile(r.pointerPath, plan.abs, cur)
          return verify.stats
        } catch (error) {
          try { cleanupMarkerTarget(plan.abs, { sourceRoot: cur }) } catch { /* ignore cleanup failure */ }
          if (!targetExisted) { try { if (fs.readdirSync(plan.abs).length === 0) fs.rmdirSync(plan.abs) } catch { /* ignore */ } }
          throw error
        }
      })
      blockedState = { mode: 'switched', message: '已切换到新位置，请重启 DSH 后继续使用（当前只读）' }
      deps.finalizeReadOnly?.('switched', blockedState.message)
      migrationsRunning = false
      return { ok: true, mode: 'migrated', dataDir: plan.abs, previousDataDir: cur, restartRequired: true, stats: result, ...info() }
    } catch (error) {
      migrationsRunning = false
      blockedState = null
      deps.setBlocked?.(null)
      if (error instanceof HttpError) throw error
      throw new HttpError(500, `迁移失败，原数据目录未改动：${error && error.message ? error.message : error}`, 'MIGRATION_FAILED')
    }
  }

  function cleanupIncompleteTarget(body = {}) {
    const target = expandUserPath(body.dataDir)
    if (!fs.existsSync(target) || !fs.statSync(target).isDirectory()) throw new HttpError(404, '目标文件夹不存在')
    const targetAbs = path.resolve(target)
    const marker = readMigratingMarker(target)
    if (!marker) throw new HttpError(400, '目标文件夹没有迁移残留标记，不会清理', 'NO_MIGRATION_MARKER')
    const r = resolve()
    const pointer = readPointerFile(r.pointerPath)
    const store = currentStore()
    const knownSources = [store ? store.dataDir : '', r.dataDir, pointer.dataDir, pointer.previousDataDir]
      .filter(Boolean).map(p => path.resolve(p))
    if (knownSources.includes(targetAbs)) throw new HttpError(400, '不能清理当前数据目录或位置记录中的数据目录', 'CLEANUP_TARGET_ACTIVE')
    const source = path.resolve(String(marker.source || ''))
    let sourceUsable = false
    try { sourceUsable = fs.statSync(source).isDirectory() } catch { sourceUsable = false }
    if (!source || !knownSources.includes(source) || !sourceUsable) {
      throw new HttpError(400, '无法核对迁移残留的来源目录，请手动检查目标文件夹后再清理', 'MIGRATION_SOURCE_MISMATCH')
    }
    if (!cleanupMarkerTarget(target, { sourceRoot: source })) throw new HttpError(400, '目标文件夹没有迁移残留标记，不会清理', 'NO_MIGRATION_MARKER')
    return { ok: true, dataDir: target }
  }

  async function revertLocation() {
    const pointerPath = resolve().pointerPath
    const pointer = readPointerFile(pointerPath)
    const prev = pointer.previousDataDir
    if (!prev) throw new HttpError(400, '没有可回退的旧位置')
    const insp = inspectDataDir(prev)
    if (!insp.ok || !insp.isDir) throw new HttpError(400, `旧位置不可用：${insp.reason || '目录不存在'}`)
    const store = currentStore()
    const cur = store ? store.dataDir : ''
    writePointerFile(pointerPath, prev, '')
    if (!store) {
      blockedState = null
      await attachOrThrow(prev)
      return { ok: true, dataDir: prev, restartRequired: false, warning: '', ...info() }
    }
    const warning = cur && path.resolve(cur) !== path.resolve(prev) ? '当前进程已在新位置运行；新位置中已写入的内容不会带回旧位置' : ''
    blockedState = { mode: 'reverted', message: '已设为回到旧位置，请重启 DSH 后生效（当前只读）' }
    deps.finalizeReadOnly?.('reverted', blockedState.message)
    return { ok: true, dataDir: prev, restartRequired: true, warning, ...info() }
  }

  async function retryLocation() {
    if (currentStore()) return { ok: true, ...info() }
    const r = resolve()
    if (r.source === 'env') {
      try { fs.mkdirSync(r.dataDir, { recursive: true }) } catch (error) { unavailableReason = `无法创建或访问数据目录：${error && error.message ? error.message : error}`; return { ok: false, ...info() } }
    } else if (r.error) {
      unavailableReason = r.error
      return { ok: false, ...info() }
    } else {
      const insp = inspectDataDir(r.dataDir)
      if (!insp.ok || !insp.isDir) {
        if (r.source === 'default' && !insp.exists) { setupNeeded = true; unavailableReason = ''; return { ok: true, ...info() } }
        unavailableReason = insp.reason || '数据目录不可用'
        return { ok: false, ...info() }
      }
    }
    try { await attachOrThrow(r.dataDir) } catch (error) {
      markUnavailable(error && error.message ? error.message : String(error))
      return { ok: false, ...info() }
    }
    blockedState = null
    deps.setBlocked?.(null)
    return { ok: true, ...info() }
  }

  return { init, markUnavailable, info, setInitialLocation, changeLocation, revertLocation, retryLocation, cleanupIncompleteTarget }
}
