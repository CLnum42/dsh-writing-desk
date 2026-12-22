/**
 * 文献全文派生层 · EPUB 提取（P0）。
 *
 * EPUB 是 XHTML 压缩包，不需要 OCR：用 pandoc 直接转成 GFM Markdown（保留标题、列表、表格），
 * 再按 Markdown 标题拆分段。EPUB 没有固定页码，locator 与回链用「§章节」/ 条目级链接。
 */
import fs from 'node:fs'
import { execFile } from 'node:child_process'
import { config } from '../config.js'

export function findPandocBin() {
  const candidates = [
    process.env.WRITING_DESK_PANDOC_PATH,
    process.env.PANDOC_PATH,
    config.pandocPath,
    '/usr/local/bin/pandoc',
    '/opt/homebrew/bin/pandoc',
    '/usr/bin/pandoc',
  ].filter(Boolean)
  for (const c of candidates) {
    try {
      if (c !== 'pandoc' && fs.existsSync(c)) return c
    } catch { /* ignore */ }
  }
  return 'pandoc'
}

const FORMAT_LABELS = { epub: 'EPUB', docx: 'Word 文档', html: 'HTML 网页' }

/**
 * 任意 pandoc 可读格式（epub / docx / html）→ GFM Markdown 文本（stdout）。
 * P3：把原来的 EPUB 专用封装泛化，资料页签的 DOCX / HTML 也走同一条转换链。
 */
export function extractPandocMarkdown(filePath, format = 'epub', { timeoutMs = 120000, maxBuffer = 128 * 1024 * 1024 } = {}) {
  const fmt = String(format || 'epub').toLowerCase()
  const label = FORMAT_LABELS[fmt] || fmt.toUpperCase()
  return new Promise((resolve, reject) => {
    const bin = findPandocBin()
    execFile(bin, ['-f', fmt, '-t', 'gfm', '--wrap=none', filePath], { timeout: timeoutMs, maxBuffer, encoding: 'utf8' }, (error, stdout, stderr) => {
      if (error) {
        const message = error.code === 'ENOENT'
          ? `找不到 pandoc，无法提取 ${label} 文字`
          : `pandoc 提取 ${label} 失败：${String(stderr || error.message || error).trim().split('\n')[0].slice(0, 200)}`
        const err = new Error(message)
        err.code = 'PANDOC_FAILED'
        reject(err)
        return
      }
      const md = String(stdout || '')
        .replace(/\r\n?/g, '\n')
        .replace(/\u0000/g, '')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
      if (!md) {
        const err = new Error(`${label} 中没有提取到文字`)
        err.code = 'EPUB_EMPTY'
        reject(err)
        return
      }
      resolve(md)
    })
  })
}

/** EPUB → GFM Markdown 文本（stdout）。 */
export function extractEpubMarkdown(filePath, opts = {}) {
  return extractPandocMarkdown(filePath, 'epub', opts)
}

const HEADING_RE = /^(#{1,3})\s+(.+?)\s*#*\s*$/

/**
 * 按 Markdown 标题拆分段：每段从它自己的标题行开始（文本与原文逐字一致，拼回去即原文）。
 * 没有标题时整篇作为一段（heading 为空字符串）。
 */
export function splitMarkdownSections(md) {
  const text = String(md || '').replace(/\r\n?/g, '\n').trim()
  if (!text) return []
  const lines = text.split('\n')
  const out = []
  let cur = { heading: '', lines: [] }
  const flush = () => {
    const body = cur.lines.join('\n').trim()
    if (body) out.push({ page: null, heading: cur.heading || null, chars: body.length, text: body })
  }
  for (const line of lines) {
    const m = HEADING_RE.exec(line)
    if (m) {
      flush()
      cur = { heading: m[2].replace(/[*_`]/g, '').trim().slice(0, 120), lines: [line] }
    } else {
      cur.lines.push(line)
    }
  }
  flush()
  return out
}