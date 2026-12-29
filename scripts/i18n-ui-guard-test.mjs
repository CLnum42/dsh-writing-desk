#!/usr/bin/env node
// UI 文案显式 tr() 与禁止拼中文片段护栏 + i18n-en 数据/规则分离护栏。
// 规则（对应 AGENTS.md「多语言与界面文案」）：
//   1) 新 UI 文案必须显式 tr('完整句子', { ... })（或 tn()），不再新增依赖 applyI18nDom 兜底的中文裸串；
//      存量裸串登记在 scripts/i18n-ui-baseline.json，只许减少不许增加，基线也不许留已修复的过期项。
//   2) UI 位置禁止拼接未翻译中文片段（'前缀 ' + x、含中文静态片段的 `${...}` 模板）；
//      tr('整句 {n}', { n }) 或各段先 tr() 再拼接（tr(A) + tr(B)）允许。
//   3) src/shared/i18n-en.js 只放纯文案键值映射 I18N_EN；动态正则规则只放 src/shared/i18n-en-patterns.js。
//
// 用法：
//   node scripts/i18n-ui-guard-test.mjs                  正常检查
//   node scripts/i18n-ui-guard-test.mjs --write-baseline 修复存量裸串后收缩基线（若基线变大则拒绝写入）
//   node scripts/i18n-ui-guard-test.mjs --init-baseline  首次初始化基线（日常禁止用其绕过检查）
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { scanUiStrings } from './i18n-ui-guard.mjs'
import { I18N_EN } from '../src/shared/i18n-en.js'
import { I18N_EN_PATTERNS } from '../src/shared/i18n-en-patterns.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const baselinePath = path.join(root, 'scripts/i18n-ui-baseline.json')
const args = new Set(process.argv.slice(2))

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
    "h('div', tr('全部'))",
    "h('div', { title: tr('删除章节'), placeholder: tr('搜索笔记') }, tr('正文'))",
    "h('span', tr('已写 {n} 字', { n }))",
    "h('div', tr('基础说明') + tr('字数提示'))",
    "h('span', `${tr('全部')} ${n}`)",
    "const prompt = '请总结下面这段话：' + text",
    "// h('div', '注释里的中文')\nh('div', tr('好'))",
    "/* h('div', '块注释') */\nconst re = /删除章节/; h('div', tr('好'))",
    "tr('当前文献库：{label}', { label: '全部' })",
    "h('div', { class: '中文类名' }, tag)",
    "h('div', '#' + tag)",
  ]
  const badPass = passCases.filter(s => scanUiStrings(s).length > 0)
    .map(s => `${s} -> ${JSON.stringify(scanUiStrings(s))}`)
  check('扫描器不误报已 tr()、分段 tr() 拼接、非 UI 字符串、注释与正则', badPass.length === 0, badPass.slice(0, 5).join('\n     '))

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

/* ── 2. i18n-en 纯文案词典与正则规则分离 ── */
{
  const dictSrc = fs.readFileSync(path.join(root, 'src/shared/i18n-en.js'), 'utf8')
  const patSrc = fs.readFileSync(path.join(root, 'src/shared/i18n-en-patterns.js'), 'utf8')
  const dictExports = dictSrc.match(/^export\s+/gm) || []
  const patExports = patSrc.match(/^export\s+/gm) || []
  check('i18n-en.js 只导出纯文案键值 I18N_EN（不含正则或函数定义）',
    dictExports.length === 1 && /^export const I18N_EN = \{/m.test(dictSrc)
      && !/^export\s+(function|const\s+I18N_EN_PATTERNS)/m.test(dictSrc)
      && !/\bnew RegExp\s*\(|=>/.test(dictSrc)
      && Object.values(I18N_EN).every(v => typeof v === 'string' && v.trim().length > 0))
  check('i18n-en-patterns.js 只导出 I18N_EN_PATTERNS 正则规则且与词典分离',
    patExports.length === 1 && /^export const I18N_EN_PATTERNS = \[/m.test(patSrc)
      && I18N_EN_PATTERNS.length > 0 && I18N_EN_PATTERNS.every(r => Array.isArray(r) && r[0] instanceof RegExp && (typeof r[1] === 'string' || typeof r[1] === 'function'))
      && !dictSrc.includes('I18N_EN_PATTERNS'))
}

/* ── 3. src/client 存量基线只减不增 ── */
function collectCurrent() {
  const dir = path.join(root, 'src/client')
  const files = fs.readdirSync(dir).filter(n => n.endsWith('.js') && !n.includes('styles')).sort()
  const result = {}
  for (const f of files) {
    const list = scanUiStrings(fs.readFileSync(path.join(dir, f), 'utf8'))
    if (!list.length) continue
    const map = {}
    for (const item of list) {
      const k = `${item.kind}\t${item.key}`
      map[k] = (map[k] || 0) + 1
    }
    result[`src/client/${f}`] = map
  }
  return result
}

function readBaseline() {
  if (!fs.existsSync(baselinePath)) return { files: {} }
  const data = JSON.parse(fs.readFileSync(baselinePath, 'utf8'))
  return data && typeof data.files === 'object' && data.files ? data : { files: {} }
}

function writeBaseline(files) {
  const clean = {}
  for (const f of Object.keys(files).sort()) {
    const keys = Object.keys(files[f]).filter(k => files[f][k] > 0).sort()
    if (!keys.length) continue
    clean[f] = {}
    for (const k of keys) clean[f][k] = files[f][k]
  }
  const payload = {
    _note: '存量未显式 tr() 的 UI 文案与中文片段拼接基线，只许减少不许增加；修复后运行 node scripts/i18n-ui-guard-test.mjs --write-baseline 收缩。',
    files: clean,
  }
  fs.writeFileSync(baselinePath, JSON.stringify(payload, null, 2) + '\n', 'utf8')
}

const current = collectCurrent()
const sumCount = files => Object.values(files).reduce((s, m) => s + Object.values(m).reduce((a, b) => a + b, 0), 0)

if (args.has('--init-baseline')) {
  if (fs.existsSync(baselinePath)) { console.error('基线文件已存在，拒绝用 --init-baseline 覆盖'); process.exit(1) }
  writeBaseline(current)
  console.log(`initialized baseline with ${sumCount(current)} findings`)
  process.exit(0)
}
if (args.has('--write-baseline')) {
  const old = readBaseline().files
  const grows = []
  for (const f of Object.keys(current)) {
    for (const k of Object.keys(current[f])) {
      const before = (old[f] && old[f][k]) || 0
      if (current[f][k] > before) grows.push(`${f}: ${k.slice(0, 90)}（${before} → ${current[f][k]}）`)
    }
  }
  if (grows.length) {
    console.error('拒绝写入：--write-baseline 只许收缩基线，检测到新增未翻译 UI 文案 / 中文拼接：\n' + grows.slice(0, 10).join('\n'))
    process.exit(1)
  }
  writeBaseline(current)
  console.log(`baseline shrunk to ${sumCount(current)} findings`)
  process.exit(0)
}

const baseline = readBaseline().files
const unexpected = []
const stale = []
for (const f of new Set([...Object.keys(baseline), ...Object.keys(current)])) {
  const bMap = baseline[f] || {}
  const cMap = current[f] || {}
  for (const k of new Set([...Object.keys(bMap), ...Object.keys(cMap)])) {
    const b = bMap[k] || 0
    const c = cMap[k] || 0
    if (c > b) unexpected.push(`${f}: ${k.slice(0, 110)}（基线 ${b} → 当前 ${c}）`)
    else if (c < b) stale.push(`${f}: ${k.slice(0, 100)}（基线 ${b} → 当前 ${c}，已减少，需收缩基线）`)
  }
}
check('无新增未显式 tr() 的中文 UI 文案或中文片段拼接', unexpected.length === 0,
  unexpected.slice(0, 12).join('\n     ') + (unexpected.length > 12 ? `\n     …另有 ${unexpected.length - 12} 处` : ''))
check('UI 文案豁免基线无过期项（修复后已收缩）', stale.length === 0,
  stale.slice(0, 8).join('\n     ') + '\n     运行 node scripts/i18n-ui-guard-test.mjs --write-baseline 收缩基线')

if (fails > 0) {
  console.error(`\n${fails} 项失败 / 共 ${total} 项`)
  process.exit(1)
}
console.log(`\ni18n ui guard ok（${total} 项；存量豁免 ${sumCount(baseline)} 处，只减不增）`)
