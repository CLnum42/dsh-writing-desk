// 回归测试（纯 Node）：② 大纲规划稿里点击对话链接，应与笔记 / 批注链接一样走 openLibDetail，
// 先落盘当前笔记再切详情；不能直接覆盖 S.ui.libDetail 绕过自动保存。
//
// 运行：node scripts/client-board-chat-link-test.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { trZh } from './i18n-zh-test-util.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const fileSrc = fs.readFileSync(path.join(root, 'src', 'client', '19na4-board-plan-rich.js'), 'utf8')
  + '\n' + fs.readFileSync(path.join(root, 'src', 'client', '19na1-board-plan-rich.js'), 'utf8')
const factory = new Function(
  'S', 'libChatsWorkspace', 'openDetailDrawer', 'openLibDetail', 'saveUiPrefs', 'refreshRegion', 'toast', 'openReferencePeek', 'tr',
  `${fileSrc}\nreturn { boardPlanOpenChatLink }`,
)

let fails = 0
let total = 0
function check(name, cond, detail) {
  total++
  if (cond) { console.log('ok   ' + name); return }
  fails++
  console.error('FAIL ' + name + (detail !== undefined ? '\n     got: ' + JSON.stringify(detail) : ''))
}

function makeHarness() {
  const calls = { openLib: [], drawer: [], refPeek: [], toast: [], savePrefs: 0, refresh: 0 }
  const S = {
    data: { project: { id: 'p1' } },
    ui: {
      mode: 'library', noteView: 'board', libDetail: { kind: 'note', id: 'n1' },
      boardPoolKind: 'notes', rightOpen: true,
    },
    transient: { panePrefs: { right: true }, libDetailState: { dirty: true } },
  }
  const api = factory(
    S,
    () => ({ sessions: [{ id: 's1', title: '讨论提纲' }] }),
    (kind, id, opts) => { calls.drawer.push({ kind, id, opts }) },
    async (kind, id, opts) => {
      // openLibDetail 内部会先 flushLibDetailNote() 再换详情；这里记录调用时旧详情仍在，证明没被绕过
      calls.openLib.push({ kind, id, opts, prev: S.ui.libDetail && S.ui.libDetail.kind + ':' + S.ui.libDetail.id })
      S.ui.libDetail = { kind, id }
      return true
    },
    () => { calls.savePrefs++ },
    () => { calls.refresh++ },
    (msg, kind) => { calls.toast.push({ msg, kind }) },
    opts => { calls.refPeek.push(opts) },
    trZh,
  )
  return { S, api, calls }
}

/* ── 1）② 大纲里点对话链接：先弹只读预览浮层，「打开详情」才走 openLibDetail（内部先落盘当前笔记），并把材料池类型切到对话 ── */
{
  const { S, api, calls } = makeHarness()
  api.boardPlanOpenChatLink({ chatId: 's1' }, 'board')
  const peek = calls.refPeek[0]
  check('大纲点对话链接：先弹只读预览浮层，不直接切详情也不动右栏素材池',
    calls.refPeek.length === 1 && !!peek && peek.kind === 'chat' && peek.session && peek.session.id === 's1'
      && calls.openLib.length === 0 && S.ui.libDetail.kind === 'note' && S.ui.boardPoolKind === 'notes',
    { calls, ui: S.ui })
  if (peek && typeof peek.onOpenDetail === 'function') peek.onOpenDetail()
  const c = calls.openLib[0]
  check('浮层「打开详情」：走 openLibDetail(chat, s1, keepBoard)，调用前旧笔记详情仍在（未被直接覆盖）',
    calls.openLib.length === 1 && !!c && c.kind === 'chat' && c.id === 's1'
      && c.opts && c.opts.keepBoard === true && c.prev === 'note:n1'
      && S.ui.libDetail.kind === 'chat' && S.ui.libDetail.id === 's1' && S.ui.boardPoolKind === 'chats',
    { calls, ui: S.ui })
  check('浮层「打开详情」：不绕过去走旧的直接赋值分支（不额外刷新整页）',
    calls.refresh === 0 && calls.savePrefs === 0, calls)
}

/* ── 2）③ 章节 / ④ 全稿里的规划稿（material）：先弹只读参考浮层，点「打开详情」才切 ② 右栏 ── */
{
  const { S, api, calls } = makeHarness()
  api.boardPlanOpenChatLink({ chatId: 's1' }, 'material')
  const peek = calls.refPeek[0]
  check('章节右栏规划点对话链接：先弹只读参考浮层（不直接走详情）',
    calls.refPeek.length === 1 && !!peek && peek.kind === 'chat' && peek.session && peek.session.id === 's1'
      && calls.drawer.length === 0 && calls.openLib.length === 0 && S.ui.libDetail.kind === 'note',
    calls)
  if (peek && typeof peek.onOpenDetail === 'function') peek.onOpenDetail()
  check('浮层里点「打开详情」：就地侧滑对话详情抽屉（不换视图、不开 ② 详情卡）',
    calls.drawer.length === 1 && calls.drawer[0].kind === 'chat' && calls.drawer[0].id === 's1'
      && calls.openLib.length === 0 && S.ui.libDetail.kind === 'note',
    calls)
}

/* ── 3）对话已不存在：只提示，不改详情也不切页签 ── */
{
  const { S, api, calls } = makeHarness()
  api.boardPlanOpenChatLink({ chatId: 'missing' }, 'board')
  check('对话不存在：提示且不改当前详情与材料池类型',
    calls.toast.length === 1 && String(calls.toast[0].msg).includes('对话已不存在')
      && calls.openLib.length === 0 && S.ui.libDetail.kind === 'note' && S.ui.boardPoolKind === 'notes',
    { calls, ui: S.ui })
}

/* ── 4）缺 chatId：直接忽略，不发提示、不切详情 ── */
{
  const { S, api, calls } = makeHarness()
  api.boardPlanOpenChatLink({}, 'board')
  check('缺 chatId：忽略且不产生任何调用',
    calls.toast.length === 0 && calls.openLib.length === 0 && calls.drawer.length === 0
      && S.ui.libDetail.kind === 'note',
    calls)
}

if (fails) {
  console.error(`\n${fails} / ${total} 项失败`)
  process.exit(1)
}
console.log(`\nclient board chat link ok（${total} 项）`)