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
      ['files', '本地文件', 'folder'],
    ]
    // 旧参数 → 新区段（兼容旧调用 openImportPanel('sync'|'files'|'word'|'text'|'outline'|'manuscript')
    const IMPORT_LEGACY_SECTION = { zotero: 'zotero', sync: 'zotero', files: 'files', word: 'files', text: 'files', outline: 'files', manuscript: 'files' }

    function openImportCenter(section) {
      if (!S.data.project) return
      if (projectIsArchived()) { toast('项目已归档，当前为只读；取消归档后才能导入', 'warn'); return }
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
        importFileList(files, false, { allowKinds: LOCAL_FILE_DRAG_KINDS, supportHint: LOCAL_FILE_DRAG_HINT })
      }
      const host = h('div', { class: 'wd-import-panel wd-import-center', onDragEnter, onDragOver, onDragLeave, onDrop })
      const paint = () => {
        host.innerHTML = ''
        appendChildren(host, [buildImportPanel()])
      }
      S.transient.importPanelRepaint = paint
      paint()
      showModal({
        title: '导入中心',
        width: 760,
        content: host,
        footer: [
          h('span', { class: 'wd-form-hint wd-import-foot-hint' }, '导入内容默认进入「收件箱」。'),
          h('span', { class: 'grow' }),
          h('button', { class: 'wd-btn', onClick: () => closeModal() }, '知道了'),
        ],
        onClose: () => { S.transient.importPanelRepaint = null },
      })
    }

    /** 兼容旧入口：openImportPanel(initialTab) → 导入中心对应区段。 */
    function openImportPanel(initialTab) { openImportCenter(initialTab) }

    function buildImportPanel() {
      const tabs = h('div', { class: 'wd-seg wd-import-tabs wd-import-sections', role: 'tablist', 'aria-label': '导入来源' },
        IMPORT_CENTER_SECTIONS.map(([k, label, icon]) => h('button', {
          class: 'wd-seg-btn wd-import-tab' + (S.transient.importCenterSection === k ? ' on' : ''),
          type: 'button', role: 'tab', 'aria-selected': String(S.transient.importCenterSection === k),
          dataset: { importTab: k },
          onClick: () => { S.transient.importCenterSection = k; S.transient.importPanelTabKey = k; if (S.transient.importPanelRepaint) S.transient.importPanelRepaint() },
        }, ic(icon, 13), label)),
      )
      const body = S.transient.importCenterSection === 'files' ? buildImportFilesTab() : buildImportZoteroTab()
      return [tabs, body]
    }

    /* ① Zotero：同步批注（整篇文献一键）/ 挑选 Zotero 独立笔记 / 全部导入批注（低频） */
    function buildImportZoteroTab() {
      const refCount = (S.data.refs || []).length
      const pending = S.cache.candidateCount
      const annoBooks = annotationBooks().length
      return h('div', { class: 'wd-import-tabbody', dataset: { importSection: 'zotero' } },
        h('div', { class: 'wd-import-lead' },
          `项目文献池里有 ${refCount} 篇文献。` + (pending != null ? `当前有 ${pending} 条尚未导入的批注 / 笔记。` : '')
            + (annoBooks ? `批注已归并成 ${annoBooks} 篇只读「批注笔记」（每篇文献一条，在 ① 笔记左栏「类型 → 批注笔记」里看）。` : '')),
        h('div', { class: 'wd-import-cards' },
          h('div', { class: 'wd-import-card' },
            h('div', { class: 'wd-import-card-t' }, h('span', { class: 'wd-import-kind is-sync' }, '同步'), '同步批注'),
            h('div', { class: 'wd-import-card-d' }, '把 Zotero 里批注的新增 / 修改 / 删除对所有文献核对一遍；确认后写入各自文献的批注笔记，写前自动备份。'),
            h('div', { class: 'wd-import-card-a' },
              h('button', {
                class: 'wd-btn wd-btn-primary wd-btn-sm', type: 'button', dataset: { importAnnoSync: '1' },
                title: '先看各文献的差异，再确认同步',
                onClick: () => { closeModal(true); openAnnotationSyncModal() },
              }, ic('refresh', 13), '同步批注…'),
            ),
          ),
          h('div', { class: 'wd-import-card' },
            h('div', { class: 'wd-import-card-t' }, h('span', { class: 'wd-import-kind is-import' }, '导入'), '挑选 Zotero 独立笔记'),
            h('div', { class: 'wd-import-card-d' }, '逐条挑选 Zotero 里的独立笔记或个别批注导入（批注会归并进对应文献的批注笔记）；整篇同步改用「同步批注…」。'),
            h('div', { class: 'wd-import-card-a' },
              h('button', {
                class: 'wd-btn wd-btn-sm', type: 'button', dataset: { importZoteroPick: '1' },
                title: '挑选要导入的 Zotero 笔记或批注',
                onClick: () => { closeModal(true); openZoteroPicker() },
              }, ic('download', 13), '挑选笔记…'),
            ),
          ),
        ),
        h('div', { class: 'wd-import-sub' },
          h('span', { class: 'wd-form-hint' }, '不需要逐条挑选：批注会按文献自动归并成只读批注笔记。'),
          h('button', {
            class: 'wd-linkbtn', type: 'button', dataset: { importZoteroAll: '1' },
            title: '导入全部 Zotero 批注',
            onClick: async () => {
              const ok = await confirmDialog({
                title: '全部导入 Zotero 批注？',
                message: '会导入所有文献的批注，不做挑选。\n批注较多时建议改用「同步批注…」按文献看差异，或用「挑选笔记…」逐条挑选。',
                confirmText: '仍然全部导入', cancelText: '返回',
              })
              if (!ok) return
              closeModal(true)
              importZoteroNotes()
            },
          }, '全部导入 Zotero 批注…'),
        ),
      )
    }

    /* ② 本地文件：选择文件 / 文件夹 / 拖入文档 → 直接转为笔记（默认落在收件箱） */
    function buildImportFilesTab() {
      return h('div', { class: 'wd-import-tabbody', dataset: { importSection: 'files' } },
        h('div', { class: 'wd-import-lead' }, '文件会整份转为笔记，默认进入「收件箱」。'),
        h('div', { class: 'wd-import-dropzone', dataset: { importDropzone: '1' } },
          h('div', { class: 'wd-import-dropzone-t' }, ic('download', 15), '拖拽文档到这里导入'),
          h('div', { class: 'wd-import-dropzone-d' }, '拖入 Word / Markdown / TXT / 图片，松开即转成笔记。'),
        ),
        h('div', { class: 'wd-import-cards' },
          h('div', { class: 'wd-import-card' },
            h('div', { class: 'wd-import-card-t' }, h('span', { class: 'wd-import-kind is-import' }, '笔记'), '选择文件'),
            h('div', { class: 'wd-import-card-d' }, 'Word / Markdown 转为可编辑笔记；PDF 提取文字；图片转为图片笔记。扫描版 PDF 会提示改用粘贴摘录。'),
            h('div', { class: 'wd-import-card-a' },
              h('button', {
                class: 'wd-btn wd-btn-primary wd-btn-sm', type: 'button', dataset: { importPickFiles: '1' },
                title: '选择本地文件并转为笔记',
                onClick: () => pickFiles(false),
              }, ic('download', 13), '选择文件…'),
            ),
          ),
          h('div', { class: 'wd-import-card' },
            h('div', { class: 'wd-import-card-t' }, h('span', { class: 'wd-import-kind is-import' }, '批量'), '选择文件夹'),
            h('div', { class: 'wd-import-card-d' }, '整个文件夹逐个转成笔记，跳过隐藏文件和不支持的类型。'),
            h('div', { class: 'wd-import-card-a' },
              h('button', {
                class: 'wd-btn wd-btn-sm', type: 'button', dataset: { importPickFolder: '1' },
                title: '选择文件夹并逐个转为笔记',
                onClick: () => pickFiles(true),
              }, ic('folder', 13), '选择文件夹…'),
            ),
          ),
        ),
        h('div', { class: 'wd-import-sub' },
          h('span', { class: 'wd-form-hint' }, '支持 .docx / .md / .txt / .pdf 与常见图片；不支持表格、音视频。导入大纲或完整稿件请用 ② 大纲「章节 ▾」。'),
        ),
      )
    }

    /* ── 同步批注（整篇文献一键对账 → 确认 → 写入）：代替原来逐条批注的「同步改动」向导 ── */

    async function openAnnotationSyncModal(opts = {}) {
      if (!S.data.project) return
      if (projectIsArchived()) { toast('项目已归档，当前为只读；取消归档后才能同步批注', 'warn'); return }
      const pid = S.data.project.id
      const scopeKeys = Array.isArray(opts.itemKeys) ? opts.itemKeys.map(k => String(k || '')).filter(Boolean) : []
      const st = { loading: true, error: '', res: null, picked: new Set(), busy: false }
      const body = h('div', { class: 'wd-anno-sync-modal' })
      const closeBtn = h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal(true) }, '关闭')
      const applyBtn = h('button', {
        class: 'wd-btn wd-btn-primary', type: 'button', disabled: true, dataset: { annoSyncApply: '1' },
        title: '把勾选的文献的批注差异写入各自批注笔记（写前自动备份）',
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
            toast(`已同步 ${decisions.length} 篇文献的批注（写前已自动备份）`)
          } catch (e) {
            st.busy = false
            st.error = (e && e.message) || String(e)
            paint()
          }
        },
      }, '应用同步')
      const paint = () => {
        body.innerHTML = ''
        if (st.loading) { body.appendChild(h('div', { class: 'wd-form-hint' }, '正在核对 Zotero 里各文献的批注…')); applyBtn.disabled = true; return }
        if (st.error && !st.res) { body.appendChild(h('div', { class: 'wd-form-hint', style: { color: 'var(--wd-error)' } }, st.error)); applyBtn.disabled = true; return }
        const items = st.res && Array.isArray(st.res.items) ? st.res.items : []
        if (!items.length) {
          const emptyText = opts.emptyHint || `已核对 ${Number(st.res && st.res.checked) || 0} 篇文献，批注笔记都是最新的，没有需要同步的改动。`
          body.appendChild(h('div', { class: 'wd-form-hint' }, emptyText))
          applyBtn.disabled = true
          return
        }
        const lines = items.map(it => {
          const parts = []
          if ((it.added || []).length) parts.push(`新增 ${it.added.length}`)
          if ((it.changed || []).length) parts.push(`有更新 ${it.changed.length}`)
          if ((it.removed || []).length) parts.push(`Zotero 已删除 ${it.removed.length}`)
          if ((it.restored || []).length) parts.push(`恢复 ${it.restored.length}`)
          const cb = h('input', { type: 'checkbox', checked: st.picked.has(it.itemKey), 'aria-label': '选择同步这篇文献' })
          cb.addEventListener('change', () => { if (cb.checked) st.picked.add(it.itemKey); else st.picked.delete(it.itemKey); paint() })
          return h('label', { class: 'wd-anno-sync-row', dataset: { itemKey: it.itemKey } },
            cb,
            h('span', { class: 'wd-anno-sync-name', title: it.itemTitle || it.itemKey }, it.itemShortTitle || it.itemTitle || it.itemKey),
            h('span', { class: 'wd-anno-sync-diff' }, parts.join(' · ')),
          )
        })
        body.appendChild(h('div', { class: 'wd-form-hint' }, `共 ${st.res.checked || items.length} 篇已核对，${items.length} 篇有差异。已删除的批注会先标为「Zotero 已删除」，可在批注笔记详情里再清理。`))
        if (st.error) body.appendChild(h('div', { class: 'wd-form-hint', style: { color: 'var(--wd-error)' } }, '上次应用失败：' + st.error))
        body.appendChild(h('div', { class: 'wd-anno-sync-list' }, lines))
        applyBtn.disabled = st.busy || !st.picked.size
      }
      showModal({ title: opts.title || '同步批注', width: 680, content: body, footer: [closeBtn, h('span', { class: 'grow' }), applyBtn] })
      paint()
      try {
        const res = await api(`/projects/${pid}/annotations/sync/check`, { method: 'POST', body: scopeKeys.length ? { itemKeys: scopeKeys } : {} })
        st.res = res || { items: [] }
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

    /** 同步批注后刷新笔记清单（批注笔记的条目与时间以服务端为准）。 */
    async function refreshNotesAfterAnnoSync() {
      if (!S.data.project) return
      // 批注笔记条目 / 发布时间以服务端为准：丢掉旧的全文缓存，避免详情仍显示同步前的条目
      S.cache.noteFull = {}
      try { if (S.cache.noteFullPending && S.cache.noteFullPending.clear) S.cache.noteFullPending.clear() } catch { /* ignore */ }
      try {
        const sum = await api(`/projects/${S.data.project.id}/notes?summary=1`)
        if (sum && Array.isArray(sum.notes)) setNotesData(sum.notes)
      } catch { /* ignore */ }
      try { refreshRegion('lib') } catch { /* ignore */ }
    }
