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
      if (!nodeId) { toast('请先在左侧目录选择一个章节', 'warn'); return }
      boardPlanApplyMaterialDrop(entry, nodeId, 'board', { kind: 'ref', id: ref.key, key: ref.key }, null)
    }
    function litInsertAnnoToHost(card) {
      if (!litInBoard()) { insertMaterial('annotation', card); return }
      const entry = boardPlanActiveEntry('board')
      const nodeId = entry ? entry.nodeId : orgChapterId()
      if (!nodeId) { toast('请先在左侧目录选择一个章节', 'warn'); return }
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
      const sub = [workers.slice(0, 2).join(', ') || '佚名', fmtRefDate(r.date)].filter(Boolean).join(' · ')
      const badge = nAnno ? `${nAnno} 条批注` : '无批注'
      const ctx = inLib ? refContext() : null
      const rowProps = {
        class: (inLib ? 'wd-listitem ' : 'wd-mat-row wd-rp-card ') + 'wd-lit-row' + (inLib ? ' is-static' : '') + (selected ? ' active' : ''),
        dataset: { litRef: key, refKey: key },
        title: archived ? '项目已归档，当前为只读'
          : inLib ? '点击在右栏查看这篇文献的批注'
            : (board ? '拖动到规划稿插入引用；点击查看这篇文献的批注' : '拖动到正文插入夹注引用；点击查看这篇文献的批注'),
        onClick: () => {
          if (inLib) { openLibraryAnnoRef(key); return }
          S.transient.matRefKey = key; resetLitAnnoFilters(); litRefresh()
        },
      }
      if (!inLib && !archived) rowProps.onDragstart = e => startMaterialDrag(e, 'ref', r)
      if (!inLib) rowProps.draggable = archived ? null : 'true'
      const row = h('div', rowProps,
        !inLib && !archived ? h('span', { class: 'wd-drag-handle', 'aria-hidden': 'true' }, ic('grip', 14)) : null,
        h('div', { class: 'wd-rp-main' },
          h('div', { class: 't' }, paneSearchMarkChildren(r.title || r.key || '未命名文献', S.transient.matRefQuery)),
          h('div', { class: 's' },
          h('span', { class: 'wd-lit-sub' }, paneSearchMarkChildren(sub, S.transient.matRefQuery)),
          h('span', { class: 'wd-badge' + (nAnno ? ' wd-badge-accent' : '') }, badge),
          inLib && r.itemType ? h('span', { class: 'wd-badge', title: r.itemType || '' }, refTypeLabel(r.itemType)) : null,
          inLib && ctx && ctx.cited.has(key) ? h('span', { class: 'wd-badge wd-badge-ok', title: '所选章节正文已引用这条文献' }, '已引用') : null,
          inLib && ctx && ctx.chapterKeys.has(key) ? h('span', { class: 'wd-badge wd-badge-accent', title: '已加入所选章节的可引范围' }, '章节可引') : null,
          r.status === 'leftProject' ? h('span', { class: 'wd-badge wd-badge-warn', title: '仍在 Zotero 文献库，只是不在本项目集合中；移回后同步恢复' }, '已移出项目集合') : null,
          r.status === 'missing' ? h('span', { class: 'wd-badge wd-badge-err', title: 'Zotero 里已查不到；记录与引用保留，恢复条目后同步恢复' }, '已不在 Zotero') : null,
          r.attachmentChangedAt ? h('span', { class: 'wd-badge wd-badge-warn', title: ({ replaced: 'PDF 附件已更换：旧批注的打开链接会改为打开文献条目，不再跳旧 PDF', removed: '有附件被移除：旧批注的打开链接可能改为打开文献条目，请核对', modified: '附件大小或类型有变，可能已重新识别或增删页：已导入的批注页码可能偏移，请核对', added: '新增了附件；已导入的批注与截图不受影响' })[r.attachmentChangeKind] || '附件有变化，请核对附件与批注位置' }, r.attachmentChangeKind === 'modified' ? '附件可能有变' : '附件已变更') : null,
          ),
        ),
        inLib ? null : h('div', { class: 'wd-lit-acts', onClick: e => e.stopPropagation() },
          h('button', {
            class: 'wd-iconbtn wd-rp-iconbtn', type: 'button', disabled: archived,
            title: archived ? '项目已归档，当前为只读' : (board ? '在规划稿光标处插入引用（也可以拖进规划稿）' : '在正文光标处插入夹注引用（也可以拖进正文）'),
            'aria-label': '插入夹注引用',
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
          const label = val === '' ? tr('全部颜色') : val === 'none' ? tr('无颜色') : colorLabel(val)
          return paneFilterChip({
            swatch: val === '' || val === 'none' ? null : val,
            label, count: val === '' ? base.length : (counts.get(val) || 0), on,
            dataset: { litAnnoColor: val },
            title: val === '' ? tr('看全部颜色的批注') : tr('只看{label}的批注', { label }),
            onClick: () => pick('matAnnoColor', curColor === val ? '' : val),
          })
        }
        box.appendChild(paneFilterSec(tr('颜色'), [colorChip(''), ...colors.map(c => colorChip(c))]))
      }
      if (types.length >= 2 || curType) {
        const counts = new Map()
        for (const e of base) { const t = String(e.type || 'highlight').toLowerCase(); counts.set(t, (counts.get(t) || 0) + 1) }
        box.appendChild(paneFilterSec(tr('类型'), [
          paneFilterChip({ label: tr('全部类型'), count: base.length, on: !curType, dataset: { litAnnoType: 'all' }, onClick: () => { if (curType) pick('matAnnoType', '') } }),
          ...types.map(t => paneFilterChip({
            label: annoTypeLabelOf(t), count: counts.get(t) || 0, on: curType === t,
            dataset: { litAnnoType: t },
            onClick: () => pick('matAnnoType', curType === t ? '' : t),
          })),
        ]))
      }
      const curSort = String(S.transient.matAnnoSort || '')
      box.appendChild(paneFilterSec(tr('排序'), [
        ['', tr('文档顺序')], ['page', tr('页码')],
      ].map(([val, label]) => paneFilterChip({
        label, on: curSort === val, dataset: { litAnnoSort: val || 'default' },
        onClick: () => { if (curSort === val) return; pick('matAnnoSort', val) },
      }))))
      const activeN = litAnnoFilterCount()
      paneFilterFoot(foot, {
        text: activeN ? tr('已选 {n} 项', { n: activeN }) : tr('可按颜色、类型与排序筛选批注'),
        resetDisabled: !activeN, resetDataset: { litAnnoFilterClear: '1' },
        resetTitle: tr('恢复全部颜色、类型与文档顺序（保留搜索词）'),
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
        title: inLib && st.deleted ? `另有 ${st.deleted} 条 Zotero 已删除的批注列在下面，可用「清理已删除」移除` : null,
      }, entries.length ? `${entries.length} 条批注` : '还没有批注')
      const headKids = []
      if (!inLib) {
        headKids.push(h('button', {
          class: 'wd-btn wd-btn-sm wd-lit-back', type: 'button', title: '返回全部文献', 'aria-label': '返回全部文献',
          onClick: () => { S.transient.matRefKey = ''; resetLitAnnoFilters(); litRefresh() },
        }, ic('left', 12), '全部文献'))
      }
      headKids.push(
        h('div', { class: 'wd-lit-anno-title' }, ref.title || ref.key),
        h('div', { class: 'wd-lit-anno-meta' }, [workers.slice(0, 3).join(', ') || '佚名', fmtRefDate(ref.date)].filter(Boolean).join(' · ')),
        h('div', { class: 'wd-lit-anno-actions' },
          countTextEl,
          h('span', { class: 'grow' }),
          h('div', { class: 'wd-lit-anno-btns' },
            h('button', { class: 'wd-btn wd-btn-sm', type: 'button', title: '查看文献详情（题录、摘要等）', onClick: () => openRefModal(ref.key) }, ic('eye', 12), '文献详情'),
            h('button', { class: 'wd-btn wd-btn-sm', type: 'button', title: '在 Zotero 阅读器中打开这篇文献', onClick: () => openExternal('ref', ref.key) }, ic('external', 12), 'Zotero'),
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
          title: archived ? '项目已归档，当前为只读' : (book ? '核对 Zotero 里这篇文献的批注差异，确认后写入' : '从 Zotero 读取这篇文献的批注（确认后生成文献批注）'),
          onClick: () => {
            if (archived) return
            if (book) void syncAnnotationBookNow(book)
            else openAnnotationSyncModal({ itemKeys: [String(ref.key || '')], emptyHint: '这篇文献在 Zotero 里还没有可同步的批注。' })
          },
        }, ic('refresh', 12), book ? '同步此篇批注' : '读取此篇批注')
        const tools = []
        if (entries.length >= 2 && !archived) {
          tools.push(h('button', {
            class: 'wd-btn wd-btn-sm' + (selectMode ? ' is-on' : ''), type: 'button', dataset: { litAnnoSelectToggle: '1' },
            title: selectMode ? '退出多选' : '勾选多条批注，合并成一条阅读小结笔记',
            onClick: () => {
              S.transient.annoSelectMode = !S.transient.annoSelectMode
              if (!S.transient.annoSelectMode && sel && sel.clear) sel.clear()
              litRefresh()
            },
          }, ic('select', 12), selectMode ? '退出选择' : '选择条目'))
        }
        tools.push(syncBtn)
        if (book && st.deleted) {
          tools.push(h('button', {
            class: 'wd-btn wd-btn-sm', type: 'button', dataset: { litAnnoCleanup: '1' },
            title: `从这份文献批注里移除 Zotero 已删除的 ${st.deleted} 条（写前备份）`,
            onClick: () => { void cleanupAnnotationBook(book) },
          }, ic('trash', 12), `清理已删除（${st.deleted}）`))
        }
        fixedKids.push(h('div', { class: 'wd-annolib-tools' }, ...tools))
        if (selectMode) {
          fixedKids.push(h('div', { class: 'wd-anno-selbar wd-annolib-selbar' },
            h('span', { class: 'wd-anno-selcount' }, `已选 ${sel.size} 条`),
            h('span', { class: 'grow' }),
            h('button', {
              class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', disabled: sel.size < 2, dataset: { litAnnoSummary: '1' },
              title: '把勾选的 2–20 条批注合并成一条阅读小结笔记（先预览再创建）',
              onClick: () => runAnnoReadingSummary(),
            }, ic('sparkles', 12), '合并为阅读小结'),
          ))
        }
      }

      if (!rows.length) {
        appendChildren(scrollEl, [emptyState({
          compact: true, icon: 'comment', title: '这篇文献还没有批注',
          hint: inLib
            ? (book ? '这篇文献的批注清单是空的。' : '点上方「读取此篇批注」从 Zotero 读取这篇文献的批注（确认后写入）。')
            : (book ? '可以在 ① 文献批注里同步这篇文献的 Zotero 批注。' : '还没生成文献批注：在 ① 素材「文献批注」里选中这篇文献，可同步 Zotero 批注。'),
        })])
        return litPaneView(fixedKids, scrollEl)
      }

      // 固定头部：搜索框 + 右侧「筛选排序」按钮（颜色 / 类型 / 文档顺序或页码）；输入与点选只局部重绘列表，不重建输入框
      const listHost = h('div', { class: 'wd-lit-anno-list-host' })
      const filterBtn = paneFilterButton({
        dataset: { litAnnoFilterBtn: '1' },
        onClick: () => openLibFilterPop(filterBtn.btn, (box, refresh, foot) => renderLitAnnoFilterPop(box, refresh, foot, entries, paintList), { title: tr('筛选排序'), ariaLabel: tr('筛选排序') }),
      })
      const bar = paneSearchBar({
        value: S.transient.matAnnoQuery || '', focusKey: 'filter-lit-annos', inputClass: 'wd-lit-anno-q',
        placeholder: '搜索引文 / 批注 / 页码…', ariaLabel: '搜索这篇文献的批注',
        setValue: v => { S.transient.matAnnoQuery = v }, onChange: () => paintList(),
        trailing: [filterBtn.btn],
      })
      const paintList = () => {
        const filteredRows = litAnnoFilteredRows(rows)
        const shown = filteredRows.length
        // 分子与分母同口径（都只数未删除的批注）：① 的列表里还会列出「Zotero 已删除」的条目，
        // 若分子含它们、分母不含，筛选后会算出「3 / 1」这种大于满格的比值。
        const validShown = filteredRows.filter(x => !(x.entry && x.entry.state === 'sourceDeleted')).length
        countTextEl.textContent = litAnnoFilterActive()
          ? `${validShown} / ${entries.length} 条批注`
          : `${entries.length} 条批注`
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
            emptyState({ compact: true, icon: 'search', title: '当前筛选下没有匹配的批注' }),
            h('div', { class: 'wd-lit-anno-clearrow' }, h('button', {
              class: 'wd-linkbtn', type: 'button', dataset: { litAnnoReset: '1' },
              onClick: () => { clearFilters() },
            }, '清除筛选条件')),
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
      return r && r.itemType ? refTypeLabel(r.itemType) : ''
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
        box.appendChild(paneFilterSec(tr('类型'), [
          paneFilterChip({ label: tr('全部'), count: base.length, on: !curType, dataset: { litRefType: 'all' }, onClick: () => { if (curType) { S.transient.matRefType = ''; repaint(); refresh() } } }),
          ...types.map(t => paneFilterChip({
            label: t, count: typeCounts.get(t) || 0, on: curType === t, dataset: { litRefType: t },
            onClick: () => { const next = curType === t ? '' : t; if (next === curType) return; S.transient.matRefType = next; repaint(); refresh() },
          })),
        ]))
      }
      const curSort = String(S.transient.matRefSort || '')
      box.appendChild(paneFilterSec(tr('排序'), [
        ['', tr('默认顺序')], ['title', tr('标题')], ['year', tr('年份')], ['annos', tr('批注数')],
      ].map(([val, label]) => paneFilterChip({
        label, on: curSort === val, dataset: { litRefSort: val || 'default' },
        onClick: () => { if (curSort === val) return; S.transient.matRefSort = val; repaint(); refresh() },
      }))))
      const activeN = litRefFilterCount()
      paneFilterFoot(foot, {
        text: activeN ? tr('已选 {n} 项', { n: activeN }) : tr('可按类型与排序筛选文献'),
        resetDisabled: !activeN, resetDataset: { litRefFilterClear: '1' },
        resetTitle: tr('恢复默认顺序与全部类型（保留搜索词）'),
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
          icon: 'book', title: '文献池里还没有文献',
          hint: '在 ① 素材「文献批注」同步 Zotero 集合或导入文献后，这里会自动列出全部文献。',
          action: h('button', { class: 'wd-btn wd-btn-sm', type: 'button', onClick: () => openMaterialRefsView() }, '去 ① 文献批注'),
        }))
        return litPaneView([], scrollEl)
      }
      const listHost = h('div', {
        class: 'wd-lit-results wd-scroll', 'data-scroll-key': litPaneScrollKeyOf(litHost(), ''),
      })
      const filterBtn = paneFilterButton({
        dataset: { litRefFilterBtn: '1' },
        onClick: () => openLibFilterPop(filterBtn.btn, (box, refresh, foot) => renderLitRefFilterPop(box, refresh, foot, paint), { title: tr('筛选排序'), ariaLabel: tr('筛选排序') }),
      })
      const paint = () => {
        const cur = S.data.refs || []
        const q = String(S.transient.matRefQuery || '')
        const list = litRefFilteredRefs(cur)
        listHost.innerHTML = ''
        appendChildren(listHost, list.length
          ? [h('div', { class: 'wd-lit-list' }, list.map(r => litRefRow(r)))]
          : [q.trim() ? paneSearchEmptyBlock('文献', q, () => bar.clear()) : emptyState({ compact: true, icon: 'search', title: '没有匹配的文献。' })])
        filterBtn.setActive(litRefFilterCount())
        if (litInBoard()) { try { boardLitUpdateCount(list.length, cur.length) } catch { /* ignore */ } }
      }
      const bar = paneSearchBar({
        value: S.transient.matRefQuery || '', focusKey: 'filter-lit-refs',
        placeholder: '搜索文献标题 / 作者 / 年份…', ariaLabel: '搜索文献',
        setValue: v => { S.transient.matRefQuery = v }, onChange: () => paint(),
        trailing: [filterBtn.btn],
      })
      paint()
      return litPaneView([h('div', { class: 'wd-lit-tools wd-lit-search-tools' }, bar.root)], listHost)
    }
