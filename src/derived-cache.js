/**
 * 可再生产物的缓存管理（批次 6 起只剩检索索引）。
 *
 * 目录：<dataDir>/derived/index/<pid>.json —— BM25 分词索引缓存（不进项目备份、不进 Git）。
 * 旧版 derived/fulltext、derived/embeddings 目录不会再写入；DELETE /derived 时一并顺手清掉。
 */
import fs from 'node:fs'
import path from 'node:path'

export function derivedRoot(dataDir) {
  return path.join(String(dataDir || ''), 'derived')
}

export function indexCacheDir(dataDir) {
  return path.join(derivedRoot(dataDir), 'index')
}

/** 只统计索引缓存：字节数与 .json 文件数（不再报 fulltextCount）。 */
export function derivedStats(dataDir) {
  const dir = indexCacheDir(dataDir)
  let bytes = 0
  let indexFiles = 0
  let entries = []
  try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return { bytes: 0, indexFiles: 0 } }
  for (const e of entries) {
    if (!e.isFile() || !e.name.endsWith('.json')) continue
    try {
      bytes += fs.statSync(path.join(dir, e.name)).size
      indexFiles += 1
    } catch { /* ignore */ }
  }
  return { bytes, indexFiles }
}

/** 清空全部 derived/（索引 + 旧版残留的 fulltext / embeddings 目录）；返回清理前索引占用。 */
export function cleanDerived(dataDir) {
  const before = derivedStats(dataDir)
  fs.rmSync(derivedRoot(dataDir), { recursive: true, force: true })
  return { removed: true, ...before }
}
