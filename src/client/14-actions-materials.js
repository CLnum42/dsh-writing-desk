    /* ───────────────────────── actions: chapter materials (notes / files / refs) ───────────────────────── */

    /** Group label for the picker: notes by their Zotero source item, files by kind. */
    function materialGroupLabel(kind, it) {
      if (kind === 'file') return kindLabel(it.kind)
      const src = it.source
      if (src && src.itemKey) {
        const ref = S.data.refs.find(r => r.key === src.itemKey)
        return (ref && ref.title) || tr('lib.material.itemKeyLabel', { key: src.itemKey })
      }
      return tr('lib.noteSource.localNote')
    }

    /** 批注摘录文本（拖入大纲 / 正文时插入的引文正文）。 */
    function annotationQuoteText(n) {
      if (!n) return ''
      const raw = noteText(n)
      let plain = ''
      try { plain = noteReadableText(raw)} catch { plain = notePlainText(raw) }
      return String(plain || '').replace(/^>\s/gm, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
    }

    /** 批注对应的文献引用：key = Zotero 条目 key（文献未收录时为空串），locator = 页码；preview 为展示用引文串。 */
    function annotationCitationFor(n) {
      const src = (n && n.source) || {}
      const rawKey = String(src.itemKey || '').trim()
      const page = Number(src.page)
      const locator = Number.isFinite(page) && page > 0 ? String(page) : ''
      const refs = (S.data.refs || []).filter(r => r && r.key)
      const hasRef = !!(rawKey && refs.some(r => r.key === rawKey && r.status !== 'missing'))
      let preview = ''
      if (hasRef) {
        try {
          const styleKey = S.data.project && S.data.project.citationStyle === 'apa' ? 'apa' : 'gb7714'
          const opts = { styleKey, language: writingLanguageIsEnglish() ? 'en' : 'zh', refs, numbers: (buildCitationNumberMap(S.data.outline || [])) }
          preview = formatCitationPreview(rawKey, { ...opts, locator })
          // 右栏预览不显示待编号的 [?]：GB/T 项目里还没被正文引用过的文献改用作者—年份预览
          if (preview.includes('[?]')) preview = formatCitationPreview(rawKey, { ...opts, styleKey: 'apa', locator })
        } catch { preview = '' }
      }
      return { key: hasRef ? rawKey : '', locator, preview, hasRef }
    }

    /** 会话纯文本（拖入大纲时插入）：只取用户与助手消息，按「我：… / 助手：…」分段。 */
    function chatSessionInsertText(session) {
      const msgs = session && Array.isArray(session.messages) ? session.messages : []
      const out = []
      for (const m of msgs) {
        if (!m) continue
        const role = m.role === 'user' ? tr('lib.material.me') : m.role === 'assistant' ? tr('shell.assistantLabel') : ''
        if (!role) continue
        const raw = String(m.content == null ? '' : m.content).trim()
        if (!raw) continue
        let text = raw
        try { text = noteReadableText(raw) || raw } catch { /* ignore */ }
        if (text) out.push(`${role}：${text}`)
      }
      return out.join('\n\n').replace(/\n{3,}/g, '\n\n').trim()
    }

    /** 拖进正文 / 行内「插入」时写入正文的文本：文献插引用标记，笔记 / 批注 / 对话 / 资料插纯文字。 */
    function materialInsertText(kind, it) {
      if (kind === 'ref') return `[[cite:${it.key}]]`
      if (kind === 'note') {
        const raw = noteText(it)
        let plain = ''
        try { plain = noteReadableText(raw) } catch { plain = notePlainText(raw) }
        return String(plain || '').replace(/^>\s/gm, '').replace(/\n{3,}/g, '\n\n').trim()
      }
      if (kind === 'annotation') {
        const quote = annotationQuoteText(it)
        const cite = annotationCitationFor(it)
        return String(cite.preview ? `${quote} ${cite.preview}` : quote).trim()
      }
      if (kind === 'chat') return chatSessionInsertText(it)
      return String(it.name || '').trim()
    }

    const MATERIAL_DRAG_META = {
      ref: { labelKey: 'lib.material.dragRef', icon: 'book' },
      note: { labelKey: 'lib.material.dragNote', icon: 'note' },
      annotation: { labelKey: 'lib.material.dragAnnotation', icon: 'comment' },
      chat: { labelKey: 'lib.material.dragChat', icon: 'spark' },
      file: { labelKey: 'lib.material.dragFile', icon: 'file' },
    }

    /** 右栏卡片拖拽时的统一纸签文案：类型 + 当前项短标题（最多 18 字）。 */
    function materialDragSpec(kind, it) {
      const meta = MATERIAL_DRAG_META[kind] || { labelKey: 'lib.material.dragMaterial', icon: 'link' }
      let label = ''
      if (kind === 'note') label = noteLinkLabel(it, 18)
      else if (kind === 'annotation') {
        let quote = ''
        try { quote = annotationQuoteText(it) || '' } catch { quote = '' }
        label = clipNoteText(quote || (it && it.title) || tr('lib.material.annotations'), 18)
      } else if (kind === 'chat') label = clipNoteText((it && it.title) || tr('lib.material.newChat'), 18)
      else if (kind === 'ref') label = clipNoteText((it && (it.title || it.key)) || tr('lib.material.references'), 18)
      else if (kind === 'file') label = clipNoteText((it && it.name) || tr('lib.material.files'), 18)
      else label = clipNoteText((it && (it.title || it.name)) || '', 18)
      return { kind, label, icon: meta.icon, typeLabel: tr(meta.labelKey) }
    }

    /** Drag a material into the draft: refs insert a citation, notes insert the full plain text, files insert the file name.
     * opts.effectAllowed：③ 右栏规划里的笔记链接既要能拖进正文（copy），又要在规划内调序（move），传 'copyMove'。 */
    function startMaterialDrag(e, kind, it, opts = {}) {
      if (!e.dataTransfer) return
      const text = materialInsertText(kind, it)
      e.dataTransfer.effectAllowed = (opts && opts.effectAllowed) || 'copy'
      e.dataTransfer.setData('text/plain', text)
      const id = kind === 'ref' ? it.key : it.id
      try { e.dataTransfer.setData('application/x-wd-material', JSON.stringify({ kind, id })) } catch { /* ignore */ }
      try { setWDDragGhost(e, materialDragSpec(kind, it)) } catch { /* ignore */ }
      try {
        S.transient.dragMaterial = { kind, id }
        if (e.currentTarget && e.currentTarget.addEventListener) {
          e.currentTarget.addEventListener('dragend', () => {
            S.transient.dragMaterial = null
            clearWDDragGhost()
            hideMaterialDropCaret()
          }, { once: true })
        }
      } catch { /* ignore */ }
    }

    /** 行内「插入」：在正文光标处插入引用节点 / 纯文字（光标不在正文时追加到本章末尾）。 */
    function insertMaterial(kind, it) {
      const hit = findChapter(S.data.outline, S.ui.selectedChapterId)
      if (!hit) { toast(tr('lib.ref.selectSectionFirst'), 'warn'); return }
      if (kind === 'ref') { insertCitation(it.key); return }
      // 批注：插入结构化批注引用节点（anno_ref：引文 + 出处，点击可预览 / 打开批注卡）；无法插入节点时才退回纯文字
      if (kind === 'annotation' && it && it.kind === 'zotero-annotation' && typeof boardPlanAnnoAttrs === 'function') {
        const chapter = hit.node
        const handle = richHandleForMaterial(chapter)
        const attrs = boardPlanAnnoAttrs(it.id)
        if (handle && insertRichEditorMarker(handle, 'anno_ref', attrs)) {
          const key = String(attrs.key || '')
          if (key && Array.isArray(chapter.refKeys) && chapter.refKeys.length && !expandCitationKeys(chapter.refKeys).includes(key)) chapter.refKeys = [...chapter.refKeys, key]
          scheduleSave()
          try { handle.focus() } catch { /* ignore */ }
          toast(tr('lib.material.annotationCitationInsertedZUndo', { label: (attrs.label || tr('lib.material.annotations')) }))
          return
        }
      }
      // 批次 11：Zotero 笔记整条插入走异步助手（截图占位按需固化替换为 figure 图片块）
      if (kind === 'note' && isZoteroSourcedNote(it)) {
        insertNoteFullIntoChapter(it, { chapter: hit.node, handle: richHandleForMaterial(hit.node) })
        return
      }
      const chapter = hit.node
      const text = materialInsertText(kind, it)
      if (!text) { toast(kind === 'note' ? tr('lib.material.thisNoteHasNoText') : tr('lib.material.thisFileHasNoInsertable'), 'warn'); return }
      const handle = richHandleForMaterial(chapter)
      if (handle && insertRichEditorPlainText(handle, text)) {
        scheduleSave()
        try { handle.focus() } catch { /* ignore */ }
        toast(kind === 'note' ? tr('lib.material.insertedFullNoteChars', { n: text.length }) : tr('lib.material.insertedFileName'))
        return
      }
      insertDraftText(chapter, text)
      toast(kind === 'note' ? tr('lib.material.insertedFullNoteChars', { n: text.length }) : tr('lib.material.insertedFileName'))
    }

    function openLinksModal(kind, nodeId, opts = {}) {
      if (projectIsArchived()) { toast(tr('lib.material.projectIsArchivedReadOnly'), 'warn'); return }
      const hit = findChapter(S.data.outline, nodeId || S.ui.selectedChapterId)
      if (!hit) return
      const chapter = hit.node
      const isNote = kind === 'note'
      const planMode = !!(opts && opts.planMode && isNote)
      const key = isNote ? 'noteIds' : 'fileIds'
      const selected = new Set(chapter[key] || [])
      // 与 ① / ② / ③ 共用同一份作者笔记全集（authorNotes）：收件箱只是整理状态，不再从这里静默隐藏
      const items = isNote ? authorNotes() : S.data.files
      const expanded = new Set()
      let closed = false

      const titleOf = it => (isNote ? noteCardLead(it, 70) : it.name) || ''
      const textOf = it => (isNote ? `${it.title || ''} ${notePlainText(noteText(it))}` : `${it.name || ''} ${it.relPath || ''}`).toLowerCase()
      const filter = h('input', { class: 'wd-input', placeholder: isNote ? tr('lib.material.searchTitleContent') : tr('lib.material.searchFileNamePath'), style: { flex: 1, minWidth: 0 } })
      const countEl = h('span', { class: 'wd-faint', style: { fontSize: '11.5px', whiteSpace: 'nowrap' } })
      const listEl = h('div', { class: 'wd-pick-list wd-scroll' })
      const shown = () => {
        const q = filter.value.trim().toLowerCase()
        return items.filter(it => !q || textOf(it).includes(q))
      }
      const updateCount = () => { countEl.textContent = (tr('lib.material.selectedRatio', { sel: selected.size, total: items.length })) }

      const renderList = () => {
        listEl.innerHTML = ''
        const list = shown()
        updateCount()
        if (!list.length) {
          listEl.appendChild(items.length
            ? emptyState({ compact: true, icon: 'search', title: tr('lib.material.noMatchingProjects') })
            : emptyState({
              compact: true, icon: isNote ? 'note' : 'book',
              title: isNote ? tr('lib.material.noNotesYetCreateOne') : tr('lib.material.noFilesYetOpenFiles'),
            }))
          return
        }
        const groups = new Map()
        for (const it of list) {
          const g = materialGroupLabel(kind, it)
          if (!groups.has(g)) groups.set(g, [])
          groups.get(g).push(it)
        }
        for (const [g, arr] of groups) {
          listEl.appendChild(h('div', { class: 'wd-pick-group' }, h('span', null, g), h('span', { class: 'wd-mat-count' }, String(arr.length))))
          for (const it of arr) {
            const id = it.id
            const cb = h('input', { type: 'checkbox', checked: selected.has(id) })
            cb.addEventListener('change', () => { if (cb.checked) selected.add(id); else selected.delete(id); updateCount() })
            const isOpen = expanded.has(id)
            const usage = usageOf(kind, id)
            const previewText = isNote
              ? (noteCardPreview(it, 140) || noteSourceLabel(it) || '')
              : `${kindLabel(it.kind)} · ${fmtSize(it.size)}${it.relPath && it.relPath.includes('/') ? ' · ' + it.relPath : ''}`
            listEl.appendChild(h('div', { class: 'wd-pick-row' },
              cb,
              h('div', pressableProps({ class: 'wd-pick-main', onClick: () => { cb.checked = !cb.checked; cb.dispatchEvent(new Event('change')) } }),
                h('div', { class: 'wd-pick-title' }, titleOf(it),
                  isNote ? h('span', { class: 'wd-badge', style: { marginLeft: '6px' } }, noteKindLabel(it)) : null,
                  isNote && isNoteTruncated(it) ? h('span', { class: 'wd-badge wd-badge-err', style: { marginLeft: '4px' } }, tr('lib.material.contentWarning')) : null,
                  usage.length ? h('span', { class: 'wd-badge', style: { marginLeft: '4px' }, title: (tr('lib.material.linked') + (usage.map(x => x.node.title || tr('lib.material.untitledSection')).join(tr('lib.ref.listSep')))) }, (tr('lib.material.usedSections', { v: (usage.length) }))) : null,
                  isNote && it.source && it.source.page ? h('span', { class: 'wd-faint', style: { marginLeft: '6px', fontSize: '11px' } }, `p.${it.source.page}`) : null,
                ),
                h('div', { class: 'wd-pick-x' }, previewText),
                isOpen ? h('div', { class: 'wd-pick-full' }, isNote
                  ? (it.content !== undefined ? noteReadableText(noteText(it)) || tr('modal.empty') : tr('lib.material.loadingFullText'))
                  : (it.text ? String(it.text).slice(0, 1200) : tr('lib.material.textNotExtracted'))) : null,
              ),
              isNote ? h('button', { class: 'wd-linkbtn', onClick: () => {
                if (isOpen) { expanded.delete(id); renderList(); return }
                expanded.add(id)
                renderList()
                if (it.content === undefined) ensureNoteFull(id).then(() => { if (!closed) renderList() })
              } }, isOpen ? tr('home.wcCollapse') : tr('lib.material.preview')) : null,
            ))
          }
        }
      }

      const selectShown = on => {
        for (const it of shown()) { if (on) selected.add(it.id); else selected.delete(it.id) }
        renderList()
      }
      filter.addEventListener('input', renderList)
      const targetName = chapter.title ? (isEnglish() ? chapter.title : `「${chapter.title}」`) : (isEnglish() ? 'this section' : tr('lib.material.thisSection'))
      showModal({
        title: isNote ? tr('lib.material.linkNotes', { name: targetName }) : tr('lib.material.linkMaterials', { name: targetName }),
        width: 680,
        content: h('div', null,
          h('div', { class: 'wd-form-hint', style: { marginBottom: '8px' } }, planMode
            ? tr('lib.material.checkNotesInsertAsLinks')
            : tr('lib.material.affectsOnlyThisSectionS')),
          h('div', { class: 'wd-pick-tools' },
            filter,
            h('button', { class: 'wd-btn wd-btn-sm', onClick: () => selectShown(true) }, tr('lib.material.selectAll')),
            h('button', { class: 'wd-btn wd-btn-sm', onClick: () => selectShown(false) }, tr('lib.material.clear')),
            countEl,
          ),
          listEl,
        ),
        footer: [
          h('button', { class: 'wd-btn', onClick: () => closeModal() }, tr('common.cancel')),
          h('button', { class: 'wd-btn wd-btn-primary', onClick: () => {
            const prev = new Set(chapter[key] || [])
            const next = [...selected]
            chapter[key] = next
            scheduleSave()
            closeModal(true)
            if (planMode && typeof opts.onApplied === 'function') {
              opts.onApplied({
                added: next.filter(id => !prev.has(id)),
                removed: [...prev].filter(id => !selected.has(id)),
                selected: next,
              })
            } else refreshChapterView()
          } }, tr('modal.ok')),
        ],
      })
      renderList()
      setTimeout(() => filter.focus(), 30)
    }

    /** 「本节限定」文献范围管理：从引用选择器的「本节限定」入口打开；选定后只影响这一节可引范围。 */
    function openRefPickerModal(chapterId) {
      const hit = findChapter(S.data.outline, chapterId || S.ui.selectedChapterId)
      if (!hit) return
      const chapter = hit.node
      const selected = new Set(expandCitationKeys(chapter.refKeys))
      const filter = h('input', { class: 'wd-input', placeholder: tr('lib.material.searchReferencesTitleAuthorYear'), style: { flex: 1, minWidth: 0 } })
      const countEl = h('span', { class: 'wd-faint', style: { fontSize: '11.5px', whiteSpace: 'nowrap' } })
      const listEl = h('div', { class: 'wd-pick-list wd-scroll' })
      const textOf = r => `${r.title || ''} ${(r.creators || []).map(c => `${c.lastName || ''} ${c.firstName || ''} ${c.name || ''}`).join(' ')} ${r.date || ''} ${r.publication || ''} ${r.key}`.toLowerCase()
      const shown = () => {
        const q = filter.value.trim().toLowerCase()
        return S.data.refs.filter(r => !q || textOf(r).includes(q))
      }
      const updateCount = () => { countEl.textContent = (selected.size ? (tr('lib.material.restrictedRefsCount', { n: selected.size })) : (tr('lib.material.allRefsCount', { n: S.data.refs.length }))) }
      const cited = citedKeysOf(chapter)
      const renderList = () => {
        listEl.innerHTML = ''
        const list = shown()
        updateCount()
        if (!list.length) {
          listEl.appendChild(S.data.refs.length ? emptyState({ compact: true, icon: 'search', title: tr('lib.material.noMatchingReferences') }) : emptyState({ compact: true, icon: 'book', title: tr('lib.material.referencePoolIsEmptyGo') }))
          return
        }
        for (const r of list) {
          const cb = h('input', { type: 'checkbox', checked: selected.has(r.key) })
          cb.addEventListener('change', () => { if (cb.checked) selected.add(r.key); else selected.delete(r.key); updateCount() })
          const authors = (r.creators || []).map(c => c.lastName || c.name || c.firstName || '').filter(Boolean).slice(0, 3).join(', ')
          listEl.appendChild(h('div', { class: 'wd-pick-row' },
            cb,
            h('div', pressableProps({ class: 'wd-pick-main', onClick: () => { cb.checked = !cb.checked; cb.dispatchEvent(new Event('change')) } }),
              h('div', { class: 'wd-pick-title' }, r.title || r.key,
                cited.has(r.key) ? h('span', { class: 'wd-badge wd-badge-ok', style: { marginLeft: '6px' }, title: tr('lib.material.alreadyCitedHere') }, tr('lib.material.citedThisSection')) : null,
              ),
              h('div', { class: 'wd-pick-x' }, `${authors || tr('lib.material.anon')} · ${fmtRefDate(r.date)} · ${refTypeLabel(r.itemType)} · ${r.key}`),
            ),
          ))
        }
      }
      const selectShown = on => {
        for (const r of shown()) { if (on) selected.add(r.key); else selected.delete(r.key) }
        renderList()
      }
      filter.addEventListener('input', renderList)
      showModal({
        title: tr('lib.material.assignReferencesThisSectionZotero'),
        width: 680,
        content: h('div', null,
          h('div', { class: 'wd-form-hint', style: { marginBottom: '8px' } }, tr('lib.material.aiCitesOnlyReferencesChecked')),
          h('div', { class: 'wd-pick-tools' },
            filter,
            h('button', { class: 'wd-btn wd-btn-sm', onClick: () => selectShown(true) }, tr('lib.material.selectAll')),
            h('button', { class: 'wd-btn wd-btn-sm', onClick: () => selectShown(false) }, tr('lib.material.clear')),
            countEl,
          ),
          listEl,
        ),
        footer: [
          h('button', { class: 'wd-btn', onClick: () => closeModal() }, tr('common.cancel')),
          h('button', { class: 'wd-btn wd-btn-primary', onClick: () => {
            chapter.refKeys = [...selected]
            scheduleSave()
            closeModal(true)
            if (S.ui.mode === 'body') { try { refreshMaterialPane() } catch { try { render() } catch { /* ignore */ } } }
            else { try { refreshChapterView() } catch { try { render() } catch { /* ignore */ } } }
          } }, tr('modal.ok')),
        ],
      })
      renderList()
      setTimeout(() => filter.focus(), 30)
    }

    /** 素材页批量操作：把选中的笔记 / 资料关联到章节（可多选章节，只增不删）。 */
    function openSendToChapterModal(kind) {
      if (projectIsArchived()) { toast(tr('lib.material.projectArchivedReadOnlyUnarchive'), 'warn'); return }
      if (!S.data.project) return
      const isNote = kind === 'note'
      const ids = [...(isNote ? S.transient.noteSel : S.transient.fileSel)]
      if (!ids.length) return
      const key = isNote ? 'noteIds' : 'fileIds'
      const flat = flatten(S.data.outline)
      if (!flat.length) { toast(tr('lib.material.noSectionsYetCreateSections'), 'warn'); return }
      const selected = new Set()
      // 默认勾选当前章节：搜索 → 勾选 → 发送到章节… → 回车，四步就能挂上。
      if (S.ui.selectedChapterId && flat.some(x => x.node.id === S.ui.selectedChapterId)) selected.add(S.ui.selectedChapterId)
      const countEl = h('span', { class: 'wd-faint', style: { fontSize: '11.5px', whiteSpace: 'nowrap' } })
      let okBtn = null
      const listEl = h('div', { class: 'wd-pick-list wd-scroll' })
      const updateCount = () => { countEl.textContent = (tr('lib.material.selectedSectionsRatio', { sel: selected.size, total: flat.length })) }
      const renderList = () => {
        listEl.innerHTML = ''
        updateCount()
        for (const x of flat) {
          const already = (x.node[key] || []).filter(id => ids.includes(id)).length
          const cb = h('input', { type: 'checkbox', checked: selected.has(x.node.id) })
          cb.addEventListener('change', () => { if (cb.checked) selected.add(x.node.id); else selected.delete(x.node.id); updateCount() })
          listEl.appendChild(h('div', { class: 'wd-pick-row' },
            cb,
            h('div', pressableProps({ class: 'wd-pick-main', onClick: () => { cb.checked = !cb.checked; cb.dispatchEvent(new Event('change')) } }),
              h('div', { class: 'wd-pick-title', style: { paddingLeft: (x.depth * 14) + 'px' } }, x.node.title || tr('lib.material.untitledSection')),
              h('div', { class: 'wd-pick-x' }, (already ? (tr('lib.material.alreadyIncludedCount', { n: already })) : (tr('lib.material.notLinkedYet')))),
            ),
          ))
        }
      }
      showModal({
        title: ((isNote ? tr('lib.material.sendNotesToSectionsBtn', { n: ids.length }) : tr('lib.material.sendMaterialsToSectionsBtn', { n: ids.length }))),
        width: 560,
        content: h('div', null,
          h('div', { class: 'wd-form-hint', style: { marginBottom: '8px' } }, tr('lib.material.addsLinksOnlyDoesNot')),
          h('div', { class: 'wd-pick-tools' },
            h('button', { class: 'wd-btn wd-btn-sm', onClick: () => { for (const x of flat) selected.add(x.node.id); renderList() } }, tr('lib.material.selectAll2')),
            h('button', { class: 'wd-btn wd-btn-sm', onClick: () => { selected.clear(); renderList() } }, tr('lib.material.clear')),
            countEl,
          ),
          listEl,
        ),
        footer: [
          h('button', { class: 'wd-btn', onClick: () => closeModal() }, tr('common.cancel')),
          h('button', { class: 'wd-btn wd-btn-primary', ref: el => { okBtn = el }, onClick: () => {
            let chapters = 0
            let linked = 0
            for (const x of flat) {
              if (!selected.has(x.node.id)) continue
              const cur = new Set(x.node[key] || [])
              const before = cur.size
              for (const id of ids) cur.add(id)
              x.node[key] = [...cur]
              linked += cur.size - before
              chapters++
            }
            if (!chapters) { toast(tr('lib.material.noSectionSelected'), 'warn'); return }
            if (isNote) S.transient.noteSel.clear(); else S.transient.fileSel.clear()
            scheduleSave()
            closeModal(true)
            refreshChapterView()
            toast((isNote ? tr('lib.material.sentNotesToSectionsSummary', { n: ids.length, chapters, linked }) : tr('lib.material.sentMaterialsToSectionsSummary', { n: ids.length, chapters, linked })))
          } }, tr('modal.ok')),
        ],
      })
      renderList()
      setTimeout(() => { if (okBtn) okBtn.focus() }, 30)
    }

    /** 解析批量标签输入：中英文逗号分隔，去掉开头的 # 和重复项。 */
    function parseNoteTagInput(raw) {
      const seen = new Set()
      const out = []
      for (const part of String(raw || '').split(/[,，]/)) {
        const t = part.trim().replace(/^#+/, '').trim()
        if (!t || seen.has(t)) continue
        seen.add(t)
        out.push(t)
      }
      return out
    }

    /** 批量「标为已整理 / 移回收件箱」：逐条 PUT processedAt，成功后清空勾选并整体重绘笔记区。 */
    async function batchSetNotesProcessed(notes, processed) {
      if (projectIsArchived()) { toast(tr('lib.material.projectArchivedReadOnlyUnarchive2'), 'warn'); return }
      if (!S.data.project || !notes.length) return
      const pid = S.data.project.id
      const sameProject = () => !!(S.data.project && S.data.project.id === pid)
      {
        const ok = await flushLibDetailNote()
        if (!sameProject()) return
        if (!ok) { toast(tr('lib.material.failedSaveCurrentNoteFix'), 'err'); return }
      }
      let ok = 0
      let failed = 0
      let lastError = ''
      for (const n of notes) {
        if (!sameProject()) return
        try {
          await setNoteProcessed(n.id, processed)
          if (!sameProject()) return
          ok++
        } catch (err) { failed++; lastError = err && err.message ? err.message : String(err) }
      }
      if (!sameProject()) return
      S.transient.noteSel.clear()
      refreshMaterialViews()
      if (failed) toast(tr('lib.material.updatedFailedSummary', { ok, failed, err: lastError }), 'warn')
      else toast(processed ? tr('lib.material.markedOrganizedCount', { n: ok }) : tr('lib.material.movedToInboxCount', { n: ok }))
    }

    /** 批量「打标签」：只改所选笔记的 tags（逐条 PUT /notes/:id），不改标题和正文。 */
    function batchEditNoteTags() {
      if (!S.data.project) return
      const ids = [...S.transient.noteSel]
      if (!ids.length) return
      const notes = ids.map(id => S.data.notes.find(n => n.id === id)).filter(Boolean)
      if (!notes.length) return
      const tagCounts = new Map()
      for (const n of S.data.notes || []) {
        for (const t of new Set(Array.isArray(n.tags) ? n.tags.filter(Boolean) : [])) tagCounts.set(t, (tagCounts.get(t) || 0) + 1)
      }
      const allTags = [...tagCounts].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]), 'zh')).map(x => x[0])
      const input = h('input', { class: 'wd-input', type: 'text', placeholder: tr('lib.material.enterTagsSeparatedCommasE'), 'data-focus-key': 'batch-note-tags' })
      const replaceCb = h('input', { type: 'checkbox' })
      const suggestions = h('div', { class: 'wd-tag-suggest' })
      for (const t of allTags.slice(0, 40)) {
        suggestions.appendChild(h('button', {
          class: 'wd-tag-chip',
          type: 'button',
          title: (tr('lib.material.addTagAction', { tag: t })),
          onClick: () => {
            const cur = parseNoteTagInput(input.value)
            if (!cur.includes(t)) cur.push(t)
            input.value = cur.join(', ')
            input.focus()
          },
        }, '#' + t))
      }
      showModal({
        title: (tr('lib.material.tagNotesTitle', { n: ids.length })),
        width: 540,
        content: h('div', { class: 'wd-form-col' },
          h('div', { class: 'wd-form-row' },
            h('div', { class: 'wd-form-label' }, tr('lib.refField.tags')),
            input,
          ),
          h('label', { class: 'wd-picker-check', style: { marginBottom: '8px' } }, replaceCb, tr('lib.material.replaceExistingTagsTheseNotes')),
          allTags.length ? h('div', { class: 'wd-form-row' },
            h('div', { class: 'wd-form-label' }, tr('lib.material.existingTagsProjectClickAdd')),
            suggestions,
          ) : null,
          h('div', { class: 'wd-form-hint' }, tr('lib.material.onlyTagsSelectedNotesChange')),
        ),
        footer: [
          h('button', { class: 'wd-btn', onClick: () => closeModal() }, tr('common.cancel')),
          h('button', {
            class: 'wd-btn wd-btn-primary',
            onClick: async e => {
              const add = parseNoteTagInput(input.value)
              const replace = !!replaceCb.checked
              if (!add.length && !replace) { toast(tr('lib.material.enterTagsAddCheckReplace'), 'warn'); return }
              const btn = e.currentTarget
              if (btn && btn.disabled) return
              if (btn) btn.disabled = true
              try {
                const pid = S.data.project && S.data.project.id
                const sameProject = () => !!(S.data.project && S.data.project.id === pid)
                {
                  const ok = await flushLibDetailNote()
                  if (!sameProject()) return
                  if (!ok) { toast(tr('lib.material.failedSaveCurrentNoteFix2'), 'err'); return }
                }
                let done = 0
                let changed = 0
                let failed = 0
                let lastError = ''
                for (const n of notes) {
                  if (!sameProject()) return
                  const cur = Array.isArray(n.tags) ? n.tags.filter(Boolean) : []
                  let next
                  if (replace) next = [...add]
                  else {
                    const set = new Set(cur)
                    for (const t of add) set.add(t)
                    next = [...set]
                  }
                  const same = next.length === cur.length && next.every(t => cur.includes(t))
                  if (same) { done++; continue }
                  try {
                    const r = await api(`/projects/${pid}/notes/${n.id}`, { method: 'PUT', body: { tags: next, ...(n.updatedAt ? { baseUpdatedAt: n.updatedAt } : {}) } })
                    if (!sameProject()) return
                    const updated = r && r.note ? r.note : null
                    if (updated) {
                      replaceNoteSummary(n.id, updated)
                      S.cache.noteFull[n.id] = updated
                      syncLibDetailNoteTags(n.id, updated.tags || next)
                    } else {
                      n.tags = next
                      const full = S.cache.noteFull[n.id]
                      if (full && typeof full === 'object') full.tags = next
                      syncLibDetailNoteTags(n.id, next)
                    }
                    changed++
                    done++
                  } catch (err) { failed++; lastError = err && err.message ? err.message : String(err) }
                }
                if (!sameProject()) return
                S.transient.noteSel.clear()
                closeModal(true)
                refreshMaterialViews()
                if (failed) toast(tr('lib.material.updatedFailedSummaryDone', { done, failed, err: lastError }), 'warn')
                else toast((replace ? tr('lib.material.notesTagsUpdated', { n: done, tags: add.length ? add.map(t => '#' + t).join(', ') : tr('lib.material.clearedInline') }) : tr('lib.material.notesTagsAdded', { n: done, tags: add.length ? add.map(t => '#' + t).join(', ') : tr('lib.material.clearedInline') })))
              } catch (err) {
                toast(tr('lib.material.failedAddTag') + (err && err.message ? err.message : String(err)), 'err')
              } finally {
                if (btn) btn.disabled = false
              }
            },
          }, tr('modal.ok')),
        ],
      })
      setTimeout(() => input.focus(), 30)
    }

    /** 逐条移出笔记（服务端会把章节里的关联一并解除），返回 { done, failed, lastError }。 */
