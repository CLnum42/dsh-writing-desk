import fs from 'node:fs'
import { HttpError } from '../http.js'
import { runOpenCommand } from '../open.js'
import { dirSize } from '../backup.js'
import { str } from '../util.js'
import { aggregateWritingActivity } from '../shared/writing-stats.js'
import { derivedStats, cleanDerived as cleanDerivedCache } from '../derived-cache.js'

export function createDataHandlers(shared) {
  const { store, trash, backup, history, git, mustProject } = shared
  return {
    /** 可再生产物缓存（只剩检索索引）：只统计 derived/index/，不再报 fulltextCount。 */
    async derivedStatus() {
      return derivedStats(store.dataDir)
    },

    /** 清理 derived/（索引缓存 + 旧版残留的 fulltext / embeddings 目录）。 */
    async cleanDerived() {
      return cleanDerivedCache(store.dataDir)
    },

    /** 数据与备份面板：数据目录占用、回收站占用、备份日志、自动备份与可恢复的备份包列表。 */
    async dataStatus() {
      try { backup.runAutoBackup() } catch { /* 自动备份失败不影响面板打开 */ }
      const trashData = trash.list()
      const base = backup.status(trashData.stats)
      const projectList = store.listProjects()
      const projects = projectList.map(p => ({
        id: p.id,
        name: p.name || '未命名项目',
        important: p.important === true,
        archivedAt: p.archivedAt || null,
        bytes: dirSize(store.dirOf(p.id)),
      }))
      // 回收站“超期”只做提示，绝不自动删除（P2 默认 trashRetentionDays=0 表示不提示）
      const retention = Number(base.settings && base.settings.trashRetentionDays) || 0
      const now = Date.now()
      const expiredOf = list => (retention > 0 ? (list || []).filter(x => { const t = Date.parse(x.deletedAt || ''); return !Number.isNaN(t) && now - t > retention * 86400000 }).length : 0)
      const trashExpiredCount = retention > 0
        ? expiredOf(trashData.projects) + expiredOf(trashData.notes) + expiredOf(trashData.files) + expiredOf(trashData.chapters)
        : 0
      let historyBytes = 0
      let historyCount = 0
      let historyTrims = 0
      for (const p of projectList) {
        try {
          const st = history.stats(p.id)
          historyBytes += st.bytes || 0
          historyCount += st.count || 0
          historyTrims += Array.isArray(st.trims) ? st.trims.length : 0
        } catch { /* ignore */ }
      }
      let gitStatus = null
      if (git) { try { gitStatus = await git.status() } catch { gitStatus = null } }
      return {
        ...base, projects, packages: backup.listPackages(),
        git: gitStatus,
        trashExpiredCount,
        historyBytes, historyCount, historyTrims,
        historyMaxBytes: history.HISTORY_MAX_BYTES || (50 * 1024 * 1024),
      }
    },

    /** 批次 5 首页「写作记录」：跨项目聚合各项目 writing-stats.json 的每日字数（只读，不落盘；days 1–730，默认 365）。 */
    async writingActivity(query) {
      const rawDays = query && typeof query.get === 'function' ? query.get('days') : (query && query.days)
      const days = Math.max(1, Math.min(730, Math.round(Number(rawDays) || 365)))
      const projects = store.listProjects().map(p => ({
        id: p.id,
        name: p.name || '未命名项目',
        archivedAt: p.archivedAt || null,
        archived: !!p.archivedAt,
        stats: store.getWritingStats(p.id),
      }))
      return aggregateWritingActivity(projects, { days })
    },

    /** 首页备份健康提醒（只读）：本机自动备份失败、最近校验失败，以及 Git/GitHub 推送异常；可在设置中关闭本机提醒。 */
    async dataHealth() {
      const base = backup.health()
      const gitHealth = git ? git.health() : { messages: [] }
      const messages = base.enabled === false ? [] : [...(base.messages || []), ...(gitHealth.messages || [])]
      return { ...base, git: gitHealth, messages, ok: messages.length === 0, level: messages.length === 0 ? 'ok' : (base.level === 'error' ? 'error' : 'warning') }
    },

    async openDataDir() {
      try {
        fs.mkdirSync(store.dataDir, { recursive: true })
        await runOpenCommand(store.dataDir)
      } catch (error) {
        throw error instanceof HttpError ? error : new HttpError(500, `无法打开数据目录：${error && error.message ? error.message : error}`)
      }
      return { ok: true, path: store.dataDir }
    },

    async openBackupsDir() {
      try {
        fs.mkdirSync(backup.backupsRoot, { recursive: true })
        await runOpenCommand(backup.backupsRoot)
      } catch (error) {
        throw error instanceof HttpError ? error : new HttpError(500, `无法打开备份目录：${error && error.message ? error.message : error}`)
      }
      return { ok: true, path: backup.backupsRoot }
    },

    /** 立即导出项目备份包（P1：manifest + 逐文件 SHA-256，可选择性不包含资料原件）。 */
    async quickBackup(body) {
      const projectId = str(body && body.projectId)
      const includeFiles = body && typeof body.includeFiles === 'boolean' ? body.includeFiles : undefined
      const password = body && typeof body.password === 'string' && body.password ? body.password : undefined
      const list = projectId ? [mustProject(projectId)] : store.listProjects()
      if (!list.length) throw new HttpError(400, '还没有可备份的项目')
      const backups = []
      try {
        for (const project of list) backups.push(backup.quickBackupProject(project, { includeFiles, password }))
      } catch (error) {
        if (error instanceof HttpError) throw error
        throw new HttpError(500, `导出备份包失败：${error && error.message ? error.message : error}`)
      }
      return {
        ok: true,
        backups,
        backup: backups[0] || null,
        status: backup.status(trash.list().stats),
      }
    },

    /** P1：POST /projects/:id/backup（写入本机 backups/exports）。 */
    async backupProject(id, body) {
      const project = mustProject(id)
      const includeFiles = body && typeof body.includeFiles === 'boolean' ? body.includeFiles : undefined
      const password = body && typeof body.password === 'string' && body.password ? body.password : undefined
      try {
        const pkg = backup.quickBackupProject(project, { includeFiles, password })
        return { ok: true, backup: pkg }
      } catch (error) {
        if (error instanceof HttpError) throw error
        throw new HttpError(500, `导出备份包失败：${error && error.message ? error.message : error}`)
      }
    },

    async listBackups() {
      return { packages: backup.listPackages(), settings: backup.settingsPublic() }
    },

    async verifyBackup(body) {
      const file = backup.resolvePackagePath(body || {})
      if (!file) {
        const err = new HttpError(404, '找不到备份包（请确认 backupId 或绝对路径）')
        err.code = 'BACKUP_NOT_FOUND'
        throw err
      }
      const password = body && typeof body.password === 'string' ? body.password : undefined
      const result = backup.verifyPackage(file, password)
      // 仅在真正完成完整性校验后记录成功/失败；缺口令或口令输错属于输入问题，不计入健康告警
      if (!result.needPassword && !result.passwordError) {
        try { backup.recordVerify(result, file) } catch { /* ignore */ }
      }
      return { ...result, backup: { file, fileName: file.split('/').pop() } }
    },

    async restoreBackup(body) {
      return backup.restorePackage(body || {})
    },

    async runAutoBackup(body) {
      return backup.runAutoBackup({ force: !!(body && body.force === true) })
    },

    async updateBackupSettings(body) {
      const settings = backup.saveSettings(body || {})
      return { ok: true, settings }
    },

  }
}