/**
 * 导出文件外部修改回导：服务端分析与应用。
 *
 * 流程：
 * 1. 解析上传的 .md / .docx，读取导出清单（项目 / 版本 / 章节锚点 / 图题表题清单 / 草稿指纹）；
 * 2. 用导出时的同一套引用格式与注释编号重建「导出版基线」；
 * 3. 导入正文规范化后与基线逐块对比：未修改块保留当前的结构化节点，修改块替换为导入内容；
 * 4. 预览返回章节级差异、告警与 stale（导出后本地又改过）标记；
 * 5. 应用前自动留 before-import 快照，应用后生成一次新的 commit（并默认触发 Git 同步）。
 */
import { createHash } from 'node:crypto'
import { HttpError } from './http.js'
import { normalizeOutline, flattenOutline, draftFingerprint, normalizeComments, totalWords, selectChapters } from './outline.js'
import { projectWritingLanguage } from './shared/writing-language.js'
import { formatDocument } from './citations.js'
import { createSnapshot } from './versions.js'
import { genId } from './store.js'
import { normalizeRichDoc, richDocToMarkdown, richDocWordCount } from './shared/rich-text.js'
import {
  extractMarkdownExport,
  readDocxForImport,
  stripMarkdownTail,
  splitMarkdownSections,
  splitDocxSections,
  chapterAssetSnapshot,
  buildCanonicalBaseline,
  canonicalizeImportedBody,
  mergeImportedRichDoc,
  toRichDoc,
} from './export-roundtrip.js'
import { restoreOriginalMath } from './math-markdown.js'
import { canonicalMathTex } from './assets/math-omml.bundle.mjs'

const MAX_IMPORT_BYTES = 30 * 1024 * 1024

function decodeUpload(body) {
  const filename = String(body && body.filename || '').replace(/[\\/\u0000-\u001f]/g, '_').slice(0, 180)
  const b64 = typeof body?.dataBase64 === 'string' ? body.dataBase64 : ''
  if (!b64) throw new HttpError(400, '缺少导入文件内容')
  if (!/^[A-Za-z0-9+/=\s]+$/.test(b64)) throw new HttpError(400, '导入文件内容不是有效的 base64 编码')
  let buf
  try { buf = Buffer.from(b64, 'base64') } catch { throw new HttpError(400, '导入文件内容不是有效的 base64 编码') }
  if (!buf.length) throw new HttpError(400, '导入文件为空')
  if (buf.length > MAX_IMPORT_BYTES) throw new HttpError(413, '导入文件超过 30 MB 限制')
  let format = body?.format === 'docx' || body?.format === 'md' ? body.format : ''
  if (!format) format = /\.docx$/i.test(filename) ? 'docx' : 'md'
  return { filename, buf, format }
}

function normMd(md) {
  return String(md || '').replace(/\r\n?/g, '\n').split('\n').map(l => l.replace(/[ \t]+$/, '')).join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

function safeMsg(e) {
  return e && e.message ? e.message : String(e)
}

function targetSnapshotOf(target, node) {
  if (target && Array.isArray(target.figures) && Array.isArray(target.tables)) {
    return { figures: target.figures, tables: target.tables }
  }
  return chapterAssetSnapshot(node)
}

function hashJson(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex')
}

async function analyzeInternal(shared, id, body) {
  const { store, zotero } = shared
  const project = shared.mustProject(id)
  const upload = decodeUpload(body || {})
  const warnings = []
  let meta = null
  let markdownParsed = null
  let docxParsed = null
  if (upload.format === 'docx') {
    try {
      docxParsed = readDocxForImport(upload.buf)
    } catch (e) {
      throw new HttpError(400, `无法读取 DOCX 文件：${safeMsg(e)}`)
    }
    meta = docxParsed.meta
  } else {
    const text = upload.buf.toString('utf8')
    if (text.includes('\u0000')) throw new HttpError(400, 'Markdown 文件包含二进制内容，无法作为文本导入')
    if (!text.trim()) throw new HttpError(400, 'Markdown 文件为空')
    markdownParsed = extractMarkdownExport(text)
    meta = markdownParsed.meta
  }
  if (meta && meta.projectId && meta.projectId !== id) {
    throw new HttpError(400, `该文件来自其他项目（${meta.projectName || meta.projectId}），不能导入到当前项目`)
  }
  if (meta && meta.format && meta.format !== upload.format) {
    warnings.push(`导出清单记录的格式（${meta.format}）与实际文件格式（${upload.format}）不一致，已按实际格式解析`)
  }

  const outline = store.getOutline(id)
  const initialRefs = store.getEffectiveRefs(id)
  const basis = {
    projectUpdatedAt: String(project.updatedAt || ''),
    outlineRevision: Number(project.outlineRevision) || 0,
    outlineHash: hashJson(outline),
    refsHash: hashJson(initialRefs),
  }
  const currentFlat = flattenOutline(outline)
  const currentById = new Map(currentFlat.map(x => [x.node.id, x.node]))
  const currentOrder = new Map(currentFlat.map((x, i) => [x.node.id, i]))
  const targets = []
  const skippedMetaIds = new Set()
  if (meta) {
    for (const ch of meta.chapters) {
      const node = currentById.get(ch.id)
      if (!node) {
        warnings.push(`导出清单中的章节「${ch.title || ch.id}」在当前项目中已不存在，已跳过`)
        skippedMetaIds.add(ch.id)
        continue
      }
      targets.push({
        ...ch,
        snapshot: targetSnapshotOf(ch, node),
        localChanged: !!ch.draftHash && ch.draftHash !== draftFingerprint(String(node.draft || '')),
        exists: true,
      })
    }
  } else {
    for (const { node, depth } of currentFlat) {
      targets.push({
        id: node.id,
        title: String(node.title || ''),
        depth,
        headingLevel: Math.min(6, depth + 1),
        docxHeadingLevel: Math.min(6, depth + 1),
        draftHash: '',
        snapshot: chapterAssetSnapshot(node),
        localChanged: false,
        exists: true,
      })
    }
  }
  if (!targets.length) {
    throw new HttpError(400, '导出清单中的章节均不在当前项目中，无法导入')
  }

  let sections
  let noteDefs
  if (upload.format === 'md') {
    const tail = stripMarkdownTail(markdownParsed.src.split('\n'))
    const parsed = splitMarkdownSections(tail.lines, { meta, targets })
    sections = parsed.sections
    noteDefs = tail.defs
    warnings.push(...parsed.warnings)
  } else {
    const parsed = splitDocxSections(docxParsed.blocks, { meta, targets })
    sections = parsed.sections
    noteDefs = new Map([...docxParsed.footnotes, ...docxParsed.endnotes])
    warnings.push(...parsed.warnings)
    // 导出清单里保存了原始 TeX；OMML 回读的是规范化后的 LaTeX。未改动的公式还原原始 TeX，避免误报与丢失写法。
    if (meta && Array.isArray(meta.chapters)) {
      const mathByChapter = new Map(meta.chapters.map(c => [c.id, c.math]))
      for (const [id, section] of sections) {
        const saved = mathByChapter.get(id)
        if (!Array.isArray(saved) || !saved.length) continue
        const matched = restoreOriginalMath(section.body, saved, (tex, display) => canonicalMathTex(tex, { display }))
        if (matched.restored) section.body = matched.text
      }
    }
  }
  if (!sections.size) {
    throw new HttpError(400, '导入文件中没有找到可以与当前项目匹配的章节内容')
  }

  // 用「导出时的章节范围 + 文献表」重建导出版基线，这样未修改段落的引用编号 / 注释编号能对齐
  const styleKey = meta && (meta.styleKey === 'apa' || meta.styleKey === 'gb7714')
    ? meta.styleKey
    : (project.citationStyle === 'apa' ? 'apa' : 'gb7714')
  const noteStyle = meta && meta.noteStyle === 'endnote' ? 'endnote' : 'footnote'
  let baseScopeChapters = outline
  let baseRefs = initialRefs
  if (meta) {
    if (meta.versionId) {
      const snap = store.getVersionSnapshot(id, meta.versionId)
      if (snap) {
        baseScopeChapters = normalizeOutline(snap.chapters)
        if (Array.isArray(snap.refs)) baseRefs = snap.refs
      }
    }
    if (meta.scope === 'selected') {
      const scoped = selectChapters(baseScopeChapters, meta.chapterIds)
      if (scoped && scoped.length) baseScopeChapters = scoped
    }
  }
  let formatted
  try {
    formatted = await formatDocument({ chapters: baseScopeChapters, refs: baseRefs, styleKey, zotero, language: projectWritingLanguage(project) })
  } catch (e) {
    throw new HttpError(500, `重建导出版基线失败：${safeMsg(e)}`)
  }
  const snapshots = new Map()
  const tableOffsets = new Map()
  let tablesBefore = 0
  for (const t of targets) {
    snapshots.set(t.id, t.snapshot)
    tableOffsets.set(t.id, tablesBefore)
    tablesBefore += Array.isArray(t.snapshot && t.snapshot.tables) ? t.snapshot.tables.length : 0
  }
  const base = buildCanonicalBaseline({ chapters: baseScopeChapters, formatted, noteStyle, snapshots })
  const { baseline, noteByGlobal } = base

  for (const t of targets) {
    if (!sections.has(t.id) && !skippedMetaIds.has(t.id)) {
      warnings.push(`章节「${t.title || t.id}」在导入文件中未找到，未作修改`)
    }
  }

  const items = []
  const actions = new Map()
  let structuredRiskWarned = false
  const targetById = new Map(targets.map(t => [t.id, t]))
  for (const [chapterId, section] of sections) {
    const target = targetById.get(chapterId)
    const node = currentById.get(chapterId)
    if (!target || !node) continue
    const existingComments = normalizeComments(node.comments)
    const currentDoc = node.doc && typeof node.doc === 'object'
      ? normalizeRichDoc(node.doc)
      : toRichDoc(node.draft || '')
    const baselineText = baseline.get(chapterId) || ''
    const baseDoc = toRichDoc(baselineText)
    const originalDoc = currentDoc

    let nextMarker = 1 + existingComments.reduce((max, c) => Math.max(max, Number(c.marker) || 0), 0)
    for (const n of noteByGlobal.values()) if (n.chapterId === chapterId) nextMarker = Math.max(nextMarker, n.marker + 1)
    const freshNoteIds = new Map()
    const translateNote = (gid) => {
      const n = noteByGlobal.get(Number(gid))
      if (n) return { marker: n.marker, isNew: false, sameChapter: n.chapterId === chapterId }
      if (!freshNoteIds.has(gid)) freshNoteIds.set(gid, nextMarker++)
      return { marker: freshNoteIds.get(gid), isNew: true, sameChapter: false }
    }
    const canon = canonicalizeImportedBody(section.body, {
      chapterId,
      snapshot: target.snapshot,
      chapterTitle: target.title || node.title,
      translateNote,
      warnings,
      noteDefs,
      tableSeqOffset: tableOffsets.get(chapterId) || 0,
    })

    const importedTitle = String(section.title || '').trim() || String(node.title || '')
    const titleChanged = importedTitle !== String(node.title || '')
    const importedDoc = toRichDoc(canon.text)
    const baselineMd = normMd(richDocToMarkdown(baseDoc))
    const importedMd = normMd(richDocToMarkdown(importedDoc))
    const bodyChanged = importedMd !== baselineMd
    let mergeInfo = { doc: originalDoc, changedBlocks: 0, preservedStructured: 0, restoredStructured: 0, unrestoredStructured: 0, structuredRefsAtRisk: false }
    if (bodyChanged) {
      mergeInfo = mergeImportedRichDoc({ originalDoc, baselineText, importedMarkdown: canon.text })
    }

    // 注释正文更新 / 新增（脚注、尾注在导出时是全书连续编号，这里映射回章内 marker）
    const comments = existingComments.map(c => ({ ...c }))
    const byMarker = new Map(comments.filter(c => c.marker > 0).map(c => [c.marker, c]))
    const nowIso = new Date().toISOString()
    let notesUpdated = 0
    let notesAdded = 0
    for (const [marker, rawBody] of canon.localNoteBodies) {
      const bodyText = String(rawBody || '').trim()
      const ex = byMarker.get(Number(marker))
      if (ex) {
        if (bodyText && bodyText !== String(ex.body || '').trim()) {
          ex.body = bodyText
          ex.doc = null
          ex.updatedAt = nowIso
          notesUpdated++
        }
      } else if (bodyText) {
        comments.push({
          id: genId('cm'),
          marker: Number(marker),
          body: bodyText,
          quote: '',
          createdAt: nowIso,
          updatedAt: nowIso,
        })
        notesAdded++
      }
    }
    const commentsChanged = notesUpdated > 0 || notesAdded > 0
    const nextComments = normalizeComments(comments)
    const status = (bodyChanged || titleChanged || commentsChanged) ? 'changed' : 'unchanged'
    const oldWords = richDocWordCount(originalDoc)
    const newWords = richDocWordCount(mergeInfo.doc)
    const staleSinceExport = !!target.localChanged
    if (bodyChanged && mergeInfo.structuredRefsAtRisk && !structuredRiskWarned) {
      structuredRiskWarned = true
      warnings.push('部分被修改段落里的文献引用 / 交叉引用未能按导出时的显示文字自动还原为结构化对象（显示文字被改写或拆分），这些位置会保留为普通文字，可在正文中重新插入引用；其余能对应上的引用与未修改段落均保留结构化对象')
    }
    const item = {
      id: chapterId,
      title: String(node.title || ''),
      importedTitle,
      status,
      localChanged: staleSinceExport,
      staleSinceExport,
      titleChanged,
      bodyChanged,
      notesChanged: commentsChanged,
      notesUpdated,
      notesAdded,
      blocksChanged: mergeInfo.changedBlocks,
      preservedStructured: mergeInfo.preservedStructured,
      restoredStructured: mergeInfo.restoredStructured || 0,
      structuredRefsAtRisk: !!mergeInfo.structuredRefsAtRisk,
      oldWords,
      newWords,
      deltaWords: newWords - oldWords,
      foundBy: section.foundBy || '',
      canApply: status === 'changed',
    }
    items.push(item)
    if (status === 'changed') {
      const mergedDoc = normalizeRichDoc(mergeInfo.doc)
      actions.set(chapterId, {
        id: chapterId,
        title: importedTitle,
        doc: mergedDoc,
        draft: richDocToMarkdown(mergedDoc),
        comments: nextComments,
      })
    }
  }
  items.sort((a, b) => (currentOrder.get(a.id) ?? 0) - (currentOrder.get(b.id) ?? 0))

  const uniqueWarnings = [...new Set(warnings.filter(Boolean))]
  const changedCount = items.filter(x => x.status === 'changed').length
  const unchangedCount = items.filter(x => x.status === 'unchanged').length
  const requiresStaleConfirm = items.some(x => x.status === 'changed' && x.staleSinceExport)
  const preview = {
    filename: upload.filename,
    format: upload.format,
    hasMeta: !!meta,
    meta: meta ? {
      exportId: meta.exportId,
      exportedAt: meta.exportedAt,
      projectName: meta.projectName,
      versionId: meta.versionId,
      scope: meta.scope,
      styleKey: meta.styleKey,
      noteStyle: meta.noteStyle,
      docTitle: meta.docTitle,
    } : null,
    styleKey,
    noteStyle,
    chapters: items,
    changedCount,
    unchangedCount,
    requiresStaleConfirm,
    canApply: changedCount > 0,
    warnings: uniqueWarnings,
  }
  return { preview, actions, meta, basis }
}

/** 预览：解析导入文件并返回章节级差异，不写任何数据。 */
export async function previewExportImport(id, body, shared) {
  const { preview } = await analyzeInternal(shared, id, body)
  return preview
}

/** 应用：把导入修改写回当前大纲并生成新版本；应用前自动留 before-import 快照。 */
export async function applyExportImport(id, body, shared) {
  const { store, git, mustWritableProject } = shared
  // 分析与格式化可能调用 Zotero 等外部服务，必须留在写锁外；写回前在锁内复核分析依据，
  // 避免等待期间备份恢复 / 其它编辑改变项目后仍用旧快照覆盖新数据。
  const { preview, actions, basis } = await analyzeInternal(shared, id, body)
  if (!preview.canApply) throw new HttpError(400, '导入文件中没有检测到可应用的修改（内容与当前项目一致）')
  if (preview.requiresStaleConfirm && body?.allowStale !== true) {
    throw new HttpError(409, '当前项目在导出后有新的修改；请确认要覆盖这些修改后再导入')
  }
  const filename = preview.filename || '导出文件'
  const label = String(body?.label || '').trim().slice(0, 80) || `导入外部修改：${filename}`
  const out = await store.withProject(id, () => {
    const project = mustWritableProject(id)
    const current = store.getOutline(id)
    const currentBasis = {
      projectUpdatedAt: String(project.updatedAt || ''),
      outlineRevision: Number(project.outlineRevision) || 0,
      outlineHash: hashJson(current),
      refsHash: hashJson(store.getEffectiveRefs(id)),
    }
    if (currentBasis.projectUpdatedAt !== basis.projectUpdatedAt
      || currentBasis.outlineRevision !== basis.outlineRevision
      || currentBasis.outlineHash !== basis.outlineHash
      || currentBasis.refsHash !== basis.refsHash) {
      const err = new HttpError(409, '当前项目在导入分析期间已发生变化，请重新预览后再应用')
      err.code = 'IMPORT_STALE'
      throw err
    }
    // 先留一份自动备份，再写回；失败时由 store 的写入原子性兜底
    createSnapshot(store, id, { reason: 'before-import' })
    const walk = (list) => (list || []).map(node => {
      const act = actions.get(node.id)
      const next = { ...node }
      if (act) {
        next.title = act.title
        next.doc = act.doc
        next.draft = act.draft
        next.comments = act.comments
      }
      if (Array.isArray(node.children)) next.children = walk(node.children)
      return next
    })
    const nextOutline = normalizeOutline(walk(current))
    store.saveOutline(id, nextOutline)
    project.outlineRevision = (project.outlineRevision || 0) + 1
    store.saveProject(project)
    const commit = createSnapshot(store, id, { label, reason: 'commit' })
    if (commit && commit.unchanged) {
      // 导入内容恰好与最近一次提交相同：不重复造提交，但已经写入的内容仍会刷新版本索引
    }
    return {
      chapters: nextOutline,
      versions: store.getVersionIndex(id),
      wordCount: totalWords(nextOutline),
      revision: project.outlineRevision,
      version: commit,
      applied: preview.chapters.filter(x => x.status === 'changed').map(x => ({
        id: x.id, title: x.title, importedTitle: x.importedTitle,
        deltaWords: x.deltaWords, blocksChanged: x.blocksChanged,
        titleChanged: x.titleChanged, notesChanged: x.notesChanged,
      })),
      warnings: preview.warnings,
      _label: label,
      _projectName: project.name || '',
    }
  })
  if (git) {
    try {
      out.git = await git.sync({ kind: 'version', message: out._label })
    } catch (error) {
      out.git = { ok: false, committed: false, pushed: false, error: error && error.message ? error.message : String(error) }
    }
  }
  delete out._label
  delete out._projectName
  return out
}

