/* ───────────────────────── ② AI 提纲面板（壳层 + 结构诊断） ─────────────────────────
 * 复用统一 AI 写作面板的右栏槽位与生命周期（target.kind === 'plan'），但内容改为「AI 提纲」：
 * 只生成建议、不直接修改当前提纲；结构诊断并入现有只读检查 POST /outline/audit。
 * 段落改写 / 空白起草 / 节内整理在后续阶段接入，本轮提供入口与只读诊断。 */

function planAiHasContent(node) {
  if (!node) return false
  let text = ''
  try { if (node.planDoc && typeof richDocToPlainText === 'function') text = String(richDocToPlainText(node.planDoc) || '') } catch { text = '' }
  if (!text.trim()) text = String(node.plan || node.gist || '')
  if (text.trim()) return true
  try { return JSON.stringify(node.planDoc || '').includes('_ref"') } catch { return false }
}

function planAiEnsureState(target, opts) {
  const chapterId = String((target && target.targetId) || '')
  const selectionText = String((opts && opts.selectionText) || '')
  let st = S.transient.planAi
  if (!st || st.chapterId !== chapterId) {
    st = S.transient.planAi = { chapterId, selectionText: '', stub: '', diag: { loading: false, error: '', result: null, done: false } }
  }
  if (selectionText) st.selectionText = selectionText
  return st
}

function planAiClose() {
  S.transient.planAi = null
}

function planAiCard(st, id, icon, title, desc, primary) {
  const soon = st.stub === id
  const btnText = id === 'diag' ? tr('planai.runDiag') : (id === 'draft' ? tr('planai.cardDraftTitle') : (id === 'rewrite' ? tr('planai.cardRewriteTitle') : tr('planai.cardOrganizeTitle')))
  const onClick = () => {
    if (id === 'diag') { void planAiRunDiagnosis(); return }
    if (st.stub !== id) {
      st.stub = id
      try { if (typeof renderAiWritingPanel === 'function') renderAiWritingPanel() } catch { /* ignore */ }
    }
  }
  return h('div', { class: 'wd-pai-card' + (primary ? ' is-primary' : ''), dataset: { paiCard: id } },
    h('div', { class: 'wd-pai-card-head' }, ic(icon, 14), h('span', { class: 'wd-pai-card-t' }, title)),
    h('div', { class: 'wd-pai-card-d' }, desc),
    soon ? h('div', { class: 'wd-pai-soon', role: 'status' }, tr('planai.soon')) : null,
    h('div', { class: 'wd-pai-card-acts' },
      h('button', { type: 'button', class: 'wd-btn wd-btn-sm' + (primary ? ' wd-btn-primary' : ''), dataset: { paiAction: id }, disabled: soon, onClick }, btnText),
    ),
  )
}

function planAiDiagPanel(st, target) {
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
      h('button', { type: 'button', class: 'wd-btn wd-btn-sm', dataset: { paiBack: '1' }, onClick: () => { st.view = 'cards'; try { if (typeof renderAiWritingPanel === 'function') renderAiWritingPanel() } catch { /* ignore */ } } }, tr('planai.close')),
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
    h('button', { type: 'button', class: 'wd-btn wd-btn-sm', dataset: { paiBack: '1' }, onClick: () => { st.view = 'cards'; try { if (typeof renderAiWritingPanel === 'function') renderAiWritingPanel() } catch { /* ignore */ } } }, tr('planai.close')),
  ))
  return block
}

/** 渲染 AI 提纲面板主体（复用 .wd-aiw-panel 外壳，只读状态，不写回）。 */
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
  if (st.view === 'diag') return h('div', { class: 'wd-pai-body' }, head, planAiDiagPanel(st, target))
  const body = h('div', { class: 'wd-pai-body' }, head)
  if (st.selectionText) {
    body.appendChild(h('div', { class: 'wd-pai-sel', dataset: { paiSel: '1' } },
      tr('planai.selectionDetected', { text: st.selectionText.replace(/\s+/g, ' ').slice(0, 60) })))
  }
  const cards = h('div', { class: 'wd-pai-cards' })
  const hasContent = planAiHasContent(node)
  if (!hasContent) cards.appendChild(planAiCard(st, 'draft', 'pen', tr('planai.cardDraftTitle'), tr('planai.cardDraftDesc'), true))
  if (st.selectionText) cards.appendChild(planAiCard(st, 'rewrite', 'pen', tr('planai.cardRewriteTitle'), tr('planai.cardRewriteDesc'), false))
  cards.appendChild(planAiCard(st, 'diag', 'search', tr('planai.cardDiagTitle'), tr('planai.cardDiagDesc'), hasContent))
  cards.appendChild(planAiCard(st, 'organize', 'list', tr('planai.cardOrganizeTitle'), tr('planai.cardOrganizeDesc'), false))
  body.appendChild(cards)
  return body
}
