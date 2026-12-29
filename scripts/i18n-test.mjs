#!/usr/bin/env node
/* 语义多语言运行时（纯语义 key + ICU）/ 退役旧路径断言 / 英文排版 / 服务端错误本地化测试 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as I18N_RT from '../src/shared/i18n.js'
import {
  I18N_LOCALES, normalizeLocale, setLocale, getLocale, isEnglish,
  registerLocaleMessages, t, consumeI18nMissing, i18nMissingKeys,
} from '../src/shared/i18n.js'
import { localizeServerErrorMessage, localizeServerErrorPayload, localizeServerNoticePayload, localizeServerNoticeText, localizeSseErrorFrame, requestLocaleFromHeaders } from '../src/server-error-i18n.js'
import { SERVER_ERROR_MESSAGES, SERVER_NOTICE_MESSAGES } from '../src/server-error-messages.js'
import { sendJson } from '../src/http.js'
import { AI_CHAT_QUICK_PROMPTS, ASSISTANT_DEFAULT_SESSION_TITLE, buildAssistantReviewReportArtifactTitle, buildAssistantSectionPlanArtifactTitle, buildAssistantDrawerNoteTitle, formatAssistantAnswerNoteContent, buildAssistantChatRevisionInstruction } from '../src/shared/assistant-prompts.js'
import { AIW_NO_CITE_INSTRUCTION, writingAiAction } from '../src/shared/writing-ai-actions.js'
import { buildSectionAuditRevisionInstruction } from '../src/shared/ai-revision-prompts.js'
import { readClientSource } from './client-source.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const localeDir = path.join(root, 'src/locales')
const ZH_ALL = {}, EN_ALL = {}
for (const fn of fs.readdirSync(localeDir).filter(f => f.endsWith('.js')).sort()) {
  const mod = await import(new URL('../src/locales/' + fn, import.meta.url).href)
  const dict = Object.values(mod)[0]
  if (fn.startsWith('zh-')) Object.assign(ZH_ALL, dict)
  else if (fn.startsWith('en-')) Object.assign(EN_ALL, dict)
}
registerLocaleMessages('zh-CN', ZH_ALL)
registerLocaleMessages('en', EN_ALL)

let fails = 0, total = 0
function check(name, cond, detail) {
  total++
  if (cond) { console.log('ok   ' + name); return }
  fails++
  console.error('FAIL ' + name + (detail !== undefined ? '\n     got: ' + JSON.stringify(detail) : ''))
}

check('语言列表含 zh-CN / en，normalizeLocale 容错', I18N_LOCALES.length === 2 && I18N_LOCALES[0].id === 'zh-CN' && I18N_LOCALES[1].id === 'en' &&
  normalizeLocale('en') === 'en' && normalizeLocale('en-US') === 'en' && normalizeLocale('EN') === 'en' && normalizeLocale('') === 'zh-CN' && normalizeLocale('fr') === 'zh-CN')

check('旧运行时导出已全部退役（无 tn / translateText / registerLocaleDict / registerLocalePatterns / interpolate）',
  ['tn', 'translateText', 'polishEn', 'registerLocaleDict', 'registerLocalePatterns', 'interpolate'].every(k => !(k in I18N_RT)),
  Object.keys(I18N_RT))

check('语义 t()：中文查中文、英文查英文（setLocale / getLocale / isEnglish）', (() => {
  setLocale('zh-CN')
  consumeI18nMissing()
  const zh = t('shell.brand') === '写作台' && getLocale() === 'zh-CN' && !isEnglish() && i18nMissingKeys().length === 0
  setLocale('en')
  const en = t('shell.brand') === 'Writing Desk' && getLocale() === 'en' && isEnglish() && i18nMissingKeys().length === 0
  setLocale('zh-CN')
  return zh && en
})())

check('旧中文原文 key 分支已删除：非语义 key 不翻译、不插值、记入缺词表并返回 key 本身', (() => {
  setLocale('en')
  consumeI18nMissing()
  const a = t('设置')
  const b = t('{n} 个进行中', { n: 3 })
  const c = t('这是一个未翻译的新词', { n: 1 }, 'test-ctx')
  const miss = consumeI18nMissing()
  const cleared = i18nMissingKeys().length === 0
  setLocale('zh-CN')
  return a === '设置' && b === '{n} 个进行中' && c === '这是一个未翻译的新词' && cleared &&
    miss.includes('设置') && miss.includes('{n} 个进行中') && miss.includes('test-ctx:这是一个未翻译的新词')
})())

check('语义 t()：英文复数 ICU 与缺词回退英文（不依赖旧词典）', (() => {
  registerLocaleMessages('en', { 'test.pluralItems': '{n, plural, =0 {No items} one {# item} other {# items}}' })
  registerLocaleMessages('zh-CN', { 'test.zhOnlyKey': '仅中文' })
  setLocale('zh-CN')
  const zPlural = t('test.pluralItems', { n: 2 }) === '2 items'
  const zhFallbackEn = t('test.zhOnlyKey') === '仅中文'
  setLocale('en')
  const e0 = t('test.pluralItems', { n: 0 }) === 'No items' && t('test.pluralItems', { n: 1 }) === '1 item' && t('test.pluralItems', { n: 12345 }) === '12,345 items'
  const enMissEnOnly = t('test.zhOnlyKey') === 'test.zhOnlyKey'
  consumeI18nMissing()
  setLocale('zh-CN')
  return zPlural && zhFallbackEn && e0 && enMissEnOnly
})())

const retiredFiles = [
  'src/client/02b-i18n-dom.js',
  'src/shared/i18n-en.js',
  'src/shared/i18n-en-patterns.js',
  'scripts/i18n-extract.mjs',
  'scripts/i18n-coverage.mjs',
  'scripts/i18n-ui-baseline.json',
]
check('旧路径文件与豁免基线文件均已物理删除', retiredFiles.every(f => !fs.existsSync(path.join(root, f))), retiredFiles.filter(f => fs.existsSync(path.join(root, f))))

const clientDir = path.join(root, 'src/client')
const allClientFiles = fs.readdirSync(clientDir).filter(f => f.endsWith('.js'))
check('全客户端源码无 applyI18nDom / translateText / wd-no-i18n / shortTabLabel 残留，tr 与 browserFallbackLocale 由 02b-i18n-tr.js 提供', (() => {
  const bad = allClientFiles.filter(f => {
    const s = fs.readFileSync(path.join(clientDir, f), 'utf8')
    return s.includes('applyI18nDom(') || s.includes('translateText') || s.includes('wd-no-i18n') || s.includes('shortTabLabel')
  })
  const trSrc = fs.readFileSync(path.join(clientDir, '02b-i18n-tr.js'), 'utf8')
  return bad.length === 0 && trSrc.includes('function tr(key, vars, ctx)') && trSrc.includes('return t(key, vars, ctx)') && trSrc.includes('function browserFallbackLocale()')
})(), allClientFiles.filter(f => fs.readFileSync(path.join(clientDir, f), 'utf8').includes('applyI18nDom(')))

// 客户端接线源码断言
const src19a = readClientSource(clientDir, '19a-render-shell.js')
const srcState = readClientSource(clientDir, '04-state.js')
const src18b = readClientSource(clientDir, '18b-settings.js')
const srcMount = fs.readFileSync(path.join(clientDir, '21-mount.js'), 'utf8')
check('偏好：uiLanguage 白名单允许 auto / zh-CN / en，非法值回 auto', srcState.includes("out.uiLanguage = raw.uiLanguage === 'en' ? 'en' : raw.uiLanguage === 'zh-CN' ? 'zh-CN' : 'auto'") && srcState.includes("uiLanguage: 'auto'"))
check('挂载与语言切换：启动按偏好 setUiLanguage 恢复；切换经 resolveEffectiveLocale → setLocale → applyLocaleDom / applyAppearance → 同步宿主词典',
  srcMount.includes("setUiLanguage(appPref('uiLanguage', 'auto'), { persist: false })") &&
  src19a.includes('function setUiLanguage(lang, { persist = true, skipHostSync = false } = {})') && src19a.includes('const eff = resolveEffectiveLocale(pref, browserFallbackLocale())') &&
  src19a.includes('setLocale(eff)') && src19a.includes('applyLocaleDom()') && src19a.includes('applyAppearance()') && src19a.includes('syncHostLocaleDictionaries()') &&
  src19a.includes("app.dataset.wdLang = loc") && src19a.includes("document.documentElement.lang = loc === 'en' ? 'en' : 'zh-CN'"))
check('设置 → 外观 第一行：界面语言三档选择（auto / zh-CN / en），选择器不再挂 wd-no-i18n', (() => {
  const src18b1 = fs.readFileSync(path.join(clientDir, '18b1-settings.js'), 'utf8')
  return src18b.includes("row(tr('settings.language'), '', langSel, 'appearance.language')") && src18b.includes("dataset: { appLanguageSel: '1' }") &&
    src18b.includes("openSettingsPanel('appearance', { focusRow: 'appearance.language' })") &&
    src18b.indexOf("row(tr('settings.language')") < src18b.indexOf("settings.paper") &&
    src18b.includes("'appearance.language': 'uiLanguage'") && !src18b1.includes('wd-no-i18n')
})())

const src01d = fs.readFileSync(path.join(clientDir, '01d-styles-paper-rich.js'), 'utf8')
check('英文排版：data-wd-lang=en 使用拉丁 UI / 衬线正文字体栈，收紧字距与窄屏内边距，弹窗同步字体',
  src01d.includes('.wd-app[data-wd-lang="en"]') && src01d.includes('Segoe UI') &&
  src01d.includes('Iowan Old Style') && src01d.includes('letter-spacing: 0') &&
  src01d.includes('[data-narrow="1"] .wd-btn') && src01d.includes('html[lang="en"] .wd-modal') &&
  src01d.includes('.wd-wc-proj.wd-select-sm { max-width: 240px; }') &&
  src01d.includes('.wd-app[data-wd-lang="en"] [data-region="materials-pane"] .wd-mat-tab'))

const srcApi = fs.readFileSync(path.join(clientDir, '03-api.js'), 'utf8')
check('请求语言与服务端错误本地化：api / postSse 携带 x-wd-lang，客户端不使用 translateText 猜翻报错', (() => {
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
  const keys = new Set()
  for (const [k, z, en] of SERVER_ERROR_MESSAGES) {
    if (!/^err\.[a-z][A-Za-z0-9]*$/.test(k) || keys.has(k) || /[\u4e00-\u9fff]/.test(en)) return false
    keys.add(k)
    const pz = (z.match(/\{p\d+\}/g) || []).sort().join(',')
    const pe = (en.match(/\{p\d+\}/g) || []).sort().join(',')
    if (pz !== pe) return false
  }
  const outlineTermsEn = ['还没有提纲可以检查', '项目还没有章节提纲：先到「提纲」里建立章节', '提纲已在其他地方被修改，请刷新项目后再导入'].map(m => localizeServerErrorMessage(m, 'en'))
  if (outlineTermsEn.some(r => !r.errorKey || /[\u4e00-\u9fff]/.test(r.error)) || outlineTermsEn[0].error !== 'No outline to check yet') return false
  // 成功响应里的提示（warning / warnings / syncRisk / gitRisk）同样按目录换英文，用户自己的文字不动
  const noticeKeys = new Set()
  for (const [k, z, en] of SERVER_NOTICE_MESSAGES) {
    if (!/^notice\.[a-z][A-Za-z0-9]*$/.test(k) || noticeKeys.has(k) || /[\u4e00-\u9fff]/.test(en)) return false
    noticeKeys.add(k)
    if ((z.match(/\{p\d+\}/g) || []).sort().join(',') !== (en.match(/\{p\d+\}/g) || []).sort().join(',')) return false
  }
  const auditNotice = localizeServerNoticePayload({ warnings: ['第「第三章」局部扫描失败：模型调用超时（超过 180 秒未完成）'], coverage: { chapters: 3 } }, 'en')
  if (auditNotice.warnings[0] !== 'Local scan of chapter "第三章" failed: Model call timed out (not completed within 180 seconds)' || auditNotice.coverage.chapters !== 3) return false
  const createNotice = localizeServerNoticePayload({ id: 'p1', warning: '项目已创建，但同步文献失败：无法连接 Zotero MCP 服务（http://127.0.0.1:23120/mcp）：请求超时' }, 'en')
  if (createNotice.warning !== 'Project created, but reference sync failed: Cannot connect to Zotero MCP service (http://127.0.0.1:23120/mcp): Request timed out' || createNotice.id !== 'p1') return false
  // 嵌套模板继续填完自己的占位符（不留 {p1}/{p2}），多层嵌套与分号复合详情也能翻成完整英文
  const deepNested = localizeServerErrorMessage('外部检索失败：无法连接 Zotero MCP 服务（http://x）：请求超时', 'en')
  if (deepNested.error !== 'External search failed: Cannot connect to Zotero MCP service (http://x): Request timed out' || /\{p\d+\}/.test(deepNested.error)) return false
  const compound = localizeServerErrorMessage('这次写入需要二次确认：丢失引用：a、b；丢失结构节点：x、y', 'en')
  if (compound.error !== 'This write needs confirmation: Citations lost: a, b; Structural nodes lost: x, y') return false
  const dataCorrupt = localizeServerErrorMessage('数据文件损坏（notes.json），原文件已备份为 notes.json.corrupt-1：Unexpected token', 'en')
  if (dataCorrupt.error !== 'Data file corrupted (notes.json); the original was backed up as notes.json.corrupt-1: Unexpected token' || /[\u4e00-\u9fff]/.test(dataCorrupt.error)) return false
  const structureWarn = localizeServerErrorMessage('这次写入会丢失 3 个结构节点（table、list），请确认后再应用', 'en')
  if (structureWarn.error !== 'This write will remove 3 structural nodes (table, list); confirm before applying') return false
  const helperError = localizeServerErrorMessage('成果不存在', 'en')
  if (helperError.error !== 'Artifact does not exist' || !helperError.errorKey) return false
  const embeddingError = localizeServerErrorMessage('本地向量服务返回 500：Bad Gateway', 'en')
  if (embeddingError.error !== 'Local embedding service returned 500: Bad Gateway' || !embeddingError.errorKey) return false
  const syncNotice = localizeServerNoticePayload({ syncRisk: '该位置位于Dropbox同步范围内，多台电脑同时打开会产生冲突副本，云端「优化存储」还可能让程序误判文件缺失', gitRisk: '此目录由其他 Git 仓库管理，写作台 Git 云备份可能与其互相干扰（不会自动改动）' }, 'en')
  if (/[\u4e00-\u9fff]/.test(syncNotice.syncRisk) || /[\u4e00-\u9fff]/.test(syncNotice.gitRisk)) return false
  const syncRiskEnMismatch = localizeServerNoticeText('该位置位于 macOS「文稿」目录，若开启了 iCloud 桌面与文稿同步可能产生冲突副本或占位文件', 'en')
  if (/[\u4e00-\u9fff]/.test(syncRiskEnMismatch) || !/Documents/.test(syncRiskEnMismatch)) return false
  if (localizeServerNoticePayload({ warning: '项目已创建，但同步文献失败：x' }, 'zh-CN').warning !== '项目已创建，但同步文献失败：x') return false
  if (localizeServerNoticePayload({ warnings: ['我自己写的笔记内容，不该被翻译'] }, 'en').warnings[0] !== '我自己写的笔记内容，不该被翻译') return false
  // 风险提示嵌在 409 报错占位符里时，内层也要换成英文
  const nestedError = localizeServerErrorMessage('所选位置有同步风险：该位置位于OneDrive同步范围内，多台电脑同时打开会产生冲突副本，云端「优化存储」还可能让程序误判文件缺失。确认仍要继续吗？', 'en')
  if (!nestedError.errorKey || /[\u4e00-\u9fff]/.test(nestedError.error) || !/sync risks/i.test(nestedError.error)) return false
  // sendJson 接线：200 响应里的提示也随 x-wd-lang 换英文，错误体照旧走错误目录
  const fakeRes = (locale) => ({ writableEnded: false, __wdLocale: locale, writeHead() {}, end(body) { this.body = body } })
  const okRes = fakeRes('en')
  sendJson(okRes, 200, { id: 'p1', warning: '项目已创建，但同步文献失败：未找到 Zotero 用户文库' })
  if (JSON.parse(okRes.body).warning !== 'Project created, but reference sync failed: Zotero user library not found') return false
  const zhRes = fakeRes('zh-CN')
  sendJson(zhRes, 200, { warning: '项目已创建，但同步文献失败：未找到 Zotero 用户文库' })
  if (JSON.parse(zhRes.body).warning !== '项目已创建，但同步文献失败：未找到 Zotero 用户文库') return false
  const errRes = fakeRes('en')
  sendJson(errRes, 409, { error: '项目不存在', code: 'PROJECT_NOT_FOUND' })
  const errBody = JSON.parse(errRes.body)
  if (errBody.error !== 'Project does not exist' || errBody.code !== 'PROJECT_NOT_FOUND' || !errBody.errorKey) return false
  return localizeServerErrorMessage('某外部服务返回的未收录消息', 'en').error === '某外部服务返回的未收录消息'
})())

check('服务端报错中文字面量全部在错误目录里（含 Error 与助手 / 写回辅助抛错函数；英文界面不夹中文，新增报错必须同步目录）', (() => {
  const files = []
  const skipDirs = ['/locales', '/client', '/editor', '/assets', '/shared']
  const walk = dir => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name)
      if (ent.isDirectory()) { if (!skipDirs.some(d => full.endsWith(d))) walk(full) }
      else if (/\.js$/.test(ent.name) && !/^server-error-messages.*\.js$/.test(ent.name)) files.push(full)
    }
  }
  walk(path.join(root, 'src'))
  const q = "(?:'([^']*)'|\"([^\"]*)\"|`([^`]*)`)"
  const callRe = [
    new RegExp(`new HttpError\\(\\s*\\d+\\s*,\\s*${q}`, 'g'),
    new RegExp(`new EmbeddingError\\(\\s*${q}`, 'g'),
    new RegExp(`new Error\\(\\s*${q}`, 'g'),
    new RegExp(`applyError\\(\\s*\\d+\\s*,\\s*${q}`, 'g'),
    new RegExp(`writingAiError\\(\\s*\\d+\\s*,\\s*${q}`, 'g'),
    new RegExp(`workspaceHttpError\\(\\s*'[A-Z_]+'\\s*,\\s*${q}`, 'g'),
    new RegExp(`fail\\(\\s*(?:\\d+|'[A-Z_]+')\\s*,\\s*${q}`, 'g'),
  ]
  const misses = []
  for (const file of files) {
    const src = fs.readFileSync(file, 'utf8')
    for (const re of callRe) {
      re.lastIndex = 0
      let m
      while ((m = re.exec(src))) {
        const fromTemplate = m[3] !== undefined
        let lit = fromTemplate ? m[3] : (m[1] !== undefined ? m[1] : m[2])
        if (!/[\u4e00-\u9fa5]/.test(lit)) continue
        if (!fromTemplate) lit = lit.replace(/\\(.)/g, '$1')
        // 字符串 + 变量拼接的前缀（如「外部检索失败：」+ msg）：按运行时「前缀 + 占位」探测
        const after = src.slice(m.index + m[0].length).trimStart()
        const probe = (fromTemplate ? lit.replace(/\$\{[^}]*\}/g, '占位') : lit) + (after.startsWith('+') ? '占位' : '')
        if (!localizeServerErrorMessage(probe, 'en').errorKey) misses.push(`${file.split('/src/')[1]} :: ${lit}`)
      }
    }
  }
  if (misses.length) console.log('未收录报错：', [...new Set(misses)].slice(0, 12))
  return misses.length === 0
})())

check('语义词条运行期：导出 / 版本 / 编辑器与富文本固定中文分隔边界', (() => {
  setLocale('en')
  const enOk =
    t('export.currentExportFormat', { name: t('export.presetZhJournal') }) === 'Current export format: Chinese journal article (GB/T 7714)' &&
    t('export.export', { title: 'Test' }) === 'Export “Test”' &&
    t('version.sectionsWords', { n: 3, words: 1234 }) === '3 sections · 1234 words' &&
    t('review.note', { n: 3 }) === 'Note 3' &&
    t('awsp.panelActionTitle', { label: t('awsp.panelActionLabel', { action: t('home.wcCollapse'), panel: t('awsp.conversations') }), key: '[' }) === 'Collapse Conversations (⌥⌘[)' &&
    t('review.fineTuneBelowChangesAre') === ' Fine-tune below; changes are saved automatically.'
  return enOk &&
    fs.readFileSync(path.join(clientDir, '18c-style-profile.js'), 'utf8').includes('presetDescMap') &&
    fs.readFileSync(path.join(clientDir, '16b-version-compare.js'), 'utf8').includes('shell.replaceChildren(wrap)') &&
    fs.readFileSync(path.join(clientDir, '20c-quick-jump.js'), 'utf8').includes('function quickJumpKindLabel') &&
    fs.readFileSync(path.join(clientDir, '02-dom.js'), 'utf8').includes("isEnglish() ? ': ' : '：'") &&
    fs.readFileSync(path.join(clientDir, '19r2-body-cites.js'), 'utf8').includes("isEnglish() ? '. ' : '。'") &&
    fs.readFileSync(path.join(clientDir, '19zs-ai-context-controls.js'), 'utf8').includes("(on ? tr('aiSrc.on') : tr('aiSrc.off'))")
})())

check('AI 写作与审读：界面标签按语言切换，模型提示词与共享动作 label 固定中文不随界面语言变化', (() => {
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

check('AI 助手核心：工作区/抽屉/任务界面标签按语言切换，会话默认标题、快捷提示词、成果与笔记标题固定中文', (() => {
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
