import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const localeDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'src/locales')
const zhDict = {}
for (const fn of fs.readdirSync(localeDir).filter(f => f.startsWith('zh-') && f.endsWith('.js')).sort()) {
  Object.assign(zhDict, Object.values(await import(path.join(localeDir, fn)))[0])
}

/** 沙箱单测用的简体中文语义词条解析：按 key 取中文模板并插值 {name} / {name, number}。 */
export function trZh(key, vars = {}) {
  const tpl = Object.prototype.hasOwnProperty.call(zhDict, key) ? zhDict[key] : String(key)
  return tpl.replace(/\{(\w+)(?:,\s*number)?\}/g, (m, k) => (Object.prototype.hasOwnProperty.call(vars, k) ? String(vars[k]) : m))
}
