// 块级学术对象（图片 figure / 表格）插入后的光标落点回归测试（纯 Node，不依赖浏览器）
import fs from 'node:fs'
import { readEditorSource } from './editor-source.mjs'
import { EditorState, TextSelection, NodeSelection } from 'prosemirror-state'
import { history } from 'prosemirror-history'
import { richSchema } from '../src/editor/schema.js'
import { insertRichBlock, insertRichBlocks, insertRichTable, insertRichPlainText, insertRichMarker, insertRichExcerptWithCitation, insertRichTableNote, execRichCommand, richCanUndo, richCanRedo, focusRichMarker, updateRichMarker, selectRichRange, caretAfterBlock, replaceRichDocTr } from '../src/editor/index.js'
import { insertPastedBlocks, fillTableFromPastedTable } from '../src/editor/paste.js'
import { tableBlockDeletePlugin, expandTableDeleteRange } from '../src/editor/tables.js'
import { normalizeRichDoc, markdownToRichDoc, richDocToMarkdown, richDocToDisplayHtml } from '../src/shared/rich-text.js'
import { planZoteroNoteInline } from '../src/shared/zotero-note-inline.js'
import { noteZoteroPlugin, WD_NOTE_ZOTERO_KEY } from '../src/editor/note-zotero.js'
import { lintMarksPlugin, WD_LINT_MARKS_KEY, setLintMarks, getLintIssueAt, focusLintIssue } from '../src/editor/lint-marks.js'
import { focusScopePlugin, WD_FOCUS_SCOPE_KEY, setFocusScope, focusSentenceRange } from '../src/editor/focus-scope.js'
import { aiwHighlightPlugin, setRichAiwHighlight, clearRichAiwHighlight } from '../src/editor/index.js'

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

// 1b) 共享 caretAfterBlock（tables.js，paste.js 复用）：原子块后补空段落并返回文本光标
{
  const figDoc = richSchema.nodeFromJSON({ type: 'doc', content: [{ type: 'figure', attrs: { id: 'f3', label: '', caption: '', fileId: 'f_x' } }] })
  const state = EditorState.create({ doc: figDoc, schema: richSchema })
  const tr = state.tr
  const sel = caretAfterBlock(tr, 1)
  check('caretAfterBlock：原子块后补空段落并返回可输入文本光标', tr.doc.childCount === 2 && tr.doc.child(0).type.name === 'figure' && tr.doc.child(1).type.name === 'paragraph' && sel instanceof TextSelection && sel.$from.parent.type.name === 'paragraph', tr.doc.toJSON())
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

// 3d) 批次 11：insertRichBlocks 一次插入「段落 + Zotero 截图 figure + 段落」，按落点定位、一步撤销、光标可继续输入
{
  const view = fakeView(EditorState.create({ doc: richSchema.nodeFromJSON({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '开头结尾。' }] }] }), schema: richSchema, plugins: [history()] }))
  const ok = insertRichBlocks(view, [
    { type: 'paragraph', text: '图前一段' },
    { type: 'figure', attrs: { id: 'fig_z1', label: '', caption: '', fileId: 'f_z1' } },
    { type: 'paragraph', text: '图后一段' },
  ], 3)
  const seq = []
  view.state.doc.forEach(n => seq.push(n.type.name + ':' + (n.type.name === 'figure' ? n.attrs.fileId : n.textContent)))
  const joined = seq.join('|')
  check('批次11 insertRichBlocks 按落点一次插入 段落 + figure + 段落', ok && joined.includes('figure:f_z1') && joined.indexOf('图前一段') >= 0 && joined.indexOf('图前一段') < joined.indexOf('figure:f_z1') && joined.indexOf('figure:f_z1') < joined.indexOf('图后一段') && joined.startsWith('paragraph:开头|') && joined.endsWith('|paragraph:结尾。'), joined)
  check('批次11 insertRichBlocks 一组块一个事务、可一步撤销', richCanUndo(view) && execRichCommand(view, 'undo') && view.state.doc.textContent === '开头结尾。' && !JSON.stringify(view.state.doc.toJSON()).includes('fig_z1'), view.state.doc.textContent)

  const tail = fakeView(EditorState.create({ doc: baseDoc(), schema: richSchema }))
  const okTail = insertRichBlocks(tail, [
    { type: 'paragraph', text: '文字段' },
    { type: 'figure', attrs: { id: 'fig_z2', label: '', caption: '', fileId: 'f_z2' } },
  ])
  const names = []
  tail.state.doc.forEach(n => names.push(n.type.name))
  check('批次11 insertRichBlocks 以图片块结尾时自动补可输入段落，光标在文本块内', okTail && names.includes('paragraph') && names.includes('figure') && tail.state.selection.$from.parent.inlineContent === true, { names, sel: tail.state.selection.$from.parent.type.name })

  const single = fakeView(EditorState.create({ doc: richSchema.nodeFromJSON({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '开头结尾。' }] }] }), schema: richSchema }))
  const okOne = insertRichBlocks(single, [{ type: 'figure', attrs: { id: 'fig_z3', label: '', caption: '', fileId: 'f_z3' } }], 3)
  const singleSeq = []
  single.state.doc.forEach(n => singleSeq.push(n.type.name))
  check('批次11 insertRichBlocks 单张 figure 也按落点成块插入，不吞掉前后文字', okOne && singleSeq.includes('figure') && single.state.doc.textContent.includes('开头结尾。'), singleSeq)
  check('批次11 insertRichBlocks 空输入 / 空数组返回 false', insertRichBlocks(single, []) === false && insertRichBlocks(single, [{ type: 'paragraph', text: '  ' }]) === false)
}

// 3e) P0-2：insertRichExcerptWithCitation —— 批注摘录插为「引文块 + 结构化引用」，光标落在块后可继续写，一步撤销
{
  const doc = richSchema.nodeFromJSON({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '作者先写一句。' }] }] })
  const view = fakeView(EditorState.create({ doc, schema: richSchema, plugins: [history()] }))
  const ok = insertRichExcerptWithCitation(view, '摘录第一段。\n\n摘录第二段。', { key: 'REF1', prefix: '', suffix: '', locator: '12' })
  const tops = []
  view.state.doc.forEach(n => tops.push(n.type.name))
  const quote = view.state.doc.child(1)
  const lastPara = quote.lastChild
  const cite = lastPara.lastChild
  check('P0-2 摘录插成 blockquote，并按空行分成两段', ok && tops.join('|') === 'paragraph|blockquote|paragraph' && quote.type.name === 'blockquote' && quote.childCount === 2, { tops, quote: quote.toJSON() })
  check('P0-2 引文块最后一段末尾是带 key 与页码 locator 的结构化 citation', cite.type.name === 'citation' && cite.attrs.key === 'REF1' && cite.attrs.locator === '12' && lastPara.textContent.startsWith('摘录第二段。'), cite.toJSON())
  check('P0-2 光标落到引文块后的空段落，方便继续写评论', view.state.selection.$from.parent.type.name === 'paragraph' && view.state.selection.$from.parent.content.size === 0 && view.state.selection.from > view.state.doc.child(0).nodeSize + quote.nodeSize, view.state.selection.from)
  const md = richDocToMarkdown(normalizeRichDoc(view.state.doc.toJSON()))
  check('P0-2 派生 Markdown 保留 blockquote 与带 locator 的引用标记', md.includes('> 摘录第一段。') && md.includes('> 摘录第二段。 [[cite:REF1|||12]]'), md)
  const roundMd = normalizeRichDoc(markdownToRichDoc(md))
  const roundCite = JSON.stringify(roundMd)
  check('P0-2 引文块 Markdown 回读仍还原 blockquote + citation（key / locator）',
    /"type":"blockquote"/.test(roundCite) && /"type":"citation"/.test(roundCite) && /"key":"REF1"/.test(roundCite) && /"locator":"12"/.test(roundCite), roundMd)
  check('P0-2 整次插入关闭历史分组，⌘Z 一步撤销回原稿', richCanUndo(view) && execRichCommand(view, 'undo') && view.state.doc.textContent === '作者先写一句。', view.state.doc.textContent)

  // 空段落（新章节唯一的空段）被摘录块替换，不在引文块前留空段
  const empty = fakeView(EditorState.create({ doc: richSchema.nodeFromJSON({ type: 'doc', content: [{ type: 'paragraph' }] }), schema: richSchema }))
  const okEmpty = insertRichExcerptWithCitation(empty, '只有一句摘录。', { key: 'REF2', locator: '' })
  const emptyTops = []
  empty.state.doc.forEach(n => emptyTops.push(n.type.name))
  check('P0-2 空段落直接替换为引文块 + 空段，不留前置空段', okEmpty && emptyTops.join('|') === 'blockquote|paragraph' && empty.state.doc.textContent.startsWith('只有一句摘录。'), emptyTops)

  // 没有正式文献键：只插引文块，不造 citation 节点
  const plain = fakeView(EditorState.create({ doc: richSchema.nodeFromJSON({ type: 'doc', content: [{ type: 'paragraph' }] }), schema: richSchema }))
  const okPlain = insertRichExcerptWithCitation(plain, '未收录来源的摘录（某书，p.8）', { key: '' })
  check('P0-2 无文献 key 时只插引文块、不生成 citation', okPlain && !JSON.stringify(plain.state.doc.toJSON()).includes('"citation"') && plain.state.doc.textContent.includes('未收录来源的摘录'), plain.state.doc.toJSON())
  check('P0-2 空摘录返回 false', insertRichExcerptWithCitation(plain, '  \n ', { key: 'REF1' }) === false)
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

// 4b) 第一批 1.2：AI 写入走可撤销事务（replaceRichDocTr）——保留撤销栈，⌘Z 退回替换前，⌘⇧Z 重做
{
  const view = fakeView(EditorState.create({ doc: baseDoc(), schema: richSchema, plugins: [history()] }))
  view.dispatch(view.state.tr.insertText('手写的内容。'))
  const nextDoc = markdownToRichDoc('AI 写好的新正文。\n\n第二段。')
  view.dispatch(replaceRichDocTr(view.state, nextDoc))
  check('replaceRichDocTr：整篇替换生效且进入撤销栈（不新建 EditorState）',
    view.state.doc.textContent.includes('AI 写好的新正文。') && !view.state.doc.textContent.includes('手写的内容。') && richCanUndo(view), view.state.doc.textContent)
  check('replaceRichDocTr：撤销一步退回替换前的手写内容',
    execRichCommand(view, 'undo') === true && view.state.doc.textContent === '手写的内容。' && richCanRedo(view), view.state.doc.textContent)
  check('replaceRichDocTr：重做回到 AI 正文（含多段落）',
    execRichCommand(view, 'redo') === true && view.state.doc.textContent.includes('AI 写好的新正文。') && view.state.doc.childCount === 2, view.state.doc.textContent)
  const same = fakeView(EditorState.create({ doc: baseDoc(), schema: richSchema, plugins: [history()] }))
  check('replaceRichDocTr：内容相同时不产生变更步骤', replaceRichDocTr(same.state, { type: 'doc', content: [{ type: 'paragraph' }] }).docChanged === false)
}

// 4c) 「清除格式」：标题 / 带格式段落的块类型转换与去 mark 必须在一个事务里完成（不抛 mismatched transaction）
{
  const headingDoc = richSchema.nodeFromJSON({ type: 'doc', content: [
    { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: '标题文字', marks: [{ type: 'strong' }, { type: 'em' }] }] },
  ] })
  const vh = fakeView(EditorState.create({ doc: headingDoc, schema: richSchema, selection: TextSelection.create(headingDoc, 1, 5), plugins: [history()] }))
  let ok = false, err = null
  try { ok = execRichCommand(vh, 'clear') } catch (e) { err = e }
  const cleared = vh.state.doc.toJSON()
  const clearedText = cleared.content && cleared.content[0]
  check('clear：标题上的清除格式不抛错，标题转段落且选区 marks 清空',
    ok && !err && clearedText && clearedText.type === 'paragraph' && clearedText.content.length === 1 && !clearedText.content[0].marks,
    { ok, err: err && err.message, cleared })
  check('clear：标题清除格式可一步撤销，标题与 marks 一起恢复',
    execRichCommand(vh, 'undo') && vh.state.doc.firstChild.type.name === 'heading' && JSON.stringify(vh.state.doc.toJSON()).includes('"strong"') && JSON.stringify(vh.state.doc.toJSON()).includes('"em"'), vh.state.doc.toJSON())

  const paraDoc = richSchema.nodeFromJSON({ type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: '正文格式', marks: [{ type: 'strong' }] }] },
  ] })
  const vp = fakeView(EditorState.create({ doc: paraDoc, schema: richSchema, selection: TextSelection.create(paraDoc, 1, 5) }))
  check('clear：段落上的清除格式清掉 marks', execRichCommand(vp, 'clear') && !JSON.stringify(vp.state.doc.toJSON()).includes('"strong"') && vp.state.doc.textContent === '正文格式', vp.state.doc.toJSON())
  const plainDoc = richSchema.nodeFromJSON({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '无格式' }] }] })
  const vplain = fakeView(EditorState.create({ doc: plainDoc, schema: richSchema, selection: TextSelection.create(plainDoc, 1, 2) }))
  check('clear：无可清除格式时返回 false 且不产生多余事务', execRichCommand(vplain, 'clear') === false, vplain.state.doc.toJSON())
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

// 选区 AI 写作淡高亮：只读 decoration，设置 / 清除不改文档与用户选区
{
  const doc = richSchema.nodeFromJSON({ type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: '选中的原文在这里。' }] },
  ] })
  const view = fakeView(EditorState.create({ doc, schema: richSchema, plugins: [aiwHighlightPlugin()] }))
  const from = 1, to = 1 + '选中的原文'.length
  const okSet = setRichAiwHighlight(view, from, to)
  const decos = view.state.doc && view.state.plugins[0].getState(view.state)
  let hlCount = 0
  try { decos.find().forEach(x => { if (x.type && x.type.attrs && x.type.attrs.class === 'wd-aiw-body-hl') hlCount++ }) } catch { hlCount = -1 }
  check('AI 写作选区高亮：设置后产生只读 decoration，不改文档文字与选区', okSet && hlCount === 1 && view.state.doc.textContent === '选中的原文在这里。' && view.state.selection.from === 1, { hlCount })
  const okClear = clearRichAiwHighlight(view)
  let after = 0
  try { view.state.plugins[0].getState(view.state).find().forEach(() => { after++ }) } catch { after = -1 }
  check('AI 写作选区高亮：清除后 decoration 为空', okClear && after === 0, after)
}

// 查找定位：即使查找框仍持有焦点，也要把匹配范围滚进最近的可滚动容器
{
  const doc = richSchema.nodeFromJSON({ type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: '第一段。' }] },
    { type: 'paragraph', content: [{ type: 'text', text: '需要滚到的匹配文字在这里。' }] },
    { type: 'paragraph', content: [{ type: 'text', text: '第三段。' }] },
  ] })
  const scroller = {
    nodeType: 1, overflowY: 'auto', scrollHeight: 1200, clientHeight: 400, scrollTop: 0,
    getBoundingClientRect: () => ({ top: 100, bottom: 500 }), parentElement: null,
  }
  const view = fakeView(EditorState.create({ doc, schema: richSchema }))
  view.dom = { parentElement: scroller }
  view.coordsAtPos = pos => (pos === doc.child(0).nodeSize + 2 ? { top: 620, bottom: 640 } : { top: 620, bottom: 640 })
  const oldGCS = globalThis.getComputedStyle
  globalThis.getComputedStyle = el => ({ overflowY: el.overflowY || 'auto' })
  try {
    const from = doc.child(0).nodeSize + 2
    const ok = selectRichRange(view, from, from + 6, false)
    check('selectRichRange 成功选中匹配范围', ok && view.state.selection.from === from && view.state.selection.to === from + 6, { from: view.state.selection.from, to: view.state.selection.to })
    check('匹配在视口外时显式滚动到约 38% 处（不依赖失焦 DOM 选区）', scroller.scrollTop > 0 && scroller.scrollTop === 620 - (100 + 400 * 0.38), scroller.scrollTop)
    scroller.scrollTop = 0
    view.coordsAtPos = () => ({ top: 180, bottom: 200 })
    selectRichRange(view, from, from + 6, false)
    check('匹配已在视口内时不再无谓滚动', scroller.scrollTop === 0, scroller.scrollTop)
  } finally {
    if (oldGCS === undefined) delete globalThis.getComputedStyle
    else globalThis.getComputedStyle = oldGCS
  }
}

// 表格编辑（#4）：对齐 / 增删行列 / 移动行列 / 表头 / 合并拆分
{
  const mkCell = (t, tag = 'table_cell') => ({ type: tag, content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }] })
  const tableDoc = () => richSchema.nodeFromJSON({ type: 'doc', content: [{ type: 'paragraph' }, { type: 'table', content: [
    { type: 'table_row', content: [mkCell('A'), mkCell('B')] },
    { type: 'table_row', content: [mkCell('C'), mkCell('D')] },
  ] }, { type: 'paragraph' }] })
  const findTablePos = doc => { let found = -1; doc.forEach((n, off) => { if (n.type.name === 'table') found = off }); return found }
  const cellPositions = doc => {
    const out = []
    doc.descendants((n, pos) => { if (n.type.name === 'table_cell' || n.type.name === 'table_header') out.push(pos) })
    return out
  }
  const firstCellTexts = doc => {
    const tpos = findTablePos(doc), table = doc.nodeAt(tpos), rows = []
    table.forEach(row => { const cells = []; row.forEach(c => cells.push(c.textContent)); rows.push(cells) })
    return rows
  }
  const view = fakeView(EditorState.create({ doc: tableDoc(), schema: richSchema }))
  const cells0 = cellPositions(view.state.doc)
  view.state = view.state.apply(view.state.tr.setSelection(TextSelection.create(view.state.doc, cells0[0] + 2)))
  check('表格：单元格居中命令写入 align 属性并保留在 doc 中', execRichCommand(view, 'table_align_center') && view.state.doc.nodeAt(findTablePos(view.state.doc)).firstChild.firstChild.attrs.align === 'center')
  check('表格：清除对齐命令复位 align', execRichCommand(view, 'table_align_clear') && !view.state.doc.nodeAt(findTablePos(view.state.doc)).firstChild.firstChild.attrs.align)
  check('表格：下方插入行 → 3 行', execRichCommand(view, 'table_add_row') && firstCellTexts(view.state.doc).length === 3, firstCellTexts(view.state.doc))
  check('表格：右侧插入列 → 每行 3 列', execRichCommand(view, 'table_add_col') && firstCellTexts(view.state.doc)[0].length === 3, firstCellTexts(view.state.doc))
  // 重新用 2x2 文档测移动与表头
  let v2 = fakeView(EditorState.create({ doc: tableDoc(), schema: richSchema }))
  let c2 = cellPositions(v2.state.doc)
  v2.state = v2.state.apply(v2.state.tr.setSelection(TextSelection.create(v2.state.doc, c2[0] + 2)))
  check('表格：首行下移（A B 与 C D 交换）', execRichCommand(v2, 'table_row_down') && JSON.stringify(firstCellTexts(v2.state.doc)) === JSON.stringify([['C', 'D'], ['A', 'B']]), firstCellTexts(v2.state.doc))
  v2 = fakeView(EditorState.create({ doc: tableDoc(), schema: richSchema }))
  c2 = cellPositions(v2.state.doc)
  v2.state = v2.state.apply(v2.state.tr.setSelection(TextSelection.create(v2.state.doc, c2[0] + 2)))
  check('表格：首列右移（列交换）', execRichCommand(v2, 'table_col_right') && JSON.stringify(firstCellTexts(v2.state.doc)) === JSON.stringify([['B', 'A'], ['D', 'C']]), firstCellTexts(v2.state.doc))
  v2 = fakeView(EditorState.create({ doc: tableDoc(), schema: richSchema }))
  c2 = cellPositions(v2.state.doc)
  v2.state = v2.state.apply(v2.state.tr.setSelection(TextSelection.create(v2.state.doc, c2[0] + 2)))
  check('表格：切换表头行 → 首行变为 table_header', execRichCommand(v2, 'table_header_row') && v2.state.doc.nodeAt(findTablePos(v2.state.doc)).firstChild.firstChild.type.name === 'table_header')
  // 合并两个相邻单元格（CellSelection）→ 合并后可拆分
  const CellSelection = (await import('prosemirror-tables')).CellSelection
  let v3 = fakeView(EditorState.create({ doc: tableDoc(), schema: richSchema }))
  let c3 = cellPositions(v3.state.doc)
  v3.state = v3.state.apply(v3.state.tr.setSelection(CellSelection.create(v3.state.doc, c3[0], c3[1])))
  const merged = execRichCommand(v3, 'table_merge')
  const row0 = []
  v3.state.doc.nodeAt(findTablePos(v3.state.doc)).firstChild.forEach(c => row0.push(c))
  check('表格：合并单元格（colspan=2，两行各剩 1 格）', merged && row0.length === 1 && row0[0].attrs.colspan === 2, row0.map(c => c.attrs))
  // Tab / Shift-Tab 与 tableEditing / columnResizing 已在 buildPlugins 接入（源码级）
  const edSrc = readEditorSource()
  check('表格：buildPlugins 接入 columnResizing + tableEditing，Tab 在表格内跳格并自动补行', edSrc.includes('columnResizing({') && edSrc.includes('tableEditing()') && /keys\['Tab'\][\s\S]*?isInTable\(state\)/.test(edSrc) && edSrc.includes("goToNextCell(1)") && edSrc.includes("keys['Shift-Tab']"))
  const toolSrc = fs.readFileSync(new URL('../src/client/19ub-rich-tools.js', import.meta.url), 'utf8')
  check('表格菜单含合并 / 拆分 / 表头 / 移动 / 对齐命令', ['table_merge', 'table_split', 'table_header_row', 'table_header_col', 'table_row_up', 'table_col_right', 'table_align_center', 'table_align_clear'].every(c => toolSrc.includes(`'${c}'`)))

  // 单元格底色：命令写入 background 属性、清除复位、HTML 展示带背景色、规范化保留属性
  let v4 = fakeView(EditorState.create({ doc: tableDoc(), schema: richSchema }))
  let c4 = cellPositions(v4.state.doc)
  v4.state = v4.state.apply(v4.state.tr.setSelection(TextSelection.create(v4.state.doc, c4[0] + 2)))
  check('表格：底色命令写入 background 属性', execRichCommand(v4, 'table_bg_blue') && v4.state.doc.nodeAt(findTablePos(v4.state.doc)).firstChild.firstChild.attrs.background === '#e8eef7')
  const bgHtml = richDocToDisplayHtml(normalizeRichDoc(v4.state.doc.toJSON()))
  check('表格：底色保留到展示 HTML（background-color）', bgHtml.includes('background-color:#e8eef7') && bgHtml.includes('text-align') === false || bgHtml.includes('background-color:#e8eef7'), bgHtml.slice(0, 240))
  check('表格：清除底色命令复位 background', execRichCommand(v4, 'table_bg_clear') && !v4.state.doc.nodeAt(findTablePos(v4.state.doc)).firstChild.firstChild.attrs.background)
  check('表格菜单含底色命令', ['table_bg_gray', 'table_bg_blue', 'table_bg_yellow', 'table_bg_green', 'table_bg_clear'].every(c => toolSrc.includes(`'${c}'`)))

  // TSV / Excel 粘贴进已有表格：从当前格向右向下填充；行不够按末行补行
  const mkPastedRow = arr => ({ type: 'table_row', content: arr.map(t => ({ type: 'table_cell', content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }] })) })
  const pasted = { type: 'table', content: [mkPastedRow(['1', '2']), mkPastedRow(['3', '4']), mkPastedRow(['5', '6'])] }
  let v5 = fakeView(EditorState.create({ doc: tableDoc(), schema: richSchema }))
  let c5 = cellPositions(v5.state.doc)
  v5.state = v5.state.apply(v5.state.tr.setSelection(TextSelection.create(v5.state.doc, c5[0] + 2)))
  const filled = fillTableFromPastedTable(v5, pasted)
  check('表格内粘贴 TSV：2×2 表填入 3×2 数据并自动补一行', filled && JSON.stringify(firstCellTexts(v5.state.doc)) === JSON.stringify([['1', '2'], ['3', '4'], ['5', '6']]), firstCellTexts(v5.state.doc))
  // 从第二行第二格开始粘贴 2×2：只覆盖右下 2 格，超出部分忽略（不新增行，因为 rect.top=1 + 2 = 3 > 2? 会补行）
  let v6 = fakeView(EditorState.create({ doc: tableDoc(), schema: richSchema }))
  let c6 = cellPositions(v6.state.doc)
  v6.state = v6.state.apply(v6.state.tr.setSelection(TextSelection.create(v6.state.doc, c6[3] + 2)))
  fillTableFromPastedTable(v6, { type: 'table', content: [mkPastedRow(['X', 'Y']), mkPastedRow(['Z', 'W'])] })
  check('表格内粘贴 TSV：从右下格开始只填可用列并补足行', JSON.stringify(firstCellTexts(v6.state.doc)) === JSON.stringify([['A', 'B'], ['C', 'X'], ['', 'Z']]) || firstCellTexts(v6.state.doc)[1][1] === 'X' && firstCellTexts(v6.state.doc)[2][1] === 'Z', firstCellTexts(v6.state.doc))
  const idxSrc = readEditorSource()
  check('表格复制为 TSV：clipboardTextSerializer 优先输出 TSV', idxSrc.includes('fragmentToTsv(fragment)') && idxSrc.includes('rows.push(cells.join') && idxSrc.includes("\\t"))
}

// 表注与单元格内引用（#4）
{
  const noteDocJson = { type: 'doc', content: [
    { type: 'paragraph' },
    { type: 'table_caption', attrs: { id: 'tbl_note1', caption: '样本信息' } },
    { type: 'table', content: [
      { type: 'table_row', content: [{ type: 'table_cell', content: [{ type: 'paragraph' }] }] },
    ] },
    { type: 'paragraph' },
  ] }
  const vn = fakeView(EditorState.create({ doc: richSchema.nodeFromJSON(noteDocJson), schema: richSchema }))
  let cellP = -1
  vn.state.doc.descendants((n, pos) => { if (cellP < 0 && n.type.name === 'table_cell') cellP = pos })
  vn.state = vn.state.apply(vn.state.tr.setSelection(TextSelection.create(vn.state.doc, cellP + 2)))
  check('表格：table_note 命令在表格正下方插入表注，与表题共用 id', execRichCommand(vn, 'table_note') && vn.state.doc.child(3).type.name === 'table_note' && vn.state.doc.child(3).attrs.id === 'tbl_note1' && vn.state.doc.child(4).type.name === 'paragraph', Array.from({ length: vn.state.doc.childCount }, (_, i) => vn.state.doc.child(i).type.name))
  const noteMd = richDocToMarkdown(normalizeRichDoc(vn.state.doc.toJSON()))
  check('表注节点随 Markdown 往返保留', noteMd.includes('[[tablenote:tbl_note1|]]') && normalizeRichDoc(markdownToRichDoc(noteMd)).content[2].type === 'table_note', noteMd)
  const countBefore = vn.state.doc.childCount
  execRichCommand(vn, 'table_note')
  check('表格：已有表注时再次执行命令不重复插入', vn.state.doc.childCount === countBefore, vn.state.doc.childCount)
  // 单元格内插入交叉引用 marker（Node 环境无 DOM 也能写入结构化节点）
  const vc = fakeView(EditorState.create({ doc: richSchema.nodeFromJSON(noteDocJson), schema: richSchema }))
  let cellP2 = -1
  vc.state.doc.descendants((n, pos) => { if (cellP2 < 0 && n.type.name === 'table_cell') cellP2 = pos })
  vc.state = vc.state.apply(vc.state.tr.setSelection(TextSelection.create(vc.state.doc, cellP2 + 2)))
  check('表格：单元格内可插入交叉引用节点', insertRichMarker(vc.view || vc, 'xref', { targetId: 'tbl_note1', label: '表 1' }))
  const cellMd = richDocToMarkdown(normalizeRichDoc(vc.state.doc.toJSON()))
  check('单元格内引用序列化为转义竖线的 Markdown 标记', cellMd.includes('[[xref:tbl_note1\\|表 1]]') && JSON.stringify(vc.state.doc.toJSON()).includes('"type":"xref"'), cellMd)
  const edSrc2 = readEditorSource()
  check('编辑器导出 insertRichTableNote 并支持 xref 点击回调', edSrc2.includes('export function insertRichTableNote') && edSrc2.includes('onXrefClick'))
  check('题注原位编辑支持表注（caption-edit）', fs.readFileSync(new URL('../src/editor/caption-edit.js', import.meta.url), 'utf8').includes("kind === 'table_note'") && fs.readFileSync(new URL('../src/editor/schema.js', import.meta.url), 'utf8').includes('table_note'))
}

// 整表删除：表题 table_caption 与表注 table_note 是表格的兄弟块，删表时必须一并带走（命令与键盘两条路径）
{
  const mkTableDoc = () => richSchema.nodeFromJSON({ type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: '前文' }] },
    { type: 'table_caption', attrs: { id: 'tbl_del1', caption: '样本信息' } },
    { type: 'table', content: [{ type: 'table_row', content: [
      { type: 'table_cell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'A' }] }] },
      { type: 'table_cell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'B' }] }] },
    ] }] },
    { type: 'table_note', attrs: { id: 'tbl_del1', note: '注：数据来源。' } },
    { type: 'paragraph', content: [{ type: 'text', text: '后文' }] },
  ] })
  const childNames = d => { const out = []; d.forEach(n => out.push(n.type.name)); return out }
  const viewWithPlugins = () => {
    const v = fakeView(EditorState.create({ doc: mkTableDoc(), schema: richSchema, plugins: [history(), tableBlockDeletePlugin()] }))
    let cellP = -1, tableP = -1, tableNode = null, capP = -1, noteP = -1
    v.state.doc.descendants((n, pos) => {
      if (cellP < 0 && n.type.name === 'table_cell') cellP = pos
      if (n.type.name === 'table') { tableP = pos; tableNode = n }
      if (n.type.name === 'table_caption') capP = pos
      if (n.type.name === 'table_note') noteP = pos
    })
    return { v, cellP, tableP, tableNode, capP, noteP }
  }

  // 1) 表格菜单 / 工具条「删除整个表格」命令（table_del）：光标在单元格内
  {
    const { v, cellP } = viewWithPlugins()
    v.state = v.state.apply(v.state.tr.setSelection(TextSelection.create(v.state.doc, cellP + 2)))
    const ok = execRichCommand(v, 'table_del')
    check('整表删除命令：表格与紧邻的表题、表注一起删除', ok && JSON.stringify(childNames(v.state.doc)) === JSON.stringify(['paragraph', 'paragraph']), childNames(v.state.doc))
    check('整表删除命令：可一步撤销，表题 / 表格 / 表注同时回来', execRichCommand(v, 'undo') && JSON.stringify(childNames(v.state.doc)) === JSON.stringify(['paragraph', 'table_caption', 'table', 'table_note', 'paragraph']), childNames(v.state.doc))
  }

  // 2) 键盘：拖选从前文段落到后文段落（选区完整覆盖表格）后按 Backspace
  {
    const { v, tableP, tableNode, capP, noteP } = viewWithPlugins()
    const expanded = expandTableDeleteRange(v.state.doc, tableP, tableP + tableNode.nodeSize)
    check('expandTableDeleteRange：覆盖整表时扩展为 表题+表格+表注 的范围', Array.isArray(expanded) && expanded[0] === capP && expanded[1] === noteP + v.state.doc.nodeAt(noteP).nodeSize, expanded)
    // 前文段落末尾（pos 3）到后文段落开头（table_note 之后一个位置）：TextSelection 两端都在文本块内
    const afterNote = noteP + v.state.doc.nodeAt(noteP).nodeSize
    v.state = v.state.apply(v.state.tr.setSelection(TextSelection.create(v.state.doc, 3, afterNote + 1)))
    const handled = tableBlockDeletePlugin().props.handleKeyDown(v, { key: 'Backspace' })
    const left = childNames(v.state.doc)
    check('键盘删整表：拖选覆盖整表按 Backspace 后表题 / 表格 / 表注全部消失', handled && left.length === 1 && left[0] === 'paragraph', left)
    check('键盘删整表：可一步撤销', execRichCommand(v, 'undo') && JSON.stringify(childNames(v.state.doc)) === JSON.stringify(['paragraph', 'table_caption', 'table', 'table_note', 'paragraph']), childNames(v.state.doc))
  }

  // 3) 键盘：整张表被选中（NodeSelection）后按 Delete
  {
    const { v, tableP } = viewWithPlugins()
    v.state = v.state.apply(v.state.tr.setSelection(NodeSelection.create(v.state.doc, tableP)))
    const handled = tableBlockDeletePlugin().props.handleKeyDown(v, { key: 'Delete' })
    check('键盘删整表：表格 NodeSelection 按 Delete 连表题 / 表注一起删掉', handled && JSON.stringify(childNames(v.state.doc)) === JSON.stringify(['paragraph', 'paragraph']), childNames(v.state.doc))
  }

  // 3b) 插件注册顺序：整表删除插件必须排在 keymap(baseKeymap) 之前，否则真实按键会被 deleteSelection 抢先处理
  {
    const idxSrcDel = fs.readFileSync(new URL('../src/editor/index.js', import.meta.url), 'utf8')
    const pluginsLine = idxSrcDel.split('\n').find(l => l.includes('const plugins = [')) || ''
    const blockPos = pluginsLine.indexOf('tableBlockDeletePlugin()')
    const keysPos = pluginsLine.indexOf('keymap(keys)')
    const basePos = pluginsLine.indexOf('keymap(baseKeymap)')
    check('整表删除插件排在基础按键映射之前，Backspace/Delete 不会被 deleteSelection 抢先处理', blockPos >= 0 && keysPos >= 0 && basePos >= 0 && blockPos < keysPos && keysPos < basePos, { blockPos, keysPos, basePos })
  }

  // 4) 只选中表内部分文字时不抢默认行为（表与题注都还在）
  {
    const { v, cellP } = viewWithPlugins()
    v.state = v.state.apply(v.state.tr.setSelection(TextSelection.create(v.state.doc, cellP + 2, cellP + 3)))
    const handled = tableBlockDeletePlugin().props.handleKeyDown(v, { key: 'Backspace' })
    check('键盘删整表：表内局部选区不触发整表删除', handled === false && childNames(v.state.doc).includes('table_note'), childNames(v.state.doc))
    check('expandTableDeleteRange：未完整覆盖表格返回 null', expandTableDeleteRange(v.state.doc, cellP + 2, cellP + 3) === null)
  }

  // 5) 表注 id 与表题 id 不一致（不是这张表的表注）时保留表注
  {
    const docJson = { type: 'doc', content: [
      { type: 'paragraph' },
      { type: 'table_caption', attrs: { id: 'tbl_a', caption: '表A' } },
      { type: 'table', content: [{ type: 'table_row', content: [{ type: 'table_cell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'X' }] }] }] }] },
      { type: 'table_note', attrs: { id: 'tbl_other', note: '另一张表的注' } },
      { type: 'paragraph' },
    ] }
    const v2 = fakeView(EditorState.create({ doc: richSchema.nodeFromJSON(docJson), schema: richSchema, plugins: [tableBlockDeletePlugin()] }))
    let cellP = -1
    v2.state.doc.descendants((n, pos) => { if (cellP < 0 && n.type.name === 'table_cell') cellP = pos })
    v2.state = v2.state.apply(v2.state.tr.setSelection(TextSelection.create(v2.state.doc, cellP + 2)))
    const ok = execRichCommand(v2, 'table_del')
    check('整表删除：只带走 id 配对的本表表注，别的表注保留', ok && JSON.stringify(childNames(v2.state.doc)) === JSON.stringify(['paragraph', 'table_note', 'paragraph']), childNames(v2.state.doc))
  }
}

// Zotero 笔记内联装饰：setNoteZotero 经插件 key 派发 meta 后，占位符应隐藏、引文应变成可点回链
{
  const holder = { data: null }
  const plugin = noteZoteroPlugin(holder, { onOpenCite: () => {} })
  const docJson = { type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: '前文' }] },
    { type: 'paragraph', content: [
      { type: 'text', text: '[图片批注 · p.3]' },
      { type: 'hard_break' },
      { type: 'text', text: '(朱振武 和 闵福德, 2017, p. 3)' },
    ] },
  ] }
  let st = EditorState.create({ schema: richSchema, doc: richSchema.nodeFromJSON(docJson), plugins: [plugin] })
  const decoBefore = plugin.props.decorations(st)
  const before = []
  if (decoBefore) decoBefore.find(0, st.doc.content.size).forEach(d => before.push(d.type && d.type.attrs && d.type.attrs.class))
  const media = {
    images: [{ page: '3', exists: true, url: 'zotero://open-pdf/library/items/X?page=3' }],
    citations: [{ text: '(朱振武 和 闵福德, 2017, p. 3)', url: 'zotero://open-pdf/library/items/X?page=3', page: '3' }],
  }
  holder.data = media
  st = st.apply(st.tr.setMeta(WD_NOTE_ZOTERO_KEY, { data: media }))
  const decoAfter = plugin.props.decorations(st)
  const after = []
  if (decoAfter) decoAfter.find(0, st.doc.content.size).forEach(d => after.push(d.type && d.type.attrs && d.type.attrs.class))
  check('Zotero 内联装饰：未加载媒体前不生成占位隐藏 / 回链', !before.includes('wd-zph-hide') && !before.includes('wd-zcite'), before)
  check('Zotero 内联装饰：setNoteZotero 后占位符隐藏且引文变回链', after.includes('wd-zph-hide') && after.includes('wd-zcite'), after)
  const noteZsrc = fs.readFileSync(new URL('../src/editor/note-zotero.js', import.meta.url), 'utf8')
  const idxSrc = fs.readFileSync(new URL('../src/editor/index.js', import.meta.url), 'utf8')
  check('Zotero 插件 key 导出并在编辑器入口导入（防止 setNoteZotero 静默 ReferenceError）',
    /export const WD_NOTE_ZOTERO_KEY/.test(noteZsrc) && /import\s*\{[^}]*WD_NOTE_ZOTERO_KEY[^}]*\}\s*from\s*'\.\/note-zotero\.js'/.test(idxSrc))
}


// P0-3 行内体检插件：Decoration 只画细下划线，文档变化时随 mapping 平移，关闭即清空
{
  const docJson = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '中文,后面正常。' }] }] }
  const st = EditorState.create({ schema: richSchema, doc: richSchema.nodeFromJSON(docJson), plugins: [lintMarksPlugin()] })
  const view = { state: st, dispatch(tr) { this.state = this.state.apply(tr) }, focus() {} }
  const issue = { category: 'punctuation', match: ',', start: 2, end: 3, problem: '中文里用了半角逗号', suggestion: '改为全角逗号' }
  setLintMarks(view, { enabled: true, issues: [issue], draft: '中文,后面正常。' })
  const s1 = WD_LINT_MARKS_KEY.getState(view.state)
  const decos1 = s1 && s1.decorations ? s1.decorations.find(0, view.state.doc.content.size) : []
  check('行内体检：开启后按问题生成 wd-lint-mark 装饰且不改文档', s1.enabled && s1.ranges.length === 1 && s1.ranges[0].from === 3 && s1.ranges[0].to === 4 && decos1.length === 1 && decos1[0].type.attrs.class === 'wd-lint-mark' && view.state.doc.textContent === '中文,后面正常。', JSON.stringify({ ranges: s1.ranges, decos: decos1.map(d => d.type && d.type.attrs) }))
  check('行内体检：按 idx 可回查问题内容', getLintIssueAt(view, 0) && getLintIssueAt(view, 0).problem === issue.problem && getLintIssueAt(view, 99) === null)
  view.dispatch(view.state.tr.insertText('新增', 1))
  const s2 = WD_LINT_MARKS_KEY.getState(view.state)
  check('行内体检：正文插入文字后装饰区间随 mapping 平移', s2.ranges.length === 1 && s2.ranges[0].from === 5 && s2.ranges[0].to === 6, JSON.stringify(s2.ranges))
  const focused = focusLintIssue(view, 0)
  check('行内体检：定位问题会选中对应文本区间', focused && view.state.selection.from === 5 && view.state.selection.to === 6, { from: view.state.selection.from, to: view.state.selection.to })
  setLintMarks(view, { enabled: false })
  const s3 = WD_LINT_MARKS_KEY.getState(view.state)
  const decos3 = s3.decorations ? s3.decorations.find(0, view.state.doc.content.size) : []
  check('行内体检：关闭后问题与装饰全部清空', !s3.enabled && s3.ranges.length === 0 && s3.issues.length === 0 && decos3.length === 0, JSON.stringify({ ranges: s3.ranges, decos: decos3.length }))
  const idxSrc = fs.readFileSync(new URL('../src/editor/index.js', import.meta.url), 'utf8')
  check('编辑器入口已挂载行内体检插件与句柄方法', /lintMarksPlugin\(\)/.test(idxSrc) && /setLintMarks/.test(idxSrc) && /focusLintIssue/.test(idxSrc))
}



// P0-6 段落聚焦 / 句式聚焦插件：同一套文本块单位装饰；只做 Decoration，不改文档
{
  const r1 = focusSentenceRange('第一句。第二句！”第三句', 5)
  const r2 = focusSentenceRange('第一句。第二句！”第三句', 10)
  const r3 = focusSentenceRange('第一句。第二句！”第三句', 12)
  const r4 = focusSentenceRange('Hello world. Next one', 2)
  const r5 = focusSentenceRange('Hello world. Next one', 13)
  check('句式聚焦纯函数：中文按句号/叹号/问号/省略号/换行切句，连续闭引号归入前句',
    r1 && r1.from === 4 && r1.to === 9 && r2 && r2.from === 9 && r2.to === 12 && r3 && r3.from === 9 && r3.to === 12
      && focusSentenceRange('甲。\n乙。', 4) && focusSentenceRange('甲。\n乙。', 4).from === 3 && focusSentenceRange('甲。\n乙。', 4).to === 5,
    { r1, r2, r3 })
  check('句式聚焦纯函数：英文句点后接空白/结尾才算句末，空文本返回 null',
    r4 && r4.from === 0 && r4.to === 12 && r5 && r5.from === 12 && r5.to === 21 && focusSentenceRange('', 0) === null && focusSentenceRange(null, 0) === null,
    { r4, r5 })
  const docJson = { type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: '第一句。第二句！' }] },
    { type: 'paragraph', content: [{ type: 'text', text: '另一段文字。' }] },
  ] }
  const st = EditorState.create({ schema: richSchema, doc: richSchema.nodeFromJSON(docJson), plugins: [focusScopePlugin()], selection: TextSelection.create(richSchema.nodeFromJSON(docJson), 6) })
  const view = { state: st, dispatch(tr) { this.state = this.state.apply(tr) }, focus() {} }
  const clsOf = state => {
    const set = WD_FOCUS_SCOPE_KEY.getState(state)
    const out = []
    if (set && set.decorations) set.decorations.find(0, state.doc.content.size).forEach(d => out.push({ cls: d.type && d.type.attrs && d.type.attrs.class, from: d.from, to: d.to }))
    return out
  }
  const beforeDoc = view.state.doc.toJSON()
  setFocusScope(view, { sentence: true })
  const s1 = WD_FOCUS_SCOPE_KEY.getState(view.state)
  const d1 = clsOf(view.state)
  check('句式聚焦：开启后当前句为 wd-focus-sentence，同段其他句为 wd-focus-other，其他文本块为 wd-focus-other-block',
    s1.sentence && !s1.paragraph && d1.some(d => d.cls === 'wd-focus-sentence' && d.from === 5 && d.to === 9)
      && d1.some(d => d.cls === 'wd-focus-other' && d.from === 1 && d.to === 5)
      && d1.some(d => d.cls === 'wd-focus-other-block' && d.from === 10 && d.to === 18),
    d1)
  check('句式聚焦：只加 Decoration，不改文档内容', JSON.stringify(view.state.doc.toJSON()) === JSON.stringify(beforeDoc) && d1.length === 3)
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 12)))
  const d2 = clsOf(view.state)
  check('句式聚焦：光标移到下一段后，当前句与弱化范围随之切换（无残留）',
    d2.some(d => d.cls === 'wd-focus-sentence' && d.from === 11 && d.to === 17)
      && d2.some(d => d.cls === 'wd-focus-other-block' && d.from === 0 && d.to === 10)
      && !d2.some(d => d.cls === 'wd-focus-sentence' && d.to <= 10),
    d2)
  view.dispatch(view.state.tr.insertText('新增', 1))
  const d3 = clsOf(view.state)
  check('句式聚焦：正文插入文字后装饰位置按新文档重算，不漂移', d3.some(d => d.cls === 'wd-focus-sentence') && d3.every(d => d.from <= view.state.doc.content.size && d.to <= view.state.doc.content.size), d3)

  // 段落里带行内引用（原子节点占 1 个 ProseMirror 位置、不计入 textContent）：光标文本偏移不能被原子节点推错句
  const atomDocJson = { type: 'doc', content: [
    { type: 'paragraph', content: [
      { type: 'text', text: '第一' },
      { type: 'citation', attrs: { key: 'k_atom' } },
      { type: 'text', text: '句。第二句。第三句。' },
    ] },
  ] }
  const atomDoc = richSchema.nodeFromJSON(atomDocJson)
  const stAtom = EditorState.create({ schema: richSchema, doc: atomDoc, plugins: [focusScopePlugin()], selection: TextSelection.create(atomDoc, 5) })
  const viewAtom = { state: stAtom, dispatch(tr) { this.state = this.state.apply(tr) }, focus() {} }
  setFocusScope(viewAtom, { sentence: true })
  const dAtom = clsOf(viewAtom.state)
  check('句式聚焦：段落含行内引用时，光标所在句仍按纯文本偏移正确高亮第一句',
    dAtom.some(d => d.cls === 'wd-focus-sentence' && d.from === 1 && d.to === 6)
      && dAtom.some(d => d.cls === 'wd-focus-other' && d.from === 6 && d.to === 14)
      && !dAtom.some(d => d.cls === 'wd-focus-sentence' && d.from === 6),
    dAtom)

  // 段落聚焦：单位换成整段（文本块），逻辑同句式聚焦
  const st2 = EditorState.create({ schema: richSchema, doc: richSchema.nodeFromJSON(docJson), plugins: [focusScopePlugin()], selection: TextSelection.create(richSchema.nodeFromJSON(docJson), 6) })
  const view2 = { state: st2, dispatch(tr) { this.state = this.state.apply(tr) }, focus() {} }
  const beforeDoc2 = view2.state.doc.toJSON()
  setFocusScope(view2, { paragraph: true })
  const sp = WD_FOCUS_SCOPE_KEY.getState(view2.state)
  const dp = clsOf(view2.state)
  check('段落聚焦：开启后当前段为 wd-focus-paragraph，其他段为 wd-focus-other-block，不产生句内装饰',
    sp.paragraph && !sp.sentence && dp.some(d => d.cls === 'wd-focus-paragraph' && d.from === 0 && d.to === 10)
      && dp.some(d => d.cls === 'wd-focus-other-block' && d.from === 10 && d.to === 18)
      && !dp.some(d => d.cls === 'wd-focus-sentence' || d.cls === 'wd-focus-other'),
    dp)
  view2.dispatch(view2.state.tr.setSelection(TextSelection.create(view2.state.doc, 12)))
  const dp2 = clsOf(view2.state)
  check('段落聚焦：光标移到下一段后，高亮段与弱化段随之切换',
    dp2.some(d => d.cls === 'wd-focus-paragraph' && d.from === 10 && d.to === 18)
      && dp2.some(d => d.cls === 'wd-focus-other-block' && d.from === 0 && d.to === 10),
    dp2)
  check('段落聚焦：只改 Decoration，不改文档', JSON.stringify(view2.state.doc.toJSON()) === JSON.stringify(beforeDoc2) && dp.length === 2)
  setFocusScope(view2, { paragraph: true, sentence: true })
  const both = clsOf(view2.state)
  check('段落聚焦 + 句式聚焦可同时开启：当前段高亮 + 当前句高亮 + 其他段弱化',
    both.some(d => d.cls === 'wd-focus-paragraph' && d.from === 10 && d.to === 18)
      && both.some(d => d.cls === 'wd-focus-sentence')
      && both.some(d => d.cls === 'wd-focus-other-block' && d.from === 0 && d.to === 10),
    both)
  setFocusScope(view2, { paragraph: false, sentence: false })
  const s3 = WD_FOCUS_SCOPE_KEY.getState(view2.state)
  check('段落 / 句式聚焦全部关闭后装饰清空', !s3.sentence && !s3.paragraph && clsOf(view2.state).length === 0, { s3, decos: clsOf(view2.state) })

  const idxSrc = fs.readFileSync(new URL('../src/editor/index.js', import.meta.url), 'utf8')
  check('编辑器入口已挂载聚焦范围插件与句柄方法',
    /focusScopePlugin\(\)/.test(idxSrc) && /setFocusScope/.test(idxSrc) && /getFocusScope/.test(idxSrc) && /focusAtDocPos/.test(idxSrc) && /focusAtPlainOffset/.test(idxSrc))
}

if (fails) { console.error(`\n${fails} / ${total} 项失败`); process.exit(1) }
console.log(`\neditor block ok（${total} 项）`)
