// 设计令牌收敛守卫（C5）：字号 8 档、圆角 4 档、控件高度 3 档；新代码不得偷偷新增半档字号或圆角。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = n => fs.readFileSync(path.join(root, 'src/client', n), 'utf8')
const css1a = read('01a-styles.js')
const cssAll = ['01a-styles.js', '01b-styles-panels.js', '01c-styles-notes-board.js', '01d-styles-paper-rich.js'].map(read).join('\n')

let fails = 0, total = 0
function check(name, ok, detail) {
  total++
  if (ok) console.log('ok  ', name)
  else { fails++; console.log('FAIL', name, detail === undefined ? '' : JSON.stringify(detail)) }
}

/* 1) 字号：8 档标尺；语义名只是别名 */
const fsDefs = {}
for (const m of css1a.matchAll(/--wd-fs-([a-z0-9-]+):\s*([^;]+);/g)) fsDefs[m[1]] = m[2].trim()
const resolveFs = v => { const m = /^var\(--wd-fs-([a-z0-9-]+)\)$/.exec(v); return m ? resolveFs(fsDefs[m[1]]) : v }
const distinctFs = [...new Set(Object.values(fsDefs).map(resolveFs))].sort((a, b) => parseFloat(a) - parseFloat(b))
const SCALE = ['11px', '12px', '13px', '14px', '16px', '19px', '24px', '28px']
check('字号标尺收敛为 8 档（11 / 12 / 13 / 14 / 16 / 19 / 24 / 28px），不再出现 9 / 10 / 11.5 / 12.5 / 14.5 / 16.5 / 17 / 18 / 26 半档',
  JSON.stringify(distinctFs) === JSON.stringify(SCALE), { distinctFs })
const expectAlias = { micro: '11px', sev: '11px', tiny: '11px', pane: '12px', caption: '12px', ui: '13px', sub: '13px', title: '14px', h: '16px', body: '16px', lead: '16px', h4: '16px', stat: '19px', mid: '19px', h3: '19px', h2: '24px', book: '28px', display: '28px' }
const wrongAlias = Object.entries(expectAlias).filter(([k, v]) => fsDefs[k] !== v)
check('语义字号名全部指向标尺档位（tiny/caption/sub/lead/stat/mid/h4/book 等不再独立取值）',
  wrongAlias.length === 0 && /^var\(--wd-fs-pane\)$/.test(fsDefs.sm || ''), wrongAlias)

/* 2) 圆角：4 档 */
const radii = {}
for (const m of css1a.matchAll(/--wd-r-([a-z0-9-]+):\s*([^;]+);/g)) radii[m[1]] = m[2].trim()
check('圆角令牌只保留四档（xs 5 / sm 8 / md 12 / lg 16）',
  JSON.stringify(radii) === JSON.stringify({ xs: '5px', sm: '8px', md: '12px', lg: '16px' }), radii)

/* 3) 控件高度：3 档（30 / 26 / 紧凑 24） */
check('控件高度三档：--wd-ctl-h 30px、--wd-ctl-h-sm 26px、紧凑密度 --wd-ctl-h 24px',
  /--wd-ctl-h:\s*30px;/.test(css1a) && /--wd-ctl-h-sm:\s*26px;/.test(css1a)
    && /\.wd-root\[data-density="compact"\] \{ --wd-ctl-h: 24px; \}/.test(cssAll)
    && !/--wd-ctl-h-[a-z0-9-]+:/.test(css1a.replace(/--wd-ctl-h-sm:\s*26px;/, '')))

/* 4) 样式表 font-size 不写 px 字面量（全部走 --wd-fs-* / em / rem / %） */
const rawFs = []
for (const m of cssAll.matchAll(/font-size\s*:\s*([^;}{]+)/g)) {
  const bare = m[1].replace(/var\([^)]*\)/g, '')
  if (/\d(?:\.\d+)?px/.test(bare)) rawFs.push(m[0].trim().slice(0, 80))
}
check('样式表 font-size 无 px 字面量（全部走 --wd-fs-* 令牌或相对单位）', rawFs.length === 0, rawFs.slice(0, 6))

/* 5) 微距令牌：间距已全部回到 4/8 主标尺；微距只保留非间距例外且全部在用 */
const spacingRe = /^(padding|padding-(top|right|bottom|left)|margin|margin-(top|right|bottom|left)|gap|row-gap|column-gap)$/
const spacingMicro = []
for (const m of cssAll.matchAll(/([a-z-]+)\s*:\s*([^;{}`\n]+)/g)) {
  if (spacingRe.test(m[1]) && /var\(--wd-s-u\d+\)/.test(m[2])) spacingMicro.push(m[0].trim().slice(0, 80))
}
const microDefs = [...css1a.matchAll(/--wd-s-u(\d+):\s*([^;]+);/g)]
const unusedMicro = microDefs.filter(m => !cssAll.includes(`var(--wd-s-u${m[1]})`)).map(m => m[0])
const ALLOWED_MICRO = ['1', '2', '3', '4', '5', '6', '7', '14', '28']
check('间距声明（padding / margin / gap）全部回到 4/8 主标尺，不再引用 --wd-s-u*；微距令牌只保留 9 个非间距例外且全部在用',
  spacingMicro.length === 0 && unusedMicro.length === 0
    && microDefs.length === ALLOWED_MICRO.length && microDefs.every(m => ALLOWED_MICRO.includes(m[1])),
  { spacingMicro: spacingMicro.slice(0, 5), unusedMicro, defs: microDefs.map(m => m[1]) })

console.log(fails ? `\n${fails} 项失败 / 共 ${total} 项` : `\ndesign tokens ok（${total} 项，字号 ${distinctFs.length} 档 / 圆角 4 档）`)
process.exit(fails ? 1 : 0)
