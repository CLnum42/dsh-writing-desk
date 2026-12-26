    /* ───────────── 统一「AI 写作」浮层面板：配置态 ↔ 预览态 ───────────── */

    function aiwTargetLabel(target) {
      if (!target) return ''
      if (target.kind === 'note') {
        const n = (S.data.notes || []).find(x => x && x.id === target.targetId)
        return `笔记 · ${(n && n.title) || '未命名笔记'}`
      }
      if (target.kind === 'plan' || target.kind === 'chapter') {
        const hit = findChapter(S.data.outline || [], target.targetId)
        return `${target.kind === 'plan' ? '规划' : '章节正文'} · ${(hit && hit.node && hit.node.title) || '未命名章节'}`
      }
      if (target.kind === 'selection') {
        const ownerKind = target.sourceKind || ''
        if (ownerKind === 'note') {
          const n = (S.data.notes || []).find(x => x && x.id === target.targetId)
          return `笔记选区 · ${(n && n.title) || '未命名笔记'}`
        }
        const hit = findChapter(S.data.outline || [], target.targetId)
        return `${ownerKind === 'plan' ? '规划选区' : '正文选区'} · ${(hit && hit.node && hit.node.title) || '未命名章节'}`
      }
      return 'AI 写作'
    }

    function aiwNarrowMode() {
      return (window.innerWidth || 1280) < 760
    }

    function aiwPositionEl(scrim, panel) {
      if (!scrim || !panel) return
      const narrow = aiwNarrowMode()
      scrim.classList.toggle('is-narrow', narrow)
      if (narrow) {
        panel.style.left = ''
        panel.style.top = ''
        panel.style.width = ''
        panel.style.maxHeight = ''
        return
      }
      const vw = window.innerWidth || 1280
      const vh = window.innerHeight || 800
      const w = Math.min(500, vw - 24)
      const anchor = S.transient.aiwAnchor
      let left = anchor ? anchor.left : (vw - w) / 2
      let top = anchor ? anchor.bottom + 8 : 76
      left = Math.max(12, Math.min(left, vw - w - 12))
      panel.style.width = w + 'px'
      const h = Math.min(panel.offsetHeight || 560, 680)
      if (top + h > vh - 12) {
        const above = anchor ? anchor.top - h - 8 : 0
        top = above > 12 ? above : Math.max(12, Math.min(top, vh - h - 12))
      }
      panel.style.left = Math.round(left) + 'px'
      panel.style.top = Math.round(top) + 'px'
      panel.style.maxHeight = Math.max(240, vh - top - 12) + 'px'
    }

    function aiwContextHint(target) {
      if (!target) return ''
      if (target.kind === 'selection') return '只处理选中的文字，带入前后少量上下文；不联网、不调用检索。'
      if (target.kind === 'note') return '只使用这条笔记的标题、标签与正文（整篇上限 12,000 字）；不联网、不调用检索。'
      if (target.kind === 'plan') return '使用本节规划、写作要求、目标字数与挂接笔记，只写规划不写正文；不联网。'
      return '使用本节规划、写作要求、挂接笔记与文献（沿用既有预算）；不联网、不跑工具循环。'
    }

    function aiwGroupLabel(group) {
      if (group === 'draft') return '起草'
      if (group === 'organize') return '整理'
      if (group === 'revise') return '修改'
      return '自定义'
    }

    function aiwModelInfo(task) {
      return (task && task.modelLabel) || aiModelLabel()
    }

    function aiwBuildConfig(a, target) {
      const ids = aiwActionListForTarget(target)
      const groups = ['draft', 'organize', 'revise', 'custom']
      const grid = []
      for (const g of groups) {
        const items = ids.filter(id => writingAiAction(id) && writingAiAction(id).group === g)
        if (!items.length) continue
        grid.push(h('div', { class: 'wd-aiw-group', dataset: { aiwGroup: g } },
          h('div', { class: 'wd-aiw-group-t' }, aiwGroupLabel(g)),
          h('div', { class: 'wd-aiw-acts' }, items.map(id => {
            const act = writingAiAction(id)
            return h('button', {
              type: 'button', class: 'wd-aiw-act' + (a.actionId === id ? ' is-on' : ''),
              dataset: { aiwAction: id }, 'aria-pressed': a.actionId === id ? 'true' : 'false',
              title: act.instruction || '按你的要求生成，先预览后应用',
              onClick: () => aiwSetAction(id),
            }, act.label)
          })),
        ))
      }
      const act = writingAiAction(a.actionId)
      const isCustom = !!(act && act.custom)
      const reqVal = isCustom ? (a.customInstruction || '') : (a.requirement || '')
      const reqBox = h('textarea', {
        class: 'wd-textarea wd-aiw-req', rows: '3', 'data-aiw-req': '1',
        placeholder: isCustom ? '写下你的写作要求，例如：把这段口述整理成三段，保留术语并补上过渡' : '补充要求（可选），例如：少用长句、保留术语、更克制',
        'aria-label': isCustom ? '写作要求' : '补充要求',
      })
      reqBox.value = reqVal
      reqBox.addEventListener('input', () => aiwSetRequirement(reqBox.value))
      return h('div', { class: 'wd-aiw-config' },
        h('div', { class: 'wd-aiw-acts-wrap' }, grid),
        h('label', { class: 'wd-aiw-field' },
          h('span', { class: 'wd-aiw-field-t' }, isCustom ? '写作要求（必填）' : '补充要求（可选）'),
          reqBox,
        ),
        h('div', { class: 'wd-aiw-hint' }, ic('info', 12), aiwContextHint(target)),
        h('div', { class: 'wd-aiw-foot' },
          h('button', { type: 'button', class: 'wd-btn wd-btn-sm', onClick: () => aiwClose() }, '取消'),
          h('button', {
            type: 'button', class: 'wd-btn wd-btn-sm wd-btn-primary', 'data-aiw-generate': '1',
            onClick: () => { void aiwGenerate() },
          }, ic('spark', 13), '生成预览'),
        ),
      )
    }

    function aiwBuildStats(task) {
      const out = []
      const pv = task.preview || {}
      if (pv.wordDelta) {
        const d = pv.wordDelta
        const sign = d.delta > 0 ? '+' : ''
        out.push(h('span', { class: 'wd-aiw-stat' }, `字数 ${d.before} → ${d.after}（${sign}${d.delta}）`))
      } else if (task.status === 'streaming') {
        out.push(h('span', { class: 'wd-aiw-stat' }, `已生成 ${String(task.text || '').replace(/\s+/g, '').length} 字`))
      }
      const c = pv.citationDelta
      if (c && (c.beforeTotal > 0 || c.afterTotal > 0 || (c.unknown && c.unknown.length))) {
        const bits = [`引用：保留 ${c.kept}`]
        if (c.lost && c.lost.length) bits.push(`丢失 ${c.lost.length}`)
        if (c.unknown && c.unknown.length) bits.push(`未知新增 ${c.unknown.length}`)
        out.push(h('span', { class: 'wd-aiw-stat' + ((c.lost && c.lost.length) || (c.unknown && c.unknown.length) ? ' is-warn' : '') }, bits.join(' · ')))
      }
      if (task.context && task.context.truncated && task.context.truncated.length) {
        out.push(h('span', { class: 'wd-aiw-stat is-warn' }, '材料过长，已截断'))
      }
      return out.length ? h('div', { class: 'wd-aiw-stats' }, out) : null
    }

    function aiwBuildPreview(a, task) {
      const st = task.status
      const streaming = st === 'streaming'
      const applied = st === 'applied' || st === 'undoing' || st === 'undone'
      const warnings = (task.preview && task.preview.warnings) || task.warnings || []
      const mainErr = task.error ? h('div', { class: 'wd-aiw-msg is-err', role: 'alert' }, ic('warn', 13), task.error) : null
      const stale = st === 'stale' ? h('div', { class: 'wd-aiw-msg is-warn', role: 'alert' }, ic('warn', 13), '原文在预览后已经变化，这次结果不能安全写回。请重新生成，避免覆盖新内容。') : null
      const warnList = warnings.length ? h('div', { class: 'wd-aiw-warns', 'data-aiw-warnings': '1' }, warnings.map(w => h('div', { class: 'wd-aiw-warnline' + (w.level === 'error' ? ' is-err' : ''), dataset: { aiwWarn: w.code || '' } }, ic('warn', 12), w.message))) : null
      const streamEl = h('pre', { class: 'wd-aiw-text', 'data-aiw-stream': '1', tabindex: '0', 'aria-label': 'AI 写作结果预览' }, String(task.text || ''))
      const stats = aiwBuildStats(task)
      const actions = []
      if (streaming) {
        actions.push(h('button', { type: 'button', class: 'wd-btn wd-btn-sm wd-btn-danger', onClick: () => aiwStop() }, '停止生成'))
      } else if (st === 'done') {
        actions.push(h('button', { type: 'button', class: 'wd-btn wd-btn-sm', onClick: () => aiwResetPreview() }, '返回修改'))
        actions.push(h('button', { type: 'button', class: 'wd-btn wd-btn-sm', 'data-aiw-regen': '1', onClick: () => { void aiwGenerate() } }, ic('refresh', 12), '重新生成'))
      } else if (st === 'stale' || st === 'error') {
        actions.push(h('button', { type: 'button', class: 'wd-btn wd-btn-sm', onClick: () => aiwResetPreview() }, '返回修改'))
        actions.push(h('button', { type: 'button', class: 'wd-btn wd-btn-sm wd-btn-primary', 'data-aiw-regen': '1', onClick: () => { void aiwGenerate() } }, ic('refresh', 12), '重新生成'))
      } else if (st === 'applied' || st === 'undoing') {
        if (task.undo) actions.push(h('button', { type: 'button', class: 'wd-btn wd-btn-sm', 'data-aiw-undo': '1', disabled: st === 'undoing', onClick: () => { void aiwUndo() } }, ic('undo', 12), st === 'undoing' ? '撤销中…' : '撤销写入'))
        actions.push(h('button', { type: 'button', class: 'wd-btn wd-btn-sm', onClick: () => aiwClose() }, '完成'))
      } else if (st === 'undone') {
        actions.push(h('button', { type: 'button', class: 'wd-btn wd-btn-sm', onClick: () => aiwClose() }, '完成'))
      }
      let modeRow = null
      if (!streaming && !applied && st !== 'stale' && Array.isArray(task.applyOptions) && task.applyOptions.length) {
        const sel = h('select', { class: 'wd-select wd-aiw-mode', 'data-aiw-mode': '1', 'aria-label': '写回方式', disabled: st === 'applying' },
          task.applyOptions.map(m => {
            const label = WRITING_AI_APPLY_LABELS[m] || m
            const finalLabel = (task.target && task.target.kind === 'note' && m === 'replace' && task.context && task.context.targetKind === 'note' && isZoteroWritingTarget(task.target)) ? '替换正文（需确认）' : label
            return h('option', { value: m }, finalLabel)
          }))
        try { sel.value = task.applyMode || task.defaultApplyMode || '' } catch { /* ignore */ }
        sel.addEventListener('change', () => aiwSetApplyMode(sel.value))
        modeRow = h('label', { class: 'wd-aiw-mode-row' }, h('span', null, '应用方式'), sel)
      }
      const applyBtn = st === 'done' && task.targetFingerprint
        ? h('button', { type: 'button', class: 'wd-btn wd-btn-sm wd-btn-primary', 'data-aiw-apply': '1', onClick: () => { void aiwApply() } }, '应用更改')
        : (st === 'applying' ? h('button', { type: 'button', class: 'wd-btn wd-btn-sm wd-btn-primary', disabled: true, 'data-aiw-apply': '1' }, '写入中…') : null)
      const appliedMsg = applied ? h('div', { class: 'wd-aiw-msg is-ok', role: 'status' }, ic('check', 13), st === 'undone' ? '已撤销这次写入，原文已恢复。' : (st === 'undoing' ? '正在撤销…' : '已写入目标内容，写前版本已保留。')) : null
      return h('div', { class: 'wd-aiw-preview' },
        stale, mainErr, appliedMsg, warnList, stats,
        streamEl,
        h('div', { class: 'wd-aiw-foot' },
          h('div', { class: 'wd-aiw-foot-left' }, ...actions),
          h('div', { class: 'wd-aiw-foot-right' }, modeRow, applyBtn),
        ),
      )
    }

    function isZoteroWritingTarget(target) {
      if (!target) return false
      if (target.kind === 'note' || target.sourceKind === 'note') {
        const n = (S.data.notes || []).find(x => x && x.id === target.targetId)
        return !!(n && n.source && (n.source.kind === 'zotero-annotation' || n.source.kind === 'zotero-note'))
      }
      return false
    }

    function updateAiWritingStreamEl(task) {
      const el = S.transient.aiwEl && S.transient.aiwEl.querySelector('[data-aiw-stream]')
      if (!el) return
      el.textContent = String(task.text || '')
      try { el.scrollTop = el.scrollHeight } catch { /* ignore */ }
      const stats = S.transient.aiwEl.querySelector('.wd-aiw-stats')
      if (stats && stats.firstElementChild) stats.firstElementChild.textContent = `已生成 ${String(task.text || '').replace(/\s+/g, '').length} 字`
    }

    /** 渲染统一 AI 写作面板到 body：宽屏锚定浮层、窄窗居中弹层；只读状态，不直接写项目数据。 */
    function renderAiWritingPanel() {
      if (S.transient.aiwOff) { try { S.transient.aiwOff() } catch { /* ignore */ } S.transient.aiwOff = null }
      if (S.transient.aiwEl) { try { S.transient.aiwEl.remove() } catch { /* ignore */ } S.transient.aiwEl = null }
      const a = S.ui.aiw
      if (!a || !a.open || !a.target) return
      const target = a.target
      const task = S.transient.aiwTask
      const inPreview = !!(task && task.status)
      const action = writingAiAction(inPreview ? task.actionId : a.actionId)
      const title = h('div', { class: 'wd-aiw-titlewrap' },
        h('span', { class: 'wd-aiw-mark', 'aria-hidden': 'true' }, ic('spark', 14)),
        h('span', { class: 'wd-aiw-title' }, 'AI 写作'),
        h('span', { class: 'wd-aiw-target', title: aiwTargetLabel(target) }, aiwTargetLabel(target)),
      )
      const modelSel = buildAiModelSelect('wd-aiw-model', { aiwModel: '1' }, () => { /* 模型跟随全局选择 */ })
      const head = h('div', { class: 'wd-aiw-head' },
        title,
        h('div', { class: 'wd-aiw-head-right' },
          modelSel,
          h('button', { type: 'button', class: 'wd-iconbtn wd-aiw-close', 'aria-label': '关闭 AI 写作', title: '关闭（Esc）', onClick: () => aiwClose() }, ic('close', 14)),
        ),
      )
      const bar = h('div', { class: 'wd-aiw-statusbar' },
        h('span', { class: 'wd-aiw-action-tag' }, action ? action.label : 'AI 写作'),
        h('span', { class: 'wd-aiw-modelinfo' }, aiwModelInfo(task)),
        inPreview && task.status === 'streaming' ? h('span', { class: 'wd-aiw-live' }, '生成中…') : null,
        inPreview && task.status === 'applied' ? h('span', { class: 'wd-aiw-live is-ok' }, '已写入') : null,
        inPreview && task.status === 'undone' ? h('span', { class: 'wd-aiw-live' }, '已撤销') : null,
      )
      const body = inPreview ? aiwBuildPreview(a, task) : aiwBuildConfig(a, target)
      const panel = h('div', {
        class: 'wd-aiw-panel', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'AI 写作',
        dataset: { aiwPanel: '1', aiwTargetKind: target.kind, aiwState: inPreview ? task.status : 'config', aiwSourceKind: target.sourceKind || '' },
      }, head, bar, body)
      const back = h('div', { class: 'wd-aiw-backdrop', dataset: { aiwBackdrop: '1' } }, panel)
      back.addEventListener('mousedown', e => { if (e.target === back) aiwClose() })
      document.body.appendChild(back)
      S.transient.aiwEl = back
      aiwPositionEl(back, panel)
      const onKey = e => {
        if (e.key !== 'Escape' || e.isComposing) return
        if (document.querySelector('.wd-menu')) { try { closeMenus() } catch { /* ignore */ } return }
        e.preventDefault(); e.stopPropagation(); aiwClose()
      }
      const onResize = () => {
        if (!S.transient.aiwEl) return
        const p = S.transient.aiwEl.querySelector('.wd-aiw-panel')
        if (!p) return
        const wasNarrow = S.transient.aiwEl.classList.contains('is-narrow')
        if (wasNarrow !== aiwNarrowMode()) renderAiWritingPanel()
        else aiwPositionEl(S.transient.aiwEl, p)
      }
      document.addEventListener('keydown', onKey, true)
      window.addEventListener('resize', onResize)
      S.transient.aiwOff = () => {
        document.removeEventListener('keydown', onKey, true)
        window.removeEventListener('resize', onResize)
      }
      if (inPreview) {
        const s = panel.querySelector('[data-aiw-stream]')
        if (s && task.status === 'streaming') { try { s.scrollTop = s.scrollHeight } catch { /* ignore */ } }
      }
    }
