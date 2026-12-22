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
  Object.values(I18N_EN).every(v => typeof v === 'string' && v.trim().length > 0) && Object.keys(I18N_EN).length > 400,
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
const src19a = fs.readFileSync(path.join(root, 'src/client/19a-render-shell.js'), 'utf8')
const srcState = fs.readFileSync(path.join(root, 'src/client/04-state.js'), 'utf8')
const src18b = fs.readFileSync(path.join(root, 'src/client/18b-settings.js'), 'utf8')
const srcMount = fs.readFileSync(path.join(root, 'src/client/21-mount.js'), 'utf8')
const srcDom = fs.readFileSync(path.join(root, 'src/client/02b-i18n-dom.js'), 'utf8')
const srcRoot = fs.readFileSync(path.join(root, 'src/client/20-render-root.js'), 'utf8')
check('偏好：uiLanguage 白名单允许 en（不再强制 zh-CN）', srcState.includes("out.uiLanguage = raw.uiLanguage === 'en' ? 'en' : 'zh-CN'") && !/out\.uiLanguage\s*=\s*'zh-CN'\s*;?\s*(\/\/|\n)/.test(srcState))
check('挂载：启动时按偏好 setLocale + applyLocaleDom；根节点渲染 / 区域刷新 / 弹窗 / 菜单均调用 applyI18nDom',
  srcMount.includes("setLocale(appPref('uiLanguage', 'zh-CN'))") && srcMount.includes('applyLocaleDom()') &&
  (srcRoot.match(/applyI18nDom\(/g) || []).length >= 2 && src19a.includes('applyI18nDom(menu)') &&
  fs.readFileSync(path.join(root, 'src/client/05-modal.js'), 'utf8').includes('applyI18nDom(overlay)'))
check('语言切换：setUiLanguage 保存 uiLanguage → setLocale → 重写 html lang / data-wd-lang → applyAppearance',
  src19a.includes('function setUiLanguage(lang)') && src19a.includes("app.dataset.wdLang = loc") && src19a.includes("document.documentElement.lang = loc === 'en' ? 'en' : 'zh-CN'"))
check('设置 → 外观 第一行：界面语言选择（zh-CN / en），切换后重绘并重开外观面板',
  src18b.includes("frag.appendChild(sec(tr('界面语言')") && src18b.includes("dataset: { appLanguageSel: '1' }") &&
  src18b.includes("openSettingsPanel('appearance', { focusRow: 'appearance.language' })") &&
  src18b.indexOf("sec(tr('界面语言')") < src18b.indexOf("sec('纸面主题'") &&
  src18b.includes("'appearance.language': 'uiLanguage'"))
check('DOM 展示层翻译：跳过 input/textarea/可编辑正文/代码块/日历格，避免误翻用户内容',
  srcDom.includes("SKIP_TAGS") && srcDom.includes("contenteditable") && srcDom.includes('ProseMirror') && srcDom.includes('wd-wc-grid') && srcDom.includes('wd-no-i18n'))

console.log(`\n${fails ? `${fails} 项失败` : 'i18n ok'} / 共 ${total} 项`)
process.exit(fails ? 1 : 0)
