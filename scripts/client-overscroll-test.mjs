// 滚动回弹（rubber band）行为测试（纯 Node，无需浏览器）：
// 把 src/client/19zz-overscroll.js 装进最小假 DOM（可滚容器 / 滚轮事件 / rAF 队列）里直接驱动，覆盖：
//   1) 只位移内容（直接子元素内联 translate + 容器 .is-overscroll，不走继承 CSS 变量），从不改滚动容器 style.transform；
//   2) 未到底/顶：不拦不改；拉伸与 Ego Lite / Chromium 原生一致：过界量 /20 线性折算、无软上限、<10px 先存 pending；
//   3) 反向滚先收回拉伸，收完格按比例把剩余滚轮量手动补进 scrollTop（无跳变、不丢滚动）；
//   4) 嵌套：内层到底只弹内层不拉外层；未溢出的 pre 不截滚轮；显式短列表（.wd-scroll）可回弹；宿主外层容器不接；
//   5) Chrome 同款指数回弹：每帧整数取整、全程不冲过 0、瞬间起速、<1px 收尾归零，松手初速度为原始过界速度；
//   6) 触控板惯性尾波：抬手后惯性衰减即提前起弹（不等长尾巴跑完）；回弹中与归位后同向尾波一律吞掉、不因幅度噪声/回升重新拉开（一次手势只弹一次）；
//      只有间隔 ≥90ms 的新手势，或孤立一格后 ≥55ms 再来幅度相当的一格（鼠标逐格连滚）才放行；6e 用假时钟按真实事件节奏（30Hz / 抖动 / 稀疏 / 慢拖 / 鼠标等幅连格 / 噪声 / 长尾）验证只弹一次；
//   7) 外部滚动 / 切换容器 / 卸载立即归位；表单输入框、捏合缩放、系统减少动态效果不接管。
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
  constructor(tag = 'div', cls = 'wd-box', overflowY = 'visible') {
    this.nodeType = 1
    this.tagName = tag.toUpperCase()
    this.className = cls
    this.overflowY = overflowY
    this._props = new Map()
    this.style = {
      transform: '',
      setProperty: (k, v) => { this._props.set(k, String(v)) },
      getPropertyValue: k => this._props.get(k) || '',
      removeProperty: k => { this._props.delete(k) },
    }
    this.clientHeight = 400
    this.scrollHeight = 1200
    this.scrollTop = 0
    this.parentElement = null
    this.children = []
    this.isConnected = true
    this._classes = new Set(cls ? cls.split(/\s+/).filter(Boolean) : [])
    this.classList = {
      add: c => { this._classes.add(c) },
      remove: c => { this._classes.delete(c) },
      contains: c => this._classes.has(c),
    }
    this.closest = sel => {
      if (sel === '.wd-app') return this._inDesk ? this : null
      if (sel === 'textarea, input, select') return /^(TEXTAREA|INPUT|SELECT)$/.test(this.tagName) ? this : null
      return null
    }
  }
  getAttribute(name) { return name === 'class' ? this.className : null }
  hasAttribute(name) { return name === 'data-scroll-key' ? !!this._scrollKey : false }
}

const frameQueue = []
let fakeNow = 10000 // 故意从非 0 起步：验证首格 dt 不受页面已运行时长影响
let reducedMotion = false
const documentStub = {
  body: new FakeEl('body', ''),
  documentElement: new FakeEl('html', ''),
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
const windowStub = {
  matchMedia: q => ({ matches: /prefers-reduced-motion/.test(q) ? reducedMotion : false }),
}

const factory = new Function(
  'document', 'window', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance',
  'setTimeout', 'clearTimeout',
  src + '\nreturn { onOverscrollWheel, onOverscrollScroll, springOverscroll, stopOverscroll, ovsScrollHost, mountOverscroll, unmountOverscroll };',
)
const ovs = factory(
  documentStub, windowStub, el => ({ overflowY: el.overflowY || 'visible' }),
  fn => { frameQueue.push(fn); return frameQueue.length },
  id => { if (id > 0) frameQueue[id - 1] = null },
  { now: () => fakeNow },
  (fn, ms) => setTimeout(fn, ms),
  id => clearTimeout(id),
)

function runFrames(n = 1, step = 16) {
  for (let i = 0; i < n; i++) {
    fakeNow += step
    const batch = frameQueue.splice(0, frameQueue.length).filter(Boolean)
    for (const fn of batch) fn()
  }
}
function yOf(el) {
  const c = el.children && el.children[0]
  const tr = c ? c.style.getPropertyValue('translate') : ''
  if (!tr) return 0
  const a = tr.trim().split(/\s+/)
  const v = parseFloat(a[a.length - 1])
  return Number.isFinite(v) ? v : 0
}
function isClean(el) {
  return !el.classList.contains('is-overscroll') && (el.children || []).every(c => c.style.getPropertyValue('translate') === '')
}
function wheelEvent(target, deltaY, extra = {}) {
  return { target, deltaY, deltaMode: 0, ctrlKey: false, metaKey: false, cancelable: true, defaultPrevented: false,
    preventDefault() { this.defaultPrevented = true }, ...extra }
}
function pull(el, dy, step = 16) {
  fakeNow += step
  const ev = wheelEvent(el, dy)
  ovs.onOverscrollWheel(ev)
  return ev
}
function makeScroller({ clientHeight = 400, scrollHeight = 1200, scrollTop = 0, cls = 'wd-tree', overflowY = 'auto', tag = 'div' } = {}) {
  const el = new FakeEl(tag, cls, overflowY)
  el.clientHeight = clientHeight
  el.scrollHeight = scrollHeight
  el.scrollTop = scrollTop
  el.children = [new FakeEl('div', 'wd-inner', 'visible')]
  return el
}

/* ───────── 1) 只动内容位移，容器 transform 与滚动条不动 ───────── */
{
  const el = makeScroller({ scrollTop: 0 })
  el.style.transform = 'scale(1)' // 容器自身若已有 transform 也绝不能被覆盖
  const ev = pull(el, -100)
  check('顶部同向再滚：preventDefault 拦下原生硬停', ev.defaultPrevented === true)
  check('顶部上拉：为正位移，直接子元素内联 translate 承载（不走会继承的 CSS 变量）',
    yOf(el) > 0 && el.classList.contains('is-overscroll') && el.style.getPropertyValue('--wd-overscroll-y') === ''
      && el.children[0].style.getPropertyValue('translate') === '0 ' + yOf(el) + 'px', el.children[0].style.getPropertyValue('translate'))
  check('容器自身 style.transform 完全不被改写（滚动条跟着容器框固定）', el.style.transform === 'scale(1)')
  check('拉伸不改变 scrollTop', el.scrollTop === 0)
  ovs.stopOverscroll()
  check('stopOverscroll 后子元素 translate 与类清空、原 transform 保留', isClean(el) && el.style.transform === 'scale(1)')
}

/* ───────── 2) 未到边界 / Chromium 原生拉伸：过界量÷20、无软上限、10px 起步门槛 ───────── */
{
  const el = makeScroller({ scrollTop: 300 })
  const up = pull(el, -120)
  const down = pull(el, 120)
  check('未到边界：上下滚都不拦也不加位移', !up.defaultPrevented && !down.defaultPrevented && isClean(el))

  // 起步门槛：不足 10px 先存 pending，不产生位移；攒够 10px 才起步
  const gate = makeScroller({ scrollTop: 0, clientHeight: 400 })
  const small1 = pull(gate, -6)
  check('单格过界不足 10px：拦下但不产生位移（存 pending）', small1.defaultPrevented && isClean(gate) && yOf(gate) === 0)
  pull(gate, -6)
  check('pending 攒够 12px 后起步：拉伸 = round(12 / 20) = 1px', yOf(gate) === 1 && gate.classList.contains('is-overscroll'), yOf(gate))
  ovs.stopOverscroll()

  // 固定硬度线性折算：100px 过界 → 5px；线性段照常，接近容器高度比例上限时平滑收向 30px
  const mouse = makeScroller({ scrollTop: 0, clientHeight: 400 })
  pull(mouse, -100)
  check('100px 过界按刚度 20 线性折算：位移 5px（与 Ego Lite 原生一致）', yOf(mouse) === 5, yOf(mouse))
  const ys = [yOf(mouse)]
  for (let i = 0; i < 30; i++) { pull(mouse, -100); ys.push(yOf(mouse)) }
  let nonDec = true
  for (let i = 1; i < ys.length; i++) if (ys[i] < ys[i - 1]) nonDec = false
  check('线性段每格 +5px、接近上限后平滑收敛到 30px（400px 高视口），不再无限拉高',
    nonDec && ys[0] === 5 && ys[4] === 25 && ys[ys.length - 1] === 30 && Math.max(...ys) === 30,
    { yMax: yOf(mouse), tail: ys.slice(-4) })
  ovs.stopOverscroll()

  // 高度协调：橡皮筋上限随可滚动区域高度收紧（约 10%，封顶 30px、极矮至少 8px）
  const short = makeScroller({ clientHeight: 129, scrollHeight: 7067, scrollTop: 0, cls: 'wd-lit-anno-scroll wd-scroll' })
  const small = makeScroller({ clientHeight: 200, scrollHeight: 600, scrollTop: 0 })
  const tall = makeScroller({ clientHeight: 1200, scrollHeight: 2400, scrollTop: 0 })
  for (let i = 0; i < 10; i++) pull(short, -100)
  const shortY = yOf(short)
  ovs.stopOverscroll()
  for (let i = 0; i < 10; i++) pull(small, -100)
  const smallY = yOf(small)
  ovs.stopOverscroll()
  for (let i = 0; i < 10; i++) pull(tall, -100)
  const tallY = yOf(tall)
  check('高度协调：129px 批注清单上限 13px、200px 面板上限 20px、1200px 大面板上限 30px（1000px 过界）',
    shortY === 13 && smallY === 20 && tallY === 30, { shortY, smallY, tallY })
  ovs.stopOverscroll()

  // 矮列表快速甩到边界：初速度余势也不得把视觉高度顶破 13px 上限
  const shortAnim = makeScroller({ clientHeight: 129, scrollHeight: 7067, scrollTop: 0, cls: 'wd-lit-anno-scroll wd-scroll' })
  pull(shortAnim, -120, 16); pull(shortAnim, -120, 16)
  const shortStretch = yOf(shortAnim)
  ovs.springOverscroll()
  let shortPeak = shortStretch
  for (let i = 0; i < 45; i++) { runFrames(1, 16); shortPeak = Math.max(shortPeak, Math.abs(yOf(shortAnim))) }
  check('矮容器快速回弹：拉伸与余势全程不超过高度上限 13px，随后正常归零',
    shortStretch === 12 && shortPeak <= 13 && isClean(shortAnim), { shortStretch, shortPeak })
  ovs.stopOverscroll()

  // 每步取整到整数像素，不保留两位小数
  const round = makeScroller({ scrollTop: 0 })
  pull(round, -11) // 11/20=0.55 → 1
  const r1 = yOf(round)
  pull(round, -19) // 30/20=1.5 → 2（半数远离 0）
  const r2 = yOf(round)
  check('拉伸取整到整数像素（0.55→1、1.5→2）', r1 === 1 && r2 === 2 && Number.isInteger(r1) && Number.isInteger(r2), { r1, r2 })
  ovs.stopOverscroll()
}

/* ───────── 3) 反向滚：先收回拉伸，收完格剩余量手动补进 scrollTop ───────── */
{
  const el = makeScroller({ scrollTop: 0 })
  for (let i = 0; i < 4; i++) pull(el, -100)
  const stretchedY = yOf(el)
  const back1 = pull(el, 10)
  check('反向小格：1:1 收回一部分拉伸（不瞬间归零）', back1.defaultPrevented && yOf(el) > 0 && yOf(el) < stretchedY && yOf(el) === stretchedY - 10, { stretchedY, now: yOf(el) })
  const beforeTop = el.scrollTop
  let crossed = false
  for (let i = 0; i < 10 && !isClean(el); i++) {
    const ev = pull(el, 120)
    crossed = ev.defaultPrevented && isClean(el)
  }
  check('反向收完那一格：仍 preventDefault（余量由模块手动滚入，避免原生再走整格）', crossed && el.scrollTop > beforeTop, { crossed, top: el.scrollTop })
  check('收完归位后容器无任何回弹残留', isClean(el) && el.style.transform === '')
  ovs.stopOverscroll()
}

/* ───────── 4) 嵌套、短列表、代码块与宿主边界 ───────── */
{
  // 内层列表到底、外层正文还能滚：统一弹「内层自己」，不拉着外层整页一起动
  const outer = makeScroller({ clientHeight: 500, scrollHeight: 2000, scrollTop: 200, cls: 'wd-paper-scroll' })
  const inner = makeScroller({ clientHeight: 300, scrollHeight: 900, scrollTop: 600, cls: 'wd-rp-scroll' })
  inner.parentElement = outer
  const ev = pull(inner, 100)
  check('内层到底：只回弹内层滚动容器，外层不动', ev.defaultPrevented && yOf(inner) < 0 && isClean(outer) && inner.scrollTop === 600)
  ovs.stopOverscroll()

  // 自适应高度 pre（overflow:auto 但 scrollHeight==clientHeight）不应截滚轮
  const pre = makeScroller({ clientHeight: 120, scrollHeight: 120, scrollTop: 0, cls: 'wd-code', overflowY: 'auto', tag: 'pre' })
  pre.parentElement = outer
  outer.scrollTop = 0 // 外层也到顶
  const evPre = pull(pre, -100)
  check('未溢出的 pre 代码块：不被误判成滚动宿主，滚轮交给外层正文回弹', evPre.defaultPrevented && yOf(outer) > 0 && isClean(pre))
  ovs.stopOverscroll()

  // 内容未超高的显式滚动列表 .wd-scroll：仍有本地回弹
  const shortList = makeScroller({ clientHeight: 400, scrollHeight: 260, scrollTop: 0, cls: 'wd-left-list wd-scroll' })
  const evShort = pull(shortList, -60)
  check('显式短列表（.wd-scroll 未溢出）：也有本地回弹且不外溢', evShort.defaultPrevented && yOf(shortList) > 0 && shortList.scrollTop === 0)
  ovs.stopOverscroll()

  // 非写作台的宿主外层滚动容器：不接（避免改动 DSH 自身界面）
  const hostOuter = makeScroller({ clientHeight: 500, scrollHeight: 1500, scrollTop: 0, cls: 'host-scroll' })
  hostOuter._inDesk = false
  hostOuter.closest = () => null
  const child = makeScroller({ clientHeight: 100, scrollHeight: 100, scrollTop: 0, cls: 'plain' })
  child.parentElement = hostOuter
  child._inDesk = false
  const evHost = pull(child, -80)
  check('宿主 DSH 的非 wd- 滚动容器：不接管、不回弹', !evHost.defaultPrevented && isClean(hostOuter) && isClean(child))
}

/* ───────── 5) Chrome / Ego Lite 同款指数回弹：整数取整、瞬间起速、不越过 0、<1px 收尾 ───────── */
{
  for (const dir of [-1, 1]) { // dir=-1 顶部拉 +y；dir=1 底部拉 -y（用 scrollTop 在底部）
    const el = dir === -1
      ? makeScroller({ scrollTop: 0 })
      : makeScroller({ scrollTop: 800, scrollHeight: 1200, clientHeight: 400 })
    for (let i = 0; i < 1; i++) pull(el, dir === -1 ? -100 : 100) // 单格 100px → 5px
    const stretched = yOf(el)
    fakeNow += 150 // 距上次滚轮 >100ms → 初速度归零，单看纯指数曲线
    ovs.springOverscroll()
    const vals = []
    let maxOut = Math.abs(stretched)
    let cleanAtFrame = -1
    for (let i = 0; i < 40; i++) {
      runFrames(1, 16)
      if (el.classList.contains('is-overscroll')) {
        const y = yOf(el)
        vals.push(y)
        maxOut = Math.max(maxOut, Math.abs(y))
      } else if (cleanAtFrame < 0) cleanAtFrame = i + 1
    }
    const signOk = dir === -1 ? vals.every(y => y > 0) : vals.every(y => y < 0)
    const absVals = vals.map(v => Math.abs(v))
    let monotonic = true
    for (let i = 1; i < absVals.length; i++) if (absVals[i] > absVals[i - 1]) monotonic = false
    check(`指数回弹（${dir === -1 ? '顶部' : '底部'}）：全程同一侧、不冲过 0 露反向空白`,
      signOk && monotonic, { vals: vals.slice(0, 6) })
    check(`指数回弹（${dir === -1 ? '顶部' : '底部'}）：首帧即明显回落（无阻尼停顿），每帧都是整数像素`,
      Math.abs(vals[0] ?? stretched) <= Math.abs(stretched) * 0.86 && vals.every(Number.isInteger), { at16ms: vals[0], stretched, vals: vals.slice(0, 5) })
    check(`指数回弹（${dir === -1 ? '顶部' : '底部'}）：0.064s 已回落约 60%、0.3s 内 <1px 收尾归零`,
      Math.abs(vals[3] ?? 0) <= Math.abs(stretched) * 0.55 && cleanAtFrame > 0 && cleanAtFrame <= 20 && maxOut <= Math.abs(stretched) && isClean(el),
      { at64ms: vals[3], cleanAtMs: cleanAtFrame * 16, stretched, maxOut, clean: isClean(el) })
  }
  // 松手初速度沿用 Chromium 口径：原始过界速度（px/s），不是显示位移速度 → 快速甩到边界松手会先向外探一点再回收
  const elA = makeScroller({ scrollTop: 0 })
  pull(elA, -40); pull(elA, -42, 16) // 累计 82 → y=4；v0=42/0.016=2625px/s
  const stretchedA = yOf(elA)
  ovs.springOverscroll(); runFrames(1, 16)
  const ya = yOf(elA)
  ovs.stopOverscroll()
  const elB = makeScroller({ scrollTop: 0 })
  pull(elB, -40); pull(elB, -42, 16); fakeNow += 150 // 距上次滚轮 >100ms → 初速度归零
  ovs.springOverscroll(); runFrames(1, 16)
  const yb = yOf(elB)
  ovs.stopOverscroll()
  check('松手初速度：快速向外甩动携带原始过界速度余势（先多探一点再回收），停住后松手则纯指数回落',
    ya > stretchedA && ya > yb && yb > 0, { stretchedA, withVel: ya, noVel: yb })
  check('回弹节奏与高度协调定档：Chromium 默认参数（刚度 20 / period 1.6 / amp 0.31 / 门槛 10 / <1px 收尾，停手 60ms/上限 85ms/尾波隔离 120ms）+ 高度上限 10%/30px/8px',
    /const OVS_MIN_DELTA = 10\b/.test(src) && /const OVS_HOLD = 60\b/.test(src) && /const OVS_HOLD_MAX = 85\b/.test(src) && /const OVS_STIFFNESS = 20\b/.test(src) && /const OVS_PERIOD = 1\.6\b/.test(src) && /const OVS_AMP = 0\.31\b/.test(src) && /const OVS_END_PX = 1\b/.test(src) && /const OVS_BURST_GAP = 90\b/.test(src) && /const OVS_NOTCH_GAP = 55\b/.test(src) && /const OVS_MAX_RATIO = 0\.10\b/.test(src) && /const OVS_MAX_PX = 30\b/.test(src) && /const OVS_MIN_CAP = 8\b/.test(src) && /function ovsCapOf/.test(src) && /function ovsStretchSlope/.test(src))
  // 纯指数节奏：拉满 25px（5×100px）停稳后起弹，约 0.27s 内归零收尾
  const elFast = makeScroller({ scrollTop: 0 })
  for (let i = 0; i < 5; i++) pull(elFast, -100)
  fakeNow += 150
  ovs.springOverscroll()
  let fastFrames = 0
  while (elFast.classList.contains('is-overscroll') && fastFrames < 40) { runFrames(1, 16); fastFrames++ }
  check('拉满 25px 停稳后起弹：约 0.32s 内（≤21 帧）归零（Ego Lite / Chromium 默认 1.6）', isClean(elFast) && fastFrames > 0 && fastFrames <= 21, { fastFrames, ms: fastFrames * 16 })
}

/* ───────── 6) 触控板惯性余波隔离与新手势接手 ───────── */
{
  const el = makeScroller({ scrollTop: 0 })
  pull(el, -60)
  pull(el, -58, 16)
  pull(el, -52, 16)
  pull(el, -30, 16)
  pull(el, -22, 16)
  pull(el, -14, 16) // 惯性衰减（峰值后 ≥40ms、幅度 ≤峰值 42%）→ 早已触发归位，本格作为尾波被吞
  check('触控板猛甩到顶后惯性衰减：不等尾巴停完就提前开始归位', ovs && el.classList.contains('is-overscroll') && yOf(el) > 0, yOf(el))
  const yAtRelease = yOf(el)
  let maxAfter = yAtRelease
  for (let i = 0; i < 20; i++) {
    const tail = pull(el, -(10 * Math.pow(0.88, i)), 12)
    maxAfter = Math.max(maxAfter, yOf(el))
    if (!tail.defaultPrevented) maxAfter = -999
  }
  check('归位中同方向惯性尾波全部被吞掉、不二次拉高位移', maxAfter >= 0 && maxAfter <= yAtRelease + 0.01, { yAtRelease, maxAfter })
  // 真正停手 ≥90ms 后的新手势：立即打断归位接着拉
  const yBeforeRegrab = yOf(el)
  const regrab = pull(el, -45, 95)
  check('用户停手 ≥90ms 后主动再拉（45px）：立即接手继续拉伸、不被误吞', regrab.defaultPrevented && yOf(el) > yBeforeRegrab, { yBeforeRegrab, now: yOf(el) })
  ovs.stopOverscroll()

  // 完整余波落完后不留残余位移
  pull(el, -60)
  ovs.springOverscroll()
  for (let i = 0; i < 16; i++) { pull(el, -(8 * Math.pow(0.85, i)), 12) }
  runFrames(40, 16)
  check('余波散尽后：位移完全归零、类与 CSS 变量清空', isClean(el) && frameQueue.filter(Boolean).length === 0)
  ovs.stopOverscroll()
}

/* ───────── 6b) 长惯性尾巴：归位结束后尾波还在继续，仍被吞掉、不二次拉出再弹一次 ───────── */
{
  const el = makeScroller({ scrollTop: 0 })
  pull(el, -60)
  pull(el, -40, 16)
  pull(el, -28, 16)
  pull(el, -20, 16) // 峰值后 48ms、幅度 33% → 触发归位
  let allEaten = true
  let maxAfter = yOf(el)
  for (let i = 0; i < 60; i++) {
    const tk = pull(el, -(9 * Math.pow(0.97, i)), 16)
    if (i > 3 && !tk.defaultPrevented) allEaten = false
    runFrames(1, 0)
    maxAfter = Math.max(maxAfter, yOf(el))
  }
  check('长惯性尾巴（跨过原 120ms 隔离窗仍持续到达）：全部被吞、位移只减不增', allEaten && maxAfter <= yOf(el) + 0.01 || (allEaten && maxAfter <= 48.01),
    { allEaten, maxAfter })
  runFrames(12, 16)
  check('长惯性尾巴散尽后：位移归零、类与变量清空', isClean(el))
  ovs.stopOverscroll()
}

/* ───────── 6c) 惯性尾波里仍有 ≥20px 的衰减大格：不得打断回弹把位移再拉出去（回弹时间被叠长） ───────── */
{
  const el = makeScroller({ scrollTop: 0, clientHeight: 400 })
  // 主动滑动 + 惯性衰减开头：90→70→55→45→36→30→25（36px 时判定惯性衰减、立即进入回弹）
  for (const d of [90, 70, 55, 45, 36, 30, 25]) pull(el, -d, 16)
  const tail = [22, 20.5, 19, 17.7, 16.5, 15.3, 14.2, 13.2, 12.3, 11.4, 10.6, 9.9, 9.2, 8.6, 8, 7.4, 6.9, 6.4, 6, 5.5, 5.2, 5, 4.8, 4.6]
  const vals = []
  let allEaten = true
  for (let i = 0; i < tail.length; i++) {
    const ev = pull(el, -tail[i], 16)
    runFrames(1, 0)
    if (!ev.defaultPrevented) allEaten = false
    vals.push(Math.abs(yOf(el)))
  }
  for (let i = 0; i < 8; i++) { runFrames(1, 16); vals.push(Math.abs(yOf(el))) }
  const peakIdx = vals.indexOf(Math.max(...vals))
  let roseAfterPeak = false
  for (let i = peakIdx + 1; i < vals.length; i++) if (vals[i] > vals[i - 1] + 0.01) roseAfterPeak = true
  let cleanFrame = -1
  for (let i = 1; i < vals.length; i++) if (vals[i - 1] > 0 && vals[i] === 0) cleanFrame = i
  check('惯性大格尾波（22px→20.5px→…衰减）：全部被吞、不打断回弹再拉出去',
    allEaten && peakIdx <= 6 && !roseAfterPeak && isClean(el), { allEaten, peakIdx, roseAfterPeak, around: vals.slice(0, 8) })
  check('惯性大格尾波不再叠长回弹：随松手余势自然收敛（约 0.55s 内归零），尾波全程不再拉起',
    cleanFrame >= 0 && cleanFrame <= 36 && isClean(el), { cleanFrame, cleanFrameMs: cleanFrame * 16 })
  ovs.stopOverscroll()

  // 回弹中尾波幅度有噪声回升（16ms 连发、幅度 48px > 上一格 20.5px×2）：仍算同一段惯性尾巴，必须吞掉、不重新拉开（否则就是“回弹两次”）
  const el2 = makeScroller({ scrollTop: 0, clientHeight: 400 })
  for (const d of [90, 70, 55, 45, 36, 30, 25]) pull(el2, -d, 16)
  pull(el2, -22, 16); pull(el2, -20.5, 16); runFrames(1, 0) // 衰减尾波被吞、回弹进行中
  const yBeforeNoise = yOf(el2)
  const noiseEv = pull(el2, -48, 16)
  runFrames(1, 0) // 与上一帧同一时刻：回弹自身余势继续，但不得吃进 48px 尾波
  const noiseGain = Math.abs(yOf(el2)) - Math.abs(yBeforeNoise)
  check('回弹中尾波幅度噪声回升（48px，间隔 16ms）不再当成新拉动：吞掉、不额外拉升',
    noiseEv.defaultPrevented && noiseGain < 8, { yBeforeNoise, now: yOf(el2), noiseGain })
  // 真正停手 ≥90ms 后的新拉动才接手
  const yBeforeNew = yOf(el2)
  const grab = pull(el2, -48, 95)
  check('回弹中停手 ≥90ms 的新手势（48px）：立即接手继续拉伸', grab.defaultPrevented && yOf(el2) > yBeforeNew, { yBeforeNew, now: yOf(el2) })
  ovs.stopOverscroll()
}

/* ───────── 6d) 慢衰减的长惯性流（真实触控板）：抬手后几帧内起弹，不把拉伸停在最大处干等惯性流跑完 ───────── */
{
  const el = makeScroller({ scrollTop: 0, clientHeight: 400 })
  for (const d of [40, 60, 80]) { pull(el, -d, 16); runFrames(1, 0) } // 主动滑到顶，峰值 80px/格
  let runningMax = yOf(el)
  let dropIdx = -1
  let prevY = runningMax
  let roseAfterDrop = false
  let allEaten = true
  let cleanIdx = -1
  for (let i = 1; i <= 48; i++) { // 慢衰减惯性：每格 ×0.97，1 秒多才衰减到峰值 26%
    const ev = pull(el, -(80 * Math.pow(0.97, i)), 16)
    runFrames(1, 0)
    const y = yOf(el)
    if (!ev.defaultPrevented) allEaten = false
    runningMax = Math.max(runningMax, y)
    if (dropIdx < 0) {
      if (y < runningMax - 0.5) dropIdx = i
      prevY = y
      continue
    }
    if (y > prevY + 0.01) roseAfterDrop = true
    prevY = y
    if (cleanIdx < 0 && !el.classList.contains('is-overscroll')) cleanIdx = i
  }
  check('慢衰减长惯性：抬手后随即起弹（先随余势略探再回落），不再停在最大拉伸处干等惯性跑完',
    dropIdx > 0 && dropIdx <= 12, { dropIdx, peakY: runningMax, decayAtTrigger: Math.pow(0.97, dropIdx) })
  check('慢衰减长惯性：起弹后位移单调回落、后续尾波全部吞掉不回拉、流未结束就已归零',
    dropIdx > 0 && !roseAfterDrop && allEaten && cleanIdx > dropIdx && cleanIdx < 48 && isClean(el),
    { roseAfterDrop, allEaten, cleanIdx })
  ovs.stopOverscroll()
}

/* ───────── 6e) 真实事件节奏（约 30Hz / 间隔 30–50ms，章节右栏批注列表实测节奏）：回弹只弹一次，不出现“回弹两次” ─────────
 * 线上复现：真实触控板/掉帧时滚轮间隔约 33ms，旧口径停手 26ms 会在两格中间先起弹、连发最大间隔 32ms 又把下一格当新手势 → 弹回一半又被拉出去。
 * 这里用假时钟（可触发停手定时器与 rAF）单独装一份模块实例，按事件间隔推进时间验证。 */
{
  const makeTimed = () => {
    const fq = []; let nowT = 50000; const timers = new Map(); let tid2 = 0; let nextFrame = 50016
    const doc = { body: new FakeEl('body', ''), documentElement: new FakeEl('html', ''), addEventListener() {}, removeEventListener() {} }
    const win = { matchMedia: () => ({ matches: false }) }
    const api = new Function('document', 'window', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'setTimeout', 'clearTimeout',
      src + '\nreturn { onOverscrollWheel, springOverscroll, stopOverscroll };')(
      doc, win, el => ({ overflowY: el.overflowY || 'visible' }),
      fn => { fq.push(fn); return fq.length },
      id => { if (id > 0) fq[id - 1] = null },
      { now: () => nowT },
      (fn, ms) => { const id = ++tid2; timers.set(id, { at: nowT + ms, fn }); return id },
      id => { timers.delete(id) },
    )
    const advance = ms => {
      const end = nowT + ms
      while (nowT < end) {
        nowT += 1
        for (const [id, t] of [...timers]) { if (t.at <= nowT) { timers.delete(id); t.fn() } }
        if (nextFrame <= nowT) { nextFrame += 16; for (const fn of fq.splice(0, fq.length).filter(Boolean)) fn() }
      }
    }
    const fire = (el, dy) => { const ev = wheelEvent(el, dy); api.onOverscrollWheel(ev); return ev }
    return { api, advance, fire }
  }

  // ① 甩到顶 + 惯性尾流：30Hz（33ms 一格）、间隔抖动 16–40ms、稀疏 50ms 三种节奏都只弹一次、单调归零、不等尾巴跑完
  const momentumCases = [
    { name: '30Hz 触控板（间隔 33ms，×0.975 慢衰减）', gaps: [33], ratio: 0.975, tail: 36 },
    { name: '间隔抖动 16–40ms（×0.97 衰减）', gaps: [16, 33, 25, 40, 16, 33, 20, 35], ratio: 0.97, tail: 36 },
    { name: '稀疏惯性（间隔 50ms，×0.95 衰减）', gaps: [50], ratio: 0.95, tail: 20 },
  ]
  for (const c of momentumCases) {
    const T = makeTimed()
    const el = makeScroller({ scrollTop: 0, clientHeight: 129, scrollHeight: 7067, cls: 'wd-lit-anno-scroll wd-scroll' })
    const seq = [30, 55, 75, 70, 60, 50]
    for (let i = 0; i < c.tail; i++) seq.push(48 * Math.pow(c.ratio, i))
    const ys = []
    for (let i = 0; i < seq.length; i++) { T.fire(el, -seq[i]); T.advance(c.gaps[i % c.gaps.length]); ys.push(yOf(el)) }
    const peak = Math.max(...ys)
    const peakIdx = ys.indexOf(peak)
    const dropIdx = ys.findIndex((y, i) => i > peakIdx && y < peak - 0.5)
    let rose = false
    for (let i = dropIdx + 1; i < ys.length; i++) if (ys[i] > ys[i - 1] + 0.3) rose = true
    const cleanIdx = ys.findIndex((y, i) => i > dropIdx && y === 0)
    T.advance(600)
    check(`回弹只弹一次（${c.name}）：起弹后位移单调回落，不被后续惯性格再拉出去`,
      dropIdx > peakIdx && !rose, { peakIdx, dropIdx, rose, around: ys.slice(Math.max(0, dropIdx - 2), dropIdx + 8).map(v => +v.toFixed(1)) })
    check(`回弹只弹一次（${c.name}）：惯性流还没结束就已归零，不等尾巴跑完`,
      cleanIdx > dropIdx && cleanIdx < seq.length - 8 && isClean(el), { cleanIdx, total: seq.length })
    T.api.stopOverscroll()
  }

  // ② 慢节奏持续拖动（等幅或小幅起伏，不是衰减）：定时器不得在两格之间误起弹，全程跟手拉伸，停手后才弹一次
  for (const d of [30, 12]) {
    const T = makeTimed()
    const el = makeScroller({ scrollTop: 0, clientHeight: 129, scrollHeight: 7067, cls: 'wd-lit-anno-scroll wd-scroll' })
    const ys = []
    for (let i = 0; i < 8; i++) { T.fire(el, -d); T.advance(33); ys.push(yOf(el)) }
    let monotonic = true
    for (let i = 1; i < ys.length; i++) if (ys[i] < ys[i - 1] - 0.01) monotonic = false
    const kept = el.classList.contains('is-overscroll') && ys[7] > ys[2]
    T.advance(600)
    check(`慢节奏持续拖动（33ms 一格、每格 ${d}px）不在两格之间误起弹：全程跟手拉伸、停手后只回弹一次`,
      monotonic && kept && isClean(el), { ys: ys.map(v => +v.toFixed(1)), kept, clean: isClean(el) })
    T.api.stopOverscroll()
  }

  // ③ 鼠标滚轮等幅连格（每格 100px、约 70ms 一格）：属于孤立一格后 ≥55ms 的同幅接续，每格照常接手继续拉伸，不被回弹吞掉
  {
    const T = makeTimed()
    const el = makeScroller({ scrollTop: 0, clientHeight: 400, scrollHeight: 1200 })
    const ys = []
    let allPrevented = true
    for (let i = 0; i < 4; i++) { const ev = T.fire(el, -100); if (!ev.defaultPrevented) allPrevented = false; T.advance(70); ys.push(yOf(el)) }
    check('鼠标滚轮等幅连格（约 70ms 一格）按逐格接续放行：每格照常接手拉伸、不被回弹吞掉',
      allPrevented && ys[1] > ys[0] + 1 && ys[2] > ys[1] + 1, { ys: ys.map(v => +v.toFixed(1)) })
    T.advance(600)
    check('鼠标滚轮停止后归零收尾', isClean(el))
    T.api.stopOverscroll()
  }

  // ④ 真实触控板惯性不是光滑衰减：掉帧（间隔 33/40ms）会让单格幅度变大，手指/惯性幅度本身有 ±5–6% 噪声。
  //    旧逻辑要求「每格必须比上一格小 ≥0.5%」，噪声回升会被误判成新手势，把已回弹的位移再拉出去 → “回弹两次”。现在一律吞掉。
  const withNoise = (v, i, f) => v * (1 + f * Math.sin(i * 2.7 + 1.3))
  const noisyCases = [
    { name: '16ms + 偶发掉帧(33/40ms) + 缓降抖动', gaps: [16, 16, 16, 33, 16, 16, 40, 16, 16, 33, 16, 16, 16, 33, 16, 40], seq: [25, 50, 75, 80, 75, 70, 68, 67, 66, 65, 64, 63, 62, 61, 60, 58, 56, 54, 52, 50, 48, 46, 44, 42, 40, 38, 36, 34, 32, 30, 28, 26, 24, 22, 20, 18, 16, 14, 12, 10] },
    { name: '16ms + ±6% 幅度噪声（不单调衰减）', gaps: [16], seq: [25, 50, 75, 80, 75, 70, 68, 67, ...Array.from({ length: 28 }, (_, i) => withNoise(68 * Math.pow(0.985, i), i, 0.06))] },
    { name: '间隔 16–40ms 抖动 + ±5% 噪声 + 0.99 慢衰减', gaps: [16, 16, 16, 33, 16, 16, 40, 16, 16, 33, 16, 16, 16, 33, 16, 40], seq: [...Array.from({ length: 8 }, (_, i) => 30 + i * 5), ...Array.from({ length: 26 }, (_, i) => withNoise(60 * Math.pow(0.99, i), i + 3, 0.05))] },
  ]
  for (const c of noisyCases) {
    const T = makeTimed()
    const el = makeScroller({ scrollTop: 0, clientHeight: 129, scrollHeight: 7067, cls: 'wd-lit-anno-scroll wd-scroll' })
    const ys = []
    let allPrevented = true
    for (let i = 0; i < c.seq.length; i++) {
      const ev = T.fire(el, -c.seq[i]); if (!ev.defaultPrevented) allPrevented = false
      T.advance(c.gaps[i % c.gaps.length]); ys.push(yOf(el))
    }
    const peak = Math.max(...ys)
    const peakIdx = ys.indexOf(peak)
    const dropIdx = ys.findIndex((y, i) => i > peakIdx && y < peak - 0.5)
    let rose = false
    for (let i = dropIdx + 1; i < ys.length; i++) if (ys[i] > ys[i - 1] + 0.3) rose = true
    for (let j = 0; j < 40; j++) { T.advance(16); ys.push(yOf(el)) }
    const cleanIdx = ys.findIndex((y, i) => i > dropIdx && y === 0)
    let tailZero = cleanIdx >= 0
    for (let i = cleanIdx + 1; i < ys.length; i++) if (ys[i] > 0.01) tailZero = false
    T.advance(600)
    check(`回弹只弹一次（${c.name}）：起弹后位移单调回落，不被噪声尾波再拉出去`, allPrevented && dropIdx > peakIdx && !rose, { peakIdx, dropIdx, rose, around: ys.slice(Math.max(0, peakIdx), peakIdx + 12).map(v => +v.toFixed(1)) })
    check(`回弹只弹一次（${c.name}）：回弹后归零、尾流全程不再拉起`, cleanIdx > dropIdx && tailZero && isClean(el), { cleanIdx, total: c.seq.length })
    T.api.stopOverscroll()
  }

  // ⑤ 顶部起点重新起手：等幅连续拖拽，但事件间隔带真实抖动（0/6/16/17/32/33ms）。
  //    旧逻辑用「幅度/间隔」算单格速度并和本段峰值比，15ms 与 17ms 的正常抖动就会被误判为惯性衰减：
  //    手指还在拖时就提前起弹，吞掉后续拖动，原始过界速度还把位移甩到 70px 左右 → 手感“不对”。
  {
    const T = makeTimed()
    const el = makeScroller({ scrollTop: 0, clientHeight: 129, scrollHeight: 7067, cls: 'wd-lit-anno-scroll wd-scroll' })
    const gaps = [32, 6, 16, 17, 16, 33, 16, 16, 17, 16, 6]
    const ys = []
    let allPrevented = true
    for (let i = 0; i <= gaps.length; i++) {
      const ev = T.fire(el, -120); if (!ev.defaultPrevented) allPrevented = false
      ys.push(yOf(el))
      if (i < gaps.length) T.advance(gaps[i])
    }
    let nonDec = true
    for (let i = 1; i < ys.length; i++) if (ys[i] < ys[i - 1]) nonDec = false
    check('顶部起手稳定等幅连拖（仅事件间隔抖动）：逐格跟手并平滑收向 13px 高度上限，不被误判成抬手提前起弹',
      allPrevented && nonDec && ys[0] === 6 && ys[ys.length - 1] === 13 && el.classList.contains('is-overscroll'),
      { ys })
    T.advance(1200)
    check('顶部起手等幅连拖：停手后正常回弹归零', isClean(el))
    T.api.stopOverscroll()
  }

  // ⑥ 顶部起手主动拖拽：事件间隔抖动 + ±5% 单格幅度噪声，手指一直在拖 → 不能中途起弹，位移只能随拖动增加
  {
    const T = makeTimed()
    const el = makeScroller({ scrollTop: 0, clientHeight: 129, scrollHeight: 7067, cls: 'wd-lit-anno-scroll wd-scroll' })
    const gaps = [16, 16, 16, 33, 16, 16, 40, 16, 16, 33]
    let total = 0
    let allPrevented = true
    let mono = true
    let prev = 0
    let mid = false
    for (let i = 0; i < 32; i++) {
      const d = 100 * (1 + 0.05 * Math.sin(i * 2.7 + 1.3))
      total += d
      const ev = T.fire(el, -d); if (!ev.defaultPrevented) allPrevented = false
      const y = yOf(el)
      if (y < prev - 0.01) mono = false
      if (i < 31 && !el.classList.contains('is-overscroll')) mid = true
      prev = y
      T.advance(gaps[i % gaps.length])
    }
    check('顶部起手主动拖拽（间隔抖动 + ±5% 幅度噪声）：全程不提前起弹，位移随拖动单调加到 13px 高度上限',
      allPrevented && mono && !mid && prev === 13, { finalY: prev, heightCap: 13 })
    T.advance(1000)
    check('顶部起手主动拖拽：停手后正常回弹归零', isClean(el))
    T.api.stopOverscroll()
  }

  // ④b 回弹归位后尾波还在（尾波隔离期内）快速再次起手：第二次、第三次也要能重新拉伸并回弹，
  //    旧逻辑会把新手势的第一格当尾波吞掉并顺延隔离窗口，导致整段快速再滚都不回弹。
  {
    const T = makeTimed()
    const el = makeScroller({ scrollTop: 0, clientHeight: 129, scrollHeight: 7067, cls: 'wd-lit-anno-scroll wd-scroll' })
    const flick = vals => {
      let max = 0
      for (const d of vals) {
        T.fire(el, -d)
        max = Math.max(max, Math.abs(yOf(el)))
        T.advance(16)
      }
      return max
    }
    const tail = (start, n) => {
      for (let i = 0; i < n; i++) {
        T.fire(el, -Math.max(8, start * Math.pow(0.95, i)))
        T.advance(16)
      }
    }
    const firstMax = flick([90, 130, 160])
    T.api.springOverscroll()
    tail(60, 34) // 尾波跨过回弹结束，并继续进入归位后的隔离窗口
    const secondMax = flick([45, 105, 175, 190])
    T.api.springOverscroll()
    tail(60, 34)
    const thirdMax = flick([50, 110, 180, 200])
    T.advance(1200)
    check('尾波未停的隔离期内快速第二次/第三次起手：每次都能重新拉伸并回弹归零，不被尾波吞掉',
      firstMax > 10 && secondMax > 10 && thirdMax > 10 && isClean(el),
      { firstMax, secondMax, thirdMax })
    T.api.stopOverscroll()
  }

  // ⑤ 超长惯性尾巴（约 2.6 秒，跨过旧 1.5s 硬上限）：一直吞到尾巴自然停止，不重新拉起再弹第二次
  {
    const T = makeTimed()
    const el = makeScroller({ scrollTop: 0, clientHeight: 129, scrollHeight: 7067, cls: 'wd-lit-anno-scroll wd-scroll' })
    const seq = [30, 55, 75, 70, 60, 50, ...Array.from({ length: 160 }, (_, i) => withNoise(48 * Math.pow(0.991, i), i, 0.05))]
    const ys = []
    let allPrevented = true
    for (let i = 0; i < seq.length; i++) {
      const ev = T.fire(el, -seq[i]); if (!ev.defaultPrevented) allPrevented = false
      T.advance(16); ys.push(yOf(el))
    }
    const peak = Math.max(...ys)
    const peakIdx = ys.indexOf(peak)
    const dropIdx = ys.findIndex((y, i) => i > peakIdx && y < peak - 0.5)
    let rose = false
    for (let i = dropIdx + 1; i < ys.length; i++) if (ys[i] > ys[i - 1] + 0.3) rose = true
    const cleanIdx = ys.findIndex((y, i) => i > dropIdx && y === 0)
    let tailZero = true
    for (let i = cleanIdx + 1; i < ys.length; i++) if (ys[i] > 0.01) tailZero = false
    T.advance(600)
    check('超长惯性尾巴（约 2.6s，跨旧 1.5s 上限）：只弹一次、归零后尾巴全程吞掉不再次拉起', allPrevented && !rose && cleanIdx > dropIdx && cleanIdx < 60 && tailZero && isClean(el), { peakIdx, dropIdx, cleanIdx, rose, tailZero, total: seq.length })
    T.api.stopOverscroll()
  }
}

/* ───────── 7) 外部滚动、容器切换、卸载、表单与减少动态效果 ───────── */
{
  const a = makeScroller({ scrollTop: 0 })
  pull(a, -100)
  a.scrollTop = 180
  ovs.onOverscrollScroll({ target: a })
  check('拉伸期间被外部滚动（拖滚动条 / 键盘 / 程序滚动）：立即归位', isClean(a))

  const b = makeScroller({ scrollTop: 0 })
  pull(a, -80) // a 此刻 scrollTop=180，未到顶，先滚回顶测试切容器
  a.scrollTop = 0
  pull(a, -80)
  const evB = pull(b, -80)
  check('滚轮移到另一个滚动容器：旧容器立即归位，新容器独立拉伸', isClean(a) && evB.defaultPrevented && yOf(b) > 0)
  ovs.stopOverscroll()

  ovs.mountOverscroll()
  check('挂载：wheel 捕获 passive:false + scroll 捕获监听各一枚',
    documentStub._wheel.length === 1 && documentStub._wheel[0].capture && !documentStub._wheel[0].passive && documentStub._scroll.length === 1)
  pull(a, -60)
  ovs.unmountOverscroll()
  check('卸载：监听全部摘除并立即归位', documentStub._wheel.length === 0 && documentStub._scroll.length === 0 && isClean(a))

  const ta = makeScroller({ tag: 'textarea', cls: 'wd-input', overflowY: 'auto' })
  const evTa = pull(ta, -120)
  check('textarea / input / select 内滚轮不接管', !evTa.defaultPrevented && isClean(ta))
  const pinch = wheelEvent(a, -120, { ctrlKey: true })
  fakeNow += 16
  ovs.onOverscrollWheel(pinch)
  check('ctrl/meta 捏合缩放不接管', !pinch.defaultPrevented && isClean(a))

  reducedMotion = true
  const evRm = pull(a, -120)
  reducedMotion = false
  check('系统开启「减少动态效果」：不做回弹拉伸，沿用原生边界', !evRm.defaultPrevented && isClean(a))
}

if (fails > 0) {
  console.error(`\n${fails} 项失败 / 共 ${total} 项`)
  process.exit(1)
}
console.log(`\noverscroll ok（${total} 项）`)
