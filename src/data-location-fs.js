/** 数据目录位置相关的文件系统助手：文件夹命名、指针文件、目录状态识别、树复制与校验。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHash, randomBytes } from 'node:crypto'
import { HttpError } from './http.js'
import { writeJsonAtomic } from './json-file.js'

const DEFAULT_FOLDER_NAME = '未命名项目'
const MAX_FOLDER_BYTES = 200
export const MIGRATING_MARKER = '.migrating'
export const MIGRATION_APP_ID = 'dsh-writing-desk'

export function defaultDataDir() {
  return path.join(os.homedir(), '.dsh', 'writing-desk')
}

export function locationPointerPath() {
  return process.env.WRITING_DESK_LOCATION_FILE || path.join(os.homedir(), '.dsh', 'writing-desk-location.json')
}

/** 数据目录的运行期协作目录（写锁、命名锁、上传暂存）：放在数据目录外，换目录 / 复制时锁路径不变。 */
export function runtimeDirFor(dataDir) {
  const base = process.env.WRITING_DESK_RUNTIME_DIR || path.join(os.homedir(), '.dsh', 'writing-desk-runtime')
  const key = createHash('sha256').update(path.resolve(String(dataDir || ''))).digest('hex').slice(0, 16)
  return path.join(base, key)
}

/** 去掉首尾空白与点号、去掉非法字符与控制字符、NFC 归一化；空则「未命名项目」。 */
function sanitizeProjectFolderName(title) {
  let s = String(title == null ? '' : title).normalize('NFC')
  s = s.replace(/[\u0000-\u001f\u007f]/g, '').replace(/[\\/:*?"<>|]/g, '').trim()
  s = s.replace(/^[.\s]+|[.\s]+$/g, '')
  if (!s) s = DEFAULT_FOLDER_NAME
  if (Buffer.byteLength(s, 'utf8') > MAX_FOLDER_BYTES) {
    let out = ''
    for (const ch of s) {
      if (Buffer.byteLength(out + ch, 'utf8') > MAX_FOLDER_BYTES) break
      out += ch
    }
    s = out.replace(/[.\s]+$/g, '') || DEFAULT_FOLDER_NAME
  }
  return s
}

/** 在 projects/ 下分配不重名的可读文件夹名（大小写不敏感比较；可选排除当前自己的文件夹）。 */
export function allocateFolderName(projectsRoot, title, exclude = '') {
  const base = sanitizeProjectFolderName(title)
  let used = new Set()
  try {
    used = new Set(fs.readdirSync(projectsRoot).filter(n => n !== exclude).map(n => n.normalize('NFC').toLowerCase()))
  } catch { /* 目录不存在时按空处理 */ }
  if (base.normalize('NFC').toLowerCase() === String(exclude || '').normalize('NFC').toLowerCase()) return base
  if (!used.has(base.normalize('NFC').toLowerCase())) return base
  for (let i = 2; i < 10000; i++) {
    const cand = `${base}-${i}`
    if (!used.has(cand.normalize('NFC').toLowerCase())) return cand
  }
  return `${base}-${randomBytes(3).toString('hex')}`
}

export function readPointerFile(pointerPath = locationPointerPath()) {
  let raw = ''
  try { raw = fs.readFileSync(pointerPath, 'utf8') } catch (error) {
    if (error && error.code === 'ENOENT') return { exists: false, dataDir: '', previousDataDir: '', error: '' }
    return { exists: true, dataDir: '', previousDataDir: '', error: `位置指针文件无法读取（${path.basename(pointerPath)}）` }
  }
  try {
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || typeof parsed.dataDir !== 'string' || !parsed.dataDir.trim()) {
      return { exists: true, dataDir: '', previousDataDir: '', error: `位置指针文件格式无效（${path.basename(pointerPath)}）` }
    }
    return { exists: true, dataDir: parsed.dataDir, previousDataDir: typeof parsed.previousDataDir === 'string' ? parsed.previousDataDir : '', error: '' }
  } catch {
    return { exists: true, dataDir: '', previousDataDir: '', error: `位置指针文件已损坏（${path.basename(pointerPath)}）` }
  }
}

export function writePointerFile(pointerPath, dataDir, previousDataDir) {
  writeJsonAtomic(pointerPath, { dataDir, previousDataDir: previousDataDir || '' })
}

/** 展开 ~，转绝对路径；非法输入抛 400。 */
export function expandUserPath(raw) {
  const s = String(raw == null ? '' : raw).trim()
  if (!s) throw new HttpError(400, '请填写数据目录路径')
  if (s.includes('\0')) throw new HttpError(400, '路径包含非法字符')
  let out = s
  if (out === '~') out = os.homedir()
  else if (out.startsWith('~/') || out.startsWith('~' + path.sep)) out = path.join(os.homedir(), out.slice(2))
  return path.resolve(out)
}

export function isInside(child, parent) {
  const c = path.resolve(child)
  const p = path.resolve(parent)
  return c === p || c.startsWith(p + path.sep)
}

export function inspectDataDir(dataDir) {
  let st = null
  try { st = fs.statSync(dataDir) } catch (error) {
    if (error && error.code === 'ENOENT') return { ok: false, exists: false, isDir: false, reason: '目录不存在（移动盘未连接或已被移动 / 删除）' }
    return { ok: false, exists: false, isDir: false, reason: `无法访问目录：${error && error.message ? error.message : error}` }
  }
  if (!st.isDirectory()) return { ok: false, exists: true, isDir: false, reason: '路径不是文件夹' }
  try { fs.accessSync(dataDir, fs.constants.R_OK | fs.constants.W_OK) } catch { return { ok: false, exists: true, isDir: true, reason: '目录不可读写（权限不足）' } }
  return { ok: true, exists: true, isDir: true, reason: '' }
}

export function dirLooksWritingDesk(dir) {
  // 必要条件：有 projects/ 目录。只有其它程序同样命名的 state/ trash/ 之类子目录，不算写作台数据。
  try { if (!fs.statSync(path.join(dir, 'projects')).isDirectory()) return false } catch { return false }
  const hasProject = (() => {
    try {
      return fs.readdirSync(path.join(dir, 'projects'), { withFileTypes: true })
        .some(e => e.isDirectory() && !e.name.startsWith('.') && fs.existsSync(path.join(dir, 'projects', e.name, 'project.json')))
    } catch { return false }
  })()
  if (hasProject) return true
  // 还没有项目的写作台目录：要求同时带写作台自己的 state/ trash/ backups/ 之一
  for (const name of ['state', 'trash', 'backups']) {
    try { if (fs.statSync(path.join(dir, name)).isDirectory()) return true } catch { /* ignore */ }
  }
  return false
}

export function dirIsEmpty(dir) {
  try { return fs.readdirSync(dir).length === 0 } catch { return false }
}

export function readMigratingMarker(dir) {
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(dir, MIGRATING_MARKER), 'utf8'))
    if (!parsed || typeof parsed !== 'object' || parsed.app !== MIGRATION_APP_ID) return null
    return parsed
  } catch {
    return null
  }
}

/**
 * 清除带 .migrating 标记的目标上的迁移残留：只删除能从来源目录核对的、本次复制出来的路径，
 * 保留用户另行放入目标目录的文件，也不影响原位置数据。
 * createdTargetRoot 且清理后为空时删除根目录；标记最后删除，删除失败时保留标记以便下次继续清理。
 */
export function cleanupMarkerTarget(targetDir, { sourceRoot } = {}) {
  const marker = readMigratingMarker(targetDir)
  if (!marker) return false
  const dst = path.resolve(targetDir)
  const src = path.resolve(String(sourceRoot || marker.source || ''))
  if (!src || src === dst) return false
  let srcStat = null
  try { srcStat = fs.statSync(src) } catch { srcStat = null }
  if (!srcStat || !srcStat.isDirectory()) return false
  const removeCopied = (rel = '') => {
    const abs = rel ? path.join(dst, rel) : dst
    let entries = []
    try { entries = fs.readdirSync(abs, { withFileTypes: true }) } catch { return }
    for (const ent of entries) {
      if (!rel && (ent.name === MIGRATING_MARKER || ent.name === 'derived')) continue
      const childRel = rel ? `${rel}/${ent.name}` : ent.name
      let srcLst = null
      try { srcLst = fs.lstatSync(path.join(src, childRel)) } catch { srcLst = null }
      // copyTree 跳过符号链接与来源不存在的条目：这些不是本次迁移复制的内容，保留
      if (!srcLst || srcLst.isSymbolicLink()) continue
      const childAbs = path.join(abs, ent.name)
      if (ent.isDirectory()) {
        if (!srcLst.isDirectory()) continue
        removeCopied(childRel)
        try { fs.rmdirSync(childAbs) } catch { /* 含保留文件或清理失败条目时保留目录 */ }
      } else if (ent.isFile() && srcLst.isFile()) {
        try { fs.rmSync(childAbs, { force: true }) } catch { /* 单个失败不阻断其余清理 */ }
      }
    }
  }
  removeCopied()
  try { fs.rmSync(path.join(dst, MIGRATING_MARKER), { force: true }) } catch { return false }
  if (marker.createdTargetRoot === true) {
    try { fs.rmdirSync(dst) } catch { /* 目录非空（用户文件或清理失败残留）则保留 */ }
  }
  return true
}

export function collectTreeStats(root, skipTop = new Set(['derived', MIGRATING_MARKER])) {
  let files = 0
  let bytes = 0
  const rels = new Map()
  const stack = ['']
  while (stack.length) {
    const rel = stack.pop()
    const abs = rel ? path.join(root, rel) : root
    let entries = []
    try { entries = fs.readdirSync(abs, { withFileTypes: true }) } catch { continue }
    for (const ent of entries) {
      if (!rel && skipTop.has(ent.name)) continue
      const childRel = rel ? `${rel}/${ent.name}` : ent.name
      const full = path.join(abs, ent.name)
      let lst = null
      try { lst = fs.lstatSync(full) } catch { continue }
      if (lst.isSymbolicLink()) continue
      if (lst.isDirectory()) stack.push(childRel)
      else if (lst.isFile()) { files++; bytes += lst.size; rels.set(childRel, lst.size) }
    }
  }
  return { files, bytes, rels }
}

export function copyTree(srcRoot, dstRoot, skipTop = new Set(['derived', MIGRATING_MARKER])) {
  const stack = ['']
  while (stack.length) {
    const rel = stack.pop()
    const srcAbs = rel ? path.join(srcRoot, rel) : srcRoot
    const dstAbs = rel ? path.join(dstRoot, rel) : dstRoot
    fs.mkdirSync(dstAbs, { recursive: true })
    let entries = []
    try { entries = fs.readdirSync(srcAbs, { withFileTypes: true }) } catch { continue }
    for (const ent of entries) {
      if (!rel && skipTop.has(ent.name)) continue
      const childRel = rel ? `${rel}/${ent.name}` : ent.name
      const srcFull = path.join(srcAbs, ent.name)
      const dstFull = path.join(dstAbs, ent.name)
      let lst = null
      try { lst = fs.lstatSync(srcFull) } catch { continue }
      if (lst.isSymbolicLink()) continue
      if (lst.isDirectory()) { stack.push(childRel); continue }
      if (lst.isFile()) {
        fs.mkdirSync(path.dirname(dstFull), { recursive: true })
        fs.copyFileSync(srcFull, dstFull)
        try { fs.utimesSync(dstFull, lst.atime, lst.mtime) } catch { /* ignore */ }
      }
    }
  }
}

function projectIdsOf(root) {
  const out = []
  try {
    for (const e of fs.readdirSync(path.join(root, 'projects'), { withFileTypes: true })) {
      if (!e.isDirectory() || e.name.startsWith('.') || /\.replacing-|\.restore-tmp-/.test(e.name)) continue
      try {
        const p = JSON.parse(fs.readFileSync(path.join(root, 'projects', e.name, 'project.json'), 'utf8'))
        if (p && typeof p.id === 'string') out.push(p.id)
      } catch { /* skip */ }
    }
  } catch { /* ignore */ }
  return out.sort()
}


/** 位置风险提示：已知云同步目录 / macOS 桌面与文稿。返回空字符串表示未识别到风险。 */
export function syncRootRisk(dataDir) {
  const p = path.resolve(String(dataDir || ''))
  const home = os.homedir()
  const lower = p.toLowerCase()
  const known = [
    ['library/mobile documents', 'iCloud 云盘（「桌面与文稿」同步）'],
    ['icloud', 'iCloud 云盘'],
    ['onedrive', 'OneDrive'],
    ['dropbox', 'Dropbox'],
    ['baidunetdisk', '百度网盘'],
    ['百度网盘', '百度网盘'],
    ['nutstore', '坚果云'],
    ['坚果云', '坚果云'],
    ['google drive', 'Google Drive'],
  ]
  for (const [needle, label] of known) {
    if (lower.includes(needle)) return `该位置位于${label}同步范围内，多台电脑同时打开会产生冲突副本，云端「优化存储」还可能让程序误判文件缺失`
  }
  if (process.platform === 'darwin') {
    for (const name of ['Desktop', 'Documents']) {
      try {
        if (isInside(p, path.join(home, name))) return `该位置位于 macOS「${name === 'Desktop' ? '桌面' : '文稿'}」目录，若开启了 iCloud 桌面与文稿同步可能产生冲突副本或占位文件`
      } catch { /* ignore */ }
    }
  }
  return ''
}

export function freeBytesAt(dir) {
  try {
    const st = fs.statfsSync(dir)
    return Number(st.bavail) * Number(st.bsize)
  } catch { return null }
}

export function verifyCopiedTree(srcRoot, dstRoot) {
  const a = collectTreeStats(srcRoot)
  const b = collectTreeStats(dstRoot)
  const issues = []
  if (a.files !== b.files || a.bytes !== b.bytes) issues.push(`文件数或总大小不一致（源 ${a.files} 个 / ${a.bytes} 字节，目标 ${b.files} 个 / ${b.bytes} 字节）`)
  for (const [rel, size] of a.rels) {
    if (!b.rels.has(rel)) issues.push(`缺少文件：${rel}`)
    else if (b.rels.get(rel) !== size) issues.push(`大小不一致：${rel}`)
    if (issues.length >= 5) break
  }
  for (const rel of b.rels.keys()) {
    if (!a.rels.has(rel)) { issues.push(`目标多出文件：${rel}`); break }
  }
  if (JSON.stringify(projectIdsOf(srcRoot)) !== JSON.stringify(projectIdsOf(dstRoot))) issues.push('项目数量或项目 ID 与源目录不一致')
  return { ok: issues.length === 0, issues, stats: { files: a.files, bytes: a.bytes } }
}