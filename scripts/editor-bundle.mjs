// 用 esbuild 把 ProseMirror 编辑器依赖与 schema 打成一段 IIFE，嵌入 client.js 的 factory 闭包。
import path from 'node:path'
import { build } from 'esbuild'

export async function buildEditorCode(root) {
  const result = await build({
    entryPoints: [path.join(root, 'src', 'editor', 'index.js')],
    bundle: true,
    write: false,
    format: 'iife',
    globalName: '__WD_RICH_EDITOR__',
    platform: 'browser',
    target: ['es2020'],
    minify: true,
    legalComments: 'none',
    logLevel: 'silent',
  })
  const out = result.outputFiles && result.outputFiles[0]
  if (!out) throw new Error('editor bundle 没有产出')
  return out.text
}
