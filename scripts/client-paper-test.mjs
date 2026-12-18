// 回归测试（纯 Node，无需浏览器）：第 18 章「合一」后的纸面纯逻辑——
//   块级切分（可逆、列表 / 引用 / 代码块不被拆开）、位置投影（第 i 条计划对第 i 个正文块，不落盘）、
//   计划条目的增删改与材料引用、纸面渲染结构（整章一个连续编辑面 + 上方一条可折叠的「本章计划」，
//   没有「写作 / 规划」模式切换）、锚点机制已整体删除（旧数据带 anchors 也能正常打开）、纸面宽度下限恒定。
//
// 运行：node scripts/client-paper-test.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { sharedSources } from './shared-source.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = f => fs.readFileSync(path.join(root, 'src', 'client', f), 'utf8')

const src = 'var rootEl = null;\n' + sharedSources(root).join('\n') + '\n' + read('01-constants.js') + '\n' + read('02-dom.js') + '\n' + read('19h-storyboard.js') + '\n' + read('19l-paper-mirror.js') + '\n' + read('19q-paper-flow.js') + '\n' + read('19i-pane-resize.js') + `
  return {
    parseDraftBlocks, paperProjection, planBarOpen, setPlanBarOpen, activePlanItem, draftParagraphs,
    addStoryboardCard, removeStoryboardCard, moveStoryboardCard, toggleStoryboardDone,
    addCardEvidence, removeCardEvidence, storyboardCardRefs, claimFromParagraph, setCardRole,
    renderPaperFlow, updatePaperHint, buildPaperMirror, extractClaimFromBlock, addPlanItemFromBlock,
    paperFloor, solveWidthBudget,
    paper: () => currentPaper, setPaper: p => { currentPaper = p },
  }
`

let fails = 0
let total = 0
function check(name, cond, detail) {
  total++
  if (cond) { console.log('ok   ' + name); return }
  fails++
  console.error('FAIL ' + name + (detail !== undefined ? '\n     got: ' + JSON.stringify(detail) : ''))
}

const ch = (id, extra = {}) => ({ id, title: id, draft: '', requirement: '', targetWords: 0, noteIds: [], fileIds: [], refKeys: [], storyboard: [], children: [], ...extra })
const S = {
  data: { outline: [], notes: [{ id: 'n1', title: '测试笔记', kind: 'local' }], files: [{ id: 'f1', name: '资料.pdf' }], refs: [] },
  ui: { selectedChapterId: '', planBarOpen: true, outlineWidth: 260, rightWidth: 320, focusMode: false, leftOpen: true, rightOpen: true, dockNote: null },
  transient: { caret: null, sel: null },
}
const calls = { saves: 0, refreshes: 0, toasts: [], regions: [] }
/* 最小假 DOM：只够 h() / renderPaperFlow 把节点树搭出来做结构断言 */
class El {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase()
    this.nodeType = 1
    this.children = []
    this.parentElement = null
    this.className = ''
    this.style = {}
    this.dataset = {}
    this.attributes = {}
    this._l = {}
    this.value = ''
    this.scrollHeight = 100
    this.scrollTop = 0
    this.clientHeight = 400
    this.classList = {
      add: (...c) => { this.className = [...new Set([...this.className.split(/\s+/).filter(Boolean), ...c])].join(' ') },
      remove: (...c) => { this.className = this.className.split(/\s+/).filter(x => x && !c.includes(x)).join(' ') },
      contains: x => this.className.split(/\s+/).includes(x),
      toggle() { return false },
    }
  }
  setAttribute(k, v) { this.attributes[k] = String(v) }
  getAttribute(k) { return k in this.attributes ? this.attributes[k] : null }
  appendChild(c) { if (c) { c.parentElement = this; this.children.push(c) } return c }
  addEventListener(t, f) { (this._l[t] = this._l[t] || []).push(f) }
  removeEventListener() {}
  querySelector() { return null }
  querySelectorAll() { return [] }
  get innerHTML() { return '' }
  set innerHTML(_v) { this.children = [] }
  get textContent() { return this.children.map(c => c.textContent || '').join('') }
  set textContent(v) { this.children = [{ nodeType: 3, textContent: String(v), parentElement: this }] }
}
const document = {
  createElement: t => new El(t),
  createTextNode: t => ({ nodeType: 3, textContent: String(t), parentElement: null }),
  activeElement: null,
}
function walk(el, out = []) {
  for (const c of el.children || []) { if (c.nodeType === 1) { out.push(c); walk(c, out) } }
  return out
}
const hasClass = (el, c) => String(el.className || '').split(/\s+/).includes(c)
const byClass = (root, c) => walk(root).filter(e => hasClass(e, c))
const textOf = el => {
  if (!el) return ''
  if (el.nodeType === 3) return el.textContent || ''
  return (el.children || []).map(textOf).join('')
}

const api = new Function(
  'S', 'refreshRegion', 'refreshChapterView', 'scheduleSave', 'toast', 'saveUiPrefs', 'render', 'document', 'disposed',
  'refreshDraftMeta', 'updateReviseBtn', 'updateCitePicker', 'citePickerKey', 'blurCitePicker',
  'openMenu', 'openNotePeek', 'openFileModal',
  src,
)(
  S,
  r => { calls.refreshes++; calls.regions.push(r) },
  () => { calls.refreshes++ },
  () => { calls.saves++ },
  m => calls.toasts.push(m),
  () => {},
  () => {},
  document,
  false,
  () => {}, () => {}, () => {}, () => false, () => {},
  () => {}, () => {}, () => {},
)

/* ── 1. 块级切分（与第 16 章一致：块只用于位置投影与「替换这一段」，不用于拆编辑面） ── */
const text = [
  '第一段第一行',
  '第一段第二行',
  '',
  '- 列表一',
  '- 列表二',
  '  续行',
  '',
  '> 引用一',
  '> 引用二',
  '',
  '## 小标题',
  '',
  '```js',
  'const a = 1',
  '',
  'const b = 2',
  '```',
  '',
  '最后一段。',
  '',
].join('\n')
const blocks = api.parseDraftBlocks(text)
check('块级切分：普通段 / 列表 / 引用 / 标题 / 代码块 / 普通段 共 6 块', blocks.length === 6, blocks.map(b => b.kind))
check('块类型顺序正确', blocks.map(b => b.kind).join(',') === 'para,list,quote,heading,code,para', blocks.map(b => b.kind))
check('普通段：连续非空行算一块', blocks[0].text === '第一段第一行\n第一段第二行', blocks[0].text)
check('列表整体算一块（不按行拆）', blocks[1].text === '- 列表一\n- 列表二\n  续行', blocks[1].text)
check('引用块连续 > 行算一块', blocks[2].text === '> 引用一\n> 引用二', blocks[2].text)
check('标题行单独成块', blocks[3].text === '## 小标题', blocks[3].text)
check('代码块整体算一块（内部空行不切）', blocks[4].text.startsWith('```js') && blocks[4].text.endsWith('```') && blocks[4].text.includes('const b = 2'), blocks[4].text)
check('末尾段落', blocks[5].text === '最后一段。', blocks[5].text)

let sorted = true
for (let i = 1; i < blocks.length; i++) if (blocks[i].start < blocks[i - 1].end) sorted = false
check('块按位置排序且不重叠', sorted, blocks.map(b => [b.start, b.end]))
check('每块 text 等于 draft 的精确切片', blocks.every(b => text.slice(b.start, b.end) === b.text))
let rebuilt = ''
let cursor = 0
let gapsClean = true
for (const b of blocks) {
  const gap = text.slice(cursor, b.start)
  if (gap.trim()) gapsClean = false
  rebuilt += gap + b.text
  cursor = b.end
}
rebuilt += text.slice(cursor)
check('块之间只有空白（没有内容被漏掉）', gapsClean)
check('切分可逆：按位置放回后与原文逐字一致', rebuilt === text)

const roundTrip = api.parseDraftBlocks(blocks.map(b => b.text).join('\n\n'))
check('round-trip：块文本用空行拼回去再切，块数与类型一致', roundTrip.length === blocks.length && roundTrip.every((b, i) => b.kind === blocks[i].kind && b.text === blocks[i].text))

check('空正文：0 块', api.parseDraftBlocks('').length === 0)
const crlf = api.parseDraftBlocks('a\r\nb\r\n\r\nc')
check('CRLF 换行也能切出 2 块', crlf.length === 2 && crlf[0].text === 'a\r\nb' && crlf[1].text === 'c', crlf)

/* ── 2. 位置投影：第 i 条计划对第 i 个正文块，渲染时算、不落盘 ── */
{
  const c = ch('p1', { draft: '甲段。\n\n乙段。\n\n丙段。' })
  c.storyboard = [{ id: 'sb1', claim: '甲' }, { id: 'sb2', claim: '乙' }]
  const proj = api.paperProjection(c)
  check('投影行数 = max(正文块数, 计划条数)', proj.rows.length === 3, proj.rows.length)
  check('第 1、2 条各有对应的正文块', proj.rows[0].item.id === 'sb1' && proj.rows[0].block.text === '甲段。' && proj.rows[1].item.id === 'sb2' && proj.rows[1].block.text === '乙段。')
  check('多出来的正文块：没有计划条目（row.block 有、row.item 为 null）', proj.rows[2].block.text === '丙段。' && proj.rows[2].item === null)
  check('投影不改数据：storyboard 里没有被写入任何对应关系字段', c.storyboard.every(x => !('anchors' in x) && !('anchor' in x)))

  const c2 = ch('p2', { draft: '只有一段。' })
  c2.storyboard = [{ id: 'a', claim: '一' }, { id: 'b', claim: '二' }, { id: 'c', claim: '三' }]
  const p2 = api.paperProjection(c2)
  check('多出来的计划条目：没有正文块（row.item 有、row.block 为 null）', p2.rows.length === 3 && p2.rows[1].item.id === 'b' && p2.rows[1].block === null && p2.rows[2].block === null)

  // 旧数据：带 anchors 的条目照样按位置投影，anchors 被忽略
  const c3 = ch('p3', { draft: '甲段。\n\n乙段。' })
  c3.storyboard = [{ id: 'x', claim: '甲', anchors: [{ index: 1, lead: '乙段' }] }]
  const p3 = api.paperProjection(c3)
  check('旧数据（带 anchors）仍按位置投影：第 1 条对第 1 段，anchors 不参与', p3.rows[0].item.id === 'x' && p3.rows[0].block.text === '甲段。')
}

/* ── 3. 锚点机制已整体删除（阶段 1） ── */
{
  const gone = ['resolveAnchor', 'makeAnchor', 'ensureCardAnchors', 'cardAnchors', 'cardAnchorSummary', 'autoBindCards', 'scheduleAutoBind', 'bindCardToCaret', 'focusDraftParagraph', 'paragraphCardMap', 'renderGutterDot', 'openGutterMenu', 'applyBlockValue', 'growBlockEditor', 'syncBlockMirror', 'setPaperDepth', 'paperDepth', 'expandPaperUnit', 'collapsePaperUnit', 'setPaperOverride', 'buildPaperUnits', 'paperUnitDepth', 'activeParagraphCard']
  const left = gone.filter(n => typeof api[n] !== 'undefined')
  check('锚点 / 三级折叠相关的函数已全部删除', left.length === 0, left)
  const srcAll = ['19h-storyboard.js', '19l-paper-mirror.js', '19q-paper-flow.js'].map(read).join('\n')
  check('这三个模块里不再出现 anchors / 自动对应 的实现', !/resolveAnchor|makeAnchor|autoBind|paragraphCardMap|bindCardToCaret|scheduleAutoBind/.test(srcAll))
}

/* ── 4. 计划条目：增删改与材料引用 ── */
{
  const c = ch('p4', { draft: '甲段开头，讲主张。\n\n乙段是理由。' })
  S.data.outline = [c]
  const first = api.addStoryboardCard('p4', { claim: '主张' })
  const second = api.addStoryboardCard('p4', { claim: '理由' })
  check('新增条目追加到末尾、写入并保存', c.storyboard.length === 2 && c.storyboard[1].id === second.id && calls.saves > 0)
  check('新条目不写任何锚点字段', !('anchors' in first) && !('anchor' in first))
  const mid = api.addStoryboardCard('p4', { at: 1, claim: '插在中间' })
  check('可以在指定位置插入（后面的条目顺延）', c.storyboard.map(x => x.id).join(',') === [first.id, mid.id, second.id].join(','))
  api.moveStoryboardCard('p4', mid.id, -1)
  check('上移一条', c.storyboard[0].id === mid.id)
  api.moveStoryboardCard('p4', mid.id, -1)
  check('已在首位时上移不动', c.storyboard[0].id === mid.id)
  api.toggleStoryboardDone('p4', first.id)
  check('标记已写', c.storyboard.find(x => x.id === first.id).done === true)
  api.toggleStoryboardDone('p4', first.id)
  check('取消已写', !c.storyboard.find(x => x.id === first.id).done)
  api.setCardRole('p4', first.id, 'reason')
  check('设置角色', c.storyboard.find(x => x.id === first.id).role === 'reason')
  api.setCardRole('p4', first.id, 'nonsense')
  check('非法角色落到 other', c.storyboard.find(x => x.id === first.id).role === 'other')

  c.noteIds = ['n1']
  api.addCardEvidence('p4', first.id, 'note', 'n1')
  check('挂材料：写进 evidence', c.storyboard.find(x => x.id === first.id).evidence.length === 1)
  api.addCardEvidence('p4', first.id, 'note', 'n1')
  check('同一材料不重复挂', c.storyboard.find(x => x.id === first.id).evidence.length === 1)
  check('材料引用可反查（用于「已用在第几条」）：此时该条排在第 2 位', api.storyboardCardRefs(c, 'note', 'n1').join(',') === '2')
  api.removeCardEvidence('p4', first.id, 'note', 'n1')
  check('移出材料', c.storyboard.find(x => x.id === first.id).evidence.length === 0)
  check('材料变更只刷新材料栏（规划态才重绘中栏）', calls.regions.includes('materials'))

  api.removeStoryboardCard('p4', mid.id)
  check('删除条目：只删计划，正文不动', c.storyboard.length === 2 && c.draft === '甲段开头，讲主张。\n\n乙段是理由。')

  check('从正文提炼主旨：取首句、去掉句末标点', api.claimFromParagraph('甲段开头，讲主张。这里还有第二句。') === '甲段开头，讲主张')
  check('提炼主旨有长度上限', api.claimFromParagraph('一'.repeat(80)).length <= 45)
  api.extractClaimFromBlock(c, 1)
  check('用正文首句作主旨：第 2 条的主旨来自第 2 段', c.storyboard[1].claim === '乙段是理由')
}

/* ── 5. 光标所在段 → 计划条目（右栏「当前段的材料」） ── */
{
  const c = ch('p5', { draft: '甲段开头，讲主张。\n\n乙段是理由。\n\n丙段是补充。' })
  c.storyboard = [{ id: 'sb1', claim: '甲' }, { id: 'sb2', claim: '乙' }]
  S.data.outline = [c]
  const bs = api.parseDraftBlocks(c.draft)
  S.transient.caret = { chapterId: 'p5', start: bs[1].start + 2, end: bs[1].start + 2 }
  let r = api.activePlanItem(c)
  check('光标在第 2 段：按位置投影到第 2 条', r && r.item && r.item.id === 'sb2' && r.i === 1 && r.idx === 1, r && r.item && r.item.id)
  S.transient.caret = { chapterId: 'p5', start: bs[2].start + 1, end: bs[2].start + 1 }
  r = api.activePlanItem(c)
  check('光标在第 3 段（不在计划里）：返回无条目 + 段号', r && r.item === null && r.i === -1 && r.idx === 2, r)
  S.transient.caret = null
  check('没有光标：返回 null', api.activePlanItem(c) === null)
  const empty = ch('p6')
  check('没有正文：返回 null', api.activePlanItem(empty) === null)
}

/* ── 6. 纸面宽度下限恒定 + 预算求解 ── */
{
  S.ui.selectedChapterId = 'p5'
  check('纸面下限恒为 480（计划条展开）', api.paperFloor() === 480)
  S.ui.planBarOpen = false
  check('纸面下限恒为 480（计划条折叠）', api.paperFloor() === 480)
  S.ui.planBarOpen = true
  const s1 = api.solveWidthBudget(1200, true, true)
  check('1200px：原样放得下，两侧栏用偏好宽度', s1.left === true && s1.right === true && s1.fitL === 0 && s1.fitR === 0, s1)
  const s2 = api.solveWidthBudget(1000, true, true)
  check('1000px：只压窄材料栏到 232', s2.left === true && s2.right === true && s2.fitL === 0 && s2.fitR === 232, s2)
  const s2b = api.solveWidthBudget(960, true, true)
  check('960px：两侧栏同时压窄（大纲 222、材料 230）放下', s2b.left === true && s2b.right === true && s2b.fitL === 222 && s2b.fitR === 230, s2b)
  const s2d = api.solveWidthBudget(920, true, true)
  check('920px：两栏压到自动下限仍差 8，收材料栏保留大纲', s2d.left === true && s2d.right === false && s2d.fitL === 0, s2d)
  const s2c = api.solveWidthBudget(740, true, true)
  check('740px：收材料栏后仍差一点，压窄大纲到 232 保留左栏', s2c.left === true && s2c.right === false && s2c.fitL === 232, s2c)
  const s3 = api.solveWidthBudget(700, true, true)
  check('700px：压窄也不够，逐级让位到最后两侧栏都收（纸面 672 ≥ 480）', s3.left === false && s3.right === false, s3)
}

/* ── 7. 镜像层：引用胶囊 + 段落高亮锚点，文本与正文逐字一致 ── */
{
  const draft = '第一段有引用[[cite:zhang2020]]。\n\n第二段没有引用。\n\n第三段[[cite:a, b]]。'
  const mirror = new El('div')
  api.buildPaperMirror(mirror, draft)
  check('镜像层：每块一个 .wd-bd-para 锚点（用于高亮）', byClass(mirror, 'wd-bd-para').length === 3, byClass(mirror, 'wd-bd-para').length)
  check('镜像层：[[cite:KEY]] 渲染成胶囊', byClass(mirror, 'wd-bd-cite').length === 2 && byClass(mirror, 'wd-bd-cite')[0].textContent === '[[cite:zhang2020]]')
  check('镜像层：文本与正文逐字一致（只多一个末尾零宽字符）', textOf(mirror) === draft + '\u200b', JSON.stringify(textOf(mirror)))
  const empty = new El('div')
  api.buildPaperMirror(empty, '')
  check('空正文：镜像层为空', textOf(empty) === '\u200b')
}

/* ── 8. 渲染结构（假 DOM）：一个编辑面 + 一条计划条 ── */
{
  const rc = ch('r1', { draft: '甲段开头，主张。\n\n乙段理由。\n\n丙段补充。' })
  rc.storyboard = [
    { id: 'sb1', claim: '主张段', note: '先抛观点', role: 'claim', evidence: [{ kind: 'note', id: 'n1' }] },
    { id: 'sb2', claim: '还没写的一段' },
  ]
  S.ui.selectedChapterId = 'r1'
  S.ui.planBarOpen = true
  S.data.outline = [rc]
  S.transient.caret = null

  let tree = api.renderPaperFlow(rc)
  const tas = walk(tree).filter(e => e.tagName === 'TEXTAREA')
  check('纸面：整章只有一个 textarea（不是每段一个）', tas.length === 1, tas.length)
  check('纸面：textarea 预填整章正文，并带 data-focus-key（重绘后能还原光标）', tas[0].value === rc.draft && tas[0].getAttribute('data-focus-key') === 'draft')
  check('纸面：有镜像层（引用胶囊 / 段落高亮）', byClass(tree, 'wd-paper-mirror').length === 1)
  check('纸面：没有「写作 / 规划」模式开关', byClass(tree, 'wd-pf-seg').length === 0 && byClass(tree, 'wd-pf-segbtn').length === 0)
  check('工具条：只报规模（正文 3 段 / 计划 2 条），开关在计划条自己头上', textOf(byClass(tree, 'wd-pf-bar')[0]).includes('正文 3 段') && textOf(byClass(tree, 'wd-pf-bar')[0]).includes('计划 2 条') && byClass(tree, 'wd-pf-planbtn').length === 0)
  check('工具条：不再出现「第 i 条对第 i 段」这类开发者说明', !/第 i 条对第 i 段/.test(textOf(byClass(tree, 'wd-pf-bar')[0])))

  // 计划条展开：一行一条
  check('计划条（展开）：一行一条（2 条 → 2 行）', byClass(tree, 'wd-planbar-row').length === 2, byClass(tree, 'wd-planbar-row').length)
  const row0 = byClass(tree, 'wd-planbar-row')[0]
  const row1 = byClass(tree, 'wd-planbar-row')[1]
  check('计划条：第 1 条主旨 / 要点预填', byClass(row0, 'wd-planbar-claim')[0].value === '主张段' && byClass(row0, 'wd-planbar-note')[0].value === '先抛观点')
  check('计划条：第 1 条有正文 → 显示这一段字数（可点击跳过去）', byClass(row0, 'wd-planbar-state')[0].tagName === 'BUTTON' && /字$/.test(textOf(byClass(row0, 'wd-planbar-state')[0])))
  check('计划条：第 2 条落在第 2 段正文上（位置对应），状态是这一段的字数', hasClass(row1, 'pending') === false && /字$/.test(textOf(byClass(row1, 'wd-planbar-state')[0])))
  check('计划条：材料 chips 显示已挂的笔记', byClass(tree, 'wd-sb-evchip').length === 1)
  check('计划条：没有手工「已写」开关（done 由正文派生）', byClass(tree, 'wd-sb-donebtn').length === 0)
  check('计划条：不再有逐段角色下拉', byClass(tree, 'wd-planbar-role').length === 0 && walk(tree).filter(e => e.tagName === 'SELECT').length === 0)
  check('同屏：正文编辑面与计划条同时在（排计划时看得见正文）', byClass(tree, 'wd-planbar').length === 1 && tas.length === 1)

  // 提示条：无光标 → 引导；第 1 段 → 第 1 条主旨；第 3 段 → 不在计划里
  const hint = byClass(tree, 'wd-pf-hint')[0]
  S.transient.caret = null
  api.updatePaperHint()
  check('提示条（无光标）：引导把光标放到正文里', textOf(hint).includes('把光标放到正文某一段里'))
  const bs = api.parseDraftBlocks(rc.draft)
  S.transient.caret = { chapterId: 'r1', start: bs[0].start + 2, end: bs[0].start + 2 }
  api.updatePaperHint()
  check('提示条（光标在第 1 段）：显示第 1 条的主旨与要点', textOf(hint).includes('主张段') && textOf(hint).includes('先抛观点') && textOf(hint).includes('第 1 段 / 共 3 段'))
  check('提示条不再放计划开关（开关就在上方的计划条头）', byClass(hint, 'wd-linkbtn').length === 0)
  S.transient.caret = { chapterId: 'r1', start: bs[2].start + 2, end: bs[2].start + 2 }
  api.updatePaperHint()
  check('提示条（光标在第 3 段）：提示还没排进计划，并给出补一条的入口', textOf(hint).includes('这一段还没排进计划') && textOf(hint).includes('用首句补一条计划'))
  check('提示条刷新不重建正文（textarea 仍是同一个节点）', walk(tree).filter(e => e.tagName === 'TEXTAREA').length === 1)
  S.transient.caret = null

  // 折叠：只剩一行头
  S.ui.planBarOpen = false
  tree = api.renderPaperFlow(rc)
  check('计划条（折叠）：没有行、只剩一行头，正文照旧', byClass(tree, 'wd-planbar-row').length === 0 && byClass(tree, 'wd-planbar-head').length === 1 && walk(tree).filter(e => e.tagName === 'TEXTAREA').length === 1)
  check('计划条（折叠）：头一行仍写着进度', textOf(byClass(tree, 'wd-planbar-sum')[0]).includes('2 条已写'))
  S.ui.planBarOpen = true

  // 条目多于正文块
  const more = ch('r5', { draft: '只有一段。' })
  more.storyboard = [{ id: 'm1', claim: '一' }, { id: 'm2', claim: '二' }]
  S.data.outline = [more]
  S.ui.selectedChapterId = 'r5'
  const t2 = api.renderPaperFlow(more)
  check('条目多于正文块：多出来的那条标「待写」', byClass(t2, 'wd-planbar-row').length === 2 && hasClass(byClass(t2, 'wd-planbar-row')[1], 'pending') && textOf(byClass(t2, 'wd-planbar-row')[1]).includes('待写'))
  S.data.outline = [rc]
  S.ui.selectedChapterId = 'r1'

  // 旧数据（带 anchors）：正常渲染 + 一行提醒
  const legacy = ch('r2', { draft: '甲段。\n\n乙段。' })
  legacy.storyboard = [{ id: 'old', claim: '旧条目', anchors: [{ index: 1, lead: '乙段' }], anchor: { index: 1, lead: '乙段' } }]
  S.data.outline = [legacy]
  S.ui.selectedChapterId = 'r2'
  tree = api.renderPaperFlow(legacy)
  check('旧数据（带 anchors）：正常渲染（一个编辑面 + 一条计划）', walk(tree).filter(e => e.tagName === 'TEXTAREA').length === 1 && byClass(tree, 'wd-planbar-row').length === 1)
  check('旧数据：计划条里有一行「旧版顺序请核对」', byClass(tree, 'wd-plan-review').length === 1)

  // 空章节：哪怕上次折叠过，也强制摊开（计划条就是这一章唯一的内容）
  const ec = ch('r3')
  S.data.outline = [ec]
  S.ui.selectedChapterId = 'r3'
  S.ui.planBarOpen = false
  tree = api.renderPaperFlow(ec)
  check('空章：折叠偏好不生效，计划条仍然摊开', byClass(tree, 'wd-planbar-head').length === 1 && byClass(tree, 'wd-planbar-empty').length === 1)
  check('空章：一个空的正文编辑面', walk(tree).filter(e => e.tagName === 'TEXTAREA' && hasClass(e, 'wd-draft')).length === 1)
  check('空章：引导语指向计划条', textOf(byClass(tree, 'wd-pf-hint')[0]).includes('先在上方计划条'))
  check('空章：计划条是空状态 + 加一条的入口', byClass(tree, 'wd-planbar-empty').length === 1 && textOf(tree).includes('再加一段'))
  check('空章：计划条空状态明确「不排也能写」', !/必须先|应该先/.test(textOf(byClass(tree, 'wd-planbar-empty')[0])))

  // 「提炼为计划条目」：插在同一位置，后面的条目顺延
  const pc = ch('r4', { draft: '甲段。\n\n乙段。' })
  pc.storyboard = [{ id: 'k1', claim: '甲' }]
  S.data.outline = [pc]
  S.ui.selectedChapterId = 'r4'
  api.addPlanItemFromBlock(pc, 1)
  check('提炼为计划条目：插在位置 1、主旨取该段首句', pc.storyboard.length === 2 && pc.storyboard[1].claim === '乙段')
}

if (fails) {
  console.error(`\n${fails} / ${total} 项失败`)
  process.exit(1)
}
console.log(`\nclient paper ok（${total} 项）`)
