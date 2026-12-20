// 块级学术对象（图片 figure / 表格）插入后的光标落点回归测试（纯 Node，不依赖浏览器）
import { EditorState, TextSelection } from 'prosemirror-state'
import { history } from 'prosemirror-history'
import { richSchema } from '../src/editor/schema.js'
import { insertRichBlock, insertRichTable, insertRichPlainText, execRichCommand, richCanUndo, richCanRedo, focusRichMarker, updateRichMarker } from '../src/editor/index.js'
import { insertPastedBlocks } from '../src/editor/paste.js'
import { normalizeRichDoc, markdownToRichDoc } from '../src/shared/rich-text.js'
import { planZoteroNoteInline } from '../src/shared/zotero-note-inline.js'

let fails = 0
let total = 0
function check(name, cond, detail) {
  total++
  if (cond) { console.log('ok   ' + name); return }
  fails++
  console.error('FAIL ' + name + (detail !== undefined ? '\n     got: ' + JSON.stringify(detail) : ''))
}
function fakeView(state) {
  const view = { state }
  view.dispatch = tr => { view.state = view.state.apply(tr) }
  return view
}
const baseDoc = () => richSchema.nodeFromJSON({ type: 'doc', content: [{ type: 'paragraph' }] })

// 1) 工具栏插入图片后：末尾自动补空段落，光标是可输入的 TextSelection，而不是选中图片的 NodeSelection
{
  const view = fakeView(EditorState.create({ doc: baseDoc(), schema: richSchema }))
  check('insertRichBlock(figure) 成功', insertRichBlock(view, 'figure', { id: 'f1', label: '', caption: '', fileId: 'f_img' }))
  const doc = view.state.doc
  check('图片插入到末尾后自动补空段落', doc.childCount === 3 && doc.child(1).type.name === 'figure' && doc.child(2).type.name === 'paragraph', doc.toJSON())
  check('图片插入后选区是可输入文本光标', view.state.selection instanceof TextSelection && view.state.selection.$from.parent.type.name === 'paragraph', { from: view.state.selection.from, parent: view.state.selection.$from.parent.type.name })
}

// 2) 粘贴图片块到末尾（内部剪切/粘贴路径）同样补空段落并可继续输入
{
  const view = fakeView(EditorState.create({ doc: baseDoc(), schema: richSchema }))
  insertPastedBlocks(view, [{ type: 'figure', attrs: { id: 'f2', label: '', caption: '', fileId: 'f_img2' } }])
  const doc = view.state.doc
  check('粘贴图片块到末尾后补空段落', doc.childCount === 2 && doc.child(0).type.name === 'figure' && doc.child(1).type.name === 'paragraph', doc.toJSON())
  check('粘贴图片块后选区是文本光标', view.state.selection instanceof TextSelection && view.state.selection.$from.parent.type.name === 'paragraph', view.state.selection.$from.parent.type.name)
}

// 3) 粘贴表格（自动配表题）后光标没有落到 NodeSelection
{
  const view = fakeView(EditorState.create({ doc: baseDoc(), schema: richSchema }))
  insertPastedBlocks(view, [{ type: 'table', content: [{ type: 'table_row', content: [
    { type: 'table_cell', content: [{ type: 'paragraph' }] },
    { type: 'table_cell', content: [{ type: 'paragraph' }] },
  ] }] }])
  const doc = view.state.doc
  check('粘贴表格自动在表格正上方配空表题', doc.childCount === 2 && doc.child(0).type.name === 'table_caption' && doc.child(1).type.name === 'table', doc.toJSON())
  check('粘贴表格后选区在可输入文本块内', view.state.selection.$from.parent.inlineContent === true, view.state.selection.$from.parent.type.name)
}

// 3b) 工具栏插入表格后：表格下方自动补一个可输入的空段落
{
  const view = fakeView(EditorState.create({ doc: baseDoc(), schema: richSchema }))
  check('insertRichTable 成功', insertRichTable(view, 3, 3))
  const doc = view.state.doc
  const last = doc.lastChild
  check('工具栏插入表格（含自动表题）后，表格下方自动补空段落', doc.childCount === 4 && doc.child(1).type.name === 'table_caption' && doc.child(2).type.name === 'table' && last.type.name === 'paragraph', doc.toJSON())
  check('表格后补的空段落是可选中的文本块', last.isTextblock === true && last.textContent === '')
}

// 3c) 右栏笔记拖入：整条笔记纯文本按落点插入普通段落，不带 > 或 Markdown 标记，可一步撤销
{
  const view = fakeView(EditorState.create({ doc: baseDoc(), schema: richSchema }))
  check('insertRichPlainText 插入多行纯文字', insertRichPlainText(view, '保留完整从句。\n> 适合表达时态对比。'))
  const texts = []
  view.state.doc.forEach(n => { if (n.type.name === 'paragraph') texts.push(n.textContent) })
  check('笔记纯文本按段落插入且自动去掉 > 引用符号', texts.includes('保留完整从句。') && texts.includes('适合表达时态对比。') && !texts.join('').includes('>'), texts)

  const midDoc = () => richSchema.nodeFromJSON({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '开头结尾。' }] }] })
  const inPara = fakeView(EditorState.create({ doc: midDoc(), schema: richSchema, plugins: [history()] }))
  // 段落内容从 pos 1 开始：pos 3 位于「开头」与「结尾。」之间
  check('单行笔记按落点插入段落中间', insertRichPlainText(inPara, '插入文字', 3) && inPara.state.doc.textContent === '开头插入文字结尾。', inPara.state.doc.textContent)
  check('段落中间插入后可一步撤销', richCanUndo(inPara) && execRichCommand(inPara, 'undo') && inPara.state.doc.textContent === '开头结尾。', inPara.state.doc.textContent)

  const multi = fakeView(EditorState.create({ doc: midDoc(), schema: richSchema, plugins: [history()] }))
  const fullNote = '第一段：完整笔记的开头，内容很长也不能被截断。\n\n第二段：继续展开论证。\n第三段：结束。'
  check('多段整条笔记从落点插入（不截断）', insertRichPlainText(multi, fullNote, 3))
  const all = multi.state.doc.textContent
  check('插入结果包含整条笔记的三段文字', all.includes('第一段：完整笔记的开头，内容很长也不能被截断。') && all.includes('第二段：继续展开论证。') && all.includes('第三段：结束。') && all.startsWith('开头'), all)
  check('一次拖入的多段笔记可一步撤销', richCanUndo(multi) && execRichCommand(multi, 'undo') && multi.state.doc.textContent === '开头结尾。', multi.state.doc.textContent)
}

// 4) 撤销 / 重做命令及按钮可用状态
{
  const view = fakeView(EditorState.create({ doc: baseDoc(), schema: richSchema, plugins: [history()] }))
  check('初始无可撤销/重做', !richCanUndo(view) && !richCanRedo(view))
  view.dispatch(view.state.tr.insertText('abc'))
  check('键入后可撤销且不可重做', richCanUndo(view) && !richCanRedo(view) && view.state.doc.textContent === 'abc')
  check('撤销命令撤回键入', execRichCommand(view, 'undo') === true && view.state.doc.textContent === '' && richCanRedo(view))
  check('重做命令恢复键入', execRichCommand(view, 'redo') === true && view.state.doc.textContent === 'abc' && !richCanRedo(view))
}

// 5) 注释定位：focusRichMarker 找到 comment_ref 并把光标放到标记后；引用 locator 属性可更新
{
  const doc = richSchema.nodeFromJSON({ type: 'doc', content: [{ type: 'paragraph', content: [
    { type: 'text', text: '前文' },
    { type: 'comment_ref', attrs: { marker: 2, cid: 'cm2' } },
    { type: 'text', text: '后文' },
    { type: 'citation', attrs: { key: 'A1', prefix: '参见 ', suffix: '', locator: '12-15' } },
  ] }] })
  const view = fakeView(EditorState.create({ doc, schema: richSchema }))
  const ok = focusRichMarker(view, 'comment_ref', { marker: 2 })
  const cited = []
  view.state.doc.descendants((n, pos) => { if (n.type.name === 'citation') cited.push({ pos, attrs: n.attrs }) })
  check('focusRichMarker 找到注释标记并把光标放到标记后面', ok === true && view.state.selection instanceof TextSelection && view.state.selection.from === cited[0].pos - 2, { ok, from: view.state.selection.from, citePos: cited[0] && cited[0].pos })
  check('citation 节点保留 locator 属性', cited[0] && cited[0].attrs.locator === '12-15', cited[0] && cited[0].attrs)
  updateRichMarker(view, cited[0].pos, 'citation', { locator: '20' })
  const after = []
  view.state.doc.descendants(n => { if (n.type.name === 'citation') after.push(n.attrs.locator) })
  check('updateRichMarker 可更新页码范围 locator', after[0] === '20', after)
}

// 2) P9：Zotero 笔记内联计划（截图占位区间 + widget 位置 + 引文回链区间），位置与 ProseMirror 完全一致
{
  const content = '# 标题\n\n一段自己的观点。\n\n[图片批注 · p.5]\n(朱振武 和 闵福德, 2017, p. 5)\n\n> 📍 引自：(朱振武 和 闵福德, 2017, p. 3)\n\n结尾'
  const docJson = normalizeRichDoc(markdownToRichDoc(content))
  const pmDoc = richSchema.nodeFromJSON(docJson)
  const media = {
    images: [{ index: 0, page: '5', exists: true, key: 'ANN5', att: 'ATT5' }],
    citations: [
      { text: '(朱振武 和 闵福德, 2017, p. 5)', url: 'zotero://open-pdf/library/items/PDF?page=5&annotation=ANN5', page: '5', annotationKey: 'ANN5' },
      { text: '(朱振武 和 闵福德, 2017, p. 3)', url: 'zotero://open-pdf/library/items/PDF?page=3&annotation=HL3', page: '3', annotationKey: 'HL3' },
    ],
  }
  const plan = planZoteroNoteInline(docJson, media)
  check('plan：识别出 1 处截图占位符，区间文字就是 [图片批注 · p.5]', plan.shots.length === 1 && plan.placeholderCount === 1 && pmDoc.textBetween(plan.shots[0].from, plan.shots[0].to) === '[图片批注 · p.5]', plan.shots)
  check('plan：截图片段插在占位符所在段落起点（段首文字是占位符）', !!pmDoc.nodeAt(plan.shots[0].pos) && pmDoc.nodeAt(plan.shots[0].pos).type.name === 'paragraph' && pmDoc.nodeAt(plan.shots[0].pos).textContent.startsWith('[图片批注'), pmDoc.nodeAt(plan.shots[0].pos) && pmDoc.nodeAt(plan.shots[0].pos).textContent)
  check('plan：占位符配对到同页截图且无残留', plan.shots[0].imageIndex === 0 && plan.shots[0].page === '5' && plan.leftoverImages.length === 0, plan)
  check('plan：两处引文（段落内 + 引用块内）都命中，区间文字与链接正确', plan.cites.length === 2 && plan.cites.every(c => pmDoc.textBetween(c.from, c.to) === c.text) && plan.cites[0].url.includes('annotation=ANN5') && plan.cites[1].url.includes('annotation=HL3'), plan.cites)
}
{
  // 同页多张 / 乱序 / 残留 / 代码块不链接
  const doc2 = normalizeRichDoc(markdownToRichDoc('[图片批注 · p.7]\n\n[图片批注 · p.5]\n\n```\n[图片批注 · p.9]\n(朱振武 和 闵福德, 2017, p. 9)\n```'))
  const media2 = {
    images: [{ page: '5', exists: true }, { page: '7', exists: true }, { page: '9', exists: false }],
    citations: [{ text: '(朱振武 和 闵福德, 2017, p. 9)', url: 'zotero://open-pdf/library/items/PDF?page=9', page: '9' }],
  }
  const p2 = planZoteroNoteInline(doc2, media2)
  check('plan：占位符优先按页码配对（p.7→第 2 张，p.5→第 1 张）', p2.shots.length === 2 && p2.shots[0].imageIndex === 1 && p2.shots[1].imageIndex === 0, p2.shots)
  check('plan：正文里没有占位符的截图进入 leftoverImages；代码块内的占位符 / 引文不处理', p2.leftoverImages.length === 1 && p2.leftoverImages[0] === 2 && p2.cites.length === 0 && p2.shots.every(s => s.page !== '9'), { left: p2.leftoverImages, cites: p2.cites })
}
{
  const p3 = planZoteroNoteInline(normalizeRichDoc(markdownToRichDoc('[图片批注 · p.5]\n\n[图片批注 · p.8]')), { images: [{ page: '5', exists: true }], citations: [] })
  check('plan：多出来的占位符（没有对应截图）不生成片段，已有的仍正常配对', p3.shots.length === 1 && p3.shots[0].imageIndex === 0 && p3.leftoverImages.length === 0, p3)
}

if (fails) { console.error(`\n${fails} / ${total} 项失败`); process.exit(1) }
console.log(`\neditor block ok（${total} 项）`)
