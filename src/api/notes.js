import { genId } from '../store.js'
import { HttpError, sendJson } from '../http.js'
import { openSse } from '../sse.js'
import { str, detachFromOutlineAndSave, notePreviewText } from '../util.js'
import { pruneNoteRank, sanitizeNoteOrder } from '../note-order.js'
import { flattenOutline } from '../outline.js'
import { prepareLocalNote, runOpenCommand, zoteroAnnotationTarget, zoteroRefTarget } from '../open.js'
import { loadZoteroNoteMedia, locateZoteroImage, statZoteroImage, streamZoteroImage } from '../zotero-media.js'
import { mergeSamePageNotes } from '../note-merge.js'
import { rankChapterNotes } from '../note-rank.js'
import { suggestNoteClassification, createNoteRecord, updateNoteRecord, summarizeNote } from '../note-service.js'
import { runNoteSummary, runNoteLinkSuggestions, runNoteKeypoints, runReadingSummary } from '../note-ai.js'
import { createNoteZoteroHandlers } from './notes-sources.js'

export function createNoteHandlers(shared) {
  const { ctx, store, trash, zotero, history, mustProject, mustWritableProject, getAppAiPrefs } = shared
  return {
    ...createNoteZoteroHandlers(shared),

    /* ── notes ── */
    async listNotes(id, query) {
      mustProject(id)
      const notes = store.getNotes(id)
      const raw = query && (typeof query.get === 'function' ? query.get('summary') : query.summary)
      const rawQ = query && (typeof query.get === 'function' ? query.get('q') : query.q)
      const rawKind = query && (typeof query.get === 'function' ? query.get('kind') : query.kind)
      const kind = String(rawKind || '').trim()
      const q = String(rawQ || '').trim().toLowerCase()
      // 列表摘要只带 120 字预览，长笔记里靠后的词在前端匹配不到：带 q 时在服务端按全文（标题 / 正文纯文本 / 标签）筛选
      let filtered = kind ? notes.filter(n => n && n.kind === kind) : notes
      if (q) filtered = filtered.filter(n => `${n.title || ''} ${(n.tags || []).join(' ')} ${notePreviewText(n.content, Infinity)}`.toLowerCase().includes(q))
      return { notes: raw === '1' ? filtered.map(summarizeNote) : filtered, ...(q ? { q } : {}) }
    },

    async getNote(id, nid) {
      mustProject(id)
      const note = store.getNotes(id).find(n => n.id === nid)
      if (!note) throw new HttpError(404, '笔记不存在')
      return { note }
    },

    /**
     * 按需生成一条笔记的「AI 摘要」（卡片小标题）：不自动批量调用，由用户手动触发；
     * 只写 note.aiSummary，不改正文，也不动 updatedAt（排序 / 修改时间保持原样）。
     * body { provider, model }。
     */
    async summarizeNoteAi(id, nid, body) {
      const project = mustWritableProject(id)
      return runNoteSummary({ store, ctx, project, id, nid, body, getAppAiPrefs })
    },

    /** 笔记 → 候选章节挂接建议（只读，不写任何关联）：客户端确认后走大纲保存，应用前留快照。 */
    async suggestNoteLinks(id, nid, body) {
      const project = mustProject(id)
      return runNoteLinkSuggestions({ store, ctx, project, id, nid, body, getAppAiPrefs })
    },

    /**
     * 笔记「AI 要点」（3–5 条）：只读正文生成，只写 note.aiKeypoints，不改正文、不动 updatedAt。
     * body { provider, model }。
     */
    async noteKeypoints(id, nid, body) {
      const project = mustWritableProject(id)
      return runNoteKeypoints({ store, ctx, project, id, nid, body, getAppAiPrefs })
    },

    /**
     * 未挂章节笔记批量「✦ 建议归类」（只读候选，不写任何关联）。
     * 只考虑非批注、正文非空、当前不在任何章节 noteIds 里的笔记；服务端固定上限 40 条并返回 truncated。
     * body { provider, model, noteIds? }。
     */
    async suggestNotesClassify(id, body) {
      const project = mustProject(id)
      return suggestNoteClassification(store, ctx, project, id, body, getAppAiPrefs)
    },

    /**
     * 批注多选「合并为阅读小结」：只读生成预览（title + Markdown content），不写任何数据；
     * 客户端确认后走 POST /notes 新建一条笔记，原批注不变。
     * body { provider, model, annotationIds: string[] }。
     */
    async readingSummary(id, body) {
      const project = mustProject(id)
      return runReadingSummary({ store, ctx, project, id, body, getAppAiPrefs })
    },

    async createNote(id, body) {
      return store.withProject(id, async () => {
        mustWritableProject(id)
        return createNoteRecord(store, id, body)
      })
    },

    async updateNote(id, nid, body) {
      return store.withProject(id, async () => {
        mustWritableProject(id)
        return updateNoteRecord(store, history, id, nid, body)
      })
    },

    async deleteNote(id, nid, body) {
      return store.withProject(id, async () => {
        mustWritableProject(id)
        const notes = store.getNotes(id)
        const removedNote = notes.find(n => n.id === nid)
        if (!removedNote) throw new HttpError(404, '笔记不存在')
        const baseUpdatedAt = body && body.baseUpdatedAt !== undefined && body.baseUpdatedAt !== null ? String(body.baseUpdatedAt) : ''
        if (baseUpdatedAt && baseUpdatedAt !== String(removedNote.updatedAt || '')) {
          const err = new HttpError(409, '这条笔记在写入后已被修改，已取消删除；请确认后再试')
          err.code = 'NOTE_CONFLICT'
          throw err
        }
        trash.backupNote(id, removedNote)
        const next = notes.filter(n => n.id !== nid)
        store.saveNotes(id, next)
        const { chapters, project } = detachFromOutlineAndSave(store, id, 'noteIds', nid)
        const chapterIds = flattenOutline(chapters).map(x => x.node.id)
        const noteIds = next.map(n => n.id)
        if (project.noteRank) project.noteRank = pruneNoteRank(project.noteRank, { chapterIds, noteIds })
        if (project.noteOrder) project.noteOrder = sanitizeNoteOrder(project.noteOrder, { chapterIds, noteIds })
        project.updatedAt = new Date().toISOString()
        store.saveProject(project)
        return { ok: true, chapters, revision: project.outlineRevision || 0 }
      })
    },

    /**
     * 同页高亮合并（设计稿 §15.12 P1d）：把选中的笔记里所有「同一文献同一页 ≥2 条」的 Zotero 高亮批注合成一条。
     * body { noteIds }；保留最早创建的那条（id 不变），其余备份进回收站；章节材料 / 段落卡引用改指保留的那条。
     */
    async mergeNotes(id, body) {
      const project = mustWritableProject(id)
      const noteIds = (Array.isArray(body && body.noteIds) ? body.noteIds : []).filter(x => typeof x === 'string')
      if (!noteIds.length) throw new HttpError(400, '没有选择要合并的笔记')
      return mergeSamePageNotes(store, trash, project, { noteIds })
    },

    /**
     * 整理视图某列（章节）的「AI 相关性排序」：只排序与解释，不改章节关联与内容。
     * body { chapterId, provider, model }；结果写进 noteOrder[chapterId] 与 noteRank[chapterId]。
     */
    async rankNotes(id, body) {
      const project = mustWritableProject(id)
      return rankChapterNotes({ ctx, store, project, body: body || {} })
    },

    /* ── Zotero 内嵌截图与回链（P8）：右栏按需取；图从本机 Zotero 数据目录流式返回 ── */
    async noteZoteroMedia(id, nid) {
      const project = mustProject(id)
      const note = store.getNotes(id).find(n => n.id === nid)
      if (!note) throw new HttpError(404, '笔记不存在')
      const s = note.source || {}
      if (!s.annotationId || (s.kind !== 'zotero-note' && s.kind !== 'zotero-annotation' && s.kind !== 'zotero')) {
        return { images: [], citations: [], referred: [] }
      }
      const libraryID = project.zotero && project.zotero.libraryID
      const parsed = await loadZoteroNoteMedia(zotero, { annotationId: s.annotationId, libraryID })
      const images = (parsed.images || []).map((im, i) => ({
        index: i,
        page: im.page || '',
        color: im.color || '',
        key: im.annotationKey || '',
        att: im.attachmentKey || '',
        pdfKey: im.pdfKey || '',
        url: im.url || '',
        w: im.w || '',
        h: im.h || '',
        exists: !!locateZoteroImage(im.annotationKey, im.attachmentKey),
      }))
      // citations：Zotero 笔记里行内引文的原文与 Zotero 定位链接（笔记右栏把正文里的同文引文变成回链）
      const citations = (parsed.citations || []).map(c => ({
        text: c.text || '',
        url: c.url || '',
        page: c.page || '',
        annotationKey: c.annotationKey || '',
        itemKey: c.itemKey || '',
      })).filter(c => c.text && c.url)
      return { images, citations, referred: parsed.referred || [], ...(parsed.offline ? { offline: true } : {}) }
    },

    async zoteroImage(req, res, id) {
      mustProject(id)
      let key = ''
      let att = ''
      try {
        const u = new URL(req.url || '/', 'http://local')
        key = u.searchParams.get('key') || ''
        att = u.searchParams.get('att') || ''
      } catch { /* ignore */ }
      const hit = locateZoteroImage(key, att)
      if (!hit) {
        sendJson(res, 404, { error: '截图未找到' })
        return undefined
      }
      const stat = statZoteroImage(hit)
      if (!stat) {
        sendJson(res, 404, { error: '截图未找到' })
        return undefined
      }
      const etag = `"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`
      const baseHeaders = {
        'content-type': hit.mime,
        'content-length': stat.size,
        'x-content-type-options': 'nosniff',
        'cache-control': 'private, max-age=86400',
        etag,
        'last-modified': stat.mtime.toUTCString(),
      }
      // 浏览器缓存二次校验：同一张截图重开详情零下载（304）
      if (req && req.headers && req.headers['if-none-match'] === etag) {
        res.writeHead(304, { 'cache-control': baseHeaders['cache-control'], etag, 'last-modified': baseHeaders['last-modified'] })
        res.end()
        return undefined
      }
      res.writeHead(200, baseHeaders)
      const imageStream = streamZoteroImage(hit)
      // headers 已发出后读取失败：只断开当前响应，不能让 ReadStream 的 error 变成未捕获异常
      imageStream.on('error', () => { if (!res.destroyed) res.destroy() })
      imageStream.pipe(res)
      return undefined
    },

    /**
     * 批次 11：Zotero 截图按需固化到项目文件库。
     * 展示仍走 /zotero-image 实时路由（不批量复制）；只有用户把截图 / 带截图的笔记插入正文时，
     * 才把本机 Zotero 数据目录里的原图复制成项目自己的图片文件（kind=image），
     * 供 figure 节点、离线阅读与导出使用。按截图标识（批注 key，退化为附件 key）去重，重复插入复用同一文件。
     */
    async zoteroImageMaterialize(id, body) {
      return store.withProject(id, async () => {
        mustWritableProject(id)
        const key = str(body && body.key).trim()
        const att = str(body && body.att).trim()
        const page = str(body && body.page).trim().slice(0, 40)
        const itemKey = str(body && body.itemKey).trim().slice(0, 64)
        if (!key && !att) throw new HttpError(400, '缺少截图标识')
        if (!/^[A-Za-z0-9]{1,64}$/.test(key) && key) throw new HttpError(400, '截图标识不合法')
        if (!/^[A-Za-z0-9]{1,64}$/.test(att) && att) throw new HttpError(400, '截图标识不合法')
        const sig = key || ('att:' + att)
        const files = store.getFiles(id)
        const onDisk = rec => !!rec && store.fileBlobExists(id, rec.storedName || rec.id)
        const existing = files.find(f => f && f.kind === 'image' && f.zoteroShot && f.zoteroShot.sig === sig)
        if (existing && onDisk(existing)) return { file: existing, reused: true }
        const hit = locateZoteroImage(key, att)
        if (!hit) throw new HttpError(404, '本机 Zotero 数据目录里找不到这张截图；可在 Zotero 中打开确认原图仍在本地')
        const extMatch = String(hit.path || '').toLowerCase().match(/\.[a-z0-9]{1,8}$/)
        const ext = extMatch ? extMatch[0] : '.png'
        const fid = genId('f')
        const storedName = `${fid}${ext}`
        const safeKey = key || att
        const nameBase = `Zotero截图${page ? '-p' + page.replace(/[^\w.-]+/g, '_') : ''}-${safeKey}`
        const copied = store.copyFileBlobFrom(id, storedName, hit.path)
        const record = {
          id: fid,
          name: nameBase + ext,
          relPath: nameBase + ext,
          kind: 'image',
          mime: hit.mime,
          size: copied ? copied.size : 0,
          storedName,
          hasText: false,
          headings: [],
          createdAt: new Date().toISOString(),
          zoteroShot: { sig, key, att, page, itemKey },
        }
        const next = existing ? files.filter(f => f !== existing) : files.slice()
        next.push(record)
        store.saveFiles(id, next)
        store.touchProject(id)
        return { file: record, reused: false }
      })
    },

    async openTarget(id, body) {
      mustProject(id)
      const kind = str(body.kind)
      const targetId = str(body.id || body.key)
      if (kind === 'url') {
        // 只放行 Zotero 自己的 zotero:// 链接（如 "Referred in" 回链 zotero://note/u/<key>/…）；
        // 字符白名单收窄，避免引号 / 空白 / 控制字符进入打开命令
        if (!/^zotero:\/\/(?:note|select|open-pdf)\/[A-Za-z0-9/_.?=&%-]+$/i.test(targetId)) throw new HttpError(400, '只允许打开 Zotero 链接')
        await runOpenCommand(targetId)
        return { ok: true, mode: 'zotero', target: targetId }
      }
      if (kind === 'annotation') {
        const noteId = str(body.noteId || targetId)
        const annotationId = str(body.annotationId)
        const book = store.getNotes(id).find(n => n && n.id === noteId && n.kind === 'zotero-annotations')
        if (!book) throw new HttpError(404, '批注笔记不存在')
        const entry = (Array.isArray(book.annotations) ? book.annotations : []).find(e => e && e.annotationId === annotationId)
        if (!entry) throw new HttpError(404, '批注条目不存在')
        const itemKey = str(book.source && book.source.itemKey)
        const ref = (store.getEffectiveRefs(id) || []).find(r => r.key === itemKey) || null
        const target = zoteroAnnotationTarget(book, entry, ref)
        if (!target.url) throw new HttpError(400, '这条批注没有可定位的 Zotero 位置')
        await runOpenCommand(target.url)
        return { ok: true, mode: 'zotero', target: target.url, ...(target.notice ? { notice: target.notice } : {}) }
      }
      if (kind === 'ref') {
        const ref = store.getEffectiveRefs(id).find(r => r.key === targetId)
        if (!ref) throw new HttpError(404, '文献不存在')
        const resolved = await zoteroRefTarget(ref)
        if (!resolved.url) throw new HttpError(400, '这篇文献没有可定位的 Zotero 位置')
        await runOpenCommand(resolved.url)
        return { ok: true, mode: 'zotero', target: resolved.url, ...(resolved.notice ? { notice: resolved.notice } : {}) }
      }
      if (kind === 'note') {
        // 打开笔记会写下 notes/<id>.md，并可能把外部修改导回 notes.json；归档只读项目一律拒绝
        mustWritableProject(id)
        const localOnly = !!(body && body.app === 'default')
        const result = await store.withProject(id, async () => prepareLocalNote(store, id, targetId, { localOnly }))
        if (result.url) {
          await runOpenCommand(result.url)
          return { ok: true, mode: 'zotero', target: result.url, ...(result.notice ? { notice: result.notice } : {}) }
        }
        await runOpenCommand(result.file)
        const out = { ok: true, mode: 'default-app', path: result.file }
        if (result.importedNote) out.note = result.importedNote
        return out
      }
      if (kind === 'file') {
        const rec = store.getFiles(id).find(f => f.id === targetId)
        if (!rec) throw new HttpError(404, '资料不存在')
        const blobName = rec.storedName || rec.id
        if (!store.fileBlobExists(id, blobName)) throw new HttpError(404, '资料文件已丢失')
        const full = store.fileBlobPath(id, blobName)
        await runOpenCommand(full)
        return { ok: true, mode: 'default-app', path: full }
      }
      throw new HttpError(400, '不支持的打开类型')
    },
  }
}
