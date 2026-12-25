// 本机文字体检 + 统一用词：服务端（POST /projects/:id/lint）与客户端（统一用词弹窗 / ④ 检查页）共用的纯函数。
// 约束：不要 import 任何模块，不要使用 DOM / Node API；调用方把扁平化后的章节列表传进来。

export const TEXT_HEALTH_CATEGORY_LABELS = { terminology: '术语', punctuation: '标点', typo: '用字' }

/** 把统一用词输入（数组或「术语 | 变体1, 变体2 | 备注」文本）规范成 [{ term, variants:[], note }]。 */
export function normalizeTerminology(input) {
  let rows = []
  if (Array.isArray(input)) rows = input
  else if (typeof input === 'string') {
    rows = input.split(/\r?\n/).map(line => {
      const raw = line.trim()
      if (!raw) return null
      const parts = raw.split(/[|｜\t]/).map(x => x.trim())
      return { term: parts[0] || '', variants: parts[1] || '', note: parts[2] || '' }
    }).filter(Boolean)
  } else if (input && typeof input === 'object') {
    rows = Array.isArray(input.terms) ? input.terms : []
  } else return []
  const out = []
  const seen = new Set()
  for (const row of rows) {
    if (!row) continue
    const term = String(typeof row === 'string' ? row : (row.term != null ? row.term : '')).replace(/\s+/g, ' ').trim().slice(0, 80)
    if (!term) continue
    const key = term.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    const rawVar = typeof row === 'string' ? '' : (Array.isArray(row.variants) ? row.variants.join(',') : String(row.variants != null ? row.variants : row.variant || ''))
    const variants = []
    const vSeen = new Set()
    for (const v0 of rawVar.split(/[,，;；、\n|｜]+/)) {
      const v = v0.replace(/\s+/g, ' ').trim().slice(0, 80)
      if (!v || v === term || vSeen.has(v)) continue
      vSeen.add(v)
      variants.push(v)
    }
    const note = String(typeof row === 'string' ? '' : (row.note != null ? row.note : '')).replace(/\s+/g, ' ').trim().slice(0, 200)
    out.push({ term, variants, note })
    if (out.length >= 200) break
  }
  return out
}

/** 统一用词 → 给 AI 偏好注入的一行行说明。 */
export function terminologyPromptLines(terms) {
  const list = normalizeTerminology(terms)
  return list.map(t => `- ${t.term}${t.variants.length ? `（避免写作：${t.variants.join('、')}）` : ''}${t.note ? `：${t.note}` : ''}`)
}

function escapeRe(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function isCjk(ch) { return /[\u3400-\u9fff]/.test(ch || '') }

/** 把不改检查的区域（代码块、Markdown 链接地址、引用 / 注释 / 图表标记）替换成等长空格，保持字符下标不变。 */
function maskDraft(draft) {
  const src = String(draft || '').replace(/\r\n?/g, '\n')
  const chars = src.split('')
  const blank = (start, end) => { for (let i = start; i < end && i < chars.length; i++) if (chars[i] !== '\n') chars[i] = ' ' }
  const masks = [
    /```[\s\S]*?(?:```|$)/g,
    /~~~[\s\S]*?(?:~~~|$)/g,
    /\[\[(?:cite|xref|note|chat|anno|figure|tablecap|tablenote):[^\]\n]*\]\]/g,
    /`[^`\n]*`/g,
    /\]\([^)\s]+\)/g,
  ]
  for (const re of masks) {
    let m
    re.lastIndex = 0
    while ((m = re.exec(src))) blank(m.index, m.index + m[0].length)
  }
  return { src, masked: chars.join('') }
}

function contextOf(src, start, end, radius = 14) {
  const a = Math.max(0, start - radius)
  const b = Math.min(src.length, end + radius)
  const text = src.slice(a, b).replace(/\s+/g, ' ').trim()
  return (a > 0 ? '…' : '') + text + (b < src.length ? '…' : '')
}

const FULL_PUNCT = { ',': '，', ';': '；', ':': '：', '!': '！', '?': '？', '.': '。' }

/**
 * 体检单章正文，返回问题列表（start / end 为原稿字符下标，可直接用于定位）。
 * @param {string} draft
 * @param {{ chapterId?:string, chapterTitle?:string, terms?:Array }} opts
 */
export function lintChapterText(draft, opts = {}) {
  const chapterId = opts.chapterId || ''
  const chapterTitle = opts.chapterTitle || ''
  const terms = normalizeTerminology(opts.terms || [])
  const { src, masked } = maskDraft(draft)
  const issues = []
  const seen = new Set()
  const push = (it) => {
    const k = `${it.category}|${it.start}|${it.end}|${it.problem}`
    if (seen.has(k)) return
    seen.add(k)
    issues.push({
      category: it.category,
      categoryLabel: TEXT_HEALTH_CATEGORY_LABELS[it.category] || it.category,
      chapterId,
      chapterTitle,
      start: it.start,
      end: it.end,
      match: it.match != null ? it.match : src.slice(it.start, it.end),
      quote: contextOf(src, it.start, it.end),
      problem: it.problem,
      suggestion: it.suggestion || '',
      term: it.term || '',
      source: 'text-lint',
    })
  }

  /* 1) 术语不一致：先把统一术语本身遮掉，再找变体（避免「现代汉语」里的「现代」误报） */
  for (const entry of terms) {
    const term = entry.term
    if (!term || term.length < 1) continue
    const chars = masked.split('')
    try {
      const reTerm = new RegExp(escapeRe(term), /[A-Za-z]/.test(term) ? 'gi' : 'g')
      let tm
      while ((tm = reTerm.exec(masked))) {
        for (let i = tm.index; i < tm.index + tm[0].length; i++) chars[i] = ' '
        if (tm[0].length === 0) reTerm.lastIndex++
      }
    } catch { /* ignore */ }
    const withoutTerm = chars.join('')
    for (const variant of entry.variants) {
      if (!variant || term.includes(variant) || variant.includes(term)) continue
      let reVar
      try { reVar = new RegExp(escapeRe(variant), /[A-Za-z]/.test(variant) ? 'gi' : 'g') } catch { continue }
      let vm
      let count = 0
      while ((vm = reVar.exec(withoutTerm))) {
        if (vm[0].length === 0) { reVar.lastIndex++; continue }
        const start = vm.index
        const end = start + vm[0].length
        count++
        push({
          category: 'terminology', start, end, match: src.slice(start, end), term,
          problem: `「${src.slice(start, end)}」与统一术语「${term}」不一致`,
          suggestion: `统一为「${term}」${entry.note ? '（' + entry.note + '）' : ''}`,
        })
        if (count >= 30) break
      }
    }
  }

  /* 2) 标点：中文里的半角标点 / 半角括号 / 直引号 / 省略号 / 重复标点 */
  {
    const re = /([\u3400-\u9fff])([,;:!?])|([\u3400-\u9fff])\.(?![a-zA-Z0-9.])/g
    let m
    while ((m = re.exec(masked))) {
      const p = m[2] || '.'
      const pIndex = m.index + 1
      push({
        category: 'punctuation', start: pIndex, end: pIndex + 1, match: p,
        problem: `中文里使用了半角标点「${p}」`,
        suggestion: `改为全角「${FULL_PUNCT[p] || p}」`,
      })
    }
  }
  {
    const re = /\(([^()\n]{0,80}?[\u3400-\u9fff][^()\n]{0,80}?)\)/g
    let m
    while ((m = re.exec(masked))) {
      push({
        category: 'punctuation', start: m.index, end: m.index + m[0].length, match: m[0],
        problem: '中文内容使用了半角括号',
        suggestion: '改为全角括号「（）」',
      })
    }
  }
  {
    const re = /"([^"\n]{0,80}?[\u3400-\u9fff][^"\n]{0,80}?)"/g
    let m
    while ((m = re.exec(masked))) {
      push({
        category: 'punctuation', start: m.index, end: m.index + m[0].length, match: m[0],
        problem: '中文内容使用了英文直引号',
        suggestion: '改为中文引号「“”」',
      })
    }
  }
  {
    const re = /\.{3,}/g
    let m
    while ((m = re.exec(masked))) {
      push({
        category: 'punctuation', start: m.index, end: m.index + m[0].length, match: m[0],
        problem: '省略号写法不规范',
        suggestion: '中文用「……」（六点）',
      })
    }
  }
  {
    const re = /([，。；：！？、])\1+/g
    let m
    while ((m = re.exec(masked))) {
      push({
        category: 'punctuation', start: m.index, end: m.index + m[0].length, match: m[0],
        problem: `标点「${m[1]}」连续重复`,
        suggestion: '只保留一个',
      })
    }
  }

  /* 3) 用字：常见重复字（的的 / 了了 / 是是…）与固定搭配误重 */
  {
    const re = /(的的|了了|是是|在在|地地|得得|和和|与与|及及|并并|而而|但但|也也|就就|都都|还还|把把|被被|让让|我们我们|他们他们|可以可以|进行进行)/g
    let m
    while ((m = re.exec(masked))) {
      push({
        category: 'typo', start: m.index, end: m.index + m[0].length, match: m[0],
        problem: `疑似重复用字「${m[0]}」`,
        suggestion: '删去多余的字（若为有意重复可忽略）',
      })
    }
  }

  issues.sort((a, b) => a.start - b.start || a.end - b.end)
  return issues
}

/**
 * 对扁平章节列表逐节体检并汇总。
 * @param {Array<{id:string,title?:string,draft?:string}>} flat
 * @param {Array} terms
 */
export function lintChapters(flat, terms) {
  const list = Array.isArray(flat) ? flat : []
  const entries = normalizeTerminology(terms || [])
  const issues = []
  for (const item of list) {
    if (!item || !String(item.draft || '').trim()) continue
    const rows = lintChapterText(String(item.draft || ''), { chapterId: item.id || '', chapterTitle: item.title || '', terms: entries })
    for (const r of rows) issues.push(r)
  }
  const counts = { terminology: 0, punctuation: 0, typo: 0 }
  for (const it of issues) counts[it.category] = (counts[it.category] || 0) + 1
  return { issues, total: issues.length, counts, termsCount: entries.length, chapterCount: list.length }
}
/* ── 行内体检标记（P0-3）：把按 Markdown 草稿生成的体检问题映射到 ProseMirror 文档位置 ── */
// ProseMirror 节点尺寸：文本节点按字符数；块级容器即使没有 content 也有开闭两个位置（nodeSize=2）；
// 原子叶子节点（引用 / 注释 / 公式 / 图 / 表格题注 / 硬换行等，schema 中无 content）只占 1 个位置。
const PM_LEAF_NODE_TYPES = new Set([
  'hard_break', 'citation', 'note_ref', 'chat_ref', 'anno_ref', 'comment_ref', 'xref',
  'math_inline', 'math_block', 'figure', 'horizontal_rule', 'table_caption', 'table_note',
])
function pmNodeSizeOf(node) {
  if (!node || typeof node !== 'object') return 0
  if (node.type === 'text') return String(node.text || '').length
  if (Array.isArray(node.content)) return 2 + node.content.reduce((n, c) => n + pmNodeSizeOf(c), 0)
  if (PM_LEAF_NODE_TYPES.has(node.type)) return 1
  return 2
}
function normalizeForCompare(s) {
  return String(s || '').replace(/[\s*_`>#\-]/g, '')
}
function collectDocText(doc) {
  const chars = []
  const positions = []
  const walk = (node, pos, isRoot) => {
    if (!node || typeof node !== 'object') return
    if (node.type === 'text') {
      const s = String(node.text || '')
      for (let i = 0; i < s.length; i++) { chars.push(s[i]); positions.push(pos + i) }
      return
    }
    if (!Array.isArray(node.content)) return
    let childPos = isRoot ? 0 : pos + 1
    for (const child of node.content) {
      walk(child, childPos, false)
      childPos += pmNodeSizeOf(child)
    }
  }
  const root = doc && doc.type === 'doc'
    ? doc
    : { type: 'doc', content: Array.isArray(doc && doc.content) ? doc.content : [] }
  walk(root, 0, true)
  return { text: chars.join(''), positions }
}

/**
 * 将 lintChapterText 的问题映射为 ProseMirror 文档位置区间。
 * 以「问题在草稿中的第 k 次出现」对齐到编辑器纯文本，避免标点这类高频词被标到别处；
 * 找不到可靠落点时跳过（宁可不标，不误标）。
 * @param {object} doc ProseMirror 文档 JSON
 * @param {string} draft 体检使用的 Markdown 草稿
 * @param {Array} issues 体检问题列表（带 match / start / end）
 * @returns {Array<{idx:number, from:number, to:number}>}
 */
export function mapLintIssuesToDoc(doc, draft, issues) {
  const { text, positions } = collectDocText(doc)
  const src = String(draft || '')
  const list = Array.isArray(issues) ? issues : []
  const allOccurrences = (hay, needle) => {
    const out = []
    if (!needle) return out
    let i = 0
    while ((i = hay.indexOf(needle, i)) >= 0) { out.push(i); i += needle.length }
    return out
  }
  const mapped = []
  for (let idx = 0; idx < list.length; idx++) {
    const issue = list[idx] || {}
    let match = String(issue.match || '')
    const start = Number(issue.start)
    if (!match && Number.isFinite(start)) match = src.slice(start, Number(issue.end) || start + 1)
    if (!match) continue
    let ordinal = -1
    if (Number.isFinite(start) && start >= 0 && src.slice(start, start + match.length) === match) {
      ordinal = allOccurrences(src.slice(0, start), match).length
    }
    const docOcc = allOccurrences(text, match)
    let hit = -1
    if (ordinal >= 0 && docOcc[ordinal] != null) hit = docOcc[ordinal]
    else if (docOcc.length === 1) hit = docOcc[0]
    else if (Number.isFinite(start) && docOcc.length) {
      // 草稿前缀因 markdown 标记 / 链接地址与纯文本不一致时的兜底：用上下文片段挑最吻合的一次出现
      const before = normalizeForCompare(src.slice(Math.max(0, start - 14), start)).slice(-6)
      const after = normalizeForCompare(src.slice(start + match.length, start + match.length + 14)).slice(0, 6)
      let best = -1
      for (const at of docOcc) {
        const b = normalizeForCompare(text.slice(Math.max(0, at - 16), at))
        const a = normalizeForCompare(text.slice(at + match.length, at + match.length + 16))
        const score = (before && b.endsWith(before) ? 2 : 0) + (after && a.startsWith(after) ? 2 : 0)
        if (score > best) { best = score; hit = at }
      }
      if (best <= 0) hit = -1
    }
    if (hit < 0) continue
    const fromPos = positions[hit]
    const endPos = positions[hit + match.length - 1]
    if (fromPos == null || endPos == null) continue
    if (endPos - fromPos !== match.length - 1) continue
    mapped.push({ idx, from: fromPos, to: endPos + 1 })
  }
  return mapped
}
