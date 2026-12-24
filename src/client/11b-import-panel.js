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
          h('span', { class: 'wd-form-hint wd-import-foot-hint' }, '导入的笔记进入素材的「笔记」清单，默认落在「收件箱」。'),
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
            h('div', { class: 'wd-import-card-d' }, '按文献 / 颜色 / 类型 / 关键词筛选 Zotero 批注与笔记，只把有用的勾进项目；未导入的只是候选，不会落盘。'),
            h('div', { class: 'wd-import-card-a' },
              h('button', {
                class: 'wd-btn wd-btn-primary wd-btn-sm', type: 'button', dataset: { importZoteroPick: '1' },
                title: '打开挑选面板：筛选并勾选要导入的 Zotero 批注与笔记',
                onClick: () => { closeModal(true); openZoteroPicker() },
              }, ic('download', 13), '挑选批注与笔记…'),
            ),
          ),
          h('div', { class: 'wd-import-card' },
            h('div', { class: 'wd-import-card-t' }, h('span', { class: 'wd-import-kind is-sync' }, '同步'), '同步批注与笔记改动'),
            h('div', { class: 'wd-import-card-d' }, '对照 Zotero 里当前的批注与笔记，只更新有改动的项；你手动改过的永远不会被覆盖。'),
            h('div', { class: 'wd-import-card-a' },
              h('button', {
                class: 'wd-btn wd-btn-sm', type: 'button', dataset: { importZoteroSync: '1' },
                title: '先看差异再更新（对照 Zotero 的批注与笔记改动）',
                onClick: () => { closeModal(true); openZoteroSyncModal() },
              }, ic('refresh', 13), '同步批注与笔记改动…'),
            ),
          ),
        ),
        h('div', { class: 'wd-import-sub' },
          h('span', { class: 'wd-form-hint' }, '读得细的专著往往有上百条批注，建议用上面的勾选只导入有用的。'),
          h('button', {
            class: 'wd-linkbtn', type: 'button', dataset: { importZoteroAll: '1' },
            title: '不做挑选，把项目文献池里的全部 Zotero 批注一次导入',
            onClick: async () => {
              const ok = await confirmDialog({
                title: '全部导入 Zotero 批注？',
                message: '这会把项目文献池里所有文献的批注全部导入，不做挑选。\n读得细的专著往往有上百条批注，建议改用「挑选批注与笔记…」只导入有用的。',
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
        h('div', { class: 'wd-import-lead' }, '选中的本地文件会直接转成笔记，落在「收件箱」，随后可在右栏继续编辑；整份导入，不做挑选段落。'),
        h('div', { class: 'wd-import-dropzone', dataset: { importDropzone: '1' } },
          h('div', { class: 'wd-import-dropzone-t' }, ic('download', 15), '拖拽文档到这里导入'),
          h('div', { class: 'wd-import-dropzone-d' }, '从文件窗口拖入单个或多个 Word（.docx）/ TXT / Markdown / 图片，松开鼠标即直接转为笔记。'),
          h('div', { class: 'wd-import-dropzone-hint' }, '松开鼠标即可导入'),
        ),
        h('div', { class: 'wd-import-cards' },
          h('div', { class: 'wd-import-card' },
            h('div', { class: 'wd-import-card-t' }, h('span', { class: 'wd-import-kind is-import' }, '笔记'), '选择文件'),
            h('div', { class: 'wd-import-card-d' }, 'Word（.docx）与 Markdown 转成可编辑笔记；纯文本原样保存；带文字层的 PDF 提取文字后转成笔记；图片生成图片笔记。扫描版 PDF 无法直接提取文字时会提示改用粘贴摘录。'),
            h('div', { class: 'wd-import-card-a' },
              h('button', {
                class: 'wd-btn wd-btn-primary wd-btn-sm', type: 'button', dataset: { importPickFiles: '1' },
                title: '选择本地文件：Word / Markdown / 文本 / PDF / 图片，直接转为笔记',
                onClick: () => pickFiles(false),
              }, ic('download', 13), '选择文件…'),
            ),
          ),
          h('div', { class: 'wd-import-card' },
            h('div', { class: 'wd-import-card-t' }, h('span', { class: 'wd-import-kind is-import' }, '批量'), '选择文件夹'),
            h('div', { class: 'wd-import-card-d' }, '选中整个文件夹后逐个转成笔记（跳过隐藏文件与不支持的类型），适合一次整理一份课题的摘录与文稿。'),
            h('div', { class: 'wd-import-card-a' },
              h('button', {
                class: 'wd-btn wd-btn-sm', type: 'button', dataset: { importPickFolder: '1' },
                title: '选择整个文件夹，逐个转为笔记',
                onClick: () => pickFiles(true),
              }, ic('folder', 13), '选择文件夹…'),
            ),
          ),
        ),
        h('div', { class: 'wd-import-sub' },
          h('span', { class: 'wd-form-hint' }, '支持 .docx / .md / .markdown / .txt / .pdf 与常见图片；表格、音视频暂不支持。若需要从 Word / Markdown 导入章节大纲或完整稿件，请到 ② 大纲右上角「章节 ▾」菜单操作。'),
        ),
      )
    }
