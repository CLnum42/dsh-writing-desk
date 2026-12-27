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
    function litTargetWord() {
      return litInBoard() ? '规划稿' : '正文'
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
        class: (inLib ? 'wd-listitem ' : 'wd-mat-row ') + 'wd-lit-row' + (inLib ? ' is-static' : '') + (selected ? ' active' : ''),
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
        h('div', { class: 't' }, r.title || r.key || '未命名文献'),
        h('div', { class: 's' },
          h('span', { class: 'wd-lit-sub' }, sub),
          h('span', { class: 'wd-badge' + (nAnno ? ' wd-badge-accent' : '') }, badge),
          inLib && r.itemType ? h('span', { class: 'wd-badge', title: r.itemType || '' }, refTypeLabel(r.itemType)) : null,
          inLib && ctx && ctx.cited.has(key) ? h('span', { class: 'wd-badge wd-badge-ok', title: '所选章节正文已引用这条文献' }, '已引用') : null,
          inLib && ctx && ctx.chapterKeys.has(key) ? h('span', { class: 'wd-badge wd-badge-accent', title: '已加入所选章节的可引范围' }, '章节可引') : null,
          r.status === 'leftProject' ? h('span', { class: 'wd-badge wd-badge-warn', title: '仍在 Zotero 文献库，只是不在本项目集合中；移回后同步恢复' }, '已移出项目集合') : null,
          r.status === 'missing' ? h('span', { class: 'wd-badge wd-badge-err', title: 'Zotero 里已查不到；记录与引用保留，恢复条目后同步恢复' }, '已不在 Zotero') : null,
          r.attachmentChangedAt ? h('span', { class: 'wd-badge wd-badge-warn', title: ({ replaced: 'PDF 附件已更换：旧批注的打开链接会改为打开文献条目，不再跳旧 PDF', removed: '有附件被移除：旧批注的打开链接可能改为打开文献条目，请核对', modified: '附件大小或类型有变，可能已重新识别或增删页：已导入的批注页码可能偏移，请核对', added: '新增了附件；已导入的批注与截图不受影响' })[r.attachmentChangeKind] || '附件有变化，请核对附件与批注位置' }, r.attachmentChangeKind === 'modified' ? '附件可能有变' : '附件已变更') : null,
        ),
        inLib ? null : h('div', { class: 'wd-lit-acts', onClick: e => e.stopPropagation() },
          h('button', {
            class: 'wd-iconbtn', type: 'button', disabled: archived,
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

    /** ① 素材的批注行：不拖不引用，只留「转为笔记」与「在 Zotero 中定位」；可多选供合并为阅读小结。 */
    function litLibraryAnnoRow(ref, entry, card) {
      const id = String(entry.annotationId || (card && card.id) || '')
      const deleted = entry.state === 'sourceDeleted'
      const book = litAnnoBookOf(ref)
      const bookId = book ? String(book.id) : ''
      const page = annoPageTextOf(entry)
      const typeKey = String(entry.type || 'highlight').toLowerCase()
      const typeLabel = typeof annoTypeLabelOf === 'function' ? annoTypeLabelOf(typeKey) : '批注'
      const color = entry.color || ''
      const quote = String(entry.quote || '').trim()
      const comment = String(entry.comment || '').trim()
      const visual = typeKey === 'image' || typeKey === 'ink'
      const quoteText = quote || (visual ? `〔${typeKey === 'image' ? '图片批注' : '手写批注'}〕原图内容请在 Zotero 中查看` : '（这条批注没有摘录文字）')
      const archived = projectIsArchived()
      const selectMode = !!S.transient.annoSelectMode
      const selected = selectMode && annoSelSet().has(id)
      const promoted = typeof promotedNoteOfAnnotation === 'function' ? promotedNoteOfAnnotation(id) : null
      const stop = e => { if (e && e.stopPropagation) e.stopPropagation() }
      const checkbox = selectMode ? h('input', {
        type: 'checkbox', checked: selected, disabled: deleted,
        'aria-label': '选择这条批注（用于合并为阅读小结）',
        onChange: () => { toggleAnnoSelected(id, !selected); litRefresh() },
        onClick: stop,
      }) : null
      const convertBtn = h('button', {
        class: 'wd-btn wd-btn-sm wd-anno-convert', type: 'button', disabled: archived,
        dataset: { annoConvert: id },
        title: archived ? '项目已归档，当前为只读' : (promoted ? '打开之前从这条批注提炼的笔记' : '把这条批注提炼为一条「我的笔记」（引文 + 出处已带好，可原地继续写）'),
        onClick: async e => {
          stop(e)
          if (archived || convertBtn.disabled) return
          convertBtn.disabled = true
          const ok = await convertAnnotationToNote(id)
          if (!ok) convertBtn.disabled = false
        },
      }, ic('note', 12), promoted ? '打开已提炼的笔记' : '转为笔记')
      const zoteroBtn = zoteroOpenBtn({
        kind: 'annotation', id: bookId, annotationId: id, label: '在 Zotero 中定位',
        title: deleted ? 'Zotero 里已删除这条批注，无法定位' : `在 Zotero 中打开 PDF，并跳到${page ? `第 ${page} 页` : '对应页'}这条${typeLabel}的位置`,
        className: 'wd-anno-locate-btn', disabled: deleted || archived || !bookId,
      })
      const anchor = String(S.transient.annoAnchor || '') === id
      return h('div', {
        class: 'wd-lit-anno-entry wd-anno-lib-row' + (selected ? ' selected' : '') + (deleted ? ' is-deleted' : '') + (anchor ? ' is-anchor' : ''),
        dataset: { litAnno: id, annoEntry: id },
        style: color ? { borderLeftColor: color } : undefined,
      },
        h('div', { class: 'wd-lit-anno-quote' }, quoteText),
        comment && !quote.includes(comment) ? h('div', { class: 'wd-lit-anno-comment' }, comment) : null,
        h('div', { class: 'wd-lit-anno-foot' },
          checkbox,
          page ? h('span', { class: 'wd-badge' }, `p.${page}`) : null,
          h('span', { class: 'wd-badge' }, typeLabel),
          entry.isNew ? h('span', { class: 'wd-badge wd-badge-accent' }, '新增') : null,
          deleted ? h('span', { class: 'wd-badge wd-badge-err', title: 'Zotero 里已经删掉这条批注；清理前先保留在这里' }, 'Zotero 已删除') : null,
          h('span', { class: 'grow' }),
          convertBtn,
          zoteroBtn,
        ),
      )
    }

    function litAnnoRow(ref, entry, card) {
      if (litHost() === 'library') return litLibraryAnnoRow(ref, entry, card)
      const id = String(entry.annotationId || (card && card.id) || '')
      const page = annoPageTextOf(entry)
      const typeKey = String(entry.type || 'highlight').toLowerCase()
      const typeLabel = typeof annoTypeLabelOf === 'function' ? annoTypeLabelOf(typeKey) : '批注'
      const color = entry.color || ''
      const quote = String(entry.quote || '').trim()
      const comment = String(entry.comment || '').trim()
      const visual = typeKey === 'image' || typeKey === 'ink'
      const quoteText = quote || (visual ? `〔${typeKey === 'image' ? '图片批注' : '手写批注'}〕原图内容请在 Zotero 中查看` : '（这条批注没有摘录文字）')
      const archived = projectIsArchived()
      const board = litInBoard()
      const anchor = String(S.transient.annoAnchor || '') === id
      const row = h('div', {
        class: 'wd-lit-anno-entry' + (anchor ? ' is-anchor' : ''), dataset: { litAnno: id },
        draggable: archived ? null : 'true',
        style: color ? { borderLeftColor: color } : undefined,
        title: archived ? '项目已归档，当前为只读' : (board ? '拖动到规划稿插入结构化批注引用；点右侧「引用」也能插入' : '拖动到正文插入结构化批注引用；点右侧「引用」也能插入'),
      },
        h('div', { class: 'wd-lit-anno-quote' }, quoteText),
        comment && !quote.includes(comment) ? h('div', { class: 'wd-lit-anno-comment' }, comment) : null,
        h('div', { class: 'wd-lit-anno-foot' },
          page ? h('span', { class: 'wd-badge' }, `p.${page}`) : null,
          h('span', { class: 'wd-badge' }, typeLabel),
          h('span', { class: 'grow' }),
          h('button', {
            class: 'wd-linkbtn', type: 'button',
            title: board ? '在规划稿光标处插入这条批注的结构化引用' : '在正文光标处插入这条批注的结构化引用',
            onClick: e => { if (e && e.stopPropagation) e.stopPropagation(); if (!archived) litInsertAnnoToHost(card) },
          }, '引用'),
        ),
      )
      if (!archived) {
        row.addEventListener('dragstart', e => { try { row.classList.add('dragging'); startMaterialDrag(e, 'annotation', card) } catch { /* ignore */ } })
        row.addEventListener('dragend', () => { try { row.classList.remove('dragging') } catch { /* ignore */ } })
      }
      return row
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
      const countTextEl = h('span', { class: 'wd-faint wd-lit-anno-count', dataset: { litAnnoCount: '1' } }, entries.length ? `${entries.length} 条批注` : '还没有批注')
      const headKids = []
      if (!inLib) {
        headKids.push(h('button', {
          class: 'wd-linkbtn wd-lit-back', type: 'button', title: '返回全部文献',
          onClick: () => { S.transient.matRefKey = ''; resetLitAnnoFilters(); litRefresh() },
        }, ic('left', 12), '全部文献'))
      }
      headKids.push(
        h('div', { class: 'wd-lit-anno-title' }, ref.title || ref.key),
        h('div', { class: 'wd-lit-anno-meta' }, [workers.slice(0, 3).join(', ') || '佚名', fmtRefDate(ref.date)].filter(Boolean).join(' · ')),
        h('div', { class: 'wd-lit-anno-actions' },
          countTextEl,
          h('span', { class: 'grow' }),
          h('button', { class: 'wd-btn wd-btn-sm', type: 'button', title: '查看文献详情（题录、摘要等）', onClick: () => openRefModal(ref.key) }, ic('eye', 12), '文献详情'),
          h('button', { class: 'wd-btn wd-btn-sm', type: 'button', title: '在 Zotero 阅读器中打开这篇文献', onClick: () => openExternal('ref', ref.key) }, ic('external', 12), 'Zotero'),
        ),
      )
      const out = [h('div', { class: 'wd-lit-anno-head' }, ...headKids)]

      const selectMode = !!S.transient.annoSelectMode
      const sel = annoSelSet()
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
              if (!S.transient.annoSelectMode && sel.clear) sel.clear()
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
        out.push(h('div', { class: 'wd-annolib-tools' }, ...tools))
        if (selectMode) {
          out.push(h('div', { class: 'wd-anno-selbar wd-annolib-selbar' },
            h('span', { class: 'wd-anno-selcount' }, `已选 ${sel.size} 条`),
            h('span', { class: 'grow' }),
            h('button', {
              class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', disabled: sel.size < 2, dataset: { litAnnoSummary: '1' },
              title: '把勾选的 2–20 条批注合并成一条阅读小结笔记（先预览再创建）',
              onClick: () => runAnnoReadingSummary(),
            }, ic('sparkles', 12), '合并为阅读小结'),
          ))
        }
        out.push(h('div', { class: 'wd-lit-hint' }, '「在 Zotero 中定位」回到原文页面并选中这条批注；「转为笔记」把它提炼成你自己的笔记。'))
      } else {
        out.push(h('div', { class: 'wd-lit-hint' }, `拖动批注到${litTargetWord()}插入结构化批注引用；点右侧「引用」也能插入。`))
      }

      if (!rows.length) {
        out.push(emptyState({
          compact: true, icon: 'comment', title: '这篇文献还没有批注',
          hint: inLib
            ? (book ? '这篇文献的批注清单是空的。' : '点上方「读取此篇批注」从 Zotero 读取这篇文献的批注（确认后写入）。')
            : (book ? '可以在 ① 文献批注里同步这篇文献的 Zotero 批注。' : '还没生成文献批注：在 ① 素材「文献批注」里选中这篇文献，可同步 Zotero 批注。'),
        }))
        return out
      }

      // 筛选工具行（批注多或已有筛选时显示）：搜索 + 颜色色点 + 类型下拉 + 清除筛选；输入与点选只局部重绘列表，不重建输入框
      const listHost = h('div', { class: 'wd-lit-anno-list-host' })
      const filterWrap = h('div', { class: 'wd-lit-anno-filter' })
      const search = h('input', {
        class: 'wd-input wd-lit-anno-q', type: 'search', value: S.transient.matAnnoQuery || '',
        placeholder: '筛选引文 / 批注 / 页码…', 'aria-label': '筛选这篇文献的批注', 'data-focus-key': 'filter-lit-annos',
      })
      let syncChips = () => {}
      const paintList = () => {
        const filteredRows = rows.filter(x => litAnnoMatches(
          x.entry, S.transient.matAnnoQuery, S.transient.matAnnoColor, S.transient.matAnnoType,
        ))
        const shown = filteredRows.length
        countTextEl.textContent = litAnnoFilterActive()
          ? `${filteredRows.length} / ${entries.length} 条批注`
          : `${entries.length} 条批注`
        listHost.innerHTML = ''
        if (filteredRows.length) {
          appendChildren(listHost, [h('div', { class: 'wd-lit-anno-list' }, filteredRows.map(x => litAnnoRow(ref, x.entry, x.card)))])
        } else {
          appendChildren(listHost, [h('div', { class: 'wd-lit-anno-noresult' },
            emptyState({ compact: true, icon: 'search', title: '当前筛选下没有匹配的批注' }),
            h('div', { class: 'wd-lit-anno-clearrow' }, h('button', {
              class: 'wd-linkbtn', type: 'button', dataset: { litAnnoReset: '1' },
              onClick: () => { clearFilters() },
            }, '清除筛选条件')),
          )])
        }
        if (litInBoard()) boardLitUpdateCount(shown, entries.length)
        syncChips()
      }
      const clearFilters = () => {
        resetLitAnnoFilters()
        search.value = ''
        paintList()
      }
      search.addEventListener('input', () => { S.transient.matAnnoQuery = search.value; paintList() })

      const colors = [...new Set(entries.map(x => String(x.color || 'none')))]
      const types = [...new Set(entries.map(x => String(x.type || 'highlight').toLowerCase()))]
      const colorBtns = []
      const typeChipsRow = h('div', { class: 'wd-lit-anno-chips' })
      typeChipsRow.appendChild(search)
      if (colors.length >= 2 || types.length >= 2) {
        if (colors.length >= 2) {
          const mkColorBtn = (val, label, inner) => {
            const b = h('button', {
              class: 'wd-colorpick', type: 'button', title: label, 'aria-label': label,
              dataset: { litAnnoColor: val }, 'aria-pressed': 'false',
              onClick: () => {
                const cur = String(S.transient.matAnnoColor || '')
                S.transient.matAnnoColor = cur === val ? '' : val
                paintList()
              },
            }, ...(inner || []))
            colorBtns.push(b)
            return b
          }
          typeChipsRow.appendChild(mkColorBtn('', '看全部颜色的批注', ['全部颜色']))
          for (const c of colors) {
            const label = `只看${c === 'none' ? '无颜色' : colorLabel(c === 'none' ? '' : c)}的批注`
            typeChipsRow.appendChild(mkColorBtn(c, label, c === 'none' ? [h('span', { class: 'wd-colorpick-n' }, '无色')] : [colorSwatch(c, 10)]))
          }
        }
        if (types.length >= 2) {
          typeChipsRow.appendChild(libSelect([['', '全部类型'], ...types.map(t => [t, annoTypeLabelOf(t)])], S.transient.matAnnoType || '', '按批注类型筛选', v => {
            S.transient.matAnnoType = v
            paintList()
          }))
        }
        const clearBtn = h('button', {
          class: 'wd-linkbtn wd-lit-anno-clearbtn', type: 'button', dataset: { litAnnoClear: '1' },
          onClick: () => clearFilters(),
        }, '清除筛选')
        typeChipsRow.appendChild(clearBtn)
        syncChips = () => {
          const curColor = String(S.transient.matAnnoColor || '')
          for (const b of colorBtns) {
            const on = b.dataset.litAnnoColor === curColor
            b.classList.toggle('on', on)
            b.setAttribute('aria-pressed', String(on))
          }
          clearBtn.style.display = litAnnoFilterActive() ? '' : 'none'
          if (types.length >= 2) {
            const selEl = typeChipsRow.querySelector('select')
            if (selEl) selEl.value = S.transient.matAnnoType || ''
          }
        }
        filterWrap.appendChild(typeChipsRow)
      } else {
        filterWrap.appendChild(typeChipsRow)
      }
      out.push(filterWrap, listHost)
      paintList()
      if (String(S.transient.annoAnchor || '')) {
        setTimeout(() => {
          try {
            const el = rootEl && rootEl.querySelector ? rootEl.querySelector(`[data-lit-anno="${String(S.transient.annoAnchor || '')}"]`) : null
            if (el && el.scrollIntoView) el.scrollIntoView({ block: 'center' })
          } catch { /* ignore */ }
        }, 30)
      }
      return out
    }

    function buildLiteratureTabBody() {
      const refs = S.data.refs || []
      const key = String(S.transient.matRefKey || '')
      const ref = key ? refs.find(r => r && String(r.key) === key) : null
      if (ref) return buildLitAnnotationsBody(ref)
      if (!refs.length) {
        return [emptyState({
          icon: 'book', title: '文献池里还没有文献',
          hint: '在 ① 素材「文献批注」同步 Zotero 集合或导入文献后，这里会自动列出全部文献。',
          action: h('button', { class: 'wd-btn wd-btn-sm', type: 'button', onClick: () => openMaterialRefsView() }, '去 ① 文献批注'),
        })]
      }
      const q = String(S.transient.matRefQuery || '')
      const search = h('input', {
        class: 'wd-input', type: 'search', value: q, placeholder: '筛选文献（标题 / 作者 / 年份）…',
        'aria-label': '筛选文献', 'data-focus-key': 'filter-lit-refs',
      })
      const listHost = h('div', { class: 'wd-lit-results' })
      const paint = () => {
        const cur = S.data.refs || []
        const list = cur.filter(r => r && litRefMatches(r, S.transient.matRefQuery))
        listHost.innerHTML = ''
        appendChildren(listHost, list.length
          ? [h('div', { class: 'wd-lit-list' }, list.map(r => litRefRow(r)))]
          : [emptyState({ compact: true, icon: 'search', title: '没有匹配的文献。' })])
        if (litInBoard()) { try { boardLitUpdateCount(list.length, cur.length) } catch { /* ignore */ } }
      }
      search.addEventListener('input', () => { S.transient.matRefQuery = search.value; paint() })
      paint()
      return [
        h('div', { class: 'wd-lit-tools' }, search),
        h('div', { class: 'wd-lit-hint' }, litInBoard()
          ? '拖动文献到规划稿插入引用；点击文献查看它的批注，拖动批注到规划稿插入批注引用。'
          : '拖动文献到正文插入夹注；点击文献查看它的批注，拖动批注到正文插入批注引用。'),
        listHost,
      ]
    }

