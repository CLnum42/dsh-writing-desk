// Concatenate src/shared/*.js (shared pure functions) + src/client/*.js (in numeric order) into the single
// browser bundle client.js.
// DSH loads client.js as one script via window.__ModuleLoader__.load, so all client sources
// share one factory closure; edit files under src/client/ (or src/shared/) and run `node scripts/build-client.mjs`.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { sharedSources } from './shared-source.mjs'
import { buildEditorCode } from './editor-bundle.mjs'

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
// KaTeX 样式与 woff2 字体内联进 client.js，保证离线 DSH 里公式也能正确排版。
let katexCss = ''
try {
  const kdir = path.join(root, 'node_modules', 'katex', 'dist')
  let css = fs.readFileSync(path.join(kdir, 'katex.min.css'), 'utf8')
  css = css.replace(/src:url\(fonts\/([A-Za-z0-9_.-]+\.woff2)\) format\("woff2"\),url\([^)]*\) format\("woff"\),url\([^)]*\) format\("truetype"\)/g, (all, file) => {
    const fp = path.join(kdir, 'fonts', file)
    if (!fs.existsSync(fp)) return all
    return `src:url(data:font/woff2;base64,${fs.readFileSync(fp).toString('base64')}) format("woff2")`
  })
  katexCss = `const __WD_KATEX_CSS = ${JSON.stringify(css)};\n`
} catch { katexCss = 'const __WD_KATEX_CSS = "";\n' }
const editor = await buildEditorCode(root)
fs.writeFileSync(path.join(root, 'client.js'), banner + '\n/* ── rich editor bundle (ProseMirror, esbuild IIFE) ── */\n' + editor + '\n' + katexCss + [...shared, ...parts].join('\n') + footer, 'utf8')
console.log(`client.js built from ${parts.length} modules + ${shared.length} shared + rich editor bundle`)
