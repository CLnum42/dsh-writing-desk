// 批次 7：英文词条覆盖率盘点（按文件统计中文界面字面量的词典 / 动态规则覆盖）。
// 用法：node scripts/i18n-coverage.mjs [--json] [文件过滤...]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { I18N_EN } from '../src/shared/i18n-en.js'
import { I18N_EN_PATTERNS } from '../src/shared/i18n-en-patterns.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const json = args.includes('--json')
const filters = args.filter(a => !a.startsWith('--'))

function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\])\/\/[^\n]*/g, '$1')
}
function translatable(raw) {
  if (!raw || !/[\u4e00-\u9fff]/.test(raw)) return false
  if (raw.includes('${')) return false
  if (raw.length > 40) return false
  if (raw.includes('\n')) return false
  return true
}
function covered(s) {
  if (Object.prototype.hasOwnProperty.call(I18N_EN, s)) return true
  return I18N_EN_PATTERNS.some(([re]) => re.test(s))
}
const files = fs.readdirSync(path.join(ROOT, 'src/client')).filter(f => f.endsWith('.js') && !/^01[a-z]?-styles/.test(f) && (!filters.length || filters.some(x => f.includes(x))))
const rows = []
const allMissing = new Map()
for (const f of files) {
  const src = stripComments(fs.readFileSync(path.join(ROOT, 'src/client', f), 'utf8'))
  const set = new Set()
  const res = [/(['"])((?:\\.|(?!\1).)*?)\1/g, /`([^`\n]{1,40})`/g]
  for (const re of res) {
    let m
    while ((m = re.exec(src))) {
      const s = m[2] !== undefined ? m[2] : m[1]
      if (!translatable(s)) continue
      set.add(s)
    }
  }
  const missing = [...set].filter(s => !covered(s))
  const ok = set.size - missing.length
  rows.push({ file: f, total: set.size, covered: ok, missing: missing.length, pct: set.size ? Math.round(ok * 100 / set.size) : 100 })
  for (const s of missing) allMissing.set(s, (allMissing.get(s) || 0) + 1)
}
rows.sort((a, b) => b.total - a.total)
if (json) {
  console.log(JSON.stringify({ rows, missingTotal: allMissing.size }, null, 2))
} else {
  for (const r of rows) if (r.total) console.log(`${String(r.pct).padStart(3)}%  ${String(r.covered).padStart(3)}/${String(r.total).padEnd(3)}  ${r.file}`)
  const total = rows.reduce((a, r) => a + r.total, 0), ok = rows.reduce((a, r) => a + r.covered, 0)
  console.log(`\n合计 ${ok}/${total} (${total ? Math.round(ok * 100 / total) : 100}%)，去重缺词 ${allMissing.size}`)
  const top = [...allMissing.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30)
  console.log('高频缺词：' + top.map(([s, n]) => `${s}(${n})`).join(' | '))
}
