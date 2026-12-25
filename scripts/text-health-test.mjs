/**
 * 本机文字体检 + 术语表纯函数测试（shared/text-health.js）。
 * 覆盖：术语表规范化（数组 / 文本 / 去重 / 变体清洗）、术语不一致（统一术语本身与互相包含的变体不误报）、
 * 中文标点（半角标点 / 半角括号 / 直引号 / 省略号 / 重复标点）、重复用字、代码块与引用标记不误报、下标与上下文。
 */
import { normalizeTerminology, terminologyPromptLines, lintChapterText, lintChapters, mapLintIssuesToDoc, TEXT_HEALTH_CATEGORY_LABELS } from '../src/shared/text-health.js'

let passed = 0
function check(name, cond, extra) {
  if (!cond) throw new Error('FAIL: ' + name + (extra !== undefined ? ' :: ' + extra : ''))
  passed++
  console.log('ok:', name)
}

/* 1. 规范化 */
const norm = normalizeTerminology([
  { term: ' 翻译研究 ', variants: '翻绎研究, 翻译学研究，翻绎研究', note: ' 统一用词 ' },
  { term: '翻译研究', variants: '重复条目应被忽略' },
  { term: '', variants: 'x' },
  { term: '读者反应', variants: ['读者反映', 'reader response'] },
])
check('术语表规范化：去重、清洗变体、去空', norm.length === 2 && norm[0].term === '翻译研究' && norm[0].variants.join('|') === '翻绎研究|翻译学研究' && norm[0].note === '统一用词' && norm[1].variants.length === 2, JSON.stringify(norm))
const fromText = normalizeTerminology('翻译研究 | 翻绎研究, 翻译学研究 | 全文统一\n读者反应\t读者反映\n\n')
check('术语表规范化：文本行（| / 制表符分隔）', fromText.length === 2 && fromText[0].variants.length === 2 && fromText[1].variants[0] === '读者反映' && fromText[1].note === '', JSON.stringify(fromText))
const promptLines = terminologyPromptLines(norm)
check('术语表 → AI 偏好提示行', promptLines.length === 2 && promptLines[0].includes('翻译研究') && promptLines[0].includes('翻绎研究') && promptLines[0].includes('统一用词'), JSON.stringify(promptLines))

/* 2. 术语不一致 + 不误报 */
const terms = [{ term: '翻译研究', variants: ['翻绎研究', '翻译'], note: '全文统一' }]
const tDraft = '本章讨论翻绎研究的历史，也涉及翻译研究本身，还提到翻译学研究与翻译方法，最后仍是翻绎研究。'
const tIssues = lintChapterText(tDraft, { chapterId: 'c1', chapterTitle: '绪论', terms })
const termIssues = tIssues.filter(x => x.category === 'terminology')
check('术语不一致：标出 2 处误写，不标统一术语本身', termIssues.length === 2 && termIssues.every(x => x.match === '翻绎研究'), JSON.stringify(termIssues.map(x => [x.match, x.start])))
check('术语不一致：包含在统一术语里的短变体（翻译）不误报', !termIssues.some(x => x.match === '翻译'))
check('术语问题带类别标签、上下文与建议', termIssues[0].categoryLabel === '术语' && termIssues[0].problem.includes('翻译研究') && termIssues[0].suggestion.includes('翻译研究') && termIssues[0].quote.includes('翻绎研究') && termIssues[0].chapterId === 'c1')
check('问题下标可切片回原词', tDraft.slice(termIssues[0].start, termIssues[0].end) === termIssues[0].match)

/* 3. 中文标点 */
const pDraft = '这是中文,不是英文.后面还有中文;括号(中文内容)与"直引号"，等等...以及好，，的'
const pIss = lintChapterText(pDraft).filter(x => x.category === 'punctuation')
const has = (pred) => pIss.some(pred)
check('标点：中文里的半角逗号 / 句号 / 分号', has(x => x.match === ',' && x.suggestion.includes('，')) && has(x => x.match === '.' && x.suggestion.includes('。')) && has(x => x.match === ';' && x.suggestion.includes('；')), JSON.stringify(pIss.map(x => x.match)))
check('标点：半角括号 / 英文直引号 / 英文省略号', has(x => x.match === '(中文内容)' && x.suggestion.includes('全角括号')) && has(x => x.match === '"直引号"' && x.suggestion.includes('“')) && has(x => x.match === '...' && x.suggestion.includes('……')), JSON.stringify(pIss.map(x => x.match)))
check('标点：连续全角标点', has(x => x.match === '，，' && x.suggestion.includes('一个')))
check('标点：纯中文标点不误报', lintChapterText('这是正确的中文，带全角标点（括号）和“引号”，还有……省略号。').filter(x => x.category === 'punctuation').length === 0)

/* 4. 重复用字 */
const typoIss = lintChapterText('这是的的问题，我们我们开始了。').filter(x => x.category === 'typo')
check('用字：重复虚词 / 重复代词', typoIss.length === 2 && typoIss[0].match === '的的' && typoIss[1].match === '我们我们' && typoIss[0].suggestion.includes('删去'), JSON.stringify(typoIss.map(x => x.match)))

/* 5. 代码块 / 引用标记 / 链接地址不误报 */
const maskedDraft = '正文正常。\n\n```\nconst a = "中文,代码..."\n```\n\n引用[[cite:key,with,commas]]与[^1]注释，链接[文字](https://example.com/a,b)。\n'
const maskedIss = lintChapterText(maskedDraft, { terms: [{ term: '正常', variants: ['cite'] }] })
check('代码块、引用标记、链接地址不参与体检', maskedIss.length === 0, JSON.stringify(maskedIss.map(x => [x.category, x.match, x.problem])))

/* 6. 全书汇总 */
const chapters = [
  { id: 'c1', title: '第一章', draft: '中文,英文' },
  { id: 'c2', title: '第二章', draft: '' },
  { id: 'c3', title: '第三章', draft: '翻绎研究很重要。' },
]
const all = lintChapters(chapters, terms)
check('全书体检：逐章汇总、空章跳过、计数正确', all.total === all.issues.length && all.counts.punctuation === 1 && all.counts.terminology === 1 && all.chapterCount === 3 && all.termsCount === 1 && all.issues.find(x => x.category === 'terminology').chapterTitle === '第三章', JSON.stringify({ total: all.total, counts: all.counts }))
check('类别标签完整', TEXT_HEALTH_CATEGORY_LABELS.terminology === '术语' && TEXT_HEALTH_CATEGORY_LABELS.punctuation === '标点' && TEXT_HEALTH_CATEGORY_LABELS.typo === '用字')


/* 7. 编辑器位置映射：同一符号多处出现按出现次序对齐，找不到的跳过 */
const pmDoc = { type: 'doc', content: [
  { type: 'paragraph', content: [{ type: 'text', text: '中文,后面正常。' }] },
  { type: 'paragraph', content: [{ type: 'text', text: '再一个中文,结束。' }] },
] }
const mapDraft = '中文,后面正常。\n\n再一个中文,结束。'
const mapIssues = lintChapterText(mapDraft).filter(x => x.category === 'punctuation')
const mapped = mapLintIssuesToDoc(pmDoc, mapDraft, mapIssues)
const mCommas = mapped.filter(m => mapIssues[m.idx] && mapIssues[m.idx].match === ',')
check('位置映射：两段里的半角逗号分别落到正确 ProseMirror 位置', mCommas.length === 2 && mCommas[0].from === 3 && mCommas[0].to === 4 && mCommas[1].from === 16 && mCommas[1].to === 17, JSON.stringify({ mCommas, mapIssues, mapped }))
const unmapped = mapLintIssuesToDoc(pmDoc, mapDraft, [{ match: '不存在的词', start: 0, end: 5 }])
check('位置映射：正文里找不到的条目不乱标', unmapped.length === 0, JSON.stringify(unmapped))
check('位置映射：同一条目重复映射时保留 idx 供调用方回查', mapped.every(m => Number.isInteger(m.idx) && m.to > m.from), JSON.stringify(mapped))
// 空段落 / 空标题也有开闭两个位置（nodeSize=2），不能按 1 计，否则后续所有标记位置都会整体偏移
{
  const emptyDoc = { type: 'doc', content: [
    { type: 'paragraph' },
    { type: 'heading', attrs: { level: 2 } },
    { type: 'paragraph', content: [{ type: 'text', text: '我们研究了这个问题。' }] },
  ] }
  const emptyDraft = '\n\n\n\n我们研究了这个问题。'
  const emptyMapped = mapLintIssuesToDoc(emptyDoc, emptyDraft, [{ match: '研究', start: 4, end: 6 }])
  check('位置映射：空段落 / 空标题按 nodeSize=2 计，后续文字位置不偏移',
    emptyMapped.length === 1 && emptyMapped[0].from === 7 && emptyMapped[0].to === 9, JSON.stringify(emptyMapped))
  // 行内原子节点（引用等）占 1 个位置，不能当成空容器按 2 计
  const atomDoc = { type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: '见' }, { type: 'citation', attrs: { key: 'k1' } }, { type: 'text', text: '研究。' }] },
  ] }
  const atomMapped = mapLintIssuesToDoc(atomDoc, '见[[cite:k1]]研究。', [{ match: '研究', start: 12, end: 14 }])
  check('位置映射：行内引用原子节点按 1 个位置计，命中位置正确',
    atomMapped.length === 1 && atomMapped[0].from === 3 && atomMapped[0].to === 5, JSON.stringify(atomMapped))
}

console.log(`\ntext health ok（${passed} 项）`)
