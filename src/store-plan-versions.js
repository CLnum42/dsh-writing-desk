import fs from 'node:fs'
import path from 'node:path'
import { planEntriesFromChapters, planEntriesSummary } from './shared/plan-version.js'

/** 独立提纲版本库（plan-versions.json 索引 + plan-versions/<id>.json 快照），与正文版本存储平行。 */
export function createPlanVersionStore({ fileOf, readJson, writeJson }) {
  const indexFile = id => fileOf(id, 'plan-versions.json')
  const dirOfProject = id => path.dirname(fileOf(id, 'plan-versions.json'))
  const snapFile = (id, vid) => path.join(dirOfProject(id), 'plan-versions', `${vid}.json`)

  const getPlanVersionIndex = id => {
    const raw = readJson(indexFile(id), [])
    return Array.isArray(raw) ? raw : []
  }
  const savePlanVersionIndex = (id, index) => writeJson(indexFile(id), Array.isArray(index) ? index : [])
  const savePlanVersionSnapshot = (id, snapshot) => {
    const dir = path.join(dirOfProject(id), 'plan-versions')
    fs.mkdirSync(dir, { recursive: true })
    writeJson(snapFile(id, snapshot.id), snapshot)
  }
  const getPlanVersionSnapshot = (id, vid) => {
    if (!/^[\w-]+$/.test(String(vid || ''))) return null
    try {
      const raw = readJson(snapFile(id, vid), null)
      return raw && typeof raw === 'object' && raw.entries && typeof raw.entries === 'object' ? raw : (raw || null)
    } catch { return null }
  }
  const updatePlanVersionSnapshotMeta = (id, vid, patch = {}) => {
    const file = snapFile(id, vid)
    if (!fs.existsSync(file)) return false
    const raw = readJson(file, null)
    if (!raw || typeof raw !== 'object') return false
    const next = { ...raw }
    if (patch && Object.prototype.hasOwnProperty.call(patch, 'label')) next.label = patch.label
    if (patch && Object.prototype.hasOwnProperty.call(patch, 'note')) {
      if (patch.note) next.note = patch.note
      else delete next.note
    }
    writeJson(file, next)
    return true
  }
  const deletePlanVersionSnapshot = (id, vid) => {
    const file = snapFile(id, vid)
    if (!fs.existsSync(file)) return false
    try { fs.rmSync(file) } catch { return false }
    return true
  }
  /** 旧整书快照是否含提纲数据（只读原始快照，不水合正文 blob）：返回节数与素材块数。 */
  const versionSnapshotPlanMeta = (id, vid) => {
    try {
      const file = path.join(dirOfProject(id), 'versions', `${vid}.json`)
      const raw = readJson(file, null)
      if (!raw || !Array.isArray(raw.chapters)) return { hasPlanData: false, sectionCount: 0, materialCount: 0 }
      const entries = planEntriesFromChapters(raw.chapters)
      const sum = planEntriesSummary(entries)
      return { hasPlanData: sum.sectionCount > 0, sectionCount: sum.sectionCount, materialCount: sum.materialCount }
    } catch { return { hasPlanData: false, sectionCount: 0, materialCount: 0 } }
  }
  return { getPlanVersionIndex, savePlanVersionIndex, savePlanVersionSnapshot, getPlanVersionSnapshot, updatePlanVersionSnapshotMeta, deletePlanVersionSnapshot, versionSnapshotPlanMeta }
}
