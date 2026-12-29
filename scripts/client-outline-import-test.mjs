// 回归测试（纯 Node）：导入大纲超过三级时，拍平后的结构必须真正进入待保存队列。
//
// 场景：POST /outline/import 落盘的是未拍平的服务端结构；客户端按本地层级上限拍平后，
// 同步基线应记录服务端原样结构，当前大纲换成拍平结构并触发 scheduleSave，
// 否则基线会把拍平结果当成已同步，后续保存检测不到结构差异，刷新后拍平就丢了。
//
// 运行：node scripts/client-outline-import-test.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { clampOutlineDepth } from '../src/shared/outline-core.js'
import { trZh } from './i18n-zh-test-util.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const fileSrc = fs.readFileSync(path.join(root, 'src', 'client', '13-actions-outline.js'), 'utf8')

let fails = 0
let total = 0
function check(name, cond, detail) {
  total++
  if (cond) { console.log('ok   ' + name); return }
  fails++
  console.error('FAIL ' + name + (detail !== undefined ? '\n     got: ' + JSON.stringify(detail) : ''))
}

function makeH(created) {
  function h(tag, attrs = {}, ...children) {
    const el = {
      tag,
      attrs: attrs || {},
      children: [],
      listeners: {},
      value: attrs && attrs.value != null ? String(attrs.value) : '',
      disabled: false,
      textContent: '',
      className: '',
      style: {},
      appendChild(c) { el.children.push(c); return c },
      addEventListener(type, fn) { (el.listeners[type] = el.listeners[type] || []).push(fn) },
    }
    for (const c of children) if (c !== null && c !== undefined) el.children.push(c)
    el.textContent = el.children.filter(c => typeof c === 'string').join('')
    if (tag === 'select' && !el.value) {
      const opt = el.children.find(c => c && c.tag === 'option')
      if (opt) el.value = opt.value
    }
    created.push(el)
    return el
  }
  return h
}

function treeDepth(nodes, d = 0) {
  let max = d
  for (const n of nodes || []) max = Math.max(max, treeDepth(n.children || [], d + 1))
  return max
}
function findById(nodes, id) {
  for (const n of nodes || []) {
    if (n.id === id) return n
    const hit = findById(n.children || [], id)
    if (hit) return hit
  }
  return null
}

async function runImport(serverChapters, markdown) {
  const created = []
  const h = makeH(created)
  const calls = {
    api: [], toast: [], modal: null, closeModal: 0, scheduleSave: 0, saveState: [], undoToast: null,
    syncedSnapshot: null, refreshChapterView: 0, clearedCache: 0,
  }
  const S = {
    data: { project: { id: 'p1' }, outline: [], outlineRevision: 8, selectedChapterId: 'c1' },
    ui: {},
    transient: {},
  }
  const factory = new Function(
    'S', 'h', 'projectIsArchived', 'toast', 'showModal', 'closeModal', 'flushSave', 'api',
    'outlineStructureNodes', 'clampOutlineDepth', 'setOutlineData', 'clearWordCountCache', 'markOutlineSynced',
    'scheduleSave', 'setSaveState', 'findChapter', 'flatten', 'refreshChapterView', 'tr',
    `${fileSrc}\nreturn { openImportOutlineModal, undoOutlineImport }`,
  )
  const q = factory(
    S, h,
    () => false,
    (msg, kind, opts) => { const item = { msg, kind, opts }; calls.toast.push(item); if (opts && opts.action && opts.action.label === '撤销导入') calls.undoToast = item },
    opts => { calls.modal = opts },
    () => { calls.closeModal++ },
    async () => true,
    async (p, o) => {
      calls.api.push({ method: o.method, path: p, body: JSON.parse(JSON.stringify(o.body || {})) })
      return { chapters: JSON.parse(JSON.stringify(serverChapters)), imported: 4, revision: 9 }
    },
    nodes => JSON.parse(JSON.stringify(nodes || [])),
    clampOutlineDepth,
    nodes => { S.data.outline = nodes },
    () => { calls.clearedCache++ },
    () => { calls.syncedSnapshot = JSON.parse(JSON.stringify(S.data.outline)) },
    () => { calls.scheduleSave++ },
    st => { calls.saveState.push(st) },
    (nodes, id) => findById(nodes, id) ? { node: findById(nodes, id) } : null,
    nodes => { const out = []; const walk = (list, depth) => { for (const n of list || []) { out.push({ node: n, depth }); walk(n.children || [], depth + 1) } }; walk(nodes, 0); return out },
    () => { calls.refreshChapterView++ },
    trZh,
  )
  q.openImportOutlineModal()
  const ta = created.find(e => e.tag === 'textarea')
  const okBtn = created.find(e => e.tag === 'button' && e.textContent.includes('导入大纲'))
  ta.value = markdown
  const ret = okBtn.listeners.click[0]({})
  if (ret && typeof ret.then === 'function') await ret
  return { S, calls, q }
}

/* ── 超过三级：服务端原样结构作为基线，当前结构拍平并排队保存 ── */
{
  const serverChapters = [
    { id: 'c1', title: '一级', children: [
      { id: 'c2', title: '二级', children: [
        { id: 'c3', title: '三级', children: [
          { id: 'c4', title: '四级', children: [] },
        ] },
      ] },
    ] },
  ]
  const { S, calls } = await runImport(serverChapters, '# 一级\n## 二级\n### 三级\n#### 四级')
  const syncedNode = calls.syncedSnapshot && findById(calls.syncedSnapshot, 'c4')
  check('导入大纲（超三级）：同步基线保留服务端未拍平结构（c4 仍在 c3 下）',
    !!syncedNode && calls.syncedSnapshot[0].children[0].children[0].children[0].id === 'c4',
    calls.syncedSnapshot)
  check('导入大纲（超三级）：当前大纲已拍平到三级（最大深度 2 层嵌套），且触发 scheduleSave 持久化',
    treeDepth(S.data.outline) === 3 && S.data.outline[0].children[0].children.map(n => n.id).sort().join(',') === 'c3,c4'
      && calls.scheduleSave === 1 && S.data.outlineRevision === 9,
    { depth: treeDepth(S.data.outline), outline: S.data.outline, scheduled: calls.scheduleSave, rev: S.data.outlineRevision })
  check('导入大纲（超三级）：关闭弹窗并提示拍平章节数',
    calls.closeModal === 1 && calls.toast.some(t => String(t.msg).includes('1 个超过三级的章节已拍平到第三层')),
    { closeModal: calls.closeModal, toast: calls.toast })
}

/* ── 未超过三级：不需要再保存，基线即当前结构 ── */
{
  const serverChapters = [
    { id: 'c1', title: '一级', children: [
      { id: 'c2', title: '二级', children: [{ id: 'c3', title: '三级', children: [] }] },
    ] },
  ]
  const { S, calls } = await runImport(serverChapters, '# 一级\n## 二级\n### 三级')
  check('导入大纲（未超三级）：不触发额外保存，同步基线与当前大纲一致',
    calls.scheduleSave === 0 && treeDepth(S.data.outline) === 3 && treeDepth(calls.syncedSnapshot) === 3
      && calls.toast.some(t => String(t.msg).includes('已导入 4 个一级章节') && !String(t.msg).includes('拍平')),
    { scheduled: calls.scheduleSave, toast: calls.toast })
  check('导入大纲：即使原大纲为空，toast 也带 12 秒「撤销导入」动作',
    !!calls.undoToast && calls.undoToast.opts.duration === 12000 && typeof calls.undoToast.opts.action.onClick === 'function',
    calls.undoToast)
  if (calls.undoToast && calls.undoToast.opts.action.onClick) {
    await calls.undoToast.opts.action.onClick()
    const put = calls.api.find(a => a.method === 'PUT' && a.path === '/projects/p1/outline')
    check('撤销导入：PUT 回导入前空大纲并提示已撤销',
      !!put && Array.isArray(put.body.chapters) && put.body.chapters.length === 0
        && calls.toast.some(t => String(t.msg).includes('已撤销导入')),
      { put, toast: calls.toast })
  }
}

if (fails) {
  console.error(`\n${fails} / ${total} 项失败`)
  process.exit(1)
}
console.log(`\nclient outline import ok（${total} 项）`)