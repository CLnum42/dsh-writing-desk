// Concatenate src/shared/*.js (shared pure functions) + src/client/*.js (in numeric order) into the single
// browser bundle client.js.
// DSH loads client.js as one script via window.__ModuleLoader__.load, so all client sources
// share one factory closure; edit files under src/client/ (or src/shared/) and run `node scripts/build-client.mjs`.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { sharedSources } from './shared-source.mjs'
import { buildEditorCode } from './editor-bundle.mjs'
import { buildKatexCss } from './build-katex-css.mjs'
import { transform } from 'esbuild'

const katexAsset = buildKatexCss()

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dir = path.join(root, 'src', 'client')
const header = fs.readFileSync(path.join(dir, '_header.txt'), 'utf8')
const footer = fs.readFileSync(path.join(dir, '_footer.txt'), 'utf8')
const shared = sharedSources(root)
const parts = fs.readdirSync(dir)
  .filter(n => /^\d.*\.js$/.test(n))
  .sort()
  .map(n => fs.readFileSync(path.join(dir, n), 'utf8').trimEnd() + '\n')

const banner = header.replace(
  ' */\nwindow.__ModuleLoader__.load({',
  ' *\n * AUTO-GENERATED from src/shared/*.js + src/client/*.js via `node scripts/build-client.mjs`.\n * Edit the source modules under src/client/ and src/shared/ instead of this bundle.\n */\nwindow.__ModuleLoader__.load({',
)
// KaTeX 样式改为服务端路由（GET /api/writing-desk/assets/katex.css，字体内联为 data URI）按需提供，不再内嵌进 client.js。
const editor = await buildEditorCode(root)

// 富文本运行时（ProseMirror，约 645KB 压缩后）改成「首次调用才求值」的工厂函数：引擎先只预解析函数体，
// 不立刻编译整包；首页 / ① 素材等不挂编辑器的界面省下这笔解析与编译。richEditorRuntime() 负责触发。
const lazyEditor = `/* ── rich editor bundle (ProseMirror, esbuild IIFE；延迟求值，首次进入编辑器时才编译) ── */
let __WD_RICH_EDITOR__ = null
let __wdRichEditorBuilt = false
function __wdBuildRichEditor() {
${editor}
  return __WD_RICH_EDITOR__
}
function __wdRichEditorEnsure() {
  if (__wdRichEditorBuilt) return __WD_RICH_EDITOR__
  __wdRichEditorBuilt = true
  try { __WD_RICH_EDITOR__ = __wdBuildRichEditor() } catch (e) { __WD_RICH_EDITOR__ = null }
  return __WD_RICH_EDITOR__
}
`

// 构建期压缩 4 份样式表模板字面量里的 CSS（源码保持可读；产物只留压缩后的规则，减少 JS 字符串体积与 CSS 解析量）。
// 模板字面量里的 ${...} 插值先用占位符保护，压缩后原样还原。
async function minifyStyleParts(list) {
  let saved = 0
  const out = []
  for (const src of list) {
    const m = src.match(/const STYLE_SHEET_PART_\d+ = `([\s\S]*?)`\n/)
    if (!m) { out.push(src); continue }
    const interps = []
    const protectedCss = m[1].replace(/\$\{[^}]*\}/g, mm => { const key = `wdinterp${interps.length}placeholder`; interps.push([key, mm]); return key })
    const res = await transform(protectedCss, { loader: 'css', minify: true, legalComments: 'none', charset: 'utf8' })
    let min = res.code
    for (const [key, mm] of interps) min = min.split(key).join(mm)
    saved += m[1].length - min.length
    out.push(src.replace(m[0], `const STYLE_SHEET_PART_${m[0].match(/PART_(\d+)/)[1]} = \`${min}\`\n`))
  }
  return { list: out, saved }
}
const minifiedParts = await minifyStyleParts(parts)
const raw = banner + '\n' + lazyEditor + [...shared, ...minifiedParts.list].join('\n') + footer
// 发布产物默认压缩（保留函数 / 类名，便于报错栈与按名断言），并输出外部 sourcemap 供调试。
// 需要读未压缩产物时运行 `node scripts/build-client.mjs --no-minify`（或设 WD_NO_MINIFY=1）。
const noMinify = process.argv.includes('--no-minify') || process.env.WD_NO_MINIFY === '1'
const out = await transform(raw, {
  minify: !noMinify,
  keepNames: true,
  legalComments: 'none',
  target: 'es2020',
  charset: 'utf8',
  sourcefile: 'client.js',
  sourcemap: 'external',
})
const code = out.code.replace(/\n?\/\/# sourceMappingURL=.*\s*$/, '') + '\n//# sourceMappingURL=client.js.map\n'
fs.writeFileSync(path.join(root, 'client.js'), code, 'utf8')
if (out.map) fs.writeFileSync(path.join(root, 'client.js.map'), out.map, 'utf8')
console.log(`client.js built from ${parts.length} modules + ${shared.length} shared + lazy rich editor bundle (${noMinify ? 'unminified' : 'minified'}, ${raw.length} -> ${code.length} chars, css -${minifiedParts.saved} chars)`)
