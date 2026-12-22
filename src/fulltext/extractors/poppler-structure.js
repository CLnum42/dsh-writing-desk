/**
 * 文献全文派生层 · PDF 文字层「结构化 Markdown」提取（P1 / 2.0）。
 *
 * 走 poppler 的 `pdftohtml -xml -i -stdout -nodrm`：每页拿到带坐标与字号的行（<text top left width height font>），
 * 在本机重建阅读结构，不联网、不依赖 Python / 模型：
 *   - 去掉跨页重复的页眉 / 页脚与孤立页码
 *   - 识别双栏版面（按 x 投影分栏，先左栏后右栏）
 *   - 按字号 / 编号模式识别标题 → Markdown 标题 + 目录（toc）
 *   - 合并折行成段（CJK 直接拼接、英文断词去连字符、列表项保留）
 *   - 每页写一行页锚 `<!-- wd:page:N -->`（与阅读层 / 检索 locator 约定一致）
 * 结果是一份「90% 可信」的轻量 Markdown 底稿；原件版式、图表仍以 Zotero 里的 PDF 为准。
 *
 * 工具缺失或输出无法解析时返回 null，由调用方回退到 pdftotext 纯文本（extractor 记为 pdftotext）。
 */
import fs from 'node:fs'
import { execFile } from 'node:child_process'
import { config } from '../../config.js'

export const STRUCTURE_MODE = 'text-layer-structure'

export function findPdftohtmlBin() {
  const candidates = [
    process.env.PDFTOHTML_PATH,
    config.pdftohtmlPath,
    '/opt/homebrew/bin/pdftohtml',
    '/usr/local/bin/pdftohtml',
    '/usr/bin/pdftohtml',
  ].filter(Boolean)
  for (const c of candidates) {
    try {
      if (c !== 'pdftohtml' && fs.existsSync(c)) return c
    } catch { /* ignore */ }
  }
  return 'pdftohtml'
}

/** 跑 pdftohtml 输出 XML（stdout）。 */
export function runPdftohtmlXml(filePath, { timeoutMs = 90000, maxBuffer = 192 * 1024 * 1024 } = {}) {
  return new Promise((resolve, reject) => {
    const bin = findPdftohtmlBin()
    const args = ['-xml', '-i', '-stdout', '-nodrm', '-q', filePath]
    execFile(bin, args, { timeout: timeoutMs, maxBuffer, encoding: 'utf8' }, (error, stdout, stderr) => {
      if (error) {
        const message = error.code === 'ENOENT'
          ? '找不到 pdftohtml（poppler）'
          : `pdftohtml 失败：${String(stderr || error.message || error).trim().split('\n')[0].slice(0, 200)}`
        const err = new Error(message)
        err.code = 'PDFTOHTML_FAILED'
        reject(err)
        return
      }
      resolve(String(stdout || ''))
    })
  })
}

function decodeXml(s) {
  return String(s || '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, '&')
}

function attrsOf(tagText) {
  const out = {}
  const re = /([a-zA-Z_]+)\s*=\s*"([^"]*)"/g
  let m
  while ((m = re.exec(tagText))) out[m[1]] = m[2]
  return out
}

/**
 * 解析 pdftohtml 的 XML：返回 { pageCount, pages:[{ number, width, height, lines:[{ text, left, top, width, height, fontSize }] }] }。
 * 容错：没有 fontspec / 坐标缺失的行按 10pt 正文字号、整宽处理。
 */
export function parsePdf2Xml(xml) {
  const src = String(xml || '')
  if (!src.trim() || !/<page\b/i.test(src)) return { pageCount: 0, pages: [] }
  const fontSizes = new Map()
  const fsRe = /<fontspec\b([^>]*?)\/?>/gi
  let fm
  while ((fm = fsRe.exec(src))) {
    const a = attrsOf(fm[1])
    const id = String(a.id || '')
    const size = Number(a.size)
    if (id && Number.isFinite(size) && size > 0) fontSizes.set(id, size)
  }
  const pages = []
  const pageRe = /<page\b([^>]*?)>([\s\S]*?)<\/page>/gi
  let pm
  let idx = 0
  while ((pm = pageRe.exec(src))) {
    idx += 1
    const pa = attrsOf(pm[1])
    const body = pm[2]
    const width = Number(pa.width) || 0
    const height = Number(pa.height) || 0
    const number = Number(pa.number) || idx
    const lines = []
    const textRe = /<text\b([^>]*?)>([\s\S]*?)<\/text>/gi
    let tm
    while ((tm = textRe.exec(body))) {
      const a = attrsOf(tm[1])
      const raw = decodeXml(tm[2].replace(/<[^>]+>/g, '')).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim()
      if (!raw) continue
      const fontSize = fontSizes.get(String(a.font || '')) || Math.max(1, Number(a.height) || 10)
      lines.push({
        text: raw,
        left: Number(a.left) || 0,
        top: Number(a.top) || 0,
        width: Number(a.width) || 0,
        height: Number(a.height) || 0,
        fontSize: Math.round(fontSize * 10) / 10,
      })
    }
    pages.push({ number, width, height, lines })
  }
  return { pageCount: pages.length, pages }
}

function normRepeatedKey(text) {
  return String(text || '')
    .replace(/[\d０-９]+/g, '#')
    .replace(/[ivxlcdm]+(?=$|\s)/gi, '#')
    .replace(/第\s*#\s*页/g, '第#页')
    .replace(/[\s\-–—_.·•|/\\()（）[\]【】]+/g, '')
    .trim()
}

function isBarePageNumber(text, pageNumber) {
  const t = String(text || '').trim()
  if (!t || t.length > 16) return false
  const digits = t.replace(/[\s\-–—.·•()（）[\]【】]/g, '')
  if (/^\d{1,4}$/.test(digits)) return true
  if (/^[ivxlcdm]{1,7}$/i.test(digits)) return true
  if (new RegExp(`^(?:第\\s*)?${pageNumber}\\s*(?:页)?$`).test(t)) return true
  if (/^(?:page\s*)?\d{1,4}(?:\s*(?:\/|of)\s*\d{1,4})?$/i.test(t)) return true
  return false
}

function median(nums) {
  const arr = nums.filter(n => Number.isFinite(n)).sort((a, b) => a - b)
  if (!arr.length) return 0
  return arr[Math.floor(arr.length / 2)]
}

function isCjk(ch) {
  return /[\u2e80-\u9fff\uf900-\ufaff\u3000-\u303f\uff00-\uffef]/.test(ch || '')
}

function isCjkPunct(ch) {
  return /[，。、；：！？）」』】》”’…—]/.test(ch || '')
}

function joinPieces(prev, cur) {
  const a = String(prev || '')
  const b = String(cur || '')
  if (!a) return b
  if (!b) return a
  // 英文断词：end- + ing → ending
  if (/[A-Za-z]-$/.test(a) && /^[a-z]/.test(b)) return a.slice(0, -1) + b
  const lastA = a[a.length - 1]
  const firstB = b[0]
  if (isCjk(lastA) || isCjk(firstB) || isCjkPunct(lastA)) return a + b
  return a + ' ' + b
}

function cleanLineText(text) {
  return String(text || '').replace(/\s+/g, ' ').trim()
}

const LIST_RE = /^(?:[•·●○▪◦‣*\-–—]|\d{1,2}[.)、]|[（(]\d{1,2}[)）]|[a-zA-Z][.)])\s*\S/
const HEADING_NUM_RE = /^(?:第[一二三四五六七八九十百零〇\d]+[章节篇部讲]|[一二三四五六七八九十]+[、.．]|\d+(?:\.\d+){0,3}[.、\s]\s*\S)/
const SENT_END_RE = /[。．.!?！？；;：:]$/

/**
 * 结构化重建：纯函数（输入 parsePdf2Xml 的结果，输出 Markdown + 目录 + 质量报告）。
 * 说明：这是启发式重建，不保证版式逐像素一致；宁可少判标题，也不把正文误升成标题。
 */
export function structurePdfPages(parsed) {
  const pages = (parsed && Array.isArray(parsed.pages)) ? parsed.pages : []
  const pageCount = pages.length
  const warnings = []
  if (!pageCount) return { markdown: '', pages: [], toc: [], quality: { mode: STRUCTURE_MODE, pageCount: 0, emptyPages: [], warnings: ['没有解析到页面'] } }

  // 1) 正文基准字号（按字符数加权的中位字号）
  const weighted = []
  for (const p of pages) for (const l of p.lines) {
    const n = Math.min(200, l.text.length)
    for (let i = 0; i < Math.max(1, Math.round(n / 20)); i++) weighted.push(l.fontSize)
  }
  const bodyFont = median(weighted) || 10

  // 2) 跨页重复的页眉 / 页脚 & 孤立页码
  const zoneCount = new Map()
  const updateZone = (key, pageIdx) => {
    if (!key) return
    let e = zoneCount.get(key)
    if (!e) { e = { pages: new Set(), zones: new Set() }; zoneCount.set(key, e) }
    e.pages.add(pageIdx)
  }
  for (let pi = 0; pi < pageCount; pi++) {
    const p = pages[pi]
    const h = p.height || 0
    if (!h) continue
    for (const l of p.lines) {
      const zone = l.top < h * 0.085 ? 'top' : l.top > h * 0.915 ? 'bottom' : ''
      if (!zone) continue
      updateZone(normRepeatedKey(l.text), pi)
    }
  }
  const repeatThreshold = pageCount >= 5 ? Math.max(3, Math.ceil(pageCount * 0.4)) : pageCount >= 3 ? 3 : 99
  const isRepeatedKey = key => {
    const e = key && zoneCount.get(key)
    return Boolean(e && e.pages.size >= repeatThreshold)
  }
  let removedRepeated = 0
  const cleanedPages = pages.map((p, pi) => {
    const h = p.height || 0
    const keep = []
    for (const l of p.lines) {
      const inZone = h > 0 && (l.top < h * 0.085 || l.top > h * 0.915)
      if (inZone) {
        if (isBarePageNumber(l.text, p.number)) { removedRepeated += 1; continue }
        if (isRepeatedKey(normRepeatedKey(l.text)) && l.text.length <= 120 && !/[。.!?！？]$/.test(l.text)) { removedRepeated += 1; continue }
      }
      keep.push(l)
    }
    return { ...p, lines: keep }
  })
  if (removedRepeated > 0) warnings.push(`已去除跨页重复的页眉页脚 / 页码 ${removedRepeated} 行`)

  // 3) 双栏判定 + 分行读取顺序
  const twoColumnPages = []
  const orderedLinesOf = (p) => {
    const lines = p.lines.slice().sort((a, b) => a.top - b.top || a.left - b.left)
    const W = p.width || 0
    if (!W || lines.length < 8) return lines
    let leftN = 0; let rightN = 0; let fullN = 0
    for (const l of lines) {
      const right = l.left + l.width
      if (l.width >= W * 0.72) fullN += 1
      else if (right <= W * 0.56) leftN += 1
      else if (l.left >= W * 0.44) rightN += 1
      else fullN += 1
    }
    const isTwo = leftN >= 3 && rightN >= 3 && (leftN + rightN) >= lines.length * 0.62
    if (!isTwo) return lines
    const left = []; const right = []; const full = []
    for (const l of lines) {
      const rightEdge = l.left + l.width
      if (l.width >= W * 0.72) full.push(l)
      else if (rightEdge <= W * 0.56) left.push(l)
      else if (l.left >= W * 0.44) right.push(l)
      else full.push(l)
    }
    const startTop = Math.min(...left.map(l => l.top), ...right.map(l => l.top))
    const preamble = full.filter(l => l.top < startTop)
    const rest = full.filter(l => l.top >= startTop)
    if (left.length >= 3 && right.length >= 3) twoColumnPages.push(p.number)
    return preamble.concat(left, right, rest)
  }

  // 4) 逐页重建段落 / 标题 / 列表
  const toc = []
  const lowTextPages = []
  const emptyPages = []
  const outPages = []
  const headingRe = /^(#{1,6})\s+(.+?)\s*#*\s*$/

  for (let pi = 0; pi < cleanedPages.length; pi++) {
    const p = cleanedPages[pi]
    const ordered = orderedLinesOf(p)
    const blocks = []
    let para = null
    let paraLeft = null
    const flushPara = () => { if (para && para.trim()) blocks.push({ type: 'p', text: para.trim() }); para = null; paraLeft = null }

    for (let i = 0; i < ordered.length; i++) {
      const l = ordered[i]
      const text = cleanLineText(l.text)
      if (!text) continue
      const prev = ordered[i - 1] || null
      const gap = prev ? l.top - (prev.top + Math.max(prev.height, prev.fontSize || 0)) : 0
      const size = l.fontSize || bodyFont
      const big = size >= bodyFont * 1.18
      const standalone = text.length <= 90 && !/[，,；;]$/.test(text)
      const numbered = HEADING_NUM_RE.test(text) && text.length <= 70 && !SENT_END_RE.test(text) && !LIST_RE.test(text)
      const prevGapBig = !prev || gap > Math.max(2, size * 0.45)
      const isHeading = standalone && (big || (numbered && prevGapBig && (size >= bodyFont * 0.98)))
      if (isHeading) {
        flushPara()
        const lv = size >= bodyFont * 1.65 ? 1 : size >= bodyFont * 1.32 ? 2 : numbered ? (/\d+\.\d/.test(text) ? 3 : 2) : 3
        const title = text.replace(/^[\d]+(?:\.\d+)*[.、\s]+/, m => '').replace(/^[一二三四五六七八九十]+[、.．]\s*/, '').trim() || text
        blocks.push({ type: 'heading', level: lv, text: title })
        const lastToc = toc[toc.length - 1]
        if (!lastToc || lastToc.title !== title || lastToc.page !== p.number) toc.push({ title, level: lv, page: p.number })
        continue
      }
      if (LIST_RE.test(text)) {
        flushPara()
        const item = text.replace(/^[•·●○▪◦‣*\-–—]\s*/, '').trim()
        blocks.push({ type: 'li', text: item })
        continue
      }
      // 段落合并
      const colLeft = paraLeft == null ? l.left : paraLeft
      const indent = l.left - colLeft
      const prevEnded = para != null && /[。．.!?！？]$/.test(para)
      const newPara = para == null
        || Boolean(prev && prev.fontSize && prev.fontSize >= bodyFont * 1.18)
        || gap > Math.max(3, Math.max(l.height || size, prev ? prev.height || prev.fontSize : size) * 0.9)
        || Math.abs(l.left - (prev ? prev.left : l.left)) > 8
        || (indent > size * 0.9 && para.length > 0)
        || (prevEnded && prev && prev.width > 0 && (prev.width + prev.left + 6 < (p.width || Infinity)) && Math.abs(l.left - (prev.left || 0)) > 4)
      if (newPara) {
        flushPara()
        para = text
        paraLeft = l.left
      } else {
        para = joinPieces(para, text)
      }
    }
    flushPara()

    // 输出 Markdown（页内）
    const out = []
    for (const b of blocks) {
      if (b.type === 'heading') out.push(`${'#'.repeat(Math.max(1, Math.min(6, b.level)))} ${b.text}`)
      else if (b.type === 'li') out.push(`- ${b.text}`)
      else out.push(b.text)
    }
    let pageMd = out.join('\n\n').trim()
    // 连续列表项紧凑化
    pageMd = pageMd.replace(/(^- .*(?:\n\n- .*)+)/gm, s => s.replace(/\n\n- /g, '\n- '))
    const chars = pageMd.replace(/\s+/g, '').length
    if (!chars) emptyPages.push(p.number)
    else if (chars < 60 && pageCount > 1) lowTextPages.push(p.number)
    const lastHeading = (() => {
      for (let k = blocks.length - 1; k >= 0; k--) if (blocks[k].type === 'heading') return blocks[k].text
      return null
    })()
    outPages.push({ page: p.number, heading: lastHeading, chars: pageMd.length, text: pageMd })
  }

  const markdown = outPages.map(s => `<!-- wd:page:${Number(s.page)} -->\n${s.text}`).join('\n\n').trimEnd() + '\n'
  if (twoColumnPages.length) warnings.push(`检测到双栏页：第 ${twoColumnPages.join('、')} 页（按先左栏后右栏重排）`)
  if (emptyPages.length) warnings.push(`第 ${emptyPages.join('、')} 页没有抽取到文字（可能是图片 / 图表页）`)
  if (lowTextPages.length) warnings.push(`第 ${lowTextPages.join('、')} 页文字很少（可能是图表或扫描插图页）`)
  const quality = {
    mode: STRUCTURE_MODE,
    pageCount,
    bodyFontSize: Math.round(bodyFont * 10) / 10,
    headingCount: toc.length,
    twoColumnPages,
    removedRepeatedLines: removedRepeated,
    emptyPages,
    lowTextPages,
    warnings,
  }
  return { markdown, pages: outPages, toc, quality }
}

/**
 * 对一个 PDF 做结构化提取。失败（没装 pdftohtml / 不是合法 PDF / 输出无法解析 / 无文字）返回 null，交给调用方回退。
 */
export async function extractPdfStructure(filePath, { timeoutMs = 90000 } = {}) {
  let xml = ''
  try { xml = await runPdftohtmlXml(filePath, { timeoutMs }) } catch { return null }
  let parsed
  try { parsed = parsePdf2Xml(xml) } catch { return null }
  if (!parsed.pageCount) return null
  const totalText = parsed.pages.reduce((n, p) => n + p.lines.reduce((m, l) => m + l.text.length, 0), 0)
  if (totalText < 20) return null
  try {
    const built = structurePdfPages(parsed)
    if (!built.pages.length || !built.markdown.trim()) return null
    return built
  } catch { return null }
}