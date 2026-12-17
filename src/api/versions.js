import { HttpError } from '../http.js'
import { str } from '../util.js'
import { normalizeOutline, cloneOutline, totalWords, flattenOutline, selectChapters } from '../outline.js'
import { collectIssues, formatDocument, STYLE_LABELS } from '../citations.js'
import { buildMarkdown, buildDocx } from '../docx.js'
import { createSnapshot } from '../versions.js'

/** 文件名里不能出现的字符（macOS 禁止 / 与 NUL，Windows 另有 \:*?"<>|）。 */
function safeFilePart(name) {
  return String(name || '')
    .replace(/[\/\\:*?"<>|\u0000-\u001f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80) || '未命名'
}

export function createVersionHandlers(shared) {
  const { store, zotero, mustProject } = shared
  return {
    /* ── versions ── */
    async listVersions(id) {
      mustProject(id)
      return { versions: store.getVersionIndex(id) }
    },

    async createVersion(id, body) {
      return store.withProject(id, async () => {
        mustProject(id)
        const entry = createSnapshot(store, id, { label: body.label, reason: body.reason || 'manual' })
        return { version: entry, versions: store.getVersionIndex(id) }
      })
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

    async exportProject(id, body, res) {
      const project = mustProject(id)
      const allChapters = store.getOutline(id)
      const refs = store.getRefs(id)
      const format = body.format === 'docx' ? 'docx' : 'md'
      // 范围导出：chapterIds 为空表示整书；选中父章节会连同其子章节一起导出，引用按导出范围重新编号
      const scope = selectChapters(allChapters, body.chapterIds)
      if (Array.isArray(body.chapterIds) && body.chapterIds.length && (!scope || !scope.length)) {
        throw new HttpError(400, '所选章节不存在或已被删除')
      }
      const chapters = scope || allChapters
      const styleKey = body.styleKey === 'apa' || body.styleKey === 'gb7714' ? body.styleKey : (project.citationStyle || 'gb7714')
      const formatted = await formatDocument({
        chapters,
        refs,
        styleKey,
        zotero,
      })
      const issues = collectIssues(chapters, refs)
      const flat = flattenOutline(chapters)
      // 只选了一个章节（即使它带子章节）时，标题与文件名都用这个章节的名字
      const single = scope && scope.length === 1 ? scope[0] : null
      // 整书题名：主标题 + 可选副标题（副标题为空时就是主标题）
      const docTitle = project.subtitle ? `${project.name}：${project.subtitle}` : project.name
      const title = single ? single.title : docTitle
      const baseName = safeFilePart(single ? `${project.name}-${single.title}` : scope ? `${project.name}-节选` : docTitle)
      const payload = {
        title,
        docTitle: single ? '' : docTitle,
        chapters,
        formatted: formatted.formatted,
        references: formatted.references,
      }
      if (format === 'md') {
        const markdown = buildMarkdown(payload)
        return {
          filename: `${baseName}.md`,
          markdown,
          issues,
          warnings: formatted.warnings,
          referenceCount: formatted.references.length,
          chapterCount: flat.length,
          wordCount: totalWords(chapters),
          styleKey,
        }
      }
      const buf = buildDocx(payload)
      const fname = `${baseName}.docx`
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
