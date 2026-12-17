// Concatenate src/client/*.js (in numeric order) into the single browser bundle client.js.
// DSH loads client.js as one script via window.__ModuleLoader__.load, so all client sources
// share one factory closure; edit files under src/client/ and run `node scripts/build-client.mjs`.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dir = path.join(root, 'src', 'client')
const header = fs.readFileSync(path.join(dir, '_header.txt'), 'utf8')
const footer = fs.readFileSync(path.join(dir, '_footer.txt'), 'utf8')
const parts = fs.readdirSync(dir)
  .filter(n => /^\d.*\.js$/.test(n))
  .sort()
  .map(n => fs.readFileSync(path.join(dir, n), 'utf8').trimEnd() + '\n')

const banner = header.replace(
  ' */\nwindow.__ModuleLoader__.load({',
  ' *\n * AUTO-GENERATED from src/client/*.js via `node scripts/build-client.mjs`.\n * Edit the source modules under src/client/ instead of this bundle.\n */\nwindow.__ModuleLoader__.load({',
)
fs.writeFileSync(path.join(root, 'client.js'), banner + '\n' + parts.join('\n') + footer, 'utf8')
console.log(`client.js built from ${parts.length} modules`)
