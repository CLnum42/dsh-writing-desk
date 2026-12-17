import { HttpError } from '../http.js'
import { str } from '../util.js'
import { normalizeOutline, cloneOutline, totalWords } from '../outline.js'
import { collectIssues, formatDocument, STYLE_LABELS } from '../citations.js'
import { buildMarkdown, buildDocx } from '../docx.js'
import { createSnapshot } from '../versions.js'

export function createVersionHandlers(shared) {
  const { store, zotero, mustProject } = shared
  return {
    /* ── versions ── */
    async listVersions(id) {
      mustProject(id)
      return { versions: store.getVersionIndex(id) }
    },

    async createVersion(id, body) {
      mustProject(id)
      const entry = createSnapshot(store, id, { label: body.label, reason: body.reason || 'manual' })
      return { version: entry, versions: store.getVersionIndex(id) }
    },

    async getVersion(id, vid) {
      mustProject(id)
      if (!/^[\w-]+$/.test(vid)) throw new HttpError(400, '无效的版本 ID')
      const snap = store.getVersionSnapshot(id, vid)
      if (!snap) throw new HttpError(404, '版本不存在')
      return { version: snap }
    },

    async restoreVersion(id, vid) {
      return store.withProject(id, async () => {
        const project = mustProject(id)
        if (!/^[\w-]+$/.test(vid)) throw new HttpError(400, '无效的版本 ID')
        const snap = store.getVersionSnapshot(id, vid)
        if (!snap) throw new HttpError(404, '版本不存在')
        createSnapshot(store, id, { reason: 'before-restore' })
        const chapters = normalizeOutline(snap.chapters)
        store.saveOutline(id, chapters)
        project.outlineRevision = (project.outlineRevision || 0) + 1
        store.saveProject(project)
        return { chapters, versions: store.getVersionIndex(id), wordCount: totalWords(chapters), revision: project.outlineRevision }
      })
    },

    /* ── citations & export ── */
    async checkCitations(id) {
      mustProject(id)
      const chapters = store.getOutline(id)
      const refs = store.getRefs(id)
      return { issues: collectIssues(chapters, refs), refCount: refs.length }
    },

    async exportProject(req, res, id, body) {
      const project = mustProject(id)
      const chapters = store.getOutline(id)
      const refs = store.getRefs(id)
      const format = body.format === 'docx' ? 'docx' : 'md'
      const formatted = await formatDocument({
        chapters,
        refs,
        styleKey: project.citationStyle || 'gb7714',
        zotero,
      })
      const issues = collectIssues(chapters, refs)
      const payload = {
        title: project.name,
        chapters,
        formatted: formatted.formatted,
        references: formatted.references,
      }
      if (format === 'md') {
        const markdown = buildMarkdown(payload)
        return {
          filename: `${project.name}.md`,
          markdown,
          issues,
          warnings: formatted.warnings,
          referenceCount: formatted.references.length,
        }
      }
      const buf = buildDocx(payload)
      const fname = `${project.name}.docx`
      res.writeHead(200, {
        'content-type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'content-length': buf.length,
        'content-disposition': `attachment; filename="writing-desk.docx"; filename*=UTF-8''${encodeURIComponent(fname)}`,
        'x-writing-desk-filename': encodeURIComponent(fname),
        'x-writing-desk-issues': encodeURIComponent(JSON.stringify(issues)),
        'x-writing-desk-warnings': encodeURIComponent(JSON.stringify(formatted.warnings)),
        'cache-control': 'no-store',
      })
      res.end(buf)
      return undefined
    },
  }
}
