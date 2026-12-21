/**
 * 完整稿件导入（Word / Markdown）：把一份已经写好的稿子整本搬进写作台。
 *
 * 与「导入大纲」只取标题不同，这里保留：
 *   · 标题层级（# / ## / ###… 或 Word 的标题 1/2/3 样式）→ 章节树（超过三级的拍平到第三级）；
 *   · 正文（段落 / 引用 / 列表 / 表格 / 行内格式）→ 草稿 + 富文本文档（doc）；
 *   · 脚注 / 尾注 → 章节注释（comments，按章重新编号 1..n，正文标记同步改写为 [^n]）；
 *   · 行内 [[cite:key]] / [[xref:…]] 等结构化标记原样保留为结构化节点。
 * 图片不随稿导入（只保留图题文字），会在 warnings 里告知跳过数量。
 */
import { HttpError } from './http.js'
import { normalizeOutline, clampOutlineDepth, countWords } from './outline.js'
import { readDocxForImport, docxBlocksToBodyMarkdown } from './export-roundtrip.js'
import { normalizeRichDoc, markdownToRichDoc } from './shared/rich-text.js'
import { genId } from './store.js'

const MAX_IMPORT_BYTES = 30 * 1024 * 1024

function normNewlines(s) {
  return String(s || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
}

/** 解析 Markdown 末尾的脚注定义：`[^id]: 内容`（后续缩进行并入同一条）。返回 { defs, lines }，定义行替换为空行。 */
function extractFootnoteDefs(lines) {
  const defs = new Map()
  const out = lines.slice()
  let i = 0
  while (i < out.length) {
    const m = /^\[\^([^\]\s]+)\]:\s*(.*)$/.exec(out[i])
    if (!m) { i++; continue }
    const id = m[1]
    let text = m[2].trim()
    out[i] = ''
    let j = i + 1
    while (j < out.length) {
      const cont = out[j]
      if (!cont.trim()) break
      if (/^(?: {2,}|\t)(.+)$/.test(cont)) {
        text += ' ' + cont.trim()
        out[j] = ''
        j++
      } else break
    }
    if (!defs.has(id)) defs.set(id, text)
    i = j
  }
  return { defs, lines: out }
}

/** 把章节正文里的 [^id] 引用按出现顺序改成 [^1..n]，并生成注释记录；找不到定义的标记会去掉并记 warning。 */
function bindChapterNotes(body, defs, { makeId, now, warnings, chapterTitle }) {
  const markerById = new Map()
  const comments = []
  const text = String(body || '').replace(/\[\^([^\]\s]+)\]/g, (all, id) => {
    const noteBody = defs && defs.has(id) ? String(defs.get(id) || '').trim() : ''
    if (!noteBody) {
      if (warnings) warnings.push(`「${chapterTitle || '未命名章节'}」里有一处注释标记 [^${id}] 找不到注释内容，已去掉标记`)
      return ''
    }
    if (!markerById.has(id)) {
      const marker = markerById.size + 1
      markerById.set(id, marker)
      comments.push({
        id: makeId('cm'), marker, body: noteBody, quote: '', exportable: true, createdAt: now, updatedAt: now,
      })
    }
    return `[^${markerById.get(id)}]`
  })
  return { text: text.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim(), comments }
}

function sectionTitleOf(raw) {
  return String(raw || '').replace(/\s*\{#[^}]+\}\s*$/, '').replace(/\s+/g, ' ').trim()
}

/** 解析 Markdown 完整稿件 → { sections:[{level,title,bodyMarkdown,comments}], stats, warnings }。 */
export function parseMarkdownManuscript(markdown, opts = {}) {
  const raw = normNewlines(markdown)
  if (!raw.trim()) throw new HttpError(400, 'Markdown 文件为空')
  if (raw.includes('\u0000')) throw new HttpError(400, 'Markdown 文件包含二进制内容，无法作为文本导入')
  // 写作台整书导出时会在章节前/文件末尾插入 <!-- wd-chapter:… --> / <!-- wd-export:… --> 注释：先整行剔除，
  // 否则它们会被当成「首标题前的前言正文」。
  const WD_MARKER_RE = /^\s*<!--\s*wd-(?:chapter|export)[^>]*-->\s*$/
  const allLines = raw.split('\n').filter(l => !WD_MARKER_RE.test(l))
  const { defs, lines } = extractFootnoteDefs(allLines)
  const docTitles = new Set([opts.docTitle, opts.projectName].map(x => sectionTitleOf(x)).filter(Boolean))
  const sections = [{ level: 1, title: '前言', bodyLines: [], synthetic: true }]
  let prefaceUsed = false
  const stack = [] // 仅用于记录标题层级：这里先线性收集，树在后面 buildOutline 里建
  let fence = false
  let firstHeadingSkipped = false
  for (const line of lines) {
    if (/^\s*(```|~~~)/.test(line)) {
      fence = !fence
      sections[sections.length - 1].bodyLines.push(line)
      continue
    }
    if (!fence) {
      const m = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line)
      if (m) {
        const level = m[1].length
        const title = sectionTitleOf(m[2])
        // 整书导出的开头「# 文稿题名」没有正文：视为题名而不是章节
        if (!firstHeadingSkipped && level === 1 && sections.length === 1 && !sections[0].bodyLines.join('').trim()) {
          firstHeadingSkipped = true
          if (docTitles.has(title) || opts.dropFirstH1) continue
          // 题名不认识时仍按章节保留（下面正常建节）
          firstHeadingSkipped = false
        }
        if (!title) continue
        sections.push({ level, title, bodyLines: [] })
        continue
      }
    }
    if (sections.length === 1) {
      const cur = sections[0]
      cur.bodyLines.push(line)
      continue
    }
    sections[sections.length - 1].bodyLines.push(line)
  }
  if (!prefaceUsed && sections[0]) {
    // 第一个标题前有正文才保留「前言」；否则丢掉占位
    const pre = sections[0].bodyLines.join('\n').trim()
    if (!pre) sections.shift()
    else prefaceUsed = true
  }
  // 尾注小节（# 尾注 + 1. xxx）不是正文章节：解析成注释定义并去掉该节
  const tail = sections[sections.length - 1]
  let endnoteDefs = null
  if (tail && /^(尾注|注释|Notes|Endnotes)$/i.test(tail.title) && !tail.children && tail.bodyLines) {
    const defsMap = new Map()
    for (const l of tail.bodyLines) {
      const em = /^\s*(\d+)[.、]\s+(.+)$/.exec(l)
      if (em) defsMap.set(em[1], em[2].trim())
    }
    if (defsMap.size) { endnoteDefs = defsMap; sections.pop() }
  }
  const mergedDefs = new Map([...defs, ...(endnoteDefs || [])])
  const warnings = []
  const now = opts.now || new Date().toISOString()
  const makeId = opts.makeId || genId
  const outSections = []
  let noteCount = 0
  for (const sec of sections) {
    // 导出文件里的回导锚点 / 导出清单注释：不进正文
    const bodyLines = sec.bodyLines.filter(l => !/^\s*<!--\s*wd-(?:chapter|export)[^>]*-->\s*$/.test(l))
    const bound = bindChapterNotes(bodyLines.join('\n'), mergedDefs, { makeId, now, warnings, chapterTitle: sec.title })
    noteCount += bound.comments.length
    outSections.push({ level: sec.level, title: String(sec.title || '未命名章节').slice(0, 200), bodyMarkdown: bound.text, comments: bound.comments })
  }
  if (!outSections.length) {
    throw new HttpError(400, '没有找到可以导入的章节：Markdown 稿件需要用「# / ## / ###」标题分节，且至少有一段正文')
  }
  const stats = {
    chapters: outSections.length,
    words: outSections.reduce((sum, s) => sum + countWords(s.bodyMarkdown), 0),
    notes: noteCount,
    images: 0,
  }
  return { source: 'markdown', sections: outSections, stats, warnings }
}

/** 解析 DOCX 完整稿件：标题样式分章，其余块按原顺序转 Markdown；脚注 / 尾注变成章节注释。 */
export function parseDocxManuscript(buffer, opts = {}) {
  let parsed
  try { parsed = readDocxForImport(buffer) } catch (e) {
    throw new HttpError(400, `无法读取 DOCX 文件：${e && e.message ? e.message : String(e)}`)
  }
  const defs = new Map()
  for (const [id, text] of parsed.footnotes || []) defs.set(String(id), text)
  for (const [id, text] of parsed.endnotes || []) if (!defs.has(String(id))) defs.set(String(id), text)
  const docTitles = new Set([opts.docTitle, opts.projectName].map(x => sectionTitleOf(x)).filter(Boolean))
  const sections = [{ level: 1, title: '前言', blocks: [], synthetic: true }]
  let sawTitle = false
  let firstHeadingSkipped = false
  for (const b of parsed.blocks || []) {
    if (!b) continue
    if (b.type === 'title') { sawTitle = true; continue }
    if (b.type === 'heading') {
      const level = Math.max(1, Math.min(6, Number(b.level) || 1))
      const title = sectionTitleOf(b.plain || b.md || '')
      if (!title) continue
      if (!firstHeadingSkipped && level === 1 && sections.length === 1 && !sections[0].blocks.length && (sawTitle || docTitles.has(title))) {
        firstHeadingSkipped = true
        if (docTitles.has(title)) continue
      }
      sections.push({ level, title, blocks: [] })
      continue
    }
    sections[sections.length - 1].blocks.push(b)
  }
  if (sections[0] && !sections[0].blocks.length) sections.shift()
  const warnings = []
  const now = opts.now || new Date().toISOString()
  const makeId = opts.makeId || genId
  const outSections = []
  let noteCount = 0
  let imagesSkipped = 0
  for (const sec of sections) {
    let body = docxBlocksToBodyMarkdown(sec.blocks || [])
    const imgMatches = body.match(/@@WD_IMAGE@@/g)
    if (imgMatches) { imagesSkipped += imgMatches.length; body = body.replace(/@@WD_IMAGE@@/g, '').replace(/\n{3,}/g, '\n\n') }
    const bound = bindChapterNotes(body, defs, { makeId, now, warnings, chapterTitle: sec.title })
    noteCount += bound.comments.length
    outSections.push({ level: sec.level, title: String(sec.title || '未命名章节').slice(0, 200), bodyMarkdown: bound.text, comments: bound.comments })
  }
  if (!outSections.length) {
    throw new HttpError(400, 'DOCX 里没有找到可导入的章节：请确认正文段落已应用「标题 1 / 2 / 3」等标题样式')
  }
  if (imagesSkipped) warnings.push(`文档中的 ${imagesSkipped} 张图片未随稿件导入（可在对应章节用「插入图片」重新添加），图题文字已保留`)
  const stats = {
    chapters: outSections.length,
    words: outSections.reduce((sum, s) => sum + countWords(s.bodyMarkdown), 0),
    notes: noteCount,
    images: imagesSkipped,
  }
  return { source: 'docx', sections: outSections, stats, warnings }
}

/** 将解析结果按标题层级组装成章节树（带 doc 富文本文档与注释）。 */
export function buildOutlineFromSections(sections, { makeId = genId, now = new Date().toISOString(), maxDepth = 3 } = {}) {
  const root = []
  const stack = []
  for (const sec of sections || []) {
    if (!sec) continue
    const draft = String(sec.bodyMarkdown || '')
    let doc = null
    try { doc = normalizeRichDoc(markdownToRichDoc(draft)) } catch { doc = null }
    const node = {
      id: makeId('c'),
      title: String(sec.title || '未命名章节'),
      draft,
      doc,
      comments: Array.isArray(sec.comments) ? sec.comments : [],
      targetWords: 0,
      children: [],
    }
    const level = Math.max(1, Number(sec.level) || 1)
    while (stack.length && stack[stack.length - 1].level >= level) stack.pop()
    if (!stack.length) root.push(node)
    else stack[stack.length - 1].node.children.push(node)
    stack.push({ level, node })
  }
  const clamped = clampOutlineDepth(root, maxDepth)
  return { nodes: clamped.nodes, flattened: clamped.flattened }
}

/** 把解析出的稿件合并进现有大纲（追加 / 替换），返回规范化后的章节树与统计。 */
export function assembleManuscriptOutline({ existing = [], parsed, mode = 'append', makeId = genId, now = new Date().toISOString() }) {
  const { nodes, flattened } = buildOutlineFromSections(parsed && parsed.sections, { makeId, now })
  const base = mode === 'replace' ? [] : (Array.isArray(existing) ? existing : [])
  const chapters = normalizeOutline([...base, ...nodes])
  return { chapters, imported: nodes.length, flattened }
}

/** 从请求体解析上传（base64 文件或直接粘贴的 Markdown），返回 parsed。 */
export function parseManuscriptUpload(body, opts = {}) {
  const b = body && typeof body === 'object' ? body : {}
  let format = b.format === 'docx' || b.format === 'md' ? b.format : ''
  let filename = String(b.filename || '').replace(/[\\/\u0000-\u001f]/g, '_').slice(0, 180)
  if (typeof b.dataBase64 === 'string' && b.dataBase64.trim()) {
    if (!format) format = /\.docx$/i.test(filename) ? 'docx' : 'md'
    if (!/^[A-Za-z0-9+/=\s]+$/.test(b.dataBase64)) throw new HttpError(400, '导入文件内容不是有效的 base64 编码')
    let buf
    try { buf = Buffer.from(b.dataBase64, 'base64') } catch { throw new HttpError(400, '导入文件内容不是有效的 base64 编码') }
    if (!buf.length) throw new HttpError(400, '导入文件为空')
    if (buf.length > MAX_IMPORT_BYTES) throw new HttpError(413, '导入文件超过 30 MB 限制')
    if (!filename) filename = format === 'docx' ? '稿件.docx' : '稿件.md'
    const parsed = format === 'docx' ? parseDocxManuscript(buf, opts) : parseMarkdownManuscript(buf.toString('utf8'), opts)
    return { ...parsed, filename, format }
  }
  if (typeof b.markdown === 'string' && b.markdown.trim()) {
    const parsed = parseMarkdownManuscript(b.markdown, opts)
    return { ...parsed, filename: filename || '粘贴的 Markdown.md', format: 'md' }
  }
  throw new HttpError(400, '请选择要导入的 Word / Markdown 文件，或粘贴 Markdown 稿件全文')
}
