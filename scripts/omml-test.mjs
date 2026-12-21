/**
 * Word OMML tests:
 * 1. LaTeX → OMML (inline / display / fractions / scripts / n-ary / matrices);
 * 2. Markdown math scanner ignores code spans / fences and escaped dollars;
 * 3. DOCX embeds m:oMath / m:oMathPara (not LaTeX text), keeps bold around inline math;
 * 4. OMML → LaTeX read-back restores original TeX from export metadata;
 * 5. Invalid LaTeX falls back to literal text with a reportable failure (never blocks export).
 */
import { buildDocx } from '../src/docx.js'
import { readZip } from '../src/files.js'
import { readDocxForImport, docxBlocksToBodyMarkdown } from '../src/export-roundtrip.js'
import { scanMathMarkdown, protectInlineMath, collectMathSnapshot, restoreOriginalMath } from '../src/math-markdown.js'
import { latexToDocxMathXml, ommlXmlToLatex, canonicalMathTex } from '../src/assets/math-omml.bundle.mjs'

let passed = 0
function check(name, cond, extra) {
  if (!cond) throw new Error('FAIL: ' + name + (extra !== undefined ? ' :: ' + extra : ''))
  passed++
  console.log('ok:', name)
}

const chapter = { id: 'c1', title: '公式测试', draft: '' }
function docxFor(draft, report) {
  return buildDocx({
    title: chapter.title,
    docTitle: '',
    chapters: [{ ...chapter, draft }],
    formatted: new Map([['c1', draft]]),
    references: [],
    images: new Map(),
    formattedComments: new Map(),
    report,
    layout: {},
  })
}

{
  const inline = latexToDocxMathXml('E=mc^2')
  const display = latexToDocxMathXml('\\frac{a}{b}', { display: true })
  const advanced = latexToDocxMathXml('\\sum_{i=1}^n x_i + \\sqrt[3]{y} + \\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}')
  check('LaTeX → OMML：行内 m:oMath + 上标；块级 m:oMathPara + 分数',
    inline.startsWith('<m:oMath ') && inline.includes('<m:sSup>') && display.startsWith('<m:oMathPara ') && display.includes('<m:f>'),
    { inline: inline.slice(0, 120), display: display.slice(0, 120) })
  check('LaTeX → OMML：求和、根号、矩阵等结构转为原生节点',
    advanced.includes('<m:nary>') && advanced.includes('<m:rad>') && advanced.includes('<m:m>') && !advanced.includes('\\sum'),
    advanced.slice(0, 300))
  check('OMML → LaTeX 回读：基本结构与规范化结果',
    ommlXmlToLatex(inline) === 'E=mc^{2}' && ommlXmlToLatex(display) === '\\frac{a}{b}' && canonicalMathTex('x^2') === 'x^{2}',
    JSON.stringify([ommlXmlToLatex(inline), ommlXmlToLatex(display), canonicalMathTex('x^2')]))
}

{
  const src = '**约 $x^2$ 式**，行内 `$不是公式$` 与 \\$5。\n\n```\n$也不是公式$\n```\n\n$$\\frac{a}{b}$$\n\n总和 $\\sum_{i=1}^n x_i$。'
  const tokens = scanMathMarkdown(src)
  check('Markdown 数学扫描：找到 3 处，跳过行内代码 / 围栏代码 / 转义美元',
    tokens.length === 3 && tokens[0].tex === 'x^2' && !tokens[0].display && tokens[1].display && tokens[2].tex.includes('\\sum'), JSON.stringify(tokens))
  const protectedMath = protectInlineMath('**约 $x^2$ 式**')
  check('代码外行内公式被占位符保护（可用于后方 Markdown 强调解析）', protectedMath.math.length === 1 && protectedMath.text.includes('\uE0000\uE001') && !protectedMath.text.includes('$x^2$'))
  check('collectMathSnapshot 产出可序列化的原始 TeX 清单',
    JSON.stringify(collectMathSnapshot(src)) === JSON.stringify([{ tex: 'x^2', display: false }, { tex: '\\frac{a}{b}', display: true }, { tex: '\\sum_{i=1}^n x_i', display: false }]))
}

{
  const src = '**约 $x^2$ 式**，行内 `$不是公式$` 与 \\$5。\n\n$$\\frac{a}{b}$$\n\n总和 $\\sum_{i=1}^n x_i$。'
  const report = {}
  const buf = docxFor(src, report)
  const docXml = readZip(buf).read('word/document.xml').toString('utf8')
  check('DOCX 嵌入原生 OMML，不再输出 LaTeX 正文：2 个行内 + 1 个块级',
    (docXml.match(/<m:oMath\b/g) || []).length === 3 && (docXml.match(/<m:oMathPara\b/g) || []).length === 1 && !docXml.includes('$x^2$') && !docXml.includes('\\frac{a}{b}'),
    { inline: (docXml.match(/<m:oMath\b/g) || []).length, display: (docXml.match(/<m:oMathPara\b/g) || []).length })
  check('DOCX 粗体内的行内公式仍转为 OMML，Markdown 粗体标记不残留',
    docXml.includes('约 </w:t>') && docXml.includes('<m:oMath') && !docXml.includes('**'), docXml.slice(0, 200))
  check('DOCX 报告：成功转换 3 处公式且无失败', report.mathCount === 3 && report.mathFailures.length === 0, JSON.stringify(report))

  const parsed = readDocxForImport(buf)
  const body = docxBlocksToBodyMarkdown(parsed.blocks)
  check('DOCX 回读把 OMML 转回 LaTeX（行内 $…$ / 块级 $$…$$）',
    body.includes('$x^{2}$') && body.includes('$$\\frac{a}{b}$$') && body.includes('\\sum_{i=1}^{n}'),
    body.slice(0, 500))
  const saved = collectMathSnapshot(src)
  const restored = restoreOriginalMath(body, saved, (tex, display) => canonicalMathTex(tex, { display }))
  check('回读后原始 TeX 经导出清单恢复（x^2 / \\frac / 原求和写法）',
    restored.restored === 3 && restored.text.includes('$x^2$') && restored.text.includes('$$\\frac{a}{b}$$') && restored.text.includes('$\\sum_{i=1}^n x_i$'),
    restored.text.slice(0, 500))
  const changed = restoreOriginalMath(body.replace('x^{2}', 'x^{3}'), saved, (tex, display) => canonicalMathTex(tex, { display }))
  check('Word 中改过的公式不会被原始 TeX 覆盖', changed.text.includes('$x^{3}$') && !changed.text.includes('$x^2$'), changed.text.slice(0, 200))
}

{
  const report = {}
  const buf = docxFor('坏公式 $x^$ 仍应可导出。', report)
  const docXml = readZip(buf).read('word/document.xml').toString('utf8')
  check('无效 LaTeX 不阻断 DOCX 导出：回退为 $x^$ 文本，报告 mathFailures 1',
    report.mathCount === 0 && report.mathFailures.length === 1 && report.mathFailures[0].tex === 'x^' && docXml.includes('$x^$') && !docXml.includes('<m:oMath '),
    JSON.stringify(report))
  check('无效公式失败信息非空且有界（≤300 字）', !!report.mathFailures[0].message && report.mathFailures[0].message.length <= 300)
}

console.log(`\nomml ok（${passed} 项）`)
