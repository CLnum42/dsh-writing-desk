import fs from 'node:fs'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { dirSize } from './util.js'

/**
 * 数据目录的唯一文件访问层（store 内部使用，经 store 暴露为具名方法）。
 * 所有路径都是相对 dataDir 的路径，统一在这里做越界校验、建目录、原子写与容错，
 * 业务模块不再自己拼路径或直接调用 fs。
 */
export function createStorage(rootDir) {
  const root = path.resolve(rootDir)

  function splitRel(rel) {
    const s = String(rel ?? '').replace(/\\/g, '/')
    if (s.includes('\0')) throw new Error('非法的存储路径')
    const segs = s.split('/').filter(Boolean)
    for (const seg of segs) {
      if (seg === '.' || seg === '..') throw new Error(`非法的存储路径：${s}`)
    }
    return segs
  }

  function abs(rel) {
    const full = path.resolve(root, ...splitRel(rel))
    if (full !== root && !full.startsWith(root + path.sep)) throw new Error('存储路径越出数据目录')
    return full
  }

  function infoOf(st) {
    if (!st) return null
    return { size: st.size, mtimeMs: st.mtimeMs, mtime: st.mtime, isDir: st.isDirectory(), isFile: st.isFile() }
  }

  function atomicWrite(full, data) {
    fs.mkdirSync(path.dirname(full), { recursive: true })
    const tmp = `${full}.tmp-${process.pid}-${Date.now()}-${randomBytes(2).toString('hex')}`
    const fd = fs.openSync(tmp, 'w')
    try {
      fs.writeFileSync(fd, data)
      fs.fsyncSync(fd)
    } finally {
      fs.closeSync(fd)
    }
    fs.renameSync(tmp, full)
  }

  function read(rel) {
    try { return fs.readFileSync(abs(rel)) } catch { return null }
  }

  return {
    abs,
    exists(rel) {
      try { fs.statSync(abs(rel)); return true } catch { return false }
    },
    stat(rel) {
      try { return infoOf(fs.statSync(abs(rel))) } catch { return null }
    },
    read,
    readText(rel) {
      const buf = read(rel)
      return buf === null ? null : buf.toString('utf8')
    },
    readHead(rel, maxBytes = 4 * 1024 * 1024) {
      const fd = fs.openSync(abs(rel), 'r')
      try {
        const size = fs.fstatSync(fd).size
        const len = Math.min(size, maxBytes)
        const buf = Buffer.alloc(len)
        fs.readSync(fd, buf, 0, len, 0)
        let text = buf.toString('utf8').replace(/^\uFEFF/, '')
        if (size > len) text += '\n\n……（内容过长，已截断）'
        return text
      } finally {
        fs.closeSync(fd)
      }
    },
    readJson(rel, fallback) {
      const full = abs(rel)
      let raw
      try {
        raw = fs.readFileSync(full, 'utf8')
      } catch (error) {
        // 只有文件不存在才按 fallback 处理；权限不足 / 路径是目录等必须报错，不能当成"空"
        if (error && error.code === 'ENOENT') return fallback
        throw error
      }
      try {
        return JSON.parse(raw)
      } catch (error) {
        // 与 store.readJson / json-file 一致：损坏文件先隔离再报错，避免后续写回把原数据覆盖掉
        const stamp = `${Date.now()}-${randomBytes(2).toString('hex')}`
        const backupPath = `${full}.corrupt-${stamp}`
        let moved = false
        try { fs.renameSync(full, backupPath); moved = true } catch { /* 隔离失败仍要报错 */ }
        const corruptName = path.basename(full)
        const err = moved
          ? new Error(`数据文件损坏（${corruptName}），原文件已备份为 ${path.basename(backupPath)}：${error.message}`)
          : new Error(`数据文件损坏（${corruptName}）：${error.message}`)
        err.code = 'DATA_CORRUPT'
        if (moved) err.backupPath = backupPath
        throw err
      }
    },
    write(rel, data) { atomicWrite(abs(rel), data) },
    writeJson(rel, value, space = 1) { atomicWrite(abs(rel), JSON.stringify(value, null, space)) },
    mkdir(rel) { fs.mkdirSync(abs(rel), { recursive: true }) },
    list(rel) {
      try {
        return fs.readdirSync(abs(rel), { withFileTypes: true })
          .map(d => ({ name: d.name, isDir: d.isDirectory(), isFile: d.isFile() }))
      } catch { return [] }
    },
    remove(rel, { recursive = false } = {}) { fs.rmSync(abs(rel), { recursive, force: true }) },
    move(fromRel, toRel) {
      const from = abs(fromRel)
      const to = abs(toRel)
      fs.mkdirSync(path.dirname(to), { recursive: true })
      fs.renameSync(from, to)
    },
    copy(fromRel, toRel, { recursive = false, preserveTimestamps = false } = {}) {
      const from = abs(fromRel)
      const to = abs(toRel)
      fs.mkdirSync(path.dirname(to), { recursive: true })
      fs.cpSync(from, to, { recursive, force: true, dereference: false, preserveTimestamps })
    },
    copyFromExternal(srcAbs, toRel) {
      const to = abs(toRel)
      fs.mkdirSync(path.dirname(to), { recursive: true })
      fs.copyFileSync(srcAbs, to)
    },
    createReadStream(rel, opts) { return fs.createReadStream(abs(rel), opts) },
    createWriteStream(rel) {
      const full = abs(rel)
      fs.mkdirSync(path.dirname(full), { recursive: true })
      return fs.createWriteStream(full)
    },
    dirSize(rel) { return dirSize(abs(rel)) },
  }
}