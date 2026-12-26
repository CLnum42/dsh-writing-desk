// 回归测试（纯 Node，不连真实 Zotero）：Zotero MCP 客户端对新旧两版插件的返回结构兼容。
//
// zotero-mcp-plugin 1.10.0 起：
//   - get_libraries / get_collections / get_collection_items 改为 { pagination, results } 分页包装；
//   - get_collection_items 默认只返回简表（作者压成字符串、缺卷期页码等），需要显式传 fields；
//   - get_annotations 里 Zotero 笔记的 content 从 HTML 变成纯文本；高亮 content 与 comment 拆开。
// 1.9.0 及以前的形态也要继续可用。
//
// 运行：node scripts/zotero-mcp-compat-test.mjs
import { ZoteroClient } from '../src/zotero.js'

let fails = 0
let total = 0
function check(name, cond, detail) {
  total++
  if (cond) { console.log('ok   ' + name); return }
  fails++
  console.error('FAIL ' + name + (detail !== undefined ? '\n     got: ' + JSON.stringify(detail) : ''))
}

/* ── 假 MCP 服务：按工具名返回预设 payload，并记录调用参数 ── */
function mockMcp(handler) {
  const calls = []
  const origFetch = globalThis.fetch
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(String(init.body || '{}'))
    if (body.method === 'initialize') {
      return new Response(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { protocolVersion: '2024-11-05', serverInfo: { name: 'mock' } } }), { status: 200, headers: { 'content-type': 'application/json', 'mcp-session-id': 'mock-session' } })
    }
    if (body.method === 'notifications/initialized') return new Response('', { status: 202 })
    if (body.method === 'tools/call') {
      const name = body.params.name
      const args = body.params.arguments || {}
      calls.push({ name, args })
      const payload = handler(name, args, calls.filter(c => c.name === name).length)
      if (payload && payload.__error) {
        return new Response(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { isError: true, content: [{ type: 'text', text: String(payload.__error) }] } }), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      return new Response(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { content: [{ type: 'text', text: JSON.stringify(payload) }] } }), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    return new Response(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: {} }), { status: 200, headers: { 'content-type': 'application/json' } })
  }
  return { calls, restore: () => { globalThis.fetch = origFetch } }
}

/* ── A. 1.10.0 新形态 ── */
{
  const page1 = [
    { key: 'ITEM1', itemType: 'journalArticle', title: '第一篇', creators: [{ lastName: '张', firstName: '三', creatorType: 'author' }], date: '2020', publicationTitle: '期刊A', volume: '1', issue: '2', pages: '1-10', DOI: '10.1/a', abstractNote: '摘要', tags: ['标签'], attachments: [{ key: 'ATT1', title: '全文 PDF', filename: 'a.pdf', contentType: 'application/pdf', size: 123 }] },
  ]
  const page2 = [
    { key: 'ITEM2', itemType: 'book', title: '第二篇', creators: [{ lastName: '李', firstName: '四', creatorType: 'author' }], date: '2021', publisher: '出版社', place: '北京', tags: [] },
  ]
  const mock = mockMcp((name, args, nth) => {
    switch (name) {
      case 'get_libraries': return { pagination: { total: 1, offset: 0, limit: 100, hasMore: false }, results: [{ libraryID: 1, name: '我的文库', libraryType: 'user' }] }
      case 'get_collections': return { pagination: { total: 1, offset: 0, limit: 100, hasMore: false }, results: [{ key: 'COL1', name: '项目', path: '项目', depth: 0, parentCollection: false, subcollections: [] }] }
      case 'get_collection_items': {
        if (args.offset === 0) return { pagination: { total: 2, offset: 0, limit: 100, hasMore: true, nextOffset: 1 }, results: page1 }
        if (args.offset === 1) return { pagination: { total: 2, offset: 1, limit: 100, hasMore: false }, results: page2 }
        return { pagination: { total: 2, offset: args.offset, limit: 100, hasMore: false }, results: [] }
      }
      case 'get_item_details': return { key: args.itemKey, itemType: 'journalArticle', title: '第一篇', apiJSON: { key: args.itemKey, version: 1 } }
      case 'get_annotations': {
        if (args.annotationId) {
          return { data: [{ id: args.annotationId, type: 'note', content: '纯文本笔记', tags: [], itemKey: 'ITEM1' }] }
        }
        if ((args.offset || 0) === 0) {
          return {
            data: [
              { id: 'ANN1', type: 'highlight', content: '高亮原文', comment: '我的评论', color: '#ffd400', tags: [], page: 3, itemKey: 'ITEM1', parentKey: 'ATT1' },
              { id: 'NOTE1', type: 'note', content: '纯文本笔记', tags: ['t1'], itemKey: 'ITEM1', parentKey: 'ITEM1' },
            ],
            metadata: { pagination: { total: 3, offset: 0, limit: 200, hasMore: true, nextOffset: 2 } },
          }
        }
        return {
          data: [{ id: 'ANN2', type: 'highlight', content: '只有评论', color: '#ffd400', tags: [], page: 4, itemKey: 'ITEM1', parentKey: 'ATT1' }],
          metadata: { pagination: { total: 3, offset: 2, limit: 200, hasMore: false } },
        }
      }
      case 'get_content': return { itemKey: args.itemKey, content: { notes: [{ noteKey: args.itemKey, htmlContent: '<div><h1>纯文本笔记</h1><p>原文</p></div>' }] }, metadata: {} }
      case 'create_collection': return { key: 'NEWCOL', name: args.name, path: args.name, depth: 0, parentCollection: false, notificationStatus: 'ok' }
      case 'write_note': {
        if (args.content === '__FAIL__') return { success: false, error: 'boom' }
        return { action: args.action, success: true, data: { noteKey: args.noteKey || 'NOTE_NEW' } }
      }
      case 'get_citation': return { mode: args.mode, style: 'apa', styleTitle: 'APA', content: '(张三, 2020)' }
      default: return { __error: 'unknown tool ' + name }
    }
  })
  const z = new ZoteroClient('http://mock.local/mcp')
  const libs = await z.getLibraries()
  check('新版 get_libraries 解包 results', libs.length === 1 && libs[0].libraryID === 1, libs)
  check('新版 defaultLibraryID 取到用户文库', await z.defaultLibraryID() === 1)
  const cols = await z.getCollections(1)
  check('新版 get_collections 解包 results', cols.length === 1 && cols[0].key === 'COL1', cols)
  const items = await z.getCollectionItems('COL1', { libraryID: 1 })
  check('新版 get_collection_items 按 nextOffset 翻页并去重', items.length === 2 && items[0].key === 'ITEM1' && items[1].key === 'ITEM2', items.map(i => i.key))
  check('新版 get_collection_items 带上 fields 参数以取回完整元数据', mock.calls.filter(c => c.name === 'get_collection_items').every(c => Array.isArray(c.args.fields) && c.args.fields.includes('creators') && c.args.fields.includes('attachments') && c.args.fields.includes('volume')))
  check('新版条目保留数组作者与卷期页码', Array.isArray(items[0].creators) && items[0].creators[0].lastName === '张' && items[0].pages === '1-10' && items[0].attachments[0].key === 'ATT1', items[0])
  const det = await z.getItemDetails('ITEM1', { libraryID: 1 })
  check('新版 get_item_details 可用', !!det && det.key === 'ITEM1')
  const detailsCall = mock.calls.find(c => c.name === 'get_item_details')
  check('get_item_details 显式带 complete 模式（拿 apiJSON 判回收站）', detailsCall && detailsCall.args.mode === 'complete', detailsCall && detailsCall.args)
  const anns = await z.getAnnotations('ITEM1', { libraryID: 1, maxTokens: 100000 })
  check('新版 get_annotations 按 metadata.pagination 翻页', anns.length === 3 && anns.map(a => a.id).join(',') === 'ANN1,NOTE1,ANN2', anns.map(a => a.id))
  const annHi = anns.find(a => a.id === 'ANN1')
  check('新版高亮还原旧口径：content 取评论、原文留 text', annHi.content === '我的评论' && annHi.text === '高亮原文', annHi)
  const noteEntry = anns.find(a => a.id === 'NOTE1')
  check('新版笔记用 get_content 的 htmlContent 还原原始 HTML', noteEntry.content.startsWith('<div>') && noteEntry.content.includes('<h1>纯文本笔记</h1>'), noteEntry.content)
  const oneNote = await z.getAnnotation('NOTE1', { libraryID: 1 })
  check('新版 get_annotation 单条笔记也补回 HTML', oneNote && oneNote.content.startsWith('<div>'), oneNote)
  check('create_collection 新形态取出 key', (await z.createCollection('X', { libraryID: 1 })).key === 'NEWCOL')
  const written = await z.writeNote({ action: 'create', parentKey: 'ITEM1', content: '<p>x</p>', libraryID: 1 })
  check('write_note 新形态 data.noteKey 取出 key', written.key === 'NOTE_NEW', written)
  let writeErr = ''
  try { await z.writeNote({ action: 'create', content: '__FAIL__', libraryID: 1 }) } catch (e) { writeErr = e.message }
  check('write_note 返回 success:false 时抛错', writeErr === 'boom', writeErr)
  const cite = await z.getCitation({ itemKeys: ['ITEM1'], style: 'apa', mode: 'citation' })
  check('get_citation 新形态取 content', cite.content === '(张三, 2020)' && cite.styleTitle === 'APA', cite)
  mock.restore()
}

/* ── B. 1.9.0 旧形态继续可用 ── */
{
  const mock = mockMcp((name, args, nth) => {
    switch (name) {
      case 'get_libraries': return [{ libraryID: 1, name: '我的文库', libraryType: 'user' }]
      case 'get_collections': return [{ key: 'COL1', name: '项目', subcollections: [] }]
      case 'get_collection_items': return nth === 1 ? [{ key: 'OLD1', itemType: 'book', title: '旧书', creators: [{ lastName: '王', firstName: '五' }], tags: [] }] : []
      case 'get_annotations': {
        if (args.annotationId) return { data: [{ id: args.annotationId, type: 'note', content: '<p>旧 HTML</p>', tags: [] }], metadata: { pagination: { total: 1, offset: 0, limit: 200, hasMore: false } } }
        return { data: [{ id: 'OLD_ANN', type: 'highlight', content: '旧版评论', text: '旧版原文', comment: '旧版评论', tags: [] }, { id: 'OLD_NOTE', type: 'note', content: '<p>旧 HTML</p>', tags: [] }], metadata: { pagination: { total: 2, offset: 0, limit: 200, hasMore: false } } }
      }
      default: return { __error: 'unexpected ' + name }
    }
  })
  const z = new ZoteroClient('http://mock.local/mcp')
  check('旧版 get_libraries 顶层数组兼容', (await z.getLibraries()).length === 1)
  check('旧版 get_collections 顶层数组兼容', (await z.getCollections(1))[0].key === 'COL1')
  const items = await z.getCollectionItems('COL1', { libraryID: 1 })
  check('旧版 get_collection_items 数组分页兼容', items.length === 1 && items[0].key === 'OLD1', items)
  const anns = await z.getAnnotations('ITEM1', { libraryID: 1 })
  check('旧版批注原样返回（不多调 get_content）', anns.length === 2 && anns[0].content === '旧版评论' && anns[1].content === '<p>旧 HTML</p>' && mock.calls.filter(c => c.name === 'get_content').length === 0, anns)
  const one = await z.getAnnotation('OLD_NOTE', { libraryID: 1 })
  check('旧版 get_annotation 顶层 data 兼容', one && one.content === '<p>旧 HTML</p>')
  mock.restore()
}

if (fails) {
  console.error(`\n${fails}/${total} checks failed`)
  process.exit(1)
}
console.log(`\nall ${total} checks passed`)