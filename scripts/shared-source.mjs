// 把 src/shared/*.js（ESM 纯函数）转成可以拼进 client.js 闭包的源码：去掉 export，并拒绝 import / re-export。
// 构建脚本（build-client.mjs）和客户端纯函数测试（client-*-test.mjs）共用这一份转换，避免两处规则漂移。
import fs from 'node:fs'
import path from 'node:path'

/** @returns {string[]} 按文件名顺序排列的 shared 源码片段（已去掉 export）。 */
export function sharedSources(root) {
  const dir = path.join(root, 'src', 'shared')
  if (!fs.existsSync(dir)) return []
  return fs.readdirSync(dir)
    .filter(n => /\.js$/.test(n) && !n.startsWith('_'))
    .sort()
    .map(n => {
      const raw = fs.readFileSync(path.join(dir, n), 'utf8')
      if (/^[ \t]*(import\s|export\s+\*|export\s+\{)/m.test(raw)) {
        throw new Error(`src/shared/${n} 只能导出 const / function 形式的纯函数，不能 import 或 re-export`)
      }
      const body = raw.replace(/^export\s+(?=(const|let|var|function|async function|class)\b)/gm, '')
      return `/* ── shared/${n}（服务端与客户端共用，勿在客户端另写一份） ── */\n${body.trimEnd()}\n`
    })
}
