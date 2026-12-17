import { flattenOutline } from './outline.js'

export const MARKER_RE = /\[\[cite:([^\]]+)\]\]/g

export const STYLE_IDS = {
  gb7714: 'china-national-standard-gb-t-7714-2015-numeric',
  apa: 'apa',
}

export const STYLE_LABELS = {
  gb7714: 'GB/T 7714-2015（顺序编码制）',
  apa: 'APA 7',
}

export function parseMarkerKeys(raw) {
  return String(raw || '')
    .split(/[,，;；\s]+/)
    .map(s => s.trim())
    .filter(Boolean)
}

export function creatorNames(ref) {
  const creators = Array.isArray(ref?.creators) ? ref.creators : []
  const names = creators
    .map(c => (c.lastName && c.firstName ? `${c.lastName} ${c.firstName}` : c.lastName || c.name || c.firstName || '').trim())
    .filter(Boolean)
  return names
}

export function shortAuthor(ref) {
  const names = creatorNames(ref)
  if (!names.length) return '佚名'
  if (names.length === 1) return names[0]
  if (names.length === 2) return `${names[0]} & ${names[1]}`
  return `${names[0]} 等`
}

export function refYear(ref) {
  const m = String(ref?.date || '').match(/\d{4}/)
  return m ? m[0] : 'n.d.'
}

function fallbackApaInText(refs) {
  const parts = refs.map(r => `${shortAuthor(r)}, ${refYear(r)}`)
  return `(${parts.join('; ')})`
}

function fallbackReference(ref) {
  const names = creatorNames(ref).slice(0, 3).join(', ')
  const year = refYear(ref)
  const source = ref.publicationTitle || ref.publisher || ref.university || ''
  return `${names}${names ? '. ' : ''}${ref.title || '（无题名'}. ${source ? source + ', ' : ''}${year}.`
}

/**
 * Check citation markers against the project's reference pool and each chapter's assignment.
 * @returns {{chapterId:string, chapterTitle:string, key:string, reason:'missing'|'unassigned'}[]}
 */
export function collectIssues(chapters, refs) {
  const pool = new Set((refs || []).map(r => r.key))
  const issues = []
  for (const { node } of flattenOutline(chapters || [])) {
    const draft = String(node.draft || '')
    let m
    MARKER_RE.lastIndex = 0
    while ((m = MARKER_RE.exec(draft))) {
      for (const key of parseMarkerKeys(m[1])) {
        if (!pool.has(key)) {
          issues.push({ chapterId: node.id, chapterTitle: node.title, key, reason: 'missing' })
        } else if (Array.isArray(node.refKeys) && node.refKeys.length > 0 && !node.refKeys.includes(key)) {
          issues.push({ chapterId: node.id, chapterTitle: node.title, key, reason: 'unassigned' })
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
export async function formatDocument({ chapters, refs, styleKey, zotero }) {
  const refsByKey = new Map((refs || []).map(r => [r.key, r]))
  const orderedKeys = []
  const seen = new Set()
  for (const { node } of flattenOutline(chapters || [])) {
    const draft = String(node.draft || '')
    let m
    MARKER_RE.lastIndex = 0
    while ((m = MARKER_RE.exec(draft))) {
      for (const key of parseMarkerKeys(m[1])) {
        if (refsByKey.has(key) && !seen.has(key)) {
          seen.add(key)
          orderedKeys.push(key)
        }
      }
    }
  }
  const style = styleKey === 'apa' ? 'apa' : 'gb7714'
  const styleId = STYLE_IDS[style]
  const numberByKey = new Map(orderedKeys.map((k, i) => [k, i + 1]))
  const apaCache = new Map()
  const zoteroOk = { value: Boolean(zotero) }
  const warnings = []

  async function apaInText(keys) {
    const cacheKey = keys.join('|')
    if (apaCache.has(cacheKey)) return apaCache.get(cacheKey)
    let cite = ''
    if (zoteroOk.value) {
      try {
        const res = await zotero.getCitation({ itemKeys: keys, style: 'apa', mode: 'citation', contentType: 'text' })
        cite = String(res.content || '').trim()
      } catch (error) {
        zoteroOk.value = false
        warnings.push(`Zotero 引用格式调用失败，已回退本地格式：${error.message}`)
      }
    }
    if (!cite) cite = fallbackApaInText(keys.map(k => refsByKey.get(k)))
    apaCache.set(cacheKey, cite)
    return cite
  }

  async function formatDraft(draft) {
    const text = String(draft || '')
    const parts = []
    let last = 0
    let m
    MARKER_RE.lastIndex = 0
    while ((m = MARKER_RE.exec(text))) {
      parts.push(text.slice(last, m.index))
      const keys = parseMarkerKeys(m[1])
      const valid = [...new Set(keys.filter(k => refsByKey.has(k)))]
      const invalid = keys.filter(k => !refsByKey.has(k))
      if (valid.length === 0) {
        parts.push(`[?缺失文献:${keys.join(',')}]`)
      } else if (style === 'gb7714') {
        const nums = valid.map(k => numberByKey.get(k)).filter(Boolean).sort((a, b) => a - b)
        parts.push(`[${nums.join(',')}]`)
        if (invalid.length) parts.push(`[?缺失文献:${invalid.join(',')}]`)
      } else {
        parts.push(await apaInText(valid))
        if (invalid.length) parts.push(`[?缺失文献:${invalid.join(',')}]`)
      }
      last = m.index + m[0].length
    }
    parts.push(text.slice(last))
    return parts.join('')
  }

  const formatted = new Map()
  for (const { node } of flattenOutline(chapters || [])) {
    formatted.set(node.id, await formatDraft(node.draft))
  }

  let references = []
  if (orderedKeys.length > 0) {
    let content = ''
    if (zoteroOk.value) {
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
      references = orderedKeys.map((k, i) => `${style === 'gb7714' ? `[${i + 1}] ` : ''}${fallbackReference(refsByKey.get(k))}`)
    }
  }

  return { formatted, references, orderedKeys, warnings: [...new Set(warnings)] }
}