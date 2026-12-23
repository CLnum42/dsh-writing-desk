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
    if (Array.isArray(res)) return res
    if (res && Array.isArray(res.libraries)) return res.libraries
    return []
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
    if (Array.isArray(res)) return res
    if (res && Array.isArray(res.collections)) return res.collections
    return []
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
    let offset = 0
    for (let page = 0; page < 50; page++) {
      const args = { collectionKey, limit, offset }
      if (libraryID !== undefined) args.libraryID = libraryID
      const res = await this.callTool('get_collection_items', args)
      const items = Array.isArray(res) ? res : (res?.items || res?.data || [])
      if (!Array.isArray(items) || items.length === 0) break
      out.push(...items)
      if (items.length < limit) break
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

  async getAnnotations(itemKey, { libraryID, maxTokens = 100000 } = {}) {
    const args = { itemKey, limit: 200, mode: 'complete' }
    // Without an explicit budget the MCP falls back to the user's default token budget and
    // silently drops / cuts annotations (e.g. only 18 of 99 returned, notes cut to 53 chars).
    if (maxTokens) args.maxTokens = maxTokens
    if (libraryID !== undefined) args.libraryID = libraryID
    const res = await this.callTool('get_annotations', args)
    if (Array.isArray(res)) return res
    if (res && Array.isArray(res.data)) return res.data
    return []
  }

  /** Fetch one annotation/note by id with a large budget (used to repair budget-truncated content). */
  async getAnnotation(annotationId, { libraryID, maxTokens = 100000 } = {}) {
    const args = { annotationId, mode: 'complete' }
    if (maxTokens) args.maxTokens = maxTokens
    if (libraryID !== undefined) args.libraryID = libraryID
    const res = await this.callTool('get_annotations', args)
    const list = Array.isArray(res) ? res : (res && Array.isArray(res.data) ? res.data : [])
    return list[0] || null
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