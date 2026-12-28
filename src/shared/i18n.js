/* 多语言运行时（批次 6 地基；服务端与客户端共用）。
 *
 * 约定：t() 的 key 就是中文原文（可含 {name} 占位符），英文词典在 src/shared/i18n-en.js。
 * 中文模式下 t() 原样返回 key，所以「切回中文逐字不变」天然成立；英文缺词时回退中文原文并记录到缺词表。
 * 客户端另有 applyI18nDom() 把尚未显式包 t() 的既有界面文本按同一份英文字典做展示层翻译，
 * 批次 7 会逐步迁成显式 t() 并加硬门禁。
 */
export const I18N_LOCALES = [
  { id: 'zh-CN', label: '简体中文' },
  { id: 'en', label: 'English' },
]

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
  for (const key of Object.keys(dict || {})) {
    if (!/\{\w+\}/.test(key)) continue
    const names = []
    const src = escapeRe(key).replace(/\\\{(\w+)\\\}/g, (m, n) => {
      names.push(n)
      return '(.+?)'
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
