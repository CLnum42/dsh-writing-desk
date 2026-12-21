import fs from 'node:fs'
import path from 'node:path'
import { HttpError } from '../http.js'
import { normalizeOutline, totalWords, flattenOutline, selectChapters } from '../outline.js'
import { collectIssues, formatDocument } from '../citations.js'
import { buildMarkdown, buildDocx, normalizeDocxLayout } from '../docx.js'
import { createSnapshot } from '../versions.js'
import { buildExportMeta } from '../export-roundtrip.js'
import { previewExportImport as previewImportFile, applyExportImport as applyImportFile } from '../export-import.js'

/** 文件名里不能出现的字符（macOS 禁止 / 与 NUL，Windows 另有 \:*?"<>|）。 */
function safeFilePart(name) {
  return String(name || '')
    .replace(/[\/\\:*?"<>|\u0000-\u001f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80) || '未命名'
}

/** 响应头只放不影响导出的小体积摘要；条目过多时截断，避免 HTTP 头超限。 */
function headerJson(value, maxLen = 3500) {
  const arr = Array.isArray(value) ? value : []
  let encoded = encodeURIComponent(JSON.stringify(arr))
  if (encoded.length <= maxLen) return encoded
  const short = arr.slice(0, 5).map(x => String(x).slice(0, 120))
  short.push(`…共 ${arr.length} 条，完整内容请查看导出预览 / 检查`)
  encoded = encodeURIComponent(JSON.stringify(short))
  if (encoded.length <= maxLen) return encoded
  return encodeURIComponent(JSON.stringify({ truncated: true, count: arr.length }))
}

export function createVersionHandlers(shared) {
  const { store, zotero, git, mustProject, mustWritableProject } = shared
  return {
    /* ── versions ── */
    async listVersions(id) {
      mustProject(id)
      return { versions: store.getVersionIndex(id) }
    },

    async createVersion(id, body) {
      const reason = body.reason || 'manual'
      const out = await store.withProject(id, async () => {
        const project = mustWritableProject(id)
        const entry = createSnapshot(store, id, { label: body.label, reason })
        if (reason === 'commit' && entry && entry.unchanged) {
          throw new HttpError(409, '当前内容与最新提交一致，没有需要提交的修改')
        }
        return { version: entry, versions: store.getVersionIndex(id), _projectName: project.name || '' }
      })
      // 配置好 Git 后，项目里的「版本提交」默认 commit + push；Git 失败不回滚版本、不阻断写作，只在结果里说明。
      if (reason === 'commit' && git) {
        try {
          out.git = await git.sync({ kind: 'version', message: `版本提交：${body.label || out._projectName || '未命名项目'}` })
        } catch (error) {
          out.git = { ok: false, committed: false, pushed: false, error: error && error.message ? error.message : String(error) }
        }
      }
      delete out._projectName
      return out
    },

    async getVersion(id, vid) {
      mustProject(id)
      if (!/^[\w-]+$/.test(vid)) throw new HttpError(400, '无效的版本 ID')
      const snap = store.getVersionSnapshot(id, vid)
      if (!snap) throw new HttpError(404, '版本不存在')
      return { version: snap }
    },

    async restoreVersion(id, vid) {
      const out = await store.withProject(id, async () => {
        const project = mustWritableProject(id)
        if (!/^[\w-]+$/.test(vid)) throw new HttpError(400, '无效的版本 ID')
        const snap = store.getVersionSnapshot(id, vid)
        if (!snap) throw new HttpError(404, '版本不存在')
        createSnapshot(store, id, { reason: 'before-restore' })
        const chapters = normalizeOutline(snap.chapters)
        store.saveOutline(id, chapters)
        project.outlineRevision = (project.outlineRevision || 0) + 1
        store.saveProject(project)
        // 恢复作为一次新的整书提交进入历史，形成线性记录；不改写/删除后续已有版本。
        // 若恢复后的内容已经和最近一次提交完全一致（例如点开的就是当前版本），不重复制造同内容提交。
        const restored = createSnapshot(store, id, { label: `恢复到：${snap.label || vid}`, reason: 'commit' })
        const unchanged = !!restored.unchanged
        return { chapters, versions: store.getVersionIndex(id), wordCount: totalWords(chapters), revision: project.outlineRevision, version: restored, restoredUnchanged: unchanged, _snapLabel: snap.label || vid }
      })
      if (git) {
        try {
          out.git = await git.sync({ kind: 'version', message: `恢复版本并提交：${out._snapLabel || vid}` })
        } catch (error) {
          out.git = { ok: false, committed: false, pushed: false, error: error && error.message ? error.message : String(error) }
        }
      }
      delete out._snapLabel
      return out
    },


    /* ── citations & export ── */
    async checkCitations(id) {
      mustProject(id)
      const chapters = store.getOutline(id)
      const refs = store.getEffectiveRefs(id)
      return { issues: collectIssues(chapters, refs), refCount: refs.filter(r => r && r.status !== 'missing').length }
    },

    async previewExportImport(id, body) {
      return previewImportFile(id, body, shared)
    },

    async applyExportImport(id, body) {
      return applyImportFile(id, body, shared)
    },

    async exportProject(id, body, res) {
      const project = mustProject(id)
      let allChapters = store.getOutline(id)
      let refs = store.getEffectiveRefs(id)
      // 按历史版本导出：章节与引用文献表都取该版本快照里冻结的那一份（未冻结文献表的旧快照退回当前文献池）
      if (body.versionId) {
        if (!/^[\w-]+$/.test(String(body.versionId))) throw new HttpError(400, '无效的版本 ID')
        const snap = store.getVersionSnapshot(id, String(body.versionId))
        if (!snap) throw new HttpError(404, '版本不存在')
        allChapters = normalizeOutline(snap.chapters)
        if (Array.isArray(snap.refs)) refs = snap.refs
      }
      const format = body.format === 'docx' ? 'docx' : 'md'
      const noteStyle = body.noteStyle === 'endnote' ? 'endnote' : 'footnote'
      // DOCX 排版选项：模板（标准 / 学位论文 / 投稿稿件）+ 自动目录 + 页码；不传时保持旧行为
      const layout = normalizeDocxLayout(body.layout && typeof body.layout === 'object' ? body.layout : { template: body.template, toc: body.toc, pageNumbers: body.pageNumbers })
      // 范围导出：chapterIds 为空表示整书；选中父章节会连同其子章节一起导出，引用按导出范围重新编号
      // 按历史版本导出时范围固定为该版本快照的整份章节（当前大纲的章节 id 对旧快照没有意义）
      const scope = body.versionId ? null : selectChapters(allChapters, body.chapterIds)
      if (!body.versionId && Array.isArray(body.chapterIds) && body.chapterIds.length && (!scope || !scope.length)) {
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
      // 整书题名：文章标题 = 项目名称（2026-12-21 起不再读独立的 docTitle 字段，旧数据原样留在盘上），再拼可选副标题
      const manuscriptTitle = project.name
      const docTitle = project.subtitle ? `${manuscriptTitle}：${project.subtitle}` : manuscriptTitle
      const title = single ? single.title : docTitle
      const baseName = safeFilePart(single ? `${manuscriptTitle}-${single.title}` : scope ? `${manuscriptTitle}-节选` : docTitle)
      // 图片图题引用的资料：导出时内嵌进 Markdown（data URI）或 Word（word/media）。
      const images = new Map()
      try {
        const referenced = new Set()
        for (const md of formatted.formatted.values()) {
          for (const m of String(md || '').matchAll(/^\s*\[\[figure:[^|\]\n]*\|[^|\]\n]*\|.*?\|([^|\]\n]+)\]\]\s*$/gm)) referenced.add(m[1])
        }
        if (referenced.size) {
          const files = store.getFiles(id)
          for (const fid of referenced) {
            const rec = files.find(f => f.id === fid)
            if (!rec || rec.kind !== 'image') continue
            const full = path.join(store.filesDir(id), rec.storedName || fid)
            if (!fs.existsSync(full)) continue
            const extMatch = String(rec.name || rec.storedName || '').toLowerCase().match(/\.(png|jpe?g|gif|webp)$/)
            const ext = (extMatch ? extMatch[1] : 'png').replace('jpeg', 'jpg')
            const mime = ext === 'jpg' ? 'image/jpeg' : `image/${ext}`
            images.set(fid, { data: fs.readFileSync(full), mime, ext, name: rec.name || `figure.${ext}` })
          }
        }
      } catch { /* 图片读取失败时退化为纯图题导出 */ }
      const exportMeta = buildExportMeta({
        projectId: id,
        projectName: project.name || '',
        docTitle: single ? '' : docTitle,
        versionId: body.versionId ? String(body.versionId) : '',
        format,
        scope: scope ? 'selected' : 'all',
        chapters,
        styleKey,
        noteStyle,
      })
      const report = {}
      const payload = {
        title,
        docTitle: single ? '' : docTitle,
        chapters,
        formatted: formatted.formatted,
        references: formatted.references,
        formattedComments: formatted.formattedComments || new Map(),
        noteStyle,
        images,
        report,
        exportMeta,
        layout,
      }
      const hasMath = [...formatted.formatted.values()].some(md => /\$\$[^$\n]+\$\$|\$[^$\n]+\$/.test(String(md || '')))
      const buildExportWarnings = () => {
        const list = [...(formatted.warnings || [])]
        if (report.unresolvedXrefs && report.unresolvedXrefs.length) {
          list.push(`有 ${report.unresolvedXrefs.length} 处交叉引用已失效，导出为【交叉引用已失效】`)
        }
        if (report.missingImages && report.missingImages.length) {
          list.push(`有 ${report.missingImages.length} 张图片原图缺失，已保留图题文字但未导出图片`)
        }
        if (format === 'docx' && hasMath) {
          list.push('Word 导出中的公式以 LaTeX 文本（$...$ / $$...$$）保留，未转换为 Word 原生公式')
        }
        return [...new Set(list.filter(Boolean))]
      }
      if (format === 'md') {
        const markdown = buildMarkdown(payload)
        const warnings = buildExportWarnings()
        return {
          filename: `${baseName}.md`,
          markdown,
          issues,
          warnings,
          referenceCount: formatted.references.length,
          chapterCount: flat.length,
          wordCount: totalWords(chapters),
          styleKey,
          noteStyle,
          exportId: exportMeta.exportId,
          exportedAt: exportMeta.exportedAt,
        }
      }
      const buf = buildDocx(payload)
      const warnings = buildExportWarnings()
      const fname = `${baseName}.docx`
      res.writeHead(200, {
        'content-type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'content-length': buf.length,
        'content-disposition': `attachment; filename="writing-desk.docx"; filename*=UTF-8''${encodeURIComponent(fname)}`,
        'x-writing-desk-filename': encodeURIComponent(fname),
        'x-writing-desk-issues': headerJson(issues),
        'x-writing-desk-warnings': headerJson(warnings),
        'x-writing-desk-export-id': encodeURIComponent(exportMeta.exportId),
        'x-writing-desk-chapter-count': String(flat.length),
        'x-writing-desk-word-count': String(totalWords(chapters)),
        'x-writing-desk-template': encodeURIComponent(layout.template),
        'cache-control': 'no-store',
      })
      res.end(buf)
      return undefined
    },
  }
}
