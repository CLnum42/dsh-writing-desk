import { genId } from '../store.js'
import { HttpError } from '../http.js'
import { str } from '../util.js'
import { openSse } from '../sse.js'
import {
  importZoteroNotes,
  listZoteroCandidates as collectZoteroCandidates,
  adoptZoteroNotes as adoptZoteroDrafts,
  checkZoteroSync as checkZoteroChanges,
  applyZoteroSync as applyZoteroChanges,
  rebaseNoteToLocal,
  resolveZoteroConflict as resolveZoteroConflictByAction,
  publishNoteToZotero,
  detachZoteroNote as detachZoteroSource,
} from '../zotero-sync.js'
import { checkAnnotationSync as checkAnnotationChanges, applyAnnotationSync as applyAnnotationChanges, cleanupDeletedAnnotations, markAnnotationsSeen, foldLegacyAnnotations } from '../note-annotations.js'

/** 笔记来源相关处理器：本地文件转笔记、Zotero 导入/候选/再同步/发布与冲突处置。 */
export function createNoteZoteroHandlers(shared) {
  const { store, zotero, trash, mustProject, mustWritableProject } = shared
  /** 导入 / 采纳入口只落 Zotero 子笔记（批注走「同步批注」进入文献批注）；写完顺手折叠遗留的旧格式批注（幂等）。 */
  const foldAnnotations = id => store.withProject(id, async () => {
    const p = store.getProject(id)
    if (p) foldLegacyAnnotations(store, p, { trash })
  })
  /** 本地资料 → 笔记的共用骨架：校验 fileId / 文件存在 → 由 spec 校验类型与产出正文 / 分类字段 → 入库并 touchProject。 */
  const createNoteFromFile = (id, body, spec) => store.withProject(id, async () => {
    mustWritableProject(id)
    const fid = str(body && body.fileId)
    if (!fid) throw new HttpError(400, '缺少 fileId')
    const file = store.getFiles(id).find(f => f.id === fid)
    if (!file) throw new HttpError(404, '文件不存在')
    spec.check(file)
    const source = spec.source(file)
    const notes = store.getNotes(id)
    // 上传成功后网络响应丢失 / 重复点击重试时，同一资料文件只转出一条笔记。
    const existing = notes.find(n => n && n.source && n.source.kind === source.kind && n.source.fileId === fid)
    if (existing) return { note: existing, replayed: true }
    const content = spec.content ? spec.content(file, fid) : ''
    const now = new Date().toISOString()
    const baseName = String(file.name || spec.fallbackTitle || '').replace(/\.[^.]+$/, '').trim() || spec.fallbackTitle
    const note = {
      id: genId('n'),
      title: baseName,
      content,
      kind: spec.kind,
      tags: [],
      source,
      createdAt: now,
      updatedAt: now,
      processedAt: null,
    }
    notes.push(note)
    store.saveNotes(id, notes)
    store.touchProject(id)
    return { note }
  })
  return {
    /** 导入 Zotero 子笔记（不含高亮批注）。body.stream=true 时走 SSE：逐条文献汇报进度，客户端断开即停止抓取（已抓到的仍会入库）。 */
    async importZoteroNotes(req, res, id, body) {
      const project = mustWritableProject(id)
      if (!body || body.stream !== true) {
        const r = await importZoteroNotes(store, zotero, project, body || {})
        await foldAnnotations(id)
        return r
      }
      const sse = openSse(req, res)
      const result = await importZoteroNotes(store, zotero, project, body, {
        onProgress: p => sse.send({ type: 'progress', done: p.done, total: p.total, key: p.key, title: p.title }),
        isAborted: () => sse.isAborted(),
      })
      await foldAnnotations(id)
      sse.send({ type: 'done', added: result.added, updated: result.updated, skipped: result.skipped, cancelled: result.cancelled === true })
      sse.close()
      return undefined
    },

    /**
     * 候选池：抓取所选文献条目的 Zotero 子笔记（不落盘，不含高亮批注），供「挑选笔记」面板筛选。
     * body: { itemKeys?: string[] }（不传 = 项目全部文献）。
     */
    async zoteroCandidates(id, body) {
      const project = mustProject(id)
      return collectZoteroCandidates(store, zotero, project, body || {})
    },

    /**
     * 采纳勾选的候选：body { keys: string[] }。
     * 服务端按 key 重新抓取，不信任客户端传来的正文；已在项目里的候选一律跳过。
     */
    async adoptZoteroNotes(id, body) {
      const project = mustWritableProject(id)
      const keys = (Array.isArray(body && body.keys) ? body.keys : []).filter(k => typeof k === 'string')
      if (!keys.length) throw new HttpError(400, '没有选择任何笔记')
      const result = await adoptZoteroDrafts(store, zotero, project, { keys })
      await foldAnnotations(id)
      return { added: result.added, skipped: result.skipped, ignored: result.ignored }
    },

    /**
     * 图片文件 → 图片笔记：把已上传的图片资料变成一条笔记（正文用图片本身，标题默认取文件名）。
     * body: { fileId }
     */
    async createImageNote(id, body) {
      return createNoteFromFile(id, body, {
        check: file => {
          if (file.kind !== 'image') throw new HttpError(400, '只能把图片文件导入为图片笔记')
        },
        kind: 'image-note',
        fallbackTitle: '图片',
        source: file => ({ kind: 'image-file', fileId: file.id, fileName: file.name }),
      })
    },

    /**
     * 本机 Word / Markdown / 纯文本 / 有文字层的 PDF → 一条完整的独立 Markdown 笔记（不切块、不挑选）。
     * DOCX 与 PDF 的文字提取在上传时已完成（parseDocx → Markdown / extractPdfText），这里直接取提取后的全文。
     */
    async createFileNote(id, body) {
      return createNoteFromFile(id, body, {
        check: file => {
          if (!['docx', 'markdown', 'txt', 'pdf'].includes(file.kind)) throw new HttpError(400, '只能把 Word / Markdown / 文本 / PDF 文件导入为笔记')
        },
        content: (file, fid) => {
          const content = String(store.getFileText(id, fid) || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim()
          if (file.kind === 'pdf' && !content) throw new HttpError(400, '无法直接提取文字（可能是扫描版 PDF），请粘贴摘录')
          return content
        },
        kind: 'markdown',
        fallbackTitle: '未命名笔记',
        source: file => ({ kind: 'local-file', fileId: file.id, fileName: file.name, fileKind: file.kind }),
      })
    },

    /** 再同步第 1 步：对照 Zotero 检查项目里来自 Zotero 的笔记有哪些改动（只读）。 */
    async checkZoteroSync(id) {
      const project = mustProject(id)
      return checkZoteroChanges(store, zotero, project)
    },

    /** 再同步第 2 步：按勾选的笔记更新（服务端重新抓取；手动改过 / Zotero 里已找不到的跳过）。body { noteIds } */
    async applyZoteroSync(id, body) {
      const project = mustWritableProject(id)
      const noteIds = (Array.isArray(body && body.noteIds) ? body.noteIds : []).filter(x => typeof x === 'string')
      if (!noteIds.length) throw new HttpError(400, '没有选择要更新的笔记')
      return applyZoteroChanges(store, zotero, project, { noteIds })
    },

    /** 「取消手动修改标记」：把 Zotero 来源笔记的同步基线重置为当前本地内容，之后可在同步面板里选择更新为 Zotero 版本。 */
    async clearZoteroEdited(id, nid) {
      mustWritableProject(id)
      const r = await rebaseNoteToLocal(store, id, nid)
      if (!r) throw new HttpError(404, '笔记不存在')
      return { note: r.note, changed: r.changed }
    },

    /** P2 发布为 Zotero 子笔记（显式单向出口）：create / update 先查后写，内容未变不重复写。 */
    async publishNoteToZotero(id, nid) {
      const project = mustWritableProject(id)
      const r = await publishNoteToZotero(store, zotero, project, nid)
      if (r.reason === 'not-found') throw new HttpError(404, '笔记不存在')
      if (r.reason === 'not-publishable') throw new HttpError(409, '只有来自 Zotero 的笔记才能发布为 Zotero 子笔记；独立笔记不回写')
      if (r.reason === 'unsupported') throw new HttpError(503, '当前 Zotero 连接不支持写入笔记')
      return r
    },

    /** P1 冲突三选：take-remote（采用 Zotero）/ keep-local（保留我的）/ fork-both（并存两条）。 */
    async resolveZoteroConflict(id, nid, action) {
      const project = mustWritableProject(id)
      if (!['take-remote', 'keep-local', 'fork-both'].includes(action)) throw new HttpError(400, '不支持的冲突处置方式')
      const r = await resolveZoteroConflictByAction(store, zotero, project, nid, action)
      if (r.reason === 'not-found') throw new HttpError(404, '笔记不存在')
      if (r.reason === 'not-zotero') throw new HttpError(409, '这条笔记不是来自 Zotero，无需同步')
      if (r.reason === 'source-gone') throw new HttpError(409, 'Zotero 里已找不到这条笔记的来源，可在同步面板里把它转为独立笔记')
      if (r.reason === 'item-gone') throw new HttpError(409, '这条笔记所属的文献已不在项目文献池里')
      // already-handled：并发处置中另一次请求已完成，返回 200 changed:false 让界面平滑刷新
      return r
    },

    /** 批注笔记再同步第 1 步：对照 Zotero 检查各文献批注的新增 / 变化 / 删除（只读）。body { itemKeys? } */
    async checkAnnotationSync(id, body) {
      const project = mustProject(id)
      return checkAnnotationChanges(store, zotero, project, body || {})
    },

    /** 批注笔记再同步第 2 步：按决策重抓并写入批注笔记。body { decisions: [{ itemKey, add?, update? }] } */
    async applyAnnotationSync(id, body) {
      const project = mustWritableProject(id)
      return applyAnnotationChanges(store, zotero, project, body || {})
    },

    /** 清理批注笔记里「Zotero 来源已删除」的条目（整篇笔记保留；写前备份）。 */
    async cleanupAnnotationNote(id, nid) {
      const project = mustWritableProject(id)
      const r = await cleanupDeletedAnnotations(store, project, nid)
      return { removed: r.removed, note: r.note }
    },

    /** 打开批注笔记后清掉「新增」标记。 */
    async seenAnnotationNote(id, nid) {
      const project = mustWritableProject(id)
      const r = await markAnnotationsSeen(store, project, nid)
      return { cleared: r.cleared, note: r.note }
    },

    /** 「转为独立笔记」：解除与 Zotero 来源的同步关系，正文 / 标题 / 标签 / 章节关联保留，来源记入 originalSource。 */
    async detachZoteroNote(id, nid) {
      mustWritableProject(id)
      const r = await detachZoteroSource(store, id, nid)
      if (!r) throw new HttpError(404, '笔记不存在')
      return { note: r.note, changed: r.changed }
    },

  }
}
