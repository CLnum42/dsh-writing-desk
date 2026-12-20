import { HttpError } from '../http.js'

/** P2：本地自动修订历史接口（只读列表 / 读取；恢复前自动把当前状态再留一份）。 */
export function createHistoryHandlers(shared) {
  const { store, history, mustProject, mustWritableProject } = shared
  return {
    async listNoteHistory(id, nid) {
      mustProject(id)
      if (!store.getNotes(id).some(n => n.id === nid)) throw new HttpError(404, '笔记不存在')
      return { noteId: nid, entries: history.listNoteEntries(id, nid) }
    },

    async getNoteHistoryEntry(id, nid, entryId) {
      mustProject(id)
      return { entry: history.readNoteEntry(id, nid, entryId) }
    },

    async restoreNoteHistory(id, nid, body) {
      return store.withProject(id, async () => {
        mustWritableProject(id)
        const entryId = String((body && body.entryId) || '').trim()
        if (!entryId) throw new HttpError(400, '缺少 entryId')
        return history.restoreNote(id, nid, entryId)
      })
    },

    async listChapterHistory(id, cid) {
      mustProject(id)
      if (!store.getChapterState(id, cid)) throw new HttpError(404, '章节不存在')
      return { chapterId: cid, entries: history.listChapterEntries(id, cid) }
    },

    async getChapterHistoryEntry(id, cid, entryId) {
      mustProject(id)
      return { entry: history.readChapterEntry(id, cid, entryId) }
    },

    async restoreChapterHistory(id, cid, body) {
      return store.withProject(id, async () => {
        mustWritableProject(id)
        const entryId = String((body && body.entryId) || '').trim()
        if (!entryId) throw new HttpError(400, '缺少 entryId')
        return history.restoreChapter(id, cid, entryId)
      })
    },
  }
}