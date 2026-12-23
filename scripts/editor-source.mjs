// 编辑器源码断言统一读取 src/editor 下全部模块（index.js 与拆分出的子模块），
// 避免函数移动到子模块后静态断言失效。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

export function readEditorSource(root = DEFAULT_ROOT) {
  const dir = path.join(root, 'src/editor')
  return fs.readdirSync(dir).filter(f => f.endsWith('.js')).sort()
    .map(f => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n')
}
