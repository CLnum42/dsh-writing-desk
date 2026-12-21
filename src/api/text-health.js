import { HttpError } from '../http.js'
import { flattenOutline, totalWords, countWords } from '../outline.js'
import { normalizeTerminology, lintChapters } from '../shared/text-health.js'

/** 本机文字体检（只读、不调用 AI）：术语不一致 + 常见标点 / 用字问题。 */
export function createTextHealthHandlers(shared) {
  const { store, mustProject } = shared
  return {
    async runLint(id) {
      mustProject(id)
      const project = store.getProject(id)
      if (!project) throw new HttpError(404, '项目不存在')
      const chapters = store.getOutline(id)
      const flat = flattenOutline(chapters).map(({ node }) => ({
        id: node.id,
        title: node.title || '',
        draft: String(node.draft || ''),
      }))
      const terms = normalizeTerminology(project.terminology)
      const result = lintChapters(flat, terms)
      return {
        projectId: id,
        checkedAt: new Date().toISOString(),
        ...result,
        chapterCount: flat.length,
        wordCount: totalWords(chapters),
        checkedChapters: flat.filter(x => countWords(x.draft) > 0).length,
      }
    },
  }
}