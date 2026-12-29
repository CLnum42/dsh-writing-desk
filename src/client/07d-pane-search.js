/* ───────────────────────── 右栏列表统一搜索（纯函数 + 标准输入行） ─────────────────────────
 * 统一口径：多关键词空白分词（且关系）/ 拼音组词中不筛选 / Esc 先清词再失焦（拦截冒泡）/ Enter 循环定位结果卡片。
 * 本模块位于 07 前缀，只依赖 h / ic / appendChildren / ic 等基础工具，不调用 08–19 业务函数，保证依赖单向无环。
 */

function paneSearchTokens(query) {
  return String(query == null ? '' : query).trim().toLowerCase().split(/\s+/).filter(Boolean)
}

function paneSearchMatches(fields, query) {
  const tokens = paneSearchTokens(query)
  if (!tokens.length) return true
  const list = Array.isArray(fields) ? fields : [fields]
  const hay = list.map(v => String(v == null ? '' : v)).join(' ').toLowerCase()
  return tokens.every(t => hay.includes(t))
}

/** 计算关键词在文本中的所有不重叠命中区间（优先长词），合并重叠后按位置排序。 */
function paneSearchRanges(text, query) {
  const src = String(text == null ? '' : text)
  const lower = src.toLowerCase()
  const tokens = [...new Set(paneSearchTokens(query))].sort((a, b) => b.length - a.length)
  const ranges = []
  for (const tok of tokens) {
    let at = 0
    while (at <= lower.length - tok.length) {
      const idx = lower.indexOf(tok, at)
      if (idx < 0) break
      const end = idx + tok.length
      if (!ranges.some(r => idx < r.end && end > r.start)) ranges.push({ start: idx, end })
      at = end
    }
  }
  ranges.sort((a, b) => a.start - b.start)
  const merged = []
  for (const r of ranges) {
    const last = merged[merged.length - 1]
    if (last && r.start <= last.end) last.end = Math.max(last.end, r.end)
    else merged.push({ ...r })
  }
  return merged
}

/** 把文本拆成「普通字符串 + <mark class="wd-rp-mark"> 命中词」节点序列（供 appendChildren / h 使用）。 */
function paneSearchMarkChildren(text, query) {
  const src = String(text == null ? '' : text)
  const ranges = paneSearchRanges(src, query)
  if (!ranges.length) return [src]
  const out = []
  let cursor = 0
  for (const r of ranges) {
    if (r.start > cursor) out.push(src.slice(cursor, r.start))
    out.push(h('mark', { class: 'wd-rp-mark' }, src.slice(r.start, r.end)))
    cursor = r.end
  }
  if (cursor < src.length) out.push(src.slice(cursor))
  return out
}

/** 就地给某元素文本加高亮（只替换子节点，不改元素类名 / dataset / 事件，textContent 保持不变）。 */
function paneSearchMarkEl(el, query) {
  if (!el) return
  const src = String(el.textContent || '')
  if (!src || !paneSearchRanges(src, query).length) return
  el.innerHTML = ''
  appendChildren(el, paneSearchMarkChildren(src, query))
}

/**
 * 计算列表卡片的展示文本：命中点若在默认可见前段（前 minVisible 字内）就直接显示原文并高亮；
 * 若命中藏在深处（摘要截断之外），返回「…命中点前后上下文…」片段（isSnippet: true），让用户一眼看到为什么命中。
 */
function paneSearchPreviewText(text, query, opts = {}) {
  const plain = String(text == null ? '' : text).replace(/\s+/g, ' ').trim()
  const minVisible = Number(opts.minVisible) > 0 ? Number(opts.minVisible) : 24
  const radius = Number(opts.radius) > 0 ? Number(opts.radius) : 30
  const windowLen = Number(opts.windowLen) > 0 ? Number(opts.windowLen) : 88
  if (!plain) return { text: plain, isSnippet: false }
  const lower = plain.toLowerCase()
  const positions = []
  for (const tok of paneSearchTokens(query)) {
    const idx = lower.indexOf(tok)
    if (idx >= 0) positions.push(idx)
  }
  if (!positions.length) return { text: plain, isSnippet: false }
  const firstAt = Math.min(...positions)
  if (firstAt <= minVisible) return { text: plain, isSnippet: false }
  let start = Math.max(0, firstAt - 16)
  let end = Math.min(plain.length, firstAt + windowLen - 16)
  if (start > 0) {
    const sp = plain.indexOf(' ', start)
    if (sp > start && sp < firstAt) start = sp + 1
  }
  if (end < plain.length) {
    const sp = plain.lastIndexOf(' ', end)
    if (sp > firstAt + 12 && sp < end) end = sp
  }
  const snippet = (start > 0 ? '…' : '') + plain.slice(start, end).trim() + (end < plain.length ? '…' : '')
  return { text: snippet || plain, isSnippet: true, snippet }
}

/** 给列表卡片里的文本容器写入「片段（若命中在深处）或原文 + 关键词高亮」，并设置完整原文 title 便于悬停查看。 */
function paneSearchFillPreview(el, fullText, query, opts = {}) {
  if (!el) return
  const full = String(fullText == null ? '' : fullText)
  const pv = paneSearchPreviewText(full, query, opts)
  const maxPlain = Number(opts.maxPlain) > 0 ? Number(opts.maxPlain) : 0
  const plainHead = pv.text.length > maxPlain && maxPlain && !pv.isSnippet ? pv.text.slice(0, maxPlain).trim() + '…' : (pv.isSnippet ? pv.text : full)
  el.innerHTML = ''
  appendChildren(el, paneSearchMarkChildren(plainHead, query))
  if ((pv.isSnippet || plainHead !== full) && full) el.title = full
}

/**
 * 给任意已有 input 绑定统一搜索键盘与输入法行为：
 * - 拼音 composition 期间不触发筛选 / 请求，上屏（compositionend）后按完整词触发；
 * - Esc：有词先清空并保持焦点（stopPropagation 不误关弹层/面板），空词再按 Esc 退出焦点；
 * - Enter：非组词态 preventDefault 并调用 onEnter（默认循环定位结果卡片）。
 */
function bindPaneSearchInput(input, opts) {
  let composing = false
  const runChange = () => {
    opts.setValue(input.value)
    if (typeof opts.onChange === 'function') opts.onChange(input)
  }
  input.addEventListener('compositionstart', () => { composing = true })
  input.addEventListener('compositionend', () => { composing = false; runChange() })
  input.addEventListener('input', e => {
    if (composing || (e && e.isComposing)) return
    runChange()
  })
  input.addEventListener('keydown', e => {
    if (e.isComposing) return
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      if (input.value) {
        input.value = ''
        runChange()
      } else if (typeof input.blur === 'function') {
        input.blur()
      }
    } else if (e.key === 'Enter') {
      e.preventDefault()
      e.stopPropagation()
      if (typeof opts.onEnter === 'function') opts.onEnter(input)
      else paneSearchFocusNextCard(input)
    }
  })
  const clear = (keepFocus = true) => {
    input.value = ''
    runChange()
    if (keepFocus && typeof input.focus === 'function') input.focus()
  }
  return { input, clear }
}

/** Enter 键在右栏当前可见结果卡片之间循环滚动定位并短暂高亮（纯 DOM 标记，不占 S 状态）。 */
function paneSearchFocusNextCard(input) {
  try {
    const scope = (typeof input.closest === 'function' && input.closest('.wd-pane-right, .wd-rp-host, .wd-org-pool, .wd-lit-pane, aside')) || document
    if (!scope || !scope.querySelectorAll) return
    const cards = Array.from(scope.querySelectorAll('.wd-rp-card, .wd-planfind-hit')).filter(el => el && (!el.offsetParent || el.offsetParent !== null))
    if (!cards.length) return
    const curIdx = cards.findIndex(el => el.getAttribute('data-rp-cur') === '1')
    const next = cards[(curIdx + 1) % cards.length]
    for (const c of cards) c.removeAttribute('data-rp-cur')
    next.setAttribute('data-rp-cur', '1')
    if (typeof next.scrollIntoView === 'function') next.scrollIntoView({ block: 'nearest' })
    next.classList.add('wd-rp-search-pulse')
    setTimeout(() => { try { next.classList.remove('wd-rp-search-pulse') } catch { /* ignore */ } }, 1200)
  } catch { /* ignore */ }
}

/**
 * 统一右栏搜索行（固定工具区组件，紧贴列表上方放置）：
 * 左侧内嵌放大镜图标 + 通栏 28px 输入框 + 有文字时出现的 × 一键清空按钮；右侧可放可选紧凑按钮 opts.trailing。
 * 返回 { root, input, clear }；外部「清空搜索」按钮直接调 clear() 即可同步输入框与筛选状态。
 */
function paneSearchBar(opts = {}) {
  const input = h('input', {
    class: 'wd-input wd-rp-search-input' + (opts.inputClass ? ' ' + opts.inputClass : ''),
    type: 'search', value: String(opts.value || ''), placeholder: tr(opts.placeholder || 'paneSearch.searchPlaceholder'),
    'aria-label': tr(opts.ariaLabel || opts.placeholder || 'paneSearch.searchLabel'),
    'data-focus-key': opts.focusKey || undefined,
  })
  if (opts.dataset && typeof opts.dataset === 'object') {
    for (const [k, v] of Object.entries(opts.dataset)) input.dataset[k] = String(v)
  }
  const clearBtn = h('button', {
    class: 'wd-rp-search-clear', type: 'button', title: tr('common.clearSearchEsc'), 'aria-label': tr('common.clearSearch'),
    style: { display: input.value ? '' : 'none' },
    onMousedown: e => { e.preventDefault(); e.stopPropagation() },
  }, ic('close', 12))
  const syncClear = () => { clearBtn.style.display = input.value ? '' : 'none' }
  input.addEventListener('input', syncClear)
  const bind = bindPaneSearchInput(input, {
    setValue: opts.setValue || (() => {}),
    onChange: (inp) => { syncClear(); if (typeof opts.onChange === 'function') opts.onChange(inp) },
    onEnter: opts.onEnter || undefined,
  })
  clearBtn.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); bind.clear(true) })
  const clear = (keepFocus = true) => bind.clear(keepFocus)
  const box = h('div', { class: 'wd-rp-search' },
    h('span', { class: 'wd-rp-search-ic', 'aria-hidden': 'true' }, ic('search', 13)),
    input, clearBtn)
  const root = h('div', { class: 'wd-rp-searchrow' + (opts.extraRowClass ? ' ' + opts.extraRowClass : '') },
    box, ...(Array.isArray(opts.trailing) ? opts.trailing.filter(Boolean) : (opts.trailing ? [opts.trailing] : [])))
  return { root, input, clear }
}

/** 「有数据但 0 命中」统一空态：说明当前没搜中什么 + 一键清空搜索按钮（恢复完整列表）。 */
function paneSearchEmptyBlock(noun, query, onClear, extraClass) {
  const q = String(query || '').trim()
  return h('div', { class: 'wd-rp-noresult' + (extraClass ? ' ' + extraClass : ''), dataset: { rpNoResult: '1' } },
    h('div', { class: 'wd-rp-noresult-t' }, tr('common.noMatching', { q: (q), noun: (noun) })),
    h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { rpSearchReset: '1' }, onClick: () => { if (onClear) onClear() } }, tr('common.clearSearch')),
  )
}

/**
 * 统一右栏「搜索框 + 操作按钮」一行的右侧操作按钮（与 ③ 大纲规划「去 ② 编辑」同款）：
 * 与搜索框同高（--wd-ctl-h 30px）、浅底细边圆角、12px 字号；可带左侧图标与右侧计数徽标。
 * opts: { label, icon, title, ariaLabel, className, dataset, disabled, active, badge, haspopup, onClick }
 */
function paneActionBtn(opts = {}) {
  const o = opts || {}
  return h('button', {
    class: 'wd-btn wd-btn-sm wd-rp-actbtn' + (o.className ? ' ' + o.className : '') + (o.active ? ' is-on' : ''),
    type: 'button', title: o.title || o.ariaLabel || o.label || '',
    'aria-label': o.ariaLabel || o.label || undefined,
    'aria-haspopup': o.haspopup || undefined, 'aria-expanded': o.haspopup ? 'false' : undefined,
    dataset: o.dataset || undefined, disabled: o.disabled ? true : null,
    onClick: e => { if (!o.disabled && typeof o.onClick === 'function') o.onClick(e) },
  },
    o.icon ? ic(o.icon, 12) : null,
    h('span', { class: 'wd-rp-actbtn-t' }, o.label || ''),
    o.badge != null && o.badge !== '' ? h('span', { class: 'wd-rp-actbtn-n' }, String(o.badge)) : null)
}

/** 统一右栏搜索行里的紧凑警示徽标（⚠N）：有 onClick 时是可点的排查入口，否则只作提示。 */
function paneActWarn(opts = {}) {
  const o = opts || {}
  const props = {
    class: 'wd-rp-actwarn' + (o.className ? ' ' + o.className : ''),
    title: o.title || '',
    dataset: o.dataset || undefined,
  }
  if (typeof o.onClick === 'function') {
    return h('button', { ...props, type: 'button', onClick: e => o.onClick(e) }, o.text || '')
  }
  return h('span', { ...props, 'aria-label': o.title || undefined }, o.text || '')
}
