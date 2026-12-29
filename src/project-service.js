import { createHash } from 'node:crypto'
import { HttpError } from './http.js'
import { genId } from './store.js'
import { str, sanitizeAiText } from './util.js'
import { findCollection, syncRefs } from './zotero-sync.js'
import { flattenOutline } from './outline.js'
import { sanitizeNoteOrder, sanitizeNoteRank } from './note-order.js'
import { normalizeTerminology } from './shared/text-health.js'
import { normalizeStyleProfile, normalizeStyleProfileLibrary } from './shared/style-profiles.js'
import { normalizeColorMeanings } from './shared/assistant-material-meta.js'
import { normalizeWritingLanguage, projectWritingLanguage } from './shared/writing-language.js'

const ROOT_COLLECTION_NAME = '写作项目'

function requestLanguage(body, fallback = 'zh') {
  const keys = ['language', 'writingLanguage'].filter(k => Object.prototype.hasOwnProperty.call(body, k))
  for (const k of keys) {
    if (body[k] !== 'zh' && body[k] !== 'en') {
      const err = new HttpError(400, '写作语言只支持中文（zh）或英文（en）')
      err.code = 'WRITING_LANGUAGE_INVALID'
      throw err
    }
  }
  if (keys.length === 2 && body.language !== body.writingLanguage) {
    const err = new HttpError(400, '写作语言参数不一致')
    err.code = 'WRITING_LANGUAGE_INVALID'
    throw err
  }
  return keys.length ? body[keys[0]] : fallback
}

/** 创建项目：可选择不绑定 Zotero；绑定时建集合或绑定已有集合并同步文献，同步失败只返回 warning，不回滚项目。 */
export async function createProjectRecord(store, zotero, body) {
  const projectName = str(body.name).trim()
  if (!projectName) throw new HttpError(400, '请填写项目名称')
  const language = requestLanguage(body, 'zh')
  // 同一个新建弹窗的重试带同一个 requestId：确定性项目 ID 让「服务端已创建但响应丢失」的重试直接返回原项目，
  // 不会重复建项目，也不会再去 Zotero 建同名集合。
  const requestId = str(body.requestId).trim().slice(0, 120)
  const projectId = requestId ? `p_${createHash('sha1').update(requestId).digest('hex').slice(0, 12)}` : genId('p')
  if (requestId) {
    const existing = store.getProject(projectId)
    if (existing) return { project: existing, refs: store.getEffectiveRefs(projectId) || [], warning: '', replayed: true }
  }
  const zBody = body.zotero || {}
  const mode = zBody.mode === 'existing' ? 'existing' : (zBody.mode === 'none' ? 'none' : 'new')
  let libraryID = null
  let collectionKey = ''
  let rootCollectionKey = null
  if (mode !== 'none') {
    libraryID = await zotero.defaultLibraryID()
    const tree = await zotero.getCollections(libraryID)
    if (mode === 'existing') {
      if (!zBody.collectionKey) throw new HttpError(400, '请选择要绑定的 Zotero 集合')
      const node = findCollection(tree, zBody.collectionKey)
      if (!node) throw new HttpError(400, '所选 Zotero 集合不存在')
      collectionKey = node.key
    } else {
      const roots = (tree || []).filter(Boolean)
      const existingRoot = roots.find(c => (c.name || '').trim() === ROOT_COLLECTION_NAME)
      if (existingRoot) {
        rootCollectionKey = existingRoot.key
      } else {
        const created = await zotero.createCollection(ROOT_COLLECTION_NAME, { libraryID })
        if (!created.key) throw new Error('在 Zotero 中创建「写作项目」文件夹失败（未返回集合键）')
        rootCollectionKey = created.key
      }
      const created = await zotero.createCollection(projectName, {
        libraryID,
        parentCollection: rootCollectionKey,
      })
      if (!created.key) throw new Error('在 Zotero 中创建项目集合失败（未返回集合键）')
      collectionKey = created.key
    }
  }
  const now = new Date().toISOString()
  const project = {
    id: projectId,
    name: projectName,
    language,
    // 文稿题目：创建时默认与项目名称一致，之后在章节大纲顶部独立编辑，不反向改项目名称
    docTitle: str(body.docTitle).trim() || projectName,
    subtitle: str(body.subtitle).trim(),
    titleEn: str(body.titleEn).replace(/\s+/g, ' ').trim().slice(0, 300),
    createdAt: now,
    updatedAt: now,
    citationStyle: body.citationStyle === 'apa' || body.citationStyle === 'gb7714' ? body.citationStyle : (language === 'en' ? 'apa' : 'gb7714'),
    model: body.model && body.model.provider && body.model.model ? { provider: String(body.model.provider), model: String(body.model.model) } : null,
    aiTone: sanitizeAiText(body.aiTone, 500),
    aiTerminology: sanitizeAiText(body.aiTerminology, 1000),
    terminology: normalizeTerminology(body.terminology),
    colorMeanings: normalizeColorMeanings(body.colorMeanings),
    styleProfile: normalizeStyleProfile(body.styleProfile && typeof body.styleProfile === 'object' ? body.styleProfile : { basedOn: language === 'en' ? 'en-journal-manuscript' : 'zh-journal-gb7714' }),
    meta: {
      docKind: sanitizeAiText((body.meta && body.meta.docKind) || '', 40),
      author: sanitizeAiText((body.meta && body.meta.author) || '', 120),
      affiliation: sanitizeAiText((body.meta && body.meta.affiliation) || '', 200),
      keywords: sanitizeAiText((body.meta && body.meta.keywords) || '', 300),
      abstract: sanitizeAiText((body.meta && body.meta.abstract) || '', 5000),
      funding: sanitizeAiText((body.meta && body.meta.funding) || '', 300),
      dueDate: sanitizeAiText((body.meta && body.meta.dueDate) || '', 20),
      projectTargetWords: Math.max(0, Math.min(50000000, Number(body.meta && body.meta.projectTargetWords) || 0)),
    },
    zotero: {
      libraryID,
      collectionKey,
      rootCollectionKey,
      includeSubcollections: Boolean(zBody.includeSubcollections),
    },
    lastSyncAt: null,
    important: Boolean(body.important),
    archivedAt: null,
  }
  store.createProject(project)
  let warning = ''
  let refs = []
  if (mode !== 'none') {
    try {
      const synced = await syncRefs(store, zotero, project)
      refs = synced.refs || []
    } catch (error) {
      warning = `项目已创建，但同步文献失败：${error.message}`
    }
  }
  return { project: store.getProject(project.id), refs, warning }
}

/** 更新项目设置：校验归档只读、字段白名单与整理顺序，直接修改 project 对象（调用方保存）。 */
export function applyProjectPatch(store, id, project, body) {
  if (Object.prototype.hasOwnProperty.call(body, 'language') || Object.prototype.hasOwnProperty.call(body, 'writingLanguage')) {
    const next = requestLanguage(body, projectWritingLanguage(project))
    if (next !== normalizeWritingLanguage(project.language)) {
      const err = new HttpError(409, '写作语言在项目创建后不可修改')
      err.code = 'PROJECT_LANGUAGE_IMMUTABLE'
      throw err
    }
  }
  const contentFields = ['name', 'docTitle', 'subtitle', 'titleEn', 'citationStyle', 'includeSubcollections', 'model', 'noteOrder', 'noteRank', 'aiTone', 'aiTerminology', 'terminology', 'colorMeanings', 'styleProfile', 'styleProfilePreset', 'styleProfiles', 'meta']
  const touchesContent = contentFields.some(k => Object.prototype.hasOwnProperty.call(body, k))
  const unarchiving = Object.prototype.hasOwnProperty.call(body, 'archivedAt') && body.archivedAt === null
  if (project.archivedAt && touchesContent && !unarchiving) {
    const err = new HttpError(409, '项目已归档，当前为只读；取消归档后才能修改')
    err.code = 'PROJECT_ARCHIVED'
    throw err
  }
  if (typeof body.important === 'boolean') project.important = body.important
  if (Object.prototype.hasOwnProperty.call(body, 'archivedAt')) {
    if (body.archivedAt === null) project.archivedAt = null
    else if (typeof body.archivedAt === 'string' && body.archivedAt.trim()) {
      const ts = Date.parse(body.archivedAt)
      if (Number.isNaN(ts)) throw new HttpError(400, '归档时间格式无效')
      project.archivedAt = new Date(ts).toISOString()
    } else throw new HttpError(400, '归档时间格式无效')
  }
  if (typeof body.name === 'string' && body.name.trim()) project.name = body.name.trim()
  if (typeof body.docTitle === 'string') project.docTitle = body.docTitle.trim()
  if (typeof body.subtitle === 'string') project.subtitle = body.subtitle.replace(/\s+/g, ' ').trim()
  if (typeof body.titleEn === 'string') project.titleEn = body.titleEn.replace(/\s+/g, ' ').trim().slice(0, 300)
  if (body.citationStyle === 'apa' || body.citationStyle === 'gb7714') project.citationStyle = body.citationStyle
  if (body.includeSubcollections !== undefined) {
    project.zotero = { ...project.zotero, includeSubcollections: Boolean(body.includeSubcollections) }
  }
  if (body.model === null) project.model = null
  else if (body.model && body.model.provider && body.model.model) {
    project.model = { provider: String(body.model.provider), model: String(body.model.model) }
  }
  if (typeof body.aiTone === 'string') project.aiTone = sanitizeAiText(body.aiTone, 500)
  if (typeof body.aiTerminology === 'string') project.aiTerminology = sanitizeAiText(body.aiTerminology, 1000)
  if (Object.prototype.hasOwnProperty.call(body, 'terminology')) project.terminology = normalizeTerminology(body.terminology)
  if (Object.prototype.hasOwnProperty.call(body, 'colorMeanings')) project.colorMeanings = normalizeColorMeanings(body.colorMeanings)
  if (body.styleProfile && typeof body.styleProfile === 'object' && !Array.isArray(body.styleProfile)) {
    project.styleProfile = normalizeStyleProfile(body.styleProfile)
  } else if (body.styleProfilePreset && typeof body.styleProfilePreset === 'string') {
    project.styleProfile = normalizeStyleProfile({ basedOn: body.styleProfilePreset })
  }
  if (Array.isArray(body.styleProfiles)) project.styleProfiles = normalizeStyleProfileLibrary(body.styleProfiles)
  // 项目信息（体裁 / 作者 / 机构 / 关键词 / 摘要 / 基金 / 计划完成日期 / 全书目标字数）：跨设置弹窗与导出复用
  if (body.meta && typeof body.meta === 'object' && !Array.isArray(body.meta)) {
    const m = { ...(project.meta || {}) }
    for (const [k, max] of [['docKind', 40], ['author', 120], ['affiliation', 200], ['keywords', 300], ['abstract', 5000], ['funding', 300], ['dueDate', 20]]) {
      if (typeof body.meta[k] === 'string') m[k] = sanitizeAiText(body.meta[k], max)
    }
    if (body.meta.projectTargetWords !== undefined) {
      const n = Number(body.meta.projectTargetWords)
      m.projectTargetWords = Number.isFinite(n) && n > 0 ? Math.min(Math.round(n), 50000000) : 0
    }
    project.meta = m
  }
  // 整理视图（卡片墙）的列顺序：列 = 大纲章节（+「未归类」），只保留真实存在的章节与笔记。
  if (body.noteOrder && typeof body.noteOrder === 'object' && !Array.isArray(body.noteOrder)) {
    const notes = store.getNotes(id)
    const chapterIds = flattenOutline(store.getOutline(id)).map(x => x.node.id)
    project.noteOrder = sanitizeNoteOrder(body.noteOrder, { chapterIds, noteIds: notes.map(n => n.id) })
  }
  // AI 相关性排序结果（按列的理由）：整体替换；传空对象表示清掉。
  if (body.noteRank && typeof body.noteRank === 'object' && !Array.isArray(body.noteRank)) {
    const notes = store.getNotes(id)
    const chapterIds = flattenOutline(store.getOutline(id)).map(x => x.node.id)
    project.noteRank = sanitizeNoteRank(body.noteRank, { chapterIds, noteIds: notes.map(n => n.id) })
  }
}
