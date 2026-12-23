// 读取客户端逻辑模块源码：模块被拆成 19z-ai-workspace.js + 19z1-ai-workspace.js … 时，
// 按原逻辑文件名拼接同一组的全部物理文件，供源码断言与覆盖率统计使用。
import fs from 'node:fs'
import path from 'node:path'

/** 物理文件名 → 逻辑模块名（去掉拆分序号，如 19z1-ai-workspace.js → 19z-ai-workspace.js）。 */
export function logicalClientName(file, dir) {
  const cut = file.indexOf('-')
  if (cut < 0) return file
  let prefix = file.slice(0, cut)
  const rest = file.slice(cut + 1)
  while (/\d$/.test(prefix)) {
    const shorter = prefix.slice(0, -1)
    if (!shorter) break
    const candidate = shorter + '-' + rest
    if (dir ? fs.existsSync(path.join(dir, candidate)) : false) { prefix = shorter; break }
    break
  }
  return prefix + '-' + rest
}

export function clientModuleFiles(dir, name) {
  const logical = logicalClientName(name, dir)
  return fs.readdirSync(dir)
    .filter(f => f === logical || logicalClientName(f, dir) === logical)
    .sort((a, b) => a.localeCompare(b, 'en'))
}

export function readClientSource(dir, name) {
  return clientModuleFiles(dir, name)
    .map(f => fs.readFileSync(path.join(dir, f), 'utf8'))
    .join('\n')
}
