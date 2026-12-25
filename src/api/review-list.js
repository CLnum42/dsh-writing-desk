import { HttpError } from '../http.js'
import {
  applyReviewRecord,
  isValidRevisionFingerprint,
  normalizeReviewList,
} from '../shared/review-checklist.js'

export function createReviewHandlers(shared) {
  const { store, mustProject, mustWritableProject } = shared
  return {
    /* ── P0-3 修订清单（项目级持久化）── */
    async getReviewList(id) {
      mustProject(id)
      return { reviewList: normalizeReviewList(store.getReviewList(id)) }
    },

    /** 单条状态写入：pending = 移出清单；ignored / resolved = 写入项目 review-list.json。 */
    async updateReviewItem(id, fp, body) {
      mustWritableProject(id)
      if (!isValidRevisionFingerprint(fp)) throw new HttpError(400, '无效的修订条目指纹')
      const status = body && body.status
      if (!['pending', 'ignored', 'resolved'].includes(status)) throw new HttpError(400, '无效的修订状态')
      return store.withProject(id, async () => {
        const list = normalizeReviewList(store.getReviewList(id))
        const next = applyReviewRecord(list, fp, body, new Date().toISOString())
        store.saveReviewList(id, next)
        return { reviewList: next }
      })
    },
  }
}