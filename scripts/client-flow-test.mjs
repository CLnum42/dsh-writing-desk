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
    const walk = n => { for (const c of n.children) { if (c.id === id) { found = c; return } walk(c); if (found) return } }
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
    if (method === 'POST' && p === '/projects/p1/notes') {
      const note = { id: 'n_new1', title: body.title || '未命名笔记', content: body.content || '', kind: 'markdown', tags: body.tags || [], source: null, createdAt: '2026-12-18T12:00:00.000Z', updatedAt: '2026-12-18T12:00:00.000Z' }
      server.notes.push(note)
      return json({ note })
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
    setRoot(el) { rootEl = el },
    render, currentSeg, setSeg, segCounts, inboxCounts, renderSegNav, renderInboxTriad,
    buildLibraryInner, refreshRegion, notePassesFilter, usageOf, WORKFLOW_SEGS,
  }
`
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
function textOf(el) { return String(el.textContent || '').replace(/\s+/g, ' ').trim() }

/* ── 数据：两级大纲（1 个待写叶子、1 个草稿叶子、1 个定稿叶子）+ 3 条笔记（1 条已挂、2 条未归类） ── */
const ch = (id, title, draft, extra = {}) => ({ id, title, requirement: '', targetWords: 0, draft, noteIds: [], fileIds: [], refKeys: [], storyboard: [], children: [], ...extra })
const outline = [
  ch('c1', '第一章', '', { noteIds: ['n1'], children: [ch('c1a', '研究背景', '')] }),
  ch('c2', '第二章', '已经写了一段。'),
  ch('c3', '第三章', '这一章定稿了。', { done: true }),
]
const notes = [
  { id: 'n1', title: '已挂的笔记', content: '挂在第一章。', kind: 'local', source: {}, updatedAt: '2026-12-01T10:00:00Z' },
  { id: 'n2', title: '未归类 A', content: '还没挂。', kind: 'local', source: {}, updatedAt: '2026-12-02T10:00:00Z' },
  { id: 'n3', title: '未归类 B', content: '也没挂。', kind: 'local', source: {}, updatedAt: '2026-12-03T10:00:00Z' },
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

/* ── 1) 段位由既有状态派生 ── */
{
  S.ui.mode = 'library'; S.ui.noteView = 'list'
  check('library + 清单 = ① 资料库', client.currentSeg() === 'inbox')
  S.ui.noteView = 'board'
  check('library + 整理 = ② 整理', client.currentSeg() === 'organize')
  S.ui.mode = 'write'
  check('write = ③ 整合', client.currentSeg() === 'draft')
  S.ui.mode = 'body'
  check('body = ④ 正文', client.currentSeg() === 'body')
  S.ui.mode = 'library'; S.ui.noteView = 'list'
  client.render()
  await sleep(10)
}

/* ── 2) 顶栏四段与派生计数 ── */
{
  const segs = host.querySelectorAll('.wd-flowseg-btn')
  check('四段按流程顺序排列', segs.length === 4 && textOf(segs[0]).includes('①') && textOf(segs[1]).includes('②') && textOf(segs[2]).includes('③') && textOf(segs[3]).includes('④'), segs.map(textOf))
  check('段与段之间有箭头', host.querySelectorAll('.wd-flowseg-arrow').length === 3)
  check('当前段高亮在 ① 资料库', segs[0].classList.contains('on') && !segs[1].classList.contains('on'))
  const badges = segs.map(b => { const x = b.querySelector('.wd-flowseg-badge'); return x ? textOf(x) : '' })
  check('① 徽标 = 未归类 2', badges[0] === '2', badges)
  check('② 徽标 = 未归类 2', badges[1] === '2', badges)
  check('③ 徽标 = 待写 1（只数叶子）', badges[2] === '1', badges)
  check('④ 徽标 = 草稿 2（定稿的那章不算）', badges[3] === '2', badges)
  const c = client.segCounts()
  check('计数全部派生：未归类 2 / 已挂 1 / 待写 1 / 草稿 2 / 引用问题 0',
    c.unclassified === 2 && c.linked === 1 && c.todo === 1 && c.drafting === 2 && c.issues === 0, c)
  check('待写只数叶子：父节点自己为空不算', !S.data.outline[0].children[0].draft && S.data.outline[0].draft === '')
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
  check('点 ③ 整合：切到写作页', S.ui.mode === 'write' && client.currentSeg() === 'draft')
  check('③ 整合页有大纲栏与纸面', !!host.querySelector('.wd-outline') && !!host.querySelector('.wd-draft'))

  fire(segBtn(3), 'click', { target: segBtn(3) })
  await sleep(10)
  check('点 ④ 正文：切到连续纸面', S.ui.mode === 'body' && client.currentSeg() === 'body' && !!host.querySelector('.wd-body-paper'))

  fire(segBtn(0), 'click', { target: segBtn(0) })
  await sleep(10)
  check('点 ① 资料库：回到清单', S.ui.mode === 'library' && S.ui.noteView === 'list' && client.currentSeg() === 'inbox')
  check('还有待写节也能直接进 ④（不做门禁）', client.segCounts().todo === 1)
}

/* ── 4) inbox 三态 ── */
{
  const triad = host.querySelector('.wd-triad')
  check('清单视图顶部有三态分段', !!triad && triad.querySelectorAll('.wd-triad-btn').length === 3)
  const labels = host.querySelectorAll('.wd-triad-btn').map(textOf)
  check('三态依次是 候选池 / 未归类 / 已挂章节', labels[0].includes('候选池') && labels[1].includes('未归类') && labels[2].includes('已挂章节'), labels)
  check('候选池还没算过 → 显示「…」（不落盘，打开「挑选批注…」才现算）', labels[0].includes('…'), labels[0])
  check('未归类 2 / 已挂章节 1', labels[1].includes('2') && labels[2].includes('1'), labels)
  check('默认清单列出全部 3 条', listRows().length === 3, listRows())

  fire(triadBtn(1), 'click', { target: triadBtn(1) })
  await sleep(10)
  check('点「未归类」：清单只剩未归类的 2 条', S.ui.noteKindFilter === 'unused' && listRows().sort().join(',') === 'n2,n3', listRows())
  check('「未归类」自己高亮', triadBtn(1).classList.contains('on') && !triadBtn(2).classList.contains('on'))

  fire(triadBtn(2), 'click', { target: triadBtn(2) })
  await sleep(10)
  check('点「已挂章节」：清单只剩已挂的 1 条', S.ui.noteKindFilter === 'linked' && listRows().join(',') === 'n1', listRows())
  check('高亮换到「已挂章节」', triadBtn(2).classList.contains('on') && !triadBtn(1).classList.contains('on'))

  fire(triadBtn(2), 'click', { target: triadBtn(2) })
  await sleep(10)
  check('再点一次取消过滤，回到全部', S.ui.noteKindFilter === 'all' && listRows().length === 3, listRows())

  S.cache.candidateCount = 7
  client.refreshRegion('lib')
  await sleep(10)
  check('候选池算过之后显示真实数量', textOf(triadBtn(0)).includes('7'), textOf(triadBtn(0)))
}

/* ── 5) 整理视图不挂三态 ── */
{
  fire(segBtn(1), 'click', { target: segBtn(1) })
  await sleep(10)
  check('② 整理视图里没有三态分段（三态只属于 ① 的清单）', !host.querySelector('.wd-triad'))
  fire(segBtn(0), 'click', { target: segBtn(0) })
  await sleep(10)
}

console.log(fails ? `\n${fails} 项失败 / 共 ${total} 项` : `\nclient flow ok（${total} 项）`)
process.exit(fails ? 1 : 0)
