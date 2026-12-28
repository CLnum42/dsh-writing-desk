import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { genId } from './store.js'
import { HttpError } from './http.js'
import { str, sanitizeRelPath, baseNameOf, clipStoredText } from './util.js'
import { parseDocx, inferKind, inferMime, extractPdfText } from './files.js'

const MAX_UPLOAD_BYTES = 1024 * 1024 * 1024

/** 资料上传（Base64 JSON 与流式原始请求）落盘、文本提取与索引更新。 */
export function createFileIngestService({ store, mustWritableProject, extractPdfText: extractPdf = extractPdfText }) {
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
      const stageName = `${fid}.upload`
      let text = ''
      let landed = false
      let succeeded = false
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
      try {
        // 上传先写数据目录外的暂存区：解析/提取期间即使发生备份恢复覆盖或目录换位，
        // 也不会在项目目录里留下不被 files.json 引用的孤儿附件。
        store.writeUploadStage(stageName, buf)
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
          try {
            text = clipStoredText(await extractPdf(store.uploadStagePath(stageName)))
          } catch {
            text = ''
          }
        }
        record.hasText = Boolean(text)
        return await store.withProject(id, () => {
          mustWritableProject(id)
          store.commitUploadStage(id, stageName, storedName)
          landed = true
          if (text) store.saveFileText(id, fid, text)
          const files = store.getFiles(id)
          files.push(record)
          store.saveFiles(id, files)
          store.touchProject(id)
          succeeded = true
          return { file: { ...record, text, hasText: Boolean(text) } }
        })
      } finally {
        try { store.removeUploadStage(stageName) } catch { /* ignore */ }
        if (landed && !succeeded) {
          // 元数据保存失败时回滚本次已落盘的附件与提取文字，避免留下界面不可见的孤儿文件
          try { store.removeFileBlob(id, storedName) } catch { /* ignore */ }
          try { store.deleteFileText(id, fid) } catch { /* ignore */ }
        }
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
      const stageName = `${fid}.upload`
      let size = 0
      let landed = false
      let succeeded = false
      // 客户端取消上传（AbortController.abort）时连接会断开：即使正文已经收完、正在提取文字，也必须放弃，
      // 否则会落盘成客户端不知道的“幽灵”资料。
      let aborted = false
      const markAborted = () => { if (!res.writableEnded) aborted = true }
      req.on('aborted', markAborted)
      res.on('close', markAborted)
      const clientGone = () => aborted || res.destroyed
      const cleanupUpload = () => {
        try { store.removeUploadStage(stageName) } catch { /* ignore */ }
        if (landed && !succeeded) {
          try { store.removeFileBlob(id, storedName) } catch { /* ignore */ }
          try { store.deleteFileText(id, fid) } catch { /* ignore */ }
        }
      }
      try {
        const limiter = new Transform({
          transform(chunk, enc, cb) {
            size += chunk.length
            if (size > MAX_UPLOAD_BYTES) cb(new HttpError(413, '文件过大（单个文件上限 1GB）'))
            else cb(null, chunk)
          },
        })
        try {
          await pipeline(req, limiter, store.createUploadStageWriteStream(stageName))
          if (clientGone()) return
          if (size === 0) throw new HttpError(400, '文件为空')
        } catch (error) {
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
        if (clientGone()) return
        let text = ''
        try {
          if (kind === 'docx') {
            if (size > 128 * 1024 * 1024) throw new HttpError(413, 'Word 文档过大（上限 128MB），无法提取文字；请拆分后再上传')
            let parsed
            try {
              parsed = parseDocx(store.readUploadStage(stageName))
            } catch (error) {
              throw new HttpError(400, `无法解析该 Word 文档：${error.message}`)
            }
            text = clipStoredText(parsed.markdown)
            record.headings = parsed.headings
            record.mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
          } else if (kind === 'txt' || kind === 'markdown') {
            text = clipStoredText(store.readUploadStageHead(stageName))
          } else if (kind === 'pdf') {
            try {
              text = clipStoredText(await extractPdf(store.uploadStagePath(stageName)))
            } catch {
              text = ''
            }
          }
        } catch (error) {
          if (clientGone()) return
          throw error instanceof HttpError ? error : new HttpError(500, error.message)
        }
        record.hasText = Boolean(text)
        // 提取文字如果是同步的，会挡住事件循环；让出一次，给“提取期间客户端已断开”的连接事件一个被处理的机会。
        await new Promise(r => setImmediate(r))
        if (clientGone()) return
        try {
          return await store.withProject(id, () => {
            mustWritableProject(id)
            if (clientGone()) return undefined
            store.commitUploadStage(id, stageName, storedName)
            landed = true
            if (text) store.saveFileText(id, fid, text)
            const files = store.getFiles(id)
            files.push(record)
            store.saveFiles(id, files)
            store.touchProject(id)
            succeeded = true
            return { file: record }
          })
        } catch (error) {
          if (clientGone()) return
          throw error
        }
      } finally {
        cleanupUpload()
      }
    },
  }
}