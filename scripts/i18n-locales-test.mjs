#!/usr/bin/env node
/* 语义多语言资源与运行时测试：词典一致性、ICU 格式化、引用闭环、全量零裸串门禁、宿主 ctx.locale 桥。 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const localeDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'src/locales')
const ZH_CN_MESSAGES = {}, EN_MESSAGES = {}
const crossFileDup = []
async function loadLocaleSet(prefix, target) {
  for (const fn of fs.readdirSync(localeDir).filter(f => f.startsWith(prefix) && f.endsWith('.js')).sort()) {
    const fileUrl = new URL('../src/locales/' + fn, import.meta.url).href
    const mod = await import(fileUrl)
    const dict = Object.values(mod)[0]
    for (const [k, v] of Object.entries(dict)) {
      if (Object.prototype.hasOwnProperty.call(target, k)) crossFileDup.push(`${fn}:${k}`)
      target[k] = v
    }
  }
}
await loadLocaleSet('zh-', ZH_CN_MESSAGES)
await loadLocaleSet('en-', EN_MESSAGES)
import { validateIcuTemplate, formatIcuMessage } from '../src/shared/i18n-icu.js'
import {
  t, setLocale, getLocale, i18nMissingKeys,
  registerLocaleMessages, attachHostLocale, hostActiveLocaleId,
  resolveEffectiveLocale, syncHostLocaleDictionaries,
} from '../src/shared/i18n.js'
import { scanUiStrings, findResidualChineseLiterals } from './i18n-ui-guard.mjs'

const dir = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(dir, '..')
const clientDir = path.join(root, 'src/client')
let fails = 0, total = 0
function check(name, cond, detail) {
  total++
  if (cond) { console.log('ok   ' + name); return }
  fails++
  console.error('FAIL ' + name + (detail !== undefined ? '\n     got: ' + JSON.stringify(detail) : ''))
}

const SEM_KEY_RE = /^[a-z][A-Za-z0-9]*(?:\.[A-Za-z0-9]+)+$/
const CJK_RE = /[\u4e00-\u9fff]/
const EN_FULLWIDTH_RE = /[\u3000-\u303f\uff01-\uff60\uffe0-\uffe6]/
const eqArr = (a, b) => a.length === b.length && a.every((x, i) => x === b[i])

registerLocaleMessages('zh-CN', ZH_CN_MESSAGES)
registerLocaleMessages('en', EN_MESSAGES)

/* 1) 词典结构与一致性 */
check('语言资源文件跨文件无重复 key（避免合并覆盖静默丢词）', crossFileDup.length === 0, crossFileDup)
const zk = Object.keys(ZH_CN_MESSAGES).sort()
const ek = Object.keys(EN_MESSAGES).sort()
check('语义 key 全部为点分小驼峰 ID，zh-CN 与 en 键集合完全一致',
  zk.length > 150 && zk.every(k => SEM_KEY_RE.test(k)) && eqArr(zk, ek),
  { zhCount: zk.length, enCount: ek.length, onlyZh: zk.filter(k => !ek.includes(k)), onlyEn: ek.filter(k => !zk.includes(k)) })

const badVal = zk.filter(k => typeof ZH_CN_MESSAGES[k] !== 'string' || !ZH_CN_MESSAGES[k].trim() || typeof EN_MESSAGES[k] !== 'string' || !EN_MESSAGES[k].trim())
const enCjk = ek.filter(k => CJK_RE.test(EN_MESSAGES[k]) || EN_FULLWIDTH_RE.test(EN_MESSAGES[k]))
check('词条值均为非空字符串，英文词条零汉字（不夹带中文片段）', badVal.length === 0 && enCjk.length === 0, { badVal, enCjk })

const icuBad = []
const argMismatch = []
for (const k of zk) {
  try {
    const vz = validateIcuTemplate(ZH_CN_MESSAGES[k])
    const ve = validateIcuTemplate(EN_MESSAGES[k])
    if (!eqArr(vz.names, ve.names)) argMismatch.push(k)
  } catch (e) { icuBad.push(`${k}: ${e.message}`) }
}
check('全部词条通过 ICU 模板校验，且中英文占位符名集合一致', icuBad.length === 0 && argMismatch.length === 0, { icuBad, argMismatch })

/* 2) ICU 格式化单元测试 */
check('ICU 复数：=0 精确分支优先，one / other 类别正确，# 渲染千分位数字',
  formatIcuMessage('{n, plural, =0 {No sections} one {# section} other {# sections}}', { n: 0 }, 'en') === 'No sections' &&
  formatIcuMessage('{n, plural, =0 {No sections} one {# section} other {# sections}}', { n: 1 }, 'en') === '1 section' &&
  formatIcuMessage('{n, plural, =0 {No sections} one {# section} other {# sections}}', { n: 12345 }, 'en') === '12,345 sections' &&
  formatIcuMessage('{n, plural, one {# 节} other {# 节}}', { n: 3 }, 'zh-CN') === '3 节')

check('ICU number / 嵌套消息 / select 分支与 other 回退',
  formatIcuMessage('{words, number} 字', { words: 1234567 }, 'zh-CN') === '1,234,567 字' &&
  formatIcuMessage('{n, plural, other {{name} has {n, number} words}}', { n: 1200, name: 'Ch1' }, 'en') === 'Ch1 has 1,200 words' &&
  formatIcuMessage('{kind, select, a {Alpha} b {Beta} other {Other}}', { kind: 'b' }, 'en') === 'Beta' &&
  formatIcuMessage('{kind, select, a {Alpha} b {Beta} other {Other}}', { kind: 'z' }, 'en') === 'Other')

check('ICU 缺变量保留占位符，英文撇号按普通字符原样保留',
  formatIcuMessage("Don't {action} {missing}", { action: 'stop' }, 'en') === "Don't stop {missing}" &&
  formatIcuMessage('{name}', { name: null }, 'en') === '')

const throwsSyntax = tpl => { try { validateIcuTemplate(tpl); return false } catch (e) { return e instanceof SyntaxError } }
check('ICU 非法模板抛 SyntaxError（缺 other、括号不配对、未知类型、重复分支键）',
  throwsSyntax('{n, plural, one {x}}') &&
  throwsSyntax('{n, plural, other {x}') &&
  throwsSyntax('plain } text') &&
  throwsSyntax('{n, date, short {x}}') &&
  throwsSyntax('{n, plural, one {a} one {b} other {c}}'))

/* 3) 运行时 t() 语义分支：英文回退、缺 key 返回 key */
setLocale('en')
registerLocaleMessages('en', { 'test.onlyEn': '{n, plural, one {# item} other {# items}}' })
const enOut = t('shell.brand')
const fallbackOut = t('test.onlyEn', { n: 2 })
setLocale('zh-CN')
const zhOut = t('shell.brand')
const fallbackInZh = t('test.onlyEn', { n: 1 })
const missKey = t('test.definitelyMissingKey', null, 'unit')
check('语义 t()：按当前语言查表、zh 缺词回退英文（英文模板仍按英文格式化）、不走旧单复数改写',
  enOut === 'Writing Desk' && zhOut === '写作台' && fallbackOut === '2 items' && fallbackInZh === '1 item')
check('语义 t()：完全缺失时返回 key 本身并记入 missingKeys（绝不回退中文原文）',
  missKey === 'test.definitelyMissingKey' && i18nMissingKeys().some(x => x.includes('test.definitelyMissingKey')))

/* 4) 源码引用闭环 + 全量零裸串门禁 */
const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(en => en.isDirectory() ? walk(path.join(d, en.name)) : [path.join(d, en.name)])
const editorDir = path.join(root, 'src', 'editor')
const clientText = [...walk(clientDir), ...walk(editorDir)].filter(f => f.endsWith('.js')).map(f => fs.readFileSync(f, 'utf8')).join('\n')
const referencedInClient = k => clientText.includes(`'${k}'`) || clientText.includes(`"${k}"`)
const unreferenced = zk.filter(k => !referencedInClient(k))

const trRe = /\b(?:tr|etr)\(\s*'([^']+)'/g
const missingInDict = new Set()
let m
while ((m = trRe.exec(clientText))) {
  if (SEM_KEY_RE.test(m[1]) && !(m[1] in ZH_CN_MESSAGES)) missingInDict.add(m[1])
}
check('源码所有语义 tr(key) 都在两份词典中登记，且词典无零引用死键（含 labelKey 等字符串引用）',
  unreferenced.length === 0 && missingInDict.size === 0, { unreferenced, missing: [...missingInDict] })

const allClientJs = fs.readdirSync(clientDir).filter(f => f.endsWith('.js'))
const nonStyleClientJs = allClientJs.filter(f => !f.includes('styles'))
const legacyTrRe = /\btr\(\s*['"][^'"]*[\u4e00-\u9fff][^'"]*['"]/g
const allDirty = nonStyleClientJs.map(f => {
  const code = fs.readFileSync(path.join(clientDir, f), 'utf8')
  const legacyTr = (code.match(legacyTrRe) || []).filter(x => !x.includes('简体中文'))
  return { file: f, residual: findResidualChineseLiterals(code), legacyTr }
}).filter(x => x.residual.length > 0 || x.legacyTr.length > 0)
check('全部非样式客户端文件全量中文字面量与中文原文 tr() 零残留（无白名单豁免）',
  allDirty.length === 0, allDirty)
const legacyTokens = allClientJs.filter(f => {
  const code = fs.readFileSync(path.join(clientDir, f), 'utf8')
  return code.includes('applyI18nDom(') || code.includes('translateText') || code.includes('wd-no-i18n')
})
check('全部客户端文件零 applyI18nDom / translateText / wd-no-i18n 旧补丁痕迹', legacyTokens.length === 0, legacyTokens)

/* 5) 宿主 ctx.locale 桥：attach / active / resolve / 幂等 register / 不调用宿主 setLocale */
function makeMockHostLocale(initialActive) {
  let active = initialActive
  const catalogs = new Map()
  const listeners = new Set()
  let setLocaleCalls = 0
  const keyOf = (ns, loc) => `${ns}::${String(loc).toLowerCase()}`
  return {
    catalogs,
    get setLocaleCalls() { return setLocaleCalls },
    setActive(v) { active = v; for (const fn of [...listeners]) fn() },
    getSnapshot() { return { active, locales: ['zh', 'en'], revision: 1 } },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) },
    register(ns, loc, dict) {
      const k = keyOf(ns, loc)
      if (catalogs.has(k)) throw new Error('duplicate locale registration: ' + k)
      catalogs.set(k, dict)
      for (const fn of [...listeners]) fn()
      let done = false
      return () => { if (!done) { done = true; catalogs.delete(k) } }
    },
    setLocale() { setLocaleCalls++; throw new Error('must not write host locale.preference') },
  }
}

const mockHost = makeMockHostLocale('zh-CN')
const attachedActive = attachHostLocale(mockHost)
const autoZh = resolveEffectiveLocale('auto', 'en')
mockHost.setActive('en')
const autoEn = resolveEffectiveLocale('auto', 'zh-CN')
mockHost.setActive('ja')
const autoJa = resolveEffectiveLocale('auto', 'zh-CN')
const overrideZh = resolveEffectiveLocale('zh-CN', 'en')
const overrideEn = resolveEffectiveLocale('en', 'zh-CN')
check('宿主语言解析：auto 跟随宿主（zh*→zh-CN，其它→en），显式 zh-CN / en 覆盖优先，active 读取正确',
  attachedActive === 'zh-CN' && hostActiveLocaleId() === 'ja' &&
  autoZh === 'zh-CN' && autoEn === 'en' && autoJa === 'en' && overrideZh === 'zh-CN' && overrideEn === 'en')

const reg1 = syncHostLocaleDictionaries()
const reg2 = syncHostLocaleDictionaries()
const registeredSizes = { zh: Object.keys(mockHost.catalogs.get('writingDesk::zh') || {}).length, en: Object.keys(mockHost.catalogs.get('writingDesk::en') || {}).length }
mockHost.setActive('en')
mockHost.setActive('en') // 第二次注册后再触发，确认订阅端不会因重注册重复触发改写
const attachNull = attachHostLocale(null)
const detachedActive = hostActiveLocaleId()
const fallbackNoHostZh = resolveEffectiveLocale('auto', 'zh-CN')
const fallbackNoHostEn = resolveEffectiveLocale('auto', 'en')
check('宿主词典注册幂等（先 dispose 再 register，不抛重复注册错），detach 清理登记且不触碰宿主 setLocale',
  reg1 === true && reg2 === true && registeredSizes.zh === zk.length && registeredSizes.en === ek.length + 1 &&
  mockHost.catalogs.size === 0 && attachNull === '' && detachedActive === '' &&
  fallbackNoHostZh === 'zh-CN' && fallbackNoHostEn === 'en' && mockHost.setLocaleCalls === 0)

console.log(fails ? `\ni18n-locales failed: ${fails} / ${total}` : `\ni18n-locales ok（${total} 项，语义 key ${zk.length} 个）`)
process.exit(fails ? 1 : 0)
