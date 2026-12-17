import { HttpError } from '../http.js'
import { flattenOutline, countWords, totalWords, totalTarget } from '../outline.js'

export function createShared(ctx, store, zotero, trash) {
  const mustProject = id => {
    if (!/^[\w-]+$/.test(id)) throw new HttpError(400, '无效的项目 ID')
    const project = store.getProject(id)
    if (!project) throw new HttpError(404, '项目不存在')
    return project
  }

  const projectStats = project => {
    const outline = store.getOutline(project.id)
    const flat = flattenOutline(outline)
    return {
      chapterCount: flat.length,
      writtenCount: flat.filter(x => countWords(x.node.draft) > 0).length,
      wordCount: totalWords(outline),
      targetWords: totalTarget(outline),
      noteCount: store.getNotes(project.id).length,
      fileCount: store.getFiles(project.id).length,
      refCount: store.getRefs(project.id).length,
      versionCount: store.getVersionIndex(project.id).length,
    }
  }

  return { ctx, store, zotero, trash, mustProject, projectStats }
}
