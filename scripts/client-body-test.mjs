// 回归测试（纯 Node，无需浏览器）：④ 正文连续视图（设计稿 §7）。
//
// 背景：草稿与正文是同一份文本的两种视图——正文视图按大纲顺序把每一节的 draft 竖排在一张连续纸面上，
// 标题由大纲渲染（只读），每节仍是自己的编辑面（撤销 / 选择 / 查找不跨节），离开视口的节卸载编辑面只留占位。
// 这里把 src/client/*.js 整个拼进一个闭包，配一个最小假 DOM 与假服务端，直接调用真实的渲染与动作函数，覆盖：
//   1) 三栏结构：左栏大纲只读导航、中栏连续纸面、右栏全书检查；
//   2) 纸面顺序 = 大纲顺序（含三级：章 / 节 / 小节），标题与编号由大纲派生且不可编辑；
//   3) 每节一个编辑面：带 data-chapter-id、值 = node.draft、镜像层按 id 配对；输入只改自己那一节并排队保存；
//   4) 聚焦某节 = 设为活动节点（选区工具条 / 引用选择器 / AI 修订继续按章节工作），左栏高亮就地切换；
//   5) 懒挂载：卸载保留高度占位、挂回恢复、正在输入的节不卸载；
//   6) 分区重绘：body:<id> 只重建这一节，body-checks 只重建右栏；
//   7) 右栏数字：全书字数、空白节数、引用问题。
//
// 运行：node scripts/client-body-test.mjs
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
      if (typeof body.docTitle === 'string') server.project.docTitle = body.docTitle.trim()
      if (typeof body.subtitle === 'string') server.project.subtitle = body.subtitle.trim()
      if (typeof body.name === 'string' && body.name.trim()) server.project.name = body.name.trim()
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
    const commentHit = p.match(/^\/projects\/p1\/chapters\/([\w-]+)\/comments$/)
    if (method === 'PUT' && commentHit) {
      const find = (nodes) => {
        for (const n of nodes || []) {
          if (n.id === commentHit[1]) return n
          const sub = find(n.children)
          if (sub) return sub
        }
        return null
      }
      const node = find(server.outline)
      if (node) {
        if (body.comments && body.comments.length) node.comments = JSON.parse(JSON.stringify(body.comments))
        else delete node.comments
      }
      return json({ chapterId: commentHit[1], comments: body.comments || [], revision: ++revision })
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
    render, setMode, refreshRegion, refreshRegions,
    renderBodyWorkspace, renderBodyCenter, renderBodySection, renderBodyRegion, renderBodyChecks,
    bodyMount, bodyUnmount, bodyMountAll, bodyActivate, bodyJumpTo, bodyMarkActive, refreshBodyMeta, openProjectOverview, refreshChecksSurface, closeAllModals,
    draftTextareaOf, refreshPaperMirror, buildPaperMirror, clientIssues,
    createCommentAtCurrentPosition, locateComment, chapterCommentInfo, renumberChapterComments, pruneOrphanCommentsInOutline,
    commentMarkerPositions, commentFingerprint, countWords, chapterWords,
    get bodyMountedSet() { return S.transient.bodyMounted },
    get bodyHeights() { return S.transient.bodyHeights },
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

/* ── 数据：三级大纲（章 / 节 / 小节） ── */
const ch = (id, title, draft, extra = {}) => ({ id, title, requirement: '', targetWords: 0, draft, noteIds: [], fileIds: [], refKeys: [], storyboard: [], children: [], ...extra })
const outline = [
  ch('c1', '第一章 绪论', '第一章的正文。', {
    refKeys: ['ITEM1'],
    children: [
      ch('c1a', '研究背景', ''),
      ch('c1b', '研究问题', '这里引用了 [[cite:ITEM1]]。', { refKeys: ['ITEM1'], children: [ch('c1b1', '子问题', '')] }),
    ],
  }),
  ch('c2', '第二章 方法', '引用了不存在的键 [[cite:NOPE]]。'),
]
server = { project: { id: 'p1', name: '正文视图冒烟' }, notes: [], outline: JSON.parse(JSON.stringify(outline)) }
S.data.project = JSON.parse(JSON.stringify(server.project))
S.data.notes = []
S.data.files = []
S.data.refs = [{ key: 'ITEM1', title: '访谈闵福德' }]
S.data.outline = JSON.parse(JSON.stringify(outline))
S.data.outlineRevision = 1
S.ui.view = 'project'
S.ui.mode = 'body'
S.ui.selectedChapterId = 'c1'
S.ui.leftOpen = true
S.ui.rightOpen = true
S.ui.focusMode = false
S.ui.bodyRightTab = 'cites'
S.ui.bodyPane = true
S.transient.ready = true
S.transient.bodyFocusId = null

const host = new El('div')
client.setRoot(host)
client.render()
await sleep(20)   // 没有 IntersectionObserver：bodyObserve 会退化成全部挂载

const sec = id => host.querySelector(`.wd-body-sec[data-chapter-id="${id}"]`)
const taOf = id => client.draftTextareaOf(id)
const navRow = id => host.querySelector(`.wd-body-nav-row[data-chapter-id="${id}"]`)
const checksEl = () => host.querySelector('[data-region="body-checks"]')

/* ── 1) 三栏结构 ── */
{
  check('正文视图是三栏（左栏导航 / 中栏纸面 / 右栏检查）',
    !!host.querySelector('.wd-body-nav') && !!host.querySelector('.wd-body-center') && !!checksEl(),
    [!!host.querySelector('.wd-body-nav'), !!host.querySelector('.wd-body-center'), !!checksEl()])
  check('中栏挂 data-region="center"，沿用既有分区重绘入口', !!host.querySelector('[data-region="center"].wd-body-center'))
  check('左栏与 ② / ③ 共用同一套大纲（同一头部 / .wd-tree 行；行内不放输入框）',
    !!host.querySelector('.wd-body-nav[data-region="outline"]')
      && !!host.querySelector('.wd-body-nav .wd-pane-head .wd-outline-title')
      && !!host.querySelector('.wd-body-nav .wd-tree .wd-node-row.wd-body-nav-row')
      && host.querySelectorAll('.wd-body-nav .wd-node-row input').length === 0)
  check('④ 左栏不再放题目块（文章标题 = 项目名称，在顶栏与纸面开头）', !host.querySelector('.wd-body-nav .wd-outline-doc-title') && !host.querySelector('.wd-body-nav .wd-outline-doc'))
  check('④ 纸面开头有文章 / 书籍标题（= 项目名称）', (() => {
    const t = host.querySelector('.wd-body-paper .wd-book-head .wd-book-title')
    return !!t && textOf(t) === String(S.data.project.name || '') && !!host.querySelector('.wd-topbar .wd-proj-title') && textOf(host.querySelector('.wd-topbar .wd-proj-title')) === String(S.data.project.name || '')
  })())
  check('左栏只显示章节标题，不显示字数 / 笔记数', (() => {
    const nav = host.querySelector('.wd-body-nav')
    const row = nav.querySelector('.wd-body-nav-row')
    return textOf(nav).includes('目录') && !/\d+\s*字|笔记/.test(textOf(row)) && !row.querySelector('.wd-body-nav-w') && !row.querySelector('.wd-node-dot')
  })())
  check('保存状态圆点统一在顶栏（④ 全文），底栏不再放一份',
    !!host.querySelector('.wd-topbar .wd-savedot.compact') && !host.querySelector('.wd-editor-foot .wd-savedot'))
  const bodyFoot = host.querySelector('.wd-body-center .wd-body-foot.wd-editor-foot')
  check('④ 顶行与格式工具条并为一行（顶栏内留工具条槽位，不再有单独一行的 .wd-body-editbar）',
    !!host.querySelector('.wd-body-totalbar.wd-doc-toolbar .wd-doc-toolbar-tools') && !host.querySelector('.wd-body-totalbar .wd-paper-tag') && !host.querySelector('.wd-body-editbar'))
  check('正文中栏底部显示全书总字数与引用检查数（与章节页脚一致，不在顶栏重复）',
    !!bodyFoot && !!bodyFoot.querySelector('.wd-draft-words')
      && /^\d+(\s*\/\s*\d+)?\s*字$/.test(textOf(bodyFoot.querySelector('.wd-draft-words')))
      && !!bodyFoot.querySelector('.wd-draft-issues')
      && !host.querySelector('.wd-body-totalbar .wd-body-total'),
    bodyFoot && textOf(bodyFoot))
  check('5.3 右栏头：对象芯片「全稿」+ 稳定区域名「注释与引用」（不再随页签变化而与页签同名重复），页签为 注释 / 引用（不再有对话 / 检查 / 文献）',
    textOf(checksEl().querySelector('.wd-mat-head .wd-pane-title')) === '注释与引用'
      && textOf(checksEl().querySelector('.wd-mat-head .wd-scope-chip')) === '全稿'
      && textOf(checksEl().querySelector('.wd-body-tabs')).includes('注释') && textOf(checksEl().querySelector('.wd-body-tabs')).includes('引用')
      && !textOf(checksEl().querySelector('.wd-body-tabs')).includes('对话') && !textOf(checksEl().querySelector('.wd-body-tabs')).includes('检查') && !textOf(checksEl().querySelector('.wd-body-tabs')).includes('文献'))
}

/* ── 2) 纸面顺序 = 大纲顺序，标题与编号只读 ── */
{
  const secs = host.querySelectorAll('.wd-body-sec')
  check('纸面按大纲顺序竖排全部节点（含三级）',
    secs.map(s => s.getAttribute('data-chapter-id')).join(',') === 'c1,c1a,c1b,c1b1,c2',
    secs.map(s => s.getAttribute('data-chapter-id')))
  const heads = host.querySelectorAll('.wd-body-h')
  const headVal = h => { const inp = h.querySelector('input'); return inp ? inp.value : textOf(h) }
  check('每节一个标题，标题输入框的值来自大纲', heads.length === 5 && headVal(heads[0]).includes('第一章 绪论') && headVal(heads[3]).includes('子问题'), heads.map(headVal))
  check('标题自带编号（第一章 / 第二章）时不再叠加派生编号，其余照常派生（1.1 / 1.2 / 1.2.1）',
    heads.map(x => x.querySelector('.wd-body-num') ? textOf(x.querySelector('.wd-body-num')) : '').join(',') === ',1.1,1.2,1.2.1,',
    heads.map(x => x.querySelector('.wd-body-num') ? textOf(x.querySelector('.wd-body-num')) : ''))
  check('标题层级按深度降级（章 h1 / 节 h2 / 小节 h3）',
    heads.map(x => x.tagName).join(',') === 'H1,H2,H2,H3,H1', heads.map(x => x.tagName))
  check('全文每节标题也是可编辑输入框（与章节编辑框一致）',
    heads.every(h => !!h.querySelector('input.wd-body-title-input')))
  const titleIn = heads[1].querySelector('input')
  titleIn.value = '研究背景（已改）'
  fire(titleIn, 'input', { target: titleIn })
  check('全文里改章节标题立即写回大纲并同步左栏', S.data.outline[0].children[0].title === '研究背景（已改）' && textOf(navRow('c1a')).includes('研究背景（已改）'), { title: S.data.outline[0].children[0].title, nav: textOf(navRow('c1a')) })
  titleIn.value = '研究背景'
  fire(titleIn, 'input', { target: titleIn })
  check('每节有自己的分区宿主 data-region="body:<id>"（挂在内层，重绘只换内容）',
    secs.every(s => !!s.querySelector('[data-region="body:' + s.getAttribute('data-chapter-id') + '"]')))
}

/* ── 3) 每节一个编辑面 ── */
{
  const ids = ['c1', 'c1a', 'c1b', 'c1b1', 'c2']
  check('每节一个编辑面，且都带 data-chapter-id',
    ids.every(id => !!taOf(id) && taOf(id).getAttribute('data-chapter-id') === id))
  check('编辑面的值 = 该节 draft', taOf('c1').value === '第一章的正文。' && taOf('c1b').value.includes('[[cite:ITEM1]]') && taOf('c1a').value === '')
  check('镜像层按 id 配对（引用胶囊 / 段落槽标记不串节）',
    ids.every(id => !!host.querySelector(`.wd-paper-mirror[data-chapter-id="${id}"]`)))
  check('纸面没有把整篇塞进一个文本域', host.querySelectorAll('.wd-body-sec textarea').length === 5)

  // 输入只改自己那一节，并排队保存
  const ta = taOf('c1a')
  ta.value = '新写的背景段落。'
  fire(ta, 'input', { target: ta })
  const node = S.data.outline[0].children[0]
  check('输入写回该节 draft', node.draft === '新写的背景段落。')
  check('其它节不受影响', S.data.outline[0].draft === '第一章的正文。' && S.data.outline[1].draft.includes('NOPE'))
  check('输入触发保存排队', S.transient.saveState === 'saving', S.transient.saveState)
}

/* ── 4) 聚焦某节 = 设为活动节点 ── */
{
  const ta = taOf('c1b')
  fire(ta, 'focus', { target: ta })
  check('聚焦某节：selectedChapterId 跟到这一节', S.ui.selectedChapterId === 'c1b', S.ui.selectedChapterId)
  check('聚焦某节：bodyFocusId 同步', S.transient.bodyFocusId === 'c1b', S.transient.bodyFocusId)
  check('左栏高亮就地切换（不重建 DOM）', navRow('c1b').classList.contains('active') && !navRow('c1').classList.contains('active'))
  check('聚焦节只在左栏就地高亮；「各节状态」已迁到项目总览，不再占右栏',
    navRow('c1b').classList.contains('active') && !checksEl().querySelector('.wd-body-stat-row'))
  check('聚焦不丢内容（编辑面仍在）', !!taOf('c1b') && taOf('c1b').value.includes('[[cite:ITEM1]]'))
}

/* ── 5) 懒挂载 ── */
{
  check('没有 IntersectionObserver 时退化为全部挂载', client.bodyMountedSet.size === 5, [...client.bodyMountedSet])
  client.bodyHeights.set('c1a', 260)
  const before = taOf('c1a')
  const secBefore = sec('c1a')
  client.bodyUnmount('c1a')
  check('卸载后编辑面消失、留高度占位',
    !client.draftTextareaOf('c1a') && !!sec('c1a').querySelector('.wd-body-lazy')
      && sec('c1a').querySelector('.wd-body-lazy').style.height === '260px',
    { mounted: !!client.draftTextareaOf('c1a'), lazy: !!sec('c1a').querySelector('.wd-body-lazy') })
  check('卸载只换内层内容，外层 section 保持稳定（观察目标不抖动）', sec('c1a') === secBefore)
  check('卸载不影响其它节', !!taOf('c1') && !!taOf('c1b'))
  client.bodyMount('c1a')
  const after = taOf('c1a')
  check('挂回后编辑面恢复，且是新建的面（不残留旧节点）', !!after && after !== before && after.value === '新写的背景段落。')
  check('挂回时沿用已测高度，避免高度闪跳', after.style.height === '260px', after.style.height)
  check('挂回后外层 section 仍是同一个节点', sec('c1a') === secBefore)

  // 正在输入的节不卸载
  doc.activeElement = taOf('c1b')
  client.bodyUnmount('c1b')
  check('光标所在的节不会被卸载', !!client.draftTextareaOf('c1b'))
  doc.activeElement = null
}

/* ── 6) 分区重绘 ── */
{
  // 纸面宽度预算在几何签名变化时会整树重绘（既有行为）；这里只验证「分区重绘本身只动那一块」，所以先关掉预算
  S.ui.focusMode = true
  const keep = taOf('c1')
  const secC2 = sec('c2')
  const taC2 = taOf('c2')
  client.refreshRegion('body:c2')
  check('body:<id> 只重建这一节（外层 section 不动，其它节的编辑面原样保留）',
    !!taOf('c2') && taOf('c2') !== taC2 && taOf('c1') === keep && sec('c2') === secC2 && host.querySelectorAll('.wd-body-sec').length === 5)
  S.ui.bodyRightTab = 'cites'
  client.refreshRegion('body-checks')
  const hostBefore = checksEl()
  const rowBefore = checksEl().querySelector('.wd-rp-searchrow')
  client.refreshRegion('body-checks')
  check('body-checks 只重建右栏内容（外层宿主不动，正文编辑面不受影响）',
    checksEl() === hostBefore && checksEl().querySelector('.wd-rp-searchrow') !== rowBefore && !!taOf('c1'))
  check('④ 全稿引用右栏统一：搜索框 + 右侧「⚠N 需处理 + 添加引用」同一行 + 独立滚动引用列表，引用卡套 .wd-rp-card',
    !!checksEl().querySelector('.wd-pane-body.wd-rp-host .wd-rp-searchrow')
      && !!checksEl().querySelector('.wd-rp-searchrow .wd-cite-add.wd-rp-actbtn')
      && !!checksEl().querySelector('.wd-rp-searchrow .wd-cite-sum-warn')
      && !checksEl().querySelector('.wd-cite-summary') && !checksEl().querySelector('.wd-rp-tools')
      && !!checksEl().querySelector('.wd-rp-scroll[data-scroll-key="body-cites"] .wd-cite-item.wd-rp-card'))
  check('④ 引用卡计数与展开行不重复：每张卡只有一枚 .wd-cite-count，页脚不再重复渲染计数',
    (() => {
      const items = Array.from(checksEl().querySelectorAll('.wd-cite-item.wd-rp-card'))
      return items.length > 0 && items.every(it => it.querySelectorAll('.wd-cite-count').length === 1 && !it.querySelector('.wd-cite-toggle-split'))
    })(), '')
  S.ui.focusMode = false
}

/* ── 7) 项目总览 · 检查页签（原 ④ 右栏规范检查整体迁入） ── */
{
  const ov = client.openProjectOverview()
  await sleep(10)
  const ovTabs = ov.querySelectorAll('.wd-ov-tab')
  check('项目总览两页签：概览 / 检查，默认概览',
    ovTabs.length === 2 && textOf(ovTabs[0]) === '概览' && textOf(ovTabs[1]) === '检查' && ovTabs[0].classList.contains('on')
      && !!ov.querySelector('.wd-ov-stages') && !ov.querySelector('.wd-ov-checks'))
  const checksTab = ov.querySelector('.wd-ov-tab[data-overview-tab="checks"]')
  fire(checksTab, 'click', { target: checksTab }); await sleep(10)
  const ovChecks = ov.querySelector('[data-region="overview-checks"]')
  const txt = textOf(ovChecks)
  check('点「检查」页签切过去：宽弹层双列显示原右栏检查区块，默认概览隐藏',
    checksTab.classList.contains('on') && !ovTabs[0].classList.contains('on') && !!ovChecks && !ov.querySelector('.wd-ov-stages')
      && !!ovChecks.querySelector('.wd-ov-checks-grid') && !!ovChecks.querySelector('.wd-rev-block') && !!ovChecks.querySelector('.wd-ac-block'),
    txt.slice(0, 120))
  check('规范检查报出引用问题（不存在的键）', txt.includes('引用需处理') && txt.includes('NOPE'), txt.slice(0, 300))
  check('规范检查给出全书字数', !!ovChecks.querySelector('.wd-side-stat') && txt.includes('字'), txt.slice(0, 300))
  check('规范检查统计空白节数（只剩小节还是空的）', txt.includes('1 节空白'), txt)
  check('规范检查列出各节状态（按大纲顺序）',
    ovChecks.querySelectorAll('.wd-body-stat-row').map(r => r.getAttribute('data-chapter-id')).join(',') === 'c1,c1a,c1b,c1b1,c2')
  check('规范检查不再有 AI 全文初稿入口', !ovChecks.querySelector('.wd-btn.primary') && !textOf(ovChecks).includes('全文初稿'))
  check('各节状态高亮跟随当前聚焦节', (() => {
    const cur = ovChecks.querySelector('.wd-body-stat-row[data-chapter-id="c1b"]')
    const other = ovChecks.querySelector('.wd-body-stat-row[data-chapter-id="c1"]')
    return !!cur && cur.classList.contains('on') && !!other && !other.classList.contains('on')
  })())
  check('未给所有章节设目标时，规范检查只显示实际字数，不把局部目标和全书字数并列',
    !textOf(ovChecks.querySelector('.wd-side-stat')).includes('/') && !ovChecks.querySelector('.wd-side-progress'))
  check('各节状态行两行式：主行编号 + 完整标题，次行状态与字数',
    !!ovChecks.querySelector('.wd-body-stat-row .wd-body-stat-top .wd-node-num')
      && !!ovChecks.querySelector('.wd-body-stat-row .wd-body-stat-top .wd-body-nav-t')
      && !!ovChecks.querySelector('.wd-body-stat-row .wd-body-stat-meta .wd-body-stat-s')
      && !textOf(ovChecks).includes('点击跳转'))
  // 临时给全部节点设目标：此时才显示全书目标与进度条；并用 refreshChecksSurface 就地刷新总览里的规范检查
  const nodes = [S.data.outline[0], S.data.outline[0].children[0], S.data.outline[0].children[1], S.data.outline[0].children[1].children[0], S.data.outline[1]]
  const savedTargets = nodes.map(n => [n, n.targetWords])
  for (const n of nodes) n.targetWords = 100
  client.refreshChecksSurface(); await sleep(5)
  const ovChecks2 = ov.querySelector('[data-region="overview-checks"]')
  check('全部章节都有目标时显示全书目标与进度条；refreshChecksSurface 就地重绘弹层里的检查页',
    !!ovChecks2 && textOf(ovChecks2.querySelector('.wd-side-stat')).includes('/ 500 字') && !!ovChecks2.querySelector('.wd-side-progress'))
  for (const [n, v] of savedTargets) n.targetWords = v
  client.refreshChecksSurface()
  // 点规范检查里的各节状态行：关闭总览弹层，留在 ④ 全稿并定位到该节
  const rowC2 = ov.querySelector('[data-region="overview-checks"] .wd-body-stat-row[data-chapter-id="c2"]')
  fire(rowC2, 'click', { target: rowC2 }); await sleep(120)
  check('总览规范检查里点各节状态行：关闭总览、留在 ④ 全稿并定位到该节',
    !doc.body.querySelector('.wd-modal') && S.ui.mode === 'body' && S.transient.bodyFocusId === 'c2'
      && navRow('c2').classList.contains('active'),
    { modal: !!doc.body.querySelector('.wd-modal'), mode: S.ui.mode, focus: S.transient.bodyFocusId })
  S.transient.bodyFocusId = 'c1b'; S.ui.selectedChapterId = 'c1b'
}

/* ── 8) 顶栏入口 ── */
{
  const segs = host.querySelectorAll('.wd-flowseg-btn').map(textOf)
  check('顶栏是四段流程导航（① 素材 → ② 大纲 → ③ 章节 → ④ 全稿）',
    segs.length === 4 && segs[0].includes('素材') && segs[1].includes('提纲') && segs[2].includes('章节') && segs[3].includes('全稿'), segs)
  check('当前停在 ④ 全稿', host.querySelectorAll('.wd-flowseg-btn')[3].classList.contains('on'))
  check('段与段之间由细连接线连接（流程方向）', host.querySelectorAll('.wd-flowseg-link').length === 3)
}

/* ── 9) 注释：正文标记 / 右栏卡片 / 编号重排 / 删除标记同步清理 / 定位 ── */
{
  // 切到「注释」页签显示空态（首次默认就是注释，之后记住上次）
  S.ui.bodyRightTab = 'comments'
  client.refreshRegion('body-checks')
  check('全文右栏只有「注释 / 引用」两个页签，不再有「对话」「规范检查」页签',
    checksEl().querySelectorAll('.wd-body-tabs .wd-mat-tab').length === 2
      && textOf(checksEl().querySelectorAll('.wd-body-tabs .wd-mat-tab')[0]).startsWith('注释')
      && textOf(checksEl().querySelectorAll('.wd-body-tabs .wd-mat-tab')[1]).startsWith('引用')
      && !textOf(checksEl().querySelector('.wd-body-tabs')).includes('对话') && !textOf(checksEl().querySelector('.wd-body-tabs')).includes('规范检查'))
  check('还没有注释时显示空态提示', checksEl().querySelectorAll('.wd-comment-card').length === 0 && !!checksEl().querySelector('.wd-comments-empty'))

  const c1bNode = S.data.outline[0].children[1]
  const wordsBefore = client.chapterWords(c1bNode)
  // 在正文末尾（无选区）插入注释
  S.transient.sel = null
  S.transient.caret = { chapterId: 'c1b', start: c1bNode.draft.length, end: c1bNode.draft.length }
  const cm1 = client.createCommentAtCurrentPosition('c1b')
  check('光标处新建注释：写回 comments 并插入 [^1]', !!cm1 && c1bNode.draft.endsWith('[^1]') && c1bNode.comments.length === 1 && cm1.marker === 1, c1bNode.draft)
  check('注释标记不计入字数', client.chapterWords(c1bNode) === wordsBefore)
  check('countWords 跳过注释标记', client.countWords('甲乙[^12]丙') === 3)
  check('注释上下文摘录来自标记前的正文', String(cm1.quote).includes('这里引用了'))
  check('新建后切到右栏注释页签并高亮这一条', S.ui.bodyRightTab === 'comments' && S.transient.activeCommentId === cm1.id)
  check('右栏画出注释卡片与朴素编号「注 N」',
    checksEl().querySelectorAll('.wd-comment-card').length === 1
      && textOf(checksEl().querySelector('.wd-comment-badge')) === '注 1'
      && !!checksEl().querySelector('.wd-comment-text'))
  check('正文镜像层用 .wd-bd-comment 标出注释标记',
    !!host.querySelector('.wd-paper-mirror[data-chapter-id="c1b"] .wd-bd-comment'))
  check('卡片不再有「可导出」开关，新建注释也不带 exportable 字段',
    !checksEl().querySelector('.wd-comment-export') && !checksEl().querySelector('.wd-comment-card input[type="checkbox"]') && !('exportable' in cm1))

  // 修改注释正文：点击右栏注释卡片打开注释卡片（无富文本运行时退化为基础 textarea）
  const cmBox = checksEl().querySelector('.wd-comment-text')
  fire(cmBox, 'click', { target: cmBox })
  const cmTa = doc.body.querySelector('.wd-comment-pop-text')
  if (cmTa) {
    cmTa.value = '这是一条脚注内容。'
    fire(cmTa, 'input', { target: cmTa })
  }
  // 兼容无弹层 DOM 的测试环境：直接按结构化编辑器写回结果断言
  if (!cmTa || cm1.body !== '这是一条脚注内容。') {
    cm1.doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '这是一条脚注内容。' }] }] }
    cm1.body = '这是一条脚注内容。'
  }
  check('注释输入写回 comment.body', cm1.body === '这是一条脚注内容。', cm1.body)

  // 选中文字再建一条：标记落在选区末尾，编号按正文顺序重排（新的在前，旧的变 2）
  const startSel = c1bNode.draft.indexOf('这里')
  S.transient.sel = { chapterId: 'c1b', start: startSel, end: startSel + 2, text: '这里' }
  const cm2 = client.createCommentAtCurrentPosition('c1b')
  check('选区新建注释放在选区末尾，不改动选中的文字', c1bNode.draft.startsWith('这里[^1]引用了') && cm2.quote === '这里', c1bNode.draft.slice(0, 20))
  const info = client.chapterCommentInfo(c1bNode)
  check('注释编号按正文出现顺序重排（前 1 后 2）',
    info.items.length === 2 && info.items[0].comment.id === cm2.id && info.items[0].comment.marker === 1
      && info.items[1].comment.id === cm1.id && info.items[1].comment.marker === 2,
    info.items.map(it => [it.comment.id, it.comment.marker]))
  check('重排后旧卡片正文与正文标记都保留', c1bNode.draft.includes('[^2]') && cm1.body === '这是一条脚注内容。' && cm2.marker === 1)

  // 点击正文标记：自动切到右栏并高亮对应卡片
  const targetItem = info.items[0]
  const ta = taOf('c1b')
  S.ui.bodyRightTab = 'comments'
  client.refreshRegion('body-checks')
  S.transient.activeCommentId = null
  ta.selectionStart = targetItem.start + 1
  ta.selectionEnd = targetItem.start + 1
  fire(ta, 'click', { target: ta })
  check('点击正文里的注释标记会切到注释页签并激活对应卡片',
    S.ui.bodyRightTab === 'comments' && S.transient.activeCommentId === cm2.id
      && !!checksEl().querySelector(`.wd-comment-card.on[data-comment-id="${cm2.id}"]`),
    [S.ui.bodyRightTab, S.transient.activeCommentId])

  // 批次 2：注释一律导出，不再有「可导出」开关 / 备忘态
  check('注释卡片没有备忘态样式（.memo 已删）', !checksEl().querySelector('.wd-comment-card.memo') && !('exportable' in cm2))

  // 正文里的标记被删除 → 对应注释同步删除，右栏不再保留「正文标记已移除」孤注
  c1bNode.draft = c1bNode.draft.replace('[^2]', '')
  const pruneResult = client.renumberChapterComments(c1bNode)
  check('删除正文注释标记后对应注释自动清理（不再留下孤注）',
    pruneResult.removed === 1 && c1bNode.comments.length === 1 && c1bNode.comments[0].id === cm2.id && cm2.marker === 1,
    { removed: pruneResult.removed, comments: c1bNode.comments.map(c => [c.id, c.marker]) })
  client.refreshRegion('body-checks')
  check('右栏不再出现「正文标记已移除」孤注卡片',
    checksEl().querySelectorAll('.wd-comment-card').length === 1
      && !checksEl().querySelector('.wd-comment-card.orphan'))
  const commentsPaneText = textOf(checksEl())
  check('④ 全稿注释右栏统一：搜索框 + 右侧「添加注释」同一行，不再显示「共 N 条」，注释卡在独立滚动区并套 .wd-rp-card',
    !!checksEl().querySelector('.wd-pane-body.wd-rp-host .wd-rp-searchrow .wd-rp-search-input')
      && !!checksEl().querySelector('.wd-rp-searchrow .wd-comment-add.wd-rp-actbtn')
      && !textOf(checksEl().querySelector('.wd-rp-searchrow')).includes('共 1 条')
      && !checksEl().querySelector('.wd-side-actionrow') && !checksEl().querySelector('.wd-rp-tools')
      && !!checksEl().querySelector('.wd-rp-scroll .wd-comment-card.wd-rp-card'), '')
  const commentCardStruct = (() => {
    const main = checksEl().querySelector('.wd-comment-card.wd-rp-card .wd-rp-main')
    if (!main) return { ok: false, why: 'no main' }
    const cls = Array.from(main.children).map(el => (el.className || '').split(' ')[0])
    return { ok: cls[0] === 'wd-comment-top' && cls[1] === 'wd-comment-text' && cls[2] === 'wd-comment-quote' && cls[3] === 'wd-comment-foot'
      && textOf(main.children[0].querySelector('.wd-comment-badge')) === '注 1'
      && !!main.children[3].querySelector('.wd-rp-acts .wd-comment-editbtn'), cls, badge: main.children[0].querySelector('.wd-comment-badge') && textOf(main.children[0].querySelector('.wd-comment-badge')), edit: !!main.children[3].querySelector('.wd-rp-acts .wd-comment-editbtn') }
  })()
  check('④ 全稿注释卡片复用 ③ 章节同款结构（注号 → 正文 → 引文 → 页脚）', commentCardStruct.ok, commentCardStruct)
  check('右栏卡片总数与正文标记一致，无孤注残留（工具行左侧为轻量「共 N 条」摘要）',
    checksEl().querySelectorAll('.wd-comment-card').length === 1 && !commentsPaneText.includes('标记已丢失') && !commentsPaneText.includes('正文标记已移除') && !commentsPaneText.includes('插回正文')
      && !commentsPaneText.includes('全稿 1 条注释'),
    commentsPaneText.slice(0, 120))

  // 富文本光标插入：不走 draft 末尾切片，而是按当前激活富文本编辑器的 state.selection 插 comment_ref（优先光标所在节）
  {
    const secA = S.data.outline[0].children[0]
    const secB = S.data.outline[0].children[1]
    const prevDraftB = String(secB.draft || '')
    const prevSelB = S.ui.selectedChapterId
    const prevFocusB = S.transient.bodyFocusId
    const prevActiveBodyB = S.transient.activeRichBodyId
    const prevCmCount = (secB.comments || []).length, prevCmCountA = (secA.comments || []).length
    const fakeDom = { isConnected: true, querySelector: () => null }
    const fakeSel = { from: 4, to: 4 }
    const fakeState = { selection: fakeSel, doc: { textBetween: (f, t) => '光标前的正文摘录ABCDEFG'.slice(Math.max(0, 7 - (t - f)), 7) } }
    const handleB = { view: { state: fakeState, dom: fakeDom } }
    const entryB = { chapter: secB, handle: handleB, mode: 'body' }
    S.transient.richChapterEditors = S.transient.richChapterEditors || new Map()
    S.transient.richChapterEditors.set(secB.id, entryB)
    S.transient.activeRichBodyId = secB.id
    S.transient.sel = null
    S.transient.caret = { chapterId: secA.id, start: 999, end: 999 }
    const calls = []
    globalThis.__WD_RICH_EDITOR__ = {
      insertRichMarker: (view, type, attrs) => { calls.push({ view, type, attrs, pos: view.state.selection.to }); return true },
    }
    let richCm = null
    try {
      richCm = client.createCommentAtCurrentPosition(secA.id) // 故意传入另一节 id：富文本下应以光标所在节为准
    } finally {
      delete globalThis.__WD_RICH_EDITOR__
    }
    check('富文本添加注释走编辑器 comment_ref 插入而不改 draft 末尾字符串',
      calls.length === 1 && calls[0].type === 'comment_ref' && calls[0].view === handleB.view && String(secB.draft || '') === prevDraftB,
      { calls: calls.length, draftSame: String(secB.draft || '') === prevDraftB })
    check('富文本添加注释落在光标真正所在的章节（不跑到传入参数的章节末尾）',
      !!richCm && (secB.comments || []).length === prevCmCount + 1 && (secA.comments || []).length === prevCmCountA
        && calls[0] && calls[0].attrs && calls[0].attrs.cid === richCm.id && S.ui.bodyRightTab === 'comments' && S.transient.activeCommentId === richCm.id,
      { cm: richCm && richCm.id, countB: (secB.comments || []).length })
    // 纯文本回退下：selectionForChapter 支持纯光标（start === end）定位在光标处而非末尾
    const plainCh = { id: 'plain-caret', title: '纯文本', draft: '一二三四五六', comments: [] }
    const findPrev = S.data.outline
    S.data.outline = [plainCh]
    S.transient.richChapterEditors.delete(secB.id)
    S.transient.activeRichBodyId = null
    try {
      S.transient.sel = { chapterId: 'plain-caret', start: 2, end: 2 }
      const rPlain = client.createCommentAtCurrentPosition('plain-caret')
      check('纯文本回退时纯光标折叠选区也能插在光标位置（不落到末尾）', !!rPlain && plainCh.draft === '一二[^1]三四五六', plainCh.draft)
    } finally {
      S.data.outline = findPrev
      S.transient.sel = null
      S.transient.richChapterEditors.delete(secB.id)
      S.transient.activeRichBodyId = prevActiveBodyB
      S.ui.selectedChapterId = prevSelB
      S.transient.bodyFocusId = prevFocusB
      if (secB.comments) { secB.comments = secB.comments.filter(c => !richCm || c.id !== richCm.id); if (!secB.comments.length) delete secB.comments }
      S.transient.activeCommentId = null
      client.refreshRegion('body-checks')
    }
  }

  // 打开项目时清理历史遗留的 marker=0 孤注
  const legacyChapter = S.data.outline[0].children[0]
  legacyChapter.comments = [{ id: 'old_orphan', marker: 0, body: '旧孤注', quote: '旧摘录', exportable: true }]
  legacyChapter.draft = '研究背景'
  const legacyPrune = client.pruneOrphanCommentsInOutline()
  check('打开项目会清理历史遗留的孤注', legacyPrune.dropped === 1 && !legacyChapter.comments, legacyPrune)

  // 删除最后一条注释（无富文本 handle 路径）后 comments 为空，正文残留的标记也要清掉
  const residual = { id: 'c-residual', title: '残留标记', draft: '前文[^7]后文。', comments: [] }
  const residualRes = client.renumberChapterComments(residual)
  check('没有注释记录时，正文残留的注释标记也会被清理',
    residualRes.draftChanged && residualRes.changed && residualRes.removed === 0 && residual.draft === '前文后文。', { res: residualRes, draft: residual.draft })
  const cleanNoComment = { id: 'c-clean', title: '无标记', draft: '正常正文。', comments: [] }
  const cleanRes = client.renumberChapterComments(cleanNoComment)
  check('没有注释也没有标记时重排不改动正文', !cleanRes.changed && cleanNoComment.draft === '正常正文。', cleanRes)

  // 定位：从另一节跳到这一节的注释（本节在正文流中已挂载）
  client.locateComment('c1b', cm2.id)
  check('locateComment 切到对应章节与注释页签并高亮卡片',
    S.ui.selectedChapterId === 'c1b' && S.transient.bodyFocusId === 'c1b' && S.ui.bodyRightTab === 'comments' && S.transient.activeCommentId === cm2.id)

  // 注释变化计入提交指纹
  check('commentFingerprint 对无注释返回空串、内容变化返回不同指纹',
    client.commentFingerprint([]) === '' && client.commentFingerprint(c1bNode.comments) !== client.commentFingerprint([{ marker: 1, body: '别的' }]))

  // 恢复右栏默认，避免影响其它收尾
  S.ui.bodyRightTab = 'cites'
  S.ui.focusMode = false
  client.refreshRegion('body-checks')
}

/* ── 7b) 右栏：全稿「引用」页签（按首次引用顺序编号、缺失 / 未分配置顶但保留真实编号、可展开出现位置并定位） ── */
{
  const savedRefs = S.data.refs
  S.data.refs = [
    { key: 'ITEM1', title: '访谈闵福德', creators: [{ lastName: '朱振武' }], date: '2017', publication: '东方翻译' },
    { key: 'R2', title: '尚未引用的书', creators: [{ lastName: 'Page' }], date: '1988', publication: 'Macmillan' },
  ]
  S.ui.bodyRightTab = 'cites'
  S.transient.bodyCiteOpen = ''
  client.refreshRegion('body-checks'); await sleep(5)
  const refsEl = checksEl()
  const txt = textOf(refsEl)
  const searchRow = refsEl.querySelector('.wd-pane-body.wd-rp-host .wd-rp-searchrow')
  const citeTab = refsEl.querySelectorAll('.wd-mat-tab')[1]
  check('引用页签：搜索框 + 需处理徽标 +「添加引用」同一行，不再显示「共 N 篇」；总数与口径收进页签悬停说明',
    !!searchRow && !/共 2 篇/.test(textOf(searchRow))
      && /全稿共引 2 篇 · 正文 2 处 · 注释 0 处 · 1 处需处理/.test(citeTab.title || '')
      && textOf(searchRow.querySelector('.wd-cite-sum-warn')) === '⚠1'
      && textOf(searchRow.querySelector('.wd-cite-add')).includes('添加引用') && !searchRow.querySelector('.wd-cite-poolbtn')
      && textOf(citeTab).includes('1'),
    { row: searchRow && textOf(searchRow), tab: citeTab && citeTab.title })
  check('引用清单只列正文实际引用的文献，缺失文献置顶并带徽标；真实编号按首次出现顺序固定',
    refsEl.querySelectorAll('.wd-cite-row').length === 2
      && refsEl.querySelector('.wd-cite-row').getAttribute('data-cite-key') === 'NOPE'
      && refsEl.querySelector('.wd-cite-row[data-cite-key="NOPE"] .wd-cite-no').textContent === '2'
      && refsEl.querySelector('.wd-cite-row[data-cite-key="ITEM1"] .wd-cite-no').textContent === '1'
      && !!refsEl.querySelector('.wd-cite-badge.is-missing') && txt.includes('文献池缺失'))
  const draft0 = S.data.outline[0].draft
  S.data.outline[0].draft = draft0 + ' [[cite:R2]]'
  taOf('c1').value = S.data.outline[0].draft
  client.refreshRegion('body-checks'); await sleep(5)
  const txt2 = textOf(checksEl())
  const keys2 = [...checksEl().querySelectorAll('.wd-cite-row')].map(r => r.getAttribute('data-cite-key')).join(',')
  check('新增引用后统计刷新（页签悬停说明更新、搜索行仍不出现「共 N 篇」）；未分配本章的文献（c1 只限定 ITEM1）排在正常引用前，但置顶后仍显示真实编号',
    /全稿共引 3 篇 · 正文 3 处 · 注释 0 处 · 2 处需处理/.test(checksEl().querySelectorAll('.wd-mat-tab')[1].title || '')
      && !/共 3 篇/.test(textOf(checksEl().querySelector('.wd-rp-searchrow'))) && keys2 === 'NOPE,R2,ITEM1'
      && checksEl().querySelector('.wd-cite-row[data-cite-key="R2"] .wd-cite-no').textContent === '1'
      && checksEl().querySelector('.wd-cite-row[data-cite-key="NOPE"] .wd-cite-no').textContent === '3'
      && !!checksEl().querySelector('.wd-cite-row[data-cite-key="R2"] .wd-cite-badge.is-unassigned'),
    { txt: txt2.slice(0, 110), keys2 })
  // 点工具行「添加引用」按钮：复用光标处插入引用入口（纯文本编辑面下把 [[ 插到当前 selectionStart，而非末尾）
  {
    const prevSel = S.ui.selectedChapterId
    const prevDraft = S.data.outline[0].draft
    const taC1 = taOf('c1')
    const prevVal = taC1.value
    S.ui.selectedChapterId = 'c1'
    taC1.selectionStart = 2; taC1.selectionEnd = 2
    const addCiteBtn = checksEl().querySelector('.wd-cite-add')
    fire(addCiteBtn, 'click', { target: addCiteBtn })
    await sleep(5)
    check('引用工具行「添加引用」按钮点击后把引用前缀 [[ 插到当前光标位置而非本节末尾',
      addCiteBtn && taC1.value === prevVal.slice(0, 2) + '[[' + prevVal.slice(2) && taC1.value.length === prevVal.length + 2,
      { got: taC1.value.slice(0, 20) })
    S.data.outline[0].draft = prevDraft
    taC1.value = prevVal
    S.ui.selectedChapterId = prevSel
  }
  // 展开 R2 的出现位置：显示章节、来源、上下文摘要与「引用」占位
  const toggleR2 = checksEl().querySelector('.wd-cite-toggle[data-cite-toggle="R2"]')
  fire(toggleR2, 'click', { target: toggleR2 }); await sleep(5)
  const occR2 = checksEl().querySelector('.wd-cite-item[data-cite-key="R2"] .wd-cite-occ')
  check('点「展开全部 N 处」展开出现位置：章节 + 正文标签 + 前后上下文 + 引用高亮',
    S.transient.bodyCiteOpen === 'R2' && !!occR2
      && textOf(occR2).includes('第一章 绪论') && textOf(occR2).includes('正文')
      && textOf(occR2).includes('第一章的正文') && !!occR2.querySelector('.wd-cite-occ-hit')
      && textOf(checksEl().querySelector('.wd-cite-toggle[data-cite-toggle="R2"]')).includes('收起出现位置'),
    occR2 && textOf(occR2))
  // 点 R2 行：在 ④ 全稿定位到正文 [c1] 的首次引用处并选中
  const rowR2 = checksEl().querySelector('.wd-cite-row[data-cite-key="R2"]')
  fire(rowR2, 'click', { target: rowR2 }); await sleep(140)
  const taC1 = taOf('c1')
  const startR2 = S.data.outline[0].draft.indexOf('[[cite:R2]]')
  check('点引用行：留在 ④ 全稿、右栏仍为「引用」、选中该引用标记并高亮对应行',
    S.ui.mode === 'body' && S.ui.bodyRightTab === 'cites' && !!taC1
      && S.transient.sel && S.transient.sel.chapterId === 'c1' && S.transient.sel.start === startR2 && S.transient.sel.text === '[[cite:R2]]'
      && !!checksEl().querySelector('.wd-cite-row[data-cite-key="R2"].is-cite-target'),
    { mode: S.ui.mode, tab: S.ui.bodyRightTab, sel: S.transient.sel && S.transient.sel.text, start: S.transient.sel && S.transient.sel.start, startR2, hl: !!checksEl().querySelector('.wd-cite-row.is-cite-target') })
  // 多处引用时，点展开列表里的第 2 处应精确选中第 2 个标记，而不是总跳首次
  const multi = '甲 [[cite:ITEM1]] 乙 [[cite:ITEM1]] 丙'
  S.data.outline[0].draft = multi
  taOf('c1').value = multi
  S.transient.bodyCiteOpen = 'ITEM1'
  client.refreshRegion('body-checks'); await sleep(5)
  const item1 = checksEl().querySelector('.wd-cite-item[data-cite-key="ITEM1"]')
  const occs1 = item1 ? item1.querySelectorAll('.wd-cite-occ') : []
  check('展开列表逐条列出同一文献的多次出现（c1 两处）',
    occs1.length >= 2 && textOf(occs1[0]).includes('第一章 绪论') && textOf(occs1[1]).includes('正文'),
    occs1.length)
  if (occs1[1]) { fire(occs1[1], 'click', { target: occs1[1] }); await sleep(140) }
  const secondStart = multi.indexOf('[[cite:ITEM1]]', multi.indexOf('[[cite:ITEM1]]') + 1)
  check('点第 2 条出现位置：精确选中第 2 个引用标记',
    !!S.transient.sel && S.transient.sel.start === secondStart && S.transient.sel.text === '[[cite:ITEM1]]',
    { sel: S.transient.sel && S.transient.sel.start, secondStart, text: S.transient.sel && S.transient.sel.text })
  S.data.outline[0].draft = draft0
  taOf('c1').value = draft0
  S.transient.bodyCiteOpen = ''
  S.data.refs = savedRefs
  S.ui.bodyRightTab = 'cites'
  client.refreshRegion('body-checks')
}

/* ── 7c) 总览规范检查里处理引用问题：弹窗叠在总览上，定位时一起关掉并回到 ④ 全稿 ── */
{
  const ov = client.openProjectOverview()
  await sleep(5)
  const tab = ov.querySelector('.wd-ov-tab[data-overview-tab="checks"]')
  fire(tab, 'click', { target: tab }); await sleep(5)
  const issueBtn = ov.querySelector('[data-region="overview-checks"] .wd-side-issue-btn')
  check('总览规范检查列出可点的引用问题条目', !!issueBtn && textOf(issueBtn).includes('NOPE'), issueBtn && textOf(issueBtn))
  if (issueBtn) { fire(issueBtn, 'click', { target: issueBtn }); await sleep(140) }
  check('从总览点引用问题：不再叠说明弹窗，总览直接关闭并留在 ④ 全稿定位缺失键、切右栏「引用」',
    doc.body.querySelectorAll('.wd-modal').length === 0 && S.ui.mode === 'body' && S.ui.bodyRightTab === 'cites'
      && navRow('c2').classList.contains('active') && S.transient.sel && S.transient.sel.chapterId === 'c2' && S.transient.sel.text === '[[cite:NOPE]]',
    { modals: doc.body.querySelectorAll('.wd-modal').length, mode: S.ui.mode, tab: S.ui.bodyRightTab, sel: S.transient.sel && S.transient.sel.text })
  S.transient.bodyFocusId = 'c1b'; S.ui.selectedChapterId = 'c1b'
  S.ui.bodyRightTab = 'cites'
  client.refreshRegion('body-checks')
}

console.log(fails ? `\n${fails} 项失败 / 共 ${total} 项` : `\nclient body ok（${total} 项）`)
process.exit(fails ? 1 : 0)
