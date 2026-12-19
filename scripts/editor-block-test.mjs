// 块级学术对象（图片 figure / 表格）插入后的光标落点回归测试（纯 Node，不依赖浏览器）
import { EditorState, TextSelection } from 'prosemirror-state'
import { history } from 'prosemirror-history'
import { richSchema } from '../src/editor/schema.js'
import { insertRichBlock, execRichCommand, richCanUndo, richCanRedo } from '../src/editor/index.js'
import { insertPastedBlocks } from '../src/editor/paste.js'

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

// 4) 撤销 / 重做命令及按钮可用状态
{
  const view = fakeView(EditorState.create({ doc: baseDoc(), schema: richSchema, plugins: [history()] }))
  check('初始无可撤销/重做', !richCanUndo(view) && !richCanRedo(view))
  view.dispatch(view.state.tr.insertText('abc'))
  check('键入后可撤销且不可重做', richCanUndo(view) && !richCanRedo(view) && view.state.doc.textContent === 'abc')
  check('撤销命令撤回键入', execRichCommand(view, 'undo') === true && view.state.doc.textContent === '' && richCanRedo(view))
  check('重做命令恢复键入', execRichCommand(view, 'redo') === true && view.state.doc.textContent === 'abc' && !richCanRedo(view))
}

if (fails) { console.error(`\n${fails} / ${total} 项失败`); process.exit(1) }
console.log(`\neditor block ok（${total} 项）`)
