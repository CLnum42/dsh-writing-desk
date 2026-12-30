/* ───────────── AI 写作：预览草稿编辑（纯文本 textarea / 选区对比切换 / 恢复原始结果 / 校验状态就地更新） ───────────── */

function aiwDraftCanCompare(task) {
  if (!task || task.status !== 'done') return false
  const target = task.target || {}
  if (target.kind !== 'selection') return false
  const mode = task.applyMode || task.defaultApplyMode || ''
  if (mode !== 'replace_selection') return false
  return !!(target.selection && String(target.selection.quote || '').trim())
}

function aiwEnsureDraftDefaults(task) {
  if (!task) return
  if (task.originalText == null) task.originalText = String(task.text || '')
  if (!task.draftView) task.draftView = aiwDraftCanCompare(task) ? 'compare' : 'edit'
  if (task.validationState == null) task.validationState = 'idle'
  task.validateNotify = aiwUpdateDraftValidationDom
}

function aiwToggleHiddenAttr(el, hidden) {
  if (!el) return
  try {
    el.hidden = !!hidden
    if (hidden) el.setAttribute('hidden', ''); else el.removeAttribute('hidden')
  } catch { /* ignore */ }
}

function aiwBuildDraftValidationStatus(task) {
  const state = (task && task.validationState) || 'idle'
  const cls = 'wd-aiw-validate' + (state === 'pending' ? ' is-pending' : state === 'error' ? ' is-err' : ' is-hidden')
  const label = state === 'pending' ? tr('aiw.updatingValidation') : (state === 'error' ? tr('aiw.validateUnavailable') : '')
  return h('div', {
    class: cls, 'data-aiw-validate-status': '1', role: 'status', 'aria-live': 'polite',
    title: state === 'error' && task && task.validationError ? String(task.validationError) : '',
  }, label)
}

function aiwBuildWarningsNode(warnings) {
  const list = Array.isArray(warnings) ? warnings : []
  if (!list.length) return null
  return h('div', { class: 'wd-aiw-warns', 'data-aiw-warnings': '1' }, list.map(w => h('div', {
    class: 'wd-aiw-warnline' + (w.level === 'error' ? ' is-err' : ''),
    dataset: { aiwWarn: w.code || '' },
  }, ic('warn', 12), w.message)))
}

function aiwBuildDraftEditor(task) {
  const ta = h('textarea', {
    class: 'wd-textarea wd-aiw-draft', rows: '8',
    'data-aiw-stream': '1', 'data-aiw-draft-editor': '1',
    'aria-label': tr('aiw.editableDraftAria'), spellcheck: 'false',
  })
  aiwEnsureDraftDefaults(task)
  ta.value = String(task.text || '')
  ta.addEventListener('compositionstart', () => { task.composing = true })
  ta.addEventListener('compositionend', () => {
    task.composing = false
    if (S.transient.aiwTask !== task || task.status !== 'done') return
    task.text = ta.value
    aiwScheduleDraftValidation(task)
  })
  ta.addEventListener('input', e => {
    task.text = ta.value
    if (S.transient.aiwTask !== task || task.status !== 'done') return
    // 输入法组合期间只同步本地草稿与按钮可用性，不发校验请求；compositionend 再排防抖校验。
    if (task.composing || (e && e.isComposing)) { aiwUpdateDraftValidationDom(task); return }
    aiwScheduleDraftValidation(task)
  })
  return ta
}

function aiwBuildRestoreButton(task) {
  const btn = h('button', {
    type: 'button', class: 'wd-btn wd-btn-sm wd-aiw-restore', 'data-aiw-restore-original': '1',
    onClick: () => aiwRestoreDraftOriginal(task),
  }, tr('aiw.restoreAiDraft'))
  aiwToggleHiddenAttr(btn, !aiwDraftIsModified(task))
  return btn
}

function aiwBuildDraftBlock(task) {
  aiwEnsureDraftDefaults(task)
  const canCompare = aiwDraftCanCompare(task)
  const view = canCompare && task.draftView === 'compare' ? 'compare' : 'edit'
  const tabs = canCompare
    ? h('div', { class: 'wd-aiw-draft-tabs', role: 'group', 'aria-label': tr('aiw.aiWritingResultPreview') },
      h('button', {
        type: 'button', class: 'wd-btn wd-btn-sm wd-aiw-draft-tab' + (view === 'compare' ? ' is-on' : ''),
        'data-aiw-draft-view': 'compare', 'aria-pressed': view === 'compare' ? 'true' : 'false',
        onClick: () => aiwSetDraftView(task, 'compare'),
      }, tr('aiw.viewCompare')),
      h('button', {
        type: 'button', class: 'wd-btn wd-btn-sm wd-aiw-draft-tab' + (view === 'edit' ? ' is-on' : ''),
        'data-aiw-draft-view': 'edit', 'aria-pressed': view === 'edit' ? 'true' : 'false',
        onClick: () => aiwSetDraftView(task, 'edit'),
      }, tr('aiw.viewEditDraft')),
    )
    : null
  const editor = canCompare && view === 'compare'
    ? aiwBuildDiff(aiwSelectionDiffBefore(task), String(task.text || ''))
    : aiwBuildDraftEditor(task)
  const meta = h('div', { class: 'wd-aiw-draft-meta' },
    aiwBuildRestoreButton(task),
    h('div', { class: 'wd-aiw-validate-host', 'data-aiw-validate-host': '1' }, aiwBuildDraftValidationStatus(task)),
  )
  return h('div', { class: 'wd-aiw-draftwrap', 'data-aiw-draft-view-current': view }, tabs, editor, meta)
}

function aiwSetDraftView(task, view) {
  if (!task || S.transient.aiwTask !== task) return
  if (view === 'compare' && !aiwDraftCanCompare(task)) view = 'edit'
  task.draftView = view === 'compare' ? 'compare' : 'edit'
  renderAiWritingPanel()
}

function aiwRestoreDraftOriginal(task) {
  if (!task || S.transient.aiwTask !== task) return
  task.text = String(task.originalText == null ? '' : task.originalText)
  const editor = S.transient.aiwEl && S.transient.aiwEl.querySelector('[data-aiw-draft-editor]')
  if (editor) {
    try { editor.value = task.text; editor.focus({ preventScroll: true }) } catch { /* ignore */ }
  }
  task.validateNotify = aiwUpdateDraftValidationDom
  aiwScheduleDraftValidation(task, 0)
}

function aiwReplaceHostChildren(host, child) {
  if (!host) return
  if (typeof host.replaceChildren === 'function') { if (child) host.replaceChildren(child); else host.replaceChildren(); return }
  host.textContent = ''
  if (child) host.appendChild(child)
}

/** 草稿编辑 / 校验响应后就地更新统计、警告、状态与按钮可用性，不重绘面板、不抢输入框焦点/光标。 */
function aiwUpdateDraftValidationDom(task) {
  if (!task) return
  const host = S.transient.aiwEl
  const panel = host && typeof host.querySelector === 'function' ? host.querySelector('.wd-aiw-panel') : null
  if (!panel) return
  const statsHost = panel.querySelector('[data-aiw-stats-host]')
  if (statsHost) aiwReplaceHostChildren(statsHost, aiwBuildStats(task))
  const warnHost = panel.querySelector('[data-aiw-warnings-host]')
  if (warnHost) aiwReplaceHostChildren(warnHost, aiwBuildWarningsNode((task.preview && task.preview.warnings) || task.warnings || []))
  const statusHost = panel.querySelector('[data-aiw-validate-host]')
  if (statusHost) aiwReplaceHostChildren(statusHost, aiwBuildDraftValidationStatus(task))
  const restore = panel.querySelector('[data-aiw-restore-original]')
  if (restore) aiwToggleHiddenAttr(restore, !aiwDraftIsModified(task))
  if (task.status === 'done') {
    const applyBtn = panel.querySelector('[data-aiw-apply]')
    if (applyBtn) {
      const reason = aiwTaskLocalStaleReason(task)
      const disable = !!reason || aiwDraftIsEmpty(task)
      applyBtn.disabled = disable
      if (disable) applyBtn.setAttribute('aria-disabled', 'true'); else applyBtn.removeAttribute('aria-disabled')
    }
    const regen = panel.querySelector('[data-aiw-regen]')
    if (regen && regen.classList) regen.classList.toggle('wd-btn-primary', !!aiwTaskLocalStaleReason(task))
  }
}