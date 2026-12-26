/* 智能引号（#8）：把用户输入的直引号 " ' 自动替换为中文弯引号 “ ” ‘ ’。
 * 判断依赖「当前段落光标之前文本」：开引号多于闭引号时判为闭引号，否则开引号。
 * 英文缩写 / 所有格（don't / students'）中的单引号始终用 ’。 */

export function smartQuoteChar(quote, beforeText) {
  if (quote !== '"' && quote !== "'") return quote
  const text = String(beforeText || '')
  const prev = text.slice(-1)
  if (quote === "'" && prev && /[A-Za-z0-9]/.test(prev)) return '’'
  const openCh = quote === '"' ? '“' : '‘'
  const closeCh = quote === '"' ? '”' : '’'
  let opens = 0
  let closes = 0
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === openCh) opens++
    else if (c === closeCh) {
      // 单引号里跟在字母数字后的 ’ 视为撇号，不计入配对
      if (quote === "'" && i > 0 && /[A-Za-z0-9]/.test(text[i - 1])) continue
      closes++
    }
  }
  if (opens > closes) return closeCh
  return openCh
}

/* AI 生成正文统一弯引号：只处理含中文的普通正文，跳过代码块 / 行内代码 / 引用标记 / 数学公式；
 * 英文段落保留直引号，避免把英文撇号或代码引号改坏。开闭状态跨普通段落延续，成对替换为 “ ”。 */
export function normalizeChineseQuotes(text) {
  const src = String(text || '')
  if (!src.includes('"')) return src
  const HAS_CJK = /[\u3400-\u9fff]/
  let open = false
  let inFence = false
  const out = []
  const convertChunk = chunk => {
    if (!HAS_CJK.test(chunk)) return chunk
    let res = ''
    for (const ch of chunk) {
      if (ch === '"') { res += open ? '”' : '“'; open = !open }
      else res += ch
    }
    return res
  }
  const lines = src.split('\n')
  lines.forEach((line, idx) => {
    if (/^\s*```/.test(line)) { inFence = !inFence; out.push(line); return }
    if (inFence) { out.push(line); return }
    // 保护行内代码、数学公式与引用标记
    const protectedSpans = []
    const masked = line.replace(/`[^`]*`|\$\$[^$]*\$\$|\$[^$\n]*\$|\[\[[^\]]*\]\]/g, m => {
      protectedSpans.push(m)
      return `\u0000${protectedSpans.length - 1}\u0000`
    })
    const converted = convertChunk(masked).replace(/\u0000(\d+)\u0000/g, (_, i) => protectedSpans[Number(i)] || '')
    out.push(converted)
    if (idx < lines.length - 1) out.push('\n')
  })
  return out.join('')
}
