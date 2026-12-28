#!/usr/bin/env node
/* 批次 6：多语言运行时 / 英文词典 / 词条提取脚本测试 */
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import {
  I18N_LOCALES, normalizeLocale, setLocale, getLocale, isEnglish,
  registerLocaleDict, registerLocalePatterns, t, tn, translateText, interpolate,
  consumeI18nMissing, i18nMissingKeys,
} from '../src/shared/i18n.js'
import { I18N_EN, I18N_EN_PATTERNS } from '../src/shared/i18n-en.js'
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
check('i18n-extract --json：显式 key 全有英文译文（missing=[]）且已用 key > 60',
  !!j && Array.isArray(j.missing) && j.missing.length === 0 && j.used > 60 && j.translated > 400,
  j)

// 客户端接线源码断言
const clientDir = path.join(root, 'src/client')
const src19a = readClientSource(clientDir, '19a-render-shell.js')
const srcState = readClientSource(clientDir, '04-state.js')
const src18b = readClientSource(clientDir, '18b-settings.js')
const srcMount = fs.readFileSync(path.join(root, 'src/client/21-mount.js'), 'utf8')
const srcDom = fs.readFileSync(path.join(root, 'src/client/02b-i18n-dom.js'), 'utf8')
const srcRoot = fs.readFileSync(path.join(root, 'src/client/20-render-root.js'), 'utf8')
check('偏好：uiLanguage 白名单允许 en（不再强制 zh-CN）', srcState.includes("out.uiLanguage = raw.uiLanguage === 'en' ? 'en' : 'zh-CN'") && !/out\.uiLanguage\s*=\s*'zh-CN'\s*;?\s*(\/\/|\n)/.test(srcState))
check('挂载：启动时经 setUiLanguage 按偏好恢复语言（不回落偏好）；根节点渲染 / 区域刷新 / 弹窗 / 菜单均调用 applyI18nDom',
  srcMount.includes("setUiLanguage(appPref('uiLanguage', 'zh-CN'), { persist: false })") &&
  (srcRoot.match(/applyI18nDom\(/g) || []).length >= 2 && src19a.includes('applyI18nDom(menu)') &&
  fs.readFileSync(path.join(root, 'src/client/05-modal.js'), 'utf8').includes('applyI18nDom(overlay)'))
check('语言切换：setUiLanguage 保存 uiLanguage → setLocale → 重写 html lang / data-wd-lang → applyAppearance',
  src19a.includes('function setUiLanguage(lang, { persist = true } = {})') && src19a.includes('setLocale(v)') && src19a.includes('applyLocaleDom()') && src19a.includes('applyAppearance()') &&
  src19a.includes("app.dataset.wdLang = loc") && src19a.includes("document.documentElement.lang = loc === 'en' ? 'en' : 'zh-CN'"))
check('设置 → 外观 第一行：界面语言选择（zh-CN / en），切换后重绘并重开外观面板',
  src18b.includes("frag.appendChild(sec(tr('界面语言')") && src18b.includes("dataset: { appLanguageSel: '1' }") &&
  src18b.includes("openSettingsPanel('appearance', { focusRow: 'appearance.language' })") &&
  src18b.indexOf("sec(tr('界面语言')") < src18b.indexOf("sec(tr('纸色')") &&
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
  fs.readFileSync(path.join(root, 'src/client/19na-board-plan-rich.js'), 'utf8').includes("tr('{n} 条笔记', { n: notes })") &&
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
const src01d = fs.readFileSync(path.join(root, 'src/client/01d-styles-paper-rich.js'), 'utf8')
check('批次 7 英文排版：data-wd-lang=en 使用拉丁 UI / 衬线正文字体栈，收紧字距与窄屏内边距，弹窗同步字体',
  src01d.includes('.wd-app[data-wd-lang="en"]') && src01d.includes('Segoe UI') &&
  src01d.includes('Iowan Old Style') && src01d.includes('letter-spacing: 0') &&
  src01d.includes('[data-narrow="1"] .wd-btn') && src01d.includes('html[lang="en"] .wd-modal') &&
  src01d.includes('.wd-wc-proj.wd-select-sm { max-width: 240px; }') &&
  src01d.includes('.wd-app[data-wd-lang="en"] [data-region="materials-pane"] .wd-mat-tab'))
const srcApi = fs.readFileSync(path.join(root, 'src/client/03-api.js'), 'utf8')
check('批次 7 请求语言：api / postSse 携带 x-wd-lang，错误文案经 translateText 兜底翻译',
  (srcApi.match(/x-wd-lang/g) || []).length >= 2 && srcApi.includes('translateText(msg ||'))

console.log(`\n${fails ? `${fails} 项失败` : 'i18n ok'} / 共 ${total} 项`)
process.exit(fails ? 1 : 0)
