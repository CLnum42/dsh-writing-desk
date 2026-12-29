    /* ───────────────────────── actions: refs ───────────────────────── */

    const REF_TYPE_LABELS = {
      journalArticle: 'lib.refType.journalArticle',
      magazineArticle: 'lib.refType.magazineArticle',
      newspaperArticle: 'lib.refType.newspaperArticle',
      book: 'lib.refType.book',
      bookSection: 'lib.refType.bookSection',
      conferencePaper: 'lib.refType.conferencePaper',
      thesis: 'lib.refType.thesis',
      report: 'lib.refType.report',
      webpage: 'lib.refType.webpage',
      manuscript: 'lib.refType.manuscript',
      letter: 'lib.refType.letter',
      interview: 'lib.refType.interview',
      presentation: 'lib.refType.presentation',
      computerProgram: 'lib.refType.computerProgram',
      dataset: 'lib.refType.dataset',
      document: 'lib.refType.document',
      standard: 'lib.refType.standard',
      patent: 'lib.refType.patent',
      encyclopediaArticle: 'lib.refType.encyclopediaArticle',
      dictionaryEntry: 'lib.refType.dictionaryEntry',
      artwork: 'lib.refType.artwork',
      audioRecording: 'lib.refType.audioRecording',
      videoRecording: 'lib.refType.videoRecording',
      podcast: 'lib.refType.podcast',
      blogPost: 'lib.refType.blogPost',
      forumPost: 'lib.refType.forumPost',
      preprint: 'lib.refType.preprint',
      annotation: 'lib.refType.annotation',
      note: 'lib.refType.note',
      attachment: 'lib.refType.attachment',
    }

    function refTypeLabel(itemType) {
      return REF_TYPE_LABELS[itemType] ? tr(REF_TYPE_LABELS[itemType]) : (itemType || tr('lib.ref.fallbackLabel'))
    }

    /** Zotero 日期原样可能是 2017 / 2017-5 / 2017-5-1 / 2017-05-01 12:00:00，统一成 2017 / 2017-05 / 2017-05-01。 */
    /** 引用左栏的 Zotero 集合树（项目同步时落盘的扁平先序节点：{ key, name, parentKey, depth }）。 */
    function refTreeNodes() {
      const p = S.data.project
      return p && Array.isArray(p.zoteroTree) ? p.zoteroTree.filter(x => x && x.key) : []
    }

    /** 某集合在项目集合树里的整棵子树键集（含自己与全部后代）。 */
    function refCollectionSubtreeKeys(key, nodes = refTreeNodes()) {
      const set = new Set([key])
      let changed = true
      while (changed) {
        changed = false
        for (const n of nodes) {
          if (n.parentKey && set.has(n.parentKey) && !set.has(n.key)) { set.add(n.key); changed = true }
        }
      }
      return set
    }

    /** 文献是否属于某个集合（含其子集合）；key 为空表示不限集合。 */
    function refInCollection(ref, key, nodes = refTreeNodes()) {
      if (!key) return true
      const keys = Array.isArray(ref && ref.collectionKeys) ? ref.collectionKeys : []
      if (!keys.length) return false
      const set = refCollectionSubtreeKeys(key, nodes)
      return keys.some(k => set.has(k))
    }

    /** 集合在树里的完整路径名（根到该集合，用 / 连接）。 */
    function refCollectionPath(key, nodes = refTreeNodes()) {
      const chain = []
      let cur = nodes.find(n => n.key === key)
      let guard = 0
      while (cur && guard++ < 30) {
        chain.unshift(cur.name || tr('lib.ref.untitledCollection'))
        cur = cur.parentKey ? nodes.find(n => n.key === cur.parentKey) : null
      }
      return chain.join(' / ')
    }

    function fmtRefDate(date) {
      const s = String(date || '').trim()
      if (!s) return 'n.d.'
      let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s)
      if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`
      m = /^(\d{4})[-/.](\d{1,2})$/.exec(s)
      if (m) return `${m[1]}-${m[2].padStart(2, '0')}`
      m = /^(\d{4})/.exec(s)
      if (m) return m[1]
      return s
    }

    function refYear(ref) {
      const m = /(\d{4})/.exec(String((ref && ref.date) || ''))
      return m ? Number(m[1]) : 0
    }

    function openRefModal(refKey) {
      const ref = S.data.refs.find(r => r.key === refKey)
      if (!ref) return
      const authors = (ref.creators || []).map(refCreatorDisplayLine).filter(Boolean).join('; ')
      const row = (k, v) => (v ? h('div', { class: 'row' }, h('span', { class: 'k' }, k), String(v)) : null)
      const ovFields = ref.localOverrides ? Object.keys(ref.localOverrides) : []
      let collPaths = []
      try {
        const nodes = refTreeNodes()
        collPaths = (Array.isArray(ref.collectionKeys) ? ref.collectionKeys : []).map(k => refCollectionPath(k, nodes)).filter(Boolean)
      } catch { collPaths = [] }
      const archived = projectIsArchived()
      showModal({
        title: tr('lib.ref.referenceDetails'),
        width: 620,
        content: h('div', { class: 'wd-refdetail' },
          ref.status === 'leftProject' ? h('div', { class: 'wd-form-hint' }, tr('lib.ref.removedProjectCollectionRecordCitations')) : null,
          ref.status === 'missing' ? h('div', { class: 'wd-form-hint', style: { color: 'var(--wd-error)' } }, tr('lib.ref.notFoundZoteroRecordCitations')) : null,
          ovFields.length ? h('div', { class: 'wd-form-hint' }, (tr('lib.ref.localCorrection') + (ovFields.map(f => REF_OVERRIDE_LABELS[f] || f).join(tr('lib.ref.listSep'))) + tr('lib.ref.citationsExportsUseCorrectionClear'))) : null,
          ref.attachmentChangedAt ? h('div', { class: 'wd-form-hint' }, tr('lib.ref.attachmentChangedPageNumbersLocations')) : null,
          row(tr('lib.ref.title'), ref.title),
          row(tr('lib.ref.author'), authors),
          row(tr('lib.ref.year'), fmtRefDate(ref.date)),
          row(tr('lib.ref.source'), ref.publication || ref.publisher),
          row(tr('lib.ref.volumeIssuePage'), [ref.volume, ref.issue, ref.pages].filter(Boolean).join(' / ')),
          row(tr('lib.ref.type'), refTypeLabel(ref.itemType)),
          row(tr('lib.ref.doiLabel'), ref.DOI),
          row(tr('lib.ref.zoteroKey'), ref.key),
          collPaths.length ? row(tr('lib.ref.collection'), collPaths.join(tr('lib.ref.semicolonSep'))) : null,
          row(tr('lib.ref.tags'), (ref.tags || []).join(tr('lib.ref.semicolonSep'))),
          ref.abstractNote ? h('div', { class: 'row', style: { marginTop: '8px' } }, h('span', { class: 'k' }, tr('lib.ref.abstract')), h('div', null, ref.abstractNote)) : null,
        ),
        footer: [
          h('button', { class: 'wd-btn', onClick: () => closeModal() }, tr('modal.gotIt')),
          h('button', {
            class: 'wd-btn', type: 'button', disabled: archived,
            title: archived ? tr('home.archivedToast') : tr('lib.ref.fixThisReferenceSCitation'),
            onClick: () => { closeModal(); setTimeout(() => { try { openRefOverrideModal(ref) } catch { /* ignore */ } }, 0) },
          }, ic('pen', 13), (ovFields.length ? (tr('lib.ref.fixFieldsCount', { n: ovFields.length })) : (tr('lib.ref.fixCitationFields')))),
          h('span', { class: 'grow' }),
          h('button', { class: 'wd-btn wd-btn-primary', onClick: () => openExternal('ref', ref.key) }, ic('external', 13), tr('lib.ref.openZotero')),
        ],
      })
    }

    const REF_OVERRIDE_LABELS = REF_OVERRIDE_FIELD_LABELS
    const REF_OVERRIDE_FIELDS = REF_OVERRIDE_FIELD_ORDER

    /** 覆盖字段的 Zotero 原值展示文本（作者 / 标签的数组换成分号一行，便于阅读）。 */
    function refOverrideHintText(field, value) {
      if (field === 'itemType') return value ? refTypeLabel(String(value)) : tr('modal.empty')
      const s = overrideDisplayValue(field, value)
      return String(s).replace(/\s*\n\s*/g, tr('lib.ref.semicolonSep')) || tr('modal.empty')
    }

    /** P2 本地元数据修正：逐字段修改引用信息（不写回 Zotero），留空保存 = 恢复 Zotero 原值。
     *  支持全部书目字段：作者每行一位（外文「姓, 名」）、类型下拉、标签分号分隔、摘要多行。 */
    function openRefOverrideModal(ref) {
      if (!ref) return
      const controls = new Map()
      const box = h('div', { class: 'wd-form' })
      for (const field of REF_OVERRIDE_FIELDS) {
        const ov = !!(ref.localOverrides && Object.prototype.hasOwnProperty.call(ref.localOverrides, field))
        const label = REF_OVERRIDE_LABELS[field]
        let control
        let initialValue = ''
        if (field === 'itemType') {
          control = h('select', { class: 'wd-input', 'aria-label': label })
          const cur = String(ref.itemType || '')
          control.appendChild(h('option', { value: cur }, cur ? refTypeLabel(cur) : tr('lib.ref.notSet')))
          for (const t of Object.keys(REF_TYPE_LABELS)) if (t !== cur) control.appendChild(h('option', { value: t }, refTypeLabel(t)))
          control.value = cur
          initialValue = cur
        } else if (field === 'creators') {
          const originalCreators = Array.isArray(ref[field]) ? ref[field] : []
          const initialCreators = parseOverrideCreators(overrideDisplayValue(field, originalCreators), originalCreators)
          control = h('textarea', { class: 'wd-input', rows: '3', 'aria-label': label, placeholder: tr('lib.ref.oneAuthorPerLineNon') })
          control.value = overrideDisplayValue(field, ref[field])
          initialValue = initialCreators
          const typesWrap = h('div', { class: 'wd-creator-types' })
          let typeSelects = []
          let creatorTypes = initialCreators.map(c => c.creatorType || 'author')
          const paintTypes = () => {
            typesWrap.innerHTML = ''
            typeSelects = []
            const lines = String(control.value || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean)
            lines.forEach((line, i) => {
              const cur = creatorTypes[i] || 'author'
              const sel = h('select', { class: 'wd-input', 'aria-label': (tr('lib.ref.authorTypePos', { pos: i + 1 })) })
              const opts = REF_CREATOR_TYPE_OPTIONS.slice()
              if (!opts.some(o => o.value === cur)) opts.push({ value: cur, label: cur })
              for (const o of opts) sel.appendChild(h('option', { value: o.value }, o.label))
              sel.value = cur
              sel.addEventListener('change', () => { creatorTypes[i] = sel.value })
              typeSelects.push(sel)
              typesWrap.appendChild(h('div', { class: 'wd-creator-type-row' },
                h('span', { class: 'wd-creator-type-name' }, `${i + 1}. ${line}`), sel))
            })
          }
          control.addEventListener('input', () => {
            creatorTypes = typeSelects.map(s => s.value)
            paintTypes()
          })
          paintTypes()
          controls.set(field, {
            el: control, initial: initialCreators, extra: typesWrap,
            read: () => {
              const lines = String(control.value || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean)
              return parseOverrideCreators(lines.join('\n'), typeSelects.map(s => ({ creatorType: s.value })))
            },
          })
        } else if (field === 'abstractNote') {
          control = h('textarea', { class: 'wd-input', rows: '4', 'aria-label': label, placeholder: ov ? tr('lib.ref.leaveEmptyRestoreZoteroOriginal') : tr('lib.ref.matchesZotero') })
          control.value = overrideDisplayValue(field, ref[field])
          initialValue = control.value
        } else if (field === 'tags') {
          control = h('input', { class: 'wd-input', type: 'text', 'aria-label': label, placeholder: tr('lib.ref.separateMultipleTagsSemicolons') })
          control.value = overrideDisplayValue(field, ref[field])
          initialValue = control.value
        } else {
          control = h('input', { class: 'wd-input', type: 'text', 'aria-label': label, placeholder: ov ? tr('lib.ref.leaveEmptyRestoreZoteroOriginal') : tr('lib.ref.matchesZotero') })
          control.value = overrideDisplayValue(field, ref[field])
          initialValue = control.value
        }
        if (!controls.has(field)) controls.set(field, { el: control, initial: initialValue })
        const helper = field === 'creators' ? tr('lib.ref.onePerLineNonChinese')
          : field === 'tags' ? tr('lib.ref.separateMultipleTagsSemicolons2')
            : ''
        box.appendChild(h('div', { class: 'wd-form-row' },
          h('label', { title: label }, label),
          h('div', { style: { flex: '1' } },
            control,
            controls.get(field).extra || null,
            helper ? h('div', { class: 'wd-form-hint' }, helper) : null,
            ov ? h('div', { class: 'wd-form-hint' }, (tr('lib.ref.zoteroOriginal') + (refOverrideHintText(field, (ref.localOverrideOriginals || {})[field])) + tr('lib.ref.fixedLocally') + ((field === 'itemType' ? tr('lib.ref.saveOriginalValueRestore') : tr('lib.ref.saveEmptyRestore'))))) : null,
          ),
        ))
      }
      showModal({
        title: tr('lib.ref.fixCitationFields'),
        width: 640,
        content: h('div', null,
          h('div', { class: 'wd-form-hint', style: { marginBottom: '8px' } }, tr('lib.ref.localCorrectionsAffectCitationsReferences')),
          box,
        ),
        footer: [
          h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, tr('common.cancel')),
          h('button', { class: 'wd-btn wd-btn-primary', type: 'button', onClick: async () => {
            const pid = S.data.project && S.data.project.id
            if (!pid) return
            const sameProject = () => !!(S.data.project && S.data.project.id === pid)
            let n = 0
            try {
              for (const field of REF_OVERRIDE_FIELDS) {
                if (!sameProject()) return
                const c = controls.get(field)
                const val = c.read ? c.read() : String(c.el.value == null ? '' : c.el.value).trim()
                const same = Array.isArray(val)
                  ? JSON.stringify(val) === JSON.stringify(c.initial)
                  : val === String(c.initial == null ? '' : c.initial).trim()
                if (same) continue
                const value = Array.isArray(val) ? (val.length ? val : null) : (val === '' ? null : val)
                await api(`/projects/${pid}/refs/${encodeURIComponent(ref.key)}/override`, { method: 'PATCH', body: { field, value } })
                if (!sameProject()) return
                n++
              }
            } catch (e) { if (sameProject()) toast(tr('lib.ref.failedSaveCorrections') + e.message, 'err'); return }
            if (!sameProject()) return
            if (!n) { toast(tr('lib.ref.noChanges')); return }
            try {
              const r = await api(`/projects/${pid}/refs`)
              if (!sameProject()) return
              S.data.refs = r.refs || S.data.refs
              refreshMaterialViews({ citations: true })
            } catch { /* ignore */ }
            if (!sameProject()) return
            closeModal()
            toast(tr('lib.ref.savedLocalFixes', { n }))
          } }, tr('lib.ref.saveCorrections')),
        ],
      })
    }

    /** Insert [[cite:KEY]] at the draft caret (falls back to the end of the chapter). */
    function insertCitation(key) {
      const hit = findChapter(S.data.outline, S.ui.selectedChapterId)
      if (!hit) { toast(tr('lib.ref.selectSectionFirst'), 'warn'); return }
      const chapter = hit.node
      const marker = `[[cite:${key}]]`
      let addedToPool = false
      if (Array.isArray(chapter.refKeys) && chapter.refKeys.length && !expandCitationKeys(chapter.refKeys).includes(key)) {
        chapter.refKeys = [...chapter.refKeys, key]
        addedToPool = true
      }
      const handle = richHandleForMaterial(chapter)
      if (handle && insertRichEditorMarker(handle, 'citation', { key })) {
        scheduleSave()
        try { refreshRichCitationsInDom() } catch { /* ignore */ }
        try { handle.focus() } catch { /* ignore */ }
      } else {
        insertDraftText(chapter, marker)
      }
      toast(addedToPool ? tr('lib.ref.citationInsertedAddedThisSection') : tr('lib.ref.citationInserted'))
    }

    const REF_FIELD_LABELS = { title: 'lib.refField.title', itemType: 'lib.refField.itemType', creators: 'lib.refField.creators', date: 'lib.refField.date', publication: 'lib.refField.publication', publicationTitle: 'lib.refField.publicationTitle', publisher: 'lib.refField.publisher', place: 'lib.refField.place', volume: 'lib.refField.volume', issue: 'lib.refField.issue', pages: 'lib.refField.pages', DOI: 'lib.refField.DOI', url: 'lib.refField.url', abstractNote: 'lib.refField.abstractNote', tags: 'lib.refField.tags', citationKey: 'lib.refField.citationKey', shortTitle: 'lib.refField.shortTitle', language: 'lib.refField.language' }

    function formatRefDiffValue(field, value) {
      if (value == null || value === '') return tr('modal.empty')
      if (field === 'itemType') return refTypeLabel(String(value)) || String(value)
      if (Array.isArray(value)) {
        const parts = value.map(v => {
          if (v == null) return ''
          if (typeof v === 'string') return v
          if (typeof v === 'object') return v.name || [v.lastName, v.firstName].filter(Boolean).join(', ') || v.firstName || ''
          return String(v)
        }).filter(Boolean)
        return parts.length ? parts.join(tr('lib.ref.listSep')) : tr('modal.empty')
      }
      const text = String(value).replace(/\s+/g, ' ').trim()
      if (!text) return tr('modal.empty')
      return text.length > 80 ? text.slice(0, 80) + '…' : text
    }

    function refSyncChangeTotal(c) {
      if (!c) return 0
      return ['added', 'updated', 'moved', 'leftProject', 'missing', 'restored', 'attachments'].reduce((n, k) => n + ((c[k] || []).length), 0)
    }

    /** 文献同步结果弹窗：字段级元信息 diff、移出集合 / 已不在 Zotero / 恢复 / 新增（方案 P0 口径）。 */
    function openRefSyncResultModal(r) {
      const c = r.changes || {}
      const stat = (n, text, cls) => n ? h('span', { class: 'wd-sync-stat' + (cls ? ' ' + cls : '') }, h('b', null, String(n)), ' ', text) : null
      const titleRow = it => h('div', { class: 'wd-sync-inline' }, h('span', { class: 'wd-sync-title' }, it.title || it.key))
      const sec = (title, items, render) => (items && items.length)
        ? h('div', { class: 'wd-sync-sec' },
          h('div', { class: 'wd-sync-sec-title' }, `${title}（${items.length}）`),
          ...items.slice(0, 30).map(render),
          items.length > 30 ? h('div', { class: 'wd-faint' }, (tr('lib.ref.moreThanThirtyShown', { total: items.length }))) : null)
        : null
      const body = h('div', { class: 'wd-sync' },
        h('div', { class: 'wd-sync-stats' },
          stat((c.added || []).length, tr('lib.ref.itemsAdded'), 'accent'),
          stat((c.updated || []).length, tr('lib.ref.itemsHaveMetadataUpdates'), 'accent'),
          stat((c.moved || []).length, tr('lib.ref.itemCollectionMembershipChanged')),
          stat((c.leftProject || []).length, tr('lib.ref.itemsRemovedProjectCollection'), 'warn'),
          stat((c.missing || []).length, tr('lib.ref.itemsNoLongerZotero'), 'err'),
          stat((c.restored || []).length, tr('lib.ref.itemsRestored')),
          stat((c.attachments || []).length, tr('lib.ref.itemAttachmentsChanged'), 'warn'),
          stat(c.unchanged || 0, tr('lib.ref.itemsMatch')),
        ),
        h('div', { class: 'wd-form-hint' }, tr('lib.ref.bibliographicMetadataFollowsZoteroAutomatically')),
        sec(tr('lib.ref.metadataUpdated'), c.updated, it => {
          const diffs = it.fieldDiffs || null
          const fields = it.fields || []
          const diffLines = diffs ? fields.filter(f => diffs[f]).map(f => `${REF_FIELD_LABELS[f] ? tr(REF_FIELD_LABELS[f]) : f}：${formatRefDiffValue(f, diffs[f].from)} → ${formatRefDiffValue(f, diffs[f].to)}`) : []
          return h('div', null,
            h('div', { class: 'wd-sync-inline' },
              h('span', { class: 'wd-sync-title' }, it.title || it.key), ' · ',
              h('span', { class: 'wd-faint' }, (diffLines.length ? (tr('lib.ref.fieldsChangedCount', { n: fields.length })) : fields.map(f => REF_FIELD_LABELS[f] ? tr(REF_FIELD_LABELS[f]) : f).join(tr('lib.ref.listSep'))))),
            diffLines.length ? h('div', { class: 'wd-form-hint' }, diffLines.join(tr('lib.ref.semicolonSep'))) : null)
        }),
        sec(tr('lib.ref.added'), c.added, titleRow),
        sec(tr('lib.ref.collectionMembershipChanged'), c.moved, it => h('div', { class: 'wd-sync-inline' },
          h('span', { class: 'wd-sync-title' }, it.title || it.key), ' · ',
          h('span', { class: 'wd-faint' }, (tr('lib.ref.collectionMoveCounts', { fromN: (it.from || []).length, toN: (it.to || []).length }))))),
        (sec(tr('lib.ref.attachmentChanged'), c.attachments, it => {
          const d = it.details || {}
          const bits = []
          for (const a of d.removed || []) bits.push(tr('lib.ref.remove', { key: (a.filename || a.title || a.key) }))
          for (const a of d.added || []) bits.push(tr('lib.ref.diffAddedItem', { name: a.filename || a.title || a.key }))
          for (const a of d.modified || []) {
            const size = a.before && a.after && a.before.size && a.after.size && a.before.size !== a.after.size
              ? tr('lib.ref.diffBytesSize', { fromB: a.before.size, toB: a.after.size }) : ''
            bits.push(tr('lib.ref.diffModifiedItem', { name: a.filename || a.title || a.key, size }))
          }
          return h('div', null,
            h('div', { class: 'wd-sync-inline' },
              h('span', { class: 'wd-sync-title' }, it.title || it.key), ' · ',
              h('span', { class: 'wd-faint' }, ({ replaced: tr('lib.ref.pdfAttachmentReplaced'), removed: tr('lib.ref.attachmentWasRemoved'), modified: tr('lib.ref.attachmentChanged2'), added: tr('lib.ref.attachmentAdded') })[it.kind] || tr('lib.ref.attachmentChanged2'))),
            bits.length ? h('div', { class: 'wd-form-hint' }, bits.join(tr('lib.ref.semicolonSep'))) : null,
          )
        })),
        (c.attachments || []).length ? h('div', { class: 'wd-form-hint' }, tr('lib.ref.attachmentReplacementMayInvalidateOld')) : null,
        (c.leftProject || []).length ? h('div', { class: 'wd-sync-sec' },
          h('div', { class: 'wd-sync-sec-title' }, (tr('lib.ref.removedFromProjectCollections', { n: c.leftProject.length }))),
          h('div', { class: 'wd-form-hint' }, tr('lib.ref.stillZoteroLibraryJustRemoved')),
          ...c.leftProject.slice(0, 30).map(titleRow)) : null,
        (c.missing || []).length ? h('div', { class: 'wd-sync-sec' },
          h('div', { class: 'wd-sync-sec-title' }, (tr('lib.ref.missingFromZoteroCount', { n: c.missing.length }))),
          h('div', { class: 'wd-form-hint' }, tr('lib.ref.noLongerFoundZoteroRecord')),
          ...c.missing.slice(0, 30).map(titleRow)) : null,
        sec(tr('lib.ref.restoreProjectCollection'), c.restored, titleRow),
        (c.unverified || []).length ? h('div', { class: 'wd-sync-sec' },
          h('div', { class: 'wd-sync-sec-title' }, (tr('lib.ref.unverifiedCount', { n: c.unverified.length }))),
          h('div', { class: 'wd-form-hint' }, tr('lib.ref.zoteroHasNotReturnedStatus')),
          ...c.unverified.slice(0, 30).map(titleRow)) : null,
      )
      showModal({ title: tr('lib.ref.referenceSyncResult'), width: 680, content: body, footer: [h('button', { class: 'wd-btn wd-btn-primary', onClick: () => closeModal() }, tr('modal.gotIt'))] })
    }

    async function syncRefsFromZotero() {
      if (!S.data.project || S.transient._syncingRefs) return
      // 未绑定 Zotero 集合的本地项目：直接拦截，不写 lastSyncAt、不提示“已同步 0 条”的假成功
      if (!(S.data.project.zotero && S.data.project.zotero.collectionKey)) {
        toast(tr('lib.ref.thisProjectIsNotBound'), 'warn')
        return
      }
      S.transient._syncingRefs = true
      const pid = S.data.project.id
      toast(tr('settings.syncingZoteroReferences'))
      try {
        const r = await api(`/projects/${pid}/sync`, { method: 'POST', body: {} })
        // 远程同步可能要几十秒：返回时已经换了项目 / 回到首页，就不能把旧项目的文献写进当前项目（或对 null 赋值报「同步失败」）
        if (!S.data.project || S.data.project.id !== pid) return
        S.data.refs = r.refs || []
        S.data.project.lastSyncAt = r.lastSyncAt
        if (Array.isArray(r.zoteroTree)) S.data.project.zoteroTree = r.zoteroTree
        if (S.ui.refCollectionKey && !S.data.project.zoteroTree.some(n => n.key === S.ui.refCollectionKey)) S.ui.refCollectionKey = ''
        refreshMaterialViews({ citations: true })
        if (refSyncChangeTotal(r.changes)) openRefSyncResultModal(r)
        else toast((r.incremental ? tr('lib.ref.syncedIncrementalNoChange', { n: r.count }) : (r.changes ? tr('lib.ref.syncedRefsNoChange', { n: r.count }) : tr('lib.ref.syncedRefsCount', { n: r.count }))))
      } catch (e) { if (S.data.project && S.data.project.id === pid) toast(tr('settings.syncFailed') + e.message, 'err') } finally { S.transient._syncingRefs = false }
    }
