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
        if (above > 12) {
          top = above
        } else if (anchor) {
          // 上下都放不下（例如选区在页面中部）：优先贴到选区右侧 / 左侧，保留选中原文可见。
          const sideTop = Math.max(12, Math.min(anchor.top - 24, vh - h - 12))
          const rightLeft = anchor.right + 12
          const leftLeft = anchor.left - w - 12
          if (rightLeft + w <= vw - 12) { left = rightLeft; top = sideTop }
          else if (leftLeft >= 12) { left = leftLeft; top = sideTop }
          else { left = Math.max(12, Math.min(left, vw - w - 12)); top = Math.max(12, Math.min(top, vh - h - 12)) }
        } else {
          top = Math.max(12, Math.min(top, vh - h - 12))
        }
      }
      panel.style.left = Math.round(left) + 'px'
      panel.style.top = Math.round(top) + 'px'
      panel.style.maxHeight = Math.max(240, vh - top - 12) + 'px'
    }

    function aiwContextHint(target, actionId) {
      if (!target) return ''
      if (target.kind === 'selection') return '只处理选中的文字，带入前后少量上下文；不联网、不调用检索。'
      if (target.kind === 'note') return '只使用这条笔记的标题、标签与正文（整篇上限 12,000 字）；不联网、不调用检索。'
      const act = writingAiAction(actionId)
      if (target.kind === 'plan') {
        const usesNotes = !!(act && (act.needsNotes || (act.target === 'plan' && act.group === 'draft')))
        return usesNotes
          ? '使用本节规划、写作要求与挂接笔记，只写规划不写正文；不联网。'
          : '只使用本节规划、写作要求与目标字数；不联网。'
      }
      if (actionId === 'chapter.polish') return '只使用本节正文（上限 12,000 字）；不联网、不跑工具循环。'
      const hit = target.kind === 'chapter' ? findChapter(S.data.outline || [], target.targetId) : null
      const targetWords = hit && hit.node ? Number(hit.node.targetWords) || 0 : 0
      const drafting = actionId === 'chapter.draft_from_plan' || actionId === 'chapter.continue' || actionId === 'chapter.custom'
      const lenHint = drafting && !targetWords
        ? (actionId === 'chapter.continue' ? ' 未设目标字数，默认再写约 400 字；可在右栏「写作设定」里填写目标字数。' : ' 未设目标字数，默认约 600 字；可在右栏「写作设定」里填写目标字数。')
        : ''
      return '使用本节规划、写作要求、挂接笔记与文献（沿用既有预算）；不联网、不跑工具循环。' + lenHint
    }

    function aiwEmptyHint(target) {
      if (!target) return ''
      if (target.kind === 'note') return '这条笔记当前为空：可以先写几句要点，或直接用「按我的要求写…」起草。'
      if (target.kind === 'chapter') return '这一节还没有正文：默认按规划起草；写入正文后会自动出现续写、润色等动作。'
      if (target.kind === 'plan') return '这一节还没有规划：可以从挂接笔记生成，或用「按我的要求写…」起草。'
      return ''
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
      const info = aiwTargetAvailability(target)
      const ids = info.actions
      if (!ids.length) {
        return h('div', { class: 'wd-aiw-config' },
          h('div', { class: 'wd-aiw-msg is-warn', role: 'status' }, ic('warn', 13), info.message || '当前内容没有可用的写作动作'),
          h('div', { class: 'wd-aiw-foot' },
            h('button', { type: 'button', class: 'wd-btn wd-btn-sm', onClick: () => aiwClose() }, '关闭'),
          ),
        )
      }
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
        maxlength: String(WRITING_AI_REQUIREMENT_MAX), 'aria-invalid': 'false',
        placeholder: isCustom ? '写下你的写作要求，例如：把这段口述整理成三段，保留术语并补上过渡' : '补充要求（可选），例如：少用长句、保留术语、更克制',
        'aria-label': isCustom ? '写作要求' : '补充要求',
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
      const errEl = h('div', { class: 'wd-aiw-field-err', 'data-aiw-req-err': '1', role: 'alert' }, ic('warn', 12), '请填写你的写作要求')
      return h('div', { class: 'wd-aiw-config' },
        info.empty ? h('div', { class: 'wd-aiw-hint wd-aiw-emptyhint' }, ic('info', 12), aiwEmptyHint(target)) : null,
        h('div', { class: 'wd-aiw-acts-wrap' }, grid),
        h('label', { class: 'wd-aiw-field' },
          h('span', { class: 'wd-aiw-field-head' },
            h('span', { class: 'wd-aiw-field-t' }, isCustom ? '写作要求（必填）' : '补充要求（可选）'),
            reqCount,
          ),
          reqBox,
          errEl,
        ),
        h('div', { class: 'wd-aiw-hint' }, ic('info', 12), aiwContextHint(target, a.actionId)),
        h('div', { class: 'wd-aiw-foot' },
          h('button', { type: 'button', class: 'wd-btn wd-btn-sm', onClick: () => aiwClose() }, '取消'),
          h('button', {
            type: 'button', class: 'wd-btn wd-btn-sm wd-btn-primary', 'data-aiw-generate': '1',
            title: '生成预览（⌘/Ctrl + Enter）',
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
        out.push(h('span', { class: 'wd-aiw-stat' }, `已生成 ${countWords(task.text)} 字`))
      }
      const c = pv.citationDelta
      if (c && (c.beforeTotal > 0 || c.afterTotal > 0 || (c.kept > 0) || (c.lost && c.lost.length) || (c.added && c.added.length) || (c.unknown && c.unknown.length))) {
        const bits = []
        if (c.beforeTotal > 0 || c.kept > 0 || (c.lost && c.lost.length)) bits.push(`保留 ${c.kept}`)
        if (c.added && c.added.length) bits.push(`新增 ${c.added.length}`)
        if (c.lost && c.lost.length) bits.push(`丢失 ${c.lost.length}`)
        if (c.unknown && c.unknown.length) bits.push(`未知新增 ${c.unknown.length}`)
        out.push(h('span', { class: 'wd-aiw-stat' + ((c.lost && c.lost.length) || (c.unknown && c.unknown.length) ? ' is-warn' : '') }, `引用：${bits.join(' · ')}`))
      }
      if (task.context && task.context.lengthHint) {
        out.push(h('span', { class: 'wd-aiw-stat' }, `篇幅约 ${task.context.lengthHint} 字`))
      }
      if (task.context && task.context.truncated && task.context.truncated.length) {
        out.push(h('span', { class: 'wd-aiw-stat is-warn' }, '材料过长，已截断'))
      }
      return out.length ? h('div', { class: 'wd-aiw-stats' }, out) : null
    }

    function aiwSelectionDiffBefore(task) {
      if (!task || !task.target || task.target.kind !== 'selection') return ''
      const mode = task.applyMode || task.defaultApplyMode || 'replace_selection'
      if (mode !== 'replace_selection') return ''
      return String((task.target.selection && task.target.selection.quote) || '')
    }

    function aiwBuildDiff(before, after) {
      const ops = typeof diffDisplayTokens === 'function' ? diffDisplayTokens(before, after) : [{ t: 'same', s: after }]
      const changed = ops.some(o => o.t !== 'same')
      if (!changed) {
        return h('div', {
          class: 'wd-aiw-diff is-same', 'data-aiw-stream': '1', 'data-aiw-diff': 'same',
          tabindex: '0', 'aria-label': 'AI 写作对比原文：内容没有变化',
        }, ic('check', 13), '与原文相同，未检测到改动。')
      }
      return h('div', {
        class: 'wd-aiw-diff', 'data-aiw-stream': '1', 'data-aiw-diff': '1',
        tabindex: '0', 'aria-label': 'AI 写作结果对比原文',
      },
      h('div', { class: 'wd-aiw-diff-legend' },
        h('span', { class: 'wd-aiw-diff-tag is-del' }, '删除'),
        h('span', { class: 'wd-aiw-diff-tag is-add' }, '新增'),
      ),
      h('div', { class: 'wd-aiw-diff-body' }, ops.map(o => o.t === 'same'
        ? o.s
        : h(o.t === 'del' ? 'del' : 'ins', { class: 'wd-aiw-diff-' + (o.t === 'del' ? 'del' : 'add') }, o.s))),
      )
    }

    function aiwBuildPreview(a, task) {
      const st = task.status
      const streaming = st === 'streaming'
      const applied = st === 'applied' || st === 'undoing' || st === 'undone'
      const warnings = (task.preview && task.preview.warnings) || task.warnings || []
      const mainErr = task.error ? h('div', { class: 'wd-aiw-msg is-err', role: 'alert' }, ic('warn', 13), task.error) : null
      const stale = st === 'stale' ? h('div', { class: 'wd-aiw-msg is-warn', role: 'alert' }, ic('warn', 13), '原文在预览后已经变化，这次结果不能安全写回。请重新生成，避免覆盖新内容。') : null
      const warnList = warnings.length ? h('div', { class: 'wd-aiw-warns', 'data-aiw-warnings': '1' }, warnings.map(w => h('div', { class: 'wd-aiw-warnline' + (w.level === 'error' ? ' is-err' : ''), dataset: { aiwWarn: w.code || '' } }, ic('warn', 12), w.message))) : null
      const diffBefore = !streaming && st === 'done' ? aiwSelectionDiffBefore(task) : ''
      const streamEl = diffBefore
        ? aiwBuildDiff(diffBefore, String(task.text || ''))
        : h('pre', { class: 'wd-aiw-text', 'data-aiw-stream': '1', tabindex: '0', 'aria-label': 'AI 写作结果预览' }, String(task.text || ''))
      const stats = aiwBuildStats(task)
      const actions = []
      if (streaming) {
        actions.push(h('button', { type: 'button', class: 'wd-btn wd-btn-sm wd-btn-danger', 'data-aiw-stop': '1', onClick: () => aiwStop() }, '停止生成'))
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
      if (stats && stats.firstElementChild) stats.firstElementChild.textContent = `已生成 ${countWords(task.text)} 字`
    }

    /** 渲染统一 AI 写作面板到 body：宽屏锚定浮层、窄窗居中弹层；只读状态，不直接写项目数据。 */
    function renderAiWritingPanel() {
      const oldEl = S.transient.aiwEl
      const oldPanel = oldEl && oldEl.querySelector('.wd-aiw-panel')
      const prevState = oldPanel ? String(oldPanel.dataset.aiwState || '') : ''
      const activeEl = document.activeElement
      const hadFocus = !!(oldPanel && activeEl && oldPanel.contains(activeEl))
      const focusAction = (hadFocus && activeEl && activeEl.getAttribute) ? String(activeEl.getAttribute('data-aiw-action') || '') : ''
      const focusAttr = (!hadFocus || !activeEl) ? '' : (
        (activeEl.hasAttribute && activeEl.hasAttribute('data-aiw-req')) ? 'req'
          : (activeEl.hasAttribute && activeEl.hasAttribute('data-aiw-mode')) ? 'mode'
            : (activeEl.hasAttribute && activeEl.hasAttribute('data-aiw-action')) ? 'action'
              : (activeEl.hasAttribute && activeEl.hasAttribute('data-aiw-generate')) ? 'generate'
                : (activeEl.hasAttribute && activeEl.hasAttribute('data-aiw-regen')) ? 'regen'
                  : (activeEl.hasAttribute && activeEl.hasAttribute('data-aiw-apply')) ? 'apply'
                    : (activeEl.hasAttribute && activeEl.hasAttribute('data-aiw-undo')) ? 'undo'
                      : (activeEl.classList && activeEl.classList.contains('wd-aiw-close')) ? 'close' : ''
      )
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
      if (inPreview && task.status === 'streaming') { modelSel.disabled = true; modelSel.title = '生成中，暂不能切换模型' }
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
        class: 'wd-aiw-panel', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'AI 写作', tabindex: '-1',
        'aria-busy': inPreview && task.status === 'streaming' ? 'true' : 'false',
        dataset: { aiwPanel: '1', aiwTargetKind: target.kind, aiwState: inPreview ? task.status : 'config', aiwSourceKind: target.sourceKind || '' },
      }, head, bar, body)
      const back = h('div', { class: 'wd-aiw-backdrop', dataset: { aiwBackdrop: '1' } }, panel)
      back.addEventListener('mousedown', e => { if (e.target === back) aiwClose() })
      document.body.appendChild(back)
      S.transient.aiwEl = back
      aiwPositionEl(back, panel)
      const nextState = panel.dataset.aiwState
      {
        // 状态切换时焦点不依赖上一帧节点是否还在：流式开始聚焦「停止生成」，完成聚焦结果区，
        // 返回修改聚焦要求框，写回后聚焦撤销；同一状态重绘则尽量留在原控件。
        let focusSel = ''
        if (nextState === 'streaming') focusSel = '[data-aiw-stop]'
        else if (prevState === 'streaming' && nextState === 'done') focusSel = '[data-aiw-stream]'
        else if (nextState === 'error' || nextState === 'stale') focusSel = '[data-aiw-regen]'
        else if (prevState && prevState !== 'config' && nextState === 'config') focusSel = '[data-aiw-req]'
        else if (nextState === 'applied' && (focusAttr === 'apply' || prevState === 'applying' || prevState === 'done')) focusSel = '[data-aiw-undo]'
        else if (nextState === 'undone') focusSel = '.wd-aiw-close'
        else if (focusAttr === 'mode') focusSel = '[data-aiw-mode]'
        else if (focusAttr === 'req') focusSel = '[data-aiw-req]'
        else if (focusAttr === 'action' && focusAction) focusSel = `[data-aiw-action="${focusAction}"]`
        else if (focusAttr === 'generate') focusSel = '[data-aiw-generate]'
        else if (focusAttr === 'regen') focusSel = '[data-aiw-regen]'
        else if (focusAttr === 'close') focusSel = '.wd-aiw-close'
        else if (focusAttr === 'undo') focusSel = '[data-aiw-undo]'
        else if (focusAttr === 'apply') focusSel = nextState === 'applied' ? '[data-aiw-undo]' : '[data-aiw-apply]'
        if (focusSel) {
          setTimeout(() => {
            const current = S.transient.aiwEl && S.transient.aiwEl.querySelector('.wd-aiw-panel')
            if (!current) return
            const el = current.querySelector(focusSel)
            try {
              if (el && !el.disabled) el.focus({ preventScroll: true })
              else current.focus({ preventScroll: true })
            } catch { /* ignore */ }
          }, 0)
        }
      }
      const onKey = e => {
        if (e.key === 'Tab') {
          const p = S.transient.aiwEl && S.transient.aiwEl.querySelector('.wd-aiw-panel')
          if (!p) return
          const focusables = Array.from(p.querySelectorAll('button:not([disabled]), select:not([disabled]), textarea:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'))
            .filter(el => !el.hidden && !el.closest('[hidden]'))
          if (!focusables.length) { e.preventDefault(); return }
          const first = focusables[0]
          const last = focusables[focusables.length - 1]
          const cur = document.activeElement
          if (e.shiftKey) {
            if (cur === first || !p.contains(cur)) { e.preventDefault(); try { last.focus() } catch { /* ignore */ } }
          } else if (cur === last || !p.contains(cur)) {
            e.preventDefault(); try { first.focus() } catch { /* ignore */ }
          }
          return
        }
        if (e.key !== 'Escape' || e.isComposing) return
        if (document.querySelector('.wd-modal')) return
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
