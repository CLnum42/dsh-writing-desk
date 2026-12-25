// 版本对比的纯函数核心（服务端局部恢复与客户端词级/并排视图共用）。
// 约束：不碰 DOM / Node API；只做文本切分、差异对齐和段落替换。

const vdiffZhSegmenter = (() => {
  try {
    return (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function')
      ? new Intl.Segmenter('zh', { granularity: 'word' })
      : null
  } catch { return null }
})()

function vdiffFallbackTokens(text) {
  const s = String(text ?? '')
  const out = []
  let buf = ''
  const flush = () => { if (buf) { out.push(buf); buf = '' } }
  for (const ch of s) {
    if (/[A-Za-z0-9_]/.test(ch)) { buf += ch; continue }
    flush()
    out.push(ch)
  }
  flush()
  return out
}

/** 词级切分：中文用 Intl.Segmenter 按词切，英文数字按连续词切；任何情况下拼回去都等于原文。 */
export function vdiffWordTokens(text) {
  const s = String(text ?? '')
  if (!s) return []
  if (vdiffZhSegmenter) {
    try {
      const out = []
      for (const seg of vdiffZhSegmenter.segment(s)) if (seg && seg.segment) out.push(seg.segment)
      if (out.join('') === s) return out
    } catch { /* fall back */ }
  }
  return vdiffFallbackTokens(s)
}

function vdiffMergeOps(ops) {
  const out = []
  for (const op of ops) {
    if (!op || !op.s) continue
    const last = out[out.length - 1]
    if (last && last.t === op.t) last.s += op.s
    else out.push({ t: op.t, s: op.s })
  }
  return out
}

function vdiffDp(a, b) {
  const n = a.length, m = b.length
  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
    }
  }
  const out = []
  let i = 0, j = 0
  while (i < n && j < m) {
    if (a[i] === b[j]) { out.push({ t: 'same', s: a[i] }); i++; j++ }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { out.push({ t: 'del', s: a[i] }); i++ }
    else { out.push({ t: 'add', s: b[j] }); j++ }
  }
  while (i < n) out.push({ t: 'del', s: a[i++] })
  while (j < m) out.push({ t: 'add', s: b[j++] })
  return out
}

/** Myers O((N+M)D) 差异；改动极大时退化为整段删除 + 新增，避免长章节卡顿。 */
function vdiffMyers(a, b) {
  const n = a.length, m = b.length
  if (!n) return b.map(s => ({ t: 'add', s }))
  if (!m) return a.map(s => ({ t: 'del', s }))
  const max = n + m
  const offset = max
  const v = new Int32Array(2 * max + 3)
  const trace = []
  let finalD = -1
  const CAP = 1600
  for (let d = 0; d <= max; d++) {
    trace.push(v.slice())
    for (let k = -d; k <= d; k += 2) {
      let x
      if (k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1])) x = v[offset + k + 1]
      else x = v[offset + k - 1] + 1
      let y = x - k
      while (x < n && y < m && a[x] === b[y]) { x++; y++ }
      v[offset + k] = x
      if (x >= n && y >= m) { finalD = d; break }
    }
    if (finalD >= 0) break
    if (d >= CAP) {
      return [...a.map(s => ({ t: 'del', s })), ...b.map(s => ({ t: 'add', s }))]
    }
  }
  let x = n, y = m
  const rev = []
  for (let d = finalD; d >= 0; d--) {
    const vv = trace[d]
    const k = x - y
    let prevK
    if (k === -d || (k !== d && vv[offset + k - 1] < vv[offset + k + 1])) prevK = k + 1
    else prevK = k - 1
    const prevX = vv[offset + prevK]
    const prevY = prevX - prevK
    while (x > prevX && y > prevY) { rev.push({ t: 'same', s: a[--x] }); y-- }
    if (d === 0) break
    if (x === prevX) rev.push({ t: 'add', s: b[--y] })
    else rev.push({ t: 'del', s: a[--x] })
  }
  rev.reverse()
  return rev
}

/** 对两个 token 序列做差异（保留相同前后缀，内部按规模选 DP 或 Myers）。 */
function vdiffOps(a, b) {
  const N = a.length, M = b.length
  let start = 0
  while (start < N && start < M && a[start] === b[start]) start++
  let endA = N, endB = M
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA--; endB-- }
  const out = []
  for (let i = 0; i < start; i++) out.push({ t: 'same', s: a[i] })
  const A = a.slice(start, endA), B = b.slice(start, endB)
  let mid
  if (!A.length) mid = B.map(s => ({ t: 'add', s }))
  else if (!B.length) mid = A.map(s => ({ t: 'del', s }))
  else if (A.length * B.length <= 1500000) mid = vdiffDp(A, B)
  else mid = vdiffMyers(A, B)
  for (const op of mid) out.push(op)
  for (let i = endA; i < N; i++) out.push({ t: 'same', s: a[i] })
  return out
}

/** 词级差异：返回合并同类项后的片段 [{t:'same'|'add'|'del', s}]。 */
export function vdiffWords(aText, bText) {
  const a = vdiffWordTokens(aText)
  const b = vdiffWordTokens(bText)
  return vdiffMergeOps(vdiffOps(a, b))
}

function vdiffLineTokens(text) {
  return String(text ?? '').split('\n')
}

/** 行级差异（旧版整行比较口径），返回 [{t, s}]。 */
export function vdiffLines(aText, bText) {
  return vdiffOps(vdiffLineTokens(aText), vdiffLineTokens(bText))
}

function vdiffDraftModel(text) {
  const raw = String(text ?? '')
  const parts = raw.split(/(\n{2,})/)
  const items = []
  for (let i = 0; i < parts.length; i += 2) {
    if (parts[i].trim() !== '') items.push({ partIndex: i, text: parts[i] })
  }
  return { parts, items }
}

/** 以空行分段的段落文本数组（纯空白段忽略）。 */
function vdiffParagraphs(text) {
  return vdiffDraftModel(text).items.map(x => x.text)
}

/**
 * 对齐两段文本：返回 same / change / del / add 行。
 * unit='paragraph' 时逐段对齐，change 行额外带 segs（词级片段）；unit='line' 时逐行对齐。
 * add 行带 pos（当前文本中的插入位置，局部恢复段落时用）。
 */
export function vdiffAlignRows(aText, bText, opts = {}) {
  const unit = opts && opts.unit === 'line' ? 'line' : 'paragraph'
  const inline = !(opts && opts.inline === false) && unit === 'paragraph'
  const A = unit === 'line' ? vdiffLineTokens(aText) : vdiffParagraphs(aText)
  const B = unit === 'line' ? vdiffLineTokens(bText) : vdiffParagraphs(bText)
  const raw = vdiffOps(A, B)
  const rows = []
  let ai = 0, bi = 0, i = 0
  while (i < raw.length) {
    const op = raw[i]
    if (op.t === 'same') {
      rows.push({ kind: 'same', a: ai, b: bi, aText: A[ai], bText: B[bi] })
      ai++; bi++; i++
      continue
    }
    const runStartAi = ai
    const dels = []
    const adds = []
    while (i < raw.length && raw[i].t !== 'same') {
      if (raw[i].t === 'del') { dels.push(ai); ai++ } else { adds.push(bi); bi++ }
      i++
    }
    const pairs = Math.min(dels.length, adds.length)
    for (let p = 0; p < pairs; p++) {
      const ia = dels[p], ib = adds[p]
      const at = A[ia], bt = B[ib]
      rows.push({ kind: 'change', a: ia, b: ib, aText: at, bText: bt, segs: inline ? vdiffWords(at, bt) : null })
    }
    for (let p = pairs; p < dels.length; p++) {
      const ia = dels[p], at = A[ia]
      rows.push({ kind: 'del', a: ia, b: null, aText: at, bText: '', segs: inline ? [{ t: 'del', s: at }] : null })
    }
    for (let p = pairs; p < adds.length; p++) {
      const ib = adds[p], bt = B[ib]
      rows.push({ kind: 'add', a: null, b: ib, aText: '', bText: bt, pos: runStartAi + pairs, segs: inline ? [{ t: 'add', s: bt }] : null })
    }
  }
  return rows
}

function vdiffInsertParagraph(model, insertIndex, text) {
  const items = model.items
  const parts = model.parts.slice()
  if (!items.length) {
    const raw = parts.join('')
    if (!raw) return text
    return text + raw
  }
  if (insertIndex >= 0 && insertIndex < items.length) {
    parts.splice(items[insertIndex].partIndex, 0, text, '\n\n')
    return parts.join('')
  }
  const out = parts.join('')
  if (!out) return text
  if (/\n\s*\n$/.test(out)) return out + text
  if (/\n$/.test(out)) return out + '\n' + text
  return out + '\n\n' + text
}

/**
 * 把 sourceDraft 的第 sourceParagraphIndex 段恢复到 currentDraft（只改这一段，其余文本与段落分隔符保持原样）。
 * 返回 { changed, draft, action, sourceIndex, targetIndex }；源段落不存在 / 为空返回 { changed:false, missing:true }。
 */
export function vdiffRestoreParagraph(currentDraft, sourceDraft, sourceParagraphIndex) {
  const srcModel = vdiffDraftModel(sourceDraft)
  const srcIndex = Number(sourceParagraphIndex)
  if (!Number.isInteger(srcIndex) || srcIndex < 0 || srcIndex >= srcModel.items.length) {
    return { changed: false, missing: true }
  }
  const srcText = srcModel.items[srcIndex].text
  const curModel = vdiffDraftModel(currentDraft)
  const rows = vdiffAlignRows(currentDraft, sourceDraft, { unit: 'paragraph', inline: false })
  const row = rows.find(r => r.b === srcIndex) || null
  if (!row) return { changed: false, missing: true }
  if (row.kind === 'same') return { changed: false, action: 'same', sourceIndex: srcIndex, targetIndex: row.a }
  if (row.kind === 'change') {
    const parts = curModel.parts.slice()
    parts[curModel.items[row.a].partIndex] = srcText
    return { changed: true, draft: parts.join(''), action: 'replace', sourceIndex: srcIndex, targetIndex: row.a }
  }
  const pos = Number.isInteger(row.pos) ? row.pos : curModel.items.length
  const draft = vdiffInsertParagraph(curModel, pos, srcText)
  return { changed: true, draft, action: 'insert', sourceIndex: srcIndex, targetIndex: pos }
}
