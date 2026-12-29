// UI 文案 i18n 词法扫描器（纯函数，无第三方 AST 依赖，供 i18n-ui-guard-test.mjs 使用）。
// 只扫描字符串字面量与模板静态片段（不把正则内容 / 标识符 / 注释当文案）：
//   bare：UI 位置（h() 子节点或文案属性、title/message 等对象属性、textContent/innerText 赋值、
//         setAttribute('title'|'aria-label'|'placeholder', ...)）中未显式包 tr()/t()/tn()/shortTabLabel() 的中文文案。
//   concat：同一 UI 位置里，未包进 tr() 的中文片段参与 `+` 拼接，或模板字面量里混有中文静态片段与 ${} 变量
//         （tr('整句 {n}', { n }) 与 tr(A) + tr(B) 都不算违规，后者会剥掉 tr() 调用后不含未包装中文）。
const CJK_RE = /[\u4e00-\u9fff]/
const TR_FUNCS = new Set(['tr', 't', 'tn', 'shortTabLabel'])
const UI_PROP_KEYS = new Set([
  'title', 'message', 'label', 'placeholder', 'confirmText', 'cancelText', 'okText',
  'text', 'desc', 'hint', 'emptyText', 'aria-label',
])
const ATTR_KEYS = new Set(['title', 'aria-label', 'placeholder'])
const PUNCS3 = ['===', '!==', '>>>', '**=', '&&=', '||=', '??=', '...']
const PUNCS2 = ['=>', '==', '!=', '<=', '>=', '++', '--', '&&', '||', '??', '?.', '+=', '-=', '*=', '/=', '%=', '<<', '>>', '**']
const REGEX_PREV_IDS = new Set(['return', 'typeof', 'case', 'in', 'of', 'void', 'delete', 'throw', 'new', 'yield', 'await', 'else', 'do', 'instanceof'])

function cookString(inner) {
  return inner.replace(/\\(u\{([0-9a-fA-F]+)\}|u([0-9a-fA-F]{4})|x([0-9a-fA-F]{2})|(\r?\n)|([^]))/gs, (m, all, u1, u2, x, nl, ch) => {
    if (u1) return String.fromCodePoint(parseInt(u1, 16))
    if (u2) return String.fromCharCode(parseInt(u2, 16))
    if (x) return String.fromCharCode(parseInt(x, 16))
    if (nl) return ''
    if (ch === 'n') return '\n'
    if (ch === 'r') return '\r'
    if (ch === 't') return '\t'
    if (ch === 'b') return '\b'
    if (ch === 'f') return '\f'
    if (ch === 'v') return '\v'
    if (ch === '0') return '\0'
    return ch
  })
}

function canStartRegex(last) {
  if (!last) return true
  if (last.type === 'id') return REGEX_PREV_IDS.has(last.value)
  if (last.type === 'punc') return ![')', ']', '}', '++', '--'].includes(last.value)
  return false
}

/** 词法切分；遇到 stopOnBrace 对应层级的闭合 '}' 时返回该 '}' 的位置（不消费）。 */
function scanTokens(src, startPos = 0, stopOnBrace = false) {
  const tokens = []
  const n = src.length
  let i = startPos
  let braceDepth = 0
  const push = t => { tokens.push(t) }
  while (i < n) {
    const ch = src[i]
    if (/\s/.test(ch)) { i++; continue }
    if (ch === '/' && src[i + 1] === '/') {
      const nl = src.indexOf('\n', i + 2)
      i = nl < 0 ? n : nl
      continue
    }
    if (ch === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2)
      i = end < 0 ? n : end + 2
      continue
    }
    if (ch === "'" || ch === '"') {
      let j = i + 1
      let rawInner = ''
      while (j < n) {
        if (src[j] === '\\') { rawInner += src.slice(j, j + 2); j += 2; continue }
        if (src[j] === ch) break
        rawInner += src[j++]
      }
      push({ type: 'str', value: cookString(rawInner), start: i, end: j + 1 })
      i = j + 1
      continue
    }
    if (ch === '`') {
      const parts = []
      const exprs = []
      let j = i + 1
      let chunk = ''
      let closed = false
      while (j < n) {
        if (src[j] === '\\') { chunk += src.slice(j, j + 2); j += 2; continue }
        if (src[j] === '`') { parts.push(cookString(chunk)); closed = true; j++; break }
        if (src[j] === '$' && src[j + 1] === '{') {
          parts.push(cookString(chunk))
          chunk = ''
          const sub = scanTokens(src, j + 2, true)
          exprs.push(sub.tokens)
          j = sub.endPos + 1
          continue
        }
        chunk += src[j++]
      }
      push({ type: 'template', value: parts.join(''), parts, exprs, start: i, end: j, closed })
      i = j
      continue
    }
    if (/[A-Za-z_$]/.test(ch)) {
      let j = i + 1
      while (j < n && /[\w$]/.test(src[j])) j++
      push({ type: 'id', value: src.slice(i, j), start: i, end: j })
      i = j
      continue
    }
    if (/[0-9]/.test(ch)) {
      let j = i + 1
      while (j < n && /[\w.]/.test(src[j])) j++
      push({ type: 'num', value: src.slice(i, j), start: i, end: j })
      i = j
      continue
    }
    if (ch === '/') {
      if (canStartRegex(tokens[tokens.length - 1])) {
        let j = i + 1
        let inClass = false
        let ok = false
        while (j < n) {
          const c = src[j]
          if (c === '\\') { j += 2; continue }
          if (c === '\n') break
          if (c === '[') inClass = true
          else if (c === ']') inClass = false
          else if (c === '/' && !inClass) { ok = true; j++; break }
          j++
        }
        if (ok) {
          while (j < n && /[a-z]/i.test(src[j])) j++
          push({ type: 'regex', value: src.slice(i, j), start: i, end: j })
          i = j
          continue
        }
      }
    }
    if (ch === '{') braceDepth++
    if (ch === '}') {
      if (stopOnBrace && braceDepth === 0) return { tokens, endPos: i }
      braceDepth--
    }
    let punc = src.slice(i, i + 3)
    if (!PUNCS3.includes(punc)) {
      punc = src.slice(i, i + 2)
      if (!PUNCS2.includes(punc)) punc = ch
    }
    push({ type: 'punc', value: punc, start: i, end: i + punc.length })
    i += punc.length
  }
  return { tokens, endPos: i }
}

export function tokenizeJs(src) {
  return scanTokens(src, 0, false).tokens
}

/** 为同一层级的 token 数组建立括号配对表。 */
function bracketMap(tokens) {
  const match = new Map()
  const stack = []
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]
    if (t.type !== 'punc') continue
    if (t.value === '(' || t.value === '[' || t.value === '{') stack.push(i)
    else if (t.value === ')' || t.value === ']' || t.value === '}') {
      const open = stack.pop()
      if (open !== undefined) { match.set(open, i); match.set(i, open) }
    }
  }
  return match
}

function splitArgs(tokens, openIdx, match) {
  const close = match.get(openIdx)
  const args = []
  if (close === undefined) return args
  let segStart = openIdx + 1
  for (let i = openIdx + 1; i < close; i++) {
    const t = tokens[i]
    if (t.type === 'punc' && (t.value === '(' || t.value === '[' || t.value === '{') && match.has(i)) {
      i = match.get(i)
      continue
    }
    if (t.type === 'punc' && t.value === ',') {
      if (segStart < i) args.push([segStart, i - 1])
      segStart = i + 1
    }
  }
  if (segStart < close) args.push([segStart, close - 1])
  return args
}

const CONT_PREV = new Set(['=', '=>', '(', '[', '{', ',', ':', '?', '+', '-', '*', '/', '&&', '||', '??', '.', 'return'])
const CONT_CUR = new Set(['.', '+', '-', '*', '/', '%', '?', ':', '&&', '||', '??', '(', '[', '{', ','])

function sliceUntilEnd(tokens, vStart, hi, match, src, extraStops) {
  let end = vStart - 1
  for (let j = vStart; j <= hi; j++) {
    const x = tokens[j]
    if (j > vStart) {
      const gap = src.slice(tokens[j - 1].end, x.start)
      if (gap.includes('\n') && (x.type === 'punc' && CONT_CUR.has(x.value) || tokens[j - 1].type === 'punc' && CONT_PREV.has(tokens[j - 1].value))) {
        // 续行，不截断
      } else if (gap.includes('\n') && x.type !== 'punc') {
        break
      }
    }
    if (x.type === 'punc' && (x.value === '(' || x.value === '[' || x.value === '{') && match.has(j)) {
      j = match.get(j)
      end = j
      continue
    }
    if (x.type === 'punc' && (x.value === ';' || x.value === ',' || extraStops.includes(x.value))) break
    end = j
  }
  return end
}

/** 在扁平 token 列表的 [a, b] 范围内收集所有层级的 UI 候选位置。 */
function collectCandidates(tokens, lo, hi, match, insideTr, out, src) {
  const pushProp = (keyIdx) => {
    const vStart = keyIdx + 2
    if (vStart > hi) return
    const end = sliceUntilEnd(tokens, vStart, hi, match, src, ['}'])
    if (end >= vStart) out.set(`${vStart}:${end}`, [vStart, end])
  }

  for (let i = lo; i <= hi; i++) {
    if (insideTr[i]) continue
    const t = tokens[i]
    if (t.type === 'id' && t.value === 'h' && tokens[i - 1]?.value !== '.' && tokens[i + 1]?.value === '(') {
      const args = splitArgs(tokens, i + 1, match)
      for (let k = 1; k < args.length; k++) {
        const [a, b] = args[k]
        if (tokens[a].type === 'punc' && tokens[a].value === '{' && match.get(a) === b) continue
        out.set(`${a}:${b}`, [a, b])
      }
    }
    if ((t.type === 'id' || t.type === 'str') && UI_PROP_KEYS.has(t.value) && tokens[i + 1]?.value === ':' && tokens[i - 1]?.type === 'punc' && (tokens[i - 1].value === '{' || tokens[i - 1].value === ',')) {
      pushProp(i)
    }
    if (t.type === 'id' && (t.value === 'textContent' || t.value === 'innerText') && tokens[i - 1]?.value === '.' && tokens[i + 1]?.value === '=') {
      const vStart = i + 2
      const end = sliceUntilEnd(tokens, vStart, hi, match, src, [')', '}'])
      if (end >= vStart) out.set(`${vStart}:${end}`, [vStart, end])
    }
    if (t.type === 'id' && t.value === 'setAttribute' && tokens[i + 1]?.value === '(') {
      const close = match.get(i + 1)
      const args = close !== undefined ? splitArgs(tokens, i + 1, match) : []
      if (args.length >= 2 && tokens[args[0][0]].type === 'str' && ATTR_KEYS.has(tokens[args[0][0]].value)) {
        const [a, b] = args[1]
        out.set(`${a}:${b}`, [a, b])
      }
    }
  }
}

/** 剥掉候选范围里的 tr()/t()/tn()/shortTabLabel() 调用与直接内嵌的其它候选范围。 */
function stripIgnoredRanges(tokens, a, b, match, children) {
  const rest = []
  const sortedKids = [...children].sort((x, y) => x[0] - y[0])
  let kidPtr = 0
  for (let i = a; i <= b; i++) {
    while (kidPtr < sortedKids.length && sortedKids[kidPtr][1] < i) kidPtr++
    if (kidPtr < sortedKids.length && sortedKids[kidPtr][0] === i && sortedKids[kidPtr][1] <= b) {
      i = sortedKids[kidPtr][1]
      kidPtr++
      continue
    }
    const t = tokens[i]
    if (t.type === 'id' && TR_FUNCS.has(t.value) && tokens[i - 1]?.value !== '.' && tokens[i + 1]?.value === '(') {
      const close = match.get(i + 1)
      if (close !== undefined && close <= b) {
        i = close
        continue
      }
    }
    rest.push(t)
  }
  return rest
}

/**
 * 扫描单个源码文本，返回 [{ kind: 'bare'|'concat', key, line }]（按位置排序）。
 * key 对 bare 为中文文案本身，对 concat 为规范化空白后的表达式片段（截断到 120 字）。
 */
export function scanUiStrings(src) {
  const tokens = tokenizeJs(src)
  const match = bracketMap(tokens)
  const insideTr = new Uint8Array(tokens.length)
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]
    if (t.type === 'id' && TR_FUNCS.has(t.value) && tokens[i - 1]?.value !== '.' && tokens[i + 1]?.value === '(') {
      const close = match.get(i + 1)
      if (close !== undefined) for (let j = i; j <= close; j++) insideTr[j] = 1
    }
  }
  const candMap = new Map()
  collectCandidates(tokens, 0, tokens.length - 1, match, insideTr, candMap, src)
  const ranges = [...candMap.values()].sort((x, y) => x[0] - y[0] || y[1] - x[1])
  const kidsOf = new Map(ranges.map(r => [`${r[0]}:${r[1]}`, []]))
  const stack = []
  for (const r of ranges) {
    while (stack.length && stack[stack.length - 1][1] < r[0]) stack.pop()
    const parent = stack[stack.length - 1]
    if (parent && parent[0] !== r[0]) kidsOf.get(`${parent[0]}:${parent[1]}`).push(r)
    stack.push(r)
  }
  const findings = []
  for (const [a, b] of ranges) {
    const children = kidsOf.get(`${a}:${b}`)
    const rest = stripIgnoredRanges(tokens, a, b, match, children)
    const chineseStrs = rest.filter(t => t.type === 'str' && CJK_RE.test(t.value))
    const templates = rest.filter(t => t.type === 'template' && t.parts.some(p => CJK_RE.test(p)))
    if (!chineseStrs.length && !templates.length) continue
    const hasPlus = rest.some(t => t.type === 'punc' && t.value === '+')
    const hasDynamicTpl = templates.some(t => t.exprs.length > 0)
    if (hasPlus || hasDynamicTpl) {
      const snippet = src.slice(tokens[a].start, tokens[b].end).replace(/\s+/g, ' ').trim().slice(0, 120)
      const line = src.slice(0, tokens[a].start).split('\n').length
      findings.push({ kind: 'concat', key: snippet, line })
      continue
    }
    for (const t of chineseStrs) {
      findings.push({ kind: 'bare', key: t.value, line: src.slice(0, t.start).split('\n').length })
    }
    for (const t of templates) {
      findings.push({ kind: 'bare', key: t.value, line: src.slice(0, t.start).split('\n').length })
    }
  }
  findings.sort((x, y) => x.line - y.line || x.key.localeCompare(y.key))
  return findings
}

/**
 * 更严格的全量中文字面量检查（供「已完成语义 key 迁移」文件门禁使用）：
 * 除允许保留中文的非 UI 属性（keywords 搜索词 / nativeName 原生语言名 / value 稳定枚举值）与
 * .includes() / .indexOf() 枚举匹配参数外，任何 str/template 中文 token（含 row()/toast()/sec() 参数、
 * tr('中文') 旧键、无拼接的简单模板）一律返回，避免词法槽外的 UI 文案漏网。
 */
export function findResidualChineseLiterals(src, opts = {}) {
  const allowProps = new Set(opts.allowProps || ['keywords', 'nativeName', 'value'])
  const tokens = tokenizeJs(src)
  const out = []
  for (let i = 0; i < tokens.length; i++) {
    const tk = tokens[i]
    if (!((tk.type === 'str' || tk.type === 'template') && CJK_RE.test(tk.value))) continue
    const p1 = tokens[i - 1]?.value, n1 = tokens[i + 1]?.value
    const prevProp = p1 === ':' ? tokens[i - 2]?.value : null
    if (prevProp && allowProps.has(prevProp)) continue
    if (n1 === ':' && (p1 === '{' || p1 === ',')) continue
    // 持久化数据枚举 / 协议标记比对值（非界面文案）：与 codemod Pass 3 豁免口径一致
    if (['===', '!==', '==', '!='].includes(p1) || ['===', '!==', '==', '!='].includes(n1) || p1 === 'case') continue
    let skipLogicArg = false, depth = 0
    for (let j = i - 1; j >= 0; j--) {
      const v = tokens[j].value
      if (tokens[j].type === 'punc' && (v === ')' || v === ']' || v === '}')) depth++
      else if (tokens[j].type === 'punc' && (v === '(' || v === '[' || v === '{')) {
        if (depth === 0) {
          if (v === '(' && tokens[j - 1]?.type === 'id' && ['includes', 'indexOf', 'startsWith', 'endsWith'].includes(tokens[j - 1].value) && tokens[j - 2]?.value === '.') skipLogicArg = true
          break
        }
        depth--
      }
    }
    if (skipLogicArg) continue
    out.push({ value: tk.value.slice(0, 120), line: src.slice(0, tk.start).split('\n').length })
  }
  return out
}
