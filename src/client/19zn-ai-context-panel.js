/* ───────────────────────── 19zn：全屏工作台右栏「来源」面板 ─────────────────────────
 * 借鉴 NotebookLM：右栏只做一个简单、可折叠的来源列表。
 * 来源只收研究笔记（批注 / 文献 / 过往对话 / 写作都不在这里）：
 *   - 按所属文献或原文件折叠成组；组头复选框可在折叠时整组全选 / 取消；
 *   - 搜索支持笔记全文；「只看已选」「清空」帮助回看和快速调整；
 *   - 写作上下文由顶部控件自动带入，不计入来源。
 * 候选整理在 19zr1，行 / 分组组件与串行保存队列在 19zr，本文件只负责右栏布局与折叠 / 筛选状态。 */

    function assistantContextBadgeNodes(meta) {
      const nodes = []
      if (meta && meta.ocrNoise) {
        nodes.push(h('span', { class: 'wd-aw-qbadge is-ocr', title: tr('aiSrc.fromOCRTextMayContain') }, 'OCR'))
      }
      if (meta && meta.duplicateRef) {
        nodes.push(h('span', { class: 'wd-aw-qbadge is-dup', title: tr('aiSrc.anotherReferenceHasSameTitle') }, tr('aiSrc.possibleDuplicate')))
      }
      return nodes
    }

    /** 全屏工作台右栏：极简「来源」列表（只列研究笔记；勾选 = 助手可读，未勾选 = 不读）。 */
    function assistantStudioLedger(session) {
      const ui = S.ui.awStudio
      if (!ui.sourceExpanded || typeof ui.sourceExpanded !== 'object') ui.sourceExpanded = {}
      if (typeof ui.sourceOnlySelected !== 'boolean') ui.sourceOnlySelected = false
      if (typeof ui.sourceQuery !== 'string') ui.sourceQuery = ''
      const expanded = ui.sourceExpanded
      let query = ui.sourceQuery
      let bar = null
      let body = null
      let searchIn = null
      let countEl = null

      function toggle(items, wantOn) {
        if (!items || !items.length) return
        assistantSourceToggleItems(session, items, wantOn).catch(e => {
          toast(String(tr('aiSrc.failedSaveSources')) + ((e && e.message) || String(e)), 'err')
        })
      }

      function attachmentGroupNode() {
        const atts = Array.isArray(assistantV2State.attachments) ? assistantV2State.attachments : []
        if (!atts.length) return null
        return h('section', { class: 'wd-aw-src-group wd-aw-attach-group', dataset: { awSourceAttachGroup: '1' } },
          h('div', { class: 'wd-aw-src-ghead' },
            h('span', { class: 'wd-aw-src-gtoggle is-static' },
              h('span', { class: 'wd-aw-src-gname' }, tr('aiSrc.turnOnly')),
              h('span', { class: 'wd-aw-src-gn' }, String(atts.length))),
            h('span', { class: 'wd-aw-src-gn' }, tr('aiSrc.clearedAfterSending'))),
          h('div', { class: 'wd-aw-src-rows-wrap' },
            ...atts.map((a, i) => h('div', { class: 'wd-aw-src-row is-static', dataset: { awScopeAttach: `${a.sourceType}|${a.sourceId}|${i}` } },
              h('span', { class: 'wd-aw-ref-kind' }, tr('aiSrc.turnOnly')),
              h('span', { class: 'wd-aw-src-rowm' },
                h('span', { class: 'wd-aw-src-rowt' }, h('span', { class: 'wd-aw-src-rowtitle' }, `${a.title || '选中片段'}${a.locator ? ' · ' + a.locator : ''}`)),
                h('span', { class: 'wd-aw-src-rows' }, tr('aiSrc.chars2', { n: (String(a.excerpt || '').length) }))),
              h('button', {
                class: 'wd-aw-scope-x', type: 'button', title: tr('aiSrc.removeTurnOnlyItem'), 'aria-label': String(tr('aiSrc.remove2', { title: a.title || String(tr('aiScope.excerpt')) })),
                dataset: { awScopeAttachRemove: String(i) },
                onClick: e => { if (e && e.stopPropagation) e.stopPropagation(); assistantAttachmentRemoveAt(i) },
              }, '×')))))
      }

      function paint() {
        const s = session || null
        const qv = query.trim().toLowerCase()
        const onlySel = !!ui.sourceOnlySelected
        const info = s ? assistantSourceCount(s) : { count: 0, loc: 0, atts: 0, writing: '' }
        const selected = new Set(s ? assistantScopeSourceItems(s).map(it => 'note|' + it.id) : [])
        const curObj = s ? assistantV2CurrentObject() : null
        const linkedChapterId = curObj && curObj.kind === 'chapter' && curObj.targetId ? String(curObj.targetId) : ''
        const linkedNew = (s && linkedChapterId && typeof assistantChapterLinkedItems === 'function' ? assistantChapterLinkedItems(linkedChapterId) : [])
          .filter(it => !selected.has('note|' + String(it.id)))
        const allGroups = s ? assistantSourceBuildGroups(s) : []
        const groups = allGroups.map(g => {
          let visible = assistantSourceGroupFiltered(g, qv)
          if (onlySel) visible = visible.filter(c => selected.has(c.key))
          return { ...g, visible }
        }).filter(g => (!qv && !onlySel) || g.visible.length)
        const visibleAll = groups.flatMap(g => g.visible)
        const total = visibleAll.length
        const nSel = visibleAll.filter(c => selected.has(c.key)).length
        const allOn = !onlySel && total > 0 && nSel === total
        const allMixed = !onlySel && nSel > 0 && nSel < total
        const topLabel = qv ? String(tr('aiSrc.selectAllCurrentItems', { n: total })) : String(tr('aiSrc.selectAll'))
        const sumText = info.count
          ? String(tr('aiSrc.sourcesSelected', { n: info.count })) + (qv ? ' · ' + String(tr('aiSrc.currentItems', { n: total })) : '')
          : (info.writing ? String(tr('aiSrc.noSourcesWritingContextOnly')) : String(tr('aiSrc.noSourcesNotesNotRead')))
        if (countEl) {
          countEl.textContent = sumText
          countEl.title = sumText
          countEl.classList.toggle('is-empty', !info.count)
        }
        const acts = [
          h('button', {
            class: 'wd-aw-src-act' + (onlySel ? ' is-on' : ''), type: 'button', dataset: { awSourceOnlySelected: '1' },
            title: onlySel ? tr('aiSrc.showAllSources') : tr('aiSrc.showOnlyCheckedSources'), onClick: () => { ui.sourceOnlySelected = !onlySel; paint() },
          }, tr('aiSrc.selectedOnly')),
        ]
        if (s && linkedNew.length) {
          acts.push(h('button', {
            class: 'wd-aw-src-act', type: 'button', dataset: { awSourceBringChapter: linkedChapterId },
            title: String(tr('aiSrc.addNotesLinkedSectionSources', { n: linkedNew.length })),
            onClick: () => toggle(linkedNew, true),
          }, String(tr('aiSrc.includeSectionNotes', { n: linkedNew.length }))))
        }
        if (info.count) {
          acts.push(h('button', {
            class: 'wd-aw-src-act', type: 'button', dataset: { awSourceClear: '1' }, title: tr('aiSrc.clearSelectedSourcesRemoveFrom'),
            onClick: () => toggle(allGroups.flatMap(g => g.items), false),
          }, tr('lib.material.clear')))
        }
        bar.replaceChildren(
          h('button', {
            class: 'wd-aw-src-all' + (allOn ? ' is-on' : '') + (allMixed ? ' is-mixed' : ''), type: 'button',
            role: 'checkbox', 'aria-checked': allMixed ? 'mixed' : (allOn ? 'true' : 'false'),
            disabled: !total || onlySel, dataset: { awSourceAll: '1' }, title: onlySel ? tr('aiSrc.cannotSelectAllWhileViewing') : (allOn ? tr('aiSrc.deselectAllCurrentList') : tr('aiSrc.selectAllSourcesCurrentList')),
            onClick: () => toggle(visibleAll, !allOn),
          }, assistantSourceCheckBox(allOn, allMixed), h('span', null, topLabel)),
          h('span', { class: 'wd-aw-src-acts' }, ...acts),
        )

        const bodyNodes = []
        const pruned = s && typeof assistantScopePrunedAnnotationCount === 'function' ? assistantScopePrunedAnnotationCount(s) : 0
        if (pruned) bodyNodes.push(h('div', { class: 'wd-form-hint wd-aw-src-pruned', dataset: { awSourcePruned: '1' } }, String(tr('aiSrc.automaticallyRemovedReferenceAnnotationsAI', { n: pruned }))))
        for (const g of groups) {
          const open = !!qv || onlySel || !!expanded[g.key]
          const node = assistantSourceGroupSectionNode(g, g.visible, selected, open, () => {
            if (expanded[g.key]) delete expanded[g.key]; else expanded[g.key] = true
            paint()
          }, (items, wantOn) => toggle(items, wantOn), { emptyText: tr('aiSrc.nothingMatchesCurrentSearch') })
          if (node) bodyNodes.push(node)
        }
        const attsNode = attachmentGroupNode()
        if (attsNode) bodyNodes.push(attsNode)
        if (!bodyNodes.length) {
          const empty = qv ? tr('aiSrc.noMatchingSources')
            : onlySel ? tr('aiSrc.noSourcesSelectedYetTurn')
              : tr('aiSrc.noNotesYetImportNotes')
          bodyNodes.push(h('div', { class: 'wd-aw-src-empty is-all', dataset: { awSourceEmpty: qv ? 'all' : (s ? 'all' : 'session') } }, s ? empty : tr('aiSrc.noCurrentChatYetCreate')))
        }
        body.replaceChildren(...bodyNodes)
      }

      const srcSearchBar = paneSearchBar({
        value: query, focusKey: 'filter-aw-sources', inputClass: 'wd-aw-src-search',
        extraRowClass: 'wd-aw-src-searchrow',
        placeholder: tr('aiSrc.searchSourceTitlesBody'), ariaLabel: tr('aiSrc.searchSources'),
        dataset: { awSourceSearch: '1' },
        setValue: v => { query = String(v || ''); ui.sourceQuery = query },
        onChange: () => paint(),
      })
      searchIn = srcSearchBar.input
      bar = h('div', { class: 'wd-aw-src-bar', dataset: { awSourceBar: '1' } })
      body = h('div', { class: 'wd-aw-src-body', dataset: { awSourceBody: '1' } })
      countEl = h('span', { class: 'wd-aw-st-right-count', dataset: { awSourceSum: '1' } })
      paint()
      assistantSourceHydrateBodies((done, total) => { if (done === total || done % 4 === 0) paint() })
      return h('aside', { class: 'wd-aw-st-right', dataset: { awCol: 'right', awSourcePane: '1' }, 'aria-label': tr('awsp.sourceFallback') },
        h('div', { class: 'wd-aw-src-head', dataset: { awSourcePaneHead: '1' } },
          h('div', { class: 'wd-aw-src-top', title: tr('aiSrc.sourcesOnlyIncludeMyNotes') },
            h('span', { class: 'wd-aw-src-topt' }, tr('awsp.sourceFallback')),
            countEl),
          srcSearchBar.root),
        bar, body)
    }