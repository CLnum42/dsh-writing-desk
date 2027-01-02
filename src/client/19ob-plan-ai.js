/* ───────────────────────── ② AI 提纲面板：壳层 + 结构诊断 + 段落改写 + 空白起草 + 节内整理 ─────────────────────────
 * 复用统一 AI 写作面板的右栏槽位与生命周期（target.kind === 'plan'），只生成建议、不直接改写：
 * 全部采用前先预览可编辑结果，用户确认后服务端校验一致性 → 自动留提纲版本 → 仅写入目标范围。 */

function planAiDocHasAtoms(doc) {
  let n = 0
  const walk = x => {
    if (!x || typeof x !== 'object') return
    if (x.type !== 'text' && x.type !== 'paragraph' && x.type !== 'doc') { n++; return }
    if (Array.isArray(x.content)) x.content.forEach(walk)
  }
  if (doc && Array.isArray(doc.content)) doc.content.forEach(walk)
  return n > 0
}

function planAiHasContent(node) {
  if (!node) return false
  let text = ''
  try { if (node.planDoc && typeof richDocToPlainText === 'function') text = String(richDocToPlainText(node.planDoc) || '') } catch { text = '' }
  if (text.trim()) return true
  if (node.planDoc && planAiDocHasAtoms(node.planDoc)) return true
  if (String(node.plan || node.gist || '').trim()) return true
  return false
}

function planAiEnsureState(target, opts) {
  const chapterId = String((target && target.targetId) || '')
  const selectionText = String((opts && opts.selectionText) || '')
  const selIndex = opts && typeof opts.selectionBlockIndex === 'number' ? opts.selectionBlockIndex : -1
  let st = S.transient.planAi
  if (!st || st.chapterId !== chapterId) {
    st = S.transient.planAi = {
      chapterId, selectionText: '', selectionBlockIndex: -1, view: 'cards', applied: null,
      diag: { loading: false, error: '', result: null, done: false },
      rewrite: { action: 'logic', requirement: '', loading: false, error: '', result: null, suggestion: '', applying: false, stale: false },
      draft: { loading: false, error: '', result: null, text: '', applying: false, stale: false },
      organize: { requirement: '', loading: false, error: '', result: null, applying: false, stale: false, compare: 'candidate' },
    }
  }
  if (opts && Object.prototype.hasOwnProperty.call(opts, 'selectionText')) {
    st.selectionText = selectionText
    st.selectionBlockIndex = selectionText ? selIndex : -1
    if (st.view === 'rewrite' && !selectionText) st.view = 'cards'
  }
  return st
}

function planAiClose() {
  S.transient.planAi = null
}

function planAiRepaint() {
  try { if (typeof renderAiWritingPanel === 'function') renderAiWritingPanel() } catch { /* ignore */ }
}

function planAiBackToCards(st) {
  st.view = 'cards'
  planAiRepaint()
}

function planAiCard(st, id, icon, title, desc, primary) {
  const btnText = id === 'diag' ? tr('planai.runDiag') : (id === 'draft' ? tr('planai.cardDraftTitle') : (id === 'rewrite' ? tr('planai.cardRewriteTitle') : tr('planai.cardOrganizeTitle')))
  const onClick = () => {
    if (id === 'diag') { void planAiRunDiagnosis(); return }
    if (id === 'draft') { void planAiRunDraft(st); return }
    if (id === 'rewrite') { st.view = 'rewrite'; planAiRepaint(); return }
    if (id === 'organize') { st.view = 'organize'; planAiRepaint() }
  }
  return h('div', { class: 'wd-pai-card' + (primary ? ' is-primary' : ''), dataset: { paiCard: id } },
    h('div', { class: 'wd-pai-card-head' }, ic(icon, 14), h('span', { class: 'wd-pai-card-t' }, title)),
    h('div', { class: 'wd-pai-card-d' }, desc),
    h('div', { class: 'wd-pai-card-acts' },
      h('button', { type: 'button', class: 'wd-btn wd-btn-sm' + (primary ? ' wd-btn-primary' : ''), dataset: { paiAction: id }, onClick }, btnText),
    ),
  )
}

function planAiAppliedBar(st) {
  if (!st.applied || !st.applied.beforeVersionId) return null
  return h('div', { class: 'wd-pai-applied', role: 'status' },
    h('span', null, tr('planai.appliedNote')),
    h('button', { type: 'button', class: 'wd-btn wd-btn-sm', dataset: { paiUndo: '1' }, onClick: () => { void planAiUndoApplied(st) } }, tr('planai.undoApplied')),
  )
}

function planAiDiagPanel(st) {
  const d = st.diag
  const block = h('div', { class: 'wd-pai-diag', dataset: { paiDiag: '1' } })
  block.appendChild(h('div', { class: 'wd-pai-notice' }, ic('info', 12), tr('planai.diagReadOnly')))
  if (d.loading) {
    block.appendChild(h('div', { class: 'wd-pai-loading', role: 'status' }, ic('spark', 13), tr('planai.diagRunning')))
    return block
  }
  if (d.error) {
    block.appendChild(h('div', { class: 'wd-audit-err', role: 'alert' }, d.error))
    block.appendChild(h('div', { class: 'wd-pai-card-acts' },
      h('button', { type: 'button', class: 'wd-btn wd-btn-sm', dataset: { paiAction: 'diag' }, onClick: () => { void planAiRunDiagnosis() } }, tr('planai.rerunDiag')),
      h('button', { type: 'button', class: 'wd-btn wd-btn-sm', dataset: { paiBack: '1' }, onClick: () => planAiBackToCards(st) }, tr('planai.back')),
    ))
    return block
  }
  const issues = Array.isArray(d.result && d.result.issues) ? d.result.issues : []
  if (d.result && d.result.context && d.result.context.promptChars > 22000) {
    block.appendChild(h('div', { class: 'wd-pai-hint' }, tr('planai.diagBudgetNote')))
  }
  if (!issues.length) {
    block.appendChild(h('div', { class: 'wd-empty' }, tr('planai.diagEmpty')))
  } else {
    const list = h('div', { class: 'wd-audit-list' })
    issues.forEach((issue, i) => {
      const hit = issue.chapterId ? findChapter(S.data.outline || [], issue.chapterId) : null
      const title = hit ? (hit.node.title || tr('lib.material.untitledSection')) : (issue.chapterTitle || '')
      const rel = issue.relatedChapterId ? findChapter(S.data.outline || [], issue.relatedChapterId) : null
      const relTitle = rel ? (rel.node.title || tr('lib.material.untitledSection')) : ''
      const where = title && relTitle ? `${title} ↔ ${relTitle}` : (title || tr('planai.title'))
      const kindMap = { 'empty-material': 'planai.kind.emptyMaterial', 'misplaced-note': 'planai.kind.misplacedNote', 'duplicate-topic': 'planai.kind.duplicateTopic', 'plan-requirement': 'planai.kind.planRequirement', 'structure-logic': 'planai.kind.structureLogic', 'material-coverage': 'planai.kind.materialCoverage', 'length-balance': 'planai.kind.lengthBalance', 'actionable-suggestion': 'planai.kind.actionableSuggestion' }
      const kindKey = kindMap[issue.kind] || 'planai.kind.actionableSuggestion'
      const kindLabel = issue.kind ? (tr(kindKey) !== kindKey ? tr(kindKey) : (issue.label || issue.kind)) : ''
      list.appendChild(h('div', { class: 'wd-audit-item', dataset: { paiIssue: issue.kind || '', paiChapter: issue.chapterId || '' } },
        h('div', { class: 'wd-audit-item-head' },
          kindLabel ? h('span', { class: 'wd-badge wd-badge-accent' }, kindLabel) : null,
          h('span', { class: 'wd-audit-idx' }, String(i + 1)),
          h('span', { class: 'wd-outline-audit-where' }, where),
        ),
        issue.problem ? h('div', { class: 'wd-audit-problem' }, issue.problem) : null,
        issue.suggestion ? h('div', { class: 'wd-audit-suggestion' }, issue.suggestion) : null,
        h('div', { class: 'wd-audit-actions' },
          issue.chapterId && hit ? h('button', {
            type: 'button', class: 'wd-btn wd-btn-sm', dataset: { paiLocate: issue.chapterId },
            onClick: () => { try { selectChapter(issue.chapterId) } catch { /* ignore */ } },
          }, tr('planai.locate')) : null,
          h('button', {
            type: 'button', class: 'wd-btn wd-btn-sm', dataset: { paiCopy: '1' },
            onClick: () => {
              const text = [kindLabel, where, issue.problem || '', issue.suggestion || ''].filter(Boolean).join('\n')
              try { navigator.clipboard.writeText(text); toast(tr('planai.copied')) } catch { /* ignore */ }
            },
          }, tr('planai.copy')),
        ),
      ))
    })
    block.appendChild(list)
  }
  block.appendChild(h('div', { class: 'wd-pai-card-acts' },
    h('button', { type: 'button', class: 'wd-btn wd-btn-sm', dataset: { paiAction: 'diag' }, onClick: () => { void planAiRunDiagnosis() } }, tr('planai.rerunDiag')),
    h('button', { type: 'button', class: 'wd-btn wd-btn-sm', dataset: { paiBack: '1' }, onClick: () => planAiBackToCards(st) }, tr('planai.back')),
  ))
  return block
}

const PLANAI_REWRITE_ACTIONS = [
  ['logic', 'planai.actLogic'], ['compress', 'planai.actCompress'], ['expand', 'planai.actExpand'],
  ['polish', 'planai.actPolish'], ['transition', 'planai.actTransition'], ['custom', 'planai.actCustom'],
]

function planAiRewriteView(st) {
  const rw = st.rewrite
  const box = h('div', { class: 'wd-pai-work', dataset: { paiRewrite: '1' } })
  box.appendChild(h('div', { class: 'wd-pai-notice' }, ic('info', 12), tr('planai.diagReadOnly')))
  if (!st.selectionText) {
    box.appendChild(h('div', { class: 'wd-empty' }, tr('planai.selectParagraphFirst')))
    box.appendChild(h('div', { class: 'wd-pai-card-acts' }, h('button', { type: 'button', class: 'wd-btn wd-btn-sm', onClick: () => planAiBackToCards(st) }, tr('planai.back'))))
    return box
  }
  box.appendChild(h('div', { class: 'wd-pai-sel', dataset: { paiSel: '1' } }, tr('planai.selectionDetected', { text: st.selectionText.replace(/\s+/g, ' ').slice(0, 60) })))
  if (!rw.result && !rw.loading) {
    const acts = h('div', { class: 'wd-pai-acts' })
    for (const [id, key] of PLANAI_REWRITE_ACTIONS) {
      acts.appendChild(h('button', {
        type: 'button', class: 'wd-pai-chip' + (rw.action === id ? ' is-on' : ''), dataset: { paiAct: id },
        onClick: () => { rw.action = id; planAiRepaint() },
      }, tr(key)))
    }
    box.appendChild(h('div', { class: 'wd-pai-field' },
      h('div', { class: 'wd-pai-label' }, tr('planai.rewriteAction')),
      acts,
      h('div', { class: 'wd-pai-label' }, tr('planai.requirementLabel')),
      h('textarea', {
        class: 'wd-pai-textarea', rows: '3', maxlength: '1000', placeholder: tr('planai.requirementPlaceholder'), dataset: { paiRequirement: '1' },
        oninput: e => { rw.requirement = String(e.target.value || '') },
      }, rw.requirement || ''),
    ))
  }
  if (rw.stale || (rw.result && rw.result.planRevision !== S.data.planRevision)) rw.stale = true
  if (rw.loading) {
    box.appendChild(h('div', { class: 'wd-pai-loading', role: 'status' }, ic('spark', 13), tr('planai.generating')))
  } else if (rw.stale) {
    box.appendChild(h('div', { class: 'wd-pai-stale', role: 'alert' }, tr('planai.stale')))
  } else if (rw.error) {
    box.appendChild(h('div', { class: 'wd-audit-err', role: 'alert' }, rw.error))
  }
  if (rw.result && !rw.stale) {
    const res = rw.result
    box.appendChild(h('div', { class: 'wd-pai-field' },
      h('div', { class: 'wd-pai-label' }, tr('planai.rewriteOriginal')),
      h('div', { class: 'wd-pai-original' }, res.originalText || res.originalTemplate || ''),
      res.protectedCount ? h('div', { class: 'wd-pai-protected' }, tr('planai.protectedKeep', { n: res.protectedCount })) : null,
      h('div', { class: 'wd-pai-label' }, tr('planai.rewriteSuggestion')),
      h('textarea', {
        class: 'wd-pai-textarea', rows: '6', dataset: { paiSuggestion: '1' }, value: rw.suggestion || '',
        oninput: e => { rw.suggestion = String(e.target.value || '') },
      }, rw.suggestion || ''),
      res.protectedCount ? h('div', { class: 'wd-pai-hint' }, tr('planai.placeholderHint')) : null,
    ))
    box.appendChild(h('div', { class: 'wd-pai-card-acts' },
      h('button', { type: 'button', class: 'wd-btn wd-btn-sm', dataset: { paiAction: 'diag-regenerate' }, disabled: rw.applying, onClick: () => { rw.result = null; rw.error = ''; planAiRepaint() } }, tr('planai.regenerate')),
      h('button', { type: 'button', class: 'wd-btn wd-btn-sm wd-btn-primary', dataset: { paiApplyRewrite: '1' }, disabled: rw.applying, onClick: () => { void planAiApplyRewrite(st) } }, rw.applying ? tr('planai.applying') : tr('planai.applyParagraph')),
    ))
  } else if (rw.error || rw.stale) {
    box.appendChild(h('div', { class: 'wd-pai-card-acts' },
      h('button', { type: 'button', class: 'wd-btn wd-btn-sm wd-btn-primary', dataset: { paiGenerate: '1' }, onClick: () => { void planAiRunRewrite(st) } }, tr('planai.regenerate')),
    ))
  } else if (!rw.loading) {
    box.appendChild(h('div', { class: 'wd-pai-card-acts' },
      h('button', { type: 'button', class: 'wd-btn wd-btn-sm wd-btn-primary', dataset: { paiGenerate: '1' }, onClick: () => { void planAiRunRewrite(st) } }, tr('planai.generate')),
    ))
  }
  if (!rw.loading && !rw.result) {
    box.appendChild(h('div', { class: 'wd-pai-card-acts' },
      h('button', { type: 'button', class: 'wd-btn wd-btn-sm', dataset: { paiBack: '1' }, onClick: () => planAiBackToCards(st) }, tr('planai.back')),
    ))
  }
  const applied = planAiAppliedBar(st)
  if (applied) box.appendChild(applied)
  return box
}

function planAiDraftView(st) {
  const dr = st.draft
  const box = h('div', { class: 'wd-pai-work', dataset: { paiDraft: '1' } })
  box.appendChild(h('div', { class: 'wd-pai-notice' }, ic('info', 12), tr('planai.diagReadOnly')))
  if (dr.loading) {
    box.appendChild(h('div', { class: 'wd-pai-loading', role: 'status' }, ic('spark', 13), tr('planai.drafting')))
  }
  if (dr.stale || (dr.result && dr.result.planRevision !== S.data.planRevision)) dr.stale = true
  if (dr.stale) box.appendChild(h('div', { class: 'wd-pai-stale', role: 'alert' }, tr('planai.stale')))
  else if (dr.error) box.appendChild(h('div', { class: 'wd-audit-err', role: 'alert' }, dr.error))
  if (dr.result && !dr.stale) {
    box.appendChild(h('div', { class: 'wd-pai-field' },
      h('div', { class: 'wd-pai-label' }, tr('planai.draftPreview')),
      h('textarea', {
        class: 'wd-pai-textarea', rows: '10', dataset: { paiDraftText: '1' }, value: dr.text || '',
        oninput: e => { dr.text = String(e.target.value || '') },
      }, dr.text || ''),
      h('div', { class: 'wd-pai-hint' }, tr('planai.draftHint')),
    ))
    box.appendChild(h('div', { class: 'wd-pai-card-acts' },
      h('button', { type: 'button', class: 'wd-btn wd-btn-sm', dataset: { paiGenerateDraft: '1' }, disabled: dr.applying, onClick: () => { void planAiRunDraft(st) } }, tr('planai.regenerate')),
      h('button', { type: 'button', class: 'wd-btn wd-btn-sm wd-btn-primary', dataset: { paiApplyDraft: '1' }, disabled: dr.applying, onClick: () => { void planAiApplyDraft(st) } }, dr.applying ? tr('planai.applying') : tr('planai.applyDraft')),
    ))
  } else if (!dr.loading) {
    box.appendChild(h('div', { class: 'wd-pai-card-acts' },
      h('button', { type: 'button', class: 'wd-btn wd-btn-sm wd-btn-primary', dataset: { paiGenerateDraft: '1' }, onClick: () => { void planAiRunDraft(st) } }, dr.error ? tr('planai.tryAgain') : tr('planai.cardDraftTitle')),
      h('button', { type: 'button', class: 'wd-btn wd-btn-sm', dataset: { paiBack: '1' }, onClick: () => planAiBackToCards(st) }, tr('planai.back')),
    ))
  }
  const applied = planAiAppliedBar(st)
  if (applied) box.appendChild(applied)
  return box
}

const PLANAI_INVALID_KEYS = {
  badFormat: 'planai.invalidBadFormat', badBlock: 'planai.invalidBadBlock', empty: 'planai.invalidEmpty',
  atomMissing: 'planai.invalidAtomMissing', atomDuplicated: 'planai.invalidAtomDuplicated',
  atomUnknown: 'planai.invalidAtomUnknown', placeholderBroken: 'planai.invalidPlaceholderBroken',
}
const PLANAI_STATUS_KEYS = { unchanged: 'planai.statusUnchanged', rewritten: 'planai.statusRewritten', added: 'planai.statusAdded', moved: 'planai.statusMoved' }

function planAiInvalidReasonText(r) {
  if (!r) return ''
  const key = PLANAI_INVALID_KEYS[r.code] || 'planai.invalidBadFormat'
  const token = r.token ? '⟦' + r.token + '⟧' : ''
  return tr(key, { label: r.label || token, token })
}

function planAiOrganizeBlock(b, isCandidate) {
  const status = isCandidate ? String(b.status || 'unchanged') : ''
  const cls = 'wd-pai-org-block wd-pai-org-' + String(b.type || 'paragraph') + (status ? ' is-' + status : '')
  return h('div', { class: cls, dataset: { paiOrgStatus: status, paiOrgType: b.type || 'paragraph' } },
    status ? h('span', { class: 'wd-pai-org-badge is-' + status }, tr(PLANAI_STATUS_KEYS[status] || 'planai.statusUnchanged')) : null,
    h('div', { class: 'wd-pai-org-text' }, b.text || ''),
  )
}

function planAiOrganizeView(st) {
  const org = st.organize
  const box = h('div', { class: 'wd-pai-work', dataset: { paiOrganize: '1' } })
  box.appendChild(h('div', { class: 'wd-pai-notice' }, ic('info', 12), tr('planai.organizeScopeHint')))
  if (org.stale || (org.result && org.result.planRevision !== S.data.planRevision)) org.stale = true
  if (!org.result && !org.loading) {
    box.appendChild(h('div', { class: 'wd-pai-field' },
      h('div', { class: 'wd-pai-label' }, tr('planai.organizeRequirementLabel')),
      h('textarea', {
        class: 'wd-pai-textarea', rows: '3', maxlength: '1000', placeholder: tr('planai.organizeRequirementPlaceholder'), dataset: { paiOrgRequirement: '1' },
        oninput: e => { org.requirement = String(e.target.value || '') },
      }, org.requirement || ''),
    ))
  }
  if (org.loading) {
    box.appendChild(h('div', { class: 'wd-pai-loading', role: 'status' }, ic('spark', 13), tr('planai.organizing')))
    return box
  }
  if (org.stale) {
    box.appendChild(h('div', { class: 'wd-pai-stale', role: 'alert' }, tr('planai.stale')))
    box.appendChild(h('div', { class: 'wd-pai-card-acts' },
      h('button', { type: 'button', class: 'wd-btn wd-btn-sm wd-btn-primary', dataset: { paiGenerateOrganize: '1' }, onClick: () => { void planAiRunOrganize(st) } }, tr('planai.regenerate')),
      h('button', { type: 'button', class: 'wd-btn wd-btn-sm', dataset: { paiDiscardOrganize: '1' }, onClick: () => planAiDiscardOrganize(st) }, tr('planai.discard')),
      h('button', { type: 'button', class: 'wd-btn wd-btn-sm', dataset: { paiBack: '1' }, onClick: () => planAiBackToCards(st) }, tr('planai.back')),
    ))
    const applied = planAiAppliedBar(st)
    if (applied) box.appendChild(applied)
    return box
  }
  if (org.error) {
    box.appendChild(h('div', { class: 'wd-audit-err', role: 'alert' }, org.error))
    box.appendChild(h('div', { class: 'wd-pai-card-acts' },
      h('button', { type: 'button', class: 'wd-btn wd-btn-sm wd-btn-primary', dataset: { paiGenerateOrganize: '1' }, onClick: () => { void planAiRunOrganize(st) } }, tr('planai.regenerate')),
      h('button', { type: 'button', class: 'wd-btn wd-btn-sm', dataset: { paiDiscardOrganize: '1' }, onClick: () => planAiDiscardOrganize(st) }, tr('planai.discard')),
      h('button', { type: 'button', class: 'wd-btn wd-btn-sm', dataset: { paiBack: '1' }, onClick: () => planAiBackToCards(st) }, tr('planai.back')),
    ))
    return box
  }
  const res = org.result
  if (!res) {
    box.appendChild(h('div', { class: 'wd-pai-card-acts' },
      h('button', { type: 'button', class: 'wd-btn wd-btn-sm wd-btn-primary', dataset: { paiGenerateOrganize: '1' }, onClick: () => { void planAiRunOrganize(st) } }, tr('planai.generateOrganize')),
      h('button', { type: 'button', class: 'wd-btn wd-btn-sm', dataset: { paiBack: '1' }, onClick: () => planAiBackToCards(st) }, tr('planai.back')),
    ))
    return box
  }
  if (!res.valid) {
    box.appendChild(h('div', { class: 'wd-pai-invalid', role: 'alert', dataset: { paiOrgInvalid: '1' } },
      h('div', { class: 'wd-pai-invalid-t' }, tr('planai.invalidTitle')),
      h('div', { class: 'wd-pai-hint' }, tr('planai.invalidHint')),
      h('ul', { class: 'wd-pai-invalid-list' },
        ...(Array.isArray(res.invalidReasons) ? res.invalidReasons : []).map(r => h('li', null, planAiInvalidReasonText(r))),
      ),
    ))
    box.appendChild(h('div', { class: 'wd-pai-card-acts' },
      h('button', { type: 'button', class: 'wd-btn wd-btn-sm wd-btn-primary', dataset: { paiGenerateOrganize: '1' }, onClick: () => { void planAiRunOrganize(st) } }, tr('planai.regenerate')),
      h('button', { type: 'button', class: 'wd-btn wd-btn-sm', dataset: { paiDiscardOrganize: '1' }, onClick: () => planAiDiscardOrganize(st) }, tr('planai.discard')),
      h('button', { type: 'button', class: 'wd-btn wd-btn-sm', dataset: { paiBack: '1' }, onClick: () => planAiBackToCards(st) }, tr('planai.back')),
    ))
    return box
  }
  const stats = res.stats || {}
  const movedLabels = (Array.isArray(stats.movedAtoms) ? stats.movedAtoms : []).map(a => a.label).filter(Boolean)
  const movedMaterials = (Array.isArray(stats.movedAtoms) ? stats.movedAtoms : []).filter(a => a.material).length
  box.appendChild(h('div', { class: 'wd-pai-org-summary', dataset: { paiOrgSummary: '1' } },
    tr('planai.organizeSummary', { rewritten: Number(stats.rewritten) || 0, moved: movedMaterials, materials: Number(stats.materialsKept) || 0 })))
  if ((Number(stats.removed) || 0) > 0) box.appendChild(h('div', { class: 'wd-pai-hint' }, tr('planai.removedHint', { n: stats.removed })))
  if (movedLabels.length) {
    box.appendChild(h('div', { class: 'wd-pai-field' },
      h('div', { class: 'wd-pai-label' }, tr('planai.movedAtomsLabel')),
      h('div', { class: 'wd-pai-org-atoms' }, ...movedLabels.map(t => h('span', { class: 'wd-pai-org-atom' }, t))),
    ))
  }
  const compare = org.compare === 'current' ? 'current' : 'candidate'
  box.appendChild(h('div', { class: 'wd-pai-org-tabs', role: 'tablist' },
    h('button', { type: 'button', class: 'wd-pai-chip' + (compare === 'candidate' ? ' is-on' : ''), role: 'tab', 'aria-selected': compare === 'candidate' ? 'true' : 'false', dataset: { paiOrgTab: 'candidate' }, onClick: () => { org.compare = 'candidate'; planAiRepaint() } }, tr('planai.tabCandidate')),
    h('button', { type: 'button', class: 'wd-pai-chip' + (compare === 'current' ? ' is-on' : ''), role: 'tab', 'aria-selected': compare === 'current' ? 'true' : 'false', dataset: { paiOrgTab: 'current' }, onClick: () => { org.compare = 'current'; planAiRepaint() } }, tr('planai.tabCurrent')),
  ))
  const blocks = compare === 'candidate' ? (Array.isArray(res.candidateBlocks) ? res.candidateBlocks : []) : (Array.isArray(res.currentBlocks) ? res.currentBlocks : [])
  box.appendChild(h('div', { class: 'wd-pai-org-list', role: 'tabpanel', dataset: { paiOrgPane: compare } },
    ...blocks.map(b => planAiOrganizeBlock(b, compare === 'candidate'))))
  if (Array.isArray(res.crossSuggestions) && res.crossSuggestions.length) {
    box.appendChild(h('div', { class: 'wd-pai-field', dataset: { paiOrgCross: '1' } },
      h('div', { class: 'wd-pai-label' }, tr('planai.crossSuggestions')),
      ...res.crossSuggestions.map(cs => h('div', { class: 'wd-pai-cross-card' },
        h('div', { class: 'wd-pai-cross-line' }, tr('planai.crossSuggestLine', { label: cs.label || '', chapter: cs.targetChapterTitle || '' })),
        cs.reason ? h('div', { class: 'wd-pai-hint' }, cs.reason) : null,
      )),
      h('div', { class: 'wd-pai-hint' }, tr('planai.crossSuggestHint')),
    ))
  }
  box.appendChild(h('div', { class: 'wd-pai-card-acts' },
    h('button', { type: 'button', class: 'wd-btn wd-btn-sm', dataset: { paiGenerateOrganize: '1' }, disabled: org.applying, onClick: () => { void planAiRunOrganize(st) } }, tr('planai.regenerate')),
    h('button', { type: 'button', class: 'wd-btn wd-btn-sm', dataset: { paiDiscardOrganize: '1' }, disabled: org.applying, onClick: () => planAiDiscardOrganize(st) }, tr('planai.discard')),
    h('button', { type: 'button', class: 'wd-btn wd-btn-sm wd-btn-primary', dataset: { paiApplyOrganize: '1' }, disabled: org.applying, onClick: () => { void planAiApplyOrganize(st) } }, org.applying ? tr('planai.applying') : tr('planai.applyOrganize')),
  ))
  const applied = planAiAppliedBar(st)
  if (applied) box.appendChild(applied)
  return box
}

/** 渲染 AI 提纲面板主体（复用 .wd-aiw-panel 外壳，只读生成建议、采用前确认）。 */
function planAiBuildBody(target) {
  const st = planAiEnsureState(target)
  const hit = findChapter(S.data.outline || [], target.targetId)
  if (!hit) return h('div', { class: 'wd-pai-body' }, h('div', { class: 'wd-empty' }, tr('ai.sectionNoLongerExists')))
  const node = hit.node
  const mounted = Array.isArray(node.noteIds) ? node.noteIds.filter(Boolean).length : 0
  const head = h('div', { class: 'wd-pai-head' },
    h('div', { class: 'wd-pai-notice' }, ic('info', 12), tr('planai.notice')),
    h('div', { class: 'wd-pai-meta', title: tr('planai.leftAdjustHint') },
      h('span', { class: 'wd-pai-target' }, (node.title || tr('lib.material.untitledSection'))),
      h('span', { class: 'wd-pai-mounts' }, mounted ? tr('planai.materialsMounted', { n: mounted }) : tr('planai.noMaterials')),
    ),
  )
  if (st.view === 'diag') return h('div', { class: 'wd-pai-body' }, head, planAiDiagPanel(st))
  if (st.view === 'rewrite') return h('div', { class: 'wd-pai-body' }, head, planAiRewriteView(st))
  if (st.view === 'draft') return h('div', { class: 'wd-pai-body' }, head, planAiDraftView(st))
  if (st.view === 'organize') return h('div', { class: 'wd-pai-body' }, head, planAiOrganizeView(st))
  const body = h('div', { class: 'wd-pai-body' }, head)
  if (st.selectionText) {
    body.appendChild(h('div', { class: 'wd-pai-sel', dataset: { paiSel: '1' } },
      tr('planai.selectionDetected', { text: st.selectionText.replace(/\s+/g, ' ').slice(0, 60) })))
  }
  const cards = h('div', { class: 'wd-pai-cards' })
  const hasContent = planAiHasContent(node)
  if (!hasContent) cards.appendChild(planAiCard(st, 'draft', 'pen', tr('planai.cardDraftTitle'), tr('planai.cardDraftDesc'), true))
  if (st.selectionText && st.selectionBlockIndex >= 0) cards.appendChild(planAiCard(st, 'rewrite', 'pen', tr('planai.cardRewriteTitle'), tr('planai.cardRewriteDesc'), false))
  else if (st.selectionText) cards.appendChild(h('div', { class: 'wd-pai-hint', dataset: { paiSelInvalid: '1' } }, tr('planai.selectionUnsupported')))
  cards.appendChild(planAiCard(st, 'diag', 'search', tr('planai.cardDiagTitle'), tr('planai.cardDiagDesc'), hasContent))
  if (hasContent) cards.appendChild(planAiCard(st, 'organize', 'list', tr('planai.cardOrganizeTitle'), tr('planai.cardOrganizeDesc'), false))
  body.appendChild(cards)
  const applied = planAiAppliedBar(st)
  if (applied) body.appendChild(applied)
  return body
}
