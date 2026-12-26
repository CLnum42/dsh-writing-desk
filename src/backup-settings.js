import { HttpError } from './http.js'
import { DEFAULT_SETTINGS, nowIso } from './backup-codec.js'
import { readJsonQuarantined, writeJsonAtomic } from './json-file.js'
import {
  EMBEDDING_DEFAULT_ENDPOINT, EMBEDDING_DEFAULT_MODEL,
  normalizeEmbeddingEndpoint, normalizeEmbeddingModel,
} from './embedding.js'

/** 备份设置（旁置文件读取/保存、校验记录与脱敏展示）。 */
export function createBackupSettings(settingsFile) {
let corruptWarning = null

function readSettings() {
  const read = readJsonQuarantined(settingsFile, {})
  if (read.corrupt) corruptWarning = read.corrupt
  const raw = read.value
  const s = raw && typeof raw === 'object' ? raw : {}
  const st = s.state && typeof s.state === 'object' ? s.state : {}
  const int = (v, d, min, max) => {
    const n = Number(v)
    return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : d
  }
  return {
    autoBackup: s.autoBackup !== false,
    includeFiles: s.includeFiles !== false,
    autoKeepRecent: int(s.autoKeepRecent, DEFAULT_SETTINGS.autoKeepRecent, 5, 200),
    autoKeepDays: int(s.autoKeepDays, DEFAULT_SETTINGS.autoKeepDays, 1, 365),
    importantKeepDays: int(s.importantKeepDays, DEFAULT_SETTINGS.importantKeepDays, 1, 365),
    healthReminder: s.healthReminder !== false,
    trashRetentionDays: int(s.trashRetentionDays, DEFAULT_SETTINGS.trashRetentionDays, 0, 3650),
    encryptBackups: s.encryptBackups === true,
    aiTone: typeof s.aiTone === 'string' ? s.aiTone.replace(/\s+/g, ' ').trim().slice(0, 500) : '',
    aiTerminology: typeof s.aiTerminology === 'string' ? s.aiTerminology.trim().slice(0, 1000) : '',
    aiRetainChats: s.aiRetainChats !== false,
    embeddingEnabled: s.embeddingEnabled === true,
    embeddingEndpoint: normalizeEmbeddingEndpoint(s.embeddingEndpoint) || EMBEDDING_DEFAULT_ENDPOINT,
    embeddingModel: normalizeEmbeddingModel(s.embeddingModel),
    state: {
      lastVerifyAt: st.lastVerifyAt || null,
      lastVerifyOk: typeof st.lastVerifyOk === 'boolean' ? st.lastVerifyOk : null,
      lastVerifyFile: st.lastVerifyFile || null,
      lastVerifyError: st.lastVerifyError || null,
    },
  }
}

function writeSettings(settings, { clearCorrupt = false } = {}) {
  writeJsonAtomic(settingsFile, settings)
  if (clearCorrupt) corruptWarning = null
}

/** 最近一次设置文件损坏信息（已被隔离为 *.corrupt-*，返回默认值运行）；重新保存设置后清除。 */
function settingsWarning() {
  return corruptWarning ? { fileName: corruptWarning.fileName, backupPath: corruptWarning.backupPath } : null
}

function recordVerify(result, file) {
  const s = readSettings()
  const issues = result && Array.isArray(result.issues) ? result.issues : []
  s.state = {
    ...s.state,
    lastVerifyAt: nowIso(),
    lastVerifyOk: !!(result && result.ok),
    lastVerifyFile: file || '',
    lastVerifyError: result && result.ok ? null : (issues[0] || '校验失败'),
  }
  try { writeSettings(s) } catch { /* 记录失败不影响校验结果 */ }
  return s.state
}

/** 保存备份保留策略、加密默认值、健康提醒开关等（配置错误抛出 400）。 */
function saveSettings(patch = {}) {
  const s = readSettings()
  if (typeof patch.autoBackup === 'boolean') s.autoBackup = patch.autoBackup
  if (typeof patch.includeFiles === 'boolean') s.includeFiles = patch.includeFiles
  if (typeof patch.healthReminder === 'boolean') s.healthReminder = patch.healthReminder
  if (typeof patch.encryptBackups === 'boolean') s.encryptBackups = patch.encryptBackups
  if (typeof patch.aiTone === 'string') s.aiTone = patch.aiTone.replace(/\s+/g, ' ').trim().slice(0, 500)
  if (typeof patch.aiTerminology === 'string') s.aiTerminology = patch.aiTerminology.trim().slice(0, 1000)
  if (typeof patch.aiRetainChats === 'boolean') s.aiRetainChats = patch.aiRetainChats
  if (typeof patch.embeddingEnabled === 'boolean') s.embeddingEnabled = patch.embeddingEnabled
  if (Object.prototype.hasOwnProperty.call(patch, 'embeddingEndpoint')) {
    const ep = normalizeEmbeddingEndpoint(patch.embeddingEndpoint)
    if (!ep) {
      const err = new HttpError(400, '本地向量服务地址需为本机地址（例如 http://127.0.0.1:1234 或 http://localhost:1234）')
      err.code = 'SETTING_INVALID'
      throw err
    }
    s.embeddingEndpoint = ep
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'embeddingModel')) {
    const mdl = String(patch.embeddingModel == null ? '' : patch.embeddingModel).replace(/\s+/g, ' ').trim()
    if (!mdl) {
      const err = new HttpError(400, '请填写本地向量模型名（例如 text-embedding-qwen3-embedding-0.6b）')
      err.code = 'SETTING_INVALID'
      throw err
    }
    if (mdl.length > 160) {
      const err = new HttpError(400, '本地向量模型名过长（最多 160 个字符）')
      err.code = 'SETTING_INVALID'
      throw err
    }
    s.embeddingModel = mdl
  }
  const numeric = [
    ['autoKeepRecent', 5, 200, '自动备份保留份数需在 5–200 之间'],
    ['autoKeepDays', 1, 365, '每日自动备份保留天数需在 1–365 之间'],
    ['importantKeepDays', 1, 365, '重要项目自动备份保留天数需在 1–365 之间'],
    ['trashRetentionDays', 0, 3650, '回收站提示天数需在 0–3650 之间（0 表示不提示）'],
  ]
  for (const [key, min, max, message] of numeric) {
    if (!Object.prototype.hasOwnProperty.call(patch, key) || patch[key] === undefined || patch[key] === null || patch[key] === '') continue
    const n = Number(patch[key])
    if (!Number.isFinite(n) || n < min || n > max) {
      const err = new HttpError(400, message)
      err.code = 'SETTING_INVALID'
      throw err
    }
    s[key] = Math.round(n)
  }
  writeSettings(s, { clearCorrupt: true })
  return settingsPublic(s)
}

function settingsPublic(s = readSettings()) {
  return {
    autoBackup: s.autoBackup,
    includeFiles: s.includeFiles,
    autoKeepRecent: s.autoKeepRecent,
    autoKeepDays: s.autoKeepDays,
    importantKeepDays: s.importantKeepDays,
    healthReminder: s.healthReminder,
    trashRetentionDays: s.trashRetentionDays,
    encryptBackups: s.encryptBackups,
    aiTone: s.aiTone || '',
    aiTerminology: s.aiTerminology || '',
    aiRetainChats: s.aiRetainChats !== false,
    embeddingEnabled: s.embeddingEnabled === true,
    embeddingEndpoint: s.embeddingEndpoint || EMBEDDING_DEFAULT_ENDPOINT,
    embeddingModel: s.embeddingModel || EMBEDDING_DEFAULT_MODEL,
    lastVerify: {
      at: s.state.lastVerifyAt,
      ok: s.state.lastVerifyOk,
      file: s.state.lastVerifyFile,
      error: s.state.lastVerifyError,
    },
  }
}

  return { readSettings, writeSettings, recordVerify, saveSettings, settingsPublic, settingsWarning }
}
