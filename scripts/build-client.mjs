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
const raw = banner + '\n/* ── rich editor bundle (ProseMirror, esbuild IIFE) ── */\n' + editor + '\n' + [...shared, ...parts].join('\n') + footer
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
console.log(`client.js built from ${parts.length} modules + ${shared.length} shared + rich editor bundle (${noMinify ? 'unminified' : 'minified'}, ${raw.length} -> ${code.length} chars)`)
