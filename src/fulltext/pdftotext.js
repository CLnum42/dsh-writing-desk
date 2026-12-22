/**
 * 文献全文派生层 · PDF 文字层提取（P0）。
 *
 * 与 src/files.js 的 extractPdfText 分开：那个给「上传资料」用，输出把 \f 分页符抹平；
 * 这里保留逐页结构（split('\f')），页码要作为阅读层与检索 locator 的锚点。
 * 走 poppler 的 pdftotext（不加 -layout，保持阅读顺序；-enc UTF-8 输出纯文本）。
 */
import fs from 'node:fs'
import { execFile } from 'node:child_process'
import { config } from '../config.js'

/** 文字层探测门槛：平均有效字符 / 页 ≥ 120，且替换符占比 < 2%。 */
export const TEXT_LAYER_MIN_CHARS_PER_PAGE = 120
export const TEXT_LAYER_MAX_GARBLED_RATIO = 0.02

export function fulltextDisabled() {
  // 读调用时的环境变量（测试 / 运行期开关都生效），配置默认值来自 config.js
  return process.env.WRITING_DESK_DISABLE_FULLTEXT === '1' || config.disableFulltext === true
}

export function findPdftotextBin() {
  const candidates = [
    process.env.PDFTOTEXT_PATH,
    config.pdftotextPath,
    '/opt/homebrew/bin/pdftotext',
    '/usr/local/bin/pdftotext',
    '/usr/bin/pdftotext',
  ].filter(Boolean)
  for (const c of candidates) {
    try {
      if (c !== 'pdftotext' && fs.existsSync(c)) return c
    } catch { /* ignore */ }
  }
  return 'pdftotext'
}

function normalizePageText(raw) {
  return String(raw || '')
    .replace(/\r\n?/g, '\n')
    .replace(/\u0000/g, '')
    .split('\n')
    .map(line => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** 跑 pdftotext 并按 \f 拆成逐页文本数组（1 基页序 = 数组下标 + 1）。 */
export function runPdftotextPages(filePath, { timeoutMs = 60000, maxBuffer = 128 * 1024 * 1024 } = {}) {
  return new Promise((resolve, reject) => {
    const bin = findPdftotextBin()
    execFile(bin, ['-enc', 'UTF-8', filePath, '-'], { timeout: timeoutMs, maxBuffer, encoding: 'utf8' }, (error, stdout, stderr) => {
      if (error) {
        const message = error.code === 'ENOENT'
          ? '找不到 pdftotext（poppler），无法提取 PDF 文字层'
          : `pdftotext 提取失败：${String(stderr || error.message || error).trim().split('\n')[0].slice(0, 200)}`
        const err = new Error(message)
        err.code = 'PDFTOTEXT_FAILED'
        reject(err)
        return
      }
      let parts = String(stdout || '').split('\f')
      // pdftotext 每页输出后带一个 \f：最后多出的空串是分隔符，不是一页
      if (parts.length > 1 && parts[parts.length - 1].trim() === '') parts = parts.slice(0, -1)
      if (!parts.length) parts = ['']
      resolve(parts.map(normalizePageText))
    })
  })
}

/** 由逐页文本计算文字层质量。 */
export function probePages(pages) {
  const list = Array.isArray(pages) ? pages : []
  const totalPages = list.length
  let totalChars = 0
  let badChars = 0
  for (const text of list) {
    const s = String(text || '')
    totalChars += (s.match(/[^\s\uFFFD]/g) || []).length
    badChars += (s.match(/\uFFFD/g) || []).length
  }
  const avgCharsPerPage = totalPages ? Math.round((totalChars / totalPages) * 10) / 10 : 0
  const garbledRatio = totalChars + badChars > 0 ? Math.round((badChars / (totalChars + badChars)) * 10000) / 10000 : 0
  const ok = totalPages > 0 && avgCharsPerPage >= TEXT_LAYER_MIN_CHARS_PER_PAGE && garbledRatio < TEXT_LAYER_MAX_GARBLED_RATIO
  return { pageCount: totalPages, totalChars, avgCharsPerPage, garbledRatio, ok }
}

/** 逐页文本 → 全文层分段（page 从 1 起）。 */
export function pagesToSegments(pages) {
  const list = Array.isArray(pages) ? pages : []
  return list.map((text, i) => ({ page: i + 1, heading: null, chars: String(text || '').length, text: String(text || '') }))
}

export function qualityOfPages(pages) {
  const emptyPages = []
  const list = Array.isArray(pages) ? pages : []
  list.forEach((text, i) => { if (!String(text || '').trim()) emptyPages.push(i + 1) })
  return { mode: 'text-layer', emptyPages, warnings: [] }
}