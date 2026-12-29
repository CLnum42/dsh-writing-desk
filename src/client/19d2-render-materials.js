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
      const typeLabel = typeof annoTypeLabelOf === 'function' ? annoTypeLabelOf(typeKey) : tr('lib.material.annotations')
      const color = entry.color || ''
      const quote = String(entry.quote || '').trim()
      const comment = String(entry.comment || '').trim()
      const visual = typeKey === 'image' || typeKey === 'ink'
      const quoteText = quote || (visual ? tr('lib.material.viewOriginalImageZotero', { typeKey: (typeKey === 'image' ? tr('lib.material.imageAnnotation') : tr('lib.material.handwrittenAnnotation')) }) : tr('lib.material.thisAnnotationHasNoExcerpt2'))
      const promoted = typeof promotedNoteOfAnnotation === 'function' ? promotedNoteOfAnnotation(id) : null
      return { id, book, bookId, deleted, archived, page, typeKey, typeLabel, color, quote, comment, visual, quoteText, promoted }
    }

    function litAnnoLocateBtn(m) {
      return zoteroOpenBtn({
        kind: 'annotation', id: m.bookId, annotationId: m.id, label: tr('lib.material.locateZotero'),
        title: (m.deleted ? (tr('lib.material.thisAnnotationWasDeletedZotero')) : ((m.page ? tr('lib.material.openPdfAtAnnoPage', { page: m.page, type: m.typeLabel }) : tr('lib.material.openPdfAtAnnoFallback', { type: m.typeLabel })))),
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
        if (m.deleted) rowProps.title = tr('lib.material.thisAnnotationWasDeletedZotero3')
      } else {
        rowProps.title = m.archived ? tr('home.archivedToast')
          : (board ? tr('lib.material.dragIntoPlanInsertStructured') : tr('lib.material.dragIntoBodyInsertStructured'))
        rowProps.draggable = m.archived ? null : 'true'
      }
      const metaKids = []
      if (selectMode) {
        metaKids.push(h('input', {
          type: 'checkbox', checked: selected, disabled: m.deleted,
          'aria-label': tr('lib.material.selectThisAnnotationMergingInto'),
          onChange: () => { toggleAnnoSelected(m.id, !selected); litRefresh() },
          onClick: stop,
        }))
      }
      if (m.page) metaKids.push(h('span', { class: 'wd-badge' }, `p.${m.page}`))
      metaKids.push(h('span', { class: 'wd-badge' }, m.typeLabel))
      if (inLib && entry.isNew) metaKids.push(h('span', { class: 'wd-badge wd-badge-accent' }, tr('lib.ref.added')))
      if (inLib && m.deleted) metaKids.push(h('span', { class: 'wd-badge wd-badge-err', title: tr('lib.material.thisAnnotationWasDeletedZotero2') }, tr('lib.material.deletedZotero')))

      const actKids = []
      if (inLib) {
        const convertBtn = h('button', {
          class: 'wd-btn wd-btn-sm wd-anno-convert', type: 'button', disabled: m.archived,
          dataset: { annoConvert: m.id },
          title: m.archived ? tr('home.archivedToast') : (m.promoted ? tr('lib.material.openNotePreviouslyGeneratedThis') : tr('lib.material.turnThisAnnotationIntoMy')),
          onClick: async e => {
            stop(e)
            if (m.archived || convertBtn.disabled) return
            convertBtn.disabled = true
            const ok = await convertAnnotationToNote(m.id)
            if (!ok) convertBtn.disabled = false
          },
        }, ic('note', 12), m.promoted ? tr('lib.material.openExtractedNote') : tr('lib.material.convertNote'))
        actKids.push(convertBtn)
      } else {
        const cardRef = card
        actKids.push(h('button', {
          class: 'wd-btn wd-btn-sm wd-lit-cite-btn', type: 'button',
          title: board ? tr('lib.material.insertStructuredReferenceThisAnnotation') : tr('lib.material.insertStructuredReferenceThisAnnotation2'),
          onClick: e => { stop(e); if (!m.archived) litInsertAnnoToHost(cardRef) },
        }, ic('link', 12), tr('lib.material.citations')))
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
