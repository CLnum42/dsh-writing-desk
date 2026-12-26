/**
 * Minimal Streamable-HTTP MCP client for the local Zotero MCP plugin
 * (zotero-mcp-plugin, default http://127.0.0.1:23120/mcp).
 *
 * Only tools needed by 写作台 are wrapped; raw `callTool` stays available.
 */
import { config } from './config.js'
import { HttpError } from './http.js'

export const DEFAULT_ZOTERO_MCP_URL = config.zoteroMcpUrl

const REQUEST_TIMEOUT_MS = 60000
const PING_TIMEOUT_MS = 2500
const MAX_PAGES = 50

// zotero-mcp-plugin 1.10 起 get_collection_items 的默认返回是简表（作者压成字符串、缺卷期页码等）；
// 显式要齐 mapRef 用到的字段，新旧版本插件都支持 fields 参数。
const COLLECTION_ITEM_FIELDS = [
  'creators', 'date', 'abstractNote', 'publicationTitle', 'publisher', 'university', 'bookTitle',
  'place', 'volume', 'issue', 'pages', 'DOI', 'url', 'citationKey', 'shortTitle', 'language',
  'tags', 'attachments',
]

/** 兼容 MCP 返回的两种形态：1.9 及以前是顶层数组，1.10 起是 { pagination, results } 分页包装。 */
function unwrapList(res, keys = []) {
  if (Array.isArray(res)) return res
  if (!res || typeof res !== 'object') return []
  for (const key of [...keys, 'results', 'data', 'items', 'libraries', 'collections']) {
    if (Array.isArray(res[key])) return res[key]
  }
  return []
}

function nextOffsetOf(pagination, offset) {
  if (!pagination || typeof pagination !== 'object') return null
  if (pagination.hasMore === false) return null
  const next = Number(pagination.nextOffset)
  if (!Number.isFinite(next) || next <= offset) return null
  return next
}

function parseMcpBody(text) {
  const trimmed = String(text || '').trim()
  if (!trimmed) return null
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    return JSON.parse(trimmed)
  }
  const messages = []
  for (const line of trimmed.split(/\r?\n/)) {
    if (!line.startsWith('data:')) continue
    const data = line.slice(5).trim()
    if (!data) continue
    try {
      messages.push(JSON.parse(data))
    } catch {
      /* ignore keep-alive or partial frames */
    }
  }
  return messages.find(m => m && m.id !== undefined) ?? messages[messages.length - 1] ?? null
}

export class ZoteroClient {
  constructor(url = DEFAULT_ZOTERO_MCP_URL) {
    this.url = url
    this.sessionId = null
    this.nextId = 1
    this._initPromise = null
  }

  async _post(body, allowRetry = true, timeoutMs = REQUEST_TIMEOUT_MS) {
    const headers = {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
    }
    if (this.sessionId) headers['mcp-session-id'] = this.sessionId
    let res
    try {
      res = await fetch(this.url, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      })
    } catch (error) {
      const reason = error?.name === 'TimeoutError' ? '请求超时' : (error?.cause?.code || error?.message || '连接失败')
      throw new HttpError(503, `无法连接 Zotero MCP 服务（${this.url}）：${reason}`)
    }
    const sid = res.headers.get('mcp-session-id')
    if (sid) this.sessionId = sid
    const text = await res.text()
    // 会话过期/失效：重新初始化后再试一次
    if ((res.status === 404 || res.status === 400) && allowRetry && body.method !== 'initialize') {
      this.sessionId = null
      await this.init(true, timeoutMs)
      return this._post(body, false, timeoutMs)
    }
    if (!res.ok) {
      throw new HttpError(503, `Zotero MCP HTTP ${res.status}: ${text.slice(0, 200)}`)
    }
    return parseMcpBody(text)
  }

  async init(force = false, timeoutMs = REQUEST_TIMEOUT_MS) {
    if (this._initPromise && !force) return this._initPromise
    this._initPromise = (async () => {
      await this._post(
        {
          jsonrpc: '2.0',
          id: this.nextId++,
          method: 'initialize',
          params: {
            protocolVersion: '2024-11-05',
            capabilities: {},
            clientInfo: { name: 'dsh-writing-desk', version: config.version },
          },
        },
        false,
        timeoutMs,
      )
      await this._post({ jsonrpc: '2.0', method: 'notifications/initialized' }, false, timeoutMs)
    })()
    try {
      await this._initPromise
    } finally {
      this._initPromise = null
    }
  }

  async rpc(method, params) {
    await this.init()
    const msg = await this._post({ jsonrpc: '2.0', id: this.nextId++, method, params })
    if (msg && msg.error) {
      throw new Error(msg.error.message || `Zotero MCP ${method} 失败`)
    }
    return msg ? msg.result : null
  }

  /** Call a tool and return its parsed JSON payload (falls back to raw text). */
  async callTool(name, args = {}) {
    const result = await this.rpc('tools/call', { name, arguments: args })
    const content = Array.isArray(result?.content) ? result.content : []
    const text = content
      .filter(c => c && (c.type === 'text' || typeof c.text === 'string'))
      .map(c => c.text || '')
      .join('\n')
    if (result?.isError) {
      throw new Error(text || `Zotero MCP 工具 ${name} 调用失败`)
    }
    if (text) {
      try {
        return JSON.parse(text)
      } catch {
        return text
      }
    }
    return result?.structuredContent ?? null
  }

  async ping() {
    let timer
    try {
      await Promise.race([
        this.init(false, PING_TIMEOUT_MS),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), PING_TIMEOUT_MS + 200) }),
      ])
      return true
    } catch {
      return false
    } finally {
      if (timer) clearTimeout(timer)
    }
  }

  async getLibraries() {
    const res = await this.callTool('get_libraries', {})
    return unwrapList(res, ['libraries'])
  }

  async defaultLibraryID() {
    const libs = await this.getLibraries()
    const user =
      libs.find(l => (l.type || l.libraryType || '').toLowerCase() === 'user') || libs[0]
    const id = user?.id ?? user?.libraryID ?? user?.libraryId
    if (id === undefined || id === null) throw new Error('未找到 Zotero 用户文库')
    return Number(id)
  }

  async getCollections(libraryID) {
    const args = { recursive: true }
    if (libraryID !== undefined) args.libraryID = libraryID
    const res = await this.callTool('get_collections', args)
    return unwrapList(res, ['collections'])
  }

  async createCollection(name, { libraryID, parentCollection } = {}) {
    const args = { name, libraryID }
    if (parentCollection) args.parentCollection = parentCollection
    const res = await this.callTool('create_collection', args)
    const key = res?.key ?? res?.collection?.key ?? res?.data?.key ?? res?.collectionKey ?? null
    return { key, raw: res }
  }

  async getCollectionItems(collectionKey, { libraryID, limit = 100 } = {}) {
    const out = []
    const seen = new Set()
    let offset = 0
    for (let page = 0; page < MAX_PAGES; page++) {
      const args = { collectionKey, limit, offset, fields: COLLECTION_ITEM_FIELDS }
      if (libraryID !== undefined) args.libraryID = libraryID
      let res
      try {
        res = await this.callTool('get_collection_items', args)
      } catch (error) {
        // 更旧的插件若不认识 fields 参数，退回默认字段再试一次
        if (page !== 0 || !args.fields) throw error
        delete args.fields
        res = await this.callTool('get_collection_items', args)
      }
      const items = unwrapList(res, ['items', 'data'])
      if (items.length === 0) break
      let fresh = 0
      for (const item of items) {
        if (!item || !item.key || seen.has(item.key)) continue
        seen.add(item.key)
        out.push(item)
        fresh++
      }
      const pagination = res && typeof res === 'object' ? (res.pagination || (res.metadata && res.metadata.pagination)) : null
      const next = nextOffsetOf(pagination, offset)
      if (next !== null) { offset = next; continue }
      if (items.length < limit || fresh === 0) break
      offset += items.length
    }
    return out
  }

  /**
   * 按 itemKey 核验条目是否仍在 Zotero（用于区分「移出项目集合」与「已进回收站 / 已删除」）。
   * 返回原始详情对象；条目不存在时返回 null（MCP 以 { error } 或空结果返回）。网络 / 服务错误照常抛出。
   */
  async getItemDetails(itemKey, { libraryID } = {}) {
    const args = { itemKey, mode: 'complete' }
    if (libraryID !== undefined) args.libraryID = libraryID
    const res = await this.callTool('get_item_details', args)
    if (!res || typeof res !== 'object') return null
    if (res.error) return null
    const api = res.apiJSON && typeof res.apiJSON === 'object' ? res.apiJSON : null
    if (api && api.deleted === true) return null
    if (res.deleted === true) return null
    const key = res.key || res.itemKey || (api && api.key) || ''
    if (key && key !== itemKey) return null
    if (!key && !res.title && !res.itemType && !api) return null
    return res
  }

  /**
   * 在 Zotero 新建 / 更新一条笔记（P2 发布为子笔记）。create 需 parentKey（挂在条目下）；update 需 noteKey。
   * 返回 { key, raw }：key 为写回的 Zotero 笔记 key；写失败或未返回 key 时抛错。
   */
  async writeNote({ action = 'create', parentKey, noteKey, content, tags, libraryID } = {}) {
    const args = { action, content: String(content == null ? '' : content) }
    if (libraryID !== undefined) args.libraryID = libraryID
    if (action === 'create' && parentKey) args.parentKey = parentKey
    if (action !== 'create' && noteKey) args.noteKey = noteKey
    if (Array.isArray(tags)) {
      const list = tags.map(t => String(t || '').trim()).filter(Boolean)
      if (list.length) args.tags = list
    }
    const res = await this.callTool('write_note', args)
    if (!res || typeof res !== 'object') throw new Error('Zotero 没有返回写入结果')
    if (res.error) throw new Error(String(res.error))
    const note = res.note && typeof res.note === 'object' ? res.note : null
    const api = res.apiJSON && typeof res.apiJSON === 'object' ? res.apiJSON : null
    const data = res.data && typeof res.data === 'object' ? res.data : null
    const key = String(res.noteKey || res.key || (note && (note.key || note.noteKey)) || (api && api.key) || (data && (data.noteKey || data.key)) || '').trim()
    if (!key) throw new Error('Zotero 未返回新笔记的 key：' + JSON.stringify(res).slice(0, 180))
    return { key, raw: res }
  }

  /**
   * 把 1.10+ 的批注 / 笔记条目规整回 1.9 时代的形状，避免升级后同步检查把既有笔记误判为「有改动」：
   * - 笔记：1.10 的 content 是纯文本，旧版是原始 HTML；用 get_content 补回 htmlContent。
   * - 高亮：1.10 把高亮原文放 content、评论单列 comment；旧版 content 取 comment || text。
   */
  async _normalizeAnnotation(entry, libraryID) {
    if (!entry || typeof entry !== 'object') return entry
    if (entry.type === 'note') {
      const content = typeof entry.content === 'string' ? entry.content : ''
      if (!content.trim() || /^\s*</.test(content)) return entry
      try {
        const args = { itemKey: entry.id, mode: 'complete' }
        if (libraryID !== undefined) args.libraryID = libraryID
        const res = await this.callTool('get_content', args)
        const note = res && res.content && Array.isArray(res.content.notes) ? res.content.notes[0] : null
        const html = note && typeof note.htmlContent === 'string' ? note.htmlContent : ''
        if (html.trim()) return { ...entry, content: html }
      } catch { /* 拿不到原始 HTML 时保留纯文本 */ }
      return entry
    }
    if (entry.comment && entry.content && entry.comment !== entry.content) {
      return { ...entry, content: entry.comment, text: entry.content }
    }
    return entry
  }

  async getAnnotations(itemKey, { libraryID, maxTokens = 100000 } = {}) {
    const collected = []
    let offset = 0
    for (let page = 0; page < MAX_PAGES; page++) {
      const args = { itemKey, limit: 200, mode: 'complete' }
      if (offset > 0) args.offset = offset
      // Without an explicit budget the MCP falls back to the user's default token budget and
      // silently drops / cuts annotations (e.g. only 18 of 99 returned, notes cut to 53 chars).
      if (maxTokens) args.maxTokens = maxTokens
      if (libraryID !== undefined) args.libraryID = libraryID
      const res = await this.callTool('get_annotations', args)
      const list = unwrapList(res, ['data'])
      collected.push(...list)
      const pagination = res && typeof res === 'object' && res.metadata ? res.metadata.pagination : null
      const next = nextOffsetOf(pagination, offset)
      if (next === null) break
      offset = next
    }
    const out = []
    for (const entry of collected) out.push(await this._normalizeAnnotation(entry, libraryID))
    return out
  }

  /** Fetch one annotation/note by id with a large budget (used to repair budget-truncated content). */
  async getAnnotation(annotationId, { libraryID, maxTokens = 100000 } = {}) {
    const args = { annotationId, mode: 'complete' }
    if (maxTokens) args.maxTokens = maxTokens
    if (libraryID !== undefined) args.libraryID = libraryID
    const res = await this.callTool('get_annotations', args)
    const list = unwrapList(res, ['data'])
    return list[0] ? this._normalizeAnnotation(list[0], libraryID) : null
  }

  /**
   * @param {{ itemKeys: string[], style: string, mode: 'citation'|'bibliography', contentType?: 'text' }} opts
   * @returns {Promise<{content: string, styleTitle?: string}>}
   */
  async getCitation({ itemKeys, style, mode, contentType = 'text' }) {
    const res = await this.callTool('get_citation', { itemKeys, style, contentType, mode })
    if (typeof res === 'string') return { content: res }
    return { content: String(res?.content ?? ''), styleTitle: res?.styleTitle }
  }
}