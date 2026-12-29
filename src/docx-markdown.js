import { flattenOutline } from './outline.js'
import { createAcademicContext, transformAcademicMarkdown, markdownNotesSection } from './academic.js'
import { normalizeStyleProfile, layoutTokens } from './shared/style-profiles.js'
import { richSplitTableRow } from './shared/rich-text.js'

/* ───────────────────────── Markdown 构建 ───────────────────────── */

export function buildMarkdown({ title, docTitle, titleEn, chapters, formatted, references, noteStyle, images, formattedComments, report, exportMeta, frontMatter, language }) {
  const blocks = []
  const en = language === 'en'
  const ctx = createAcademicContext(chapters, { formatted, language })
  const ns = noteStyle === 'endnote' ? 'endnote' : 'footnote'
  // 整书导出把题名放在最前面，章节标题整体降一级（## 起）；节选 / 单章导出没有题名，章节从 # 起。
  if (docTitle) blocks.push(`# ${docTitle}`)
  // 英文题名：整书 / 多章节选导出时紧接中文题名之后单独成行；单章 / 节选时传空不输出
  if (titleEn) blocks.push(String(titleEn))
  if (frontMatter && typeof frontMatter === 'object') {
    if (frontMatter.abstract && !frontMatter.anonymize) blocks.push(`**${frontMatter.abstractLabel || (en ? 'Abstract' : '摘要')}**${en ? ': ' : '：'}${frontMatter.abstract}`)
    if (frontMatter.keywords) blocks.push(`**${frontMatter.keywordsLabel || (en ? 'Keywords' : '关键词')}**${en ? ': ' : '：'}${frontMatter.keywords}`)
  }
  const base = docTitle ? 2 : 1
  for (const { node, depth } of flattenOutline(chapters || [])) {
    const level = Math.min(6, depth + base)
    blocks.push(`${'#'.repeat(level)} ${node.title}`)
    // 回导锚点：HTML 注释在渲染后不可见；放在标题之后，保持「文档题名 / 章节标题」仍位于文本开头
    // 即使被外部编辑器删除，回导仍会按章节标题回退匹配
    if (exportMeta) blocks.push(`<!-- wd-chapter:${node.id} -->`)
    const raw = String(formatted.get(node.id) || node.draft || '')
    const body = transformAcademicMarkdown(raw, node, ctx, { noteStyle: ns, images, formattedComments, language }).text.trim()
    if (body) blocks.push(body)
  }
  const notesMd = markdownNotesSection(ctx, ns)
  if (notesMd) blocks.push(notesMd)
  if (references && references.length) {
    blocks.push(en ? '# References' : '# 参考文献')
    blocks.push(references.join('\n\n'))
  }
  if (exportMeta) blocks.push(`<!-- wd-export:v1:${Buffer.from(JSON.stringify(exportMeta), 'utf8').toString('base64')} -->`)
  if (report) Object.assign(report, {
    unresolvedXrefs: ctx.stats.unresolvedXrefs.slice(),
    missingImages: ctx.stats.missingFigures.slice(),
    figureCount: ctx.figures.length,
    tableCaptionCount: ctx.tableCaptions.length,
    tableNoteCount: (ctx.tableNotes || []).length,
    noteCount: ctx.notes.length,
  })
  return blocks.join('\n\n') + '\n'
}

/* ───────────────────────── 行内解析 ───────────────────────── */

/**
 * Parse inline markdown into styled runs.
 * @returns {{text:string, bold?:boolean, italic?:boolean, code?:boolean, strike?:boolean}[]}
 */
export function parseInline(text) {
  const runs = []
  const src = String(text || '')
  const re = /\*\*([^*]+)\*\*|__([^_]+)__|\*([^*\n]+)\*|_([^_\n]+)_|`([^`]+)`|~~([^~]+)~~|\[([^\]]+)\]\(([^)]+)\)/g
  let last = 0
  let m
  while ((m = re.exec(src))) {
    if (m.index > last) runs.push({ text: src.slice(last, m.index) })
    if (m[1] !== undefined || m[2] !== undefined) runs.push({ text: m[1] ?? m[2], bold: true })
    else if (m[3] !== undefined || m[4] !== undefined) runs.push({ text: m[3] ?? m[4], italic: true })
    else if (m[5] !== undefined) runs.push({ text: m[5], code: true })
    else if (m[6] !== undefined) runs.push({ text: m[6], strike: true })
    else if (m[7] !== undefined) runs.push({ text: m[7], href: m[8] || '' })
    last = m.index + m[0].length
  }
  if (last < src.length) runs.push({ text: src.slice(last) })
  return runs.length ? runs : [{ text: src }]
}

/** Parse block markdown into a simple block list for DOCX rendering. */
export function parseBlocks(markdown) {
  const lines = String(markdown || '').replace(/\r\n?/g, '\n').split('\n')
  const blocks = []
  let i = 0
  let para = []
  const flush = () => {
    if (para.length) {
      blocks.push({ type: 'p', text: para.join('\n') })
      para = []
    }
  }
  while (i < lines.length) {
    const line = lines[i]
    const heading = line.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/)
    if (heading) {
      flush()
      blocks.push({ type: 'h', level: heading[1].length, text: heading[2] })
      i++
      continue
    }
    const displayMath = /^\s*\$\$([^\n]+?)\$\$\s*$/.exec(line)
    if (displayMath && displayMath[1].trim()) {
      flush()
      blocks.push({ type: 'math', tex: displayMath[1].trim() })
      i++
      continue
    }
    if (/^\s*(```|~~~)/.test(line)) {
      flush()
      const fence = line.trim().slice(0, 3)
      const code = []
      i++
      while (i < lines.length && !lines[i].trim().startsWith(fence)) {
        code.push(lines[i])
        i++
      }
      i++ // closing fence
      blocks.push({ type: 'code', text: code.join('\n') })
      continue
    }
    if (/^\s*$/.test(line)) {
      flush()
      i++
      continue
    }
    if (/^\s*([-*_])\1{2,}\s*$/.test(line)) {
      flush()
      i++
      continue
    }
    const quote = line.match(/^\s*>\s?(.*)$/)
    if (quote) {
      flush()
      const buf = [quote[1]]
      i++
      while (i < lines.length) {
        const q2 = lines[i].match(/^\s*>\s?(.*)$/)
        if (!q2) break
        buf.push(q2[1])
        i++
      }
      blocks.push({ type: 'quote', text: buf.join('\n') })
      continue
    }
    // pipe 表格：当前行以 | 开头且下一行是 | --- | 分隔行时收集表格
    if (/^\s*\|.*\|\s*$/.test(line) && i + 1 < lines.length && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1]) && lines[i + 1].includes('-')) {
      flush()
      const splitRow = ln => richSplitTableRow(ln)
      const rows = [splitRow(line)]
      i += 2
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) { rows.push(splitRow(lines[i])); i++ }
      const width = Math.max(...rows.map(r => r.length))
      blocks.push({ type: 'table', rows: rows.map(r => Array.from({ length: width }, (_, k) => r[k] || '')) })
      continue
    }
    // 表注：紧跟在表格后的「注：…」段落单独成块，DOCX 里用小字号左对齐
    // 先把已缓存的段落落块再判断（否则「表格 → 普通段落 → 注：…」会把普通段落后的「注：」误当表注）
    flush()
    const prevBlk = blocks[blocks.length - 1]
    if (prevBlk && prevBlk.type === 'table' && /^\s*(?:注[：:]|Note:)\s*\S/i.test(line)) {
      blocks.push({ type: 'tablenote', text: line.trim() })
      i++
      continue
    }
    const bullet = line.match(/^\s*[-*+]\s+(.*)$/)
    if (bullet) {
      flush()
      blocks.push({ type: 'li', ordered: false, text: bullet[1] })
      i++
      continue
    }
    const ordered = line.match(/^\s*(\d+)[.)]\s+(.*)$/)
    if (ordered) {
      flush()
      blocks.push({ type: 'li', ordered: true, index: Number(ordered[1]), text: ordered[2] })
      i++
      continue
    }
    para.push(line.trim())
    i++
  }
  flush()
  return blocks
}

/* ───────────────────────── DOCX 生成 ───────────────────────── */

/** DOCX 排版模板：只影响 Word 文件的版式（页边距 / 行距 / 字体 / 首行缩进 / 对齐），不改 Markdown 导出。 */
export const DOCX_TEMPLATES = {
  standard: {
    id: 'standard', label: '标准文稿', desc: 'A4 · 页边距 2.54cm · 1.5 倍行距 · 正文宋体 12pt',
    latinFont: 'Calibri', headingFont: '黑体', headingBold: true, titleSize: 40, titleFont: '',
    sizes: { 1: 32, 2: 28, 3: 26, 4: 24, 5: 22, 6: 22 },
    spacing: { after: 120, line: 360 }, firstLine: false, bodyAlign: 'both',
    margins: { top: 1440, right: 1440, bottom: 1440, left: 1440 },
  },
  thesis: {
    id: 'thesis', label: '学位论文', desc: 'A4 · 上下 2.54cm、左 3cm、右 2.5cm · 1.5 倍行距 · 正文小四宋体 + 首行缩进 2 字符 · 黑体标题',
    latinFont: 'Times New Roman', headingFont: '黑体', headingBold: false, titleSize: 44, titleFont: '黑体',
    sizes: { 1: 32, 2: 30, 3: 28, 4: 24, 5: 24, 6: 24 },
    spacing: { after: 0, line: 360 }, firstLine: true, bodyAlign: 'both',
    margins: { top: 1440, right: 1418, bottom: 1440, left: 1701 },
  },
  manuscript: {
    id: 'manuscript', label: '投稿稿件', desc: 'A4 · 页边距 2.54cm · 2 倍行距 · 左对齐 · 正文宋体 / Times New Roman 12pt · 便于审稿批注',
    latinFont: 'Times New Roman', headingFont: '黑体', headingBold: true, titleSize: 36, titleFont: '黑体',
    sizes: { 1: 32, 2: 28, 3: 26, 4: 24, 5: 24, 6: 24 },
    spacing: { after: 240, line: 480 }, firstLine: false, bodyAlign: 'left',
    margins: { top: 1440, right: 1440, bottom: 1440, left: 1440 },
  },
}

/** 规范化导出排版选项；缺省 = 旧行为（标准文稿、无目录、无页码），保证历史调用与测试不变。 */
export function normalizeDocxLayout(layout) {
  const l = layout && typeof layout === 'object' ? layout : {}
  // Style Profile（#12）：提供 profile 时字体 / 字号 / 行距 / 页边距 / 行号 / 目录 / 三线表全部由共享 tokens 驱动
  if (l.styleProfile && typeof l.styleProfile === 'object' && !Array.isArray(l.styleProfile)) {
    const profile = normalizeStyleProfile(l.styleProfile)
    const tokens = layoutTokens(profile)
    return {
      template: 'profile', profile, tokens,
      toc: l.toc === undefined ? tokens.toc === true : l.toc === true,
      pageNumbers: l.pageNumbers === undefined ? true : l.pageNumbers === true,
    }
  }
  // 已规范化的 Profile 排版（buildDocx 内部会再次 normalize）：原样返回，避免 tokens 被二次归一化丢掉
  if (l.template === 'profile' && l.tokens && l.profile) {
    return { template: 'profile', profile: l.profile, tokens: l.tokens, toc: l.toc === true, pageNumbers: l.pageNumbers === true }
  }
  const template = DOCX_TEMPLATES[l.template] ? l.template : 'standard'
  return { template, toc: l.toc === true, pageNumbers: l.pageNumbers === true }
}

