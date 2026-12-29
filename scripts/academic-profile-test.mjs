/**
 * 导出格式与学术检查行为测试（纯函数 + DOCX 产物 + 快捷键纯函数）：
 * - Style Profile 五套预设、规范化、字数范围、指南确定性提取；
 * - 学术检查引擎：分组 / 严重度 / ruleId / ignored 规则 / 忽略词 / 字数范围 / 匿名 / 引文；
 * - layoutTokens 与 docx Profile 排版（行号、匿名、三线表、字体字号行距）；
 * - 快捷键工具纯函数（事件规整 / 规范化 / 白名单 / 动作表 / 可读写法）；
 * - 项目摘要与关键词提示词 / 解析。
 * 客户端跨文件源码接线由 scripts/client-wiring-guard-test.mjs 守；用户可见交互由 client-flow-test.mjs 行为测试覆盖。
 */
import { STYLE_PRESETS, normalizeStyleProfile, normalizeStyleProfileLibrary, resolveStyleProfile, layoutTokens, extractStyleProfileHeuristics, styleProfileSummary, styleProfileDefaultPresetId } from '../src/shared/style-profiles.js'
import { runAcademicChecks } from '../src/shared/academic-checks.js'
import { buildProjectMetaPrompt, parseProjectMetaResult } from '../src/prompts.js'
import { SHORTCUT_ACTION_DEFS, eventShortcutCombo, normalizeShortcutCombo, formatShortcutCombo, sanitizeShortcutOverrides } from '../src/shared/shortcut-utils.js'
import { buildDocx, normalizeDocxLayout } from '../src/docx.js'
import { readZip } from '../src/files.js'

let passed = 0
function check(name, cond, extra) {
  if (!cond) throw new Error('FAIL: ' + name + (extra !== undefined ? ' :: ' + extra : ''))
  passed++
  console.log('ok  ' + name)
}

/* 1. 预设与规范化 */
const ids = STYLE_PRESETS.map(p => p.id)
check('内置预设覆盖五类场景', ['zh-journal-gb7714', 'en-journal-manuscript', 'cn-grant-proposal', 'scholarly-monograph', 'zh-thesis'].every(id => ids.includes(id)), ids)
const zh = normalizeStyleProfile({})
check('空输入回落中文期刊预设', zh.basedOn === 'zh-journal-gb7714' && zh.layout.body.eastAsia === '宋体' && zh.layout.body.sizePt === 12)
const en = normalizeStyleProfile({ basedOn: 'en-journal-manuscript', layout: { body: { lineHeight: 1.8, sizePt: 13 }, lineNumbers: false }, submission: { anonymize: true } })
check('局部覆盖只改指定字段并 clamp 范围', en.layout.body.lineHeight === 1.8 && en.layout.body.sizePt === 13 && en.layout.lineNumbers === false && en.submission.anonymize === true && en.layout.body.eastAsia === '宋体')
const bad = normalizeStyleProfile({ basedOn: 'bogus', layout: { body: { sizePt: 999 }, marginsMm: { top: -5 } }, citation: { style: 'nope' }, checks: { disabled: ['a', 'a', ''], ignoreWords: ['x', 'x'] } })
check('非法输入被规范化 / 去重', bad.layout.body.sizePt === 24 && bad.layout.marginsMm.top === 5 && bad.citation.style === 'gb7714' && JSON.stringify(bad.checks.disabled) === JSON.stringify(['a']) && JSON.stringify(bad.checks.ignoreWords) === JSON.stringify(['x']), JSON.stringify({ s: bad.layout.body.sizePt, m: bad.layout.marginsMm.top, d: bad.checks.disabled }))
const lib = normalizeStyleProfileLibrary([{ id: 'sp_a', name: 'A 刊', basedOn: 'zh-thesis' }, null, 'x', { id: 'sp_b', name: 'B 刊', basedOn: 'en-journal-manuscript' }])
check('旧 styleProfiles 列表数据仍归一化（兼容上一轮数据）/ 丢弃非法项 / 上限 20 套', lib.length === 2 && lib[0].id === 'sp_a' && lib[0].layout.lineNumbers === false && lib[1].id === 'sp_b' && lib[1].layout.lineNumbers === true && normalizeStyleProfileLibrary(Array.from({ length: 25 }, (_, i) => ({ id: 'sp_' + i }))).length === 20)
const wr = normalizeStyleProfile({ structure: { wordRange: { min: 1000, max: 5000 } } })
check('structure.wordRange 被保留并 clamp', wr.structure.wordRange.min === 1000 && wr.structure.wordRange.max === 5000)
check('resolveStyleProfile：未存 Profile 按 meta.docKind 推导', resolveStyleProfile({ meta: { docKind: '学术专著' } }).basedOn === 'scholarly-monograph' && resolveStyleProfile({ meta: { docKind: '基金申报书' } }).basedOn === 'cn-grant-proposal' && resolveStyleProfile({ meta: { docKind: '学位论文' } }).basedOn === 'zh-thesis')
check('已存 Profile 优先于 docKind', resolveStyleProfile({ styleProfile: { basedOn: 'zh-thesis' }, meta: { docKind: '学术专著' } }).basedOn === 'zh-thesis')

/* 2. layoutTokens 与摘要 */
const tk = layoutTokens(en)
check('layoutTokens：A4 尺寸 / 边距 twip / 字号半磅 / 行距 / 行号 / 匿名', tk.page.w === 11906 && tk.marginsTwip.left === 1440 && tk.body.sizeHalfPt === 26 && tk.body.lineTwip === 432 && tk.lineNumbers === false && tk.anonymize === true && tk.referencesHanging === true)
check('英文期刊预设默认带行号 / 悬挂缩进', layoutTokens(normalizeStyleProfile({ basedOn: 'en-journal-manuscript' })).lineNumbers === true)
check('styleProfileSummary 文案含引用样式与版式', /gb7714|序号/.test(styleProfileSummary(zh).citation) && styleProfileSummary(zh).body.includes('宋体'))
const tkP = layoutTokens(zh)
check('中文期刊 tokens：默认网格表 / 表题上 / 图题下', tkP.tableStyle === 'grid' && tkP.tableCaptionAbove === true && tkP.figureCaptionBelow === true)

/* 3. 指南确定性提取 */
const guide = '投稿要求：摘要 150–300 字，关键词 3–5 个。正文宋体小四，1.5 倍行距，首行缩进 2 字符。页边距上下 2.54cm，左右 3cm。GB/T 7714，三线表，匿名评审，行号，全文字数 8000-12000 字。'
const ex = extractStyleProfileHeuristics(guide, zh)
check('规则提取：摘要 / 关键词 / 字体 / 字号 / 行距 / 缩进', ex.profile.structure.abstract.chars.min === 150 && ex.profile.structure.abstract.chars.max === 300 && ex.profile.structure.keywords.min === 3 && ex.profile.structure.keywords.max === 5 && ex.profile.layout.body.eastAsia === '宋体' && ex.profile.layout.body.sizePt === 12 && ex.profile.layout.body.lineHeight === 1.5 && ex.profile.layout.body.firstLineIndentChars === 2)
check('规则提取：页边距上下 / 左右 / 行号 / 匿名 / 三线表 / 字数范围', ex.profile.layout.marginsMm.top === 25.4 && ex.profile.layout.marginsMm.left === 30 && ex.profile.layout.lineNumbers === true && ex.profile.submission.anonymize === true && ex.profile.tables.style === 'three-line' && ex.profile.structure.wordRange.min === 8000 && ex.profile.structure.wordRange.max === 12000, JSON.stringify(ex.profile.layout.marginsMm))
check('规则提取：命中字段列表', ['摘要字数', '关键词个数', '正文字体', '正文字号', '行距', '页边距', '三线表', '匿名评审', '正文字数'].every(x => ex.found.includes(x)), ex.found.join(','))
const enGuide = 'Manuscript: abstract 150-250 words, 3-6 keywords. Times New Roman 12 pt, double-spaced, line numbers, anonymized review, APA 7.'
const exEn = extractStyleProfileHeuristics(enGuide, en)
check('英文指南：双倍行距 / APA / 关键词', exEn.profile.layout.body.lineHeight === 2 && exEn.profile.citation.style === 'apa' && exEn.profile.layout.lineNumbers === true && exEn.profile.structure.keywords.max === 6, JSON.stringify(exEn.found))
const exNone = extractStyleProfileHeuristics('   ', zh)
check('空文本不报错不命中', exNone.found.length === 0 && exNone.profile.basedOn === 'zh-journal-gb7714')
const exCap = extractStyleProfileHeuristics('投稿要求：摘要不超过300字，正文不超过10000字。', zh)
check('规则提取：摘要上限不会被误当作全文字数上限', exCap.profile.structure.abstract.chars.max === 300 && exCap.profile.structure.wordRange.max === 10000 && exCap.profile.structure.wordRange.min === 0, JSON.stringify({ abstract: exCap.profile.structure.abstract.chars, wordRange: exCap.profile.structure.wordRange }))
const exAbsOnly = extractStyleProfileHeuristics('投稿要求：摘要不超过300字。', zh)
check('规则提取：只写摘要上限时不产生全文字数范围', exAbsOnly.profile.structure.wordRange.max === 0 && !exAbsOnly.found.includes('正文字数'), JSON.stringify({ wordRange: exAbsOnly.profile.structure.wordRange, found: exAbsOnly.found }))

/* 4. 学术检查引擎 */
const project = {
  name: '检查测试',
  meta: { author: '张三', affiliation: '某大学文学院', keywords: '甲,乙', abstract: '太短的摘要。', projectTargetWords: 10000 },
  styleProfile: normalizeStyleProfile({ basedOn: 'zh-journal-gb7714', structure: { abstract: { required: true, label: '摘要', chars: { min: 150, max: 300 } }, keywords: { required: true, min: 3, max: 5 }, wordRange: { min: 2000, max: 5000 } }, submission: { anonymize: false, requiredChecklist: ['版权转让', '基金证明'] }, checks: { disabled: [], ignoreWords: ['忽略我'] } }),
}
const chapters = [
  { id: 'c1', title: '引言', draft: '张三在引言里写字，引用 [[cite:K1]] 和 [[cite:MISSING]]。这里有一个忽略我条目。' + '正文'.repeat(30), children: [] },
  { id: 'c2', title: '方法', draft: '', children: [] },
  { id: 'c3', title: '讨论', draft: '讨论部分 [[cite:K1]] 重复引用。', children: [{ id: 'c4', title: '子节', draft: '子节内容。', children: [] }] },
]
const refs = [
  { key: 'K1', title: '题名一', creators: [{ lastName: '李' }], date: '2020', publication: '某刊', status: 'ok' },
  { key: 'K2', title: '', creators: [], date: '', status: 'ok' },
  { key: 'K3', title: '题名三', creators: [{ lastName: '王' }], date: '2021', publication: '某刊', status: 'ok' },
  { key: 'K1', title: '重复', creators: [{ lastName: '李' }], date: '2020', publication: '某刊', status: 'ok' },
]
const res = runAcademicChecks({ project, chapters, notes: [], refs, profile: project.styleProfile })
const ruleIds = new Set(res.issues.map(i => i.ruleId))
check('检查结果结构：issues / groups / counts / summary / labels', Array.isArray(res.issues) && Array.isArray(res.groups) && res.counts.total === res.issues.length && res.counts.block + res.counts.warn + res.counts.info === res.counts.total && res.summary.chapterCount === 4 && res.labels.groups.structure === '结构与篇幅')
check('结构检查：摘要偏短 / 关键词偏少 / 空白章节 / 建议章节缺失 / 字数偏离目标 / 低于规范范围', ['structure.abstract.short', 'structure.keywords.few', 'structure.chapter.empty', 'structure.sections.recommended', 'structure.words.target', 'structure.words.range'].every(r => ruleIds.has(r)), [...ruleIds].join(','))
check('引文检查：缺失 / 重复 / 元数据不全 / 未被引用', ['citation.ref.missing', 'citation.ref.duplicate', 'citation.ref.metadata', 'citation.ref.unused'].every(r => ruleIds.has(r)), [...ruleIds].join(','))
check('每条问题带定位 / 分组 / 严重度 / ruleId', res.issues.every(i => i.id && i.group && i.severity && i.ruleId && typeof i.title === 'string' && typeof i.detail === 'string'))
const unusedTitles = res.issues.filter(i => i.ruleId === 'citation.ref.unused').map(i => i.title)
check('Q-09 未被正文引用：标题显示可读作者 / 年份 / 题名而不是 Zotero key，无元数据才回落 key', unusedTitles.some(t => t.includes('王') && t.includes('2021') && t.includes('题名三')) && unusedTitles.some(t => t.includes('K2')) && !unusedTitles.some(t => t.endsWith('K3')), unusedTitles)
const emptyIssue = res.issues.find(i => i.ruleId === 'structure.chapter.empty')
check('空白章节问题可定位到章节 id', emptyIssue && emptyIssue.chapterId === 'c2' && emptyIssue.chapterTitle === '方法')
check('投稿清单一律提示级、带 sectionKey', res.issues.filter(i => i.ruleId.startsWith('submission.checklist.')).length === 2 && res.issues.filter(i => i.ruleId.startsWith('submission.checklist.')).every(i => i.severity === 'info' && i.sectionKey))
const noProf = normalizeStyleProfile({ ...project.styleProfile, checks: { disabled: ['structure.chapter.empty', 'citation.ref.duplicate'], ignoreWords: ['摘要偏短'] } })
const resNo = runAcademicChecks({ project: { ...project, styleProfile: noProf }, chapters, notes: [], refs, profile: noProf })
const idsNo = new Set(resNo.issues.map(i => i.ruleId))
check('规则开关 disabled 生效', !idsNo.has('structure.chapter.empty') && !idsNo.has('citation.ref.duplicate'))
check('忽略词命中标题 / 说明的条目不报', !resNo.issues.some(i => /摘要偏短/.test(i.title + i.detail)))
const anonProf = normalizeStyleProfile({ basedOn: 'en-journal-manuscript', submission: { anonymize: true } })
const anon = runAcademicChecks({ project: { ...project, styleProfile: anonProf }, chapters, notes: [], refs, profile: anonProf })
check('匿名检查：项目信息含作者 / 正文出现姓名均报告', anon.issues.some(i => i.ruleId === 'submission.anonymize.meta') && anon.issues.some(i => i.ruleId === 'submission.anonymize.draft'))
check('分组条目合计等于 issues 总数', res.groups.reduce((n, g) => n + g.items.length, 0) === res.issues.length)

/* 4b. 表格规范检查 */
{
  const longRow = '| c1 | c2 | c3 | c4 | c5 | c6 | c7 | c8 |'
  const longSep = '| --- | --- | --- | --- | --- | --- | --- | --- |'
  const longRows = Array.from({ length: 21 }, (_, i) => `| ${i} | 1 | 2 | 3 | 4 | 5 | 6 | 7 |`).join('\n')
  const longText = '长'.repeat(130)
  const draftT = [
    '[[tablecap:tbl_ok|有表题的表]]', '', '| 指标 | 数值 |', '| --- | --- |', '| 甲 | 1 |', '',
    '[[tablecap:tbl_cap2|第二张有表题的表]]', '', '| A | B | B2 | C | D | E | F | G |', longSep, `| ${longText} | 1 | 2 | 3 | 4 | 5 | 6 | 7 |`, '',
    '|  | 列二 |', '| --- | --- |', '| x | y |', '',
    longRow, longSep, longRows,
  ].join('\n')
  const tProf = normalizeStyleProfile({ basedOn: 'zh-journal-gb7714' })
  const tChapters = [{ id: 'tc', title: '表格章', draft: draftT, children: [] }]
  const tRes = runAcademicChecks({ project: { name: '表格检查', styleProfile: tProf }, chapters: tChapters, notes: [], refs: [], profile: tProf })
  const tIns = tRes.issues.filter(i => i.ruleId.startsWith('format.table.'))
  const has = id => tIns.some(i => i.ruleId === id)
  check('表格检查：缺少表题 / 表头空单元格 / 列数过多 / 过长可能跨页 / 单元格文字过长', ['format.table.caption', 'format.table.header.empty', 'format.table.width', 'format.table.long', 'format.table.cell'].every(has), JSON.stringify(tIns.map(i => i.title)))
  check('表格检查：表号只在带表题的表格间连续（表 2），无表题表用「第 N 张表」', tIns.some(i => i.ruleId === 'format.table.width' && i.title.startsWith('表 2 列数较多')) && tIns.filter(i => i.ruleId === 'format.table.caption').map(i => i.title).join('|') === '第 3 张表缺少表题|第 4 张表缺少表题', tIns.map(i => i.title).join(' / '))
  check('表格检查：定位到章节并带严重度 / 说明', tIns.every(i => i.group === 'format' && i.chapterId === 'tc' && i.location.includes('表格章') && i.detail) && tIns.find(i => i.ruleId === 'format.table.caption').severity === 'warn' && tIns.find(i => i.ruleId === 'format.table.long').severity === 'info')
  check('表格检查：有表题且规整的小表不误报', !tIns.some(i => i.title.startsWith('表 1 ')), tIns.map(i => i.title).join(' / '))
  check('表格摘要：summary.tableCount 统计全部表格', tRes.summary.tableCount === 4, String(tRes.summary.tableCount))
  const tOff = normalizeStyleProfile({ basedOn: 'zh-journal-gb7714', checks: { disabled: ['format.table.width'] } })
  const tResOff = runAcademicChecks({ project: { name: '表格检查', styleProfile: tOff }, chapters: tChapters, notes: [], refs: [], profile: tOff })
  const offIns = tResOff.issues.filter(i => i.ruleId.startsWith('format.table.'))
  check('表格检查：规则开关可禁用（width 关闭后其余规则仍生效）', !offIns.some(i => i.ruleId === 'format.table.width') && offIns.some(i => i.ruleId === 'format.table.long') && offIns.some(i => i.ruleId === 'format.table.caption'), offIns.map(i => i.ruleId).join(','))
}

/* 5. DOCX Profile 排版（含三线表 / 行号 / 匿名 / 字体行距） */
const profile = normalizeStyleProfile({ basedOn: 'en-journal-manuscript', submission: { anonymize: true }, tables: { style: 'three-line' } })
const docBuf = buildDocx({
  title: 'Profile Test', docTitle: 'Profile Test',
  chapters: [{ id: 'c1', title: 'Introduction', draft: 'Hello {{table}}', children: [] }],
  formatted: new Map([['c1', 'First paragraph.\n\n| A | B |\n| --- | --- |\n| 1 | 2 |']]),
  formattedComments: new Map(), references: [], noteStyle: 'footnote', images: new Map(),
  layout: { styleProfile: profile, toc: false, pageNumbers: true },
  frontMatter: { author: 'Real Author', affiliation: 'Real Univ', abstract: 'Abs', keywords: 'k1,k2', anonymize: true },
})
const zip = readZip(docBuf)
const docXml = zip.read('word/document.xml').toString('utf8')
const stylesXml = zip.read('word/styles.xml').toString('utf8')
check('normalizeDocxLayout：Profile 分支与二次归一化幂等', normalizeDocxLayout({ styleProfile: profile }).template === 'profile' && normalizeDocxLayout(normalizeDocxLayout({ styleProfile: profile })).tokens.body.sizePt === 12)
check('Profile DOCX：行号 lnNumType + 双倍行距 + Times New Roman + 匿名隐藏作者', docXml.includes('<w:lnNumType') && stylesXml.includes('w:line="480"') && stylesXml.includes('Times New Roman') && !docXml.includes('Real Author') && !docXml.includes('Real Univ'))
check('Profile DOCX：三线表边框（上下粗线、无左右 / 内部竖线）', docXml.includes('<w:tblBorders><w:top w:val="single" w:sz="8"') && docXml.includes('<w:insideV w:val="nil"/>') && docXml.includes('<w:insideH w:val="nil"/>'))
check('Profile DOCX：页脚页码与 styles 完整', zip.names.includes('word/footer1.xml') && docXml.includes('footerReference') && stylesXml.includes('w:styleId="Heading1"') && docXml.includes('<w:body>'))
const zhDoc = readZip(buildDocx({
  title: '中文', docTitle: '中文', chapters: [{ id: 'c1', title: '引言', draft: 'x', children: [] }],
  formatted: new Map([['c1', '正文段落。']]), formattedComments: new Map(), references: [], noteStyle: 'footnote', images: new Map(),
  layout: { styleProfile: zh, toc: true, pageNumbers: true },
  frontMatter: { author: '作者', affiliation: '单位', abstract: '摘要文本', keywords: '关键词', anonymize: false },
}))
const zhStyles = zhDoc.read('word/styles.xml').toString('utf8')
check('中文期刊 Profile：宋体正文 / 黑体标题 / 1.5 倍行距 / 首行缩进 / 目录域', zhStyles.includes('w:eastAsia="宋体"') && zhStyles.includes('w:eastAsia="黑体"') && zhStyles.includes('w:line="360"') && zhDoc.read('word/document.xml').toString('utf8').includes('TOC \\o'))

/* 6. 快捷键工具纯函数 */
{
  check('快捷键工具：eventShortcutCombo 规整键盘事件（Option 组合用 code，不认裸键）', eventShortcutCombo({ code: 'KeyK', metaKey: true }) === 'Mod+KeyK' && eventShortcutCombo({ code: 'Slash', altKey: true, metaKey: true }) === 'Mod+Alt+Slash' && eventShortcutCombo({ code: 'Digit2', altKey: true }) === 'Alt+Digit2' && eventShortcutCombo({ code: 'KeyA', metaKey: true, altKey: true, shiftKey: true }) === 'Mod+Alt+Shift+KeyA' && eventShortcutCombo({ code: 'KeyK' }) === '' && eventShortcutCombo({ key: 'k', metaKey: true }) === 'Mod+KeyK' && eventShortcutCombo({}) === '')
  check('快捷键工具：normalizeShortcutCombo 规范修饰键顺序并拒绝裸键 / 纯 Shift / 多主键', normalizeShortcutCombo('Shift+Meta+KeyS') === 'Mod+Shift+KeyS' && normalizeShortcutCombo('Alt+Ctrl+KeyA') === 'Mod+Alt+KeyA' && normalizeShortcutCombo('Option+Meta+Slash') === 'Mod+Alt+Slash' && normalizeShortcutCombo('KeyS') === '' && normalizeShortcutCombo('Shift+KeyS') === '' && normalizeShortcutCombo('Mod+KeyS+KeyK') === '' && normalizeShortcutCombo('Mod+Backslash') === 'Mod+Backslash', JSON.stringify([normalizeShortcutCombo('Shift+Meta+KeyS'), normalizeShortcutCombo('Shift+KeyS'), normalizeShortcutCombo('Mod+KeyS+KeyK')]))
  check('快捷键工具：sanitizeShortcutOverrides 白名单过滤非法动作与非法 combo', JSON.stringify(sanitizeShortcutOverrides({ save: 'Alt+Mod+KeyQ', bogus: 'Mod+KeyX', seg1: 'KeyZ', seg2: 'Alt+Digit2', seg3: 'Shift+Digit3' })) === JSON.stringify({ save: 'Mod+Alt+KeyQ', seg2: 'Alt+Digit2' }), JSON.stringify(sanitizeShortcutOverrides({ save: 'Alt+Mod+KeyQ', bogus: 'Mod+KeyX', seg1: 'KeyZ', seg2: 'Alt+Digit2', seg3: 'Shift+Digit3' })))
  check('快捷键工具：动作表 13 项（含加粗 ⌥⌘B）、默认键唯一且都有标签', SHORTCUT_ACTION_DEFS.length === 13 && new Set(SHORTCUT_ACTION_DEFS.map(a => a.def)).size === 13 && SHORTCUT_ACTION_DEFS.every(a => a.id && a.label && a.def) && SHORTCUT_ACTION_DEFS.some(a => a.id === 'save' && a.def === 'Mod+KeyS') && SHORTCUT_ACTION_DEFS.some(a => a.id === 'focus' && a.def === 'Mod+Backslash') && SHORTCUT_ACTION_DEFS.some(a => a.id === 'bookSearch' && a.def === 'Mod+Alt+KeyF') && SHORTCUT_ACTION_DEFS.some(a => a.id === 'bold' && a.def === 'Mod+Alt+KeyB'))
  check('快捷键工具：步骤 ② 动作标签为「② 提纲」', SHORTCUT_ACTION_DEFS.find(a => a.id === 'seg2')?.label === '② 提纲')
  const _macFmt = /Mac/i.test(String((typeof navigator !== 'undefined' && navigator.platform) || ''))
  check('快捷键工具：formatShortcutCombo 生成可读写法（Mac 符号 / 其他平台 Ctrl+）', _macFmt ? (formatShortcutCombo('Mod+KeyS') === '⌘S' && formatShortcutCombo('Mod+Shift+KeyS') === '⇧⌘S' && formatShortcutCombo('Mod+Alt+KeyA') === '⌥⌘A' && formatShortcutCombo('Mod+Backslash') === '⌘\\') : (formatShortcutCombo('Mod+KeyS') === 'Ctrl+S' && formatShortcutCombo('Mod+Shift+KeyS') === 'Ctrl+Shift+S' && formatShortcutCombo('Mod+Alt+KeyA') === 'Ctrl+Alt+A' && formatShortcutCombo('Mod+Backslash') === 'Ctrl+\\'), formatShortcutCombo('Mod+KeyS'))
}

/* 7. 项目摘要与关键词提示词 / 解析 */
{
  const built = buildProjectMetaPrompt({ project: { name: '《鹿鼎记》英译研究', subtitle: '风格与声音', meta: {} }, corpus: '# 引言\n本文考察两个译本。', kind: 'both', constraints: { abstractMin: 150, abstractMax: 300, keywordsMin: 3, keywordsMax: 5, language: 'zh' } })
  check('提示词：含题名 / 字数与关键词个数约束 / 正文节选 / 只输出 JSON', built.system.includes('{"abstract":"…","keywords":["…","…"]}') && built.prompt.includes('《鹿鼎记》英译研究') && built.prompt.includes('150–300') && built.prompt.includes('3–5') && built.prompt.includes('本文考察两个译本'))
  const p1 = parseProjectMetaResult('```json\n{"abstract":"  - 摘要：本研究考察译本风格。  ","keywords":["翻译研究","《鹿鼎记》","翻译研究","语料库","风格","叙事","第四个多余"]}\n```', { kind: 'both', maxKeywords: 5, maxAbstract: 300 })
  check('解析：去围栏 / 去编号与「摘要：」前缀 / 关键词去重截断到 5 个', p1.abstract === '本研究考察译本风格。' && p1.keywords.length === 5 && p1.keywords[0] === '翻译研究' && new Set(p1.keywords).size === 5, p1)
  let threw = false
  try { parseProjectMetaResult('{"keywords":[]}', { kind: 'keywords' }) } catch { threw = true }
  check('解析：关键词为空时抛错', threw)
  const p2 = parseProjectMetaResult('{"abstract":"甲乙丙丁戊己庚辛壬癸甲乙丙丁戊己庚辛壬癸","keywords":[]}', { kind: 'abstract', maxAbstract: 10 })
  check('解析：只生成摘要时忽略关键词并按上限截断', p2.keywords.length === 0 && p2.abstract.length <= 80, p2)
  const enMeta = buildProjectMetaPrompt({ project: { name: '中文题名项目', language: 'en', meta: {} }, corpus: '中文章节正文节选', kind: 'both', constraints: { abstractMin: 150, abstractMax: 250, keywordsMin: 3, keywordsMax: 6, language: 'en' } })
  check('英文项目摘要提示词：按英文 words 约束并强制英文摘要/关键词（即使题名与正文含中文）',
    enMeta.system.includes('draft an abstract and keywords for an English project') && enMeta.prompt.includes('150–250 words（按英文单词数计，不是汉字数）') && enMeta.prompt.includes('不得输出中文摘要或中文关键词'))
  const enLongAbs = 'Academic English sentence about translation and narrative mediation. '.repeat(15)
  const enParsed = parseProjectMetaResult(JSON.stringify({ abstract: enLongAbs, keywords: ['translatorial voice and narrative focalization', 'domestication'] }), { kind: 'both', maxKeywords: 6, maxAbstract: 250 * 8, maxKeywordChars: 60 })
  check('英文摘要解析：不按中文 250 字符截断长摘要，英文多词关键词不被 24 字符截断',
    enParsed.abstract.length > 500 && enParsed.keywords[0] === 'translatorial voice and narrative focalization', { absLen: enParsed.abstract.length, kw: enParsed.keywords[0] })
}
/* 8. DOI 检查字段名（Zotero 投影是 DOI 大写） */
{
  const doiProf = normalizeStyleProfile({ genre: 'paper', citation: { requireDoi: true } })
  const baseRef = { key: 'k1', itemType: 'journalArticle', title: 'T', creators: [{ lastName: 'A', creatorType: 'author' }], publication: 'J', date: '2020' }
  const ch = [{ id: 'c1', title: 'C1', draft: '正文[[cite:k1]]', refKeys: ['k1'], children: [] }]
  const withDoi = runAcademicChecks({ project: { name: 'x' }, chapters: ch, notes: [], refs: [{ ...baseRef, DOI: '10.1/x' }], profile: doiProf })
  const noDoi = runAcademicChecks({ project: { name: 'x' }, chapters: ch, notes: [], refs: [baseRef], profile: doiProf })
  check('DOI 检查认 Zotero 的大写 DOI 字段，缺 DOI 才报', !withDoi.issues.some(i => i.ruleId === 'citation.ref.doi') && noDoi.issues.some(i => i.ruleId === 'citation.ref.doi'))
}

check('预设默认名识别：未改名预设与预览 profileName 返回预设 id，自定义名返回空串',
  styleProfileDefaultPresetId(normalizeStyleProfile({ basedOn: 'zh-journal-gb7714' })) === 'zh-journal-gb7714' &&
  styleProfileDefaultPresetId({ name: '英文学术论文（APA 7）' }) === 'en-journal-manuscript' &&
  styleProfileDefaultPresetId(normalizeStyleProfile({ basedOn: 'zh-journal-gb7714', name: '我的期刊格式' })) === '' &&
  styleProfileDefaultPresetId(null) === '')
console.log(`\n${passed} checks passed`)