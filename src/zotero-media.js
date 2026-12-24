/**
 * Zotero 笔记的「截图 / 回链」解析（P8）。
 *
 * 导入 Zotero 笔记时，正文里的内嵌截图（图片批注）会被换成文本占位符 `[图片批注 · p.3]`，
 * Zotero 自己的 "Referred in …" 回链只剩文字。这里在需要时回读一次 Zotero 里的原始笔记 HTML：
 *   - images   ：每张内嵌截图的批注 key / 附件 key / 页码 / 颜色，并到本机 Zotero 数据目录里找原图文件；
 *   - referred ：Referred in 回链的 zotero://note/u/<key>/ 地址与标题（可在 Zotero 中直接打开）。
 * 结果只做内存缓存；Zotero MCP / 数据目录不可用时静默返回空结果，不影响阅读与编辑。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { config } from './config.js'
import { decodeEntities } from './util.js'

const IMAGE_EXT_MIME = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
}

const SAFE_KEY = /^[A-Za-z0-9]+$/

export function zoteroDataDir() {
  return config.zoteroDataDir || path.join(os.homedir(), 'Zotero')
}

/** 解析 data-annotation 属性（URL 编码的 JSON）：批注 key、页码、颜色、所在 PDF 附件 key。 */
function parseDataAnnotation(raw) {
  if (!raw) return {}
  try {
    const j = JSON.parse(decodeURIComponent(raw))
    const page = j.pageLabel != null && j.pageLabel !== ''
      ? String(j.pageLabel)
      : (j.position && typeof j.position.pageIndex === 'number' ? String(j.position.pageIndex + 1) : '')
    const ci = j.citationItem || {}
    return {
      annotationKey: String(j.annotationKey || ''),
      page,
      color: String(j.color || ''),
      pdfKey: keyFromZoteroUri(j.attachmentURI),
      itemKey: keyFromZoteroUri(Array.isArray(ci.uris) ? ci.uris[0] : ''),
      locator: String(ci.locator || ''),
    }
  } catch {
    return {}
  }
}

/** 从 Zotero 的 item / 附件 URI（http://zotero.org/users/…/items/<KEY>）里取末尾 key。 */
function keyFromZoteroUri(uri) {
  const m = /\/items\/([A-Za-z0-9]+)\/?$/.exec(String(uri || ''))
  return m ? m[1] : ''
}

/** 解析 data-citation 属性（URL 编码的 JSON）：被引文献 key 与定位符（如页码 "5"）。 */
function parseCitationAttr(raw) {
  if (!raw) return {}
  try {
    const j = JSON.parse(decodeURIComponent(raw))
    const first = (Array.isArray(j.citationItems) && j.citationItems[0]) || {}
    return {
      itemKey: keyFromZoteroUri(Array.isArray(first.uris) ? first.uris[0] : ''),
      locator: String(first.locator != null ? first.locator : (first.locator == null && first.label != null ? first.label : '')),
    }
  } catch {
    return {}
  }
}

/**
 * 与 Zotero 自己的「在阅读器中定位」链接一致：
 *   zotero://open-pdf/library/items/<PDF 附件 key>?page=<页>&annotation=<批注 key>
 * 带 annotation 时 Zotero 会跳到该批注（截图 / 高亮）所在位置并选中它。
 */
export function zoteroAnnotationUrl(pdfKey, page, annotationKey) {
  const att = String(pdfKey || '')
  if (!SAFE_KEY.test(att)) return ''
  const q = []
  if (/^\d+$/.test(String(page || ''))) q.push(`page=${encodeURIComponent(String(page))}`)
  if (annotationKey && SAFE_KEY.test(String(annotationKey))) q.push(`annotation=${encodeURIComponent(String(annotationKey))}`)
  return `zotero://open-pdf/library/items/${encodeURIComponent(att)}${q.length ? '?' + q.join('&') : ''}`
}

/** 从 `<span ...>` 开标签之后开始，按 <span> / </span> 配平取到外层闭合标签之前的内容。 */
function spanInner(src, from) {
  let depth = 1
  const re = /<\/?span\b[^>]*>/gi
  re.lastIndex = from
  let m
  while ((m = re.exec(src))) {
    if (m[0][1] === '/') {
      depth--
      if (depth === 0) return src.slice(from, m.index)
    } else if (!/\/\s*>$/.test(m[0])) {
      depth++
    }
  }
  return src.slice(from, from + 600)
}

function attrOf(tag, name) {
  const m = new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`, 'i').exec(tag)
  return m ? decodeEntities(m[1]) : ''
}

/**
 * 从 Zotero 笔记 HTML 中抽取内嵌截图、行内引文与 Referred in 回链（都按出现顺序）。
 * 每条引文 / 截图都算出与 Zotero 自身一致的 zotero:// 定位链接（到 PDF 页码，能定位批注时再到批注）。
 * @param {string} html
 * @returns {{ images: object[], citations: object[], referred: {key:string, label:string, url:string}[] }}
 */
export function parseZoteroNoteMedia(html) {
  const src = String(html || '')
  const images = []
  const citations = []
  const seen = new Set()
  const tokenRe = /<img\b[^>]*>|<span\b[^>]*\bdata-(?:annotation|citation)\s*=\s*"[^"]*"[^>]*>/gi
  let firstPdfKey = ''
  let firstPdfItemKey = ''
  const sameItem = (a, b) => !a || !b || a === b
  let lastImg = null
  let lastAnn = null
  let m
  while ((m = tokenRe.exec(src))) {
    const tag = m[0]
    if (/^<img\b/i.test(tag)) {
      const attachmentKey = attrOf(tag, 'data-attachment-key')
      const ann = parseDataAnnotation(attrOf(tag, 'data-annotation'))
      const annotationKey = ann.annotationKey
      // 只收 Zotero 批注截图（带 data-annotation / 附件 key 的内嵌图）；普通外链图片忽略。
      if (!annotationKey && !attachmentKey) continue
      if (ann.pdfKey && !firstPdfKey) { firstPdfKey = ann.pdfKey; firstPdfItemKey = ann.itemKey }
      const dedupe = annotationKey || attachmentKey
      if (!seen.has(dedupe)) {
        seen.add(dedupe)
        images.push({
          attachmentKey,
          annotationKey,
          page: ann.page || '',
          color: ann.color || '',
          pdfKey: ann.pdfKey || '',
          itemKey: ann.itemKey || '',
          locator: ann.locator || '',
          w: attrOf(tag, 'width'),
          h: attrOf(tag, 'height'),
          url: ann.pdfKey ? zoteroAnnotationUrl(ann.pdfKey, ann.page || ann.locator, annotationKey) : '',
        })
      }
      lastImg = { end: tokenRe.lastIndex, ann, annotationKey }
      continue
    }
    const isCitation = /\bdata-citation\s*=/i.test(tag)
    if (!isCitation) {
      // 高亮 / 下划线 / 笔记等普通批注：记录为「最近一条批注」，供后面的 「引自」引文回跳用
      const ann = parseDataAnnotation(attrOf(tag, 'data-annotation'))
      if (ann.annotationKey) {
        if (ann.pdfKey && !firstPdfKey) { firstPdfKey = ann.pdfKey; firstPdfItemKey = ann.itemKey }
        lastAnn = ann
      }
      continue
    }
    const cit = parseCitationAttr(attrOf(tag, 'data-citation'))
    const inner = spanInner(src, tokenRe.lastIndex)
    const text = decodeEntities(inner.replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim()
    if (!text) continue
    const locator = cit.locator || ''
    let url = ''
    let page = ''
    let annotationKey = ''
    let via = ''
    // ① 同一段里紧跟在截图后面的引文：直接跳到那张截图的批注位置（须是同一篇文献）
    if (lastImg && lastImg.ann && sameItem(cit.itemKey, lastImg.ann.itemKey) && !/<\/p>/i.test(src.slice(lastImg.end, m.index)) && (m.index - lastImg.end) < 1500) {
      const ann = lastImg.ann
      page = locator || ann.page || ''
      annotationKey = lastImg.annotationKey || ann.annotationKey || ''
      url = zoteroAnnotationUrl(ann.pdfKey, page || ann.page, annotationKey)
      via = 'image'
    }
    // ② 紧随某条高亮批注的引文（如「📍 引自：…」）：跳到那条高亮的位置（须是同一篇文献）
    if (!url && lastAnn && sameItem(cit.itemKey, lastAnn.itemKey) && (!locator || lastAnn.locator === locator || lastAnn.page === locator)) {
      page = locator || lastAnn.page || ''
      annotationKey = lastAnn.annotationKey || ''
      url = zoteroAnnotationUrl(lastAnn.pdfKey, page || lastAnn.page, annotationKey)
      via = 'annotation'
    }
    // ③ 只知道页码：跳到 PDF 该页（只有引文就是这份 PDF 的文献时才能确定页码对得上）
    if (!url && firstPdfKey && /^\d+$/.test(locator) && sameItem(cit.itemKey, firstPdfItemKey)) {
      page = locator
      url = zoteroAnnotationUrl(firstPdfKey, locator, '')
      via = 'page'
    }
    // ④ 兜底：在 Zotero 中选中被引文献条目
    if (!url && cit.itemKey) url = `zotero://select/library/items/${encodeURIComponent(cit.itemKey)}`
    if (!url) continue
    if (!page && /^\d+$/.test(locator)) page = locator
    citations.push({ text, url, page, annotationKey, itemKey: cit.itemKey || '', attachmentKey: sameItem(cit.itemKey, firstPdfItemKey) ? firstPdfKey : '', via })
  }
  const referred = []
  const refRe = /Referred\s+in\s*<a\b[^>]*\bhref\s*=\s*"([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi
  while ((m = refRe.exec(src))) {
    const url = decodeEntities(m[1])
    if (!/^zotero:\/\//i.test(url)) continue
    const label = decodeEntities(m[2].replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim()
    const km = /\/note\/u\/([A-Za-z0-9]+)/.exec(url)
    if (referred.some(r => r.url === url)) continue
    referred.push({ key: km ? km[1] : '', label: label || '引用了这条笔记的 Zotero 笔记', url })
  }
  return { images, citations, referred }
}

/**
 * 在本机 Zotero 数据目录中定位一张批注截图。
 * 优先 storage/<data-attachment-key>/image.png（Zotero 嵌入的图片附件，持久），
 * 再退到 cache/library/<annotationKey>.png（Zotero 阅读器缓存）。
 * @returns {{ path: string, mime: string } | null}
 */
export function locateZoteroImage(annotationKey, attachmentKey, dataDir = zoteroDataDir()) {
  const key = String(annotationKey || '')
  const att = String(attachmentKey || '')
  if (key && !SAFE_KEY.test(key)) return null
  if (att && !SAFE_KEY.test(att)) return null
  if (!key && !att) return null
  const found = []
  if (att) {
    const dir = path.join(dataDir, 'storage', att)
    for (const name of ['image.png', 'image.jpg', 'image.jpeg', 'image.webp']) found.push(path.join(dir, name))
    if (key) found.push(path.join(dir, `${key}.png`))
  }
  if (key) found.push(path.join(dataDir, 'cache', 'library', `${key}.png`))
  for (const full of found) {
    const ext = path.extname(full).toLowerCase()
    const mime = IMAGE_EXT_MIME[ext]
    if (!mime) continue
    try {
      if (fs.existsSync(full) && fs.statSync(full).isFile()) return { path: full, mime }
    } catch { /* ignore */ }
  }
  return null
}

/** 定位到的 Zotero 截图文件信息 / 读取流（外部 Zotero 目录，不经项目数据目录）。 */
export function statZoteroImage(hit) {
  try { return hit && hit.path ? fs.statSync(hit.path) : null } catch { return null }
}
export function streamZoteroImage(hit) {
  return fs.createReadStream(hit.path)
}

/** (libraryID, 批注 id) → 解析结果的进程内缓存（Zotero 里的原笔记在会话期间一般不变）。 */
const NOTE_MEDIA_CACHE_MAX = 200
const noteMediaCache = new Map()

export function clearZoteroMediaCache() {
  noteMediaCache.clear()
}

/**
 * 取一条 Zotero 笔记（或批注）原始 HTML 里的截图与回链。
 * 失败时返回 { images: [], citations: [], referred: [], offline: true }，不缓存失败结果。
 */
export async function loadZoteroNoteMedia(zotero, { annotationId, libraryID }) {
  const id = String(annotationId || '')
  if (!id || !zotero) return { images: [], citations: [], referred: [], offline: true }
  const cacheKey = `${libraryID == null ? '' : libraryID}:${id}`
  if (noteMediaCache.has(cacheKey)) return noteMediaCache.get(cacheKey)
  let html = ''
  try {
    const one = await zotero.getAnnotation(id, { libraryID, maxTokens: 100000 })
    html = one && typeof one.content === 'string' ? one.content : ''
  } catch {
    return { images: [], citations: [], referred: [], offline: true }
  }
  const parsed = parseZoteroNoteMedia(html)
  noteMediaCache.set(cacheKey, parsed)
  if (noteMediaCache.size > NOTE_MEDIA_CACHE_MAX) {
    const oldest = noteMediaCache.keys().next().value
    noteMediaCache.delete(oldest)
  }
  return parsed
}