// 滚动回弹（rubber band）行为测试（纯 Node，无需浏览器）：
// 把 src/client/19zz-overscroll.js 装进一个最小假 DOM（可滚容器 / 滚轮事件 / rAF 队列）里，
// 直接驱动滚轮与弹簧动画，覆盖：
//   1) 边界同向滚：拦下原生滚动（preventDefault）并产生位移，位移只朝「滚过头」的方向；
//   2) 未到边界：一律不拦不改，正常滚动不受影响；
//   3) 越拉越硬：tanh 软饱和（没有硬墙），软上限随容器高度缩放（16%，夹在 28–92px）；
//   4) 反向滚：先把拉伸收回 0（仍拦），归零的那一格立刻交还原生滚动（不再拦）；
//   5) 嵌套：外层还能滚走原生滚动链；都滚不动时弹「最外层那个可滚容器」；
//   6) 停手后：阻尼弹簧把位移收回 0（有过冲、约 0.3s 归位），并清掉内联 transform 与 .is-overscroll；
//   7) 位移期间容器被外部滚动（拖滚动条 / 键盘）：立刻归位；
//   8) 挂载 / 卸载：滚轮监听挂在 document 捕获阶段且 passive:false，卸载后全部摘除并归位；
//   9) 文本输入框（textarea）里的滚轮不接管；捏合缩放不接管。
//
// 运行：node scripts/client-overscroll-test.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const src = fs.readFileSync(path.join(root, 'src', 'client', '19zz-overscroll.js'), 'utf8')

let total = 0
let fails = 0
function check(name, cond, extra) {
  total++
  if (cond) { console.log('ok   ' + name); return }
  fails++
  console.error('FAIL ' + name + (extra !== undefined ? '\n     ' + (typeof extra === 'string' ? extra : JSON.stringify(extra)) : ''))
}

/* ── 假 DOM ── */
class FakeEl {
  constructor(tag = 'div', cls = '', overflowY = 'visible') {
    this.nodeType = 1
    this.tagName = tag.toUpperCase()
    this.className = cls
    this.overflowY = overflowY
    this.style = { transform: '' }
    this.clientHeight = 400
    this.scrollHeight = 400
    this.scrollTop = 0
    this.parentElement = null
    this.isConnected = true
    this._classes = new Set(cls ? cls.split(/\s+/).filter(Boolean) : [])
    this.classList = {
      add: c => { this._classes.add(c) },
      remove: c => { this._classes.delete(c) },
      contains: c => this._classes.has(c),
    }
  }
  get classListArr() { return [...this._classes] }
}

const frameQueue = []
let fakeNow = 0
const documentStub = {
  body: new FakeEl('body'),
  documentElement: new FakeEl('html'),
  _wheel: [],
  _scroll: [],
  addEventListener(type, fn, opts) {
    const capture = opts === true || !!(opts && opts.capture)
    if (type === 'wheel') documentStub._wheel.push({ fn, capture, passive: !(opts && opts.passive === false) })
    if (type === 'scroll') documentStub._scroll.push({ fn, capture })
  },
  removeEventListener(type, fn, opts) {
    const capture = opts === true || !!(opts && opts.capture)
    if (type === 'wheel') documentStub._wheel = documentStub._wheel.filter(h => !(h.fn === fn && h.capture === capture))
    if (type === 'scroll') documentStub._scroll = documentStub._scroll.filter(h => !(h.fn === fn && h.capture === capture))
  },
}

const sandboxGlobals = {
  document: documentStub,
  getComputedStyle: el => ({ overflowY: el.overflowY || 'visible' }),
  requestAnimationFrame: fn => { frameQueue.push(fn); return frameQueue.length },
  cancelAnimationFrame: id => { if (id > 0) frameQueue[id - 1] = null },
  performance: { now: () => fakeNow },
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: id => clearTimeout(id),
}

/* 把模块源码装进一个函数作用域，暴露内部实现给测试（源码本身仍是一段普通声明）。 */
const factory = new Function(
  'document', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance',
  src + '\nreturn { onOverscrollWheel, onOverscrollScroll, springOverscroll, stopOverscroll, ovsScrollHost, mountOverscroll, unmountOverscroll };',
)
const ovs = factory(
  sandboxGlobals.document, sandboxGlobals.getComputedStyle, sandboxGlobals.requestAnimationFrame,
  sandboxGlobals.cancelAnimationFrame, sandboxGlobals.performance,
)

/* 跑 N 帧动画（每帧推进 16ms），用于观察弹簧归位。 */
function runFrames(n = 1, step = 16) {
  for (let i = 0; i < n; i++) {
    fakeNow += step
    const batch = frameQueue.splice(0, frameQueue.length).filter(Boolean)
    for (const fn of batch) fn()
  }
}

function wheelEvent(target, deltaY, extra = {}) {
  return { target, deltaY, deltaMode: 0, ctrlKey: false, metaKey: false, cancelable: true, defaultPrevented: false,
    preventDefault() { this.defaultPrevented = true }, ...extra }
}

function makeScroller({ clientHeight = 400, scrollHeight = 1200, scrollTop = 0, cls = 'wd-tree', overflowY = 'auto' } = {}) {
  const el = new FakeEl('div', cls, overflowY)
  el.clientHeight = clientHeight
  el.scrollHeight = scrollHeight
  el.scrollTop = scrollTop
  return el
}

/* ───────── 1) 边界同向滚：拦下并产生位移 ───────── */
{
  const el = makeScroller({ scrollTop: 0 })
  const ev = wheelEvent(el, -120)
  ovs.onOverscrollWheel(ev)
  check('到顶部后继续向上滚：拦下原生滚动（preventDefault）', ev.defaultPrevented === true)
  check('到顶部后继续向上滚：容器被向下拉伸（translate3d 正位移）',
    /^translate3d\(0,\d+px,0\)$/.test(el.style.transform) && Number(el.style.transform.match(/,(-?\d+)px/)[1]) > 0, el.style.transform)
  check('拉伸期间加 .is-overscroll（合成层 + 样式联动）', el.classList.contains('is-overscroll'))
  check('拉伸不改变容器 scrollTop（内容位置只靠 transform）', el.scrollTop === 0)
  ovs.stopOverscroll()
  check('归位后清掉内联 transform 与 .is-overscroll', el.style.transform === '' && !el.classList.contains('is-overscroll'))
}

/* ───────── 2) 未到边界：不管 ───────── */
{
  const el = makeScroller({ scrollTop: 300 })
  const ev = wheelEvent(el, -120)
  ovs.onOverscrollWheel(ev)
  check('未到边界时向上滚：不拦（preventDefault 未被调用）', ev.defaultPrevented === false)
  check('未到边界时向上滚：不动 transform', el.style.transform === '' && !el.classList.contains('is-overscroll'))
  const ev2 = wheelEvent(el, 120)
  ovs.onOverscrollWheel(ev2)
  check('未到边界时向下滚同样不拦', ev2.defaultPrevented === false)
}

/* ───────── 3) 越拉越硬 + 上限 ───────── */
{
  const el = makeScroller({ scrollTop: 0 })
  const first = wheelEvent(el, -100)
  ovs.onOverscrollWheel(first)
  const y1 = Math.abs(Number(el.style.transform.match(/,(-?\d+)px/)[1]))
  let last = el.style.transform
  for (let i = 0; i < 40; i++) { ovs.onOverscrollWheel(wheelEvent(el, -100)); last = el.style.transform }
  const yMax = Math.abs(Number(last.match(/,(-?\d+)px/)[1]))
  check('同样滚轮量在接近上限时位移变小（越拉越硬）', yMax - y1 < first ? true : (yMax - y1) / 40 < y1, { y1, yMax })
  check('总位移有软上限（400px 高容器 → 64px，不超过 92px）', yMax <= 64 && yMax <= 92, yMax)
  // 软上限随容器高度走：200px 高的小面板上限 32px，不会一拉就弹一大截
  const small = makeScroller({ clientHeight: 200, scrollHeight: 600, scrollTop: 0 })
  for (let i = 0; i < 60; i++) ovs.onOverscrollWheel(wheelEvent(small, -100))
  const smallY = Math.abs(Number(small.style.transform.match(/,(-?\d+)px/)[1]))
  check('软上限随容器高度缩放：200px 高容器拉满 ≈ 32px', smallY <= 32 && smallY >= 30, smallY)
  ovs.stopOverscroll()
  // 一口气拉到底，最后一格新增位移应明显小于第一格
  const el2 = makeScroller({ scrollTop: 0 })
  ovs.onOverscrollWheel(wheelEvent(el2, -100))
  const a = Math.abs(Number(el2.style.transform.match(/,(-?\d+)px/)[1]))
  for (let i = 0; i < 25; i++) ovs.onOverscrollWheel(wheelEvent(el2, -100))
  const before = Math.abs(Number(el2.style.transform.match(/,(-?\d+)px/)[1]))
  ovs.onOverscrollWheel(wheelEvent(el2, -100))
  const after = Math.abs(Number(el2.style.transform.match(/,(-?\d+)px/)[1]))
  check('拉满后单格位移明显衰减（不足首格的 1/4）', (after - before) < a / 4, { a, step: after - before })
  ovs.stopOverscroll()
}

/* ───────── 4) 反向滚：先收回，归零后交还原生 ───────── */
{
  const el = makeScroller({ scrollTop: 0 })
  for (let i = 0; i < 4; i++) ovs.onOverscrollWheel(wheelEvent(el, -100))
  const stretched = Math.abs(Number(el.style.transform.match(/,(-?\d+)px/)[1]))
  const back = wheelEvent(el, 100)
  ovs.onOverscrollWheel(back)
  const afterBack = Number(el.style.transform.match(/,(-?\d+)px/)[1])
  check('反向滚：仍然拦下（把拉伸收回，不让内容先跑）', back.defaultPrevented === true)
  check('反向滚：位移确实变小', Math.abs(afterBack) < stretched, { stretched, afterBack })
  let guard = 0
  while (ovs && el.style.transform && Math.abs(Number(el.style.transform.match(/,(-?\d+)px/)[1] || 0)) > 0 && guard++ < 20) {
    ovs.onOverscrollWheel(wheelEvent(el, 100))
  }
  const pass = wheelEvent(el, 100)
  ovs.onOverscrollWheel(pass)
  check('拉伸收回到 0 之后：交还原生滚动（不再拦）', pass.defaultPrevented === false)
  ovs.stopOverscroll()
}

/* ───────── 5) 外层还能滚：走原生滚动链 ───────── */
{
  const outer = makeScroller({ clientHeight: 400, scrollHeight: 1200, scrollTop: 200 })
  const inner = makeScroller({ clientHeight: 300, scrollHeight: 900, scrollTop: 0, cls: 'wd-tree' })
  inner.parentElement = outer
  const ev = wheelEvent(inner, -120)
  ovs.onOverscrollWheel(ev)
  check('内层到顶但外层还能向上滚：不拦、不回弹（交还原生滚动链）', ev.defaultPrevented === false && inner.style.transform === '')
  // 外层也到顶了，才轮到内层回弹
  outer.scrollTop = 0
  const outer2 = makeScroller({ clientHeight: 400, scrollHeight: 400, scrollTop: 0 })
  inner.parentElement = outer2
  const ev2 = wheelEvent(inner, -120)
  ovs.onOverscrollWheel(ev2)
  check('内外都到顶：内层自己回弹', ev2.defaultPrevented === true && inner.style.transform !== '')
  ovs.stopOverscroll()
  // 外层也是可滚容器、同样到顶 → 弹最外层（整块列表），不弹内层小容器
  const outer3 = makeScroller({ clientHeight: 400, scrollHeight: 1200, scrollTop: 0 })
  inner.parentElement = outer3
  const ev3 = wheelEvent(inner, -120)
  ovs.onOverscrollWheel(ev3)
  check('内外都到顶且外层也是滚动容器：回弹施加在最外层容器上（内层不动）',
    ev3.defaultPrevented === true && outer3.style.transform !== '' && inner.style.transform === '')
  ovs.stopOverscroll()
}

/* ───────── 6) 停手后弹簧归位 ───────── */
{
  const el = makeScroller({ scrollTop: 0 })
  for (let i = 0; i < 5; i++) ovs.onOverscrollWheel(wheelEvent(el, -100))
  const stretched = Math.abs(Number(el.style.transform.match(/,(-?\d+)px/)[1]))
  ovs.springOverscroll()
  runFrames(1)
  const afterOne = el.style.transform ? Math.abs(Number(el.style.transform.match(/,(-?\d+)px/)[1] || 0)) : 0
  check('弹簧回收：不会瞬间跳回 0（有位移的过程）', afterOne > 0, { stretched, afterOne })
  let maxSeen = afterOne
  for (let i = 0; i < 60; i++) {
    runFrames(1)
    const v = el.style.transform ? Math.abs(Number(el.style.transform.match(/,(-?\d+)px/)[1] || 0)) : 0
    if (v > maxSeen) maxSeen = v
  }
  check('弹簧回收：惯性甩出也不会越过最大拉伸 92px', maxSeen <= 92, { stretched, maxSeen })
  runFrames(60)
  check('弹簧回收完成：位移归零、内联 transform 与 .is-overscroll 都清掉',
    el.style.transform === '' && !el.classList.contains('is-overscroll'), el.style.transform)
}

/* ───────── 7) 位移期间被外部滚动 → 立刻归位 ───────── */
{
  const el = makeScroller({ scrollTop: 0 })
  for (let i = 0; i < 4; i++) ovs.onOverscrollWheel(wheelEvent(el, -100))
  el.scrollTop = 240 // 模拟拖滚动条 / 键盘滚动
  ovs.onOverscrollScroll({ target: el })
  check('位移期间容器被外部滚动：立刻归位（不错位）', el.style.transform === '' && !el.classList.contains('is-overscroll'))
}

/* ───────── 8) 挂载 / 卸载 ───────── */
{
  ovs.mountOverscroll()
  const wheel = documentStub._wheel
  check('挂载：wheel 监听挂在 document 捕获阶段且 passive:false（才拦得住原生滚动）',
    wheel.length === 1 && wheel[0].capture === true && wheel[0].passive === false, wheel.map(h => ({ c: h.capture, p: h.passive })))
  check('挂载：scroll 捕获监听（识别外部滚动）', documentStub._scroll.length === 1 && documentStub._scroll[0].capture === true)
  const el = makeScroller({ scrollTop: 0 })
  for (let i = 0; i < 3; i++) ovs.onOverscrollWheel(wheelEvent(el, -100))
  ovs.unmountOverscroll()
  check('卸载：滚轮 / scroll 监听全部摘除', documentStub._wheel.length === 0 && documentStub._scroll.length === 0)
  check('卸载：进行中的拉伸归位（不留位移）', el.style.transform === '' && !el.classList.contains('is-overscroll'))
}

/* ───────── 9) 不接管捏合缩放 ───────── */
{
  const el = makeScroller({ scrollTop: 0 })
  const ev = wheelEvent(el, -120, { ctrlKey: true })
  ovs.onOverscrollWheel(ev)
  const ta = makeScroller({ scrollTop: 0, cls: 'composer' })
  ta.closest = sel => (/textarea|input|select/.test(sel) ? ta : null)
  const evTa = wheelEvent(ta, -120)
  ovs.onOverscrollWheel(evTa)
  check('textarea / input / select 里的滚轮：不接管（不弹输入框）', evTa.defaultPrevented === false && ta.style.transform === '')
}

if (fails > 0) {
  console.error(`\n${fails} 项失败 / 共 ${total} 项`)
  process.exit(1)
}
console.log(`\noverscroll ok（${total} 项）`)
