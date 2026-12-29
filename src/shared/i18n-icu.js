/* ICU MessageFormat 子集（纯函数叶子模块，服务端 / 客户端 / Node 测试共用）。
 * 支持：
 *   {name} 简单插值
 *   {name, number} 按语言千分位格式化
 *   {n, plural, =0 {…} one {…} other {…}} 复数分支（支持嵌套消息与分支内 # 数字占位）
 *   {kind, select, a {…} other {…}} 枚举分支（必须带 other）
 * 不实现 ICU 单引号转义规则：英文缩写撇号（如 Don't）始终按普通字符处理，文案无需双写撇号。
 * 语法错误或 plural/select 缺 other 时抛 SyntaxError；词典在 registerLocaleMessages() 登记时先校验。
 */

const TEMPLATE_CACHE = new Map()
const TEMPLATE_CACHE_MAX = 1000
const ARG_NAME_RE = /^\w+$/
const NUMBER_FMT_EN = new Intl.NumberFormat('en')
const NUMBER_FMT_ZH = new Intl.NumberFormat('zh-CN')

function skipSpace(src, i) {
  while (i < src.length && /\s/.test(src[i])) i++
  return i
}

/** 解析一段消息节点；inBranch=true 时遇到配对的 } 结束并消费它。 */
function parseNodes(src, start, inBranch) {
  const nodes = []
  let i = start
  let text = ''
  const flushText = () => {
    if (text) { nodes.push({ t: 'text', v: text }); text = '' }
  }
  while (i < src.length) {
    const ch = src[i]
    if (ch === '}') {
      if (!inBranch) throw new SyntaxError(`ICU 模板存在未匹配的 }（位置 ${i}）：${src}`)
      flushText()
      return { nodes, pos: i + 1 }
    }
    if (ch !== '{') { text += ch; i++; continue }
    flushText()
    const openPos = i
    i++
    let j = i
    while (j < src.length && src[j] !== ',' && src[j] !== '}') j++
    const name = src.slice(i, j).trim()
    if (!ARG_NAME_RE.test(name)) throw new SyntaxError(`ICU 占位符名非法（位置 ${openPos}）："${name}"`)
    if (src[j] === '}') { nodes.push({ t: 'arg', kind: 'simple', name }); i = j + 1; continue }
    if (src[j] !== ',') throw new SyntaxError(`ICU 占位符 {${name} 缺少闭合 }（位置 ${openPos}）`)
    i = skipSpace(src, j + 1)
    let k = i
    while (k < src.length && src[k] !== ',' && src[k] !== '}') k++
    const kind = src.slice(i, k).trim()
    if (kind === 'number') {
      if (src[k] !== '}') throw new SyntaxError(`ICU {${name}, number} 不支持额外格式参数（位置 ${openPos}）`)
      nodes.push({ t: 'arg', kind: 'number', name })
      i = k + 1
      continue
    }
    if (kind !== 'plural' && kind !== 'select') throw new SyntaxError(`ICU 不支持的参数类型 "${kind}"（位置 ${openPos}）`)
    if (src[k] !== ',') throw new SyntaxError(`ICU {${name}, ${kind}} 缺少分支（位置 ${openPos}）`)
    i = skipSpace(src, k + 1)
    const opts = {}
    while (i < src.length) {
      i = skipSpace(src, i)
      if (src[i] === '}') {
        if (!Object.prototype.hasOwnProperty.call(opts, 'other')) throw new SyntaxError(`ICU {${name}, ${kind}} 缺少 other 分支（位置 ${openPos}）`)
        nodes.push({ t: 'arg', kind, name, opts })
        i++
        break
      }
      let q = i
      while (q < src.length && src[q] !== '{' && !/\s/.test(src[q])) q++
      const key = src.slice(i, q)
      if (!key || key === '{' || key === '}') throw new SyntaxError(`ICU 分支键非法（位置 ${i}）：${src.slice(i, i + 20)}`)
      if (kind === 'plural' && !/^=\d+(?:\.\d+)?$/.test(key) && !/^(zero|one|two|few|many|other)$/.test(key)) {
        throw new SyntaxError(`ICU plural 分支键非法：${key}（位置 ${i}）`)
      }
      i = skipSpace(src, q)
      if (src[i] !== '{') throw new SyntaxError(`ICU 分支 "${key}" 缺少 { 分支体（位置 ${i}）`)
      if (Object.prototype.hasOwnProperty.call(opts, key)) throw new SyntaxError(`ICU 分支键重复：${key}`)
      const sub = parseNodes(src, i + 1, true)
      opts[key] = sub.nodes
      i = sub.pos
    }
    if (!nodes.length || nodes[nodes.length - 1].name !== name || (nodes[nodes.length - 1].kind !== kind)) {
      throw new SyntaxError(`ICU 占位符 {${name}, ${kind} 未正确闭合（位置 ${openPos}）`)
    }
  }
  if (inBranch) throw new SyntaxError(`ICU 分支缺少闭合 }（起始位置 ${start}）：${src}`)
  flushText()
  return { nodes, pos: i }
}

function parseTemplate(template) {
  const src = String(template == null ? '' : template)
  const hit = TEMPLATE_CACHE.get(src)
  if (hit) return hit
  const parsed = parseNodes(src, 0, false)
  if (TEMPLATE_CACHE.size >= TEMPLATE_CACHE_MAX) TEMPLATE_CACHE.clear()
  TEMPLATE_CACHE.set(src, parsed)
  return parsed
}

function formatNumber(value, locale, fallback) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return (locale === 'en' ? NUMBER_FMT_EN : NUMBER_FMT_ZH).format(value)
  }
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value.replace(/,/g, '')))) {
    const n = Number(value.replace(/,/g, ''))
    return (locale === 'en' ? NUMBER_FMT_EN : NUMBER_FMT_ZH).format(n)
  }
  return value == null ? fallback : String(value)
}

function renderNodes(nodes, vars, locale, hashValue) {
  let out = ''
  const v = vars && typeof vars === 'object' ? vars : {}
  for (const node of nodes) {
    if (node.t === 'text') {
      out += hashValue !== undefined ? node.v.split('#').join(hashValue) : node.v
      continue
    }
    const has = Object.prototype.hasOwnProperty.call(v, node.name)
    const val = has ? v[node.name] : undefined
    if (node.kind === 'simple') {
      out += has ? String(val == null ? '' : val) : `{${node.name}}`
      continue
    }
    if (node.kind === 'number') {
      out += has ? formatNumber(val, locale, `{${node.name}}`) : `{${node.name}}`
      continue
    }
    if (node.kind === 'select') {
      const key = String(val == null ? '' : val)
      const branch = node.opts[key] || node.opts.other
      out += renderNodes(branch, v, locale, hashValue)
      continue
    }
    // plural
    const n = Number(val)
    let branch = null
    if (Number.isFinite(n)) branch = node.opts['=' + n] || null
    if (!branch && Number.isFinite(n)) {
      const cat = new Intl.PluralRules(locale || 'en').select(n)
      branch = node.opts[cat] || null
    }
    branch = branch || node.opts.other
    const hash = Number.isFinite(n) ? formatNumber(n, locale, String(n)) : String(val == null ? '' : val)
    out += renderNodes(branch, v, locale, hash)
  }
  return out
}

/** 校验 ICU 模板合法性并返回占位符清单（供语言资源一致性门禁使用）；非法模板抛 SyntaxError。 */
export function validateIcuTemplate(template) {
  const { nodes } = parseTemplate(template)
  const names = new Set()
  const pluralArgs = new Set()
  const selectArgs = new Set()
  const visit = list => {
    for (const node of list) {
      if (node.t !== 'arg') continue
      names.add(node.name)
      if (node.kind === 'plural') pluralArgs.add(node.name)
      if (node.kind === 'select') selectArgs.add(node.name)
      if (node.opts) for (const k of Object.keys(node.opts)) visit(node.opts[k])
    }
  }
  visit(nodes)
  return { names: [...names].sort(), pluralArgs: [...pluralArgs].sort(), selectArgs: [...selectArgs].sort() }
}

/** 按 locale（'zh-CN' | 'en'）格式化一条 ICU 消息。 */
export function formatIcuMessage(template, vars, locale) {
  return renderNodes(parseTemplate(template).nodes, vars, locale || 'en', undefined)
}
