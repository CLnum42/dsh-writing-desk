import fs from 'node:fs'
import { HttpError } from '../http.js'
import { runOpenCommand } from '../open.js'
import { dirSize } from '../backup.js'
import { str } from '../util.js'

export function createDataHandlers(shared) {
  const { store, trash, backup, mustProject } = shared
  return {
    /** 数据与备份面板：数据目录占用、回收站占用、备份日志、自动/异盘状态与可恢复的备份包列表。 */
    async dataStatus() {
      try { backup.runAutoBackup() } catch { /* 自动备份失败不影响面板打开 */ }
      const trashData = trash.list()
      const base = backup.status(trashData.stats)
      const projects = store.listProjects().map(p => ({
        id: p.id,
        name: p.name || '未命名项目',
        important: p.important === true,
        archivedAt: p.archivedAt || null,
        bytes: dirSize(store.dirOf(p.id)),
      }))
      return { ...base, projects, packages: backup.listPackages() }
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
      const list = projectId ? [mustProject(projectId)] : store.listProjects()
      if (!list.length) throw new HttpError(400, '还没有可备份的项目')
      const backups = []
      try {
        for (const project of list) backups.push(backup.quickBackupProject(project, { includeFiles }))
      } catch (error) {
        throw new HttpError(500, `导出备份包失败：${error && error.message ? error.message : error}`)
      }
      const failedMirror = backups.find(b => b.mirror && b.mirror.ok === false)
      return {
        ok: true,
        backups,
        backup: backups[0] || null,
        mirror: failedMirror ? failedMirror.mirror : (backups[0] && backups[0].mirror) || null,
        status: backup.status(trash.list().stats),
      }
    },

    /** P1：POST /projects/:id/backup（写入本机 backups/exports，并尝试镜像异盘）。 */
    async backupProject(id, body) {
      const project = mustProject(id)
      const includeFiles = body && typeof body.includeFiles === 'boolean' ? body.includeFiles : undefined
      try {
        const pkg = backup.quickBackupProject(project, { includeFiles })
        return { ok: true, backup: pkg, mirror: pkg.mirror || null }
      } catch (error) {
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
      const result = backup.verifyPackage(file)
      return { ...result, backup: { file, fileName: file.split('/').pop() } }
    },

    async restoreBackup(body) {
      return backup.restorePackage(body || {})
    },

    async runAutoBackup(body) {
      return backup.runAutoBackup({ force: !!(body && body.force === true) })
    },

    async mirrorNow() {
      return backup.mirrorLatest()
    },

    async updateBackupSettings(body) {
      const settings = backup.saveSettings(body || {})
      let mirror = null
      if (body && typeof body.externalDir === 'string' && body.externalDir.trim()) {
        try { mirror = backup.mirrorLatest() } catch (error) { mirror = { ok: false, copied: 0, failed: 1, errors: [error.message || String(error)] } }
      }
      return { ok: true, settings, mirror }
    },

    async openExternalDir() {
      const settings = backup.settingsPublic()
      if (!settings.externalDir) throw new HttpError(400, '尚未设置异盘 / 云盘备份目录')
      try {
        await runOpenCommand(settings.externalDir)
      } catch (error) {
        throw error instanceof HttpError ? error : new HttpError(500, `无法打开异盘备份目录：${error && error.message ? error.message : error}`)
      }
      return { ok: true, path: settings.externalDir }
    },
  }
}