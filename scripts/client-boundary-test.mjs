// 客户端架构边界护栏（纯 Node，无需浏览器）：
//   1) 渲染层 src/client/19*.js 不直接调用 api() / postSse()，接口调用统一走动作层；
//   2) 除 04-state.js 外，不直接赋值或变更 S.data.outline / S.data.notes，统一走状态 setter；
//   3) 模块级 let / var 仅允许白名单内的挂载生命周期 / 核心运行时句柄，且白名单不能留过期项；
//   4) 状态里的回调字段不再用 typeof … === 'function' 探测。
//
// 运行：node scripts/client-boundary-test.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const clientDir = path.join(root, 'src', 'client')
const editorDir = path.join(root, 'src', 'editor')
const clientFiles = fs.readdirSync(clientDir).filter(n => n.endsWith('.js') && !n.includes('styles')).sort()

let total = 0
let fails = 0
function check(name, cond, detail) {
  total++
  if (cond) { console.log('ok   ' + name); return }
  fails++
  console.error('FAIL ' + name + (detail ? '\n     ' + detail : ''))
}
function lineOf(src, index) {
  return src.slice(0, index).split('\n').length
}

/* ───────── 1) 渲染层不得直连接口 ───────── */
{
  const renderFiles = clientFiles.filter(n => /^19.*\.js$/.test(n))
  const offenders = []
  for (const name of renderFiles) {
    const src = fs.readFileSync(path.join(clientDir, name), 'utf8')
    for (const m of src.matchAll(/\b(?:api|postSse)\s*\(/g)) {
      offenders.push(`${name}:${lineOf(src, m.index)} 直接调用 ${m[0].trim()}`)
    }
  }
  check('渲染层 19*.js 不直接调用 api() / postSse()', offenders.length === 0, offenders.slice(0, 8).join('\n     '))
}

/* ───────── 2) S.data.outline / S.data.notes 只能经 04-state.js setter 写入 ───────── */
{
  const offenders = []
  const pat = /S\.data\.(outline|notes)\s*(\[[^\]]*\])?\s*=(?!=)|S\.data\.(outline|notes)\.(push|unshift|splice|sort|reverse|pop|shift)\s*\(/g
  for (const name of clientFiles) {
    if (name === '04-state.js') continue
    const src = fs.readFileSync(path.join(clientDir, name), 'utf8')
    for (const m of src.matchAll(pat)) {
      offenders.push(`${name}:${lineOf(src, m.index)} ${m[0].trim()}`)
    }
  }
  check('除 04-state.js 外不直接写 S.data.outline / S.data.notes', offenders.length === 0, offenders.slice(0, 8).join('\n     '))
}

/* ───────── 3) 模块级可变状态白名单 ───────── */
const MODULE_LET_WHITELIST = {
  '04-state.js': {
    reason: '核心运行时句柄：根节点 / 销毁标记 / 保存防抖与脏标记 / toast 定时器（不承载界面数据）',
    names: ['rootEl', 'disposed', 'saveTimer', 'saveDirty', 'toastTimer'],
  },
  '07e-data-location.js': {
    reason: '宿主集成句柄：只保存插件 ctx，按需读取 uiWorkspace 的原生目录选择服务（不承载界面数据）',
    names: ['hostWorkspaceCtx'],
  },
  '21-mount.js': {
    reason: '挂载生命周期句柄：主题与布局观察器 / resize 与时段主题定时器 / 媒体查询监听 / 宿主侧栏状态 / 按需注入的样式节点',
    names: ['injectedStyleEl', 'accentObserver', 'themeObserver', 'timeThemeTimer', 'onTimeThemeVisibility', 'hostThemeMediaQuery', 'onHostThemeMediaChange', 'accentMediaQuery', 'onAccentMediaChange', 'hostLayout', 'autoCollapsedHostSidebar', 'hostSidebarObserver', 'resizeTimer', 'resizeObserver', 'bodyScrollActiveEl', 'bodyScrollCleanupTimer'],
  },
  '20c-tooltip.js': {
    reason: '统一 tooltip 单例句柄：同一时刻只显示一个浮层（锚点 / 文案 / 延迟定时器 / 绑定标记与 aria 还原记录），不承载业务状态',
    names: ['tooltipEl', 'tooltipAnchor', 'tooltipTitle', 'tooltipTimer', 'tooltipBound', 'tooltipPrevAria', 'tooltipHadAria', 'tooltipLastInput'],
  },
  '19zz-overscroll.js': {
    reason: '滚动回弹的瞬时动画句柄：当前拉伸容器 / 显示位移与 raw 过界量 / 起始 scrollTop / 时间戳 / 定时器与 rAF 句柄 / 滚轮余波识别（不承载界面数据，归位即清空）',
    names: ['ovsEl', 'ovsY', 'ovsRaw', 'ovsPending', 'ovsTop', 'ovsStamp', 'ovsIdleTimer', 'ovsFrame', 'ovsTailHost', 'ovsTailUntil', 'ovsPeakAbs', 'ovsPeakAt', 'ovsVel', 'ovsEvSmooth', 'ovsEvSmoothPeak', 'ovsStreamLen', 'ovsTailRise', 'ovsTailPend', 'ovsTailPeak'],
  },
  'src/editor/caption-edit.js': {
    reason: '编辑器浮层挂载句柄：当前打开的 caption 编辑浮层',
    names: ['activeCaption'],
  },
}

function topLevelLets(src) {
  const found = new Map() // name -> line
  let depth = 0
  let line = 1
  let lineStart = 0
  let mode = null
  for (let i = 0; i < src.length; i++) {
    const c = src[i]
    if (c === '\n') {
      if (mode === 'line') mode = null
      line++
      lineStart = i + 1
      continue
    }
    if (mode === 'line') continue
    if (mode === 'block') {
      if (c === '*' && src[i + 1] === '/') { mode = null; i++ }
      continue
    }
    if (mode) {
      if (c === '\\') { i++; continue }
      if (c === mode) mode = null
      continue
    }
    if (c === '/' && src[i + 1] === '/') { mode = 'line'; i++; continue }
    if (c === '/' && src[i + 1] === '*') { mode = 'block'; i++; continue }
    if (c === "'" || c === '"' || c === '`') { mode = c; continue }
    if (c === '{') { depth++; continue }
    if (c === '}') { depth--; continue }
    if (depth === 0 && src.slice(lineStart, i).trim() === '') {
      const m = /^(let|var)\s+([A-Za-z_$][\w$]*)/.exec(src.slice(i))
      if (m) found.set(m[2], line)
    }
  }
  return found
}

{
  const unknown = []
  const seenByFile = {}
  for (const name of clientFiles) {
    const src = fs.readFileSync(path.join(clientDir, name), 'utf8')
    for (const [v, ln] of topLevelLets(src)) {
      seenByFile[name] = seenByFile[name] || new Set()
      seenByFile[name].add(v)
      if (!(MODULE_LET_WHITELIST[name] && MODULE_LET_WHITELIST[name].names.includes(v))) {
        unknown.push(`${name}:${ln} 模块级 let/var ${v}`)
      }
    }
  }
  const editorFile = path.join(editorDir, 'caption-edit.js')
  if (fs.existsSync(editorFile)) {
    const src = fs.readFileSync(editorFile, 'utf8')
    for (const [v, ln] of topLevelLets(src)) {
      seenByFile['src/editor/caption-edit.js'] = seenByFile['src/editor/caption-edit.js'] || new Set()
      seenByFile['src/editor/caption-edit.js'].add(v)
      if (!(MODULE_LET_WHITELIST['src/editor/caption-edit.js'] && MODULE_LET_WHITELIST['src/editor/caption-edit.js'].names.includes(v))) {
        unknown.push(`src/editor/caption-edit.js:${ln} 模块级 let/var ${v}`)
      }
    }
  }
  check('模块级 let/var 全部落在带理由的白名单内', unknown.length === 0, unknown.slice(0, 8).join('\n     '))
  const stale = []
  for (const [file, cfg] of Object.entries(MODULE_LET_WHITELIST)) {
    const seen = seenByFile[file] || new Set()
    for (const v of cfg.names) {
      if (!seen.has(v)) stale.push(`${file} 白名单过期：${v}`)
    }
  }
  check('模块级 let/var 白名单无过期项', stale.length === 0, stale.join('\n     '))
}

/* ───────── 4) 状态回调字段不再用 typeof 探测 ───────── */
{
  const offenders = []
  for (const name of clientFiles) {
    const src = fs.readFileSync(path.join(clientDir, name), 'utf8')
    for (const m of src.matchAll(/typeof\s+S\.transient\.[\w.]*(?:get|add|_paint|Refresh|Closer|Cleanup)\s*[!=]==\s*['"]function['"]/g)) {
      offenders.push(`${name}:${lineOf(src, m.index)} ${m[0]}`)
    }
  }
  check('S.transient 回调 / 方法字段不再用 typeof … === \'function\' 探测', offenders.length === 0, offenders.slice(0, 8).join('\n     '))
}

/* ───────── 5) 21-mount 卸载清理：定时器 / 捕获监听 / 媒体查询监听都要摘掉 ───────── */
{
  const src = fs.readFileSync(path.join(clientDir, '21-mount.js'), 'utf8')
  const at = src.indexOf('dispose() {')
  const disposeSrc = at >= 0 ? src.slice(at) : ''
  check('卸载清理：清时段主题定时器与 visibilitychange / scroll 捕获 / 媒体查询监听',
    disposeSrc.includes('disposeTimeThemeWatch()')
      && disposeSrc.includes("document.removeEventListener('scroll', onBodyScrollCapture, true)")
      && disposeSrc.includes("hostThemeMediaQuery.removeEventListener('change', onHostThemeMediaChange)")
      && disposeSrc.includes("accentMediaQuery.removeEventListener('change', onAccentMediaChange)")
      && disposeSrc.includes('clearTimeout(bodyScrollCleanupTimer)')
      && src.includes("document.addEventListener('scroll', onBodyScrollCapture, true)")
      && src.includes("document.addEventListener('visibilitychange', onTimeThemeVisibility)"),
    disposeSrc.slice(0, 200))
  check('卸载清理：清章节会话计时器与全稿重算防抖',
    /writingSession[\s\S]{0,120}clearInterval|clearInterval\(S\.transient\.writingSession\.timer\)/.test(disposeSrc)
      && disposeSrc.includes('S.transient.writingSession = {')
      && disposeSrc.includes('clearTimeout(S.transient.heavyMetaTimer)'),
    disposeSrc.slice(0, 300))
}

if (fails > 0) {
  console.error(`\n${fails} 项失败 / 共 ${total} 项`)
  process.exit(1)
}
console.log(`\nclient boundary ok（${total} 项）`)
