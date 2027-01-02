    /* ── 文献批注列表与钻取筛选（② 大纲右栏材料池 / ③ 章节右栏共用；从 19d 拆出，同属一个逻辑模块） ── */

    /*
     * 文献批注（② 大纲右栏材料池 / ③ 章节右栏共用同一套列表与钻取；项目文献池，整本书通用）：
     *   第一层：全部文献（可筛选，拖动文献 = 引用；点击文献进入它的批注）；
     *   第二层：该文献的批注列表（拖动批注 = 结构化批注引用；也可点「引用」插入）。
     */
    function litInBoard() {
      return S.ui.mode === 'library' && S.ui.noteView === 'board'
    }
    /** ① 素材的「文献批注」类别：中栏文献列表 + 右栏批注清单（同一套行渲染，宿主动作换成定位 / 转为笔记）。 */
    function litInLibrary() {
      return S.ui.mode === 'library' && S.ui.noteView !== 'board' && S.ui.libTab === 'refs'
    }
    function litHost() {
      if (litInBoard()) return 'board'
      if (litInLibrary()) return 'library'
      return 'materials'
    }
    function litRefresh() {
      const host = litHost()
      if (host === 'board') refreshRegion('board-pool')
      else if (host === 'library') refreshRegion('lib')
      else refreshRegion('materials')
    }
    function litInsertRefToHost(ref) {
      if (!litInBoard()) { insertMaterial('ref', ref); return }
      const entry = boardPlanActiveEntry('board')
      const nodeId = entry ? entry.nodeId : orgChapterId()
      if (!nodeId) { toast(tr('lib.material.selectSectionContentsLeftFirst'), 'warn'); return }
      boardPlanApplyMaterialDrop(entry, nodeId, 'board', { kind: 'ref', id: ref.key, key: ref.key }, null)
    }
    function litInsertAnnoToHost(card) {
      if (!litInBoard()) { insertMaterial('annotation', card); return }
      const entry = boardPlanActiveEntry('board')
      const nodeId = entry ? entry.nodeId : orgChapterId()
      if (!nodeId) { toast(tr('lib.material.selectSectionContentsLeftFirst'), 'warn'); return }
      boardPlanApplyMaterialDrop(entry, nodeId, 'board', { kind: 'annotation', id: card.id }, null)
    }

    function litAnnoBookOf(ref) {
      const key = String((ref && ref.key) || '')
      if (!key) return null
      return (annotationBooks() || []).find(b => b && b.source && b.source.itemKey === key) || null
    }

    function litAnnoEntriesOf(book) {
      const entries = book && Array.isArray(book.annotations) ? book.annotations : []
      return entries.filter(e => e && e.state !== 'sourceDeleted')
    }

    function litRefMatches(r, q) {
      const toks = String(q || '').toLowerCase().split(/\s+/).filter(Boolean)
      if (!toks.length) return true
      const creators = (r.creators || []).map(c => [c.lastName, c.firstName, c.name].filter(Boolean).join(' ')).join(' ')
      const hay = [r.title, r.shortTitle, r.date, r.publication, r.publisher, r.key, creators, refTypeLabel(r.itemType)].join(' ').toLowerCase()
      return toks.every(t => hay.includes(t))
    }

    function litRefRow(r) {
      const key = String(r.key || '')
      const archived = projectIsArchived()
      const host = litHost()
      const board = host === 'board'
      const inLib = host === 'library'
      const selected = inLib && String(S.transient.matRefKey || '') === key
      const workers = (r.creators || []).map(c => c.lastName || c.name || c.firstName || '').filter(Boolean)
      const book = litAnnoBookOf(r)
      const nAnno = litAnnoEntriesOf(book).length
      const sub = [workers.slice(0, 2).join(', ') || tr('lib.material.anon'), fmtRefDate(r.date)].filter(Boolean).join(' · ')
      const badge = nAnno ? tr('lib.material.annoBadgeCount', { n: nAnno }) : tr('lib.material.noAnnotations')
      const ctx = inLib ? refContext() : null
      const rowProps = {
        class: (inLib ? 'wd-listitem ' : 'wd-mat-row wd-rp-card ') + 'wd-lit-row' + (inLib ? ' is-static' : '') + (selected ? ' active' : ''),
        dataset: { litRef: key, refKey: key },
        onClick: () => {
          if (inLib) { openLibraryAnnoRef(key); return }
          S.transient.matRefKey = key; resetLitAnnoFilters(); litRefresh()
        },
      }
      // 拖拽态（②③）给拖入提示；素材页整行可点打开批注，用 button 语义供键盘 Tab / Enter 打开，不再挂 title 提示
      if (inLib) Object.assign(rowProps, pressableProps({}))
      else if (archived) rowProps.title = tr('home.archivedToast')
      else rowProps.title = board ? tr('lib.material.dragIntoPlanInsertCitation') : tr('lib.material.dragIntoBodyInsertCitation')
      if (!inLib && !archived) rowProps.onDragstart = e => startMaterialDrag(e, 'ref', r)
      if (!inLib) rowProps.draggable = archived ? null : 'true'
      const row = h('div', rowProps,
        !inLib && !archived ? h('span', { class: 'wd-drag-handle', 'aria-hidden': 'true' }, ic('grip', 14)) : null,
        h('div', { class: 'wd-rp-main' },
          h('div', { class: 't' }, paneSearchMarkChildren(r.title || r.key || tr('lib.material.untitledReference'), S.transient.matRefQuery)),
          h('div', { class: 's' },
          h('span', { class: 'wd-lit-sub' }, paneSearchMarkChildren(sub, S.transient.matRefQuery)),
          h('span', { class: 'wd-badge' + (nAnno ? ' wd-badge-accent' : '') }, badge),
          inLib && r.itemType ? h('span', { class: 'wd-badge', title: r.itemType || '' }, refTypeLabel(r.itemType)) : null,
          inLib && ctx && ctx.cited.has(key) ? h('span', { class: 'wd-badge wd-badge-ok', title: tr('lib.material.selectedSectionSBodyAlready') }, tr('lib.material.cited2')) : null,
          inLib && ctx && ctx.chapterKeys.has(key) ? h('span', { class: 'wd-badge wd-badge-accent', title: tr('lib.material.addedSelectedSectionsCitableScope') }, tr('lib.material.citableSection')) : null,
          r.status === 'leftProject' ? h('span', { class: 'wd-badge wd-badge-warn', title: tr('lib.material.stillZoteroLibraryJustNot') }, tr('lib.material.leftProjectCollection')) : null,
          r.status === 'missing' ? h('span', { class: 'wd-badge wd-badge-err', title: tr('lib.material.noLongerFoundZoteroRecord') }, tr('lib.material.noLongerZotero')) : null,
          r.attachmentChangedAt ? h('span', { class: 'wd-badge wd-badge-warn', title: ({ replaced: tr('lib.material.pdfAttachmentReplacedOldAnnotations'), removed: tr('lib.material.attachmentWasRemovedOldAnnotations'), modified: tr('lib.material.attachmentSizeTypeChangedPages'), added: tr('lib.material.attachmentAddedImportedAnnotationsScreenshots') })[r.attachmentChangeKind] || tr('lib.material.attachmentChangedVerifyAttachmentAnnotation') }, r.attachmentChangeKind === 'modified' ? tr('lib.material.attachmentMayHaveChanged') : tr('lib.material.attachmentChanged')) : null,
          ),
        ),
        inLib ? null : h('div', { class: 'wd-lit-acts', onClick: e => e.stopPropagation() },
          h('button', {
            class: 'wd-iconbtn wd-rp-iconbtn', type: 'button', disabled: archived,
            title: archived ? tr('home.archivedToast') : (board ? tr('lib.material.insertCitationCursorPlanDrag') : tr('lib.material.insertCitationCursorBodyDrag')),
            'aria-label': tr('lib.material.insertCitation'),
            onClick: e => { e.stopPropagation(); if (!archived) litInsertRefToHost(r) },
          }, ic('link', 13)),
        ),
      )
      return h('div', { class: 'wd-lit-item', dataset: { litRef: key } }, row)
    }

    /** 批注页码：Zotero 偶尔返回 '-' / '?' 这类未知页码占位，统一当作没有页码，避免出现「p.-」和「跳到第 - 页」。 */
    function annoPageTextOf(entry) {
      const raw = entry && entry.page != null ? String(entry.page).trim() : ''
      return /^[-–—?？]+$/.test(raw) ? '' : raw
    }

    /** ① 素材的批注行：不拖不引用，动作是「转为笔记」+「在 Zotero 中定位」；可多选供合并为阅读小结。 */
    function litLibraryAnnoRow(ref, entry, card) {
      return litAnnoCardNode(ref, entry, card, 'library')
    }

    /** ②③ 的批注行：「引用」插入规划稿 / 正文 +「在 Zotero 中定位」；卡片视觉与 ① 共用同一模板。 */
    function litAnnoRow(ref, entry, card) {
      return litAnnoCardNode(ref, entry, card, litHost() === 'library' ? 'library' : 'cite')
    }

    /* —— 文献批注第二层：批注筛选（仅本次会话 transient，切文献 / 返回列表 / 切类型时重置） —— */

    function litAnnoMatches(entry, q, color, type) {
      if (!entry) return false
      if (color && String(entry.color || '') !== (color === 'none' ? '' : color)) return false
      if (type && String(entry.type || 'highlight').toLowerCase() !== type) return false
      const toks = String(q || '').toLowerCase().split(/\s+/).filter(Boolean)
      if (!toks.length) return true
      const typeLabel = annoTypeLabelOf(String(entry.type || 'highlight').toLowerCase())
      const hay = [entry.quote, entry.comment, annoPageTextOf(entry), typeLabel].filter(Boolean).join(' ').toLowerCase()
      return toks.every(t => hay.includes(t))
    }

    function litFilteredAnnos(entries) {
      const q = String(S.transient.matAnnoQuery || '')
      const color = String(S.transient.matAnnoColor || '')
      const type = String(S.transient.matAnnoType || '')
      return (entries || []).filter(e => litAnnoMatches(e, q, color, type))
    }

    function litAnnoFilterActive() {
      return !!(String(S.transient.matAnnoQuery || '').trim() || S.transient.matAnnoColor || S.transient.matAnnoType)
    }

    function resetLitAnnoFilters() {
      S.transient.matAnnoQuery = ''
      S.transient.matAnnoColor = ''
      S.transient.matAnnoType = ''
      S.transient.matAnnoSort = ''
    }

    /** 批注筛选 / 排序生效项数（颜色 + 类型 + 排序；搜索词不算）。 */
    function litAnnoFilterCount() {
      return (S.transient.matAnnoColor ? 1 : 0) + (S.transient.matAnnoType ? 1 : 0) + (String(S.transient.matAnnoSort || '') ? 1 : 0)
    }

    /** 批注列表第二层按筛选结果 + 排序（'' 文档顺序 | page 页码升序）产出可见行。 */
    function litAnnoFilteredRows(rows) {
      const filtered = (rows || []).filter(x => litAnnoMatches(x.entry, S.transient.matAnnoQuery, S.transient.matAnnoColor, S.transient.matAnnoType))
      if (String(S.transient.matAnnoSort || '') !== 'page') return filtered
      const pageNo = e => {
        const n = parseFloat(annoPageTextOf(e))
        return Number.isFinite(n) ? n : Number.MAX_SAFE_INTEGER
      }
      return filtered.slice().sort((a, b) => pageNo(a.entry) - pageNo(b.entry))
    }

    /** 批注第二层「筛选排序」弹窗（颜色 + 类型 + 文档顺序 / 页码）。 */
    function renderLitAnnoFilterPop(box, refresh, foot, entries, repaint) {
      const q = String(S.transient.matAnnoQuery || '')
      const base = (entries || []).filter(e => litAnnoMatches(e, q, '', ''))
      const colors = [...new Set(base.map(e => String(e.color || 'none')))]
      const types = [...new Set(base.map(e => String(e.type || 'highlight').toLowerCase()))]
      const curColor = String(S.transient.matAnnoColor || '')
      const curType = String(S.transient.matAnnoType || '')
      const pick = (key, val) => { S.transient[key] = val; repaint(); refresh() }
      if (colors.length >= 2 || curColor) {
        const counts = new Map()
        for (const e of base) { const c = String(e.color || 'none'); counts.set(c, (counts.get(c) || 0) + 1) }
        const colorChip = val => {
          const on = curColor === val
          const label = val === '' ? tr('lib.material.allColors') : val === 'none' ? tr('lib.noteColor.none') : colorLabel(val)
          return paneFilterChip({
            swatch: val === '' || val === 'none' ? null : val,
            label, count: val === '' ? base.length : (counts.get(val) || 0), on,
            dataset: { litAnnoColor: val },
            title: val === '' ? tr('lib.material.showAnnotationsAllColors') : tr('lib.material.showOnlyAnnotations', { label }),
            onClick: () => pick('matAnnoColor', curColor === val ? '' : val),
          })
        }
        box.appendChild(paneFilterSec(tr('lib.zotero.changeColor'), [colorChip(''), ...colors.map(c => colorChip(c))]))
      }
      if (types.length >= 2 || curType) {
        const counts = new Map()
        for (const e of base) { const t = String(e.type || 'highlight').toLowerCase(); counts.set(t, (counts.get(t) || 0) + 1) }
        box.appendChild(paneFilterSec(tr('lib.refField.itemType'), [
          paneFilterChip({ label: tr('lib.material.allTypes'), count: base.length, on: !curType, dataset: { litAnnoType: 'all' }, onClick: () => { if (curType) pick('matAnnoType', '') } }),
          ...types.map(t => paneFilterChip({
            label: annoTypeLabelOf(t), count: counts.get(t) || 0, on: curType === t,
            dataset: { litAnnoType: t },
            onClick: () => pick('matAnnoType', curType === t ? '' : t),
          })),
        ]))
      }
      const curSort = String(S.transient.matAnnoSort || '')
      box.appendChild(paneFilterSec(tr('lib.material.sort'), [
        ['', tr('lib.material.documentOrder')], ['page', tr('lib.zotero.changePage')],
      ].map(([val, label]) => paneFilterChip({
        label, on: curSort === val, dataset: { litAnnoSort: val || 'default' },
        onClick: () => { if (curSort === val) return; pick('matAnnoSort', val) },
      }))))
      const activeN = litAnnoFilterCount()
      paneFilterFoot(foot, {
        text: activeN ? tr('lib.material.selected', { n: activeN }) : tr('lib.material.filterAnnotationsColorTypeSort'),
        resetDisabled: !activeN, resetDataset: { litAnnoFilterClear: '1' },
        resetTitle: tr('lib.material.resetColorsTypesDocumentOrder'),
        onReset: () => { S.transient.matAnnoColor = ''; S.transient.matAnnoType = ''; S.transient.matAnnoSort = ''; repaint(); refresh() },
      })
    }

    function buildLitAnnotationsBody(ref) {
      const host = litHost()
      const inLib = host === 'library'
      const archived = projectIsArchived()
      const book = litAnnoBookOf(ref)
      const entries = litAnnoEntriesOf(book)
      const allEntries = book && Array.isArray(book.annotations) ? book.annotations : []
      const listed = inLib ? allEntries : entries
      const rows = listed.map(e => ({ entry: e, card: annoCardOf(book, e) })).filter(x => x.card)
      const st = book ? annoBookStats(book) : { total: 0, active: 0, fresh: 0, deleted: 0, syncedAt: '' }
      const workers = (ref.creators || []).map(c => c.lastName || c.name || c.firstName || '').filter(Boolean)
      // 计数口径与列表行徽标一致：只数「未删除」的批注；① 里另列出的 Zotero 已删除条目走「清理已删除（N）」按钮，
      // 这里用 title 说明，避免列表比数字多时看不出原因。
      const countTextEl = h('span', {
        class: 'wd-faint wd-lit-anno-count',
        dataset: { litAnnoCount: '1' },
        title: (inLib && st.deleted ? (tr('lib.material.moreDeletedAnnosTip', { n: st.deleted })) : null),
      }, (entries.length ? (tr('lib.material.annotations3', { v: (entries.length) })) : (tr('lib.material.noAnnotationsYet'))))
      const headKids = []
      if (!inLib) {
        headKids.push(h('button', {
          class: 'wd-btn wd-btn-sm wd-lit-back', type: 'button', title: tr('lib.material.backAllReferences'), 'aria-label': tr('lib.material.backAllReferences'),
          onClick: () => { S.transient.matRefKey = ''; resetLitAnnoFilters(); litRefresh() },
        }, ic('left', 12), tr('lib.material.allReferences')))
      }
      headKids.push(
        h('div', { class: 'wd-lit-anno-title' }, ref.title || ref.key),
        h('div', { class: 'wd-lit-anno-meta' }, [workers.slice(0, 3).join(', ') || tr('lib.material.anon'), fmtRefDate(ref.date)].filter(Boolean).join(' · ')),
        h('div', { class: 'wd-lit-anno-actions' },
          countTextEl,
          h('span', { class: 'grow' }),
          h('div', { class: 'wd-lit-anno-btns' },
            h('button', { class: 'wd-btn wd-btn-sm', type: 'button', title: tr('lib.material.viewReferenceDetailsMetadataAbstract'), onClick: () => openDetailDrawer('ref', ref.key) }, ic('eye', 12), tr('lib.ref.referenceDetails')),
            h('button', { class: 'wd-btn wd-btn-sm', type: 'button', title: tr('lib.material.openThisReferenceZoteroReader'), onClick: () => openExternal('ref', ref.key) }, ic('external', 12), 'Zotero'),
          ),
        ),
      )
      const fixedKids = [h('div', { class: 'wd-lit-anno-head', dataset: { litRef: String(ref.key || '') } }, ...headKids)]
      const scrollEl = h('div', {
        class: 'wd-lit-anno-scroll wd-scroll', dataset: { litAnnoScroll: '1' },
        'data-scroll-key': litPaneScrollKeyOf(host, String(ref.key || '')),
      })

      const selectMode = inLib && !!S.transient.annoSelectMode
      const sel = inLib ? annoSelSet() : null
      if (inLib) {
        const syncBtn = h('button', {
          class: 'wd-btn wd-btn-sm wd-anno-sync-btn', type: 'button', disabled: archived, dataset: { litAnnoSync: '1' },
          title: archived ? tr('home.archivedToast') : (book ? tr('lib.material.checkAnnotationDifferencesThisReference') : tr('lib.material.readThisReferenceSAnnotations')),
          onClick: () => {
            if (archived) return
            if (book) void syncAnnotationBookNow(book)
            else openAnnotationSyncModal({ itemKeys: [String(ref.key || '')], emptyHint: tr('lib.material.thisReferenceHasNoAnnotations2') })
          },
        }, ic('refresh', 12), book ? tr('lib.material.syncAnnotations') : tr('lib.material.readAnnotations'))
        const tools = []
        if (entries.length >= 2 && !archived) {
          tools.push(h('button', {
            class: 'wd-btn wd-btn-sm' + (selectMode ? ' is-on' : ''), type: 'button', dataset: { litAnnoSelectToggle: '1' },
            title: selectMode ? tr('lib.material.exitMultiSelect') : tr('lib.material.selectMultipleAnnotationsMergeThem'),
            onClick: () => {
              S.transient.annoSelectMode = !S.transient.annoSelectMode
              if (!S.transient.annoSelectMode && sel && sel.clear) sel.clear()
              litRefresh()
            },
          }, ic('select', 12), selectMode ? tr('lib.material.exitSelection') : tr('lib.material.selectItems')))
        }
        tools.push(syncBtn)
        if (book && st.deleted) {
          tools.push(h('button', {
            class: 'wd-btn wd-btn-sm', type: 'button', dataset: { litAnnoCleanup: '1' },
            title: (tr('lib.material.removeDeletedFromRefTip', { n: st.deleted })),
            onClick: () => { void cleanupAnnotationBook(book) },
          }, ic('trash', 12), (tr('lib.material.cleanDeletedCount', { n: st.deleted }))))
        }
        fixedKids.push(h('div', { class: 'wd-annolib-tools' }, ...tools))
        if (selectMode) {
          fixedKids.push(h('div', { class: 'wd-anno-selbar wd-annolib-selbar' },
            h('span', { class: 'wd-anno-selcount' }, (tr('lib.material.selected2', { size: (sel.size) }))),
            h('span', { class: 'grow' }),
            h('button', {
              class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', disabled: sel.size < 2, dataset: { litAnnoSummary: '1' },
              title: tr('lib.material.mergeCheckedAnnotationsIntoOne'),
              onClick: () => runAnnoReadingSummary(),
            }, ic('sparkles', 12), tr('lib.material.mergeSummary')),
          ))
        }
      }

      if (!rows.length) {
        appendChildren(scrollEl, [emptyState({
          compact: true, icon: 'comment', title: tr('lib.material.thisReferenceHasNoAnnotations'),
          hint: inLib
            ? (book ? tr('lib.material.thisReferenceSAnnotationList') : tr('lib.material.clickReadAnnotationsAboveRead'))
            : (book ? tr('lib.material.youCanSyncThisReference') : tr('lib.material.noReferenceAnnotationsGeneratedYet')),
        })])
        return litPaneView(fixedKids, scrollEl)
      }

      // 固定头部：搜索框 + 右侧「筛选排序」按钮（颜色 / 类型 / 文档顺序或页码）；输入与点选只局部重绘列表，不重建输入框
      const listHost = h('div', { class: 'wd-lit-anno-list-host' })
      const filterBtn = paneFilterButton({
        dataset: { litAnnoFilterBtn: '1' },
        onClick: () => openLibFilterPop(filterBtn.btn, (box, refresh, foot) => renderLitAnnoFilterPop(box, refresh, foot, entries, paintList), { title: tr('lib.material.filterSort'), ariaLabel: tr('lib.material.filterSort') }),
      })
      const bar = paneSearchBar({
        value: S.transient.matAnnoQuery || '', focusKey: 'filter-lit-annos', inputClass: 'wd-lit-anno-q',
        placeholder: tr('lib.material.searchQuotesAnnotationsPages'), ariaLabel: tr('lib.material.searchAnnotationsThisReference'),
        setValue: v => { S.transient.matAnnoQuery = v }, onChange: () => paintList(),
        trailing: [filterBtn.btn],
      })
      const paintList = () => {
        const filteredRows = litAnnoFilteredRows(rows)
        const shown = filteredRows.length
        // 分子与分母同口径（都只数未删除的批注）：① 的列表里还会列出「Zotero 已删除」的条目，
        // 若分子含它们、分母不含，筛选后会算出「3 / 1」这种大于满格的比值。
        const validShown = filteredRows.filter(x => !(x.entry && x.entry.state === 'sourceDeleted')).length
        countTextEl.textContent = (litAnnoFilterActive() ? (tr('lib.material.filteredAnnoRatio', { shown: validShown, total: entries.length })) : (tr('lib.material.annotations3', { v: (entries.length) })))
        listHost.innerHTML = ''
        if (filteredRows.length) {
          const qText = String(S.transient.matAnnoQuery || '').trim()
          const rowNodes = filteredRows.map(x => {
            const node = litAnnoRow(ref, x.entry, x.card)
            if (qText && node && typeof node.querySelector === 'function') {
              const qEl = node.querySelector('.wd-lit-anno-quote')
              const cEl = node.querySelector('.wd-lit-anno-comment')
              if (qEl) paneSearchFillPreview(qEl, qEl.textContent, qText, { minVisible: 20, windowLen: 84 })
              if (cEl) paneSearchFillPreview(cEl, cEl.textContent, qText, { minVisible: 20, windowLen: 84 })
            }
            return node
          })
          appendChildren(listHost, [h('div', { class: 'wd-lit-anno-list' }, rowNodes)])
        } else {
          appendChildren(listHost, [h('div', { class: 'wd-lit-anno-noresult' },
            emptyState({ compact: true, icon: 'search', title: tr('lib.material.noAnnotationsMatchCurrentFilter') }),
            h('div', { class: 'wd-lit-anno-clearrow' }, h('button', {
              class: 'wd-linkbtn', type: 'button', dataset: { litAnnoReset: '1' },
              onClick: () => { clearFilters() },
            }, tr('lib.material.clearFilters'))),
          )])
        }
        filterBtn.setActive(litAnnoFilterCount())
        if (litInBoard()) boardLitUpdateCount(shown, entries.length)
      }
      const clearFilters = () => {
        resetLitAnnoFilters()
        bar.clear(false)
      }
      fixedKids.push(h('div', { class: 'wd-lit-tools wd-lit-search-tools' }, bar.root))
      appendChildren(scrollEl, [listHost])
      paintList()
      if (String(S.transient.annoAnchor || '')) {
        setTimeout(() => {
          try {
            const el = rootEl && rootEl.querySelector ? rootEl.querySelector(`[data-lit-anno="${String(S.transient.annoAnchor || '')}"]`) : null
            if (el && el.scrollIntoView) el.scrollIntoView({ block: 'center' })
          } catch { /* ignore */ }
        }, 30)
      }
      return litPaneView(fixedKids, scrollEl)
    }

    function litRefTypeOf(r) {
      return r && r.itemType ? String(r.itemType) : ''
    }

    function litRefFilterCount() {
      return (S.transient.matRefType ? 1 : 0) + (String(S.transient.matRefSort || '') ? 1 : 0)
    }

    /** 文献列表（第一层）：搜索 + 类型筛选 + 排序（默认顺序 / 标题 / 年份 / 批注数）。 */
    function litRefFilteredRefs(refs) {
      const q = String(S.transient.matRefQuery || '')
      const type = String(S.transient.matRefType || '')
      const list = (refs || []).filter(r => r && litRefMatches(r, q) && (!type || litRefTypeOf(r) === type))
      const sort = String(S.transient.matRefSort || '')
      if (sort === 'title') list.sort((a, b) => String(a.title || a.key || '').localeCompare(String(b.title || b.key || ''), 'zh-Hans-CN'))
      else if (sort === 'year') list.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || String(a.title || '').localeCompare(String(b.title || ''), 'zh-Hans-CN'))
      else if (sort === 'annos') list.sort((a, b) => litAnnoEntriesOf(litAnnoBookOf(b)).length - litAnnoEntriesOf(litAnnoBookOf(a)).length)
      return list
    }

    /** 文献列表（第一层）「筛选排序」弹窗：类型 + 排序（沿用 `.wd-filter-pop`）。 */
    function renderLitRefFilterPop(box, refresh, foot, repaint) {
      const all = S.data.refs || []
      const q = String(S.transient.matRefQuery || '')
      const base = all.filter(r => r && litRefMatches(r, q))
      const curType = String(S.transient.matRefType || '')
      const typeCounts = new Map()
      for (const r of base) { const t = litRefTypeOf(r); if (t) typeCounts.set(t, (typeCounts.get(t) || 0) + 1) }
      const types = [...typeCounts.keys()].sort((a, b) => (typeCounts.get(b) || 0) - (typeCounts.get(a) || 0) || a.localeCompare(b))
      if (types.length >= 2 || curType) {
        box.appendChild(paneFilterSec(tr('lib.refField.itemType'), [
          paneFilterChip({ label: tr('lib.material.all'), count: base.length, on: !curType, dataset: { litRefType: 'all' }, onClick: () => { if (curType) { S.transient.matRefType = ''; repaint(); refresh() } } }),
          ...types.map(t => paneFilterChip({
            label: refTypeLabel(t), count: typeCounts.get(t) || 0, on: curType === t, dataset: { litRefType: t },
            onClick: () => { const next = curType === t ? '' : t; if (next === curType) return; S.transient.matRefType = next; repaint(); refresh() },
          })),
        ]))
      }
      const curSort = String(S.transient.matRefSort || '')
      box.appendChild(paneFilterSec(tr('lib.material.sort'), [
        ['', tr('lib.material.defaultOrder')], ['title', tr('lib.zotero.changeTitle')], ['year', tr('lib.refField.date')], ['annos', tr('lib.material.annotations2')],
      ].map(([val, label]) => paneFilterChip({
        label, on: curSort === val, dataset: { litRefSort: val || 'default' },
        onClick: () => { if (curSort === val) return; S.transient.matRefSort = val; repaint(); refresh() },
      }))))
      const activeN = litRefFilterCount()
      paneFilterFoot(foot, {
        text: activeN ? tr('lib.material.selected', { n: activeN }) : tr('lib.material.filterReferencesTypeSort'),
        resetDisabled: !activeN, resetDataset: { litRefFilterClear: '1' },
        resetTitle: tr('lib.material.resetDefaultOrderAllTypes'),
        onReset: () => { S.transient.matRefType = ''; S.transient.matRefSort = ''; repaint(); refresh() },
      })
    }

    function buildLiteratureTabBody() {
      const refs = S.data.refs || []
      const key = String(S.transient.matRefKey || '')
      const ref = key ? refs.find(r => r && String(r.key) === key) : null
      if (ref) return buildLitAnnotationsBody(ref)
      if (!refs.length) {
        const scrollEl = h('div', {
          class: 'wd-lit-anno-scroll wd-scroll', 'data-scroll-key': litPaneScrollKeyOf(litHost(), ''),
        }, emptyState({
          icon: 'book', title: tr('lib.material.noReferencesLibraryYet'),
          hint: tr('lib.material.afterSyncingZoteroCollectionImporting'),
          action: h('button', { class: 'wd-btn wd-btn-sm', type: 'button', onClick: () => openMaterialRefsView() }, tr('lib.material.goAnnotations')),
        }))
        return litPaneView([], scrollEl)
      }
      const listHost = h('div', {
        class: 'wd-lit-results wd-scroll', 'data-scroll-key': litPaneScrollKeyOf(litHost(), ''),
      })
      const filterBtn = paneFilterButton({
        dataset: { litRefFilterBtn: '1' },
        onClick: () => openLibFilterPop(filterBtn.btn, (box, refresh, foot) => renderLitRefFilterPop(box, refresh, foot, paint), { title: tr('lib.material.filterSort'), ariaLabel: tr('lib.material.filterSort') }),
      })
      const paint = () => {
        const cur = S.data.refs || []
        const q = String(S.transient.matRefQuery || '')
        const list = litRefFilteredRefs(cur)
        listHost.innerHTML = ''
        appendChildren(listHost, list.length
          ? [h('div', { class: 'wd-lit-list' }, list.map(r => litRefRow(r)))]
          : [q.trim() ? paneSearchEmptyBlock(tr('lib.material.references'), q, () => bar.clear()) : emptyState({ compact: true, icon: 'search', title: tr('lib.material.noMatchingReferences2') })])
        filterBtn.setActive(litRefFilterCount())
        if (litInBoard()) { try { boardLitUpdateCount(list.length, cur.length) } catch { /* ignore */ } }
      }
      const bar = paneSearchBar({
        value: S.transient.matRefQuery || '', focusKey: 'filter-lit-refs',
        placeholder: tr('lib.material.searchTitleAuthorYear'), ariaLabel: tr('lib.material.searchReferences'),
        setValue: v => { S.transient.matRefQuery = v }, onChange: () => paint(),
        trailing: [filterBtn.btn],
      })
      paint()
      return litPaneView([h('div', { class: 'wd-lit-tools wd-lit-search-tools' }, bar.root)], listHost)
    }
