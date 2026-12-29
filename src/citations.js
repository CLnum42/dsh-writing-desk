import { flattenOutline } from './outline.js'
import { citationMarkerParts, expandCitationKeys, formatCommentCitationMarkers, formatCitationLocator, commentCitationKeysOf, resolveAllCommentCitations, citationShortAuthor } from './shared/citations-format.js'

export const MARKER_RE = /\[\[cite:([^\]]+)\]\]/g
/** 每次取一枚新的全局正则：模块级 /g 正则带 lastIndex，异步循环里 await 期间会被并发导出重置而漏扫或串位。 */
const freshMarkerRe = () => /\[\[cite:([^\]]+)\]\]/g

export const STYLE_IDS = {
  gb7714: 'china-national-standard-gb-t-7714-2015-numeric',
  apa: 'apa',
}

export function parseMarkerKeys(raw) {
  return citationMarkerParts(raw).keys
}

/**
 * 把正文里的内部引用标记 [[cite:键]] 换成助手/模型能读懂的文字：
 * 明确告诉模型这是「已在正文解析生效的文献引用」，避免把键误当成待补占位符。
 */
export function annotateDraftCitations(text, refs = []) {
  const byKey = new Map()
  for (const r of (Array.isArray(refs) ? refs : [])) {
    if (!r || r.status === 'missing') continue
    const k = String(r.key || r.id || '').trim()
    if (k) byKey.set(k, r)
  }
  return String(text == null ? '' : text).replace(/\[\[cite:([^\]]+)\]\]/g, (m, raw) => {
    const keys = parseMarkerKeys(raw)
    if (!keys.length) return m
    return keys.map(k => {
      const r = byKey.get(k)
      const t = r && String(r.title || '').trim() ? `：${String(r.title).trim().slice(0, 60)}` : ''
      return `[文献引用${t}（已解析生效，键 ${k}）]`
    }).join('')
  })
}

export function creatorNames(ref) {
  const creators = Array.isArray(ref?.creators) ? ref.creators : []
  const names = creators
    .map(c => (c.lastName && c.firstName ? `${c.lastName} ${c.firstName}` : c.lastName || c.name || c.firstName || '').trim())
    .filter(Boolean)
  return names
}

export function shortAuthor(ref, opts = {}) {
  return citationShortAuthor(ref, opts)
}

export function refYear(ref) {
  const m = String(ref?.date || '').match(/\d{4}/)
  return m ? m[0] : 'n.d.'
}

function fallbackApaInText(refs, language) {
  const parts = refs.map(r => `${shortAuthor(r, { styleKey: 'apa', language })}, ${refYear(r)}`)
  return `(${parts.join('; ')})`
}

function fallbackReference(ref, language) {
  const names = creatorNames(ref).slice(0, 3).join(', ')
  const year = refYear(ref)
  const source = ref.publicationTitle || ref.publisher || ref.university || ''
  const title = ref.title || (language === 'en' ? '(untitled)' : '（无题名')
  return `${names}${names ? '. ' : ''}${title}. ${source ? source + ', ' : ''}${year}.`
}

/**
 * Check citation markers against the project's reference pool and each chapter's assignment.
 * @returns {{chapterId:string, chapterTitle:string, key:string, reason:'missing'|'unassigned'}[]}
 */
export function collectIssues(chapters, refs) {
  // 已不在 Zotero 的文献（status === 'missing'）按「缺失文献」报出；仅移出项目集合的（leftProject）仍在池里，不报错
  const pool = new Set((refs || []).filter(r => r && r.status !== 'missing').map(r => r.key))
  const issues = []
  for (const { node } of flattenOutline(chapters || [])) {
    const draft = String(node.draft || '')
    const re = freshMarkerRe()
    let m
    while ((m = re.exec(draft))) {
      for (const key of parseMarkerKeys(m[1])) {
        if (!pool.has(key)) {
          issues.push({ chapterId: node.id, chapterTitle: node.title, key, reason: 'missing' })
        } else {
          const assigned = expandCitationKeys(node.refKeys)
          if (assigned.length > 0 && !assigned.includes(key)) {
            issues.push({ chapterId: node.id, chapterTitle: node.title, key, reason: 'unassigned' })
          }
        }
      }
    }
  }
  // de-dup by chapter+key+reason
  const seen = new Set()
  return issues.filter(i => {
    const k = `${i.chapterId}|${i.key}|${i.reason}`
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}

/**
 * Format all chapter drafts + reference list in the project's citation style.
 * Citations are resolved through Zotero MCP (CSL) with a local fallback.
 */
export async function formatDocument({ chapters, refs, styleKey, zotero, language }) {
  const refsByKey = new Map((refs || []).filter(r => r && r.status !== 'missing').map(r => [r.key, r]))
  const orderedKeys = []
  const seen = new Set()
  const scanKeys = text => {
    const re = freshMarkerRe()
    let m
    while ((m = re.exec(String(text || '')))) {
      for (const key of parseMarkerKeys(m[1])) {
        if (refsByKey.has(key) && !seen.has(key)) {
          seen.add(key)
          orderedKeys.push(key)
        }
      }
    }
  }
  for (const { node } of flattenOutline(chapters || [])) {
    scanKeys(node.draft)
    // 注释正文里的文献引用同样纳入全文编号顺序（结构化 doc + 旧 body 标记）
    for (const c of Array.isArray(node.comments) ? node.comments : []) {
      for (const k of commentCitationKeysOf(c)) {
        if (refsByKey.has(k) && !seen.has(k)) { seen.add(k); orderedKeys.push(k) }
      }
      scanKeys(c && c.body)
    }
  }
  const style = styleKey === 'apa' ? 'apa' : 'gb7714'
  const styleId = STYLE_IDS[style]
  const numberByKey = new Map(orderedKeys.map((k, i) => [k, i + 1]))
  const apaCache = new Map()
  const zoteroOk = { value: Boolean(zotero) }
  const warnings = []
  // 含本地字段修正（P2）的文献：Zotero 的 CSL 接口只认库内原始元数据，会忽略写作台修正；
  // 所以涉及这些文献的文内引用 / 参考文献列表改走本地格式化，确保导出与界面预览一致。
  const localCorrectedKeys = new Set((refs || [])
    .filter(r => r && (r.localCorrected || (r.localOverrides && Object.keys(r.localOverrides).length)))
    .map(r => r.key))
  const needsLocalFormat = keys => (Array.isArray(keys) ? keys : [keys]).some(k => localCorrectedKeys.has(k))

  async function apaInText(keys) {
    const cacheKey = keys.join('|')
    if (apaCache.has(cacheKey)) return apaCache.get(cacheKey)
    let cite = ''
    if (zoteroOk.value && !needsLocalFormat(keys)) {
      try {
        const res = await zotero.getCitation({ itemKeys: keys, style: 'apa', mode: 'citation', contentType: 'text' })
        cite = String(res.content || '').trim()
      } catch (error) {
        zoteroOk.value = false
        warnings.push(`Zotero 引用格式调用失败，已回退本地格式：${error.message}`)
      }
    }
    if (!cite) cite = fallbackApaInText(keys.map(k => refsByKey.get(k)), language)
    apaCache.set(cacheKey, cite)
    return cite
  }

  async function formatDraft(draft) {
    const text = String(draft || '')
    const parts = []
    let last = 0
    const re = freshMarkerRe()
    let m
    while ((m = re.exec(text))) {
      parts.push(text.slice(last, m.index))
      const meta = citationMarkerParts(m[1])
      const keys = meta.keys
      const valid = [...new Set(keys.filter(k => refsByKey.has(k)))]
      const invalid = keys.filter(k => !refsByKey.has(k))
      let rendered = ''
      if (valid.length === 0) {
        rendered = language === 'en' ? `[?missing reference:${keys.join(',')}]` : `[?缺失文献:${keys.join(',')}]`
      } else if (style === 'gb7714') {
        const nums = valid.map(k => numberByKey.get(k)).filter(Boolean).sort((a, b) => a - b)
        rendered = `[${nums.join(',')}]`
        const loc = formatCitationLocator(meta.locator, 'gb7714')
        if (loc) rendered += /^[\d]/.test(loc) ? loc : ` ${loc}`
        if (invalid.length) rendered += language === 'en' ? `[?missing reference:${invalid.join(',')}]` : `[?缺失文献:${invalid.join(',')}]`
        rendered = meta.prefix + rendered + meta.suffix
      } else {
        rendered = await apaInText(valid)
        const loc = formatCitationLocator(meta.locator, 'apa')
        // 作者—年份制（同 Zotero Word 插件）：前缀、页码范围、后缀都写进圆括号里
        if (rendered.startsWith('(') && rendered.endsWith(')')) {
          let inner = rendered.slice(1, -1)
          if (loc) inner += `, ${loc}`
          rendered = `(${meta.prefix}${inner}${meta.suffix})`
        } else {
          rendered = meta.prefix + rendered + (loc ? `, ${loc}` : '') + meta.suffix
        }
        if (invalid.length) rendered += language === 'en' ? ` [?missing reference:${invalid.join(',')}]` : ` [?缺失文献:${invalid.join(',')}]`
      }
      parts.push(rendered)
      last = m.index + m[0].length
    }
    parts.push(text.slice(last))
    return parts.join('')
  }

  const formatted = new Map()
  const formattedComments = new Map()
  // 注释引用按全文顺序统一解析：首次完整引 / 紧邻同上(Ibid.) / 非紧邻前引(短引)
  const resolvedComments = resolveAllCommentCitations({ chapters: chapters || [], refs: refs || [], styleKey: style, language })
  for (const { node } of flattenOutline(chapters || [])) {
    formatted.set(node.id, await formatDraft(node.draft))
    for (const c of Array.isArray(node.comments) ? node.comments : []) {
      if (!c || !c.id) continue
      const entry = resolvedComments.get(`${node.id}:${c.id}`)
      if (entry) {
        formattedComments.set(`${node.id}:${c.id}`, entry.text)
      } else {
        const body = String(c.body || '')
        formattedComments.set(`${node.id}:${c.id}`, /\[\[cite:/.test(body) ? formatCommentCitationMarkers(body, { refs, styleKey: style, language }) : body)
      }
    }
  }

  let references = []
  if (orderedKeys.length > 0) {
    let content = ''
    if (zoteroOk.value && !needsLocalFormat(orderedKeys)) {
      try {
        const res = await zotero.getCitation({ itemKeys: orderedKeys, style: styleId, mode: 'bibliography', contentType: 'text' })
        content = String(res.content || '').trim()
      } catch (error) {
        zoteroOk.value = false
        warnings.push(`Zotero 参考文献格式调用失败，已回退本地格式：${error.message}`)
      }
    }
    if (content) {
      references = content
        .split(/\r?\n/)
        .map(s => s.trim())
        .filter(Boolean)
    } else {
      references = orderedKeys.map((k, i) => `${style === 'gb7714' ? `[${i + 1}] ` : ''}${fallbackReference(refsByKey.get(k), language)}`)
    }
  }

  return { formatted, formattedComments, references, orderedKeys, warnings: [...new Set(warnings)] }
}