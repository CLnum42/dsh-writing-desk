/**
 * 可再生产物的缓存管理。
 *
 * 目录：<dataDir>/derived/index/<pid>.json —— BM25 分词索引缓存；
 *       <dataDir>/derived/embeddings/<pid>.json —— 项目级语义向量库（手动建立 / 更新，不进项目备份、不进 Git）。
 * 旧版 derived/fulltext 目录不会再写入；DELETE /derived 时一并清掉。
 */
import fs from 'node:fs'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { withFileLock } from './file-lock.js'

export function derivedRoot(dataDir) {
  return path.join(String(dataDir || ''), 'derived')
}

export function indexCacheDir(dataDir) {
  return path.join(derivedRoot(dataDir), 'index')
}

function dirStats(dir) {
  let bytes = 0
  let files = 0
  let entries = []
  try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return { bytes: 0, files: 0 } }
  for (const e of entries) {
    if (!e.isFile() || !e.name.endsWith('.json')) continue
    try {
      bytes += fs.statSync(path.join(dir, e.name)).size
      files += 1
    } catch { /* ignore */ }
  }
  return { bytes, files }
}

/** 统计可再生缓存：BM25 索引 + 项目向量库（不再报 fulltextCount）。 */
export function derivedStats(dataDir) {
  const idx = dirStats(indexCacheDir(dataDir))
  const emb = dirStats(path.join(derivedRoot(dataDir), 'embeddings'))
  return { bytes: idx.bytes, indexFiles: idx.files, embeddingBytes: emb.bytes, embeddingFiles: emb.files }
}

/* ── 向量库构建的删除代次（<dataDir>/state/derived/，不随 derived/ 清理受影响；兼容读旧旁置目录） ── */
function derivedStateDir(dataDir) {
  return path.join(path.resolve(String(dataDir || '')), 'state', 'derived')
}
function legacyDerivedStateDir(dataDir) {
  return `${path.resolve(String(dataDir || ''))}.derived-state`
}
export function derivedLockPath(dataDir) {
  return path.join(derivedStateDir(dataDir), 'derived.lock')
}
const genScope = scope => String(scope || 'global').replace(/[^\w-]/g, '_') || 'global'
const genFile = (dataDir, scope, base = derivedStateDir(dataDir)) => path.join(base, `${genScope(scope)}.gen`)
function readGenFile(dataDir, scope) {
  for (const base of [derivedStateDir(dataDir), legacyDerivedStateDir(dataDir)]) {
    try { return fs.readFileSync(genFile(dataDir, scope, base), 'utf8') } catch { /* try next */ }
  }
  return ''
}
export function readDerivedGeneration(dataDir, pid) {
  const global = readGenFile(dataDir, 'global')
  const project = readGenFile(dataDir, pid)
  return `${global}|${project}`
}
function bumpDerivedGeneration(dataDir, scope = 'global') {
  fs.mkdirSync(derivedStateDir(dataDir), { recursive: true })
  fs.writeFileSync(genFile(dataDir, scope), `${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`)
}
/** 构建开始后若发生「删除该项目向量库 / 清空 derived / 另一构建已写入」，代次会变化。 */
export function derivedGenerationChanged(dataDir, pid, startGen) {
  return readDerivedGeneration(dataDir, pid) !== startGen
}
export function markDerivedGeneration(dataDir, pid) {
  bumpDerivedGeneration(dataDir, pid)
}

/** 清空 derived/ 下的已知缓存子目录（索引 + 向量缓存 + 旧版残留的 fulltext）；不再整目录删除。 */
export async function cleanDerived(dataDir) {
  return withFileLock(derivedLockPath(dataDir), () => {
    bumpDerivedGeneration(dataDir, 'global')
    const before = derivedStats(dataDir)
    for (const sub of ['index', 'embeddings', 'fulltext']) {
      fs.rmSync(path.join(derivedRoot(dataDir), sub), { recursive: true, force: true })
    }
    return { removed: true, ...before }
  })
}