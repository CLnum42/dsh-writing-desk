// 助手素材显示名与质量标记（服务端与客户端共用）：显示名只是派生数据，不写回用户素材。
// 约束：只依赖同目录纯函数，不碰 Node / DOM API。

const MATERIAL_COLOR_NAMES = Object.freeze({
  '#ffd400': '黄', '#ff6666': '红', '#5fb236': '绿', '#2ea8e5': '蓝',
  '#a28ae5': '紫', '#e56eee': '粉', '#f19837': '橙', '#aaaaaa': '灰',
})

function materialClip(value, max = 40) {
  const s = String(value == null ? '' : value).replace(/\s+/g, ' ').trim()
  const cap = Math.max(1, Math.round(Number(max) || 40))
  return s.length > cap ? s.slice(0, cap) + '…' : s
}

function materialColorName(hex) {
  const key = String(hex || '').trim().toLowerCase()
  if (!key) return ''
  return MATERIAL_COLOR_NAMES[key] || key
}

function materialLooksHtml(raw) {
  return /^\s*<(?:p|div|h[1-6]|ul|ol|li|blockquote|table|section|article)\b/i.test(String(raw || ''))
}

/** 素材正文转显示用纯文本（保留标题换行；去掉 Zotero 导出回链与引文括号，不改原数据）。 */
function materialPlainContent(content) {
  let raw = String(content == null ? '' : content)
  if (materialLooksHtml(raw)) {
    raw = raw
      .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<h([1-3])[^>]*>([\s\S]*?)<\/h\1>/gi, (m, n, body) => `\n${'#'.repeat(Number(n) || 1)} ${body.replace(/<[^>]+>/g, ' ')}\n`)
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|blockquote|h[1-6])>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'")
  }
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(/\[图片批注(?:\s*·\s*p\.[^\]]*)?\]/g, ' ')
    // 列表摘要按字符数截断时可能停在占位符 / 引文括号中间，尾部残片一并清掉
    .replace(/\[图片批注[^\]]*$/g, ' ')
    .replace(/\[\[(?:cite|xref|note|chat|anno|figure|tablecap|tablenote):[^\]\n]*\]\]/g, ' ')
    .replace(/[（(][^()（）]{0,90}?(?:19|20)\d{2}[a-z]?,\s*pp?\.\s*[\d\-–—]+[^()（）]{0,24}[)）]/g, ' ')
    .replace(/[（(][^()（）]{0,90}?(?:19|20)\d{2}[a-z]?(?:,[^()（）]{0,24})?$/g, ' ')
    .replace(/(?:^|\s)Referred in\s[\s\S]*?(?=\sReferred in\s|$)/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim()
}

/** 素材正文开头的小标题（Markdown `#` 或 HTML h1–h3），没有返回空串。 */
function materialLeadHeading(content) {
  const raw = String(content == null ? '' : content).trim()
  if (!raw) return ''
  const md = raw.match(/^#{1,6}\s+([^\n]+)/)
  if (md) return materialClip(md[1].replace(/[*_`~]{1,3}/g, ''), 60)
  if (materialLooksHtml(raw)) {
    const html = raw.match(/^\s*<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/i)
    if (html) return materialClip(html[1].replace(/<[^>]+>/g, ' ').replace(/&nbsp;/gi, ' '), 60)
  }
  return ''
}

/** 正文首句（去掉开头孤立的标点，按句末切分后截断）。 */
function materialFirstSentence(content, max = 40) {
  const plain = materialPlainContent(content)
    .replace(/^#{1,6}\s+[^\n]+\n*/gm, '')
    .replace(/\s+/g, ' ')
    .replace(/^[：、，,。;；:!！？\s]+/, '')
    .trim()
  if (!plain) return ''
  const m = plain.match(/^[^。！？；.!?;]+[。！？；.!?;]?/)
  return materialClip(m ? m[0].trim() : plain, max)
}

/**
 * OCR 噪声启发式检测（保守，只标不改）：全角字母数字、缺字框、异常符号与标点连排。
 * 返回 { noisy, reasons[] }；阈值按「宁可少标也不错标」处理，供界面徽标与提示词提醒共用。
 */
export function detectOcrNoise(text) {
  const s = String(text == null ? '' : text)
  const reasons = []
  if (!s.trim()) return { noisy: false, reasons }
  if (/[Ａ-Ｚａ-ｚ０-９]/.test(s)) reasons.push('全角字母数字')
  if (/[□〓]/.test(s)) reasons.push('缺字框')
  if (/[＾]|\uFFFD/.test(s)) reasons.push('异常符号')
  if (/[．／［］]/.test(s)) reasons.push('全角标点异常')
  if (/(?:[，、]{2,}|。\s*[，、]|，\s*[。、])/.test(s)) reasons.push('标点连排')
  if (/^[：、]{2}|^：、/.test(s.trim())) reasons.push('句首标点异常')
  return { noisy: reasons.length > 0, reasons }
}

function materialIsOcrNoise(text) {
  return detectOcrNoise(text).noisy
}

function refKeyOf(ref) {
  return String((ref && (ref.key || ref.id)) || '').trim()
}

function refYearOf(ref) {
  const m = String((ref && (ref.date || ref.year)) || '').match(/(?:18|19|20)\d{2}/)
  return m ? m[0] : ''
}

function refAuthorOf(ref) {
  const list = Array.isArray(ref && ref.creators) ? ref.creators : []
  const first = list.find(c => c && c.creatorType !== 'editor') || list[0] || null
  if (!first) return ''
  return materialClip(first.lastName || first.name || [first.firstName, first.lastName].filter(Boolean).join(' ') || '', 24)
}

function refShortOf(ref, key) {
  if (!ref) return key ? `条目 ${materialClip(key, 12)}` : ''
  return materialClip(ref.shortTitle || ref.title || '', 24) || (key ? `条目 ${materialClip(key, 12)}` : '')
}

/** 重复标题文献（归一化标题相同且各 ≥2 条）；返回 id 集合，不自动合并。 */
function duplicateRefIds(refs) {
  const groups = new Map()
  for (const ref of Array.isArray(refs) ? refs : []) {
    if (!ref || ref.status === 'missing') continue
    const id = refKeyOf(ref)
    if (!id) continue
    const key = String(ref.title || '').replace(/\s+/g, '').replace(/[《》〈〉“”"':：,，.。!！?？\-—–()（）]/g, '').toLowerCase()
    if (!key) continue
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(id)
  }
  const out = new Set()
  for (const ids of groups.values()) if (ids.length > 1) for (const id of ids) out.add(id)
  return out
}

function chapterTitleOf(node, num) {
  const title = materialClip((node && node.title) || '未命名章节', 80) || '未命名章节'
  const n = num && (typeof num === 'string' ? num : num.number)
  if (!n) return title
  // 标题已带中文序号 / 阿拉伯编号时不再重复加编号
  if (/^(?:[一二三四五六七八九十百]+、|\d+(?:\.\d+)*[\s、.．])/.test(title)) return title
  return `${n} ${title}`
}

/**
 * 统一生成一批素材的显示名：规则见《AI 助手功能与页面整体优化方案》§4.1。
 * 返回 Map(`${kind}|${id}` → { kind, id, title, base, sourceKind, color, colorName, page, ocrNoise, duplicateRef })。
 */
export function buildMaterialTitleMap({ notes = [], refs = [], chapters = [] } = {}) {
  const out = new Map()
  const refsByKey = new Map()
  for (const r of Array.isArray(refs) ? refs : []) {
    const id = refKeyOf(r)
    if (id) refsByKey.set(id, r)
  }
  const dupRefs = duplicateRefIds(refs)
  const put = (kind, id, base, meta = {}) => {
    const key = `${kind}|${id}`
    if (!id || out.has(key)) return
    out.set(key, { kind, id, base, title: base, ...meta })
  }

  for (const note of Array.isArray(notes) ? notes : []) {
    if (!note || !note.id) continue
    const id = String(note.id)
    const isAnno = note.kind === 'zotero-annotation'
    const src = note.source && typeof note.source === 'object' ? note.source : {}
    const itemKey = String(src.itemKey || '').trim()
    const ref = itemKey ? refsByKey.get(itemKey) : null
    const work = itemKey ? refShortOf(ref, itemKey) : ''
    const page = Number(src.page)
    const hasPage = Number.isFinite(page) && page > 0 ? page : 0
    const color = String(src.color || '').trim().toLowerCase()
    const rawText = note.content != null ? note.content : (note.text || '')
    const plain = materialPlainContent(rawText)

    if (isAnno) {
      const sentence = materialFirstSentence(rawText, 40)
      const base = [work || '批注', hasPage ? `p.${hasPage}` : '', sentence].filter(Boolean).join(' · ')
      put('annotation', id, base, {
        sourceKind: 'annotation', color, colorName: materialColorName(color), page: hasPage || null,
        ocrNoise: materialIsOcrNoise(rawText || note.title || ''),
      })
      continue
    }

    const sourceKind = String(src.kind || note.kind || 'note')
    if (sourceKind === 'file-block') {
      const baseName = String(src.fileName || '').replace(/\.[A-Za-z0-9]{1,8}$/, '')
      const headingRaw = String(src.heading || '').trim()
      const heading = headingRaw ? headingRaw.split(/\s*[›>]\s*/).filter(Boolean).pop() : ''
      const piece = heading || materialFirstSentence(rawText, 30) || (Number.isFinite(Number(src.blockIndex)) ? `段 ${src.blockIndex}` : '')
      put('note', id, [baseName || '文件段落', piece].filter(Boolean).join(' · '), { sourceKind })
    } else if (sourceKind === 'image-note' || sourceKind === 'image-file') {
      const base = work ? `${work} · 图片${hasPage ? ` p.${hasPage}` : ''}` : (materialClip(note.title, 40) || '图片笔记')
      put('note', id, base, { sourceKind, page: hasPage || null })
    } else if (sourceKind === 'zotero-note' || sourceKind === 'zotero') {
      const heading = materialLeadHeading(rawText)
      const lead = heading || materialFirstSentence(rawText, 40)
      const base = [work || 'Zotero 笔记', lead || '笔记'].join(' · ')
      put('note', id, base, { sourceKind })
    } else {
      const title = materialClip(note.title, 60)
      const base = title && title !== '未命名笔记' ? title : (materialFirstSentence(rawText, 40) || '未命名笔记')
      put('note', id, base, { sourceKind })
    }
  }

  for (const ref of Array.isArray(refs) ? refs : []) {
    if (!ref || ref.status === 'missing') continue
    const id = refKeyOf(ref)
    if (!id) continue
    const short = refShortOf(ref, id)
    const year = refYearOf(ref)
    const author = refAuthorOf(ref)
    const dup = dupRefs.has(id)
    const parts = [short, year, author].filter(Boolean)
    if (dup) {
      const abstractLead = materialFirstSentence(ref.abstractNote || '', 30)
      if (abstractLead) parts.push(abstractLead)
    }
    put('ref', id, parts.join(' · ') || short, { sourceKind: 'ref', duplicateRef: dup })
  }

  for (const node of Array.isArray(chapters) ? chapters : []) {
    if (!node || !node.id) continue
    const num = node.__num != null ? node.__num : (node.number != null ? node.number : '')
    const name = chapterTitleOf(node, num)
    put('chapter', String(node.id), name, { sourceKind: 'chapter' })
    put('plan', String(node.id), name, { sourceKind: 'plan' })
  }

  // 同名兜底：批注先补颜色名，仍撞名再补序号；其余补序号，保证列表里不出现两条完全相同的显示名
  const byBase = new Map()
  for (const entry of out.values()) {
    if (!byBase.has(entry.base)) byBase.set(entry.base, [])
    byBase.get(entry.base).push(entry)
  }
  for (const group of byBase.values()) {
    if (group.length < 2) continue
    const tried = new Map()
    for (const entry of group) {
      if (entry.kind === 'annotation' && entry.colorName) {
        const withColor = `${entry.base} · ${entry.colorName}`
        entry.title = withColor
        tried.set(withColor, (tried.get(withColor) || 0) + 1)
      } else {
        entry.title = entry.base
        tried.set(entry.base, (tried.get(entry.base) || 0) + 1)
      }
    }
    const counters = new Map()
    for (const entry of group) {
      const n = (counters.get(entry.title) || 0) + 1
      counters.set(entry.title, n)
      if (n > 1) entry.title = `${entry.title}（${n}）`
    }
  }
  return out
}

export function materialTitleOf(map, kind, id, fallback = '') {
  const hit = map && typeof map.get === 'function' ? map.get(`${kind}|${String(id || '')}`) : null
  return (hit && hit.title) || String(fallback || '') || '未命名素材'
}

export function materialMetaOf(map, kind, id) {
  return (map && typeof map.get === 'function' ? map.get(`${kind}|${String(id || '')}`) : null) || null
}

/** 项目设置里可填写含义的 5 种常用批注颜色（与素材页 / 选择器色点同一 hex）。 */
export const MATERIAL_COLOR_MEANING_PALETTE = Object.freeze([
  Object.freeze({ hex: '#ffd400', label: '黄' }),
  Object.freeze({ hex: '#ff6666', label: '红' }),
  Object.freeze({ hex: '#5fb236', label: '绿' }),
  Object.freeze({ hex: '#2ea8e5', label: '蓝' }),
  Object.freeze({ hex: '#a28ae5', label: '紫' }),
])

/** 清理项目级「批注颜色含义」：只收 5 种常用色，每条含义最多 40 字，空值移除；旧项目无此字段按空对象处理。 */
export function normalizeColorMeanings(raw) {
  const out = {}
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
  const allowed = new Set(MATERIAL_COLOR_MEANING_PALETTE.map(x => x.hex))
  for (const [k, v] of Object.entries(raw)) {
    const key = String(k || '').trim().toLowerCase()
    if (!allowed.has(key)) continue
    const text = String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, 40)
    if (text) out[key] = text
  }
  return out
}
