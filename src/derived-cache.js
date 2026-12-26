/**
 * 可再生产物的缓存管理。
 *
 * 目录：<dataDir>/derived/index/<pid>.json —— BM25 分词索引缓存；
 *       <dataDir>/derived/embeddings/<pid>.json —— 项目级语义向量库（手动建立 / 更新，不进项目备份、不进 Git）。
 * 旧版 derived/fulltext 目录不会再写入；DELETE /derived 时一并清掉。
 */
import fs from 'node:fs'
import path from 'node:path'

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

/** 清空全部 derived/（索引 + 向量缓存 + 旧版残留的 fulltext 目录）；返回清理前占用。 */
export function cleanDerived(dataDir) {
  const before = derivedStats(dataDir)
  fs.rmSync(derivedRoot(dataDir), { recursive: true, force: true })
  return { removed: true, ...before }
}