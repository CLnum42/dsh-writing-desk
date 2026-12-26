/**
 * P2：防幻觉深核（纯函数，不调模型、不写盘）。
 *
 * - verifyAnswerAgainstSources：引文逐字核对（引号 / 引用块里的原文做归一化后须是对应来源片段的连续子串）、
 *   数字 / 年份 / 页码核对、无来源的事实句提示；只检查「依据素材」段（模型自述的建议段不当作事实）。
 * - validateRelationRows：关系表的摘录必须是所引来源片段的子串；没有依据时必须显式标「未找到直接依据」。
 * - 归一化与子串判定与 assistant-digest 的卡片摘录校验共用。
 */

const PUNCT_RE = /[\s\u3000·•,，.。;；:：!！?？、'"'"「」『』“”‘’（）()\[\]【】《》〈〉<>—–\-_\/\\|~`*#>]+/g

/** 归一化：NFKC + 小写 + 去空白与常见标点，用于「逐字引文」的宽松比对（不改变文字顺序）。 */
function normalizeVerifyText(value) {
  return String(value == null ? '' : value).normalize('NFKC').toLowerCase().replace(PUNCT_RE, '')
}

/** 引文是否是来源文本的连续子串（允许用省略号分成多段，每段都须是子串）。 */
export function quoteInText(quote, sourceText) {
  const q = normalizeVerifyText(quote)
  if (!q) return false
  const s = normalizeVerifyText(sourceText)
  if (!s) return false
  const parts = String(quote).split(/…+|\.{3,}|⋯+/).map(normalizeVerifyText).filter(p => p.length >= 2)
  if (parts.length > 1) return parts.every(p => s.includes(p))
  return s.includes(q)
}

const SECTION_RE = /^\s*(?:#{1,6}\s*)?(?:\*\*)?\s*(依据素材|我的建议|素材没提到)\s*(?:\*\*)?\s*[:：]?\s*$/
const SECTION_INLINE_RE = /^\s*(?:\*\*)?(依据素材|我的建议|素材没提到)(?:\*\*)?\s*[:：]/

/** 只取「依据素材」段（没有分段标题时用全文；排除系统追加的「未在来源中核实」提示行）。 */
function evidenceRegionOf(answer) {
  const lines = String(answer == null ? '' : answer).replace(/\r\n?/g, '\n').split('\n')
    .filter(line => !/^\s*>?\s*未在来源中核实[:：]/.test(line))
  let start = -1
  let end = lines.length
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(SECTION_RE) || lines[i].match(SECTION_INLINE_RE)
    if (!m) continue
    if (m[1] === '依据素材') { start = i + 1; continue }
    if (start >= 0) { end = i; break }
  }
  return (start >= 0 ? lines.slice(start, end) : lines).join('\n').trim()
}

/** 按句末标点切句，但引号 / 引文块里面的句号不切（否则「……。」[R1] 会被拆开，引文检测不到）。 */
function splitSentencesRespectingQuotes(line) {
  const openers = { '「': '」', '『': '』', '“': '”' }
  const closers = new Set(['」', '』', '”'])
  const parts = []
  let buf = ''
  let depth = 0
  for (const ch of String(line || '')) {
    buf += ch
    if (openers[ch]) depth += 1
    else if (closers.has(ch) && depth > 0) depth -= 1
    if (depth === 0 && '。！？；!?;'.includes(ch)) { parts.push(buf); buf = '' }
  }
  if (buf.trim()) parts.push(buf)
  return parts
}

function normalizeWebUrl(url) {
  const raw = String(url || '').trim()
  if (!raw) return ''
  try {
    const u = new URL(raw)
    u.hash = ''
    return u.toString().replace(/\/$/, '')
  } catch { return raw.replace(/#.*$/, '').replace(/\/$/, '') }
}

function webMapOf(webRefs) {
  const byRef = new Map()
  const byUrl = new Map()
  for (const w of (Array.isArray(webRefs) ? webRefs : [])) {
    if (!w || typeof w !== 'object') continue
    const item = {
      ref: String(w.ref || '').trim().toUpperCase(),
      url: String(w.url || '').trim(),
      title: String(w.title || '').trim(),
      excerpt: String(w.excerpt || w.text || ''),
    }
    if (!item.excerpt) continue
    if (item.ref) byRef.set(item.ref, item)
    if (item.url) byUrl.set(normalizeWebUrl(item.url), item)
  }
  return { byRef, byUrl }
}

/** 把句子切成「句子 + 该句引用的 [R#] 编号 + 网页来源（[W#] 或转成链接后的 Markdown 链接）」。 */
function sentencesWithCitations(text, webMap) {
  const out = []
  const cleaned = String(text == null ? '' : text).replace(/\r\n?/g, '\n')
  const web = webMap || { byRef: new Map(), byUrl: new Map() }
  for (const line of cleaned.split('\n')) {
    const raw = line.trim()
    if (!raw) continue
    for (const part of splitSentencesRespectingQuotes(raw)) {
      const textPart = part.trim()
      if (!textPart) continue
      const cites = []
      for (const m of textPart.matchAll(/\[R(\d+)\]/g)) {
        const n = Number(m[1])
        if (Number.isInteger(n) && n >= 1 && !cites.includes(n)) cites.push(n)
      }
      const webCites = []
      const pushWeb = item => {
        if (!item || webCites.some(x => x.ref === item.ref || (x.url && item.url && normalizeWebUrl(x.url) === normalizeWebUrl(item.url)))) return
        webCites.push(item)
      }
      for (const m of textPart.matchAll(/\[W(\d+)\]/gi)) {
        pushWeb(web.byRef.get('W' + Number(m[1])))
      }
      // 最终回答里的 [W#] 已经转成 Markdown 链接；按链接 URL 找回对应的已打开网页正文参与核验。
      for (const m of textPart.matchAll(/\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)/g)) {
        pushWeb(web.byUrl.get(normalizeWebUrl(m[2])))
      }
      out.push({ text: textPart, cites, webCites })
    }
  }
  return out
}

function sourceMapOf(sources) {
  const list = []
  let seq = 0
  for (const r of Array.isArray(sources) ? sources : []) {
    if (!r || r.included === false) continue
    seq += 1
    const ci = Math.floor(Number(r.citeIndex))
    const n = Number.isFinite(ci) && ci >= 1 ? ci : seq
    list.push({ n, ref: r, excerpt: String(r.excerpt || '') })
  }
  return list
}

function quotedSpans(sentence) {
  const out = []
  const s = String(sentence || '')
  for (const m of s.matchAll(/[「『“]([^」』”]{2,240})[」』”]/g)) out.push(m[1])
  for (const m of s.matchAll(/"([^"\n]{4,300})"/g)) out.push(m[1])
  return out.map(x => String(x).trim()).filter(x => normalizeVerifyText(x).length >= 4)
}

const NUMBER_RES = [
  /\b(?:1[5-9]\d{2}|20\d{2})\b/g,
  /(?:^|[^A-Za-z])p\.\s*(\d{1,5})/gi,
  /第\s*(\d{1,5})\s*页/g,
  /\b\d+(?:\.\d+)?\s*%/g,
]

function numbersIn(sentence) {
  const out = []
  for (const re of NUMBER_RES) {
    re.lastIndex = 0
    for (const m of String(sentence || '').matchAll(re)) {
      const token = m[0].replace(/^[^p第\d]+/, '').trim()
      out.push(token)
    }
  }
  return [...new Set(out)]
}

const FACT_RE = /《[^》]{1,80}》|\b(?:1[5-9]\d{2}|20\d{2})\b|研究表明|数据显示|据统计|调查显示|文献指出|已有研究(?:表明|显示|发现)/

/**
 * 对回答做生成后核验。
 * sources：本轮 actually included 的笔记参考（含 excerpt 与 citeIndex）；
 * options.webRefs：本轮 open_webpage 打开过的网页（含 ref / url / excerpt），用于核验 [W#] 或已转换的网页链接。
 * 返回：{ ok, quotes, numbers, uncited, unverifiedQuotes, unverifiedNumbers, uncitedFacts, total, note }
 */
export function verifyAnswerAgainstSources(answer, sources, options = {}) {
  const map = sourceMapOf(sources)
  const web = webMapOf(options && options.webRefs)
  const region = evidenceRegionOf(answer)
  const sentences = sentencesWithCitations(region, web)
  const byCite = new Map(map.map(x => [x.n, x.excerpt]))
  const allNoteText = map.map(x => x.excerpt).join('\n')
  const allWebText = [...web.byRef.values()].map(x => x.excerpt).join('\n')
  const allText = [allNoteText, allWebText].filter(Boolean).join('\n')
  const quotes = []
  const numbers = []
  const uncitedFacts = []
  for (const s of sentences) {
    const hasCitation = s.cites.length > 0 || s.webCites.length > 0
    const citedTexts = [
      ...s.cites.map(n => byCite.get(n) || ''),
      ...s.webCites.map(w => w.excerpt || ''),
    ].filter(Boolean)
    const citedText = hasCitation ? citedTexts.join('\n') : allText
    for (const q of quotedSpans(s.text)) {
      // 同句引用多个来源时，只要其中任意一个被引来源能逐字找到即可（与数字核验口径一致）；
      // 网页引用用 [W#] / 对应链接的网页正文参与核对，不再要求只在笔记里找到。
      const hit = hasCitation ? citedTexts.some(t => quoteInText(q, t)) : quoteInText(q, allText)
      quotes.push({ text: q.slice(0, 120), cites: s.cites.slice(0, 6), webCites: s.webCites.map(w => w.ref || w.url).slice(0, 6), verified: !!hit })
    }
    const citedNorm = normalizeVerifyText(citedText)
    for (const num of numbersIn(s.text)) {
      const needle = normalizeVerifyText(num)
      const hit = !!needle && citedNorm.includes(needle)
      numbers.push({ text: num, cites: s.cites.slice(0, 6), webCites: s.webCites.map(w => w.ref || w.url).slice(0, 6), verified: !!hit })
    }
    if (!hasCitation && FACT_RE.test(s.text)) uncitedFacts.push({ text: s.text.slice(0, 200) })
  }
  const unverifiedQuotes = quotes.filter(x => !x.verified)
  const unverifiedNumbers = numbers.filter(x => !x.verified)
  const total = unverifiedQuotes.length + unverifiedNumbers.length + uncitedFacts.length
  return {
    ok: total === 0,
    regionChars: region.length,
    quotes, numbers, uncitedFacts, unverifiedQuotes, unverifiedNumbers, total,
    note: verificationNote({ unverifiedQuotes, unverifiedNumbers, uncitedFacts }),
  }
}

/** 生成追加在回答末尾的「未在来源中核实」提示（弱化文字，不用红色警示）；没有问题时返回空串。 */
function verificationNote(v) {
  if (!v) return ''
  const bits = []
  const uq = Array.isArray(v.unverifiedQuotes) ? v.unverifiedQuotes : []
  const un = Array.isArray(v.unverifiedNumbers) ? v.unverifiedNumbers : []
  const uf = Array.isArray(v.uncitedFacts) ? v.uncitedFacts : []
  if (uq.length) bits.push(`${uq.length} 处引文未能在对应来源中逐字找到`)
  if (un.length) bits.push(`${un.length} 处数字 / 页码不在所引来源中`)
  if (uf.length) bits.push(`${uf.length} 句含年份 / 书名 / 研究结论但没标来源编号`)
  if (!bits.length) return ''
  const sample = []
  for (const q of uq.slice(0, 2)) sample.push(`「${String(q.text || '').slice(0, 24)}」`)
  for (const n of un.slice(0, 2)) sample.push(String(n.text || ''))
  return `\n\n> 未在来源中核实：${bits.join('；')}${sample.length ? `（如 ${sample.join('、')}）` : ''}。这些内容不能当作已核对的引用，请对照来源核对。`
}

const RELATION_VALUES = Object.freeze(['一致', '互补', '冲突', '前提', '案例', '未找到直接依据'])

/**
 * 关系表校验：每行要么给出可逐字回查的摘录（quote 是所引来源片段的子串），要么显式标「未找到直接依据」。
 * rows：[{ a, b, relation, quote, refCite, note }]；refs：成果上的 ContextRef（含 excerpt / citeIndex / sourceId）。
 * 返回 { ok, errors, rows }；rows 带 verified / unsupported 标记，便于前端展示。
 */
export function validateRelationRows(rows, refs) {
  const list = Array.isArray(refs) ? refs.filter(r => r && r.included !== false) : []
  const byCite = new Map()
  list.forEach((r, i) => {
    const ci = Math.floor(Number(r.citeIndex))
    byCite.set(Number.isFinite(ci) && ci >= 1 ? ci : i + 1, r)
  })
  if (!list.length) return { ok: false, errors: ['关系表没有可核对的来源（refs 为空）'], rows: [] }
  const input = Array.isArray(rows) ? rows : []
  if (!input.length) return { ok: false, errors: ['关系表没有行'], rows: [] }
  const errors = []
  const out = []
  for (let i = 0; i < input.length && i < 60; i++) {
    const r = input[i] && typeof input[i] === 'object' ? input[i] : {}
    const a = String(r.a || r.left || '').trim().slice(0, 240)
    const b = String(r.b || r.right || '').trim().slice(0, 240)
    const relation = String(r.relation || '').trim()
    const quote = String(r.quote || r.excerpt || '').trim().slice(0, 1200)
    const note = String(r.note || '').trim().slice(0, 600)
    if (!a || !b) { errors.push(`第 ${i + 1} 行缺少对比的两方（a / b）`); continue }
    if (!RELATION_VALUES.includes(relation)) { errors.push(`第 ${i + 1} 行关系只能是：${RELATION_VALUES.join(' / ')}`); continue }
    const noEvidence = relation === '未找到直接依据' || r.noEvidence === true
    if (noEvidence) {
      out.push({ a, b, relation: '未找到直接依据', quote: '', refCite: 0, note: note || '未找到直接依据', verified: false, unsupported: true })
      continue
    }
    if (!quote) { errors.push(`第 ${i + 1} 行缺少原文摘录（quote）；没有依据请写「未找到直接依据」`); continue }
    let cite = Math.floor(Number(r.refCite != null ? r.refCite : r.cite))
    if (!Number.isFinite(cite) || cite < 1) {
      // 未写编号时，任一来源片段包含该摘录即可（仍须逐字可查）
      const hitAny = [...byCite.values()].some(ref => quoteInText(quote, ref.excerpt))
      if (!hitAny) { errors.push(`第 ${i + 1} 行摘录未能在任何来源片段中逐字找到`); continue }
      out.push({ a, b, relation, quote, refCite: 0, note, verified: true, unsupported: false })
      continue
    }
    const ref = byCite.get(cite)
    if (!ref) { errors.push(`第 ${i + 1} 行引用了不存在的来源编号 R${cite}`); continue }
    if (!quoteInText(quote, ref.excerpt)) { errors.push(`第 ${i + 1} 行摘录不是 R${cite} 片段里的原文（逐字核对未通过）`); continue }
    out.push({ a, b, relation, quote, refCite: cite, note, verified: true, unsupported: false })
  }
  return { ok: errors.length === 0 && out.length > 0, errors, rows: out }
}