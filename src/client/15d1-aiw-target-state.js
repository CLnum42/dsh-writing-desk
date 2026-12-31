/* ───────────── AI 写作：目标快照、本地过期判定与写回在途短暂只读 ─────────────
 *
 * 生成 / 预览期间正文保持可编辑；目标内容或选区上下文变化时，面板实时提示「结果已过期」并禁用应用。
 * 真正写回（applying）期间只把目标编辑区短暂设为只读（仍可滚动、选中、复制），请求结束立即恢复。
 * 服务端 targetFingerprint 校验仍是最终兜底，这里不负责写回。 */


/** 当前视图键：AI 写作面板只属于打开它的那一步（①素材 / ②提纲 / ③章节 / ④全稿），不跨视图迁移。 */
function aiwViewKeyNow() {
  const mode = S.ui && S.ui.mode
  if (mode === 'library') return 'library:' + (S.ui.noteView === 'board' ? 'board' : 'list') + ':' + String(S.ui.libTab || '')
  return String(mode || '')
}

/** AI 写作面板是否对当前视图有效：未记录 viewKey 的旧状态按当前视图认领，记录后必须与当前视图一致。 */
function aiwIsOpenForCurrentView() {
  const a = S.ui && S.ui.aiw
  if (!a || !a.open || !a.target || !S.data.project) return false
  return !a.viewKey || a.viewKey === aiwViewKeyNow()
}

/** 渲染前对账：视图切走后立即关闭原视图的 AI 写作面板（等同点关闭），避免面板 / 结果跨视图残留。 */
function aiwReconcileViewBinding() {
  const a = S.ui && S.ui.aiw
  if (!a || !a.open) return
  const key = aiwViewKeyNow()
  if (!a.viewKey) { a.viewKey = key; return }
  if (a.viewKey === key) return
  try { if (typeof aiwClose === 'function') aiwClose({ silent: true, noRender: true }) } catch { /* ignore */ }
}

/** 读取目标所属对象的当前纯文本（优先编辑器即时草稿 / 详情脏内容）。 */
function aiwOwnerTextFor(kind, targetId) {
  if (kind === 'note') {
    const st = S.transient.libDetailState
    if (st && st.kind === 'note' && st.id === targetId && typeof st.content === 'string') return st.content
    const n = (S.data.notes || []).find(x => x && x.id === targetId)
    return String((n && n.content) || '')
  }
  if (kind === 'plan') {
    const hit = findChapter(S.data.outline || [], targetId)
    const node = hit && hit.node
    if (!node) return ''
    let text = ''
    if (node.planDoc && typeof richDocToPlainText === 'function') {
      try { text = String(richDocToPlainText(node.planDoc) || '') } catch { text = '' }
    }
    if (!text.trim()) text = String(node.plan || node.gist || '')
    return text
  }
  if (kind === 'chapter') {
    const hit = findChapter(S.data.outline || [], targetId)
    return String((hit && hit.node && hit.node.draft) || '')
  }
  return ''
}

/** 读取目标当前正文的纯文本（选区返回选区文字本身，供动作可用性与展示使用）。 */
function aiwTargetPlainText(target) {
  if (!target) return ''
  if (target.kind === 'selection') return String((target.selection && target.selection.quote) || '')
  return aiwOwnerTextFor(target.kind, target.targetId)
}

function aiwCaptureTargetSnapshot(target) {
  if (!target) return null
  if (target.kind === 'selection') {
    const s = target.selection || {}
    return {
      kind: 'selection',
      ownerKind: target.sourceKind || '',
      targetId: target.targetId || '',
      quote: String(s.quote || ''),
      before: String(s.before || ''),
      after: String(s.after || ''),
      offsetHint: Number.isFinite(Number(s.offsetHint)) ? Number(s.offsetHint) : null,
    }
  }
  return { kind: target.kind || '', targetId: target.targetId || '', text: aiwOwnerTextFor(target.kind, target.targetId) }
}

function aiwSelectionSnapshotStillMatches(source, snap) {
  const s = String(source || '')
  const quote = String(snap.quote || '')
  if (!quote) return false
  const before = String(snap.before || '')
  const after = String(snap.after || '')
  const checkCtx = pos => {
    if (before && s.slice(Math.max(0, pos - before.length), pos) !== before) return false
    if (after && s.slice(pos + quote.length, pos + quote.length + after.length) !== after) return false
    return true
  }
  const hint = snap.offsetHint
  if (Number.isFinite(hint) && hint >= 0 && s.slice(hint, hint + quote.length) === quote && checkCtx(hint)) return true
  let hits = 0
  let from = 0
  while (from <= s.length) {
    const pos = s.indexOf(quote, from)
    if (pos < 0) break
    if (checkCtx(pos)) hits++
    if (hits > 1) return false
    from = pos + Math.max(1, quote.length)
  }
  return hits === 1
}

/** 返回 '' 表示仍可应用；否则返回 'selection-changed' / 'target-changed'。每次按当前数据重算，不累积。 */
function aiwTaskLocalStaleReason(task) {
  const snap = task && task.targetSnapshot
  if (!snap) return ''
  if (snap.kind === 'selection') {
    return aiwSelectionSnapshotStillMatches(aiwOwnerTextFor(snap.ownerKind, snap.targetId), snap) ? '' : 'selection-changed'
  }
  return aiwOwnerTextFor(snap.kind, snap.targetId) === String(snap.text == null ? '' : snap.text) ? '' : 'target-changed'
}

function aiwStaleLocalMessage(reason) {
  return tr(reason === 'selection-changed' ? 'aiw.staleLocalSelectionChanged' : 'aiw.staleLocalTargetChanged')
}

/** 只更新面板里的过期提示与按钮可用性，不重绘面板、不惊动正文编辑器焦点。 */
function aiwRefreshTaskStaleDom() {
  const task = S.transient.aiwTask
  const host = S.transient.aiwEl
  const panel = host && typeof host.querySelector === 'function' ? host.querySelector('.wd-aiw-panel') : null
  if (!task || !panel) return ''
  const status = task.status
  if (status !== 'streaming' && status !== 'done') { try { panel.dataset.aiwLocalStale = '' } catch { /* ignore */ } return '' }
  const reason = aiwTaskLocalStaleReason(task)
  task.localStaleReason = reason
  try { panel.dataset.aiwLocalStale = reason } catch { /* ignore */ }
  const preview = panel.querySelector('.wd-aiw-preview')
  if (preview) {
    let banner = preview.querySelector('[data-aiw-stale-local]')
    if (reason) {
      if (!banner) {
        banner = h('div', { class: 'wd-aiw-msg is-warn', role: 'alert', dataset: { aiwStaleLocal: '1' } })
        preview.insertBefore(banner, preview.firstElementChild || null)
      }
      banner.replaceChildren(ic('warn', 13), h('span', null, aiwStaleLocalMessage(reason)))
    } else if (banner) banner.remove()
  }
  if (status === 'done') {
    const applyBtn = panel.querySelector('[data-aiw-apply]')
    if (applyBtn) {
      applyBtn.disabled = !!reason
      if (reason) applyBtn.setAttribute('aria-disabled', 'true'); else applyBtn.removeAttribute('aria-disabled')
    }
    const modeSel = panel.querySelector('[data-aiw-mode]')
    if (modeSel) modeSel.disabled = !!reason
    const regen = panel.querySelector('[data-aiw-regen]')
    if (regen && regen.classList) regen.classList.toggle('wd-btn-primary', !!reason)
  }
  return reason
}

function aiwSetApplyingReadOnly(task, on) {
  if (!task) return
  if (!on) {
    const lock = task.applyLock
    if (!lock) return
    task.applyLock = null
    for (const [handle, prev] of lock.handles) {
      try { if (handle && typeof handle.setReadOnly === 'function') handle.setReadOnly(prev === true) } catch { /* ignore */ }
    }
    for (const [el, prev] of lock.els) {
      try {
        if (prev.ce !== undefined) {
          if (prev.ce == null) el.removeAttribute('contenteditable'); else el.setAttribute('contenteditable', prev.ce)
        } else if (prev.ro !== undefined) el.readOnly = prev.ro
      } catch { /* ignore */ }
    }
    return
  }
  const lock = task.applyLock || (task.applyLock = { handles: new Map(), els: new Map() })
  const addHandle = handle => {
    if (!handle || lock.handles.has(handle)) return
    let prev = false
    let dom = null
    let domPrevCe
    try {
      prev = typeof handle.isReadOnly === 'function' ? handle.isReadOnly() === true : false
      dom = handle.view && handle.view.dom
      if (dom && dom.hasAttribute && !lock.els.has(dom)) domPrevCe = dom.getAttribute('contenteditable')
    } catch { /* ignore */ }
    lock.handles.set(handle, prev)
    try { if (typeof handle.setReadOnly === 'function') handle.setReadOnly(true) } catch { /* ignore */ }
    try {
      if (dom && domPrevCe !== undefined && !lock.els.has(dom)) {
        lock.els.set(dom, { ce: domPrevCe })
        dom.setAttribute('contenteditable', 'false')
      }
    } catch { /* ignore */ }
  }
  const addEl = el => {
    if (!el || lock.els.has(el)) return
    try {
      if (el.hasAttribute && el.hasAttribute('contenteditable')) {
        lock.els.set(el, { ce: el.getAttribute('contenteditable') })
        el.setAttribute('contenteditable', 'false')
      } else if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT' || 'readOnly' in el) {
        lock.els.set(el, { ro: !!el.readOnly })
        el.readOnly = true
      }
    } catch { /* ignore */ }
  }
  const target = task.target || {}
  const ownerKind = target.kind === 'selection' ? target.sourceKind : target.kind
  const targetId = target.targetId || ''
  if (!rootEl || !rootEl.querySelectorAll || !targetId) return
  if (ownerKind === 'chapter') {
    try {
      const eds = S.transient.richChapterEditors
      const e = eds && typeof eds.get === 'function' ? eds.get(targetId) : null
      if (e && e.handle) addHandle(e.handle)
    } catch { /* ignore */ }
    try {
      const q = `[data-chapter-id="${targetId}"]`
      for (const el of rootEl.querySelectorAll(`.wd-rich-chapter-host${q} [contenteditable], .wd-rich-body-host${q} [contenteditable], .wd-body-sec${q} [contenteditable], .wd-draft${q}`)) addEl(el)
      const host = rootEl.querySelector('.wd-center')
      if (host && !lock.els.size) for (const el of host.querySelectorAll('[contenteditable], .wd-draft')) addEl(el)
    } catch { /* ignore */ }
  } else if (ownerKind === 'plan') {
    try {
      const eds = S.transient.boardPlanEditors
      if (eds && typeof eds.values === 'function') for (const e of eds.values()) if (e && e.nodeId === targetId && e.handle) addHandle(e.handle)
    } catch { /* ignore */ }
    try {
      for (const el of rootEl.querySelectorAll(`.wd-plan-sec[data-chapter-id="${targetId}"] [contenteditable], .wd-plan-rich-host[data-plan-node="${targetId}"] [contenteditable]`)) addEl(el)
    } catch { /* ignore */ }
  } else if (ownerKind === 'note') {
    try {
      const st = S.transient.libDetailState
      if (st && st.kind === 'note' && st.id === targetId && st._richEditor) addHandle(st._richEditor)
    } catch { /* ignore */ }
    try { for (const el of rootEl.querySelectorAll('.wd-note-editorwrap [contenteditable], .wd-note-editorwrap textarea')) addEl(el) } catch { /* ignore */ }
  }
}
/** 选区目标构造：保留原始 quote（含首尾空白）与前后 80 字上下文。 */
function aiwSelectionTarget(sel, sourceKind, targetId) {
  if (!sel) return null
  const text = String(sel.text || sel.quote || '')
  const draft = String(sel.draft || '')
  const start = Number.isFinite(Number(sel.start)) ? Math.max(0, Number(sel.start)) : 0
  return {
    kind: 'selection', sourceKind, targetId,
    selection: {
      quote: text, offsetHint: start,
      before: draft.slice(Math.max(0, start - 80), start),
      after: draft.slice(start + text.length, start + text.length + 80),
    },
  }
}

function aiwTargetFromSelection(sel) {
  if (!sel) return null
  if (sel.sourceKind === 'note') return aiwSelectionTarget(sel, 'note', sel.targetId || sel.noteId)
  if (sel.sourceKind === 'plan') return aiwSelectionTarget(sel, 'plan', sel.targetId || sel.chapterId)
  return aiwSelectionTarget(sel, 'chapter', sel.chapterId || sel.targetId)
}

function aiwTextHash(text) {
  let hsh = 2166136261
  const str = String(text || '')
  for (let i = 0; i < str.length; i++) { hsh ^= str.charCodeAt(i); hsh = Math.imul(hsh, 16777619) >>> 0 }
  return hsh.toString(36)
}

function aiwTargetKey(target) {
  if (!target) return ''
  const pid = (S.data.project && S.data.project.id) || 'p'
  if (target.kind === 'selection') {
    const r = target.selection || {}
    const sign = aiwTextHash(`${r.quote || ''}\u0001${r.before || ''}\u0001${r.after || ''}`)
    return `${pid}:sel:${target.sourceKind || ''}:${target.targetId || ''}:${Number(r.offsetHint) || 0}:${sign}`
  }
  return `${pid}:${target.kind || ''}:${target.targetId || ''}`
}

/** 两个写作目标是否指向同一对象 / 同一选区快照（用于切换确认与当前任务复用判定）。 */
function aiwSameTarget(a, b) {
  if (!a || !b) return false
  if (a.kind !== b.kind) return false
  if (a.kind !== 'selection') return (a.targetId || '') === (b.targetId || '')
  const sa = a.selection || {}, sb = b.selection || {}
  return (a.sourceKind || '') === (b.sourceKind || '')
    && (a.targetId || '') === (b.targetId || '')
    && String(sa.quote || '') === String(sb.quote || '')
    && String(sa.before || '') === String(sb.before || '')
    && String(sa.after || '') === String(sb.after || '')
}

/** 动作标签映射：共享 ACTIONS.label 固定中文，这里映射为当前界面语言的语义 key。 */
function aiwActionDisplayLabel(actionId, fallbackLabel) {
  const key = WRITING_AI_ACTION_LABEL_KEYS[actionId]
  return key ? tr(key) : (fallbackLabel || '')
}

function aiwLimitLabel(n) {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

function aiwNoteLooksFragmentary(text) {
  const s = String(text || '').trim()
  if (!s || s.length > 600) return false
  if (/^(?:[-*•]\s+|\d+[.、)]\s*)/m.test(s)) return true
  const lines = s.split(/\n+/).map(x => x.trim()).filter(Boolean)
  return lines.length >= 2 && lines.filter(l => l.length <= 40).length >= 2
}

/** 按目标当前内容决定可用动作、推荐动作和是否超长；隐藏会对空内容 / 超长内容必然失败的动作。 */
function aiwTargetAvailability(target) {
  if (!target || !target.kind) return { actions: [], recommended: '', empty: false, overLimit: false, limit: 0, message: '' }
  const kind = target.kind
  const base = writingAiActionsForTarget(kind)
  if (kind === 'selection') {
    const quote = String((target.selection && target.selection.quote) || '').trim()
    const limit = WRITING_AI_SELECTION_MAX_CHARS
    const overLimit = quote.length > limit
    return {
      actions: overLimit || !quote ? [] : base,
      recommended: overLimit || !quote ? '' : (base[0] || ''),
      empty: !quote, overLimit, limit,
      message: (overLimit ? tr('aiw.selectionOverLimitMsg', { limit: aiwLimitLabel(limit) }) : (quote ? '' : tr('aiw.selectTextHandleFirst'))),
    }
  }
  const text = aiwTargetPlainText(target).trim()
  const limit = kind === 'plan' ? WRITING_AI_PLAN_MAX_CHARS : WRITING_AI_MAX_CHARS
  const empty = !text
  const overLimit = text.length > limit
  if (overLimit) {
    return { actions: [], recommended: '', empty, overLimit, limit, message: tr('aiw.contentOverLimitMsg', { limit: aiwLimitLabel(limit) }) }
  }
  let ids = base.slice()
  let recommended = ids[0] || ''
  if (kind === 'note') {
    if (empty) { ids = ['note.custom']; recommended = 'note.custom' }
    else recommended = aiwNoteLooksFragmentary(text) ? 'note.organize_paragraphs' : 'note.polish'
  } else if (kind === 'plan') {
    if (empty) { ids = ['plan.compose_from_notes', 'plan.custom']; recommended = 'plan.compose_from_notes' }
  } else if (kind === 'chapter') {
    if (empty) { ids = ['chapter.draft_from_plan', 'chapter.custom']; recommended = 'chapter.draft_from_plan' }
    else { ids = ['chapter.continue', 'chapter.rewrite', 'chapter.polish', 'chapter.custom']; recommended = 'chapter.continue' }
  }
  ids = ids.filter(id => base.includes(id))
  return { actions: ids, recommended, empty, overLimit, limit, message: '' }
}

function aiwActionListForTarget(target) {
  return aiwTargetAvailability(target).actions
}

/** 草稿为空禁止应用；判断与输入框值保持同一字符串口径。 */
function aiwDraftIsEmpty(task) {
  return !String(task && task.text != null ? task.text : '').trim()
}

/** 当前草稿是否已偏离模型原始结果（决定「恢复 AI 原始结果」按钮是否显示）。 */
function aiwDraftIsModified(task) {
  if (!task) return false
  return String(task.text == null ? '' : task.text) !== String(task.originalText == null ? '' : task.originalText)
}

/** 取消排队中的草稿校验，并让在途校验响应失效。 */
function aiwCancelDraftValidation(task) {
  if (!task) return
  if (task.validateTimer) { try { clearTimeout(task.validateTimer) } catch { /* ignore */ } task.validateTimer = null }
  task.validateSeq = (Number(task.validateSeq) || 0) + 1
}

/** 编辑草稿后短防抖校验；输入法组合阶段由调用方跳过，compositionend 后再排。 */
function aiwScheduleDraftValidation(task, delay) {
  if (!task || S.transient.aiwTask !== task || task.status !== 'done') return
  if (task.validateTimer) { try { clearTimeout(task.validateTimer) } catch { /* ignore */ } task.validateTimer = null }
  task.validationState = 'pending'
  task.validationError = ''
  if (typeof task.validateNotify === 'function') task.validateNotify(task)
  const wait = Number.isFinite(Number(delay)) ? Math.max(0, Number(delay)) : 180
  task.validateTimer = setTimeout(() => {
    task.validateTimer = null
    if (S.transient.aiwTask !== task || task.status !== 'done') return
    void aiwRunDraftValidation(task)
  }, wait)
}

/** POST /writing-ai/validate：无模型、不改数据；请求序号兜底旧响应不覆盖新输入，失败保留旧统计。 */
async function aiwRunDraftValidation(task) {
  if (!task || !S.data.project || S.transient.aiwTask !== task || task.status !== 'done') return
  const pid = S.data.project.id
  const seq = (Number(task.validateSeq) || 0) + 1
  task.validateSeq = seq
  task.validationState = 'pending'
  task.validationError = ''
  if (typeof task.validateNotify === 'function') task.validateNotify(task)
  const mode = task.applyMode || task.defaultApplyMode || ''
  try {
    const r = await api(`/projects/${pid}/writing-ai/validate`, { method: 'POST', body: {
      actionId: task.actionId, target: task.target, text: String(task.text == null ? '' : task.text), applyMode: mode,
    } })
    if (S.transient.aiwTask !== task || task.status !== 'done' || task.validateSeq !== seq) return
    task.preview = {
      ...(task.preview || {}),
      wordCount: r && typeof r.wordCount === 'number' ? r.wordCount : null,
      charCount: r && typeof r.charCount === 'number' ? r.charCount : null,
      wordDelta: r && r.wordDelta ? r.wordDelta : null,
      citationDelta: r && r.citationDelta ? r.citationDelta : null,
      structureDelta: r && r.structureDelta ? r.structureDelta : null,
      warnings: r && Array.isArray(r.warnings) ? r.warnings : [],
    }
    task.warnings = task.preview.warnings
    task.emptyDraft = !!(r && r.empty)
    task.validationState = 'idle'
    task.validationError = ''
    if (typeof task.validateNotify === 'function') task.validateNotify(task)
  } catch (e) {
    if (S.transient.aiwTask !== task || task.status !== 'done' || task.validateSeq !== seq) return
    task.validationState = 'error'
    task.validationError = e && e.message ? e.message : String(e || '')
    if (typeof task.validateNotify === 'function') task.validateNotify(task)
  }
}
