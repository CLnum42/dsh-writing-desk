/* 快捷键自定义（#8）：动作表、按键事件 → 规范化 combo、显示格式化、白名单清洗。
 * combo 规范格式：修饰键按 Mod+Alt+Shift 顺序 + 按键 code（KeyK / Digit1 / Slash / Backslash …）。
 * 只接受含 Mod 或 Alt 的组合，避免单键 / 纯 Shift 误触拦截输入。 */

export const SHORTCUT_ACTION_DEFS = [
  { id: 'save', label: '立即保存', def: 'Mod+KeyS' },
  { id: 'version', label: '版本提交（保存历史快照）', def: 'Mod+Shift+KeyS' },
  { id: 'exportMd', label: '导出 Markdown', def: 'Mod+KeyE' },
  { id: 'quickJump', label: '快速跳转 / 命令面板', def: 'Mod+KeyK' },
  { id: 'bookSearch', label: '全书搜索与替换', def: 'Mod+Alt+KeyF' },
  { id: 'aiDrawer', label: '打开 / 关闭全局 AI 助手', def: 'Mod+Alt+KeyA' },
  { id: 'bold', label: '正文 / 规划加粗', def: 'Mod+Alt+KeyB' },
  { id: 'focus', label: '专注模式（收起两侧栏）', def: 'Mod+Backslash' },
  { id: 'shortcutsHelp', label: '快捷键速查', def: 'Mod+Slash' },
  { id: 'seg1', label: '① 素材', def: 'Mod+Digit1' },
  { id: 'seg2', label: '② 提纲', def: 'Mod+Digit2' },
  { id: 'seg3', label: '③ 章节', def: 'Mod+Digit3' },
  { id: 'seg4', label: '④ 全文', def: 'Mod+Digit4' },
]

const SHORTCUT_KEY_TOKEN_RE = /^(?:Key[A-Z]|Digit[0-9]|F(?:[1-9]|1[0-2])|Slash|Backslash|BracketLeft|BracketRight|Comma|Period|Semicolon|Quote|Minus|Equal|Enter|Space)$/

/** 键盘事件 → 规范 combo（如 Mod+Alt+KeyK / Alt+Slash）；无效返回 ''。 */
export function eventShortcutCombo(e) {
  if (!e) return ''
  let code = String(e.code || '')
  if (!SHORTCUT_KEY_TOKEN_RE.test(code)) {
    const k = String(e.key || '')
    if (/^[a-zA-Z]$/.test(k)) code = 'Key' + k.toUpperCase()
    else if (/^[0-9]$/.test(k)) code = 'Digit' + k
    else if (k === '/') code = 'Slash'
    else if (k === '\\') code = 'Backslash'
    else if (k === '[') code = 'BracketLeft'
    else if (k === ']') code = 'BracketRight'
    else if (k === ',') code = 'Comma'
    else if (k === '.') code = 'Period'
    else if (k === ';') code = 'Semicolon'
    else if (k === "'") code = 'Quote'
    else if (k === '-') code = 'Minus'
    else if (k === '=') code = 'Equal'
    else if (k === 'Enter') code = 'Enter'
    else if (k === ' ') code = 'Space'
    else code = ''
  }
  if (!SHORTCUT_KEY_TOKEN_RE.test(code)) return ''
  const mod = !!(e.metaKey || e.ctrlKey)
  const parts = []
  if (mod) parts.push('Mod')
  if (e.altKey) parts.push('Alt')
  if (e.shiftKey) parts.push('Shift')
  if (!mod && !e.altKey) return ''
  parts.push(code)
  return parts.join('+')
}

/** 把各种写法（Mod+Alt+K、Alt+Meta+KeyK、⌥⌘K 不认）规整成规范 combo；非法返回 ''。 */
export function normalizeShortcutCombo(raw) {
  if (typeof raw !== 'string') return ''
  const parts = raw.trim().split('+').map(s => s.trim()).filter(Boolean)
  if (parts.length < 2) return ''
  let mod = false
  let alt = false
  let shift = false
  let key = ''
  for (const p of parts) {
    if (p === 'Mod' || p === 'Meta' || p === 'Ctrl' || p === 'Control') mod = true
    else if (p === 'Alt' || p === 'Option') alt = true
    else if (p === 'Shift') shift = true
    else if (!key && SHORTCUT_KEY_TOKEN_RE.test(p)) key = p
    else return ''
  }
  if (!key || (!mod && !alt)) return ''
  const out = []
  if (mod) out.push('Mod')
  if (alt) out.push('Alt')
  if (shift) out.push('Shift')
  out.push(key)
  return out.join('+')
}

/** 规范 combo → 可读写法（Mac 用 ⌥⇧⌘ 符号；其余平台用 Ctrl+Alt+Shift）。 */
export function formatShortcutCombo(combo) {
  const norm = normalizeShortcutCombo(combo)
  if (!norm) return String(combo || '')
  const parts = norm.split('+')
  const key = parts.pop()
  let keyLabel = key
  if (/^Key[A-Z]$/.test(key)) keyLabel = key.slice(3)
  else if (/^Digit[0-9]$/.test(key)) keyLabel = key.slice(5)
  else if (key === 'Slash') keyLabel = '/'
  else if (key === 'Backslash') keyLabel = '\\'
  else if (key === 'BracketLeft') keyLabel = '['
  else if (key === 'BracketRight') keyLabel = ']'
  else if (key === 'Comma') keyLabel = ','
  else if (key === 'Period') keyLabel = '.'
  else if (key === 'Semicolon') keyLabel = ';'
  else if (key === 'Quote') keyLabel = "'"
  else if (key === 'Minus') keyLabel = '-'
  else if (key === 'Equal') keyLabel = '='
  else if (key === 'Enter') keyLabel = '↩'
  else if (key === 'Space') keyLabel = 'Space'
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(String(navigator.platform || ''))
  if (isMac) {
    let s = ''
    if (parts.includes('Alt')) s += '⌥'
    if (parts.includes('Shift')) s += '⇧'
    if (parts.includes('Mod')) s += '⌘'
    return s + keyLabel
  }
  return parts.map(p => (p === 'Mod' ? 'Ctrl' : p)).concat(keyLabel).join('+')
}

/** 白名单清洗：只保留动作表内的 id，值必须是合法 combo。 */
export function sanitizeShortcutOverrides(raw) {
  const out = {}
  if (!raw || typeof raw !== 'object') return out
  const ids = new Set(SHORTCUT_ACTION_DEFS.map(a => a.id))
  for (const [k, v] of Object.entries(raw)) {
    if (!ids.has(k)) continue
    const norm = normalizeShortcutCombo(v)
    if (norm) out[k] = norm
  }
  return out
}

/** 查动作定义。 */
export function shortcutActionDef(id) {
  return SHORTCUT_ACTION_DEFS.find(a => a.id === id) || null
}
