import { HttpError } from '../http.js'
import { normalizeOutline, totalWords, flattenOutline, selectChapters } from '../outline.js'
import { collectIssues, formatDocument } from '../citations.js'
import { buildMarkdown, parseBlocks } from '../docx.js'
import { normalizeStyleProfile, resolveStyleProfile, layoutTokens } from '../shared/style-profiles.js'
import { runAcademicChecks } from '../shared/academic-checks.js'
import { planContentChangedBetween, planRevisionOf } from '../plan-versions.js'
import { createSnapshot, updateVersionMeta as applyVersionMeta, restoreVersionPart as applyVersionRestore, restoreChaptersFromSnapshot } from '../versions.js'
import { buildProjectExport, openExportPath } from '../export-service.js'
import { previewExportImport as previewImportFile, applyExportImport as applyImportFile } from '../export-import.js'
import { projectWritingLanguage } from '../shared/writing-language.js'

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
        const entry = createSnapshot(store, id, { label: body.label, reason, note: body.note })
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

    async updateVersionMeta(id, vid, body) {
      if (!/^[\w-]+$/.test(vid)) throw new HttpError(400, '无效的版本 ID')
      const patch = body && typeof body === 'object' ? body : {}
      if (patch.label !== undefined && !String(patch.label || '').trim()) throw new HttpError(400, '版本名称不能为空')
      const out = await store.withProject(id, async () => {
        mustWritableProject(id)
        const res = applyVersionMeta(store, id, vid, patch)
        if (!res) throw new HttpError(404, '版本不存在')
        return res
      })
      return out
    },

    async restoreVersionPart(id, vid, body) {
      if (!/^[\w-]+$/.test(vid)) throw new HttpError(400, '无效的版本 ID')
      const out = await store.withProject(id, async () => {
        mustWritableProject(id)
        return applyVersionRestore(store, id, vid, body || {})
      })
      return out
    },

    async getVersion(id, vid) {
      mustProject(id)
      if (!/^[\w-]+$/.test(vid)) throw new HttpError(400, '无效的版本 ID')
      const snap = store.getVersionSnapshot(id, vid)
      if (!snap) throw new HttpError(404, '版本不存在')
      return { version: snap }
    },

    async restoreVersion(id, vid, body) {
      const out = await store.withProject(id, async () => {
        const project = mustWritableProject(id)
        if (!/^[\w-]+$/.test(vid)) throw new HttpError(400, '无效的版本 ID')
        const expectedRevision = body && body.expectedRevision !== undefined && body.expectedRevision !== null ? Number(body.expectedRevision) : null
        if (expectedRevision !== null && (expectedRevision !== expectedRevision || (Number(project.outlineRevision) || 0) !== expectedRevision)) {
          const err = new HttpError(409, '项目内容在确认后已发生变化，已取消恢复；请重新确认后再试')
          err.code = 'VERSION_RESTORE_CONFLICT'
          throw err
        }
        const snap = store.getVersionSnapshot(id, vid)
        if (!snap) throw new HttpError(404, '版本不存在')
        createSnapshot(store, id, { reason: 'before-restore' })
        const beforeRestore = store.getOutline(id)
        store.saveOutline(id, restoreChaptersFromSnapshot(store, id, snap))
        project.outlineRevision = (project.outlineRevision || 0) + 1
        if (planContentChangedBetween(beforeRestore, store.getOutline(id))) project.planRevision = planRevisionOf(project) + 1
        store.saveProject(project)
        // 恢复作为一次新的整书提交进入历史，形成线性记录；不改写/删除后续已有版本。
        // 若恢复后的内容已经和最近一次提交完全一致（例如点开的就是当前版本），不重复制造同内容提交。
        const restored = createSnapshot(store, id, { label: `恢复到：${snap.label || vid}`, reason: 'commit' })
        const unchanged = !!restored.unchanged
        const chapters = store.getOutline(id)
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

    /** #12 Word 版式预览：与 DOCX 导出共用 Style Profile → layoutTokens → Markdown 块，返回近似样张数据。 */
    async previewExportLayout(id, body) {
      const project = mustProject(id)
      let chaptersAll = store.getOutline(id)
      let refs = store.getEffectiveRefs(id)
      const vid = body && body.versionId ? String(body.versionId) : ''
      // 按历史版本预览：与 buildProjectExport 同口径，章节与文献表都取该版本快照
      if (vid) {
        if (!/^[\w-]+$/.test(vid)) throw new HttpError(400, '无效的版本 ID')
        const snap = store.getVersionSnapshot(id, vid)
        if (!snap) throw new HttpError(404, '版本不存在')
        chaptersAll = normalizeOutline(snap.chapters)
        if (Array.isArray(snap.refs)) refs = snap.refs
      }
      const scope = vid ? null : selectChapters(chaptersAll, body && body.chapterIds)
      const chapters = scope && scope.length ? scope : chaptersAll
      const single = scope && scope.length === 1 ? scope[0] : null
      const profile = normalizeStyleProfile((body && body.styleProfile) || resolveStyleProfile(project))
      const tokens = layoutTokens(profile)
      const styleKey = (body && (body.styleKey === 'apa' || body.styleKey === 'gb7714')) ? body.styleKey : (project.citationStyle || profile.citation.style || 'gb7714')
      const noteStyle = body && body.noteStyle === 'endnote' ? 'endnote' : 'footnote'
      const language = projectWritingLanguage(project)
      const formatted = await formatDocument({ chapters, refs, styleKey, zotero, language })
      const manuscriptTitle = project.name
      const docTitle = project.subtitle ? `${manuscriptTitle}${language === 'en' ? ': ' : '：'}${project.subtitle}` : manuscriptTitle
      const titleEn = single ? '' : String(project.titleEn || '').trim()
      const meta = project.meta && typeof project.meta === 'object' ? project.meta : {}
      const frontMatter = single ? null : {
        author: meta.author || '', affiliation: meta.affiliation || '', abstract: meta.abstract || '',
        abstractLabel: (profile.structure && profile.structure.abstract && profile.structure.abstract.label) || (language === 'en' ? 'Abstract' : '摘要'),
        keywordsLabel: language === 'en' ? 'Keywords' : '关键词',
        keywords: meta.keywords || '', funding: meta.funding || '',
        anonymize: !!(profile.submission && profile.submission.anonymize),
      }
      const markdown = buildMarkdown({
        title: single ? single.title : docTitle, docTitle: single ? '' : docTitle, titleEn,
        chapters, formatted: formatted.formatted, references: formatted.references,
        noteStyle, images: new Map(), formattedComments: formatted.formattedComments || new Map(),
        frontMatter, language,
      })
      // 预览前的 Markdown 后处理：脚注定义（[^n]: …）收进预览尾注区，不当作正文段落显示
      const previewNotes = []
      const previewMd = markdown.replace(/^\[\^(\d+)\]:\s*(.+)$/gm, (m, id, body) => {
        if (previewNotes.length < 80) previewNotes.push({ id, body: String(body || '').trim() })
        return ''
      })
      const blocks = parseBlocks(previewMd).slice(0, 160)
      const warnings = []
      const known = new Set(['宋体', '黑体', '仿宋', '楷体', '微软雅黑', 'Times New Roman', 'Arial', 'Calibri', 'Georgia'])
      if (!known.has(tokens.body.eastAsia)) warnings.push(`系统中文字体「${tokens.body.eastAsia}」不一定已安装，Word 打开时可能用替代字体；预览按近似字形显示。`)
      if (!known.has(tokens.body.latin)) warnings.push(`西文字体「${tokens.body.latin}」不一定已安装，Word 打开时可能用替代字体。`)
      warnings.push('此预览与 Word 导出共用同一套 Style Profile / 排版 tokens；分页、表格换行与图题位置由 Word 排版引擎最终决定，预览为近似样张（最多约 4 页）。')
      if (tokens.anonymize) warnings.push('当前档案要求匿名评审：导出时会隐藏作者、单位与基金信息，正文身份信息仍请用检查栏核对。')
      const checks = runAcademicChecks({ project, chapters: chaptersAll, notes: store.getNotes(id), refs, profile })
      return {
        profileName: profile.name, tokens, markdown, blocks, previewNotes, frontMatter, language,
        warnings, issues: checks.counts, styleKey, noteStyle,
        chapterCount: flattenOutline(chapters).length,
        referenceCount: (formatted.references || []).length,
      }
    },

    async exportProject(id, body, res) {
      const project = mustProject(id)
      const out = await buildProjectExport({ store, zotero, id, project, body })
      if (out.kind === 'md') {
        openExportPath(out.openPath)
        return out.data
      }
      res.writeHead(200, out.headers)
      res.end(out.buf)
      openExportPath(out.openPath)
      return undefined
    },
  }
}
