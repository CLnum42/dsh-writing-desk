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
