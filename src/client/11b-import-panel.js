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
          h('button', { class: 'wd-btn', onClick: () => closeModal() }, '关闭'),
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

    /* ① Zotero：挑选批注/笔记（导入）+ 同步 Zotero 改动（同步） */
    function buildImportZoteroTab() {
      const refCount = (S.data.refs || []).length
      const pending = S.cache.candidateCount
      return h('div', { class: 'wd-import-tabbody', dataset: { importSection: 'zotero' } },
        h('div', { class: 'wd-import-lead' },
          `项目文献池里有 ${refCount} 篇文献。` + (pending != null ? `当前有 ${pending} 条尚未导入的批注 / 笔记。` : '')),
        h('div', { class: 'wd-import-cards' },
          h('div', { class: 'wd-import-card' },
            h('div', { class: 'wd-import-card-t' }, h('span', { class: 'wd-import-kind is-import' }, '导入'), '挑选批注与笔记'),
            h('div', { class: 'wd-import-card-d' }, '按文献、颜色、类型筛选，勾选后导入。'),
            h('div', { class: 'wd-import-card-a' },
              h('button', {
                class: 'wd-btn wd-btn-primary wd-btn-sm', type: 'button', dataset: { importZoteroPick: '1' },
                title: '挑选要导入的批注与笔记',
                onClick: () => { closeModal(true); openZoteroPicker() },
              }, ic('download', 13), '挑选批注与笔记…'),
            ),
          ),
          h('div', { class: 'wd-import-card' },
            h('div', { class: 'wd-import-card-t' }, h('span', { class: 'wd-import-kind is-sync' }, '同步'), '同步批注与笔记改动'),
            h('div', { class: 'wd-import-card-d' }, '只更新有改动的项，不覆盖你手动改过的内容。'),
            h('div', { class: 'wd-import-card-a' },
              h('button', {
                class: 'wd-btn wd-btn-sm', type: 'button', dataset: { importZoteroSync: '1' },
                title: '先看差异再更新',
                onClick: () => { closeModal(true); openZoteroSyncModal() },
              }, ic('refresh', 13), '同步批注与笔记改动…'),
            ),
          ),
        ),
        h('div', { class: 'wd-import-sub' },
          h('span', { class: 'wd-form-hint' }, '批注较多时建议先挑选。'),
          h('button', {
            class: 'wd-linkbtn', type: 'button', dataset: { importZoteroAll: '1' },
            title: '导入全部 Zotero 批注',
            onClick: async () => {
              const ok = await confirmDialog({
                title: '全部导入 Zotero 批注？',
                message: '会导入所有文献的批注，不做挑选。\n批注较多时建议改用「挑选批注与笔记…」。',
                confirmText: '仍然全部导入', cancelText: '返回挑选',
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
