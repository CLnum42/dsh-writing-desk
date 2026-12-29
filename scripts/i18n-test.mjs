#!/usr/bin/env node
/* 批次 6：多语言运行时 / 英文词典 / 词条提取脚本测试 */
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import {
  I18N_LOCALES, normalizeLocale, setLocale, getLocale, isEnglish,
  registerLocaleDict, registerLocalePatterns, registerLocaleMessages, t, tn, translateText, interpolate,
  consumeI18nMissing, i18nMissingKeys,
} from '../src/shared/i18n.js'
import { I18N_EN } from '../src/shared/i18n-en.js'
import { I18N_EN_PATTERNS } from '../src/shared/i18n-en-patterns.js'
import { localizeServerErrorMessage, localizeServerErrorPayload, localizeSseErrorFrame, requestLocaleFromHeaders } from '../src/server-error-i18n.js'
import { SERVER_ERROR_MESSAGES } from '../src/server-error-messages.js'
import { ZH_REVIEW_MESSAGES } from '../src/locales/zh-review.js'
import { EN_REVIEW_MESSAGES } from '../src/locales/en-review.js'
import { ZH_EXPORT_MESSAGES } from '../src/locales/zh-export.js'
import { EN_EXPORT_MESSAGES } from '../src/locales/en-export.js'
import { ZH_VERSION_MESSAGES } from '../src/locales/zh-version.js'
import { EN_VERSION_MESSAGES } from '../src/locales/en-version.js'
import { ZH_AI_MESSAGES } from '../src/locales/zh-ai.js'
import { EN_AI_MESSAGES } from '../src/locales/en-ai.js'
import { ZH_AIW_MESSAGES } from '../src/locales/zh-aiw.js'
import { EN_AIW_MESSAGES } from '../src/locales/en-aiw.js'
import { ZH_AWSP_MESSAGES } from '../src/locales/zh-awsp.js'
import { EN_AWSP_MESSAGES } from '../src/locales/en-awsp.js'
import { ZH_AICHAT_MESSAGES } from '../src/locales/zh-aichat.js'
import { ZH_HOME_MESSAGES } from '../src/locales/zh-home.js'
import { EN_HOME_MESSAGES } from '../src/locales/en-home.js'
import { ZH_LIB_LIBRARY_MESSAGES } from '../src/locales/zh-lib-library.js'
import { EN_LIB_LIBRARY_MESSAGES } from '../src/locales/en-lib-library.js'
import { EN_AICHAT_MESSAGES } from '../src/locales/en-aichat.js'
import { AI_CHAT_QUICK_PROMPTS, ASSISTANT_DEFAULT_SESSION_TITLE, buildAssistantReviewReportArtifactTitle, buildAssistantSectionPlanArtifactTitle, buildAssistantDrawerNoteTitle, formatAssistantAnswerNoteContent, buildAssistantChatRevisionInstruction } from '../src/shared/assistant-prompts.js'
import { AIW_NO_CITE_INSTRUCTION, writingAiAction } from '../src/shared/writing-ai-actions.js'
import { buildSectionAuditRevisionInstruction } from '../src/shared/ai-revision-prompts.js'
import { ZH_SETTINGS_MESSAGES } from '../src/locales/zh-settings.js'
import { EN_SETTINGS_MESSAGES } from '../src/locales/en-settings.js'
import { readClientSource, logicalClientName } from './client-source.mjs'

const dir = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(dir, '..')
let fails = 0, total = 0
function check(name, cond, detail) {
  total++
  if (cond) { console.log('ok   ' + name); return }
  fails++
  console.error('FAIL ' + name + (detail !== undefined ? '\n     got: ' + JSON.stringify(detail) : ''))
}

registerLocaleDict('en', I18N_EN)
registerLocalePatterns('en', I18N_EN_PATTERNS)
registerLocaleMessages('zh-CN', { ...ZH_HOME_MESSAGES, ...ZH_LIB_LIBRARY_MESSAGES, ...ZH_REVIEW_MESSAGES, ...ZH_EXPORT_MESSAGES, ...ZH_VERSION_MESSAGES, ...ZH_SETTINGS_MESSAGES, ...ZH_AI_MESSAGES, ...ZH_AIW_MESSAGES, ...ZH_AWSP_MESSAGES, ...ZH_AICHAT_MESSAGES })
registerLocaleMessages('en', { ...EN_HOME_MESSAGES, ...EN_LIB_LIBRARY_MESSAGES, ...EN_REVIEW_MESSAGES, ...EN_EXPORT_MESSAGES, ...EN_VERSION_MESSAGES, ...EN_SETTINGS_MESSAGES, ...EN_AI_MESSAGES, ...EN_AIW_MESSAGES, ...EN_AWSP_MESSAGES, ...EN_AICHAT_MESSAGES })

check('语言列表含 zh-CN / en，normalizeLocale 容错', I18N_LOCALES.length === 2 && I18N_LOCALES[0].id === 'zh-CN' && I18N_LOCALES[1].id === 'en' &&
  normalizeLocale('en') === 'en' && normalizeLocale('en-US') === 'en' && normalizeLocale('EN') === 'en' && normalizeLocale('') === 'zh-CN' && normalizeLocale('fr') === 'zh-CN')

// 中文模式：原样返回，插值仍生效
setLocale('zh-CN')
consumeI18nMissing()
check('中文模式：t() 原样返回中文 key，缺词表为空（不把中文记成缺词）',
  getLocale() === 'zh-CN' && !isEnglish() && t('设置') === '设置' && t('{n} 个进行中', { n: 3 }) === '3 个进行中' && i18nMissingKeys().length === 0,
  [t('设置'), t('{n} 个进行中', { n: 3 }), i18nMissingKeys()])
check('中文模式：translateText / tn 不改变中文', translateText('写作记录') === '写作记录' && tn('x', 1) === 'x')

// 英文模式
setLocale('en')
consumeI18nMissing()
check('英文模式：setLocale/getLocale/isEnglish', isEnglish() && getLocale() === 'en')
check('英文模式：t() 查词典 + {name} 插值',
  t('设置') === 'Settings' && t('素材') === 'Materials' && t('章节') === 'Sections' && t('全稿') === 'Manuscript' &&
  t('{n} 个进行中', { n: 7 }) === '7 active' && t('已归档 · {n}', { n: 2 }) === 'Archived · 2' &&
  t('近一年写下 {added} 字 · 活跃 {days} 天', { added: '1,234', days: 5 }) === '1,234 words written this year · 5 active days',
  [t('设置'), t('{n} 个进行中', { n: 7 })])
check('英文模式：词典键无空译文 / 均为非空字符串',
  Object.values(I18N_EN).every(v => typeof v === 'string' && v.trim().length > 0) && Object.keys(I18N_EN).length > 1500,
  Object.keys(I18N_EN).length)
check('interpolate：占位符缺失时保留原样', interpolate('a {x} {y}', { x: 1 }) === 'a 1 {y}')

// 缺词回退 + 记录
consumeI18nMissing()
const fb = t('这是一个未翻译的新词', { n: 1 }, 'test-ctx')
const miss = consumeI18nMissing()
check('英文缺词：回退中文原文并记录到缺词表（带 ctx），消费后清空',
  fb === '这是一个未翻译的新词' && miss.length === 1 && miss[0] === 'test-ctx:这是一个未翻译的新词' && consumeI18nMissing().length === 0,
  { fb, miss })
consumeI18nMissing()
check('英文缺词：英文 / 已有 key（含插值）不记录缺词', t('Settings') === 'Settings' && t('已归档 · {n}', { n: 1 }) === 'Archived · 1' && i18nMissingKeys().length === 0, i18nMissingKeys())

// 动态文案（展示层翻译）
check('translateText：精确词典命中并保留首尾空白', translateText('  写作记录  ') === '  Writing log  ' && translateText('已经写了一段。') === '已经写了一段。')
check('translateText：动态规则命中（计数 / 字数 / 引用）',
  translateText('3 个进行中') === '3 active' && translateText('2 个已归档') === '2 archived' &&
  translateText('文献 25') === 'References 25' && translateText('12 章 · 3,703 字 · 25 文献') === '12 chapters · 3,703 words · 25 文献' &&
  translateText('今日 +45 字 · 连续 3 天') === 'Today +45 words · 3-day streak' &&
  translateText('近一年写下 1,234 字 · 活跃 5 天') === '1,234 words written this year · 5 active days' &&
  translateText('已归档 · 2') === 'Archived · 2' && translateText('写下 420 字') === 'Wrote 420 words',
  [translateText('近一年写下 1,234 字 · 活跃 5 天'), translateText('今日 +45 字 · 连续 3 天')])
check('translateText：未命中保持原样（不误伤用户内容）', translateText('自己的章节标题') === '自己的章节标题' && translateText('Hello world') === 'Hello world')

// 复数辅助（tn）
registerLocaleDict('en', { '{n} 项_one': '{n} item', '{n} 项_other': '{n} items' })
check('tn：英文按单复数选词，中文回退 base key 并插值',
  tn('{n} 项', 1) === '1 item' && tn('{n} 项', 3) === '3 items' && (() => { setLocale('zh-CN'); const r = tn('{n} 项', 5); setLocale('en'); return r === '5 项' })())

setLocale('zh-CN')

// 词条提取脚本：幂等 + 无缺失
const r1 = spawnSync(process.execPath, [path.join(root, 'scripts/i18n-extract.mjs'), '--check'], { encoding: 'utf8' })
const r2 = spawnSync(process.execPath, [path.join(root, 'scripts/i18n-extract.mjs'), '--check'], { encoding: 'utf8' })
check('i18n-extract：可执行且两次输出逐字一致（幂等）', r1.status === 0 && r2.status === 0 && r1.stdout === r2.stdout, { status: r1.status, out: (r1.stdout || r1.stderr || '').slice(0, 300) })
const rj = spawnSync(process.execPath, [path.join(root, 'scripts/i18n-extract.mjs'), '--json'], { encoding: 'utf8' })
let j = null; try { j = JSON.parse(rj.stdout) } catch { /* ignore */ }
check('i18n-extract --json：显式 key 全有英文译文（missing=[]）且中文原文旧 tr 已清零（used=0）',
  !!j && Array.isArray(j.missing) && j.missing.length === 0 && j.used === 0 && j.translated > 400,
  j)

// 客户端接线源码断言
const clientDir = path.join(root, 'src/client')
const src19a = readClientSource(clientDir, '19a-render-shell.js')
const srcState = readClientSource(clientDir, '04-state.js')
const src18b = readClientSource(clientDir, '18b-settings.js')
const srcMount = fs.readFileSync(path.join(root, 'src/client/21-mount.js'), 'utf8')
const srcDom = fs.readFileSync(path.join(root, 'src/client/02b-i18n-dom.js'), 'utf8')
const srcRoot = fs.readFileSync(path.join(root, 'src/client/20-render-root.js'), 'utf8')
check('偏好：uiLanguage 白名单允许 auto / zh-CN / en，非法值回 auto', srcState.includes("out.uiLanguage = raw.uiLanguage === 'en' ? 'en' : raw.uiLanguage === 'zh-CN' ? 'zh-CN' : 'auto'") && srcState.includes("uiLanguage: 'auto'"))
check('挂载：启动时经 setUiLanguage 按偏好恢复语言（auto 跟随宿主，persist:false 不改写偏好）；根节点 / 弹窗 / 菜单不再调用 applyI18nDom 兜底',
  srcMount.includes("setUiLanguage(appPref('uiLanguage', 'auto'), { persist: false })") &&
  !srcRoot.includes('applyI18nDom(') && !src19a.includes('applyI18nDom(') &&
  !fs.readFileSync(path.join(root, 'src/client/05-modal.js'), 'utf8').includes('applyI18nDom('))
check('语言切换：setUiLanguage 解析 auto/覆盖 → 保存偏好（可选）→ setLocale(eff) → 重写 html lang / data-wd-lang → applyAppearance → 同步宿主词典',
  src19a.includes('function setUiLanguage(lang, { persist = true, skipHostSync = false } = {})') && src19a.includes('const eff = resolveEffectiveLocale(pref, browserFallbackLocale())') &&
  src19a.includes('setLocale(eff)') && src19a.includes('applyLocaleDom()') && src19a.includes('applyAppearance()') && src19a.includes('syncHostLocaleDictionaries()') &&
  src19a.includes("app.dataset.wdLang = loc") && src19a.includes("document.documentElement.lang = loc === 'en' ? 'en' : 'zh-CN'"))
check('设置 → 外观 第一行：界面语言三档选择（auto / zh-CN / en），切换后重绘并重开外观面板',
  src18b.includes("row(tr('settings.language'), '', langSel, 'appearance.language')") && src18b.includes("dataset: { appLanguageSel: '1' }") &&
  src18b.includes("openSettingsPanel('appearance', { focusRow: 'appearance.language' })") &&
  src18b.indexOf("row(tr('settings.language')") < src18b.indexOf("settings.paper") &&
  src18b.includes("'appearance.language': 'uiLanguage'"))
check('DOM 展示层翻译：跳过 input/textarea/可编辑正文/代码块/日历格，避免误翻用户内容',
  srcDom.includes("SKIP_TAGS") && srcDom.includes("contenteditable") && srcDom.includes('ProseMirror') && srcDom.includes('wd-wc-grid') && srcDom.includes('wd-no-i18n'))


// 批次 7：全量覆盖 + 英文排版 + 覆盖率门禁
setLocale('en')
const rc = spawnSync(process.execPath, [path.join(root, 'scripts/i18n-coverage.mjs'), '--json'], { encoding: 'utf8' })
let cov = null; try { cov = JSON.parse(rc.stdout) } catch { /* ignore */ }
const covAgg = new Map()
if (cov) {
  for (const r of cov.rows) {
    const key = logicalClientName(r.file, clientDir)
    const prev = covAgg.get(key) || { file: key, total: 0, covered: 0 }
    prev.total += r.total; prev.covered += r.covered
    covAgg.set(key, prev)
  }
  for (const v of covAgg.values()) v.pct = v.total ? Math.round(v.covered * 100 / v.total) : 100
}
const covMap = cov ? Object.fromEntries([...covAgg.values()].map(r => [r.file, r])) : {}
const coreGate = {
  '19e-render-library.js': 100, '19d-render-materials.js': 100, '19g-render-lib-detail.js': 100,
  '19ze-library-chats.js': 100, '11b-import-panel.js': 100, '19n-organize-board.js': 100,
  '19na-board-plan-rich.js': 100, '19c-render-editor.js': 100, '19r-body-flow.js': 100,
  '17-actions-export.js': 100, '19v-ai-chat.js': 100, '19a-render-shell.js': 100,
  '19s-workflow-nav.js': 100, '20b-shortcuts.js': 100,
}
const covMiss = Object.entries(coreGate).filter(([f, min]) => !covMap[f] || covMap[f].pct < min)
check('批次 7 覆盖率门禁：核心流程文件英文覆盖率达阈值（素材/大纲/章节/全稿/对话/壳层）',
  !!cov && cov.missingTotal === 0 && covMiss.length === 0 && covMap['19z-ai-workspace.js'] && covMap['19z-ai-workspace.js'].pct >= 100 &&
  cov.rows.every(r => r.covered === r.total),
  { covMiss: covMiss.map(([f, min]) => [f, covMap[f] && covMap[f].pct, min]), missingTotal: cov && cov.missingTotal })
check('第二步：占位符词典可作为动态文本兜底（未显式 tr 的注释 / 标题 / 状态条）',
  translateText('注释 3 的内容，双击编辑') === 'Note 3 content; double-click to edit' &&
  translateText('AI 生成初稿中：绪论') === 'Draft generation: 绪论' &&
  translateText('已用于 4 节') === 'Used in 4 sections',
  [translateText('注释 3 的内容，双击编辑'), translateText('AI 生成初稿中：绪论')])
check('第三步：英文单复数收口（1 section / 1 note / 1 annotation）',
  t('{n} 节', { n: 1 }) === '1 section' && t('{n} 节', { n: 2 }) === '2 sections' &&
  t('已用于 {n} 节', { n: 1 }) === 'Used in 1 section' &&
  translateText('1 条笔记') === '1 note' && translateText('1 条批注') === '1 annotation' &&
  translateText('1 个来源') === '1 source' &&
  translateText('⚠ 1 处引用问题：结论') === '⚠ 1 citation issue: 结论' &&
  t('{done}/{total} 节', { done: 1, total: 9 }) === '1/9 sections',
  [t('{n} 节', { n: 1 }), translateText('1 条笔记'), translateText('⚠ 1 处引用问题：结论')])
check('第三步：英文日期 / 相对日期规则', 
  translateText('2026 年 12 月 28 日') === 'Dec 28, 2026' &&
  translateText('12 月 28 日') === 'Dec 28' && translateText('12 月') === 'Dec' &&
  translateText('今天 09:01') === 'Today 09:01' && translateText('昨天 23:59') === 'Yesterday 23:59',
  [translateText('2026 年 12 月 28 日'), translateText('12 月'), translateText('今天 09:01')])
check('确认补漏：范围提示与大纲 aria 层级名翻译（All (18) / Current chapter outline plan）',
  t('节') === 'section' && t('章') === 'chapter' && t('小节').toLowerCase() === 'subsection' &&
  t('当前范围：{label}（{n} 条）。{tip}', { label: t('全部'), n: 18, tip: t('全部写作候选笔记') }) === 'Current scope: All (18). All notes eligible for writing' &&
  t('本{level}大纲规划：{title}', { level: t('章'), title: 'X' }).includes('Current chapter outline plan: X'),
  [t('节'), t('章'), t('本{level}大纲规划：{title}', { level: t('章'), title: 'X' })])
check('第三步：确认修正已落地（大纲底部统计走 tr、日历首列不标残缺月份）',
  fs.readFileSync(path.join(root, 'src/client/19na-board-plan-rich.js'), 'utf8').includes("tr('board.notes', { n: notes })") &&
  fs.readFileSync(path.join(root, 'src/client/19wa-writing-calendar.js'), 'utf8').includes('if (w === 0) { lastMonth = mon; continue }'),
  [])
check('确认补漏：大纲底部统计、右栏页签提示与首页英文布局',
  t('{n} 字', { n: 0 }) === '0 words' && t('{n} 条笔记', { n: 4 }) === '4 notes' &&
  t('正文注释（当前范围 {n} 条）', { n: 1 }) === 'Body Notes (1 in current scope)' &&
  t('文献批注：文献池共 {n} 篇；拖动文献插入夹注，点击文献看批注', { n: 25 }).includes('25 references in the pool') &&
  t('大纲规划：只读查看规划正文与行内链接；搜索只查当前大纲规划与其中链接的笔记（当前范围已挂 {n} 项笔记材料）', { n: 4 }).includes('current scope has 4 note items'),
  [t('{n} 条笔记', { n: 4 }), t('正文注释（当前范围 {n} 条）', { n: 1 })])
check('第二步：主视图拼接文案（字数 / 节数 / 注释 / 会话计时）可翻译',
  t('已写 {n} 字', { n: '3,948' }) === 'Written 3,948 words' &&
  t('{done}/{total} 节', { done: 6, total: 9 }) === '6/9 sections' &&
  t('注 {n}', { n: 1 }) === 'Note 1' &&
  t('本节 {m} 分钟', { m: 0 }) === 'This section: 0 min' &&
  t('已用于 {n} 节', { n: 3 }) === 'Used in 3 sections' &&
  translateText('已写 3948 字') === 'Written 3948 words' &&
  translateText('本节 0 分钟 · +0 字') === 'This section: 0 min · +0 words'
  , [t('已写 {n} 字', { n: '3,948' }), translateText('本节 0 分钟 · +0 字')])
check('批次 7 动态规则：章节 / 计数 / 关联成果 / 已编辑',
  translateText('第 3 章 · 引言') === 'Ch. 3 · 引言' && translateText('第 2 节') === 'Section 2' &&
  translateText(' · 本章 4 处') === ' · 4 in this section' && translateText('5 条笔记') === '5 notes' &&
  translateText('关联成果 3 ▾') === 'Linked artifacts 3 ▾' && translateText('问答 · 已编辑') === '问答 · edited',
  [translateText('第 3 章 · 引言'), translateText(' · 本章 4 处'), translateText('5 条笔记')])
check('批次 7 核心词条：素材 / 导入 / 大纲 / 注释 / 检查 / AI 审阅 / 导出 / 回收站',
  t('导入中心') === 'Import center' && t('收件箱') === 'Inbox' && t('未归类') === 'Unlinked' &&
  t('目标字数') === 'Target words' && t('写作要求') === 'Writing brief' && t('大纲体检') === 'Outline health' &&
  t('编辑注释') === 'Edit note' && t('重新生成') === 'Regenerate' && t('导出 Word') === 'Export Word' &&
  t('合并单元格') === 'Merge cells' && t('文献') === 'References' &&
  t('未命名章') === 'Untitled section')
check('确认补漏：英文页签用单词短标签，过长按钮译文缩短，中文原词不变',
  t('章节右栏：大纲规划 / 文献批注 / 正文注释') === 'Section sidebar: Plan / Annotations / Notes' &&
  t('素材类型：我的笔记 / 文献批注 / AI 对话') === 'Material type: Notes / Annotations / Chats' &&
  t('素材类别：我的笔记 / 文献批注 / AI 对话') === 'Material categories: Notes / Annotations / Chats' &&
  t('素材 · 我的笔记') === 'Materials · Notes' &&
  t('继续上次') === 'Continue' && t('新建写作项目') === 'New project' && t('立即导出当前项目备份包') === 'Export backup' &&
  t('创建私有仓库并开启备份') === 'Create private repo' && t('管理本项目的向量库 →') === 'Vector store →' &&
  srcDom.includes('function shortTabLabel(zh, en)') &&
  fs.readFileSync(path.join(root, 'src/client/19d-render-materials.js'), 'utf8').includes("tr('lib.material.tabPlan')") &&
  fs.readFileSync(path.join(root, 'src/client/19e-render-library.js'), 'utf8').includes("tr('lib.library.tabMyNotes')") &&
  fs.readFileSync(path.join(root, 'src/client/19n1-organize-board.js'), 'utf8').includes("tr('lib.material.tabRefAnno')"),
  [t('章节右栏：大纲规划 / 文献批注 / 正文注释'), t('继续上次'), t('管理本项目的向量库 →')])
check('确认补漏：动态提示 / 编辑器无障碍标签 / 恢复默认 / AI 栏把手英文翻译',
  t('我的笔记 {n} 条（收件箱 {inbox} · 已整理 {processed} · 已挂章节 {linked}）：Zotero 子笔记与本地笔记，也是 AI 助手的唯一来源。', { n: 25, inbox: 10, processed: 15, linked: 17 }) === 'Notes 25 (Inbox 10 · Processed 15 · Linked 17): Zotero child notes and local notes — also the only source for the assistant.' &&
  translateText('已挂在：一、引言。点击勾选 / 取消要挂的章节（不写入正文）') === 'Linked to: 一、引言. Click to link/unlink sections (body unchanged)' &&
  translateText('已挂在：一、引言。点击选择要挂的章节') === 'Linked to: 一、引言. Click to choose sections' &&
  t('已挂在「{title}」，点击移出素材（同时移除规划稿里的笔记链接，可撤销）', { title: '五、讨论' }) === 'Linked to "五、讨论"; click to remove (also removes the note link in the plan, undoable)' &&
  t('挂到「{title}」的素材（会同时在规划稿补上笔记链接，不写入正文）', { title: '五、讨论' }) === 'Link to materials in "五、讨论" (also adds a note link in the plan; body unchanged)' &&
  t('单击打开；拖到中间规划稿的落点 = 在该处插入笔记链接（当前选的是「{title}」）', { title: '五、讨论' }) === 'Click to open; drag to a drop point in the plan to insert a note link (current: "五、讨论")' &&
  t('笔记链接：{label}{source}（{tip}）', { label: 'My Note', source: ' · S1', tip: t('点击打开笔记') }) === 'Note link: My Note · S1 (Click to open note)' &&
  t('文献引用：{text}（点击就地预览这篇文献，只读）', { text: '[key]' }) === 'Citation: [key] (click to preview this reference in place, read-only)' &&
  t('{title}内容规划', { title: '五、讨论' }) === '五、讨论 plan' &&
  t('{title} 正文', { title: '一、引言' }) === '一、引言 body' &&
  t('本章正文') === 'Section body' &&
  (() => {
    setLocale('zh-CN')
    const zhLabelL = t('awsp.panelActionLabel', { action: t('home.wcCollapse'), panel: t('awsp.conversations') })
    const zhTitleL = t('awsp.panelActionTitle', { label: zhLabelL, key: '[' })
    const zhLabelR = t('awsp.panelActionLabel', { action: t('lib.library.expand'), panel: t('awsp.sources') })
    const zhTitleR = t('awsp.panelActionTitle', { label: zhLabelR, key: ']' })
    setLocale('en')
    const enLabelL = t('awsp.panelActionLabel', { action: t('home.wcCollapse'), panel: t('awsp.conversations') })
    const enTitleL = t('awsp.panelActionTitle', { label: enLabelL, key: '[' })
    const enLabelR = t('awsp.panelActionLabel', { action: t('lib.library.expand'), panel: t('awsp.sources') })
    const enTitleR = t('awsp.panelActionTitle', { label: enLabelR, key: ']' })
    return zhLabelL === '收起对话列表' && zhTitleL === '收起对话列表（⌥⌘[）' &&
      zhLabelR === '展开来源列表' && zhTitleR === '展开来源列表（⌥⌘]）' &&
      enLabelL === 'Collapse Conversations' && enTitleL === 'Collapse Conversations (⌥⌘[)' &&
      enLabelR === 'Expand Sources' && enTitleR === 'Expand Sources (⌥⌘])'
  })() &&
  t('恢复默认：{label}', { label: translateText('正文首行缩进 2 字符') }) === 'Restore default: First-line indent: 2 characters' &&
  t('已恢复默认：{label}', { label: translateText('自动保存延迟') }) === 'Restored default: Autosave delay' &&
  fs.readFileSync(path.join(root, 'src/client/18b-settings.js'), 'utf8').includes("tr('settings.restoreDefault'") &&
  fs.readFileSync(path.join(root, 'src/client/19zf-ai-studio.js'), 'utf8').includes("tr('awsp.panelActionLabel'") && fs.readFileSync(path.join(root, 'src/client/19zf-ai-studio.js'), 'utf8').includes("tr('awsp.panelActionTitle'") && !fs.readFileSync(path.join(root, 'src/client/19zf-ai-studio.js'), 'utf8').includes("tr(action + panel") &&
  fs.readFileSync(path.join(root, 'src/client/19r2-body-cites.js'), 'utf8').includes("isEnglish() ? '. ' : '。'") &&
  fs.readFileSync(path.join(root, 'src/client/19u1-rich-chapter.js'), 'utf8').includes("ariaLabel: tr('editor.body'"),
  [t('awsp.panelActionTitle', { label: t('awsp.panelActionLabel', { action: t('home.wcCollapse'), panel: t('awsp.conversations') }), key: '[' }), t('恢复默认：{label}', { label: translateText('正文首行缩进 2 字符') })])
const src01d = fs.readFileSync(path.join(root, 'src/client/01d-styles-paper-rich.js'), 'utf8')
check('批次 7 英文排版：data-wd-lang=en 使用拉丁 UI / 衬线正文字体栈，收紧字距与窄屏内边距，弹窗同步字体',
  src01d.includes('.wd-app[data-wd-lang="en"]') && src01d.includes('Segoe UI') &&
  src01d.includes('Iowan Old Style') && src01d.includes('letter-spacing: 0') &&
  src01d.includes('[data-narrow="1"] .wd-btn') && src01d.includes('html[lang="en"] .wd-modal') &&
  src01d.includes('.wd-wc-proj.wd-select-sm { max-width: 240px; }') &&
  src01d.includes('.wd-app[data-wd-lang="en"] [data-region="materials-pane"] .wd-mat-tab'))
const srcApi = fs.readFileSync(path.join(root, 'src/client/03-api.js'), 'utf8')
check('请求语言与服务端错误本地化：api / postSse 携带 x-wd-lang，客户端不再用 translateText 猜翻报错', (() => {
  if ((srcApi.match(/x-wd-lang/g) || []).length < 2 || srcApi.includes('translateText(')) return false
  if (localizeServerErrorMessage('项目不存在', 'zh-CN').error !== '项目不存在') return false
  const enProj = localizeServerErrorMessage('项目不存在', 'en')
  if (enProj.error !== 'Project does not exist' || enProj.errorKey !== 'err.projectDoesNotExist') return false
  const tpl = localizeServerErrorMessage('目标磁盘剩余空间不足：需要约 500 MB，当前可用约 120 MB', 'en')
  if (tpl.error !== 'Insufficient free disk space: about 500 MB needed, 120 MB currently available' || !tpl.errorKey) return false
  const pl = localizeServerErrorPayload({ error: '笔记不存在', code: 'NOTE_CONFLICT' }, 'en')
  if (pl.error !== 'Note does not exist' || pl.code !== 'NOTE_CONFLICT' || !pl.errorKey) return false
  const f1 = localizeSseErrorFrame({ type: 'error', message: '笔记不存在' }, 'en')
  const f2 = localizeSseErrorFrame({ type: 'error', error: '章节不存在' }, 'en')
  if (f1.message !== 'Note does not exist' || !f1.errorKey || f2.error !== 'Chapter does not exist' || !f2.errorKey) return false
  if (requestLocaleFromHeaders({ 'x-wd-lang': 'en-US' }) !== 'en' || requestLocaleFromHeaders({ 'x-wd-lang': 'zh-CN' }) !== 'zh-CN' || requestLocaleFromHeaders({}) !== 'zh-CN') return false
  if (requestLocaleFromHeaders(new Headers({ 'x-wd-lang': 'en' })) !== 'en') return false
  // 模板目录无占位符错位、英文词条无汉字、key 唯一
  const keys = new Set()
  for (const [k, z, en] of SERVER_ERROR_MESSAGES) {
    if (!/^err\.[a-z][A-Za-z0-9]*$/.test(k) || keys.has(k) || /[\u4e00-\u9fff]/.test(en)) return false
    keys.add(k)
    const pz = (z.match(/\{p\d+\}/g) || []).sort().join(',')
    const pe = (en.match(/\{p\d+\}/g) || []).sort().join(',')
    if (pz !== pe) return false
  }
  // 未命中消息在英文下回退原文，不误造文案
  return localizeServerErrorMessage('某外部服务返回的未收录消息', 'en').error === '某外部服务返回的未收录消息'
})())

check('设置面板收尾：带空格文本节点、备份汇总、位置来源、iCloud 提示、诊断与快捷键',
  translateText(' 份') === ' copies' &&
  translateText('自动备份保留最近 ') === 'Keep latest automatic backups ' &&
  translateText('已用 73.2 MB · 最近自动备份 Dec 28 20:24 · 自动备份 37 份') === 'Used 73.2 MB · last automatic backup Dec 28 20:24 · 37 automatic backups' &&
  translateText('位置来源：设置中选定') === 'Location source: Set in Settings' &&
  translateText('该位置位于 macOS「文稿」目录，若开启了 iCloud 桌面与文稿同步可能产生冲突副本或占位文件') === 'This location is in the macOS “Documents” folder; with iCloud Desktop & Documents sync enabled, conflict copies or placeholder files may appear.' &&
  translateText('已登录 GitHub CLI：CLnum42（由系统管理凭证，不保存 Token）') === 'Signed in to GitHub CLI: CLnum42 (credentials managed by the system; token not saved)' &&
  translateText('版本：0.2.0 · 插件：dsh-writing-desk') === 'Version: 0.2.0 · Plugin: dsh-writing-desk' &&
  translateText('数据目录：/tmp/x') === 'Data folder: /tmp/x' &&
  translateText('项目 4 · 章节 9 · 笔记 36 · 文献 25 · 版本 8 · 模型 4') === '4 projects · 9 sections · 36 notes · 25 references · 8 versions · 4 models' &&
  translateText('默认 ⌘S') === 'Default ⌘S' &&
  translateText('打开 / 关闭全局 AI 助手') === 'Open / close the global AI assistant' &&
  translateText('① 素材') === '① Materials',
  [translateText('已用 73.2 MB · 最近自动备份 Dec 28 20:24 · 自动备份 37 份'), translateText('位置来源：设置中选定'), translateText('默认 ⌘S')])
check('设置面板收尾：导出格式预设与向量库动态状态',
  t('中文学术论文（GB/T 7714）') === 'Chinese journal article (GB/T 7714)' &&
  t('中文论文') === 'Chinese paper' &&
  t('英文学术论文（APA 7）') === 'English journal article (APA 7)' &&
  t('中文学位论文') === 'Chinese thesis' &&
  t('基金申报书常用版式：宋体正文、1.5 倍行距、首行缩进 2 字符、网格表。') === 'Common grant proposal layout: Songti body, 1.5 line spacing, 2-character first-line indent, grid tables.' &&
  translateText('当前项目有 25 条我的笔记可索引（不含正文）。') === 'This project has 25 indexable My Notes (body excluded).' &&
  translateText('向量库模型（old-model）与当前设置（new-model）不一致，需要重建；重建前对话只用关键词检索。') === 'Vector store model (old-model) does not match the current setting (new-model); rebuild required. Until then, chats use keyword search only.' &&
  translateText('已有向量库，但 3 条素材有变动（新增 / 修改 2 条，删除 1 条），建议更新。') === '3 items have changed since the vector store was built (2 added/edited, 1 removed); update recommended.' &&
  translateText('正在建立向量库：共 5 条素材 / 9 块（复用 2 条未变动素材，4 块）…') === 'Building vector store: 5 items / 9 chunks (reused 2 unchanged items, 4 chunks)…' &&
  translateText('正在处理：已处理 2/5 条 · 已写入 4/9 块') === 'Processing: 2/5 items · written 4/9 chunks' &&
  translateText('向量库已更新：5 条素材 / 9 块 · 73.2 MB · 重算 2 条') === 'Vector store updated: 5 items / 9 chunks · 73.2 MB · 2 recomputed' &&
  translateText('已删除向量库（释放 73.2 MB）') === 'Vector store deleted (freed 73.2 MB)' &&
  !fs.readFileSync(path.join(root, 'src/client/18b4-settings-embedding.js'), 'utf8').includes('applyI18nDom('),
  [translateText('已有向量库，但 3 条素材有变动（新增 / 修改 2 条，删除 1 条），建议更新。'), translateText('向量库已更新：5 条素材 / 9 块 · 73.2 MB · 重算 2 条')])
check('设置面板收尾：导出格式说明拼接与预设翻译走 tr',
  fs.readFileSync(path.join(root, 'src/client/18c-style-profile.js'), 'utf8').includes('presetDescMap') &&
  fs.readFileSync(path.join(root, 'src/client/18c-style-profile.js'), 'utf8').includes("tr('review.fineTuneBelowChangesAre')") &&
  t('review.fineTuneBelowChangesAre') === ' Fine-tune below; changes are saved automatically.',
  [t('review.fineTuneBelowChangesAre')])

check('AI 助手工作台：动态引用、思考读取、来源栏与筛选提示英文翻译',
  t('查看引用 {key}：{label}', { key: 'R3', label: 'Note · AI summary' }) === 'View citation R3: Note · AI summary' &&
  t('思考与读取 · {parts}', { parts: t('已读 {n} 条来源', { n: 11 }) }) === 'Thinking & reading · 11 sources read' &&
  t('已选 {n} 个来源', { n: 18 }) === '18 sources selected' &&
  t('全选当前 {n} 条', { n: 5 }) === 'Select all 5 shown' &&
  t('带入本节笔记（{n}）', { n: 2 }) === 'Add section notes (2)' &&
  t('本次对象：{label}', { label: 'Manuscript' }) === 'This turn’s object: Manuscript' &&
  t('已编辑') === 'edited' &&
  translateText('只看已加入所选章节「五、讨论」可引范围的文献') === 'Only references in the citable scope of the selected section “五、讨论”' &&
  translateText('只看所选章节「五、讨论」正文已经引用过的文献') === 'Only references already cited in the body of the selected section “五、讨论”' &&
  translateText('只显示针对章节发起的对话（可再与搜索叠加）') === 'Show only chats scoped to sections (can combine with search)' &&
  translateText('只显示针对素材发起的对话（可再与搜索叠加）') === 'Show only chats scoped to materials (can combine with search)' &&
  translateText('第 1–2000 字 / 共 3511 words') === 'chars 1–2000 of 3511 words' &&
  !fs.readFileSync(path.join(root, 'src/client/19zn-ai-context-panel.js'), 'utf8').includes('applyI18nDom(') &&
  !fs.readFileSync(path.join(root, 'src/client/19zr-ai-sources-picker.js'), 'utf8').includes('applyI18nDom('),
  [translateText('只看已加入所选章节「五、讨论」可引范围的文献'), translateText('第 1–2000 字 / 共 3511 words')])

check('弹窗收尾：导出弹窗、历史与版本对比、项目总览、快捷跳转英文动态翻译',
  t('export.currentExportFormat', { name: t('export.presetZhJournal') }) === 'Current export format: Chinese journal article (GB/T 7714)' &&
  t('export.usePresetThisExport', { name: 'GB/T' }) === 'Use preset for this export: GB/T' &&
  t('export.export', { title: '测试' }) === 'Export “测试”' &&
  t('export.exportingSectionsAboutWordsReferences', { sections: 9, words: 3948, cited: 25 }) === 'Exporting 9 sections · about 3948 words · 25 references cited in the body (references are renumbered for the export scope).' &&
  t('export.previewNotDownloadedReferencesSections', { file: 'a.docx', refs: 25, chapters: 9, words: 3948 }) === 'Preview (not downloaded) · a.docx · 25 references · 9 sections · about 3948 words' &&
  t('export.exportFullSnapshotHistoryVersion', { version: '全文生成前（自动）', detail: 'Dec 17 23:29 · 238 words' }) ===
    'Export the full snapshot of history version “全文生成前（自动）” (Dec 17 23:29 · 238 words); sections and references both use the content frozen in that version and are unaffected by later Zotero metadata or body edits.' &&
  t('章节 {n}', { n: '3.1' }) === 'Section 3.1' &&
  t('差异章节（{n}）', { n: 6 }) === 'Changed sections (6)' &&
  t('元信息差异：{items}', { items: t('标题') + ' / ' + t('注释') }) === 'Metadata differences: Title / Notes' &&
  translateText('应用 AI 修订前（自动）') === 'Before applying AI revisions (auto)' &&
  translateText('未命名提交 12-19 13:12') === 'Untitled commit 12-19 13:12' &&
  translateText('5/9 节有内容 · 点击与当前内容对比 / 恢复') === '5/9 sections with content · click to compare / restore' &&
  translateText('把「' + translateText('应用 AI 修订前（自动）') + '」选为比对') === 'Select “Before applying AI revisions (auto)” for comparison' &&
  translateText('重命名或写备注：' + translateText('未命名提交 12-19 13:12')) === 'Rename or add note: Untitled commit 12-19 13:12' &&
  t('已选 {n} 个版本', { n: 2 }) === '2 versions selected' &&
  t('{n} 字', { n: 0 }) === '0 words' &&
  translateText('清晨 5–9 点') === 'Early morning, 5–9' &&
  translateText('有修改：与最近一次提交不同，尚未提交') === '有修改：与最近一次提交不同，尚未提交' &&
  t('有修改') === 'Modified' && t('与最近一次提交不同，尚未提交') === 'Differs from the latest commit; not committed yet' &&
  t('含 {n} 个子节', { n: 1 }) === 'includes 1 subsection' &&
  t('本章 {n} 处', { n: 4 }) === '4 in this section' &&
  fs.readFileSync(path.join(root, 'src/client/171-actions-export.js'), 'utf8').includes("tr('export.currentExportFormat'") &&
  fs.readFileSync(path.join(root, 'src/client/16b-version-compare.js'), 'utf8').includes('shell.replaceChildren(wrap)') &&
  !fs.readFileSync(path.join(root, 'src/client/16b-version-compare.js'), 'utf8').includes('applyI18nDom(') &&
  !fs.readFileSync(path.join(root, 'src/client/20c-quick-jump.js'), 'utf8').includes('applyI18nDom(') &&
  fs.readFileSync(path.join(root, 'src/client/20c-quick-jump.js'), 'utf8').includes('function quickJumpKindLabel') &&
  fs.readFileSync(path.join(root, 'src/client/02-dom.js'), 'utf8').includes("isEnglish() ? ': ' : '：'") &&
  fs.readFileSync(path.join(root, 'src/client/19zs-ai-context-controls.js'), 'utf8').includes("(on ? tr('aiSrc.on') : tr('aiSrc.off'))"),
  [t('差异章节（{n}）', { n: 6 }), translateText('未命名提交 12-19 13:12')])

check('英文补漏：数值占位符模板不吞单位、关键误译修正、自绘浮层走语义 tr',
  translateText('文献 1 篇') === '1 reference' &&
  translateText('统一用词 0 条') === '统一用词 0 条' &&
  translateText('全稿 3 节') === 'Manuscript: 3 sections' &&
  translateText('被引用于（2）') === 'Referenced by (2)' &&
  t('删除章节') === 'Delete section' &&
  t('当前文献库（最新稿件）') === 'Current version (latest manuscript)' &&
  t('已规划 {planned}/{chapters} 章', { planned: 3, chapters: 9 }) === '3/9 sections planned' &&
  fs.readFileSync(path.join(root, 'src/client/19q-ai-writing.js'), 'utf8').includes("tr('lib.detail.aiWriting')") &&
  !fs.readFileSync(path.join(root, 'src/client/19q-ai-writing.js'), 'utf8').includes('applyI18nDom(') &&
  fs.readFileSync(path.join(root, 'src/client/19k-ai-popover.js'), 'utf8').includes("tr('aiw.followTargetOption'") &&
  !fs.readFileSync(path.join(root, 'src/client/19k-ai-popover.js'), 'utf8').includes('applyI18nDom(') &&
  fs.readFileSync(path.join(root, 'src/client/16-actions-versions.js'), 'utf8').includes("tr('version.sectionsWords'") &&
  t('version.sectionsWords', { n: 3, words: 1234 }) === '3 sections · 1234 words' && t('review.note', { n: 3 }) === 'Note 3',
  [translateText('文献 1 篇'), translateText('全稿 3 节')])

check('AI 写作与审读：界面标签按语言切换，模型提示词与共享动作 label 固定中文不随界面语言变化',
  (() => {
    setLocale('en')
    const enLabel = t('aiw.actChapterDraftFromPlan') === 'Draft from plan' && t('aiw.applyReplace') === 'Replace body text'
    const enMeta = t('ai.sectionAuditScopeMeta', { words: 120, target: '', notes: 2, model: 'M' }) === 'Scope: 120 words of section body · 2 linked notes consulted · Model M'
    const promptZh = AIW_NO_CITE_INSTRUCTION.includes('文献引用标记') && writingAiAction('chapter.polish').label === '润色本节' &&
      buildSectionAuditRevisionInstruction({ problem: '论证跳跃', suggestion: '补过渡' }).includes('针对以下审稿问题修改这个选段') &&
      buildSectionAuditRevisionInstruction({}).includes('按审稿建议改进')
    setLocale('zh-CN')
    const zhLabel = t('aiw.actChapterDraftFromPlan') === '按规划起草'
    return enLabel && enMeta && promptZh && zhLabel
  })())

check('AI 助手核心：工作区/抽屉/任务界面标签按语言切换，会话默认标题、快捷提示词、成果与笔记标题固定中文',
  (() => {
    setLocale('en')
    const enUi = t('awsp.artTypeEvidence') === 'Evidence table' && t('awsp.newChatDefaultLabel') === 'New chat' &&
      t('aichat.charsCountValue', { n: 120 }) === '120 chars' && t('awsp.objKindChapter') === 'Section'
    const fixedZh = ASSISTANT_DEFAULT_SESSION_TITLE === '新对话' && AI_CHAT_QUICK_PROMPTS.noteSummary === '请总结这条笔记的核心观点，并列出可用于论文写作的要点。' &&
      buildAssistantReviewReportArtifactTitle('section', true, '引言', '12:00') === '本节检查 · 引言' &&
      buildAssistantSectionPlanArtifactTitle('', false) === '章节规划 · 章节' &&
      buildAssistantDrawerNoteTitle({ mode: 'body' }, '12:00') === 'AI 对话 · 全稿 · 12:00' &&
      formatAssistantAnswerNoteContent('问题', '回答') === '【问】\n问题\n\n【答】\n回答' &&
      buildAssistantChatRevisionInstruction({ revised: '改后', reason: '理由' }).includes('按以下改法重写这个选段')
    setLocale('zh-CN')
    const zhUi = t('awsp.artTypeEvidence') === '证据表' && t('aichat.charsCountValue', { n: 120 }) === '120 字'
    return enUi && fixedZh && zhUi
  })())

console.log(`\n${fails ? `${fails} 项失败` : 'i18n ok'} / 共 ${total} 项`)
process.exit(fails ? 1 : 0)
