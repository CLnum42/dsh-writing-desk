import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { genId } from './store.js'
import { HttpError } from './http.js'
import { str, sanitizeRelPath, baseNameOf, clipStoredText } from './util.js'
import { parseDocx, inferKind, inferMime, extractPdfText } from './files.js'

const MAX_UPLOAD_BYTES = 1024 * 1024 * 1024

/** 资料上传（Base64 JSON 与流式原始请求）落盘、文本提取与索引更新。 */
export function createFileIngestService({ store, mustWritableProject }) {
  return {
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
        const tmpName = `.pdf-${fid}.tmp`
        try {
          store.writeFileBlob(id, tmpName, buf)
          text = clipStoredText(await extractPdfText(store.fileBlobPath(id, tmpName)))
        } catch {
          text = ''
        } finally {
          try { store.removeFileBlob(id, tmpName) } catch { /* ignore */ }
        }
      }
      record.hasText = Boolean(text)
      store.writeFileBlob(id, storedName, buf)
      try {
        return await store.withProject(id, async () => {
          mustWritableProject(id)
          if (text) store.saveFileText(id, fid, text)
          const files = store.getFiles(id)
          files.push(record)
          store.saveFiles(id, files)
          store.touchProject(id)
          return { file: { ...record, text, hasText: Boolean(text) } }
        })
      } catch (error) {
        // 元数据保存失败时回滚本次已落盘的附件与提取文字，避免留下界面不可见的孤儿文件
        try { store.removeFileBlob(id, storedName) } catch { /* ignore */ }
        try { store.deleteFileText(id, fid) } catch { /* ignore */ }
        throw error
      }
    },

    async uploadFileRaw(req, res, id) {
      mustWritableProject(id)
      const url = new URL(req.url, 'http://local')
      const relPath = sanitizeRelPath(url.searchParams.get('relPath')) || ''
      const nameInput = str(url.searchParams.get('name')).trim()
      const fileName = baseNameOf(nameInput) || baseNameOf(relPath) || '未命名文件'
      const fid = genId('f')
      const extMatch = fileName.toLowerCase().match(/\.[a-z0-9]{1,8}$/)
      const ext = extMatch ? extMatch[0] : ''
      const storedName = `${fid}${ext}`
      const tmpName = `.upload-${fid}.tmp`
      let size = 0
      // 客户端取消上传（AbortController.abort）时连接会断开：即使正文已经收完、正在提取文字，也必须放弃，
      // 否则会落盘成客户端不知道的“幽灵”资料。
      let aborted = false
      const markAborted = () => { if (!res.writableEnded) aborted = true }
      req.on('aborted', markAborted)
      res.on('close', markAborted)
      const clientGone = () => aborted || res.destroyed
      const discard = () => {
        try { store.removeFileBlob(id, tmpName) } catch { /* ignore */ }
        try { store.removeFileBlob(id, storedName) } catch { /* ignore */ }
      }
      try {
        const limiter = new Transform({
          transform(chunk, enc, cb) {
            size += chunk.length
            if (size > MAX_UPLOAD_BYTES) cb(new HttpError(413, '文件过大（单个文件上限 1GB）'))
            else cb(null, chunk)
          },
        })
        await pipeline(req, limiter, store.createFileBlobWriteStream(id, tmpName))
        if (clientGone()) { discard(); return }
        if (size === 0) throw new HttpError(400, '文件为空')
        store.renameFileBlob(id, tmpName, storedName)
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
            parsed = parseDocx(store.readFileBlob(id, storedName))
          } catch (error) {
            throw new HttpError(400, `无法解析该 Word 文档：${error.message}`)
          }
          text = clipStoredText(parsed.markdown)
          record.headings = parsed.headings
          record.mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        } else if (kind === 'txt' || kind === 'markdown') {
          text = clipStoredText(store.readFileBlobHead(id, storedName))
        } else if (kind === 'pdf') {
          try {
            text = clipStoredText(await extractPdfText(store.fileBlobPath(id, storedName)))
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
  }
}
