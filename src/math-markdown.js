/**
 * Tiny math-aware Markdown scanner (no LaTeX parsing here).
 *
 * Rich-text Markdown keeps formulas as `$...$` (inline) and `$$...$$` (block).
 * DOCX export needs to find those spans to replace them with OMML; DOCX import
 * needs to put markers around OMML→LaTeX output and restore the original TeX
 * saved in the export metadata.  Code spans / fences and escaped dollars are
 * deliberately left alone.
 */

/** All math spans in a Markdown string, ordered by position. */
export function scanMathMarkdown(markdown) {
  const s = String(markdown || '')
  const out = []
  let i = 0
  let inFence = false
  let fenceChar = ''
  while (i < s.length) {
    const nl = s.indexOf('\n', i)
    const end = nl < 0 ? s.length : nl
    const line = s.slice(i, end)
    const fm = /^[ \t]{0,3}(`{3,}|~{3,})/.exec(line)
    if (fm) {
      const ch = fm[1][0]
      if (!inFence) { inFence = true; fenceChar = ch }
      else if (ch === fenceChar) inFence = false
      i = nl < 0 ? s.length : nl + 1
      continue
    }
    if (inFence) {
      i = nl < 0 ? s.length : nl + 1
      continue
    }
    let p = 0
    while (p < line.length) {
      if (line[p] === '\\') { p += 2; continue }
      if (line[p] === '`') {
        let q = p + 1
        while (q < line.length && line[q] !== '`') q++
        if (q < line.length) { p = q + 1; continue }
        p++
        continue
      }
      if (line[p] === '$') {
        const display = line[p + 1] === '$'
        const open = display ? 2 : 1
        let q = p + open
        let close = -1
        while (q < line.length) {
          if (line[q] === '\\') { q += 2; continue }
          if (display) {
            if (line[q] === '$' && line[q + 1] === '$') { close = q; break }
            q++
          } else {
            if (line[q] === '$') { close = q; break }
            q++
          }
        }
        if (close >= p + open + 1) {
          const tex = line.slice(p + open, close)
          const ok = display
            ? !!tex.trim()
            : (!!tex.trim() && !/^\s/.test(tex) && !/\s$/.test(tex))
          if (ok) {
            out.push({ start: i + p, end: i + close + open, tex: display ? tex.trim() : tex, display })
            p = close + open
            continue
          }
        }
      }
      p++
    }
    i = nl < 0 ? s.length : nl + 1
  }
  return out
}

/** [{tex, display}] snapshot used by the export manifest. */
export function collectMathSnapshot(markdown) {
  return scanMathMarkdown(markdown).map(t => ({ tex: t.tex.slice(0, 4000), display: !!t.display }))
}

/** Validate/normalize a math snapshot read from an untrusted export manifest. */
export function normalizeMathSnapshot(raw) {
  if (!Array.isArray(raw)) return []
  return raw.slice(0, 500).map(t => ({
    tex: String(t && t.tex != null ? t.tex : '').slice(0, 4000),
    display: !!(t && t.display),
  })).filter(t => t.tex.trim())
}

/** Replace inline math spans with private-use placeholders for parseInline(). */
export function protectInlineMath(text) {
  const s = String(text || '')
  const tokens = scanMathMarkdown(s).filter(t => !t.display)
  if (!tokens.length) return { text: s, math: [] }
  const math = []
  let out = ''
  let last = 0
  for (const t of tokens) {
    out += s.slice(last, t.start) + `\uE000${math.length}\uE001`
    math.push(t.tex)
    last = t.end
  }
  return { text: out + s.slice(last), math }
}

/**
 * When Word returns OMML, put the original TeX back if the exported formula
 * still normalizes to the same thing. Changed formulas keep the OMML↔LaTeX
 * reconstruction so the user's edit is not overwritten.
 */
export function restoreOriginalMath(markdown, saved, canonicalize) {
  const tokens = scanMathMarkdown(markdown)
  const list = Array.isArray(saved) ? saved : []
  if (!tokens.length || tokens.length !== list.length) return { text: String(markdown || ''), restored: 0 }
  let out = ''
  let last = 0
  let restored = 0
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]
    const orig = list[i]
    const sameShape = !!orig && !!orig.display === t.display && !!String(orig.tex || '').trim()
    let original = sameShape ? String(orig.tex) : ''
    if (original && typeof canonicalize === 'function') {
      try { if (canonicalize(original, t.display) !== canonicalize(t.tex, t.display)) original = '' } catch { original = '' }
    }
    const text = original || t.tex
    if (original) restored++
    out += markdown.slice(last, t.start) + (t.display ? `$$${text}$$` : `$${text}$`)
    last = t.end
  }
  return { text: out + markdown.slice(last), restored }
}
