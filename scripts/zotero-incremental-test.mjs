/**
 * 第七轮：Zotero 本机 API 增量同步测试。
 * 用本地 HTTP 服务器模拟 Zotero 的 /api/users/0/items?since=…，假 Zotero MCP 记录调用次数：
 *  - 首次同步（无游标）走原全量，记下 Last-Modified-Version；
 *  - 无相关改动 → 增量快路径，不调用 get_collection_items / get_annotations；
 *  - 书目条目 / 附件变化 → 回到全量比较合并，游标前移；
 *  - 批注变化不触发文献池全量（只触发批注检查）；批注检查无变化也走快路径。
 */
import http from 'node:http'
import { fetchLocalVersion, fetchLocalChangedSince, zoteroLocalBase } from '../src/zotero-local.js'
import { syncRefs, checkZoteroSync, applyZoteroSync } from '../src/zotero-sync.js'

let passed = 0
function check(name, cond, extra) {
  if (!cond) throw new Error('FAIL: ' + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''))
  passed++
  console.log('ok:', name)
}

// ── 模拟 Zotero 本机 HTTP API ───────────────────────────────────────────────
const local = { version: 100, events: [] }
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://local')
  if (u.pathname !== '/api/users/0/items') { res.writeHead(404); res.end('no'); return }
  const hasSince = u.searchParams.has('since')
  const since = Number(u.searchParams.get('since') || 0)
  const limit = Number(u.searchParams.get('limit') || 100)
  const start = Number(u.searchParams.get('start') || 0)
  const visible = hasSince ? local.events.filter(e => e.version > since).map(e => e.item) : []
  res.writeHead(200, {
    'content-type': 'application/json',
    'last-modified-version': String(local.version),
    'total-results': String(visible.length),
  })
  res.end(JSON.stringify(visible.slice(start, start + limit)))
})
await new Promise(r => server.listen(0, '127.0.0.1', r))
process.env.WRITING_DESK_ZOTERO_LOCAL_URL = `http://127.0.0.1:${server.address().port}`

{
  const v = await fetchLocalVersion()
  check('fetchLocalVersion 读取 Last-Modified-Version', v.ok && v.version === 100, v)
  const c0 = await fetchLocalChangedSince(100)
  check('fetchLocalChangedSince：无改动返回空数组', c0.ok && c0.items.length === 0 && c0.truncated === false && c0.lastModifiedVersion === 100)

  // 响应缺少 Last-Modified-Version 头：必须判定不可用，不能把 null 当成版本号 0
  const bare = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end('[]')
  })
  await new Promise(r => bare.listen(0, '127.0.0.1', r))
  const bareBase = `http://127.0.0.1:${bare.address().port}`
  const vBare = await fetchLocalVersion(bareBase)
  check('fetchLocalVersion 缺少版本响应头时返回不可用', vBare.ok === false && /Last-Modified-Version/.test(vBare.reason), vBare)
  const cBare = await fetchLocalChangedSince(100, bareBase)
  check('fetchLocalChangedSince 缺少版本响应头时沿用旧版本号而不存 0', cBare.ok && cBare.lastModifiedVersion === 100, cBare)
  bare.close()
}

// ── 假文献池 / 假 MCP ───────────────────────────────────────────────────────
const itemA = {
  key: 'A', itemType: 'journalArticle', title: '旧标题', creators: [{ lastName: '甲' }], date: '2020',
  attachments: [{ key: 'ATT1', title: 'a.pdf', filename: 'a.pdf', contentType: 'application/pdf', size: 10 }],
  tags: ['t1'], collectionKeys: [],
}
const tree = [{ key: 'C1', name: '根', libraryID: 1, subcollections: [{ key: 'C1a', name: '子', libraryID: 1, subcollections: [] }] }]
let mcpItems = { A: { ...itemA, collectionKeys: ['C1'] }, B: { key: 'B', itemType: 'book', title: '另一本', collectionKeys: ['C1a'], attachments: [] } }
let mcpCalls = { collections: 0, items: 0, annotations: 0 }
const zotero = {
  async getCollections() { mcpCalls.collections++; return tree },
  async getCollectionItems(ck) { mcpCalls.items++; return Object.values(mcpItems).filter(x => (x.collectionKeys || []).includes(ck)) },
  async getAnnotations() { mcpCalls.annotations++; return [] },
}

function makeStore() {
  const st = {
    project: { id: 'p1', zotero: { libraryID: 1, collectionKey: 'C1', includeSubcollections: true }, zoteroTree: [], zoteroSync: {} },
    refs: [], notes: [], logs: [],
    async withProject(_id, fn) { return fn() },
    getProject() { return st.project }, saveProject(p) { st.project = p },
    getRefs() { return st.refs }, saveRefs(_id, refs) { st.refs = refs },
    getNotes() { return st.notes }, saveNotes(_id, notes) { st.notes = notes },
    touchProject() {},
    appendSyncLog(_id, e) { st.logs.push(e) },
  }
  return st
}

// ── 文献池增量 ──────────────────────────────────────────────────────────────
const store = makeStore()
{
  const r1 = await syncRefs(store, zotero, store.project)
  check('首次同步（无游标）走全量：取到 2 篇文献', r1.refs.length === 2 && !r1.incremental && mcpCalls.items === 2, { n: r1.refs.length, calls: mcpCalls })
  check('首次同步后写入 refsVersion=100 游标', store.project.zoteroSync.incremental.refsVersion === 100, store.project.zoteroSync)
  check('zoteroTree 2 个集合已保存', store.project.zoteroTree.length === 2)

  const callsBefore = { ...mcpCalls }
  const r2 = await syncRefs(store, zotero, store.project)
  check('无改动第二次同步走增量快路径：不再调用 get_collection_items', r2.incremental === true && mcpCalls.items === callsBefore.items, { before: callsBefore, after: mcpCalls })
  check('增量快路径返回 unchanged = 文献数、集合树刷新仍正常', r2.changes.unchanged === 2 && r2.refs.length === 2 && mcpCalls.collections === callsBefore.collections + 1 && store.logs.some(l => l.incremental === true))

  // 书目条目变化（改标题）→ 本地事件 v101 + 假 MCP 数据同步变化
  local.version = 101
  local.events.push({ version: 101, item: { key: 'A', version: 101, data: { itemType: 'journalArticle', collections: ['C1'], title: '新标题' } } })
  mcpItems = { ...mcpItems, A: { ...mcpItems.A, title: '新标题' } }
  const r3 = await syncRefs(store, zotero, store.project)
  check('书目条目变化回到全量：updated 含 title 并推进游标到 101', !r3.incremental && r3.changes.updated.length === 1 && r3.changes.updated[0].fields.includes('title') && store.project.zoteroSync.incremental.refsVersion === 101, { ch: r3.changes.updated.slice(0, 2), cur: store.project.zoteroSync })
  check('标题已写入 refs', store.refs.find(r => r.key === 'A').title === '新标题')

  // 附件变化（v102）
  local.version = 102
  local.events.push({ version: 102, item: { key: 'ATT1', version: 102, data: { itemType: 'attachment', parentItem: 'A', title: 'a2.pdf', contentType: 'application/pdf', size: 99 } } })
  mcpItems = { ...mcpItems, A: { ...mcpItems.A, attachments: [{ key: 'ATT1', title: 'a2.pdf', filename: 'a2.pdf', contentType: 'application/pdf', size: 99 }] } }
  const r4 = await syncRefs(store, zotero, store.project)
  check('附件变化回到全量：attachments 有变化并推进游标', !r4.incremental && r4.changes.attachments.length >= 1 && store.project.zoteroSync.incremental.refsVersion === 102, r4.changes.attachments.slice(0, 2))

  // 批注变化（v103）不影响文献池 → 增量快路径
  local.version = 103
  local.events.push({ version: 103, item: { key: 'ANN1', version: 103, data: { itemType: 'annotation', parentItem: 'ATT1', annotationText: '高亮' } } })
  const beforeAnn = mcpCalls.items
  const r5 = await syncRefs(store, zotero, store.project)
  check('批注变化不触发文献池全量（增量快路径）', r5.incremental === true && mcpCalls.items === beforeAnn, { inc: r5.incremental, before: beforeAnn, after: mcpCalls.items })
}

// ── 批注检查增量 ────────────────────────────────────────────────────────────
{
  const znote = {
    id: 'n1', title: '旧笔记', content: '旧内容', tags: [],
    source: { kind: 'zotero-annotation', itemKey: 'A', annotationId: 'ANN1', page: 3, color: '#ffd400' },
  }
  store.notes = [znote]
  store.project.zoteroSync.incremental.notesVersion = 103

  const beforeAnn = mcpCalls.annotations
  const c1 = await checkZoteroSync(store, zotero, store.project)
  check('无新改动：批注检查走增量快路径且不调用 get_annotations', c1.incremental === true && c1.unchanged === 1 && c1.checked === 1 && mcpCalls.annotations === beforeAnn, { c1, beforeAnn, after: mcpCalls.annotations })
  check('增量快路径后 notesVersion 推进到 103', store.project.zoteroSync.incremental.notesVersion === 103)

  // 新批注改动 v104 → 必须回到全量检查（getAnnotations 被调用）
  local.version = 104
  local.events.push({ version: 104, item: { key: 'ANN2', version: 104, data: { itemType: 'annotation', parentItem: 'ATT1', annotationText: '新批注' } } })
  const beforeAnn2 = mcpCalls.annotations
  const c2 = await checkZoteroSync(store, zotero, store.project)
  check('批注有改动：走全量检查（调用 get_annotations）', !c2.incremental && mcpCalls.annotations === beforeAnn2 + 1, { inc: c2.incremental, before: beforeAnn2, after: mcpCalls.annotations })
  check('旧批注在 Zotero 已找不到 → deleted 有 1 条，且不推进游标', c2.deleted.length === 1 && store.project.zoteroSync.incremental.notesVersion === 103, { del: c2.deleted.length, ver: store.project.zoteroSync.incremental.notesVersion })
}

// ── 只勾选部分笔记更新后，未勾选的差异不能被增量游标跳过 ────────────────────
{
  local.version = 105
  local.events.push({ version: 105, item: { key: 'ANN3', version: 105, data: { itemType: 'annotation', parentItem: 'ATT1', annotationText: '另一条高亮' } } })
  store.notes = [
    { id: 'nA', title: '新标题 · p.3 · 批注', content: '旧的 A', tags: [], sourceTags: [], source: { kind: 'zotero-annotation', itemKey: 'A', annotationId: 'A1', annotationType: 'highlight', page: 3, color: '#ffd400' } },
    { id: 'nB', title: '新标题 · p.3 · 批注', content: '旧的 B', tags: [], sourceTags: [], source: { kind: 'zotero-annotation', itemKey: 'A', annotationId: 'A2', annotationType: 'highlight', page: 3, color: '#ffd400' } },
  ]
  zotero.getAnnotations = async () => [
    { id: 'A1', type: 'highlight', content: '新的 A', page: 3, color: '#ffd400' },
    { id: 'A2', type: 'highlight', content: '新的 B', page: 3, color: '#ffd400' },
  ]
  const before = await checkZoteroSync(store, zotero, store.project)
  check('两条笔记都有待更新改动', before.changed.map(r => r.noteId).sort().join(',') === 'nA,nB', before.changed.map(r => r.noteId))
  const ap = await applyZoteroSync(store, zotero, store.project, { noteIds: ['nA'] })
  check('只更新勾选的一条', ap.updated === 1 && ap.skipped === 0, ap)
  check('部分更新后不推进批注增量游标', store.project.zoteroSync.incremental.notesVersion === 103, store.project.zoteroSync.incremental)
  const after = await checkZoteroSync(store, zotero, store.project)
  check('未勾选的 nB 仍出现在改动列表（不被增量快路径隐藏）', !after.incremental && after.changed.length === 1 && after.changed[0].noteId === 'nB', { inc: after.incremental, changed: after.changed.map(r => r.noteId) })
}

server.close()
console.log(`\nzotero incremental ok（${passed} 项）`)
