export function createTrashHandlers(shared) {
  const { trash } = shared
  return {
    async listTrash() {
      return trash.list()
    },
    async restoreTrash(body) {
      return trash.restore(body || {})
    },
    async emptyTrash() {
      return trash.empty()
    },
  }
}
