/* ───────────── AI 写作：目标快照、本地过期判定与写回在途短暂只读 ─────────────
 *
 * 生成 / 预览期间正文保持可编辑；目标内容或选区上下文变化时，面板实时提示「结果已过期」并禁用应用。
 * 真正写回（applying）期间只把目标编辑区短暂设为只读（仍可滚动、选中、复制），请求结束立即恢复。
 * 服务端 targetFingerprint 校验仍是最终兜底，这里不负责写回。 */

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