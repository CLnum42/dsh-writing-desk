// 回归测试（纯 Node）：规划稿「素材引用块」的渲染与解析。
//  1) 编辑器 schema.toDOM：note_ref / anno_ref / chat_ref 输出「类型图标 + 单行标题 + 弱色来源」三段（与静态回退同一结构）；
//  2) parseDOM 只读 data-* 属性：DOM 里文字是 图标+标题+来源 拼在一起，回退 textContent 会把来源拼进标题；
//     旧版只带 data-*-label 的 DOM 仍按属性解析；
//  3) 静态回退 boardPlanStaticBlock 同样产出三段结构（无富文本运行时 / 测试环境与真机一致）。
//
// 运行：node scripts/client-board-link-render-test.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { richSchema } from '../src/editor/schema.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
let fails = 0
let total = 0
function check(name, cond, detail) {
  total++
  if (cond) { console.log('ok   ' + name); return }
  fails++
  console.error('FAIL ' + name + (detail !== undefined ? '\n     got: ' + JSON.stringify(detail) : ''))
}

const nodes = richSchema.nodes

/* ── 1) schema.toDOM：三段结构 ── */
{
  const spec = nodes.note_ref.spec.toDOM(nodes.note_ref.create({ noteId: 'n1', label: '访谈笔记', source: '访谈闵福德 · p.12' }))
  check('note_ref toDOM：图标 + 标题 + 来源三段，data-note-* 属性齐全',
    spec[0] === 'span' && spec[1].class === 'wd-rd-note' && spec[1]['data-note-id'] === 'n1'
      && spec[1]['data-note-label'] === '访谈笔记' && spec[1]['data-note-source'] === '访谈闵福德 · p.12'
      && spec.length === 5
      && spec[2][1].class === 'wd-rd-ic' && spec[2][1]['aria-hidden'] === 'true'
      && spec[3][1].class === 'wd-rd-label' && spec[3][2] === '访谈笔记'
      && spec[4][1].class === 'wd-rd-src' && spec[4][2] === '访谈闵福德 · p.12',
    spec)
  const noSrc = nodes.note_ref.spec.toDOM(nodes.note_ref.create({ noteId: 'n1', label: '访谈笔记', source: '' }))
  check('note_ref toDOM：没有来源时只出图标 + 标题两段', noSrc.length === 4 && noSrc[2][1].class === 'wd-rd-ic' && noSrc[3][1].class === 'wd-rd-label', noSrc)

  const anno = nodes.anno_ref.spec.toDOM(nodes.anno_ref.create({ noteId: 'bb1', label: '“摘录首句”', key: 'ITEM1', locator: '12', annotationId: 'ANN1', source: '访谈闵福德 · p.12' }))
  check('anno_ref toDOM：摘录首句 + 来源两段，data-anno-source 落盘',
    anno.length === 5 && anno[1].class === 'wd-rd-anno' && anno[1]['data-anno-source'] === '访谈闵福德 · p.12'
      && anno[3][1].class === 'wd-rd-label' && anno[3][2] === '“摘录首句”'
      && anno[4][1].class === 'wd-rd-src' && anno[4][2] === '访谈闵福德 · p.12',
    anno)
  const chat = nodes.chat_ref.spec.toDOM(nodes.chat_ref.create({ chatId: 's1', label: '讨论提纲' }))
  check('chat_ref toDOM：图标 + 标题两段（对话没有来源）',
    chat.length === 4 && chat[2][1].class === 'wd-rd-ic' && chat[3][1].class === 'wd-rd-label' && chat[3][2] === '讨论提纲', chat)
}

/* ── 2) parseDOM：只读 data-* 属性，兼容旧结构 ── */
{
  const fakeDom = (attrs, textContent) => ({ getAttribute: k => (k in attrs ? attrs[k] : null), textContent: textContent || '' })
  const noteGet = nodes.note_ref.spec.parseDOM[0].getAttrs
  const fresh = noteGet(fakeDom({ 'data-note-id': 'n1', 'data-note-label': '访谈笔记', 'data-note-source': '访谈闵福德 · p.12' }, '访谈笔记访谈闵福德 · p.12'))
  check('note_ref parseDOM：label 取 data-note-label，不把 DOM 文本（标题 + 来源）拼进标题',
    fresh.noteId === 'n1' && fresh.label === '访谈笔记' && fresh.source === '访谈闵福德 · p.12', fresh)
  const legacy = noteGet(fakeDom({ 'data-note-ref': '1', 'data-note-id': 'n1', 'data-note-label': '旧版长标签' }, '旧版长标签'))
  check('note_ref parseDOM：旧版只带 data-note-label 的 DOM 仍按属性解析', legacy.label === '旧版长标签' && legacy.source === '', legacy)

  const annoGet = nodes.anno_ref.spec.parseDOM[0].getAttrs
  const annoFresh = annoGet(fakeDom({ 'data-anno-id': 'bb1', 'data-anno-label': '“摘录首句”', 'data-anno-key': 'ITEM1', 'data-anno-locator': '12', 'data-anno-annotation-id': 'ANN1', 'data-anno-source': '访谈闵福德 · p.12' }, '“摘录首句”访谈闵福德 · p.12'))
  check('anno_ref parseDOM：读 data-anno-source；旧版无 source 属性时不报错',
    annoFresh.source === '访谈闵福德 · p.12' && annoFresh.label === '“摘录首句”' && annoFresh.annotationId === 'ANN1'
      && annoGet(fakeDom({ 'data-anno-id': 'bb1', 'data-anno-label': '旧版' }, '旧版')).source === '',
    annoFresh)

  const chatGet = nodes.chat_ref.spec.parseDOM[0].getAttrs
  const chatParsed = chatGet(fakeDom({ 'data-chat-id': 's1', 'data-chat-label': '讨论提纲' }, '讨论提纲'))
  check('chat_ref parseDOM：对话标题取属性值', chatParsed.chatId === 's1' && chatParsed.label === '讨论提纲', chatParsed)
}

/* ── 3) 静态回退（boardPlanStaticBlock）三段结构与 schema 一致 ── */
{
  const src = fs.readFileSync(path.join(root, 'src', 'client', '19na1-board-plan-rich.js'), 'utf8')
  const extractFn = name => {
    const start = src.indexOf('function ' + name + '(')
    if (start < 0) throw new Error('missing function ' + name)
    let i = src.indexOf('{', start)
    let depth = 0
    for (; i < src.length; i++) {
      if (src[i] === '{') depth++
      else if (src[i] === '}') { depth--; if (depth === 0) return src.slice(start, i + 1) }
    }
    throw new Error('unterminated function ' + name)
  }
  const trCalls = []
  const tr = (key, vars) => { trCalls.push({ key, vars }); return key }
  const makeH = () => (tag, props, ...children) => {
    const el = {
      tag, attrs: {}, children: [], listeners: {},
      className: (props && props.class) || '',
      appendChild(c) { this.children.push(c); return c },
      addEventListener(t, fn) { (this.listeners[t] = this.listeners[t] || []).push(fn) },
      getAttribute(k) { return k in this.attrs ? this.attrs[k] : null },
    }
    for (const [k, v] of Object.entries(props || {})) if (v !== null && v !== undefined && v !== false) el.attrs[k] = v
    for (const c of children) {
      if (c === null || c === undefined) continue
      if (Array.isArray(c)) for (const x of c) el.appendChild(typeof x === 'string' ? { text: x } : x)
      else el.appendChild(typeof c === 'string' ? { text: c } : c)
    }
    return el
  }
  const body = extractFn('boardPlanRefChildren') + '\n' + extractFn('boardPlanStaticBlock')
  const wrapped = new Function('h', 'tr', 'isEnglish', 'boardPlanOpenNoteLink', 'boardPlanOpenChatLink', 'boardPlanOpenAnnoLink', 'boardPlanOpenCitationLink',
    `${body}\nreturn { boardPlanStaticBlock }`)
  const h = makeH()
  const block = wrapped(h, tr, () => false, () => {}, () => {}, () => {}, () => {}).boardPlanStaticBlock
  const doc = { type: 'doc', content: [{ type: 'paragraph', content: [
    { type: 'text', text: '规划正文。' },
    { type: 'hard_break' },
    { type: 'note_ref', attrs: { noteId: 'n1', label: '访谈笔记', source: '访谈闵福德 · p.12' } },
    { type: 'hard_break' },
    { type: 'anno_ref', attrs: { noteId: 'bb1', label: '“摘录首句”', key: 'ITEM1', locator: '12', annotationId: 'ANN1', source: '访谈闵福德 · p.12' } },
    { type: 'hard_break' },
    { type: 'chat_ref', attrs: { chatId: 's1', label: '讨论提纲' } },
  ] }] }
  const wrapEl = block(doc, 'board', 'c1', {})
  const find = (el, cls) => {
    if (!el || typeof el !== 'object') return null
    if (el.className && String(el.className).split(/\s+/).includes(cls)) return el
    for (const c of el.children || []) { const hit = find(c, cls); if (hit) return hit }
    return null
  }
  const kidsOf = el => (el.children || []).filter(c => c && c.tag)
  const textOf = el => !el ? '' : (el.text !== undefined ? el.text : (el.children || []).map(textOf).join(''))
  const noteEl = find(wrapEl, 'wd-rd-note')
  const noteKids = kidsOf(noteEl)
  check('静态回退 note_ref：图标 + 标题 + 来源三段，正文不再塞进链接',
    !!noteEl && noteKids.map(k => k.className).join(',') === 'wd-rd-ic,wd-rd-label,wd-rd-src'
      && textOf(noteKids[1]) === '访谈笔记' && textOf(noteKids[2]) === '访谈闵福德 · p.12'
      && noteEl.attrs['data-note-source'] === '访谈闵福德 · p.12',
    noteEl && noteKids.map(k => ({ c: k.className, t: textOf(k) })))
  const annoEl = find(wrapEl, 'wd-rd-anno')
  const annoKids = kidsOf(annoEl)
  check('静态回退 anno_ref：摘录首句 + 来源两段',
    !!annoEl && annoKids.map(k => k.className).join(',') === 'wd-rd-ic,wd-rd-label,wd-rd-src'
      && textOf(annoKids[1]) === '“摘录首句”' && textOf(annoKids[2]) === '访谈闵福德 · p.12',
    annoEl && annoKids.map(k => ({ c: k.className, t: textOf(k) })))
  const chatEl = find(wrapEl, 'wd-rd-chat')
  const chatKids = kidsOf(chatEl)
  check('静态回退 chat_ref：图标 + 标题两段',
    !!chatEl && chatKids.map(k => k.className).join(',') === 'wd-rd-ic,wd-rd-label' && textOf(chatKids[1]) === '讨论提纲',
    chatEl && chatKids.map(k => ({ c: k.className, t: textOf(k) })))
  check('静态回退引用块提示统一为「点击预览」口径（不再用「在右栏打开」的旧 tip）',
    trCalls.some(c => c.key === 'board.noteLink' && String(c.vars && c.vars.tip).startsWith('board.clickPreviewNoteReadOnly'))
      && trCalls.some(c => c.key === 'board.annotationReference' && c.vars && c.vars.tip === 'board.clickPreviewAnnotationCitationRead')
      && trCalls.some(c => c.key === 'board.chatLink' && c.vars && c.vars.tip === 'board.clickPreviewChatReadOnly'),
    trCalls.map(c => ({ k: c.key, tip: c.vars && c.vars.tip })))
}

if (fails) {
  console.error(`\n${fails} / ${total} 项失败`)
  process.exit(1)
}
console.log(`\nclient board link render ok（${total} 项）`)
