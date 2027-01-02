import { HttpError } from '../http.js'
import {
  listPlanVersions, createPlanVersion, getPlanVersionSnapshot, updatePlanVersionMeta, restorePlanVersion, planRevisionOf,
} from '../plan-versions.js'

export function createPlanVersionHandlers(shared) {
  const { store, mustProject, mustWritableProject } = shared
  return {
    async listPlanVersions(id) {
      const project = mustProject(id)
      return { versions: listPlanVersions(store, id), planRevision: planRevisionOf(project) }
    },

    async createPlanVersion(id, body) {
      return store.withProject(id, async () => {
        const project = mustWritableProject(id)
        const entry = createPlanVersion(store, id, {
          label: body && body.label, note: body && body.note, reason: 'manual', planRevision: planRevisionOf(project),
        })
        return { version: entry, versions: listPlanVersions(store, id), planRevision: planRevisionOf(project) }
      })
    },

    async getPlanVersion(id, vid) {
      mustProject(id)
      return { version: getPlanVersionSnapshot(store, id, vid) }
    },

    async updatePlanVersionMeta(id, vid, body) {
      return store.withProject(id, async () => {
        mustWritableProject(id)
        const res = updatePlanVersionMeta(store, id, vid, body || {})
        if (!res) throw new HttpError(404, '版本不存在')
        return res
      })
    },

    async restorePlanVersion(id, vid, body) {
      return store.withProject(id, async () => {
        mustWritableProject(id)
        return restorePlanVersion(store, id, vid, body || {})
      })
    },
  }
}
