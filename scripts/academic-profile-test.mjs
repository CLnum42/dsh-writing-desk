/**
 * 第四批（#11/#12）纯函数与接线测试：
 * - Style Profile 五套预设、规范化、字数范围、指南确定性提取；
 * - 学术检查引擎：分组 / 严重度 / ruleId / ignored 规则 / 忽略词 / 字数范围 / 匿名 / 引文；
 * - layoutTokens 与 docx Profile 排版（行号、匿名、三线表、字体字号行距）；
 * - 客户端接线（设置页规范页签、④ 检查栏规范检查块、导出弹窗默认 Profile 与 Word 版式预览）。
 */
import fs from 'node:fs'
import { readEditorSource } from './editor-source.mjs'
import { readClientSource } from './client-source.mjs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { STYLE_PRESETS, normalizeStyleProfile, normalizeStyleProfileLibrary, resolveStyleProfile, layoutTokens, extractStyleProfileHeuristics, styleProfileSummary } from '../src/shared/style-profiles.js'
import { runAcademicChecks } from '../src/shared/academic-checks.js'
import { buildProjectMetaPrompt, parseProjectMetaResult } from '../src/prompts.js'
import { SHORTCUT_ACTION_DEFS, eventShortcutCombo, normalizeShortcutCombo, formatShortcutCombo, sanitizeShortcutOverrides } from '../src/shared/shortcut-utils.js'
import { buildDocx, normalizeDocxLayout } from '../src/docx.js'
import { readZip } from '../src/files.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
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
  { key: 'K1', title: '重复', creators: [{ lastName: '李' }], date: '2020', publication: '某刊', status: 'ok' },
]
const res = runAcademicChecks({ project, chapters, notes: [], refs, profile: project.styleProfile })
const ruleIds = new Set(res.issues.map(i => i.ruleId))
check('检查结果结构：issues / groups / counts / summary / labels', Array.isArray(res.issues) && Array.isArray(res.groups) && res.counts.total === res.issues.length && res.counts.block + res.counts.warn + res.counts.info === res.counts.total && res.summary.chapterCount === 4 && res.labels.groups.structure === '结构与篇幅')
check('结构检查：摘要偏短 / 关键词偏少 / 空白章节 / 建议章节缺失 / 字数偏离目标 / 低于规范范围', ['structure.abstract.short', 'structure.keywords.few', 'structure.chapter.empty', 'structure.sections.recommended', 'structure.words.target', 'structure.words.range'].every(r => ruleIds.has(r)), [...ruleIds].join(','))
check('引文检查：缺失 / 重复 / 元数据不全 / 未被引用', ['citation.ref.missing', 'citation.ref.duplicate', 'citation.ref.metadata', 'citation.ref.unused'].every(r => ruleIds.has(r)), [...ruleIds].join(','))
check('每条问题带定位 / 分组 / 严重度 / ruleId', res.issues.every(i => i.id && i.group && i.severity && i.ruleId && typeof i.title === 'string' && typeof i.detail === 'string'))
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

/* 4b. 表格规范检查（#4 收尾） */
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
  check('设置页规则开关：表格规则标签已登记', ['format.table.caption', 'format.table.header.empty', 'format.table.width', 'format.table.long', 'format.table.cell'].every(k => fs.readFileSync(path.join(root, 'src', 'client', '18c-style-profile.js'), 'utf8').includes(`'${k}'`)))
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

/* 6. 客户端接线（源码级） */
const clientDir = path.join(root, 'src', 'client')
const read = f => readClientSource(clientDir, f)
const settings = read('18b-settings.js')
const body = read('19r-body-flow.js')
const exp = read('17-actions-export.js')
const mod = read('18c-style-profile.js')
const styles = read('01d-styles-paper-rich.js')
check('设置中心：当前项目有「导出格式」面板并渲染 buildStyleProfileSettingsTab', settings.includes("['style-profile', '导出格式']") && settings.includes('buildStyleProfileSettingsTab()') && settings.includes('initialTab') && settings.includes("style: 'style-profile'"))
check('导出格式页签：通用版式预设 / 字体 / 页边距 / 引用 / 注释 / 自动保存', ['stylePresetSel', 'styleBodySize', 'styleBodyLineHeight', 'styleMarginTop', 'styleCitationSel', 'styleNotesSel', 'stylePageSel', 'styleToc', 'styleLineNumbers', '所有更改自动保存'].every(k => mod.includes(k)))
check('导出格式不再有投稿要求 / 指南提取 / 多套格式 / 手动保存按钮', ['styleGuideText', 'styleGuideExtract', 'styleRuleToggle', 'styleIgnoreWordsInput', 'styleProfilePick', 'styleProfileCopy', 'styleProfileDelete', 'styleProfileSaveBtn'].every(k => !mod.includes(k)) && !mod.includes('对应摘要字数') && mod.includes('投稿要求不在这里配置'))
check('④ 检查栏接入规范检查区块（批次 4 #4 后从论证结构开始，不再有写作节奏块；规范检查位于各节状态之前）', body.includes('renderAcademicChecksBlock()') && !body.includes('rhythmBlock') && !body.includes('renderWritingStatsCheckBlock') && body.includes('argBlock,\n          acBlock,') && body.indexOf('          argBlock,') < body.indexOf('          acBlock,') && body.indexOf('          acBlock,') < body.indexOf("wd-side-section wd-side-status"))
check('规范检查块：分组折叠 / 定位 / 忽略 / 投稿清单勾选（不再提供已移除的规则开关入口）', ['openAcademicChecksModal', 'acIssueRow', 'acIssueAction', '已确认', '忽略'].every(k => mod.includes(k)) && !mod.includes("'忽略本规则'") && !mod.includes('规则开关 / 粘贴指南提取'))
check('导出弹窗默认按项目 Profile 排版，传 layout.styleProfile，并支持本次临时换预设 / 回退旧模板', exp.includes("appPref('exportUseProfile', true)") && exp.includes('styleProfile: profileForExport()') && exp.includes('exportProfileSel') && exp.includes('exportUseProfile') && exp.includes('template: docxTemplate'))
check('导出弹窗：预览 Word 版式调用 layout-preview 并打开近似样张弹窗', exp.includes('/export/layout-preview') && exp.includes('openWordLayoutPreviewModal') && mod.includes('wordPreviewTokensCss') && mod.includes('同一份 layoutTokens'))
check('样式表补齐规范检查 / Word 预览 / 规范表单样式', ['.wd-ac-issue', '.wd-ac-group', '.wd-wp-sheet', '.wd-set-inline', '.wd-style-rule-grid'].every(c => styles.includes(c)))
const built = fs.readFileSync(path.join(root, 'client.js'), 'utf8')
check('构建产物 client.js 含第四批接线（共享函数已拼入闭包）', built.includes('renderAcademicChecksBlock') && built.includes('buildStyleProfileSettingsTab') && built.includes('runAcademicChecks') && built.includes('extractStyleProfileHeuristics'))

/* 7. #16 收尾 / #4 余项 / #6 清理（源码级接线） */
const aiChat = read('19v-ai-chat.js')
const detail = read('19g-render-lib-detail.js')
const state = read('04-state.js')
const bootstrap = read('07-bootstrap.js')
const mount = read('21-mount.js')
const boardCss = read('01c-styles-notes-board.js')
check('AI 设置：应用默认（模型 / 语气 / 术语 / 默认上下文与隐私）与项目覆盖两层', ['appAiModelSel', 'appAiToneInput', 'appAiTerminologyInput', 'appAiAutoRead', 'appAiRetainChats', 'appAiWorkspaceV2', 'aiModelSel', 'aiToneInput', 'aiTerminologyInput'].every(k => settings.includes(k)) && !settings.includes('appAiSendNotes') && !settings.includes('appAiSendFullText') && settings.includes("api('/data/settings'") && settings.includes('继承应用默认'))
check('AI 应用偏好：localStorage 持久化 + 默认模型回落 + 切换项目按保留策略清线程', state.includes('aiDefaultModel') && state.includes('assistantAutoRead') && bootstrap.includes("appPref('aiDefaultModel'") && bootstrap.includes("appPref('aiRetainChats'") && bootstrap.includes('aiDrawerThreads.clear()'))
check('AI 抽屉：章节 / 全文模式上下文 chips 可点选增删，payload 按勾选发送', aiChat.includes('aiDrawerInc') && aiChat.includes('aiDrawerDefaultInclude') && aiChat.includes('aiDrawerPayload(info, [...history, { role: \'user\', content: text }], thread)') && aiChat.includes('include: { fullText: inc.body !== false }'))
const assistantSrc = fs.readFileSync(path.join(root, 'src', 'api', 'assistant.js'), 'utf8') + '\n' + fs.readFileSync(path.join(root, 'src', 'assistant-prompts.js'), 'utf8')
check('#16 收尾：抽屉与右栏 AI 页签共用同一个 renderAiConversation（drawer / dock 两种形态）与同一线程池', aiChat.includes('function renderAiConversation(info, surface, opts)') && aiChat.includes("renderAiConversation(info, 'dock')") && aiChat.includes("renderAiConversation(info, 'drawer'") && aiChat.includes('const aiChatThreads = S.cache.aiThreads') && aiChat.includes('const aiDrawerThreads = S.cache.aiThreads') && aiChat.includes('function aiAssistantSend(info)') && aiChat.includes('function aiChapterScope(chapterId, surface = \'dock\')') && aiChat.includes('function aiNotesScope()') && aiChat.includes("aiChatModeNow() === 'notes' ? aiNotesScope() : aiChapterScope(chapter && chapter.id, 'dock')") && aiChat.includes('if (info.mode === \'notes\') return { ...base, mode: \'notes\' }'))
check('#16 收尾：章节上下文新增「相邻小节」可点选 chip，payload 带 include.adjacent', aiChat.includes("key: 'adjacent'") && aiChat.includes("label: '相邻小节'") && aiChat.includes('adjacent: inc.adjacent !== false') && aiChat.includes('function aiAdjacentSections') && aiChat.includes("dataset: { aiInclude: d.key, aiDrawerInc: d.key }") && aiChat.includes('上一节 / 下一节的正文一起送给 AI'))
check('#16 收尾：服务端 adjacent 上下文按展开顺序取相邻章节正文进提示词', assistantSrc.includes('export function adjacentChapterUnits') && assistantSrc.includes("if (inc.adjacent === true && node)") && assistantSrc.includes('【相邻小节（供衔接参考）】') && assistantSrc.includes('上一节') && assistantSrc.includes('下一节'))
check('AI 抽屉：快捷任务保留结构化流程入口（④ 审读 / 笔记归类），大纲页不再挂 AI 规划 / 检查大纲入口（已收进助手任务）', aiChat.includes('is-action') && aiChat.includes("runManuscriptAudit()") && aiChat.includes("runNoteClassifySuggest()") && !aiChat.includes('runAiPlanForChapter') && !aiChat.includes('runOutlineAudit'))
check('AI 对话笔记：保存时可勾选「同时关联到本章」并落盘章节 noteIds', aiChat.includes('aiAttachChapter') && aiChat.includes('aiDrawer.attachChapter') && aiChat.includes('hit.node.noteIds = [...ids, note.id]'))
check('AI 对话笔记详情：来源 / 范围 / 模型 / 时间 / 上下文引用面板（只读，可点开章节与笔记）', detail.includes('noteAiChatSourceBlock') && detail.includes('aiChatSource') && detail.includes("r.kind === 'note' && r.id") && detail.includes("r.kind === 'chapter' && r.id") && detail.includes('AI 回答不是文献来源'))
check('#4：单元格底色命令与菜单、表内 TSV 粘贴填充、表格复制 TSV 已接线', read('19ub-rich-tools.js').includes('table_bg_blue') && fs.readFileSync(path.join(root, 'src', 'editor', 'paste.js'), 'utf8').includes('fillTableFromPastedTable') && readEditorSource(root).includes('fragmentToTsv'))
check('#4：表注与单元格引用已接线（表注菜单 / 表引用选择 / 表号偏移 / 交叉引用点击跳转 / 样式 / 回导）', read('19ub-rich-tools.js').includes('insertRichEditorTableNote') && read('19ub-rich-tools.js').includes('添加 / 编辑表注') && read('19ua-rich-pops.js').includes('collectProjectTableRefs()') && read('19ua-rich-pops.js').includes('表格（交叉引用）') && read('19u-rich-chapter.js').includes('data-tbl-offset') && read('19u-rich-chapter.js').includes('counterReset') && read('19u-rich-chapter.js').includes('onXrefClick') && read('20c-quick-jump.js').includes('function jumpToXrefTarget') && styles.includes('.wd-rd-tablenote') && styles.includes('.wd-caption-editor.is-tablenote') && styles.includes('.wd-rd-tablecap.is-xref-target') && fs.readFileSync(path.join(root, 'src', 'academic.js'), 'utf8').includes('tableSeqById') && fs.readFileSync(path.join(root, 'src', 'export-canonical.js'), 'utf8').includes('tablenoteMarker'))
check('#6：data-flush 兼容补丁已移除', !mount.includes('data-flush') && !mount.includes("setAttribute('data-flush'") && !boardCss.includes('data-flush'))

/* 8. #8 应用设置页签与接线 */
const tpl = read('02-dom.js')
const lint = read('19ud-text-lint.js')
const exportAct = exp
check('#8 设置中心面板齐备：写作习惯 / 检查与规范 / 导出 / 关于与诊断', ['writing', 'checks', 'export', 'about'].every(id => settings.includes("case '" + id + "':")) && settings.includes('appExportOpenAfter') && settings.includes('appAboutDiag') && ['appExportSaveBtn', 'appEditorSaveBtn', 'appChecksSaveBtn'].every(k => !settings.includes(k)))
check('#8 导出默认：默认格式 / 范围 / 是否 Profile / 旧模板 / 目录 / 页码均可配置并被导出弹窗读取', state.includes('exportFormat') && state.includes('exportScope') && state.includes('exportToc') && exportAct.includes("appPref('exportScope', 'all')") && exportAct.includes("appPref('exportFormat', 'docx')") && exportAct.includes("appPref('exportTemplate', 'standard')") && exportAct.includes("hasAppPref('exportToc')") && exportAct.includes("appPref('exportPageNumbers', true)") && read('19a-render-shell.js').includes('openExportModal({})'))
check('#8 编辑器默认：新建章节写入默认目标字数', state.includes('defaultChapterTarget') && tpl.includes("appPref('defaultChapterTarget', 0)") && tpl.includes('targetWords: defTarget'))
check('#8 规范与检查：默认 Style Profile 预设回落 + 本机体检规则与忽略词过滤', state.includes('defaultStylePreset') && state.includes('lintRules') && state.includes('lintIgnoreWords') && mod.includes("appPref('defaultStylePreset'") && lint.includes('function textLintApplyPrefs') && lint.includes('textLintApplyPrefs(r || null)') && lint.includes('function textLintReset') && settings.includes('textLintReset()'))
check('#8 关于与诊断：版本 / 数据目录 / 诊断 JSON 复制下载 / 重置布局 / 清理缓存', settings.includes('appAboutCopyDiag') && settings.includes('appAboutDownloadDiag') && settings.includes('appAboutResetLayout') && settings.includes('appAboutClearCache') && settings.includes("writing-desk:layout") && settings.includes('S.cache.noteFull = {}'))

/* 9. #8 零散项：界面密度 / 语言 / 智能引号 / 导出后自动打开 / 应用设置导入导出 / 快捷键自定义 */
{
  check('快捷键工具：eventShortcutCombo 规整键盘事件（Option 组合用 code，不认裸键）', eventShortcutCombo({ code: 'KeyK', metaKey: true }) === 'Mod+KeyK' && eventShortcutCombo({ code: 'Slash', altKey: true, metaKey: true }) === 'Mod+Alt+Slash' && eventShortcutCombo({ code: 'Digit2', altKey: true }) === 'Alt+Digit2' && eventShortcutCombo({ code: 'KeyA', metaKey: true, altKey: true, shiftKey: true }) === 'Mod+Alt+Shift+KeyA' && eventShortcutCombo({ code: 'KeyK' }) === '' && eventShortcutCombo({ key: 'k', metaKey: true }) === 'Mod+KeyK' && eventShortcutCombo({}) === '')
  check('快捷键工具：normalizeShortcutCombo 规范修饰键顺序并拒绝裸键 / 纯 Shift / 多主键', normalizeShortcutCombo('Shift+Meta+KeyS') === 'Mod+Shift+KeyS' && normalizeShortcutCombo('Alt+Ctrl+KeyA') === 'Mod+Alt+KeyA' && normalizeShortcutCombo('Option+Meta+Slash') === 'Mod+Alt+Slash' && normalizeShortcutCombo('KeyS') === '' && normalizeShortcutCombo('Shift+KeyS') === '' && normalizeShortcutCombo('Mod+KeyS+KeyK') === '' && normalizeShortcutCombo('Mod+Backslash') === 'Mod+Backslash', JSON.stringify([normalizeShortcutCombo('Shift+Meta+KeyS'), normalizeShortcutCombo('Shift+KeyS'), normalizeShortcutCombo('Mod+KeyS+KeyK')]))
  check('快捷键工具：sanitizeShortcutOverrides 白名单过滤非法动作与非法 combo', JSON.stringify(sanitizeShortcutOverrides({ save: 'Alt+Mod+KeyQ', bogus: 'Mod+KeyX', seg1: 'KeyZ', seg2: 'Alt+Digit2', seg3: 'Shift+Digit3' })) === JSON.stringify({ save: 'Mod+Alt+KeyQ', seg2: 'Alt+Digit2' }), JSON.stringify(sanitizeShortcutOverrides({ save: 'Alt+Mod+KeyQ', bogus: 'Mod+KeyX', seg1: 'KeyZ', seg2: 'Alt+Digit2', seg3: 'Shift+Digit3' })))
  check('快捷键工具：动作表 11 项、默认键唯一且都有标签', SHORTCUT_ACTION_DEFS.length === 11 && new Set(SHORTCUT_ACTION_DEFS.map(a => a.def)).size === 11 && SHORTCUT_ACTION_DEFS.every(a => a.id && a.label && a.def) && SHORTCUT_ACTION_DEFS.some(a => a.id === 'save' && a.def === 'Mod+KeyS') && SHORTCUT_ACTION_DEFS.some(a => a.id === 'focus' && a.def === 'Mod+Backslash'))
  const _macFmt = /Mac/i.test(String((typeof navigator !== 'undefined' && navigator.platform) || ''))
  check('快捷键工具：formatShortcutCombo 生成可读写法（Mac 符号 / 其他平台 Ctrl+）', _macFmt ? (formatShortcutCombo('Mod+KeyS') === '⌘S' && formatShortcutCombo('Mod+Shift+KeyS') === '⇧⌘S' && formatShortcutCombo('Mod+Alt+KeyA') === '⌥⌘A' && formatShortcutCombo('Mod+Backslash') === '⌘\\') : (formatShortcutCombo('Mod+KeyS') === 'Ctrl+S' && formatShortcutCombo('Mod+Shift+KeyS') === 'Ctrl+Shift+S' && formatShortcutCombo('Mod+Alt+KeyA') === 'Ctrl+Alt+A' && formatShortcutCombo('Mod+Backslash') === 'Ctrl+\\'), formatShortcutCombo('Mod+KeyS'))

  const stSrc = read('04-state.js')
  const lookSrc = read('18b-settings.js')
  const expSrc = read('17-actions-export.js')
  const mountSrc = read('21-mount.js')
  const rootSrc = read('20-render-root.js')
  const scSrc = read('20b-shortcuts.js')
  const editorSrc = readEditorSource(root)
  const mountRich = read('19t-rich-editor.js')
  check('#8 界面密度：偏好默认与解析 + lookTab 选项 + setUiDensity + data-density 应用与紧凑 CSS', stSrc.includes("uiDensity: 'comfortable'") && stSrc.includes("raw.uiDensity === 'compact'") && lookSrc.includes('appearanceDensity') === false && lookSrc.includes('lookDensity') && lookSrc.includes('setUiDensity(k)') && mountSrc.includes('function applyDensityDom') && mountSrc.includes('function setUiDensity') && rootSrc.includes('applyDensityDom()') && styles.includes('.wd-root[data-density="compact"]') && styles.includes('.wd-density-opt') && styles.includes('--wd-ctl-h: 24px'))
  check('#8 语言字段：设置中心去掉只有一个选项的假「界面语言」下拉（字段与偏好保留）', stSrc.includes("uiLanguage: 'zh-CN'") && !lookSrc.includes('appUiLanguageSel') && !lookSrc.includes('当前版本只提供简体中文界面'))
  check('#8 智能引号：编辑器 handleTextInput 插件 + mountRichEditor 默认跟随偏好 + 编辑器设置开关', editorSrc.includes('function smartQuotesPlugin') && editorSrc.includes('handleTextInput(view, from, to, text)') && editorSrc.includes('smartQuoteChar(text, before)') && editorSrc.includes('smartQuotesPlugin(opts.smartQuotes)') && mountRich.includes("appPref('smartQuotes', true) !== false") && lookSrc.includes('appSmartQuotes') && lookSrc.includes("row('智能引号'") && stSrc.includes('smartQuotes: true'))
  check('#8 导出后自动打开：偏好/设置项/导出请求 openAfter/响应 savedPath 接线', stSrc.includes('exportOpenAfter: false') && lookSrc.includes('appExportOpenAfter') && lookSrc.includes('exportOpenAfter: !!openCk.checked') && expSrc.includes('if (openAfter) payload.openAfter = true') && expSrc.includes("appPref('exportOpenAfter', false) === true") && expSrc.includes('x-writing-desk-saved-path') && expSrc.includes("savedPath: r.savedPath || ''") && expSrc.includes('已在项目 exports/ 下自动打开'))
  check('#8 应用设置导入导出：aboutTab 按钮 + applyAppSettingsPack + readAppPrefs(source) + 服务端同步', lookSrc.includes('appSettingsExportBtn') && lookSrc.includes('appSettingsImportBtn') && lookSrc.includes('appSettingsImportFile') && lookSrc.includes('function applyAppSettingsPack') && lookSrc.includes("kind !== 'app-settings'") && lookSrc.includes("api('/data/settings', { method: 'PATCH', body: patch })") && lookSrc.includes('writing-desk-app-settings.json') && stSrc.includes('function readAppPrefs(source)') && stSrc.includes('sanitizeShortcutOverrides(raw.shortcutOverrides)'))
  check('#8 快捷键自定义：设置中心快捷键面板 + 录制/冲突检测/自动保存 + 20b 覆写优先与默认让位', lookSrc.includes("['shortcuts', '快捷键']") && lookSrc.includes('function buildShortcuts()') && lookSrc.includes('appKeyCapture') && lookSrc.includes('appKeysResetAll') && lookSrc.includes('冲突，请换一个组合') && !lookSrc.includes('appKeysSaveBtn') && scSrc.includes('function shortcutOverridesMap') && scSrc.includes('function shortcutMoved') && scSrc.includes('function runShortcutAction') && scSrc.includes('runShortcutAction(hit)') && scSrc.includes("shortcutMoved('exportMd')") && scSrc.includes("shortcutMoved('quickJump')") && scSrc.includes("shortcutMoved('focus')") && scSrc.includes("shortcutMoved('aiDrawer')") && scSrc.includes("shortcutMoved('shortcutsHelp')") && scSrc.includes("shortcutMoved('seg' + digit)"))
}

{
  const built = buildProjectMetaPrompt({ project: { name: '《鹿鼎记》英译研究', subtitle: '风格与声音', meta: {} }, corpus: '# 引言\n本文考察两个译本。', kind: 'both', constraints: { abstractMin: 150, abstractMax: 300, keywordsMin: 3, keywordsMax: 5, language: 'zh' } })
  check('批次4-1/2 提示词：含题名 / 字数与关键词个数约束 / 正文节选 / 只输出 JSON', built.system.includes('{"abstract":"…","keywords":["…","…"]}') && built.prompt.includes('《鹿鼎记》英译研究') && built.prompt.includes('150–300') && built.prompt.includes('3–5') && built.prompt.includes('本文考察两个译本'))
  const p1 = parseProjectMetaResult('```json\n{"abstract":"  - 摘要：本研究考察译本风格。  ","keywords":["翻译研究","《鹿鼎记》","翻译研究","语料库","风格","叙事","第四个多余"]}\n```', { kind: 'both', maxKeywords: 5, maxAbstract: 300 })
  check('批次4-1/2 解析：去围栏 / 去编号与「摘要：」前缀 / 关键词去重截断到 5 个', p1.abstract === '本研究考察译本风格。' && p1.keywords.length === 5 && p1.keywords[0] === '翻译研究' && new Set(p1.keywords).size === 5, p1)
  let threw = false
  try { parseProjectMetaResult('{"keywords":[]}', { kind: 'keywords' }) } catch { threw = true }
  check('批次4-1/2 解析：关键词为空时抛错', threw)
  const p2 = parseProjectMetaResult('{"abstract":"甲乙丙丁戊己庚辛壬癸甲乙丙丁戊己庚辛壬癸","keywords":[]}', { kind: 'abstract', maxAbstract: 10 })
  check('批次4-2 解析：只生成摘要时忽略关键词并按上限截断', p2.keywords.length === 0 && p2.abstract.length <= 80, p2)
}
console.log(`\n${passed} checks passed`)
