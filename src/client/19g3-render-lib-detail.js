/* —— 批注笔记（每篇 Zotero 文献一条只读派生笔记）：右侧只读详情卡 —— */

    /** 打开批注笔记前：换篇时清掉上一篇的条目筛选 / 多选；顺手清掉「新增」标记（服务端 seen + 本地乐观更新）。 */
    function openAnnotationBookPrep(note) {
      S.ui.annoDetailColor = ''
      S.ui.annoDetailType = ''
      S.transient.annoSelectMode = false
      if (S.transient.annoSel && S.transient.annoSel.clear) S.transient.annoSel.clear()
      if (!note || !S.data.project) return
      const fresh = Array.isArray(note.annotations) && note.annotations.some(e => e && e.isNew)
      if (!fresh) return
      for (const e of note.annotations) if (e && e.isNew) delete e.isNew
      const cached = S.cache.noteFull && S.cache.noteFull[note.id]
      if (cached && Array.isArray(cached.annotations)) for (const e of cached.annotations) if (e && e.isNew) delete e.isNew
      if (S.transient.libListRefresh) { try { S.transient.libListRefresh() } catch { /* ignore */ } }
      try { annoBookSeenRequest(S.data.project.id, note.id).catch(() => {}) } catch { /* ignore */ }
    }

    /** 重新取回这篇批注笔记并刷新清单与详情（同步 / 清理后用）。 */
    async function reloadAnnotationBook(noteId) {
      if (!S.data.project || !noteId) return
      try {
        const r = await noteFullRequest(S.data.project.id, noteId)
        const full = r && r.note
        if (full) {
          S.cache.noteFull = { [noteId]: full }
          updateNoteSummary(noteId, full)
        }
      } catch { /* ignore */ }
      if (S.transient.libListRefresh) { try { S.transient.libListRefresh() } catch { /* ignore */ } }
      refreshRegion('lib')
    }

    /** 重新同步这篇文献的批注：先对账（只读）→ 作者确认 → 写入（写前自动备份）。 */
    async function syncAnnotationBookNow(note) {
      if (!S.data.project || !note) return
      if (projectIsArchived()) { toast('项目已归档，当前为只读；取消归档后才能同步批注', 'warn'); return }
      const pid = S.data.project.id
      const itemKey = (note.source && note.source.itemKey) || ''
      if (!itemKey) { toast('这篇批注笔记没有关联文献，无法与 Zotero 同步', 'warn'); return }
      try {
        const chk = await annoSyncCheckRequest(pid, { itemKeys: [itemKey] })
        const hit = chk && Array.isArray(chk.items) ? chk.items[0] : null
        if (!hit) {
          await reloadAnnotationBook(note.id)
          toast('已是最新：Zotero 里的批注没有变化')
          return
        }
        const added = (hit.added || []).length
        const changed = (hit.changed || []).length
        const removed = (hit.removed || []).length
        const restored = (hit.restored || []).length
        const parts = []
        if (added) parts.push(`新增 ${added} 条`)
        if (changed) parts.push(`有更新 ${changed} 条`)
        if (removed) parts.push(`Zotero 已删除 ${removed} 条`)
        if (restored) parts.push(`恢复 ${restored} 条`)
        const ok = await confirmDialog({
          title: '同步这篇文献的批注',
          message: `Zotero 与批注笔记有差异：${parts.join('、') || '内容有变化'}。\n\n确认后把差异写入批注笔记（写前自动备份；Zotero 已删除的会先标为「Zotero 已删除」，不立即抹掉）。`,
          confirmText: '同步',
        })
        if (!ok) return
        const res = await annoSyncApplyRequest(pid, { decisions: [{ itemKey, add: true, update: true }] })
        await reloadAnnotationBook(note.id)
        const firstErr = res && Array.isArray(res.errors) && res.errors[0]
        if (firstErr) toast(`同步未全部完成：${firstErr.message || firstErr}`, 'err')
        else toast(`已同步：${parts.join('、') || '已更新'}`)
      } catch (e) {
        toast('同步批注失败：' + ((e && e.message) || String(e)), 'err')
      }
    }

    /** 清理「Zotero 已删除」的条目（整篇批注笔记保留，写前备份）。 */
    async function cleanupAnnotationBook(note) {
      if (!S.data.project || !note) return
      if (projectIsArchived()) { toast('项目已归档，当前为只读；取消归档后才能清理', 'warn'); return }
      const st = annoBookStats(note)
      if (!st.deleted) { toast('没有可清理的已删除批注'); return }
      const ok = await confirmDialog({
        title: '清理已删除的批注',
        message: `这篇文献里有 ${st.deleted} 条批注在 Zotero 里已删除。清理只从批注笔记里移除这些条目（写前备份），整篇批注笔记保留。`,
        confirmText: `清理 ${st.deleted} 条`, danger: true,
      })
      if (!ok) return
      try {
        const r = await annoBookCleanupRequest(S.data.project.id, note.id)
        await reloadAnnotationBook(note.id)
        toast(`已清理 ${r && typeof r.removed === 'number' ? r.removed : st.deleted} 条已删除批注`)
      } catch (e) {
        toast('清理失败：' + ((e && e.message) || String(e)), 'err')
      }
    }

    function annoEntryCard(book, entry, opts = {}) {
      const id = String(entry.annotationId || '')
      const card = annoCardOf(book, entry)
      const color = entry.color || ''
      const typeKey = String(entry.type || 'highlight').toLowerCase()
      const typeLabel = annoTypeLabelOf(typeKey)
      const page = entry.page == null || entry.page === '' ? '' : String(entry.page)
      const deleted = entry.state === 'sourceDeleted'
      const prom = promotedNoteOfAnnotation(id)
      const selected = annoSelSet().has(id)
      const anchor = opts.anchor === id
      const selectMode = !!S.transient.annoSelectMode
      const quote = String(entry.quote || '').trim()
      const comment = String(entry.comment || '').trim()
      const tags = Array.isArray(entry.tags) ? entry.tags : []
      const archived = projectIsArchived()

      const cb = selectMode
        ? h('input', {
          type: 'checkbox', checked: selected, title: '选择这条批注（用于合并为阅读小结）', 'aria-label': '选择这条批注',
          onChange: () => { toggleAnnoSelected(id, !selected); refreshRegion('lib') },
          onClick: e => { e.stopPropagation() },
        })
        : null
      const visual = typeKey === 'image' || typeKey === 'ink'
      const visualLabel = typeKey === 'image' ? '图片批注' : '手写批注'
      const quoteText = quote || (visual ? `〔${visualLabel}〕原图内容请在 Zotero 中查看` : (comment ? '（无摘录文字）' : '（这条批注没有文字内容）'))
      const quoteEl = h('div', { class: 'wd-anno-entry-quote' + (visual && !quote ? ' is-visual' : ''), style: { borderLeftColor: color || 'var(--wd-border)' } }, quoteText)
      const zoteroBtn = zoteroOpenBtn({
        kind: 'annotation', id: book.id, annotationId: id, label: deleted ? 'Zotero 已删除' : '在 Zotero 中定位', icon: 'book',
        className: 'wd-anno-entry-open', disabled: deleted,
        ariaLabel: `在 Zotero 中打开并定位这条${typeLabel}的位置`,
        title: deleted ? '这条批注在 Zotero 里已删除，无法定位' : `在 Zotero 中打开 PDF，并跳转到${page ? `第 ${page} 页` : '对应页'}这条${typeLabel}的位置`,
      })
      const convertBtn = h('button', {
        class: 'wd-btn wd-btn-sm wd-anno-convert', type: 'button', disabled: archived,
        title: archived ? '项目已归档，当前为只读' : (prom ? `已经提炼成笔记「${prom.title || '未命名笔记'}」；点击打开它继续写` : '新建一条自己的笔记：带入这段原文、来源和页码，并留出「我的判断」供你写作'),
        dataset: { action: 'convert-annotation' },
        onClick: async e => {
          if (e && e.stopPropagation) e.stopPropagation()
          if (convertBtn.disabled) return
          convertBtn.disabled = true
          const ok = await convertAnnotationToNote(id)
          if (!ok) convertBtn.disabled = false
        },
      }, ic('note', 13), prom ? '打开已提炼的笔记' : '转为笔记')

      const row = h('div', {
        class: 'wd-anno-entry' + (anchor ? ' is-anchor' : '') + (selected ? ' selected' : '') + (deleted ? ' is-deleted' : '') + (archived || deleted ? ' is-static' : ''),
        dataset: { annoEntry: id },
        draggable: archived || deleted ? null : 'true',
        title: archived ? 'Zotero 批注（只读）' : deleted ? 'Zotero 里已删除的批注（只读；清理后才会移走）' : '可拖进 ② 大纲的本节规划插入批注引用',
      })
      row.appendChild(h('div', { class: 'wd-anno-entry-head' },
        cb,
        color ? h('span', { class: 'wd-anno-dot' }, colorSwatch(color, 9)) : null,
        page ? h('span', { class: 'wd-badge' }, `p.${page}`) : null,
        h('span', { class: 'wd-badge' }, typeLabel),
        entry.isNew ? h('span', { class: 'wd-badge wd-badge-accent', title: '上次同步新增、还没看过' }, '新增') : null,
        deleted ? h('span', { class: 'wd-badge wd-badge-err', title: 'Zotero 里已删除；清理后才会从本笔记移走' }, 'Zotero 已删除') : null,
        h('span', { class: 'grow' }),
        ...tags.map(t => h('span', { class: 'wd-note-tag' }, '#' + t)),
      ))
      row.appendChild(quoteEl)
      if (comment && !quote.includes(comment)) row.appendChild(h('div', { class: 'wd-anno-entry-comment' }, '批注：' + comment))
      row.appendChild(h('div', { class: 'wd-anno-entry-foot' },
        convertBtn,
        zoteroBtn,
        prom ? h('button', {
          class: 'wd-linkbtn wd-anno-promoted-link', type: 'button', title: '打开已提炼的笔记',
          onClick: e => { if (e && e.stopPropagation) e.stopPropagation(); openLibDetail('note', prom.id) },
        }, '已提炼：' + (prom.title || '未命名笔记')) : null,
      ))
      if (!archived && !deleted && row.addEventListener) {
        row.addEventListener('dragstart', e => {
          try { row.classList.add('dragging'); startMaterialDrag(e, 'annotation', card) } catch { /* ignore */ }
        })
        row.addEventListener('dragend', () => { try { row.classList.remove('dragging') } catch { /* ignore */ } })
      }
      return row
    }

    function renderAnnotationBookDetail(backLabel = '批注笔记', noteArg = null, headHost = null, onBack = null) {
      const backFn = typeof onBack === 'function' ? onBack : closeLibDetail
      const note = noteArg || (() => { const d = S.ui.libDetail; return d && d.id ? (S.data.notes || []).find(n => n.id === d.id) : null })()
      if (!note) return null
      if (!isAnnotationBook(note)) {
        // 旧逐条批注笔记（尚未迁移的极端情况）：按单条批注卡呈现
        return h('div', { class: 'wd-lib-detail wd-anno-detail', 'data-detail-kind': 'annotation' },
          headHost ? null : h('div', { class: 'wd-lib-detail-head wd-anno-head' },
            renderPaneTitleBack(backLabel || '批注', () => backFn()),
            h('button', { class: 'wd-iconbtn wd-note-close-btn', title: '关闭（Esc）', 'aria-label': '关闭批注', onClick: () => backFn() }, ic('close', 14)),
          ),
          h('div', { class: 'wd-lib-detail-body col wd-anno-detail-body' },
            h('div', { class: 'wd-anno-quote' }, noteReadableText(noteText(note)) || '（这条批注没有文字内容）'),
            h('div', { class: 'wd-form-hint' }, '这条旧格式批注在下次打开项目时会自动并入所属文献的批注笔记。'),
          ),
        )
      }
      const entries = Array.isArray(note.annotations) ? note.annotations : []
      const st = annoBookStats(note)
      const archived = projectIsArchived()
      const itemKey = (note.source && note.source.itemKey) || ''
      const work = annoWorkLabel({ source: note.source || {}, title: note.title })
      const color = S.ui.annoDetailColor
      const type = S.ui.annoDetailType
      const sel = annoSelSet()
      // 多选集合只保留本篇仍存在的条目，避免切篇后残留把「合并为阅读小结」算错
      for (const id of [...sel]) if (!entries.some(e => e && e.annotationId === id)) sel.delete(id)

      const shown = entries.filter(e => {
        if (!e) return false
        if (color && (e.color || '') !== (color === 'none' ? '' : color)) return false
        if (type && String(e.type || 'highlight').toLowerCase() !== type) return false
        return true
      })
      const colors = [...new Set(entries.map(e => e.color || 'none'))].filter(Boolean)
      const types = [...new Set(entries.map(e => String(e.type || 'highlight').toLowerCase()))]

      const workEl = itemKey
        ? zoteroOpenBtn({ kind: 'ref', id: itemKey, label: work, title: '在 Zotero 中打开这篇文献：' + work, className: 'wd-anno-worklink' })
        : h('span', { class: 'wd-anno-detail-work', title: work }, work)
      const headNodes = [
        h('div', { class: 'wd-note-headmeta' },
          workEl,
          note.updatedAt ? h('span', { class: 'wd-note-updated', title: '最近更新：' + fmtTime(note.updatedAt) }, fmtDayShort(note.updatedAt) || '今天') : null,
        ),
      ]
      if (headHost) appendChildren(headHost, headNodes)
      const headRow = headHost ? null : h('div', { class: 'wd-lib-detail-head wd-anno-head' },
        renderPaneTitleBack(backLabel || '批注笔记', () => backFn()),
        ...headNodes,
        h('button', { class: 'wd-iconbtn wd-note-close-btn', title: '关闭（Esc）', 'aria-label': '关闭批注笔记', onClick: () => backFn() }, ic('close', 14)),
      )

      const pick = (fn) => { fn(); refreshRegion('lib') }
      const meta = h('div', { class: 'wd-note-meta wd-anno-meta' },
        h('span', { class: 'wd-badge wd-badge-accent', title: '每篇 Zotero 文献一条只读派生笔记；要整理请「转为笔记」' }, '批注笔记'),
        h('span', { class: 'wd-badge' }, `${st.active} 条批注`),
        st.deleted ? h('span', { class: 'wd-badge wd-badge-err' }, `${st.deleted} 条已删除`) : null,
        st.syncedAt ? h('span', { class: 'wd-note-updated' }, `同步于 ${fmtTime(st.syncedAt)}`) : null,
      )
      const tools = h('div', { class: 'wd-anno-book-tools' })
      if (entries.length >= 2 && !archived) {
        tools.appendChild(h('button', {
          class: 'wd-btn wd-btn-sm' + (S.transient.annoSelectMode ? ' is-on' : ''), type: 'button',
          title: '勾选多条批注，合并为一条「阅读小结」笔记',
          onClick: () => pick(() => {
            S.transient.annoSelectMode = !S.transient.annoSelectMode
            if (!S.transient.annoSelectMode && sel.clear) sel.clear()
          }),
        }, ic('select', 13), S.transient.annoSelectMode ? '退出选择' : '选择条目'))
      }
      if (colors.length >= 2) {
        tools.appendChild(h('button', {
          class: 'wd-colorpick' + (color ? '' : ' on'), type: 'button', title: '看全部颜色的批注',
          onClick: () => pick(() => { S.ui.annoDetailColor = '' }),
        }, '全部颜色'))
        for (const c of colors) {
          tools.appendChild(h('button', {
            class: 'wd-colorpick' + (color === c ? ' on' : ''), type: 'button', title: `只看${c === 'none' ? '无颜色' : colorLabel(c)}的批注`,
            onClick: () => pick(() => { S.ui.annoDetailColor = color === c ? '' : c }),
          }, c === 'none' ? null : colorSwatch(c, 10), h('span', { class: 'wd-colorpick-n' }, colorLabel(c === 'none' ? '' : c))))
        }
      }
      if (types.length >= 2) {
        tools.appendChild(libSelect([['', '全部类型'], ...types.map(t => [t, annoTypeLabelOf(t)])], type || '', '按批注类型筛选', v => pick(() => { S.ui.annoDetailType = v })))
      }

      const selCount = [...sel].length
      const selBar = S.transient.annoSelectMode
        ? h('div', { class: 'wd-anno-selbar' },
          h('span', { class: 'wd-anno-selbar-n' }, `已选 ${selCount} 条`),
          h('span', { class: 'grow' }),
          h('button', {
            class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', disabled: selCount < 2,
            title: selCount < 2 ? '至少勾选 2 条批注才能合并为阅读小结' : '把选中的批注合并成一条阅读小结笔记（先预览、确认后写入）',
            dataset: { annoSummaryRun: '1' },
            onClick: () => { try { runAnnoReadingSummary() } catch { /* ignore */ } },
          }, ic('spark', 13), '合并为阅读小结'),
        )
        : null

      const anchorId = S.transient.annoAnchor
      const listHost = h('div', { class: 'wd-anno-list' },
        shown.length
          ? shown.map(e => annoEntryCard(note, e, { anchor: anchorId }))
          : emptyState({ compact: true, title: entries.length ? '当前筛选下没有批注' : '这篇文献还没有批注条目' }),
      )
      const detailEl = h('div', { class: 'wd-lib-detail wd-anno-detail wd-anno-book-detail', 'data-detail-kind': 'annotation-book', dataset: { annoBook: note.id, annoItemKey: itemKey } },
        headRow,
        h('div', { class: 'wd-lib-detail-body col wd-anno-detail-body' },
          meta,
          tools,
          selBar,
          listHost,
          h('div', { class: 'wd-form-hint wd-anno-detail-hint' },
            '这是 Zotero 阅读痕迹的只读快照：可拖进规划稿作为批注引用，或挑一条「转为笔记」写自己的判断；每条批注点「在 Zotero 中定位」可跳回原文页面并选中对应位置。'),
        ),
        h('div', { class: 'wd-lib-detail-foot wd-anno-foot' },
          materialAskButton('note', note.id, '就这篇批注笔记问助手：把文献题名与批注放进「仅这一轮」'),
          h('button', {
            class: 'wd-btn wd-btn-sm wd-anno-sync-btn', type: 'button', disabled: archived || !itemKey,
            title: archived ? '项目已归档，当前为只读' : '重新读取 Zotero 里这篇文献的批注：先核对差异，确认后才写入（写前备份）',
            dataset: { annoSync: '1' },
            onClick: () => { void syncAnnotationBookNow(note) },
          }, ic('refresh', 13), '同步批注'),
          st.deleted
            ? h('button', {
              class: 'wd-btn wd-btn-sm wd-anno-cleanup-btn', type: 'button', disabled: archived,
              title: `清理 ${st.deleted} 条在 Zotero 里已删除的批注（写前备份，整篇笔记保留）`,
              dataset: { annoCleanup: '1' },
              onClick: () => { void cleanupAnnotationBook(note) },
            }, ic('trash', 13), `清理已删除（${st.deleted}）`)
            : null,
          h('span', { class: 'grow' }),
          zoteroOpenBtn({ kind: 'note', id: note.id, label: '在 Zotero 中打开文献', title: '在 Zotero 中打开这篇文献的条目页', className: 'wd-zlink-lg wd-anno-open-btn' }),
        ),
      )
      if (anchorId && listHost && typeof listHost.querySelector === 'function') {
        setTimeout(() => {
          try {
            const el = rootEl && rootEl.querySelector ? rootEl.querySelector('[data-anno-entry="' + anchorId + '"]') : null
            if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'center' })
          } catch { /* ignore */ }
        }, 30)
      }
      return detailEl
    }

    /* —— 文献：右侧详情 —— */

    /** 文献详情里的批注笔记入口：有 → 名称 / 条数 / 同步时间 + 打开 + 同步此篇；没有（未生成或已删除）→ 生成批注笔记（手动确认，不自动重建）。 */
    function refAnnotationBlock(ref) {
      const key = String((ref && ref.key) || '')
      if (!key) return null
      const archived = projectIsArchived()
      const book = (annotationBooks() || []).find(b => b && b.source && b.source.itemKey === key) || null
      if (!book) {
        return h('div', { class: 'wd-ref-anno', dataset: { refAnno: 'none' } },
          h('div', { class: 'wd-ref-anno-main' },
            h('span', { class: 'wd-ref-anno-label' }, '批注笔记：'),
            h('span', { class: 'wd-form-hint' }, '这篇文献还没有批注笔记（未生成，或已删除）。'),
          ),
          h('button', {
            class: 'wd-btn wd-btn-sm', type: 'button', disabled: archived, dataset: { refAnnoGenerate: key },
            title: archived ? '项目已归档，当前为只读' : '读取 Zotero 里这篇文献的批注，核对后生成一条批注笔记（已删除的不会自动重建，需要点这里确认）',
            onClick: () => { try { openAnnotationSyncModal({ itemKeys: [key], emptyHint: '这篇文献在 Zotero 里没有可生成批注笔记的批注（只收有文字或评论的高亮 / 下划线 / 删除线 / 笔记）。' }) } catch { /* ignore */ } },
          }, ic('refresh', 13), '生成批注笔记'),
        )
      }
      const st = annoBookStats(book)
      const metaParts = [`${st.active} 条`]
      if (st.deleted) metaParts.push(`${st.deleted} 条已删除`)
      if (st.fresh) metaParts.push(`新增 ${st.fresh} 条`)
      if (st.syncedAt) metaParts.push(`同步于 ${fmtTime(st.syncedAt)}`)
      return h('div', { class: 'wd-ref-anno', dataset: { refAnno: book.id } },
        h('div', { class: 'wd-ref-anno-main' },
          h('span', { class: 'wd-ref-anno-label' }, '批注笔记：'),
          h('button', {
            class: 'wd-linkbtn wd-ref-anno-link', type: 'button', dataset: { refAnnoOpen: book.id },
            title: '打开这篇文献的批注笔记',
            onClick: () => { void openLibDetail('note', book.id) },
          }, book.title || '批注笔记'),
          h('span', { class: 'wd-ref-anno-meta' }, metaParts.join(' · ')),
        ),
        h('button', {
          class: 'wd-btn wd-btn-sm', type: 'button', disabled: archived, dataset: { refAnnoSync: key },
          title: archived ? '项目已归档，当前为只读' : '重新读取 Zotero 里这篇文献的批注：先核对差异，确认后才写入（写前备份）',
          onClick: () => { void syncAnnotationBookNow(book) },
        }, ic('refresh', 13), '同步此篇批注'),
      )
    }

    function renderRefDetail(refKey, backLabel = '列表', headHost = null, onBack = null) {
      const backFn = typeof onBack === 'function' ? onBack : closeLibDetail
      const ref = S.data.refs.find(r => r.key === refKey)
      if (!ref) { S.ui.libDetail = null; return null }
      const authors = (ref.creators || []).map(refCreatorDisplayLine).filter(Boolean).join('; ')
      const row = (k, v) => (v ? h('div', { class: 'row' }, h('span', { class: 'k' }, k), String(v)) : null)
      const nodes = refTreeNodes()
      const collPaths = (Array.isArray(ref.collectionKeys) ? ref.collectionKeys : []).map(k => refCollectionPath(k, nodes)).filter(Boolean)
      const ovFields = ref.localOverrides ? Object.keys(ref.localOverrides) : []
      // 返回已并入外层面板头标题（renderPaneHeader onTitleClick），这里不再另设返回箭头；没有宿主时退回内层头部
      const headRow = headHost ? null : h('div', { class: 'wd-lib-detail-head' },
        renderPaneTitleBack(backLabel || '列表', () => backFn()),
        h('button', { class: 'wd-iconbtn', title: '关闭（Esc）', 'aria-label': '关闭文献详情', onClick: () => backFn() }, ic('close', 14)),
      )
      return h('div', { class: 'wd-lib-detail', 'data-detail-kind': 'ref' },
        headRow,
        h('div', { class: 'wd-lib-detail-body wd-refdetail' },
          ref.status === 'leftProject' ? h('div', { class: 'wd-form-hint', title: '文献仍在 Zotero，只是不在本项目绑定的集合中' }, '已移出项目集合；记录与引用保留，移回后下次同步自动恢复。') : null,
          ref.status === 'missing' ? h('div', { class: 'wd-form-hint', style: { color: 'var(--wd-error)' } }, 'Zotero 里已查不到；记录与引用保留，恢复条目后下次同步自动恢复。') : null,
          ovFields.length ? h('div', { class: 'wd-form-hint' }, '本地已修正：' + ovFields.map(f => REF_OVERRIDE_LABELS[f] || f).join('、') + '；引用与导出以修正值为准，清空可恢复。') : null,
          ref.attachmentChangedAt ? h('div', { class: 'wd-form-hint' }, '附件已变更：' + (({ replaced: 'PDF 附件已更换；旧批注打开定位可能失效，建议核验已导入批注。', removed: '附件已移除；旧批注的打开链接可能失效，请核对。', modified: '附件有变，已导入批注的页码可能偏移，请核对。', added: '新增了附件；已导入的批注与截图不受影响。' })[ref.attachmentChangeKind] || '附件有变化，请核对批注位置。')) : null,
          refAnnotationBlock(ref),
          row('标题：', ref.title),
          row('作者：', authors),
          row('年份：', fmtRefDate(ref.date)),
          row('来源：', ref.publication || ref.publisher),
          row('卷期页：', [ref.volume, ref.issue, ref.pages].filter(Boolean).join(' / ')),
          row('类型：', refTypeLabel(ref.itemType)),
          row('DOI：', ref.DOI),
          row('Zotero 键：', ref.key),
          row('所属集合：', collPaths.join('；')),
          row('标签：', (ref.tags || []).join('；')),
          ref.abstractNote ? h('div', { class: 'row', style: { marginTop: '8px' } }, h('span', { class: 'k' }, '摘要：'), h('div', null, ref.abstractNote)) : null,
        ),
        h('div', { class: 'wd-lib-detail-foot' },
          materialAskButton('ref', ref.key, '就这篇文献问助手：打开助手并把文献题名与摘要放进「仅这一轮」'),
          h('button', { class: 'wd-btn wd-btn-sm', type: 'button', title: '修正这篇文献在写作台里的引用字段（不会写回 Zotero）', onClick: () => openRefOverrideModal(ref) }, ic('pen', 13), ovFields.length ? `修正引用字段（${ovFields.length}）` : '修正引用字段'),
          h('span', { class: 'grow' }),
          zoteroOpenBtn({ kind: 'ref', id: ref.key, label: '在 Zotero 中打开', title: '在 Zotero 中打开这篇文献', className: 'wd-zlink-lg' }),
        ),
      )
    }
