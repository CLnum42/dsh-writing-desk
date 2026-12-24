/* ───────────────────────── 写作节奏与统计（服务端与客户端共用纯函数） ─────────────────────────
 * 存储形态（项目目录 writing-stats.json）：
 *   { schema: 1, days: { 'YYYY-MM-DD': { added, removed, saves, hours: [24 个数字], lastAt } } }
 * added / removed 都是「保存时正文字数的正向增量 / 回退量（取正）」，hours 按本地小时累计正向增量。
 * 所有日期、时段都按设备本地时间计算。
 */

export const WRITING_STATS_SCHEMA = 1
export const WRITING_STATS_KEEP_DAYS = 400

/** 本地日期键 YYYY-MM-DD。 */
export function localDateKey(d = new Date()) {
  const dt = d instanceof Date ? d : new Date(d)
  if (Number.isNaN(dt.getTime())) return ''
  const y = dt.getFullYear()
  const m = String(dt.getMonth() + 1).padStart(2, '0')
  const day = String(dt.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function localHourOf(d = new Date()) {
  const dt = d instanceof Date ? d : new Date(d)
  if (Number.isNaN(dt.getTime())) return 0
  return dt.getHours()
}

/** 日期键加减天数（按本地正午计算，避开夏令时边界）。 */
export function shiftDateKey(key, offsetDays) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key || ''))
  if (!m) return ''
  const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0, 0)
  dt.setDate(dt.getDate() + Number(offsetDays || 0))
  return localDateKey(dt)
}

/** 把磁盘上的原始 JSON 读成规范形态（容错旧字段 / 非法值）。 */
export function normalizeWritingStats(raw) {
  const days = {}
  const src = raw && typeof raw === 'object' && raw.days && typeof raw.days === 'object' ? raw.days : {}
  for (const [key, val] of Object.entries(src)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || !val || typeof val !== 'object') continue
    const hours = new Array(24).fill(0)
    if (Array.isArray(val.hours)) {
      for (let i = 0; i < 24; i++) hours[i] = Math.max(0, Math.round(Number(val.hours[i]) || 0))
    }
    days[key] = {
      added: Math.max(0, Math.round(Number(val.added) || 0)),
      removed: Math.max(0, Math.round(Number(val.removed) || 0)),
      saves: Math.max(0, Math.round(Number(val.saves) || 0)),
      hours,
      lastAt: typeof val.lastAt === 'string' ? val.lastAt : '',
    }
  }
  return { schema: WRITING_STATS_SCHEMA, days }
}

/** 记一次保存增量：delta > 0 计入今日正向字数与该小时；delta < 0 计入回退量；delta === 0 不记。返回新对象。 */
export function recordWritingDelta(raw, { delta, at } = {}) {
  const stats = normalizeWritingStats(raw)
  const n = Math.round(Number(delta) || 0)
  if (!n) return stats
  const d = at instanceof Date ? at : new Date(at || Date.now())
  if (Number.isNaN(d.getTime())) return stats
  const key = localDateKey(d)
  const hour = localHourOf(d)
  const prev = stats.days[key] || { added: 0, removed: 0, saves: 0, hours: new Array(24).fill(0), lastAt: '' }
  const day = { ...prev, hours: prev.hours.slice() }
  if (n > 0) {
    day.added += n
    day.hours[hour] += n
  } else {
    day.removed += Math.abs(n)
  }
  day.saves += 1
  day.lastAt = d.toISOString()
  stats.days[key] = day
  // 只保留最近 WRITING_STATS_KEEP_DAYS 天（日期键字典序即时间序）
  const keys = Object.keys(stats.days).sort()
  if (keys.length > WRITING_STATS_KEEP_DAYS) {
    for (const old of keys.slice(0, keys.length - WRITING_STATS_KEEP_DAYS)) delete stats.days[old]
  }
  return stats
}

/** 最近 count 天的日期键（升序，最后一个是 now 当天）。 */
export function recentDateKeys(now = new Date(), count = 30) {
  const key = localDateKey(now)
  const out = []
  const n = Math.max(1, Math.min(730, Math.round(Number(count) || 30)))
  for (let i = n - 1; i >= 0; i--) out.push(shiftDateKey(key, -i))
  return out
}

/** 写作时段分组：清晨 / 上午 / 下午 / 夜晚。 */
export const WRITING_SLOTS = [
  { key: 'morning', label: '清晨 5–9 点', from: 5, to: 9 },
  { key: 'forenoon', label: '上午 9–12 点', from: 9, to: 12 },
  { key: 'afternoon', label: '下午 12–18 点', from: 12, to: 18 },
  { key: 'night', label: '夜晚 18–次日 5 点', from: 18, to: 29 },
]
export function writingSlotOfHour(hour) {
  const h = ((Math.round(Number(hour) || 0) % 24) + 24) % 24
  if (h >= 5 && h < 9) return 'morning'
  if (h >= 9 && h < 12) return 'forenoon'
  if (h >= 12 && h < 18) return 'afternoon'
  return 'night'
}

/** 汇总给界面用：今日字数、连续天数（今天没写则从昨天往前算）、近 30 天、时段偏好。 */
export function summarizeWritingStats(raw, at) {
  const now = at instanceof Date ? at : new Date(at || Date.now())
  const stats = normalizeWritingStats(raw)
  const todayKey = localDateKey(now)
  const dayAdded = k => (stats.days[k] ? stats.days[k].added : 0)
  const todayWords = dayAdded(todayKey)
  let cursor = todayWords > 0 ? todayKey : shiftDateKey(todayKey, -1)
  let streakDays = 0
  // 最多回溯 400 天，避免脏数据导致死循环
  for (let i = 0; i < WRITING_STATS_KEEP_DAYS; i++) {
    if (dayAdded(cursor) > 0) {
      streakDays++
      cursor = shiftDateKey(cursor, -1)
    } else break
  }
  const days30 = recentDateKeys(now, 30).map(k => ({
    date: k,
    words: dayAdded(k),
    removed: stats.days[k] ? stats.days[k].removed : 0,
    saves: stats.days[k] ? stats.days[k].saves : 0,
    isToday: k === todayKey,
  }))
  const totalWords30 = days30.reduce((s, d) => s + d.words, 0)
  const activeDays30 = days30.filter(d => d.words > 0).length
  const hours = new Array(24).fill(0)
  for (const day of Object.values(stats.days)) {
    for (let h = 0; h < 24; h++) hours[h] += Number(day.hours && day.hours[h]) || 0
  }
  let preferredHour = -1
  let bestHourWords = 0
  for (let h = 0; h < 24; h++) {
    if (hours[h] > bestHourWords) { bestHourWords = hours[h]; preferredHour = h }
  }
  const slotTotals = {}
  for (const slot of WRITING_SLOTS) slotTotals[slot.key] = 0
  for (let h = 0; h < 24; h++) slotTotals[writingSlotOfHour(h)] += hours[h]
  let preferredSlot = ''
  let bestSlotWords = 0
  for (const slot of WRITING_SLOTS) {
    if (slotTotals[slot.key] > bestSlotWords) { bestSlotWords = slotTotals[slot.key]; preferredSlot = slot.label }
  }
  return {
    todayKey,
    todayWords,
    streakDays,
    days30,
    totalWords30,
    activeDays30,
    hours,
    slotTotals,
    preferredSlot,
    preferredHour,
    bestHourWords,
    totalDays: Object.keys(stats.days).length,
  }
}

/* ───────────────────────── 批次 5：首页「写作记录」写作日历（跨项目聚合） ─────────────────────────
 * 只读派生数据：按天累加各项目 writing-stats.json 的 added（写下的正文字数，removed 不计入色阶）。
 * 色阶固定五档（0 / 1–199 / 200–499 / 500–999 / ≥1000），对应 CSS class lv0–lv4。
 */
export const WRITING_HEAT_LEVELS = [
  { level: 0, min: 0, max: 0, label: '0 字' },
  { level: 1, min: 1, max: 199, label: '1–199 字' },
  { level: 2, min: 200, max: 499, label: '200–499 字' },
  { level: 3, min: 500, max: 999, label: '500–999 字' },
  { level: 4, min: 1000, max: null, label: '1000 字以上' },
]

/** 当日字数 → 色阶 0–4（≤0 为 0；未知按 0）。 */
export function writingHeatLevel(words) {
  const n = Math.max(0, Math.round(Number(words) || 0))
  if (n <= 0) return 0
  if (n < 200) return 1
  if (n < 500) return 2
  if (n < 1000) return 3
  return 4
}

/** 多项目按天聚合：projects = [{ id, name, archived, stats }]；返回范围内每天的 added/removed/saves 与分项目明细。 */
export function aggregateWritingActivity(projects, opts = {}) {
  const now = opts.today ? (opts.today instanceof Date ? opts.today : new Date(opts.today)) : new Date()
  const todayKey = localDateKey(now)
  const daysN = Math.max(1, Math.min(730, Math.round(Number(opts.days) || 365)))
  const rangeKeys = recentDateKeys(now, daysN)
  const from = rangeKeys[0]
  const to = todayKey
  const activity = {}
  for (const k of rangeKeys) activity[k] = { added: 0, removed: 0, saves: 0, byProject: {} }
  const projectSummaries = []
  const list = Array.isArray(projects) ? projects : []
  for (const p of list) {
    if (!p || !p.id) continue
    const stats = normalizeWritingStats(p.stats)
    let pAdded = 0
    let pActive = 0
    let lastAt = ''
    for (const [key, day] of Object.entries(stats.days)) {
      if (key < from || key > to) continue
      if (day.lastAt && day.lastAt > lastAt) lastAt = day.lastAt
      const added = Math.max(0, Number(day.added) || 0)
      const removed = Math.max(0, Number(day.removed) || 0)
      const saves = Math.max(0, Number(day.saves) || 0)
      if (!added && !removed && !saves) continue
      const bucket = activity[key]
      if (!bucket) continue
      bucket.added += added
      bucket.removed += removed
      bucket.saves += saves
      if (added > 0) {
        bucket.byProject[p.id] = { added, saves }
        pAdded += added
        pActive += 1
      } else if (saves > 0 && bucket.byProject[p.id]) {
        bucket.byProject[p.id].saves += saves
      }
    }
    projectSummaries.push({ id: p.id, name: String(p.name || '未命名项目'), archived: !!p.archivedAt || p.archived === true, added: pAdded, activeDays: pActive, lastAt })
  }
  projectSummaries.sort((a, b) => (b.added - a.added) || String(a.name).localeCompare(String(b.name), 'zh-Hans-CN'))
  let totalAdded = 0
  let activeDays = 0
  for (const k of rangeKeys) {
    const d = activity[k]
    totalAdded += d.added
    if (d.added > 0) activeDays += 1
  }
  return {
    range: { from, to, days: daysN },
    today: todayKey,
    projects: projectSummaries,
    activity,
    totals: { added: totalAdded, activeDays, projects: projectSummaries.filter(p => p.added > 0).length },
  }
}

/**
 * 写作日历格子：weeks 列 × 7 行（周一起始，最后一列是今天所在周；未来日期与范围外标记 inRange=false）。
 * 返回扁平数组，每项 { key, week, weekday, added, level, inRange, isToday, isFuture }。
 */
export function calendarCells(activity, opts = {}) {
  const now = opts.today ? (opts.today instanceof Date ? opts.today : new Date(opts.today)) : new Date()
  const todayKey = localDateKey(now)
  const weeks = Math.max(1, Math.min(60, Math.round(Number(opts.weeks) || 53)))
  const map = activity && typeof activity === 'object' ? activity : {}
  let startKey = opts.startKey && /^\d{4}-\d{2}-\d{2}$/.test(String(opts.startKey)) ? String(opts.startKey) : ''
  if (!startKey) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(todayKey)
    const today = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0, 0)
    const weekdayMon0 = (today.getDay() + 6) % 7
    startKey = shiftDateKey(todayKey, -(weekdayMon0 + (weeks - 1) * 7))
  }
  const cells = []
  for (let w = 0; w < weeks; w++) {
    for (let d = 0; d < 7; d++) {
      const key = shiftDateKey(startKey, w * 7 + d)
      const raw = map[key]
      const added = typeof raw === 'number' ? raw : (raw && Number(raw.added)) || 0
      const isFuture = key > todayKey
      cells.push({
        key, date: key, week: w, weekday: d,
        added: isFuture ? 0 : Math.max(0, Math.round(added)),
        level: isFuture ? 0 : writingHeatLevel(added),
        inRange: !isFuture,
        isFuture,
        isToday: key === todayKey,
      })
    }
  }
  return cells
}
