/**
 * Zotero 本机 HTTP API（Zotero 7+ 内置，默认 http://127.0.0.1:23119）的最小只读客户端。
 *
 * MCP 的 32 个工具没有 version / since 参数，只能每次全量；本机 API 的条目带 version，
 * 响应的 Last-Modified-Version 是资料库当前版本，`?since=<version>` 只返回此后的改动。
 * 第七轮用它做「真正增量同步」的改动探测：只把改过的条目 / 批注交给 MCP 重新抓取。
 * 该 API 读不到（旧版 Zotero / 未开启本机 API）时所有调用返回不可用，同步退回原来的全量逻辑。
 */

import { config } from './config.js'

export const ZOTERO_LOCAL_DEFAULT_URL = 'http://127.0.0.1:23119'
const LOCAL_TIMEOUT_MS = 4000
const MAX_PAGES = 30
const PAGE_SIZE = 100

export function zoteroLocalBase() {
  return String(config.zoteroLocalUrl || ZOTERO_LOCAL_DEFAULT_URL).replace(/\/+$/, '')
}

function numHeader(res, name) {
  const raw = res.headers.get(name)
  if (raw === null || String(raw).trim() === '') return null
  const n = Number(raw)
  return Number.isFinite(n) ? n : null
}

/**
 * 探测本机 API 是否可用，并返回当前资料库版本（Last-Modified-Version）。
 * 返回 { ok, version } 或 { ok:false, reason }。绝不抛错。
 */
export async function fetchLocalVersion(baseUrl = zoteroLocalBase(), { timeoutMs = LOCAL_TIMEOUT_MS } = {}) {
  try {
    const res = await fetch(`${baseUrl}/api/users/0/items?limit=1`, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (!res.ok) return { ok: false, reason: `HTTP ${res.status}` }
    const version = numHeader(res, 'last-modified-version')
    // 不消费响应体也无妨，但显式 cancel 以免占着连接。
    try { await res.body?.cancel?.() } catch { /* ignore */ }
    if (version === null) return { ok: false, reason: '缺少 Last-Modified-Version 响应头' }
    return { ok: true, version }
  } catch (error) {
    return { ok: false, reason: (error && error.message) || String(error) }
  }
}

/**
 * 取 `since` 之后（version > since）的资料库条目，自动翻页。
 * 返回 { ok:true, items, lastModifiedVersion, truncated } 或 { ok:false, reason }。
 * truncated=true 表示改动太多（超过 MAX_PAGES 页），调用方应退回全量同步。
 * 第一页响应头里的 Last-Modified-Version 代表「本轮观察到的版本」：后续页码期间发生的新改动
 * 下一轮还会被 since 覆盖到（宁可重看，也不漏）。
 */
export async function fetchLocalChangedSince(since, baseUrl = zoteroLocalBase(), { timeoutMs = LOCAL_TIMEOUT_MS, maxPages = MAX_PAGES } = {}) {
  const v = Number(since)
  if (!Number.isFinite(v) || v < 0) return { ok: false, reason: '无效的 since 版本' }
  const items = []
  let firstVersion = null
  try {
    for (let page = 0; page < maxPages; page++) {
      const start = page * PAGE_SIZE
      const res = await fetch(`${baseUrl}/api/users/0/items?since=${encodeURIComponent(v)}&limit=${PAGE_SIZE}&start=${start}`, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      })
      if (!res.ok) return { ok: false, reason: `HTTP ${res.status}` }
      if (firstVersion === null) firstVersion = numHeader(res, 'last-modified-version')
      const pageItems = await res.json()
      if (!Array.isArray(pageItems)) return { ok: false, reason: '返回不是数组' }
      items.push(...pageItems)
      if (pageItems.length < PAGE_SIZE) {
        return { ok: true, items, lastModifiedVersion: firstVersion === null ? v : firstVersion, truncated: false }
      }
    }
    return { ok: true, items, lastModifiedVersion: firstVersion === null ? v : firstVersion, truncated: true }
  } catch (error) {
    return { ok: false, reason: (error && error.message) || String(error) }
  }
}

/** 书目条目 / 附件的变化会影响文献池（改名、附件变化、移入移出集合…）；批注与笔记不算。 */
export function localItemTouchesRefs(item, { refKeys, attachmentKeys, collectionKeys }) {
  if (!item || typeof item !== 'object' || !item.key) return false
  const data = item.data && typeof item.data === 'object' ? item.data : {}
  const type = String(data.itemType || '')
  if (!type || type === 'annotation' || type === 'note') return false
  if (type === 'attachment') {
    return refKeys.has(String(data.parentItem || '')) || attachmentKeys.has(String(item.key))
  }
  // 顶部书目条目：在池子里（改名 / 移出集合 / 进回收站…），或 collections 指向项目集合（新加入）
  if (refKeys.has(String(item.key))) return true
  const cols = Array.isArray(data.collections) ? data.collections : []
  return cols.some(k => collectionKeys.has(String(k)))
}

/** 批注 / 附件 / 笔记 / 书目条目的变化都可能影响 Zotero 来源笔记的同步检查。 */
export function localItemTouchesNotes(item, { refKeys, attachmentKeys, collectionKeys }) {
  if (!item || typeof item !== 'object' || !item.key) return false
  const data = item.data && typeof item.data === 'object' ? item.data : {}
  const type = String(data.itemType || '')
  if (!type) return false
  if (type === 'annotation') return attachmentKeys.has(String(data.parentItem || ''))
  if (type === 'attachment') return refKeys.has(String(data.parentItem || '')) || attachmentKeys.has(String(item.key))
  if (type === 'note') return refKeys.has(String(data.parentItem || '')) || refKeys.has(String(item.key))
  if (refKeys.has(String(item.key))) return true
  const cols = Array.isArray(data.collections) ? data.collections : []
  return cols.some(k => collectionKeys.has(String(k)))
}
