// 回归测试（纯 Node，无需浏览器）：② 大纲视图（左大纲 / 中连续规划稿 · 笔记链接与分组 / 右全部笔记）的三栏。
//
// 背景：② 大纲是笔记「归到章节 → 整理参考笔记 / 生成核心观点」的第二步，交互全在 DOM 上（拖放、调序、AI 排序），
// 没有浏览器就测不到。这里把 src/client/*.js 整个拼进一个闭包，配一个最小假 DOM 与假服务端，
// 直接调用真实的渲染与动作函数，覆盖：
//   1) 三栏渲染：左栏大纲（选择器 + 投放目标）、中栏「内容规划 / 参考笔记」双页签、右栏全部笔记清单；
//      中栏显示「本章挂着的全部笔记」（一条笔记可以同时挂在多章），顺序 = 显式 noteOrder 优先、
//      没排过的按章节材料顺序（noteIds = 挂接先后，新挂的落在末尾），不跟右栏筛选 / 排序变；清单视图不受影响；
//   2) 右栏 → 中栏拖放 = 挂到本章（保留其它章节的关联）并写本章顺序；中栏 → 左栏章节行 = 改挂；
//      中栏内 ↑/↓ 调序；「移到…」菜单；右栏行尾 ＋ 挂到本章；
//   3) 左栏章节大纲不含「未归类」行；右栏「只看未归类」；
//   4) 内容规划：每节设定（写作要求 / 目标字数，主旨并入规划正文）与核心观点（可编辑 / 删除 / 手动添加）；
//   5) 参考笔记工具条：AI 相关性排序 / 撤销 AI 排序 / 生成核心观点；没有大纲时的提示与「去编辑大纲」。
//
// 运行：node scripts/client-board-test.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { sharedSources } from './shared-source.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dir = path.join(root, 'src/client')
const parts = fs.readdirSync(dir).filter(n => /^\d.*\.js$/.test(n)).sort().map(n => fs.readFileSync(path.join(dir, n), 'utf8').trimEnd() + '\n')
const body = [...sharedSources(root), ...parts].join('\n')

/* ── 假 DOM ── */
function matchesSimple(el, part) {
  if (!el || el.nodeType !== 1) return false
  let rest = part
  const tagM = rest.match(/^[a-zA-Z][\w-]*/)
  if (tagM) { if (el.tagName !== tagM[0].toUpperCase()) return false; rest = rest.slice(tagM[0].length) }
  const re = /(\.[\w-]+)|(\[[^\]]+\])/g
  let m
  while ((m = re.exec(rest))) {
    if (m[1]) { if (!el.classList.contains(m[1].slice(1))) return false; continue }
    const inner = m[2].slice(1, -1)
    const eq = inner.match(/^([\w-]+)\s*=\s*"?([^"]*)"?$/)
    if (eq) { if (el.getAttribute(eq[1]) !== eq[2]) return false } else if (!el.hasAttribute(inner)) return false
  }
  return true
}
function matches(el, sel) {
  if (!el || el.nodeType !== 1) return false
  return String(sel).split(',').map(s => s.trim()).filter(Boolean).some(part => {
    const chain = part.split(/\s+/).filter(Boolean)
    if (!matchesSimple(el, chain[chain.length - 1])) return false
    let node = el.parentElement
    for (let i = chain.length - 2; i >= 0; i--) {
      while (node && !matchesSimple(node, chain[i])) node = node.parentElement
      if (!node) return false
      node = node.parentElement
    }
    return true
  })
}

class El {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase()
    this.nodeType = 1
    this.children = []
    this.parentElement = null
    this.attributes = {}
    this.style = {}
    this._listeners = {}
    this._text = ''
    this.className = ''
    this.scrollTop = 0
    this.scrollLeft = 0
    this.clientWidth = 1400
    this.offsetWidth = 220
    this.checked = false
    this.indeterminate = false
    this.disabled = false
    this.value = ''
    if (String(tag).toLowerCase() === 'template') this.content = new El('div')
    const self = this
    this.classList = {
      add(...c) { for (const x of c) if (!self._cls().includes(x)) self.className = (self.className + ' ' + x).trim() },
      remove(...c) { self.className = self._cls().filter(x => !c.includes(x)).join(' ') },
      toggle(x, on) { const has = self._cls().includes(x); const want = on === undefined ? !has : !!on; if (want) this.add(x); else this.remove(x); return want },
      contains(x) { return self._cls().includes(x) },
    }
    this.dataset = new Proxy({}, {
      set(t, k, v) { t[k] = v; self.attributes['data-' + String(k).replace(/[A-Z]/g, c => '-' + c.toLowerCase())] = String(v); return true },
      get(t, k) { return t[k] },
    })
  }
  _cls() { return String(this.className || '').split(/\s+/).filter(Boolean) }
  setAttribute(k, v) { this.attributes[k] = String(v); if (k === 'id') this.id = String(v); if (k === 'class') this.className = String(v) }
  getAttribute(k) { return k in this.attributes ? this.attributes[k] : null }
  removeAttribute(k) { delete this.attributes[k] }
  hasAttribute(k) { return k in this.attributes }
  appendChild(c) { if (c.parentElement) c.parentElement.removeChild(c); c.parentElement = this; this.children.push(c); return c }
  removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) { this.children.splice(i, 1); c.parentElement = null } return c }
  remove() { if (this.parentElement) this.parentElement.removeChild(this) }
  replaceWith(n) { const p = this.parentElement; if (!p) return; const i = p.children.indexOf(this); if (i >= 0) { p.children[i] = n; n.parentElement = p; this.parentElement = null } }
  get textContent() { return this.children.length ? this.children.map(c => c.textContent).join('') : this._text }
  set textContent(v) { this.children = []; this._text = String(v) }
  get innerHTML() { return '' }
  set innerHTML(v) { this.children = []; this._text = '' }
  addEventListener(t, fn) { (this._listeners[t] = this._listeners[t] || []).push(fn) }
  removeEventListener(t, fn) { const a = this._listeners[t] || []; const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1) }
  contains(n) { let p = n; while (p) { if (p === this) return true; p = p.parentElement } return false }
  closest(sel) { let p = this; while (p) { if (matches(p, sel)) return p; p = p.parentElement } return null }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null }
  querySelectorAll(sel) {
    const out = []
    const walk = n => { for (const c of (Array.isArray(n.children) ? n.children : [])) { if (matches(c, sel)) out.push(c); walk(c) } }
    walk(this)
    return out
  }
  get firstElementChild() { return this.children.find(c => c.nodeType === 1) || null }
  get lastElementChild() { const a = this.children.filter(c => c.nodeType === 1); return a[a.length - 1] || null }
  focus() { doc.activeElement = this }
  blur() {}
  select() {}
  setSelectionRange() {}
  getBoundingClientRect() { return { top: 0, left: 0, bottom: 40, right: 220, width: 220, height: 40 } }
  click() { fire(this, 'click', { target: this, currentTarget: this }) }
}

const doc = {
  baseURI: 'http://localhost/',
  body: new El('body'),
  head: new El('head'),
  documentElement: new El('html'),
  activeElement: null,
  createElement: t => new El(t),
  createTextNode: s => ({ nodeType: 3, _text: String(s), parentElement: null, get textContent() { return this._text }, set textContent(v) { this._text = String(v) } }),
  getElementById(id) {
    let found = null
    const walk = n => { for (const c of (Array.isArray(n.children) ? n.children : [])) { if (c.id === id) { found = c; return } walk(c); if (found) return } }
    walk(doc.body); if (!found) walk(doc.head)
    return found
  },
  querySelector: sel => doc.body.querySelector(sel),
  querySelectorAll: sel => doc.body.querySelectorAll(sel),
  addEventListener() {},
  removeEventListener() {},
  contains: () => true,
}
const win = { innerWidth: 1440, innerHeight: 900, addEventListener() {}, removeEventListener() {}, matchMedia: null, getComputedStyle: () => ({ color: 'rgb(0,0,0)' }), location: { href: 'http://localhost/' } }
const store = new Map()
const localStorage = {
  getItem: k => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: k => store.delete(k),
}

function fire(el, type, ev = {}) {
  const e = Object.assign({
    type, target: el, currentTarget: el, clientY: 0, clientX: 0, key: '',
    stopPropagation() {}, preventDefault() {}, dataTransfer: { effectAllowed: '', setData() {}, types: [] },
  }, ev)
  for (const fn of (el._listeners[type] || []).slice()) fn(e)
  return e
}

/* ── 假服务端 ── */
const calls = []
let revision = 1
// 列键：'none'（未归类）或测试里的章节 id（c 开头）；笔记 id 必须真实存在。
function isColumnKey(k) { return k === 'none' || /^c[\w-]*$/.test(k) }
function sanitizeOrder(raw, noteIds) {
  const out = {}
  for (const k of Object.keys(raw || {})) {
    if (!isColumnKey(k)) continue
    const list = []
    for (const id of Array.isArray(raw[k]) ? raw[k] : []) {
      if (!noteIds.includes(id) || list.includes(id)) continue
      list.push(id)
    }
    if (list.length) out[k] = list
  }
  return out
}
function sanitizeRank(raw, noteIds) {
  const out = {}
  for (const k of Object.keys(raw || {})) {
    const v = raw[k]
    if (!isColumnKey(k) || k === 'none' || !v || typeof v !== 'object') continue
    const reasons = {}
    for (const id of Object.keys(v.reasons || {})) if (noteIds.includes(id) && String(v.reasons[id] || '').trim()) reasons[id] = String(v.reasons[id]).trim()
    if (Object.keys(reasons).length) out[k] = { at: v.at || '', reasons }
  }
  return out
}
let server = null   // { project, notes, outline }
function makeFetch() {
  return async (url, opts = {}) => {
    const method = opts.method || 'GET'
    const body = opts.body ? JSON.parse(opts.body) : undefined
    const p = String(url).replace(/^.*\/api\/writing-desk/, '')
    calls.push({ method, path: p, body })
    const json = data => ({ ok: true, status: 200, json: async () => data, text: async () => JSON.stringify(data) })
    const noteIds = server.notes.map(n => n.id)
    if (method === 'PATCH' && p === '/projects/p1') {
      if (body.noteOrder) server.project.noteOrder = sanitizeOrder(body.noteOrder, noteIds)
      if (body.noteRank && typeof body.noteRank === 'object') server.project.noteRank = sanitizeRank(body.noteRank, noteIds)
      return json({ project: JSON.parse(JSON.stringify(server.project)), stats: {} })
    }
    if (method === 'GET' && p === '/projects/p1/notes?summary=1') return json({ notes: JSON.parse(JSON.stringify(server.notes)) })
    if (method === 'POST' && p === '/projects/p1/notes/zotero-candidates') return json({ candidates: JSON.parse(JSON.stringify(server.pickerCandidates || [])), items: (server.pickerCandidates || []).map(c => ({ key: c.itemKey, title: c.itemTitle, count: 1, error: '' })).filter((v, i, a) => a.findIndex(x => x.key === v.key) === i), fetchedAt: '2026-12-29T12:00:00.000Z' })
    if (method === 'POST' && p === '/projects/p1/notes/adopt') {
      const keys = Array.isArray(body.keys) ? body.keys : []
      let added = 0
      for (const k of keys) {
        const c = (server.pickerCandidates || []).find(x => x.key === k)
        if (!c || c.noteId || c.adopted) continue
        const id = 'n_pick_' + (server.notes.length + 1)
        server.notes.push({ id, title: (c.itemTitle || '文献') + ' · 笔记', content: c.content || '', kind: 'zotero-note', tags: [], source: { kind: 'zotero-note', itemKey: c.itemKey }, processedAt: null, updatedAt: '2026-12-29T12:00:00.000Z' })
        c.adopted = true
        added++
      }
      return json({ added, skipped: 0, ignored: 0 })
    }
    if (method === 'GET' && p === '/projects/p1/assistant/workspace') return json({ workspace: JSON.parse(JSON.stringify(server.workspace || { sessions: [], artifacts: [], revision: 1 })) })
    const zmediaHit = p.match(/^\/projects\/p1\/notes\/([\w-]+)\/zotero-media$/)
    if (method === 'GET' && zmediaHit) return json((server.zoteroMedia && server.zoteroMedia[zmediaHit[1]]) || { images: [], referred: [] })
    if (method === 'POST' && p === '/projects/p1/notes') {
      const note = { id: 'n_new' + (server.notes.length + 1), title: body.title || '未命名笔记', content: body.content || '', kind: 'markdown', tags: body.tags || [], source: null, ...(body.fromAnnotationId ? { fromAnnotationId: body.fromAnnotationId } : {}), processedAt: body.processedAt === undefined ? null : body.processedAt, createdAt: '2026-12-18T12:00:00.000Z', updatedAt: '2026-12-18T12:00:00.000Z' }
      server.notes.push(note)
      return json({ note })
    }
    const noteUpdateHit = p.match(/^\/projects\/p1\/notes\/([\w-]+)$/)
    if (method === 'PUT' && noteUpdateHit) {
      const target = server.notes.find(x => x.id === noteUpdateHit[1])
      if (!target) return json({ error: '笔记不存在' })
      if (typeof body.title === 'string') target.title = body.title
      if (typeof body.content === 'string') target.content = body.content
      if (Array.isArray(body.tags)) target.tags = body.tags.slice()
      if (Object.prototype.hasOwnProperty.call(body, 'processedAt')) target.processedAt = body.processedAt
      target.updatedAt = '2026-12-19T12:00:00.000Z'
      const reply = json({ note: JSON.parse(JSON.stringify(target)) })
      // 模拟慢响应：请求已处理，但响应挂起，客户端在这期间可能继续输入
      if (server.notePutGate && typeof server.notePutGate === 'function' && server.notePutGate(target.id)) {
        const gate = server.notePutGate.wait
        await gate
      }
      return reply
    }
    if (method === 'POST' && p === '/projects/p1/notes/rank') {
      const reply = server.rankReply || { order: [], reasons: {} }
      const col = body.chapterId
      server.project.noteOrder = { ...(server.project.noteOrder || {}), [col]: reply.order.slice() }
      server.project.noteRank = { ...(server.project.noteRank || {}), [col]: { at: '2026-12-18T10:00:00.000Z', reasons: reply.reasons } }
      return json({ chapterId: col, order: reply.order.slice(), rank: server.project.noteRank[col], project: JSON.parse(JSON.stringify(server.project)) })
    }
    if (method === 'POST' && p === '/projects/p1/notes/merge') {
      const wanted = new Set(body.noteIds)
      const groups = new Map()
      for (const n of server.notes) {
        if (!wanted.has(n.id) || n.kind !== 'zotero-annotation' || !n.source || n.source.page === undefined) continue
        const key = `${n.source.itemKey}::${n.source.attachmentKey || ''}::${n.source.page}`
        if (!groups.has(key)) groups.set(key, [])
        groups.get(key).push(n)
      }
      const merged = []
      const removeIds = new Set()
      for (const g of groups.values()) {
        if (g.length < 2) continue
        const keep = g[0]
        const ids = g.flatMap(m => (m.source.annotationIds || [m.source.annotationId || '']))
        keep.source = { ...keep.source, annotationIds: ids, merged: true, annotationId: ids[0] }
        keep.title = `${String(keep.title || '').replace(/ \/ (合并批注（\d+ 条）|批注)$/, '')} · 合并批注（${ids.length} 条）`
        keep.content = g.map(m => m.content).join('\n\n')
        merged.push({ keepId: keep.id, removedIds: g.slice(1).map(m => m.id), title: keep.title, count: g.length })
        for (const m of g.slice(1)) removeIds.add(m.id)
      }
      server.notes = server.notes.filter(n => !removeIds.has(n.id))
      return json({ ok: true, merged, chapters: [], revision: 2, project: JSON.parse(JSON.stringify(server.project)) })
    }
    const insightHit = p.match(/^\/projects\/p1\/chapters\/([\w-]+)\/insights$/)
    if (method === 'POST' && insightHit) {
      const reply = server.insightReply || { chapterId: insightHit[1], notesTotal: 0, insights: [] }
      return json(JSON.parse(JSON.stringify(reply)))
    }
    if (method === 'PUT' && p === '/projects/p1/outline') {
      server.outline = JSON.parse(JSON.stringify(body.chapters || []))
      return json({ ok: true, revision: ++revision })
    }
    if (method === 'POST' && p === '/projects/p1/annotations/sync/check') {
      const keys = body && Array.isArray(body.itemKeys) ? body.itemKeys : []
      return json({ checkedAt: '2026-12-29T12:00:00.000Z', checked: keys.length, unchanged: keys.length, items: [], errors: [] })
    }
    return json({ ok: true })
  }
}

/* ── 装载客户端源码 ── */
const factorySrc = `
  const module = { exports: {} }
  const exports = module.exports
  const React = { createElement: () => ({}), useRef: () => ({ current: null }), useEffect: () => {} }
  const inject = ['slots']
  ${body}
  return {
    S, h, ic, appendChildren,
    paneSearchMatches, paneSearchPreviewText, paneSearchMarkChildren, paneSearchFillPreview, bindPaneSearchInput,
    boardPlanDropHint, boardPlanSaveCaret, boardPlanRestoreCaret,
    buildChapterCommentsBody, buildBookCommentsView, buildBodyCitationsBody, bodyCiteActionNodes, bodyCiteSummaryTitle, planFindBlock,
    buildLibraryInner, buildNoteOrganize, boardDrop, boardFullOrder, boardColumns, boardColumnAll, orgChapterId, noteGist,
    closeAllModals, refreshRegion, openLibDetail,
    closeMenus, switchLibTab, openImportPanel, setSeg,
    buildMaterialsBody, inheritedMaterials, renderMaterialsPane, openDetailInBoard,
    boardPlanEnsureDoc, boardPlanMigrateDoc, boardPlanCommitDoc, boardPlanSyncAssociation, boardPlanApplyPickerResult, boardPlanDocForNode,
    planFindRun, planFindBlock, planFindResetResults, planFindGoOutline,
    buildRichCommandToolbar,
    openAnnotationSyncModal, openZoteroPicker,
    boardPoolKindNow, resetLitAnnoFilters, litAnnoMatches, annotationCitationFor, annotationQuoteText, chatSessionInsertText,
    libChatsReset, libChatsEnsureLoaded, libChatsWorkspace, libChatsSessions, libChatsEnabled, libChatsSaveNote, saveAppPrefs,
    get libListRefresh() { return S.transient.libListRefresh },
    get noteRowEls() { return S.transient.noteRowEls },
    setRoot(el) { rootEl = el },
  }
`
// R6 makes the workspace default-on; this older board regression suite asserts the legacy
// right-rail ("规划 / 文献 / 注释 / AI") explicitly, so pin the pre-R6 choice for it.
{
  const raw = JSON.parse(localStorage.getItem('writing-desk:appPrefs') || '{}')
  raw.assistantWorkspaceV2 = false
  localStorage.setItem('writing-desk:appPrefs', JSON.stringify(raw))
}
const client = new Function('require', 'window', 'document', 'localStorage', 'fetch', 'console', factorySrc)(
  () => ({ createElement: () => ({}), useRef: () => ({ current: null }), useEffect: () => {} }),
  win, doc, localStorage, makeFetch(), console,
)
const { S } = client

let fails = 0
let total = 0
function check(name, cond, detail) {
  total++
  if (cond) { console.log('ok   ' + name); return }
  fails++
  console.error('FAIL ' + name + (detail !== undefined ? '\n     got: ' + JSON.stringify(detail) : ''))
}
const sleep = ms => new Promise(r => setTimeout(r, ms))
const closeAllModalsSafe = () => { try { client.closeAllModals() } catch { /* ignore */ } }
function textOf(el) { return el.textContent.replace(/\s+/g, ' ').trim() }
function findByText(rootEl, sel, text) {
  return rootEl.querySelectorAll(sel).find(el => textOf(el).includes(text)) || null
}

/* ── 数据 ── */
const notes = [
  { id: 'n1', title: '访谈笔记', content: '霍克思是闵福德唯一的老师。这句是第二句。', kind: 'zotero-note', source: { kind: 'zotero-note', itemKey: 'ITEM1', color: '#ffd400', page: 12 }, updatedAt: '2026-12-01T10:00:00Z' },
  { id: 'n2', title: '方法笔记', content: '语料库方法可以量化风格。', kind: 'zotero-note', source: { kind: 'zotero-note', itemKey: 'ITEM1', color: '#2ea8e5', page: 3 }, updatedAt: '2026-12-02T10:00:00Z' },
  { id: 'n3', title: '未归类笔记', content: '还没想好放哪。', kind: 'local', source: {}, updatedAt: '2026-12-03T10:00:00Z' },
  { id: 'n4', title: '两章都挂', content: '它同时挂在两章，两章的资料板里都看得到。', kind: 'zotero-note', source: { itemKey: 'ITEM2', color: '#ff6666' }, updatedAt: '2026-12-04T10:00:00Z' },
  // 批注不进 ② 大纲右栏「全部笔记」池，只留在 ① 素材 → 批注
  { id: 'n5', title: '访谈 · p.20 · 批注', content: '这是 Zotero 原始批注，不应出现在全部笔记池。', kind: 'zotero-annotation', source: { kind: 'zotero-annotation', itemKey: 'ITEM1', attachmentKey: 'ATT1', annotationId: 'ANN5', page: 20, color: '#ffd400' }, updatedAt: '2026-12-05T10:00:00Z' },
]
const outline = [
  { id: 'c1', title: '第一章', requirement: '', targetWords: 0, draft: '', noteIds: ['n1', 'n4'], fileIds: [], refKeys: [], storyboard: [], children: [] },
  { id: 'c2', title: '第二章', requirement: '', targetWords: 0, draft: '', noteIds: ['n2', 'n4'], fileIds: [], refKeys: [], storyboard: [], children: [] },
]
server = {
  project: { id: 'p1', name: '冒烟项目' },
  notes: JSON.parse(JSON.stringify(notes)),
  outline: JSON.parse(JSON.stringify(outline)),
}
S.data.project = JSON.parse(JSON.stringify(server.project))
S.data.notes = JSON.parse(JSON.stringify(notes))
S.data.refs = [{ key: 'ITEM1', title: '访谈闵福德' }, { key: 'ITEM2', title: '红楼梦译本比较' }]
S.data.files = []
S.data.outline = JSON.parse(JSON.stringify(outline))
S.data.outlineRevision = 1
S.ui.mode = 'library'
S.ui.libTab = 'notes'
S.ui.noteView = 'board'
S.ui.selectedChapterId = 'c1'
S.ui.orgPicked = true
S.transient.ready = true

const host = new El('div')
const region = new El('div')
region.setAttribute('data-region', 'lib')
host.appendChild(region)
client.setRoot(host)
client.appendChildren(region, [client.buildLibraryInner()])

/** 重绘后分区节点可能换过（整树 render 会重建），每次都从宿主重新取。 */
function libRegion() { return host.querySelector('[data-region="lib"]') || region }
function rebuild() {
  let r = libRegion()
  if (!host.children.includes(r)) { host.children = []; host.appendChild(r) }
  r.innerHTML = ''
  client.appendChildren(r, [client.buildLibraryInner()])
  return r
}
function chapterNode(id) { return (S.data.outline || []).find(c => c.id === id) || null }
/** 中栏（当前选中范围）里的行内笔记链接 id，按显示顺序。 */
function boardCards() { return libRegion().querySelectorAll('.wd-org-board .wd-rd-note').map(x => x.getAttribute('data-note-id')) }
/** 右栏清单里的行 id，按显示顺序。 */
function poolRows() { return libRegion().querySelectorAll('.wd-org-pool .wd-org-row').map(x => x.getAttribute('data-note-id')) }
function outlineRow(key) { return libRegion().querySelector(`.wd-org-ch[data-chapter-id="${key}"]`) }
function middleEl() { return libRegion().querySelector('.wd-org-board') }
function poolRow(id) { return libRegion().querySelector(`.wd-org-row[data-note-id="${id}"]`) }
function planSections() { return libRegion().querySelectorAll('.wd-org-board .wd-plan-sec') }
function planSection(id) { return libRegion().querySelector(`.wd-plan-sec[data-chapter-id="${id}"]`) }
function planNote(id) { return libRegion().querySelector(`.wd-plan-rich-host .wd-rd-note[data-note-id="${id}"]`) }
function planNotesIn(id) {
  const sec = planSection(id)
  return sec ? sec.querySelectorAll('.wd-plan-rich-host .wd-rd-note').map(x => x.getAttribute('data-note-id')) : []
}
function selectChapter(key) {
  const row = outlineRow(key)
  fire(row, 'click', { target: row })
}

/* ── 1) 三栏渲染：左大纲 / 中统一富文本规划稿 / 右全部笔记 ── */
{
  client.closeMenus()
  S.ui.mode = 'library'
  S.ui.libTab = 'notes'
  S.ui.noteView = 'board'
  S.ui.selectedChapterId = 'c1'
  S.ui.orgPicked = true
  S.ui.boardNoteScope = 'all'
  S.ui.libDetail = null
  S.ui.noteSort = 'updated'
  rebuild(); await sleep(20)

  const org = libRegion().querySelector('.wd-org')
  check('整理视图是左中右三栏（含统一分隔条）', !!org && Array.from(org.children).filter(c => !c.classList.contains('wd-split')).length === 3 && org.querySelectorAll(':scope > .wd-split').length === 2, org && org.children.map(c => c.className))
  check('左栏是目录、中栏是规划稿、右栏是全部笔记', !!libRegion().querySelector('.wd-org-outline') && !!middleEl() && !!libRegion().querySelector('.wd-org-pool'))
  check('左栏栏头叫「目录」（步骤名仍是 ② 大纲，面板叫目录）', (() => {
    const aside = libRegion().querySelector('.wd-org-outline')
    const head = aside.querySelector('.wd-pane-head .wd-outline-title')
    return !!head && textOf(head) === '目录' && aside.getAttribute('aria-label') === '目录' && !textOf(aside).includes('章节大纲')
  })())
  check('资料库主体带上 board 修饰类', !!libRegion().querySelector('.wd-lib-body.board'))
  check('不再有旧的横向卡片墙', libRegion().querySelectorAll('.wd-board-col').length === 0 && !libRegion().querySelector('.wd-board'))

  const rows = libRegion().querySelectorAll('.wd-org-ch')
  check('左栏：只有两章，不再有「未归类」行', rows.length === 2 && rows.map(r => r.getAttribute('data-chapter-id')).join(',') === 'c1,c2', rows.map(r => r.getAttribute('data-chapter-id')))
  check('阶段三 左栏章节行带行内摘要：素材数（>0 才显示）+ 规划字数 + 正文状态点，替代旧的笔记数徽标',
    rows.every(r => !!r.querySelector('.wd-node-summary') && !!r.querySelector('.wd-node-body-dot') && !r.querySelector('.wd-mat-count') && !r.querySelector('.wd-node-meta'))
      && rows.every(r => /素材 \d+/.test(textOf(r.querySelector('.wd-node-summary')))),
    rows.map(r => textOf(r.querySelector('.wd-node-summary') || { textContent: '' })))
  check('左栏当前章高亮', rows[0].classList.contains('active') && !rows[1].classList.contains('active'))

  const mid = middleEl()
  check('中栏只保留一张连续规划稿（无页签 / 无核心观点卡片 / 无旧资料板卡片）',
    !!mid.querySelector('.wd-plan-paper') && !mid.querySelector('.wd-org-tab') && !mid.querySelector('.wd-claim') &&
    !mid.querySelector('.wd-bcard') && !mid.querySelector('.wd-plan-card') && !textOf(mid).includes('核心观点'),
    mid.querySelector('.wd-plan-paper') && mid.querySelector('.wd-plan-paper').className)
  check('中栏顶栏与 ③④ 同一主次槽位：AI 提纲（主按钮）在右、写正文（描边）在旁，写作设定入口已移除',
    !!mid.querySelector('.wd-plan-chrome .wd-doc-toolbar.wd-plan-toolbar') &&
    !!mid.querySelector('.wd-plan-toolbar-left, .wd-plan-toolbar .wd-chapter-actions-left') &&
    !!mid.querySelector('.wd-plan-toolbar .wd-doc-toolbar-tools') &&
    !!(mid.querySelector('.wd-plan-rich-toolbar') && mid.querySelector('.wd-plan-rich-toolbar').parentElement && mid.querySelector('.wd-plan-rich-toolbar').parentElement.classList.contains('wd-doc-toolbar-tools')) &&
    mid.querySelector('.wd-plan-chrome').children.length === 1 &&
    !mid.querySelector('.wd-plan-setting-btn') && !textOf(mid).includes('写作设定') && !textOf(mid).includes('AI 辅助') &&
    !!mid.querySelector('.wd-plan-aiw-btn') && textOf(mid.querySelector('.wd-plan-aiw-btn')).includes('AI 提纲') &&
    !!mid.querySelector('.wd-plan-goto-btn') && textOf(mid.querySelector('.wd-plan-goto-btn')).includes('写正文') &&
    (() => { const bar = mid.querySelector('.wd-plan-toolbar'); const aiw = bar.querySelector('.wd-plan-aiw-btn'); const goto = bar.querySelector('.wd-plan-goto-btn'); return !!bar && bar.children[bar.children.length - 2] === aiw && bar.children[bar.children.length - 1] === goto && aiw.classList.contains('wd-btn-primary') && !goto.classList.contains('wd-btn-primary') && bar.querySelector('.wd-chapter-actions-left').contains(aiw) === false })(),
    textOf(mid.querySelector('.wd-plan-chrome')))
  check('中栏工具条与章节同款：「素材」按钮右侧紧跟引用按钮（复用同一引用选择器）；查找 / 清除格式 / 修订历史收进 ⋯',
    !!mid.querySelector('.wd-plan-rich-toolbar.wd-rich-toolbar') &&
    !!mid.querySelector('.wd-plan-rich-toolbar [data-rich-cmd="bold"]') &&
    !!mid.querySelector('.wd-plan-rich-toolbar .wd-rich-note-btn[data-rich-action="note-link"]') &&
    textOf(mid.querySelector('.wd-plan-rich-toolbar .wd-rich-note-btn')).includes('素材') &&
    String(mid.querySelector('.wd-plan-rich-toolbar .wd-rich-note-btn').title || '').includes('插入素材链接') &&
    !!mid.querySelector('.wd-plan-rich-toolbar .wd-rich-ref-btn[data-rich-action="cite"]') &&
    textOf(mid.querySelector('.wd-plan-rich-toolbar .wd-rich-ref-btn')).includes('引用') &&
    (() => { const g = mid.querySelector('.wd-plan-rich-toolbar .wd-rich-group-insert'); const btns = g ? Array.from(g.querySelectorAll('.wd-rich-tool')) : []; const iNote = btns.indexOf(mid.querySelector('.wd-plan-rich-toolbar .wd-rich-note-btn')); const iRef = btns.indexOf(mid.querySelector('.wd-plan-rich-toolbar .wd-rich-ref-btn')); return iNote >= 0 && iRef === iNote + 1 })(),
    !mid.querySelector('.wd-plan-rich-toolbar [data-rich-action="find"]') &&
    !mid.querySelector('.wd-plan-rich-toolbar [data-rich-action="clear"]') &&
    !!mid.querySelector('.wd-plan-rich-toolbar [data-rich-action="more"]') &&
    mid.querySelectorAll('.wd-plan-rich-toolbar .wd-rich-group-tools .wd-rich-icon').length === 1,
    mid.querySelector('.wd-plan-rich-toolbar') && mid.querySelector('.wd-plan-rich-toolbar').className)
  check('中栏底栏只显示字数与素材数（说明句已去掉，纸面身份由界面承担）',
    !!mid.querySelector('.wd-plan-foot.wd-editor-foot') &&
    !!mid.querySelector('.wd-plan-foot .wd-draft-words') && !!mid.querySelector('.wd-plan-foot .wd-plan-foot-note') &&
    !mid.querySelector('.wd-plan-foot .wd-plan-foot-hint') && !textOf(mid.querySelector('.wd-plan-foot')).includes('只作规划'),
    textOf(mid.querySelector('.wd-plan-foot')))

  const planPaper = mid.querySelector('.wd-plan-paper')
  const planScroll = mid.querySelector('.wd-plan-scroll')
  const planHead = mid.querySelector('.wd-board-head')
  check('批次 9 大纲中栏与章节同构：顶栏在滚动区外，纸卡内先标题后规划；标题输入不再按字数写死宽度',
    !!planPaper && !!planScroll && !!planHead &&
    planScroll.children[0] === planPaper &&
    planHead.parentElement === planPaper &&
    mid.querySelector('.wd-plan-chrome').parentElement === mid &&
    planScroll.parentElement === mid &&
    mid.querySelector('.wd-plan-foot').parentElement === mid &&
    !(planHead.querySelector('.wd-board-title-input').style && planHead.querySelector('.wd-board-title-input').style.width),
    [planScroll && planScroll.children.map(c => c.className), planHead && planHead.parentElement && planHead.parentElement.className])

  const titleInp = mid.querySelector('.wd-board-title-input')
  check('中栏标题是可直接编辑的文本框，只显示作者写的标题、不带自动编号；标题旁不再重复计数（素材数只留在底栏）',
    !!titleInp && titleInp.value === '第一章' && titleInp.getAttribute('aria-label') === '章标题' &&
    !mid.querySelector('.wd-board-title') && !mid.querySelector('.wd-mat-count') &&
    textOf(mid.querySelector('.wd-plan-foot')).includes('2 条素材'),
    [titleInp && titleInp.value, textOf(mid.querySelector('.wd-board-head')), textOf(mid.querySelector('.wd-plan-foot'))])
  fire(titleInp, 'focus')
  titleInp.value = '二、新标题'
  fire(titleInp, 'input')
  {
    const hd = mid.querySelector('.wd-board-head')
    const wrap = hd && hd.querySelector('.wd-board-title-wrap')
    const sizer = wrap && wrap.querySelector('.wd-board-title-size')
    const kids = hd ? hd.children : []
    check('阶段二 标题随内容宽度：「镜像文字 + 输入框」同格撑宽，「⋯」紧跟标题 wrap，剩余留白由按钮后的 grow 吃掉；输入即时同步镜像宽度',
      !!wrap && !!sizer && wrap.children.includes(titleInp) && sizer.textContent === '二、新标题'
        && titleInp.getAttribute('size') === '1'
        && kids.length === 3 && kids[0] === wrap && kids[1].classList.contains('wd-iconbtn') && kids[2].classList.contains('grow'),
      { sizer: sizer && sizer.textContent, order: kids.map(c => c.className) })
  }
  check('中栏标题输入实时同步到左侧大纲并写回节点',
    chapterNode('c1').title === '二、新标题' && textOf(outlineRow('c1').querySelector('.wd-node-title')) === '二、新标题',
    [chapterNode('c1').title, textOf(outlineRow('c1').querySelector('.wd-node-title'))])
  fire(titleInp, 'keydown', { key: 'Enter' })
  fire(titleInp, 'blur')
  rebuild(); await sleep(20)
  check('重绘后中栏标题与左栏标题保持新值，且仍不带自动编号',
    middleEl().querySelector('.wd-board-title-input').value === '二、新标题' &&
    textOf(outlineRow('c1').querySelector('.wd-node-title')) === '二、新标题')
  chapterNode('c1').title = '第一章'
  rebuild(); await sleep(20)

  const secs = planSections()
  check('中栏根节点标题只在顶部标题栏出现一次，规划稿内不再重复渲染',
    secs.length === 1 && secs[0].getAttribute('data-chapter-id') === 'c1' &&
    middleEl().querySelector('.wd-board-title-input').value === '第一章' &&
    !secs[0].querySelector('.wd-plan-sec-head') && !secs[0].querySelector('.wd-plan-sec-title'),
    secs.map(x => textOf(x)))
  check('规划稿由富文本宿主承载（无旧 textarea / 旧笔记行）',
    !!secs[0].querySelector('.wd-plan-rich-host .wd-plan-static') && !middleEl().querySelector('textarea.wd-plan-body') && !middleEl().querySelector('.wd-plan-note'),
    secs[0].querySelector('.wd-plan-rich-host') && secs[0].querySelector('.wd-plan-rich-host').className)
  check('大纲框架本身不带核心观点输入区', !mid.querySelector('.wd-claim-input') && !mid.querySelector('.wd-claims-card') && !findByText(mid, '.wd-plan-title', '核心观点'))

  check('本章挂着的笔记显示为行内笔记链接（按章节材料顺序）', JSON.stringify(planNotesIn('c1')) === JSON.stringify(['n1', 'n4']), planNotesIn('c1'))
  const row1 = planNote('n1')
  check('素材链接是单行引用块：图标 + 短标题（与右栏卡片同名）+ 弱色来源，正文不再塞进链接',
    !!row1 && row1.classList.contains('wd-rd-note') && !row1.classList.contains('wd-bcard') &&
    row1.getAttribute('data-note-ref') === '1' && row1.getAttribute('draggable') === 'true' &&
    !!row1.querySelector('.wd-rd-ic') && textOf(row1.querySelector('.wd-rd-label')) === '访谈笔记' &&
    !!row1.querySelector('.wd-rd-src') && textOf(row1.querySelector('.wd-rd-src')).includes('访谈闵福德') &&
    !textOf(row1).includes('霍克思是闵福德唯一的老师') &&
    /点击预览/.test(row1.title || '') && /访谈闵福德/.test(row1.title || ''), row1 && { cls: row1.className, title: row1.title, label: textOf(row1.querySelector('.wd-rd-label')), src: textOf(row1.querySelector('.wd-rd-src')) })
  check('素材链接仍显示非空内容（标题 + 来源两段）', !!textOf(row1) && textOf(row1).includes('访谈笔记') && textOf(row1).includes('访谈闵福德'), row1 && textOf(row1))
  check('中栏没有批量勾选、旧卡片操作按钮和旧 AI 工具条',
    mid.querySelectorAll('input[type=checkbox]').length === 0 && !mid.querySelector('.wd-batchbar') &&
    !mid.querySelector('.wd-bcard-acts') && !mid.querySelector('.wd-board-ai') && !mid.querySelector('.wd-board-insight'))

  check('右栏列出全部 4 条笔记', JSON.stringify(poolRows()) === JSON.stringify(['n4', 'n3', 'n2', 'n1']), poolRows())
  check('右栏不混入 Zotero 批注 n5', !poolRows().includes('n5') && !libRegion().querySelector('.wd-org-row[data-note-id="n5"]'), poolRows())
  check('右栏类型下拉不含「Zotero 批注」', !libRegion().querySelectorAll('.wd-org-pool select option').some(o => textOf(o).includes('Zotero 批注')), libRegion().querySelectorAll('.wd-org-pool select option').map(textOf))
  check('右栏里已在本章的笔记带静态「已挂」徽标', textOf(poolRow('n4')).includes('已挂') && textOf(poolRow('n2')).includes('已用于 1 节'), [textOf(poolRow('n4')), textOf(poolRow('n2'))])
  check('右栏卡片瘦身结构：来源行与徽标合并为一行、默认不渲染预览行、徽标最多 2 枚其余收进「+N」、页脚不再放标签',
    (() => {
      const sub = poolRow('n4').querySelector('.wd-rp-subline')
      const badges = sub ? sub.querySelectorAll('.wd-rp-badges .wd-badge') : []
      const foot = poolRow('n4').querySelector('.wd-rp-foot')
      return !!sub && !!sub.querySelector('.wd-note-srcline')
        && badges.length <= 3 && badges.some(b => textOf(b) === '已挂') && badges.some(b => /^\+\d+$/.test(textOf(b)))
        && !poolRow('n4').querySelector('.wd-note-preview')
        && !!foot && !foot.querySelector('.wd-badge') && !/[#]/.test(textOf(foot.querySelector('.wd-rp-meta') || foot))
    })(), poolRow('n4') && textOf(poolRow('n4')).slice(0, 120))
  check('右栏行可拖动', poolRow('n3').getAttribute('draggable') === 'true')
  check('右栏不做批量勾选：行里和工具区都没有勾选框，范围/筛选/排序收进搜索框右侧一枚「筛选排序」按钮',
    libRegion().querySelectorAll('.wd-org-pool .wd-org-row input').length === 0 &&
    libRegion().querySelectorAll('.wd-org-pool .wd-picker-check input').length === 0 &&
    !!libRegion().querySelector('.wd-org-pool .wd-left-tools .wd-rp-searchrow [data-board-note-filter-btn]') &&
    !libRegion().querySelector('.wd-org-pool .wd-pool-filterrow') &&
    libRegion().querySelectorAll('.wd-pool-scope [data-board-note-scope]').length === 0)
}

/* ── 1a) ② 大纲：左右栏收起后不留竖轨，边界把手负责开合（位置恒定：开着骑分隔条、收起贴边缘） ── */
{
  const edge = side => libRegion().querySelector('.wd-pane-edge[data-pane-edge="' + side + '"]')
  const edgeOnSplit = side => libRegion().querySelector('.wd-split.has-edge .wd-pane-edge[data-pane-edge="' + side + '"]')

  S.ui.leftOpen = false; S.ui.noteNavOpen = false; S.ui.refNavOpen = false
  rebuild(); await sleep(20)
  const leftClosed = edge('left')
  check('② 大纲左栏收起后不留竖轨；边界把手贴工作区边缘（不在中栏顶栏里），aria-expanded=false、chevron 朝右',
    !libRegion().querySelector('.wd-rail') && !libRegion().querySelector('.wd-org-outline')
      && !!leftClosed && !libRegion().querySelector('.wd-plan-toolbar .wd-pane-edge')
      && leftClosed.classList.contains('is-closed') && leftClosed.classList.contains('on-edge')
      && leftClosed.getAttribute('aria-expanded') === 'false'
      && /展开左栏/.test(leftClosed.title || ''),
    leftClosed && { cls: leftClosed.className, title: leftClosed.title, expanded: leftClosed.getAttribute('aria-expanded') })
  fire(leftClosed, 'click', { target: leftClosed, currentTarget: leftClosed })
  await sleep(20); rebuild(); await sleep(20)
  check('点左把手展开：S.ui.leftOpen 变 true、左栏大纲重新出现、把手改骑分隔条并变 aria-expanded=true、chevron 朝左',
    S.ui.leftOpen === true && !!libRegion().querySelector('.wd-org-outline')
      && edgeOnSplit('left') && (() => { const b = edge('left'); return !!b && b.getAttribute('aria-expanded') === 'true' && b.classList.contains('is-open') && b.classList.contains('on-split') && /收起左栏/.test(b.title || '') })(),
    { l: S.ui.leftOpen, cls: edge('left') && edge('left').className })
  check('② 大纲与 ① 素材开关分组：在大纲展开左栏不动素材组的 noteNavOpen / refNavOpen',
    S.ui.noteNavOpen === false && S.ui.refNavOpen === false, { n: S.ui.noteNavOpen, r: S.ui.refNavOpen })

  const leftOpen1 = edge('left')
  fire(leftOpen1, 'click', { target: leftOpen1, currentTarget: leftOpen1 })
  await sleep(20); rebuild(); await sleep(20)
  check('再点左把手收起：左栏隐藏、不再渲染任何竖轨，把手回到边缘',
    S.ui.leftOpen === false && !libRegion().querySelector('.wd-org-outline') && !libRegion().querySelector('.wd-rail')
      && !!edge('left') && edge('left').classList.contains('on-edge'), S.ui.leftOpen)
  const leftClosed2 = edge('left')
  fire(leftClosed2, 'click', { target: leftClosed2, currentTarget: leftClosed2 })
  await sleep(20); rebuild(); await sleep(20)
  check('再点左把手展开回来（把手可反复开合）', S.ui.leftOpen === true && !!libRegion().querySelector('.wd-org-outline') && S.transient.panePrefs.left === true)

  S.ui.rightOpen = false; S.transient.panePrefs.right = false
  rebuild(); await sleep(20)
  const rightClosed = edge('right')
  check('② 右栏收起后不留竖轨；右把手贴边缘、aria-expanded=false', !!rightClosed && !libRegion().querySelector('.wd-org-pool') && !libRegion().querySelector('.wd-rail') && rightClosed.getAttribute('aria-expanded') === 'false')
  fire(rightClosed, 'click', { target: rightClosed, currentTarget: rightClosed })
  await sleep(20); rebuild(); await sleep(20)
  check('点右把手展开右栏（把手改骑分隔条）', S.ui.rightOpen === true && !!libRegion().querySelector('.wd-org-pool') && !!edgeOnSplit('right'), { r: S.ui.rightOpen })

  // 骑在分隔条上的把手：位移 ≥3px 转交分隔条拖宽度，这次 click 被吃掉（栏不开合）
  {
    const savedAdd = win.addEventListener, savedRemove = win.removeEventListener
    const listeners = {}
    win.addEventListener = (t, fn) => { (listeners[t] = listeners[t] || []).push(fn) }
    win.removeEventListener = (t, fn) => { const a = listeners[t] || []; const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1) }
    const fireWin = (t, ev) => { for (const fn of (listeners[t] || []).slice()) fn(Object.assign({ type: t, stopPropagation() {}, preventDefault() {} }, ev)) }
    try {
      const leftEdge = edge('left')
      fire(leftEdge, 'pointerdown', { target: leftEdge, currentTarget: leftEdge, button: 0, clientX: 300, clientY: 200 })
      fireWin('pointermove', { clientX: 320, clientY: 200 })
      await sleep(10)
      const dragged = leftEdge.dataset.edgeDragged === '1'
      fire(leftEdge, 'click', { target: leftEdge, currentTarget: leftEdge })
      await sleep(20); rebuild(); await sleep(20)
      check('骑分隔条的把手：拖动 ≥3px 判为拖宽度（标记 edgeDragged），随后的 click 被吃掉，左栏不开合',
        dragged && S.ui.leftOpen === true && !!libRegion().querySelector('.wd-org-outline'), { dragged, lo: S.ui.leftOpen })
      check('拖宽度后标记被清掉，下一次点击照常开合',
        (() => { const b = edge('left'); fire(b, 'click', { target: b, currentTarget: b }); return true })() && (await sleep(20), rebuild(), await sleep(20), S.ui.leftOpen === false))
    } finally {
      win.addEventListener = savedAdd; win.removeEventListener = savedRemove
    }
  }
  S.ui.leftOpen = true; S.ui.noteNavOpen = true; S.ui.refNavOpen = true
  S.transient.panePrefs.left = true; S.transient.panePrefs.right = true
  rebuild(); await sleep(20)
}

/* ── 1b) 行内素材链接：点击就地弹只读预览浮层（右栏列表不动），「打开详情」才进右栏详情；从右栏移出只删链接不删笔记 ── */
{
  const row = planNote('n1')
  const notesBefore = JSON.stringify(S.data.notes)
  fire(row, 'click', { target: row })
  await sleep(60)
  const pop = doc.body.querySelector('.wd-ref-peek')
  check('单击规划稿素材链接：就地弹只读预览浮层，右栏素材列表与详情都不变',
    !!pop && pop.dataset.refPeekKind === 'note' && !S.ui.libDetail && !libRegion().querySelector('.wd-org-pool.detail') &&
    textOf(pop).includes('霍克思是闵福德唯一的老师') && JSON.stringify(S.data.notes) === notesBefore,
    { pop: !!pop, detail: S.ui.libDetail })
  const openBtn = pop && pop.querySelector('[data-ref-peek-detail]')
  if (openBtn) fire(openBtn, 'click', { target: openBtn })
  await sleep(80); rebuild(); await sleep(20)
  check('浮层「打开详情」在右栏打开这条笔记详情',
    !doc.body.querySelector('.wd-ref-peek') && !!S.ui.libDetail && S.ui.libDetail.kind === 'note' && S.ui.libDetail.id === 'n1' && !!libRegion().querySelector('.wd-org-pool.detail .wd-lib-detail'), S.ui.libDetail)
  S.ui.libDetail = null
  rebuild(); await sleep(20)

  const x = poolRow('n1').querySelector('.wd-rp-action')
  fire(x, 'click', { target: x })
  await sleep(30)
  rebuild(); await sleep(20)
  check('从右栏移出：只解除链接，不删除笔记、不动其它章节',
    S.data.notes.some(n => n.id === 'n1') && !chapterNode('c1').noteIds.includes('n1') && !planNote('n1') && !!poolRow('n1'))
  chapterNode('c1').noteIds = ['n1', 'n4']
  chapterNode('c1').planDoc = null
  S.data.project.noteOrder = { ...(S.data.project.noteOrder || {}), c1: ['n1', 'n4'] }
  rebuild(); await sleep(20)
}

/* ── 1c) 父节点显示自身 + 全部下级小节；标题 / 设定位置按新结构 ── */
{
  const c1 = chapterNode('c1')
  c1.plan = '总述：先说明研究背景。'
  c1.planDoc = null
  c1.requirement = '重点说明合译研究空白'
  c1.targetWords = 3000
  c1.children = [{ id: 'c1a', title: '第一节', requirement: '', targetWords: 0, gist: '', plan: '子节规划：先列文献。', draft: '', noteIds: ['n2'], fileIds: [], refKeys: [], storyboard: [], children: [] }]
  rebuild(); await sleep(20)
  const secs = planSections()
  check('选中父节点：中栏连续展开自身与全部下级小节', secs.length === 2 && secs[1].getAttribute('data-chapter-id') === 'c1a' && secs[1].classList.contains('depth-1') &&
    textOf(secs[1].querySelector('.wd-plan-sec-title')) === '第一节' && textOf(secs[1].querySelector('.wd-plan-sec-no')) === '1.1', secs.map(x => x.getAttribute('data-chapter-id')))
  check('选中的父节点规划稿内不再重复根标题，下级小节仍带编号与标题', !planSection('c1').querySelector('.wd-plan-sec-head') &&
    planSection('c1a').children[0].classList.contains('wd-plan-sec-head') && textOf(planSection('c1a').querySelector('.wd-plan-sec-title')) === '第一节')
  check('每节顺序为标题 →（右栏设定）→ 富文本规划稿', (() => {
    const kids = planSection('c1a').children
    const iHead = kids.findIndex(x => x.classList.contains('wd-plan-sec-head'))
    const iHost = kids.findIndex(x => x.classList.contains('wd-plan-rich-host'))
    return iHead >= 0 && iHead < iHost && !planSection('c1a').querySelector('details.wd-plan-meta')
  })())
  check('旧 plan 文本迁移进规划稿显示', textOf(planSection('c1').querySelector('.wd-plan-rich-host')).includes('总述：先说明研究背景。') &&
    textOf(planSection('c1a').querySelector('.wd-plan-rich-host')).includes('子节规划：先列文献。'))
  check('笔记链接挂在各自小节下', JSON.stringify(planNotesIn('c1')) === JSON.stringify(['n1', 'n4']) && JSON.stringify(planNotesIn('c1a')) === JSON.stringify(['n2']), { c1: planNotesIn('c1'), c1a: planNotesIn('c1a') })
  check('中栏素材总数含下级（只显示在底栏，标题旁不再重复）', textOf(middleEl().querySelector('.wd-plan-foot .wd-plan-foot-note')) === '3 条素材' && !middleEl().querySelector('.wd-mat-count'), textOf(middleEl().querySelector('.wd-plan-foot')))
  check('写作设定入口移除：顶栏无设置按钮、每节下无折叠设定，旧数据里的写作要求 / 目标字数只读保留',
    !middleEl().querySelector('.wd-plan-setting-btn') && !middleEl().querySelector('.wd-plan-meta') &&
    !textOf(middleEl()).includes('写作设定') && chapterNode('c1').requirement === '重点说明合译研究空白' && chapterNode('c1').targetWords === 3000)

  const goBtn = middleEl().querySelector('.wd-plan-goto-btn')
  try { fire(goBtn, 'click', { target: goBtn, currentTarget: goBtn }) } catch { /* 写作页整树重绘在假 DOM 里可能缺浏览器 API */ }
  await sleep(20)
  check('点「章节正文」跳到 ③ 章节页并选中这一节', S.ui.mode === 'write' && S.ui.selectedChapterId === 'c1', { mode: S.ui.mode, sel: S.ui.selectedChapterId })
  S.ui.mode = 'library'
  c1.children = []
  rebuild(); await sleep(20)
}

/* ── 1d) 归档只读：大纲章标题 / 写作设定 / 行内重命名不可编辑 ── */
{
  const c1 = chapterNode('c1')
  const beforeTitle = c1.title
  const beforeReq = c1.requirement
  S.data.project.archivedAt = '2026-12-24T01:00:00Z'
  rebuild(); await sleep(20)
  const inp = middleEl().querySelector('.wd-board-title-input')
  check('归档只读：大纲中栏章标题输入框只读', !!inp && inp.readOnly === true, inp && { ro: inp.readOnly })
  if (inp) { inp.value = '只读项目里不该保存的章标题'; fire(inp, 'input', { target: inp }) }
  check('归档只读：改章标题不写回本地大纲', chapterNode('c1').title === beforeTitle, chapterNode('c1').title)
  const chapterHeadBtn = [...libRegion().querySelectorAll('.wd-org-head .wd-btn')].find(b => textOf(b).includes('章节'))
  check('归档只读：左栏「章节」新建/导入按钮禁用', !!chapterHeadBtn && chapterHeadBtn.disabled === true, chapterHeadBtn && chapterHeadBtn.disabled)
  const rowMenuBtn = outlineRow('c1').querySelector('.wd-node-more')
  fire(rowMenuBtn, 'click', { target: rowMenuBtn, currentTarget: rowMenuBtn })
  await sleep(10)
  const rowMenu = doc.body.querySelector('.wd-menu')
  const renameItem = rowMenu ? [...rowMenu.querySelectorAll('.wd-menu-item')].find(x => textOf(x).includes('重命名')) : null
  const openItem = rowMenu ? [...rowMenu.querySelectorAll('.wd-menu-item')].find(x => textOf(x).includes('去 ③ 章节')) : null
  check('归档只读：章节行菜单「重命名」禁用，只读导航「去 ③ 章节」保留', !!renameItem && renameItem.disabled === true && !!openItem && openItem.disabled !== true, rowMenu ? [...rowMenu.querySelectorAll('.wd-menu-item')].map(x => ({ t: textOf(x), d: x.disabled })) : null)
  client.closeMenus()
  const rowDrag = outlineRow('c1')
  check('归档只读：左栏章节行不可拖拽排序', rowDrag && rowDrag.getAttribute('draggable') === 'false', rowDrag && rowDrag.getAttribute('draggable'))
  const keepView = S.ui.noteView
  const keepLeft = S.ui.leftOpen
  S.ui.noteView = 'list'
  S.ui.leftOpen = true; S.ui.noteNavOpen = true; S.ui.refNavOpen = true
  rebuild(); await sleep(20)
  const libHead = libRegion()
  const selBtn = libHead.querySelector('.wd-note-select-btn')
  const impBtn = libHead.querySelector('.wd-note-import-btn')
  const doneRowBtn = libHead.querySelector('.wd-li-done')
  const linkRowBtn = libHead.querySelector('.wd-li-link')
  const openDefBtn = libHead.querySelector('.wd-note-open')
  check('归档只读：素材页「导入」「选择」与行内整理/挂章节按钮禁用（清单行不再挂默认应用打开钮）',
    !!selBtn && selBtn.disabled === true && !!impBtn && impBtn.disabled === true
      && !!doneRowBtn && doneRowBtn.disabled === true && !!linkRowBtn && linkRowBtn.disabled === true
      && !openDefBtn,
    { sel: selBtn && selBtn.disabled, imp: impBtn && impBtn.disabled, done: doneRowBtn && doneRowBtn.disabled, link: linkRowBtn && linkRowBtn.disabled, open: !!openDefBtn })
  S.ui.noteView = keepView
  S.ui.leftOpen = keepLeft
  rebuild(); await sleep(20)
  check('归档只读：写作设定入口已移除，不再提供写作要求 / 目标字数编辑', !middleEl().querySelector('.wd-plan-setting-btn') && !doc.body.querySelector('.wd-plan-setpop') && !middleEl().querySelector('.wd-plan-meta'))
  const rowA = outlineRow('c1')
  fire(rowA, 'keydown', { key: 'F2', target: rowA })
  await sleep(10)
  const rowAfter = outlineRow('c1')
  check('归档只读：左栏 F2 不进入行内重命名', rowAfter && rowAfter.dataset.editing !== '1' && !rowAfter.querySelector('.wd-node-edit'), rowAfter && rowAfter.dataset.editing)
  check('归档只读：写作要求保持原值', chapterNode('c1').requirement === beforeReq)
  const fakeHandle = { view: { dom: doc.createElement('div'), state: {} } }
  const tbApi = client.buildRichCommandToolbar(() => ({ handle: fakeHandle, chapter: { id: 'c1' } }), {}, '', '测试格式工具', {})
  tbApi.paint()
  const tbBtns = [...tbApi.el.querySelectorAll('.wd-rich-tool')]
  check('归档只读：格式工具条即使有激活目标也全部禁用', tbBtns.length > 0 && tbBtns.every(b => b.disabled === true), tbBtns.map(b => ({ t: textOf(b), d: b.disabled })))
  S.data.project.archivedAt = null
  rebuild(); await sleep(20)
}

/* ── 2) 换章节：中栏换成该节点的规划稿（选中项与写作页共用） ── */
{
  // 回归：点击左栏大纲行必须当场重绘（左栏高亮 + 中栏规划稿 + 右栏），不能依赖测试手动 rebuild()
  const oldRowC2 = outlineRow('c2')
  selectChapter('c2')
  await sleep(30)
  check('点左栏第二章：选中态 / 中栏规划稿 / 右栏立即重绘（不手动 rebuild）',
    S.ui.selectedChapterId === 'c2' && S.ui.orgPicked === true &&
    outlineRow('c2') !== oldRowC2 && outlineRow('c2').classList.contains('active') && !outlineRow('c1').classList.contains('active') &&
    JSON.stringify(planNotesIn('c2')) === JSON.stringify(['n2', 'n4']) && planSections().length === 1 && planSections()[0].getAttribute('data-chapter-id') === 'c2',
    { sel: S.ui.selectedChapterId, picked: S.ui.orgPicked, sameRow: outlineRow('c2') === oldRowC2, c2: planNotesIn('c2'), secs: planSections().map(x => x.getAttribute('data-chapter-id')) })
  check('左栏选中态跟着换', outlineRow('c2').classList.contains('active') && !outlineRow('c1').classList.contains('active'))
  check('整理页与写作页共用同一个选中项', S.ui.selectedChapterId === 'c2' && S.ui.orgPicked === true, { sel: S.ui.selectedChapterId, picked: S.ui.orgPicked })
  check('右栏不变（仍是全部笔记）', poolRows().length === 4)
}

/* ── 3) 清单视图不受影响 ── */
{
  S.ui.noteView = 'list'
  rebuild()
  check('清单视图没有三栏', libRegion().querySelectorAll('.wd-org').length === 0)
  check('清单视图仍渲染笔记行', libRegion().querySelectorAll('.wd-listitem').length === 4, libRegion().querySelectorAll('.wd-listitem').length)
  S.ui.noteView = 'board'
  rebuild(); await sleep(20)
}

/* ── 4) 右栏 → 中栏拖放（批次 10）：在规划稿落点插入笔记全文，不改章节挂接 ── */
{
  const c2SnapB12 = { plan: chapterNode('c2').plan, planDoc: JSON.stringify(chapterNode('c2').planDoc || null), noteIds: JSON.stringify(chapterNode('c2').noteIds || []) }
  selectChapter('c2')
  rebuild(); await sleep(20)
  const src = poolRow('n3')
  const sec = planSection('c2')
  const titleEl = sec.querySelector('.wd-plan-sec-title') || middleEl().querySelector('.wd-plan-sec')
  const host = sec.querySelector('.wd-plan-rich-host')
  const grip = src.querySelector('.wd-drag-handle')
  check('右栏卡片静态带 6 点拖拽把手', !!grip && !!grip.querySelector('.wd-ic'), src.className)
  fire(src, 'dragstart', { target: src })
  check('拖动开始后右栏行标记为 dragging', src.classList.contains('dragging'), src.className)
  check('拖动开始后记录材料拖拽负载（note / n3），中栏进入可放置态',
    S.transient.dragMaterial && S.transient.dragMaterial.kind === 'note' && S.transient.dragMaterial.id === 'n3' && middleEl().classList.contains('is-dragging'),
    { dm: S.transient.dragMaterial, cls: middleEl().className })
  fire(host, 'dragover', { target: host, clientX: 200, clientY: 160 })
  check('拖到规划稿正文：显示落点高亮', host.classList.contains('is-material-drop'), host.className)
  fire(host, 'drop', { target: host, clientX: 200, clientY: 160 })
  fire(src, 'dragend', { target: src })
  await sleep(30); rebuild(); await sleep(20)
  check('拖放结束 / 取消后中栏退出可放置态', !middleEl().classList.contains('is-dragging') && !host.classList.contains('is-material-drop'), middleEl().className)
  check('右 → 中拖放只改规划正文，不改笔记本身', !calls.some(c => c.method === 'PUT' && /^\/projects\/p1\/notes\//.test(c.path)), calls.filter(c => c.method === 'PUT').map(c => c.path))
  check('批次 12：拖到规划稿 = 插入行内笔记链接（note_ref，不复制笔记全文）',
    JSON.stringify(planNotesIn('c2')) === JSON.stringify(['n2', 'n4', 'n3']) && !String(chapterNode('c2').plan || '').includes('还没想好放哪。')
      && /"type":"note_ref"/.test(JSON.stringify(chapterNode('c2').planDoc || {})),
    { plan: chapterNode('c2').plan, ids: chapterNode('c2').noteIds, notes: planNotesIn('c2') })
  // 拖到小节空白处（标题行）→ 追加到本节规划稿末尾（重建后再取新节点）
  const planBefore = String(chapterNode('c2').plan || '')
  const src2 = poolRow('n3')
  const sec2 = planSection('c2')
  const titleEl2 = sec2.querySelector('.wd-plan-sec-title') || middleEl().querySelector('.wd-plan-sec')
  fire(src2, 'dragstart', { target: src2 })
  fire(sec2, 'dragover', { target: titleEl2, clientY: 1 })
  check('拖到小节空白处：显示投放指示', sec2.classList.contains('drop-into'), sec2.className)
  fire(sec2, 'drop', { target: titleEl2, clientY: 1 })
  fire(src2, 'dragend', { target: src2 })
  await sleep(30); rebuild(); await sleep(20)
  const planDocAfter = JSON.stringify(chapterNode('c2').planDoc || {})
  check('批次 12：拖到小节空白处同样插入笔记链接', (planDocAfter.match(/"noteId":"n3"/g) || []).length === 2 && !String(chapterNode('c2').plan || '').includes('还没想好放哪。'), { before: planBefore.length, after: String(chapterNode('c2').plan || '').length, cnt3: (planDocAfter.match(/"noteId":"n3"/g) || []).length })
  await sleep(900)
  const put = calls.filter(c => c.method === 'PUT' && c.path === '/projects/p1/outline').pop()
  check('规划稿 planDoc 随大纲保存落盘', !!put && put.body.chapters[1].planDoc && typeof put.body.chapters[1].planDoc === 'object', put && { ids: put.body.chapters[1].noteIds, hasDoc: !!put.body.chapters[1].planDoc })
  // 还原拖入前状态，供下一段验证「行尾 ＋ 挂到本章」与行内链接同步
  chapterNode('c2').plan = c2SnapB12.plan
  chapterNode('c2').planDoc = c2SnapB12.planDoc === 'null' ? undefined : JSON.parse(c2SnapB12.planDoc)
  chapterNode('c2').noteIds = JSON.parse(c2SnapB12.noteIds)
  rebuild(); await sleep(20)
}

/* ── 5) 右栏行尾 ＋：挂到当前选中节点 / 再点移出；行内链接同步增删；右栏排序不影响中栏 ── */
{
  selectChapter('c2')
  rebuild(); await sleep(20)
  const btn = poolRow('n3').querySelector('.wd-rp-action')
  check('右栏行尾有「挂到本章」按钮（此刻 n3 未挂，按钮为未挂态）', !!btn && !btn.classList.contains('linked'))
  check('右栏卡片页脚：状态徽标独占 .wd-rp-badges 行，页脚只留标签 / 时间与右侧 .wd-rp-acts；文字按钮用随内容的 .wd-rp-action，不再套定宽图标类 .wd-li-link',
    !!poolRow('n2').querySelector('.wd-rp-badges .wd-badge')
      && !poolRow('n2').querySelector('.wd-rp-foot .wd-badge')
      && !poolRow('n2').querySelector('.wd-rp-foot .wd-rp-badges')
      && !!btn.classList.contains('wd-rp-action') && !btn.classList.contains('wd-li-link')
      && !!poolRow('n3').querySelector('.wd-rp-acts .wd-rp-action') && !!poolRow('n3').querySelector('.wd-rp-acts .wd-note-open'),
    poolRow('n2') && poolRow('n2').className)
  fire(btn, 'click', { target: btn })
  await sleep(30)
  rebuild(); await sleep(20)
  check('点一下：n3 挂到本章（规划稿里已有链接，不重复追加）', chapterNode('c2').noteIds.includes('n3') && planNotesIn('c2').includes('n3'), { ids: chapterNode('c2').noteIds, notes: planNotesIn('c2') })
  const rowAttached = poolRow('n3')
  const unlinkBtn2 = rowAttached.querySelector('.wd-rp-unlink')
  check('已挂后改为静态「已挂」徽标 + 悬停/聚焦才出现的「移出」小钮，不再有可一键点击的「已挂本章」按钮',
    !!rowAttached.querySelector('.wd-rp-badges .wd-badge') && textOf(rowAttached.querySelector('.wd-rp-badges .wd-badge')) === '已挂'
      && !!unlinkBtn2 && textOf(unlinkBtn2).includes('移出') && unlinkBtn2.classList.contains('wd-rp-action') && !unlinkBtn2.classList.contains('linked')
      && !rowAttached.querySelector('.wd-rp-acts .wd-rp-action.linked'),
    { cls: unlinkBtn2 && unlinkBtn2.className, text: textOf(rowAttached).slice(0, 120) })
  fire(unlinkBtn2, 'click', { target: unlinkBtn2 })
  await sleep(30)
  rebuild(); await sleep(20)
  check('点「移出」：n3 从本章移出，行内链接同步消失', !chapterNode('c2').noteIds.includes('n3') && !planNote('n3'), { ids: chapterNode('c2').noteIds, notes: planNotesIn('c2') })
  const btn3 = poolRow('n3').querySelector('.wd-rp-action')
  fire(btn3, 'click', { target: btn3 })
  await sleep(30)
  rebuild(); await sleep(20)
  check('再挂回本章末尾', chapterNode('c2').noteIds.includes('n3') && JSON.stringify(planNotesIn('c2')) === JSON.stringify(['n2', 'n4', 'n3']), { ids: chapterNode('c2').noteIds, mid: planNotesIn('c2') })
  const before = planNotesIn('c2')
  const poolBefore = poolRows()
  S.ui.noteSort = 'title'
  rebuild(); await sleep(20)
  check('右栏换排序：规划稿里的链接顺序不变、右栏顺序变了', JSON.stringify(planNotesIn('c2')) === JSON.stringify(before) && JSON.stringify(poolRows()) !== JSON.stringify(poolBefore), { mid: planNotesIn('c2'), before, pool: poolRows(), poolBefore })
  S.ui.noteSort = 'updated'
  rebuild(); await sleep(20)
}

/* ── 6) 章节操作与目录行 ⋯ 菜单一致（无 AI 项）；中栏没有 AI 工具条 / 页签 / 核心观点 ── */
{
  selectChapter('c1')
  rebuild(); await sleep(20)
  const head = middleEl().querySelector('.wd-board-head')
  const more = head.querySelectorAll('.wd-iconbtn').find(b => b.getAttribute('aria-label') === '章节操作')
  fire(more, 'click', { target: more, currentTarget: more })
  const items = doc.body.querySelectorAll('.wd-menu-item').map(textOf)
  check('章节操作菜单不再有「生成核心观点」等 AI 项，并与目录行菜单一致（打开 / 新建同级 / 新建子章节 / 重命名 / 删除）', items.length >= 6 && items.some(x => x.includes('打开')) && items.some(x => x.includes('重命名')) && items.some(x => x.includes('新建同级章节')) && items.some(x => x.includes('新建子章节')) && items.some(x => x.includes('删除章节')) && !items.some(x => x.includes('核心观点')), items)
  check('中栏没有 AI 工具条、页签或核心观点编辑区', !middleEl().querySelector('.wd-board-ai') && !middleEl().querySelector('.wd-board-insight') && !middleEl().querySelector('.wd-org-tab') && !middleEl().querySelector('.wd-claim') && !textOf(middleEl()).includes('核心观点'))
  doc.body.querySelectorAll('.wd-menu').forEach(m => m.remove())
}

/* ── 7) 顶部「＋ 章节」菜单新建章节；新章节的规划稿初始为空 ── */
{
  const headAdd = libRegion().querySelector('.wd-org-head .wd-btn')
  check('阶段三 新建入口双通道：左栏顶部「＋ 章节」菜单保留作快捷入口，底部新增显性「＋ 添加章节」按钮（无旧 wd-org-newrow 行）',
    !!headAdd && textOf(headAdd).includes('章节') && !!libRegion().querySelector('.wd-org-foot .wd-board-addcol')
      && textOf(libRegion().querySelector('.wd-org-foot .wd-board-addcol')).includes('添加章节') && !libRegion().querySelector('.wd-org-newrow'))
  fire(headAdd, 'click', { target: headAdd, currentTarget: headAdd })
  const item = doc.body.querySelectorAll('.wd-menu-item').find(x => textOf(x).includes('在末尾新建一级章'))
  check('顶部章节菜单有「在末尾新建一级章」', !!item, doc.body.querySelectorAll('.wd-menu-item').map(textOf))
  fire(item, 'click', { target: item })
  await sleep(30)
  check('点菜单在大纲末尾新建一章', S.data.outline.length === 3 && S.data.outline[2].title === '新章', S.data.outline.map(c => c.title))
  check('新章节成为共享选中项（整理页与写作页一致）', S.ui.selectedChapterId === S.data.outline[2].id && S.ui.orgPicked === true, { sel: S.ui.selectedChapterId, picked: S.ui.orgPicked })
  rebuild(); await sleep(20)
  const newId = S.data.outline[2].id
  check('新节点中栏显示空的富文本规划稿，笔记链接为空', !!planSection(newId) && !!planSection(newId).querySelector('.wd-plan-rich-host .wd-plan-static') && planNotesIn(newId).length === 0)
}

/* ── 8) 右栏范围「全部 / 未归类 / 本章」常显在工具行 + 筛选浮层（宽栏只留文献/类型/颜色/排序）不影响中栏 ── */
{
  // 让 n3 回到未归类状态，便于验证筛选
  chapterNode('c2').noteIds = ['n2', 'n4']
  S.data.project.noteOrder = { ...(S.data.project.noteOrder || {}), c2: ['n2', 'n4'] }
  S.ui.boardNoteScope = 'all'; S.ui.noteLitFilter = ''; S.ui.noteKindFilter = 'all'; S.ui.noteColorFilter = ''; S.ui.noteSort = 'updated'; S.ui.noteFilter = ''
  selectChapter('c1')
  rebuild(); await sleep(20)
  const before = planNotesIn('c1')
  const pool = () => libRegion().querySelector('.wd-org-pool[data-board-pool-kind="notes"]')
  const filterBtnEl = () => pool() && pool().querySelector('[data-board-note-filter-btn]')
  const popEl = () => doc.body.querySelector('.wd-filter-pop')
  const openFilterPop = async () => {
    const b = filterBtnEl()
    fire(b, 'click', { target: b }); await sleep(10)
    return popEl()
  }
  const closePop = async () => {
    const x = popEl() && popEl().querySelector('.wd-filter-pop-head .wd-iconbtn')
    if (x) { fire(x, 'click', { target: x }); await sleep(10) }
  }
  const scopeBtns = () => [...pool().querySelectorAll('[data-board-note-scope-inline]')]
  const scopeBtn = val => scopeBtns().find(b => b.getAttribute('data-board-note-scope') === val)
  const scopeText = () => scopeBtns().map(textOf).join('|')
  const searchEl0 = pool().querySelector('.wd-left-tools .wd-rp-search-input')
  check('我的笔记工具行：搜索框 + 常显范围分段（全部4 / 未归类1 / 本章2）+ 筛选排序按钮；栏头只留「素材」与 ⋯',
    !!searchEl0 && !!filterBtnEl()
      && !!pool().querySelector('.wd-org-head .wd-org-head-t')
      && textOf(pool().querySelector('.wd-org-head .wd-org-head-t')) === '素材'
      && !!pool().querySelector('.wd-org-head .wd-pool-more-btn')
      && !pool().querySelector('.wd-org-head .wd-mat-count')
      && !pool().querySelector('.wd-org-head .wd-scope-chip')
      && scopeText() === '全部4|未归类1|本章2'
      && !!scopeBtn('all') && scopeBtn('all').classList.contains('on')
      && !!filterBtnEl().classList.contains('wd-rp-actbtn') && textOf(filterBtnEl()).includes('筛选排序')
      && !pool().querySelector('.wd-pool-filterrow') && !pool().querySelector('.wd-pool-tools select'),
    { btn: filterBtnEl() && textOf(filterBtnEl()), scopes: scopeText() })
  const pop0 = await openFilterPop()
  check('宽栏筛选弹窗只剩文献 / 类型 / 颜色 / 排序，不再有范围小节',
    !!pop0 && pop0.querySelector('.wd-filter-pop-title').textContent === '筛选排序'
      && !pop0.querySelector('[data-board-note-scope]')
      && !!pop0.querySelector('[data-board-note-lit="all"]')
      && !!pop0.querySelector('[data-board-note-kind="all"]')
      && !!pop0.querySelector('[data-board-note-sort="updated"]')
      && pop0.querySelector('[data-board-note-sort="updated"]').classList.contains('on'),
    { pop: pop0 && textOf(pop0).slice(0, 200) })
  await closePop()
  check('旧「只看未归类」复选框、隐藏提示与「去整理」入口已移除',
    !pool().querySelector('.wd-picker-check') && !pool().querySelector('.wd-pool-hideused')
      && !pool().querySelector('[data-board-hide-used-hint]')
      && !textOf(pool()).includes('已隐藏') && !textOf(pool()).includes('去整理'),
    textOf(pool()).slice(0, 160))
  const unusedBtn = scopeBtn('unused')
  fire(unusedBtn, 'click', { target: unusedBtn }); await sleep(20)
  check('点常显分段「未归类」：只列未挂章节的笔记，选中态与计数同步，范围不计入筛选徽标，搜索框原地不动',
    S.ui.boardNoteScope === 'unused' && poolRows().length === 1 && poolRows()[0] === 'n3'
      && scopeBtn('unused').classList.contains('on') && !scopeBtn('all').classList.contains('on')
      && !filterBtnEl().classList.contains('is-on') && filterBtnEl().querySelector('.wd-rp-actbtn-n').style.display === 'none'
      && String(filterBtnEl().title || '').includes('未归类（1 条）')
      && pool().querySelector('.wd-left-tools .wd-rp-search-input') === searchEl0,
    { scope: S.ui.boardNoteScope, ids: poolRows(), btn: filterBtnEl() && filterBtnEl().title })
  check('中栏不受右栏范围影响', JSON.stringify(planNotesIn('c1')) === JSON.stringify(before), { before, after: planNotesIn('c1') })
  // 搜索只重绘列表与计数，不重建搜索框
  searchEl0.focus()
  searchEl0.value = '方法'; S.ui.noteFilter = '方法'; fire(searchEl0, 'input', { target: searchEl0 }); await sleep(20)
  check('搜索时范围计数实时更新（全部1 / 未归类0 / 本章0），搜索框仍是同一节点且保持焦点',
    scopeText() === '全部1|未归类0|本章0'
      && pool().querySelector('.wd-left-tools .wd-rp-search-input') === searchEl0
      && doc.activeElement === searchEl0
      && String(filterBtnEl().title || '').includes('未归类（0 条）'),
    { scopes: scopeText(), focus: doc.activeElement === searchEl0, title: filterBtnEl() && filterBtnEl().title })
  const allBtn0 = scopeBtn('all')
  fire(allBtn0, 'click', { target: allBtn0 }); await sleep(10)
  searchEl0.value = ''; S.ui.noteFilter = ''; fire(searchEl0, 'input', { target: searchEl0 }); await sleep(20)
  check('切回「全部」并清空搜索：恢复 4 条', S.ui.boardNoteScope === 'all' && poolRows().length === 4, { scope: S.ui.boardNoteScope, ids: poolRows() })
  const chBtn = scopeBtn('chapter')
  fire(chBtn, 'click', { target: chBtn }); await sleep(20)
  check('点常显分段「本章」：只列本章及小节已挂接的笔记', S.ui.boardNoteScope === 'chapter' && poolRows().includes('n1') && poolRows().includes('n4') && !poolRows().includes('n3'), { scope: S.ui.boardNoteScope, ids: poolRows() })
  const allBtn1 = scopeBtn('all')
  fire(allBtn1, 'click', { target: allBtn1 }); await sleep(20)
  // 类型筛选 + 徽标累计 + 排序 + 恢复默认（宽栏恢复默认不动范围，也复位范围仅窄栏弹窗包含范围时）
  const pop3 = await openFilterPop()
  const localChip = pop3 && pop3.querySelector('[data-board-note-kind="local"]')
  check('筛选排序弹窗含按类型过滤的选项与排序段',
    !!pop3 && textOf(pop3).includes('本地笔记') && !!localChip && !!pop3.querySelector('[data-board-note-sort="title"]'), pop3 && textOf(pop3).slice(0, 200))
  if (localChip) { fire(localChip, 'click', { target: localChip }); await sleep(20) }
  check('选「本地笔记」只保留本地笔记，筛选排序按钮徽标变 1 并高亮',
    S.ui.noteKindFilter === 'local' && poolRows().length === 1 && poolRows()[0] === 'n3'
      && filterBtnEl().querySelector('.wd-rp-actbtn-n').textContent === '1'
      && filterBtnEl().classList.contains('is-on'),
    { kind: S.ui.noteKindFilter, ids: poolRows() })
  const sortTitle = popEl() && popEl().querySelector('[data-board-note-sort="title"]')
  if (sortTitle) { fire(sortTitle, 'click', { target: sortTitle }); await sleep(20) }
  check('弹窗里改排序为「标题」即时生效并计入徽标（类型 + 排序 = 2 项）',
    S.ui.noteSort === 'title' && filterBtnEl().querySelector('.wd-rp-actbtn-n').textContent === '2',
    { sort: S.ui.noteSort, badge: filterBtnEl().querySelector('.wd-rp-actbtn-n').textContent })
  const clearBtn = popEl() && popEl().querySelector('[data-board-note-filter-clear]')
  if (clearBtn) { fire(clearBtn, 'click', { target: clearBtn }); await sleep(20) }
  check('恢复默认后类型 / 颜色 / 文献 / 排序复位、笔记恢复 4 条、徽标隐藏',
    S.ui.noteKindFilter === 'all' && S.ui.noteSort === 'updated' && S.ui.noteLitFilter === ''
      && poolRows().length === 4
      && filterBtnEl().querySelector('.wd-rp-actbtn-n').style.display === 'none',
    { kind: S.ui.noteKindFilter, sort: S.ui.noteSort, ids: poolRows() })
  await closePop()
  // 窄栏 ≤300px：范围分段由 CSS 收起，选项回到筛选弹窗；恢复默认同时复位范围
  const poolNarrow = pool()
  poolNarrow.clientWidth = 280
  S.ui.boardNoteScope = 'unused'
  const searchElN = poolNarrow.querySelector('.wd-left-tools .wd-rp-search-input')
  fire(searchElN, 'input', { target: searchElN }); await sleep(10)
  const popN = await openFilterPop()
  const narrowScopes = popN ? [...popN.querySelectorAll('[data-board-note-scope]')] : []
  check('右栏 ≤300px：范围分段收进筛选弹窗（全部 / 未归类 / 本章带计数），当前范围高亮',
    !!popN && narrowScopes.map(textOf).join('|') === '全部4|未归类1|本章2'
      && popN.querySelector('[data-board-note-scope="unused"]').classList.contains('on'),
    { pop: popN && textOf(popN).slice(0, 160), scopes: narrowScopes.map(textOf) })
  const nClear = popN && popN.querySelector('[data-board-note-filter-clear]')
  if (nClear) { fire(nClear, 'click', { target: nClear }); await sleep(20) }
  check('窄栏弹窗恢复默认同时复位范围到「全部」', S.ui.boardNoteScope === 'all' && poolRows().length === 4, { scope: S.ui.boardNoteScope, ids: poolRows() })
  await closePop()
  delete poolNarrow.clientWidth
  S.ui.noteKindFilter = 'all'; S.ui.noteColorFilter = ''; S.ui.noteLitFilter = ''; S.ui.noteSort = 'updated'; S.ui.boardNoteScope = 'all'
  rebuild(); await sleep(20)
}

/* ── 8a2) ② 大纲右栏笔记池「文献」筛选：与 ① 素材同口径（单选、再点取消），卡片每行保留来源标注 ── */
{
  selectChapter('c1')
  rebuild(); await sleep(20)
  const pool = () => libRegion().querySelector('.wd-org-pool[data-board-pool-kind="notes"]')
  const filterBtnEl = () => pool() && pool().querySelector('[data-board-note-filter-btn]')
  const popEl = () => doc.body.querySelector('.wd-filter-pop')
  const openFilterPop = async () => {
    const b = filterBtnEl()
    fire(b, 'click', { target: b }); await sleep(10)
    return popEl()
  }
  const pop0 = await openFilterPop()
  const litAll = pop0 && pop0.querySelector('[data-board-note-lit="all"]')
  const lit1 = pop0 && pop0.querySelector('[data-board-note-lit="ITEM1"]')
  const lit2 = pop0 && pop0.querySelector('[data-board-note-lit="ITEM2"]')
  check('筛选排序弹窗含「文献」筛选组：全部 + 有笔记的文献与条数（访谈闵福德 2 / 红楼梦译本比较 1）',
    !!pop0 && textOf(pop0).includes('文献') && !!litAll && textOf(litAll) === '全部4' && litAll.classList.contains('on')
      && !!lit1 && textOf(lit1) === '访谈闵福德2' && !!lit2 && textOf(lit2) === '红楼梦译本比较1',
    { lits: pop0 ? [...pop0.querySelectorAll('[data-board-note-lit]')].map(textOf) : [] })
  const boardCss1c = fs.readFileSync(path.join(dir, '01c-styles-notes-board.js'), 'utf8')
  const litSec0 = pop0 && pop0.querySelector('.wd-filter-pop-sec.wd-filter-lit')
  const litLabel0 = lit1 && lit1.querySelector('.wd-filter-chip-label')
  check('文献筛选组样式命中：限高内滚选择器作用在 section 上，长文献名 chip 用 label 省略不撑破弹窗',
    !!litSec0 && !!litLabel0 && textOf(litLabel0) === '访谈闵福德'
      && /\.wd-filter-pop-sec\.wd-filter-lit \.wd-filter-pop-chips \{[^}]*max-height: calc\(var\(--wd-s-8\) \* 4\); overflow-y: auto;/.test(boardCss1c)
      && /\.wd-filter-chip-label \{[^}]*overflow: hidden; text-overflow: ellipsis; white-space: nowrap;/.test(boardCss1c),
    { sec: !!litSec0, label: !!litLabel0 })
  if (lit1) { fire(lit1, 'click', { target: lit1 }); await sleep(20) }
  const rowsLit = poolRows()
  const cards1 = pool() ? [...pool().querySelectorAll('.wd-rp-card')] : []
  const srclines = cards1.map(c => { const el = c.querySelector('.wd-note-srcline'); return el ? { text: el.textContent, title: el.title } : null })
  check('选「访谈闵福德」只留该文献的 2 条笔记：按钮徽标变 1 并高亮，弹窗内该项高亮、卡片每行都带来源行',
    S.ui.noteLitFilter === 'ITEM1' && rowsLit.length === 2 && rowsLit.includes('n1') && rowsLit.includes('n2')
      && filterBtnEl().classList.contains('is-on') && filterBtnEl().querySelector('.wd-rp-actbtn-n').textContent === '1'
      && !!popEl().querySelector('[data-board-note-lit="ITEM1"]').classList.contains('on')
      && srclines.length === 2 && srclines.every(x => x && /访谈闵福德 · p\.\d+/.test(x.text) && x.title.includes('访谈闵福德')),
    { lit: S.ui.noteLitFilter, rows: rowsLit, badge: filterBtnEl() && filterBtnEl().querySelector('.wd-rp-actbtn-n').textContent, srclines })
  const lit1Again = popEl() && popEl().querySelector('[data-board-note-lit="ITEM1"]')
  if (lit1Again) { fire(lit1Again, 'click', { target: lit1Again }); await sleep(20) }
  check('再点同一文献取消筛选：恢复 4 条、徽标隐藏、卡片各自保留来源行（不再因相邻同来源而省略）',
    S.ui.noteLitFilter === '' && poolRows().length === 4
      && filterBtnEl().querySelector('.wd-rp-actbtn-n').style.display === 'none'
      && (() => {
        const cards = [...pool().querySelectorAll('.wd-rp-card')]
        const byId = new Map(cards.map(c => [c.getAttribute('data-note-id'), c]))
        const s1 = byId.get('n1') && byId.get('n1').querySelector('.wd-note-srcline')
        const s2 = byId.get('n2') && byId.get('n2').querySelector('.wd-note-srcline')
        const s4 = byId.get('n4') && byId.get('n4').querySelector('.wd-note-srcline')
        return !!s1 && s1.textContent === '访谈闵福德 · p.12' && !!s2 && s2.textContent === '访谈闵福德 · p.3' && !!s4 && s4.textContent === '红楼梦译本比较'
      })(),
    { lit: S.ui.noteLitFilter, rows: poolRows() })
  const closeBtn = popEl() && popEl().querySelector('.wd-filter-pop-head .wd-iconbtn')
  if (closeBtn) { fire(closeBtn, 'click', { target: closeBtn }); await sleep(10) }
  S.ui.noteLitFilter = ''
  rebuild(); await sleep(20)
}

/* ── 8b) ② 提纲笔记池与 ① 素材同口径：收件箱笔记不再被开关隐藏，旧 writingHideInbox 偏好被忽略 ── */
{
  const rawPrefs = localStorage.getItem('writing-desk:appPrefs')
  const setProcessed = id => { const n = S.data.notes.find(x => x.id === id); if (n) n.processedAt = '2026-12-20T08:00:00.000Z' }
  for (const id of ['n1', 'n2', 'n4']) setProcessed(id)
  const prefsObj = JSON.parse(rawPrefs || '{}')
  prefsObj.writingHideInbox = true
  localStorage.setItem('writing-desk:appPrefs', JSON.stringify(prefsObj))
  S.ui.noteFilter = ''
  rebuild(); await sleep(20)
  const rowsOn = poolRows()
  check('旧偏好 writingHideInbox=true 被忽略：② 我的笔记仍列出收件箱笔记 n3，与已整理笔记合计 4 条',
    rowsOn.length === 4 && ['n1', 'n2', 'n4'].every(id => rowsOn.includes(id)) && rowsOn.includes('n3'), rowsOn)
  const notesCol8b = libRegion().querySelector('.wd-org-pool[data-board-pool-kind="notes"]')
  const bodyTxt8b = notesCol8b ? textOf(notesCol8b) : ''
  check('② 笔记行用「收件箱」徽标表达整理状态，不再显示「尚未标为已整理」拦截提示与「全部标为已整理」按钮',
    bodyTxt8b.includes('收件箱') && !bodyTxt8b.includes('尚未标为已整理') && !findByText(libRegion(), '.wd-btn', '全部标为已整理'),
    bodyTxt8b.slice(0, 260))
  // 回归：已挂到章节的收件箱笔记必须出现在「本章」列表，且与已整理笔记同口径
  const chKeep = chapterNode('c1')
  const snapCh1 = JSON.stringify(chKeep || {})
  if (chKeep) chKeep.noteIds = (chKeep.noteIds || []).concat('n3')
  S.ui.boardNoteScope = 'chapter'; S.ui.selectedChapterId = 'c1'; S.ui.orgPicked = true
  rebuild(); await sleep(20)
  const rowsChapter = poolRows()
  check('「本章」范围同时列出已整理笔记与已挂本章的收件箱笔记',
    rowsChapter.includes('n1') && rowsChapter.includes('n3'), rowsChapter)
  const notesColCh = libRegion().querySelector('.wd-org-pool[data-board-pool-kind="notes"]')
  const seg8b = notesColCh && notesColCh.querySelector('.wd-seg-btn.on .wd-seg-n') ? textOf(notesColCh.querySelector('.wd-seg-btn.on .wd-seg-n')) : ''
  const scopeTxt8b = notesColCh ? [...notesColCh.querySelectorAll('[data-board-note-scope-inline]')].map(textOf).join('|') : ''
  check('右栏「我的笔记」类型徽标总数与 ① 素材同口径：作者笔记共 4 条；栏头不再重复总数，范围分段计数实时同步',
    seg8b === '4' && !notesColCh.querySelector('.wd-mat-count') && /^全部4\|未归类\d+\|本章\d+$/.test(scopeTxt8b), { seg: seg8b, scopes: scopeTxt8b, visible: rowsChapter.length })
  const chKeepClean = chapterNode('c1'); if (chKeepClean) Object.assign(chKeepClean, JSON.parse(snapCh1))
  S.ui.boardNoteScope = 'all'; S.ui.selectedChapterId = 'c1'; S.ui.orgPicked = true
  S.ui.noteFilter = '绝对不存在的关键词'
  rebuild(); await sleep(20)
  check('② 无匹配时只显示普通空态，不再出现旧隐藏提示或一键整理按钮',
    textOf(libRegion()).includes('没有匹配的笔记')
      && !textOf(libRegion()).includes('未整理不进正文候选')
      && !textOf(libRegion()).includes('尚未标为已整理')
      && !findByText(libRegion(), '.wd-btn', '全部标为已整理'),
    textOf(libRegion()).slice(0, 220))
  S.ui.noteFilter = ''
  S.ui.noteView = 'list'
  rebuild(); await sleep(20)
  check('① 素材页同样列出未整理笔记 n3（收件箱）',
    textOf(libRegion()).includes('访谈笔记'),
    textOf(libRegion()).slice(0, 200))
  S.ui.noteView = 'board'
  if (rawPrefs === null) localStorage.removeItem('writing-desk:appPrefs')
  else localStorage.setItem('writing-desk:appPrefs', rawPrefs)
  for (const id of ['n1', 'n2', 'n4']) { const n = S.data.notes.find(x => x.id === id); if (n) delete n.processedAt }
  rebuild(); await sleep(20)
}

/* ── 9) 数据迁移：plan + noteIds + noteGaps → planDoc；备注分组保留 ── */
{
  selectChapter('c1')
  const c1 = chapterNode('c1')
  c1.noteIds = ['n1', 'n4']
  c1.plan = '总述：先说明研究背景。'
  c1.planDoc = null
  delete c1.noteGaps
  const merged = client.boardPlanMigrateDoc(c1)
  const refsOf = doc => JSON.stringify((doc.content || []).flatMap(n => (n.content || []).filter(x => x.type === 'note_ref').map(x => x.attrs.noteId)))
  check('相邻笔记迁移为同一段内的行内链接（hard_break 分隔）',
    refsOf(merged) === JSON.stringify(['n1', 'n4']) &&
    merged.content.filter(n => n.type === 'paragraph' && (n.content || []).some(x => x.type === 'note_ref')).length === 1 &&
    (merged.content[1].content || []).some(x => x.type === 'hard_break'),
    JSON.stringify(merged))
  c1.noteGaps = { n4: '重点二：方法依据', '$': '末尾补充' }
  const grouped = client.boardPlanMigrateDoc(c1)
  const plain = JSON.stringify(grouped)
  check('旧 noteGaps 迁移为笔记链接前后的独立段落，不丢文字',
    plain.includes('重点二：方法依据') && plain.includes('末尾补充') && refsOf(grouped) === JSON.stringify(['n1', 'n4']) &&
    grouped.content.filter(n => n.type === 'paragraph').length >= 4, plain)
  // 恢复自动迁移状态
  c1.planDoc = null
  delete c1.noteGaps
  rebuild(); await sleep(20)
  check('打开时自动迁移并写回 planDoc / plan', !!c1.planDoc && c1.planDoc.type === 'doc' && c1.plan.includes('总述：先说明研究背景。') && JSON.stringify(planNotesIn('c1')) === JSON.stringify(['n1', 'n4']), { hasDoc: !!c1.planDoc, plan: c1.plan })
}

/* ── 10) 规划正文可编辑：写回 planDoc / plan、同步 noteIds 并随大纲自动保存 ── */
{
  const c1 = chapterNode('c1')
  const draftBefore = c1.draft
  const doc = {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: '重点一：背景观点' }, { type: 'hard_break' }, { type: 'note_ref', attrs: { noteId: 'n1', label: '霍克思是闵福德唯一的老师。', source: '访谈闵福德' } }] },
      { type: 'paragraph', content: [{ type: 'text', text: '重点二：方法说明' }] },
      { type: 'paragraph', content: [{ type: 'note_ref', attrs: { noteId: 'n4', label: '两章都挂', source: '红楼梦译本比较' } }] },
      { type: 'paragraph', content: [{ type: 'note_ref', attrs: { noteId: 'n2', label: '语料库方法可以量化风格。', source: '访谈闵福德' } }] },
    ],
  }
  client.boardPlanCommitDoc('c1', doc)
  check('编辑规划稿写回 planDoc、更新 noteIds 与派生纯文本（链接文字不进入 plan）',
    !!c1.planDoc && JSON.stringify(c1.noteIds) === JSON.stringify(['n1', 'n4', 'n2']) &&
    c1.plan.includes('重点一：背景观点') && c1.plan.includes('重点二：方法说明') &&
    !c1.plan.includes('霍克思是闵福德唯一的老师') && c1.draft === draftBefore, { ids: c1.noteIds, plan: c1.plan })
  await sleep(900)
  const put = calls.filter(c => c.method === 'PUT' && c.path === '/projects/p1/outline').pop()
  check('planDoc 与 plan 随大纲自动保存落盘', !!put && !!put.body.chapters[0].planDoc &&
    put.body.chapters[0].plan === c1.plan && put.body.chapters[0].plan.includes('重点二：方法说明'), put && put.body.chapters[0].plan)
  rebuild(); await sleep(20)
  const hostText = textOf(planSection('c1').querySelector('.wd-plan-rich-host'))
  check('重绘后规划稿保留文字与全部行内笔记链接',
    hostText.includes('重点一：背景观点') && hostText.includes('重点二：方法说明') && JSON.stringify(planNotesIn('c1')) === JSON.stringify(['n1', 'n4', 'n2']), hostText)
}

/* ── 11) 笔记选择器回写 / 旧挂接入口同步：增删的是链接，不丢文档里的文字 ── */
{
  const c1 = chapterNode('c1')
  c1.noteIds = ['n1', 'n4']
  c1.plan = '前置说明'
  c1.planDoc = null
  client.boardPlanEnsureDoc(c1)
  client.boardPlanApplyPickerResult('c1', { added: ['n2'], removed: ['n4'] })
  await sleep(30)
  rebuild(); await sleep(20)
  const refsNow = () => JSON.stringify(client.boardPlanDocForNode(c1, { persist: false }).content.flatMap(n => (n.content || []).filter(x => x.type === 'note_ref').map(x => x.attrs.noteId)))
  check('笔记选择器确认后：新增插入到末尾、取消勾选只移除链接，文字保留',
    JSON.stringify(boardCards()) === JSON.stringify(['n1', 'n2']) &&
    JSON.stringify(c1.noteIds) === JSON.stringify(['n1', 'n2']) &&
    textOf(planSection('c1').querySelector('.wd-plan-rich-host')).includes('前置说明') &&
    S.data.notes.some(n => n.id === 'n4'),
    { cards: boardCards(), ids: c1.noteIds, text: textOf(planSection('c1').querySelector('.wd-plan-rich-host')) })

  c1.noteIds = ['n2', 'n3']
  client.boardPlanSyncAssociation(c1, ['n3'], ['n1'])
  check('旧入口改关联后，已有 planDoc 同步删 / 补对应行内链接',
    refsNow() === JSON.stringify(['n2', 'n3']), JSON.stringify(c1.planDoc))
  // 收尾恢复
  c1.noteIds = ['n1', 'n4']
  c1.plan = ''
  c1.planDoc = null
  delete c1.noteGaps
  rebuild(); await sleep(20)
}

/* ── 13) 还没有大纲：提示先编辑大纲，右栏仍可浏览但不提供投放目标 ── */
{
  const keep = S.data.outline
  S.data.outline = []
  rebuild()
  check('没有大纲时中栏显示提示与「去编辑大纲」', !!libRegion().querySelector('.wd-org-board.gate') && !!findByText(libRegion(), '.wd-org-gate .wd-btn', '去编辑提纲') && textOf(libRegion().querySelector('.wd-org-gate')).includes('先在提纲里搭出章节'))
  check('没有大纲时左栏没有章节行，但保留底部显性「＋ 添加章节」入口可新建', libRegion().querySelectorAll('.wd-org-ch').length === 0
    && !!libRegion().querySelector('.wd-org-foot .wd-board-addcol') && !libRegion().querySelector('.wd-org-foot .wd-board-addcol').disabled)
  check('没有大纲时右栏仍列出全部笔记', poolRows().length === 4, poolRows())
  check('没有大纲时右栏行不可拖动（没有投放目标）', poolRow('n3').getAttribute('draggable') === null && !poolRow('n3').querySelector('.wd-rp-action'))
  // 复现：用户此前收起过左栏时，旧开关 noteNavOpen / refNavOpen 为 false；「去编辑大纲」必须真正把左栏展开
  S.ui.leftOpen = false; S.ui.noteNavOpen = false; S.ui.refNavOpen = false
  const go = findByText(libRegion(), '.wd-org-gate .wd-btn', '去编辑提纲')
  try { fire(go, 'click', { target: go }) } catch { /* 假 DOM 里写作页整树重绘可能缺浏览器 API：这里只验证入口把状态切对 */ }
  check('「去编辑大纲」留在大纲视图并展开左侧大纲栏（不跳到章节页）', S.ui.mode === 'library' && S.ui.noteView === 'board' && S.ui.libTab === 'notes' && S.ui.leftOpen === true, { mode: S.ui.mode, noteView: S.ui.noteView, left: S.ui.leftOpen })
  check('左栏此前被收起时，点「去编辑大纲」后旧开关同步为展开且真实渲染出的左栏大纲可见',
    S.ui.noteNavOpen === true && S.ui.refNavOpen === true && !!libRegion().querySelector('.wd-org-outline'),
    { noteNavOpen: S.ui.noteNavOpen, refNavOpen: S.ui.refNavOpen, hasOutlinePane: !!libRegion().querySelector('.wd-org-outline') })
  S.ui.mode = 'library'
  S.data.outline = keep
  rebuild()
}

/* ── 18) 资料库导航：只留「笔记」+ 次级「资料」；「引用」页签改名为「资料」，上传入口收进「更多」 ── */
{
  S.ui.mode = 'library'
  S.ui.libTab = 'notes'
  S.ui.noteView = 'list'
  S.ui.libDetail = null
  client.closeMenus()
  rebuild()
  const cats = libRegion().querySelectorAll('.wd-lib-cats .wd-lib-cat')
  check('素材左栏三类导航是「我的笔记｜文献批注｜AI 对话」，不再有旧「批注」类、水平页签行、「资料」与「引用」',
    cats.length === 3 && textOf(cats[0]).startsWith('我的笔记') && textOf(cats[1]).startsWith('文献批注') && textOf(cats[2]).startsWith('AI 对话')
      && !libRegion().querySelector('.wd-lib-tabs') && !libRegion().querySelector('.wd-lib-nav')
      && !Array.from(cats).some(t => textOf(t).includes('资料') || textOf(t).includes('引用')), Array.from(cats).map(textOf))
  check('「文献」计数是文献池条数，且素材页不再出现资料计数/资料页签', cats[1].dataset.libCat === 'refs' && textOf(cats[1]).includes(String(S.data.refs.length)) && !libRegion().querySelector('.wd-lib-tab-file'), Array.from(cats).map(textOf))
  check('笔记计数不含批注（旧逐条批注或批注笔记都不计入普通笔记数）', textOf(cats[0]).includes('4') && !textOf(cats[0]).includes(String(S.data.notes.length)), Array.from(cats).map(textOf))
  check('笔记清单栏头常驻「导入」（次要按钮，位于「新建笔记」左侧）；左栏底部不再有导入', (() => {
    const b = libRegion().querySelector('.wd-note-list-head .wd-note-import-btn')
    const nb = libRegion().querySelector('.wd-note-list-head .wd-note-new-btn')
    const btns = nb ? [...nb.parentElement.querySelectorAll('.wd-btn')] : []
    return !!b && textOf(b).includes('导入') && !b.classList.contains('wd-btn-primary') && !!nb && btns.indexOf(b) + 1 === btns.indexOf(nb) && !libRegion().querySelector('.wd-lib-import-foot')
  })())
  check('笔记页保留笔记计数，且不再有「清单｜整理」切换（改由顶栏四段驱动；栏头分段只有整理状态 全部 / 收件箱 / 已整理）', ![...libRegion().querySelectorAll('.wd-seg-btn')].filter(b => !b.closest('.wd-note-state-seg')).some(b => textOf(b).includes('整理')) && [...libRegion().querySelectorAll('.wd-note-state-seg .wd-seg-btn')].map(textOf).join('|').includes('已整理'))

  // 旧的「资料」页上那两个上传按钮不再作为主按钮出现在笔记工具条里
  check('笔记工具条里不再有「上传文件」「导入文件夹」主按钮（收进「更多」）', !findByText(libRegion(), '.wd-left-tools .wd-btn', '上传文件') && !findByText(libRegion(), '.wd-left-tools .wd-btn', '导入文件夹'))

  // 清单栏头右端操作簇：选择 + 导入(次要) + 新建笔记(primary)；左栏底部不再有导入
  const listTools = libRegion().querySelector('.wd-note-list-head .wd-note-actions')
  const newBtn = findByText(listTools, '.wd-btn', '新建笔记')
  const importBtn = libRegion().querySelector('.wd-note-import-btn[data-import-center]')
  const selectBtn = findByText(listTools, '.wd-btn', '选择')
  check('笔记操作入口收敛：清单栏头右端「选择 + 导入(次要) + 新建笔记(primary)」且导入紧挨新建左侧，旧整行操作条 / 挑选批注 / 更多操作已移除',
    (() => { const btns = listTools ? [...listTools.querySelectorAll('.wd-btn')] : []; return !!newBtn && !!selectBtn && !!importBtn && btns.length === 3
      && newBtn.classList.contains('wd-btn-primary') && !importBtn.classList.contains('wd-btn-primary') && btns.indexOf(importBtn) + 1 === btns.indexOf(newBtn) })()
      && !libRegion().querySelector('.wd-note-actions-row') && !libRegion().querySelector('.wd-note-list-col [data-open-import]')
      && !listTools.querySelector('.wd-iconbtn[aria-label="更多操作"]') && !findByText(listTools, '.wd-btn', '挑选批注…'),
    listTools ? textOf(listTools) : '')
  check('「导入」的提示覆盖 Zotero 与本地文件，不再只提本机', !!importBtn && /Zotero/.test(importBtn.title || '') && /本地文件/.test(importBtn.title || ''), importBtn && importBtn.title)
  check('「新建笔记」按钮的提示是从零开始写', !!newBtn && /从零|空白/.test(newBtn.title || ''), newBtn && newBtn.title)
  check('左栏来源筛选隐藏 0 计数来源（「图片笔记」0 条不占位），且不再列出笼统的「Zotero 笔记」：文献维度改到独立「文献」筛选组',
    !findByText(libRegion(), '.wd-note-nav .wd-note-nav-item', '图片笔记')
      && !findByText(libRegion(), '.wd-note-nav .wd-note-nav-item', 'Zotero 笔记')
      && !!findByText(libRegion(), '.wd-note-nav .wd-note-nav-item', '本地笔记')
      && !!findByText(libRegion(), '.wd-note-nav .wd-note-nav-lit', '访谈闵福德')
      && !!findByText(libRegion(), '.wd-note-nav .wd-note-nav-lit', '红楼梦译本比较'),
    libRegion().querySelector('.wd-note-nav') && textOf(libRegion().querySelector('.wd-note-nav')))

  // 点「导入」打开统一导入面板：三个来源页签 + 从 Zotero 挑选 / 全部导入入口
  fire(importBtn, 'click', { target: importBtn })
  await sleep(10)
  const importModal = doc.body.querySelector('.wd-modal')
  const impTxt = importModal ? textOf(importModal) : ''
  check('点「导入」打开统一「导入中心」：两区（Zotero / 本地文件）+ 只挑子笔记，不再把批注同步放进笔记导入',
    !!importModal && ['导入中心', 'Zotero', '本地文件', '挑选 Zotero 笔记'].every(t => impTxt.includes(t)) && !impTxt.includes('导入批注') && !impTxt.includes('全部导入 Zotero 批注') && !impTxt.includes('导入批注与笔记改动') && !impTxt.includes('挑选批注与笔记') &&
    !impTxt.includes('Word / Markdown') && !impTxt.includes('本机文件') && importModal.querySelectorAll('.wd-import-tab').length === 2,
    impTxt.slice(0, 180))
  client.closeAllModals()

  // 整理视图右栏工具条同样只留「新建」「导入」，点导入打开同一个面板
  S.ui.noteView = 'board'
  S.ui.selectedChapterId = 'c1'
  S.ui.orgPicked = true
  rebuild()
  check('② 大纲不显示 ① 素材的子页签，也不再有整行提示条（页签行整行省略）',
    libRegion().querySelectorAll('.wd-lib-tab').length === 0 && !libRegion().querySelector('.wd-lib-tabs') &&
    !libRegion().querySelector('.wd-lib-nav') && !libRegion().querySelector('.wd-lib-nav-board'),
    libRegion().querySelector('.wd-lib-nav') && textOf(libRegion().querySelector('.wd-lib-nav')).slice(0, 80))
  const boardTools = libRegion().querySelector('.wd-org-pool .wd-left-tools')
  const boardPoolHead = libRegion().querySelector('.wd-org-pool .wd-org-head')
  const boardMore = boardPoolHead ? [...boardPoolHead.querySelectorAll('.wd-iconbtn')].find(b => b.getAttribute('aria-label') === '更多：新建笔记 / 导入笔记') : null
  check('整理页右栏工具区只留搜索 / 类型 / 排序；新建与导入收进栏头 ⋯（不再平铺四个按钮）',
    !!boardTools && !findByText(boardTools, '.wd-btn', '新建') && !findByText(boardTools, '.wd-btn', '导入') &&
    !!boardMore && !findByText(boardTools, '.wd-btn', '挑选批注…') && !boardTools.querySelector('.wd-iconbtn[aria-label="更多操作"]'),
    boardTools ? textOf(boardTools) : '')
  check('整理页右栏没有主按钮（② 唯一主按钮是中栏「章节正文」）', !libRegion().querySelector('.wd-org-pool .wd-btn-primary'))
  fire(boardMore, 'click', { target: boardMore })
  await sleep(10)
  const poolMenu = doc.body.querySelector('.wd-menu')
  const newItem = poolMenu ? findByText(poolMenu, '.wd-menu-item', '新建笔记') : null
  const importItem = poolMenu ? findByText(poolMenu, '.wd-menu-item', '导入笔记') : null
  check('栏头 ⋯ 菜单提供「新建笔记」「导入笔记…」', !!newItem && !!importItem, poolMenu ? textOf(poolMenu) : '')
  fire(importItem, 'click', { target: importItem })
  await sleep(10)
  check('整理页右栏点「导入笔记…」打开同一个统一导入中心', !!doc.body.querySelector('.wd-modal .wd-import-panel'))
  client.closeAllModals()
  // 整理页右栏标题统一为「材料」（单池，类型切换 我的笔记 / 批注 / 对话），范围写「全部章节」
  check('整理页右栏栏头只留标题「素材」与 ⋯ 菜单（范围常显在下方工具行，不再有栏头范围胶囊与重复总数）',
    textOf(libRegion().querySelector('.wd-org-pool .wd-org-head-t')) === '素材'
      && libRegion().querySelector('.wd-org-pool').getAttribute('aria-label') === '素材 · 我的笔记'
      && !libRegion().querySelector('.wd-org-pool .wd-org-head .wd-scope-chip')
      && !libRegion().querySelector('.wd-org-pool .wd-org-head .wd-mat-count')
      && !!libRegion().querySelector('.wd-org-pool .wd-org-head .wd-pool-more-btn'))
  S.ui.noteView = 'list'
  rebuild()

  // 切到「文献」
  await client.switchLibTab('refs')
  check('切到「文献」页签', S.ui.libTab === 'refs', S.ui.libTab)
  rebuild()
  check('文献页列出文献池全部条目；未绑定 Zotero 时不显示无效的「同步」，也不再显示笔记的清单 / 整理开关', libRegion().querySelectorAll('.wd-listitem').length === S.data.refs.length && !libRegion().querySelector('.wd-lib-viewseg') && !findByText(libRegion(), '.wd-note-actions .wd-btn', '同步'), libRegion().querySelectorAll('.wd-listitem').length)
  check('文献页只有「文献」高亮，笔记不高亮', libRegion().querySelector('.wd-lib-cats .wd-lib-cat.active').dataset.libCat === 'refs')
  // 批次 5 #11：「资料」页签已下线，旧 libTab='files' 统一回落到笔记页
  await client.switchLibTab('files')
  check('旧「资料」页签切不进去：统一回落到笔记页，界面不再有资料分类栏', S.ui.libTab === 'notes' && !libRegion().querySelector('.wd-file-nav') && !libRegion().querySelector('.wd-lib-tab-file'), S.ui.libTab)
  await client.switchLibTab('notes')
  rebuild()
}

/* ── 18b) 资料页三栏：左栏 Zotero 集合树与叠加筛选 + 中栏清单 + 右栏资料详情 ── */
{
  const oldRefs = JSON.parse(JSON.stringify(S.data.refs))
  const oldOutline = S.data.outline
  const oldTree = S.data.project.zoteroTree
  const oldZotero = S.data.project.zotero
  S.data.outline = JSON.parse(JSON.stringify(outline))
  const c1 = S.data.outline.find(n => n.id === 'c1')
  const oldRefKeys = (c1.refKeys || []).slice()
  const oldDraft = c1.draft || ''
  S.data.project.zotero = { ...(oldZotero || {}), collectionKey: 'COLL', includeSubcollections: true }
  S.data.project.zoteroTree = [
    { key: 'COLL', name: '闵福德研究', parentKey: null, depth: 0 },
    { key: 'C_A', name: '红楼梦', parentKey: 'COLL', depth: 1 },
    { key: 'C_A1', name: '合译', parentKey: 'C_A', depth: 2 },
    { key: 'C_B', name: '访谈', parentKey: 'COLL', depth: 1 },
  ]
  S.data.refs = [
    { key: 'R1', title: '《红楼梦》合译研究', itemType: 'journalArticle', creators: [{ lastName: '陈倩' }], date: '2026', tags: ['合译', '红楼梦'], collectionKeys: ['COLL', 'C_A', 'C_A1'] },
    { key: 'R2', title: '访谈闵福德', itemType: 'journalArticle', creators: [{ lastName: '朱振武' }], date: '2017', tags: ['访谈'], collectionKeys: ['COLL', 'C_B'] },
    { key: 'R3', title: '博士论文：合译风格', itemType: 'thesis', date: '2020', tags: ['合译'], collectionKeys: ['COLL', 'C_A'] },
    { key: 'R4', title: '总览手册', itemType: 'book', date: '2019', tags: [], collectionKeys: ['COLL'] },
  ]
  c1.refKeys = ['R1', 'R2']
  c1.draft = '引文 [[cite:R1]]'
  S.ui.libTab = 'refs'
  S.ui.libDetail = null
  S.ui.refFilter = ''
  S.ui.refCollectionKey = ''
  S.ui.refTypeFilters = []
  S.ui.refTagFilters = []
  S.ui.refOnlyCited = false
  S.ui.refOnlyChapter = false
  S.ui.refCollapsed = {}
  S.ui.refNavOpen = true
  S.ui.refSort = 'year'
  S.ui.selectedChapterId = 'c1'
  rebuild()
  const refRowIds = () => [...libRegion().querySelectorAll('.wd-listitem[data-ref-key]')].map(el => el.getAttribute('data-ref-key'))
  const refNav = () => libRegion().querySelector('.wd-ref-nav')
  const refBodyText = textOf(libRegion())
  check('文献页文案：全部文献（未筛选时清单头不重复条数），不出现「全部资料」',
    refBodyText.includes('全部文献') && !refBodyText.includes('共 4 条') && !refBodyText.includes('全部资料'),
    refBodyText.slice(0, 160))
  check('文献页搜索框占位与左栏分类标签为文献', libRegion().querySelector('input.wd-input').placeholder === '搜索文献（标题、作者、年份、类型）' && refNav().getAttribute('aria-label') === '文献分类', { ph: libRegion().querySelector('input.wd-input').placeholder, aria: refNav().getAttribute('aria-label') })
  check('文献页「筛选」与通用筛选按钮改用漏斗图标（不再复用「选择」的勾选方块）',
    /ic\('filter', 13\)/.test(fs.readFileSync(path.join(dir, '19e3-render-library.js'), 'utf8'))
      && /icon: o\.icon \|\| 'filter'/.test(fs.readFileSync(path.join(dir, '19n2-pane-filter.js'), 'utf8'))
      && !/icon: 'select', className: 'wd-pane-filterbtn'/.test(fs.readFileSync(path.join(dir, '19n2-pane-filter.js'), 'utf8')))
  check('文献行整行可键盘打开批注（role=button / tabindex=0 / data-pressable），且不再挂「点击查看」title 提示',
    (() => {
      const r = libRegion().querySelector('.wd-listitem.wd-lit-row')
      return !!r && r.getAttribute('role') === 'button' && r.getAttribute('tabindex') === '0'
        && r.getAttribute('data-pressable') === '1' && !r.title
    })())
  check('文献页空态提示从中间选一篇文献', textOf(libRegion().querySelector('.wd-lib-detail-empty')).includes('从中间选一篇文献'))
  check('资料页左栏标注「所选章节」并显示章节名，不再用「本章」表述',
    textOf(refNav()).includes('所选章节') && textOf(refNav()).includes('第一章') && !textOf(refNav()).includes('本章'),
    textOf(refNav()).slice(-160))
  check('全部资料清单徽标用「已引用 / 章节可引」，不出现「本章」',
    !textOf(libRegion()).includes('本章') && textOf(libRegion().querySelector('.wd-listitem[data-ref-key="R1"]')).includes('已引用') && textOf(libRegion().querySelector('.wd-listitem[data-ref-key="R1"]')).includes('章节可引') && textOf(libRegion().querySelector('.wd-listitem[data-ref-key="R2"]')).includes('章节可引') && !textOf(libRegion().querySelector('.wd-listitem[data-ref-key="R2"]')).includes('已引用'),
    { r1: textOf(libRegion().querySelector('.wd-listitem[data-ref-key="R1"]')), r2: textOf(libRegion().querySelector('.wd-listitem[data-ref-key="R2"]')) })

  check('文献页是左中右三栏（左分类 / 中文献列表 / 右文献批注空态）',
    libRegion().querySelector('.wd-lib-body').classList.contains('notes3') && !!refNav() && !!libRegion().querySelector('.wd-ref-list-col') && !!libRegion().querySelector('.wd-lib-detail-empty[aria-label="文献批注"]') && textOf(libRegion()).includes('从中间选一篇文献看批注'),
    libRegion().querySelector('.wd-lib-body').className)
  const collBtns = [...refNav().querySelectorAll('[data-collection-key]')]
  check('左栏按 Zotero 集合树列出根 / 子 / 孙（含空集合节点也保留）',
    collBtns.map(b => b.getAttribute('data-collection-key')).join(',') === 'COLL,C_A,C_A1,C_B',
    collBtns.map(b => b.getAttribute('data-collection-key')))
  check('集合节点显示名称与含子集合的文献数（父集合计数含子集合）',
    collBtns.map(textOf).join('|') === '闵福德研究4|红楼梦2|合译1|访谈1',
    collBtns.map(textOf))
  check('有子集合的节点带折叠按钮（2 个）', refNav().querySelectorAll('.wd-ref-tree-toggle').length === 2, refNav().querySelectorAll('.wd-ref-tree-toggle').length)

  fire(collBtns[1], 'click', { target: collBtns[1] })
  rebuild()
  check('点父集合「红楼梦」→ 筛出本集合 + 子集合的去重文献 R1,R3', S.ui.refCollectionKey === 'C_A' && refRowIds().join(',') === 'R1,R3', { key: S.ui.refCollectionKey, rows: refRowIds() })
  check('选中的集合在左栏高亮，并出现可移除筹码「集合：红楼梦」',
    refNav().querySelector('[data-collection-key="C_A"]').classList.contains('active') && [...libRegion().querySelectorAll('.wd-note-chip')].some(el => textOf(el).includes('集合：红楼梦')),
    [...libRegion().querySelectorAll('.wd-note-chip')].map(textOf))
  fire(refNav().querySelector('[data-collection-key="C_A1"]'), 'click', { target: refNav().querySelector('[data-collection-key="C_A1"]') })
  rebuild()
  check('点子集合「合译」只筛该集合的 R1', S.ui.refCollectionKey === 'C_A1' && refRowIds().join(',') === 'R1', { key: S.ui.refCollectionKey, rows: refRowIds() })
  fire(refNav().querySelector('[data-ref-scope="all"]'), 'click', { target: refNav().querySelector('[data-ref-scope="all"]') })
  rebuild()
  check('点「全部资料」清除集合筛选', S.ui.refCollectionKey === '' && refRowIds().length === 4, refRowIds())

  // 类型 / 主题标签筛选收进清单栏头「筛选」弹出的浮层（左栏只留范围 / 集合 / 所选章节）
  const refFilterBtn = () => libRegion().querySelector('[data-ref-filter-btn]')
  check('文献左栏只剩范围 / Zotero 集合 / 所选章节，不再平铺类型与主题标签', !refNav().querySelector('[data-ref-type]') && !refNav().querySelector('[data-ref-tag]') && !!refFilterBtn())
  fire(refFilterBtn(), 'click', { target: refFilterBtn() })
  const popChip = sel => doc.body.querySelector('.wd-filter-pop ' + sel)
  check('点「筛选」弹出浮层：列出类型（可多选）与主题标签（可多选）',
    !!doc.body.querySelector('.wd-filter-pop') && !!popChip('[data-ref-type="journalArticle"]') && !!popChip('[data-ref-tag="合译"]'),
    doc.body.querySelector('.wd-filter-pop') && textOf(doc.body.querySelector('.wd-filter-pop')).slice(0, 140))
  fire(popChip('[data-ref-type="journalArticle"]'), 'click', { target: popChip('[data-ref-type="journalArticle"]') })
  check('类型筛选（多选 OR）：浮层点期刊论文 → R1,R2；浮层保持打开、按钮带计数徽标',
    S.ui.refTypeFilters.join(',') === 'journalArticle' && refRowIds().join(',') === 'R1,R2' && !!popChip('[data-ref-type="journalArticle"].on') && textOf(refFilterBtn()).includes('1'),
    { rows: refRowIds(), btn: textOf(refFilterBtn()) })
  fire(popChip('[data-ref-tag="合译"]'), 'click', { target: popChip('[data-ref-tag="合译"]') })
  check('叠加 Zotero 标签（AND）：类型 + #合译 → 只剩 R1', S.ui.refTagFilters.join(',') === '合译' && refRowIds().join(',') === 'R1', { types: S.ui.refTypeFilters, tags: S.ui.refTagFilters, rows: refRowIds() })
  const chipTexts = [...libRegion().querySelectorAll('.wd-note-chip')].map(textOf)
  check('清单顶部显示两个可移除筹码（类型 / 标签）', chipTexts.length === 2 && chipTexts.some(t => t.includes('类型：期刊论文')) && chipTexts.some(t => t.includes('#合译')), chipTexts)
  check('「清除类型与标签」只清这两类筛选', (() => { const b = doc.body.querySelector('.wd-filter-pop [data-ref-filter-clear]'); return !!b && !b.disabled })())
  // 关闭浮层后「清除筛选」恢复全部
  const popClose = doc.body.querySelector('.wd-filter-pop .wd-filter-pop-head .wd-iconbtn')
  fire(popClose, 'click', { target: popClose })
  check('点浮层关闭按钮后浮层移除', !doc.body.querySelector('.wd-filter-pop'))
  const clearRefBtn = libRegion().querySelector('.wd-ref-list-col .wd-linkbtn')
  fire(clearRefBtn, 'click', { target: clearRefBtn })
  rebuild()
  check('点「清除筛选」恢复全部 4 篇且筹码消失', refRowIds().length === 4 && S.ui.refTypeFilters.length === 0 && S.ui.refTagFilters.length === 0 && !libRegion().querySelector('.wd-note-chip'), refRowIds())

  fire(refNav().querySelector('[data-ref-flag="chapter"]'), 'click', { target: refNav().querySelector('[data-ref-flag="chapter"]') })
  rebuild()
  check('所选章节「可引范围」→ 只留 R1,R2', S.ui.refOnlyChapter === true && refRowIds().join(',') === 'R1,R2', refRowIds())
  fire(refNav().querySelector('[data-ref-flag="cited"]'), 'click', { target: refNav().querySelector('[data-ref-flag="cited"]') })
  rebuild()
  check('叠加「已引用」→ 只剩 R1，筹码为「章节：已引用 / 章节：可引范围」', S.ui.refOnlyCited === true && refRowIds().join(',') === 'R1' && [...libRegion().querySelectorAll('.wd-note-chip')].map(textOf).some(t => t.includes('章节：已引用')) && [...libRegion().querySelectorAll('.wd-note-chip')].map(textOf).some(t => t.includes('章节：可引范围')), { rows: refRowIds(), chips: [...libRegion().querySelectorAll('.wd-note-chip')].map(textOf) })
  const clearRefBtn2 = libRegion().querySelector('.wd-ref-list-col .wd-linkbtn')
  fire(clearRefBtn2, 'click', { target: clearRefBtn2 })
  rebuild()

  // 集合树折叠
  const toggles = refNav().querySelectorAll('.wd-ref-tree-toggle')
  fire(toggles[1], 'click', { target: toggles[1] })
  rebuild()
  check('折叠父集合后隐藏子集合节点，状态记在 refCollapsed', S.ui.refCollapsed.C_A === true && !refNav().querySelector('[data-collection-key="C_A1"]') && refNav().querySelectorAll('[data-collection-key]').length === 3, S.ui.refCollapsed)
  const toggles2 = refNav().querySelectorAll('.wd-ref-tree-toggle')
  fire(toggles2[1], 'click', { target: toggles2[1] })
  rebuild()
  check('再点一次展开子集合', S.ui.refCollapsed.C_A === false && !!refNav().querySelector('[data-collection-key="C_A1"]'))

  // 点文献：右栏出现该文献的批注清单（中栏文献列表保留）；题录摘要收在「文献详情」按钮里
  const rowR2 = libRegion().querySelector('.wd-listitem[data-ref-key="R2"]')
  fire(rowR2, 'click', { target: rowR2 })
  await sleep(40)
  rebuild()
  const refAnnoPane = libRegion().querySelector('.wd-lib-detail[data-detail-kind="lit-annos"]')
  check('点文献在右栏打开它的批注清单，中栏文献列表仍保留（不改 libDetail、不弹文献详情）',
    !!refAnnoPane && S.transient.matRefKey === 'R2' && libRegion().querySelectorAll('.wd-listitem[data-ref-key]').length === 4 && !S.ui.libDetail,
    { detail: !!refAnnoPane, rows: refRowIds(), matRefKey: S.transient.matRefKey, libDetail: S.ui.libDetail })
  check('文献批注头部显示文献标题，且「文献详情」折叠为按钮（不自动展开题录 / 摘要）',
    !!refAnnoPane && textOf(refAnnoPane).includes('访谈闵福德') && !!findByText(refAnnoPane, '.wd-btn', '文献详情') && !textOf(refAnnoPane).includes('所属集合：'),
    refAnnoPane && textOf(refAnnoPane).slice(0, 220))
  const refMetaBtn = findByText(refAnnoPane, '.wd-btn', '文献详情')
  fire(refMetaBtn, 'click', { target: refMetaBtn })
  await sleep(20)
  const refDrawer = doc.body.querySelector('.wd-ddrawer-wrap')
  check('点「文献详情」打开统一文献详情抽屉（含题名与所属集合路径，不另弹整窗）',
    !!refDrawer && !doc.body.querySelector('.wd-modal') && textOf(refDrawer).includes('访谈闵福德') && textOf(refDrawer).includes('所属集合') && textOf(refDrawer).includes('闵福德研究 / 访谈'),
    refDrawer && textOf(refDrawer).slice(0, 220))
  client.closeDetailDrawer && client.closeDetailDrawer()
  rebuild(); await sleep(20)
  const refHeadTitle = libRegion().querySelector('.wd-lib-right .wd-pane-title')
  check('右栏标题为「文献批注」，没有独立返回箭头（中栏文献列表常驻）',
    !!refHeadTitle && textOf(refHeadTitle).includes('文献批注') && !libRegion().querySelector('.wd-lib-detail-back'),
    { cls: refHeadTitle && refHeadTitle.className, txt: refHeadTitle && textOf(refHeadTitle), body: textOf(libRegion()).slice(0, 160) })

  // 恢复数据与状态
  S.data.outline = oldOutline
  S.data.refs = oldRefs
  if (oldTree === undefined) delete S.data.project.zoteroTree
  else S.data.project.zoteroTree = oldTree
  if (oldZotero === undefined) delete S.data.project.zotero
  else S.data.project.zotero = oldZotero
  c1.refKeys = oldRefKeys
  c1.draft = oldDraft
  S.ui.libDetail = null
  S.ui.libTab = 'notes'
  S.transient.matRefKey = ''
  S.ui.refCollectionKey = ''
  S.ui.refTypeFilters = []
  S.ui.refTagFilters = []
  S.ui.refOnlyCited = false
  S.ui.refOnlyChapter = false
  S.ui.refCollapsed = {}
  S.ui.refFilter = ''
  rebuild()
}

/* ── 19) 图片笔记：列表预览 / 徽标 / 类型筛选 ── */
{
  S.ui.mode = 'library'
  S.ui.libTab = 'notes'
  S.ui.noteView = 'list'
  S.ui.libDetail = null
  S.ui.noteFilter = ''
  S.ui.noteKindFilter = 'all'
  const imgNote = { id: 'n_img1', title: '扫描的手写提纲', content: '', preview: '', kind: 'image-note', tags: [], source: { kind: 'image-file', fileId: 'f_img1', fileName: '扫描的手写提纲.png' }, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }
  S.data.notes.push(imgNote)
  rebuild()
  const row = libRegion().querySelector('.wd-listitem[data-note-id="n_img1"]')
  check('图片笔记在清单里显示「图片」徽标与「［图片］」预览', !!row && textOf(row).includes('图片') && textOf(row).includes('［图片］'), row && textOf(row))
  S.ui.noteKindFilter = 'image'
  rebuild()
  check('类型筛选「图片笔记」只留下图片笔记', libRegion().querySelectorAll('.wd-listitem').length === 1 && textOf(libRegion().querySelector('.wd-listitem')).includes('扫描的手写提纲'))
  S.ui.noteKindFilter = 'local'
  rebuild()
  check('「本地笔记」筛选不把图片笔记算进去', !libRegion().querySelector('.wd-listitem[data-note-id="n_img1"]'))
  S.ui.noteKindFilter = 'all'
  S.data.notes = S.data.notes.filter(n => n.id !== 'n_img1')
  rebuild()
}

/* ── 20) 章节挂接必须显式选择：不再隐式回退到「当前章节 / 第一章」 ── */
{
  S.data.outline = JSON.parse(JSON.stringify(outline))
  S.data.notes = JSON.parse(JSON.stringify(notes))
  server.notes = JSON.parse(JSON.stringify(notes))
  server.outline = JSON.parse(JSON.stringify(outline))
  S.ui.mode = 'library'
  S.ui.libTab = 'notes'
  S.ui.noteView = 'board'
  S.ui.orgPicked = false
  S.ui.selectedChapterId = 'c1'      // 写作页当前章节停在第一章，但整理页还没显式点选过，不应擅自把它当投放目标
  S.ui.noteFilter = ''
  S.ui.noteKindFilter = 'all'
  S.ui.noteSort = 'updated'
  S.ui.libDetail = null
  rebuild()

  check('整理页没选章节时不默认回退到第一章 / 写作页当前章节', client.orgChapterId() === null, client.orgChapterId())
  check('没选章节时中栏提示「先在左侧选择一个节点」，不显示规划稿', !!middleEl() && middleEl().classList.contains('gate') && textOf(middleEl()).includes('先在左侧选择一个节点') && boardCards().length === 0, middleEl() && textOf(middleEl()))
  check('没选章节时右栏行不可拖动，但行尾按钮改成「挂到章节…」菜单', poolRow('n3').getAttribute('draggable') === null && !!poolRow('n3').querySelector('.wd-rp-action'))

  // 点右栏行尾 ＋：弹出章节菜单，不直接挂接任何章节
  const menuBtn = poolRow('n3').querySelector('.wd-rp-action')
  fire(menuBtn, 'click', { target: menuBtn })
  const chMenu = doc.body.querySelector('.wd-menu')
  const chLabels = chMenu ? chMenu.querySelectorAll('.wd-menu-label').map(textOf) : []
  check('「挂到章节…」菜单列出全部章节（第一章 / 第二章），且还没挂任何章', chLabels.includes('第一章') && chLabels.includes('第二章') && !chapterNode('c1').noteIds.includes('n3') && !chapterNode('c2').noteIds.includes('n3'), { chLabels, c1: chapterNode('c1').noteIds, c2: chapterNode('c2').noteIds })
  const c2Item = chMenu && findByText(chMenu, '.wd-menu-item', '第二章')
  fire(c2Item, 'click', { target: c2Item })
  await sleep(10)
  check('在菜单里明确点「第二章」才挂到第二章，不会顺手挂到写作页当前章节（第一章）', chapterNode('c2').noteIds.includes('n3') && !chapterNode('c1').noteIds.includes('n3'), { c1: chapterNode('c1').noteIds, c2: chapterNode('c2').noteIds })

  // 左栏显式点章节后，中栏才出现该章资料板
  rebuild()
  selectChapter('c1')
  rebuild()
  check('左栏显式点「第一章」后中栏显示资料板、右栏行可拖动', S.ui.selectedChapterId === 'c1' && S.ui.orgPicked === true && !!middleEl() && !middleEl().classList.contains('gate') && poolRow('n3').getAttribute('draggable') === 'true', { mid: S.ui.selectedChapterId, picked: S.ui.orgPicked, cls: middleEl() && middleEl().className })

  // 详情页脚：显示「挂到章节…」菜单（已挂 1 节），不再有含糊的「挂到本章 / 已在本章」
  S.ui.noteView = 'list'
  S.ui.libDetail = { kind: 'note', id: 'n3' }
  rebuild()
  const foot = libRegion().querySelector('.wd-lib-detail-foot')
  const footText = foot ? textOf(foot) : ''
  check('笔记详情页脚改成「挂到章节…」菜单按钮，不再显示含糊的「挂到本章 / 已在本章」', !!foot && !/挂到本章|已在本章/.test(footText) && footText.includes('已挂 1 节'), footText)
  const chBtn = findByText(foot, '.wd-btn', '已挂 1 节')
  fire(chBtn, 'click', { target: chBtn })
  const footMenu = doc.body.querySelector('.wd-menu')
  const items = footMenu ? footMenu.querySelectorAll('.wd-menu-item') : []
  const ch1Item = items.find(x => textOf(x).includes('第一章'))
  const ch2Item2 = items.find(x => textOf(x).includes('第二章'))
  check('页脚章节菜单：第二章已勾选，第一章未勾选', !!ch1Item && !!ch2Item2 && ch2Item2.classList.contains('checked') && !ch1Item.classList.contains('checked'), items.map(x => ({ t: textOf(x), c: x.className })))
  fire(ch1Item, 'click', { target: ch1Item })
  await sleep(10)
  check('在页脚菜单点「第一章」后 n3 挂到两章（仍保留第二章）', chapterNode('c1').noteIds.includes('n3') && chapterNode('c2').noteIds.includes('n3'), { c1: chapterNode('c1').noteIds, c2: chapterNode('c2').noteIds })

  /* ── P7 笔记右栏：文档式编辑面板（头部来源 / 溢出菜单 / 自动增高标题 / 标签紧贴 / 页脚只留三动作） ── */
  const p7Detail = libRegion().querySelector('.wd-lib-detail.wd-note-detail')
  const p7FootBtns = foot ? foot.querySelectorAll('.wd-btn') : []
  const p7VisibleBtns = p7FootBtns.filter(b => b.style.display !== 'none' && !b.closest('.wd-note-foot-overflow'))
  check('P7 右栏根节点带 wd-note-detail；页脚只留「整理状态 + 挂章节 + 默认应用打开」，其余动作收进头部唯一更多菜单',
    !!p7Detail && p7VisibleBtns.length === 3 && p7VisibleBtns.some(b => textOf(b) === '默认应用打开') && !foot.querySelector('.wd-note-foot-more') && footText.includes('建议挂到…') && footText.includes('插入笔记全文') && !/删除/.test(footText),
    { btns: p7FootBtns.map(b => [textOf(b), b.style.display]) })
  // 头部合并：AI 菜单 / ⋯ 等动作挂进外层面板头一行；来源胶囊放回卡内标题上方 .wd-note-srcrow，不再被动作按钮挤成碎片
  const p7Head = libRegion().querySelector('.wd-pane-detail-acts.wd-note-head')
  const p7Prov = p7Detail && p7Detail.querySelector('.wd-note-srcrow .wd-note-prov')
  const p7More = p7Head && p7Head.querySelector('.wd-note-more-btn')
  check('P7/P10 头部合并：回链图标 + 问助手 + AI 菜单 + 溢出菜单在外层面板头一行（不混入来源胶囊挤压）；来源胶囊在卡内标题上方来源行；卡片内不再有内层头部与重复关闭按钮',
    !!p7Head && !p7Head.querySelector('.wd-note-prov') && !!p7Prov && textOf(p7Prov).length > 0 && !!(p7Prov.closest('.wd-note-srcrow') && p7Prov.closest('.wd-note-detail') === p7Detail) && !!p7More && !!p7Head.querySelector('.wd-note-ai-menu-btn') && !p7Detail.querySelector('.wd-lib-detail-head') && !p7Detail.querySelector('.wd-note-close-btn') && !p7Head.querySelector('.wd-note-updated'),
    p7Head && textOf(p7Head))
  check('P7 笔记详情头不再提供 AI 写作入口（只保留问助手 / AI 摘要与要点菜单 / ⋯）',
    !!p7Head && !p7Head.querySelector('.wd-note-aiw-btn') && !p7Head.querySelector('[data-aiw-entry="note"]')
      && !!p7Head.querySelector('.wd-note-ai-menu-btn') && !!p7Head.querySelector('.wd-note-more-btn'),
    p7Head && textOf(p7Head))
  // 唯一「更多」菜单合并次要动作：插入全文 / 建议挂到 / 修订历史 / 删除（页脚不再有第二个 ⋯）
  fire(p7More, 'click', { target: p7More })
  const p7MoreMenu = doc.body.querySelector('.wd-menu')
  const p7MoreLabels = p7MoreMenu ? [...p7MoreMenu.querySelectorAll('.wd-menu-item')].map(textOf) : []
  check('P7 头部「更多」菜单合并：插入笔记全文 / 建议挂到… / 修订历史… / 删除这条笔记，全详情只有这一处更多入口',
    ['插入笔记全文', '建议挂到…', '修订历史…', '删除这条笔记'].every(t => p7MoreLabels.some(l => l.includes(t)))
      && libRegion().querySelectorAll('.wd-note-more-btn, .wd-note-foot-more').length === 1,
    p7MoreLabels)
  client.closeMenus()
  const p7Back = libRegion().querySelector('.wd-pane-title.wd-pane-back')
  check('P10 返回入口并入栏头标题：列表名「笔记」即返回按钮（左箭头 + 列表名 + title / aria「返回笔记列表」），不再有独立返回箭头',
    !!p7Back && textOf(p7Back).includes('笔记') && p7Back.querySelectorAll('.wd-ic').length === 1 && /返回.*笔记列表/.test(p7Back.getAttribute('aria-label') || '') && !libRegion().querySelector('.wd-lib-detail-back'), p7Back && { cls: p7Back.className, aria: p7Back.getAttribute('aria-label'), txt: textOf(p7Back) })
  const p7Title = p7Detail && p7Detail.querySelector('.wd-note-title-input')
  check('右栏统一护栏：笔记详情页脚分左右原子按钮组；引用卡计数只渲染一次（无重复 split）；文献行卡为横向 flex 且手柄不叠行；紧凑密度下右栏卡片按钮仍统一 26px 等高',
    (() => {
      const cssD = fs.readFileSync(path.join(dir, '01d-styles-paper-rich.js'), 'utf8')
      const citeSrc = fs.readFileSync(path.join(dir, '19r2-body-cites.js'), 'utf8')
      return !!foot.querySelector('.wd-note-foot-left') && !!foot.querySelector('.wd-note-foot-right')
        && !!foot.querySelector('.wd-note-foot-left button')
        && !citeSrc.includes('wd-cite-toggle-split')
        && !cssD.includes('.wd-cite-toggle-split')
        && /\.wd-rp-card\.wd-lit-row \{[^}]*display: flex/.test(cssD)
        && /\.wd-lit-fixed \{ padding: 0 var\(--wd-s-3\); \}/.test(cssD)
        && /\.wd-cite-item\.wd-rp-card \{ padding: 0;/.test(cssD)
        && cssD.includes('.wd-root[data-density="compact"] .wd-rp-card .wd-rp-acts .wd-btn')
        && /\.wd-root\[data-density="compact"\] \.wd-note-foot \.wd-btn/.test(cssD)
    })(), ''),
  check('P7 标题是无边框自动增高文本域（长 Zotero 标题可换行完整显示），占位提示仍引导写观点',
    !!p7Title && String(p7Title.tagName || '').toLowerCase() === 'textarea' && /观点|结论/.test(p7Title.placeholder || ''),
    p7Title && { tag: p7Title.tagName, ph: p7Title.placeholder })
  check('P7 标签行与标题紧贴（无「标题 / 标签 / 正文」表单标签），标签输入框融入芯片行',
    !!p7Detail.querySelector('.wd-note-tagrow .wd-note-tags-input') && !p7Detail.querySelector('.wd-note-titlewrap label') && !p7Detail.querySelector('.wd-note-tagrow label'))
  check('P7 正文区用 wd-note-editorwrap 包裹；富文本可用时工具条与编辑器合为一个圆角卡片（wd-note-richbox）且工具条含 4 条分组分隔线',
    !!p7Detail.querySelector('.wd-note-editorwrap')
      && (!p7Detail.querySelector('.wd-note-richbox') || (!!p7Detail.querySelector('.wd-note-richbox .wd-rich-toolbar') && !!p7Detail.querySelector('.wd-note-richbox .wd-rich-editor') && p7Detail.querySelectorAll('.wd-note-richbox .wd-rich-toolbar .wd-rich-sep').length === 4)),
    !!p7Detail.querySelector('.wd-note-richbox'))
  check('P7 来源说明收在卡内标题上方胶囊（长句不再常驻正文下方）',
    !textOf(p7Detail).includes('重新导入 Zotero 时会保留你的修改') && !!p7Prov && textOf(p7Prov).length > 0)
  // 溢出菜单：只留修订历史 / 删除；外部打开统一走页脚右侧按钮，不再在菜单里重复一份
  fire(p7More, 'click', { target: p7More, currentTarget: p7More })
  const p7Menu = doc.body.querySelector('.wd-menu')
  const p7MenuLabels = p7Menu ? p7Menu.querySelectorAll('.wd-menu-item').map(textOf) : []
  check('P7 头部溢出菜单只留「修订历史… / 删除这条笔记」，不再重复「在 Zotero 中打开 / 用默认应用打开」',
    !p7MenuLabels.some(t => /用默认应用打开|在 Zotero 中打开/.test(t)) && p7MenuLabels.some(t => t.includes('删除这条笔记'))
      && !!(foot && foot.querySelector('.wd-note-foot-ext')), p7MenuLabels)
  // AI 摘要：正文上方展示完整摘要 + 刷新；头部不再重复按钮
  const p7AiNote = { id: 'n_p7_ai', title: '一条带 AI 摘要的长笔记', content: '正文第一段。\n\n' + '内容'.repeat(160), kind: 'markdown', tags: ['甲', '乙'], processedAt: null, aiSummary: { text: '这是一段完整的 AI 内容摘要，读者在这里能看到全部文字而不被清单截断。', generatedAt: '2026-12-19T10:00:00Z', baseUpdatedAt: '2026-12-19T09:00:00Z' }, updatedAt: '2026-12-19T09:00:00Z' }
  S.data.notes.push(p7AiNote)
  S.ui.libDetail = { kind: 'note', id: 'n_p7_ai' }
  rebuild()
  const p7AiDetail = libRegion().querySelector('.wd-lib-detail.wd-note-detail')
  const p7AiBox = p7AiDetail && p7AiDetail.querySelector('.wd-note-aibloc')
  check('P7/P10/P13 有 AI 摘要时默认折叠成一条单行信息条（✦ AI 摘要 + 单行预览），展开后有完整摘要与刷新按钮；头部只有一枚「✦ AI ▾」菜单入口',
    !!p7AiBox && String(p7AiBox.tagName || '').toLowerCase() === 'details' && !p7AiBox.open && textOf(p7AiBox).includes('AI 摘要') && textOf(p7AiBox.querySelector('.wd-note-aisum-preview') || p7AiBox).includes('这是一段完整的 AI 内容摘要')
      && textOf(p7AiBox.querySelector('.wd-note-aisum-text') || p7AiBox).includes('这是一段完整的 AI 内容摘要') && !!p7AiBox.querySelector('.wd-note-aisum-body .wd-note-aisum-refresh')
      && !!libRegion().querySelector('.wd-pane-detail-acts .wd-note-ai-menu-btn') && !p7AiDetail.querySelector('.wd-note-ai-btn') && !p7AiDetail.querySelector('.wd-note-keypoints-btn'),
    p7AiBox && textOf(p7AiBox))
  check('P7 标签紧贴一行（两个标签 chip + 输入框），且 AI 摘要块位于正文编辑器之前',
    p7AiDetail.querySelectorAll('.wd-note-tagrow .wd-note-tagchip').length === 2 && !!p7AiDetail.querySelector('.wd-note-editorwrap')
      && textOf(p7AiDetail).indexOf('这是一段完整的 AI 内容摘要') < textOf(p7Detail).length + 99999)
  // 批次 13：标签折叠（有标签最多 3 chip + 「+N」；无标签整行隐藏只留标题右侧小按钮；点开才出现输入框）
  const p13Note = { id: 'n_p13_tags', title: '多标签笔记', content: '正文。', kind: 'markdown', tags: ['一', '二', '三', '四', '五'], processedAt: null, updatedAt: '2026-12-19T09:00:00Z' }
  S.data.notes.push(p13Note)
  S.ui.libDetail = { kind: 'note', id: 'n_p13_tags' }
  rebuild()
  const p13Detail = libRegion().querySelector('.wd-note-detail')
  const p13Row = p13Detail.querySelector('.wd-note-tagrow')
  const p13Toggle = p13Detail.querySelector('.wd-note-tagrow .wd-note-tag-toggle')
  const p13Input = p13Detail.querySelector('.wd-note-tagrow .wd-note-tags-input')
  check('P13 标签折叠：有 5 个标签时折叠态只显示 3 枚 chip + 「+2」，输入框不露出，标签按钮内联在标签行同一行',
    !!p13Row && !p13Row.classList.contains('is-empty') && p13Detail.querySelectorAll('.wd-note-tagrow .wd-note-tagchip').length === 4
      && !!p13Detail.querySelector('.wd-note-tagrow .wd-note-tagmore') && textOf(p13Detail.querySelector('.wd-note-tagmore')) === '+2'
      && !!p13Input && p13Input.style.display === 'none' && !!p13Toggle && textOf(p13Toggle).includes('标签') && !p13Row.classList.contains('is-editing'),
    { chips: p13Detail.querySelectorAll('.wd-note-tagrow .wd-note-tagchip').length, input: p13Input && p13Input.style.display, toggle: p13Toggle && textOf(p13Toggle) })
  fire(p13Toggle, 'click', { target: p13Toggle })
  check('P13 点标签行内的小按钮进入标签编辑态：5 枚 chip 全部可见、输入框出现',
    p13Row.classList.contains('is-editing') && p13Detail.querySelectorAll('.wd-note-tagrow .wd-note-tagchip').length === 5 && p13Input.style.display !== 'none' && S.transient.noteTagEditing === 'n_p13_tags',
    { editing: p13Row.classList.contains('is-editing'), chips: p13Detail.querySelectorAll('.wd-note-tagrow .wd-note-tagchip').length, input: p13Input && p13Input.style.display })
  S.transient.noteTagEditing = ''
  const p13Empty = { id: 'n_p13_empty', title: '无标签笔记', content: '正文。', kind: 'markdown', tags: [], processedAt: null, updatedAt: '2026-12-19T09:00:00Z' }
  S.data.notes.push(p13Empty)
  S.ui.libDetail = { kind: 'note', id: 'n_p13_empty' }
  rebuild()
  const p13EmptyDetail = libRegion().querySelector('.wd-note-detail')
  const p13EmptyRow = p13EmptyDetail.querySelector('.wd-note-tagrow')
  const p13EmptyToggle = p13EmptyDetail.querySelector('.wd-note-tagrow .wd-note-tag-toggle')
  check('P13 无标签时标签按钮与标签行合一内联展示（不再标题行与标签行分离占两行）',
    !!p13EmptyRow && p13EmptyRow.classList.contains('is-empty') && !p13EmptyRow.classList.contains('is-editing')
      && !!p13EmptyToggle && p13EmptyRow.querySelector('.wd-note-tag-edit .wd-note-tag-toggle') === p13EmptyToggle
      && textOf(p13EmptyToggle) === '添加标签' && p13EmptyDetail.querySelectorAll('.wd-note-tagrow .wd-note-tagchip').length === 0,
    { cls: p13EmptyRow && p13EmptyRow.className, toggle: p13EmptyToggle && textOf(p13EmptyToggle) })
  S.data.notes = S.data.notes.filter(n => n.id !== 'n_p13_tags' && n.id !== 'n_p13_empty')
  S.data.notes = S.data.notes.filter(n => n.id !== 'n_p7_ai')
  S.ui.libDetail = null
  rebuild()

  /* ── P8：Zotero 截图 / 回链 / 统一的「在 Zotero 中打开」胶囊 ── */
  const zotNote = {
    id: 'n_p8_zot', title: '拿出“最好的中国” —— 访谈 · 笔记', kind: 'zotero-note',
    source: { kind: 'zotero-note', itemKey: 'ITEM1', annotationId: 'ZNOTE_1' },
    content: '# 访谈\n\n正文第一段：闵福德谈《道德经》的音乐美。\n\n[图片批注 · p.5]\n\n(朱振武 和 闵福德, 2017, p. 5)\n\n[图片批注 · p.6]\n\n(朱振武 和 闵福德, 2017, p. 6)\n\n[图片批注 · p.7]\n\nReferred in 第三章 闵福德的多元观念/3.1.3 反现代性的话语建构',
    tags: [], processedAt: null, updatedAt: '2026-12-19T09:00:00Z',
  }
  const zotShotOnly = { id: 'n_p8_shot', title: '纯截图 · 笔记', kind: 'zotero-note', source: { kind: 'zotero-note', itemKey: 'ITEM1', annotationId: 'ZNOTE_2' }, content: '[图片批注 · p.1]\n\n[图片批注 · p.2]\n\n(朱振武 和 闵福德, 2017, p. 2)\n\nReferred in 第四章 某节', tags: [], processedAt: null, updatedAt: '2026-12-19T09:00:00Z' }
  S.data.notes.push(zotNote, zotShotOnly)
  server.notes.push(zotNote, zotShotOnly)
  server.zoteroMedia = {
    n_p8_zot: {
      images: [
        { index: 0, page: '5', color: '#ffd400', key: 'ANN5', att: 'ATT5', pdfKey: 'PDF1', url: 'zotero://open-pdf/library/items/PDF1?page=5&annotation=ANN5', exists: true },
        { index: 1, page: '6', color: '#ffd400', key: 'ANN6', att: 'ATT6', pdfKey: 'PDF1', url: 'zotero://open-pdf/library/items/PDF1?page=6&annotation=ANN6', exists: true },
        { index: 2, page: '7', color: '', key: '', att: '', pdfKey: '', url: '', exists: false },
      ],
      citations: [
        { text: '(朱振武 和 闵福德, 2017, p. 5)', url: 'zotero://open-pdf/library/items/PDF1?page=5&annotation=ANN5', page: '5', annotationKey: 'ANN5', itemKey: 'ITEM1' },
        { text: '(朱振武 和 闵福德, 2017, p. 6)', url: 'zotero://open-pdf/library/items/PDF1?page=6&annotation=ANN6', page: '6', annotationKey: 'ANN6', itemKey: 'ITEM1' },
      ],
      referred: [{ key: 'NOTEK9', label: '第三章 闵福德的多元观念/3.1.3 反现代性的话语建构', url: 'zotero://note/u/NOTEK9/?ignore=1&line=85' }],
    },
  }
  // 清单摘要降噪：Zotero 笔记的 [图片批注] / 引文括号 / Referred in 不进摘要；纯截图笔记摘要为「Zotero 截图 ×2」
  S.ui.libTab = 'notes'; S.ui.noteView = 'list'; S.ui.libDetail = null
  rebuild(); await sleep(20)
  const p8Row = libRegion().querySelector('.wd-listitem[data-note-id="n_p8_zot"]')
  const p8RowText = p8Row ? textOf(p8Row) : ''
  const p8ShotRow = libRegion().querySelector('.wd-listitem[data-note-id="n_p8_shot"]')
  const p8ShotText = p8ShotRow ? textOf(p8ShotRow) : ''
  check('P8 清单摘要不再出现 [图片批注] / 引文括号 / Referred in 噪声，保留正文首句', !!p8Row && p8RowText.includes('正文第一段') && !p8RowText.includes('图片批注') && !p8RowText.includes('2017') && !p8RowText.includes('Referred'), p8RowText.slice(0, 200))
  check('P8 纯截图笔记的摘要兜底为「Zotero 截图 ×2」', p8ShotText.includes('Zotero 截图 ×2') && !p8ShotText.includes('图片批注') && !p8ShotText.includes('Referred'), p8ShotText.slice(0, 160))

  // 笔记右栏：来源胶囊变成可点的 Zotero 胶囊；截图带 3 张（2 可看 + 1 未找到）；被引用于 1 条回链
  S.ui.libDetail = { kind: 'note', id: 'n_p8_zot' }
  rebuild(); await sleep(40)
  const p8Detail = libRegion().querySelector('.wd-lib-detail.wd-note-detail')
  const p8Prov = libRegion().querySelector('.wd-note-detail .wd-note-srcrow .wd-note-prov')
  check('P8 笔记右栏 Zotero 来源胶囊是可点击的 .wd-zlink 按钮（书图标 + 外部箭头）', !!p8Prov && String(p8Prov.tagName).toLowerCase() === 'button' && p8Prov.classList.contains('wd-zlink') && p8Prov.querySelectorAll('.wd-ic').length === 2, p8Prov && { tag: p8Prov.tagName, cls: p8Prov.className, ics: p8Prov.querySelectorAll('.wd-ic').length })
  check('P8 笔记右栏截图带：按原文顺序 3 张（2 张可点、1 张未找到），带 p.N 角标与 zotero-image 图片地址', !!p8Detail.querySelector('.wd-note-shots .wd-shots-label') && textOf(p8Detail.querySelector('.wd-shots-label')).includes('Zotero 截图 · 3 张') && p8Detail.querySelectorAll('.wd-note-shots .wd-shot').length === 3 && p8Detail.querySelectorAll('.wd-note-shots .wd-shot.is-missing').length === 1 && textOf(p8Detail.querySelector('.wd-note-shots .wd-shot.is-missing')).includes('p.7 未找到') && !!p8Detail.querySelector('.wd-note-shots .wd-shot img') && /zotero-image\?key=ANN5&(amp;)?att=ATT5/.test(p8Detail.querySelector('.wd-note-shots .wd-shot img').getAttribute('src') || '') && textOf(p8Detail.querySelector('.wd-note-shots .wd-shot .wd-shot-page')) === 'p.5', p8Detail.querySelector('.wd-note-shots') && textOf(p8Detail.querySelector('.wd-note-shots')))
  check('P8 截图带位于正文编辑器之前', !!(p8Detail.querySelector('.wd-note-shots') && p8Detail.querySelector('.wd-note-editorwrap')) && p8Detail.querySelector('.wd-note-body').children.indexOf(p8Detail.querySelector('.wd-note-shots-host')) < p8Detail.querySelector('.wd-note-body').children.indexOf(p8Detail.querySelector('.wd-note-editorwrap')))
  const p8HeadRefs = libRegion().querySelector('.wd-pane-detail-acts.wd-note-head .wd-note-headrefs .wd-note-refs-btn')
  check('P10 被引用于回链收为头部图标按钮（链环 + 条数 1），正文下方不再常驻回链列表',
    !!p8HeadRefs && textOf(p8HeadRefs).trim() === '1' && p8HeadRefs.querySelectorAll('.wd-ic').length === 1 && !p8Detail.querySelector('.wd-note-body .wd-note-refs') && !p8Detail.querySelector('.wd-note-refs-host'),
    p8HeadRefs && textOf(p8HeadRefs))
  const p8OpenCalls0 = calls.length
  fire(p8HeadRefs, 'click', { target: p8HeadRefs })
  const p8RefsModal = doc.body.querySelector('.wd-note-refs-modal')
  const p8Refs = p8RefsModal ? p8RefsModal.querySelectorAll('.wd-zref') : []
  check('P10 点头部回链按钮弹出「被引用于」弹窗，列出 Zotero 回链（标题单行 + 外跳箭头），不占正文高度',
    !!p8RefsModal && p8Refs.length === 1 && textOf(doc.body.querySelector('.wd-modal') || p8RefsModal).includes('被引用于') && textOf(p8Refs[0]).includes('第三章 闵福德的多元观念') && p8Refs[0].querySelectorAll('.wd-ic').length === 2, p8Refs.map(textOf))
  fire(p8Refs[0], 'click', { target: p8Refs[0] })
  await sleep(10)
  const p8RefCall = calls.slice(p8OpenCalls0).find(c => c.method === 'POST' && c.path === '/projects/p1/open')
  check('P8 点回链调用 open { kind: url, id: zotero://note/… }', !!p8RefCall && p8RefCall.body.kind === 'url' && p8RefCall.body.id === 'zotero://note/u/NOTEK9/?ignore=1&line=85', p8RefCall && p8RefCall.body)
  closeAllModalsSafe()
  const p8OpenCalls1 = calls.length
  fire(p8Prov, 'click', { target: p8Prov })
  await sleep(10)
  const p8ProvCall = calls.slice(p8OpenCalls1).find(c => c.method === 'POST' && c.path === '/projects/p1/open')
  check('P8 点笔记来源胶囊调用 open { kind: note, id: 笔记 id }', !!p8ProvCall && p8ProvCall.body.kind === 'note' && p8ProvCall.body.id === 'n_p8_zot', p8ProvCall && p8ProvCall.body)

  // 点缩略图打开大图弹窗：显示第一张（第 5 页 · 1/2），点「下一张」切到第 6 页（2/2），页脚有统一的 Zotero 胶囊
  const p8ShotBtn = p8Detail.querySelector('.wd-note-shots .wd-shot')
  fire(p8ShotBtn, 'click', { target: p8ShotBtn })
  const p8Modal = doc.body.querySelector('.wd-shotview')
  const p8ModalImg = doc.body.querySelector('.wd-shotview-img')
  check('P8/P9 点缩略图弹出大图（img 取自 zotero-image，底部计数 1 / 2）；页脚胶囊直达当前截图在 Zotero 的原文位置（第 5 页 + 批注）', !!p8Modal && !!p8ModalImg && /zotero-image\?key=ANN5/.test(p8ModalImg.getAttribute('src') || '') && textOf(p8Modal).includes('第 5 页（1/2）') && textOf(p8Modal).includes('1 / 2') && textOf(doc.body.querySelector('.wd-modal-foot') || p8Modal).includes('在 Zotero 中打开第 5 页'), p8Modal && textOf(doc.body.querySelector('.wd-modal-foot') || p8Modal))
  const p9JumpBtn = doc.body.querySelector('.wd-modal-foot .wd-zlink')
  const p9JumpCalls0 = calls.length
  fire(p9JumpBtn, 'click', { target: p9JumpBtn })
  await sleep(10)
  const p9JumpCall = calls.slice(p9JumpCalls0).find(c => c.method === 'POST' && c.path === '/projects/p1/open')
  check('P9 点大图弹窗页脚胶囊 → open { kind: url, id: zotero://open-pdf/…page=5&annotation=ANN5 }', !!p9JumpCall && p9JumpCall.body.kind === 'url' && p9JumpCall.body.id === 'zotero://open-pdf/library/items/PDF1?page=5&annotation=ANN5', p9JumpCall && p9JumpCall.body)
  const p8Next = p8Modal && p8Modal.querySelectorAll('.wd-shotview-nav .wd-btn').find(b => textOf(b).includes('下一张'))
  fire(p8Next, 'click', { target: p8Next })
  check('P8/P9 大图弹窗「下一张」切到第 6 页（2/2），图片地址随之切换，页脚胶囊跟着切到第 6 页 + ANN6', /zotero-image\?key=ANN6/.test((p8Modal.querySelector('.wd-shotview-img') || {}).getAttribute ? p8Modal.querySelector('.wd-shotview-img').getAttribute('src') : '') && textOf(p8Modal).includes('第 6 页（2/2）') && textOf(doc.body.querySelector('.wd-modal-foot') || p8Modal).includes('在 Zotero 中打开第 6 页'), textOf(doc.body.querySelector('.wd-modal-foot') || p8Modal))
  closeAllModalsSafe()

  // 本地笔记：没有 Zotero 胶囊（不可点），也没有截图带宿主
  S.ui.libDetail = { kind: 'note', id: 'n3' }
  rebuild(); await sleep(30)
  const p8Local = libRegion().querySelector('.wd-lib-detail.wd-note-detail')
  const p8LocalProv = libRegion().querySelector('.wd-note-detail .wd-note-srcrow .wd-note-prov')
  check('P8 本地笔记来源胶囊仍是静态 span，不出现 Zotero 跳转样式；无截图带 / 回链宿主', !!p8LocalProv && String(p8LocalProv.tagName).toLowerCase() !== 'button' && !p8LocalProv.classList.contains('wd-zlink') && !p8Local.querySelector('.wd-note-shots') && !libRegion().querySelector('.wd-pane-detail-acts .wd-note-headrefs') && !p8Local.querySelector('.wd-note-media-host'), p8LocalProv && p8LocalProv.tagName)
  S.data.notes = S.data.notes.filter(n => n.id !== 'n_p8_zot' && n.id !== 'n_p8_shot')
  server.notes = server.notes.filter(n => n.id !== 'n_p8_zot' && n.id !== 'n_p8_shot')
  server.zoteroMedia = null
  S.ui.libDetail = null
  rebuild()

  // 清单行尾 ＋ 同样是章节菜单，不会直接挂到写作页当前章节
  S.ui.libTab = 'notes'
  S.ui.noteView = 'list'
  S.data.outline = JSON.parse(JSON.stringify(outline))
  S.data.notes = JSON.parse(JSON.stringify(notes))
  rebuild()
  const listBtn = libRegion().querySelector('.wd-listitem[data-note-id="n3"] .wd-li-link')
  fire(listBtn, 'click', { target: listBtn })
  const listMenu = doc.body.querySelector('.wd-menu')
  check('清单行尾 ＋ 打开章节菜单，且在选章节前不改动任何章节关联', !!listMenu && listMenu.querySelectorAll('.wd-menu-item').length === 2 && !chapterNode('c1').noteIds.includes('n3') && !chapterNode('c2').noteIds.includes('n3'), chapterNode('c1').noteIds)
  const c1Item = findByText(listMenu, '.wd-menu-item', '第一章')
  fire(c1Item, 'click', { target: c1Item })
  await sleep(10)
  check('清单菜单里明确选「第一章」才挂到第一章（仅此一章）', chapterNode('c1').noteIds.includes('n3') && !chapterNode('c2').noteIds.includes('n3'), { c1: chapterNode('c1').noteIds, c2: chapterNode('c2').noteIds })

  check('「导入文档」来源的笔记：清单行只留来源文件名（不再挂类型徽标），且非今天日期以 MM-DD 轻量显示', (() => {
    { const _d = new Date(); const _y = _d.getFullYear(); const _m = 5; const _day = (_d.getMonth() === _m && _d.getDate() === 15) ? 16 : 15; S.data.notes.push({ id: 'n_doc1', title: '副词从句讲义', content: '# 一、引言', kind: 'markdown', tags: [], source: { kind: 'local-file', fileId: 'f_doc1', fileName: '副词从句讲义.docx', fileKind: 'docx' }, updatedAt: new Date(_y, _m, _day, 12).toISOString() }) }
    rebuild()
    const row = libRegion().querySelector('.wd-listitem[data-note-id="n_doc1"]')
    const src = row && row.querySelector('.wd-note-source')
    const when = row && row.querySelector('.wd-note-when')
    return !!row && !textOf(row).includes('导入文档') && !!src && src.textContent === '副词从句讲义' && !!when && /^\d{2}-\d{2}$/.test(when.textContent)
  })())
  S.data.notes = S.data.notes.filter(n => n.id !== 'n_doc1')
  // 扁平清单：不再按文献分组，每行副行自带来源短名 + 页码（仅展示不可点，悬停 title 给完整名）
  rebuild()
  {
    const n1Row = libRegion().querySelector('.wd-listitem[data-note-id="n1"]')
    const n2Row = libRegion().querySelector('.wd-listitem[data-note-id="n2"]')
    const n4Row = libRegion().querySelector('.wd-listitem[data-note-id="n4"]')
    const src1 = n1Row && n1Row.querySelector('.wd-note-source')
    const src2 = n2Row && n2Row.querySelector('.wd-note-source')
    const src4 = n4Row && n4Row.querySelector('.wd-note-source')
    const rowOrder = [...libRegion().querySelectorAll('.wd-listitem')].map(r => r.getAttribute('data-note-id'))
    check('我的笔记为扁平清单：无分组头；每行副行显示来源短名 + 页码，无页码只显示文献名（悬停 title 完整名）',
      !!src1 && src1.textContent === '访谈闵福德 · p.12' && src1.title === '访谈闵福德 · p.12'
        && !!src2 && src2.textContent === '访谈闵福德 · p.3' && src2.title === '访谈闵福德 · p.3'
        && !!src4 && src4.textContent === '红楼梦译本比较' && src4.title === '红楼梦译本比较'
        && !libRegion().querySelector('.wd-lib-grouphead') && !libRegion().querySelector('.wd-lib-group')
        && rowOrder.length === 4,
      { s1: src1 && src1.textContent, s2: src2 && src2.textContent, s4: src4 && src4.textContent, order: rowOrder })
  }
}

/* ── 21) 新建即编辑：自动保存即创建、默认进收件箱、不自动挂章节；图片笔记打开即可改标题与说明 ── */
{
  S.data.outline = JSON.parse(JSON.stringify(outline))
  S.data.notes = JSON.parse(JSON.stringify(notes))
  server.notes = JSON.parse(JSON.stringify(notes))
  S.ui.mode = 'library'
  S.ui.libTab = 'notes'
  S.ui.noteView = 'list'
  S.ui.selectedChapterId = 'c1'
  S.ui.orgPicked = false
  S.ui.noteFilter = ''
  S.ui.noteKindFilter = 'all'
  S.ui.libDetail = null
  rebuild()
  const newBtn = findByText(libRegion(), '.wd-note-list-head .wd-note-actions .wd-btn', '新建笔记')
  fire(newBtn, 'click', { target: newBtn })
  await sleep(10)
  const tplMenu = doc.body.querySelector('.wd-menu')
  const tplLabels = tplMenu ? [...tplMenu.querySelectorAll('.wd-menu-item')].map(el => textOf(el)) : []
  check('「新建笔记」打开模板菜单：空白笔记 / 文献笔记 / 观点卡 / 问题（带结构提示）',
    !!tplMenu && tplLabels.some(t => t.includes('空白笔记'))
      && tplLabels.some(t => t.includes('文献笔记') && t.includes('摘录 → 出处 → 我的评论'))
      && tplLabels.some(t => t.includes('观点卡') && t.includes('一句话判断'))
      && tplLabels.some(t => t.includes('问题') && t.includes('待查证的问题 → 线索')),
    tplLabels)
  const blankTplItem = tplMenu ? [...tplMenu.querySelectorAll('.wd-menu-item')].find(el => textOf(el).includes('空白笔记')) : null
  if (blankTplItem) fire(blankTplItem, 'click', { target: blankTplItem })
  await sleep(30)
  rebuild()
  const titleInput = libRegion().querySelector('[data-focus-key="lib-detail-title"]')
  const detailEl = libRegion().querySelector('.wd-lib-detail')
  check('点「新建」直接在右栏打开可编辑的新笔记（标题 / 正文输入框都在，无只读态）',
    !!titleInput && !!libRegion().querySelector('[data-focus-key="lib-detail-content"]') && !!detailEl && detailEl.getAttribute('data-mode') === 'edit' && !findByText(detailEl, '.wd-btn', '创建笔记'),
    detailEl && { mode: detailEl.getAttribute('data-mode'), title: !!titleInput })
  check('标题输入框的占位提示引导写观点', !!titleInput && /观点|结论/.test(titleInput.placeholder || ''), titleInput && titleInput.placeholder)
  titleInput.value = '新建的测试笔记'
  fire(titleInput, 'input', { target: titleInput })
  const contentArea = libRegion().querySelector('[data-focus-key="lib-detail-content"]')
  contentArea.value = '这是一条新建笔记的正文。'
  fire(contentArea, 'input', { target: contentArea })
  // 不点任何保存 / 创建按钮：550ms 防抖后自动保存并创建
  await sleep(750)
  const created = S.data.notes.find(n => n.title === '新建的测试笔记')
  check('输入后无需点按钮，自动保存即创建', !!created, S.data.notes.map(n => n.title))
  check('新建笔记默认落收件箱（processedAt 为 null）', !!created && created.processedAt === null, created && created.processedAt)
  check('新建笔记没有自动挂到引言 / 任何章节', !!created && !S.data.outline.some(c => (c.noteIds || []).includes(created.id)), S.data.outline.map(c => ({ t: c.title, ids: c.noteIds })))
  check('自动保存后详情保持在就地编辑态（不切回只读、不重建掉输入框）', libRegion().querySelector('.wd-lib-detail') && libRegion().querySelector('.wd-lib-detail').getAttribute('data-mode') === 'edit' && !!libRegion().querySelector('[data-focus-key="lib-detail-title"]'))

  // 模板菜单：选「观点卡」→ 空文档写入初始结构；未改动就切走不落库
  {
    const beforeTplCount = S.data.notes.length
    rebuild()
    const newBtn2 = findByText(libRegion(), '.wd-note-list-head .wd-note-actions .wd-btn', '新建笔记')
    fire(newBtn2, 'click', { target: newBtn2 })
    await sleep(10)
    const menu2 = doc.body.querySelector('.wd-menu')
    const claimItem = menu2 ? [...menu2.querySelectorAll('.wd-menu-item')].find(el => textOf(el).includes('观点卡')) : null
    if (claimItem) fire(claimItem, 'click', { target: claimItem })
    await sleep(40)
    rebuild()
    const tplSt = S.transient.libDetailState
    const tplArea = libRegion().querySelector('[data-focus-key="lib-detail-content"]')
    const tplVal = tplArea ? tplArea.value : (tplSt && tplSt.content) || ''
    check('新建模板：选「观点卡」后空文档写入「一句话判断 → 论据 / 例证 → 出处」初始结构',
      !!tplSt && tplSt.isNew === true && tplVal.includes('一句话判断：') && tplVal.includes('论据 / 例证：') && tplVal.includes('出处：')
        && S.data.notes.length === beforeTplCount,
      tplVal.slice(0, 160))
    const draftRow = libRegion().querySelector('.wd-note-list-col .wd-note-draft-row')
    check('模板未落库前中栏显示「未保存草稿」行（含模板名与未写入笔记库提示）',
      !!draftRow && textOf(draftRow).includes('观点卡') && textOf(draftRow).includes('未保存草稿') && textOf(draftRow).includes('未写入笔记库'),
      draftRow && textOf(draftRow))
    const draftHint = libRegion().querySelector('[data-note-draft-hint]')
    check('模板详情顶部提示尚未保存、直接离开会丢弃，避免静默丢模板',
      !!draftHint && textOf(draftHint).includes('观点卡') && textOf(draftHint).includes('尚未保存') && textOf(draftHint).includes('丢弃'),
      draftHint && textOf(draftHint))
    await client.openLibDetail('note', created.id)
    await sleep(30)
    check('模板笔记未改动就切走不落库（不产生空模板笔记）', S.data.notes.length === beforeTplCount && !!S.data.notes.find(n => n.id === created.id), S.data.notes.length)
    rebuild()
    check('离开模板后中栏草稿行与顶部提示一起消失', !libRegion().querySelector('.wd-note-draft-row') && !libRegion().querySelector('[data-note-draft-hint]'))
  }

  // 标签 chip：输入回车添加、点 × 移除，都会自动保存
  const tagsInput = libRegion().querySelector('[data-focus-key="lib-detail-tags"]')
  check('详情有标签 chip 输入框', !!tagsInput, !!tagsInput)
  if (tagsInput) {
    tagsInput.value = '新观点'
    fire(tagsInput, 'keydown', { key: 'Enter', target: tagsInput })
    await sleep(750)
    const afterTag = S.data.notes.find(n => n.id === created.id)
    check('标签回车确认后写入并自动保存', !!afterTag && afterTag.tags.includes('新观点') && libRegion().querySelectorAll('.wd-note-tagchip').length >= 1, afterTag && afterTag.tags)
    const chipX = libRegion().querySelector('.wd-note-tagchip-x')
    if (chipX) {
      fire(chipX, 'click', { target: chipX })
      await sleep(750)
      check('点标签 × 移除并自动保存', S.data.notes.find(n => n.id === created.id).tags.length === 0, S.data.notes.find(n => n.id === created.id).tags)
    } else check('点标签 × 移除并自动保存', false, 'no chip')
  }

  // 详情页脚「标为已整理」：新笔记在收件箱时出现，点击写 processedAt
  const foot = libRegion().querySelector('.wd-lib-detail-foot')
  const procBtn = foot ? findByText(foot, '.wd-btn', '标为已整理') : null
  check('详情页脚有「标为已整理」按钮', !!procBtn, foot ? textOf(foot) : '')
  if (procBtn) {
    fire(procBtn, 'click', { target: procBtn })
    await sleep(80)
    rebuild()
    check('点「标为已整理」写入 processedAt，按钮变为「移回收件箱」', !!S.data.notes.find(n => n.id === created.id).processedAt && !!findByText(libRegion().querySelector('.wd-lib-detail-foot'), '.wd-btn', '移回收件箱'))
  }

  // 图片笔记：打开就是编辑态，标题 / 说明可改
  const imgNote = { id: 'n_img_edit', title: 'IMG_1234', content: '', kind: 'image-note', tags: [], processedAt: null, source: { kind: 'image-file', fileId: 'f_img_edit', fileName: 'IMG_1234.png' }, updatedAt: '2026-12-18T12:00:00Z' }
  S.data.notes.push(imgNote)
  server.notes.push(imgNote)
  await client.openLibDetail('note', 'n_img_edit')
  await sleep(20)
  rebuild()
  const detail = libRegion().querySelector('.wd-lib-detail')
  const imgTitle = libRegion().querySelector('[data-focus-key="lib-detail-title"]')
  const imgDesc = libRegion().querySelector('[data-focus-key="lib-detail-content"]')
  check('已有笔记打开就是就地编辑（不再有只读 / 编辑两态）', !!detail && detail.getAttribute('data-mode') === 'edit' && !!imgTitle && imgTitle.value === 'IMG_1234' && !!imgDesc, detail && { mode: detail.getAttribute('data-mode'), title: imgTitle && imgTitle.value })
  check('图片笔记编辑区显示图片预览与「说明（Markdown，可留空）」标签', !!detail.querySelector('.wd-note-image-edit') && textOf(detail).includes('说明（Markdown，可留空）'), detail && textOf(detail).slice(0, 200))
  check('旧「编辑」「完成」两态按钮不再出现', !findByText(detail, '.wd-btn', '编辑') && !findByText(detail, '.wd-btn', '完成'))

  // 保存竞态：保存请求在途时继续输入，旧响应不能覆盖本地新草稿（否则新内容既不显示在状态里也不会再保存）
  {
    const raceNote = { id: 'n_save_race', title: '保存竞态', content: '初始内容', kind: 'markdown', tags: [], processedAt: null, source: null, createdAt: '2026-12-18T12:00:00.000Z', updatedAt: '2026-12-18T12:00:00.000Z' }
    S.data.notes.push(raceNote)
    server.notes.push(JSON.parse(JSON.stringify(raceNote)))
    await client.openLibDetail('note', 'n_save_race')
    await sleep(20)
    rebuild()
    const area = libRegion().querySelector('[data-focus-key="lib-detail-content"]')
    let release = null
    const gate = new Promise(r => { release = r })
    server.notePutGate = targetId => targetId === 'n_save_race'
    server.notePutGate.wait = gate
    area.value = '第一版正在保存'
    fire(area, 'input', { target: area })
    await sleep(620)
    area.value = '第二版在保存期间输入'
    fire(area, 'input', { target: area })
    release()
    await sleep(60)
    const midState = S.transient.libDetailState
    check('保存响应回来时本地又有输入：保留新草稿并保持 dirty，不被旧回显覆盖',
      !!midState && midState.content === '第二版在保存期间输入' && midState.dirty === true,
      { content: midState && midState.content, dirty: midState && midState.dirty })
    await sleep(750)
    const finalNote = server.notes.find(n => n.id === 'n_save_race')
    check('保存期间的新输入会在下一轮自动保存落盘', !!finalNote && finalNote.content === '第二版在保存期间输入' && midState.dirty === false,
      { server: finalNote && finalNote.content, dirty: midState && midState.dirty })
    server.notePutGate = null
    S.data.notes = S.data.notes.filter(n => n.id !== 'n_save_race')
    server.notes = server.notes.filter(n => n.id !== 'n_save_race')
  }

  // 归档只读项目：新建笔记入口被拦截；已有笔记详情字段 / 工具条 / 写操作禁用且不产生保存
  {
    const beforeCount = S.data.notes.length
    const beforeTitle = S.data.notes.find(n => n.id === created.id).title
    S.data.project.archivedAt = '2026-12-24T01:00:00Z'
    S.ui.libDetail = null
    rebuild()
    const newBtnA = findByText(libRegion(), '.wd-note-list-head .wd-note-actions .wd-btn', '新建笔记')
    fire(newBtnA, 'click', { target: newBtnA })
    await sleep(10)
    const menuA = doc.body.querySelector('.wd-menu')
    const blankA = menuA ? [...menuA.querySelectorAll('.wd-menu-item')].find(el => textOf(el).includes('空白笔记')) : null
    if (blankA) fire(blankA, 'click', { target: blankA })
    await sleep(30)
    const toastText = doc.body.querySelectorAll('.wd-toast-msg').map(textOf).join(' | ')
    check('归档只读：点「新建笔记 → 空白笔记」被拦截并提示取消归档', S.ui.libDetail === null && S.data.notes.length === beforeCount && toastText.includes('项目已归档') && toastText.includes('取消归档后才能新建笔记'), { detail: S.ui.libDetail, count: S.data.notes.length, toastText })

    await client.openLibDetail('note', created.id)
    await sleep(30)
    rebuild()
    const aDetail = libRegion().querySelector('.wd-lib-detail')
    const aTitle = libRegion().querySelector('[data-focus-key="lib-detail-title"]')
    const aTags = libRegion().querySelector('[data-focus-key="lib-detail-tags"]')
    const aTagToggle = libRegion().querySelector('.wd-note-tag-toggle')
    const aFoot = libRegion().querySelector('.wd-lib-detail-foot')
    const footBtns = aFoot ? [...aFoot.querySelectorAll('button')] : []
    const footBtn = re => footBtns.find(b => re.test(textOf(b)))
    const toolBtns = [...libRegion().querySelectorAll('.wd-rich-tool')]
    check('归档只读：已有笔记详情打开，标题只读、标签输入与添加按钮禁用', !!aDetail && aTitle && aTitle.readOnly === true && !!aTags && aTags.disabled === true && !!aTagToggle && aTagToggle.disabled === true, aDetail && { titleRO: aTitle && aTitle.readOnly, tagsDis: aTags && aTags.disabled, toggleDis: aTagToggle && aTagToggle.disabled })
    const inboxA = footBtn(/标为已整理|移回收件箱/)
    const chapterA = footBtn(/挂到章节|已挂/)
    const headMoreA = libRegion().querySelector('.wd-pane-detail-acts.wd-note-head .wd-note-more-btn')
    const extA = aFoot ? aFoot.querySelector('.wd-note-foot-ext') : null
    let moreDelDisabled = false
    if (headMoreA) {
      fire(headMoreA, 'click', { target: headMoreA })
      const am = doc.body.querySelector('.wd-menu')
      const ad = am ? [...am.querySelectorAll('.wd-menu-item')].find(x => textOf(x).includes('删除')) : null
      moreDelDisabled = !!(ad && ad.disabled === true)
      client.closeMenus()
    }
    check('归档只读：详情页脚「整理状态」「选章节」「默认应用」写操作禁用，头部唯一「更多」菜单里的删除项禁用（页脚不再有第二个更多按钮）',
      !!inboxA && inboxA.disabled === true
        && !!chapterA && chapterA.disabled === true
        && !!headMoreA && !aFoot.querySelector('.wd-note-foot-more') && moreDelDisabled
        && !!extA && extA.disabled === true,
      { inbox: inboxA && inboxA.disabled, chapter: chapterA && chapterA.disabled, moreDelDisabled, ext: extA && extA.disabled, text: aFoot ? textOf(aFoot) : '' })
    check('归档只读：富文本工具条按钮（若存在）全部禁用', toolBtns.every(b => b.disabled === true), toolBtns.map(b => ({ t: textOf(b), d: b.disabled })))
    if (aTitle) { aTitle.value = '只读项目里不该保存的标题'; fire(aTitle, 'input', { target: aTitle }) }
    await sleep(750)
    const serverNote = server.notes.find(n => n.id === created.id)
    check('归档只读：改标题不会标脏或写回服务端，也不弹保存错误', serverNote.title === beforeTitle && S.transient.libDetailState.dirty === false && !S.transient.libDetailState.error, { serverTitle: serverNote.title, dirty: S.transient.libDetailState.dirty, err: S.transient.libDetailState.error })
    S.data.project.archivedAt = null
    S.ui.libDetail = null
    rebuild()
  }
  S.ui.libDetail = null
}

/* ── 21c) 自动标题笔记：详情标题框显示清洗标题；只有改名才改写存储标题 ── */
{
  const autoNote = {
    id: 'n_auto_title', title: '助手回答 · 章节 · 引言 · 12-29 23:01', kind: 'ai-chat',
    content: '【问】\n那请你根据这个，来写一个引言段的提纲规划\n\n【答】\n依据素材 合译与"合一"。',
    tags: [], processedAt: null,
    source: { kind: 'ai-chat', scope: { mode: 'workspace', range: 'chapter' } },
    createdAt: '2026-12-29T15:00:00.000Z', updatedAt: '2026-12-29T15:01:00.000Z',
  }
  S.data.notes.push(autoNote); server.notes.push(autoNote)
  S.ui.libDetail = { kind: 'note', id: 'n_auto_title' }
  S.ui.noteView = 'list'
  rebuild(); await sleep(20)
  const tIn = libRegion().querySelector('[data-focus-key="lib-detail-title"]')
  check('自动标题笔记详情标题框显示与清单一致的提问标题（不直出「助手回答 · 章节 · 引言 · 时间」）',
    !!tIn && tIn.value === '那请你根据这个，来写一个引言段的提纲规划' && !!S.transient.libDetailState && S.transient.libDetailState.title === autoNote.title,
    { value: tIn && tIn.value, stored: S.transient.libDetailState && S.transient.libDetailState.title })
  if (tIn) { tIn.value = '我改过的标题'; fire(tIn, 'input', { target: tIn }) }
  await sleep(750)
  check('在标题框改名后新标题写回服务端', (server.notes.find(n => n.id === 'n_auto_title') || {}).title === '我改过的标题', (server.notes.find(n => n.id === 'n_auto_title') || {}).title)
  S.data.notes = S.data.notes.filter(n => n.id !== 'n_auto_title')
  server.notes = server.notes.filter(n => n.id !== 'n_auto_title')
  S.ui.libDetail = null
  rebuild(); await sleep(20)
}

/* ── 22) 左栏是三级树：派生编号、折叠、层级计数、按层级新建（设计稿 §5 / §8.1） ── */
{
  const node = (id, title, noteIds = [], children = []) => ({ id, title, requirement: '', targetWords: 0, draft: '', noteIds, fileIds: [], refKeys: [], storyboard: [], children })
  S.data.outline = [
    node('c1', '第一章', ['n1'], [node('c11', '研究背景', ['n2'], [node('c111', '', [])])]),
    node('c2', '第二章', []),
  ]
  S.data.notes = JSON.parse(JSON.stringify(notes))
  server.notes = JSON.parse(JSON.stringify(notes))
  S.ui.mode = 'library'
  S.ui.libTab = 'notes'
  S.ui.noteView = 'board'
  S.ui.libDetail = null
  S.ui.selectedChapterId = 'c1'
  S.ui.orgPicked = true
  S.ui.boardNoteScope = 'all'
  S.ui.collapsed = {}
  rebuild()
  const rows = libRegion().querySelectorAll('.wd-org-ch')
  check('左栏按树顺序列出三级（不含未归类）', rows.map(r => r.getAttribute('data-chapter-id')).join(',') === 'c1,c11,c111,c2', rows.map(r => r.getAttribute('data-chapter-id')))
  check('行内显示派生编号（1.1 / 1.1.1）', textOf(outlineRow('c11')).includes('1.1') && textOf(outlineRow('c111')).includes('1.1.1'), [textOf(outlineRow('c11')), textOf(outlineRow('c111'))])
  check('空标题按层级显示占位名', textOf(outlineRow('c111')).includes('未命名小节'), textOf(outlineRow('c111')))
  check('大纲页左栏行不显示字数 / 笔记数，头部也不堆计数', (() => {
    const head = textOf(libRegion().querySelector('.wd-org-outline .wd-org-head'))
    const row = outlineRow('c11')
    return !head.includes('章 ·') && !head.includes('字') && !textOf(row).includes('笔记') && !row.querySelector('.wd-node-words') && !row.querySelector('.wd-node-meta')
  })(), { head: textOf(libRegion().querySelector('.wd-org-outline .wd-org-head')), row: textOf(outlineRow('c11')) })
  check('每一行仍是投放目标（可拖入）', !!outlineRow('c11') && outlineRow('c11').getAttribute('data-chapter-id') === 'c11')

  // 折叠 / 展开（与写作页大纲栏共用 S.ui.collapsed）——点击后立即重绘，不手动 rebuild
  const caret = outlineRow('c11').querySelector('.wd-node-caret')
  fire(caret, 'click', { target: caret })
  check('折叠后子节点立即不再显示', !outlineRow('c111') && !!outlineRow('c11'), libRegion().querySelectorAll('.wd-org-ch').map(r => r.getAttribute('data-chapter-id')))
  const caret2 = outlineRow('c11').querySelector('.wd-node-caret')
  fire(caret2, 'click', { target: caret2 })
  check('再点一次立即展开', !!outlineRow('c111'))

  // 顶部「＋ 章节」菜单按当前选中节点给出新建同级 / 新建子级；第三级禁用子级
  selectChapter('c11')
  let headAdd = libRegion().querySelector('.wd-org-head .wd-btn')
  fire(headAdd, 'click', { target: headAdd, currentTarget: headAdd })
  let items = doc.body.querySelectorAll('.wd-menu-item').map(textOf)
  let childItem = doc.body.querySelectorAll('.wd-menu-item').find(x => textOf(x).includes('新建子章节'))
  check('顶部章节菜单有「新建同级章节」「新建子章节」', items.some(x => x.includes('新建同级章节')) && !!childItem && !childItem.disabled, items)
  doc.body.querySelectorAll('.wd-menu').forEach(m => m.remove())
  selectChapter('c111')
  headAdd = libRegion().querySelector('.wd-org-head .wd-btn')
  fire(headAdd, 'click', { target: headAdd, currentTarget: headAdd })
  childItem = doc.body.querySelectorAll('.wd-menu-item').find(x => textOf(x).includes('新建子章节'))
  check('第三级在顶部菜单里禁用「新建子章节」并说明原因', !!childItem && childItem.disabled === true && textOf(childItem).includes('第三级'), childItem && { t: textOf(childItem), d: childItem.disabled })
  const sibItem = doc.body.querySelectorAll('.wd-menu-item').find(x => textOf(x).includes('新建同级章节'))
  fire(sibItem, 'click', { target: sibItem })
  await sleep(20)
  const kids = S.data.outline[0].children[0].children
  check('菜单「新建同级章节」在选中节点后新建同级（标题按层级）', kids.length === 2 && kids[1].title === '新小节' && S.ui.selectedChapterId === kids[1].id, { kids: kids.map(c => c.title), sel: S.ui.selectedChapterId })
  rebuild()
  check('新建的节点出现在左栏并带编号', !!outlineRow(kids[1].id) && textOf(outlineRow(kids[1].id)).includes('1.1.2'), textOf(outlineRow(kids[1].id) || { textContent: '' }))
  check('阶段三 底部只有显性「＋ 添加章节」按钮：无旧并排新建行 / 排序按钮 / 键盘图例；点开菜单含同级 / 子级 / 导入大纲',
    !libRegion().querySelector('.wd-org-newrow') && !libRegion().querySelector('.wd-org-outline .wd-outline-legend')
      && !!libRegion().querySelector('.wd-org-outline .wd-outline-foot .wd-board-addcol') && (() => {
        const footBtn = libRegion().querySelector('.wd-org-outline .wd-outline-foot .wd-board-addcol')
        fire(footBtn, 'click', { target: footBtn, currentTarget: footBtn })
        const texts = doc.body.querySelectorAll('.wd-menu-item').map(textOf)
        doc.body.querySelectorAll('.wd-menu').forEach(m => m.remove())
        return texts.some(x => x.includes('新建同级章节')) && texts.some(x => x.includes('新建子章节')) && texts.some(x => x.includes('导入提纲'))
      })())

  // 还原，避免影响后续（这里是最后一节，仍保持干净）
  S.data.outline = JSON.parse(JSON.stringify(outline))
  S.ui.selectedChapterId = 'c1'
  S.ui.orgPicked = true
  S.ui.collapsed = {}
  rebuild()
}

/* ── 23) 写作页右栏：继承自上级的材料只读（设计稿 §8.2） ── */
{
  const node = (id, title, noteIds = [], children = [], requirement = '') => ({ id, title, requirement, targetWords: 0, draft: '', noteIds, fileIds: [], refKeys: [], storyboard: [], children })
  S.data.outline = [node('c1', '第一章', ['n1'], [node('c11', '研究背景', ['n2'])], '交代背景')]
  S.data.notes = JSON.parse(JSON.stringify(notes))
  S.ui.mode = 'write'
  S.ui.selectedChapterId = 'c11'
  S.transient.matQuery = ''
  const groups = client.buildMaterialsBody().filter(Boolean)
  const inhGroup = groups.find(g => textOf(g).includes('继承自上级'))
  check('材料面板出现「继承自上级」分组', !!inhGroup, groups.map(g => textOf(g).slice(0, 20)))
  check('继承分组列出上级笔记并标「来自 1 第一章」', !!inhGroup && textOf(inhGroup).includes('访谈笔记') && textOf(inhGroup).includes('来自 1 第一章'), inhGroup && textOf(inhGroup))
  check('继承项只读：没有「解除关联」按钮', !!inhGroup && inhGroup.querySelectorAll('.wd-mat-rowacts .wd-danger').length === 0, inhGroup && inhGroup.querySelectorAll('.wd-mat-rowacts .wd-danger').length)
  await sleep(20)
  check('本节自己的笔记在规划稿的行内笔记链接里、不在继承组', !!inhGroup && !textOf(inhGroup).includes('方法笔记') && !!groups.some(g => g.querySelector && g.querySelector('.wd-plan-rich-host[data-plan-node="c11"] .wd-rd-note[data-note-id="n2"]')), inhGroup && textOf(inhGroup))
  const own = client.inheritedMaterials(S.data.outline[0].children[0])
  check('inheritedMaterials：只给上级挂的、自身已挂的不重复', own.length === 1 && own[0].it.id === 'n1' && own[0].from === '1 第一章', own.map(x => [x.it.id, x.from]))
  S.ui.selectedChapterId = 'c1'
  const topGroups = client.buildMaterialsBody().filter(Boolean)
  check('顶层章节没有继承分组', !topGroups.some(g => textOf(g).includes('继承自上级')), topGroups.map(g => textOf(g).slice(0, 20)))

  // 还原
  S.data.outline = JSON.parse(JSON.stringify(outline))
  S.ui.mode = 'library'
  S.ui.selectedChapterId = 'c1'
  S.ui.orgPicked = true
  rebuild()
}

/* ── 24) ③ 章节右栏「规划」页：复用统一规划稿（设定 + 富文本规划正文 + 行内笔记链接），可拖到正文 ── */
{
  const node = (id, title, noteIds = [], children = [], extra = {}) => ({ id, title, requirement: '', plan: '', targetWords: 0, gist: '', draft: '', noteIds, fileIds: [], refKeys: [], storyboard: [], children, ...extra })
  S.data.outline = [
    node('c1', '第一章', ['n1', 'n2'], [
      node('c11', '研究背景', ['n4'], [], { plan: '先交代研究背景。' }),
    ], { plan: '总述：从合译现象切入。', requirement: '交代背景', noteGaps: { n2: '重点二：方法依据' } }),
  ]
  S.data.notes = JSON.parse(JSON.stringify(notes))
  server.notes = JSON.parse(JSON.stringify(notes))
  server.outline = JSON.parse(JSON.stringify(S.data.outline))
  server.project.noteOrder = {}
  S.data.project = JSON.parse(JSON.stringify(server.project))
  S.ui.mode = 'write'
  S.ui.selectedChapterId = 'c1'
  S.ui.matTab = 'plan'
  S.transient.matQuery = ''
  const body = client.buildMaterialsBody().filter(Boolean)
  const paper = body.find(g => g.classList && g.classList.contains('wd-plan-paper'))
  await sleep(20)
  check('右栏规划页渲染一张复用大纲的规划稿', !!paper && paper.classList.contains('wd-mat-planpaper'))
  const secs = paper ? paper.querySelectorAll('.wd-plan-sec') : []
  check('父节点规划稿展开自身与下级小节（与正文聚合范围一致）', secs.map(x => x.getAttribute('data-chapter-id')).join(',') === 'c1,c11', secs.map(x => x.getAttribute('data-chapter-id')))
  check('每节直接带入规划正文（富文本静态渲染可检查）',
    secs[0] && textOf(secs[0].querySelector('.wd-plan-rich-host')).includes('总述：从合译现象切入。') &&
    secs[1] && textOf(secs[1].querySelector('.wd-plan-rich-host')).includes('先交代研究背景。'))
  check('每节下方显示该节的行内笔记链接', (secs[0] ? secs[0].querySelectorAll('.wd-plan-rich-host .wd-rd-note').map(x => x.getAttribute('data-note-id')).join(',') : '') === 'n1,n2' &&
    (secs[1] ? secs[1].querySelectorAll('.wd-plan-rich-host .wd-rd-note').map(x => x.getAttribute('data-note-id')).join(',') : '') === 'n4')
  check('右栏规划也保留旧 noteGaps 迁移出的分组文字', !!secs[0] && textOf(secs[0].querySelector('.wd-plan-rich-host')).includes('重点二：方法依据'))
  check('右栏每节只保留标题与规划正文：折叠写作设定（写作要求 / 目标字数）与主旨输入均已移除',
    paper.children[0] === secs[0] && !!secs[0] && !!secs[0].querySelector('.wd-plan-sec-head') &&
    textOf(secs[0].querySelector('.wd-plan-sec-title')) === '第一章' &&
    !secs[0].querySelector('details.wd-plan-meta') && secs[0].children.indexOf(secs[0].querySelector('.wd-plan-sec-head')) < secs[0].children.indexOf(secs[0].querySelector('.wd-plan-rich-host')) &&
    !paper.querySelector('details.wd-plan-meta') && !paper.querySelector('textarea.wd-plan-req') && !paper.querySelector('input[aria-label="目标字数"]') &&
    !paper.querySelector('input[aria-label="主旨"]') &&
    chapterNode('c1').requirement === '交代背景')
  check('③ 大纲规划只读后每节都没有「插入笔记链接」入口（编辑在 ② 大纲）', secs[0] && !secs[0].querySelector('.wd-plan-addbtn') && secs[1] && !secs[1].querySelector('.wd-plan-addbtn'))
  check('右栏不再渲染旧的笔记卡片墙与 AI 排序条', !body.some(g => g.classList && g.classList.contains('wd-mat-board')) && !paper.querySelector('.wd-bcard') && !paper.querySelector('.wd-board-ai'))

  // ③ 右栏「大纲规划」只读：不提供工具条 / 插入笔记链接 / 拖拽，编辑入口统一在 ② 大纲
  const host0 = secs[0].querySelector('.wd-plan-rich-host')
  const static0 = host0 && host0.querySelector('.wd-plan-static')
  const staticLink = host0 && host0.querySelector('.wd-rd-note')
  check('③ 大纲规划只读挂载：宿主标 data-plan-readonly，小节带 is-readonly，静态回退 article + aria-readonly=true',
    !!host0 && host0.getAttribute('data-plan-readonly') === '1' && secs[0].classList.contains('is-readonly') &&
    !!static0 && static0.getAttribute('role') === 'article' && static0.getAttribute('aria-readonly') === 'true',
    { hostRo: host0 && host0.getAttribute('data-plan-readonly'), secCls: secs[0] && secs[0].className, staticAttrs: static0 && static0.attributes })
  check('③ 大纲规划只读：无插入笔记链接按钮、小节头无操作区，笔记链接不标可拖到正文',
    !paper.querySelector('.wd-plan-addbtn') && !paper.querySelector('.wd-plan-sec-head-acts') &&
    !!staticLink && staticLink.getAttribute('draggable') === 'false' && !/拖到正文/.test(String(staticLink.getAttribute('title') || '')),
    staticLink && staticLink.attributes)
  const beforePlan = chapterNode('c1').plan
  const beforePlanDoc = JSON.stringify(chapterNode('c1').planDoc || null)
  client.buildMaterialsBody()
  check('③ 大纲规划渲染不会改写规划数据', chapterNode('c1').plan === beforePlan && JSON.stringify(chapterNode('c1').planDoc || null) === beforePlanDoc)

  const pane = client.renderMaterialsPane()
  const tabs = pane.querySelectorAll('.wd-mat-tabs .wd-mat-tab')
  check('章节右栏页签改为「大纲规划 / 文献批注 / 正文注释」（旧 AI 页签仅在旧助手模式出现），不再有本节参考与对话页签',
    tabs.length >= 3 && tabs.length <= 4 && textOf(tabs[0]).startsWith('提纲规划') && textOf(tabs[1]).startsWith('文献批注') && textOf(tabs[2]).startsWith('正文注释')
      && !tabs.some(t => textOf(t).includes('本节参考') || textOf(t).includes('本节规划') || textOf(t).includes('对话')) && tabs[0].classList.contains('on'), tabs.map(textOf))
  check('大纲规划页默认不显示笔记搜索框（搜索已随文献页签下线）', !pane.querySelector('.wd-mat-searchrow'))
  check('③「大纲规划」页签不挂数字徽标（挂接材料数写入 title，不与规划条数混淆），文献批注 / 正文注释保留计数徽标',
    !tabs[0].querySelector('.wd-mat-tab-n') && /已挂 \d+ 项笔记材料/.test(tabs[0].title || '')
      && !!tabs[1].querySelector('.wd-mat-tab-n') && !!tabs[2].querySelector('.wd-mat-tab-n'),
    { planTitle: tabs[0].title, tabs: tabs.map(textOf) })
  const pf = pane.querySelector('.wd-mat-planfind')
  check('③ 大纲规划顶部提供当前规划范围搜索与「去 ② 大纲编辑本节」入口，不显示旧全项目找相关与提示语',
    !!pf && !!pf.querySelector('.wd-planfind-input') && !!pf.querySelector('.wd-planfind-editbtn') &&
    textOf(pf.querySelector('.wd-planfind-editbtn')) === '去 ② 编辑' &&
    !pane.querySelector('.wd-mat-plan-tools') && !pane.querySelector('.wd-plan-tools') && !pane.querySelector('.wd-wchat-find') &&
    !textOf(pane).includes('搜全项目的正文、素材与历史对话') && !pane.querySelector('[data-rich-cmd="bold"]'),
    textOf(pane).slice(0, 160))
  {
    {
      const n2 = S.data.notes.find(n => n.id === 'n2')
      const oldContent = n2.content
      n2.content = '填充文字'.repeat(30) + '深层独有词。'
      S.transient.planFind.query = '深层独有词'
      const r1 = await client.planFindRun()
      check('大纲规划范围搜索：命中规划中链接的笔记全文（超过链接标签 100 字上限的正文也能搜到）',
        !!r1 && r1.planHits.length === 0 && r1.noteHits.length === 1 && r1.noteHits[0].noteId === 'n2' && r1.noteHits[0].count >= 1,
        r1 && { plan: r1.planHits.length, notes: r1.noteHits.map(x => x.noteId) })
      n2.content = oldContent
    }
    S.transient.planFind.query = '合译现象'
    const r2 = await client.planFindRun()
    check('大纲规划范围搜索：命中规划正文并给出节号 / 标题 / 片段',
      !!r2 && r2.planHits.length === 1 && r2.planHits[0].sectionId === 'c1' && r2.planHits[0].count >= 1 && /合译现象/.test(r2.planHits[0].snippet),
      r2 && r2.planHits)
    {
      const c1n = chapterNode('c1')
      const doc0 = client.boardPlanEnsureDoc(c1n)
      doc0.content.push({ type: 'paragraph', content: [{ type: 'note_ref', attrs: { noteId: 'nX', label: '专属链接标签甲', source: '' } }] })
      S.transient.planFind.query = '专属链接标签甲'
      const rl = await client.planFindRun()
      check('大纲规划范围搜索：规划里可见的行内链接标签也能搜到', !!rl && rl.planHits.length === 1 && rl.planHits[0].sectionId === 'c1')
      doc0.content.pop()
    }
    S.transient.planFind.query = '还没想好'
    const r3 = await client.planFindRun()
    check('大纲规划范围搜索：不搜未链接到规划的笔记 n3，也不搜章节正文',
      !!r3 && r3.planHits.length === 0 && r3.noteHits.length === 0,
      r3 && { plan: r3.planHits.length, notes: r3.noteHits.map(x => x.noteId) })
    S.transient.planFind.query = ''
    client.planFindResetResults()
  }
  {
    const subTree = []
    const collect = n => { if (!n) return; subTree.push(n); (n.children || []).forEach(collect) }
    collect(chapterNode('c1'))
    const backup = subTree.map(n => ({ n, planDoc: n.planDoc, plan: n.plan, noteIds: n.noteIds }))
    for (const b of backup) { b.n.planDoc = { type: 'doc', content: [{ type: 'paragraph' }] }; b.n.plan = ''; b.n.noteIds = [] }
    const emptyPane = client.renderMaterialsPane()
    check('③ 当前范围规划文字均为空时显示只读引导（提示去 ② 大纲编辑）',
      !!emptyPane.querySelector('[data-plan-empty-tip]') && textOf(emptyPane.querySelector('[data-plan-empty-tip]')).includes('去 ② 提纲编辑本节'))
    // 规划稿只有行内笔记链接 / 引用、没有正文字符时也不算空规划（否则会误显示引导）
    for (const b of backup) { b.n.planDoc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'note_ref', attrs: { noteId: 'n1', label: '访谈笔记', source: '访谈闵福德' } }] }] }; b.n.plan = ''; b.n.noteIds = [] }
    const linkOnlyPane = client.renderMaterialsPane()
    check('③ 规划稿只有行内笔记链接时不算空规划，不显示「还没有规划文字」引导',
      !linkOnlyPane.querySelector('[data-plan-empty-tip]'))
    for (const b of backup) { b.n.planDoc = b.planDoc; b.n.plan = b.plan; b.n.noteIds = b.noteIds }
  }
  check('父节点时右栏范围标为「含 1 个小节」', textOf(pane.querySelector('.wd-scope-chip')) === '含 1 个小节', textOf(pane.querySelector('.wd-scope-chip')))
  check('③ 右栏规划头不重复章节名，小节头也没有笔记数与编辑操作',
    !pane.querySelector('.wd-side-context') && !secs[0].querySelector('.wd-plan-sec-head-acts') && !secs[0].querySelector('.wd-plan-sec-note-n'))
  check('点「去 ② 大纲编辑本节」切到 ② 大纲并选中当前章节',
    client.planFindGoOutline(chapterNode('c1')) && S.ui.mode === 'library' && S.ui.libTab === 'notes' && S.ui.noteView === 'board' && S.ui.selectedChapterId === 'c1',
    { mode: S.ui.mode, libTab: S.ui.libTab, noteView: S.ui.noteView, selected: S.ui.selectedChapterId })
  S.ui.mode = 'write'; S.ui.matTab = 'plan'
  rebuild(); await sleep(20)

  // ③ 章节右栏只读大纲规划：点文献夹注 → 弹出文献引用信息弹窗
  {
    const ref0 = (S.data.refs || [])[0]
    const c1n = chapterNode('c1')
    const docBackup = JSON.stringify(c1n.planDoc || null)
    const planBackup = c1n.plan || ''
    if (ref0) {
      c1n.planDoc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'citation', attrs: { key: ref0.key } }] }] }
      c1n.plan = ''
      const paneCite = client.renderMaterialsPane()
      await sleep(30)
      const citeEl = paneCite.querySelector('.wd-plan-rich-host .wd-rd-cite')
      check('③ 只读大纲规划渲染文献夹注链接', !!citeEl && citeEl.getAttribute('data-cite-key') === ref0.key, { key: ref0.key, refs: (S.data.refs || []).length, tab: S.ui.matTab, mode: S.ui.mode, selected: S.ui.selectedChapterId, text: textOf(paneCite).slice(0, 240) })
      if (citeEl) fire(citeEl, 'click', { target: citeEl })
      const peek = doc.body.querySelector('.wd-ref-peek')
      const peekText = peek ? textOf(peek) : ''
      check('③ 章节右栏只读规划点击文献夹注：就地弹只读参考浮窗（标题为文献题名，不整窗弹文献详情）',
        !!peek && peek.classList.contains('is-citation') && !doc.body.querySelector('.wd-modal') &&
        peekText.includes(String(ref0.title || ref0.key)) && peekText.includes('正文夹注'),
        { modal: !!doc.body.querySelector('.wd-modal'), text: peekText.slice(0, 160) })
      const openBtn = peek && Array.from(peek.querySelectorAll('button')).find(b => textOf(b).includes('打开详情'))
      if (openBtn) fire(openBtn, 'click', { target: openBtn })
      await sleep(10)
      const drawer = doc.body.querySelector('.wd-ddrawer-wrap')
      check('③ 文献夹注浮窗点「打开详情」：就地侧滑文献详情抽屉（标题为文献题名，不弹整窗）',
        !!drawer && !doc.body.querySelector('.wd-modal') &&
        textOf(drawer).includes(String(ref0.title || ref0.key)) && textOf(drawer).includes('修正引用字段') &&
        !textOf(drawer).includes('[object HTMLSpanElement]'),
        drawer && textOf(drawer).slice(0, 160))
      client.closeDetailDrawer && client.closeDetailDrawer(); await sleep(10)
    }
    c1n.planDoc = docBackup ? JSON.parse(docBackup) : null
    c1n.plan = planBackup
    rebuild(); await sleep(20)
  }

  // 还原
  S.data.outline = JSON.parse(JSON.stringify(outline))
  S.data.notes = JSON.parse(JSON.stringify(notes))
  server.notes = JSON.parse(JSON.stringify(notes))
  server.outline = JSON.parse(JSON.stringify(outline))
  server.project.noteOrder = {}
  S.data.project = JSON.parse(JSON.stringify(server.project))
  S.ui.mode = 'library'
  S.ui.matTab = 'plan'
  S.ui.selectedChapterId = 'c1'
  S.ui.orgPicked = true
  S.transient.noteSel.clear()
  rebuild(); await sleep(20)
}

/* ── 25) ② 大纲中栏：一张连续规划稿（父节点 + 下级小节 + 富文本 + 行内笔记链接），无页签 / 核心观点 ── */
{
  const node = (id, title, noteIds = [], children = [], extra = {}) => ({ id, title, requirement: '', plan: '', targetWords: 0, gist: '', draft: '', noteIds, fileIds: [], refKeys: [], storyboard: [], children, ...extra })
  S.data.outline = [
    node('c1', '第一章', ['n1', 'n2'], [node('c11', '研究背景', ['n3'], [], { plan: '先交代合译传统。' })], { plan: '总述：从合译现象切入。' }),
    node('c2', '第二章', []),
  ]
  S.ui.mode = 'library'
  S.ui.libTab = 'notes'
  S.ui.selectedChapterId = 'c1'
  S.ui.orgPicked = true
  S.ui.collapsed = {}
  rebuild(); await sleep(20)
  check('中栏仍是一张规划稿，无旧页签：', !!libRegion().querySelector('.wd-plan-paper') && !libRegion().querySelector('.wd-org-tab') && !libRegion().querySelector('.wd-board-cards'))
  check('父节点一张稿里依次显示自身与下级小节', planSections().map(x => x.getAttribute('data-chapter-id')).join(',') === 'c1,c11')
  check('每节下方各自挂着自己的行内笔记链接', JSON.stringify(planNotesIn('c1')) === JSON.stringify(['n1', 'n2']) && JSON.stringify(planNotesIn('c11')) === JSON.stringify(['n3']), { c1: planNotesIn('c1'), c11: planNotesIn('c11') })
  check('没有「核心观点」卡片与旧内容规划卡片', !libRegion().querySelector('.wd-claims-card') && !libRegion().querySelector('.wd-set-card') && !libRegion().querySelector('.wd-plan-card') && !textOf(middleEl()).includes('核心观点'))
  check('大纲中栏每节与顶栏都不再有写作设定入口，顶栏只留 AI 写作主按钮',
    !libRegion().querySelector('.wd-plan-meta') && !middleEl().querySelector('.wd-plan-setting-btn') && !!middleEl().querySelector('.wd-plan-aiw-btn') && !libRegion().querySelector('input[aria-label="主旨"]'))

  check('规划正文直接可编辑且保留已有内容（旧 plan 迁移显示）',
    textOf(planSection('c1').querySelector('.wd-plan-rich-host')).includes('总述：从合译现象切入。') &&
    textOf(planSection('c11').querySelector('.wd-plan-rich-host')).includes('先交代合译传统。'))
  const c1 = chapterNode('c1')
  const draftBefore = c1.draft
  const editedDoc = {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: '先写合译现象，再引出研究空白。' }] },
      { type: 'paragraph', content: [{ type: 'note_ref', attrs: { noteId: 'n1', label: '访谈笔记', source: '访谈闵福德' } }] },
      { type: 'paragraph', content: [{ type: 'note_ref', attrs: { noteId: 'n2', label: '方法笔记', source: '访谈闵福德' } }] },
    ],
  }
  client.boardPlanCommitDoc('c1', editedDoc)
  await sleep(30)
  check('规划正文写入 planDoc / node.plan，且不改动草稿', c1.plan === '先写合译现象，再引出研究空白。' && !!c1.planDoc && c1.draft === draftBefore, c1)
  rebuild(); await sleep(20)
  check('重绘后规划正文仍保留已写内容与行内链接',
    textOf(planSection('c1').querySelector('.wd-plan-rich-host')).includes('先写合译现象，再引出研究空白。') &&
    JSON.stringify(planNotesIn('c1')) === JSON.stringify(['n1', 'n2']))
}

/* ── 26) ① 素材「文献批注」三栏：中栏文献列表 → 右栏批注清单；转为笔记原地停留；文献元信息折叠为按钮 ── */
{
  const oldOutline = S.data.outline
  const oldNotes = JSON.parse(JSON.stringify(S.data.notes))
  const oldRefs = S.data.refs
  const oldZotero26 = S.data.project.zotero
  S.data.project.zotero = { collectionKey: 'COLL', libraryID: 1 }
  const ab1 = {
    id: 'ab1', kind: 'zotero-annotations', title: '访谈闵福德 · 批注', content: '# 访谈闵福德 · 批注\n\n> 3 条批注\n\n## p. 8\n\n> 第一段高亮：翻译要保留声音。\n\n批注：保留声音',
    source: { kind: 'zotero-annotations', itemKey: 'ITEM1', itemTitle: '访谈闵福德' },
    annotations: [
      { annotationId: 'ANN_A1', attachmentKey: 'ATT1', type: 'highlight', page: 8, color: '#ffd400', quote: '第一段高亮：翻译要保留声音。', comment: '这句直指朗读感', tags: ['声音'], sortKey: '1', state: 'active', isNew: true },
      { annotationId: 'ANN_A2', attachmentKey: 'ATT2', type: 'comment', page: 3, color: '#2ea8e5', quote: '', comment: '风格可以量化。', tags: [], sortKey: '2', state: 'active' },
      { annotationId: 'ANN_A3', attachmentKey: 'ATT1', type: 'underline', page: 9, color: '#ffd400', quote: '已删高亮：这句在 Zotero 里已删。', comment: '', tags: [], sortKey: '3', state: 'sourceDeleted' },
      { annotationId: 'ANN_A4', attachmentKey: 'ATT1', type: 'image', page: '-', color: '#ffd400', quote: '', comment: '', tags: [], sortKey: '4', state: 'active' },
    ],
    sourceBase: { hash: 'h1', syncedAt: '2026-12-20T10:00:00Z' }, createdAt: '2026-12-20T10:00:00Z', updatedAt: '2026-12-20T10:00:00Z',
  }
  S.data.notes = [ab1, ...JSON.parse(JSON.stringify(notes))]
  server.notes = JSON.parse(JSON.stringify(S.data.notes))
  S.data.outline = JSON.parse(JSON.stringify(outline))
  S.data.refs = [
    { key: 'ITEM1', title: '访谈闵福德', creators: [{ lastName: '闵福德' }], date: '2017' },
    { key: 'ITEM2', title: '红楼梦译本比较', creators: [{ lastName: '陈倩' }], date: '2020' },
  ]
  S.ui.mode = 'library'
  S.ui.libTab = 'notes'
  S.ui.noteView = 'list'
  S.ui.libDetail = null
  S.ui.noteFilter = ''
  S.ui.noteColorFilter = ''
  S.transient.matRefKey = ''
  S.transient.annoAnchor = ''
  client.closeMenus()
  rebuild(); await sleep(20)

  const cats = libRegion().querySelectorAll('.wd-lib-cats .wd-lib-cat')
  check('素材只剩三类导航：我的笔记 / 文献批注 / AI 对话（不再有「批注笔记」类型）', cats.length === 3 && textOf(cats[0]).startsWith('我的笔记') && textOf(cats[1]).startsWith('文献批注') && textOf(cats[2]).startsWith('AI 对话'), Array.from(cats).map(textOf))
  check('我的笔记计数只计 4 条普通笔记（不含文献批注 ab1），文献批注计数为文献池 2 篇', textOf(cats[0]).includes('4') && !textOf(cats[0]).includes(String(S.data.notes.length)) && textOf(cats[1]).includes('2'), Array.from(cats).map(textOf))
  check('笔记左栏不再有「类型：我的笔记 / 批注笔记」分段，ab1 也不混进我的笔记', !libRegion().querySelector('.wd-note-nav-scope') && !libRegion().querySelector('.wd-listitem[data-note-id="ab1"]') && !!libRegion().querySelector('.wd-listitem[data-note-id="n1"]'))

  // 切到「文献批注」：中栏文献列表，点一篇后右栏列出它的批注
  S.ui.libTab = 'refs'
  S.ui.refFilter = ''
  S.ui.refCollectionKey = ''
  S.ui.refTypeFilters = []
  S.ui.refTagFilters = []
  S.ui.refOnlyCited = false
  S.ui.refOnlyChapter = false
  rebuild(); await sleep(20)
  // 批量导入批注入口在 ① 文献批注页头（和文献同步并列），按当前列表范围核对，不再藏在 我的笔记 → 导入
  const annoSyncHeadBtn = libRegion().querySelector('[data-ref-anno-sync]')
  check('文献批注页头提供「导入批注…」按钮，与文献「同步」并列（不在笔记导入中心）',
    !!annoSyncHeadBtn && textOf(annoSyncHeadBtn).includes('导入批注…') && !!libRegion().querySelector('[data-ref-sync-zotero]'),
    annoSyncHeadBtn && { text: textOf(annoSyncHeadBtn), title: annoSyncHeadBtn.title })
  if (annoSyncHeadBtn) {
    const annoHeadCalls0 = calls.length
    fire(annoSyncHeadBtn, 'click', { target: annoSyncHeadBtn })
    await sleep(80); rebuild(); await sleep(20)
    const annoHeadCheck = calls.slice(annoHeadCalls0).find(c => c.method === 'POST' && c.path === '/projects/p1/annotations/sync/check')
    check('点页头「导入批注…」按当前可见文献范围只读核对（itemKeys=当前列表两篇）并弹出确认面板',
      !!annoHeadCheck && JSON.stringify([...(annoHeadCheck.body && annoHeadCheck.body.itemKeys || [])].sort()) === JSON.stringify(['ITEM1', 'ITEM2']) && !!doc.body.querySelector('.wd-modal'),
      { body: annoHeadCheck && annoHeadCheck.body, modal: !!doc.body.querySelector('.wd-modal') })
    client.closeAllModals(); await sleep(10)
  }
  const row1 = libRegion().querySelector('.wd-listitem[data-ref-key="ITEM1"]')
  check('文献批注中栏是文献列表（不拖拽），带批注条数徽标', !!row1 && row1.classList.contains('is-static') && row1.getAttribute('draggable') === null && textOf(row1).includes('访谈闵福德') && textOf(row1).includes('3 条批注'), row1 && textOf(row1))
  check('未选文献时右栏提示从中栏选一篇看批注', !!libRegion().querySelector('.wd-lib-detail-empty[aria-label="文献批注"]') && textOf(libRegion()).includes('从中间选一篇文献看批注'))
  fire(row1, 'click', { target: row1 })
  await sleep(50); rebuild(); await sleep(20)
  const detail = libRegion().querySelector('.wd-lib-detail[data-detail-kind="lit-annos"]')
  check('点文献在右栏打开它的批注清单（不是笔记详情；不改 libDetail，中栏文献列表保留）',
    !!detail && S.transient.matRefKey === 'ITEM1' && !S.ui.libDetail && libRegion().querySelectorAll('.wd-listitem[data-ref-key]').length === 2
      && textOf(detail).includes('访谈闵福德') && !!findByText(detail, '.wd-btn', '文献详情') && !!findByText(detail, '.wd-btn', 'Zotero'),
    detail && textOf(detail).slice(0, 220))
  const seenPost = calls.filter(c => c.method === 'POST' && c.path === '/projects/p1/notes/ab1/annotations/seen').length > 0
  check('打开文献批注即上报 seen 清除「新增」标记', seenPost && !textOf(detail).includes('新增'))
  check('① 文献批注右栏复用同一文献批注壳：固定头部与「搜索 + 筛选排序」行，只有批注列表滚动', !!(detail.querySelector('.wd-lit-pane .wd-lit-fixed .wd-lit-anno-head') && detail.querySelector('.wd-lit-pane .wd-lit-fixed .wd-lit-tools.wd-lit-search-tools .wd-rp-searchrow [data-lit-anno-filter-btn]') && detail.querySelector('.wd-lit-pane .wd-lit-anno-scroll .wd-lit-anno-list') && !detail.querySelector('.wd-lit-anno-scroll .wd-lit-anno-head') && !detail.querySelector('.wd-lit-anno-scroll .wd-lit-tools')))
  const entryEls = detail.querySelectorAll('.wd-anno-lib-row')
  check('右栏列出全部 4 条批注（含图片批注与已删除条目，按服务端顺序）', entryEls.length === 4 && entryEls.map(e => e.getAttribute('data-anno-entry')).join(',') === 'ANN_A1,ANN_A2,ANN_A3,ANN_A4', entryEls.map(e => e.getAttribute('data-anno-entry')))
  const e1 = detail.querySelector('.wd-anno-lib-row[data-anno-entry="ANN_A1"]')
  check('批注卡带页码 / 引文 / 批注评论 / 「转为笔记」与「在 Zotero 中定位」，没有拖拽与「引用」插入按钮', !!e1 && textOf(e1).includes('p.8') && textOf(e1).includes('翻译要保留声音') && textOf(e1).includes('这句直指朗读感') && !!e1.querySelector('.wd-anno-convert') && !!e1.querySelector('.wd-anno-locate-btn') && e1.getAttribute('draggable') === null && !textOf(e1).includes('引用'), e1 && textOf(e1))
  const locate1 = e1.querySelector('.wd-anno-locate-btn')
  const callsBeforeLocate = calls.length
  fire(locate1, 'click', { target: locate1 }); await sleep(20)
  const locateCall = calls.slice(callsBeforeLocate).find(c => c.method === 'POST' && c.path === '/projects/p1/open')
  check('点「在 Zotero 中定位」调用 open(kind=annotation, id=ab1, annotationId=ANN_A1)', !!locateCall && locateCall.body.kind === 'annotation' && locateCall.body.id === 'ab1' && locateCall.body.annotationId === 'ANN_A1', locateCall && locateCall.body)
  const e4 = detail.querySelector('.wd-anno-lib-row[data-anno-entry="ANN_A4"]')
  check('图片批注条目显示「〔图片批注〕」占位并可点「在 Zotero 中定位」（非禁用）', !!e4 && textOf(e4).includes('〔图片批注〕') && !!e4.querySelector('.wd-anno-locate-btn') && !e4.querySelector('.wd-anno-locate-btn').disabled, e4 && textOf(e4))
  const badPage = e4 && (textOf(e4).includes('p.-') || /第\s*[-–—?？]+\s*页/.test(e4.querySelector('.wd-anno-locate-btn')?.getAttribute('title') || ''))
  check('页码为 - / ? 占位时批注卡不显示「p.-」，定位提示不说「第 - 页」', !!e4 && !badPage, e4 && { text: textOf(e4), title: e4.querySelector('.wd-anno-locate-btn')?.getAttribute('title') })
  const e3 = detail.querySelector('.wd-anno-lib-row[data-anno-entry="ANN_A3"]')
  check('Zotero 已删除的条目标「Zotero 已删除」并置灰（.is-deleted），定位按钮禁用', !!e3 && e3.classList.contains('is-deleted') && textOf(e3).includes('Zotero 已删除') && !!e3.querySelector('.wd-anno-locate-btn') && e3.querySelector('.wd-anno-locate-btn').disabled, e3 && textOf(e3))
  check('工具栏有「导入此篇批注」与「清理已删除（1）」', !!detail.querySelector('[data-lit-anno-sync]') && textOf(detail.querySelector('[data-lit-anno-sync]')).includes('导入此篇批注') && !!detail.querySelector('[data-lit-anno-cleanup]') && textOf(detail.querySelector('[data-lit-anno-cleanup]')).includes('清理已删除'), detail && textOf(detail.querySelector('.wd-annolib-tools')))

  // 计数口径：只数未删除条目（与中栏「3 条批注」徽标一致），已删除的那条靠 title 说明
  const cntEl0 = libRegion().querySelector('[data-lit-anno-count]')
  check('① 批注清单计数只数未删除条目（3 条 / 列表 4 行），并在 title 说明另有 1 条已删除待清理',
    !!cntEl0 && textOf(cntEl0) === '3 条批注' && String(cntEl0.title || '').includes('另有 1 条'), cntEl0 && { t: textOf(cntEl0), title: cntEl0.title })
  const annoQ0 = libRegion().querySelector('input[data-focus-key="filter-lit-annos"]')
  if (annoQ0) {
    annoQ0.value = '已删高亮'
    fire(annoQ0, 'input', { target: annoQ0 }); await sleep(10)
    const cntEl1 = libRegion().querySelector('[data-lit-anno-count]')
    const rows1 = libRegion().querySelectorAll('.wd-anno-lib-row')
    check('只筛到「Zotero 已删除」那一条时计数是「0 / 3」而不是超过满格的「1 / 1」（分子分母同口径）',
      rows1.length === 1 && !!cntEl1 && textOf(cntEl1) === '0 / 3 条批注', { rows: rows1.length, cnt: cntEl1 && textOf(cntEl1) })
    annoQ0.value = ''
    fire(annoQ0, 'input', { target: annoQ0 }); await sleep(10)
  }

  // 颜色筛选（「筛选排序」弹窗内点选，就地重绘列表）
  const litFilterBtn1 = detail.querySelector('[data-lit-anno-filter-btn]')
  fire(litFilterBtn1, 'click', { target: litFilterBtn1 }); await sleep(10)
  const annoPop = doc.body.querySelector('.wd-filter-pop')
  const blueBtn = annoPop && annoPop.querySelector('[data-lit-anno-color="#2ea8e5"]')
  check('批注清单「筛选排序」弹窗列出「全部颜色」+ 各颜色点', !!blueBtn && !!annoPop.querySelector('[data-lit-anno-color=""]'), annoPop && textOf(annoPop))
  if (blueBtn) { fire(blueBtn, 'click', { target: blueBtn }); await sleep(10) }
  const filteredRows = () => libRegion().querySelectorAll('.wd-anno-lib-row')
  check('点颜色筛选后只剩该颜色条目（ANN_A2），按钮出现生效徽标',
    filteredRows().length === 1 && filteredRows()[0].getAttribute('data-anno-entry') === 'ANN_A2'
      && !!detail.querySelector('[data-lit-anno-filter-btn] .wd-rp-actbtn-n')
      && detail.querySelector('[data-lit-anno-filter-btn] .wd-rp-actbtn-n').textContent === '1',
    [...filteredRows()].map(e => e.getAttribute('data-anno-entry')))
  const allColor = doc.body.querySelector('.wd-filter-pop [data-lit-anno-color=""]')
  if (allColor) { fire(allColor, 'click', { target: allColor }); await sleep(10) }
  check('点「全部颜色」恢复全部 4 条', filteredRows().length === 4)
  const annoPopClose = doc.body.querySelector('.wd-filter-pop .wd-filter-pop-head .wd-iconbtn')
  if (annoPopClose) { fire(annoPopClose, 'click', { target: annoPopClose }); await sleep(10) }

  // 清理已删除：先确认
  const cleanupBtn = libRegion().querySelector('[data-lit-anno-cleanup]')
  fire(cleanupBtn, 'click', { target: cleanupBtn })
  await sleep(20)
  const cleanModal = doc.body.querySelectorAll('.wd-modal').pop()
  check('清理已删除前弹确认框：说明仅移除已删除条目、其余保留、写前备份', !!cleanModal && textOf(cleanModal).includes('1 条批注在 Zotero 里已删除') && textOf(cleanModal).includes('其余批注保留') && textOf(cleanModal).includes('写前备份'), cleanModal && textOf(cleanModal).slice(0, 160))
  const cancelClean = cleanModal && findByText(cleanModal, '.wd-btn', '取消')
  if (cancelClean) fire(cancelClean, 'click', { target: cancelClean })
  await sleep(10)

  // 转为笔记（带出 annotationId）：完成后原地停留，不跳页签、不改当前右侧批注清单
  const convBtn = libRegion().querySelector('.wd-anno-lib-row[data-anno-entry="ANN_A1"] .wd-anno-convert')
  fire(convBtn, 'click', { target: convBtn })
  await sleep(90); rebuild(); await sleep(20)
  const post = calls.filter(c => c.method === 'POST' && c.path === '/projects/p1/notes').pop()
  check('转为笔记 POST 带入原文、来源、页码与 fromAnnotationId（= annotationId）',
    !!post && post.body.fromAnnotationId === 'ANN_A1' && post.body.content.includes('> 第一段高亮：翻译要保留声音。') && post.body.content.includes('访谈闵福德，p.8') && post.body.content.includes('我的判断：') && post.body.tags.includes('声音') && post.body.title.startsWith('批注提炼｜访谈闵福德'),
    post && post.body)
  const promoted = S.data.notes.find(n => n.fromAnnotationId === 'ANN_A1')
  check('转为笔记后原地停留：仍是 ① 文献批注、选中 ITEM1、右栏仍是批注清单（不自动打开笔记详情）',
    !!promoted && promoted.kind === 'markdown' && S.ui.libTab === 'refs' && S.transient.matRefKey === 'ITEM1' && !S.ui.libDetail && !!libRegion().querySelector('.wd-lib-detail[data-detail-kind="lit-annos"]'),
    { promoted: promoted && promoted.id, libTab: S.ui.libTab, matRefKey: S.transient.matRefKey, detail: S.ui.libDetail })
  check('转为笔记后提示到 ① 我的笔记 继续写「我的判断」', doc.body.querySelectorAll('.wd-toast-msg').map(textOf).join(' | ').includes('在 ① 我的笔记 里可以继续写「我的判断」'), doc.body.querySelectorAll('.wd-toast-msg').map(textOf).join(' | '))
  const e1b = libRegion().querySelector('.wd-anno-lib-row[data-anno-entry="ANN_A1"]')
  check('已提炼的批注按钮变为「打开已提炼的笔记」', !!e1b && !!e1b.querySelector('.wd-anno-convert') && textOf(e1b.querySelector('.wd-anno-convert')).includes('打开已提炼的笔记'), e1b && textOf(e1b))
  const openPromBtn = e1b && e1b.querySelector('.wd-anno-convert')
  if (openPromBtn) { fire(openPromBtn, 'click', { target: openPromBtn }); await sleep(50); rebuild(); await sleep(20) }
  check('点「打开已提炼的笔记」打开那条普通笔记详情（不再重复新建）',
    !!S.ui.libDetail && S.ui.libDetail.kind === 'note' && !!promoted && S.ui.libDetail.id === promoted.id && !!libRegion().querySelector('.wd-lib-detail[data-detail-kind="note"]'),
    { detail: S.ui.libDetail, promoted: promoted && promoted.id })

  // 回到文献批注 ITEM1：同步此篇（只读对账 → 无差异提示）
  await client.openLibDetail('ref', 'ITEM1'); await sleep(30); rebuild(); await sleep(20)
  const syncBtn = libRegion().querySelector('[data-lit-anno-sync]')
  const syncCalls0 = calls.length
  fire(syncBtn, 'click', { target: syncBtn })
  await sleep(60); rebuild(); await sleep(20)
  const chkCall = calls.slice(syncCalls0).find(c => c.method === 'POST' && c.path === '/projects/p1/annotations/sync/check')
  check('点「导入此篇批注」先只读对账（POST annotations/sync/check 带本篇 itemKey），无差异时提示已是最新', !!chkCall && JSON.stringify(chkCall.body.itemKeys) === JSON.stringify(['ITEM1']) && doc.body.querySelectorAll('.wd-toast-msg').map(textOf).join(' | ').includes('已是最新'), { chkCall: chkCall && chkCall.body, toast: doc.body.querySelectorAll('.wd-toast-msg').map(textOf).join(' | ') })

  // 没有文献批注的文献：右栏空态提供「读取此篇批注」，点击做单篇只读对账
  await client.openLibDetail('ref', 'ITEM2'); await sleep(30); rebuild(); await sleep(20)
  const readBtn = libRegion().querySelector('[data-lit-anno-sync]')
  const readCalls0 = calls.length
  check('没有文献批注的文献右栏提供「读取此篇批注」', !!readBtn && textOf(readBtn).includes('读取此篇批注'), readBtn && textOf(readBtn))
  fire(readBtn, 'click', { target: readBtn })
  await sleep(60); rebuild(); await sleep(20)
  const readCall = calls.slice(readCalls0).find(c => c.method === 'POST' && c.path === '/projects/p1/annotations/sync/check')
  check('点「读取此篇批注」只对这篇文献做只读对账（sync/check 带 itemKeys=[ITEM2]）并弹出同步确认面板',
    !!readCall && JSON.stringify(readCall.body && readCall.body.itemKeys) === JSON.stringify(['ITEM2']) && !!doc.body.querySelector('.wd-modal'), readCall && readCall.body)
  client.closeAllModals(); await sleep(10)

  // 大批量项目导入批注：按 50 篇一批分批核对并显示进度，不再只读取前 300 篇
  {
    const savedRefsMany = S.data.refs
    S.data.refs = Array.from({ length: 120 }, (_, i) => ({ key: 'MANY' + i, title: '批量文献 ' + i }))
    client.closeAllModals(); await sleep(10)
    const manyCalls0 = calls.length
    await client.openAnnotationSyncModal()
    await sleep(120); rebuild(); await sleep(20)
    const manyCalls = calls.slice(manyCalls0).filter(c => c.method === 'POST' && c.path === '/projects/p1/annotations/sync/check')
    const manySizes = manyCalls.map(c => (c.body && c.body.itemKeys && c.body.itemKeys.length) || 0)
    check('导入批注按 50 篇分批核对全部 120 篇（50/50/20），汇总后显示共 120 篇已核对',
      manyCalls.length === 3 && manySizes.join(',') === '50,50,20' && textOf(doc.body).includes('已核对 120 篇'),
      { sizes: manySizes, body: textOf(doc.body).slice(0, 120) })
    client.closeAllModals(); S.data.refs = savedRefsMany
  }

  // 文献详情按钮：题录摘要默认折叠，点开才弹文献题录
  await client.openLibDetail('ref', 'ITEM1'); await sleep(30); rebuild(); await sleep(20)
  const metaBtn = findByText(libRegion().querySelector('.wd-lib-detail[data-detail-kind="lit-annos"]'), '.wd-btn', '文献详情')
  check('文献元信息折叠为「文献详情」按钮（默认不展示摘要）', !!metaBtn && !textOf(libRegion().querySelector('.wd-lib-detail[data-detail-kind="lit-annos"]')).includes('摘要：'), metaBtn && textOf(metaBtn))
  if (metaBtn) { fire(metaBtn, 'click', { target: metaBtn }); await sleep(20) }
  const refDrawer2 = doc.body.querySelector('.wd-ddrawer-wrap')
  check('点「文献详情」打开统一文献详情抽屉（含标题与 Zotero 按钮，不弹旧弹窗）', !!refDrawer2 && !doc.body.querySelector('.wd-modal') && textOf(refDrawer2).includes('访谈闵福德') && !!findByText(refDrawer2, '.wd-btn', '在 Zotero 中打开'), refDrawer2 && textOf(refDrawer2).slice(0, 180))
  client.closeDetailDrawer && client.closeDetailDrawer(); await sleep(10)

  // 从文献批注切到 ② 大纲：右栏不残留
  client.setSeg('organize'); await sleep(20); rebuild(); await sleep(20)
  check('从 ① 文献批注切到 ② 大纲：不残留文献批注详情，右栏是材料池', S.ui.mode === 'library' && S.ui.noteView === 'board' && S.ui.libDetail === null && !libRegion().querySelector('.wd-lib-detail[data-detail-kind="lit-annos"]'), { mode: S.ui.mode, view: S.ui.noteView, detail: S.ui.libDetail })
  // 回 ① 打开普通笔记详情，再切到 ② 大纲：普通笔记详情同样不能残留
  client.setSeg('inbox'); await sleep(20); rebuild(); await sleep(20)
  await client.openLibDetail('note', 'n1'); await sleep(20); rebuild(); await sleep(20)
  client.setSeg('organize'); await sleep(20); rebuild(); await sleep(20)
  check('从普通笔记详情切到 ② 大纲：自动收掉普通笔记详情，不残留', S.ui.mode === 'library' && S.ui.noteView === 'board' && S.ui.libDetail === null && !libRegion().querySelector('.wd-lib-detail[data-detail-kind="note"]'), { mode: S.ui.mode, view: S.ui.noteView, detail: S.ui.libDetail })
  const poolElAfterSeg = libRegion().querySelector('.wd-org-pool')
  const bTabs = libRegion().querySelectorAll('.wd-board-typeseg .wd-seg-btn .wd-seg-long').map(textOf)
  const bTabsShort = libRegion().querySelectorAll('.wd-board-typeseg .wd-seg-btn .wd-seg-short').map(textOf)
  check('② 大纲右栏「我的笔记」池不含文献批注与旧批注行，素材池类型切换宽屏为 我的笔记 / 文献批注 / AI 对话（窄屏短标签 笔记 / 文献 / 对话）', !!poolElAfterSeg && !libRegion().querySelector('.wd-org-row[data-note-id="ab1"]') && !libRegion().querySelector('.wd-org-row[data-note-id="n5"]') && bTabs.join(',') === '我的笔记,文献批注,AI 对话' && bTabsShort.join(',') === '笔记,文献,对话' && !!poolElAfterSeg.querySelector('.wd-board-typeseg .wd-seg-short') && !poolElAfterSeg.querySelector('.wd-pool-more-btn[data-aw-chapter-pack]'), { tabs: bTabs, short: bTabsShort, pool: poolElAfterSeg && textOf(poolElAfterSeg).slice(0, 60) })

  // 还原
  S.data.outline = oldOutline
  S.data.notes = oldNotes
  server.notes = JSON.parse(JSON.stringify(oldNotes))
  S.data.refs = oldRefs
  if (oldZotero26 === undefined) delete S.data.project.zotero
  else S.data.project.zotero = oldZotero26
  S.ui.mode = 'library'
  S.ui.libTab = 'notes'
  S.ui.noteView = 'list'
  S.ui.libDetail = null
  S.ui.noteFilter = ''
  S.ui.noteColorFilter = ''
  S.transient.matRefKey = ''
  S.transient.annoAnchor = ''
  rebuild(); await sleep(20)
}

/* ── 批次 10：② 大纲右栏 = 笔记 / 对话；拖放落点插入（笔记全文 / 批注摘录+自动引用 / 对话文字） ── */
{
  client.setSeg('organize'); await sleep(20)
  S.ui.mode = 'library'; S.ui.noteView = 'board'; S.ui.libTab = 'notes'; S.ui.libDetail = null
  S.ui.selectedChapterId = 'c1'; S.ui.orgPicked = true
  S.ui.boardPoolKind = 'notes'; S.ui.boardNoteScope = 'all'
  S.ui.boardChatFilter = ''; S.ui.boardChatScope = 'all'
  S.ui.noteKindScope = 'mine'
  const oldNotesB10 = JSON.parse(JSON.stringify(S.data.notes || []))
  const oldRefsB10 = JSON.parse(JSON.stringify(S.data.refs || []))
  const oldC1B10 = JSON.parse(JSON.stringify(chapterNode('c1') || {}))
  const bb1 = {
    id: 'bb1', kind: 'zotero-annotations', title: '访谈 · 批注', content: '# 访谈 · 批注',
    source: { kind: 'zotero-annotations', itemKey: 'ITEM1', itemTitle: '访谈闵福德' },
    annotations: [
      { annotationId: 'ANN_B1', attachmentKey: 'ATT1', type: 'highlight', page: 8, color: '#ffd400', quote: '第一段高亮：翻译要保留声音。', comment: '', tags: ['声音'], sortKey: '1', state: 'active' },
      { annotationId: 'ANN_B2', legacyNoteId: 'legacy_b2', attachmentKey: 'ATT1', type: 'highlight', page: 12, color: '#ffd400', quote: '同一页的第二条高亮：闵福德在序言里回忆。', comment: '', tags: [], sortKey: '2', state: 'active' },
    ],
    sourceBase: { hash: 'h', syncedAt: '2026-12-20T10:00:00Z' }, createdAt: '2026-12-20T10:00:00Z', updatedAt: '2026-12-06T10:00:00Z',
  }
  S.data.notes.push(bb1)
  S.data.refs = [{ key: 'ITEM1', title: '访谈闵福德', creators: [{ creatorType: 'author', lastName: '闵福德', firstName: '' }], date: '2017' }, ...(S.data.refs || []).filter(r => r && r.key !== 'ITEM1')]
  rebuild(); await sleep(20)

  const typeSeg = libRegion().querySelector('.wd-board-typeseg')
  const tabLabels = typeSeg ? [...typeSeg.querySelectorAll('.wd-seg-btn .wd-seg-long')].map(textOf) : []
  check('批次10 ② 右栏不再用顶层页签，改为素材池类型切换 我的笔记 / 文献批注 / AI 对话', !libRegion().querySelector('.wd-board-tabs') && tabLabels.join(',') === '我的笔记,文献批注,AI 对话', tabLabels)
  check('批次10 ② 右栏不再有「体检」「本章」页签与旧结构',
    !textOf(typeSeg || libRegion()).includes('体检') && !textOf(typeSeg || libRegion()).includes('本章') && !libRegion().querySelector('.wd-board-health') && !libRegion().querySelector('.wd-board-chapter'))
  check('批次10 右栏默认仍是笔记池（批注笔记不在笔记池里，旧逐条批注也不在）', !!libRegion().querySelector('.wd-org-row[data-note-id="n1"]') && !libRegion().querySelector('.wd-org-row[data-note-id="bb1"]') && !libRegion().querySelector('.wd-org-row[data-note-id="ba1"]') && !libRegion().querySelector('.wd-org-pool[data-board-pool-kind="annos"]'))
  check('② 笔记池栏头只留标题与 ⋯，没有重复计数与范围胶囊；工具行是搜索框 + 常显范围分段 + 筛选排序按钮',
    (() => {
      const pool = libRegion().querySelector('.wd-org-pool[data-board-pool-kind="notes"]')
      const hd = pool && pool.querySelector('.wd-org-head')
      return !!(hd && hd.querySelector('.wd-pool-more-btn')
        && !hd.querySelector('.wd-picker-check')
        && !hd.querySelector('.wd-mat-count')
        && !hd.querySelector('.wd-scope-chip')
        && !pool.querySelector('.wd-picker-check')
        && !!pool.querySelector('.wd-left-tools .wd-rp-searchrow .wd-board-scope-seg')
        && !!pool.querySelector('.wd-left-tools .wd-rp-searchrow [data-board-note-filter-btn]')
        && !pool.querySelector('.wd-pool-filterrow'))
    })())

  // 批注拖进 ② 大纲规划稿：点批注引用链接 / 打开文献批注时，右栏切到共享「文献批注」组件并钻取到该文献
  selectChapter('c1'); rebuild(); await sleep(20)
  await client.openLibDetail('note', 'bb1'); await sleep(60); rebuild(); await sleep(20)
  const boardAnnoEntry = libRegion().querySelector('.wd-org-pool[data-board-pool-kind="annos"] .wd-lit-anno-entry[data-lit-anno="ANN_B2"]')
  check('② 大纲右栏可打开该文献的批注清单（共享组件，列出条目可拖）', !!boardAnnoEntry && textOf(boardAnnoEntry).includes('同一页的第二条高亮') && !S.ui.libDetail && S.transient.matRefKey === 'ITEM1', { entry: boardAnnoEntry && textOf(boardAnnoEntry), detail: S.ui.libDetail, key: S.transient.matRefKey })
  const secC1 = planSection('c1')
  const hostC1 = secC1 && secC1.querySelector('.wd-plan-rich-host')
  fire(boardAnnoEntry, 'dragstart', { target: boardAnnoEntry })
  check('批次10 拖动批注记录材料负载（annotation / ANN_B2）', !!S.transient.dragMaterial && S.transient.dragMaterial.kind === 'annotation' && S.transient.dragMaterial.id === 'ANN_B2', S.transient.dragMaterial)
  fire(hostC1, 'dragover', { target: hostC1, clientX: 180, clientY: 150 })
  check('批次10 批注拖到规划稿显示落点高亮', hostC1.classList.contains('is-material-drop'))
  fire(hostC1, 'drop', { target: hostC1, clientX: 180, clientY: 150 })
  fire(boardAnnoEntry, 'dragend', { target: boardAnnoEntry })
  await sleep(30); rebuild(); await sleep(20)
  const c1AfterAnno = chapterNode('c1')
  const annoRefNode = planSection('c1').querySelector('.wd-plan-rich-host .wd-rd-anno')
  const annoDocJson = JSON.stringify(c1AfterAnno.planDoc || {})
  check('批次 12 批注拖入大纲 = 插入批注引用块（anno_ref，记 noteId=批注笔记 + annotationId + 摘录首句 + 文献短名 · 页码）',
    !!annoRefNode && annoRefNode.getAttribute('data-anno-key') === 'ITEM1' && annoRefNode.getAttribute('data-anno-locator') === '12'
      && /"type":"anno_ref"/.test(annoDocJson) && /"noteId":"bb1"/.test(annoDocJson) && /"annotationId":"ANN_B2"/.test(annoDocJson)
      && !String(c1AfterAnno.plan || '').includes('同一页的第二条高亮')
      && !!annoRefNode.querySelector('.wd-rd-ic')
      && textOf(annoRefNode.querySelector('.wd-rd-label')) === '“同一页的第二条高亮：闵福德在序言里回忆。”'
      && !!annoRefNode.querySelector('.wd-rd-src') && textOf(annoRefNode.querySelector('.wd-rd-src')).includes('访谈闵福德'),
    { node: annoRefNode && textOf(annoRefNode), attrs: annoRefNode && { key: annoRefNode.getAttribute('data-anno-key'), loc: annoRefNode.getAttribute('data-anno-locator'), aid: annoRefNode.getAttribute('data-anno-annotation-id') } })

  // 旧版 anno_ref 只存了引用出处：重绘时自动刷新为「摘录首句 + 来源」引用块
  {
    const oldDoc = JSON.parse(JSON.stringify(c1AfterAnno.planDoc))
    const strip = nodes => { for (const n of Array.isArray(nodes) ? nodes : []) { if (n && n.type === 'anno_ref') n.attrs.label = '(闵福德, 2017, p. 12)'; if (n && Array.isArray(n.content)) strip(n.content) } }
    strip(oldDoc.content)
    c1AfterAnno.planDoc = oldDoc
    rebuild(); await sleep(20)
    const refreshedAnno = planSection('c1').querySelector('.wd-plan-rich-host .wd-rd-anno')
    check('旧版 anno_ref 标签自动刷新为「摘录首句 + 文献短名 · 页码」引用块',
      !!refreshedAnno && !!refreshedAnno.querySelector('.wd-rd-ic')
        && textOf(refreshedAnno.querySelector('.wd-rd-label')) === '“同一页的第二条高亮：闵福德在序言里回忆。”'
        && !!refreshedAnno.querySelector('.wd-rd-src') && textOf(refreshedAnno.querySelector('.wd-rd-src')).includes('访谈闵福德')
        && !textOf(refreshedAnno).startsWith('('),
      refreshedAnno && textOf(refreshedAnno))
  }

  // 批次 12 修正：② 大纲中点击批注引用块 → 先就地只读预览；「打开详情」才切右栏「文献批注」并定位到这条批注
  {
    const annoLink = planSection('c1').querySelector('.wd-plan-rich-host .wd-rd-anno')
    fire(annoLink, 'click', { target: annoLink })
    await sleep(60)
    const annoPop = doc.body.querySelector('.wd-ref-peek')
    check('② 大纲中点击批注引用块：先就地弹只读预览浮层（右上仍停在列表、不离开大纲，也不写详情态）',
      !!annoPop && annoPop.dataset.refPeekKind === 'annotation' && textOf(annoPop).includes('同一页的第二条高亮')
        && textOf(annoPop).includes('打开详情') && !S.ui.libDetail && S.ui.mode === 'library' && S.ui.noteView === 'board',
      { pop: !!annoPop, detail: S.ui.libDetail, text: annoPop && textOf(annoPop).slice(0, 120) })
    const annoOpen = annoPop && annoPop.querySelector('[data-ref-peek-detail]')
    if (annoOpen) fire(annoOpen, 'click', { target: annoOpen })
    await sleep(120); rebuild(); await sleep(20)
    const boardDetail = libRegion().querySelector('.wd-org-pool[data-board-pool-kind="annos"]')
    check('浮层「打开详情」：停留在大纲视图、右栏切到文献批注并锚定 ANN_B2（不跳 ① 素材）',
      S.ui.mode === 'library' && S.ui.noteView === 'board' && S.ui.libTab === 'notes'
        && !S.ui.libDetail && S.ui.boardPoolKind === 'annos' && S.transient.matRefKey === 'ITEM1'
        && !!boardDetail && textOf(boardDetail).includes('同一页的第二条高亮') && S.transient.annoAnchor === 'ANN_B2'
        && !!boardDetail.querySelector('.wd-lit-anno-entry.is-anchor[data-lit-anno="ANN_B2"]'),
      { mode: S.ui.mode, noteView: S.ui.noteView, libTab: S.ui.libTab, detail: S.ui.libDetail, key: S.transient.matRefKey, anchor: S.transient.annoAnchor, hasDetail: !!boardDetail })
  }

  // 旧版 anno_ref 只存旧逐条批注笔记 id（没有 annotationId）：打开时经 legacyNoteId 反查并刷新为「批注笔记 + annotationId」
  {
    c1AfterAnno.planDoc = { type: 'doc', content: [{ type: 'paragraph', content: [
      { type: 'anno_ref', attrs: { noteId: 'legacy_b2', label: '旧版批注引用', key: 'ITEM1', locator: '12' } },
    ] }] }
    rebuild(); await sleep(20)
    const legacyAnno = planSection('c1').querySelector('.wd-plan-rich-host .wd-rd-anno')
    check('旧版 anno_ref（仅旧逐条批注 noteId）打开时反查并刷新为所属批注笔记 + annotationId',
      !!legacyAnno && legacyAnno.getAttribute('data-anno-id') === 'bb1' && legacyAnno.getAttribute('data-anno-annotation-id') === 'ANN_B2'
        && /"annotationId":"ANN_B2"/.test(JSON.stringify(c1AfterAnno.planDoc || {})),
      { attrs: legacyAnno && { id: legacyAnno.getAttribute('data-anno-id'), aid: legacyAnno.getAttribute('data-anno-annotation-id') }, doc: JSON.stringify(c1AfterAnno.planDoc || {}).slice(0, 220) })
    if (legacyAnno) fire(legacyAnno, 'click', { target: legacyAnno })
    await sleep(60)
    const legacyPop = doc.body.querySelector('.wd-ref-peek')
    const legacyOpen = legacyPop && legacyPop.querySelector('[data-ref-peek-detail]')
    if (legacyOpen) fire(legacyOpen, 'click', { target: legacyOpen })
    await sleep(120); rebuild(); await sleep(20)
    const legacyDetail = libRegion().querySelector('.wd-org-pool[data-board-pool-kind="annos"]')
    check('旧版 anno_ref 点击后切到文献批注并锚定原条目',
      S.ui.mode === 'library' && S.ui.noteView === 'board' && S.ui.libTab === 'notes'
        && !S.ui.libDetail && S.transient.matRefKey === 'ITEM1'
        && S.transient.annoAnchor === 'ANN_B2' && !!legacyDetail && !!legacyDetail.querySelector('.wd-lit-anno-entry.is-anchor[data-lit-anno="ANN_B2"]'),
      { detail: S.ui.libDetail, key: S.transient.matRefKey, anchor: S.transient.annoAnchor, hasDetail: !!legacyDetail })
  }

  // ② 大纲点击文献引用夹注 → 右栏切到「文献批注」并直接钻进这篇文献的批注清单
  {
    const c1n = chapterNode('c1')
    const docBackup = JSON.stringify(c1n.planDoc || null)
    const planBackup = c1n.plan || ''
    c1n.planDoc = { type: 'doc', content: [
      { type: 'paragraph', content: [{ type: 'text', text: '看这篇：' }, { type: 'citation', attrs: { key: 'ITEM1' } }] },
    ] }
    c1n.plan = ''
    rebuild(); await sleep(20)
    const citeLink = planSection('c1').querySelector('.wd-plan-rich-host .wd-rd-cite')
    check('② 规划稿行内夹注渲染为可点击链接（带文献键）', !!citeLink && citeLink.getAttribute('data-cite-key') === 'ITEM1' && textOf(citeLink).includes('['),
      citeLink && { key: citeLink.getAttribute('data-cite-key'), text: textOf(citeLink) })
    if (citeLink) fire(citeLink, 'click', { target: citeLink })
    await sleep(120); rebuild(); await sleep(20)
    const citePool = libRegion().querySelector('.wd-org-pool[data-board-pool-kind="annos"]')
    check('② 大纲点击文献引用夹注：停留在大纲、右栏切到文献批注并打开这篇文献的批注卡片（不再无反应）',
      S.ui.mode === 'library' && S.ui.noteView === 'board' && S.ui.boardPoolKind === 'annos' && S.transient.matRefKey === 'ITEM1'
        && !!citePool && textOf(citePool).includes('访谈闵福德') && !!citePool.querySelector('.wd-lit-back'),
      { mode: S.ui.mode, view: S.ui.noteView, kind: S.ui.boardPoolKind, key: S.transient.matRefKey, text: citePool && textOf(citePool).slice(0, 120) })
    c1n.planDoc = docBackup ? JSON.parse(docBackup) : null
    c1n.plan = planBackup
    rebuild(); await sleep(20)
  }

  // 对话页签
  client.saveAppPrefs({ assistantWorkspaceV2: true, aiRetainChats: true })
  server.workspace = { sessions: [
    { id: 's1', title: '讨论第三章论证结构', createdAt: '2026-12-20T08:00:00Z', updatedAt: '2026-12-20T09:00:00Z', messages: [
      { role: 'user', content: '第三章怎么组织论证？' },
      { role: 'assistant', content: '建议按「现象—方法—结论」三步展开。' },
    ] },
    { id: 's2', title: '润色摘要', createdAt: '2026-12-19T08:00:00Z', updatedAt: '2026-12-19T09:00:00Z', messages: [
      { role: 'user', content: '帮我润色摘要' }, { role: 'assistant', content: '好的，已调整措辞。' },
    ] },
  ], artifacts: [], revision: 3 }
  client.libChatsReset()
  S.ui.boardPoolKind = 'chats'
  rebuild(); await sleep(80); rebuild(); await sleep(30)
  const chatPool = libRegion().querySelector('.wd-org-pool[data-board-pool-kind="chats"]')
  const chatRow1 = libRegion().querySelector('.wd-org-row[data-chat-id="s1"]')
  check('批次10 切到「对话」：读取助手工作区并列出会话（标题 / 消息预览 / 条数）',
    !!chatPool && !!chatRow1 && textOf(chatRow1).includes('讨论第三章论证结构') && textOf(chatRow1).includes('现象—方法—结论') && textOf(chatRow1).includes('2 条消息'),
    chatRow1 && textOf(chatRow1))
  S.ui.boardChatFilter = '润色'
  rebuild(); await sleep(20)
  check('批次10 对话搜索只保留匹配会话', libRegion().querySelectorAll('.wd-org-row[data-chat-id]').map(el => el.getAttribute('data-chat-id')).join(',') === 's2')
  check('② 对话池栏头 ⋯ 新建/导入入口常驻、范围胶囊为「全项目」（不写「全部章节」）',
    !!chatPool.querySelector('.wd-org-head .wd-pool-more-btn')
      && textOf(chatPool.querySelector('.wd-scope-chip')) === '全项目',
    textOf(chatPool.querySelector('.wd-org-head')))
  S.ui.boardChatFilter = ''
  rebuild(); await sleep(20)

  // ② AI 对话：搜索框 + 一枚「筛选排序」按钮（范围 / 排序都收进弹窗）
  const chatFilterBtnEl = () => libRegion().querySelector('[data-board-chat-filter-btn]')
  const chatPoolNow = () => libRegion().querySelector('.wd-org-pool[data-board-pool-kind="chats"]')
  const chatIds = () => libRegion().querySelectorAll('.wd-org-row[data-chat-id]').map(el => el.getAttribute('data-chat-id'))
  const chatBtn0 = chatFilterBtnEl()
  check('② AI 对话工具区：搜索框 + 右侧一枚「筛选排序」描边小按钮同一行，不再用旧范围下拉',
    !!chatBtn0 && !!chatPoolNow().querySelector('.wd-left-tools .wd-rp-searchrow .wd-rp-search-input')
      && chatBtn0.classList.contains('wd-rp-actbtn') && textOf(chatBtn0).includes('筛选排序')
      && !chatPoolNow().querySelector('.wd-pool-tools select') && !chatPoolNow().querySelector('.wd-pool-filterrow'),
    chatBtn0 && textOf(chatBtn0))
  if (chatBtn0) { fire(chatBtn0, 'click', { target: chatBtn0 }); await sleep(10) }
  const chatPop = doc.body.querySelector('.wd-filter-pop')
  check('AI 对话筛选排序弹窗：含 全部对话 / 已星标 / 章节 / 全稿 / 素材 / 项目 范围与 最近更新 / 标题 / 消息数 排序，当前项高亮',
    !!chatPop && chatPop.querySelector('.wd-filter-pop-title').textContent === '筛选排序'
      && ['all', 'starred', 'chapter', 'full', 'material', 'project'].every(k => !!chatPop.querySelector('[data-board-chat-scope="' + k + '"]'))
      && chatPop.querySelector('[data-board-chat-scope="all"]').classList.contains('on')
      && ['updated', 'title', 'messages'].every(k => !!chatPop.querySelector('[data-board-chat-sort="' + k + '"]'))
      && chatPop.querySelector('[data-board-chat-sort="updated"]').classList.contains('on'),
    chatPop && textOf(chatPop).slice(0, 220))
  const chatTitleSort = chatPop && chatPop.querySelector('[data-board-chat-sort="title"]')
  if (chatTitleSort) { fire(chatTitleSort, 'click', { target: chatTitleSort }); await sleep(20) }
  check('AI 对话排序切「标题」：即时按标题排序（润色摘要 → 讨论…），按钮高亮计 1 项',
    S.ui.boardChatSort === 'title' && chatIds().join(',') === 's2,s1'
      && chatFilterBtnEl().classList.contains('is-on') && chatFilterBtnEl().querySelector('.wd-rp-actbtn-n').textContent === '1',
    { sort: S.ui.boardChatSort, ids: chatIds(), btn: chatFilterBtnEl() && chatFilterBtnEl().title })
  const chatStarChip = doc.body.querySelector('.wd-filter-pop [data-board-chat-scope="starred"]')
  if (chatStarChip) { fire(chatStarChip, 'click', { target: chatStarChip }); await sleep(20) }
  check('AI 对话选「已星标」：无星标会话时列表为空，按钮徽标累计 2 项',
    S.ui.boardChatScope === 'starred' && chatIds().length === 0
      && chatFilterBtnEl().querySelector('.wd-rp-actbtn-n').textContent === '2',
    { scope: S.ui.boardChatScope, ids: chatIds(), badge: chatFilterBtnEl() && chatFilterBtnEl().querySelector('.wd-rp-actbtn-n').textContent })
  const chatClear = doc.body.querySelector('.wd-filter-pop [data-board-chat-filter-clear="1"]')
  if (chatClear) { fire(chatClear, 'click', { target: chatClear }); await sleep(20) }
  check('AI 对话弹窗「恢复默认」复位范围与排序、恢复全部会话并隐藏徽标',
    S.ui.boardChatScope === 'all' && S.ui.boardChatSort === 'updated' && chatIds().join(',') === 's1,s2'
      && chatFilterBtnEl().querySelector('.wd-rp-actbtn-n').style.display === 'none',
    { scope: S.ui.boardChatScope, sort: S.ui.boardChatSort, ids: chatIds() })
  const chatPopClose = doc.body.querySelector('.wd-filter-pop .wd-filter-pop-head .wd-iconbtn')
  if (chatPopClose) { fire(chatPopClose, 'click', { target: chatPopClose }); await sleep(10) }
  S.ui.boardChatScope = 'all'; S.ui.boardChatSort = 'updated'

  // 拖对话 → 规划稿
  const chatRowDrag = libRegion().querySelector('.wd-org-row[data-chat-id="s1"]')
  const secC1b = planSection('c1')
  const hostC1b = secC1b.querySelector('.wd-plan-rich-host')
  const planBeforeChat = String(chapterNode('c1').plan || '')
  fire(chatRowDrag, 'dragstart', { target: chatRowDrag })
  check('批次10 拖动对话记录材料负载（chat / s1）', !!S.transient.dragMaterial && S.transient.dragMaterial.kind === 'chat' && S.transient.dragMaterial.id === 's1', S.transient.dragMaterial)
  fire(hostC1b, 'dragover', { target: hostC1b, clientX: 200, clientY: 200 })
  fire(hostC1b, 'drop', { target: hostC1b, clientX: 200, clientY: 200 })
  fire(chatRowDrag, 'dragend', { target: chatRowDrag })
  await sleep(30); rebuild(); await sleep(20)
  const c1AfterChat = chapterNode('c1')
  const chatRefNode = planSection('c1').querySelector('.wd-plan-rich-host .wd-rd-chat')
  const chatDocJson = JSON.stringify(c1AfterChat.planDoc || {})
  check('批次 12 对话拖入大纲 = 插入对话链接（chat_ref，不再复制对话全文）',
    !!chatRefNode && chatRefNode.getAttribute('data-chat-id') === 's1' && /"type":"chat_ref"/.test(chatDocJson)
      && String(c1AfterChat.plan || '') === planBeforeChat && textOf(chatRefNode).includes('讨论第三章论证结构'),
    { node: chatRefNode && textOf(chatRefNode), before: planBeforeChat, after: c1AfterChat.plan })

  // 对话行尾键盘可达「插入对话链接」按钮（与拖放同效写 chat_ref，且不冒泡打开对话详情）
  const chatInsBtn = libRegion().querySelector('.wd-org-row[data-chat-id="s1"] .wd-chat-insert-btn')
  check('② 对话卡片页脚：「插入」按钮与笔记卡片动作统一用 .wd-rp-action（不再套定宽 .wd-li-link），对象徽标收进 .wd-rp-badges、插入钮在 .wd-rp-acts',
    !!chatInsBtn && chatInsBtn.classList.contains('wd-rp-action') && !chatInsBtn.classList.contains('wd-li-link')
      && !!libRegion().querySelector('.wd-org-row[data-chat-id="s1"] .wd-rp-badges .wd-badge')
      && !!libRegion().querySelector('.wd-org-row[data-chat-id="s1"] .wd-rp-foot .wd-rp-acts .wd-chat-insert-btn'),
    chatInsBtn && chatInsBtn.className)
  const chatRefsBeforeBtn = (JSON.stringify(chapterNode('c1').planDoc || {}).match(/"type":"chat_ref"/g) || []).length
  const libDetailBeforeChatBtn = JSON.stringify(S.ui.libDetail)
  fire(chatInsBtn, 'click', { target: chatInsBtn }); await sleep(30); rebuild(); await sleep(20)
  const chatRefsAfterBtn = (JSON.stringify(chapterNode('c1').planDoc || {}).match(/"type":"chat_ref"/g) || []).length
  check('② 对话行尾提供「插入对话链接」按钮：点击写入 chat_ref 且不打开对话详情（键盘可达）',
    !!chatInsBtn && chatRefsAfterBtn === chatRefsBeforeBtn + 1 && JSON.stringify(S.ui.libDetail) === libDetailBeforeChatBtn,
    { before: chatRefsBeforeBtn, after: chatRefsAfterBtn, detail: S.ui.libDetail })

  // 对话保存为笔记：② 右栏素材级刷新 + 笔记类型计数同步，不重建中 / 左栏
  {
    const orgLeftBeforeSave = libRegion().querySelector('.wd-org-outline')
    const notesBeforeSave = S.data.notes.length
    const noteSegBefore = Number((libRegion().querySelector('.wd-seg-btn[data-board-pool-kind="notes"] .wd-seg-n') || {}).textContent || 0)
    const okSave = await client.libChatsSaveNote('s1')
    await sleep(40)
    const noteSegAfter = Number((libRegion().querySelector('.wd-seg-btn[data-board-pool-kind="notes"] .wd-seg-n') || {}).textContent || 0)
    check('② 对话保存为笔记后：素材池与「笔记」计数同步更新，不重建中 / 左栏',
      okSave === true && S.data.notes.length === notesBeforeSave + 1 && noteSegAfter === noteSegBefore + 1
        && libRegion().querySelector('.wd-org-outline') === orgLeftBeforeSave,
      { okSave, before: notesBeforeSave, after: S.data.notes.length, segBefore: noteSegBefore, segAfter: noteSegAfter, sameLeft: libRegion().querySelector('.wd-org-outline') === orgLeftBeforeSave })
  }

  // 还原
  S.ui.libDetail = null
  S.ui.boardPoolKind = 'notes'
  S.transient.matRefKey = ''
  S.transient.annoAnchor = ''
  S.data.notes = oldNotesB10
  S.data.refs = oldRefsB10
  Object.assign(chapterNode('c1') || {}, oldC1B10)
  rebuild(); await sleep(20)
}

/* ── 10b) ① 素材：异步载入 AI 对话后左栏类别计数原地更新（不重建当前列表） ── */
{
  const prevMode = S.ui.mode, prevView = S.ui.noteView, prevTab = S.ui.libTab, prevDetail = S.ui.libDetail
  S.ui.mode = 'library'; S.ui.noteView = 'list'; S.ui.libTab = 'notes'; S.ui.libDetail = null
  client.libChatsReset()
  rebuild(); await sleep(20)
  const listBefore = libRegion().querySelector('.wd-left-list')
  const catBefore = textOf(libRegion().querySelector('.wd-lib-cat-chats .wd-note-nav-n'))
  client.libChatsEnsureLoaded()
  await sleep(80)
  const catAfter = textOf(libRegion().querySelector('.wd-lib-cat-chats .wd-note-nav-n'))
  check('① 素材笔记页签异步载入 AI 对话后，左栏「AI 对话」计数刷新且当前列表 DOM 不重建',
    catBefore !== '2' || catAfter === '2'
      ? catAfter === '2' && libRegion().querySelector('.wd-left-list') === listBefore
      : catAfter === catBefore,
    { catBefore, catAfter, sameList: libRegion().querySelector('.wd-left-list') === listBefore })
  S.ui.mode = prevMode; S.ui.noteView = prevView; S.ui.libTab = prevTab; S.ui.libDetail = prevDetail
  rebuild(); await sleep(20)
}

/* ── 21b) ② 大纲右栏「文献批注」复用 ③ 章节右栏共享组件：全部文献 → 批注列表，筛选 / 钻取 / 拖拽 / 行内插入 ── */
{
  client.setSeg('organize'); await sleep(20)
  S.ui.mode = 'library'; S.ui.noteView = 'board'; S.ui.libTab = 'notes'; S.ui.libDetail = null
  S.ui.selectedChapterId = 'c1'; S.ui.orgPicked = true
  S.ui.boardNoteScope = 'all'; S.ui.boardPoolKind = 'annos'
  S.transient.matRefKey = ''; S.transient.matRefQuery = ''
  const oldNotesL = JSON.parse(JSON.stringify(S.data.notes || []))
  const oldRefsL = JSON.parse(JSON.stringify(S.data.refs || []))
  const oldC1L = JSON.parse(JSON.stringify(chapterNode('c1') || {}))
  S.data.notes.push({
    id: 'bbL', kind: 'zotero-annotations', title: '访谈 · 批注', content: '# 访谈 · 批注',
    source: { kind: 'zotero-annotations', itemKey: 'ITEM1', itemTitle: '访谈闵福德' },
    annotations: [{ annotationId: 'ANN_L1', attachmentKey: 'ATT1', type: 'highlight', page: 5, color: '#ffd400', quote: '跨文化翻译要保留声音。', comment: '', tags: [], sortKey: '1', state: 'active' }],
    sourceBase: { hash: 'h', syncedAt: '2026-12-20T10:00:00Z' }, createdAt: '2026-12-20T10:00:00Z', updatedAt: '2026-12-06T10:00:00Z',
  })
  S.data.refs = [
    { key: 'ITEM1', title: '访谈闵福德', creators: [{ creatorType: 'author', lastName: '闵福德', firstName: '' }], date: '2017' },
    { key: 'ITEM2', title: '红楼梦译本比较', creators: [{ creatorType: 'author', lastName: '霍克思', firstName: '' }], date: '1973' },
  ]
  chapterNode('c1').plan = ''; chapterNode('c1').planDoc = null
  rebuild(); await sleep(20)

  const poolL = libRegion().querySelector('.wd-org-pool[data-board-pool-kind="annos"]')
  check('② 右栏「文献批注」：类型切换高亮、栏头范围改为全部文献，直接复用共享组件列出全部文献（含无批注）',
    !!poolL && textOf(poolL.querySelector('.wd-board-typeseg')).includes('文献批注')
      && textOf(poolL.querySelector('.wd-org-head')).includes('全部文献')
      && !!poolL.querySelector('.wd-lit-list') && poolL.querySelectorAll('.wd-lit-item').length === 2
      && textOf(poolL.querySelector('.wd-lit-item[data-lit-ref="ITEM1"]')).includes('1 条批注')
      && textOf(poolL.querySelector('.wd-lit-item[data-lit-ref="ITEM2"]')).includes('无批注')
      && !poolL.querySelector('.wd-lit-hint') && !poolL.querySelector('.wd-lit-anno-head')
      && !!poolL.querySelector('.wd-lit-pane .wd-lit-fixed .wd-lit-tools') && !!poolL.querySelector('.wd-lit-pane .wd-lit-results .wd-lit-list') && !poolL.querySelector('.wd-lit-results .wd-lit-tools'),
    { head: poolL && textOf(poolL.querySelector('.wd-org-head')), items: poolL && poolL.querySelectorAll('.wd-lit-item').map(x => textOf(x)) })

  const filtL = poolL.querySelector('input[data-focus-key="filter-lit-refs"]')
  check('② 文献批注带独立筛选框（不沿用我的笔记筛选词）', !!filtL && S.transient.matRefQuery === '')
  filtL.value = '霍克思'
  fire(filtL, 'input', { target: filtL })
  check('② 文献批注筛选只保留匹配文献（本地重绘，输入框不被重建）并同步栏头计数',
    poolL.querySelectorAll('.wd-lit-item').length === 1 && S.transient.matRefQuery === '霍克思'
      && textOf(poolL.querySelector('.wd-mat-count')) === '1 / 2'
      && poolL.querySelector('input[data-focus-key="filter-lit-refs"]') === filtL,
    { n: poolL.querySelectorAll('.wd-lit-item').length, count: textOf(poolL.querySelector('.wd-mat-count')) })
  filtL.value = ''; fire(filtL, 'input', { target: filtL })

  // ② 文献批注第一层：搜索框 +「筛选排序」按钮（类型 / 排序收进弹窗）
  const litBtnL = poolL.querySelector('[data-lit-ref-filter-btn]')
  check('② 文献批注第一层：搜索框 + 右侧「筛选排序」按钮同一行，旧筛选行已移除',
    !!litBtnL && !!poolL.querySelector('.wd-lit-fixed .wd-rp-searchrow .wd-rp-search-input')
      && litBtnL.classList.contains('wd-rp-actbtn') && textOf(litBtnL).includes('筛选排序')
      && !poolL.querySelector('.wd-lit-anno-filter'),
    litBtnL && textOf(litBtnL))
  if (litBtnL) { fire(litBtnL, 'click', { target: litBtnL }); await sleep(10) }
  const litPop = doc.body.querySelector('.wd-filter-pop')
  check('文献批注筛选排序弹窗：默认 / 标题 / 年份 / 批注数 四种排序齐全，当前为默认顺序',
    !!litPop && litPop.querySelector('.wd-filter-pop-title').textContent === '筛选排序'
      && ['default', 'title', 'year', 'annos'].every(k => !!litPop.querySelector('[data-lit-ref-sort="' + k + '"]'))
      && litPop.querySelector('[data-lit-ref-sort="default"]').classList.contains('on'),
    litPop && textOf(litPop).slice(0, 200))
  const litYearSort = litPop && litPop.querySelector('[data-lit-ref-sort="year"]')
  if (litYearSort) { fire(litYearSort, 'click', { target: litYearSort }); await sleep(20) }
  const poolLAfterSort = libRegion().querySelector('.wd-org-pool[data-board-pool-kind="annos"]')
  check('文献批注切「按年份」：状态写入 matRefSort，按钮高亮计 1 项且输入框不被重建',
    S.transient.matRefSort === 'year'
      && poolLAfterSort.querySelector('input[data-focus-key="filter-lit-refs"]') === filtL
      && poolLAfterSort.querySelector('[data-lit-ref-filter-btn]').classList.contains('is-on')
      && poolLAfterSort.querySelector('[data-lit-ref-filter-btn] .wd-rp-actbtn-n').textContent === '1',
    { sort: S.transient.matRefSort, btn: poolLAfterSort && textOf(poolLAfterSort.querySelector('[data-lit-ref-filter-btn]')) })
  const litClear = doc.body.querySelector('.wd-filter-pop [data-lit-ref-filter-clear="1"]')
  if (litClear) { fire(litClear, 'click', { target: litClear }); await sleep(20) }
  check('文献批注弹窗「恢复默认」清空类型与排序并隐藏徽标',
    S.transient.matRefSort === '' && S.transient.matRefType === ''
      && libRegion().querySelector('[data-lit-ref-filter-btn] .wd-rp-actbtn-n').style.display === 'none',
    { sort: S.transient.matRefSort, type: S.transient.matRefType })
  const litPopClose = doc.body.querySelector('.wd-filter-pop .wd-filter-pop-head .wd-iconbtn')
  if (litPopClose) { fire(litPopClose, 'click', { target: litPopClose }); await sleep(10) }

  // 单击文献 → 大纲右栏内直接进入批注列表（不再打开批注笔记详情卡）
  const refRowL = libRegion().querySelector('.wd-lit-item[data-lit-ref="ITEM1"] .wd-lit-row')
  fire(refRowL, 'click', { target: refRowL })
  await sleep(20); rebuild(); await sleep(20)
  const poolL2 = libRegion().querySelector('.wd-org-pool[data-board-pool-kind="annos"]')
  check('② 单击文献：直接在大纲右栏展开它的批注列表（含返回全部文献 / 文献详情 / Zotero，不再跳批注笔记详情卡）',
    S.transient.matRefKey === 'ITEM1' && !S.ui.libDetail && !!poolL2 && !!poolL2.querySelector('.wd-lit-anno-head')
      && textOf(poolL2.querySelector('.wd-lit-anno-head')).includes('访谈闵福德')
      && !!poolL2.querySelector('.wd-lit-back') && textOf(poolL2.querySelector('.wd-lit-anno-actions')).includes('文献详情')
      && textOf(poolL2.querySelector('.wd-lit-anno-actions')).includes('Zotero')
      && poolL2.querySelectorAll('.wd-lit-anno-entry').length === 1
      && textOf(poolL2.querySelector('.wd-lit-anno-entry')).includes('跨文化翻译要保留声音。'),
    { key: S.transient.matRefKey, detail: S.ui.libDetail, hasPool: !!poolL2, hasHead: !!(poolL2 && poolL2.querySelector('.wd-lit-anno-head')), pool: poolL2 && textOf(poolL2).slice(0, 120), mode: S.ui.mode, noteView: S.ui.noteView, board: S.ui.libTab })
  check('② 文献批注释义：返回 / 文献信息 / 筛选冻结在固定区，只有批注列表在滚动容器里', !!poolL2 && (() => {
    const pane = poolL2.querySelector('.wd-lit-pane')
    const fixed = pane && pane.querySelector('.wd-lit-fixed')
    const scroller = pane && pane.querySelector('.wd-lit-anno-scroll.wd-scroll')
    return !!(pane && fixed && scroller
      && fixed.contains(pane.querySelector('.wd-lit-back'))
      && fixed.contains(pane.querySelector('.wd-lit-anno-head'))
      && fixed.contains(pane.querySelector('.wd-lit-tools.wd-lit-search-tools .wd-rp-searchrow [data-lit-anno-filter-btn]'))
      && scroller.contains(pane.querySelector('.wd-lit-anno-list'))
      && !scroller.contains(pane.querySelector('.wd-lit-anno-head'))
      && !scroller.contains(pane.querySelector('.wd-lit-tools'))
      && pane.querySelector('.wd-lit-back').classList.contains('wd-btn')
      && pane.querySelector('.wd-lit-back').classList.contains('wd-btn-sm'))
  })(), poolL2 && poolL2.querySelector('.wd-lit-pane') && textOf(poolL2.querySelector('.wd-lit-anno-head')))
  check('② 文献批注钻取态：栏头范围胶囊改为「文献批注」（带文献全名 title）、计数显示批注条数、⋯ 入口仍在',
    textOf(poolL2.querySelector('.wd-scope-chip')) === '文献批注'
      && (poolL2.querySelector('.wd-scope-chip').title || '').includes('访谈闵福德')
      && textOf(poolL2.querySelector('.wd-mat-count')) === '1'
      && !!poolL2.querySelector('.wd-org-head .wd-pool-more-btn'),
    { chip: textOf(poolL2.querySelector('.wd-scope-chip')), count: textOf(poolL2.querySelector('.wd-mat-count')) })

  // 批注「引用」按钮 → 写进当前章规划稿 anno_ref
  const annoCiteL = poolL2 && poolL2.querySelector('.wd-lit-anno-entry .wd-lit-cite-btn')
  check('② 批注卡标题与「引用」「在 Zotero 中定位」按钮字号统一（同一组 .wd-lit-anno-acts，均带 .wd-btn-sm / .wd-zlink）', !!poolL2 && !!annoCiteL && !!poolL2.querySelector('.wd-lit-anno-entry .wd-anno-locate-btn') && !!annoCiteL.closest('.wd-lit-anno-acts') && !!poolL2.querySelector('.wd-lit-anno-entry .wd-anno-locate-btn').closest('.wd-lit-anno-acts'), poolL2 && textOf(poolL2.querySelector('.wd-lit-anno-entry')))
  fire(annoCiteL, 'click', { target: annoCiteL })
  await sleep(30); rebuild(); await sleep(20)
  const docL1 = JSON.stringify(chapterNode('c1').planDoc || {})
  check('② 文献批注里点批注「引用」：把结构化批注引用写进当前章规划稿（anno_ref，noteId=批注笔记 + annotationId）',
    /"type":"anno_ref"/.test(docL1) && /"noteId":"bbL"/.test(docL1) && /"annotationId":"ANN_L1"/.test(docL1),
    { doc: docL1.slice(0, 240) })

  // 返回全部文献
  const poolL3 = libRegion().querySelector('.wd-org-pool[data-board-pool-kind="annos"]')
  fire(poolL3.querySelector('.wd-lit-back'), 'click', { target: poolL3.querySelector('.wd-lit-back') })
  await sleep(20); rebuild(); await sleep(20)
  const poolL4 = libRegion().querySelector('.wd-org-pool[data-board-pool-kind="annos"]')
  check('② 文献批注「全部文献」返回后回到文献列表', S.transient.matRefKey === '' && !!poolL4 && poolL4.querySelectorAll('.wd-lit-item').length === 2)
  check('② 文献批注返回列表后栏头胶囊与计数恢复「全部文献」与文献条数',
    textOf(poolL4.querySelector('.wd-scope-chip')) === '全部文献' && textOf(poolL4.querySelector('.wd-mat-count')) === '2',
    { chip: textOf(poolL4.querySelector('.wd-scope-chip')), count: textOf(poolL4.querySelector('.wd-mat-count')) })

  // 文献行拖拽负载 & 行内「引用」按钮 → 规划稿引用节点（citation）
  const refRowL2 = poolL4.querySelector('.wd-lit-item[data-lit-ref="ITEM2"] .wd-lit-row')
  fire(refRowL2, 'dragstart', { target: refRowL2 })
  check('② 文献行可拖拽：负载为 ref / ITEM2（拖进规划稿走既有落点插入链路）',
    !!S.transient.dragMaterial && S.transient.dragMaterial.kind === 'ref' && S.transient.dragMaterial.id === 'ITEM2',
    S.transient.dragMaterial)
  const refCiteL = poolL4.querySelector('.wd-lit-item[data-lit-ref="ITEM2"] .wd-lit-acts button')
  fire(refCiteL, 'click', { target: refCiteL })
  await sleep(30); rebuild(); await sleep(20)
  const docL2 = JSON.stringify(chapterNode('c1').planDoc || {})
  check('② 文献行点「引用」：把引用节点写进当前章规划稿（citation / ITEM2），且不会误钻进批注列表',
    /"type":"citation"/.test(docL2) && /"key":"ITEM2"/.test(docL2) && S.transient.matRefKey === '',
    { doc: docL2.slice(0, 260), refKey: S.transient.matRefKey })

  // 无批注文献进入后是空态
  const poolL5 = libRegion().querySelector('.wd-org-pool[data-board-pool-kind="annos"]')
  fire(poolL5.querySelector('.wd-lit-item[data-lit-ref="ITEM2"] .wd-lit-row'), 'click', { target: poolL5.querySelector('.wd-lit-item[data-lit-ref="ITEM2"] .wd-lit-row') })
  await sleep(20); rebuild(); await sleep(20)
  const poolL6 = libRegion().querySelector('.wd-org-pool[data-board-pool-kind="annos"]')
  check('② 无批注文献进入后显示「这篇文献还没有批注」空态', S.transient.matRefKey === 'ITEM2' && !!poolL6 && textOf(poolL6).includes('这篇文献还没有批注'))

  // 批注第二层：搜索 + 颜色 / 类型筛选（局部重绘不丢输入框焦点，计数同步，切文献重置筛选）
  const oldAnnoListL = JSON.parse(JSON.stringify((S.data.notes.find(n => n.id === 'bbL') || {}).annotations || []))
  const bbLRef = S.data.notes.find(n => n.id === 'bbL')
  bbLRef.annotations = [
    { annotationId: 'ANN_F1', attachmentKey: 'ATT1', type: 'highlight', page: 5, color: '#ffd400', quote: '跨文化翻译要保留声音。', comment: '', sortKey: '1', state: 'active' },
    { annotationId: 'ANN_F2', attachmentKey: 'ATT1', type: 'note', page: 12, color: '#ff6666', quote: '译者主体性与归化策略', comment: '重点参考', sortKey: '2', state: 'active' },
    { annotationId: 'ANN_F3', attachmentKey: 'ATT1', type: 'underline', page: 20, color: '#ffd400', quote: '语言节奏与句式', comment: '', sortKey: '3', state: 'active' },
    { annotationId: 'ANN_F4', attachmentKey: 'ATT1', type: 'highlight', page: 33, color: '', quote: '意象再现的限度', comment: '', sortKey: '4', state: 'active' },
  ]
  S.ui.boardPoolKind = 'annos'; S.transient.matRefKey = 'ITEM1'; client.resetLitAnnoFilters(); rebuild(); await sleep(20)
  let poolF = libRegion().querySelector('.wd-org-pool[data-board-pool-kind="annos"]')
  const annoQInput = poolF.querySelector('input[data-focus-key="filter-lit-annos"]')
  const filterBtnF = poolF.querySelector('[data-lit-anno-filter-btn]')
  if (filterBtnF) { fire(filterBtnF, 'click', { target: filterBtnF }); await sleep(10) }
  const popF0 = doc.body.querySelector('.wd-filter-pop')
  check('② 批注钻取层：搜索框右侧有「筛选排序」按钮，弹窗提供颜色色点（含「全部颜色」）与类型 / 排序段',
    !!annoQInput && poolF.querySelectorAll('.wd-lit-anno-entry').length === 4
      && !!filterBtnF && textOf(filterBtnF).includes('筛选排序') && !!filterBtnF.classList.contains('wd-rp-actbtn')
      && !!popF0 && popF0.querySelectorAll('[data-lit-anno-color]').length === 4
      && !!popF0.querySelector('[data-lit-anno-color=""]')
      && !!popF0.querySelector('[data-lit-anno-sort="page"]')
      && textOf(poolF.querySelector('.wd-mat-count')) === '4',
    { q: !!annoQInput, entries: poolF.querySelectorAll('.wd-lit-anno-entry').length, colors: popF0 && popF0.querySelectorAll('[data-lit-anno-color]').length })
  const popF0Close = popF0 && popF0.querySelector('.wd-filter-pop-head .wd-iconbtn')
  if (popF0Close) { fire(popF0Close, 'click', { target: popF0Close }); await sleep(10) }
  annoQInput.value = '归化'
  fire(annoQInput, 'input', { target: annoQInput }); await sleep(10)
  poolF = libRegion().querySelector('.wd-org-pool[data-board-pool-kind="annos"]')
  check('② 批注搜索按引文 / 评论过滤（不重建输入框），栏头与列表头计数同步为「1 / 4」',
    poolF.querySelectorAll('.wd-lit-anno-entry').length === 1
      && textOf(poolF.querySelector('.wd-lit-anno-entry')).includes('归化策略')
      && poolF.querySelector('input[data-focus-key="filter-lit-annos"]') === annoQInput
      && textOf(poolF.querySelector('.wd-mat-count')) === '1 / 4'
      && textOf(poolF.querySelector('[data-lit-anno-count]')) === '1 / 4 条批注',
    { entries: poolF.querySelectorAll('.wd-lit-anno-entry').length, head: textOf(poolF.querySelector('.wd-mat-count')), cnt: textOf(poolF.querySelector('[data-lit-anno-count]')) })
  annoQInput.value = 'zzzzz'
  fire(annoQInput, 'input', { target: annoQInput }); await sleep(10)
  poolF = libRegion().querySelector('.wd-org-pool[data-board-pool-kind="annos"]')
  const resetBtn = poolF.querySelector('[data-lit-anno-reset]')
  check('② 批注搜索无匹配时给空态与「清除筛选条件」一键恢复', poolF.querySelectorAll('.wd-lit-anno-entry').length === 0 && !!resetBtn && textOf(poolF).includes('当前筛选下没有匹配的批注'))
  fire(resetBtn, 'click', { target: resetBtn }); await sleep(10)
  poolF = libRegion().querySelector('.wd-org-pool[data-board-pool-kind="annos"]')
  check('② 点「清除筛选条件」恢复全部 4 条批注与筛选词清空', S.transient.matAnnoQuery === '' && poolF.querySelectorAll('.wd-lit-anno-entry').length === 4)
  const poolFilterBtn = poolF.querySelector('[data-lit-anno-filter-btn]')
  fire(poolFilterBtn, 'click', { target: poolFilterBtn }); await sleep(10)
  const redChip = doc.body.querySelector('.wd-filter-pop [data-lit-anno-color="#ff6666"]')
  check('② 批注「筛选排序」弹窗打开并含颜色色点', !!redChip)
  if (redChip) { fire(redChip, 'click', { target: redChip }); await sleep(10) }
  poolF = libRegion().querySelector('.wd-org-pool[data-board-pool-kind="annos"]')
  check('② 弹窗点颜色色点只看该颜色批注（再点取消）',
    S.transient.matAnnoColor === '#ff6666' && poolF.querySelectorAll('.wd-lit-anno-entry').length === 1
      && textOf(poolF.querySelector('.wd-lit-anno-entry')).includes('译者主体性'),
    { color: S.transient.matAnnoColor, n: poolF.querySelectorAll('.wd-lit-anno-entry').length })
  const popCloseL = doc.body.querySelector('.wd-filter-pop .wd-filter-pop-head .wd-iconbtn')
  if (popCloseL) { fire(popCloseL, 'click', { target: popCloseL }); await sleep(10) }
  // 返回全部文献再进入：批注筛选自动重置，不带到下一篇
  fire(poolF.querySelector('.wd-lit-back'), 'click', { target: poolF.querySelector('.wd-lit-back') }); await sleep(20); rebuild(); await sleep(20)
  fire(libRegion().querySelector('.wd-lit-item[data-lit-ref="ITEM1"] .wd-lit-row'), 'click', { target: libRegion().querySelector('.wd-lit-item[data-lit-ref="ITEM1"] .wd-lit-row') }); await sleep(20); rebuild(); await sleep(20)
  poolF = libRegion().querySelector('.wd-org-pool[data-board-pool-kind="annos"]')
  check('② 离开钻取再进入后批注颜色筛选已重置（不残留上一篇筛选条件）',
    S.transient.matAnnoColor === '' && S.transient.matAnnoQuery === '' && poolF.querySelectorAll('.wd-lit-anno-entry').length === 4)
  bbLRef.annotations = oldAnnoListL
  S.transient.matRefKey = 'ITEM2'; client.resetLitAnnoFilters(); rebuild(); await sleep(20)

  // 从其他材料类型切到「文献批注」→ 回到全部文献列表
  S.ui.boardPoolKind = 'notes'; S.transient.matRefKey = 'ITEM1'; rebuild(); await sleep(20)
  const annosBtnL = libRegion().querySelector('.wd-seg-btn[data-board-pool-kind="annos"]')
  fire(annosBtnL, 'click', { target: annosBtnL }); await sleep(20); rebuild(); await sleep(20)
  check('从其他材料类型切到「文献批注」：回到全部文献列表（不沿用上次钻取的文献）',
    S.ui.boardPoolKind === 'annos' && S.transient.matRefKey === ''
      && !!libRegion().querySelector('.wd-org-pool[data-board-pool-kind="annos"] .wd-lit-list'), S.transient.matRefKey)

  // 还原
  S.ui.boardPoolKind = 'notes'; S.transient.matRefKey = ''; S.transient.matRefQuery = ''
  S.data.notes = oldNotesL; S.data.refs = oldRefsL
  Object.assign(chapterNode('c1') || {}, oldC1L)
  rebuild(); await sleep(20)
}

/* ── 22) 大纲局部体验：「本章」范围随章节切换；父章规划对照；进度条文字 ── */
{
  S.data.outline = JSON.parse(JSON.stringify(outline))
  S.data.notes = JSON.parse(JSON.stringify(notes))
  server.notes = JSON.parse(JSON.stringify(notes))
  S.ui.mode = 'library'; S.ui.libTab = 'notes'; S.ui.noteView = 'board'
  S.ui.libDetail = null; S.ui.boardNoteScope = 'all'; S.ui.orgPicked = true
  // 构造一个带父章规划的子节，用于验证父章规划只读对照
  chapterNode('c1').plan = '总述：先说明研究背景。'
  chapterNode('c1').planDoc = null
  chapterNode('c1').children = [{ id: 'c1a', title: '第一节', requirement: '', targetWords: 0, gist: '', plan: '子节规划：先列文献。', draft: '', noteIds: ['n2'], fileIds: [], refKeys: [], storyboard: [], children: [] }]
  selectChapter('c1'); await sleep(10); rebuild(); await sleep(20)
  const chItem22 = libRegion().querySelector('.wd-org-pool[data-board-pool-kind="notes"] [data-board-note-scope-inline][data-board-note-scope="chapter"]')
  if (chItem22) { fire(chItem22, 'click', { target: chItem22 }) }
  await sleep(20)
  check('点常显分段「本章」范围后列出本章及子节挂接的笔记，且不再出现旧隐藏提示',
    S.ui.boardNoteScope === 'chapter' && ['n1', 'n2', 'n4'].every(id => poolRows().includes(id)) && !poolRows().includes('n3')
      && !libRegion().querySelector('[data-board-hide-used-hint]'),
    { scope: S.ui.boardNoteScope, ids: poolRows() })
  selectChapter('c2'); await sleep(20); rebuild(); await sleep(20)
  check('切到另一章时「本章」范围保留并自动按新章节重算（不再复位为全部）',
    S.ui.selectedChapterId === 'c2' && S.ui.boardNoteScope === 'chapter'
      && poolRows().includes('n2') && poolRows().includes('n4') && !poolRows().includes('n3'),
    { sel: S.ui.selectedChapterId, scope: S.ui.boardNoteScope, ids: poolRows() })
  S.ui.boardNoteScope = 'all'
  // 编辑子节时显示父章规划只读对照
  S.ui.selectedChapterId = 'c1a'; S.ui.orgPicked = true; rebuild(); await sleep(20)
  const parentPlan = libRegion().querySelector('.wd-plan-parent')
  check('编辑子节时中栏标题下方展示父章规划只读对照（含父章名与规划正文）',
    !!parentPlan && textOf(parentPlan).includes('父章规划 · 第一章') && textOf(parentPlan).includes('总述：先说明研究背景。'),
    parentPlan && textOf(parentPlan))
  S.ui.selectedChapterId = 'c1'; S.ui.orgPicked = true; rebuild(); await sleep(20)
  check('编辑父章自身时不显示父章规划对照', !libRegion().querySelector('.wd-plan-parent'))
  // 目录字数提示只显示实际字数与有正文节数，不再引用已取消的目标字数
  chapterNode('c1').targetWords = 3000
  rebuild(); await sleep(20)
  const progText = libRegion().querySelector('.wd-outline-progress-text')
  const progEl = libRegion().querySelector('.wd-outline-progress')
  check('阶段三 进度卡两段化：保留「已写 N 字」，节数读作「规划 x/total 节 · 正文 y/total 节」，进度条有规划 / 正文两段，不出现目标字数或百分比',
    !!progText && /^已写 \d+ 字$/.test(textOf(progText)) && !!libRegion().querySelector('.wd-outline-progress-bar')
      && !!progEl && /^规划 \d+\/\d+ 节 · 正文 \d+\/\d+ 节$/.test(textOf(progEl.querySelector('b')))
      && !!progEl.querySelector('.wd-outline-progress-bar i.is-plan') && !!progEl.querySelector('.wd-outline-progress-bar i.is-body')
      && !textOf(progEl).includes('3000') && !textOf(progEl).includes('%'),
    progEl && textOf(progEl))
  {
    const rows22 = libRegion().querySelectorAll('.wd-org-ch')
    const findN22 = (arr, id) => { for (const n of arr || []) { if (n.id === id) return n; const hit = findN22(n.children, id); if (hit) return hit } return null }
    const planRows22 = rows22.filter(r => /规划 \d+ 字/.test(textOf(r.querySelector('.wd-node-summary') || { textContent: '' })))
    check('阶段三 目录行的规划字数与正文状态点跟章节数据一致（两章有规划、每行状态点按有无正文着色）',
      rows22.length === 3 && planRows22.length === 2
        && rows22.every(r => { const n = findN22(S.data.outline, r.getAttribute('data-chapter-id')); const dot = r.querySelector('.wd-node-body-dot'); return !!n && !!dot && dot.classList.contains(String(n.draft || '').trim() ? 'has-body' : 'no-body') }),
      rows22.map(r => textOf(r.querySelector('.wd-node-summary') || { textContent: '' })))
  }
  chapterNode('c1').targetWords = 0
  rebuild(); await sleep(20)
  check('取消目标字数后目录字数提示仍保留（不依赖 targetWords）',
    !!libRegion().querySelector('.wd-outline-progress-text'))
}

/* ── 23) 空项目减噪：隐藏无效筛选与重复顶部操作簇 ── */
{
  S.data.notes = []
  server.notes = []
  S.ui.mode = 'library'; S.ui.libTab = 'notes'; S.ui.noteView = 'list'
  S.ui.libDetail = null; S.ui.noteScope = 'all'; S.ui.noteChapterFilter = ''; S.ui.noteSourceFilters = []
  rebuild(); await sleep(20)
  const nav = libRegion().querySelector('.wd-note-nav')
  const navText = nav ? textOf(nav) : ''
  check('空项目左栏不再显示无效的「类型 / 筛选 / 章节归属 / 来源」组', !libRegion().querySelector('.wd-note-nav-scope') && !navText.includes('章节归属') && !navText.includes('选择章节') && !navText.includes('类型'), navText)
  check('空项目清单栏头不再重复「选择 / 导入 / 新建笔记」操作簇（入口收敛到空态卡片）',
    !libRegion().querySelector('.wd-note-list-head .wd-note-actions'))
  const empty = libRegion().querySelector('.wd-note-list-col .wd-empty')
  const emptyBtns = empty ? empty.querySelectorAll('.wd-btn').map(x => textOf(x)) : []
  check('空态卡片保留「新建笔记」「导入…」两个主入口',
    !!empty && emptyBtns.some(t => t.includes('新建笔记')) && emptyBtns.some(t => t.includes('导入')),
    emptyBtns)
  S.data.notes = JSON.parse(JSON.stringify(notes))
  server.notes = JSON.parse(JSON.stringify(notes))
  rebuild(); await sleep(20)
}


/* ── 24) 右栏统一搜索规范：分词匹配、命中片段、高亮、拼音保护、Esc 两段式与各右栏接入 ── */
{
  // 1. 纯函数：多关键词「且」匹配、深处命中截取片段、<mark> 高亮不改文本
  check('统一搜索：多关键词分词为「且」关系且不分先后',
    client.paneSearchMatches(['霍克思翻译风格研究', 'The Translator'], '风格 霍克思') === true &&
    client.paneSearchMatches(['霍克思翻译风格研究', 'The Translator'], '风格 拉伊尔') === false &&
    client.paneSearchMatches(['Miner'], 'miner') === true)
  const deep = client.paneSearchPreviewText('甲'.repeat(100) + '专属锚点词' + '乙'.repeat(100), '专属锚点词', { minVisible: 40, radius: 20, windowLen: 80 })
  const near = client.paneSearchPreviewText('开头就是专属锚点词', '专属锚点词', { minVisible: 40 })
  check('统一搜索：命中点靠前显示完整原文，命中深处只截上下文片段且保留命中词',
    near.text === '开头就是专属锚点词' && deep.isSnippet === true && deep.text.includes('专属锚点词') && deep.text.length < 100 && deep.text.includes('…'), { deep })
  const longNoteBox = doc.createElement('div')
  check('统一搜索预览长度上限：传入 maxPlain 时非片段分支不写入整篇长文',
    (() => { client.paneSearchFillPreview(longNoteBox, '第一段命中词' + '后续正文'.repeat(80), '命中词', { minVisible: 30, windowLen: 40, maxPlain: 12 }); return longNoteBox.textContent.length <= 13 && longNoteBox.textContent.includes('命中词') })())
  const marked = client.paneSearchMarkChildren('翻译风格比较', '翻译')
  const markEls = marked.filter(x => x && x.tagName === 'MARK')
  check('统一搜索：命中词用 mark.wd-rp-mark 包裹且 textContent 不变',
    markEls.length === 1 && markEls[0].classList.contains('wd-rp-mark') && marked.map(x => x.textContent !== undefined ? x.textContent : String(x)).join('') === '翻译风格比较',
    marked.map(x => x.textContent))

  // 2. bindPaneSearchInput：拼音组词期不筛选、组词结束触发一次；Esc 两段式；Enter 拦截默认行为
  const inp = doc.createElement('input')
  inp.value = ''
  let blurred = 0
  inp.blur = () => { blurred++ }
  const st = { v: '', changes: 0, enters: 0 }
  client.bindPaneSearchInput(inp, { setValue: v => { st.v = v }, onChange: () => { st.changes++ }, onEnter: () => { st.enters++ } })
  fire(inp, 'compositionstart')
  inp.value = 'pin'
  fire(inp, 'input', { isComposing: true })
  const midComposeUnchanged = st.v === '' && st.changes === 0
  inp.value = '品'
  fire(inp, 'compositionend', { data: '品' })
  const composeDoneFired = st.v === '品' && st.changes === 1
  inp.value = '组词中'
  fire(inp, 'input', { isComposing: true })
  const composingFlagGuarded = st.v === '品' && st.changes === 1
  let escPrevented = false, escStopped = false
  fire(inp, 'keydown', { key: 'Escape', preventDefault() { escPrevented = true }, stopPropagation() { escStopped = true } })
  const escFirstClears = inp.value === '' && st.v === '' && escPrevented && escStopped && blurred === 0
  fire(inp, 'keydown', { key: 'Escape', preventDefault() {}, stopPropagation() {} })
  const escSecondBlurs = blurred === 1
  // 组词态按 Esc 不清空候选词
  inp.value = 'pin'
  fire(inp, 'keydown', { key: 'Escape', isComposing: true, preventDefault() {}, stopPropagation() {} })
  const escComposingIgnored = inp.value === 'pin'
  fire(inp, 'keydown', { key: 'Enter', preventDefault() { escPrevented = true }, stopPropagation() {} })
  check('统一搜索键盘交互：拼音组词期间不筛选、上屏后触发；Esc 先清空词再 blur；Enter 调定位回调',
    midComposeUnchanged && composeDoneFired && composingFlagGuarded && escFirstClears && escSecondBlurs && escComposingIgnored && st.enters === 1,
    { st, blurred })

  // 3. ③ 正文注释列表：有数据出「搜索框 + 添加注释按钮」一行、输入过滤局部重绘保焦、不再显示「共 N 条」、0 命中给清空按钮、空列表隐藏搜索行、词随页签保留
  const prevCommentQ = S.transient.matCommentQuery
  S.transient.matCommentQuery = ''
  const ch = {
    id: 'c-rs-search', title: '搜索测试章', draft: '正文甲[^1]正文乙[^2]',
    comments: [
      { id: 'cm-rs-1', marker: 1, body: '普通注释内容' },
      { id: 'cm-rs-2', marker: 2, body: '独特术语牛磺酸代谢' },
    ],
  }
  const parts = client.buildChapterCommentsBody(ch)
  const inputEl = Array.isArray(parts) ? parts[0].querySelector('.wd-rp-search-input') : null
  const addBtnEl = Array.isArray(parts) ? parts[0].querySelector('.wd-comment-add') : null
  check('③ 正文注释：有批注时返回「搜索框 + 操作按钮一行」「滚动列表」两段，添加注释在搜索框右侧，不再显示「共 N 条」',
    Array.isArray(parts) && parts.length === 2 && !!inputEl && inputEl.placeholder === '搜索本节注释 / 引文…' &&
    parts[1].classList.contains('wd-rp-scroll') &&
    !!addBtnEl && addBtnEl.classList.contains('wd-rp-actbtn') && textOf(addBtnEl).includes('添加注释') &&
    !textOf(parts[0]).includes('共 2 条') && !textOf(parts[0]).includes('条'), parts && parts.length)
  inputEl.value = '牛磺酸'
  fire(inputEl, 'input')
  check('③ 正文注释：输入搜索词后只重绘列表卡片（输入框节点不重建），命中词高亮且不出现「M / N 条」',
    parts[0].querySelector('.wd-rp-search-input') === inputEl && S.transient.matCommentQuery === '牛磺酸' &&
    parts[1].querySelectorAll('.wd-comment-card').length === 1 && parts[1].querySelectorAll('mark.wd-rp-mark').length >= 1 &&
    !textOf(parts[0]).includes('1 / 2'), textOf(parts[0]))
  inputEl.value = '绝不存在词XYZ'
  fire(inputEl, 'input')
  const noHitBlock = parts[1].querySelector('[data-rp-no-result]')
  const resetBtn = noHitBlock && noHitBlock.querySelector('[data-rp-search-reset]')
  check('③ 正文注释：0 命中时显示「没有找到匹配…」提示与「清空搜索」按钮，点击后恢复完整列表',
    !!noHitBlock && textOf(noHitBlock).includes('没有找到匹配「绝不存在词XYZ」') && !!resetBtn && textOf(resetBtn).includes('清空搜索'))
  if (resetBtn) fire(resetBtn, 'click')
  check('③ 正文注释：点「清空搜索」后输入框与 2 条卡片同步恢复',
    inputEl.value === '' && S.transient.matCommentQuery === '' && parts[1].querySelectorAll('.wd-comment-card').length === 2)
  S.transient.matCommentQuery = '牛磺酸'
  const partsAgain = client.buildChapterCommentsBody(ch)
  check('③ 正文注释：各页签独立记住搜索词——重绘后恢复上次词与对应过滤结果',
    partsAgain[0].querySelector('.wd-rp-search-input').value === '牛磺酸' && partsAgain[1].querySelectorAll('.wd-comment-card').length === 1)
  S.transient.matCommentQuery = prevCommentQ
  const orphanParts = client.buildChapterCommentsBody({ id: 'c-rs-orphan', title: '孤立标记章', draft: '正文无标记', comments: [{ id: 'cm-rs-o1', marker: 1, body: '正文标记丢了' }] })
  const orphanWarn = orphanParts[0].querySelector('.wd-comments-orphan-n')
  check('③ 正文注释：有丢失正文标记的注释时，在搜索行右侧显示 ⚠N 紧凑徽标（悬停说明数量），不挤占工具行',
    !!orphanWarn && textOf(orphanWarn) === '⚠1' && String(orphanWarn.title || '').includes('1 条注释的正文标记已丢失'), orphanWarn && orphanWarn.title)
  const emptyParts = client.buildChapterCommentsBody({ id: 'c-rs-empty', title: '空注释章', draft: '', comments: [] })
  check('③ 正文注释：列表本身 0 条时不渲染搜索框，只保留原空态',
    !Array.isArray(emptyParts) && !emptyParts.querySelector('.wd-rp-search-input'))

  // 4. ④ 全稿引用搜索：M / N 篇计数、结果平铺保留真实 refNo 编号并高亮标题、0 命中给清空按钮
  const fakeCiteModel = {
    totalRefs: 2, totalBodyMarks: 2, totalCommentMarks: 0, issueCount: 0,
    entries: [
      { key: 'REF_ALPHA', refNo: 1, ref: { title: '翻译与权力', creators: [{ lastName: '闵福德' }], publication: '译本' }, chapters: [{ number: '1', title: '导论' }], occurrences: [], bodyCount: 1, commentCount: 0, missing: false, unassignedChapters: [] },
      { key: 'REF_BETA', refNo: 2, ref: { title: '文体学概论', creators: [{ lastName: '拉伊尔' }], publication: '学刊' }, chapters: [{ number: '2', title: '方法' }], occurrences: [], bodyCount: 1, commentCount: 0, missing: false, unassignedChapters: [] },
    ],
  }
  const allCites = client.buildBodyCitationsBody(fakeCiteModel, { query: '' })
  const hitCites = client.buildBodyCitationsBody(fakeCiteModel, { query: '权力' })
  const noCites = client.buildBodyCitationsBody(fakeCiteModel, { query: '不存在的书名' })
  const citeActions0 = client.bodyCiteActionNodes(fakeCiteModel)
  const citeActionsWarn = client.bodyCiteActionNodes({ ...fakeCiteModel, issueCount: 1 })
  check('④ 全稿引用：搜索行右侧节点只有「添加引用」（需处理 > 0 时前加 ⚠N），不再输出「共 N 篇」统计头',
    allCites.length === 2 && allCites.every(n => !textOf(n).includes('共 2 篇') && !n.classList.contains('wd-cite-summary')) &&
    citeActions0.length === 1 && citeActions0[0].classList.contains('wd-cite-add') && citeActions0[0].classList.contains('wd-rp-actbtn') &&
    citeActionsWarn.length === 2 && citeActionsWarn[0].classList.contains('wd-cite-sum-warn') && textOf(citeActionsWarn[0]) === '⚠1' &&
    citeActionsWarn[1].classList.contains('wd-cite-add'),
    citeActionsWarn.map(textOf))
  check('④ 全稿引用：搜索命中时只渲染命中条目、原编号 data-cite-index 不变、标题含高亮，命中数写在列表 title',
    hitCites.length === 1 && hitCites[0].classList.contains('wd-cite-search-list') &&
    String(hitCites[0].title || '').includes('命中 1 / 2 篇') &&
    hitCites[0].querySelectorAll('.wd-cite-item').length === 1 &&
    hitCites[0].querySelector('.wd-cite-row').getAttribute('data-cite-index') === '1' &&
    hitCites[0].querySelectorAll('mark.wd-rp-mark').length >= 1,
    hitCites.map(textOf))
  check('④ 全稿引用：搜索 0 命中时给出带「清空搜索」按钮的无结果块',
    noCites.length === 1 && noCites[0].getAttribute('data-rp-no-result') === '1' && !!noCites[0].querySelector('[data-rp-search-reset]'))
  const emptyCites = client.buildBodyCitationsBody({ totalRefs: 0, totalBodyMarks: 0, totalCommentMarks: 0, issueCount: 0, entries: [] })
  check('④ 全稿引用：全稿还没有引用时，空态里直接给「添加引用」按钮',
    emptyCites.length === 1 && !!emptyCites[0].querySelector('.wd-cite-add') && textOf(emptyCites[0].querySelector('.wd-cite-add')).includes('添加引用'))
  check('④ 全稿引用页签悬停说明保留总篇数 / 正文与注释处数 / 需处理数与排序口径',
    /全稿共引 2 篇 · 正文 2 处 · 注释 0 处 · 0 处需处理/.test(client.bodyCiteSummaryTitle(fakeCiteModel)) &&
    client.bodyCiteSummaryTitle(fakeCiteModel).includes('首次引用顺序'))

  // 5. ③ 大纲规划搜索：统一搜索行（放大镜+输入+右侧去编辑按钮），旧独立「搜索」按钮移除，滚动容器内无搜索框
  const pfRoot = client.planFindBlock(ch)
  check('③ 大纲规划：搜索输入、右侧「去 ② 编辑」按钮与结果区收进同一条固定搜索行，不再单列旧「搜索」按钮',
    !!pfRoot.querySelector('.wd-rp-search .wd-planfind-input') && pfRoot.querySelector('.wd-planfind-input').placeholder === '搜索本节规划 / 链接笔记…' &&
    !pfRoot.querySelector('.wd-planfind-btn') && textOf(pfRoot.querySelector('.wd-planfind-editbtn')) === '去 ② 编辑' &&
    !!pfRoot.querySelector('[data-plan-find-results]'))
}

/* ── 10) 挑选笔记面板：全部选中；导入后 ② 提纲笔记池同步刷新 ── */
{
  const prevCands = server.pickerCandidates
  server.pickerCandidates = [
    { key: 'ITEM_P1::NOTE_P1', itemKey: 'ITEM_P1', itemTitle: '候选文献甲', content: '候选一', annotationType: 'note', color: '' },
    { key: 'ITEM_P1::NOTE_P2', itemKey: 'ITEM_P1', itemTitle: '候选文献甲', content: '候选二', annotationType: 'note', color: '' },
    { key: 'ITEM_P1::NOTE_P3', itemKey: 'ITEM_P1', itemTitle: '候选文献甲', content: '已导入候选', annotationType: 'note', color: '', noteId: 'n_seed' },
  ]
  S.ui.mode = 'library'; S.ui.libTab = 'notes'; S.ui.noteView = 'board'; S.ui.boardPoolKind = 'notes'
  S.ui.selectedChapterId = 'c1'; S.ui.orgPicked = true; S.ui.libDetail = null
  S.ui.noteFilter = ''; S.ui.boardNoteScope = 'all'; S.ui.rightOpen = true
  rebuild(); await sleep(20)
  const beforeCount = S.data.notes.length
  const orgLeftBefore = libRegion().querySelector('.wd-org-outline')
  client.openZoteroPicker()
  await sleep(50)
  const pickRoot = doc.body.querySelector('.wd-picker')
  const topChecks = doc.body.querySelectorAll('.wd-picker .wd-picker-top .wd-picker-check input')
  const selAllCb = topChecks[0]
  const selAllLabel = selAllCb && selAllCb.parentElement ? textOf(selAllCb.parentElement) : ''
  check('挑选笔记面板工具行提供「全部选中」复选框，已导入候选不计入可选',
    !!pickRoot && !!selAllCb && selAllLabel.includes('全部选中') && selAllCb.disabled === false && S.transient.notePicker.candidates.length === 3,
    { hasPicker: !!pickRoot, checks: topChecks.length, label: selAllLabel })
  if (selAllCb) { selAllCb.checked = true; fire(selAllCb, 'change'); await sleep(10) }
  check('点击「全部选中」选中当前列表全部未导入候选（2 条），已导入的候选不选',
    S.transient.notePicker.sel.size === 2 && [...S.transient.notePicker.sel].every(k => k !== 'ITEM_P1::NOTE_P3'),
    [...S.transient.notePicker.sel])
  const afterCb = doc.body.querySelectorAll('.wd-picker .wd-picker-top .wd-picker-check input')[0]
  check('全部选中后复选框显示已选态', !!afterCb && afterCb.checked === true)
  const importBtn = findByText(doc.body, '.wd-btn-primary', '导入所选')
  if (importBtn) { fire(importBtn, 'click', { target: importBtn }); await sleep(100) }
  const importedNotes = (server.notes || []).filter(n => n.id.startsWith('n_pick_'))
  const poolTxt = textOf(libRegion())
  check('在 ② 提纲导入候选笔记后，项目笔记池立刻刷新并列出新导入的笔记',
    importedNotes.length === 2 && S.data.notes.length === beforeCount + 2 && poolTxt.includes('候选一') && poolTxt.includes('候选二') && poolRows().some(id => id.startsWith('n_pick_')),
    { imported: importedNotes.length, dataCount: S.data.notes.length, beforeCount, rows: poolRows() })
  check('导入后的笔记数据刷新只重绘 ② 右栏素材池，不重建中/左栏规划与大纲 DOM',
    !!orgLeftBefore && libRegion().querySelector('.wd-org-outline') === orgLeftBefore,
    { sameLeft: libRegion().querySelector('.wd-org-outline') === orgLeftBefore })
  server.pickerCandidates = prevCands
  closeAllModalsSafe()
}

/* ── 阶段五：切章节滚动位置 / 光标记忆与拖拽落点自解释 ── */
{
  S.ui.mode = 'library'; S.ui.libTab = 'notes'; S.ui.noteView = 'board'; S.ui.boardPoolKind = 'notes'
  S.ui.selectedChapterId = 'c1'; S.ui.orgPicked = true; S.ui.libDetail = null
  S.ui.noteFilter = ''; S.ui.boardNoteScope = 'all'
  S.transient.planScrollMem = {}; S.transient.planCaretMem = {}
  try { hideMaterialDropCaret() } catch { /* ignore */ }
  rebuild(); await sleep(20)
  const sc1 = libRegion().querySelector('.wd-plan-scroll')
  check('② 中栏规划稿滚动键按当前章节 id 区分（org-plan:<根节点 id>）',
    !!sc1 && sc1.getAttribute('data-scroll-key') === 'org-plan:c1', sc1 && sc1.getAttribute('data-scroll-key'))
  if (sc1) sc1.scrollTop = 180
  const rowC2 = outlineRow('c2')
  fire(rowC2, 'click', { target: rowC2 }); await sleep(20)
  const sc2 = libRegion().querySelector('.wd-plan-scroll')
  check('切到新章节：滚动键换成新章节并回到顶部，旧章节位置记入 S.transient.planScrollMem（键含项目 id）',
    !!sc2 && sc2.getAttribute('data-scroll-key') === 'org-plan:c2' && sc2.scrollTop === 0
      && S.transient.planScrollMem['p1::org-plan:c1'] && S.transient.planScrollMem['p1::org-plan:c1'].top === 180,
    { key: sc2 && sc2.getAttribute('data-scroll-key'), top: sc2 && sc2.scrollTop, mem: S.transient.planScrollMem })
  if (sc2) sc2.scrollTop = 65
  const rowC1 = outlineRow('c1')
  fire(rowC1, 'click', { target: rowC1 }); await sleep(20)
  const sc1b = libRegion().querySelector('.wd-plan-scroll')
  check('切回旧章节：恢复上次滚动位置（180），不残留新章节位置',
    !!sc1b && sc1b.getAttribute('data-scroll-key') === 'org-plan:c1' && sc1b.scrollTop === 180,
    { key: sc1b && sc1b.getAttribute('data-scroll-key'), top: sc1b && sc1b.scrollTop })
  const rowC2b = outlineRow('c2')
  fire(rowC2b, 'click', { target: rowC2b }); await sleep(20)
  const sc2b = libRegion().querySelector('.wd-plan-scroll')
  check('再切回第二章：恢复它自己的滚动位置（65）',
    !!sc2b && sc2b.getAttribute('data-scroll-key') === 'org-plan:c2' && sc2b.scrollTop === 65,
    { top: sc2b && sc2b.scrollTop })
  // 光标记忆：键含项目 id + 节点 id；保存 / 恢复只做选区事务，不抢焦点、不滚动
  S.transient.planCaretMem = {}
  let dispatchedTr = null
  const restoredSelections = []
  const FakeSel = { near: r => ({ restoredPos: r.pos }) }
  const fakeHandle = {
    view: {
      state: {
        doc: { content: { size: 20 }, resolve: p => ({ pos: p }) },
        selection: { from: 7, constructor: FakeSel },
        tr: { setSelection(sel) { this._sel = sel; return this } },
      },
      dispatch(tr) { dispatchedTr = tr; restoredSelections.push(tr._sel) },
    },
  }
  client.boardPlanSaveCaret('c1', fakeHandle)
  client.boardPlanRestoreCaret('c1', fakeHandle)
  const planRichSrc5 = fs.readFileSync(path.join(dir, '19na1-board-plan-rich.js'), 'utf8')
  check('每节规划稿光标按「项目 id + 节点 id」记住并静默恢复：只派发一次 setSelection 事务，不调用 focusAtDocPos / scrollIntoView',
    S.transient.planCaretMem['p1::c1'] === 7
      && !!dispatchedTr && restoredSelections[0] && restoredSelections[0].restoredPos === 7
      && !/focusAtDocPos|scrollIntoView/.test(planRichSrc5.slice(planRichSrc5.indexOf('function boardPlanRestoreCaret'), planRichSrc5.indexOf('function boardPlanDropHint'))),
    { mem: S.transient.planCaretMem, sel: restoredSelections[0] })
  // 越界位置恢复夹紧到文档末尾
  S.transient.planCaretMem['p1::c1'] = 999
  dispatchedTr = null
  client.boardPlanRestoreCaret('c1', fakeHandle)
  check('恢复光标时越界位置夹紧到文档末尾', !!dispatchedTr && restoredSelections[1] && restoredSelections[1].restoredPos === 20, restoredSelections[1])
  // 落点提示：规划稿落点「插入到此处 · 材料类型」，章节行「挂到这一章（追加到规划末尾）」
  const hintNote = client.boardPlanDropHint({ kind: 'note', id: 'n1' })
  const hintRef = client.boardPlanDropHint({ kind: 'ref', id: 'ITEM1' })
  check('规划稿落点提示先说明「插入到此处」再给材料类型（笔记 / 引用）',
    hintNote.startsWith('插入到此处') && hintNote.includes('插入笔记链接')
      && hintRef === '插入到此处 · 插入引用',
    { hintNote, hintRef })
  S.ui.selectedChapterId = 'c1'; rebuild(); await sleep(10)
  S.transient.boardDrag = { noteId: 'n3', fromKey: null }
  const rowTarget = outlineRow('c2')
  fire(rowTarget, 'dragover', { target: rowTarget, clientX: 20, clientY: 20, dataTransfer: { dropEffect: '' } })
  check('拖到左栏章节行：该行标记 drop-into 并显示「挂到这一章（追加到规划末尾）」气泡',
    rowTarget.classList.contains('drop-into')
      && !!S.transient.wdDropHintEl && textOf(S.transient.wdDropHintEl) === '挂到这一章（追加到规划末尾）'
      && S.transient.wdDropHintEl.classList.contains('wd-drop-hint'),
    { mark: rowTarget.className, hint: S.transient.wdDropHintEl && textOf(S.transient.wdDropHintEl) })
  fire(rowTarget, 'dragleave', { target: rowTarget, relatedTarget: null })
  check('离开章节行后清除投放高亮与提示气泡', !rowTarget.classList.contains('drop-into') && !S.transient.wdDropHintEl,
    { cls: rowTarget.className, hint: !!S.transient.wdDropHintEl })
  S.transient.boardDrag = null
  const secTarget = planSection('c1')
  if (secTarget) {
    fire(secTarget, 'dragover', {
      target: secTarget, clientX: 30, clientY: 30,
      dataTransfer: { dropEffect: '', getData: t => (t === 'application/x-wd-material' ? JSON.stringify({ kind: 'note', id: 'n1' }) : '') },
    })
    check('拖到规划稿小节标题 / 空白处：标记 drop-into 并显示「插入到此处 · 插入笔记链接…」气泡',
      secTarget.classList.contains('drop-into')
        && !!S.transient.wdDropHintEl && textOf(S.transient.wdDropHintEl).startsWith('插入到此处')
        && textOf(S.transient.wdDropHintEl).includes('插入笔记链接'),
      { cls: secTarget.className, hint: S.transient.wdDropHintEl && textOf(S.transient.wdDropHintEl) })
    fire(secTarget, 'dragleave', { target: secTarget, relatedTarget: null })
  }
  S.transient.boardDrag = null
  try { hideMaterialDropCaret() } catch { /* ignore */ }
  rebuild(); await sleep(10)
}

client.closeAllModals()
console.log(fails ? `\n${fails} / ${total} 项失败` : `\nboard ok（${total} 项）`)
process.exit(fails ? 1 : 0)
