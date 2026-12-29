/* 多语言运行时（批次 6 地基；服务端与客户端共用）。
 *
 * 新约定（长期维护目标形态）：点分语义 key（如 shell.brand）查 src/locales/*.js 登记的纯文案资源，
 * 缺词回退英文（en），值用 ICU 子集（{name} / {n, number} / {n, plural...}）经 i18n-icu.js 格式化，不走正则与词尾硬改。
 * 过渡约定（存量未迁业务域）：中文原文 key 仍走 I18N_EN + I18N_EN_PATTERNS + polishEn，随业务域逐批迁移到语义 key 后删除。
 * 宿主 ctx.locale 通过 attachHostLocale / syncHostLocaleDictionaries / resolveEffectiveLocale 接入：
 * 字典注册进命名空间 writingDesk（zh / en），语言偏好支持 'auto'（跟随宿主）/ 'zh-CN' / 'en'。
 */
import { formatIcuMessage, validateIcuTemplate } from './i18n-icu.js'

export const I18N_LOCALES = [
  { id: 'zh-CN', label: '简体中文' },
  { id: 'en', label: 'English' },
]

/* 新语义 key 词典（key 形如 shell.brand，值支持 ICU MessageFormat 子集；英文为回退语言）。
   与下方旧中文原文 key 词典并存仅为按域迁移过渡期：旧路径随 i18n-ui-baseline 清零一并删除。 */
const semanticDicts = { 'zh-CN': {}, en: {} }
const SEMANTIC_KEY_RE = /^[a-z][A-Za-z0-9]*(?:\.[A-Za-z0-9]+)+$/
const HOST_LOCALE_NS = 'writingDesk'
const hostLocaleBridge = { service: null, disposers: [] }

export function registerLocaleMessages(locale, dict) {
  const raw = String(locale || '')
  const loc = /^zh\b/i.test(raw) ? 'zh-CN' : /^en\b/i.test(raw) ? 'en' : raw
  if (!loc) throw new Error('registerLocaleMessages: locale 不能为空')
  const target = semanticDicts[loc] || (semanticDicts[loc] = {})
  for (const [k, v] of Object.entries(dict || {})) {
    if (!SEMANTIC_KEY_RE.test(k)) throw new Error(`语义文案 key 必须是点分小驼峰 ID：${k}`)
    if (typeof v !== 'string' || !v.trim()) throw new TypeError(`语言资源 ${loc}:${k} 的值必须是非空字符串`)
    validateIcuTemplate(v)
    target[k] = v
  }
}

export function attachHostLocale(service) {
  clearHostLocaleRegistrations()
  hostLocaleBridge.service = service && typeof service.getSnapshot === 'function' ? service : null
  return hostActiveLocaleId()
}

function clearHostLocaleRegistrations() {
  for (const off of hostLocaleBridge.disposers.splice(0)) { try { off() } catch { /* ignore */ } }
}

export function hostActiveLocaleId() {
  const s = hostLocaleBridge.service
  if (!s) return ''
  try { const snap = s.getSnapshot(); return String((snap && snap.active) || '') } catch { return '' }
}

/** 把语言偏好（'auto' | 'zh-CN' | 'en'）解析成运行时有效语言；宿主非中文语言统一回退英文。 */
export function resolveEffectiveLocale(pref, fallbackLocale = 'en') {
  if (pref === 'en') return 'en'
  if (pref === 'zh-CN' || pref === 'zh') return 'zh-CN'
  const host = hostActiveLocaleId()
  if (host) return host.toLowerCase().startsWith('zh') ? 'zh-CN' : 'en'
  return String(fallbackLocale || '').toLowerCase().startsWith('zh') ? 'zh-CN' : 'en'
}

/** 把当前语义词典登记到宿主 ctx.locale（命名空间 writingDesk）；先注销旧登记再注册，重复调用幂等不抛。 */
export function syncHostLocaleDictionaries() {
  const s = hostLocaleBridge.service
  if (!s || typeof s.register !== 'function') return false
  clearHostLocaleRegistrations()
  try {
    const offZh = s.register(HOST_LOCALE_NS, 'zh', semanticDicts['zh-CN'] || {})
    const offEn = s.register(HOST_LOCALE_NS, 'en', semanticDicts.en || {})
    hostLocaleBridge.disposers.push(typeof offZh === 'function' ? offZh : () => {}, typeof offEn === 'function' ? offEn : () => {})
    return true
  } catch {
    clearHostLocaleRegistrations()
    return false
  }
}

let currentLocale = 'zh-CN'
const extraDicts = {}
const extraPatterns = {}
const extraTemplates = {}
const missingKeys = new Set()

export function normalizeLocale(v) {
  return /^en\b/i.test(String(v || '')) || String(v || '').toLowerCase() === 'en' ? 'en' : 'zh-CN'
}

function escapeRe(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** 把带 {name} 占位符的词典条目编译成兜底模板，供未显式 t() 的动态文本复用（如「注释 3 的内容…」）。 */
function compileTemplates(dict) {
  const list = []
  const numericNames = new Set(['n', 'm', 'ch', 'chapters', 'sections', 'total', 'words', 'done', 'planned', 'inbox', 'todo', 'unclassified', 'uncommitted', 'issues', 'blank', 'refs', 'linked', 'processed', 'expected', 'num', 'count', 'days', 'min', 'max', 'def', 'pct', 'shown', 'active', 'streak', 'added', 'items', 'cited', 'notes', 'anno'])
  for (const key of Object.keys(dict || {})) {
    if (!/\{\w+\}/.test(key)) continue
    const names = []
    const src = escapeRe(key).replace(/\\\{(\w+)\\\}/g, (m, n) => {
      names.push(n)
      // 数值占位符只捕获数字（含千分位/分数/区间），避免把「文献 1 篇」里的「1 篇」整体吞进 {n} 产出中英混血串
      return numericNames.has(n) ? '([\\d][\\d.,:/\\-–%]*)' : '(.+?)'
    })
    if (!names.length) continue
    list.push({ re: new RegExp('^' + src + '$'), names, out: String(dict[key]) })
  }
  list.sort((a, b) => b.re.source.length - a.re.source.length)
  return list
}

export function registerLocaleDict(locale, dict) {
  const loc = normalizeLocale(locale)
  extraDicts[loc] = Object.assign(extraDicts[loc] || {}, dict || {})
  extraTemplates[loc] = compileTemplates(extraDicts[loc])
}

export function registerLocalePatterns(locale, patterns) {
  const loc = normalizeLocale(locale)
  extraPatterns[loc] = Array.isArray(patterns) ? patterns.slice() : []
}

export function setLocale(v) {
  currentLocale = normalizeLocale(v)
  return currentLocale
}

export function getLocale() { return currentLocale }
export function isEnglish() { return currentLocale === 'en' }

/** 当前语言词典；由调用方（客户端 00-i18n-register.js / 测试）显式登记，不探测外部全局。 */
function dictFor(locale) {
  return extraDicts[locale] || null
}

function patternsFor(locale) {
  return extraPatterns[locale] || null
}

export function interpolate(template, vars) {
  let out = String(template == null ? '' : template)
  if (!vars || typeof vars !== 'object') return out
  out = out.replace(/\{(\w+)\}/g, (m, name) => Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name] == null ? '' : vars[name]) : m)
  return out
}

const EN_SINGULARS = {
  sections: 'section', subsections: 'subsection', notes: 'note', annotations: 'annotation',
  sources: 'source', references: 'reference', items: 'item', words: 'word', characters: 'character',
  pages: 'page', days: 'day', copies: 'copy', chapters: 'chapter', issues: 'issue', matches: 'match',
  entries: 'entry', files: 'file', paragraphs: 'paragraph', blocks: 'block', results: 'result',
  rules: 'rule', minutes: 'minute', hours: 'hour', projects: 'project', messages: 'message',
  citations: 'citation', comments: 'comment', versions: 'version', backups: 'backup',
}
const EN_COUNT_ADJ = /^(?:unlinked|pending|selected|active|archived|blank|empty|linked|open|matching|missing|available|total|citation|new|edited|updated|stale|remaining|other|unresolved|duplicate)$/

/** 英文单复数收口：把「1 sections / 1 notes / 1 citation issues」这类计数后的复数改单数。 */
function polishEn(text) {
  if (currentLocale !== 'en') return text
  let out = String(text == null ? '' : text)
  out = out.replace(/\b1 ([A-Za-z]+) ([A-Za-z]+)\b/g, (m, adj, noun) => {
    if (EN_COUNT_ADJ.test(adj) && EN_SINGULARS[noun]) return `1 ${adj} ${EN_SINGULARS[noun]}`
    return m
  })
  out = out.replace(/\b1 ([A-Za-z]+)\b/g, (m, noun) => EN_SINGULARS[noun] ? `1 ${EN_SINGULARS[noun]}` : m)
  return out
}

/** 运行时翻译。key = 中文原文（可带 {name} 插值）；ctx 仅用于缺词诊断。 */
export function t(key, vars, ctx) {
  const src = String(key == null ? '' : key)
  if (SEMANTIC_KEY_RE.test(src)) {
    const loc = currentLocale === 'en' ? 'en' : 'zh-CN'
    const dict = semanticDicts[loc]
    let tpl = dict && Object.prototype.hasOwnProperty.call(dict, src) ? dict[src] : undefined
    let tplLoc = loc
    if (tpl === undefined && semanticDicts.en && Object.prototype.hasOwnProperty.call(semanticDicts.en, src)) { tpl = semanticDicts.en[src]; tplLoc = 'en' }
    if (tpl === undefined) {
      missingKeys.add(ctx ? `${ctx}:${src}` : src)
      return src
    }
    return formatIcuMessage(tpl, vars, tplLoc)
  }
  if (currentLocale !== 'en') return interpolate(src, vars)
  const dict = dictFor('en')
  let out = src
  if (dict && Object.prototype.hasOwnProperty.call(dict, src)) out = dict[src]
  else {
    const pats = patternsFor('en')
    if (pats) {
      for (const rule of pats) {
        if (!rule || !rule[0]) continue
        const re = rule[0]
        if (re.test(src)) { out = src.replace(re, rule[1]); break }
      }
    }
  }
  if (out === src && /[\u4e00-\u9fff]/.test(src)) {
    missingKeys.add(ctx ? `${ctx}:${src}` : src)
  }
  return polishEn(interpolate(out, vars))
}

/** 非显式 t() 文本（旧界面 / 动态状态文本）的展示层翻译：精确词典 → 正则规则 → 原样。 */
export function translateText(text) {
  const raw = String(text == null ? '' : text)
  if (currentLocale !== 'en' || !raw) return raw
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(raw)
  const lead = m ? m[1] : ''
  const core = m ? m[2] : raw
  const trail = m ? m[3] : ''
  if (!core || !/[\u4e00-\u9fff]/.test(core)) return raw
  const dict = dictFor('en')
  if (dict && Object.prototype.hasOwnProperty.call(dict, core)) return lead + polishEn(dict[core]) + trail
  // 拆分文本节点常带前导 / 尾随空格（如 ' 份'、'自动备份保留最近 '），词典里对应键也带空格；
  // 先按原文再查一次，命中后去掉词典值首尾空白，再由 lead / trail 复原节点原有空白。
  if (dict && raw !== core && Object.prototype.hasOwnProperty.call(dict, raw)) return lead + polishEn(String(dict[raw]).trim()) + trail
  const pats = patternsFor('en')
  if (pats) {
    for (const rule of pats) {
      if (!rule || !rule[0]) continue
      const re = rule[0]
      if (re.test(core)) return lead + polishEn(core.replace(re, rule[1])) + trail
    }
  }
  const tpls = extraTemplates.en
  if (tpls) {
    for (const tpl of tpls) {
      const m2 = tpl.re.exec(core)
      if (!m2) continue
      let out = tpl.out
      tpl.names.forEach((name, i) => { out = out.split('{' + name + '}').join(m2[i + 1]) })
      return lead + polishEn(out) + trail
    }
  }
  return raw
}

/** 复数辅助：英文按 count===1 选 _one / _other 键；中文返回 base 键。 */
export function tn(baseKey, count, vars) {
  const n = Number(count) || 0
  const key = currentLocale === 'en' ? `${baseKey}${n === 1 ? '_one' : '_other'}` : baseKey
  const merged = Object.assign({ n }, vars || {})
  return t(key, merged)
}

export function consumeI18nMissing() {
  const list = Array.from(missingKeys)
  missingKeys.clear()
  return list
}
export function i18nMissingKeys() { return Array.from(missingKeys) }
