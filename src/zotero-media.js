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
import { decodeEntities } from './zotero-html.js'

const IMAGE_EXT_MIME = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
}

const SAFE_KEY = /^[A-Za-z0-9]+$/

export function zoteroDataDir() {
  return process.env.WRITING_DESK_ZOTERO_DATA_DIR || config.zoteroDataDir || path.join(os.homedir(), 'Zotero')
}

/** 解析 data-annotation 属性（URL 编码的 JSON）：批注 key、页码、颜色。 */
function parseDataAnnotation(raw) {
  if (!raw) return {}
  try {
    const j = JSON.parse(decodeURIComponent(raw))
    const page = j.pageLabel != null && j.pageLabel !== ''
      ? String(j.pageLabel)
      : (j.position && typeof j.position.pageIndex === 'number' ? String(j.position.pageIndex + 1) : '')
    return { annotationKey: String(j.annotationKey || ''), page, color: String(j.color || '') }
  } catch {
    return {}
  }
}

function attrOf(tag, name) {
  const m = new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`, 'i').exec(tag)
  return m ? decodeEntities(m[1]) : ''
}

/**
 * 从 Zotero 笔记 HTML 中抽取内嵌截图与 Referred in 回链（都按出现顺序）。
 * @param {string} html
 * @returns {{ images: {attachmentKey:string, annotationKey:string, page:string, color:string}[], referred: {key:string, label:string, url:string}[] }}
 */
export function parseZoteroNoteMedia(html) {
  const src = String(html || '')
  const images = []
  const seen = new Set()
  const imgRe = /<img\b[^>]*>/gi
  let m
  while ((m = imgRe.exec(src))) {
    const tag = m[0]
    const attachmentKey = attrOf(tag, 'data-attachment-key')
    const ann = parseDataAnnotation(attrOf(tag, 'data-annotation'))
    const annotationKey = ann.annotationKey
    // 只收 Zotero 批注截图（带 data-annotation / 附件 key 的内嵌图）；普通外链图片忽略。
    if (!annotationKey && !attachmentKey) continue
    const dedupe = annotationKey || attachmentKey
    if (seen.has(dedupe)) continue
    seen.add(dedupe)
    images.push({ attachmentKey, annotationKey, page: ann.page || '', color: ann.color || '' })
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
  return { images, referred }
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

/** 批注 id → 解析结果的进程内缓存（Zotero 里的原笔记在会话期间一般不变）。 */
const noteMediaCache = new Map()

export function clearZoteroMediaCache() {
  noteMediaCache.clear()
}

/**
 * 取一条 Zotero 笔记（或批注）原始 HTML 里的截图与回链。
 * 失败时返回 { images: [], referred: [], offline: true }，不缓存失败结果。
 */
export async function loadZoteroNoteMedia(zotero, { annotationId, libraryID }) {
  const id = String(annotationId || '')
  if (!id || !zotero) return { images: [], referred: [], offline: true }
  if (noteMediaCache.has(id)) return noteMediaCache.get(id)
  let html = ''
  try {
    const one = await zotero.getAnnotation(id, { libraryID, maxTokens: 100000 })
    html = one && typeof one.content === 'string' ? one.content : ''
  } catch {
    return { images: [], referred: [], offline: true }
  }
  const parsed = parseZoteroNoteMedia(html)
  noteMediaCache.set(id, parsed)
  return parsed
}