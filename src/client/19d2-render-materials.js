    /* ───────────────────────── 文献批注：共享外壳、卡片与滚动容器 ─────────────────────────
     * ② 大纲「素材 · 文献批注」、③ 章节「文献批注」与 ① 素材「文献批注」共用：
     *   - 固定头部（返回全部文献 + 文献信息 / 筛选）冻结在上方，只有批注列表滚动；
     *   - 批注卡片统一外壳 / 字号 / 按钮高度，「在 Zotero 中定位」在全部宿主常驻；
     *   - 宿主差异只在卡片尾部动作（①「转为笔记」；②③「引用」插入规划稿 / 正文）。 */

    function litPaneScrollKeyOf(host, refKey) {
      const base = host === 'board' ? 'org-pool-lit' : (host === 'library' ? 'lib-lit' : 'materials-lit')
      return base + (refKey ? '-anno-' + refKey : '')
    }

    function litPaneView(fixedKids, scrollEl) {
      return h('div', { class: 'wd-lit-pane', dataset: { litPane: '1' } },
        h('div', { class: 'wd-lit-fixed' }, ...(fixedKids || []).filter(Boolean)),
        scrollEl)
    }

    function litAnnoCardModel(ref, entry, card) {
      const id = String(entry.annotationId || (card && card.id) || '')
      const book = litAnnoBookOf(ref)
      const bookId = book ? String(book.id) : ''
      const deleted = entry.state === 'sourceDeleted'
      const archived = projectIsArchived()
      const page = annoPageTextOf(entry)
      const typeKey = String(entry.type || 'highlight').toLowerCase()
      const typeLabel = typeof annoTypeLabelOf === 'function' ? annoTypeLabelOf(typeKey) : '批注'
      const color = entry.color || ''
      const quote = String(entry.quote || '').trim()
      const comment = String(entry.comment || '').trim()
      const visual = typeKey === 'image' || typeKey === 'ink'
      const quoteText = quote || (visual ? `〔${typeKey === 'image' ? '图片批注' : '手写批注'}〕原图内容请在 Zotero 中查看` : '（这条批注没有摘录文字）')
      const promoted = typeof promotedNoteOfAnnotation === 'function' ? promotedNoteOfAnnotation(id) : null
      return { id, book, bookId, deleted, archived, page, typeKey, typeLabel, color, quote, comment, visual, quoteText, promoted }
    }

    function litAnnoLocateBtn(m) {
      return zoteroOpenBtn({
        kind: 'annotation', id: m.bookId, annotationId: m.id, label: '在 Zotero 中定位',
        title: m.deleted ? 'Zotero 里已删除这条批注，无法定位'
          : `在 Zotero 中打开 PDF，并跳到${m.page ? `第 ${m.page} 页` : '对应页'}这条${m.typeLabel}的位置`,
        className: 'wd-anno-locate-btn', disabled: m.deleted || m.archived || !m.bookId,
      })
    }

    function litAnnoCardNode(ref, entry, card, mode) {
      const inLib = mode === 'library'
      const m = litAnnoCardModel(ref, entry, card)
      const stop = e => { if (e && e.stopPropagation) e.stopPropagation() }
      const selectMode = inLib && !!S.transient.annoSelectMode
      const selected = selectMode && annoSelSet().has(m.id)
      const anchor = String(S.transient.annoAnchor || '') === m.id
      const board = litInBoard()
      const rowProps = {
        class: 'wd-lit-anno-entry wd-rp-card' + (inLib ? ' wd-anno-lib-row' : '')
          + (selected ? ' selected' : '') + (inLib && m.deleted ? ' is-deleted' : '') + (anchor ? ' is-anchor' : ''),
        dataset: inLib ? { litAnno: m.id, annoEntry: m.id } : { litAnno: m.id },
        style: m.color ? { borderLeftColor: m.color } : undefined,
      }
      if (inLib) {
        if (m.deleted) rowProps.title = 'Zotero 里已删除这条批注；清理前先保留在这里'
      } else {
        rowProps.title = m.archived ? '项目已归档，当前为只读'
          : (board ? '拖动到规划稿插入结构化批注引用；点「引用」也能插入' : '拖动到正文插入结构化批注引用；点「引用」也能插入')
        rowProps.draggable = m.archived ? null : 'true'
      }
      const metaKids = []
      if (selectMode) {
        metaKids.push(h('input', {
          type: 'checkbox', checked: selected, disabled: m.deleted,
          'aria-label': '选择这条批注（用于合并为阅读小结）',
          onChange: () => { toggleAnnoSelected(m.id, !selected); litRefresh() },
          onClick: stop,
        }))
      }
      if (m.page) metaKids.push(h('span', { class: 'wd-badge' }, `p.${m.page}`))
      metaKids.push(h('span', { class: 'wd-badge' }, m.typeLabel))
      if (inLib && entry.isNew) metaKids.push(h('span', { class: 'wd-badge wd-badge-accent' }, '新增'))
      if (inLib && m.deleted) metaKids.push(h('span', { class: 'wd-badge wd-badge-err', title: 'Zotero 里已经删掉这条批注；清理前先保留在这里' }, 'Zotero 已删除'))

      const actKids = []
      if (inLib) {
        const convertBtn = h('button', {
          class: 'wd-btn wd-btn-sm wd-anno-convert', type: 'button', disabled: m.archived,
          dataset: { annoConvert: m.id },
          title: m.archived ? '项目已归档，当前为只读' : (m.promoted ? '打开之前从这条批注提炼的笔记' : '把这条批注提炼为一条「我的笔记」（引文 + 出处已带好，可原地继续写）'),
          onClick: async e => {
            stop(e)
            if (m.archived || convertBtn.disabled) return
            convertBtn.disabled = true
            const ok = await convertAnnotationToNote(m.id)
            if (!ok) convertBtn.disabled = false
          },
        }, ic('note', 12), m.promoted ? '打开已提炼的笔记' : '转为笔记')
        actKids.push(convertBtn)
      } else {
        const cardRef = card
        actKids.push(h('button', {
          class: 'wd-btn wd-btn-sm wd-lit-cite-btn', type: 'button',
          title: board ? '在规划稿光标处插入这条批注的结构化引用' : '在正文光标处插入这条批注的结构化引用',
          onClick: e => { stop(e); if (!m.archived) litInsertAnnoToHost(cardRef) },
        }, ic('link', 12), '引用'))
      }
      actKids.push(litAnnoLocateBtn(m))

      const row = h('div', rowProps,
        !inLib && !m.archived ? h('span', { class: 'wd-drag-handle', 'aria-hidden': 'true' }, ic('grip', 14)) : null,
        h('div', { class: 'wd-rp-main' },
          h('div', { class: 'wd-lit-anno-quote' }, m.quoteText),
          m.comment && !m.quote.includes(m.comment) ? h('div', { class: 'wd-lit-anno-comment' }, m.comment) : null,
          h('div', { class: 'wd-lit-anno-foot wd-rp-foot' },
            metaKids.length ? h('div', { class: 'wd-lit-anno-badges wd-rp-meta' }, ...metaKids) : h('span', { class: 'grow' }),
            h('div', { class: 'wd-lit-anno-acts wd-rp-acts' }, ...actKids),
          ),
        ),
      )
      if (!inLib && !m.archived) {
        row.addEventListener('dragstart', e => { try { row.classList.add('dragging'); startMaterialDrag(e, 'annotation', card) } catch { /* ignore */ } })
        row.addEventListener('dragend', () => { try { row.classList.remove('dragging') } catch { /* ignore */ } })
      }
      return row
    }
