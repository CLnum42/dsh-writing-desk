#!/usr/bin/env node
/* 语义多语言资源与运行时测试：词典一致性、ICU 格式化、引用闭环、试点零裸串门禁、宿主 ctx.locale 桥。 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const localeDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'src/locales')
const ZH_CN_MESSAGES = {}, EN_MESSAGES = {}
const crossFileDup = []
async function loadLocaleSet(prefix, target) {
  for (const fn of fs.readdirSync(localeDir).filter(f => f.startsWith(prefix) && f.endsWith('.js')).sort()) {
    const fileUrl = new URL('../src/locales/' + fn, import.meta.url).href
    const mod = await import(fileUrl)
    const dict = Object.values(mod)[0]
    for (const [k, v] of Object.entries(dict)) {
      if (Object.prototype.hasOwnProperty.call(target, k)) crossFileDup.push(`${fn}:${k}`)
      target[k] = v
    }
  }
}
await loadLocaleSet('zh-', ZH_CN_MESSAGES)
await loadLocaleSet('en-', EN_MESSAGES)
import { validateIcuTemplate, formatIcuMessage } from '../src/shared/i18n-icu.js'
import {
  t, setLocale, getLocale, i18nMissingKeys,
  registerLocaleMessages, attachHostLocale, hostActiveLocaleId,
  resolveEffectiveLocale, syncHostLocaleDictionaries,
} from '../src/shared/i18n.js'
import { scanUiStrings, findResidualChineseLiterals } from './i18n-ui-guard.mjs'

const dir = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(dir, '..')
const clientDir = path.join(root, 'src/client')
let fails = 0, total = 0
function check(name, cond, detail) {
  total++
  if (cond) { console.log('ok   ' + name); return }
  fails++
  console.error('FAIL ' + name + (detail !== undefined ? '\n     got: ' + JSON.stringify(detail) : ''))
}

const SEM_KEY_RE = /^[a-z][A-Za-z0-9]*(?:\.[A-Za-z0-9]+)+$/
const CJK_RE = /[\u4e00-\u9fff]/
const EN_FULLWIDTH_RE = /[\u3000-\u303f\uff01-\uff60\uffe0-\uffe6]/
const eqArr = (a, b) => a.length === b.length && a.every((x, i) => x === b[i])

registerLocaleMessages('zh-CN', ZH_CN_MESSAGES)
registerLocaleMessages('en', EN_MESSAGES)

/* 1) 词典结构与一致性 */
check('语言资源文件跨文件无重复 key（避免合并覆盖静默丢词）', crossFileDup.length === 0, crossFileDup)
const zk = Object.keys(ZH_CN_MESSAGES).sort()
const ek = Object.keys(EN_MESSAGES).sort()
check('语义 key 全部为点分小驼峰 ID，zh-CN 与 en 键集合完全一致',
  zk.length > 150 && zk.every(k => SEM_KEY_RE.test(k)) && eqArr(zk, ek),
  { zhCount: zk.length, enCount: ek.length, onlyZh: zk.filter(k => !ek.includes(k)), onlyEn: ek.filter(k => !zk.includes(k)) })

const badVal = zk.filter(k => typeof ZH_CN_MESSAGES[k] !== 'string' || !ZH_CN_MESSAGES[k].trim() || typeof EN_MESSAGES[k] !== 'string' || !EN_MESSAGES[k].trim())
const enCjk = ek.filter(k => CJK_RE.test(EN_MESSAGES[k]) || EN_FULLWIDTH_RE.test(EN_MESSAGES[k]))
check('词条值均为非空字符串，英文词条零汉字（不夹带中文片段）', badVal.length === 0 && enCjk.length === 0, { badVal, enCjk })

const icuBad = []
const argMismatch = []
for (const k of zk) {
  try {
    const vz = validateIcuTemplate(ZH_CN_MESSAGES[k])
    const ve = validateIcuTemplate(EN_MESSAGES[k])
    if (!eqArr(vz.names, ve.names)) argMismatch.push(k)
  } catch (e) { icuBad.push(`${k}: ${e.message}`) }
}
check('全部词条通过 ICU 模板校验，且中英文占位符名集合一致', icuBad.length === 0 && argMismatch.length === 0, { icuBad, argMismatch })

/* 2) ICU 格式化单元测试 */
check('ICU 复数：=0 精确分支优先，one / other 类别正确，# 渲染千分位数字',
  formatIcuMessage('{n, plural, =0 {No sections} one {# section} other {# sections}}', { n: 0 }, 'en') === 'No sections' &&
  formatIcuMessage('{n, plural, =0 {No sections} one {# section} other {# sections}}', { n: 1 }, 'en') === '1 section' &&
  formatIcuMessage('{n, plural, =0 {No sections} one {# section} other {# sections}}', { n: 12345 }, 'en') === '12,345 sections' &&
  formatIcuMessage('{n, plural, one {# 节} other {# 节}}', { n: 3 }, 'zh-CN') === '3 节')

check('ICU number / 嵌套消息 / select 分支与 other 回退',
  formatIcuMessage('{words, number} 字', { words: 1234567 }, 'zh-CN') === '1,234,567 字' &&
  formatIcuMessage('{n, plural, other {{name} has {n, number} words}}', { n: 1200, name: 'Ch1' }, 'en') === 'Ch1 has 1,200 words' &&
  formatIcuMessage('{kind, select, a {Alpha} b {Beta} other {Other}}', { kind: 'b' }, 'en') === 'Beta' &&
  formatIcuMessage('{kind, select, a {Alpha} b {Beta} other {Other}}', { kind: 'z' }, 'en') === 'Other')

check('ICU 缺变量保留占位符，英文撇号按普通字符原样保留',
  formatIcuMessage("Don't {action} {missing}", { action: 'stop' }, 'en') === "Don't stop {missing}" &&
  formatIcuMessage('{name}', { name: null }, 'en') === '')

const throwsSyntax = tpl => { try { validateIcuTemplate(tpl); return false } catch (e) { return e instanceof SyntaxError } }
check('ICU 非法模板抛 SyntaxError（缺 other、括号不配对、未知类型、重复分支键）',
  throwsSyntax('{n, plural, one {x}}') &&
  throwsSyntax('{n, plural, other {x}') &&
  throwsSyntax('plain } text') &&
  throwsSyntax('{n, date, short {x}}') &&
  throwsSyntax('{n, plural, one {a} one {b} other {c}}'))

/* 3) 运行时 t() 语义分支：英文回退、缺 key 返回 key、不走 polishEn */
setLocale('en')
registerLocaleMessages('en', { 'test.onlyEn': '{n, plural, one {# item} other {# items}}' })
const enOut = t('shell.brand')
const fallbackOut = t('test.onlyEn', { n: 2 })
setLocale('zh-CN')
const zhOut = t('shell.brand')
const fallbackInZh = t('test.onlyEn', { n: 1 })
const missKey = t('test.definitelyMissingKey', null, 'unit')
check('语义 t()：按当前语言查表、zh 缺词回退英文（英文模板仍按英文格式化）、不走旧单复数改写',
  enOut === 'Writing Desk' && zhOut === '写作台' && fallbackOut === '2 items' && fallbackInZh === '1 item')
check('语义 t()：完全缺失时返回 key 本身并记入 missingKeys（绝不回退中文原文）',
  missKey === 'test.definitelyMissingKey' && i18nMissingKeys().some(x => x.includes('test.definitelyMissingKey')))

/* 4) 源码引用闭环 + 试点零裸串门禁 */
const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(en => en.isDirectory() ? walk(path.join(d, en.name)) : [path.join(d, en.name)])
const editorDir = path.join(root, 'src', 'editor')
const clientText = [...walk(clientDir), ...walk(editorDir)].filter(f => f.endsWith('.js')).map(f => fs.readFileSync(f, 'utf8')).join('\n')
const referencedInClient = k => clientText.includes(`'${k}'`) || clientText.includes(`"${k}"`)
const unreferenced = zk.filter(k => !referencedInClient(k))

const trRe = /\b(?:tr|etr)\(\s*'([^']+)'/g
const missingInDict = new Set()
let m
while ((m = trRe.exec(clientText))) {
  if (SEM_KEY_RE.test(m[1]) && !(m[1] in ZH_CN_MESSAGES)) missingInDict.add(m[1])
}
check('源码所有语义 tr(key) 都在两份词典中登记，且词典无零引用死键（含 labelKey 等字符串引用）',
  unreferenced.length === 0 && missingInDict.size === 0, { unreferenced, missing: [...missingInDict] })

const PILOT_CLEAN_FILES = [
  '15-actions-ai.js',
  '15e-ai-preview-undo.js',
  '151-actions-ai.js',
  '15a-actions-ai-p1.js',
  '15b-actions-ai-p2.js',
  '15c-actions-meta-ai.js',
  '15d-actions-writing-ai.js',
  '19k-ai-popover.js',
  '19q-ai-writing.js',
  '19z-ai-workspace.js',
  '19z1-ai-workspace.js',
  '19z2-ai-workspace.js',
  '19z3-ai-workspace.js',
  '19z4-ai-workspace.js',
  '19zh-ai-studio-center.js',
  '19zf-ai-studio.js',
  '19v-ai-chat.js',
  '19v1-ai-chat.js',
  '19y-ai-tasks.js',
  '143-revision-checklist.js',
  '19ud-text-lint.js',
  '19ue-inline-lint.js',
  '19pa-comments.js',
  '19pa1-comments.js',
  '17-actions-export.js',
  '171-actions-export.js',
  '16-actions-versions.js',
  '16a-version-compare-view.js',
  '16b-version-compare.js',
  '19f-render-history.js',
  '18c-style-profile.js',
  '20d-project-overview.js',
  '12b-cite-picker.js',
  '14b-note-insert.js',
  '19c-render-editor.js',
  '19j-selection-toolbar.js',
  '19q-editor-chrome.js',
  '19q-paper-flow.js',
  '19r-body-flow.js',
  '19r1-body-flow.js',
  '19r2-body-cites.js',
  '19t-rich-editor.js',
  '19u1-rich-chapter.js',
  '19ua-rich-pops.js',
  '19ua1-rich-pops.js',
  '19ua2-anno-picker.js',
  '19ub-rich-tools.js',
  '19ub1-rich-tools.js',
  '19ub2-rich-tools.js',
  '19uc-rich-inline-cite.js',
  '13-actions-outline.js',
  '13b-actions-manuscript-import.js',
  '19b-render-outline.js',
  '19n-organize-board.js',
  '19n0-organize-board.js',
  '19n1-organize-board.js',
  '19n2-pane-filter.js',
  '19na-board-plan-rich.js',
  '19na1-board-plan-rich.js',
  '19na2-board-plan-rich.js',
  '19na3-board-plan-rich.js',
  '05-modal.js',
  '18b-settings.js',
  '18b1-settings.js',
  '18b2-settings.js',
  '18b3-settings.js',
  '18b4-settings-embedding.js',
  '08-actions-projects.js',
  '19a-render-shell.js',
  '19a1-render-shell.js',
  '19s-workflow-nav.js',
  '19wa-writing-calendar.js',
  '20-render-root.js',
  '09-actions-notes.js',
  '09a-note-render.js',
  '09b-note-colors.js',
  '11-actions-files.js',
  '11b-import-panel.js',
  '12-actions-refs.js',
  '14-actions-materials.js',
  '141-actions-materials.js',
  '142-annotation-excerpt.js',
  '14a-actions-note-tags.js',
  '14c-zotero-shots.js',
  '19d-render-materials.js',
  '19d1-render-materials.js',
  '19d2-render-materials.js',
  '19e-render-library.js',
  '19e1-render-library.js',
  '19e2-render-library.js',
  '19e3-render-library.js',
  '19g-render-lib-detail.js',
  '19g1-render-lib-detail.js',
  '19g2-render-lib-detail.js',
  '19g21-render-lib-detail.js',
  '19g3-render-lib-detail.js',
  '19g4-render-lib-detail.js',
  '19g5-render-lib-detail.js',
  '19p-zotero-sync.js',
  '20e2-book-search-preview.js',
  '07e-data-location.js',
  '18-actions-trash.js',
  '20b-shortcuts.js',
  '20c-quick-jump.js',
  '20e-book-search.js',
  '19m-zotero-picker.js',
  '19o-source-locate.js',
  '19w-writing-stats.js',
  '19zc-material-peek.js',
  '19zd-reference-peek.js',
  '19zd1-detail-drawer.js',
  '19ze-library-chats.js',
  '19ze1-library-chats.js',
  '02-dom.js',
  '03-api.js',
  '04-state.js',
  '041-state.js',
  '04b-revision-core.js',
  '06-save-queue.js',
  '07-bootstrap.js',
  '07d-pane-search.js',
  '10-actions-open.js',
  '18d-render-actions.js',
  '19a5-writing-return.js',
  '19i-pane-resize.js',
  '19x-focus-plus.js',
  '21-mount.js',

]
const legacyTrRe = /\btr\(\s*['"][^'"]*[\u4e00-\u9fff][^'"]*['"]/g
const pilotDirty = PILOT_CLEAN_FILES.map(f => {
  const code = fs.readFileSync(path.join(clientDir, f), 'utf8')
  const legacyTr = (code.match(legacyTrRe) || []).filter(x => !x.includes('简体中文'))
  return { file: f, residual: findResidualChineseLiterals(code), legacyTr }
}).filter(x => x.residual.length > 0 || x.legacyTr.length > 0)
check('已迁全净业务域文件全量中文字面量与中文原文 tr() 零残留（排除 keywords/nativeName/value 枚举与 includes 参数）',
  pilotDirty.length === 0, pilotDirty)
const NO_DOM_PATCH_FILES = [
  '143-revision-checklist.js',
  '19ud-text-lint.js',
  '19ue-inline-lint.js',
  '19pa-comments.js',
  '19pa1-comments.js',
  '17-actions-export.js',
  '171-actions-export.js',
  '16-actions-versions.js',
  '16a-version-compare-view.js',
  '16b-version-compare.js',
  '19f-render-history.js',
  '18c-style-profile.js',
  '20d-project-overview.js',
  '15-actions-ai.js',
  '15e-ai-preview-undo.js',
  '151-actions-ai.js',
  '15a-actions-ai-p1.js',
  '15b-actions-ai-p2.js',
  '15c-actions-meta-ai.js',
  '15d-actions-writing-ai.js',
  '19k-ai-popover.js',
  '19q-ai-writing.js',
  '19z-ai-workspace.js',
  '19z1-ai-workspace.js',
  '19z2-ai-workspace.js',
  '19z3-ai-workspace.js',
  '19z4-ai-workspace.js',
  '19zh-ai-studio-center.js',
  '19zf-ai-studio.js',
  '19v-ai-chat.js',
  '19v1-ai-chat.js',
  '19y-ai-tasks.js',
  '20e2-book-search-preview.js',
  '07e-data-location.js',
  '18-actions-trash.js',
  '20b-shortcuts.js',
  '20c-quick-jump.js',
  '20e-book-search.js',
  '19m-zotero-picker.js',
  '19o-source-locate.js',
  '19w-writing-stats.js',
  '19zc-material-peek.js',
  '19zd-reference-peek.js',
  '19zd1-detail-drawer.js',
  '19ze-library-chats.js',
  '19ze1-library-chats.js',
  '02-dom.js',
  '03-api.js',
  '04-state.js',
  '041-state.js',
  '04b-revision-core.js',
  '06-save-queue.js',
  '07-bootstrap.js',
  '07d-pane-search.js',
  '10-actions-open.js',
  '18d-render-actions.js',
  '19a5-writing-return.js',
  '19i-pane-resize.js',
  '19x-focus-plus.js',
  '21-mount.js',
  '05-modal.js',
  '18b3-settings.js',
  '18b4-settings-embedding.js',
  '19a-render-shell.js',
  '19e-render-library.js',
  '19u1-rich-chapter.js',
  '19ua1-rich-pops.js',
  '19ub1-rich-tools.js',
  '20-render-root.js',

]
const domPatched = NO_DOM_PATCH_FILES.filter(f => fs.readFileSync(path.join(clientDir, f), 'utf8').includes('applyI18nDom('))
check('已迁全净业务域文件不调用 applyI18nDom 兜底翻译', domPatched.length === 0, domPatched)

/* 5) 宿主 ctx.locale 桥：attach / active / resolve / 幂等 register / 不调用宿主 setLocale */
function makeMockHostLocale(initialActive) {
  let active = initialActive
  const catalogs = new Map()
  const listeners = new Set()
  let setLocaleCalls = 0
  const keyOf = (ns, loc) => `${ns}::${String(loc).toLowerCase()}`
  return {
    catalogs,
    get setLocaleCalls() { return setLocaleCalls },
    setActive(v) { active = v; for (const fn of [...listeners]) fn() },
    getSnapshot() { return { active, locales: ['zh', 'en'], revision: 1 } },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) },
    register(ns, loc, dict) {
      const k = keyOf(ns, loc)
      if (catalogs.has(k)) throw new Error('duplicate locale registration: ' + k)
      catalogs.set(k, dict)
      for (const fn of [...listeners]) fn()
      let done = false
      return () => { if (!done) { done = true; catalogs.delete(k) } }
    },
    setLocale() { setLocaleCalls++; throw new Error('must not write host locale.preference') },
  }
}

const mockHost = makeMockHostLocale('zh-CN')
const attachedActive = attachHostLocale(mockHost)
const autoZh = resolveEffectiveLocale('auto', 'en')
mockHost.setActive('en')
const autoEn = resolveEffectiveLocale('auto', 'zh-CN')
mockHost.setActive('ja')
const autoJa = resolveEffectiveLocale('auto', 'zh-CN')
const overrideZh = resolveEffectiveLocale('zh-CN', 'en')
const overrideEn = resolveEffectiveLocale('en', 'zh-CN')
check('宿主语言解析：auto 跟随宿主（zh*→zh-CN，其它→en），显式 zh-CN / en 覆盖优先，active 读取正确',
  attachedActive === 'zh-CN' && hostActiveLocaleId() === 'ja' &&
  autoZh === 'zh-CN' && autoEn === 'en' && autoJa === 'en' && overrideZh === 'zh-CN' && overrideEn === 'en')

const reg1 = syncHostLocaleDictionaries()
const reg2 = syncHostLocaleDictionaries()
const registeredSizes = { zh: Object.keys(mockHost.catalogs.get('writingDesk::zh') || {}).length, en: Object.keys(mockHost.catalogs.get('writingDesk::en') || {}).length }
mockHost.setActive('en')
mockHost.setActive('en') // 第二次注册后再触发，确认订阅端不会因重注册重复触发改写
const attachNull = attachHostLocale(null)
const detachedActive = hostActiveLocaleId()
const fallbackNoHostZh = resolveEffectiveLocale('auto', 'zh-CN')
const fallbackNoHostEn = resolveEffectiveLocale('auto', 'en')
check('宿主词典注册幂等（先 dispose 再 register，不抛重复注册错），detach 清理登记且不触碰宿主 setLocale',
  reg1 === true && reg2 === true && registeredSizes.zh === zk.length && registeredSizes.en === ek.length + 1 &&
  mockHost.catalogs.size === 0 && attachNull === '' && detachedActive === '' &&
  fallbackNoHostZh === 'zh-CN' && fallbackNoHostEn === 'en' && mockHost.setLocaleCalls === 0)

console.log(fails ? `\ni18n-locales failed: ${fails} / ${total}` : `\ni18n-locales ok（${total} 项，语义 key ${zk.length} 个）`)
process.exit(fails ? 1 : 0)
