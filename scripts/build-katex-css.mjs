// 生成随插件分发的 KaTeX 样式（src/assets/katex.css，字体内联为 data URI）。
// 运行环境（DSH 安装副本）没有 node_modules/katex，因此样式必须在仓库内自包含，不能运行时再去 node_modules 找。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dist = path.join(root, 'node_modules', 'katex', 'dist')
const outFile = path.join(root, 'src', 'assets', 'katex.css')

export function buildKatexCss() {
  const src = path.join(dist, 'katex.min.css')
  if (!fs.existsSync(src)) {
    if (fs.existsSync(outFile)) return { skipped: true, bytes: fs.statSync(outFile).size }
    throw new Error(`katex.min.css not found at ${src} and bundled ${outFile} is missing`)
  }
  let css = fs.readFileSync(src, 'utf8')
  css = css.replace(/src:url\(fonts\/([A-Za-z0-9_.-]+\.woff2)\) format\("woff2"\)(?:,url\([^)]*\) format\("[^"]*"\))*/g, (all, file) => {
    const fp = path.join(dist, 'fonts', file)
    if (!fs.existsSync(fp)) return all
    return `src:url(data:font/woff2;base64,${fs.readFileSync(fp).toString('base64')}) format("woff2")`
  })
  fs.mkdirSync(path.dirname(outFile), { recursive: true })
  const prev = fs.existsSync(outFile) ? fs.readFileSync(outFile, 'utf8') : ''
  if (prev !== css) fs.writeFileSync(outFile, css, 'utf8')
  return { skipped: false, changed: prev !== css, bytes: css.length }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = buildKatexCss()
  console.log(`src/assets/katex.css ${r.skipped ? 'kept (katex not installed)' : (r.changed ? 'generated' : 'up to date')} (${r.bytes} chars)`)
}