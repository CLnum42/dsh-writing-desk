/* ───────────── AI 写作：选区视图（选中原文卡片 + 扁平改写动作 + 统一要求框） ───────────── */

function aiwSelectionQuoteOf(target) {
  return String((target && target.selection && target.selection.quote) || '')
}

/** 估算选段在窄右栏里的行数：用于决定是否显示「展开全文 / 收起」（默认最多约 10 行）。 */
function aiwSelectionLineEstimate(text) {
  const rows = String(text || '').split('\n')
  let lines = 0
  for (const row of rows) {
    let weight = 0
    for (const ch of row) weight += ch.charCodeAt(0) > 255 ? 1 : 0.55
    lines += Math.max(1, Math.ceil(weight / 22))
  }
  return lines
}

/** 选中原文卡片：配置态 / 预览态共用；只读展示打开时的选区快照，折叠时不撑爆面板。 */
function aiwSelectionExcerptCard(target) {
  const quote = aiwSelectionQuoteOf(target)
  const expanded = !!(S.transient && S.transient.aiwSelExpanded)
  const long = aiwSelectionLineEstimate(quote) > 10
  let fade = null
  const body = h('div', { class: 'wd-aiw-selcard-body' },
    h('pre', { class: 'wd-aiw-selcard-text', 'data-aiw-sel-text': '1' }, quote),
  )
  if (long && !expanded) {
    fade = h('div', { class: 'wd-aiw-selcard-fade', 'aria-hidden': 'true' })
    body.appendChild(fade)
  }
  const card = h('div', {
    class: 'wd-aiw-selcard' + (long && expanded ? ' is-expanded' : ''), 'data-aiw-selcard': '1',
  },
  h('div', { class: 'wd-aiw-selcard-head' },
    h('span', { class: 'wd-aiw-selcard-label' }, tr('aiw.selectedOriginal')),
    h('span', { class: 'wd-aiw-selcard-count' }, writingCountText('selectedCount', { n: countWords(quote) })),
  ),
  body)
  if (long) {
    const toggle = h('button', {
      type: 'button', class: 'wd-btn wd-btn-sm wd-aiw-selcard-toggle', 'data-aiw-sel-toggle': '1',
      'aria-expanded': expanded ? 'true' : 'false',
    }, expanded ? tr('aiw.collapseOriginal') : tr('aiw.expandOriginal'))
    toggle.addEventListener('click', () => {
      const next = !(S.transient && S.transient.aiwSelExpanded)
      S.transient.aiwSelExpanded = next
      if (card.classList) card.classList.toggle('is-expanded', next)
      if (next) {
        if (fade && typeof fade.remove === 'function') fade.remove()
        fade = null
      } else if (!fade) {
        fade = h('div', { class: 'wd-aiw-selcard-fade', 'aria-hidden': 'true' })
        body.appendChild(fade)
      }
      toggle.textContent = next ? tr('aiw.collapseOriginal') : tr('aiw.expandOriginal')
      try { toggle.setAttribute('aria-expanded', next ? 'true' : 'false') } catch { /* ignore */ }
    })
    card.appendChild(toggle)
  }
  return card
}

/** 选区配置态：顶部原文卡片 + 单组扁平动作 + 同一要求输入框（custom / 预置切换保留已输入文字）。 */
function aiwBuildSelectionConfig(a, target) {
  const info = aiwTargetAvailability(target)
  const allIds = writingAiActionsForTarget('selection')
  const ids = info.actions.length ? info.actions : allIds
  const act = writingAiAction(a.actionId)
  const isCustom = !!(act && act.custom)
  const blocked = !!(info.empty || info.overLimit)
  const reqVal = String(a.requirement || '')
  const actions = ids.map(id => {
    const ac = writingAiAction(id)
    const on = a.actionId === id
    return h('button', {
      type: 'button', class: 'wd-aiw-act' + (on ? ' is-on' : ''),
      dataset: { aiwAction: id }, 'aria-pressed': on ? 'true' : 'false',
      disabled: blocked || !ac,
      title: tr('aiw.reviseTip'),
      onClick: () => aiwSetAction(id),
    }, aiwActionDisplayLabel(id, ac ? ac.label : ''))
  })
  const reqBox = h('textarea', {
    class: 'wd-textarea wd-aiw-req', rows: '3', 'data-aiw-req': '1',
    maxlength: String(WRITING_AI_REQUIREMENT_MAX), 'aria-invalid': 'false',
    placeholder: isCustom ? tr('aiw.writeYourInstructionEG') : tr('aiw.selectionReqEG'),
    'aria-label': isCustom ? tr('version.writingBrief') : tr('aiw.extraRequirements'),
    disabled: blocked,
  })
  reqBox.value = reqVal
  const reqCount = h('span', { class: 'wd-aiw-req-count', 'data-aiw-req-count': '1', 'aria-hidden': 'true' }, `${reqVal.length}/${WRITING_AI_REQUIREMENT_MAX}`)
  reqBox.addEventListener('input', () => {
    aiwSetRequirement(reqBox.value)
    reqCount.textContent = `${reqBox.value.length}/${WRITING_AI_REQUIREMENT_MAX}`
    const errEl = S.transient.aiwEl && S.transient.aiwEl.querySelector('[data-aiw-req-err]')
    if (errEl) errEl.classList.remove('is-on')
    try { reqBox.setAttribute('aria-invalid', 'false') } catch { /* ignore */ }
  })
  reqBox.addEventListener('keydown', e => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.isComposing) {
      e.preventDefault(); e.stopPropagation()
      void aiwGenerate()
    }
  })
  const errEl = h('div', { class: 'wd-aiw-field-err', 'data-aiw-req-err': '1', role: 'alert' }, ic('warn', 12), tr('aiw.enterYourWritingBrief'))
  return h('div', { class: 'wd-aiw-config' },
    aiwSelectionExcerptCard(target),
    blocked ? h('div', { class: 'wd-aiw-msg is-warn', role: 'status' }, ic('warn', 13), info.message || tr('aiw.noAvailableWritingActionsCurrent')) : null,
    h('div', { class: 'wd-aiw-acts-wrap' },
      h('div', { class: 'wd-aiw-group' },
        h('div', { class: 'wd-aiw-group-t' }, tr('aiw.quickRewrites')),
        h('div', { class: 'wd-aiw-acts' }, actions),
      ),
    ),
    h('label', { class: 'wd-aiw-field' },
      h('span', { class: 'wd-aiw-field-head' },
        h('span', { class: 'wd-aiw-field-t' }, isCustom ? tr('aiw.writingBriefRequired') : tr('aiw.additionalRequirementsOptional')),
        reqCount,
      ),
      reqBox,
      errEl,
    ),
    h('div', { class: 'wd-aiw-hint' }, ic('info', 12), aiwContextHint(target, a.actionId)),
    h('div', { class: 'wd-aiw-foot' },
      h('button', { type: 'button', class: 'wd-btn wd-btn-sm', onClick: () => aiwClose() }, tr('common.cancel')),
      h('button', {
        type: 'button', class: 'wd-btn wd-btn-sm wd-btn-primary', 'data-aiw-generate': '1',
        title: tr('aiw.generatePreviewCtrlEnter'), disabled: blocked,
        onClick: () => { void aiwGenerate() },
      }, ic('spark', 13), tr('aiw.generatePreview')),
    ),
  )
}
