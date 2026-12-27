/* ───────────────────────── 设置中心 → 当前项目 → 语义向量库 ───────────────────────── */

/**
 * 项目级语义向量库面板：状态 + 手动建立 / 更新（SSE 进度、可中止）+ 删除。
 * 服务地址 / 模型 / 测试连接在「助手」面板；这里只操作当前项目的向量库文件。
 */
function buildProjectEmbeddingPanel() {
  const frag = h('div')
  const proj = S.data.project
  if (!proj) return h('div', { class: 'wd-data-note' }, '当前没有打开写作项目。请先进入项目再查看语义向量库。')

  const statusOut = h('div', { class: 'wd-form-hint', dataset: { projectEmbeddingStatus: '1' }, 'aria-live': 'polite' }, '读取向量库状态…')
  const detailOut = h('div', { class: 'wd-form-hint', dataset: { projectEmbeddingDetail: '1' } }, '')
  const progressOut = h('div', { class: 'wd-form-hint', dataset: { projectEmbeddingProgress: '1' }, 'aria-live': 'polite' }, '')
  const buildBtn = h('button', { class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', dataset: { projectEmbeddingBuild: '1' } }, '建立向量库')
  const cancelBtn = h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { projectEmbeddingCancel: '1' } }, '中止')
  const deleteBtn = h('button', { class: 'wd-btn wd-btn-sm wd-btn-ghost', type: 'button', dataset: { projectEmbeddingDelete: '1' } }, '删除向量库')
  cancelBtn.style.display = 'none'

  let status = null
  let building = false
  let controller = null
  let deleteInFlight = false

  const detailLine = st => {
    if (!st || !st.hasIndex) return ''
    const bits = []
    if (st.model) bits.push(`模型 ${st.model}`)
    bits.push(`已索引 ${Number(st.indexedNotes) || 0} 条 / ${Number(st.indexedChunks) || 0} 块`)
    bits.push(fmtSize(Number(st.bytes) || 0) || '0 B')
    if (st.updatedAt) bits.push(`更新于 ${fmtTime(st.updatedAt)}`)
    return bits.join(' · ')
  }

  const paint = () => {
    const st = status
    cancelBtn.style.display = building ? '' : 'none'
    cancelBtn.disabled = !building
    const hasNotes = !!(st && Number(st.totalNotes) > 0)
    buildBtn.disabled = building || !st || !hasNotes
    deleteBtn.disabled = building || deleteInFlight || !st || !st.hasIndex
    if (!st) {
      buildBtn.textContent = '建立向量库'
      detailOut.textContent = ''
      return
    }
    const total = `当前项目有 ${Number(st.totalNotes) || 0} 条我的笔记可索引（不含正文）。`
    if (!hasNotes) {
      statusOut.className = 'wd-form-hint'
      statusOut.textContent = '这个项目还没有可索引的我的笔记（正文、批注、文献题录不进入向量库）。'
      buildBtn.textContent = '建立向量库'
      detailOut.textContent = st.hasIndex ? detailLine(st) : ''
      return
    }
    if (st.state === 'empty') {
      statusOut.className = 'wd-form-hint'
      statusOut.textContent = '尚未建立向量库：助手对话只用关键词检索。'
      buildBtn.textContent = '建立向量库'
      detailOut.textContent = total
    } else if (st.state === 'model_mismatch') {
      statusOut.className = 'wd-form-hint wd-err-text'
      statusOut.textContent = `向量库模型（${st.model || '未知'}）与当前设置（${st.currentModel || '未填'}）不一致，需要重建；重建前对话只用关键词检索。`
      buildBtn.textContent = '重建向量库'
      detailOut.textContent = detailLine(st)
    } else if (st.state === 'stale') {
      statusOut.className = 'wd-form-hint'
      statusOut.textContent = `已有向量库，但 ${Number(st.pendingNotes) || 0} 条素材有变动（新增 / 修改 ${Number(st.changedNotes) || 0} 条，删除 ${Number(st.removedNotes) || 0} 条），建议更新。${st.usable ? '未变动素材的语义检索仍可用，变动素材会自动跳过。' : ''}`
      buildBtn.textContent = '更新向量库'
      detailOut.textContent = detailLine(st)
    } else {
      statusOut.className = 'wd-form-hint wd-ok-text'
      statusOut.textContent = '向量库可用：助手对话会自动补充语义召回（关键词仍是主检索）。'
      buildBtn.textContent = '更新向量库'
      detailOut.textContent = detailLine(st)
    }
  }

  const loadStatus = async () => {
    try {
      const r = await api(`/projects/${proj.id}/embedding/status`)
      status = r || null
      if (!status) {
        statusOut.className = 'wd-form-hint wd-err-text'
        statusOut.textContent = '读取向量库状态失败：服务端没有返回结果'
      }
    } catch (e) {
      status = null
      statusOut.className = 'wd-form-hint wd-err-text'
      statusOut.textContent = '读取向量库状态失败：' + ((e && e.message) || '未知错误')
    }
    paint()
  }

  buildBtn.addEventListener('click', async () => {
    if (building || !status) return
    building = true
    controller = new AbortController()
    let finished = false
    progressOut.className = 'wd-form-hint'
    progressOut.textContent = '正在准备建立向量库…'
    paint()
    try {
      await postSse(`/projects/${proj.id}/embedding/build`, {}, controller.signal, evt => {
        if (!evt) return
        if (!document.body.contains(progressOut)) { try { controller.abort() } catch { /* ignore */ } return }
        if (evt.type === 'start') {
          progressOut.className = 'wd-form-hint'
          const reused = Number(evt.reusedNotes) > 0 ? `（复用 ${evt.reusedNotes} 条未变动素材，${evt.reusedChunks} 块）` : ''
          progressOut.textContent = `正在建立向量库：共 ${Number(evt.totalNotes) || 0} 条素材 / ${Number(evt.totalChunks) || 0} 块${reused}…`
        } else if (evt.type === 'progress') {
          progressOut.textContent = `正在处理：已处理 ${Number(evt.doneNotes) || 0}/${Number(evt.totalNotes) || 0} 条 · 已写入 ${Number(evt.doneChunks) || 0}/${Number(evt.totalChunks) || 0} 块${evt.noteTitle ? ` · 《${String(evt.noteTitle).slice(0, 30)}》` : ''}`
        } else if (evt.type === 'done') {
          finished = true
          if (evt.status) status = evt.status
          if (evt.unchanged) {
            progressOut.className = 'wd-form-hint'
            progressOut.textContent = '没有需要更新的素材，向量库保持不变。'
          } else {
            progressOut.className = 'wd-form-hint wd-ok-text'
            const recalc = Number(evt.embeddedNotes)
            progressOut.textContent = `向量库已更新：${Number(evt.notes) || 0} 条素材 / ${Number(evt.chunks) || 0} 块 · ${fmtSize(Number(evt.bytes) || 0)}${Number.isFinite(recalc) && recalc >= 0 ? ` · 重算 ${recalc} 条` : ''}`
          }
        } else if (evt.type === 'cancelled') {
          finished = true
          progressOut.className = 'wd-form-hint'
          progressOut.textContent = '已中止建库，原有向量库未改动。'
        } else if (evt.type === 'error') {
          finished = true
          progressOut.className = 'wd-form-hint wd-err-text'
          progressOut.textContent = '建立失败：' + (evt.error || '未知错误')
        }
      })
      if (!finished && !controller.signal.aborted) {
        progressOut.className = 'wd-form-hint wd-err-text'
        progressOut.textContent = '建立中断：没有收到完成确认，请刷新状态后重试（原有向量库不会被破坏）。'
      }
    } catch (e) {
      if (controller && controller.signal.aborted) {
        progressOut.className = 'wd-form-hint'
        progressOut.textContent = '已中止建库，原有向量库未改动。'
      } else {
        progressOut.className = 'wd-form-hint wd-err-text'
        progressOut.textContent = '建立失败：' + ((e && e.message) || '未知错误')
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
    progressOut.textContent = '正在中止建库…'
    try { controller.abort() } catch { /* ignore */ }
  })

  deleteBtn.addEventListener('click', async () => {
    if (building || deleteInFlight) return
    const ok = await confirmDialog({
      title: '删除本项目的向量库？',
      message: '删除后本项目助手对话只用关键词检索，可随时重新建立。只删除派生出来的向量文件，不影响笔记、正文与备份。',
      confirmText: '删除向量库',
      danger: true,
    })
    if (!ok) return
    deleteInFlight = true
    deleteBtn.disabled = true
    try {
      const r = await api(`/projects/${proj.id}/embedding`, { method: 'DELETE' })
      progressOut.className = 'wd-form-hint'
      progressOut.textContent = r && r.removed ? `已删除向量库（释放 ${fmtSize(Number(r.bytes) || 0)}）` : '向量库本来就不存在'
      deleteInFlight = false
      await loadStatus()
    } catch (e) {
      deleteInFlight = false
      progressOut.className = 'wd-form-hint wd-err-text'
      progressOut.textContent = '删除失败：' + ((e && e.message) || '未知错误')
      paint()
    }
  })

  frag.appendChild(h('section', { class: 'wd-set-sec' },
    h('div', { class: 'wd-set-sec-t' }, '当前项目的语义向量库'),
    h('div', { class: 'wd-set-field' }, statusOut, detailOut),
    h('div', { class: 'wd-set-inline' }, buildBtn, cancelBtn, deleteBtn),
    progressOut,
    h('div', { class: 'wd-set-inline' },
      h('button', { class: 'wd-btn wd-btn-sm wd-btn-ghost', type: 'button', dataset: { embeddingOpenService: '1' }, onClick: () => {
        const navBtn = document.querySelector && document.querySelector('.wd-set-nav[data-settings-panel="assistant"]')
        if (navBtn) { if (typeof navBtn.click === 'function') navBtn.click(); else if (typeof fire === 'function') fire(navBtn, 'click') }
      } }, '配置本地向量服务 →'),
    ),
    h('p', { class: 'wd-form-hint' }, '索引范围：本项目全部我的笔记（含文献全文 Markdown 笔记，不含文献批注）；不索引正文、批注和文献题录。每个项目只维护一份向量库，更新只重算改动的笔记，成功后整体替换；失败或中止不影响旧向量库。单条笔记全文索引，仅设 30 万字安全上限。'),
    h('p', { class: 'wd-form-hint' }, '对话时自动检测：项目已有向量库且模型与「设置 → 助手 → 本地向量服务」一致时，才在已选来源内补充语义召回；没有向量库、模型不一致或本机服务不可用时只用关键词检索。语义命中也只是目录，引用仍必须打开原文。只连接本机服务，向量文件放在 derived/embeddings，不进备份与 Git。'),
  ))
  loadStatus()
  return frag
}
