/* ───────────────────────── 统一导入面板（Zotero 文献 / 资料 / 同步） ───────────────────────── */

    /*
     * ① 笔记页工具条只留「新建」「导入」两个入口；所有"把外面的东西拿进来"的动作都收进这个面板：
     *   · 从 Zotero 文献：打开挑选面板（批注 / 笔记）或低频的全部导入；
     *   · 资料：上传 / 导入文件夹 → 下方列出已归档文件，可整份导入为笔记、挑选段落、预览、删除（留作「再挑一次」的入口；日常浏览用素材页的「资料」页签）；
     *   · 同步 Zotero 改动：打开先看后更新的同步弹窗。
     * 面板只做入口汇聚，不引入新的后端接口。
     */

    const IMPORT_NOTE_TEXT_KINDS = ['docx', 'markdown', 'txt']
    let importPanelRepaint = null
    let importPanelTabKey = 'zotero'

    const IMPORT_PANEL_TABS = [
      ['zotero', '从 Zotero 文献'],
      ['files', '资料'],
      ['sync', '同步 Zotero 改动'],
    ]

    function openImportPanel(initialTab) {
      if (!S.data.project) return
      importPanelTabKey = initialTab === 'files' || initialTab === 'sync' ? initialTab : 'zotero'
      const host = h('div', { class: 'wd-import-panel' })
      const paint = () => {
        host.innerHTML = ''
        appendChildren(host, [buildImportPanel()])
      }
      importPanelRepaint = paint
      paint()
      showModal({
        title: '导入',
        width: 780,
        content: host,
        footer: [
          h('span', { class: 'wd-form-hint wd-import-foot-hint' }, '导入的笔记都进入 ① 素材的「笔记」清单，默认落在「收件箱」。'),
          h('span', { class: 'grow' }),
          h('button', { class: 'wd-btn', onClick: () => closeModal() }, '关闭'),
        ],
        onClose: () => { importPanelRepaint = null },
      })
    }

    function buildImportPanel() {
      const tabs = h('div', { class: 'wd-seg wd-import-tabs', role: 'tablist', 'aria-label': '导入来源' },
        IMPORT_PANEL_TABS.map(([k, label]) => h('button', {
          class: 'wd-seg-btn wd-import-tab' + (importPanelTabKey === k ? ' on' : ''),
          type: 'button',
          role: 'tab',
          'aria-selected': String(importPanelTabKey === k),
          dataset: { importTab: k },
          onClick: () => { importPanelTabKey = k; if (importPanelRepaint) importPanelRepaint() },
        }, label)),
      )
      return [
        tabs,
        importPanelTabKey === 'files' ? buildImportFilesTab() : importPanelTabKey === 'sync' ? buildImportSyncTab() : buildImportZoteroTab(),
      ]
    }

    function buildImportZoteroTab() {
      const refCount = (S.data.refs || []).length
      const pending = S.cache.candidateCount
      return h('div', { class: 'wd-import-tabbody' },
        h('div', { class: 'wd-import-lead' },
          '项目文献池里共有 ' + refCount + ' 篇文献。把有用的 Zotero 批注与笔记挑进项目——未导入的只是候选，不会落盘。',
          pending != null ? `当前有 ${pending} 条尚未导入的批注 / 笔记。` : null),
        h('div', { class: 'wd-import-actions' },
          h('button', {
            class: 'wd-btn wd-btn-primary',
            title: '打开挑选面板：按文献 / 颜色 / 类型 / 关键词筛选批注与笔记，勾选后导入项目',
            onClick: () => { closeModal(true); openZoteroPicker() },
          }, ic('book', 13), '挑选批注与笔记…'),
        ),
        h('div', { class: 'wd-import-sub' },
          h('span', { class: 'wd-form-hint' }, '读得细的专著往往有上百条批注，建议用上面的勾选只导入有用的。'),
          h('button', {
            class: 'wd-linkbtn',
            title: '不做挑选，把项目文献池里的全部 Zotero 批注一次导入',
            onClick: async () => {
              const ok = await confirmDialog({
                title: '全部导入 Zotero 批注？',
                message: '这会把项目文献池里所有文献的批注全部导入，不做挑选。\n读得细的专著往往有上百条批注，建议改用「挑选批注与笔记…」只导入有用的。',
                confirmText: '仍然全部导入',
                cancelText: '返回挑选',
              })
              if (!ok) return
              closeModal(true)
              importZoteroNotes()
            },
          }, '全部导入 Zotero 批注…'),
        ),
      )
    }

    function importFileKindLabel(file) {
      const k = file && file.kind
      if (k === 'docx' || k === 'doc') return 'Word'
      if (k === 'markdown') return 'Markdown'
      if (k === 'txt') return '文本'
      if (k === 'image') return '图片'
      if (k === 'pdf') return 'PDF'
      if (k === 'audio') return '音频'
      if (k === 'video') return '视频'
      return String(k || '文件').toUpperCase()
    }

    function buildImportFilesTab() {
      const files = [...(S.data.files || [])].sort((a, b) => String(b.createdAt || b.uploadedAt || '').localeCompare(String(a.createdAt || a.uploadedAt || '')))
      const rows = files.length
        ? files.map(file => {
            const kind = String(file.kind || '')
            const isText = IMPORT_NOTE_TEXT_KINDS.includes(kind)
            const isImage = kind === 'image'
            const canChunks = IMPORT_NOTE_TEXT_KINDS.includes(kind)
            return h('div', { class: 'wd-import-file', dataset: { fileId: file.id } },
              h('div', { class: 'wd-import-file-main' },
                h('div', { class: 'wd-import-file-name', title: file.relPath || file.name }, file.name),
                h('div', { class: 'wd-import-file-sub' },
                  h('span', { class: 'wd-badge wd-badge-accent' }, importFileKindLabel(file)),
                  h('span', null, fmtSize(file.size)),
                  file.createdAt ? h('span', null, fmtTime(file.createdAt)) : null,
                  file.hasText ? h('span', { class: 'wd-badge' }, '可提取文字') : null,
                ),
              ),
              h('div', { class: 'wd-import-file-actions' },
                isText ? h('button', {
                  class: 'wd-btn wd-btn-sm wd-btn-primary',
                  title: '把整份文件转成一条完整的笔记',
                  onClick: () => importArchivedFileAsNote(file, 'text'),
                }, '整份导入为笔记') : null,
                isImage ? h('button', {
                  class: 'wd-btn wd-btn-sm wd-btn-primary',
                  title: '用这张图片生成一条图片笔记（可改标题和说明）',
                  onClick: () => importArchivedFileAsNote(file, 'image'),
                }, '生成图片笔记') : null,
                canChunks ? h('button', {
                  class: 'wd-btn wd-btn-sm',
                  title: '把文件切成段落，挑选其中几段导入为笔记',
                  onClick: () => { closeModal(true); openZoteroPicker({ fileId: file.id }) },
                }, '挑选段落…') : null,
                h('button', {
                  class: 'wd-btn wd-btn-sm',
                  title: '在当前页面预览这份文件',
                  onClick: () => { closeModal(true); openLibDetail('file', file.id) },
                }, '预览'),
                h('button', {
                  class: 'wd-btn wd-btn-sm wd-btn-danger',
                  title: '删除这份归档文件（移入项目回收备份）',
                  onClick: async () => {
                    const ok = await confirmDialog({ title: '删除文件', message: `确定删除「${file.name}」吗？已从它导入的笔记不受影响。`, confirmText: '删除', danger: true })
                    if (!ok) return
                    try {
                      await deleteProjectFile(file.id)
                      toast('文件已删除（原文件已备份到项目 .trash 目录）')
                      if (importPanelRepaint) importPanelRepaint()
                    } catch (e) { toast('删除失败：' + (e.message || e), 'err') }
                  },
                }, '删除'),
              ),
            )
          })
        : h('div', { class: 'wd-empty wd-import-empty' }, '还没有归档文件。\n点上方「上传文件…」选择 PDF / Word / Markdown / 文本 / 图片等文件；上传后可整份导入为笔记，或挑选其中的段落。')
      return h('div', { class: 'wd-import-tabbody' },
        h('div', { class: 'wd-import-lead' }, '上传本机文件后，文件会归档为项目「资料」并在下方列出：文档类可「整份导入为笔记」或「挑选段落…」，图片可「生成图片笔记」。日常浏览、预览与挑段导入也可以直接在素材页的「资料」页签完成。'),
        h('div', { class: 'wd-import-actions' },
          h('button', {
            class: 'wd-btn wd-btn-primary',
            title: '选择文件上传归档（PDF / Word / Markdown / 文本 / 图片 / 音视频）',
            onClick: () => pickFiles(false),
          }, ic('upload', 13), '上传文件…'),
          h('button', {
            class: 'wd-btn',
            title: '选择整个文件夹上传归档',
            onClick: () => pickFiles(true),
          }, ic('folder', 13), '导入文件夹…'),
          h('button', {
            class: 'wd-btn',
            dataset: { importOpenFilesTab: '1' },
            title: '关闭导入面板，打开素材页的「资料」页签浏览、预览与挑段导入',
            onClick: () => { closeModal(true); if (typeof switchLibTab === 'function') switchLibTab('files') },
          }, ic('folder', 13), '打开资料页签'),
        ),
        h('div', { class: 'wd-import-listhead' },
          h('span', null, '已归档文件'),
          h('span', { class: 'wd-mat-count' }, String(files.length)),
        ),
        h('div', { class: 'wd-import-filelist' }, rows),
      )
    }

    function buildImportSyncTab() {
      return h('div', { class: 'wd-import-tabbody' },
        h('div', { class: 'wd-import-lead' }, '对照 Zotero 里的当前内容，检查已导入的批注 / 笔记有没有变化：只更新你勾选的有改动项；你手动改过的永远不会被覆盖，在 Zotero 里找不到的不会自动删除。'),
        h('div', { class: 'wd-import-actions' },
          h('button', {
            class: 'wd-btn wd-btn-primary',
            onClick: () => { closeModal(true); openZoteroSyncModal() },
          }, ic('refresh', 13), '同步 Zotero 改动…'),
        ),
      )
    }

    /** 已归档文件整份导入为笔记（文本 / 图片）。 */
    async function importArchivedFileAsNote(file, role) {
      if (!S.data.project) return
      try {
        const endpoint = role === 'image' ? 'from-image' : 'from-file'
        const r = await api(`/projects/${S.data.project.id}/notes/${endpoint}`, { method: 'POST', body: { fileId: file.id } })
        if (!r || !r.note) throw new Error('服务端没有返回笔记')
        try {
          S.data.notes = (await api(`/projects/${S.data.project.id}/notes?summary=1`)).notes || S.data.notes
        } catch {
          S.data.notes.unshift(r.note)
        }
        S.cache.noteFull = {}
        closeModal(true)
        refreshChapterView()
        toast(role === 'image' ? '已生成图片笔记，可改标题、补充说明' : '已导入为笔记')
        openLibDetail('note', r.note.id)
      } catch (e) {
        toast('导入失败：' + (e && e.message ? e.message : e), 'err')
      }
    }