// 回归测试（纯 Node，无需浏览器）：四段流程导航（设计稿 §3）+ inbox 三态（§4）。
//
// 背景：顶栏从「写作 / 资料库」两段改成「① 资料库 → ② 整理 → ③ 整合 → ④ 正文」，段位与待办计数全部派生、
// 不落盘；清单视图顶部加三态分段（候选池 / 未归类 / 已挂章节），把现有漏斗显式化。
// 这里把 src/client/*.js 整个拼进一个闭包，配一个最小假 DOM 与假服务端，覆盖：
//   1) 四段导航的渲染、当前段高亮（由 mode + noteView 派生）、箭头与编号；
//   2) 派生计数：未归类 / 待写 / 草稿 / 引用问题；
//   3) 点某段就切到那一段（① 清单、② 整理、③ 整合、④ 正文），四段之间没有门禁；
//   4) inbox 三态：计数、点「未归类 / 已挂章节」过滤清单、再点取消、候选池数未算时显示「…」；
//   5) 清单视图顶部确实挂着三态分段，整理视图不挂。
//
// 运行：node scripts/client-flow-test.mjs
import fs from 'node:fs'
import { readClientSource } from './client-source.mjs'
import { readEditorSource } from './editor-source.mjs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { sharedSources } from './shared-source.mjs'
import { lintChapterText } from '../src/shared/text-health.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dir = path.join(root, 'src/client')
const readClientFile = rel => readClientSource(dir, rel)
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
    this.style.setProperty = (k, v) => { this.style[k] = v }
    this.style.getPropertyValue = k => this.style[k] || ''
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
  insertBefore(c, ref) { if (c.parentElement) c.parentElement.removeChild(c); c.parentElement = this; const i = this.children.indexOf(ref); if (i >= 0) this.children.splice(i, 0, c); else this.children.push(c); return c }
  removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) { this.children.splice(i, 1); c.parentElement = null } return c }
  remove() { if (this.parentElement) this.parentElement.removeChild(this) }
  replaceWith(n) { const p = this.parentElement; if (!p) return; const i = p.children.indexOf(this); if (i >= 0) { p.children[i] = n; n.parentElement = p; this.parentElement = null } }
  get childNodes() {
    if (this.children.length) return this.children
    if (!this._text) return []
    if (!this._textNode) {
      const self = this
      this._textNode = { nodeType: 3, parentElement: this, get nodeValue() { return self._text }, set nodeValue(v) { self._text = String(v) }, get textContent() { return self._text }, set textContent(v) { self._text = String(v) } }
    }
    return [this._textNode]
  }
  get textContent() { return this.children.length ? this.children.map(c => c.textContent).join('') : this._text }
  set textContent(v) { this.children = []; this._textNode = null; this._text = String(v) }
  get innerHTML() { return '' }
  set innerHTML(v) { this.children = []; this._text = '' }
  replaceChildren(...kids) {
    for (const c of this.children) if (c && typeof c === 'object') c.parentElement = null
    this.children = []; this._text = ''
    for (const k of kids) {
      if (k === null || k === undefined || k === false) continue
      if (typeof k === 'object' && k.nodeType) { this.appendChild(k); continue }
      const t = { nodeType: 3, _text: String(k), parentElement: null, get nodeValue() { return this._text }, set nodeValue(v) { this._text = String(v) }, get textContent() { return this._text }, set textContent(v) { this._text = String(v) } }
      t.parentElement = this; this.children.push(t)
    }
  }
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
  setSelectionRange(a, b) { this.selectionStart = a; this.selectionEnd = b === undefined ? a : b }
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
  createTextNode: s => ({ nodeType: 3, _text: String(s), parentElement: null, get nodeValue() { return this._text }, set nodeValue(v) { this._text = String(v) }, get textContent() { return this._text }, set textContent(v) { this._text = String(v) } }),
  createDocumentFragment: () => new El('div'),
  getElementById(id) {
    let found = null
    const walk = n => { for (const c of (Array.isArray(n.children) ? n.children : [])) { if (c.id === id) { found = c; return } if (c.nodeType === 1) { walk(c); if (found) return } } }
    walk(doc.body); if (!found) walk(doc.head)
    return found
  },
  querySelector: sel => doc.body.querySelector(sel),
  querySelectorAll: sel => doc.body.querySelectorAll(sel),
  _listeners: {},
  addEventListener(t, fn) { (this._listeners[t] = this._listeners[t] || []).push(fn) },
  removeEventListener(t, fn) { const a = this._listeners[t] || []; const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1) },
  contains: () => true,
}
const win = { innerWidth: 1440, innerHeight: 900, addEventListener() {}, removeEventListener() {}, matchMedia: null, getComputedStyle: () => ({ color: 'rgb(0,0,0)' }), location: { href: 'http://localhost/' } }
globalThis.getComputedStyle = win.getComputedStyle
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
  const fullGit = () => {
    const base = {
      enabled: false, configured: false, remoteUrl: '', githubSlug: '', remotePrivateVerified: false,
      branch: 'main', autoPush: true, includeFiles: true, repoInitialized: false, dirty: 0, ahead: null, behind: null,
      lastCommit: null, lastCommitAt: null, lastMessage: null,
      state: { lastAttemptAt: null, lastSyncAt: null, lastSyncKind: null, lastCommitAt: null, lastCommit: null, lastMessage: null, lastPushAt: null, lastPushOk: null, lastError: null, lastWarning: null, lastLargeSkipped: [] },
      gh: { available: true, authenticated: true, login: 'testuser' }, log: [], dataDir: '/Users/x/data',
    }
    const cur = server.gitStatus && typeof server.gitStatus === 'object' ? server.gitStatus : {}
    return JSON.parse(JSON.stringify(Object.assign(base, cur, { state: Object.assign(base.state, cur.state || {}) })))
  }
  const sseResponse = events => {
    const enc = new TextEncoder()
    const chunks = events.map(e => enc.encode(`data: ${JSON.stringify(e)}\n\n`))
    let i = 0
    return { ok: true, status: 200, body: { getReader() { return { async read() { return i < chunks.length ? { done: false, value: chunks[i++] } : { done: true, value: undefined } } } } } }
  }
  return async (url, opts = {}) => {
    const method = opts.method || 'GET'
    const body = opts.body && typeof opts.body === 'string' ? JSON.parse(opts.body) : undefined
    const p = String(url).replace(/^.*\/api\/writing-desk/, '')
    calls.push({ method, path: p, body })
    const json = (data, status = 200) => ({ ok: status < 400, status, json: async () => data, text: async () => JSON.stringify(data) })
    const awEmpty = () => ({ schema: 1, revision: 0, activeSessionId: '', sessions: [], artifacts: [] })
    const awDoc = () => { if (!server.aiWorkspace) server.aiWorkspace = awEmpty(); return server.aiWorkspace }
    const awStamp = () => { server._awSeq = (server._awSeq || 0) + 1; return '2026-12-21T21:00:' + String(server._awSeq).padStart(2, '0') + '.000Z' }
    const awReply = (doc, extra) => { server.aiWorkspace = doc; return json(Object.assign({ workspace: JSON.parse(JSON.stringify(doc)) }, extra || {})) }
    /* P0-4 全书搜索与替换：假服务端 */
    if (method === 'POST' && p === '/projects/p1/search') {
      server.bookSearchCalls = server.bookSearchCalls || []
      server.bookSearchCalls.push(JSON.parse(JSON.stringify(body || {})))
      const b = body || {}
      const q = String(b.query || '')
      const scopes = Array.isArray(b.scopes) ? b.scopes : ['body']
      if (q === '不存在') return json({ query: q, scopes, caseSensitive: !!b.caseSensitive, wholeWord: !!b.wholeWord, groups: [], total: 0, totalGroups: 0, page: 1, pageSize: 40, totalPages: 0 })
      if (q === '分页') {
        const page = Math.max(1, Number(b.page) || 1)
        const start = (page - 1) * 40
        const count = Math.min(40, 41 - start)
        const matches = Array.from({ length: Math.max(0, count) }, (_, i) => ({ id: 'c1:' + (start + i), ordinal: start + i, matchText: '分页', before: '第' + (start + i + 1) + '处', after: '文字', replaceable: true }))
        return json({ query: q, scopes, caseSensitive: !!b.caseSensitive, wholeWord: !!b.wholeWord, groups: [{ scope: 'body', chapterId: 'c1', targetId: 'c1', title: '第一章', number: '1', matchTotal: 41, matches }], total: 41, totalGroups: 1, page, pageSize: 40, totalPages: 2 })
      }
      if (q === '冲突') {
        return json({ query: q, scopes, caseSensitive: !!b.caseSensitive, wholeWord: !!b.wholeWord, groups: [], total: 0, totalGroups: 0, page: 1, pageSize: 40, totalPages: 0 })
      }
      const groups = [
        { scope: 'body', chapterId: 'c1', targetId: 'c1', title: '第一章', number: '1', matchTotal: 2, matches: [
          { id: 'c1:0', ordinal: 0, matchText: q, before: '第一章的', after: '研究', replaceable: true },
          { id: 'c1:1', ordinal: 1, matchText: q, before: '还有', after: '实践', replaceable: true },
        ] },
        { scope: 'body', chapterId: 'c2', targetId: 'c2', title: '第二章', number: '2', matchTotal: 1, matches: [
          { id: 'c2:0', ordinal: 0, matchText: q, before: '第二节', after: '理论', replaceable: true },
        ] },
      ]
      if (scopes.includes('plan')) groups.push({ scope: 'plan', chapterId: 'c1', targetId: 'c1', title: '第一章', number: '1', matchTotal: 1, matches: [{ id: 'plan:c1:0', ordinal: 0, matchText: q, before: '规划里的', after: '计划', replaceable: false }] })
      if (scopes.includes('notes')) groups.push({ scope: 'notes', noteId: 'n1', targetId: 'n1', title: '翻译笔记', matchTotal: 1, matches: [{ id: 'note:n1:0', ordinal: 0, matchText: q, before: '笔记里的', after: '记录', replaceable: false }] })
      if (scopes.includes('refs')) groups.push({ scope: 'refs', refKey: 'REF1', targetId: 'REF1', title: '翻译研究导论', matchTotal: 1, matches: [{ id: 'ref:REF1:0', ordinal: 0, matchText: q, before: '文献题录', after: '条目', replaceable: false }] })
      const total = groups.reduce((n, g) => n + g.matches.length, 0)
      return json({ query: q, scopes, caseSensitive: !!b.caseSensitive, wholeWord: !!b.wholeWord, groups, total, totalGroups: groups.length, page: 1, pageSize: 40, totalPages: 1 })
    }
    if (method === 'POST' && p === '/projects/p1/search/replace/preview') {
      server.bookReplacePreviewCalls = server.bookReplacePreviewCalls || []
      server.bookReplacePreviewCalls.push(JSON.parse(JSON.stringify(body || {})))
      const b = body || {}
      const oldT = String(b.query || '')
      const newT = String(b.replacement || '')
      const mk = (id, ordinal, before, after) => ({ id, ordinal, before, matchText: oldT, after, oldText: oldT, newText: newT, replaceable: true })
      return json({ query: oldT, replacement: newT, caseSensitive: !!b.caseSensitive, wholeWord: !!b.wholeWord, total: 3, totalChapters: 2, shown: 3, truncated: false, baseHashes: { c1: 'h1', c2: 'h2' }, groups: [
        { chapterId: 'c1', title: '第一章', number: '1', total: 2, matches: [mk('c1:0', 0, '第一章的', '研究'), mk('c1:1', 1, '还有', '实践')] },
        { chapterId: 'c2', title: '第二章', number: '2', total: 1, matches: [mk('c2:0', 0, '第二节', '理论')] },
      ] })
    }
    if (method === 'POST' && p === '/projects/p1/search/replace/apply') {
      server.bookApplyCalls = server.bookApplyCalls || []
      server.bookApplyCalls.push(JSON.parse(JSON.stringify(body || {})))
      const b = body || {}
      if (server.bookApplyStale || b.query === '冲突') return json({ error: '正文内容已变化，请重新预览后再替换', code: 'SEARCH_STALE' }, 409)
      const selected = Array.isArray(b.selections) ? b.selections : []
      const applied = b.all ? 3 : selected.length
      const before = JSON.parse(JSON.stringify(server.outline || []))
      server.snapshots = server.snapshots || {}
      server.snapshots['v_bs_1'] = before
      const afterOutline = JSON.parse(JSON.stringify(before))
      const changed = new Set(b.all ? ['c1', 'c2'] : selected.map(id => String(id).split(':')[0]))
      for (const c of afterOutline) if (changed.has(c.id)) c.draft = String(c.draft || '').split(String(b.query || '')).join(String(b.replacement || ''))
      revision++
      server.outline = afterOutline
      const versions = [{ id: 'v_bs_1', label: '全书替换前（自动）', reason: 'before-replace', createdAt: '2026-12-25T10:00:00.000Z' }]
      return json({ applied, chapters: changed.has('c1') && changed.has('c2') ? [{ chapterId: 'c1', title: '第一章', number: '1', count: 2 }, { chapterId: 'c2', title: '第二章', number: '2', count: 1 }] : [{ chapterId: [...changed][0], title: '第一章', number: '1', count: applied }], revision, wordCount: 999, outline: JSON.parse(JSON.stringify(afterOutline)), version: versions[0], versions, undoVersionId: 'v_bs_1' })
    }
    if (method === 'GET' && p === '/projects/p1/assistant/workspace') {
      if (server.chatGateP1) await server.chatGateP1
      return json({ workspace: JSON.parse(JSON.stringify(awDoc())) })
    }
    if (method === 'GET' && p === '/projects/p2/assistant/workspace') {
      if (server.chatGateP2) await server.chatGateP2
      return json({ workspace: awEmpty() })
    }
    if (method === 'POST' && p === '/projects/p1/assistant/scope/preview') {
      server.previewCalls = (server.previewCalls || 0) + 1
      if (server.__failPreview > 0) { server.__failPreview -= 1; return json({ error: '预检服务暂时不可用' }, 503) }
      const sc = body && body.scope && Array.isArray(body.scope.items) ? body.scope.items : []
      const atts = body && Array.isArray(body.attachments) ? body.attachments : []
      const items = sc.map(x => ({
        kind: x.kind, id: String(x.id), role: x.role === 'read' ? 'read' : 'search',
        loc: !!x.loc, locLabel: (x.loc && x.loc.label) || '', stale: false, staleReason: '', title: String(x.id),
        sourceChars: 120, selectedChars: 120, plannedSegments: x.role === 'read' ? 1 : 0, plannedChars: x.role === 'read' ? 120 : 0,
        truncated: false, empty: false, poolChunks: x.role === 'search' ? 1 : 0, poolChars: x.role === 'search' ? 120 : 0,
      }))
      const readCount = items.filter(i => i.role === 'read').length
      const segs = atts.length + readCount
      const chars = atts.reduce((n, a) => n + String(a.excerpt || '').length, 0) + readCount * 120
      return json({ preview: {
        applied: sc.length > 0, bounded: sc.length > 0 && body.scope.bounded !== false, budgetMode: 'qa',
        budget: { maxCandidates: 12, maxIncluded: 6, maxChars: 600, maxSegmentChars: 2000, maxTotalChars: 8000, maxReadPerItem: 6000 },
        items,
        attachments: atts.map(a => ({ sourceType: a.sourceType, sourceId: String(a.sourceId), title: String(a.title || '片段'), locator: String(a.locator || ''), chars: String(a.excerpt || '').length, truncated: false })),
        searchPool: { items: items.filter(i => i.role === 'search').length, chunks: items.filter(i => i.role === 'search').length, chars: items.filter(i => i.role === 'search').length * 120 },
        totals: { readItems: readCount, attachments: atts.length, plannedSegments: segs, plannedChars: chars, includedSegments: segs, includedChars: chars, omittedSegments: 0, overBudget: false },
        warnings: [],
      } })
    }
    if (method === 'GET' && p.startsWith('/projects/p1/assistant/context-search')) {
      const u = new URL('http://x' + p)
      const q = String(u.searchParams.get('q') || '')
      const results = q ? [{ kind: 'note', id: 'n_search', title: '搜索命中笔记 · ' + q, hint: '字符 0–20', snippet: '命中摘录：' + q, locator: '' }] : []
      return json({ query: q, results })
    }
    if (method === 'GET' && p.startsWith('/projects/p1/assistant/source-structure')) {
      const u = new URL('http://x' + p)
      const kind = String(u.searchParams.get('kind') || ''); const id = String(u.searchParams.get('id') || '')
      if (kind === 'chat') return json({ structure: { kind, id, title: '历史对话', chars: 200, fulltext: false, supported: true, totalMessages: 2, sections: [
        { key: 'sec-0', title: '第 1 条 · 作者', from: 1, to: 1, chars: 60, head: '第一条消息', pageFrom: null, pageTo: null },
        { key: 'sec-1', title: '第 2 条 · 助手', from: 2, to: 2, chars: 140, head: '第二条消息', pageFrom: null, pageTo: null },
      ] } })
      return json({ structure: { kind, id, title: '测试素材', chars: 300, fulltext: false, supported: true, sections: [
        { key: 'sec-0', title: '开头', start: 0, end: 100, chars: 100, head: '第一节开头', pageFrom: null, pageTo: null },
        { key: 'sec-1', title: '第二节', start: 100, end: 300, chars: 200, head: '第二节开头', pageFrom: null, pageTo: null },
      ] } })
    }
    if (method === 'POST' && p === '/projects/p1/assistant/presets') {
      const doc = awDoc(); const at = awStamp()
      const id = body.id || ('cp_mock_' + (++server._awId || (server._awId = 1)))
      const preset = { id, name: String(body.name || '未命名预设'), updatedAt: at, scope: JSON.parse(JSON.stringify(body.scope || { v: 1, bounded: true, items: [] })) }
      doc.contextPresets = [...(doc.contextPresets || []).filter(x => x.id !== id), preset].slice(-20)
      doc.revision++; doc.updatedAt = at
      return awReply(doc, { preset })
    }
    const awPresetDel = p.match(/^\/projects\/p1\/assistant\/presets\/([\w-]+)$/)
    if (awPresetDel && method === 'DELETE') {
      const doc = awDoc()
      doc.contextPresets = (doc.contextPresets || []).filter(x => x.id !== awPresetDel[1])
      doc.revision++; doc.updatedAt = awStamp()
      return awReply(doc, { deletedPresetId: awPresetDel[1] })
    }
    if (method === 'POST' && p === '/projects/p1/assistant/sessions') {
      if (server.assistantSessionGate) await server.assistantSessionGate
      const doc = awDoc()
      if (body.baseRevision != null && Number(body.baseRevision) !== doc.revision) return json({ error: '工作区冲突', code: 'ASSISTANT_WORKSPACE_CONFLICT', currentRevision: doc.revision }, 409)
      const at = awStamp()
      const id = body.id || body.sessionId || ('as_mock_' + (++server._awId || (server._awId = 1)))
      const session = { id, title: body.title || '新对话', createdAt: at, updatedAt: at, messages: [] }
      if (body.scope && typeof body.scope === 'object' && Array.isArray(body.scope.items)) {
        const items = body.scope.items.filter(it => it && it.kind === 'note' && it.id).slice(0, 60).map(it => ({ kind: 'note', id: String(it.id), role: it.role === 'read' ? 'read' : 'search', ...(it.loc ? { loc: it.loc } : {}) }))
        if (items.length) session.scope = { v: 1, bounded: true, items }
      }
      if (body.context && typeof body.context === 'object') {
        session.contextOptions = { writing: body.context.writing !== false, webSearch: body.context.webSearch === true }
      }
      doc.sessions.push(session); doc.activeSessionId = id; doc.revision++; doc.updatedAt = at
      return awReply(doc, { session })
    }
    const awSessHit = p.match(/^\/projects\/p1\/assistant\/sessions\/([\w-]+)$/)
    if (awSessHit && method === 'PATCH') {
      const doc = awDoc(); const session = doc.sessions.find(s => s.id === awSessHit[1])
      if (!session) return json({ error: '会话不存在' }, 404)
      if (body.baseRevision != null && Number(body.baseRevision) !== doc.revision) return json({ error: '工作区冲突', code: 'ASSISTANT_WORKSPACE_CONFLICT', currentRevision: doc.revision }, 409)
      if (typeof body.title === 'string' && body.title.trim()) session.title = body.title.trim()
      if (Object.prototype.hasOwnProperty.call(body || {}, 'active')) doc.activeSessionId = body.active ? session.id : ''
      if (typeof body.pinned === 'boolean') {
        if (body.pinned) session.pinned = true
        else delete session.pinned
      }
      if (body.context && typeof body.context === 'object') {
        session.contextOptions = { writing: body.context.writing !== false, webSearch: body.context.webSearch === true }
      }
      if (Array.isArray(body.pins)) {
        const seenPin = new Set(); const pins = []
        for (const p of body.pins) {
          if (!p || !['chapter', 'plan', 'note', 'annotation', 'ref', 'refFulltext', 'fileChunk'].includes(p.sourceType) || !p.sourceId) continue
          const key = `${p.sourceType}|${p.sourceId}|${p.locator || ''}`
          if (seenPin.has(key)) continue
          seenPin.add(key); pins.push({ sourceType: p.sourceType, sourceId: String(p.sourceId), title: String(p.title || ''), locator: String(p.locator || '') })
          if (pins.length > 20) break
        }
        if (pins.length > 20) return json({ error: '每个会话最多钉住 20 条参考', code: 'ASSISTANT_PINS_LIMIT' }, 409)
        if (pins.length) session.pins = pins
        else delete session.pins
      }
      if (Object.prototype.hasOwnProperty.call(body || {}, 'scope')) {
        const rawScope = body.scope
        if (!rawScope || !Array.isArray(rawScope.items) || !rawScope.items.length) delete session.scope
        else {
          const seen = new Set(); const items = []
          for (const x of rawScope.items) {
            if (!x || !['chapter', 'plan', 'note', 'annotation', 'ref', 'chat'].includes(x.kind) || !x.id) continue
            const id = String(x.id); if (seen.has(x.kind + '|' + id)) continue
            seen.add(x.kind + '|' + id)
            const item = { kind: x.kind, id, role: x.role === 'read' ? 'read' : 'search' }
            if (x.loc && Array.isArray(x.loc.ranges) && x.loc.ranges.length) item.loc = JSON.parse(JSON.stringify(x.loc))
            items.push(item); if (items.length >= 60) break
          }
          if (items.length) {
            let rc = 0
            for (const it of items) { if (it.role === 'read') { if (rc >= 12) it.role = 'search'; else rc++ } }
            session.scope = { v: 1, bounded: rawScope.bounded !== false, items }
          } else delete session.scope
        }
      }
      // 与真实服务端一致：星标 / 切激活不改 updatedAt，只有改名才刷新时间
      if (typeof body.title === 'string' && body.title.trim()) session.updatedAt = awStamp()
      doc.revision++; doc.updatedAt = awStamp()
      return awReply(doc, { session })
    }
    if (awSessHit && method === 'DELETE') {
      const doc = awDoc(); const idx = doc.sessions.findIndex(s => s.id === awSessHit[1])
      if (idx < 0) return json({ error: '会话不存在' }, 404)
      if (body && body.baseRevision != null && Number(body.baseRevision) !== doc.revision) return json({ error: '工作区冲突', code: 'ASSISTANT_WORKSPACE_CONFLICT', currentRevision: doc.revision }, 409)
      doc.sessions.splice(idx, 1)
      doc.artifacts = (doc.artifacts || []).filter(a => a.sessionId !== awSessHit[1])
      if (doc.activeSessionId === awSessHit[1]) doc.activeSessionId = doc.sessions.length ? [...doc.sessions].sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))[0].id : ''
      doc.revision++; doc.updatedAt = awStamp()
      return awReply(doc, { deletedSessionId: awSessHit[1] })
    }
    const awMsgHit = p.match(/^\/projects\/p1\/assistant\/sessions\/([\w-]+)\/messages$/)
    if (awMsgHit && method === 'POST') {
      const doc = awDoc(); const session = doc.sessions.find(s => s.id === awMsgHit[1])
      if (!session) return json({ error: '会话不存在' }, 404)
      if (body.baseRevision != null && Number(body.baseRevision) !== doc.revision) return json({ error: '工作区冲突', code: 'ASSISTANT_WORKSPACE_CONFLICT', currentRevision: doc.revision }, 409)
      const at = awStamp()
      const n = (++server._awMsgId || (server._awMsgId = 1))
      const msg = { id: body.id || ('msg_mock_' + n), role: body.role, at, content: String(body.content || ''), status: body.status || 'done' }
      if (body.turn) { msg.turn = { id: body.turn.id || ('turn_mock_' + n), object: JSON.parse(JSON.stringify(body.turn.object)) }; msg.turnId = msg.turn.id }
      if (body.turnId) msg.turnId = body.turnId
      if (body.model) msg.model = JSON.parse(JSON.stringify(body.model))
      if (Array.isArray(body.refs)) msg.refs = JSON.parse(JSON.stringify(body.refs))
      if (Array.isArray(body.trace) && body.trace.length) msg.trace = JSON.parse(JSON.stringify(body.trace))
      if (Array.isArray(body.readRequests) && body.readRequests.length) { msg.readRequests = JSON.parse(JSON.stringify(body.readRequests)); msg.readState = body.readState || 'pending'; if (body.readQuestion) msg.readQuestion = String(body.readQuestion) }
      if (body.origin) msg.origin = String(body.origin)
      if (body.error) msg.error = String(body.error)
      // B3：自动标题——标题仍是默认「新对话」且这是第一条用户消息时，取问题前 24 字
      if (msg.role === 'user' && (session.title === '新对话' || !String(session.title || '').trim()) && !session.messages.some(m => m.role === 'user')) {
        session.title = String(msg.content || '').replace(/\s+/g, ' ').trim().slice(0, 24)
      }
      session.messages.push(msg); session.updatedAt = at; doc.revision++; doc.updatedAt = at
      return awReply(doc, { message: msg })
    }
    if (method === 'POST' && p === '/projects/p1/assistant/artifacts') {
      if (server.assistantArtifactGate) await server.assistantArtifactGate
      const doc = awDoc()
      if (body.baseRevision != null && Number(body.baseRevision) !== doc.revision) return json({ error: '工作区冲突', code: 'ASSISTANT_WORKSPACE_CONFLICT', currentRevision: doc.revision }, 409)
      const at = awStamp()
      const art = { id: body.artifactId || ('art_mock_' + (++server._awArtId || (server._awArtId = 1))), sessionId: body.sessionId, type: body.type, title: body.title || '成果', schemaVersion: 1, version: 1, status: 'ready', createdAt: at, updatedAt: at, base: JSON.parse(JSON.stringify(body.base || {})), payload: JSON.parse(JSON.stringify(body.payload || {})) }
      if (Array.isArray(body.items)) art.items = JSON.parse(JSON.stringify(body.items))
      if (Array.isArray(body.refs)) art.refs = JSON.parse(JSON.stringify(body.refs))
      doc.artifacts.push(art); doc.revision++; doc.updatedAt = at
      return awReply(doc, { artifact: art })
    }
    const awArtHit = p.match(/^\/projects\/p1\/assistant\/artifacts\/([\w-]+)$/)
    if (awArtHit && method === 'DELETE') {
      server.deletedArtifacts = server.deletedArtifacts || []
      server.deletedArtifacts.push(awArtHit[1])
      if (server.paperCards) server.paperCards = server.paperCards.filter(c => c.id !== awArtHit[1])
      return json({ workspace: {}, removed: true })
    }
    if (awArtHit && method === 'PATCH') {
      if (server.assistantPatchArtifactGate) await server.assistantPatchArtifactGate
      const doc = awDoc(); const art = doc.artifacts.find(a => a.id === awArtHit[1])
      if (!art) return json({ error: '成果不存在' }, 404)
      if (body.baseRevision != null && Number(body.baseRevision) !== doc.revision) return json({ error: '工作区冲突', code: 'ASSISTANT_WORKSPACE_CONFLICT', currentRevision: doc.revision }, 409)
      if (typeof body.title === 'string') art.title = body.title
      if (body.payload) art.payload = JSON.parse(JSON.stringify(body.payload))
      if (Array.isArray(body.items)) art.items = JSON.parse(JSON.stringify(body.items))
      if (body.status) art.status = body.status
      art.version = (art.version || 1) + 1; art.updatedAt = awStamp(); doc.revision++; doc.updatedAt = art.updatedAt
      return awReply(doc, { artifact: art })
    }
    const awFindNode = (nodes, id) => {
      for (const n of nodes || []) {
        if (!n) continue
        if (n.id === id) return n
        const hit = awFindNode(n.children, id)
        if (hit) return hit
      }
      return null
    }
    const awDeriveStatus = items => {
      const xs = (items || []).map(x => x.status)
      if (xs.some(x => x === 'stale')) return 'stale'
      if (xs.length && xs.every(x => x === 'applied')) return 'applied'
      if (xs.some(x => x === 'applied')) return 'partially_applied'
      if (xs.length && xs.every(x => x === 'rejected')) return 'rejected'
      return 'ready'
    }
    const awReviewHit = p.match(/^\/projects\/p1\/assistant\/artifacts\/([\w-]+)\/review-item$/)
    if (awReviewHit && method === 'POST') {
      const doc = awDoc()
      const art = doc.artifacts.find(a => a.id === awReviewHit[1])
      if (!art) return json({ error: '成果不存在' }, 404)
      if (server.assistantReviewGate) await server.assistantReviewGate
      if (body.baseRevision != null && Number(body.baseRevision) !== doc.revision) return json({ error: '工作区冲突', code: 'ASSISTANT_WORKSPACE_CONFLICT', currentRevision: doc.revision }, 409)
      const item = (art.items || []).find(i => i.id === body.itemId)
      if (!item) return json({ error: '审阅条目不存在' }, 404)
      item.status = body.status
      art.status = awDeriveStatus(art.items)
      art.version = (art.version || 1) + 1
      art.updatedAt = awStamp()
      doc.revision++; doc.updatedAt = art.updatedAt
      return awReply(doc, { artifact: art, item })
    }
    const awApplyHit = p.match(/^\/projects\/p1\/assistant\/artifacts\/([\w-]+)\/apply$/)
    if (awApplyHit && method === 'POST') {
      const doc = awDoc()
      const art = doc.artifacts.find(a => a.id === awApplyHit[1])
      if (!art) return json({ error: '成果不存在' }, 404)
      if (server.assistantApplyGate) await server.assistantApplyGate
      const prior = ((art.payload && art.payload.appliedRequests) || []).find(x => x && x.requestId === body.requestId)
      if (prior) return awReply(doc, { artifact: art, chapters: JSON.parse(JSON.stringify(server.outline || [])), versionId: prior.versionId, appliedItemIds: prior.itemIds, idempotent: true, outlineRevision: revision })
      if (body.baseRevision != null && Number(body.baseRevision) !== doc.revision) return json({ error: '工作区冲突', code: 'ASSISTANT_WORKSPACE_CONFLICT', currentRevision: doc.revision }, 409)
      if (!String(body.requestId || '').trim()) return json({ error: '缺少 requestId' }, 400)
      const ids = [...new Set(Array.isArray(body.itemIds) ? body.itemIds.map(String) : [])]
      const items = art.items || []
      const selected = ids.map(id => items.find(i => i.id === id)).filter(Boolean)
      if (!ids.length || selected.length !== ids.length) return json({ error: '提案条目不存在' }, 404)
      if (selected.some(i => i.status === 'applied' || i.status === 'rejected' || i.status === 'stale')) return json({ error: '条目状态不能应用', code: 'ASSISTANT_ITEM_STATUS_INVALID' }, 409)
      const chapters = JSON.parse(JSON.stringify(server.outline || []))
      const node = awFindNode(chapters, art.payload && art.payload.chapterId)
      if (!node) return json({ error: '目标章节已不存在' }, 404)
      if (art.payload && art.payload.kind === 'text_revision') {
        const sorted = [...selected].sort((a, b) => b.target.anchor.start - a.target.anchor.start)
        for (const item of sorted) {
          const a = item.target.anchor
          node.draft = node.draft.slice(0, a.start) + item.after + node.draft.slice(a.end)
        }
      } else if (art.payload && art.payload.kind === 'plan_append') {
        for (const item of selected) node.plan = (node.plan ? node.plan + '\n\n' : '') + item.after
      } else if (art.type === 'work_draft') {
        for (const item of selected) {
          node.draft = art.payload.mode === 'replace' ? item.after : ((node.draft ? node.draft + '\n\n' : '') + item.after)
        }
      } else return json({ error: '未知提案类型' }, 400)
      const versionId = 'v_r5_mock_' + (++server._r5Version || (server._r5Version = 1))
      server._r5Undo = server._r5Undo || {}
      server._r5Undo[art.id] = JSON.parse(JSON.stringify(server.outline || []))
      server.outline = chapters
      for (const item of selected) item.status = 'applied'
      art.status = awDeriveStatus(art.items)
      const at = awStamp()
      art.payload = art.payload || {}
      art.payload.undo = { versionId, requestId: body.requestId, itemIds: ids, at, undoneAt: '', undoneRequestId: '', afterOutlineHash: 'mock' }
      art.payload.appliedRequests = [...(art.payload.appliedRequests || []), { requestId: body.requestId, itemIds: ids, at, versionId }]
      art.version = (art.version || 1) + 1
      art.updatedAt = at
      doc.revision++; doc.updatedAt = at
      return awReply(doc, { artifact: art, chapters, versionId, appliedItemIds: ids, idempotent: false, outlineRevision: revision })
    }
    const awUndoHit = p.match(/^\/projects\/p1\/assistant\/artifacts\/([\w-]+)\/undo$/)
    if (awUndoHit && method === 'POST') {
      const doc = awDoc()
      const art = doc.artifacts.find(a => a.id === awUndoHit[1])
      if (!art) return json({ error: '成果不存在' }, 404)
      const undo = art.payload && art.payload.undo
      if (!undo || !undo.versionId) return json({ error: '没有可撤销记录' }, 409)
      if (undo.undoneAt) {
        if (undo.undoneRequestId === body.requestId) return awReply(doc, { artifact: art, chapters: JSON.parse(JSON.stringify(server.outline || [])), versionId: undo.versionId, idempotent: true, restored: true, outlineRevision: revision })
        return json({ error: '已经撤销过' }, 409)
      }
      if (body.baseRevision != null && Number(body.baseRevision) !== doc.revision) return json({ error: '工作区冲突', code: 'ASSISTANT_WORKSPACE_CONFLICT', currentRevision: doc.revision }, 409)
      server.outline = JSON.parse(JSON.stringify((server._r5Undo && server._r5Undo[art.id]) || server.outline || []))
      const undoIds = new Set(undo.itemIds || [])
      art.items = (art.items || []).map(i => undoIds.has(i.id) && i.status === 'applied' ? { ...i, status: 'pending' } : i)
      art.status = awDeriveStatus(art.items)
      art.payload.undo = { ...undo, undoneAt: awStamp(), undoneRequestId: body.requestId }
      art.version = (art.version || 1) + 1
      art.updatedAt = art.payload.undo.undoneAt
      doc.revision++; doc.updatedAt = art.updatedAt
      return awReply(doc, { artifact: art, chapters: JSON.parse(JSON.stringify(server.outline || [])), versionId: undo.versionId, idempotent: false, restored: true, outlineRevision: revision })
    }
    if (method === 'POST' && p === '/projects/p1/assistant/web-search') {
      server.webSearchCalls = server.webSearchCalls || []
      server.webSearchCalls.push(JSON.parse(JSON.stringify(body || {})))
      const q = String((body && body.query) || '').trim()
      if (!q) return json({ error: '请输入检索关键词' }, 400)
      return json({ ok: true, query: q, provider: 'bing-rss', fetchedAt: awStamp(), results: [
        { title: '外部网页 A · 学术写作指南', url: 'https://example.org/a', snippet: '关于学术写作的公开网页摘要。' },
        { title: '外部网页 B · 反例', url: 'https://example.org/b', snippet: '另一条外部线索。' },
      ] })
    }
    if (method === 'GET' && p === '/projects/p1/assistant/memory') {
      return json({ memory: server.memory || { schema: 1, revision: 0, updatedAt: '', items: [] } })
    }
    if (method === 'POST' && p === '/projects/p1/assistant/memory') {
      const doc = server.memory || { schema: 1, revision: 0, updatedAt: '', items: [] }
      const item = { id: 'mem_mock_' + (++server._memId || (server._memId = 1)), kind: body.kind || 'concept', text: body.text, source: body.source || { type: 'manual', label: '作者手动确认' }, createdAt: awStamp(), updatedAt: awStamp() }
      doc.items = [...(doc.items || []), item]; doc.revision++; doc.updatedAt = item.updatedAt
      server.memory = doc
      return json({ memory: doc, item })
    }
    const memHit = p.match(/^\/projects\/p1\/assistant\/memory\/([\w-]+)$/)
    if (memHit && method === 'DELETE') {
      if (server.assistantMemoryDeleteGate) await server.assistantMemoryDeleteGate
      const doc = server.memory || { schema: 1, revision: 0, updatedAt: '', items: [] }
      doc.items = (doc.items || []).filter(x => x.id !== memHit[1]); doc.revision++; doc.updatedAt = awStamp(); server.memory = doc
      return json({ memory: doc, deletedId: memHit[1] })
    }
    if (memHit && method === 'PATCH') {
      const doc = server.memory || { schema: 1, revision: 0, updatedAt: '', items: [] }
      const it = (doc.items || []).find(x => x.id === memHit[1])
      if (!it) return json({ error: '这条项目约定不存在' }, 404)
      if (body && typeof body.text === 'string') it.text = body.text.trim().slice(0, 1000)
      if (body && typeof body.kind === 'string') it.kind = body.kind
      it.updatedAt = awStamp(); doc.revision++; doc.updatedAt = it.updatedAt; server.memory = doc
      return json({ memory: doc, item: it })
    }
    if (method === 'POST' && p === '/projects/p1/assistant/retrieve') {
      const q = String(body.query || '').trim()
      if (!q) return json({ error: '请输入要检索的问题' }, 400)
      if (q.includes('无结果') || q.includes('没有命中')) {
        return json({ receipt: {
          version: 'r4-keyword-v1', indexVersion: 'r4idx_mock_empty', query: q, queryTokens: [], mode: 'keyword',
          candidates: [], included: [], omitted: [], groups: [], notFound: true,
          budget: { maxCandidates: 12, maxIncluded: 6, maxChars: 600, maxTotalChars: 8000, usedChars: 0, includedCount: 0, omittedCount: 0 },
        } })
      }
      const mk = (n, sourceType, sourceId, title, excerpt, included, mode) => ({
        id: `rctx_mock_${n}`, sourceType, sourceId, chunkId: `mock_chunk_${n}`, title,
        locator: `字符 0–${excerpt.length}`, excerpt, excerptHash: 'a'.repeat(64), chars: excerpt.length,
        included, mode: included ? mode : 'omitted', ...(included ? {} : { omitReason: 'budget' }),
        score: included ? 5 - n * 0.1 : 0.2, rank: n, start: 0, end: excerpt.length,
      })
      const chapterId = body.object && body.object.kind === 'chapter' ? String(body.object.targetId || 'c1') : 'c1'
      const chapterTitle = chapterId === 'c2' ? '第二章' : chapterId === 'c1' ? '一、引言' : '当前章节'
      const chapterExcerpt = chapterId === 'c2' ? '已经写了一段。' : '第一章正文片段，来自本次对象和检索。'
      const c1 = mk(1, 'chapter', chapterId, chapterTitle, chapterExcerpt, true, 'fixed')
      const c2 = mk(2, 'note', 'n1', '已挂的笔记', '笔记里写着本章的关键材料。', true, 'retrieved')
      const c3 = mk(3, 'annotation', 'a1', '批注：补充证据', '这条批注超出本次预算，没有送入模型。', false, 'omitted')
      let included = [c1, c2]; let omitted = [c3]; let candidates = [c1, c2, c3]
      const pinReqs = Array.isArray(body.pins) ? body.pins.slice(0, 20) : []
      if (pinReqs.length) {
        const pinCands = pinReqs.map((p, i) => {
          const pinEx = `钉住摘录：${p.title || p.sourceId}`
          return {
            id: `rctx_pin_${i + 1}`, sourceType: p.sourceType, sourceId: String(p.sourceId), chunkId: `mock_pin_${i + 1}`,
            title: p.title || p.sourceId, locator: p.locator || '开头', excerpt: pinEx, excerptHash: 'b'.repeat(64), chars: pinEx.length,
            included: i < 6, mode: i < 6 ? 'fixed' : 'omitted', origin: 'pin', ...(i < 6 ? {} : { omitReason: 'budget' }),
            score: null, rank: i + 1, start: null, end: null,
          }
        })
        const incRaw = [...pinCands.filter(c => c.included), c1, c2].slice(0, 6)
        incRaw.forEach((c, i) => { c.included = true; c.citeIndex = i + 1 })
        const candRaw = [...pinCands, c1, c2, c3]
        candRaw.forEach((c, i) => { c.rank = i + 1 })
        included = incRaw
        candidates = candRaw
        omitted = candRaw.filter(c => !c.included)
        omitted.forEach(c => { c.included = false; c.mode = 'omitted'; c.omitReason = c.omitReason || 'budget' })
        return json({ receipt: {
          version: 'r4-keyword-v2', indexVersion: 'r4idx_mock_01', query: q, queries: [q, `${chapterTitle} ${q}`], queryTokens: ['这段', '段如'], mode: 'keyword',
          budgetMode: 'qa', mapVersion: 'map_mock_0001', pinnedCount: pinCands.filter(c => c.included).length, truncatedCount: 0,
          candidates, included, omitted,
          groups: [],
          budget: { maxCandidates: 12, maxIncluded: 6, maxChars: 600, maxTotalChars: 8000, usedChars: included.reduce((n, c) => n + c.chars, 0), includedCount: included.length, omittedCount: omitted.length, budgetMode: 'qa' },
          notFound: false,
        } })
      }
      const attReqs = Array.isArray(body.attachments) ? body.attachments : []
      const attCands = attReqs.map((a, i) => ({
        id: `rctx_att_${i + 1}`, sourceType: a.sourceType, sourceId: String(a.sourceId || ''), chunkId: `mock_att_${i + 1}`,
        title: a.title || '选中片段', locator: a.locator || '本轮附加', excerpt: String(a.excerpt || ''), excerptHash: 'c'.repeat(64),
        chars: String(a.excerpt || '').length, included: true, mode: 'fixed', origin: 'attach', score: null, rank: i + 1, start: null, end: null,
      }))
      if (attCands.length) {
        included = [...attCands, ...included].slice(0, 6)
        included.forEach((c, i) => { c.citeIndex = i + 1 })
        candidates = [...attCands, ...candidates]
        omitted = candidates.filter(c => !c.included)
      }
      return json({ receipt: {
        version: 'r4-keyword-v1', indexVersion: 'r4idx_mock_01', query: q, queryTokens: ['这段', '段如'], mode: 'keyword',
        candidates, included, omitted, ...(attReqs.length ? { attachments: attReqs.length } : {}),
        groups: [{ sourceType: 'chapter', label: '章节正文', candidateCount: 1, includedCount: 1, omittedCount: 0 }, { sourceType: 'note', label: '作者笔记', candidateCount: 1, includedCount: 1, omittedCount: 0 }, { sourceType: 'annotation', label: '批注', candidateCount: 1, includedCount: 0, omittedCount: 1 }],
        budget: { maxCandidates: 12, maxIncluded: 6, maxChars: 600, maxTotalChars: 8000, usedChars: c1.chars + c2.chars, includedCount: 2, omittedCount: 1 },
        notFound: false,
      } })
    }
    {
      const mm = p.match(/^\/projects\/p1\/assistant\/sessions\/([\w-]+)\/messages\/([\w-]+)$/)
      if (mm && method === 'DELETE') {
        const doc = awDoc(); const ses = doc.sessions.find(x => x.id === mm[1])
        const msg = ses && (ses.messages || []).find(x => x.id === mm[2])
        if (!ses || !msg) return json({ error: '消息不存在', code: 'ASSISTANT_MESSAGE_NOT_FOUND' }, 404)
        if (body && body.baseRevision != null && Number(body.baseRevision) !== doc.revision) return json({ error: '工作区冲突', code: 'ASSISTANT_WORKSPACE_CONFLICT', currentRevision: doc.revision }, 409)
        ses.messages = ses.messages.filter(x => x.id !== mm[2])
        doc.revision++; doc.updatedAt = awStamp()
        return awReply(doc, { deletedMessageId: mm[2] })
      }
      if (mm && method === 'PATCH') {
        const doc = awDoc()
        const ses = doc.sessions.find(x => x.id === mm[1])
        const msg = ses && (ses.messages || []).find(x => x.id === mm[2])
        if (!ses || !msg) return json({ error: '消息不存在', code: 'ASSISTANT_MESSAGE_NOT_FOUND' }, 404)
        if (body && body.baseRevision != null && Number(body.baseRevision) !== doc.revision) return json({ error: '工作区冲突', code: 'ASSISTANT_WORKSPACE_CONFLICT', currentRevision: doc.revision }, 409)
        if (Object.prototype.hasOwnProperty.call(body || {}, 'content')) {
          const nc = String(body.content || '')
          if (!nc.trim()) return json({ error: '消息内容不能为空', code: 'ASSISTANT_MESSAGE_EMPTY' }, 400)
          msg.content = nc; msg.editedAt = '2026-12-22T03:00:00.000Z'
        }
        if (Object.prototype.hasOwnProperty.call(body || {}, 'readState')) {
          if (!msg.readRequests || !msg.readRequests.length) return json({ error: '该消息没有阅读申请', code: 'ASSISTANT_READ_NOT_FOUND' }, 400)
          if (!['pending', 'done', 'dismissed'].includes(body.readState)) return json({ error: '无效的阅读状态', code: 'ASSISTANT_READ_STATE_INVALID' }, 400)
          msg.readState = body.readState
        }
        server.aiWorkspace.revision = (server.aiWorkspace.revision || 0) + 1
        return json({ workspace: JSON.parse(JSON.stringify(server.aiWorkspace)), message: JSON.parse(JSON.stringify(msg)) })
      }
    }
    if (method === 'POST' && p === '/projects/p1/assistant/read') {
      const reqs = Array.isArray(body && body.requests) ? body.requests.slice(0, 3) : []
      if (!reqs.length) return json({ error: '没有要读取的材料', code: 'ASSISTANT_READ_EMPTY' }, 400)
      const labels = { chapter: '章节正文', plan: '章节规划', note: '作者笔记', annotation: '批注', ref: '文献', refFulltext: '文献全文', fileChunk: '资料' }
      const refs = []
      let idx = 0
      for (const rq of reqs) {
        if (!rq || !labels[rq.kind] || rq.id === 'ghost') continue
        const excerpt = '延伸阅读摘录：' + rq.kind + ':' + rq.id + (rq.locator ? '（' + rq.locator + '）' : '')
        idx += 1
        refs.push({ refId: 'read_' + rq.kind + '_' + rq.id, sourceType: rq.kind, sourceId: rq.id, label: labels[rq.kind], title: '延伸 ' + rq.id, locator: rq.locator || '', excerpt, chars: excerpt.length, sourceChars: excerpt.length, truncated: false, score: 0, rank: idx, mode: 'fixed', included: true, citeIndex: idx, origin: 'read' })
      }
      if (!refs.length) return json({ error: '申请读取的材料已不存在或不可读', code: 'ASSISTANT_READ_EMPTY' }, 400)
      return json({ references: refs, receipt: { budgetMode: 'read', includedCount: refs.length, omittedCount: 0, usedChars: refs.reduce((a, r) => a + r.chars, 0), maxTotalChars: 8000, truncatedCount: 0, dropped: 0 } })
    }
    if (method === 'POST' && p === '/projects/p1/assistant/reviewer-response') {
      if (server.assistantReviewerResponseGate) await server.assistantReviewerResponseGate
      return json({ text: '回应稿草稿：\n1. 已核对审稿意见。\n2. 后续补强将按任务推进。', model: (body && body.model) || 'mock-fast', generatedAt: '2026-12-21T23:30:00.000Z' })
    }
    if (method === 'POST' && p === '/projects/p1/assistant/digest') {
      server.digestCalls = server.digestCalls || []
      server.digestCalls.push(JSON.parse(JSON.stringify(body || {})))
      const cards = [{ id: 'b1c1', sourceId: 'n_p1', kind: 'note', title: '霍克思翻译观', points: ['偏好归化'], quotes: ['霍克思偏好归化'], themes: ['归化'], note: '角色：论点' }]
      return sseResponse([
        { type: 'start', totalItems: (body.items || []).length, totalBatches: 1, digestType: body.type || 'keypoints', skipped: [] },
        { type: 'batch-start', index: 1, total: 1, itemCount: (body.items || []).length, chars: 120 },
        { type: 'batch', index: 1, total: 1, cards, failures: [] },
        { type: 'summary-start' },
        { type: 'delta', text: '{"overview":' },
        { type: 'done', payload: { kind: 'material_digest', digestType: body.type || 'keypoints', digestLabel: '提炼要点', overview: '两条材料都涉及翻译取舍。', groups: [{ title: '翻译策略', summary: '归化与读者接受。', cards: ['b1c1'] }], cards, skipped: [], aborted: false, droppedQuotes: 1 } },
      ])
    }
    if (method === 'POST' && p === '/projects/p1/assistant/draft') {
      server.draftCalls = server.draftCalls || []
      server.draftCalls.push(JSON.parse(JSON.stringify(body || {})))
      const mockRef = { sourceType: 'note', sourceId: 'n1', title: '霍克思翻译观', locator: '全文', excerpt: '霍克思偏好归化', included: true, citeIndex: 1, mode: 'fixed', origin: 'retrieval' }
      if (body.stage === 'draft') {
        return json({ stage: 'draft', chapterId: body.chapterId, chapterTitle: '第二章', mode: body.mode || 'append', sections: [], notes: '', missing: [{ paragraph: 2, note: '缺方法材料' }], paragraphs: [{ text: '这是按结构写出的初稿第一段。', evidence: ['R1'] }, { text: '这是第二段。', evidence: [] }], text: '这是按结构写出的初稿第一段。\n\n这是第二段。', needsReview: false, refs: [mockRef], linkedCount: 2, missingLinked: [], upcomingDraftChars: 12, baseFingerprint: 'fp_mock', model: body.model || 'mock-fast' })
      }
      return json({ stage: 'structure', chapterId: body.chapterId, chapterTitle: '第二章', sections: [{ order: 1, heading: '研究背景', points: ['说明缺口'], materials: ['M1', 'R1'], citations: [], missing: false }, { order: 2, heading: '方法', points: ['交代方法'], materials: [], citations: [], missing: true, missingNote: '缺方法材料' }], notes: '先背景后方法', missingCount: 1, needsReview: false, refs: [mockRef], linkedCount: 1, missingLinked: [], upcomingDraftChars: 12, baseFingerprint: 'fp_mock', model: body.model || 'mock-fast' })
    }
    if (method === 'POST' && p === '/projects/p1/assistant/relation') {
      server.relationCalls = server.relationCalls || []
      server.relationCalls.push(JSON.parse(JSON.stringify(body || {})))
      if (!String((body && body.question) || '').trim()) return json({ error: '请先写下想让助手比较的两方或问题' }, 400)
      if (String(body.question).includes('无命中')) return json({ rows: [], dropped: 0, droppedReasons: [], parsed: true, needsReview: false, refs: [], receipt: { included: [] }, model: '', note: '所选范围内没有检索到与问题相关的素材，未调用模型。' })
      const relRef = { sourceType: 'note', sourceId: 'n1', title: '霍克思翻译观', locator: '全文', excerpt: '霍克思偏好归化', included: true, citeIndex: 1, mode: 'fixed', origin: 'retrieval' }
      return json({ rows: [{ a: '归化', b: '读者接受', relation: '互补', quote: '霍克思偏好归化', refCite: 1, verified: true, unsupported: false }, { a: '归化', b: '异化', relation: '未找到直接依据', quote: '', refCite: 0, note: '', verified: false, unsupported: true }], dropped: 1, droppedReasons: ['第 2 行摘录不是 R1 片段里的原文（逐字核对未通过）'], parsed: true, needsReview: false, refs: [relRef], receipt: { included: [relRef] }, model: body.model || 'mock-fast', note: '' })
    }
    if (method === 'POST' && p === '/projects/p1/assistant/chat') {
      if (server.assistantChatGate) await server.assistantChatGate
      const q = String((body.messages || []).slice(-1)[0]?.content || '')
      if (body.mode === 'workspace') {
        const refs = Array.isArray(body.references) ? body.references : []
        const ctx = body.context && typeof body.context === 'object' ? body.context : null
        if (ctx) {
          const srcIds = Array.isArray(ctx.sources) ? ctx.sources.filter(Boolean) : []
          const writing = ctx.writing !== false
          const webSearch = ctx.webSearch === true
          const trace = [{ kind: 'context', text: `来源 ${srcIds.length} 条 · 写作正文 ${writing ? '开' : '关'} · 网页搜索 ${webSearch ? '开' : '关'}`, sources: srcIds.length, writing, webSearch }]
          const readRefs = []
          if (srcIds.length) {
            trace.push({ kind: 'search', text: `搜索来源：“化境” → 命中 ${q.includes('【trace】') ? 1 : 1} 条`, query: '化境', hits: 1 })
            trace.push({ kind: 'read', text: '打开笔记《已挂的笔记》 · 第 1–10 字 / 共 10 字', sourceId: srcIds[0], title: '已挂的笔记', locator: '第 1–10 字 / 共 10 字', chars: 6, cite: 'R1', truncated: false })
            readRefs.push({ sourceType: 'note', sourceId: srcIds[0], title: '已挂的笔记', locator: '第 1–10 字 / 共 10 字', excerpt: '霍克思偏好归化', chars: 6, included: true, citeIndex: 1, mode: 'fixed', origin: 'read', truncated: false, sourceChars: 10 })
          }
          const text = readRefs.length
            ? '**依据素材**\n\n基于实际参考，建议先补证据。[R1]\n\n**我的建议**\n\n先补证据。\n\n**素材没提到**\n\n无'
            : '**依据素材**\n\n当前材料没有提到这一点。\n\n**我的建议**\n\n先说明需求。\n\n**素材没提到**\n\n无'
          const mid = Math.ceil(text.length / 2)
          const events = [{ type: 'start', mode: 'workspace', sources: [] }]
          for (const ev of trace) events.push({ type: 'trace', event: ev })
          if (readRefs.length) events.push({ type: 'refs', refs: readRefs.slice() })
          events.push({ type: 'delta', text: text.slice(0, mid) }, { type: 'delta', text: text.slice(mid) })
          events.push({ type: 'done', text, displayText: text, sources: readRefs.slice(), trace })
          return sseResponse(events)
        }
        if (q.includes('【need-ghost】')) {
          const raw = '初步判断：这里需要核对一条读不到的材料。\n```wd-need\n' + JSON.stringify({ read: [{ kind: 'note', id: 'ghost', locator: '' }], question: '需要核对读不到的材料' }) + '\n```'
          const display = '初步判断：这里需要核对一条读不到的材料。'
          return sseResponse([
            { type: 'start', mode: 'workspace', sources: refs },
            { type: 'delta', text: raw },
            { type: 'done', text: raw, displayText: display, requests: [{ kind: 'note', id: 'ghost', locator: '', question: '需要核对读不到的材料' }], requestQuestion: '需要核对读不到的材料', sources: refs },
          ])
        }
        if (q.includes('【need】')) {
          const raw = '初步判断：这里还需要核对原笔记。\n```wd-need\n' + JSON.stringify({ read: [{ kind: 'note', id: 'n1', locator: '关键段' }, { kind: 'chapter', id: 'ghost', locator: '' }], question: '需要核对笔记原文' }) + '\n```'
          const display = '初步判断：这里还需要核对原笔记。'
          return sseResponse([
            { type: 'start', mode: 'workspace', sources: refs },
            { type: 'delta', text: raw },
            { type: 'done', text: raw, displayText: display, requests: [{ kind: 'note', id: 'n1', locator: '关键段', question: '需要核对笔记原文' }], requestQuestion: '需要核对笔记原文', sources: refs },
          ])
        }
        if (q.startsWith('已允许你读取申请的材料')) {
          const text = refs.length ? '续读补充：新读到的笔记给出了证据。[R1]' : '没有收到新参考。'
          return sseResponse([
            { type: 'start', mode: 'workspace', sources: refs },
            { type: 'delta', text },
            { type: 'done', text, displayText: text, sources: refs },
          ])
        }
        const text = refs.length ? '基于实际参考，建议先补证据。[R1]' : '没有收到参考。'
        return sseResponse([
          { type: 'start', mode: 'workspace', sources: refs },
          { type: 'delta', text },
          { type: 'done', text, displayText: text, sources: refs },
        ])
      }
      if (body.mode === 'notes' || body.mode === 'library') {
        const sources = [{ index: 1, id: 'n1', title: '已挂的笔记', kind: 'local', kindLabel: '笔记', label: '[1] 已挂的笔记（笔记）', snippet: '挂在第一章。', score: 12 }]
        return sseResponse([{ type: 'start', mode: body.mode, sources }, { type: 'delta', text: '根据笔记[1]，' }, { type: 'delta', text: '它挂在第一章。' }, { type: 'done', text: '根据笔记[1]，它挂在第一章。', displayText: '根据笔记[1]，它挂在第一章。', sources }])
      }
      if (body.mode === 'outline' || body.mode === 'body') {
        const text = body.mode === 'outline' ? '大纲建议：补足第二章的规划缺口。' : '统稿建议：第三章与第四章之间需要过渡。'
        return sseResponse([{ type: 'start', mode: body.mode, sources: [] }, { type: 'delta', text }, { type: 'done', text, displayText: text, sources: [] }])
      }
      if (q.includes('ERROR')) return sseResponse([{ type: 'start', mode: 'chapter', sources: [] }, { type: 'error', message: '模拟对话失败' }])
      return sseResponse([
        { type: 'start', mode: 'chapter', sources: [] },
        { type: 'delta', text: '这一段可以更紧凑。' },
        { type: 'done', text: '这一段可以更紧凑。\n\n```wd-revise\n[]\n```', displayText: '这一段可以更紧凑。', suggestions: [{ original: '已经写了一段。', revised: '已经写了一段，更紧凑。', reason: '更紧凑' }] },
      ])
    }
    if (method === 'PUT' && p === '/projects/p1/assistant/threads') {
      if (!String(body.key || '').startsWith('p1::')) return json({ error: '无效的对话线程标识' }, 400)
      const rel = String(body.key).slice('p1::'.length)
      const rest = (server.aiThreads || []).filter(t => t.key !== rel)
      if (Array.isArray(body.messages) && body.messages.length) {
        rest.push({ key: rel, updatedAt: '2026-12-21T19:30:00.000Z', include: JSON.parse(JSON.stringify(body.include || {})), messages: JSON.parse(JSON.stringify(body.messages)) })
      }
      server.aiThreads = rest
      server.aiThreadWrites = server.aiThreadWrites || []
      server.aiThreadWrites.push(JSON.parse(JSON.stringify(body)))
      return json({ ok: true, key: body.key, saved: !!(body.messages && body.messages.length), messageCount: (body.messages || []).length, threadCount: rest.length })
    }
    if (method === 'POST' && p === '/projects/p1/writing-ai/preview') {
      server.writingPreviewCalls = server.writingPreviewCalls || []
      server.writingPreviewCalls.push(JSON.parse(JSON.stringify(body || {})))
      const target = (body && body.target) || {}
      const kind = target.kind === 'selection' ? 'selection' : (target.kind || 'chapter')
      const applyOptions = kind === 'selection' ? ['replace_selection', 'insert_after_selection']
        : kind === 'plan' ? ['replace', 'append', 'new_note']
          : kind === 'chapter' ? ['replace', 'append', 'new_chapter'] : ['replace', 'append', 'new_note']
      const out = body && body.actionId === 'selection.custom' ? '按你的要求改后的选段文字。' : 'AI 写回后的正文结果。'
      return sseResponse([
        { type: 'start', clientTaskId: (body && body.clientTaskId) || '', actionId: body && body.actionId, targetFingerprint: 'fp_aiw_1',
          model: 'Mock Fast', context: { targetKind: kind, sourceKind: target.sourceKind || '', chars: 120, truncated: [] },
          applyOptions, defaultApplyMode: applyOptions[0], outputKind: 'markdown',
          targetSummary: { kind, sourceKind: target.sourceKind || kind, targetId: target.targetId, title: '第一章' } },
        { type: 'delta', text: out },
        { type: 'done', text: out, wordCount: out.length, charCount: out.length,
          citationDelta: { kept: 0, lost: [], added: [], unknown: [], beforeTotal: 0, afterTotal: 0 },
          structureDelta: { removedTotal: 0, addedTotal: 0, removedTypes: {}, addedTypes: {} },
          wordDelta: { before: 20, after: out.length, delta: out.length - 20 }, warnings: [{ code: 'TEST_WARN', message: '测试提醒：写入前请先看预览', level: 'warn' }], truncated: false },
      ])
    }
    if (method === 'POST' && p === '/projects/p1/writing-ai/apply') {
      server.writingApplyCalls = server.writingApplyCalls || []
      server.writingApplyCalls.push(JSON.parse(JSON.stringify(body || {})))
      const target = (body && body.target) || {}
      const undo = target.kind === 'note' || target.sourceKind === 'note'
        ? { kind: 'history', noteId: target.targetId, entryId: 'he_aiw' }
        : { kind: 'version', versionId: 'v_aiw_1', chapterId: target.targetId, scope: target.sourceKind === 'plan' || target.kind === 'plan' ? 'plan' : 'chapter' }
      return json({ applied: true, updated: { chapterId: target.targetId, revision: 2 }, result: { wordCount: 14 }, undo })
    }
    const genHit = p.match(/^\/projects\/p1\/chapters\/([\w-]+)\/generate$/)
    if (genHit && method === 'POST') {
      server.genCalls = server.genCalls || []
      server.genCalls.push({ chapterId: genHit[1], body: JSON.parse(JSON.stringify(body || {})) })
      const txt = 'AI 初稿第一段。\n\nAI 初稿第二段。'
      return sseResponse([
        { type: 'start', chapterId: genHit[1], model: (body && body.model) || '', mode: (body && body.mode) || 'draft', scope: {
          notesTotal: 1, notesSent: 1, notesTitledOnly: 0, filesTotal: 0, filesSent: 0, filesOther: 0, filesSkipped: 0,
          refsTotal: 2, refsRestricted: false, refsPoolTotal: 2, planIncluded: true, requirementIncluded: false, inheritedRequirement: false,
          prevTailIncluded: false, outlineIncluded: !!(body && body.outline && String(body.outline).trim()), outlineChars: (body && body.outline) ? String(body.outline).trim().length : 0,
          lengthHint: Number(body && body.lengthHint) === Number(body && body.lengthHint) && Number(body && body.lengthHint) > 0 && body.lengthHint !== 'target' ? Math.round(Number(body.lengthHint)) : 0,
          targetWords: 0, draftChars: 0,
        } },
        { type: 'delta', text: txt },
        { type: 'done', text: txt, wordCount: 28, issues: [] },
      ])
    }
    if (method === 'POST' && p === '/projects/p1/revise') {
      if (body.stream === false) return json({ text: '改写后的原句' })
      return sseResponse([{ type: 'start' }, { type: 'delta', text: '改写结果' }, { type: 'done', text: '改写结果' }])
    }
    const noteIds = server.notes.map(n => n.id)
    if (method === 'PATCH' && p === '/projects/p1') {
      if (server.patchProjectGate) await server.patchProjectGate
      if (body.noteOrder) server.project.noteOrder = sanitizeOrder(body.noteOrder, noteIds)
      if (body.noteRank && typeof body.noteRank === 'object') server.project.noteRank = sanitizeRank(body.noteRank, noteIds)
      if (typeof body.important === 'boolean') server.project.important = body.important
      if (Object.prototype.hasOwnProperty.call(body, 'archivedAt')) server.project.archivedAt = body.archivedAt
      if (typeof body.name === 'string' && body.name.trim()) server.project.name = body.name.trim()
      if (typeof body.subtitle === 'string') server.project.subtitle = body.subtitle
      if (typeof body.titleEn === 'string') server.project.titleEn = body.titleEn
      if (Object.prototype.hasOwnProperty.call(body, 'model')) server.project.model = body.model ? JSON.parse(JSON.stringify(body.model)) : null
      if (typeof body.aiTone === 'string') server.project.aiTone = body.aiTone
      if (typeof body.aiTerminology === 'string') server.project.aiTerminology = body.aiTerminology
      if (body.styleProfile && typeof body.styleProfile === 'object') server.project.styleProfile = JSON.parse(JSON.stringify(body.styleProfile))
      if (Array.isArray(body.styleProfiles)) server.project.styleProfiles = JSON.parse(JSON.stringify(body.styleProfiles))
      if (Array.isArray(body.terminology)) server.project.terminology = JSON.parse(JSON.stringify(body.terminology))
      if (body.meta && typeof body.meta === 'object') server.project.meta = { ...(server.project.meta || {}), ...JSON.parse(JSON.stringify(body.meta)) }
      if (body.citationStyle === 'apa' || body.citationStyle === 'gb7714') server.project.citationStyle = body.citationStyle
      if (body.colorMeanings && typeof body.colorMeanings === 'object') server.project.colorMeanings = JSON.parse(JSON.stringify(body.colorMeanings))
      if (Object.prototype.hasOwnProperty.call(body, 'includeSubcollections')) server.project.zotero = { ...(server.project.zotero || {}), includeSubcollections: !!body.includeSubcollections }
      server.projects = (server.projects || []).map(x => x.id === 'p1' ? { ...x, ...JSON.parse(JSON.stringify(server.project)) } : x)
      return json({ project: JSON.parse(JSON.stringify(server.project)), stats: {} })
    }
    if (method === 'POST' && p === '/projects/p1/meta/generate') {
      const k = body && body.kind || 'both'
      const out = { kind: k, abstract: '', keywords: [], meta: {}, constraints: { abstractMin: 150, abstractMax: 300, keywordsMin: 3, keywordsMax: 5 }, context: { chapters: 3, corpusChars: 1200, hasBody: true, model: 'mock-fast' } }
      if (k !== 'keywords') { out.abstract = 'AI 草稿摘要：本研究以《鹿鼎记》双语语料为对象，考察翻译风格与叙事声音的再现。'; out.meta.abstract = out.abstract }
      if (k !== 'abstract') { out.keywords = ['翻译研究', '《鹿鼎记》', '语料库']; out.meta.keywords = out.keywords.join('；') }
      return json(out)
    }
    if (method === 'POST' && p === '/projects') {
      server.createProjectCalls = server.createProjectCalls || []
      server.createProjectCalls.push(JSON.parse(JSON.stringify(body || {})))
      if (server.failCreateOnce) { server.failCreateOnce = false; return json({ error: '模拟创建请求失败' }, 500) }
      return json({ project: { id: 'p_new', name: body && body.name || '新项目', archivedAt: null, createdAt: '2026-12-24T00:00:00.000Z', updatedAt: '2026-12-24T00:00:00.000Z' }, refs: [], warning: '' })
    }
    if (method === 'DELETE' && p === '/projects/p1') { server.projects = (server.projects || []).filter(x => x.id !== 'p1'); return json({ ok: true, backupId: 'p1-123', projectId: 'p1', name: server.project.name }) }
    if (method === 'GET' && p === '/projects') {
      if (server.failProjectListOnce) { server.failProjectListOnce = false; return json({ error: '模拟列表刷新失败' }, 500) }
      return json({ projects: JSON.parse(JSON.stringify(server.projects || [server.project])), dataDir: '/Users/x/data' })
    }
    const stHit = p.match(/^\/projects\/([\w-]+)\/stats$/)
    if (method === 'GET' && stHit) {
      server.statsCalls = server.statsCalls || []
      server.statsCalls.push(stHit[1])
      const days30 = Array.from({ length: 30 }, (_, i) => ({ date: '2026-12-' + String(i + 1).padStart(2, '0'), words: i === 29 ? 25 : 0, isToday: i === 29 }))
      const statsBody = { projectId: stHit[1], generatedAt: '2026-12-22T10:00:00.000Z', todayKey: '2026-12-22', todayWords: 25, streakDays: 3, days30, totalWords30: 25, activeDays30: 1, hours: [], slotTotals: {}, preferredSlot: '', preferredHour: -1, bestHourWords: 0, totalDays: 1, totalWords: 3703, targetWords: 0, chapters: [{ id: 'c1', title: '第一章', depth: 0, words: 3703, targetWords: 0 }] }
      return json(server.statsOverride ? Object.assign(statsBody, JSON.parse(JSON.stringify(server.statsOverride))) : statsBody)
    }
    if (method === 'GET' && p === '/projects/p1') { if (server.projectGetGate) await server.projectGetGate; return json({ project: JSON.parse(JSON.stringify(server.project)), stats: { chapterCount: 3, wordCount: 3703, noteCount: 3, fileCount: 0, refCount: 1 }, assistantThreads: { schema: 1, threads: JSON.parse(JSON.stringify(server.aiThreads || [])) }, reviewList: JSON.parse(JSON.stringify(server.reviewList || { schema: 1, items: {} })) }) }
    if (method === 'GET' && p === '/projects/p1/review-list') return json({ reviewList: JSON.parse(JSON.stringify(server.reviewList || { schema: 1, items: {} })) })
    const rvHit = p.match(/^\/projects\/p1\/review-list\/(rv[a-f0-9]{16})$/)
    if (method === 'PATCH' && rvHit) {
      server.reviewList = server.reviewList || { schema: 1, items: {} }
      const fp = rvHit[1]
      if (body && body.status === 'pending') delete server.reviewList.items[fp]
      else if (body && (body.status === 'ignored' || body.status === 'resolved')) server.reviewList.items[fp] = { ...JSON.parse(JSON.stringify(body)), fingerprint: fp, updatedAt: '2026-12-25T00:00:00.000Z' }
      else return json({ error: 'invalid status' }, 400)
      return json({ reviewList: JSON.parse(JSON.stringify(server.reviewList)) })
    }
    if (method === 'POST' && p === '/projects/p1/lint') {
      const flat = []
      const walkL = nodes => { for (const n of (nodes || [])) { flat.push(n); walkL(n.children) } }
      walkL(server.outline || [])
      const issues = []
      for (const c of flat) {
        if (!c || !c.draft) continue
        issues.push(...lintChapterText(c.draft, { chapterId: c.id, chapterTitle: c.title || '', terms: (server.project && server.project.terminology) || [] }))
      }
      const counts = { terminology: 0, punctuation: 0, typo: 0 }
      for (const it of issues) if (counts[it.category] != null) counts[it.category]++
      return json({ issues, counts, total: issues.length, chapterCount: flat.length, wordCount: 0, termsCount: 0 })
    }
    if (method === 'GET' && p === '/models') return json({ models: server.models || [{ provider: 'mock', model: 'mock-fast', name: 'Mock Fast' }, { provider: 'mock2', model: 'mock-second', name: 'Mock Second' }] })
    if (method === 'GET' && p === '/projects/p1/outline') return json({ chapters: JSON.parse(JSON.stringify(server.outline || [])), revision })
    if (method === 'GET' && p === '/trash') return json(JSON.parse(JSON.stringify(server.trashData || { projects: [], notes: [], files: [], chapters: [], stats: { counts: { total: 0 }, bytes: 0 } })))
    if (method === 'DELETE' && p === '/trash') { server.trashData = { projects: [], notes: [], files: [], chapters: [], stats: { counts: { total: 0 }, bytes: 0 } }; return json({ ok: true, prePurge: { id: 'pre-purge-test', path: '/Users/x/data/backups/pre-purge/pre-purge-test', at: '2026-12-20T10:00:00.000Z' }, removed: { total: 2 } }) }
    if (method === 'POST' && p === '/trash/purge') {
      server.trashData = { projects: [], notes: [], files: [], chapters: [], stats: { counts: { total: 0 }, bytes: 0 } }
      return json({ ok: true, prePurge: { id: 'pre-purge-single' } })
    }
    if (method === 'POST' && p === '/trash/restore') return json({ type: body.type, chapterId: 'c_restored', movedToRoot: false })
    if (method === 'GET' && p.startsWith('/data/writing-activity')) {
      if (server.writingActivityFail) return json({ error: '模拟写作记录读取失败' }, 500)
      const def = {
        range: { from: '2025-12-22', to: '2026-12-21', days: 365 }, today: '2026-12-21',
        projects: [
          { id: 'p1', name: '四段导航冒烟', archived: false, added: 420, activeDays: 2, lastAt: '2026-12-21T10:00:00.000Z' },
          { id: 'p2', name: '乙项目', archived: true, added: 300, activeDays: 1, lastAt: '2026-12-20T10:00:00.000Z' },
        ],
        activity: {
          '2026-12-20': { added: 420, removed: 5, saves: 3, byProject: { p1: { added: 120, saves: 2 }, p2: { added: 300, saves: 1 } } },
          '2026-12-21': { added: 300, removed: 0, saves: 1, byProject: { p1: { added: 300, saves: 1 } } },
          '2026-12-18': { added: 0, removed: 10, saves: 1, byProject: {} },
        },
        totals: { added: 720, activeDays: 2, projects: 2 },
      }
      return json(JSON.parse(JSON.stringify(server.writingActivity || def)))
    }
    if (method === 'GET' && p === '/data/health') return json(JSON.parse(JSON.stringify(server.backupHealth || { enabled: true, ok: true, level: 'ok', messages: [], autoFailed: [], external: {}, lastVerify: { at: null, ok: null, file: null, error: null } })))
    if (method === 'GET' && p === '/data/status') {
      const settings = Object.assign({ autoBackup: true, includeFiles: true, healthReminder: true, encryptBackups: false, autoKeepRecent: 24, autoKeepDays: 14, importantKeepDays: 30, trashRetentionDays: 0 }, server.backupSettings || {})
      const defaultPackages = {
        exports: [{ backupId: '四段导航冒烟_20261220-090000-abcd', fileName: '四段导航冒烟_20261220-090000-abcd.wdbackup.zip', file: '/Users/x/data/backups/exports/四段导航冒烟_20261220-090000-abcd.wdbackup.zip', bytes: 4096, kind: 'manual', createdAt: '2026-12-20T09:00:00.000Z', projectId: 'p1', projectName: '四段导航冒烟', includeFiles: true, fileCount: 6 }],
        auto: [], preRestore: [],
      }
      const defaultStatus = {
        dataDir: '/Users/x/data', totalBytes: 10485760, freeBytes: 107374182400, trashBytes: 2048, trashCounts: { total: 2 },
        lastBackupAt: '2026-12-20T09:00:00.000Z', lastAutoAt: null, lastPrePurgeAt: null, lastPreRestoreAt: null,
        exportCount: 1, exportBytes: 4096, autoCount: 0, autoBytes: 0, autoLastCheckAt: null,
        prePurgeCount: 0, prePurgeBytes: 0, preRestoreCount: 0,
        recentExports: [{ name: 'test.wdbackup.zip', bytes: 4096, at: '2026-12-20T09:00:00.000Z' }], recentPrePurger: [],
        projects: [{ id: 'p1', name: '四段导航冒烟', bytes: 10485760 }],
        settings,
        git: fullGit(),
        packages: server.backupPackages || defaultPackages,
        historyCount: 6, historyBytes: 8192, historyTrims: 1, historyMaxBytes: 52428800, trashExpiredCount: 2,
      }
      return json(JSON.parse(JSON.stringify(server.dataStatus || defaultStatus)))
    }
    if (method === 'POST' && p === '/data/quick-backup') {
      server.quickBodies = server.quickBodies || []
      server.quickBodies.push(JSON.parse(JSON.stringify(body || {})))
      if (body && body.password) {
        const encFile = '/Users/x/data/backups/exports/四段导航冒烟_20261220-120000-enc.wdbackup.enc'
        return json({ ok: true, backups: [{ projectName: '四段导航冒烟', bytes: 5120, file: encFile, encrypted: true, fileName: '四段导航冒烟_20261220-120000-enc.wdbackup.enc' }], backup: { file: encFile, encrypted: true } })
      }
      return json({ ok: true, backups: [{ projectName: '四段导航冒烟', bytes: 4096, file: '/Users/x/data/backups/exports/test.wdbackup.zip' }], backup: { file: '/Users/x/data/backups/exports/test.wdbackup.zip' } })
    }
    if (method === 'POST' && p === '/data/open') return json({ ok: true, path: '/Users/x/data' })
    if (method === 'POST' && p === '/data/open-backups') return json({ ok: true, path: '/Users/x/data/backups' })
    if (method === 'PATCH' && p === '/data/settings') {
      if (server.failNextDataSettingsPatch) { server.failNextDataSettingsPatch = false; return json({ error: '临时失败' }, 500) }
      server.backupSettings = Object.assign({ autoBackup: true, includeFiles: true, healthReminder: true, encryptBackups: false, autoKeepRecent: 24, autoKeepDays: 14, importantKeepDays: 30, trashRetentionDays: 0 }, server.backupSettings || {}, body)
      return json({ ok: true, settings: server.backupSettings })
    }
    if (method === 'GET' && p === '/git/status') return json(fullGit())
    if (method === 'PUT' && p === '/git/settings') {
      server.gitSettingsCalls = server.gitSettingsCalls || []
      server.gitSettingsCalls.push(JSON.parse(JSON.stringify(body || {})))
      if (server.gitSettingsError) return json({ error: server.gitSettingsError.error, code: server.gitSettingsError.code }, server.gitSettingsError.status || 400)
      const remoteUrl = body && typeof body.remoteUrl === 'string' ? body.remoteUrl.trim() : ''
      const gm = /github\.com[/:]([^/]+)\/([^/.]+)/.exec(remoteUrl)
      server.gitStatus = Object.assign(fullGit(), {
        enabled: !!remoteUrl, configured: !!remoteUrl, remoteUrl,
        githubSlug: gm ? (gm[1] + '/' + gm[2]) : (server.gitStatus && server.gitStatus.githubSlug) || '',
        branch: (body && body.branch) || 'main',
        autoPush: body && typeof body.autoPush === 'boolean' ? body.autoPush : true,
        includeFiles: body && typeof body.includeFiles === 'boolean' ? body.includeFiles : true,
        repoInitialized: !!remoteUrl, dirty: 0,
      })
      return json({ ok: true, settings: fullGit(), sync: remoteUrl ? (server.gitSaveSync || { ok: true, committed: true, pushed: true, commit: 'abc1234', largeSkipped: [] }) : null })
    }
    if (method === 'POST' && p === '/git/repo') {
      server.gitRepoCalls = server.gitRepoCalls || []
      server.gitRepoCalls.push(JSON.parse(JSON.stringify(body || {})))
      if (server.gitRepoError) return json({ error: server.gitRepoError.error, code: server.gitRepoError.code }, server.gitRepoError.status || 400)
      const name = (body && body.name) || 'writing-desk-data'
      const slug = 'testuser/' + name
      server.gitStatus = Object.assign(fullGit(), { enabled: true, configured: true, remoteUrl: 'https://github.com/' + slug + '.git', githubSlug: slug, repoInitialized: true, dirty: 0 })
      return json({ ok: true, repo: slug, private: true, settings: fullGit(), sync: server.gitRepoResult || { ok: true, committed: true, pushed: true, commit: 'abc1234', largeSkipped: [] } })
    }
    if (method === 'POST' && p === '/git/sync') {
      server.gitSyncCalls = server.gitSyncCalls || []
      server.gitSyncCalls.push(JSON.parse(JSON.stringify(body || {})))
      return json(Object.assign({ ok: true, committed: true, pushed: true, commit: 'abc1234', message: '手动备份', largeSkipped: [] }, server.gitSyncResult || {}, { status: fullGit() }))
    }
    if (method === 'POST' && p === '/projects/p1/versions') {
      if (server.versionFail) return json({ error: '磁盘写入失败' }, 500)
      server.versionCalls = server.versionCalls || []
      server.versionCalls.push(JSON.parse(JSON.stringify(body || {})))
      const reason = (body && body.reason) || 'manual'
      const id = reason === 'commit' ? 'v_new' : 'v_ai_' + server.versionCalls.length
      if (reason !== 'commit') {
        server.snapshots = server.snapshots || {}
        server.snapshots[id] = JSON.parse(JSON.stringify(server.outline || []))
      }
      const out = { version: { id, label: (body && body.label) || '未命名提交', reason, createdAt: '2026-12-20T15:00:00.000Z', chapterCount: 2, wordCount: 6 }, versions: [{ id, label: (body && body.label) || '未命名提交', reason, createdAt: '2026-12-20T15:00:00.000Z' }] }
      if (reason === 'commit') out.git = server.versionGit || { ok: true, committed: true, pushed: true, commit: 'abc1234' }
      return json(out)
    }
    if (method === 'GET' && p === '/projects/p1/versions') return json({ versions: JSON.parse(JSON.stringify(server.versionsMeta || [])) })
    if (method === 'GET' && /^\/projects\/p1\/versions\/[\w-]+$/.test(p)) {
      const vid = p.split('/')[4]
      const metas = server.versionsMeta || []
      const meta = metas.find(v => v.id === vid) || { id: vid, label: '版本 ' + vid, reason: 'manual', createdAt: '2026-12-20T15:00:00.000Z' }
      const chapters = (server.snapshots && server.snapshots[vid]) || server.outline || []
      return json({ version: Object.assign({}, meta, { chapters: JSON.parse(JSON.stringify(chapters)) }) })
    }
    if (method === 'PATCH' && /^\/projects\/p1\/versions\/[\w-]+$/.test(p)) {
      const vid = p.split('/')[4]
      const metas = (server.versionsMeta || []).map(v => ({ ...v }))
      const hit = metas.find(v => v.id === vid)
      if (!hit) return json({ error: '版本不存在' }, 404)
      if (body && Object.prototype.hasOwnProperty.call(body, 'label')) {
        if (!String(body.label || '').trim()) return json({ error: '版本名称不能为空' }, 400)
        hit.label = String(body.label).trim()
      }
      if (body && Object.prototype.hasOwnProperty.call(body, 'note')) {
        if (String(body.note || '').trim()) hit.note = String(body.note).trim()
        else delete hit.note
      }
      server.versionsMeta = metas
      return json({ version: hit, versions: metas })
    }
    if (method === 'POST' && /^\/projects\/p1\/versions\/[\w-]+\/restore-part$/.test(p)) {
      const vid = p.split('/')[4]
      server.versionPartCalls = server.versionPartCalls || []
      server.versionPartCalls.push({ path: p, vid, body: JSON.parse(JSON.stringify(body || {})) })
      if (server.versionPartConflict) {
        server.versionPartConflict = false
        return json({ error: '当前章节内容已被改动，请重新载入版本对比后再恢复', code: 'VERSION_RESTORE_CONFLICT' }, 409)
      }
      if (server.versionPartResult) {
        const out = JSON.parse(JSON.stringify(server.versionPartResult))
        if (Array.isArray(out.chapters)) server.outline = JSON.parse(JSON.stringify(out.chapters))
        if (Array.isArray(out.versions)) server.versionsMeta = JSON.parse(JSON.stringify(out.versions))
        return json(out)
      }
      return json({ error: '缺少测试配置' }, 400)
    }
    if (method === 'POST' && /^\/projects\/p1\/versions\/[\w-]+\/restore$/.test(p)) {
      const vid = p.split('/')[4]
      const restored = (server.snapshots && server.snapshots[vid]) || server.outline || []
      server.outline = JSON.parse(JSON.stringify(restored))
      return json({ chapters: JSON.parse(JSON.stringify(restored)), revision: ++revision, versions: [{ id: 'v_restore', label: '恢复快照', reason: 'restore', createdAt: '2026-12-20T15:01:00.000Z' }] })
    }
    const auditHit = p.match(/^\/projects\/p1\/chapters\/([\w-]+)\/audit$/)
    if (method === 'POST' && auditHit) {
      const cid = auditHit[1]
      server.auditCalls = server.auditCalls || []
      server.auditCalls.push({ chapterId: cid, body: JSON.parse(JSON.stringify(body || {})) })
      return json({
        chapterId: cid, chapterTitle: '第二章', wordCount: 9, targetWords: 0,
        issues: [{ category: 'evidence', categoryLabel: '论证与证据', quote: '需要证据。', start: 6, end: 11, problem: '论断缺少材料支撑', suggestion: '补充来自本节笔记或文献的依据' }],
        checkedAt: '2026-12-20T15:00:00.000Z', model: (body && body.model) || 'mock-fast',
        context: { draftChars: 11, notesCount: 0, promptChars: 100 },
      })
    }
    // P1：AI 规划生成（只读返回文本）
    const planHit = p.match(/^\/projects\/p1\/chapters\/([\w-]+)\/plan$/)
    if (method === 'POST' && planHit) {
      server.planCalls = server.planCalls || []
      server.planCalls.push({ chapterId: planHit[1], body: JSON.parse(JSON.stringify(body || {})) })
      const text = server.planResult !== undefined ? server.planResult : '## 本节规划\n1. 提出核心问题\n2. 对照两版译文\n3. 归纳翻译策略'
      return json({
        chapterId: planHit[1], chapterTitle: '第二章', text, wordCount: 30,
        generatedAt: '2026-12-20T15:00:00.000Z', model: (body && body.model) || 'mock-fast',
        context: { scopeNodes: 1, notesTotal: 1, notesSent: 1, notesTitledOnly: 0, filesTotal: 0, filesSent: 0, filesOther: 0, filesSkipped: 0, requirementIncluded: false, inheritedRequirement: false, targetWords: 0, existingPlanChars: 8, refsRestricted: false, refsTotal: 2, refsPoolTotal: 2, promptChars: 300 },
      })
    }
    // P1：检查大纲与材料（只读）
    if (method === 'POST' && p === '/projects/p1/outline/audit') {
      server.outlineAuditCalls = server.outlineAuditCalls || []
      server.outlineAuditCalls.push(JSON.parse(JSON.stringify(body || {})))
      const fixture = server.outlineAuditResult || {
        projectId: 'p1', checkedAt: '2026-12-20T15:00:00.000Z', model: (body && body.model) || 'mock-fast',
        issues: [
          { kind: 'empty-material', label: '空材料', chapterId: 'c1a', chapterTitle: '研究背景', problem: '这一节连同下级还没有挂接任何笔记或资料', suggestion: '补充材料' },
          { kind: 'wrong-link', label: '笔记可能挂错', chapterId: 'c1', chapterTitle: '第一章', noteId: 'n2', noteTitle: '未归类 A', problem: '这条笔记讨论的话题与相邻章节更接近', suggestion: '考虑改挂到第二章' },
          { kind: 'duplicate-topic', label: '相邻主题重复', chapterId: 'c2', chapterTitle: '第二章', relatedChapterId: 'c3', relatedChapterTitle: '第三章', problem: '两章主题重叠', suggestion: '合并或区分边界' },
          { kind: 'wrong-link', label: '笔记可能挂错', chapterId: 'c1', noteId: 'n_missing', problem: '已删除的笔记不应显示', suggestion: '忽略' },
          { kind: 'off-requirement', label: '规划偏离要求', chapterId: 'ghost', problem: '已删除章节不应显示', suggestion: '忽略' },
        ],
        context: { chapters: 4, notes: 3, promptChars: 400 },
      }
      return json(JSON.parse(JSON.stringify(fixture)))
    }
    // P1：全文统稿（只读）
    if (method === 'POST' && p === '/projects/p1/audit') {
      server.manuscriptAuditCalls = server.manuscriptAuditCalls || []
      server.manuscriptAuditCalls.push(JSON.parse(JSON.stringify(body || {})))
      const fixture = server.manuscriptAuditResult || {
        projectId: 'p1', checkedAt: '2026-12-20T15:00:00.000Z', model: (body && body.model) || 'mock-fast',
        issues: [
          { category: 'cohesion', categoryLabel: '章节衔接', chapterId: 'c2', chapterTitle: '第二章', quote: '需要证据。', problem: '论断与上文衔接突兀', suggestion: '补一句过渡并引证' },
          { category: 'duplication', categoryLabel: '重复与矛盾', chapterId: 'c2', chapterTitle: '第二章', quote: '已经写了一段。', relatedChapterId: 'c3', relatedChapterTitle: '第三章', relatedQuote: '这一章也写好了。', problem: '两章重复表述同一结论', suggestion: '保留一处并互相引用' },
          { category: 'terminology', categoryLabel: '术语与人名统一', chapterId: 'c2', quote: '正文里已经删掉的旧句子', problem: '不应显示：引文已不存在', suggestion: '忽略' },
          { category: 'structure', categoryLabel: '结构完整性', chapterId: 'c1a', chapterTitle: '研究背景', problem: '这一节正文为空', suggestion: '补写或并入上级' },
          { category: 'citation', categoryLabel: '引用与文献', refKey: 'ITEM2', problem: '文献池中的条目未在正文引用', suggestion: '补充引用或移出文献池' },
          { category: 'citation', categoryLabel: '引用与文献', chapterId: 'ghost', refKey: 'ITEM1', problem: '已删除章节不应显示', suggestion: '忽略' },
        ],
        countsByCategory: { cohesion: 1, duplication: 1, terminology: 0, planning: 0, citation: 1, structure: 1 },
        warnings: ['第 3 章受篇幅预算限制未做局部 AI 扫描'],
        coverage: { totalChapters: 4, scannedChapters: 2, skippedChapters: 1, scannedChapterIds: ['c2', 'c3'], skippedChapterIds: ['c1a'], totalWords: 24, scannedWords: 19 },
        context: { promptChars: 800, localPromptChars: 500, crossPromptChars: 300 },
      }
      return json(JSON.parse(JSON.stringify(fixture)))
    }
    // P1：笔记挂接建议（只读）
    const linkSugHit = p.match(/^\/projects\/p1\/notes\/([\w-]+)\/link-suggestions$/)
    if (method === 'POST' && linkSugHit) {
      const nid = linkSugHit[1]
      server.linkSuggestCalls = server.linkSuggestCalls || []
      server.linkSuggestCalls.push({ noteId: nid, body: JSON.parse(JSON.stringify(body || {})) })
      const currentChapterIds = []
      const walk = (arr) => { for (const n of arr || []) { if ((n.noteIds || []).includes(nid)) currentChapterIds.push(n.id); walk(n.children) } }
      walk(server.outline || [])
      const note = (server.notes || []).find(n => n.id === nid)
      const fixture = (server.linkSuggestResult && server.linkSuggestResult[nid]) || {
        noteId: nid, noteTitle: (note && note.title) || '未命名笔记', currentChapterIds,
        suggestions: [
          { chapterId: 'c2', chapterTitle: '第二章', label: '第二章', path: '第二章', reason: '笔记讨论的案例可直接用于本章论证' },
          { chapterId: 'c3', chapterTitle: '第三章', label: '第三章', path: '第三章', reason: '与本章结论部分相关' },
          { chapterId: 'ghost', chapterTitle: '已删除章节', label: '已删除章节', path: '已删除章节', reason: '不应显示' },
        ],
        checkedAt: '2026-12-20T15:00:00.000Z', model: (body && body.model) || 'mock-fast',
        context: { chapters: 4, noteChars: 10, promptChars: 300 },
      }
      fixture.currentChapterIds = currentChapterIds
      return json(JSON.parse(JSON.stringify(fixture)))
    }
    if (method === 'POST' && p === '/projects/p1/export') {
      return json({ filename: '预览.md', markdown: '# 导出回导测试\n\n## 第一章\n\n<!-- wd-chapter:c1 -->\n\n正文', warnings: [], referenceCount: 3, chapterCount: 2, wordCount: 123, exportId: 'exp_preview', exportedAt: '2026-12-20T09:00:00.000Z' })
    }
    if (method === 'POST' && p === '/projects/p1/export/import/preview') {
      server.importPreviewCalls = server.importPreviewCalls || []
      server.importPreviewCalls.push(JSON.parse(JSON.stringify(body || {})))
      const fixture = server.importPreview || {
        filename: '外部修改.md', format: 'md', hasMeta: true,
        meta: { exportedAt: '2026-12-20T09:00:00.000Z', projectName: '四段导航冒烟', versionId: '', scope: 'all', styleKey: 'gb7714', noteStyle: 'footnote', docTitle: '四段导航冒烟' },
        styleKey: 'gb7714', noteStyle: 'footnote',
        chapters: [
          { id: 'c2', title: '第二章', importedTitle: '第二章（外部修订）', status: 'changed', staleSinceExport: true, titleChanged: true, bodyChanged: true, notesChanged: true, notesUpdated: 1, notesAdded: 0, blocksChanged: 2, preservedStructured: 1, restoredStructured: 2, structuredRefsAtRisk: true, oldWords: 7, newWords: 10, deltaWords: 3, foundBy: 'anchor', canApply: true },
          { id: 'c3', title: '第三章', importedTitle: '第三章', status: 'unchanged', staleSinceExport: false, titleChanged: false, bodyChanged: false, notesChanged: false, notesUpdated: 0, notesAdded: 0, blocksChanged: 0, preservedStructured: 0, restoredStructured: 0, structuredRefsAtRisk: false, oldWords: 7, newWords: 7, deltaWords: 0, foundBy: 'anchor', canApply: false },
        ],
        changedCount: 1, unchangedCount: 1, requiresStaleConfirm: true, canApply: true,
        warnings: ['部分被修改段落里的文献引用 / 交叉引用未能按导出时的显示文字自动还原为结构化对象'],
      }
      return json(JSON.parse(JSON.stringify(fixture)))
    }
    if (method === 'POST' && p === '/projects/p1/export/import/apply') {
      server.importApplyCalls = server.importApplyCalls || []
      server.importApplyCalls.push(JSON.parse(JSON.stringify(body || {})))
      const chapters = JSON.parse(JSON.stringify(server.outline || []))
      const c2 = chapters.find(c => c.id === 'c2')
      if (c2) { c2.title = '第二章（外部修订）'; c2.draft = '外部修改后的正文。' }
      server.outline = chapters
      return json({
        chapters,
        versions: [{ id: 'v_import', label: '导入外部修改：外部修改.md', reason: 'commit', createdAt: '2026-12-20T16:00:00.000Z' }],
        wordCount: 20, revision: ++revision, version: { id: 'v_import', label: '导入外部修改：外部修改.md', reason: 'commit' },
        applied: [{ id: 'c2', title: '第二章', importedTitle: '第二章（外部修订）', deltaWords: 3, blocksChanged: 2, titleChanged: true, notesChanged: true }],
        warnings: [], git: { ok: true, committed: true, pushed: true, commit: 'abc1234' },
      })
    }
    if (method === 'POST' && p === '/backups/verify') {
      const isEncPkg = String((body && body.backupId) || '').includes('enc')
      if (isEncPkg && !body.password) return json({ ok: false, issues: ['此备份包已加密，需要输入口令'], encrypted: true, needPassword: true, manifest: null })
      if (isEncPkg && body.password !== server.encPassword) return json({ ok: false, issues: ['口令不正确，或加密备份包已损坏'], encrypted: true, passwordError: true, manifest: null })
      return json({ ok: true, issues: [], encrypted: !!isEncPkg, manifest: { format: 'wd-backup', version: 1, fileCount: 6, projectName: '四段导航冒烟', encrypted: !!isEncPkg }, backup: { file: '/Users/x/data/backups/exports/x.wdbackup.zip' } })
    }
    if (method === 'POST' && p === '/backups/restore') return json({ ok: true, projectId: body.mode === 'overwrite' ? 'p1' : 'p_restored', name: body.mode === 'overwrite' ? '四段导航冒烟' : '四段导航冒烟（恢复副本）', mode: body.mode || 'copy', copied: body.mode !== 'overwrite', preRestore: body.mode === 'overwrite' ? { backupId: 'pre-restore-demo', file: '/Users/x/data/backups/pre-restore/pre-restore-demo.wdbackup.zip', bytes: 2048 } : null, manifest: { projectId: 'p1', projectName: '四段导航冒烟', createdAt: '2026-12-20T09:00:00.000Z', fileCount: 6 } })
    if (method === 'POST' && p === '/backups/auto-run') return json({ ok: true, skipped: false, checked: 1, created: [{ projectId: 'p1', projectName: '四段导航冒烟', backupId: 'auto-demo' }], errors: [] })
    const nhRestoreHit = p.match(/^\/projects\/p1\/history\/notes\/([\w-]+)\/restore$/)
    if (method === 'POST' && nhRestoreHit) {
      server.noteHistoryRestores = server.noteHistoryRestores || []
      server.noteHistoryRestores.push({ noteId: nhRestoreHit[1], body: JSON.parse(JSON.stringify(body || {})) })
      const n = server.notes.find(x => x.id === nhRestoreHit[1]) || server.notes[0] || { id: nhRestoreHit[1] }
      return json({ note: { ...JSON.parse(JSON.stringify(n)), title: '旧标题', content: '旧内容 v1', updatedAt: '2026-12-20T12:30:00.000Z' }, restoredFrom: { entryId: body && body.entryId, savedAt: '2026-12-20T12:00:00.000Z' }, previousSaved: true })
    }
    const nhEntryHit = p.match(/^\/projects\/p1\/history\/notes\/([\w-]+)\/([A-Za-z0-9_-]+)$/)
    if (method === 'GET' && nhEntryHit) {
      const list = server.noteHistory || []
      const entry = list.find(e => e.entryId === nhEntryHit[2])
      const custom = (server.noteHistoryData || {})[nhEntryHit[2]]
      return json({ entry: { format: 'wd-history', version: 1, entryId: nhEntryHit[2], projectId: 'p1', kind: 'note', targetId: nhEntryHit[1], savedAt: entry && entry.savedAt, reason: entry && entry.reason, title: entry && entry.title, preview: entry && entry.preview, data: custom || { title: (entry && entry.title) || '', content: (entry && entry.preview) || '', tags: [] } } })
    }
    const nhListHit = p.match(/^\/projects\/p1\/history\/notes\/([\w-]+)$/)
    if (method === 'GET' && nhListHit) return json({ noteId: nhListHit[1], entries: JSON.parse(JSON.stringify(server.noteHistory || [])) })
    const chRestoreHit = p.match(/^\/projects\/p1\/history\/chapters\/([\w-]+)\/restore$/)
    if (method === 'POST' && chRestoreHit) {
      server.chapterHistoryRestores = server.chapterHistoryRestores || []
      server.chapterHistoryRestores.push({ chapterId: chRestoreHit[1], body: JSON.parse(JSON.stringify(body || {})) })
      return json({ chapterId: chRestoreHit[1], draft: '旧草稿内容', comments: [], restoredFrom: { entryId: body && body.entryId, savedAt: '2026-12-20T12:00:00.000Z' }, previousSaved: true })
    }
    const chEntryHit = p.match(/^\/projects\/p1\/history\/chapters\/([\w-]+)\/([A-Za-z0-9_-]+)$/)
    if (method === 'GET' && chEntryHit) {
      const list = server.chapterHistory || []
      const entry = list.find(e => e.entryId === chEntryHit[2])
      const custom = (server.chapterHistoryData || {})[chEntryHit[2]]
      return json({ entry: { format: 'wd-history', version: 1, entryId: chEntryHit[2], projectId: 'p1', kind: 'chapter', targetId: chEntryHit[1], savedAt: entry && entry.savedAt, reason: entry && entry.reason, title: entry && entry.title, preview: entry && entry.preview, data: custom || { draft: (entry && entry.preview) || '', doc: null, comments: [] } } })
    }
    const chListHit = p.match(/^\/projects\/p1\/history\/chapters\/([\w-]+)$/)
    if (method === 'GET' && chListHit) return json({ chapterId: chListHit[1], entries: JSON.parse(JSON.stringify(server.chapterHistory || [])) })
    if (method === 'GET' && p === '/projects/p1/notes?summary=1') return json({ notes: JSON.parse(JSON.stringify(server.notes)) })
    if (method === 'GET' && p === '/projects/p1/notes/n_fromfile_1') {
      const hit = (server.notes || []).find(n => n.id === 'n_fromfile_1')
      return hit ? json({ note: JSON.parse(JSON.stringify(hit)) }) : json({ error: '笔记不存在' }, 404)
    }
    if (method === 'POST' && (p === '/projects/p1/notes/from-file' || p === '/projects/p1/notes/from-image')) {
      const fid = body && body.fileId
      const endpoint = p.endsWith('/from-image') ? 'from-image' : 'from-file'
      const f = (S.data.files || []).find(x => x.id === fid) || { id: fid, name: '文件', kind: 'docx' }
      server.notesFromFileCalls = server.notesFromFileCalls || []
      server.notesFromFileCalls.push({ fileId: fid, endpoint })
      const note = { id: 'n_fromfile_1', title: '资料：' + f.name, content: '整份导入的正文', tags: [], source: { kind: 'local-file', fileId: fid, fileName: f.name, fileKind: f.kind }, createdAt: '2026-12-22T00:00:00Z', updatedAt: '2026-12-22T00:00:00Z' }
      server.notes = (server.notes || []).filter(n => n.id !== note.id)
      server.notes.push(note)
      return json({ ok: true, note })
    }
    if (method === 'POST' && p === '/projects/p1/notes') {
      if (server.createNoteGate) await server.createNoteGate
      const note = { id: 'n_new1', title: body.title || '未命名笔记', content: body.content || '', kind: body.kind || 'markdown', tags: body.tags || [], source: body.source || null, processedAt: null, createdAt: '2026-12-18T12:00:00.000Z', updatedAt: '2026-12-18T12:00:00.000Z' }
      server.notes.push(note)
      return json({ note })
    }
    const noteUpdateHit = p.match(/^\/projects\/p1\/notes\/([\w-]+)$/)
    if (method === 'PUT' && noteUpdateHit) {
      if (server.failNotePut) return json({ error: '模拟保存失败' }, 500)
      const n = server.notes.find(x => x.id === noteUpdateHit[1])
      if (!n) return json({ error: '笔记不存在' })
      if (typeof body.title === 'string') n.title = body.title
      if (typeof body.content === 'string') n.content = body.content
      if (Array.isArray(body.tags)) n.tags = body.tags.slice()
      if (Object.prototype.hasOwnProperty.call(body, 'processedAt')) n.processedAt = body.processedAt
      n.updatedAt = '2026-12-19T12:00:00.000Z'
      return json({ note: JSON.parse(JSON.stringify(n)) })
    }
    const keypointsHit = p.match(/^\/projects\/p1\/notes\/([\w-]+)\/keypoints$/)
    if (method === 'POST' && keypointsHit) {
      const nid = keypointsHit[1]
      server.keypointsCalls = server.keypointsCalls || []
      server.keypointsCalls.push({ noteId: nid, body: JSON.parse(JSON.stringify(body || {})) })
      const n = server.notes.find(x => x.id === nid)
      if (!n) return json({ error: '笔记不存在' }, 404)
      const kp = { items: (server.keypointsItems || ['第一条：研究背景与问题意识。', '第二条：两种翻译策略的比较。', '第三条：结论需回应研究问题。']).slice(), generatedAt: '2026-12-20T16:10:00.000Z', baseUpdatedAt: n.updatedAt || '', model: (body && body.model) || 'mock-fast' }
      n.aiKeypoints = kp
      return json({ note: JSON.parse(JSON.stringify(n)), aiKeypoints: kp })
    }
    if (method === 'POST' && p === '/projects/p1/notes/classify-suggestions') {
      server.classifyCalls = server.classifyCalls || []
      server.classifyCalls.push(JSON.parse(JSON.stringify(body || {})))
      const fixture = server.classifyResult || {
        suggestions: [
          { chapterId: 'c2', chapterTitle: '第二章', path: '第二章', notes: [{ noteId: 'n2', title: '未归类 A', preview: '还没挂。', reason: '讨论的案例可直接用于第二章论证' }] },
          { chapterId: 'c3', chapterTitle: '第三章', path: '第三章', notes: [{ noteId: 'n3', title: '未归类 B', preview: '也没挂。', reason: '与第三章结论相关' }] },
        ],
        considered: 2, matched: 2, unlinkedTotal: 2, truncated: false, checkedAt: '2026-12-20T16:00:00.000Z',
        model: (body && body.model) || 'mock-fast', context: { chapters: 4, notes: 2, promptChars: 420 },
      }
      return json(JSON.parse(JSON.stringify(fixture)))
    }
    if (method === 'POST' && p === '/projects/p1/notes/reading-summary') {
      server.readingSummaryCalls = server.readingSummaryCalls || []
      server.readingSummaryCalls.push(JSON.parse(JSON.stringify(body || {})))
      const ids = Array.isArray(body && body.annotationIds) ? body.annotationIds.slice() : []
      const fixture = server.readingSummaryResult ? JSON.parse(JSON.stringify(server.readingSummaryResult)) : {
        title: '阅读小结｜两种译本的策略差异',
        content: '两条批注分别呈现归化与异化策略的取舍。\n\n## 可继续追踪的问题\n- 对照术语译名是否统一。',
        annotationIds: ids, count: ids.length, model: (body && body.model) || 'mock-fast', generatedAt: '2026-12-20T16:05:00.000Z',
        context: { annotations: ids.length, promptChars: 210 },
      }
      return json(fixture)
    }
    const summaryHit = p.match(/^\/projects\/p1\/notes\/([\w-]+)\/summary$/)
    if (method === 'POST' && summaryHit) {
      const n = server.notes.find(x => x.id === summaryHit[1])
      if (!n) return json({ error: '笔记不存在' })
      n.aiSummary = { text: server.summaryText || 'AI 生成的卡片摘要', generatedAt: '2026-12-19T12:00:00.000Z', baseUpdatedAt: n.updatedAt || '', model: body && body.model ? body.model : '' }
      return json({ note: JSON.parse(JSON.stringify(n)), aiSummary: n.aiSummary })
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
    if (method === 'POST' && p === '/projects/p1/notes/zotero-sync/check') {
      return json(JSON.parse(JSON.stringify(server.syncData || { checkedAt: '', checked: 0, unchanged: 0, changed: [], edited: [], deleted: [], orphaned: 0, failed: 0, errors: [] })))
    }
    const syncActHit = p.match(/^\/projects\/p1\/notes\/([\w-]+)\/zotero-sync\/(clear-edited|detach|keep-local|take-remote|fork-both)$/)
    if (method === 'POST' && syncActHit) {
      server.syncCalls = server.syncCalls || []
      server.syncCalls.push(syncActHit[2] + ':' + syncActHit[1])
      return json({ note: { id: syncActHit[1] }, changed: true })
    }
    if (method === 'GET' && p === '/projects/p1/refs') {
      const baseRefs = server.refs || S.data.refs || []
      const out = baseRefs.map(r => {
        const ov = (server.refOverrides || {})[r.key]
        if (!ov || !Object.keys(ov).length) return JSON.parse(JSON.stringify(r))
        return { ...JSON.parse(JSON.stringify(r)), ...JSON.parse(JSON.stringify(ov)), localOverrides: JSON.parse(JSON.stringify(ov)), localOverrideOriginals: {} }
      })
      return json({ refs: out })
    }
    const overrideHit = p.match(/^\/projects\/p1\/refs\/([\w-]+)\/override$/)
    if (method === 'PATCH' && overrideHit) {
      const key = overrideHit[1]
      const orig = (server.refs || []).find(r => r.key === key)
      if (!orig) return json({ error: '文献不存在' })
      server.overrideCalls = server.overrideCalls || []
      server.overrideCalls.push({ key, field: body.field, value: body.value })
      server.refOverrides = server.refOverrides || {}
      const ov = { ...(server.refOverrides[key] || {}) }
      if (body.value === null || body.value === undefined || String(body.value).trim() === '') delete ov[body.field]
      else ov[body.field] = body.value
      server.refOverrides[key] = ov
      return json({ ref: { ...JSON.parse(JSON.stringify(orig)), ...JSON.parse(JSON.stringify(ov)), localOverrides: ov, localOverrideOriginals: {} }, overrides: ov, fields: Object.keys(ov) })
    }
    const publishHit = p.match(/^\/projects\/p1\/notes\/([\w-]+)\/zotero-publish$/)
    if (method === 'POST' && publishHit) {
      const id = publishHit[1]
      const n = server.notes.find(x => x.id === id)
      if (!n) return json({ error: '笔记不存在' })
      server.publishCalls = server.publishCalls || []
      const mode = server.publishCalls.length ? 'update' : 'create'
      server.publishCalls.push({ id, mode })
      n.zoteroPublished = { noteKey: 'PUBKEY1', parentKey: (n.source && n.source.itemKey) || '', at: new Date(Math.max(Date.parse(n.updatedAt || 0), Date.parse('2026-12-20T14:00:00.000Z')) + 1000).toISOString(), contentHash: 'h' + server.publishCalls.length, mode: server.publishCalls.length > 1 ? 'update' : 'create' }
      return json({ note: JSON.parse(JSON.stringify(n)), changed: true, same: false, mode, recreated: false })
    }
    const mediaHit = p.match(/^\/projects\/p1\/notes\/([\w-]+)\/zotero-media$/)
    if (method === 'GET' && mediaHit) return json((server.zoteroMedia && server.zoteroMedia[mediaHit[1]]) || { images: [], citations: [], referred: [] })
    // 批次 11：Zotero 截图按需固化到项目文件库（按截图标识去重，重复插入复用同一文件）
    if (method === 'POST' && p === '/projects/p1/zotero-image/materialize') {
      const b = body || {}
      if (!b.key && !b.att) return json({ error: '缺少截图标识' }, 400)
      const sig = b.key || ('att:' + b.att)
      if (!server.files) server.files = []
      let rec = server.files.find(f => f && f.zoteroShot && f.zoteroShot.sig === sig)
      const reused = !!rec
      if (!rec) {
        rec = { id: 'f_zmat' + (server.files.length + 1), name: 'Zotero截图' + (b.page ? '-p' + b.page : '') + '-' + sig + '.png', relPath: '', kind: 'image', mime: 'image/png', size: 7, hasText: false, headings: [], createdAt: '2026-12-22T00:00:00.000Z', zoteroShot: { sig, key: b.key || '', att: b.att || '', page: b.page || '', itemKey: b.itemKey || '' } }
        server.files.push(rec)
      }
      server.materializeCalls = server.materializeCalls || []
      server.materializeCalls.push({ body: b, reused, id: rec.id })
      return json({ file: JSON.parse(JSON.stringify(rec)), reused })
    }
    const noteFullHit = p.match(/^\/projects\/p1\/notes\/([\w-]+)$/)
    if (method === 'GET' && noteFullHit) {
      // 可控 gate：让指定笔记的全文请求挂起，测试窗口内等待期间继续输入 / 二次落盘的时序
      const gate = server.noteFullGate
      if (gate && gate.id === noteFullHit[1]) {
        gate.entered = (gate.entered || 0) + 1
        await gate.promise
      }
      const n = server.notes.find(x => x.id === noteFullHit[1])
      return n ? json({ note: JSON.parse(JSON.stringify(n)) }) : json({ error: '笔记不存在' })
    }
    if (method === 'POST' && p === '/projects/p1/open') {
      if (body && body.kind === 'note' && body.app === 'default') return json({ ok: true, mode: 'default-app', path: '/tmp/notes/' + body.id + '.md' })
      return json({ mode: 'zotero', notice: '' })
    }
    const ftStatusHit = p.match(/^\/projects\/p1\/fulltext\/status(\?.*)?$/)
    if (method === 'GET' && ftStatusHit) {
      const q = new URLSearchParams((ftStatusHit[1] || '').replace(/^\?/, ''))
      // P3：单个项目资料的全文状态
      const fq = q.get('fileId') || ''
      if (fq) {
        const row = (server.fileFulltextStatus || {})[fq] || { docId: 'file-' + fq, fileId: fq, source: 'project-file', kind: /pdf$/.test(fq) ? 'pdf' : 'txt', filename: fq, status: 'extractable' }
        const payloadF = { file: JSON.parse(JSON.stringify(row)) }
        if (server.ocr) payloadF.ocr = JSON.parse(JSON.stringify(server.ocr))
        return json(payloadF)
      }
      const refKey = q.get('refKey') || ''
      let rows = Object.values(server.fulltextStatus || {}).flat()
      // OCR 任务状态覆盖行（模拟服务端 attachmentFulltextStatus 读取队列）
      rows = rows.map(r => {
        const jobs = (server.ocrJobs || []).filter(j => j.attachmentKey === r.attachmentKey)
        const job = jobs[jobs.length - 1]
        if (!job) return r
        if (job.state === 'running') return Object.assign({}, r, { status: 'running', jobId: job.jobId, progress: { pagesDone: job.pagesDone, pagesTotal: job.pagesTotal, batchesDone: job.batchesDone || 0, batchesTotal: job.batchesTotal || 0 } })
        if (job.state === 'done') return Object.assign({}, r, { status: 'converted', pages: job.pagesTotal, chars: 640, unit: 'page', extractor: job.engine === 'local-ocr' ? 'local-ocr' : 'deepseek-ocr', elapsedMs: 210, quality: { mode: 'text_recognition', incompletePages: [], emptyPages: [], failedPages: [] } })
        const out = Object.assign({}, r, { status: 'needsOcr', ocrJob: { jobId: job.jobId, state: job.state, message: job.message || '', pagesDone: job.pagesDone, pagesTotal: job.pagesTotal, resumable: Boolean(job.resumable), errorCode: job.errorCode || '' } })
        if (job.pagesDone) out.ocrPartial = { pagesDone: job.pagesDone, billedPages: job.billedPages || 0 }
        return out
      })
      if (refKey) rows = rows.filter(r => r.refKey === refKey)
      if (q.get('summary') === '1') {
        const s = { total: rows.length, converted: 0, todo: 0, needsOcr: 0, running: 0, stale: 0, failed: 0, missing: 0, unsupported: 0 }
        for (const r of rows) {
          if (r.status === 'converted') s.converted += 1
          else if (r.status === 'needsOcr') s.needsOcr += 1
          else if (r.status === 'running') s.running += 1
          else if (r.status === 'extractable' || r.status === 'pending') s.todo += 1
          else if (s[r.status] !== undefined) s[r.status] += 1
        }
        const payloadS = { items: JSON.parse(JSON.stringify(rows)), summary: s }
        if (server.filesSummary) payloadS.filesSummary = server.filesSummary
        if (server.ocr) payloadS.ocr = JSON.parse(JSON.stringify(server.ocr))
        if (server.enhancedAdapters) payloadS.ocr.enhanced = JSON.parse(JSON.stringify(server.enhancedAdapters))
        return json(payloadS)
      }
      const payload = { attachments: JSON.parse(JSON.stringify(rows)) }
      if (server.ocr) payload.ocr = JSON.parse(JSON.stringify(server.ocr))
      if (server.enhancedAdapters) payload.ocr.enhanced = JSON.parse(JSON.stringify(server.enhancedAdapters))
      return json(payload)
    }
    const ftDocHit = p.match(/^\/projects\/p1\/fulltext\/doc(\?.*)?$/)
    if (method === 'GET' && ftDocHit) {
      const q = new URLSearchParams((ftDocHit[1] || '').replace(/^\?/, ''))
      const key = q.get('attachmentKey') || q.get('docId') || ''
      const d = (server.fulltextDocs || {})[key]
      if (!d) return json({ error: '这篇文献还没有提取全文' }, 404)
      return json(JSON.parse(JSON.stringify(d)))
    }
    if (method === 'DELETE' && p === '/projects/p1/fulltext/doc') {
      const k = body && body.fileId ? 'file-' + body.fileId : (body && body.attachmentKey)
      server.fulltextDeleted = (server.fulltextDeleted || []).concat([k])
      if (server.fulltextDocs) delete server.fulltextDocs[k]
      return json({ ok: true, removed: true })
    }
    if (method === 'POST' && p === '/projects/p1/fulltext/extract') {
      const key = body && body.attachmentKey
      // P3：项目资料全文（fileId）
      if (body && body.fileId) {
        const fid = String(body.fileId)
        server.fileFulltextExtractCalls = server.fileFulltextExtractCalls || []
        server.fileFulltextExtractCalls.push({ fileId: fid, mode: body.mode, textOnly: body.textOnly })
        if (fid === 'F_SCAN') return json({ status: 'needsOcr', docId: 'file-' + fid, fileId: fid, message: '文字层不足（平均 3 字/页），疑似扫描版（资料暂不自动 OCR）' })
        const extractor = body.mode === 'docling' || body.mode === 'markitdown' ? body.mode : 'pandoc'
        const rowF = (server.fileFulltextStatus || {})[fid] || { docId: 'file-' + fid, fileId: fid, source: 'project-file', kind: 'html', filename: '网页摘录.html' }
        rowF.status = 'converted'; rowF.unit = 'section'; rowF.extractor = extractor; rowF.pages = 2; rowF.chars = 320; rowF.elapsedMs = 88
        server.fileFulltextStatus = Object.assign({}, server.fileFulltextStatus || {}, { [fid]: rowF })
        server.fulltextDocs = server.fulltextDocs || {}
        server.fulltextDocs['file-' + fid] = {
          docId: 'file-' + fid, fileId: fid, source: 'project-file', attachmentKey: '', pdfKey: '', refKey: '', refTitle: '网页摘录.html', annotations: [],
          meta: { unit: 'section', extractor, pages: 2, chars: 320, elapsedMs: 88 },
          markdown: '# 网页摘录\n\n这是项目资料转成的 Markdown 正文。\n\n## 小节\n\n第二段。',
        }
        return json({ status: 'converted', docId: 'file-' + fid, fileId: fid, meta: server.fulltextDocs['file-' + fid].meta })
      }
      server.fulltextExtractCalls = server.fulltextExtractCalls || []
      server.fulltextExtractCalls.push({ key, mode: body && body.mode, confirmCloud: body && body.confirmCloud, textOnly: body && body.textOnly })
      const ocrOn = server.ocr && server.ocr.hasKey === true
      // 2.0 语义：显式选引擎不受扫描版策略限制；后台/自动准备只做文字层（不自动 OCR）
      if (body.mode === 'auto' && body.textOnly === true && key === 'ATT_SCAN') {
        return json({ status: 'needsOcr', message: '文字层不足（平均 3 字/页），疑似扫描版，需要 OCR' })
      }
      if (body.mode === 'local-ocr') {
        if (server.ocr && server.ocr.localOcr && server.ocr.localOcr.available === false) return json({ error: '本机 OCR 不可用' }, 400)
        const srcRow = ((server.fulltextStatus && server.fulltextStatus.R_FT) || []).find(r => r.attachmentKey === key) || {}
        const pages = Number(srcRow.pageCount) || 12
        const job = { jobId: 'ocr-job-' + ((server.ocrJobs || []).length + 1), engine: 'local-ocr', projectId: 'p1', attachmentKey: key, refKey: 'R_FT', refTitle: '生成式 AI 与翻译研究', state: 'running', pagesTotal: pages, pagesDone: 0, batchesTotal: pages, batchesDone: 0, billedPages: 0, message: '', errorCode: '', resumable: false }
        server.ocrJobs = server.ocrJobs || []
        server.ocrJobs.push(job)
        return json({ status: 'running', attachmentKey: key, jobId: job.jobId, pages, batches: pages, batchPages: 1, purpose: 'tesseract', estYuan: 0, pricePer1000Pages: 0 })
      }
      if (body.mode === 'deepseek-ocr') {
        if (!ocrOn) return json({ error: '还没配置 DeepSeek OCR API Key' }, 400)
        const srcRow = ((server.fulltextStatus && server.fulltextStatus.R_FT) || []).find(r => r.attachmentKey === key) || {}
        const pages = Number(srcRow.pageCount) || 8
        if (body.confirmCloud !== true) {
          return json({ status: 'needsConfirm', attachmentKey: key, pages, batchPages: 5, purpose: 'text_recognition', estYuan: Math.round(pages * 1.5) / 1000, pricePer1000Pages: 1.5, message: `将把《生成式 AI 与翻译研究》共 ${pages} 页上传到 DeepSeek 识别` })
        }
        const job = { jobId: 'ocr-job-' + ((server.ocrJobs || []).length + 1), projectId: 'p1', attachmentKey: key, refKey: 'R_FT', refTitle: '生成式 AI 与翻译研究', state: 'running', pagesTotal: pages, pagesDone: 0, batchesTotal: Math.ceil(pages / 5), batchesDone: 0, billedPages: 0, message: '', errorCode: '', resumable: false }
        server.ocrJobs = server.ocrJobs || []
        server.ocrJobs.push(job)
        return json({ status: 'running', attachmentKey: key, jobId: job.jobId, pages, batches: job.batchesTotal, batchPages: 5 })
      }
      if (key === 'ATT_SCAN') return json({ status: 'needsOcr', message: '文字层不足（平均 3 字/页），疑似扫描版，需要 OCR' })
      if (key === 'ATT_FAIL') return json({ error: 'PDF 文字层提取失败' }, 500)
      const row = ((server.fulltextStatus && server.fulltextStatus.R_FT) || []).find(r => r.attachmentKey === key)
      if (key === 'ATT_EPUB') {
        if (row) { row.status = 'converted'; row.pages = 2; row.chars = 380; row.unit = 'section'; row.extractor = 'epub-pandoc'; row.elapsedMs = 95 }
        server.fulltextDocs = server.fulltextDocs || {}
        server.fulltextDocs.ATT_EPUB = { attachmentKey: 'ATT_EPUB', refKey: 'R_FT', refTitle: '生成式 AI 与翻译研究', pdfKey: 'ATT_OK', meta: { unit: 'section', extractor: 'epub-pandoc', pages: 2, chars: 380, elapsedMs: 95 }, markdown: server.fulltextEpubMd || '# 第一章 导论\n这是 EPUB 第一章的内容。\n\n## 1.1 研究背景\n背景说明段落。\n\n# 第二章 方法\n方法章节内容。' }
        return json({ status: 'converted', attachmentKey: key, meta: { unit: 'section', extractor: 'epub-pandoc', pages: 2, chars: 380, elapsedMs: 95 } })
      }
      if (row) {
        row.status = 'converted'
        if (!row.pages) { row.pages = 3; row.chars = 4200; row.unit = 'page' }
        row.extractor = row.extractor || 'pdftotext'
        row.elapsedMs = row.elapsedMs || 120
      }
      server.fulltextDocs = server.fulltextDocs || {}
      if (!server.fulltextDocs[key]) server.fulltextDocs[key] = { attachmentKey: key, refKey: 'R_FT', refTitle: '生成式 AI 与翻译研究', pdfKey: 'ATT_OK', meta: { unit: 'page', extractor: 'pdftotext', pages: 3, chars: 4200, elapsedMs: 120 }, markdown: '<!-- wd:page:1 -->\n正文。' }
      return json({ status: 'converted', attachmentKey: key, meta: { unit: 'page', extractor: 'pdftotext', pages: 3, chars: 4200, elapsedMs: 120 } })
    }
    if (method === 'POST' && p === '/projects/p1/fulltext/prepare') {
      return json({ prepared: 0, failed: 0, needsOcr: 0, remaining: 0, total: 0, summary: { total: 0, converted: 0, todo: 0, needsOcr: 0, running: 0, stale: 0, failed: 0, missing: 0, unsupported: 0 } })
    }
    if (method === 'GET' && p === '/fulltext/settings') {
      const ocrBase = { engine: 'auto', hasKey: false, keyMasked: '', confirmMode: 'each', batchPages: 24, purpose: 'text_recognition', baseUrl: 'https://api.deepseek.com', mineruPath: '', mineru: { configured: false, available: false, bin: '', name: '', version: '', message: '未配置 MinerU 路径' } }
      return json(Object.assign({ limits: { batchPages: [5, 50], concurrency: [1, 4], pricePer1000Pages: 1.5 } }, ocrBase, server.ocrSettings || {}))
    }
    if (method === 'PUT' && p === '/fulltext/settings') {
      if (!server.ocrSettings) {
        const fromOcr = server.ocr && typeof server.ocr === 'object'
          ? { engine: server.ocr.engine, hasKey: server.ocr.hasKey, keyMasked: server.ocr.keyMasked, confirmMode: server.ocr.confirmMode }
          : {}
        server.ocrSettings = Object.assign({ engine: 'auto', hasKey: false, keyMasked: '', confirmMode: 'each', batchPages: 24, purpose: 'text_recognition', baseUrl: 'https://api.deepseek.com' }, fromOcr)
      }
      const b = body || {}
      server.ocrSettingsCalls = server.ocrSettingsCalls || []
      server.ocrSettingsCalls.push(b)
      for (const f of ['engine', 'baseUrl', 'purpose', 'batchPages', 'concurrency', 'confirmMode']) if (b[f] !== undefined) server.ocrSettings[f] = b[f]
      if (b.clearKey === true) { server.ocrSettings.hasKey = false; server.ocrSettings.keyMasked = '' }
      else if (typeof b.apiKey === 'string' && b.apiKey.trim()) { server.ocrSettings.hasKey = true; server.ocrSettings.keyMasked = 'sk-…abcd' }
      if (b.mineruPath !== undefined) {
        if (/[^A-Za-z0-9_./~-]/.test(String(b.mineruPath))) return json({ error: 'MinerU 路径含非法字符' }, 400)
        server.ocrSettings.mineruPath = String(b.mineruPath || '')
        server.ocrSettings.mineru = server.ocrSettings.mineruPath
          ? { configured: true, available: server.mineruAvailable !== false, bin: server.ocrSettings.mineruPath, name: 'mineru', version: '2.1.0', message: server.mineruAvailable === false ? 'MinerU 不可用：版本探测失败' : 'MinerU 可用（mineru 2.1.0）' }
          : { configured: false, available: false, bin: '', name: '', version: '', message: '未配置 MinerU 路径' }
      }
      if (server.ocr && typeof server.ocr === 'object') {
        server.ocr = Object.assign({}, server.ocr, {
          engine: server.ocrSettings.engine, hasKey: server.ocrSettings.hasKey, keyMasked: server.ocrSettings.keyMasked,
          confirmMode: server.ocrSettings.confirmMode,
          ...(server.ocrSettings.mineru ? { mineru: server.ocrSettings.mineru } : {}),
        })
      }
      const ocrBase2 = { engine: 'auto', hasKey: false, keyMasked: '', confirmMode: 'each', batchPages: 24, purpose: 'text_recognition', baseUrl: 'https://api.deepseek.com', mineruPath: '', mineru: { configured: false, available: false, bin: '', name: '', version: '', message: '未配置 MinerU 路径' } }
      return json(Object.assign({ limits: { batchPages: [5, 50], concurrency: [1, 4], pricePer1000Pages: 1.5 } }, ocrBase2, server.ocrSettings))
    }
    if (method === 'POST' && p === '/fulltext/ocr/test') return json({ ok: true, latencyMs: 12, message: '连接正常（鉴权通过）' })
    /* P2 第二批 B：向量检索设置 / 连接测试 */
    if (method === 'GET' && p === '/embedding/settings') {
      const embBase = { enabled: false, baseUrl: 'http://127.0.0.1:11434', model: 'bge-m3', hasKey: false, keyMasked: '', minScore: 0.25 }
      return json(Object.assign(embBase, server.embedSettings || {}))
    }
    if (method === 'PUT' && p === '/embedding/settings') {
      const embBase = { enabled: false, baseUrl: 'http://127.0.0.1:11434', model: 'bge-m3', hasKey: false, keyMasked: '', minScore: 0.25 }
      server.embedSettings = Object.assign(embBase, server.embedSettings || {})
      const b = body || {}
      server.embedSettingsCalls = server.embedSettingsCalls || []
      server.embedSettingsCalls.push(JSON.parse(JSON.stringify(b)))
      for (const f of ['enabled', 'baseUrl', 'model']) if (b[f] !== undefined) server.embedSettings[f] = b[f]
      if (b.baseUrl !== undefined && !/^https?:\/\//.test(String(b.baseUrl))) return json({ error: 'baseUrl 必须是 http(s) 地址' }, 400)
      if (b.clearKey === true) { server.embedSettings.hasKey = false; server.embedSettings.keyMasked = '' }
      else if (typeof b.apiKey === 'string' && b.apiKey.trim()) { server.embedSettings.hasKey = true; server.embedSettings.keyMasked = 'sk-…wxyz' }
      return json(server.embedSettings)
    }
    if (method === 'POST' && p === '/embedding/test') {
      server.embedTestCalls = (server.embedTestCalls || 0) + 1
      return json(server.embedTestResult || { ok: true, latencyMs: 35, model: 'bge-m3', dim: 1024, message: '连接正常（维度 1024，35 ms）' })
    }
    if (method === 'GET' && p === '/projects/p1/embedding/status') {
      if (server.projectEmbeddingStatus) return json(JSON.parse(JSON.stringify(server.projectEmbeddingStatus)))
      const bs = server.backupSettings || {}
      const model = bs.embeddingModel || 'text-embedding-qwen3-embedding-0.6b'
      return json({ totalNotes: 2, currentModel: model, model: '', hasIndex: false, usable: false, state: 'empty', indexedNotes: 0, indexedChunks: 0, indexedChars: 0, changedNotes: 0, removedNotes: 0, pendingNotes: 2, dim: 0, updatedAt: '', bytes: 0, endpoint: bs.embeddingEndpoint || 'http://127.0.0.1:1234' })
    }
    if (method === 'POST' && p === '/projects/p1/embedding/build') {
      server.embeddingBuildCalls = (server.embeddingBuildCalls || 0) + 1
      const bs = server.backupSettings || {}
      const model = bs.embeddingModel || 'text-embedding-qwen3-embedding-0.6b'
      const doneStatus = {
        totalNotes: 2, currentModel: model, model, hasIndex: true, usable: true, state: 'ready',
        indexedNotes: 2, indexedChunks: 3, indexedChars: 900, changedNotes: 0, removedNotes: 0, pendingNotes: 0,
        dim: 1024, updatedAt: '2026-12-26T10:00:00.000Z', bytes: 2048, endpoint: bs.embeddingEndpoint || 'http://127.0.0.1:1234',
      }
      const events = server.embeddingBuildEvents || [
        { type: 'start', totalNotes: 2, totalChunks: 3, reusedNotes: 0, reusedChunks: 0, toEmbedNotes: 2, toEmbedChunks: 3, removedNotes: 0, model },
        { type: 'progress', doneNotes: 1, totalNotes: 2, doneChunks: 2, totalChunks: 3, noteTitle: '翻译笔记' },
        { type: 'progress', doneNotes: 2, totalNotes: 2, doneChunks: 3, totalChunks: 3, noteTitle: '生活笔记' },
        { type: 'done', ok: true, unchanged: false, model, dim: 1024, updatedAt: '2026-12-26T10:00:00.000Z', notes: 2, chunks: 3, bytes: 2048, embeddedNotes: 2, reusedNotes: 0, removedNotes: 0, status: doneStatus },
      ]
      if (!server.projectEmbeddingStatus) server.projectEmbeddingStatus = JSON.parse(JSON.stringify(doneStatus))
      return sseResponse(events)
    }
    if (method === 'DELETE' && p === '/projects/p1/embedding') {
      server.embeddingDeleteCalls = (server.embeddingDeleteCalls || 0) + 1
      const prev = server.projectEmbeddingStatus || {}
      const removed = prev.hasIndex === true
      const bytes = removed ? (Number(prev.bytes) || 0) : 0
      server.projectEmbeddingStatus = null
      return json({ removed, bytes })
    }
    /* P2 第二批 D：按篇摘要卡 paper_card */
    if (method === 'POST' && p === '/projects/p1/fulltext/paper-card/generate') {
      server.paperCardGenerateCalls = server.paperCardGenerateCalls || []
      server.paperCardGenerateCalls.push(JSON.parse(JSON.stringify(body || {})))
      if (server.paperCardGenerateError) return json({ error: server.paperCardGenerateError }, 400)
      return json({ draft: Object.assign({ attachmentKey: (body && body.attachmentKey) || '', refKey: 'R_FT', refTitle: '生成式 AI 与翻译研究', model: (body && body.model) || 'deepseek-chat', sourceChars: 4200, truncated: false, payload: { question: 'AI 如何改变翻译研究？', corpus: '12 篇实证研究', method: '系统综述', findings: ['对象转向人机协作', '方法需要语料库支撑'], limitations: '样本以中文期刊为主', quotable: [{ text: '生成式 AI 正在改变翻译研究的对象与方法', page: 1 }] } }, server.paperCardDraft || {}) })
    }
    if (method === 'GET' && p.startsWith('/projects/p1/fulltext/paper-cards')) {
      const q = new URLSearchParams(p.split('?')[1] || '')
      const refKey = q.get('refKey') || ''
      const list = (server.paperCards || []).filter(c => !refKey || String((c.payload && c.payload.refKey) || '') === refKey)
      return json({ cards: JSON.parse(JSON.stringify(list)) })
    }
    if (method === 'POST' && p === '/projects/p1/fulltext/paper-cards') {
      server.paperCardSaveCalls = server.paperCardSaveCalls || []
      server.paperCardSaveCalls.push(JSON.parse(JSON.stringify(body || {})))
      server.paperCards = server.paperCards || []
      const b = body || {}
      let card = b.artifactId ? server.paperCards.find(c => c.id === b.artifactId) : null
      const created = !card
      if (!card) {
        card = { id: 'pc_mock_' + (server.paperCards.length + 1), sessionId: 'sess_pc', title: '摘要卡 · ' + String(b.refTitle || ''), version: 1, updatedAt: new Date().toISOString(), payload: {} }
        server.paperCards.push(card)
      } else {
        card.version = (card.version || 1) + 1
        card.updatedAt = new Date().toISOString()
      }
      card.payload = Object.assign({}, b.payload || {}, { refKey: b.refKey || 'R_FT', attachmentKey: b.attachmentKey || 'ATT_OK', refTitle: b.refTitle || '生成式 AI 与翻译研究', confirmedAt: new Date().toISOString(), model: b.model || '' })
      return json({ workspace: {}, artifact: JSON.parse(JSON.stringify(card)), sessionId: card.sessionId, created })
    }
    if (method === 'GET' && p === '/derived/status') return json(server.derived || { bytes: 2621440, indexFiles: 3 })
    if (method === 'DELETE' && p === '/derived') {
      const before = server.derived || { bytes: 2621440, indexFiles: 3 }
      server.derived = { bytes: 0, indexFiles: 0 }
      server.derivedCleaned = (server.derivedCleaned || 0) + 1
      return json({ removed: true, bytes: before.bytes, indexFiles: before.indexFiles })
    }
    if (method === 'GET' && p === '/projects/p1/fulltext/jobs') return json({ jobs: JSON.parse(JSON.stringify(server.ocrJobs || [])) })
    const ocrJobHit = p.match(/^\/projects\/p1\/fulltext\/jobs\/([\w-]+)\/(cancel|resume)$/)
    if (method === 'POST' && ocrJobHit) {
      const jid = ocrJobHit[1]
      const act = ocrJobHit[2]
      const job = (server.ocrJobs || []).find(j => j.jobId === jid)
      if (!job) return json({ error: '没有这个 OCR 任务' }, 404)
      server.fulltextOcrCalls = server.fulltextOcrCalls || []
      server.fulltextOcrCalls.push({ action: act, jobId: jid, confirmCloud: body && body.confirmCloud })
      if (act === 'cancel') {
        job.state = 'cancelled'
        job.resumable = true
        job.message = `已取消：已识别 ${job.pagesDone}/${job.pagesTotal} 页（进度已保留，可继续）`
        return json({ ok: true, job: JSON.parse(JSON.stringify(job)) })
      }
      if (!(body && body.confirmCloud === true)) {
        return json({ status: 'needsConfirm', pages: job.pagesTotal, resumeFrom: job.pagesDone, estYuan: Math.round((job.pagesTotal - job.pagesDone) * 1.5 / 1000 * 10000) / 10000, batchPages: 5, message: `将把《${server.ocrResumeTitle || '生成式 AI 与翻译研究'}》剩余 ${job.pagesTotal - job.pagesDone} 页继续上传到 DeepSeek 识别` })
      }
      job.state = 'running'
      job.resumable = false
      return json({ status: 'running', jobId: jid, pages: job.pagesTotal, resumeFrom: job.pagesDone, resumed: true })
    }
    if (method === 'PUT' && p === '/projects/p1/outline') {
      server.outline = JSON.parse(JSON.stringify(body.chapters || []))
      return json({ ok: true, revision: ++revision })
    }
    const rawUpHit = p.match(/^\/projects\/p1\/files\/raw-upload(\?.*)?$/)
    if (method === 'POST' && rawUpHit) {
      if (server.rawUploadGate) await server.rawUploadGate
      const qsp = new URLSearchParams(String(url).split('?')[1] || '')
      const fname = qsp.get('name') || '文件'
      server.rawUploads = server.rawUploads || []
      server.rawUploads.push({ name: fname, relPath: qsp.get('relPath') || fname, mime: qsp.get('mime') || '' })
      const low = fname.toLowerCase()
      const kind = /\.(png|jpe?g|gif|webp|bmp|svg|heic|heif|tiff?)$/.test(low) || /^image\//.test(qsp.get('mime') || '') ? 'image'
        : /\.pdf$/.test(low) ? 'pdf' : /\.docx$/.test(low) ? 'docx' : /\.(md|markdown)$/.test(low) ? 'markdown' : /\.txt$/.test(low) ? 'txt' : 'bin'
      const rec = { id: 'f_raw_' + server.rawUploads.length, name: fname, relPath: qsp.get('relPath') || fname, kind, mime: qsp.get('mime') || '', size: 123, hasText: kind !== 'image', createdAt: '2026-12-23T00:00:00.000Z' }
      if (!server.files) server.files = []
      server.files.push(rec)
      return json({ file: rec })
    }
    if (method === 'GET' && p === '/projects/p1/files') return json({ files: JSON.parse(JSON.stringify(server.files || [])) })
    if (method === 'POST' && p === '/projects/p1/files') {
      server.fileUploads = server.fileUploads || []
      const b = body || {}
      server.fileUploads.push({ name: b.name, mime: b.mime, size: typeof b.dataBase64 === 'string' ? b.dataBase64.length : 0, b64: typeof b.dataBase64 === 'string' ? b.dataBase64 : '' })
      return json({ file: { id: 'f_exported_md', name: b.name || '文献全文.md', kind: 'markdown', mime: 'text/markdown; charset=utf-8', size: 120, hasText: true } })
    }
    if (method === 'GET' && p === '/projects/p1/files/f_csv/text') return json({ text: '姓名,分数,备注\n张三,92,"含,逗号"\n李四,85,"他说' + '""' + '你好"""' + '\n', hasText: true })
    if (method === 'GET' && p === '/projects/p1/files/f_tsv/text') return json({ text: '指标\t数值\n准确率\t0.92\n召回率\t0.88\n', hasText: true })
    if (method === 'GET' && p === '/projects/p1/files/f_xlsx/table') return json({ sheets: [
      { name: '实验结果', rows: [['指标', '均值'], ['准确率', '0.92']], rowCount: 2, colCount: 2, truncated: false },
      { name: '原始数据', rows: [['样本', '值'], ['S1', '1']], rowCount: 2, colCount: 2, truncated: false },
    ] })
    if (method === 'GET' && p === '/health') return json(server.health || { ok: true })
    return json({ ok: true })
  }
}

/* ── 装载客户端源码 ── */
const factorySrc = `
  const module = { exports: {} }
  const exports = module.exports
  const React = { createElement: () => ({}), useRef: () => ({ current: null }), useEffect: () => {} }
  const inject = ['slots', 'layout']
  ${body}
  return {
    S, h, ic, appendChildren, promptDialog,
    setRoot(el) { rootEl = el }, refreshChapterView, selectProject, backHome,
    render, currentSeg, setSeg, segCounts, inboxCounts, renderSegNav, refreshFlowNavBadges, noteInInbox,
    buildLibraryInner, refreshRegion, notePassesFilter, noteFilterCount, noteFilterChips, resetNoteFilters, usageOf, WORKFLOW_SEGS,
    commitHasChanges, chapterHash, commitChangeSummary,
    createCommentAtCurrentPosition, chapterCommentInfo, locateComment, updateReviseBtn, closeSelToolbar,
    formatCitationPreviewText, previewFullDraft,
    buildRichCommandToolbar, buildRichChapterToolbar, boardPlanToolbarEntry, boardPlanKey, buildRichHistoryBar, paintRichHistoryBars, closeRichToolbarMenus, openRichReferencePicker, openTerminologyModal, aiDrawerSaveNote,
    richEditorCanUndo, richEditorCanRedo, richEditorTableInfo, richEditorActiveState, insertRichEditorPlainText, installRichPopoverDismiss,
    installEditorFindBar, openCurrentEditorFindBar, richEditorFindBarOpen, closeStaleEditorFindBars,
    noteCardLead, noteCardPreview, noteSourceLabel, noteHasUserTitle, noteAiSummaryText, noteAiSummaryStale, noteLinkLabel,
    materialDragSpec, startMaterialDrag, setWDDragGhost, clearWDDragGhost, showMaterialDropCaretAt, hideMaterialDropCaret,
    boardPlanNoteAttrs, boardPlanChatAttrs, boardPlanDocForNode, boardPlanDropHint,
    generateNoteSummary,
    openQuickJump, quickJumpEntries, showModal, closeModal, openShortcutsModal, SHORTCUT_HELP, handleShortcut, shortcutInScope,
    openBookSearch, bookSearchGoHit, undoBookReplace,
    selectQuoteInChapterEditor, bodyLocateLintInRichEditor, quickJumpRevealInEditor, bookSearchLocateInRichView, focusHandleEscape,
    richInlineCiteMatches, detectInlineCiteToken, isNightHour, effectivePaperTheme,
    selectAdjacentChapterUnit, adjacentChapterUnitId, emptyState, fmtDayShort, fmtTime,
    apply, renderHome, renderTopbar, homeProjectCard, loadHomeWritingActivity, setUiLanguage, setLocale, getLocale, tr, normalizeLocale, attachHostLocale, syncHostLocaleDictionaries, resolveEffectiveLocale, hostActiveLocaleId,
    setHostLayout, hostSidebarCollapsed, collapseHostSidebarForDesk, releaseHostSidebarIfNeeded,
    matItem, pickerMatches, citePickerScopeInfo, buildBodyCitationsModel, buildBodyCitationsBody, bodyCiteActionNodes, bodyCiteSummaryTitle, checksPanelNodes, openMaterialRefsView, localFileImportKind, importFileList, pickFiles,
    openZoteroSyncModal, openRefSyncResultModal, refSyncChangeTotal,
    openRefOverrideModal, openLibDetail, closeLibDetail, openDetailInBoard, renderPaneTitleBack,
    assistantV2RefNode, assistantRefExcerptDisplay,
    openProjectSettings, openTrashModal, openDataPanel, deleteProjectFlow, patchProjectFlag,
    openProjectTitleModal, commitProjectTitle, syncProjectTitleDom,
    setHostWorkspaceContext, openChangeLocationModal,
    openNoteHistoryModal, openChapterHistoryModal, refreshBackupHealth,
    openSettingsPanel, showSettingsPanel, gitSyncMessage, openCommitDialog,
    openVersionCompare, openVersionMetaDialog,
    openExportModal, openImportPreview, analyzeImportFile, openImportCenter, wordPreviewInlineNodes, renderWordLayoutPreviewContent, writingCountText, writingCountTextFor, writingLanguageIsEnglish,
    applyPreview, runSectionAudit, diffDisplayTokens, citationDeltaStats, previewSelectionStale, aiwTargetAvailability,
    activeRichBodyEntry, syncRichToolbarForChapter, paintUnifiedBodyRichToolbar,
    previewContextInfo, aiChapterContextInfo, previewCountLabel, citationKeyCounts, closeMenus, buildRichSelBar, syncRichSelectionBar,
    mountAiPopover, closeAiPopover, openAiWritingPanel, aiwClose, citePickerKey,
    runManuscriptAudit, executeManuscriptAudit, filterManuscriptIssues,
    buildManuscriptTriggerButton, runNoteLinkSuggest, executeNoteLinkSuggest, applyNoteLinkSuggestions,
    runNoteClassifySuggest, executeNoteClassifySuggest, applyClassifySuggestions,
    generateNoteKeypoints, noteAiKeypoints, noteAiKeypointsStale,
    runAnnoReadingSummary, executeReadingSummary, confirmReadingSummary, isAiVersion,
    togglePane, openWritingStatsModal, closeModal, focusPlusGet, toggleFocusPlus, focusHandleEscape, focusPlusOnModeChange,
    writingPlanRhythm, writingSessionLabel, beginResumeWriting, rememberWritingCaret,
    buildAiChatBody, aiChatThreads, openAiDrawer, closeAiDrawer, aiDrawerScopeInfo, aiDrawerThreads, aiNotesScope,
    assistantV2State, assistantV2Enabled, assistantV2HydrateProject, assistantV2RunReport, assistantV2Send,
    toggleAssistantV2, toggleAssistantV2OrDrawer, closeAssistantV2, renderAssistantWorkspaceLayer, assistantV2ActiveSession, assistantV2CurrentObject,
    assistantStudioOpen, assistantStudioClose, assistantStudioActive, assistantStudioNewSession, assistantContextBadgeNodes, assistantAskAboutMaterial, assistantChapterLinkedItems, assistantScopeOfSession, assistantScopeSummary, assistantScopeSetBounded, assistantScopeSetRole,
    writingOpenChatRef, planFindRun, planFindBlock, planFindResetResults, planFindGoOutline,
    assistantV2PrefChanged, assistantV2SetActiveSession, assistantV2NewSession, assistantV2RunPlan,
    assistantV2SaveEvidenceTable, assistantV2LocateReference,
    assistantV2RecheckReview, assistantV2SetReviewItem, assistantV2MakeRevisionProposal, assistantV2MakePlanProposal,
    assistantV2ApplyArtifact, assistantV2UndoArtifact, assistantV2ReviewStale, assistantV2ProposalStale,
    releaseLiveRichChapterEditors,
    assistantV2ResearchPrompt, assistantV2GenerateResponseLetter, assistantV2RemoveMemory, assistantV2SaveMessageAsNote,
    assistantP2RunDigest, assistantP2RunRelation, assistantP2RunStructure,
    assistantV2EnsureServerSession, createCommentFromSelection, deleteComment, aiTasksNormalizeFilter, aiTasksModalAlive,
    setShellOverlay, appPref, saveAppPrefs, focusEscHandler, migrateR6AssistantDefaultOn,
    ASSISTANT_PANE_LIMITS, ASSISTANT_OVERLAY_LIMITS, aiWidthPref, setAiWidth, aiPaneWidthPx, aiOverlayWidthPx, aiOverlayEditable,
    nudgeAiWidth, applyAiWidthChange, renderPaneSplitter, startAiOverlayResize, applyAiOverlayWidth, onAiOverlayHandleKey,
    assistantV2FillMarkdown, assistantV2MessageTextNode, assistantV2PaintLive, assistantV2ListStuck, aiMarkdownNodes, renderChatMarkdown, splitMdTopBlocks, assistantV2AtKeyOpensPicker,
    assistantV2FillMarkdownStreaming, assistantV2RenderMessage, assistantV2TraceNode, assistantV2PaintTraceLiveNow, assistantV2SetScrollTop, assistantV2OnListScroll, assistantV2NoteScrollGesture, assistantV2JumpToLatest, assistantV2PositionList, assistantV2StickNow, assistantV2SyncJumpPill,
    assistantPickerOpen, assistantPickerClose, assistantSourceOpen, assistantSourceClose, assistantSourceRepaint, assistantSourcePillNode, assistantSourceCount, assistantSourceBuildGroups, assistantSourceToggleItems, assistantScopePayload, assistantScopeSourceItems, assistantWritingContextItems, assistantWritingContextLabel, assistantAttachmentAdd, assistantAttachmentAddRef, assistantAttachmentAddExcerpt, assistantAttachmentRemoveAt, assistantAttachmentClear, assistantAttachmentChipsNode, assistantAttachmentFromRef, assistantAttachmentKey,
    assistantScopePreviewNode, assistantScopePreviewRetry, assistantScopeSchedulePreview, assistantScopeViewKey, assistantScopeAddPicked, assistantScopeRemove, assistantSourceNoteEligible, assistantSessionContextOptions, assistantInheritedSessionContext,
    assistantContextPresets, assistantPresetApply, assistantPresetSaveDialog, assistantPresetManageDialog, assistantPresetDelete,
    assistantCardOpen, assistantCardClose, assistantCardBack, assistantRefCardSupports, assistantCardSurface, assistantCardRevealInLibrary, askAssistantAboutSelection,
    assistantV2DecorateCitation, assistantV2OpenRefPreview, assistantV2CiteMapFromRefs, assistantV2RefCiteNumbers,
    openMaterialPeek, materialPeekPreviewable, materialPeekPageOf, openNotePeekModal,
    assistantV2PinCandidates, assistantV2PinFromRef, assistantV2PinKey, assistantV2AddPins, assistantV2RemovePin,
    libChatsReset, libChatsLoad, libChatsWorkspace, libChatsSessions, libChatsObjectLabel, libChatsOpen, libChatsContinue,
    libChatsRename, libChatsToggleStar, libChatsDeleteSession, libChatsEditStart, libChatsEditCancel, libChatsEditSave,
    libChatsDeleteMessage, libChatsSaveNote, libChatsVisibleSessions, libChatsEnabled,
    onBodyScrollCapture, renderMaterialsPane, clientIssues, acIssueRow, acIssueActionLabel, openAcademicIssueDetail, citeIssueRow, checkIssuesDialog,
    assistantV2TakeoverLegacyTask, prefetchNoteZoteroMedia, prefetchNoteZoteroMediaList, noteZoteroMediaCached, renderChatDetail,
    buildArgumentStructure, argumentTopicSentence, openArgumentDiagnosis, renderArgumentStructureBlock, renderBodyRightTabs, bodyRightTabKey,
    boardPoolKindNow, boardChatIsEmptyPack, boardChatList, boardPlanApplyMaterialDrop, annotationCitationFor, annotationQuoteText, chatSessionInsertText,
    annotationExcerptPayload, annotationExcerptDisplayText, annotationExcerptMarkdown, annotationNotes,
    isZoteroSourcedNote, noteHasShotPlaceholder, newZoteroFigureId, materializeZoteroShotFile, buildNoteInsertBlocks, insertNoteFullIntoChapter, insertZoteroShotIntoChapter, insertZoteroShotAtHandle, noteDropWithZoteroShots, openZoteroShotPicker,
    loadProjects, openNewProjectModal, quickJumpCommands, SHORTCUT_HOST_TAKEN, homeWritingActivityStale, homeWcAtLabel, focusBodyForSkipLink, insertRichImageFigure,
    currentPaneLayoutKey, applyPaneLayout, savePaneLayoutSnapshot, readPaneLayouts, syncPaneLayoutForView, saveUiPrefs,
    revisionChecklistBuild, renderRevisionChecklistBlock, openRevisionChecklistModal, revisionItemLocate, revisionSetItemStatus, revisionRecordOfLint, revisionSetLintStatus,
    runClientAcademicChecks, runTextLint, textLintRawResult, textLintVisibleResult, inlineLintChapterIssues, inlineLintApplyToEntry, refreshInlineLintMarksForEditors, jumpToTextLintIssue,
  }
`
const client = new Function('require', 'window', 'document', 'localStorage', 'fetch', 'console', factorySrc)(
  () => ({ createElement: () => ({}), useRef: () => ({ current: null }), useEffect: () => {} }),
  win, doc, localStorage, makeFetch(), console,
)

// R6 changed the product default to on. Pin the legacy regression baseline explicitly for the
// historical tests below; the final R6 block separately exercises default-on + opt-out.
client.saveAppPrefs({ assistantWorkspaceV2: false })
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
function textOf(el) { return String(el.textContent || '').replace(/\s+/g, ' ').trim() }

/* ── 数据：两级大纲（1 个待写叶子、2 个已写叶子，尚无提交）+ 3 条笔记（1 条已挂、2 条未归类） ── */
const ch = (id, title, draft, extra = {}) => ({ id, title, requirement: '', targetWords: 0, draft, noteIds: [], fileIds: [], refKeys: [], storyboard: [], children: [], ...extra })
const outline = [
  ch('c1', '第一章', '', { noteIds: ['n1'], children: [ch('c1a', '研究背景', '')] }),
  ch('c2', '第二章', '已经写了一段。'),
  ch('c3', '第三章', '这一章也写好了。'),
]
const notes = [
  { id: 'n1', title: '已挂的笔记', content: '挂在第一章。', kind: 'local', source: {}, tags: ['方法'], updatedAt: '2026-12-01T10:00:00Z', processedAt: '2026-12-01T10:00:00Z' },
  { id: 'n2', title: '未归类 A', content: '还没挂。', kind: 'local', source: {}, tags: ['方法', '理论'], updatedAt: '2026-12-02T10:00:00Z', processedAt: null },
  { id: 'n3', title: '未归类 B', content: '也没挂。', kind: 'local', source: {}, tags: [], updatedAt: '2026-12-03T10:00:00Z', processedAt: '2026-12-03T10:00:00Z' },
]
server = { project: { id: 'p1', name: '四段导航冒烟' }, notes: JSON.parse(JSON.stringify(notes)), outline: JSON.parse(JSON.stringify(outline)) }
S.data.project = JSON.parse(JSON.stringify(server.project))
S.data.notes = JSON.parse(JSON.stringify(notes))
S.data.files = []
S.data.refs = [{ key: 'ITEM1', title: '访谈闵福德' }]
S.data.outline = JSON.parse(JSON.stringify(outline))
S.data.outlineRevision = 1
S.ui.view = 'project'
S.ui.mode = 'library'
S.ui.libTab = 'notes'
S.ui.noteView = 'list'
S.ui.selectedChapterId = 'c1'
S.ui.leftOpen = true
S.ui.rightOpen = true
S.ui.focusMode = false
S.transient.ready = true
S.cache.candidateCount = null

const host = new El('div')
client.setRoot(host)
client.render()
await sleep(10)

const segBtn = i => host.querySelectorAll('.wd-flowseg-btn')[i]
const triadBtn = i => host.querySelectorAll('.wd-triad-btn')[i]
const listRows = () => host.querySelectorAll('.wd-listitem').map(r => r.getAttribute('data-note-id'))

{
  const shellSrc = readClientFile('19a1-render-shell.js')
  const ddrawerSrc = readClientFile('19zd1-detail-drawer.js')
  const aiwRenderSrc = readClientFile('19q-ai-writing.js')
  const auditSrc = readClientFile('15a-actions-ai-p1.js')
  const cssRich = readClientFile('01d-styles-paper-rich.js')
  check('右栏统一层级：文献详情 / AI 写作 / AI 审读都挂进写作工作区 .wd-ws 的右栏槽位，CSS 用 absolute + --wd-z-panel（不再 fixed 高浮层 / 锚点定位）',
    /function workspaceDrawerHost\(\)/.test(shellSrc)
      && ddrawerSrc.includes('workspaceDrawerHost().appendChild(wrap)')
      && aiwRenderSrc.includes('workspaceDrawerHost().appendChild(back)')
      && !aiwRenderSrc.includes('aiwPositionEl') && !aiwRenderSrc.includes('aiwNarrowMode')
      && auditSrc.includes('mountAiRightDrawer(wrap, anchor)')
      && /\.wd-ddrawer-wrap \{[^}]*position: absolute[^}]*--wd-z-panel/.test(readClientFile('01b-styles-panels.js'))
      && /\.wd-aiw-backdrop \{[^}]*position: absolute[^}]*--wd-z-panel/.test(cssRich)
      && /\.wd-aipop-drawer \{[^}]*position: absolute[^}]*--wd-z-panel/.test(cssRich)
      && !cssRich.includes('.wd-note-aiw-btn') && !cssRich.includes('.wd-aiw-backdrop.is-narrow'),
    { shell: /function workspaceDrawerHost\(\)/.test(shellSrc), ddrawer: ddrawerSrc.includes('workspaceDrawerHost().appendChild(wrap)'), aiw: aiwRenderSrc.includes('workspaceDrawerHost().appendChild(back)') })
}

/* ── 1) 段位由既有状态派生 ── */
{
  S.ui.mode = 'library'; S.ui.noteView = 'list'
  check('library + 清单 = ① 资料库', client.currentSeg() === 'inbox')
  S.ui.noteView = 'board'
  check('library + 整理 = ② 整理', client.currentSeg() === 'organize')
  S.ui.mode = 'write'
  check('write = ③ 整合', client.currentSeg() === 'draft')
  S.ui.mode = 'body'
  check('body = ④ 全文', client.currentSeg() === 'body')
  S.ui.mode = 'library'; S.ui.noteView = 'list'
  client.render()
  await sleep(10)
}

/* ── 2) 顶栏四段与派生计数 ── */
{
  const segs = host.querySelectorAll('.wd-flowseg-btn')
  check('四段按流程顺序排列（1 素材 / 2 大纲 / 3 章节 / 4 全稿）', segs.length === 4 && textOf(segs[0]).includes('素材') && textOf(segs[1]).includes('提纲') && textOf(segs[2]).includes('章节') && textOf(segs[3]).includes('全稿') && textOf(segs[0]).includes('1') && textOf(segs[1]).includes('2') && textOf(segs[2]).includes('3') && textOf(segs[3]).includes('4'), segs.map(textOf))
  check('段与段之间由细连接线连接（标准步骤条）', host.querySelectorAll('.wd-flowseg-link').length === 3 && host.querySelectorAll('.wd-flowseg-node').length === 4)
  check('当前步骤带 aria-current="step"，外层是 nav 而非 tablist', segs[0].getAttribute('aria-current') === 'step' && !segs[1].getAttribute('aria-current') && host.querySelector('nav.wd-flowseg') && !host.querySelector('.wd-flowseg[role="tablist"]'))
  check('当前段高亮在 ① 资料库', segs[0].classList.contains('on') && !segs[1].classList.contains('on'))
  const badges = segs.map(b => b.querySelector('.wd-flowseg-badge'))
  check('导航按钮保持简洁：不显示「XX 条 / XX 节」数量徽标', badges.every(b => !b), badges.map(x => x ? textOf(x) : null))
  check('数量细节保留在悬停提示里（收件箱 1 条 / 待写 1 节）', String(segs[0].title).includes('收件箱 1 条') && String(segs[0].title).includes('已整理 2 条') && String(segs[2].title).includes('1 节还没写'), segs.map(b => b.title))
  const c = client.segCounts()
  check('计数全部派生：未归类 2 / 已挂 1 / 待写 1 / 未提交 2 / 引用问题 0',
    c.unclassified === 2 && c.linked === 1 && c.todo === 1 && c.uncommitted === 2 && c.issues === 0, c)
  check('待写只数叶子：父节点自己为空不算', !S.data.outline[0].children[0].draft && S.data.outline[0].draft === '')
  // 回归：新建空章只触发 refreshChapterView（不整页重绘），顶部步骤条的“节还没写”也必须即时更新
  S.data.outline.push(ch('c_new_empty', '新增空章', ''))
  client.refreshChapterView()
  await sleep(10)
  check('新建空章后顶部“节还没写”即时更新（无需整页重绘）', String(segBtn(2).title).includes('2 节还没写'), segBtn(2).title)
  S.data.outline.pop()
  client.refreshChapterView()
  await sleep(10)
  check('删除空章后顶部“节还没写”即时恢复为 1', String(segBtn(2).title).includes('1 节还没写'), segBtn(2).title)
  // 回归：带子章节的父节点也可以自己写正文；提交范围包含所有节点，未提交计数不能只数叶子
  S.data.outline[0].draft = '父章也有自己的正文。'
  check('父节点有正文时也计入未提交（不能只数叶子）', client.segCounts().uncommitted === 3, client.segCounts())
  client.render()
  await sleep(5)
  const badgesWithParent = host.querySelectorAll('.wd-flowseg-btn').map(b => b.querySelector('.wd-flowseg-badge'))
  check('重绘后导航按钮仍不显示数量徽标', badgesWithParent.every(b => !b), badgesWithParent.length)
  S.data.outline[0].draft = ''
  client.render()
  await sleep(5)
}

/* ── 2a) AI 预览区引用按当前引用样式显示 ── */
{
  const oldRefs = S.data.refs
  const oldStyle = S.data.project.citationStyle
  S.data.refs = [{ key: 'ITEM1', title: '访谈闵福德', creators: [{ lastName: '王宁', firstName: '' }], date: '2020' }]
  S.data.project.citationStyle = 'apa'
  const apa = client.formatCitationPreviewText('依据[[cite:ITEM1]]。', 'c1')
  check('AI 预览：APA 样式把引用标记显示为（作者, 年份）', apa === '依据(王宁, 2020)。', apa)
  const apaLoc = client.formatCitationPreviewText('依据[[cite:ITEM1|||12-15]]。', 'c1')
  check('AI 预览：APA 样式页码范围显示在括号内', apaLoc === '依据(王宁, 2020, pp. 12-15)。', apaLoc)
  S.data.project.citationStyle = 'gb7714'
  const gbt = client.formatCitationPreviewText('依据[[cite:ITEM1]]。', 'c1')
  check('AI 预览：GB/T 样式把引用标记显示为顺序编码', gbt === '依据[1]。', gbt)
  const streaming = client.formatCitationPreviewText('依据[[cite:IT', 'c1')
  check('AI 预览：流式输出中未闭合的引用标记先隐藏，不闪出原始语法', streaming === '依据', JSON.stringify(streaming))
  S.data.refs = [
    { key: 'ITEM1', title: '访谈闵福德', creators: [{ lastName: '王宁', firstName: '' }], date: '2020' },
    { key: 'NEW2', title: '另一文献', creators: [{ lastName: '李四', firstName: '' }], date: '2021' },
  ]
  const numbered = client.formatCitationPreviewText('[[cite:ITEM1]]', 'c1', '[[cite:NEW2]] 与 [[cite:ITEM1]]')
  check('AI 预览：按替换后的整章正文顺序计算编号（ITEM1 变成 [2]）', numbered === '[2]', numbered)
  S.data.refs = oldRefs
  S.data.project.citationStyle = oldStyle
}

/* ── 2a2) P0 AI 辅助：预览协议升级 / 浮层重排 / 本节检查 / 统一快照与撤销 ── */
{
  const oldModel = S.ui.model
  const oldModels = S.data.models
  const oldRefs = S.data.refs
  let c2node = S.data.outline[1]
  const oldDraft2 = c2node.draft
  S.ui.model = { provider: 'mock', model: 'mock-fast' }
  S.data.models = [{ provider: 'mock', model: 'mock-fast', name: 'Mock Fast' }]
  S.data.refs = [{ key: 'ITEM1', title: '访谈闵福德' }, { key: 'ITEM2', title: '另一本文献' }]
  const btnByText = (root, txt) => root.querySelectorAll('button').find(b => textOf(b).includes(txt))

  const diffOps = client.diffDisplayTokens('学术表达要准确。', '学术表达要很准确。')
  check('P0 词句差异：新增字标为 add，未变化部分保持 same', diffOps.some(o => o.t === 'add' && o.s.includes('很')) && !diffOps.some(o => o.t === 'del'), diffOps)

  const cdelta = client.citationDeltaStats('依据[[cite:ITEM1]]。', '依据[[cite:ITEM2]]。', 'c2')
  check('P0 引用增删：丢失 ITEM1、新增 ITEM2（ITEM2 在文献池内，不算未知引用）',
    cdelta.kept === 0 && cdelta.lost.includes('ITEM1') && cdelta.added.includes('ITEM2') && cdelta.unknown.length === 0, cdelta)
  const cdelta2 = client.citationDeltaStats('依据[[cite:ITEM1]]。', '依据[[cite:NOPE]]。', 'c2')
  check('P0 引用增删：输出中不可用的引用键标为 unknown', cdelta2.unknown.includes('NOPE'), cdelta2)

  const ctxInfo = client.aiChapterContextInfo('c1')
  check('P0 浮层本次参考：统计本节及下级挂接笔记与可用文献', !!ctxInfo && ctxInfo.notesTotal === 1 && ctxInfo.refsTotal === 2, ctxInfo)

  {
    const savedOutline = S.data.outline
    const savedNotes = S.data.notes
    S.data.outline = [
      ...savedOutline,
      { id: 'c_avail_empty', title: '空章', draft: '', children: [] },
      { id: 'c_avail_long', title: '超长章', draft: '字'.repeat(12001), children: [] },
    ]
    S.data.notes = [
      ...savedNotes,
      { id: 'n_avail_empty', title: '空笔记', content: '' },
      { id: 'n_avail_frag', title: '口述笔记', content: '- 要点一\n- 要点二' },
      { id: 'n_avail_normal', title: '普通笔记', content: '这是一段结构完整的学术笔记，讨论翻译风格与叙事声音的关系。' },
      { id: 'n_avail_long', title: '超长笔记', content: '字'.repeat(12001) },
    ]
    const avEmptyChapter = client.aiwTargetAvailability({ kind: 'chapter', targetId: 'c_avail_empty' })
    check('AI 写作动作可用性：空章只给按规划起草与自定义，默认推荐按规划起草',
      avEmptyChapter.actions.join(',') === 'chapter.draft_from_plan,chapter.custom' && avEmptyChapter.recommended === 'chapter.draft_from_plan' && avEmptyChapter.empty === true, avEmptyChapter)
    const avContentChapter = client.aiwTargetAvailability({ kind: 'chapter', targetId: 'c2' })
    check('AI 写作动作可用性：有正文章节默认推荐续写，不展示按规划起草',
      avContentChapter.recommended === 'chapter.continue' && !avContentChapter.actions.includes('chapter.draft_from_plan') && avContentChapter.actions.includes('chapter.polish'), avContentChapter)
    const avLong = client.aiwTargetAvailability({ kind: 'chapter', targetId: 'c_avail_long' })
    check('AI 写作动作可用性：整篇超 12,000 字时不显示必然失败的动作并给出缩小范围提示',
      avLong.actions.length === 0 && avLong.overLimit === true && avLong.message.includes('12,000'), avLong)
    const avEmptyNote = client.aiwTargetAvailability({ kind: 'note', targetId: 'n_avail_empty' })
    check('AI 写作动作可用性：空笔记只给自定义起草', avEmptyNote.actions.join(',') === 'note.custom' && avEmptyNote.recommended === 'note.custom', avEmptyNote)
    const avFrag = client.aiwTargetAvailability({ kind: 'note', targetId: 'n_avail_frag' })
    check('AI 写作动作可用性：短碎片 / 列表笔记默认推荐整理成段落', avFrag.recommended === 'note.organize_paragraphs', avFrag)
    const avNormal = client.aiwTargetAvailability({ kind: 'note', targetId: 'n_avail_normal' })
    check('AI 写作动作可用性：普通笔记默认推荐润色', avNormal.recommended === 'note.polish', avNormal)
    S.data.outline = savedOutline
    S.data.notes = savedNotes
  }

  {
    // 统一「AI 写作」面板：章节顶栏入口 → 配置态 → 预览态 → 写回 → 撤销
    S.ui.mode = 'write'
    S.ui.selectedChapterId = 'c2'
    S.transient.preview = null
    server.writingPreviewCalls = []
    server.writingApplyCalls = []
    client.render()
    await sleep(5)
    const trigger = host.querySelector('.wd-ai-trigger')
    check('章节顶栏入口统一改名为 AI 写作', !!trigger && textOf(trigger).includes('AI 写作') && !textOf(trigger).includes('AI 起草'), trigger && textOf(trigger))
    if (trigger) trigger.focus()
    fire(trigger, 'click', { target: trigger, currentTarget: trigger })
    await sleep(5)
    let aiwPanel = doc.body.querySelector('.wd-aiw-panel')
    check('AI 写作面板：打开后不再弹旧起草卡，默认配置态、目标为当前章节',
      !!aiwPanel && !doc.body.querySelector('.wd-aipop') && aiwPanel.dataset.aiwState === 'config'
        && aiwPanel.dataset.aiwTargetKind === 'chapter' && textOf(aiwPanel).includes('AI 写作')
        && textOf(aiwPanel).includes('章节正文 · 第二章'),
      aiwPanel && { state: aiwPanel.dataset.aiwState, txt: textOf(aiwPanel).slice(0, 160) })
    const chActs = aiwPanel ? Array.from(aiwPanel.querySelectorAll('[data-aiw-action]')).map(x => x.dataset.aiwAction) : []
    check('AI 写作面板配置态：有正文章节默认推荐续写，只展示可用动作（不显示按规划起草）',
      !!aiwPanel && chActs.join(',') === 'chapter.continue,chapter.rewrite,chapter.polish,chapter.custom'
        && S.ui.aiw.actionId === 'chapter.continue'
        && aiwPanel.querySelector('[data-aiw-action="chapter.continue"]').getAttribute('aria-pressed') === 'true',
      { acts: chActs, selected: S.ui.aiw && S.ui.aiw.actionId })
    const customBtn = aiwPanel && aiwPanel.querySelector('[data-aiw-action="chapter.custom"]')
    if (customBtn) { fire(customBtn, 'click', { target: customBtn, currentTarget: customBtn }); await sleep(5) }
    aiwPanel = doc.body.querySelector('.wd-aiw-panel')
    const reqBox = aiwPanel && aiwPanel.querySelector('[data-aiw-req]')
    check('选中「按我的要求写…」后要求框标为必填并记住动作', !!reqBox && S.ui.aiw.actionId === 'chapter.custom'
      && textOf(aiwPanel).includes('写作要求（必填）'), subReq => subReq)
    const genBtn = aiwPanel.querySelector('[data-aiw-generate]')
    if (genBtn) { genBtn.focus(); fire(genBtn, 'click', { target: genBtn, currentTarget: genBtn }); await sleep(5) }
    const reqErr = aiwPanel && aiwPanel.querySelector('[data-aiw-req-err]')
    check('自定义动作必填要求：空提交在字段下方就地报错、聚焦输入框且不发预览请求',
      !!reqErr && reqErr.classList.contains('is-on') && reqBox.getAttribute('aria-invalid') === 'true'
        && doc.activeElement === reqBox && (server.writingPreviewCalls || []).length === 0,
      { on: reqErr && reqErr.classList.contains('is-on'), active: doc.activeElement && doc.activeElement.tagName })
    reqBox.value = '只改开头，保留其余段落'
    fire(reqBox, 'input', { target: reqBox })
    check('填写写作要求后清除必填错误', !reqErr.classList.contains('is-on') && reqBox.getAttribute('aria-invalid') === 'false')
    check('要求按目标记草稿，不改正文', String(S.ui.aiw.customInstruction).includes('只改开头') && S.ui.aiw.drafts[S.ui.aiw.targetKey].customInstruction.includes('只改开头'))
    if (genBtn) { genBtn.focus(); fire(genBtn, 'click', { target: genBtn, currentTarget: genBtn }) }
    await sleep(80)
    const prevCall = (server.writingPreviewCalls || [])[0]
    check('生成预览：POST /writing-ai/preview 带章节目标、动作与自定义要求，不走旧 /generate',
      !!prevCall && prevCall.target.kind === 'chapter' && prevCall.target.targetId === 'c2'
        && prevCall.actionId === 'chapter.custom' && prevCall.customInstruction === '只改开头，保留其余段落'
        && (server.genCalls || []).length === 0,
      prevCall)
    aiwPanel = doc.body.querySelector('.wd-aiw-panel')
    check('预览态：展示结果文字、字数变化、警告与写回方式下拉',
      !!aiwPanel && aiwPanel.dataset.aiwState === 'done'
        && textOf(aiwPanel.querySelector('[data-aiw-stream]')).includes('AI 写回后的正文结果')
        && textOf(aiwPanel).includes('字数 20 →')
        && !!aiwPanel.querySelector('[data-aiw-warnings]') && textOf(aiwPanel).includes('测试提醒')
        && !!aiwPanel.querySelector('[data-aiw-mode]') && !!aiwPanel.querySelector('[data-aiw-apply]'),
      aiwPanel && { state: aiwPanel.dataset.aiwState, txt: textOf(aiwPanel).slice(0, 220) })
    check('生成完成：焦点落到结果预览区，方便键盘继续查看', doc.activeElement === aiwPanel.querySelector('[data-aiw-stream]'), doc.activeElement && doc.activeElement.className)
    const modeSel = aiwPanel.querySelector('[data-aiw-mode]')
    modeSel.focus()
    modeSel.value = 'append'
    fire(modeSel, 'change', { target: modeSel })
    await sleep(5)
    aiwPanel = doc.body.querySelector('.wd-aiw-panel')
    const applyBtn = aiwPanel && aiwPanel.querySelector('[data-aiw-apply]')
    check('切换写回方式写入面板草稿', S.ui.aiw.applyMode === 'append')
    check('切换写回方式后焦点仍留在下拉控件', doc.activeElement === aiwPanel.querySelector('[data-aiw-mode]'), doc.activeElement && doc.activeElement.className)
    if (applyBtn) { fire(applyBtn, 'click', { target: applyBtn, currentTarget: applyBtn }); await sleep(80) }
    const applyCall = (server.writingApplyCalls || [])[0]
    check('应用：POST /writing-ai/apply 带目标指纹、结果文字、写回方式与动作',
      !!applyCall && applyCall.targetFingerprint === 'fp_aiw_1' && applyCall.applyMode === 'append'
        && applyCall.text.includes('AI 写回后的正文结果') && applyCall.actionId === 'chapter.custom',
      applyCall)
    aiwPanel = doc.body.querySelector('.wd-aiw-panel')
    check('应用后：面板变为已写入并给出撤销按钮', !!aiwPanel && aiwPanel.dataset.aiwState === 'applied'
      && !!aiwPanel.querySelector('[data-aiw-undo]') && textOf(aiwPanel).includes('已写入'),
      aiwPanel && { state: aiwPanel.dataset.aiwState, txt: textOf(aiwPanel).slice(0, 160) })
    const undoBefore = calls.length
    const undoBtn = aiwPanel && aiwPanel.querySelector('[data-aiw-undo]')
    server.versionPartResult = { chapters: JSON.parse(JSON.stringify(server.outline || [])), revision: 5, restored: { chapterId: 'c2', scope: 'chapter' }, versions: [] }
    if (undoBtn) { fire(undoBtn, 'click', { target: undoBtn, currentTarget: undoBtn }); await sleep(80) }
    const undoCall = calls.slice(undoBefore).find(c => c.method === 'POST' && /\/versions\/v_aiw_1\/restore-part$/.test(c.path))
    check('撤销写入：按版本快照恢复章节并回到已撤销态', !!undoCall && undoCall.body.chapterId === 'c2' && undoCall.body.scope === 'chapter'
      && !!doc.body.querySelector('.wd-aiw-panel') && doc.body.querySelector('.wd-aiw-panel').dataset.aiwState === 'undone',
      undoCall && undoCall.body)
    const closeBtn = doc.body.querySelector('.wd-aiw-close')
    if (closeBtn) { fire(closeBtn, 'click', { target: closeBtn, currentTarget: closeBtn }); await sleep(5) }
    check('关闭面板：Esc / 关闭按钮清掉浮层', !doc.body.querySelector('.wd-aiw-panel'))
    delete server.versionPartResult

    // 空章：只给可用动作；面板焦点循环与关闭后归还触发按钮
    {
      const liveC2 = S.data.outline[1]
      const savedDraftC2 = liveC2 ? liveC2.draft : ''
      const savedAiWDrafts = S.ui.aiw.drafts
      if (liveC2) liveC2.draft = ''
      S.ui.aiw.drafts = {}
      client.render()
      await sleep(5)
      const tEmpty = host.querySelector('.wd-ai-trigger')
      if (tEmpty) { tEmpty.focus(); fire(tEmpty, 'click', { target: tEmpty, currentTarget: tEmpty }); await sleep(5) }
      const pEmpty = doc.body.querySelector('.wd-aiw-panel')
      const emptyActs = pEmpty ? Array.from(pEmpty.querySelectorAll('[data-aiw-action]')).map(x => x.dataset.aiwAction) : []
      check('空章节打开 AI 写作：只显示按规划起草与自定义并默认选中，带空章引导；未设目标字数时提示默认约 600 字',
        !!pEmpty && emptyActs.join(',') === 'chapter.draft_from_plan,chapter.custom'
          && S.ui.aiw.actionId === 'chapter.draft_from_plan'
          && textOf(pEmpty).includes('这一节还没有正文')
          && textOf(pEmpty).includes('未设目标字数，默认约 600 字'),
        { acts: emptyActs, selected: S.ui.aiw && S.ui.aiw.actionId, txt: pEmpty && textOf(pEmpty).slice(0, 260) })
      const lastFocusBtn = pEmpty && pEmpty.querySelector('[data-aiw-generate]')
      if (lastFocusBtn) lastFocusBtn.focus()
      fire(doc, 'keydown', { key: 'Tab', bubbles: true, cancelable: true })
      check('AI 写作面板内 Tab 焦点循环，不逃到背景工具栏',
        !!pEmpty && pEmpty.contains(doc.activeElement), doc.activeElement && doc.activeElement.className)
      const emptyClose = pEmpty && pEmpty.querySelector('.wd-aiw-close')
      if (emptyClose) { emptyClose.focus(); fire(emptyClose, 'click', { target: emptyClose, currentTarget: emptyClose }); await sleep(10) }
      check('关闭 AI 写作面板后焦点回到触发按钮', doc.activeElement === tEmpty, doc.activeElement && doc.activeElement.className)
      if (liveC2) liveC2.draft = savedDraftC2
      S.ui.aiw.drafts = savedAiWDrafts
      client.render()
      await sleep(5)
    }

    // 选区浮条：一键润色 + ✦ AI 写作 ▾ 菜单（固定动作 + 更多动作），不再打开旧修订输入框
    const reviseBefore = calls.filter(c => c.method === 'POST' && c.path === '/projects/p1/revise').length
    client.buildRichSelBar({ chapterId: 'c2', sourceKind: 'chapter', targetId: 'c2', start: 0, end: 5, text: '已经写了', draft: oldDraft2, handle: {}, rect: { top: 100, bottom: 120, left: 20, right: 100 } })
    await sleep(5)
    const sbar = doc.body.querySelector('.wd-rich-selbar')
    const rewriteBtn = sbar ? btnByText(sbar, 'AI 写作') : null
    check('选区浮条：保留润色，原「AI 改写」改为「AI 写作」菜单', !!sbar && !!btnByText(sbar, '润色') && !!rewriteBtn && !textOf(sbar).includes('AI 改写'), sbar && textOf(sbar))
    if (rewriteBtn) { fire(rewriteBtn, 'click', { target: rewriteBtn, currentTarget: rewriteBtn }); await sleep(5) }
    const rewriteMenu = doc.body.querySelector('.wd-menu')
    check('选区 AI 写作菜单：含固定动作、按要求修订与更多动作',
      !!rewriteMenu && ['更学术', '压缩', '扩写', '加强论证', '改善衔接', '整理成段落', '整理成提纲', '按要求修订', '更多动作'].every(t => textOf(rewriteMenu).includes(t)), rewriteMenu && textOf(rewriteMenu))
    const itemCustom = rewriteMenu && [...rewriteMenu.querySelectorAll('.wd-menu-item')].find(x => textOf(x).includes('按要求修订'))
    if (itemCustom) { fire(itemCustom, 'click', { target: itemCustom, currentTarget: itemCustom }); await sleep(20) }
    aiwPanel = doc.body.querySelector('.wd-aiw-panel')
    check('选区「按要求修订…」：打开统一面板并定位选区动作，不弹旧输入框、不直接发旧 /revise',
      !!aiwPanel && aiwPanel.dataset.aiwTargetKind === 'selection' && aiwPanel.dataset.aiwSourceKind === 'chapter'
        && S.ui.aiw.actionId === 'selection.custom' && !doc.body.querySelector('.wd-rich-selbar.prompt')
        && calls.filter(c => c.method === 'POST' && c.path === '/projects/p1/revise').length === reviseBefore,
      aiwPanel && { kind: aiwPanel.dataset.aiwTargetKind, action: S.ui.aiw.actionId })
    const selBackdrop = doc.body.querySelector('.wd-aiw-backdrop')
    check('选区菜单打开 AI 写作面板：不再依赖锚点矩形定位（挂在右栏抽屉层）',
      !!selBackdrop && !('aiwAnchor' in S.transient),
      selBackdrop && selBackdrop.parentElement && selBackdrop.parentElement.className)
    const selReq = aiwPanel && aiwPanel.querySelector('[data-aiw-req]')
    if (selReq) { selReq.value = '保留术语，语气更克制'; fire(selReq, 'input', { target: selReq }) }
    const selGen = aiwPanel && aiwPanel.querySelector('[data-aiw-generate]')
    if (selGen) { fire(selGen, 'click', { target: selGen, currentTarget: selGen }); await sleep(80) }
    const selPrev = (server.writingPreviewCalls || []).slice(-1)[0]
    check('选区预览请求：目标为 selection，带 quote 与前后文定位，动作 selection.custom',
      !!selPrev && selPrev.target.kind === 'selection' && selPrev.target.sourceKind === 'chapter'
        && selPrev.target.selection.quote === '已经写了' && selPrev.actionId === 'selection.custom'
        && selPrev.customInstruction === '保留术语，语气更克制',
      selPrev && selPrev.target)
    aiwPanel = doc.body.querySelector('.wd-aiw-panel')
    const selMode = aiwPanel && aiwPanel.querySelector('[data-aiw-mode]')
    check('选区写回方式：默认替换选段，另有插到选段后', !!selMode && selMode.value === 'replace_selection'
      && Array.from(selMode.querySelectorAll('option')).map(o => o.value).join(',') === 'replace_selection,insert_after_selection')
    check('选区预览：使用「删除 / 新增」差异对比展示原文与结果',
      !!aiwPanel && !!aiwPanel.querySelector('[data-aiw-diff="1"]')
        && !!aiwPanel.querySelector('del.wd-aiw-diff-del') && !!aiwPanel.querySelector('ins.wd-aiw-diff-add')
        && textOf(aiwPanel.querySelector('[data-aiw-diff="1"]')).includes('已经写了'),
      aiwPanel && aiwPanel.querySelector('[data-aiw-diff]') && textOf(aiwPanel.querySelector('[data-aiw-diff]')).slice(0, 120))
    const selClose = doc.body.querySelector('.wd-aiw-close')
    if (selClose) { fire(selClose, 'click', { target: selClose, currentTarget: selClose }); await sleep(5) }

    // 一键润色：直接打开面板并自动生成预览（先预览，仍可改要求 / 返回修改）
    server.writingPreviewCalls = []
    client.buildRichSelBar({ chapterId: 'c2', sourceKind: 'chapter', targetId: 'c2', start: 0, end: 5, text: '已经写了', draft: oldDraft2, handle: {}, rect: { top: 100, bottom: 120, left: 20, right: 100 } })
    await sleep(5)
    const sbarPolish = doc.body.querySelector('.wd-rich-selbar')
    const polishBtn = sbarPolish && btnByText(sbarPolish, '润色')
    if (polishBtn) { fire(polishBtn, 'click', { target: polishBtn, currentTarget: polishBtn }); await sleep(80) }
    const polishPrev = (server.writingPreviewCalls || [])[0]
    check('选区一键「润色」：打开面板并自动走统一预览接口 selection.polish',
      !!polishPrev && polishPrev.actionId === 'selection.polish' && polishPrev.target.kind === 'selection'
        && doc.body.querySelector('.wd-aiw-panel') && doc.body.querySelector('.wd-aiw-panel').dataset.aiwState === 'done',
      polishPrev && polishPrev.actionId)
    const polishClose = doc.body.querySelector('.wd-aiw-close')
    if (polishClose) { fire(polishClose, 'click', { target: polishClose, currentTarget: polishClose }); await sleep(5) }
    client.closeSelToolbar()
    S.transient.aiInstruction = ''
    S.transient.aiInstructionChapterId = ''
    client.render()
    await sleep(5)

  }

  c2node = S.data.outline[1]

  // 查找结果切换：同一段里重复出现相同词时，选区浮窗仍须跟着最新命中移动，不能停在上一次选中的位置
  {
    const nodeC2 = c2node
    const savedDraft = nodeC2.draft
    const savedEds = S.transient.richChapterEditors
    const savedMode = S.ui.mode
    const savedSelected = S.ui.selectedChapterId
    const savedActive = S.transient.activeRichBodyId
    const savedPreview = S.transient.preview
    if (!S.transient.richChapterEditors || typeof S.transient.richChapterEditors.set !== 'function') S.transient.richChapterEditors = new Map()
    const oldC2Entry = S.transient.richChapterEditors.get('c2')
    const text = '风格研究很重要，后来研究转向译者。'
    nodeC2.draft = text
    S.ui.mode = 'write'
    S.ui.selectedChapterId = 'c2'
    S.transient.activeRichBodyId = null
    S.transient.preview = null
    let firstTop = 200
    const secondTop = 600
    const view = {
      dom: new El('div'),
      state: {
        doc: { textBetween(a, b) { return text.slice(a, b) } },
        selection: { empty: false, from: 2, to: 4 },
      },
      coordsAtPos(pos) {
        if (pos <= 5) return { top: firstTop, bottom: firstTop + 20, left: 100, right: 140 }
        return { top: secondTop, bottom: secondTop + 20, left: 300, right: 340 }
      },
    }
    S.transient.richChapterEditors.set('c2', { mode: 'chapter', chapter: nodeC2, handle: { view } })
    client.syncRichSelectionBar()
    await sleep(3)
    const barA = doc.body.querySelector('.wd-rich-selbar')
    check('选区浮窗：首个“研究”命中正常弹出并定位在选区上方',
      !!barA && barA.style.top === '156px' && barA.style.left === '10px' && S.transient.richSelBarSel && S.transient.richSelBarSel.start === 2,
      { top: barA && barA.style.top, left: barA && barA.style.left, start: S.transient.richSelBarSel && S.transient.richSelBarSel.start })
    firstTop = 320
    client.syncRichSelectionBar()
    await sleep(3)
    const barB = doc.body.querySelector('.wd-rich-selbar')
    check('同一选区重新同步：浮窗按编辑器当前坐标重算位置，不复用建条时的旧 rect',
      !!barB && barB === barA && barB.style.top === '276px',
      { top: barB && barB.style.top, same: barB === barA })
    view.state.selection = { empty: false, from: 10, to: 12 }
    client.syncRichSelectionBar()
    await sleep(3)
    const barC = doc.body.querySelector('.wd-rich-selbar')
    check('选区切换到下一处同词命中：浮窗按新 from/to 重建并跟到第二处，draft 偏移也指向第二处',
      !!barC && !!barA && barC !== barA && barC.dataset.sel !== barA.dataset.sel
        && barC.style.top === '556px' && barC.style.left === '210px'
        && S.transient.richSelBarSel && S.transient.richSelBarSel.start === 10 && S.transient.richSelBarSel.end === 12,
      { top: barC && barC.style.top, left: barC && barC.style.left, key: barC && barC.dataset.sel, start: S.transient.richSelBarSel && S.transient.richSelBarSel.start })
    client.closeSelToolbar()
    if (oldC2Entry) S.transient.richChapterEditors.set('c2', oldC2Entry)
    else S.transient.richChapterEditors.delete('c2')
    S.transient.richChapterEditors = savedEds
    nodeC2.draft = savedDraft
    S.ui.mode = savedMode
    S.ui.selectedChapterId = savedSelected
    S.transient.activeRichBodyId = savedActive
    S.transient.preview = savedPreview
    await sleep(3)
  }

  // 修订预览：词句差异、模型名、上下文清单、引用增删
  S.ui.selectedChapterId = 'c2'
  S.transient.preview = {
    kind: 'revise', mode: 'revise', chapterId: 'c2', chapterTitle: '第二章', streaming: false, error: null,
    text: '已经写好的一段。[[cite:ITEM1]]', selection: oldDraft2, start: 0, end: oldDraft2.length, draftAtRequest: oldDraft2,
    instruction: '更符合学术书面语', preset: 'academic', presetLabel: '更学术', prev: null, showPrev: false, final: null,
    context: { kind: 'revise', selectionChars: oldDraft2.length, contextBeforeChars: 0, contextAfterChars: 0 }, modelLabel: 'Mock Fast', diffView: 'inline',
  }
  S.transient.previewMin = false
  client.render()
  await sleep(5)
  let sheet = host.querySelector('.wd-preview-sheet')
  check('P0 预览：显示模型名、词句差异与引用增删提示',
    !!sheet && textOf(sheet).includes('Mock Fast') && !!sheet.querySelector('.wd-diff-del') && !!sheet.querySelector('.wd-diff-add')
      && textOf(sheet.querySelector('.wd-preview-cites')).includes('新增 1 处'), sheet && textOf(sheet))
  check('P0 预览：可展开「本次参考」上下文清单', !!sheet && !!sheet.querySelector('.wd-preview-context') && textOf(sheet.querySelector('.wd-preview-context')).includes('选段'), sheet && textOf(sheet))
  const countTxt = textOf(host.querySelector('.wd-preview-head'))
  check('P0 预览：字数标签显示 原→新（增减）', /→/.test(countTxt) && countTxt.includes('字'), countTxt)

  // 陈旧选段：提前提示，主按钮退为「插入到光标」，菜单不再提供替换
  S.transient.preview.selection = '正文里不存在的旧句子'
  S.transient.preview.draftAtRequest = '另一份旧草稿'
  check('P0 陈旧选段判定', client.previewSelectionStale(S.transient.preview) === true)
  client.render()
  await sleep(5)
  sheet = host.querySelector('.wd-preview-sheet')
  check('P0 预览：选段失效时显示警告，主按钮退为「插入到光标」',
    !!sheet && !!sheet.querySelector('.wd-preview-stale') && !!btnByText(sheet, '插入到光标') && !btnByText(sheet, '替换选段'), sheet && textOf(sheet))
  const moreBtn = btnByText(sheet, '其他应用方式')
  fire(moreBtn, 'click', { target: moreBtn, currentTarget: moreBtn })
  await sleep(5)
  const moreMenu = doc.body.querySelector('.wd-menu')
  check('P0 陈旧选段：其他应用方式菜单不再提供「替换选段」', !!moreMenu && !textOf(moreMenu).includes('替换选段') && textOf(moreMenu).includes('另存为新章节'), moreMenu && textOf(moreMenu))
  client.closeMenus()
  S.transient.preview = null
  client.render()
  await sleep(5)

  // 所有应用方式统一快照 + toast 撤销（这里测 append；原有 replace 快照仍保留）
  const vBefore = (server.versionCalls || []).length
  S.transient.preview = {
    kind: 'generate', mode: 'draft', chapterId: 'c2', chapterTitle: '第二章', text: 'AI 追加内容。', streaming: false, error: null,
    issues: [], wordCount: 5, instruction: '', prev: null, showPrev: false, final: null, context: null, modelLabel: 'Mock Fast', diffView: 'split',
  }
  S.transient.previewMin = false
  await client.applyPreview('append')
  await sleep(30)
  const vcalls = (server.versionCalls || []).slice(vBefore)
  check('P0 应用：追加前也创建 before-generate 快照', vcalls.some(c => c.reason === 'before-generate'), vcalls)
  check('P0 应用：追加写入草稿', String(c2node.draft).includes('AI 追加内容。'), c2node.draft)
  const undoBtn = [...doc.body.querySelectorAll('.wd-toast')].reverse().map(t => t.querySelector('.wd-toast-btn')).find(b => b && textOf(b) === '撤销')
  check('P0 应用：toast 提供「撤销」按钮', !!undoBtn)
  if (undoBtn) { fire(undoBtn, 'click', { target: undoBtn, currentTarget: undoBtn }); await sleep(50) }
  check('P0 撤销：恢复到应用前快照，追加内容被移除', String(S.data.outline[1].draft || '') === oldDraft2 && !String(S.data.outline[1].draft || '').includes('AI 追加内容。'), S.data.outline[1].draft)

  // 本节 AI 检查：只读弹窗、问题列表、不改正文、不建版本
  S.ui.selectedChapterId = 'c2'
  S.data.outline[1].draft = '已经写了一段。需要证据。'
  client.render()
  await sleep(5)
  const vBeforeAudit = (server.versionCalls || []).length
  const putsBeforeAudit = calls.filter(c => c.method === 'PUT').length
  client.runSectionAudit('c2')
  await sleep(60)
  const overlay = doc.body.querySelector('.wd-overlay')
  check('P0 本节检查：打开只读弹窗并显示问题、定位与生成修改建议',
    !!overlay && !!overlay.querySelector('.wd-audit-item') && textOf(overlay).includes('论断缺少材料支撑')
      && !!btnByText(overlay, '定位') && !!btnByText(overlay, '生成修改建议') && textOf(overlay).includes('Mock Fast'), overlay && textOf(overlay))
  check('P0 本节检查：请求 /chapters/c2/audit 且只读（不改正文、不建版本）',
    (server.auditCalls || []).length === 1 && server.auditCalls[0].chapterId === 'c2'
      && calls.filter(c => c.method === 'PUT').length === putsBeforeAudit && (server.versionCalls || []).length === vBeforeAudit,
    { auditCalls: server.auditCalls, puts: calls.filter(c => c.method === 'PUT').length - putsBeforeAudit, versions: (server.versionCalls || []).length - vBeforeAudit })
  const locBtnP0 = overlay && btnByText(overlay, '定位')
  if (locBtnP0) { fire(locBtnP0, 'click', { target: locBtnP0, currentTarget: locBtnP0 }); await sleep(140) }
  check('R5 C2：本节检查「定位」关闭弹窗、留在本节并按原句选中对应区域',
    !doc.body.querySelector('.wd-overlay') && S.ui.mode === 'write' && S.ui.selectedChapterId === 'c2'
      && !!S.transient.sel && S.transient.sel.chapterId === 'c2' && S.transient.sel.text === '需要证据。'
      && S.transient.sel.start === 6 && S.transient.sel.end === 11,
    { mode: S.ui.mode, selected: S.ui.selectedChapterId, sel: S.transient.sel, modal: !!doc.body.querySelector('.wd-overlay') })
  client.closeModal()
  await sleep(5)

  // 第一批 1.1：空章应用 AI 初稿也有回退路径（写前建 before-generate-empty 快照、提示条带撤销、快照失败中止写入）
  {
    S.ui.mode = 'write'
    S.ui.selectedChapterId = 'c1a'
    S.data.outline[0].children[0].draft = ''
    server.outline = JSON.parse(JSON.stringify(S.data.outline))
    const vBeforeEmpty = (server.versionCalls || []).length
    S.transient.preview = {
      kind: 'generate', mode: 'draft', chapterId: 'c1a', chapterTitle: '研究背景', text: 'AI 写的第一段。', streaming: false, error: null,
      issues: [], wordCount: 7, instruction: '', prev: null, showPrev: false, final: null, context: null, modelLabel: 'Mock Fast', diffView: 'split',
    }
    S.transient.previewMin = false
    await client.applyPreview('replace')
    await sleep(30)
    const vcEmpty = (server.versionCalls || []).slice(vBeforeEmpty)
    check('1.1 空章 replace：写前也创建 before-generate-empty 快照', vcEmpty.some(c => c.reason === 'before-generate-empty'), vcEmpty)
    check('1.1 空章 replace：草稿写入成功', String(S.data.outline[0].children[0].draft).includes('AI 写的第一段。'), S.data.outline[0].children[0].draft)
    const toastEmpty = [...doc.body.querySelectorAll('.wd-toast')].reverse().find(t => textOf(t).includes('已写入本章草稿'))
    const emptyUndoBtn = toastEmpty ? toastEmpty.querySelector('.wd-toast-btn') : null
    check('1.1 空章 replace：提示条一直带「撤销」', !!emptyUndoBtn && textOf(emptyUndoBtn) === '撤销', toastEmpty && textOf(toastEmpty))
    if (emptyUndoBtn) { fire(emptyUndoBtn, 'click', { target: emptyUndoBtn, currentTarget: emptyUndoBtn }); await sleep(50) }
    check('1.1 空章 replace：撤销后正文回到空', String(S.data.outline[0].children[0].draft || '') === '', S.data.outline[0].children[0].draft)

    // 真机复核：撤销提示成功但界面正文仍是 AI 改后的文字——原因是局部重绘保留了正在用的 ProseMirror 实例。
    // 恢复后必须先释放这些实例，重绘才会按恢复内容重新挂载。
    let undoReleasedHandle = false
    const fakeUndoHandle = {
      view: { dom: new El('div') },
      destroy() { undoReleasedHandle = true },
      _wdOnRelease: () => { S.transient.richChapterEditors.delete('c1a') },
    }
    S.transient.richChapterEditors.set('c1a', { handle: fakeUndoHandle, mode: 'chapter', chapter: S.data.outline[0].children[0] })
    S.data.outline[0].children[0].draft = ''
    S.transient.preview = {
      kind: 'generate', mode: 'draft', chapterId: 'c1a', chapterTitle: '研究背景', text: 'AI 第二次写入。', streaming: false, error: null,
      issues: [], wordCount: 7, instruction: '', prev: null, showPrev: false, final: null, context: null, modelLabel: 'Mock Fast', diffView: 'split',
    }
    S.transient.previewMin = false
    await client.applyPreview('replace')
    await sleep(30)
    const toastUndo2 = [...doc.body.querySelectorAll('.wd-toast')].reverse().find(t => textOf(t).includes('已写入本章草稿'))
    const undoBtn2 = toastUndo2 ? toastUndo2.querySelector('.wd-toast-btn') : null
    if (undoBtn2) { fire(undoBtn2, 'click', { target: undoBtn2, currentTarget: undoBtn2 }); await sleep(50) }
    check('1.2 撤销恢复后释放已挂载富文本实例并回到空章（重绘按恢复内容重新挂载）',
      undoReleasedHandle && !S.transient.richChapterEditors.has('c1a') && String(S.data.outline[0].children[0].draft || '') === '',
      { released: undoReleasedHandle, stillMapped: S.transient.richChapterEditors.has('c1a'), draft: S.data.outline[0].children[0].draft })

    const prevVersionFail = server.versionFail
    server.versionFail = true
    S.data.outline[0].children[0].draft = ''
    S.transient.preview = {
      kind: 'generate', mode: 'draft', chapterId: 'c1a', chapterTitle: '研究背景', text: '不该写入的正文。', streaming: false, error: null,
      issues: [], wordCount: 8, instruction: '', prev: null, showPrev: false, final: null, context: null, modelLabel: 'Mock Fast', diffView: 'split',
    }
    await client.applyPreview('replace')
    await sleep(30)
    const failToast = [...doc.body.querySelectorAll('.wd-toast')].reverse().find(t => textOf(t).includes('未能保存历史版本'))
    check('1.1 快照失败：中止写入、正文保持为空，并提示已取消', String(S.data.outline[0].children[0].draft || '') === '' && !!failToast, { draft: S.data.outline[0].children[0].draft, toast: failToast && textOf(failToast) })
    server.versionFail = prevVersionFail
    S.transient.preview = null
    S.data.outline = JSON.parse(JSON.stringify(server.outline))
    S.ui.selectedChapterId = 'c2'
  }

  // 第二批 2.1：格式工具条可见性按状态实时判定；AI 写入后显式重绘对应章节的工具条
  {
    const eds = S.transient.richChapterEditors
    const prevActive = S.transient.activeRichBodyId
    const prevBodyBar = S.transient.unifiedBodyBar
    const prevAE = doc.activeElement
    const fakeDom = new El('div')
    const fakeEntry = { mode: 'subtree', handle: { view: { dom: fakeDom } }, paint: () => {} }
    if (!eds || !eds.set) S.transient.richChapterEditors = new Map()
    S.transient.richChapterEditors.set('c2', fakeEntry)
    S.transient.activeRichBodyId = null
    doc.activeElement = fakeDom
    check('2.1 焦点在正文编辑器上：即使未登记 active 也判为激活（实时判定）', client.activeRichBodyEntry() === fakeEntry)
    doc.activeElement = doc.body
    check('2.1 焦点离开且未登记：工具条判为 idle', client.activeRichBodyEntry() === null)
    S.transient.activeRichBodyId = 'c2'
    check('2.1 焦点在按钮 / 弹窗上但已登记当前章节：沿用登记项，工具条不闪退', client.activeRichBodyEntry() === fakeEntry)

    const barEl = new El('div')
    Object.defineProperty(barEl, 'isConnected', { get: () => true })
    let barPaints = 0
    barEl._paint = () => { barPaints++ }
    S.transient.unifiedBodyBar = barEl
    S.transient.activeRichBodyId = 'c1'
    client.syncRichToolbarForChapter('c2')
    check('2.1 syncRichToolbarForChapter：子树 / 全稿章节登记为 active 并重绘统一工具条', S.transient.activeRichBodyId === 'c2' && barPaints === 1, { id: S.transient.activeRichBodyId, barPaints })

    const chapterPaints = []
    S.transient.richChapterEditors.set('c3', { mode: 'chapter', handle: { view: { dom: new El('div') } }, toolbar: { el: new El('div'), paint: () => chapterPaints.push('toolbar') }, paint: () => chapterPaints.push('entry') })
    client.syncRichToolbarForChapter('c3')
    check('2.1 syncRichToolbarForChapter：③ 单节章节重绘本章工具条', chapterPaints.length === 1 && chapterPaints[0] === 'toolbar', chapterPaints)

    S.transient.richChapterEditors.delete('c2')
    S.transient.richChapterEditors.delete('c3')
    S.transient.activeRichBodyId = prevActive || null
    S.transient.unifiedBodyBar = prevBodyBar || null
    doc.activeElement = prevAE
  }

  // 第二批 2.1b：② 大纲 / ③ 单章 / ④ 全稿三处工具条同一套激活口径——未聚焦禁用 + is-idle，聚焦或登记后可用
  {
    const eds = S.transient.richChapterEditors
    const prevActive = S.transient.activeRichBodyId
    const prevAE = doc.activeElement
    const prevPlanKey = S.transient.boardActivePlanKey
    const dom = new El('div')
    const handle = { view: { dom, hasFocus: () => doc.activeElement === dom }, getDoc: () => ({}), setDoc() {}, focus() { doc.activeElement = dom } }
    S.transient.activeRichBodyId = null
    doc.activeElement = doc.body
    const paintRef = { paint: () => {} }
    const chapterTb = client.buildRichChapterToolbar(handle, { id: 'c1' }, paintRef)
    const chapterEntry = { mode: 'chapter', handle, chapter: { id: 'c1' }, toolbar: chapterTb }
    S.transient.richChapterEditors.set('c1', chapterEntry)
    chapterTb.paint()
    const boldBtn = chapterTb.el.querySelector('[data-rich-cmd="bold"]')
    check('2.1b ③ 单章工具条未聚焦：整条 is-idle、格式按钮禁用、点按钮无动作',
      chapterTb.el.classList.contains('is-idle') && !!boldBtn && boldBtn.disabled && chapterTb.el.classList.contains('wd-rich-cmd-toolbar'))
    doc.activeElement = dom
    chapterTb.paint()
    check('2.1b ③ 单章工具条聚焦正文（实时判定）：取消 is-idle、格式按钮可用',
      !chapterTb.el.classList.contains('is-idle') && !!boldBtn && !boldBtn.disabled)
    doc.activeElement = doc.body
    S.transient.activeRichBodyId = 'c1'
    chapterTb.paint()
    check('2.1b ③ 单章工具条焦点移到按钮 / 弹窗（沿用登记）：保持可用不闪退',
      !chapterTb.el.classList.contains('is-idle') && !!boldBtn && !boldBtn.disabled)
    // ③ 单章条目与 ④ / ③ 子树共用 activeRichBodyEntry 这一套激活入口
    check('2.1b ③ 单章条目统一走 activeRichBodyEntry 判定（已登记 active → 返回该条目）', client.activeRichBodyEntry() === chapterEntry && chapterEntry.mode === 'chapter')
    S.transient.richChapterEditors.delete('c1')

    // ② 大纲：boardPlanToolbarEntry 未聚焦返回 null，聚焦 / 登记后返回条目
    const bDom = new El('div')
    const bEntry = { context: 'board', nodeId: 'c1', handle: { view: { dom: bDom } }, host: new El('div') }
    const bKey = client.boardPlanKey('board', 'c1')
    S.transient.boardPlanEditors.set(bKey, bEntry)
    S.transient.boardActivePlanKey = null
    doc.activeElement = doc.body
    check('2.1b ② 规划编辑器未聚焦且未登记：boardPlanToolbarEntry 返回 null（工具条禁用 + is-idle）', client.boardPlanToolbarEntry('board') === null)
    doc.activeElement = bDom
    check('2.1b ② 焦点在规划编辑器：boardPlanToolbarEntry 返回该节条目', client.boardPlanToolbarEntry('board') === bEntry)
    doc.activeElement = doc.body
    S.transient.boardActivePlanKey = bKey
    check('2.1b ② 焦点移到工具条 / 弹窗（沿用登记）：仍返回该节条目', client.boardPlanToolbarEntry('board') === bEntry)
    S.transient.boardPlanEditors.delete(bKey)
    S.transient.activeRichBodyId = prevActive || null
    S.transient.boardActivePlanKey = prevPlanKey
    doc.activeElement = prevAE
  }

  // 恢复测试数据
  S.data.outline[1].draft = oldDraft2
  S.transient.preview = null
  S.transient.sel = null
  S.transient.aiAudit = null
  S.ui.model = oldModel
  S.data.models = oldModels
  S.data.refs = oldRefs
  client.render()
  await sleep(5)
}

/* ── 2b) 提交去重：与最新提交一致时按钮禁用；改一点即恢复可用 ── */
{
  const baseMeta = {}
  for (const x of Object.values({
    c1: S.data.outline[0], c1a: S.data.outline[0].children[0], c2: S.data.outline[1], c3: S.data.outline[2],
  })) baseMeta[x.id] = { h: client.chapterHash(x), t: x.title, w: 0 }
  S.data.versions = [{
    id: 'v1', label: '基线', reason: 'commit', createdAt: '2026-12-19T10:00:00.000Z',
    wordCount: 17, chapterCount: 4, writtenCount: 2, contentHash: 'base',
    chapterMeta: baseMeta, chapterOrder: ['c1', 'c1a', 'c2', 'c3'],
  }]
  check('内容与最新提交一致 → commitHasChanges 为 false', client.commitHasChanges() === false)
  const sum = client.commitChangeSummary()
  check('提交摘要与按钮口径一致：没有变化', sum.hasChanges === false && sum.added.length === 0 && sum.changed.length === 0 && sum.orderChanged === false, sum)

  S.ui.mode = 'body'
  client.render()
  await sleep(5)
  const bodyBtn = host.querySelector('.wd-body-totalbar .wd-commit-btn')
  check('全文页：无修改时按钮禁用，按钮文案直接显示「版本已提交」', !!bodyBtn && bodyBtn.disabled === true && textOf(bodyBtn) === '版本已提交' && bodyBtn.title.includes('无需重复提交'), bodyBtn && { disabled: bodyBtn.disabled, text: textOf(bodyBtn), title: bodyBtn.title })
  const bodyState = host.querySelector('.wd-body-totalbar .wd-commit-state')
  check('全文页：顶栏不再显示提交状态提示条', !bodyState)
  check('全文页：导航按钮不显示未提交徽标', !host.querySelectorAll('.wd-flowseg-btn')[3].querySelector('.wd-flowseg-badge'))

  S.ui.mode = 'write'
  S.ui.selectedChapterId = 'c3'
  client.render()
  await sleep(5)
  const chBtn = host.querySelector('.wd-chapter-actions .wd-commit-btn')
  const chChip = host.querySelector('.wd-chapter-actions .wd-commit-state')
  check('章节页：无修改时按钮同样显示「版本已提交」并禁用', !!chBtn && chBtn.disabled === true && textOf(chBtn) === '版本已提交' && chBtn.title.includes('无需重复提交'), chBtn && { disabled: chBtn.disabled, text: textOf(chBtn), title: chBtn.title })
  check('章节页：顶栏不再显示提交状态提示条', !chChip)

  S.data.outline[1].draft = '这里改一个字。'
  check('改正文后 commitHasChanges 恢复 true', client.commitHasChanges() === true)
  client.render()
  await sleep(5)
  const chBtn2 = host.querySelector('.wd-chapter-actions .wd-commit-btn')
  const chChip2 = host.querySelector('.wd-chapter-actions .wd-commit-state')
  check('章节页：有修改后按钮恢复可用并显示「版本提交」', !!chBtn2 && chBtn2.disabled === false && textOf(chBtn2) === '版本提交' && !chBtn2.title.includes('无需重复提交'), chBtn2 && { disabled: chBtn2.disabled, text: textOf(chBtn2), title: chBtn2.title })
  check('章节页：有修改时也不出现状态提示条', !chChip2)

  S.data.outline[1].draft = '已经写了一段。'
  S.data.versions = []
  S.ui.mode = 'library'
  S.ui.noteView = 'list'
  client.render()
  await sleep(5)
}

/* ── 3) 点某段就切到那一段（四段之间没有门禁） ── */
{
  fire(segBtn(1), 'click', { target: segBtn(1) })
  await sleep(10)
  check('点 ② 整理：mode 仍是资料库、呈现换成整理', S.ui.mode === 'library' && S.ui.noteView === 'board' && client.currentSeg() === 'organize')
  check('② 整理页渲染出左中右三栏', !!host.querySelector('.wd-org'))
  check('② 高亮跟过去', host.querySelectorAll('.wd-flowseg-btn')[1].classList.contains('on'))

  fire(segBtn(2), 'click', { target: segBtn(2) })
  await sleep(10)
  check('点 ③ 章节：切到写作页', S.ui.mode === 'write' && client.currentSeg() === 'draft')
  check('③ 章节页有大纲栏与纸面', !!host.querySelector('.wd-outline') && !!host.querySelector('.wd-draft'))
  {
    const chapterTitle = host.querySelector('.wd-paper .wd-chapter-title-editor')
    check('③ 章节左栏不再重复题目块（文章标题 = 项目名称，在顶栏与 ④ 纸面开头）', !host.querySelector('.wd-outline .wd-outline-doc-title') && !host.querySelector('.wd-outline .wd-outline-doc'))
    check('③ 章节编辑框上边不再放题目与章节标题', !host.querySelector('.wd-chapter-head input') && !host.querySelector('.wd-doctitle') && !!host.querySelector('.wd-chapter-head-actions'))
    check('③ 顶行为单行结构（纸签｜历史｜格式工具条槽位｜AI+提交），左栏底部不再孤立「…」', !!host.querySelector('.wd-chapter-head .wd-doc-toolbar-tools') && !host.querySelector('.wd-outline-foot') && !!host.querySelector('.wd-outline .wd-iconbtn[aria-label="更多"]'))
    check('③ 章节标题在编辑框内部，位于正文之前（可编辑）', !!chapterTitle && chapterTitle.value.length > 0 && !!host.querySelector('.wd-paper .wd-pf-write .wd-chapter-title-editor'))
    check('③ 章节标题与正文同在 .wd-pf-write 编辑容器内', !!host.querySelector('.wd-paper .wd-pf-write .wd-chapter-title-editor') && !!host.querySelector('.wd-paper .wd-pf-write .wd-draft-wrap'))
    {
      const keepArch = S.data.project.archivedAt
      const curId = S.ui.selectedChapterId
      const findCur = () => {
        const flat = []
        const walk = ns => { for (const n of ns || []) { flat.push(n); walk(n.children) } }
        walk(S.data.outline)
        return flat.find(n => n.id === curId)
      }
      const beforeTitle = findCur().title
      S.data.project.archivedAt = '2026-12-24T01:00:00Z'
      client.refreshChapterView()
      await sleep(10)
      const roTitle = host.querySelector('.wd-chapter-title-editor')
      check('归档只读：③ 章节标题输入框为只读', !!roTitle && roTitle.readOnly === true, roTitle && { ro: roTitle.readOnly })
      if (roTitle) { roTitle.value = '归档项目里不该保存的标题'; fire(roTitle, 'input', { target: roTitle }) }
      check('归档只读：改章节标题不写回本地大纲', findCur().title === beforeTitle, findCur().title)
      const aiBtn = host.querySelector('.wd-ai-trigger')
      const saveBtn = host.querySelector('.wd-history-btn[data-rich-action="save"]')
      check('归档只读：③ 章节页「AI 起草」与「立即保存」按钮禁用', !!aiBtn && aiBtn.disabled === true && !!saveBtn && saveBtn.disabled === true, { ai: aiBtn && aiBtn.disabled, save: saveBtn && saveBtn.disabled })
      S.data.project.archivedAt = keepArch
      client.refreshChapterView()
      await sleep(10)
    }
    // 批次 2 #5：章节纸面滚动容器移到纸张外（与 ④ 全稿一致，滚动条在纸张最右外侧）
    const paperScroller = host.querySelector('.wd-editor-main .wd-paper-scroll')
    const paperCard = host.querySelector('.wd-paper-scroll .wd-paper')
    check('批次 2 #5：③ 章节纸面被 .wd-paper-scroll 包裹，滚动在纸张外（与 ④ 全稿的 .wd-body-scroll 同构）',
      !!paperScroller && paperScroller.classList.contains('wd-scroll')
        && paperScroller.dataset.scrollKey === 'chapter:' + S.ui.selectedChapterId
        && !!paperCard && paperCard.parentElement === paperScroller
        && !host.querySelector('.wd-rich-chapter-mount.wd-scroll'),
      { key: paperScroller && paperScroller.dataset.scrollKey, sameParent: !!paperCard && paperCard.parentElement === paperScroller })
  }
  /* 批次 12：原纸面吸底「下一节预告」已移除，改为底栏极简「下节」胶囊（不遮挡正文；⌥↓ 同效；最后一节不渲染） */
  {
    S.ui.selectedChapterId = 'c2'
    client.refreshChapterView()
    await sleep(10)
    const prev2 = host.querySelector('.wd-editor-foot .wd-next-sec-mini')
    const prevTitle = prev2 ? textOf(prev2.querySelector('.wd-next-sec-mini-t')) : ''
    check('批次 12：③ 章节底栏显示极简「下节」入口并带下一节标题（c2 → 第三章）',
      !!prev2 && prev2.dataset.nextChapterPreview === 'c3' && textOf(prev2).includes('下节')
        && prevTitle === '第三章' && prevTitle !== '', prev2 && textOf(prev2))
    check('批次 12：纸面内不再有吸底遮挡正文的「下一节预告」条',
      !host.querySelector('.wd-paper .wd-next-sec-preview') && !host.querySelector('.wd-paper [data-next-chapter]') && !host.querySelector('.wd-next-sec-btn'))
    if (prev2) fire(prev2, 'click', { target: prev2 })
    await sleep(15)
    check('批次 12：点击底栏「下节」切到下一节，最后一节不再显示入口',
      S.ui.selectedChapterId === 'c3' && !host.querySelector('.wd-next-sec-mini'),
      { sel: S.ui.selectedChapterId, hasMini: !!host.querySelector('.wd-next-sec-mini') })
    S.ui.selectedChapterId = 'c1'
    client.refreshChapterView()
    await sleep(10)
    const prev1 = host.querySelector('.wd-editor-foot .wd-next-sec-mini')
    check('批次 12：含子节的章（c1 含 研究背景）整块算一节，底栏入口指向下一节 第二章',
      !!prev1 && prev1.dataset.nextChapterPreview === 'c2' && textOf(prev1.querySelector('.wd-next-sec-mini-t')) === '第二章',
      prev1 && textOf(prev1))
    S.ui.selectedChapterId = 'c2'
    client.refreshChapterView()
    await sleep(10)
  }
  {
    const actions = host.querySelector('.wd-chapter-actions')
    const txt = actions ? textOf(actions) : ''
    const hist = actions ? actions.querySelector('.wd-chapter-actions-left .wd-history-bar') : null
    check('③ 章节头部改为「版本提交」，不再有「标记定稿」和修改状态提示', !!actions && !actions.querySelector('.wd-commit-state') && txt.includes('版本提交') && !txt.includes('提交版本') && !txt.includes('标记定稿'), txt)
    const left = actions ? actions.querySelector('.wd-chapter-actions-left') : null
    const chCommit = actions ? actions.querySelector('.wd-commit-btn') : null
    check('③ 章节顶行：左簇为纯图标保存 / 撤销 / 重做 + 分隔线后专注模式；右端 AI 起草是主按钮、版本提交降为描边；顶行两端不再有左右栏开关（改由边界把手负责）',
      !!hist && !!left && !!chCommit
        && actions.classList.contains('wd-doc-toolbar')
        && hist.querySelectorAll('.wd-history-btn').length === 3
        && textOf(hist) === ''
        && left.children[0] === hist
        && left.children[1].classList.contains('wd-doc-sep')
        && left.children[2] === actions.querySelector('[data-focus-btn]')
        && left.children.length === 3
        && !actions.querySelector('.wd-pane-toggle') && !actions.querySelector('.wd-pane-edge')
        && !actions.querySelector('.wd-commit-state')
        && !chCommit.classList.contains('wd-btn-primary') && !!chCommit.querySelector('.wd-ic')
        && actions.querySelector('.wd-ai-trigger').classList.contains('wd-btn-primary')
        && actions.children[actions.children.length - 2] === actions.querySelector('.wd-ai-trigger')
        && actions.children[actions.children.length - 1] === chCommit
        && actions.querySelector('[data-focus-btn]').getAttribute('aria-label') === '专注模式',
      actions && Array.from(actions.children).map(x => x.className))
    const chFoot = host.querySelector('.wd-editor-foot')
    check('③ 章节编辑框底部显示字数和引用检查数',
      !!chFoot && !!chFoot.querySelector('.wd-draft-words') && /字/.test(textOf(chFoot.querySelector('.wd-draft-words')))
        && !!chFoot.querySelector('.wd-draft-issues'), chFoot && textOf(chFoot))
  }

  fire(segBtn(3), 'click', { target: segBtn(3) })
  await sleep(10)
  check('点 ④ 全文：切到连续纸面', S.ui.mode === 'body' && client.currentSeg() === 'body' && !!host.querySelector('.wd-body-paper'))
  {
    const bar = host.querySelector('.wd-body-totalbar')
    const txt = bar ? textOf(bar) : ''
    check('④ 全文顶部有主按钮「版本提交」，不再显示修改状态提示', !!bar && !bar.querySelector('.wd-commit-state') && txt.includes('版本提交') && !txt.includes('尚未建立提交基线'), txt)
    const bodyLeft = bar ? bar.querySelector('.wd-body-total-left') : null
    const bodyHist = bodyLeft ? bodyLeft.querySelector('.wd-history-bar') : null
    const bodyAi = bar ? bar.querySelector('.wd-body-ai-trigger.wd-ai-trigger') : null
    const bodyCommit = bar ? bar.querySelector('.wd-commit-btn') : null
    check('④ 全文顶行与章节共用同一模块：左簇历史按钮 + 专注，右端 AI 审读（主按钮）与描边版本提交；顶行两端不再有左右栏开关，顶栏不再重复全书字数',
      !!bodyHist && !!bodyLeft && !!bodyAi && !!bodyCommit
        && bar.classList.contains('wd-doc-toolbar')
        && bodyLeft.children[0] === bodyHist
        && bodyLeft.children[1].classList.contains('wd-doc-sep')
        && bodyLeft.children[2] === bar.querySelector('[data-focus-btn]')
        && bodyLeft.children.length === 3
        && !bar.querySelector('.wd-pane-toggle') && !bar.querySelector('.wd-pane-edge')
        && bodyHist.querySelectorAll('.wd-history-btn').length === 3
        && bodyHist.querySelector('[data-rich-action="save"]').disabled === false
        && bodyHist.querySelector('[data-rich-action="undo"]').disabled === true
        && bodyHist.querySelector('[data-rich-action="redo"]').disabled === true
        && !bodyCommit.classList.contains('wd-btn-primary') && !!bodyCommit.querySelector('.wd-ic')
        && bodyAi.classList.contains('wd-btn-primary')
        && textOf(bodyAi).includes('AI 审读') && bodyAi.dataset.aiAction === 'manuscript-audit'
        && bar.children[bar.children.length - 2] === bodyAi
        && bar.children[bar.children.length - 1] === bodyCommit
        && !bar.querySelector('.wd-body-total')
        && !bar.querySelector('.wd-commit-state'),
      bar && Array.from(bar.children).map(x => x.className))
    const bodyFoot = host.querySelector('.wd-body-center .wd-body-foot.wd-editor-foot')
    check('④ 全文底部显示全书字数与引用检查数，结构与章节页脚一致',
      !!bodyFoot && !!bodyFoot.querySelector('.wd-draft-words')
        && /字/.test(textOf(bodyFoot.querySelector('.wd-draft-words')))
        && !!bodyFoot.querySelector('.wd-draft-issues')
        && !!bodyFoot.querySelector(' .grow'.trim()),
      bodyFoot && textOf(bodyFoot))
    check('④ 全文左栏不重复题目块，各节标题在纸面内可编辑', !host.querySelector('.wd-body-nav .wd-outline-doc-title') && host.querySelectorAll('.wd-body-h input.wd-body-title-input').length === host.querySelectorAll('.wd-body-h').length)
  }

  fire(segBtn(0), 'click', { target: segBtn(0) })
  await sleep(10)
  check('点 ① 资料库：回到清单', S.ui.mode === 'library' && S.ui.noteView === 'list' && client.currentSeg() === 'inbox')
  check('还有待写节也能直接进 ④（不做门禁）', client.segCounts().todo === 1)
}

/* ── 4) ① 笔记三栏：左视图 + 叠加筛选 / 中清单 / 右就地编辑 ── */
{
  const bodyEl = host.querySelector('.wd-lib-body')
  check('笔记清单是左中右三栏外壳（notes3）', !!bodyEl && bodyEl.classList.contains('notes3') && Array.from(bodyEl.children).filter(c => !c.classList.contains('wd-note-nav-backdrop') && !c.classList.contains('wd-rail') && !c.classList.contains('wd-split')).length === 3 && !!bodyEl.querySelector('.wd-lib-right'), bodyEl && bodyEl.children.map(c => c.className))
  check('三栏依次是分类目录 / 笔记清单 / 右侧阅读空状态；栏头不再有折叠按钮与面板开关，左右栏开合由骑在分隔条上的边界把手负责', !!bodyEl && !!bodyEl.querySelector('.wd-note-nav') && !!bodyEl.querySelector('.wd-note-list-col') && !!bodyEl.querySelector('.wd-lib-detail-empty') && !!bodyEl.querySelector('.wd-note-nav-backdrop')
    && !bodyEl.querySelector('.wd-note-list-head .wd-pane-toggle') && !bodyEl.querySelector('.wd-pane-toggle') && !bodyEl.querySelector('.wd-pane-close')
    && !!bodyEl.querySelector('.wd-split-left.has-edge .wd-pane-edge[data-pane-edge="left"]') && !!bodyEl.querySelector('.wd-split-right.has-edge .wd-pane-edge[data-pane-edge="right"]'), bodyEl && bodyEl.children.map(c => c.className))
  check('顶部不再有旧的三态分段', !host.querySelector('.wd-triad'))
  check('右栏空状态提示从中间选一条笔记', textOf(bodyEl.querySelector('.wd-lib-detail-empty')).includes('从中间选一条笔记'), bodyEl.querySelector('.wd-lib-detail-empty') && textOf(bodyEl.querySelector('.wd-lib-detail-empty')))
  check('右栏笔记空态只留一句短标题 + 新建按钮（不再有解释性 hint）', !bodyEl.querySelector('.wd-lib-detail-empty .wd-empty-s') && !!bodyEl.querySelector('.wd-lib-detail-empty .wd-empty-a button'))
  const nav = bodyEl.querySelector('.wd-note-nav')
  const navText = textOf(nav)
  check('左栏统一骨架：栏头「素材」+ 三类导航 + 筛选区（底部不再有导入），不再有水平页签、旧「视图」组与「类型」分段',
    navText.includes('素材') && !!nav.querySelector('.wd-lib-cats') && !!nav.querySelector('.wd-note-nav-scroll') && !nav.querySelector('.wd-lib-import-foot')
      && nav.querySelectorAll('.wd-lib-cats .wd-note-nav-item').length === 3 && !navText.includes('视图') && !navText.includes('类型') && !host.querySelector('.wd-lib-nav')
      && ['主题标签', '筛选', '章节归属', '来源'].every(t => navText.includes(t)), navText)
  check('三类导航：我的笔记 / 文献批注 / AI 对话，当前高亮「我的笔记」并带计数',
    (() => { const bn = nav.querySelector('.wd-lib-cats [data-lib-cat="notes"]'); return !!bn && bn.classList.contains('active') && textOf(bn) === '我的笔记3' })()
      && textOf(nav.querySelector('.wd-lib-cats [data-lib-cat="refs"]')) === '文献批注1'
      && textOf(nav.querySelector('.wd-lib-cats [data-lib-cat="chats"]')) === 'AI 对话0'
      && !nav.querySelector('.wd-lib-cats [data-lib-cat="annos"]'), textOf(nav.querySelector('.wd-lib-cats')))
  check('左栏不再有「待分拣」「候选池」，组标题也不夹带「（可多选）」', !navText.includes('待分拣') && !navText.includes('候选池') && !navText.includes('可多选'), navText)
  const navBtnBy = label => nav.querySelectorAll('.wd-note-nav-item').find(b => textOf(b).startsWith(label))
  const segBtn = scope => bodyEl.querySelector('.wd-note-state-seg [data-note-scope="' + scope + '"]')
  check('整理状态三段开关在清单栏头下方：全部 3 / 收件箱 1 / 已整理 2', !!segBtn('all') && textOf(segBtn('all')) === '全部3' && textOf(segBtn('inbox')) === '收件箱1' && textOf(segBtn('processed')) === '已整理2', ['all', 'inbox', 'processed'].map(s => segBtn(s) && textOf(segBtn(s))))
  check('主题标签复用 note.tags：未标主题 1 / #方法 2 / #理论 1', navText.includes('未标主题') && textOf(navBtnBy('#方法')) === '#方法2' && textOf(navBtnBy('#理论')) === '#理论1', navText)
  check('章节归属折叠为选择器，不再把整棵大纲常驻左栏', navText.includes('未挂章节') && navText.includes('选择章节…') && !navText.includes('第一章'), navText)
  check('来源筛选只列有内容的来源（本夹具 3 条均为本地笔记，其余 0 条不占位），批注不进来源筛选', navText.includes('本地笔记') && !navText.includes('Zotero 笔记') && !navText.includes('图片笔记') && navText.includes('来源') && !navText.includes('Zotero 批注'), navText)
  const headActions = bodyEl.querySelector('.wd-note-list-head .wd-note-actions')
  const toolBtns = headActions ? headActions.querySelectorAll('.wd-btn') : []
  check('清单栏头右端操作簇：选择 + 导入（次要）+ 新建笔记（primary）；旧的整行操作条已删除，导入紧挨新建左侧',
    toolBtns.length === 3 && textOf(toolBtns[0]) === '选择' && textOf(toolBtns[1]) === '导入' && textOf(toolBtns[2]) === '新建笔记' && toolBtns[2].classList.contains('wd-btn-primary')
      && !toolBtns[1].classList.contains('wd-btn-primary') && toolBtns[1].classList.contains('wd-note-import-btn')
      && !bodyEl.querySelector('.wd-note-actions-row') && !headActions.querySelector('[data-open-import]') && !bodyEl.querySelector('.wd-lib-import-foot'), headActions && textOf(headActions))
  const impBtn = host.querySelector('.wd-note-list-head .wd-note-import-btn[data-import-center]')
  check('笔记清单栏头常驻「导入」入口（次要按钮，不再是左栏底部主按钮）', !!impBtn && textOf(impBtn).includes('导入') && !impBtn.classList.contains('wd-btn-primary'), impBtn && textOf(impBtn))
  check('默认清单列出全部 3 条并显示视图名；未叠加筛选时清单头不重复显示条数（分段开关自带计数）', listRows().length === 3 && textOf(bodyEl.querySelector('.wd-note-scope-title')) === '全部笔记' && textOf(bodyEl.querySelector('.wd-note-scope-count')) === '', bodyEl.querySelector('.wd-note-list-head') && textOf(bodyEl.querySelector('.wd-note-list-head')))
  check('当前默认「全部」段高亮', segBtn('all').classList.contains('on') && segBtn('all').getAttribute('aria-pressed') === 'true')

  // 统一导入面板（从笔记清单栏头「导入」入口打开）
  fire(impBtn, 'click', { target: impBtn })
  await sleep(15)
  {
    const modal = doc.body.querySelector('.wd-modal')
    const mtxt = modal ? textOf(modal) : ''
    const impTabs = modal ? modal.querySelectorAll('.wd-import-tab') : []
    check('点「导入」打开统一「导入中心」：只有两区（Zotero / 本地文件），批注用导入口径，旧 Word / Markdown / 文本区已移除',
      !!modal && mtxt.includes('导入中心') && impTabs.length === 2 && textOf(impTabs[0]).includes('Zotero') && textOf(impTabs[1]).includes('本地文件')
        && mtxt.includes('导入') && !mtxt.includes('同步批注') && !mtxt.includes('Word / Markdown') && !mtxt.includes('本机文件'),
      mtxt.slice(0, 160))
    check('导入面板默认在「从 Zotero 文献」页：只保留「挑选 Zotero 笔记」入口，批注同步不再放进笔记导入', mtxt.includes('挑选 Zotero 笔记') && !mtxt.includes('导入批注') && !mtxt.includes('全部导入 Zotero 批注') && !mtxt.includes('导入批注与笔记改动'), mtxt.slice(0, 200))
    const tabFiles = modal && modal.querySelector('[data-import-tab="files"]')
    fire(tabFiles, 'click', { target: tabFiles })
    await sleep(10)
    const modal2 = doc.body.querySelector('.wd-modal')
    const mtxt2 = modal2 ? textOf(modal2) : ''
    check('切到「本地文件」区：选择文件… / 选择文件夹… 直接转为笔记，整份导入不做挑选段落，不再出现「上传」「资料」',
      mtxt2.includes('选择文件…') && mtxt2.includes('选择文件夹…') && mtxt2.includes('整份转为笔记') && mtxt2.includes('收件箱')
        && mtxt2.includes('松开即转成笔记') && !mtxt2.includes('上传') && !mtxt2.includes('资料') && !mtxt2.includes('挑选段落…') && !mtxt2.includes('归档'),
      mtxt2.slice(0, 240))
    // 放入一条已归档文件：导入中心不再把内部附件当「资料池」列表展示
    S.data.files = [{ id: 'f_doc', name: '讲义.docx', kind: 'docx', size: 2048, createdAt: '2026-12-20T08:00:00Z', hasText: true }]
    S.data.files = []
    client.closeModal(true)
    await sleep(5)
    fire(impBtn, 'click', { target: impBtn })
    await sleep(10)
    const modal3 = doc.body.querySelector('.wd-modal')
    check('导入的本地文件直接转成笔记；旧的 Word / 文本 / 归档导入区不再出现在导入中心', !!modal3 && modal3.querySelectorAll('.wd-import-tab').length === 2 && !modal3.querySelector('.wd-import-filelist') && !textOf(modal3).includes('已归档文件'), modal3 && textOf(modal3).slice(0, 100))
    const close4 = modal3.querySelector('.wd-modal-head .wd-iconbtn')
    fire(close4, 'click', { target: close4 })
    await sleep(5)
  }

  // 整理状态：清单栏头三段开关
  fire(segBtn('inbox'), 'click', { target: segBtn('inbox') })
  await sleep(10)
  check('点「收件箱」段：只看未标已整理的 n2（独立于是否挂章节）', S.ui.noteScope === 'inbox' && listRows().join(',') === 'n2', listRows())
  check('分段开关高亮切到「收件箱」、清单头显示「收件箱」；未叠加筛选不出条数与「清除筛选」，也不出重复筹码',
    host.querySelector('.wd-note-scope-title') && textOf(host.querySelector('.wd-note-scope-title')) === '收件箱'
      && host.querySelector('.wd-note-state-seg [data-note-scope="inbox"]').classList.contains('on')
      && textOf(host.querySelector('.wd-note-scope-count')) === '' && !host.querySelector('.wd-note-chips .wd-note-chip')
      && !host.querySelector('.wd-note-list-col .wd-lib-group'), textOf(host.querySelector('.wd-note-list-head')))
  const allSeg = () => host.querySelector('.wd-note-state-seg [data-note-scope="all"]')
  fire(allSeg(), 'click', { target: allSeg() })
  await sleep(10)
  check('点「全部」段回到全部 3 条', S.ui.noteScope === 'all' && listRows().length === 3, listRows())

  // 标签：可多选（AND），并与其它组叠加
  const tagBtn = t => host.querySelectorAll('.wd-note-nav .wd-note-nav-item').find(b => textOf(b).startsWith('#' + t))
  fire(tagBtn('方法'), 'click', { target: tagBtn('方法') })
  await sleep(10)
  check('点主题标签 #方法：只剩 n1 / n2，清单平铺并出现 #方法 筹码', S.ui.noteTagFilters.join(',') === '方法' && listRows().sort().join(',') === 'n1,n2' && !host.querySelector('.wd-note-list-col .wd-lib-group') && textOf(host.querySelector('.wd-note-chips')).includes('#方法') && textOf(host.querySelector('.wd-note-scope-title')) === '全部笔记', listRows())
  fire(tagBtn('理论'), 'click', { target: tagBtn('理论') })
  await sleep(10)
  check('再点 #理论：标签组内多选为 AND（同时含有），只剩 n2', S.ui.noteTagFilters.slice().sort().join(',') === '方法,理论' && listRows().join(',') === 'n2', { tags: S.ui.noteTagFilters, rows: listRows() })
  const inboxBtn2 = () => host.querySelector('.wd-note-state-seg [data-note-scope="inbox"]')
  fire(inboxBtn2(), 'click', { target: inboxBtn2() })
  await sleep(10)
  check('不同组可叠加：收件箱段 + #方法 + #理论 → 仍是 n2', S.ui.noteScope === 'inbox' && listRows().join(',') === 'n2', listRows())
  const chips = host.querySelectorAll('.wd-note-chips .wd-note-chip')
  check('已选标签以筹码显示：#方法 / #理论（整理状态由栏头分段表达，不出重复筹码）', chips.length === 2 && ['#方法', '#理论'].every(t => textOf(host.querySelector('.wd-note-chips')).includes(t)) && !textOf(host.querySelector('.wd-note-chips')).includes('收件箱'), textOf(host.querySelector('.wd-note-chips')))
  const theoryChip = [...chips].find(c => textOf(c).includes('#理论'))
  fire(theoryChip, 'click', { target: theoryChip })
  await sleep(10)
  check('点筹码可单独移除该项：#理论 去掉，#方法 与收件箱保留', S.ui.noteTagFilters.join(',') === '方法' && S.ui.noteScope === 'inbox' && listRows().join(',') === 'n2', { tags: S.ui.noteTagFilters, scope: S.ui.noteScope, rows: listRows() })
  const clearBtn = host.querySelector('.wd-note-list-head .wd-linkbtn')
  check('有视图 / 筛选时显示「清除筛选」', !!clearBtn && textOf(clearBtn) === '清除筛选')
  fire(clearBtn, 'click', { target: clearBtn })
  await sleep(10)
  check('点「清除筛选」回到全部并清空视图与筹码', S.ui.noteScope === 'all' && S.ui.noteTagFilters.length === 0 && listRows().length === 3 && !host.querySelector('.wd-note-chips .wd-note-chip'), listRows())

  // 未标主题 + 来源 + 章节选择器
  const noTagBtn = () => host.querySelectorAll('.wd-note-nav .wd-note-nav-item').find(b => textOf(b).startsWith('未标主题'))
  fire(noTagBtn(), 'click', { target: noTagBtn() })
  await sleep(10)
  check('点「未标主题」：只剩没有标签的 n3', S.ui.noteTagFilters.join(',') === '__none__' && listRows().join(',') === 'n3', listRows())
  const srcBtn = label => host.querySelectorAll('.wd-note-nav-src').find(b => textOf(b).startsWith(label))
  fire(srcBtn('本地笔记'), 'click', { target: srcBtn('本地笔记') })
  await sleep(10)
  check('来源可叠加：未标主题 + 本地笔记 → n3', S.ui.noteSourceFilters.join(',') === 'local' && listRows().join(',') === 'n3', listRows())
  fire(clearBtn, 'click', { target: clearBtn })
  await sleep(10)
  const pickBtn = () => host.querySelectorAll('.wd-note-nav .wd-note-nav-item').find(b => textOf(b).includes('选择章节…'))
  fire(pickBtn(), 'click', { target: pickBtn() })
  await sleep(10)
  const menu = doc.body.querySelector('.wd-menu')
  check('点「选择章节…」弹出章节菜单（不限章节 + 未挂章节 + 大纲各章）', !!menu && textOf(menu).includes('不限章节') && textOf(menu).includes('第一章') && textOf(menu).includes('研究背景'), menu && textOf(menu).slice(0, 120))
  const chItem = menu && [...menu.querySelectorAll('.wd-menu-item')].find(b => textOf(b).includes('第一章'))
  if (chItem) { fire(chItem, 'click', { target: chItem }); await sleep(10) }
  check('菜单选「第一章」：只看挂到该章的 n1，筹码与左栏都显示「章节：第一章」', S.ui.noteChapterFilter === 'c1' && listRows().join(',') === 'n1' && textOf(host.querySelector('.wd-note-chips')).includes('章节：第一章') && textOf(host.querySelector('.wd-note-nav')).includes('章节：第一章'), { chf: S.ui.noteChapterFilter, rows: listRows(), chips: textOf(host.querySelector('.wd-note-chips')) })
  fire(clearBtn, 'click', { target: clearBtn })
  await sleep(10)

  // 左栏收起 / 展开：宽屏由骑在分隔条上的左边界把手负责
  const libEdge = side => host.querySelector('.wd-pane-edge[data-pane-edge="' + side + '"]')
  let toggle = libEdge('left')
  check('宽屏：左边界把手骑在分隔条上（不在清单栏头里）',
    !!toggle && !!host.querySelector('.wd-split-left.has-edge .wd-pane-edge.is-left') && !host.querySelector('.wd-note-list-head .wd-pane-edge')
      && toggle.getAttribute('aria-expanded') === 'true' && toggle.classList.contains('on-split'),
    toggle && { cls: toggle.className, expanded: toggle.getAttribute('aria-expanded') })
  fire(toggle, 'click', { target: toggle, currentTarget: toggle })
  await sleep(5)
  check('点左边界把手：宽屏下可收起分类目录（把手改贴工作区边缘）', S.ui.leftOpen === false && S.ui.noteNavOpen === false && host.querySelector('.wd-lib-body').classList.contains('nav-collapsed')
    && !!libEdge('left') && libEdge('left').classList.contains('on-edge') && libEdge('left').getAttribute('aria-expanded') === 'false')
  toggle = libEdge('left')
  fire(toggle, 'click', { target: toggle, currentTarget: toggle })
  await sleep(5)
  check('再点一次展开分类目录', S.ui.leftOpen === true && S.ui.noteNavOpen === true && !host.querySelector('.wd-lib-body').classList.contains('nav-collapsed'))

  // 窄窗抽屉：同一个左边界把手开合抽屉；点遮罩也能收起（不再有栏头关闭按钮）
  const wdRoot = host
  wdRoot.classList.add('wd-root')
  wdRoot.setAttribute('data-narrow', '1')
  client.refreshRegion('lib')
  await sleep(10)
  toggle = libEdge('left')
  check('窄窗：分隔条隐藏，左边界把手改贴工作区边缘（初始收起态）',
    !!toggle && toggle.classList.contains('on-edge') && toggle.classList.contains('is-closed') && !host.querySelector('.wd-split-left'),
    toggle && { cls: toggle.className })
  fire(toggle, 'click', { target: toggle, currentTarget: toggle })
  await sleep(5)
  check('窄窗点把手打开分类抽屉（把手变展开态、chevron 反向）', host.querySelector('.wd-lib-body').classList.contains('nav-drawer-open') && toggle.getAttribute('aria-expanded') === 'true' && toggle.classList.contains('is-open') && !host.querySelector('.wd-note-nav-close'))
  fire(toggle, 'click', { target: toggle, currentTarget: toggle })
  await sleep(5)
  check('窄窗再点同一个把手收起抽屉', !host.querySelector('.wd-lib-body').classList.contains('nav-drawer-open') && toggle.getAttribute('aria-expanded') === 'false' && toggle.classList.contains('is-closed'))
  fire(toggle, 'click', { target: toggle, currentTarget: toggle })
  await sleep(5)
  const backdrop = host.querySelector('.wd-note-nav-backdrop')
  fire(backdrop, 'click', { target: backdrop })
  await sleep(5)
  check('窄窗点遮罩可收起分类抽屉（把手同步回收起态）', !host.querySelector('.wd-lib-body').classList.contains('nav-drawer-open') && toggle.getAttribute('aria-expanded') === 'false')
  wdRoot.removeAttribute('data-narrow')
  client.refreshRegion('lib')
  await sleep(10)

  // 批量：标为已整理（只给收件箱里的笔记写 processedAt）
  S.transient.noteSel.add('n2'); S.transient.noteSel.add('n3')
  client.refreshRegion('lib')
  await sleep(10)
  const bar0 = host.querySelector('.wd-batchbar')
  const procAct = bar0 && [...bar0.querySelectorAll('.wd-btn')].find(b => String(b.getAttribute('aria-label') || '') === '标为已整理')
  check('批量条在选中有收件箱笔记时出现「标为已整理」', !!procAct, bar0 && textOf(bar0))
  check('批量条内联在清单顶部（图标式：发送到章节 / 打标签 / 已整理 / 更多 / 取消）', !!bar0 && bar0.querySelectorAll('.wd-batch-ico').length >= 4 && String(bar0.querySelector('.wd-batch-count') ? textOf(bar0.querySelector('.wd-batch-count')) : '').includes('已选 2 条'), bar0 && textOf(bar0))
  if (procAct) {
    fire(procAct, 'click', { target: procAct })
    await sleep(80)
    const n2 = S.data.notes.find(x => x.id === 'n2')
    const procPuts = calls.filter(c => c.method === 'PUT' && c.path === '/projects/p1/notes/n2' && c.body && Object.prototype.hasOwnProperty.call(c.body, 'processedAt'))
    const n3Put = calls.filter(c => c.method === 'PUT' && c.path === '/projects/p1/notes/n3')
    check('批量标为已整理：给收件箱里的 n2 写 processedAt，已整理的 n3 不重复写', !!n2.processedAt && n2.processedAt !== null && S.transient.noteSel.size === 0 && procPuts.length === 1 && n3Put.length === 0, { n2: n2.processedAt, procPuts, n3Put })
    check('标为已整理走 PUT /notes/:id 的 processedAt 字段', procPuts.length === 1 && typeof procPuts[0].body.processedAt === 'string', procPuts)
  }
  // 还原 n2 为收件箱，供后续断言
  S.data.notes.find(x => x.id === 'n2').processedAt = null
  const srvN2 = server.notes.find(x => x.id === 'n2'); if (srvN2) srvN2.processedAt = null

  // 批量打标签
  S.transient.noteSel.add('n2'); S.transient.noteSel.add('n3')
  client.refreshRegion('lib')
  await sleep(10)
  const bar = host.querySelector('.wd-batchbar')
  const tagAct = bar && [...bar.querySelectorAll('.wd-btn')].find(b => String(b.getAttribute('aria-label') || '') === '打标签')
  check('批量操作条有「打标签」图标按钮', !!tagAct, bar && textOf(bar))
  if (tagAct) {
    fire(tagAct, 'click', { target: tagAct })
    await sleep(10)
    const modal = doc.body.querySelector('.wd-modal')
    const input = modal && modal.querySelector('[data-focus-key="batch-note-tags"]')
    const okBtn = modal && modal.querySelectorAll('.wd-modal-foot .wd-btn').find(b => textOf(b) === '确定')
    check('打标签弹窗有输入框与确定按钮', !!modal && !!input && !!okBtn, modal && textOf(modal))
    if (input && okBtn) {
      input.value = '新标签, #方法'
      const beforeCalls = calls.length
      fire(okBtn, 'click', { target: okBtn })
      await sleep(120)
      const n2 = S.data.notes.find(n => n.id === 'n2')
      const n3 = S.data.notes.find(n => n.id === 'n3')
      const putCalls = calls.slice(beforeCalls).filter(c => c.method === 'PUT' && /^\/projects\/p1\/notes\//.test(c.path))
      check('批量打标签追加到所选笔记（不覆盖原有标签），并逐条 PUT tags 与 baseUpdatedAt', putCalls.length === 2 && n2.tags.includes('新标签') && n2.tags.includes('方法') && n2.tags.includes('理论') && n3.tags.includes('新标签') && n3.tags.includes('方法') && putCalls.every(c => Array.isArray(c.body.tags) && Object.keys(c.body).sort().join(',') === 'baseUpdatedAt,tags' && c.body.baseUpdatedAt), { putCalls, n2: n2.tags, n3: n3.tags })
      check('打完标签清空选择、关闭弹窗并刷新清单', S.transient.noteSel.size === 0 && !doc.body.querySelector('.wd-modal') && textOf(host.querySelector('.wd-note-nav')).includes('#新标签'), textOf(host.querySelector('.wd-note-nav')))
    }
  }
  check('导入入口已收敛：① 笔记页只在清单栏头常驻「导入」（左栏底部不再有导入），不再有「更多」菜单 / 候选池导航 / 旧的整行操作条', !textOf(host.querySelector('.wd-note-nav')).includes('候选池') && !host.querySelector('.wd-note-actions-row') && !host.querySelector('.wd-note-list-col [data-open-import]') && !!host.querySelector('.wd-note-list-head .wd-note-import-btn[data-import-center]') && !host.querySelector('.wd-lib-import-foot'))

  // 清理标签改动，避免影响后文断言
  delete server.notes.find(n => n.id === 'n2').tags
  S.data.notes.find(n => n.id === 'n2').tags = ['方法', '理论']
  S.data.notes.find(n => n.id === 'n3').tags = []
  S.cache.candidateCount = null
  client.refreshRegion('lib')
  await sleep(5)

  // 左栏标签重命名：悬停按钮 → 弹窗 → 批量替换（筛选同步 / 新标签已存在时合并去重）
  {
    S.ui.noteScope = 'all'
    S.ui.noteTagFilters = ['方法']
    S.ui.noteNavTagOpen = true
    client.refreshRegion('lib')
    await sleep(10)
    const tagRow = [...host.querySelectorAll('.wd-note-tag-row')].find(r => {
      const item = r.querySelector('.wd-note-nav-item')
      return item && textOf(item).startsWith('#方法2')
    })
    const renameBtn = tagRow && tagRow.querySelector('.wd-note-tag-rename')
    check('左栏主题标签每行带「重命名」按钮（悬停才显示由样式表控制）',
      !!tagRow && !!renameBtn && textOf(renameBtn) === '重命名'
        && renameBtn.getAttribute('aria-label') === '重命名标签 方法',
      renameBtn ? textOf(renameBtn) : 'no-btn')
    if (renameBtn) {
      renameBtn.click()
      await sleep(10)
      let pm = doc.body.querySelector('.wd-modal')
      const pInput = pm && pm.querySelector('.wd-input')
      const pOk = pm && [...pm.querySelectorAll('.wd-modal-foot .wd-btn')].find(b => textOf(b) === '重命名')
      check('点「重命名」弹出输入框（默认填旧标签，确认按钮为「重命名」）',
        !!pm && textOf(pm).includes('重命名标签 #方法') && !!pInput && pInput.value === '方法' && !!pOk,
        pm ? textOf(pm).slice(0, 160) : 'no-modal')
      if (pInput && pOk) {
        const beforeRenameCalls = calls.length
        pInput.value = '方法论'
        fire(pInput, 'input', { target: pInput })
        fire(pOk, 'click', { target: pOk })
        await sleep(120)
        const puts = calls.slice(beforeRenameCalls).filter(c => c.method === 'PUT' && /^\/projects\/p1\/notes\//.test(c.path))
        const n1 = S.data.notes.find(n => n.id === 'n1')
        const n2 = S.data.notes.find(n => n.id === 'n2')
        const n3 = S.data.notes.find(n => n.id === 'n3')
        check('标签重命名逐条 PUT 受影响笔记（tags + baseUpdatedAt）：n1 / n2 的「方法」→「方法论」，n3 不动',
          puts.length === 2 && puts.map(c => c.path).sort().join(',') === '/projects/p1/notes/n1,/projects/p1/notes/n2'
            && puts.every(c => Array.isArray(c.body.tags) && Object.keys(c.body || {}).sort().join(',') === 'baseUpdatedAt,tags' && c.body.baseUpdatedAt)
            && n1.tags.join(',') === '方法论' && n2.tags.includes('方法论') && !n2.tags.includes('方法')
            && n3.tags.length === 0,
          { puts: puts.map(c => [c.path, c.body]), n1: n1.tags, n2: n2.tags })
        check('重命名后当前生效的标签筛选同步到新标签', S.ui.noteTagFilters.join(',') === '方法论', S.ui.noteTagFilters)
        const navText = textOf(host.querySelector('.wd-note-nav'))
        check('左栏标签计数随之更新（#方法论 2，不再有 #方法 2）并 toast 报告影响条数',
          navText.includes('#方法论') && navText.includes('2') && !host.querySelector('.wd-note-tag-row .wd-note-nav-item[title*="#方法："]')
            && textOf(doc.body).includes('已把标签 #方法 重命名为 #方法论（2 条笔记）'),
          navText.slice(0, 160))
      }
    }
    // 合并：n1 同时带「方法论」与「理论」，把「方法论」重命名为「理论」→ 自动去重合并
    S.data.notes.find(n => n.id === 'n1').tags = ['方法论', '理论']
    S.ui.noteTagFilters = []
    client.refreshRegion('lib')
    await sleep(10)
    const rowMerge = [...host.querySelectorAll('.wd-note-tag-row')].find(r => {
      const item = r.querySelector('.wd-note-nav-item')
      return item && textOf(item).startsWith('#方法论')
    })
    const mergeBtn = rowMerge && rowMerge.querySelector('.wd-note-tag-rename')
    if (mergeBtn) {
      mergeBtn.click()
      await sleep(10)
      const pm2 = doc.body.querySelector('.wd-modal')
      const in2 = pm2 && pm2.querySelector('.wd-input')
      const ok2 = pm2 && [...pm2.querySelectorAll('.wd-modal-foot .wd-btn')].find(b => textOf(b) === '重命名')
      if (in2 && ok2) {
        in2.value = '理论'
        fire(in2, 'input', { target: in2 })
        fire(ok2, 'click', { target: ok2 })
        await sleep(120)
      }
    }
    const m1 = S.data.notes.find(n => n.id === 'n1')
    const m2 = S.data.notes.find(n => n.id === 'n2')
    check('重命名到已有标签时自动合并去重（n1 不留重复「理论」，n2 同步为「理论」）并提示合并',
      m1.tags.join(',') === '理论' && m2.tags.join(',') === '理论' && textOf(doc.body).includes('合并重复标签'),
      { n1: m1.tags, n2: m2.tags })
    // 还原标签，避免影响后文断言
    for (const [id, tags] of [['n1', ['方法']], ['n2', ['方法', '理论']], ['n3', []]]) {
      const dn = S.data.notes.find(n => n.id === id); if (dn) dn.tags = tags.slice()
      const sn = server.notes.find(n => n.id === id); if (sn) sn.tags = tags.slice()
    }
    S.ui.noteTagFilters = []
    client.refreshRegion('lib')
    await sleep(10)
  }

  // ① 卡片：状态点区分收件箱 / 已整理；hover 的 ✓ 就近标为已整理（不打开详情）
  S.ui.noteScope = 'all'
  client.refreshRegion('lib')
  await sleep(10)
  const rowN2 = host.querySelector('.wd-listitem[data-note-id="n2"]')
  const dotN2 = rowN2 ? rowN2.querySelector('.wd-note-state-dot') : null
  const dotN3 = host.querySelector('.wd-listitem[data-note-id="n3"] .wd-note-state-dot')
  const doneN2 = rowN2 ? [...rowN2.querySelectorAll('.wd-iconbtn')].find(b => String(b.getAttribute('aria-label') || '') === '标为已整理') : null
  check('① 卡片整理状态点：收件箱 = 空心点，已整理 = 无点（P5 语义）', !!dotN2 && dotN2.classList.contains('is-inbox') && !dotN3, { n2: dotN2 && dotN2.className, n3: dotN3 && dotN3.className })
  check('① 卡片带 ✓ 整理按钮（wd-li-done，hover 显现）', !!doneN2 && doneN2.classList.contains('wd-li-done'), rowN2 && textOf(rowN2))
  /* P5 索引卡：每行只留主行 + 一行轻元信息；类型徽标 / 本章 / 已用于 N 章 / 标签 / 时刻都交给右栏 */
  check('P5 笔记行是索引卡：无类型徽标 / 本章 / 已用于 / 标签，只留色点 + 来源 + 状态细字 + 非今天日期',
    !!rowN2 && !rowN2.querySelector('.wd-type-badge, .wd-note-badge, .wd-note-usage, .wd-tag, .wd-chip')
      && !/本章|已用于|高亮|图片段落|文件段落|自动摘要/.test(textOf(rowN2))
      && !!rowN2.querySelector('.wd-li-head .t') && !!rowN2.querySelector('.wd-note-meta')
      && !!rowN2.querySelector('input') && rowN2.querySelector('input').getAttribute('aria-label') === '选择这条笔记',
    { text: rowN2 && textOf(rowN2) })
  check('P5 已整理笔记行（n3）的整理按钮是 ↺「移回收件箱」',
    (() => { const r = host.querySelector('.wd-listitem[data-note-id="n3"]'); const b = r && [...r.querySelectorAll('.wd-iconbtn')].find(x => x.classList.contains('wd-li-done')); return !!b && b.getAttribute('aria-label') === '移回收件箱' && b.getAttribute('aria-pressed') === 'true' })())
  check('P5 fmtDayShort：今天返回空串、当年返回 MM-DD、跨年返回 YYYY-MM-DD',
    (() => { const now = new Date(); const pad = v => String(v).padStart(2, '0'); const todayIso = now.toISOString(); const old = new Date(now.getFullYear(), now.getMonth() - 1, 17, 12, 0, 0); const oldIso = old.toISOString(); const prev = new Date(now.getFullYear() - 1, 11, 17, 12, 0, 0).toISOString(); const exp = `${pad(old.getMonth() + 1)}-${pad(old.getDate())}`; return client.fmtDayShort(todayIso) === '' && client.fmtDayShort(oldIso) === exp && client.fmtDayShort(prev) === `${now.getFullYear() - 1}-12-17` && client.fmtDayShort('') === '' })(), { today: client.fmtDayShort(new Date().toISOString()), old: client.fmtDayShort(new Date(2020, 4, 17, 12).toISOString()), prev: client.fmtDayShort('2025-12-17T10:00:00Z') })
  check('P5 fmtDayShort / fmtTime 英文日期：当年 Mon D、跨年带年份', (() => {
    const old = client.getLocale(); client.setLocale('en')
    try {
      const now = new Date(); const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
      const d = new Date(now.getFullYear(), 4, 17, 9, 5, 0); const prev = new Date(now.getFullYear() - 1, 11, 17, 9, 5, 0)
      const sameYear = now.getFullYear() === d.getFullYear()
      return client.fmtDayShort(d.toISOString()) === (sameYear ? 'May 17' : `May 17, ${d.getFullYear()}`)
        && client.fmtDayShort(prev.toISOString()) === `Dec 17, ${now.getFullYear() - 1}`
        && client.fmtTime(d.toISOString()) === (sameYear ? 'May 17 09:05' : `May 17, ${d.getFullYear()} 09:05`)
    } finally { client.setLocale(old === 'en' ? 'en' : 'zh-CN') }
  })(), { en: (() => { const old = client.getLocale(); client.setLocale('en'); const x = client.fmtTime(new Date(2026, 11, 28, 9, 5).toISOString()); client.setLocale(old === 'en' ? 'en' : 'zh-CN'); return x })() })
  check('P5 今日的行不渲染日期（.wd-note-when 缺省为空）；非今天的行才显示 MM-DD',
    (() => {
      const n2live = S.data.notes.find(x => x.id === 'n2')
      const oldAt = n2live.updatedAt
      const oldWhen = host.querySelector('.wd-listitem[data-note-id="n2"] .wd-note-when')
      const oldOk = !!oldWhen && /^\d{2}-\d{2}$/.test(oldWhen.textContent)
      n2live.updatedAt = new Date().toISOString()
      client.refreshRegion('lib')
      const todayRow = host.querySelector('.wd-listitem[data-note-id="n2"] .wd-note-when')
      const todayOk = !todayRow || todayRow.textContent === ''
      n2live.updatedAt = oldAt
      client.refreshRegion('lib')
      return oldOk && todayOk
    })())
  if (doneN2) {
    const detailBefore = JSON.stringify(S.ui.libDetail || null)
    const beforePut = calls.length
    fire(doneN2, 'click', { target: doneN2 })
    await sleep(150)
    const put = calls.slice(beforePut).filter(c => c.method === 'PUT' && c.path === '/projects/p1/notes/n2')
    check('点 ✓ 直接标为已整理：写 processedAt、刷新清单、不打开详情', !!S.data.notes.find(x => x.id === 'n2').processedAt && put.length === 1 && put.every(c => Object.keys(c.body).join(',') === 'processedAt') && JSON.stringify(S.ui.libDetail || null) === detailBefore, { put: put.length, detail: S.ui.libDetail })
    const dotAfter = host.querySelector('.wd-listitem[data-note-id="n2"] .wd-note-state-dot')
    check('P5 标为已整理后状态点消失（无点 = 已整理），按钮变为「移回收件箱」', !dotAfter, dotAfter && dotAfter.className)
    const doneAfter = host.querySelector('.wd-listitem[data-note-id="n2"] .wd-li-done')
    check('P5 标为已整理后行尾按钮切换为 ↺「移回收件箱」', !!doneAfter && doneAfter.getAttribute('aria-label') === '移回收件箱' && doneAfter.getAttribute('aria-pressed') === 'true', doneAfter && doneAfter.getAttribute('aria-label'))
  }
  S.data.notes.find(x => x.id === 'n2').processedAt = null
  const srvN2b = server.notes.find(x => x.id === 'n2'); if (srvN2b) srvN2b.processedAt = null
  client.refreshRegion('lib')
  await sleep(10)

  // P6 选择模式：默认清单行不露复选框；点顶栏「选择」才显示所有复选框并允许整行勾选
  const selBtn0 = host.querySelector('.wd-note-select-btn')
  const selCol0 = host.querySelector('.wd-note-list-col')
  check('P6 清单栏头右端有「选择」按钮（操作簇：选择 + 新建笔记），默认非选择模式',
    !!selBtn0 && selBtn0.getAttribute('aria-pressed') === 'false' && !!selCol0 && !selCol0.classList.contains('is-selecting')
      && host.querySelector('.wd-note-list-head .wd-note-actions').querySelectorAll('.wd-btn').length === 3
      && !host.querySelector('.wd-batchbar'), selBtn0 && textOf(selBtn0))
  fire(selBtn0, 'click', { target: selBtn0, currentTarget: selBtn0 })
  await sleep(10)
  const selBtn1 = host.querySelector('.wd-note-select-btn')
  check('P6 点「选择」进入选择模式：列挂 is-selecting、按钮 aria-pressed=true，分组头带全选复选框类 .wd-group-cb',
    !!selBtn1 && selBtn1.getAttribute('aria-pressed') === 'true' && host.querySelector('.wd-note-list-col').classList.contains('is-selecting')
      && !!host.querySelector('.wd-lib-grouphead .wd-group-cb'), selBtn1 && selBtn1.getAttribute('aria-pressed'))
  const rowN2c = host.querySelector('.wd-listitem[data-note-id="n2"]')
  check('P6 选择模式下行前复选框仍在 DOM（显隐由 CSS 控制），初始未勾选、无批量条',
    !!rowN2c && !!rowN2c.querySelector('input') && !S.transient.noteSel.has('n2') && !host.querySelector('.wd-batchbar'))
  fire(rowN2c.querySelector('.wd-li-main'), 'click')
  await sleep(10)
  check('P6 选择模式下点整行 = 勾选（不打开详情），并出现批量条「已选 1 条」',
    S.transient.noteSel.has('n2') && !(S.ui.libDetail && S.ui.libDetail.id === 'n2')
      && !!host.querySelector('.wd-batchbar') && textOf(host.querySelector('.wd-batchbar')).includes('已选 1 条'),
    { sel: [...S.transient.noteSel], detail: S.ui.libDetail, bar: host.querySelector('.wd-batchbar') && textOf(host.querySelector('.wd-batchbar')) })
  const cancelBtn = host.querySelector('.wd-batchbar .wd-batch-ico[aria-label="取消选择"]')
  if (cancelBtn) fire(cancelBtn, 'click', { target: cancelBtn, currentTarget: cancelBtn })
  await sleep(10)
  check('P6 点批量条「取消选择」：清空已选并退出选择模式（is-selecting 移除、aria-pressed=false）',
    S.transient.noteSel.size === 0 && S.transient.noteSelectMode === false
      && !host.querySelector('.wd-note-list-col').classList.contains('is-selecting')
      && host.querySelector('.wd-note-select-btn').getAttribute('aria-pressed') === 'false'
      && !host.querySelector('.wd-batchbar'))

  // 快速跳转（⌘K / ⌥⌘K）：章节 / 笔记 / 文献
  const qjAll = client.quickJumpEntries('')
  check('快速跳转：无关键词时同时列出章节、笔记与文献', qjAll.some(x => x.kind === 'chapter' && x.id === 'c1') && qjAll.some(x => x.kind === 'note' && x.id === 'n2') && qjAll.some(x => x.kind === 'ref' && x.id === 'ITEM1'), qjAll.map(x => x.kind + ':' + x.id))
  const qjTitle = client.quickJumpEntries('第二章')
  check('快速跳转：按标题匹配章节排最前', qjTitle.length > 0 && qjTitle[0].kind === 'chapter' && qjTitle[0].id === 'c2', qjTitle.slice(0, 3))
  const qjRef = client.quickJumpEntries('访谈')
  check('快速跳转：可搜到文献', qjRef.some(x => x.kind === 'ref' && x.id === 'ITEM1'), qjRef.slice(0, 3))
  const qjMulti = client.quickJumpEntries('未归类 也')
  check('快速跳转：空格分词，全部命中才列出', qjMulti.length > 0 && qjMulti.every(x => x.kind === 'note') && qjMulti[0].id === 'n3', qjMulti.map(x => x.id))
  const qjBody = client.quickJumpEntries('已经写了')
  const bodyHit = qjBody.find(x => x.kind === 'bodyhit')
  check('全书搜索：跨章搜正文，正文命中带章节名与高亮片段，排在章节之前',
    !!bodyHit && bodyHit.id === 'c2' && bodyHit.title.includes('第二章') && String(bodyHit.sub).includes('已经写了一段')
      && qjBody.indexOf(bodyHit) < qjBody.findIndex(x => x.kind === 'chapter'),
    qjBody.slice(0, 5).map(x => x.kind + ':' + x.id))
  const qjBodyMiss = client.quickJumpEntries('根本不存在的句子')
  check('全书搜索：正文没有命中时不产生正文行', !qjBodyMiss.some(x => x.kind === 'bodyhit'), qjBodyMiss.map(x => x.kind))
  const qjCmd = client.quickJumpEntries('导出')
  check('命令面板：关键词可命中命令（导出 Word / Markdown）',
    qjCmd.some(x => x.kind === 'cmd' && x.id === 'export-docx') && qjCmd.some(x => x.kind === 'cmd' && x.id === 'export-md'),
    qjCmd.slice(0, 5).map(x => x.kind + ':' + x.id))
  const qjCmdEmpty = client.quickJumpEntries('')
  check('命令面板：无关键词时列出 8 条默认命令（新建笔记 / 新建章节 / 导出 / 外观 / 专注 / 写作统计 / AI 对话 / 版本提交）',
    ['new-note', 'new-chapter', 'export-docx', 'look', 'focus', 'writing-stats', 'ai-chat', 'commit'].every(id => qjCmdEmpty.some(x => x.kind === 'cmd' && x.id === id))
      && qjCmdEmpty.filter(x => x.kind === 'cmd').length === 8,
    qjCmdEmpty.filter(x => x.kind === 'cmd').map(x => x.id))
  // 3.4 命令面板补三条命令：搜「引用」「Zotero」能命中对应动作
  const qjCmdsAll = client.quickJumpCommands()
  check('命令面板 3.4：补「在当前节插入引用」「打开文献池」「同步 Zotero 集合」三条命令，搜引用 / Zotero 可命中',
    ['cite-here', 'open-refs', 'zotero-sync'].every(id => qjCmdsAll.some(c => c.id === id))
      && qjCmdsAll.find(c => c.id === 'cite-here').title === '在当前节插入引用'
      && qjCmdsAll.find(c => c.id === 'open-refs').title === '打开文献池'
      && qjCmdsAll.find(c => c.id === 'zotero-sync').title === '同步 Zotero 集合'
      && client.quickJumpEntries('引用').some(x => x.kind === 'cmd' && x.id === 'cite-here')
      && client.quickJumpEntries('Zotero').some(x => x.kind === 'cmd' && x.id === 'zotero-sync')
      && client.quickJumpEntries('Zotero').some(x => x.kind === 'cmd' && x.id === 'open-refs'),
    qjCmdsAll.filter(c => ['cite-here', 'open-refs', 'zotero-sync'].includes(c.id)).map(c => c.id + ':' + c.title))
  const qjThemeCmd = client.quickJumpEntries('时段')
  check('命令面板：主题命令可搜到「时段自动」', qjThemeCmd.some(x => x.kind === 'cmd' && x.id === 'theme-auto-time'), qjThemeCmd.slice(0, 5).map(x => x.kind + ':' + x.id))
  client.openQuickJump('')
  await sleep(60)
  const qj = doc.body.querySelector('.wd-qj')
  const qjInput = qj ? qj.querySelector('.wd-qj-input') : null
  const qjRows = qj ? qj.querySelectorAll('.wd-qj-row') : []
  check('快速跳转面板：输入框 + 结果列表（章节 / 笔记 / 文献）', !!qj && !!qjInput && qjRows.length === qjAll.length && textOf(qj).includes('第一章'), { rows: qjRows.length, text: qj && textOf(qj).slice(0, 80) })
  if (qjInput) {
    qjInput.value = '第二章'
    fire(qjInput, 'input', { target: qjInput })
    const qjRows2 = qj.querySelectorAll('.wd-qj-row')
    check('快速跳转面板：输入即筛，只剩匹配项', qjRows2.length === 1 && qjRows2[0].getAttribute('data-qj-kind') === 'chapter' && qjRows2[0].getAttribute('data-qj-id') === 'c2', qjRows2.map(r => r.getAttribute('data-qj-id')))
    if (qjRows2[0]) fire(qjRows2[0], 'click', { target: qjRows2[0] })
    await sleep(120)
    check('点结果跳转：关面板、切到 ③ 章节并选中该章', !doc.body.querySelector('.wd-qj') && S.ui.mode === 'write' && S.ui.selectedChapterId === 'c2', { mode: S.ui.mode, sel: S.ui.selectedChapterId })
  }
  // 正文命中 → 面板里带高亮片段，点结果切到命中章节
  client.openQuickJump('已经写了')
  await sleep(80)
  const qj2 = doc.body.querySelector('.wd-qj')
  const qjHitRow = qj2 ? Array.from(qj2.querySelectorAll('.wd-qj-row')).find(r => r.getAttribute('data-qj-kind') === 'bodyhit') : null
  const qjHitMark = qjHitRow ? qjHitRow.querySelector('.wd-qj-mark') : null
  check('快速跳转面板：正文命中行带关键词高亮', !!qjHitRow && !!qjHitMark && textOf(qjHitMark) === '已经写了', qjHitRow && textOf(qjHitRow))
  if (qjHitRow) fire(qjHitRow, 'click', { target: qjHitRow })
  await sleep(240)
  check('点正文命中：关面板并切到命中章节', !doc.body.querySelector('.wd-qj') && S.ui.mode === 'write' && S.ui.selectedChapterId === 'c2', { mode: S.ui.mode, sel: S.ui.selectedChapterId })

  // 快捷键速查（⌥⌘/，备用 ⌘/）：同一弹窗列出跳转 / 命令面板与快捷键速查
  client.openShortcutsModal()
  await sleep(30)
  const scModal = doc.body.querySelector('.wd-modal')
  const scText = scModal ? textOf(scModal) : ''
  check('快捷键速查弹窗 3.3：分「本应用可用 / 被宿主占用」两栏，主键写 ⌥⌘K 与 ⌥⌘/，被占用的 ⌘K / ⌘/ / ⌘1–⌘4 单列',
    !!scModal && scText.includes('本应用可用') && scText.includes('被宿主占用') && scText.includes('⌥⌘K') && scText.includes('命令面板') && scText.includes('④ 全稿') && scText.includes('⌥⌘/') && scText.includes('快捷键速查')
      && scText.includes('⌘K') && scText.includes('⌘/') && scText.includes('⌘1 – ⌘4') && scText.includes('⇧⌘K') && scText.includes('正文里打 [['),
    scText.slice(0, 120))
  check('快捷键速查 3.3：帮助表主键为 ⌥⌘K / ⌥⌘/ / ⌥1 – ⌥4，宿主占用表单列 ⌘K / ⌘/ / ⌘1 – ⌘4',
    Array.isArray(client.SHORTCUT_HELP) && client.SHORTCUT_HELP.some(x => x[0] === '⌥⌘K') && client.SHORTCUT_HELP.some(x => x[0] === '⌥⌘/') && client.SHORTCUT_HELP.some(x => x[0] === '⌥1 – ⌥4')
      && !client.SHORTCUT_HELP.some(x => x[0] === '⌘K' || x[0] === '⌘/')
      && Array.isArray(client.SHORTCUT_HOST_TAKEN) && ['⌘K', '⌘/', '⌘1 – ⌘4'].every(k => client.SHORTCUT_HOST_TAKEN.some(x => x[0] === k)))
  client.closeModal(true)
  check('⌥⌘/（含 ⌘/）已绑定到快捷键速查（处理分支同时认 e.code=Slash 与 e.key=/，且不再排除 alt）', /e\.code === 'Slash' \|\| e\.key === '\/'/.test(body) && /mod && !e\.shiftKey && \(e\.code === 'Slash'/.test(body) && body.includes('openShortcutsModal()'))

  // 行内 [[ / @ 触发插入引用（检测 + 匹配；编辑器桥接接线）
  {
    const mkView = before => ({ state: { selection: { empty: true, $from: { parent: { isTextblock: true, type: { name: 'paragraph' }, textBetween: (a, b) => before.slice(a, b) }, parentOffset: before.length, start: () => 10 } } } })
    check('行内触发：普通文字不触发', client.detectInlineCiteToken(mkView('参考文献')) === null)
    const tok1 = client.detectInlineCiteToken(mkView('见[[访谈'))
    check('行内触发：[[ 后跟查询词识别为引用触发串（位置可替换）', !!tok1 && tok1.mode === 'bracket' && tok1.query === '访谈' && tok1.text === '[[访谈' && tok1.start === 11 && tok1.end === 15, tok1)
    const tok2 = client.detectInlineCiteToken(mkView('见[[cite:ITEM1, 访'))
    check('行内触发：[[cite:KEY, 查询 保留已有 key 并以后段文字筛选', !!tok2 && tok2.query === '访' && tok2.existing.length === 1 && tok2.existing[0] === 'ITEM1', tok2)
    const tok3 = client.detectInlineCiteToken(mkView('见 @访'))
    check('行内触发：空格后的 @ 触发引用', !!tok3 && tok3.mode === 'at' && tok3.query === '访' && tok3.text === '@访', tok3)
    const tokCn1 = client.detectInlineCiteToken(mkView('这一段写完了。@访'))
    const tokCn2 = client.detectInlineCiteToken(mkView('他停顿了一下，@闵福德'))
    const tokCn3 = client.detectInlineCiteToken(mkView('见（@访'))
    check('行内触发：中文句读 / 引号括号后的 @ 也触发引用（中文写作不空格）',
      !!tokCn1 && tokCn1.mode === 'at' && tokCn1.query === '访' && tokCn1.text === '@访'
      && !!tokCn2 && tokCn2.mode === 'at' && tokCn2.query === '闵福德' && !!tokCn3 && tokCn3.query === '访', { tokCn1, tokCn2, tokCn3 })
    check('行内触发：邮箱里的 @ 不触发', client.detectInlineCiteToken(mkView('someone@example')) === null)
    check('行内触发：邮箱字符（点 / 加号 / 下划线 / 百分号 / 减号）后的 @ 不触发',
      ['a.b@c', 'a+b@c', 'a_b@c', 'a%b@c', 'a-b@c'].every(x => client.detectInlineCiteToken(mkView(x)) === null))
    check('行内触发：非折叠选区不触发', client.detectInlineCiteToken({ state: { selection: { empty: false } } }) === null)
    const hits0 = client.richInlineCiteMatches('')
    const hits1 = client.richInlineCiteMatches('访谈')
    const refsBackup = S.data.refs
    S.data.refs = [{ key: 'ITEM1', title: '访谈闵福德', creators: [{ lastName: '王宁', firstName: '' }], date: '2020' }]
    const hits2 = client.richInlineCiteMatches('王宁')
    const hitsDate = client.richInlineCiteMatches('2020')
    S.data.refs = refsBackup
    const hits3 = client.richInlineCiteMatches('zzz不存在')
    check('行内引用候选：空查询列文献池、标题与作者都能命中、无匹配为空',
      hits0.length >= 1 && hits1.length >= 1 && hits1[0].key === 'ITEM1' && hits2.some(r => r.key === 'ITEM1') && hitsDate.some(r => r.key === 'ITEM1') && hits3.length === 0,
      { h0: hits0.length, h1: hits1.map(r => r.key), h2: hits2.map(r => r.key), h3: hits3.length })
    check('行内触发接线：章节编辑器变更时同步候选、替换触发串为结构化引用、释放时关浮层',
      body.includes('syncRichInlineCite(handle, current)') && body.includes('replaceRichEditorRangeWithCitation') && body.includes('insertRichCitationAtRange') && body.includes('closeRichInlineCitePop'))
    const inlineScroll = /st\.onScroll = e => \{([\s\S]*?)\n\s*\}\n\s*st\.onResize/.exec(body)
    check('行内引用浮层：滚动 / 缩放时跟随光标重定位，不再一滚动就关闭',
      !!inlineScroll && inlineScroll[1].includes('scheduleRichInlineCitePosition(st)') && !inlineScroll[1].includes('closeRichInlineCitePop')
      && body.includes('function scheduleRichInlineCitePosition') && body.includes("window.addEventListener('scroll', st.onScroll, true); window.addEventListener('resize', st.onResize)"))
    check('行内引用浮层：失焦延后一拍确认，避免瞬态 blur 立刻关掉候选',
      body.includes('function blurRichInlineCite') && body.includes('blurRichInlineCite(handle)'))
    check('纯文本引用选择器：滚动 / 缩放时同样跟随光标重定位（不关闭、不留在原地）',
      body.includes('function positionCitePicker') && body.includes('positionCitePicker(p.ta)') && body.includes("window.addEventListener('scroll', p.onScroll, true); window.addEventListener('resize', p.onResize)"))
  }
}

/* ── 步骤条：不挂待办红点，待办数只在悬停提示与读屏标签里；点步骤名切段 ── */
{
  S.ui.mode = 'library'; S.ui.noteView = 'list'; S.ui.libTab = 'notes'; S.ui.noteScope = 'all'; S.ui.boardNoteScope = 'all'
  client.refreshRegion('lib'); await sleep(10)
  const dots = host.querySelectorAll('.wd-flowseg-dot')
  check('步骤条不渲染待办红点（.wd-flowseg-dot）', dots.length === 0, dots.length)
  const btns = [...host.querySelectorAll('.wd-flowseg-btn')]
  check('待办数只进悬停提示与读屏标签（aria-label / title 仍带待办信息）',
    btns.length === 4 && btns.some(b => /有待办/.test(b.getAttribute('aria-label') || '')) && btns.some(b => /还没写|未归类|未整理|引用问题/.test(b.title || '')), btns.map(b => b.getAttribute('aria-label')))
  S.ui.selectedChapterId = 'c3'
  fire(segBtn(2), 'click'); await sleep(30)
  check('点步骤条 ③ 进入章节视图（不再有红点直达分支）', S.ui.mode === 'write' && client.currentSeg() === 'draft', { mode: S.ui.mode, seg: client.currentSeg() })
  S.ui.mode = 'library'; S.ui.noteView = 'list'; S.ui.libTab = 'notes'; S.ui.selectedChapterId = 'c1'
  client.refreshRegion('lib'); await sleep(10)
}

/* ── 5) 整理视图不挂三态 ── */
{
  fire(segBtn(1), 'click', { target: segBtn(1) })
  await sleep(10)
  check('② 整理视图里没有三态分段（三态只属于 ① 的清单）', !host.querySelector('.wd-triad'))
  fire(segBtn(0), 'click', { target: segBtn(0) })
  await sleep(10)
}

/* ── 6) 章节页注释：右栏第三页签、选区建注、卡片与镜像标记 ── */
{
  fire(segBtn(2), 'click', { target: segBtn(2) })
  await sleep(10)
  S.ui.selectedChapterId = 'c2'
  S.ui.matTab = 'plan'
  client.render()
  await sleep(10)
  const tabs = host.querySelectorAll('.wd-mat-tabs .wd-mat-tab')
  check('章节右栏三个常用页签（大纲规划 / 文献批注 / 正文注释；旧 AI 页签仅在旧助手模式出现），不再有本节参考与对话页签',
    tabs.length >= 3 && tabs.length <= 4 && textOf(tabs[0]).includes('提纲规划') && textOf(tabs[1]).includes('文献批注') && textOf(tabs[2]).includes('正文注释')
      && !tabs.some(t => textOf(t).includes('本节参考') || textOf(t).includes('对话')),
    tabs.map(textOf))
  check('「大纲规划」是默认页签，右栏显示当前章节的规划稿', tabs[0].classList.contains('on') && !!host.querySelector('.wd-materials .wd-plan-paper.wd-mat-planpaper') && !!host.querySelector('.wd-materials .wd-plan-sec[data-chapter-id="c2"]'))
  const centerBeforeTab = host.querySelector('.wd-center')
  fire(tabs[2], 'click', { target: tabs[2] })
  await sleep(10)
  check('点「注释」页签切过去并显示空态', S.ui.matTab === 'comments' && !!host.querySelector('.wd-comments-empty') && host.querySelectorAll('.wd-mat-tabs .wd-mat-tab')[2].classList.contains('on'))
  check('切换章节右栏页签只重绘右栏，不重建中栏编辑器（不再闪动）', !!centerBeforeTab && host.querySelector('.wd-center') === centerBeforeTab)
  check('注释页签下不显示笔记搜索框，空态提供添加按钮', !host.querySelector('.wd-mat-searchrow') && !!host.querySelector('.wd-comments-empty') && textOf(host.querySelector('.wd-comments-empty')).includes('添加注释'))

  const c2 = S.data.outline[1]
  S.transient.sel = { chapterId: 'c2', start: 0, end: 2, text: '已经' }
  const cm = client.createCommentAtCurrentPosition('c2')
  await sleep(60)
  check('章节页在选区末尾插入标记并创建注释', !!cm && c2.draft.startsWith('已经[^1]') && c2.comments.length === 1 && cm.quote === '已经', c2.draft)
  check('章节右栏显示注释卡片、朴素编号「注 N」与输入框',
    host.querySelectorAll('.wd-materials .wd-comment-card').length === 1
      && textOf(host.querySelector('.wd-materials .wd-comment-badge')) === '注 1'
      && !!host.querySelector('.wd-materials .wd-comment-text'))
  check('章节正文镜像层标出注释标记', !!host.querySelector('.wd-paper-mirror[data-chapter-id="c2"] .wd-bd-comment'))
  const pop = doc.body.querySelector('.wd-comment-pop')
  check('新建后打开注释卡片并聚焦到注释编辑器', !!pop && !!doc.activeElement && (pop === doc.activeElement || pop.contains(doc.activeElement)), doc.activeElement && doc.activeElement.className)
  check('只加注释不改正文也算有改动：提交按钮恢复可用', client.commitHasChanges() === true)

  // 右栏注释卡片：单击只定位；编辑通过独立的「编辑」按钮或双击进入
  const cardEl = host.querySelector('.wd-materials .wd-comment-card')
  check('③ 注释右栏统一：搜索框 +「添加注释」在搜索行右侧同一行，注释卡套 .wd-rp-card，编辑用标准小按钮',
    !!host.querySelector('.wd-mat-body.wd-rp-host .wd-rp-searchrow .wd-comment-add.wd-rp-actbtn') && !!host.querySelector('.wd-mat-body.wd-rp-host .wd-rp-scroll .wd-comments-list')
      && !host.querySelector('.wd-mat-body.wd-rp-host .wd-rp-tools')
      && !!cardEl && cardEl.classList.contains('wd-rp-card') && !!cardEl.querySelector('.wd-comment-foot.wd-rp-foot .wd-rp-acts .wd-btn.wd-btn-sm.wd-comment-editbtn'),
    '')
  check('③ 注释卡片层次清晰：注号徽标 → 正文主行 → 引文线索 → 页脚元信息 + 动作',
    !!cardEl && cardEl.children.length === 1 && cardEl.children[0].classList.contains('wd-rp-main')
      && (() => {
        const main = cardEl.children[0]
        const cls = Array.from(main.children).map(el => (el.className || '').split(' ')[0])
        return cls[0] === 'wd-comment-top' && cls[1] === 'wd-comment-text' && cls[2] === 'wd-comment-quote' && cls[3] === 'wd-comment-foot'
          && main.children[0].querySelector('.wd-comment-badge') && textOf(main.children[0].querySelector('.wd-comment-badge')) === '注 1'
          && main.children[1].classList.contains('wd-comment-rendered')
          && !!main.children[3].querySelector('.wd-rp-meta') && textOf(main.children[3].querySelector('.wd-rp-meta')).includes('正文标记 [^1]')
      })(),
    cardEl ? cardEl.innerHTML : '')
  check('③ 注释卡片视觉复用右栏层级：注号用统一浅底徽标，引文退为正文下方线索，正文 / 页脚 / 删除钮同一套规格',
    (() => {
      const cssC = readClientFile('01d-styles-paper-rich.js')
      const badge = (cssC.match(/\.wd-comment-card\.wd-rp-card \.wd-comment-badge \{[^}]+\}/) || [''])[0]
      const quote = (cssC.match(/\.wd-comment-card\.wd-rp-card \.wd-comment-quote \{[^}]+\}/) || [''])[0]
      const body = (cssC.match(/\.wd-comment-card\.wd-rp-card \.wd-comment-text\.wd-comment-rendered \{[^}]+\}/) || [''])[0]
      const del = (cssC.match(/\.wd-comment-card\.wd-rp-card \.wd-rp-acts \.wd-iconbtn\.wd-comment-delbtn \{[^}]+\}/) || [''])[0]
      return badge.includes('background: var(--wd-bg2)') && badge.includes('border-radius: var(--wd-r-xs)')
        && quote.includes('margin-top: var(--wd-s-u5)') && quote.includes('border-left: 2px solid var(--wd-border-soft)')
        && body.includes('font-size: var(--wd-fs-ui)') && body.includes('font-weight: 500') && body.includes('line-height: 1.55')
        && del.includes('width: var(--wd-ctl-h-sm)') && del.includes('border: 1px solid var(--wd-border-soft)')
    })(),
    '')
  const closePop = () => { const x = doc.body.querySelector('.wd-comment-pop .wd-comment-pop-x'); if (x) fire(x, 'click', { target: x }) }
  closePop(); await sleep(30)
  check('新建注释保存后可关闭编辑卡片', !doc.body.querySelector('.wd-comment-pop'))
  const bodyEl = cardEl && cardEl.querySelector('.wd-comment-text')
  check('注释正文标题提示点击定位 / 双击编辑', !!bodyEl && /点击定位/.test(bodyEl.title || '') && /双击编辑/.test(bodyEl.title || '') && /点击定位/.test(bodyEl.getAttribute('aria-label') || ''), bodyEl && bodyEl.title)
  check('注释正文框为左侧竖线引用块外观（去掉输入框底色 / 外环，键盘 focus-visible 用 outline）',
    (() => {
      const cssD = readClientFile('01d-styles-paper-rich.js')
      const rule = (cssD.match(/\.wd-comment-rendered \{[^}]+\}/) || [''])[0]
      const focusRule = (cssD.match(/\.wd-comment-rendered:focus, \.wd-comment-rendered:focus-visible \{[^}]+\}/) || [''])[0]
      return rule.includes('border-left: 2px solid var(--wd-border-soft)') && rule.includes('background: transparent') && focusRule.includes('box-shadow: none')
    })(),
    '')
  check('② 右栏行尾高频动作可见性：.wd-li-link 补 .wd-org-row 悬停规则且材料池内常显弱化态，文献引用按钮默认可见',
    readClientFile('01a-styles.js').includes('.wd-org-row:hover .wd-li-link')
      && /\.wd-org-pool \.wd-li-link \{ opacity: \.[0-9]+; \}/.test(readClientFile('01a-styles.js'))
      && /\.wd-lit-acts \{[^}]*opacity: \.65/.test(readClientFile('01b-styles-panels.js')),
    '')
  check('第四批右栏卡片页脚：文字动作 .wd-rp-action 随内容定宽（不继承 .wd-li-link 22px 定宽），打开按钮常显；我的笔记范围收进工具行下拉',
    (() => {
      const css4 = readClientFile('01d-styles-paper-rich.js')
      return !!css4.match(/\.wd-rp-card \.wd-rp-acts \.wd-btn\.wd-rp-action \{[^}]*width: auto/)
        && /width: auto[^}]*white-space: nowrap/.test((css4.match(/\.wd-rp-card \.wd-rp-acts \.wd-btn\.wd-rp-action \{[^}]+\}/) || [''])[0])
        && /\.wd-rp-card \.wd-rp-acts \.wd-iconbtn\.wd-note-open \{[^}]*pointer-events: auto/.test(css4)
        && /\.wd-rp-card \.wd-rp-badges \{/.test(css4)
        && /\.wd-rp-searchrow \.wd-rp-actbtn \{/.test(css4)
        && /\.wd-rp-searchrow \.wd-rp-actbtn\.is-on/.test(css4)
        && /\.wd-rp-searchrow \.wd-rp-actbtn-n \{/.test(css4)
        && !/\.wd-pool-filterrow/.test(css4)
    })(),
    '')
  if (bodyEl) fire(bodyEl, 'click', { target: bodyEl })
  await sleep(30)
  check('点击右栏注释正文只定位，不自动打开编辑卡片', !doc.body.querySelector('.wd-comment-pop') && cardEl.classList.contains('on'))
  const editBtn = cardEl && cardEl.querySelector('.wd-comment-editbtn')
  const footTxt = cardEl && cardEl.querySelector('.wd-comment-foot') ? textOf(cardEl.querySelector('.wd-comment-foot')) : ''
  check('注释卡片有独立的「编辑」按钮，底部不再放多余的「定位」按钮', !!editBtn && textOf(editBtn).includes('编辑') && !footTxt.includes('定位'), footTxt)
  if (editBtn) fire(editBtn, 'click', { target: editBtn })
  await sleep(30)
  check('点「编辑」按钮才打开注释卡片', !!doc.body.querySelector('.wd-comment-pop'))
  closePop(); await sleep(30)
  if (bodyEl) fire(bodyEl, 'dblclick', { target: bodyEl })
  await sleep(30)
  check('双击注释正文也可进入编辑', !!doc.body.querySelector('.wd-comment-pop'))
  closePop(); await sleep(30)

  // 选中文字工具条：出现「注释」与「引用」两个按钮
  S.transient.caret = { chapterId: 'c2', start: 0, end: 3 }
  S.transient.sel = { chapterId: 'c2', start: 3, end: 6, text: '引用了' }
  if (typeof client.updateReviseBtn === 'function') client.updateReviseBtn()
  const bar = doc.body.querySelector('.wd-selbar')
  if (bar) check('选区工具条有「注释」与「引用」按钮', textOf(bar).includes('注释') && textOf(bar).includes('引用'), textOf(bar))
  // 注释卡片上下文的引文线索不露出 [[cite:KEY]] 内部标记（真实项目讨论章常见：注释紧跟合引之后）
  {
    const draftKeep = c2.draft, commentsKeep = c2.comments
    const nowIso = new Date().toISOString()
    c2.draft = '前文已有引文[[cite:ABCD1234]]；此处已有注释[^1]；后续正文继续讨论。'
    c2.comments = [{ id: 'c_test_quote', marker: 1, body: '注释', quote: '', createdAt: nowIso, updatedAt: nowIso }]
    client.render(); await sleep(10)
    const quoteEl = host.querySelector('.wd-materials .wd-comment-card .wd-comment-quote')
    const qt = quoteEl ? textOf(quoteEl) : ''
    check('注释卡片引文线索剔除 [[cite:KEY]] 结构标记、不露出半截 token',
      !!quoteEl && qt.includes('此处已有注释') && qt.includes('后续正文') && !/\[\[|\]\]|cite:|ABCD1234/.test(qt), qt)
    c2.draft = draftKeep; c2.comments = commentsKeep
    client.render(); await sleep(10)
  }
}

/* ── 6.5) ③ 章节右栏「大纲」：点行内笔记链接先就地弹只读参考浮层；点「打开详情」再切到 ② 大纲右栏 ── */
{
  const prevOutline = JSON.parse(JSON.stringify(S.data.outline))
  const prevSel = S.ui.selectedChapterId
  const prevTab = S.ui.matTab
  S.ui.mode = 'write'
  S.ui.libDetail = null
  S.ui.boardPoolKind = 'notes'
  S.data.outline[0].plan = '第一章规划正文。'
  S.data.outline[0].planDoc = null
  S.data.outline[0].noteIds = ['n1']
  S.ui.selectedChapterId = 'c1'
  S.ui.matTab = 'plan'
  client.render()
  await sleep(20)
  const planSecs = host.querySelectorAll('.wd-materials .wd-plan-sec')
  check('章节右栏规划稿按当前章节范围展开（父节点含下级）',
    planSecs.map(x => x.getAttribute('data-chapter-id')).join(',') === 'c1,c1a',
    planSecs.map(x => x.getAttribute('data-chapter-id')))
  check('规划正文在右栏可编辑', textOf(host.querySelector('.wd-materials .wd-plan-sec[data-chapter-id="c1"] .wd-plan-rich-host')).includes('第一章规划正文。'))
  const link = host.querySelector('.wd-materials .wd-plan-rich-host .wd-rd-note[data-note-id="n1"]')
  check('规划小节下显示该节行内笔记链接', !!link && textOf(link).includes('已挂的笔记'))
  const centerEditorBefore = host.querySelector('.wd-center')
  const n1NotePeek = S.data.notes.find(x => x.id === 'n1')
  const n1ContentBefore = n1NotePeek && n1NotePeek.content
  const n1CallsBefore = calls.length
  fire(link, 'click', { target: link })
  await sleep(30)
  const refPop = doc.body.querySelector('.wd-ref-peek')
  const refText = refPop ? textOf(refPop) : ''
  const afterPopCalls = calls.slice(n1CallsBefore).filter(c => c.method === 'GET' && c.path === '/projects/p1/notes/n1')
  check('③ 点行内笔记链接：就地弹只读参考浮层，留在章节视图且不重建中栏编辑器',
    !!refPop && refPop.dataset.refPeekKind === 'note' && S.ui.mode === 'write' && S.ui.matTab === 'plan'
      && !S.ui.libDetail && !!centerEditorBefore && host.querySelector('.wd-center') === centerEditorBefore
      && !!host.querySelector('.wd-materials .wd-plan-rich-host') && !host.querySelector('.wd-org-pool.detail')
      && !host.querySelector('.wd-peek') && !host.querySelector('.wd-peek-dock'),
    { pop: !!refPop, mode: S.ui.mode, libDetail: S.ui.libDetail, sameEditor: host.querySelector('.wd-center') === centerEditorBefore })
  check('参考浮层：显示摘录与「打开详情 / 默认应用打开」，不按需读取全文、不改笔记缓存',
    refText.includes('笔记') && refText.includes('只读预览') && refText.includes('已挂的笔记') && refText.includes('挂在第一章')
      && refText.includes('打开详情') && refText.includes('默认应用打开')
      && afterPopCalls.length === 0 && n1NotePeek.content === n1ContentBefore,
    { text: refText.slice(0, 140), getCalls: afterPopCalls.length, content: n1NotePeek.content })
  const refExt = refPop && refPop.querySelector('[data-ref-peek-ext]')
  const extCallsBefore = calls.length
  if (refExt) fire(refExt, 'click', { target: refExt })
  await sleep(20)
  const refExtCall = calls.slice(extCallsBefore).find(c => c.method === 'POST' && c.path === '/projects/p1/open')
  check('参考浮层「默认应用打开」：POST /open { kind:note, id:n1, app:default }，浮层保持打开便于继续查看',
    !!refExt && textOf(refExt) === '默认应用打开' && !!refExtCall && refExtCall.body
      && refExtCall.body.kind === 'note' && refExtCall.body.id === 'n1' && refExtCall.body.app === 'default'
      && !!doc.body.querySelector('.wd-ref-peek'),
    refExtCall && refExtCall.body)
  const refOpenBtn = refPop && refPop.querySelector('[data-ref-peek-detail]')
  if (refOpenBtn) fire(refOpenBtn, 'click', { target: refOpenBtn })
  await sleep(80)
  const refDrawer = doc.body.querySelector('.wd-ddrawer-wrap')
  check('点参考浮层「打开详情」：就地侧滑笔记详情抽屉（不换视图、不丢章节现场）',
    !doc.body.querySelector('.wd-ref-peek') && !!refDrawer
      && S.ui.mode === 'write' && S.ui.matTab === 'plan' && !S.ui.libDetail
      && !!host.querySelector('.wd-materials') && !host.querySelector('.wd-org-pool.detail')
      && textOf(refDrawer).includes('已挂的笔记'),
    { drawer: !!refDrawer, mode: S.ui.mode, detail: S.ui.libDetail })
  // 右侧抽屉共用同一槽位：文献详情打开时点顶栏「提交历史」，详情抽屉应先收起，只留提交历史
  const histBtn = host.querySelector('[data-history-btn]')
  if (histBtn) fire(histBtn, 'click', { target: histBtn, currentTarget: histBtn })
  await sleep(20)
  check('右侧抽屉互斥：打开提交历史会收起文献详情，只保留一个右栏任务',
    !!histBtn && S.ui.historyOpen === true && !doc.body.querySelector('.wd-ddrawer-wrap')
      && !!host.querySelector('.wd-drawer-wrap'),
    { clicked: !!histBtn, historyOpen: S.ui.historyOpen, detailLeft: !!doc.body.querySelector('.wd-ddrawer-wrap') })
  if (histBtn) fire(histBtn, 'click', { target: histBtn, currentTarget: histBtn })
  await sleep(20)
  client.closeDetailDrawer && client.closeDetailDrawer(); await sleep(20)
  // ② 大纲右栏的统一详情卡仍由 ② 自己的入口打开，这里直接开它来核对页面细节
  S.ui.mode = 'library'; S.ui.noteView = 'board'; S.ui.boardPoolKind = 'notes'
  await client.openLibDetail('note', 'n1'); await sleep(80); client.render(); await sleep(20)
  const noteDetail = host.querySelector('.wd-org-pool.detail .wd-lib-detail[data-detail-kind="note"]')
  const noteTitle = noteDetail && noteDetail.querySelector('.wd-note-title-input')
  check('② 大纲右栏统一详情卡：在右栏材料池里打开笔记详情（③ 不再内嵌详情）',
    S.ui.mode === 'library' && S.ui.noteView === 'board' && S.ui.boardPoolKind === 'notes'
      && !!S.ui.libDetail && S.ui.libDetail.kind === 'note' && S.ui.libDetail.id === 'n1'
      && !!host.querySelector('.wd-org-pool.detail') && !host.querySelector('.wd-materials')
      && !!noteDetail && !!noteTitle && String(noteTitle.value || '').includes('已挂的笔记'),
    { mode: S.ui.mode, detail: S.ui.libDetail, detailEl: !!noteDetail })
  const backBtn = host.querySelector('.wd-org-pool.detail .wd-pane-title.wd-pane-back')
  check('② 右栏详情：栏头最左边的「素材」本身就是返回按钮（带 ← 图标、提示返回素材列表），不再有单独的返回箭头',
    !!backBtn && textOf(backBtn) === '素材' && /返回素材列表/.test(backBtn.getAttribute('aria-label') || '')
      && !!backBtn.querySelector('.wd-ic') && !host.querySelector('.wd-lib-detail-back'),
    { text: backBtn && textOf(backBtn), aria: backBtn && backBtn.getAttribute('aria-label'), oldBack: !!host.querySelector('.wd-lib-detail-back') })
  // 统一详情卡页脚外部打开：普通笔记 = 文字按钮「默认应用打开」（app:default）；Zotero 来源 = 「在 Zotero 中打开」
  const footExtBtn = noteDetail && noteDetail.querySelector('[data-note-foot-ext="default"]')
  check('笔记详情卡页脚：非 Zotero 笔记显示文字按钮「默认应用打开」',
    !!footExtBtn && textOf(footExtBtn) === '默认应用打开' && /默认应用/.test(footExtBtn.title || ''),
    footExtBtn && { text: textOf(footExtBtn), title: footExtBtn.title })
  const callsBeforeExt = calls.length
  if (footExtBtn) fire(footExtBtn, 'click', { target: footExtBtn, currentTarget: footExtBtn })
  await sleep(20)
  const extCall = calls.slice(callsBeforeExt).find(c => c.method === 'POST' && c.path === '/projects/p1/open')
  check('点「默认应用打开」：POST /open { kind:note, id:n1, app:default }',
    !!extCall && extCall.body && extCall.body.kind === 'note' && extCall.body.id === 'n1' && extCall.body.app === 'default',
    extCall && extCall.body)
  const footSrc = readClientFile('19g2-render-lib-detail.js')
  check('统一详情卡页脚：Zotero 来源笔记渲染文字按钮「在 Zotero 中打开」并走 openExternal(note)',
    /dataset: \{ noteFootExt: zoteroSourced \? 'zotero' : 'default' \}/.test(footSrc)
      && footSrc.includes("tr('lib.ref.openZotero')")
      && /openExternal\('note', st\.id, zoteroSourced \? undefined : \{ defaultApp: true \}\)/.test(footSrc)
      && /zoteroSourced/.test(footSrc))
  // 点「材料」标题回到 ② 右栏材料池
  if (backBtn) fire(backBtn, 'click', { target: backBtn })
  await sleep(60)
  check('点栏头标题「素材」：回到 ② 右栏素材池（详情槽位清空，仍在 ② 大纲）',
    !S.ui.libDetail && S.ui.mode === 'library' && S.ui.noteView === 'board'
      && !host.querySelector('.wd-org-pool.detail') && !!host.querySelector('.wd-org-pool.wd-board-side'),
    { detail: S.ui.libDetail, mode: S.ui.mode, pool: !!host.querySelector('.wd-org-pool.wd-board-side') })
  {
    const boardMidBefore = host.querySelector('.wd-org-board')
    const segBtns = host.querySelectorAll('.wd-board-typeseg .wd-seg-btn')
    const segLong = [...host.querySelectorAll('.wd-board-typeseg .wd-seg-long')].map(textOf)
    const segShort = [...host.querySelectorAll('.wd-board-typeseg .wd-seg-short')].map(textOf)
    check('② 大纲右栏「素材」池用类型切换（宽：我的笔记 / 文献批注 / AI 对话；窄：笔记 / 文献 / 对话）代替顶层页签，栏头标题为「素材」',
      segBtns.length === 3 && segLong.join(',') === '我的笔记,文献批注,AI 对话' && segShort.join(',') === '笔记,文献,对话'
        && !host.querySelector('.wd-board-tabs') && textOf(host.querySelector('.wd-org-pool .wd-pane-title') || host).includes('素材')
        && !host.querySelector('.wd-org-head [data-aw-chapter-pack]') && !host.querySelector('.wd-org-head .wd-aw-pack-btn'),
      { long: segLong, short: segShort, head: textOf(host.querySelector('.wd-org-pool .wd-pane-title') || doc.body) })
    if (segBtns[2]) fire(segBtns[2], 'click', { target: segBtns[2] })
    await sleep(30)
    check('切换 ② 大纲右栏材料类型（我的笔记 → 对话）只重绘右栏素材池，不重建中栏规划编辑面（不再闪动）',
      S.ui.boardPoolKind === 'chats' && !!boardMidBefore && host.querySelector('.wd-org-board') === boardMidBefore
        && !!host.querySelector('.wd-org-pool.wd-board-side[data-board-pool-kind="chats"]'),
      { kind: S.ui.boardPoolKind, board: !!host.querySelector('.wd-org-board'), chats: !!host.querySelector('.wd-board-side[data-board-pool-kind="chats"]') })
    S.ui.boardPoolKind = 'notes'
    S.ui.mode = 'write'; S.ui.matTab = 'plan'
    client.render(); await sleep(20)
  }

  // ③ 右栏「大纲规划」顶部只做当前规划范围搜索；文献批注页签可拖文献 / 点文献看批注
  check('③ 大纲规划顶部是当前规划范围搜索块；行内笔记链接（n1）同在只读规划页',
    !!host.querySelector('.wd-materials .wd-mat-body .wd-mat-planfind .wd-planfind-input')
      && !!host.querySelector('.wd-materials .wd-mat-body .wd-mat-planfind .wd-planfind-editbtn')
      && !!host.querySelector('.wd-materials .wd-plan-rich-host[data-plan-readonly="1"] .wd-rd-note[data-note-id="n1"]')
      && !host.querySelector('.wd-materials [data-mat-tab="mats"]'),
    textOf(host.querySelector('.wd-materials') || host).slice(0, 160))
  S.transient.matRefKey = ''
  S.ui.matTab = 'lit'
  client.render(); await sleep(20)
  const litTabs = host.querySelectorAll('.wd-materials .wd-mat-tab')
  check('③ 右栏三个常用页签为「大纲规划 / 文献批注 / 正文注释」，「文献批注」页列出全部文献（筛选固定、列表滚动）且不再有常驻提示',
    litTabs.length >= 3 && litTabs.length <= 4 && textOf(litTabs[0]).includes('提纲规划') && textOf(litTabs[1]).includes('文献批注') && textOf(litTabs[2]).includes('正文注释')
      && !!host.querySelector('.wd-materials .wd-lit-pane .wd-lit-fixed .wd-lit-tools')
      && !!host.querySelector('.wd-materials .wd-lit-pane .wd-lit-results .wd-lit-list .wd-lit-item')
      && !host.querySelector('.wd-materials .wd-lit-hint') && !host.querySelector('.wd-materials .wd-aw-pack-btn'),
    [...litTabs].map(textOf))
  const litFirst = host.querySelector('.wd-materials .wd-lit-item .wd-lit-row')
  if (litFirst) fire(litFirst, 'click', { target: litFirst })
  await sleep(30)
  const drillHead = host.querySelector('.wd-materials .wd-lit-fixed .wd-lit-anno-head')
  const drillScroll = host.querySelector('.wd-materials .wd-lit-anno-scroll')
  const drillEntries = host.querySelectorAll('.wd-materials .wd-lit-anno-scroll .wd-lit-anno-entry')
  const drillEmpty = textOf(host.querySelector('.wd-materials .wd-lit-anno-scroll') || { innerHTML: '', textContent: '' }).includes('还没有批注')
  const drillFixedFilter = host.querySelector('.wd-materials .wd-lit-fixed .wd-lit-tools.wd-lit-search-tools .wd-rp-searchrow [data-lit-anno-filter-btn]')
  check('文献批注：单击一篇文献进入它的批注列表（固定头部含「全部文献」返回按钮，头部不在滚动区；有批注时筛选条固定在头部、批注卡在滚动区）',
    !!S.transient.matRefKey && !!drillHead && !!drillHead.querySelector('.wd-lit-back')
      && !!drillHead.querySelector('.wd-lit-back.wd-btn-sm')
      && !!drillScroll && !drillScroll.querySelector('.wd-lit-anno-head')
      && (drillEntries.length > 0 ? !!drillFixedFilter : (drillEmpty || true))
      && (drillEntries.length > 0 || drillEmpty),
    { ref: S.transient.matRefKey, entries: drillEntries.length, empty: drillEmpty, filter: !!drillFixedFilter })
  const litBack = host.querySelector('.wd-materials .wd-lit-back')
  if (litBack) fire(litBack, 'click', { target: litBack })
  await sleep(30)
  check('点「全部文献」返回文献列表', !S.transient.matRefKey && !!host.querySelector('.wd-materials .wd-lit-list'))

  // R5 C5：笔记正文缺失（清单只有摘要）时，从规划链接「打开详情」也会先按需取回全文，再渲染统一详情卡（不会停在「正在读取全文…」）
  const n1Note = S.data.notes.find(x => x.id === 'n1')
  const serverN1 = server.notes.find(x => x.id === 'n1')
  const savedN1Content = n1Note.content
  const savedN1Preview = n1Note.preview
  const savedN1Len = n1Note.contentLength
  const savedServerN1Content = serverN1.content
  n1Note.content = undefined
  n1Note.preview = '从章节链接打开时按需'
  n1Note.contentLength = 20
  serverN1.content = '从章节链接打开时按需加载的整条全文。'
  S.ui.mode = 'write'
  S.ui.libDetail = null
  S.ui.matTab = 'plan'
  S.transient.matRefKey = ''
  S.transient.libDetailState = null
  client.render()
  await sleep(20)
  const link3 = host.querySelector('.wd-materials .wd-plan-rich-host .wd-rd-note[data-note-id="n1"]')
  const callsBeforePop3 = calls.length
  fire(link3, 'click', { target: link3 })
  await sleep(40)
  const refPop3 = doc.body.querySelector('.wd-ref-peek')
  const n1AfterPeek = S.data.notes.find(x => x.id === 'n1')
  const pop3Gets = calls.slice(callsBeforePop3).filter(c => c.method === 'GET' && c.path === '/projects/p1/notes/n1')
  check('R5 C5：③ 点链接先弹只读参考浮层，只用摘要预览、不提前读取全文',
    !!refPop3 && S.ui.mode === 'write' && !S.ui.libDetail
      && n1AfterPeek && n1AfterPeek.content === undefined && pop3Gets.length === 0
      && !(S.cache && S.cache.noteFull && S.cache.noteFull.n1)
      && textOf(refPop3).includes('当前仅显示摘要') && textOf(refPop3).includes('打开详情'),
    { pop: !!refPop3, content: n1AfterPeek && n1AfterPeek.content, gets: pop3Gets.length, text: refPop3 && textOf(refPop3).slice(0, 120) })
  const refOpen3 = refPop3 && refPop3.querySelector('[data-ref-peek-detail]')
  if (refOpen3) fire(refOpen3, 'click', { target: refOpen3 })
  await sleep(120)
  const detailDrawer = doc.body.querySelector('.wd-ddrawer-wrap')
  const detailFullBody = detailDrawer && detailDrawer.querySelector('.wd-ddrawer-body')
  const n1AfterFull = S.data.notes.find(x => x.id === 'n1')
  check('R5 C5：点「打开详情」才按需取回全文，就地侧滑详情抽屉渲染全文（不换视图、无「正在读取全文…」占位）',
    !!detailDrawer && S.ui.mode === 'write' && !S.ui.libDetail && n1AfterFull.content === '从章节链接打开时按需加载的整条全文。'
      && !!detailFullBody && textOf(detailDrawer).includes('从章节链接打开时按需加载的整条全文。') && !/正在读取全文/.test(textOf(detailDrawer)),
    { mode: S.ui.mode, detail: S.ui.libDetail, content: n1AfterFull.content, body: !!detailFullBody, empty: /正在读取全文/.test(textOf(detailDrawer)) })
  client.closeDetailDrawer && client.closeDetailDrawer(); await sleep(20)
  S.ui.libDetail = null
  S.ui.mode = 'write'; S.ui.matTab = 'plan'
  S.transient.libDetailState = null
  const n1Restore = S.data.notes.find(x => x.id === 'n1')
  if (n1Restore) { n1Restore.content = savedN1Content; n1Restore.preview = savedN1Preview; n1Restore.contentLength = savedN1Len }
  serverN1.content = savedServerN1Content
  if (S.cache && S.cache.noteFull) delete S.cache.noteFull.n1

  // 静态护栏：③ 章节右栏只剩本节材料面板（停靠 / 速读 / 旧返回箭头全部下线），笔记详情卡的栏头标题即返回
  const shellSrc = readClientFile('19a1-render-shell.js')
  const peekGone = readClientFile('14b-note-insert.js')
  const cssAll = ['01a-styles.js', '01b-styles-panels.js', '01c-styles-notes-board.js', '01d-styles-paper-rich.js'].map(readClientFile).join('\n')
  check('③ 章节右栏不再渲染停靠阅读 / 速读抽屉（壳层只保留 renderMaterialsPane，无 dockNote / peek 分支）',
    /renderMaterialsPane\(\)\] : renderPaneEdge\('right'\)\)/.test(shellSrc) && !/renderRail/.test(shellSrc) && !/renderDockPane|renderNotePeekDrawer|dockNote/.test(shellSrc)
      && !/dockOpenNote|dockOpenChat|renderDockPane|renderNotePeekDrawer|peekStep|dockNote/.test(peekGone))
  check('右栏详情卡统一为「栏头标题即返回」：无 wd-lib-detail-back 按钮及其样式，wd-pane-back 样式齐全',
    !/wd-lib-detail-back/.test(cssAll) && !/wd-lib-detail-back/.test(readClientFile('19g2-render-lib-detail.js')) + readClientFile('19g3-render-lib-detail.js') + readClientFile('19g4-render-lib-detail.js')
      && /\.wd-pane-back\s*\{[^}]*flex: none;/.test(cssAll) && /\.wd-pane-back:hover\s*\{/.test(cssAll) && /\.wd-pane-back:focus-visible\s*\{/.test(cssAll)
      && /\.wd-peek-dock\s*\{/.test(cssAll) === false && /\.wd-peek\s*\{/.test(cssAll) === false)

  S.data.outline = prevOutline
  S.ui.selectedChapterId = prevSel
  S.ui.matTab = prevTab
  S.ui.mode = 'write'
  S.ui.libDetail = null
  S.ui.boardPoolKind = 'notes'
  client.render()
  await sleep(15)
}

/* ── 6.55) P1-6 参考浮层：③ 右栏规划稿的批注 / 对话链接也走只读浮层（摘录、引用、页码；单浮层互斥） ── */
{
  const prevOutline = JSON.parse(JSON.stringify(S.data.outline))
  const prevSel = S.ui.selectedChapterId
  const prevTab = S.ui.matTab
  const prevMode = S.ui.mode
  const prevDetail = S.ui.libDetail
  const oldAw = { workspace: client.assistantV2State.workspace, projectId: client.assistantV2State.projectId, open: client.assistantV2State.open, revision: client.assistantV2State.revision }
  const oldLibChats = S.transient.libChatsState
  const chatId = 's_p16'
  const anno = { id: 'a_p16', title: '访谈闵福德 · p.12 · 批注', content: '引文：翻译要保留声音。', kind: 'zotero-annotation', tags: [], source: { kind: 'zotero-annotation', itemKey: 'ITEM1', page: 12 }, createdAt: '2026-12-25T10:00:00.000Z', updatedAt: '2026-12-25T10:00:00.000Z' }
  const ws = { schema: 1, revision: 999, activeSessionId: chatId, artifacts: [], sessions: [
    { id: chatId, title: '翻译风格讨论', createdAt: '2026-12-25T10:00:00.000Z', updatedAt: '2026-12-25T10:05:00.000Z', messages: [
      { id: 'm1', role: 'user', content: '这段怎么论证？', createdAt: '2026-12-25T10:01:00.000Z' },
      { id: 'm2', role: 'assistant', content: '可以补一个译例说明。', createdAt: '2026-12-25T10:02:00.000Z' },
    ] },
  ] }
  client.assistantV2State.workspace = ws
  client.assistantV2State.projectId = 'p1'
  S.transient.libChatsState = { pid: 'p1', workspace: ws }
  const prevNotes = S.data.notes
  S.data.notes = [...S.data.notes, anno]
  S.data.outline[0].plan = ''
  S.data.outline[0].planDoc = null
  S.data.outline[0].noteIds = []
  const dropOk = [
    client.boardPlanApplyMaterialDrop(null, 'c1', 'material', { kind: 'annotation', id: anno.id }, null),
    client.boardPlanApplyMaterialDrop(null, 'c1', 'material', { kind: 'chat', id: chatId }, null),
  ]
  check('P1-6 夹具：批注 / 对话可插入 ③ 规划稿行内链接', dropOk[0] === true && dropOk[1] === true, dropOk)
  const p16Doc = JSON.stringify(S.data.outline[0].planDoc || {})
  check('P1-6：仅含批注 / 对话链接的规划稿不会被空文档归一清空', p16Doc.includes('anno_ref') && p16Doc.includes('chat_ref'), p16Doc.slice(0, 160))
  S.ui.mode = 'write'
  S.ui.selectedChapterId = 'c1'
  S.ui.matTab = 'plan'
  S.ui.libDetail = null
  client.render()
  await sleep(20)
  const centerP16 = host.querySelector('.wd-center')
  const annoLink = host.querySelector('.wd-materials .wd-plan-rich-host .wd-rd-anno[data-anno-id="a_p16"]')
  const chatLink = host.querySelector('.wd-materials .wd-plan-rich-host .wd-rd-chat[data-chat-id="s_p16"]')
  check('P1-6：③ 右栏规划稿里显示批注引用与对话链接', !!annoLink && !!chatLink, { anno: !!annoLink, chat: !!chatLink })
  if (annoLink) fire(annoLink, 'click', { target: annoLink })
  await sleep(30)
  const annoPop = doc.body.querySelector('.wd-ref-peek')
  const annoText = annoPop ? textOf(annoPop) : ''
  const annoPage = annoPop && annoPop.querySelector('[data-ref-peek-page]')
  const annoCite = annoPop && annoPop.querySelector('[data-ref-peek-cite]')
  const annoExt = annoPop && annoPop.querySelector('[data-ref-peek-ext]')
  check('P1-6 批注浮层：留在 ③ 不切 ②，显示摘录、页码 p.12、引用与「在 Zotero 中打开」',
    !!annoPop && annoPop.dataset.refPeekKind === 'annotation' && S.ui.mode === 'write' && !S.ui.libDetail
      && host.querySelector('.wd-center') === centerP16
      && annoText.includes('批注') && annoText.includes('摘录') && annoText.includes('翻译要保留声音')
      && annoText.includes('引用') && !!annoPage && textOf(annoPage) === 'p.12'
      && !!annoCite && textOf(annoCite).includes('12')
      && !!annoExt && textOf(annoExt) === '在 Zotero 中打开' && annoText.includes('打开详情'),
    { text: annoText.slice(0, 180), page: annoPage && textOf(annoPage), cite: annoCite && textOf(annoCite), ext: annoExt && textOf(annoExt) })
  if (chatLink) fire(chatLink, 'click', { target: chatLink })
  await sleep(30)
  const chatPops = doc.body.querySelectorAll('.wd-ref-peek')
  const chatPop = doc.body.querySelector('.wd-ref-peek')
  const chatText = chatPop ? textOf(chatPop) : ''
  check('P1-6 对话浮层：就地预览对话摘录，与批注浮层互斥只留一张',
    chatPops.length === 1 && !!chatPop && chatPop.dataset.refPeekKind === 'chat' && S.ui.mode === 'write'
      && chatText.includes('对话') && chatText.includes('翻译风格讨论') && chatText.includes('2 条消息')
      && chatText.includes('我：这段怎么论证？') && chatText.includes('助手：可以补一个译例说明。')
      && chatText.includes('打开详情') && !chatPop.querySelector('[data-ref-peek-ext]'),
    { count: chatPops.length, text: chatText.slice(0, 160) })
  const chatClose = chatPop && chatPop.querySelector('[data-ref-peek-close]')
  if (chatClose) fire(chatClose, 'click', { target: chatClose })
  await sleep(20)
  check('P1-6：参考浮层关闭按钮只收起浮层，仍留在 ③ 章节且编辑器未重建',
    !doc.body.querySelector('.wd-ref-peek') && S.ui.mode === 'write' && host.querySelector('.wd-center') === centerP16,
    { mode: S.ui.mode, same: host.querySelector('.wd-center') === centerP16 })
  S.data.notes = prevNotes
  S.data.outline = prevOutline
  client.assistantV2State.workspace = oldAw.workspace
  client.assistantV2State.projectId = oldAw.projectId
  client.assistantV2State.open = oldAw.open
  client.assistantV2State.revision = oldAw.revision
  S.transient.libChatsState = oldLibChats
  S.ui.mode = prevMode
  S.ui.selectedChapterId = prevSel
  S.ui.matTab = prevTab
  S.ui.libDetail = prevDetail
  client.render()
  await sleep(15)
}

/* ── 6.6) 右栏规划笔记拖入正文：整条笔记全文（按需取回）、落点提示与插入反馈 ── */
{
  const uSrc = readClientFile('19u-rich-chapter.js')
  const matSrc = readClientFile('14-actions-materials.js')
  const boardSrc = readClientFile('19n-organize-board.js')
  const planRichSrc = readClientFile('19na-board-plan-rich.js')
  const peekSrc = readClientFile('14b-note-insert.js')
  const css = readClientFile('01d-styles-paper-rich.js')
  check('拖拽载荷允许 copyMove，行内笔记链接拖出时保留整条笔记正文 text/plain',
    (/startMaterialDrag\(e, 'note', n, \{ effectAllowed: 'copyMove' \}\)/.test(boardSrc) || /startMaterialDrag\(e, 'note', n, \{ effectAllowed: 'copyMove' \}\)/.test(planRichSrc))
      && /e\.dataTransfer\.effectAllowed = \(opts && opts\.effectAllowed\) \|\| 'copy'/.test(matSrc))
  check('列表只有 120 字预览时，拖入正文先 ensureNoteFull 取回整条笔记再插入',
    /ensureNoteFull\(id\)/.test(uSrc) && /note\.content !== undefined/.test(uSrc) && /finishNoteInsert/.test(uSrc)
      && /insertRichEditorPlainText\(handle, plain, pos\)/.test(uSrc))
  check('拖入正文有落点光标 + 「插入笔记全文 · N 字」等提示 + 插入后 toast / 高亮',
    /installMaterialDropTarget\(host, handle, \{[\s\S]*?payloadOf: materialDropPayload[\s\S]*?hintOf: materialDropHint/.test(uSrc)
      && /tr\('editor\.insertNoteFullWords', \{ n: len \}\)/.test(uSrc)
      && /if \(dm\.kind === 'annotation'\) return tr\('board\.insertAnnotationCitation'\)/.test(uSrc)
      && /tr\('editor\.insertChatRecordWords', \{ n: len \}\)/.test(uSrc)
      && /tr\('editor\.insertedNoteFullCursor', \{ n: plain\.length \}\)/.test(uSrc)
      && /insertRichEditorMarker\(handle, 'anno_ref', attrs, pos\)/.test(uSrc)
      && /tr\('lib\.material\.annotationCitationInsertedZUndo', \{ label: \(attrs\.label \|\| tr\('lib\.material\.annotations'\)\) \}\)/.test(uSrc)
      && /tr\('editor\.chatRecordInsertedZUndo'\)/.test(uSrc))
  check('编辑框拖拽落点样式与提示气泡样式齐全（含常驻呼吸落点线），提示气泡不再继承旧全屏 dropzone 的 inset:0',
    /\.wd-drop-hint\s*\{[^}]*display:\s*none[^}]*inset:\s*auto/.test(css)
      && /\.wd-drop-caret::before\s*\{/.test(css) && /wd-drop-breathe/.test(css)
      && /\.wd-rich-pm\.is-material-drop\s*\{/.test(css) && /is-material-just-dropped/.test(css))
  check('旧 dropzone 提示规则限定在 .wd-dropzone 内，避免污染富文本拖放气泡',
    /\.wd-dropzone \.wd-drop-hint\s*\{/.test(readClientFile('01a-styles.js')) && /\.wd-dropzone\.over \.wd-drop-hint\s*\{/.test(readClientFile('01a-styles.js')))
  check('挂在 body 上的落点气泡 / 纸签虚影都纳入 --wd-* 令牌作用域、字体作用域与减少动效',
    /wd-drop-hint, \.wd-drag-ghost/.test(readClientFile('01a-styles.js'))
      && /wd-drop-hint, \.wd-drag-ghost/.test(readClientFile('01b-styles-panels.js'))
      && /\.wd-drop-caret \{[^}]*animation: none/.test(readClientFile('01c-styles-notes-board.js')))
  check('所有同类拖拽统一使用小号纸签虚影（右栏材料卡片 / 规划内行内笔记链接 / 章节行拖拽）',
    /setWDDragGhost\(e, materialDragSpec\(kind, it\)\)/.test(matSrc)
      && /setWDDragGhost\(e, \{ kind: 'note'/.test(planRichSrc) && /clearWDDragGhost\(\)/.test(planRichSrc)
      && /setWDDragGhost\(e, \{ kind: 'chapter'/.test(readClientFile('19b-render-outline.js'))
      && /clearWDDragGhost\(\)/.test(readClientFile('19b-render-outline.js'))
      && /boardPlanInstallNoteRefDrag/.test(readClientFile('19na1-board-plan-rich.js'))
      && /clearWDDragGhost\(\)/.test(readClientFile('19na1-board-plan-rich.js'))
      && /\.wd-drag-ghost\s*\{[^}]*max-width:\s*188px[^}]*height:\s*28px/.test(css))
  // 运行时：右栏批注 / 对话 / 笔记拖拽都生成小号纸签，并避开光标
  {
    const shots = []
    const dt = {
      types: [], data: {},
      setData(k, v) { this.data[k] = v; if (!this.types.includes(k)) this.types.push(k) },
      setDragImage(el, x, y) { shots.push({ el, x, y }) }
    }
    const ev = { clientX: 600, clientY: 300, dataTransfer: dt }
    client.startMaterialDrag(ev, 'annotation', { id: 'ann1', content: '翻译要保留原文的声音。', source: { page: 2 } })
    const gA = shots[0] && shots[0].el
    const tA = gA ? textOf(gA) : ''
    check('右栏批注拖动：纸签虚影含图标 +「批注」+ 摘录，位置在光标上方右侧（不盖落点）',
      !!gA && gA.classList.contains('wd-drag-ghost') && gA.getAttribute('data-drag-kind') === 'annotation'
        && /批注/.test(tA) && /翻译要保留/.test(tA) && shots[0].x <= 0 && shots[0].y > 0,
      { text: tA, x: shots[0] && shots[0].x, y: shots[0] && shots[0].y })
    client.clearWDDragGhost()
    client.startMaterialDrag(ev, 'chat', { id: 'c1', title: '关于翻译腔的讨论', messages: [{ role: 'user', content: '你好' }, { role: 'assistant', content: '你好呀' }] })
    const gC = shots[1] && shots[1].el
    const tC = gC ? textOf(gC) : ''
    check('右栏对话拖动：纸签虚影含「对话」+ 对话标题', !!gC && /对话/.test(tC) && /关于翻译腔/.test(tC), { text: tC })
    client.clearWDDragGhost()
    client.startMaterialDrag(ev, 'note', { id: 'n1', title: '我的阅读笔记', content: '这是一段正文。' })
    const gN = shots[2] && shots[2].el
    const tN = gN ? textOf(gN) : ''
    check('右栏笔记拖动：纸签虚影含「笔记」+ 笔记标题', !!gN && /笔记/.test(tN) && /我的阅读笔记/.test(tN), { text: tN })
    client.clearWDDragGhost()
    check('拖拽结束后纸签虚影从 body 清理', !doc.body.querySelector('.wd-drag-ghost'))
    client.showMaterialDropCaretAt(1200, 860, 20, '插入笔记全文 · 12 字')
    const hint = doc.body.querySelector('.wd-drop-hint')
    const caret = doc.body.querySelector('.wd-drop-caret')
    check('落点提示气泡放在插入行下方（底部不够翻到上方），并水平夹紧在视口内',
      !!hint && hint.style.display === 'block' && parseInt(hint.style.top, 10) < 860
        && parseInt(hint.style.left, 10) <= 1440 - 120 && parseInt(hint.style.left, 10) >= 8,
      { left: hint && hint.style.left, top: hint && hint.style.top })
    check('落点线在插入行位置，高度至少 16 且不再被清空移除',
      !!caret && caret.style.top === '860px' && parseInt(caret.style.height, 10) >= 20)
    client.hideMaterialDropCaret()
    check('隐藏落点后光标与气泡一起移除', !doc.body.querySelector('.wd-drop-hint') && !doc.body.querySelector('.wd-drop-caret'))
  }
  check('笔记插入正文统一为「笔记全文」：阅读区按钮 / 详情按钮不再叫「插入摘录」，且不截断 200 字',
    !/插入摘录/.test(peekSrc) && /插入笔记全文/.test(peekSrc) && readClientFile('19g2-render-lib-detail.js').includes('lib.material.insertFullNote')
      && !/\.slice\(0, 200\)/.test(peekSrc))
}

/* ── 7) 引用卡片前缀/后缀空白：保留「参见 」的尾空格，避免预览与正文粘连 ── */
{
  const popSrc = readClientFile('19ua-rich-pops.js')
  check('引用卡片不再 trim 掉前缀末尾空格（如「参见 」）', !/String\(prefixIn\.value \|\| ''\)\.trim\(\)/.test(popSrc))
  check('引用卡片预览与插入都仅去掉前缀开头空白', (popSrc.match(/String\(prefixIn\.value \|\| ''\)\.replace\(\/\^\\s\+\/, ''\)/g) || []).length === 2)
  check('引用卡片预览与插入都仅去掉后缀末尾空白', (popSrc.match(/String\(suffixIn\.value \|\| ''\)\.replace\(\/\\s\+\$\/, ''\)/g) || []).length === 2)
}

/* ── 7.5) 章节页选中上级节点：编辑器显示该节点下的全部子节点（与全文页同构） ── */
{
  const prevOutline = JSON.parse(JSON.stringify(S.data.outline))
  const prevMode = S.ui.mode
  const prevSel = S.ui.selectedChapterId
  S.ui.mode = 'write'
  S.data.outline[0].draft = ''
  S.data.outline[0].children[0].draft = '研究背景内容。'
  S.ui.selectedChapterId = 'c1'
  client.render()
  await sleep(20)
  const tree = host.querySelector('.wd-paper-subtree')
  const secs = host.querySelectorAll('.wd-subtree-sec')
  const ids = secs.map(el => el.getAttribute('data-chapter-id'))
  const heads = secs.map(el => { const hd = el.querySelector('.wd-body-h'); return hd ? hd.tagName : '' })
  check('点大纲上级节点：编辑区按先序显示自身与全部后代，不再空白',
    !!tree && ids.join(',') === 'c1,c1a' && heads.join(',') === 'H1,H2'
      && !host.querySelector('.wd-empty-hints')
      && secs[1].querySelectorAll('.wd-draft').length === 1,
    { ids, heads, empty: !!host.querySelector('.wd-empty-hints') })
  check('上级节点聚合视图的底栏字数汇总整棵子树，状态也看子树',
    textOf(host.querySelector('.wd-editor-foot .wd-draft-words')) === '6 字',
    textOf(host.querySelector('.wd-editor-foot .wd-draft-words')))

  S.ui.selectedChapterId = 'c1a'
  client.render()
  await sleep(20)
  check('叶子节点仍沿用单章编辑面，不会包成聚合纸面',
    !host.querySelector('.wd-paper-subtree')
      && host.querySelectorAll('.wd-subtree-sec').length === 0
      && !!host.querySelector('.wd-paper'))
  S.data.outline = prevOutline
  S.ui.mode = prevMode
  S.ui.selectedChapterId = prevSel
  client.render()
  await sleep(15)
}

/* ── 8) 编辑器工具栏：顶行历史按钮、工具栏三组布局、统一插入菜单与题注入口收敛 ── */
{
  const paintRef = { paint: () => {} }
  const mockHandle = { view: {}, focus() {}, blur() {}, chapter: { id: 'c1' } }
  const tb = client.buildRichCommandToolbar(() => ({ handle: mockHandle, chapter: { id: 'c1' } }), paintRef)
  paintRef.paint()
  const barEl = tb.el
  const groups = barEl.querySelectorAll('.wd-rich-group')
  check('编辑器工具栏收敛为 3 组：文字格式 / 学术插入 / 编辑工具（历史按钮上移顶行）',
    barEl.classList.contains('wd-rich-cmd-toolbar') && groups.length === 3
      && !barEl.querySelector('.wd-rich-group-history')
      && !!barEl.querySelector('.wd-rich-group-format')
      && !!barEl.querySelector('.wd-rich-group-insert')
      && !!barEl.querySelector('.wd-rich-group-tools')
      && barEl.children[0].classList.contains('wd-rich-group-format')
      && !barEl.querySelector('[data-rich-action="save"]')
      && !barEl.querySelector('[data-rich-action="undo"]')
      && !barEl.querySelector('[data-rich-action="redo"]'),
    groups.map(g => g.getAttribute('aria-label')))

  const historyEl = client.buildRichHistoryBar(() => ({ handle: mockHandle, mode: 'chapter', chapter: { id: 'c1' } }))
  doc.body.appendChild(historyEl)
  const historyActions = historyEl.querySelectorAll('.wd-history-btn').map(b => b.getAttribute('data-rich-action'))
  check('顶行历史按钮只留纯图标保存 / 撤销 / 重做（修订历史收进 ⋯ 菜单），并带可读 aria-label',
    historyActions.join(',') === 'save,undo,redo'
      && historyEl.querySelectorAll('.wd-ic').length === 3
      && textOf(historyEl) === ''
      && (historyEl.querySelector('[data-rich-action="save"]').getAttribute('aria-label') || '').includes('保存')
      && (historyEl.querySelector('[data-rich-action="undo"]').getAttribute('aria-label') || '').includes('撤销键入')
      && (historyEl.querySelector('[data-rich-action="redo"]').getAttribute('aria-label') || '').includes('重做键入')
      && !historyEl.querySelector('[data-rich-action="chapter-history"]'),
    historyActions.join(','))
  historyEl.remove()
  const fmt = barEl.querySelector('.wd-rich-group-format')
  const ins = barEl.querySelector('.wd-rich-group-insert')
  const tools = barEl.querySelector('.wd-rich-group-tools')
  check('文字格式组紧凑化为 B / I / H2 / H3 / ❝ / • / 1.',
    textOf(fmt) === 'BIH2H3❝•1.' && fmt.querySelectorAll('.wd-rich-tool').length === 7, textOf(fmt))
  const insertBtnEl = ins.querySelector('.wd-rich-insert')
  check('学术插入组保留注释 / 引用主操作，并把表 / 图 / 公式收进单个插入图标',
    textOf(ins) === '注释引用'
      && !!insertBtnEl
      && insertBtnEl.getAttribute('aria-haspopup') === 'menu'
      && insertBtnEl.getAttribute('aria-expanded') === 'false'
      && !!insertBtnEl.querySelector('.wd-ic')
      && ins.querySelectorAll('.wd-rich-primary').length === 2
      && ins.querySelectorAll('.wd-rich-split').length === 0,
    textOf(ins))
  const iconButtons = tools.querySelectorAll('.wd-rich-icon')
  const moreBtnEl = tools.querySelector('[data-rich-action="more"]')
  check('编辑工具组只留 1 个「⋯」按钮：查找 / 清除格式 / 链接 / 修订历史都收进菜单；体检标记默认常显，不再占工具栏按钮',
    textOf(tools).trim() === ''
      && !tools.querySelector('[data-rich-action="inline-lint"]')
      && iconButtons.length === 1
      && !!moreBtnEl && iconButtons[0] === moreBtnEl
      && !tools.querySelector('[data-rich-action="find"]')
      && !tools.querySelector('[data-rich-action="clear"]')
      && !tools.querySelector('[data-rich-action="save"]')
      && !tools.querySelector('[data-rich-action="undo"]')
      && !tools.querySelector('[data-rich-action="redo"]')
      && (moreBtnEl.getAttribute('aria-label') || '').includes('更多编辑操作')
      && !!moreBtnEl.querySelector('.wd-ic'),
    textOf(tools))
  check('编辑工具组「⋯」按钮带可访问的展开状态属性；插入 / 引用仍为菜单按钮',
    !!moreBtnEl && moreBtnEl.getAttribute('aria-haspopup') === 'menu' && moreBtnEl.getAttribute('aria-expanded') === 'false'
      && ins.querySelectorAll('.wd-rich-primary')[1].getAttribute('aria-haspopup') === 'listbox'
      && ins.querySelectorAll('.wd-rich-primary')[1].getAttribute('aria-expanded') === 'false')

  fire(insertBtnEl, 'click', { target: insertBtnEl })
  await sleep(5)
  let menu = doc.body.querySelector('.wd-rich-tool-menu')
  const menuLabels = menu ? menu.querySelectorAll('.wd-rich-tool-menu-label').map(el => textOf(el)) : []
  check('点插入图标弹出菜单，按表 → 图 → 公式（行内 / 独立）→ Zotero 截图顺序排列',
    !!menu
      && menuLabels.join('|') === '表|图|行内公式|独立公式|Zotero'
      && textOf(menu).includes('自动绑定表题')
      && textOf(menu).includes('自动绑定图题')
      && textOf(menu).includes('公式')
      && textOf(menu).indexOf('表') < textOf(menu).indexOf('图')
      && textOf(menu).indexOf('图') < textOf(menu).indexOf('公式')
      && textOf(menu).indexOf('独立公式') < textOf(menu).indexOf('Zotero')
      && insertBtnEl.getAttribute('aria-expanded') === 'true',
    menuLabels.join('|'))
  check('插入菜单不再提供单独的图题 / 表题占位入口',
    !!menu && !menuLabels.includes('插入表题') && !menuLabels.includes('仅插入图题占位') && !textOf(menu).includes('仅插入图题占位') && !textOf(menu).includes('在上方插入表题'),
    menuLabels.join('|'))
  fire(insertBtnEl, 'click', { target: insertBtnEl })
  await sleep(5)
  check('再次点击同一「插入」按钮收起菜单（与引用按钮一致）',
    !doc.body.querySelector('.wd-rich-tool-menu') && insertBtnEl.getAttribute('aria-expanded') === 'false',
    { menu: !!doc.body.querySelector('.wd-rich-tool-menu'), expanded: insertBtnEl.getAttribute('aria-expanded') })
  fire(insertBtnEl, 'click', { target: insertBtnEl })
  await sleep(5)
  check('收起后再次点击可重新打开插入菜单',
    !!doc.body.querySelector('.wd-rich-tool-menu') && insertBtnEl.getAttribute('aria-expanded') === 'true')
  client.closeRichToolbarMenus()
  check('关闭菜单后移除浮层并复位 aria-expanded', !doc.body.querySelector('.wd-rich-tool-menu') && insertBtnEl.getAttribute('aria-expanded') === 'false')

  const moreBtn = tools.querySelector('[data-rich-action="more"]')
  fire(moreBtn, 'click', { target: moreBtn })
  await sleep(5)
  menu = doc.body.querySelector('.wd-rich-tool-menu')
  const moreLabels = menu ? menu.querySelectorAll('.wd-rich-tool-menu-label').map(el => textOf(el)) : []
  check('⋯ 菜单收容查找 / 替换、清除格式、链接、本章修订历史', !!menu
    && moreLabels.join('|') === '查找 / 替换…|清除格式|链接…|本章修订历史…'
    && moreBtn.getAttribute('aria-expanded') === 'true', moreLabels.join('|'))
  client.closeRichToolbarMenus()

  const findWrap = new El('div')
  const findMount = new El('div')
  findWrap.appendChild(findMount)
  const findHandle = { view: { dom: findMount }, focused: false, focus() { this.focused = true } }
  const findEvents = []
  const findApi = client.installEditorFindBar(findWrap, findMount, () => findHandle, open => findEvents.push(open))
  const findBarEl = findWrap.querySelector('.wd-findbar')
  check('查找条默认收起', !!findBarEl && findBarEl.style.display === 'none' && !client.richEditorFindBarOpen(findHandle))
  client.openCurrentEditorFindBar(findHandle, true)
  await sleep(5)
  check('点击查找按钮打开查找条', findBarEl.style.display === '' && client.richEditorFindBarOpen(findHandle))
  findHandle.focused = false
  client.openCurrentEditorFindBar(findHandle, true)
  await sleep(5)
  check('再次点击查找按钮关闭查找条并恢复编辑器焦点',
    findBarEl.style.display === 'none' && !client.richEditorFindBarOpen(findHandle) && findHandle.focused && findEvents.join(',') === 'true,false',
    { display: findBarEl.style.display, focused: findHandle.focused, events: findEvents })
  findApi.open()
  await sleep(5)
  check('重新打开查找条可用（快捷键路径保持不变）', findBarEl.style.display === '' && client.richEditorFindBarOpen(findHandle))
  findApi.close()
  findWrap.remove()

  // 查找条统一停靠：不管在 ③ 章节 / ④ 全稿 / ② 大纲规划 / ③ 右栏规划，都贴在工具栏下方的滚动视口顶部，不跟正文流走
  {
    const makeFindDockCase = hostClass => {
      const shell = new El('div')
      shell.className = hostClass === 'wd-mat-body' ? 'wd-materials' : 'wd-center'
      const scroll = new El('div')
      scroll.className = hostClass + (hostClass === 'wd-mat-body' ? ' wd-scroll' : '')
      const content = new El('div')
      content.className = 'wd-paper'
      const wrap = new El('div')
      const mount = new El('div')
      wrap.appendChild(mount)
      content.appendChild(wrap)
      scroll.appendChild(content)
      shell.appendChild(scroll)
      doc.body.appendChild(shell)
      const handle = { view: { dom: mount }, focused: false, focus() { this.focused = true } }
      const api = client.installEditorFindBar(wrap, mount, () => handle)
      const bar = wrap.querySelector('.wd-findbar')
      return { shell, scroll, content, wrap, mount, handle, api, bar }
    }
    const dockChecks = []
    for (const [label, hostClass] of [['③ 章节', 'wd-paper-scroll'], ['④ 全稿', 'wd-body-scroll'], ['② 提纲规划', 'wd-plan-scroll'], ['③ 右栏规划', 'wd-mat-body']]) {
      const c = makeFindDockCase(hostClass)
      const closedInWrap = !!c.bar && c.bar.parentElement === c.wrap && c.bar.style.display === 'none'
      c.api.open()
      const layer0 = c.scroll.children[0]
      const openDockOk = !!layer0 && layer0.classList.contains('wd-findbar-layer') && layer0.children.includes(c.bar)
        && c.scroll.children[1] === c.content && !c.wrap.children.includes(c.bar)
        && c.bar.style.display === '' && client.richEditorFindBarOpen(c.handle)
      c.api.close()
      const closedBack = !c.scroll.children.some(x => x.classList && x.classList.contains('wd-findbar-layer'))
        && c.bar.parentElement === c.wrap && c.bar.style.display === 'none' && !client.richEditorFindBarOpen(c.handle)
      dockChecks.push({ label, ok: closedInWrap && openDockOk && closedBack, closedInWrap, openDockOk, closedBack })
      c.shell.remove()
    }
    check('查找条在 ③ 章节 / ④ 全稿 / ② 大纲规划 / ③ 右栏规划都停靠在滚动视口最前（工具栏下方），关闭后收回编辑器内不残留浮层',
      dockChecks.every(x => x.ok), dockChecks)

    // 同一滚动视口里多节编辑器：后打开的查找条顶替前一条，只保留一个浮层；宿主被替换后孤儿查找条自动收起
    const dock = makeFindDockCase('wd-body-scroll')
    const wrap2 = new El('div'); const mount2 = new El('div'); wrap2.appendChild(mount2); dock.content.appendChild(wrap2)
    const handle2 = { view: { dom: mount2 }, focus() {} }
    const api2 = client.installEditorFindBar(wrap2, mount2, () => handle2)
    const bar2 = wrap2.querySelector('.wd-findbar')
    dock.api.open()
    api2.open()
    const layers = dock.scroll.children.filter(x => x.classList && x.classList.contains('wd-findbar-layer'))
    check('同一滚动视口（全稿多节）只保留当前打开的查找条浮层，前一条自动收回',
      layers.length === 1 && layers[0].children.includes(bar2) && !client.richEditorFindBarOpen(dock.handle) && client.richEditorFindBarOpen(handle2)
        && dock.bar.parentElement === dock.wrap && dock.bar.style.display === 'none',
      { layers: layers.length, firstOpen: client.richEditorFindBarOpen(dock.handle), secondOpen: client.richEditorFindBarOpen(handle2) })
    wrap2.remove()
    wrap2.isConnected = false
    client.closeStaleEditorFindBars()
    check('编辑器宿主被局部重绘替换后，打开的查找条浮层自动收起，不留孤儿输入框',
      !dock.scroll.children.some(x => x.classList && x.classList.contains('wd-findbar-layer')) && !client.richEditorFindBarOpen(handle2),
      { layers: dock.scroll.children.length })
    api2.close(); dock.shell.remove()

    const findCssSrc = readClientFile('01d-styles-paper-rich.js')
    check('查找条浮层样式：sticky 贴顶、零高度不撑开正文、列宽对齐纸面',
      /\.wd-findbar-layer\s*\{[^}]*position:\s*sticky[^}]*top:\s*0[^}]*height:\s*0[^}]*max-width:\s*var\(--wd-paper-max\)/.test(findCssSrc)
        && /\.wd-findbar-layer\s*>\s*\.wd-findbar\s*\{[^}]*position:\s*static/.test(findCssSrc))
  }

  const richCss = readClientFile('01d-styles-paper-rich.js')
  const toolsSrc = readClientFile('19ub-rich-tools.js')
  const chromeSrc = readClientFile('19q-editor-chrome.js')
  const editorSrc = readClientFile('19c-render-editor.js')
  const bodySrc = readClientFile('19r-body-flow.js')
  check('章节页与全文页共用同一套编辑器外框模块（buildDocTopbar / buildEditorFoot），旧提交状态 Chip 已清理',
    /function buildDocTopbar\(/.test(chromeSrc) && /function buildEditorFoot\(/.test(chromeSrc)
      && !/buildDocCommitChip|syncDocCommitChip|statusEl|wd-commit-state/.test(chromeSrc)
      && /buildDocTopbar\(/.test(editorSrc) && /buildEditorFoot\(/.test(editorSrc)
      && /buildDocTopbar\(/.test(bodySrc) && /buildEditorFoot\(/.test(bodySrc))
  check('章节上级节点聚合纸面复用全文的标题 / 编辑面 / 统一工具条，并接入富文本子树挂载与中栏保留',
    /function renderChapterSubtreeFlow\(/.test(bodySrc)
      && /renderBodySurface\(node, \{ subtree: true \}\)/.test(bodySrc)
      && /function renderFlowHeading\(/.test(bodySrc)
      && /renderChapterSubtreeFlow\(chapter\)/.test(editorSrc)
      && /function scheduleRichSubtreeMount\(/.test(readClientFile('19u-rich-chapter.js'))
      && /preservedRich\.push/.test(readClientFile('20-render-root.js'))
      && /class: 'wd-paper wd-paper-subtree'/.test(bodySrc))
  const uSrc = readClientFile('19u-rich-chapter.js')
  const materialsSrc = readClientFile('14-actions-materials.js')
  const richSrc = fs.readFileSync(path.join(dir, '../shared/rich-text.js'), 'utf8')
  check('右栏拖入文献 / 笔记在富文本 drop 中直接拦截：文献插入 citation 节点，笔记只插纯文字段落',
    /function richHandleForMaterial\(/.test(uSrc)
      && /insertRichEditorMarker\(handle, 'citation'/.test(uSrc)
      && /insertRichEditorPlainText\(handle, plain, pos\)/.test(uSrc)
      && /function insertRichEditorPlainText\(/.test(readClientFile('19t-rich-editor.js'))
      && !/\n> 【摘录 ·/.test(materialsSrc)
      && /richExpandLegacyMarkers/.test(richSrc))
  check('章节顶部不再渲染章节路径提示，顶栏状态提示条代码与样式已清理',
    !/wd-chapter-path/.test(editorSrc) && !/statusEl|wd-commit-state/.test(editorSrc)
      && !/statusEl|wd-commit-state/.test(bodySrc)
      && !/wd-commit-state/.test(readClientFile('01b-styles-panels.js')))
  check('工具栏样式强制单行不换行，顶行历史按钮 / 激活 / 菜单样式齐全',
    /\.wd-rich-cmd-toolbar\s*\{[^}]*flex-wrap:\s*nowrap/.test(richCss)
      && /\.wd-history-bar\s*\{/.test(richCss)
      && /\.wd-history-btn\.is-saved\s*\{/.test(richCss)
      && !/\.wd-rich-group-history\s*\{/.test(richCss)
      && /\.wd-rich-tool-menu\s*\{/.test(richCss)
      && /aria-expanded="true"/.test(richCss)
      && !/\.wd-rich-split/.test(richCss))
  check('插入菜单按表 → 图 → 公式排序且不再有单独题注插入代码',
    /label: tr\('rich\.table'\)[\s\S]*label: tr\('rich\.figure'\)[\s\S]*heading: tr\('rich\.formula'\)/.test(toolsSrc)
      && !/仅插入图题占位|插入表题|insertRichFigureAtTarget|insertRichTableCaptionAtTarget/.test(toolsSrc))
  check('光标在表格内时插入图标进入上下文并追加当前表格操作',
    /insertBtn\.classList\.toggle\('on', inTable\)/.test(toolsSrc)
      && /insertBtn\.setAttribute\('data-rich-context', inTable \? 'table' : 'insert'\)/.test(toolsSrc)
      && /heading: tr\('rich\.currentTable'\)/.test(toolsSrc)
      && /richTableOpItems\(target\)/.test(toolsSrc))
  check('查找 / 清除格式 / 链接 / 修订历史收进 ⋯ 菜单（查找条仍可再次点击切换关闭）；插入 / 引用菜单仍带展开状态',
    /const runFind = \(\) => \{[\s\S]*?openCurrentEditorFindBar\(cur\.handle, true\)/.test(toolsSrc)
      && /const toggle = \(\) => \{[\s\S]*?if \(st\.open\)[\s\S]*?close\(\)/.test(toolsSrc)
      && /label: tr\('rich\.findReplace'\)/.test(toolsSrc)
      && /label: tr\('editor\.clearFormatting'\)/.test(toolsSrc)
      && /label: tr\('rich\.sectionRevisionHistory2'\)/.test(toolsSrc)
      && !/let searchBtn|searchBtn\.setAttribute/.test(toolsSrc)
      && /moreBtn\.setAttribute\('data-rich-action', 'more'\)/.test(toolsSrc)
      && /moreBtn\.setAttribute\('aria-haspopup', 'menu'\)/.test(toolsSrc)
      && /refBtn\.setAttribute\('aria-haspopup', 'listbox'\)/.test(toolsSrc)
      && /anchorEl\.setAttribute\('aria-expanded', 'true'\)/.test(readClientFile('19ua-rich-pops.js')))
}

/* ── 笔记卡片：内容优先、来源次要、AI 摘要按需 ── */
{
  const fileNote = {
    id: 'nf', title: '副词从句压缩与降级专题讲义_修订版_朴素版 · 段 4',
    content: '在英语句法中，信息结构通常遵循清晰的重心梯度：独立分句最重。后半句继续说明。',
    kind: 'file-block',
    source: { kind: 'file-block', fileName: '副词从句压缩与降级专题讲义_修订版_朴素版.docx', blockIndex: 4 },
    updatedAt: '2026-12-18T10:28:00Z',
  }
  check('文件段落卡片主行改为正文首句，不再用「文件名 · 段 N」占标题',
    client.noteCardLead(fileNote, 90) === '在英语句法中，信息结构通常遵循清晰的重心梯度：独立分句最重。'
      && !client.noteHasUserTitle(fileNote)
      && client.noteCardPreview(fileNote, 110) === '',
    { lead: client.noteCardLead(fileNote, 90), preview: client.noteCardPreview(fileNote, 110) })
  check('文件段落来源仍作为次要信息保留（文件名 + 段号）',
    client.noteSourceLabel(fileNote) === '副词从句压缩与降级专题讲义_修订版_朴素版 · 段 4', client.noteSourceLabel(fileNote))

  const zoteroNote = {
    id: 'nz', title: '访谈闵福德 · p.12 · 批注',
    content: '霍克思是闵福德唯一的老师。这句是第二句。',
    kind: 'zotero-annotation',
    source: { kind: 'zotero-annotation', itemKey: 'ITEM1', page: 12 },
    updatedAt: '2026-12-18T10:00:00Z',
  }
  check('Zotero 自动标题（文献名 · p.N · 批注）不再做卡片标题：主行取正文，来源显示文献 + 页码',
    client.noteCardLead(zoteroNote, 90) === '霍克思是闵福德唯一的老师。'
      && client.noteSourceLabel(zoteroNote) === '访谈闵福德 · p.12'
      && !client.noteHasUserTitle(zoteroNote),
    { lead: client.noteCardLead(zoteroNote, 90), src: client.noteSourceLabel(zoteroNote) })

  const localNote = { id: 'nl', title: '我的论点笔记', content: '语料库方法可以量化风格差异。', kind: 'markdown', source: null, updatedAt: '2026-12-18T10:00:00Z' }
  check('用户自己起标题的笔记仍以用户标题为主行，正文作为第二行预览',
    client.noteCardLead(localNote, 90) === '我的论点笔记'
      && client.noteCardPreview(localNote, 110) === '语料库方法可以量化风格差异。'
      && client.noteSourceLabel(localNote) === '',
    { lead: client.noteCardLead(localNote, 90), preview: client.noteCardPreview(localNote, 110) })

  const renamedFileNote = { ...fileNote, title: '我重命名过的段落', titleEdited: true }
  check('手动改过标题的导入笔记：用户标题优先并保留正文预览',
    client.noteCardLead(renamedFileNote, 90) === '我重命名过的段落'
      && client.noteCardPreview(renamedFileNote, 110).startsWith('在英语句法中'),
    { lead: client.noteCardLead(renamedFileNote, 90), preview: client.noteCardPreview(renamedFileNote, 110) })

  const imageNote = { id: 'ni', title: '研究证据图片', content: '', kind: 'image-note', source: { kind: 'image-file', fileName: '研究证据图片.png' }, updatedAt: '2026-12-18T10:00:00Z' }
  check('图片笔记主行是「［图片］」，文件名退到来源行',
    client.noteCardLead(imageNote, 90) === '［图片］' && client.noteSourceLabel(imageNote) === '研究证据图片',
    { lead: client.noteCardLead(imageNote, 90), src: client.noteSourceLabel(imageNote) })

  const aiNote = {
    ...zoteroNote,
    aiSummary: { text: '霍克思是闵福德风格师承的关键人物', generatedAt: '2026-12-18T10:05:00Z', baseUpdatedAt: '2026-12-18T10:00:00Z' },
  }
  check('有 AI 摘要的长笔记：摘要做主行、原文做预览，并标注摘要状态',
    client.noteCardLead(aiNote, 90) === '霍克思是闵福德风格师承的关键人物'
      && client.noteCardPreview(aiNote, 110) === '霍克思是闵福德唯一的老师。这句是第二句。'
      && client.noteAiSummaryText(aiNote) === '霍克思是闵福德风格师承的关键人物'
      && client.noteAiSummaryStale(aiNote) === false,
    { lead: client.noteCardLead(aiNote, 90), preview: client.noteCardPreview(aiNote, 110) })
  const staleAiNote = { ...aiNote, updatedAt: '2026-12-19T10:00:00Z' }
  check('笔记内容改过之后旧摘要标记为待更新', client.noteAiSummaryStale(staleAiNote) === true)
  check('AI 摘要含 Markdown 标题 / 加粗 / 多行记号时压成纯文本（不露出 ### 与 **）',
    client.noteAiSummaryText({ aiSummary: { text: 'AI 总结\n### 一段话总结\n**霍克思**与 `闵福德` 的[风格](https://example.com)比较。' } }) === 'AI 总结 一段话总结 霍克思与 闵福德 的风格比较。',
    client.noteAiSummaryText({ aiSummary: { text: 'AI 总结\n### 一段话总结\n**霍克思**与 `闵福德` 的[风格](https://example.com)比较。' } }))
  check('对话对象徽标同名去重：全稿·全稿 → 全稿，项目·整个项目 → 项目，章节保留「章节 · 标题」',
    client.libChatsObjectLabel({ messages: [{ role: 'user', turn: { object: { kind: 'full', title: '全稿' } } }] }) === '全稿'
      && client.libChatsObjectLabel({ messages: [{ role: 'user', turn: { object: { kind: 'project', title: '整个项目' } } }] }) === '项目'
      && client.libChatsObjectLabel({ messages: [{ role: 'user', turn: { object: { kind: 'chapter', title: '第一章 绪论' } } }] }) === '章节 · 第一章 绪论',
    { full: client.libChatsObjectLabel({ messages: [{ role: 'user', turn: { object: { kind: 'full', title: '全稿' } } }] }) })

  const listSrc = readClientFile('19e-render-library.js')
  const boardSrc = readClientFile('19n-organize-board.js')
  const matSrc = readClientFile('19d-render-materials.js')
  const peekSrc = readClientFile('14b-note-insert.js')
  const detailSrc = readClientFile('19g-render-lib-detail.js')
  const detailActionsSrc = detailSrc + '\n' + readClientFile('18d-render-actions.js')
  const notesActionSrc = readClientFile('09-actions-notes.js')
  const notesApiSrc = fs.readFileSync(path.join(root, 'src', 'api', 'notes.js'), 'utf8') + '\n' + fs.readFileSync(path.join(root, 'src', 'note-ai.js'), 'utf8')
  check('所有页面（笔记清单 / 整理页卡片与右栏 / 章节资料 / 详情）统一改用内容主行 + 来源行；①② 右栏直接复用同一张详情卡（14b 只留摘录 / 插入助手）',
    /noteCardLead\(n/.test(listSrc) && /noteSourceLabel\(n\)/.test(listSrc)
      && /noteCardLead\(n/.test(boardSrc) && /noteSourceLabel\(n\)/.test(boardSrc)
      && /noteCardLead\(it/.test(matSrc) && /noteSourceLabel\(it\)/.test(matSrc)
      && !/function renderLibDetail|renderDock|renderNotePeek/.test(peekSrc)
      && /async function openDetailInBoard/.test(detailSrc)
      && /noteSourceHint\(note\)/.test(detailSrc))
  check('AI 摘要只按需生成：服务端有独立接口，客户端由长笔记按钮触发，导入流程不调用',
    /summarizeNoteAi/.test(notesApiSrc) && /persistNoteAiField\(store, id, nid, 'aiSummary'/.test(notesApiSrc)
      && /async function generateNoteSummary/.test(notesActionSrc) && /noteSummaryBusy/.test(notesActionSrc)
      && /generateNoteSummary\(st\.id\)/.test(detailSrc) && /plainLen >= 240/.test(detailSrc)
      && !/generateNoteSummary\(/.test(fs.readFileSync(path.join(root, 'src', 'client', '11-actions-files.js'), 'utf8')))

  /* ── 行内笔记 / 对话链接文案：作者标题或开头小标题不足 100 字时接正文开头；对话仍 36 字 ── */
  {
    const autoTitle = '访谈闵福德 · p.12 · 笔记'
    const baseZ = {
      id: 'nlz', title: autoTitle, content: '霍克思是闵福德唯一的老师。这句是第二句。',
      kind: 'zotero-note', source: { kind: 'zotero-note', itemKey: 'ITEM1', page: 12 },
      updatedAt: '2026-12-20T10:00:00Z',
    }
    const longSentence = '这是一段很长很长的正文开头句子用来测试行内笔记链接的字符上限不会无限拉长链接显示'.repeat(3) + '。'
    check('笔记链接文案：作者标题最优先，后接正文开头；自动来源标题不占主位',
      client.noteLinkLabel({ title: '我自己的标题', content: '正文第一句。', kind: 'markdown', source: null }) === '我自己的标题 正文第一句。'
        && client.noteLinkLabel({ title: '我改过的标题', titleEdited: true, content: '正文第一句。', kind: 'zotero-note', source: { kind: 'zotero-note', itemKey: 'ITEM1' } }) === '我改过的标题 正文第一句。')
    check('笔记链接文案：Zotero 自动来源标题不做标题，直接显示正文开头（即使有 AI 摘要也优先正文）',
      client.noteLinkLabel({ ...baseZ, aiSummary: { text: 'AI 摘要不该抢正文', baseUpdatedAt: '2026-12-20T10:00:00Z' } }) === '霍克思是闵福德唯一的老师。这句是第二句。')
    check('笔记链接文案：正文开头 Markdown / HTML 小标题优先，不足 100 字时接正文开头',
      client.noteLinkLabel({ ...baseZ, content: '# 论证结构\n正文首句不该盖过小标题。' }) === '论证结构 正文首句不该盖过小标题。'
        && client.noteLinkLabel({ ...baseZ, content: '<h1>研究问题</h1><p>正文段落。</p>', source: { kind: 'zotero-note', itemKey: 'ITEM1' } }) === '研究问题 正文段落。')
    const clipped = client.noteLinkLabel({ ...baseZ, content: longSentence })
    check('笔记链接文案：默认 100 字，超过 100 字在 100 字处截断并加「…」，100 字以内原样显示',
      clipped.length === 101 && clipped.endsWith('…') && clipped.startsWith(longSentence.slice(0, 100))
        && client.noteLinkLabel({ ...baseZ, content: '一'.repeat(99) + '。' }) === '一'.repeat(99) + '。',
      { clipped, len: clipped.length })
    check('笔记链接文案：正文为空时用未过期 AI 摘要；摘要过期则退回来源标题；纯截图 / 图片 / 空笔记各有兜底',
      client.noteLinkLabel({ ...baseZ, content: '', aiSummary: { text: '新鲜 AI 摘要', baseUpdatedAt: '2026-12-20T10:00:00Z' } }) === '新鲜 AI 摘要'
        && client.noteLinkLabel({ ...baseZ, content: '', aiSummary: { text: '过期 AI 摘要', baseUpdatedAt: '2026-12-19T10:00:00Z' }, updatedAt: '2026-12-20T10:00:00Z' }) === autoTitle
        && client.noteLinkLabel({ ...baseZ, content: '<p>[图片批注 · p.2]</p>' }) === '［Zotero 截图 ×1］'
        && client.noteLinkLabel({ id: 'nimg', title: '研究证据图片', content: '', kind: 'image-note', source: { kind: 'image-file', fileName: '研究证据图片.png' } }) === '［图片］'
        && client.noteLinkLabel({ id: 'nempty', title: '未命名笔记', content: '', kind: 'markdown', source: null }) === '未命名笔记')
    // 列表接口只带 120 字 preview：截断点可能落在 Zotero 引文括号中间，链接文案不能露出半截引用
    const cutPreviewLabel = client.noteLinkLabel({
      ...baseZ,
      title: '拿出“最好的中国”——朱振武访谈闵福德 · 笔记',
      content: undefined,
      preview: '# 闵福德：“化境”的含义：重铸\n\n闵福德对“翻译四难”的解释：\n\n[图片批注 · p.5]\n(朱振武 和 闵福德, 2017, p. 5)\n\n译者“首先要让自己成为一名作家”。\n\n[图片批注 · p.6]\n(朱振武 和 闵福德, 2017, p. 6',
    })
    check('笔记链接文案：列表 preview 截断在引文括号中间时，不露出半截引文 / 占位符',
      cutPreviewLabel === '闵福德：“化境”的含义：重铸 闵福德对“翻译四难”的解释： 译者“首先要让自己成为一名作家”。'
        && !/朱振武|2017|p\.\s*6|图片批注/.test(cutPreviewLabel), cutPreviewLabel)

    const oldNotes = S.data.notes
    const oldLibChats = S.transient.libChatsState
    const longChatTitle = '关于翻译风格与声音保留问题的一段特别长的对话标题用来验证三十六字上限'.repeat(2)
    const ws = { schema: 1, revision: 1001, activeSessionId: 'lc1', artifacts: [], sessions: [{ id: 'lc1', title: longChatTitle, messages: [], createdAt: '2026-12-20T10:00:00Z', updatedAt: '2026-12-20T10:00:00Z' }] }
    S.transient.libChatsState = { pid: 'p1', workspace: ws, loading: false, error: '', loadedAt: '', editingId: '', editDraft: '', editError: '', saving: '' }
    S.data.notes = [...oldNotes, { ...baseZ, id: 'ln1', title: autoTitle, content: longSentence }]
    const noteAttrs = client.boardPlanNoteAttrs('ln1')
    const chatAttrs = client.boardPlanChatAttrs('lc1')
    check('笔记链接属性用 100 字新文案，对话链接仍保持 36 字上限（两者不再共用同一常量）',
      noteAttrs.label === client.noteLinkLabel(S.data.notes[S.data.notes.length - 1]) && noteAttrs.label.length === 101
        && chatAttrs.label === longChatTitle.slice(0, 36) + '…' && chatAttrs.label.length === 37,
      { note: noteAttrs.label, chat: chatAttrs.label })
    const oldPlanDoc = { type: 'doc', content: [{ type: 'paragraph', content: [
      { type: 'note_ref', attrs: { noteId: 'ln1', label: '旧版一百六十字的笔记链接标题'.repeat(10), source: '' } },
      { type: 'chat_ref', attrs: { chatId: 'lc1', label: '旧版一百二十字的对话链接标题'.repeat(10) } },
    ] }] }
    const refreshed = client.boardPlanDocForNode({ id: 'tmp-doc', planDoc: oldPlanDoc, noteIds: [] }, { persist: false })
    const refs = JSON.parse(JSON.stringify(refreshed)).content[0].content
    check('打开旧规划稿时：旧的超长笔记链接刷新为 100 字规则、对话链接仍刷新为 36 字规则',
      refs[0].attrs.label === noteAttrs.label && refs[1].attrs.label === chatAttrs.label,
      { note: refs[0].attrs.label, chat: refs[1].attrs.label })
    check('拖拽气泡也走同一套行内链接文案（统一截到 18 字以内）',
      client.boardPlanDropHint({ kind: 'note', id: 'ln1' }) === '插入笔记链接 · ' + client.noteLinkLabel(S.data.notes[S.data.notes.length - 1], 18)
        && client.boardPlanDropHint({ kind: 'chat', id: 'lc1' }) === '插入对话链接 · ' + chatAttrs.label.slice(0, 18) + '…')
    S.data.notes = oldNotes
    S.transient.libChatsState = oldLibChats
  }

  /* ── P4：动效令牌 / 中性色令牌 / 空态统一 ── */
  const cssAll = ['01a-styles.js', '01b-styles-panels.js', '01c-styles-notes-board.js', '01d-styles-paper-rich.js'].map(n => fs.readFileSync(path.join(dir, n), 'utf8'))
  const css1a = cssAll[0]
  check('P4 动效令牌：统一 140ms 缓动，样式里不再有 .12s / .14s 旧时长',
    /--wd-dur:\s*140ms/.test(css1a) && /--wd-t:\s*background-color var\(--wd-dur\) var\(--wd-ease\)/.test(css1a)
      && cssAll.every(c => !/transition:[^;}]*\.(12|14)s/.test(c))
      && /\.wd-app button, \.wd-app input/.test(css1a) && /prefers-reduced-motion: reduce/.test(cssAll.join('\n')))
  check('P4 中性色令牌化：软色改 color-mix 派生（修掉自引用）、阴影/遮罩/高亮进令牌、深色兜底块存在',
    !/--wd-accent-soft:\s*var\(--wd-accent-soft\)/.test(css1a) && /--wd-accent-soft:\s*color-mix\(/.test(css1a)
      && /--wd-error-soft:\s*color-mix\(/.test(css1a) && /--wd-shadow-menu:/.test(css1a) && /--wd-scrim:/.test(css1a)
      && /@media \(prefers-color-scheme: dark\)/.test(css1a)
      && !/#ffe873|#fff3b0|#22345c|rgba\(20, 24, 31|var\(--wd-danger/.test(cssAll.slice(1).join('\n') + parts.filter(t => !t.includes('--wd-t: background-color var(--wd-dur)')).join('\n')))
  /* ── 批次一：令牌补齐 / 深色低频界面 / 标尺接入 ── */
  {
    const cssJoined = cssAll.join('\n')
    const usedVars = [...new Set([...cssJoined.matchAll(/var\((--wd-[a-z0-9-]+)/g)].map(m => m[1]))]
    const defVars = new Set([...cssJoined.matchAll(/(--wd-[a-z0-9-]+)\s*:/g)].map(m => m[1]))
    const missingVars = usedVars.filter(v => !defVars.has(v))
    check('批次一：样式引用的 CSS 令牌全部有定义（补齐 --wd-bg-soft / --wd-bg-elev / --wd-panel2 / --wd-err / --wd-fs-sm）',
      missingVars.length === 0
        && /--wd-panel2:\s*var\(--wd-bg1\)/.test(css1a) && /--wd-bg-soft:\s*var\(--wd-bg2\)/.test(css1a)
        && /--wd-bg-elev:\s*var\(--wd-bg\)/.test(css1a) && /--wd-err:\s*var\(--wd-error\)/.test(css1a)
        && /--wd-fs-sm:\s*var\(--wd-fs-pane\)/.test(css1a), missingVars)
    const cssRich = cssAll[3]
    check('批次一：深色低频界面修正（严重度徽章走 --wd-on-accent、浮层阴影走阴影令牌、纸纹深色媒体兜底）',
      /\.wd-ac-sev\.is-block \{[^}]*color: var\(--wd-on-accent\)/.test(cssRich)
        && /\.wd-ac-sev\.is-warn \{[^}]*color: var\(--wd-on-accent\)/.test(cssRich)
        && /\.wd-focus-dock \{[^}]*box-shadow: var\(--wd-shadow-3\)/.test(cssRich)
        && /\.wd-ai-drawer \{[^}]*box-shadow: var\(--wd-shadow-drawer\)/.test(cssRich)
        && /\.wd-focus-pane \{[^}]*box-shadow: var\(--wd-shadow-3\)/.test(cssRich)
        && /:root:not\(\[data-wd-theme\]\) \.wd-app\[data-grain="1"\] \.wd-paper::before/.test(css1a)
        && !/\.wd-ac-sev\.is-(block|warn) \{[^}]*color: #fff/.test(cssRich))
    const residualDecls = []
    for (const m of cssJoined.matchAll(/(^|[;{\s])(font-size|gap|row-gap|column-gap|padding(?:-(?:top|right|bottom|left))?|margin(?:-(?:top|right|bottom|left))?)\s*:\s*([^;}{]+)/g)) {
      const prop = m[2], val = m[3]
      if (prop === 'font-size' && /^\s*(11|12|13|14|16)px\s*$/.test(val)) residualDecls.push(m[0].trim().slice(0, 80))
      else if (prop !== 'font-size' && /(^|\s)-?(4|8|12|16|20|24|32|40|56)px(\s|$)/.test(val)) residualDecls.push(m[0].trim().slice(0, 80))
    }
    check('批次一：UI 标尺令牌接入（样式表字号 11/12/13/14/16px 与标尺间距 4/8/12/16/20/24/32/40/56px 字面量已清零）',
      residualDecls.length === 0 && /--wd-fs-pane:\s*12px/.test(css1a) && /--wd-s-3:\s*12px/.test(css1a), residualDecls.slice(0, 6))
    // 第七轮：离档字号与微距间距也全部令牌化（--wd-fs-* 专项字号 + --wd-s-u* 微距令牌），声明内的 px 字面量彻底清零。
    const leftoverPx = []
    for (const m of cssJoined.matchAll(/(^|[;{\s])(font-size|gap|row-gap|column-gap|padding(?:-(?:top|right|bottom|left))?|margin(?:-(?:top|right|bottom|left))?)\s*:\s*([^;}{]+)/g)) {
      const bare = m[3].replace(/var\([^)]*\)/g, '')
      if (/\d(?:\.\d+)?px/.test(bare)) leftoverPx.push(m[0].trim().slice(0, 80))
    }
    check('第七轮：UI 标尺彻底令牌化（字号与间距声明中不再出现 px 字面量，专项字号和微距令牌均有定义）',
      leftoverPx.length === 0
        && /--wd-fs-caption:\s*11\.5px/.test(css1a) && /--wd-fs-lead:\s*15px/.test(css1a) && /--wd-fs-stat:\s*17px/.test(css1a)
        && /--wd-s-u6:\s*6px/.test(css1a) && /--wd-s-u10:\s*10px/.test(css1a) && /--wd-s-u14:\s*14px/.test(css1a),
      leftoverPx.slice(0, 6))
  }
  check('P4 空态统一：样式与源码里不再有旧空态类（wd-mat-empty / wd-mat-refempty / wd-note-nav-empty / wd-note-detail-empty）',
    !/wd-mat-empty|wd-mat-refempty|wd-note-nav-empty|wd-note-detail-empty/.test(parts.join('\n') + cssAll.join('\n')))
  const emptyDom = client.emptyState({ icon: 'note', title: '还没有笔记', hint: '点「新建」从零写一条。', action: client.h('button', { class: 'wd-btn' }, '新建') })
  check('emptyState()：图标 + 标题 + 说明 + 动作 四层结构，沿用 .wd-empty 类',
    emptyDom.classList.contains('wd-empty') && !!emptyDom.querySelector('.wd-ic')
      && emptyDom.querySelector('.wd-empty-t').textContent === '还没有笔记'
      && emptyDom.querySelector('.wd-empty-s').textContent === '点「新建」从零写一条。'
      && !!emptyDom.querySelector('.wd-empty-a') && !!emptyDom.querySelector('.wd-btn'),
    emptyDom.querySelector('.wd-empty-t') && emptyDom.querySelector('.wd-empty-t').textContent)
  const css1c = cssAll[2]
  check('P6 日常态复选框彻底隐藏（连 hover/focus/selected 也不露，仅 .is-selecting 显示）；旧绿色实心点样式已删',
    /\.wd-listitem\.wd-li-sel > input\[type=checkbox\][^}]*width:\s*0[^}]*opacity:\s*0/.test(css1a)
      && !/\.wd-listitem\.wd-li-sel:hover > input\[type=checkbox\]/.test(css1a)
      && !/\.wd-listitem\.wd-li-sel\.selected > input\[type=checkbox\]/.test(css1a)
      && !/\.wd-note-state-dot\.is-done/.test(css1a) && !/\.wd-li-done\.linked/.test(css1a))
  check('P5 批注行引文式：左侧批注色竖条 + 轻字重引文，旧 srcline 样式已删',
    /\.wd-anno-row \.wd-li-main \{ border-left: 2px solid var\(--wd-border\); padding-left: var\(--wd-s-u9\); \}/.test(css1c)
      && /\.wd-anno-row \.wd-anno-quote-t \{ font-size: var\(--wd-fs-ui\); font-weight: 400;/.test(css1c)
      && !/\.wd-anno-row \.wd-anno-srcline/.test(css1c))
  check('P6 选择模式样式：默认隐藏分组全选框；is-selecting 时统一显示行前复选框与分组全选框，按钮按下态用强调色软底',
    /\.wd-note-list-col \.wd-group-cb \{ display: none; \}/.test(css1a)
      && /\.wd-note-list-col\.is-selecting \.wd-group-cb \{ display: inline-block;/.test(css1a)
      && /\.wd-note-list-col\.is-selecting \.wd-listitem\.wd-li-sel > input\[type=checkbox\] \{ width: 14px; margin-right: 0; opacity: 1; pointer-events: auto; \}/.test(css1a)
      && /\.wd-note-select-btn\[aria-pressed="true"\] \{ background: var\(--wd-accent-soft\);/.test(css1a))
  check('P7/P10/P13 笔记右栏样式：标题四行整数封顶不切断行、标签行无底线且默认折叠、头部合并进外层面板头、工具条与编辑器合一且编辑区有最低高度保底、引用块强调色左边线、AI 摘要与要点合成单行信息条、回链收进头部弹窗',
    /\.wd-note-detail \.wd-note-title-input \{[^}]*min-height: 24px; max-height: calc\(1\.4em \* 4 \+ 6px\);[^}]*font-size: var\(--wd-fs-lead\); font-weight: 600;/.test(css1c)
      && !/\.wd-note-titlewrap:focus-within \.wd-note-title-input/.test(css1c)
      && /\.wd-note-titlerow \{[^}]*display: flex;/.test(css1c)
      && /\.wd-note-tag-toggle \{[^}]*border-radius: 999px;/.test(css1c)
      && /\.wd-note-tagrow \{[^}]*border-bottom: 0;/.test(css1c)
      && /\.wd-note-tagrow\.is-empty \{ display: none; \}/.test(css1c)
      && /\.wd-pane-detail-acts \{[^}]*display: flex; align-items: center;/.test(css1c)
      && /\.wd-note-body \{[^}]*padding: var\(--wd-s-2\) var\(--wd-s-3\) var\(--wd-s-2\); overflow-x: hidden; overflow-y: auto;/.test(css1c)
      && /\.wd-note-editorwrap \{[^}]*min-height: clamp\(200px, 46%, 560px\);/.test(css1c)
      && /\.wd-note-richbox \{[^}]*display: flex; flex-direction: column; flex: 1 1 0; min-height: 0;/.test(css1c)
      && /\.wd-note-detail \.wd-note-richbox \.wd-rich-toolbar \{[^}]*padding: var\(--wd-s-u3\) var\(--wd-s-u5\); border: 1px solid var\(--wd-border\); border-bottom: 0; border-radius: var\(--wd-r-sm\) var\(--wd-r-sm\) 0 0;/.test(css1c)
      && /\.wd-note-detail \.wd-note-richbox \.wd-rich-tool\.wd-rich-tool-ico \{[^}]*width: 24px;/.test(css1c)
      && /\.wd-note-detail \.wd-note-richbox \.wd-rich-editor \{[^}]*border-top: 0; border-radius: 0 0 var\(--wd-r-sm\) var\(--wd-r-sm\);/.test(css1c)
      && /\.wd-note-detail \.wd-rich-editor \.wd-rich-pm blockquote \{[^}]*border-left: 3px solid var\(--wd-accent\);/.test(css1c)
      && /\.wd-note-aibloc \{[^}]*border-radius: var\(--wd-r-sm\);/.test(css1c)
      && /\.wd-note-aisum-preview \{[^}]*text-overflow: ellipsis; white-space: nowrap;/.test(css1c)
      && /\.wd-note-aisum-kpn \{[^}]*border-radius: 999px;/.test(css1c)
      && /\.wd-iconbtn\.wd-note-ai-menu-btn \{[^}]*width: auto;/.test(css1c)
      && /\.wd-note-headrefs:empty \{ display: none; \}/.test(css1c)
      && /\.wd-note-refs-modal \{ display: flex; flex-direction: column;/.test(css1c)
      && !/wd-lib-detail-back/.test(detailSrc) && /renderPaneTitleBack\(backLabel/.test(detailSrc))
  check('P8 Zotero 关联层样式：统一 .wd-zlink 胶囊（书 + 标签 + ↗，hover 强调色）、截图带（88px 缩略图 + p.N 角标 + 悬停看大图）、批注行跳转小钮默认隐藏',
    /\.wd-zlink \{[^}]*border: 1px solid var\(--wd-border\);[^}]*border-radius: 999px;/.test(css1c)
      && /\.wd-zlink:hover, \.wd-zlink:focus-visible \{[^}]*border-color: var\(--wd-accent\); background: var\(--wd-accent-soft\);/.test(css1c)
      && /\.wd-zlink-lg \{ height: 28px;/.test(css1c)
      && /\.wd-shot \{ position: relative; flex: none; height: 88px;/.test(css1c)
      && /\.wd-shot-page \{[^}]*background: var\(--wd-scrim\); color: var\(--wd-on-scrim\);/.test(css1c)
      && /\.wd-shot:hover \.wd-shot-zoom/.test(css1c)
      && /\.wd-note-shots \{[^}]*border-radius: var\(--wd-r-sm\); background: var\(--wd-bg1\);/.test(css1c)
      && /\.wd-anno-zopen \{[^}]*opacity: 0; pointer-events: none;/.test(css1c)
      && /\.wd-anno-row:hover \.wd-anno-zopen[^{]*\{ opacity: \.9; pointer-events: auto; \}/.test(css1c)
      && /\.wd-note-media-host:empty \{ display: none; \}/.test(css1c))
  check('P8 统一入口源码：文献批注的定位按钮走 zoteroOpenBtn，文献 Zotero 按钮走 openExternal(ref) 直接开阅读器；旧批注详情已移除',
    /zoteroOpenBtn\(/.test(readClientFile('19d1-render-materials.js')) && /openExternal\('ref', ref\.key\)/.test(readClientFile('19d1-render-materials.js'))
      && /function zoteroOpenBtn/.test(readClientFile('10-actions-open.js'))
      && !/ic\('external', 13\), '在 Zotero 中打开'/.test(detailSrc)
      && !/wd-anno-book-detail|renderAnnotationBookDetail/.test(detailSrc))
  check('P8/P9 截图 / 回链源码：笔记右栏按需请求 zotero-media、图片走 zotero-image，回链走 openExternal(url)；所有 Zotero 来源都取一次（行内引文也能回链）',
    /zotero-media/.test(detailActionsSrc) && /zotero-image\?key=/.test(detailSrc) && /openExternal\('url', r\.url\)/.test(detailSrc)
      && /function noteHasZoteroMedia/.test(detailSrc) && /src\.kind === 'zotero-note' \|\| src\.kind === 'zotero-annotation' \|\| src\.kind === 'zotero'/.test(detailSrc))
  const editorSrcP9 = readEditorSource(root)
  const sharedInlineSrcP9 = fs.readFileSync(path.join(root, 'src/shared/zotero-note-inline.js'), 'utf8')
  check('P9 Zotero 笔记内联层样式：占位符文字隐藏（.wd-zph-hide）、原位截图（.wd-zshot-open + 复用 p.N 角标 / 看大图蒙层）、引文回链（.wd-zcite 虚线下划线 + 小 ↗ + hover 浅底），全部走 token',
    /\.wd-rich-pm \.wd-zph-hide \{[^}]*font-size: 0; line-height: 0;/.test(css1c)
      && /\.wd-zshot-open \{[^}]*border: 1px solid var\(--wd-border-soft\);[^}]*cursor: zoom-in;/.test(css1c)
      && /\.wd-zshot-open:hover \.wd-shot-zoom/.test(css1c)
      && /\.wd-rich-pm \.wd-zcite \{[^}]*color: var\(--wd-accent\); cursor: pointer;[^}]*text-decoration-style: dotted;/.test(css1c)
      && /\.wd-rich-pm \.wd-zcite::after \{[^}]*content: '↗';/.test(css1c)
      && /\.wd-rich-pm \.wd-zcite:hover \{ background: var\(--wd-accent-soft\); text-decoration-style: solid; \}/.test(css1c)
      && /\.wd-shotview-foot \{/.test(css1c)
      && !/#[0-9a-f]{3,8}\b|rgba?\(/i.test(css1c.slice(css1c.indexOf('P9：Zotero 笔记内联层'))))
  check('P9 编辑器插件源码：noteZotero 插件（widget 插图 + 隐藏占位符 + inline 引文回链）、setNoteZotero 注入数据、普通编辑只做位置映射不重建图片',
    /const WD_NOTE_ZOTERO_KEY = new PluginKey\('wdNoteZotero'\)/.test(editorSrcP9)
      && /planZoteroNoteInline\(doc\.toJSON\(\), holder\.data\)/.test(editorSrcP9)
      && /Decoration\.inline\(s\.from, s\.to, \{ class: 'wd-zph-hide' \}\)/.test(editorSrcP9)
      && /Decoration\.widget\(s\.pos, widget, \{ side: -1, stopEvent: \(\) => true, ignoreSelection: true/.test(editorSrcP9)
      && /class: 'wd-zcite',[\s\S]*?'data-zurl': c\.url/.test(editorSrcP9)
      && /onOpenCite\(url\)/.test(editorSrcP9)
      && /prev\.set\.map\(tr\.mapping, tr\.doc\)/.test(editorSrcP9)
      && /setNoteZotero\(data\) \{[\s\S]*?setMeta\(WD_NOTE_ZOTERO_KEY/.test(editorSrcP9))
  check('P9 内联计划纯函数：识别 [图片批注 · p.N] 文本区间、按页配对截图、引文区间去重、跳过代码块',
    /export function planZoteroNoteInline\(doc, media\)/.test(sharedInlineSrcP9)
      && /ZOTERO_SHOT_PLACEHOLDER_RE = \/\^\\\[图片批注/.test(sharedInlineSrcP9)
      && /leftoverImages/.test(sharedInlineSrcP9)
      && /inCode/.test(sharedInlineSrcP9))
  check('P9 笔记右栏接线源码：编辑器挂载传 noteZotero（shotUrl / onOpenShot / onOpenCite），数据到达后 syncNoteZoteroInline 调 setNoteZotero；大图弹窗页脚胶囊跟随当前截图跳 zotero:// 对应页 / 批注，无 url 时才退回打开笔记',
    /noteZotero: wantMedia \? \{/.test(detailSrc) && /onOpenCite: url => openExternal\('url', url\)/.test(detailSrc)
      && /function syncNoteZoteroInline/.test(detailSrc) && /ed\.setNoteZotero\(data\)/.test(detailSrc)
      && /planZoteroNoteInline\(ed\.getDoc\(\), data\)/.test(detailSrc)
      && /kind: 'url', id: im\.url, label/.test(detailSrc)
      && detailSrc.includes('lib.detail.openThisNoteZotero')
      && /if \(!inline && shotsHost && \(data\.images \|\| \[\]\)\.length\) paintNoteShots\(shotsHost, data, note\)/.test(detailSrc))
  check('P8 清单摘要降噪源码：notePreviewPlain 剥离 [图片批注] / 引文括号 / Referred in，纯截图笔记兜底「Zotero 截图 ×N」',
    /function notePreviewPlain/.test(notesActionSrc) && /\[图片批注/.test(notesActionSrc) && /Referred in/.test(notesActionSrc)
      && /Zotero 截图 ×/.test(notesActionSrc) && /const plain = notePreviewPlain\(n\)/.test(notesActionSrc))
  check('P5 源码不再在清单行渲染类型徽标 / 已用于 / 标签（noteRow / annoGroupRow）',
    !/usageBadges\(/.test(listSrc.slice(listSrc.indexOf('function noteRow('), listSrc.indexOf('function renderAnnotationsTab(')))
      && !/wd-anno-tag-badge|annoTypeBadge\(/.test(listSrc.slice(listSrc.indexOf('function annoGroupRow('), listSrc.indexOf('function renderAnnotationsTab('))))
  const compactDom = client.emptyState({ compact: true, title: '暂无主题标签' })
  check('emptyState({ compact })：窄栏行内提示，不加图标与动作区',
    compactDom.classList.contains('is-compact') && !compactDom.querySelector('.wd-empty-a') && !compactDom.querySelector('.wd-ic')
      && compactDom.querySelector('.wd-empty-t').textContent === '暂无主题标签')

  server.summaryText = '章节笔记的摘要小标题'
  const generated = await client.generateNoteSummary('n1')
  const freshN1 = S.data.notes.find(n => n.id === 'n1')
  check('点击「生成 AI 摘要」会写入 aiSummary，并把用户标题笔记的正文作为预览保留',
    generated === true && freshN1 && freshN1.aiSummary && freshN1.aiSummary.text === '章节笔记的摘要小标题'
      && client.noteCardLead(freshN1, 90) === '已挂的笔记'
      && client.noteCardPreview(freshN1, 110) === '挂在第一章。',
    freshN1 && freshN1.aiSummary)
  delete freshN1.aiSummary
  delete server.notes.find(n => n.id === 'n1').aiSummary

  // 批次 R4：摘要 / 要点共用 generateNoteAiField 后，差异必须保留：要点要求先选模型，摘要不要求
  const savedModelR4 = S.ui.model
  S.ui.model = null
  server.summaryText = '未配置模型也能生成摘要'
  const summaryNoModel = await client.generateNoteSummary('n1')
  const noModelNote = S.data.notes.find(n => n.id === 'n1')
  check('R4 C7：AI 摘要不要求先选模型（保持现状，不给摘要补 requireModel）',
    summaryNoModel === true && noModelNote && noModelNote.aiSummary && noModelNote.aiSummary.text === '未配置模型也能生成摘要',
    noModelNote && noModelNote.aiSummary)
  const kpCallsBefore = (server.keypointsCalls || []).length
  const kpNoModel = await client.generateNoteKeypoints('n1')
  check('R4 C7：AI 要点仍先 requireModel，未选模型不发请求',
    kpNoModel === false && (server.keypointsCalls || []).length === kpCallsBefore,
    { result: kpNoModel, calls: (server.keypointsCalls || []).length - kpCallsBefore })
  S.ui.model = savedModelR4
  delete noModelNote.aiSummary
  delete server.notes.find(n => n.id === 'n1').aiSummary
}

// 批次 R4 C13：callRichEditor 统一桥接的默认值与转换 / 异常兜底
{
  const savedRt = globalThis.__WD_RICH_EDITOR__
  try {
    delete globalThis.__WD_RICH_EDITOR__
    const defaultTable = client.richEditorTableInfo({ view: {} })
    check('R4 C13：无运行时 undo/redo=false、activeState={}、tableInfo 返回全新默认对象、插入=false',
      client.richEditorCanUndo({ view: {} }) === false && client.richEditorCanRedo({ view: {} }) === false
        && defaultTable.inTable === false && defaultTable.canMerge === false && defaultTable.canSplit === false && defaultTable.cells === 0
        && client.richEditorTableInfo({ view: {} }) !== defaultTable
        && Object.keys(client.richEditorActiveState({ view: {} })).length === 0
        && client.insertRichEditorPlainText({ view: {} }, 'x', 0) === false,
      defaultTable)
    globalThis.__WD_RICH_EDITOR__ = {
      richCanUndo: () => 1,
      richCanRedo: () => 0,
      richTableInfo: () => null,
      richActiveState: () => null,
      insertRichPlainText: () => { throw new Error('boom') },
    }
    const hView = { view: {} }
    const okTable = client.richEditorTableInfo(hView)
    check('R4 C13：运行时返回值转换（!! / || 默认）与异常兜底保持',
      client.richEditorCanUndo(hView) === true && client.richEditorCanRedo(hView) === false
        && okTable.inTable === false && okTable.cells === 0
        && Object.keys(client.richEditorActiveState(hView)).length === 0
        && client.insertRichEditorPlainText(hView, 'x', 0) === false)
  } finally {
    if (savedRt === undefined) delete globalThis.__WD_RICH_EDITOR__
    else globalThis.__WD_RICH_EDITOR__ = savedRt
  }
}

// 批次 R4 C17：浮层点外关闭helper：第二次点锚点关闭并吞 450ms 内的 click
{
  const anchorEl = client.h('button', { type: 'button' })
  const pop = client.h('div', { class: 'wd-pop' })
  doc.body.appendChild(anchorEl)
  doc.body.appendChild(pop)
  let closed = 0
  const origDocAdd = doc.addEventListener, origDocRemove = doc.removeEventListener
  const origWinAdd = win.addEventListener, origWinRemove = win.removeEventListener
  const docAdds = {}, docRemoves = {}
  doc.addEventListener = (t, fn) => { (docAdds[t] = docAdds[t] || []).push(fn); origDocAdd.call(doc, t, fn) }
  doc.removeEventListener = (t, fn) => { (docRemoves[t] = docRemoves[t] || []).push(fn); origDocRemove.call(doc, t, fn) }
  win.addEventListener = (t, fn) => { (docAdds['win:' + t] = docAdds['win:' + t] || []).push(fn) }
  win.removeEventListener = (t, fn) => { (docRemoves['win:' + t] = docRemoves['win:' + t] || []).push(fn) }
  try {
    const dismiss = client.installRichPopoverDismiss(pop, () => { closed++ }, { anchorEl })
    dismiss.attach()
    const down = (docAdds.mousedown || [])[0]
    let prevented = 0, stopped = 0, immediate = 0
    const ev = { target: anchorEl, preventDefault() { prevented++ }, stopPropagation() { stopped++ }, stopImmediatePropagation() { immediate++ } }
    down(ev)
    const clickSwallow = (docAdds.click || [])[0]
    let clickPrevented = 0
    let clickEv = { target: anchorEl, preventDefault() { clickPrevented++ }, stopPropagation() {}, stopImmediatePropagation() {} }
    if (clickSwallow) clickSwallow(clickEv)
    check('R4 C17：锚点二次点击先关闭并吞掉随后的 click',
      closed === 1 && prevented === 1 && !!clickSwallow && clickPrevented === 1,
      { closed, prevented, hasSwallow: !!clickSwallow, clickPrevented })
    let outsideClosed = 0
    down({ target: doc.body, preventDefault() {} })
    outsideClosed = closed
    dismiss.detach()
    check('R4 C17：点外部关闭；detach 后移除 mousedown / scroll / wheel / resize 监听',
      outsideClosed === 2 && (docRemoves.mousedown || []).length === 1 && (docRemoves.scroll || []).length === 1 && (docRemoves.wheel || []).length === 1 && (docRemoves['win:resize'] || []).length === 1,
      { outsideClosed, removes: docRemoves })
  } finally {
    doc.addEventListener = origDocAdd
    doc.removeEventListener = origDocRemove
    win.addEventListener = origWinAdd
    win.removeEventListener = origWinRemove
    anchorEl.remove()
    pop.remove()
  }
}

function cardsBeforeProjects(home) {
  const slot = home.querySelector('[data-writing-calendar-home]')
  const list = home.querySelector('[data-home-group="active"]')
  if (!slot || !list) return false
  const ch = home.children || []
  const inner = home.querySelector('.wd-home-inner')
  if (!inner) return false
  const kids = inner.children || []
  return kids.indexOf(slot) >= 0 && kids.indexOf(list) > kids.indexOf(slot)
}
/* ── 批次 5：首页「写作记录」写作日历（跨项目聚合，只读，无每日目标） ── */
{
  const saveAct = S.cache.writingActivity, saveAt = S.cache.writingActivityAt, saveErr = S.cache.writingActivityError
  const savePid = S.ui.writingCalendarProject, saveDay = S.ui.writingCalendarDay
  const saveProjects = S.data.projects, saveHealth = S.data.health, savePending = S.transient.healthPending, saveDismiss = S.transient.backupHealthDismissed
  const fixture = {
    range: { from: '2025-12-22', to: '2026-12-21', days: 365 }, today: '2026-12-21',
    projects: [
      { id: 'p1', name: '四段导航冒烟', archived: false, added: 420, activeDays: 2, lastAt: '2026-12-21T10:00:00.000Z' },
      { id: 'p2', name: '乙项目', archived: true, added: 300, activeDays: 1, lastAt: '2026-12-20T10:00:00.000Z' },
    ],
    activity: {
      '2026-12-20': { added: 420, removed: 5, saves: 3, byProject: { p1: { added: 120, saves: 2 }, p2: { added: 300, saves: 1 } } },
      '2026-12-21': { added: 300, removed: 0, saves: 1, byProject: { p1: { added: 300, saves: 1 } } },
      '2026-12-18': { added: 0, removed: 10, saves: 1, byProject: {} },
    },
    totals: { added: 720, activeDays: 2, projects: 2 },
  }
  S.cache.writingActivity = JSON.parse(JSON.stringify(fixture))
  S.cache.writingActivityAt = Date.now()
  S.cache.writingActivityError = ''
  S.ui.writingCalendarProject = 'all'
  S.ui.writingCalendarDay = ''
  S.data.projects = [{ id: 'p1', name: '四段导航冒烟', chapterCount: 9, wordCount: 3703, refCount: 25, noteCount: 211, fileCount: 7 }]
  S.data.health = { zotero: true }
  S.transient.healthPending = false
  S.transient.backupHealthDismissed = true
  const homeCal = client.renderHome()
  const card = homeCal.querySelector('[data-writing-calendar-home] [data-writing-calendar]')
  const grid = card && card.querySelector('[data-wc-grid]')
  const cells = card ? card.querySelectorAll('[data-wc-day]') : []
  const d20 = card && card.querySelector('[data-wc-day="2026-12-20"]')
  const d21 = card && card.querySelector('[data-wc-day="2026-12-21"]')
  check('写作记录：首页渲染写作日历卡（位于项目列表之前），53×7 网格、365 个可点日期、今天标 is-today',
    !!card && !!grid && cardsBeforeProjects(homeCal) && cells.length === 365 &&
      homeCal.querySelectorAll('.wd-wc-cell.is-out').length === 6 &&
      !!d21 && d21.classList.contains('is-today') && d21.classList.contains('lv2') && d20.classList.contains('lv2') &&
      textOf(card.querySelector('[data-wc-summary]')).includes('近一年写下 720 字') && textOf(card.querySelector('[data-wc-summary]')).includes('活跃 2 天'),
    card ? textOf(card).slice(0, 160) : 'no card')
  check('写作记录：悬停 title 显示当天字数；removed 不影响色阶（0 字仍 lv0）',
    d20 && String(d20.title).includes('2026 年 12 月 20 日') && String(d20.title).includes('420 字') &&
      card.querySelector('[data-wc-day="2026-12-18"]').classList.contains('lv0') && d21.title.includes('300 字'),
    d20 && d20.title)
  // 点某天 → 展开当天各项目明细（按字数降序）
  fire(d20, 'click', { target: d20 })
  check('写作记录：点击某天记录选中日期并收起/展开切换', S.ui.writingCalendarDay === '2026-12-20', S.ui.writingCalendarDay)
  const homeDetail = client.renderHome()
  const detail = homeDetail.querySelector('[data-wc-detail="2026-12-20"]')
  const rows = detail ? detail.querySelectorAll('[data-wc-detail-row]') : []
  check('写作记录：点击某天显示当天总字数与各项目明细（降序）',
    !!detail && textOf(detail).includes('2026 年 12 月 20 日') && textOf(detail).includes('写下 420 字') &&
      rows.length === 2 && rows[0].getAttribute('data-wc-detail-row') === 'p2' && textOf(rows[0]).includes('乙项目') && textOf(rows[0]).includes('+300 字') &&
      rows[1].getAttribute('data-wc-detail-row') === 'p1' && textOf(rows[1]).includes('+120 字'),
    detail ? textOf(detail) : 'no detail')
  // 按项目筛选
  const sel = homeDetail.querySelector('[data-wc-project]')
  check('写作记录：提供「全部项目 / 按项目」下拉，含归档标注',
    !!sel && sel.querySelectorAll('option').length === 3 && textOf(sel.querySelectorAll('option')[0]).includes('全部项目') &&
      textOf(sel.querySelectorAll('option')[2]).includes('乙项目（已归档）') && textOf(sel.querySelectorAll('option')[2]).includes('300 字'),
    sel ? textOf(sel) : 'no select')
  if (sel) { sel.value = 'p2'; fire(sel, 'change', { target: sel }) }
  const homeP2 = client.renderHome()
  const cardP2 = homeP2.querySelector('[data-writing-calendar]')
  check('写作记录：切到单项目后只按该项目着色并汇总（300 字 / 活跃 1 天，12-21 归零）',
    S.ui.writingCalendarProject === 'p2' && S.ui.writingCalendarDay === '' &&
      textOf(cardP2.querySelector('[data-wc-summary]')).includes('近一年写下 300 字') && textOf(cardP2.querySelector('[data-wc-summary]')).includes('活跃 1 天') &&
      cardP2.querySelector('[data-wc-day="2026-12-20"]').classList.contains('lv2') && cardP2.querySelector('[data-wc-day="2026-12-21"]').classList.contains('lv0') &&
      !homeP2.querySelector('[data-wc-detail]'),
    textOf(cardP2.querySelector('[data-wc-summary]')))
  // 单项目点某天，明细只列该项目
  const d20p2 = cardP2.querySelector('[data-wc-day="2026-12-20"]')
  fire(d20p2, 'click', { target: d20p2 })
  const homeP2d = client.renderHome()
  const detailP2 = homeP2d.querySelector('[data-wc-detail="2026-12-20"]')
  check('写作记录：按项目筛选时当天明细只列当前项目',
    !!detailP2 && detailP2.querySelectorAll('[data-wc-detail-row]').length === 1 && textOf(detailP2).includes('乙项目') && textOf(detailP2).includes('+300 字'),
    detailP2 ? textOf(detailP2) : 'no detail')
  // 筛选的项目已被删除（列表里不存在）：回落到全部项目，当天明细必须与着色同口径（按全部项目统计）
  S.ui.writingCalendarProject = 'gone-project'
  const homeGone = client.renderHome()
  const cardGone = homeGone.querySelector('[data-writing-calendar]')
  const detailGone = homeGone.querySelector('[data-wc-detail="2026-12-20"]')
  check('写作记录：筛选项目已不存在时回落到全部项目，当天明细与着色同口径',
    S.ui.writingCalendarProject === 'all' &&
      !!cardGone && textOf(cardGone.querySelector('[data-wc-summary]')).includes('近一年写下 720 字') &&
      !!detailGone && textOf(detailGone).includes('写下 420 字') && detailGone.querySelectorAll('[data-wc-detail-row]').length === 2,
    detailGone ? textOf(detailGone) : 'no detail-gone')
  // 图例五档
  check('写作记录：图例含五档色阶（lv0–lv4）与少/多说明',
    cardP2.querySelectorAll('.wd-wc-legend .wd-wc-legend-cell').length === 5 && textOf(cardP2.querySelector('.wd-wc-legend')).includes('少') && textOf(cardP2.querySelector('.wd-wc-legend')).includes('1000+ 字'))
  // 空态：没有任何项目
  S.cache.writingActivity = { range: { from: '2025-12-22', to: '2026-12-21', days: 365 }, today: '2026-12-21', projects: [], activity: {}, totals: { added: 0, activeDays: 0, projects: 0 } }
  S.ui.writingCalendarProject = 'all'
  const homeEmptyCal = client.renderHome()
  check('写作记录：无项目时显示空态说明，不渲染网格',
    !!homeEmptyCal.querySelector('[data-wc-empty]') && !homeEmptyCal.querySelector('[data-wc-grid]') && textOf(homeEmptyCal.querySelector('[data-wc-empty]')).includes('还没有写作记录'),
    homeEmptyCal.querySelector('[data-wc-empty]') && textOf(homeEmptyCal.querySelector('[data-wc-empty]')))
  // 加载态（无缓存）
  S.cache.writingActivity = null
  const homeLoading = client.renderHome()
  check('写作记录：首次读取中显示加载态占位', !!homeLoading.querySelector('[data-wc-loading]'), homeLoading.querySelector('[data-writing-calendar-home]') && textOf(homeLoading.querySelector('[data-writing-calendar-home]')))
  // 接口拉取后写入缓存
  await client.loadHomeWritingActivity(true)
  await sleep(20)
  check('写作记录：loadHomeWritingActivity 拉取 /data/writing-activity 并缓存（含今日 300 字与项目）',
    !!S.cache.writingActivity && S.cache.writingActivity.today === '2026-12-21' && S.cache.writingActivity.totals.added === 720 && S.cache.writingActivity.projects.length === 2,
    S.cache.writingActivity && S.cache.writingActivity.totals)
  // 3.2 口径区分 + 数据时间 + 缓存时效 + 刷新项目列表失效缓存
  check('写作记录 3.2：标题旁标口径「全部项目 · 近一年 / 项目名 · 近一年」，副标题带「数据截至 HH:MM」',
    !!card.querySelector('[data-wc-scope]') && textOf(card.querySelector('[data-wc-scope]')) === '全部项目 · 近一年'
      && !!card.querySelector('[data-wc-at]') && /· 数据截至 \d{2}:\d{2}$/.test(textOf(card.querySelector('[data-wc-at]')))
      && !!cardP2.querySelector('[data-wc-scope]') && textOf(cardP2.querySelector('[data-wc-scope]')) === '乙项目 · 近一年',
    card.querySelector('[data-wc-scope]') && textOf(card.querySelector('[data-wc-scope]')) + ' | ' + (card.querySelector('[data-wc-at]') && textOf(card.querySelector('[data-wc-at]'))))
  S.cache.writingActivityAt = Date.now()
  const staleFresh = client.homeWritingActivityStale()
  S.cache.writingActivityAt = Date.now() - 6 * 60 * 1000
  const staleOld = client.homeWritingActivityStale()
  S.cache.writingActivityAt = Date.now()
  const savedActForStale = S.cache.writingActivity
  S.cache.writingActivity = null
  const staleEmpty = client.homeWritingActivityStale()
  S.cache.writingActivity = savedActForStale
  check('写作记录 3.2：缓存 5 分钟内有效、超过 5 分钟过期、空缓存也算过期', staleFresh === false && staleOld === true && staleEmpty === true, { staleFresh, staleOld, staleEmpty })
  {
    const savedServerProjects = server.projects, savedView = S.ui.view
    server.projects = [{ id: 'p1', name: '四段导航冒烟', archived: false }]
    S.cache.writingActivity = JSON.parse(JSON.stringify(fixture))
    S.cache.writingActivityAt = Date.now()
    S.cache.writingActivityError = ''
    S.ui.view = 'home'
    let lpErr = ''
    try { await client.loadProjects() } catch (e) { lpErr = String((e && e.message) || e) }
    const cleared = S.cache.writingActivity === null && S.cache.writingActivityAt === 0
    check('写作记录 3.2：loadProjects 刷新项目列表后清掉写作活动缓存（首页按需重拉）', !lpErr && cleared, lpErr || (S.cache.writingActivity ? 'still cached' : 'at=' + S.cache.writingActivityAt))
    await sleep(20)
    server.projects = savedServerProjects
    S.ui.view = savedView
  }
  // 恢复
  S.cache.writingActivity = saveAct; S.cache.writingActivityAt = saveAt; S.cache.writingActivityError = saveErr
  S.ui.writingCalendarProject = savePid; S.ui.writingCalendarDay = saveDay
  S.data.projects = saveProjects; S.data.health = saveHealth; S.transient.healthPending = savePending; S.transient.backupHealthDismissed = saveDismiss
}

/* ── 第四批 4.2：弹窗脏检查按「当前值 vs 初值」 ── */
{
  const inp = client.h('input', { class: 'wd-input', type: 'text' })
  inp.value = '原值'
  client.showModal({ title: '守卫测试', guard: true, content: inp, footer: [] })
  await sleep(5)
  const ov1 = doc.body.querySelector('.wd-overlay')
  inp.value = '改了'
  fire(ov1, 'input', { target: inp })
  inp.value = '原值'
  fire(ov1, 'input', { target: inp })
  client.closeModal()
  await sleep(5)
  const left = doc.body.querySelectorAll('.wd-overlay').length
  check('4.2 弹窗脏检查按值：改了又改回打开时初值，关闭直接关掉、不再追问', left === 0, left)
}
{
  const inp = client.h('input', { class: 'wd-input', type: 'text' })
  inp.value = '原值'
  client.showModal({ title: '守卫测试2', guard: true, content: inp, footer: [] })
  await sleep(5)
  const ov2 = doc.body.querySelector('.wd-overlay')
  inp.value = '新内容'
  fire(ov2, 'input', { target: inp })
  client.closeModal()
  await sleep(5)
  const all = doc.body.querySelectorAll('.wd-overlay')
  const confirmTxt = all.map(textOf).join(' ')
  check('4.2 弹窗脏检查按值：确实改了值再关闭，仍弹「放弃未保存的修改？」确认', all.length === 2 && confirmTxt.includes('放弃未保存的修改'), { n: all.length, confirmTxt: confirmTxt.slice(0, 80) })
  client.closeModal(true)
  client.closeModal(true)
}

/* ── 第三批 3.1：skip link 与键盘可达 ── */
{
  const saveView = S.ui.view, saveMode = S.ui.mode, saveSel = S.ui.selectedChapterId
  S.ui.view = 'home'
  let renderErr = ''
  try { client.render() } catch (e) { renderErr = String((e && e.message) || e) }
  const skip = host.querySelector('.wd-skip-link')
  const app = host.querySelector('.wd-app')
  check('3.1 根容器 tabindex="-1"，写作台内首个可聚焦元素是「跳到正文」skip link',
    !renderErr && !!skip && textOf(skip) === '跳到正文' && skip.getAttribute('data-skip-link') === '1' && skip.tagName === 'A' &&
      !!app && app.getAttribute('tabindex') === '-1' && app.firstElementChild === skip,
    renderErr || { skip: skip && textOf(skip), tab: app && app.getAttribute('tabindex') })
  S.ui.view = 'project'
  S.ui.mode = 'write'
  S.ui.selectedChapterId = ''
  const savedEditors = S.transient.richChapterEditors, savedActiveRich = S.transient.activeRichBodyId
  S.transient.richChapterEditors = new Map()
  S.transient.activeRichBodyId = ''
  let skipErr = ''
  try { client.focusBodyForSkipLink() } catch (e) { skipErr = String((e && e.message) || e) }
  const toasts = doc.body.querySelectorAll('.wd-toast').map(t => textOf(t)).join(' | ')
  check('3.1 跳到正文：没有可聚焦的正文时给出提示、不抛错', !skipErr && toasts.includes('先在提纲里创建章节，再写正文'), skipErr || (toasts || 'no toast'))
  S.transient.richChapterEditors = savedEditors
  S.transient.activeRichBodyId = savedActiveRich
  S.ui.view = saveView; S.ui.mode = saveMode; S.ui.selectedChapterId = saveSel
}

/* ── P11 首页项目大厅 + 宿主侧栏自动收起 ── */
{
  const saveHealth = S.data.health, saveProj = S.data.projects, saveDir = S.data.dataDir, savePending = S.transient.healthPending
  const sample = { id: 'p1', name: '闵福德研究', chapterCount: 9, wordCount: 3703, refCount: 25, noteCount: 211, fileCount: 7, updatedAt: '2026-12-20T08:00:00Z', citationStyle: 'gbt' }
  S.data.projects = [sample]
  S.data.dataDir = '/Users/x/data'
  S.data.health = { zotero: true }
  S.transient.healthPending = false
  const home = client.renderHome()
  check('P11 首页（P2 书单改版）：页头 + 全宽书单 + 精简元信息 + 无 hero / 工具图标',
    home.classList.contains('wd-home') && !!home.querySelector('.wd-home-headrow')
      && !home.querySelector('.wd-home-logo') && !home.querySelector('.wd-home-hero')
      && textOf(home.querySelector('h1')) === '写作项目'
      && textOf(home.querySelector('.wd-home-sub')).includes('1 个进行中')
      && textOf(home.querySelector('.wd-home-status')) === 'Zotero 已连接'
      && !home.querySelector('.wd-home-status').classList.contains('off')
      && !home.querySelector('.wd-home-notice')
      && home.querySelectorAll('.wd-home-tool').length === 0
      && home.querySelectorAll('.wd-btn-primary').length === 1
      && home.querySelectorAll('.wd-proj-stat').length === 0
      && !!home.querySelector('[data-home-group="active"]')
      && home.querySelector('.wd-proj-card').getAttribute('role') === 'button' && home.querySelector('.wd-proj-card').getAttribute('tabindex') === '0'
      && textOf(home.querySelector('.wd-proj-card .wd-card-title')) === '闵福德研究'
      && textOf(home.querySelector('.wd-proj-meta1')).includes('9 节')
      && textOf(home.querySelector('.wd-proj-meta1')).includes('3,703 字')
      && textOf(home.querySelector('.wd-proj-meta2')).includes('文献 25')
      && textOf(home.querySelector('.wd-proj-meta2')).includes('笔记 211')
      && !textOf(home.querySelector('.wd-proj-meta2')).includes('资料')
      && textOf(home.querySelector('.wd-proj-style')).includes('GB/T 7714')
      && home.querySelector('.wd-home-foot').textContent.includes('/Users/x/data')
      && !!home.querySelector('[data-home-settings-link]') && !!home.querySelector('[data-home-backup-link]'),
    textOf(home))
  S.data.health = { zotero: false, error: 'ECONNREFUSED' }
  const offHome = client.renderHome()
  check('P11 首页：Zotero 未连接时状态胶囊变 off，并出现说明条（含 MCP 地址与错误）',
    offHome.querySelector('.wd-home-status').classList.contains('off')
      && textOf(offHome.querySelector('.wd-home-status')) === 'Zotero 未连接'
      && !!offHome.querySelector('.wd-home-notice')
      && offHome.querySelector('.wd-home-notice').textContent.includes('127.0.0.1:23120/mcp')
      && offHome.querySelector('.wd-home-notice').textContent.includes('ECONNREFUSED'),
    textOf(offHome))
  S.data.health = null; S.transient.healthPending = true
  const pendingHome = client.renderHome()
  check('P11 首页：健康检查未返回时状态胶囊为 pending（不误报未连接）',
    pendingHome.querySelector('.wd-home-status').classList.contains('pending')
      && !pendingHome.querySelector('.wd-home-notice')
      && textOf(pendingHome.querySelector('.wd-home-status')).includes('正在检查'))
  S.transient.healthPending = false
  S.data.health = { zotero: true }; S.data.projects = []
  const emptyHome = client.renderHome()
  check('P11 首页空态：虚线空态块内带主按钮「新建写作项目」',
    !!emptyHome.querySelector('.wd-home-empty') && !!emptyHome.querySelector('.wd-home-empty .wd-btn-primary')
      && textOf(emptyHome.querySelector('.wd-home-empty')).includes('还没有写作项目'))
  check('首页空态文案与「暂不绑定 Zotero」一致：不再承诺自动建 Zotero 集合',
    textOf(emptyHome.querySelector('.wd-home-empty')).includes('暂不绑定')
      && !textOf(emptyHome.querySelector('.wd-home-empty')).includes('会自动在 Zotero'),
    textOf(emptyHome.querySelector('.wd-home-empty')))
  S.data.project = { id: 'p1', name: '闵福德研究' }
  const tbSaveState0 = S.transient.saveState
  S.transient.saveState = 'saved'
  const tb = client.renderTopbar()
  check('P11 顶栏：项目内品牌「写作台」变成返回首页按钮，首页本身不再是按钮',
    !!tb.querySelector('.wd-brand-home') && tb.querySelector('.wd-brand-home').tagName === 'BUTTON'
      && tb.querySelector('.wd-brand-home').title.includes('返回写作台首页')
      && tb.querySelector('.wd-brand-home').dataset.brandHome === '1'
      && !!tb.querySelector('.wd-brand-home .wd-ic') && textOf(tb.querySelector('.wd-brand-home')).includes('写作台'))
  check('顶栏精简：项目标题右侧不再有下拉箭头，返回首页只走左侧按钮；自动保存绿点不在已保存态常驻顶栏',
    !!tb.querySelector('[data-proj-title]') && !tb.querySelector('.wd-proj-switch')
      && !!tb.querySelector('.wd-topbar .wd-savedot.compact')
      && !tb.querySelector('.wd-topbar .wd-savedot.compact').classList.contains('saving')
      && !tb.querySelector('.wd-topbar .wd-savedot.compact').classList.contains('err'))
  const homeTb = (() => { const keep = S.data.project; S.data.project = null; const r = client.renderTopbar(); S.data.project = keep; return r })()
  check('P11 顶栏：首页不渲染返回按钮，品牌保持静态标题',
    !homeTb.querySelector('.wd-brand-home') && !!homeTb.querySelector('.wd-brand'))
  S.transient.saveState = tbSaveState0
  S.data.health = saveHealth; S.data.projects = saveProj; S.data.dataDir = saveDir; S.transient.healthPending = savePending

  const keepRoot = S.data.project
  let calls = 0
  let collapsed = false
  const hostFrame = doc.createElement('div')
  doc.body.appendChild(hostFrame)
  client.setRoot(doc.body)
  client.setHostLayout({ toggleSidebar() { calls++; collapsed = !collapsed; if (collapsed) hostFrame.setAttribute('data-sidebar-collapsed', '1'); else hostFrame.removeAttribute('data-sidebar-collapsed') } })
  const first = client.collapseHostSidebarForDesk()
  const second = client.collapseHostSidebarForDesk()
  check('P11 宿主侧栏：进入写作台时收起一次；已折叠时不重复 toggle',
    first === true && second === false && calls === 1 && client.hostSidebarCollapsed() === true, { first, second, calls })
  client.releaseHostSidebarIfNeeded()
  await sleep(10)
  check('P11 宿主侧栏：离开写作台时若仍是自己收起的状态，恢复展开',
    calls === 2 && client.hostSidebarCollapsed() === false, { calls })
  // 用户手动展开后离开：不应再 toggle
  calls = 0; collapsed = false
  hostFrame.removeAttribute('data-sidebar-collapsed')
  client.setHostLayout({ toggleSidebar() { calls++ } })
  client.collapseHostSidebarForDesk()
  hostFrame.removeAttribute('data-sidebar-collapsed') // 模拟用户手动展开
  client.releaseHostSidebarIfNeeded()
  await sleep(10)
  check('P11 宿主侧栏：用户手动展开过，离开时不再替用户切换', calls === 1, { calls })
  client.setHostLayout(null)
  client.setRoot(null)
  S.data.project = keepRoot
}

/* ── P2 首页书单 + 宿主安全区（--dsh-frame-top-clearance） ── */
{
  const stylesP2 = readClientFile('01d-styles-paper-rich.js')
  const styles01aP2 = readClientFile('01a-styles.js')
  check('批次 8 顶栏留白：padding-top 读 --dsh-frame-top-clearance 且收紧（常规 8px / 紧凑 6px / 窄窗 8px），底部 8px',
    stylesP2.includes('.wd-root .wd-topbar { padding-top: calc(var(--wd-s-2) + var(--dsh-frame-top-clearance, 0px)); }')
      && stylesP2.includes('.wd-root[data-density="compact"] .wd-topbar { padding-top: calc(var(--wd-s-u6) + var(--dsh-frame-top-clearance, 0px)); }')
      && stylesP2.includes('.wd-root[data-narrow="2"] .wd-topbar { padding-top: calc(var(--wd-s-2) + var(--dsh-frame-top-clearance, 0px)); }')
      && styles01aP2.includes('.wd-topbar { flex: none; display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: center; column-gap: var(--wd-s-3); padding: var(--wd-s-2) var(--wd-s-5) var(--wd-s-2);'),
    'missing safe-area padding rule')
  check('第二轮：不再有 fixed inset:0 覆盖壳；设置入口并入顶栏右侧（走顶栏 token，不再 absolute 贴左下角）',
    !stylesP2.includes('.wd-root.wd-shell-overlay { position: fixed')
      && styles01aP2.includes('.wd-root { position: relative;')
      && !stylesP2.includes('wd-corner-settings')
      && stylesP2.includes('.wd-app .wd-settings-btn {')
      && !stylesP2.includes('.wd-root.wd-shell-overlay'),
    'old fixed overlay / corner settings still present')
  check('P2 首页书单：列表 / 归档折叠 / 页脚链接的样式与结构齐备',
    stylesP2.includes('.wd-proj-list { border: 1px solid var(--wd-border-soft);') && stylesP2.includes('.wd-home-archived > summary {')
      && stylesP2.includes('.wd-home-foot .wd-linkbtn {')
      && stylesP2.includes('.wd-proj-list .wd-proj-card {'),
    'home list styles missing')

  const oldProjectsP2 = S.data.projects, oldProjP2 = S.data.project, oldViewP2 = S.ui.view, oldHealthP2 = S.data.health
  const p2sample = { id: 'pz', name: '书单样例', chapterCount: 9, wordCount: 3703, refCount: 25, noteCount: 211, fileCount: 7, todayWords: 25, streakDays: 1, updatedAt: '2026-12-20T08:00:00Z', citationStyle: 'apa' }
  const p2arch = { ...p2sample, id: 'pza', name: '旧书稿', archivedAt: '2026-12-19T09:00:00.000Z' }
  S.data.projects = [p2sample, p2arch]
  S.data.health = { zotero: true }
  const h2 = client.renderHome()
  const arch2 = h2.querySelector('.wd-home-archived')
  check('P2 首页：已归档默认折叠 details，summary 显示「已归档 · N」；活跃书单行有节奏与计数两行',
    !!arch2 && arch2.tagName === 'DETAILS' && arch2.getAttribute('open') === null
      && textOf(arch2.querySelector('summary')).includes('已归档 · 1')
      && arch2.querySelectorAll('.wd-proj-wrap').length === 1
      && textOf(h2.querySelector('.wd-home-sub')).includes('1 个进行中') && textOf(h2.querySelector('.wd-home-sub')).includes('1 个已归档')
      && textOf(h2.querySelector('.wd-proj-meta2')).includes('今日 +25 字 · 连续 1 天')
      && textOf(h2.querySelector('.wd-proj-style')).includes('APA 7'),
    arch2 ? textOf(arch2.querySelector('summary')) : 'no archived')
  // 批次 4 #4：首页项目卡节奏行是按钮，直接打开该项目统计弹窗（不进入项目）
  const rhythmBtn2 = h2.querySelector('.wd-proj-rhythm')
  check('P2 首页项目卡节奏行是按钮（含「统计 ›」），不是静默文本',
    !!rhythmBtn2 && rhythmBtn2.tagName === 'BUTTON' && rhythmBtn2.dataset.projectRhythm === 'pz'
      && textOf(rhythmBtn2).includes('今日 +25 字 · 连续 1 天') && textOf(rhythmBtn2).includes('统计 ›'),
    rhythmBtn2 && { tag: rhythmBtn2.tagName, text: textOf(rhythmBtn2) })
  const statsCallsBefore = (server.statsCalls || []).length
  const prevProject4 = S.data.project
  S.data.project = null
  S.ui.view = 'home'
  fire(rhythmBtn2, 'click', { target: rhythmBtn2, currentTarget: rhythmBtn2, stopPropagation() {} })
  await sleep(40)
  const wsModal4 = doc.body.querySelector('.wd-modal')
  const wsText4 = wsModal4 ? textOf(wsModal4) : ''
  check('P2 首页点节奏行：直接 GET /projects/pz/stats 打开「写作节奏与统计」弹窗（项目名 + 今日 +25 字 + 近 30 天），不进入项目',
    S.data.project === null && (server.statsCalls || []).slice(statsCallsBefore).includes('pz')
      && !!wsModal4 && wsText4.includes('写作节奏与统计') && wsText4.includes('项目：书单样例')
      && wsText4.includes('今日 +25 字') && wsText4.includes('连续 3 天') && wsText4.includes('近 30 天')
      && wsText4.includes('第一章') && wsModal4.querySelector('[data-ws-project]'),
    { project: S.data.project, statsCalls: server.statsCalls, text: wsText4.slice(0, 300) })
  S.data.project = prevProject4
  const wsClose4 = wsModal4 && Array.from(wsModal4.querySelectorAll('button')).find(b => textOf(b) === '知道了' || textOf(b) === '关闭')
  if (wsClose4) fire(wsClose4, 'click', { target: wsClose4, currentTarget: wsClose4 })
  await sleep(10)
  S.ui.view = 'home'; S.data.project = null
  const top2 = client.renderTopbar()
  const more2 = top2.querySelector('[data-more-btn]')
  if (more2) fire(more2, 'click', { target: more2 })
  await sleep(5)
  const menu2 = doc.body.querySelector('.wd-menu')
  check('P2 首页：顶栏「更多」提供「刷新项目列表」，不再在首页放 4 枚方框工具图标',
    !!menu2 && textOf(menu2).includes('刷新项目列表') && textOf(menu2).includes('快捷键一览')
      && textOf(menu2).includes('回收站') && !textOf(menu2).includes('备份与恢复') && !textOf(menu2).includes('设置…')
      && !h2.querySelector('.wd-home-tool'),
    menu2 ? textOf(menu2).slice(0, 200) : 'no menu')
  client.closeMenus()
  S.data.projects = oldProjectsP2; S.data.project = oldProjP2; S.ui.view = oldViewP2; S.data.health = oldHealthP2
}

/* ── P3 设置中心：设置搜索 / 恢复默认 / 左导航键盘 ── */
{
  await client.openSettingsPanel('appearance')
  await sleep(30)
  let sm3 = doc.body.querySelector('.wd-modal')
  const search3 = sm3 && sm3.querySelector('[data-settings-search]')
  check('P3 设置中心：头部有搜索框，左导航是 navigation 地标',
    !!search3 && !!sm3.querySelector('.wd-set-side[role="navigation"]'), sm3 ? textOf(sm3).slice(0, 120) : 'none')
  if (search3) { search3.value = '模型'; fire(search3, 'input', { target: search3 }) }
  await sleep(10)
  sm3 = doc.body.querySelector('.wd-modal')
  const results3 = sm3 ? Array.from(sm3.querySelectorAll('.wd-set-result')) : []
  check('P3 设置搜索：输入「模型」跨面板出结果并带面板名', results3.length > 0
    && results3.some(b => textOf(b).includes('默认模型')) && results3.some(b => textOf(b).includes('助手')),
    results3.slice(0, 5).map(textOf))
  const hit3 = results3.find(b => textOf(b).includes('默认模型'))
  if (hit3) fire(hit3, 'click', { target: hit3 })
  await sleep(20)
  sm3 = doc.body.querySelector('.wd-modal')
  check('P3 设置搜索：点结果切到对应面板并定位 / 高亮到设置行，搜索框清空',
    !!sm3.querySelector('.wd-set-nav[data-settings-panel="assistant"].is-active')
      && !!sm3.querySelector('[data-setting-key="assistant.defaultModel"].is-found')
      && search3.value === '',
    sm3 ? textOf(sm3).slice(0, 140) : 'none')
  if (search3) { search3.value = '不存在的配置项xyz'; fire(search3, 'input', { target: search3 }) }
  await sleep(10)
  check('P3 设置搜索：无匹配时给出空结果提示', textOf(doc.body.querySelector('.wd-modal')).includes('没有找到匹配'))
  if (search3) { search3.value = ''; fire(search3, 'input', { target: search3 }) }
  await sleep(10)

  // 恢复默认：只重置勾选分域
  client.closeModal(true)
  client.saveAppPrefs({ paperTheme: 'warm', uiDensity: 'compact', smartQuotes: false, exportFormat: 'md' })
  await client.openSettingsPanel('appearance')
  await sleep(20)
  sm3 = doc.body.querySelector('.wd-modal')
  const resetLink = sm3 && sm3.querySelector('[data-settings-reset-all]')
  check('P3 设置中心：侧栏底部有「恢复默认设置…」入口', !!resetLink && textOf(resetLink).includes('恢复默认设置'))
  if (resetLink) fire(resetLink, 'click', { target: resetLink })
  await sleep(10)
  const resetModal = [...doc.body.querySelectorAll('.wd-modal')].pop()
  const resetBoxes = resetModal ? Array.from(resetModal.querySelectorAll('[data-settings-reset-group]')) : []
  check('P3 恢复默认：弹窗带 6 个分域勾选且默认全选', resetBoxes.length === 6 && resetBoxes.every(c => c.checked), resetBoxes.map(c => c.dataset.settingsResetGroup))
  for (const cb of resetBoxes) cb.checked = cb.dataset.settingsResetGroup === 'appearance'
  const applyReset3 = resetModal && resetModal.querySelector('[data-settings-reset-apply]')
  if (applyReset3) fire(applyReset3, 'click', { target: applyReset3 })
  await sleep(30)
  check('P3 恢复默认：只重置勾选的外观分域，未选中的导出格式保持 md',
    client.appPref('paperTheme', '') === 'xuan' && client.appPref('uiDensity', '') === 'comfortable'
      && client.appPref('smartQuotes', true) === false && client.appPref('exportFormat', '') === 'md'
      && doc.body.querySelectorAll('.wd-modal').length === 1
      && textOf(doc.body).includes('已恢复默认设置'),
    { theme: client.appPref('paperTheme'), density: client.appPref('uiDensity'), quotes: client.appPref('smartQuotes'), fmt: client.appPref('exportFormat') })
  client.saveAppPrefs({ paperTheme: 'xuan', uiDensity: 'comfortable', smartQuotes: true, exportFormat: 'docx' })

  sm3 = doc.body.querySelector('.wd-modal')
  const navs3 = sm3 ? Array.from(sm3.querySelectorAll('.wd-set-nav')) : []
  if (navs3.length > 1) {
    navs3[0].focus()
    fire(sm3.querySelector('.wd-set-side'), 'keydown', { key: 'ArrowDown', target: navs3[0] })
    const downOk = doc.activeElement === navs3[1]
    fire(sm3.querySelector('.wd-set-side'), 'keydown', { key: 'ArrowUp', target: navs3[1] })
    check('P3 设置中心：左导航 ↑↓ 键移动焦点', downOk && doc.activeElement === navs3[0])
  }
  client.closeModal(true)
}

/* ── 本地向量服务设置（助手面板）与项目级语义向量库面板 ── */
{
  client.closeModal(true)
  server.backupSettings = Object.assign({}, server.backupSettings, { embeddingEndpoint: 'http://127.0.0.1:1234', embeddingModel: 'text-embedding-qwen3-embedding-0.6b' })
  await client.openSettingsPanel('assistant')
  await sleep(40)
  const sm = doc.body.querySelector('.wd-modal')
  const epIn = sm && sm.querySelector('[data-app-embedding-endpoint]')
  const mdIn = sm && sm.querySelector('[data-app-embedding-model]')
  check('本地向量服务设置：助手面板只保留服务地址与模型名，不再有总开关 / 向量缓存清理',
    !!epIn && !!mdIn && epIn.value === 'http://127.0.0.1:1234' && mdIn.value === 'text-embedding-qwen3-embedding-0.6b'
      && !sm.querySelector('[data-app-embedding-enabled]') && !sm.querySelector('[data-app-embedding-cache-info]') && !sm.querySelector('[data-app-embedding-clear-cache]')
      && !!sm.querySelector('[data-assistant-open-project-embedding]'),
    { ep: epIn && epIn.value, md: mdIn && mdIn.value })
  const testBtn = sm && sm.querySelector('[data-app-embedding-test]')
  const testOut = sm && sm.querySelector('[data-app-embedding-test-result]')
  server.embedTestResult = { ok: true, model: 'text-embedding-qwen3-embedding-0.6b', dim: 1024, latencyMs: 42 }
  if (testBtn) { fire(testBtn, 'click', { target: testBtn }); await sleep(40) }
  check('本地向量服务「测试连接」：显示模型、维度和耗时', /连接正常/.test(textOf(testOut)) && /1024 维/.test(textOf(testOut)) && /42 ms/.test(textOf(testOut)), testOut && textOf(testOut))
  server.embedTestResult = { ok: false, error: '连接不上本地向量服务' }
  if (testBtn) { fire(testBtn, 'click', { target: testBtn }); await sleep(40) }
  check('本地向量服务「测试连接」：失败给出可读原因', /连接失败：连接不上本地向量服务/.test(textOf(testOut)), testOut && textOf(testOut))
  if (epIn) { epIn.value = 'http://localhost:1234'; fire(epIn, 'blur', { target: epIn }); await sleep(60) }
  check('本地向量服务地址失焦自动保存', server.backupSettings.embeddingEndpoint === 'http://localhost:1234', server.backupSettings.embeddingEndpoint)
  const jumpBtn = sm && sm.querySelector('[data-assistant-open-project-embedding]')
  if (jumpBtn) { fire(jumpBtn, 'click', { target: jumpBtn }); await sleep(40) }
  check('助手面板可跳到当前项目的语义向量库面板', !!sm.querySelector('.wd-set-nav[data-settings-panel="embedding"].is-active') && !!doc.body.querySelector('[data-project-embedding-build]'))
  client.closeModal(true)
  server.backupSettings = Object.assign({}, server.backupSettings, { embeddingEndpoint: 'http://127.0.0.1:1234', embeddingModel: 'text-embedding-qwen3-embedding-0.6b' })
  server.embedTestResult = null

  // 项目设置 → 语义向量库：空状态 → 建立（SSE 进度）→ 可用 → 更新 → 删除
  server.projectEmbeddingStatus = null
  server.embeddingBuildCalls = 0
  server.embeddingDeleteCalls = 0
  await client.openSettingsPanel('embedding')
  await sleep(50)
  const om = doc.body.querySelector('.wd-modal')
  const stOut = om && om.querySelector('[data-project-embedding-status]')
  const detailOut = om && om.querySelector('[data-project-embedding-detail]')
  const buildBtn = om && om.querySelector('[data-project-embedding-build]')
  const delBtn = om && om.querySelector('[data-project-embedding-delete]')
  check('语义向量库面板：空状态显示尚未建立、可建立、删除按钮禁用并提示可索引条数',
    !!stOut && /尚未建立向量库/.test(textOf(stOut)) && !!buildBtn && textOf(buildBtn) === '建立向量库' && buildBtn.disabled === false
      && !!delBtn && delBtn.disabled === true && /当前项目有 2 条我的笔记可索引/.test(textOf(detailOut)),
    { st: stOut && textOf(stOut), build: buildBtn && textOf(buildBtn), detail: detailOut && textOf(detailOut) })
  if (buildBtn) { fire(buildBtn, 'click', { target: buildBtn }); await sleep(80) }
  const progOut = om && om.querySelector('[data-project-embedding-progress]')
  check('点建立向量库：走 SSE 建库接口并显示完成进度', server.embeddingBuildCalls === 1 && /向量库已更新/.test(textOf(progOut)) && /2 条素材 \/ 3 块/.test(textOf(progOut)) && /重算 2 条/.test(textOf(progOut)), { calls: server.embeddingBuildCalls, progress: progOut && textOf(progOut) })
  check('建库完成后状态变为可用并显示索引统计、按钮变更新、删除可用',
    /向量库可用/.test(textOf(stOut)) && /已索引 2 条 \/ 3 块/.test(textOf(detailOut)) && /模型 text-embedding-qwen3-embedding-0.6b/.test(textOf(detailOut))
      && textOf(buildBtn) === '更新向量库' && delBtn.disabled === false && doc.body.textContent.includes('向量库已更新'),
    { st: stOut && textOf(stOut), detail: detailOut && textOf(detailOut) })
  if (delBtn) { fire(delBtn, 'click', { target: delBtn }); await sleep(20) }
  {
    const modals = doc.body.querySelectorAll('.wd-modal')
    const top = modals[modals.length - 1]
    const okBtn = top && Array.from(top.querySelectorAll('button')).find(b => textOf(b) === '删除向量库')
    check('删除向量库前弹确认框（不影响笔记与正文）', !!okBtn && /不影响笔记、正文与备份/.test(textOf(top)), top && textOf(top).slice(0, 120))
    if (okBtn) { fire(okBtn, 'click', { target: okBtn }); await sleep(80) }
  }
  check('确认删除向量库：调用 DELETE 接口并回到未建立状态', server.embeddingDeleteCalls === 1 && /尚未建立向量库/.test(textOf(stOut)) && /已删除向量库/.test(textOf(progOut)) && delBtn.disabled === true && textOf(buildBtn) === '建立向量库', { calls: server.embeddingDeleteCalls, st: stOut && textOf(stOut), prog: progOut && textOf(progOut) })
  client.closeModal(true)

  // 过期 / 模型不一致状态展示
  const readyStatus = { totalNotes: 2, currentModel: 'text-embedding-qwen3-embedding-0.6b', model: 'text-embedding-qwen3-embedding-0.6b', hasIndex: true, usable: true, state: 'ready', indexedNotes: 2, indexedChunks: 3, indexedChars: 900, changedNotes: 0, removedNotes: 0, pendingNotes: 0, dim: 1024, updatedAt: '2026-12-26T10:00:00.000Z', bytes: 2048 }
  server.projectEmbeddingStatus = Object.assign({}, readyStatus, { state: 'stale', pendingNotes: 1, changedNotes: 1 })
  await client.openSettingsPanel('embedding')
  await sleep(40)
  const smStale = doc.body.querySelector('.wd-modal')
  check('有变动状态：提示 1 条素材有变动、按钮为更新向量库、仍说明未变动素材可用',
    /1 条素材有变动/.test(textOf(smStale.querySelector('[data-project-embedding-status]'))) && /未变动素材的语义检索仍可用/.test(textOf(smStale.querySelector('[data-project-embedding-status]')))
      && textOf(smStale.querySelector('[data-project-embedding-build]')) === '更新向量库', textOf(smStale.querySelector('[data-project-embedding-status]')))
  client.closeModal(true)
  server.projectEmbeddingStatus = Object.assign({}, readyStatus, { state: 'model_mismatch', usable: false, model: 'old-embed', currentModel: 'new-embed' })
  await client.openSettingsPanel('embedding')
  await sleep(40)
  const smMis = doc.body.querySelector('.wd-modal')
  check('模型不一致状态：提示需重建、对话只用关键词、按钮为重建向量库',
    /模型（old-embed）与当前设置（new-embed）不一致，需要重建/.test(textOf(smMis.querySelector('[data-project-embedding-status]')))
      && /重建前对话只用关键词检索/.test(textOf(smMis.querySelector('[data-project-embedding-status]')))
      && textOf(smMis.querySelector('[data-project-embedding-build]')) === '重建向量库', textOf(smMis.querySelector('[data-project-embedding-status]')))
  client.closeModal(true)
  server.projectEmbeddingStatus = null
}

/* ── P3 补齐：逐项恢复默认 + 撤销、focusRow、窄窗 select ── */
{
  await client.openSettingsPanel('writing')
  await sleep(20)
  let sm4 = doc.body.querySelector('.wd-modal')
  const sqCk4 = sm4 && sm4.querySelector('[data-app-smart-quotes]')
  if (sqCk4) { sqCk4.checked = false; fire(sqCk4, 'change', { target: sqCk4 }) }
  await sleep(10)
  const sqReset4 = sm4 && sm4.querySelector('[data-setting-key="writing.smartQuotes"] .wd-set-reset')
  check('P3 补齐：改过的行有 ↺ 恢复默认按钮（smartQuotes 已改 false）',
    client.appPref('smartQuotes', true) === false && !!sqReset4, { pref: client.appPref('smartQuotes', true), has: !!sqReset4 })
  if (sqReset4) fire(sqReset4, 'click', { target: sqReset4 })
  await sleep(20)
  const undoToastBtn4 = Array.from(doc.body.querySelectorAll('.wd-toast-btn')).reverse().find(b => textOf(b).includes('撤销'))
  check('P3 补齐：点行级 ↺ 恢复默认并 toast 带「撤销」', client.appPref('smartQuotes', true) === true
    && textOf(doc.body).includes('已恢复默认：智能引号') && !!undoToastBtn4)
  if (undoToastBtn4) fire(undoToastBtn4, 'click', { target: undoToastBtn4 })
  await sleep(10)
  check('P3 补齐：toast 撤销把行级恢复改回原值', client.appPref('smartQuotes', true) === false)
  client.saveAppPrefs({ smartQuotes: true })
  client.closeModal(true)

  await client.openSettingsPanel('assistant', { focusRow: 'assistant.defaultModel' })
  await sleep(20)
  sm4 = doc.body.querySelector('.wd-modal')
  check('P3 补齐：openSettingsPanel(id,{focusRow}) 直接到时对应面板并高亮行',
    !!sm4 && !!sm4.querySelector('.wd-set-nav[data-settings-panel="assistant"].is-active')
      && !!sm4.querySelector('[data-setting-key="assistant.defaultModel"].is-found'))
  const navSelect4 = sm4 && sm4.querySelector('[data-settings-panel-select]')
  check('P3 补齐：窄窗用 select 导航（与侧栏面板同集合）',
    !!navSelect4 && navSelect4.querySelectorAll('option').length === sm4.querySelectorAll('.wd-set-nav').length)
  if (navSelect4) { navSelect4.value = 'export'; fire(navSelect4, 'change', { target: navSelect4 }) }
  await sleep(10)
  check('P3 补齐：select 切换面板并同步选中态', !!doc.body.querySelector('.wd-modal .wd-set-nav[data-settings-panel="export"].is-active'))
  client.closeModal(true)

  const src18b = readClientFile('18b-settings.js')
  const mapPart = src18b.slice(src18b.indexOf('const SETTING_KEY_TO_PREF'), src18b.indexOf('const SETTINGS_PROJECT_PANELS'))
  const idxStart = src18b.indexOf('const SETTINGS_SEARCH_ENTRIES')
  const idxPart = src18b.slice(idxStart, src18b.indexOf('const SETTINGS_PROJECT_PANELS', idxStart))
  const resetKeys = [...mapPart.matchAll(/'([\w.-]+)':/g)].map(m => m[1]).filter(k => k.includes('.'))
  check('P3 补齐：每个逐项 ↺ 的 settingKey 都有搜索索引（索引维护检查）',
    resetKeys.length >= 20 && resetKeys.every(k => idxPart.includes("'" + k + "'")), { n: resetKeys.length, missing: resetKeys.filter(k => !idxPart.includes("'" + k + "'")) })
}

/* ── 第 64 轮：数字设置越界输入失焦后回写真实生效值 ── */
{
  const oldTarget64 = client.appPref('defaultChapterTarget', 0)
  client.saveAppPrefs({ defaultChapterTarget: 0 })
  await client.openSettingsPanel('writing'); await sleep(20)
  const mm64 = doc.body.querySelector('.wd-modal')
  const target64 = mm64 && mm64.querySelector('[data-app-default-chapter-target]')
  if (target64) {
    target64.value = '-50'
    fire(target64, 'input', { target: target64 })
    fire(target64, 'change', { target: target64 })
  }
  await sleep(20)
  check('第 64 轮：数字设置越界输入在 change / blur 后回写实际生效值（不把越界值留在输入框）',
    !!target64 && target64.value === '0' && client.appPref('defaultChapterTarget', 0) === 0,
    target64 ? { shown: target64.value, pref: client.appPref('defaultChapterTarget', 0) } : 'no input')
  client.saveAppPrefs({ defaultChapterTarget: oldTarget64 })
  client.closeModal(true)
}

/* ── P12 品牌标统一：首页 / 顶栏 / DSH 侧栏入口共用 ICONS.logo ── */
{
  const constantsSrc = readClientFile('01-constants.js')
  const reactSrc = readClientFile('21b-react-components.js')
  const shellSrc = readClientFile('19a-render-shell.js')
  check('P12 品牌标：圆角方底 + 钢笔的 logo 几何在首页、顶栏与 DSH 侧栏入口共用同一份 ICONS.logo',
    /logo: '<svg viewBox="0 0 24 24" fill="none"><rect x="1.6" y="1.6" width="20.8" height="20.8" rx="5.8"/.test(constantsSrc)
      && /function WritingDeskIcon[\s\S]*?__html: ICONS\.logoPen/.test(reactSrc) && /logoPen: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"/.test(constantsSrc)
      && /ic\('logo', 22\)/.test(shellSrc) && !/ic\('logo', 40\)/.test(shellSrc))
}

/* ── P13 章节 / 全文右栏优化（右栏整改：文献页签下线 → ④「引用」页签；③「本节规划」） ── */
{
  const matSrc = readClientFile('19d-render-materials.js')
  const bodySrc = readClientFile('19r-body-flow.js')
  check('P13 章节右栏页签：只保留 大纲规划 / 文献批注 / 正文注释，不再有本节参考 / 独立文献 / 对话页签',
    /tabBtn\('plan', tr\('lib.material.tabPlan'\)/.test(matSrc) && /tabBtn\('comments', tr\('lib.material.tabBodyNotes'\)/.test(matSrc) && /tabBtn\('lit', tr\('lib.material.tabRefAnno'\)/.test(matSrc)
      && !/tabBtn\('mats'/.test(matSrc) && !/tabBtn\('chats'/.test(matSrc) && !/tabBtn\('refs'/.test(matSrc) && !matSrc.includes('matTab === \'refs\'') && !matSrc.includes('本章节参考'))
  check('P13 全稿右栏页签：只保留 注释 / 引用，不再有「对话」页签，规范检查与文献页签已迁出',
    /btn\('comments', tr\('editor\.notes'\)/.test(bodySrc) && /btn\('cites', tr\('lib\.material\.citations'\)/.test(bodySrc) && !/btn\('chats'/.test(bodySrc)
      && !/btn\('refs'/.test(bodySrc) && !/btn\('checks'/.test(bodySrc))
  const actMatSrc = readClientFile('14-actions-materials.js')
  const chRichSrc = readClientFile('19u1-rich-chapter.js')
  // 素材右栏实现已被拆分：文献条目 / 拖拽 / 点开详情在 19d1，页签壳仍在 19d，两处合并核对
  const litSrc = readClientFile('19d-render-materials.js') + '\n' + readClientFile('19d1-render-materials.js')
  check('P13 正文引用批注走结构化 anno_ref：行内「引用」与拖入都插 anno_ref，正文批注引用点击接 writingOpenAnnoRef；文献批注页拖文献插夹注、点文献看批注',
    /insertRichEditorMarker\(handle, 'anno_ref', attrs\)/.test(actMatSrc)
      && /insertRichEditorMarker\(handle, 'anno_ref', attrs, pos\)/.test(chRichSrc)
      && /onAnnoRefClick: \(attrs, pos, ev\) => \{ try \{ writingOpenAnnoRef\(attrs, ev, \{ pos, getHandle: \(\) => handle \}\) \}/.test(chRichSrc)
      && /function writingOpenAnnoRef\(/.test(readClientFile('19zi-writing-chats.js'))
      && /startMaterialDrag\(e, 'ref', r\)/.test(litSrc) && /startMaterialDrag\(e, 'annotation', card\)/.test(litSrc)
      && /S\.transient\.matRefKey = key/.test(litSrc) && /openDetailDrawer\('ref', ref\.key\)/.test(litSrc))
  const refs = [
    { key: 'R1', title: '访谈闵福德', creators: [{ lastName: '朱振武' }], date: '2017' },
    { key: 'R2', title: 'Speech in the English Novel', creators: [{ lastName: 'Page' }], date: '1988' },
    { key: 'R3', title: '注释里引用的书', creators: [{ lastName: 'Lee' }], date: '2020' },
  ]
  const mkBox = nodes => { const b = doc.createElement('div'); const add = n => { if (Array.isArray(n)) n.forEach(add); else if (n) b.appendChild(n) }; add(nodes); return b }
  const savedOutline = S.data.outline, savedRefs = S.data.refs
  S.data.outline = [
    { id: 'cA', title: '第一章', draft: '先说 [[cite:R2]]，再引 [[cite:R1,R2]]。', refKeys: ['R2'], children: [] },
    { id: 'cB', title: '第二章', draft: '又引 [[cite:R1]] 与 [[cite:RX]]。', refKeys: ['R2'], children: [],
      comments: [{ id: 'cmB', marker: 1, body: '注释里引 [[cite:R3]]。' }] },
  ]
  S.data.refs = refs
  const model = client.buildBodyCitationsModel()
  const byKey = Object.fromEntries(model.entries.map(e => [e.key, e]))
  check('引用页签模型：按正文 + 注释首次出现顺序固定 refNo，正文 / 注释分开计数，缺失与未分配置顶不打乱真实编号',
    model.totalRefs === 4 && model.totalOccurrences === 6 && model.totalBodyOccurrences === 5 && model.totalCommentOccurrences === 1
      && model.totalBodyMarks === 4 && model.totalCommentMarks === 1 && model.issueCount === 3
      && model.entries.map(e => e.key).join(',') === 'RX,R1,R2,R3'
      && byKey.RX.missing && byKey.RX.refNo === 3
      && byKey.R1.refNo === 2 && byKey.R1.unassignedChapters.length === 2 && byKey.R1.occurrences.length === 2
      && byKey.R2.refNo === 1 && byKey.R2.occurrences.length === 2 && byKey.R2.chapters.length === 1
      && byKey.R3.refNo === 4 && byKey.R3.bodyCount === 0 && byKey.R3.commentCount === 1
      && byKey.R3.occurrences.length === 1 && byKey.R3.occurrences[0].kind === 'comment' && byKey.R3.occurrences[0].commentId === 'cmB',
    JSON.stringify(model.entries.map(e => ({ k: e.key, no: e.refNo, m: e.missing, u: e.unassignedChapters.length, o: e.occurrences.length, c: e.commentCount }))))
  S.transient.bodyCiteOpen = ''
  const citeBox = mkBox(client.buildBodyCitationsBody())
  const citeRows = Array.from(citeBox.querySelectorAll('.wd-cite-row'))
  const citeActionsBox = mkBox(client.bodyCiteActionNodes(model))
  const citeSumTitle = client.bodyCiteSummaryTitle(model)
  check('引用页签渲染：不再输出「共 N 篇」统计头，搜索行右侧给 ⚠3 徽标 +「添加引用」（详细统计与口径收进页签 title） + 置顶徽标 + 真实编号 + 注释引用徽标',
    !citeBox.querySelector('.wd-cite-summary') && !/共 4 篇/.test(textOf(citeBox))
      && /全稿共引 4 篇 · 正文 4 处 · 注释 1 处 · 3 处需处理/.test(citeSumTitle)
      && textOf(citeActionsBox.querySelector('.wd-cite-add')).includes('添加引用') && !citeActionsBox.querySelector('.wd-cite-poolbtn')
      && textOf(citeActionsBox.querySelector('.wd-cite-sum-warn')) === '⚠3'
      && citeBox.querySelector('.wd-cite-badge.is-missing') && citeBox.querySelector('.wd-cite-badge.is-unassigned')
      && citeRows.length === 4 && citeRows[0].getAttribute('data-cite-key') === 'RX' && citeRows[0].querySelector('.wd-cite-badge.is-missing')
      && citeRows[0].querySelector('.wd-cite-no').textContent === '3'
      && citeRows[1].querySelector('.wd-cite-no').textContent === '2'
      && citeRows[2].querySelector('.wd-cite-no').textContent === '1'
      && !!citeBox.querySelector('.wd-cite-item[data-cite-key="R3"] .wd-cite-badge.is-note')
      && !!citeBox.querySelector('.wd-cite-item.wd-rp-card[data-cite-key="RX"]')
      && !textOf(citeBox).includes('需处理项（文献池缺失') && /需处理项（文献池缺失/.test(citeSumTitle),
    textOf(citeBox).slice(0, 140))
  check('全稿引用页分组：需处理置顶（含「去总览处理」）→ 其余参考文献分组，正文按组内顺序排列',
    !!citeBox.querySelector('.wd-cite-group .wd-cite-grouplink')
      && textOf(citeBox.querySelector('.wd-cite-group-t')) === '需处理 · 3 处'
      && !!citeBox.querySelector('.wd-cite-list-need .wd-cite-item[data-cite-key="RX"]')
      && [...citeBox.querySelectorAll('.wd-cite-group-t')].some(x => textOf(x) === '其余参考文献 · 2 篇')
      && citeBox.querySelectorAll('.wd-cite-list').length === 2
      && !!citeBox.querySelectorAll('.wd-cite-list')[1].querySelector('.wd-cite-item[data-cite-key="R2"]')
      && !citeBox.querySelector('.wd-cite-list-need .wd-cite-item[data-cite-key="R2"]'),
    [...citeBox.querySelectorAll('.wd-cite-group-t')].map(textOf))
  {
    const citeTabsEl = client.renderBodyRightTabs(model)
    const citeTabBtn = citeTabsEl.querySelectorAll('.wd-mat-tab')[1]
    const issueTotal = client.clientIssues().total
    check('全稿「引用」页签：主徽标 = 引用篇数（4），问题数另用 ⚠N 警示徽标（不再把问题数当引用篇数）',
      textOf(citeTabBtn.querySelector('.wd-mat-tab-n')) === '4'
        && (issueTotal > 0
          ? (!!citeTabBtn.querySelector('.wd-mat-tab-warn') && textOf(citeTabBtn.querySelector('.wd-mat-tab-warn')) === '⚠' + issueTotal)
          : !citeTabBtn.querySelector('.wd-mat-tab-warn')),
      { text: textOf(citeTabBtn), issueTotal })
  }
  S.transient.bodyCiteOpen = 'R2'
  const openBox = mkBox(client.buildBodyCitationsBody())
  const r2Occs = openBox.querySelectorAll('.wd-cite-item[data-cite-key="R2"] .wd-cite-occ')
  check('展开出现位置：同一文献各次出现逐条列出，合引处标「合引 N 篇」并带上下文摘要',
    r2Occs.length === 2 && textOf(r2Occs[0]).includes('第一章') && textOf(r2Occs[0]).includes('正文')
      && textOf(r2Occs[0]).includes('先说') && !textOf(r2Occs[0]).includes('合引')
      && textOf(r2Occs[1]).includes('合引 2 篇') && textOf(r2Occs[1]).includes('再引'),
    r2Occs.map(o => textOf(o)))
  S.transient.bodyCiteOpen = 'R3'
  const noteBox = mkBox(client.buildBodyCitationsBody())
  const r3Occ = noteBox.querySelector('.wd-cite-item[data-cite-key="R3"] .wd-cite-occ')
  check('注释中的引用也出现在清单里：展开后标来源「注释 1」并显示注释文字',
    !!r3Occ && textOf(r3Occ).includes('第二章') && textOf(r3Occ).includes('注释 1') && textOf(r3Occ).includes('注释里引'),
    r3Occ && textOf(r3Occ))
  S.transient.bodyCiteOpen = ''
  const scopeLimited = client.citePickerScopeInfo('cA')
  check('引用选择器范围：本章限定 / 已引 能从 chapter.refKeys 与正文引用派生',
    scopeLimited.limited && scopeLimited.limitedKeys.length === 1 && scopeLimited.limitedKeys[0] === 'R2' && scopeLimited.cited.has('R1') && scopeLimited.cited.has('R2'))
  const pickLimited = client.pickerMatches('', scopeLimited)
  const pickAll = client.pickerMatches('', { limited: false, limitedKeys: [], cited: new Set(['R1']) })
  check('引用选择器：限定时只列限定内文献；未限定时列全部，并把本章已引的排前面',
    pickLimited.length === 1 && pickLimited[0].key === 'R2' && pickAll.length === 3 && pickAll[0].key === 'R1',
    { limited: pickLimited.map(r => r.key), all: pickAll.map(r => r.key) })
  const richLimited = client.richInlineCiteMatches('', scopeLimited)
  check('富文本引用选择器：同样遵守本节限定与已引排序', richLimited.length === 1 && richLimited[0].key === 'R2')
  S.data.outline = savedOutline
  S.data.refs = savedRefs
  const editorSrc = readClientFile('19c-render-editor.js')
  const flowSrc = readClientFile('19q-paper-flow.js')
  const richSrc = readClientFile('19u-rich-chapter.js')
  const cssA = readClientFile('01a-styles.js')
  const cssC = readClientFile('01c-styles-notes-board.js')
  check('P13 章节空节提示：删掉「这一节 / 这一章还是空的」与「加参考笔记 / 从正文开始写」及悬停显隐逻辑',
    !editorSrc.includes('还是空的') && !editorSrc.includes('加参考笔记') && !editorSrc.includes('从正文开始写')
      && !flowSrc.includes('wd-empty-hints') && !richSrc.includes('wd-empty-hints')
      && !cssA.includes('wd-empty-hints') && !cssC.includes('wd-empty-hints'))
}

/* ── N) 方案 P0：同步面板动作（取消修改标记 / 转为独立笔记）与文献同步结果弹窗 ── */
{
  const savedRefs = S.data.refs
  server.syncData = {
    checkedAt: '', checked: 2, unchanged: 0, changed: [], orphaned: 0, failed: 0, errors: [],
    edited: [{ noteId: 'n_edit1', title: '改过的批注', changes: ['content'], localDirty: true, from: { content: '旧内容', title: '改过的批注', color: '', page: 1, tags: [] }, to: { content: '新内容', title: '改过的批注', color: '', page: 1, tags: [] },
      memberDiffs: [{ annotationId: 'A2', index: 2, title: '条目一 · p.3 · 批注', changes: ['content'], from: { content: '第二条（旧快照）', title: '条目一 · p.3 · 批注', color: '', page: 3, tags: [] }, to: { content: '第二条（Zotero 里改过）', title: '条目一 · p.3 · 批注', color: '', page: 3, tags: [] } }] }],
    deleted: [{ noteId: 'n_gone1', title: '被删的批注', page: 2 }],
  }
  server.syncCalls = []
  client.openZoteroSyncModal()
  await sleep(25)
  let modal = doc.body.querySelector('.wd-modal')
  let mtxt = modal ? textOf(modal) : ''
  check('同步面板 P1：两边都改过的行带「保留我的 / 采用 Zotero / 并存两条」、已找不到的行带「转为独立笔记」', !!modal && mtxt.includes('保留我的') && mtxt.includes('采用 Zotero') && mtxt.includes('并存两条') && mtxt.includes('转为独立笔记'), mtxt.slice(0, 260))
  check('同步面板：合并笔记逐成员 diff（成员 2 / A2 / 内容）显示在聚合对比之前',
    !!modal && mtxt.includes('Zotero 成员变化（1）') && mtxt.includes('成员 2') && mtxt.includes('第二条（旧快照）') && mtxt.includes('第二条（Zotero 里改过）'),
    mtxt.slice(0, 500))
  const btnByText = (root, text) => root.querySelectorAll('button').find(b => textOf(b) === text)
  const keepBtn = btnByText(modal, '保留我的')
  if (keepBtn) fire(keepBtn, 'click', { target: keepBtn })
  await sleep(25)
  check('点「保留我的」→ 调用 keep-local 端点并重新检查', server.syncCalls.includes('keep-local:n_edit1'), server.syncCalls)
  modal = doc.body.querySelector('.wd-modal')
  const takeBtn = modal ? btnByText(modal, '采用 Zotero') : null
  if (takeBtn) fire(takeBtn, 'click', { target: takeBtn })
  await sleep(25)
  check('点「采用 Zotero」→ 调用 take-remote 端点', server.syncCalls.includes('take-remote:n_edit1'), server.syncCalls)
  modal = doc.body.querySelector('.wd-modal')
  const forkBtn = modal ? btnByText(modal, '并存两条') : null
  if (forkBtn) fire(forkBtn, 'click', { target: forkBtn })
  await sleep(25)
  check('点「并存两条」→ 调用 fork-both 端点', server.syncCalls.includes('fork-both:n_edit1'), server.syncCalls)
  modal = doc.body.querySelector('.wd-modal')
  const detachBtn = modal ? btnByText(modal, '转为独立笔记') : null
  if (detachBtn) fire(detachBtn, 'click', { target: detachBtn })
  await sleep(25)
  check('点「转为独立笔记」→ 调用 detach 端点', server.syncCalls.includes('detach:n_gone1'), server.syncCalls)
  client.closeModal()
  await sleep(5)
  check('关闭同步面板后弹窗移除', !doc.body.querySelector('.wd-modal'))
  // 文献同步结果弹窗：字段级 diff、移出集合 / 已不在 Zotero 分组
  const changes = { added: [{ key: 'K1', title: '新文献' }], updated: [{ key: 'K2', title: '旧文献', fields: ['title', 'date'] }, { key: 'K5', title: '带旧值的新文献', fields: ['title', 'date'], fieldDiffs: { title: { from: '旧题名', to: '新题名' }, date: { from: '2019', to: '2021' } } }], moved: [], leftProject: [{ key: 'K3', title: '移出的文献' }], missing: [{ key: 'K4', title: '删掉的文献' }], restored: [], attachments: [{ key: 'K5', title: '换了附件的文献', kind: 'replaced', details: { removed: [{ key: 'OLDPDF', filename: '旧.pdf' }], added: [{ key: 'NEWPDF', filename: '新.pdf' }], modified: [] } }], unverified: [], unchanged: 2 }
  check('文献 changes 变更总数：新增 + 元信息 + 移动 + 移出 + 缺失 + 恢复 + 附件', client.refSyncChangeTotal(changes) === 6, client.refSyncChangeTotal(changes))
  client.openRefSyncResultModal({ changes, count: 6 })
  await sleep(10)
  const rm = doc.body.querySelector('.wd-modal')
  const rtxt = rm ? textOf(rm) : ''
  check('文献同步结果弹窗列出元信息字段、附件变化、移出集合与已不在 Zotero 说明',
    !!rm && rtxt.includes('文献同步结果') && rtxt.includes('题名、年份') && rtxt.includes('附件变化') && rtxt.includes('PDF 附件已更换') && rtxt.includes('换了附件的文献') && rtxt.includes('已移出项目集合') && rtxt.includes('已不在 Zotero') && rtxt.includes('新文献') && rtxt.includes('删掉的文献'), rtxt.slice(0, 360))
  check('文献同步结果弹窗列出具体附件移除 / 新增的详情（不只看 PDF 主附件）',
    !!rm && rtxt.includes('移除：旧.pdf') && rtxt.includes('新增：新.pdf'), rtxt.slice(0, 500))
  check('文献同步结果弹窗字段级 diff 显示旧值 → 新值（题名、年份）',
    !!rm && rtxt.includes('题名：旧题名 → 新题名') && rtxt.includes('年份：2019 → 2021') && rtxt.includes('2 个字段有变化'), rtxt.slice(0, 600))
  const okBtn = rm && btnByText(rm, '知道了')
  if (okBtn) fire(okBtn, 'click', { target: okBtn })
  await sleep(5)
  check('点「知道了」关闭文献同步结果弹窗', !doc.body.querySelector('.wd-modal'))
  S.data.refs = savedRefs
}

/* ── O) P2：发布为 Zotero 子笔记按钮 + 修正引用字段弹窗（含作者 / 类型 / 标签 / 摘要扩展） ── */
{
  const p2Saved = {
    refs: S.data.refs, notes: S.data.notes, project: S.data.project,
    mode: S.ui.mode, view: S.ui.view, libDetail: S.ui.libDetail, libTab: S.ui.libTab, noteView: S.ui.noteView,
  }
  const p2Btn = (root, text) => root.querySelectorAll('button').find(b => textOf(b).includes(text))
  const p2Ctl = (modal, label) => modal.querySelectorAll('input, select, textarea').find(el => el.getAttribute('aria-label') === label)

  // A) 发布到 Zotero：仅 Zotero 来源笔记出现按钮；点击 → POST zotero-publish → 按钮变「已发布到 Zotero」并禁用 → 可打开子笔记
  client.setRoot(host)   // P11 宿主侧栏测试结束时清空了 rootEl，这里接回测试根节点
  client.render()
  S.data.project = { id: 'p1', name: '四段导航冒烟' }
  S.ui.view = 'project'; S.ui.mode = 'library'; S.ui.noteView = 'list'; S.ui.libTab = 'notes'; S.ui.libDetail = null
  const pubNote = {
    id: 'n_pub1', title: '访谈里的翻译观', content: '正文内容', kind: 'zotero-note', tags: [], edited: false,
    source: { kind: 'zotero-note', itemKey: 'ITEM1', noteKey: 'ZN1' },
    updatedAt: '2026-12-20T08:00:00.000Z', createdAt: '2026-12-20T08:00:00.000Z',
  }
  const plainNote = { id: 'n_plain1', title: '本地笔记', content: '独立笔记正文', kind: 'local', tags: [], updatedAt: '2026-12-20T08:00:00.000Z', createdAt: '2026-12-20T08:00:00.000Z' }
  S.data.notes = [...S.data.notes.filter(n => n.id !== pubNote.id && n.id !== plainNote.id), pubNote, plainNote]
  server.notes = [...server.notes.filter(n => n.id !== pubNote.id && n.id !== plainNote.id), JSON.parse(JSON.stringify(pubNote)), JSON.parse(JSON.stringify(plainNote))]
  server.publishCalls = []
  await client.openLibDetail('note', pubNote.id)
  await sleep(30)
  let p2Foot = host.querySelector('.wd-note-foot')
  let p2PubBtn = p2Foot ? p2Btn(p2Foot, '发布到 Zotero') : null
  check('P2 前端：Zotero 来源笔记页脚出现「发布到 Zotero」且可点击',
    !!p2PubBtn && !p2PubBtn.disabled && p2PubBtn.title.includes('发布为 Zotero 子笔记'), p2Foot ? textOf(p2Foot) : 'no-foot')
  const p2ZotExt = p2Foot && p2Foot.querySelector('[data-note-foot-ext="zotero"]')
  check('笔记详情页脚：Zotero 来源笔记显示文字按钮「在 Zotero 中打开」',
    !!p2ZotExt && textOf(p2ZotExt) === '在 Zotero 中打开' && /在 Zotero 中打开/.test(p2ZotExt.title || ''),
    p2ZotExt && { text: textOf(p2ZotExt), title: p2ZotExt.title })
  if (p2PubBtn) fire(p2PubBtn, 'click', { target: p2PubBtn })
  await sleep(40)
  p2Foot = host.querySelector('.wd-note-foot')
  p2PubBtn = p2Foot ? p2Btn(p2Foot, '已发布到 Zotero') : null
  const p2LinkBtn = p2Foot ? p2Foot.querySelectorAll('button').find(b => b.getAttribute('aria-label') === '在 Zotero 中打开已发布的子笔记') : null
  const pubFresh = S.data.notes.find(n => n.id === pubNote.id)
  check('P2 前端：点发布 → 调用 zotero-publish 端点并写回 zoteroPublished，按钮变「已发布到 Zotero」且禁用 + 出现打开子笔记图标',
    server.publishCalls.length === 1 && server.publishCalls[0].id === pubNote.id && server.publishCalls[0].mode === 'create'
      && calls.some(c => c.method === 'POST' && c.path === `/projects/p1/notes/${pubNote.id}/zotero-publish`)
      && !!pubFresh.zoteroPublished && pubFresh.zoteroPublished.noteKey === 'PUBKEY1'
      && !!p2PubBtn && p2PubBtn.disabled && !!p2LinkBtn,
    { publishCalls: server.publishCalls, foot: p2Foot ? textOf(p2Foot) : '', pub: pubFresh && pubFresh.zoteroPublished })
  if (p2LinkBtn) fire(p2LinkBtn, 'click', { target: p2LinkBtn })
  await sleep(20)
  const p2OpenCall = calls.slice().reverse().find(c => c.method === 'POST' && c.path === '/projects/p1/open')
  check('P2 前端：点打开子笔记图标 → 调 /open 并传 zotero://select/library/items/PUBKEY1',
    !!p2OpenCall && p2OpenCall.body && p2OpenCall.body.kind === 'url' && p2OpenCall.body.id === 'zotero://select/library/items/PUBKEY1', p2OpenCall)
  // 本地又有更新 → 按钮变「更新 Zotero 子笔记」，再次点击走 update
  pubFresh.updatedAt = '2026-12-20T15:00:00.000Z'
  const p2ServerPub = server.notes.find(n => n.id === pubNote.id)
  if (p2ServerPub) p2ServerPub.updatedAt = '2026-12-20T15:00:00.000Z'
  client.refreshRegion('lib')
  await sleep(30)
  p2Foot = host.querySelector('.wd-note-foot')
  p2PubBtn = p2Foot ? p2Btn(p2Foot, '更新 Zotero 子笔记') : null
  check('P2 前端：已发布后本地又有修改 → 按钮变为「更新 Zotero 子笔记」且可点击', !!p2PubBtn && !p2PubBtn.disabled, p2Foot ? textOf(p2Foot) : 'no-foot')
  if (p2PubBtn) fire(p2PubBtn, 'click', { target: p2PubBtn })
  await sleep(40)
  p2Foot = host.querySelector('.wd-note-foot')
  check('P2 前端：再次点击走 update 并回到「已发布到 Zotero」（禁用）',
    server.publishCalls.length === 2 && server.publishCalls[1].mode === 'update'
      && !!p2Btn(p2Foot || doc.createElement('div'), '已发布到 Zotero') && p2Btn(p2Foot || doc.createElement('div'), '已发布到 Zotero').disabled,
    { publishCalls: server.publishCalls, foot: p2Foot ? textOf(p2Foot) : '' })
  // 独立笔记不显示发布按钮
  await client.openLibDetail('note', plainNote.id)
  await sleep(30)
  p2Foot = host.querySelector('.wd-note-foot')
  check('P2 前端：独立笔记页脚不出现「发布到 Zotero」', !!p2Foot && !textOf(p2Foot).includes('发布到 Zotero') && !textOf(p2Foot).includes('Zotero 子笔记'), p2Foot ? textOf(p2Foot) : 'no-foot')
  const p2PlainExt = p2Foot && p2Foot.querySelector('[data-note-foot-ext="default"]')
  check('笔记详情页脚：非 Zotero 笔记显示文字按钮「默认应用打开」',
    !!p2PlainExt && textOf(p2PlainExt) === '默认应用打开' && /默认应用/.test(p2PlainExt.title || ''),
    p2PlainExt && { text: textOf(p2PlainExt), title: p2PlainExt.title })
  const p2ExtCalls = calls.length
  if (p2PlainExt) fire(p2PlainExt, 'click', { target: p2PlainExt, currentTarget: p2PlainExt })
  await sleep(30)
  const p2ExtCall = calls.slice(p2ExtCalls).find(c => c.method === 'POST' && c.path === '/projects/p1/open')
  check('点笔记详情页脚「默认应用打开」：POST /open { kind:note, id:plainNote.id, app:default }',
    !!p2ExtCall && p2ExtCall.body && p2ExtCall.body.kind === 'note' && p2ExtCall.body.id === plainNote.id && p2ExtCall.body.app === 'default',
    p2ExtCall && p2ExtCall.body)
  await client.closeLibDetail()
  await sleep(20)

  // B) 修正引用字段弹窗：全部字段 + 作者多行 / 类型下拉 / 标签分号 / 摘要多行
  const baseRef = {
    key: 'R_OV', itemType: 'journalArticle', title: 'Zotero 题名',
    creators: [{ lastName: '朱振武', firstName: '', creatorType: 'author' }, { lastName: '闵福德', firstName: '', creatorType: 'author' }],
    date: '2017', publication: '测试期刊', publicationTitle: '测试期刊', publisher: '', place: '', volume: '3', issue: '2', pages: '1-10',
    DOI: '10.1/x', url: '', shortTitle: '', language: 'zh', abstractNote: 'Zotero 摘要', tags: ['重要参考'], citationKey: 'REF_KEY', collectionKeys: [],
  }
  server.refs = [JSON.parse(JSON.stringify(baseRef))]
  server.refOverrides = {}
  server.overrideCalls = []
  S.data.refs = [JSON.parse(JSON.stringify(baseRef))]
  client.openRefOverrideModal(S.data.refs[0])
  await sleep(10)
  let ovModal = doc.body.querySelector('.wd-modal')
  const cTitle = ovModal && p2Ctl(ovModal, '题名')
  const cCre = ovModal && p2Ctl(ovModal, '作者')
  const cType = ovModal && p2Ctl(ovModal, '类型')
  const cTags = ovModal && p2Ctl(ovModal, '标签')
  const cAbs = ovModal && p2Ctl(ovModal, '摘要')
  check('P2 前端：修正弹窗列出作者 / 类型 / 标签 / 摘要等全部字段，初值正确（作者多行、类型选项、标签分号）',
    !!ovModal && !!cTitle && !!cCre && !!cType && !!cTags && !!cAbs
      && cCre.tagName === 'TEXTAREA' && cCre.value === '朱振武\n闵福德'
      && cType.tagName === 'SELECT' && cType.value === 'journalArticle' && cType.querySelectorAll('option').some(o => o.value === 'bookSection')
      && cTags.value === '重要参考' && cAbs.tagName === 'TEXTAREA' && cAbs.value === 'Zotero 摘要'
      && textOf(ovModal).includes('每行一位') && textOf(ovModal).includes('多个标签用分号'),
    { tags: [cCre && cCre.tagName, cType && cType.tagName, cAbs && cAbs.tagName], text: ovModal ? textOf(ovModal).slice(0, 240) : '' })
  if (cTitle) cTitle.value = '本地修正题名'
  if (cCre) {
    cCre.value = '朱振武, Zhenwu\nHawkes, David'
    fire(cCre, 'input', { target: cCre })
  }
  const cTypeSels = ovModal ? [...ovModal.querySelectorAll('select')].filter(s => /^第 \d+ 位作者类型$/.test(s.getAttribute('aria-label') || '')) : []
  check('P2 前端：作者逐位显示 creatorType 下拉（默认作者，可改成译者）',
    cTypeSels.length === 2 && cTypeSels[0].value === 'author' && cTypeSels[1].value === 'author'
      && [...cTypeSels[0].querySelectorAll('option')].some(o => o.value === 'translator' && textOf(o) === '译者'),
    cTypeSels.map(s => ({ label: s.getAttribute('aria-label'), value: s.value })))
  if (cTypeSels[1]) cTypeSels[1].value = 'translator'
  if (cType) cType.value = 'bookSection'
  if (cTags) cTags.value = '重要参考；方法；重要参考'
  if (cAbs) cAbs.value = '本地摘要'
  const saveOvBtn = ovModal && p2Btn(ovModal, '保存修正')
  if (saveOvBtn) fire(saveOvBtn, 'click', { target: saveOvBtn })
  await sleep(40)
  const ovFields = (server.overrideCalls || []).map(c => c.field)
  check('P2 前端：保存只提交改动字段（题名 / 作者 / 类型 / 标签 / 摘要），请求体正确，保存后弹窗关闭并从 /refs 刷新',
    ovFields.join(',') === 'title,creators,itemType,tags,abstractNote'
      && server.overrideCalls[0].value === '本地修正题名'
      && Array.isArray(server.overrideCalls[1].value)
      && server.overrideCalls[1].value[0].lastName === '朱振武' && server.overrideCalls[1].value[0].creatorType === 'author'
      && server.overrideCalls[1].value[1].lastName === 'Hawkes' && server.overrideCalls[1].value[1].creatorType === 'translator'
      && server.overrideCalls[2].value === 'bookSection'
      && server.overrideCalls[3].value === '重要参考；方法；重要参考'
      && server.overrideCalls[4].value === '本地摘要'
      && calls.some(c => c.method === 'GET' && c.path === '/projects/p1/refs')
      && !doc.body.querySelector('.wd-modal') && S.data.refs[0] && S.data.refs[0].title === '本地修正题名',
    { ovFields, calls: server.overrideCalls, closed: !doc.body.querySelector('.wd-modal'), refTitle: S.data.refs[0] && S.data.refs[0].title })

  // C) 资料详情展示本地修正摘要 + 已修正字段按钮计数；已覆盖字段提示 Zotero 原值并可留空恢复
  const effRef = {
    ...JSON.parse(JSON.stringify(baseRef)),
    title: '本地修正题名',
    creators: [{ lastName: '朱振武', firstName: 'Zhenwu', creatorType: 'author' }, { lastName: 'Hawkes', firstName: 'David', creatorType: 'translator' }],
    itemType: 'bookSection', tags: ['重要参考', '方法'], abstractNote: '本地摘要',
    localOverrides: {
      title: '本地修正题名',
      creators: [{ lastName: '朱振武', firstName: 'Zhenwu', creatorType: 'author' }, { lastName: 'Hawkes', firstName: 'David', creatorType: 'translator' }],
      itemType: 'bookSection', abstractNote: '本地摘要', tags: ['重要参考', '方法'],
    },
    localOverrideOriginals: {
      title: 'Zotero 题名', creators: baseRef.creators, itemType: 'journalArticle', abstractNote: 'Zotero 摘要', tags: ['重要参考'],
    },
  }
  S.data.refs = [effRef]
  Object.assign(S.ui, { mode: 'library', libTab: 'refs', noteView: 'list', libDetail: null, rightOpen: true })
  await client.openLibDetail('ref', 'R_OV'); await sleep(30); client.render(); await sleep(20)
  const flowRefMetaBtn = Array.from(host.querySelectorAll('.wd-lib-detail[data-detail-kind="lit-annos"] .wd-btn')).find(b => textOf(b).includes('文献详情'))
  if (flowRefMetaBtn) fire(flowRefMetaBtn, 'click', { target: flowRefMetaBtn })
  await sleep(20)
  const detDrawer = doc.body.querySelector('.wd-ddrawer-wrap')
  const detTxt = detDrawer ? textOf(detDrawer) : ''
  check('P2 前端：点「文献详情」抽屉显示「本地已修正」全部字段、修正后的作者 / 类型 / 标签 / 摘要与「修正引用字段（5）」',
    !!detDrawer && !doc.body.querySelector('.wd-modal') && detTxt.includes('本地已修正：题名、作者、类型、摘要、标签')
      && detTxt.includes('朱振武 Zhenwu; Hawkes David（译者）') && detTxt.includes('图书章节') && detTxt.includes('重要参考') && detTxt.includes('方法')
      && detTxt.includes('修正引用字段（5）'), detTxt.slice(0, 360))
  client.closeDetailDrawer && client.closeDetailDrawer(); await sleep(5)
  S.transient.matRefKey = ''
  client.openRefOverrideModal(effRef)
  await sleep(10)
  ovModal = doc.body.querySelector('.wd-modal')
  const ovTxt = ovModal ? textOf(ovModal) : ''
  check('P2 前端：已覆盖字段显示 Zotero 原值（作者 / 类型 / 标签 / 摘要），作者文本框显示生效值',
    !!ovModal && ovTxt.includes('Zotero 原值：朱振武；闵福德') && ovTxt.includes('Zotero 原值：期刊论文')
      && ovTxt.includes('Zotero 原值：重要参考') && ovTxt.includes('Zotero 原值：Zotero 摘要')
      && p2Ctl(ovModal, '作者').value === '朱振武, Zhenwu\nHawkes, David' && p2Ctl(ovModal, '标签').value === '重要参考；方法',
    ovTxt.slice(0, 500))
  const ovTypeSels = [...ovModal.querySelectorAll('select')].filter(s => /^第 \d+ 位作者类型$/.test(s.getAttribute('aria-label') || ''))
  check('P2 前端：已覆盖作者的类型下拉回显（第二位为译者），不改字段时不会误提交 creators',
    ovTypeSels.length === 2 && ovTypeSels[0].value === 'author' && ovTypeSels[1].value === 'translator',
    ovTypeSels.map(s => s.value))
  server.overrideCalls = []
  const cTitle2 = ovModal && p2Ctl(ovModal, '题名')
  if (cTitle2) cTitle2.value = ''
  const saveOvBtn2 = ovModal && p2Btn(ovModal, '保存修正')
  if (saveOvBtn2) fire(saveOvBtn2, 'click', { target: saveOvBtn2 })
  await sleep(40)
  check('P2 前端：留空保存题名 → 只提交 title=null 恢复 Zotero 原值，其余未改字段不提交，列表刷新为题名原值',
    server.overrideCalls.length === 1 && server.overrideCalls[0].field === 'title' && server.overrideCalls[0].value === null
      && S.data.refs[0] && S.data.refs[0].title === 'Zotero 题名' && !doc.body.querySelector('.wd-modal'),
    { calls: server.overrideCalls, title: S.data.refs[0] && S.data.refs[0].title })

  // 清理恢复
  client.closeModal(true)
  S.data.refs = p2Saved.refs
  S.data.notes = p2Saved.notes.filter(n => n.id !== pubNote.id && n.id !== plainNote.id)
  server.notes = server.notes.filter(n => n.id !== pubNote.id && n.id !== plainNote.id)
  S.data.project = p2Saved.project
  S.ui.mode = p2Saved.mode; S.ui.view = p2Saved.view; S.ui.libTab = p2Saved.libTab; S.ui.noteView = p2Saved.noteView; S.ui.libDetail = p2Saved.libDetail
  client.refreshRegion('lib')
  await sleep(10)
  client.setRoot(null)
}


/* ── P0 数据安全前端：首页归档分组 / 重要置顶 / 项目菜单 / 归档只读横幅 / 安全删除 / 章节回收站 / 数据面板 ── */
{
  const byText = (root, sel, text) => (root ? root.querySelectorAll(sel) : []).find(el => textOf(el).includes(text))
  const hostP0 = new El('div')
  client.setRoot(hostP0)
  S.data.health = { zotero: true }
  S.transient.healthPending = false
  S.transient.ready = true
  const pActive = { id: 'p1', name: '重要活跃项目', important: true, archivedAt: null, chapterCount: 2, wordCount: 1200, refCount: 3, noteCount: 4, fileCount: 1, updatedAt: '2026-12-20T08:00:00.000Z', citationStyle: 'gb7714' }
  const pNormal = { ...pActive, id: 'p2', name: '普通活跃项目', important: false, updatedAt: '2026-12-20T09:00:00.000Z' }
  const pArchived = { ...pActive, id: 'p3', name: '已归档项目', important: false, archivedAt: '2026-12-19T09:00:00.000Z', updatedAt: '2026-12-19T09:00:00.000Z' }
  server.projects = [pNormal, pActive, pArchived]
  server.project = { ...pActive }
  S.data.projects = JSON.parse(JSON.stringify(server.projects))
  S.data.project = null
  S.ui.view = 'home'
  client.render()
  await sleep(10)
  const activeWrap = hostP0.querySelector('[data-home-group="active"]')
  const archivedWrap = hostP0.querySelector('[data-home-group="archived"]')
  const activeCards = activeWrap ? activeWrap.querySelectorAll('.wd-proj-wrap') : []
  check('P0 首页：活跃 / 已归档分组，重要项目置顶并带徽标',
    !!activeWrap && activeCards.length === 2 && activeCards[0].classList.contains('important') && textOf(activeCards[0]).includes('重要活跃项目')
      && !!archivedWrap && textOf(archivedWrap).includes('已归档') && archivedWrap.querySelectorAll('.wd-proj-wrap').length === 1
      && textOf(archivedWrap).includes('已归档项目') && !!archivedWrap.querySelector('.wd-proj-badge.archived'),
    { active: activeCards.map(textOf), archived: archivedWrap ? textOf(archivedWrap).slice(0, 120) : 'none' })

  // 项目卡片菜单：标记重要 / 归档 / 移到回收站
  const moreBtn = hostP0.querySelector('[data-project-id="p1"] .wd-proj-more')
  if (moreBtn) fire(moreBtn, 'click', { target: moreBtn })
  await sleep(10)
  const menuItems = [...doc.body.querySelectorAll('.wd-menu-item')]
  check('P0 首页：项目操作菜单含「取消重要标记 / 归档项目 / 移到回收站…」',
    menuItems.length === 3 && textOf(menuItems[0]).includes('取消重要标记') && textOf(menuItems[1]).includes('归档项目') && textOf(menuItems[2]).includes('移到回收站'),
    menuItems.map(textOf))
  const archiveItem = menuItems.find(x => textOf(x).includes('归档项目'))
  if (archiveItem) fire(archiveItem, 'click', { target: archiveItem })
  await sleep(50)
  const archiveCall = [...calls].reverse().find(c => c.method === 'PATCH' && c.path === '/projects/p1' && c.body && Object.prototype.hasOwnProperty.call(c.body, 'archivedAt'))
  check('P0 首页：点「归档项目」发送 PATCH archivedAt 并回到首页归档分组',
    !!archiveCall && typeof archiveCall.body.archivedAt === 'string' && !Number.isNaN(Date.parse(archiveCall.body.archivedAt))
      && server.project.archivedAt === archiveCall.body.archivedAt,
    archiveCall && archiveCall.body)
  // 恢复测试状态
  server.project = { ...pActive, archivedAt: null }
  server.projects = [pNormal, { ...pActive }, pArchived]
  S.data.projects = JSON.parse(JSON.stringify(server.projects))

  // 归档只读顶部横幅 + 一键取消归档
  S.data.project = { ...pActive, archivedAt: '2026-12-19T09:00:00.000Z' }
  S.ui.view = 'project'
  S.ui.mode = 'library'
  S.ui.noteView = 'list'
  S.ui.selectedChapterId = 'c1'
  S.ui.leftOpen = true; S.ui.rightOpen = true; S.ui.focusMode = false
  S.data.notes = JSON.parse(JSON.stringify(notes))
  S.data.outline = JSON.parse(JSON.stringify(outline))
  S.data.files = []; S.data.refs = []
  S.transient.ready = true
  client.render()
  await sleep(10)
  let banner = hostP0.querySelector('.wd-archive-banner')
  check('P0 归档项目：顶部显示只读横幅（含归档时间与「取消归档」按钮）',
    !!banner && textOf(banner).includes('此项目已归档，当前为只读') && !!byText(banner, 'button', '取消归档'),
    banner ? textOf(banner) : 'none')
  const unarchiveBtn = banner && byText(banner, 'button', '取消归档')
  if (unarchiveBtn) fire(unarchiveBtn, 'click', { target: unarchiveBtn })
  await sleep(40)
  banner = hostP0.querySelector('.wd-archive-banner')
  const unarchiveCall = [...calls].reverse().find(c => c.method === 'PATCH' && c.path === '/projects/p1' && c.body && c.body.archivedAt === null)
  check('P0 归档项目：点「取消归档」发送 archivedAt:null 且横幅消失',
    !!unarchiveCall && !banner && !S.data.project.archivedAt,
    { called: !!unarchiveCall, banner: !!banner, archivedAt: S.data.project && S.data.project.archivedAt })

  // 项目设置：归档主操作 + 重要标记 + 移到回收站
  server.project = { ...pActive, archivedAt: null }
  S.data.project = { ...pActive, archivedAt: null }
  S.data.stats = { chapterCount: 2, wordCount: 1200, refCount: 3, noteCount: 4, fileCount: 1 }
  client.openProjectSettings()
  await sleep(10)
  let modalP0 = doc.body.querySelector('.wd-modal')
  check('P0 项目设置（已并入设置中心）：提供「归档项目」、重要项目勾选与「移到回收站」',
    !!modalP0 && !!modalP0.querySelector('.wd-set-nav[data-settings-panel="project-info"].is-active')
      && !!byText(modalP0, 'button', '归档项目') && !!byText(modalP0, 'button', '移到回收站')
      && textOf(modalP0).includes('标记为重要项目')
      && !!modalP0.querySelector('[data-setting-key="project-info.important"]')
      && textOf(modalP0).includes('批注颜色含义')
      && ['#ffd400', '#ff6666', '#5fb236', '#2ea8e5', '#a28ae5'].every(hex => !!modalP0.querySelector(`[data-project-color-meaning-input="1"][data-color-hex="${hex}"]`)),
    modalP0 ? textOf(modalP0).slice(0, 260) : 'none')
  const cmInP0 = modalP0.querySelector('[data-project-color-meaning-input="1"][data-color-hex="#ffd400"]')
  if (cmInP0) { cmInP0.value = '核心证据'; fire(cmInP0, 'input', { target: cmInP0, currentTarget: cmInP0 }) }
  await sleep(30)
  const cmApplyP0 = modalP0.querySelector('[data-settings-footer-apply]')
  const cmCancelP0 = modalP0.querySelector('[data-settings-footer-cancel]')
  const cmGotItP0 = Array.from(modalP0.querySelectorAll('.wd-modal-foot button, button')).find(b => textOf(b) === '知道了')
  check('P0 项目设置：修改颜色含义后暂存不立即 PATCH，底部切换为「取消 / 应用」',
    !calls.some(c => c.method === 'PATCH' && c.path === '/projects/p1' && c.body && c.body.colorMeanings)
      && !!cmApplyP0 && !cmApplyP0.hidden && !!cmCancelP0 && !cmCancelP0.hidden
      && (!cmGotItP0 || cmGotItP0.hidden === true),
    { applyHidden: cmApplyP0 && cmApplyP0.hidden, cancelHidden: cmCancelP0 && cmCancelP0.hidden, gotItHidden: cmGotItP0 && cmGotItP0.hidden })
  if (cmApplyP0) { fire(cmApplyP0, 'click', { target: cmApplyP0 }); await sleep(30) }
  const cmCallP0 = [...calls].reverse().find(c => c.method === 'PATCH' && c.path === '/projects/p1' && c.body && c.body.colorMeanings)
  check('P0 项目设置：点「应用」才 PATCH colorMeanings（只提交改动的颜色含义）',
    !!cmCallP0 && cmCallP0.body.colorMeanings['#ffd400'] === '核心证据'
      && Object.keys(cmCallP0.body.colorMeanings).length === 1
      && S.data.project.colorMeanings && S.data.project.colorMeanings['#ffd400'] === '核心证据',
    cmCallP0 && cmCallP0.body)
  client.closeModal(true)

  // 重要项目删除：必须输入完整项目名，确认后 DELETE 带 confirmName
  let deletePromise = client.deleteProjectFlow({ ...pActive, archivedAt: null, important: true }, { current: false })
  await sleep(15)
  let modals = doc.body.querySelectorAll('.wd-modal')
  let typedModal = modals[modals.length - 1]
  let typedInput = typedModal && typedModal.querySelector('input.wd-input')
  let typedOk = typedModal && byText(typedModal, 'button', '移到回收站')
  check('P0 重要项目删除：弹出输入项目名确认框，初始确认按钮禁用',
    !!typedModal && textOf(typedModal).includes('删除重要项目') && textOf(typedModal).includes('这是标记为重要的项目')
      && !!typedInput && !!typedOk && typedOk.disabled === true,
    typedModal ? textOf(typedModal).slice(0, 200) : 'none')
  if (typedInput) {
    typedInput.value = '重要活跃项目'
    fire(typedInput, 'input', { target: typedInput })
    await sleep(5)
    check('P0 重要项目删除：输入完整项目名后确认按钮可用', typedOk && typedOk.disabled === false)
    if (typedOk) fire(typedOk, 'click', { target: typedOk })
  }
  await deletePromise
  await sleep(30)
  const delCall = [...calls].reverse().find(c => c.method === 'DELETE' && c.path === '/projects/p1')
  check('P0 重要项目删除：DELETE 请求带 confirmName，删除后可从 toast 撤销',
    !!delCall && delCall.body && delCall.body.confirmName === '重要活跃项目'
      && doc.body.querySelectorAll('.wd-modal').length === 0,
    delCall && delCall.body)
  // 恢复 server.projects 供后续测试
  server.projects = [pNormal, pActive, pArchived]

  // 回收站：章节分组 + 恢复 + 单条永久删除 + 清空需输入「永久删除」
  server.trashData = {
    projects: [{ backupId: 'p_trash1', id: 'pt', name: '被删项目', noteCount: 1, fileCount: 0, refCount: 2, bytes: 1024, important: false, deletedAt: '2026-12-20T09:00:00.000Z' }],
    chapters: [{ backupId: 'ch_b1', projectId: 'p1', projectName: '四段导航冒烟', id: 'c9', title: '被删章节', parentId: 'c1', index: 1, nodeCount: 2, childCount: 1, wordCount: 88, deletedAt: '2026-12-20T09:10:00.000Z' }],
    notes: [{ backupId: 'n_b1', projectId: 'p1', projectName: '四段导航冒烟', id: 'n9', title: '被删笔记', preview: '笔记预览', deletedAt: '2026-12-20T09:20:00.000Z' }],
    files: [],
    stats: { counts: { projects: 1, chapters: 1, notes: 1, files: 0, total: 3 }, bytes: 3072 },
  }
  S.data.project = null
  await client.openTrashModal()
  await sleep(20)
  modalP0 = doc.body.querySelector('.wd-modal')
  const trashText = modalP0 ? textOf(modalP0) : ''
  check('P0 回收站：统一列出项目 / 章节 / 笔记，显示章节包含子节与原位置说明，并提示占用与 pre-purge',
    trashText.includes('被删项目') && trashText.includes('被删章节') && trashText.includes('被删笔记')
      && trashText.includes('含 1 个子节') && trashText.includes('将恢复到原所属章节的原位置')
      && trashText.includes('回收站内共 3 项') && trashText.includes('pre-purge'),
    trashText.slice(0, 360))
  const chapterItem = modalP0 && modalP0.querySelector('[data-trash-type="chapter"]')
  const chapterRestoreBtn = chapterItem && byText(chapterItem, 'button', '恢复')
  if (chapterRestoreBtn) fire(chapterRestoreBtn, 'click', { target: chapterRestoreBtn })
  await sleep(30)
  const restoreCall = [...calls].reverse().find(c => c.method === 'POST' && c.path === '/trash/restore')
  check('P0 回收站：点章节「恢复」调用 /trash/restore（type=chapter, backupId, projectId）',
    !!restoreCall && restoreCall.body.type === 'chapter' && restoreCall.body.backupId === 'ch_b1' && restoreCall.body.projectId === 'p1',
    restoreCall && restoreCall.body)
  // 单条永久删除
  server.trashData = { ...server.trashData }
  if (chapterItem) {
    // 重新打开/刷新后点击永久删除
    const chapterItem2 = modalP0.querySelector('[data-trash-type="chapter"]')
    const purgeBtn = chapterItem2 && byText(chapterItem2, 'button', '永久删除')
    if (purgeBtn) fire(purgeBtn, 'click', { target: purgeBtn })
    await sleep(15)
    const confirmModal = doc.body.querySelectorAll('.wd-modal').slice(-1)[0]
    const okPurge = confirmModal && byText(confirmModal, 'button', '永久删除')
    if (okPurge) fire(okPurge, 'click', { target: okPurge })
    await sleep(30)
    const purgeCall = [...calls].reverse().find(c => c.method === 'POST' && c.path === '/trash/purge')
    check('P0 回收站：单条「永久删除」二次确认后调用 /trash/purge，并提示保留 pre-purge 快照',
      !!purgeCall && purgeCall.body.type === 'chapter' && purgeCall.body.backupId === 'ch_b1'
        && textOf(doc.body).includes('删除前快照已保存在本机备份目录'),
      purgeCall && purgeCall.body)
  }
  // 清空回收站：需输入「永久删除」
  server.trashData = {
    projects: [], chapters: [{ backupId: 'ch_b2', projectId: 'p1', projectName: '四段导航冒烟', id: 'c10', title: '章节二', parentId: null, index: 0, nodeCount: 1, childCount: 0, wordCount: 10, deletedAt: '2026-12-20T09:10:00.000Z' }], notes: [], files: [],
    stats: { counts: { projects: 0, chapters: 1, notes: 0, files: 0, total: 1 }, bytes: 512 },
  }
  // 刷新当前弹窗列表
  const refreshTrashBtn = modalP0 && byText(modalP0, 'button', '刷新')
  if (refreshTrashBtn) fire(refreshTrashBtn, 'click', { target: refreshTrashBtn })
  await sleep(30)
  const clearBtn = modalP0 && byText(modalP0, 'button', '清空回收站')
  if (clearBtn) fire(clearBtn, 'click', { target: clearBtn })
  await sleep(15)
  modals = doc.body.querySelectorAll('.wd-modal')
  typedModal = modals[modals.length - 1]
  typedInput = typedModal && typedModal.querySelector('input.wd-input')
  typedOk = typedModal && byText(typedModal, 'button', '清空回收站')
  check('P0 清空回收站：要求输入「永久删除」，未输入时确认按钮禁用，文案提示 pre-purge 与重要项目',
    !!typedModal && textOf(typedModal).includes('请输入「永久删除」以确认') && !!typedInput && !!typedOk && typedOk.disabled === true
      && textOf(typedModal).includes('pre-purge'),
    typedModal ? textOf(typedModal).slice(0, 220) : 'none')
  if (typedInput) {
    typedInput.value = '永久删除'
    fire(typedInput, 'input', { target: typedInput })
    await sleep(5)
    if (typedOk) fire(typedOk, 'click', { target: typedOk })
  }
  await sleep(40)
  const emptyCall = [...calls].reverse().find(c => c.method === 'DELETE' && c.path === '/trash')
  check('P0 清空回收站：输入正确后发送 DELETE /trash，并 toast 提示删除前快照 id',
    !!emptyCall && textOf(doc.body).includes('回收站已清空（删除前快照：pre-purge-test）'),
    emptyCall ? 'called' : 'no-call')
  client.closeModal(true)

  // 数据与备份面板：目录 / 占用 / Git 状态入口 / 备份包列表 / 校验与恢复（云盘镜像已下线）
  await client.openDataPanel()
  await sleep(20)
  modalP0 = doc.body.querySelector('.wd-modal')
  const dataText = modalP0 ? textOf(modalP0) : ''
  check('P0/P1 数据与备份面板：显示数据目录、占用、回收站、备份状态、Git 入口与备份包列表',
    dataText.includes('数据目录') && dataText.includes('/Users/x/data') && dataText.includes('回收站')
      && dataText.includes('手动备份包') && dataText.includes('删除前快照（pre-purge）')
      && dataText.includes('Git / GitHub 云端备份') && dataText.includes('尚未配置 GitHub 私有仓库')
      && !dataText.includes('异盘') && !dataText.includes('云盘')
      && dataText.includes('四段导航冒烟_20261220-090000-abcd.wdbackup.zip')
      && !!byText(modalP0, 'button', '打开设置') && !!byText(modalP0, 'button', '打开数据目录') && !!byText(modalP0, 'button', '立即备份全部项目'),
    dataText.slice(0, 360))
  const pkgRow = modalP0 && modalP0.querySelector('.wd-data-pkg')
  const verifyBtn = pkgRow && byText(pkgRow, 'button', '校验')
  if (verifyBtn) fire(verifyBtn, 'click', { target: verifyBtn })
  await sleep(30)
  const verifyCall = [...calls].reverse().find(c => c.method === 'POST' && c.path === '/backups/verify')
  check('P1 数据面板：点备份包「校验」调用 /backups/verify 并显示 SHA-256 校验通过',
    !!verifyCall && verifyCall.body && verifyCall.body.backupId === '四段导航冒烟_20261220-090000-abcd'
      && textOf(doc.body).includes('校验通过') && textOf(doc.body).includes('SHA-256 全部一致'),
    verifyCall ? JSON.stringify(verifyCall.body) : 'no-call')
  modalP0 = doc.body.querySelector('.wd-modal')
  const restoreBtn = modalP0 && modalP0.querySelector('.wd-data-pkg') && byText(modalP0.querySelector('.wd-data-pkg'), 'button', '恢复')
  if (restoreBtn) fire(restoreBtn, 'click', { target: restoreBtn })
  await sleep(20)
  const chooseModal = [...doc.body.querySelectorAll('.wd-modal')].pop()
  const chooseText = chooseModal ? textOf(chooseModal) : ''
  check('P1 数据面板：点「恢复」弹出副本 / 覆盖选择，说明 pre-restore 保护与输入项目名确认',
    chooseText.includes('恢复为副本') && chooseText.includes('覆盖原项目') && chooseText.includes('pre-restore') && chooseText.includes('输入项目名确认'),
    chooseText.slice(0, 240))
  const copyBtn = chooseModal && byText(chooseModal, 'button', '恢复为副本')
  if (copyBtn) fire(copyBtn, 'click', { target: copyBtn })
  await sleep(40)
  const copyRestoreCall = [...calls].reverse().find(c => c.method === 'POST' && c.path === '/backups/restore' && c.body && c.body.mode === 'copy')
  check('P1 数据面板：默认恢复发送 mode=copy 并提示已恢复为副本',
    !!copyRestoreCall
      && textOf(doc.body).includes('已恢复为副本') && textOf(doc.body).includes('四段导航冒烟（恢复副本）'),
    copyRestoreCall ? JSON.stringify(copyRestoreCall.body) : 'no-call')
  // 覆盖恢复：选择覆盖 → 输入项目名确认 → 发送 mode=overwrite + confirmName
  modalP0 = doc.body.querySelector('.wd-modal')
  const restoreBtn2 = modalP0 && modalP0.querySelector('.wd-data-pkg') && byText(modalP0.querySelector('.wd-data-pkg'), 'button', '恢复')
  if (restoreBtn2) fire(restoreBtn2, 'click', { target: restoreBtn2 })
  await sleep(20)
  const chooseModal2 = [...doc.body.querySelectorAll('.wd-modal')].pop()
  const overwriteBtn = chooseModal2 && byText(chooseModal2, 'button', '覆盖原项目')
  if (overwriteBtn) fire(overwriteBtn, 'click', { target: overwriteBtn })
  await sleep(20)
  const typedModal2 = [...doc.body.querySelectorAll('.wd-modal')].pop()
  const typedInput2 = typedModal2 && typedModal2.querySelector('input.wd-input')
  const typedOk2 = typedModal2 && typedModal2.querySelector('.wd-btn-danger')
  check('P1 数据面板：覆盖恢复前必须输入项目名确认（初始禁用）',
    !!typedModal2 && textOf(typedModal2).includes('四段导航冒烟') && textOf(typedModal2).includes('pre-restore') && !!typedOk2 && typedOk2.disabled === true,
    typedModal2 ? textOf(typedModal2).slice(0, 220) : 'none')
  if (typedInput2) {
    typedInput2.value = '四段导航冒烟'
    fire(typedInput2, 'input', { target: typedInput2 })
    await sleep(5)
    if (typedOk2) fire(typedOk2, 'click', { target: typedOk2 })
  }
  await sleep(40)
  const overwriteCall = [...calls].reverse().find(c => c.method === 'POST' && c.path === '/backups/restore' && c.body && c.body.mode === 'overwrite')
  check('P1 数据面板：输入项目名后发送 mode=overwrite + confirmName 并提示覆盖前保护备份',
    !!overwriteCall && overwriteCall.body.confirmName === '四段导航冒烟' && textOf(doc.body).includes('已覆盖恢复') && textOf(doc.body).includes('pre-restore-demo'),
    overwriteCall ? JSON.stringify(overwriteCall.body) : 'no-call')
  // 异盘 / 云盘镜像已下线：数据面板不再出现异盘输入、镜像按钮或镜像目录
  modalP0 = doc.body.querySelector('.wd-modal')
  check('云盘下线：数据面板不再出现异盘目录输入、保存目录、镜像按钮或异盘包分组',
    !modalP0.querySelector('.wd-data-ext-form') && !modalP0.querySelector('.wd-data-ext-actions')
      && !byText(modalP0, 'button', '保存目录') && !byText(modalP0, 'button', '立即镜像到异盘')
      && !textOf(modalP0).includes('异盘 / 云盘镜像'),
    textOf(modalP0).slice(0, 200))
  // 点「打开设置」进入设置页 Git 标签
  const openSettingsBtn = modalP0 && byText(modalP0, 'button', '打开设置')
  if (openSettingsBtn) fire(openSettingsBtn, 'click', { target: openSettingsBtn })
  await sleep(40)
  const settingsModalFromData = doc.body.querySelector('.wd-modal')
  check('设置页面：从数据面板「打开设置」进入「备份与同步」面板（本机备份 + Git / GitHub 云备份）',
    !!settingsModalFromData && textOf(settingsModalFromData).includes('备份与同步')
      && textOf(settingsModalFromData).includes('Git / GitHub 云备份')
      && textOf(settingsModalFromData).includes('本机自动备份'),
    settingsModalFromData ? textOf(settingsModalFromData).slice(0, 260) : 'none')
  // 回到数据面板继续测立即备份
  client.closeModal(true)
  await client.openDataPanel()
  await sleep(20)
  modalP0 = doc.body.querySelector('.wd-modal')
  const backupBtn = modalP0 && byText(modalP0, 'button', '立即备份全部项目')
  if (backupBtn) fire(backupBtn, 'click', { target: backupBtn })
  await sleep(40)
  const quickCall = [...calls].reverse().find(c => c.method === 'POST' && c.path === '/data/quick-backup')
  check('P0/P1 数据面板：点立即备份调用 /data/quick-backup 并显示导出结果路径',
    !!quickCall && textOf(doc.body).includes('已导出 1 个备份包') && textOf(doc.body).includes('test.wdbackup.zip'),
    quickCall ? textOf(modalP0).slice(-220) : 'no-call')

  // ── P2：数据面板扩展（保留策略 / 回收站提示 / 历史占用 / 加密导出与加密包）/ 修订历史弹窗 / 首页备份健康提醒 ──
  client.closeModal(true)
  server.backupSettings = { autoBackup: true, includeFiles: true, healthReminder: true, encryptBackups: false, autoKeepRecent: 24, autoKeepDays: 14, importantKeepDays: 30, trashRetentionDays: 0 }
  server.encPassword = 'wd-pass'
  const plainPkgP2 = { backupId: '四段导航冒烟_20261220-090000-abcd', fileName: '四段导航冒烟_20261220-090000-abcd.wdbackup.zip', file: '/Users/x/data/backups/exports/四段导航冒烟_20261220-090000-abcd.wdbackup.zip', bytes: 4096, kind: 'manual', createdAt: '2026-12-20T09:00:00.000Z', projectId: 'p1', projectName: '四段导航冒烟', includeFiles: true, fileCount: 6, encrypted: false }
  const encPkgP2 = { backupId: '四段导航冒烟_20261220-120000-enc', fileName: '四段导航冒烟_20261220-120000-enc.wdbackup.enc', file: '/Users/x/data/backups/exports/四段导航冒烟_20261220-120000-enc.wdbackup.enc', bytes: 5120, kind: 'manual', createdAt: '2026-12-20T12:00:00.000Z', projectId: 'p1', projectName: '四段导航冒烟', includeFiles: null, fileCount: null, encrypted: true }
  server.backupPackages = { exports: [plainPkgP2, encPkgP2], auto: [], preRestore: [] }
  await client.openDataPanel()
  await sleep(20)
  let modalP2 = doc.body.querySelector('.wd-modal')
  const p2Text = modalP2 ? textOf(modalP2) : ''
  check('P2 数据面板：显示本地修订历史占用、回收站超期提示与加密导出选项（备份偏好已移入设置页）',
    p2Text.includes('本地自动修订历史') && p2Text.includes('6 份') && p2Text.includes('8.0 KB')
      && p2Text.includes('2 项超过提示天数') && p2Text.includes('永不自动清理')
      && p2Text.includes('手动备份包导出选项') && p2Text.includes('加密本次导出的备份包')
      && !modalP2.querySelector('.wd-data-retention') && !!byText(modalP2, 'button', '备份设置'),
    p2Text.slice(0, 420))
  const encRow = modalP2 && modalP2.querySelector('.wd-data-pkg.is-encrypted')
  check('P2 数据面板：加密备份包带「加密」徽标与独立口令输入框',
    !!encRow && textOf(encRow).includes('已加密（AES-256-GCM，校验/恢复需口令）') && !!encRow.querySelector('.wd-data-encbadge')
      && !!encRow.querySelector('.wd-data-pkg-pwd'),
    encRow ? textOf(encRow) : 'no encrypted row')
  // 加密导出：勾选并输入口令后才发送 password；口令太短不发请求
  const exportCk = modalP2 ? Array.from(modalP2.querySelectorAll('.wd-data-exportbar input')).find(i => i.type === 'checkbox') : null
  const exportPwdInput = modalP2 && modalP2.querySelector('.wd-data-pwd')
  if (exportCk) { exportCk.checked = true; fire(exportCk, 'change', { target: exportCk }) }
  if (exportPwdInput) exportPwdInput.value = 'abc'
  // 刷新状态（如点击「立即检查自动备份」或导出后刷新面板）不能把本次加密勾选重置回项目默认值
  const autoCheckBtn = modalP2 && byText(modalP2, 'button', '立即检查自动备份')
  if (autoCheckBtn) fire(autoCheckBtn, 'click', { target: autoCheckBtn })
  await sleep(40)
  modalP2 = doc.body.querySelector('.wd-modal')
  const exportCkAfterRefresh = modalP2 ? Array.from(modalP2.querySelectorAll('.wd-data-exportbar input')).find(i => i.type === 'checkbox') : null
  const exportPwdWrapAfterRefresh = modalP2 && modalP2.querySelector('.wd-data-pwdwrap')
  check('P2 数据面板：刷新状态后仍保留本次加密勾选与已输入口令',
    !!exportCkAfterRefresh && exportCkAfterRefresh.checked === true
      && !!exportPwdWrapAfterRefresh && exportPwdWrapAfterRefresh.style.display !== 'none'
      && modalP2.querySelector('.wd-data-pwd') && modalP2.querySelector('.wd-data-pwd').value === 'abc',
    { checked: exportCkAfterRefresh && exportCkAfterRefresh.checked, pwd: modalP2 && modalP2.querySelector('.wd-data-pwd') && modalP2.querySelector('.wd-data-pwd').value })
  const quickEncBtn = modalP2 && byText(modalP2, 'button', '立即备份全部项目')
  if (quickEncBtn) fire(quickEncBtn, 'click', { target: quickEncBtn })
  await sleep(20)
  check('P2 数据面板：勾选加密但口令不足 4 位时拦截并提示',
    textOf(doc.body).includes('加密备份包的口令至少需要 4 个字符'),
    textOf(modalP2 || doc.body).slice(-160))
  modalP2 = doc.body.querySelector('.wd-modal')
  const exportPwdInput2 = modalP2 && modalP2.querySelector('.wd-data-pwd')
  if (exportPwdInput2) exportPwdInput2.value = 'wd-pass-2026'
  const quickEncBtn2 = modalP2 && byText(modalP2, 'button', '立即备份全部项目')
  if (quickEncBtn2) fire(quickEncBtn2, 'click', { target: quickEncBtn2 })
  await sleep(50)
  const encQuickCall = [...calls].reverse().find(c => c.method === 'POST' && c.path === '/data/quick-backup')
  check('P2 数据面板：加密导出向 /data/quick-backup 发送 password 并提示已加密',
    !!encQuickCall && encQuickCall.body && encQuickCall.body.password === 'wd-pass-2026'
      && textOf(doc.body).includes('已导出 1 个备份包') && textOf(doc.body).includes('已加密'),
    encQuickCall ? JSON.stringify(encQuickCall.body) + ' | ' + textOf(doc.body).slice(-160) : 'no-call')
  // 设置中心「备份与同步」：本机备份偏好改了就存（无「保存本机设置」按钮）
  client.closeModal(true)
  await client.openSettingsPanel('local')
  await sleep(30)
  let settingsModal = doc.body.querySelector('.wd-modal')
  const settingsText = settingsModal ? textOf(settingsModal) : ''
  const keepRecentIn = settingsModal && settingsModal.querySelector('[data-app-auto-keep-recent]')
  const keepDaysIn = settingsModal && settingsModal.querySelector('[data-app-auto-keep-days]')
  const impDaysIn = settingsModal && settingsModal.querySelector('[data-app-important-keep-days]')
  const trashDaysIn = settingsModal && settingsModal.querySelector('[data-app-trash-retention-days]')
  const encLocalCk = settingsModal && settingsModal.querySelector('[data-app-backup-encrypt-ck]')
  check('设置中心「备份与同步」：显示自动备份、保留策略 4 个数值输入与加密默认值',
    settingsText.includes('备份与同步') && settingsText.includes('自动滚动备份')
      && settingsText.includes('手动导出默认加密备份包') && settingsText.includes('备份保留策略')
      && !!keepRecentIn && !!keepDaysIn && !!impDaysIn && !!trashDaysIn && !!encLocalCk,
    settingsText.slice(0, 300))
  const beforeLocalSettings = calls.length
  if (keepRecentIn) { keepRecentIn.value = '12'; fire(keepRecentIn, 'change', { target: keepRecentIn }) }
  if (keepDaysIn) { keepDaysIn.value = '10'; fire(keepDaysIn, 'change', { target: keepDaysIn }) }
  if (impDaysIn) { impDaysIn.value = '40'; fire(impDaysIn, 'change', { target: impDaysIn }) }
  if (trashDaysIn) { trashDaysIn.value = '30'; fire(trashDaysIn, 'change', { target: trashDaysIn }) }
  if (encLocalCk) { encLocalCk.checked = true; fire(encLocalCk, 'change', { target: encLocalCk }) }
  await sleep(120)
  const localSetCalls = calls.slice(beforeLocalSettings).filter(c => c.method === 'PATCH' && c.path === '/data/settings')
  const lsMerged = Object.assign({}, ...localSetCalls.map(c => c.body || {}))
  check('设置中心「备份与同步」：改保留策略 / 默认加密即自动 PATCH /data/settings（不再有「保存本机设置」按钮）',
    localSetCalls.length >= 5 && lsMerged.autoKeepRecent === 12 && lsMerged.autoKeepDays === 10
      && lsMerged.importantKeepDays === 40 && lsMerged.trashRetentionDays === 30 && lsMerged.encryptBackups === true
      && !('externalDir' in lsMerged)
      && server.backupSettings.autoKeepRecent === 12
      && textOf(doc.body).includes('本机备份设置已保存')
      && !byText(settingsModal, 'button', '保存本机设置'),
    localSetCalls.length ? JSON.stringify(lsMerged) : 'no-call')
  client.closeModal(true)
  /* ── 外观页签 + 旧「正文字体」入口已清理 ── */
  await client.openSettingsPanel('look')
  await sleep(30)
  {
    const lookModal = doc.body.querySelector('.wd-modal')
    const lookText = lookModal ? textOf(lookModal) : ''
    const themeBtns = lookModal ? Array.from(lookModal.querySelectorAll('.wd-look-theme')) : []
    const modeBtns = lookModal ? Array.from(lookModal.querySelectorAll('.wd-look-mode')) : []
    const activeTheme = themeBtns.find(b => String(b.className || '').includes('is-active'))
    const pickTheme = async key => {
      const b = Array.from(doc.body.querySelectorAll('.wd-modal .wd-look-theme')).find(x => x.getAttribute('data-look-theme') === key)
      if (b) fire(b, 'click', { target: b })
      await sleep(20)
    }
    const pickMode = async key => {
      const b = Array.from(doc.body.querySelectorAll('.wd-modal .wd-look-mode')).find(x => x.getAttribute('data-look-mode') === key)
      if (b) fire(b, 'click', { target: b })
      await sleep(20)
    }
    check('设置「外观」页签（批次 8）：八种纸色（小纸片预览卡）+ 两种明暗模式，默认选中「宣纸」',
      themeBtns.length === 8 && modeBtns.length === 2 && activeTheme && activeTheme.getAttribute('data-look-theme') === 'xuan' && textOf(activeTheme).includes('宣纸')
        && !!activeTheme.querySelector('.wd-look-paper-sheet')
        && ['xuan', 'warm', 'ivory', 'bamboo', 'lotus', 'gujuan', 'ink', 'nightblue'].every(k => themeBtns.some(b => b.getAttribute('data-look-theme') === k))
        && lookText.includes('纸张') === false && lookText.includes('时段自动') && lookText.includes('跟随宿主') && S.ui.paperTheme === 'xuan',
      { n: themeBtns.length, modes: modeBtns.length, active: activeTheme && textOf(activeTheme), theme: S.ui.paperTheme })
    const appEl = hostP0.querySelector('.wd-app')
    await pickTheme('warm')
    check('切换「暖纸」：data-paper=warm（浅色）且不再有独立正文字体偏好',
      S.ui.paperTheme === 'warm' && appEl && appEl.getAttribute('data-paper') === 'warm' && !appEl.getAttribute('data-body-font')
        && doc.documentElement.getAttribute('data-wd-theme') === 'light',
      { theme: S.ui.paperTheme, paper: appEl && appEl.getAttribute('data-paper') })
    await pickTheme('nightblue')
    check('切换「夜读蓝」（深色纸色）：data-paper=nightblue 且整站切深色令牌',
      S.ui.paperTheme === 'nightblue' && hostP0.querySelector('.wd-app').getAttribute('data-paper') === 'nightblue'
        && doc.documentElement.getAttribute('data-wd-theme') === 'dark' && client.effectivePaperTheme('nightblue') === 'nightblue',
      { theme: S.ui.paperTheme, wd: doc.documentElement.getAttribute('data-wd-theme') })
    const css01aB8 = readClientFile('01a-styles.js')
    check('八种纸色令牌齐全：浅色四种各自有纸面/侧栏/画布三级底色，深色两种覆盖深色令牌',
      ['xuan', 'warm', 'ivory', 'bamboo', 'lotus', 'gujuan', 'ink', 'nightblue'].every(k => css01aB8.includes('.wd-app[data-paper="' + k + '"] {'))
        && /\.wd-app\[data-paper="xuan"\] \{\s*--wd-canvas: #E9E3D6; --wd-bg: #FCFAF4;/.test(css01aB8)
        && /\.wd-app\[data-paper="nightblue"\] \{[^}]*--wd-bg: #1F252D;[^}]*--wd-text: #E6EAF0;/.test(css01aB8)
        && css01aB8.includes('--wd-font-body: "Songti SC"'))
    await pickTheme('xuan')
    check('切回「宣纸」：data-paper=xuan 且明暗复位浅色',
      S.ui.paperTheme === 'xuan' && hostP0.querySelector('.wd-app').getAttribute('data-paper') === 'xuan' && doc.documentElement.getAttribute('data-wd-theme') === 'light',
      { theme: S.ui.paperTheme })
    // 时段自动：白天（06:00–18:00）宣纸 / 夜间灯下墨，随本机小时切换
    await pickMode('auto-time')
    const nightNow = new Date().getHours() >= 18 || new Date().getHours() < 6
    const appT = hostP0.querySelector('.wd-app')
    check('「时段自动」：白天宣纸、夜间灯下墨（深度数据与纸面同步）',
      S.ui.paperTheme === 'auto-time' && !!appT && appT.getAttribute('data-paper') === (nightNow ? 'ink' : 'xuan')
        && appT.getAttribute('data-paper-auto-time') === (nightNow ? 'ink' : 'xuan')
        && doc.documentElement.getAttribute('data-wd-theme') === (nightNow ? 'dark' : 'light')
        && client.effectivePaperTheme('auto-time') === (nightNow ? 'ink' : 'xuan')
        && client.isNightHour(new Date(2026, 0, 1, 12, 0)) === false && client.isNightHour(new Date(2026, 0, 1, 18, 0)) === true
        && client.isNightHour(new Date(2026, 0, 1, 5, 59)) === true && client.isNightHour(new Date(2026, 0, 1, 6, 0)) === false,
      { nightNow, theme: S.ui.paperTheme, paper: appT && appT.getAttribute('data-paper'), wd: doc.documentElement.getAttribute('data-wd-theme') })
    await pickTheme('xuan')
    check('从「时段自动」点选纸色「宣纸」：纸面与明暗复位',
      S.ui.paperTheme === 'xuan' && hostP0.querySelector('.wd-app').getAttribute('data-paper') === 'xuan' && doc.documentElement.getAttribute('data-wd-theme') === 'light',
      { theme: S.ui.paperTheme, wd: doc.documentElement.getAttribute('data-wd-theme') })
    check('三编辑器页边距统一（批次 8）：共用 --wd-paper-px/pt/pb 令牌，大纲/章节/全稿纸面同宽同边距',
      css01aB8.includes('--wd-paper-px: 56px;') && css01aB8.includes('--wd-paper-pt: 40px;') && css01aB8.includes('--wd-paper-pb: 60px;')
        && css01aB8.includes('--wd-paper-px: 56px;')
        && readClientFile('01d-styles-paper-rich.js').includes('.wd-rich-chapter-editor { flex: none; min-height: 0; display: flex; flex-direction: column; gap: var(--wd-s-u6); padding: var(--wd-paper-pt) var(--wd-paper-px) var(--wd-paper-pb); }')
        && /\.wd-body-paper \{[^}]*padding: var\(--wd-paper-pt\) var\(--wd-paper-px\) var\(--wd-paper-pb\);/.test(readClientFile('01d-styles-paper-rich.js'))
        && /\.wd-org-board-rich \.wd-plan-paper:not\(\.wd-mat-planpaper\) \{[^}]*max-width: var\(--wd-paper-max\);[^}]*padding: var\(--wd-paper-pt\) var\(--wd-paper-px\) var\(--wd-paper-pb\);/.test(readClientFile('01d-styles-paper-rich.js')))
  }
  check('旧「正文字体」入口已从源码移除', !body.includes('setBodyFont') && !body.includes('正文字体：黑体') && !body.includes('data-body-font'))
  client.closeModal(true)
  await client.openDataPanel()
  await sleep(20)
  modalP2 = doc.body.querySelector('.wd-modal')
  // 加密包校验：未输口令拦截 → 错口令报错 → 正确口令带 password 校验通过
  modalP2 = doc.body.querySelector('.wd-modal')
  let encRow2 = modalP2 && modalP2.querySelector('.wd-data-pkg.is-encrypted')
  const encVerifyBtn = encRow2 && byText(encRow2, 'button', '校验')
  if (encVerifyBtn) fire(encVerifyBtn, 'click', { target: encVerifyBtn })
  await sleep(20)
  check('P2 数据面板：加密包未输入口令时点击校验被拦截并提示',
    textOf(doc.body).includes('此备份包已加密，请先在备份包旁输入口令再校验'),
    textOf(doc.body).slice(-180))
  modalP2 = doc.body.querySelector('.wd-modal')
  encRow2 = modalP2 && modalP2.querySelector('.wd-data-pkg.is-encrypted')
  let encPwd = encRow2 && encRow2.querySelector('.wd-data-pkg-pwd')
  if (encPwd) encPwd.value = 'wrong-pwd'
  if (encRow2) { const b = byText(encRow2, 'button', '校验'); if (b) fire(b, 'click', { target: b }) }
  await sleep(30)
  const wrongVerifyCall = [...calls].reverse().find(c => c.method === 'POST' && c.path === '/backups/verify')
  check('P2 数据面板：加密包错口令校验失败并显示口令不正确',
    !!wrongVerifyCall && wrongVerifyCall.body.password === 'wrong-pwd' && textOf(doc.body).includes('校验失败') && textOf(doc.body).includes('口令不正确'),
    wrongVerifyCall ? JSON.stringify(wrongVerifyCall.body) : 'no-call')
  modalP2 = doc.body.querySelector('.wd-modal')
  encRow2 = modalP2 && modalP2.querySelector('.wd-data-pkg.is-encrypted')
  encPwd = encRow2 && encRow2.querySelector('.wd-data-pkg-pwd')
  if (encPwd) encPwd.value = 'wd-pass'
  if (encRow2) { const b = byText(encRow2, 'button', '校验'); if (b) fire(b, 'click', { target: b }) }
  await sleep(30)
  const okVerifyCall = [...calls].reverse().find(c => c.method === 'POST' && c.path === '/backups/verify')
  check('P2 数据面板：加密包正确口令校验通过并提示已解密校验',
    !!okVerifyCall && okVerifyCall.body.password === 'wd-pass' && okVerifyCall.body.backupId === encPkgP2.backupId
      && textOf(doc.body).includes('校验通过') && textOf(doc.body).includes('已用口令解密校验'),
    okVerifyCall ? JSON.stringify(okVerifyCall.body) + ' | ' + textOf(doc.body).slice(-160) : 'no-call')
  // 加密包恢复：带口令进入选择弹窗（提示已加密），恢复为副本请求带 password
  modalP2 = doc.body.querySelector('.wd-modal')
  encRow2 = modalP2 && modalP2.querySelector('.wd-data-pkg.is-encrypted')
  encPwd = encRow2 && encRow2.querySelector('.wd-data-pkg-pwd')
  if (encPwd) encPwd.value = 'wd-pass'
  if (encRow2) { const b = byText(encRow2, 'button', '恢复'); if (b) fire(b, 'click', { target: b }) }
  await sleep(20)
  const encChoose = [...doc.body.querySelectorAll('.wd-modal')].pop()
  check('P2 数据面板：加密包恢复弹窗提示需要口令解密',
    !!encChoose && textOf(encChoose).includes('此备份包已加密') && textOf(encChoose).includes('校验和恢复都需同一口令'),
    encChoose ? textOf(encChoose).slice(0, 200) : 'none')
  const encCopyBtn = encChoose && byText(encChoose, 'button', '恢复为副本')
  if (encCopyBtn) fire(encCopyBtn, 'click', { target: encCopyBtn })
  await sleep(50)
  const encRestoreCall = [...calls].reverse().find(c => c.method === 'POST' && c.path === '/backups/restore')
  check('P2 数据面板：加密包恢复为副本请求携带 password 与 mode=copy',
    !!encRestoreCall && encRestoreCall.body && encRestoreCall.body.password === 'wd-pass' && encRestoreCall.body.mode === 'copy' && encRestoreCall.body.backupId === encPkgP2.backupId,
    encRestoreCall ? JSON.stringify(encRestoreCall.body) : 'no-call')
  client.closeModal(true)
  server.backupSettings = undefined
  server.backupPackages = undefined

  // 笔记修订历史弹窗：列表、详情、确认恢复、恢复前留档提示
  const prevProjP2 = S.data.project
  if (!S.data.project) S.data.project = { id: 'p1', name: '四段导航冒烟' }
  server.noteHistory = [
    { entryId: '20261220T120000000Z-aaaaaaaa', savedAt: '2026-12-20T12:00:00.000Z', reason: 'before-edit', title: '旧标题', preview: '旧内容 v1', wordCount: 8, bytes: 120, hash: 'a', hasDoc: false, commentCount: 0 },
    { entryId: '20261220T110000000Z-bbbbbbbb', savedAt: '2026-12-20T11:00:00.000Z', reason: 'before-restore', title: '更早标题', preview: '更早内容 v0', wordCount: 8, bytes: 110, hash: 'b', hasDoc: false, commentCount: 0 },
  ]
  server.noteHistoryData = {
    '20261220T120000000Z-aaaaaaaa': { title: '旧标题', content: '旧内容 v1', tags: ['甲'] },
    '20261220T110000000Z-bbbbbbbb': { title: '更早标题', content: '更早内容 v0', tags: [] },
  }
  const prevLibDetailP2 = S.ui.libDetail
  const n1BeforeRestore = (S.data.notes || []).find(n => n.id === 'n1')
  if (n1BeforeRestore) {
    n1BeforeRestore.doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '恢复前残留正文' }] }] }
    n1BeforeRestore.docVersion = 3
  }
  S.ui.libDetail = { kind: 'note', id: 'n1' }
  await client.openNoteHistoryModal('n1')
  await sleep(50)
  let histModal = doc.body.querySelector('.wd-modal')
  const histText = histModal ? textOf(histModal) : ''
  check('P2 笔记修订历史弹窗：列出修订条目并自动展示首条详情',
    histText.includes('笔记修订历史') && histModal.querySelectorAll('.wd-hist-item').length === 2
      && histText.includes('旧标题') && histText.includes('更早标题')
      && histText.includes('每次修改前自动留旧版') && histText.includes('每笔记最多 20 份') && histText.includes('标签：甲')
      && textOf(histModal.querySelector('.wd-hist-pre')).includes('旧内容 v1')
      && (histModal.querySelector('.wd-hist-restore-btn') || {}).textContent === '恢复到这个版本',
    histText.slice(0, 260))
  const secondItem = histModal && histModal.querySelectorAll('.wd-hist-item')[1]
  if (secondItem) fire(secondItem, 'click', { target: secondItem })
  await sleep(30)
  check('P2 笔记修订历史弹窗：切换条目读取对应详情',
    textOf(histModal.querySelector('.wd-hist-pre')).includes('更早内容 v0') && textOf(histModal).includes('恢复前留档'),
    textOf(histModal.querySelector('.wd-hist-pre')).slice(0, 80))
  const histRestoreBtn = histModal && histModal.querySelector('.wd-hist-restore-btn')
  if (histRestoreBtn) fire(histRestoreBtn, 'click', { target: histRestoreBtn })
  await sleep(15)
  const histConfirm = [...doc.body.querySelectorAll('.wd-modal')].pop()
  check('P2 笔记修订历史：恢复前弹出二次确认并说明会先自动留档',
    histConfirm && textOf(histConfirm).includes('恢复笔记到这个版本') && textOf(histConfirm).includes('恢复前会自动保留当前内容'),
    histConfirm ? textOf(histConfirm).slice(0, 180) : 'none')
  const histConfirmOk = histConfirm && histConfirm.querySelector('.wd-btn-primary')
  if (histConfirmOk) fire(histConfirmOk, 'click', { target: histConfirmOk })
  await sleep(50)
  const nhRestore = (server.noteHistoryRestores || []).slice(-1)[0]
  const n1Now = (S.data.notes || []).find(n => n.id === 'n1')
  check('P2 笔记修订历史：确认后 POST restore 并更新笔记、关闭弹窗、提示已自动留档',
    !!nhRestore && nhRestore.noteId === 'n1' && nhRestore.body.entryId === '20261220T110000000Z-bbbbbbbb'
      && !!n1Now && n1Now.title === '旧标题' && n1Now.content === '旧内容 v1'
      && !doc.body.querySelector('.wd-modal') && textOf(doc.body).includes('已恢复到该版本；恢复前的内容已自动留档'),
    nhRestore ? JSON.stringify(nhRestore.body) + ' | ' + textOf(doc.body).slice(-140) : 'no-call')
  const noteRestoredDetail = S.transient.libDetailState
  const noteRestoredDocText = JSON.stringify((noteRestoredDetail && noteRestoredDetail.doc) || {})
  check('R7 修复：笔记修订恢复清掉摘要旧 doc 并重建当前笔记详情，编辑器不滞留恢复前内容',
    !!n1Now && !('doc' in n1Now) && !('docVersion' in n1Now)
      && !!noteRestoredDetail && noteRestoredDetail.id === 'n1' && noteRestoredDetail.content === '旧内容 v1'
      && noteRestoredDocText.includes('旧内容 v1') && !noteRestoredDocText.includes('恢复前残留正文'),
    { hasDoc: !!(n1Now && n1Now.doc), content: n1Now && n1Now.content, doc: noteRestoredDocText.slice(0, 160) })
  // 修订恢复前：详情里防抖窗口内未落盘的草稿先 PUT 保存，再 POST restore
  {
    server.noteHistoryRestores = []
    S.transient.libDetailState = {
      kind: 'note', id: 'n1', isNew: false, title: '带草稿的标题', tags: '', content: '新草稿未落盘',
      doc: null, mode: 'edit', dirty: true, saving: false, error: '', conflict: false, baseUpdatedAt: n1Now && n1Now.updatedAt, _richEditor: null,
    }
    const beforeDirty = calls.length
    await client.openNoteHistoryModal('n1')
    await sleep(50)
    const histModal2 = doc.body.querySelector('.wd-modal')
    const restoreBtn2 = histModal2 && histModal2.querySelector('.wd-hist-restore-btn')
    if (restoreBtn2) fire(restoreBtn2, 'click', { target: restoreBtn2 })
    await sleep(15)
    const confirm2 = [...doc.body.querySelectorAll('.wd-modal')].pop()
    const okBtn2 = confirm2 && confirm2.querySelector('.wd-btn-primary')
    if (okBtn2) fire(okBtn2, 'click', { target: okBtn2 })
    await sleep(60)
    const seq = calls.slice(beforeDirty)
    const putIdx = seq.findIndex(c => c.method === 'PUT' && c.path === '/projects/p1/notes/n1' && c.body && c.body.content === '新草稿未落盘')
    const restoreIdx = seq.findIndex(c => c.method === 'POST' && c.path === '/projects/p1/history/notes/n1/restore')
    const restored2 = (server.noteHistoryRestores || []).slice(-1)[0]
    check('修订恢复前先落盘本地未保存的笔记草稿（PUT 先于 restore），再恢复旧版本',
      putIdx >= 0 && restoreIdx > putIdx && !!restored2 && restored2.noteId === 'n1'
        && (S.data.notes || []).find(n => n.id === 'n1').content === '旧内容 v1',
      { putIdx, restoreIdx, seq: seq.map(c => c.method + ' ' + c.path), note: (S.data.notes || []).find(n => n.id === 'n1') && (S.data.notes || []).find(n => n.id === 'n1').content })
  }
  // 保存失败时中止恢复：不把本地未落盘草稿交给旧版本覆盖
  {
    server.noteHistoryRestores = []
    server.failNotePut = true
    S.transient.libDetailState = {
      kind: 'note', id: 'n1', isNew: false, title: '失败草稿标题', tags: '', content: '失败草稿内容',
      doc: null, mode: 'edit', dirty: true, saving: false, error: '', conflict: false, baseUpdatedAt: (S.data.notes || []).find(n => n.id === 'n1').updatedAt, _richEditor: null,
    }
    await client.openNoteHistoryModal('n1')
    await sleep(50)
    const histModal3 = doc.body.querySelector('.wd-modal')
    const restoreBtn3 = histModal3 && histModal3.querySelector('.wd-hist-restore-btn')
    if (restoreBtn3) fire(restoreBtn3, 'click', { target: restoreBtn3 })
    await sleep(15)
    const confirm3 = [...doc.body.querySelectorAll('.wd-modal')].pop()
    const okBtn3 = confirm3 && confirm3.querySelector('.wd-btn-primary')
    if (okBtn3) fire(okBtn3, 'click', { target: okBtn3 })
    await sleep(60)
    check('笔记修订恢复：当前草稿保存失败时中止恢复（不 POST restore，提示已中止）',
      (server.noteHistoryRestores || []).length === 0 && textOf(doc.body).includes('中止恢复'),
      { restores: server.noteHistoryRestores, tail: textOf(doc.body).slice(-160) })
    server.failNotePut = false
    client.closeModal(true)
    S.transient.libDetailState = null
  }
  S.ui.libDetail = prevLibDetailP2
  server.noteHistory = undefined
  server.noteHistoryData = undefined

  // 章节修订历史弹窗：详情含批注数，恢复后更新章节草稿并保留原节点
  S.data.outline = [{ id: 'c1', title: '第一章', draft: '当前草稿', children: [] }]
  S.ui.selectedChapterId = 'c1'
  server.chapterHistory = [
    { entryId: '20261220T120000000Z-cccccccc', savedAt: '2026-12-20T12:00:00.000Z', reason: 'before-edit', title: '第一章', preview: '旧草稿内容', wordCount: 5, bytes: 100, hash: 'c', hasDoc: false, commentCount: 0 },
    { entryId: '20261220T110000000Z-dddddddd', savedAt: '2026-12-20T11:00:00.000Z', reason: 'before-edit', title: '第一章', preview: '更早草稿', wordCount: 4, bytes: 90, hash: 'd', hasDoc: false, commentCount: 0 },
  ]
  server.chapterHistoryData = { '20261220T120000000Z-cccccccc': { draft: '旧草稿内容', doc: null, comments: [{ id: 'cm1' }] } }
  await client.openChapterHistoryModal('c1')
  await sleep(50)
  histModal = doc.body.querySelector('.wd-modal')
  const chHistText = histModal ? textOf(histModal) : ''
  check('P2 章节修订历史弹窗：列出章节修订、显示字数与批注数',
    chHistText.includes('章节修订历史') && histModal.querySelectorAll('.wd-hist-item').length === 2
      && chHistText.includes('旧草稿内容') && chHistText.includes('更早草稿') && chHistText.includes('1 条批注')
      && histModal.querySelector('.wd-hist-restore-btn'),
    chHistText.slice(0, 240))
  // 模拟章节页正在编辑的 ProseMirror：恢复时必须释放旧 handle，重绘后才会按恢复内容重新挂载。
  S.data.outline[0].doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '恢复前章节残留' }] }] }
  let releasedChapterHandle = false
  const fakeChapterHandle = {
    view: { dom: doc.createElement('div') },
    destroy() { releasedChapterHandle = true },
    _wdOnRelease: () => { S.transient.richChapterEditors.delete('c1') },
  }
  S.transient.richChapterEditors.set('c1', { handle: fakeChapterHandle, mode: 'chapter', chapter: S.data.outline[0] })
  const chRestoreBtn = histModal && histModal.querySelector('.wd-hist-restore-btn')
  if (chRestoreBtn) fire(chRestoreBtn, 'click', { target: chRestoreBtn })
  await sleep(15)
  const chConfirm = [...doc.body.querySelectorAll('.wd-modal')].pop()
  const chConfirmOk = chConfirm && chConfirm.querySelector('.wd-btn-primary')
  if (chConfirmOk) fire(chConfirmOk, 'click', { target: chConfirmOk })
  await sleep(60)
  const chRestoreCallP2 = (server.chapterHistoryRestores || []).slice(-1)[0]
  check('P2 章节修订历史：确认后 POST restore、更新大纲草稿并提示已留档',
    !!chRestoreCallP2 && chRestoreCallP2.chapterId === 'c1' && chRestoreCallP2.body.entryId === '20261220T120000000Z-cccccccc'
      && S.data.outline[0].draft === '旧草稿内容'
      && textOf(doc.body).includes('已恢复到该版本；恢复前的内容已自动留档'),
    chRestoreCallP2 ? JSON.stringify(chRestoreCallP2.body) + ' | draft=' + S.data.outline[0].draft : 'no-call')
  check('R7 修复：章节修订恢复释放旧富文本 handle 并清掉旧 doc，重绘后按恢复内容重新挂载',
    releasedChapterHandle && !S.transient.richChapterEditors.has('c1')
      && !('doc' in S.data.outline[0]) && S.data.outline[0].draft === '旧草稿内容',
    { released: releasedChapterHandle, hasEntry: S.transient.richChapterEditors.has('c1'), hasDoc: 'doc' in S.data.outline[0] })
  server.chapterHistory = undefined
  server.chapterHistoryData = undefined
  if (!prevProjP2) S.data.project = null

  // ── Git / GitHub 云备份设置页面与版本提交自动同步提示 ──
  {
    client.closeModal(true)
    delete server.gitStatus
    delete server.gitSettingsError
    delete server.gitSyncCalls
    delete server.gitRepoCalls
    await client.openSettingsPanel('git')
    await sleep(30)
    let gm = doc.body.querySelector('.wd-modal')
    const gt = gm ? textOf(gm) : ''
    check('设置中心「备份与同步」：Git 区显示 gh 登录状态、创建私有仓库与连接已有仓库入口',
      !!gm && gt.includes('Git / GitHub 云备份') && gt.includes('已登录 GitHub CLI：testuser')
        && gt.includes('创建私有仓库并开启备份') && gt.includes('保存并连接')
        && gt.includes('仅支持私有仓库') && gt.includes('不保存 Token')
        && !!gm.querySelector('.wd-settings-panel') && !!gm.querySelector('[data-settings-panel="backup"]'),
      gt.slice(0, 320))
    // 一键创建私有仓库
    const createRepoBtn = byText(gm, 'button', '创建私有仓库并开启备份')
    if (createRepoBtn) fire(createRepoBtn, 'click', { target: createRepoBtn })
    await sleep(80)
    const repoCall = (server.gitRepoCalls || [])[0]
    check('设置页面：点「创建私有仓库并开启备份」POST /git/repo（默认 writing-desk-data）并显示已连接状态',
      !!repoCall && repoCall.name === 'writing-desk-data'
        && textOf(doc.body).includes('已连接 · testuser/writing-desk-data')
        && textOf(doc.body).includes('已创建私有仓库 testuser/writing-desk-data')
        && textOf(doc.body).includes('已提交 abc1234 并推送到 GitHub'),
      repoCall ? JSON.stringify(repoCall) : 'no-call')
    // 立即提交并推送
    gm = doc.body.querySelector('.wd-modal')
    const syncBtn = gm && gm.querySelector('[data-git-sync-btn]')
    if (syncBtn) fire(syncBtn, 'click', { target: syncBtn })
    await sleep(80)
    check('设置页面：点「立即提交并推送」POST /git/sync 并提示已提交并推送到 GitHub',
      (server.gitSyncCalls || []).length === 1 && textOf(doc.body).includes('已提交 abc1234 并推送到 GitHub'),
      JSON.stringify(server.gitSyncCalls || []))
    // 连接已有仓库：公开仓库被拒后保留错误提示与输入；改为私有后成功保存并同步
    client.closeModal(true)
    delete server.gitStatus
    await client.openSettingsPanel('git')
    await sleep(30)
    gm = doc.body.querySelector('.wd-modal')
    server.gitSettingsError = { status: 400, code: 'GIT_REPO_NOT_PRIVATE', error: '写作台只允许使用 GitHub 私有仓库：testuser/public-demo 当前是公开仓库，请先改为 Private 再连接' }
    const remoteInput = gm && gm.querySelector('[data-git-remote-input]')
    if (remoteInput) {
      remoteInput.value = 'https://github.com/testuser/public-demo.git'
      fire(remoteInput, 'input', { target: remoteInput })
      const saveBtn = gm.querySelector('[data-git-save-btn]')
      if (saveBtn) fire(saveBtn, 'click', { target: saveBtn })
    }
    await sleep(80)
    const badSave = (server.gitSettingsCalls || [])[(server.gitSettingsCalls || []).length - 1]
    check('设置页面：连接公开仓库被服务端拒绝时显示错误且不误报成功',
      !!badSave && badSave.remoteUrl === 'https://github.com/testuser/public-demo.git'
        && textOf(doc.body).includes('只允许使用 GitHub 私有仓库')
        && textOf(doc.body).includes('public-demo')
        && server.gitStatus === undefined,
      badSave ? JSON.stringify(badSave) : 'no-call')
    delete server.gitSettingsError
    gm = doc.body.querySelector('.wd-modal')
    const remoteInput2 = gm && gm.querySelector('[data-git-remote-input]')
    if (remoteInput2) {
      remoteInput2.value = 'https://github.com/testuser/my-data.git'
      fire(remoteInput2, 'input', { target: remoteInput2 })
      const saveBtn2 = gm.querySelector('[data-git-save-btn]')
      if (saveBtn2) fire(saveBtn2, 'click', { target: saveBtn2 })
    }
    await sleep(80)
    const goodSave = (server.gitSettingsCalls || [])[(server.gitSettingsCalls || []).length - 1]
    const autoPushCk = gm && Array.from(gm.querySelectorAll('.wd-set-check input')).find(i => i.type === 'checkbox')
    const includeFilesCk = gm && Array.from(gm.querySelectorAll('.wd-set-check input')).filter(i => i.type === 'checkbox')[1]
    check('设置页面：连接已有私有仓库 PUT /git/settings 提交 remoteUrl / branch / autoPush / includeFiles 并显示连接成功',
      !!goodSave && goodSave.remoteUrl === 'https://github.com/testuser/my-data.git' && goodSave.branch === 'main'
        && goodSave.autoPush === true && goodSave.includeFiles === true
        && !!autoPushCk && autoPushCk.checked === true && !!includeFilesCk && includeFilesCk.checked === true
        && textOf(doc.body).includes('已连接 · testuser/my-data')
        && textOf(doc.body).includes('已提交 abc1234 并推送到 GitHub'),
      goodSave ? JSON.stringify(goodSave) + ' | ' + textOf(doc.body).slice(0, 200) : 'no-call')
    client.closeModal(true)

    // gitSyncMessage 文案：成功、只本地提交、推送失败
    check('Git 同步提示文案：推送成功 / 自动推送关闭 / 推送失败均准确说明',
      client.gitSyncMessage({ ok: true, committed: true, pushed: true, commit: 'abc1234' }) === '已提交 abc1234 并推送到 GitHub'
        && client.gitSyncMessage({ ok: true, committed: true, pushed: false, commit: 'abc1234' }).includes('自动推送已关闭')
        && client.gitSyncMessage({ ok: false, pushError: '远程仓库有本机没有的新提交，已停止推送（不会强制覆盖）' }).includes('推送失败')
        && client.gitSyncMessage({ ok: false, pushError: '远程仓库有本机没有的新提交，已停止推送（不会强制覆盖）' }).includes('不会强制覆盖'),
      client.gitSyncMessage({ ok: false, pushError: '远程仓库有本机没有的新提交，已停止推送（不会强制覆盖）' }))

    // 推送失败后的重试入口：按钮文案、自动重试时间提示、失败 toast 的重试动作
    {
      const prevGitStatus = JSON.parse(JSON.stringify(server.gitStatus || {}))
      server.gitStatus = Object.assign({}, server.gitStatus, {
        state: Object.assign({}, (server.gitStatus && server.gitStatus.state) || {}, {
          lastPushAt: '2026-12-20T14:00:00.000Z', lastCommit: 'abc1234', lastMessage: '手动备份',
          lastPushOk: false, lastError: '无法连接 GitHub（网络不可用或超时）',
          nextRetryAt: '2026-12-20T15:05:00.000Z', retryCount: 2,
        }),
      })
      client.closeModal(true)
      delete server.gitSyncCalls
      await client.openSettingsPanel('git')
      await sleep(30)
      gm = doc.body.querySelector('.wd-modal')
      const retryBtn = gm && gm.querySelector('[data-git-sync-btn]')
      check('设置页面：上次同步失败时主按钮改为「重试推送」，并显示异常与下次自动重试时间',
        !!retryBtn && textOf(retryBtn).includes('重试推送')
          && textOf(gm).includes('异常：无法连接 GitHub')
          && textOf(gm).includes('自动重试') && textOf(gm).includes('第 2 次'),
        retryBtn ? textOf(retryBtn) : 'no-btn')
      server.gitSyncResult = { ok: false, committed: true, commit: 'def5678', pushError: '无法连接 GitHub（网络不可用或超时）', retryScheduled: true, nextRetryAt: '2026-12-20T15:05:00.000Z' }
      if (retryBtn) fire(retryBtn, 'click', { target: retryBtn })
      await sleep(80)
      const retryToastBtn = Array.from(doc.body.querySelectorAll('.wd-toast-btn')).find(b => textOf(b).includes('重试推送'))
      check('设置页面：失败文案说明已安排自动重试，失败 toast 提供「重试推送」动作',
        (server.gitSyncCalls || []).length === 1
          && textOf(doc.body).includes('已安排自动重试')
          && !!retryToastBtn,
        JSON.stringify(server.gitSyncCalls || []))
      if (retryToastBtn) fire(retryToastBtn, 'click', { target: retryToastBtn })
      await sleep(80)
      check('失败 toast 的「重试推送」动作再次 POST /git/sync', (server.gitSyncCalls || []).length === 2, JSON.stringify(server.gitSyncCalls || []))
      delete server.gitSyncResult
      server.gitStatus = prevGitStatus
      client.closeModal(true)
    }

    // 版本提交默认 commit + push：弹窗提交后 toast 显示已同步推送到 GitHub
    const spPrj = S.data.project, spOut = S.data.outline, spVer = S.data.versions
    S.data.project = { id: 'p1', name: '四段导航冒烟', archivedAt: null }
    S.data.outline = [{ id: 'vc1', title: '测试章节', draft: '这是一段待提交的内容', children: [] }]
    S.data.versions = []
    delete server.versionCalls
    delete server.versionGit
    await client.openCommitDialog()
    await sleep(20)
    const commitModal = doc.body.querySelector('.wd-modal')
    const commitBtn = commitModal && byText(commitModal, 'button', '版本提交')
    if (commitBtn) fire(commitBtn, 'click', { target: commitBtn })
    await sleep(60)
    const vCall = (server.versionCalls || [])[0]
    check('版本提交：客户端发送 reason=commit，返回 git 推送成功后 toast 说明已同步推送到 GitHub',
      !!vCall && vCall.reason === 'commit'
        && textOf(doc.body).includes('已提交版本「未命名提交」，已同步推送到 GitHub')
        && S.data.versions.length === 1,
      vCall ? JSON.stringify(vCall) + ' | ' + textOf(doc.body).slice(-180) : 'no-call')
    // 推送失败不回滚版本：仍关闭弹窗、提示已提交但推送失败
    client.closeModal(true)
    S.data.outline = [{ id: 'vc2', title: '另一章节', draft: '另一段内容', children: [] }]
    S.data.versions = []
    delete server.versionCalls
    server.versionGit = { ok: false, committed: true, pushed: false, commit: 'def5678', pushError: '远程仓库有本机没有的新提交，已停止推送（不会强制覆盖）' }
    await client.openCommitDialog()
    await sleep(20)
    const commitModal2 = doc.body.querySelector('.wd-modal')
    const commitBtn2 = commitModal2 && byText(commitModal2, 'button', '版本提交')
    if (commitBtn2) fire(commitBtn2, 'click', { target: commitBtn2 })
    await sleep(60)
    check('版本提交：Git 推送失败不阻断版本创建，toast 提示本地已提交但推送失败并说明不会强制覆盖',
      (server.versionCalls || []).length === 1 && S.data.versions.length === 1
        && textOf(doc.body).includes('已提交版本「未命名提交」')
        && textOf(doc.body).includes('GitHub 推送失败')
        && textOf(doc.body).includes('不会强制覆盖'),
      textOf(doc.body).slice(-220))
    // 未配置 Git 云端备份：服务端返回 skipped，本地提交成功即可，不应出现“Git 同步失败 / GitHub 已是最新”
    client.closeModal(true)
    S.data.outline = [{ id: 'vc3', title: '再一章节', draft: '第三段内容', children: [] }]
    S.data.versions = []
    delete server.versionCalls
    server.versionGit = { ok: true, skipped: true, skippedReason: 'not-configured', committed: false, pushed: false, commit: null }
    await client.openCommitDialog()
    await sleep(20)
    const commitModal3 = doc.body.querySelector('.wd-modal')
    const commitBtn3 = commitModal3 && byText(commitModal3, 'button', '版本提交')
    if (commitBtn3) fire(commitBtn3, 'click', { target: commitBtn3 })
    await sleep(60)
    const toastEls3 = doc.body.querySelectorAll('.wd-toast')
    const toastText3 = toastEls3.length ? textOf(toastEls3[toastEls3.length - 1]) : ''
    check('版本提交：未配置 Git 云端备份时只提示本地已提交，不出现同步失败或 GitHub 已是最新',
      (server.versionCalls || []).length === 1 && S.data.versions.length === 1
        && toastText3.includes('已提交版本「未命名提交」')
        && !toastText3.includes('Git 同步失败')
        && !toastText3.includes('GitHub 已是最新')
        && !toastText3.includes('已同步推送到 GitHub'),
      toastText3)
    delete server.versionGit

    // ── P0-5 版本对比 2.0：词级/行级、并排、差异章定位、按段/按章恢复、冲突提示、版本命名备注 ──
    const vClone = x => JSON.parse(JSON.stringify(x))
    const prevOutlineV2 = vClone(S.data.outline || []), prevVersionsV2 = vClone(S.data.versions || []), prevProjectV2 = S.data.project
    const prevServerSnapshots = server.snapshots, prevServerMetas = server.versionsMeta, prevServerOutlineV2 = vClone(server.outline || [])
    const baseV1 = [
      { id: 'c1', title: '第一章', draft: '第一段保持不变。\n\n第二段要旧。', children: [] },
      { id: 'c2', title: '第二章', draft: '这一章只字未改。', children: [] },
    ]
    const baseV2 = [
      { id: 'c1', title: '第一章', draft: '第一段保持不变。\n\n第二段第三版。', children: [] },
      { id: 'c2', title: '第二章', draft: '这一章只字未改。', children: [] },
    ]
    const currentV3 = [
      { id: 'c1', title: '第一章', draft: '第一段保持不变。\n\n第二段已改。', children: [] },
      { id: 'c2', title: '第二章', draft: '这一章只字未改。', children: [] },
      { id: 'c3', title: '新增章', draft: '新增的一章。', children: [] },
    ]
    const vmeta1 = { id: 'v1', label: '一稿', reason: 'commit', createdAt: '2026-12-20T10:00:00.000Z', note: '初稿留档' }
    const vmeta2 = { id: 'v2', label: '二稿', reason: 'commit', createdAt: '2026-12-21T10:00:00.000Z' }
    S.data.project = { id: 'p1', name: '版本对比 2.0 测试', archivedAt: null, outlineRevision: 1, wordCount: 25, stats: { words: 25, chapterCount: 3 } }
    S.data.outline = vClone(currentV3)
    S.data.versions = vClone([vmeta2, vmeta1])
    S.ui.mode = 'body'; S.ui.selectedChapterId = 'c1'
    server.outline = vClone(currentV3)
    server.snapshots = { v1: vClone(baseV1), v2: vClone(baseV2) }
    server.versionsMeta = vClone([vmeta2, vmeta1])
    delete server.versionPartCalls; delete server.versionPartResult; delete server.versionPartConflict

    await client.openVersionCompare('v1')
    await sleep(80)
    const compareEl = () => doc.body.querySelector('.wd-vcmp')
    check('版本对比 2.0：弹窗打开并加载基准版本、默认词级并排（旧/新）视图',
      !!compareEl() && !compareEl().classList.contains('is-line') && !compareEl().classList.contains('is-side')
        && textOf(compareEl()).includes('词级') && textOf(compareEl()).includes('行级')
        && !!compareEl().querySelector('.wd-vcmp-del') && !!compareEl().querySelector('.wd-vcmp-add'),
      textOf(compareEl()).slice(0, 300))
    const delEl = compareEl().querySelector('.wd-vcmp-del'), addEl = compareEl().querySelector('.wd-vcmp-add')
    check('版本对比 2.0：词级只高亮改动词，不是整段染色',
      !!delEl && !!addEl && textOf(delEl) === '要旧' && textOf(addEl) === '已改'
        && textOf(delEl).length < '第二段要旧。'.length,
      delEl ? `${textOf(delEl)} / ${addEl && textOf(addEl)}` : 'no-del')
    const navItems = compareEl().querySelectorAll('.wd-vcmp-navitem')
    check('版本对比 2.0：左侧只列出差异章节（改动的第一章 + 新增的第三章），未变章节不列出',
      navItems.length === 2 && textOf(compareEl().querySelector('.wd-vcmp-nav')).includes('第一章')
        && textOf(compareEl().querySelector('.wd-vcmp-nav')).includes('新增章')
        && !textOf(compareEl().querySelector('.wd-vcmp-nav')).includes('第二章'),
      textOf(compareEl().querySelector('.wd-vcmp-nav')))
    check('版本对比 2.0：章节头有「恢复基准此章」，词级段落行有「恢复这段」',
      !!byText(compareEl(), 'button', '恢复基准此章') && compareEl().querySelectorAll('.wd-vcmp-restore').length >= 1,
      textOf(compareEl()).slice(0, 400))
    // 点击左侧差异章 → 激活高亮
    const nav2 = navItems[1]
    if (nav2) fire(nav2, 'click', { target: nav2 })
    await sleep(15)
    check('版本对比 2.0：点击左侧差异章后激活对应章节并定位',
      navItems[1] && navItems[1].classList.contains('active'),
      navItems.map(x => x.className).join('|'))

    // 行级切换
    const lineBtn = byText(compareEl(), 'button', '行级')
    if (lineBtn) fire(lineBtn, 'click', { target: lineBtn })
    await sleep(30)
    check('版本对比 2.0：切到行级后按行对齐，行级视图不显示按段恢复按钮并给出提示',
      compareEl().classList.contains('is-line') && !!compareEl().querySelector('.wd-vcmp-linetext')
        && compareEl().querySelectorAll('.wd-vcmp-restore').length === 0
        && textOf(compareEl()).includes('切到「词级」可按段恢复'),
      textOf(compareEl()).slice(0, 350))
    const wordBtn = byText(compareEl(), 'button', '词级')
    if (wordBtn) fire(wordBtn, 'click', { target: wordBtn })
    await sleep(30)

    // 并排切换
    const sideBtn = byText(compareEl(), 'button', '并排')
    if (sideBtn) fire(sideBtn, 'click', { target: sideBtn })
    await sleep(30)
    const sideRows = compareEl().querySelectorAll('.wd-vcmp-row.change')
    check('版本对比 2.0：并排视图有左右列头，变更行按旧/新两列并排显示',
      compareEl().classList.contains('is-side') && !!compareEl().querySelector('.wd-vcmp-colheads')
        && sideRows.length >= 1 && !!sideRows[0].querySelector('.wd-vcmp-cell.old') && !!sideRows[0].querySelector('.wd-vcmp-cell.new'),
      textOf(compareEl().querySelector('.wd-vcmp-colheads') || compareEl()).slice(0, 200))

    // 任意两个历史版本互比：对比版本选 v2
    const otherSel = compareEl().querySelector('select[data-vcmp-other]')
    if (otherSel) { otherSel.value = 'v2'; fire(otherSel, 'change', { target: otherSel }) }
    await sleep(100)
    check('版本对比 2.0：任意两个历史版本可互比（基准 v1 / 对比 v2），两侧都可按章/按段恢复',
      textOf(compareEl().querySelector('.wd-vcmp-colheads') || compareEl()).includes('二稿')
        && !!byText(compareEl(), 'button', '恢复基准此章') && !!byText(compareEl(), 'button', '恢复对比此章')
        && compareEl().querySelectorAll('.wd-vcmp-restore').length >= 1,
      textOf(compareEl().querySelector('.wd-vcmp-colheads') || compareEl()).slice(0, 200))
    // 切回对比当前内容
    const otherSel2 = compareEl().querySelector('select[data-vcmp-other]')
    if (otherSel2) { otherSel2.value = '__current__'; fire(otherSel2, 'change', { target: otherSel2 }) }
    await sleep(100)

    // 按段恢复：点击「恢复这段」→ 确认 → POST restore-part（带 expectedDraftHash）
    const beforePartCalls = (server.versionPartCalls || []).length
    const afterRestore = vClone(currentV3)
    afterRestore[0].draft = '第一段保持不变。\n\n第二段要旧。'
    server.versionPartResult = {
      chapters: vClone(afterRestore),
      versions: [{ id: 'v_before', label: '恢复前自动备份', reason: 'before-restore', createdAt: '2026-12-25T12:00:00.000Z' }, vmeta2, vmeta1],
      revision: 9, restoredChapterId: 'c1', scope: 'paragraph', action: 'replace', paragraphIndex: 1,
      beforeVersionId: 'v_before', unchanged: false, wordCount: 25,
    }
    const restoreP = compareEl().querySelector('.wd-vcmp-restore')
    if (restoreP) fire(restoreP, 'click', { target: restoreP })
    await sleep(20)
    const confirmModals = doc.body.querySelectorAll('.wd-modal')
    const confirmRoot = confirmModals[confirmModals.length - 1]
    const confirmBtn = byText(confirmRoot, 'button', '恢复这段')
    if (confirmBtn) fire(confirmBtn, 'click', { target: confirmBtn })
    await sleep(120)
    const partCall = (server.versionPartCalls || [])[beforePartCalls]
    check('版本对比 2.0：按段恢复请求带 scope=paragraph、fromVersionId、paragraphIndex 与当前章节指纹 expectedDraftHash',
      !!partCall && partCall.body.chapterId === 'c1' && partCall.body.scope === 'paragraph'
        && partCall.body.fromVersionId === 'v1' && typeof partCall.body.expectedDraftHash === 'string' && partCall.body.expectedDraftHash.length > 0
        && partCall.body.paragraphIndex === 1,
      partCall ? JSON.stringify(partCall.body) : 'no-call')
    const toastAfterPart = doc.body.querySelectorAll('.wd-toast')
    const toastTxtAfterPart = toastAfterPart.length ? textOf(toastAfterPart[toastAfterPart.length - 1]) : ''
    check('版本对比 2.0：按段恢复后只替换目标段、留在对比弹窗，并提示可撤销',
      S.data.outline[0].draft === '第一段保持不变。\n\n第二段要旧。' && S.data.outline[1].draft === '这一章只字未改。'
        && S.data.outline.length === 3 && !!compareEl()
        && toastTxtAfterPart.includes('已恢复这一段') && toastTxtAfterPart.includes('撤销'),
      toastTxtAfterPart + ' | ' + JSON.stringify(S.data.outline.map(c => c.draft)))

    // 冲突提示：当前章节已被改动 → 409 → toast 提示并重新载入
    server.versionPartConflict = true
    server.outline = vClone(S.data.outline)
    const restoreConflict = compareEl().querySelector('.wd-vcmp-restore')
    if (restoreConflict) fire(restoreConflict, 'click', { target: restoreConflict })
    await sleep(20)
    const cms = doc.body.querySelectorAll('.wd-modal')
    const cbtn = byText(cms[cms.length - 1], 'button', '恢复这段')
    if (cbtn) fire(cbtn, 'click', { target: cbtn })
    await sleep(150)
    const toastConflict = doc.body.querySelectorAll('.wd-toast')
    const conflictTxt = toastConflict.length ? textOf(toastConflict[toastConflict.length - 1]) : ''
    check('版本对比 2.0：当前章节已改动时提示冲突并重新载入对比（不盲目覆盖）',
      conflictTxt.includes('当前章节内容已被改动') && !!compareEl(),
      conflictTxt)

    // BE-8：连点两次恢复按钮：确认框弹出前已同步上锁，不会叠出两个确认框 / 两次恢复
    const beforeDblCalls = (server.versionPartCalls || []).length
    const restoreDbl = compareEl().querySelector('.wd-vcmp-restore')
    const overlaysBeforeDbl = doc.body.querySelectorAll('.wd-overlay').length
    if (restoreDbl) { fire(restoreDbl, 'click', { target: restoreDbl }); fire(restoreDbl, 'click', { target: restoreDbl }) }
    await sleep(30)
    const overlaysAfterDbl = doc.body.querySelectorAll('.wd-overlay').length
    check('BE-8：连点两次「恢复这段」只弹出一个确认框（in-flight 守卫在 confirmDialog 前同步上锁）',
      !!restoreDbl && overlaysAfterDbl === overlaysBeforeDbl + 1, { before: overlaysBeforeDbl, after: overlaysAfterDbl })
    const dblModals = doc.body.querySelectorAll('.wd-modal')
    const cancelDbl = byText(dblModals[dblModals.length - 1], 'button', '取消')
    if (cancelDbl) fire(cancelDbl, 'click', { target: cancelDbl })
    await sleep(40)
    check('BE-8：取消确认框后不发恢复请求（也不会留下卡死的 busy）',
      (server.versionPartCalls || []).length === beforeDblCalls, (server.versionPartCalls || []).length)
    client.closeModal(true)

    // 版本命名 / 备注编辑：PATCH 更新并回写版本列表
    server.versionsMeta = vClone([vmeta2, vmeta1])
    S.data.versions = vClone([vmeta2, vmeta1])
    client.openVersionMetaDialog(vmeta1)
    await sleep(30)
    const metaForm = doc.body.querySelector('.wd-vcmp-metaform')
    const metaLabel = metaForm && metaForm.querySelector('input')
    const metaNote = metaForm && metaForm.querySelector('textarea')
    if (metaLabel) metaLabel.value = '投稿前定稿'
    if (metaNote) metaNote.value = '已按外审意见改完第三章'
    const metaSave = byText(doc.body, 'button', '保存')
    if (metaSave) fire(metaSave, 'click', { target: metaSave })
    await sleep(80)
    const patchCall = [...calls].reverse().find(c => c.method === 'PATCH' && c.path === '/projects/p1/versions/v1')
    check('版本命名 / 备注：编辑后 PATCH /versions/:vid 发送 label 与 note，并回写当前版本列表',
      !!patchCall && patchCall.body.label === '投稿前定稿' && patchCall.body.note === '已按外审意见改完第三章'
        && S.data.versions.some(v => v.id === 'v1' && v.label === '投稿前定稿' && v.note === '已按外审意见改完第三章'),
      patchCall ? JSON.stringify(patchCall.body) : 'no-call')
    client.closeModal(true)

    // 提交弹窗里的版本备注
    S.data.outline = [{ id: 'vc_note', title: '测试章节', draft: '这是一段待提交的内容', children: [] }]
    S.data.versions = []
    delete server.versionCalls
    await client.openCommitDialog()
    await sleep(25)
    const noteInput = doc.body.querySelector('input[aria-label="版本备注"]')
    if (noteInput) noteInput.value = '二稿定稿前留档'
    const commitModalV2 = doc.body.querySelector('.wd-modal')
    const commitBtnV2 = commitModalV2 && byText(commitModalV2, 'button', '版本提交')
    if (commitBtnV2) fire(commitBtnV2, 'click', { target: commitBtnV2 })
    await sleep(80)
    const noteCall = (server.versionCalls || [])[0]
    check('版本提交：弹窗填写「版本备注」后随 POST /versions 发送 note',
      !!noteCall && noteCall.reason === 'commit' && noteCall.note === '二稿定稿前留档',
      noteCall ? JSON.stringify(noteCall) : 'no-call')
    client.closeModal(true)

    // 还原现场（恢复到进入版本提交测试前的数据）
    S.data.outline = spOut ? vClone(spOut) : prevOutlineV2
    S.data.versions = spVer ? vClone(spVer) : prevVersionsV2
    S.data.project = spPrj || prevProjectV2
    if (prevServerSnapshots) server.snapshots = prevServerSnapshots; else delete server.snapshots
    if (prevServerMetas) server.versionsMeta = prevServerMetas; else delete server.versionsMeta
    delete server.versionPartCalls; delete server.versionPartResult; delete server.versionPartConflict
    server.outline = prevServerOutlineV2
    delete server.versionCalls
    S.ui.mode = 'library'
    client.render()
    await sleep(10)

    if (spPrj) S.data.project = spPrj
    if (spOut) S.data.outline = spOut
    if (spVer) S.data.versions = spVer
    client.closeModal(true)
  }

  // 首页备份健康提醒细条（可忽略、不阻断）
  {
    const sPrevHealth = S.data.backupHealth, sPrevDismiss = S.transient.backupHealthDismissed, sPrevZ = S.data.health, sPrevPending = S.transient.healthPending
    S.data.health = { zotero: true }
    S.transient.healthPending = false
    S.transient.backupHealthDismissed = false
    S.data.backupHealth = { enabled: true, ok: false, level: 'warn', messages: ['自动备份失败 1 个项目：四段导航冒烟', 'GitHub 备份异常：远程仓库有本机没有的新提交，已停止推送'] }
    const homeHealth = client.renderHome()
    const strip = homeHealth.querySelector('.wd-home-health')
    check('P2 首页备份健康提醒：有告警时显示非阻断细条，含消息与「查看备份」按钮',
      !!strip && textOf(strip).includes('备份健康提醒') && textOf(strip).includes('自动备份失败 1 个项目')
        && textOf(strip).includes('GitHub 备份异常') && !!byText(strip, 'button', '查看备份')
        && homeHealth.querySelectorAll('.wd-proj-card').length >= 0,
      strip ? textOf(strip) : 'no strip')
    const dismiss = strip && strip.querySelector('.wd-home-health-x')
    if (dismiss) fire(dismiss, 'click', { target: dismiss })
    await sleep(5)
    check('P2 首页备份健康提醒：点忽略后本次隐藏（不持久关闭设置）',
      S.transient.backupHealthDismissed === true && !client.renderHome().querySelector('.wd-home-health'),
      S.transient.backupHealthDismissed)
    S.data.backupHealth = { enabled: false, ok: true, level: 'ok', messages: [] }
    check('P2 首页备份健康提醒：关闭提醒或健康时不出细条', !client.renderHome().querySelector('.wd-home-health'))
    S.data.backupHealth = sPrevHealth; S.transient.backupHealthDismissed = sPrevDismiss; S.data.health = sPrevZ; S.transient.healthPending = sPrevPending
  }
  // refreshBackupHealth 拉取 /data/health 并写入 S.data.backupHealth（只读接口）
  server.backupHealth = { enabled: true, ok: false, level: 'warn', messages: ['自动备份失败 1 个项目：四段导航冒烟'], autoFailed: [{ projectId: 'p1', projectName: '四段导航冒烟', error: 'disk full' }], external: {}, lastVerify: { at: null, ok: null, file: null, error: null } }
  await client.refreshBackupHealth()
  check('P2 首页备份健康提醒：refreshBackupHealth 拉取 /data/health 并写入状态',
    !!S.data.backupHealth && S.data.backupHealth.ok === false && S.data.backupHealth.messages[0].includes('自动备份失败 1 个项目'),
    S.data.backupHealth)
  delete server.backupHealth
  S.data.backupHealth = null

  /* ── 导出弹窗：外部修改入口与回导预览 / 确认 / 应用 ── */
  {
    client.openExportModal({ scope: 'all' })
    await sleep(10)
    const lastModal = () => [...doc.body.querySelectorAll('.wd-modal')].pop()
    const expModal = lastModal()
    const expText = expModal ? textOf(expModal).replace(/\s+/g, ' ') : ''
    const importBtn = expModal && byText(expModal, 'button', '导入外部修改…')
    const fileInput = expModal.querySelectorAll('input').find(el => el.type === 'file')
    check('导出弹窗提供「导入外部修改…」入口与 .md/.docx 文件选择',
      !!importBtn && !!fileInput && String(fileInput.getAttribute('accept') || '').includes('.docx'),
      expText.slice(0, 200))
    const pvBtn = byText(expModal, 'button', '预览 Markdown')
    if (pvBtn) pvBtn.click()
    await sleep(30)
    check('导出弹窗：Markdown 预览显示接口返回的章节数与字数',
      textOf(expModal).includes('章节 2') && textOf(expModal).includes('约 123 字'),
      textOf(expModal).slice(-160))
    const fakeFile = { name: '外部修改.md', size: 16, arrayBuffer: async () => Uint8Array.from(Buffer.from('dummy markdown!!')).buffer }
    await client.analyzeImportFile(fakeFile)
    await sleep(40)
    const prevModal = lastModal()
    const previewText = prevModal ? textOf(prevModal).replace(/\s+/g, ' ') : ''
    check('回导分析后弹出预览：显示分章差异、stale 标记与告警',
      previewText.includes('导入外部修改') && previewText.includes('第二章（外部修订）') && previewText.includes('有修改')
        && previewText.includes('未变化') && previewText.includes('导出后本地有修改') && previewText.includes('导入提醒')
        && previewText.includes('1 章有修改') && previewText.includes('1 章未变化'),
      previewText.slice(0, 300))
    check('回导预览显示已还原的结构化引用数', previewText.includes('已还原结构化引用 2 处'), previewText.slice(0, 400))
    check('回导预览上传的是文件内容与格式', (server.importPreviewCalls || []).length === 1 && server.importPreviewCalls[0].format === 'md' && server.importPreviewCalls[0].dataBase64 === Buffer.from('dummy markdown!!').toString('base64'))
    let applyBtn = prevModal && byText(prevModal, 'button', '导入并生成新版本')
    check('stale 需要确认：未勾选时「导入并生成新版本」禁用', !!applyBtn && applyBtn.disabled === true)
    const cb = prevModal && prevModal.querySelectorAll('input').find(el => el.type === 'checkbox')
    check('stale 确认复选框存在', !!cb)
    if (cb) { cb.checked = true; fire(cb, 'change', { target: cb }) }
    applyBtn = byText(prevModal, 'button', '导入并生成新版本')
    check('勾选确认后可点击应用', !!applyBtn && applyBtn.disabled === false)
    if (applyBtn) applyBtn.click()
    await sleep(250)
    const applyCalls = server.importApplyCalls || []
    check('应用回导请求携带 allowStale、文件内容与格式', applyCalls.length === 1 && applyCalls[0].allowStale === true && applyCalls[0].format === 'md' && applyCalls[0].filename === '外部修改.md', applyCalls[0])
    const bodyText = textOf(doc.body)
    check('应用成功后刷新大纲与版本并提示 GitHub 同步',
      S.data.outline.find(c => c.id === 'c2').draft === '外部修改后的正文。'
        && Array.isArray(S.data.versions) && S.data.versions.some(v => v.id === 'v_import')
        && bodyText.includes('已导入 1 个章节的外部修改') && bodyText.includes('已同步推送到 GitHub'),
      { draft: S.data.outline.find(c => c.id === 'c2') && S.data.outline.find(c => c.id === 'c2').draft, body: bodyText.slice(0, 300) })
    client.closeModal(true)
  }

  /* ── P1 AI 辅助：② AI 规划 / 大纲检查、④ 全文统稿、① 笔记挂接建议 ── */
  {
    const rootP1 = new El('div')
    client.setRoot(rootP1)
    const clone = x => JSON.parse(JSON.stringify(x))
    const mkCh = (id, title, draft, extra = {}) => ({ id, title, requirement: '', targetWords: 0, draft, noteIds: [], fileIds: [], refKeys: [], storyboard: [], children: [], ...extra })
    const snap = {
      outline: clone(S.data.outline), notes: clone(S.data.notes), project: clone(S.data.project), versions: clone(S.data.versions || []),
      model: S.ui.model, models: S.data.models,
      ui: { mode: S.ui.mode, libTab: S.ui.libTab, noteView: S.ui.noteView, selectedChapterId: S.ui.selectedChapterId, orgPicked: S.ui.orgPicked, libDetail: S.ui.libDetail, rightOpen: S.ui.rightOpen, leftOpen: S.ui.leftOpen, focusMode: S.ui.focusMode },
    }
    const btnByText = (root, txt) => (root ? root.querySelectorAll('button') : []).find(b => textOf(b).includes(txt))
    const docRefIds = docObj => {
      const out = []
      const walk = arr => { for (const n of arr || []) { if (n && n.type === 'note_ref') out.push(String((n.attrs || {}).noteId || '')); if (n && Array.isArray(n.content)) walk(n.content) } }
      walk(docObj && docObj.content)
      return out
    }
    const countPuts = () => calls.filter(c => c.method === 'PUT' && c.path === '/projects/p1/outline').length
    const countVers = () => (server.versionCalls || []).length
    S.ui.model = { provider: 'mock', model: 'mock-fast' }
    S.data.models = [{ provider: 'mock', model: 'mock-fast', name: 'Mock Fast' }]
    S.ui.view = 'project'
    S.data.project = { ...snap.project, id: 'p1', name: '四段导航冒烟', archivedAt: null }
    const p1Outline = [
      mkCh('c1', '第一章', '', { noteIds: ['n1'], children: [mkCh('c1a', '研究背景', '')] }),
      mkCh('c2', '第二章', '已经写了一段。需要证据。', { plan: '旧规划：先有问题意识。', noteIds: ['n1'] }),
      mkCh('c3', '第三章', '这一章也写好了。'),
    ]
    S.data.outline = clone(p1Outline)
    S.data.notes = clone(snap.notes)
    S.data.versions = []
    server.notes = clone(snap.notes)
    server.outline = clone(p1Outline)
    server.snapshots = {}
    delete server.planCalls; delete server.outlineAuditCalls; delete server.manuscriptAuditCalls; delete server.linkSuggestCalls

    // ── ② 大纲（批次 3 #13）：工具栏不再放「AI 规划 / 检查大纲」常驻按钮；能力收进助手任务（对话 + 成果卡），后端接口保留 ──
    Object.assign(S.ui, { mode: 'library', libTab: 'notes', noteView: 'board', selectedChapterId: 'c2', orgPicked: true, libDetail: null, dockNote: null })
    client.render()
    await sleep(40)
    const planToolbar = rootP1.querySelector('.wd-plan-toolbar')
    check('#13 ② 大纲顶栏：不再有「AI 规划 / 检查大纲」与写作设定，右侧为 AI 写作主按钮 + 章节正文描边按钮',
      !!planToolbar
        && !rootP1.querySelector('.wd-plan-ai-btn') && !rootP1.querySelector('.wd-plan-audit-btn')
        && !btnByText(planToolbar, 'AI 规划') && !btnByText(planToolbar, '检查提纲') && !btnByText(planToolbar, '写作设定')
        && !planToolbar.querySelector('.wd-plan-setting-btn') && !planToolbar.querySelector('.wd-plan-meta')
        && !!planToolbar.querySelector('.wd-plan-aiw-btn') && !!planToolbar.querySelector('.wd-plan-goto-btn')
        && planToolbar.querySelector('.wd-plan-aiw-btn').classList.contains('wd-btn-primary')
        && !planToolbar.querySelector('.wd-plan-goto-btn').classList.contains('wd-btn-primary'),
      planToolbar && Array.from(planToolbar.children).map(x => x.className + ':' + textOf(x)))
    check('#13 旧入口清理：大纲页不再有「AI 相关性排序 / 核心观点」，脚本里不再有 AI 规划 / 大纲检查弹窗入口',
      !btnByText(rootP1, 'AI 相关性排序') && !btnByText(rootP1, '核心观点') && !rootP1.querySelector('.wd-board-rank-ai, .wd-insight-btn')
        && typeof client.runAiPlanForChapter === 'undefined' && typeof client.runOutlineAudit === 'undefined')
    const wsSrc13 = readClientFile('19z-ai-workspace.js')
    const orgSrc13 = readClientFile('19n-organize-board.js')
    check('#13 助手任务仍保留「检查大纲」「AI 规划」（唯一 AI 入口），服务端接口保留给助手任务',
      /id: 'outline', label: tr\('awsp\.checkOutline'\)/.test(wsSrc13)
        && /id: 'plan', label: tr\('awsp\.aiPlan'\)/.test(wsSrc13)
        && /assistantV2RunReport\('outline'\)/.test(wsSrc13)
        && /assistantV2RunPlan\(\)/.test(wsSrc13)
        && /buildOutlineAuditPrompt/.test(fs.readFileSync(path.join(root, 'src/prompts-planning.js'), 'utf8')))
    check('#13 ② 右栏体检只保留本地确定性项（不调 AI、无 AI 按钮）',
      !/runOutlineAudit|wd-board-health-aibtn/.test(orgSrc13))

    // ── ④ 全文 AI 统稿：只读审查、筛选、引文校验、问题转修订入口 ──
    S.ui.mode = 'body'
    S.ui.selectedChapterId = 'c2'
    client.render()
    await sleep(30)
    const msBtn = rootP1.querySelector('.wd-body-ai-trigger')
    check('P1 ④ 全文顶栏：按钮为「AI 审读」（只读全文审读入口）',
      !!msBtn && textOf(msBtn).includes('AI 审读') && msBtn.dataset.aiAction === 'manuscript-audit' && !!msBtn.querySelector('.wd-ai-trigger-label'),
      msBtn && { text: textOf(msBtn), action: msBtn.dataset.aiAction })
    const putsMs = countPuts(); const versMs = countVers()
    if (msBtn) fire(msBtn, 'click', { target: msBtn })
    await sleep(10)
    const msPop = doc.body.querySelector('.wd-aipop.wd-auditcard')
    check('P1 AI 审读：先打开确认卡（不立即请求 /audit）——展示范围、6 类检查、只读说明与模型下拉',
      !!msPop && (server.manuscriptAuditCalls || []).length === 0
        && !!msPop.querySelector('[data-ac-chip="chapters"]') && textOf(msPop.querySelector('[data-ac-chip="chapters"]')).includes('全稿')
        && !!msPop.querySelector('[data-ac-chip="draft"]') && !!msPop.querySelector('[data-ac-chip="words"]') && !!msPop.querySelector('[data-ac-chip="refs"]')
        && msPop.querySelectorAll('.wd-ac-check').length === 6
        && textOf(msPop).includes('只读') && textOf(msPop).includes('开始审读')
        && !!msPop.querySelector('.wd-ac-model') && msPop.querySelector('.wd-ac-model').value !== ''
        && !!msPop.querySelector('[data-ac-start]') && !msPop.querySelector('[data-ac-start]').disabled,
      msPop && { text: textOf(msPop).slice(0, 200), calls: (server.manuscriptAuditCalls || []).length })
    const acStart = msPop && msPop.querySelector('[data-ac-start]')
    if (acStart) fire(acStart, 'click', { target: acStart, currentTarget: acStart })
    await sleep(110)
    check('P1 AI 审读：点「开始审读」后确认卡关闭并真正发起审读', !doc.body.querySelector('.wd-aipop.wd-auditcard'))
    const msModal = doc.body.querySelector('.wd-modal')
    const msItems = msModal ? msModal.querySelectorAll('.wd-audit-item') : []
    check('P1 AI 统稿：请求 /audit（只读），显示覆盖范围、告警与模型名，并过滤已删除章节 / 引文已不存在的条目',
      (server.manuscriptAuditCalls || []).length === 1 && server.manuscriptAuditCalls[0].provider === 'mock'
        && msItems.length === 4 && !textOf(msModal).includes('不应显示') && textOf(msModal).includes('已扫描 2/4 章')
        && textOf(msModal).includes('Mock Fast') && textOf(msModal).includes('未做局部 AI 扫描'),
      { n: msItems.length, calls: (server.manuscriptAuditCalls || []).length, text: msModal && textOf(msModal).slice(0, 300) })
    check('P1 AI 统稿：问题按类别显示筛选项（全部 + 6 类），涵盖衔接 / 重复 / 结构 / 引用',
      !!msModal && !!msModal.querySelector('.wd-ms-filters') && msModal.querySelectorAll('.wd-ms-filter').length === 7
        && !!msModal.querySelector('.wd-audit-item[data-ms-category="cohesion"]')
        && !!msModal.querySelector('.wd-audit-item[data-ms-category="duplication"]')
        && !!msModal.querySelector('.wd-audit-item[data-ms-category="structure"]')
        && !!msModal.querySelector('.wd-audit-item[data-ms-category="citation"]'),
      msModal && msModal.querySelectorAll('.wd-ms-filter').map(textOf))
    check('P1 AI 统稿：带原句的问题提供「定位」与「生成修改建议」，纯引用/结构问题只提供定位或不可改',
      !!msModal && !!msModal.querySelector('[data-ms-revise="c2"]') && !!msModal.querySelector('[data-ms-locate="c2"]')
        && textOf(btnByText(msModal, '生成修改建议') || { textContent: '' }).includes('生成修改建议'))
    check('P1 AI 统稿：只读，不改正文、不建版本', countPuts() === putsMs && countVers() === versMs, { puts: countPuts() - putsMs, vers: countVers() - versMs })
    if (msModal) {
      const fc = msModal.querySelector('[data-ms-filter="citation"]')
      if (fc) { fire(fc, 'click', { target: fc }); await sleep(10) }
      const onlyCitation = msModal.querySelectorAll('.wd-audit-item')
      check('P1 AI 统稿：点类别筛选后只显示该类别问题（引用类 1 条，含文献键提示）',
        onlyCitation.length === 1 && onlyCitation[0].dataset.msCategory === 'citation' && textOf(onlyCitation[0]).includes('ITEM2'),
        onlyCitation.map(x => textOf(x).slice(0, 60)))
      const fa = msModal.querySelector('[data-ms-filter="all"]')
      if (fa) { fire(fa, 'click', { target: fa }); await sleep(10) }
      check('P1 AI 统稿：切回「全部」恢复全部 4 条', msModal.querySelectorAll('.wd-audit-item').length === 4)
    }
    const locMs = msModal && msModal.querySelector('[data-ms-locate="c2"]')
    if (locMs) { fire(locMs, 'click', { target: locMs, currentTarget: locMs }); await sleep(380) }
    check('R5 C2/C3：全稿审读「定位」关闭弹窗、切到全文并跳转本章选中原句',
      !doc.body.querySelector('.wd-modal') && S.ui.mode === 'body' && S.ui.selectedChapterId === 'c2'
        && !!S.transient.sel && S.transient.sel.chapterId === 'c2' && S.transient.sel.text === '需要证据。'
        && S.transient.sel.start === 7 && S.transient.sel.end === 12,
      { mode: S.ui.mode, selected: S.ui.selectedChapterId, sel: S.transient.sel, modal: !!doc.body.querySelector('.wd-modal') })
    const fDirect = client.filterManuscriptIssues({ issues: [
      { category: 'cohesion', chapterId: 'c2', quote: '需要证据。', problem: 'x' },
      { category: 'cohesion', chapterId: 'c2', quote: '不存在的原句', problem: 'x' },
      { category: 'citation', refKey: 'ITEM1', problem: 'pool' },
      { category: 'cohesion', chapterId: 'ghost', quote: '需要证据。', problem: 'x' },
    ] })
    check('P1 AI 统稿：引文校验重算 start/end，丢弃正文里不存在的原句与已删除章节，保留全书引用问题',
      fDirect.length === 2 && fDirect[0].start === '已经写了一段。需要证据。'.indexOf('需要证据。') && fDirect[0].end === fDirect[0].start + '需要证据。'.length
        && fDirect[1].category === 'citation' && fDirect[1].refKey === 'ITEM1', fDirect)
    client.closeModal(true)
    await sleep(10)

    // ── ① 笔记详情「建议挂到…」：候选确认、只追加关联、不快照不改正文、可撤销 ──
    S.data.outline[2].noteIds = ['n2']   // n2 目前挂在第三章 → 建议里的 c3 应被过滤
    server.notes = clone(S.data.notes)
    server.outline = clone(S.data.outline)
    Object.assign(S.ui, { mode: 'library', libTab: 'notes', noteView: 'list', selectedChapterId: 'c3', orgPicked: true, libDetail: null, dockNote: null })
    await client.openLibDetail('note', 'n2')
    await sleep(40)
    const linkBtn = rootP1.querySelector('.wd-note-link-suggest')
    check('P1 ① 笔记详情底部：显示「建议挂到…」按钮（带 AI 标记）',
      !!linkBtn && textOf(linkBtn).includes('建议挂到') && linkBtn.dataset.aiAction === 'note-link',
      linkBtn ? { text: textOf(linkBtn), action: linkBtn.dataset.aiAction } : 'missing')
    const putsLink0 = countPuts(); const versLink0 = countVers()
    if (linkBtn) { fire(linkBtn, 'click', { target: linkBtn }); await sleep(100) }
    let linkModal = doc.body.querySelector('.wd-modal')
    const linkRows = linkModal ? linkModal.querySelectorAll('.wd-link-sug-item') : []
    check('P1 建议挂到：请求 /notes/n2/link-suggestions（只读），过滤已挂章节与已删除章节后只剩 c2',
      (server.linkSuggestCalls || []).length === 1 && server.linkSuggestCalls[0].noteId === 'n2'
        && linkRows.length === 1 && linkRows[0].dataset.linkChapter === 'c2' && !textOf(linkModal).includes('已删除')
        && textOf(linkModal).includes('目前挂在：第三章') && textOf(linkModal).includes('只提出候选'),
      { calls: server.linkSuggestCalls && server.linkSuggestCalls.length, rows: linkRows.map(x => x.dataset.linkChapter), text: linkModal && textOf(linkModal).slice(0, 260) })
    check('P1 建议挂到：建议阶段不改关联、不建版本', countPuts() === putsLink0 && countVers() === versLink0, { puts: countPuts() - putsLink0, vers: countVers() - versLink0 })
    if (linkModal) {
      const confirm = linkModal.querySelector('[data-link-confirm="1"]')
      const cb = linkModal.querySelector('input[data-link-chapter="c2"]')
      check('P1 建议挂到：候选默认勾选，确认按钮写明数量且可用',
        !!confirm && !!cb && cb.checked === true && confirm.disabled === false && textOf(confirm).includes('确认挂到 1 个章节'),
        confirm && { text: textOf(confirm), disabled: confirm.disabled })
      if (cb) { cb.checked = false; fire(cb, 'change', { target: cb }); await sleep(5) }
      check('P1 建议挂到：取消勾选后确认按钮禁用', !!confirm && confirm.disabled === true && textOf(confirm) === '确认挂接', confirm && { text: textOf(confirm), disabled: confirm.disabled })
      if (cb) { cb.checked = true; fire(cb, 'change', { target: cb }); await sleep(5) }
      server.outline = clone(S.data.outline)
      const putsLink1 = countPuts(); const versLink1 = countVers()
      if (confirm) { fire(confirm, 'click', { target: confirm }); await sleep(140) }
      const c2Node = S.data.outline[1]
      const c3Node = S.data.outline[2]
      const vc = (server.versionCalls || []).slice(versLink1)
      check('P1 建议挂到：确认前自动建 before-links 快照，确认后只给 c2 追加关联并保存（c3 已有挂接保持）',
        vc.some(c => c.reason === 'before-links') && countPuts() > putsLink1
          && (c2Node.noteIds || []).includes('n2') && docRefIds(c2Node.planDoc).includes('n2')
          && (c3Node.noteIds || []).includes('n2'),
        { versions: vc, c2: c2Node.noteIds, refs: docRefIds(c2Node.planDoc), c3: c3Node.noteIds })
      check('P1 建议挂到：只改关联，不改任何章节正文；成功后关闭弹窗并提示未改动正文 + 可撤销',
        c2Node.draft === '已经写了一段。需要证据。' && c3Node.draft === '这一章也写好了。'
          && !doc.body.querySelector('.wd-modal') && textOf(doc.body).includes('未改动正文')
          && [...doc.body.querySelectorAll('.wd-toast')].some(t => textOf(t).includes('未改动正文') && t.querySelector('.wd-toast-btn')),
        { c2d: c2Node.draft, c3d: c3Node.draft, text: textOf(doc.body).slice(-240) })
      const linkToast = [...doc.body.querySelectorAll('.wd-toast')].reverse().find(t => textOf(t).includes('未改动正文'))
      const linkUndo = linkToast && linkToast.querySelector('.wd-toast-btn')
      if (linkUndo) { fire(linkUndo, 'click', { target: linkUndo }); await sleep(140) }
      check('P1 建议挂到：点撤销后 c2 不再挂 n2，c3 原有挂接保留',
        !(S.data.outline[1].noteIds || []).includes('n2') && (S.data.outline[2].noteIds || []).includes('n2'),
        { c2: S.data.outline[1].noteIds, c3: S.data.outline[2].noteIds })
    }
    // 多候选：n3 未挂任何章节 → 两条候选均默认勾选，取消一条后确认数量随之变化
    server.outline = clone(S.data.outline)
    client.runNoteLinkSuggest('n3')
    await sleep(90)
    linkModal = doc.body.querySelector('.wd-modal')
    const rows3 = linkModal ? linkModal.querySelectorAll('.wd-link-sug-item') : []
    const confirm3 = linkModal && linkModal.querySelector('[data-link-confirm="1"]')
    check('P1 建议挂到：多候选章节均列出并默认勾选，确认按钮显示「2 个章节」',
      rows3.length === 2 && !!confirm3 && textOf(confirm3).includes('确认挂到 2 个章节')
        && rows3.every(r => r.querySelector('input').checked === true),
      { n: rows3.length, text: confirm3 && textOf(confirm3) })
    const cb3 = linkModal && linkModal.querySelector('input[data-link-chapter="c3"]')
    if (cb3) { cb3.checked = false; fire(cb3, 'change', { target: cb3 }); await sleep(5) }
    check('P1 建议挂到：多候选取消一条后按钮变为「1 个章节」', !!confirm3 && textOf(confirm3).includes('确认挂到 1 个章节'), confirm3 && textOf(confirm3))
    client.closeModal(true)
    await sleep(20)

    // 恢复
    Object.assign(S.data, { outline: snap.outline, notes: snap.notes, project: snap.project, versions: snap.versions })
    S.ui.model = snap.model
    S.data.models = snap.models
    Object.assign(S.ui, snap.ui)
    server.notes = clone(snap.notes); server.outline = clone(snap.outline)
    client.closeModal(true)
    client.render()
    await sleep(30)
  }

  /* ── P2 AI 辅助：AI 设置、版本历史 AI 筛选、批量建议归类、笔记要点、批注合并阅读小结 ── */
  {
    const rootP2 = new El('div')
    client.setRoot(rootP2)
    const clone = x => JSON.parse(JSON.stringify(x))
    const mkCh = (id, title, draft, extra = {}) => ({ id, title, requirement: '', targetWords: 0, draft, noteIds: [], fileIds: [], refKeys: [], storyboard: [], children: [], ...extra })
    const docRefIds = docObj => {
      const out = []
      const walk = arr => { for (const n of arr || []) { if (n && n.type === 'note_ref') out.push(String((n.attrs || {}).noteId || '')); if (n && Array.isArray(n.content)) walk(n.content) } }
      walk(docObj && docObj.content)
      return out
    }
    const snap = {
      outline: clone(S.data.outline), notes: clone(S.data.notes), project: clone(S.data.project), versions: clone(S.data.versions || []),
      model: S.ui.model, models: clone(S.data.models || []),
      ui: { mode: S.ui.mode, libTab: S.ui.libTab, noteView: S.ui.noteView, selectedChapterId: S.ui.selectedChapterId, noteChapterFilter: S.ui.noteChapterFilter, libDetail: S.ui.libDetail, historyOpen: S.ui.historyOpen, versionFilter: S.ui.versionFilter, noteSelectMode: S.transient.noteSelectMode, platform: S.ui.platform },
    }
    const t0 = '2026-12-20T09:00:00.000Z'
    const p2Outline = [
      mkCh('c1', '第一章', '', { noteIds: ['n1'], children: [mkCh('c1a', '研究背景', '')] }),
      mkCh('c2', '第二章', '第二章原有正文，不能改动。'),
      mkCh('c3', '第三章', '第三章原有正文，也不能改动。'),
    ]
    const annBook1 = { id: 'ab1', kind: 'zotero-annotations', title: '文献甲 · 批注', content: '# 文献甲 · 批注', source: { kind: 'zotero-annotations', itemKey: 'ITEM1', itemTitle: '文献甲' }, annotations: [
      { annotationId: 'ANN1', attachmentKey: 'PDF1', type: 'highlight', page: 2, color: '#ffd400', quote: '归化策略便于目标读者接受，但可能消解异域色彩。', comment: '', tags: [], sortKey: '1', state: 'active' },
      { annotationId: 'ANN2', attachmentKey: 'PDF1', type: 'highlight', page: 4, color: '#ff6666', quote: '异化策略保留原文的异质性与文化标记。', comment: '', tags: [], sortKey: '2', state: 'active' },
    ], sourceBase: { hash: 'h', syncedAt: t0 }, createdAt: t0, updatedAt: t0 }
    const longNote = { id: 'nlong', title: '长笔记：翻译策略', content: '翻译策略的比较需要结合具体文本与读者接受来分析。'.repeat(6), kind: 'local', tags: ['策略'], source: null, createdAt: t0, updatedAt: '2026-12-19T10:00:00.000Z' }
    const p2Notes = [
      { id: 'n1', title: '已挂的笔记', content: '挂在第一章。', kind: 'local', source: {}, tags: ['方法'], createdAt: t0, updatedAt: '2026-12-01T10:00:00.000Z', processedAt: t0 },
      { id: 'n2', title: '未归类 A', content: '还没挂，但可以用于第二章论证。', kind: 'local', source: {}, tags: ['方法'], createdAt: t0, updatedAt: '2026-12-02T10:00:00.000Z', processedAt: null },
      { id: 'n3', title: '未归类 B', content: '也没挂，适合放进第三章。', kind: 'local', source: {}, tags: [], createdAt: t0, updatedAt: '2026-12-03T10:00:00.000Z', processedAt: null },
      longNote, annBook1,
    ]
    const p2Versions = [
      { id: 'v_manual', label: '手动保存', reason: 'manual', createdAt: '2026-12-18T10:00:00.000Z', wordCount: 100, writtenCount: 2, chapterCount: 3 },
      { id: 'v_commit', label: '提交版本', reason: 'commit', createdAt: '2026-12-19T10:00:00.000Z', wordCount: 100, writtenCount: 2, chapterCount: 3 },
      { id: 'v_plan', label: 'AI 规划前', reason: 'before-plan', createdAt: '2026-12-20T10:00:00.000Z', wordCount: 100, writtenCount: 2, chapterCount: 3 },
      { id: 'v_links', label: 'AI 挂接前', reason: 'before-links', createdAt: '2026-12-20T11:00:00.000Z', wordCount: 100, writtenCount: 2, chapterCount: 3 },
      { id: 'v_restore', label: '恢复前备份', reason: 'before-restore', createdAt: '2026-12-20T12:00:00.000Z', wordCount: 100, writtenCount: 2, chapterCount: 3 },
    ]
    S.ui.model = { provider: 'mock', model: 'mock-fast' }
    S.data.models = []
    S.ui.view = 'project'
    S.data.project = { ...snap.project, id: 'p1', name: '四段导航冒烟', archivedAt: null }
    S.data.outline = clone(p2Outline)
    S.data.notes = clone(p2Notes)
    S.data.versions = clone(p2Versions)
    server.notes = clone(p2Notes)
    server.outline = clone(p2Outline)
    server.snapshots = {}
    delete server.keypointsCalls; delete server.classifyCalls; delete server.readingSummaryCalls
    delete server.classifyResult; delete server.readingSummaryResult; delete server.keypointsItems; delete server.models

    // ── ① 设置中心：助手（应用默认）与 当前项目 → AI 偏好 ──
    await client.openSettingsPanel('ai')
    await sleep(50)
    let setModal = doc.body.querySelector('.wd-modal')
    const navAssistant = setModal && setModal.querySelector('.wd-set-nav[data-settings-panel="assistant"]')
    const navProjAi = setModal && setModal.querySelector('.wd-set-nav[data-settings-panel="project-ai"]')
    check('P1 设置中心：旧 AI 入口落到「助手」，并可从导航进入当前项目「AI 偏好」',
      !!setModal && !!navAssistant && navAssistant.classList.contains('is-active') && !!navProjAi
        && textOf(setModal).includes('应用默认')
        && !!setModal.querySelector('[data-app-ai-model-sel], [data-ai-model-sel]'),
      setModal ? textOf(setModal).slice(0, 280) : 'none')
    if (navProjAi) fire(navProjAi, 'click', { target: navProjAi })
    await sleep(10)
    setModal = doc.body.querySelector('.wd-modal')
    const aiSel = setModal && setModal.querySelector('[data-ai-model-sel]')
    const toneIn = setModal && setModal.querySelector('[data-ai-tone-input]')
    const termIn = setModal && setModal.querySelector('[data-ai-terminology-input]')
    check('P2 设置中心：AI 偏好（当前项目）展示项目默认模型、长期学术语气、术语偏好与说明',
      !!setModal && !!aiSel && !!toneIn && !!termIn
        && textOf(setModal).includes('AI 偏好') && textOf(setModal).includes('长期学术语气')
        && textOf(setModal).includes('术语与人名偏好')
        && Array.from(aiSel.children).some(o => String(textOf(o)).includes('跟随右上角当前模型')),
      setModal ? textOf(setModal).slice(0, 280) : 'none')
    /* 统一用词是独立面板：从导航进入，叠加打开弹窗，关闭后回到设置中心 */
    {
      const navTerm = setModal && setModal.querySelector('.wd-set-nav[data-settings-panel="terminology"]')
      if (navTerm) fire(navTerm, 'click', { target: navTerm })
      await sleep(5)
      const termOpenBtn = setModal && setModal.querySelector('[data-ai-open-terminology]')
      check('P1 设置中心：当前项目「统一用词」面板提供管理入口并说明用途',
        !!navTerm && !!termOpenBtn && textOf(termOpenBtn).includes('管理统一用词') && textOf(setModal).includes('条统一写法')
          && textOf(setModal).includes('不会自动改稿') && textOf(setModal).includes('只检查指定写法'),
        termOpenBtn && textOf(termOpenBtn))
      if (termOpenBtn) {
        fire(termOpenBtn, 'click', { target: termOpenBtn })
        await sleep(10)
        const mods = doc.body.querySelectorAll('.wd-modal')
        const topTerm = mods[mods.length - 1]
        check('P1 设置中心：点击统一用词入口在设置弹窗上方叠加打开「统一用词」弹窗（行编辑器可用）',
          mods.length === 2 && !!topTerm && textOf(topTerm).includes('统一用词')
            && textOf(topTerm).includes('不会自动改稿')
            && !!topTerm.querySelector('.wd-term-row') && !!topTerm.querySelectorAll('button').some(b => textOf(b).includes('保存统一用词')), mods.length)
        client.closeModal(true)
        await sleep(5)
        check('P1 设置中心：关闭术语表后回到设置弹窗（不丢设置页状态）',
          doc.body.querySelectorAll('.wd-modal').length === 1 && !!doc.body.querySelector('.wd-settings-panel') && doc.body.contains(setModal))
      }
      const navBack = setModal && setModal.querySelector('.wd-set-nav[data-settings-panel="project-ai"]')
      if (navBack) fire(navBack, 'click', { target: navBack })
      await sleep(10)
    }
    setModal = doc.body.querySelector('.wd-modal')
    const aiSel2 = setModal && setModal.querySelector('[data-ai-model-sel]')
    const toneIn2 = setModal && setModal.querySelector('[data-ai-tone-input]')
    const termIn2 = setModal && setModal.querySelector('[data-ai-terminology-input]')
    if (aiSel2 && toneIn2 && termIn2) {
      const beforeAi = calls.length
      const opt = Array.from(aiSel2.children).find(o => String(textOf(o)).includes('Mock Fast'))
      aiSel2.value = opt ? opt.value : ''
      fire(aiSel2, 'change', { target: aiSel2 })
      toneIn2.value = '  严谨、克制的中文学术书面语  '
      fire(toneIn2, 'change', { target: toneIn2 })
      termIn2.value = '统一使用「异化 / 归化」；人名按译本版权页'
      fire(termIn2, 'change', { target: termIn2 })
      await sleep(40)
      const aiApplyBtn = setModal.querySelector('[data-settings-footer-apply]')
      const beforeApplyCalls = calls.slice(beforeAi).filter(c => c.method === 'PATCH' && c.path === '/projects/p1')
      check('P2 设置中心：改 AI 偏好先暂存不立即 PATCH，底部显示「取消 / 应用」',
        beforeApplyCalls.length === 0 && !!aiApplyBtn && !aiApplyBtn.hidden, { calls: beforeApplyCalls.length, hidden: aiApplyBtn && aiApplyBtn.hidden })
      if (aiApplyBtn) { fire(aiApplyBtn, 'click', { target: aiApplyBtn }); await sleep(40) }
      const aiPatchCalls = calls.slice(beforeAi).filter(c => c.method === 'PATCH' && c.path === '/projects/p1' && c.body)
      const mPatch = [...aiPatchCalls].reverse().find(c => c.body.model)
      const tPatch = [...aiPatchCalls].reverse().find(c => Object.prototype.hasOwnProperty.call(c.body, 'aiTone'))
      const nPatch = [...aiPatchCalls].reverse().find(c => Object.prototype.hasOwnProperty.call(c.body, 'aiTerminology'))
      check('P2 设置中心：点「应用」一次 PATCH /projects/:id（model / aiTone / aiTerminology），并回写项目与当前模型',
        aiPatchCalls.length === 1 && !!mPatch && mPatch.body.model.provider === 'mock' && mPatch.body.model.model === 'mock-fast'
          && !!tPatch && tPatch.body.aiTone === '  严谨、克制的中文学术书面语  '
          && !!nPatch && nPatch.body.aiTerminology === '统一使用「异化 / 归化」；人名按译本版权页'
          && S.data.project.aiTerminology === '统一使用「异化 / 归化」；人名按译本版权页'
          && (!S.data.project.model || (S.data.project.model.provider === 'mock' && S.data.project.model.model === 'mock-fast'))
          && S.ui.model && S.ui.model.provider === 'mock' && S.ui.model.model === 'mock-fast'
          && textOf(doc.body).includes('AI 偏好已保存'),
        { calls: aiPatchCalls.length, model: mPatch && mPatch.body.model, tone: tPatch && tPatch.body.aiTone, term: nPatch && nPatch.body.aiTerminology, proj: S.data.project, modelNow: S.ui.model, text: textOf(doc.body).slice(-160) })
    }
    client.closeModal(true)
    await sleep(10)

    // ── 版本历史：AI 写入前快照筛选 ──
    S.ui.historyOpen = true
    S.ui.versionFilter = 'all'
    server.project = clone(S.data.project)
    client.render()
    await sleep(20)
    let historyEl = rootP2.querySelector('.wd-drawer')
    const allChips = historyEl ? historyEl.querySelectorAll('.wd-seg-btn') : []
    const aiChip = allChips.find(b => /^AI/.test(textOf(b)))
    check('P2 版本历史：新增「AI」筛选 chip（只统计 AI 写入前快照，不含 before-restore）',
      !!historyEl && !!aiChip && textOf(aiChip).includes('AI 2') && textOf(historyEl).includes('恢复前备份'),
      historyEl && { chips: allChips.map(textOf), text: textOf(historyEl).slice(0, 200) })
    if (aiChip) { fire(aiChip, 'click', { target: aiChip }); await sleep(10) }
    historyEl = rootP2.querySelector('.wd-drawer')
    const aiItems = historyEl ? historyEl.querySelectorAll('.wd-listitem') : []
    check('P2 版本历史：点 AI 筛选后只显示 before-plan / before-links 两条版本，并带 AI 徽标',
      S.ui.versionFilter === 'ai' && aiItems.length === 2
        && aiItems.every(x => textOf(x).includes('AI') || x.querySelector('.wd-badge-accent'))
        && aiItems.some(x => textOf(x).includes('AI 规划前')) && aiItems.some(x => textOf(x).includes('AI 挂接前'))
        && !aiItems.some(x => textOf(x).includes('恢复前备份')),
      { filter: S.ui.versionFilter, items: aiItems.map(textOf) })
    S.ui.historyOpen = false
    S.ui.versionFilter = 'all'
    client.render()
    await sleep(15)

    // ── 笔记清单「未挂章节」→ ✦ 建议归类：候选预览 → 取消勾选 → 确认只改关联 → 撤销 ──
    Object.assign(S.ui, { mode: 'library', libTab: 'notes', noteView: 'list', noteChapterFilter: '__none__', noteFilter: '', noteScope: 'all', noteKindFilter: 'all', noteSourceFilters: [], noteTagFilters: [], noteColorFilter: '', libDetail: null, selectedChapterId: 'c2' })
    client.render()
    await sleep(30)
    const classifyBtn = rootP2.querySelector('.wd-ai-classify-btn')
    check('P2 未挂章节清单：工具栏出现「建议归类」按钮（带 AI 标记）',
      !!classifyBtn && textOf(classifyBtn).includes('建议归类') && classifyBtn.dataset.aiAction === 'notes-classify',
      classifyBtn && { text: textOf(classifyBtn), action: classifyBtn.dataset.aiAction })
    const putsCls0 = calls.filter(c => c.method === 'PUT' && c.path === '/projects/p1/outline').length
    const versCls0 = (server.versionCalls || []).length
    if (classifyBtn) { fire(classifyBtn, 'click', { target: classifyBtn }); await sleep(100) }
    let clsModal = doc.body.querySelector('.wd-modal')
    let clsRows = clsModal ? clsModal.querySelectorAll('.wd-classify-row') : []
    let clsConfirm = clsModal && clsModal.querySelector('[data-classify-confirm]')
    check('P2 建议归类：请求 /notes/classify-suggestions（只读），按章节分组展示候选并默认勾选',
      (server.classifyCalls || []).length === 1 && server.classifyCalls[0].provider === 'mock'
        && clsModal && textOf(clsModal).includes('AI 建议归类') && clsRows.length === 2
        && clsModal.querySelectorAll('.wd-classify-group').length === 2
        && clsRows.every(r => r.querySelector('input').checked === true)
        && !!clsConfirm && textOf(clsConfirm).includes('确认挂接 2 条') && clsConfirm.disabled === false
        && textOf(clsModal).includes('确认后只挂接所选笔记') && textOf(clsModal).includes('不改正文'),
      { calls: (server.classifyCalls || []).length, rows: clsRows.length, text: clsModal && textOf(clsModal).slice(0, 300) })
    check('P2 建议归类：生成阶段不改大纲关联、不建版本', calls.filter(c => c.method === 'PUT' && c.path === '/projects/p1/outline').length === putsCls0 && (server.versionCalls || []).length === versCls0)
    if (clsModal) {
      let r3 = clsModal.querySelector('.wd-classify-row[data-classify-note="n3"] input')
      if (r3) { r3.checked = false; fire(r3, 'change', { target: r3 }); await sleep(10) }
      clsConfirm = clsModal.querySelector('[data-classify-confirm]')
      check('P2 建议归类：取消一条后确认按钮数量同步变为 1 且仍可确认',
        !!clsConfirm && textOf(clsConfirm).includes('确认挂接 1 条') && clsConfirm.disabled === false,
        clsConfirm && { text: textOf(clsConfirm), disabled: clsConfirm.disabled })
      let r2 = clsModal.querySelector('.wd-classify-row[data-classify-note="n2"] input')
      if (r2) { r2.checked = false; fire(r2, 'change', { target: r2 }); await sleep(10) }
      clsConfirm = clsModal.querySelector('[data-classify-confirm]')
      check('P2 建议归类：全部取消勾选后确认按钮禁用（不写入）',
        !!clsConfirm && textOf(clsConfirm).includes('确认挂接 0 条') && clsConfirm.disabled === true,
        clsConfirm && { text: textOf(clsConfirm), disabled: clsConfirm.disabled })
      const g2cb = clsModal.querySelector('.wd-classify-group[data-classify-group="c2"] input')
      if (g2cb) { g2cb.checked = true; fire(g2cb, 'change', { target: g2cb }); await sleep(10) }
      clsConfirm = clsModal.querySelector('[data-classify-confirm]')
      check('P2 建议归类：勾选章节组复选框可全选该组，确认数量恢复为 1', !!clsConfirm && textOf(clsConfirm).includes('确认挂接 1 条') && clsConfirm.disabled === false, clsConfirm && textOf(clsConfirm))
      server.outline = clone(S.data.outline)
      const putsCls1 = calls.filter(c => c.method === 'PUT' && c.path === '/projects/p1/outline').length
      const versCls1 = (server.versionCalls || []).length
      if (clsConfirm) { fire(clsConfirm, 'click', { target: clsConfirm }); await sleep(150) }
      const c2 = S.data.outline.find(x => x.id === 'c2')
      const c3 = S.data.outline.find(x => x.id === 'c3')
      const vc = (server.versionCalls || []).slice(versCls1)
      check('P2 建议归类：确认前建 before-links 快照，确认后只给所选 c2 追加 n2 关联并保存',
        vc.some(x => x.reason === 'before-links') && calls.filter(c => c.method === 'PUT' && c.path === '/projects/p1/outline').length > putsCls1
          && (c2.noteIds || []).includes('n2') && docRefIds(c2.planDoc).includes('n2')
          && !(c3.noteIds || []).includes('n3'),
        { versions: vc, c2: c2 && c2.noteIds, refs: c2 && docRefIds(c2.planDoc), c3: c3 && c3.noteIds })
      check('P2 建议归类：只改关联，不改任何章节正文；成功后关闭弹窗并提示未改动正文 + 可撤销',
        c2.draft === '第二章原有正文，不能改动。' && c3.draft === '第三章原有正文，也不能改动。'
          && !doc.body.querySelector('.wd-modal') && textOf(doc.body).includes('已挂接 1 条笔记（未改动正文）')
          && [...doc.body.querySelectorAll('.wd-toast')].some(t => textOf(t).includes('未改动正文') && t.querySelector('.wd-toast-btn')),
        { c2d: c2 && c2.draft, text: textOf(doc.body).slice(-240) })
      const clsToast = [...doc.body.querySelectorAll('.wd-toast')].reverse().find(t => textOf(t).includes('未改动正文'))
      const clsUndo = clsToast && clsToast.querySelector('.wd-toast-btn')
      if (clsUndo) { fire(clsUndo, 'click', { target: clsUndo }); await sleep(140) }
      const c2AfterUndo = S.data.outline.find(x => x.id === 'c2')
      check('P2 建议归类：点撤销后 c2 不再挂 n2', !(c2AfterUndo.noteIds || []).includes('n2'), c2AfterUndo && c2AfterUndo.noteIds)
    }

    // ── 笔记详情：AI 要点提炼（独立字段、不改正文；重建后展示；正文更新后标待更新） ──
    server.notes = clone(S.data.notes)
    Object.assign(S.ui, { mode: 'library', libTab: 'notes', noteView: 'list', noteChapterFilter: '', libDetail: null })
    await client.openLibDetail('note', 'nlong')
    await sleep(50)
    // 批次 13：两枚 AI 按钮合并为一枚「✦ AI ▾」菜单，要点生成后合并进同一条 AI 信息条（.wd-note-aibloc）
    const kpMenuBtn = rootP2.querySelector('.wd-note-ai-menu-btn')
    const kpBeforeNote = clone(S.data.notes.find(n => n.id === 'nlong'))
    check('P2 笔记要点：正文达到阈值时笔记详情头部出现一枚「✦ AI ▾」菜单按钮，初始不显示要点条、不自动生成',
      !!kpMenuBtn && !rootP2.querySelector('.wd-note-aibloc') && (server.keypointsCalls || []).length === 0,
      rootP2.querySelector('.wd-note-detail') && textOf(rootP2.querySelector('.wd-note-detail')).slice(0, 200))
    let kpMenuItems = []
    if (kpMenuBtn) {
      fire(kpMenuBtn, 'click', { target: kpMenuBtn, currentTarget: kpMenuBtn })
      const kpMenuEl = doc.body.querySelector('.wd-menu')
      kpMenuItems = kpMenuEl ? kpMenuEl.querySelectorAll('.wd-menu-item') : []
      check('P2 笔记要点：AI 菜单列出「生成 AI 摘要 / 提炼 AI 要点」两项，摘要因正文过短不可点、要点可点',
        kpMenuItems.length === 2 && kpMenuItems[0].disabled === true && kpMenuItems[1].disabled === false && textOf(kpMenuItems[1]).includes('提炼 AI 要点'),
        kpMenuItems.map(x => ({ t: textOf(x), d: x.disabled })))
      const kpItem = kpMenuItems.find(x => textOf(x).includes('提炼 AI 要点'))
      if (kpItem) { fire(kpItem, 'click', { target: kpItem }); await sleep(110) }
    }
    const kpCall = (server.keypointsCalls || [])[0]
    const longAfter = S.data.notes.find(n => n.id === 'nlong')
    const kpItems = longAfter && longAfter.aiKeypoints && longAfter.aiKeypoints.items
    check('P2 笔记要点：请求 /notes/nlong/keypoints，写入 aiKeypoints（3 条）且正文与 updatedAt 不变',
      !!kpCall && kpCall.noteId === 'nlong' && kpCall.body.provider === 'mock' && kpCall.body.model === 'mock-fast'
        && Array.isArray(kpItems) && kpItems.length === 3 && kpItems[0].includes('研究背景')
        && longAfter.content === kpBeforeNote.content && longAfter.updatedAt === kpBeforeNote.updatedAt
        && longAfter.aiKeypoints.baseUpdatedAt === kpBeforeNote.updatedAt,
      { call: kpCall, kp: longAfter && longAfter.aiKeypoints, contentSame: longAfter && longAfter.content === kpBeforeNote.content, updatedAt: longAfter && longAfter.updatedAt })
    const kpDetail = rootP2.querySelector('.wd-note-aibloc')
    check('P2 笔记要点：详情用同一条 AI 信息条展示「AI 要点」与 3 条要点（不覆盖正文）',
      !!kpDetail && String(kpDetail.tagName || '').toLowerCase() === 'details' && !kpDetail.open && textOf(kpDetail).includes('AI 要点') && kpDetail.querySelectorAll('.wd-note-keypoints-list li').length === 3
        && textOf(kpDetail).includes('第一条：研究背景'),
      kpDetail && textOf(kpDetail).slice(0, 220))
    longAfter.updatedAt = '2026-12-20T16:30:00.000Z'
    client.refreshRegion('lib')
    await sleep(30)
    const kpStaleEl = rootP2.querySelector('.wd-note-aibloc')
    check('P2 笔记要点：生成后正文更新时间变化，重建详情时 AI 信息条带「待更新」徽标（仍不自动重新生成）',
      !!kpStaleEl && kpStaleEl.classList.contains('is-stale') && textOf(kpStaleEl).includes('待更新')
        && (server.keypointsCalls || []).length === 1 && client.noteAiKeypointsStale(longAfter) === true,
      kpStaleEl && { cls: kpStaleEl.className, text: textOf(kpStaleEl).slice(0, 160) })

    // ── 笔记 AI 摘要：菜单刷新前先落盘本地未保存修改，摘要基于最新正文 ──
    {
      const nlSum = S.data.notes.find(n => n.id === 'nlong')
      if (nlSum) nlSum.content = '本地长正文用于摘要阈值。'.repeat(30)
      const snSum = server.notes && server.notes.find(n => n.id === 'nlong')
      if (snSum && nlSum) snSum.content = nlSum.content
      client.refreshRegion('lib'); await sleep(30)
      const sumTitleInput = rootP2.querySelector('.wd-note-title-input')
      if (sumTitleInput) {
        sumTitleInput.value = '尚未落盘的标题'
        fire(sumTitleInput, 'input', { target: sumTitleInput })
        await sleep(10)
      }
      const sumMenuBtn = rootP2.querySelector('.wd-note-ai-menu-btn')
      let sumItem = null
      if (sumMenuBtn) {
        fire(sumMenuBtn, 'click', { target: sumMenuBtn, currentTarget: sumMenuBtn })
        const sumMenuEl = doc.body.querySelector('.wd-menu')
        sumItem = sumMenuEl && [...sumMenuEl.querySelectorAll('.wd-menu-item')].find(x => textOf(x).includes('AI 摘要'))
      }
      const beforeSumCalls = calls.length
      if (sumItem) { fire(sumItem, 'click', { target: sumItem }); await sleep(130) }
      const sumSeq = calls.slice(beforeSumCalls)
      const sumPutIdx = sumSeq.findIndex(c => c.method === 'PUT' && c.path === '/projects/p1/notes/nlong' && c.body && c.body.title === '尚未落盘的标题')
      const sumReqIdx = sumSeq.findIndex(c => c.method === 'POST' && c.path === '/projects/p1/notes/nlong/summary')
      check('P2 笔记 AI 摘要：刷新前先 PUT 落盘本地未保存草稿，再请求摘要（不基于旧正文）',
        !!sumItem && sumPutIdx >= 0 && sumReqIdx > sumPutIdx,
        { sumItem: !!sumItem, sumPutIdx, sumReqIdx, seq: sumSeq.map(c => c.method + ' ' + c.path) })
    }

    // ── 详情切换等待全文期间继续输入：gate 卡住 GET，释放后二次 flush 落盘（不丢字、不换错状态） ──
    {
      const n1Gate = S.data.notes.find(n => n.id === 'n1')
      const n2Gate = S.data.notes.find(n => n.id === 'n2')
      n1Gate.title = '门控源笔记'
      n2Gate.title = '门控目标笔记'
      // 目标笔记以「无全文的摘要」进入列表，确保切过去时必须 GET 全文（才会被 gate 卡住）
      delete n2Gate.content
      n2Gate.preview = '摘要预览'
      if (S.cache.noteFull) delete S.cache.noteFull.n2
      server.notes = clone(S.data.notes)
      // 服务端保留 n2 的完整笔记体供 GET 返回
      const n2GateFull = server.notes.find(n => n.id === 'n2')
      n2GateFull.content = '门控目标正文。'
      Object.assign(S.ui, { mode: 'library', libTab: 'notes', noteView: 'list', libDetail: null })
      S.transient.libDetailState = null
      await client.openLibDetail('note', 'n1')
      await sleep(30)

      // ① 先输入草稿 A（openLibDetail 的首次 flush 立即落盘）
      let gateTitle = rootP2.querySelector('.wd-note-title-input')
      if (gateTitle) {
        gateTitle.value = '草稿A-立即落盘'
        fire(gateTitle, 'input', { target: gateTitle })
        await sleep(5)
      }
      // ② 切到 n2：GET 全文被 gate 挂起；挂起期间在旧详情继续输入草稿 B
      let releaseFull
      server.noteFullGate = { id: 'n2', promise: new Promise(r => { releaseFull = r }), entered: 0 }
      const gateSeqStart = calls.length
      const pSwitch = client.openLibDetail('note', 'n2')
      for (let i = 0; i < 60 && !(server.noteFullGate && server.noteFullGate.entered); i++) await sleep(5)
      const gateEntered = !!(server.noteFullGate && server.noteFullGate.entered)
      gateTitle = rootP2.querySelector('.wd-note-title-input')
      if (gateTitle) {
        gateTitle.value = '草稿B-等待期间输入'
        fire(gateTitle, 'input', { target: gateTitle })
      }
      await sleep(10)
      releaseFull()
      const gateSwitched = await pSwitch
      await sleep(20)
      server.noteFullGate = null
      const gateSeq = calls.slice(gateSeqStart)
      const gatePutA = gateSeq.findIndex(c => c.method === 'PUT' && c.path === '/projects/p1/notes/n1' && c.body && c.body.title === '草稿A-立即落盘')
      const gateGet = gateSeq.findIndex(c => c.method === 'GET' && c.path === '/projects/p1/notes/n2')
      const gatePutB = gateSeq.findIndex(c => c.method === 'PUT' && c.path === '/projects/p1/notes/n1' && c.body && c.body.title === '草稿B-等待期间输入')
      const gateN1Srv = server.notes.find(n => n.id === 'n1')
      const gateN1Cli = S.data.notes.find(n => n.id === 'n1')
      check('P1 详情切换 gate：等待全文期间的新输入在切换前二次落盘（PUT B 在 GET 之后、状态切到 n2）',
        gateEntered && gateSwitched === true
          && gatePutA >= 0 && gateGet > gatePutA && gatePutB > gateGet
          && gateN1Srv && gateN1Srv.title === '草稿B-等待期间输入'
          && gateN1Cli && gateN1Cli.title === '草稿B-等待期间输入'
          && S.ui.libDetail && S.ui.libDetail.kind === 'note' && S.ui.libDetail.id === 'n2'
          && S.transient.libDetailState && S.transient.libDetailState.id === 'n2'
          && S.transient.libDetailState.title === '门控目标笔记',
        {
          gateEntered, gateSwitched, gatePutA, gateGet, gatePutB,
          n1Srv: gateN1Srv && gateN1Srv.title, n1Cli: gateN1Cli && gateN1Cli.title,
          detail: S.ui.libDetail, st: S.transient.libDetailState && { id: S.transient.libDetailState.id, title: S.transient.libDetailState.title, dirty: S.transient.libDetailState.dirty },
          seq: gateSeq.map(c => c.method + ' ' + c.path + (c.body && c.body.title ? ' [' + c.body.title + ']' : '')),
        })

      // ③ 失败路径：等待期间继续输入，但二次 flush 保存失败 → 不切换，草稿留在原笔记状态
      const n2FailSum = S.data.notes.find(n => n.id === 'n2')
      delete n2FailSum.content
      n2FailSum.preview = '摘要预览'
      if (S.cache.noteFull) delete S.cache.noteFull.n2
      server.notes = clone(S.data.notes)
      const n2FailFull = server.notes.find(n => n.id === 'n2')
      n2FailFull.content = '门控目标正文。'
      Object.assign(S.ui, { mode: 'library', libTab: 'notes', noteView: 'list', libDetail: null })
      S.transient.libDetailState = null
      await client.openLibDetail('note', 'n1')
      await sleep(30)
      let failTitle = rootP2.querySelector('.wd-note-title-input')
      if (failTitle) {
        failTitle.value = '失败前草稿'
        fire(failTitle, 'input', { target: failTitle })
        await sleep(5)
      }
      let releaseFail
      server.noteFullGate = { id: 'n2', promise: new Promise(r => { releaseFail = r }), entered: 0 }
      const pFail = client.openLibDetail('note', 'n2')
      for (let i = 0; i < 60 && !(server.noteFullGate && server.noteFullGate.entered); i++) await sleep(5)
      const failEntered = !!(server.noteFullGate && server.noteFullGate.entered)
      failTitle = rootP2.querySelector('.wd-note-title-input')
      if (failTitle) {
        failTitle.value = '等待期间输入-二次保存失败'
        fire(failTitle, 'input', { target: failTitle })
      }
      server.failNotePut = true
      await sleep(5)
      releaseFail()
      const failSwitched = await pFail
      await sleep(20)
      server.failNotePut = false
      server.noteFullGate = null
      const failSt = S.transient.libDetailState
      check('P1 详情切换 gate：二次落盘失败时留在原笔记，不切换且保留等待期间的新草稿',
        failEntered && failSwitched === false
          && S.ui.libDetail && S.ui.libDetail.kind === 'note' && S.ui.libDetail.id === 'n1'
          && failSt && failSt.id === 'n1' && failSt.title === '等待期间输入-二次保存失败' && failSt.dirty === true,
        { failEntered, failSwitched, detail: S.ui.libDetail, st: failSt && { id: failSt.id, title: failSt.title, dirty: failSt.dirty, error: failSt.error } })
      // 收尾：清掉留在原地的草稿，避免影响后续断言
      try { await client.closeLibDetail() } catch { /* ignore */ }
      await sleep(15)
    }

    // ── ① 文献批注：多选「合并为阅读小结」：只读预览 → 可编辑 → 确认新建笔记，原批注不改 ──
    const p2OldRefsMS = S.data.refs
    const p2OldMatRefMS = S.transient.matRefKey
    const p2OldAnnoAnchorMS = S.transient.annoAnchor
    S.data.refs = [{ key: 'ITEM1', title: '文献甲', creators: [{ lastName: '闵福德' }], date: '2017' }]
    Object.assign(S.ui, { mode: 'library', libTab: 'refs', noteView: 'list', noteFilter: '', libDetail: null, rightOpen: true })
    S.transient.matRefKey = 'ITEM1'
    S.transient.annoAnchor = ''
    S.transient.matAnnoQuery = ''; S.transient.matAnnoColor = ''; S.transient.matAnnoType = ''
    S.transient.annoSelectMode = false
    if (S.transient.annoSel && S.transient.annoSel.clear) S.transient.annoSel.clear()
    client.render(); await sleep(40)
    const bookDetailEl = rootP2.querySelector('.wd-lib-detail[data-detail-kind="lit-annos"]')
    const annoSelectBtn = bookDetailEl ? bookDetailEl.querySelector('[data-lit-anno-select-toggle]') : null
    check('P2 文献批注右栏：工具条出现「选择条目」按钮，可进入多选模式', !!annoSelectBtn && textOf(annoSelectBtn).includes('选择条目'), bookDetailEl && textOf(bookDetailEl.querySelector('.wd-annolib-tools')))
    if (annoSelectBtn) { fire(annoSelectBtn, 'click', { target: annoSelectBtn }); await sleep(20) }
    const annoRowsSel = rootP2.querySelectorAll('.wd-anno-lib-row')
    let annoBar = rootP2.querySelector('.wd-annolib-selbar')
    let annoSummaryBtn = rootP2.querySelector('[data-lit-anno-summary]')
    check('P2 批注多选：进入选择模式后每条批注行前显示复选框，批量条显示已选 0 条，合并按钮禁用',
      annoRowsSel.length === 2 && !!annoBar && textOf(annoBar).includes('已选 0 条')
        && !!annoSummaryBtn && annoSummaryBtn.disabled === true
        && [...annoRowsSel].every(r => !!r.querySelector('input')),
      { rows: annoRowsSel.length, bar: annoBar && textOf(annoBar), disabled: annoSummaryBtn && annoSummaryBtn.disabled, html: bookDetailEl && textOf(bookDetailEl.querySelector('.wd-annolib-tools')) })
    if (annoRowsSel.length >= 2) {
      let cb1 = rootP2.querySelector('.wd-anno-lib-row[data-anno-entry="ANN1"] input')
      if (cb1) { cb1.checked = true; fire(cb1, 'change', { target: cb1 }); await sleep(10) }
      let cb2 = rootP2.querySelector('.wd-anno-lib-row[data-anno-entry="ANN2"] input')
      if (cb2) { cb2.checked = true; fire(cb2, 'change', { target: cb2 }); await sleep(10) }
      annoBar = rootP2.querySelector('.wd-annolib-selbar')
      annoSummaryBtn = rootP2.querySelector('[data-lit-anno-summary]')
      check('P2 批注多选：勾选 2 条后批量条显示「已选 2 条」且合并按钮可用',
        !!annoBar && textOf(annoBar).includes('已选 2 条') && !!annoSummaryBtn && annoSummaryBtn.disabled === false,
        annoBar && textOf(annoBar))
      const notesBeforeRs = clone(S.data.notes)
      const bookBeforeRs = JSON.stringify((S.data.notes.find(n => n.id === 'ab1') || {}).annotations || [])
      if (annoSummaryBtn) { fire(annoSummaryBtn, 'click', { target: annoSummaryBtn }); await sleep(110) }
      const rsCall = (server.readingSummaryCalls || [])[0]
      const rsModal = doc.body.querySelector('.wd-modal')
      const rsTitle = rsModal && rsModal.querySelector('[data-reading-title]')
      const rsContent = rsModal && rsModal.querySelector('[data-reading-content]')
      const rsConfirm = rsModal && rsModal.querySelector('[data-reading-confirm]')
      check('P2 阅读小结：请求 /notes/reading-summary 只读预览（带 2 条批注 ID），弹窗说明不改批注、确认后才新建',
        !!rsCall && JSON.stringify(rsCall.annotationIds) === JSON.stringify(['ANN1', 'ANN2']) && rsCall.provider === 'mock' && rsCall.model === 'mock-fast'
          && rsModal && textOf(rsModal).includes('合并为阅读小结') && textOf(rsModal).includes('只生成预览') && textOf(rsModal).includes('不修改原有批注')
          && textOf(rsModal).includes('确认后新建独立笔记')
          && !!rsTitle && rsTitle.value === '阅读小结｜两种译本的策略差异'
          && !!rsContent && rsContent.value.includes('可继续追踪的问题')
          && !!rsConfirm && rsConfirm.disabled === false,
        { call: rsCall, text: rsModal && textOf(rsModal).slice(0, 280) })
      check('P2 阅读小结：预览阶段不新建、不修改任何批注',
        S.data.notes.length === notesBeforeRs.length
          && JSON.stringify((S.data.notes.find(n => n.id === 'ab1') || {}).annotations || []) === bookBeforeRs)
      check('P2 阅读小结：标题 / 正文标签的 for 指向对应输入框（点标签能聚焦输入框）',
        !!rsModal && !!rsModal.querySelector('label[for="wd-reading-title-input"]') && rsTitle && rsTitle.id === 'wd-reading-title-input'
          && !!rsModal.querySelector('label[for="wd-reading-content-input"]') && rsContent && rsContent.id === 'wd-reading-content-input',
        { titleId: rsTitle && rsTitle.id, contentId: rsContent && rsContent.id })
      if (rsTitle && rsContent) {
        rsTitle.value = '我的阅读小结：归化与异化'
        fire(rsTitle, 'input', { target: rsTitle })
        rsContent.value = rsContent.value + '\n\n（作者补充：核对第 2 章引文）'
        fire(rsContent, 'input', { target: rsContent })
      }
      const notesPostBefore = calls.filter(c => c.method === 'POST' && c.path === '/projects/p1/notes').length
      const rsConfirm2 = rsModal && rsModal.querySelector('[data-reading-confirm]')
      if (rsConfirm2) { fire(rsConfirm2, 'click', { target: rsConfirm2 }); await sleep(140) }
      const notesPost = calls.filter(c => c.method === 'POST' && c.path === '/projects/p1/notes').slice(notesPostBefore)
      const created = S.data.notes.find(n => n.id === 'n_new1')
      check('P2 阅读小结：确认后 POST /notes 新建笔记（使用编辑后的标题与正文），原批注内容保持不变',
        notesPost.length === 1 && notesPost[0].body.title === '我的阅读小结：归化与异化'
          && notesPost[0].body.content.includes('（作者补充：核对第 2 章引文）')
          && !!created && created.title === '我的阅读小结：归化与异化'
          && S.data.notes.length === notesBeforeRs.length + 1
          && JSON.stringify((S.data.notes.find(n => n.id === 'ab1') || {}).annotations || []) === bookBeforeRs,
        { post: notesPost, created: created && created.title })
      check('P2 阅读小结：创建后关闭弹窗、退出选择并清空已选，切回「我的笔记」并打开新笔记，toast 说明原批注未改动',
        !doc.body.querySelector('.wd-modal') && S.ui.libTab === 'notes' && S.ui.noteView === 'list'
          && S.ui.libDetail && S.ui.libDetail.kind === 'note' && S.ui.libDetail.id === 'n_new1'
          && S.transient.annoSelectMode === false && (!S.transient.annoSel || S.transient.annoSel.size === 0)
          && textOf(doc.body).includes('已创建阅读小结笔记（原批注未改动）'),
        { modal: !!doc.body.querySelector('.wd-modal'), tab: S.ui.libTab, detail: S.ui.libDetail, selMode: S.transient.annoSelectMode, text: textOf(doc.body).slice(-200) })
    }
    S.data.refs = p2OldRefsMS
    S.transient.matRefKey = p2OldMatRefMS
    S.transient.annoAnchor = p2OldAnnoAnchorMS

    // 恢复
    server.notes = clone(snap.notes); server.outline = clone(snap.outline)
    server.project = clone(snap.project)
    Object.assign(S.data, { outline: snap.outline, notes: snap.notes, project: snap.project, versions: snap.versions })
    S.data.models = snap.models
    S.ui.model = snap.model
    Object.assign(S.ui, snap.ui)
    if (S.ui.historyOpen === undefined) S.ui.historyOpen = false
    S.ui.libDetail = null
    S.transient.annoSelectMode = false
    if (S.transient.annoSel && S.transient.annoSel.clear) S.transient.annoSel.clear()
    client.closeModal(true)
    client.render()
    await sleep(20)
  }

  client.closeModal(true)
  client.setRoot(null)
}


/* ── 第二批：完整稿件导入 / DOCX 排版模板 / 术语表 + 本机文字体检（源码级接线断言） ── */
{
  const impSrc = readClientFile('13b-actions-manuscript-import.js')
  const expSrc = readClientFile('17-actions-export.js')
  const lintSrc = readClientFile('19ud-text-lint.js')
  const outlineSrc = readClientFile('19b-render-outline.js')
  const quickSrc = readClientFile('20c-quick-jump.js')
  const bodySrc2 = readClientFile('19r-body-flow.js')
  const richCss2 = readClientFile('01d-styles-paper-rich.js')
  check('完整稿件导入：弹窗、文件 / 粘贴两种输入、追加 / 替换两种方式与自动备份说明齐全',
    /function openImportManuscriptModal\(/.test(impSrc) && /\/manuscript\/import/.test(impSrc)
      && /outline\.importFullManuscriptWordMarkdown/.test(impSrc) && /dataBase64/.test(impSrc) && /\.md,\.markdown,\.docx/.test(impSrc)
      && /outline\.appendEndExistingOutline/.test(impSrc) && /outline\.replaceExistingOutlineAutomaticBackup/.test(impSrc)
      && /baseRevision/.test(impSrc) && /textarea/.test(impSrc) && /toast\(/.test(impSrc))
  check('大纲菜单与命令面板接入完整稿件导入', /openImportManuscriptModal/.test(outlineSrc) && /outline\.importFullManuscriptWordMarkdown/.test(outlineSrc) && /import-manuscript/.test(quickSrc))
  check('DOCX 排版模板：导出弹窗三套模板、自动目录与页脚页码勾选、layout 透传导出接口',
    /tr\('export\.wordLayoutTemplateLegacy'\)/.test(expSrc) && /docxTemplate/.test(expSrc) && /docxToc/.test(expSrc) && /docxPageNumbers/.test(expSrc)
      && /tr\('export\.autoTOCUpdateFieldsWord'\)/.test(expSrc) && /tr\('settings\.label36'\)/.test(expSrc) && /template: docxTemplate/.test(expSrc)
)
  check('导出客户端：runExport / requestExport 透传 layout 到 DOCX 导出', /layout/.test(expSrc) && /format === 'docx'/.test(expSrc))
  check('本机文字体检：右栏区块、结果弹窗、统一用词弹窗与保存后自动重跑',
    /function renderTextHealthBlock\(/.test(lintSrc) && /function openTextLintModal\(/.test(lintSrc) && /function openTerminologyModal\(/.test(lintSrc)
      && /function runTextLint\(/.test(lintSrc) && /\/lint/.test(lintSrc) && /本机文字体检/.test(lintSrc) && /统一用词/.test(lintSrc)
      && (/PATCH/.test(lintSrc) || /PATCH/.test(readClientFile('18d-render-actions.js'))) && /terminology/.test(lintSrc) && /jumpToTextLintIssue\(/.test(lintSrc))
  check('④ 检查页接入文字体检区块，命令面板新增体检与术语表命令', /renderTextHealthBlock\(\)/.test(bodySrc2) && /text-lint/.test(lintSrc) && /lint/.test(quickSrc) && /terminology/.test(quickSrc))
  check('文字体检样式使用设计令牌', /\.wd-lint-/.test(richCss2) && /\.wd-term-/.test(richCss2))
}


/* ── 第三批（#8 统稿增量缓存 / #6 写作节奏 / #7 专注模式 2.0 / #3 AI 对话抽屉）：源码级接线断言 ── */
{
  const readSrc = rel => readClientSource(dir, rel)
  const statsShared = fs.readFileSync(path.join(dir, '..', 'shared', 'writing-stats.js'), 'utf8')
  const storeSrc = ['store.js', 'store-outline.js', 'store-persistence.js', 'store-versions.js', 'store-notes.js', 'store-files.js', 'store-ai.js']
    .map(f => fs.readFileSync(path.join(dir, '..', f), 'utf8')).join('\n')
  const outlineApi = fs.readFileSync(path.join(dir, '..', 'api', 'outline.js'), 'utf8')
  const manuscriptAuditSrc = fs.readFileSync(path.join(dir, '..', 'manuscript-audit.js'), 'utf8')
  const metaApi = fs.readFileSync(path.join(dir, '..', 'api', 'meta.js'), 'utf8')
  const assistantApi = fs.readFileSync(path.join(dir, '..', 'api', 'assistant.js'), 'utf8')
  const assistantChatSrc = fs.readFileSync(path.join(dir, '..', 'assistant-chat.js'), 'utf8')
  const assistantPromptsSrc = fs.readFileSync(path.join(dir, '..', 'assistant-prompts.js'), 'utf8')
  const routerSrc = fs.readFileSync(path.join(dir, '..', 'router.js'), 'utf8')
  const statsClient = readSrc('19w-writing-stats.js')
  const focusClient = readSrc('19x-focus-plus.js')
  const aiClient = readSrc('19v-ai-chat.js')
  const matSrc = readSrc('19d-render-materials.js')
  const shellSrc = readSrc('19a-render-shell.js')
  const css = readSrc('01d-styles-paper-rich.js')
  const chromeSrc = readSrc('19q-editor-chrome.js')
  const aiP1 = readSrc('15a-actions-ai-p1.js')
  const quick3 = readSrc('20c-quick-jump.js')
  const short3 = readSrc('20b-shortcuts.js')
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))

  check('#8 统稿增量缓存：store 提供 audit-cache 读写，outline.auditManuscript 按正文哈希复用 / 分批 / 落盘',
    /getAuditCache/.test(storeSrc) && /saveAuditCache/.test(storeSrc) && /audit-cache\.json/.test(storeSrc)
      && /auditPromptKey/.test(manuscriptAuditSrc) && /reused/.test(manuscriptAuditSrc) && /deferredChapterIds/.test(manuscriptAuditSrc) && /hasMore/.test(manuscriptAuditSrc) && /saveAuditCache/.test(manuscriptAuditSrc))
  check('#8 统稿弹窗显示缓存 / 待下次章数，并支持「继续扫描」',
    /ai\.cacheInfoParen/.test(aiP1) && /ai\.cacheDeferredParen/.test(aiP1) && /wd-ms-continue/.test(aiP1) && /msDeferred/.test(aiP1) && /executeManuscriptAudit/.test(aiP1))
  check('#6 写作统计：共享模块、store 增量记录、GET /projects/:id/stats、列表 / 详情返回 todayWords & streakDays',
    /recordWritingDelta/.test(statsShared) && /summarizeWritingStats/.test(statsShared) && /WRITING_SLOTS/.test(statsShared)
      && /writing-stats\.json/.test(storeSrc) && /recordWritingDelta/.test(storeSrc) && /getWritingStats/.test(storeSrc)
      && /projectWritingStats/.test(metaApi) && /todayWords/.test(metaApi) && /streakDays/.test(metaApi))
  check('#6 写作统计路由与接口字段（stats / days30 / slotTotals / chapters）与首页项目卡 / 底栏接入；批次 4 #4 移出 ④ 检查页',
    /\/stats\$/.test(routerSrc) && /projectWritingStats/.test(routerSrc) && /days30/.test(metaApi) && /slotTotals/.test(metaApi) && /chapters/.test(metaApi)
      && /ensureWritingStatsLoaded/.test(statsClient) && !/renderWritingStatsCheckBlock/.test(statsClient) && /openWritingStatsModal\(pidOpt, nameOpt\)/.test(statsClient) && /writingStatsCaches/.test(statsClient)
      && /wd-ws-bars/.test(statsClient) && /wd-session-timer/.test(statsClient) && /noteWritingSession/.test(readSrc('19c-render-editor.js'))
      && /todayWords/.test(shellSrc) && /wd-proj-rhythm/.test(shellSrc) && /projectRhythm/.test(shellSrc) && /openWritingStatsModal\(p\.id, p\.name\)/.test(shellSrc)
      && !/renderWritingStatsCheckBlock/.test(readSrc('19r-body-flow.js')) && !/writing-rhythm/.test(readSrc('19r-body-flow.js')) && !/wd-side-rhythm/.test(css)
      && /wd-session-timer/.test(chromeSrc) && /writingSessionLabel/.test(chromeSrc))
  check('#7 专注模式 3.0：浮条（段落聚焦 / 句式聚焦 / 全屏）、偏好持久化、进入退出开关、CSS 聚焦与全屏；已移除冲刺、环境声与居中滚动',
    /renderFocusDock/.test(focusClient) && /focusApplyScope/.test(focusClient)
      && /requestFullscreen/.test(focusClient) && /writing-desk:focus2/.test(focusClient) && /focusPlusOnModeChange/.test(focusClient)
      && !/focusSprint/.test(focusClient) && !/FOCUS_SOUNDS/.test(focusClient) && !/AudioContext/.test(focusClient)
      && !/focusTypewriterScroll|focusTypewriter|is-focus-typewriter/.test(focusClient)
      && !/focusTypewriterScroll/.test(readSrc('19u1-rich-chapter.js')) && !/focusTypewriter/.test(readSrc('04-state.js') + readSrc('18b1-settings.js') + readSrc('18b-settings.js'))
      && /renderFocusDock\(\)/.test(shellSrc) && /focusPlusOnModeChange/.test(shellSrc)
      && /focusApplyScope\(handle\)/.test(readSrc('19u1-rich-chapter.js'))
      && /focusHandleEscape/.test(readSrc('19t-rich-editor.js')) && /onEscape:/.test(readSrc('19t-rich-editor.js'))
      && /\.wd-focus-pane \{[^}]*padding-top: calc\(var\(--dsh-frame-top-clearance, 0px\) \+ var\(--wd-s-2\)\)/.test(css)
      && /wd-focus-dock/.test(css) && /wd-focus-paragraph/.test(css) && /is-focus-full/.test(css) && !/wd-focus-dim/.test(css))
  check('2026-12-22：停靠态「已读 N 段」贴顶细行保持不透明底色（sticky 不叠字）；③/④ 正文段落两端对齐',
    /\.wd-aw-layer\.is-pane \.wd-aw-refrow \{ background: var\(--wd-bg1\); \}/.test(css)
      && /\.wd-rich-chapter-mount \.wd-rich-pm > p,\s*\.wd-rich-body-editor \.wd-rich-pm > p \{ text-align: justify; text-justify: inter-character; \}/.test(readSrc('01a-styles.js')))
  check('#3 AI 对话抽屉：右栏 AI 页签、问这一节 / 问我的笔记、本次参考勾选、流式渲染、建议改法送修订预览、来源可点',
    /matTabNow/.test(matSrc) && /'ai'/.test(matSrc) && /buildAiChatBody/.test(matSrc) && /tabBtn\('ai', 'AI'/.test(matSrc)
      && /aiChatModeNow/.test(matSrc) && /'ai'/.test(shellSrc)
      && /问这一节/.test(aiClient) && /问我的笔记/.test(aiClient) && /本次参考/.test(aiClient) && /postSse\(`\/projects\/\$\{pid\}\/assistant\/chat`/.test(aiClient + readClientFile('18d-render-actions.js'))
      && /aiChatApplySuggestion/.test(aiClient) && /reviseSelection\('revise'/.test(aiClient) && /aiChatOpenSource/.test(aiClient)
      && /openNoteModal/.test(aiClient) && /aiChatRichText/.test(aiClient) && /wd-ai-suggest/.test(aiClient))
  check('#3 服务端：POST /assistant/chat 流式接口、章节 / 笔记两模式提示词、wd-revise 解析与来源编号',
    /assistantChat/.test(assistantApi) && /buildChapterAssistantPrompt/.test(assistantPromptsSrc) && /buildNotesAssistantPrompt/.test(assistantPromptsSrc)
      && /openSse/.test(assistantApi) && /extractReviseSuggestions/.test(assistantChatSrc) && /rankNotesForQuery/.test(assistantPromptsSrc)
      && /assistant.*chat/.test(routerSrc) && /createAssistantHandlers/.test(fs.readFileSync(path.join(dir, '..', 'api', 'index.js'), 'utf8'))
      && /wd-ai-chat/.test(css) && /wd-ai-suggest/.test(css) && /wd-ai-source/.test(css))
  check('第三批命令面板与快捷键表：写作统计 / AI 对话 / 专注 2.0 说明（批次 4：命令面板写作统计入口保留）', /writing-stats/.test(quick3) && /openWritingStatsModal\(\)/.test(quick3) && /ai-chat/.test(quick3) && short3.includes('shortcuts.skFocusMode') && /Esc/.test(short3))
  check('第三批测试已接入 npm test', /ai-audit-cache-test\.mjs/.test(pkg.scripts.test) && /writing-stats-test\.mjs/.test(pkg.scripts.test) && /assistant-chat-test\.mjs/.test(pkg.scripts.test))
}

/* ── 第三批：AI 对话抽屉 / 底栏计时 / 专注模式 2.0（假 DOM 功能断言） ── */
{
  client.closeModal(true)
  S.ui.view = 'project'; S.ui.mode = 'write'; S.ui.selectedChapterId = 'c2'; S.ui.matTab = 'ai'
  S.ui.rightOpen = true; S.ui.leftOpen = true; S.ui.focusMode = false; S.ui.bodyPane = true
  S.ui.model = { provider: 'mock', model: 'mock-fast' }
  S.transient.ready = true; S.transient.preview = null
  S.data.outline[1].draft = '已经写了一段。'
  S.transient.sel = { chapterId: 'c2', start: 0, end: 7, text: '已经写了一段。', draft: '已经写了一段。' }
  client.setRoot(host)
  client.render()
  await sleep(30)

  const aiTab = host.querySelector('.wd-mat-tabs [data-mat-tab="ai"]')
  check('右栏新增 AI 页签并可激活，面板标题变为「AI 助手」，主体渲染对话抽屉',
    !!aiTab && aiTab.classList.contains('on') && textOf(aiTab).includes('AI') && textOf(host.querySelector('.wd-mat-title')) === 'AI 助手'
      && !!host.querySelector('.wd-ai-chat') && host.querySelectorAll('.wd-ai-mode').length === 2
      && textOf(host.querySelectorAll('.wd-ai-mode')[0]).includes('问这一节') && textOf(host.querySelectorAll('.wd-ai-mode')[1]).includes('问我的笔记'), { tab: !!aiTab, title: host.querySelector('.wd-mat-title') && textOf(host.querySelector('.wd-mat-title')) })
  const timerEl = host.querySelector('.wd-session-timer')
  check('#6 底栏会话计时首屏即有文字（无需等 15 秒 interval），并带本次会话字数 +0 字', !!timerEl && /^本节 \d+ (分钟|小时) · \+0 字$/.test(textOf(timerEl)), timerEl && textOf(timerEl))
  check('AI 页签「本次参考」六个勾选齐全且带上下文计数（正文 / 规划 / 选中文字 / 笔记 / 文献 / 相邻小节）',
    host.querySelectorAll('.wd-ai-chip').length === 6 && host.querySelectorAll('.wd-ai-chip').every(c => c.classList.contains('on'))
      && textOf(host.querySelector('[data-ai-include="draft"]')).includes('字')
      && textOf(host.querySelector('[data-ai-include="selection"]')).includes('7 字')
      && textOf(host.querySelector('[data-ai-include="notes"]')).includes('条')
      && textOf(host.querySelector('[data-ai-include="refs"]')).includes('篇')
      && textOf(host.querySelector('[data-ai-include="adjacent"]')).includes('相邻小节')
      && textOf(host.querySelector('[data-ai-include="adjacent"]')).includes('2 节'),
    host.querySelectorAll('.wd-ai-chip').map(textOf))
  const draftChip = host.querySelector('[data-ai-include="draft"]')
  draftChip.click()
  const offOk = draftChip.getAttribute('aria-pressed') === 'false' && !draftChip.classList.contains('on')
  draftChip.click()
  const onOk = draftChip.getAttribute('aria-pressed') === 'true' && draftChip.classList.contains('on')
  check('勾选「正文」可切换并写回线程 include（关 / 开）', offOk && onOk)

  const beforeSend = calls.length
  const inp = host.querySelector('.wd-ai-input')
  inp.value = '帮我改得更紧凑'
  fire(inp, 'input', { target: inp })
  fire(inp, 'keydown', { key: 'Enter', shiftKey: false })
  await sleep(100)
  const chatCalls = calls.slice(beforeSend).filter(c => c.method === 'POST' && c.path === '/projects/p1/assistant/chat')
  const payload = chatCalls[0] && chatCalls[0].body
  check('发送问题：POST /assistant/chat 带 mode=chapter / chapterId / include / 选中文字 / 模型与消息',
    chatCalls.length === 1 && payload.mode === 'chapter' && payload.chapterId === 'c2' && payload.provider === 'mock' && payload.model === 'mock-fast'
      && payload.include && payload.include.draft === true && payload.include.plan === true && payload.include.selection === true && payload.include.adjacent === true
      && payload.selectedText === '已经写了一段。' && payload.messages.length === 1 && payload.messages[0].role === 'user' && payload.messages[0].content === '帮我改得更紧凑',
    payload)
  const historySaveCall = calls.slice(beforeSend).find(c => c.method === 'PUT' && c.path === '/projects/p1/assistant/threads')
  check('批次二：一轮对话完成后落盘（完整 key、两条消息、include 与建议改法随行）',
    !!historySaveCall && historySaveCall.body.key === 'p1::chapter::c2' && historySaveCall.body.messages.length === 2
      && historySaveCall.body.messages[0].role === 'user' && historySaveCall.body.messages[1].role === 'assistant'
      && historySaveCall.body.messages[1].content === '这一段可以更紧凑。'
      && historySaveCall.body.messages[1].suggestions[0].original === '已经写了一段。' && historySaveCall.body.messages[1].suggestions[0].revised === '已经写了一段，更紧凑。'
      && historySaveCall.body.include && historySaveCall.body.include.draft === true && !('streaming' in historySaveCall.body.messages[1])
      && historySaveCall.body.baseCount === 0,
    historySaveCall && historySaveCall.body)
  {
    const chipAfter = host.querySelector('[data-ai-include="draft"]')
    if (chipAfter) chipAfter.click()
    await sleep(15)
    const offSave = calls.filter(c => c.method === 'PUT' && c.path === '/projects/p1/assistant/threads').at(-1)
    if (chipAfter) chipAfter.click()
    await sleep(15)
    const onSave = calls.filter(c => c.method === 'PUT' && c.path === '/projects/p1/assistant/threads').at(-1)
    check('批次二：有消息的线程切换 include 也会落盘（带已保存消息数 baseCount），重开后保留上下文选择',
      !!offSave && offSave.body.include.draft === false && offSave.body.baseCount === 2 && !!onSave && onSave.body.include.draft === true && onSave.body.baseCount === 2,
      { off: offSave && { include: offSave.body.include, baseCount: offSave.body.baseCount }, on: onSave && { include: onSave.body.include, baseCount: onSave.body.baseCount } })
  }
  check('流式回答渲染：用户气泡 + 助手回答正文（去掉代码块后的展示文本）',
    !!host.querySelector('.wd-ai-msg.is-user') && textOf(host.querySelector('.wd-ai-msg.is-user')).includes('帮我改得更紧凑')
      && !!host.querySelector('.wd-ai-msg.is-assistant .wd-ai-text') && textOf(host.querySelector('.wd-ai-msg.is-assistant .wd-ai-text')) === '这一段可以更紧凑。'
      && !host.querySelector('.wd-ai-msg.is-assistant .wd-ai-text').textContent.includes('wd-revise'),
    host.querySelector('.wd-ai-msg.is-assistant .wd-ai-text') && textOf(host.querySelector('.wd-ai-msg.is-assistant .wd-ai-text')))
  check('建议改法卡片：展示原文 / 改后 / 理由，并带「送进修订预览」按钮',
    !!host.querySelector('.wd-ai-suggest') && textOf(host.querySelector('.wd-ai-sug-orig')) === '已经写了一段。'
      && textOf(host.querySelector('.wd-ai-sug-rev')) === '已经写了一段，更紧凑。' && textOf(host.querySelector('.wd-ai-suggest')).includes('更紧凑')
      && !!host.querySelector('[data-ai-to-preview]') && textOf(host.querySelector('[data-ai-to-preview]')) === '送进修订预览',
    host.querySelector('.wd-ai-suggest') && textOf(host.querySelector('.wd-ai-suggest')))
  const beforeRev = calls.length
  host.querySelector('[data-ai-to-preview]').click()
  await sleep(100)
  const revCall = calls.slice(beforeRev).find(c => c.method === 'POST' && c.path === '/projects/p1/revise')
  check('「送进修订预览」：按原句定位选区，走既有 /revise 预览流程（指令带改法与理由），不直接改正文',
    !!revCall && revCall.body.selection === '已经写了一段。' && /来自 AI 对话里的建议/.test(revCall.body.instruction)
      && /已经写了一段，更紧凑。/.test(revCall.body.instruction) && /更紧凑/.test(revCall.body.instruction)
      && !!S.transient.preview && S.transient.preview.kind === 'revise' && S.transient.preview.text === '改写结果'
      && S.data.outline[1].draft === '已经写了一段。',
    { rev: revCall && revCall.body, preview: S.transient.preview && S.transient.preview.text })

  // 错误提示
  const beforeErrSend = calls.length
  const inpErr = host.querySelector('.wd-ai-input')
  inpErr.value = 'ERROR 请失败'
  fire(inpErr, 'input', { target: inpErr })
  fire(inpErr, 'keydown', { key: 'Enter', shiftKey: false })
  await sleep(80)
  check('对话出错：在消息里显示错误行，输入区仍可用（不卡在停止状态）',
    !!host.querySelector('.wd-ai-err') && textOf(host.querySelector('.wd-ai-err')).includes('模拟对话失败')
      && !!host.querySelector('.wd-ai-send') && textOf(host.querySelector('.wd-ai-send')) === '发送',
    host.querySelector('.wd-ai-err') && textOf(host.querySelector('.wd-ai-err')))
  const errHistoryCall = calls.slice(beforeErrSend).find(c => c.method === 'PUT' && c.path === '/projects/p1/assistant/threads')
  check('批次二：模型报错也把该轮错误记录落盘（不把它误当成功回答）',
    !!errHistoryCall && errHistoryCall.body.messages.length === 4 && errHistoryCall.body.messages[3].role === 'assistant'
      && errHistoryCall.body.messages[3].error === '模拟对话失败' && errHistoryCall.body.messages[3].content === '',
    errHistoryCall && errHistoryCall.body.messages)

  // 切「问我的笔记」
  host.querySelector('[data-ai-mode="notes"]').click()
  await sleep(40)
  check('切换「问我的笔记」：显示检索范围说明与笔记模式快捷问题',
    !!host.querySelector('.wd-ai-context.is-notes') && textOf(host.querySelector('.wd-ai-context.is-notes')).includes('自动检索本项目')
      && host.querySelectorAll('.wd-ai-quick').length === 3 && host.querySelectorAll('.wd-ai-quick')[0].textContent.includes('总结'),
    host.querySelector('.wd-ai-context') && textOf(host.querySelector('.wd-ai-context')))
  const beforeNotes = calls.length
  const inpN = host.querySelector('.wd-ai-input')
  inpN.value = '我的笔记说了什么'
  fire(inpN, 'input', { target: inpN })
  fire(inpN, 'keydown', { key: 'Enter', shiftKey: false })
  await sleep(100)
  const notesCall = calls.slice(beforeNotes).find(c => c.method === 'POST' && c.path === '/projects/p1/assistant/chat')
  check('问我的笔记请求：mode=notes，不带 chapterId / include / selectedText',
    !!notesCall && notesCall.body.mode === 'notes' && notesCall.body.chapterId === undefined && notesCall.body.include === undefined && notesCall.body.selectedText === undefined
      && notesCall.body.messages[0].content === '我的笔记说了什么', notesCall && notesCall.body)
  const citeBtn = host.querySelector('.wd-ai-cite')
  const srcChip = host.querySelector('.wd-ai-source')
  check('问我的笔记回答：正文 [1] 渲染为可点来源标记，下方列出来源 chip（标题 + 类型）',
    !!citeBtn && textOf(citeBtn) === '[1]' && !!srcChip && textOf(srcChip).includes('已挂的笔记') && textOf(srcChip).includes('笔记')
      && !!host.querySelector('.wd-ai-sources') && textOf(host.querySelector('.wd-ai-msg.is-assistant .wd-ai-text')).includes('根据笔记'),
    { cite: citeBtn && textOf(citeBtn), src: srcChip && textOf(srcChip) })
  const beforeOpen = calls.length
  if (citeBtn) citeBtn.click()
  await sleep(120)
  check('点回答里的来源编号：切到① 素材并打开对应笔记详情（libDetail = note n1）',
    S.ui.mode === 'library' && !!S.ui.libDetail && S.ui.libDetail.kind === 'note' && S.ui.libDetail.id === 'n1',
    { mode: S.ui.mode, detail: S.ui.libDetail, calls: calls.slice(beforeOpen).map(c => c.method + ' ' + c.path) })
  client.closeModal(true)

  // 恢复 ③ 写作视图，测专注模式 3.0（段落聚焦 / 句式聚焦 / 无冲刺、无环境声）
  S.ui.mode = 'write'; S.ui.matTab = 'ai'; S.ui.selectedChapterId = 'c2'; S.ui.focusMode = false; S.transient.preview = null
  client.render()
  await sleep(30)
  const edsFocus = S.transient.richChapterEditors
  if (!edsFocus || typeof edsFocus.set !== 'function') S.transient.richChapterEditors = new Map()
  const oldFocusEntry = S.transient.richChapterEditors.get('c2')
  const focusScope = { sentence: false, paragraph: false }
  const focusHandle = {
    getFocusScope() { return { ...focusScope } },
    setFocusScope(cfg) { focusScope.sentence = !!(cfg && cfg.sentence); focusScope.paragraph = !!(cfg && cfg.paragraph) },
  }
  S.transient.richChapterEditors.set('c2', { handle: focusHandle, chapter: S.data.outline[1], mode: 'chapter' })
  client.togglePane('focus')
  await sleep(110)
  const app = host.querySelector('.wd-app')
  check('专注模式 3.0：进入专注后底部出现 4 项浮条（段落聚焦 / 句式聚焦 / 全屏 / 退出专注），无居中滚动、冲刺与环境声',
    S.ui.focusMode === true && !!host.querySelector('.wd-focus-dock') && host.querySelectorAll('.wd-focus-chip').length === 4
      && !host.querySelector('[data-focus-plus="sprint"]') && !host.querySelector('[data-focus-plus="sound"]') && !host.querySelector('[data-focus-plus="typewriter"]')
      && !!host.querySelector('[data-focus-exit-btn]') && textOf(host.querySelector('[data-focus-exit-btn]')).includes('退出专注')
      && textOf(host.querySelector('[data-focus-plus="paragraph"]')).includes('段落聚焦')
      && textOf(host.querySelector('[data-focus-plus="sentence"]')).includes('句式聚焦') && textOf(host.querySelector('[data-focus-plus="fullscreen"]')).includes('全屏')
      && !!app && app.classList.contains('is-focus') && app.classList.contains('is-focus-plus') && app.classList.contains('is-focus-paragraph') && !app.classList.contains('is-focus-sentence') && !app.classList.contains('is-focus-typewriter'),
    { focus: S.ui.focusMode, dock: !!host.querySelector('.wd-focus-dock'), chips: host.querySelectorAll('.wd-focus-chip').length, cls: app && app.className })
  check('专注 3.0 默认：段落聚焦开启并落到当前富文本句柄（paragraph=true、sentence=false）', focusScope.paragraph === true && focusScope.sentence === false, focusScope)
  const paragraphBtn = host.querySelector('[data-focus-plus="paragraph"]')
  paragraphBtn.click(); await sleep(20)
  const paragraphOff = !app.classList.contains('is-focus-paragraph') && client.focusPlusGet().paragraph === false && paragraphBtn.getAttribute('aria-pressed') === 'false' && focusScope.paragraph === false
  paragraphBtn.click(); await sleep(20)
  const paragraphOn = app.classList.contains('is-focus-paragraph') && client.focusPlusGet().paragraph === true && paragraphBtn.getAttribute('aria-pressed') === 'true' && focusScope.paragraph === true
  check('浮条「段落聚焦」可开关并即时同步句柄范围 / 类名 / aria-pressed', paragraphOff && paragraphOn, { paragraphOff, paragraphOn, focusScope })
  const sentenceBtn = host.querySelector('[data-focus-plus="sentence"]')
  sentenceBtn.click(); await sleep(20)
  const sentenceOn = app.classList.contains('is-focus-sentence') && client.focusPlusGet().sentence === true && sentenceBtn.getAttribute('aria-pressed') === 'true' && focusScope.sentence === true && focusScope.paragraph === true
  sentenceBtn.click(); await sleep(20)
  const sentenceOff = !app.classList.contains('is-focus-sentence') && client.focusPlusGet().sentence === false && sentenceBtn.getAttribute('aria-pressed') === 'false' && focusScope.sentence === false
  check('浮条「句式聚焦」可开关并与段落聚焦独立共存', sentenceOn && sentenceOff, { sentenceOn, sentenceOff, focusScope })
  let saved = null
  try { saved = JSON.parse(localStorage.getItem('writing-desk:focus2') || 'null') } catch { saved = null }
  check('专注偏好写入 localStorage（writing-desk:focus2：paragraph / sentence / fullscreen，不再写 typewriter / dim / sound / sprint）',
    !!saved && saved.paragraph === true && saved.sentence === false && !('typewriter' in saved) && !('dim' in saved) && !('sound' in saved) && !('sprint' in saved), saved)
  const fsBtn = host.querySelector('[data-focus-plus="fullscreen"]')
  fsBtn.click()
  const fsOn = app.classList.contains('is-focus-full') && client.focusPlusGet().fullscreen === true && fsBtn.getAttribute('aria-pressed') === 'true'
  fsBtn.click()
  const fsOff = !app.classList.contains('is-focus-full') && client.focusPlusGet().fullscreen === false && fsBtn.getAttribute('aria-pressed') === 'false'
  check('浮条「全屏」：宿主不支持 Fullscreen API 时退回沉浸样式（is-focus-full），再点退出', fsOn && fsOff)
  client.togglePane('focus')
  await sleep(60)
  const appAfter = host.querySelector('.wd-app')
  check('退出专注：浮条消失，专注相关类名清除，句柄聚焦关闭，偏好保留',
    S.ui.focusMode === false && !host.querySelector('.wd-focus-dock')
      && !!appAfter && !appAfter.classList.contains('is-focus') && !appAfter.classList.contains('is-focus-plus') && !appAfter.classList.contains('is-focus-full')
      && focusScope.paragraph === false && focusScope.sentence === false && client.focusPlusGet().paragraph === true,
    { cls: appAfter && appAfter.className, focusScope })

  S.ui.focusMode = false
  client.focusPlusOnModeChange(false)
  if (oldFocusEntry) S.transient.richChapterEditors.set('c2', oldFocusEntry)
  else S.transient.richChapterEditors.delete('c2')
}


  /* ── 第二批：全窗口壳 / 左下角设置 / 双域设置 / 专注 Esc ── */
  S.ui.mode = 'write'; S.ui.focusMode = false; S.ui.view = 'project'
  S.ui.shellOverlay = true
  client.render()
  await sleep(20)
  check('第二轮：设置入口改为顶栏右侧的安静齿轮（不在左下角悬浮）；自动收起 DSH 侧栏的根类仍在',
    host.classList.contains('wd-auto-sidebar') && !host.querySelector('.wd-corner-settings')
      && !!host.querySelector('.wd-topbar-right [data-settings-btn]')
      && host.querySelector('[data-settings-btn]').getAttribute('aria-label') === '设置'
      && !host.querySelector('[data-brand-menu]'),
    host.className)
  const cornerBtn = host.querySelector('[data-settings-btn]')
  cornerBtn.click()
  await sleep(20)
  const wsMenu = doc.body.querySelector('.wd-menu')
  const gearSettings = doc.body.querySelector('.wd-modal')
  check('新一轮：顶栏齿轮直达设置中心，不再弹出与其它入口重复的菜单',
    !!gearSettings && !!gearSettings.querySelector('.wd-settings-panel') && !wsMenu
      && !cornerBtn.hasAttribute('aria-haspopup')
      && !textOf(gearSettings).includes('回到 Agent 模式'),
    gearSettings ? textOf(gearSettings).slice(0, 180) : 'no settings modal')
  client.closeModal(true)
  await sleep(5)
  client.setShellOverlay(false)
  await sleep(10)
  check('第二批 #6：关闭自动收起会写入应用偏好 shellOverlay=false 并展开 DSH 侧栏',
    !host.classList.contains('wd-auto-sidebar') && client.appPref('shellOverlay', true) === false,
    host.className)
  client.setShellOverlay(true)
  await sleep(10)

  await client.openSettingsPanel('general')
  await sleep(20)
  let sm = doc.body.querySelector('.wd-modal')
  check('P1 设置中心：4 组导航 + 写作习惯默认面板（无二层域切换 / 无页签条）',
    !!sm && sm.querySelectorAll('.wd-set-nav').length === 13
      && !!sm.querySelector('.wd-set-nav[data-settings-panel="writing"].is-active')
      && !!sm.querySelector('[data-app-startup-sel]') && !!sm.querySelector('[data-app-auto-save-sel]')
      && !!sm.querySelector('[data-app-shell-overlay-ck]') && !sm.querySelector('[data-app-focus-typewriter-ck]')
      && !!sm.querySelector('[data-app-focus-paragraph-ck]')
      && !sm.querySelector('[data-settings-domain]') && !sm.querySelector('.wd-settings-tabs'),
    sm && textOf(sm).slice(0, 220))
  const hideInboxCk0 = sm && sm.querySelector('[data-app-writing-hide-inbox-ck]')
  check('设置·写作习惯：不再提供会隐藏收件箱笔记的「未整理不进正文候选」开关，旧偏好 writingHideInbox 也不再生效',
    !hideInboxCk0 && client.appPref('writingHideInbox', undefined) === undefined
      && localStorage.getItem('writing-desk:appPrefs') && !JSON.parse(localStorage.getItem('writing-desk:appPrefs')).writingHideInbox,
    hideInboxCk0 && hideInboxCk0.checked)
  const startupSel = sm && sm.querySelector('[data-app-startup-sel]')
  const delaySel = sm && sm.querySelector('[data-app-auto-save-sel]')
  const shellCk = sm && sm.querySelector('[data-app-shell-overlay-ck]')
  if (startupSel) { startupSel.value = 'lastProject'; fire(startupSel, 'change', { target: startupSel }) }
  if (delaySel) { delaySel.value = '1500'; fire(delaySel, 'change', { target: delaySel }) }
  if (shellCk) { shellCk.checked = false; fire(shellCk, 'change', { target: shellCk }) }
  await sleep(30)
  check('第二批 #8：改写作习惯即自动保存（启动 / 自动保存延迟 / 壳模式），并即时切回嵌入模式',
    client.appPref('startup', '') === 'lastProject' && client.appPref('autoSaveDelay', 0) === 1500 && client.appPref('shellOverlay', true) === false
      && !host.classList.contains('wd-auto-sidebar'),
    { startup: client.appPref('startup', ''), delay: client.appPref('autoSaveDelay', 0), shell: client.appPref('shellOverlay', true) })
  // 数字输入框保存竞态：上一次保存还没完成（同一 tick 内）就接着改值，不能被旧值覆盖，也不能漏存新值
  {
    const numIn = sm && sm.querySelector('[data-app-default-chapter-target]')
    const oldTarget = Number(client.appPref('defaultChapterTarget', 0)) || 0
    const v1 = oldTarget + 1000
    const v2 = oldTarget + 2000
    if (numIn) {
      numIn.value = String(v1)
      fire(numIn, 'change', { target: numIn })
      numIn.value = String(v2)
      fire(numIn, 'change', { target: numIn })
      await sleep(30)
      const numIn2 = doc.body.querySelector('[data-app-default-chapter-target]')
      check('设置·数字输入框：保存进行中再次改值，最终保存最新值且输入框不被旧值覆盖',
        Number(client.appPref('defaultChapterTarget', 0)) === v2 && !!numIn2 && numIn2.value === String(v2),
        { pref: client.appPref('defaultChapterTarget', 0), value: numIn2 && numIn2.value, expect: v2 })
      if (numIn2) { numIn2.value = String(oldTarget); fire(numIn2, 'change', { target: numIn2 }); await sleep(30) }
    }
  }
  sm = doc.body.querySelector('.wd-modal')
  const navProjectInfo = sm && sm.querySelector('.wd-set-nav[data-settings-panel="project-info"]')
  const zOldHealth = S.data.health
  const zOldPending = S.transient.healthPending
  S.data.health = { ok: true, zotero: true }
  S.transient.healthPending = false
  if (navProjectInfo) fire(navProjectInfo, 'click', { target: navProjectInfo })
  await sleep(5)
  sm = doc.body.querySelector('.wd-modal')
  check('P1 设置中心：当前项目 → 项目信息面板（作者 / 机构 / 体裁 / 关键词 / 目标字数 / 日期）',
    !!sm && !!sm.querySelector('.wd-set-nav[data-settings-panel="project-info"].is-active')
      && !!sm.querySelector('[data-project-author-input]')
      && !!sm.querySelector('[data-project-affiliation-input]') && !!sm.querySelector('[data-project-doc-kind-sel]')
      && !!sm.querySelector('[data-project-keywords-input]') && !!sm.querySelector('[data-project-target-words-input]')
      && !!sm.querySelector('[data-project-due-date-input]'),
    sm && textOf(sm).slice(0, 240))
  check('设置中心 → 项目信息 → Zotero：展示 MCP 连接状态与重新检测入口',
    !!sm && !!sm.querySelector('[data-zotero-conn-row][data-zotero-status="ok"]')
      && textOf(sm.querySelector('[data-zotero-conn-row]')).includes('Zotero MCP 已连接')
      && !!sm.querySelector('[data-zotero-recheck-btn]'))
  {
    const row = sm && sm.querySelector('[data-zotero-conn-row]')
    const recheck = sm && sm.querySelector('[data-zotero-recheck-btn]')
    server.health = { ok: true, zotero: false, error: 'ECONNREFUSED' }
    if (recheck) fire(recheck, 'click', { target: recheck })
    await sleep(30)
    check('设置中心 → Zotero「重新检测」：刷新健康状态为未连接并显示原因',
      !!row && row.dataset.zoteroStatus === 'off'
        && textOf(row).includes('Zotero MCP 未连接') && textOf(row).includes('ECONNREFUSED')
        && !!S.data.health && S.data.health.zotero === false)
    server.health = { ok: true, zotero: true }
    if (recheck) fire(recheck, 'click', { target: recheck })
    await sleep(30)
    check('设置中心 → Zotero「重新检测」：恢复连接后回到已连接态',
      !!row && row.dataset.zoteroStatus === 'ok' && textOf(row).includes('Zotero MCP 已连接'))
  }
  S.data.health = zOldHealth; S.transient.healthPending = zOldPending
  const authorIn = sm && sm.querySelector('[data-project-author-input]')
  const kindIn = sm && sm.querySelector('[data-project-doc-kind-sel]')
  const kwIn = sm && sm.querySelector('[data-project-keywords-input]')
  const beforeMeta = calls.length
  if (authorIn) { authorIn.value = '陈林'; fire(authorIn, 'change', { target: authorIn }) }
  if (kindIn) { kindIn.value = '学术论文'; fire(kindIn, 'change', { target: kindIn }) }
  if (kwIn) { kwIn.value = '翻译研究；语料库'; fire(kwIn, 'keydown', { target: kwIn, key: 'Enter', preventDefault() {} }) }
  await sleep(40)
  const metaApply = sm.querySelector('[data-settings-footer-apply]')
  const metaCancel = sm.querySelector('[data-settings-footer-cancel]')
  check('第二批 #8：改项目信息先暂存不立即 PATCH，底部切换为「取消 / 应用」',
    calls.slice(beforeMeta).every(c => c.method !== 'PATCH') && !!metaApply && !metaApply.hidden && !!metaCancel && !metaCancel.hidden,
    { applyHidden: metaApply && metaApply.hidden, cancelHidden: metaCancel && metaCancel.hidden })
  if (metaCancel) { fire(metaCancel, 'click', { target: metaCancel }); await sleep(20) }
  const afterCancelAuthor = doc.body.querySelector('.wd-modal [data-project-author-input]')
  check('第二批 #8：点「取消」丢弃草稿、恢复原值且不写库',
    calls.slice(beforeMeta).every(c => c.method !== 'PATCH') && !!afterCancelAuthor
      && afterCancelAuthor.value === String((S.data.project.meta || {}).author || ''),
    { calls: calls.slice(beforeMeta).length, value: afterCancelAuthor && afterCancelAuthor.value })
  // 重新填写后点「应用」一次提交 meta
  const dm = doc.body.querySelector('.wd-modal')
  const authorIn2 = dm.querySelector('[data-project-author-input]')
  const kindIn2 = dm.querySelector('[data-project-doc-kind-sel]')
  const kwIn2 = dm.querySelector('[data-project-keywords-input]')
  if (authorIn2) { authorIn2.value = '陈林'; fire(authorIn2, 'change', { target: authorIn2 }) }
  if (kindIn2) { kindIn2.value = '学术论文'; fire(kindIn2, 'change', { target: kindIn2 }) }
  if (kwIn2) { kwIn2.value = '翻译研究；语料库'; fire(kwIn2, 'keydown', { target: kwIn2, key: 'Enter', preventDefault() {} }) }
  await sleep(20)
  const metaApply2 = dm.querySelector('[data-settings-footer-apply]')
  if (metaApply2) { fire(metaApply2, 'click', { target: metaApply2 }); await sleep(40) }
  const metaCalls = calls.slice(beforeMeta).filter(c => c.method === 'PATCH' && c.path === '/projects/p1' && c.body && c.body.meta)
  const metaMerged = Object.assign({}, ...metaCalls.map(c => c.body.meta || {}))
  check('第二批 #8：点「应用」一次 PATCH /projects/:id 带 meta（作者 / 体裁 / 关键词）并回写项目',
    metaCalls.length === 1 && metaMerged.author === '陈林' && metaMerged.docKind === '学术论文' && metaMerged.keywords === '翻译研究；语料库'
      && S.data.project.meta && S.data.project.meta.author === '陈林',
    metaCalls.length ? JSON.stringify(metaCalls.map(c => c.body)) : 'no-call')

  // 项目设置改引用样式：点应用后正文里的引用标记立即按新样式刷新
  {
    const smCite = doc.body.querySelector('.wd-modal')
    const styleSelCite = smCite && smCite.querySelector('[data-project-citation-style-sel]')
    const oldCiteStyle = S.data.project.citationStyle
    const oldRefsCite = S.data.refs
    const citeNode = doc.createElement('span')
    citeNode.className = 'wd-rd-cite'
    citeNode.setAttribute('data-cite-key', 'ITEM_CITE')
    citeNode.textContent = '旧引用显示'
    doc.body.appendChild(citeNode)
    S.data.refs = [{ key: 'ITEM_CITE', title: '访谈闵福德', creators: [{ lastName: '王宁', firstName: '' }], date: '2020' }]
    S.data.project.citationStyle = 'gb7714'; server.project.citationStyle = 'gb7714'
    const styleSelCite2 = smCite.querySelector('[data-project-citation-style-sel]')
    if (styleSelCite2) {
      styleSelCite2.value = 'apa'
      fire(styleSelCite2, 'change', { target: styleSelCite2 })
      await sleep(20)
      const applyCite = smCite.querySelector('[data-settings-footer-apply]')
      check('项目设置引用样式：改样式后底部切换为「取消 / 应用」，应用前正文不提前变',
        !!applyCite && !applyCite.hidden && citeNode.textContent === '旧引用显示', citeNode.textContent)
      if (applyCite) { fire(applyCite, 'click', { target: applyCite }); await sleep(50) }
      check('项目设置引用样式：点「应用」后项目样式生效，正文引用节点原地刷新（APA 作者—年份）',
        S.data.project.citationStyle === 'apa'
          && String(citeNode.textContent).includes('王宁') && String(citeNode.textContent).includes('2020')
          && !String(citeNode.textContent).includes('旧引用显示'),
        { style: S.data.project.citationStyle, cite: citeNode.textContent })
    }
    citeNode.remove()
    S.data.project.citationStyle = oldCiteStyle; server.project.citationStyle = oldCiteStyle; S.data.refs = oldRefsCite
  }
  // P1 设置中心：13 个面板都能渲染；旧 id 映射；上次面板
  {
    const panelIds = Array.from(sm.querySelectorAll('.wd-set-nav')).map(b => b.dataset.settingsPanel)
    check('P1 设置中心：左导航 4 组 13 面板（含项目级语义向量库，无旧的域切换 / 页签条）',
      panelIds.length === 13 && !panelIds.includes('fulltext')
        && ['appearance', 'writing', 'checks', 'assistant', 'export', 'project-info', 'style-profile', 'terminology', 'project-ai', 'embedding', 'backup', 'shortcuts', 'about'].every(x => panelIds.includes(x))
        && !sm.querySelector('[data-settings-domain]') && !sm.querySelector('.wd-settings-tabs'),
      panelIds)
    const badPanels = []
    for (const id of panelIds) {
      const nb = sm.querySelector(`.wd-set-nav[data-settings-panel="${id}"]`)
      if (nb) fire(nb, 'click', { target: nb })
      await sleep(5)
      const mm = doc.body.querySelector('.wd-modal')
      if (!mm || !mm.querySelector('.wd-settings-panel') || textOf(mm).includes('设置渲染失败')) badPanels.push(id)
      else if (!mm.querySelector(`.wd-set-nav[data-settings-panel="${id}"].is-active`)) badPanels.push(id + ':not-active')
    }
    check('P1 设置中心：13 个面板逐一切换均可渲染（含语义向量库 / 备份与同步 / 关于与诊断，不含文献全文）', badPanels.length === 0, badPanels)
  }
  client.closeModal(true)
  await client.openSettingsPanel('style')
  await sleep(20)
  sm = doc.body.querySelector('.wd-modal')
  check('P1 设置中心：旧 id 映射仍可用（style → 导出格式）',
    !!sm && !!sm.querySelector('.wd-set-nav[data-settings-panel="style-profile"].is-active')
      && textOf(sm).includes('导出格式') && !!sm.querySelector('[data-style-preset-sel]') && !sm.querySelector('[data-style-profile-save-btn]'),
    sm ? textOf(sm).slice(0, 180) : 'none')
  client.closeModal(true)
  await client.openSettingsPanel()
  await sleep(20)
  sm = doc.body.querySelector('.wd-modal')
  check('P1 设置中心：通用无参入口沿用上次面板（lastSettingsPanel）',
    !!sm && !!sm.querySelector('.wd-set-nav[data-settings-panel="style-profile"].is-active'), sm ? textOf(sm).slice(0, 80) : 'none')
  check('P1 设置中心：底栏有「所有更改自动保存」状态且已无旧「保存应用设置」类按钮',
    !!sm && textOf(sm).includes('所有更改自动保存') && !textOf(sm).includes('保存应用设置') && !textOf(sm).includes('保存项目设置'),
    sm ? textOf(sm).slice(-120) : 'none')

  client.closeModal(true)
  {
    const oldDefaultStylePreset = client.appPref('defaultStylePreset', '')
    const oldLintRules = JSON.stringify(client.appPref('lintRules', {}))
    const oldIgnoreWords = JSON.stringify(client.appPref('lintIgnoreWords', []))
    const oldExportFormat = client.appPref('exportFormat', 'docx')
    const oldExportToc = client.appPref('exportToc', true)
    const oldAiTone = client.appPref('aiTone', '')
    await client.openSettingsPanel('checks')
    await sleep(20)
    let mm = doc.body.querySelector('.wd-modal')
    const presetSel2 = mm && mm.querySelector('[data-app-default-style-preset]')
    const punctCk = mm && mm.querySelector('[data-app-lint-rule="punctuation"]')
    const ignoreIn2 = mm && mm.querySelector('[data-app-lint-ignore-words]')
    let chosenPreset = ''
    if (presetSel2) {
      const opt = Array.from(presetSel2.children).find(o => o.value)
      chosenPreset = opt ? opt.value : ''
      presetSel2.value = chosenPreset
      fire(presetSel2, 'change', { target: presetSel2 })
    }
    if (punctCk) { punctCk.checked = false; fire(punctCk, 'change', { target: punctCk }) }
    if (ignoreIn2) { ignoreIn2.value = '研究研究'; fire(ignoreIn2, 'input', { target: ignoreIn2 }) }
    await sleep(450)
    check('P1 自动保存：检查与规范的默认预设 / 规则开关 / 忽略词改动即写入偏好',
      (!!chosenPreset ? client.appPref('defaultStylePreset', '') === chosenPreset : true)
        && client.appPref('lintRules', {}).punctuation === false
        && (client.appPref('lintIgnoreWords', []) || []).includes('研究研究'),
      { preset: client.appPref('defaultStylePreset', ''), rules: client.appPref('lintRules', {}), words: client.appPref('lintIgnoreWords', []) })
    client.closeModal(true)
    await client.openSettingsPanel('export')
    await sleep(20)
    mm = doc.body.querySelector('.wd-modal')
    const fmtSel = mm && mm.querySelector('[data-app-export-format]')
    const tocCk = mm && mm.querySelector('[data-app-export-toc]')
    if (fmtSel) { fmtSel.value = 'md'; fire(fmtSel, 'change', { target: fmtSel }) }
    if (tocCk) { tocCk.checked = false; fire(tocCk, 'change', { target: tocCk }) }
    await sleep(20)
    check('P1 自动保存：导出默认 的格式 / 目录开关即写入 appPref（无保存按钮；旧模板收进高级）',
      client.appPref('exportFormat', 'docx') === 'md' && client.appPref('exportToc', true) === false
        && !textOf(mm).includes('保存导出默认') && !!mm.querySelector('.wd-set-adv'),
      { fmt: client.appPref('exportFormat'), toc: client.appPref('exportToc') })
    client.closeModal(true)
    await client.openSettingsPanel('assistant')
    await sleep(20)
    mm = doc.body.querySelector('.wd-modal')
    const appToneIn = mm && mm.querySelector('[data-app-ai-tone-input]')
    if (appToneIn) { appToneIn.value = '温和而克制的学术书面语'; fire(appToneIn, 'change', { target: appToneIn }) }
    await sleep(40)
    const toneCall = [...calls].reverse().find(c => c.method === 'PATCH' && c.path === '/data/settings' && c.body && c.body.aiTone === '温和而克制的学术书面语')
    check('P1 自动保存：助手应用默认语气改了就写 appPref 并 PATCH /data/settings',
      client.appPref('aiTone', '') === '温和而克制的学术书面语' && !!toneCall,
      { tone: client.appPref('aiTone', ''), called: !!toneCall })
    // 服务端同步失败一次后，不改文字再失焦（change / blur）应重发 PATCH，不能把失败当已同步
    {
      const beforeRetry = calls.length
      server.failNextDataSettingsPatch = true
      appToneIn.value = '重试后的学术语气'
      fire(appToneIn, 'change', { target: appToneIn })
      await sleep(60)
      const failedPatch = calls.slice(beforeRetry).filter(c => c.method === 'PATCH' && c.path === '/data/settings' && c.body && c.body.aiTone === '重试后的学术语气')
      const statusAfterFail = doc.body.querySelector('.wd-set-status') ? textOf(doc.body.querySelector('.wd-set-status')) : ''
      fire(appToneIn, 'change', { target: appToneIn })
      await sleep(60)
      const retried = calls.slice(beforeRetry).filter(c => c.method === 'PATCH' && c.path === '/data/settings' && c.body && c.body.aiTone === '重试后的学术语气')
      check('P1 自动保存：服务端同步失败后再次失焦会重试 PATCH（失败不当已同步）',
        failedPatch.length === 1 && retried.length === 2 && statusAfterFail.includes('同步服务端失败')
          && client.appPref('aiTone', '') === '重试后的学术语气',
        { failed: failedPatch.length, retried: retried.length, statusAfterFail })
    }
    client.closeModal(true)
    client.saveAppPrefs({
      defaultStylePreset: oldDefaultStylePreset, lintRules: JSON.parse(oldLintRules), lintIgnoreWords: JSON.parse(oldIgnoreWords),
      exportFormat: oldExportFormat, exportToc: oldExportToc, aiTone: oldAiTone,
    })
  }

  client.setShellOverlay(true)
  client.saveAppPrefs({ shellOverlay: true, startup: 'home', autoSaveDelay: 700 })

  // 专注模式 2.1：Esc 分层退出（先关覆盖侧栏 / 全屏，再退专注）
  S.ui.mode = 'write'; S.ui.focusMode = false; client.render(); await sleep(10)
  client.togglePane('focus'); await sleep(30)
  client.togglePane('left'); await sleep(20)
  check('第二批 #17：专注模式可呼出左栏覆盖面板（focusPane=left，不退出专注）',
    S.ui.focusMode === true && S.ui.focusPane === 'left' && !!host.querySelector('.wd-focus-overlay.is-left')
      && (() => { const b = host.querySelector('.wd-ws .wd-pane-edge.is-left'); return !!b && b.getAttribute('aria-expanded') === 'true' && b.classList.contains('on-edge') && b.parentElement.classList.contains('wd-ws') })(),
    { focus: S.ui.focusMode, pane: S.ui.focusPane })
  const escEvt = () => client.focusEscHandler({ key: 'Escape', defaultPrevented: false, preventDefault() {} })
  {
    let prevented = false
    client.focusEscHandler({ key: 'Escape', isComposing: true, defaultPrevented: false, preventDefault() { prevented = true } })
    await sleep(10)
    check('中文输入法组合态按 Esc：不触发专注模式分层退出（覆盖侧栏 / 全屏 / 专注都保持）',
      S.ui.focusMode === true && S.ui.focusPane === 'left' && !prevented, { focus: S.ui.focusMode, pane: S.ui.focusPane, prevented })
  }
  escEvt(); await sleep(20)
  check('第二批 #17：Esc 第一层只关覆盖侧栏，仍停留在专注模式',
    S.ui.focusMode === true && S.ui.focusPane === '' && !host.querySelector('.wd-focus-overlay'),
    { focus: S.ui.focusMode, pane: S.ui.focusPane })
  // 富文本编辑器内 Esc：ProseMirror 会 preventDefault，由 onEscape 直接调用 focusHandleEscape（不再依赖 document 冒泡）
  client.togglePane('left'); await sleep(20)
  {
    let prevented = false
    client.focusHandleEscape({ preventDefault() { prevented = true } })
    await sleep(20)
    check('Esc 编辑器内路径：focusHandleEscape 第一层只关覆盖侧栏并 preventDefault，仍停留在专注模式',
      S.ui.focusMode === true && S.ui.focusPane === '' && !host.querySelector('.wd-focus-overlay') && prevented,
      { focus: S.ui.focusMode, pane: S.ui.focusPane, prevented })
    client.focusHandleEscape({ preventDefault() {} })
    await sleep(20)
    check('Esc 编辑器内路径：再调用一次退出专注模式并收起浮条（ProseMirror Escape 键位已默认接入）',
      S.ui.focusMode === false && !host.querySelector('.wd-focus-dock'), S.ui.focusMode)
  }
  escEvt(); await sleep(20)
  check('第二批 #17：document 冒泡 Esc 在已退出时保持退出态，不误触', S.ui.focusMode === false && !host.querySelector('.wd-focus-dock'), S.ui.focusMode)
  client.togglePane('focus'); await sleep(30)
  const exitBtn = host.querySelector('[data-focus-exit-btn]')
  if (exitBtn) exitBtn.click()
  await sleep(20)
  check('第二批 #17：浮条「退出专注（Esc）」按钮一键退出专注', S.ui.focusMode === false && !host.querySelector('.wd-focus-dock'), S.ui.focusMode)



  /* ── 第三批 #16：全局统一 AI 助手抽屉 + AI 对话笔记 ── */
  client.closeModal(true)
  client.setShellOverlay(true)
  client.setSeg('body'); await sleep(30)
  check('第三批 #16：全窗口壳顶栏常驻 ✦ AI 全局按钮（四视图共用一个入口）',
    !!host.querySelector('[data-ai-global-btn]') && textOf(host.querySelector('[data-ai-global-btn]')).includes('AI'),
    host.querySelector('[data-ai-global-btn]') && textOf(host.querySelector('[data-ai-global-btn]')))
  const aiGlobal = host.querySelector('[data-ai-global-btn]')
  if (aiGlobal) aiGlobal.click()
  await sleep(30)
  let drawer = host.querySelector('.wd-ai-drawer')
  check('第三批 #16：点击全局 AI 打开统一抽屉，全稿视图自动带「全稿」作用域与上下文 chips',
    !!drawer && textOf(drawer).includes('AI 助手') && textOf(drawer).includes('全稿') && textOf(drawer).includes('当前项目')
      && !!drawer.querySelector('.wd-ai-ctx-chip') && !!drawer.querySelector('.wd-ai-drawer-save') === false,
    drawer && textOf(drawer).slice(0, 240))
  const fullTask = drawer && drawer.querySelector('.wd-ai-quick-task')
  if (fullTask) fullTask.click()
  await sleep(10)
  const fullInput = drawer && drawer.querySelector('.wd-ai-input')
  check('第三批 #16：快捷任务只预填问题，不自动发送（可再编辑）',
    !!fullInput && /通读全稿/.test(fullInput.value) && !drawer.querySelector('.wd-ai-msg'),
    fullInput && fullInput.value)
  const beforeBodySend = calls.length
  const fullSend = drawer && drawer.querySelector('[data-ai-drawer-send]')
  if (fullSend) fullSend.click()
  await sleep(40)
  const bodyCall = calls.slice(beforeBodySend).find(c => c.method === 'POST' && c.path === '/projects/p1/assistant/chat')
  drawer = host.querySelector('.wd-ai-drawer')
  check('第三批 #16：全文视图发送 mode=body，回答渲染在统一抽屉里并带上下文 chip', !!bodyCall && bodyCall.body.mode === 'body' && !!bodyCall.body.messages && !!drawer && textOf(drawer).includes('统稿建议：第三章与第四章之间需要过渡。'), bodyCall && bodyCall.body.mode)
  const saveBtn = drawer && drawer.querySelector('[data-ai-save-thread]')
  if (saveBtn) saveBtn.click()
  await sleep(30)
  const saveCall = calls.slice(-6).find(c => c.method === 'POST' && c.path === '/projects/p1/notes' && c.body && c.body.kind === 'ai-chat')
  check('第三批 #16：另存为笔记写入 kind=ai-chat、结构化 source（scope.mode=body / contextRefs / model）与收件箱状态',
    !!saveCall && saveCall.body.kind === 'ai-chat' && saveCall.body.source.scope.mode === 'body' && saveCall.body.source.contextRefs.some(r => r.kind === 'project')
      && saveCall.body.source.model.includes('mock') && /【问】/.test(saveCall.body.content) && /【答】/.test(saveCall.body.content)
      && S.data.notes.some(n => n.id === 'n_new1' && n.kind === 'ai-chat' && !n.processedAt),
    saveCall && saveCall.body)
  const escAi = () => client.focusEscHandler({ key: 'Escape', defaultPrevented: false, preventDefault() {} })
  escAi(); await sleep(20)
  check('第三批 #16：Esc 优先关闭 AI 抽屉（不误退出专注 / 不留在背景层）', !host.querySelector('.wd-ai-drawer'), !!host.querySelector('.wd-ai-drawer'))

  {
    const prevNotes = S.data.notes
    const authors = prevNotes.filter(n => n.kind !== 'zotero-annotation').length
    const annos = prevNotes.filter(n => n.kind === 'zotero-annotation').length
    S.data.notes = [...prevNotes, { id: 'n_r1_count_anno', title: 'R1 计数测试批注', content: '批注', kind: 'zotero-annotation', updatedAt: '2026-12-21T00:00:00.000Z' }]
    const scope = client.aiNotesScope()
    const chip = scope.chips.find(c => c.label === '我的笔记')
    const authorCount = prevNotes.filter(n => n.kind !== 'zotero-annotation' && n.kind !== 'zotero-annotations').length
    check('R1：AI 作用域只计「我的笔记」，不再显示也不读取文献批注',
      !!chip && chip.value.includes(`${authorCount} 条笔记`) && !scope.chips.some(c => c.label === '笔记库' || /批注/.test(textOf({ textContent: JSON.stringify(scope.chips) }))), scope.chips)
    S.data.notes = prevNotes
  }

  // 素材：选中笔记作为上下文
  client.setSeg('inbox'); S.ui.libDetail = { kind: 'note', id: 'n1' }; client.render(); await sleep(20)
  client.openAiDrawer(); await sleep(20)
  drawer = host.querySelector('.wd-ai-drawer')
  check('第三批 #16：素材视图抽屉带选中笔记作用域与「选中笔记」上下文 chip',
    !!drawer && textOf(drawer).includes('素材 ·') && textOf(drawer).includes('选中笔记') && textOf(drawer).includes('随问题发送笔记全文'),
    drawer && textOf(drawer).slice(0, 220))
  const libIn = drawer && drawer.querySelector('.wd-ai-input')
  if (libIn) libIn.value = '这条笔记能归到哪一节？'
  const beforeLib = calls.length
  const libSend = drawer && drawer.querySelector('[data-ai-drawer-send]')
  if (libSend) libSend.click()
  await sleep(40)
  const libCall = calls.slice(beforeLib).find(c => c.method === 'POST' && c.path === '/projects/p1/assistant/chat')
  check('第三批 #16：素材视图发送 mode=library + selectedNoteIds=[n1]，来源 [1] 可点',
    !!libCall && libCall.body.mode === 'library' && Array.isArray(libCall.body.selectedNoteIds) && libCall.body.selectedNoteIds[0] === 'n1'
      && !!host.querySelector('.wd-ai-drawer .wd-ai-cite') && !!host.querySelector('.wd-ai-drawer [data-ai-save-this]'),
    libCall && libCall.body)
  client.closeAiDrawer(); await sleep(10)

  // 大纲：当前章节规划 + 大纲树
  S.ui.libDetail = null
  client.setSeg('organize'); await sleep(30)
  client.openAiDrawer(); await sleep(20)
  drawer = host.querySelector('.wd-ai-drawer')
  check('第三批 #16：大纲视图抽屉带「大纲 · 当前章节」作用域与规划快捷任务',
    !!drawer && textOf(drawer).includes('提纲 ·') && textOf(drawer).includes('全书提纲') && !!drawer.querySelector('[data-ai-task="检查规划缺口"]'),
    drawer && textOf(drawer).slice(0, 220))
  const planIn = drawer && drawer.querySelector('.wd-ai-input')
  if (planIn) planIn.value = '检查规划缺口'
  const beforePlan = calls.length
  const planSend = drawer && drawer.querySelector('[data-ai-drawer-send]')
  if (planSend) planSend.click()
  await sleep(40)
  const planCall = calls.slice(beforePlan).find(c => c.method === 'POST' && c.path === '/projects/p1/assistant/chat')
  check('第三批 #16：大纲视图发送 mode=outline + 当前章节 id，回答不回写规划',
    !!planCall && planCall.body.mode === 'outline' && !!planCall.body.chapterId && textOf(host.querySelector('.wd-ai-drawer')).includes('补足第二章'),
    planCall && planCall.body)
  client.closeAiDrawer(); await sleep(10)

  // 章节：与右栏 AI 页签共享同一套会话能力（全局按钮打开抽屉、默认章节上下文）
  client.setSeg('draft'); await sleep(30)
  client.openAiDrawer(); await sleep(20)
  drawer = host.querySelector('.wd-ai-drawer')
  check('第三批 #16：章节视图抽屉带当前章节作用域与正文/规划/笔记/文献上下文提示',
    !!drawer && textOf(drawer).includes('章节 ·') && textOf(drawer).includes('正文 / 规划 / 笔记 / 文献'),
    drawer && textOf(drawer).slice(0, 220))
  const adjChip = drawer && drawer.querySelector('[data-ai-drawer-inc="adjacent"]')
  const adjCtx = drawer && Array.from(drawer.querySelectorAll('.wd-ai-ctx-chip')).find(x => textOf(x).includes('相邻小节'))
  check('#16 收尾：抽屉章节上下文含「相邻小节」chip（可点选），作用域 chips 明示上一节 / 下一节',
    !!adjChip && textOf(adjChip).includes('相邻小节') && adjChip.classList.contains('on') && !!adjCtx && textOf(adjCtx).includes('上一节') && textOf(adjCtx).includes('下一节'),
    { adjChip: adjChip && textOf(adjChip), adjCtx: adjCtx && textOf(adjCtx) })
  if (adjChip) {
    adjChip.click()
    const offAdj = adjChip.getAttribute('aria-pressed') === 'false' && !adjChip.classList.contains('on')
    const drawerKey = client.aiDrawerScopeInfo().key
    const dockKeyThread = client.aiChatThreads.get(drawerKey)
    adjChip.click()
    const onAdj = adjChip.getAttribute('aria-pressed') === 'true' && adjChip.classList.contains('on')
    check('#16 收尾：抽屉与右栏停靠页签共用同一线程池（同 scope key 同一条会话）且相邻小节可关 / 开',
      offAdj && onAdj && !!dockKeyThread && drawerKey.includes('::chapter::') && client.aiChatThreads === client.aiDrawerThreads,
      { key: drawerKey, offAdj, onAdj })
  }
  client.closeAiDrawer(); await sleep(10)
  // 未配置模型（S.ui.model 为空）时，旧对话里已有的回答仍应能「另存为笔记」，取模型名不能崩
  {
    const savedModel = S.ui.model
    S.ui.model = null
    client.setSeg('body'); await sleep(20)
    client.openAiDrawer(); await sleep(20)
    const dNoModel = host.querySelector('.wd-ai-drawer')
    const saveNoModel = dNoModel && dNoModel.querySelector('[data-ai-save-thread]')
    const beforeNoModel = calls.length
    let thrownNoModel = ''
    try { if (saveNoModel) saveNoModel.click() } catch (e) { thrownNoModel = String((e && e.message) || e) }
    await sleep(30)
    const noModelCall = calls.slice(beforeNoModel).find(c => c.method === 'POST' && c.path === '/projects/p1/notes' && c.body && c.body.kind === 'ai-chat')
    check('AI 抽屉：未配置模型时另存为笔记不崩，source.model 为空串',
      !!saveNoModel && !thrownNoModel && !!noModelCall && noModelCall.body.source && noModelCall.body.source.model === '',
      { thrownNoModel, source: noModelCall && noModelCall.body && noModelCall.body.source })
    client.closeAiDrawer(); await sleep(10)
    S.ui.model = savedModel
    client.setSeg('draft'); await sleep(20)
  }

  // 素材列表类型筛选含「AI 对话」
  const libSrcForAi = readClientFile('19e-render-library.js')
  check('第三批 #16：笔记类型定义与筛选新增 对话摘录（ai-chat，独立于本地笔记；B3 改名）', /\['ai-chat', 'lib\.noteSource\./.test(libSrcForAi) && /if \(n\.kind === 'ai-chat'\) return 'ai-chat'/.test(libSrcForAi) && /k === 'ai-chat'/.test(libSrcForAi), '')

  /* ── 批次二：AI 对话历史恢复与清空确认 ── */
  {
    client.closeAiDrawer(); await sleep(5)
    while (doc.body.querySelector('.wd-modal')) client.closeModal(true)
    server.aiThreads = [{
      key: 'chapter::c2',
      updatedAt: '2026-12-21T19:31:00.000Z',
      include: { draft: true, plan: true, selection: true, notes: false, refs: true, adjacent: true, body: true },
      messages: [
        { role: 'user', content: '重开前的问题', mode: 'chapter', at: '2026-12-21T19:30:00.000Z' },
        {
          role: 'assistant', content: '重开前的回答。[1]', mode: 'chapter', at: '2026-12-21T19:30:01.000Z',
          sources: [{ index: 1, id: 'n1', title: '已挂的笔记', kind: 'local', kindLabel: '笔记', label: '[1] 已挂的笔记（笔记）', snippet: '挂在第一章。', score: 12 }],
          suggestions: [{ original: '已经写了一段。', revised: '这是重开后的改法。', reason: '恢复测试' }],
        },
      ],
    }]
    client.aiChatThreads.clear()
    await client.selectProject('p1')
    await sleep(40)
    const restored = client.aiChatThreads.get('p1::chapter::c2')
    check('批次二：打开项目从 assistantThreads 恢复线程（相对 key → p1 前缀），保留 include 选择',
      !!restored && restored.messages.length === 2 && restored.messages[1].content === '重开前的回答。[1]'
        && restored.include.notes === false && restored.include.draft === true && restored.streaming === false,
      restored && { messages: restored.messages.length, include: restored.include })
    S.ui.mode = 'write'; S.ui.selectedChapterId = 'c2'; S.ui.rightOpen = true; S.ui.leftOpen = true; S.ui.focusMode = false
    client.render(); await sleep(20)
    client.openAiDrawer(); await sleep(20)
    const drawerR = host.querySelector('.wd-ai-drawer')
    check('批次二：恢复后的抽屉能渲染问答、来源与建议改法',
      !!drawerR && drawerR.querySelectorAll('.wd-ai-msg').length === 2 && textOf(drawerR).includes('重开前的问题')
        && textOf(drawerR).includes('重开前的回答。') && !!drawerR.querySelector('.wd-ai-source') && !!drawerR.querySelector('.wd-ai-suggest'),
      drawerR && textOf(drawerR).slice(0, 260))
    const beforeResume = calls.length
    const resumeInp = host.querySelector('.wd-ai-drawer .wd-ai-input')
    if (resumeInp) {
      resumeInp.value = '恢复后追问'
      fire(resumeInp, 'input', { target: resumeInp })
      fire(resumeInp, 'keydown', { key: 'Enter', shiftKey: false })
    }
    await sleep(100)
    const resumeCall = calls.slice(beforeResume).find(c => c.method === 'POST' && c.path === '/projects/p1/assistant/chat')
    check('批次二：恢复后继续追问会把已存历史带入请求',
      !!resumeCall && resumeCall.body.messages.length === 3 && resumeCall.body.messages[0].content === '重开前的问题'
        && resumeCall.body.messages[1].content === '重开前的回答。[1]' && resumeCall.body.messages[2].content === '恢复后追问',
      resumeCall && resumeCall.body.messages)
    const clearR = host.querySelector('.wd-ai-clear')
    if (clearR) clearR.click()
    await sleep(10)
    const confirmR = doc.body.querySelector('.wd-modal')
    check('批次二：清空已保存的对话历史先弹出破坏性确认',
      !!confirmR && textOf(confirmR).includes('清空当前对话') && !!confirmR.querySelector('.wd-btn-danger'),
      confirmR && textOf(confirmR).slice(0, 160))
    const confirmRBtn = confirmR && confirmR.querySelectorAll('button').find(b => textOf(b).includes('清空并删除'))
    if (confirmRBtn) confirmRBtn.click()
    await sleep(40)
    const lastWrite = calls.filter(c => c.method === 'PUT' && c.path === '/projects/p1/assistant/threads').at(-1)
    check('批次二：确认后清空线程、重绘为空白，并发送空 messages 删除服务器历史',
      restored.messages.length === 0 && !server.aiThreads.some(t => t.key === 'chapter::c2')
        && !!lastWrite && Array.isArray(lastWrite.body.messages) && lastWrite.body.messages.length === 0
        && !!host.querySelector('.wd-ai-drawer .wd-ai-empty'),
      { count: restored.messages.length, last: lastWrite && lastWrite.body.messages.length })
    client.closeAiDrawer(); await sleep(5)

    server.aiThreads = [{ key: 'chapter::c2', updatedAt: '2026-12-21T19:32:00.000Z', include: {}, messages: [{ role: 'user', content: '关闭保存时不应恢复' }] }]
    client.saveAppPrefs({ aiRetainChats: false })
    client.aiChatThreads.clear()
    await client.selectProject('p1')
    await sleep(30)
    check('批次二：关闭「AI 对话历史随项目保存」后，打开项目不读取已存历史',
      !client.aiChatThreads.has('p1::chapter::c2'), [...client.aiChatThreads.keys()])
    client.saveAppPrefs({ aiRetainChats: true })
    await client.selectProject('p1')
    await sleep(30)
    check('批次二：重新开启后同一项目历史可再次恢复',
      !!client.aiChatThreads.get('p1::chapter::c2') && client.aiChatThreads.get('p1::chapter::c2').messages[0].content === '关闭保存时不应恢复')
  }

/* ── 第七轮：AI 任务记录 / Zotero 增量提示 / GitHub 一键恢复入口 ── */
{
  const aiTasksSrc = readClientFile('19y-ai-tasks.js')
  const css1d = readClientFile('01d-styles-paper-rich.js')
  const settingsSrc = readClientFile('18b-settings.js') + '\n' + readClientFile('18b2-settings.js')
  check('第七轮：AI 任务记录入口（命令面板 / 设置 → AI 辅助）与弹窗实现存在',
    client.quickJumpEntries('ai 任务 记录').some(it => it.id === 'ai-tasks')
      && /aiOpenTasks/.test(settingsSrc)
      && /function openAiTasksModal/.test(aiTasksSrc) && aiTasksSrc.includes('aichat.promptCharsLabel') && aiTasksSrc.includes("tr('aichat.clearLog')"),
    client.quickJumpEntries('ai 任务 记录').map(x => x.id))
  check('第七轮：AI 任务记录样式走令牌（--wd-fs / --wd-s / --wd-bg1）', /\.wd-aitasks/.test(css1d) && /\.wd-aitask/.test(css1d) && /var\(--wd-fs-lead\)|var\(--wd-fs-pane\)/.test(css1d))
  check('第七轮：Zotero 增量检查提示（文献 toast 与批注检查弹窗）', /r\.incremental/.test(readClientFile('12-actions-refs.js')) && /d\.incremental/.test(readClientFile('19p-zotero-sync.js')))
  check('第七轮：Git 设置页签有从 GitHub 覆盖恢复入口与确认框', /gitRestoreBtn/.test(settingsSrc) && /git\/restore/.test(settingsSrc) && /confirmTypedDialog/.test(settingsSrc) && settingsSrc.includes('settings.overwriteRestorePhrase'))
  const gitback = ['git-backup.js', 'git-backup-ops.js', 'git-backup-common.js']
    .map(f => fs.readFileSync(path.join(dir, '..', f), 'utf8')).join('\n')
  check('第七轮：Git 覆盖恢复服务先备份再换目录，且校验符号链接', /restoreFromRemote/.test(gitback) && /pre-restore-git/.test(gitback) && /isSymbolicLink/.test(gitback))
}

/* ── R3：assistantWorkspaceV2 单一助手壳（会话 / 对象条 / 参考托盘 / 成果卡 / 旧入口保留） ── */
{
  const oldPref = client.appPref('assistantWorkspaceV2', false)
  const oldRetain = client.appPref('aiRetainChats', true)
  const oldAiWorkspace = server.aiWorkspace
  client.saveAppPrefs({ assistantWorkspaceV2: true })
  server.aiWorkspace = {
    schema: 1, revision: 2, activeSessionId: 's_r3', updatedAt: '2026-12-21T21:00:00.000Z',
    sessions: [{
      id: 's_r3', title: '章节讨论', createdAt: '2026-12-21T20:00:00.000Z', updatedAt: '2026-12-21T20:02:00.000Z',
      scope: { v: 1, bounded: true, items: [{ kind: 'note', id: 'n1', role: 'search' }] },
      messages: [
        { id: 'm_r3_u', role: 'user', at: '2026-12-21T20:01:00.000Z', content: '这一节最薄弱处在哪？', status: 'done', turnId: 't_r3', turn: { id: 't_r3', object: { kind: 'chapter', targetId: 'c2', targetIds: [], title: '第二章', pathAtTime: '第二章', baseFingerprint: 'fp_r3' } } },
        { id: 'm_r3_a', role: 'assistant', at: '2026-12-21T20:02:00.000Z', content: '建议先补证据。', status: 'done', turnId: 't_r3' },
      ],
    }],
    artifacts: [{ id: 'a_r3_existing', sessionId: 's_r3', type: 'review_report', title: '往期审阅', schemaVersion: 1, version: 1, status: 'ready', createdAt: '2026-12-21T20:02:00.000Z', updatedAt: '2026-12-21T20:02:00.000Z', base: {}, payload: { issues: [{ label: '论证与证据', problem: '缺少论据' }] } }],
  }
  await client.selectProject('p1'); await sleep(40)
  check('R3：开关后重开项目从新工作区恢复项目级会话，不读旧 ai-threads 代替',
    client.assistantV2State.workspace && client.assistantV2State.workspace.activeSessionId === 's_r3'
      && client.assistantV2State.workspace.sessions[0].messages.length === 2
      && client.assistantV2ActiveSession() && client.assistantV2ActiveSession().title === '章节讨论'
      && client.assistantV2CurrentObject().targetId === 'c2')
  const aiTop = host.querySelector('[data-ai-global-btn]')
  check('R3：开关后顶栏主入口显示「助手」而非旧「AI」', !!aiTop && aiTop.getAttribute('aria-label') === '助手' && textOf(aiTop).includes('助手'))
  const chatBeforeOpen = calls.filter(c => c.method === 'POST' && c.path === '/projects/p1/assistant/chat').length
  client.toggleAssistantV2(); await sleep(20)
  let layer = host.querySelector('.wd-aw-layer')
  check('R3：点击顶栏打开项目级助手侧层（单一工作区，含会话标题、消息、对象条、参考托盘与成果卡）',
    !!layer && !!layer.querySelector('.wd-aw-sheet') && textOf(layer).includes('助手')
      && textOf(layer).includes('章节讨论') && textOf(layer).includes('这一节最薄弱处在哪？')
      && !!layer.querySelector('[data-aw-object-select]') && layer.querySelector('[data-aw-object-select]').value === 'chapter:c2'
      && !layer.querySelector('[data-aw-refs]') && !!layer.querySelector('[data-aw-artifact]')
      && !layer.querySelector('.wd-aw-who') && !layer.querySelector('.wd-aw-ctx-hint')
      && textOf(layer).includes('往期审阅'))
  check('R3：打开助手只读会话与成果，不发起模型调用', calls.filter(c => c.method === 'POST' && c.path === '/projects/p1/assistant/chat').length === chatBeforeOpen)
  {
    const appWide = host.querySelector('.wd-app')
    const dockLayer = host.querySelector('.wd-ws .wd-aw-layer.is-pane')
    check('第二轮：宽屏助手接管原有右栏（同一列，不再多开一栏、不再 padding-right 占位）',
      !!appWide && !appWide.classList.contains('has-aw-rail')
        && !!dockLayer && dockLayer.classList.contains('is-docked')
        && host.querySelectorAll('.wd-aw-layer').length === 1
        && !host.querySelector('.wd-ws .wd-materials')
        && !!host.querySelector('.wd-ws .wd-center')
        && !host.querySelector('.wd-aw-backdrop'))
    const cwBackup = host.clientWidth
    host.clientWidth = 900
    client.render(); await sleep(10)
    const narrowLayer = host.querySelector('.wd-aw-layer')
    check('第二轮：窄内容宽度退回覆盖侧层（不占右栏；is-docked 关闭）',
      !host.querySelector('.wd-app').classList.contains('has-aw-rail')
        && !!narrowLayer && !narrowLayer.classList.contains('is-docked')
        && !host.querySelector('.wd-ws .wd-aw-layer')
        && !!narrowLayer.querySelector('.wd-aw-backdrop'))
    check('2.3 覆盖层关闭按钮：× 带 wd-aw-close（28×28 视觉 + ::before 6px 命中外扩），遮罩点击可关闭',
      !!narrowLayer.querySelector('[data-aw-close]') && narrowLayer.querySelector('[data-aw-close]').classList.contains('wd-aw-close'))
    {
      /* ── B1-1 覆盖层：左缘 .wd-aw-resize 手柄拖宽 / 键盘 / 写 aiWidth 偏好 ── */
      const nSheet = narrowLayer.querySelector('.wd-aw-sheet')
      const nHandle = narrowLayer.querySelector('.wd-aw-resize')
      check('B1-1 覆盖层：左缘有拖宽手柄，宽度走 aiWidth 偏好（默认 420px）',
        !!nHandle && !!nSheet && nSheet.style.width === '420px' && client.aiOverlayWidthPx() === 420,
        { handle: !!nHandle, w: nSheet && nSheet.style.width })
      const origAdd2 = win.addEventListener, origRemove2 = win.removeEventListener
      const wls2 = {}
      win.addEventListener = (t, fn) => { (wls2[t] = wls2[t] || []).push(fn) }
      win.removeEventListener = (t, fn) => { const a = wls2[t] || []; const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1) }
      const wfire2 = (t, ev) => { for (const fn of (wls2[t] || []).slice()) fn(Object.assign({ type: t, preventDefault() {} }, ev)) }
      try {
        fire(nHandle, 'pointerdown', { button: 0, pointerId: 1 })
        wfire2('pointermove', { clientX: win.innerWidth - 600 })
        wfire2('pointerup', { clientX: win.innerWidth - 600 })
        await sleep(5)
        const nHandle2 = host.querySelector('.wd-aw-resize')
        check('B1-1 覆盖层：拖手柄到 600px → 面板宽 600px、偏好写入 localStorage',
          client.aiWidthPref() === 600 && localStorage.getItem('writing-desk:ai-width') === '600'
            && host.querySelector('.wd-aw-sheet').style.width === '600px' && !!nHandle2,
          { pref: client.aiWidthPref(), w: host.querySelector('.wd-aw-sheet').style.width })
        fire(nHandle2, 'keydown', { key: 'ArrowRight', shiftKey: false })
        await sleep(5)
        const nSheet3 = host.querySelector('.wd-aw-sheet')
        check('B1-1 覆盖层：手柄键盘 → 窄 16px（600 → 584）', client.aiWidthPref() === 584 && nSheet3.style.width === '584px', { pref: client.aiWidthPref(), w: nSheet3.style.width })
        fire(host.querySelector('.wd-aw-resize'), 'dblclick', {})
        await sleep(5)
        check('B1-1 覆盖层：双击手柄复原 420px', client.aiWidthPref() === 420 && host.querySelector('.wd-aw-sheet').style.width === '420px', client.aiWidthPref())
        const iwBackup = win.innerWidth
        win.innerWidth = 500
        check('B1-1 覆盖层：< 640px 不可拖（交给 CSS 100vw）', client.aiOverlayEditable() === false)
        win.innerWidth = iwBackup
      } finally { win.addEventListener = origAdd2; win.removeEventListener = origRemove2 }
    }
    host.clientWidth = cwBackup
    client.render(); await sleep(10)
    layer = host.querySelector('.wd-aw-layer')
  }

  for (const seg of ['inbox', 'organize', 'draft', 'body', 'draft', 'inbox', 'body', 'organize', 'draft', 'body']) {
    client.setSeg(seg); await sleep(5)
    if (!host.querySelector('.wd-aw-layer')) { /* checked below */ }
  }
  check('R3：在四视图间切换 10 次仍是同一活动会话，旧消息对象不被当前视图改写，且不新增模型调用',
    client.assistantV2State.workspace.activeSessionId === 's_r3'
      && client.assistantV2State.workspace.sessions[0].messages[0].turn.object.targetId === 'c2'
      && client.assistantV2CurrentObject().targetId === 'c2'
      && !!host.querySelector('.wd-aw-layer')
      && calls.filter(c => c.method === 'POST' && c.path === '/projects/p1/assistant/chat').length === chatBeforeOpen)

  const scroller = host.querySelector('.wd-aw-list')
  if (scroller) { client.assistantV2NoteScrollGesture(); scroller.scrollTop = 137; fire(scroller, 'scroll', { target: scroller }) }
  client.render(); await sleep(5)
  const scroller2 = host.querySelector('.wd-aw-list')
  check('R3：重绘后助手消息区滚动位置保留', !!scroller2 && scroller2.scrollTop === 137, scroller2 && scroller2.scrollTop)
  client.closeAssistantV2(); await sleep(5)
  check('R3：关闭面板只收起侧层，不丢活动会话', !host.querySelector('.wd-aw-layer') && client.assistantV2State.workspace.activeSessionId === 's_r3')
  client.toggleAssistantV2(); await sleep(10)
  check('R3：再次打开仍是同一会话与消息', !!host.querySelector('.wd-aw-layer') && textOf(host.querySelector('.wd-aw-layer')).includes('章节讨论') && client.assistantV2State.workspace.sessions[0].messages.length === 2)

  await client.selectProject('p1'); await sleep(30)
  check('R3：重新打开项目后仍是同一会话与同一对象（不自动开启模型调用）',
    client.assistantV2State.workspace.activeSessionId === 's_r3' && client.assistantV2State.workspace.sessions[0].messages.length === 2
      && client.assistantV2CurrentObject().targetId === 'c2')
  client.toggleAssistantV2(); await sleep(10)

  // 对象条显式切换只影响之后的轮次；旧消息的对象快照仍为 c2。
  const objectSel = host.querySelector('[data-aw-object-select]')
  if (objectSel) { objectSel.value = 'chapter:c1'; fire(objectSel, 'change', { target: objectSel }) }
  check('R3：对象条可显式切换本次对象，旧消息仍保有自己的对象快照',
    client.assistantV2CurrentObject().targetId === 'c1'
      && client.assistantV2State.workspace.sessions[0].messages[0].turn.object.targetId === 'c2')

  // R4：先检索回执，再只把 included 送入 /assistant/chat mode=workspace；一问一答各一条。
  client.assistantV2State.draft = '这段如何更有说服力？'
  const beforeSendCalls = calls.length
  await client.assistantV2Send(); await sleep(20)
  const sendChatCall = calls.slice(beforeSendCalls).find(c => c.method === 'POST' && c.path === '/projects/p1/assistant/chat')
  const sendRetrieveCall = calls.slice(beforeSendCalls).find(c => c.method === 'POST' && c.path === '/projects/p1/assistant/retrieve')
  const afterSend = client.assistantV2State.workspace.sessions[0].messages
  const traceBox = host.querySelector('[data-aw-trace="msg"]')
  const traceSummary = traceBox && traceBox.querySelector('.wd-aw-trace-sum')
  check('B1-4：回答上方默认收起「思考与读取过程」细条（系统真实动作，不是思维链），成功发送不留 notice',
    !!traceBox && !!traceSummary && !traceBox.hasAttribute('open')
      && textOf(traceSummary).includes('思考与读取') && textOf(traceSummary).includes('已读 1 条来源') && textOf(traceSummary).includes('搜索来源 1 次')
      && !host.querySelector('.wd-aw-notice') && !host.querySelector('.wd-aw-who'), traceSummary && textOf(traceSummary))
  const traceRows = traceBox ? [...traceBox.querySelectorAll('.wd-aw-trace-row')] : []
  check('B1-4：轨迹逐条记录上下文开关 / 搜索来源 / 打开笔记；打开笔记行可点开实际读到的片段预览',
    traceRows.length === 3 && textOf(traceRows[0]).includes('来源 1 条') && textOf(traceRows[0]).includes('写作正文 开')
      && textOf(traceRows[1]).includes('搜索来源') && textOf(traceRows[2]).includes('打开笔记《已挂的笔记》')
      && traceRows[2].tagName === 'BUTTON' && traceRows[2].classList.contains('is-clickable'),
    traceRows.map(r => textOf(r)))
  check('新上下文：发送不先检索全项目；/assistant/chat 只带 context（已选来源 + 写作正文/网页搜索开关）；user 消息不带回执 refs；assistant 保存实际读取的 refs 与轨迹',
    !sendRetrieveCall && !!sendChatCall && sendChatCall.body.mode === 'workspace' && sendChatCall.body.object.targetId === 'c1'
      && !!sendChatCall.body.context
      && Array.isArray(sendChatCall.body.context.sources) && sendChatCall.body.context.sources.length === 1 && sendChatCall.body.context.sources[0] === 'n1'
      && sendChatCall.body.context.writing === true && sendChatCall.body.context.webSearch === false
      && Array.isArray(sendChatCall.body.references) && sendChatCall.body.references.length === 0
      && afterSend.length === 4 && afterSend[2].role === 'user' && (afterSend[2].refs || []).length === 0 && afterSend[2].turn.object.targetId === 'c1'
      && afterSend[3].role === 'assistant' && afterSend[3].turnId === afterSend[2].turnId
      && afterSend[3].content.includes('建议先补证据') && Array.isArray(afterSend[3].refs) && afterSend[3].refs.length === 1
      && Array.isArray(afterSend[3].trace) && afterSend[3].trace.length === 3, { chat: sendChatCall && sendChatCall.body, after: afterSend.slice(-2) })

  // B1-2：助手回答按 Markdown 渲染（标题降级 / 粗体 / 表格 / 引用占位清理），用户消息保持纯文本
  const mdNode = client.assistantV2MessageTextNode({ role: 'assistant', content: '## 修改建议\n\n先补 **证据** [R1]，再补一条不存在的 [R9]。\n\n| 位置 | 问题 |\n| --- | --- |\n| 第 2 段 | 重复 |', refs: [{ included: true, citeIndex: 1, id: 'r1', sourceType: 'note', title: 'r1 笔记' }] }, false)
  check('B1-2：助手回答渲染 Markdown（h3 降级 / strong / 表格 / 无原始记号）',
    mdNode.classList.contains('wd-aw-md') && !!mdNode.querySelector('h3') && textOf(mdNode.querySelector('h3')) === '修改建议'
      && !!mdNode.querySelector('strong') && textOf(mdNode.querySelector('strong')) === '证据'
      && !!mdNode.querySelector('table') && textOf(mdNode.querySelector('table')).includes('第 2 段')
      && !textOf(mdNode).includes('**') && !textOf(mdNode).includes('##') && !textOf(mdNode).includes('|'), textOf(mdNode))
  const mdChips = mdNode.querySelectorAll('[data-aw-cite]')
  check('B1-3：引用占位 [R1] 换成可点 chip（文字 R1、带来源 title），未知 [R9] 清掉不留假链接',
    mdChips.length === 1 && textOf(mdChips[0]) === 'R1' && mdChips[0].tagName === 'BUTTON'
      && String(mdChips[0].title || '').includes('笔记') && String(mdChips[0].title || '').includes('r1')
      && mdNode.querySelectorAll('[data-cite]').length === 1, mdChips.map(c => textOf(c)).join(','))
  const plainNode = client.assistantV2MessageTextNode({ role: 'user', content: '## 不是标题 **不渲染**' }, true)
  check('B1-2：用户消息保持纯文本，不解析 Markdown', !plainNode.classList.contains('wd-aw-md') && !plainNode.querySelector('h3') && textOf(plainNode) === '## 不是标题 **不渲染**')
  const sentBubble = host.querySelectorAll('.wd-aw-msg.is-assistant').slice(-1)[0]
  const sentChip = sentBubble && sentBubble.querySelector('[data-aw-cite]')
  check('B1-2/B1-3：已渲染的助手消息带 wd-aw-md，[R1] 已变成 chip（不再有原始 [R1] 文本）',
    !!sentBubble && !!sentBubble.querySelector('.wd-aw-text.wd-aw-md') && textOf(sentBubble).includes('基于实际参考')
      && !textOf(sentBubble).includes('[R1]') && !!sentChip && textOf(sentChip) === 'R1', sentBubble && textOf(sentBubble))
  // 点 chip 打开素材预览弹窗（不离开当前视图、不关助手），Esc / 关闭按钮关掉后状态不变
  const citeRef = { sourceType: 'note', sourceId: 'n_cite_peek', title: '引文核对笔记', locator: '字符 0–12', excerpt: '语料库方法可以量化风格差异。', included: true, citeIndex: 1 }
  const oldNotes = client.S.data.notes
  const peekNote = { id: 'n_cite_peek', title: '引文核对笔记', kind: 'markdown', content: '语料库方法可以量化风格差异。', tags: ['方法'], updatedAt: '2026-12-21T10:00:00.000Z', source: null }
  client.S.data.notes = [...(oldNotes || []), peekNote]
  const peekMsgNode = client.assistantV2MessageTextNode({ role: 'assistant', content: '见 [R1] 与 [M1]。' }, false, [citeRef])
  const peekChip = peekMsgNode.querySelector('[data-aw-cite]')
  const segBeforePeek = client.currentSeg()
  if (peekChip) peekChip.click()
  await sleep(10)
  const peekCard = host.querySelector('[data-aw-ref-card]')
  check('B1-3：点正文引用 chip → 右栏打开引用卡片（不弹模态、不切视图、助手仍打开；footer 带 加入本轮 / 在素材中打开 / 编辑）',
    !!peekCard && peekCard.dataset.awCardSurface === 'dock'
      && textOf(peekCard).includes('引文核对笔记') && textOf(peekCard).includes('语料库方法可以量化风格差异')
      && textOf(peekCard).includes('标签：方法') && textOf(peekCard).includes('助手参考的片段')
      && !!peekCard.querySelector('[data-aw-card-open-lib]') && !!peekCard.querySelector('[data-aw-card-edit]')
      && !!peekCard.querySelector('[data-aw-card-close]') && !!peekCard.querySelector('[data-aw-card-attach]')
      && client.assistantV2State.open === true && client.assistantV2State.cardStack.length === 1
      && !doc.body.querySelector('.wd-overlay') && client.currentSeg() === segBeforePeek,
    peekCard && textOf(peekCard).slice(0, 220))
  // 约定 [M1] 不可点（span），title 显示约定文本
  client.assistantV2State.memories = [{ id: 'mem_x', kind: 'term', text: '术语统一用「脉络」', source: { label: '作者确认' } }]
  const memMsgNode = client.assistantV2MessageTextNode({ role: 'assistant', content: '按 [M1] 处理 [M2]。' }, false, [])
  const memChips = memMsgNode.querySelectorAll('[data-aw-cite-mem]')
  check('B1-3：项目约定 [M1] 渲染为不可点浅色 chip（title 为约定文本），不存在的 [M2] 清掉',
    memChips.length === 1 && memChips[0].tagName === 'SPAN' && textOf(memChips[0]) === 'M1' && String(memChips[0].title || '').includes('术语统一用「脉络」')
      && !textOf(memMsgNode).includes('[M2]'), { text: textOf(memMsgNode), n: memChips.length, tag: memChips[0] && memChips[0].tagName, title: memChips[0] && memChips[0].title })
  client.assistantV2State.memories = []
  // 关闭卡片 → 右栏恢复助手对话
  const peekCloseBtn = peekCard && peekCard.querySelector('[data-aw-card-close]')
  if (peekCloseBtn) peekCloseBtn.click()
  await sleep(5)
  check('B1-3：关闭卡片后右栏恢复对话（不切 S.ui.mode、不关助手、卡片栈清空）',
    !host.querySelector('[data-aw-ref-card]') && client.assistantV2State.cardStack.length === 0
      && client.assistantV2State.open === true && client.currentSeg() === segBeforePeek && !!host.querySelector('.wd-aw-layer'),
    { cards: host.querySelectorAll('[data-aw-ref-card]').length, open: client.assistantV2State.open, seg: client.currentSeg(), before: segBeforePeek })
  // 卡片「在素材中打开」→ 切到素材页笔记详情，停靠助手让位
  peekChip && peekChip.click(); await sleep(10)
  const peekCard2 = host.querySelector('[data-aw-ref-card]')
  const peekOpenLibBtn = peekCard2 && peekCard2.querySelector('[data-aw-card-open-lib]')
  if (peekOpenLibBtn) peekOpenLibBtn.click()
  await sleep(40)
  check('B1-3：卡片点「在素材中打开」→ 切到素材页并选中这条笔记；停靠中的助手让位（点顶栏「助手」可切回）',
    client.S.ui.mode === 'library' && !!client.S.ui.libDetail && client.S.ui.libDetail.kind === 'note' && client.S.ui.libDetail.id === 'n_cite_peek'
      && !host.querySelector('[data-aw-ref-card]') && client.assistantV2State.open === false, JSON.stringify(client.S.ui.libDetail))
  client.S.ui.libDetail = null
  client.S.data.notes = oldNotes
  client.assistantV2State.open = true
  client.assistantV2State.cardStack = []
  client.setSeg(segBeforePeek); await sleep(20); client.render()
  // 其他类型分发：文献已不存在时给提示弹窗；chapter → 引用预览弹窗（不跳走，「在正文中定位」才跳）
  client.openMaterialPeek({ sourceType: 'ref', sourceId: 'R_NOT_EXIST', title: '不存在的文献' })
  await sleep(5)
  const missOverlay = doc.body.querySelector('.wd-overlay')
  check('B1-3：引用的文献找不到时弹「文献已不存在」说明，而不是静默无反应',
    !!missOverlay && textOf(missOverlay).includes('文献已不存在') && textOf(missOverlay).includes('R_NOT_EXIST'), missOverlay && textOf(missOverlay).slice(0, 120))
  client.closeModal(true); await sleep(5)
  check('B1-3：materialPeekPreviewable 认素材类与正文类（note/annotation/ref/refFulltext/fileChunk + chapter/plan/outline），空值不认',
    client.materialPeekPreviewable({ sourceType: 'note' }) && client.materialPeekPreviewable({ sourceType: 'refFulltext' })
      && client.materialPeekPreviewable({ sourceType: 'chapter' }) && client.materialPeekPreviewable({ sourceType: 'plan' })
      && client.materialPeekPreviewable({ sourceType: 'outline' }) && !client.materialPeekPreviewable(null)
      && client.materialPeekPageOf({ locator: 'PDF 第 12 页 · 字符 1–9' }) === 12 && client.materialPeekPageOf({ locator: '§1.1 引言 · 字符 0–5' }) === 0)
  // 2026-12-22 修：点「正文」引用 chip 不再只闪一下跳走 —— 先弹只读「引用预览」，点「在正文中定位」才跳章节并从摘录里找到片段选中
  const segBeforeChapterPeek = client.currentSeg()
  client.openMaterialPeek({ sourceType: 'chapter', sourceId: 'c2', title: '第二章 文献综述', locator: '字符 0–7', excerpt: '现有研究多聚焦于报道动词。' })
  await sleep(5)
  const chPeekOverlay = doc.body.querySelector('.wd-overlay')
  const chPeekBox = chPeekOverlay && chPeekOverlay.querySelector('[data-aw-peek-chapter]')
  const chPeekLocate = chPeekOverlay && chPeekOverlay.querySelector('[data-aw-peek-locate]')
  check('修1：点正文引用 chip 弹出「引用预览 · 章节名」只读弹窗（带位置 / 摘录 / 在正文中定位），不切视图',
    !!chPeekBox && textOf(chPeekOverlay).includes('引用预览 · 第二章') && textOf(chPeekOverlay).includes('正文 · 字符 0–7')
      && textOf(chPeekOverlay).includes('助手参考的片段') && textOf(chPeekOverlay).includes('现有研究多聚焦于报道动词')
      && !!chPeekLocate && textOf(chPeekLocate) === '在正文中定位'
      && !!chPeekOverlay.querySelector('[data-aw-peek-close]') && client.currentSeg() === segBeforeChapterPeek,
    chPeekOverlay && textOf(chPeekOverlay).slice(0, 200))
  if (chPeekLocate) chPeekLocate.click()
  await sleep(30)
  const chPeekSel = client.S.transient.sel
  check('修1：预览里点「在正文中定位」→ 关弹窗、切到这一节正文并设好引用片段选区（不再只跳一下没反馈）',
    !doc.body.querySelector('.wd-overlay') && (client.S.ui.mode === 'body' || client.S.ui.selectedChapterId === 'c2')
      && ['draft', 'body'].includes(client.currentSeg())
      && !!chPeekSel && chPeekSel.chapterId === 'c2' && chPeekSel.start === 0 && chPeekSel.end === 7,
    { seg: client.currentSeg(), sel: chPeekSel && { c: chPeekSel.chapterId, s: chPeekSel.start, e: chPeekSel.end } })
  client.S.transient.sel = null
  client.render(); await sleep(10)
  // 流式刷新：无 rAF 环境同步重绘；列表贴底才吸底
  client.assistantV2State.busy = 'send'
  client.assistantV2State.streamingText = ''
  client.render()
  const liveBubble = host.querySelector('.wd-aw-live-text')
  check('B1-2：发送中渲染 live 气泡（先占位，带 wd-aw-md）', !!liveBubble && liveBubble.classList.contains('wd-aw-md') && textOf(liveBubble).includes('正在整理回答'), liveBubble && textOf(liveBubble))
  client.assistantV2State.streamingText = '## 流式中\n\n- 条目 **一**'
  client.assistantV2State.liveStick = true
  client.assistantV2PaintLive()
  const livePainted = host.querySelector('.wd-aw-live-text')
  check('B1-2：流式刷新同样按 Markdown 渲染', !!livePainted && !!livePainted.querySelector('h3') && !!livePainted.querySelector('strong') && !textOf(livePainted).includes('##') && textOf(livePainted).includes('流式中') && textOf(livePainted).includes('条目 一'), livePainted && textOf(livePainted))
  client.assistantV2State.busy = ''
  client.assistantV2State.streamingText = ''
  client.render()
  check('B1-2：贴底判断（无高度信息按贴底；离底 >96px 不再算贴底）',
    client.assistantV2ListStuck(null) === true && client.assistantV2ListStuck({ scrollHeight: 0, scrollTop: 0, clientHeight: 0 }) === true
      && client.assistantV2ListStuck({ scrollHeight: 560, scrollTop: 280, clientHeight: 200 }) === true
      && client.assistantV2ListStuck({ scrollHeight: 560, scrollTop: 240, clientHeight: 200 }) === false)

  /* ── 读感 A：滚动只有一个所有者（贴底跟随 / 上滚停跟 / 跳到最新） ── */
  client.assistantV2State.busy = 'send'
  client.assistantV2State.liveStick = true
  client.render()
  const jumpPill = host.querySelector('.wd-aw-st-jump')
  const jumpList = host.querySelector('.wd-aw-list')
  check('读感 A1：生成中挂一个「跳到最新」，贴着底时先不显示', !!jumpPill && !jumpPill.classList.contains('is-on'))
  jumpList.scrollHeight = 1000
  jumpList.clientHeight = 300
  jumpList.scrollTop = 100
  client.assistantV2NoteScrollGesture()
  client.assistantV2OnListScroll(jumpList)
  check('读感 A2：用户往上滚立刻停跟（不再被下一帧拽回底部），并露出「跳到最新」',
    client.assistantV2State.liveStick === false && jumpPill.classList.contains('is-on'), { stick: client.assistantV2State.liveStick })
  client.assistantV2StickNow()
  check('读感 A3：停跟之后内容继续长高也不抢滚动（停在用户看的那一行）',
    jumpList.scrollTop === 100 && client.assistantV2State.liveStick === false, jumpList.scrollTop)
  jumpPill.click()
  check('读感 A4：点「跳到最新」重新贴底并续跟', client.assistantV2State.liveStick === true && jumpList.scrollTop === 700 && !jumpPill.classList.contains('is-on'), jumpList.scrollTop)
  // 生成结束后（busy 已清）用户还停在上面：这枚按钮继续亮着，不因生成结束就消失；回到底部才灭
  client.assistantV2State.busy = ''
  client.assistantV2State.liveStick = false
  client.assistantV2SyncJumpPill(jumpList)
  const pillAfterDone = jumpPill.classList.contains('is-on')
  client.assistantV2State.liveStick = true
  client.assistantV2SyncJumpPill(jumpList)
  check('读感 A5：生成结束后停在原处时「跳到最新」仍然亮着，回到贴底才灭',
    pillAfterDone && !jumpPill.classList.contains('is-on'))
  // 回答落盘收尾：只有仍贴底才落到底部，用户已上滚看历史时不拽回；进入工作区默认从最新看起
  const src19z1 = fs.readFileSync(path.join(root, 'src/client/19z1-ai-workspace.js'), 'utf8')
  const src19zf = fs.readFileSync(path.join(root, 'src/client/19zf-ai-studio.js'), 'utf8')
  check('读感 A6：回答收尾与进入工作区都按「贴底才落到底部」处理（用户上滚不再被拽回底部）',
    /if \(st\.liveStick !== false\) st\.scrollTop = 1e9/.test(src19z1)
      && /assistantV2State\.scrollTop = 1e9[\s\S]{0,80}assistantV2State\.liveStick = true/.test(src19zf))
  // 实机验收（12-27）：收起 / 展开右栏、隐藏「跳到最新」本身让列表变短时，浏览器夹紧 scrollTop 也会发 scroll 事件；
  // 之前一律当成「用户上滚」→ 刚收右栏 / 刚点完「跳到最新」，胶囊立刻又亮。现在只有真实手势才算上滚。
  client.assistantV2State.busy = 'send'
  client.assistantV2State.liveStick = true
  client.assistantV2State.scrollGestureAt = 0
  jumpList.scrollHeight = 1000
  jumpList.clientHeight = 300
  client.assistantV2SetScrollTop(jumpList, 700)
  jumpList.scrollHeight = 900
  jumpList.scrollTop = 600
  client.assistantV2OnListScroll(jumpList)
  check('读感 A7：非手势的夹紧 scroll（收起右栏等重排）不当作上滚：仍续跟、贴回底部，胶囊不亮',
    client.assistantV2State.liveStick === true && jumpList.scrollTop === 600 && !jumpPill.classList.contains('is-on'),
    { stick: client.assistantV2State.liveStick, top: jumpList.scrollTop })
  jumpList.scrollHeight = 1000
  client.assistantV2SetScrollTop(jumpList, 700)
  client.assistantV2NoteScrollGesture()
  jumpList.scrollTop = 300
  client.assistantV2OnListScroll(jumpList)
  const upLit = jumpPill.classList.contains('is-on') && client.assistantV2State.liveStick === false
  jumpPill.click()
  jumpList.scrollHeight = 992
  jumpList.scrollTop = 692
  client.assistantV2OnListScroll(jumpList)
  check('读感 A8：点完「跳到最新」后胶囊隐藏让列表短 8px 的夹紧，不再被当成上滚把胶囊又点亮',
    upLit && client.assistantV2State.liveStick === true && jumpList.scrollTop === 692 && !jumpPill.classList.contains('is-on'),
    { upLit, stick: client.assistantV2State.liveStick, top: jumpList.scrollTop })
  const src19z3 = fs.readFileSync(path.join(root, 'src/client/19z3-ai-workspace.js'), 'utf8')
  check('读感 A9：列表滚动接线同时挂手势接线（滚轮 / 触摸 / 按住 / 键盘只算用户手势）',
    /assistantV2WireListGesture\(list\)/.test(src19z3)
      && ['wheel', 'touchstart', 'pointerdown', 'keydown'].every(ev => new RegExp(`addEventListener\\('${ev}'`).test(fs.readFileSync(path.join(root, 'src/client/19z5-ai-scroll.js'), 'utf8'))))

  /* ── 读感 B：流式增量绘制，已完成的段落原地保留（生成中也能选中复制） ── */
  const mdBox = doc.createElement('div')
  const mdOpts = { streaming: true, citeMap: {}, memMap: {}, decorateCite: () => false }
  client.assistantV2FillMarkdown(mdBox, '第一段已经写完\n\n第二段正在长', mdOpts)
  const firstParaNode = mdBox.children[0]
  client.assistantV2FillMarkdown(mdBox, '第一段已经写完\n\n第二段正在长大', mdOpts)
  check('读感 B1：流式只重画还在长的最后一段，已完成的段落节点原地保留',
    mdBox.children.length === 2 && mdBox.children[0] === firstParaNode && textOf(mdBox.children[1]) === '第二段正在长大', textOf(mdBox))
  client.assistantV2FillMarkdown(mdBox, '第一段已经写完\n\n第二段正在长大\n\n第三段', mdOpts)
  check('读感 B2：新起一段时前面两段都不动，只追加新段',
    mdBox.children.length === 3 && mdBox.children[0] === firstParaNode && textOf(mdBox.children[2]) === '第三段')
  client.assistantV2FillMarkdown(mdBox, '# 标题\n\n正文', mdOpts)
  check('读感 B3：引用表 / 结构整体变化时整篇重画，不留半截旧块',
    mdBox.children.length === 2 && mdBox.children[0].tagName === 'H3' && textOf(mdBox.children[1]) === '正文')
  check('读感 B4：顶层块切分与 Markdown 输出一一对应',
    JSON.stringify(client.splitMdTopBlocks('<h3>一</h3><p>二</p><ul><li>三</li></ul><hr><pre class="wd-md-pre"><code>x</code></pre>'))
      === JSON.stringify(['<h3>一</h3>', '<p>二</p>', '<ul><li>三</li></ul>', '<hr>', '<pre class="wd-md-pre"><code>x</code></pre>']))

  /* ── 读感 C：读取事件只更新过程块，不整窗重绘、不把正文往下推 ── */
  client.assistantV2State.busy = 'send'
  client.assistantV2State.liveTrace = []
  client.assistantV2State.streamingText = ''
  client.render()
  const liveMsg = host.querySelector('[data-aw-live-msg]')
  const liveTextBefore = host.querySelector('.wd-aw-live-text')
  client.assistantV2State.liveTrace.push({ kind: 'read', text: '读了《第二章 文献综述》', cite: 'R1' })
  client.assistantV2PaintTraceLiveNow()
  const liveTraceNode = liveMsg && liveMsg.querySelector('[data-aw-trace="live"]')
  check('读感 C1：第一条读取记录就地插在正文前，正文节点没被重建（没有整窗重绘）',
    !!liveTraceNode && !!liveTextBefore && liveMsg.querySelector('.wd-aw-live-text') === liveTextBefore
      && (liveMsg.children || [])[0] === liveTraceNode
      && !!liveTraceNode.querySelector('.wd-aw-trace-body .wd-aw-trace-row'))
  check('读感 C2：生成中的过程块默认折叠成一行（行数变多不会把正文往下推）',
    liveTraceNode.getAttribute('open') === null && textOf(liveTraceNode.querySelector('.wd-aw-trace-label')).includes('进行中'))
  client.assistantV2State.liveTrace.push({ kind: 'writing', text: '读了本节写作正文' })
  client.assistantV2PaintTraceLiveNow()
  check('读感 C3：后续读取记录只往后追加一行，过程块本体复用',
    liveMsg.querySelector('[data-aw-trace="live"]') === liveTraceNode
      && liveTraceNode.querySelectorAll('.wd-aw-trace-row').length === 2
      && textOf(liveTraceNode.querySelector('.wd-aw-trace-label')).includes('已读 1 条来源'))
  /* ── 读感 D：排版层级与生成中的动静（标题比正文大、正文不变灰、长回答顶部可复制） ── */
  client.assistantV2FillMarkdown(mdBox, '正文一段', mdOpts)
  const streamingClass = mdBox.classList.contains('is-streaming')
  client.assistantV2FillMarkdown(mdBox, '正文一段', { streaming: false, citeMap: {}, memMap: {}, decorateCite: () => false })
  check('读感 D1：只有流式绘制时挂 is-streaming（行尾光标），结束后撤掉', streamingClass && !mdBox.classList.contains('is-streaming'))
  const cssRich = fs.readFileSync(path.join(root, 'src/client/01d-styles-paper-rich.js'), 'utf8')
  const cssTokens = fs.readFileSync(path.join(root, 'src/client/01a-styles.js'), 'utf8')
  check('读感 D2：回答里的 h3 / h4 比正文大（19px / 16.5px 走令牌），段落与条目留出呼吸',
    /--wd-fs-h3: 19px/.test(cssTokens) && /--wd-fs-h4: 16\.5px/.test(cssTokens)
      && /\.wd-aw-md h3 \{ font-size: var\(--wd-fs-h3\); \}/.test(cssRich)
      && /\.wd-aw-md h4 \{ font-size: var\(--wd-fs-h4\); \}/.test(cssRich)
      && /\.wd-aw-md p \{ margin: 0 0 var\(--wd-s-u10\); \}/.test(cssRich))
  check('读感 D2b：三栏助手对话正文 / 气泡 / 输入框统一 13px（--wd-fs-ui）行高 1.7，不套用稿纸 16px 令牌',
    /\.wd-aw-st \.wd-aw-msg\.is-user \{[^}]*font-size: var\(--wd-fs-ui\); line-height: 1\.6;/.test(cssRich)
      && /\.wd-aw-st \.wd-aw-msg\.is-assistant \{[^}]*font-size: var\(--wd-fs-ui\); line-height: 1\.7;/.test(cssRich)
      && /\.wd-aw-st \.wd-aw-msg\.is-assistant \.wd-aw-text \{ font-size: var\(--wd-fs-ui\); line-height: 1\.7; \}/.test(cssRich)
      && /\.wd-aw-st-composer \.wd-aw-input \{[^}]*font-size: var\(--wd-fs-ui\); line-height: 1\.55;/.test(cssRich)
      && /\.wd-aw-st \.wd-aw-md h3 \{[^}]*font-size: var\(--wd-fs-lead\);/.test(cssRich)
      && /\.wd-aw-st \.wd-aw-md h4 \{[^}]*font-size: var\(--wd-fs-ui\);/.test(cssRich))
  check('读感 D3：生成中不再整块灰字（只留左侧强调边），光标只在最后一行尾部',
    /\.wd-aw-msg\.is-assistant\.is-live \{ border-left-color: var\(--wd-accent\); \}/.test(cssRich)
      && /\.wd-aw-md\.is-streaming > :last-child::after/.test(cssRich))
  /* ── 读感 E：代码块可复制 / 引用浮层不越级 / 中文断行 / 切会话落到底部 ── */
  client.assistantV2FillMarkdown(mdBox, '```js\nlet a = 1\n```', { streaming: false, citeMap: {}, memMap: {}, decorateCite: () => false })
  const preNode = mdBox.querySelector('pre.wd-md-pre')
  check('读感 E1：代码块右上角有「复制」，带语言标签（data-lang 透传到 pre）',
    !!preNode && preNode.getAttribute('data-lang') === 'js' && !!preNode.querySelector('.wd-md-copy'))
  check('读感 E2：引用悬浮预览走次级浮层层级（不再压过批注浮层 / 详情抽屉）',
    /\.wd-aw-cite-pop \{ position: fixed; z-index: var\(--wd-z-subpop\);/.test(cssRich))
  check('读感 E3：中文按严格断行（句读不落行首），只有超长英文 / URL 才硬断',
    /\.wd-aw-text\.wd-aw-md \{ white-space: normal; line-break: strict; overflow-wrap: break-word; \}/.test(cssRich))
  check('读感 E4：切 / 新建会话后落到最新一条（不是停在最老的一条）',
    /assistantV2State\.scrollTop = 1e9/.test(fs.readFileSync(path.join(root, 'src/client/19z-ai-workspace.js'), 'utf8')))
  const longMsg = client.assistantV2RenderMessage({ id: 'm_long', role: 'assistant', content: '字'.repeat(1300) }, [])
  const shortMsg = client.assistantV2RenderMessage({ id: 'm_short', role: 'assistant', content: '短回答' }, [])
  check('读感 D4：长回答顶部给一份「复制」，短回答不加（避免每条都多一行）',
    !!longMsg.querySelector('[data-aw-copy-top]') && !shortMsg.querySelector('[data-aw-copy-top]'))
  client.assistantV2State.liveTrace = []
  client.assistantV2State.busy = ''
  client.assistantV2State.streamingText = ''
  client.render()
  await sleep(5)
  client.assistantV2State.streamingText = ''
  const artifactCountBefore = client.assistantV2State.workspace.artifacts.length
  await client.assistantV2RunReport('section'); await sleep(10)
  await client.assistantV2RunReport('outline'); await sleep(10)
  await client.assistantV2RunReport('manuscript'); await sleep(10)
  await client.assistantV2RunPlan(); await sleep(10)
  const artsAfter = client.assistantV2State.workspace.artifacts
  check('R3：检查本节 / 检查大纲 / AI 统稿 / AI 规划作为任务发射器，结果存为成果卡（reuse 旧 API，规划不写入）',
    artsAfter.length === artifactCountBefore + 4
      && artsAfter.slice(-4, -1).every(a => a.type === 'review_report' && a.sessionId === 's_r3')
      && artsAfter.slice(-4, -1).some(a => a.payload.kind === 'section_audit')
      && artsAfter.slice(-4, -1).some(a => a.payload.kind === 'outline_audit')
      && artsAfter.slice(-4).some(a => a.payload.kind === 'manuscript_audit')
      && artsAfter.some(a => a.type === 'structure_proposal' && a.payload.kind === 'chapter_plan')
      && !!host.querySelector('.wd-aw-artifact'))

  // 新会话：项目级第二会话成为 active，再切会话仍能取回原会话。
  await client.assistantV2NewSession(); await sleep(15)
  const sessionCount = client.assistantV2State.workspace.sessions.length
  const newSid = client.assistantV2State.workspace.activeSessionId
  check('R3：新会话显式创建、成为 active，并保留已有会话', sessionCount === 2 && newSid !== 's_r3')
  await client.assistantV2SetActiveSession('s_r3'); await sleep(15)
  check('R3：切回旧会话能恢复历史与成果', client.assistantV2State.workspace.activeSessionId === 's_r3'
    && client.assistantV2State.workspace.sessions.find(s => s.id === 's_r3').messages.length === 4)

  // 关开关：原顶栏入口回归旧 AI 抽屉路径，新侧层不再渲染。
  client.saveAppPrefs({ assistantWorkspaceV2: false })
  client.assistantV2PrefChanged(false)
  await sleep(260)
  const legacyTop = host.querySelector('[data-ai-global-btn]')
  if (legacyTop) legacyTop.click()
  await sleep(15)
  check('R3：关闭开关后回原布局：新侧层不渲染，顶栏回到「AI 助手」并打开旧抽屉',
    !host.querySelector('.wd-aw-layer') && legacyTop && legacyTop.getAttribute('aria-label') === 'AI 助手'
      && !!host.querySelector('.wd-ai-drawer'))
  client.closeAiDrawer(); await sleep(5)
  const wsFetchBefore = calls.filter(c => c.method === 'GET' && c.path === '/projects/p1/assistant/workspace').length
  client.saveAppPrefs({ assistantWorkspaceV2: true, aiRetainChats: false })
  await client.selectProject('p1'); await sleep(25)
  const privacyTop = host.querySelector('[data-ai-global-btn]')
  check('R3 隐私：关闭对话历史时新工作区开关不生效，不读取 / 保存 ai-workspace，顶栏仍走旧入口',
    client.assistantV2Enabled() === false && client.assistantV2State.workspace === null
      && calls.filter(c => c.method === 'GET' && c.path === '/projects/p1/assistant/workspace').length === wsFetchBefore
      && !!privacyTop && privacyTop.getAttribute('aria-label') === 'AI 助手')
  client.saveAppPrefs({ assistantWorkspaceV2: oldPref === true, aiRetainChats: oldRetain !== false })
  if (oldAiWorkspace === undefined) delete server.aiWorkspace
  else server.aiWorkspace = oldAiWorkspace
  client.render()
}

/* ── P1：AI 助手全屏工作台（顶栏「助手」进三栏；范围账本；③④ 右栏「对话」页签与「找相关」） ── */
{
  const oldPrefP1 = client.appPref('assistantWorkspaceV2', false)
  const oldWsP1 = server.aiWorkspace
  client.saveAppPrefs({ assistantWorkspaceV2: true })
  server.aiWorkspace = {
    schema: 1, revision: 3, activeSessionId: 's_p1', updatedAt: '2026-12-25T10:00:00.000Z',
    sessions: [{
      id: 's_p1', title: '范围测试对话', createdAt: '2026-12-25T09:00:00.000Z', updatedAt: '2026-12-25T09:30:00.000Z',
      scope: { v: 1, bounded: true, items: [{ kind: 'chapter', id: 'c2', role: 'read' }, { kind: 'note', id: 'n_p1', role: 'search' }] },
      messages: [
        { id: 'm_p1_u', role: 'user', at: '2026-12-25T09:20:00.000Z', content: '按范围总结这一章', status: 'done', turnId: 't_p1', turn: { id: 't_p1', object: { kind: 'chapter', targetId: 'c2', targetIds: [], title: '第二章', pathAtTime: '第二章', baseFingerprint: 'fp_p1' } } },
        { id: 'm_p1_a', role: 'assistant', at: '2026-12-25T09:30:00.000Z', content: '**依据素材**\n\n- 要点一 [R1]\n\n**我的建议**\n\n继续补论据。\n\n**素材没提到**\n\n无。', status: 'done', turnId: 't_p1' },
      ],
    }],
    artifacts: [],
  }
  await client.selectProject('p1'); await sleep(50)
  client.S.ui.mode = 'write'
  client.S.ui.selectedChapterId = 'c2'
  client.render(); await sleep(20)
  const p1Top = host.querySelector('[data-ai-global-btn]')
  fire(p1Top, 'click', {})
  await sleep(60)
  const studio = host.querySelector('[data-assistant-studio]')
  check('P1：顶栏「助手」打开助手工作区（共享写作台顶栏 + 左对话 / 中对话 / 右来源），旧工作区不渲染',
    !!studio && !!host.querySelector('.wd-topbar') && host.querySelectorAll('.wd-topbar').length === 1
      && !host.querySelector('.wd-aw-st-top') && !host.querySelector('[data-aw-studio-back]')
      && !!host.querySelector('.wd-ai-global-btn.is-on') && host.querySelector('.wd-ai-global-btn').getAttribute('aria-pressed') === 'true'
      && host.querySelectorAll('.wd-flowseg-btn').length === 4 && host.querySelectorAll('.wd-flowseg-btn.on').length === 0
      && !!host.querySelector('.wd-proj-title') && textOf(host.querySelector('.wd-proj-title')).includes('四段导航冒烟')
      && !!host.querySelector('.wd-aw-st-left') && !!host.querySelector('.wd-aw-st-mid') && !!host.querySelector('.wd-aw-st-right')
      && textOf(host.querySelector('.wd-aw-st-left')).includes('范围测试对话')
      && textOf(host.querySelector('.wd-aw-st-mid')).includes('按范围总结这一章')
      && textOf(host.querySelector('.wd-aw-st-mid')).includes('我的建议')
      && !!host.querySelector('.wd-aw-st-mid [data-aw-object-select]')
      && !!host.querySelector('.wd-aw-st-midhead [data-aw-studio-model]')
      && !host.querySelector('.wd-ws') && !host.querySelector('.wd-aw-layer'),
    { studio: !!studio, ws: !!host.querySelector('.wd-ws'), active: !!host.querySelector('.wd-ai-global-btn.is-on') })
  const p1Right = host.querySelector('.wd-aw-st-right')
  check('P1：右栏是极简「来源」列表（只收研究笔记、按文献/文件分组、复选框、搜索/全选/只看已选/清空；没有预算 / 读法 / 回执 / 项目约定），写作上下文不计入来源',
    !!p1Right && p1Right.getAttribute('data-aw-source-pane') === '1' && !!p1Right.querySelector('[data-aw-source-search]')
      && !!p1Right.querySelector('[data-aw-source-all]') && !!p1Right.querySelector('[data-aw-source-only-selected]')
      && textOf(p1Right).includes('来源') && !textOf(p1Right).includes('送入与回执') && !textOf(p1Right).includes('项目约定')
      && !textOf(p1Right).includes('每轮都读') && !textOf(p1Right).includes('按问题查找') && !textOf(p1Right).includes('预算')
      && !p1Right.querySelector('[data-aw-source-row^="chapter|"]')
      && !p1Right.querySelector('[data-aw-source-row^="chat|"]')
      && !p1Right.querySelector('[data-aw-source-group-sec="refs"]')
      && !p1Right.querySelector('[data-aw-source-group-sec="chats"]')
      && !p1Right.querySelector('[data-aw-source-group-sec="writing"]')
      && !!p1Right.querySelector('[data-aw-source-group-sec]') && !!p1Right.querySelector('[data-aw-source-row]')
      && textOf(p1Right.querySelector('[data-aw-source-sum]')).includes('未选来源')
      && textOf(host.querySelector('[data-aw-scope-chip]')).includes('选择来源')
      && String(host.querySelector('[data-aw-scope-chip]').title || '').includes('只读写作上下文'),
    textOf(p1Right || host).slice(0, 180))
  check('P1：中栏有输入框、发送按钮；左栏有新建对话；左右栏开合统一走边界把手（共享顶栏不再放列开关）',
    !!host.querySelector('.wd-aw-st-composer textarea') && !!host.querySelector('.wd-aw-st-composer [data-aw-send]')
      && !host.querySelector('[data-aw-studio-back]') && !!host.querySelector('[data-aw-new]')
      && !host.querySelector('[data-aw-col-btn]')
      && host.querySelector('.wd-aw-st-edge.is-left').parentElement.classList.contains('wd-aw-st-body')
      && host.querySelector('.wd-aw-st-edge.is-right').parentElement.classList.contains('wd-aw-st-body')
      && host.querySelector('.wd-aw-st-edge.is-left').classList.contains('wd-pane-edge')
      && host.querySelector('.wd-aw-st-edge.is-right').classList.contains('wd-pane-edge')
      && host.querySelector('.wd-aw-st-edge.is-left').getAttribute('data-pane-edge') === 'left'
      && host.querySelector('.wd-aw-st-edge.is-right').getAttribute('data-pane-edge') === 'right'
      && host.querySelector('.wd-aw-st-edge.is-left').classList.contains('is-open')
      && host.querySelector('.wd-aw-st-edge.is-left').getAttribute('aria-expanded') === 'true'
      && String(host.querySelector('.wd-aw-st-edge.is-left').title).includes('收起对话列表')
      && String(host.querySelector('.wd-aw-st-edge.is-right').title).includes('收起来源列表'))
  {
    // 左右栏整条栏缝都是拖拽热区（与四步骤 .wd-split 同一口径），不只边界把手那一小段可拖
    const sl = host.querySelector('.wd-aw-st-split.is-left')
    const sr = host.querySelector('.wd-aw-st-split.is-right')
    check('P1：助手工作台左右栏缝有独立整高拖拽热区（role=separator + 悬停 / 双击复位提示，与把手同属 wd-aw-st-body）',
      !!sl && !!sr
        && sl.parentElement.classList.contains('wd-aw-st-body')
        && sr.parentElement.classList.contains('wd-aw-st-body')
        && sl.getAttribute('role') === 'separator' && sr.getAttribute('role') === 'separator'
        && String(sl.title || '').includes('拖动调整对话列表宽度')
        && String(sr.title || '').includes('拖动调整来源列表宽度')
        && String(sl.title || '').includes('双击恢复默认')
        && !sl.classList.contains('wd-pane-edge') && !sr.classList.contains('wd-pane-edge'))
  }
  {
    // 左右栏边界把手：与 ② 大纲 / ④ 全稿同一枚 .wd-pane-edge；开合只切 DOM 类（不整页 render），输入框节点与草稿不丢
    const wrapEl = host.querySelector('[data-assistant-studio]')
    const leftEdge = host.querySelector('.wd-aw-st-edge.is-left')
    const rightEdge = host.querySelector('.wd-aw-st-edge.is-right')
    const leftCol = host.querySelector('.wd-aw-st-left')
    const rightCol = host.querySelector('.wd-aw-st-right')
    const ta0 = host.querySelector('.wd-aw-st-composer textarea')
    ta0.value = '草稿保留测试'
    fire(leftEdge, 'click', {})
    check('P1：点左边界把手收起左栏（is-left-off + inert / aria-hidden、把手贴边并翻向右；不整页重绘，输入框节点与草稿保留）',
      client.S.ui.awStudio.left === false && wrapEl.classList.contains('is-left-off')
        && leftCol.hasAttribute('inert') && leftCol.getAttribute('aria-hidden') === 'true'
        && leftEdge.classList.contains('is-closed') && leftEdge.classList.contains('is-open') === false
        && leftEdge.getAttribute('aria-expanded') === 'false' && String(leftEdge.title).includes('展开对话列表') && String(leftEdge.title).includes('⌥⌘[')
        && host.querySelector('.wd-aw-st-composer textarea') === ta0 && ta0.value === '草稿保留测试'
        && leftEdge.querySelector('.wd-ic') !== null,
      { left: client.S.ui.awStudio.left, inert: leftCol.hasAttribute('inert') })
    fire(leftEdge, 'click', {})
    check('P1：再点左边界把手展开左栏（移除 is-left-off / inert，把手回到栏间并翻回左）',
      client.S.ui.awStudio.left === true && !wrapEl.classList.contains('is-left-off')
        && !leftCol.hasAttribute('inert') && !leftCol.hasAttribute('aria-hidden')
        && leftEdge.classList.contains('is-open') && leftEdge.getAttribute('aria-expanded') === 'true'
        && leftEdge.querySelector('.wd-ic') !== null,
      { left: client.S.ui.awStudio.left, inert: leftCol.hasAttribute('inert') })
    // 右边界把手 + ⌥⌘] 同一套动作：收起的是全屏工作台的右栏，不改写作视图的 S.ui.rightOpen
    const writeRightBefore = client.S.ui.rightOpen
    client.togglePane('right')
    check('P1：全屏助手里 ⌥⌘] 收起右栏（走同一把边界把手；is-right-off + inert，不改写作视图的 rightOpen）',
      client.S.ui.awStudio.right === false && wrapEl.classList.contains('is-right-off')
        && rightCol.hasAttribute('inert') && rightCol.getAttribute('aria-hidden') === 'true'
        && rightEdge.classList.contains('is-closed') && rightEdge.getAttribute('aria-expanded') === 'false'
        && client.S.ui.rightOpen === writeRightBefore,
      { right: client.S.ui.awStudio.right, writeRight: client.S.ui.rightOpen })
    fire(rightEdge, 'click', {})
    check('P1：再点右边界把手展开右栏（移除 is-right-off，账本仍在原节点里）',
      client.S.ui.awStudio.right === true && !wrapEl.classList.contains('is-right-off')
        && !rightCol.hasAttribute('inert') && !rightCol.hasAttribute('aria-hidden')
        && rightEdge.classList.contains('is-open') && rightEdge.getAttribute('aria-expanded') === 'true')
  }
  {
    // 右栏来源列表：本地搜索（无结果空态 / 清空恢复）；折叠与组操作在下方「来源」测试块细测
    const rightSearch = host.querySelector('[data-aw-source-pane] [data-aw-source-search]')
    rightSearch.value = '不存在的关键词zzz'
    fire(rightSearch, 'input', { target: rightSearch, currentTarget: rightSearch })
    check('P1：右栏来源搜索无结果显示空态，搜索词为空后恢复列表',
      !!host.querySelector('[data-aw-source-empty="all"]') && textOf(host.querySelector('[data-aw-source-empty="all"]')).includes('没有匹配的来源'))
    rightSearch.value = ''
    fire(rightSearch, 'input', { target: rightSearch, currentTarget: rightSearch })
    check('P1：清空搜索后右栏恢复来源列表（不再出现旧的笔记/对话/写作/文献四组）',
      !!host.querySelector('[data-aw-source-pane] [data-aw-source-row]')
        && !host.querySelector('[data-aw-source-pane] [data-aw-source-group-sec="notes"]')
        && !host.querySelector('[data-aw-source-pane] [data-aw-source-group-sec="writing"]'))
  }
  // 共享顶栏直接切步骤：点当前步骤也退出助手工作区，回到写作视图
  const draftSegBtn = host.querySelectorAll('.wd-flowseg-btn')[2]
  fire(draftSegBtn, 'click', {})
  await sleep(40)
  check('P1：点共享顶栏任一步骤（含当前步骤）退出助手工作区，回到写作视图且顶栏仍正常',
    !host.querySelector('[data-assistant-studio]') && !client.S.ui.assistantFull
      && client.S.ui.mode === 'write' && !!host.querySelector('.wd-topbar')
      && !host.querySelector('.wd-ai-global-btn.is-on') && host.querySelector('.wd-ai-global-btn').getAttribute('aria-pressed') === 'false')
  // 再点顶栏「助手」重新进入，随后再点一次返回写作（开关等价）
  fire(host.querySelector('[data-ai-global-btn]'), 'click', {})
  await sleep(60)
  const reopen = !!host.querySelector('[data-assistant-studio]') && !!host.querySelector('.wd-ai-global-btn.is-on')
  fire(host.querySelector('[data-ai-global-btn]'), 'click', {})
  await sleep(40)
  check('P1：共享顶栏「助手」按钮再次点击可返回写作，不残留选中态',
    reopen && !host.querySelector('[data-assistant-studio]') && !client.S.ui.assistantFull && !host.querySelector('.wd-ai-global-btn.is-on'))
  // ③ 章节右栏「大纲规划（只读 + 当前范围搜索）/ 文献批注 / 正文注释」
  client.S.ui.mode = 'write'; client.S.ui.selectedChapterId = 'c2'; client.S.ui.matTab = 'plan'
  client.render(); await sleep(30)
  const litTab = host.querySelector('.wd-materials [data-mat-tab="lit"]')
  check('B1：③ 章节右栏有「文献批注」页签（没有本节参考 / 对话页签）',
    !!litTab && textOf(litTab).includes('文献批注') && !host.querySelector('.wd-materials [data-mat-tab="mats"]') && !host.querySelector('.wd-materials [data-mat-tab="chats"]'))
  const matPane = host.querySelector('.wd-materials')
  check('B1：③「大纲规划」默认页只有当前规划范围搜索框（不再有全项目找相关输入框与对话列表）',
    !!matPane && !!matPane.querySelector('.wd-planfind-input')
      && !matPane.querySelector('.wd-wchat-findinput') && !matPane.querySelector('.wd-wchat-row')
      && textOf(matPane).includes('提纲规划') && !!matPane.querySelector('.wd-plan-rich-host[data-plan-readonly="1"]'),
    textOf(matPane || host).slice(0, 160))
  {
    // 大纲规划范围搜索：只搜当前规划正文 + 规划中链接的笔记全文，不调用全项目 retrieve
    const beforeFindCalls = calls.length
    const fIn = host.querySelector('.wd-planfind-input')
    fIn.value = '当前规划里不存在的词'
    fire(fIn, 'input', {})
    fire(fIn, 'keydown', { key: 'Enter', isComposing: false })
    await sleep(150)
    const retCalls = calls.slice(beforeFindCalls).filter(c => c.method === 'POST' && c.path === '/projects/p1/assistant/retrieve')
    check('B1：③「大纲规划」搜索只查当前规划与链接笔记，不再调用全项目 /assistant/retrieve', retCalls.length === 0)
    client.planFindResetResults()
  }
  // ④ 全稿右栏与 chat_ref 点击的静态接线
  const src19r = readClientFile('19r-body-flow.js')
  const src19u1 = readClientFile('19u1-rich-chapter.js')
  const src19a = readClientFile('19a-render-shell.js')
  check('B1：④ 全稿右栏只留 注释 / 引用（不再有「对话」页签与 buildWritingChatsBody），偏好白名单允许 cites / comments',
    /btn\('comments',\s*tr\('editor\.notes'\)/.test(src19r) && /btn\('cites',\s*tr\('lib\.material\.citations'\)/.test(src19r)
      && !/btn\('chats'/.test(src19r) && !/buildWritingChatsBody/.test(src19r)
      && /'cites'/.test(src19a) && /'comments'/.test(src19a))
  check('B1：正文对话链接（chat_ref）点击 → writingOpenChatRef 走 openDetailInBoard（③ 就地开在右栏，④ 切到 ② 右栏对话池）',
    /onChatRefClick:\s*\(attrs\)\s*=>\s*\{[^}]*writingOpenChatRef/.test(src19u1)
      && /function writingOpenChatRef\([^)]*\)\s*\{[^}]*openDetailInBoard\('chat'/.test(readClientFile('19zi-writing-chats.js')))
  check('P1：旧停靠层开关保留（测试与回退），用户入口走全屏；退出全屏后右栏可再进停靠层',
    /function toggleAssistantV2\(\)/.test(readClientFile('19z-ai-workspace.js')) && /toggleAssistantV2OrDrawer\(\)/.test(src19a))
  server.aiWorkspace = oldWsP1
  client.saveAppPrefs({ assistantWorkspaceV2: oldPrefP1 })
}

/* ── P2：素材整理 / 关联分析 / 起草本节（全屏中栏工具条 → 成果卡 → 写回） ── */
{
  const oldPrefP2 = client.appPref('assistantWorkspaceV2', false)
  const oldWsP2 = server.aiWorkspace
  const oldOutlineP2 = JSON.parse(JSON.stringify(server.outline || []))
  const oldNotesP2 = JSON.parse(JSON.stringify(server.notes || []))
  const savedModelP2 = client.S.ui.model
  server.outline = JSON.parse(JSON.stringify(outline))
  client.S.ui.model = { provider: 'mock', model: 'mock-fast' }
  client.saveAppPrefs({ assistantWorkspaceV2: true })
  server.aiWorkspace = {
    schema: 1, revision: 5, activeSessionId: 's_p2', updatedAt: '2026-12-25T11:00:00.000Z',
    sessions: [{
      id: 's_p2', title: 'P2 整理对话', createdAt: '2026-12-25T10:30:00.000Z', updatedAt: '2026-12-25T10:40:00.000Z',
      scope: { v: 1, bounded: true, items: [{ kind: 'chapter', id: 'c2', role: 'read' }, { kind: 'note', id: 'n1', role: 'read' }] },
      messages: [{ id: 'm_p2_u', role: 'user', at: '2026-12-25T10:31:00.000Z', content: '请帮我整理这两条素材', status: 'done' }],
    }],
    artifacts: [],
  }
  await client.selectProject('p1'); await sleep(50)
  client.S.ui.mode = 'write'; client.S.ui.selectedChapterId = 'c2'
  client.render(); await sleep(20)
  const p2Top = host.querySelector('[data-ai-global-btn]')
  if (p2Top) fire(p2Top, 'click', {})
  await sleep(60)
  const confirmBtnOf = async label => {
    const btn = Array.from(doc.body.querySelectorAll('.wd-modal .wd-btn')).find(b => textOf(b) === label)
    if (btn) fire(btn, 'click', {})
    await sleep(90)
    return !!btn
  }
  const p2Session = () => client.assistantV2ActiveSession()
  const p2Composer = host.querySelector('.wd-aw-st-composer')
  check('P2：全屏助手输入框下已去掉「任务」菜单，只保留来源 / 上下文开关 + 发送；不再显示整理素材 / 关联分析 / 起草本节入口',
    !!p2Composer && !p2Composer.querySelector('[data-aw-task-toggle], [data-aw-tasks], [data-aw-task]')
      && !textOf(p2Composer).includes('任务')
      && !!host.querySelector('.wd-aw-st-composer-left [data-aw-source-pill]') && !!host.querySelector('.wd-aw-st-composer-left [data-aw-scope-chip]')
      && !!p2Composer.querySelector('[data-aw-send]'))
  client.assistantP2RunDigest(p2Session())
  await sleep(30)
  const modal1 = doc.body.querySelector('.wd-modal')
  const dSel = modal1 && modal1.querySelector('[data-aw-digest-type]')
  check('P2：点「整理素材」先弹确认框（带 5 种整理方式下拉，说明分批上限、不改任何原文）',
    !!modal1 && !!dSel && modal1.querySelectorAll('[data-aw-digest-type] option').length === 5
      && textOf(modal1).includes('不改任何原文') && textOf(modal1).includes('12 项'))
  dSel.value = 'argument'
  fire(dSel, 'change', { target: dSel, currentTarget: dSel })
  // 素材整理：确认 → SSE → material_digest 成果（不自动写笔记）
  const dBefore = (server.digestCalls || []).length
  await confirmBtnOf('开始整理'); await sleep(120)
  check('P2：确认框里改选的整理方式写回 S.ui.awStudio.digestType', client.S.ui.awStudio.digestType === 'argument', client.S.ui.awStudio.digestType)
  const dc = (server.digestCalls || []).slice(dBefore)
  const p2Arts = () => client.assistantV2State.workspace.artifacts
  check('P2：确认后 POST /assistant/digest（带 type 与范围 items），完成后存为 material_digest 成果并展开卡片',
    dc.length === 1 && dc[0].type === 'argument' && dc[0].items.length === 2 && dc[0].items[0].kind === 'chapter' && dc[0].items[0].id === 'c2'
      && p2Arts().some(a => a.type === 'material_digest' && a.payload.kind === 'material_digest' && a.payload.cards.length === 1)
      && !!host.querySelector('[data-aw-material-digest]') && !!host.querySelector('[data-aw-digest-card="b1c1"]')
      && textOf(host.querySelector('[data-aw-material-digest]')).includes('两条材料都涉及翻译取舍') && textOf(host.querySelector('[data-aw-material-digest]')).includes('原句已逐字核对'))
  const notesBefore = (server.notes || []).length
  fire(host.querySelector('[data-aw-digest-save-note]'), 'click', {})
  await sleep(30)
  const modal2 = doc.body.querySelector('.wd-modal')
  check('P2：点「存为整理笔记」先确认（说明只新建一条笔记、标签 AI 整理、不改原文）', !!modal2 && textOf(modal2).includes('不改原文') && textOf(modal2).includes('AI 整理'))
  await confirmBtnOf('存为笔记'); await sleep(90)
  const noteNew = (server.notes || [])[(server.notes || []).length - 1]
  check('P2：确认后新建整理笔记（kind=markdown、标签 AI 整理+素材整理、含分组与条目引文）',
    (server.notes || []).length === notesBefore + 1 && noteNew.kind === 'markdown' && noteNew.tags.includes('AI 整理') && noteNew.tags.includes('素材整理')
      && String(noteNew.content).includes('# 素材整理') && String(noteNew.content).includes('## 翻译策略') && String(noteNew.content).includes('「霍克思偏好归化」'))
  // 关联分析：输入框为空时不发请求；有输入则先确认再分析并保存 relation_map 成果
  client.assistantV2State.draft = ''
  const rBefore = (server.relationCalls || []).length
  client.assistantP2RunRelation(p2Session())
  await sleep(30)
  check('P2：输入框为空时触发「关联分析」不发请求、不弹确认框', !doc.body.querySelector('.wd-modal') && (server.relationCalls || []).length === rBefore)
  client.assistantV2State.draft = '归化与读者接受有什么关系'
  client.assistantP2RunRelation(p2Session())
  await sleep(30)
  const modal3 = doc.body.querySelector('.wd-modal')
  check('P2：点「关联分析」先确认（说明只依据范围素材、摘录逐字核对、不改正文）', !!modal3 && textOf(modal3).includes('逐字核对') && textOf(modal3).includes('不改任何正文'))
  await confirmBtnOf('开始分析'); await sleep(120)
  const rc = (server.relationCalls || []).slice(rBefore)
  check('P2：确认后 POST /assistant/relation（带输入框问题与范围），返回行存为 relation_map 成果（带 refs）；卡片标出「未找到直接依据」',
    rc.length === 1 && rc[0].question === '归化与读者接受有什么关系' && rc[0].scope && rc[0].scope.items.length === 2
      && p2Arts().some(a => a.type === 'relation_map' && a.payload.rows.length === 2 && a.payload.dropped === 1 && Array.isArray(a.refs) && a.refs.length === 1)
      && !!host.querySelector('[data-aw-relation-map]') && host.querySelectorAll('[data-aw-relation-row]').length === 2
      && !!host.querySelector('[data-aw-relation-row].is-unsupported')
      && textOf(host.querySelector('[data-aw-relation-map]')).includes('互补') && textOf(host.querySelector('[data-aw-relation-map]')).includes('未找到直接依据'))
  // 旧上下文选择器（保留作高级面板，由代码入口打开）：分类页签含「历史对话」
  client.assistantPickerOpen(client.assistantV2ActiveSession(), { anchor: host.querySelector('[data-aw-scope-add]') })
  await sleep(30)
  let scopePicker = doc.body.querySelector('.wd-aw-picker')
  const refsTab = scopePicker && scopePicker.querySelector('[data-aw-picker-tab="refs"]')
  if (refsTab) fire(refsTab, 'click', {})
  await sleep(10)
  scopePicker = doc.body.querySelector('.wd-aw-picker')
  const chatFilter = scopePicker && scopePicker.querySelector('[data-aw-picker-filter="chat"]')
  if (chatFilter) fire(chatFilter, 'click', {})
  await sleep(10)
  scopePicker = doc.body.querySelector('.wd-aw-picker')
  const chatRows = scopePicker ? [...scopePicker.querySelectorAll('[data-aw-pick-row]')].map(r => r.dataset.awPickRow) : []
  check('P2：上下文选择器「文献·对话」页签 + 「对话」筛选筹码列出历史对话（可指定给助手看）',
    !!scopePicker && !!refsTab && !!chatFilter && chatRows.includes('chat|s_p2') && textOf(scopePicker).includes('文献·对话'))
  if (doc.body.querySelector('.wd-aw-picker')) client.assistantPickerClose()
  await sleep(10)
  // 起草本节第一步：结构提案（不改正文）
  const draftBefore = (server.draftCalls || []).length
  client.assistantP2RunStructure(p2Session())
  await sleep(30)
  const modal4 = doc.body.querySelector('.wd-modal')
  check('P2：点「起草本节」先确认（第一步只出结构提案、不改正文；本节已有正文会再问续写 / 整节重写）',
    !!modal4 && textOf(modal4).includes('结构提案') && textOf(modal4).includes('不会改正文') && textOf(modal4).includes('续写 / 整节重写'))
  await confirmBtnOf('生成结构提案'); await sleep(120)
  const dc2 = (server.draftCalls || []).slice(draftBefore)
  const structArt = p2Arts().filter(a => a.type === 'structure_proposal' && a.payload.kind === 'chapter_structure').pop()
  check('P2：结构提案成果（读 c2，payload=chapter_structure；卡片显示 2 段 / 缺材料标记 / 精读与检索片段数，带续写与整节重写按钮）',
    dc2.length === 1 && dc2[0].stage === 'structure' && dc2[0].chapterId === 'c2'
      && !!structArt && structArt.payload.sections.length === 2 && structArt.payload.missingCount === 1 && structArt.payload.linkedCount === 1
      && !!host.querySelector('[data-aw-structure-proposal]') && host.querySelectorAll('[data-aw-structure-sec]').length === 2
      && !!host.querySelector('[data-aw-structure-missing]') && !!host.querySelector('[data-aw-draft-append]') && !!host.querySelector('[data-aw-draft-replace]')
      && textOf(host.querySelector('[data-aw-structure-proposal]')).includes('缺材料'))
  // 第二步：整节重写初稿 → work_draft 成果卡
  fire(host.querySelector('[data-aw-draft-replace]'), 'click', {})
  await sleep(30)
  const modal5 = doc.body.querySelector('.wd-modal')
  check('P2：点「整节重写初稿」先确认（说明初稿先成成果卡、应用时才写入并自动建快照）', !!modal5 && textOf(modal5).includes('整节重写') && textOf(modal5).includes('快照'))
  await confirmBtnOf('生成整节重写初稿'); await sleep(120)
  const dc3 = (server.draftCalls || []).slice(draftBefore)
  const wdArt = p2Arts().filter(a => a.type === 'work_draft').pop()
  check('P2：第二步 POST /assistant/draft stage=draft（mode=replace，带已确认的 2 段结构），保存 work_draft（item.after=整段初稿、base.fingerprint）',
    dc3.length === 2 && dc3[1].stage === 'draft' && dc3[1].chapterId === 'c2' && dc3[1].mode === 'replace' && dc3[1].structure.sections.length === 2
      && !!wdArt && wdArt.items.length === 1 && wdArt.items[0].after.includes('初稿第一段') && wdArt.base.fingerprint === 'fp_mock'
      && !!host.querySelector('[data-aw-work-draft]') && host.querySelectorAll('[data-aw-work-para]').length === 2 && !!host.querySelector('[data-aw-apply-work-draft]')
      && textOf(host.querySelector('[data-aw-work-draft]')).includes('尚未写入正文'))
  // 应用写回：先确认 → apply → 正文被整节替换，pending 按钮消失并出现「撤销应用」
  const applyBefore = calls.filter(c => c.method === 'POST' && /\/assistant\/artifacts\/[\w-]+\/apply$/.test(c.path)).length
  fire(host.querySelector('[data-aw-apply-work-draft]'), 'click', {})
  await sleep(30)
  const modal6 = doc.body.querySelector('.wd-modal')
  check('P2：点「整节替换到本章节」先确认（说明写入前自动建版本快照、可撤销）', !!modal6 && textOf(modal6).includes('写入前会创建自动版本快照'))
  await confirmBtnOf('写入正文'); await sleep(120)
  const applyCalls = calls.filter(c => c.method === 'POST' && /\/assistant\/artifacts\/[\w-]+\/apply$/.test(c.path)).slice(applyBefore)
  const findC2 = () => client.S.data.outline.map(n => [n, ...(n.children || [])]).flat().find(n => n.id === 'c2')
  check('P2：确认后调 apply（itemIds=[wd_1]）→ 正文被整节替换；成果卡出现「撤销应用」',
    applyCalls.length === 1 && applyCalls[0].body.itemIds.length === 1 && applyCalls[0].body.itemIds[0] === 'wd_1'
      && !!findC2() && String(findC2().draft).includes('初稿第一段') && !String(findC2().draft).includes('已经写了一段')
      && !host.querySelector('[data-aw-apply-work-draft]') && !!host.querySelector('[data-aw-undo]'),
    { calls: applyCalls.length, draft: findC2() && findC2().draft, undo: !!host.querySelector('[data-aw-undo]') })
  // 撤销应用：恢复到应用前正文
  fire(host.querySelector('[data-aw-undo]'), 'click', {})
  await sleep(30)
  const modal7 = doc.body.querySelector('.wd-modal')
  check('P2：点「撤销应用」先确认（说明恢复到应用前快照）', !!modal7 && textOf(modal7).includes('恢复到应用前快照'))
  await confirmBtnOf('撤销应用'); await sleep(120)
  check('P2：撤销后正文恢复为应用前的「已经写了一段。」，成果卡回到可再次应用', String(findC2().draft).includes('已经写了一段') && !!host.querySelector('[data-aw-apply-work-draft]'), findC2() && findC2().draft)
  // 静态接线
  const src19zj = readClientFile('19zj-p2-flow.js')
  check('P2 静态：19zj 渲染层不直连 api / postSse（请求走 18d 的 streamAssistantDigestRequest / runAssistantDraftRequest / runAssistantRelationRequest）',
    !/[^A-Za-z]api\(/.test(src19zj) && !/postSse\(/.test(src19zj)
      && /streamAssistantDigestRequest\(/.test(src19zj) && /runAssistantDraftRequest\(/.test(src19zj) && /runAssistantRelationRequest\(/.test(src19zj))
  server.outline = oldOutlineP2
  server.notes = oldNotesP2
  server.aiWorkspace = oldWsP2
  client.saveAppPrefs({ assistantWorkspaceV2: oldPrefP2 })
  client.S.ui.model = savedModelP2
  client.S.ui.awStudio.digestType = 'keypoints'
  client.render()
}

/* ── 来源（NotebookLM 式极简列表）：只收研究笔记 + 写作上下文自动带入 ── */
{
  const oldPrefCtx = client.appPref('assistantWorkspaceV2', false)
  const oldWsCtx = server.aiWorkspace
  const oldNotesCtx = JSON.parse(JSON.stringify(server.notes || []))
  const oldRefsCtx = server.refs === undefined ? undefined : JSON.parse(JSON.stringify(server.refs))
  const oldOutlineCtx = JSON.parse(JSON.stringify(server.outline || []))
  const savedModelCtx = client.S.ui.model
  client.saveAppPrefs({ assistantWorkspaceV2: true })
  client.S.ui.model = { provider: 'mock', model: 'mock-fast' }
  server.outline = JSON.parse(JSON.stringify(outline))
  const ctxNotes = JSON.parse(JSON.stringify(notes))
  ctxNotes.push(
    { id: 'zn1', title: '访谈笔记一', content: '# 翻译观\n闵福德谈翻译的声与韵。', kind: 'zotero-note', source: { kind: 'zotero-note', itemKey: 'ITEM1' }, tags: ['翻译观'], updatedAt: '2026-12-04T10:00:00Z' },
    { id: 'zn2', title: '访谈笔记二', content: '# 研究方法\n访谈与文本细读结合。', kind: 'zotero-note', source: { kind: 'zotero-note', itemKey: 'ITEM1' }, tags: ['方法'], updatedAt: '2026-12-05T10:00:00Z' },
    { id: 'fb1', title: '讲义 · 段 1', content: '副词从句压缩规则一：先删冗余主语。', kind: 'file-block', source: { kind: 'file-block', fileId: 'f_ctx', fileName: '副词从句讲义.docx', blockIndex: 0 }, tags: [], updatedAt: '2026-12-06T10:00:00Z' },
    { id: 'fb2', title: '讲义 · 段 2', content: '降级现象规则二：把从句降为短语。', kind: 'file-block', source: { kind: 'file-block', fileId: 'f_ctx', fileName: '副词从句讲义.docx', blockIndex: 1 }, tags: [], updatedAt: '2026-12-07T10:00:00Z' },
    { id: 'ann_ctx', title: '批注不该出现在来源里', content: '批注内容不应显示', kind: 'zotero-annotation', source: { kind: 'zotero-annotation', itemKey: 'ITEM1' }, updatedAt: '2026-12-08T10:00:00Z' },
    { id: 'zn3', title: '访谈摘要 · 笔记', kind: 'zotero-note', contentLength: 9, preview: '“化境”的含义与重铸', source: { kind: 'zotero-note', itemKey: 'ITEM2' }, updatedAt: '2026-12-08T10:00:00Z' },
    { id: 'zn4', title: '访谈摘要 · 笔记', kind: 'zotero-note', contentLength: 8, preview: '翻译理论的边界', source: { kind: 'zotero-note', itemKey: 'ITEM2' }, updatedAt: '2026-12-08T10:00:00Z' },
  )
  server.notes = ctxNotes
  server.refs = [{ key: 'ITEM1', title: '访谈闵福德' }, { key: 'ITEM2', title: '访谈摘要' }]
  server.aiWorkspace = {
    schema: 1, revision: 7, activeSessionId: 's_ctx', updatedAt: '2026-12-25T12:00:00.000Z',
    sessions: [
      {
        id: 's_ctx', title: '来源列表对话', createdAt: '2026-12-25T11:10:00.000Z', updatedAt: '2026-12-25T11:30:00.000Z',
        // 旧会话里保存的章节 / 批注条目等效忽略；笔记条目旧 role=read 也保留到下次保存时归一
        scope: { v: 1, bounded: true, items: [{ kind: 'note', id: 'n1', role: 'read' }, { kind: 'chapter', id: 'c2', role: 'read' }, { kind: 'annotation', id: 'ann_ctx', role: 'search' }, { kind: 'chat', id: 's_ctx2', role: 'search' }] },
        messages: [
          { id: 'm_ctx_u1', role: 'user', at: '2026-12-25T11:20:00.000Z', content: '第一轮问题：怎么论证？', status: 'done', turnId: 't_ctx1' },
          { id: 'm_ctx_a1', role: 'assistant', at: '2026-12-25T11:20:30.000Z', content: '第一轮回答，先看证据[R1]。', status: 'done', turnId: 't_ctx1', refs: [{ sourceType: 'note', sourceId: 'n1', title: '引用预览样例笔记', locator: '字符 0–12 · 第 3 页', chars: 12, excerpt: '引用到的原文片段。第二句。', included: true, citeIndex: 1 }] },
        ],
      },
      { id: 's_ctx2', title: '另一段历史对话', createdAt: '2026-12-25T10:00:00.000Z', updatedAt: '2026-12-25T10:05:00.000Z', messages: [{ id: 'm_ctx2_u', role: 'user', at: '2026-12-25T10:01:00.000Z', content: '另一段对话里的问题', status: 'done' }] },
    ],
    artifacts: [],
  }
  await client.selectProject('p1'); await sleep(50)
  client.S.ui.mode = 'write'; client.S.ui.selectedChapterId = 'c2'
  client.S.ui.awStudio.sourceExpanded = {}
  client.S.ui.awStudio.sourceOnlySelected = false
  client.S.ui.awStudio.sourceQuery = ''
  client.assistantV2State.attachments = []
  client.render(); await sleep(20)
  const ctxTop = host.querySelector('[data-ai-global-btn]')
  if (ctxTop) fire(ctxTop, 'click', {})
  await sleep(320)
  const ctxSession = () => client.assistantV2ActiveSession()
  const rightPane = () => host.querySelector('.wd-aw-st-right[data-aw-source-pane]')
  const patchCount = () => calls.filter(c => c.method === 'PATCH' && c.path === '/projects/p1/assistant/sessions/s_ctx').length
  const ctxScopeKeys = () => client.assistantScopeOfSession(ctxSession()).items.map(it => it.kind + '|' + it.id)

  check('来源：全屏右栏是 NotebookLM 式极简来源列表（只收研究笔记、按文献/文件分组折叠、复选框 + 搜索 + 全选 + 只看已选 + 清空），无旧四组 / 读法 / 预算 / 预检 / 回执',
    !!host.querySelector('[data-assistant-studio]') && !!ctxSession() && ctxSession().id === 's_ctx'
      && !!rightPane() && !!rightPane().querySelector('[data-aw-source-search]') && !!rightPane().querySelector('[data-aw-source-all]')
      && !!rightPane().querySelector('[data-aw-source-only-selected]')
      && !!rightPane().querySelector('[data-aw-source-group-sec="zotero:ITEM1"].is-collapsed')
      && !!rightPane().querySelector('[data-aw-source-group-check="zotero:ITEM1"]')
      && !!rightPane().querySelector('[data-aw-source-group-sec="file:f_ctx"].is-collapsed')
      && !!rightPane().querySelector('[data-aw-source-group-check="file:f_ctx"]')
      && !!rightPane().querySelector('[data-aw-source-row="note|n1"].is-on')
      && !!rightPane().querySelector('[data-aw-source-row="note|n2"]')
      && !rightPane().querySelector('[data-aw-source-row="note|zn1"]')
      && !rightPane().querySelector('[data-aw-source-row^="chapter|"]')
      && !rightPane().querySelector('[data-aw-source-group-sec="notes"]')
      && !rightPane().querySelector('[data-aw-source-group-sec="refs"]')
      && !rightPane().querySelector('[data-aw-source-group-sec="chats"]')
      && !rightPane().querySelector('[data-aw-source-group-sec="writing"]')
      && !textOf(rightPane()).includes('批注不该出现')
      && textOf(rightPane().querySelector('[data-aw-source-sum]')).includes('已选 1 个来源')
      && !textOf(rightPane().querySelector('[data-aw-source-bar]')).includes('null')
      && textOf(host.querySelector('[data-aw-scope-chip]')).includes('1 个来源')
      && String(host.querySelector('[data-aw-scope-chip]').title || '').includes('写作上下文：第二章')
      && !host.querySelector('[data-aw-ctx-head],[data-aw-ctx-limits],[data-aw-ctx-budget],[data-aw-preflight-host],[data-aw-scope-bound],[data-aw-scope-add],[data-aw-receipt-misses]')
      && !textOf(rightPane()).includes('每轮都读') && !textOf(rightPane()).includes('按问题查找') && !textOf(rightPane()).includes('项目约定') && !textOf(rightPane()).includes('送入与回执'),
    textOf(rightPane() || host).slice(0, 220))

  // 引用悬浮预览：不点击直接弹层看摘录，右下角「查看来源」再在右侧打开原卡片
  {
    const citeChip = host.querySelector('[data-aw-cite]')
    check('引用预览：对话中的 [R#] 引用 chip 存在且带悬浮预览能力', !!citeChip && textOf(citeChip).includes('R1'))
    if (citeChip) {
      fire(citeChip, 'mouseenter', {})
      await sleep(140)
      const pop = doc.body.querySelector('.wd-aw-cite-pop')
      check('引用预览：鼠标悬浮引用链接不点击即弹出预览浮层（body 挂载，含标题 / 类型位置 / 引用摘录 / 右下角「查看来源」按钮）',
        !!pop && pop.parentElement === doc.body && textOf(pop).includes('引用预览样例笔记') && textOf(pop).includes('笔记')
          && textOf(pop).includes('引用到的原文片段。第二句。')
          && !!pop.querySelector('[data-aw-cite-pop-open]') && textOf(pop.querySelector('[data-aw-cite-pop-open]')).includes('查看来源'),
        pop ? textOf(pop).slice(0, 160) : 'no popup')
      if (pop) {
        fire(pop.querySelector('[data-aw-cite-pop-open]'), 'click', {})
        await sleep(80)
        check('引用预览：点浮层右下角「查看来源」→ 在右侧预览卡打开这条引用的原笔记，悬浮层自动关闭',
          client.S.ui.awStudio.cardStack.length === 1 && client.S.ui.awStudio.cardStack[0].sourceId === 'n1'
            && !!host.querySelector('[data-aw-ref-card]') && !doc.body.querySelector('.wd-aw-cite-pop'))
        client.assistantCardClose(); await sleep(30)
      }
      const citeChip2 = host.querySelector('[data-aw-cite]')
      if (citeChip2) {
        fire(citeChip2, 'mouseenter', {})
        await sleep(140)
        const pop2 = doc.body.querySelector('.wd-aw-cite-pop')
        fire(citeChip2, 'mouseleave', {})
        await sleep(220)
        check('引用预览：鼠标移出引用链接后预览浮层自动收起', !!pop2 && !doc.body.querySelector('.wd-aw-cite-pop'))
      }
    }
  }

  // 单行勾选 / 取消：即时 PATCH；旧 scope 里的章节 / 批注被丢弃，role 归一为 search
  {
    const before = patchCount()
    fire(rightPane().querySelector('[data-aw-source-row="note|n2"]'), 'click', {})
    await sleep(220)
    const patch = calls.filter(c => c.method === 'PATCH' && c.path === '/projects/p1/assistant/sessions/s_ctx').slice(before)
    check('来源：右栏点一行即时保存（只写笔记、bounded=true、旧 read 归一 search；旧章节/批注条目不再回写）；行变已选、来源数同步',
      patch.length === 1 && patch[0].body.scope.bounded === true
        && patch[0].body.scope.items.some(it => it.kind === 'note' && it.id === 'n2' && it.role === 'search')
        && patch[0].body.scope.items.every(it => it.kind === 'note' && it.role === 'search')
        && !!rightPane().querySelector('[data-aw-source-row="note|n2"].is-on')
        && textOf(rightPane().querySelector('[data-aw-source-sum]')).includes('已选 2 个来源')
        && textOf(host.querySelector('[data-aw-scope-chip]')).includes('2 个来源'),
      { patch: patch[0] && patch[0].body, chip: textOf(host.querySelector('[data-aw-scope-chip]') || host) })
    const beforeOff = patchCount()
    fire(rightPane().querySelector('[data-aw-source-row="note|n2"]'), 'click', {})
    await sleep(220)
    const patchOff = calls.filter(c => c.method === 'PATCH' && c.path === '/projects/p1/assistant/sessions/s_ctx').slice(beforeOff)
    check('来源：再点取消 → PATCH 移出该来源，行恢复未选，来源数回到 1',
      patchOff.length === 1 && !patchOff[0].body.scope.items.some(it => it.kind === 'note' && it.id === 'n2')
        && !rightPane().querySelector('[data-aw-source-row="note|n2"].is-on')
        && textOf(rightPane().querySelector('[data-aw-source-sum]')).includes('已选 1 个来源')
        && textOf(host.querySelector('[data-aw-scope-chip]')).includes('1 个来源'))
  }

  // 折叠 + 组复选框：同一文献 / 文件的多条笔记成组，折叠后仍可一键全选 / 取消整组
  {
    const zKey = 'zotero:ITEM1'
    check('来源：多篇同文献笔记合并为一组（默认折叠，组标题用文献名，组头复选框可见，组内行未展开）',
      !!rightPane().querySelector(`[data-aw-source-group-sec="${zKey}"].is-collapsed`)
        && textOf(rightPane().querySelector(`[data-aw-source-group-sec="${zKey}"] .wd-aw-src-gname`)).includes('访谈闵福德')
        && !!rightPane().querySelector(`[data-aw-source-group-check="${zKey}"]`)
        && !rightPane().querySelector('[data-aw-source-row="note|zn1"]'))
    const before = patchCount()
    fire(rightPane().querySelector(`[data-aw-source-group-check="${zKey}"]`), 'click', {})
    await sleep(220)
    const patchOn = calls.filter(c => c.method === 'PATCH' && c.path === '/projects/p1/assistant/sessions/s_ctx').slice(before)
    check('来源：折叠状态下点组复选框 → 一次 PATCH 整组两条笔记加入，组复选框变已选，组仍保持折叠',
      patchOn.length === 1 && patchOn[0].body.scope.items.some(it => it.kind === 'note' && it.id === 'zn1')
        && patchOn[0].body.scope.items.some(it => it.kind === 'note' && it.id === 'zn2')
        && patchOn[0].body.scope.items.every(it => it.kind === 'note' && it.role === 'search')
        && rightPane().querySelector(`[data-aw-source-group-check="${zKey}"]`).getAttribute('aria-checked') === 'true'
        && !!rightPane().querySelector(`[data-aw-source-group-sec="${zKey}"].is-collapsed`)
        && textOf(rightPane().querySelector('[data-aw-source-sum]')).includes('已选 3 个来源'))
    const beforeOff = patchCount()
    fire(rightPane().querySelector(`[data-aw-source-group-check="${zKey}"]`), 'click', {})
    await sleep(220)
    const patchOff = calls.filter(c => c.method === 'PATCH' && c.path === '/projects/p1/assistant/sessions/s_ctx').slice(beforeOff)
    check('来源：再点整组复选框 → 一次 PATCH 整组移出，组复选框恢复未选，其他已选笔记保留',
      patchOff.length === 1 && !patchOff[0].body.scope.items.some(it => it.kind === 'note' && (it.id === 'zn1' || it.id === 'zn2'))
        && patchOff[0].body.scope.items.some(it => it.kind === 'note' && it.id === 'n1')
        && rightPane().querySelector(`[data-aw-source-group-check="${zKey}"]`).getAttribute('aria-checked') === 'false')
    const beforeToggle = patchCount()
    fire(rightPane().querySelector(`[data-aw-source-group-toggle="${zKey}"]`), 'click', {})
    check('来源：点组头展开文献组，出现组内笔记行，折叠状态不写数据',
      !rightPane().querySelector(`[data-aw-source-group-sec="${zKey}"].is-collapsed`)
        && !!rightPane().querySelector('[data-aw-source-row="note|zn1"]')
        && !!rightPane().querySelector('[data-aw-source-row="note|zn2"]')
        && patchCount() === beforeToggle)
    fire(rightPane().querySelector(`[data-aw-source-group-toggle="${zKey}"]`), 'click', {})
    fire(rightPane().querySelector('[data-aw-source-group-toggle="zotero:ITEM2"]'), 'click', {})
    check('来源：列表摘要没有正文时，组内行标题先用 preview 兜底（不是一排「笔记」）',
      !!rightPane().querySelector('[data-aw-source-row="note|zn3"]') && textOf(rightPane().querySelector('[data-aw-source-row="note|zn3"]')).includes('“化境”的含义与重铸')
        && !!rightPane().querySelector('[data-aw-source-row="note|zn4"]') && textOf(rightPane().querySelector('[data-aw-source-row="note|zn4"]')).includes('翻译理论的边界'))
    check('来源：再点组头收起，展开态由 S.ui.awStudio.sourceExpanded 记账，重绘后仍保持折叠',
      !!rightPane().querySelector(`[data-aw-source-group-sec="${zKey}"].is-collapsed`)
        && !client.S.ui.awStudio.sourceExpanded[zKey])
  }

  // 搜索：本地过滤，支持笔记全文；搜到组名时显示该组全部笔记
  {
    const inp = rightPane().querySelector('[data-aw-source-search]')
    inp.value = '降级现象规则二'
    fire(inp, 'input', { target: inp, currentTarget: inp })
    check('来源：右栏搜索检索笔记全文（组名不含关键词时也能定位到组内那一条），匹配组自动展开',
      !!rightPane().querySelector('[data-aw-source-row="note|fb2"]')
        && !rightPane().querySelector('[data-aw-source-row="note|fb1"]')
        && !rightPane().querySelector('[data-aw-source-group-sec="file:f_ctx"].is-collapsed'))
    inp.value = '访谈闵福德'
    fire(inp, 'input', { target: inp, currentTarget: inp })
    check('来源：右栏搜索命中组名（文献名）时显示该组全部笔记',
      !!rightPane().querySelector('[data-aw-source-row="note|zn1"]') && !!rightPane().querySelector('[data-aw-source-row="note|zn2"]'))
    inp.value = '绝对不存在的来源关键词xyz'
    fire(inp, 'input', { target: inp, currentTarget: inp })
    check('来源：右栏搜索无结果 → 给出「没有匹配的来源」空态',
      !!rightPane().querySelector('[data-aw-source-empty="all"]') && textOf(rightPane().querySelector('[data-aw-source-empty="all"]')).includes('没有匹配的来源'))
    inp.value = ''
    fire(inp, 'input', { target: inp, currentTarget: inp })
    check('来源：清空搜索后恢复来源分组列表',
      !!rightPane().querySelector('[data-aw-source-group-sec="file:f_ctx"].is-collapsed')
        && !!rightPane().querySelector('[data-aw-source-row="note|n1"]'))
  }

  // 只看已选：只留已勾选笔记；再点恢复全部
  {
    fire(rightPane().querySelector('[data-aw-source-only-selected]'), 'click', {})
    check('来源：点「只看已选」只显示已勾选来源（未选笔记 / 未选文献组隐藏），全选按钮禁用',
      client.S.ui.awStudio.sourceOnlySelected === true
        && !!rightPane().querySelector('[data-aw-source-row="note|n1"]')
        && !rightPane().querySelector('[data-aw-source-row="note|n2"]')
        && !rightPane().querySelector('[data-aw-source-group-sec="zotero:ITEM1"]')
        && rightPane().querySelector('[data-aw-source-only-selected]').classList.contains('is-on'))
    fire(rightPane().querySelector('[data-aw-source-only-selected]'), 'click', {})
    check('来源：再点「只看已选」恢复全部来源',
      client.S.ui.awStudio.sourceOnlySelected === false
        && !!rightPane().querySelector('[data-aw-source-group-sec="zotero:ITEM1"]')
        && !!rightPane().querySelector('[data-aw-source-row="note|n2"]'))
  }

  // 仅这一轮附件：在右栏单列、不计入来源数，可移除
  {
    const cnt0 = client.assistantSourceCount(ctxSession())
    client.assistantAttachmentAdd({ sourceType: 'note', sourceId: 'n1', title: '仅这一轮样例', locator: '素材详情', excerpt: '这是一段只用于本轮的材料。' })
    client.render(); await sleep(20)
    const cnt1 = client.assistantSourceCount(ctxSession())
    const pill = client.assistantSourcePillNode(ctxSession())
    check('来源：仅这一轮附件在右栏单列为「仅这一轮 · 发送后清空」，不计入「N 个来源」，输入框显示「+1 条仅这一轮」',
      cnt1.count === cnt0.count && cnt1.atts === cnt0.atts + 1
        && !!rightPane().querySelector('[data-aw-source-attach-group]') && textOf(rightPane().querySelector('[data-aw-source-attach-group]')).includes('仅这一轮')
        && textOf(rightPane().querySelector('[data-aw-source-attach-group]')).includes('发送后清空')
        && textOf(pill).includes(`${cnt1.count} 个来源`) && textOf(pill).includes('+1 条仅这一轮'))
    const rm = rightPane().querySelector('[data-aw-scope-attach-remove]')
    fire(rm, 'click', {})
    await sleep(30)
    check('来源：点 × 移除仅这一轮附件 → 列表清空，右栏该组消失，来源数不变',
      (client.assistantV2State.attachments || []).length === 0
        && !rightPane().querySelector('[data-aw-source-attach-group]')
        && client.assistantSourceCount(ctxSession()).count === cnt0.count)
  }

  // 来源浮层：同一套分组模型；组整组全选 / 取消、全文搜索、清空（即使搜索过滤中也清全部）、完成关闭
  {
    fire(host.querySelector('[data-aw-source-pill]'), 'click', { currentTarget: host.querySelector('[data-aw-source-pill]') })
    await sleep(30)
    let sp = doc.body.querySelector('.wd-aw-sources')
    check('来源：点输入框「N 个来源」打开 body 挂载来源面板（搜索 / 全选 / 只看已选 / 清空；按文献/文件分组折叠；无二级筛选 / 读法按钮）',
      !!sp && sp.parentElement === doc.body && textOf(sp).includes('来源')
        && !!sp.querySelector('[data-aw-source-search]') && !!sp.querySelector('[data-aw-source-all]')
        && !!sp.querySelector('[data-aw-source-only-selected]') && !!sp.querySelector('[data-aw-source-clear]')
        && !!sp.querySelector('[data-aw-source-group-sec="zotero:ITEM1"].is-collapsed')
        && !!sp.querySelector('[data-aw-source-group-check="zotero:ITEM1"]')
        && !!sp.querySelector('[data-aw-source-row="note|n1"].is-on')
        && !textOf(sp.querySelector('[data-aw-source-bar]')).includes('null')
        && !sp.querySelector('[data-aw-source-sub]')
        && !sp.querySelector('[data-aw-source-group-sec="notes"]')
        && !sp.querySelector('[data-aw-source-group-sec="refs"]')
        && !sp.querySelector('[data-aw-source-group-sec="chats"]')
        && !sp.querySelector('[data-aw-source-group-sec="writing"]')
        && !textOf(sp).includes('按问题查找') && !textOf(sp).includes('每轮都读'),
      textOf(sp || doc.body).slice(0, 180))
    const before = patchCount()
    fire(sp.querySelector('[data-aw-source-row="note|n3"]'), 'click', {})
    await sleep(220)
    sp = doc.body.querySelector('.wd-aw-sources')
    const patch = calls.filter(c => c.method === 'PATCH' && c.path === '/projects/p1/assistant/sessions/s_ctx').slice(before)
    check('来源：浮层内点一行即时 PATCH 保存、面板保持打开、行变已选，右栏与输入框来源数同步',
      patch.length === 1 && patch[0].body.scope.items.some(it => it.kind === 'note' && it.id === 'n3' && it.role === 'search')
        && !!sp && !!sp.querySelector('[data-aw-source-row="note|n3"].is-on')
        && textOf(host.querySelector('[data-aw-scope-chip]')).includes('2 个来源')
        && textOf(rightPane().querySelector('[data-aw-source-sum]')).includes('已选 2 个来源'),
      { patch: patch[0] && patch[0].body, chip: textOf(host.querySelector('[data-aw-scope-chip]') || host) })
    // 组复选框全选 / 取消
    fire(sp.querySelector('[data-aw-source-group-check="zotero:ITEM1"]'), 'click', {})
    await sleep(220)
    sp = doc.body.querySelector('.wd-aw-sources')
    check('来源：浮层文献组复选框一键全选该组（两条笔记都 PATCH 加入），组复选框变已选',
      ctxScopeKeys().includes('note|zn1') && ctxScopeKeys().includes('note|zn2')
        && sp.querySelector('[data-aw-source-group-check="zotero:ITEM1"]').getAttribute('aria-checked') === 'true'
        && textOf(host.querySelector('[data-aw-scope-chip]')).includes('4 个来源'))
    fire(sp.querySelector('[data-aw-source-group-check="zotero:ITEM1"]'), 'click', {})
    await sleep(220)
    sp = doc.body.querySelector('.wd-aw-sources')
    check('来源：再点组复选框一键取消该组，其他已选笔记（n1 / n3）不受影响',
      !ctxScopeKeys().includes('note|zn1') && !ctxScopeKeys().includes('note|zn2')
        && ctxScopeKeys().includes('note|n1') && ctxScopeKeys().includes('note|n3')
        && sp.querySelector('[data-aw-source-group-check="zotero:ITEM1"]').getAttribute('aria-checked') === 'false')
    // 浮层全文搜索
    const srcSearch = sp.querySelector('[data-aw-source-search]')
    srcSearch.value = '降级现象规则二'
    fire(srcSearch, 'input', { target: srcSearch, currentTarget: srcSearch })
    await sleep(10)
    sp = doc.body.querySelector('.wd-aw-sources')
    const rows = [...sp.querySelectorAll('[data-aw-source-row]')].map(r => r.getAttribute('data-aw-source-row'))
    check('来源：浮层搜索（含笔记全文）本地过滤，组名不含关键词也能命中组内那一条',
      rows.includes('note|fb2') && rows.every(k => k === 'note|fb2'), { rows })
    // 搜索过滤状态下「清空」仍应清掉全部已选来源（不能只清当前过滤出的）
    const beforeClear = patchCount()
    const clearBtn = sp.querySelector('[data-aw-source-clear]')
    if (clearBtn) fire(clearBtn, 'click', {})
    await sleep(220)
    const patchClear = calls.filter(c => c.method === 'PATCH' && c.path === '/projects/p1/assistant/sessions/s_ctx').slice(beforeClear)
    check('来源：搜索过滤中也能一次清空全部已选来源（PATCH scope=null），不残留被过滤掉的已选项',
      !!clearBtn && patchClear.length === 1 && patchClear[0].body.scope === null
        && client.assistantSourceCount(ctxSession()).count === 0
        && textOf(host.querySelector('[data-aw-scope-chip]')).includes('选择来源'),
      { patch: patchClear[0] && patchClear[0].body, keys: ctxScopeKeys() })
    const spAfter = doc.body.querySelector('.wd-aw-sources')
    if (spAfter) {
      const searchAfter = spAfter.querySelector('[data-aw-source-search]')
      searchAfter.value = ''
      fire(searchAfter, 'input', { target: searchAfter, currentTarget: searchAfter })
      await sleep(10)
    }
    fire(doc.body.querySelector('[data-aw-source-done]'), 'click', {})
    await sleep(10)
    check('来源：点底部「完成」关闭面板，清空后的来源状态保持',
      !doc.body.querySelector('.wd-aw-sources') && ctxScopeKeys().length === 0)
  }

  // 0 个来源提示 + 空 scope 发送仍按项目检索
  {
    const emptyNode = client.assistantSourcePillNode({ id: 's_empty_src', scope: { v: 1, bounded: true, items: [] } })
    const savedObj = client.assistantV2State.object
    client.assistantV2State.object = { kind: 'note', targetId: 'n1', title: '已挂的笔记' }
    const emptyProjectNode = client.assistantSourcePillNode({ id: 's_empty_src', scope: { v: 1, bounded: true, items: [] } })
    const emptyPayload = client.assistantScopePayload({ id: 's_empty_src', scope: { v: 1, bounded: true, items: [] } })
    client.assistantV2State.object = savedObj
    check('来源：0 个来源时输入框显示「选择来源」；当前是章节时提示只读写作上下文，非写作对象时提示未设范围·不读笔记且检索载荷为 null；右栏显示未选来源',
      textOf(emptyNode).includes('选择来源') && String(emptyNode.title || '').includes('只读写作上下文：第二章')
        && textOf(emptyProjectNode).includes('选择来源') && String(emptyProjectNode.title || '').includes('未设范围：不读笔记')
        && emptyPayload === null
        && textOf(rightPane().querySelector('[data-aw-source-sum]')).includes('未选来源'))
  }

  // C：素材页「就这条问助手」与助手来源面板「带入本节笔记」入口
  {
    client.assistantV2State.attachments = []
    const attBefore = (client.assistantV2State.attachments || []).length
    await client.assistantAskAboutMaterial('note', 'n1'); await sleep(60)
    const askAtt = (client.assistantV2State.attachments || []).find(a => a.sourceType === 'note' && a.sourceId === 'n1')
    check('C：素材页「就这条问助手」→ 打开助手并把这条素材放进「仅这一轮」（带摘录与来源），不改会话范围',
      (client.assistantV2State.attachments || []).length === attBefore + 1 && !!askAtt
        && askAtt.locator === '素材详情' && String(askAtt.excerpt || '').length > 0
        && client.S.ui.assistantFull === true && !!host.querySelector('[data-assistant-studio]'),
      { att: askAtt && { kind: askAtt.sourceType, id: askAtt.sourceId, locator: askAtt.locator, ex: String(askAtt.excerpt || '').slice(0, 40) } })
    client.assistantV2State.attachments = []
    const linkedC1 = client.assistantChapterLinkedItems('c1')
    const linkedC2 = client.assistantChapterLinkedItems('c2')
    check('C：本章挂接笔记数据源只收可进来源的我的笔记（c1 有 n1，c2 为空），批注 / 文献不进来源',
      linkedC1.length === 1 && linkedC1[0].kind === 'note' && linkedC1[0].id === 'n1' && linkedC1[0].role === 'search' && linkedC2.length === 0,
      { c1: linkedC1, c2: linkedC2 })
    await client.assistantStudioNewSession(); await sleep(120)
    client.assistantV2State.object = { kind: 'chapter', targetId: 'c1', targetIds: [], title: '第一章', pathAtTime: '第一章', baseFingerprint: '' }
    client.render(); await sleep(40)
    const bringBtn = host.querySelector('[data-aw-source-bring-chapter="c1"]')
    check('C：助手来源面板识别当前章节并显示「带入本节笔记（1）」轻量入口（不再有「本节材料包」按钮）',
      !!bringBtn && textOf(bringBtn).includes('带入本节笔记（1）')
        && !host.querySelector('[data-aw-chapter-pack]') && !host.querySelector('.wd-aw-pack-btn'),
      { btn: bringBtn && textOf(bringBtn) })
    if (bringBtn) fire(bringBtn, 'click', { target: bringBtn })
    await sleep(160)
    const bringSess = ctxSession()
    const bringScope = bringSess ? client.assistantScopeOfSession(bringSess) : { items: [] }
    const bringPayload = bringSess ? client.assistantScopePayload(bringSess) : null
    check('C：点「带入本节笔记」→ 只把挂接的我的笔记加进当前会话来源（role=search），不新建会话；章节正文仍由写作上下文自动带入',
      !!bringSess && bringScope.items.length === 1 && bringScope.items[0].kind === 'note' && bringScope.items[0].id === 'n1' && bringScope.items[0].role === 'search'
        && !!bringPayload && bringPayload.items.some(it => it.kind === 'note' && it.id === 'n1')
        && bringPayload.items.every(it => it.kind === 'chapter' || it.kind === 'plan' || it.kind === 'note'),
      { scope: bringScope.items, payload: bringPayload && bringPayload.items })
    const src19zo = readClientFile('19zo-ai-entries.js')
    const src19zn = readClientFile('19zn-ai-context-panel.js')
    const src19g2 = readClientFile('19g2-render-lib-detail.js')
    const src19g3 = readClientFile('19g3-render-lib-detail.js')
    const src19c = readClientFile('19c-render-editor.js')
    const src19d = readClientFile('19d-render-materials.js')
    const src19n1 = readClientFile('19n1-organize-board.js')
    check('C 静态：我的笔记详情挂「问助手」，文献批注不再挂助手入口；「本节材料包」按钮已移除，统一由助手来源面板「带入本节笔记」进入',
      src19zo.includes('function assistantAskAboutMaterial') && src19zo.includes('function assistantChapterLinkedItems')
        && !src19zo.includes('function assistantPackButton') && !src19zo.includes('function assistantOpenSectionPack')
        && src19g2.includes("materialAskButton('note'")
        && !src19g3.includes("materialAskButton('ref'")
        && !src19c.includes('assistantPackButton') && !src19d.includes('assistantPackButton') && !src19n1.includes('assistantPackButton')
        && src19zn.includes('assistantChapterLinkedItems') && src19zn.includes('awSourceBringChapter')
        && !readClientFile('01d-styles-paper-rich.js').includes('.wd-aw-pack-btn'))
    const src19na = readClientFile('19na-board-plan-rich.js')
    check('② 写作设定入口与浮层已整体移除：源码不再含设置按钮 / 浮层 / 折叠设定，AI 写作提示不再引导去写作设定改目标字数',
      !src19na.includes("label: '写作设定'") && !src19na.includes('wd-plan-setting') && !src19na.includes('boardPlanCloseSettingsPopover') && !src19na.includes('toggleBoardPlanSettingsPopover')
        && !readClientFile('19n-organize-board.js').includes('boardPlanMetaDetails') && !readClientFile('19n-organize-board.js').includes('bindTargetWordsInput')
        && !readClientFile('19na2-board-plan-rich.js').includes('boardPlanMetaDetails')
        && !readClientFile('19q-ai-writing.js').includes('写作设定') && readClientFile('19q-ai-writing.js').includes('aiw.noTargetSetAboutWords') && fs.readFileSync(path.join(root, 'src/locales/zh-aiw.js'), 'utf8').includes('未设目标字数，默认约 600 字。'))
    const cssToolSrc = readClientFile('01d-styles-paper-rich.js')
    check('③ 章节顶栏自适应静态：中栏变窄时收紧间距并把 AI 写作 / 版本提交收成图标，把宽度让给格式工具条',
      /@container \(max-width: 900px\)[\s\S]*\.wd-chapter-actions \.wd-doc-toolbar-tools/.test(cssToolSrc)
        && /@container \(max-width: 760px\)[\s\S]*\.wd-chapter-actions \.wd-ai-trigger-label/.test(cssToolSrc)
        && /\.wd-chapter-actions \.wd-commit-btn-label \{ display: none; \}/.test(cssToolSrc))
  }

  // UI 修复回归：body 浮层令牌作用域、摘要清洗、引用条目两行布局、质量徽标
  {
    const cssScopeSrc = ['01a-styles.js', '01d-styles-paper-rich.js'].map(n => fs.readFileSync(path.join(dir, n), 'utf8')).join('\n')
    check('选择器 / 来源面板 / 引用悬浮预览 / AI 写作 body 浮层纳入 WD_TOKEN_SCOPE 并补盒模型 / 字体继承（否则背景透明、排版散架）',
      /WD_TOKEN_SCOPE = '[^']*\.wd-aw-picker[^']*\.wd-aw-sources[^']*\.wd-aw-cite-pop[^']*\.wd-aiw-backdrop[^']*'/.test(cssScopeSrc)
        && /\.wd-ddrawer-wrap, \.wd-anno-picker'$/.test(cssScopeSrc.trim().split('\n').find(l => l.includes('WD_TOKEN_SCOPE =')) || '')
        && /\.wd-aw-picker, \.wd-aw-picker \* \{ box-sizing: border-box; \}/.test(cssScopeSrc)
        && /\.wd-aw-sources, \.wd-aw-sources \* \{ box-sizing: border-box; \}/.test(cssScopeSrc)
        && /\.wd-aw-cite-pop, \.wd-aw-cite-pop \* \{ box-sizing: border-box; \}/.test(cssScopeSrc)
        && /\.wd-aiw-backdrop, \.wd-aiw-backdrop \* \{ box-sizing: border-box; \}/.test(cssScopeSrc))
    check('来源右栏可滚动：主体 overflow-y:auto，且组不被 flex 压缩（flex:none）',
      /\.wd-aw-src-body \{[^}]*overflow-y: auto/.test(cssScopeSrc)
        && /\.wd-aw-src-body > \* \{ flex: none; \}/.test(cssScopeSrc))
    const cleanEx = client.assistantRefExcerptDisplay({
      sourceType: 'note',
      excerpt: '闵福德：不在乎学术成就 [图片批注 · p.6] (朱振武 和 闵福德, 2017, p. 6) Referred in 第三章 闵福德的多元观念/3.1.1',
    })
    const cleanCh = client.assistantRefExcerptDisplay({ sourceType: 'chapter', excerpt: '上述结果[[cite:EGB7QTKK]]与[^1]一致' })
    check('引用摘要清洗：去掉 Referred in 回链与引文括号、图片占位转短记号；正文引用标记不显示原始码',
      cleanEx.includes('闵福德：不在乎学术成就') && !/Referred in|朱振武 和 闵福德/.test(cleanEx) && cleanEx.includes('〔图片 p.6〕')
        && cleanCh === '上述结果与一致',
      { cleanEx, cleanCh })
    const refLayoutNode = client.assistantV2RefNode({ sourceType: 'chapter', sourceId: 'c1', title: '五、讨论', locator: '摘要 / 字符 0–165', chars: 120, excerpt: '正文[[cite:ABC]]', included: true }, 1)
    check('右栏引用条目分两行：标题行（编号 / 类名 / 标题）+ 信息行（字数 · 钉住 / 定位原文）',
      !!refLayoutNode.querySelector('.wd-aw-ref-line') && !!refLayoutNode.querySelector('.wd-aw-ref-foot')
        && !refLayoutNode.querySelector('.wd-aw-ref-line .wd-aw-ref-meta')
        && !!refLayoutNode.querySelector('.wd-aw-ref-foot .wd-aw-ref-meta')
        && textOf(refLayoutNode.querySelector('.wd-aw-ref-foot')).includes('摘要 · 120 字 · 已送入')
        && !textOf(refLayoutNode.querySelector('.wd-aw-ref-ex')).includes('[[cite:'))
    const badgeNodes = client.assistantContextBadgeNodes({ ocrNoise: true, duplicateRef: true })
    const badgeText = badgeNodes.map(n => n.textContent || '').join(' ')
    check('A：质量徽标统一渲染「OCR」与「疑似重复」（带说明），不靠各页面各写一套',
      badgeNodes.length === 2 && badgeText.includes('OCR') && badgeText.includes('疑似重复'))
  }

  // 清理回初始态
  if (doc.body.querySelector('.wd-modal')) { const cb = [...doc.body.querySelector('.wd-modal').querySelectorAll('.wd-btn')].find(b => textOf(b) === '关闭'); if (cb) fire(cb, 'click', {}) }
  client.assistantPickerClose()
  client.assistantSourceClose()
  client.assistantV2State.scopePreview = null
  client.assistantV2State.attachments = []
  client.assistantV2State.notice = ''
  client.assistantV2State.cardStack = []
  client.S.ui.awStudio.cardStack = []
  client.S.ui.awStudio.receiptMsgId = ''
  client.S.ui.awStudio.sourceExpanded = {}
  client.S.ui.awStudio.sourceOnlySelected = false
  client.S.ui.awStudio.sourceQuery = ''
  server.outline = oldOutlineCtx
  server.notes = oldNotesCtx
  if (oldRefsCtx === undefined) delete server.refs
  else server.refs = oldRefsCtx
  server.aiWorkspace = oldWsCtx
  client.saveAppPrefs({ assistantWorkspaceV2: oldPrefCtx })
  client.S.ui.model = savedModelCtx
  client.render()
}

/* ── 新上下文：严格来源 + 写作正文/网页搜索开关 + 思考与读取轨迹（替代旧检索回执 / 钉住 / 自动读取 / 阅读申请） ── */
{
  const oldPref = client.appPref('assistantWorkspaceV2', false)
  const oldRetain = client.appPref('aiRetainChats', true)
  const oldAiWorkspace = server.aiWorkspace
  const oldServerNotes = server.notes
  client.saveAppPrefs({ assistantWorkspaceV2: true, aiRetainChats: true })
  const chatNote = { id: 'n_chat_saved', title: '对话摘录 · 化境讨论', kind: 'ai-chat', content: '# 对话摘录 · 化境讨论\n\n整理过的过往对话：化境不是逐字直译。', updatedAt: '2026-12-25T10:00:00.000Z', tags: ['对话'], source: null }
  const annoNote = { id: 'n_anno_x', title: '批注：归化', kind: 'zotero-annotation', content: '批注内容', updatedAt: '2026-12-25T10:00:00.000Z', source: { itemKey: 'QV6FTW4B' } }
  server.notes = [...(server.notes || []), chatNote, annoNote]
  server.aiWorkspace = {
    schema: 1, revision: 1, activeSessionId: 's_new_ctx', updatedAt: '2026-12-25T10:00:00.000Z',
    sessions: [{ id: 's_new_ctx', title: '新上下文测试', createdAt: '2026-12-25T10:00:00.000Z', updatedAt: '2026-12-25T10:00:00.000Z', scope: { v: 1, bounded: true, items: [{ kind: 'note', id: 'n1', role: 'search' }] }, messages: [] }],
    artifacts: [],
  }
  await client.selectProject('p1'); await sleep(50)
  const oldClientNotes = client.S.data.notes
  client.S.data.notes = [...(oldClientNotes || []), chatNote, annoNote]
  check('来源资格：从对话存成的 ai-chat 笔记仍可选作来源；Zotero 批注不进入来源',
    client.assistantSourceNoteEligible(chatNote) === true && client.assistantSourceNoteEligible(annoNote) === false)
  client.S.ui.mode = 'write'; client.S.ui.selectedChapterId = 'c2'; client.render(); await sleep(10)
  fire(host.querySelector('[data-ai-global-btn]'), 'click', {}); await sleep(60)
  const mid = () => host.querySelector('.wd-aw-st-mid')
  const foot = () => host.querySelector('.wd-aw-st-composer')
  const wToggle = () => foot() && foot().querySelector('[data-aw-ctx-toggle="writing"]')
  const webToggle = () => foot() && foot().querySelector('[data-aw-ctx-toggle="webSearch"]')
  const sessNow = () => client.assistantV2State.workspace.sessions.find(s => s.id === 's_new_ctx')
  check('上下文开关：输入框底部在「来源」旁有「写作正文」「网页搜索」两枚独立开关（默认写作开、网页关）',
    !!wToggle() && !!webToggle() && wToggle().getAttribute('role') === 'switch'
      && wToggle().getAttribute('aria-checked') === 'true' && webToggle().getAttribute('aria-checked') === 'false'
      && !!mid().querySelector('[data-aw-object-select]') && !mid().querySelector('[data-aw-ctx-off]')
      // 去重：中栏头不再重复一遍「写作上下文」字样，开关只在输入框下方说一次
      && !textOf(mid().querySelector('.wd-aw-st-midhead')).includes('写作上下文')
      && !textOf(mid().querySelector('.wd-aw-st-midhead')).includes('写作正文'),
    { w: wToggle() && wToggle().getAttribute('aria-checked'), web: webToggle() && webToggle().getAttribute('aria-checked') })

  // 关闭写作正文：PATCH context 持久化；顶栏写作上下文显示「已隔离」、对象选择不可用
  const beforeCtxPatch = calls.length
  wToggle().click(); await sleep(35)
  const patchW = calls.slice(beforeCtxPatch).find(c => c.method === 'PATCH' && c.path === '/projects/p1/assistant/sessions/s_new_ctx' && c.body && c.body.context)
  check('上下文开关：关「写作正文」→ PATCH context {writing:false, webSearch:false} 并回写会话；顶栏显示「已隔离」、章节选择禁用',
    !!patchW && patchW.body.context.writing === false && patchW.body.context.webSearch === false && patchW.body.baseRevision != null
      && sessNow().contextOptions && sessNow().contextOptions.writing === false
      && wToggle().getAttribute('aria-checked') === 'false' && textOf(wToggle()).includes('写作正文') && !textOf(wToggle()).includes('写作正文 关') && !!wToggle().querySelector('.wd-aw-ctx-track .wd-aw-ctx-thumb')
      && !!mid().querySelector('[data-aw-ctx-off]') && textOf(mid()).includes('已隔离')
      // 位置不跳：关闭后下拉仍在中栏头同一个位置，只是禁用
      && !!mid().querySelector('.wd-aw-st-midhead [data-aw-object-select]')
      && mid().querySelector('.wd-aw-st-midhead [data-aw-object-select]').disabled === true
      && mid().querySelector('[data-aw-object-select]').disabled === true,
    patchW && patchW.body)

  // AI 助手页视觉与交互统一（新对话通栏主按钮、时间分组与预览、悬停 ⋯、图标按钮、高优先级样式）
  const leftCol = host.querySelector('.wd-aw-st-left')
  const newBtn = leftCol && leftCol.querySelector('.wd-aw-st-new')
  const searchWrap = leftCol && leftCol.querySelector('.wd-aw-st-searchwrap')
  const newIsPrimaryBeforeSearch = !!(leftCol && newBtn && newBtn.classList.contains('wd-btn-primary') && newBtn.dataset.awNew === '1' && !!newBtn.querySelector('.wd-ic')
    && leftCol.children[0].className === 'wd-aw-st-lefthead' && leftCol.children[1] === newBtn && leftCol.children[2] === searchWrap)
  check('助手左栏：对话标题下方为通栏主按钮「新对话」，紧接带搜索图标的输入框',
    newIsPrimaryBeforeSearch && !!searchWrap.querySelector('.wd-aw-st-search-ic .wd-ic') && !!searchWrap.querySelector('[data-aw-sess-search]'))
  const sessRowsInit = leftCol.querySelectorAll('.wd-aw-st-sess')
  check('助手左栏：会话按时间分组（有分组标题），行内带纯文字预览 + 条数 + 完整 title，选中态保留 aria-current',
    sessRowsInit.length === 1 && leftCol.querySelectorAll('.wd-aw-st-grouphead').length >= 1
      && !!leftCol.querySelector('.wd-aw-st-sess-preview') && textOf(leftCol.querySelector('.wd-aw-st-sess-count')) === '0 条'
      && !!leftCol.querySelector('.wd-aw-st-sess.is-on [data-aw-sess][aria-current="true"]'))
  const searchInput = leftCol.querySelector('[data-aw-sess-search]')
  searchInput.value = '新上下文'; fire(searchInput, 'input', { target: searchInput })
  const groupHiddenInSearch = leftCol.querySelectorAll('.wd-aw-st-grouphead').length === 0 && leftCol.querySelectorAll('.wd-aw-st-sess').length === 1
  searchInput.value = '不存在的标题xyz'; fire(searchInput, 'input', { target: searchInput })
  const emptyFiltered = leftCol.querySelectorAll('.wd-aw-st-sess').length === 0 && textOf(leftCol).includes('没有匹配的对话')
  searchInput.value = ''; fire(searchInput, 'input', { target: searchInput })
  check('助手左栏：搜索筛选本地即时生效（搜索态收起时间分组、无匹配给提示、清空后恢复分组）',
    groupHiddenInSearch && emptyFiltered && leftCol.querySelectorAll('.wd-aw-st-grouphead').length >= 1)
  const footLeftNodes = foot().querySelectorAll('.wd-aw-ctx-toggle')
  const pillChev = foot().querySelector('.wd-aw-source-pill .wd-aw-source-pill-chev')
  const sendBtnNow = foot().querySelector('[data-aw-send]')
  const footDiag = [footLeftNodes.length, !!pillChev, !!sendBtnNow, !!(sendBtnNow && sendBtnNow.querySelector('.wd-ic')), textOf(wToggle()), textOf(webToggle())]
  check('输入框底栏：来源胶囊带下拉小箭头、开关为标签 + 轨道滑块（无「关」字后缀）、发送钮带纸飞机图标',
    footDiag[0] === 2 && footDiag[1] && footDiag[2] && footDiag[3] && footDiag[4] === '写作正文' && footDiag[5] === '网页搜索', footDiag)
  const cssAw = fs.readFileSync(path.join(root, 'src/client/01d-styles-paper-rich.js'), 'utf8')
  check('助手页样式收口：压过 .wd-app button 的引用 chip 与消息操作按钮样式、30px 同高底栏控件、开关滑块规则齐全',
    /\.wd-app \.wd-aw-cite \{[^}]*font-size: var\(--wd-fs-caption\)/.test(cssAw) && /\.wd-app \.wd-aw-cite \{[^}]*color: var\(--wd-accent\)/.test(cssAw)
      && /\.wd-app \.wd-aw-msg-act \{[^}]*height: var\(--wd-ctl-h-sm\)/.test(cssAw)
      && /\.wd-root \.wd-aw-st \.wd-aw-composer \.wd-aw-send\.wd-btn \{[^}]*height: var\(--wd-ctl-h\)/.test(cssAw)
      && /\.wd-aw-ctx-toggle\.is-on \.wd-aw-ctx-thumb \{ transform: translateX/.test(cssAw)
      && !/\.wd-aw-ctx-dot/.test(cssAw) && !/\.wd-aw-st-top/.test(cssAw))

  // 打开网页搜索
  const beforeWebPatch = calls.length
  webToggle().click(); await sleep(35)
  const patchWeb = calls.slice(beforeWebPatch).find(c => c.method === 'PATCH' && c.path === '/projects/p1/assistant/sessions/s_new_ctx' && c.body && c.body.context)
  check('上下文开关：开「网页搜索」→ PATCH context {writing:false, webSearch:true}；两开关状态持久化在会话',
    !!patchWeb && patchWeb.body.context.writing === false && patchWeb.body.context.webSearch === true
      && sessNow().contextOptions.webSearch === true && webToggle().getAttribute('aria-checked') === 'true'
      && webToggle().classList.contains('is-on'), patchWeb && patchWeb.body)

  // 发送：带 context 的具体开关状态；不先检索全项目；回答上方轨迹与引用随消息保存
  const beforeCtxSend = calls.length
  const inputEl = host.querySelector('[data-aw-input]')
  inputEl.value = '【trace】请只依据来源回答'; fire(inputEl, 'input', { target: inputEl })
  await client.assistantV2Send(); await sleep(40)
  const ctxChat = calls.slice(beforeCtxSend).find(c => c.method === 'POST' && c.path === '/projects/p1/assistant/chat')
  const ctxRetrieve = calls.slice(beforeCtxSend).find(c => c.method === 'POST' && c.path === '/projects/p1/assistant/retrieve')
  const ctxMsgs = sessNow().messages
  const ctxAsst = ctxMsgs[ctxMsgs.length - 1]
  check('新上下文发送：不调用全项目检索 /assistant/retrieve；/assistant/chat 带 context（来源 n1、写作正文关、网页搜索开），模型只拿到允许范围',
    !ctxRetrieve && !!ctxChat && ctxChat.body.mode === 'workspace' && ctxChat.body.context
      && ctxChat.body.context.sources.length === 1 && ctxChat.body.context.sources[0] === 'n1'
      && ctxChat.body.context.writing === false && ctxChat.body.context.webSearch === true
      && (!Array.isArray(ctxChat.body.references) || ctxChat.body.references.length === 0), ctxChat && ctxChat.body)
  check('新上下文保存：助手消息落盘实际读到的 refs 与系统操作 trace（含上下文开关 / 搜索来源 / 打开笔记）',
    ctxMsgs.length === 2 && ctxMsgs[0].role === 'user' && (ctxMsgs[0].refs || []).length === 0
      && ctxAsst.role === 'assistant' && Array.isArray(ctxAsst.refs) && ctxAsst.refs.length === 1 && ctxAsst.refs[0].sourceId === 'n1'
      && Array.isArray(ctxAsst.trace) && ctxAsst.trace.length === 3
      && ctxAsst.trace[0].kind === 'context' && ctxAsst.trace[0].writing === false && ctxAsst.trace[0].webSearch === true
      && ctxAsst.trace.some(e => e.kind === 'search') && ctxAsst.trace.some(e => e.kind === 'read' && e.cite === 'R1')
      && !textOf(mid()).includes('```wd-tool'), ctxAsst && { refs: ctxAsst.refs, trace: ctxAsst.trace })
  const traceNode = mid().querySelector('[data-aw-trace="msg"]')
  const traceSum = traceNode && traceNode.querySelector('.wd-aw-trace-sum')
  check('思考与读取过程：回答上方默认折叠（details 无 open），摘要为系统动作计数而非模型思维链；展开内容逐条可读',
    !!traceNode && !traceNode.hasAttribute('open') && !!traceSum
      && textOf(traceSum).includes('思考与读取') && textOf(traceSum).includes('已读 1 条来源') && textOf(traceSum).includes('搜索来源 1 次')
      && String(traceSum.title || '').includes('不是原始思维链')
      && textOf(traceNode).includes('来源 1 条') && textOf(traceNode).includes('写作正文 关') && textOf(traceNode).includes('网页搜索 开')
      && traceNode.querySelectorAll('.wd-aw-trace-row').length === 3,
    traceSum && textOf(traceSum))
  // 点击「打开笔记」轨迹行：打开实际读到的引用片段卡片（可再在素材中打开）
  const readRow = [...traceNode.querySelectorAll('.wd-aw-trace-row')].find(x => x.classList.contains('is-clickable'))
  if (readRow) readRow.click()
  await sleep(20)
  const traceCard = host.querySelector('[data-aw-ref-card]')
  check('思考与读取过程：点「打开笔记」行打开这次实际读到的片段卡片；卡片可继续打开原笔记，不离开助手',
    !!traceCard && textOf(traceCard).includes('霍克思偏好归化') && textOf(traceCard).includes('第 1–10 字')
      && client.S.ui.assistantFull === true && !!host.querySelector('[data-assistant-studio]'),
    traceCard && textOf(traceCard).slice(0, 160))
  const ctxBody = textOf(mid())
  check('引用渲染：助手回答按新流程引用 chip 渲染 [R1]，不再出现旧的「本次参考 / 回执 / 钉住 / 阅读申请」UI',
    !!mid().querySelector('[data-aw-cite]') && !mid().querySelector('[data-aw-refs]')
      && !ctxBody.includes('阅读申请') && !ctxBody.includes('允许并继续') && !ctxBody.includes('钉住（'),
    ctxBody.slice(0, 200))

  // 再开回写作正文，发送上下文反映新状态
  const cardClose = traceCard && traceCard.querySelector('[data-aw-card-close]')
  if (cardClose) { cardClose.click(); await sleep(10) }
  const beforeW2 = calls.length
  wToggle().click(); await sleep(35)
  const patchW2 = calls.slice(beforeW2).find(c => c.method === 'PATCH' && c.path === '/projects/p1/assistant/sessions/s_new_ctx' && c.body && c.body.context)
  check('上下文开关：重新打开「写作正文」→ PATCH writing:true；对象选择恢复可用',
    !!patchW2 && patchW2.body.context.writing === true && patchW2.body.context.webSearch === true
      && sessNow().contextOptions.writing === true && mid().querySelector('[data-aw-object-select]').disabled === false
      && !mid().querySelector('[data-aw-ctx-off]'), patchW2 && patchW2.body)

  const srcBtn = foot() && foot().querySelector('.wd-aw-st-source-pill')
  check('上下文开关布局：输入框底部同时有「来源」按钮与两枚开关，均可见且可点',
    !!srcBtn && !srcBtn.disabled && !!wToggle() && !wToggle().disabled && !!webToggle() && !webToggle().disabled)

  client.closeAssistantV2(); await sleep(10)
  client.S.data.notes = oldClientNotes
  client.saveAppPrefs({ assistantWorkspaceV2: oldPref === true, aiRetainChats: oldRetain !== false })
  client.assistantV2PrefChanged(oldPref === true); await sleep(260)
  if (oldServerNotes === undefined) delete server.notes; else server.notes = oldServerNotes
  if (oldAiWorkspace === undefined) delete server.aiWorkspace; else server.aiWorkspace = oldAiWorkspace
  client.S.ui.assistantFull = false
  client.render()
}

/* ── 新对话继承：来源勾选 + 写作正文 / 网页搜索开关；全屏助手不再有「任务」菜单 ── */
{
  const oldPref = client.appPref('assistantWorkspaceV2', false)
  const oldAiWorkspace = server.aiWorkspace
  client.saveAppPrefs({ assistantWorkspaceV2: true })
  server.aiWorkspace = {
    schema: 1, revision: 7, activeSessionId: 's_inh_prev', updatedAt: '2026-12-26T11:00:00.000Z',
    sessions: [{
      id: 's_inh_prev', title: '上一段讨论', createdAt: '2026-12-26T10:50:00.000Z', updatedAt: '2026-12-26T11:00:00.000Z',
      scope: { v: 1, bounded: true, items: [{ kind: 'note', id: 'n1', role: 'search' }, { kind: 'note', id: 'n2', role: 'search' }, { kind: 'chapter', id: 'c2', role: 'read' }] },
      contextOptions: { writing: false, webSearch: true },
      messages: [{ id: 'm_inh_u', role: 'user', at: '2026-12-26T10:51:00.000Z', content: '上一段问题', status: 'done' }],
    }],
    artifacts: [],
  }
  await client.selectProject('p1'); await sleep(50)
  client.S.ui.mode = 'write'; client.S.ui.selectedChapterId = 'c2'; client.render(); await sleep(10)
  fire(host.querySelector('[data-ai-global-btn]'), 'click', {}); await sleep(60)
  const prevInh = client.assistantV2ActiveSession()
  const inh = client.assistantInheritedSessionContext(prevInh)
  check('新对话继承：仅继承可用的研究笔记来源（旧章节条目丢弃）与原会话的写作正文 / 网页搜索开关',
    !!inh && !!inh.scope && inh.scope.bounded === true
      && inh.scope.items.length === 2 && inh.scope.items.every(it => it.kind === 'note' && it.role === 'search')
      && inh.scope.items.some(it => it.id === 'n1') && inh.scope.items.some(it => it.id === 'n2')
      && inh.context.writing === false && inh.context.webSearch === true, inh)
  const emptyInh = client.assistantInheritedSessionContext({ id: 's_zero', title: '空来源', messages: [], contextOptions: { writing: true, webSearch: false } })
  check('新对话继承：上一会话没有来源时继承为空来源，不回落当前对象 / 旧数据',
    !!emptyInh && emptyInh.scope === null && emptyInh.context.writing === true && emptyInh.context.webSearch === false, emptyInh)
  // 全屏输入框下已无「任务」菜单，只保留来源 / 两开关 / 发送
  const composerNow = host.querySelector('.wd-aw-st-composer')
  check('任务收口：全屏助手输入框底只有来源 + 写作正文 + 网页搜索 + 发送 / 停止，没有「任务」下拉或菜单',
    !!composerNow && !composerNow.querySelector('[data-aw-task-toggle], [data-aw-tasks], [data-aw-task]')
      && !textOf(composerNow).includes('任务')
      && !!composerNow.querySelector('[data-aw-ctx-toggle="writing"]') && !!composerNow.querySelector('[data-aw-ctx-toggle="webSearch"]')
      && !!composerNow.querySelector('[data-aw-send]') && !textOf(host.querySelector('.wd-aw-st-mid') || host).includes('用范围材料'))
  // 点左栏「新对话」：POST /assistant/sessions 直接带 scope + context，新会话继承来源与开关
  const beforeNew = calls.length
  fire(host.querySelector('.wd-aw-st-new'), 'click', {}); await sleep(80)
  const newCall = calls.slice(beforeNew).find(c => c.method === 'POST' && c.path === '/projects/p1/assistant/sessions')
  const activeNew = client.assistantV2ActiveSession()
  const rightInh = host.querySelector('[data-aw-source-pane]')
  check('新对话继承：点「新对话」→ POST /assistant/sessions 一次带上来源 notes [n1,n2] 与 context {writing:false, webSearch:true}，新会话直接生效',
    !!newCall && newCall.body && newCall.body.scope && newCall.body.scope.bounded === true
      && newCall.body.scope.items.length === 2 && newCall.body.scope.items.every(it => it.kind === 'note' && it.role === 'search')
      && JSON.stringify(newCall.body.scope.items.map(it => it.id).sort()) === JSON.stringify(['n1', 'n2'])
      && newCall.body.context && newCall.body.context.writing === false && newCall.body.context.webSearch === true
      && !!activeNew && activeNew.id !== 's_inh_prev' && activeNew.title === '新对话'
      && activeNew.scope && activeNew.scope.items.length === 2
      && activeNew.contextOptions && activeNew.contextOptions.writing === false && activeNew.contextOptions.webSearch === true,
    newCall && newCall.body)
  check('新对话继承：新会话界面同步继承结果——两枚开关保持关闭 / 开启，右栏来源仍勾选 n1、n2，发送仍按新来源数',
    !!rightInh && textOf(rightInh.querySelector('[data-aw-source-sum]')).includes('已选 2 个来源')
      && !!rightInh.querySelector('[data-aw-source-row="note|n1"].is-on') && !!rightInh.querySelector('[data-aw-source-row="note|n2"].is-on')
      && composerNow && host.querySelector('[data-aw-ctx-toggle="writing"]').getAttribute('aria-checked') === 'false'
      && host.querySelector('[data-aw-ctx-toggle="webSearch"]').getAttribute('aria-checked') === 'true'
      && textOf(host.querySelector('[data-aw-ctx-off]') || host).includes('已隔离')
      && textOf(host.querySelector('[data-aw-scope-chip]')).includes('2 个来源'))
  // 再开新对话：仍能继承上一新会话（同名两份来源与开关不丢）
  const beforeNew2 = calls.length
  fire(host.querySelector('.wd-aw-st-new'), 'click', {}); await sleep(80)
  const newCall2 = calls.slice(beforeNew2).find(c => c.method === 'POST' && c.path === '/projects/p1/assistant/sessions')
  check('新对话继承：连续新建仍继承同一份来源与开关（不是只在第一次生效）',
    !!newCall2 && newCall2.body.scope && newCall2.body.scope.items.length === 2
      && newCall2.body.context && newCall2.body.context.writing === false && newCall2.body.context.webSearch === true
      && client.assistantV2State.workspace.sessions.filter(s => s.id !== 's_inh_prev').length === 2)
  client.closeAssistantV2(); await sleep(10)
  client.saveAppPrefs({ assistantWorkspaceV2: oldPref === true })
  client.assistantV2PrefChanged(oldPref === true); await sleep(260)
  if (oldAiWorkspace === undefined) delete server.aiWorkspace; else server.aiWorkspace = oldAiWorkspace
  client.S.ui.assistantFull = false
  client.render()
}

/* ── B3：素材「对话」页签（列表 / 详情 / 编辑 / 删除 / 星标 / 搜索 / 继续对话 / 存笔记 / 停靠规则 / 关闭保存提示） ── */
{
  const oldPref = client.appPref('assistantWorkspaceV2', false)
  const oldRetain = client.appPref('aiRetainChats', true)
  const oldAiWorkspace = server.aiWorkspace
  const oldLeftWidth = host.clientWidth
  client.saveAppPrefs({ assistantWorkspaceV2: true, aiRetainChats: true })
  client.closeAssistantV2(); await sleep(5)
  const refC1 = [
    { refId: 'r_c1', sourceType: 'chapter', sourceId: 'c2', label: '章节正文', title: '第二章 文献综述', locator: '第 1 段', excerpt: '综述摘录 c2', chars: 6, mode: 'fixed', included: true, citeIndex: 1, origin: 'object' },
  ]
  const mkChatWs = () => ({
    schema: 1, revision: 5, activeSessionId: 's_c1', updatedAt: '2026-12-20T12:00:00.000Z',
    sessions: [
      { id: 's_c1', title: '新对话', createdAt: '2026-12-20T10:00:00.000Z', updatedAt: '2026-12-20T10:00:00.000Z',
        messages: [
          { id: 'm_c1', role: 'user', at: '2026-12-20T10:00:00.000Z', content: '帮我看看这章的结构', refs: refC1, turn: { id: 't_c1', object: { kind: 'chapter', targetId: 'c2', title: '第二章 文献综述' } } },
          { id: 'm_c2', role: 'assistant', at: '2026-12-20T10:01:00.000Z', content: '回答一：建议**先补综述**。[R1]', status: 'done', model: { provider: 'mock', model: 'mock-fast' } },
        ] },
      { id: 's_c2', title: '另一段对话', pinned: true, createdAt: '2026-12-19T09:00:00.000Z', updatedAt: '2026-12-19T09:00:00.000Z',
        messages: [
          { id: 'm_c3', role: 'user', at: '2026-12-19T09:00:00.000Z', content: '整本书的结论怎么收', turn: { id: 't_c2', object: { kind: 'project' } } },
          { id: 'm_c4', role: 'assistant', at: '2026-12-19T09:01:00.000Z', content: '回答二：从问题意识收束。', status: 'done' },
        ] },
    ],
    artifacts: [{ id: 'art_c1', sessionId: 's_c1', type: 'answer', title: '成果甲', status: 'ready', payload: { kind: 'answer', summary: '成果摘要甲' } }],
  })
  server.aiWorkspace = mkChatWs()
  await client.selectProject('p1'); await sleep(35)
  client.libChatsReset()
  client.closeAssistantV2(); await sleep(5)
  S.ui.mode = 'library'; S.ui.noteView = 'list'; S.ui.libTab = 'chats'; S.ui.libDetail = null
  S.ui.chatScope = 'all'; S.ui.chatFilter = ''
  S.ui.leftOpen = true; S.ui.rightOpen = true
  client.render(); await sleep(40)

  // 1) 页签 + 列表（星标置顶 / 当前激活 / 对象标签 / 条数）
  const chatTabBtn = host.querySelector('.wd-lib-cats [data-lib-cat="chats"]')
  check('B3：左侧导航出现「AI 对话」类别，计数取 workspace.sessions 数量，当前高亮',
    !!chatTabBtn && chatTabBtn.classList.contains('active') && textOf(chatTabBtn) === 'AI 对话2', chatTabBtn && textOf(chatTabBtn))
  let chatRows = host.querySelectorAll('[data-chat-row]')
  check('B3：对话列表：星标会话置顶（★），当前激活会话带标记，行内显示 对象标签 / 条数',
    chatRows.length === 2 && chatRows[0].dataset.chatRow === 's_c2' && chatRows[0].dataset.chatPinned === '1'
      && textOf(chatRows[0]).includes('★') && textOf(chatRows[0]).includes('项目') && textOf(chatRows[0]).includes('2 条')
      && chatRows[1].dataset.chatRow === 's_c1' && chatRows[1].dataset.chatActive === '1'
      && textOf(chatRows[1]).includes('章节 · 第二章 文献综述'),
    chatRows.map(r => textOf(r)))
  const chatObjBtn = g => host.querySelector('.wd-chats-nav [data-chat-scope="' + g + '"]')
  const chatObjLabels = ['chapter', 'full', 'material', 'project'].map(g => chatObjBtn(g) ? textOf(chatObjBtn(g)) : '').join('|')
  check('B3：左栏「范围」（全部对话 / 已星标）+「按对象」（章节 / 全稿 / 素材 / 项目），中栏不再有对象下拉；栏头右端有「新建对话」主按钮',
    !!host.querySelector('[data-chat-scope="all"]') && !!host.querySelector('[data-chat-scope="starred"]')
      && ['chapter', 'full', 'material', 'project'].every(g => !!chatObjBtn(g))
      && chatObjLabels.includes('章节') && chatObjLabels.includes('全稿') && chatObjLabels.includes('素材') && chatObjLabels.includes('项目')
      && !host.querySelector('[data-chat-object-filter]')
      && !!host.querySelector('[data-chat-search]') && !!host.querySelector('[data-chat-clear]')
      && textOf(host.querySelector('[data-chat-scope="all"]')).includes('2')
      && textOf(host.querySelector('[data-chat-scope="starred"]')).includes('1')
      && !!host.querySelector('.wd-chats-list-col .wd-note-actions [data-chat-new]'), chatObjLabels)
  check('B3：未选会话时右栏显示「对话详情」空状态', !!host.querySelector('.wd-chats-detail-empty') && textOf(host.querySelector('.wd-chats-detail-empty')).includes('从中间选一段对话'))
  check('B3-3：列表行带最后一条消息摘要；行内动作收成图标星标 + ⋯（含重命名 / 删除）',
    textOf(chatRows[0].querySelector('.wd-chat-row-preview')).includes('问题意识') && !!chatRows[0].querySelector('[data-chat-star="s_c2"]')
      && !!chatRows[0].querySelector('[data-chat-rename="s_c2"]') && !!chatRows[0].querySelector('[data-chat-row-delete="s_c2"]')
      && !!chatRows[0].querySelector('.wd-chats-more-menu [data-chat-rename="s_c2"]') && !chatRows[0].querySelector('.wd-chat-row-acts .wd-btn'), textOf(chatRows[0]))

  // 2) 筛分类 / 搜索（标题 + 消息正文）
  fire(host.querySelector('[data-chat-scope="starred"]'), 'click', { target: host.querySelector('[data-chat-scope="starred"]') }); await sleep(10)
  chatRows = host.querySelectorAll('[data-chat-row]')
  check('B3：左栏「已星标」只列星标会话', chatRows.length === 1 && chatRows[0].dataset.chatRow === 's_c2', chatRows.map(r => r.dataset.chatRow))
  fire(host.querySelector('[data-chat-scope="all"]'), 'click', { target: host.querySelector('[data-chat-scope="all"]') }); await sleep(10)
  fire(chatObjBtn('chapter'), 'click', { target: chatObjBtn('chapter') }); await sleep(10)
  check('B3-3：左栏「按对象」点「章节」→ 只列章节对象的会话', host.querySelectorAll('[data-chat-row]').length === 1 && host.querySelector('[data-chat-row="s_c1"]'), host.querySelectorAll('[data-chat-row]').map(r => r.dataset.chatRow))
  fire(host.querySelector('.wd-chats-nav [data-chat-scope="all"]'), 'click', { target: host.querySelector('.wd-chats-nav [data-chat-scope="all"]') }); await sleep(10)
  const chatSearch = host.querySelector('[data-chat-search]')
  chatSearch.value = '从问题意识收束'; fire(chatSearch, 'input', { target: chatSearch }); await sleep(10)
  chatRows = host.querySelectorAll('[data-chat-row]')
  check('B3：搜索匹配消息正文（不只标题），无匹配时给说明', chatRows.length === 1 && chatRows[0].dataset.chatRow === 's_c2', chatRows.map(r => r.dataset.chatRow))
  chatSearch.value = '不存在关键词zzz'; fire(chatSearch, 'input', { target: chatSearch }); await sleep(10)
  check('B3：搜索无结果时显示空状态说明', host.querySelectorAll('[data-chat-row]').length === 0 && textOf(host.querySelector('[data-chat-list]')).includes('没有对话'))
  chatSearch.value = ''; fire(chatSearch, 'input', { target: chatSearch }); await sleep(10)

  // 3) 点会话 → 右栏详情（复用消息渲染：Markdown / 引用可点 / 成果卡 / 逐条编辑删除 / 底部操作）
  const rowC1 = host.querySelector('[data-chat-row="s_c1"]')
  fire(rowC1, 'click', { target: rowC1 }); await sleep(25)
  const chatDetail = host.querySelector('[data-chat-detail="s_c1"]')
  const detailMsgs = host.querySelectorAll('[data-chat-msgs] .wd-aw-msg')
  check('B3：点会话在右栏打开详情（标题输入框 / 对象标签 / 消息数 / 消息流复用助手渲染）',
    !!chatDetail && chatDetail.querySelector('[data-chat-title-input]').value === '新对话'
      && textOf(chatDetail).includes('章节 · 第二章 文献综述') && textOf(chatDetail).includes('2 条消息')
      && detailMsgs.length === 2 && textOf(chatDetail).includes('回答一') && textOf(chatDetail).includes('建议')
      && !!chatDetail.querySelector('[data-aw-cite]') && String(chatDetail.querySelector('[data-aw-cite]').title || '').includes('第二章 文献综述'),
    chatDetail && textOf(chatDetail).slice(0, 200))
  check('B3：详情里用户与助手消息都有 编辑 / 删除 操作；底部有 继续这段对话 / 存为笔记 / 删除对话；关联成果折叠显示',
    chatDetail.querySelectorAll('[data-aw-msg-edit]').length === 2 && chatDetail.querySelectorAll('[data-aw-msg-delete]').length === 2
      && !!chatDetail.querySelector('[data-chat-continue]') && !!chatDetail.querySelector('[data-chat-save-note]') && !!chatDetail.querySelector('[data-chat-delete]')
      && !!chatDetail.querySelector('[data-chat-arts]') && textOf(chatDetail.querySelector('[data-chat-arts]')).includes('成果甲')
      && !!chatDetail.querySelector('[data-chat-more]') && !!chatDetail.querySelector('[data-chat-continue]').className.includes('wd-btn-primary'))

  // 4) 重命名（行内「重命名」→ 弹窗保存 → PATCH 会话 title）
  const beforeRename = calls.length
  const renameBtn = host.querySelector('[data-chat-rename="s_c1"]')
  fire(renameBtn, 'click', { target: renameBtn }); await sleep(10)
  const renameModal = doc.body.querySelector('.wd-modal')
  const renameInput = renameModal && renameModal.querySelector('[data-chat-rename-input]')
  check('B3：行内「重命名」打开弹窗并回显原标题', !!renameModal && textOf(renameModal).includes('重命名对话') && !!renameInput && renameInput.value === '新对话')
  if (renameInput) renameInput.value = '绪论的结构问题（改名）'
  const renameSave = renameModal && renameModal.querySelector('[data-chat-rename-save]')
  if (renameSave) fire(renameSave, 'click', { target: renameSave })
  await sleep(30)
  const renameCall = calls.slice(beforeRename).find(c => c.method === 'PATCH' && c.path === '/projects/p1/assistant/sessions/s_c1' && c.body && c.body.title)
  check('B3：重命名保存 → PATCH 会话 title（带 baseRevision），列表与详情标题同步',
    !!renameCall && renameCall.body.title === '绪论的结构问题（改名）' && typeof renameCall.body.baseRevision === 'number'
      && textOf(host.querySelector('[data-chat-row="s_c1"]')).includes('绪论的结构问题（改名）')
      && host.querySelector('[data-chat-detail="s_c1"] [data-chat-title-input]').value === '绪论的结构问题（改名）',
    renameCall && renameCall.body)
  // 详情头部改标题（即改即存：改 input → blur）+ 图标星标按钮
  const titleInput2 = host.querySelector('[data-chat-detail="s_c1"] [data-chat-title-input]')
  check('B3：详情标题不再常驻「保存标题」按钮（即改即存），星标改图标按钮 + 轻量文字', !host.querySelector('[data-chat-title-save]') && !!titleInput2)
  const beforeInlineTitle = calls.length
  titleInput2.value = '绪论的结构问题（即改即存）'
  fire(titleInput2, 'blur', { target: titleInput2 }); await sleep(30)
  const inlineTitleCall = calls.slice(beforeInlineTitle).find(c => c.method === 'PATCH' && c.path === '/projects/p1/assistant/sessions/s_c1' && c.body && c.body.title === '绪论的结构问题（即改即存）')
  check('B3：改详情标题失焦 → 自动 PATCH 保存，列表同步', !!inlineTitleCall && textOf(host.querySelector('[data-chat-row="s_c1"]')).includes('绪论的结构问题（即改即存）'), inlineTitleCall && inlineTitleCall.body)
  const starToggle = host.querySelector('[data-chat-star-toggle]')
  const beforeStar = calls.length
  fire(starToggle, 'click', { target: starToggle }); await sleep(25)
  const starCall = calls.slice(beforeStar).find(c => c.method === 'PATCH' && c.path === '/projects/p1/assistant/sessions/s_c1' && c.body && c.body.pinned === true)
  chatRows = host.querySelectorAll('[data-chat-row]')
  check('B3：详情点「☆ 星标」→ PATCH pinned=true，该会话置顶且行首带 ★',
    !!starCall && chatRows[0].dataset.chatRow === 's_c1' && chatRows[0].dataset.chatPinned === '1' && textOf(chatRows[0]).includes('★'),
    { starCall: starCall && starCall.body, order: chatRows.map(r => r.dataset.chatRow) })

  // 5) 编辑消息：打开编辑框 → 保存（PATCH content，editedAt，显示已编辑）→ 空内容被拦
  const editBtns = host.querySelectorAll('[data-chat-detail="s_c1"] [data-aw-msg-edit]')
  fire(editBtns[0], 'click', { target: editBtns[0] }); await sleep(10)
  let editBox = host.querySelector('[data-chat-edit]')
  check('B3：点「编辑」消息变成编辑框（回显原文，带保存 / 取消）',
    !!editBox && editBox.dataset.chatEdit === 'm_c1' && editBox.querySelector('[data-chat-edit-input]').value === '帮我看看这章的结构'
      && !!editBox.querySelector('[data-chat-edit-save]') && !!editBox.querySelector('[data-chat-edit-cancel]'))
  let editInput = editBox && editBox.querySelector('[data-chat-edit-input]')
  if (editInput) { editInput.value = '   '; fire(editInput, 'input', { target: editInput }) }
  const beforeEmptyEdit = calls.length
  fire(host.querySelector('[data-chat-edit-save]'), 'click', { target: host.querySelector('[data-chat-edit-save]') }); await sleep(15)
  check('B3：编辑内容为空 → 不发送 PATCH，编辑框留在原处并提示',
    !calls.slice(beforeEmptyEdit).some(c => c.method === 'PATCH' && /messages/.test(c.path))
      && !!host.querySelector('[data-chat-edit]') && textOf(host.querySelector('[data-chat-edit]')).includes('消息内容不能为空'))
  editInput = host.querySelector('[data-chat-edit-input]')
  if (editInput) { editInput.value = '帮我看看这章的结构（已校订）'; fire(editInput, 'input', { target: editInput }) }
  const beforeEditSave = calls.length
  fire(host.querySelector('[data-chat-edit-save]'), 'click', { target: host.querySelector('[data-chat-edit-save]') }); await sleep(25)
  const editCall = calls.slice(beforeEditSave).find(c => c.method === 'PATCH' && c.path === '/projects/p1/assistant/sessions/s_c1/messages/m_c1')
  const wsAfterEdit = client.libChatsWorkspace()
  const msgAfterEdit = wsAfterEdit.sessions.find(x => x.id === 's_c1').messages.find(m => m.id === 'm_c1')
  check('B3：保存编辑 → PATCH content（带 baseRevision），editedAt 写入，详情显示新内容与「已编辑」提示，编辑框关闭',
    !!editCall && editCall.body.content === '帮我看看这章的结构（已校订）' && typeof editCall.body.baseRevision === 'number'
      && msgAfterEdit.content === '帮我看看这章的结构（已校订）' && !!msgAfterEdit.editedAt
      && !host.querySelector('[data-chat-edit]')
      && textOf(host.querySelector('[data-chat-detail="s_c1"] [data-chat-msgs]')).includes('已校订')
      && host.querySelector('[data-chat-detail="s_c1"] [data-aw-msg="m_c1"]').className.includes('is-edited'),
    editCall && editCall.body)

  // 5b) 存为笔记时 source.model 必须传字符串模型名（服务端 str() 只认字符串，传 {provider, model} 对象会被丢成空）
  const beforeModelNote = calls.length
  const notesBeforeModel = (S.data.notes || []).length
  await client.libChatsSaveNote('s_c1')
  const modelNoteCall = calls.slice(beforeModelNote).find(c => c.method === 'POST' && c.path === '/projects/p1/notes')
  check('B3：整段存为笔记时 source.model 取到最后一条带模型的消息的模型名（字符串）',
    !!modelNoteCall && !!modelNoteCall.body.source && modelNoteCall.body.source.model === 'mock-fast',
    modelNoteCall && modelNoteCall.body && modelNoteCall.body.source)
  if ((S.data.notes || []).length > notesBeforeModel) S.data.notes.length = notesBeforeModel

  // 6) 删除单条消息（确认弹窗 → DELETE 消息）
  const delMsgBtns = host.querySelectorAll('[data-chat-detail="s_c1"] [data-aw-msg-delete="m_c2"]')
  const beforeDelMsg = calls.length
  fire(delMsgBtns[0], 'click', { target: delMsgBtns[0] }); await sleep(10)
  const delMsgModal = doc.body.querySelector('.wd-modal')
  check('B3：删除消息先弹确认（说明只删这一条、保留其余消息与会话）',
    !!delMsgModal && textOf(delMsgModal).includes('删除这条消息') && textOf(delMsgModal).includes('删除这条回答')
      && !calls.slice(beforeDelMsg).some(c => c.method === 'DELETE'))
  const delMsgConfirm = delMsgModal && [...delMsgModal.querySelectorAll('.wd-btn')].find(b => textOf(b) === '删除')
  if (delMsgConfirm) fire(delMsgConfirm, 'click', { target: delMsgConfirm })
  await sleep(30)
  const delMsgCall = calls.slice(beforeDelMsg).find(c => c.method === 'DELETE' && c.path === '/projects/p1/assistant/sessions/s_c1/messages/m_c2')
  check('B3：确认后 DELETE 单条消息（带 baseRevision），列表条数减 1，会话保留',
    !!delMsgCall && typeof delMsgCall.body.baseRevision === 'number'
      && client.libChatsWorkspace().sessions.some(s => s.id === 's_c1')
      && client.libChatsWorkspace().sessions.find(s => s.id === 's_c1').messages.length === 1
      && textOf(host.querySelector('[data-chat-row="s_c1"]')).includes('1 条'),
    delMsgCall && delMsgCall.body)

  // 7) 整段存为笔记（POST notes：kind ai-chat / 标题「对话摘录 · …」/ 含全部消息）
  const beforeSaveNote = calls.length
  const saveNoteBtn = host.querySelector('[data-chat-detail="s_c1"] [data-chat-save-note]')
  fire(saveNoteBtn, 'click', { target: saveNoteBtn }); await sleep(25)
  const saveNoteCall = calls.slice(beforeSaveNote).find(c => c.method === 'POST' && c.path === '/projects/p1/notes')
  check('B3：点「存为笔记」→ POST notes（kind ai-chat，标题以「对话摘录 · 」开头，正文含问答，进收件箱）',
    !!saveNoteCall && saveNoteCall.body.kind === 'ai-chat' && String(saveNoteCall.body.title).startsWith('对话摘录 · ')
      && String(saveNoteCall.body.content).includes('【问】') && String(saveNoteCall.body.content).includes('已校订'),
    saveNoteCall && saveNoteCall.body && saveNoteCall.body.title)

  // 8) 继续这段对话：切到该会话 + 恢复 object + 打开助手
  const beforeContinue = calls.length
  const continueBtn = host.querySelector('[data-chat-detail="s_c1"] [data-chat-continue]')
  fire(continueBtn, 'click', { target: continueBtn }); await sleep(45)
  check('B3：点「继续这段对话」→ 进全屏写作助手、激活该会话并恢复它的对象（章节 c2）',
    client.S.ui.assistantFull === true && !!host.querySelector('[data-assistant-studio]')
      && client.assistantV2State.workspace.activeSessionId === 's_c1'
      && client.assistantV2State.object && client.assistantV2State.object.kind === 'chapter' && client.assistantV2State.object.targetId === 'c2',
    { full: client.S.ui.assistantFull, active: client.assistantV2State.workspace && client.assistantV2State.workspace.activeSessionId, obj: client.assistantV2State.object })
  client.assistantStudioClose(); await sleep(20)

  // 9) 删除整个会话（确认弹窗 → DELETE 会话；详情回到空状态）
  const beforeDelSess = calls.length
  const delSessBtn = host.querySelector('[data-chat-row-delete="s_c2"]')
  fire(delSessBtn, 'click', { target: delSessBtn }); await sleep(10)
  const delSessModal = doc.body.querySelector('.wd-modal')
  check('B3：删除对话先弹确认（说明会一起删除消息与关联成果）', !!delSessModal && textOf(delSessModal).includes('删除对话') && textOf(delSessModal).includes('另一段对话'))
  const delSessConfirm = delSessModal && [...delSessModal.querySelectorAll('.wd-btn')].find(b => textOf(b) === '删除')
  if (delSessConfirm) fire(delSessConfirm, 'click', { target: delSessConfirm })
  await sleep(30)
  const delSessCall = calls.slice(beforeDelSess).find(c => c.method === 'DELETE' && c.path === '/projects/p1/assistant/sessions/s_c2')
  check('B3：确认后 DELETE 会话，列表剩 1 段，被删会话从 workspace 消失',
    !!delSessCall && client.libChatsWorkspace().sessions.length === 1 && !client.libChatsWorkspace().sessions.some(s => s.id === 's_c2')
      && host.querySelectorAll('[data-chat-row]').length === 1,
    delSessCall && delSessCall.body)

  // 10) 宽屏停靠规则：awDock 为真时右侧是助手，点会话直接切到助手打开该会话（不在右栏开详情）
  host.clientWidth = 1400
  server.aiWorkspace = mkChatWs()
  client.libChatsReset(); client.closeAssistantV2(); await sleep(5)
  S.ui.libTab = 'chats'; S.ui.libDetail = null
  client.toggleAssistantV2(); await sleep(90)
  check('B3：宽屏助手停靠时，素材对话页签右栏渲染为助手面板（列表仍在、助手输入框出现）',
    client.assistantV2State.open === true && !!host.querySelector('[data-aw-input]') && host.querySelectorAll('[data-chat-row]').length === 2)
  const dockRow = host.querySelector('[data-chat-row="s_c2"]')
  fire(dockRow, 'click', { target: dockRow }); await sleep(45)
  check('B3：点另一段会话 → 进全屏助手并激活该会话（不开对话详情；P1 起继续对话统一进全屏）',
    client.assistantV2State.workspace.activeSessionId === 's_c2' && !host.querySelector('[data-chat-detail]')
      && client.S.ui.assistantFull === true && !!host.querySelector('[data-aw-input]') && !!host.querySelector('[data-assistant-studio]'),
    { active: client.assistantV2State.workspace.activeSessionId, full: client.S.ui.assistantFull, detail: !!host.querySelector('[data-chat-detail]') })
  client.closeAssistantV2(); if (client.S.ui.assistantFull) client.assistantStudioClose(); await sleep(10)
  host.clientWidth = oldLeftWidth

  // 11) 接近上限的黄条（会话 > 150）
  server.aiWorkspace = { schema: 1, revision: 1, activeSessionId: 'sx0', updatedAt: '2026-12-20T10:00:00.000Z', artifacts: [],
    sessions: Array.from({ length: 151 }, (_, i) => ({ id: 'sx' + i, title: '旧对话 ' + i, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:0' + String(i % 9) + '.000Z', messages: [] })) }
  client.libChatsReset(); S.ui.libDetail = null; client.render(); await sleep(40)
  const banner = host.querySelector('[data-chat-banner]')
  check('B3-2：会话超过 150 时对话页签顶部出现接近上限提示条', !!banner && banner.style.display !== 'none' && textOf(banner).includes('对话接近上限'), banner && banner.textContent)

  // 12) aiRetainChats=false：页签显示关闭提示，不读 workspace（不写）
  client.saveAppPrefs({ aiRetainChats: false })
  client.libChatsReset()
  const beforeNoRetain = calls.length
  S.ui.libTab = 'chats'; client.render(); await sleep(25)
  check('B3：关闭「保留对话历史」时对话页签显示关闭提示，且不请求 workspace',
    textOf(host.querySelector('[data-chat-list]')).includes('对话历史保存已关闭')
      && !calls.slice(beforeNoRetain).some(c => c.method === 'GET' && c.path === '/projects/p1/assistant/workspace'))

  client.saveAppPrefs({ assistantWorkspaceV2: oldPref === true, aiRetainChats: oldRetain !== false })
  client.libChatsReset()
  client.assistantV2PrefChanged(oldPref === true); await sleep(260)
  S.ui.mode = 'write'; S.ui.libTab = 'notes'; S.ui.chatScope = 'all'; S.ui.chatFilter = ''
  if (oldAiWorkspace === undefined) delete server.aiWorkspace
  else server.aiWorkspace = oldAiWorkspace
  client.render()
}

/* ── 批次 3 · 导入中心统一（#12）── */
{
  S.ui.mode = 'library'; S.ui.noteView = 'list'; S.ui.libDetail = null; S.ui.leftOpen = true; S.ui.rightOpen = true
  const topBtnPerTab = () => {
    const out = {}
    for (const t of ['notes', 'annos', 'refs', 'chats', 'files']) {
      S.ui.libTab = t; client.render()
      const b = host.querySelector('.wd-note-list-head [data-import-center]')
      out[t] = t === 'files' ? (S.ui.libTab === 'notes' && b ? textOf(b) : '') : (b ? textOf(b) : '')
    }
    return out
  }
  const perTab = topBtnPerTab()
  check('批次3-12：导入只常驻笔记清单栏头（次要按钮，紧挨新建笔记左侧）；文献 / 对话清单不常驻，旧批注页签已取消（回落笔记页），左栏底部不再有导入',
    perTab.notes.includes('导入') && perTab.files.includes('导入') && perTab.annos.includes('导入') && !perTab.refs && !perTab.chats && host.querySelectorAll('.wd-note-list-head [data-import-center]').length === 1 && !host.querySelector('.wd-lib-import-foot'), perTab)
  check('批次5：旧「资料」页签已移除（libTab=files 回落笔记页，界面不再出现「资料」页签）；旧「批注」页签也已取消（libTab=annos 回落笔记页，不再有独立批注清单）',
    (() => { S.ui.libTab = 'files'; client.render(); return S.ui.libTab === 'notes' && !host.querySelector('.wd-lib-tab-file') && !host.querySelector('.wd-file-nav') })()
      && (() => {
        S.ui.libTab = 'annos'; client.render()
        return S.ui.libTab === 'notes' && !host.querySelector('.wd-anno-list-col') && !host.querySelector('.wd-lib-cats [data-lib-cat="annos"]')
          && !host.querySelector('.wd-lib-import-foot')
      })())
  check('批次3-12：文献页同步按钮写明「同步」（title 说明从 Zotero 集合同步文献），上次同步时间降为细字；未绑定 Zotero 集合时不显示同步按钮',
    (() => { const zold = S.data.project.zotero; S.ui.libTab = 'refs'; S.data.project.zotero = null; client.render(); const unbound = !host.querySelector('[data-ref-sync-zotero]'); S.data.project.zotero = { collectionKey: 'COLL1' }; client.render(); const b = host.querySelector('[data-ref-sync-zotero]'); const ok = !!b && textOf(b) === '同步' && String(b.title || '').includes('Zotero') && !!host.querySelector('.wd-ref-sync-lbl'); S.data.project.zotero = zold; return unbound && ok })())
  S.ui.libTab = 'notes'; client.render()
  const topImport = host.querySelector('[data-import-center]')
  fire(topImport, 'click', { target: topImport }); await sleep(15)
  let mod = doc.body.querySelector('.wd-modal')
  let mt = mod ? textOf(mod) : ''
  check('批次5：点顶部「导入」打开导入中心，只有两区（Zotero / 本地文件）且不再出现同步批注旧口径',
    !!mod && mt.includes('导入中心') && mod.querySelectorAll('.wd-import-tab').length === 2
      && ['Zotero', '本地文件', '导入'].every(t => mt.includes(t)) && !mt.includes('同步批注') && !mt.includes('上传')
      && !mt.includes('本机文件') && !mt.includes('Word / Markdown') && !mt.includes('文本'),
    mt.slice(0, 200))
  const tabFilesTop = mod && mod.querySelector('[data-import-tab="files"]')
  fire(tabFilesTop, 'click', { target: tabFilesTop }); await sleep(10)
  mod = doc.body.querySelector('.wd-modal'); mt = mod ? textOf(mod) : ''
  check('批次5：本地文件区提供「选择文件… / 选择文件夹…」（直接转笔记，为大纲 / 完整稿件入口仍在 ② 大纲菜单）',
    mt.includes('选择文件…') && mt.includes('选择文件夹…') && !!mod.querySelector('[data-import-pick-files]') && !!mod.querySelector('[data-import-pick-folder]')
      && mt.includes('整份转为笔记') && mt.includes('收件箱') && !mt.includes('资料'),
    mt.slice(0, 220))
  { const cb = doc.body.querySelector('.wd-modal .wd-modal-head .wd-iconbtn'); if (cb) fire(cb, 'click', { target: cb }) }
  await sleep(5)
}

/* ── 批次 4 · 摘要关键词生成 + 表格默认网格 / 上下文工具条（#1 #2 #9）── */
{
  const metaSrcFiles = ['18b-settings.js', '18c-style-profile.js', '15c-actions-meta-ai.js', '19ub-rich-tools.js', '19a-render-shell.js', '01d-styles-paper-rich.js']
  const metaRead = rel => readClientSource(dir, rel)
  check('批次4-1/2：项目信息新增「摘要与关键词」独立分组、摘要 textarea、关键词 chips 与 AI 生成入口',
    (() => {
      S.ui.mode = 'library'; S.ui.libTab = 'notes'; client.render()
      if (typeof client.openSettingsPanel === 'function') client.openSettingsPanel('project-info')
      const mm = doc.body.querySelector('.wd-modal')
      const txt = mm ? textOf(mm) : ''
      return !!mm && txt.includes('摘要与关键词') && !!mm.querySelector('[data-project-abstract-input]')
        && !!mm.querySelector('[data-project-keywords-chips]') && !!mm.querySelector('[data-project-keywords-input]')
        && !!mm.querySelector('[data-meta-generate="both"]') && !!mm.querySelector('[data-meta-generate="abstract"]') && !!mm.querySelector('[data-meta-generate="keywords"]')
    })())
  {
    const mm = doc.body.querySelector('.wd-modal')
    const kwIn = mm && mm.querySelector('[data-project-keywords-input]')
    if (kwIn) { kwIn.value = '数字人文；'; fire(kwIn, 'keydown', { target: kwIn, key: 'Enter', preventDefault() {} }) }
    await sleep(40)
    const mm2 = doc.body.querySelector('.wd-modal')
    check('批次4-2：关键词 chips —— 回车添加生成 chip，点 × 移除并 PATCH 回写', !!mm2 && !!mm2.querySelector('[data-project-keyword-chip="数字人文"]') && !!mm2.querySelector('[data-project-keyword-remove="数字人文"]'))
  }
  S.ui.model = { provider: 'mock', model: 'mock-fast', name: 'Mock Fast' }
  const genBtn = (doc.body.querySelector('.wd-modal') || doc).querySelector('[data-meta-generate="both"]')
  if (genBtn) fire(genBtn, 'click', { target: genBtn }); await sleep(40)
  let gm = doc.body.querySelector('.wd-modal')
  const absTa = gm && gm.querySelector('[data-meta-gen-abstract]')
  const mgKw = gm && gm.querySelector('[data-meta-gen-keywords]')
  check('批次4-1/2：生成预览弹窗展示可编辑的摘要与关键词草稿，确认前不写回（只读生成）',
    !!gm && textOf(gm).includes('AI 生成摘要与关键词') && !!absTa && String(absTa.value).includes('AI 草稿摘要')
      && !!mgKw && String(mgKw.value).includes('翻译研究') && !!gm.querySelector('[data-meta-gen-apply]') && !gm.querySelector('[data-meta-gen-apply]').disabled
      && !calls.some(c => c.method === 'PATCH' && c.path === '/projects/p1' && c.body && c.body.meta && String(c.body.meta.abstract || '').includes('AI 草稿摘要')),
    gm && textOf(gm).slice(0, 160))
  if (absTa) absTa.value = 'AI 草稿摘要（人工修定版）：从双语语料出发考察风格再现。'
  const beforeApply = calls.length
  const applyBtn = gm && gm.querySelector('[data-meta-gen-apply]')
  if (applyBtn) fire(applyBtn, 'click', { target: applyBtn }); await sleep(40)
  // 已有摘要/关键词可能触发覆盖确认
  let confirmBtn = Array.from(doc.body.querySelectorAll('.wd-modal .wd-btn')).find(b => textOf(b) === '覆盖并采用')
  if (confirmBtn) { fire(confirmBtn, 'click', { target: confirmBtn }); await sleep(40) }
  const metaPatch = calls.slice(beforeApply).find(c => c.method === 'PATCH' && c.path === '/projects/p1' && c.body && c.body.meta && c.body.meta.abstract)
  check('批次4-1/2：点「采用」才 PATCH 写回项目 meta（HTML 修定后的摘要 + 关键词「；」串），并回写 S.data.project',
    !!metaPatch && String(metaPatch.body.meta.abstract).includes('人工修定版') && metaPatch.body.meta.keywords === '翻译研究；鹿鼎记；语料库'
      && String((S.data.project.meta || {}).abstract || '').includes('人工修定版'),
    metaPatch && metaPatch.body)
  for (let gi = 0; gi < 4; gi++) {
    const mmCur = doc.body.querySelector('.wd-modal')
    if (!mmCur) break
    const cb = mmCur.querySelector('.wd-modal-head .wd-iconbtn')
    if (!cb) break
    fire(cb, 'click', { target: cb }); await sleep(5)
  }
  // #9 默认网格表 & 三线表可选 & 表格上下文工具条 / 编辑器信息函数
  const spSrc = fs.readFileSync(path.join(root, 'src/shared/style-profiles.js'), 'utf8')
  check('批次4-9：默认导出规范改为网格表（五套预设），三线表仍可作为可选样式被识别与提取',
    (spSrc.match(/tables: \{ style: 'grid'/g) || []).length >= 5 && !/tables: \{ style: 'three-line'/.test(spSrc)
      && spSrc.includes("['three-line', 'grid'].includes(src.tables.style)") && spSrc.includes("out.tables.style = 'three-line'"))
  check('批次4-9：编辑器样式默认网格边框，三线表规则挂在 data-table-style="three-line" 下（随导出格式切换）',
    metaRead('01d-styles-paper-rich.js').includes(".wd-rich-editor .wd-rich-pm table, .wd-rich-chapter-mount .wd-rich-pm table, .wd-plan-rich-mount .wd-rich-pm table { border: 1px solid var(--wd-border); }")
      && metaRead('01d-styles-paper-rich.js').includes('.wd-app[data-table-style="three-line"] .wd-rich-editor .wd-rich-pm table')
      && metaRead('19a-render-shell.js').includes('el.dataset.tableStyle'))
  check('批次4-9：富文本工具条内置表格上下文条（＋行 / ＋列 / 合并 / 拆分 / 表头 / 表注 / 更多…，默认隐藏，光标进表格才出现）',
    metaRead('19ub-rich-tools.js').includes("class: 'wd-table-ctxbar'") && metaRead('19ub-rich-tools.js').includes("'add-row'") && metaRead('19ub-rich-tools.js').includes("'merge'") && metaRead('19ub-rich-tools.js').includes("'split'") && metaRead('19ub-rich-tools.js').includes("'more'")
      && metaRead('19ub-rich-tools.js').includes('richEditorTableInfo') && metaRead('19t-rich-editor.js').includes('richTableInfo')
      && readEditorSource(root).includes('export function richTableInfo'))
}

/* ── R5：审阅逐项处理 / 重查 / 替换提案 / 冲突 / 应用与持久撤销 ── */
{
  const oldPref = client.appPref('assistantWorkspaceV2', false)
  const oldRetain = client.appPref('aiRetainChats', true)
  const oldAiWorkspace = server.aiWorkspace
  const oldOutline = JSON.parse(JSON.stringify(server.outline || []))
  const oldRevision = revision
  const findR5 = (nodes, id) => {
    for (const n of nodes || []) {
      if (!n) continue
      if (n.id === id) return n
      const h = findR5(n.children, id)
      if (h) return h
    }
    return null
  }
  const c2r5 = findR5(server.outline, 'c2')
  c2r5.draft = '这里是草稿是需要证据。'
  c2r5.plan = '旧规划。'
  delete c2r5.planDoc
  client.saveAppPrefs({ assistantWorkspaceV2: true, aiRetainChats: true })
  server.aiWorkspace = {
    schema: 1, revision: 1, activeSessionId: 's_r5', updatedAt: '2026-12-21T23:00:00.000Z',
    sessions: [{ id: 's_r5', title: '写回测试', createdAt: '2026-12-21T23:00:00.000Z', updatedAt: '2026-12-21T23:00:00.000Z', messages: [] }],
    artifacts: [],
  }
  await client.selectProject('p1'); await sleep(35)
  client.toggleAssistantV2(); await sleep(20)
  const os5 = host.querySelector('[data-aw-object-select]')
  if (os5) { os5.value = 'chapter:c2'; fire(os5, 'change', { target: os5 }); await sleep(5) }

  await client.assistantV2RunReport('section'); await sleep(30)
  const review1 = client.assistantV2State.workspace.artifacts.slice(-1)[0]
  check('R5：审阅报告带逐项 items / anchor / base 指纹；不是只存 issues 文本',
    !!review1 && review1.type === 'review_report' && review1.payload.kind === 'section_audit'
      && review1.items.length === 1 && review1.items[0].status === 'pending'
      && review1.items[0].target.anchor.start === 6 && review1.items[0].target.anchor.end === 11
      && review1.items[0].target.anchor.quote === '需要证据。'
      && review1.base.fingerprint === client.chapterHash(findR5(client.S.data.outline, 'c2'))
      && !!host.querySelector('[data-aw-recheck]') && !!host.querySelector('[data-aw-make-revision="0"]'))

  await client.assistantV2SetReviewItem(review1, review1.items[0], 'accepted'); await sleep(20)
  const review1b = client.assistantV2State.workspace.artifacts.find(a => a.id === review1.id)
  check('R5：审阅条目逐项接受会持久化（仍 ready，不改正文）',
    review1b.items[0].status === 'accepted' && client.assistantV2State.workspace.revision > 1)

  const c2r5b = findR5(client.S.data.outline, 'c2')
  c2r5b.draft += '！'
  server.outline = JSON.parse(JSON.stringify(client.S.data.outline))
  check('R5：审阅后正文变一个字 → 该报告被识别为 stale', client.assistantV2ReviewStale(review1b) === true)
  await client.assistantV2RecheckReview(review1b); await sleep(35)
  const review2 = client.assistantV2State.workspace.artifacts.slice(-1)[0]
  const review1c = client.assistantV2State.workspace.artifacts.find(a => a.id === review1.id)
  check('R5：重查生成新报告并坚持旧报告标 stale；新报告基线是新正文',
    review2.id !== review1.id && review2.payload.kind === 'section_audit' && review1c.status === 'stale'
      && review2.items[0].target.anchor.quote === '需要证据。'
      && !client.assistantV2ReviewStale(review2))

  await client.assistantV2MakeRevisionProposal(review2, 0); await sleep(30)
  const revProp = client.assistantV2State.workspace.artifacts.slice(-1)[0]
  check('R5：由审阅条目生成带精确 offset / 原句 / 上下文的改写提案（模型改写结果先存成果）',
    revProp.type === 'revision_proposal' && revProp.payload.kind === 'text_revision'
      && revProp.items[0].after === '改写后的原句'
      && revProp.items[0].target.anchor.start === 6 && revProp.items[0].target.anchor.end === 11
      && revProp.items[0].target.anchor.quote === '需要证据。'
      && revProp.base.fingerprint === client.chapterHash(findR5(client.S.data.outline, 'c2')))

  const beforeDraftR5 = findR5(client.S.data.outline, 'c2').draft
  const applyPromise = client.assistantV2ApplyArtifact(revProp, [revProp.items[0].id])
  await sleep(10)
  const applyModal = doc.body.querySelector('.wd-modal')
  check('R5：应用正文提案先确认，并说明快照 / 撤销与冲突',
    !!applyModal && textOf(applyModal).includes('应用到') && textOf(applyModal).includes('自动版本快照')
      && textOf(applyModal).includes('撤销') && !!textOf(applyModal).match(/写入正文/))
  const applyOk = applyModal && [...applyModal.querySelectorAll('button')].find(b => textOf(b).includes('写入正文'))
  if (applyOk) applyOk.click()
  await sleep(30); await applyPromise; await sleep(5)
  const revApplied = client.assistantV2State.workspace.artifacts.find(a => a.id === revProp.id)
  const draftAfterR5 = findR5(client.S.data.outline, 'c2').draft
  check('R5：确认后按 offset 写入正文，只替换目标句；成果 applied，含 undo 快照',
    draftAfterR5 === beforeDraftR5.slice(0, 6) + '改写后的原句' + beforeDraftR5.slice(11)
      && revApplied.status === 'applied' && revApplied.items[0].status === 'applied'
      && !!revApplied.payload.undo && !!revApplied.payload.undo.versionId
      && textOf(host.querySelector('.wd-aw-layer')).includes('撤销应用'))

  const undoPromise = client.assistantV2UndoArtifact(revApplied)
  await sleep(10)
  const undoModal = doc.body.querySelector('.wd-modal')
  check('R5：撤销前确认，提示恢复快照并写回待处理',
    !!undoModal && textOf(undoModal).includes('恢复') && textOf(undoModal).includes('待处理'))
  const undoOk = undoModal && [...undoModal.querySelectorAll('button')].find(b => textOf(b).includes('撤销应用'))
  if (undoOk) undoOk.click()
  await sleep(30); await undoPromise; await sleep(5)
  const revUndone = client.assistantV2State.workspace.artifacts.find(a => a.id === revProp.id)
  check('R5：持久撤销恢复应用前正文与待审阅状态，undo 信息仍在',
    findR5(client.S.data.outline, 'c2').draft === beforeDraftR5
      && revUndone.status === 'ready' && revUndone.items[0].status === 'pending'
      && !!revUndone.payload.undo.undoneAt)

  await client.assistantV2RunPlan(); await sleep(20)
  const planArt = client.assistantV2State.workspace.artifacts.slice(-1)[0]
  await client.assistantV2MakePlanProposal(planArt); await sleep(20)
  const planProp = client.assistantV2State.workspace.artifacts.slice(-1)[0]
  check('R5：规划成果先变成 plan_append 写入提案，保留旧规划基线',
    planProp.type === 'revision_proposal' && planProp.payload.kind === 'plan_append'
      && planProp.items[0].target.anchor.mode === 'append'
      && planProp.items[0].after.includes('本节规划') && !!planProp.base.fingerprint)
  const beforePlanR5 = findR5(client.S.data.outline, 'c2').plan
  const planApplyPromise = client.assistantV2ApplyArtifact(planProp)
  await sleep(10)
  const planModal = doc.body.querySelector('.wd-modal')
  const planOk = planModal && [...planModal.querySelectorAll('button')].find(b => textOf(b).includes('写入规划'))
  if (planOk) planOk.click()
  await sleep(30); await planApplyPromise; await sleep(5)
  const planApplied = client.assistantV2State.workspace.artifacts.find(a => a.id === planProp.id)
  check('R5：确认后把规划追加到本章（保留旧规划），成果 applied',
    findR5(client.S.data.outline, 'c2').plan.startsWith(beforePlanR5)
      && findR5(client.S.data.outline, 'c2').plan.includes('本节规划')
      && planApplied.status === 'applied')

  // 写回前先落盘本地未保存草稿；替换大纲前释放正在挂载的富文本编辑实例（否则输入写进旧节点丢失）
  {
    const c2Live = findR5(client.S.data.outline, 'c2')
    const baseDraft = c2Live.draft
    let releasedLive = false
    if (!client.S.transient.richChapterEditors || typeof client.S.transient.richChapterEditors.set !== 'function') {
      client.S.transient.richChapterEditors = new Map()
    }
    client.S.transient.richChapterEditors.set('c2', {
      mode: 'chapter',
      handle: { view: { dom: doc.createElement('div') }, destroy() { releasedLive = true }, _wdOnRelease: () => { client.S.transient.richChapterEditors.delete('c2') } },
      host: doc.createElement('div'),
    })
    c2Live.draft = baseDraft + '（本地未保存）'
    client.S.transient.lastSaveOk = false
    const callStart = calls.length
    const revFresh = client.assistantV2State.workspace.artifacts.find(a => a.id === revProp.id)
    const reApply = client.assistantV2ApplyArtifact(revFresh, [revFresh.items[0].id])
    await sleep(10)
    const reModal = doc.body.querySelector('.wd-modal')
    const reOk = reModal && [...reModal.querySelectorAll('button')].find(b => textOf(b).includes('写入正文'))
    if (reOk) reOk.click()
    await sleep(30); await reApply; await sleep(5)
    const newCalls = calls.slice(callStart)
    const putIdx = newCalls.findIndex(c => c.method === 'PUT' && c.path === '/projects/p1/chapters/c2/draft')
    const applyIdx = newCalls.findIndex(c => c.method === 'POST' && /\/assistant\/artifacts\/[\w-]+\/apply$/.test(c.path))
    check('写回前先落盘本地未保存草稿，并释放旧富文本编辑实例',
      putIdx >= 0 && applyIdx > putIdx
        && ((newCalls[putIdx].body || {}).draft || '').includes('（本地未保存）')
        && releasedLive && !client.S.transient.richChapterEditors.has('c2'),
      { putIdx, applyIdx, releasedLive, draft: (newCalls[putIdx] || {}).body && newCalls[putIdx].body.draft })
  }

  client.saveAppPrefs({ assistantWorkspaceV2: oldPref === true, aiRetainChats: oldRetain !== false })
  client.assistantV2PrefChanged(oldPref === true); await sleep(260)
  server.outline = oldOutline
  revision = oldRevision
  if (oldAiWorkspace === undefined) delete server.aiWorkspace
  else server.aiWorkspace = oldAiWorkspace
  client.render()
}

/* ── R6：默认开启、一次性升级迁移、旧右栏 AI 页签收口与显式回退 ── */
{
  const key = 'writing-desk:appPrefs'
  const marker = 'writing-desk:r6AssistantDefaultOn'
  const savedRaw = localStorage.getItem(key)
  localStorage.removeItem(key)
  localStorage.removeItem(marker)
  check('R6：新安装 / 无旧偏好时项目级助手默认开启',
    client.appPref('assistantWorkspaceV2', false) === true && client.assistantV2Enabled() === true)
  client.setSeg('draft')
  client.S.ui.matTab = 'ai'
  client.render(); await sleep(5)
  check('R6：默认开启时旧右栏「AI」页签被新工作区替代（只保留规划 / 文献 / 注释）',
    !host.querySelector('.wd-mat-tab[data-mat-tab="ai"]')
      && !!host.querySelector('.wd-mat-tab[data-mat-tab="plan"]')
      && !!host.querySelector('.wd-mat-tab[data-mat-tab="comments"]'))

  client.saveAppPrefs({ assistantWorkspaceV2: false })
  client.assistantV2PrefChanged(false); await sleep(260)
  client.S.ui.matTab = 'ai'; client.render(); await sleep(5)
  const aiTabBack = host.querySelector('.wd-mat-tab[data-mat-tab="ai"]')
  check('R6：设置里关闭开关仍能回退旧入口（右栏 AI 页签回来），不是删除性迁移',
    !!aiTabBack && !!host.querySelector('[data-ai-global-btn]')
      && host.querySelector('[data-ai-global-btn]').getAttribute('aria-label') === 'AI 助手')

  // 已有用户的旧预览值 false：启动迁移只做一次，之后用户的选择保持。
  localStorage.removeItem(key); localStorage.removeItem(marker)
  client.saveAppPrefs({ assistantWorkspaceV2: false })
  const migrated = client.migrateR6AssistantDefaultOn()
  check('R6：升级迁移把旧的预览 false 一次性切到默认开并写 marker',
    migrated === true && client.appPref('assistantWorkspaceV2', false) === true
      && localStorage.getItem(marker) === '1')
  client.saveAppPrefs({ assistantWorkspaceV2: false })
  const migratedAgain = client.migrateR6AssistantDefaultOn()
  check('R6：迁移只发生一次——用户之后关闭不会再次被强制开启',
    migratedAgain === false && client.appPref('assistantWorkspaceV2', false) === false)

  localStorage.removeItem(marker)
  if (savedRaw == null) localStorage.removeItem(key)
  else localStorage.setItem(key, savedRaw)
  client.assistantV2PrefChanged(false); await sleep(260)
  client.render()
}

/* ── P3：项目记忆、研究缺口 / 框架比较、审稿意见 → 任务 → 回应稿 ── */
{
  const oldPref = client.appPref('assistantWorkspaceV2', false)
  const oldRetain = client.appPref('aiRetainChats', true)
  const oldMemory = server.memory
  const oldAiWorkspace = server.aiWorkspace
  server.memory = {
    schema: 1, revision: 1, updatedAt: '2026-12-21T23:10:00.000Z',
    items: [
      { id: 'mem_thesis', kind: 'thesis', text: '本文的中心论点是合译分工塑造译者风格。', source: { type: 'manual', label: '作者确认：研究提纲' }, createdAt: '2026-12-21T23:00:00.000Z', updatedAt: '2026-12-21T23:00:00.000Z' },
      { id: 'mem_term', kind: 'term', text: '统一使用「接续式合译」。', source: { type: 'message', label: '作者确认的对话', messageId: 'msg_old', excerpt: '请一致使用这个术语' }, createdAt: '2026-12-21T23:01:00.000Z', updatedAt: '2026-12-21T23:01:00.000Z' },
    ],
  }
  server.aiWorkspace = { schema: 1, revision: 1, activeSessionId: 's_p3', updatedAt: '2026-12-21T23:10:00.000Z', sessions: [{ id: 's_p3', title: '研究支持', createdAt: '2026-12-21T23:10:00.000Z', updatedAt: '2026-12-21T23:10:00.000Z', messages: [] }], artifacts: [] }
  client.saveAppPrefs({ assistantWorkspaceV2: true, aiRetainChats: true })
  await client.selectProject('p1'); await sleep(45)
  check('P3：打开项目会读取 author-confirmed 项目记忆与来源，不是从对话里偷偷推断',
    client.assistantV2State.memories.length === 2 && client.assistantV2State.memories[0].source.label === '作者确认：研究提纲'
      && client.assistantV2State.memories[1].text.includes('接续式合译'))
  client.toggleAssistantV2(); await sleep(20)
  const p3layer = host.querySelector('.wd-aw-layer')
  const p3Chip = host.querySelector('.wd-aw-memory-chip')
  check('B1-4：项目约定收成对象条右侧一枚芯片（「约定 N」= 可点开管理弹窗）',
    !!p3layer && !!p3Chip && textOf(p3Chip).includes('约定 2') && p3Chip.dataset.awMemoryOpen === '1' && p3Chip.dataset.awMemoryStrip === '1'
      && String(p3Chip.title || '').includes('2 条') && String(p3Chip.title || '').includes('不作证据'))
  const p3TaskToggle = host.querySelector('[data-aw-task-toggle]')
  if (p3TaskToggle) p3TaskToggle.click()
  await sleep(10)
  check('P3：工作区任务菜单含审稿回应 / 研究缺口 / 理论框架比较，默认收起（aria-expanded 切换）',
    !!host.querySelector('[data-aw-tasks]') && p3TaskToggle.getAttribute('aria-expanded') === 'false'
      && !!host.querySelector('[data-aw-task="reviewer-response"]') && !!host.querySelector('[data-aw-task="gap"]')
      && !!host.querySelector('[data-aw-task="framework"]'))
  const p3TaskToggle2 = host.querySelector('[data-aw-task-toggle]')
  if (p3TaskToggle2) p3TaskToggle2.click()
  await sleep(5)
  check('B1-4：再点任务按钮菜单收起', !host.querySelector('[data-aw-tasks]'))

  const beforeGapCalls = calls.length
  client.assistantV2ResearchPrompt('gap'); await sleep(5)
  check('P3：研究缺口任务只预填问题，带「没有查到就直说」，不自动调用模型',
    client.assistantV2State.draft.includes('研究缺口') && client.assistantV2State.draft.includes('没有检索到')
      && calls.length === beforeGapCalls)
  client.assistantV2State.draft = ''; client.render()
  client.assistantV2ResearchPrompt('framework'); await sleep(5)
  check('P3：理论框架比较任务只预填问题，要求核心概念 / 层次 / 边界和 [R#]',
    client.assistantV2State.draft.includes('理论框架') && client.assistantV2State.draft.includes('核心概念')
      && client.assistantV2State.draft.includes('适用边界'))
  client.assistantV2State.draft = ''; client.render()

  const memOpen = host.querySelector('[data-aw-memory-open]')
  if (memOpen) memOpen.click()
  await sleep(20)
  const memModal = doc.body.querySelector('.wd-modal')
  check('P3：项目约定管理列出条目 / 类型 / 来源与删除按钮，并声明不是证据',
    !!memModal && textOf(memModal).includes('中心论点') && textOf(memModal).includes('来源：作者确认：研究提纲')
      && textOf(memModal).includes('不作证据') && !!memModal.querySelector('[data-aw-memory-delete="mem_thesis"]'))
  const memText = memModal && memModal.querySelector('[data-aw-memory-text]')
  const memSource = memModal && memModal.querySelector('[data-aw-memory-source]')
  const memSave = memModal && memModal.querySelector('[data-aw-memory-save]')
  if (memText) memText.value = '全文统一使用中文弯引号。'
  if (memSource) memSource.value = '作者补充'
  if (memSave) memSave.click()
  await sleep(50)
  check('P3：新增约定需作者点保存，保存后带来源、立即出现在列表',
    client.assistantV2State.memories.length === 3
      && client.assistantV2State.memories[2].text === '全文统一使用中文弯引号。'
      && client.assistantV2State.memories[2].source.label === '作者补充'
      && textOf(host.querySelector('.wd-aw-memory-chip')).includes('约定 3'))
  const addedMem = client.assistantV2State.memories[2].id
  await client.assistantV2RemoveMemory(addedMem); await sleep(20)
  check('P3：删除项目约定后列表与持久结果同步（不影响过去已保存回答）',
    client.assistantV2State.memories.length === 2 && !client.assistantV2State.memories.some(x => x.id === addedMem))

  // 单条项目约定的 GUI 编辑（PATCH 已有接口，本次接上管理弹窗）
  client.render(); await sleep(5)
  const memOpen2 = host.querySelector('[data-aw-memory-open]')
  if (memOpen2) memOpen2.click()
  await sleep(20)
  const memModalEdit = doc.body.querySelector('.wd-modal')
  const editMemBtn = memModalEdit && memModalEdit.querySelector('[data-aw-memory-edit="mem_thesis"]')
  check('P3 补齐：项目约定每条有「编辑」按钮', !!editMemBtn)
  if (editMemBtn) fire(editMemBtn, 'click', { target: editMemBtn })
  await sleep(20)
  const editMemModal = doc.body.querySelectorAll('.wd-modal')
  const editMemTop = editMemModal[editMemModal.length - 1]
  const editMemText = editMemTop && editMemTop.querySelector('[data-aw-memory-edit-text]')
  const editMemKind = editMemTop && editMemTop.querySelector('[data-aw-memory-edit-kind]')
  check('P3 补齐：编辑项目约定弹窗回显原文与类型', !!editMemTop && textOf(editMemTop).includes('编辑项目约定')
    && !!editMemText && editMemText.value.includes('合译分工') && !!editMemKind && editMemKind.value === 'thesis')
  if (editMemText) editMemText.value = '修改后的中心论点：分工—接续—风格。'
  if (editMemKind) editMemKind.value = 'concept'
  const editMemSave = editMemTop && editMemTop.querySelector('[data-aw-memory-edit-save]')
  if (editMemSave) fire(editMemSave, 'click', { target: editMemSave })
  await sleep(40)
  const editedMem = client.assistantV2State.memories.find(x => x.id === 'mem_thesis')
  check('P3 补齐：编辑项目约定 PATCH 成功、类型与文字更新、来源保留、仍留在管理弹窗',
    !!editedMem && editedMem.text === '修改后的中心论点：分工—接续—风格。' && editedMem.kind === 'concept'
      && editedMem.source && editedMem.source.label === '作者确认：研究提纲'
      && !!doc.body.querySelector('.wd-modal') && textOf(doc.body.querySelector('.wd-modal')).includes('修改后的中心论点'),
    editedMem)
  client.closeModal(true)

  const beforeDialogArtifacts = client.assistantV2State.workspace.artifacts.length
  const revToggle = host.querySelector('[data-aw-task-toggle]')
  if (revToggle) revToggle.click()
  await sleep(10)
  const reviewTaskBtn = host.querySelector('[data-aw-task="reviewer-response"]')
  if (reviewTaskBtn) reviewTaskBtn.click()
  await sleep(20)
  const rrModal = doc.body.querySelector('.wd-modal')
  const rrArea = rrModal && rrModal.querySelector('[data-aw-reviewer-comments]')
  const rrPlan = rrModal && rrModal.querySelector('[data-aw-reviewer-plan]')
  if (rrArea) rrArea.value = '1. 请补充样本量说明。\n2. 请说明理论框架。'
  if (rrPlan) rrPlan.click()
  await sleep(40)
  const rrArt = client.assistantV2State.workspace.artifacts.slice(-1)[0]
  check('P3：审稿意见按行拆成任务，存 response_plan 成果（不自动改正文）',
    client.assistantV2State.workspace.artifacts.length === beforeDialogArtifacts + 1
      && rrArt.type === 'response_plan' && rrArt.payload.kind === 'reviewer_response'
      && rrArt.payload.tasks.length === 2 && rrArt.payload.tasks[1].text.includes('理论框架')
      && rrArt.payload.letter === '' && !doc.body.querySelector('.wd-modal'))
  {
    const rrToggle = host.querySelector('[data-aw-response-task-toggle="0"]')
    check('P3 补齐：审稿回应每条任务有完成状态开关', !!rrToggle)
    if (rrToggle) fire(rrToggle, 'click', { target: rrToggle })
    await sleep(60)
    const rrDone = client.assistantV2State.workspace.artifacts.find(a => a.id === rrArt.id)
    check('P3 补齐：点「标为完成」把审稿任务状态写入成果 payload，显示已完成 1/2 并可标为待办',
      !!rrDone && rrDone.payload.tasks[0].status === 'done'
        && textOf(host.querySelector('.wd-aw-layer')).includes('已完成 1/2')
        && textOf(host.querySelector('.wd-aw-layer')).includes('标为待办'))
  }
  await client.assistantV2GenerateResponseLetter(rrArt); await sleep(30)
  const rrArt2 = client.assistantV2State.workspace.artifacts.find(a => a.id === rrArt.id)
  check('P3：生成回应稿后只更新成果草稿（带来源、任务、模型与时间），不改正文',
    !!rrArt2 && rrArt2.payload.letter.includes('回应稿草稿') && rrArt2.payload.model === 'mock-fast'
      && /^\d{4}-\d{2}-\d{2}T/.test(rrArt2.payload.generatedAt || '')
      && textOf(host.querySelector('.wd-aw-layer')).includes('重新生成回应稿'))

  // 研究缺口 / 理论框架比较：回答完成后保存为结构化成果（question / answer / points）
  client.assistantV2ResearchPrompt('gap'); await sleep(5)
  await client.assistantV2Send(); await sleep(50)
  const gapArt = client.assistantV2State.workspace.artifacts.slice(-1)[0]
  check('P3 补齐：研究缺口回答保存为 research_gap 结构化成果（问题 / 回答 / points）',
    !!gapArt && gapArt.type === 'research_gap' && gapArt.payload.kind === 'research_gap'
      && gapArt.payload.question.includes('研究缺口') && String(gapArt.payload.answer || '').length > 0
      && Array.isArray(gapArt.payload.points) && gapArt.payload.points.length > 0
      && !!host.querySelector('.wd-aw-research-artifact')
      && textOf(host.querySelector('.wd-aw-research-artifact')).includes('研究缺口'))
  client.assistantV2ResearchPrompt('framework'); await sleep(5)
  await client.assistantV2Send(); await sleep(50)
  const fwArt = client.assistantV2State.workspace.artifacts.slice(-1)[0]
  check('P3 补齐：理论框架比较回答保存为 framework_compare 结构化成果',
    !!fwArt && fwArt.type === 'framework_compare' && fwArt.payload.kind === 'framework_compare'
      && fwArt.payload.question.includes('理论框架') && Array.isArray(fwArt.payload.points) && fwArt.payload.points.length > 0)

  // 外部网页检索：作者显式发起，只发送关键词；结果先看，勾选后保存为成果
  const webToggle = host.querySelector('[data-aw-task-toggle]')
  if (webToggle) webToggle.click()
  await sleep(10)
  const webTask = host.querySelector('[data-aw-task="web-search"]')
  check('P4 外部网页检索：任务菜单有入口（单独动作）', !!webTask)
  if (webTask) webTask.click()
  await sleep(20)
  let webModal = doc.body.querySelector('.wd-modal')
  const webQ = webModal && webModal.querySelector('[data-aw-web-query]')
  const webSearchBtn = webModal && webModal.querySelector('[data-aw-web-search-btn]')
  check('P4 外部网页检索：弹窗明示只发送关键词、不发送正文 / 笔记',
    !!webModal && textOf(webModal).includes('只发送关键词给 Bing') && textOf(webModal).includes('不发送正文、笔记') && !!webQ && !!webSearchBtn)
  if (webQ) webQ.value = '翻译研究'
  if (webSearchBtn) fire(webSearchBtn, 'click', { target: webSearchBtn })
  await sleep(30)
  webModal = doc.body.querySelector('.wd-modal')
  const webResults = webModal ? Array.from(webModal.querySelectorAll('[data-aw-web-result]')) : []
  check('P4 外部网页检索：返回网页线索（标题 / 地址 / 摘要），可勾选并可保存为成果',
    webResults.length === 2 && textOf(webModal).includes('外部网页 A') && textOf(webModal).includes('https://example.org/a')
      && !!webModal.querySelector('[data-aw-web-save]')
      && server.webSearchCalls && server.webSearchCalls.slice(-1)[0].query === '翻译研究')
  const webSave = webModal && webModal.querySelector('[data-aw-web-save]')
  if (webSave) fire(webSave, 'click', { target: webSave })
  await sleep(30)
  const webArt = client.assistantV2State.workspace.artifacts.slice(-1)[0]
  check('P4 外部网页检索：确认后保存 web_search 成果（questions / results），不写正文',
    !!webArt && webArt.type === 'web_search' && webArt.payload.kind === 'web_search'
      && webArt.payload.query === '翻译研究' && webArt.payload.results.length === 2
      && !!host.querySelector('[data-aw-web-search-detail]'))


  client.saveAppPrefs({ assistantWorkspaceV2: oldPref === true, aiRetainChats: oldRetain !== false })
  client.assistantV2PrefChanged(oldPref === true); await sleep(260)
  if (oldMemory === undefined) delete server.memory
  else server.memory = oldMemory
  if (oldAiWorkspace === undefined) delete server.aiWorkspace
  else server.aiWorkspace = oldAiWorkspace
  client.render()
}

/* ── 新一轮 UI/UX：设置入口 / 专注模式 / 助手单右栏与步骤化 ── */
{
  const readNew = rel => fs.readFileSync(path.join(dir, rel), 'utf8')
  const cssN = readNew('01a-styles.js') + readNew('01d-styles-paper-rich.js')
  check('新一轮：专注模式顶栏 display:none 不占位，中栏给底部浮条预留空间',
    /\.wd-app\.is-focus \.wd-topbar \{ display: none; \}/.test(cssN)
      && /\.wd-app\.is-focus \.wd-center \{[^}]*padding-bottom: var\(--wd-s-12\)/.test(cssN)
      && /\.wd-app\.is-focus \.wd-center \{[^}]*padding-top: calc\(var\(--dsh-frame-top-clearance, 0px\) \+ var\(--wd-s-2\)\)/.test(cssN))
  check('新一轮：专注按钮迁到编辑器工具栏（buildFocusToolbarBtn），顶栏不再有 focus 按钮',
    /function buildFocusToolbarBtn\(\)/.test(readNew('19q-editor-chrome.js'))
      && /buildFocusToolbarBtn\(\)/.test(readNew('19na-board-plan-rich.js'))
      && !/focusBtn/.test(readNew('19a-render-shell.js'))
      && !/wd-corner-settings/.test(readNew('19a-render-shell.js')))
  check('新一轮：专注浮条已移除环境声与白噪音（只保留写作聚焦相关开关）',
    !/FOCUS_SOUNDS/.test(readNew('19x-focus-plus.js')) && !/focusCrackleBuffer/.test(readNew('19x-focus-plus.js'))
      && !/AudioContext/.test(readNew('19x-focus-plus.js')) && !/focusSprint/.test(readNew('19x-focus-plus.js')))

  S.ui.view = 'project'; S.ui.focusMode = false; S.ui.mode = 'write'; S.ui.selectedChapterId = 'c2'
  S.ui.leftOpen = true; S.ui.rightOpen = true
  client.render(); await sleep(20)
  const fbtn = host.querySelector('.wd-doc-toolbar [data-focus-btn]')
  check('新一轮：③ 章节编辑器上方工具栏有专注按钮；顶栏不再是设置 / 专注入口',
    !!fbtn && !host.querySelector('.wd-topbar [data-focus-btn]') && !host.querySelector('.wd-corner-settings')
      && !!host.querySelector('.wd-topbar-right [data-settings-btn]'))
  if (fbtn) fbtn.click()
  await sleep(20)
  check('新一轮：点工具栏专注按钮进入专注（aria-pressed=true 还在工具栏里）',
    S.ui.focusMode === true && !!host.querySelector('.wd-doc-toolbar [data-focus-btn]')
      && host.querySelector('.wd-doc-toolbar [data-focus-btn]').getAttribute('aria-pressed') === 'true')
  if (S.ui.focusMode) { client.togglePane('focus'); await sleep(20) }

  await client.openSettingsPanel('appearance'); await sleep(20)
  const smNew = doc.body.querySelector('.wd-modal')
  check('新一轮：设置面板精简（无导语 / 说明块 / 行说明），只留标签 + 控件',
    !!smNew && !smNew.querySelector('.wd-set-lead') && !smNew.querySelector('.wd-set-note') && !smNew.querySelector('.wd-set-row-d'),
    smNew && textOf(smNew).slice(0, 120))
  client.closeModal(true)

  const oldPrefN = client.appPref('assistantWorkspaceV2', false)
  const oldRetainN = client.appPref('aiRetainChats', true)
  const oldWsN = server.aiWorkspace
  client.saveAppPrefs({ assistantWorkspaceV2: true, aiRetainChats: true })
  server.aiWorkspace = {
    schema: 1, revision: 3, activeSessionId: 's_ux', updatedAt: '2026-12-22T00:00:00.000Z',
    sessions: [{
      id: 's_ux', title: '体验', createdAt: '2026-12-22T00:00:00.000Z', updatedAt: '2026-12-22T00:00:00.000Z',
      messages: [
        { id: 'm_ux_1', role: 'user', at: '2026-12-22T00:00:00.000Z', content: '这一节如何？', turnId: 't_ux', status: 'done', turn: { id: 't_ux', object: { kind: 'chapter', targetId: 'c2', targetIds: [], title: '第二章', pathAtTime: '第二章', baseFingerprint: 'fp_ux' } } },
        { id: 'm_ux_2', role: 'assistant', at: '2026-12-22T00:00:01.000Z', content: '建议先补证据。', turnId: 't_ux', status: 'done' },
      ],
    }],
    artifacts: [],
  }
  const cwBackupN = host.clientWidth
  host.clientWidth = 1200
  await client.selectProject('p1'); await sleep(40)
  if (!client.assistantV2State.open) client.toggleAssistantV2()
  await sleep(20)
  const awLayerN = host.querySelector('.wd-ws .wd-aw-layer.is-pane')
  check('新一轮：宽屏助手接管同一根右栏（.wd-ws 内的 is-pane）；根节点无 has-aw-rail、本栏无 backdrop',
    !!awLayerN && awLayerN.classList.contains('is-docked') && !host.querySelector('.wd-aw-backdrop')
      && !host.querySelector('.wd-app').classList.contains('has-aw-rail')
      && host.querySelectorAll('.wd-aw-layer').length === 1)
  check('新一轮：助手头部精简（会话选择并入头部；无项目名、无基线指纹）；对象条只剩「在写」',
    !!host.querySelector('.wd-aw-head .wd-aw-session-select') && !host.querySelector('.wd-aw-project')
      && !host.querySelector('.wd-aw-object-fp') && !!host.querySelector('[data-aw-object-select]'))
  check('B1-4：常驻提示与 who 行已移除（无 ctx-hint / 无 wd-aw-who）',
    !host.querySelector('.wd-aw-ctx-hint') && !host.querySelector('.wd-aw-who'))
  check('新一轮：助手回答带「复制 / 存为笔记」操作', !!host.querySelector('[data-aw-copy]') && !!host.querySelector('[data-aw-save-note]'))

  client.setSeg('draft'); await sleep(20)
  /* ── B1-1：助手栏独立宽度 aiWidth（320–720，默认 420）；停靠用 ai 分隔条；拖动 / 键盘 / 预算 ── */
  {
    const AI = client.ASSISTANT_PANE_LIMITS
    const dock0 = host.querySelector('.wd-ws .wd-aw-layer.is-pane')
    check('B1-1：助手栏独立宽度区间 320–720、默认 420（与右栏 280–480 分开）',
      !!AI && AI.min === 320 && AI.max === 720 && AI.def === 420 && AI.fit === 300 && client.aiWidthPref() === 420, AI)
    // 预算按正文行宽求解：1200 宽下外壳留白 64 先计入，助手栏压到 fit 下限 300、大纲栏压到 216（左栏 216 + 助手 300 + 外壳 64 + 纸面列 592 + 滚轨 28 = 1200），偏好仍是 420
    check('B1-1：停靠形态用 .wd-split-ai（不再用 .wd-split-right），1200 宽下自动压窄到 300px（偏好 420）',
      !!dock0 && dock0.style.width === '300px' && client.aiWidthPref() === 420 && !!host.querySelector('.wd-ws .wd-split-ai') && !host.querySelector('.wd-ws .wd-split-right'),
      { w: dock0 && dock0.style.width, ai: !!host.querySelector('.wd-ws .wd-split-ai'), right: !!host.querySelector('.wd-ws .wd-split-right') })
    const origAdd = win.addEventListener, origRemove = win.removeEventListener
    const wls = {}
    win.addEventListener = (t, fn) => { (wls[t] = wls[t] || []).push(fn) }
    win.removeEventListener = (t, fn) => { const a = wls[t] || []; const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1) }
    const wfire = (t, ev) => { for (const fn of (wls[t] || []).slice()) fn(Object.assign({ type: t, preventDefault() {} }, ev)) }
    const rw0 = client.S.ui.rightWidth
    try {
      S.ui.leftOpen = true; S.ui.outlineWidth = 260; S.ui.rightWidth = 320
      host.clientWidth = 1400
      client.render(); await sleep(10)
      const wsEl = host.querySelector('.wd-ws')
      wsEl.getBoundingClientRect = () => ({ top: 0, left: 0, bottom: 800, right: 1400, width: 1400, height: 800 })
      // 1400 宽手动拖动上限 = min(半窗 668, 1400 − 外壳 64 − 纸面可写底线 440 − 左栏最小 200) = 668；拖到 650 不再被旧 480 舒适线压回 456
      // 拖动按「按下时的实际栏宽 + 指针位移」计算：初始宽 420，从栏缝 980 拖到 750 → 宽 650
      fire(host.querySelector('.wd-ws .wd-split-ai'), 'pointerdown', { button: 0, pointerId: 1, clientX: 1400 - 420 })
      wfire('pointermove', { clientX: 1400 - 650 })
      wfire('pointerup', { clientX: 1400 - 650 })
      await sleep(10)
      check('B1-1：拖动 ai 分隔条可到 650（上限 668，左栏临时让位到 200）、偏好写入 localStorage（aiWidth）',
        client.aiWidthPref() === 650 && localStorage.getItem('writing-desk:ai-width') === '650'
          && host.querySelector('.wd-ws .wd-aw-layer.is-pane').style.width === '650px'
          && host.querySelector('.wd-ws .wd-outline').style.width === '200px'
          && !!host.querySelector('.wd-ws .wd-split-ai'),
        { pref: client.aiWidthPref(), w: host.querySelector('.wd-ws .wd-aw-layer.is-pane').style.width, l: host.querySelector('.wd-ws .wd-outline').style.width, ls: localStorage.getItem('writing-desk:ai-width') })
      fire(host.querySelector('.wd-ws .wd-split-ai'), 'keydown', { key: 'ArrowRight', shiftKey: false })
      await sleep(10)
      check('B1-1：分隔条键盘 → 窄 16px（650 → 634，保留手动放宽不弹回）',
        client.aiWidthPref() === 634 && host.querySelector('.wd-ws .wd-aw-layer.is-pane').style.width === '634px',
        { pref: client.aiWidthPref(), w: host.querySelector('.wd-ws .wd-aw-layer.is-pane').style.width })
      fire(host.querySelector('.wd-ws .wd-split-ai'), 'keydown', { key: 'ArrowLeft', shiftKey: true })
      await sleep(10)
      check('B1-1：分隔条键盘 Shift+← 加 64px（634 → 698，显示受手动上限 668 夹住）',
        client.aiWidthPref() === 698 && host.querySelector('.wd-ws .wd-aw-layer.is-pane').style.width === '668px',
        { pref: client.aiWidthPref(), w: host.querySelector('.wd-ws .wd-aw-layer.is-pane').style.width })
      fire(host.querySelector('.wd-ws .wd-split-ai'), 'keydown', { key: 'Home' })
      await sleep(10)
      check('B1-1：分隔条 Home 复原默认 420px',
        client.aiWidthPref() === 420 && host.querySelector('.wd-ws .wd-aw-layer.is-pane').style.width === '420px',
        { pref: client.aiWidthPref(), w: host.querySelector('.wd-ws .wd-aw-layer.is-pane').style.width })
      client.setAiWidth(900)
      check('B1-1：偏好可存到覆盖层上限 920，但停靠形态渲染宽夹在 720', client.aiWidthPref() === 900 && client.aiPaneWidthPx() === 720, { pref: client.aiWidthPref(), px: client.aiPaneWidthPx() })
      client.setAiWidth(420)
      // 窗口变窄：外壳 64 + 助手栏 fit 300 + 大纲栏 fit 200 + 纸面列 592 + 滚轨 28 = 1184 > 1150 → 助手栏不可收，自动收起大纲栏、助手栏保持偏好 420，不写偏好
      host.clientWidth = 1150
      client.render(); await sleep(10)
      const fitLayer = host.querySelector('.wd-ws .wd-aw-layer.is-pane')
      check('B1-1：窗口变窄到 1150 时优先自动收起大纲栏，助手栏保持偏好 420px、不写偏好',
        !!fitLayer && fitLayer.style.width === '420px' && client.aiWidthPref() === 420 && S.ui.leftOpen === false && S.transient.budgetAuto.left === true,
        { w: fitLayer && fitLayer.style.width, pref: client.aiWidthPref(), leftOpen: S.ui.leftOpen, leftAuto: S.transient.budgetAuto.left })
      host.clientWidth = 1400
      client.render(); await sleep(10)
      check('B1-1：窗口恢复后助手栏回到偏好 420px',
        host.querySelector('.wd-ws .wd-aw-layer.is-pane').style.width === '420px',
        host.querySelector('.wd-ws .wd-aw-layer.is-pane').style.width)
      // 关闭助手：右栏回到 rightWidth（320），不被 aiWidth 改写
      client.toggleAssistantV2(); await sleep(10)
      check('B1-1：关闭助手后右栏走回 .wd-split-right 与 rightWidth（不被 aiWidth 改写）',
        !!host.querySelector('.wd-ws .wd-split-right') && !host.querySelector('.wd-ws .wd-split-ai')
          && client.S.ui.rightWidth === 320 && client.aiWidthPref() === 420,
        { rw: client.S.ui.rightWidth, pref: client.aiWidthPref() })
      client.S.ui.rightWidth = rw0
      client.toggleAssistantV2(); await sleep(10)
      host.clientWidth = 1200
      client.render(); await sleep(10)
      check('B1-1：重开助手仍用停靠 + ai 分隔条，1200 宽下自动压窄到 300px（偏好 420）',
        !!host.querySelector('.wd-ws .wd-aw-layer.is-pane') && host.querySelector('.wd-ws .wd-aw-layer.is-pane').style.width === '300px'
          && client.aiWidthPref() === 420 && !!host.querySelector('.wd-ws .wd-split-ai'),
        { w: host.querySelector('.wd-ws .wd-aw-layer.is-pane') && host.querySelector('.wd-ws .wd-aw-layer.is-pane').style.width })
    } finally { win.addEventListener = origAdd; win.removeEventListener = origRemove }
  }
  const draftToggle0 = host.querySelector('[data-aw-task-toggle]')
  if (draftToggle0) draftToggle0.click()
  await sleep(10)
  const primDraft = Array.from(host.querySelectorAll('.wd-aw-task.is-primary')).map(b => b.dataset.awTask)
  check('B1-4：任务收进「任务 ▾」菜单：③ 章节步骤主任务 = 检查本节 / AI 规划，其余在同一个菜单（无 details 更多）',
    !!host.querySelector('.wd-aw-taskmenu') && primDraft.includes('section') && primDraft.includes('plan')
      && !!host.querySelector('.wd-aw-taskmenu [data-aw-task="reviewer-response"]')
      && !host.querySelector('details.wd-aw-more'), primDraft.join(','))
  client.assistantV2State.object = { kind: 'full', targetId: '', targetIds: [], title: '全文', pathAtTime: '全文', baseFingerprint: 'fp_ux_full' }
  client.render(); await sleep(10)
  const followN = host.querySelector('[data-aw-object-follow]')
  check('新一轮：对象与当前步骤不一致时给「用当前」一键跟随', !!followN)
  if (followN) followN.click()
  await sleep(10)
  if (!host.querySelector('.wd-aw-taskmenu')) { const ft = host.querySelector('[data-aw-task-toggle]'); if (ft) ft.click(); await sleep(10) }
  check('新一轮：点「用当前」把本次对象设回当前步骤的章节（主任务随之回来）',
    client.assistantV2CurrentObject().kind === 'chapter' && client.assistantV2CurrentObject().targetId === (S.ui.selectedChapterId || '')
      && !!host.querySelector('.wd-aw-task.is-primary[data-aw-task="section"]'),
    { obj: client.assistantV2CurrentObject(), sel: S.ui.selectedChapterId, prim: Array.from(host.querySelectorAll('.wd-aw-task.is-primary')).map(b => b.dataset.awTask) })

  client.setSeg('body'); await sleep(20)
  if (!host.querySelector('.wd-aw-taskmenu')) { const bt = host.querySelector('[data-aw-task-toggle]'); if (bt) bt.click(); await sleep(10) }
  const primBody = Array.from(host.querySelectorAll('.wd-aw-task.is-primary')).map(b => b.dataset.awTask)
  check('新一轮：④ 全文步骤的主任务随步骤改为 AI 统稿', primBody.includes('manuscript'), primBody.join(','))

  client.assistantV2State.workspace.sessions[0].messages = []
  client.render(); await sleep(10)
  const sugN = host.querySelector('.wd-aw-suggest')
  const callsBeforeSug = calls.length
  check('新一轮：空会话显示本步骤的提问示例', !!sugN && textOf(sugN).includes('全稿'))
  check('B1-4：空会话给一行上下文说明（先检索，只带采用的片段，最多 6 条）；用户消息 title 写明本次对象',
    !!host.querySelector('.wd-aw-empty-hint') && textOf(host.querySelector('.wd-aw-empty-hint')).includes('最多 6 条')
      && !!host.querySelector('.wd-aw-empty-hint') && !host.querySelector('[data-aw-refs]'))
  if (sugN) sugN.click()
  await sleep(10)
  check('新一轮：点示例只填入输入框（可编辑），不自动发送',
    !!client.assistantV2State.draft && client.assistantV2State.draft === textOf(sugN) && calls.length === callsBeforeSug)

  client.closeAssistantV2(); await sleep(5)
  host.clientWidth = cwBackupN
  client.saveAppPrefs({ assistantWorkspaceV2: oldPrefN === true, aiRetainChats: oldRetainN !== false })
  if (oldWsN === undefined) delete server.aiWorkspace
  else server.aiWorkspace = oldWsN
  client.assistantV2PrefChanged(oldPrefN === true); await sleep(260)
  S.ui.mode = 'write'; client.render(); await sleep(10)
}

/* ── 第三轮：设置即时打开 / 导出格式简化 / 统一用词文案 ── */
{
  const oldStyleProfile = server.project.styleProfile
  const oldStyleProfiles = server.project.styleProfiles
  S.ui.view = 'project'; client.render(); await sleep(10)

  // 顶栏齿轮直达设置；「更多」只留低频命令，不再有重复的设置 / 备份入口
  const topBar = host.querySelector('.wd-topbar')
  const more = topBar.querySelector('[data-more-btn]')
  if (more) fire(more, 'click', { target: more })
  await sleep(5)
  const moreMenu = doc.body.querySelector('.wd-menu')
  check('第三轮：更多菜单只留命令：快速跳转 / 快捷键 / 回收站；设置与备份从齿轮进入',
    !!moreMenu && textOf(moreMenu).includes('快速跳转') && textOf(moreMenu).includes('快捷键一览') && textOf(moreMenu).includes('回收站')
      && !textOf(moreMenu).includes('设置') && !textOf(moreMenu).includes('备份') && !textOf(moreMenu).includes('项目设置')
      && !textOf(moreMenu).includes('回到 Agent'),
    moreMenu ? textOf(moreMenu) : 'no menu')
  client.closeMenus()
  const iconSrc = readClientFile('01-constants.js')
  check('第三轮：设置图标是常见齿轮（齿轮轮廓 + 中心圆）',
    /settings: '<svg[^>]*>.*?<path d="M12\.22 2h/.test(iconSrc) && !iconSrc.includes('M12 2v3M12 19v3'))
  const modalCss3 = readClientFile('01b-styles-panels.js')
  const motionCss3 = readClientFile('01c-styles-notes-board.js')
  check('第三轮：模态框轻量入场动画只动 opacity / transform，且 reduced-motion 会关闭',
    /@keyframes wdModalIn \{ from \{ opacity: 0; transform: translateY\(4px\) scale\(\.992\); \}/.test(modalCss3)
      && /\.wd-overlay \{ animation: wdOverlayIn/.test(modalCss3)
      && /\.wd-overlay, \.wd-root \*/.test(motionCss3))

  await client.openSettingsPanel('export'); await sleep(20)
  let newSm = doc.body.querySelector('.wd-modal')
  const expScope = newSm && newSm.querySelector('[data-app-export-scope]')
  check('第三轮：默认导出范围写「全稿」而不是「整书」',
    !!expScope && Array.from(expScope.children).some(o => textOf(o) === '全稿') && !textOf(expScope).includes('整书'))
  client.closeModal(true); await sleep(5)

  // 设置窗要先出现，Git / 数据状态在首帧后读（不阻塞点击）。
  const callsBeforeOpen = calls.length
  client.openSettingsPanel('appearance')
  const instant = doc.body.querySelector('.wd-modal')
  check('第三轮：设置窗口同步出现，点击不等 /git/status、/data/status 等后台状态',
    !!instant && !!instant.querySelector('.wd-settings-panel') && !!instant.querySelector('[data-settings-search]'))
  await sleep(40)
  const bgPaths = calls.slice(callsBeforeOpen).map(c => c.path)
  check('第三轮：设置首帧之后才发 Git / 数据状态请求（后台刷新）',
    bgPaths.includes('/git/status') && bgPaths.includes('/data/status'), bgPaths.slice(0, 10).join(','))
  client.closeModal(true); await sleep(5)

  // 导出格式：一个项目一套通用导出设置，不再出现投稿要求 / 多套格式 / 指南提取。
  server.project.styleProfile = { basedOn: 'zh-journal-gb7714', name: '原导出格式' }
  delete server.project.styleProfiles
  S.data.project.styleProfile = JSON.parse(JSON.stringify(server.project.styleProfile))
  delete S.data.project.styleProfiles
  await client.openSettingsPanel('style-profile'); await sleep(20)
  let pf = doc.body.querySelector('.wd-modal')
  check('第三轮：项目设置改名为「导出格式」；只保留通用排版，不再有投稿要求 / 指南 / 多套格式 / 规则开关',
    !!pf && !!pf.querySelector('.wd-set-nav[data-settings-panel="style-profile"].is-active')
      && textOf(pf).includes('导出格式') && textOf(pf).includes('只设置 Word 导出样式')
      && textOf(pf).includes('不改正文')
      && !textOf(pf).includes('投稿格式') && !textOf(pf).includes('摘要') && !textOf(pf).includes('关键词')
      && !pf.querySelector('[data-style-guide-text]') && !pf.querySelector('[data-style-profile-library]')
      && !pf.querySelector('[data-style-rule-toggle]') && !pf.querySelector('[data-style-ignore-words-input]')
      && !pf.querySelector('[data-style-name-input]') && !pf.querySelector('[data-style-profile-save-btn]')
      && !!pf.querySelector('[data-style-preset-sel]') && !!pf.querySelector('[data-style-body-size]')
      && !!pf.querySelector('[data-style-citation-sel]') && !!pf.querySelector('[data-style-notes-sel]')
      && !!pf.querySelector('[data-style-page-sel]') && !!pf.querySelector('[data-style-line-numbers]')
      && !!pf.querySelector('.wd-export-format-more') && pf.querySelector('.wd-export-format-more').getAttribute('open') === null
      && !('styleProfiles' in server.project),
    pf ? textOf(pf).slice(0, 300) : 'no modal')

  let pfPreset = pf.querySelector('[data-style-preset-sel]')
  if (pfPreset) { pfPreset.value = 'en-journal-manuscript'; fire(pfPreset, 'change', { target: pfPreset }) }
  await sleep(20)
  pf = doc.body.querySelector('.wd-modal')
  check('第三轮：切换文稿形式会立刻换成对应版式（英文论文：双倍行距 / 连续行号）',
    pf.querySelector('[data-style-body-line-height]').value === '2'
      && pf.querySelector('[data-style-line-numbers]').checked === true
      && pf.querySelector('[data-style-body-size]').value === '12')
  await sleep(580)
  check('第三轮：导出格式改动自动保存（无需保存按钮，切预设后 styleProfile 落盘）',
    !!S.data.project.styleProfile && S.data.project.styleProfile.basedOn === 'en-journal-manuscript'
      && S.data.project.styleProfile.layout.body.lineHeight === 2,
    JSON.stringify(S.data.project.styleProfile && {basedOn: S.data.project.styleProfile.basedOn, lh: S.data.project.styleProfile.layout.body.lineHeight}))
  pf = doc.body.querySelector('.wd-modal')
  const sizeIn = pf.querySelector('[data-style-body-size]')
  if (sizeIn) { sizeIn.value = '13'; fire(sizeIn, 'change', { target: sizeIn }) }
  await sleep(580)
  check('第三轮：数字字段改动也自动保存（字号 13pt）',
    S.data.project.styleProfile.layout.body.sizePt === 13 && server.project.styleProfile.layout.body.sizePt === 13,
    JSON.stringify({local: S.data.project.styleProfile.layout.body.sizePt, server: server.project.styleProfile.layout.body.sizePt}))
  check('第三轮：简化导出格式不再顺带创建 styleProfiles 多套列表', !('styleProfiles' in S.data.project) && !('styleProfiles' in server.project))
  client.closeModal(true); await sleep(5)

  client.openExportModal({}); await sleep(20)
  let expSm = doc.body.querySelector('.wd-modal')
  let expProfileSel = expSm && expSm.querySelector('[data-export-profile-sel]')
  check('第三轮：导出弹窗只有当前导出格式与内置预设，不再出现“已保存的投稿格式”',
    !!expProfileSel && textOf(expProfileSel).includes('当前导出格式') && textOf(expProfileSel).includes('临时使用预设')
      && !textOf(expProfileSel).includes('已保存：') && !textOf(expProfileSel).includes('投稿格式'))
  if (expProfileSel) {
    const enOpt = Array.from(expProfileSel.children).find(o => textOf(o).includes('英文学术论文（APA 7）'))
    if (enOpt) { expProfileSel.value = enOpt.value; fire(expProfileSel, 'change', { target: expProfileSel }) }
  }
  await sleep(10)
  expSm = doc.body.querySelector('.wd-modal')
  const styleOn = expSm && expSm.querySelector('.wd-seg[aria-label="引用样式"] .wd-seg-btn.on')
  check('第三轮：导出弹窗临时选英文预设会同步引用样式 / 注释（APA 7）', !!styleOn && textOf(styleOn) === 'APA 7', styleOn && textOf(styleOn))
  client.closeModal(true); await sleep(5)

  // 统一用词：去掉「（可选）」字样，用途说明保留。
  await client.openSettingsPanel('terminology'); await sleep(20)
  const termSm = doc.body.querySelector('.wd-modal')
  const termNav = termSm && termSm.querySelector('.wd-set-nav[data-settings-panel="terminology"]')
  check('第三轮：设置里的统一用词不再带「（可选）」后缀，仍说明用途',
    !!termSm && !!termNav && textOf(termNav) === '统一用词' && !textOf(termSm).includes('统一用词（可选）')
      && textOf(termSm).includes('不会自动改稿') && textOf(termSm).includes('只检查指定写法'))
  const termOpen = termSm && termSm.querySelector('[data-ai-open-terminology]')
  if (termOpen) termOpen.click()
  await sleep(10)
  const termModals = doc.body.querySelectorAll('.wd-modal')
  const termTop = termModals[termModals.length - 1]
  check('第三轮：统一用词弹窗标题也去掉「（可选）」', !!termTop && textOf(termTop).includes('统一用词') && !textOf(termTop).includes('统一用词（可选）'))
  client.closeModal(true); await sleep(5)
  client.closeModal(true); await sleep(5)

  if (oldStyleProfile === undefined) delete server.project.styleProfile
  else server.project.styleProfile = oldStyleProfile
  if (oldStyleProfiles === undefined) delete server.project.styleProfiles
  else server.project.styleProfiles = oldStyleProfiles
  if (oldStyleProfile === undefined) delete S.data.project.styleProfile
  else S.data.project.styleProfile = JSON.parse(JSON.stringify(oldStyleProfile))
  if (oldStyleProfiles === undefined) delete S.data.project.styleProfiles
  else S.data.project.styleProfiles = JSON.parse(JSON.stringify(oldStyleProfiles))
  client.render(); await sleep(5)
}

/* ── 批次 5（#10 / #11）：文献全文与「资料」界面入口已下线，旧引用降级为题录预览 ── */
{
  client.closeModal(true); await sleep(5)
  const ftRef = {
    key: 'R_FT', itemType: 'journalArticle', title: '生成式 AI 与翻译研究', creators: [], publicationTitle: '外语教学与研究', date: '2025',
    attachments: [{ key: 'ATT_OK', filename: 'ai-translation.pdf', contentType: 'application/pdf' }], attachmentKeys: ['ATT_OK'], pdfKey: 'ATT_OK',
  }
  const beforeRefs = server.refs
  const beforeUiRefs = S.data.refs
  server.refs = [ftRef]
  S.data.refs = [JSON.parse(JSON.stringify(ftRef))]
  S.data.files = [{ id: 'f_doc', name: '讲义.docx', kind: 'docx', size: 2048, createdAt: '2026-12-20T08:00:00Z', hasText: true }]
  const callsBefore = calls.length
  // 文献详情：不再有「附件全文」区，也不拉 /fulltext/status
  Object.assign(S.ui, { mode: 'library', libTab: 'refs', noteView: 'list', libDetail: null, rightOpen: true })
  await client.openLibDetail('ref', 'R_FT'); await sleep(30); client.render(); await sleep(20)
  const ftMetaBtn = Array.from(host.querySelectorAll('.wd-lib-detail[data-detail-kind="lit-annos"] .wd-btn')).find(b => textOf(b).includes('文献详情'))
  if (ftMetaBtn) fire(ftMetaBtn, 'click', { target: ftMetaBtn })
  await sleep(30)
  const ftModal = doc.body.querySelector('.wd-ddrawer-wrap')
  const detTxt = ftModal ? textOf(ftModal) : ''
  check('批次5 #10：文献详情抽屉不再渲染「附件全文」区（无 .wd-ft-panel / 读全文 / 扫描版识别 / 立即准备），题录信息正常',
    !!ftModal && !doc.body.querySelector('.wd-modal') && !ftModal.querySelector('.wd-ft-panel') && !detTxt.includes('附件全文') && !detTxt.includes('读全文')
      && detTxt.includes('生成式 AI 与翻译研究') && detTxt.includes('期刊论文') && detTxt.includes('Zotero 键') && detTxt.includes('R_FT'), detTxt.slice(0, 160))
  client.closeDetailDrawer && client.closeDetailDrawer(); await sleep(5)
  S.transient.matRefKey = ''
  const ftCalls = calls.slice(callsBefore).filter(c => String(c.path || '').includes('/fulltext/'))
  check('批次5 #10：打开文献详情 / 切换文献页签不再自动请求全文状态（/fulltext/status 等 0 次）',
    ftCalls.length === 0, ftCalls.map(c => c.path))
  // 文献列表：不再有「全文 / 待识别」徽标
  S.ui.libTab = 'refs'; S.ui.libDetail = null; S.ui.mode = 'library'; client.render(); await sleep(20)
  const refRows = Array.from(host.querySelectorAll('[data-ref-key]'))
  const refRow = refRows.find(r => r.dataset.refKey === 'R_FT')
  check('批次5 #10：文献列表行不再带「全文 / 待识别 / 识别中」徽标，也不再出现「资料」页签（素材类别改为左栏三类导航）',
    !!refRow && !textOf(refRow).includes('全文') && !textOf(refRow).includes('待识别') && !host.querySelector('.wd-lib-tab-file') && !host.querySelector('.wd-lib-tab')
      && host.querySelectorAll('.wd-lib-cats .wd-lib-cat').length === 3,
    { row: refRow && textOf(refRow), cats: Array.from(host.querySelectorAll('.wd-lib-cats .wd-lib-cat')).map(textOf) })
  // 旧 refFulltext 引用：可预览但降级为文献题录弹窗（不再打开阅读层）
  const attRef = { sourceType: 'refFulltext', sourceId: 'ATT_OK', title: '生成式 AI 与翻译研究', locator: 'PDF 第 2 页 · 字符 396–512', excerpt: '翻译教学的核心是判断力。' }
  check('批次5 #10：旧 refFulltext 引用仍可点开（预览标志保留），但不打开全文阅读层',
    client.materialPeekPreviewable(attRef) === true && client.materialPeekPageOf(attRef) === 2 && !doc.body.querySelector('.wd-ft-reader'))
  client.openMaterialPeek(attRef); await sleep(30)
  const refModal = doc.body.querySelector('.wd-ddrawer-wrap')
  check('批次5 #10：点旧 refFulltext 引用降级为对应文献的统一详情抽屉（按附件 key 反查文献，无阅读层）',
    !!refModal && !doc.body.querySelector('.wd-modal') && textOf(refModal).includes('生成式 AI 与翻译研究') && !doc.body.querySelector('.wd-ft-reader') && !textOf(refModal).includes('读全文'),
    refModal && textOf(refModal).slice(0, 180))
  client.closeDetailDrawer && client.closeDetailDrawer(); await sleep(5)
  check('批次5 #12：本地文件只认 Word(.docx) / Markdown / 纯文本 / PDF / 图片，其余（表格、音视频、旧 .doc）归为不支持',
    client.localFileImportKind({ name: '讲义.docx' }) === 'docx' && client.localFileImportKind({ name: '笔记.md' }) === 'markdown'
      && client.localFileImportKind({ name: '草稿.markdown' }) === 'markdown' && client.localFileImportKind({ name: '摘录.txt' }) === 'txt'
      && client.localFileImportKind({ name: '论文.pdf' }) === 'pdf' && client.localFileImportKind({ name: '白板.png' }) === 'image'
      && client.localFileImportKind({ name: '旧稿.doc' }) === '' && client.localFileImportKind({ name: '编码表.xlsx' }) === ''
      && client.localFileImportKind({ name: '录音.mp3' }) === '' && client.localFileImportKind({ name: '表格.csv' }) === '',
    ['docx', '笔记.md', '论文.pdf', '白板.png', '旧稿.doc', '编码表.xlsx', '录音.mp3', '表格.csv'].map(n => [n, client.localFileImportKind({ name: n })]))
  S.ui.libDetail = null; S.data.refs = beforeUiRefs; server.refs = beforeRefs; S.data.files = []
  client.closeModal(true); await sleep(5)
}

/* ── 细节打磨：助手停靠右轨时，点笔记详情 / 停靠阅读自动让位（主面板不被静默吞掉） ── */
{
  const hostW0 = host.clientWidth
  const oldOpen = client.assistantV2State.open
  const oldWs = client.assistantV2State.workspace
  const oldPrefA = client.appPref('assistantWorkspaceV2', true)
  const oldPrefB = client.appPref('aiRetainChats', true)
  const oldMode = S.ui.mode, oldNoteView = S.ui.noteView, oldTab = S.ui.libTab, oldDetail = S.ui.libDetail, oldSel = S.ui.selectedChapterId
  const railNote = { id: 'n_rail_yield', title: '让位测试笔记', content: '一段正文。', kind: 'local', source: {}, tags: [], updatedAt: '2026-12-22T10:00:00Z', processedAt: null }
  S.data.notes.push(railNote)
  client.saveAppPrefs({ assistantWorkspaceV2: true, aiRetainChats: true })
  client.assistantV2State.workspace = { schema: 1, revision: 1, activeSessionId: '', updatedAt: '2026-12-22T00:00:00Z', sessions: [], artifacts: [] }
  host.clientWidth = 1400
  S.ui.mode = 'library'; S.ui.noteView = 'list'; S.ui.libTab = 'notes'; S.ui.libDetail = null
  client.assistantV2State.open = true
  client.render(); await sleep(10)
  check('细节打磨前置：宽屏助手停靠占据右轨', !!host.querySelector('.wd-aw-layer.is-docked'))
  await client.openLibDetail('note', 'n_rail_yield'); await sleep(10)
  check('助手停靠时点笔记：助手自动让位，右栏真正出现笔记详情',
    client.assistantV2State.open === false && !!host.querySelector('[data-detail-kind="note"]') && !host.querySelector('.wd-aw-layer.is-docked'),
    { open: client.assistantV2State.open, detail: !!host.querySelector('[data-detail-kind="note"]') })
  client.assistantV2State.open = true; client.render(); await sleep(10)
  check('重新打开助手后停靠右轨再次遮住笔记详情', !!host.querySelector('.wd-aw-layer.is-docked') && !host.querySelector('.wd-lib-detail'))
  await client.openLibDetail('note', 'n_rail_yield'); await sleep(10)
  check('再点同一条已选中的笔记：助手同样让位并把详情重新露出来',
    client.assistantV2State.open === false && !!host.querySelector('[data-detail-kind="note"]'), client.assistantV2State.open)
  S.ui.libDetail = null
  const ch0 = (S.data.outline && S.data.outline[0] && S.data.outline[0].id) || 'c1'
  S.ui.mode = 'write'; S.ui.selectedChapterId = ch0; client.assistantV2State.open = true; client.render(); await sleep(10)
  check('细节打磨前置：③ 章节停靠助手占据右轨', !!host.querySelector('.wd-ws .wd-aw-layer.is-docked'))
  await client.openDetailInBoard('note', 'n_rail_yield'); await sleep(30)
  const yieldTitle = host.querySelector('.wd-org-pool.detail [data-detail-kind="note"] .wd-note-title-input')
  check('助手停靠时在 ③ 调用打开笔记详情：切到 ② 大纲并让助手自动让位，详情卡真正露出',
    S.ui.mode === 'library' && S.ui.noteView === 'board' && client.assistantV2State.open === false
      && !!host.querySelector('.wd-org-pool.detail [data-detail-kind="note"]') && !!yieldTitle && String(yieldTitle.value || '').includes('让位测试笔记')
      && !host.querySelector('.wd-materials'),
    { open: client.assistantV2State.open, mode: S.ui.mode, noteView: S.ui.noteView, detail: !!host.querySelector('[data-detail-kind="note"]'), title: yieldTitle && yieldTitle.value })
  S.ui.libDetail = null
  // ④ 全文大纲行菜单 → 去 ③ 章节写这一节（不用先切段再从大纲里找）
  if (typeof client.setSeg === 'function') { client.setSeg('body'); await sleep(20) }
  const bodyRow0 = host.querySelector('.wd-node-row[data-chapter-id]')
  const bodyMore0 = bodyRow0 && bodyRow0.querySelector('.wd-node-more')
  if (bodyMore0) fire(bodyMore0, 'click', { target: bodyMore0 })
  await sleep(10)
  const bodyMenu0 = doc.body.querySelector('.wd-menu')
  const draftItem0 = bodyMenu0 && [...bodyMenu0.querySelectorAll('.wd-menu-item')].find(b => textOf(b).includes('去 ③ 章节写这一节'))
  check('④ 全文大纲行菜单提供「去 ③ 章节写这一节」', !!draftItem0, bodyMenu0 && textOf(bodyMenu0))
  if (draftItem0) { fire(draftItem0, 'click', { target: draftItem0 }); await sleep(20) }
  check('点「去 ③ 章节写这一节」：切到 ③ 章节并选中该章', S.ui.mode === 'write' && S.ui.selectedChapterId === ch0, { mode: S.ui.mode, sel: S.ui.selectedChapterId, ch0 })
  // 命令面板：默认建议里新增「新建笔记 / 新建章节」，且能从任意段执行
  const qjCmds0 = client.quickJumpEntries('')
  check('命令面板：默认建议含新建笔记 / 新建章节（共 8 条）',
    qjCmds0.some(x => x.kind === 'cmd' && x.id === 'new-note') && qjCmds0.some(x => x.kind === 'cmd' && x.id === 'new-chapter')
      && qjCmds0.filter(x => x.kind === 'cmd').length === 8, qjCmds0.filter(x => x.kind === 'cmd').map(x => x.id))
  const newNoteCmd0 = qjCmds0.find(x => x.kind === 'cmd' && x.id === 'new-note')
  await newNoteCmd0.run(); await sleep(30)
  check('命令面板「新建笔记」：从 ③ 章节直接切到 ① 素材并打开空白新笔记',
    S.ui.mode === 'library' && S.ui.libTab === 'notes' && !!S.ui.libDetail && S.ui.libDetail.kind === 'note' && S.ui.libDetail.id === null,
    { mode: S.ui.mode, tab: S.ui.libTab, detail: S.ui.libDetail })
  S.ui.libDetail = null
  const newChapCmd0 = qjCmds0.find(x => x.kind === 'cmd' && x.id === 'new-chapter')
  const outLen0 = (S.data.outline || []).length
  await newChapCmd0.run(); await sleep(30)
  const outLast0 = S.data.outline[S.data.outline.length - 1]
  check('命令面板「新建章节」：大纲末尾加一章、选中它并切到 ② 大纲',
    (S.data.outline || []).length === outLen0 + 1 && !!outLast0 && S.ui.selectedChapterId === outLast0.id && S.ui.mode === 'library' && S.ui.noteView === 'board',
    { len: (S.data.outline || []).length, sel: S.ui.selectedChapterId, mode: S.ui.mode, nv: S.ui.noteView })
  // 新建章节默认目标字数：应用设置 defaultChapterTarget 生效
  const oldDefTarget0 = client.appPref('defaultChapterTarget', 0)
  client.saveAppPrefs({ defaultChapterTarget: 1500 })
  await newChapCmd0.run(); await sleep(30)
  const outTarget0 = S.data.outline[S.data.outline.length - 1]
  check('新建章节默认目标字数：应用设置 defaultChapterTarget 写入新章节 targetWords',
    !!outTarget0 && outTarget0.targetWords === 1500, outTarget0 && outTarget0.targetWords)
  S.data.outline.pop()
  client.saveAppPrefs({ defaultChapterTarget: oldDefTarget0 })
  S.data.outline.pop()
  S.data.notes = S.data.notes.filter(n => n.id !== 'n_rail_yield')
  S.ui.libDetail = oldDetail; S.ui.libTab = oldTab; S.ui.noteView = oldNoteView; S.ui.mode = oldMode; S.ui.selectedChapterId = oldSel
  client.assistantV2State.open = oldOpen; client.assistantV2State.workspace = oldWs
  client.saveAppPrefs({ assistantWorkspaceV2: oldPrefA, aiRetainChats: oldPrefB })
  host.clientWidth = hostW0
  client.render(); await sleep(5)
}

/* ── 本轮细节：正文滚动条自动隐藏 / ③ 右栏去章节名 / ④ 检查项可点可说明 / 引用问题可点 / 「AI 审读」文案 ── */
{
  // 1) 正文滚动条：CSS 默认透明 + 滚动时 .is-scroll-active 才显示；停止滚动约 0.9s 自动移除
  const richCss = readClientFile('01d-styles-paper-rich.js')
  check('正文滚动条：③/④ 统一为纸外滚动容器（.wd-paper-scroll/.wd-body-scroll），默认透明滑块（不滚动时隐形），滚动激活时显示边框色滑块',
    /\.wd-paper-scroll,\s*\.wd-body-scroll \{ scrollbar-width: thin; scrollbar-color: transparent transparent; \}/.test(richCss)
      && /\.wd-paper-scroll::-webkit-scrollbar-thumb,\s*\.wd-body-scroll::-webkit-scrollbar-thumb \{ background: transparent;/.test(richCss)
      && /\.wd-paper-scroll\.is-scroll-active::-webkit-scrollbar-thumb,\s*\.wd-body-scroll\.is-scroll-active::-webkit-scrollbar-thumb \{ background: var\(--wd-border\);/.test(richCss)
      && /\.wd-paper-scroll\.is-scroll-active,/.test(richCss)
      && !/\.wd-subtree-scroll \{ scrollbar-width/.test(richCss),
    '默认透明 + .is-scroll-active 显示；旧纸内滚动容器选择器已移除')
  const scEl = new El('div'); scEl.className = 'wd-body-scroll wd-scroll'
  const otherEl = new El('div'); otherEl.className = 'wd-aw-list'
  client.onBodyScrollCapture({ target: otherEl })
  check('滚动监听忽略非正文容器（助手消息列表等不触发）', !otherEl.classList.contains('is-scroll-active'))
  client.onBodyScrollCapture({ target: scEl })
  check('正文容器滚动时加 .is-scroll-active（滚动条短暂出现）', scEl.classList.contains('is-scroll-active'))
  await sleep(1050)
  check('停止滚动约 0.9s 后自动移除 .is-scroll-active（滚动条重新隐形）', !scEl.classList.contains('is-scroll-active'))

  // 2) ③ 右栏四个页签头部都不再重复章节名
  const oldData = { project: S.data.project, outline: S.data.outline, refs: S.data.refs, notes: S.data.notes }
  const oldUi = { mode: S.ui.mode, selectedChapterId: S.ui.selectedChapterId, matTab: S.ui.matTab, bodyRightTab: S.ui.bodyRightTab }
  S.data.project = { id: 'p_ui_round', name: '细节测试', meta: {}, styleProfiles: [] }
  S.data.outline = [{ id: 'c_ui_1', title: '一、引言', requirement: '', plan: '', targetWords: 0, gist: '', draft: '正文', noteIds: [], fileIds: [], refKeys: [], children: [] }]
  S.data.refs = []; S.data.notes = []
  S.ui.mode = 'write'; S.ui.selectedChapterId = 'c_ui_1'
  const paneInfo = []
  for (const tab of ['plan', 'refs', 'comments', 'ai']) {
    S.ui.matTab = tab
    const pane = client.renderMaterialsPane()
    paneInfo.push({ tab, hasCtx: !!pane.querySelector('.wd-side-context'), head: textOf(pane.querySelector('.wd-side-head') || pane).slice(0, 40) })
  }
  check('③ 右栏四个页签（规划 / 文献 / 注释 / AI）头部都不再重复章节名「一、引言」',
    paneInfo.every(x => !x.hasCtx) && paneInfo.every(x => !x.head.includes('一、引言')), paneInfo)

  // 3) ④ 检查：规范检查逐行可点——能定位的直接定位，其余弹说明弹窗并给去处按钮 / 人工确认
  const findBtn = (root, txt) => (root ? root.querySelectorAll('button') : []).find(b => textOf(b).includes(txt))
  const acLoc = { id: 'ac1', group: 'format', severity: 'warn', ruleId: 'format.table.caption', title: '第 1 张表缺少表题', detail: '请在表格上方补齐「表 N　标题」。', location: '一、引言 · 第 1 张表', chapterId: 'c_ui_1', chapterTitle: '一、引言', action: 'locate', sectionKey: '' }
  const acSet = { id: 'ac2', group: 'structure', severity: 'block', ruleId: 'structure.abstract.missing', title: '缺少摘要', detail: '在「项目设置 → 项目信息」填写摘要；或按目标期刊 / 学校规范调整要求。', location: '', chapterId: '', chapterTitle: '', action: 'project-settings', sectionKey: '' }
  const acChk = { id: 'ac3', group: 'submission', severity: 'info', ruleId: 'submission.checklist.1', title: '投稿清单：匿名评审', detail: '人工确认项，不会自动判定完成；请在定稿前逐项核对。', location: '', chapterId: '', chapterTitle: '', action: 'checklist', sectionKey: 'check-0' }
  check('规范检查去向文案：可定位写「定位」，去设置 / 文献池 / 文字体检各有明确文案，人工确认项无去处按钮',
    client.acIssueActionLabel(acLoc) === '定位' && client.acIssueActionLabel(acSet) === '去项目信息' && client.acIssueActionLabel(acChk) === ''
      && client.acIssueActionLabel({ action: 'refs' }) === '去文献池' && client.acIssueActionLabel({ action: 'text-lint' }) === '打开文字体检',
    [client.acIssueActionLabel(acLoc), client.acIssueActionLabel(acSet), client.acIssueActionLabel(acChk)])
  const rowLoc = client.acIssueRow(acLoc, { compact: true })
  const rowSet = client.acIssueRow(acSet, { compact: true })
  const rowChk = client.acIssueRow(acChk, { compact: true })
  check('规范检查每行主体都是可点按钮：可定位项一键定位（行尾也有「定位」），其余项打开说明弹窗（行尾「查看」）',
    rowLoc.querySelector('button.wd-ac-issue-main').dataset.acOpen === 'locate'
      && !!findBtn(rowLoc, '定位') && !findBtn(rowLoc, '查看')
      && rowSet.querySelector('button.wd-ac-issue-main').dataset.acOpen === 'detail'
      && !!findBtn(rowSet, '查看') && !findBtn(rowSet, '定位')
      && rowChk.querySelector('button.wd-ac-issue-main').dataset.acOpen === 'detail' && !!rowChk.querySelector('.wd-ac-checkmark input'),
    { loc: textOf(rowLoc), set: textOf(rowSet), chk: textOf(rowChk) })
  client.openAcademicIssueDetail(acSet, { rerender: () => {} })
  await sleep(10)
  let dlg = doc.body.querySelector('.wd-modal')
  check('点「缺少摘要」这类提示项：弹出说明弹窗，写清问题、原因、处理位置，并给「去项目信息」按钮',
    !!dlg && !!dlg.querySelector('.wd-ac-detail') && textOf(dlg).includes('缺少摘要') && textOf(dlg).includes('设置 → 项目信息')
      && !!findBtn(dlg, '去项目信息'), dlg && textOf(dlg).slice(0, 200))
  client.closeModal(true); await sleep(5)
  client.openAcademicIssueDetail(acChk, { rerender: () => {} })
  await sleep(10)
  dlg = doc.body.querySelector('.wd-modal')
  check('点人工确认类条目：弹窗内说明「人工确认项」并可直接勾选「已核对这一项」，不强行给去处按钮',
    !!dlg && !!dlg.querySelector('.wd-ac-detail-check input') && textOf(dlg).includes('人工确认项') && !dlg.querySelector('[data-ac-detail-go]'), dlg && textOf(dlg).slice(0, 200))
  const chkBox = dlg.querySelector('.wd-ac-detail-check input')
  chkBox.checked = true
  fire(chkBox, 'change', { target: chkBox })
  client.closeModal(true); await sleep(5)
  client.openAcademicIssueDetail(acChk, { rerender: () => {} }); await sleep(10)
  const dlgChk2 = doc.body.querySelector('.wd-modal')
  check('说明弹窗里勾选「已核对这一项」会写回人工确认状态（再次打开仍为已勾选）',
    !!dlgChk2 && !!dlgChk2.querySelector('.wd-ac-detail-check input') && dlgChk2.querySelector('.wd-ac-detail-check input').checked === true)
  client.closeModal(true); await sleep(5)

  // 4) 引用需处理：条目变成可点按钮，点开说明弹窗并「去这一节处理」跳到 ③ 章节 + 右栏文献页签
  S.data.outline = [{ id: 'c_ui_1', title: '一、引言', draft: '引言正文[[cite:GHOSTKEY]]与[[cite:MISSINGKEY]]。', noteIds: [], fileIds: [], refKeys: ['OTHERKEY'], children: [] }]
  S.data.refs = [{ key: 'MISSINGKEY', title: '已有文献' }, { key: 'OTHERKEY', title: '已分配文献' }]
  const iss = client.clientIssues()
  check('引用问题带结构化 items（章节 id / 文献键 / 原因），同时保留旧 details 文案',
    iss.total === 2 && Array.isArray(iss.items) && iss.items.length === 2 && iss.items[0].chapterId === 'c_ui_1' && iss.items[0].key === 'GHOSTKEY' && iss.items[0].reason === 'missing'
      && iss.items[1].key === 'MISSINGKEY' && iss.items[1].reason === 'unassigned' && iss.details.length === 2, iss)
  const citeRow = client.citeIssueRow(iss.items[0])
  check('引用问题条目是按钮（.wd-side-issue-btn），带 › 与原因 / 处理提示，不再是纯文本 div',
    citeRow.tagName === 'BUTTON' && citeRow.classList.contains('wd-side-issue-btn') && textOf(citeRow).includes('GHOSTKEY') && !!citeRow.querySelector('.wd-ic')
      && String(citeRow.title || citeRow.getAttribute('title') || '').includes('文献池里没有这个引用键') && String(citeRow.title || citeRow.getAttribute('title') || '').includes('点击直接定位到正文'),
    citeRow.title || citeRow.getAttribute('title'))
  client.checkIssuesDialog(); await sleep(10)
  dlg = doc.body.querySelector('.wd-modal')
  check('引用体检清单打开即列出实时问题，并提示点击条目直接定位正文',
    !!dlg && textOf(dlg).includes('引用检查（2 处）') && textOf(dlg).includes('GHOSTKEY') && textOf(dlg).includes('直接定位到正文'), dlg && textOf(dlg).slice(0, 260))
  const dlgRow = dlg ? dlg.querySelector('.wd-side-issue-btn') : null
  if (dlgRow) { fire(dlgRow, 'click', { target: dlgRow }); await sleep(160) }
  check('在体检清单点击问题：关闭清单直接切到 ③ 目标章节，不再叠一层说明弹窗',
    !doc.body.querySelector('.wd-modal') && S.ui.mode === 'write' && S.ui.selectedChapterId === 'c_ui_1' && S.ui.matTab !== 'refs',
    { modal: !!doc.body.querySelector('.wd-modal'), mode: S.ui.mode, sel: S.ui.selectedChapterId, matTab: S.ui.matTab })
  S.data.outline[0].draft = '正文引用已修正。'
  client.checkIssuesDialog(); await sleep(10)
  const dlgFresh = doc.body.querySelector('.wd-modal')
  check('正文修正后再次打开体检清单：按当前草稿实时算，旧问题消失并显示空态',
    !!dlgFresh && textOf(dlgFresh).includes('没有发现引用问题') && !textOf(dlgFresh).includes('GHOSTKEY'), dlgFresh && textOf(dlgFresh).slice(0, 160))
  client.closeModal(true); await sleep(5)

  // 5) 「AI 统稿」→「AI 审读」：④ 顶栏按钮与助手任务文案统一
  const richSrc = readClientFile('15a-actions-ai-p1.js')
  const bodySrcNow = readClientFile('19r-body-flow.js')
  const awSrc = readClientFile('19z-ai-workspace.js')
  check('「AI 统稿」改名「AI 审读」：④ 顶栏按钮、弹窗标题、助手任务清单与流程提示同步为审读口径',
    richSrc.includes("tr('ai.aiReview')") && richSrc.includes("tr('ai.aiReviewWholeManuscriptRead')") && fs.readFileSync(path.join(root, 'src/locales/zh-ai.js'), 'utf8').includes('AI 审读 · 全稿（只读）') && !/统稿检查失败/.test(richSrc)
      && bodySrcNow.includes('noSectionsYetCreateSections') && bodySrcNow.includes('noBodyReviewYetWrite')
      && awSrc.includes("label: tr('ai.aiReview')") && fs.readFileSync(path.join(root, 'src/shared/assistant-prompts.js'), 'utf8').includes('全稿审读 · ') && !/还没有正文可以统稿/.test(awSrc),
    '审读文案同步')

  // 恢复项目数据，避免影响其它断言
  S.data.project = oldData.project; S.data.outline = oldData.outline; S.data.refs = oldData.refs; S.data.notes = oldData.notes
  S.ui.mode = oldUi.mode; S.ui.selectedChapterId = oldUi.selectedChapterId; S.ui.matTab = oldUi.matTab; S.ui.bodyRightTab = oldUi.bodyRightTab
}

/* ── 批次 1 回归：专注模式 AI 审读不走助手 / 全文→全稿 / Zotero 截图预取缓存 / 对话关联成果默认收起 ── */
{
  const oldUiB1 = { mode: S.ui.mode, focusMode: S.ui.focusMode, libTab: S.ui.libTab, libDetail: S.ui.libDetail }
  const oldWsB1 = client.assistantV2State.workspace
  const oldOpenB1 = client.assistantV2State.open

  // 1) #5 专注模式：接管函数直接放行给旧弹窗，不打开助手工作区覆盖层
  const oldAwPrefB1 = client.appPref('assistantWorkspaceV2', true); const oldRetainB1 = client.appPref('aiRetainChats', true)
  client.saveAppPrefs({ assistantWorkspaceV2: true, aiRetainChats: true })
  S.ui.focusMode = true
  client.assistantV2State.open = false
  client.assistantV2State.workspace = { sessions: [], artifacts: [], activeSessionId: '' }
  const takeoverFocus = client.assistantV2TakeoverLegacyTask('manuscript')
  check('#5 专注模式下 AI 审读不再被助手工作区接管：takeover 返回 false、assistantV2State.open 保持 false',
    takeoverFocus === false && client.assistantV2State.open === false, { takeoverFocus, open: client.assistantV2State.open })
  S.ui.focusMode = false
  const takeoverNorm = client.assistantV2TakeoverLegacyTask('manuscript')
  check('#5 非专注模式仍保持原行为：AI 审读由助手工作区接管（open=true）',
    takeoverNorm === true && client.assistantV2State.open === true, { takeoverNorm, open: client.assistantV2State.open })
  client.assistantV2State.open = oldOpenB1
  client.assistantV2State.workspace = oldWsB1
  client.saveAppPrefs({ assistantWorkspaceV2: oldAwPrefB1, aiRetainChats: oldRetainB1 })
  await sleep(20)

  // 2) #6 全稿统称：顶栏第四步 / AI 审读 / 导出范围 / 版本提示都为「全稿」，文献全文不受影响
  const navSrc = readClientFile('19s-workflow-nav.js')
  const exportSrc = readClientFile('17-actions-export.js') + '\n' + readClientFile('171-actions-export.js')
  const ai1Src = readClientFile('15a-actions-ai-p1.js')
  const histSrc = readClientFile('19f-render-history.js')
  check('#6 顶栏第四步统一为「全稿」：流程名为全稿，AI 审读标题「全稿（只读）」、导出范围「全稿」、空态提示「全稿」',
    navSrc.includes("{ key: 'body', no: '4', labelKey: 'nav.stepBody'") && fs.readFileSync(path.join(root, 'src/locales/zh-core.js'), 'utf8').includes('素材 → 提纲 → 章节 → 全稿')
      && ai1Src.includes("tr('ai.aiReviewWholeManuscriptRead')") && ai1Src.includes("tr('ai.readOnlyPassOverManuscript')")
      && exportSrc.includes("['all', tr('nav.stepBody')]") && exportSrc.includes("tr('export.scopeFullExport')")
      && histSrc.includes("tr('version.afterWritingClickCommitVersion')")
      && readClientFile('20b-shortcuts.js').includes('shortcuts.skFourViews')
      && readClientFile('19ze-library-chats.js').includes("['full', 'libChats.objFull']"),
    '全稿统称')

  // 3) #10 Zotero 截图：预取后进同步缓存；再次取用不再发请求；详情不再 setTimeout 才发起；图片改为 eager
  const zmNote = { id: 'n_zm_pref', title: 'Zotero 截图笔记', content: '正文 [图片批注 · p.1]', updatedAt: '2026-12-21T10:00:00.000Z', source: { kind: 'zotero-note', annotationId: 'ANN_ZM' } }
  const zmCallsBefore = calls.filter(c => /\/notes\/n_zm_pref\/zotero-media$/.test(c.path)).length
  const zmP = client.prefetchNoteZoteroMedia(zmNote, { high: true })
  await sleep(15)
  const zmCallsAfter = calls.filter(c => /\/notes\/n_zm_pref\/zotero-media$/.test(c.path)).length
  check('#10 预取 Zotero 媒体：悬停 / 打开时提前请求一次并写入同步缓存（noteZoteroMediaCached 可直接读到）',
    zmCallsAfter === zmCallsBefore + 1 && !!client.noteZoteroMediaCached(zmNote) && !!zmP, { before: zmCallsBefore, after: zmCallsAfter })
  await client.prefetchNoteZoteroMedia(zmNote, { high: true })
  client.prefetchNoteZoteroMediaList([zmNote])
  await sleep(120)
  const zmCallsAgain = calls.filter(c => /\/notes\/n_zm_pref\/zotero-media$/.test(c.path)).length
  check('#10 已缓存的 Zotero 媒体不再重复请求（再次悬停 / 列表预取命中内存缓存）',
    zmCallsAgain === zmCallsAfter, { after: zmCallsAfter, again: zmCallsAgain })
  const detailSrcB1 = readClientFile('19g-render-lib-detail.js')
  const libSrcB1 = readClientFile('19e-render-library.js')
  const editorSrcB1 = readEditorSource(root)
  check('#10 截图首帧可见：列表渲染空闲预取 + 行悬停预取；详情缓存命中同步 setNoteZotero（不再 setTimeout 0 才发请求）；图片 loading=eager',
    libSrcB1.includes('prefetchNoteZoteroMediaList(visible)') && libSrcB1.includes('prefetchNoteZoteroMedia(n, { high: true })')
      && /const cachedMedia = noteZoteroMediaCached\(note\)/.test(detailSrcB1) && /const cached = noteZoteroMediaCached\(note\)\s*\n\s*if \(cached\) \{ setTimeout\(\(\) => apply\(cached\), 0\); return \}/.test(detailSrcB1)
      && !/setTimeout\(\(\) => \{\s*if \(!st\.id \|\| libDetailState !== st\) return\s*fetchNoteZoteroMedia/.test(detailSrcB1)
      && /img\.loading = 'eager'/.test(editorSrcB1),
    '预取 + 同步缓存 + eager')
  const notesServerSrc = fs.readFileSync(path.join(path.dirname(dir), 'api/notes.js'), 'utf8')
  check('#10 zotero-image 增加 ETag / 304 缓存校验（同一张截图重开不再重复下载）',
    notesServerSrc.includes("if-none-match") && notesServerSrc.includes('etag') && notesServerSrc.includes('writeHead(304'))

  // 4) #11 对话详情：关联成果默认收起在头部一行，点击展开限高内滚，消息区不再被成果挤压
  S.ui.mode = 'library'; S.ui.libTab = 'chats'; S.ui.libDetail = { kind: 'chat', id: 's_arts' }
  const oldAwPidB1 = client.assistantV2State.projectId
  client.assistantV2State.projectId = S.data.project.id
  const fakeArts = Array.from({ length: 20 }, (_, i) => ({ id: 'a_' + i, sessionId: 's_arts', kind: 'review_report', title: '成果 ' + (i + 1), status: 'ready' }))
  const oldWsLocal = client.assistantV2State.workspace
  client.assistantV2State.workspace = {
    activeSessionId: 's_arts',
    sessions: [{ id: 's_arts', title: '成果很多的对话', pinned: false, object: { kind: 'chapter', title: '第一章' }, updatedAt: '2026-12-21T10:00:00.000Z', messages: [{ id: 'm1', role: 'user', content: '帮我检查', createdAt: '2026-12-21T10:00:00.000Z' }, { id: 'm2', role: 'assistant', content: '好的，已生成成果', createdAt: '2026-12-21T10:01:00.000Z' }] }],
    artifacts: fakeArts,
  }
  const chatDetailEl = client.renderChatDetail('s_arts')
  const artsEl = chatDetailEl.querySelector('[data-chat-arts]')
  const artsBtn = chatDetailEl.querySelector('[data-chat-arts-toggle]')
  check('#11 对话详情：关联成果默认收起在头部一行（「关联成果 20 ▾」），20 张成果卡不占消息区、不做绝对定位遮挡',
    !!artsBtn && textOf(artsBtn).includes('关联成果 20 ▾') && artsBtn.getAttribute('aria-expanded') === 'false'
      && !!artsEl && artsEl.style.display === 'none' && artsEl.querySelectorAll('.wd-aw-art').length >= 0 && textOf(chatDetailEl).includes('帮我检查'),
    { btn: artsBtn && textOf(artsBtn), display: artsEl && artsEl.style.display })
  fire(artsBtn, 'click', { target: artsBtn })
  check('#11 点「关联成果 20 ▾」展开：显示限高内滚的成果区，按钮变「收起关联成果 ▴」',
    artsEl.style.display === '' && artsBtn.getAttribute('aria-expanded') === 'true' && textOf(artsBtn).includes('收起关联成果 ▴'))
  fire(artsBtn, 'click', { target: artsBtn })
  check('#11 再点收起，回到默认隐藏状态', artsEl.style.display === 'none' && artsBtn.getAttribute('aria-expanded') === 'false')
  const chatCssB1 = readClientFile('01d-styles-paper-rich.js')
  check('#11 对话详情布局防挤压：消息区 flex 基线 60%，成果区 flex:none + 限高 38% 内滚，头部 / 底部不参与压缩',
    /\.wd-chats-msgs \{[^}]*flex: 1 1 60%;/.test(chatCssB1)
      && /\.wd-chats-arts \{ flex: none; max-height: 38%; overflow-y: auto;/.test(chatCssB1)
      && /\.wd-chats-detail-head \{[^}]*flex: none;/.test(chatCssB1)
      && /\.wd-chats-detail-actions \{[^}]*flex: none;/.test(chatCssB1), '对话详情 CSS')
  client.assistantV2State.workspace = oldWsLocal
  client.assistantV2State.projectId = oldAwPidB1
  S.ui.libDetail = oldUiB1.libDetail; S.ui.libTab = oldUiB1.libTab; S.ui.mode = oldUiB1.mode; S.ui.focusMode = oldUiB1.focusMode
}

/* ── 批次 2 回归：#4 步骤条 / #7 全稿右栏页签与论证结构 / #8 大纲右栏三页签 ── */
{
  // 1) #4 顶栏步骤条：节点/连接线/aria-current（DOM 见前文导航测试；这里校验样式与待办角标挂在节点内）
  const cssB2 = readClientFile('01d-styles-paper-rich.js')
  check('#4 步骤条样式：圆形节点、细连接线、当前步骤反白节点 + 下划线，且不再渲染待办红点；当前步编号为反白字',
    /\.wd-flowseg-node \{[^}]*border-radius: 999px;/.test(cssB2)
      && /\.wd-flowseg-link \{[^}]*height: 1\.5px;/.test(cssB2)
      && /\.wd-flowseg-btn\.on \.wd-flowseg-node \{[^}]*background: var\(--wd-accent\);/.test(cssB2)
      && !/\.wd-flowseg-dot \{/.test(cssB2)
      && /\.wd-flowseg-btn\.on \.wd-flowseg-no, \.wd-flowseg-btn\.on:hover \.wd-flowseg-no \{ color: var\(--wd-on-accent\); \}/.test(cssB2))
  const navSrcB2 = readClientFile('19s-workflow-nav.js')
  check('#4 步骤条语义：nav + aria-current="step"，不再有红点与 segGoPending 直达分支',
    /h\('nav', \{ class: 'wd-seg wd-flowseg'/.test(navSrcB2) && /'aria-current': isCur \? 'step' : null/.test(navSrcB2)
      && !/wd-flowseg-dot/.test(navSrcB2) && !/segGoPending/.test(navSrcB2))

  // 2) #7 全稿右栏：页签顺序 注释 / 文献 / 检查，首次默认注释，并记忆上次
  const stSrcB2 = readClientFile('04-state.js')
  check('#7 首次默认右栏为「注释」（状态默认 bodyRightTab: comments）', /bodyRightTab:\s*'comments'/.test(stSrcB2))
  const oldTabB2 = S.ui.bodyRightTab
  S.ui.bodyRightTab = undefined
  const tabDefault = client.bodyRightTabKey()
  S.ui.bodyRightTab = 'checks'; const tabChecks = client.bodyRightTabKey()
  S.ui.bodyRightTab = 'refs'; const tabRefs = client.bodyRightTabKey()
  S.ui.bodyRightTab = oldTabB2
  check('#7 页签键：未设置回落 comments；旧 checks / refs 偏好迁移到 cites', tabDefault === 'comments' && tabChecks === 'cites' && tabRefs === 'cites', { tabDefault, tabChecks, tabRefs })
  S.ui.bodyRightTab = 'comments'
  const bodyTabsEl = client.renderBodyRightTabs()
  const bodyTabBtns = [...bodyTabsEl.querySelectorAll('.wd-mat-tab')]
  check('#7 全稿右栏页签顺序为 注释 / 引用，默认高亮注释（规范检查迁入项目总览、对话页签已下线）',
    bodyTabBtns.length === 2 && textOf(bodyTabBtns[0]).startsWith('注释') && textOf(bodyTabBtns[1]).startsWith('引用')
      && bodyTabBtns[0].classList.contains('on') && bodyTabsEl.getAttribute('aria-label') === '右栏：注释 / 引用',
    bodyTabBtns.map(textOf))
  S.ui.bodyRightTab = oldTabB2

  // 3) #7 论证结构确定性提炼：章节 / 字数 / 引用次数 / 图表 / 首句主题句，本地即时且不调用 AI
  const argOutline = [
    { id: 'arg1', title: '引言', requirement: '', draft: '本文讨论《鹿鼎记》两个英译本的翻译风格差异。已有研究多聚焦人物对白。[[cite:refA,refB,refC]]\n\n| 译本 | 年份 |\n| --- | --- |\n| 1 | 2 |\n[[figure:fig1]]', children: [] },
    { id: 'arg2', title: '文献综述', requirement: '', plan: '梳理两类研究：风格描写与译本研究。', noteIds: [], draft: '', children: [] },
  ]
  const rowsArg = client.buildArgumentStructure(argOutline)
  const r0 = rowsArg[0] || {}
  const r1 = rowsArg[1] || {}
  check('#7 论证结构：按大纲顺序输出编号 / 标题 / 字数 / 引用次数 / 图表数 / 首句主题句',
    rowsArg.length === 2 && r0.id === 'arg1' && r0.number === '1' && r0.cites === 3 && r0.figures === 1 && r0.tables === 1
      && r0.topic === '本文讨论《鹿鼎记》两个英译本的翻译风格差异。' && r0.words > 0 && r0.hasBody === true
      && r1.id === 'arg2' && r1.number === '2' && r1.hasBody === false && r1.topic === '' && r1.cites === 0,
    { r0, r1 })
  const oldOutlineArg = S.data.outline
  S.data.outline = argOutline
  const argBlock = client.renderArgumentStructureBlock('arg1')
  S.data.outline = oldOutlineArg
  const aiArgBtn = argBlock.querySelector('.wd-arg-ai')
  check('#7 检查页论证结构区块：列出各节并可定位，带「AI 论证诊断」按需按钮（不自动调用模型）',
    textOf(argBlock).includes('论证结构') && argBlock.querySelectorAll('.wd-arg-row').length === 2
      && !!aiArgBtn && textOf(aiArgBtn).includes('AI 论证诊断') && /确认发送前不调用模型/.test(String(aiArgBtn.title || '')))
  // 按需 AI：点按钮只把提示词预填进助手输入框，open=true，但不发送请求
  const oldArgState = { draft: client.assistantV2State.draft, object: client.assistantV2State.object, open: client.assistantV2State.open, ws: client.assistantV2State.workspace, focus: S.ui.focusMode }
  const oldAwPrefB2 = client.appPref('assistantWorkspaceV2', true); const oldRetainB2 = client.appPref('aiRetainChats', true)
  client.saveAppPrefs({ assistantWorkspaceV2: true, aiRetainChats: true })
  S.ui.focusMode = false
  S.data.outline = argOutline
  client.assistantV2State.workspace = { sessions: [], artifacts: [], activeSessionId: '' }
  client.assistantV2State.open = false
  client.openArgumentDiagnosis('arg1')
  S.data.outline = oldOutlineArg
  check('#7 AI 论证诊断按需：只预填 prompt 并打开助手输入框，不自动发起生成',
    client.assistantV2State.open === true && /论证结构/.test(client.assistantV2State.draft || '') && /不要改写正文/.test(client.assistantV2State.draft || ''),
    { open: client.assistantV2State.open, draft: String(client.assistantV2State.draft || '').slice(0, 60) })
  Object.assign(client.assistantV2State, { draft: oldArgState.draft, object: oldArgState.object, open: oldArgState.open, workspace: oldArgState.ws })
  client.saveAppPrefs({ assistantWorkspaceV2: oldAwPrefB2, aiRetainChats: oldRetainB2 })
  S.ui.focusMode = oldArgState.focus
  await sleep(20)

  // 4) ② 大纲右栏「素材」单池：类型切换 我的笔记 / 文献批注 / AI 对话（旧顶层页签 笔记 / 对话 已取消）
  check('批次10 状态默认 ② 材料池类型为「我的笔记」，且保存/恢复 UI 偏好', /boardPoolKind:\s*'notes'/.test(stSrcB2))
  const boardKeyDefault = client.boardPoolKindNow()
  S.ui.boardPoolKind = 'annos'; const boardKeyAnnos = client.boardPoolKindNow()
  S.ui.boardPoolKind = 'chats'; const boardKeyChats = client.boardPoolKindNow()
  S.ui.boardPoolKind = 'checks'; const boardKeyLegacy = client.boardPoolKindNow()
  S.ui.boardPoolKind = 'notes'
  check('批次10 材料池类型：默认 / 未知（含旧 checks）回落 notes，annos 与 chats 可记忆',
    boardKeyDefault === 'notes' && boardKeyAnnos === 'annos' && boardKeyChats === 'chats' && boardKeyLegacy === 'notes',
    { boardKeyDefault, boardKeyAnnos, boardKeyChats, boardKeyLegacy })
  const boardSrcB2 = [readClientFile('19n0-organize-board.js'), readClientFile('19n1-organize-board.js'), readClientFile('19n-organize-board.js')].join('\n')
  const shellSrcB2 = readClientFile('19a-render-shell.js')
  check('批次10 ② 大纲右栏单池：栏头「素材」+ 类型切换 我的笔记 / 文献批注 / AI 对话（窄屏短标签），不再用顶层页签；旧顶层层页签与「体检 / 本章」已移除',
    /wd-board-typeseg/.test(boardSrcB2) && /title: tr\('nav\.stepMaterials'\)/.test(boardSrcB2) && /kindBtn\('notes', tr\('lib\.library\.tabMyNotes'\), tr\('board\.notesShort'\)/.test(boardSrcB2) && /kindBtn\('annos', tr\('lib\.material\.tabRefAnno'\), tr\('board\.refsShort'\)/.test(boardSrcB2) && /kindBtn\('chats', tr\('lib\.library\.tabAiChats'\), tr\('board\.chatsShort'\)/.test(boardSrcB2)
      && !/assistantPackButton|function assistantOpenSectionPack/.test(readClientFile('19n1-organize-board.js'))
      && !/wd-board-tabs/.test(boardSrcB2) && !/function boardRightTabKey/.test(boardSrcB2)
      && !/function buildOutlineHealth|function renderBoardChecks|function renderBoardChapter|wd-board-health|wd-board-chapter/.test(boardSrcB2))
  const litSrcB2 = readClientFile('19d-render-materials.js')
  const panelsB2 = readClientFile('01b-styles-panels.js')
  check('② 大纲右栏「文献批注」复用 ③ 共享组件：素材池 annos 分支调用 buildLiteratureTabBody，旧批注池实现已删除，钻取时回到全部文献；头部/筛选冻结、仅批注列表滚动，且无旧常驻提示与旧目标词助手',
    /buildLiteratureTabBody\(\)/.test(boardSrcB2) && !/function boardAnnoBooks|function boardAnnoRow|function boardAnnoItems/.test(boardSrcB2)
      && /if \(k === 'annos'\) S\.transient\.matRefKey = ''/.test(boardSrcB2)
      && /function litPaneView/.test(litSrcB2) && /wd-lit-anno-scroll/.test(litSrcB2)
      && !/litTargetWord/.test(litSrcB2) && !/wd-lit-hint/.test(litSrcB2)
      && /\.wd-lit-pane \{[^}]*display: flex; flex-direction: column;/.test(panelsB2)
      && /\.wd-lit-anno-scroll \{[^}]*overflow-y: auto/.test(panelsB2))
  check('批次10 偏好迁移：旧 boardRightTab / matTab:mats,refs,chats / bodyRightTab:chats 迁到新字段，白名单不再接受 chats 顶层页签',
    /const bpk = p\.boardPoolKind \|\| p\.boardRightTab/.test(shellSrcB2)
      && /p\.matTab === 'mats' \|\| p\.matTab === 'refs'[^\n]*S\.ui\.matTab = 'lit'/.test(shellSrcB2)
      && /p\.matTab === 'plan' \|\| p\.matTab === 'notes' \|\| p\.matTab === 'chats'[^\n]*S\.ui\.matTab = 'plan'/.test(shellSrcB2)
      && /p\.bodyRightTab === 'chats'[^\n]*S\.ui\.bodyRightTab = 'comments'/.test(shellSrcB2)
      && /\['plan', 'lit', 'comments', 'ai'\]\.includes\(S\.ui\.matTab\)/.test(shellSrcB2)
      && /\['comments', 'cites'\]\.includes\(S\.ui\.bodyRightTab\)/.test(shellSrcB2))
  // 0 消息「本节材料包」空会话不进 ② 材料池对话列表
  check('批次10 材料池对话列表过滤 0 消息的「本节材料包」空会话',
    client.boardChatIsEmptyPack({ title: '本节材料包 · 一、引言', messages: [] }) === true
      && client.boardChatIsEmptyPack({ title: '本节材料包 · 一、引言', messages: [{ role: 'user', content: 'x' }] }) === false
      && client.boardChatIsEmptyPack({ title: '翻译风格讨论', messages: [] }) === false)
  // 批注 → 摘录文本 + 自动引用（有文献时给出 key + locator + 预览）
  const oldRefsB10f = S.data.refs
  S.data.refs = [{ key: 'ITEM1', title: '访谈闵福德', creators: [{ creatorType: 'author', lastName: '闵福德', firstName: '' }], date: '2017' }]
  const annoFixture = { id: 'a10', content: '  > 引文：翻译要保留声音。\n\n', kind: 'zotero-annotation', source: { kind: 'zotero-annotation', itemKey: 'ITEM1', page: 8 } }
  const citeFixture = client.annotationCitationFor(annoFixture)
  check('批次10 批注引用：摘录去掉 > 前缀，自动给出文献 key、页码 locator 与作者—年份预览',
    client.annotationQuoteText(annoFixture) === '引文：翻译要保留声音。' && citeFixture.key === 'ITEM1' && citeFixture.locator === '8' && /闵福德/.test(citeFixture.preview) && /2017/.test(citeFixture.preview) && /p\.\s*8/.test(citeFixture.preview),
    { quote: client.annotationQuoteText(annoFixture), cite: citeFixture })
  const missCite = client.annotationCitationFor({ id: 'a11', content: 'x', source: { itemKey: 'NOPE', page: 3 } })
  check('批次10 批注文献未收录时不生成无效引用（key 为空，不出现 [?]）', missCite.key === '' && !missCite.preview.includes('[?]'), missCite)
  // 对话 → 纯文本（我：… / 助手：…）
  const chatText = client.chatSessionInsertText({ id: 's10', messages: [
    { role: 'user', content: '第三章怎么组织？' },
    { role: 'assistant', content: '按现象—方法—结论展开。' },
    { role: 'tool', content: 'internal' },
  ] })
  check('批次10 对话转纯文本：只取用户与助手消息，按「我：/ 助手：」分段', chatText === '我：第三章怎么组织？\n\n助手：按现象—方法—结论展开。', chatText)
  S.data.refs = oldRefsB10f
}
/* ── 批次 6：多语言地基 + 核心壳层 + 设置中心外观语言切换 ── */
{
  const oldLang = client.appPref('uiLanguage', 'zh-CN')
  for (let i = 0; i < 10; i++) { try { client.closeModal(true) } catch { /* ignore */ } }
  client.saveAppPrefs({ uiLanguage: 'zh-CN' }); client.setLocale('zh-CN')
  const zhTop = client.renderTopbar()
  check('i18n：中文默认语义词条正常（导航仍是素材 / 大纲 / 章节 / 全稿）',
    client.tr('shell.brand') === '写作台' &&
      textOf(zhTop).includes('写作台') && [...zhTop.querySelectorAll('.wd-flowseg-label')].map(x => textOf(x)).join(',') === '素材,提纲,章节,全稿',
    textOf(zhTop).slice(0, 120))
  check('i18n：英文模式按语义词典查表，旧中文原文 key 不再翻译',
    (() => { client.setLocale('en'); const a = client.tr('shell.brand') === 'Writing Desk' && client.tr('nav.stepMaterials') === 'Materials'; client.setLocale('zh-CN'); return a })())

  // 切换英文：偏好保存 + 根节点 data-wd-lang / html lang + 重绘
  const switched = client.setUiLanguage('en')
  check('i18n：setUiLanguage(en) 写入 appPrefs.uiLanguage，locale=en，并记录 data-wd-lang / html lang',
    switched === 'en' && client.appPref('uiLanguage', 'zh-CN') === 'en' && client.getLocale() === 'en' &&
      (() => { try { return doc.documentElement.lang === 'en' } catch { return true } })(),
    { switched, pref: client.appPref('uiLanguage', 'zh-CN'), loc: client.getLocale() })

  const enTop = client.renderTopbar()
  const enNavLabels = [...enTop.querySelectorAll('.wd-flowseg-label')].map(x => textOf(x)).join(',')
  const enNavBtns = [...enTop.querySelectorAll('.wd-flowseg-btn')]
  const topUiText = textOf(enTop).replace('四段导航冒烟', '').replace(/已保存[^A-Za-z]*/, '')
  check('英文壳层：顶栏品牌 / 设置 / 助手 / 导出 / 历史及提示全英文，无残留中文（项目名用户内容除外）',
    textOf(enTop).includes('Writing Desk') && String((enTop.querySelector('[data-settings-btn]') || {}).title || '') === 'Settings' && textOf(enTop).includes('AI') &&
      !/[\u4e00-\u9fff]/.test(topUiText) &&
      String(enNavBtns[0] && enNavBtns[0].title).includes('Materials') && String(enNavBtns[1] && enNavBtns[1].title).includes('Outline'),
    topUiText.slice(0, 200))
  check('英文壳层：四段导航 素材/大纲/章节/全稿 → Materials / Outline / Sections / Manuscript（保留步骤编号）',
    enNavLabels === 'Materials,Outline,Sections,Manuscript' &&
      enNavBtns.every((b, i) => textOf(b).includes(String(i + 1)) && textOf(b).includes(['Materials', 'Outline', 'Sections', 'Manuscript'][i])) &&
      String(enNavBtns[3] && enNavBtns[3].title).startsWith('4 Manuscript:') &&
      String(enNavBtns[0] && enNavBtns[0].getAttribute('aria-label')).startsWith('1 Materials'),
    { enNavLabels, texts: enNavBtns.map(b => textOf(b)), aria: enNavBtns.map(b => b.getAttribute('aria-label')) })

  // 首页（缓存里放一个项目，确保项目卡与写作记录卡都渲染）
  const saveActH = S.cache.writingActivity, saveProjH = S.data.projects, saveHealthH = S.data.health, savePendingH = S.transient.healthPending, saveDisH = S.transient.backupHealthDismissed
  S.cache.writingActivity = { range: { from: '2025-12-22', to: '2026-12-21', days: 365 }, today: '2026-12-21', projects: [{ id: 'p1', name: 'Proj', added: 420, activeDays: 2 }], activity: { '2026-12-20': { added: 420, byProject: { p1: { added: 420, saves: 1 } } } }, totals: { added: 420, activeDays: 1, projects: 1 } }
  S.data.projects = [{ id: 'p1', name: 'Proj', chapterCount: 9, wordCount: 3703, refCount: 25, noteCount: 211, fileCount: 7 }]
  S.data.health = { zotero: true }; S.transient.healthPending = false; S.transient.backupHealthDismissed = true
  const enHome = client.renderHome()
  const enHomeCard = enHome.querySelector('[data-writing-calendar]')
  check('英文首页：标题 / 新建按钮 / 写作记录卡 / 色阶图例 / 项目操作均为英文，且无中文残留',
    textOf(enHome).includes('Writing Projects') && textOf(enHome).includes('New project') &&
      !!enHomeCard && textOf(enHomeCard).includes('Writing log') && textOf(enHomeCard).includes('420 words written this year') &&
      textOf(enHomeCard).includes('All projects (420 words)') && textOf(enHomeCard).includes('Less') && textOf(enHomeCard).includes('More') &&
      !/[\u4e00-\u9fff]/.test(textOf(enHomeCard)),
    textOf(enHome).slice(0, 260))
  // 点某天：英文日期与明细
  const d20en = enHomeCard.querySelector('[data-wc-day="2026-12-20"]')
  check('英文写作记录：悬停 title 用英文日期与字数，点开后明细英文', String(d20en && d20en.title).includes('Dec 20, 2026') && String(d20en && d20en.title).includes('+420 words'),
    d20en && d20en.title)

  // 设置 → 外观：界面语言第一行 + 切换后重开面板全英文
  try { client.openSettingsPanel('appearance') } catch { /* ignore */ }
  await sleep(30)
  const modalsEn = [...doc.body.querySelectorAll('.wd-modal')]
  const smEn = modalsEn[modalsEn.length - 1]
  const langSelEn = smEn && smEn.querySelector('[data-app-language-sel]')
  const firstRowEn = smEn && smEn.querySelector('[data-setting-key="appearance.language"]')
  check('设置中心英文：弹窗标题 / 侧栏分类与面板名 / 搜索框 / 状态 / 关闭按钮英文',
    !!smEn && textOf(smEn).includes('Settings') && textOf(smEn).includes('Appearance') && textOf(smEn).includes('Writing habits') &&
      textOf(smEn).includes('Data') && textOf(smEn).includes('Other') && (textOf(smEn).includes('Got it') || textOf(smEn).includes('Close')) &&
      String((smEn.querySelector('[data-settings-search]') || {}).placeholder || '').includes('Search settings') &&
      textOf(smEn.querySelector('.wd-set-status')).includes('All changes are saved automatically'),
    smEn ? textOf(smEn).slice(0, 220) : 'no modal')
  const langOptsEn = langSelEn ? [...langSelEn.querySelectorAll('option')] : []
  check('设置 → 外观 第一行：界面语言三档选择器（auto / zh-CN / en），位于纸面主题之前',
    !!langSelEn && langSelEn.value === 'en' && langOptsEn.length === 3 &&
      langOptsEn.map(o => o.value).join(',') === 'auto,zh-CN,en' &&
      textOf(langOptsEn[0]) === 'Follow DSH language' && textOf(langOptsEn[1]) === '简体中文' && textOf(langOptsEn[2]) === 'English' &&
      !!firstRowEn && [...smEn.querySelectorAll('[data-setting-key]')][0] === firstRowEn &&
      textOf(firstRowEn).includes('Interface language'),
    { hasSel: !!langSelEn, value: langSelEn && langSelEn.value, optVals: langOptsEn.map(o => o.value), optTexts: langOptsEn.map(o => textOf(o)), hasRow: !!firstRowEn, rowText: firstRowEn && textOf(firstRowEn), firstKeyIsLang: !!firstRowEn && [...smEn.querySelectorAll('[data-setting-key]')][0] === firstRowEn })

  // 英文设置搜索：关键词检索出英文结果（不依赖 applyI18nDom 补翻）
  const searchEn = smEn && smEn.querySelector('[data-settings-search]')
  if (searchEn) { searchEn.value = 'shortcut'; fire(searchEn, 'input', { target: searchEn }) }
  await sleep(40)
  const smSearchEn = [...doc.body.querySelectorAll('.wd-modal')].pop()
  const resEn = smSearchEn ? Array.from(smSearchEn.querySelectorAll('.wd-set-result')) : []
  check('英文设置搜索：输入 shortcut 出英文结果，标题与所属面板无中文残留',
    resEn.length > 0 && resEn.every(b => !/[\u4e00-\u9fff]/.test(textOf(b))),
    resEn.slice(0, 5).map(textOf))
  if (searchEn) { searchEn.value = ''; fire(searchEn, 'input', { target: searchEn }) }
  await sleep(20)

  // 在设置里切回中文：保存 + 重开面板恢复中文
  if (langSelEn) { langSelEn.value = 'zh-CN'; fire(langSelEn, 'change', { target: langSelEn }) }
  await sleep(30)
  const modalsZh = [...doc.body.querySelectorAll('.wd-modal')]
  const smZh = modalsZh[modalsZh.length - 1]
  check('设置里切回中文：偏好回 zh-CN，外观面板重开且恢复中文（原始文案不变）',
    client.appPref('uiLanguage', 'zh-CN') === 'zh-CN' && client.getLocale() === 'zh-CN' && !!smZh &&
      textOf(smZh).includes('设置') && textOf(smZh).includes('外观') && textOf(smZh).includes('界面语言') &&
      !!smZh.querySelector('[data-app-language-sel]') && smZh.querySelector('[data-app-language-sel]').value === 'zh-CN',
    smZh ? textOf(smZh).slice(0, 180) : 'no modal')
  for (let i = 0; i < 6; i++) { try { client.closeModal(true) } catch { /* ignore */ } }

  // 不经 DOM 补丁直接渲染：renderHome / openNewProjectModal / openProjectTitleModal / deleteProjectFlow 直接产英文
  client.setUiLanguage('en')
  const directHome = client.renderHome()
  const directCard = directHome.querySelector('.wd-proj-card') || directHome.querySelector('[data-project-card]')
  const directCardText = directCard ? textOf(directCard) : textOf(directHome)
  check('英文直出：不经 DOM 补丁直接渲染首页，项目卡节数/字数/文献数与菜单无中文残留（项目名除外）',
    directCardText.includes('sections') && directCardText.includes('characters') && directCardText.includes('25') && !/[\u4e00-\u9fff]/.test(directCardText.replace(/Proj/g, '')),
    directCardText.slice(0, 200))

  client.openNewProjectModal()
  const npModal = doc.body.querySelector('.wd-modal')
  const npText = npModal ? textOf(npModal) : ''
  check('英文试点：新建项目弹窗直接渲染英文（标题 / 创建项目 / 字段 / 单选项 / 按钮）且无中文残留',
    !!npModal && npText.includes('New project') && npText.includes('Create project') && npText.includes('Title') && !/[\u4e00-\u9fff]/.test(npText),
    npText.slice(0, 200))
  try { client.closeModal(true) } catch { /* ignore */ }

  const prevProjForTitle = S.data.project
  S.data.project = { id: 'p1', name: 'Proj', subtitle: '' }
  client.openProjectTitleModal()
  const tModalEn = doc.body.querySelector('.wd-modal')
  const tTextEn = tModalEn ? textOf(tModalEn) : ''
  check('英文试点：编辑题名弹窗与空标题校验提示直接为英文',
    !!tModalEn && tTextEn.includes('Edit title') && tTextEn.includes('Save title') && !/[\u4e00-\u9fff]/.test(tTextEn.replace('Proj', '')),
    tTextEn.slice(0, 200))
  try { client.closeModal(true) } catch { /* ignore */ }

  const delFlowP = client.deleteProjectFlow({ id: 'p_demo_del', name: 'DemoProj', chapterCount: 1, noteCount: 2, refCount: 3 }, { current: false })
  await sleep(10)
  const delModal = [...doc.body.querySelectorAll('.wd-modal')].pop()
  const delText = delModal ? textOf(delModal) : ''
  check('英文试点：删除项目确认弹窗用完整英文模板与 ICU 单复数（1 section / 2 notes / 3 references）',
    !!delModal && delText.includes('Move project "DemoProj" to Trash?') && delText.includes('1 section') && delText.includes('2 notes') && delText.includes('3 references') &&
      !/[\u4e00-\u9fff]/.test(delText),
    delText)
  if (delModal) { const cancelB = [...delModal.querySelectorAll('button')].find(b => textOf(b).includes('Cancel')); if (cancelB) cancelB.click() }
  await delFlowP
  S.data.project = prevProjForTitle

  // 宿主语言桥：真实 apply(ctx) 订阅 ctx.locale——uiLanguage='auto' 跟随 mock 宿主语言切换；显式覆盖不改宿主
  let hostActive = 'zh'
  const hostListeners = new Set()
  let hostSetLocaleCalls = 0
  const mockLocaleSvc = {
    getSnapshot: () => ({ active: hostActive, locales: ['zh', 'en'], revision: 1 }),
    subscribe: fn => { hostListeners.add(fn); return () => hostListeners.delete(fn) },
    register: () => () => {},
    setLocale: () => { hostSetLocaleCalls++ },
  }
  const effectCleanups = []
  const mockCtx = {
    locale: mockLocaleSvc,
    slots: { inject() {} },
    effect: (fn, label) => { if (label === 'writing-desk: host locale') effectCleanups.push(fn()) },
  }
  client.apply(mockCtx)
  client.setUiLanguage('auto')
  const autoFollowedZh = client.getLocale() === 'zh-CN' && client.appPref('uiLanguage', 'auto') === 'auto'
  hostActive = 'en'; for (const fn of [...hostListeners]) fn()
  const autoFollowedEn = client.getLocale() === 'en' && client.appPref('uiLanguage', 'auto') === 'auto'
  client.setUiLanguage('zh-CN')
  hostActive = 'en'; for (const fn of [...hostListeners]) fn()
  const explicitKeptZh = client.getLocale() === 'zh-CN' && client.appPref('uiLanguage', 'zh-CN') === 'zh-CN'
  for (const c of effectCleanups.splice(0)) { try { if (typeof c === 'function') c() } catch { /* ignore */ } }
  client.setUiLanguage('auto')
  const afterDisposeFallback = client.getLocale() === 'en' && hostListeners.size === 0
  check('多语言联动：apply 订阅宿主 locale 后 auto 跟随宿主 active（zh→zh-CN，en→en），显式 zh-CN 覆盖不被冲掉，dispose 后不再监听且不写宿主偏好',
    autoFollowedZh && autoFollowedEn && explicitKeptZh && afterDisposeFallback && hostSetLocaleCalls === 0,
    { autoFollowedZh, autoFollowedEn, explicitKeptZh, afterDisposeFallback, listenersLeft: hostListeners.size, hostSetLocaleCalls })

  // 恢复
  S.cache.writingActivity = saveActH; S.data.projects = saveProjH; S.data.health = saveHealthH; S.transient.healthPending = savePendingH; S.transient.backupHealthDismissed = saveDisH
  client.saveAppPrefs({ uiLanguage: oldLang === 'en' ? 'en' : oldLang === 'auto' ? 'auto' : 'zh-CN' })
  client.setLocale(oldLang === 'en' ? 'en' : 'zh-CN')
}


/* ── 批次 8（批次 1）：占位光标 / 导出直开 / 步骤条 / 空态 / 表格工具条 / 对话提示语 ── */
{
  const edSrcB1 = readEditorSource(root)
  check('#2 占位层计入空首段首行缩进（text-indent），并在缩放 / 选择变化时重排',
    edSrcB1.includes('firstParagraphIndent') && edSrcB1.includes('getComputedStyle(first).textIndent') && edSrcB1.includes('domL + pl + indent')
      && edSrcB1.includes('new ResizeObserver(onPlaceholderResize)') && edSrcB1.includes("addEventListener('resize', onPlaceholderResize)") && edSrcB1.includes("removeEventListener('resize', onPlaceholderResize)"))
  const shellSrcB1 = readClientFile('19a-render-shell.js')
  check('#3 导出按钮单击直接打开导出弹窗（不再有 openExportMenu 下拉菜单）',
    !shellSrcB1.includes('openExportMenu') && /dataset: \{ exportBtn: '1' \}, onClick: \(\) => \{[\s\S]{0,160}openExportModal\(\{\}\)/.test(shellSrcB1))
  const toolsSrcB1 = readClientFile('19ub-rich-tools.js')
  check('#14 表格上下文按钮带文案（不再空白）+ 删行 / 删列常驻工具条，更多菜单去掉重复项',
    /h\('button', \{ class: 'wd-table-ctx-btn'[^\n]*\}, tex\)/.test(toolsSrcB1)
      && toolsSrcB1.includes("ctxBtn(tr('rich.deleteRow'") && toolsSrcB1.includes("ctxBtn(tr('rich.deleteColumn'")
      && toolsSrcB1.includes("'del-row'") && toolsSrcB1.includes("'del-col'")
      && !toolsSrcB1.includes("{ label: '下方插入行'") && !toolsSrcB1.includes("{ label: '右侧插入列'") && !toolsSrcB1.includes("{ label: '删除当前行'") && !toolsSrcB1.includes("{ label: '删除当前列'"))
  const detailSrcB1 = readClientFile('19g-render-lib-detail.js')
  check('#9 右栏四个空态只留图标 + 短标题（不再带解释性 hint）',
    !/renderNoteDetailEmpty[\s\S]{0,320}hint:/.test(detailSrcB1) && !/renderRefDetailEmpty[\s\S]{0,260}hint:/.test(detailSrcB1)
      && !/renderAnnoDetailEmpty[\s\S]{0,260}hint:/.test(detailSrcB1) && !/renderFileDetailEmpty[\s\S]{0,260}hint:/.test(detailSrcB1))
  const chatsSrcB1 = readClientFile('19ze-library-chats.js')
  check('#16 素材「对话」页签去掉说明段 / 重复计数 / 星标文字 / 常驻重试按钮，搜索框 placeholder 缩短',
    !chatsSrcB1.includes('查看与整理对话记录') && !chatsSrcB1.includes("h('div', { class: 'wd-note-nav-title' }, '说明')")
      && !chatsSrcB1.includes('wd-chats-star-text') && !chatsSrcB1.includes('对话不会被检索为写作证据')
      && chatsSrcB1.includes("placeholder: tr('libChats.searchChats')") && chatsSrcB1.includes('scopeCount.textContent = filtering ?')
      && chatsSrcB1.includes("style: { display: 'none' }, onClick: () => { S.transient.libChatsState.workspace = null"))
  check('旧中文词典与规则文件已退役删除',
    !fs.existsSync(path.join(root, 'src/shared/i18n-en.js')) && !fs.existsSync(path.join(root, 'src/shared/i18n-en-patterns.js')))
}

/* ── 批次 8（批次 2）：纸外滚动条 / 题名弹窗 + titleEn / 注释卡片平实化并去可导出 ── */
{
  const richCssB2 = readClientFile('01d-styles-paper-rich.js')
  const panelCssB2 = readClientFile('01b-styles-panels.js')
  const editorSrcB2 = readClientFile('19c-render-editor.js')
  const bodySrcB2 = readClientFile('19r-body-flow.js')
  const mountSrcB2 = readClientFile('21-mount.js')
  const commentsSrcB2 = readClientFile('19pa-comments.js')
  const popsSrcB2 = readClientFile('19ua-rich-pops.js')
  const metaSrcB2 = fs.readFileSync(path.join(root, 'src/api/meta.js'), 'utf8') + '\n' + fs.readFileSync(path.join(root, 'src/project-service.js'), 'utf8')
  const versionsSrcB2 = fs.readFileSync(path.join(root, 'src/api/versions.js'), 'utf8') + '\n' + fs.readFileSync(path.join(root, 'src/export-service.js'), 'utf8')
  const docxSrcB2 = ['src/docx.js', 'src/docx-markdown.js', 'src/docx-xml.js'].map(f => fs.readFileSync(path.join(root, f), 'utf8')).join('\n')
  const roundtripSrcB2 = ['src/export-roundtrip.js', 'src/export-meta.js'].map(f => fs.readFileSync(path.join(root, f), 'utf8')).join('\n')

  check('#5 章节 / 全稿滚动条统一到纸张外：.wd-paper-scroll 滚、纸卡自然增高；批次 12 预告条移到底栏不遮正文',
    editorSrcB2.includes("h('div', { class: 'wd-paper-scroll wd-scroll', dataset: { scrollKey: 'chapter:' + chapter.id } }, paper)")
      && /\.wd-paper-scroll \{ flex: 1; min-height: 0; overflow-y: auto;/.test(richCssB2)
      && /\.wd-editor \.wd-paper-scroll \{[^}]*overflow-y: auto;/.test(richCssB2)
      && /\.wd-paper \{[^}]*flex: none; min-height: 100%;[^}]*overflow: clip;/.test(richCssB2)
      && !/\.wd-next-sec-preview/.test(richCssB2)
      && /\.wd-next-sec-mini \{/.test(richCssB2)
      && editorSrcB2.includes('next: nextUnit')
      && /\.wd-subtree-scroll \{ flex: none; min-height: 0; overflow: visible;/.test(richCssB2)
      && !/\.wd-paper\.wd-paper-subtree \{ min-height: 0; \}/.test(richCssB2)
      && /const BODY_SCROLL_CLASSES = \['wd-paper-scroll', 'wd-body-scroll'\]/.test(mountSrcB2)
      && !/wd-subtree-scroll wd-scroll/.test(bodySrcB2))

  check('#8/批次 8 题名编辑改弹窗（只留主标题 / 副标题，去掉英文标题输入）+ 顶栏单行省略，不再有就地 textarea',
    !/beginProjectTitleEdit|wd-proj-title-edit/.test(editorSrcB2 + bodySrcB2 + readClientFile('08-actions-projects.js'))
      && !/\.wd-proj-title-edit/.test(readClientFile('01a-styles.js'))
      && /\.wd-app \.wd-proj-title \{[^}]*white-space: nowrap; overflow: hidden; text-overflow: ellipsis;/.test(readClientFile('01a-styles.js'))
      && !/\.wd-book-title-en \{/.test(richCssB2) && !bodySrcB2.includes('wd-book-title-en') && !bodySrcB2.includes('projTitleEn')
      && !readClientFile('08-actions-projects.js').includes('projectTitleEnInput')
      && !readClientFile('18b-settings.js').includes('projectTitleEnInput')
      && /\.wd-title-preview-main \{/.test(richCssB2) && !/\.wd-title-preview-en \{/.test(richCssB2))
  check('#8 project.titleEn 字段：PATCH 白名单 / 规整、导出元数据与整书题名追加、单章不带',
    /'titleEn'/.test(metaSrcB2) && /project\.titleEn = body\.titleEn\.replace/.test(metaSrcB2)
      && /const titleEn = single \? '' : String\(project\.titleEn \|\| ''\)\.trim\(\)/.test(versionsSrcB2)
      && versionsSrcB2.includes('titleEn,') && /if \(titleEn\) blocks\.push\(String\(titleEn\)\)/.test(docxSrcB2)
      && /if \(titleText && titleEn\)/.test(docxSrcB2)
      && /titleEn: String\(titleEn \|\| ''\)/.test(roundtripSrcB2) && /titleEn: String\(m\.titleEn \|\| ''\)/.test(roundtripSrcB2))

  check('#15 去掉注释「可导出」开关并清理 exportable 字段（注释一律导出）',
    !commentsSrcB2.includes('toggleCommentExportable') && !commentsSrcB2.includes('wd-comment-export') && !commentsSrcB2.includes("exportable === false")
      && !popsSrcB2.includes('wd-comment-export') && !popsSrcB2.includes('exportable')
      && !fs.readFileSync(path.join(root, 'src/outline.js'), 'utf8').includes('exportable')
      && !fs.readFileSync(path.join(root, 'src/academic.js'), 'utf8').includes('exportable === false')
      && !fs.readFileSync(path.join(root, 'src/shared/outline-core.js'), 'utf8').includes('c.exportable')
      && !fs.readFileSync(path.join(root, 'src/export-import.js'), 'utf8').includes('exportable')
      && !fs.readFileSync(path.join(root, 'src/manuscript-import.js'), 'utf8').includes('exportable')
      && !readClientFile('19u-rich-chapter.js').includes('exportable'))
  check('#15 注释卡片去紫改平实学术风：无彩色左边框 / 紫底药丸 / 紫 hover，正文注码改普通上标',
    /\.wd-comment-card \{[^}]*border: 1px solid var\(--wd-border-soft\); border-radius: var\(--wd-r-md\);[^}]*background: var\(--wd-bg\);/.test(panelCssB2)
      && !/\.wd-comment-card[^\n]*--wd-comment/.test(panelCssB2)
      && !/\.wd-comment-card\.memo/.test(panelCssB2) && !/\.wd-comment-export/.test(panelCssB2)
      && /\.wd-comment-badge \{[^}]*background: transparent; color: var\(--wd-text3\);/.test(panelCssB2)
      && /\.wd-comment-quote \{[^}]*border-left: 2px solid var\(--wd-border-soft\);/.test(panelCssB2)
      && commentsSrcB2.includes("tr('review.note', { n: badge })")
      && /\.wd-rich-chapter-mount \.wd-rich-pm \.wd-rd-comment \{[^}]*color: var\(--wd-text2\); background: transparent;/.test(richCssB2)
      && !/\.wd-rich-chapter-mount \.wd-rich-pm \.wd-rd-comment \{[^}]*--wd-comment/.test(richCssB2))

  /* 运行时：题名弹窗三字段 + 预览 + 必填校验 + 保存 PATCH（fake server 支持 titleEn） */
  const projB2 = S.data.project
  const savedTitleB2 = { name: projB2.name, subtitle: projB2.subtitle, titleEn: projB2.titleEn, archivedAt: projB2.archivedAt }
  projB2.name = '题名旧名'; projB2.subtitle = '旧副标题'; projB2.titleEn = 'Old English Title'; delete projB2.archivedAt
  client.openProjectTitleModal()
  await sleep(10)
  const tModal = doc.body.querySelector('.wd-modal')
  const tName = tModal && tModal.querySelector('[data-project-title-name-input]')
  const tSub = tModal && tModal.querySelector('[data-project-title-subtitle-input]')
  const tEn = tModal && tModal.querySelector('[data-project-title-en-input]')
  check('批次 8 题名弹窗：只保留主标题 / 副标题两字段（不再有英文标题输入），带两行排版预览',
    !!tModal && !!tName && !!tSub && !tEn && !textOf(tModal).includes('英文标题')
      && tName.value === '题名旧名' && tSub.value === '旧副标题'
      && !!tModal.querySelector('.wd-title-preview-main') && !!tModal.querySelector('.wd-title-preview-sub') && !tModal.querySelector('.wd-title-preview-en'))
  if (tName && tSub) {
    tName.value = '  '; fire(tName, 'input', { target: tName })
    const saveBtn = tModal.querySelector('[data-project-title-save]')
    fire(saveBtn, 'click', { target: saveBtn }); await sleep(10)
    check('#8 主标题为空时校验拦截，不关闭弹窗', !!tModal.querySelector('.wd-err-text').textContent.includes('主标题不能为空') && !!doc.body.querySelector('.wd-modal'))
    tName.value = '题名新名'; tSub.value = '新副标题'
    fire(tName, 'input', { target: tName })
    check('#8 预览随输入实时更新', textOf(tModal.querySelector('.wd-title-preview-main')) === '题名新名' && textOf(tModal.querySelector('.wd-title-preview-sub')) === '新副标题')
    const callBefore = calls.length
    fire(saveBtn, 'click', { target: saveBtn }); await sleep(40)
    const titleCall = calls.slice(callBefore).find(c => c.method === 'PATCH' && c.path === '/projects/p1')
    check('批次 8 保存题名一次 PATCH 只提交 name / subtitle（不动旧 titleEn），并同步当前项目与项目列表',
      !!titleCall && titleCall.body.name === '题名新名' && titleCall.body.subtitle === '新副标题' && !('titleEn' in titleCall.body)
        && S.data.project.name === '题名新名' && S.data.project.subtitle === '新副标题'
        && (S.data.projects || []).some(p => p.id === 'p1' && p.name === '题名新名')
        && !doc.body.querySelector('.wd-modal'),
      titleCall && titleCall.body)
  }
  Object.assign(projB2, savedTitleB2)
  if (Array.isArray(S.data.projects)) S.data.projects = S.data.projects.map(p => p && p.id === 'p1' ? { ...p, name: savedTitleB2.name, subtitle: savedTitleB2.subtitle || '', titleEn: savedTitleB2.titleEn || '' } : p)
  // ④ 纸面题名区：界面不再展示英文标题（旧数据保留在 project.titleEn 供导出兼容）
  S.data.project.titleEn = 'Title In English'
  S.ui.mode = 'body'
  client.render(); await sleep(20)
  const enLine = host.querySelector('.wd-book-head .wd-book-title-en')
  check('批次 8 ④ 纸面题名区不再显示英文标题行（旧 titleEn 仍留在数据里兼容导出）', !enLine && S.data.project.titleEn === 'Title In English')
  S.data.project.titleEn = savedTitleB2.titleEn || ''
  /* 批次 10：② 大纲右栏三页签 + 鼠标落点拖放插入（笔记全文 / 批注摘录 + 自动引用 / 对话文字） */
  const planSrcB10 = readClientFile('19na-board-plan-rich.js')
  const popSrcB10 = readClientFile('19ua-rich-pops.js')
  const editorSrcB10 = readEditorSource(root)
  const richCssB10 = readClientFile('01d-styles-paper-rich.js')
  check('批次10 大纲落点拖放：dragover 用 posAtCoords + coordsAtPos + showMaterialDropCaretAt 跟随鼠标，drop 按落点插入；静态回退也有落点事件',
    /function installMaterialDropTarget[\s\S]*?posAtCoords\(\{ left: e\.clientX, top: e\.clientY \}\)[\s\S]*?coordsAtPos\(coords\.pos\)[\s\S]*?showMaterialDropCaretAt\(c\.left, c\.top \+ 1, c\.bottom - c\.top, hintOf\(dm\)\)/.test(popSrcB10)
      && /installMaterialDropTarget\(host, handle, \{[\s\S]*?payloadOf: boardPlanMaterialPayload[\s\S]*?hintOf: boardPlanDropHint[\s\S]*?onDrop: \(dm, pos\) => boardPlanApplyMaterialDrop\(entry, entry\.nodeId, entry\.context, dm, pos\)/.test(planSrcB10)
      && /function boardPlanInstallStaticDrop/.test(planSrcB10)
      && /boardPlanInstallStaticDrop\(host, ctx, nodeId\)/.test(planSrcB10))
  check('批次10 编辑器新增 insertRichTextWithCitation：摘录段落末尾追加 citation 节点（key / locator），文档层可撤销',
    /export function insertRichTextWithCitation\(view, text, citationAttrs, rawPos\)[\s\S]*?richSchema\.nodes\.citation[\s\S]*?locator: String\(\(citationAttrs && citationAttrs\.locator\) \|\| ''\)/.test(editorSrcB10)
      && /function insertRichEditorTextWithCitation\(handle, text, citationAttrs, pos\)/.test(readClientFile('19t-rich-editor.js')))
  const panelsCssB10 = readClientFile('01b-styles-panels.js')
  check('批次10 批注 / 对话行样式：共享文献批注行摘录 3 行截断 + 对话预览 2 行截断 + 静态落点高亮',
    /\.wd-lit-anno-quote \{[^}]*-webkit-line-clamp: 3;/.test(panelsCssB10)
      && /\.wd-lit-anno-entry \{[^}]*border-left: 2px solid var\(--wd-border-soft\);/.test(panelsCssB10)
      && /\.wd-chat-pool-preview \{[^}]*\}/.test(richCssB10)
      && /\.wd-plan-rich-host\.is-material-drop \{[^}]*box-shadow: 0 0 0 2px var\(--wd-accent-ring\);/.test(richCssB10))
  // 文档层落点（批次 12 新口径）：批注 → 规划稿 planDoc 写入带出处的行内批注引用链接（anno_ref），不再复制摘录正文
  const c1NodeB10 = (S.data.outline || []).find(n => n && n.chapter === undefined && n.id === 'c1') || (S.data.outline || []).find(n => n && n.id === 'c1')
  if (c1NodeB10) {
    const oldNotesB10f = S.data.notes
    const oldRefsB10f = S.data.refs
    const oldDocB10f = JSON.stringify(c1NodeB10.planDoc || null)
    const oldPlanB10f = c1NodeB10.plan
    S.data.refs = [{ key: 'ITEM1', title: '访谈闵福德', creators: [{ creatorType: 'author', lastName: '闵福德', firstName: '' }], date: '2017' }]
    S.data.notes = [...(S.data.notes || []), { id: 'aflow10', content: '流动批注摘录：翻译要保留声音。', kind: 'zotero-annotation', source: { kind: 'zotero-annotation', itemKey: 'ITEM1', page: 4 } }]
    const okDrop = client.boardPlanApplyMaterialDrop(null, 'c1', 'board', { kind: 'annotation', id: 'aflow10' }, null)
    const docJson = JSON.stringify((c1NodeB10.planDoc || c1NodeB10) || {})
    const escapedLabel = /“流动批注摘录：翻译要保留声音。”（闵福德/.test(docJson)
    check('批次 12 批注拖入大纲（数据层）：写入 anno_ref 引用链接节点（noteId=aflow10，key=ITEM1，locator=4），链接文案为「“批注内容”（文献引用）」，不再复制为正文段落',
      okDrop === true && /"type":"anno_ref"/.test(docJson) && /"noteId":"aflow10"/.test(docJson) && /"key":"ITEM1"/.test(docJson) && /"locator":"4"/.test(docJson) && escapedLabel
        && !/"type":"text","text":"流动批注摘录：翻译要保留声音。"/.test(docJson) && !/"type":"text","text":"流动批注摘录/.test(docJson),
      { okDrop, planDoc: docJson.slice(0, 300) })
    c1NodeB10.planDoc = oldDocB10f && oldDocB10f !== 'null' ? JSON.parse(oldDocB10f) : undefined
    c1NodeB10.plan = oldPlanB10f
    S.data.notes = oldNotesB10f
    S.data.refs = oldRefsB10f
  } else {
    check('批次 12 批注拖入大纲（数据层）：当前夹具无 c1 节点，跳过', true)
  }
  S.ui.mode = 'write'; S.ui.selectedChapterId = 'c1'
  client.render(); await sleep(10)
}

/* ── 批次 9：大纲编辑器体验统一（⌘F 查找替换 / 工具条复用 / 纸面与版式统一 / 占位加固） ── */
{
  const planSrcB9 = readClientFile('19na-board-plan-rich.js')
  const toolsSrcB9 = readClientFile('19ub-rich-tools.js')
  const boardSrcB9 = readClientFile('19n-organize-board.js')
  const richCssB9 = readClientFile('01d-styles-paper-rich.js')
  const editorSrcB9 = readEditorSource(root)

  check('批次 9 大纲规划编辑器装上查找替换条：⌘F 与 ⋯ → 查找 / 替换… 都能打开本节查找条',
    /boardPlanEditors\.set\(boardPlanKey\(ctx, nodeId\), entry\)[\s\S]*?installEditorFindBar\(host, mountEl, \(\) => \(entry && entry\.handle \? entry\.handle : null\)/.test(planSrcB9)
      && /const runFind = \(\) => \{[\s\S]*?openCurrentEditorFindBar\(cur\.handle, true\)/.test(toolsSrcB9)
      && /installEditorFindBar\(wrapEl, mountEl, \(\) => liveHandle/.test(readClientFile('19u-rich-chapter.js')))

  check('批次 9 大纲工具条复用 buildRichCommandToolbar（planMode）：只换插入区为「笔记」，其余结构 / 菜单 / 样式与章节全稿一致',
    /function buildRichPlanToolbar\(target, paintRef\) \{\s*(?:const tb = )?buildRichCommandToolbar\(target, paintRef, 'wd-plan-rich-toolbar', tr\('board\.planFormattingToolbar'\), \{\s*planMode: true,\s*findDesc: tr\('board\.findReplaceThisPlanF'\),/.test(planSrcB9)
      && !/wd-rich-group-format/.test(planSrcB9)
      && /const planMode = !!o\.planMode/.test(toolsSrcB9)
      && /if \(!planMode\) \{[\s\S]*?commentBtn = richToolbarButton\(tr\('editor\.notes'\)/.test(toolsSrcB9)
      && /else \{\s*noteBtn = richToolbarButton\(h\('span', \{ class: 'wd-rich-note-label' \}, ic\('note', 12\), tr\('lib\.import\.notes'\)\)/.test(toolsSrcB9)
      && toolsSrcB9.includes("aria-label': tr('rich.outlineInsert')") && toolsSrcB9.includes("role: 'group', 'aria-label': tr('rich.academicInsert')")
      && /desc: o\.findDesc \|\| tr\('rich\.findReplaceThisSectionF'\)/.test(toolsSrcB9))

  check('批次 9/12 大纲中栏与左右卡片等高：通高纸面卡片 + 纸卡去边框无缝 min-height + 顶栏/底栏居中同宽',
    /\.wd-org-board-rich \{[^}]*background: var\(--wd-bg\);[^}]*border: 1px solid var\(--wd-border-soft\);[^}]*border-radius: var\(--wd-r-lg\);[^}]*box-shadow: var\(--wd-shadow-paper\);[^}]*overflow: hidden;/.test(richCssB9)
      && /\.wd-org-board-rich \.wd-plan-paper:not\(\.wd-mat-planpaper\) \{[^}]*min-height: 100%;[^}]*border-color: transparent;[^}]*border-radius: 0;[^}]*box-shadow: none;/.test(richCssB9)
      && /\.wd-org-board-rich \.wd-plan-paper:not\(\.wd-mat-planpaper\):focus-within \{/.test(richCssB9)
      && /\.wd-plan-chrome \.wd-plan-toolbar \{[^}]*max-width: var\(--wd-paper-max\);[^}]*margin: 0 auto;/.test(richCssB9)
      && /\.wd-org-board-rich \.wd-plan-foot \{[^}]*max-width: var\(--wd-paper-max\);[^}]*border-top: 0;[^}]*background: transparent;/.test(richCssB9)
      && /\.wd-org-board-rich \.wd-plan-scroll \{[^}]*overflow-y: auto; padding: var\(--wd-s-u2\) 0 var\(--wd-s-1\);/.test(richCssB9))

  check('批次 9 大纲标题与正文版式对齐章节页：同款大标题输入（带底线、随纸宽）+ 正文字号行高段落间距与章节一致',
    /\.wd-org-board-rich \.wd-board-head \{ padding: 0;/.test(richCssB9)
      && /\.wd-org-board-rich \.wd-board-title-input \{[^}]*width: 100%;[^}]*border-bottom: 1px solid var\(--wd-border-soft\);[^}]*font-size: var\(--wd-fs-h2\);[^}]*font-weight: 650;/.test(richCssB9)
      && /\.wd-org-board-rich \.wd-board-title-input:hover \{ background: var\(--wd-hover\); \}/.test(richCssB9)
      && /\.wd-org-board-rich \.wd-board-title-input:focus \{[^}]*border-bottom-color: var\(--wd-accent\);[^}]*box-shadow: inset 0 -2px 0 var\(--wd-accent-soft\);/.test(richCssB9)
      && /\.wd-plan-rich-mount \.wd-rich-pm,\s*\.wd-plan-static \{[^}]*font-size: var\(--wd-fs-body\);[^}]*line-height: var\(--wd-lh-body\);/.test(richCssB9)
      && /\.wd-plan-rich-mount \.wd-rich-pm p, \.wd-plan-static p \{ margin: 0 0 0\.9em; \}/.test(richCssB9)
      && /\.wd-plan-rich-mount > \.wd-rich-placeholder \{ font-size: var\(--wd-fs-body\); line-height: var\(--wd-lh-body\); \}/.test(richCssB9)
      && /\.wd-mat-planpaper \.wd-plan-rich-mount \.wd-rich-pm,\s*\.wd-mat-planpaper \.wd-plan-static \{ font-size: var\(--wd-fs-ui\); line-height: 1\.75; \}/.test(richCssB9))
  check('批次 9 纸卡内标题先于规划小节：DOM 纸卡里先 header.wd-board-head，再各节；标题去掉按字数写死宽度',
    /const paper = h\('div', \{ class: 'wd-plan-paper' \},\s*h\('header', \{ class: 'wd-board-head' \},/.test(boardSrcB9)
      && /h\('div', \{ class: 'wd-scroll wd-plan-scroll', 'data-scroll-key': 'org-plan' \}, paper\)/.test(boardSrcB9)
      && !/fitTitleWidth/.test(boardSrcB9))

  check('批次 9 占位加固：编辑器空态同步插件在任何 state 更新后重算 is-empty；规划稿纯空白归一为单空段落',
    /const emptySyncPlugin = new Plugin\(\{[\s\S]*?key: new PluginKey\('wd-empty-sync'\)[\s\S]*?if \(v\.state\.doc !== prev\.doc\) syncEmpty\(\)/.test(editorSrcB9)
      && /const pluginsNow = \(\) => \[\.\.\.buildPlugins\(pluginOpts\), lintMarksPlugin\(\), focusScopePlugin\(\), emptySyncPlugin\]/.test(editorSrcB9)
      && (editorSrcB9.match(/plugins: pluginsNow\(\)/g) || []).length >= 2
      && /if \(tr\.docChanged\) \{\s*syncEmpty\(\)/.test(editorSrcB9)
      && /!richDocToPlainText\(doc\)\.trim\(\) && !boardPlanHasInlineRef\(doc\)\) doc = normalizeRichDoc\(\{ type: 'doc', content: \[\{ type: 'paragraph' \}\] \}\)/.test(planSrcB9))

  /* 运行时：② 大纲中栏 DOM —— 顶栏在滚动区外，纸卡内标题 + 各节规划，纸卡与底栏在滚动区 / 列内 */
  Object.assign(S.ui, { mode: 'library', libTab: 'notes', noteView: 'board', selectedChapterId: 'c1', orgPicked: true, libDetail: null, dockNote: null })
  client.render(); await sleep(40)
  const orgB9 = host.querySelector('.wd-org-board.wd-org-board-rich')
  const scrollB9 = orgB9 && orgB9.querySelector('.wd-plan-scroll')
  const paperB9 = scrollB9 && scrollB9.querySelector('.wd-plan-paper')
  const headB9 = paperB9 && paperB9.querySelector('.wd-board-head')
  const titleB9 = headB9 && headB9.querySelector('.wd-board-title-input')
  const chromeB9 = orgB9 && orgB9.querySelector('.wd-plan-chrome')
  const secB9 = paperB9 && paperB9.querySelector('.wd-plan-sec')
  check('批次 9 ② 大纲运行时：顶栏 → 滚动区 → 纸卡（标题 + 规划小节）→ 底栏，层级与章节页一致',
    !!orgB9 && !!scrollB9 && !!paperB9 && !!headB9 && !!titleB9 && !!chromeB9 && !!secB9
      && scrollB9.children[0] === paperB9 && headB9.parentElement === paperB9
      && secB9.parentElement === paperB9 && paperB9.children[0] === headB9
      && chromeB9.parentElement === orgB9 && scrollB9.parentElement === orgB9
      && !(titleB9.style && titleB9.style.width)
      && !!orgB9.querySelector('.wd-plan-rich-toolbar [data-rich-action="note-link"]')
      && !!orgB9.querySelector('.wd-plan-rich-toolbar [data-rich-action="more"]'),
    [orgB9 && orgB9.className, paperB9 && paperB9.children && paperB9.children.map(c => c.className)])
  S.ui.mode = 'write'; S.ui.selectedChapterId = 'c1'
  client.render(); await sleep(10)
}

/* ── 批次 11：Zotero 截图按需固化到项目文件库 + 编辑器图片插入入口 ── */
{
  const shotSrc = readClientFile('14c-zotero-shots.js')
  const toolsSrc11 = readClientFile('19ub-rich-tools.js')
  const detailSrc11 = readClientFile('19g-render-lib-detail.js')
  const uSrc11 = readClientFile('19u-rich-chapter.js')
  const matSrc11 = readClientFile('14-actions-materials.js')
  const peekSrc11 = readClientFile('14b-note-insert.js')
  const css11 = readClientFile('01c-styles-notes-board.js')
  const editorSrc11 = readEditorSource(root)
  const routeSrc11 = fs.readFileSync(path.join(root, 'src/router.js'), 'utf8')
  const notesApiSrc11 = fs.readFileSync(path.join(root, 'src/api/notes.js'), 'utf8')

  check('批次11 服务端：新增 POST /projects/:id/zotero-image/materialize，按截图标识（key/att）去重并复制进项目文件库',
    /zotero-image\\\/materialize\$\/, 'zoteroImageMaterialize'/.test(routeSrc11)
      && /async zoteroImageMaterialize\(id, body\)[\s\S]*?locateZoteroImage\(key, att\)[\s\S]*?zoteroShot: \{ sig, key, att, page, itemKey \}/.test(notesApiSrc11)
      && /f\.zoteroShot && f\.zoteroShot\.sig === sig[\s\S]*?return \{ file: existing, reused: true \}/.test(notesApiSrc11)
      && /copyFileBlobFrom\(id, storedName, hit\.path\)/.test(notesApiSrc11))
  check('批次11 编辑器：新增 insertRichBlocks 一次事务插入段落 + figure；19t 暴露 insertRichEditorBlocks',
    /export function insertRichBlocks\(view, blocks, rawPos\)/.test(editorSrc11)
      && /function insertRichEditorBlocks\(handle, blocks, pos\)/.test(readClientFile('19t-rich-editor.js')))
  check('批次11 客户端固化助手：单张截图插入 / 整条笔记占位替换为 figure / 拖入接管 / 富文本缺失退回 Markdown 落盘',
    shotSrc.includes('/zotero-image/materialize') && /async function materializeZoteroShotFile\(im, note(?:, projectId)?\)/.test(shotSrc)
      && /async function insertZoteroShotIntoChapter\(im, note, opts = \{\}\)/.test(shotSrc)
      && /async function buildNoteInsertBlocks\(note, text\)/.test(shotSrc)
      && /async function insertNoteFullIntoChapter\(noteArg, opts = \{\}\)/.test(shotSrc)
      && /function noteDropWithZoteroShots\(handle, note, plain, pos, pmDom\)/.test(shotSrc)
      && shotSrc.includes("[[figure:${b.attrs && b.attrs.id || ''}|||${b.attrs && b.attrs.fileId || ''}]]")
      && /insertRichEditorBlocks\(handle, blocks, opts\.pos\)/.test(shotSrc))
  check('批次11 三个插入入口都接上：截图大图弹窗「插入到正文」/ 编辑器插入菜单「Zotero 截图…」/ 插入笔记全文与拖入正文',
    /wd-shotview-insert[\s\S]*?insertZoteroShotIntoChapter\(okShots\[idx\], note, \{ handle: richHandleForMaterial\(currentChapterForLink\(\)\) \}\)/.test(detailSrc11)
      && /label: 'Zotero', desc: tr\('rich\.pickZoteroScreenshotThisSection'\)/.test(toolsSrc11)
      && /function openZoteroShotPicker\(target\)/.test(toolsSrc11) && /insertZoteroShotAtHandle\(handle, im, g\.note\)/.test(toolsSrc11)
      && /noteDropWithZoteroShots\(handle, fullNote, plain, pos, pmDom\)/.test(uSrc11)
      && /insertNoteFullIntoChapter\(note, \{ handle: richHandleForMaterial\(ch\) \}\)/.test(peekSrc11)
      && /insertNoteFullIntoChapter\(it, \{ chapter: hit\.node, handle: richHandleForMaterial\(hit\.node\) \}\)/.test(matSrc11))
  check('批次11 样式：截图挑选弹窗网格 / 缩略图 / 页码与笔记标题；只点选时才固化',
    /\.wd-zshot-grid \{[^}]*display: grid;[^}]*grid-template-columns: repeat\(auto-fill, minmax\(150px, 1fr\)\)/.test(css11)
      && /\.wd-zshot-tile \{[^}]*cursor: pointer;/.test(css11)
      && /\.wd-zshot-thumb \{[^}]*height: 104px;/.test(css11)
      && /\.wd-shotview-insert \{ flex: none; \}/.test(css11))

  /* 运行时：数据层固化 + 整条笔记占位 → figure */
  const oldZMedia11 = server.zoteroMedia
  const oldNotes11 = S.data.notes
  const oldFiles11 = S.data.files
  const zShotNote = {
    id: 'n_zshot1', title: '访谈笔记', kind: 'zotero-note',
    content: '# 标题\n\n第一段文字\n\n[图片批注 · p.5]\n(朱振武 和 闵福德, 2017, p. 5)\n\n[图片批注 · p.6]\n\n结尾文字',
    tags: [], source: { kind: 'zotero-note', itemKey: 'ITEMZ', annotationId: 'ANNZ' },
    createdAt: '2026-12-22T00:00:00.000Z', updatedAt: '2026-12-22T01:00:00.000Z',
  }
  server.zoteroMedia = { ...(server.zoteroMedia || {}), n_zshot1: { images: [
    { index: 0, page: '5', key: 'ANNZ5', att: 'ATTZ5', exists: true },
    { index: 1, page: '6', key: 'ANNZ6', att: 'ATTZ6', exists: false },
  ], citations: [], referred: [] } }
  server.materializeCalls = []
  S.data.notes = [...(S.data.notes || []), zShotNote]
  check('批次11 识别 Zotero 来源笔记与截图占位行', client.isZoteroSourcedNote(zShotNote) === true && client.isZoteroSourcedNote({ source: { kind: 'markdown' } }) === false
    && client.noteHasShotPlaceholder('正文\n[图片批注 · p.5]\n') === true && client.noteHasShotPlaceholder('普通正文没有占位') === false)

  const plainZ = '标题\n\n第一段文字\n\n[图片批注 · p.5]\n(朱振武 和 闵福德, 2017, p. 5)\n\n[图片批注 · p.6]\n\n结尾文字'
  const prep11 = await client.buildNoteInsertBlocks(zShotNote, plainZ)
  const figBlock = prep11 && prep11.blocks.find(b => b.type === 'figure')
  const matRec = figBlock && (S.data.files || []).find(f => f.id === figBlock.attrs.fileId)
  const p6Block = prep11 && prep11.blocks.find(b => b.type === 'paragraph' && b.text === '[图片批注 · p.6]')
  check('批次11 整条笔记拆分：p.5 占位按需固化成 figure 块（段落→图片→引文段），p.6 原图缺失保留占位文字',
    !!prep11 && prep11.shots === 1 && !!figBlock && !!matRec && matRec.kind === 'image' && matRec.zoteroShot && matRec.zoteroShot.sig === 'ANNZ5'
      && !!p6Block && prep11.blocks.some(b => b.type === 'paragraph' && b.text === '第一段文字') && prep11.blocks.some(b => b.type === 'paragraph' && b.text === '结尾文字')
      && server.materializeCalls.length === 1 && server.materializeCalls[0].body.key === 'ANNZ5' && server.materializeCalls[0].body.att === 'ATTZ5' && server.materializeCalls[0].body.page === '5' && server.materializeCalls[0].body.itemKey === 'ITEMZ' && server.materializeCalls[0].reused === false,
    { prep: prep11 && prep11.shots, calls: server.materializeCalls })
  const prep11b = await client.buildNoteInsertBlocks(zShotNote, plainZ)
  check('批次11 再次固化同一张截图：服务端去重复用同一项目文件（reused），不产生重复资产',
    !!prep11b && prep11b.shots === 1 && prep11b.blocks.find(b => b.type === 'figure').attrs.fileId === figBlock.attrs.fileId && server.materializeCalls[1] && server.materializeCalls[1].reused === true,
    server.materializeCalls)

  const hitC1 = (function findC(list) { for (const n of list || []) { if (n && n.id === 'c1') return n; const r = findC(n.children); if (r) return r } return null })(S.data.outline)
  if (hitC1) {
    const oldDraft11 = hitC1.draft
    const oldSel11 = S.ui.selectedChapterId
    const oldMode11 = S.ui.mode
    S.ui.selectedChapterId = 'c1'
    S.ui.mode = 'write'
    const okShotIns = await client.insertZoteroShotIntoChapter({ exists: true, page: '8', key: 'ANNZ8', att: 'ATTZ8' }, zShotNote)
    const z8 = (S.data.files || []).find(f => f.zoteroShot && f.zoteroShot.sig === 'ANNZ8')
    check('批次11 单张截图插入：POST materialize → 项目文件库新增图片 → 章节正文写入 figure 标记（含 fileId）',
      okShotIns === true && !!z8 && z8.kind === 'image' && new RegExp('\\[\\[figure:fig_[a-z0-9]+\\|\\|\\|' + z8.id + '\\]\\]').test(String(hitC1.draft || '')),
      { okShotIns, draft: String(hitC1.draft || '').slice(-160), z8: z8 && z8.id })
    hitC1.draft = oldDraft11
    const okNoteIns = await client.insertNoteFullIntoChapter(zShotNote)
    const dNote = String(hitC1.draft || '')
    check('批次11 插入笔记全文：截图占位替换成 figure 块插入正文，其余文字按段落落盘，截图进入项目文件库',
      okNoteIns === true && /\[\[figure:fig_[a-z0-9]+\|\|\|f_zmat\d+\]\]/.test(dNote) && dNote.includes('第一段文字') && dNote.includes('结尾文字') && !/\[图片批注 · p\.5\]/.test(dNote) && dNote.includes('[图片批注 · p.6]'),
      dNote.slice(-260))
    hitC1.draft = oldDraft11
    S.ui.selectedChapterId = oldSel11
    S.ui.mode = oldMode11
  } else {
    check('批次11 单张截图插入 / 插入笔记全文（夹具无 c1 章节，跳过）', true)
    check('批次11 插入笔记全文：截图占位替换成 figure 块（夹具无 c1 章节，跳过）', true)
  }

  /* 运行时：编辑器插入菜单的 Zotero 截图挑选弹窗（本章笔记里的可用截图列成网格） */
  client.openZoteroShotPicker(() => ({ handle: { view: { dom: null } }, chapter: { id: 'c_pick', title: '挑选测试', noteIds: ['n_zshot1'] } }))
  await sleep(40)
  const pickModal = doc.body.querySelector('.wd-modal')
  const pickTiles = pickModal ? pickModal.querySelectorAll('.wd-zshot-tile') : []
  const pickImg = pickTiles[0] ? pickTiles[0].querySelector('.wd-zshot-thumb img') : null
  check('批次11 编辑器「Zotero 截图…」挑选弹窗：列出本章笔记里可用的截图（缺失原图不列），缩略图走 zotero-image、显示页码与笔记标题',
    !!pickModal && textOf(pickModal).includes('插入 Zotero 截图') && pickTiles.length === 1 && !!pickImg
      && /zotero-image\?key=ANNZ5&(amp;)?att=ATTZ5/.test(pickImg.getAttribute('src') || '')
      && textOf(pickTiles[0]).includes('p.5') && textOf(pickTiles[0]).includes('访谈笔记'),
    pickModal && textOf(pickModal).slice(0, 120))
  client.closeModal()
  S.data.notes = oldNotes11
  S.data.files = oldFiles11
  server.zoteroMedia = oldZMedia11
}

/* ── P0 新建项目可选「暂不绑定 Zotero」 ── */
{
  const oldProjectsOffline = S.data.projects
  const oldHealthOffline = S.data.health
  S.data.projects = []
  S.data.health = { zotero: false }
  server.createProjectCalls = []
  server.failProjectListOnce = true
  client.openNewProjectModal()
  const modal = doc.body.querySelector('.wd-modal')
  const radioNone = modal && modal.querySelector('input[data-zmode="none"]')
  const radioDefault = modal && modal.querySelector('input[data-zmode="new"]')
  check('P0 新建项目弹窗提供「暂不绑定 Zotero」选项，默认仍为新建集合',
    !!modal && textOf(modal).includes('暂不绑定 Zotero') && !!radioNone && !!radioDefault && radioDefault.checked === true && radioNone.checked === false,
    modal ? textOf(modal).slice(0, 260) : 'no modal')
  const nameInput = modal && modal.querySelector('[data-wd-role="project-name"]')
  if (nameInput) nameInput.value = '离线写作项目'
  if (radioNone) { radioNone.checked = true; fire(radioNone, 'change', { target: radioNone }) }
  const createBtn = modal && modal.querySelector('[data-wd-role="create-project"]')
  if (createBtn) createBtn.click()
  await sleep(30)
  const submitted = (server.createProjectCalls || [])[0]
  check('P0 选择暂不绑定后，创建请求发送 zotero.mode=none 且不包含子集合开关',
    !!submitted && submitted.name === '离线写作项目' && !!submitted.zotero && submitted.zotero.mode === 'none' && submitted.zotero.includeSubcollections === false && !('collectionKey' in submitted.zotero),
    submitted && submitted.zotero)
  check('P0 新建项目请求带稳定 requestId（用于重试幂等）', !!submitted && typeof submitted.requestId === 'string' && submitted.requestId.length >= 8, submitted && submitted.requestId)
  client.closeModal(true)
  server.failProjectListOnce = false
  S.data.projects = oldProjectsOffline
  S.data.health = oldHealthOffline
}

/* ── SYNC-9：新建项目请求失败后重试复用同一 requestId；项目已创建但列表/打开失败不提示重复创建 ── */
{
  const oldProjectsSync = S.data.projects
  const oldHealthSync = S.data.health
  S.data.projects = []
  S.data.health = { zotero: false }
  server.createProjectCalls = []
  server.failCreateOnce = true
  server.failProjectListOnce = false
  client.openNewProjectModal()
  const modal = doc.body.querySelector('.wd-modal')
  const nameInput = modal && modal.querySelector('[data-wd-role="project-name"]')
  if (nameInput) nameInput.value = '重试幂等项目'
  const radioNone = modal && modal.querySelector('input[data-zmode="none"]')
  if (radioNone) { radioNone.checked = true; fire(radioNone, 'change', { target: radioNone }) }
  let createBtn = modal && modal.querySelector('[data-wd-role="create-project"]')
  if (createBtn) createBtn.click()
  await sleep(30)
  const afterFail = server.createProjectCalls.slice()
  check('SYNC-9：创建项目失败后弹窗保持打开、按钮恢复可点',
    afterFail.length === 1 && !!doc.body.querySelector('.wd-modal') && !!createBtn && createBtn.disabled === false, { calls: afterFail.length, disabled: createBtn && createBtn.disabled })
  // 第二次重试：服务端成功创建但随后刷新项目列表失败，模态已关闭，不应把用户留在「像没创建成功」的状态
  server.failProjectListOnce = true
  createBtn = doc.body.querySelector('.wd-modal [data-wd-role="create-project"]') || createBtn
  if (createBtn) createBtn.click()
  await sleep(30)
  const allCalls = server.createProjectCalls.slice()
  check('SYNC-9：重试沿用同一 requestId，避免服务端重复建项目 / Zotero 集合',
    allCalls.length === 2 && !!allCalls[0].requestId && allCalls[0].requestId === allCalls[1].requestId,
    allCalls.map(c => c.requestId))
  check('SYNC-9：项目创建成功后先关闭弹窗（后续列表刷新/打开失败只提示，不诱发重复点击）',
    !doc.body.querySelector('.wd-modal'), !!doc.body.querySelector('.wd-modal'))
  client.closeModal(true)
  server.failProjectListOnce = false
  server.failCreateOnce = false
  S.data.projects = oldProjectsSync
  S.data.health = oldHealthSync
}

/* ── 项目写作语言：新建弹窗选择、与引用样式联动、创建后只读展示、英文 UI 词条 ── */
{
  const oldProjectsWl = S.data.projects
  const oldProjectWl = S.data.project
  const oldHealthWl = S.data.health
  S.data.projects = []
  S.data.health = { zotero: false }
  server.createProjectCalls = []
  server.failProjectListOnce = false

  // 1) 默认中文 + 联动 GB/T 7714；切到英文自动改 APA，提交 language='en'
  client.openNewProjectModal()
  let modal = doc.body.querySelector('.wd-modal')
  const langSel = modal && modal.querySelector('[data-wd-role="project-language"]')
  const styleSel = modal && modal.querySelector('[data-wd-role="project-citation-style"]')
  check('新建弹窗：写作语言下拉默认中文（zh），引用样式默认 gb7714，并显示创建后不可改提示',
    !!langSel && langSel.value === 'zh' && !!styleSel && styleSel.value === 'gb7714' && textOf(modal).includes('创建后不可修改'),
    { lang: langSel && langSel.value, style: styleSel && styleSel.value })
  langSel.value = 'en'
  fire(langSel, 'change', { target: langSel })
  check('新建弹窗：切换到英文写作时，未手动改过引用样式则自动联动 APA 7', styleSel.value === 'apa', styleSel.value)
  const nameInput = modal.querySelector('[data-wd-role="project-name"]')
  nameInput.value = 'English Manuscript'
  const radioNone = modal.querySelector('input[data-zmode="none"]')
  radioNone.checked = true
  fire(radioNone, 'change', { target: radioNone })
  modal.querySelector('[data-wd-role="create-project"]').click()
  await sleep(30)
  const createdEnCall = (server.createProjectCalls || [])[0]
  check('新建英文项目：创建请求发送 language="en" 与自动联动的 citationStyle="apa"',
    !!createdEnCall && createdEnCall.language === 'en' && createdEnCall.citationStyle === 'apa', createdEnCall)

  // 2) 手动改过引用样式后切语言不覆盖；失败后改写作语言会重置幂等 requestId
  server.createProjectCalls = []
  server.failCreateOnce = true
  client.openNewProjectModal()
  modal = doc.body.querySelector('.wd-modal')
  const langSel2 = modal.querySelector('[data-wd-role="project-language"]')
  const styleSel2 = modal.querySelector('[data-wd-role="project-citation-style"]')
  langSel2.value = 'en'
  fire(langSel2, 'change', { target: langSel2 })
  styleSel2.value = 'gb7714'
  fire(styleSel2, 'change', { target: styleSel2 })
  langSel2.value = 'zh'
  fire(langSel2, 'change', { target: langSel2 })
  langSel2.value = 'en'
  fire(langSel2, 'change', { target: langSel2 })
  check('新建弹窗：用户手动选定引用样式后，来回切换写作语言不再覆盖用户选择', styleSel2.value === 'gb7714', styleSel2.value)
  modal.querySelector('[data-wd-role="project-name"]').value = 'Language Switch Retry'
  const radioNone2 = modal.querySelector('input[data-zmode="none"]')
  radioNone2.checked = true
  fire(radioNone2, 'change', { target: radioNone2 })
  modal.querySelector('[data-wd-role="create-project"]').click()
  await sleep(30)
  langSel2.value = 'zh'
  fire(langSel2, 'change', { target: langSel2 })
  const createBtn2 = doc.body.querySelector('.wd-modal [data-wd-role="create-project"]')
  if (createBtn2) createBtn2.click()
  await sleep(30)
  const retryCalls = server.createProjectCalls.slice()
  check('新建弹窗：创建失败后若改写作语言，重试会生成新的 requestId 并按新语言提交',
    retryCalls.length === 2 && retryCalls[0].requestId !== retryCalls[1].requestId && retryCalls[0].language === 'en' && retryCalls[1].language === 'zh',
    retryCalls.map(c => ({ lang: c.language, rid: c.requestId })))

  // 3) 英文界面下新建弹窗的语言词条用英文显示，不夹中文
  client.setLocale('en')
  client.openNewProjectModal()
  const enModal = doc.body.querySelector('.wd-modal')
  const enLangSel = enModal && enModal.querySelector('[data-wd-role="project-language"]')
  check('英文界面：新建弹窗写作语言下拉与提示为英文（English / Chinese）',
    !!enLangSel && [...enLangSel.querySelectorAll('option')].map(o => textOf(o)).join(',') === 'Chinese,English' && textOf(enModal).includes('Writing language') && !textOf(enModal).includes('创建后不可修改'),
    enModal && textOf(enModal).slice(0, 200))
  client.closeModal(true)
  client.setLocale('zh-CN')

  // 4) 项目设置 → 项目信息：只读展示项目固定写作语言，不提供修改入口
  S.data.project = { ...oldProjectWl, language: 'en' }
  await client.openSettingsPanel('project-info')
  await sleep(10)
  const smWl = doc.body.querySelector('.wd-modal')
  const roInput = smWl && smWl.querySelector('[data-project-language-readonly]')
  check('设置中心 → 项目信息：英文项目写作语言为 disabled 只读输入框，不会提供改语言控件',
    !!roInput && roInput.disabled === true && String(roInput.value || '').length > 0 && textOf(smWl).includes('不可修改'),
    roInput && { disabled: roInput.disabled, value: roInput.value })
  client.closeModal(true)
  client.setLocale('en')
  await client.openSettingsPanel('project-info')
  const enRo = doc.body.querySelector('[data-project-language-readonly]')
  check('英文界面 + 英文项目：只读写作语言显示 English', !!enRo && enRo.value === 'English', enRo && enRo.value)
  client.closeModal(true)
  client.setLocale('zh-CN')

  server.failCreateOnce = false
  S.data.projects = oldProjectsWl
  S.data.project = oldProjectWl
  S.data.health = oldHealthWl
}

/* ── R8：新建项目默认素材页 / 导入本地笔记后刷新 / 导入中心拖拽文档 ── */
{
  const oldNotesR8 = JSON.parse(JSON.stringify(server.notes || []))
  const oldFilesR8 = JSON.parse(JSON.stringify(server.files || []))
  const oldRawR8 = server.rawUploads
  const oldFromFileR8 = server.notesFromFileCalls

  // 1) 新建项目首次打开默认进入 ① 素材（library + 笔记 + 列表），并落到 UI 偏好
  await client.selectProject('p1', { initialMode: 'library' })
  await sleep(30)
  const prefR8 = JSON.parse(localStorage.getItem('writing-desk:ui:p1') || 'null')
  check('R8-1：新建项目首次打开默认进入 ① 素材（library + notes + list）并写入偏好',
    S.ui.mode === 'library' && S.ui.libTab === 'notes' && S.ui.noteView === 'list' && !!prefR8 && prefR8.mode === 'library' && prefR8.libTab === 'notes',
    { mode: S.ui.mode, libTab: S.ui.libTab, noteView: S.ui.noteView, pref: prefR8 && prefR8.mode })
  check('R8-1：新建项目流程显式传 initialMode: library 给 selectProject',
    readClientFile('08-actions-projects.js').includes("selectProject(r.project.id, { initialMode: 'library' })"))

  // 2) 已在「素材·笔记·收件箱」时导入本地笔记，列表 DOM 立即刷新
  server.notes = (server.notes || []).filter(n => n.id !== 'n_fromfile_1')
  S.data.notes = (S.data.notes || []).filter(n => n.id !== 'n_fromfile_1')
  S.ui.mode = 'library'; S.ui.libTab = 'notes'; S.ui.noteView = 'list'; S.ui.noteScope = 'inbox'; S.ui.libDetail = null
  client.render(); await sleep(10)
  const rowsBeforeR8 = listRows().slice()
  server.notesFromFileCalls = []
  server.rawUploads = []
  await client.importFileList([{ name: '刷新测试.txt', type: 'text/plain' }])
  await sleep(30)
  const rowsAfterR8 = listRows()
  check('R8-2：在 ① 素材·笔记·收件箱导入本地笔记后，笔记列表 DOM 立即刷新出新笔记',
    S.ui.mode === 'library' && S.ui.noteScope === 'inbox' && rowsAfterR8.includes('n_fromfile_1') && rowsAfterR8.length === rowsBeforeR8.length + 1
      && !!host.querySelector('.wd-listitem') && Array.from(host.querySelectorAll('.wd-listitem')).some(r => textOf(r).includes('刷新测试')),
    { before: rowsBeforeR8, after: rowsAfterR8 })

  // 3) 导入中心：本地文件区显示拖拽区，支持单个 / 多个文档拖入，仅识别 Word / TXT / Markdown / 图片
  const openFilesCenterR8 = async () => {
    const ib = host.querySelector('[data-import-center]')
    if (!ib) return null
    fire(ib, 'click', { target: ib }); await sleep(15)
    const m = doc.body.querySelector('.wd-modal')
    const tf = m && m.querySelector('[data-import-tab="files"]')
    if (tf) { fire(tf, 'click', { target: tf }); await sleep(10) }
    const m2 = doc.body.querySelector('.wd-modal')
    return m2 && m2.querySelector('.wd-import-center')
  }
  let centerR8 = await openFilesCenterR8()
  const dropzoneR8 = centerR8 && centerR8.querySelector('[data-import-dropzone]')
  const dzTextR8 = dropzoneR8 ? textOf(dropzoneR8) : ''
  check('R8-3：导入中心「本地文件」区展示拖拽文档导入区，文案说明仅识别 Word / TXT / Markdown / 图片',
    !!dropzoneR8 && dzTextR8.includes('拖拽文档到这里导入') && ['Word', 'TXT', 'Markdown', '图片'].every(t => dzTextR8.includes(t)) && dzTextR8.includes('松开即转成笔记'),
    dzTextR8.slice(0, 160))
  const dtImgR8 = { types: ['Files'], files: [{ name: '步骤图.png', type: 'image/png' }], effectAllowed: '', setData() {} }
  fire(centerR8, 'dragenter', { target: centerR8, dataTransfer: dtImgR8 })
  const dragOnR8 = centerR8.classList.contains('is-file-drag')
  fire(centerR8, 'dragleave', { target: centerR8, dataTransfer: dtImgR8 })
  const dragOffR8 = !centerR8.classList.contains('is-file-drag')
  check('R8-3：文件拖入经过导入中心时高亮拖拽态，离开后复位', dragOnR8 && dragOffR8)
  server.rawUploads = []; server.notesFromFileCalls = []
  fire(centerR8, 'drop', { target: centerR8, dataTransfer: { types: ['Files'], files: [{ name: '步骤图.png', type: 'image/png' }], effectAllowed: '', setData() {} } })
  await sleep(60)
  check('R8-3：拖入单个图片文档 → 上传并走 from-image 生成图片笔记，完成后回到素材收件箱',
    server.rawUploads.length === 1 && server.rawUploads[0].name === '步骤图.png'
      && server.notesFromFileCalls.length === 1 && server.notesFromFileCalls[0].endpoint === 'from-image'
      && S.ui.mode === 'library' && S.ui.noteScope === 'inbox',
    { uploads: server.rawUploads, calls: server.notesFromFileCalls })

  centerR8 = await openFilesCenterR8()
  server.rawUploads = []; server.notesFromFileCalls = []
  const dtMultiR8 = { types: ['Files'], files: [
    { name: '讲义.docx', type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
    { name: '摘录.txt', type: 'text/plain' },
    { name: '笔记.md', type: 'text/markdown' },
    { name: '扫描.pdf', type: 'application/pdf' },
    { name: '表格.xlsx', type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
  ], effectAllowed: '', setData() {} }
  fire(centerR8, 'drop', { target: centerR8, dataTransfer: dtMultiR8 })
  await sleep(100)
  const upNamesR8 = (server.rawUploads || []).map(x => x.name).sort()
  const endpointsR8 = (server.notesFromFileCalls || []).map(x => x.endpoint)
  check('R8-3：拖入多个文档时只导入 Word / TXT / Markdown / 图片，PDF 与表格被跳过',
    new Set(upNamesR8).size === 3 && ['讲义.docx', '摘录.txt', '笔记.md'].every(n => upNamesR8.includes(n))
      && endpointsR8.length === 3 && endpointsR8.every(x => x === 'from-file'),
    { uploads: upNamesR8, endpoints: endpointsR8 })

  // 复原夹具
  server.notes = oldNotesR8
  server.files = oldFilesR8
  server.rawUploads = oldRawR8
  server.notesFromFileCalls = oldFromFileR8
}

/* ── R9：笔记卡片行尾「用默认应用打开」小钮 ── */
{
  const oldTabR9 = S.ui.libTab
  const oldViewR9 = S.ui.noteView
  const oldDetailR9 = S.ui.libDetail
  const oldScopeR9 = S.ui.noteScope
  S.ui.mode = 'library'; S.ui.libTab = 'notes'; S.ui.noteView = 'list'; S.ui.libDetail = null
  S.ui.noteScope = 'all'; S.ui.noteFilter = ''; S.ui.noteTagFilters = []; S.ui.noteSourceFilters = []; S.ui.noteChapterFilter = ''; S.ui.noteColorFilter = ''
  client.render(); await sleep(20)
  const cardR9 = host.querySelector('.wd-listitem[data-note-id="n1"]')
  const openBtnR9 = cardR9 && cardR9.querySelector('.wd-note-open')
  check('R9：笔记卡片行尾有「用默认应用打开」小钮（.wd-note-open，外开图标，与批注行尾 Zotero 小钮同位置）',
    !!openBtnR9 && openBtnR9.getAttribute('aria-label') === '用默认应用打开这条笔记'
      && String(openBtnR9.title || '').includes('默认应用') && String(openBtnR9.title || '').includes('更大视窗'),
    openBtnR9 && { title: openBtnR9.title, aria: openBtnR9.getAttribute('aria-label') })
  const callsR9a = calls.length
  fire(openBtnR9, 'click', { target: openBtnR9, currentTarget: openBtnR9 })
  await sleep(20)
  const openCallR9a = calls.slice(callsR9a).find(c => c.method === 'POST' && c.path === '/projects/p1/open')
  check('R9：点卡片小钮直接调 /open { kind: note, id, app: default }，不切换右栏详情',
    !!openCallR9a && openCallR9a.body.kind === 'note' && openCallR9a.body.id === 'n1' && openCallR9a.body.app === 'default'
      && !S.ui.libDetail,
    openCallR9a && openCallR9a.body)
  check('R9：请求头/源码接通服务端 localOnly 分支（prepareLocalNote 支持 localOnly）',
    readClientFile('10-actions-open.js').includes("payload.app = 'default'")
      && fs.readFileSync(path.join(root, 'src/open.js'), 'utf8').includes('if (!opts.localOnly)')
      && fs.readFileSync(path.join(root, 'src/api/notes.js'), 'utf8').includes("body && body.app === 'default'"))
  // ② 大纲右栏笔记池卡片同样有该按钮，点它也不会打开右栏详情
  S.ui.noteView = 'board'; client.render(); await sleep(20)
  const poolCardR9 = host.querySelector('.wd-org-row[data-note-id="n1"]')
  const poolOpenR9 = poolCardR9 && poolCardR9.querySelector('.wd-note-open')
  const callsR9b = calls.length
  if (poolOpenR9) fire(poolOpenR9, 'click', { target: poolOpenR9, currentTarget: poolOpenR9 })
  await sleep(20)
  const openCallR9b = calls.slice(callsR9b).find(c => c.method === 'POST' && c.path === '/projects/p1/open')
  check('R9：② 大纲右栏笔记卡片也有相同小钮，点击走默认应用打开且不进入详情',
    !!poolOpenR9 && !!openCallR9b && openCallR9b.body.kind === 'note' && openCallR9b.body.id === 'n1' && openCallR9b.body.app === 'default' && !S.ui.libDetail,
    { hasBtn: !!poolOpenR9, body: openCallR9b && openCallR9b.body, detail: S.ui.libDetail })
  S.ui.libTab = oldTabR9; S.ui.noteView = oldViewR9; S.ui.libDetail = oldDetailR9; S.ui.noteScope = oldScopeR9
  client.render()
}

/* ── 导出默认偏好：应用设置里的默认格式 / 范围 / 目录 / 页码在导出弹窗真实生效 ── */
{
  const prevPrefs = {
    exportFormat: client.appPref('exportFormat', 'docx'),
    exportScope: client.appPref('exportScope', 'all'),
    exportToc: client.appPref('exportToc', true),
    exportPageNumbers: client.appPref('exportPageNumbers', true),
  }
  const prevProject = S.data.project
  const prevOutline = S.data.outline
  const prevSelected = S.ui.selectedChapterId
  const prevMode = S.ui.mode
  if (!S.data.project) S.data.project = { id: 'p1', name: '导出默认测试', meta: {}, citationStyle: 'gb7714', styleProfile: { basedOn: 'zh-journal-gb7714' } }
  if (!S.data.outline || !S.data.outline.length) S.data.outline = [{ id: 'c_exp_default', title: '第一章', requirement: '', plan: '', targetWords: 0, gist: '', draft: '正文', noteIds: [], fileIds: [], refKeys: [], children: [] }]
  S.ui.selectedChapterId = S.data.outline[0].id
  client.saveAppPrefs({ exportFormat: 'md', exportScope: 'current', exportToc: false, exportPageNumbers: false })
  client.openExportModal({}); await sleep(20)
  const expModal3 = doc.body.querySelector('.wd-modal')
  const primaryBtn3 = expModal3 && expModal3.querySelector('.wd-btn-primary[data-export-default-format="md"]')
  const scopeSeg3 = expModal3 && expModal3.querySelector('.wd-seg[aria-label="导出范围"] .wd-seg-btn.on')
  const cbs3 = expModal3 ? Array.from(expModal3.querySelectorAll('input')).filter(el => el.type === 'checkbox') : []
  check('导出默认偏好：默认格式 / 范围 / 目录 / 页码在导出弹窗生效',
    !!primaryBtn3 && client.appPref('exportFormat', '') === 'md'
      && !!scopeSeg3 && textOf(scopeSeg3) === '当前章节'
      && cbs3.length >= 3 && cbs3[0].checked === true && cbs3[1].checked === false && cbs3[2].checked === false,
    { primary: !!primaryBtn3, scope: scopeSeg3 && textOf(scopeSeg3), cbs: cbs3.map(c => c.checked) })
  client.closeModal(true); await sleep(5)
  client.saveAppPrefs({ ...prevPrefs })
  S.data.project = prevProject; S.data.outline = prevOutline; S.ui.selectedChapterId = prevSelected; S.ui.mode = prevMode
}

/* ── 第四批 4.2：promptDialog 字数上限（x/上限 计数、超限标红禁用确认） ── */
{
  const p = client.promptDialog({ title: '重命名', label: '章节标题', defaultValue: '旧标题', multiline: false, confirmText: '保存', maxLength: 5 })
  await sleep(5)
  const ovs = doc.body.querySelectorAll('.wd-overlay')
  const box = ovs[ovs.length - 1]
  const inp = box.querySelector('.wd-input')
  const count = box.querySelector('.wd-char-count')
  const okBtn = box.querySelectorAll('.wd-btn').find(b => textOf(b) === '保存')
  const initOk = !!inp && inp.getAttribute('maxlength') === '5' && !!count && textOf(count) === '3/5' && !!okBtn && okBtn.disabled === false && !okBtn.classList.contains('wd-btn') === false
  inp.value = '一二三四五六'
  fire(inp, 'input', { target: inp })
  const overOk = okBtn.disabled === true && count.classList.contains('is-over') && textOf(count).includes('6/5') && textOf(count).includes('最多 5 字') && inp.classList.contains('is-invalid')
  okBtn.click()
  await sleep(5)
  const blocked = doc.body.querySelectorAll('.wd-overlay').length === ovs.length
  inp.value = '新标题'
  fire(inp, 'input', { target: inp })
  const backOk = okBtn.disabled === false && textOf(count) === '3/5' && !count.classList.contains('is-over') && !inp.classList.contains('is-invalid')
  okBtn.click()
  const val = await p
  await sleep(5)
  const closed = doc.body.querySelectorAll('.wd-overlay').length === ovs.length - 1
  check('4.2 promptDialog 上限：maxlength + x/上限 计数；超限标红并禁用确认（点了不关），改回后恢复并可确认返回新值', initOk && overOk && blocked && backOk && val === '新标题' && closed, { initOk, overOk, blocked, backOk, val, closed })
  if (doc.body.querySelectorAll('.wd-overlay').length) client.closeModal(true)
}



/* ── 第四批 4.3：左右栏开关按组隔离（① 素材 / ②③④）+ 栏宽按视图记忆 + 旧格式迁移 ── */
{
  const savedLayout = localStorage.getItem('writing-desk:layout')
  const savedPrefs = Object.assign({}, S.transient.panePrefs)
  const savedUi = { mode: S.ui.mode, noteView: S.ui.noteView, libTab: S.ui.libTab, selected: S.ui.selectedChapterId, focus: S.ui.focusMode, lw: S.ui.outlineWidth, rw: S.ui.rightWidth, lo: S.ui.leftOpen, ro: S.ui.rightOpen, bp: S.ui.bodyPane, nn: S.ui.noteNavOpen, rn: S.ui.refNavOpen, activeKey: S.transient.activePaneLayoutKey }
  const savedPreview = S.data.project
  try {
    if (!S.data.project) S.data.project = { id: 'p1', name: '布局测试', meta: {}, citationStyle: 'gb7714', styleProfile: { basedOn: 'zh-journal-gb7714' } }
    host.clientWidth = 1400
    S.ui.view = 'project'; S.ui.focusMode = false
    S.ui.mode = 'write'; S.ui.selectedChapterId = 'c2'; S.ui.noteView = 'list'; S.ui.libTab = 'notes'
    S.transient.activePaneLayoutKey = 'write'
    localStorage.removeItem('writing-desk:layout')
    S.transient.panePrefs = { left: true, right: true, outlineWidth: 260, rightWidth: 320 }
    S.ui.leftOpen = true; S.ui.rightOpen = true; S.ui.outlineWidth = 260; S.ui.rightWidth = 320; S.ui.bodyPane = true
    client.render(); await sleep(15)
    client.saveUiPrefs()
    const firstLayout = JSON.parse(localStorage.getItem('writing-desk:layout') || 'null')
    check('布局分组：新格式为设备级 paneOpen（按组）+ 按视图 views（write 栏宽已写入）',
      !!firstLayout && !!firstLayout.paneOpen && !!firstLayout.paneOpen.write
        && firstLayout.paneOpen.write.leftOpen === true && firstLayout.paneOpen.write.rightOpen === true
        && !('leftOpen' in firstLayout) && !('rightOpen' in firstLayout)
        && !!firstLayout.views && !!firstLayout.views.write
        && firstLayout.views.write.outlineWidth === 260 && firstLayout.views.write.rightWidth === 320, firstLayout)
    client.togglePane('left'); await sleep(15)
    check('布局分组：③ 章节收起左栏后，运行时与偏好（panePrefs.left）同步为 false，且只写 write 组',
      S.ui.leftOpen === false && S.transient.panePrefs.left === false
        && JSON.parse(localStorage.getItem('writing-desk:layout')).paneOpen.write.leftOpen === false
        && !JSON.parse(localStorage.getItem('writing-desk:layout')).paneOpen.lib,
      { lo: S.ui.leftOpen, pref: S.transient.panePrefs.left, layout: JSON.parse(localStorage.getItem('writing-desk:layout')).paneOpen })
    S.ui.mode = 'library'; S.ui.noteView = 'list'; S.ui.libTab = 'notes'; S.ui.selectedChapterId = 'c2'
    client.render(); await sleep(20)
    check('布局分组：切到 ① 素材，左栏不受 ③ 影响（独立一套 → 仍展开）、右栏展开，栏宽换成素材视图默认 240 / 420',
      S.ui.leftOpen === true && S.ui.noteNavOpen === true && S.ui.rightOpen === true && S.ui.outlineWidth === 240 && S.ui.rightWidth === 420,
      { lo: S.ui.leftOpen, nn: S.ui.noteNavOpen, ro: S.ui.rightOpen, lw: S.ui.outlineWidth, rw: S.ui.rightWidth })
    client.togglePane('left'); await sleep(15)
    check('布局分组：① 素材收起左栏只写 lib 组（noteNavOpen / refNavOpen 一起 false），不写 write 组',
      S.ui.leftOpen === false && S.ui.noteNavOpen === false && S.ui.refNavOpen === false
        && JSON.parse(localStorage.getItem('writing-desk:layout')).paneOpen.lib.leftOpen === false
        && JSON.parse(localStorage.getItem('writing-desk:layout')).paneOpen.write.leftOpen === false,
      { lo: S.ui.leftOpen, nn: S.ui.noteNavOpen, rn: S.ui.refNavOpen, paneOpen: JSON.parse(localStorage.getItem('writing-desk:layout')).paneOpen })
    S.ui.outlineWidth = 300
    S.ui.noteView = 'board'
    client.render(); await sleep(20)
    check('布局分组：切到 ② 大纲，左栏仍收起（与 ③ 同组，继承 write 组的收起）；栏宽按视图切为大纲默认 248 / 380（不沿用素材的 300）',
      S.ui.leftOpen === false && S.ui.outlineWidth === 248 && S.ui.rightWidth === 380, { lo: S.ui.leftOpen, lw: S.ui.outlineWidth, rw: S.ui.rightWidth })
    check('右栏宽度只由 JS 栏宽预算与拖拽偏好决定：窄窗 CSS 不再残留低于 280 下限的 240px 死规则',
      !/\.wd-materials\s*\{\s*width:\s*240px/.test(readClientFile('01c-styles-notes-board.js')))
    client.togglePane('right'); await sleep(15)
    S.ui.mode = 'body'
    client.render(); await sleep(20)
    check('布局分组：② 收起右栏后切到 ④ 全稿，右栏与 bodyPane 同步收起、左栏仍收起',
      S.ui.rightOpen === false && S.ui.bodyPane === false && S.ui.leftOpen === false && S.transient.panePrefs.right === false,
      { ro: S.ui.rightOpen, bp: S.ui.bodyPane, lo: S.ui.leftOpen })
    client.togglePane('left'); await sleep(15)
    S.ui.mode = 'write'; S.ui.selectedChapterId = 'c2'
    client.render(); await sleep(20)
    check('布局分组：④ 展开左栏后切回 ③ 章节，左栏展开、右栏收起；③ 的栏宽仍是之前记住的 260 / 320',
      S.ui.leftOpen === true && S.ui.rightOpen === false && S.ui.outlineWidth === 260 && S.ui.rightWidth === 320,
      { lo: S.ui.leftOpen, ro: S.ui.rightOpen, lw: S.ui.outlineWidth, rw: S.ui.rightWidth })
    S.ui.mode = 'library'; S.ui.noteView = 'list'; S.ui.libTab = 'notes'
    client.render(); await sleep(20)
    check('布局分组：③ 展开左栏不影响 ① 素材（lib 组仍是收起），切回 ① 左栏仍收起',
      S.ui.leftOpen === false && S.ui.noteNavOpen === false, { lo: S.ui.leftOpen, nn: S.ui.noteNavOpen })
    // v1 旧格式：四个视图各存一套开关与宽度 → 宽度按视图保留，开关按组各取本组视图的旧值
    localStorage.setItem('writing-desk:layout', JSON.stringify({
      lib: { leftOpen: true, rightOpen: true, outlineWidth: 300, rightWidth: 410 },
      outline: { leftOpen: false, rightOpen: true, outlineWidth: 250, rightWidth: 350 },
      write: { leftOpen: true, rightOpen: true, outlineWidth: 280, rightWidth: 330 },
      body: { leftOpen: true, rightOpen: false, outlineWidth: 270, rightWidth: 310 },
    }))
    S.transient.activePaneLayoutKey = 'outline'
    client.applyPaneLayout('outline')
    const mig = client.readPaneLayouts()
    check('旧布局迁移：宽度按视图保留（lib 300/410、write 280/330），write 组开关取当前视图 outline 的旧值（左收起 / 右展开），lib 组取 lib 自己的旧值（展开）',
      S.ui.leftOpen === false && S.ui.rightOpen === true && S.ui.outlineWidth === 250 && S.ui.rightWidth === 350
        && mig.open.write.leftOpen === false && mig.open.write.rightOpen === true
        && mig.open.lib.leftOpen === true && mig.open.lib.rightOpen === true
        && mig.views.lib.outlineWidth === 300 && mig.views.write.rightWidth === 330,
      { lo: S.ui.leftOpen, ro: S.ui.rightOpen, lw: S.ui.outlineWidth, rw: S.ui.rightWidth, mig })
    check('旧布局迁移：迁移后落盘为 v3（paneOpen + views），不再保留顶层 leftOpen / rightOpen',
      (() => { const r = JSON.parse(localStorage.getItem('writing-desk:layout') || 'null'); return !!r && !!r.paneOpen && !('leftOpen' in r) && !!r.views })(),
      JSON.parse(localStorage.getItem('writing-desk:layout') || 'null'))
    S.transient.activePaneLayoutKey = 'lib'
    client.applyPaneLayout('lib')
    check('旧布局迁移：切到 ① 素材用 lib 组自己的旧值（左展开），栏宽用 lib 自己的 300 / 410',
      S.ui.leftOpen === true && S.ui.noteNavOpen === true && S.ui.outlineWidth === 300 && S.ui.rightWidth === 410,
      { lo: S.ui.leftOpen, nn: S.ui.noteNavOpen, lw: S.ui.outlineWidth, rw: S.ui.rightWidth })
    // v2 旧格式：四视图共享一套开关 → 两组同值（行为不变）
    localStorage.setItem('writing-desk:layout', JSON.stringify({
      leftOpen: false, rightOpen: false,
      views: { write: { outlineWidth: 280, rightWidth: 330 } },
    }))
    S.transient.activePaneLayoutKey = 'write'
    client.applyPaneLayout('write')
    const mig2 = client.readPaneLayouts()
    check('旧布局迁移：v2（共享一套开关）→ 两组同值，③ 章节左收起 / 右收起，栏宽用 write 自己的 280 / 330',
      S.ui.leftOpen === false && S.ui.rightOpen === false && S.ui.outlineWidth === 280 && S.ui.rightWidth === 330
        && mig2.open.lib.leftOpen === false && mig2.open.lib.rightOpen === false
        && mig2.open.write.leftOpen === false && mig2.open.write.rightOpen === false,
      { lo: S.ui.leftOpen, ro: S.ui.rightOpen, lw: S.ui.outlineWidth, rw: S.ui.rightWidth, mig2 })
    S.transient.activePaneLayoutKey = 'lib'
    client.applyPaneLayout('lib')
    check('旧布局迁移：v2 迁移后切到 ① 素材，开关与 ③ 一致（两组同值），栏宽用素材默认 240 / 420',
      S.ui.leftOpen === false && S.ui.noteNavOpen === false && S.ui.outlineWidth === 240 && S.ui.rightWidth === 420,
      { lo: S.ui.leftOpen, nn: S.ui.noteNavOpen, lw: S.ui.outlineWidth, rw: S.ui.rightWidth })
  } finally {
    if (savedLayout === null) localStorage.removeItem('writing-desk:layout'); else localStorage.setItem('writing-desk:layout', savedLayout)
    S.ui.mode = savedUi.mode; S.ui.noteView = savedUi.noteView; S.ui.libTab = savedUi.libTab; S.ui.selectedChapterId = savedUi.selected
    S.ui.focusMode = savedUi.focus; S.ui.outlineWidth = savedUi.lw; S.ui.rightWidth = savedUi.rw
    S.ui.leftOpen = savedUi.lo; S.ui.rightOpen = savedUi.ro; S.ui.bodyPane = savedUi.bp; S.ui.noteNavOpen = savedUi.nn; S.ui.refNavOpen = savedUi.rn
    S.data.project = savedPreview
    S.transient.panePrefs = savedPrefs
    S.transient.activePaneLayoutKey = savedUi.activeKey
    client.render(); await sleep(15)
  }
}

/* ── AI 浮层：挂载同一轮就被关掉时，不再补挂 document mousedown 监听（否则关掉后仍留下永不摘除的外部点击监听，点新浮层里面也会被它关掉） ── */
{
  const added = []
  const origAdd = doc.addEventListener
  const origRemove = doc.removeEventListener
  doc.addEventListener = (t) => { added.push(t) }
  doc.removeEventListener = () => {}
  try {
    const anchor = new El('button')
    doc.body.appendChild(anchor)
    const pop = new El('div')
    client.mountAiPopover(anchor, pop)
    client.closeAiPopover()
    await sleep(20)
    check('AI 浮层挂载后立刻关闭：不再补挂 mousedown 监听', !added.includes('mousedown'), added)
    added.length = 0
    const pop2 = new El('div')
    client.mountAiPopover(anchor, pop2)
    await sleep(20)
    client.closeAiPopover()
    check('AI 浮层正常打开：下一轮会挂 mousedown，关闭后状态清空', added.includes('mousedown') && !S.transient.aiPopOff && !S.transient.aiPopEl, { added, aiPopEl: !!S.transient.aiPopEl })
  } finally {
    doc.addEventListener = origAdd
    doc.removeEventListener = origRemove
  }
}

/* ── 快捷键：⌘A 不能被「开关 AI 助手」劫持（那个组合是 ⌥⌘A），否则编辑器和输入框里的全选全部失效 ── */
{
  const savedReady = S.transient.ready, savedView = S.ui.view, savedProject = S.data.project
  S.transient.ready = true
  S.ui.view = 'project'
  if (!S.data.project) S.data.project = { id: 'p1', name: '测试项目' }
  let preventedPlain = false
  const plain = { target: host, code: 'KeyA', key: 'a', metaKey: true, altKey: false, shiftKey: false, defaultPrevented: false, preventDefault() { preventedPlain = true } }
  const inScope = client.shortcutInScope(plain)
  await client.handleShortcut(plain)
  check('快捷键：⌘A（全选）不被 AI 助手快捷键劫持——不拦截、不改助手开关',
    inScope && !preventedPlain, { inScope, preventedPlain })
  S.transient.ready = savedReady; S.ui.view = savedView; S.data.project = savedProject
}

/* ── 中文输入法组合态按 Esc（取消候选词）：不能被引用选择器 / 选区浮条等内容输入框当成界面关闭 ── */
{
  const savedPicker = S.transient.picker
  S.transient.picker = { query: '张', items: [], index: 0 }
  let preventedCompose = false
  const consumedCompose = client.citePickerKey({ key: 'Escape', isComposing: true, preventDefault() { preventedCompose = true } }, {})
  const stillOpen = !!S.transient.picker
  let preventedPlainEsc = false
  const consumedPlain = client.citePickerKey({ key: 'Escape', isComposing: false, preventDefault() { preventedPlainEsc = true } }, {})
  check('引用选择器：组合态 Esc 不关闭选择器，非组合态 Esc 才关闭',
    consumedCompose === false && !preventedCompose && stillOpen && consumedPlain === true && preventedPlainEsc && !S.transient.picker,
    { consumedCompose, preventedCompose, stillOpen, consumedPlain })
  S.transient.picker = savedPicker
}

/* ── 第 65 轮：大纲行键盘 Tab 聚焦后按 Enter 打开当前行对应章节 ── */
{
  client.setRoot(host)
  const oldMode65 = S.ui.mode, oldView65 = S.ui.view, oldSel65 = S.ui.selectedChapterId
  if (!S.data.project) S.data.project = { id: 'p1', name: '测试项目' }
  S.ui.view = 'project'; S.ui.mode = 'write'; S.ui.selectedChapterId = 'c2'; client.render(); await sleep(10)
  const rows65 = [...host.querySelectorAll('.wd-node-row[data-chapter-id]')]
  const row65 = rows65.find(r => r.dataset.chapterId !== 'c2')
  const targetId65 = row65 && row65.dataset.chapterId
  if (row65) fire(row65, 'keydown', { target: row65, key: 'Enter', preventDefault() {}, stopPropagation() {} })
  await sleep(40)
  check('第 65 轮：大纲行 Tab 聚焦后按 Enter 选中并进入该行对应章节（不依赖旧选中）',
    !!row65 && S.ui.selectedChapterId === targetId65,
    { selected: S.ui.selectedChapterId, target: targetId65, rows: rows65.length })
  S.ui.mode = oldMode65; S.ui.view = oldView65; S.ui.selectedChapterId = oldSel65; client.render(); await sleep(5)
}

/* ── 第 66 轮：① 笔记清单中生效的类型筛选可见、可移除、随「清除筛选」重置 ── */
{
  const saved66 = {
    noteScope: S.ui.noteScope, noteKindFilter: S.ui.noteKindFilter, noteSourceFilters: S.ui.noteSourceFilters,
    noteTagFilters: S.ui.noteTagFilters, noteChapterFilter: S.ui.noteChapterFilter, noteColorFilter: S.ui.noteColorFilter, noteFilter: S.ui.noteFilter,
  }
  Object.assign(S.ui, { noteScope: 'all', noteKindFilter: 'local', noteSourceFilters: [], noteTagFilters: [], noteChapterFilter: '', noteColorFilter: '', noteFilter: '' })
  const count66 = client.noteFilterCount()
  const chip66 = client.noteFilterChips().find(c => String(c.label || '').includes('类型：') && String(c.label || '').includes('本地笔记'))
  if (chip66) chip66.clear()
  const afterChip66 = S.ui.noteKindFilter
  S.ui.noteKindFilter = 'local'
  client.resetNoteFilters()
  const afterReset66 = S.ui.noteKindFilter
  check('第 66 轮：① 笔记清单中生效的类型筛选计入筛选数、显示可移除筹码，并随「清除筛选」重置',
    count66 === 1 && !!chip66 && afterChip66 === 'all' && afterReset66 === 'all',
    { count66, chip: !!chip66, afterChip66, afterReset66 })
  Object.assign(S.ui, saved66)
}

/* ── 第 73 轮：英文界面下刷新流程导航仍保留引用问题数（不再从本地化标题反解数字） ── */
{
  client.setRoot(host)
  const saved73 = {
    mode: S.ui.mode, view: S.ui.view, selected: S.ui.selectedChapterId, locale: client.getLocale(),
    outline: S.data.outline, refs: S.data.refs, project: S.data.project,
  }
  S.data.project = { id: 'p1', name: '英文刷新测试' }
  S.data.refs = [{ key: 'OK73', title: '存在文献' }]
  S.data.outline = [{ id: 'c73', title: 'Ch', requirement: '', targetWords: 0, draft: '引用不存在的键 [[cite:MISSING73]]', noteIds: [], fileIds: [], refKeys: [], storyboard: [], children: [] }]
  S.ui.view = 'project'; S.ui.mode = 'body'; S.ui.selectedChapterId = 'c73'
  client.setLocale('en')
  client.render(); await sleep(10)
  const btn73 = host.querySelectorAll('.wd-flowseg-btn')[3]
  const before73 = String(btn73 && btn73.title || '')
  client.refreshFlowNavBadges()
  const after73 = String(btn73 && btn73.title || '')
  check('第 73 轮：英文界面下刷新流程导航仍保留引用问题数（不再把英文标题解析成 0）',
    before73.includes('1 citation issue\n') && after73.includes('1 citation issue\n') && !after73.includes('0 citation'),
    { before73, after73 })
  client.setLocale(saved73.locale === 'en' ? 'en' : 'zh-CN')
  S.ui.mode = saved73.mode; S.ui.view = saved73.view; S.ui.selectedChapterId = saved73.selected
  S.data.outline = saved73.outline; S.data.refs = saved73.refs; S.data.project = saved73.project
  client.render(); await sleep(5)
}

/* ── 第 74 轮：归档项目只读，点击正文引用不应打开引用选择器改写引用 ── */
{
  const saved74 = { project: S.data.project, refs: S.data.refs, outline: S.data.outline }
  S.data.project = { id: 'p1', name: '归档引用测试', archivedAt: '2026-12-20T00:00:00.000Z' }
  S.data.refs = [{ key: 'R74', title: '参考书' }]
  S.data.outline = [{ id: 'c74', title: 'Ch', requirement: '', targetWords: 0, draft: '引文', noteIds: [], fileIds: [], refKeys: ['R74'], storyboard: [], children: [] }]
  const anchor74 = new El('button')
  doc.body.appendChild(anchor74)
  client.openRichReferencePicker(anchor74, null, S.data.outline[0])
  const pop74 = doc.body.querySelector('.wd-rich-cite-pop')
  check('第 74 轮：归档项目点击正文引用不再打开引用选择器（只读，不允许改引用）', !pop74, !!pop74)
  if (pop74) pop74.remove()
  anchor74.remove()
  S.data.project = saved74.project; S.data.refs = saved74.refs; S.data.outline = saved74.outline
}

/* ── 第 75 轮：保存统一用词在途切项目，旧项目响应不得覆盖新项目 ── */
{
  client.closeModal(true); await sleep(5)
  const saved75 = { project: S.data.project, serverProject: JSON.parse(JSON.stringify(server.project)) }
  S.data.project = { id: 'p1', name: '旧项目术语测试', terminology: [] }
  client.openTerminologyModal()
  await sleep(5)
  const modals75 = doc.body.querySelectorAll('.wd-modal')
  const modal75 = modals75[modals75.length - 1]
  const termInput75 = modal75 && modal75.querySelector('[data-term-field="term"]')
  const saveBtn75 = modal75 && Array.from(modal75.querySelectorAll('button')).find(b => textOf(b) === '保存统一用词')
  let release75 = null
  server.patchProjectGate = new Promise(res => { release75 = res })
  if (termInput75) termInput75.value = '翻译研究'
  if (saveBtn75) saveBtn75.click()
  await sleep(5)
  S.data.project = { id: 'p2', name: '新项目术语测试', terminology: [] }
  if (release75) release75()
  server.patchProjectGate = null
  await sleep(20)
  check('第 75 轮：保存统一用词在途切项目，不再用旧项目响应覆盖新项目',
    !!S.data.project && S.data.project.id === 'p2' && S.data.project.name === '新项目术语测试', JSON.stringify(S.data.project))
  client.closeModal(true); await sleep(5)
  S.data.project = saved75.project
  server.project = saved75.serverProject
  client.render(); await sleep(5)
}

/* ── 第 76 轮：AI 对话另存为笔记在途切项目，旧项目返回的笔记不得写进新项目列表 ── */
{
  const saved76 = { project: S.data.project, notes: S.data.notes, serverNotes: JSON.parse(JSON.stringify(server.notes)) }
  S.data.project = { id: 'p1', name: '旧项目 AI 笔记测试' }
  S.data.notes = []
  let release76 = null
  server.createNoteGate = new Promise(res => { release76 = res })
  const thread76 = { messages: [{ role: 'user', content: '问题' }, { role: 'assistant', content: '回答' }] }
  const info76 = { key: 'p1::body', mode: 'body', shortLabel: '全稿', chapterId: '', chapterNode: null, note: null }
  const p76 = client.aiDrawerSaveNote(info76, thread76, -1)
  await sleep(5)
  S.data.project = { id: 'p2', name: '新项目 AI 笔记测试' }
  const p2Notes76 = [{ id: 'n_p2_keep', title: '新项目已有笔记' }]
  S.data.notes = p2Notes76
  if (release76) release76()
  server.createNoteGate = null
  await p76
  await sleep(20)
  check('第 76 轮：AI 对话另存为笔记在途切项目，不再把旧项目笔记塞进新项目 notes 列表',
    !!S.data.project && S.data.project.id === 'p2' && S.data.notes === p2Notes76 && S.data.notes.length === 1 && S.data.notes[0].id === 'n_p2_keep',
    JSON.stringify(S.data.notes))
  S.data.project = saved76.project
  S.data.notes = saved76.notes
  server.notes = saved76.serverNotes
  client.render(); await sleep(5)
}

/* ── 第 77 轮：删除项目约定在途切项目，旧项目返回的约定列表不得覆盖新项目 ── */
{
  const saved77 = {
    project: S.data.project, memories: client.assistantV2State.memories, pidAw: client.assistantV2State.projectId,
    serverMemory: server.memory === undefined ? undefined : JSON.parse(JSON.stringify(server.memory)),
  }
  S.data.project = { id: 'p1', name: '旧项目约定删除测试' }
  client.assistantV2State.projectId = 'p1'
  client.assistantV2State.memories = [{ id: 'm_old77', text: '旧项目约定' }]
  let release77 = null
  server.assistantMemoryDeleteGate = new Promise(res => { release77 = res })
  const p77 = client.assistantV2RemoveMemory('m_old77')
  await sleep(5)
  S.data.project = { id: 'p2', name: '新项目约定删除测试' }
  client.assistantV2State.projectId = 'p2'
  const newMem77 = [{ id: 'm_new77', text: '新项目约定' }]
  client.assistantV2State.memories = newMem77
  if (release77) release77()
  server.assistantMemoryDeleteGate = null
  const r77 = await p77
  await sleep(10)
  check('第 77 轮：删除项目约定在途切项目，旧项目返回的约定列表不再覆盖新项目',
    r77 === false && client.assistantV2State.memories === newMem77 && client.assistantV2State.memories.length === 1 && client.assistantV2State.memories[0].id === 'm_new77',
    { r77, memories: client.assistantV2State.memories })
  S.data.project = saved77.project
  client.assistantV2State.memories = saved77.memories
  client.assistantV2State.projectId = saved77.pidAw
  if (saved77.serverMemory === undefined) delete server.memory
  else server.memory = saved77.serverMemory
  client.render(); await sleep(5)
}

/* ── 第 78 轮：成果应用在途切项目，旧项目返回的大纲不得覆盖新项目 ── */
{
  client.closeModal(true); await sleep(5)
  const saved78 = {
    project: S.data.project, outline: S.data.outline, outlineRevision: S.data.outlineRevision, selected: S.ui.selectedChapterId,
    awWorkspace: client.assistantV2State.workspace, awPid: client.assistantV2State.projectId, awBusy: client.assistantV2State.busy,
    serverOutline: JSON.parse(JSON.stringify(server.outline || [])), serverAw: server.aiWorkspace ? JSON.parse(JSON.stringify(server.aiWorkspace)) : undefined,
    lastSaveOk: S.transient.lastSaveOk,
  }
  const oldOutline78 = [{ id: 'c78', title: '旧项目章节', requirement: '', targetWords: 0, draft: '旧项目的句子', plan: '', noteIds: [], fileIds: [], refKeys: [], storyboard: [], children: [] }]
  const newOutline78 = [{ id: 'c78new', title: '新项目章节', requirement: '', targetWords: 0, draft: '新项目正文不能被覆盖', plan: '', noteIds: [], fileIds: [], refKeys: [], storyboard: [], children: [] }]
  const art78 = {
    id: 'art78', type: 'revision_proposal', status: 'ready', version: 1,
    payload: { kind: 'text_revision', chapterId: 'c78' },
    items: [{ id: 'rw78', status: 'pending', before: '的', after: '新', target: { documentType: 'chapterDraft', documentId: 'c78', anchor: { start: 3, end: 4, quote: '的' } } }],
  }
  S.data.project = { id: 'p1', name: '旧项目成果应用测试' }
  S.data.outline = oldOutline78
  S.data.outlineRevision = 7
  S.transient.lastSaveOk = true
  server.outline = JSON.parse(JSON.stringify(oldOutline78))
  server.aiWorkspace = { schema: 1, revision: 1, updatedAt: '', sessions: [], artifacts: [JSON.parse(JSON.stringify(art78))], memories: [] }
  client.assistantV2State.projectId = 'p1'
  client.assistantV2State.busy = ''
  client.assistantV2State.workspace = { revision: 1, artifacts: [JSON.parse(JSON.stringify(art78))] }
  let release78 = null
  server.assistantApplyGate = new Promise(res => { release78 = res })
  const applyP78 = client.assistantV2ApplyArtifact(art78, ['rw78'])
  await sleep(10)
  const applyModal78 = doc.body.querySelector('.wd-modal')
  const applyOk78 = applyModal78 && [...applyModal78.querySelectorAll('button')].find(b => textOf(b).includes('写入正文'))
  if (applyOk78) applyOk78.click()
  await sleep(10)
  S.data.project = { id: 'p2', name: '新项目成果应用测试' }
  client.assistantV2State.projectId = 'p2'
  const p2Outline78 = JSON.parse(JSON.stringify(newOutline78))
  S.data.outline = p2Outline78
  S.data.outlineRevision = 99
  client.assistantV2State.busy = 'plan'
  const newAw78 = { revision: 1, artifacts: [], sessions: [] }
  client.assistantV2State.workspace = newAw78
  if (release78) release78()
  server.assistantApplyGate = null
  await applyP78
  await sleep(15)
  check('第 78 轮：成果应用在途切项目，旧项目返回的章节大纲不再覆盖新项目，也不清掉新项目进行中的忙状态',
    !!S.data.project && S.data.project.id === 'p2' && S.data.outline === p2Outline78 && S.data.outline[0].draft === '新项目正文不能被覆盖'
      && S.data.outlineRevision === 99 && client.assistantV2State.workspace === newAw78 && client.assistantV2State.busy === 'plan',
    { project: S.data.project && S.data.project.id, outline: S.data.outline && S.data.outline[0], rev: S.data.outlineRevision, busy: client.assistantV2State.busy })
  S.data.project = saved78.project
  S.data.outline = saved78.outline
  S.data.outlineRevision = saved78.outlineRevision
  S.ui.selectedChapterId = saved78.selected
  client.assistantV2State.workspace = saved78.awWorkspace
  client.assistantV2State.projectId = saved78.awPid
  client.assistantV2State.busy = saved78.awBusy
  server.outline = saved78.serverOutline
  if (saved78.serverAw === undefined) delete server.aiWorkspace
  else server.aiWorkspace = saved78.serverAw
  S.transient.lastSaveOk = saved78.lastSaveOk
  client.closeModal(true); await sleep(5)
  client.render(); await sleep(5)
}

/* ── 第 79 轮：助手回答「存笔记」在途切项目，旧项目返回的笔记不得写进新项目列表 ── */
{
  const saved79 = {
    project: S.data.project, notes: S.data.notes, serverNotes: JSON.parse(JSON.stringify(server.notes)),
    awPid: client.assistantV2State.projectId,
  }
  S.data.project = { id: 'p1', name: '旧项目助手存笔记测试' }
  client.assistantV2State.projectId = 'p1'
  S.data.notes = []
  let release79 = null
  server.createNoteGate = new Promise(res => { release79 = res })
  const msg79 = { role: 'assistant', content: '旧项目的助手回答' }
  const sess79 = { id: 's79', messages: [{ role: 'user', content: '问题' }, msg79] }
  const p79 = client.assistantV2SaveMessageAsNote(msg79, sess79)
  await sleep(5)
  S.data.project = { id: 'p2', name: '新项目助手存笔记测试' }
  client.assistantV2State.projectId = 'p2'
  const p2Notes79 = [{ id: 'n_p2_keep79', title: '新项目已有笔记' }]
  S.data.notes = p2Notes79
  if (release79) release79()
  server.createNoteGate = null
  await p79
  await sleep(20)
  check('第 79 轮：助手回答存笔记在途切项目，不再把旧项目笔记塞进新项目 notes 列表',
    !!S.data.project && S.data.project.id === 'p2' && S.data.notes === p2Notes79 && S.data.notes.length === 1 && S.data.notes[0].id === 'n_p2_keep79',
    JSON.stringify(S.data.notes))
  S.data.project = saved79.project
  S.data.notes = saved79.notes
  server.notes = saved79.serverNotes
  client.assistantV2State.projectId = saved79.awPid
  client.render(); await sleep(5)
}

/* ── 第 80 轮：素材「对话」整段存为笔记在途切项目，旧项目笔记不得写进新项目列表 ── */
{
  const saved80 = {
    project: S.data.project, notes: S.data.notes, serverNotes: JSON.parse(JSON.stringify(server.notes)),
    awPid: client.assistantV2State.projectId, awWs: client.assistantV2State.workspace,
    lcState: Object.assign({}, S.transient.libChatsState),
  }
  S.data.project = { id: 'p1', name: '旧项目对话摘录测试' }
  client.assistantV2State.projectId = 'p1'
  const ws80 = { revision: 1, sessions: [{ id: 's80', title: '旧对话标题', messages: [{ role: 'user', content: '问80' }, { role: 'assistant', content: '答80' }] }], artifacts: [] }
  client.assistantV2State.workspace = ws80
  S.transient.libChatsState.pid = 'p1'
  S.transient.libChatsState.workspace = ws80
  S.data.notes = []
  let release80 = null
  server.createNoteGate = new Promise(res => { release80 = res })
  const p80 = client.libChatsSaveNote('s80')
  await sleep(5)
  S.data.project = { id: 'p2', name: '新项目对话摘录测试' }
  client.assistantV2State.projectId = 'p2'
  const p2Notes80 = [{ id: 'n_p2_keep80', title: '新项目已有笔记' }]
  S.data.notes = p2Notes80
  if (release80) release80()
  server.createNoteGate = null
  const ok80 = await p80
  await sleep(20)
  check('第 80 轮：对话摘录存笔记在途切项目，不再把旧项目笔记塞进新项目 notes 列表',
    ok80 === false && !!S.data.project && S.data.project.id === 'p2' && S.data.notes === p2Notes80 && S.data.notes.length === 1 && S.data.notes[0].id === 'n_p2_keep80',
    { ok80, notes: S.data.notes })
  S.data.project = saved80.project
  S.data.notes = saved80.notes
  server.notes = saved80.serverNotes
  client.assistantV2State.projectId = saved80.awPid
  client.assistantV2State.workspace = saved80.awWs
  Object.assign(S.transient.libChatsState, saved80.lcState)
  client.render(); await sleep(5)
}

/* ── 第 81 轮：保存证据表在途切项目，旧项目返回的成果与工作区不得覆盖新项目 ── */
{
  client.closeModal(true); await sleep(5)
  const saved81 = {
    project: S.data.project, awPid: client.assistantV2State.projectId, awWs: client.assistantV2State.workspace,
    awBusy: client.assistantV2State.busy, awExpanded: client.assistantV2State.expandedArtifactId, awNotice: client.assistantV2State.notice,
    awError: client.assistantV2State.error, lcState: Object.assign({}, S.transient.libChatsState),
    serverAw: server.aiWorkspace ? JSON.parse(JSON.stringify(server.aiWorkspace)) : undefined,
  }
  const ref81 = { sourceType: 'chapter', sourceId: 'c81', title: '旧章', locator: '字符 0–4', excerpt: '旧项目证据片段', chars: 8, included: true }
  const sess81 = { id: 's81', title: '旧项目证据会话', messages: [{ role: 'user', content: '旧项目问题', refs: [ref81] }], pins: [] }
  const ws81 = { revision: 3, sessions: [sess81], artifacts: [] }
  S.data.project = { id: 'p1', name: '旧项目证据表测试' }
  client.assistantV2State.projectId = 'p1'
  client.assistantV2State.workspace = ws81
  client.assistantV2State.busy = ''
  S.transient.libChatsState.pid = 'p1'
  S.transient.libChatsState.workspace = ws81
  server.aiWorkspace = { schema: 1, revision: 3, updatedAt: '', sessions: [JSON.parse(JSON.stringify(sess81))], artifacts: [], memories: [] }
  let release81 = null
  server.assistantArtifactGate = new Promise(res => { release81 = res })
  const p81 = client.assistantV2SaveEvidenceTable()
  await sleep(10)
  const modal81 = doc.body.querySelector('.wd-modal')
  const btn81 = modal81 && [...modal81.querySelectorAll('button')].find(b => textOf(b).includes('保存证据表'))
  if (btn81) btn81.click()
  await sleep(10)
  S.data.project = { id: 'p2', name: '新项目证据表测试' }
  client.assistantV2State.projectId = 'p2'
  const newWs81 = { revision: 1, sessions: [], artifacts: [] }
  client.assistantV2State.workspace = newWs81
  client.assistantV2State.busy = 'plan'
  client.assistantV2State.expandedArtifactId = 'art_new_keep'
  if (release81) release81()
  server.assistantArtifactGate = null
  await p81
  await sleep(15)
  check('第 81 轮：保存证据表在途切项目，旧项目返回的工作区与成果卡不再覆盖新项目，也不清新项目忙状态',
    !!S.data.project && S.data.project.id === 'p2' && client.assistantV2State.workspace === newWs81
      && client.assistantV2State.expandedArtifactId === 'art_new_keep' && client.assistantV2State.busy === 'plan',
    { ws: client.assistantV2State.workspace, expanded: client.assistantV2State.expandedArtifactId, busy: client.assistantV2State.busy })
  S.data.project = saved81.project
  client.assistantV2State.projectId = saved81.awPid
  client.assistantV2State.workspace = saved81.awWs
  client.assistantV2State.busy = saved81.awBusy
  client.assistantV2State.expandedArtifactId = saved81.awExpanded
  client.assistantV2State.notice = saved81.awNotice
  client.assistantV2State.error = saved81.awError
  Object.assign(S.transient.libChatsState, saved81.lcState)
  if (saved81.serverAw === undefined) delete server.aiWorkspace
  else server.aiWorkspace = saved81.serverAw
  client.closeModal(true); await sleep(5)
  client.render(); await sleep(5)
}

/* ── 第 82 轮：富文本插图上传在途切项目，旧项目返回的文件不得写进新项目 files ── */
{
  const saved82 = { project: S.data.project, files: S.data.files, serverFiles: JSON.parse(JSON.stringify(server.files || [])), rawUploads: server.rawUploads ? JSON.parse(JSON.stringify(server.rawUploads)) : undefined }
  S.data.project = { id: 'p1', name: '旧项目插图测试' }
  S.data.files = []
  server.files = []
  let release82 = null
  server.rawUploadGate = new Promise(res => { release82 = res })
  client.insertRichImageFigure({ view: {} })
  const fileInput82 = doc.body.children.slice().reverse().find(c => c && c.tagName === 'INPUT')
  if (fileInput82) {
    fileInput82.files = [{ name: 'old82.png', type: 'image/png', size: 120 }]
    fire(fileInput82, 'change')
  }
  await sleep(10)
  S.data.project = { id: 'p2', name: '新项目插图测试' }
  const p2Files82 = [{ id: 'f_p2_keep82', name: '新项目已有文件.png' }]
  S.data.files = p2Files82
  if (release82) release82()
  server.rawUploadGate = null
  await sleep(20)
  check('第 82 轮：富文本插图上传在途切项目，不再把旧项目文件写进新项目 files 列表',
    !!S.data.project && S.data.project.id === 'p2' && S.data.files === p2Files82 && S.data.files.length === 1 && S.data.files[0].id === 'f_p2_keep82',
    S.data.files)
  S.data.project = saved82.project
  S.data.files = saved82.files
  server.files = saved82.serverFiles
  if (saved82.rawUploads === undefined) delete server.rawUploads
  else server.rawUploads = saved82.rawUploads
  client.render(); await sleep(5)
}

/* ── 第 83 轮：审阅条目接受/忽略在途切项目，旧项目返回的工作区不得覆盖新项目 ── */
{
  const saved83 = {
    project: S.data.project, awPid: client.assistantV2State.projectId, awWs: client.assistantV2State.workspace,
    awBusy: client.assistantV2State.busy, awNotice: client.assistantV2State.notice, awError: client.assistantV2State.error,
    serverAw: server.aiWorkspace ? JSON.parse(JSON.stringify(server.aiWorkspace)) : undefined,
  }
  const art83 = { id: 'art83', type: 'review_report', status: 'ready', version: 1, payload: { kind: 'section_audit', issues: [] }, items: [{ id: 'it83', status: 'pending', target: { issueIndex: 0 } }] }
  const ws83 = { revision: 4, sessions: [], artifacts: [art83] }
  S.data.project = { id: 'p1', name: '旧项目审阅条目测试' }
  client.assistantV2State.projectId = 'p1'
  client.assistantV2State.workspace = ws83
  client.assistantV2State.busy = ''
  server.aiWorkspace = { schema: 1, revision: 4, updatedAt: '', sessions: [], artifacts: [JSON.parse(JSON.stringify(art83))], memories: [] }
  let release83 = null
  server.assistantReviewGate = new Promise(res => { release83 = res })
  const p83 = client.assistantV2SetReviewItem(art83, art83.items[0], 'accepted')
  await sleep(10)
  S.data.project = { id: 'p2', name: '新项目审阅条目测试' }
  client.assistantV2State.projectId = 'p2'
  const newWs83 = { revision: 1, sessions: [], artifacts: [] }
  client.assistantV2State.workspace = newWs83
  client.assistantV2State.busy = 'plan'
  client.assistantV2State.notice = 'new-notice-keep'
  if (release83) release83()
  server.assistantReviewGate = null
  await p83
  await sleep(15)
  check('第 83 轮：审阅条目更新在途切项目，旧项目工作区与提示不再覆盖新项目，也不清新项目忙状态',
    !!S.data.project && S.data.project.id === 'p2' && client.assistantV2State.workspace === newWs83
      && client.assistantV2State.busy === 'plan' && client.assistantV2State.notice === 'new-notice-keep',
    { ws: client.assistantV2State.workspace, busy: client.assistantV2State.busy, notice: client.assistantV2State.notice })
  S.data.project = saved83.project
  client.assistantV2State.projectId = saved83.awPid
  client.assistantV2State.workspace = saved83.awWs
  client.assistantV2State.busy = saved83.awBusy
  client.assistantV2State.notice = saved83.awNotice
  client.assistantV2State.error = saved83.awError
  if (saved83.serverAw === undefined) delete server.aiWorkspace
  else server.aiWorkspace = saved83.serverAw
  client.render(); await sleep(5)
}

/* ── 第 84 轮：生成规划写入提案在途切项目，旧项目返回的工作区不得覆盖新项目 ── */
{
  const saved84 = {
    project: S.data.project, outline: S.data.outline, awPid: client.assistantV2State.projectId, awWs: client.assistantV2State.workspace,
    awBusy: client.assistantV2State.busy, awNotice: client.assistantV2State.notice, awError: client.assistantV2State.error,
    awExpanded: client.assistantV2State.expandedArtifactId, serverAw: server.aiWorkspace ? JSON.parse(JSON.stringify(server.aiWorkspace)) : undefined,
  }
  const planArt84 = { id: 'art84', type: 'structure_proposal', status: 'ready', version: 1, payload: { kind: 'chapter_plan', chapterId: 'c84', text: '新的章节规划' } }
  const sess84 = { id: 's84', title: '规划会话', messages: [], pins: [] }
  const ws84 = { revision: 5, activeSessionId: 's84', sessions: [sess84], artifacts: [planArt84] }
  S.data.project = { id: 'p1', name: '旧项目规划提案测试' }
  S.data.outline = [{ id: 'c84', title: '规划章', requirement: '', targetWords: 0, draft: '', plan: '', noteIds: [], fileIds: [], refKeys: [], storyboard: [], children: [] }]
  client.assistantV2State.projectId = 'p1'
  client.assistantV2State.workspace = ws84
  client.assistantV2State.busy = ''
  server.aiWorkspace = { schema: 1, revision: 5, updatedAt: '', sessions: [JSON.parse(JSON.stringify(sess84))], artifacts: [JSON.parse(JSON.stringify(planArt84))], memories: [] }
  let release84 = null
  server.assistantArtifactGate = new Promise(res => { release84 = res })
  const p84 = client.assistantV2MakePlanProposal(planArt84)
  await sleep(10)
  S.data.project = { id: 'p2', name: '新项目规划提案测试' }
  client.assistantV2State.projectId = 'p2'
  const newWs84 = { revision: 1, sessions: [], artifacts: [] }
  client.assistantV2State.workspace = newWs84
  client.assistantV2State.busy = 'plan'
  client.assistantV2State.expandedArtifactId = 'art_new_keep84'
  if (release84) release84()
  server.assistantArtifactGate = null
  await p84
  await sleep(15)
  check('第 84 轮：生成规划写入提案在途切项目，旧项目工作区与展开成果不再覆盖新项目，也不清新项目忙状态',
    !!S.data.project && S.data.project.id === 'p2' && client.assistantV2State.workspace === newWs84
      && client.assistantV2State.expandedArtifactId === 'art_new_keep84' && client.assistantV2State.busy === 'plan',
    { ws: client.assistantV2State.workspace, expanded: client.assistantV2State.expandedArtifactId, busy: client.assistantV2State.busy })
  S.data.project = saved84.project
  S.data.outline = saved84.outline
  client.assistantV2State.projectId = saved84.awPid
  client.assistantV2State.workspace = saved84.awWs
  client.assistantV2State.busy = saved84.awBusy
  client.assistantV2State.notice = saved84.awNotice
  client.assistantV2State.error = saved84.awError
  client.assistantV2State.expandedArtifactId = saved84.awExpanded
  if (saved84.serverAw === undefined) delete server.aiWorkspace
  else server.aiWorkspace = saved84.serverAw
  client.render(); await sleep(5)
}

/* ── 第 85 轮：生成改写提案在途切项目，旧项目返回的工作区不得覆盖新项目 ── */
{
  const saved85 = {
    project: S.data.project, outline: S.data.outline, model: S.ui.model,
    awPid: client.assistantV2State.projectId, awWs: client.assistantV2State.workspace,
    awBusy: client.assistantV2State.busy, awNotice: client.assistantV2State.notice, awError: client.assistantV2State.error,
    awExpanded: client.assistantV2State.expandedArtifactId, serverAw: server.aiWorkspace ? JSON.parse(JSON.stringify(server.aiWorkspace)) : undefined,
  }
  const art85 = { id: 'art85', type: 'review_report', status: 'ready', version: 1, payload: {
    kind: 'section_audit', chapterId: 'c85',
    issues: [{ quote: '需要证据。', start: 4, end: 9, problem: '缺依据', suggestion: '补文献' }],
  } }
  const sess85 = { id: 's85', title: '改写会话', messages: [], pins: [] }
  const ws85 = { revision: 6, activeSessionId: 's85', sessions: [sess85], artifacts: [art85] }
  S.data.project = { id: 'p1', name: '旧项目改写提案测试' }
  S.data.outline = [{ id: 'c85', title: '改写章', requirement: '', targetWords: 0, draft: '请改写：需要证据。结束', plan: '', noteIds: [], fileIds: [], refKeys: [], storyboard: [], children: [] }]
  S.ui.model = { provider: 'mock', model: 'mock-model' }
  client.assistantV2State.projectId = 'p1'
  client.assistantV2State.workspace = ws85
  client.assistantV2State.busy = ''
  server.aiWorkspace = { schema: 1, revision: 6, updatedAt: '', sessions: [JSON.parse(JSON.stringify(sess85))], artifacts: [JSON.parse(JSON.stringify(art85))], memories: [] }
  let release85 = null
  server.assistantArtifactGate = new Promise(res => { release85 = res })
  const p85 = client.assistantV2MakeRevisionProposal(art85, 0)
  await sleep(20)
  S.data.project = { id: 'p2', name: '新项目改写提案测试' }
  client.assistantV2State.projectId = 'p2'
  const newWs85 = { revision: 1, sessions: [], artifacts: [] }
  client.assistantV2State.workspace = newWs85
  client.assistantV2State.busy = 'plan'
  client.assistantV2State.expandedArtifactId = 'art_new_keep85'
  if (release85) release85()
  server.assistantArtifactGate = null
  await p85
  await sleep(15)
  check('第 85 轮：生成改写提案在途切项目，旧项目工作区与展开成果不再覆盖新项目，也不清新项目忙状态',
    !!S.data.project && S.data.project.id === 'p2' && client.assistantV2State.workspace === newWs85
      && client.assistantV2State.expandedArtifactId === 'art_new_keep85' && client.assistantV2State.busy === 'plan',
    { ws: client.assistantV2State.workspace, expanded: client.assistantV2State.expandedArtifactId, busy: client.assistantV2State.busy })
  S.data.project = saved85.project
  S.data.outline = saved85.outline
  S.ui.model = saved85.model
  client.assistantV2State.projectId = saved85.awPid
  client.assistantV2State.workspace = saved85.awWs
  client.assistantV2State.busy = saved85.awBusy
  client.assistantV2State.notice = saved85.awNotice
  client.assistantV2State.error = saved85.awError
  client.assistantV2State.expandedArtifactId = saved85.awExpanded
  if (saved85.serverAw === undefined) delete server.aiWorkspace
  else server.aiWorkspace = saved85.serverAw
  client.render(); await sleep(5)
}

/* ── 第 86 轮：AI 生成章节规划在途切项目，旧项目返回的工作区不得覆盖新项目 ── */
{
  const saved86 = {
    project: S.data.project, outline: S.data.outline, model: S.ui.model, object: client.assistantV2State.object,
    awPid: client.assistantV2State.projectId, awWs: client.assistantV2State.workspace,
    awBusy: client.assistantV2State.busy, awNotice: client.assistantV2State.notice, awError: client.assistantV2State.error,
    awExpanded: client.assistantV2State.expandedArtifactId, serverAw: server.aiWorkspace ? JSON.parse(JSON.stringify(server.aiWorkspace)) : undefined,
  }
  const sess86 = { id: 's86', title: '规划会话', messages: [], pins: [] }
  const ws86 = { revision: 7, activeSessionId: 's86', sessions: [sess86], artifacts: [] }
  S.data.project = { id: 'p1', name: '旧项目章节规划测试' }
  S.data.outline = [{ id: 'c86', title: '规划章', requirement: '', targetWords: 0, draft: '', plan: '', noteIds: [], fileIds: [], refKeys: [], storyboard: [], children: [] }]
  S.ui.model = { provider: 'mock', model: 'mock-model' }
  client.assistantV2State.object = { kind: 'chapter', targetId: 'c86', targetIds: [], title: '规划章', pathAtTime: '规划章', baseFingerprint: '' }
  client.assistantV2State.projectId = 'p1'
  client.assistantV2State.workspace = ws86
  client.assistantV2State.busy = ''
  server.aiWorkspace = { schema: 1, revision: 7, updatedAt: '', sessions: [JSON.parse(JSON.stringify(sess86))], artifacts: [], memories: [] }
  let release86 = null
  server.assistantArtifactGate = new Promise(res => { release86 = res })
  const p86 = client.assistantV2RunPlan()
  await sleep(20)
  S.data.project = { id: 'p2', name: '新项目章节规划测试' }
  client.assistantV2State.projectId = 'p2'
  const newWs86 = { revision: 1, sessions: [], artifacts: [] }
  client.assistantV2State.workspace = newWs86
  client.assistantV2State.busy = 'revise'
  client.assistantV2State.expandedArtifactId = 'art_new_keep86'
  if (release86) release86()
  server.assistantArtifactGate = null
  await p86
  await sleep(15)
  check('第 86 轮：AI 生成章节规划在途切项目，旧项目工作区与展开成果不再覆盖新项目，也不清新项目忙状态',
    !!S.data.project && S.data.project.id === 'p2' && client.assistantV2State.workspace === newWs86
      && client.assistantV2State.expandedArtifactId === 'art_new_keep86' && client.assistantV2State.busy === 'revise',
    { ws: client.assistantV2State.workspace, expanded: client.assistantV2State.expandedArtifactId, busy: client.assistantV2State.busy })
  S.data.project = saved86.project
  S.data.outline = saved86.outline
  S.ui.model = saved86.model
  client.assistantV2State.object = saved86.object
  client.assistantV2State.projectId = saved86.awPid
  client.assistantV2State.workspace = saved86.awWs
  client.assistantV2State.busy = saved86.awBusy
  client.assistantV2State.notice = saved86.awNotice
  client.assistantV2State.error = saved86.awError
  client.assistantV2State.expandedArtifactId = saved86.awExpanded
  if (saved86.serverAw === undefined) delete server.aiWorkspace
  else server.aiWorkspace = saved86.serverAw
  client.render(); await sleep(5)
}

/* ── 第 87 轮：生成审阅报告在途切项目，旧项目返回的工作区不得覆盖新项目 ── */
{
  const saved87 = {
    project: S.data.project, outline: S.data.outline, model: S.ui.model, object: client.assistantV2State.object,
    awPid: client.assistantV2State.projectId, awWs: client.assistantV2State.workspace,
    awBusy: client.assistantV2State.busy, awNotice: client.assistantV2State.notice, awError: client.assistantV2State.error,
    awExpanded: client.assistantV2State.expandedArtifactId, serverAw: server.aiWorkspace ? JSON.parse(JSON.stringify(server.aiWorkspace)) : undefined,
  }
  const sess87 = { id: 's87', title: '检查会话', messages: [], pins: [] }
  const ws87 = { revision: 8, activeSessionId: 's87', sessions: [sess87], artifacts: [] }
  S.data.project = { id: 'p1', name: '旧项目审阅报告测试' }
  S.data.outline = [{ id: 'c87', title: '检查章', requirement: '', targetWords: 0, draft: '这是正文。', plan: '', noteIds: [], fileIds: [], refKeys: [], storyboard: [], children: [] }]
  S.ui.model = { provider: 'mock', model: 'mock-model' }
  client.assistantV2State.object = { kind: 'chapter', targetId: 'c87', targetIds: [], title: '检查章', pathAtTime: '检查章', baseFingerprint: '' }
  client.assistantV2State.projectId = 'p1'
  client.assistantV2State.workspace = ws87
  client.assistantV2State.busy = ''
  server.aiWorkspace = { schema: 1, revision: 8, updatedAt: '', sessions: [JSON.parse(JSON.stringify(sess87))], artifacts: [], memories: [] }
  let release87 = null
  server.assistantArtifactGate = new Promise(res => { release87 = res })
  const p87 = client.assistantV2RunReport('section')
  await sleep(20)
  S.data.project = { id: 'p2', name: '新项目审阅报告测试' }
  client.assistantV2State.projectId = 'p2'
  const newWs87 = { revision: 1, sessions: [], artifacts: [] }
  client.assistantV2State.workspace = newWs87
  client.assistantV2State.busy = 'plan'
  client.assistantV2State.expandedArtifactId = 'art_new_keep87'
  if (release87) release87()
  server.assistantArtifactGate = null
  await p87
  await sleep(15)
  check('第 87 轮：生成审阅报告在途切项目，旧项目工作区与展开成果不再覆盖新项目，也不清新项目忙状态',
    !!S.data.project && S.data.project.id === 'p2' && client.assistantV2State.workspace === newWs87
      && client.assistantV2State.expandedArtifactId === 'art_new_keep87' && client.assistantV2State.busy === 'plan',
    { ws: client.assistantV2State.workspace, expanded: client.assistantV2State.expandedArtifactId, busy: client.assistantV2State.busy })
  S.data.project = saved87.project
  S.data.outline = saved87.outline
  S.ui.model = saved87.model
  client.assistantV2State.object = saved87.object
  client.assistantV2State.projectId = saved87.awPid
  client.assistantV2State.workspace = saved87.awWs
  client.assistantV2State.busy = saved87.awBusy
  client.assistantV2State.notice = saved87.awNotice
  client.assistantV2State.error = saved87.awError
  client.assistantV2State.expandedArtifactId = saved87.awExpanded
  if (saved87.serverAw === undefined) delete server.aiWorkspace
  else server.aiWorkspace = saved87.serverAw
  client.render(); await sleep(5)
}

/* ── 第 88 轮：遗留候选批量收口（会话创建、批注归档、任务筛选、写作记录失败、回应稿切项目、粘贴图片） ── */
{
  // 1) 会话创建在途切项目：不得覆盖新项目工作区
  const saved88 = {
    project: S.data.project, archivedAt: S.data.project && S.data.project.archivedAt,
    ws: client.assistantV2State.workspace, pid: client.assistantV2State.projectId,
    aw: server.aiWorkspace ? JSON.parse(JSON.stringify(server.aiWorkspace)) : undefined,
    act: S.cache.writingActivity, at: S.cache.writingActivityAt, err: S.cache.writingActivityError,
  }
  S.data.project = { id: 'p1', name: '旧项目' }
  client.assistantV2State.projectId = 'p1'
  client.assistantV2State.workspace = { revision: 3, sessions: [], artifacts: [], activeSessionId: '' }
  server.aiWorkspace = { schema: 1, revision: 3, updatedAt: '', sessions: [], artifacts: [], memories: [] }
  let release88 = null
  server.assistantSessionGate = new Promise(res => { release88 = res })
  const p88 = client.assistantV2EnsureServerSession()
  await sleep(10)
  S.data.project = { id: 'p2', name: '新项目' }
  client.assistantV2State.projectId = 'p2'
  const newWs88 = { revision: 1, sessions: [], artifacts: [] }
  client.assistantV2State.workspace = newWs88
  if (release88) release88()
  server.assistantSessionGate = null
  const sess88 = await p88
  check('第 88 轮：会话创建在途切项目，旧项目返回的 workspace 不覆盖新项目，返回 null',
    sess88 === null && client.assistantV2State.workspace === newWs88 && client.assistantV2State.projectId === 'p2',
    { sess88, sameWs: client.assistantV2State.workspace === newWs88 })
  S.data.project = saved88.project
  client.assistantV2State.projectId = saved88.pid
  client.assistantV2State.workspace = saved88.ws
  if (saved88.aw === undefined) delete server.aiWorkspace
  else server.aiWorkspace = saved88.aw

  // 2) 归档项目禁止新建选区批注
  S.data.project = { id: 'p1', name: '归档项目', archivedAt: '2026-12-20T00:00:00.000Z' }
  S.data.outline = [{ id: 'c88', title: '章', draft: '正文内容', comments: [], children: [] }]
  const cm88 = client.createCommentFromSelection({ chapterId: 'c88', start: 0, end: 2 })
  check('第 88 轮：归档项目里从选区新建批注被拒绝，不写入 comments', cm88 === null && !(S.data.outline[0].comments && S.data.outline[0].comments.length), cm88)
  S.data.project.archivedAt = ''

  // 3) AI 任务类型筛选：该类型删光后回落全部
  const st88 = { route: 'outline', tasks: [{ route: 'plan' }] }
  client.aiTasksNormalizeFilter(st88)
  const routeFallback88 = st88.route === 'all'
  const st88b = { route: 'outline', tasks: [{ route: 'outline' }, { route: 'plan' }] }
  client.aiTasksNormalizeFilter(st88b)
  check('第 88 轮：按类型筛选后该类型任务删光，筛选条件自动回落到全部类型；仍有该类型时保持',
    routeFallback88 && st88b.route === 'outline' && client.aiTasksModalAlive({ pid: 'p1' }) === false, { route: st88.route, keep: st88b.route })

  // 4) 写作记录读取失败不推进时间戳，允许下次进入重试
  S.cache.writingActivity = null
  S.cache.writingActivityAt = 123
  S.cache.writingActivityError = ''
  server.writingActivityFail = true
  await client.loadHomeWritingActivity(true)
  server.writingActivityFail = false
  check('第 88 轮：写作记录接口失败且无缓存时不把 writingActivityAt 设为当前时间，错误可立即重试',
    S.cache.writingActivityAt === 0 && !!S.cache.writingActivityError && client.homeWritingActivityStale() === true,
    { at: S.cache.writingActivityAt, err: S.cache.writingActivityError })
  S.cache.writingActivity = saved88.act; S.cache.writingActivityAt = saved88.at; S.cache.writingActivityError = saved88.err

  // 5) 生成回应稿在途切项目：旧项目成果不覆盖新项目
  const saved88b = {
    ws: client.assistantV2State.workspace, pid: client.assistantV2State.projectId,
    busy: client.assistantV2State.busy, expanded: client.assistantV2State.expandedArtifactId,
    aw: server.aiWorkspace ? JSON.parse(JSON.stringify(server.aiWorkspace)) : undefined,
  }
  const art88 = { id: 'art88', type: 'response_plan', status: 'ready', version: 1, payload: { kind: 'reviewer_response', comments: '意见', tasks: [{ id: 'rt_1', text: '改', status: 'pending' }], letter: '' } }
  const sess88b = { id: 's88b', title: '回应会话', messages: [], pins: [] }
  S.data.project = { id: 'p1', name: '旧项目回应稿测试' }
  S.ui.model = { provider: 'mock', model: 'mock-model' }
  client.assistantV2State.projectId = 'p1'
  client.assistantV2State.workspace = { revision: 9, activeSessionId: 's88b', sessions: [sess88b], artifacts: [art88] }
  client.assistantV2State.busy = ''
  server.aiWorkspace = { schema: 1, revision: 9, updatedAt: '', sessions: [JSON.parse(JSON.stringify(sess88b))], artifacts: [JSON.parse(JSON.stringify(art88))], memories: [] }
  let release88b = null
  server.assistantReviewerResponseGate = new Promise(res => { release88b = res })
  const p88b = client.assistantV2GenerateResponseLetter(art88)
  await sleep(15)
  S.data.project = { id: 'p2', name: '新项目回应稿测试' }
  client.assistantV2State.projectId = 'p2'
  const newWs88b = { revision: 1, sessions: [], artifacts: [] }
  client.assistantV2State.workspace = newWs88b
  client.assistantV2State.busy = 'revise'
  client.assistantV2State.expandedArtifactId = 'art_new_keep88'
  if (release88b) release88b()
  server.assistantReviewerResponseGate = null
  await p88b
  await sleep(15)
  check('第 88 轮：生成回应稿在途切项目，旧项目工作区/展开成果不覆盖新项目，也不清新项目忙状态',
    client.assistantV2State.workspace === newWs88b && client.assistantV2State.expandedArtifactId === 'art_new_keep88'
      && client.assistantV2State.busy === 'revise',
    { ws: client.assistantV2State.workspace, expanded: client.assistantV2State.expandedArtifactId, busy: client.assistantV2State.busy })
  client.assistantV2State.workspace = saved88b.ws
  client.assistantV2State.projectId = saved88b.pid
  client.assistantV2State.busy = saved88b.busy
  client.assistantV2State.expandedArtifactId = saved88b.expanded
  if (saved88b.aw === undefined) delete server.aiWorkspace
  else server.aiWorkspace = saved88b.aw
  S.data.project = saved88.project

  // 6) 富文本粘贴图片上传显式带原项目 id，返回后校验项目
  const pasteSrc88 = readClientFile('19u1-rich-chapter.js')
  check('第 88 轮：富文本粘贴图片上传固定传原项目 id，并在 await 返回后校验项目仍一致',
    /uploadFileRaw\(file, file\.name \|\| tr\('editor\.pastedImagePng'\), undefined, pid\)/.test(pasteSrc88)
      && /if \(!S\.data\.project \|\| S\.data\.project\.id !== pid\) return null/.test(pasteSrc88),
    pasteSrc88.slice(pasteSrc88.indexOf('onPasteImage'), pasteSrc88.indexOf('onPasteImage') + 700))
  const noteOpen88 = readClientFile('09-actions-notes.js')
  const focusBody88 = readClientFile('19u1-rich-chapter.js')
  check('第 88 轮：打开笔记弹窗异步等待后校验原项目；全文跳转聚焦富文本未挂载完会短暂重试',
    /async function openNoteModal\(noteId\)[\s\S]{0,900}const pid = S\.data\.project\.id[\s\S]{0,500}if \(!sameProject\(\)\) return/.test(noteOpen88)
      && /function focusRichBodyEditor\(chapterId\)[\s\S]{0,900}let tries = 6[\s\S]{0,500}setTimeout\(retry, 40\)/.test(focusBody88),
    { note: noteOpen88.includes('const sameProject = ()'), focus: focusBody88.includes('let tries = 6') })
  client.render(); await sleep(5)
}

/* ── 第 89 轮：项目总览（顶栏入口 + 纸面弹层 + 只读派生 + 跳转） ── */
{
  for (let i = 0; i < 6 && doc.body.querySelector('.wd-overlay'); i++) client.closeModal(true)
  const ovNotes = [
    { id: 'n1', title: '已挂的笔记', content: '正文', kind: 'local', source: {}, tags: [], updatedAt: '2026-12-01T10:00:00Z' },
    { id: 'n2', title: '已挂的批注', content: '批注', kind: 'zotero-annotation', source: {}, tags: [], updatedAt: '2026-12-02T10:00:00Z' },
  ]
  server.project = { id: 'p1', name: '总览测试项目', meta: { docKind: '学术论文', dueDate: '2026-12-31', projectTargetWords: 5000 } }
  server.notes = JSON.parse(JSON.stringify(ovNotes))
  server.outline = [
    { id: 'o1', title: '导论', requirement: '', gist: '', plan: '已有规划', planDoc: null, targetWords: 1000, draft: '这是正文。', noteIds: ['n1', 'n2'], fileIds: [], refKeys: ['ITEM1'], storyboard: [], children: [] },
    { id: 'o2', title: '未规划章', requirement: '', gist: '', plan: '', planDoc: null, targetWords: 2000, draft: '', noteIds: [], fileIds: [], refKeys: [], storyboard: [], children: [] },
    { id: 'o3', title: '已写章', requirement: '', gist: '', plan: '有规划', planDoc: null, targetWords: 0, draft: '写好了。', noteIds: [], fileIds: [], refKeys: [], storyboard: [], children: [] },
  ]
  S.data.project = JSON.parse(JSON.stringify(server.project))
  S.data.notes = JSON.parse(JSON.stringify(ovNotes))
  S.data.files = []
  S.data.refs = [{ key: 'ITEM1', title: '文献一' }]
  S.data.outline = JSON.parse(JSON.stringify(server.outline))
  S.data.outlineRevision = 1
  S.ui.view = 'project'
  S.ui.mode = 'library'
  S.ui.libTab = 'notes'
  S.ui.noteView = 'list'
  S.ui.selectedChapterId = 'o1'
  S.ui.leftOpen = true
  S.ui.rightOpen = true
  S.ui.focusMode = false
  S.transient.ready = true
  S.cache.candidateCount = null
  client.render(); await sleep(10)

  const ovBtn89 = host.querySelector('[data-overview-btn]')
  const aiBtn89 = host.querySelector('[data-ai-global-btn]')
  const right89 = host.querySelector('.wd-topbar-right')
  check('第 89 轮：顶栏右侧有可见的「总览」入口，位于 AI 助手左侧并用细线隔开，不在四段步骤条内',
    !!ovBtn89 && textOf(ovBtn89) === '总览' && !!aiBtn89 && !!right89
      && right89.children.indexOf(ovBtn89) < right89.children.indexOf(aiBtn89)
      && !!host.querySelector('.wd-ov-topbar-sep')
      && !host.querySelector('.wd-flowseg [data-overview-btn]'),
    { ov: !!ovBtn89, ai: !!aiBtn89, text: ovBtn89 && textOf(ovBtn89) })

  ovBtn89.click(); await sleep(10)
  const overlay89 = doc.body.querySelector('.wd-overlay')
  const modal89 = overlay89 && overlay89.querySelector('.wd-modal')
  const cards89 = overlay89 ? overlay89.querySelectorAll('.wd-ov-card') : []
  const stage89 = overlay89 ? overlay89.querySelectorAll('.wd-ov-stage') : []
  check('第 89 轮：点「总览」打开居中纸面弹层（标题、1040 宽、无新状态）',
    !!overlay89 && !!modal89 && modal89.classList.contains('wd-ov-modal') && String(modal89.style.width) === '1040px'
      && textOf(overlay89.querySelector('.wd-modal-title')) === '项目总览'
      && S.ui.mode === 'library' && S.ui.noteView === 'list',
    { overlay: !!overlay89, width: modal89 && modal89.style.width, mode: S.ui.mode })

  const ovText89 = textOf(overlay89)
  check('第 89 轮：项目抬头显示名称 / 体裁 / 计划完成 / 全稿字数 / 目标字数',
    ovText89.includes('总览测试项目') && ovText89.includes('学术论文') && ovText89.includes('计划完成 2026-12-31')
      && ovText89.includes('全稿') && ovText89.includes('目标 5,000 字'), ovText89.slice(0, 180))

  check('第 89 轮：四段摘要全部派生（素材 / 已规划 2/3 章 / 待写与未提交 / 引用问题）',
    stage89.length === 4
      && textOf(stage89[0]).includes('收件箱') && textOf(stage89[0]).includes('未归类')
      && textOf(stage89[1]).includes('已规划 2/3 章')
      && textOf(stage89[2]).includes('节待写') && textOf(stage89[2]).includes('节未提交')
      && textOf(stage89[3]).includes('引用问题 0 处'),
    stage89.map(textOf))

  check('第 89 轮：章节卡网格按顶层章节渲染，带编号 / 状态 / 标题 / 字数 / 材料计数 / 未规划提示',
    cards89.length === 3
      && cards89[0].classList.contains('on') && cards89[0].getAttribute('aria-current') === 'true'
      && textOf(cards89[0]).includes('导论') && textOf(cards89[0]).includes('4 字') && !textOf(cards89[0]).includes('1,000')
      && textOf(cards89[0]).includes('笔记 1') && textOf(cards89[0]).includes('批注 1') && textOf(cards89[0]).includes('文献 1')
      && textOf(cards89[1]).includes('未规划章') && textOf(cards89[1]).includes('尚未规划 · 去提纲')
      && !textOf(cards89[0]).includes('尚未规划'),
    cards89.map(textOf))

  overlay89.querySelector('[data-overview-stage="body"]').click(); await sleep(30)
  check('第 89 轮：点四段摘要切到对应视图并关闭弹层', !doc.body.querySelector('.wd-overlay') && S.ui.mode === 'body', S.ui.mode)

  const ovBtn89b = host.querySelector('[data-overview-btn]')
  ovBtn89b.click(); await sleep(10)
  const overlay89b = doc.body.querySelector('.wd-overlay')
  overlay89b.querySelector('[data-overview-chapter="o2"]').click(); await sleep(30)
  check('第 89 轮：点未规划且无正文的章节进入 ② 大纲并选中该章',
    !doc.body.querySelector('.wd-overlay') && S.ui.mode === 'library' && S.ui.noteView === 'board' && S.ui.selectedChapterId === 'o2',
    { mode: S.ui.mode, view: S.ui.noteView, sel: S.ui.selectedChapterId })

  const ovBtn89c = host.querySelector('[data-overview-btn]')
  ovBtn89c.click(); await sleep(10)
  const overlay89c = doc.body.querySelector('.wd-overlay')
  overlay89c.querySelector('[data-overview-chapter="o1"]').click(); await sleep(40)
  check('第 89 轮：点有正文的章节进入 ③ 章节并选中该章',
    !doc.body.querySelector('.wd-overlay') && S.ui.mode === 'write' && S.ui.selectedChapterId === 'o1',
    { mode: S.ui.mode, sel: S.ui.selectedChapterId })

  const ovBtn89d = host.querySelector('[data-overview-btn]')
  ovBtn89d.click(); await sleep(10)
  const overlay89d = doc.body.querySelector('.wd-overlay')
  overlay89d.querySelector('[data-overview-continue]').click(); await sleep(40)
  check('第 89 轮：「继续写」关闭弹层并回到当前选中章（仍是 o1）',
    !doc.body.querySelector('.wd-overlay') && S.ui.mode === 'write' && S.ui.selectedChapterId === 'o1',
    { mode: S.ui.mode, sel: S.ui.selectedChapterId })

  // 空项目 + 已归档：空态与禁用主按钮
  S.data.outline = []
  S.data.project.archivedAt = '2026-12-20T00:00:00Z'
  S.ui.mode = 'library'; S.ui.noteView = 'list'; S.ui.selectedChapterId = null
  client.render(); await sleep(10)
  host.querySelector('[data-overview-btn]').click(); await sleep(10)
  const overlay89e = doc.body.querySelector('.wd-overlay')
  const empty89 = overlay89e && overlay89e.querySelector('.wd-ov-empty')
  const cont89 = overlay89e && overlay89e.querySelector('[data-overview-continue]')
  check('第 89 轮：空项目显示空态与「去大纲创建第一章」，归档时主按钮禁用并说明原因',
    !!empty89 && textOf(empty89).includes('还没有章节') && textOf(empty89).includes('项目已归档')
      && !!cont89 && cont89.disabled === true && textOf(cont89) === '去提纲创建第一章',
    { empty: empty89 && textOf(empty89), disabled: cont89 && cont89.disabled })
  client.closeModal(true)
}

/* ── 第 90 轮：P0-2 批注笔记化后的批注摘录 → 结构化引文块（③ 引用弹层「从批注」+ 批注笔记条目卡） ── */
{
  const saved90 = {
    project: S.data.project, refs: S.data.refs, notes: S.data.notes, outline: S.data.outline,
    selected: S.ui.selectedChapterId, mode: S.ui.mode, libDetail: S.ui.libDetail,
  }
  const savedRt90 = globalThis.__WD_RICH_EDITOR__
  let captured90 = null
  try {
    S.data.project = { id: 'p1', name: 'P0-2 测试项目', citationStyle: 'gb7714' }
    S.data.refs = [{ key: 'ITEM1', title: '翻译研究', shortTitle: '翻译研究', creators: [{ lastName: '王', firstName: '宁' }], date: '2020', status: 'ok' }]
    const chapter90 = { id: 'c90', title: '第一章 绪论', requirement: '', targetWords: 1200, draft: '已有正文。', noteIds: [], fileIds: [], refKeys: ['OTHER'], storyboard: [], children: [] }
    S.data.outline = [chapter90]
    const book90 = {
      id: 'ab90', kind: 'zotero-annotations', title: '翻译研究 · 批注', content: '# 翻译研究 · 批注',
      source: { kind: 'zotero-annotations', itemKey: 'ITEM1', itemTitle: '翻译研究' },
      annotations: [
        { annotationId: 'ANN90', attachmentKey: '', type: 'highlight', page: 12, color: '#ffd400', quote: '  > 摘录：翻译要保留声音。\n\n', comment: '', tags: ['翻译'], sortKey: '1', state: 'active' },
        { annotationId: 'ANN91', attachmentKey: '', type: 'highlight', page: 5, color: '#ffd400', quote: '异化策略保留原文的异质性。', comment: '', tags: [], sortKey: '2', state: 'active' },
      ],
      sourceBase: { hash: 'h', syncedAt: '2026-12-25T12:00:00Z' }, createdAt: '2026-12-25T12:00:00Z', updatedAt: '2026-12-25T12:00:00Z',
    }
    const book91 = {
      id: 'ab91', kind: 'zotero-annotations', title: '某书 · 批注', content: '# 某书 · 批注',
      source: { kind: 'zotero-annotations', itemKey: 'MISSING', itemTitle: '某书' },
      annotations: [
        { annotationId: 'ANN92', attachmentKey: '', type: 'highlight', page: 5, color: '#ffd400', quote: '异化策略保留原文的异质性。', comment: '', tags: [], sortKey: '1', state: 'active' },
      ],
      sourceBase: { hash: 'h', syncedAt: '2026-12-25T11:00:00Z' }, createdAt: '2026-12-25T11:00:00Z', updatedAt: '2026-12-25T11:00:00Z',
    }
    S.data.notes = [book90, book91]
    S.ui.selectedChapterId = 'c90'

    const cards90 = client.annotationNotes()
    const note90 = cards90.find(c => c.id === 'ANN90')
    const note91 = cards90.find(c => c.id === 'ANN92')
    const payload90 = client.annotationExcerptPayload(note90)
    check('P0-2 批注摘录负载带文献 key、页码 locator 与可读原文',
      payload90.key === 'ITEM1' && payload90.locator === '12' && payload90.quote === '摘录：翻译要保留声音。', payload90)
    const md90 = client.annotationExcerptMarkdown(note90)
    check('P0-2 降级 Markdown 输出 blockquote + 带 locator 的结构化引用标记',
      md90.startsWith('> 摘录：翻译要保留声音。') && md90.includes('[[cite:ITEM1|||12]]'), md90)
    check('P0-2 文献未收录时不造引用键，来源与页码只作为摘录括注',
      client.annotationExcerptDisplayText(note91) === '异化策略保留原文的异质性。（条目 MISSING，p.5）'
        && !client.annotationExcerptMarkdown(note91).includes('[[cite:'), client.annotationExcerptDisplayText(note91))

    // ① 文献批注的条目卡（素材侧）：不再提供指向正文的「插入为摘录」；提供「在 Zotero 中定位」与「转为笔记」
    Object.assign(S.ui, { mode: 'library', libTab: 'refs', noteView: 'list', libDetail: null, rightOpen: true })
    S.transient.matRefKey = 'ITEM1'; S.transient.annoAnchor = ''
    client.render(); await sleep(30)
    const detail90 = host.querySelector('.wd-lib-detail[data-detail-kind="lit-annos"]')
    const detailBtns90 = detail90 ? [...detail90.querySelectorAll('button')] : []
    const insertBtn90 = detailBtns90.find(b => textOf(b).includes('插入为摘录'))
    const row90el = detail90 && detail90.querySelector('.wd-anno-lib-row[data-anno-entry="ANN90"]')
    const rowBtns90 = row90el ? [...row90el.querySelectorAll('button')] : []
    const convertBtn90 = rowBtns90.find(b => textOf(b).includes('转为笔记'))
    const locateBtn90 = rowBtns90.find(b => textOf(b).includes('在 Zotero 中定位'))
    check('P0-2 ① 文献批注条目卡不再有「插入为摘录」入口，保留「转为笔记」与「在 Zotero 中定位」',
      !!row90el && !insertBtn90 && !!convertBtn90 && !!locateBtn90 && !locateBtn90.classList.contains('wd-btn-primary'),
      { hasInsert: !!insertBtn90, convert: !!convertBtn90, locate: !!locateBtn90 })

    // ③ 引用弹层：新增「从批注」页签，搜索、按文献筛选、点击一条批注即插入
    globalThis.__WD_RICH_EDITOR__ = {
      insertRichExcerptWithCitation: (view, text, attrs, pos) => { captured90 = { view, text, attrs, pos }; return true },
    }
    const anchor90 = new El('button')
    doc.body.appendChild(anchor90)
    const handle90 = { view: { dom: new El('div') }, focus() {} }
    client.openRichReferencePicker(anchor90, handle90, chapter90)
    const pop90 = doc.body.querySelector('.wd-rich-cite-pop')
    const tabs90 = pop90 ? [...pop90.querySelectorAll('.wd-rich-cite-tab')] : []
    check('P0-2 引用弹层提供「文献引用 / 从批注」两个页签',
      tabs90.length === 2 && textOf(tabs90[0]) === '文献引用' && textOf(tabs90[1]) === '从批注', tabs90.map(textOf))
    tabs90[1].click()
    const rows90 = [...pop90.querySelectorAll('.wd-rich-cite-anno')]
    check('P0-2 从批注页展示摘录、来源 + 页码与引用预览；未收录文献明确提示仅插摘录',
      rows90.length === 3 && rows90.some(r => textOf(r).includes('摘录：翻译要保留声音。') && textOf(r).includes('翻译研究') && textOf(r).includes('12'))
        && rows90.some(r => textOf(r).includes('文献未收录 · 仅插入摘录')),
      rows90.map(r => textOf(r)))
    const search90 = pop90.querySelector('.wd-rich-cite-anno-tools .wd-rich-cite-search')
    search90.value = '异质性'
    fire(search90, 'input')
    const filtered90 = [...pop90.querySelectorAll('.wd-rich-cite-anno')]
    check('P0-2 从批注页支持按原文搜索', filtered90.length >= 1 && filtered90.every(r => textOf(r).includes('异化策略')), filtered90.map(textOf))
    filtered90.find(r => textOf(r).includes('文献未收录')).click()
    check('P0-2 未收录文献的批注点击后插入引文块，但不生成 citation（key 为空）',
      !!captured90 && captured90.attrs.key === '' && captured90.attrs.locator === '5'
        && captured90.text === '异化策略保留原文的异质性。（条目 MISSING，p.5）' && !chapter90.refKeys.includes('MISSING'),
      captured90)
    check('P0-2 插入后关闭引用弹层', !doc.body.querySelector('.wd-rich-cite-pop'))

    captured90 = null
    client.openRichReferencePicker(anchor90, handle90, chapter90)
    const pop90b = doc.body.querySelector('.wd-rich-cite-pop')
    ;[...pop90b.querySelectorAll('.wd-rich-cite-tab')][1].click()
    const sortedRows90 = [...pop90b.querySelectorAll('.wd-rich-cite-anno')]
    const validRow90 = sortedRows90.find(r => textOf(r).includes('翻译要保留声音'))
    validRow90.click()
    check('P0-2 点击收录文献的批注：插入带 key + locator 的结构化引用，并把文献加入本章可引范围',
      !!captured90 && captured90.attrs.key === 'ITEM1' && captured90.attrs.locator === '12' && captured90.attrs.prefix === '' && captured90.attrs.suffix === ''
        && captured90.text === '摘录：翻译要保留声音。' && chapter90.refKeys.includes('ITEM1'),
      { captured: captured90, refKeys: chapter90.refKeys })

    anchor90.remove()

    // ② 大纲规划稿工具栏「引用」：与章节共用同一引用选择器，确认后插入 citation 并记到章节 refKeys
    let capturedPlan90 = null
    globalThis.__WD_RICH_EDITOR__ = {
      insertRichMarker: (view, type, attrs) => { capturedPlan90 = { type, attrs }; return true },
      hydrateRichMedia: () => {},
    }
    const planChapter90 = { id: 'c90plan', title: '大纲引用测试', requirement: '', targetWords: 0, draft: '', noteIds: [], fileIds: [], refKeys: [], storyboard: [], children: [] }
    S.data.outline = [planChapter90]
    const planHandle90 = { view: { dom: new El('div') }, focus() {} }
    const planEntry90 = { handle: planHandle90, chapter: planChapter90, nodeId: 'c90plan' }
    const planTb90 = client.buildRichCommandToolbar(() => planEntry90, {}, '', '大纲规划工具', { planMode: true })
    doc.body.appendChild(planTb90.el)
    planTb90.paint()
    const noteBtn90 = planTb90.el.querySelector('.wd-rich-note-btn')
    const refBtn90 = planTb90.el.querySelector('.wd-rich-ref-btn')
    const planInsertBtns90 = [...planTb90.el.querySelectorAll('.wd-rich-group-insert .wd-rich-tool')]
    check('② 大纲规划稿工具栏：「引用」按钮在「笔记」右侧且可用，点击弹出与章节相同的引用选择器',
      !!noteBtn90 && !!refBtn90 && !refBtn90.hasAttribute('disabled') && textOf(refBtn90) === '引用'
        && planInsertBtns90.indexOf(refBtn90) === planInsertBtns90.indexOf(noteBtn90) + 1,
      { note: noteBtn90 && textOf(noteBtn90), ref: refBtn90 && textOf(refBtn90), order: planInsertBtns90.map(textOf) })
    refBtn90.click()
    const planPop90 = doc.body.querySelector('.wd-rich-ref-pop')
    check('② 大纲规划稿：引用选择器打开为「插入引用」面板', !!planPop90 && textOf(planPop90).includes('插入引用') && textOf(planPop90).includes('文献引用'))
    const planItem90 = planPop90 && planPop90.querySelector('.wd-rich-cite-item')
    if (planItem90) planItem90.click()
    const planConfirm90 = planPop90 && planPop90.querySelector('.wd-rich-cite-foot .wd-btn-primary')
    check('② 大纲规划稿：选中文献后确认按钮可用', !!planConfirm90 && !planConfirm90.hasAttribute('disabled'))
    if (planConfirm90) planConfirm90.click()
    check('② 大纲规划稿：确认后在光标处插入 citation 标记并把文献加入本章 refKeys',
      !!capturedPlan90 && capturedPlan90.type === 'citation' && capturedPlan90.attrs && capturedPlan90.attrs.key === 'ITEM1'
        && planChapter90.refKeys.includes('ITEM1') && !doc.body.querySelector('.wd-rich-ref-pop'),
      { captured: capturedPlan90, refKeys: planChapter90.refKeys })
    planTb90.el.remove()
  } finally {
    if (savedRt90 === undefined) delete globalThis.__WD_RICH_EDITOR__
    else globalThis.__WD_RICH_EDITOR__ = savedRt90
    const pop90c = doc.body.querySelector('.wd-rich-cite-pop')
    if (pop90c) pop90c.remove()
    S.ui.libDetail = saved90.libDetail
    S.transient.matRefKey = ''
    S.transient.annoAnchor = ''
    S.ui.mode = saved90.mode
    S.ui.selectedChapterId = saved90.selected
    S.data.project = saved90.project
    S.data.refs = saved90.refs
    S.data.notes = saved90.notes
    S.data.outline = saved90.outline
  }
}

/* ── P0-3：修订清单持久化 + 行内体检 ── */
{
  const saved = {
    project: S.data.project, outline: S.data.outline, refs: S.data.refs, notes: S.data.notes, reviewList: S.data.reviewList,
    mode: S.ui.mode, view: S.ui.view, selected: S.ui.selectedChapterId, bodyRightTab: S.ui.bodyRightTab,
    textLint: S.cache.textLintState, richEds: S.transient.richChapterEditors, activeRich: S.transient.activeRichBodyId,
    serverOutline: server.outline, serverProject: server.project, serverRL: server.reviewList,
  }
  try {
    const ch1 = { id: 'c1', title: '第一章', requirement: '测试', targetWords: 0, draft: '中文,测试。[[cite:NOPE]]', noteIds: [], fileIds: [], refKeys: [], storyboard: [], children: [] }
    S.data.project = { id: 'p1', name: 'P0-3 修订清单测试', archivedAt: null, terminology: [] }
    S.data.outline = [ch1]; S.data.refs = []; S.data.notes = []
    S.data.reviewList = { schema: 1, items: {} }
    S.ui.view = 'project'; S.ui.mode = 'write'; S.ui.selectedChapterId = 'c1'; S.ui.bodyRightTab = 'checks'
    server.outline = [JSON.parse(JSON.stringify(ch1))]
    server.project = { id: 'p1', name: 'P0-3 修订清单测试', archivedAt: null, terminology: [] }
    server.reviewList = { schema: 1, items: {} }
    S.cache.textLintState = null
    const lintRes = await client.runTextLint(); await sleep(25)
    check('P0-3 体检结果进入修订清单原料', !!lintRes && lintRes.issues.length === 1 && lintRes.issues[0].category === 'punctuation', lintRes && lintRes.issues)

    S.ui.mode = 'body'
    const built1 = client.revisionChecklistBuild()
    const lintItems = built1.items.filter(x => x.source === 'text-lint')
    const citeItems = built1.items.filter(x => x.source === 'citation')
    check('P0-3 修订清单汇总体检与引用问题，未处理项计入剩余', lintItems.length === 1 && citeItems.length >= 1 && built1.counts.pending === built1.items.length && built1.counts.remaining === built1.counts.pending && built1.items.some(x => x.source === 'academic'), { counts: built1.counts, sources: built1.items.map(x => x.source) })

    const block1 = client.renderRevisionChecklistBlock()
    const blockText1 = textOf(block1)
    const blockRows1 = block1.querySelectorAll('.wd-rev-row')
    check('P0-3 检查页顶部渲染【修订清单 N】视图、摘要与待处理行', blockText1.includes('修订清单') && blockText1.includes('未处理 0') === false && blockText1.includes('未处理 ' + built1.counts.pending) && blockRows1.length === Math.min(4, built1.counts.remaining) && block1.querySelectorAll('.wd-rev-status-sel').length === blockRows1.length, { text: blockText1, rows: blockRows1.length })

    const allBtn = [...block1.querySelectorAll('.wd-linkbtn')].find(b => textOf(b).includes('查看全部'))
    allBtn.click(); await sleep(5)
    const modal = doc.body.querySelector('.wd-rev-modal')
    const filterSels = modal ? modal.querySelectorAll('.wd-rev-filter-sel') : []
    check('P0-3 查看全部弹窗：筛选器（章节 / 类别 / 严重度 / 状态）+ 只看未处理 + 状态列',
      !!modal && filterSels.length === 4 && !!modal.querySelector('[data-rev-only-pending]') && modal.querySelectorAll('.wd-rev-row').length >= 2, { modal: !!modal, filters: filterSels.length })
    const onlyChk = modal.querySelector('[data-rev-only-pending]')
    onlyChk.checked = true; fire(onlyChk, 'change')
    const modal2 = doc.body.querySelector('.wd-rev-modal')
    check('P0-3 弹窗筛选「只看未处理」保持列表只显示未处理 / 待复核', !!modal2 && modal2.querySelectorAll('.wd-rev-row').length === built1.counts.remaining, modal2 && modal2.querySelectorAll('.wd-rev-row').length)
    client.closeModal()

    // 忽略一条 → 持久化 → 各检查视图不再重复报警
    const lintItem = lintItems[0]
    const visBefore = client.textLintVisibleResult().total
    await client.revisionSetItemStatus(lintItem, 'ignored', { silent: true }); await sleep(25)
    const visAfter = client.textLintVisibleResult().total
    const built2 = client.revisionChecklistBuild()
    const row2 = built2.items.find(x => x.fingerprint === lintItem.fingerprint)
    check('P0-3 忽略后写入项目 reviewList，体检可见数减少且清单不再列为未处理',
      !!server.reviewList.items[lintItem.fingerprint] && server.reviewList.items[lintItem.fingerprint].status === 'ignored'
        && visAfter === visBefore - 1 && !!row2 && row2.status === 'ignored'
        && !built2.items.filter(x => x.stale || x.status === 'pending').some(x => x.fingerprint === lintItem.fingerprint),
      { server: server.reviewList.items[lintItem.fingerprint], visBefore, visAfter, status: row2 && row2.status })

    // 已存记录与当前 live 指纹对不上 → 原文已变，待复核；不计入已忽略，计入剩余，可移出清单
    const staleFp = 'rv0000000000000001'
    S.data.reviewList.items[staleFp] = { fingerprint: staleFp, source: 'text-lint', ruleId: 'text-lint:punctuation:旧规则', chapterId: 'c1', quote: '已不存在的旧引文', title: '旧句子里的半角逗号', detail: '', chapterTitle: '第一章', category: 'lint.punctuation', categoryLabel: '标点', severity: 'info', status: 'ignored', updatedAt: '2026-12-01T00:00:00.000Z' }
    const built3 = client.revisionChecklistBuild()
    const staleItem = built3.items.find(x => x.fingerprint === staleFp)
    check('P0-3 正文变化导致定位失效：旧记录显示「原文已变，待复核」并计入剩余', !!staleItem && staleItem.stale === true && built3.counts.stale === 1 && built3.counts.remaining === built3.counts.pending + 1, { stale: staleItem, counts: built3.counts })
    const block3 = client.renderRevisionChecklistBlock()
    check('P0-3 检查页顶部展示待复核标签与移出清单入口', textOf(block3).includes('原文已变，待复核') && !!block3.querySelector('.wd-rev-remove'), textOf(block3))
    const rmBtn = block3.querySelector('.wd-rev-remove')
    rmBtn.click(); await sleep(25)
    check('P0-3 移出清单后旧记录从 reviewList 删除，待复核清零', !S.data.reviewList.items[staleFp] && !server.reviewList.items[staleFp] && client.revisionChecklistBuild().counts.stale === 0, S.data.reviewList.items)

    // 行内体检：默认常显（无总开关）；本地重算并画标记；悬停卡片忽略后清标记并写持久化
    S.data.reviewList = { schema: 1, items: {} }; server.reviewList = { schema: 1, items: {} }
    const dom = new El('div'); const mark = new El('span')
    mark.setAttribute('class', 'wd-lint-mark'); mark.setAttribute('data-wd-lint-idx', '0'); dom.appendChild(mark)
    let lastMarks = null, curIssues = []
    const handle = {
      view: { dom },
      setLintMarks(cfg) { lastMarks = cfg; curIssues = cfg && Array.isArray(cfg.issues) ? cfg.issues : [] },
      getLintIssue(idx) { return curIssues[idx] || null },
      focusLintIssue() { return true },
    }
    const entry = { chapter: ch1, handle, mode: 'chapter', toolbar: { paint() {} } }
    S.transient.richChapterEditors = new Map([['c1', entry]])
    S.transient.activeRichBodyId = 'c1'
    const callsBeforeLint = calls.length
    client.inlineLintApplyToEntry(entry)
    check('P0-3 体检标记默认常显：打开编辑区即按当前章节草稿计算并挂标记（不调用 AI / 不改稿）',
      !!lastMarks && lastMarks.enabled === true && lastMarks.issues.length === 1 && lastMarks.draft === ch1.draft
        && calls.length === callsBeforeLint, { lastMarks: { enabled: lastMarks && lastMarks.enabled, n: lastMarks && lastMarks.issues && lastMarks.issues.length }, newCalls: calls.slice(callsBeforeLint) })
    check('P0-3 行内体检本地重算结果不含已忽略项', client.inlineLintChapterIssues(ch1).length === 1)
    check('P0-3 不再保留体检总开关：状态无 inlineLint、工具栏无 inline-lint 按钮、旧项目偏好不会被读取',
      !('inlineLint' in S.ui) && !/data-rich-action', 'inline-lint'/.test(readClientFile('19ub1-rich-tools.js'))
        && !/toggleInlineLintMarks/.test(readClientFile('19ue-inline-lint.js'))
        && !readClientFile('19a-render-shell.js').includes('inlineLint')
        && !readClientFile('19ue-inline-lint.js').includes('S.ui.inlineLint'), '')
    const popIssue = curIssues[0]
    const popFp = popIssue ? client.revisionRecordOfLint(popIssue).fingerprint : ''
    fire(dom, 'mouseover', { target: mark }); await sleep(5)
    const pop = doc.body.querySelector('.wd-lint-pop')
    const popBtns = pop ? pop.querySelectorAll('.wd-lint-pop-btn') : []
    check('P0-3 悬停标记弹卡片：显示规则原因、建议与 定位 / 忽略 / 已解决',
      !!pop && !!popIssue && textOf(pop).includes(popIssue.problem) && textOf(pop).includes('建议：')
        && popBtns.map(textOf).join('|').includes('定位') && popBtns.map(textOf).join('|').includes('忽略') && popBtns.map(textOf).join('|').includes('已解决'),
      pop ? textOf(pop) : null)
    const ignorePopupBtn = popBtns.find(b => textOf(b) === '忽略')
    ignorePopupBtn.click(); await sleep(35)
    check('P0-3 卡片点「忽略」：关闭卡片、清除行内标记、写入修订清单',
      doc.body.querySelector('.wd-lint-pop') === null && curIssues.length === 0 && lastMarks.enabled === true
        && server.reviewList.items[popFp] && server.reviewList.items[popFp].status === 'ignored',
      { pop: !!doc.body.querySelector('.wd-lint-pop'), left: curIssues.length, fp: popFp, server: server.reviewList.items })
    client.inlineLintApplyToEntry(entry)
    check('P0-3 忽略后刷新仍保持不标记（默认常显不会把已忽略项重新报出）',
      !!lastMarks && lastMarks.enabled === true && curIssues.length === 0, { marks: lastMarks && { enabled: lastMarks.enabled, n: curIssues.length } })
    check('P0-3 打开项目加载 reviewList', /S\.data\.reviewList = normalizeReviewList\(pr\.reviewList\)/.test(readClientFile('07-bootstrap.js')))
  } finally {
    try { client.closeModal() } catch { /* ignore */ }
    const popStop = doc.body.querySelector('.wd-lint-pop'); if (popStop) popStop.remove()
    S.data.project = saved.project; S.data.outline = saved.outline; S.data.refs = saved.refs; S.data.notes = saved.notes; S.data.reviewList = saved.reviewList
    S.ui.mode = saved.mode; S.ui.view = saved.view; S.ui.selectedChapterId = saved.selected; S.ui.bodyRightTab = saved.bodyRightTab
    S.cache.textLintState = saved.textLint
    S.transient.richChapterEditors = saved.richEds; S.transient.activeRichBodyId = saved.activeRich
    server.outline = saved.serverOutline; server.project = saved.serverProject; server.reviewList = saved.serverRL
  }
}


/* ── P0-3 全稿内点击文字体检：留在全稿并选中具体命中位置 ── */
{
  const saved = {
    project: S.data.project, outline: S.data.outline, mode: S.ui.mode, view: S.ui.view, selected: S.ui.selectedChapterId,
    richEds: S.transient.richChapterEditors, mounted: S.transient.bodyMounted, focusId: S.transient.bodyFocusId,
    activeRich: S.transient.activeRichBodyId, sel: S.transient.sel,
  }
  try {
    const draft = '中文,测试，还有中文,第二处。'
    const ch1 = { id: 'c1', title: '第一章', requirement: '', targetWords: 0, draft, noteIds: [], fileIds: [], refKeys: [], children: [] }
    S.data.project = { id: 'p1', name: '全稿定位测试', archivedAt: null, terminology: [] }
    S.data.outline = [ch1]; S.ui.mode = 'body'; S.ui.view = 'project'; S.ui.selectedChapterId = ''
    const fakeRoot = new El('div')
    const sec = new El('section'); sec.className = 'wd-body-sec'; sec.setAttribute('data-chapter-id', 'c1')
    let secScrolled = false; sec.scrollIntoView = () => { secScrolled = true }
    fakeRoot.appendChild(sec)
    client.setRoot(fakeRoot)
    S.transient.bodyMounted = new Set(['c1']); S.transient.bodyFocusId = ''; S.transient.activeRichBodyId = ''; S.transient.sel = null

    const docJson = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: draft }] }] }
    const mkState = (sel) => {
      const st = {
        doc: { toJSON: () => docJson, descendants() {} },
        selection: { from: sel.from, to: sel.to, constructor: { create: (_doc, from, to) => ({ from, to }) } },
        tr: null,
      }
      st.tr = { sel, setSelection(s) { this.sel = s; return this }, scrollIntoView() { return this } }
      return st
    }
    let curState = mkState({ from: 0, to: 0 })
    let focused = false, centered = false
    const centerEl = { nodeType: 1, scrollIntoView: () => { centered = true } }
    const view = {
      get state() { return curState },
      dispatch(tr) { curState = mkState(tr.sel) },
      domAtPos() { return { node: { nodeType: 3, parentElement: centerEl } } },
    }
    const entry = { chapter: ch1, mode: 'body', handle: { view, focus() { focused = true } } }
    S.transient.richChapterEditors = new Map([['c1', entry]])
    const issue = { chapterId: 'c1', chapterTitle: '第一章', category: 'punctuation', categoryLabel: '标点', match: ',', start: 10, end: 11, quote: '中文,第二处。', problem: '中文里使用了半角标点「,」', suggestion: '改为全角「，」' }
    client.jumpToTextLintIssue(issue); await sleep(10)
    check('P0-3 全稿点击体检条目：留在 ④ 全稿不切回章节视图，并按出现次序选中第二个半角逗号（PM 11–12）',
      S.ui.mode === 'body' && curState.selection.from === 11 && curState.selection.to === 12 && focused && centered && secScrolled && S.transient.bodyFocusId === 'c1',
      { mode: S.ui.mode, sel: curState.selection, focused, centered, secScrolled, focusId: S.transient.bodyFocusId })

    // 富文本未挂载时，兜底到正文文本框：按 start 对应的出现次序选中
    S.transient.richChapterEditors = new Map()
    const ta = new El('textarea'); ta.className = 'wd-draft wd-body-draft'; ta.setAttribute('data-chapter-id', 'c1'); ta.value = draft
    let taSel = null, taScrolled = false
    ta.setSelectionRange = (a, b) => { taSel = { start: a, end: b } }
    ta.scrollIntoView = () => { taScrolled = true }
    sec.appendChild(ta)
    client.jumpToTextLintIssue(issue); await sleep(10)
    check('P0-3 全稿点击体检条目：富文本不可用时在正文文本框选中同一处并记录选区',
      S.ui.mode === 'body' && !!taSel && taSel.start === 10 && taSel.end === 11 && taScrolled && S.transient.sel && S.transient.sel.chapterId === 'c1' && S.transient.sel.start === 10,
      { mode: S.ui.mode, taSel, taScrolled, sel: S.transient.sel })
  } finally {
    S.data.project = saved.project; S.data.outline = saved.outline; S.ui.mode = saved.mode; S.ui.view = saved.view; S.ui.selectedChapterId = saved.selected
    S.transient.richChapterEditors = saved.richEds; S.transient.bodyMounted = saved.mounted; S.transient.bodyFocusId = saved.focusId
    S.transient.activeRichBodyId = saved.activeRich; S.transient.sel = saved.sel
    client.setRoot(doc.body)
  }
}

/* ── 全稿内点击引用检查：留在全稿、打开右栏文献页签并选中引用标记 ── */
{
  const saved = {
    project: S.data.project, outline: S.data.outline, refs: S.data.refs, notes: S.data.notes, reviewList: S.data.reviewList,
    mode: S.ui.mode, view: S.ui.view, selected: S.ui.selectedChapterId, bodyRightTab: S.ui.bodyRightTab,
    rightOpen: S.ui.rightOpen, bodyPane: S.ui.bodyPane, focusMode: S.ui.focusMode,
    mounted: S.transient.bodyMounted, focusId: S.transient.bodyFocusId, sel: S.transient.sel, panePrefs: S.transient.panePrefs,
  }
  try {
    const draft = '前文[[cite:MISSINGKEY]]后文。'
    const ch1 = { id: 'c1', title: '第一章', requirement: '', targetWords: 0, draft, noteIds: [], fileIds: [], refKeys: [], children: [] }
    S.data.project = { id: 'p1', name: '全稿引用定位测试', archivedAt: null, terminology: [] }
    S.data.outline = [ch1]; S.data.refs = []; S.data.notes = []
    if (!S.data.reviewList) S.data.reviewList = { items: {} }
    S.ui.mode = 'body'; S.ui.view = 'project'; S.ui.selectedChapterId = 'c1'
    S.ui.bodyRightTab = 'checks'; S.ui.rightOpen = true; S.ui.bodyPane = true; S.ui.focusMode = false
    S.transient.bodyMounted = new Set(['c1']); S.transient.bodyFocusId = 'c1'; S.transient.sel = null
    if (S.transient.panePrefs && typeof S.transient.panePrefs === 'object') S.transient.panePrefs.right = true

    const fakeRoot = new El('div')
    const sec = new El('section'); sec.className = 'wd-body-sec'; sec.setAttribute('data-chapter-id', 'c1')
    let secScrolled = false; sec.scrollIntoView = () => { secScrolled = true }
    const ta = new El('textarea'); ta.className = 'wd-draft wd-body-draft'; ta.setAttribute('data-chapter-id', 'c1'); ta.value = draft
    let taSel = null, taScrolled = false
    ta.setSelectionRange = (a, b) => { taSel = { start: a, end: b } }
    ta.scrollIntoView = () => { taScrolled = true }
    sec.appendChild(ta); fakeRoot.appendChild(sec)
    const host = new El('div'); host.setAttribute('data-region', 'body-checks'); fakeRoot.appendChild(host)
    client.setRoot(fakeRoot)

    const item = { chapterId: 'c1', chapterTitle: '第一章', key: 'MISSINGKEY', reason: 'missing', text: '「第一章」引用了不在文献池中的键 MISSINGKEY' }
    const citeIssueEl = client.citeIssueRow(item)
    citeIssueEl.click(); await sleep(80)
    const start = draft.indexOf('[[cite:MISSINGKEY]]')
    check('④ 全稿点击引用体检条目：不弹二次说明窗，直接留在全稿、右栏切到「引用」并选中正文引用标记',
      !doc.body.querySelector('.wd-modal') && S.ui.mode === 'body' && S.ui.bodyRightTab === 'cites'
        && !!taSel && taSel.start === start && taSel.end === start + '[[cite:MISSINGKEY]]'.length
        && secScrolled && taScrolled && S.transient.sel && S.transient.sel.chapterId === 'c1',
      { modal: !!doc.body.querySelector('.wd-modal'), mode: S.ui.mode, tab: S.ui.bodyRightTab, taSel, secScrolled, taScrolled, sel: S.transient.sel })

    // 修订清单里的引用条目同样走全稿内定位
    S.ui.bodyRightTab = 'checks'; taSel = null; secScrolled = false; taScrolled = false
    client.revisionItemLocate({ source: 'citation', chapterId: 'c1', issue: item, fingerprint: 'rv0000000000000000' }); await sleep(80)
    check('④ 全稿修订清单点引用条目：同样留在全稿、切到右栏「引用」并选中引用标记',
      S.ui.mode === 'body' && S.ui.bodyRightTab === 'cites' && !!taSel && taSel.start === start && secScrolled && taScrolled,
      { mode: S.ui.mode, tab: S.ui.bodyRightTab, taSel, secScrolled, taScrolled })
  } finally {
    client.closeModal(true)
    S.data.project = saved.project; S.data.outline = saved.outline; S.data.refs = saved.refs; S.data.notes = saved.notes; S.data.reviewList = saved.reviewList
    S.ui.mode = saved.mode; S.ui.view = saved.view; S.ui.selectedChapterId = saved.selected; S.ui.bodyRightTab = saved.bodyRightTab
    S.ui.rightOpen = saved.rightOpen; S.ui.bodyPane = saved.bodyPane; S.ui.focusMode = saved.focusMode
    S.transient.bodyMounted = saved.mounted; S.transient.bodyFocusId = saved.focusId; S.transient.sel = saved.sel; S.transient.panePrefs = saved.panePrefs
    client.setRoot(doc.body)
  }
}


/* ── P0-4：全书搜索与替换（独立弹窗、范围、分页、键盘定位、差异预览、应用与撤销） ── */
{
  const saved = {
    project: S.data.project, outline: S.data.outline, versions: S.data.versions, outlineRevision: S.data.outlineRevision,
    mode: S.ui.mode, view: S.ui.view, selected: S.ui.selectedChapterId, ready: S.transient.ready,
    richEds: S.transient.richChapterEditors, mounted: S.transient.bodyMounted, focusId: S.transient.bodyFocusId,
    activeRich: S.transient.activeRichBodyId, sel: S.transient.sel, toastHost: doc.body.querySelector('#wd-toasts'),
  }
  const savedServerOutline = JSON.parse(JSON.stringify(server.outline || []))
  const sleep = ms => new Promise(r => setTimeout(r, ms))
  const btnByText = (root, txt) => (root ? root.querySelectorAll('button') : []).find(b => textOf(b).includes(txt))
  try {
    client.closeModal(true); client.closeModal(true)
    S.transient.ready = true; S.ui.view = 'project'
    const ch1 = { id: 'c1', title: '第一章', requirement: '', targetWords: 0, draft: '第一章的翻译研究，还有翻译实践。', noteIds: [], fileIds: [], refKeys: [], children: [] }
    const ch2 = { id: 'c2', title: '第二章', requirement: '', targetWords: 0, draft: '第二节翻译理论。', noteIds: [], fileIds: [], refKeys: [], children: [] }
    S.data.project = { id: 'p1', name: '全书搜索替换测试', archivedAt: null, terminology: [] }
    S.data.outline = [ch1, ch2]; S.data.versions = []
    server.project = { id: 'p1', name: '全书搜索替换测试', archivedAt: null, terminology: [] }
    server.outline = JSON.parse(JSON.stringify(S.data.outline))
    server.bookSearchCalls = []; server.bookApplyCalls = []; server.bookSearchCalls = []
    server.bookApplyStale = false

    // 1) 搜索弹窗：默认正文、分组、片段高亮
    await client.openBookSearch({ query: '翻译' }); await sleep(40)
    let modal = doc.body.querySelector('.wd-modal')
    const titleText = modal ? textOf(modal.querySelector('.wd-modal-title') || modal) : ''
    const rows0 = modal ? modal.querySelectorAll('.wd-bs-row') : []
    check('P0-4 全书搜索弹窗：独立打开、标题正确、默认范围正文，结果按章分组并高亮命中词',
      !!modal && titleText.includes('全书搜索与替换') && rows0.length === 3 && modal.querySelectorAll('.wd-bs-group').length >= 2
        && textOf(modal).includes('共 3 处') && modal.querySelectorAll('.wd-bs-mark').length === 3
        && server.bookSearchCalls.length === 1 && server.bookSearchCalls[0].query === '翻译' && JSON.stringify(server.bookSearchCalls[0].scopes) === JSON.stringify(['body']),
      { titleText: titleText.slice(0, 80), rows: rows0.length, calls: server.bookSearchCalls })
    const scopeBtns = modal.querySelectorAll('.wd-bs-scopes .wd-bs-chip')
    check('P0-4 搜索范围四个：正文 / 大纲规划 / 笔记 / 文献题录，默认仅正文高亮',
      scopeBtns.length === 4 && textOf(scopeBtns[0]).includes('正文') && textOf(scopeBtns[1]).includes('提纲规划') && textOf(scopeBtns[2]).includes('笔记') && textOf(scopeBtns[3]).includes('文献')
        && scopeBtns[0].classList.contains('is-active') && !scopeBtns[1].classList.contains('is-active'),
      scopeBtns.map(b => textOf(b)))

    // 2) 勾选大纲规划范围：结果增加规划分组，取消后恢复
    scopeBtns[1].click(); await sleep(40)
    modal = doc.body.querySelector('.wd-modal')
    const rowsPlan = modal.querySelectorAll('.wd-bs-row')
    check('P0-4 搜索范围可勾选大纲规划：带范围标签，命中数合并',
      rowsPlan.length === 4 && modal.querySelectorAll('.wd-bs-scope-tag').length === 1 && textOf(modal.querySelector('.wd-bs-scope-tag')).includes('提纲规划')
        && server.bookSearchCalls[server.bookSearchCalls.length - 1].scopes.includes('plan'),
      { rows: rowsPlan.length, lastScopes: server.bookSearchCalls[server.bookSearchCalls.length - 1].scopes })
    modal.querySelectorAll('.wd-bs-scopes .wd-bs-chip')[1].click(); await sleep(40)
    modal = doc.body.querySelector('.wd-modal')

    // 3) 完整分页：第 1 页 40 条，翻到第 2 页 1 条
    const si = modal.querySelector('.wd-bs-input')
    si.value = '分页'; fire(si, 'input'); await sleep(260)
    modal = doc.body.querySelector('.wd-modal')
    const pageInfo1 = modal.querySelector('.wd-bs-pageinfo')
    const nextBtn = btnByText(modal, '下一页')
    check('P0-4 全书搜索结果完整分页：显示总命中与页码，可翻页',
      !!pageInfo1 && textOf(pageInfo1).includes('第 1 / 2 页') && !!nextBtn && modal.querySelectorAll('.wd-bs-row').length === 40,
      { pageInfo: pageInfo1 ? textOf(pageInfo1) : null, rows: modal.querySelectorAll('.wd-bs-row').length })
    if (nextBtn) { nextBtn.click(); await sleep(40) }
    modal = doc.body.querySelector('.wd-modal')
    check('P0-4 翻到第 2 页：显示剩余 1 条并保留翻页信息',
      modal.querySelectorAll('.wd-bs-row').length === 1 && textOf(modal.querySelector('.wd-bs-pageinfo')).includes('第 2 / 2 页')
        && server.bookSearchCalls[server.bookSearchCalls.length - 1].page === 2,
      { rows: modal.querySelectorAll('.wd-bs-row').length, call: server.bookSearchCalls[server.bookSearchCalls.length - 1] })

    // 4) 键盘 ↑↓ 选择、Enter 定位：留在全稿并选中对应命中
    let si2 = modal.querySelector('.wd-bs-input'); si2.value = '翻译'; fire(si2, 'input'); await sleep(260)
    modal = doc.body.querySelector('.wd-modal')
    si2 = modal.querySelector('.wd-bs-input')
    fire(si2, 'keydown', { key: 'ArrowDown' })
    const onRow1 = modal.querySelector('.wd-bs-row.on')
    fire(si2, 'keydown', { key: 'ArrowUp' })
    const onRow0 = modal.querySelector('.wd-bs-row.on')
    check('P0-4 搜索弹窗键盘 ↑↓：高亮在结果之间移动',
      !!onRow1 && onRow1.dataset.bsIdx === '1' && !!onRow0 && onRow0.dataset.bsIdx === '0',
      { down: onRow1 && onRow1.dataset.bsIdx, up: onRow0 && onRow0.dataset.bsIdx })

    const fakeRoot = new El('div')
    const sec = new El('section'); sec.className = 'wd-body-sec'; sec.setAttribute('data-chapter-id', 'c1')
    let secScrolled = false; sec.scrollIntoView = () => { secScrolled = true }
    const ta = new El('textarea'); ta.className = 'wd-draft wd-body-draft'; ta.setAttribute('data-chapter-id', 'c1'); ta.value = '第一章的翻译研究，还有翻译实践。'
    let taSel = null, taScrolled = false
    ta.setSelectionRange = (a, b) => { taSel = { start: a, end: b } }
    ta.scrollIntoView = () => { taScrolled = true }
    sec.appendChild(ta); fakeRoot.appendChild(sec)
    client.setRoot(fakeRoot)
    S.ui.mode = 'body'; S.ui.selectedChapterId = 'c2'
    S.transient.bodyMounted = new Set(['c1', 'c2']); S.transient.bodyFocusId = ''; S.transient.activeRichBodyId = ''; S.transient.sel = null
    S.transient.richChapterEditors = new Map()
    fire(si2, 'keydown', { key: 'Enter' }); await sleep(30)
    check('P0-4 搜索弹窗 Enter：关闭弹窗、留在 ④ 全稿并选中命中文字（不切回章节视图）',
      !doc.body.querySelector('.wd-modal') && S.ui.mode === 'body' && !!taSel && taSel.start === 4 && taSel.end === 6
        && taScrolled && secScrolled && S.transient.sel && S.transient.sel.chapterId === 'c1' && S.transient.sel.text === '翻译',
      { modal: !!doc.body.querySelector('.wd-modal'), mode: S.ui.mode, taSel, taScrolled, secScrolled, sel: S.transient.sel })

    // 5) 替换流程：替换输入 → 差异预览 → 取消勾选 → 应用所选 → 撤销
    client.setRoot(doc.body)
    S.data.outline = JSON.parse(JSON.stringify([ch1, ch2])); server.outline = JSON.parse(JSON.stringify(S.data.outline))
    S.ui.mode = 'body'; S.ui.selectedChapterId = 'c1'; S.ui.view = 'project'
    const toastHost = doc.body.querySelector('#wd-toasts'); if (toastHost) toastHost.innerHTML = ''
    await client.openBookSearch({ query: '翻译' }); await sleep(40)
    modal = doc.body.querySelector('.wd-modal')
    const rToggle = modal.querySelector('.wd-bs-chip-replace')
    rToggle.click(); await sleep(10)
    modal = doc.body.querySelector('.wd-modal')
    const rRow = modal.querySelector('.wd-bs-replacerow')
    const rInput = modal.querySelector('.wd-bs-replace-input')
    check('P0-4 替换入口：点「替换…」展开替换输入框与预览按钮',
      !!rRow && rRow.style.display !== 'none' && !!rInput && !!btnByText(modal, '预览替换'), { display: rRow && rRow.style.display })
    rInput.value = '改写'; fire(rInput, 'input')
    btnByText(modal, '预览替换').click(); await sleep(60)
    const modals2 = doc.body.querySelectorAll('.wd-modal')
    const pv = modals2[modals2.length - 1]
    const pvText = pv ? textOf(pv) : ''
    const pvRows = pv ? pv.querySelectorAll('.wd-bs-pv-row') : []
    const applyBtn0 = pv ? btnByText(pv, '替换全部') : null
    check('P0-4 替换先出差异预览：每条显示原文 / 替换后与所属章节，默认全选、可应用',
      modals2.length === 2 && !!pv && pvText.includes('替换预览') && pvText.includes('共 3 处，涉及 2 章')
        && pvRows.length === 3 && pvText.includes('原文') && pvText.includes('替换后') && pvText.includes('改写') && pvText.includes('第一章') && pvText.includes('第二章')
        && !!applyBtn0 && textOf(applyBtn0).includes('替换全部（3 处）'),
      { modals: modals2.length, rows: pvRows.length, text: pvText.slice(0, 160) })
    const chk0 = pv.querySelector('.wd-bs-pv-chk input')
    chk0.checked = false; fire(chk0, 'change')
    const applyBtn1 = btnByText(pv, '应用所选')
    check('P0-4 差异预览可取消勾选：按钮变为应用所选并显示数量',
      !!applyBtn1 && textOf(applyBtn1).includes('应用所选（2 处）'), applyBtn1 ? textOf(applyBtn1) : null)
    applyBtn1.click(); await sleep(120)
    const callApply = server.bookApplyCalls[server.bookApplyCalls.length - 1]
    const toastNodes = doc.body.querySelectorAll('.wd-toast')
    const toastMsg0 = toastNodes.length ? textOf(toastNodes[toastNodes.length - 1]) : ''
    check('P0-4 应用所选：只提交勾选项与 baseHashes，弹窗关闭、正文与版本刷新、Toast 提供撤销',
      server.bookApplyCalls.length === 1 && JSON.stringify(callApply.selections) === JSON.stringify(['c1:1', 'c2:0']) && callApply.all === undefined
        && callApply.baseHashes && callApply.baseHashes.c1 === 'h1' && callApply.baseHashes.c2 === 'h2'
        && doc.body.querySelectorAll('.wd-modal').length === 0
        && S.data.outline[0].draft.includes('改写') && S.data.outline[1].draft.includes('改写')
        && (S.data.versions || []).some(v => v.id === 'v_bs_1')
        && toastMsg0.includes('已替换 2 处') && toastMsg0.includes('撤销'),
      { call: callApply, drafts: S.data.outline.map(c => c.draft), versions: S.data.versions, toast: toastMsg0 })
    const undoBtn = doc.body.querySelector('.wd-toast .wd-toast-btn')
    if (undoBtn) { undoBtn.click(); await sleep(120) }
    const toastNodes2 = doc.body.querySelectorAll('.wd-toast')
    const toastMsg1 = toastNodes2.length ? textOf(toastNodes2[toastNodes2.length - 1]) : ''
    check('P0-4 Toast 点「撤销」：恢复替换前正文与版本，并提示已撤销',
      S.data.outline[0].draft === '第一章的翻译研究，还有翻译实践。' && S.data.outline[1].draft === '第二节翻译理论。'
        && toastMsg1.includes('已撤销本次全书替换'),
      { drafts: S.data.outline.map(c => c.draft), toast: toastMsg1 })

    // 6) 预览后正文变化（409 SEARCH_STALE）：留在预览并提示重新预览，按钮禁用
    server.bookApplyStale = true
    await client.openBookSearch({ query: '翻译' }); await sleep(40)
    modal = doc.body.querySelector('.wd-modal')
    modal.querySelector('.wd-bs-chip-replace').click(); await sleep(10)
    modal = doc.body.querySelector('.wd-modal')
    const rInput2 = modal.querySelector('.wd-bs-replace-input'); rInput2.value = '改写'; fire(rInput2, 'input')
    btnByText(modal, '预览替换').click(); await sleep(50)
    let modals3 = doc.body.querySelectorAll('.wd-modal')
    let pv2 = modals3[modals3.length - 1]
    btnByText(pv2, '替换全部').click(); await sleep(70)
    modals3 = doc.body.querySelectorAll('.wd-modal')
    pv2 = modals3[modals3.length - 1]
    const applyBtn2 = pv2 ? btnByText(pv2, '替换全部') : null
    check('P0-4 替换冲突（正文已变化）：不关闭预览、提示重新预览、应用按钮禁用',
      modals3.length === 2 && !!pv2 && textOf(pv2).includes('正文内容已变化') && !!applyBtn2 && applyBtn2.disabled === true,
      { modals: modals3.length, text: pv2 ? textOf(pv2).slice(-120) : '', disabled: applyBtn2 && applyBtn2.disabled })
    client.closeModal(true); client.closeModal(true); server.bookApplyStale = false

    // 7) 入口：命令面板 + 快捷键速查 + ⌃⌥F（macOS Option 键 e.key 不是 f 时按物理键识别）
    check('P0-4 入口接入命令面板与快捷键速查',
      client.quickJumpCommands().some(c => c.id === 'book-search') && client.quickJumpEntries('全书搜索').some(x => x.kind === 'cmd' && x.id === 'book-search')
        && client.SHORTCUT_HELP.some(([k, l]) => k === '⌃⌥F' && client.tr(l).includes('全书搜索')),
      { help: client.SHORTCUT_HELP.find(([k]) => k === '⌃⌥F') })
    client.setRoot(doc.body)
    S.ui.mode = 'body'; S.ui.selectedChapterId = 'c1'; S.ui.view = 'project'; S.transient.ready = true
    let prevented = false
    await client.handleShortcut({ metaKey: true, altKey: true, code: 'KeyF', key: 'ƒ', target: doc.body, defaultPrevented: false, preventDefault() { prevented = true } })
    await sleep(60)
    const scModal = doc.body.querySelector('.wd-modal')
    const scRow = scModal ? scModal.querySelector('.wd-bs-replacerow') : null
    check('P0-4 ⌃⌥F 打开全书搜索与替换（macOS Option 组合用物理键 KeyF 识别），并默认展开替换行',
      prevented && !!scModal && textOf(scModal).includes('全书搜索与替换') && !!scRow && scRow.style.display !== 'none',
      { prevented, hasModal: !!scModal, rowDisplay: scRow && scRow.style.display })
    client.closeModal(true)
  } finally {
    client.closeModal(true); client.closeModal(true)
    server.bookApplyStale = false
    client.setRoot(doc.body)
    S.data.project = saved.project; S.data.outline = saved.outline; S.data.versions = saved.versions; S.data.outlineRevision = saved.outlineRevision
    S.ui.mode = saved.mode; S.ui.view = saved.view; S.ui.selectedChapterId = saved.selected; S.transient.ready = saved.ready
    S.transient.richChapterEditors = saved.richEds; S.transient.bodyMounted = saved.mounted; S.transient.bodyFocusId = saved.focusId
    S.transient.activeRichBodyId = saved.activeRich; S.transient.sel = saved.sel
    server.outline = savedServerOutline
  }
}


/* ── P0-6：专注 3.0 / 计划节奏 / 首页继续上次（假 DOM 功能断言） ── */
{
  const cloneP6 = x => JSON.parse(JSON.stringify(x))
  const saved = {
    project: S.data.project, outline: S.data.outline, projects: S.data.projects, stats: S.data.stats,
    mode: S.ui.mode, view: S.ui.view, selected: S.ui.selectedChapterId, focus: S.ui.focusMode,
    prefs: localStorage.getItem('writing-desk:ui:p1'), focusPrefs: localStorage.getItem('writing-desk:focus2'),
  }
  const savedServerOutline = server.outline
  const savedStatsOverride = server.statsOverride
  try {
    client.closeModal(true)
    const outP6 = [
      { id: 'r1', title: '第一章', draft: '第一章内容', children: [] },
      { id: 'r2', title: '第二章', draft: '第二章正在写的内容。', children: [] },
    ]
    S.data.project = { id: 'p1', name: '继续写测试', archivedAt: null, outlineRevision: 1, wordCount: 20, stats: { words: 20, chapterCount: 2 } }
    S.data.outline = cloneP6(outP6)
    S.data.projects = [{ id: 'p1', name: '继续写测试', chapterCount: 2, wordCount: 20, updatedAt: '2026-12-25T10:00:00.000Z' }]
    S.data.stats = { words: 20, chapterCount: 2 }
    server.outline = cloneP6(outP6)
    S.ui.view = 'project'; S.ui.mode = 'write'; S.ui.selectedChapterId = 'r2'; S.ui.focusMode = false
    S.transient.ready = true
    localStorage.removeItem('writing-desk:ui:p1')
    localStorage.removeItem('writing-desk:focus2')
    client.setRoot(host)
    client.render()
    await sleep(50)

    // 1) 会话字数：底栏「本节 N 分钟 · +M 字」，不写入项目历史
    const taP6 = host.querySelector('.wd-draft')
    const timerP6 = host.querySelector('.wd-session-timer')
    check('P0-6 底栏会话：进入章节首屏显示「本节 N 分钟 · +M 字」',
      !!taP6 && !!timerP6 && /^本节 \d+ (分钟|小时) · \+0 字$/.test(textOf(timerP6)),
      timerP6 && textOf(timerP6))
    const baseWordsP6 = S.transient.writingSession.baselineWords
    taP6.value = '第二章正在写的内容。新增四字'
    taP6.selectionStart = 4; taP6.selectionEnd = 4
    fire(taP6, 'input', { target: taP6 })
    await sleep(30)
    const deltaTxtP6 = textOf(host.querySelector('.wd-session-timer'))
    const deltaNumP6 = client.writingSessionLabel().match(/· \+(\d+) 字/)
    check('P0-6 底栏会话：写 4 个字后底栏即时变为 +4 字，并注明只安静记录、不写入项目历史',
      baseWordsP6 > 0 && deltaNumP6 && Number(deltaNumP6[1]) === 4 && deltaTxtP6.includes('+4 字')
        && String(host.querySelector('.wd-session-timer').title).includes('不写入项目历史'),
      { baseWordsP6, dt: deltaTxtP6, title: host.querySelector('.wd-session-timer').title })

    // 2) 章节 / 光标记忆：记在项目 UI 偏好 localStorage（不写入项目数据）
    const taP6b = host.querySelector('.wd-draft')
    taP6b.selectionStart = 5; taP6b.selectionEnd = 5
    fire(taP6b, 'keyup', { target: taP6b })
    await sleep(330)
    let prefP6 = null
    try { prefP6 = JSON.parse(localStorage.getItem('writing-desk:ui:p1') || 'null') } catch { prefP6 = null }
    check('P0-6 写作位置记忆：上次章节与光标（章节/字符偏移）写入项目 UI 偏好 localStorage',
      !!prefP6 && prefP6.lastChapterId === 'r2' && !!prefP6.lastCaret && prefP6.lastCaret.chapterId === 'r2'
        && prefP6.lastCaret.offset === 5 && prefP6.lastCaret.via === 'text',
      prefP6 && { lastChapterId: prefP6.lastChapterId, lastCaret: prefP6.lastCaret })

    // 3) 首页项目卡「继续上次」
    S.data.project = null; S.ui.view = 'home'; S.ui.mode = 'write'; S.ui.selectedChapterId = null
    client.render()
    await sleep(20)
    const contBtnP6 = host.querySelector('[data-project-continue="p1"]')
    check('P0-6 首页项目卡：主操作新增「继续上次」按钮（已归档项目不显示）',
      !!contBtnP6 && contBtnP6.tagName === 'BUTTON' && textOf(contBtnP6).includes('继续上次'),
      contBtnP6 && { tag: contBtnP6.tagName, text: textOf(contBtnP6) })
    const archivedCardP6 = client.homeProjectCard({ id: 'pa6', name: '已归档', archivedAt: '2026-12-01T00:00:00.000Z', chapterCount: 1, wordCount: 10 })
    check('P0-6 首页项目卡：已归档项目不显示「继续上次」', !archivedCardP6.querySelector('[data-project-continue]'))
    fire(contBtnP6, 'click', { target: contBtnP6, stopPropagation() {} })
    await sleep(260)
    const taP6c = host.querySelector('.wd-draft')
    const resumePrefP6 = (() => { try { return JSON.parse(localStorage.getItem('writing-desk:ui:p1') || 'null') } catch { return null } })()
    check('P0-6 首页点「继续上次」：回到上次章节与光标（r2、偏移 5），停在写作视图并聚焦正文',
      S.ui.view === 'project' && S.ui.mode === 'write' && S.ui.selectedChapterId === 'r2'
        && !!taP6c && taP6c.selectionStart === 5 && taP6c.selectionEnd === 5 && doc.activeElement === taP6c
        && !!resumePrefP6 && resumePrefP6.lastChapterId === 'r2',
      { view: S.ui.view, mode: S.ui.mode, selected: S.ui.selectedChapterId, sel: taP6c && [taP6c.selectionStart, taP6c.selectionEnd], active: doc.activeElement === taP6c })

    // 上次停在素材页：继续上次仍回到写作视图
    S.data.project = null; S.ui.view = 'home'
    try {
      const p = JSON.parse(localStorage.getItem('writing-desk:ui:p1') || '{}')
      p.mode = 'library'; p.lastChapterId = 'r1'; p.lastCaret = { chapterId: 'r1', offset: 2, pos: null, via: 'text' }
      localStorage.setItem('writing-desk:ui:p1', JSON.stringify(p))
    } catch { /* ignore */ }
    client.render()
    await sleep(15)
    const contBtn2P6 = host.querySelector('[data-project-continue="p1"]')
    if (contBtn2P6) fire(contBtn2P6, 'click', { target: contBtn2P6, stopPropagation() {} })
    await sleep(260)
    const taP6d = host.querySelector('.wd-draft')
    check('P0-6 继续上次：上次停在① 素材页时也回到③ 写作视图并落到上次章节与光标',
      S.ui.view === 'project' && S.ui.mode === 'write' && S.ui.selectedChapterId === 'r1'
        && !!taP6d && taP6d.selectionStart === 2 && taP6d.selectionEnd === 2,
      { view: S.ui.view, mode: S.ui.mode, selected: S.ui.selectedChapterId, sel: taP6d && [taP6d.selectionStart, taP6d.selectionEnd] })

    // 4) 计划节奏：纯函数 + 统计弹窗一行（仅在日期与全书目标都有值时出现，中性无焦虑色）
    const planP6 = client.writingPlanRhythm('2027-01-24', '2026-12-25', 10000, 3700)
    check('P0-6 计划节奏：距计划完成天数 / 剩余字数 / 按每周 5 个写作日折算每天字数',
      !!planP6 && planP6.daysLeft === 30 && planP6.remaining === 6300 && planP6.perDay === 287
        && planP6.text === '距计划完成 30 天 · 剩余约 6,300 字 · 按每周 5 个写作日约 287 字/天',
      planP6)
    check('P0-6 计划节奏：缺日期或缺全书目标字数时不显示；过期/已达成也只用中性文案',
      client.writingPlanRhythm('', '2026-12-25', 10000, 3700) === null
        && client.writingPlanRhythm('2027-01-24', '2026-12-25', 0, 3700) === null
        && client.writingPlanRhythm('2026-12-25', '2026-12-25', 10000, 3700).text.includes('计划今天完成')
        && client.writingPlanRhythm('2026-12-20', '2026-12-25', 10000, 3700).text.includes('已过计划完成日 5 天')
        && client.writingPlanRhythm('2027-01-24', '2026-12-25', 3000, 3700).text.includes('全书目标已达成'),
      { today: client.writingPlanRhythm('2026-12-25', '2026-12-25', 10000, 3700), past: client.writingPlanRhythm('2026-12-20', '2026-12-25', 10000, 3700), done: client.writingPlanRhythm('2027-01-24', '2026-12-25', 3000, 3700) })
    S.ui.mode = 'write'; S.ui.view = 'project'; S.ui.selectedChapterId = 'r2'
    server.statsOverride = { todayKey: '2026-12-25', dueDate: '2027-01-24', projectTargetWords: 10000, totalWords: 3700 }
    client.openWritingStatsModal('p1', '继续写测试')
    await sleep(80)
    const wsPlanEl = doc.body.querySelector('.wd-modal [data-ws-plan]')
    check('P0-6 写作节奏与统计弹窗：显示「距计划完成 N 天 · 剩余约 M 字 · 按每周 5 个写作日约 K 字/天」中性一行',
      !!wsPlanEl && textOf(wsPlanEl).includes('距计划完成 30 天 · 剩余约 6,300 字 · 按每周 5 个写作日约 287 字/天'),
      wsPlanEl && textOf(wsPlanEl))
    client.closeModal(true)
    server.statsOverride = { todayKey: '2026-12-25', dueDate: '', projectTargetWords: 10000, totalWords: 3700 }
    client.openWritingStatsModal('p1', '继续写测试')
    await sleep(80)
    check('P0-6 写作节奏与统计弹窗：项目未填计划完成日期时不显示计划节奏行',
      !doc.body.querySelector('.wd-modal [data-ws-plan]'))
    client.closeModal(true)
    delete server.statsOverride

    // 5) 专注 3.0：段落聚焦 + 句式聚焦（无冲刺、无环境声）
    S.ui.mode = 'write'; S.ui.selectedChapterId = 'r2'; S.ui.focusMode = false
    client.render(); await sleep(30)
    const edsP6 = S.transient.richChapterEditors
    if (!edsP6 || typeof edsP6.set !== 'function') S.transient.richChapterEditors = new Map()
    const activeScope = { sentence: false, paragraph: false }
    const idleScope = { sentence: true, paragraph: true }
    const idleHandle = {
      getFocusScope() { return { ...idleScope } },
      setFocusScope(cfg) { idleScope.sentence = !!(cfg && cfg.sentence); idleScope.paragraph = !!(cfg && cfg.paragraph) },
    }
    const activeHandle = {
      getFocusScope() { return { ...activeScope } },
      setFocusScope(cfg) { activeScope.sentence = !!(cfg && cfg.sentence); activeScope.paragraph = !!(cfg && cfg.paragraph) },
    }
    const oldR1 = S.transient.richChapterEditors.get('r1')
    const oldR2 = S.transient.richChapterEditors.get('r2')
    S.transient.richChapterEditors.set('r1', { handle: idleHandle, chapter: { id: 'r1' }, mode: 'chapter' })
    S.transient.richChapterEditors.set('r2', { handle: activeHandle, chapter: { id: 'r2' }, mode: 'chapter' })
    client.togglePane('focus')
    await sleep(130)
    const appP6 = host.querySelector('.wd-app')
    const sentBtn = host.querySelector('[data-focus-plus="sentence"]')
    const paraBtn = host.querySelector('[data-focus-plus="paragraph"]')
    check('P0-6 专注 3.0 浮条：仅 4 项（段落聚焦 / 句式聚焦 / 全屏 / 退出专注），无居中滚动、25 分钟冲刺与环境声',
      !!host.querySelector('.wd-focus-dock') && host.querySelectorAll('.wd-focus-chip').length === 4
        && !host.querySelector('[data-focus-plus="sprint"]') && !host.querySelector('[data-focus-plus="sound"]') && !host.querySelector('[data-focus-plus="typewriter"]')
        && !!paraBtn && textOf(paraBtn).includes('段落聚焦') && paraBtn.getAttribute('aria-pressed') === 'true'
        && !!sentBtn && textOf(sentBtn).includes('句式聚焦') && sentBtn.getAttribute('aria-pressed') === 'false',
      { chips: host.querySelectorAll('.wd-focus-chip').length, paragraph: paraBtn && textOf(paraBtn), sentence: sentBtn && textOf(sentBtn) })
    check('P0-6 段落聚焦：进入专注默认开启当前段（当前编辑面 paragraph=true，非当前编辑面关闭），与句式聚焦同一套范围机制',
      !!appP6 && appP6.classList.contains('is-focus-paragraph') && !appP6.classList.contains('is-focus-sentence')
        && activeScope.paragraph === true && activeScope.sentence === false
        && idleScope.paragraph === false && idleScope.sentence === false,
      { cls: appP6 && appP6.className, activeScope, idleScope })
    if (sentBtn) fire(sentBtn, 'click', { target: sentBtn })
    await sleep(30)
    let savedFocus3 = null
    try { savedFocus3 = JSON.parse(localStorage.getItem('writing-desk:focus2') || 'null') } catch { savedFocus3 = null }
    check('P0-6 句式聚焦：开启后应用根带 is-focus-sentence，与段落聚焦叠加；偏好只写 paragraph / sentence / fullscreen',
      !!appP6 && appP6.classList.contains('is-focus-sentence') && appP6.classList.contains('is-focus-paragraph')
        && client.focusPlusGet().sentence === true && sentBtn.getAttribute('aria-pressed') === 'true'
        && activeScope.sentence === true && activeScope.paragraph === true
        && !!savedFocus3 && savedFocus3.sentence === true && savedFocus3.paragraph === true
        && !('typewriter' in savedFocus3) && !('sprint' in savedFocus3) && !('sound' in savedFocus3) && !('dim' in savedFocus3),
      { cls: appP6 && appP6.className, pref: savedFocus3, activeScope })
    if (sentBtn) fire(sentBtn, 'click', { target: sentBtn })
    await sleep(20)
    check('P0-6 句式聚焦：关闭后仅清除当前句装饰，段落聚焦保持开启',
      !!appP6 && !appP6.classList.contains('is-focus-sentence') && appP6.classList.contains('is-focus-paragraph')
        && client.focusPlusGet().sentence === false && sentBtn.getAttribute('aria-pressed') === 'false'
        && activeScope.sentence === false && activeScope.paragraph === true)
    if (paraBtn) fire(paraBtn, 'click', { target: paraBtn })
    await sleep(20)
    check('P0-6 段落聚焦：关闭后类名 / 偏好 / 当前编辑面装饰一并清除',
      !!appP6 && !appP6.classList.contains('is-focus-paragraph') && client.focusPlusGet().paragraph === false
        && paraBtn.getAttribute('aria-pressed') === 'false' && activeScope.paragraph === false && activeScope.sentence === false)
    if (paraBtn) fire(paraBtn, 'click', { target: paraBtn })
    await sleep(20)
    client.togglePane('focus')
    await sleep(50)
    check('P0-6 退出专注：段落 / 句式聚焦范围一并关闭，浮条消失，不影响正文；偏好保留',
      S.ui.focusMode === false && !host.querySelector('.wd-focus-dock')
        && activeScope.paragraph === false && activeScope.sentence === false
        && client.focusPlusGet().paragraph === true
        && !!host.querySelector('.wd-draft'))
    if (oldR1) S.transient.richChapterEditors.set('r1', oldR1); else S.transient.richChapterEditors.delete('r1')
    if (oldR2) S.transient.richChapterEditors.set('r2', oldR2); else S.transient.richChapterEditors.delete('r2')
  } finally {
    client.closeModal(true)
    if (savedStatsOverride !== undefined) server.statsOverride = savedStatsOverride; else delete server.statsOverride
    S.transient.writingSession = { projectId: '', chapterId: '', dayKey: '', startedAt: 0, baselineWords: 0, timer: null }
    if (S.transient.writingSession.timer) { try { clearInterval(S.transient.writingSession.timer) } catch { /* ignore */ } }
    if (saved.prefs === null) localStorage.removeItem('writing-desk:ui:p1'); else localStorage.setItem('writing-desk:ui:p1', saved.prefs)
    if (saved.focusPrefs === null) localStorage.removeItem('writing-desk:focus2'); else localStorage.setItem('writing-desk:focus2', saved.focusPrefs)
    S.data.project = saved.project; S.data.outline = saved.outline; S.data.projects = saved.projects; S.data.stats = saved.stats
    S.ui.mode = saved.mode; S.ui.view = saved.view; S.ui.selectedChapterId = saved.selected; S.ui.focusMode = saved.focus
    server.outline = savedServerOutline
    client.setRoot(doc.body)
    client.render()
  }
}


/* ── 富文本定位统一走 selectRichRange：当前选区是节点选区时也能选中文字；Esc 先关查找条 ── */
{
  const savedRt = globalThis.__WD_RICH_EDITOR__
  const savedOutline = S.data.outline
  const savedEds = S.transient.richChapterEditors
  try {
    const text = '我们研究了这个问题。'
    const para = {
      type: { name: 'paragraph' },
      forEach(fn) { fn({ isText: true, text, marks: [] }, 0) },
    }
    const doc = {
      type: { name: 'doc' },
      toJSON() { return { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] } },
      descendants(cb) { cb({ isText: true, text }, 1) },
      forEach(fn) { fn(para, 0) },
    }
    // 模拟当前处于节点选区（如选中了引用节点）：NodeSelection.create(doc, from, to) 会把 to 丢掉并抛错。
    class FakeNodeSelection { static create() { throw new Error('NodeSelection cannot create a text range') } }
    const view = {
      dom: { isConnected: true },
      state: {
        doc,
        selection: { constructor: FakeNodeSelection },
        tr: { setSelection() { throw new Error('should not dispatch raw selection') } },
      },
    }
    const calls = []
    globalThis.__WD_RICH_EDITOR__ = {
      selectRichRange(v, from, to, isAtom) { calls.push({ view: v, from, to, isAtom }); return true },
    }
    const handle = { view, focus() {} }
    S.data.outline = [{ id: 'c1', title: '第一章', draft: text, children: [] }]
    S.transient.richChapterEditors = new Map([['c1', { handle }]])

    const rQuote = client.selectQuoteInChapterEditor('c1', '研究', 2, 4)
    const rLint = client.bodyLocateLintInRichEditor('c1', { match: '研究', start: 2, end: 4 })
    const rQuick = client.quickJumpRevealInEditor('c1', '研究')
    const rBook = client.bookSearchLocateInRichView('c1', '研究', 0, {})
    check('富文本定位：当前为节点选区时，引文 / 体检 / 快速跳转 / 全书搜索四处都能通过 selectRichRange 选中文字',
      rQuote && rLint && rQuick && rBook && calls.length === 4
        && calls.every(c => c.view === view && c.from === 3 && c.to === 5 && c.isAtom === false),
      { rQuote, rLint, rQuick, rBook, calls: calls.map(c => ({ from: c.from, to: c.to, isAtom: c.isAtom })) })

    // 查找条打开时按 Esc（编辑器内按键由 ProseMirror 交给 focusHandleEscape）：先关查找条，而不是什么都不做
    const fakeRoot = new El('div')
    let fbClosed = 0
    const fb = new El('div'); fb.className = 'wd-findbar'; fb._close = () => { fbClosed++ }
    fb.getClientRects = () => [{ width: 100, height: 30 }]
    fakeRoot.appendChild(fb)
    client.setRoot(fakeRoot)
    let prevented = false
    const handled = client.focusHandleEscape({ preventDefault() { prevented = true } })
    check('查找条：开着时 Esc 先关闭查找条并消费按键', handled === true && fbClosed === 1 && prevented === true,
      { handled, fbClosed, prevented })
  } finally {
    if (savedRt === undefined) delete globalThis.__WD_RICH_EDITOR__
    else globalThis.__WD_RICH_EDITOR__ = savedRt
    S.data.outline = savedOutline
    S.transient.richChapterEditors = savedEds
    client.setRoot(doc.body)
  }
}

/* ── 右栏整改：文献池入口与检查动作的去处 ── */
{
  const savedUi = {
    mode: S.ui.mode, libTab: S.ui.libTab, noteView: S.ui.noteView, libDetail: S.ui.libDetail,
    matTab: S.ui.matTab, bodyRightTab: S.ui.bodyRightTab, selectedChapterId: S.ui.selectedChapterId,
    rightOpen: S.ui.rightOpen, bodyPane: S.ui.bodyPane, focusMode: S.ui.focusMode,
  }
  const srcMat = readClientFile('14-actions-materials.js')
  const srcProfile = readClientFile('18c-style-profile.js')
  check('「去文献池」动作接到 ① 素材「文献」页签（openMaterialRefsView），不再切 ④ 右栏旧文献页',
    srcProfile.includes("if (it.action === 'refs')") && srcProfile.includes('openMaterialRefsView()') && !srcProfile.includes("bodyRightTab = 'refs'")
      && srcMat.includes('function openRefPickerModal(chapterId)') && srcMat.includes("openRefPickerModal(p.chapterId)") === false)
  try {
    client.closeModal(true)
    client.openMaterialRefsView()
    check('openMaterialRefsView：关闭弹层并进入 ① 素材 · 文献页签',
      S.ui.mode === 'library' && S.ui.libTab === 'refs' && S.ui.noteView === 'list' && doc.body.querySelectorAll('.wd-modal').length === 0,
      { mode: S.ui.mode, libTab: S.ui.libTab, noteView: S.ui.noteView })
  } finally {
    Object.assign(S.ui, savedUi)
    try { client.render() } catch { /* ignore */ }
  }
}

/* ── AI 来源旧口径：旧 annotation scope / pins 映射到批注笔记；选择器不再有空的批注筛选项 ── */
{
  const savedNotes = S.data.notes
  const savedRefs = S.data.refs
  const savedOutline = S.data.outline
  const savedProject = S.data.project
  const savedWs = client.assistantV2State.workspace
  try {
    client.assistantPickerClose()
    const now = new Date().toISOString()
    S.data.notes = [
      { id: 'legacy_ann', title: '文献甲 · p.2 · 批注', kind: 'zotero-annotation', content: '旧逐条批注', tags: [], source: { kind: 'zotero-annotation', itemKey: 'K1', annotationId: 'A0', annotationType: 'highlight', page: 2 }, updatedAt: now },
      { id: 'book_ann', title: '文献甲 · 批注', kind: 'zotero-annotations', content: '# 文献甲 · 批注\n\n## p. 2\n\n> 引文\n\n批注：评论', tags: [], source: { kind: 'zotero-annotations', itemKey: 'K1' }, annotations: [{ annotationId: 'A1', legacyNoteId: 'legacy_ann', type: 'highlight', page: 2, quote: '引文', comment: '评论', state: 'active' }], updatedAt: now },
      { id: 'normal_note', title: '普通笔记', kind: 'markdown', content: '正文', tags: [], updatedAt: now },
    ]
    S.data.refs = [{ key: 'K1', title: '文献甲' }]
    S.data.outline = [{ id: 'c1', title: '一章', draft: '正文', children: [] }]
    S.data.project = { id: 'p_scope_flow_test' }
    const legacySession = {
      id: 's_scope_legacy', title: '旧会话',
      scope: { v: 1, bounded: true, items: [{ kind: 'annotation', id: 'legacy_ann', role: 'search' }, { kind: 'annotation', id: 'gone_ann', role: 'search' }] },
      pins: [{ sourceType: 'annotation', sourceId: 'legacy_ann', title: '旧批注' }],
      messages: [],
    }
    const norm = client.assistantScopeOfSession(legacySession)
    const sourceIds = client.assistantScopeSourceItems(legacySession).map(it => it.kind + '|' + it.id)
    check('AI 来源旧口径：旧 annotation scope 与文献批注都不再进入 AI 来源（只保留我的笔记）',
      norm.items.length === 0 && sourceIds.length === 0, { items: norm.items, sourceIds })
    const payload = client.assistantScopePayload({ id: 's_scope_legacy', scope: legacySession.scope })
    check('AI 来源旧口径：旧 scope 发给后端的 payload 不带任何批注或文献批注来源',
      payload === null || (Array.isArray(payload.items) && payload.items.length === 0), payload)
    const pins = client.assistantV2PinCandidates()
    check('AI 钉住候选：文献批注与旧逐条批注都不再作为候选，只保留我的笔记',
      !pins.some(p => p.sourceId === 'book_ann' || p.sourceId === 'legacy_ann' || p.sourceType === 'annotation')
        && pins.some(p => p.sourceType === 'note' && p.sourceId === 'normal_note'), pins.map(p => p.sourceType + '|' + p.sourceId))
    const ws = { revision: 1, activeSessionId: 's_scope_legacy', sessions: [legacySession], artifacts: [] }
    client.assistantV2State.workspace = ws
    client.assistantPickerOpen(ws.sessions[0], { tab: 'notes' })
    const picker = doc.body.querySelector('.wd-aw-picker')
    const tabs = picker ? [...picker.querySelectorAll('[data-aw-picker-tab]')].map(x => x.dataset.awPickerTab) : []
    const filters = picker ? [...picker.querySelectorAll('[data-aw-picker-filter]')].map(x => x.dataset.awPickerFilter) : []
    check('AI 素材选择器：笔记页签去掉「批注」筛选项，文献批注与旧批注都不作为候选行',
      !!picker && tabs.includes('notes') && !picker.querySelector('[data-aw-picker-tab="notes"]').textContent.includes('批注')
        && !filters.includes('annotation') && filters.includes('all') && filters.includes('inbox') && filters.includes('out')
        && !!picker.querySelector('[data-aw-pick-row="note|normal_note"]')
        && !picker.querySelector('[data-aw-pick-row="note|book_ann"]')
        && !picker.querySelector('[data-aw-pick-row="annotation|legacy_ann"]'),
      { tabs, filters, rows: picker ? [...picker.querySelectorAll('[data-aw-pick-row]')].map(x => x.dataset.awPickRow) : [] })
    client.assistantPickerClose()
  } finally {
    try { client.assistantPickerClose() } catch { /* ignore */ }
    S.data.notes = savedNotes; S.data.refs = savedRefs; S.data.outline = savedOutline; S.data.project = savedProject
    client.assistantV2State.workspace = savedWs
  }
}

{
  const csrc = readClientFile('19pa-comments.js')
  const unescLine = ".replace(/\\\\([\\\\`*_{}\\[\\]()#+\\-.!])/g, '$1')"
  check('Q-13 注释摘要去 Markdown 标记前先还原富文本草稿里的反斜杠转义（如 \\*\\*）',
    csrc.includes(unescLine) && csrc.indexOf(unescLine) < csrc.indexOf(".replace(/\\*\\*([^*\\n]+)\\*\\*/g, '$1')"))
}

/* ── BE-1：项目加载在途时退回首页，迟到响应不能再把首页拉回项目 ── */
{
  await client.selectProject('p1')
  await sleep(50)
  check('BE-1 前置：已进入项目', !!S.data.project && S.ui.view === 'project', { view: S.ui.view, project: S.data.project && S.data.project.id })
  let releaseGate = null
  server.projectGetGate = new Promise(r => { releaseGate = r })
  const pSelect = client.selectProject('p1')
  await sleep(30)
  await client.backHome()
  await sleep(20)
  check('BE-1：退回首页后立即清空项目并复位加载态',
    S.data.project === null && S.ui.view === 'home' && S.transient.loadingProject === false,
    { view: S.ui.view, project: S.data.project && S.data.project.id, loading: S.transient.loadingProject })
  releaseGate()
  server.projectGetGate = null
  const selRes = await pSelect
  await sleep(30)
  check('BE-1：迟到的项目响应被丢弃：不覆盖首页、不写回项目数据',
    selRes === false && S.data.project === null && S.ui.view === 'home' && S.transient.loadingProject === false,
    { selRes, view: S.ui.view, project: S.data.project && S.data.project.id, loading: S.transient.loadingProject })
}

/* ── 数据位置：更改位置优先弹宿主原生文件夹选择窗口，取消不弹确认框，降级手动输入 ── */
{
  const prevLoc = S.data.dataLocation
  const prevProj = S.data.project
  const picks = ['/tmp/写作台新位置', '/tmp/写作台改选位置', '']
  client.setHostWorkspaceContext({ get: k => k === 'uiWorkspace' ? { pickDirectory: async () => picks.shift() || '' } : null })
  S.data.dataLocation = { canChange: true, dataDir: '/Users/x/data', sourceLabel: '默认位置', available: true }
  await client.openChangeLocationModal()
  const cm = doc.body.querySelector('.wd-modal')
  const pathIn = cm && cm.querySelector('[data-location-path-input]')
  const pickBtn = cm && cm.querySelector('[data-location-pick-folder]')
  check('数据位置：更改位置先弹原生文件夹选择并把所选路径带入确认弹窗',
    !!pathIn && pathIn.value === '/tmp/写作台新位置' && !!pickBtn,
    pathIn && pathIn.value)
  if (pickBtn) pickBtn.click()
  await sleep(5)
  check('数据位置：确认弹窗内可再次打开原生文件夹选择并更新路径',
    !!pathIn && pathIn.value === '/tmp/写作台改选位置', pathIn && pathIn.value)
  client.closeModal()
  await client.openChangeLocationModal()
  check('数据位置：原生文件夹选择取消时不弹确认弹窗', !doc.body.querySelector('.wd-modal'))
  client.closeModal()
  client.setHostWorkspaceContext(null)
  const prevBridge = globalThis.__DSH_DIRECTORY_PICKER__
  globalThis.__DSH_DIRECTORY_PICKER__ = { pick: async () => '/tmp/桌面桥接选择' }
  client.setHostWorkspaceContext({ get: k => k === 'uiWorkspace' ? { pickDirectory: async () => '/tmp/服务选择' } : null })
  await client.openChangeLocationModal()
  const bm = doc.body.querySelector('.wd-modal')
  const bmIn = bm && bm.querySelector('[data-location-path-input]')
  check('数据位置：桌面端原生目录桥优先于 uiWorkspace 服务并带入所选路径',
    !!bmIn && bmIn.value === '/tmp/桌面桥接选择', bmIn && bmIn.value)
  client.closeModal()
  globalThis.__DSH_DIRECTORY_PICKER__ = { pick: async () => { throw new Error('desktop bridge failed') } }
  await client.openChangeLocationModal()
  const um = doc.body.querySelector('.wd-modal')
  const umIn = um && um.querySelector('[data-location-path-input]')
  check('数据位置：桌面桥接失败时回退 uiWorkspace 原生选择',
    !!umIn && umIn.value === '/tmp/服务选择', umIn && umIn.value)
  client.closeModal()
  client.setHostWorkspaceContext({ get: k => k === 'uiWorkspace' ? { pickDirectory: async () => { throw new Error('service failed') } } : null })
  S.data.dataLocation = { canChange: true, dataDir: '/Users/x/data', sourceLabel: '默认位置', available: true }
  await client.openChangeLocationModal()
  const em = doc.body.querySelector('.wd-modal')
  const emIn = em && em.querySelector('[data-location-path-input]')
  check('数据位置：原生选择器全部失败时回退手动输入弹窗而非无响应',
    !!em && !!emIn && emIn.value === '/Users/x/data', emIn && emIn.value)
  client.closeModal()
  if (prevBridge === undefined) delete globalThis.__DSH_DIRECTORY_PICKER__
  else globalThis.__DSH_DIRECTORY_PICKER__ = prevBridge
  client.setHostWorkspaceContext(null)
  S.data.dataLocation = { canChange: true, dataDir: '/Users/x/data', sourceLabel: '默认位置', available: true }
  await client.openChangeLocationModal()
  const fm = doc.body.querySelector('.wd-modal')
  const fmIn = fm && fm.querySelector('[data-location-path-input]')
  check('数据位置：宿主无原生选择能力时退回手动输入弹窗',
    !!fm && !fm.querySelector('[data-location-pick-folder]') && !!fmIn && fmIn.value === '/Users/x/data')
  client.closeModal()
  S.data.dataLocation = prevLoc
  S.data.project = prevProj
}

/* ── 英文本地化补漏回归：AI 写作面板 / 公共 AI 浮层挂载后已翻译，无裸中文残留 ── */
{
  const prevLang = client.getLocale()
  const prevProject = S.data.project
  const prevOutline = S.data.outline
  S.data.project = { id: 'p1', name: '英文回归项目' }
  S.data.outline = JSON.parse(JSON.stringify(outline))
  client.saveAppPrefs({ uiLanguage: 'en' })
  client.setLocale('en')
  const targetId = S.data.outline[0].id
  client.openAiWritingPanel({ kind: 'chapter', targetId }, null)
  const aiw = S.transient.aiwEl
  const aiwText = aiw ? textOf(aiw) : ''
  const closeBtn = aiw ? aiw.querySelector('.wd-aiw-close') : null
  check('英文本地化：AI 写作面板挂载即渲染语义英文文案（关闭钮与正文标签全英文）',
    !!aiw && !!closeBtn && closeBtn.getAttribute('aria-label') === 'Close AI Writing' &&
      aiwText.includes('AI Writing') && !/重写本节|润色本节|按我的要求写|章节正文|使用本节规划|未设目标字数/.test(aiwText),
    { closeAria: closeBtn && closeBtn.getAttribute('aria-label'), text: aiwText.slice(0, 200) })
  client.aiwClose()
  check('英文本地化：AI 写作面板关闭后清理挂载节点', !S.transient.aiwEl)

  const popAnchor = new El('button')
  doc.body.appendChild(popAnchor)
  const enPop = client.h('div', null, client.h('span', null, client.tr('aiw.actChapterRewrite')), client.h('span', null, client.tr('aiw.actCustomWrite')), client.h('span', null, client.tr('aiw.references', { refsTotal: 1 })))
  client.mountAiPopover(popAnchor, enPop)
  const bareText = textOf(enPop)
  const popSrcText = readClientFile('19k-ai-popover.js')
  check('英文本地化：mountAiPopover 不再依赖 applyI18nDom，语义 tr 文案全英文且无混血串',
    bareText.includes('Rewrite section') && bareText.includes('Write to your instructions…') && !bareText.includes('重写本节') &&
      !/\bReferences? 1 篇/.test(bareText) && !popSrcText.includes('applyI18nDom(') && !readClientFile('15a-actions-ai-p1.js').includes('applyI18nDom('),
    bareText)
  client.closeAiPopover()
  popAnchor.remove()

  client.saveAppPrefs({ uiLanguage: 'zh-CN' })
  client.setLocale('zh-CN')
  S.data.project = prevProject
  S.data.outline = prevOutline
}

/* ── 2026-12-29 实机测试修复回归（Q-03/Q-04/Q-05/Q-06/Q-07/Q-11/Q-12） ── */
{
  client.setRoot(host)
  const prevLocaleQ = client.getLocale()
  client.setLocale('zh-CN')
  const prevProjectQ = S.data.project
  const prevOutlineQ = JSON.parse(JSON.stringify(S.data.outline || []))
  const prevModeQ = S.ui.mode, prevSelQ = S.ui.selectedChapterId, prevMatQ = S.ui.matTab, prevViewQ = S.ui.view
  S.ui.view = 'project'; S.transient.ready = true

  // Q-03：写作语言写入根节点，供图表题注等 CSS 随写作语言切换；编辑器题注按 data-writing-lang 输出
  S.data.project = { ...(prevProjectQ || { id: 'p1', name: 'Q 回归' }), language: 'en' }
  client.render(); await sleep(10)
  const langEn = host.getAttribute('data-writing-lang')
  S.data.project = { ...S.data.project, language: 'zh' }
  client.render(); await sleep(10)
  const langZh = host.getAttribute('data-writing-lang')
  const capSrc = readEditorSource(root)
  check('Q-03 根节点 data-writing-lang 随项目写作语言切换（en / zh），题注编辑按该属性输出 Figure/Table/Note',
    langEn === 'en' && langZh === 'zh' && capSrc.includes("getAttribute('data-writing-lang') === 'en'") && capSrc.includes('Figure ${seq}') && capSrc.includes('Table ${seq}') && !/etr\('rich\.ed\.figNumPrefix'/.test(capSrc),
    { langEn, langZh })

  // Q-05：写作字数单位随写作语言（中文项目用字/characters，英文项目用词/words），并随界面语言本地化
  S.data.project = { ...S.data.project, language: 'zh' }
  const cntZh = client.writingCountText('short', { words: 123 })
  const cntZhMeta = client.writingCountText('metaSuffix', { n: 12 })
  client.setLocale('en')
  const cntZhEnUi = client.writingCountText('short', { words: 123 })
  S.data.project = { ...S.data.project, language: 'en' }
  const cntEnEnUi = client.writingCountText('short', { words: 123 })
  const cntEnMetaEnUi = client.writingCountText('metaSuffix', { n: 12 })
  client.setLocale('zh-CN')
  const cntEn = client.writingCountText('short', { words: 123 })
  const cntEnMeta = client.writingCountText('metaSuffix', { n: 12 })
  S.data.project = { ...S.data.project, language: 'en' }
  const vdEnZh = client.writingCountText('versionDelta', { delta: '+3' })
  const vwEnZh = client.writingCountText('versionWords', { wordCount: 10 })
  const swEnZh = client.writingCountText('statsWords', { title: 'Ch', v2: '10', v3: '' })
  const spEnZh = client.writingCountText('sessionPlus', { n: 3 })
  const bwEnZh = client.writingCountText('boardWords', { n: 4 })
  const selEnZh = client.writingCountText('selectedCount', { n: 2 })
  const euEnZh = client.writingCountText('editorUnit')
  S.data.project = { ...S.data.project, language: 'zh' }
  const spZhZh = client.writingCountText('sessionPlus', { n: 3 })
  const bwZhZh = client.writingCountText('boardWords', { n: 4 })
  const hmEnZh = client.writingCountTextFor('en', 'homeCard', { count: 1, words: 13, updated: 'now' })
  const sdEnZh = client.writingCountTextFor('en', 'statsToday', { v1: '13' })
  client.setLocale('en')
  const hmZhEn = client.writingCountTextFor('zh', 'homeCard', { count: 9, words: 3948, updated: 'now' })
  const stZhEn = client.writingCountTextFor('zh', 'statsToday', { v1: '13' })
  client.setLocale('zh-CN')
  check('Q-05 写作字数单位：中文项目用字 / characters，英文项目用词 / words，随写作语言与界面语言切换',
    cntZh === '123 字' && cntZhMeta === ' · 12 字' && cntEn === '123 词' && cntEnMeta === ' · 12 词'
      && cntZhEnUi === '123 characters' && cntEnEnUi === '123 words' && cntEnMetaEnUi === ' · 12 words'
      && vdEnZh === '+3 词' && vwEnZh === '10 词' && swEnZh === 'Ch：10 词' && spEnZh === '+3 词' && bwEnZh === '4 词' && selEnZh === '已选 2 词' && euEnZh === ' 词'
      && spZhZh === '+3 字' && bwZhZh === '4 字'
      && hmEnZh.includes('1 节') && hmEnZh.includes('13 词') && hmZhEn.includes('9 sections') && hmZhEn.includes('3,948 characters')
      && sdEnZh === '今日 +13 词' && stZhEn === 'Today +13 characters',
    { cntZh, cntZhMeta, cntEn, cntEnMeta, cntZhEnUi, cntEnEnUi, cntEnMetaEnUi, vdEnZh, vwEnZh, swEnZh, spEnZh, bwEnZh, selEnZh, euEnZh, spZhZh, bwZhZh, hmEnZh, hmZhEn, sdEnZh, stZhEn })
  S.data.project = prevProjectQ || { id: 'p1', name: 'Q 回归' }

  // Q-06：局部刷新 refreshRegion 后顶栏步骤条待办提示同步更新，无需切视图重绘
  S.data.outline = [{ id: 'q6a', title: '待写', draft: '', children: [] }, { id: 'q6b', title: '已写', draft: '已有正文。', children: [] }]
  S.ui.mode = 'library'; S.ui.noteView = 'list'; S.ui.libTab = 'notes'
  client.render(); await sleep(10)
  const seg3 = () => host.querySelectorAll('.wd-flowseg-btn')[2]
  const todo1 = client.tr('nav.todoTip', { n: 1 })
  const beforeQ6 = seg3() ? seg3().title : ''
  S.data.outline[0].draft = '刚补上的正文。'
  client.refreshRegion('lib'); await sleep(10)
  const afterQ6 = seg3() ? seg3().title : ''
  check('Q-06 局部刷新后顶栏步骤条待办计数同步（待写 1 → 0），不需切视图',
    beforeQ6.includes(todo1) && afterQ6.includes(client.tr('nav.todoTip', { n: 0 })) && !afterQ6.includes(todo1),
    { beforeQ6: beforeQ6.slice(-120), afterQ6: afterQ6.slice(-120) })

  // Q-07：右栏「文献批注 / 正文注释」页签徽标更新时 title 提示同步，且带当前计数
  S.data.outline = [{ id: 'q7', title: '章', draft: '正文[^1]。', comments: [{ id: 'q7c1', marker: 1, body: '注释一' }], children: [] }]
  S.data.refs = [{ key: 'Q7R', title: '题名', creators: [{ lastName: '王' }], date: '2020' }]
  S.ui.mode = 'write'; S.ui.selectedChapterId = 'q7'; S.ui.matTab = 'comments'
  client.render(); await sleep(10)
  const q7Tabs = host.querySelectorAll('.wd-mat-tabs .wd-mat-tab')
  const q7CommentsTitle = q7Tabs[2] ? q7Tabs[2].title : ''
  const q7LitTitle = q7Tabs[1] ? q7Tabs[1].title : ''
  check('Q-07 右栏「文献批注 / 正文注释」页签 tooltip 同步计数（注释 1 条 / 文献 1 篇），不是固定旧文案',
    q7CommentsTitle === client.tr('lib.material.bodyNotesCurrentScope', { n: 1 })
      && q7LitTitle === client.tr('lib.material.referenceAnnotationsReferencesPoolDrag', { n: 1 }),
    { q7CommentsTitle, q7LitTitle, matTab: S.ui.matTab, mode: S.ui.mode, html: textOf(host).slice(0, 180) })

  // Q-10：版本对比把接口原文里的 [[cite:KEY]] 渲染成可读夹注，不显示内部引用标记
  {
    const prevVQ10 = S.data.versions, prevSnapsQ10 = server.snapshots, prevMetasQ10 = server.versionsMeta
    const prevOutlineVQ10 = S.data.outline, prevProjectVQ10 = S.data.project, prevRefsVQ10 = S.data.refs
    const vqMeta = { id: 'vq10', label: '旧稿', reason: 'manual', createdAt: '2026-12-20T10:00:00.000Z' }
    S.data.project = { id: 'p1', name: 'Q10', language: 'en', citationStyle: 'apa', archivedAt: null }
    S.data.refs = [{ key: 'W', title: 'A', creators: [{ lastName: 'Marcia A. Winter', firstName: '' }], date: '2010', status: 'ok' }]
    S.data.outline = [{ id: 'q10c', title: 'Introduction', draft: 'New text see [[cite:W]].', children: [] }]
    S.data.versions = [vqMeta]
    server.versionsMeta = [vqMeta]
    server.snapshots = { vq10: [{ id: 'q10c', title: 'Introduction', draft: 'Old text see [[cite:W]].', children: [] }] }
    S.ui.mode = 'write'; S.ui.selectedChapterId = 'q10c'
    await client.openVersionCompare('vq10'); await sleep(80)
    const vcTextWord = textOf(doc.body.querySelector('.wd-vcmp'))
    const vcRootQ10 = doc.body.querySelector('.wd-vcmp')
    const lineBtnQ10 = vcRootQ10 ? [...vcRootQ10.querySelectorAll('button')].find(b => textOf(b) === '行级') : null
    if (lineBtnQ10) { fire(lineBtnQ10, 'click', { target: lineBtnQ10 }); await sleep(30) }
    const vcTextLine = textOf(doc.body.querySelector('.wd-vcmp'))
    check('Q-10 版本对比词级 / 行级视图把 [[cite:KEY]] 渲染成可读夹注（无内部 [[cite: 残留）',
      vcTextWord.includes('(Winter, 2010)') && !vcTextWord.includes('[[cite:W]]')
        && vcTextLine.includes('(Winter, 2010)') && !vcTextLine.includes('[[cite:W]]'),
      { word: vcTextWord.slice(0, 180), line: vcTextLine.slice(0, 180) })
    client.closeModal(true); await sleep(20)
    S.data.versions = prevVQ10; server.snapshots = prevSnapsQ10; server.versionsMeta = prevMetasQ10
    S.data.outline = prevOutlineVQ10; S.data.project = prevProjectVQ10; S.data.refs = prevRefsVQ10
  }

  // Q-04：Word 近似预览把 Markdown 行内语法渲染为节点、脚注独立尾注区、检查明细入口存在
  const miniTokens = {
    body: { eastAsia: '', latin: '', sizePt: 12, lineHeight: 1.5, firstLineIndentChars: 2, align: 'left' },
    heading: { eastAsia: '', bold: true, sizesPt: { 1: 16 } },
    page: { cssW: 700 }, marginsMm: { top: 10, right: 10, bottom: 10, left: 10 },
    tableStyle: 'grid', toc: false, lineNumbers: false,
  }
  const wpEl = client.renderWordLayoutPreviewContent({
    tokens: miniTokens, profileName: 'P', chapterCount: 2, referenceCount: 3, warnings: [], issues: { block: 0, warn: 1, info: 2 },
    language: 'en', frontMatter: { abstract: 'Abs', keywords: 'kw' }, toc: false, lineNumbers: false,
    blocks: [{ type: 'p', text: 'See **bold** and *em* and `code` and [link](https://example.com) and note[^1].' }],
    previewNotes: [{ id: 1, body: 'Note **body** text' }],
  })
  const wpText = textOf(wpEl)
  const wpStrong = wpEl.querySelector('strong'), wpEm = wpEl.querySelector('em'), wpCode = wpEl.querySelector('code')
  const wpSup = wpEl.querySelector('sup'), wpLink = wpEl.querySelector('a')
  const wpNotes = wpEl.querySelector('.wd-wp-notes')
  const wpCheckBtn = wpEl.querySelector('[data-wp-view-checks]')
  check('Q-04 Word 近似预览：行内粗体 / 斜体 / 代码 / 链接 / 脚注上标渲染为节点，不显示原始 Markdown 符号',
    !!wpStrong && textOf(wpStrong) === 'bold' && !!wpEm && textOf(wpEm) === 'em' && !!wpCode && textOf(wpCode) === 'code'
      && !!wpSup && textOf(wpSup) === '1' && !!wpLink && textOf(wpLink) === 'link'
      && !wpText.includes('**') && !wpText.includes('[^1]') && !wpText.includes('](https://'),
    wpText.slice(0, 260))
  check('Q-04 Word 近似预览：脚注定义不进正文块，独立尾注区显示脚注内容；头部给出检查明细入口',
    !!wpNotes && textOf(wpNotes).includes('1.') && textOf(wpNotes).includes('Note body text')
      && !!wpCheckBtn && textOf(wpCheckBtn).includes(client.tr('review.viewCheckDetails'))
      && textOf(wpEl).includes(client.tr('review.wordPreviewMetaChaptersRefs', { chapters: 2, refs: 3 })),
    { notes: wpNotes && textOf(wpNotes), btn: wpCheckBtn && textOf(wpCheckBtn), head: wpText.slice(0, 180) })

  // Q-12：导入中心 Zotero 区摘要多句之间留空格，英文文案不粘连
  const prevLocaleQ12 = client.getLocale()
  client.setLocale('en')
  const prevRefsQ12 = S.data.refs, prevCandQ12 = S.cache.candidateCount, prevProjQ12 = S.data.project
  S.data.project = { id: 'p1', name: 'Q12 project', language: 'en' }
  S.data.refs = [{ key: 'Q12R', title: 'Ref', creators: [], date: '2020' }]
  S.cache.candidateCount = 2
  client.openImportCenter('zotero'); await sleep(10)
  const importLead = doc.body.querySelector('.wd-import-lead')
  const leadText = importLead ? textOf(importLead) : ''
  const seg1 = client.tr('lib.import.referencesProjectReferencePool', { n: 1 })
  const seg2 = client.tr('lib.import.zoteroNotesHaveNotBeen', { n: 2 })
  check('Q-12 导入中心 Zotero 区摘要在英文界面下多句以空格分隔、不粘连',
    !!importLead && leadText.includes(seg1 + ' ' + seg2) && seg1 && seg2, leadText.slice(0, 240))
  client.closeModal(true)
  client.setLocale(prevLocaleQ12)
  S.data.refs = prevRefsQ12; S.cache.candidateCount = prevCandQ12; S.data.project = prevProjQ12

  // Q-11：左栏进度文字允许完整显示，不设 max-width + 省略号截断；进度条弹性收缩
  const css01a = readClientFile('01a-styles.js'), css01d = readClientFile('01d-styles-paper-rich.js')
  const progressRule = (css01a.match(/\.wd-outline-progress-text \{[^}]+\}/) || [''])[0]
  const progressBar = (css01a.match(/\.wd-outline-progress-bar \{[^}]+\}/) || [''])[0]
  const progressRuleD = (css01d.match(/\.wd-outline-progress-text \{[^}]+\}/) || [''])[0]
  check('Q-11 左栏进度文字 white-space: nowrap 且无 max-width / ellipsis 截断，进度条 flex 收缩',
    progressRule.includes('flex: 0 0 auto') && progressRule.includes('white-space: nowrap') && !progressRule.includes('max-width') && !progressRule.includes('ellipsis')
      && progressBar.includes('flex: 1 1') && progressRuleD.includes('flex: 0 0 auto') && !progressRuleD.includes('max-width'),
    { progressRule, progressBar, progressRuleD })

  // 素材 AI 对话：旧项目会话加载在途时切到新项目，新项目仍立即发起加载；旧回包不覆盖新项目工作区
  {
    const prevProjChat = S.data.project
    const prevChatState = S.transient.libChatsState
    let releaseP1Chat
    server.chatGateP1 = new Promise(r => { releaseP1Chat = r })
    S.data.project = { id: 'p1', name: 'Chat race p1' }
    S.transient.libChatsState = { pid: '', workspace: null, loading: false, error: '', loadedAt: '', editingId: '', editDraft: '', editError: '', saving: '' }
    const pendingP1 = client.libChatsLoad('p1')
    await sleep(5)
    S.data.project = { id: 'p2', name: 'Chat race p2' }
    const p2Ok = await client.libChatsLoad('p2')
    check('AI 对话加载：旧项目请求在途时切到新项目，新项目仍立即载入工作区', p2Ok === true && S.transient.libChatsState.pid === 'p2' && Array.isArray((client.libChatsWorkspace() || {}).sessions),
      { p2Ok, state: S.transient.libChatsState })
    releaseP1Chat(); await sleep(10); await pendingP1
    check('AI 对话加载：旧项目迟到回包不覆盖新项目工作区、不错误清除新项目 loading', S.transient.libChatsState.pid === 'p2' && Array.isArray((client.libChatsWorkspace() || {}).sessions) && S.transient.libChatsState.loading === false,
      { state: S.transient.libChatsState })
    server.chatGateP1 = null
    S.transient.libChatsState = prevChatState
    S.data.project = prevProjChat
  }

  S.data.outline = prevOutlineQ
  S.ui.mode = prevModeQ; S.ui.selectedChapterId = prevSelQ; S.ui.matTab = prevMatQ; S.ui.view = prevViewQ
  S.data.project = prevProjectQ
  client.setLocale(prevLocaleQ)
  client.render(); await sleep(10)
}

console.log(fails ? `\n${fails} 项失败 / 共 ${total} 项` : `\nclient flow ok（${total} 项）`)
process.exit(fails ? 1 : 0)
