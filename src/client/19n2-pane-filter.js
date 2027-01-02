/* ───────────────────────── 右栏「筛选排序」按钮与筛选弹窗（我的笔记 / AI 对话 / 文献批注共用） ─────────────────────────
 * 统一口径：搜索框右侧一枚与「+ 添加注释 / + 添加引用」同款的描边小钮「筛选排序」；
 * 点开复用 `.wd-filter-pop` 弹窗（挂 body、点外部 / Esc / 再点按钮关闭），弹窗内按段放 chips：
 * 范围 / 类型 / 颜色 / 排序；生效项数量显示在按钮右侧数字徽标上（=0 时不显示、按钮不高亮）。
 * 弹窗只负责收集选择并即时回调，具体重绘由各自面板完成；搜索词留在搜索框里，不计入筛选徽标。
 */

/** 「筛选排序」按钮：返回 { btn, setActive(n) }；数字徽标与高亮随生效的筛选 / 排序项数量同步。
 *  opts.label / opts.icon / opts.title 可覆盖默认的「筛选排序」文案与漏斗图标（如仅排序的清单传「排序」+ sort 图标）。 */
function paneFilterButton(opts = {}) {
  const o = opts || {}
  const label = o.label || tr('lib.material.filterSort')
  const badge = h('span', { class: 'wd-rp-actbtn-n', style: { display: 'none' } }, '0')
  const btn = paneActionBtn({
    label, icon: o.icon || 'filter', className: 'wd-pane-filterbtn',
    title: o.title || tr('board.filterSort'), ariaLabel: o.ariaLabel || label,
    dataset: o.dataset, haspopup: 'dialog', onClick: o.onClick,
  })
  btn.appendChild(badge)
  const setActive = n => {
    const num = Number(n) || 0
    badge.textContent = String(num)
    badge.style.display = num > 0 ? '' : 'none'
    btn.classList.toggle('is-on', num > 0)
  }
  return { btn, setActive }
}

/** 弹窗里的一段：小标题 + chips 行。 */
function paneFilterSec(label, chips, extraClass) {
  return h('div', { class: 'wd-filter-pop-sec' + (extraClass ? ' ' + extraClass : '') },
    h('div', { class: 'wd-filter-pop-label' }, label),
    h('div', { class: 'wd-filter-pop-chips' }, ...(Array.isArray(chips) ? chips.filter(Boolean) : [chips].filter(Boolean))))
}

/** 弹窗里的单枚筛选 / 排序 chip（单选高亮 + 可选计数 + 可选色点）。 */
function paneFilterChip(opts = {}) {
  const o = opts || {}
  return h('button', {
    class: 'wd-filter-chip' + (o.on ? ' on' : '') + (o.className ? ' ' + o.className : ''),
    type: 'button', dataset: o.dataset || undefined,
    title: o.title || undefined, 'aria-pressed': String(!!o.on),
    onClick: e => { if (typeof o.onClick === 'function') o.onClick(e) },
  },
    o.swatch !== undefined && o.swatch !== null ? colorSwatch(o.swatch, 10) : null,
    h('span', { class: 'wd-filter-chip-label' }, o.label || ''),
    o.count != null ? h('span', { class: 'wd-filter-chip-n' }, String(o.count)) : null)
}

/** 弹窗底部：左侧说明 / 已选计数 + 右侧「恢复默认 / 清除筛选」。 */
function paneFilterFoot(foot, opts = {}) {
  const o = opts || {}
  foot.appendChild(h('div', { class: 'wd-filter-pop-foot-inner' },
    h('span', { class: 'wd-faint' }, o.text || ''),
    h('span', { class: 'grow' }),
    h('button', {
      class: 'wd-btn wd-btn-sm', type: 'button', disabled: o.resetDisabled ? true : null,
      dataset: o.resetDataset || undefined, title: o.resetTitle || undefined,
      onClick: () => { if (!o.resetDisabled && typeof o.onReset === 'function') o.onReset() },
    }, o.resetLabel || tr('settings.restoreDefault2'))))
}