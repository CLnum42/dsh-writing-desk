// 回归测试（纯 Node）：AI 生成 / 修订的旧流迟到回调不能污染新预览，也不能清掉新请求的停止控制器。
//
// 运行：node scripts/client-ai-preview-test.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { trZh } from './i18n-zh-test-util.mjs'
import { AI_REVISE_PRESET_INSTRUCTIONS } from '../src/shared/writing-ai-actions.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const fileSrc = fs.readFileSync(path.join(root, 'src', 'client', '15-actions-ai.js'), 'utf8')
const src = `${fileSrc}\nreturn { startGenerate, reviseSelection, stopGeneration, applyPreview }`

let fails = 0
let total = 0
function check(name, cond, detail) {
  total++
  if (cond) { console.log('ok   ' + name); return }
  fails++
  console.error('FAIL ' + name + (detail !== undefined ? '\n     got: ' + JSON.stringify(detail) : ''))
}

const tick = () => new Promise(r => setTimeout(r, 0))

function makeHarness() {
  const calls = []
  const S = {
    data: { project: { id: 'p1' }, outline: [], models: [] },
    ui: { model: { provider: 'prov', model: 'mod' }, mode: 'write', selectedChapterId: 'c1' },
    transient: {},
    cache: {},
  }
  const toasts = []
  const postSse = (p, body, signal, onEvent) => new Promise((resolve, reject) => {
    calls.push({ p, body, signal, onEvent, resolve, reject })
  })
  const apiCalls = []
  let apiImpl = async () => ({ version: { id: 'v1' }, versions: [] })
  const findChapter = (outline, id) => {
    const walk = list => {
      for (let i = 0; i < (list || []).length; i++) {
        const node = list[i]
        if (node && node.id === id) return { node, parent: null, siblings: list, index: i, depth: 0 }
        if (node && node.children && node.children.length) { const hit = walk(node.children); if (hit) return hit }
      }
      return null
    }
    return walk(outline) || { node: { id, title: '章节' + id, draft: '这是正文内容' }, parent: null, siblings: [], index: 0, depth: 0 }
  }
  const factory = new Function(
    'S', 'requireModel', 'toast', 'findChapter', 'chapterWords', 'confirmDialog', 'aiModelLabel',
    'refreshRegions', 'postSse', 'countWords', 'els', 'getAiInstructionForChapter', 'openRevisePrompt',
    'citationMarkerParts', 'formatCitationPreviewText', 'previewFullDraft', 'snapshotPrev',
    'api', 'flushSave', 'newChapter', 'saveOutlineNow', 'refreshChapterView', 'refreshRichCitationsInDom', 'syncRichToolbarForChapter',
    'tr', 'AI_REVISE_PRESET_INSTRUCTIONS',
    src,
  )
  const q = factory(
    S,
    () => true,
    (msg, kind, opts) => { toasts.push({ msg, kind, opts }) },
    findChapter,
    node => String(node.draft || '').length,
    async () => true,
    () => '模型',
    () => {},
    postSse,
    s => String(s || '').length,
    {},
    () => '',
    () => {},
    () => ({ keys: [] }),
    s => String(s || ''),
    () => ({}),
    () => null,
    (p, o = {}) => { apiCalls.push({ p, o }); return apiImpl(p, o) },
    async () => true,
    (title) => ({ id: 'c_new_' + (apiCalls.length + 1), title, draft: '', children: [] }),
    async () => true,
    () => {},
    () => {},
    () => {},
    trZh, AI_REVISE_PRESET_INSTRUCTIONS,
  )
  return { S, q, calls, toasts, apiCalls, setApi: fn => { apiImpl = fn } }
}

/* ── 1）旧生成请求在预览被放弃后迟到失败：不能改新预览、不能清掉新 abort 控制器 ── */
{
  const { S, q, calls } = makeHarness()
  const pr1 = q.startGenerate('c1', { mode: 'continue' })
  await tick()
  const p1 = S.transient.preview
  const ctrl1 = S.transient.abort
  check('首次生成：进入流式状态并绑定 abort 控制器', !!p1 && p1.streaming === true && !!ctrl1 && calls.length === 1)

  // 模拟预览被清空（如切项目/切视图）后立刻开始新一次生成
  S.transient.preview = null
  const pr2 = q.startGenerate('c2', { mode: 'continue' })
  await tick()
  const p2 = S.transient.preview
  const ctrl2 = S.transient.abort
  check('新生成开始时会中止上一路遗留请求，并绑定新的控制器',
    calls.length === 2 && ctrl1.signal.aborted === true && ctrl2 && ctrl2 !== ctrl1 && S.transient.preview !== p1)

  // 旧请求迟到的 delta / AbortError
  calls[0].onEvent({ type: 'delta', text: 'OLD' })
  check('旧请求迟到 delta 不写入新预览', p2.text === '', { text: p2.text })

  const ae = new Error('aborted'); ae.name = 'AbortError'
  calls[0].reject(ae)
  const r1 = await pr1
  check('旧请求迟到 AbortError：新预览仍保持流式、未被标 aborted、控制器仍在',
    r1 === null && p2.streaming === true && p2.aborted !== true && S.transient.abort === ctrl2 && p2.error === null,
    { r1, streaming: p2.streaming, aborted: p2.aborted, sameCtrl: S.transient.abort === ctrl2 })

  // 新请求正常停止与收尾
  q.stopGeneration()
  check('旧请求结束后新请求仍可被「停止」中止', ctrl2.signal.aborted === true)
  calls[1].onEvent({ type: 'delta', text: 'NEW' })
  calls[1].onEvent({ type: 'done', text: 'NEWFINAL' })
  calls[1].resolve()
  const r2 = await pr2
  check('新请求正常完成：写入自己的最终文本并结束流式',
    r2 === 'NEWFINAL' && p2.text === 'NEWFINAL' && p2.streaming === false && S.transient.abort === null,
    { r2, text: p2.text, streaming: p2.streaming, abort: S.transient.abort })
}

/* ── 2）旧生成请求迟到成功：不能用旧结果覆盖新预览 ── */
{
  const { S, q, calls } = makeHarness()
  const pr1 = q.startGenerate('c1', { mode: 'continue' })
  await tick()
  S.transient.preview = null
  const pr2 = q.startGenerate('c2', { mode: 'continue' })
  await tick()
  const p2 = S.transient.preview
  calls[0].onEvent({ type: 'done', text: 'OLD-FINAL' })
  calls[0].resolve()
  const r1 = await pr1
  check('旧请求迟到成功：返回 null，且新预览文本 / 流式状态 / 控制器不受影响',
    r1 === null && p2.text === '' && p2.streaming === true && p2.final === null && S.transient.abort !== null,
    { r1, text: p2.text, streaming: p2.streaming, final: p2.final })
  calls[1].resolve()
  await pr2
}

/* ── 3）修订请求同样隔离：旧修订迟到失败不污染新生成预览 ── */
{
  const { S, q, calls } = makeHarness()
  const sel = { chapterId: 'c1', start: 0, end: 6, text: '这是正文内容', draft: '这是正文内容' }
  const pr1 = q.reviseSelection('polish', { sel })
  await tick()
  const p1 = S.transient.preview
  const ctrl1 = S.transient.abort
  check('首次修订：进入流式预览并调用修订接口', !!p1 && p1.kind === 'revise' && !!ctrl1 && calls[0].p === '/projects/p1/revise')

  S.transient.preview = null
  const pr2 = q.startGenerate('c2', { mode: 'continue' })
  await tick()
  const p2 = S.transient.preview
  const ctrl2 = S.transient.abort
  calls[0].onEvent({ type: 'delta', text: 'OLD-REV' })
  const ae = new Error('aborted'); ae.name = 'AbortError'
  calls[0].reject(ae)
  await pr1
  await tick()
  check('旧修订迟到失败：新生成预览未被改写、仍为流式且保留自己的控制器',
    p2.text === '' && p2.streaming === true && p2.aborted !== true && S.transient.abort === ctrl2 && S.transient.preview === p2,
    { text: p2.text, streaming: p2.streaming, aborted: p2.aborted, ctrlSame: S.transient.abort === ctrl2 })
  calls[1].resolve()
  await pr2
}

/* ── 4）BE-2：应用预览期间同步上锁，双击 / 重入不会应用两次 ── */
{
  const { S, q, apiCalls, toasts, setApi } = makeHarness()
  S.data.outline = [{ id: 'c1', title: '第一章', draft: '原正文', children: [] }]
  let releaseSnap = null
  setApi(async () => {
    await new Promise(r => { releaseSnap = r })
    return { version: { id: 'v1' }, versions: [] }
  })
  S.transient.preview = { chapterId: 'c1', kind: 'generate', mode: 'continue', text: '新内容', streaming: false, showPrev: false }
  const p = S.transient.preview
  const first = q.applyPreview('append')
  await tick()
  check('BE-2：应用开始后立即置 _applying 锁，并已发出快照请求', p._applying === true && apiCalls.length === 1, { applying: p._applying, api: apiCalls.length })
  const t0 = toasts.length
  await q.applyPreview('append')   // 模拟双击 / 连点
  check('BE-2：写入在途时再次点击直接返回，不重复发快照、不重复写入',
    apiCalls.length === 1 && p._applying === true && toasts.length === t0 && S.data.outline[0].draft === '原正文',
    { api: apiCalls.length, toasts: toasts.slice(t0), draft: S.data.outline[0].draft })
  releaseSnap()
  await first
  check('BE-2：首个应用完成后只写一次并解锁 _applying',
    p._applying === false && S.data.outline[0].draft === '原正文\n\n新内容' && apiCalls.length === 1 && S.transient.preview === null,
    { applying: p._applying, draft: S.data.outline[0].draft, preview: S.transient.preview })
}

/* ── 5）BE-5：快照在途时用户继续编辑 / 章节被换掉，写入前重新采样并校验节点同一性 ── */
{
  const { S, q, toasts, setApi } = makeHarness()
  S.data.outline = [{ id: 'c1', title: '第一章', draft: '原正文', children: [] }]
  let releaseSnap = null
  setApi(async () => {
    await new Promise(r => { releaseSnap = r })
    return { version: { id: 'v2' }, versions: [] }
  })
  S.transient.preview = { chapterId: 'c1', kind: 'generate', mode: 'continue', text: '追加段', streaming: false, showPrev: false }
  const first = q.applyPreview('append')
  await tick()
  S.data.outline[0].draft = '快照期间用户手改的正文'
  releaseSnap()
  await first
  check('BE-5：快照返回后用最新正文重新拼装，不覆盖快照期间的手改内容',
    S.data.outline[0].draft === '快照期间用户手改的正文\n\n追加段', { draft: S.data.outline[0].draft })
}
{
  const { S, q, toasts, setApi } = makeHarness()
  S.data.outline = [{ id: 'c1', title: '第一章', draft: '原正文', children: [] }]
  let releaseSnap = null
  setApi(async () => {
    await new Promise(r => { releaseSnap = r })
    return { version: { id: 'v3' }, versions: [] }
  })
  S.transient.preview = { chapterId: 'c1', kind: 'generate', mode: 'continue', text: '不该写入', streaming: false, showPrev: false }
  const first = q.applyPreview('append')
  await tick()
  S.data.outline[0] = { id: 'c1', title: '第一章', draft: '被别处恢复的新节点', children: [] }   // 节点被移走 / 替换
  const t0 = toasts.length
  releaseSnap()
  await first
  check('BE-5：快照在途时章节节点被替换，写入前校验失败，不写入新节点并提示重新生成',
    S.data.outline[0].draft === '被别处恢复的新节点' && toasts.slice(t0).some(t => /章节已发生变化/.test(t.msg)),
    { draft: S.data.outline[0].draft, toasts: toasts.slice(t0) })
}

if (fails) {
  console.error(`\n${fails} / ${total} 项失败`)
  process.exit(1)
}
console.log(`\nclient ai preview ok（${total} 项）`)