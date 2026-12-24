// 回归测试（纯 Node）：AI 生成 / 修订的旧流迟到回调不能污染新预览，也不能清掉新请求的停止控制器。
//
// 运行：node scripts/client-ai-preview-test.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const fileSrc = fs.readFileSync(path.join(root, 'src', 'client', '15-actions-ai.js'), 'utf8')
const src = `${fileSrc}\nreturn { startGenerate, reviseSelection, stopGeneration }`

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
  const factory = new Function(
    'S', 'requireModel', 'toast', 'findChapter', 'chapterWords', 'confirmDialog', 'aiModelLabel',
    'refreshRegions', 'postSse', 'countWords', 'els', 'getAiInstructionForChapter', 'openRevisePrompt',
    'citationMarkerParts', 'formatCitationPreviewText', 'previewFullDraft', 'snapshotPrev',
    src,
  )
  const q = factory(
    S,
    () => true,
    (msg, kind) => { toasts.push({ msg, kind }) },
    (outline, id) => ({ node: { id, title: '章节' + id, draft: '这是正文内容' } }),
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
  )
  return { S, q, calls, toasts }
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

if (fails) {
  console.error(`\n${fails} / ${total} 项失败`)
  process.exit(1)
}
console.log(`\nclient ai preview ok（${total} 项）`)