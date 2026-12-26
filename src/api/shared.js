import { HttpError } from '../http.js'
import { summarizeWritingStats } from '../shared/writing-stats.js'
import { annotationCounts } from '../note-annotations.js'

export function createShared(ctx, store, zotero, trash, backup, history, git) {
  const mustProject = id => {
    if (!/^[\w-]+$/.test(id)) throw new HttpError(400, '无效的项目 ID')
    const project = store.getProject(id)
    if (!project) throw new HttpError(404, '项目不存在')
    return project
  }

  /** 归档项目默认只读：所有内容写接口先过这里，返回 409 PROJECT_ARCHIVED。取消归档 / 删除项目不调用它。 */
  const mustWritableProject = id => {
    const project = mustProject(id)
    if (project.archivedAt) {
      const err = new HttpError(409, '项目已归档，当前为只读；取消归档后才能编辑')
      err.code = 'PROJECT_ARCHIVED'
      throw err
    }
    return project
  }

  const projectStats = project => {
    const stats = store.getOutlineStats(project.id)
    const notes = store.getNotes(project.id)
    const counts = annotationCounts(notes)
    const annotationCount = counts.annotationCount
    const annotationNoteCount = counts.annotationNoteCount
    const noteCount = counts.noteCount
    let rhythm = { todayWords: 0, streakDays: 0 }
    try { rhythm = summarizeWritingStats(store.getWritingStats(project.id)) } catch { /* 统计损坏不影响项目打开 */ }
    return {
      chapterCount: stats.chapterCount,
      writtenCount: stats.writtenCount,
      wordCount: stats.wordCount,
      targetWords: stats.targetWords,
      noteCount,
      annotationCount,
      annotationNoteCount,
      fileCount: store.getFiles(project.id).length,
      refCount: store.getRefs(project.id).length,
      versionCount: store.getVersionIndex(project.id).length,
      todayWords: rhythm.todayWords || 0,
      streakDays: rhythm.streakDays || 0,
    }
  }

  /** 应用级 AI 默认偏好（跨项目；项目设置优先覆盖）。 */
  const getAppAiPrefs = () => {
    try {
      const st = backup.settingsPublic()
      return { aiTone: st.aiTone || '', aiTerminology: st.aiTerminology || '' }
    } catch { return { aiTone: '', aiTerminology: '' } }
  }

  return { ctx, store, zotero, trash, backup, history, git, mustProject, mustWritableProject, projectStats, getAppAiPrefs }
}
