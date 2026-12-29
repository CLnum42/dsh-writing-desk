/** 数据目录位置接口：读取当前/生效位置、首次设置、更改位置（切换或迁移）、回退、重试、清理残留。 */
export function createLocationHandlers(location) {
  return {
    async dataLocation() { return location.info() },
    async setDataLocation(body) { return location.setInitialLocation(body || {}) },
    async changeDataLocation(body) { return location.changeLocation(body || {}) },
    async revertDataLocation() { return location.revertLocation() },
    async retryDataLocation() { return location.retryLocation() },
    async cleanupLocationTarget(body) { return location.cleanupIncompleteTarget(body || {}) },
  }
}