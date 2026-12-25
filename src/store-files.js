import fs from 'node:fs'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { normalizeWritingStats } from './shared/writing-stats.js'

/** 原子写入纯文本（章节 doc / 章节 Markdown / 版本 blob / 资料提取文本共用）。 */
export function writeJsonText(file, text) {
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}-${randomBytes(2).toString('hex')}`
  try {
    const fd = fs.openSync(tmp, 'w')
    try {
      fs.writeFileSync(fd, text, 'utf8')
      fs.fsyncSync(fd)
    } finally {
      fs.closeSync(fd)
    }
    fs.renameSync(tmp, file)
  } catch (error) {
    // 写 / fsync / rename 任一步失败都把临时文件清掉，不在数据目录里留下半截文件
    try { fs.unlinkSync(tmp) } catch { /* ignore */ }
    throw error
  }
}

/** 项目资料文件（files.json + filesText/<fid>.txt）、回收站备份与写作节奏统计。 */
export function createFilesStore({ fileOf, readJson, writeJson }) {
  const filesTextDir = id => fileOf(id, 'filesText')
  const filesTextPath = (id, fid) => path.join(filesTextDir(id), `${fid}.txt`)
  const filesDir = id => fileOf(id, 'files')
  const writingStatsPath = id => fileOf(id, 'writing-stats.json')

  /* ── files: metadata in files.json, extracted text in filesText/<fid>.txt ── */

  function saveFileText(id, fid, text) {
    if (!fid) return
    const value = String(text ?? '')
    if (!value) return
    fs.mkdirSync(filesTextDir(id), { recursive: true })
    writeJsonText(filesTextPath(id, fid), value)
  }


  function getFileText(id, fid) {
    try {
      return fs.readFileSync(filesTextPath(id, fid), 'utf8')
    } catch (error) {
      if (!error || error.code !== 'ENOENT') throw error
    }
    // Legacy fallback: files.json used to embed text directly.
    const raw = readJson(fileOf(id, 'files.json'), [])
    const rec = Array.isArray(raw) ? raw.find(r => r && r.id === fid) : null
    return rec && typeof rec.text === 'string' ? rec.text : ''
  }

  function deleteFileText(id, fid) {
    try { fs.unlinkSync(filesTextPath(id, fid)) } catch { /* ignore */ }
  }

  function readFilesMigrated(id) {
    const file = fileOf(id, 'files.json')
    const arr = readJson(file, [])
    if (!Array.isArray(arr)) return []
    let changed = false
    for (const rec of arr) {
      if (!rec || typeof rec !== 'object') continue
      if (Object.prototype.hasOwnProperty.call(rec, 'text')) {
        const text = typeof rec.text === 'string' ? rec.text : ''
        delete rec.text
        if (text) {
          try { saveFileText(id, rec.id, text) } catch { /* keep going */ }
          rec.hasText = true
        } else if (typeof rec.hasText !== 'boolean') {
          rec.hasText = false
        }
        changed = true
      } else if (typeof rec.hasText !== 'boolean') {
        rec.hasText = false
        changed = true
      }
    }
    if (changed) writeJson(file, arr)
    return arr
  }

  const getFiles = id => readFilesMigrated(id)

  function saveFiles(id, files) {
    const arr = (files || []).map(rec => {
      if (!rec || typeof rec !== 'object') return rec
      const next = { ...rec }
      if (Object.prototype.hasOwnProperty.call(next, 'text')) {
        const text = typeof next.text === 'string' ? next.text : ''
        delete next.text
        if (text) {
          saveFileText(id, next.id, text)
          next.hasText = true
        }
      }
      if (typeof next.hasText !== 'boolean') next.hasText = false
      return next
    })
    writeJson(fileOf(id, 'files.json'), arr)
  }

  /** Move a deleted file's blob and extracted text into the project's hidden .trash directory. */
  function backupFile(id, rec) {
    if (!rec) return null
    const destDir = fileOf(id, `.trash/files/${Date.now()}-${rec.id}`)
    fs.mkdirSync(destDir, { recursive: true })
    const blob = path.join(filesDir(id), rec.storedName || rec.id)
    if (fs.existsSync(blob)) {
      try { fs.renameSync(blob, path.join(destDir, rec.storedName || rec.id)) } catch { /* ignore */ }
    }
    const textPath = filesTextPath(id, rec.id)
    if (fs.existsSync(textPath)) {
      try { fs.renameSync(textPath, path.join(destDir, `${rec.id}.txt`)) } catch { /* ignore */ }
    }
    return destDir
  }

  /** 项目写作节奏统计（磁盘不存在时返回空结构）。 */
  function getWritingStats(id) {
    return normalizeWritingStats(readJson(writingStatsPath(id), null))
  }

  return { getFiles, saveFiles, saveFileText, getFileText, deleteFileText, backupFile, getWritingStats }
}
