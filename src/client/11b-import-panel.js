    /* ───────────────────────── 统一「导入中心」：按来源四区（Zotero / 本机文件 / Word·Markdown / 文本） ───────────────────────── */

    /*
     * 原则（#12）：
     *   · 一个入口：① 素材页签行右侧常驻「＋ 导入」→ 打开导入中心；各页签就地主按钮也汇聚到这里。
     *   · 四区按来源组织：Zotero（挑选 / 同步）/ 本机文件（文件 · 文件夹）/ Word·Markdown（为笔记 / 大纲 / 完整稿件）/ 文本（粘贴）。
     *   · 动作词二分：「导入」= 外部内容进写作台；「同步」= 只更新 Zotero 里已有的书目与批注变更。界面不再出现「上传」。
     * 面板只做入口汇聚与文本落笔记，不引入新的后端接口。
     */

    const IMPORT_NOTE_TEXT_KINDS = ['docx', 'markdown', 'txt']
    let importPanelRepaint = null
    let importPanelTabKey = 'zotero'
    let importCenterSection = 'zotero'

    const IMPORT_CENTER_SECTIONS = [
      ['zotero', 'Zotero', 'book'],
      ['files', '本机文件', 'folder'],
      ['word', 'Word / Markdown', 'doc'],
      ['text', '文本', 'note'],
    ]
    // 旧参数 → 新区段（兼容旧调用 openImportPanel('sync'|'outline'|'manuscript'|...)
    const IMPORT_LEGACY_SECTION = { zotero: 'zotero', sync: 'zotero', files: 'files', outline: 'word', manuscript: 'word', text: 'text' }

    function openImportCenter(section) {
      if (!S.data.project) return
      const key = IMPORT_LEGACY_SECTION[section] || (IMPORT_CENTER_SECTIONS.some(x => x[0] === section) ? section : 'zotero')
      importCenterSection = key
      importPanelTabKey = key
      const host = h('div', { class: 'wd-import-panel wd-import-center' })
      const paint = () => {
        host.innerHTML = ''
        appendChildren(host, [buildImportPanel()])
      }
      importPanelRepaint = paint
      paint()
      showModal({
        title: '导入中心',
        width: 800,
        content: host,
        footer: [
          h('span', { class: 'wd-form-hint wd-import-foot-hint' }, '导入的笔记都进入 ① 素材的「笔记」清单，默认落在「收件箱」。'),
          h('span', { class: 'grow' }),
          h('button', { class: 'wd-btn', onClick: () => closeModal() }, '关闭'),
        ],
        onClose: () => { importPanelRepaint = null },
      })
    }

    /** 兼容旧入口：openImportPanel(initialTab) → 导入中心对应区段。 */
    function openImportPanel(initialTab) { openImportCenter(initialTab) }

    function buildImportPanel() {
      const tabs = h('div', { class: 'wd-seg wd-import-tabs wd-import-sections', role: 'tablist', 'aria-label': '导入来源' },
        IMPORT_CENTER_SECTIONS.map(([k, label, icon]) => h('button', {
          class: 'wd-seg-btn wd-import-tab' + (importCenterSection === k ? ' on' : ''),
          type: 'button', role: 'tab', 'aria-selected': String(importCenterSection === k),
          dataset: { importTab: k },
          onClick: () => { importCenterSection = k; importPanelTabKey = k; if (importPanelRepaint) importPanelRepaint() },
        }, ic(icon, 13), label)),
      )
      const body = importCenterSection === 'files' ? buildImportFilesTab()
        : importCenterSection === 'word' ? buildImportWordTab()
        : importCenterSection === 'text' ? buildImportTextTab()
        : buildImportZoteroTab()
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
            h('div', { class: 'wd-import-card-t' }, h('span', { class: 'wd-import-kind is-sync' }, '同步'), '同步 Zotero 改动'),
            h('div', { class: 'wd-import-card-d' }, '对照 Zotero 里当前的书目与批注，只更新有改动的项；你手动改过的永远不会被覆盖。'),
            h('div', { class: 'wd-import-card-a' },
              h('button', {
                class: 'wd-btn wd-btn-sm', type: 'button', dataset: { importZoteroSync: '1' },
                title: '先看差异再更新：打开 Zotero 同步弹窗',
                onClick: () => { closeModal(true); openZoteroSyncModal() },
              }, ic('refresh', 13), '同步 Zotero 改动…'),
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

    /* ② 本机文件：导入文件 / 文件夹归档到资料，再整份转笔记、挑段或预览 */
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
                  class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', dataset: { importFileAsNote: file.id },
                  title: '把整份文件转成一条完整的笔记',
                  onClick: () => importArchivedFileAsNote(file, 'text'),
                }, '整份导入为笔记') : null,
                isImage ? h('button', {
                  class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', dataset: { importImageAsNote: file.id },
                  title: '用这张图片生成一条图片笔记（可改标题和说明）',
                  onClick: () => importArchivedFileAsNote(file, 'image'),
                }, '生成图片笔记') : null,
                canChunks ? h('button', {
                  class: 'wd-btn wd-btn-sm', type: 'button', dataset: { importFileChunks: file.id },
                  title: '把文件切成段落，挑选其中几段导入为笔记',
                  onClick: () => { closeModal(true); openZoteroPicker({ fileId: file.id }) },
                }, '挑选段落…') : null,
                h('button', {
                  class: 'wd-btn wd-btn-sm', type: 'button', dataset: { importFilePreview: file.id },
                  title: '在当前页面预览这份文件',
                  onClick: () => { closeModal(true); openLibDetail('file', file.id) },
                }, '预览'),
                h('button', {
                  class: 'wd-btn wd-btn-sm wd-btn-danger', type: 'button', dataset: { importFileDelete: file.id },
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
        : h('div', { class: 'wd-empty wd-import-empty' }, '还没有归档文件。\n点上方「导入文件…」选择 PDF / Word / Markdown / 文本 / 图片等；归档后可在下方整份导入为笔记，或挑选其中的段落。')
      return h('div', { class: 'wd-import-tabbody', dataset: { importSection: 'files' } },
        h('div', { class: 'wd-import-lead' }, '本机文件导入后归档为项目「资料」并列在下方：文档类可「整份导入为笔记」或「挑选段落…」，图片可「生成图片笔记」。'),
        h('div', { class: 'wd-import-actions' },
          h('button', {
            class: 'wd-btn wd-btn-primary', type: 'button', dataset: { importPickFiles: '1' },
            title: '选择文件导入并归档（PDF / Word / 表格 / Markdown / 文本 / 图片 / 音视频）',
            onClick: () => pickFiles(false),
          }, ic('upload', 13), '导入文件…'),
          h('button', {
            class: 'wd-btn', type: 'button', dataset: { importPickFolder: '1' },
            title: '选择整个文件夹导入并归档',
            onClick: () => pickFiles(true),
          }, ic('folder', 13), '导入文件夹…'),
          h('span', { class: 'grow' }),
          h('button', {
            class: 'wd-btn wd-btn-sm', type: 'button', dataset: { importOpenFilesTab: '1' },
            title: '关闭导入中心，打开素材页的「资料」页签浏览、预览与挑段导入',
            onClick: () => { closeModal(true); if (typeof switchLibTab === 'function') switchLibTab('files') },
          }, '打开「资料」页签'),
        ),
        h('div', { class: 'wd-import-listhead' },
          h('span', null, '已归档文件'),
          h('span', { class: 'wd-mat-count' }, String(files.length)),
        ),
        h('div', { class: 'wd-import-filelist' }, rows),
      )
    }

    /* ③ 从 Word / Markdown 导入：为笔记 / 为章节大纲 / 为完整稿件 */
    function buildImportWordTab() {
      const noteInput = h('input', { type: 'file', accept: '.docx,.md,.markdown,.txt', style: { display: 'none' }, 'aria-hidden': 'true', tabIndex: '-1', dataset: { importWordNoteInput: '1' } })
      noteInput.addEventListener('change', async () => {
        const f = noteInput.files && noteInput.files[0]
        if (!f) return
        closeModal(true)
        await importLocalFileAsNote(f)
      })
      return h('div', { class: 'wd-import-tabbody', dataset: { importSection: 'word' } },
        h('div', { class: 'wd-import-lead' }, 'Word（.docx）与 Markdown 文件可以按用途分别导入：作为一条笔记、作为章节大纲，或作为完整稿件（带正文与脚注）。'),
        h('div', { class: 'wd-import-cards' },
          h('div', { class: 'wd-import-card' },
            h('div', { class: 'wd-import-card-t' }, h('span', { class: 'wd-import-kind is-import' }, '笔记'), '导入为一条笔记'),
            h('div', { class: 'wd-import-card-d' }, '整份 Word / Markdown / 文本文件转成一条笔记，落在「收件箱」，方便继续编辑和挂到章节。'),
            h('div', { class: 'wd-import-card-a' },
              h('button', { class: 'wd-btn wd-btn-primary wd-btn-sm', type: 'button', dataset: { importWordNote: '1' }, title: '选择 .docx / .md / .txt 文件导入为笔记', onClick: () => noteInput.click() }, ic('download', 13), '选择文件导入为笔记…'),
              noteInput,
            ),
          ),
          h('div', { class: 'wd-import-card' },
            h('div', { class: 'wd-import-card-t' }, h('span', { class: 'wd-import-kind is-import' }, '大纲'), '导入为章节大纲'),
            h('div', { class: 'wd-import-card-d' }, '只取 Markdown 标题层级生成 / 追加章节树，不导入正文。'),
            h('div', { class: 'wd-import-card-a' },
              h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { importWordOutline: '1' }, onClick: () => { closeModal(true); openImportOutlineModal() } }, ic('download', 13), '导入大纲…'),
            ),
          ),
          h('div', { class: 'wd-import-card' },
            h('div', { class: 'wd-import-card-t' }, h('span', { class: 'wd-import-kind is-import' }, '稿件'), '导入完整稿件'),
            h('div', { class: 'wd-import-card-d' }, '标题层级变章节树、每章正文写入草稿，脚注 / 尾注转成章节注释（导入前自动备份）。'),
            h('div', { class: 'wd-import-card-a' },
              h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { importWordManuscript: '1' }, onClick: () => { closeModal(true); openImportManuscriptModal() } }, ic('download', 13), '导入完整稿件…'),
            ),
          ),
        ),
      )
    }

    /* ④ 从文本导入：粘贴一段文字 → 新建一条笔记 */
    async function importPlainTextAsNote(title, content) {
      if (!S.data.project) return false
      const text = String(content || '').trim()
      if (!text) { toast('请先粘贴要导入的文字', 'warn'); return false }
      try {
        const t = String(title || '').trim() || (text.split(/\r?\n/)[0] || '粘贴的文本').trim().slice(0, 30) || '粘贴的文本'
        const r = await api(`/projects/${S.data.project.id}/notes`, { method: 'POST', body: { title: t, content: text, tags: [] } })
        if (!r || !r.note) throw new Error('服务端没有返回笔记')
        if (!Array.isArray(S.data.notes)) S.data.notes = []
        S.data.notes.unshift(r.note)
        S.cache.noteFull = S.cache.noteFull || {}
        S.cache.noteFull[r.note.id] = r.note
        return r.note
      } catch (e) {
        toast('导入失败：' + ((e && e.message) || String(e)), 'err')
        return false
      }
    }

    function buildImportTextTab() {
      const titleIn = h('input', { class: 'wd-input', dataset: { importTextTitle: '1' }, placeholder: '标题（可选，默认取第一行）', maxlength: 120, style: { width: '100%' } })
      const ta = h('textarea', { class: 'wd-textarea', rows: 9, dataset: { importTextBody: '1' }, placeholder: '把要保存的文字粘贴到这里…', style: { width: '100%' } })
      const btn = h('button', {
        class: 'wd-btn wd-btn-primary', type: 'button', dataset: { importTextSubmit: '1' },
        onClick: async () => {
          if (!String(ta.value || '').trim()) { toast('请先粘贴要导入的文字', 'warn'); return }
          btn.disabled = true
          const note = await importPlainTextAsNote(titleIn.value, ta.value)
          btn.disabled = false
          if (!note) return
          closeModal(true)
          toast('已导入为笔记（收件箱）')
          if (typeof switchLibTab === 'function') switchLibTab('notes')
          openLibDetail('note', note.id)
        },
      }, ic('download', 13), '导入为笔记')
      return h('div', { class: 'wd-import-tabbody', dataset: { importSection: 'text' } },
        h('div', { class: 'wd-import-lead' }, '粘贴的纯文本会新建为一条笔记，落在「收件箱」，随后可在右栏继续编辑。'),
        h('div', { class: 'wd-import-form' },
          h('label', { class: 'wd-form-label' }, '标题'),
          titleIn,
          h('label', { class: 'wd-form-label' }, '文字'),
          ta,
          h('div', { class: 'wd-import-form-a' }, h('span', { class: 'wd-form-hint' }, '适合从网页、邮件或 PDF 里临时复制的片段。'), h('span', { class: 'grow' }), btn),
        ),
      )
    }

    /** 本机 Word / Markdown 文件 → 先导入归档为资料，再整份转成笔记。 */
    async function importLocalFileAsNote(file) {
      if (!S.data.project) return
      try {
        toast('正在导入文件…')
        const up = await uploadFileRaw(file, file.name)
        try {
          const r = await api(`/projects/${S.data.project.id}/files`)
          S.data.files = r.files || S.data.files
        } catch { /* ignore */ }
        let archived = (S.data.files || []).find(f => f && (f.id === (up && up.file && up.file.id) || f.id === (up && up.id) || f.name === file.name))
        if (up && up.file) { S.data.files = S.data.files || []; if (!S.data.files.some(f => f.id === up.file.id)) S.data.files.unshift(up.file); archived = up.file }
        if (!archived) throw new Error('文件已归档但没能定位到资料记录')
        await importArchivedFileAsNote(archived, 'text')
      } catch (e) {
        toast('导入失败：' + ((e && e.message) || String(e)), 'err')
      }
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
        S.cache.noteFull = S.cache.noteFull || {}
        S.cache.noteFull[r.note.id] = r.note
        closeModal(true)
        refreshChapterView()
        toast(role === 'image' ? '已生成图片笔记，可改标题、补充说明' : '已导入为笔记')
        openLibDetail('note', r.note.id)
      } catch (e) {
        toast('导入失败：' + (e && e.message ? e.message : e), 'err')
      }
    }
