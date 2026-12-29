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
        nodes.push(h('span', { class: 'wd-aw-qbadge is-ocr', title: '来自 OCR 文本，可能有识别错误；引用时会保留原文并提醒核对' }, 'OCR'))
      }
      if (meta && meta.duplicateRef) {
        nodes.push(h('span', { class: 'wd-aw-qbadge is-dup', title: '有另一条文献标题相同；已用年份 / 作者 / 摘要首句区分，不自动合并' }, '疑似重复'))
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
          toast(String(tr('保存来源失败：')) + ((e && e.message) || String(e)), 'err')
        })
      }

      function attachmentGroupNode() {
        const atts = Array.isArray(assistantV2State.attachments) ? assistantV2State.attachments : []
        if (!atts.length) return null
        return h('section', { class: 'wd-aw-src-group wd-aw-attach-group', dataset: { awSourceAttachGroup: '1' } },
          h('div', { class: 'wd-aw-src-ghead' },
            h('span', { class: 'wd-aw-src-gtoggle is-static' },
              h('span', { class: 'wd-aw-src-gname' }, '仅这一轮'),
              h('span', { class: 'wd-aw-src-gn' }, String(atts.length))),
            h('span', { class: 'wd-aw-src-gn' }, '发送后清空')),
          h('div', { class: 'wd-aw-src-rows-wrap' },
            ...atts.map((a, i) => h('div', { class: 'wd-aw-src-row is-static', dataset: { awScopeAttach: `${a.sourceType}|${a.sourceId}|${i}` } },
              h('span', { class: 'wd-aw-ref-kind' }, '仅这一轮'),
              h('span', { class: 'wd-aw-src-rowm' },
                h('span', { class: 'wd-aw-src-rowt' }, h('span', { class: 'wd-aw-src-rowtitle' }, `${a.title || '选中片段'}${a.locator ? ' · ' + a.locator : ''}`)),
                h('span', { class: 'wd-aw-src-rows' }, `${String(a.excerpt || '').length} 字`)),
              h('button', {
                class: 'wd-aw-scope-x', type: 'button', title: '移除这条仅这一轮的素材', 'aria-label': String(tr('移除：{title}', { title: a.title || String(tr('片段')) })),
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
        const topLabel = qv ? String(tr('全选当前 {n} 条', { n: total })) : String(tr('全选'))
        const sumText = info.count
          ? String(tr('已选 {n} 个来源', { n: info.count })) + (qv ? ' · ' + String(tr('当前 {n} 条', { n: total })) : '')
          : (info.writing ? String(tr('未选来源 · 只读写作上下文')) : String(tr('未选来源 · 不读笔记')))
        if (countEl) {
          countEl.textContent = sumText
          countEl.title = sumText
          countEl.classList.toggle('is-empty', !info.count)
        }
        const acts = [
          h('button', {
            class: 'wd-aw-src-act' + (onlySel ? ' is-on' : ''), type: 'button', dataset: { awSourceOnlySelected: '1' },
            title: onlySel ? '显示全部来源' : '只看已经勾选的来源', onClick: () => { ui.sourceOnlySelected = !onlySel; paint() },
          }, '只看已选'),
        ]
        if (s && linkedNew.length) {
          acts.push(h('button', {
            class: 'wd-aw-src-act', type: 'button', dataset: { awSourceBringChapter: linkedChapterId },
            title: String(tr('把本节挂接的 {n} 条我的笔记加入来源（正文与规划仍由写作上下文自动带入）', { n: linkedNew.length })),
            onClick: () => toggle(linkedNew, true),
          }, String(tr('带入本节笔记（{n}）', { n: linkedNew.length }))))
        }
        if (info.count) {
          acts.push(h('button', {
            class: 'wd-aw-src-act', type: 'button', dataset: { awSourceClear: '1' }, title: '清空已选来源（只移出来源，不删笔记）',
            onClick: () => toggle(allGroups.flatMap(g => g.items), false),
          }, '清空'))
        }
        bar.replaceChildren(
          h('button', {
            class: 'wd-aw-src-all' + (allOn ? ' is-on' : '') + (allMixed ? ' is-mixed' : ''), type: 'button',
            role: 'checkbox', 'aria-checked': allMixed ? 'mixed' : (allOn ? 'true' : 'false'),
            disabled: !total || onlySel, dataset: { awSourceAll: '1' }, title: onlySel ? '只看已选时不能全选' : (allOn ? '取消全选当前列表' : '全选当前列表中的来源'),
            onClick: () => toggle(visibleAll, !allOn),
          }, assistantSourceCheckBox(allOn, allMixed), h('span', null, topLabel)),
          h('span', { class: 'wd-aw-src-acts' }, ...acts),
        )

        const bodyNodes = []
        const pruned = s && typeof assistantScopePrunedAnnotationCount === 'function' ? assistantScopePrunedAnnotationCount(s) : 0
        if (pruned) bodyNodes.push(h('div', { class: 'wd-form-hint wd-aw-src-pruned', dataset: { awSourcePruned: '1' } }, String(tr('已自动移除 {n} 条文献批注：AI 来源只收「我的笔记」。', { n: pruned }))))
        for (const g of groups) {
          const open = !!qv || onlySel || !!expanded[g.key]
          const node = assistantSourceGroupSectionNode(g, g.visible, selected, open, () => {
            if (expanded[g.key]) delete expanded[g.key]; else expanded[g.key] = true
            paint()
          }, (items, wantOn) => toggle(items, wantOn), { emptyText: '当前搜索下没有匹配' })
          if (node) bodyNodes.push(node)
        }
        const attsNode = attachmentGroupNode()
        if (attsNode) bodyNodes.push(attsNode)
        if (!bodyNodes.length) {
          const empty = qv ? '没有匹配的来源'
            : onlySel ? '还没有选择来源，取消「只看已选」查看全部'
              : '还没有笔记：先从 Zotero 或本地文件导入笔记。'
          bodyNodes.push(h('div', { class: 'wd-aw-src-empty is-all', dataset: { awSourceEmpty: qv ? 'all' : (s ? 'all' : 'session') } }, s ? empty : '还没有当前对话：新建或选择一个对话，再在这里勾选来源。'))
        }
        body.replaceChildren(...bodyNodes)
        try { applyI18nDom(countEl); applyI18nDom(bar); applyI18nDom(body) } catch { /* ignore */ }
      }

      const srcSearchBar = paneSearchBar({
        value: query, focusKey: 'filter-aw-sources', inputClass: 'wd-aw-src-search',
        extraRowClass: 'wd-aw-src-searchrow',
        placeholder: '搜索来源标题 / 正文…', ariaLabel: '搜索来源',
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
      return h('aside', { class: 'wd-aw-st-right', dataset: { awCol: 'right', awSourcePane: '1' }, 'aria-label': '来源' },
        h('div', { class: 'wd-aw-src-head', dataset: { awSourcePaneHead: '1' } },
          h('div', { class: 'wd-aw-src-top', title: '来源只收我的笔记；写作上下文自动带入，不算来源' },
            h('span', { class: 'wd-aw-src-topt' }, '来源'),
            countEl),
          srcSearchBar.root),
        bar, body)
    }