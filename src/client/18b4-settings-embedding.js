/* ───────────────────────── 设置中心 → 当前项目 → 语义向量库 ───────────────────────── */

/**
 * 项目级语义向量库面板：状态 + 手动建立 / 更新（SSE 进度、可中止）+ 删除。
 * 服务地址 / 模型 / 测试连接在「助手」面板；这里只操作当前项目的向量库文件。
 */
function buildProjectEmbeddingPanel() {
  const frag = h('div')
  const proj = S.data.project
  if (!proj) return h('div', { class: 'wd-data-note' }, tr('settings.noWritingProjectIsOpen2'))

  const statusOut = h('div', { class: 'wd-form-hint', dataset: { projectEmbeddingStatus: '1' }, 'aria-live': 'polite' }, tr('settings.readingVectorStoreStatus'))
  const detailOut = h('div', { class: 'wd-form-hint', dataset: { projectEmbeddingDetail: '1' } }, '')
  const progressOut = h('div', { class: 'wd-form-hint', dataset: { projectEmbeddingProgress: '1' }, 'aria-live': 'polite' }, '')
  const buildBtn = h('button', { class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', dataset: { projectEmbeddingBuild: '1' } }, tr('settings.buildVectorStore'))
  const cancelBtn = h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { projectEmbeddingCancel: '1' } }, tr('settings.stop'))
  const deleteBtn = h('button', { class: 'wd-btn wd-btn-sm wd-btn-ghost', type: 'button', dataset: { projectEmbeddingDelete: '1' } }, tr('settings.label30'))
  cancelBtn.style.display = 'none'

  let status = null
  let building = false
  let controller = null
  let deleteInFlight = false

  const detailLine = st => {
    if (!st || !st.hasIndex) return ''
    const bits = []
    if (st.model) bits.push(tr('settings.model', { model: (st.model) }))
    bits.push(tr('settings.indexedSourcesChunks', { indexedNotes: (Number(st.indexedNotes) || 0), indexedChunks: (Number(st.indexedChunks) || 0) }))
    bits.push(fmtSize(Number(st.bytes) || 0) || '0 B')
    if (st.updatedAt) bits.push(tr('settings.updated', { updatedAt: (fmtTime(st.updatedAt)) }))
    return bits.join(' · ')
  }

  const paint = () => {
    try {
    const st = status
    cancelBtn.style.display = building ? '' : 'none'
    cancelBtn.disabled = !building
    const hasNotes = !!(st && Number(st.totalNotes) > 0)
    buildBtn.disabled = building || !st || !hasNotes
    deleteBtn.disabled = building || deleteInFlight || !st || !st.hasIndex
    if (!st) {
      buildBtn.textContent = tr('settings.buildVectorStore')
      detailOut.textContent = ''
      return
    }
    const total = tr('settings.thisProjectHasIndexableMy', { totalNotes: (Number(st.totalNotes) || 0) })
    if (!hasNotes) {
      statusOut.className = 'wd-form-hint'
      statusOut.textContent = tr('settings.thisProjectHasNoIndexable')
      buildBtn.textContent = tr('settings.buildVectorStore')
      detailOut.textContent = st.hasIndex ? detailLine(st) : ''
      return
    }
    if (st.state === 'empty') {
      statusOut.className = 'wd-form-hint'
      statusOut.textContent = tr('settings.vectorStoreNotBuiltYet')
      buildBtn.textContent = tr('settings.buildVectorStore')
      detailOut.textContent = total
    } else if (st.state === 'model_mismatch') {
      statusOut.className = 'wd-form-hint wd-err-text'
      statusOut.textContent = (tr('settings.vectorStoreModelDoesNot', { model: (st.model || tr('settings.unknown')), currentModel: (st.currentModel || tr('settings.notFilled')) }))
      buildBtn.textContent = tr('settings.rebuildVectorStore')
      detailOut.textContent = detailLine(st)
    } else if (st.state === 'stale') {
      statusOut.className = 'wd-form-hint'
      statusOut.textContent = (tr('settings.sourcesHaveChangedAddedUpdated', { pendingNotes: (Number(st.pendingNotes) || 0), changedNotes: (Number(st.changedNotes) || 0), removedNotes: (Number(st.removedNotes) || 0), st: (st.usable ? tr('settings.semanticSearchUnchangedMaterialsStill') : '') }))
      buildBtn.textContent = tr('settings.updateVectorStore')
      detailOut.textContent = detailLine(st)
    } else {
      statusOut.className = 'wd-form-hint wd-ok-text'
      statusOut.textContent = tr('settings.vectorStoreAvailableAssistantChats')
      buildBtn.textContent = tr('settings.updateVectorStore')
      detailOut.textContent = detailLine(st)
    }
    } finally { try { applyI18nDom(frag) } catch { /* ignore */ } }
  }

  const loadStatus = async () => {
    try {
      const r = await api(`/projects/${proj.id}/embedding/status`)
      status = r || null
      if (!status) {
        statusOut.className = 'wd-form-hint wd-err-text'
        statusOut.textContent = tr('settings.failedReadVectorStoreStatus')
      }
    } catch (e) {
      status = null
      statusOut.className = 'wd-form-hint wd-err-text'
      statusOut.textContent = tr('settings.failedLoadEmbeddingIndexStatus', { e: (((e && e.message) || tr('settings.unknownError'))) })
    }
    paint()
  }

  buildBtn.addEventListener('click', async () => {
    if (building || !status) return
    building = true
    controller = new AbortController()
    let finished = false
    progressOut.className = 'wd-form-hint'
    progressOut.textContent = tr('settings.preparingBuildVectorStore')
    try { applyI18nDom(progressOut) } catch { /* ignore */ }
    paint()
    try {
      await postSse(`/projects/${proj.id}/embedding/build`, {}, controller.signal, evt => {
        if (!evt) return
        if (!document.body.contains(progressOut)) { try { controller.abort() } catch { /* ignore */ } return }
        if (evt.type === 'start') {
          progressOut.className = 'wd-form-hint'
          const reused = Number(evt.reusedNotes) > 0 ? tr('settings.reusingUnchangedSourcesChunks', { reusedNotes: (evt.reusedNotes), reusedChunks: (evt.reusedChunks) }) : ''
          progressOut.textContent = (tr('settings.buildingEmbeddingIndexSourcesChunks', { totalNotes: (Number(evt.totalNotes) || 0), totalChunks: (Number(evt.totalChunks) || 0), reused: (reused) }))
          try { applyI18nDom(progressOut) } catch { /* ignore */ }
        } else if (evt.type === 'progress') {
          progressOut.textContent = (tr('settings.processingSourcesProcessedChunksWritten', { doneNotes: (Number(evt.doneNotes) || 0), totalNotes: (Number(evt.totalNotes) || 0), doneChunks: (Number(evt.doneChunks) || 0), totalChunks: (Number(evt.totalChunks) || 0), evt: (evt.noteTitle ? ` · 《${String(evt.noteTitle).slice(0, 30)}》` : '') }))
          try { applyI18nDom(progressOut) } catch { /* ignore */ }
        } else if (evt.type === 'done') {
          finished = true
          if (evt.status) status = evt.status
          if (evt.unchanged) {
            progressOut.className = 'wd-form-hint'
            progressOut.textContent = tr('settings.noMaterialsNeedUpdatingVector')
            try { applyI18nDom(progressOut) } catch { /* ignore */ }
          } else {
            progressOut.className = 'wd-form-hint wd-ok-text'
            const recalc = Number(evt.embeddedNotes)
            progressOut.textContent = (tr('settings.vectorStoreUpdatedItemsChunks', { notes: (Number(evt.notes) || 0), chunks: (Number(evt.chunks) || 0), fmtSize: (fmtSize(Number(evt.bytes) || 0)), v: (Number.isFinite(recalc) && recalc >= 0 ? tr('settings.recalculated', { recalc: (recalc) }) : '') }))
            try { applyI18nDom(progressOut) } catch { /* ignore */ }
          }
        } else if (evt.type === 'cancelled') {
          finished = true
          progressOut.className = 'wd-form-hint'
          progressOut.textContent = tr('settings.indexBuildingStoppedExistingVector')
          try { applyI18nDom(progressOut) } catch { /* ignore */ }
        } else if (evt.type === 'error') {
          finished = true
          progressOut.className = 'wd-form-hint wd-err-text'
          progressOut.textContent = tr('settings.buildFailed', { evt: ((evt.error || tr('settings.unknownError'))) })
          try { applyI18nDom(progressOut) } catch { /* ignore */ }
        }
      })
      if (!finished && !controller.signal.aborted) {
        progressOut.className = 'wd-form-hint wd-err-text'
        progressOut.textContent = tr('settings.buildInterruptedNoCompletionConfirmation')
        try { applyI18nDom(progressOut) } catch { /* ignore */ }
      }
    } catch (e) {
      if (controller && controller.signal.aborted) {
        progressOut.className = 'wd-form-hint'
        progressOut.textContent = tr('settings.indexBuildingStoppedExistingVector')
        try { applyI18nDom(progressOut) } catch { /* ignore */ }
      } else {
        progressOut.className = 'wd-form-hint wd-err-text'
        progressOut.textContent = tr('settings.buildFailed2', { e: (((e && e.message) || tr('settings.unknownError'))) })
        try { applyI18nDom(progressOut) } catch { /* ignore */ }
      }
    }
    const wasAborted = !!(controller && controller.signal.aborted)
    building = false
    controller = null
    if (!finished && !wasAborted && !status) await loadStatus()
    if (!status) await loadStatus()
    else paint()
  })

  cancelBtn.addEventListener('click', () => {
    if (!controller) return
    cancelBtn.disabled = true
    progressOut.className = 'wd-form-hint'
    progressOut.textContent = tr('settings.stoppingIndexBuild')
    try { applyI18nDom(progressOut) } catch { /* ignore */ }
    try { controller.abort() } catch { /* ignore */ }
  })

  deleteBtn.addEventListener('click', async () => {
    if (building || deleteInFlight) return
    const ok = await confirmDialog({
      title: tr('settings.deleteThisProjectSVector'),
      message: tr('settings.afterDeletionThisProjectS'),
      confirmText: tr('settings.label30'),
      danger: true,
    })
    if (!ok) return
    deleteInFlight = true
    deleteBtn.disabled = true
    try {
      const r = await api(`/projects/${proj.id}/embedding`, { method: 'DELETE' })
      progressOut.className = 'wd-form-hint'
      progressOut.textContent = (r && r.removed ? (tr('settings.vectorStoreDeletedFreed', { fmtSize: (fmtSize(Number(r.bytes) || 0)) })) : (tr('settings.vectorStoreDidNotExist')))
      try { applyI18nDom(progressOut) } catch { /* ignore */ }
      deleteInFlight = false
      await loadStatus()
    } catch (e) {
      deleteInFlight = false
      progressOut.className = 'wd-form-hint wd-err-text'
      progressOut.textContent = tr('settings.deleteFailed', { e: (((e && e.message) || tr('settings.unknownError'))) })
      try { applyI18nDom(progressOut) } catch { /* ignore */ }
      paint()
    }
  })

  frag.appendChild(h('section', { class: 'wd-set-sec' },
    h('div', { class: 'wd-set-sec-t' }, tr('settings.currentProjectSSemanticVector')),
    h('div', { class: 'wd-set-field' }, statusOut, detailOut),
    h('div', { class: 'wd-set-inline' }, buildBtn, cancelBtn, deleteBtn),
    progressOut,
    h('div', { class: 'wd-set-inline' },
      h('button', { class: 'wd-btn wd-btn-sm wd-btn-ghost', type: 'button', dataset: { embeddingOpenService: '1' }, onClick: () => {
        const navBtn = document.querySelector && document.querySelector('.wd-set-nav[data-settings-panel="assistant"]')
        if (navBtn) { if (typeof navBtn.click === 'function') navBtn.click(); else if (typeof fire === 'function') fire(navBtn, 'click') }
      } }, tr('settings.localEmbedding')),
    ),
    h('p', { class: 'wd-form-hint' }, tr('settings.indexScopeAllMyNotes')),
    h('p', { class: 'wd-form-hint' }, tr('settings.checkedAutomaticallyChatSemanticRecall')),
  ))
  loadStatus()
  return frag
}
