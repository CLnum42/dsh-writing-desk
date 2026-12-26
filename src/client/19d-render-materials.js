    /* ───────────────────────── render: chapter materials (right pane) ───────────────────────── */

    /** ③ 章节右栏的页签：本节规划（默认）| 文献批注 | 注释（旧偏好里的 refs / mats 落到文献批注；旧 notes / chats 落到本节规划；旧 AI 仅在旧助手模式保留）。 */
    function matTabNow() {
      const legacyAi = assistantV2Enabled()
      if (S.ui.matTab === 'ai' && !legacyAi) return 'ai'
      if (S.ui.matTab === 'lit') return 'lit'
      return S.ui.matTab === 'comments' ? 'comments' : 'plan'
    }

    /**
     * 继承自上级节点的材料（设计稿 §8.2）：写作时可见，但**只读**——解除关联要去原节点，
     * 免得同一条关系在两处都能改。顺序：由近及远（父、祖父…），自身已挂的不重复出现。
     */
    function inheritedMaterials(chapter) {
      const out = []
      if (!chapter) return out
      const ownNotes = new Set(chapter.noteIds || [])
      const seen = new Set()
      const nums = numberingOf(S.data.outline || [])
      for (const anc of ancestorNodes(S.data.outline || [], chapter.id)) {
        const num = nums.get(anc.id)
        const from = `${num ? num.number + ' ' : ''}${nodeTitle(anc, num ? num.depth : 0)}`
        for (const id of anc.noteIds || []) {
          if (ownNotes.has(id) || seen.has('note:' + id)) continue
          const n = S.data.notes.find(x => x.id === id)
          if (!n) continue
          seen.add('note:' + id)
          out.push({ kind: 'note', it: n, from })
        }
      }
      return out
    }

    /** 继承自上级的只读材料块：本节规划与本节日参考共用（解除关联要去原节点）。 */
    function inheritedMaterialsBlock(inherited) {
      if (!inherited || !inherited.length) return null
      return h('details', { class: 'wd-mat-inh wd-plan-inherited' },
        h('summary', { class: 'wd-mat-inh-sum' },
          h('span', { class: 'wd-mat-inh-title' }, '继承自上级'),
          h('span', { class: 'wd-mat-count' }, String(inherited.length)),
          h('span', { class: 'wd-mat-inh-sub' }, '只读'),
        ),
        h('div', { class: 'wd-mat-inh-list' },
          inherited.map(x => matItem(x.kind, x.it, { readOnly: true, from: x.from })),
        ),
      )
    }

    /** ③ 章节右栏「规划」页：复用 ② 大纲的规划稿（各节规划正文 + 写作设定 + 行内笔记链接），顶部是找相关，下方附继承自上级的只读笔记。 */
    function buildMaterialsPlanBody(chapter) {
      const sections = boardPlanSections(chapter.id)
      if (!sections.length) return emptyState({ icon: 'pen', title: '这一节还没有可显示的规划。' })
      const paper = h('div', { class: 'wd-plan-paper wd-mat-planpaper' },
        sections.map(sec => boardPlanSection(sec, { inMaterial: true })),
      )
      // 继承自上级的笔记（只读）：排除当前范围（自己 + 下级）已经展示的笔记
      const inScope = new Set()
      for (const sec of sections) for (const id of (sec.node.noteIds || [])) inScope.add(id)
      const inherited = inheritedMaterials(chapter).filter(x => !inScope.has(x.it.id))
      // 本节（含下级）规划正文文字均为空时给一句引导，避免大片空白让人以为这里只能看不能写
      const planEmpty = sections.every(sec => {
        try {
          return !String(richDocToPlainText(boardPlanEnsureDoc(sec.node)) || '').trim()
        } catch { return !String(sec.node.plan || '').trim() }
      })
      const out = []
      if (typeof writingFindBlock === 'function') out.push(h('div', { class: 'wd-mat-planfind' }, writingFindBlock()))
      out.push(buildMaterialPlanTools(), paper)
      if (planEmpty) {
        out.push(h('div', { class: 'wd-mat-plan-empty-tip', dataset: { planEmptyTip: '1' } },
          '这一节还没有规划文字：点上方规划区直接写思路（工具条可排版、插笔记链接），或从 ② 大纲右栏拖笔记过来。'))
      }
      const inh = inheritedMaterialsBlock(inherited)
      if (inh) out.push(inh)
      boardPlanQueueMount(paper)
      // 「找相关」会顺带搜历史对话：对话工作区没加载时按需踢一次（加载完成后就地刷新当前页）
      if (typeof writingChatsKickLoad === 'function') { try { setTimeout(() => { writingChatsKickLoad() }, 0) } catch { /* ignore */ } }
      return out
    }

    /*
     * 文献批注（② 大纲右栏材料池 / ③ 章节右栏共用同一套列表与钻取；项目文献池，整本书通用）：
     *   第一层：全部文献（可筛选，拖动文献 = 引用；点击文献进入它的批注）；
     *   第二层：该文献的批注列表（拖动批注 = 结构化批注引用；也可点「引用」插入）。
     */
    function litInBoard() {
      return S.ui.mode === 'library' && S.ui.noteView === 'board'
    }
    function litRefresh() {
      if (litInBoard()) refreshRegion('board-pool')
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
      const board = litInBoard()
      const workers = (r.creators || []).map(c => c.lastName || c.name || c.firstName || '').filter(Boolean)
      const book = litAnnoBookOf(r)
      const nAnno = litAnnoEntriesOf(book).length
      const sub = [workers.slice(0, 2).join(', ') || '佚名', fmtRefDate(r.date)].filter(Boolean).join(' · ')
      return h('div', { class: 'wd-lit-item', dataset: { litRef: key } },
        h('div', {
          class: 'wd-mat-row wd-lit-row', draggable: archived ? null : 'true',
          title: archived ? '项目已归档，当前为只读' : (board ? '拖动到规划稿插入引用；点击查看这篇文献的批注' : '拖动到正文插入夹注引用；点击查看这篇文献的批注'),
          onClick: () => { S.transient.matRefKey = key; resetLitAnnoFilters(); litRefresh() },
          onDragstart: archived ? null : e => startMaterialDrag(e, 'ref', r),
        },
          h('div', { class: 't' }, r.title || r.key || '未命名文献'),
          h('div', { class: 's' },
            h('span', { class: 'wd-lit-sub' }, sub),
            h('span', { class: 'wd-badge' + (nAnno ? ' wd-badge-accent' : '') }, nAnno ? `${nAnno} 条批注` : '无批注'),
            r.status === 'missing' ? h('span', { class: 'wd-badge wd-badge-err' }, '已不在 Zotero') : null,
          ),
        ),
        h('div', { class: 'wd-lit-acts', onClick: e => e.stopPropagation() },
          h('button', {
            class: 'wd-iconbtn', type: 'button', disabled: archived,
            title: archived ? '项目已归档，当前为只读' : (board ? '在规划稿光标处插入引用（也可以拖进规划稿）' : '在正文光标处插入夹注引用（也可以拖进正文）'),
            'aria-label': '插入夹注引用',
            onClick: e => { e.stopPropagation(); if (!archived) litInsertRefToHost(r) },
          }, ic('link', 13)),
        ),
      )
    }

    function litAnnoRow(ref, entry, card) {
      const id = String(entry.annotationId || (card && card.id) || '')
      const page = entry.page == null || entry.page === '' ? '' : String(entry.page)
      const typeKey = String(entry.type || 'highlight').toLowerCase()
      const typeLabel = typeof annoTypeLabelOf === 'function' ? annoTypeLabelOf(typeKey) : '批注'
      const color = entry.color || ''
      const quote = String(entry.quote || '').trim()
      const comment = String(entry.comment || '').trim()
      const visual = typeKey === 'image' || typeKey === 'ink'
      const quoteText = quote || (visual ? `〔${typeKey === 'image' ? '图片批注' : '手写批注'}〕原图内容请在 Zotero 中查看` : '（这条批注没有摘录文字）')
      const archived = projectIsArchived()
      const board = litInBoard()
      const row = h('div', {
        class: 'wd-lit-anno-entry', dataset: { litAnno: id },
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
      const hay = [entry.quote, entry.comment, entry.page == null || entry.page === '' ? '' : String(entry.page), typeLabel].filter(Boolean).join(' ').toLowerCase()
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
      const book = litAnnoBookOf(ref)
      const entries = litAnnoEntriesOf(book)
      const rows = entries.map(e => ({ entry: e, card: annoCardOf(book, e) })).filter(x => x.card)
      const workers = (ref.creators || []).map(c => c.lastName || c.name || c.firstName || '').filter(Boolean)
      const countTextEl = h('span', { class: 'wd-faint wd-lit-anno-count', dataset: { litAnnoCount: '1' } }, entries.length ? `${entries.length} 条批注` : '还没有批注')
      const out = [
        h('div', { class: 'wd-lit-anno-head' },
          h('button', {
            class: 'wd-linkbtn wd-lit-back', type: 'button', title: '返回全部文献',
            onClick: () => { S.transient.matRefKey = ''; resetLitAnnoFilters(); litRefresh() },
          }, ic('left', 12), '全部文献'),
          h('div', { class: 'wd-lit-anno-title' }, ref.title || ref.key),
          h('div', { class: 'wd-lit-anno-meta' }, [workers.slice(0, 3).join(', ') || '佚名', fmtRefDate(ref.date)].filter(Boolean).join(' · ')),
          h('div', { class: 'wd-lit-anno-actions' },
            countTextEl,
            h('span', { class: 'grow' }),
            h('button', { class: 'wd-btn wd-btn-sm', type: 'button', title: '查看文献详情（题录、摘要等）', onClick: () => openRefModal(ref.key) }, ic('eye', 12), '文献详情'),
            h('button', { class: 'wd-btn wd-btn-sm', type: 'button', title: '在 Zotero 中打开这篇文献', onClick: () => openExternal('ref', ref.key) }, ic('external', 12), 'Zotero'),
          ),
        ),
        h('div', { class: 'wd-lit-hint' }, `拖动批注到${litTargetWord()}插入结构化批注引用；点右侧「引用」也能插入。`),
      ]
      if (!rows.length) {
        out.push(emptyState({
          compact: true, icon: 'comment', title: '这篇文献还没有批注',
          hint: book ? '可以在 ① 素材的文献详情里同步 Zotero 批注。' : '还没生成批注笔记：在 ① 素材「文献」里打开这篇文献，可同步 Zotero 批注。',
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
          ? `${filteredRows.length} / ${rows.length} 条批注`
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
        if (litInBoard()) boardLitUpdateCount(shown, rows.length)
        syncChips()
      }
      const clearFilters = () => {
        resetLitAnnoFilters()
        search.value = ''
        paintList()
      }
      search.addEventListener('input', () => { S.transient.matAnnoQuery = search.value; paintList() })

      const colors = [...new Set(rows.map(x => String(x.entry.color || 'none')))]
      const types = [...new Set(rows.map(x => String(x.entry.type || 'highlight').toLowerCase()))]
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
            const sel = typeChipsRow.querySelector('select')
            if (sel) sel.value = S.transient.matAnnoType || ''
          }
        }
        filterWrap.appendChild(typeChipsRow)
      } else {
        filterWrap.appendChild(typeChipsRow)
      }
      out.push(filterWrap, listHost)
      paintList()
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
          hint: '在 ① 素材「文献」同步 Zotero 集合或导入文献后，这里会自动列出全部文献。',
          action: h('button', { class: 'wd-btn wd-btn-sm', type: 'button', onClick: () => openMaterialRefsView() }, '去 ① 文献'),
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

    function refAuthorsLine(r) {
      const names = (r.creators || []).map(c => c.lastName || c.name || c.firstName || '').filter(Boolean)
      return `${names.slice(0, 2).join(', ') || '佚名'} · ${r.date || 'n.d.'}`
    }

    function noteKindLabel(n) {
      return n.kind === 'zotero-annotations' ? '批注笔记' : n.kind === 'zotero-annotation' ? 'Zotero 批注' : n.kind === 'zotero-note' ? 'Zotero 笔记' : n.kind === 'file-block' ? '文件段落' : n.kind === 'ai-chat' ? 'AI 对话' : '笔记'
    }

    function unlinkMaterial(kind, id) {
      const hit = currentDraftRoot()
      if (!hit) return
      const key = kind === 'note' ? 'noteIds' : 'refKeys'
      hit.node[key] = (hit.node[key] || []).filter(x => x !== id)
      if (S.transient.matPreview && S.transient.matPreview.id === id) S.transient.matPreview = null
      scheduleSave()
      refreshChapterView()
    }

    /** 材料右栏重绘入口：章节视图刷新 materials，全文视图刷新 body-checks。 */
    function refreshMaterialPane() {
      if (S.ui.mode === 'body' && rootEl && rootEl.querySelector('[data-region="body-checks"]')) refreshRegion('body-checks')
      else refreshRegion('materials')
    }

    /** 跳到 ① 素材的「文献」页签（管理文献池；旧右栏「文献」页签去掉后的去处）。 */
    function openMaterialRefsView() {
      try { closeAllModals() } catch { /* ignore */ }
      if (S.ui.mode !== 'library') { try { setSeg('inbox') } catch { S.ui.mode = 'library'; render() } }
      S.ui.libTab = 'refs'
      S.ui.noteView = 'list'
      S.ui.libDetail = null
      S.transient.sel = null
      S.transient.preview = null
      saveUiPrefs()
      render()
    }

    /** 点击正文中的文献引用：④ 全稿跳到右栏「引用」并高亮条目；③ 章节里没有独立文献页签，改为弹出文献卡片。 */
    function activateCitationReference(rawKey) {
      const keys = splitCiteKeys(rawKey)
      const refs = S.data.refs || []
      const valid = keys.filter(k => refs.some(r => String(r.key) === k))
      if (!valid.length) { toast(`文献池里找不到这篇文献（${keys.join('、') || '空键'}）`, 'warn'); return }
      if (S.ui.mode === 'body') {
        const structural = !S.ui.rightOpen || S.ui.focusMode || S.ui.bodyPane === false
        S.transient.matPreview = null
        S.transient.matQuery = ''
        S.ui.rightOpen = true
        if (typeof S.transient.panePrefs === 'object' && S.transient.panePrefs) S.transient.panePrefs.right = true
        S.ui.focusMode = false
        S.ui.bodyPane = true
        S.ui.bodyRightTab = 'cites'
        saveUiPrefs()
        if (structural) render()
        else refreshMaterialPane()
        setTimeout(() => {
          try {
            const wanted = new Set(valid)
            const rows = rootEl ? Array.from(rootEl.querySelectorAll('.wd-cite-row')) : []
            const targets = rows.filter(el => wanted.has(el.getAttribute('data-cite-key')))
            if (!targets.length) return
            if (targets[0].scrollIntoView) targets[0].scrollIntoView({ block: 'center', behavior: 'smooth' })
            for (const el of targets) {
              el.classList.add('is-cite-target')
              setTimeout(() => { try { el.classList.remove('is-cite-target') } catch { /* ignore */ } }, 2200)
            }
          } catch { /* ignore */ }
        }, 50)
        return
      }
      if (valid.length === 1) { openRefModal(valid[0]); return }
      const rows = valid.map(k => {
        const r = refs.find(x => String(x.key) === k) || { key: k, title: k }
        return h('button', {
          class: 'wd-linkbtn wd-cite-peek-row', type: 'button',
          onClick: () => openRefModal(k),
        }, `${r.title || k} `, h('span', { class: 'wd-faint' }, `· ${refAuthorsLine(r)}`))
      })
      showModal({
        title: '本节引用文献',
        width: 480,
        content: h('div', { class: 'wd-cite-peek' }, rows),
        footer: [
          h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, '知道了'),
          h('button', { class: 'wd-btn wd-btn-primary', type: 'button', onClick: () => openMaterialRefsView() }, '去文献池'),
        ],
      })
    }

    function toggleMatPreview(kind, id) {
      if (S.transient.matPreview && S.transient.matPreview.kind === kind && S.transient.matPreview.id === id) {
        S.transient.matPreview = null
        refreshMaterialPane()
        return
      }
      S.transient.matPreview = { kind, id }
      if (kind === 'note') {
        const n = S.data.notes.find(x => x.id === id)
        if (n && n.content === undefined) {
          ensureNoteFull(id).then(note => {
            if (note && S.transient.matPreview && S.transient.matPreview.kind === 'note' && S.transient.matPreview.id === id) refreshRegion('materials')
          })
        }
      }
      refreshMaterialPane()
    }


    function matDetail(kind, it, opts = {}) {
      const body = h('div', { class: 'wd-mat-text' }, it.content === undefined ? '正在读取全文…' : (noteReadableText(noteText(it)) || '（空）'))
      const actions = [h('button', { class: 'wd-btn wd-btn-sm', onClick: () => openNoteModal(it.id) }, '打开编辑')]
      if (it.source && it.source.kind === 'file-block') actions.push(h('button', { class: 'wd-btn wd-btn-sm', title: '在原文里定位这一段（黄色标记）', onClick: () => openSourceLocateModal(it) }, ic('file', 12), '回到原文'))
      else if (it.source) actions.push(h('button', { class: 'wd-btn wd-btn-sm', onClick: () => openExternal('note', it.id) }, ic('external', 12), '在 Zotero 中打开'))
      actions.push(opts.readOnly ? null : h('button', { class: 'wd-btn wd-btn-sm wd-btn-danger', onClick: () => unlinkMaterial('note', it.id) }, '解除关联'))
      if (opts.readOnly && opts.from) actions.push(h('span', { class: 'wd-faint', title: '继承自上级节点；解除关联要去原节点' }, `来自 ${opts.from}（只读）`))
      return h('div', { class: 'wd-mat-detail' }, body, h('div', { class: 'wd-mat-actions' }, actions))
    }

    /** 读一条笔记：切到 ② 大纲右栏打开统一详情卡（③ 不再内嵌笔记详情）。 */
    function readNote(id) {
      return openDetailInBoard('note', id)
    }

    /** 这条笔记的内容是否已经出现在本章正文里（摘录块的标题，或它来源文献的引用键）。 */
    function noteCitedInDraft(chapter, note) {
      const draft = String((chapter && chapter.draft) || '')
      if (!draft.trim()) return false
      const title = String((note && note.title) || '').trim()
      if (title && draft.includes('【摘录 · ' + title)) return true
      const plain = notePlainText(noteText(note)).replace(/\s+/g, ' ')
      if (plain.length >= 6 && draft.replace(/\s+/g, ' ').includes(plain.slice(0, Math.min(plain.length, 40)))) return true
      const key = note && note.source && (note.source.itemKey || note.source.refKey)
      return !!(key && citedKeysOf(chapter).has(key))
    }

    function matItem(kind, it, opts = {}) {
      const id = it.id
      const readOnly = !!opts.readOnly
      const expanded = !!(S.transient.matPreview && S.transient.matPreview.kind === kind && S.transient.matPreview.id === id)
      const isNote = kind === 'note'
      const noteSrc = isNote ? noteSourceLabel(it) : ''
      const title = isNote ? noteCardLead(it, 90) : (it.title || it.name || '')
      const sub = isNote ? (noteSrc || noteKindLabel(it)) + (isNoteTruncated(it) ? ' · 内容异常' : '') : ''
      const preview = isNote ? noteCardPreview(it, 110) : ''
      const ch = currentChapterForLink()
      // 「用进正文没有」由正文派生，不用手工标记：笔记看摘录块标题或来源文献的 key
      const citedHere = !!ch && isNote ? noteCitedInDraft(ch, it) : false
      const canUnlink = !readOnly && !opts.noUnlink
      return h('div', { class: 'wd-mat-item' + (expanded ? ' open' : '') + (readOnly ? ' inherited' : ''), dataset: { matKind: kind, matKey: id } },
        h('div', {
          class: 'wd-mat-row' + (isNote ? ' wd-mat-note' : ''), draggable: 'true',
          title: isNote ? '点击打开这条笔记的详情（切到 ② 大纲）；拖到正文里可插入整条笔记文字' : '拖到正文里可插入这条材料',
          onClick: () => { if (isNote) readNote(id); else toggleMatPreview(kind, id) },
          onDragstart: e => startMaterialDrag(e, kind, it),
        },
          h('div', { class: 't' }, title),
          h('div', { class: 's' },
            h('span', { class: isNote ? 'wd-mat-src' : '', title: isNote ? title : undefined }, sub),
            isNote && noteAiSummaryText(it) ? h('span', { class: 'wd-mat-tag', title: '主行是 AI 生成的内容摘要' }, 'AI 摘要') : null,
            isNote && noteAiSummaryStale(it) ? h('span', { class: 'wd-mat-tag', title: '笔记内容在生成摘要后改过，可重新生成摘要' }, '摘要待更新') : null,
            opts.from ? h('span', { class: 'wd-mat-tag', title: '继承自上级节点；解除关联要去原节点' }, `来自 ${opts.from}`) : null,
            citedHere ? h('span', { class: 'wd-mat-tag', title: '这一项的摘录或引用已经写进本章正文' }, '已引') : null),
          preview ? h('div', { class: 'x' }, preview) : null,
          // 行内操作：阅读 / 插入 / 解除，悬停或键盘聚焦时出现
          h('div', { class: 'wd-mat-rowacts', onClick: e => e.stopPropagation() },
            h('button', {
              class: 'wd-iconbtn',
              title: isNote ? '打开这条笔记的详情' : expanded ? '收起预览' : '展开预览',
              'aria-label': isNote ? '打开这条笔记的详情' : '展开或收起预览',
              onClick: e => { e.stopPropagation(); if (isNote) readNote(id); else toggleMatPreview(kind, id) },
            }, ic('eye', 13)),
            h('button', {
              class: 'wd-iconbtn',
              title: '在正文光标处插入整条笔记文字（不解析 Markdown，不带摘录符号）',
              'aria-label': '插入笔记全文',
              onClick: e => { e.stopPropagation(); insertMaterial(kind, it) },
            }, ic('link', 13)),
            canUnlink ? h('button', {
              class: 'wd-iconbtn wd-danger',
              title: '从本节材料中移除（正文不动）',
              'aria-label': '解除关联',
              onClick: e => { e.stopPropagation(); unlinkMaterial(kind, id) },
            }, ic('close', 12)) : null,
          ),
        ),
        expanded ? matDetail(kind, it, opts) : null,
      )
    }

    /** 章节右栏主体（可由 refreshRegion('materials') 就地重绘）：本节规划（默认）/ 文献批注 / 注释。 */
    function buildMaterialsBody() {
      const hit = currentDraftRoot()
      const chapter = hit ? hit.node : null
      if (!chapter) return emptyState({ icon: 'rows', title: '在左侧目录选择一个章节', hint: '这里会显示这一节的写作规划。' })
      const tab = matTabNow()
      if (tab === 'ai') return buildAiChatBody(chapter)
      if (tab === 'lit') return buildLiteratureTabBody()
      if (tab === 'comments') return buildChapterCommentsBody(chapter)
      return buildMaterialsPlanBody(chapter)
    }

    function materialsHeadTitle(tab) {
      if (tab === 'ai') return 'AI 助手'
      if (tab === 'lit') return '文献批注'
      if (tab === 'plan') return '本节规划'
      return '注释'
    }
    function materialsHeadTip(tab) {
      if (tab === 'ai') return 'AI 对话：带当前章节与笔记上下文。'
      if (tab === 'lit') return '文献批注：拖动文献插入夹注；点击文献看批注，拖动批注插入结构化批注引用。'
      if (tab === 'plan') return '本节规划：找相关 + 规划正文与行内链接。'
      return '当前范围的注释'
    }
    function materialsScopeLabel(chapter, tab) {
      if (tab === 'lit') return '全部文献'
      if (tab === 'ai' && aiChatModeNow() === 'notes') return '全部笔记'
      const n = chapter && Array.isArray(chapter.children) ? chapter.children.length : 0
      return n ? `含 ${n} 个小节` : '本节'
    }
    function materialsScopeTip(chapter, tab) {
      if (tab === 'lit') return '范围：项目文献池（整本书通用）'
      if (tab === 'ai' && aiChatModeNow() === 'notes') return '范围：全部笔记（跨章节检索）'
      const n = chapter && Array.isArray(chapter.children) ? chapter.children.length : 0
      return n ? `范围：本节及全部下级（共 ${n} 个小节）` : '范围：本节（当前章节）'
    }

    function materialsPaneChildren() {
      const hit = currentDraftRoot()
      const chapter = hit ? hit.node : null
      const matTab = matTabNow()
      const isPlan = matTab === 'plan'
      const isAi = matTab === 'ai'
      const isLit = matTab === 'lit'
      const headTitle = materialsHeadTitle(matTab)
      const headTip = materialsHeadTip(matTab)
      const scopeLabel = materialsScopeLabel(chapter, matTab)
      const scopeTip = materialsScopeTip(chapter, matTab)
      const head = renderPaneHeader({
        title: headTitle, titleTitle: headTip, titleClass: 'wd-mat-title',
        scope: scopeLabel, scopeTitle: scopeTip,
        // 右栏所有页签都不再重复章节名：当前节在中间编辑区标题、左侧大纲高亮和正文小节标题里已经看得见。
        className: 'wd-side-head',
        actions: isPlan && chapter ? assistantPackButton(chapter.id) : null,
      })
      const bodyCls = 'wd-mat-body wd-scroll' + (isPlan ? ' is-plan' : '') + (isAi ? ' is-ai' : '')
      const scrollKey = 'materials-' + matTab + (isLit && S.transient.matRefKey ? '-anno' : '')
      const body = chapter
        ? h('div', { class: bodyCls, 'data-scroll-key': scrollKey, 'data-region': 'materials' }, buildMaterialsBody())
        : h('div', { class: bodyCls, 'data-scroll-key': scrollKey }, buildMaterialsBody())
      // 页签：本节规划（默认：找相关 + 规划稿）/ 文献批注（文献列表与批注引用）/ 注释
      let tabs = null
      if (chapter) {
        // 「本节规划」是规划稿而非清单，不挂数字徽标（旧徽标取挂接笔记数，易被误读成规划条数）；挂接材料数写进 title 说明
        const planN = boardPlanSections(chapter.id).reduce((sum, sec) => sum + boardColumnAll(sec.node.id).length, 0)
        const tabKey = matTab
        const commentN = commentsOf(chapter).length
        const refsN = (S.data.refs || []).length
        const tabBtn = (key, label, n, tip) => h('button', {
          class: 'wd-mat-tab' + (tabKey === key ? ' on' : ''),
          type: 'button', role: 'tab', title: tip || undefined, 'data-mat-tab': key, 'aria-selected': String(tabKey === key),
          onClick: () => {
            if (tabKey === key) return
            S.ui.matTab = key; S.transient.citePinnedKeys = []
            if (key === 'lit') { S.transient.matRefKey = ''; resetLitAnnoFilters() }
            saveUiPrefs(); refreshRegion('materials-pane')
            if (key === 'plan' && typeof writingChatsKickLoad === 'function') setTimeout(() => { try { writingChatsKickLoad() } catch { /* ignore */ } }, 0)
          },
        }, h('span', null, label), (n === '' || n === null || n === undefined) ? null : h('span', { class: 'wd-mat-tab-n' }, String(n)))
        const showLegacyAi = !(assistantV2Enabled())
        tabs = h('div', { class: 'wd-mat-tabs', role: 'tablist', 'aria-label': '章节右栏：本节规划 / 文献批注 / 注释' + (showLegacyAi ? ' / AI' : '') },
          tabBtn('plan', '本节规划', '', '本节规划：找相关 + 规划正文与行内链接（当前范围已挂 ' + planN + ' 项笔记材料）'),
          tabBtn('lit', '文献批注', refsN, '文献批注：文献池共 ' + refsN + ' 篇；拖动文献插入夹注，点击文献看批注'),
          tabBtn('comments', '注释', commentN, '本节注释（当前范围 ' + commentN + ' 条）'),
          showLegacyAi ? tabBtn('ai', 'AI', '', 'AI 对话：问这一节 / 问我的笔记') : null,
        )
      }
      return [head, tabs, body]
    }

    function renderMaterialsPane() {
      return h('aside', { class: 'wd-materials', 'data-region': 'materials-pane', style: { width: paneWidthPx('right') + 'px' } }, materialsPaneChildren())
    }

    /** 切换章节时只重绘材料列表，页签上的条数与头部上下文同步刷新（页签与头部按钮不整块重建，避免输入丢焦）。 */
    function syncMaterialsChrome() {
      const hit = currentDraftRoot()
      if (!hit || !rootEl) return
      const chapter = hit.node
      const counts = {
        plan: boardPlanSections(chapter.id).reduce((sum, sec) => sum + boardColumnAll(sec.node.id).length, 0),
        lit: (S.data.refs || []).length,
        comments: commentsOf(chapter).length,
      }
      for (const btn of rootEl.querySelectorAll('.wd-mat-tab[data-mat-tab]')) {
        const k = btn.dataset.matTab
        if (!Object.prototype.hasOwnProperty.call(counts, k)) continue
        const n = btn.querySelector('.wd-mat-tab-n')
        if (n) n.textContent = String(counts[k])
        if (k === 'plan') btn.title = '本节规划：找相关 + 规划正文与行内链接（当前范围已挂 ' + counts.plan + ' 项笔记材料）'
      }
      const tabNow = matTabNow()
      const titleEl = rootEl.querySelector('.wd-materials .wd-mat-title')
      if (titleEl) {
        const t = materialsHeadTitle(tabNow)
        titleEl.textContent = t
        titleEl.title = materialsHeadTip(tabNow)
      }
      const chip = rootEl.querySelector('.wd-materials .wd-scope-chip')
      if (chip) {
        chip.textContent = materialsScopeLabel(chapter, tabNow)
        chip.title = materialsScopeTip(chapter, tabNow)
      }
    }
