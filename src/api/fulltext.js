/**
 * 文献全文派生层 HTTP 接口（P0，见 docs/文献全文与资料池方案.md §4.5）。
 *
 *   GET    /projects/:pid/fulltext/status?attachmentKey=…   本项目文献附件的全文状态
 *   POST   /projects/:pid/fulltext/extract                  提取全文（auto / pdftotext / epub-pandoc）
 *   GET    /projects/:pid/fulltext/doc?attachmentKey=…      读派生全文（meta + markdown）
 *   DELETE /projects/:pid/fulltext/doc                      删除某附件的派生缓存
 *   GET    /derived/status                                  derived/ 占用
 *   DELETE /derived                                         清理全部派生缓存（全文 + 索引）
 */
import { HttpError } from '../http.js'
import * as Fulltext from '../fulltext/index.js'

export function createFulltextHandlers(shared) {
  const { store, mustProject, mustWritableProject } = shared
  const refsOf = id => store.getEffectiveRefs(id)

  const requireAttachment = (id, attachmentKey) => {
    const key = String(attachmentKey || '').trim()
    if (!key) throw new HttpError(400, '缺少附件标识（attachmentKey）')
    const target = Fulltext.findProjectAttachment(refsOf(id), key)
    if (!target) throw new HttpError(404, '本项目文献中没有这个附件')
    return target
  }

  return {
    async fulltextStatus(id, query) {
      mustProject(id)
      const q = query && typeof query.get === 'function' ? query : null
      const attachmentKey = q ? String(q.get('attachmentKey') || '').trim() : ''
      const refKey = q ? String(q.get('refKey') || '').trim() : ''
      return Fulltext.projectFulltextStatus(store, refsOf(id), { attachmentKey, refKey })
    },

    async fulltextExtract(id, body) {
      mustWritableProject(id)
      const b = body && typeof body === 'object' ? body : {}
      const target = requireAttachment(id, b.attachmentKey)
      return Fulltext.extractAttachment(store, target.ref, target.att, { mode: b.mode || 'auto' })
    },

    async fulltextDoc(id, query) {
      mustProject(id)
      const attachmentKey = query && typeof query.get === 'function' ? query.get('attachmentKey') : ''
      const target = requireAttachment(id, attachmentKey)
      const doc = Fulltext.readFulltext(store, target.att.key)
      if (!doc) throw new HttpError(404, '这篇文献还没有提取全文')
      return {
        attachmentKey: target.att.key,
        refKey: String(target.ref.key || ''),
        refTitle: String(target.ref.title || ''),
        pdfKey: String(target.ref.pdfKey || target.att.key),
        meta: doc.meta,
        markdown: doc.markdown,
      }
    },

    async fulltextDelete(id, body) {
      mustProject(id)
      const target = requireAttachment(id, body && body.attachmentKey)
      return Fulltext.deleteFulltext(store, target.att.key)
    },

    async derivedStatus() {
      return Fulltext.derivedStats(store)
    },

    async cleanDerived() {
      return Fulltext.cleanDerived(store)
    },
  }
}