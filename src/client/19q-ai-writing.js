    /* ───────────── 统一「AI 写作」浮层面板：配置态 ↔ 预览态 ───────────── */

    function aiwTargetLabel(target) {
      if (!target) return ''
      if (target.kind === 'note') {
        const n = (S.data.notes || []).find(x => x && x.id === target.targetId)
        return `${tr('aiw.kindNote')} · ${(n && n.title) || tr('outline.untitledNote')}`
      }
      if (target.kind === 'plan' || target.kind === 'chapter') {
        const hit = findChapter(S.data.outline || [], target.targetId)
        return `${target.kind === 'plan' ? tr('aiw.kindPlan') : tr('aiw.kindSectionText')} · ${(hit && hit.node && hit.node.title) || tr('lib.material.untitledSection')}`
      }
      if (target.kind === 'selection') {
        const ownerKind = target.sourceKind || ''
        if (ownerKind === 'note') {
          const n = (S.data.notes || []).find(x => x && x.id === target.targetId)
          return `${tr('aiw.kindNoteSelection')} · ${(n && n.title) || tr('outline.untitledNote')}`
        }
        const hit = findChapter(S.data.outline || [], target.targetId)
        return `${ownerKind === 'plan' ? tr('aiw.kindPlanSelection') : tr('aiw.kindTextSelection')} · ${(hit && hit.node && hit.node.title) || tr('lib.material.untitledSection')}`
      }
      return tr('lib.detail.aiWriting')
    }

    function aiwContextHint(target, actionId) {
      if (!target) return ''
      if (target.kind === 'selection') return tr('aiw.onlySelectedTextIsHandled')
      if (target.kind === 'note') return tr('aiw.useOnlyThisNoteS')
      const act = writingAiAction(actionId)
      if (target.kind === 'plan') {
        const usesNotes = !!(act && (act.needsNotes || (act.target === 'plan' && act.group === 'draft')))
        return usesNotes
          ? tr('aiw.useThisSectionSPlan')
          : tr('aiw.useOnlyThisSectionS')
      }
      if (actionId === 'chapter.polish') return tr('aiw.useThisSectionSBody')
      const hit = target.kind === 'chapter' ? findChapter(S.data.outline || [], target.targetId) : null
      const targetWords = hit && hit.node ? Number(hit.node.targetWords) || 0 : 0
      const drafting = actionId === 'chapter.draft_from_plan' || actionId === 'chapter.continue' || actionId === 'chapter.custom'
      const lenHint = drafting && !targetWords
        ? (actionId === 'chapter.continue' ? tr('aiw.noTargetSetWritingAbout') : tr('aiw.noTargetSetAboutWords'))
        : ''
      return tr('aiw.usesThisSectionSPlan') + (lenHint ? ' ' + lenHint : '')
    }

    function aiwEmptyHint(target) {
      if (!target) return ''
      if (target.kind === 'note') return tr('aiw.thisNoteIsCurrentlyEmpty')
      if (target.kind === 'chapter') return tr('aiw.thisSectionHasNoBody')
      if (target.kind === 'plan') return tr('aiw.thisSectionHasNoPlan')
      return ''
    }

    function aiwGroupLabel(group) {
      if (group === 'draft') return tr('aiw.draft2')
      if (group === 'organize') return tr('aiw.organize')
      if (group === 'revise') return tr('aiw.edit')
      return tr('aiw.custom2')
    }

    function aiwModelInfo(task) {
      return (task && task.modelLabel) || aiModelLabel()
    }

    function aiwBuildConfig(a, target) {
      const info = aiwTargetAvailability(target)
      const ids = info.actions
      if (!ids.length) {
        return h('div', { class: 'wd-aiw-config' },
          h('div', { class: 'wd-aiw-msg is-warn', role: 'status' }, ic('warn', 13), info.message || tr('aiw.noAvailableWritingActionsCurrent')),
          h('div', { class: 'wd-aiw-foot' },
            h('button', { type: 'button', class: 'wd-btn wd-btn-sm', onClick: () => aiwClose() }, tr('modal.close')),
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
              title: tr('aiw.reviseTip'),
              onClick: () => aiwSetAction(id),
            }, aiwActionDisplayLabel(id, act.label))
          })),
        ))
      }
      const act = writingAiAction(a.actionId)
      const isCustom = !!(act && act.custom)
      const reqVal = isCustom ? (a.customInstruction || '') : (a.requirement || '')
      const reqBox = h('textarea', {
        class: 'wd-textarea wd-aiw-req', rows: '3', 'data-aiw-req': '1',
        maxlength: String(WRITING_AI_REQUIREMENT_MAX), 'aria-invalid': 'false',
        placeholder: isCustom ? tr('aiw.writeYourInstructionEG') : tr('aiw.additionalRequirementsOptionalEG'),
        'aria-label': isCustom ? tr('version.writingBrief') : tr('aiw.extraRequirements'),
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
      const errEl = h('div', { class: 'wd-aiw-field-err', 'data-aiw-req-err': '1', role: 'alert' }, ic('warn', 12), tr('aiw.enterYourWritingBrief'))
      return h('div', { class: 'wd-aiw-config' },
        info.empty ? h('div', { class: 'wd-aiw-hint wd-aiw-emptyhint' }, ic('info', 12), aiwEmptyHint(target)) : null,
        h('div', { class: 'wd-aiw-acts-wrap' }, grid),
        h('label', { class: 'wd-aiw-field' },
          h('span', { class: 'wd-aiw-field-head' },
            h('span', { class: 'wd-aiw-field-t' }, isCustom ? tr('aiw.writingBriefRequired') : tr('aiw.additionalRequirementsOptional')),
            reqCount,
          ),
          reqBox,
          errEl,
        ),
        h('div', { class: 'wd-aiw-hint' }, ic('info', 12), aiwContextHint(target, a.actionId)),
        h('div', { class: 'wd-aiw-foot' },
          h('button', { type: 'button', class: 'wd-btn wd-btn-sm', onClick: () => aiwClose() }, tr('common.cancel')),
          h('button', {
            type: 'button', class: 'wd-btn wd-btn-sm wd-btn-primary', 'data-aiw-generate': '1',
            title: tr('aiw.generatePreviewCtrlEnter'),
            onClick: () => { void aiwGenerate() },
          }, ic('spark', 13), tr('aiw.generatePreview')),
        ),
      )
    }

    function aiwBuildStats(task) {
      const out = []
      const writeLang = (task.context && task.context.writingLanguage) || (S.data.project && S.data.project.language)
      const isEnWriting = writeLang === 'en'
      out.push(h('span', { class: 'wd-aiw-stat' }, tr(isEnWriting ? 'aiw.outputLanguageEn' : 'aiw.outputLanguageZh')))
      const pv = task.preview || {}
      if (pv.wordDelta) {
        const d = pv.wordDelta
        const sign = d.delta > 0 ? '+' : ''
        out.push(h('span', { class: 'wd-aiw-stat' }, tr(isEnWriting ? 'aiw.statWordsDeltaWords' : 'aiw.statWordsDelta', { before: d.before, after: d.after, delta: sign + d.delta })))
      } else if (task.status === 'streaming') {
        out.push(h('span', { class: 'wd-aiw-stat' }, tr(isEnWriting ? 'aiw.wordsGeneratedWords' : 'aiw.wordsGenerated', { n: countWords(task.text) })))
      }
      const c = pv.citationDelta
      if (c && (c.beforeTotal > 0 || c.afterTotal > 0 || (c.kept > 0) || (c.lost && c.lost.length) || (c.added && c.added.length) || (c.unknown && c.unknown.length))) {
        const bits = []
        if (c.beforeTotal > 0 || c.kept > 0 || (c.lost && c.lost.length)) bits.push(tr('aiw.citKeptBit', { n: c.kept }))
        if (c.added && c.added.length) bits.push(tr('aiw.citAddedBit', { n: c.added.length }))
        if (c.lost && c.lost.length) bits.push(tr('aiw.citLostBit', { n: c.lost.length }))
        if (c.unknown && c.unknown.length) bits.push(tr('aiw.citUnknownBit', { n: c.unknown.length }))
        out.push(h('span', { class: 'wd-aiw-stat' + ((c.lost && c.lost.length) || (c.unknown && c.unknown.length) ? ' is-warn' : '') }, tr('aiw.citationStatsLine', { bits: bits.join(' · ') })))
      }
      if (task.context && task.context.lengthHint) {
        out.push(h('span', { class: 'wd-aiw-stat' }, tr(isEnWriting ? 'aiw.statLengthHintWords' : 'aiw.statLengthHint', { n: task.context.lengthHint })))
      }
      if (task.context && task.context.truncated && task.context.truncated.length) {
        out.push(h('span', { class: 'wd-aiw-stat is-warn' }, tr('aiw.materialTooLongTruncated')))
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
          tabindex: '0', 'aria-label': tr('aiw.aiWritingVsOriginalNo'),
        }, ic('check', 13), tr('aiw.identicalOriginalNoChangesDetected'))
      }
      return h('div', {
        class: 'wd-aiw-diff', 'data-aiw-stream': '1', 'data-aiw-diff': '1',
        tabindex: '0', 'aria-label': tr('aiw.aiWritingResultVsOriginal'),
      },
      h('div', { class: 'wd-aiw-diff-legend' },
        h('span', { class: 'wd-aiw-diff-tag is-del' }, tr('lib.material.delete')),
        h('span', { class: 'wd-aiw-diff-tag is-add' }, tr('lib.ref.added')),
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
      const stale = st === 'stale' ? h('div', { class: 'wd-aiw-msg is-warn', role: 'alert' }, ic('warn', 13), tr('aiw.sourceChangedAfterPreviewSo')) : null
      const warnList = warnings.length ? h('div', { class: 'wd-aiw-warns', 'data-aiw-warnings': '1' }, warnings.map(w => h('div', { class: 'wd-aiw-warnline' + (w.level === 'error' ? ' is-err' : ''), dataset: { aiwWarn: w.code || '' } }, ic('warn', 12), w.message))) : null
      const diffBefore = !streaming && st === 'done' ? aiwSelectionDiffBefore(task) : ''
      const streamEl = diffBefore
        ? aiwBuildDiff(diffBefore, String(task.text || ''))
        : h('pre', { class: 'wd-aiw-text', 'data-aiw-stream': '1', tabindex: '0', 'aria-label': tr('aiw.aiWritingResultPreview') }, String(task.text || ''))
      const stats = aiwBuildStats(task)
      const actions = []
      if (streaming) {
        actions.push(h('button', { type: 'button', class: 'wd-btn wd-btn-sm wd-btn-danger', 'data-aiw-stop': '1', onClick: () => aiwStop() }, tr('aiw.stopGenerating')))
      } else if (st === 'done') {
        actions.push(h('button', { type: 'button', class: 'wd-btn wd-btn-sm', onClick: () => aiwResetPreview() }, tr('aiw.backEditing')))
        actions.push(h('button', { type: 'button', class: 'wd-btn wd-btn-sm', 'data-aiw-regen': '1', onClick: () => { void aiwGenerate() } }, ic('refresh', 12), tr('editor.regenerate')))
      } else if (st === 'stale' || st === 'error') {
        actions.push(h('button', { type: 'button', class: 'wd-btn wd-btn-sm', onClick: () => aiwResetPreview() }, tr('aiw.backEditing')))
        actions.push(h('button', { type: 'button', class: 'wd-btn wd-btn-sm wd-btn-primary', 'data-aiw-regen': '1', onClick: () => { void aiwGenerate() } }, ic('refresh', 12), tr('editor.regenerate')))
      } else if (st === 'applied' || st === 'undoing') {
        if (task.undo) actions.push(h('button', { type: 'button', class: 'wd-btn wd-btn-sm', 'data-aiw-undo': '1', disabled: st === 'undoing', onClick: () => { void aiwUndo() } }, ic('undo', 12), st === 'undoing' ? tr('aiw.undoing') : tr('aiw.undoWrite')))
        actions.push(h('button', { type: 'button', class: 'wd-btn wd-btn-sm', onClick: () => aiwClose() }, tr('lib.detail.done')))
      } else if (st === 'undone') {
        actions.push(h('button', { type: 'button', class: 'wd-btn wd-btn-sm', onClick: () => aiwClose() }, tr('lib.detail.done')))
      }
      let modeRow = null
      if (!streaming && !applied && st !== 'stale' && Array.isArray(task.applyOptions) && task.applyOptions.length) {
        const sel = h('select', { class: 'wd-select wd-aiw-mode', 'data-aiw-mode': '1', 'aria-label': tr('aiw.writeBackMode'), disabled: st === 'applying' },
          task.applyOptions.map(m => {
            const label = WRITING_AI_APPLY_LABEL_KEYS[m] ? tr(WRITING_AI_APPLY_LABEL_KEYS[m]) : m
            const finalLabel = (task.target && task.target.kind === 'note' && m === 'replace' && task.context && task.context.targetKind === 'note' && isZoteroWritingTarget(task.target)) ? tr('aiw.replaceBodyConfirmRequired') : label
            return h('option', { value: m }, finalLabel)
          }))
        try { sel.value = task.applyMode || task.defaultApplyMode || '' } catch { /* ignore */ }
        sel.addEventListener('change', () => aiwSetApplyMode(sel.value))
        modeRow = h('label', { class: 'wd-aiw-mode-row' }, h('span', null, tr('aiw.applyMode')), sel)
      }
      const applyBtn = st === 'done' && task.targetFingerprint
        ? h('button', { type: 'button', class: 'wd-btn wd-btn-sm wd-btn-primary', 'data-aiw-apply': '1', onClick: () => { void aiwApply() } }, tr('aiw.applyChanges'))
        : (st === 'applying' ? h('button', { type: 'button', class: 'wd-btn wd-btn-sm wd-btn-primary', disabled: true, 'data-aiw-apply': '1' }, tr('aiw.inserting')) : null)
      const appliedMsg = applied ? h('div', { class: 'wd-aiw-msg is-ok', role: 'status' }, ic('check', 13), st === 'undone' ? tr('aiw.writeUndoneOriginalTextIs') : (st === 'undoing' ? tr('aiw.undoing2') : tr('aiw.insertedTargetContentPreWrite'))) : null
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
      if (stats && stats.firstElementChild) stats.firstElementChild.textContent = tr('aiw.wordsGenerated', { n: countWords(task.text) })
    }

    /** AI 写作以临时右栏打开时：正文区允许滚动阅读但锁定编辑（富文本编辑器切只读，文本框只读），关闭或重绘时恢复。 */
    function aiwCenterScope() {
      const host = typeof aiwSlotHost === 'function' ? aiwSlotHost() : null
      if (!host || !host.querySelector) return null
      return host.querySelector('.wd-center') || host.querySelector('.wd-org-board') || null
    }
    function aiwLockedTarget(target) {
      if (!target || typeof target.closest !== 'function') return null
      try { return target.closest('[contenteditable], textarea, input, [data-aiw-locked-ce], [data-aiw-locked-ro]') } catch { return null }
    }
    /** 把一个富文本编辑器句柄纳入编辑锁：保留它原本的只读状态，解锁时原样恢复（归档项目原本只读）。 */
    function lockAiWritingRichHandle(handle, scope) {
      if (!handle || !scope) return
      try {
        if (!scope._wdAiwLockedHandles) scope._wdAiwLockedHandles = new Map()
        if (!scope._wdAiwLockedHandles.has(handle)) {
          let prev = false
          try { prev = typeof handle.isReadOnly === 'function' ? handle.isReadOnly() === true : false } catch { /* ignore */ }
          scope._wdAiwLockedHandles.set(handle, prev)
        }
        if (typeof handle.setReadOnly === 'function') handle.setReadOnly(true)
      } catch { /* ignore */ }
      try {
        const dom = handle.view && handle.view.dom
        if (dom && dom.getAttribute) {
          const prev = dom.getAttribute('contenteditable')
          if (prev !== 'false' && dom.dataset && dom.dataset.aiwLockedCe === undefined) dom.dataset.aiwLockedCe = prev == null ? 'true' : prev
          if (dom.setAttribute) dom.setAttribute('contenteditable', 'false')
        }
      } catch { /* ignore */ }
    }
    function lockAiWritingCenter() {
      const scope = aiwCenterScope()
      if (!scope || !scope.querySelectorAll) return false
      try { scope.classList.add('is-aiw-locked') } catch { /* ignore */ }
      try {
        for (const el of scope.querySelectorAll('[contenteditable]')) {
          if (!el || !el.hasAttribute) continue
          const prev = el.getAttribute('contenteditable')
          if (prev === 'false' || el.dataset.aiwLockedCe !== undefined) continue
          el.dataset.aiwLockedCe = prev == null ? 'true' : prev
          el.setAttribute('contenteditable', 'false')
        }
      } catch { /* ignore */ }
      for (const [sel, prop] of [['textarea', 'readOnly'], ['input', 'readOnly']]) {
        try {
          for (const el of scope.querySelectorAll(sel)) {
            if (!el || el.dataset.aiwLockedRo !== undefined || el[prop]) continue
            el.dataset.aiwLockedRo = '1'
            el[prop] = true
          }
        } catch { /* ignore */ }
      }
      // ③ 正文编辑器在 setTimeout 之后才挂载：扫描当前句柄，稍后挂载的由 mountRichEditor 调 lockAiWritingRichHandle 补齐
      try {
        const handles = (typeof S !== 'undefined' && S.transient && S.transient.richEditorHandles) || null
        if (handles && typeof handles[Symbol.iterator] === 'function') {
          for (const h of handles) {
            const dom = h && h.view && h.view.dom
            if (dom && typeof scope.contains === 'function' && scope.contains(dom)) lockAiWritingRichHandle(h, scope)
          }
        }
      } catch { /* ignore */ }
      // 锁定期间正文工具条一并禁用：清掉最近激活正文并重画工具条，避免格式 / 插入按钮仍可改文档
      try {
        if (typeof S !== 'undefined' && S.transient) {
          if (S.transient.activeRichBodyId) scope._wdAiwPrevActiveBodyId = S.transient.activeRichBodyId
          S.transient.activeRichBodyId = null
          const eds = S.transient.richChapterEditors
          if (eds && typeof eds.values === 'function') {
            for (const e of eds.values()) { if (e && typeof e.paint === 'function') { try { e.paint() } catch { /* ignore */ } } }
          }
          if (typeof paintUnifiedBodyRichToolbar === 'function') paintUnifiedBodyRichToolbar()
        }
      } catch { /* ignore */ }
      // 兜底守卫：不依赖锁定标记是否及时写到后挂载节点，只要在锁定范围内就拦截编辑事件与聚焦
      if (!scope._wdAiwLockGuard && scope.addEventListener) {
        scope._wdAiwLockGuard = e => {
          if (!scope.classList || !scope.classList.contains('is-aiw-locked')) return
          const editable = aiwLockedTarget(e.target)
          if (!editable) return
          if (e.type === 'mousedown') {
            try { e.preventDefault(); e.stopPropagation() } catch { /* ignore */ }
            return
          }
          if (e.type === 'focusin' || e.type === 'focus') {
            try { e.stopPropagation() } catch { /* ignore */ }
            try { if (typeof editable.blur === 'function') editable.blur() } catch { /* ignore */ }
            return
          }
          try { e.preventDefault(); e.stopPropagation() } catch { /* ignore */ }
        }
        for (const ev of ['beforeinput', 'input', 'paste', 'drop', 'focusin', 'focus', 'mousedown']) scope.addEventListener(ev, scope._wdAiwLockGuard, true)
      }
      return true
    }
    function unlockAiWritingCenter() {
      if (!rootEl || !rootEl.querySelectorAll) return
      try {
        for (const scope of rootEl.querySelectorAll('.is-aiw-locked')) {
          const guard = scope._wdAiwLockGuard
          if (guard && scope.removeEventListener) {
            for (const ev of ['beforeinput', 'input', 'paste', 'drop', 'focusin', 'focus', 'mousedown']) scope.removeEventListener(ev, guard, true)
          }
          scope._wdAiwLockGuard = null
          try {
            if (scope._wdAiwLockedHandles) {
              for (const [handle, prev] of scope._wdAiwLockedHandles) {
                try { if (handle && typeof handle.setReadOnly === 'function') handle.setReadOnly(prev === true) } catch { /* ignore */ }
              }
              scope._wdAiwLockedHandles = null
            }
          } catch { /* ignore */ }
          try { scope.classList.remove('is-aiw-locked') } catch { /* ignore */ }
        }
      } catch { /* ignore */ }
      try {
        for (const el of rootEl.querySelectorAll('[data-aiw-locked-ce]')) {
          const prev = el.dataset.aiwLockedCe
          delete el.dataset.aiwLockedCe
          try { el.setAttribute('contenteditable', prev == null || prev === '' ? 'true' : prev) } catch { /* ignore */ }
        }
      } catch { /* ignore */ }
      try {
        for (const el of rootEl.querySelectorAll('[data-aiw-locked-ro]')) {
          delete el.dataset.aiwLockedRo
          try { el.readOnly = false } catch { /* ignore */ }
        }
      } catch { /* ignore */ }
    }
    function cleanupAiWritingPanel() {
      if (S.transient.aiwOff) { try { S.transient.aiwOff() } catch { /* ignore */ } S.transient.aiwOff = null }
      if (S.transient.aiwEl) { try { S.transient.aiwEl.remove() } catch { /* ignore */ } S.transient.aiwEl = null }
      unlockAiWritingCenter()
    }

    /** 渲染统一 AI 写作面板到右侧抽屉（与提交历史 / 文献详情同层、同一工作区槽位）；只读状态，不直接写项目数据。 */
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
      cleanupAiWritingPanel()
      const a = S.ui.aiw
      if (!a || !a.open || !a.target) return
      const target = a.target
      const task = S.transient.aiwTask
      const inPreview = !!(task && task.status)
      const action = writingAiAction(inPreview ? task.actionId : a.actionId)
      const title = h('div', { class: 'wd-aiw-titlewrap' },
        h('span', { class: 'wd-aiw-mark', 'aria-hidden': 'true' }, ic('spark', 14)),
        h('span', { class: 'wd-aiw-title' }, tr('lib.detail.aiWriting')),
        h('span', { class: 'wd-aiw-target', title: aiwTargetLabel(target) }, aiwTargetLabel(target)),
      )
      const modelSel = buildAiModelSelect('wd-aiw-model', { aiwModel: '1' }, () => { /* 模型跟随全局选择 */ })
      if (inPreview && task.status === 'streaming') { modelSel.disabled = true; modelSel.title = tr('aiw.generatingCannotSwitchModelRight') }
      const head = h('div', { class: 'wd-aiw-head' },
        title,
        h('div', { class: 'wd-aiw-head-right' },
          modelSel,
          h('button', { type: 'button', class: 'wd-iconbtn wd-aiw-close', 'aria-label': tr('aiw.closeAIWriting'), title: tr('lib.detail.closeEsc'), onClick: () => aiwClose() }, ic('close', 14)),
        ),
      )
      const bar = h('div', { class: 'wd-aiw-statusbar' },
        h('span', { class: 'wd-aiw-action-tag' }, action ? aiwActionDisplayLabel(inPreview ? task.actionId : a.actionId, action.label) : tr('lib.detail.aiWriting')),
        h('span', { class: 'wd-aiw-modelinfo' }, aiwModelInfo(task)),
        inPreview && task.status === 'streaming' ? h('span', { class: 'wd-aiw-live' }, tr('lib.detail.generating')) : null,
        inPreview && task.status === 'applied' ? h('span', { class: 'wd-aiw-live is-ok' }, tr('aiw.written')) : null,
        inPreview && task.status === 'undone' ? h('span', { class: 'wd-aiw-live' }, tr('aiw.undone')) : null,
      )
      const body = inPreview ? aiwBuildPreview(a, task) : aiwBuildConfig(a, target)
      const inFlow = typeof aiwSlotInFlow === 'function' && aiwSlotInFlow()
      const slot = inFlow ? (typeof aiwSlotHost === 'function' && aiwSlotHost() && aiwSlotHost().querySelector ? aiwSlotHost().querySelector('.wd-aiw-slot') : null) : null
      const panel = h('div', {
        class: 'wd-aiw-panel', role: 'dialog', 'aria-modal': slot ? 'false' : 'true', 'aria-label': tr('lib.detail.aiWriting'), tabindex: '-1',
        'aria-busy': inPreview && task.status === 'streaming' ? 'true' : 'false',
        dataset: { aiwPanel: '1', aiwTargetKind: target.kind, aiwState: inPreview ? task.status : 'config', aiwSourceKind: target.sourceKind || '' },
      }, head, bar, body)
      const back = h('div', { class: 'wd-aiw-backdrop' + (slot ? ' is-slot' : ''), dataset: { aiwBackdrop: '1' } }, panel)
      if (slot) {
        slot.appendChild(back)
        try { slot.setAttribute('aria-label', tr('lib.detail.aiWriting')) } catch { /* ignore */ }
        lockAiWritingCenter()
      } else {
        back.addEventListener('mousedown', e => { if (e.target === back) aiwClose() })
        workspaceDrawerHost().appendChild(back)
      }
      S.transient.aiwEl = back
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
        if (e.key === 'Tab' && !(S.transient.aiwEl && S.transient.aiwEl.classList && S.transient.aiwEl.classList.contains('is-slot'))) {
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
      document.addEventListener('keydown', onKey, true)
      S.transient.aiwOff = () => {
        document.removeEventListener('keydown', onKey, true)
      }
      if (inPreview) {
        const s = panel.querySelector('[data-aiw-stream]')
        if (s && task.status === 'streaming') { try { s.scrollTop = s.scrollHeight } catch { /* ignore */ } }
      }
    }
