export function createReviewStore({ fileOf, readJson, writeJson }) {
  /* ── P0-3 修订清单：项目级 review-list.json，只存已忽略 / 已解决问题，未处理不落盘 ── */
  function getReviewList(id) {
    return readJson(fileOf(id, 'review-list.json'), null)
  }
  function saveReviewList(id, doc) {
    writeJson(fileOf(id, 'review-list.json'), doc)
    return doc
  }
  return { getReviewList, saveReviewList }
}