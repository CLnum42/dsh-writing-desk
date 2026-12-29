/* 服务端响应本地化（请求级、无跨请求可变状态）。
 * 客户端 api()/postSse() 发送 x-wd-lang（'zh-CN' | 'en'）。服务端在响应边界按此头下发：
 * - error 字段直接为对应语言的文案（缺省或 zh-CN 保持原中文不动，兼容既有协议与调用方断言）；
 * - 命中目录时附带 errorKey（'err.*' 语义错误 key）供程序分支或后续扩展使用；
 * - 成功响应里的 warning / warnings / syncRisk / gitRisk 同样按目录换成英文（notice.* 目录），
 *   字段名与结构完全不变，目录未命中原样回退；
 * - 原有 code 字段（如 OUTLINE_CONFLICT）完全不变。 */
import { SERVER_ERROR_MESSAGES, SERVER_NOTICE_MESSAGES } from './server-error-messages.js'

export function requestLocaleFromHeaders(headers) {
  const raw = headers && typeof headers.get === 'function' ? headers.get('x-wd-lang') : headers && headers['x-wd-lang']
  return /^en\b/i.test(String(raw || '')) ? 'en' : 'zh-CN'
}

function escapeRe(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function buildCatalog(rows) {
  const exact = new Map()
  const templates = []
  for (const [key, zh, en] of rows) {
    if (!/\{p\d+\}/.test(zh)) {
      exact.set(zh, { key, en })
      continue
    }
    const groupOrder = []
    let last = 0
    let src = '^'
    const re = /\{p(\d+)\}/g
    let m
    while ((m = re.exec(zh))) {
      src += escapeRe(zh.slice(last, m.index))
      groupOrder.push(Number(m[1]))
      const rest = zh.slice(re.lastIndex)
      src += rest.length === 0 ? '([\\s\\S]+)' : '([\\s\\S]+?)'
      last = re.lastIndex
    }
    src += escapeRe(zh.slice(last)) + '$'
    templates.push({ key, en, re: new RegExp(src), groupOrder, weight: src.length })
  }
  templates.sort((a, b) => b.weight - a.weight)
  return {
    match(message) {
      const text = String(message == null ? '' : message)
      if (!text) return null
      const ex = exact.get(text)
      if (ex) return { key: ex.key, en: ex.en, params: null }
      for (const t of templates) {
        const m = t.re.exec(text)
        if (!m) continue
        const params = {}
        for (let i = 0; i < t.groupOrder.length; i++) params['p' + t.groupOrder[i]] = m[i + 1]
        return { key: t.key, en: t.en, params }
      }
      return null
    },
  }
}

const errorCatalog = buildCatalog(SERVER_ERROR_MESSAGES)
const noticeCatalog = buildCatalog(SERVER_NOTICE_MESSAGES)

const MAX_PARAM_DEPTH = 4

function localizeOne(text, depth) {
  const hit = errorCatalog.match(text) || noticeCatalog.match(text)
  if (!hit) return null
  return hit.params ? fillTemplate(hit.en, hit.params, depth + 1) : hit.en
}

/** 占位符里可能嵌着另一条服务端文案（如风险提示、底层报错、二次确认的多个理由），
 * 先各自换成英文再拼进外层模板；嵌套模板会继续填完自己的占位符。
 * 多段用中文分号拼起来的复合详情（如「丢失引用：…；丢失结构节点：…」）逐段翻译，全部命中才替换。 */
function localizedParam(value, depth = 0) {
  const text = String(value == null ? '' : value)
  if (!text || depth >= MAX_PARAM_DEPTH) return text
  if (text.includes('；')) {
    const out = text.split('；').map(part => localizeOne(part, depth))
    if (out.every(part => part !== null)) return out.join('; ')
  }
  const one = localizeOne(text, depth)
  if (one !== null) return one
  // 纯英文 / 数字的列表参数（如结构节点类型 table、list）把中文顿号换成英文逗号
  return /[一-鿿]/.test(text) ? text : text.replace(/、/g, ', ')
}

function fillTemplate(template, params, depth = 0) {
  let out = template
  for (const [k, v] of Object.entries(params || {})) out = out.split('{' + k + '}').join(localizedParam(v, depth))
  return out
}

function matchEntry(message) {
  const hit = errorCatalog.match(message)
  if (!hit) return null
  if (!hit.params) return { key: hit.key, en: hit.en, params: null }
  return { key: hit.key, en: fillTemplate(hit.en, hit.params), params: hit.params }
}

/** 本地化单条服务端提示（成功响应里的 warning/warnings/syncRisk/gitRisk）；未命中保留原文。 */
export function localizeServerNoticeText(text, lang) {
  const source = String(text == null ? '' : text)
  if (lang !== 'en' || !source) return source
  const hit = noticeCatalog.match(source)
  return hit ? fillTemplate(hit.en, hit.params) : source
}

/** 本地化成功响应里的提示字段，只改文本、不动结构与其他字段。 */
export function localizeServerNoticePayload(payload, lang) {
  if (lang !== 'en' || !payload || typeof payload !== 'object') return payload
  let next = payload
  for (const field of ['warning', 'syncRisk', 'gitRisk']) {
    const value = next[field]
    if (typeof value !== 'string' || !value) continue
    const localized = localizeServerNoticeText(value, lang)
    if (localized === value) continue
    if (next === payload) next = { ...payload }
    next[field] = localized
  }
  if (Array.isArray(next.warnings) && next.warnings.length) {
    let changed = false
    const items = next.warnings.map(w => {
      if (typeof w !== 'string') return w
      const localized = localizeServerNoticeText(w, lang)
      if (localized !== w) changed = true
      return localized
    })
    if (changed) {
      if (next === payload) next = { ...payload }
      next.warnings = items
    }
  }
  return next
}

/** 本地化服务端错误消息；zh-CN 或目录未命中时保留原文。 */
export function localizeServerErrorMessage(message, lang) {
  const text = String(message == null ? '' : message)
  if (lang !== 'en' || !text) return { error: text }
  const hit = matchEntry(text)
  if (!hit) return { error: text }
  return { error: hit.en, errorKey: hit.key }
}

/** 本地化 { error, code?, ... } 形式的 JSON 错误响应，保留 code 与其余字段。 */
export function localizeServerErrorPayload(payload, lang) {
  if (!payload || typeof payload !== 'object' || typeof payload.error !== 'string') return payload
  const { error, errorKey } = localizeServerErrorMessage(payload.error, lang)
  const next = { ...payload, error }
  if (errorKey && !next.errorKey) next.errorKey = errorKey
  return next
}

/** 本地化 SSE type:'error' 帧（兼容 error 或 message 两种字段名），保留字段名与其余字段。 */
export function localizeSseErrorFrame(frame, lang) {
  if (!frame || typeof frame !== 'object' || frame.type !== 'error') return frame
  let out = frame
  if (typeof frame.error === 'string') out = localizeServerErrorPayload({ ...out, error: frame.error }, lang)
  if (typeof frame.message === 'string') {
    const hit = localizeServerErrorMessage(frame.message, lang)
    out = { ...out, message: hit.error }
    if (hit.errorKey && !out.errorKey) out.errorKey = hit.errorKey
  }
  return out
}
