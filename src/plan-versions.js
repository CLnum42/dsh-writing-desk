import { createHash } from 'node:crypto'
import { genId } from './store.js'
import { HttpError } from './http.js'
import { str } from './util.js'
import { flattenOutline } from './outline.js'
import {
  planEntriesFromChapters, planEntriesSummary, planEntryEqual, planEntryFromNode,
  planStableStringify,
} from './shared/plan-version.js'

/** 提纲自动版本保留上限（手动版本永不裁剪）；「AI 应用前」另保证最低保留量。 */
export const PLAN_AUTO_SNAPSHOT_KEEP = 20
export const PLAN_PRE_AI_KEEP_MIN = 5

const PLAN_AUTO_REASONS = new Set(['before-ai-apply', 'ai-apply', 'before-restore', 'before-import'])
export const PLAN_SNAPSHOT_KEYS = ['plan', 'planDoc', 'gist', 'noteIds', 'noteGaps']

const isAutoPlanVersion = v => !!(v && PLAN_AUTO_REASONS.has(v.reason))

export function planRevisionOf(project) {
  return Number.isFinite(Number(project && project.planRevision)) ? Number(project.planRevision) : 0
}

export function planEntriesHash(entries) {
  return createHash('sha256').update(planStableStringify(entries || {})).digest('hex')
}

export function hasPlanData(entries) {
  return planEntriesSummary(entries).sectionCount > 0
}

/** 两棵章节树之间：仍同时存在的章节里，是否有某一节的提纲内容发生变化（章节增删改标题不算）。 */
export function planContentChangedBetween(prevChapters, nextChapters) {
  const prevEntries = planEntriesFromChapters(prevChapters)
  const nextEntries = planEntriesFromChapters(nextChapters)
  const prevIds = new Set(flattenOutline(prevChapters).map(x => x.node.id))
  const nextIds = new Set(flattenOutline(nextChapters).map(x => x.node.id))
  for (const id of prevIds) {
    if (!nextIds.has(id)) continue
    if (!planEntryEqual(prevEntries[id] || null, nextEntries[id] || null)) return true
  }
  // 新增章节本身不算提纲变化；但如果新章节一出现就带着提纲内容，则算输入了新的提纲内容
  for (const id of nextIds) {
    if (prevIds.has(id)) continue
    if (nextEntries[id] && !planEntryEqual(null, nextEntries[id])) return true
  }
  return false
}

function planVersionError(status, message, code, extra) {
  const err = new HttpError(status, message)
  if (code) err.code = code
  if (extra && typeof extra === 'object') Object.assign(err, extra)
  return err
}

function defaultNativeLabel(reason, index) {
  switch (reason) {
    case 'before-ai-apply': return 'AI 提纲应用前（自动）'
    case 'ai-apply': return 'AI 提纲'
    case 'before-restore': return '恢复提纲前（自动）'
    case 'before-import': return '导入提纲前（自动）'
    default: {
      let max = 0
      for (const v of index) {
        const m = /^提纲版本\s+(\d+)$/.exec(String((v && v.label) || ''))
        if (m) max = Math.max(max, Number(m[1]) || 0)
      }
      return `提纲版本 ${max + 1}`
    }
  }
}

/** 自动提纲版本裁剪：手动版本全部保留；自动版本留最近 N 个，并保证最新的若干「AI 应用前」不被挤掉。 */
function pruneAutoPlanVersions(store, id, index) {
  const protectedIds = new Set(
    index.filter(v => v && v.reason === 'before-ai-apply').slice(0, PLAN_PRE_AI_KEEP_MIN).map(v => v.id)
  )
  let auto = 0
  const keep = []
  for (const v of index) {
    if (isAutoPlanVersion(v)) {
      auto++
      if (auto > PLAN_AUTO_SNAPSHOT_KEEP && !protectedIds.has(v.id)) {
        try { store.deletePlanVersionSnapshot(id, v.id) } catch { /* 裁剪失败不影响保存 */ }
        continue
      }
    }
    keep.push(v)
  }
  return keep
}

/**
 * 保存一条提纲版本（按章节 id 的内容映射，不含章节树结构、正文与批注）。
 * 自动版本与最新版本内容完全一致时复用最新版本（必须确认快照文件存在且可读，否则照常落盘）。
 */
export function createPlanVersion(store, id, { label, reason = 'manual', note, entries, planRevision } = {}) {
  const project = store.getProject(id)
  const snapshotEntries = entries || planEntriesFromChapters(store.getOutline(id))
  const contentHash = planEntriesHash(snapshotEntries)
  const index = store.getPlanVersionIndex(id)
  const newest = index[0]
  if (isAutoPlanVersion({ reason }) && newest && !newest.legacy && newest.contentHash === contentHash) {
    const existing = store.getPlanVersionSnapshot(id, newest.id)
    if (existing && existing.entries && typeof existing.entries === 'object') return { ...newest, skipped: true }
  }
  const now = new Date()
  const sum = planEntriesSummary(snapshotEntries)
  const cleanLabel = str(label).trim().slice(0, 80) || defaultNativeLabel(reason, index)
  const cleanNote = str(note).trim().slice(0, 500)
  const entry = {
    id: genId('pv'),
    label: cleanLabel,
    reason: reason || 'manual',
    createdAt: now.toISOString(),
    sectionCount: sum.sectionCount,
    materialCount: sum.materialCount,
    contentHash,
    planRevision: planRevision !== undefined ? Number(planRevision) || 0 : planRevisionOf(project),
    ...(cleanNote ? { note: cleanNote } : {}),
  }
  const snapshot = { schema: 1, ...entry, entries: JSON.parse(JSON.stringify(snapshotEntries)) }
  store.savePlanVersionSnapshot(id, snapshot)
  if (!store.getPlanVersionSnapshot(id, entry.id)) throw new Error('提纲版本快照写入后无法读回')
  const nextIndex = pruneAutoPlanVersions(store, id, [entry, ...index])
  store.savePlanVersionIndex(id, nextIndex)
  return entry
}

/** 需要「快照失败即中止」的场景统一入口：写入失败或读回失败都抛出 500，调用方不得继续写提纲。 */
export function createPlanVersionOrThrow(store, id, opts, failMessage = '未能保存提纲版本，已取消写入') {
  let entry
  try {
    entry = createPlanVersion(store, id, opts)
  } catch (error) {
    throw planVersionError(500, `${failMessage}：${error && error.message ? error.message : String(error)}`, 'PLAN_SNAPSHOT_FAILED')
  }
  if (!entry || !entry.id) throw planVersionError(500, failMessage, 'PLAN_SNAPSHOT_FAILED')
  return entry
}

/** 提纲时间线：独立提纲版本 + 旧整书版本快照（旧快照只读兼容，没有提纲数据的也列出并标记）。 */
export function listPlanVersions(store, id) {
  const native = store.getPlanVersionIndex(id).filter(v => v && v.id).map(v => ({ ...v, legacy: false, hasPlanData: true }))
  const legacy = []
  const versions = typeof store.getVersionIndex === 'function' ? store.getVersionIndex(id) : []
  for (const v of Array.isArray(versions) ? versions : []) {
    if (!v || !v.id) continue
    const meta = store.versionSnapshotPlanMeta(id, v.id)
    legacy.push({
      id: v.id,
      label: v.label || '',
      ...(v.note ? { note: v.note } : {}),
      reason: 'legacy',
      legacy: true,
      hasPlanData: !!meta.hasPlanData,
      sectionCount: meta.sectionCount || 0,
      materialCount: meta.materialCount || 0,
      createdAt: v.createdAt || '',
      wordCount: v.wordCount || 0,
      chapterCount: v.chapterCount || 0,
      writtenCount: v.writtenCount || 0,
      planRevision: null,
    })
  }
  return [...native, ...legacy].sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))
}

/** 读取一条提纲版本快照（独立版本原样返回；旧整书版本按章节 id 抽取规划字段后返回，不修改原快照）。 */
export function getPlanVersionSnapshot(store, id, vid) {
  if (!/^[\w-]+$/.test(String(vid || ''))) throw new HttpError(400, '无效的版本 ID')
  const native = store.getPlanVersionSnapshot(id, vid)
  if (native && native.entries && typeof native.entries === 'object') {
    return { ...native, legacy: false, hasPlanData: hasPlanData(native.entries) }
  }
  const index = store.getVersionIndex(id)
  const meta = Array.isArray(index) ? index.find(v => v && v.id === vid) : null
  if (!meta) throw new HttpError(404, '版本不存在')
  const snap = store.getVersionSnapshot(id, vid)
  if (!snap) throw new HttpError(404, '版本不存在')
  const entries = planEntriesFromChapters(snap.chapters || [])
  const sum = planEntriesSummary(entries)
  return {
    id: vid,
    label: snap.label || meta.label || '',
    ...(snap.note ? { note: snap.note } : {}),
    reason: 'legacy',
    legacy: true,
    hasPlanData: sum.sectionCount > 0,
    sectionCount: sum.sectionCount,
    materialCount: sum.materialCount,
    createdAt: snap.createdAt || meta.createdAt || '',
    entries,
  }
}

/** 修改提纲版本名称 / 备注（旧整书版本只读）。 */
export function updatePlanVersionMeta(store, id, vid, patch = {}) {
  const index = store.getPlanVersionIndex(id)
  const i = index.findIndex(v => v && v.id === vid)
  if (i < 0) {
    if ((store.getVersionIndex(id) || []).some(v => v && v.id === vid)) {
      throw new HttpError(400, '旧整书版本只读，不能修改提纲版本名称')
    }
    return null
  }
  const next = { ...index[i] }
  if (patch && Object.prototype.hasOwnProperty.call(patch, 'label')) {
    const label = str(patch.label).trim().slice(0, 80)
    if (!label) throw new HttpError(400, '版本名称不能为空')
    next.label = label
  }
  if (patch && Object.prototype.hasOwnProperty.call(patch, 'note')) {
    const note = str(patch.note).trim().slice(0, 500)
    if (note) next.note = note
    else delete next.note
  }
  index[i] = next
  store.savePlanVersionIndex(id, index)
  try { store.updatePlanVersionSnapshotMeta(id, vid, { label: next.label, note: next.note || '' }) } catch { /* 索引已更新，快照元信息失败不阻断 */ }
  return { version: { ...next, legacy: false, hasPlanData: true }, versions: listPlanVersions(store, id) }
}

function replacePlanFields(node, entry) {
  const next = { ...node }
  const clean = entry && typeof entry === 'object' ? entry : {}
  for (const key of PLAN_SNAPSHOT_KEYS) {
    if (Object.prototype.hasOwnProperty.call(clean, key) && clean[key] !== undefined && clean[key] !== null) {
      next[key] = JSON.parse(JSON.stringify(clean[key]))
    } else {
      delete next[key]
    }
  }
  return next
}

/**
 * 恢复整份提纲版本：只覆盖快照里仍有对应章节 id 的节内提纲内容，目录与正文不动；
 * 快照里已不在当前目录中的章节 id 跳过并在结果里返回；恢复前自动保存「恢复提纲前（自动）」。
 */
export function restorePlanVersion(store, id, vid, opts = {}) {
  const snap = getPlanVersionSnapshot(store, id, vid)
  if (!snap.hasPlanData) throw planVersionError(400, '该版本不含提纲数据，无法恢复提纲', 'PLAN_VERSION_NO_PLAN')
  const project = store.getProject(id)
  const planRevNow = planRevisionOf(project)
  if (opts && opts.expectedPlanRevision !== undefined && opts.expectedPlanRevision !== null && Number(opts.expectedPlanRevision) !== planRevNow) {
    throw planVersionError(409, '提纲在确认后已发生变化，已取消恢复；请重新确认后再试', 'PLAN_RESTORE_CONFLICT')
  }
  const chapters = store.getOutline(id)
  const currentEntries = planEntriesFromChapters(chapters)
  const snapEntries = snap.entries && typeof snap.entries === 'object' ? snap.entries : {}
  const currentById = new Map(flattenOutline(chapters).map(x => [x.node.id, x.node]))
  const skippedIds = Object.keys(snapEntries).filter(cid => !currentById.has(cid))
  const changedIds = []
  for (const cid of Object.keys(snapEntries)) {
    if (!currentById.has(cid)) continue
    if (!planEntryEqual(currentEntries[cid] || null, snapEntries[cid] || null)) changedIds.push(cid)
  }
  const base = {
    chapters,
    versions: store.getVersionIndex(id),
    planVersions: listPlanVersions(store, id),
    revision: Number(project && project.outlineRevision) || 0,
    planRevision: planRevNow,
    restoredChapterId: null,
    skippedIds,
  }
  if (!changedIds.length) {
    return { ...base, unchanged: true, action: 'same', restoredCount: 0, changedIds: [] }
  }
  const before = createPlanVersionOrThrow(store, id, { reason: 'before-restore' }, '未能保存恢复前的提纲版本，已取消恢复')
  const nextChapters = (function walk(nodes) {
    return (Array.isArray(nodes) ? nodes : []).map(n => {
      if (!n || typeof n !== 'object') return n
      const out = Object.prototype.hasOwnProperty.call(snapEntries, n.id) && snapEntries[n.id] ? replacePlanFields(n, snapEntries[n.id]) : { ...n }
      if (Array.isArray(n.children)) out.children = walk(n.children)
      return out
    })
  })(chapters)
  store.saveOutline(id, nextChapters)
  project.planRevision = planRevNow + 1
  project.outlineRevision = (Number(project.outlineRevision) || 0) + 1
  store.saveProject(project)
  const fresh = store.getOutline(id)
  return {
    chapters: fresh,
    versions: store.getVersionIndex(id),
    planVersions: listPlanVersions(store, id),
    wordCount: fresh.reduce((sum, x) => sum + Number(x.wordCount || 0), 0),
    revision: project.outlineRevision,
    planRevision: project.planRevision,
    restoredCount: changedIds.length,
    changedIds,
    skippedIds,
    scope: 'plan',
    action: 'replace',
    beforeVersionId: before.id,
    unchanged: false,
  }
}
