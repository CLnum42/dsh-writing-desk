/**
 * 写作节奏与统计测试（第三批 #6）：
 * 1. 共享纯函数：日期键加减、增量记录（正向 / 回退 / 时段）、规范化、连续天数（今天未写从昨天算）、30 天数组与时段偏好；
 * 2. HTTP 集成：保存章节草稿按增量累计今日字数与章节分布；重复保存不重复计数；删字只记回退不减少今日正向；
 *    首页项目列表 / 单项目 stats 返回 todayWords 与 streakDays；writing-stats.json 落盘。
 */
import http from 'node:http'
import fs from 'node:fs'
import * as plugin from '../index.js'
import {
  localDateKey, shiftDateKey, normalizeWritingStats, recordWritingDelta,
  summarizeWritingStats, recentDateKeys, WRITING_SLOTS,
  writingHeatLevel, aggregateWritingActivity, calendarCells, WRITING_HEAT_LEVELS,
} from '../src/shared/writing-stats.js'

let passed = 0
function check(name, cond, extra) {
  if (!cond) throw new Error('FAIL: ' + name + (extra !== undefined ? ' :: ' + extra : ''))
  passed++
  console.log('ok:', name)
}
const pad = n => String(n).padStart(2, '0')
const dAt = (y, m, d, h = 10) => new Date(y, m - 1, d, h, 0, 0, 0)

/* ── 1. 纯函数 ── */
check('日期键：本地 YYYY-MM-DD 与跨月加减', localDateKey(dAt(2026, 12, 21)) === '2026-12-21' && shiftDateKey('2026-12-01', -1) === '2026-11-30' && shiftDateKey('2026-02-28', 1) === '2026-03-01' && shiftDateKey('2024-02-28', 1) === '2024-02-29')
const keys30 = recentDateKeys(dAt(2026, 12, 21), 30)
check('最近 30 天日期键：升序、末尾是今天、共 30 天', keys30.length === 30 && keys30[29] === '2026-12-21' && keys30[0] === '2026-11-22' && new Set(keys30).size === 30, keys30[0] + '..' + keys30[29])
const keys730 = recentDateKeys(dAt(2026, 12, 21), 730)
check('最近 730 天日期键：与写作活动接口上限一致', keys730.length === 730 && keys730[729] === '2026-12-21' && keys730[0] === '2024-12-22' && new Set(keys730).size === 730, keys730[0] + '..' + keys730[729])

let st = normalizeWritingStats(null)
st = recordWritingDelta(st, { delta: 120, at: dAt(2026, 12, 19, 9) })
st = recordWritingDelta(st, { delta: 80, at: dAt(2026, 12, 19, 10) })
st = recordWritingDelta(st, { delta: -30, at: dAt(2026, 12, 19, 11) })
st = recordWritingDelta(st, { delta: 220, at: dAt(2026, 12, 20, 21) })
st = recordWritingDelta(st, { delta: 50, at: dAt(2026, 12, 21, 8) })
const day19 = st.days['2026-12-19']
check('增量记录：正向累加 / 回退单记 / 保存次数', day19.added === 200 && day19.removed === 30 && day19.saves === 3, JSON.stringify(day19))
check('增量记录：按时段累计正向字数', day19.hours[9] === 120 && day19.hours[10] === 80 && day19.hours[11] === 0 && st.days['2026-12-20'].hours[21] === 220)
const zero = recordWritingDelta(st, { delta: 0, at: dAt(2026, 12, 21, 8) })
check('增量记录：delta 为 0 不写入', zero.days['2026-12-21'].saves === 1 && zero.days['2026-12-21'].added === 50)
const dirty = normalizeWritingStats({ days: { bad: { added: 5 }, '2026-12-01': { added: -9, removed: '7', hours: [1, 'x'], saves: 2 } } })
check('规范化：过滤非法日期、负数归零、24 小时数组', !dirty.days.bad && dirty.days['2026-12-01'].added === 0 && dirty.days['2026-12-01'].removed === 7 && dirty.days['2026-12-01'].hours.length === 24 && dirty.days['2026-12-01'].hours[1] === 0)

const sum = summarizeWritingStats(st, dAt(2026, 12, 21, 12))
check('汇总：今日字数与前向连续 3 天', sum.todayKey === '2026-12-21' && sum.todayWords === 50 && sum.streakDays === 3, JSON.stringify({ today: sum.todayWords, streak: sum.streakDays }))
check('汇总：近 30 天柱状数据与统计', sum.days30.length === 30 && sum.days30[29].words === 50 && sum.days30[29].isToday === true && sum.days30.find(d => d.date === '2026-12-19').words === 200 && sum.totalWords30 === 470 && sum.activeDays30 === 3, JSON.stringify({ total: sum.totalWords30, active: sum.activeDays30 }))
check('汇总：时段偏好（21 点单小时最多 → 夜晚）', sum.preferredHour === 21 && sum.preferredSlot === '夜晚 18–次日 5 点' && sum.bestHourWords === 220, JSON.stringify({ h: sum.preferredHour, s: sum.preferredSlot }))
// 今天没写：连续天数从昨天往前算
const stNoToday = normalizeWritingStats({ days: { '2026-12-20': { added: 10, hours: [] }, '2026-12-19': { added: 20, hours: [] }, '2026-12-17': { added: 5, hours: [] } } })
const sumNoToday = summarizeWritingStats(stNoToday, dAt(2026, 12, 21, 12))
check('汇总：今天没写时连续天数从昨天算（2 天，遇到断档停止）', sumNoToday.todayWords === 0 && sumNoToday.streakDays === 2, JSON.stringify(sumNoToday.streakDays))
const emptySum = summarizeWritingStats(null, dAt(2026, 12, 21, 12))
check('汇总：空数据不报错（0 字 0 天、无偏好）', emptySum.todayWords === 0 && emptySum.streakDays === 0 && emptySum.preferredSlot === '' && emptySum.preferredHour === -1 && emptySum.days30.length === 30)
check('时段分组：4 个时段覆盖全天', WRITING_SLOTS.length === 4)

/* ── 1b. 批次 5：首页写作记录（跨项目聚合 / 色阶 / 日历格） ── */
check('色阶阈值：0 / 1–199 / 200–499 / 500–999 / ≥1000 → lv0–lv4',
  writingHeatLevel(0) === 0 && writingHeatLevel(-5) === 0 && writingHeatLevel(1) === 1 && writingHeatLevel(199) === 1 &&
  writingHeatLevel(200) === 2 && writingHeatLevel(499) === 2 && writingHeatLevel(500) === 3 && writingHeatLevel(999) === 3 &&
  writingHeatLevel(1000) === 4 && writingHeatLevel(5000) === 4 && WRITING_HEAT_LEVELS.length === 5)
const aggProjects = [
  { id: 'a', name: '甲项目', stats: { days: {
    '2026-12-20': { added: 120, removed: 40, saves: 3, hours: [] },
    '2026-12-21': { added: 250, removed: 0, saves: 2, hours: [] },
    '2025-01-01': { added: 9999, removed: 0, saves: 1, hours: [] },
  } } },
  { id: 'b', name: '乙项目', archived: true, stats: { days: {
    '2026-12-20': { added: 300, removed: 10, saves: 2, hours: [] },
    '2026-12-19': { added: 0, removed: 80, saves: 1, hours: [] },
  } } },
  { id: 'c', name: '旧格式项目', stats: { days: { '2026-12-18': { added: 50 } } } },
  { id: 'd', name: '空项目', stats: null },
]
const agg = aggregateWritingActivity(aggProjects, { days: 365, today: dAt(2026, 12, 21, 12) })
check('跨项目聚合：同一天累加多项目 added，范围外日期丢弃，removed 不进入色阶基数',
  agg.range.from === '2025-12-22' && agg.range.to === '2026-12-21' && agg.range.days === 365 && agg.today === '2026-12-21' &&
  agg.activity['2026-12-20'].added === 420 && agg.activity['2026-12-20'].removed === 50 &&
  agg.activity['2026-12-21'].added === 250 && agg.activity['2026-12-19'].added === 0 && agg.activity['2025-01-01'] === undefined,
  JSON.stringify({ range: agg.range, d20: agg.activity['2026-12-20'] }))
check('跨项目聚合：byProject 只记有 added 的项目，旧格式（缺 removed/hours）兼容',
  agg.activity['2026-12-20'].byProject.a.added === 120 && agg.activity['2026-12-20'].byProject.b.added === 300 &&
  !agg.activity['2026-12-19'].byProject.b && agg.activity['2026-12-18'].added === 50 &&
  writingHeatLevel(agg.activity['2026-12-19'].added) === 0 && writingHeatLevel(agg.activity['2026-12-20'].added) === 2,
  JSON.stringify(agg.activity['2026-12-20']))
check('跨项目聚合：项目明细按 added 降序、归档标记、totals 正确',
  agg.projects.map(p => p.id).join(',') === 'a,b,c,d' && agg.projects[1].archived === true && agg.projects[0].added === 370 &&
  agg.projects[0].activeDays === 2 && agg.projects[1].added === 300 && agg.totals.added === 720 && agg.totals.activeDays === 3 && agg.totals.projects === 3,
  JSON.stringify({ projects: agg.projects, totals: agg.totals }))
const agg730 = aggregateWritingActivity([
  { id: 'x', name: '两年项目', stats: { days: { '2024-12-22': { added: 7, saves: 1 }, '2024-12-21': { added: 9, saves: 1 } } } },
], { days: 730, today: dAt(2026, 12, 21, 12) })
check('跨项目聚合：days=730 覆盖完整 730 天（旧实现被 recentDateKeys 截成 366 天）',
  agg730.range.days === 730 && agg730.range.from === '2024-12-22' && Object.keys(agg730.activity).length === 730 &&
  agg730.activity['2024-12-22'].added === 7 && agg730.activity['2024-12-21'] === undefined && agg730.totals.added === 7,
  JSON.stringify({ range: agg730.range, n: Object.keys(agg730.activity).length, old: agg730.activity['2024-12-22'] }))
// 旧版 writing-stats.json 规范化后自动兼容（没有 removed/hours 字段）
check('旧数据回填：normalizeWritingStats 对旧 day 记录补 removed/saves/hours/lastAt',
  (() => { const n = normalizeWritingStats({ days: { '2026-12-01': { added: 88 } } }); const d = n.days['2026-12-01']; return d.added === 88 && d.removed === 0 && d.saves === 0 && Array.isArray(d.hours) && d.hours.length === 24 })())
const cells = calendarCells(agg.activity, { today: '2026-12-21', weeks: 53 })
check('日历格：53 周 × 7 天 = 371 格，周一起始，最后一列是今天所在周',
  cells.length === 371 && cells[0].weekday === 0 && cells[0].week === 0 && cells[370].week === 52 && cells[370].weekday === 6 &&
  cells.find(c => c.key === '2026-12-21').isToday === true && cells.find(c => c.key === '2026-12-21').week === 52 &&
  cells.find(c => c.key === '2026-12-21').weekday === 0 && new Set(cells.map(c => c.key)).size === 371,
  JSON.stringify({ first: cells[0], last: cells[370] }))
check('日历格：今天之后标记 future 且不参与着色，今天当天 inRange',
  cells.filter(c => c.isFuture).every(c => c.inRange === false && c.added === 0 && c.level === 0) &&
  cells.find(c => c.key === '2026-12-22').isFuture === true && cells.find(c => c.key === '2026-12-21').inRange === true &&
  cells.find(c => c.key === '2026-12-20').level === 2 && cells.find(c => c.key === '2026-12-20').added === 420 &&
  cells.find(c => c.key === '2026-12-17').inRange === true && cells.find(c => c.key === '2026-12-22').inRange === false && cells.filter(c => c.inRange).length === 365,
  JSON.stringify(cells.filter(c => c.key === '2026-12-20' || c.key === '2026-12-22')))
check('日历格：空数据不报错（全部 lv0）', calendarCells(null, { today: '2026-12-21', weeks: 4 }).every(c => c.level === 0 && c.added === 0))

/* ── 2. HTTP 集成 ── */
let route = null
const fakeCtx = {
  llm: { listProviders: () => [{ id: 'mock', name: 'Mock' }], listModels: () => [{ id: 'mock-fast', name: 'Mock Fast' }] },
  effect(fn) { return fn() },
  inject(services, fn) { fn({ effect: f => f(), webServer: { register: r => { route = r; return () => {} } } }) },
}
const dataDir = '/tmp/wd-writing-stats-data'
fs.rmSync(dataDir, { recursive: true, force: true })
fs.mkdirSync(dataDir, { recursive: true })
for (const suffix of ['.git-settings.json', '.backup-settings.json']) fs.rmSync(dataDir + suffix, { force: true })
plugin.apply(fakeCtx, { dataDir, zoteroMcpUrl: 'http://127.0.0.1:23120/mcp' })
const server = http.createServer((req, res) => { route.handler(req, res) })
await new Promise(r => server.listen(0, '127.0.0.1', r))
const base = `http://127.0.0.1:${server.address().port}/api/writing-desk`
async function J(method, p, body) {
  const res = await fetch(base + p, { method, headers: body ? { 'content-type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined })
  const json = await res.json().catch(() => null)
  return { status: res.status, json }
}
try {
  const created = await J('POST', '/projects', { name: '写作统计测试' })
  const pid = created.json.project.id
  await J('PUT', `/projects/${pid}/outline`, { chapters: [
    { id: 'ch1', title: '第一章', draft: '', children: [] },
    { id: 'ch2', title: '第二章', draft: '', children: [] },
  ] })
  const s0 = await J('GET', `/projects/${pid}/stats`)
  check('接口：初始统计为 0', s0.status === 200 && s0.json.todayWords === 0 && s0.json.streakDays === 0 && s0.json.chapters.length === 2 && s0.json.chapters.every(c => c.words === 0), JSON.stringify(s0.json).slice(0, 200))

  await J('PUT', `/projects/${pid}/chapters/ch1/draft`, { draft: '一二三四五六七八九十' })
  const s1 = await J('GET', `/projects/${pid}/stats`)
  check('接口：保存第一章 +10 字，今日字数 / 章节分布 / 当天柱状同步', s1.json.todayWords === 10 && s1.json.chapters.find(c => c.id === 'ch1').words === 10 && s1.json.days30[29].words === 10 && s1.json.days30[29].date === s1.json.todayKey && s1.json.activeDays30 === 1, JSON.stringify({ today: s1.json.todayWords, ch: s1.json.chapters, last: s1.json.days30[29] }))
  const hourNow = new Date().getHours()
  check('接口：记录当前小时的写作字数是 10', s1.json.hours[hourNow] === 10, JSON.stringify({ hourNow, val: s1.json.hours[hourNow] }))

  await J('PUT', `/projects/${pid}/chapters/ch1/draft`, { draft: '一二三四五六七八九十甲乙丙丁戊己庚辛壬癸子丑寅卯辰' })
  const s2 = await J('GET', `/projects/${pid}/stats`)
  check('接口：同一章续写 +15 字（今日 25 字）', s2.json.todayWords === 25 && s2.json.chapters.find(c => c.id === 'ch1').words === 25, JSON.stringify(s2.json.todayWords))

  await J('PUT', `/projects/${pid}/chapters/ch1/draft`, { draft: '一二三四五六七八九十甲乙丙丁戊己庚辛壬癸子丑寅卯辰' })
  const s2b = await J('GET', `/projects/${pid}/stats`)
  check('接口：内容没变的重复保存不重复计数', s2b.json.todayWords === 25, JSON.stringify(s2b.json.todayWords))

  await J('PUT', `/projects/${pid}/chapters/ch2/draft`, { draft: '第二章的二三四五六七八九十字数一共二十字' })
  const s3 = await J('GET', `/projects/${pid}/stats`)
  check('接口：第二章 +20 字（今日 45 字）', s3.json.todayWords === 45 && s3.json.chapters.find(c => c.id === 'ch2').words === 20, JSON.stringify({ today: s3.json.todayWords, ch2: s3.json.chapters[1] }))

  await J('PUT', `/projects/${pid}/chapters/ch1/draft`, { draft: '一二三四五' })
  const s4 = await J('GET', `/projects/${pid}/stats`)
  check('接口：删字只减章节字数不冲掉今日正向字数', s4.json.todayWords === 45 && s4.json.chapters.find(c => c.id === 'ch1').words === 5 && s4.json.days30[29].removed === 20, JSON.stringify({ today: s4.json.todayWords, ch1: s4.json.chapters[0], removed: s4.json.days30[29].removed }))

  const list = await J('GET', '/projects')
  const pList = list.json.projects.find(p => p.id === pid)
  check('首页项目列表带 todayWords / streakDays', pList && pList.todayWords === 45 && pList.streakDays === 1, JSON.stringify(pList && { today: pList.todayWords, streak: pList.streakDays }))
  const one = await J('GET', `/projects/${pid}`)
  check('打开项目 stats 也带 todayWords / streakDays', one.json.stats.todayWords === 45 && one.json.stats.streakDays === 1, JSON.stringify(one.json.stats))
  const pdir = fs.readdirSync(`${dataDir}/projects`, { withFileTypes: true })
    .filter(e => e.isDirectory() && !e.name.startsWith('.'))
    .map(e => `${dataDir}/projects/${e.name}`)
    .find(d => { try { return JSON.parse(fs.readFileSync(`${d}/project.json`, 'utf8')).id === pid } catch { return false } })
  const file = `${pdir}/writing-stats.json`
  check('writing-stats.json 已落盘', fs.existsSync(file) && Object.values(JSON.parse(fs.readFileSync(file, 'utf8')).days)[0].added === 45, fs.existsSync(file) ? fs.readFileSync(file, 'utf8').slice(0, 160) : 'missing')
  const miss = await J('GET', '/projects/p_missing/stats')
  check('不存在的项目返回 404', miss.status === 404)

  // 批次 5：首页写作记录接口（跨项目聚合）
  const p2 = (await J('POST', '/projects', { name: '写作统计测试二' })).json.project.id
  await J('PUT', `/projects/${p2}/outline`, { chapters: [{ id: 'c1', title: '第一章', draft: '', children: [] }] })
  await J('PUT', `/projects/${p2}/chapters/c1/draft`, { draft: '字'.repeat(300) })
  const wa = await J('GET', '/data/writing-activity?days=365')
  const todayK = localDateKey(new Date())
  check('接口：GET /data/writing-activity 跨项目聚合今日字数与项目明细',
    wa.status === 200 && wa.json.today === todayK && wa.json.range.days === 365 &&
    wa.json.activity[todayK].added === 345 && wa.json.activity[todayK].byProject[pid].added === 45 && wa.json.activity[todayK].byProject[p2].added === 300 &&
    wa.json.totals.added === 345 && wa.json.totals.projects === 2 && wa.json.projects.length >= 2,
    JSON.stringify({ today: wa.json.activity && wa.json.activity[todayK], totals: wa.json.totals, n: wa.json.projects && wa.json.projects.length }))
  const waDays = await J('GET', '/data/writing-activity?days=9999')
  const waMin = await J('GET', '/data/writing-activity?days=-5')
  check('接口：days 夹在 1..730', waDays.status === 200 && waDays.json.range.days === 730 && waMin.status === 200 && waMin.json.range.days === 1, JSON.stringify([waDays.json.range, waMin.json.range]))
  const waBad = await J('GET', '/data/writing-activity?days=abc')
  check('接口：非法 days 回落默认 365', waBad.status === 200 && waBad.json.range.days === 365)
} finally {
  await new Promise(r => server.close(r))
}

console.log(`\nwriting stats ok（${passed} 项）`)
