import { searchProjectBook, previewProjectReplace, applyProjectReplace } from '../book-search.js'

/** 全书搜索与替换：只读搜索、差异预览、带预览校验与自动快照的批量替换。 */
export function createBookSearchHandlers(shared) {
  const { store, mustProject, mustWritableProject } = shared
  return {
    async searchBook(id, body = {}) {
      mustProject(id)
      return searchProjectBook(store, id, body)
    },
    async previewBookReplace(id, body = {}) {
      mustProject(id)
      return previewProjectReplace(store, id, body)
    },
    async applyBookReplace(id, body = {}) {
      return applyProjectReplace(store, id, body, { mustWritableProject })
    },
  }
}
