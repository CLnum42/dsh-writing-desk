// 把 src/shared/*.js（ESM 纯函数）转成可以拼进 client.js 闭包的源码：去掉 export 与同目录具名 import（目标文件必须存在），拒绝其它 import / re-export。
// 构建脚本（build-client.mjs）和客户端纯函数测试（client-*-test.mjs）共用这一份转换，避免两处规则漂移。
import fs from 'node:fs'
import path from 'node:path'

/** @returns {string[]} 按文件名顺序排列的 shared 源码片段（已去掉 export）。 */
export function sharedSources(root) {
  const dir = path.join(root, 'src', 'shared')
  if (!fs.existsSync(dir)) return []
  const names = fs.readdirSync(dir).filter(n => /\.js$/.test(n) && !n.startsWith('_')).sort()
  const siblings = new Set(names)
  const siblingImport = /^[ \t]*import\s*\{([^}]*)\}\s*from\s*['"]\.\/([A-Za-z0-9._-]+\.js)['"];?[ \t]*$/gm
  return names.map(n => {
    const raw = fs.readFileSync(path.join(dir, n), 'utf8')
    for (const m of raw.matchAll(siblingImport)) {
      if (!siblings.has(m[2])) throw new Error(`src/shared/${n} 导入了不存在的同目录模块 ${m[2]}`)
    }
    const stripped = raw.replace(siblingImport, '')
    if (/^[ \t]*(import\b|export\s+\*|export\s+\{)/m.test(stripped)) {
      throw new Error(`src/shared/${n} 只能导出 const / function 形式的纯函数，只可同目录具名 import，不能其它 import 或 re-export`)
    }
    const body = stripped.replace(/^export\s+(?=(const|let|var|function|async function|class)\b)/gm, '')
    return `/* ── shared/${n}（服务端与客户端共用，勿在客户端另写一份） ── */\n${body.trimEnd()}\n`
  }).concat(localeSources(root))
}

/** 把 src/locales/*.js（纯语义文案数据）转成客户端闭包可拼接的 const 声明片段。 */
export function localeSources(root) {
  const dir = path.join(root, 'src', 'locales')
  if (!fs.existsSync(dir)) return []
  return fs.readdirSync(dir).filter(n => /\.js$/.test(n) && !n.startsWith('_')).sort().map(n => {
    const raw = fs.readFileSync(path.join(dir, n), 'utf8')
    if (/^\s*import\b/m.test(raw) || /^\s*export\s+(?!\s*const\b)/m.test(raw) || /\b(?:window|document|process)\s*[.\[]/.test(raw)) {
      throw new Error(`src/locales/${n} 只能是纯文案 const 数据（禁止 import / 非 const 导出 / 宿主环境访问）`)
    }
    const body = raw.replace(/^export\s+(?=const\b)/gm, '')
    return `/* ── locales/${n}（语义文案资源） ── */\n${body.trimEnd()}\n`
  })
}
