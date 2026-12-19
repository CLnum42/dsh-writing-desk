import { HttpError } from '../http.js'

export function createShared(ctx, store, zotero, trash) {
  const mustProject = id => {
    if (!/^[\w-]+$/.test(id)) throw new HttpError(400, '无效的项目 ID')
    const project = store.getProject(id)
    if (!project) throw new HttpError(404, '项目不存在')
    return project
  }

  const projectStats = project => {
    const stats = store.getOutlineStats(project.id)
    return {
      chapterCount: stats.chapterCount,
      writtenCount: stats.writtenCount,
      wordCount: stats.wordCount,
      targetWords: stats.targetWords,
      noteCount: store.getNotes(project.id).length,
      fileCount: store.getFiles(project.id).length,
      refCount: store.getRefs(project.id).length,
      versionCount: store.getVersionIndex(project.id).length,
    }
  }

  return { ctx, store, zotero, trash, mustProject, projectStats }
}
