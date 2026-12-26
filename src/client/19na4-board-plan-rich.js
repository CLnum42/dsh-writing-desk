// 写作设定弹层（从 19na-board-plan-rich.js 拆出，同属 board-plan-rich 逻辑模块）。
function boardPlanCloseSettingsPopover() {
  if (S.transient.boardPlanSetPopOff) { try { S.transient.boardPlanSetPopOff() } catch { /* ignore */ } S.transient.boardPlanSetPopOff = null }
  if (S.transient.boardPlanSetPop) { try { S.transient.boardPlanSetPop.remove() } catch { /* ignore */ } S.transient.boardPlanSetPop = null }
}

function toggleBoardPlanSettingsPopover(anchor) {
  if (projectIsArchived()) { toast('项目已归档，当前为只读；取消归档后才能修改写作设定', 'warn'); return }
  if (S.transient.boardPlanSetPop) { boardPlanCloseSettingsPopover(); return }
  try { closeAiPopover() } catch { /* ignore */ }
  try { closeMenus() } catch { /* ignore */ }
  const active = boardPlanActiveEntry('board')
  const key = active ? active.nodeId : (orgChapterId())
  const hit = findChapter(S.data.outline || [], key)
  if (!hit) return
  const node = hit.node
  const lvl = levelName(hit.depth)
  const title = nodeTitle(node, hit.depth)
  const archived = projectIsArchived()
  const reqArea = h('textarea', {
    class: 'wd-textarea wd-plan-req', rows: 3, readOnly: archived,
    placeholder: `本${lvl}要回应什么问题、侧重什么、哪些不展开（可选，供 AI 起草参考）`,
    'aria-label': '写作要求',
  })
  reqArea.value = node.requirement || ''
  const targetHint = h('div', { class: 'wd-field-err wd-plan-target-hint', dataset: { targetHint: '1' }, role: 'alert' })
  const targetInput = h('input', {
    class: 'wd-input', type: 'text', inputmode: 'numeric', pattern: '[0-9]*', autocomplete: 'off',
    placeholder: '如 3000', 'aria-label': '目标字数', disabled: archived,
    value: node.targetWords ? String(node.targetWords) : '',
  })
  const saveReq = () => {
    if (archived) return
    const h2 = findChapter(S.data.outline || [], node.id)
    if (!h2) return
    h2.node.requirement = String(reqArea.value || '').slice(0, 5000)
    scheduleSave()
    boardPlanPaintChrome()
  }
  reqArea.addEventListener('input', saveReq)
  // 4.3：目标字数走统一的数字校验（非法输入失焦清空并说明，不静默写 0）
  bindTargetWordsInput(targetInput, targetHint, () => { const h2 = findChapter(S.data.outline || [], node.id); return h2 ? h2.node.targetWords : 0 }, v => {
    if (archived) return
    const h2 = findChapter(S.data.outline || [], node.id)
    if (!h2) return
    h2.node.targetWords = v
    scheduleSave()
    boardPlanPaintChrome()
  })
  const pop = h('div', { class: 'wd-aipop wd-plan-setpop', role: 'dialog', 'aria-label': '写作设定' },
    h('div', { class: 'wd-plan-setpop-head' },
      h('span', { class: 'wd-aipop-label' }, '写作设定'),
      h('span', { class: 'wd-plan-setpop-target', title: title }, `「${title || `未命名${lvl}`}」`),
    ),
    h('label', { class: 'wd-plan-field wide' }, h('span', null, '写作要求'), reqArea),
    h('label', { class: 'wd-plan-field narrow' }, h('span', null, '目标字数'), targetInput),
    targetHint,
    h('div', { class: 'wd-aipop-hint' }, '自动保存。只作写作要求与目标字数，不进入正文；也供 AI 起草参考。'),
  )
  document.body.appendChild(pop)
  S.transient.boardPlanSetPop = pop
  try {
    const r = anchor.getBoundingClientRect()
    const pw = pop.offsetWidth || 360
    const ph = pop.offsetHeight || 210
    let top = r.bottom + 6
    // 4.6：浮层不压住当前小节的标题行——下移到小节标题栏（.wd-plan-sec-head）以下，再按右缘对齐按钮
    try {
      const active = boardPlanActiveEntry('board')
      const secEl = active && active.host && active.host.closest ? active.host.closest('.wd-plan-sec') : null
      const headEl = secEl && secEl.querySelector ? secEl.querySelector('.wd-plan-sec-head') : null
      const hr = headEl && headEl.getBoundingClientRect ? headEl.getBoundingClientRect() : null
      if (hr && hr.bottom > top) top = hr.bottom + 6
      // ② 大纲根小节不渲染 .wd-plan-sec-head，标题在纸卡头的 .wd-board-head 里；同样不能让浮层压住
      const boardEl = anchor.closest ? anchor.closest('.wd-org-board') : null
      const boardHead = boardEl && boardEl.querySelector ? boardEl.querySelector('.wd-board-head') : null
      const br = boardHead && boardHead.getBoundingClientRect ? boardHead.getBoundingClientRect() : null
      if (br && br.bottom > top && br.top >= r.top) top = br.bottom + 6
    } catch { /* ignore */ }
    if (top + ph > window.innerHeight - 8) top = Math.max(8, r.top - ph - 6)
    const left = Math.max(8, Math.min(Math.round(r.right - pw), window.innerWidth - pw - 8))
    pop.style.top = `${Math.round(top)}px`
    pop.style.left = `${Math.round(left)}px`
  } catch { /* ignore */ }
  try { anchor.setAttribute('aria-expanded', 'true') } catch { /* ignore */ }
  const onEsc = e => {
    if (e.key !== 'Escape' || e.isComposing) return
    e.preventDefault()
    boardPlanCloseSettingsPopover()
    try { anchor.focus() } catch { /* ignore */ }
  }
  const onDown = e => {
    if (!S.transient.boardPlanSetPop) return
    if (S.transient.boardPlanSetPop.contains(e.target) || anchor.contains(e.target)) return
    boardPlanCloseSettingsPopover()
  }
  try { document.addEventListener('keydown', onEsc) } catch { /* ignore */ }
  try { setTimeout(() => { try { if (S.transient.boardPlanSetPop !== pop) return; document.addEventListener('mousedown', onDown) } catch { /* ignore */ } }, 0) } catch { /* ignore */ }
  S.transient.boardPlanSetPopOff = () => {
    try { document.removeEventListener('keydown', onEsc) } catch { /* ignore */ }
    try { document.removeEventListener('mousedown', onDown) } catch { /* ignore */ }
    try { anchor.setAttribute('aria-expanded', 'false') } catch { /* ignore */ }
  }
  try { reqArea.focus() } catch { /* ignore */ }
}

