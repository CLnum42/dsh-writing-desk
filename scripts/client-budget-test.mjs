// 回归测试（纯 Node，无需浏览器）：写作模式的宽度预算（纸面优先的自动让位）。
//
// 第 17 章「收敛」之后：
//   - 纸面（正文）仍是唯一弹性列；计划条目清单在纸面的「规划」态里，不再占横向空间（sbBudgetWidth() 恒为 0）。
//   - 纸面下限恒为 480（15px 正文约 32 字/行），**不随纸面状态变化**——
//     第 16 章里「展开某一段 → 下限从 320 跳到 480 → 材料栏被自动收走」就是下限随状态变化造成的。
//   - 空间不够时按「损失最小」的顺序让位：
//       ① 临时压窄两侧栏（先材料栏再大纲栏，只压到自动下限 fit，不写偏好）
//       ② 收材料栏
//       ③ 收大纲栏
// 这里直接调用真实的 solveWidthBudget / applyWidthBudget，覆盖常见窗口宽度与自动恢复。
//
// 运行：node scripts/client-budget-test.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { sharedSources } from './shared-source.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dir = path.join(root, 'src/client')
const parts = fs.readdirSync(dir).filter(n => /^\d.*\.js$/.test(n)).sort().map(n => fs.readFileSync(path.join(dir, n), 'utf8').trimEnd() + '\n')
const body = [...sharedSources(root), ...parts].join('\n')

/* ── 最小假 DOM（只要 applyWidthBudget 用得到的那点） ── */
class El {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase()
    this.nodeType = 1
    this.children = []
    this.parentElement = null
    this.attributes = {}
    this.style = {}
    this._listeners = {}
    this.className = ''
    this.clientWidth = 1400
    this.scrollTop = 0
    this.scrollLeft = 0
    this.classList = {
      add: (...c) => { this.className = [...new Set([...this.className.split(/\s+/).filter(Boolean), ...c])].join(' ') },
      remove: (...c) => { this.className = this.className.split(/\s+/).filter(x => x && !c.includes(x)).join(' ') },
      contains: x => this.className.split(/\s+/).includes(x),
      toggle() { return false },
    }
    this.dataset = new Proxy({}, { set: (t, k, v) => { t[k] = v; return true }, get: (t, k) => t[k] })
  }
  setAttribute(k, v) { this.attributes[k] = String(v) }
  getAttribute(k) { return k in this.attributes ? this.attributes[k] : null }
  removeAttribute(k) { delete this.attributes[k] }
  hasAttribute(k) { return k in this.attributes }
  appendChild(c) { c.parentElement = this; this.children.push(c); return c }
  removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); return c }
  remove() {}
  addEventListener() {}
  removeEventListener() {}
  contains() { return false }
  querySelector() { return null }
  querySelectorAll() { return [] }
  get textContent() { return '' }
  set textContent(_v) {}
  get innerHTML() { return '' }
  set innerHTML(_v) {}
}

const doc = {
  baseURI: 'http://localhost/', body: new El('body'), head: new El('head'), documentElement: new El('html'), activeElement: null,
  createElement: t => new El(t), getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
  addEventListener() {}, removeEventListener() {}, contains: () => true,
}
const win = { innerWidth: 1440, innerHeight: 900, addEventListener() {}, removeEventListener() {}, matchMedia: null, getComputedStyle: () => ({ color: 'rgb(0,0,0)' }), location: { href: 'http://localhost/' } }
const store = new Map()
const localStorage = { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) }
const fakeFetch = async () => ({ ok: true, status: 200, json: async () => ({ ok: true }), text: async () => '{}' })

const factorySrc = `
  const module = { exports: {} }
  const exports = module.exports
  const React = { createElement: () => ({}), useRef: () => ({ current: null }), useEffect: () => {} }
  const inject = ['slots']
  ${body}
  return {
    S, h,
    solveWidthBudget, applyWidthBudget, resetPaneBudget, paneWidthPx, paperFloor, sbBudgetWidth, planBarOpen,
    setRoot(el) { rootEl = el },
    get paneFit() { return paneFit },
    get budgetAuto() { return budgetAuto },
  }
`
const client = new Function('require', 'window', 'document', 'localStorage', 'fetch', 'console', factorySrc)(
  () => ({ createElement: () => ({}), useRef: () => ({ current: null }), useEffect: () => {} }),
  win, doc, localStorage, fakeFetch, console,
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

const ch1 = { id: 'c1', title: '一、引言', draft: '这是已经写好的正文。\n\n第二段。', storyboard: [] }
const ch2 = { id: 'c2', title: '二、方法', draft: '', storyboard: [] }
S.data.project = { id: 'p1', name: '冒烟项目' }
S.data.outline = [ch1, ch2]
S.ui.mode = 'write'
S.ui.focusMode = false
S.ui.leftOpen = true
S.ui.rightOpen = true
S.ui.outlineWidth = 260
S.ui.rightWidth = 320
S.ui.planBarOpen = true
S.ui.selectedChapterId = 'c1'

const hostEl = new El('div')
hostEl.clientWidth = 1155
client.setRoot(hostEl)
client.resetPaneBudget()

/** 在给定宽度下判一次预算。 */
function at(W, { chapterId = 'c1' } = {}) {
  hostEl.clientWidth = W
  S.ui.selectedChapterId = chapterId
  S.ui.leftOpen = true
  S.ui.rightOpen = true
  client.resetPaneBudget()
  const changed = client.applyWidthBudget()
  const lw = client.paneWidthPx('left')
  const rw = client.paneWidthPx('right')
  const paper = W - (S.ui.leftOpen ? lw : 0) - (S.ui.rightOpen ? rw : 0) - client.sbBudgetWidth() - 28
  return { changed, paper, floor: client.paperFloor(), left: S.ui.leftOpen, right: S.ui.rightOpen, lw, rw, leftAuto: client.budgetAuto.left, rightAuto: client.budgetAuto.right }
}

/* ── 1) 宽屏：什么都不动 ── */
{
  const r = at(1400)
  check('1400：三栏全开、不压缩', r.left && r.right && r.lw === 260 && r.rw === 320, r)
  check('1400：纸面 = W − 大纲 − 材料 − 28 = 792', r.paper === 1400 - 260 - 320 - 28 && r.paper >= 480, r.paper)
}

/* ── 2) 常见的 1440 窗口 + 宿主侧栏（插件区 1155 / 1129）：放得下 ── */
{
  const r = at(1155)
  check('1155：三栏全开、不压缩', r.left && r.right && r.lw === 260 && r.rw === 320, r)
  check('1155：纸面 = 547 ≥ 480', r.paper === 547 && r.paper >= 480, r.paper)
  const r2 = at(1129)
  check('1129：纸面 521 ≥ 480，不压不关', r2.left && r2.right && r2.lw === 260 && r2.rw === 320 && r2.paper === 521, r2)
}

/* ── 3) 只压材料栏 ── */
{
  const r = at(1050)
  check('1050：两侧栏仍开，材料栏压到 282（刚好留出 480）', r.left && r.right && r.lw === 260 && r.rw === 282, r)
  check('1050：纸面 = 480', r.paper === 480, r.paper)
  check('1050：压缩不写偏好（S.ui 宽度不变）', S.ui.outlineWidth === 260 && S.ui.rightWidth === 320, [S.ui.outlineWidth, S.ui.rightWidth])
  check('1050：auto 让位不标记为「自动收起」', !r.leftAuto && !r.rightAuto, [r.leftAuto, r.rightAuto])
}
{
  const r = at(960)
  check('960：两侧栏同时压窄（大纲 222、材料 230）', r.left && r.right && r.lw === 222 && r.rw === 230, r)
  check('960：纸面 = 480', r.paper === 480, r.paper)
}

/* ── 4) 压到下限还差一点 → 收材料栏、保留大纲栏 ── */
{
  const r = at(920)
  check('920：压到底仍差 18 → 收材料栏、大纲栏保留（不压窄）', r.left && !r.right && r.lw === 260, r)
  check('920：纸面 = 632 ≥ 480', r.paper === 632, r.paper)
  check('920：材料栏记为自动收起（宽度回来时要恢复）', r.rightAuto === true, r.rightAuto)
}
{
  const r = at(900)
  check('900：收材料栏、大纲栏保留', r.left && !r.right, r)
  check('900：纸面 = 612 ≥ 480', r.paper === 612, r.paper)
}

/* ── 5) 很窄 → 两侧栏都收 ── */
{
  const r = at(700)
  check('700：收材料栏后还差 8（412 < 480）→ 两侧栏都收', !r.left && !r.right, r)
  check('700：纸面 = 672 ≥ 480', r.paper === 672, r.paper)
}

/* ── 6) 下限恒定：纸面状态不影响预算（第 16 章的「展开一段 → 收材料栏」不再发生） ── */
{
  check('纸面下限恒为 480（计划条展开）', at(1050).floor === 480)
  S.ui.planBarOpen = false
  const r = at(1050)
  check('收起计划条：下限仍是 480', r.floor === 480, r.floor)
  check('收起计划条：材料栏仍压到 282、纸面 480（不收栏）', r.left && r.right && r.rw === 282 && r.paper === 480, r)
  const again = client.applyWidthBudget()
  check('收起计划条不触发重判（几何没变）', again === false)
  S.ui.planBarOpen = true
  const r2 = at(900, { chapterId: 'c2' })
  check('换章节：下限不变（480）、两侧栏行为与 c1 一致', r2.floor === 480 && r2.left && !r2.right, r2)
}

/* ── 7) 计划条目清单不占横向空间、不写 data-sb-bar ── */
{
  at(1050)
  check('不再有段落板宽度（sbBudgetWidth() 恒为 0）', client.sbBudgetWidth() === 0)
  check('rootEl 不再写 data-sb-bar', hostEl.getAttribute('data-sb-bar') === null, hostEl.getAttribute('data-sb-bar'))
}

/* ── 8) 自动恢复：宽度回来之后，压窄 / 自动收起的栏都回到偏好 ── */
{
  hostEl.clientWidth = 700
  S.ui.selectedChapterId = 'c1'
  S.ui.leftOpen = true
  S.ui.rightOpen = true
  client.resetPaneBudget()
  client.applyWidthBudget()
  check('700 先收掉了两侧栏并记为自动收起', !S.ui.leftOpen && !S.ui.rightOpen && client.budgetAuto.left && client.budgetAuto.right, [S.ui.leftOpen, S.ui.rightOpen, client.budgetAuto])
  hostEl.clientWidth = 1400
  const changed = client.applyWidthBudget()
  check('回到 1400：自动收起的栏恢复', changed && S.ui.leftOpen && S.ui.rightOpen, { changed, l: S.ui.leftOpen, r: S.ui.rightOpen })
  check('回到 1400：压缩归零', client.paneFit.left === 0 && client.paneFit.right === 0, client.paneFit)
  check('回到 1400：宽度回到偏好（260 / 320）', client.paneWidthPx('left') === 260 && client.paneWidthPx('right') === 320)
}

/* ── 9) 几何不变不重判 ── */
{
  hostEl.clientWidth = 1050
  S.ui.leftOpen = true
  S.ui.rightOpen = true
  client.resetPaneBudget()
  client.applyWidthBudget()
  check('1050：压窄材料栏到 282、纸面 480', client.paneWidthPx('left') === 260 && client.paneWidthPx('right') === 282 && S.ui.rightOpen === true, client.paneFit)
  const again = client.applyWidthBudget()
  check('几何没变：不重复判定', again === false)
}

/* ── 10) 手动关掉的栏不会被自动打开 ── */
{
  client.resetPaneBudget()
  hostEl.clientWidth = 1400
  S.ui.leftOpen = false      // 用户自己关了大纲
  S.ui.rightOpen = true
  client.resetPaneBudget()
  client.applyWidthBudget()
  check('1400：用户关掉的大纲不会被预算打开', S.ui.leftOpen === false && S.ui.rightOpen === true)
}

/* ── 11) 专注模式：不跑预算 ── */
{
  S.ui.focusMode = true
  S.ui.leftOpen = true
  S.ui.rightOpen = true
  hostEl.clientWidth = 700
  client.resetPaneBudget()
  const changed = client.applyWidthBudget()
  check('专注模式：宽度再窄也不收栏', changed === false && S.ui.leftOpen && S.ui.rightOpen)
  S.ui.focusMode = false
}

console.log(`\n${total - fails}/${total} 通过`)
if (fails) { console.error(`\n${fails} 项失败`); process.exit(1) }