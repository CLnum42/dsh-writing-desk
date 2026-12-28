#!/usr/bin/env node
/* i18n 词条提取 / 缺词检查（批次 6）
 * 扫描 src/client/*.js 与 src/shared/*.js 中显式 tr('...') / t('...') 字面量 key，
 * 与 src/shared/i18n-en.js 的 I18N_EN 对比，输出稳定排序的词条清单（幂等）。
 * 用法：
 *   node scripts/i18n-extract.mjs           列出已用 key 与缺失 key
 *   node scripts/i18n-extract.mjs --check   有缺失 key 时以非 0 退出
 *   node scripts/i18n-extract.mjs --json    输出 JSON（供测试 / CI）
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const clientDir = path.join(root, 'src/client')
const sharedDir = path.join(root, 'src/shared')

function unescapeJs(s, q = '') {
  if (q === "") q = ''
  try { return Function(`"use strict"; return ${q}${s}${q}`)() } catch {
    return s.replace(/\\n/g, '\n').replace(/\\t/g, '\t').replace(/\\'/g, "'").replace(/\\\\/g, '\\')
  }
}

function readEnKeys() {
  const src = fs.readFileSync(path.join(sharedDir, 'i18n-en.js'), 'utf8')
  const start = src.indexOf('export const I18N_EN = {')
  const end = src.indexOf('\n}\n', start)
  const body = src.slice(start, end)
  const keys = new Set()
  const dup = []
  const re = /^\s*(?:'((?:\\.|[^'])*)'|"((?:\\.|[^"])*)")\s*:/gm
  let m
  while ((m = re.exec(body))) {
    const k = m[1] !== undefined ? unescapeJs(m[1], '') : unescapeJs(m[2], "")
    if (keys.has(k)) dup.push(k)
    keys.add(k)
  }
  return { keys, dup: Array.from(new Set(dup)) }
}

function readUsedKeys() {
  const used = new Map()
  const files = [
    ...fs.readdirSync(clientDir).filter(f => f.endsWith('.js')).map(f => path.join(clientDir, f)),
    ...fs.readdirSync(sharedDir).filter(f => f.endsWith('.js')).map(f => path.join(sharedDir, f)),
  ].sort()
  const re = /\b(?:tr|t)\(\s*(['"])((?:\\.|(?!\1)[^\\])*?)\1/g
  for (const file of files) {
    const rel = path.relative(root, file)
    const src = fs.readFileSync(file, 'utf8')
    let m
    while ((m = re.exec(src))) {
      const raw = m[2]
      if (!/[\u4e00-\u9fff]/.test(raw)) continue
      if (raw.includes('${')) continue
      const key = raw.replace(/\\'/g, "'").replace(/\\"/g, '"').replace(/\\\\/g, '\\')
      if (!used.has(key)) used.set(key, [])
      if (!used.get(key).includes(rel)) used.get(key).push(rel)
    }
  }
  return used
}

const args = new Set(process.argv.slice(2))
const { keys: enKeys, dup } = readEnKeys()
const used = readUsedKeys()
const usedKeys = Array.from(used.keys()).sort()
const missing = usedKeys.filter(k => !enKeys.has(k))
const unused = Array.from(enKeys).filter(k => !used.has(k)).sort()

if (args.has('--json')) {
  console.log(JSON.stringify({ used: usedKeys.length, translated: enKeys.size, missing, duplicates: dup, unusedCount: unused.length }, null, 2))
} else {
  console.log(`i18n: ${usedKeys.length} explicit keys used, ${enKeys.size} English entries, ${missing.length} missing, ${unused.length} not yet referenced by explicit tr()/t()`)
  if (missing.length) {
    console.log('MISSING:')
    for (const k of missing) console.log(`  - ${k}  (${used.get(k).join(', ')})`)
  }
  if (args.has('--verbose')) {
    console.log('USED:')
    for (const k of usedKeys) console.log(`  - ${k}`)
  }
}

if (args.has('--check') && (missing.length > 0)) process.exit(1)
