/**
 * Word OMML conversion helpers (server-side).
 *
 * This source module is bundled by scripts/build-omml.mjs into
 * src/assets/math-omml.bundle.mjs.  DSH's installed plugin copy has no
 * node_modules, so runtime code imports the self-contained bundle instead of
 * importing tex2omml / dwml-ts directly.
 */
import { latexToOmml, toDocxMath } from 'tex2omml'
import { ommlToLatex } from 'dwml-ts'

/** LaTeX (without $ delimiters) → OMML wrapped for a Word paragraph. */
export function latexToDocxMathXml(tex, opts = {}) {
  const display = opts.display === true
  const source = String(tex == null ? '' : tex).trim()
  if (!source) throw new Error('空公式')
  return toDocxMath(latexToOmml(source, { displayMode: display }), { display })
}

/** OMML fragment inside word/document.xml → LaTeX (without delimiters). */
export function ommlXmlToLatex(omml) {
  return ommlToLatex(String(omml == null ? '' : omml))
}

/** Canonical LaTeX after one LaTeX → OMML → LaTeX pass (for tolerant comparisons). */
export function canonicalMathTex(tex, opts = {}) {
  try {
    return ommlXmlToLatex(latexToDocxMathXml(tex, opts)).trim()
  } catch {
    return String(tex == null ? '' : tex).trim()
  }
}
