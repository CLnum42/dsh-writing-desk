/* 多语言运行时（服务端与客户端共用）。
 *
 * 仅支持点分语义 key（如 shell.brand），查 src/locales/*.js 登记的纯文案资源，
 * 中文缺词回退英文（en），值用 ICU 子集（{name} / {n, number} / {n, plural...}）经 i18n-icu.js 格式化，
 * 不走中文原文 key、正则规则或词尾硬改。
 * 宿主 ctx.locale 通过 attachHostLocale / syncHostLocaleDictionaries / resolveEffectiveLocale 接入：
 * 字典注册进命名空间 writingDesk（zh / en），语言偏好支持 'auto'（跟随宿主）/ 'zh-CN' / 'en'。
 */
import { formatIcuMessage, validateIcuTemplate } from './i18n-icu.js'

export const I18N_LOCALES = [
  { id: 'zh-CN', label: '简体中文' },
  { id: 'en', label: 'English' },
]

/* 语义 key 词典（key 形如 shell.brand，值支持 ICU MessageFormat 子集；英文为回退语言）。 */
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
const missingKeys = new Set()

export function normalizeLocale(v) {
  return /^en\b/i.test(String(v || '')) || String(v || '').toLowerCase() === 'en' ? 'en' : 'zh-CN'
}

export function setLocale(v) {
  currentLocale = normalizeLocale(v)
  return currentLocale
}

export function getLocale() { return currentLocale }
export function isEnglish() { return currentLocale === 'en' }

/** 运行时语义翻译：查当前语言语义词典 → 回退英文（按英文规则格式化 ICU）→ 记 missingKeys 并返回 key 本身。 */
export function t(key, vars, ctx) {
  const src = String(key == null ? '' : key)
  const loc = currentLocale === 'en' ? 'en' : 'zh-CN'
  if (SEMANTIC_KEY_RE.test(src)) {
    const dict = semanticDicts[loc]
    let tpl = dict && Object.prototype.hasOwnProperty.call(dict, src) ? dict[src] : undefined
    let tplLoc = loc
    if (tpl === undefined && semanticDicts.en && Object.prototype.hasOwnProperty.call(semanticDicts.en, src)) { tpl = semanticDicts.en[src]; tplLoc = 'en' }
    if (tpl !== undefined) return formatIcuMessage(tpl, vars, tplLoc)
  }
  missingKeys.add(ctx ? `${ctx}:${src}` : src)
  return src
}

export function consumeI18nMissing() {
  const list = Array.from(missingKeys)
  missingKeys.clear()
  return list
}
export function i18nMissingKeys() { return Array.from(missingKeys) }
