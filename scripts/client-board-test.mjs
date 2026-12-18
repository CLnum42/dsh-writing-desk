// 回归测试（纯 Node，无需浏览器）：整理视图（资料库·笔记 → 整理）的卡片墙。
//
// 背景：整理视图是笔记「分类 → 提炼大纲」的第二步，交互全在 DOM 上（拖放、列内调序、提升为大纲），
// 没有浏览器就测不到。这里把 src/client/*.js 整个拼进一个闭包，配一个最小假 DOM 与假服务端，
// 直接调用真实的渲染与动作函数，覆盖：
//   1) 卡片墙渲染：列 = 主题 + 未归类、一条笔记只出现在第一个主题列、清单视图不受影响；
//   2) 跨列拖放 = 改主主题 + 写列顺序；列内 ↑/↓ 调序；「移到…」菜单；
//   3) 「隐藏已用」与新建主题列；
//   4) 提升为大纲骨架：新建一章 / 并入已有章节（不重复建卡）/ 新建子章节，并排队保存大纲。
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
function sanitizeOrder(raw, topicIds, noteIds) {
  const out = {}
  for (const k of Object.keys(raw || {})) {
    if (k !== 'none' && !topicIds.includes(k)) continue
    const list = []
    for (const id of Array.isArray(raw[k]) ? raw[k] : []) {
      if (!noteIds.includes(id) || list.includes(id)) continue
      list.push(id)
    }
    if (list.length) out[k] = list
  }
  return out
}
let server = null   // { project, notes }
function makeFetch() {
  return async (url, opts = {}) => {
    const method = opts.method || 'GET'
    const body = opts.body ? JSON.parse(opts.body) : undefined
    const p = String(url).replace(/^.*\/api\/writing-desk/, '')
    calls.push({ method, path: p, body })
    const json = data => ({ ok: true, status: 200, json: async () => data, text: async () => JSON.stringify(data) })
    if (method === 'PATCH' && p === '/projects/p1') {
      // 与服务端 sanitizeTopicList 一样：没有合法 id 的主题由服务端补一个
      if (Array.isArray(body.topics)) {
        server.project.topics = body.topics
          .map((t, i) => ({ id: typeof t.id === 'string' && t.id ? t.id : `tp_new${i}`, name: String((t && t.name) || '').trim() }))
          .filter(t => t.name)
      }
      if (body.topicOrder) server.project.topicOrder = sanitizeOrder(body.topicOrder, server.project.topics.map(t => t.id), server.notes.map(n => n.id))
      if (body.topicRank && typeof body.topicRank === 'object') {
        const topicIds = server.project.topics.map(t => t.id)
        const noteIds = server.notes.map(n => n.id)
        const rank = {}
        for (const k of Object.keys(body.topicRank)) {
          const v = body.topicRank[k]
          if (!topicIds.includes(k) || !v || typeof v !== 'object') continue
          const reasons = {}
          for (const id of Object.keys(v.reasons || {})) if (noteIds.includes(id) && String(v.reasons[id] || '').trim()) reasons[id] = String(v.reasons[id]).trim()
          if (Object.keys(reasons).length) rank[k] = { at: v.at || '', reasons }
        }
        server.project.topicRank = rank
      }
      return json({ project: JSON.parse(JSON.stringify(server.project)), stats: {} })
    }
    if (method === 'GET' && p === '/projects/p1/notes?summary=1') return json({ notes: JSON.parse(JSON.stringify(server.notes)) })
    if (method === 'POST' && p === '/projects/p1/notes/rank') {
      const reply = server.rankReply || { order: [], reasons: {} }
      server.project.topicOrder = { ...(server.project.topicOrder || {}), [body.column]: reply.order.slice() }
      server.project.topicRank = { ...(server.project.topicRank || {}), [body.column]: { at: '2026-12-18T10:00:00.000Z', reasons: reply.reasons } }
      return json({ column: body.column, order: reply.order.slice(), rank: server.project.topicRank[body.column], project: JSON.parse(JSON.stringify(server.project)) })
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
    if (method === 'PUT' && /^\/projects\/p1\/notes\/[\w-]+$/.test(p)) {
      const id = p.split('/').pop()
      const note = server.notes.find(n => n.id === id)
      if (Array.isArray(body.topics)) note.topics = body.topics.filter(t => server.project.topics.some(x => x.id === t))
      return json({ note: JSON.parse(JSON.stringify(note)) })
    }
    if (method === 'PUT' && p === '/projects/p1/outline') return json({ ok: true, revision: ++revision })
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
    buildLibraryInner, buildNoteBoard, setNoteView, boardDrop, boardMove, boardKeyOf, boardFullOrder, boardColumns, noteGist,
    openPromoteModal, openBoardMoveMenu, projectTopics, createTopic, closeAllModals, refreshRegion,
    batchMergeSamePage, mergeGroupsForSelection, batchRank: boardRankColumn, undoRank: boardUndoRank,
    get libListRefresh() { return libListRefresh },
    get noteRowEls() { return noteRowEls },
    setRoot(el) { rootEl = el },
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
function textOf(el) { return el.textContent.replace(/\s+/g, ' ').trim() }
function findByText(rootEl, sel, text) {
  return rootEl.querySelectorAll(sel).find(el => textOf(el).includes(text)) || null
}

/* ── 数据 ── */
const notes = [
  { id: 'n1', title: '访谈笔记', content: '霍克思是闵福德唯一的老师。这句是第二句。', kind: 'zotero-annotation', source: { kind: 'zotero-annotation', itemKey: 'ITEM1', annotationId: 'ANN_1', attachmentKey: '', color: '#ffd400', page: 12 }, topics: ['tp_1'], updatedAt: '2026-12-01T10:00:00Z' },
  { id: 'n2', title: '方法笔记', content: '语料库方法可以量化风格。', kind: 'zotero-annotation', source: { itemKey: 'ITEM1', color: '#2ea8e5', page: 3 }, topics: ['tp_2'], updatedAt: '2026-12-02T10:00:00Z' },
  { id: 'n3', title: '未归类笔记', content: '还没想好放哪。', kind: 'local', source: {}, topics: [], updatedAt: '2026-12-03T10:00:00Z' },
  { id: 'n4', title: '第二主题', content: '它同时属于两个主题，但只出现在第一个主题列。', kind: 'zotero-note', source: { itemKey: 'ITEM2', color: '#ff6666' }, topics: ['tp_1', 'tp_2'], updatedAt: '2026-12-04T10:00:00Z' },
]
server = {
  project: { id: 'p1', name: '冒烟项目', topics: [{ id: 'tp_1', name: '研究对象' }, { id: 'tp_2', name: '研究方法' }] },
  notes: JSON.parse(JSON.stringify(notes)),
}
S.data.project = JSON.parse(JSON.stringify(server.project))
S.data.notes = JSON.parse(JSON.stringify(notes))
S.data.refs = [{ key: 'ITEM1', title: '访谈闵福德' }, { key: 'ITEM2', title: '红楼梦译本比较' }]
S.data.files = []
S.data.outline = []
S.data.outlineRevision = 1
S.ui.mode = 'library'
S.ui.libTab = 'notes'
S.ui.noteView = 'board'
S.transient.ready = true

const host = new El('div')
const region = new El('div')
region.setAttribute('data-region', 'lib')
host.appendChild(region)
client.setRoot(host)
client.appendChildren(region, [client.buildLibraryInner()])

/* ── 1) 卡片墙渲染 ── */
{
  const cols = region.querySelectorAll('.wd-board-col')
  check('三列：两个主题 + 未归类', cols.length === 3, cols.map(c => c.getAttribute('data-col-key')))
  const byKey = Object.fromEntries(cols.map(c => [c.getAttribute('data-col-key'), c.querySelectorAll('.wd-bcard').map(x => x.getAttribute('data-note-id'))]))
  // 默认按「最近更新」倒序：n4(12-04) 在 n1(12-01) 前面
  check('笔记只出现在第一个主题列', JSON.stringify(byKey.tp_1) === JSON.stringify(['n4', 'n1']) && JSON.stringify(byKey.tp_2) === JSON.stringify(['n2']) && JSON.stringify(byKey.none) === JSON.stringify(['n3']), byKey)
  check('卡片总数 = 笔记数', region.querySelectorAll('.wd-bcard').length === 4)
  check('资料库主体带上 board 修饰类', !!region.querySelector('.wd-lib-body.board'))
  check('导航里有「清单｜整理」开关且当前在整理', !!findByText(region, '.wd-seg-btn', '整理') && findByText(region, '.wd-seg-btn', '整理').classList.contains('on'))
  check('整理视图隐藏了排序 / 分组 / 主题筛选', region.querySelectorAll('.wd-left-tools select').length === 1, region.querySelectorAll('.wd-left-tools select').length)
  check('有「新建主题」与「隐藏已用」', !!findByText(region, '.wd-board-addcol', '新建主题') && !!findByText(region, '.wd-picker-check', '隐藏已用'))
  const card = region.querySelector('.wd-bcard[data-note-id="n1"]')
  check('卡片带标题 / 摘录 / 来源 / 色块', textOf(card).includes('访谈笔记') && textOf(card).includes('霍克思是闵福德唯一的老师') && textOf(card).includes('访谈闵福德') && textOf(card).includes('p.12') && !!card.querySelector('.wd-swatch'), textOf(card))
  check('摘录只取首句', textOf(card.querySelector('.wd-bcard-x')) === '霍克思是闵福德唯一的老师。', textOf(card.querySelector('.wd-bcard-x')))
  const firstCard = region.querySelector('.wd-board-col[data-col-key="tp_1"] .wd-bcard')
  const acts = firstCard.querySelectorAll('.wd-bcard-acts .wd-iconbtn')
  check('列首卡的上移按钮置灰、末卡的下移置灰', acts[0].disabled === true && acts[1].disabled === false, [acts[0].disabled, acts[1].disabled])
  const colCards = region.querySelectorAll('.wd-board-col[data-col-key="tp_1"] .wd-bcard')
  const lastCard = colCards[colCards.length - 1]
  check('列末卡的下移按钮置灰', lastCard.querySelectorAll('.wd-bcard-acts .wd-iconbtn')[1].disabled === true)
}

/* ── 2) 清单视图不受影响 ── */
{
  S.ui.noteView = 'list'
  region.innerHTML = ''
  client.appendChildren(region, [client.buildLibraryInner()])
  check('清单视图没有卡片墙', region.querySelectorAll('.wd-board-col').length === 0)
  check('清单视图仍渲染笔记行', region.querySelectorAll('.wd-listitem').length === 4, region.querySelectorAll('.wd-listitem').length)
  S.ui.noteView = 'board'
  region.innerHTML = ''
  client.appendChildren(region, [client.buildLibraryInner()])
}

/* ── 3) 跨列拖放：改主主题 + 写顺序 ── */
{
  const src = region.querySelector('.wd-bcard[data-note-id="n3"]')
  const dst = region.querySelector('.wd-bcard[data-note-id="n1"]')
  fire(src, 'mousedown', { target: src })
  fire(src, 'dragstart', { target: src })
  check('拖动开始后卡片标记为 dragging', src.classList.contains('dragging'))
  fire(dst, 'dragover', { target: dst, clientY: 1 })
  check('落点指示：上半 = 插到前面', dst.classList.contains('drop-before'))
  fire(dst, 'drop', { target: dst, clientY: 1 })
  fire(src, 'dragend', { target: src })
  await sleep(30)
  const put = calls.find(c => c.method === 'PUT' && c.path === '/projects/p1/notes/n3')
  check('跨列拖放写了主主题（目标排最前）', put && JSON.stringify(put.body.topics) === JSON.stringify(['tp_1']), put && put.body)
  const patch = calls.filter(c => c.method === 'PATCH' && c.path === '/projects/p1').pop()
  check('顺序落库：n3 插到 n1 前面', patch && JSON.stringify(patch.body.topicOrder.tp_1) === JSON.stringify(['n4', 'n3', 'n1']), patch && patch.body.topicOrder)
  check('原列顺序里不再有 n3', patch && !patch.body.topicOrder.none, patch && patch.body.topicOrder)
  check('本地状态已同步', JSON.stringify(S.data.notes.find(n => n.id === 'n3').topics) === JSON.stringify(['tp_1']) && JSON.stringify(S.data.project.topicOrder.tp_1) === JSON.stringify(['n4', 'n3', 'n1']), S.data.project.topicOrder)
  check('拖放结束后清掉落点指示与拖动态', !dst.classList.contains('drop-before') && !src.classList.contains('dragging'))
}

/* ── 4) 列内 ↑/↓ 调序 ── */
{
  const card = region.querySelector('.wd-bcard[data-note-id="n1"]')
  const up = card.querySelectorAll('.wd-bcard-acts .wd-iconbtn')[0]
  fire(up, 'click', { target: up })
  await sleep(30)
  const patch = calls.filter(c => c.method === 'PATCH' && c.path === '/projects/p1').pop()
  check('上移一格：n1 越过 n3', patch && JSON.stringify(patch.body.topicOrder.tp_1) === JSON.stringify(['n4', 'n1', 'n3']), patch && patch.body.topicOrder)
  const col = region.querySelector('.wd-board-col[data-col-key="tp_1"]')
  check('重绘后顺序已更新', JSON.stringify(col.querySelectorAll('.wd-bcard').map(x => x.getAttribute('data-note-id'))) === JSON.stringify(['n4', 'n1', 'n3']), col.querySelectorAll('.wd-bcard').map(x => x.getAttribute('data-note-id')))
}

/* ── 5) 「移到…」菜单（键盘可达路径） ── */
{
  const card = region.querySelector('.wd-bcard[data-note-id="n2"]')
  const more = card.querySelectorAll('.wd-bcard-acts .wd-iconbtn')[2]
  fire(more, 'click', { target: more })
  const menu = doc.body.querySelector('.wd-menu')
  check('「移到…」菜单列出所有列 + 打主题', !!menu && menu.querySelectorAll('.wd-menu-item').length === 4, menu && menu.querySelectorAll('.wd-menu-item').length)
  const cur = findByText(menu, '.wd-menu-item', '研究方法')
  check('当前所在列被禁用', !!cur && cur.disabled === true)
  const target = findByText(menu, '.wd-menu-item', '研究对象')
  fire(target, 'click', { target })
  await sleep(30)
  const put = calls.filter(c => c.method === 'PUT' && c.path === '/projects/p1/notes/n2').pop()
  check('菜单移动把主主题换成研究对象（保留另一个主题）', put && JSON.stringify(put.body.topics) === JSON.stringify(['tp_1', 'tp_2']), put && put.body)
}

/* ── 6) 隐藏已用 ── */
{
  S.data.outline = [{ id: 'c1', title: '第一章', requirement: '', targetWords: 0, draft: '', noteIds: ['n1'], fileIds: [], refKeys: [], storyboard: [], children: [] }]
  S.ui.boardHideUsed = true
  region.innerHTML = ''
  client.appendChildren(region, [client.buildLibraryInner()])
  const ids = region.querySelectorAll('.wd-bcard').map(x => x.getAttribute('data-note-id'))
  check('「隐藏已用」把已关联章节的笔记藏起来', !ids.includes('n1') && ids.length === 3, ids)
  S.ui.boardHideUsed = false
  S.data.outline = []
  region.innerHTML = ''
  client.appendChildren(region, [client.buildLibraryInner()])
}

/* ── 7) 提升为大纲骨架（新建一章） ── */
{
  const col = region.querySelector('.wd-board-col[data-col-key="tp_1"]')
  const btn = col.querySelectorAll('.wd-board-head .wd-iconbtn').find(b => String(b.title || '').includes('提升'))
  fire(btn, 'click', { target: btn })
  const modal = doc.body.querySelector('.wd-modal')
  check('提升弹窗打开', !!modal && textOf(modal).includes('提升为大纲骨架'))
  const before = calls.length
  const ok = findByText(modal, '.wd-btn-primary', '提升')
  fire(ok, 'click', { target: ok })
  const ch = S.data.outline[0]
  check('新建了一章，标题取主题名', !!ch && ch.title === '研究对象', ch && ch.title)
  check('每条笔记一张段落卡', !!ch && ch.storyboard.length === 4, ch && ch.storyboard.length)
  const card3 = ch && ch.storyboard.find(c => c.evidence[0] && c.evidence[0].id === 'n3')
  check('段落卡：要点 = 笔记首句，材料 = 这条笔记', !!card3 && card3.claim === '还没想好放哪。' && card3.evidence[0].kind === 'note' && String(card3.note).includes('本地笔记'), card3)
  check('勾了「加入该章材料」时写进 noteIds', !!ch && ch.noteIds.length === 4, ch && ch.noteIds)
  await sleep(900)
  const put = calls.slice(before).find(c => c.method === 'PUT' && c.path === '/projects/p1/outline')
  check('大纲结构变化已排队保存', !!put && Array.isArray(put.body.chapters) && put.body.chapters.length === 1, !!put)
}

/* ── 8) 并入已有章节：同一批笔记不重复建卡 ── */
{
  const col = region.querySelector('.wd-board-col[data-col-key="tp_1"]')
  const btn = col.querySelectorAll('.wd-board-head .wd-iconbtn').find(b => String(b.title || '').includes('提升'))
  fire(btn, 'click', { target: btn })
  const modal = doc.body.querySelectorAll('.wd-modal').pop()
  check('第二次打开提升弹窗', !!modal)
  const sel = modal.querySelector('select')
  const opts = sel.querySelectorAll('option')
  const into = opts.find(o => String(o.value || '').startsWith('into:'))
  check('弹窗里有「并入已有章节」选项', !!into, opts.map(o => o.value))
  sel.value = into.value
  fire(sel, 'change', { target: sel })
  const titleInput = modal.querySelector('input.wd-input')
  check('并入已有章节时标题框置灰', titleInput.disabled === true)
  const ok = findByText(modal, '.wd-btn-primary', '提升')
  fire(ok, 'click', { target: ok })
  const ch = S.data.outline[0]
  check('并入不新建章节、也不重复建卡', S.data.outline.length === 1 && ch.storyboard.length === 4, { n: S.data.outline.length, cards: ch.storyboard.length })
  const toastText = doc.body.querySelectorAll('.wd-toast-msg').map(textOf).join(' | ')
  check('提示里说明跳过了已在该章的笔记', /跳过 4 条/.test(toastText), toastText)
}

/* ── 9) 新建子章节 ── */
{
  const col = region.querySelector('.wd-board-col[data-col-key="tp_1"]')
  const btn = col.querySelectorAll('.wd-board-head .wd-iconbtn').find(b => String(b.title || '').includes('提升'))
  fire(btn, 'click', { target: btn })
  const modal = doc.body.querySelectorAll('.wd-modal').pop()
  const sel = modal.querySelector('select')
  const child = sel.querySelectorAll('option').find(o => String(o.value || '').startsWith('child:'))
  sel.value = child.value
  fire(sel, 'change', { target: sel })
  const titleInput = modal.querySelector('input.wd-input')
  check('新建子章节时标题框可改', titleInput.disabled === false)
  titleInput.value = '访谈与生平'
  const ok = findByText(modal, '.wd-btn-primary', '提升')
  fire(ok, 'click', { target: ok })
  const ch = S.data.outline[0]
  const sub = ch.children && ch.children[0]
  check('子章节挂到所选章节之下', !!sub && sub.title === '访谈与生平' && sub.storyboard.length === 4, sub && { t: sub.title, n: sub.storyboard.length })
}

/* ── 10) 新建主题列 ── */
{
  const addBtn = findByText(region, '.wd-board-addcol', '新建主题')
  fire(addBtn, 'click', { target: addBtn })
  const input = region.querySelector('.wd-board-addcol input')
  check('点「新建主题」变成输入框', !!input)
  input.value = '理论视角'
  fire(input, 'keydown', { target: input, key: 'Enter' })
  await sleep(30)
  const patch = calls.filter(c => c.method === 'PATCH' && c.path === '/projects/p1').pop()
  check('回车新建主题并落库', patch && Array.isArray(patch.body.topics) && patch.body.topics.some(t => t.name === '理论视角'), patch && patch.body.topics)
  const cols = region.querySelectorAll('.wd-board-col')
  check('新主题出现为一列（空列）', cols.length === 4 && !!region.querySelector('.wd-board-col[data-col-key="none"]'), cols.map(c => c.getAttribute('data-col-key')))
}

/* ── 11) 拖进「未归类」= 清空主题 ── */
{
  const src = region.querySelector('.wd-bcard[data-note-id="n4"]')      // n4 挂着两个主题
  const colNone = region.querySelector('.wd-board-col[data-col-key="none"]')
  check('未归类列此刻是空的', !!colNone && colNone.querySelectorAll('.wd-bcard').length === 0, colNone && colNone.querySelectorAll('.wd-bcard').length)
  fire(src, 'mousedown', { target: src })
  fire(src, 'dragstart', { target: src })
  fire(colNone, 'dragover', { target: colNone })
  check('拖到列空白处：整列显示 drop-into 指示', colNone.classList.contains('drop-into'))
  fire(colNone, 'drop', { target: colNone })
  fire(src, 'dragend', { target: src })
  await sleep(30)
  const put = calls.filter(c => c.method === 'PUT' && c.path === '/projects/p1/notes/n4').pop()
  check('拖进未归类：主题整列清空（不是原样发回去）', put && Array.isArray(put.body.topics) && put.body.topics.length === 0, put && put.body)
  check('本地状态同步为空主题', JSON.stringify(S.data.notes.find(n => n.id === 'n4').topics) === '[]', S.data.notes.find(n => n.id === 'n4').topics)
  const patch = calls.filter(c => c.method === 'PATCH' && c.path === '/projects/p1').pop()
  check('顺序写进未归类列', patch && JSON.stringify(patch.body.topicOrder.none) === JSON.stringify(['n4']), patch && patch.body.topicOrder)
  const noneIds = region.querySelectorAll('.wd-board-col[data-col-key="none"] .wd-bcard').map(x => x.getAttribute('data-note-id'))
  check('重绘后卡片落在未归类列、不再出现在主题列', noneIds.includes('n4') && !region.querySelector('.wd-board-col[data-col-key="tp_1"] .wd-bcard[data-note-id="n4"]'), noneIds)
}

/* ── 12) AI 相关性排序（只排序 + 理由，可撤销） ── */
{
  S.ui.model = { provider: 'mock', model: 'mock-fast' }
  server.rankReply = { order: ['n2', 'n3', 'n1'], reasons: { n2: '提供了可统计的方法', n3: '尚未归类但切题', n1: '访谈佐证' } }
  region.innerHTML = ''
  client.appendChildren(region, [client.buildLibraryInner()])
  const col = region.querySelector('.wd-board-col[data-col-key="tp_1"]')
  const beforeIds = col.querySelectorAll('.wd-bcard').map(x => x.getAttribute('data-note-id'))
  const ai = col.querySelector('.wd-board-head .wd-board-ai')
  check('列头有 AI 相关性排序按钮（未归类列没有）', !!ai && !region.querySelector('.wd-board-col[data-col-key="none"] .wd-board-ai'))
  check('未排序时不带已排序标记', !!ai && !ai.classList.contains('is-on'))
  fire(ai, 'click', { target: ai })
  await sleep(10)
  const modal = doc.body.querySelectorAll('.wd-modal').pop()
  check('点 AI 排序先弹确认框，说明只排序不改主题', !!modal && textOf(modal).includes('只调整这一列里的顺序') && textOf(modal).includes('不会改主题'), modal && textOf(modal).slice(0, 120))
  const ok = findByText(modal, '.wd-btn-primary', '开始排序')
  fire(ok, 'click', { target: ok })
  await sleep(60)
  const post = calls.filter(c => c.method === 'POST' && c.path === '/projects/p1/notes/rank').pop()
  check('排序请求带上列与模型', !!post && post.body.column === 'tp_1' && post.body.provider === 'mock' && post.body.model === 'mock-fast', post && post.body)
  const colAfter = region.querySelector('.wd-board-col[data-col-key="tp_1"]')
  const orderAfter = colAfter.querySelectorAll('.wd-bcard').map(x => x.getAttribute('data-note-id'))
  check('卡片按 AI 顺序重排', JSON.stringify(orderAfter) === JSON.stringify(['n2', 'n3', 'n1']), orderAfter)
  const why2 = colAfter.querySelector('.wd-bcard[data-note-id="n2"] .wd-bcard-why')
  check('卡片显示 AI 排序理由', !!why2 && textOf(why2).includes('提供了可统计的方法'), why2 && textOf(why2))
  check('列头按钮显示已排序态', colAfter.querySelector('.wd-board-ai').classList.contains('is-on'))
  const undo = findByText(region, '.wd-linkbtn', '撤销 AI 排序')
  check('卡片墙工具条出现「撤销 AI 排序」', !!undo)
  fire(undo, 'click', { target: undo })
  await sleep(60)
  const patch = calls.filter(c => c.method === 'PATCH' && c.path === '/projects/p1').pop()
  check('撤销：把列顺序恢复成排序前并清掉理由', !!patch && JSON.stringify(patch.body.topicOrder.tp_1) === JSON.stringify(beforeIds) && !patch.body.topicRank.tp_1 && !!patch.body.topicRank, patch && { o: patch.body.topicOrder, beforeIds, r: patch.body.topicRank })
  const colUndo = region.querySelector('.wd-board-col[data-col-key="tp_1"]')
  check('撤销后卡片恢复原顺序、理由消失', JSON.stringify(colUndo.querySelectorAll('.wd-bcard').map(x => x.getAttribute('data-note-id'))) === JSON.stringify(beforeIds) && !colUndo.querySelector('.wd-bcard-why'))
}

/* ── 13) 同页高亮合并（批操作条 + 确认框 + 合并后刷新） ── */
{
  const extra = { id: 'n1b', title: '访谈笔记', content: '同一页的第二条高亮：闵福德在序言里回忆。', kind: 'zotero-annotation', source: { kind: 'zotero-annotation', itemKey: 'ITEM1', attachmentKey: '', annotationId: 'ANN_2', page: 12, color: '#ffd400' }, topics: ['tp_1'], updatedAt: '2026-12-05T10:00:00Z' }
  S.data.notes.push(extra); server.notes.push(JSON.parse(JSON.stringify(extra)))
  S.transient.noteSel = new Set(['n1', 'n1b', 'n3'])
  const groups = client.mergeGroupsForSelection()
  check('选中里只把同一页的两条高亮算作一组（本地笔记不算）', groups.length === 1 && groups[0].length === 2, groups.map(g => g.map(n => n.id)))
  const p = client.batchMergeSamePage()
  await sleep(10)
  const modal = doc.body.querySelectorAll('.wd-modal').pop()
  check('合并前弹确认框，逐组列出并写明保留规则', !!modal && textOf(modal).includes('p.12：2 条 → 1 条') && textOf(modal).includes('保留最早的那条笔记') && textOf(modal).includes('不会被自动覆盖'), modal && textOf(modal).slice(0, 160))
  const ok = findByText(modal, '.wd-btn-primary', '合并 1 组')
  fire(ok, 'click', { target: ok })
  await p
  await sleep(80)
  const post = calls.filter(c => c.method === 'POST' && c.path === '/projects/p1/notes/merge').pop()
  check('合并请求带上全部选中 id（服务端按组自己算）', !!post && JSON.stringify(post.body.noteIds.sort()) === JSON.stringify(['n1', 'n1b', 'n3']), post && post.body)
  const merged = S.data.notes.find(n => n.id === 'n1')
  check('合并后保留最早的笔记、移除另一条，本地笔记不动', !!merged && !S.data.notes.some(n => n.id === 'n1b') && S.data.notes.some(n => n.id === 'n3'), S.data.notes.map(n => n.id))
  check('合并后的笔记来源记着全部批注 id 并标记合并', merged && merged.source && merged.source.merged === true && JSON.stringify(merged.source.annotationIds) === JSON.stringify(['ANN_1', 'ANN_2']), merged && merged.source)
  check('合并后选中清空并提示结果', S.transient.noteSel.size === 0 && doc.body.querySelectorAll('.wd-toast-msg').map(textOf).join(' | ').includes('已合并 1 组同页批注'), doc.body.querySelectorAll('.wd-toast-msg').map(textOf).join(' | '))
}

client.closeAllModals()
console.log(fails ? `\n${fails} / ${total} 项失败` : `\nboard ok（${total} 项）`)
process.exit(fails ? 1 : 0)
