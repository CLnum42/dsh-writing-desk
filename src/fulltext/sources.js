/**
 * 文献全文 2.0 · 文档来源提供者（P3：可移植与开源）。
 *
 * 同一个「派生全文层」不只服务 Zotero 附件：任何能给出「一个稳定 docId + 一个本机文件」的来源都可以接进来。
 * 目前内置两种来源：
 *   - zotero       ：Zotero 附件（docId = attachmentKey，原文件在 <zoteroDataDir>/storage/<key>/）
 *   - project-file ：项目「资料」页签里的文件（docId = file-<fid>，原文件在 <projectDir>/files/<storedName>）
 * 预留 local-folder（本机文件夹链接）：尚未启用，接口形状与 project-file 一致。
 *
 * 约定：派生缓存（derived/fulltext/<docId>/）永远是可弃的；原件留在原处，不复制、不改写。
 * 链接文件路径兜底（attachmentPaths）存在本机数据目录的 attachment-paths.json 里（不进项目目录、不进 Git/备份）：
 *   { "<pid>": { "<attachmentKey>": "/abs/path/to/file.pdf" } }
 */
import fs from 'node:fs'
import path from 'node:path'
import { randomBytes } from 'node:crypto'

export const SOURCE_KINDS = Object.freeze(['zotero', 'project-file'])
export const PROJECT_FILE_PREFIX = 'file-'
const SAFE_DOC_ID = /^[A-Za-z0-9_-]{1,64}$/
const PROJECT_FILE_DOC_RE = /^file-([A-Za-z0-9_-]{1,60})$/
const SAFE_ATTACHMENT_KEY = /^[A-Za-z0-9]{1,64}$/

export function isSafeDocId(docId) {
  return SAFE_DOC_ID.test(String(docId || ''))
}

export function makeProjectFileDocId(fileId) {
  const fid = String(fileId || '').trim()
  if (!fid || !/^[A-Za-z0-9_-]{1,60}$/.test(fid)) return ''
  return PROJECT_FILE_PREFIX + fid
}

export function parseProjectFileDocId(docId) {
  const m = PROJECT_FILE_DOC_RE.exec(String(docId || ''))
  return m ? m[1] : ''
}

export function isProjectFileDocId(docId) {
  return Boolean(parseProjectFileDocId(docId))
}

/** 资料文件的全文类型：pdf / docx / html / markdown / txt / epub / other（按扩展名优先，其次 file.kind）。 */
export function projectFileKind(file) {
  const name = String((file && file.name) || '').toLowerCase()
  const kind = String((file && file.kind) || '')
  if (kind === 'pdf' || /\.pdf$/.test(name)) return 'pdf'
  if (kind === 'docx' || /\.docx$/.test(name)) return 'docx'
  if (/\.(html?|xhtml)$/.test(name)) return 'html'
  if (kind === 'markdown' || /\.(md|markdown)$/.test(name)) return 'markdown'
  if (/\.epub$/.test(name)) return 'epub'
  if (kind === 'txt' || /\.txt$/.test(name)) return 'txt'
  return 'other'
}

export const PROJECT_FILE_EXTRACTABLE = Object.freeze(['pdf', 'docx', 'html', 'markdown', 'txt', 'epub'])

/**
 * 解析一个项目资料文件：返回派生层统一的 resolved 形状
 * { docId, fileId, filePath, fileName, size, mtimeMs, kind, source }；文件丢失返回 null。
 */
export function resolveProjectFile(store, projectId, file) {
  const fid = String((file && file.id) || '')
  if (!fid || !store || !projectId) return null
  const filePath = path.join(store.filesDir(projectId), String(file.storedName || fid))
  try {
    const st = fs.statSync(filePath)
    if (!st.isFile()) return null
    return {
      docId: makeProjectFileDocId(fid),
      fileId: fid,
      filePath,
      fileName: String(file.name || path.basename(filePath)),
      size: st.size,
      mtimeMs: Math.round(st.mtimeMs),
      kind: projectFileKind(file),
      source: 'project-file',
    }
  } catch {
    return null
  }
}

/* ── 链接文件路径兜底（项目级 attachmentPaths，本机数据目录） ── */

function attachmentPathsFile(store) {
  return path.join(store.dataDir, 'attachment-paths.json')
}

export function readAttachmentPaths(store) {
  try {
    const j = JSON.parse(fs.readFileSync(attachmentPathsFile(store), 'utf8'))
    return j && typeof j === 'object' && !Array.isArray(j) ? j : {}
  } catch {
    return {}
  }
}

function writeAttachmentPaths(store, all) {
  const file = attachmentPathsFile(store)
  const tmp = `${file}.tmp-${process.pid}-${randomBytes(3).toString('hex')}`
  fs.writeFileSync(tmp, JSON.stringify(all, null, 1))
  fs.renameSync(tmp, file)
}

/** 记一条「这个附件在本机别的路径」兜底（项目级）；文件必须存在且是普通文件。 */
export function setAttachmentPath(store, projectId, attachmentKey, filePath) {
  const pid = String(projectId || '').trim()
  const key = String(attachmentKey || '').trim()
  const raw = String(filePath || '').trim()
  if (!pid) throw new Error('缺少项目标识')
  if (!SAFE_ATTACHMENT_KEY.test(key)) throw new Error('无效的附件标识')
  if (!raw || !path.isAbsolute(raw)) throw new Error('请填写文件的绝对路径')
  let st
  try { st = fs.statSync(raw) } catch { throw new Error('找不到这个文件：' + raw) }
  if (!st.isFile()) throw new Error('这不是一个文件：' + raw)
  const all = readAttachmentPaths(store)
  if (!all[pid] || typeof all[pid] !== 'object') all[pid] = {}
  all[pid][key] = raw
  writeAttachmentPaths(store, all)
  return { projectId: pid, attachmentKey: key, filePath: raw }
}

/** 查某附件有没有链接路径兜底；传 projectId 只查该项目，否则在全部项目里找（attachmentKey 全局唯一）。 */
export function linkedAttachmentPath(store, attachmentKey, projectId = '') {
  const key = String(attachmentKey || '')
  if (!SAFE_ATTACHMENT_KEY.test(key)) return ''
  const all = readAttachmentPaths(store)
  const pid = String(projectId || '')
  if (pid) {
    const hit = all[pid] && typeof all[pid] === 'object' ? all[pid][key] : ''
    return typeof hit === 'string' ? hit : ''
  }
  for (const p of Object.keys(all)) {
    const hit = all[p] && typeof all[p] === 'object' ? all[p][key] : ''
    if (typeof hit === 'string' && hit) return hit
  }
  return ''
}

/* ── DocumentSource：来源提供者（统一接口形状，便于后续接 local-folder） ── */

/**
 * 每个来源提供者：{ id, label, docIdOf(record), openOriginal(record), listDocs?(store, project) }。
 * 真正的文件解析由 resolveZoteroAttachment / resolveProjectFile 完成；openOriginal 只描述「原件在哪」（客户端据此决定用 Zotero 还是系统默认应用打开）。
 */
export const ZoteroSource = Object.freeze({
  id: 'zotero',
  label: 'Zotero 附件',
  docIdOf: att => String((att && att.key) || ''),
  openOriginal: ref => ({ kind: 'zotero', refKey: String((ref && ref.key) || '') }),
  listDocs(store, projectId) {
    const refs = store && typeof store.getEffectiveRefs === 'function' ? store.getEffectiveRefs(projectId) : []
    const out = []
    for (const ref of Array.isArray(refs) ? refs : []) {
      if (!ref) continue
      for (const att of Array.isArray(ref.attachments) ? ref.attachments : []) {
        if (att && att.key) out.push({ docId: String(att.key), refKey: ref.key, refTitle: ref.title, attachment: att })
      }
    }
    return out
  },
})

export const ProjectFileSource = Object.freeze({
  id: 'project-file',
  label: '项目资料',
  docIdOf: file => makeProjectFileDocId(file && file.id),
  resolve: (store, projectId, file) => resolveProjectFile(store, projectId, file),
  openOriginal: file => ({ kind: 'project-file', fileId: String((file && file.id) || '') }),
  listDocs(store, projectId) {
    const files = store && typeof store.getFiles === 'function' ? store.getFiles(projectId) : []
    return (Array.isArray(files) ? files : []).map(file => ({
      docId: makeProjectFileDocId(file && file.id), fileId: file && file.id, name: file && file.name, kind: projectFileKind(file),
    })).filter(x => x.docId)
  },
})

export const DOCUMENT_SOURCES = Object.freeze({
  zotero: ZoteroSource,
  'project-file': ProjectFileSource,
})

export function sourceOfDocId(docId) {
  return isProjectFileDocId(docId) ? ProjectFileSource : ZoteroSource
}