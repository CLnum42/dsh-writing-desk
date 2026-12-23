// 文档护栏（纯 Node，无需浏览器）：
//   1) 现行文档（根 README / AGENTS / docs 根目录 Markdown）相对链接有效；
//   2) docs/archive/ 每篇都有归档说明、顶部页眉链接有效，且都在 docs/README.md 登记；
//   3) docs/ 根目录每篇规范文档都在 docs/README.md 登记；
//   4) 现行文档里反引号引用的 src/ / scripts/ 路径存在（通配 / 占位写法跳过）；
//   5) 除 docs/README.md 外，现行规范不出现「批次 + 数字」的变更日志口吻。
//
// 运行：node scripts/docs-guard-test.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const docsDir = path.join(root, 'docs')
const archiveDir = path.join(docsDir, 'archive')
let total = 0
let fails = 0

function check(name, cond, detail) {
  total++
  if (cond) { console.log('ok   ' + name); return }
  fails++
  console.error('FAIL ' + name + (detail ? '\n     ' + detail : ''))
}

const rel = f => path.relative(root, f).split(path.sep).join('/')
const stripFences = text => text.replace(/```[\s\S]*?```/g, '')
const currentDocs = [
  path.join(root, 'README.md'),
  path.join(root, 'AGENTS.md'),
  ...fs.readdirSync(docsDir).filter(n => n.endsWith('.md')).sort().map(n => path.join(docsDir, n)),
]
const normativeDocs = currentDocs.filter(f => rel(f) !== 'docs/README.md')

/* ───────── 1) 现行文档相对链接有效 ───────── */
{
  const broken = []
  for (const file of currentDocs) {
    const text = stripFences(fs.readFileSync(file, 'utf8'))
    for (const m of text.matchAll(/\]\(([^)\n]+)\)/g)) {
      const raw = m[1].trim().replace(/^<|>$/g, '')
      if (/^(https?:|mailto:|data:|#)/i.test(raw)) continue
      const target = raw.split('#')[0].trim()
      if (!target) continue
      let decoded = target
      try { decoded = decodeURIComponent(target) } catch { /* use raw */ }
      if (!fs.existsSync(path.resolve(path.dirname(file), decoded))) {
        broken.push(`${rel(file)} -> ${raw}`)
      }
    }
  }
  check('现行文档相对链接有效', broken.length === 0, broken.slice(0, 8).join('\n     '))
}

/* ───────── 2) 归档说明、页眉链接与索引 ───────── */
{
  const archiveFiles = fs.readdirSync(archiveDir).filter(n => n.endsWith('.md')).sort()
  const indexText = fs.readFileSync(path.join(docsDir, 'README.md'), 'utf8')
  const noBanner = []
  const brokenHeaderLinks = []
  const unlisted = []
  for (const name of archiveFiles) {
    const file = path.join(archiveDir, name)
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/)
    const head = lines.slice(0, 6).join('\n')
    if (!head.includes('归档说明')) noBanner.push(name)
    if (!indexText.includes(name)) unlisted.push(name)
    for (const m of head.matchAll(/\]\(([^)\n]+)\)/g)) {
      const raw = m[1].trim()
      if (/^(https?:|mailto:|#)/i.test(raw)) continue
      const target = raw.split('#')[0].trim()
      if (!target) continue
      let decoded = target
      try { decoded = decodeURIComponent(target) } catch { /* use raw */ }
      if (!fs.existsSync(path.resolve(archiveDir, decoded))) brokenHeaderLinks.push(`${name} -> ${raw}`)
    }
  }
  check('归档文档顶部均有归档说明', noBanner.length === 0, noBanner.join('\n     '))
  check('归档文档顶部页眉链接有效', brokenHeaderLinks.length === 0, brokenHeaderLinks.slice(0, 8).join('\n     '))
  check('归档文档均在 docs/README.md 登记', unlisted.length === 0, unlisted.join('\n     '))
}

/* ───────── 3) docs 根目录现行规范均在索引登记 ───────── */
{
  const indexText = fs.readFileSync(path.join(docsDir, 'README.md'), 'utf8')
  const rootDocs = fs.readdirSync(docsDir).filter(n => n.endsWith('.md') && n !== 'README.md').sort()
  const missing = rootDocs.filter(n => !indexText.includes(`./${n}`))
  check('docs 根目录规范文档均在索引登记', missing.length === 0, missing.join('\n     '))
}

/* ───────── 4) 文档里的 src/ / scripts/ 路径存在 ───────── */
{
  const missing = []
  for (const file of currentDocs) {
    const text = stripFences(fs.readFileSync(file, 'utf8'))
    for (const m of text.matchAll(/`([^`\n]+)`/g)) {
      let token = m[1].trim()
      if (!/^(src|scripts)\//.test(token)) continue
      if (/[<>…*{}\[\]]/.test(token) || /\s/.test(token) || token.endsWith('/')) continue
      token = token.replace(/:\d+(?::\d+)?$/, '')
      if (!fs.existsSync(path.join(root, token))) missing.push(`${rel(file)} -> ${token}`)
    }
  }
  check('文档引用的 src/ / scripts/ 路径存在', missing.length === 0, missing.slice(0, 8).join('\n     '))
}

/* ───────── 5) 现行规范不写批次编号 ───────── */
{
  const offenders = []
  for (const file of normativeDocs) {
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/)
    lines.forEach((line, i) => {
      if (/批次\s*[0-9０-９]/.test(line)) offenders.push(`${rel(file)}:${i + 1}`)
    })
  }
  check('现行规范不含「批次 + 数字」变更日志', offenders.length === 0, offenders.slice(0, 8).join('\n     '))
}

if (fails > 0) {
  console.error(`\n${fails} 项失败 / 共 ${total} 项`)
  process.exit(1)
}
console.log(`\ndocs guard ok（${total} 项）`)