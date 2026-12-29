    /* ───────────────────────── 统一「导入中心」：按来源两区（Zotero / 本地文件） ───────────────────────── */

    /*
     * 原则（批次 5 #12）：
     *   · 一个入口：① 素材页签行右侧常驻「＋ 导入」→ 打开导入中心；Zotero 同步 / 挑选也在这一处汇聚。
     *   · 两区按来源组织：Zotero（挑选批注与笔记 / 同步改动）/ 本地文件（选择文件 / 文件夹）。
     *   · 本地文件不做「归档为资料」，选中即直接转成笔记，默认落在收件箱；首版整份导入，不做挑选段落。
     *     Word（.docx）/ Markdown / 纯文本 / 有文字层的 PDF → 文本笔记；图片 → 图片笔记（原图仍存内部附件）。
     *   · 动作词二分：「导入」= 外部内容进写作台；「同步」= 只更新 Zotero 里已有的书目与批注变更。界面不再出现「上传」。
     * 面板只做入口汇聚，文件上传与转笔记由 11-actions-files.js 的 pickFiles / importLocalFilesAsNotes 完成。
     */


    const IMPORT_CENTER_SECTIONS = [
      ['zotero', 'Zotero', 'book'],
      ['files', 'lib.import.localFiles', 'folder'],
    ]
    // 旧参数 → 新区段（兼容旧调用 openImportPanel('sync'|'files'|'word'|'text'|'outline'|'manuscript')
    const IMPORT_LEGACY_SECTION = { zotero: 'zotero', sync: 'zotero', files: 'files', word: 'files', text: 'files', outline: 'files', manuscript: 'files' }

    function openImportCenter(section) {
      if (!S.data.project) return
      if (projectIsArchived()) { toast(tr('lib.import.projectIsArchivedReadOnly'), 'warn'); return }
      const key = IMPORT_LEGACY_SECTION[section] || (IMPORT_CENTER_SECTIONS.some(x => x[0] === section) ? section : 'zotero')
      S.transient.importCenterSection = key
      S.transient.importPanelTabKey = key
      let dragDepth = 0
      const hasDraggedFiles = e => {
        const dt = e && e.dataTransfer
        if (!dt) return false
        const types = dt.types
        let hasType = false
        try {
          if (types && typeof types.includes === 'function') hasType = types.includes('Files')
          else if (types && typeof types.length === 'number') for (let i = 0; i < types.length; i++) if (types[i] === 'Files') { hasType = true; break }
        } catch { /* ignore */ }
        return hasType || !!(dt.files && dt.files.length)
      }
      const setDragActive = on => { host.classList.toggle('is-file-drag', !!on) }
      const onDragEnter = e => {
        if (!hasDraggedFiles(e)) return
        e.preventDefault()
        dragDepth += 1
        if (e.dataTransfer) { try { e.dataTransfer.dropEffect = 'copy' } catch { /* ignore */ } }
        setDragActive(true)
      }
      const onDragOver = e => {
        if (!hasDraggedFiles(e)) return
        e.preventDefault()
        if (e.dataTransfer) { try { e.dataTransfer.dropEffect = 'copy' } catch { /* ignore */ } }
      }
      const onDragLeave = e => {
        if (!dragDepth) return
        dragDepth = Math.max(0, dragDepth - 1)
        if (!dragDepth) setDragActive(false)
      }
      const onDrop = e => {
        if (!hasDraggedFiles(e)) return
        e.preventDefault()
        dragDepth = 0
        setDragActive(false)
        const files = e.dataTransfer && e.dataTransfer.files ? Array.from(e.dataTransfer.files) : []
        if (!files.length || S.transient._importingFiles) return
        importFileList(files, false, { allowKinds: LOCAL_FILE_DRAG_KINDS, supportHint: tr('lib.file.dragSupportHint') })
      }
      const host = h('div', { class: 'wd-import-panel wd-import-center', onDragEnter, onDragOver, onDragLeave, onDrop })
      const paint = () => {
        host.innerHTML = ''
        appendChildren(host, [buildImportPanel()])
      }
      S.transient.importPanelRepaint = paint
      paint()
      showModal({
        title: tr('lib.import.importCenter'),
        width: 760,
        content: host,
        footer: [
          h('span', { class: 'wd-form-hint wd-import-foot-hint' }, tr('lib.import.importsGoInboxDefault')),
          h('span', { class: 'grow' }),
          h('button', { class: 'wd-btn', onClick: () => closeModal() }, tr('modal.gotIt')),
        ],
        onClose: () => { S.transient.importPanelRepaint = null },
      })
    }

    /** 兼容旧入口：openImportPanel(initialTab) → 导入中心对应区段。 */
    function openImportPanel(initialTab) { openImportCenter(initialTab) }

    function buildImportPanel() {
      const tabs = h('div', { class: 'wd-seg wd-import-tabs wd-import-sections', role: 'tablist', 'aria-label': tr('lib.import.importSource') },
        IMPORT_CENTER_SECTIONS.map(([k, labelKey, icon]) => h('button', {
          class: 'wd-seg-btn wd-import-tab' + (S.transient.importCenterSection === k ? ' on' : ''),
          type: 'button', role: 'tab', 'aria-selected': String(S.transient.importCenterSection === k),
          dataset: { importTab: k },
          onClick: () => { S.transient.importCenterSection = k; S.transient.importPanelTabKey = k; if (S.transient.importPanelRepaint) S.transient.importPanelRepaint() },
        }, ic(icon, 13), labelKey === 'Zotero' ? 'Zotero' : tr(labelKey))),
      )
      const body = S.transient.importCenterSection === 'files' ? buildImportFilesTab() : buildImportZoteroTab()
      return [tabs, body]
    }

    /* ① Zotero：同步批注（整篇文献一键，进 ① 文献批注）/ 挑选 Zotero 子笔记（进 ① 我的笔记） */
    function buildImportZoteroTab() {
      const refCount = (S.data.refs || []).length
      const pending = S.cache.candidateCount
      const annoBooks = annotationBooks().length
      return h('div', { class: 'wd-import-tabbody', dataset: { importSection: 'zotero' } },
        h('div', { class: 'wd-import-lead' },
          [
            tr('lib.import.referencesProjectReferencePool', { n: refCount }),
            pending != null ? tr('lib.import.zoteroNotesHaveNotBeen', { n: pending }) : '',
            annoBooks ? tr('lib.import.annotationsReferencesCanBeViewed', { n: annoBooks }) : '',
          ].filter(Boolean).join(' ')),
        h('div', { class: 'wd-import-cards' },
          h('div', { class: 'wd-import-card' },
            h('div', { class: 'wd-import-card-t' }, h('span', { class: 'wd-import-kind is-sync' }, tr('lib.import.sync')), tr('lib.import.syncAnnotations')),
            h('div', { class: 'wd-import-card-d' }, tr('lib.import.checkAdditionsEditsDeletionsZotero')),
            h('div', { class: 'wd-import-card-a' },
              h('button', {
                class: 'wd-btn wd-btn-primary wd-btn-sm', type: 'button', dataset: { importAnnoSync: '1' },
                title: tr('lib.import.reviewEachReferenceSChanges'),
                onClick: () => { closeModal(true); openAnnotationSyncModal() },
              }, ic('refresh', 13), tr('lib.import.syncAnnotations2')),
            ),
          ),
          h('div', { class: 'wd-import-card' },
            h('div', { class: 'wd-import-card-t' }, h('span', { class: 'wd-import-kind is-import' }, tr('lib.import.import')), tr('lib.import.pickZoteroNotes')),
            h('div', { class: 'wd-import-card-d' }, tr('lib.import.importsOnlyActualZoteroChild')),
            h('div', { class: 'wd-import-card-a' },
              h('button', {
                class: 'wd-btn wd-btn-sm', type: 'button', dataset: { importZoteroPick: '1' },
                title: tr('lib.import.pickZoteroChildNotesImport'),
                onClick: () => { closeModal(true); openZoteroPicker() },
              }, ic('download', 13), tr('lib.import.pickNotes')),
            ),
          ),
        ),
        h('div', { class: 'wd-import-sub' },
          h('span', { class: 'wd-form-hint' }, tr('lib.import.importedNotesGoInboxDefault')),
        ),
      )
    }

    /* ② 本地文件：选择文件 / 文件夹 / 拖入文档 → 直接转为笔记（默认落在收件箱） */
    function buildImportFilesTab() {
      return h('div', { class: 'wd-import-tabbody', dataset: { importSection: 'files' } },
        h('div', { class: 'wd-import-lead' }, tr('lib.import.filesAreConvertedFullGo')),
        h('div', { class: 'wd-import-dropzone', dataset: { importDropzone: '1' } },
          h('div', { class: 'wd-import-dropzone-t' }, ic('download', 15), tr('lib.import.dragDocumentsHereImport')),
          h('div', { class: 'wd-import-dropzone-d' }, tr('lib.import.dropWordMarkdownTXTImages')),
        ),
        h('div', { class: 'wd-import-cards' },
          h('div', { class: 'wd-import-card' },
            h('div', { class: 'wd-import-card-t' }, h('span', { class: 'wd-import-kind is-import' }, tr('lib.import.notes')), tr('lib.import.chooseFiles')),
            h('div', { class: 'wd-import-card-d' }, tr('lib.import.wordMarkdownBecomesEditableNote')),
            h('div', { class: 'wd-import-card-a' },
              h('button', {
                class: 'wd-btn wd-btn-primary wd-btn-sm', type: 'button', dataset: { importPickFiles: '1' },
                title: tr('lib.import.chooseLocalFilesConvertNotes'),
                onClick: () => pickFiles(false),
              }, ic('download', 13), tr('lib.import.chooseFiles2')),
            ),
          ),
          h('div', { class: 'wd-import-card' },
            h('div', { class: 'wd-import-card-t' }, h('span', { class: 'wd-import-kind is-import' }, tr('lib.import.batch')), tr('lib.import.chooseFolder')),
            h('div', { class: 'wd-import-card-d' }, tr('lib.import.convertWholeFolderFileFile')),
            h('div', { class: 'wd-import-card-a' },
              h('button', {
                class: 'wd-btn wd-btn-sm', type: 'button', dataset: { importPickFolder: '1' },
                title: tr('lib.import.chooseFolderConvertFilesNotes'),
                onClick: () => pickFiles(true),
              }, ic('folder', 13), tr('lib.import.chooseFolder2')),
            ),
          ),
        ),
        h('div', { class: 'wd-import-sub' },
          h('span', { class: 'wd-form-hint' }, tr('lib.import.supportsDocxMdTxtPdf')),
        ),
      )
    }

    /* ── 同步批注（整篇文献一键对账 → 确认 → 写入）：代替原来逐条批注的「同步改动」向导 ── */

    async function openAnnotationSyncModal(opts = {}) {
      if (!S.data.project) return
      if (projectIsArchived()) { toast(tr('lib.import.projectIsArchivedReadOnly2'), 'warn'); return }
      const pid = S.data.project.id
      const scopeKeys = Array.isArray(opts.itemKeys) ? opts.itemKeys.map(k => String(k || '')).filter(Boolean) : []
      const allKeys = (Array.isArray(S.data.refs) ? S.data.refs : []).map(r => r && r.key ? String(r.key) : '').filter(Boolean)
      const targetKeys = scopeKeys.length ? scopeKeys : allKeys
      const st = { loading: true, error: '', res: null, picked: new Set(), busy: false, progress: { done: 0, total: targetKeys.length } }
      const body = h('div', { class: 'wd-anno-sync-modal' })
      const closeBtn = h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal(true) }, tr('modal.close'))
      const applyBtn = h('button', {
        class: 'wd-btn wd-btn-primary', type: 'button', disabled: true, dataset: { annoSyncApply: '1' },
        title: tr('lib.import.writeAnnotationDifferencesCheckedReferences'),
        onClick: async () => {
          if (st.busy || !st.res || !st.picked.size) return
          st.busy = true
          paint()
          try {
            const decisions = [...st.picked].map(itemKey => ({ itemKey, add: true, update: true }))
            const r = await api(`/projects/${pid}/annotations/sync/apply`, { method: 'POST', body: { decisions } })
            await refreshNotesAfterAnnoSync()
            const firstErr = r && Array.isArray(r.errors) && r.errors[0]
            if (firstErr) {
              st.busy = false
              st.error = (firstErr.message || firstErr.title || String(firstErr))
              if (st.res) st.res.items = (st.res.items || []).filter(it => !st.picked.has(it.itemKey) || (r.errors || []).some(e => (e.key || e.itemKey) !== it.itemKey))
              st.picked = new Set((st.res && st.res.items || []).filter(it => {
                const hasGain = (it.added || []).length || (it.changed || []).length || (it.restored || []).length
                return hasGain || !(it.removed || []).length
              }).map(it => it.itemKey))
              paint()
              return
            }
            closeModal(true)
            toast(tr('lib.import.annotationsSyncedBackup', { n: decisions.length }))
          } catch (e) {
            st.busy = false
            st.error = (e && e.message) || String(e)
            paint()
          }
        },
      }, tr('lib.import.applySync'))
      const paint = () => {
        body.innerHTML = ''
        if (st.loading) {
          const hint = st.progress.total > 0
            ? tr('lib.import.checkingAnnotationsZoteroProgress', { done: st.progress.done, total: st.progress.total })
            : tr('lib.import.checkingAnnotationsZotero')
          body.appendChild(h('div', { class: 'wd-form-hint' }, hint))
          applyBtn.disabled = true
          return
        }
        if (st.error && !st.res) { body.appendChild(h('div', { class: 'wd-form-hint', style: { color: 'var(--wd-error)' } }, st.error)); applyBtn.disabled = true; return }
        const items = st.res && Array.isArray(st.res.items) ? st.res.items : []
        if (!items.length) {
          const emptyText = opts.emptyHint || tr('lib.import.allAnnotationsUpToDate', { n: Number(st.res && st.res.checked) || 0 })
          body.appendChild(h('div', { class: 'wd-form-hint' }, emptyText))
          applyBtn.disabled = true
          return
        }
        const lines = items.map(it => {
          const parts = []
          if ((it.added || []).length) parts.push(tr('lib.import.addedShort', { n: it.added.length }))
          if ((it.changed || []).length) parts.push(tr('lib.import.updatedShort', { n: it.changed.length }))
          if ((it.removed || []).length) parts.push(tr('lib.import.deletedInZoteroShort', { n: it.removed.length }))
          if ((it.restored || []).length) parts.push(tr('lib.import.restoredShort', { n: it.restored.length }))
          const cb = h('input', { type: 'checkbox', checked: st.picked.has(it.itemKey), 'aria-label': tr('lib.import.chooseSyncThisReference') })
          cb.addEventListener('change', () => { if (cb.checked) st.picked.add(it.itemKey); else st.picked.delete(it.itemKey); paint() })
          return h('label', { class: 'wd-anno-sync-row', dataset: { itemKey: it.itemKey } },
            cb,
            h('span', { class: 'wd-anno-sync-name', title: it.itemTitle || it.itemKey }, it.itemShortTitle || it.itemTitle || it.itemKey),
            h('span', { class: 'wd-anno-sync-diff' }, parts.join(' · ')),
          )
        })
        body.appendChild(h('div', { class: 'wd-form-hint' }, (tr('lib.import.checkedSummaryDiff', { checked: st.res.checked || items.length, diff: items.length }))))
        if (st.error) body.appendChild(h('div', { class: 'wd-form-hint', style: { color: 'var(--wd-error)' } }, (tr('lib.import.lastApplyFailed') + (st.error))))
        body.appendChild(h('div', { class: 'wd-anno-sync-list' }, lines))
        applyBtn.disabled = st.busy || !st.picked.size
      }
      showModal({ title: opts.title || tr('lib.import.syncAnnotations'), width: 680, content: body, footer: [closeBtn, h('span', { class: 'grow' }), applyBtn] })
      paint()
      try {
        const agg = { checkedAt: '', checked: 0, unchanged: 0, items: [], errors: [] }
        if (!targetKeys.length) {
          const res = await api(`/projects/${pid}/annotations/sync/check`, { method: 'POST', body: {} })
          Object.assign(agg, res || {})
        } else {
          const chunkSize = 50
          for (let i = 0; i < targetKeys.length; i += chunkSize) {
            const keys = targetKeys.slice(i, i + chunkSize)
            const res = await api(`/projects/${pid}/annotations/sync/check`, { method: 'POST', body: { itemKeys: keys } })
            const r = res || {}
            agg.checkedAt = r.checkedAt || agg.checkedAt
            agg.checked += Number(r.checked) || 0
            agg.unchanged += Number(r.unchanged) || 0
            if (Array.isArray(r.items)) agg.items.push(...r.items)
            if (Array.isArray(r.errors)) agg.errors.push(...r.errors)
            st.progress.done = Math.min(targetKeys.length, i + keys.length)
            paint()
          }
        }
        st.res = agg
        st.loading = false
        for (const it of (st.res.items || [])) {
          const hasClearGain = (it.added || []).length || (it.changed || []).length || (it.restored || []).length
          const onlyRemoved = !hasClearGain && (it.removed || []).length
          if (!onlyRemoved) st.picked.add(it.itemKey)
        }
        paint()
      } catch (e) {
        st.loading = false
        st.error = (e && e.message) || String(e)
        paint()
      }
    }

    /** 同步批注后刷新笔记清单（文献批注的条目与时间以服务端为准）。 */
    async function refreshNotesAfterAnnoSync() {
      if (!S.data.project) return
      // 文献批注条目 / 发布时间以服务端为准：丢掉旧的全文缓存，避免详情仍显示同步前的条目
      S.cache.noteFull = {}
      try { if (S.cache.noteFullPending && S.cache.noteFullPending.clear) S.cache.noteFullPending.clear() } catch { /* ignore */ }
      try {
        const sum = await api(`/projects/${S.data.project.id}/notes?summary=1`)
        if (sum && Array.isArray(sum.notes)) setNotesData(sum.notes)
      } catch { /* ignore */ }
      try { refreshRegion('lib') } catch { /* ignore */ }
    }
