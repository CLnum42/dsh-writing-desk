import fs from 'node:fs'
import { HttpError } from '../http.js'
import { runOpenCommand } from '../open.js'
import { dirSize } from '../backup.js'
import { str } from '../util.js'

export function createDataHandlers(shared) {
  const { store, trash, backup, mustProject } = shared
  return {
    /** 数据与备份面板第一版：数据目录占用、回收站占用、备份日志与最近导出。 */
    async dataStatus() {
      const trashData = trash.list()
      const base = backup.status(trashData.stats)
      const projects = store.listProjects().map(p => ({
        id: p.id,
        name: p.name || '未命名项目',
        important: p.important === true,
        archivedAt: p.archivedAt || null,
        bytes: dirSize(store.dirOf(p.id)),
      }))
      return { ...base, projects }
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

    /**
     * 立即导出完整备份包（P0 快速版：项目目录 → .wdbackup.zip）。
     * body.projectId 给出时只备份该项目；省略时备份全部项目。
     */
    async quickBackup(body) {
      const projectId = str(body && body.projectId)
      const list = projectId ? [mustProject(projectId)] : store.listProjects()
      if (!list.length) throw new HttpError(400, '还没有可备份的项目')
      const backups = []
      try {
        for (const project of list) backups.push(backup.quickBackupProject(project))
      } catch (error) {
        throw new HttpError(500, `导出备份包失败：${error && error.message ? error.message : error}`)
      }
      return {
        ok: true,
        backups,
        backup: backups[0] || null,
        status: backup.status(trash.list().stats),
      }
    },
  }
}