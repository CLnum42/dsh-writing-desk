// 编辑器运行时 · 行内触发插入引用（[[ / @）的文档级验证：不依赖浏览器 DOM，用 ProseMirror 状态机 + 最小 DOM 桩。
import assert from 'node:assert'

const stubEl = () => ({
  style: {}, setAttribute() {}, appendChild() {}, remove() {}, addEventListener() {},
  classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
  getBoundingClientRect: () => ({}),
})
globalThis.window = globalThis.window || { addEventListener() {}, removeEventListener() {} }
globalThis.document = globalThis.document || {
  documentElement: stubEl(), body: stubEl(), createElement: () => stubEl(),
  addEventListener() {}, querySelector: () => null, querySelectorAll: () => [],
}

const rt = await import('../src/editor/index.js')
const pm = await import('prosemirror-state')
const { richSchema } = await import('../src/editor/schema.js')

let total = 0
let fails = 0
function check(name, cond, detail) {
  total++
  if (cond) { console.log('ok   ' + name); return }
  fails++
  console.error('FAIL ' + name + (detail !== undefined ? '\n     got: ' + JSON.stringify(detail) : ''))
}

/** 构造一个只有段落的文档 + 折叠到末尾的选区，返回可被运行时函数驱动的假 view。 */
function makeView(text, expectedKey) {
  const doc = richSchema.nodeFromJSON({
    type: 'doc', content: [{ type: 'paragraph', content: text ? [{ type: 'text', text }, ...(expectedKey ? [expectedKey] : [])] : [] }],
  })
  const state = pm.EditorState.create({ doc, schema: richSchema, selection: pm.TextSelection.create(doc, 1 + String(text || '').length) })
  const view = { state, dispatch(tr) { this.state = this.state.apply(tr) } }
  return view
}

/* 1) `[[查询` → 替换为 citation 节点，光标落到节点之后 */
{
  const view = makeView('见[[访谈')
  const res = rt.insertRichCitationAtRange(view, 2, 6, ['ITEM1'])
  const para = view.state.doc.firstChild
  check('[[：触发串被整体替换为结构化 citation 节点（前缀文字保留）',
    res === 'ITEM1' && para.childCount === 2 && para.child(0).text === '见'
      && para.child(1).type.name === 'citation' && para.child(1).attrs.key === 'ITEM1',
    view.state.doc.toJSON())
  check('[[：插入后光标停在引用节点之后', view.state.selection.from === 3 && view.state.selection.empty, { from: view.state.selection.from, to: view.state.selection.to })
}

/* 2) `@查询` 夹在句子中间 → 只替换触发串，前后文字都在 */
{
  const view = makeView('参见 @访 的论述')
  const res = rt.insertRichCitationAtRange(view, 4, 6, 'ITEM1')
  const para = view.state.doc.firstChild
  const texts = []
  para.forEach(n => texts.push(n.isText ? n.text : `<${n.type.name}:${n.attrs.key}>`))
  check('@：句中触发串替换为 citation，前后文字不丢', res === 'ITEM1' && texts.join('') === '参见 <citation:ITEM1> 的论述', texts)
}

/* 3) 已有 key 追加：多文献以「; 」连接 */
{
  const view = makeView('见[[cite:ITEM1, 访')
  const res = rt.insertRichCitationAtRange(view, 2, 17, ['ITEM1', 'ITEM2', 'ITEM1'])
  const node = view.state.doc.firstChild.child(1)
  check('多文献：去重后按「; 」连接写入 citation.attrs.key', res === 'ITEM1; ITEM2' && node.type.name === 'citation' && node.attrs.key === 'ITEM1; ITEM2', view.state.doc.toJSON())
}

/* 4) 没有选中文献 → 不改文档 */
{
  const view = makeView('见[[访')
  const before = JSON.stringify(view.state.doc.toJSON())
  const res = rt.insertRichCitationAtRange(view, 2, 5, [])
  check('空候选：不修改文档并返回空串', res === '' && JSON.stringify(view.state.doc.toJSON()) === before)
}

/* 5) appendRichCitationKey：在已有引用上追加 / 去重 */
{
  const view = makeView('见[[访谈')
  rt.insertRichCitationAtRange(view, 2, 6, ['ITEM1'])
  const pos = 2 // 引用节点位于「见」之后
  const r1 = rt.appendRichCitationKey(view, pos, 'ITEM2')
  const r2 = rt.appendRichCitationKey(view, pos, 'ITEM1')
  check('追加：appendRichCitationKey 合并多篇、重复返回 exists',
    r1 === 'added' && r2 === 'exists' && view.state.doc.firstChild.child(1).attrs.key === 'ITEM1; ITEM2',
    { r1, r2, doc: view.state.doc.toJSON() })
}

/* 6) schema 解析：普通 <b> 必须识别为粗体，仅内联 font-weight 明确为 normal/400 时才跳过 */
{
  const bRule = richSchema.marks.strong.spec.parseDOM.find(r => r.tag === 'b')
  const fakeB = fw => ({ style: { fontWeight: fw } })
  check('<b> 无内联样式解析为粗体', bRule.getAttrs(fakeB('')) !== false)
  check('<b style="font-weight:bold"> 解析为粗体', bRule.getAttrs(fakeB('bold')) !== false)
  check('<b style="font-weight:normal"> 不解析为粗体', bRule.getAttrs(fakeB('normal')) === false)
  check('<b style="font-weight:400"> 不解析为粗体', bRule.getAttrs(fakeB('400')) === false)
}

/* 7) 富文本选区 → Markdown 区间：重复词、加粗 / 引用原子、跨段、非法整篇匹配 */
{
  const { locateRichSelectionInMarkdown } = await import('../src/shared/rich-selection.js')
  const { markdownToRichDoc } = await import('../src/shared/rich-text.js')
  const mdDup = '研究很重要。研究改变世界。'
  const dup = locateRichSelectionInMarkdown(mdDup, '研究很重要。', '研究', mdDup)
  check('选区映射：重复词按选区前文定位到第二处', !!dup && dup.start === 6 && dup.quote === '研究', dup)

  const mdInline = '第一段 **加粗** 文本 [[cite:K1]] 结尾。'
  const doc = richSchema.nodeFromJSON(markdownToRichDoc(mdInline))
  const fullPlain = doc.textBetween(0, doc.content.size, '\n')
  const boldPlain = '加粗'
  const beforeBold = fullPlain.slice(0, fullPlain.indexOf(boldPlain))
  const bold = locateRichSelectionInMarkdown(mdInline, beforeBold, boldPlain, fullPlain)
  check('选区映射：选中加粗文字时原文区间包含 ** 标记', !!bold && bold.quote === '**加粗**', bold)

  const acrossPlain = '文本  结尾。'
  const beforeAcross = fullPlain.slice(0, fullPlain.indexOf(acrossPlain))
  const across = locateRichSelectionInMarkdown(mdInline, beforeAcross, acrossPlain, fullPlain)
  check('选区映射：跨过 citation 原子的选区自动包含 [[cite:]] 原文', !!across && across.quote === '文本 [[cite:K1]] 结尾。', across)

  const mdPara = '第一段\n\n第二段 **重点** 内容'
  const docPara = richSchema.nodeFromJSON(markdownToRichDoc(mdPara))
  const plainPara = docPara.textBetween(0, docPara.content.size, '\n')
  const spanPlain = '第二段 重点 内容'
  const span = locateRichSelectionInMarkdown(mdPara, plainPara.slice(0, plainPara.indexOf(spanPlain)), spanPlain, plainPara)
  check('选区映射：跨段选区（Markdown 双换行 vs 纯文本单换行）仍精确定位', !!span && span.quote === '第二段 **重点** 内容', span)

  const stale = locateRichSelectionInMarkdown(mdInline, '旧内容', '加粗', '完全不同的文档')
  check('选区映射：整篇可见字符与编辑器不一致时返回 null，交回调用方回退', stale === null, stale)
}

console.log(fails ? `rich inline FAILED（${fails}/${total}）` : `rich inline ok（${total} 项）`)
assert.ok(fails === 0)