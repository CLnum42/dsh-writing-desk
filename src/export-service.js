import { HttpError } from './http.js'
import { normalizeOutline, totalWords, flattenOutline, selectChapters } from './outline.js'
import { collectIssues, formatDocument } from './citations.js'
import { buildMarkdown, buildDocx, normalizeDocxLayout } from './docx.js'
import { normalizeStyleProfile } from './shared/style-profiles.js'
import { buildExportMeta } from './export-roundtrip.js'
import { richDocTableFills } from './shared/rich-text.js'
import { runOpenCommand } from './open.js'
import { projectWritingLanguage } from './shared/writing-language.js'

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

/** 后台打开导出的文件：失败不影响导出结果。 */
export function openExportPath(filePath) {
  if (!filePath) return
  try { runOpenCommand(filePath).catch(() => {}) } catch { /* ignore */ }
}

/** 组装整书 / 节选 / 历史版本导出；返回 Markdown 数据或 DOCX 二进制与响应头。 */
export async function buildProjectExport({ store, zotero, id, project, body }) {
  const b = body && typeof body === 'object' ? body : {}
  let allChapters = store.getOutline(id)
  let refs = store.getEffectiveRefs(id)
  // 按历史版本导出：章节与引用文献表都取该版本快照里冻结的那一份（未冻结文献表的旧快照退回当前文献池）
  if (b.versionId) {
    if (!/^[\w-]+$/.test(String(b.versionId))) throw new HttpError(400, '无效的版本 ID')
    const snap = store.getVersionSnapshot(id, String(b.versionId))
    if (!snap) throw new HttpError(404, '版本不存在')
    allChapters = normalizeOutline(snap.chapters)
    if (Array.isArray(snap.refs)) refs = snap.refs
  }
  const format = b.format === 'docx' ? 'docx' : 'md'
  const noteStyle = b.noteStyle === 'endnote' ? 'endnote' : 'footnote'
  // DOCX 排版选项：传入 layout.styleProfile 时完全由 Style Profile tokens 驱动；
  // 未传时保持旧模板行为（历史调用与旧测试兼容）。客户端导出默认会带上项目 Profile。
  const rawLayout = b.layout && typeof b.layout === 'object' ? b.layout : { template: b.template, toc: b.toc, pageNumbers: b.pageNumbers }
  const layoutInput = rawLayout && rawLayout.styleProfile
    ? { ...rawLayout, styleProfile: normalizeStyleProfile(rawLayout.styleProfile) }
    : rawLayout
  const layout = normalizeDocxLayout(layoutInput)
  const activeProfile = layout.profile || null
  // 范围导出：chapterIds 为空表示整书；选中父章节会连同其子章节一起导出，引用按导出范围重新编号
  // 按历史版本导出时范围固定为该版本快照的整份章节（当前大纲的章节 id 对旧快照没有意义）
  const scope = b.versionId ? null : selectChapters(allChapters, b.chapterIds)
  if (!b.versionId && Array.isArray(b.chapterIds) && b.chapterIds.length && (!scope || !scope.length)) {
    throw new HttpError(400, '所选章节不存在或已被删除')
  }
  const chapters = scope || allChapters
  const styleKey = b.styleKey === 'apa' || b.styleKey === 'gb7714' ? b.styleKey : (project.citationStyle || 'gb7714')
  const language = projectWritingLanguage(project)
  const formatted = await formatDocument({ chapters, refs, styleKey, zotero, language })
  const issues = collectIssues(chapters, refs)
  const flat = flattenOutline(chapters)
  // 只选了一个章节（即使它带子章节）时，标题与文件名都用这个章节的名字
  const single = scope && scope.length === 1 ? scope[0] : null
  // 整书题名：文章标题 = 项目名称（2026-12-21 起不再读独立的 docTitle 字段，旧数据原样留在盘上），再拼可选副标题
  const manuscriptTitle = project.name
  const docTitle = project.subtitle ? `${manuscriptTitle}${language === 'en' ? ': ' : '：'}${project.subtitle}` : manuscriptTitle
  // 英文标题：整书 / 多章节选导出时追加在中文题名之后；单章导出不带
  const titleEn = single ? '' : String(project.titleEn || '').trim()
  const title = single ? single.title : docTitle
  // 英文项目标题用 ASCII 冒号，但文件名里冒号在 macOS / Windows 都不能保留，用「 - 」连接主副标题
  const fileDocTitle = language === 'en' && project.subtitle ? `${manuscriptTitle} - ${project.subtitle}` : docTitle
  const baseName = safeFilePart(single ? `${manuscriptTitle}-${single.title}` : scope ? `${manuscriptTitle}-节选` : fileDocTitle)
  const meta = project.meta && typeof project.meta === 'object' ? project.meta : {}
  const frontMatter = single ? null : {
    author: meta.author || '', affiliation: meta.affiliation || '', abstract: meta.abstract || '',
    abstractLabel: (activeProfile && activeProfile.structure && activeProfile.structure.abstract && activeProfile.structure.abstract.label) || (language === 'en' ? 'Abstract' : '摘要'),
    keywordsLabel: language === 'en' ? 'Keywords' : '关键词',
    keywords: meta.keywords || '', funding: meta.funding || '',
    anonymize: !!(activeProfile && activeProfile.submission && activeProfile.submission.anonymize),
  }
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
        const data = store.readFileBlob(id, rec.storedName || fid)
        if (!data) continue
        const extMatch = String(rec.name || rec.storedName || '').toLowerCase().match(/\.(png|jpe?g|gif|webp)$/)
        const ext = (extMatch ? extMatch[1] : 'png').replace('jpeg', 'jpg')
        const mime = ext === 'jpg' ? 'image/jpeg' : `image/${ext}`
        images.set(fid, { data, mime, ext, name: rec.name || `figure.${ext}` })
      }
    }
  } catch { /* 图片读取失败时退化为纯图题导出 */ }
  const exportMeta = buildExportMeta({
    projectId: id,
    projectName: project.name || '',
    docTitle: single ? '' : docTitle,
    titleEn,
    versionId: b.versionId ? String(b.versionId) : '',
    format,
    scope: scope ? 'selected' : 'all',
    chapters,
    styleKey,
    noteStyle,
  })
  const report = {}
  // 单元格底色只存在富文本 doc（chapters/<id>.json）里：导出 Word 前按章节读取并提取底色矩阵
  const tableFills = new Map()
  if (!b.versionId) {
    for (const { node } of flat) {
      if (!node || !node.id) continue
      try {
        const doc = store.readChapterDoc(id, node.id)
        if (!doc) continue
        const fills = richDocTableFills(doc)
        if (fills.some(t => t.some(r => r.some(c => c)))) tableFills.set(node.id, fills)
      } catch { /* 单章 doc 读取失败不影响其余章节导出 */ }
    }
  }
  const payload = {
    title,
    docTitle: single ? '' : docTitle,
    titleEn,
    chapters,
    formatted: formatted.formatted,
    tableFills,
    references: formatted.references,
    formattedComments: formatted.formattedComments || new Map(),
    noteStyle,
    images,
    report,
    exportMeta,
    layout,
    frontMatter,
    language,
  }
  const buildExportWarnings = () => {
    const list = [...(formatted.warnings || [])]
    if (report.unresolvedXrefs && report.unresolvedXrefs.length) {
      list.push(`有 ${report.unresolvedXrefs.length} 处交叉引用已失效，导出为【交叉引用已失效】`)
    }
    if (report.missingImages && report.missingImages.length) {
      list.push(`有 ${report.missingImages.length} 张图片原图缺失，已保留图题文字但未导出图片`)
    }
    if (format === 'docx' && Array.isArray(report.mathFailures) && report.mathFailures.length) {
      list.push(`有 ${report.mathFailures.length} 处公式未能转换为 Word 原生公式，已保留为 LaTeX 文本；请检查公式语法后重新导出`)
    }
    return [...new Set(list.filter(Boolean))]
  }
  // #8 导出后自动打开：把导出的那份文件另存到项目 exports/ 并调用系统默认应用打开
  const saveExportCopy = (fileName, data) => {
    try {
      const rel = `exports/${fileName}`
      store.writeProjectFile(id, rel, data)
      return store.projectPath(id, rel)
    } catch { return '' }
  }
  if (format === 'md') {
    const markdown = buildMarkdown(payload)
    const warnings = buildExportWarnings()
    let savedPath = ''
    if (b.openAfter === true) savedPath = saveExportCopy(`${baseName}.md`, markdown)
    return {
      kind: 'md',
      openPath: savedPath,
      data: {
        filename: `${baseName}.md`,
        markdown,
        issues,
        warnings,
        referenceCount: formatted.references.length,
        chapterCount: flat.length,
        wordCount: totalWords(chapters),
        styleKey,
        noteStyle,
        profileName: activeProfile ? activeProfile.name : '',
        exportId: exportMeta.exportId,
        exportedAt: exportMeta.exportedAt,
        ...(savedPath ? { savedPath } : {}),
      },
    }
  }
  const buf = buildDocx(payload)
  const warnings = buildExportWarnings()
  const fname = `${baseName}.docx`
  const savedDocx = b.openAfter === true ? saveExportCopy(fname, buf) : ''
  const headers = {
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
    'x-writing-desk-math-count': String(report.mathCount || 0),
    ...(Array.isArray(report.mathFailures) && report.mathFailures.length ? { 'x-writing-desk-math-failures': String(report.mathFailures.length) } : {}),
    ...(savedDocx ? { 'x-writing-desk-saved-path': encodeURIComponent(savedDocx) } : {}),
    'cache-control': 'no-store',
  }
  return { kind: 'docx', openPath: savedDocx, buf, headers }
}
