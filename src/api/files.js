import fs from 'node:fs'
import path from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { genId } from '../store.js'
import { HttpError } from '../http.js'
import { str, sanitizeRelPath, baseNameOf, clipStoredText, readHeadText, stripOutlineField } from '../util.js'
import { parseDocx, parseXlsx, isXlsxName, xlsxToText, inferKind, inferMime, extractPdfText, inlineSafeMime } from '../files.js'

const MAX_UPLOAD_BYTES = 1024 * 1024 * 1024

export function createFileHandlers(shared) {
  const { store, trash, mustProject, mustWritableProject } = shared
  return {
    /* ── files ── */
    async listFiles(id) {
      mustProject(id)
      return { files: store.getFiles(id).map(f => ({ ...f, hasText: Boolean(f.hasText) })) }
    },

    async fileText(id, fid) {
      mustProject(id)
      const rec = store.getFiles(id).find(f => f.id === fid)
      if (!rec) throw new HttpError(404, '资料不存在')
      const text = store.getFileText(id, fid)
      return { text, hasText: Boolean(text) }
    },

    /** .xlsx 表格结构（资料页签表格预览，P2）。csv / tsv 由客户端直接解析文字。 */
    async fileTable(id, fid) {
      mustProject(id)
      const rec = store.getFiles(id).find(f => f.id === fid)
      if (!rec) throw new HttpError(404, '资料不存在')
      if (!isXlsxName(rec.name || '')) throw new HttpError(400, '只有 .xlsx 表格需要服务端解析（csv / tsv 直接预览文字）')
      const full = path.join(store.filesDir(id), rec.storedName || fid)
      if (!fs.existsSync(full)) throw new HttpError(404, '文件已丢失')
      try {
        return parseXlsx(fs.readFileSync(full))
      } catch (e) {
        throw new HttpError(422, `无法解析该表格：${e.message}`)
      }
    },

    async uploadFile(id, body) {
      mustWritableProject(id)
      const fileName = str(body.name).trim()
      if (!fileName) throw new HttpError(400, '缺少文件名')
      if (typeof body.dataBase64 !== 'string' || !body.dataBase64) throw new HttpError(400, '缺少文件内容')
      let buf
      try {
        buf = Buffer.from(body.dataBase64, 'base64')
      } catch {
        throw new HttpError(400, '文件内容不是有效的 Base64')
      }
      if (buf.length > 25 * 1024 * 1024) throw new HttpError(413, '单个文件不能超过 25MB（网页端请使用「上传文件/导入文件夹」）')
      const mime = inferMime(fileName, str(body.mime))
      const kind = inferKind(fileName, mime)
      const extMatch = fileName.toLowerCase().match(/\.[a-z0-9]{1,8}$/)
      const ext = extMatch ? extMatch[0] : ''
      const fid = genId('f')
      const storedName = `${fid}${ext}`
      let text = ''
      const record = {
        id: fid,
        name: fileName,
        relPath: sanitizeRelPath(str(body.relPath) || fileName),
        kind,
        mime,
        size: buf.length,
        storedName,
        hasText: false,
        headings: [],
        createdAt: new Date().toISOString(),
      }
      if (kind === 'docx') {
        let parsed
        try {
          parsed = parseDocx(buf)
        } catch (error) {
          throw new HttpError(400, `无法解析该 Word 文档：${error.message}`)
        }
        text = clipStoredText(parsed.markdown)
        record.headings = parsed.headings
        record.mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      } else if (kind === 'txt' || kind === 'markdown') {
        text = clipStoredText(buf.toString('utf8').replace(/^\uFEFF/, ''))
      } else if (kind === 'pdf') {
        const dir = store.filesDir(id)
        fs.mkdirSync(dir, { recursive: true })
        const tmpFile = path.join(dir, `.pdf-${fid}.tmp`)
        try {
          fs.writeFileSync(tmpFile, buf)
          text = clipStoredText(await extractPdfText(tmpFile))
        } catch {
          text = ''
        } finally {
          try { fs.unlinkSync(tmpFile) } catch { /* ignore */ }
        }
      } else if (isXlsxName(fileName)) {
        try { text = clipStoredText(xlsxToText(parseXlsx(buf))) } catch { text = '' }
      }
      record.hasText = Boolean(text)
      const dir = store.filesDir(id)
      fs.mkdirSync(dir, { recursive: true })
      fs.writeFileSync(path.join(dir, storedName), buf)
      return store.withProject(id, async () => {
        mustWritableProject(id)
        if (text) store.saveFileText(id, fid, text)
        const files = store.getFiles(id)
        files.push(record)
        store.saveFiles(id, files)
        store.touchProject(id)
        return { file: { ...record, text, hasText: Boolean(text) } }
      })
    },

    async uploadFileRaw(req, res, id) {
      mustWritableProject(id)
      const url = new URL(req.url, 'http://local')
      const relPath = sanitizeRelPath(url.searchParams.get('relPath')) || ''
      const nameInput = str(url.searchParams.get('name')).trim()
      const fileName = baseNameOf(nameInput) || baseNameOf(relPath) || '未命名文件'
      const dir = store.filesDir(id)
      fs.mkdirSync(dir, { recursive: true })
      const fid = genId('f')
      const extMatch = fileName.toLowerCase().match(/\.[a-z0-9]{1,8}$/)
      const ext = extMatch ? extMatch[0] : ''
      const storedName = `${fid}${ext}`
      const finalPath = path.join(dir, storedName)
      const tmpPath = path.join(dir, `.upload-${fid}.tmp`)
      let size = 0
      // 客户端取消上传（AbortController.abort）时连接会断开：即使正文已经收完、正在提取文字，也必须放弃，
      // 否则会落盘成客户端不知道的“幽灵”资料。
      let aborted = false
      const markAborted = () => { if (!res.writableEnded) aborted = true }
      req.on('aborted', markAborted)
      res.on('close', markAborted)
      const clientGone = () => aborted || res.destroyed
      const discard = () => {
        try { fs.unlinkSync(tmpPath) } catch { /* ignore */ }
        try { fs.unlinkSync(finalPath) } catch { /* ignore */ }
      }
      try {
        const limiter = new Transform({
          transform(chunk, enc, cb) {
            size += chunk.length
            if (size > MAX_UPLOAD_BYTES) cb(new HttpError(413, '文件过大（单个文件上限 1GB）'))
            else cb(null, chunk)
          },
        })
        await pipeline(req, limiter, fs.createWriteStream(tmpPath))
        if (clientGone()) { discard(); return }
        if (size === 0) throw new HttpError(400, '文件为空')
        fs.renameSync(tmpPath, finalPath)
      } catch (error) {
        discard()
        if (clientGone() || (error && error.code === 'ERR_STREAM_PREMATURE_CLOSE')) return
        if (error instanceof HttpError) throw error
        throw new HttpError(500, `保存上传文件失败：${error.message}`)
      }
      const mime = inferMime(fileName, str(url.searchParams.get('mime')))
      const kind = inferKind(fileName, mime)
      const record = {
        id: fid,
        name: fileName,
        relPath: relPath || fileName,
        kind,
        mime,
        size,
        storedName,
        hasText: false,
        headings: [],
        createdAt: new Date().toISOString(),
      }
      if (clientGone()) { discard(); return }
      let text = ''
      try {
        if (kind === 'docx') {
          if (size > 128 * 1024 * 1024) throw new HttpError(413, 'Word 文档过大（上限 128MB），无法提取文字；请拆分后再上传')
          let parsed
          try {
            parsed = parseDocx(fs.readFileSync(finalPath))
          } catch (error) {
            throw new HttpError(400, `无法解析该 Word 文档：${error.message}`)
          }
          text = clipStoredText(parsed.markdown)
          record.headings = parsed.headings
          record.mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        } else if (kind === 'txt' || kind === 'markdown') {
          text = clipStoredText(readHeadText(finalPath))
        } else if (kind === 'pdf') {
          try {
            text = clipStoredText(await extractPdfText(finalPath))
          } catch {
            text = ''
          }
        } else if (isXlsxName(fileName)) {
          try {
            if (size <= 64 * 1024 * 1024) text = clipStoredText(xlsxToText(parseXlsx(fs.readFileSync(finalPath))))
          } catch {
            text = ''
          }
        }
      } catch (error) {
        discard()
        if (clientGone()) return
        throw error instanceof HttpError ? error : new HttpError(500, error.message)
      }
      record.hasText = Boolean(text)
      // 提取文字如果是同步的，会挡住事件循环；让出一次，给“提取期间客户端已断开”的连接事件一个被处理的机会。
      await new Promise(r => setImmediate(r))
      if (clientGone()) { discard(); return }
      try {
        return await store.withProject(id, async () => {
          mustWritableProject(id)
          if (clientGone()) { discard(); return undefined }
          if (text) store.saveFileText(id, fid, text)
          const files = store.getFiles(id)
          files.push(record)
          store.saveFiles(id, files)
          store.touchProject(id)
          return { file: record }
        })
      } catch (error) {
        discard()
        store.deleteFileText(id, fid)
        if (clientGone()) return
        throw error
      }
    },

    async fileRaw(req, res, id, fid) {
      mustProject(id)
      const files = store.getFiles(id)
      const rec = files.find(f => f.id === fid)
      if (!rec) throw new HttpError(404, '文件不存在')
      const full = path.join(store.filesDir(id), rec.storedName || fid)
      if (!fs.existsSync(full)) throw new HttpError(404, '文件已丢失')
      const stat = fs.statSync(full)
      const total = stat.size
      const safe = inlineSafeMime(rec)
      const headers = {
        'content-type': safe.type,
        'x-content-type-options': 'nosniff',
        'accept-ranges': 'bytes',
        'cache-control': 'private, max-age=300',
        ...(safe.inline ? {} : { 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(rec.name || rec.storedName || 'file')}` }),
      }
      const range = req.headers && req.headers.range
      if (range) {
        const m = /^bytes=(\d*)-(\d*)$/.exec(String(range).trim())
        if (m) {
          let start
          let end
          if (m[1] === '' && m[2] !== '') {
            const suffix = Number(m[2])
            start = Math.max(0, total - suffix)
            end = total - 1
          } else {
            start = Number(m[1])
            end = m[2] === '' ? total - 1 : Math.min(Number(m[2]), total - 1)
          }
          if (Number.isFinite(start) && Number.isFinite(end) && start >= 0 && start <= end && start < total) {
            res.writeHead(206, {
              ...headers,
              'content-range': `bytes ${start}-${end}/${total}`,
              'content-length': end - start + 1,
            })
            fs.createReadStream(full, { start, end }).pipe(res)
            return undefined
          }
          res.writeHead(416, { 'content-range': `bytes */${total}` })
          res.end()
          return undefined
        }
      }
      res.writeHead(200, { ...headers, 'content-length': total })
      fs.createReadStream(full).pipe(res)
      return undefined
    },

    async deleteFile(id, fid) {
      return store.withProject(id, async () => {
        mustWritableProject(id)
        const files = store.getFiles(id)
        const rec = files.find(f => f.id === fid)
        if (!rec) throw new HttpError(404, '文件不存在')
        const next = files.filter(f => f.id !== fid)
        trash.backupFile(id, rec)
        store.saveFiles(id, next)
        const stripped = stripOutlineField(store.getOutline(id), 'fileIds', fid)
        const chapters = stripped.chapters
        const project = store.getProject(id)
        if (stripped.changed) {
          store.saveOutline(id, chapters)
          project.outlineRevision = (project.outlineRevision || 0) + 1
        }
        project.updatedAt = new Date().toISOString()
        store.saveProject(project)
        return { ok: true, chapters, revision: project.outlineRevision || 0 }
      })
    },

  }
}
