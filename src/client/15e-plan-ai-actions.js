/* ── ② AI 提纲：动作层（段落改写 / 空白节按笔记起草 / 结构诊断；全部先预览后写回，写前自动留提纲版本） ── */

/** 从规划稿编辑器选区提取所在顶层段落序号；跨段 / 非文字段落返回 -1（不提供改写）。 */
function planAiSelectionMetaFromView(view, from, to) {
  if (!view || !view.state || !view.state.doc || !Number.isFinite(from) || !Number.isFinite(to)) return { blockIndex: -1 }
  let pos = 0
  let index = -1
  let block = null
  view.state.doc.forEach((child, i) => {
    if (block) return
    const start = pos + 1
    const end = pos + child.nodeSize - 1
    if (from >= start && to <= end) { block = child; index = i }
    pos += child.nodeSize
  })
  if (!block || block.type.name !== 'paragraph') return { blockIndex: -1 }
  let text = ''
  let atomCount = 0
  block.forEach(n => { if (n.isText) text += n.text; else atomCount++ })
  if (!text.trim()) return { blockIndex: -1 }
  return { blockIndex: index, atomCount }
}

function planAiApplyLocalResult(r, st, toastKey) {
  try { releaseLiveRichChapterEditors() } catch { /* ignore */ }
  try { boardPlanResetEditors() } catch { /* ignore */ }
  setOutlineData(r.chapters || S.data.outline)
  clearWordCountCache()
  if (typeof r.revision === 'number') S.data.outlineRevision = r.revision
  if (typeof r.planRevision === 'number') S.data.planRevision = r.planRevision
  markOutlineSynced()
  if (st) { st.applied = { beforeVersionId: r.beforeVersionId || '', versionId: (r.version && r.version.id) || '', planRevision: r.planRevision } }
  try { render() } catch { /* ignore */ }
  toast(tr(toastKey))
}

async function planAiRunDiagnosis(target) {
  if (!S.data.project) return
  const st = S.transient.planAi
  if (!st || st.diag.loading) return
  if (typeof requireModel === 'function' && !requireModel()) return
  st.diag.loading = true
  st.diag.error = ''
  st.view = 'diag'
  try { if (typeof renderAiWritingPanel === 'function') renderAiWritingPanel() } catch { /* ignore */ }
  const run = st.diag
  try {
    const r = await api(`/projects/${S.data.project.id}/outline/audit`, {
      method: 'POST', body: { provider: S.ui.model.provider, model: S.ui.model.model },
    })
    if (!S.transient.planAi || S.transient.planAi.chapterId !== st.chapterId) return
    run.result = r || {}
    run.loading = false
    run.done = true
  } catch (e) {
    if (!S.transient.planAi || S.transient.planAi.chapterId !== st.chapterId) return
    run.loading = false
    run.error = (e && e.message) || tr('settings.unknownError')
  }
  try { if (typeof renderAiWritingPanel === 'function') renderAiWritingPanel() } catch { /* ignore */ }
}

async function planAiRunRewrite(st) {
  if (!S.data.project || !st) return
  if (typeof requireModel === 'function' && !requireModel()) return
  if (st.rewrite.loading) return
  st.view = 'rewrite'
  st.rewrite.loading = true
  st.rewrite.error = ''
  st.rewrite.applied = null
  try { if (typeof renderAiWritingPanel === 'function') renderAiWritingPanel() } catch { /* ignore */ }
  try {
    const r = await api(`/projects/${S.data.project.id}/chapters/${encodeURIComponent(st.chapterId)}/plan-ai/rewrite`, {
      method: 'POST',
      body: {
        blockIndex: st.selectionBlockIndex,
        action: st.rewrite.action || 'logic',
        requirement: st.rewrite.requirement || '',
        provider: S.ui.model.provider,
        model: S.ui.model.model,
      },
    })
    if (S.transient.planAi !== st) return
    st.rewrite.result = r
    st.rewrite.suggestion = r.suggestionTemplate || ''
    st.rewrite.loading = false
    st.rewrite.stale = false
  } catch (e) {
    if (S.transient.planAi !== st) return
    st.rewrite.loading = false
    st.rewrite.error = (e && e.message) || tr('settings.unknownError')
  }
  try { if (typeof renderAiWritingPanel === 'function') renderAiWritingPanel() } catch { /* ignore */ }
}

async function planAiApplyRewrite(st) {
  if (!S.data.project || !st || !st.rewrite.result || st.rewrite.applying) return
  if (st.rewrite.result.planRevision !== S.data.planRevision) { st.rewrite.stale = true; renderAiWritingPanel(); return }
  const ok = await confirmDialog({
    title: tr('planai.confirmRewriteTitle'),
    message: tr('planai.confirmRewriteMsg'),
    confirmText: tr('planai.applyParagraph'),
    cancelText: tr('common.cancel'),
  })
  if (!ok) return
  if (!(await flushSave())) { toast(tr('planai.stale'), 'err'); return }
  st.rewrite.applying = true
  st.rewrite.error = ''
  try { if (typeof renderAiWritingPanel === 'function') renderAiWritingPanel() } catch { /* ignore */ }
  try {
    const r = await api(`/projects/${S.data.project.id}/chapters/${encodeURIComponent(st.chapterId)}/plan-ai/rewrite/apply`, {
      method: 'POST',
      body: {
        blockIndex: st.rewrite.result.blockIndex,
        targetHash: st.rewrite.result.targetHash,
        suggestion: st.rewrite.suggestion,
        expectedPlanRevision: st.rewrite.result.planRevision,
      },
    })
    if (S.transient.planAi !== st) return
    st.rewrite.applying = false
    if (r && r.unchanged) { toast(tr('planai.unchanged')); return }
    planAiApplyLocalResult(r, st, 'planai.applyOk')
  } catch (e) {
    if (S.transient.planAi !== st) return
    st.rewrite.applying = false
    if (e && e.code === 'PLAN_AI_STALE') { st.rewrite.stale = true; st.rewrite.error = tr('planai.stale'); try { renderAiWritingPanel() } catch { /* ignore */ } return }
    st.rewrite.error = (e && e.message) || tr('settings.unknownError')
    try { renderAiWritingPanel() } catch { /* ignore */ }
  }
}

async function planAiRunDraft(st) {
  if (!S.data.project || !st) return
  if (typeof requireModel === 'function' && !requireModel()) return
  if (st.draft.loading) return
  st.view = 'draft'
  st.draft.loading = true
  st.draft.error = ''
  st.draft.applied = null
  try { if (typeof renderAiWritingPanel === 'function') renderAiWritingPanel() } catch { /* ignore */ }
  try {
    const r = await api(`/projects/${S.data.project.id}/chapters/${encodeURIComponent(st.chapterId)}/plan-ai/draft`, {
      method: 'POST',
      body: { provider: S.ui.model.provider, model: S.ui.model.model },
    })
    if (S.transient.planAi !== st) return
    st.draft.result = r
    st.draft.text = r.text || ''
    st.draft.loading = false
    st.draft.stale = false
  } catch (e) {
    if (S.transient.planAi !== st) return
    st.draft.loading = false
    st.draft.error = (e && e.message) || tr('settings.unknownError')
  }
  try { if (typeof renderAiWritingPanel === 'function') renderAiWritingPanel() } catch { /* ignore */ }
}

async function planAiApplyDraft(st) {
  if (!S.data.project || !st || !st.draft.result || st.draft.applying) return
  if (!String(st.draft.text || '').trim()) { toast(tr('planai.draftEmpty'), 'warn'); return }
  if (st.draft.result.planRevision !== S.data.planRevision) { st.draft.stale = true; renderAiWritingPanel(); return }
  const ok = await confirmDialog({
    title: tr('planai.confirmDraftTitle'),
    message: tr('planai.confirmDraftMsg'),
    confirmText: tr('planai.applyDraft'),
    cancelText: tr('common.cancel'),
  })
  if (!ok) return
  if (!(await flushSave())) { toast(tr('planai.stale'), 'err'); return }
  st.draft.applying = true
  st.draft.error = ''
  try { if (typeof renderAiWritingPanel === 'function') renderAiWritingPanel() } catch { /* ignore */ }
  try {
    const r = await api(`/projects/${S.data.project.id}/chapters/${encodeURIComponent(st.chapterId)}/plan-ai/draft/apply`, {
      method: 'POST',
      body: { text: st.draft.text, expectedPlanRevision: st.draft.result.planRevision },
    })
    if (S.transient.planAi !== st) return
    st.draft.applying = false
    if (r && r.unchanged) { toast(tr('planai.unchanged')); return }
    planAiApplyLocalResult(r, st, 'planai.draftOk')
  } catch (e) {
    if (S.transient.planAi !== st) return
    st.draft.applying = false
    if (e && e.code === 'PLAN_AI_STALE') { st.draft.stale = true; st.draft.error = tr('planai.stale'); try { renderAiWritingPanel() } catch { /* ignore */ } return }
    st.draft.error = (e && e.message) || tr('settings.unknownError')
    try { renderAiWritingPanel() } catch { /* ignore */ }
  }
}

async function planAiRunOrganize(st) {
  if (!S.data.project || !st) return
  if (typeof requireModel === 'function' && !requireModel()) return
  if (st.organize.loading) return
  st.view = 'organize'
  st.organize.loading = true
  st.organize.error = ''
  st.organize.stale = false
  st.organize.result = null
  st.organize.compare = 'candidate'
  try { if (typeof renderAiWritingPanel === 'function') renderAiWritingPanel() } catch { /* ignore */ }
  try {
    const r = await api(`/projects/${S.data.project.id}/chapters/${encodeURIComponent(st.chapterId)}/plan-ai/organize`, {
      method: 'POST',
      body: {
        requirement: st.organize.requirement || '',
        provider: S.ui.model.provider,
        model: S.ui.model.model,
      },
    })
    if (S.transient.planAi !== st) return
    st.organize.result = r
    st.organize.loading = false
    st.organize.stale = false
  } catch (e) {
    if (S.transient.planAi !== st) return
    st.organize.loading = false
    st.organize.error = (e && e.message) || tr('settings.unknownError')
  }
  try { if (typeof renderAiWritingPanel === 'function') renderAiWritingPanel() } catch { /* ignore */ }
}

function planAiDiscardOrganize(st) {
  if (!st) return
  st.organize.result = null
  st.organize.error = ''
  st.organize.stale = false
  st.organize.compare = 'candidate'
  st.organize.requirement = ''
  try { if (typeof renderAiWritingPanel === 'function') renderAiWritingPanel() } catch { /* ignore */ }
}

async function planAiApplyOrganize(st) {
  const org = st && st.organize
  const r0 = org && org.result
  if (!S.data.project || !r0 || !r0.valid || org.applying) return
  if (org.stale || r0.planRevision !== S.data.planRevision) { org.stale = true; try { renderAiWritingPanel() } catch { /* ignore */ } return }
  const stats = r0.stats || {}
  const ok = await confirmDialog({
    title: tr('planai.confirmOrganizeTitle'),
    message: tr('planai.confirmOrganizeMsg', { blocks: Number(stats.blockCount) || 0, materials: Number(stats.materialsKept) || 0 }),
    confirmText: tr('planai.applyOrganize'),
    cancelText: tr('common.cancel'),
  })
  if (!ok) return
  if (!(await flushSave())) { toast(tr('planai.stale'), 'err'); return }
  org.applying = true
  org.error = ''
  try { if (typeof renderAiWritingPanel === 'function') renderAiWritingPanel() } catch { /* ignore */ }
  try {
    const r = await api(`/projects/${S.data.project.id}/chapters/${encodeURIComponent(st.chapterId)}/plan-ai/organize/apply`, {
      method: 'POST',
      body: {
        candidate: r0.candidate,
        expectedPlanRevision: r0.planRevision,
        sourceHash: r0.sourceHash,
      },
    })
    if (S.transient.planAi !== st) return
    org.applying = false
    if (r && r.unchanged) { toast(tr('planai.unchanged')); return }
    st.view = 'cards'
    org.result = null
    org.requirement = ''
    planAiApplyLocalResult(r, st, 'planai.organizeOk')
  } catch (e) {
    if (S.transient.planAi !== st) return
    org.applying = false
    if (e && e.code === 'PLAN_AI_STALE') { org.stale = true; org.error = tr('planai.stale'); try { renderAiWritingPanel() } catch { /* ignore */ } return }
    org.error = (e && e.message) || tr('settings.unknownError')
    try { renderAiWritingPanel() } catch { /* ignore */ }
  }
}

async function planAiUndoApplied(st) {
  const applied = st && st.applied
  if (!applied || !applied.beforeVersionId || !S.data.project) return
  if (!(await flushSave())) return
  try {
    const beforeVid = applied.beforeVersionId
    const r = await api(`/projects/${S.data.project.id}/plan-versions/${encodeURIComponent(beforeVid)}/restore`, {
      method: 'POST',
      body: { expectedPlanRevision: typeof S.data.planRevision === 'number' ? S.data.planRevision : 0 },
    })
    try { releaseLiveRichChapterEditors() } catch { /* ignore */ }
    try { boardPlanResetEditors() } catch { /* ignore */ }
    setOutlineData(r.chapters || S.data.outline)
    clearWordCountCache()
    if (typeof r.revision === 'number') S.data.outlineRevision = r.revision
    if (typeof r.planRevision === 'number') S.data.planRevision = r.planRevision
    S.data.planVersions = r.planVersions || S.data.planVersions
    markOutlineSynced()
    st.applied = null
    toast(tr('planai.undoOk'))
    try { render() } catch { /* ignore */ }
  } catch (e) {
    toast((e && e.message) || tr('settings.unknownError'), 'err')
  }
}
