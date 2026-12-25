import { HttpError } from '../http.js'
import { detachFromOutlineAndSave } from '../util.js'
import { inlineSafeMime } from '../files.js'
import { createFileIngestService } from '../file-ingest.js'

export function createFileHandlers(shared) {
  const { store, trash, mustProject, mustWritableProject } = shared
  const ingest = createFileIngestService({ store, mustWritableProject })
  return {
    /* ── files ── */
    async listFiles(id) {
      mustProject(id)
      return { files: store.getFiles(id).map(f => ({ ...f, hasText: Boolean(f.hasText) })) }
    },

    async fileText(id, fid) {
      mustProject(id)
      const rec = store.getFiles(id).find(f => f.id === fid)
      if (!rec) throw new HttpError(404, '文件不存在')
      const text = store.getFileText(id, fid)
      return { text, hasText: Boolean(text) }
    },

    async uploadFile(id, body) {
      return ingest.uploadFile(id, body)
    },

    async uploadFileRaw(req, res, id) {
      return ingest.uploadFileRaw(req, res, id)
    },

    async fileRaw(req, res, id, fid) {
      mustProject(id)
      const files = store.getFiles(id)
      const rec = files.find(f => f.id === fid)
      if (!rec) throw new HttpError(404, '文件不存在')
      const blobName = rec.storedName || fid
      const stat = store.fileBlobStat(id, blobName)
      if (!stat) throw new HttpError(404, '文件已丢失')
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
      const pipeBlob = stream => {
        // headers 已发出后若真正打开文件失败，结束连接即可；不能让 ReadStream 的 error 变成未捕获异常
        stream.on('error', () => { if (!res.destroyed) res.destroy() })
        stream.pipe(res)
      }
      if (range) {
        const m = /^bytes=(\d*)-(\d*)$/.exec(String(range).trim())
        if (m && (m[1] !== '' || m[2] !== '')) {  // 两端都为空的「bytes=-」是非法范围，按 RFC 忽略该头、整份返回 200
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
            pipeBlob(store.createFileBlobReadStream(id, blobName, { start, end }))
            return undefined
          }
          res.writeHead(416, { 'content-range': `bytes */${total}` })
          res.end()
          return undefined
        }
      }
      res.writeHead(200, { ...headers, 'content-length': total })
      pipeBlob(store.createFileBlobReadStream(id, blobName))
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
        const { chapters, project, revision } = detachFromOutlineAndSave(store, id, 'fileIds', fid)
        project.updatedAt = new Date().toISOString()
        store.saveProject(project)
        return { ok: true, chapters, revision }
      })
    },

  }
}
