#!/usr/bin/env node
// UI 文案显式语义 tr() 与禁止拼中文片段零豁免护栏。
// 规则（对应 AGENTS.md「多语言与界面文案」）：
//   1) 全部非样式客户端文件的 UI 文案必须显式 tr('domain.key')，scanUiStrings 结果必须为 0（无基线豁免文件）；
//   2) UI 位置禁止拼接未翻译中文片段（'前缀 ' + x、含中文静态片段的 `${...}` 模板）；tr('整句 {n}', { n }) 允许；
//   3) 旧路径文件（i18n-en 词典/规则、02b DOM 补丁、i18n-ui-baseline.json）不得重新出现。
//
// 用法：node scripts/i18n-ui-guard-test.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { scanUiStrings } from './i18n-ui-guard.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

let total = 0
let fails = 0
function check(name, cond, detail) {
  total++
  if (cond) { console.log('ok   ' + name); return }
  fails++
  console.error('FAIL ' + name + (detail ? `\n     ${detail}` : ''))
}

/* ── 1. 扫描器自测：正反例 ── */
{
  const passCases = [
    "h('div', tr('nav.all'))",
    "h('div', { title: tr('nav.deleteChapter'), placeholder: tr('libChats.searchChats') }, tr('editor.body'))",
    "h('span', tr('export.words', { n }))",
    "h('div', tr('nav.all') + tr('export.words', { n }))",
    "h('span', `${tr('nav.all')} ${n}`)",
    "const prompt = '请总结下面这段话：' + text",
    "// h('div', '注释里的中文')\nh('div', tr('nav.all'))",
    "/* h('div', '块注释') */\nconst re = /删除章节/; h('div', tr('nav.all'))",
    "tr('lib.ref.citeCount', { label: '全部' })",
    "h('div', { class: '中文类名' }, tag)",
    "h('div', '#' + tag)",
  ]
  const badPass = passCases.filter(s => scanUiStrings(s).length > 0)
    .map(s => `${s} -> ${JSON.stringify(scanUiStrings(s))}`)
  check('扫描器不误报已语义 tr()、分段 tr() 拼接、非 UI 字符串、注释与正则', badPass.length === 0, badPass.slice(0, 5).join('\n     '))

  const failCases = [
    ["h('div', '未翻译按钮')", 1, 'bare'],
    ["h('button', { title: '中文提示' }, '中文标签')", 2, 'bare'],
    ["el.textContent = '裸赋值文案'", 1, 'bare'],
    ["el.setAttribute('aria-label', '中文无障碍标签')", 1, 'bare'],
    ["showModal({ title: '弹窗标题', message: '弹窗正文' })", 2, 'bare'],
    ["h('label', '请输入「' + expected + '」以确认')", 1, 'concat'],
    ["h('span', `共 ${n} 条`)", 1, 'concat'],
    ["h('div', `${n} 篇 · 共 ${m} 字`)", 1, 'concat'],
  ]
  const badFail = []
  for (const [s, wantN, wantKind] of failCases) {
    const got = scanUiStrings(s)
    if (got.length !== wantN || got.some(g => g.kind !== wantKind)) badFail.push(`${s} -> ${JSON.stringify(got)}`)
  }
  check('扫描器稳定检出裸中文 UI 文案与中文片段拼接', badFail.length === 0, badFail.slice(0, 5).join('\n     '))
}

/* ── 2. 退役旧路径文件不得复活 ── */
{
  const retired = [
    'src/shared/i18n-en.js',
    'src/shared/i18n-en-patterns.js',
    'src/client/02b-i18n-dom.js',
    'scripts/i18n-ui-baseline.json',
  ]
  const present = retired.filter(f => fs.existsSync(path.join(root, f)))
  check('中文原文旧词典 / 规则、02b DOM 补丁与基线豁免文件不存在', present.length === 0, present.join('\n     '))
}

/* ── 3. src/client 全量零豁免（无基线） ── */
const dir = path.join(root, 'src/client')
const files = fs.readdirSync(dir).filter(n => n.endsWith('.js') && !n.includes('styles')).sort()
const violations = []
let findingCount = 0
for (const f of files) {
  const list = scanUiStrings(fs.readFileSync(path.join(dir, f), 'utf8'))
  findingCount += list.length
  for (const item of list.slice(0, 3)) violations.push(`${f}: ${item.kind} ${String(item.key).slice(0, 80)}`)
}
check('全部非样式客户端文件零未显式 tr() 的中文 UI 文案与中文片段拼接（全量零豁免，无基线文件）',
  findingCount === 0, violations.slice(0, 12).join('\n     '))

if (fails > 0) {
  console.error(`\n${fails} 项失败 / 共 ${total} 项`)
  process.exit(1)
}
console.log(`\ni18n ui guard ok（${total} 项；全量零豁免）`)
