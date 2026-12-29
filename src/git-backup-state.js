/** Git 备份设置（含 state）与操作日志的读写；坏文件隔离提示由 corruptWarning 暴露给健康检查。 */
import fs from 'node:fs'
import { DEFAULT_BRANCH, LOG_KEEP, nowIso, validateBranch } from './git-backup-common.js'
import { readJsonQuarantined, writeJsonAtomic } from './json-file.js'

export function createGitBackupState({ settingsFile, legacyFile = '', logFile }) {
  let corruptWarning = null

  function readSettings() {
    const source = !fs.existsSync(settingsFile) && legacyFile && fs.existsSync(legacyFile) ? legacyFile : settingsFile
    const read = readJsonQuarantined(source, {})
    if (read.corrupt) corruptWarning = read.corrupt
    const raw = read.value
    const s = raw && typeof raw === 'object' ? raw : {}
    const st = s.state && typeof s.state === 'object' ? s.state : {}
    return {
      enabled: s.enabled === true,
      remoteUrl: typeof s.remoteUrl === 'string' ? s.remoteUrl : '',
      githubSlug: typeof s.githubSlug === 'string' ? s.githubSlug : '',
      remotePrivateVerified: s.remotePrivateVerified === true,
      branch: validateBranch(s.branch || DEFAULT_BRANCH),
      autoPush: s.autoPush !== false,
      includeFiles: s.includeFiles !== false,
      state: {
        lastAttemptAt: st.lastAttemptAt || null,
        lastSyncAt: st.lastSyncAt || null,
        lastSyncKind: st.lastSyncKind || null,
        lastCommitAt: st.lastCommitAt || null,
        lastCommit: st.lastCommit || null,
        lastMessage: st.lastMessage || null,
        lastPushAt: st.lastPushAt || null,
        lastPushOk: typeof st.lastPushOk === 'boolean' ? st.lastPushOk : null,
        lastError: st.lastError || null,
        lastWarning: st.lastWarning || null,
        lastLargeSkipped: Array.isArray(st.lastLargeSkipped) ? st.lastLargeSkipped : [],
        nextRetryAt: st.nextRetryAt || null,
        retryCount: Number(st.retryCount) > 0 ? Number(st.retryCount) : 0,
      },
    }
  }

  function writeSettings(settings, { clearCorrupt = false } = {}) {
    writeJsonAtomic(settingsFile, settings)
    if (clearCorrupt) corruptWarning = null
  }

  return {
    readSettings, writeSettings, readLog, appendLog,
    get corruptWarning() { return corruptWarning },
  }

  function readLog() {
    const raw = readJsonQuarantined(logFile, []).value
    return Array.isArray(raw) ? raw : []
  }

  function appendLog(entry) {
    const list = readLog()
    list.push({ at: nowIso(), ...entry })
    try { writeJsonAtomic(logFile, list.slice(-LOG_KEEP)) } catch { /* 日志失败不影响同步 */ }
  }

}
